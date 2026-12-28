import type {
  AnchorSide,
  CanvasConnectorElement,
  CanvasElement,
  CanvasPoint,
} from './types';

export interface ResolvedConnectorGeometry {
  start: CanvasPoint;
  end: CanvasPoint;
  /** 供 Konva Line / Arrow 渲染的扁平坐标数组 [x1, y1, x2, y2, ...] */
  points: number[];
  /** 是否启用 Konva 贝塞尔曲线张力 */
  tension: number;
  labelPosition: CanvasPoint;
}

export function getElementAnchorPoint(
  el: CanvasElement,
  side: Exclude<AnchorSide, 'auto'>
): CanvasPoint {
  let lx = el.width / 2;
  let ly = el.height / 2;
  switch (side) {
    case 'top':
      lx = el.width / 2;
      ly = 0;
      break;
    case 'right':
      lx = el.width;
      ly = el.height / 2;
      break;
    case 'bottom':
      lx = el.width / 2;
      ly = el.height;
      break;
    case 'left':
      lx = 0;
      ly = el.height / 2;
      break;
  }
  const deg = el.rotation ?? 0;
  if (!deg) {
    return { x: el.x + lx, y: el.y + ly };
  }
  const rad = (deg * Math.PI) / 180;
  const cos = Math.cos(rad);
  const sin = Math.sin(rad);
  return {
    x: el.x + lx * cos - ly * sin,
    y: el.y + lx * sin + ly * cos,
  };
}

export function pickBestAnchorSide(
  el: CanvasElement,
  targetPoint: CanvasPoint
): Exclude<AnchorSide, 'auto'> {
  const cx = el.x + el.width / 2;
  const cy = el.y + el.height / 2;
  const dx = targetPoint.x - cx;
  const dy = targetPoint.y - cy;
  const normX = dx / Math.max(1, el.width / 2);
  const normY = dy / Math.max(1, el.height / 2);

  if (Math.abs(normX) >= Math.abs(normY)) {
    return dx >= 0 ? 'right' : 'left';
  }
  return dy >= 0 ? 'bottom' : 'top';
}

function getElementCenter(el: CanvasElement): CanvasPoint {
  const deg = el.rotation ?? 0;
  const lx = el.width / 2;
  const ly = el.height / 2;
  if (!deg) return { x: el.x + lx, y: el.y + ly };
  const rad = (deg * Math.PI) / 180;
  const cos = Math.cos(rad);
  const sin = Math.sin(rad);
  return {
    x: el.x + lx * cos - ly * sin,
    y: el.y + lx * sin + ly * cos,
  };
}

/**
 * 根据连线绑定关系与当前元素坐标实时重算连线起止点与折线/曲线路径。
 * 拖动、缩放被绑定的图形或便签时调用，实现自动吸附与实时跟随。
 */
export function resolveConnectorGeometry(
  connector: CanvasConnectorElement,
  elements: Record<string, CanvasElement>
): ResolvedConnectorGeometry {
  const startTarget = connector.startBinding
    ? elements[connector.startBinding.elementId]
    : undefined;
  const endTarget = connector.endBinding
    ? elements[connector.endBinding.elementId]
    : undefined;

  const roughEnd = endTarget ? getElementCenter(endTarget) : connector.endPoint;
  const roughStart = startTarget ? getElementCenter(startTarget) : connector.startPoint;

  let startSide: Exclude<AnchorSide, 'auto'> | null = null;
  let endSide: Exclude<AnchorSide, 'auto'> | null = null;

  let start = connector.startPoint;
  if (startTarget && connector.startBinding) {
    startSide =
      connector.startBinding.anchor === 'auto'
        ? pickBestAnchorSide(startTarget, roughEnd)
        : connector.startBinding.anchor;
    start = getElementAnchorPoint(startTarget, startSide);
  }

  let end = connector.endPoint;
  if (endTarget && connector.endBinding) {
    endSide =
      connector.endBinding.anchor === 'auto'
        ? pickBestAnchorSide(endTarget, start)
        : connector.endBinding.anchor;
    end = getElementAnchorPoint(endTarget, endSide);
  }

  if (connector.routing === 'straight') {
    return {
      start,
      end,
      points: [start.x, start.y, end.x, end.y],
      tension: 0,
      labelPosition: { x: (start.x + end.x) / 2, y: (start.y + end.y) / 2 },
    };
  }

  if (connector.routing === 'curve') {
    const midX = (start.x + end.x) / 2;
    const midY = (start.y + end.y) / 2;
    const dx = end.x - start.x;
    const dy = end.y - start.y;
    const ctrlOffset = Math.min(80, Math.hypot(dx, dy) * 0.25);
    const isHorizontal =
      startSide === 'left' ||
      startSide === 'right' ||
      (!startSide && Math.abs(dx) >= Math.abs(dy));
    const c1 = isHorizontal
      ? { x: start.x + (dx >= 0 ? ctrlOffset : -ctrlOffset), y: start.y }
      : { x: start.x, y: start.y + (dy >= 0 ? ctrlOffset : -ctrlOffset) };
    const c2 = isHorizontal
      ? { x: end.x - (dx >= 0 ? ctrlOffset : -ctrlOffset), y: end.y }
      : { x: end.x, y: end.y - (dy >= 0 ? ctrlOffset : -ctrlOffset) };

    return {
      start,
      end,
      points: [start.x, start.y, c1.x, c1.y, c2.x, c2.y, end.x, end.y],
      tension: 0.45,
      labelPosition: { x: midX, y: midY },
    };
  }

  // Orthogonal 正交折线路由
  const pad = 24;
  const pts: CanvasPoint[] = [start];
  const horizontalStart =
    startSide === 'left' ||
    startSide === 'right' ||
    (!startSide && Math.abs(end.x - start.x) >= Math.abs(end.y - start.y));

  if (horizontalStart) {
    const midX = (start.x + end.x) / 2;
    if (
      (startSide === 'right' && end.x < start.x + pad) ||
      (startSide === 'left' && end.x > start.x - pad)
    ) {
      const detourX = startSide === 'right' ? start.x + pad : start.x - pad;
      const midY = (start.y + end.y) / 2;
      pts.push({ x: detourX, y: start.y }, { x: detourX, y: midY }, { x: end.x, y: midY });
    } else {
      pts.push({ x: midX, y: start.y }, { x: midX, y: end.y });
    }
  } else {
    const midY = (start.y + end.y) / 2;
    if (
      (startSide === 'bottom' && end.y < start.y + pad) ||
      (startSide === 'top' && end.y > start.y - pad)
    ) {
      const detourY = startSide === 'bottom' ? start.y + pad : start.y - pad;
      const midX = (start.x + end.x) / 2;
      pts.push({ x: start.x, y: detourY }, { x: midX, y: detourY }, { x: midX, y: end.y });
    } else {
      pts.push({ x: start.x, y: midY }, { x: end.x, y: midY });
    }
  }
  pts.push(end);

  const flat: number[] = [];
  for (const p of pts) {
    flat.push(p.x, p.y);
  }

  // 取中间线段中点放置连线标签
  const midIdx = Math.floor(pts.length / 2);
  const pA = pts[Math.max(0, midIdx - 1)]!;
  const pB = pts[Math.min(pts.length - 1, midIdx)]!;

  return {
    start,
    end,
    points: flat,
    tension: 0,
    labelPosition: { x: (pA.x + pB.x) / 2, y: (pA.y + pB.y) / 2 },
  };
}

/**
 * 找出所有与指定元素集合存在起点或终点绑定的连线 ID（拖拽时自动提升至 InteractionLayer 实时重算）
 */
export function findBoundConnectorIds(
  elementIds: ReadonlySet<string>,
  elements: Record<string, CanvasElement>
): string[] {
  const result: string[] = [];
  for (const el of Object.values(elements)) {
    if (el.type !== 'connector') continue;
    const sId = el.startBinding?.elementId;
    const eId = el.endBinding?.elementId;
    if ((sId && elementIds.has(sId)) || (eId && elementIds.has(eId))) {
      result.push(el.id);
    }
  }
  return result;
}
