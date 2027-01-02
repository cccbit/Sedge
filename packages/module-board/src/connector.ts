import { t } from '@sedge/i18n';
import type {
  AnchorSide,
  BoardConnectorElement,
  BoardElement,
  BoardPoint,
} from './types';

export interface ResolvedConnectorGeometry {
  start: BoardPoint;
  end: BoardPoint;
  /** 供 Konva Line / Arrow 渲染的扁平坐标数组 [x1, y1, x2, y2, ...] */
  points: number[];
  /** 是否启用 Konva 贝塞尔曲线张力 */
  tension: number;
  labelPosition: BoardPoint;
  /** 连线中点处可读切线角度（度，范围 (-90, 90]，永不倒置） */
  labelAngle: number;
  /** 折线拐角圆角半径（圆角折线为 8，直角折线为 0） */
  cornerRadius?: number;
  /** 折线中段可拖拽调节手柄信息（沿 axis 方向拖动） */
  elbowHandle?: {
    x: number;
    y: number;
    axis: 'x' | 'y';
    segStart: BoardPoint;
    segEnd: BoardPoint;
  };
  /** 曲线中点可拖拽曲度控制点 */
  curveHandle?: BoardPoint;
}

function normalizeReadableAngleDeg(dx: number, dy: number): number {
  if (Math.hypot(dx, dy) < 1e-4) return 0;
  let deg = (Math.atan2(dy, dx) * 180) / Math.PI;
  if (deg > 90) deg -= 180;
  if (deg <= -90) deg += 180;
  return Math.round(deg * 10) / 10;
}

export function getElementAnchorPoint(
  el: BoardElement,
  side: Exclude<AnchorSide, 'auto'>
): BoardPoint {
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
  el: BoardElement,
  targetPoint: BoardPoint
): Exclude<AnchorSide, 'auto'> {
  const center = getElementCenter(el);
  const dx = targetPoint.x - center.x;
  const dy = targetPoint.y - center.y;
  const deg = el.rotation ?? 0;

  let localDx = dx;
  let localDy = dy;
  if (deg) {
    const rad = (-deg * Math.PI) / 180;
    const cos = Math.cos(rad);
    const sin = Math.sin(rad);
    localDx = dx * cos - dy * sin;
    localDy = dx * sin + dy * cos;
  }

  const normX = localDx / Math.max(1, el.width / 2);
  const normY = localDy / Math.max(1, el.height / 2);

  if (Math.abs(normX) >= Math.abs(normY)) {
    return localDx >= 0 ? 'right' : 'left';
  }
  return localDy >= 0 ? 'bottom' : 'top';
}

function getElementCenter(el: BoardElement): BoardPoint {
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
  connector: BoardConnectorElement,
  elements: Record<string, BoardElement>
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
      labelAngle: normalizeReadableAngleDeg(end.x - start.x, end.y - start.y),
    };
  }

  if (connector.routing === 'curve') {
    const midX = (start.x + end.x) / 2;
    const midY = (start.y + end.y) / 2;
    const dx = end.x - start.x;
    const dy = end.y - start.y;

    let c1: BoardPoint;
    let c2: BoardPoint;
    let curveMid: BoardPoint;

    if (connector.curveMidOffset) {
      // 由用户拖拽中点 M 精确反推过点 M 的二次贝塞尔控制点，再升阶为等价三次贝塞尔
      const mx = midX + connector.curveMidOffset.x;
      const my = midY + connector.curveMidOffset.y;
      const qx = 2 * mx - midX;
      const qy = 2 * my - midY;
      c1 = {
        x: start.x + ((qx - start.x) * 2) / 3,
        y: start.y + ((qy - start.y) * 2) / 3,
      };
      c2 = {
        x: end.x + ((qx - end.x) * 2) / 3,
        y: end.y + ((qy - end.y) * 2) / 3,
      };
      curveMid = { x: mx, y: my };
    } else {
      const ctrlOffset = Math.min(80, Math.hypot(dx, dy) * 0.25);
      const isHorizontal =
        startSide === 'left' ||
        startSide === 'right' ||
        (!startSide && Math.abs(dx) >= Math.abs(dy));
      c1 = isHorizontal
        ? { x: start.x + (dx >= 0 ? ctrlOffset : -ctrlOffset), y: start.y }
        : { x: start.x, y: start.y + (dy >= 0 ? ctrlOffset : -ctrlOffset) };
      c2 = isHorizontal
        ? { x: end.x - (dx >= 0 ? ctrlOffset : -ctrlOffset), y: end.y }
        : { x: end.x, y: end.y - (dy >= 0 ? ctrlOffset : -ctrlOffset) };
      // 三次贝塞尔在 t = 0.5 处的精确点
      curveMid = {
        x: 0.125 * start.x + 0.375 * c1.x + 0.375 * c2.x + 0.125 * end.x,
        y: 0.125 * start.y + 0.375 * c1.y + 0.375 * c2.y + 0.125 * end.y,
      };
    }

    return {
      start,
      end,
      points: [start.x, start.y, c1.x, c1.y, c2.x, c2.y, end.x, end.y],
      tension: 0.45,
      labelPosition: curveMid,
      labelAngle: normalizeReadableAngleDeg(
        end.x - start.x + (c2.x - c1.x),
        end.y - start.y + (c2.y - c1.y)
      ),
      curveHandle: curveMid,
    };
  }

  // Orthogonal 正交折线路由（orthogonal 为圆角折线，orthogonal-sharp 为直角折线）
  const pad = 24;
  const elbowOffset = connector.elbowOffset ?? 0;
  const pts: BoardPoint[] = [start];
  const horizontalStart =
    startSide === 'left' ||
    startSide === 'right' ||
    (!startSide && Math.abs(end.x - start.x) >= Math.abs(end.y - start.y));

  let elbowAxis: 'x' | 'y' = horizontalStart ? 'x' : 'y';

  if (horizontalStart) {
    const midX = (start.x + end.x) / 2 + elbowOffset;
    if (
      (startSide === 'right' && end.x < start.x + pad) ||
      (startSide === 'left' && end.x > start.x - pad)
    ) {
      const detourX = startSide === 'right' ? start.x + pad : start.x - pad;
      const midY = (start.y + end.y) / 2 + elbowOffset;
      elbowAxis = 'y';
      pts.push({ x: detourX, y: start.y }, { x: detourX, y: midY }, { x: end.x, y: midY });
    } else {
      elbowAxis = 'x';
      pts.push({ x: midX, y: start.y }, { x: midX, y: end.y });
    }
  } else {
    const midY = (start.y + end.y) / 2 + elbowOffset;
    if (
      (startSide === 'bottom' && end.y < start.y + pad) ||
      (startSide === 'top' && end.y > start.y - pad)
    ) {
      const detourY = startSide === 'bottom' ? start.y + pad : start.y - pad;
      const midX = (start.x + end.x) / 2 + elbowOffset;
      elbowAxis = 'x';
      pts.push({ x: start.x, y: detourY }, { x: midX, y: detourY }, { x: midX, y: end.y });
    } else {
      elbowAxis = 'y';
      pts.push({ x: start.x, y: midY }, { x: end.x, y: midY });
    }
  }
  pts.push(end);

  const flat: number[] = [];
  for (const p of pts) {
    flat.push(p.x, p.y);
  }

  // 取中间线段中点放置连线标签与折线调节手柄
  const midIdx = Math.floor(pts.length / 2);
  const pA = pts[Math.max(0, midIdx - 1)]!;
  const pB = pts[Math.min(pts.length - 1, midIdx)]!;
  const labelPos = { x: (pA.x + pB.x) / 2, y: (pA.y + pB.y) / 2 };

  return {
    start,
    end,
    points: flat,
    tension: 0,
    labelPosition: labelPos,
    labelAngle: normalizeReadableAngleDeg(pB.x - pA.x, pB.y - pA.y),
    cornerRadius: connector.routing === 'orthogonal-sharp' ? 0 : 10,
    elbowHandle: {
      x: labelPos.x,
      y: labelPos.y,
      axis: elbowAxis,
      segStart: pA,
      segEnd: pB,
    },
  };
}

/** 在 Board 2D 上下文绘制带可选圆角的折线路径（radius <= 0 时绘制直角折线） */
export function drawRoundedPolylinePath(
  ctx: CanvasRenderingContext2D,
  points: readonly number[],
  cornerRadius: number
): void {
  if (points.length < 4) return;
  const count = Math.floor(points.length / 2);
  ctx.moveTo(points[0]!, points[1]!);
  if (cornerRadius <= 0 || count <= 2) {
    for (let i = 1; i < count; i++) {
      ctx.lineTo(points[i * 2]!, points[i * 2 + 1]!);
    }
    return;
  }
  for (let i = 1; i < count - 1; i++) {
    const prevX = points[(i - 1) * 2]!;
    const prevY = points[(i - 1) * 2 + 1]!;
    const currX = points[i * 2]!;
    const currY = points[i * 2 + 1]!;
    const nextX = points[(i + 1) * 2]!;
    const nextY = points[(i + 1) * 2 + 1]!;
    const len1 = Math.hypot(currX - prevX, currY - prevY);
    const len2 = Math.hypot(nextX - currX, nextY - currY);
    const r = Math.min(cornerRadius, len1 / 2, len2 / 2);
    if (r > 0.5) {
      ctx.arcTo(currX, currY, nextX, nextY, r);
    } else {
      ctx.lineTo(currX, currY);
    }
  }
  ctx.lineTo(points[(count - 1) * 2]!, points[(count - 1) * 2 + 1]!);
}

/** 生成带可选圆角的 SVG path `d` 字符串（供导出 SVG 使用） */
export function buildRoundedPolylineSvgPath(
  points: readonly number[],
  cornerRadius: number
): string {
  if (points.length < 4) return '';
  const count = Math.floor(points.length / 2);
  const parts: string[] = [`M ${points[0]!} ${points[1]!}`];
  if (cornerRadius <= 0 || count <= 2) {
    for (let i = 1; i < count; i++) {
      parts.push(`L ${points[i * 2]!} ${points[i * 2 + 1]!}`);
    }
    return parts.join(' ');
  }
  for (let i = 1; i < count - 1; i++) {
    const prevX = points[(i - 1) * 2]!;
    const prevY = points[(i - 1) * 2 + 1]!;
    const currX = points[i * 2]!;
    const currY = points[i * 2 + 1]!;
    const nextX = points[(i + 1) * 2]!;
    const nextY = points[(i + 1) * 2 + 1]!;
    const d1x = currX - prevX;
    const d1y = currY - prevY;
    const d2x = nextX - currX;
    const d2y = nextY - currY;
    const len1 = Math.hypot(d1x, d1y);
    const len2 = Math.hypot(d2x, d2y);
    const r = Math.min(cornerRadius, len1 / 2, len2 / 2);
    if (r > 0.5 && len1 > 0 && len2 > 0) {
      const startX = currX - (d1x / len1) * r;
      const startY = currY - (d1y / len1) * r;
      const endX = currX + (d2x / len2) * r;
      const endY = currY + (d2y / len2) * r;
      parts.push(`L ${startX.toFixed(2)} ${startY.toFixed(2)}`);
      parts.push(`Q ${currX.toFixed(2)} ${currY.toFixed(2)} ${endX.toFixed(2)} ${endY.toFixed(2)}`);
    } else {
      parts.push(`L ${currX} ${currY}`);
    }
  }
  parts.push(`L ${points[(count - 1) * 2]!} ${points[(count - 1) * 2 + 1]!}`);
  return parts.join(' ');
}

/**
 * 找出所有与指定元素集合存在起点或终点绑定的连线 ID（拖拽时自动提升至 InteractionLayer 实时重算）
 */
export function findBoundConnectorIds(
  elementIds: ReadonlySet<string>,
  elements: Record<string, BoardElement>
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

export const CONNECTOR_ARROW_HEAD_OPTIONS: ReadonlyArray<{
  readonly id: BoardConnectorElement['endArrow'];
  readonly label: string;
}> = [
  { id: 'none', get label() { return t('board:connectorHeads.none'); } },
  { id: 'arrow', get label() { return t('board:connectorHeads.arrow'); } },
  { id: 'open', get label() { return t('board:connectorHeads.open'); } },
  { id: 'triangle-open', get label() { return t('board:connectorHeads.triangleOpen'); } },
  { id: 'diamond', get label() { return t('board:connectorHeads.diamond'); } },
  { id: 'diamond-open', get label() { return t('board:connectorHeads.diamondOpen'); } },
  { id: 'circle', get label() { return t('board:connectorHeads.circle'); } },
  { id: 'circle-open', get label() { return t('board:connectorHeads.circleOpen'); } },
  { id: 'bar', get label() { return t('board:connectorHeads.bar'); } },
];

/** 计算连线起点与终点处的切线角度（弧度，指向端点外侧） */
export function getConnectorEndpointAngles(points: readonly number[]): {
  startAngle: number;
  endAngle: number;
} {
  if (points.length < 4) {
    return { startAngle: Math.PI, endAngle: 0 };
  }
  const sx = points[0]!;
  const sy = points[1]!;
  let sNextX = points[2]!;
  let sNextY = points[3]!;
  for (let i = 2; i + 1 < points.length; i += 2) {
    if (Math.hypot(points[i]! - sx, points[i + 1]! - sy) > 0.5) {
      sNextX = points[i]!;
      sNextY = points[i + 1]!;
      break;
    }
  }
  const ex = points[points.length - 2]!;
  const ey = points[points.length - 1]!;
  let ePrevX = points[points.length - 4]!;
  let ePrevY = points[points.length - 3]!;
  for (let i = points.length - 4; i >= 0; i -= 2) {
    if (Math.hypot(ex - points[i]!, ey - points[i + 1]!) > 0.5) {
      ePrevX = points[i]!;
      ePrevY = points[i + 1]!;
      break;
    }
  }
  return {
    // 起点箭头朝向起点外侧（从第 2 点指向起点）
    startAngle: Math.atan2(sy - sNextY, sx - sNextX),
    // 终点箭头朝向终点外侧（从倒数第 2 点指向终点）
    endAngle: Math.atan2(ey - ePrevY, ex - ePrevX),
  };
}

/** 在 Board 2D 上下文绘制连线端点箭头（x, y 为端点坐标，angle 为指向外侧的弧度） */
export function drawConnectorArrowHead(
  ctx: CanvasRenderingContext2D,
  kind: BoardConnectorElement['endArrow'],
  x: number,
  y: number,
  angle: number,
  strokeColor: string,
  strokeWidth: number,
  hollowFill: string
): void {
  if (kind === 'none') return;
  const size = Math.max(8, Math.min(14, 7 + strokeWidth * 1.4));
  ctx.save();
  ctx.translate(x, y);
  ctx.rotate(angle);
  ctx.strokeStyle = strokeColor;
  ctx.fillStyle = strokeColor;
  ctx.lineWidth = Math.max(1.5, strokeWidth);
  ctx.lineCap = 'round';
  ctx.lineJoin = 'round';

  switch (kind) {
    case 'arrow': {
      ctx.beginPath();
      ctx.moveTo(0, 0);
      ctx.lineTo(-size, -size * 0.48);
      ctx.lineTo(-size, size * 0.48);
      ctx.closePath();
      ctx.fill();
      break;
    }
    case 'open': {
      ctx.beginPath();
      ctx.moveTo(-size * 0.95, -size * 0.5);
      ctx.lineTo(0, 0);
      ctx.lineTo(-size * 0.95, size * 0.5);
      ctx.stroke();
      break;
    }
    case 'triangle-open': {
      ctx.beginPath();
      ctx.moveTo(0, 0);
      ctx.lineTo(-size, -size * 0.5);
      ctx.lineTo(-size, size * 0.5);
      ctx.closePath();
      ctx.fillStyle = hollowFill;
      ctx.fill();
      ctx.stroke();
      break;
    }
    case 'diamond': {
      const halfL = size * 0.65;
      const halfW = size * 0.45;
      ctx.beginPath();
      ctx.moveTo(0, 0);
      ctx.lineTo(-halfL, -halfW);
      ctx.lineTo(-halfL * 2, 0);
      ctx.lineTo(-halfL, halfW);
      ctx.closePath();
      ctx.fill();
      break;
    }
    case 'diamond-open': {
      const halfL = size * 0.65;
      const halfW = size * 0.45;
      ctx.beginPath();
      ctx.moveTo(0, 0);
      ctx.lineTo(-halfL, -halfW);
      ctx.lineTo(-halfL * 2, 0);
      ctx.lineTo(-halfL, halfW);
      ctx.closePath();
      ctx.fillStyle = hollowFill;
      ctx.fill();
      ctx.stroke();
      break;
    }
    case 'circle': {
      const r = size * 0.36;
      ctx.beginPath();
      ctx.arc(-r, 0, r, 0, Math.PI * 2);
      ctx.fill();
      break;
    }
    case 'circle-open': {
      const r = size * 0.36;
      ctx.beginPath();
      ctx.arc(-r, 0, r, 0, Math.PI * 2);
      ctx.fillStyle = hollowFill;
      ctx.fill();
      ctx.stroke();
      break;
    }
    case 'bar': {
      const halfH = size * 0.55;
      ctx.beginPath();
      ctx.moveTo(0, -halfH);
      ctx.lineTo(0, halfH);
      ctx.stroke();
      break;
    }
  }
  ctx.restore();
}
