import type { CanvasDocumentV1, CanvasElement, CanvasElementPatch, CanvasHistoryEntry } from './types';

function cloneElement(el: CanvasElement | null): CanvasElement | null {
  if (!el) return null;
  return structuredClone(el);
}

function cloneGroups(groups: CanvasDocumentV1['groups'] | undefined): CanvasDocumentV1['groups'] | undefined {
  if (!groups) return undefined;
  return structuredClone(groups);
}

interface StoredHistoryEntry extends CanvasHistoryEntry {
  timestamp: number;
}

/**
 * 增量补丁式画板独立撤销/重做历史栈（Patch-based Undo/Redo）。
 * 连续拖拽或变形在 pointerup 时合并为单条原子补丁记录，避免全量深拷贝内存膨胀；
 * 同时支持短时间窗口内的同类微调（如方向键微调、连续调色/调字号）自动合并。
 */
export class CanvasHistoryStack {
  private undoStack: StoredHistoryEntry[] = [];
  private redoStack: StoredHistoryEntry[] = [];

  constructor(
    private readonly maxDepth = 150,
    private readonly coalesceWindowMs = 400
  ) {}

  clear(): void {
    this.undoStack = [];
    this.redoStack = [];
  }

  get canUndo(): boolean {
    return this.undoStack.length > 0;
  }

  get canRedo(): boolean {
    return this.redoStack.length > 0;
  }

  get depth(): { undo: number; redo: number } {
    return { undo: this.undoStack.length, redo: this.redoStack.length };
  }

  push(entry: CanvasHistoryEntry, now = Date.now()): void {
    if (entry.patches.length === 0 && !entry.groupsBefore && !entry.groupsAfter) {
      return;
    }

    const safePatches: CanvasElementPatch[] = entry.patches.map((p) => ({
      elementId: p.elementId,
      before: cloneElement(p.before),
      after: cloneElement(p.after),
    }));

    // 短时间窗口内：同类 label、不涉及分组变更、不涉及新增/删除、且作用于同一组元素时自动合并
    const top = this.undoStack[this.undoStack.length - 1];
    if (
      top &&
      this.coalesceWindowMs > 0 &&
      now - top.timestamp <= this.coalesceWindowMs &&
      top.label === entry.label &&
      !top.groupsBefore &&
      !top.groupsAfter &&
      !entry.groupsBefore &&
      !entry.groupsAfter &&
      top.patches.length === safePatches.length &&
      top.patches.every((p) => p.before !== null && p.after !== null) &&
      safePatches.every((p) => p.before !== null && p.after !== null)
    ) {
      const patchById = new Map(safePatches.map((p) => [p.elementId, p]));
      const sameTargetSet = top.patches.every((p) => patchById.has(p.elementId));
      if (sameTargetSet) {
        top.patches = top.patches.map((prevPatch) => ({
          elementId: prevPatch.elementId,
          before: prevPatch.before,
          after: patchById.get(prevPatch.elementId)!.after,
        }));
        top.timestamp = now;
        this.redoStack = [];
        return;
      }
    }

    const safeEntry: StoredHistoryEntry = {
      label: entry.label,
      patches: safePatches,
      groupsBefore: cloneGroups(entry.groupsBefore),
      groupsAfter: cloneGroups(entry.groupsAfter),
      timestamp: now,
    };

    this.undoStack.push(safeEntry);
    if (this.undoStack.length > this.maxDepth) {
      this.undoStack.shift();
    }
    this.redoStack = [];
  }

  undo(doc: CanvasDocumentV1): CanvasDocumentV1 | null {
    const entry = this.undoStack.pop();
    if (!entry) return null;

    const nextElements = { ...doc.elements };
    for (let i = entry.patches.length - 1; i >= 0; i -= 1) {
      const patch = entry.patches[i]!;
      if (patch.before === null) {
        delete nextElements[patch.elementId];
      } else {
        nextElements[patch.elementId] = cloneElement(patch.before)!;
      }
    }

    this.redoStack.push(entry);
    return {
      ...doc,
      elements: nextElements,
      groups: entry.groupsBefore ? cloneGroups(entry.groupsBefore)! : doc.groups,
    };
  }

  redo(doc: CanvasDocumentV1): CanvasDocumentV1 | null {
    const entry = this.redoStack.pop();
    if (!entry) return null;

    const nextElements = { ...doc.elements };
    for (const patch of entry.patches) {
      if (patch.after === null) {
        delete nextElements[patch.elementId];
      } else {
        nextElements[patch.elementId] = cloneElement(patch.after)!;
      }
    }

    this.undoStack.push(entry);
    return {
      ...doc,
      elements: nextElements,
      groups: entry.groupsAfter ? cloneGroups(entry.groupsAfter)! : doc.groups,
    };
  }
}

export function buildPatchesFromDiff(
  beforeMap: Record<string, CanvasElement>,
  afterMap: Record<string, CanvasElement>,
  touchedIds: Iterable<string>
): CanvasElementPatch[] {
  const patches: CanvasElementPatch[] = [];
  const seen = new Set<string>();
  for (const id of touchedIds) {
    if (seen.has(id)) continue;
    seen.add(id);
    const before = beforeMap[id] ?? null;
    const after = afterMap[id] ?? null;
    if (before === after) continue;
    if (JSON.stringify(before) !== JSON.stringify(after)) {
      patches.push({ elementId: id, before, after });
    }
  }
  return patches;
}
