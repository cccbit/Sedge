import type { CanvasConnectorElement, CanvasElement } from './types';

export type AlignDirection = 'left' | 'center-x' | 'right' | 'top' | 'center-y' | 'bottom';
export type DistributeAxis = 'horizontal' | 'vertical';

function getMovableElements(
  elements: Record<string, CanvasElement>,
  ids: readonly string[]
): CanvasElement[] {
  const out: CanvasElement[] = [];
  for (const id of ids) {
    const el = elements[id];
    if (!el || el.locked || el.type === 'connector') continue;
    out.push(el);
  }
  return out;
}

/**
 * 对选中元素执行六向对齐（左/水平居中/右/顶/垂直居中/底），自动跳过连线与锁定元素。
 */
export function alignCanvasElements(
  elements: Record<string, CanvasElement>,
  ids: readonly string[],
  direction: AlignDirection
): Record<string, CanvasElement> {
  const movable = getMovableElements(elements, ids);
  if (movable.length < 2) return elements;

  let minX = Infinity;
  let maxX = -Infinity;
  let minY = Infinity;
  let maxY = -Infinity;
  for (const el of movable) {
    minX = Math.min(minX, el.x);
    maxX = Math.max(maxX, el.x + el.width);
    minY = Math.min(minY, el.y);
    maxY = Math.max(maxY, el.y + el.height);
  }
  const centerX = (minX + maxX) / 2;
  const centerY = (minY + maxY) / 2;

  const next: Record<string, CanvasElement> = { ...elements };
  let changed = false;
  for (const el of movable) {
    let targetX = el.x;
    let targetY = el.y;
    switch (direction) {
      case 'left':
        targetX = minX;
        break;
      case 'center-x':
        targetX = Math.round(centerX - el.width / 2);
        break;
      case 'right':
        targetX = Math.round(maxX - el.width);
        break;
      case 'top':
        targetY = minY;
        break;
      case 'center-y':
        targetY = Math.round(centerY - el.height / 2);
        break;
      case 'bottom':
        targetY = Math.round(maxY - el.height);
        break;
    }
    if (targetX !== el.x || targetY !== el.y) {
      next[el.id] = { ...el, x: targetX, y: targetY };
      changed = true;
    }
  }
  return changed ? next : elements;
}

/**
 * 对 3 个及以上选中元素按外边距等距分布（保持首尾元素不动，均分中间间距）。
 */
export function distributeCanvasElements(
  elements: Record<string, CanvasElement>,
  ids: readonly string[],
  axis: DistributeAxis
): Record<string, CanvasElement> {
  const movable = getMovableElements(elements, ids);
  if (movable.length < 3) return elements;

  const sorted = [...movable].sort((a, b) =>
    axis === 'horizontal' ? a.x - b.x : a.y - b.y
  );
  const first = sorted[0]!;
  const last = sorted[sorted.length - 1]!;
  const next: Record<string, CanvasElement> = { ...elements };
  let changed = false;

  if (axis === 'horizontal') {
    const totalSpan = last.x + last.width - first.x;
    const sumWidths = sorted.reduce((acc, el) => acc + el.width, 0);
    const gap = (totalSpan - sumWidths) / (sorted.length - 1);
    let cursor = first.x + first.width + gap;
    for (let i = 1; i < sorted.length - 1; i += 1) {
      const el = sorted[i]!;
      const targetX = Math.round(cursor);
      if (targetX !== el.x) {
        next[el.id] = { ...el, x: targetX };
        changed = true;
      }
      cursor += el.width + gap;
    }
  } else {
    const totalSpan = last.y + last.height - first.y;
    const sumHeights = sorted.reduce((acc, el) => acc + el.height, 0);
    const gap = (totalSpan - sumHeights) / (sorted.length - 1);
    let cursor = first.y + first.height + gap;
    for (let i = 1; i < sorted.length - 1; i += 1) {
      const el = sorted[i]!;
      const targetY = Math.round(cursor);
      if (targetY !== el.y) {
        next[el.id] = { ...el, y: targetY };
        changed = true;
      }
      cursor += el.height + gap;
    }
  }

  return changed ? next : elements;
}

/**
 * 按字符宽度估算连线标签框宽度（兼容中英文混排），避免文字截断。
 */
export function estimateCanvasLabelWidth(label: string, fontSize = 11.5): number {
  let units = 0;
  for (const ch of label) {
    const code = ch.codePointAt(0) ?? 0;
    units += code > 0x2e80 ? 1.05 : 0.62;
  }
  return Math.max(64, Math.min(260, Math.ceil(units * fontSize + 22)));
}

export interface CanvasClipboardPayload {
  readonly nodes: CanvasElement[];
  readonly connectors: CanvasConnectorElement[];
}

/**
 * 收集选中元素及其内部连线（起止点均在选中集合中的连线 + 选中的自由连线），用于复制或创建副本。
 */
export function collectClipboardPayload(
  selectedIds: readonly string[],
  allElements: Record<string, CanvasElement>
): CanvasClipboardPayload {
  const nodeIds = new Set<string>();
  const nodes: CanvasElement[] = [];
  const freeConnectors: CanvasConnectorElement[] = [];

  for (const id of selectedIds) {
    const el = allElements[id];
    if (!el) continue;
    if (el.type === 'connector') {
      if (!el.startBinding && !el.endBinding) {
        freeConnectors.push(structuredClone(el));
      }
    } else {
      nodeIds.add(el.id);
      nodes.push(structuredClone(el));
    }
  }

  const connectors: CanvasConnectorElement[] = [...freeConnectors];
  const addedConnIds = new Set(freeConnectors.map((c) => c.id));
  if (nodeIds.size >= 2) {
    for (const el of Object.values(allElements)) {
      if (el.type !== 'connector' || addedConnIds.has(el.id)) continue;
      if (
        el.startBinding &&
        el.endBinding &&
        nodeIds.has(el.startBinding.elementId) &&
        nodeIds.has(el.endBinding.elementId)
      ) {
        connectors.push(structuredClone(el));
        addedConnIds.add(el.id);
      }
    }
  }

  return { nodes, connectors };
}

/**
 * 克隆剪贴板载荷中的节点与内部连线，自动重映射绑定 ID 并按偏移量平移。
 */
export function cloneClipboardPayload(
  payload: CanvasClipboardPayload,
  startZIndex: number,
  createId: (prefix: string) => string,
  offset = 24
): { elements: CanvasElement[]; newIds: string[] } {
  const idMap = new Map<string, string>();
  const elements: CanvasElement[] = [];
  const newIds: string[] = [];
  let nextZ = startZIndex;

  for (const node of payload.nodes) {
    if (node.locked) continue;
    const cloned = structuredClone(node);
    const newId = createId('el');
    idMap.set(node.id, newId);
    cloned.id = newId;
    cloned.x += offset;
    cloned.y += offset;
    cloned.zIndex = nextZ++;
    delete cloned.groupId;
    elements.push(cloned);
    newIds.push(newId);
  }

  for (const conn of payload.connectors) {
    if (conn.locked) continue;
    const cloned = structuredClone(conn);
    const newId = createId('conn');
    cloned.id = newId;
    cloned.x += offset;
    cloned.y += offset;
    cloned.startPoint = { x: cloned.startPoint.x + offset, y: cloned.startPoint.y + offset };
    cloned.endPoint = { x: cloned.endPoint.x + offset, y: cloned.endPoint.y + offset };
    if (cloned.startBinding) {
      const mapped = idMap.get(cloned.startBinding.elementId);
      if (mapped) {
        cloned.startBinding = { ...cloned.startBinding, elementId: mapped };
      } else {
        delete cloned.startBinding;
      }
    }
    if (cloned.endBinding) {
      const mapped = idMap.get(cloned.endBinding.elementId);
      if (mapped) {
        cloned.endBinding = { ...cloned.endBinding, elementId: mapped };
      } else {
        delete cloned.endBinding;
      }
    }
    cloned.zIndex = nextZ++;
    delete cloned.groupId;
    elements.push(cloned);
    newIds.push(newId);
  }

  return { elements, newIds };
}
