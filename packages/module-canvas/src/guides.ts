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

    const cLeft = el.x;
    const cCenterX = el.x + el.width / 2;
    const cRight = el.x + el.width;
    const cTop = el.y;
    const cCenterY = el.y + el.height / 2;
    const cBottom = el.y + el.height;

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
