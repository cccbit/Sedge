import type { CanvasElement } from './types';

export interface AlignmentGuideLine {
  orientation: 'vertical' | 'horizontal';
  position: number;
  start: number;
  end: number;
}

export interface SnapResult {
  x: number;
  y: number;
  guides: AlignmentGuideLine[];
}

const SNAP_THRESHOLD = 6;

function getRotatedRectBounds(el: CanvasElement): {
  minX: number;
  minY: number;
  maxX: number;
  maxY: number;
} {
  const deg = el.rotation ?? 0;
  if (!deg) {
    return { minX: el.x, minY: el.y, maxX: el.x + el.width, maxY: el.y + el.height };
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
  return { minX, minY, maxX, maxY };
}

/**
 * 智能边缘与中心线对齐磁吸计算器
 */
export function computeSmartGuides(
  movingRect: { x: number; y: number; width: number; height: number },
  excludeIds: ReadonlySet<string>,
  candidates: readonly CanvasElement[],
  threshold = SNAP_THRESHOLD
): SnapResult {
  const guides: AlignmentGuideLine[] = [];
  let snappedX = movingRect.x;
  let snappedY = movingRect.y;

  const mLeft = movingRect.x;
  const mCenterX = movingRect.x + movingRect.width / 2;
  const mRight = movingRect.x + movingRect.width;
  const mTop = movingRect.y;
  const mCenterY = movingRect.y + movingRect.height / 2;
  const mBottom = movingRect.y + movingRect.height;

  let bestDx = threshold + 1;
  let bestVGuide: AlignmentGuideLine | null = null;
  let bestDy = threshold + 1;
  let bestHGuide: AlignmentGuideLine | null = null;

  for (const el of candidates) {
    if (excludeIds.has(el.id) || el.type === 'connector') continue;

    const bounds = getRotatedRectBounds(el);
    const cLeft = bounds.minX;
    const cCenterX = (bounds.minX + bounds.maxX) / 2;
    const cRight = bounds.maxX;
    const cTop = bounds.minY;
    const cCenterY = (bounds.minY + bounds.maxY) / 2;
    const cBottom = bounds.maxY;

    const vPairs: Array<[number, number, number]> = [
      [mLeft, cLeft, cLeft],
      [mLeft, cRight, cRight],
      [mCenterX, cCenterX, cCenterX - movingRect.width / 2],
      [mRight, cLeft, cLeft - movingRect.width],
      [mRight, cRight, cRight - movingRect.width],
    ];

    for (const [mVal, cVal, targetX] of vPairs) {
      const diff = Math.abs(mVal - cVal);
      if (diff <= threshold && diff < bestDx) {
        bestDx = diff;
        snappedX = targetX;
        bestVGuide = {
          orientation: 'vertical',
          position: cVal,
          start: Math.min(mTop, cTop) - 24,
          end: Math.max(mBottom, cBottom) + 24,
        };
      }
    }

    const hPairs: Array<[number, number, number]> = [
      [mTop, cTop, cTop],
      [mTop, cBottom, cBottom],
      [mCenterY, cCenterY, cCenterY - movingRect.height / 2],
      [mBottom, cTop, cTop - movingRect.height],
      [mBottom, cBottom, cBottom - movingRect.height],
    ];

    for (const [mVal, cVal, targetY] of hPairs) {
      const diff = Math.abs(mVal - cVal);
      if (diff <= threshold && diff < bestDy) {
        bestDy = diff;
        snappedY = targetY;
        bestHGuide = {
          orientation: 'horizontal',
          position: cVal,
          start: Math.min(mLeft, cLeft) - 24,
          end: Math.max(mRight, cRight) + 24,
        };
      }
    }
  }

  if (bestVGuide) guides.push(bestVGuide);
  if (bestHGuide) guides.push(bestHGuide);

  return { x: snappedX, y: snappedY, guides };
}
