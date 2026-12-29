import type { CanvasPathElement, CanvasPoint } from './types';

function perpendicularDistance(pt: CanvasPoint, lineStart: CanvasPoint, lineEnd: CanvasPoint): number {
  const dx = lineEnd.x - lineStart.x;
  const dy = lineEnd.y - lineStart.y;
  const lenSq = dx * dx + dy * dy;
  if (lenSq === 0) {
    return Math.hypot(pt.x - lineStart.x, pt.y - lineStart.y);
  }
  const t = Math.max(0, Math.min(1, ((pt.x - lineStart.x) * dx + (pt.y - lineStart.y) * dy) / lenSq));
  const projX = lineStart.x + t * dx;
  const projY = lineStart.y + t * dy;
  return Math.hypot(pt.x - projX, pt.y - projY);
}

/**
 * Ramer-Douglas-Peucker 折线抽稀算法，压缩自由画笔采样点数量同时保持曲线平滑。
 */
export function simplifyPolyline(points: readonly CanvasPoint[], epsilon = 1.6): CanvasPoint[] {
  if (points.length <= 2) return [...points];
  let maxDist = 0;
  let splitIndex = 0;
  const start = points[0]!;
  const end = points[points.length - 1]!;

  for (let i = 1; i < points.length - 1; i += 1) {
    const d = perpendicularDistance(points[i]!, start, end);
    if (d > maxDist) {
      maxDist = d;
      splitIndex = i;
    }
  }

  if (maxDist > epsilon) {
    const left = simplifyPolyline(points.slice(0, splitIndex + 1), epsilon);
    const right = simplifyPolyline(points.slice(splitIndex), epsilon);
    return [...left.slice(0, -1), ...right];
  }
  return [start, end];
}

export interface NormalizedStroke {
  x: number;
  y: number;
  width: number;
  height: number;
  points: number[];
}

/**
 * 将世界坐标点集归一化为相对于外接矩形左上角 (x, y) 的局部扁平数组。
 */
export function normalizeStrokePoints(
  worldPoints: readonly CanvasPoint[],
  padding = 4
): NormalizedStroke | null {
  if (worldPoints.length < 2) return null;
  let minX = Infinity;
  let minY = Infinity;
  let maxX = -Infinity;
  let maxY = -Infinity;
  for (const p of worldPoints) {
    if (p.x < minX) minX = p.x;
    if (p.y < minY) minY = p.y;
    if (p.x > maxX) maxX = p.x;
    if (p.y > maxY) maxY = p.y;
  }
  const originX = Math.round((minX - padding) * 10) / 10;
  const originY = Math.round((minY - padding) * 10) / 10;
  const width = Math.max(8, Math.round((maxX - minX + padding * 2) * 10) / 10);
  const height = Math.max(8, Math.round((maxY - minY + padding * 2) * 10) / 10);
  const flat: number[] = [];
  for (const p of worldPoints) {
    flat.push(
      Math.round((p.x - originX) * 10) / 10,
      Math.round((p.y - originY) * 10) / 10
    );
  }
  return { x: originX, y: originY, width, height, points: flat };
}

function toWorldPoints(el: CanvasPathElement): CanvasPoint[] {
  const deg = el.rotation ?? 0;
  const rad = (deg * Math.PI) / 180;
  const cos = Math.cos(rad);
  const sin = Math.sin(rad);
  const out: CanvasPoint[] = [];
  for (let i = 0; i + 1 < el.points.length; i += 2) {
    const lx = el.points[i]!;
    const ly = el.points[i + 1]!;
    if (!deg) {
      out.push({ x: el.x + lx, y: el.y + ly });
    } else {
      out.push({
        x: el.x + lx * cos - ly * sin,
        y: el.y + lx * sin + ly * cos,
      });
    }
  }
  return out;
}

function segmentIntersectsCircle(
  a: CanvasPoint,
  b: CanvasPoint,
  cx: number,
  cy: number,
  r: number
): boolean {
  return perpendicularDistance({ x: cx, y: cy }, a, b) <= r;
}

/**
 * 局部橡皮擦：对单条自由画笔路径执行圆形擦除，并将剩余片段拆分为 0、1 或多条独立的归一化路径。
 */
export function eraseStrokeWithCircle(
  el: CanvasPathElement,
  cx: number,
  cy: number,
  radius: number,
  createId: (prefix: string) => string
): { changed: boolean; replacements: CanvasPathElement[] } {
  if (el.locked) return { changed: false, replacements: [el] };

  const effectiveR = radius + el.strokeWidth / 2;
  const pts = toWorldPoints(el);
  if (pts.length < 2) return { changed: false, replacements: [] };

  // 快速包围盒剪枝
  let minX = Infinity;
  let minY = Infinity;
  let maxX = -Infinity;
  let maxY = -Infinity;
  for (const p of pts) {
    if (p.x < minX) minX = p.x;
    if (p.y < minY) minY = p.y;
    if (p.x > maxX) maxX = p.x;
    if (p.y > maxY) maxY = p.y;
  }
  if (
    cx + effectiveR < minX ||
    cx - effectiveR > maxX ||
    cy + effectiveR < minY ||
    cy - effectiveR > maxY
  ) {
    return { changed: false, replacements: [el] };
  }

  // 将处于擦除圆内或被擦除圆穿过的段打断
  const segments: CanvasPoint[][] = [];
  let current: CanvasPoint[] = [];
  let hitAny = false;

  for (let i = 0; i < pts.length; i += 1) {
    const p = pts[i]!;
    const inside = Math.hypot(p.x - cx, p.y - cy) <= effectiveR;
    const prev = i > 0 ? pts[i - 1]! : null;
    const segCut = prev ? segmentIntersectsCircle(prev, p, cx, cy, effectiveR) : false;

    if (inside || segCut) {
      hitAny = true;
      if (current.length >= 2) {
        segments.push(current);
      }
      current = inside ? [] : [p];
    } else {
      current.push(p);
    }
  }
  if (current.length >= 2) {
    segments.push(current);
  }

  if (!hitAny) {
    return { changed: false, replacements: [el] };
  }

  const replacements: CanvasPathElement[] = [];
  segments.forEach((seg, idx) => {
    const normalized = normalizeStrokePoints(seg);
    if (!normalized) return;
    replacements.push({
      ...el,
      id: idx === 0 ? el.id : createId('path'),
      ...(idx > 0 ? { groupId: undefined } : {}),
      x: normalized.x,
      y: normalized.y,
      width: normalized.width,
      height: normalized.height,
      rotation: 0,
      points: normalized.points,
    });
  });

  return { changed: true, replacements };
}
