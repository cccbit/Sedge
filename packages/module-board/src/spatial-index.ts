import RBush from 'rbush';
import { resolveConnectorGeometry } from './connector';
import type { CanvasElement } from './types';

export interface SpatialItem {
  minX: number;
  minY: number;
  maxX: number;
  maxY: number;
  id: string;
}

export interface ViewportRect {
  minX: number;
  minY: number;
  maxX: number;
  maxY: number;
}

export function getElementBounds(
  el: CanvasElement,
  allElements: Record<string, CanvasElement>
): SpatialItem {
  if (el.type === 'connector') {
    const geom = resolveConnectorGeometry(el, allElements);
    let minX = Infinity;
    let minY = Infinity;
    let maxX = -Infinity;
    let maxY = -Infinity;
    for (let i = 0; i < geom.points.length; i += 2) {
      const px = geom.points[i]!;
      const py = geom.points[i + 1]!;
      if (px < minX) minX = px;
      if (py < minY) minY = py;
      if (px > maxX) maxX = px;
      if (py > maxY) maxY = py;
    }
    if (el.label) {
      const halfLabelW = Math.min(130, Math.max(44, el.label.length * 7 + 16));
      minX = Math.min(minX, geom.labelPosition.x - halfLabelW);
      maxX = Math.max(maxX, geom.labelPosition.x + halfLabelW);
      minY = Math.min(minY, geom.labelPosition.y - 16);
      maxY = Math.max(maxY, geom.labelPosition.y + 16);
    }
    const pad = 24;
    return {
      minX: minX - pad,
      minY: minY - pad,
      maxX: maxX + pad,
      maxY: maxY + pad,
      id: el.id,
    };
  }

  const deg = el.rotation ?? 0;
  const extraTip =
    el.type === 'shape' &&
    (el.shape === 'callout' || el.shape === 'callout-oval') &&
    el.tailTip
      ? el.tailTip
      : null;

  if (!deg && !extraTip) {
    return {
      minX: el.x,
      minY: el.y,
      maxX: el.x + el.width,
      maxY: el.y + el.height,
      id: el.id,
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
  if (extraTip) {
    corners.push({ x: extraTip.x, y: extraTip.y });
  }
  let minX = Infinity;
  let minY = Infinity;
  let maxX = -Infinity;
  let maxY = -Infinity;
  for (const c of corners) {
    const wx = deg ? el.x + c.x * cos - c.y * sin : el.x + c.x;
    const wy = deg ? el.y + c.x * sin + c.y * cos : el.y + c.y;
    if (wx < minX) minX = wx;
    if (wy < minY) minY = wy;
    if (wx > maxX) maxX = wx;
    if (wy > maxY) maxY = wy;
  }
  return { minX, minY, maxX, maxY, id: el.id };
}

/**
 * 基于 rbush R-Tree 的画板空间索引与视口裁剪器。
 * 保障数千对象画板平移缩放时仅挂载屏幕视口范围内的可见图元。
 */
export class CanvasSpatialIndex {
  private readonly tree = new RBush<SpatialItem>();

  rebuild(elements: Record<string, CanvasElement>): void {
    this.tree.clear();
    const items: SpatialItem[] = [];
    for (const el of Object.values(elements)) {
      items.push(getElementBounds(el, elements));
    }
    if (items.length > 0) {
      this.tree.load(items);
    }
  }

  queryViewport(rect: ViewportRect, padding = 160): Set<string> {
    const hits = this.tree.search({
      minX: rect.minX - padding,
      minY: rect.minY - padding,
      maxX: rect.maxX + padding,
      maxY: rect.maxY + padding,
    });
    const ids = new Set<string>();
    for (const h of hits) {
      ids.add(h.id);
    }
    return ids;
  }

  queryMarquee(rect: ViewportRect): string[] {
    return this.tree.search(rect).map((h) => h.id);
  }
}
