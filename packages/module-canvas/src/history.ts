import type { CanvasDocumentV1, CanvasElement, CanvasElementPatch, CanvasHistoryEntry } from './types';

function cloneElement(el: CanvasElement | null): CanvasElement | null {
  if (!el) return null;
  return JSON.parse(JSON.stringify(el)) as CanvasElement;
}

/**
 * 增量补丁式画板独立撤销/重做历史栈（Patch-based Undo/Redo）。
 * 连续拖拽或变形在 pointerup 时合并为单条原子补丁记录，避免全量深拷贝内存膨胀。
 */
export class CanvasHistoryStack {
  private undoStack: CanvasHistoryEntry[] = [];
  private redoStack: CanvasHistoryEntry[] = [];

  constructor(private readonly maxDepth = 150) {}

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

  push(entry: CanvasHistoryEntry): void {
    if (entry.patches.length === 0 && !entry.groupsBefore && !entry.groupsAfter) {
      return;
    }
    const safeEntry: CanvasHistoryEntry = {
      label: entry.label,
      patches: entry.patches.map((p) => ({
        elementId: p.elementId,
        before: cloneElement(p.before),
        after: cloneElement(p.after),
      })),
      groupsBefore: entry.groupsBefore
        ? (JSON.parse(JSON.stringify(entry.groupsBefore)) as CanvasDocumentV1['groups'])
        : undefined,
      groupsAfter: entry.groupsAfter
        ? (JSON.parse(JSON.stringify(entry.groupsAfter)) as CanvasDocumentV1['groups'])
        : undefined,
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
      groups: entry.groupsBefore
        ? (JSON.parse(JSON.stringify(entry.groupsBefore)) as CanvasDocumentV1['groups'])
        : doc.groups,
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
      groups: entry.groupsAfter
        ? (JSON.parse(JSON.stringify(entry.groupsAfter)) as CanvasDocumentV1['groups'])
        : doc.groups,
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
    if (JSON.stringify(before) !== JSON.stringify(after)) {
      patches.push({ elementId: id, before, after });
    }
  }
  return patches;
}
