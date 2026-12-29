import type {
  CanvasConnectorElement,
  CanvasElement,
  CanvasGroup,
  MindmapNodeData,
} from './types';

function getElementVisualBounds(el: CanvasElement): {
  minX: number;
  minY: number;
  maxX: number;
  maxY: number;
  width: number;
  height: number;
} {
  const deg = el.rotation ?? 0;
  if (!deg) {
    return {
      minX: el.x,
      minY: el.y,
      maxX: el.x + el.width,
      maxY: el.y + el.height,
      width: el.width,
      height: el.height,
    };
  }
  const rad = (deg * Math.PI) / 180;
  const cos = Math.cos(rad);
  const sin = Math.sin(rad);
  const corners = [
    { x: 0, y: 0 },
    { x: el.width, y: 0 },
    { x: el.width, y: el.height },
    { x: 0, y: el.height },
  ];
  let minX = Infinity;
  let minY = Infinity;
  let maxX = -Infinity;
  let maxY = -Infinity;
  for (const c of corners) {
    const wx = el.x + c.x * cos - c.y * sin;
    const wy = el.y + c.x * sin + c.y * cos;
    if (wx < minX) minX = wx;
    if (wy < minY) minY = wy;
    if (wx > maxX) maxX = wx;
    if (wy > maxY) maxY = wy;
  }
  return { minX, minY, maxX, maxY, width: maxX - minX, height: maxY - minY };
}

function regenerateMindmapNodeIds(
  node: MindmapNodeData,
  createId: (prefix: string) => string
): MindmapNodeData {
  return {
    ...node,
    id: createId('mmn'),
    children: node.children.map((child) => regenerateMindmapNodeIds(child, createId)),
  };
}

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

  const entries = movable.map((el) => ({ el, b: getElementVisualBounds(el) }));
  let minX = Infinity;
  let maxX = -Infinity;
  let minY = Infinity;
  let maxY = -Infinity;
  for (const { b } of entries) {
    minX = Math.min(minX, b.minX);
    maxX = Math.max(maxX, b.maxX);
    minY = Math.min(minY, b.minY);
    maxY = Math.max(maxY, b.maxY);
  }
  const centerX = (minX + maxX) / 2;
  const centerY = (minY + maxY) / 2;

  const next: Record<string, CanvasElement> = { ...elements };
  let changed = false;
  for (const { el, b } of entries) {
    let deltaX = 0;
    let deltaY = 0;
    switch (direction) {
      case 'left':
        deltaX = minX - b.minX;
        break;
      case 'center-x':
        deltaX = Math.round(centerX - b.width / 2 - b.minX);
        break;
      case 'right':
        deltaX = Math.round(maxX - b.maxX);
        break;
      case 'top':
        deltaY = minY - b.minY;
        break;
      case 'center-y':
        deltaY = Math.round(centerY - b.height / 2 - b.minY);
        break;
      case 'bottom':
        deltaY = Math.round(maxY - b.maxY);
        break;
    }
    const targetX = el.x + deltaX;
    const targetY = el.y + deltaY;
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

  const sorted = movable
    .map((el) => ({ el, b: getElementVisualBounds(el) }))
    .sort((a, b) => (axis === 'horizontal' ? a.b.minX - b.b.minX : a.b.minY - b.b.minY));
  const first = sorted[0]!;
  const last = sorted[sorted.length - 1]!;
  const next: Record<string, CanvasElement> = { ...elements };
  let changed = false;

  if (axis === 'horizontal') {
    const totalSpan = last.b.maxX - first.b.minX;
    const sumWidths = sorted.reduce((acc, item) => acc + item.b.width, 0);
    const gap = (totalSpan - sumWidths) / (sorted.length - 1);
    let cursor = first.b.maxX + gap;
    for (let i = 1; i < sorted.length - 1; i += 1) {
      const { el, b } = sorted[i]!;
      const deltaX = Math.round(cursor - b.minX);
      if (deltaX !== 0) {
        next[el.id] = { ...el, x: el.x + deltaX };
        changed = true;
      }
      cursor += b.width + gap;
    }
  } else {
    const totalSpan = last.b.maxY - first.b.minY;
    const sumHeights = sorted.reduce((acc, item) => acc + item.b.height, 0);
    const gap = (totalSpan - sumHeights) / (sorted.length - 1);
    let cursor = first.b.maxY + gap;
    for (let i = 1; i < sorted.length - 1; i += 1) {
      const { el, b } = sorted[i]!;
      const deltaY = Math.round(cursor - b.minY);
      if (deltaY !== 0) {
        next[el.id] = { ...el, y: el.y + deltaY };
        changed = true;
      }
      cursor += b.height + gap;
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
 * 克隆剪贴板载荷中的节点与内部连线，自动重映射绑定 ID、导图节点 ID、分组关系并按偏移量平移。
 */
export function cloneClipboardPayload(
  payload: CanvasClipboardPayload,
  startZIndex: number,
  createId: (prefix: string) => string,
  offset = 24
): { elements: CanvasElement[]; newIds: string[]; newGroups: Record<string, CanvasGroup> } {
  const idMap = new Map<string, string>();
  const oldGroupToNewMembers = new Map<string, string[]>();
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
    if (cloned.type === 'mindmap') {
      cloned.root = regenerateMindmapNodeIds(cloned.root, createId);
    }
    const origGroupId = node.groupId;
    delete cloned.groupId;
    if (origGroupId) {
      const list = oldGroupToNewMembers.get(origGroupId) ?? [];
      list.push(newId);
      oldGroupToNewMembers.set(origGroupId, list);
    }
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
    const origGroupId = conn.groupId;
    delete cloned.groupId;
    if (origGroupId) {
      const list = oldGroupToNewMembers.get(origGroupId) ?? [];
      list.push(newId);
      oldGroupToNewMembers.set(origGroupId, list);
    }
    elements.push(cloned);
    newIds.push(newId);
  }

  // 若同一原分组内有 >= 2 个成员一起被复制，则重建新分组保留编组关系
  const newGroups: Record<string, CanvasGroup> = {};
  const elById = new Map(elements.map((el) => [el.id, el]));
  for (const members of oldGroupToNewMembers.values()) {
    if (members.length < 2) continue;
    const newGid = createId('grp');
    newGroups[newGid] = { id: newGid, memberIds: members };
    for (const mid of members) {
      const target = elById.get(mid);
      if (target) target.groupId = newGid;
    }
  }

  return { elements, newIds, newGroups };
}
