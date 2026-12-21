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
    const pad = 24;
    return {
      minX: minX - pad,
      minY: minY - pad,
      maxX: maxX + pad,
      maxY: maxY + pad,
      id: el.id,
    };
  }

  return {
    minX: el.x,
    minY: el.y,
    maxX: el.x + el.width,
    maxY: el.y + el.height,
    id: el.id,
  };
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
