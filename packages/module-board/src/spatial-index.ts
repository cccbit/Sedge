import RBush from 'rbush';
import { resolveConnectorGeometry } from './connector';
import type { BoardElement } from './types';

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
  el: BoardElement,
  allElements: Record<string, BoardElement>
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
export class BoardSpatialIndex {
  private readonly tree = new RBush<SpatialItem>();
  private readonly itemById = new Map<string, SpatialItem>();
  private readonly elById = new Map<string, BoardElement>();

  rebuild(elements: Record<string, BoardElement>): void {
    this.tree.clear();
    this.itemById.clear();
    this.elById.clear();
    const items: SpatialItem[] = [];
    for (const el of Object.values(elements)) {
      const item = getElementBounds(el, elements);
      items.push(item);
      this.itemById.set(el.id, item);
      this.elById.set(el.id, el);
    }
    if (items.length > 0) {
      this.tree.load(items);
    }
  }

  /**
   * 增量同步 RBush 空间索引：仅更新发生引用变更的图元及其关联连线，
   * 变更比例超过 25% 或首次初始化时自动回退至批量 load。
   */
  syncDiff(elements: Record<string, BoardElement>): void {
    if (this.itemById.size === 0) {
      this.rebuild(elements);
      return;
    }

    const nextKeys = Object.keys(elements);
    const removedIds: string[] = [];
    for (const id of this.elById.keys()) {
      if (!(id in elements)) {
        removedIds.push(id);
      }
    }

    const changedIds = new Set<string>();
    for (const id of nextKeys) {
      const el = elements[id]!;
      if (this.elById.get(id) !== el) {
        changedIds.add(id);
      }
    }

    if (removedIds.length === 0 && changedIds.size === 0) {
      return;
    }

    // 任意绑定端点的连线在两端图元变化时也需要刷新包围盒
    if (changedIds.size > 0 || removedIds.length > 0) {
      const touchedEndpoints = new Set<string>(changedIds);
      for (const id of removedIds) touchedEndpoints.add(id);
      for (const id of nextKeys) {
        if (changedIds.has(id)) continue;
        const el = elements[id]!;
        if (el.type === 'connector') {
          const startId = el.startBinding?.elementId;
          const endId = el.endBinding?.elementId;
          if (
            (startId && touchedEndpoints.has(startId)) ||
            (endId && touchedEndpoints.has(endId))
          ) {
            changedIds.add(id);
          }
        }
      }
    }

    const totalChanges = removedIds.length + changedIds.size;
    if (totalChanges > Math.max(32, Math.floor(nextKeys.length * 0.25))) {
      this.rebuild(elements);
      return;
    }

    for (const id of removedIds) {
      const oldItem = this.itemById.get(id);
      if (oldItem) this.tree.remove(oldItem);
      this.itemById.delete(id);
      this.elById.delete(id);
    }

    for (const id of changedIds) {
      const oldItem = this.itemById.get(id);
      if (oldItem) this.tree.remove(oldItem);
      const el = elements[id]!;
      const nextItem = getElementBounds(el, elements);
      this.tree.insert(nextItem);
      this.itemById.set(id, nextItem);
      this.elById.set(id, el);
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
