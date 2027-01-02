import type { MindmapDocumentV1 } from './types';

export interface MindmapHistorySnapshot {
  readonly doc: MindmapDocumentV1;
  readonly selectedId?: string;
}

/**
 * 思维导图独立撤销/重做历史栈
 * 因为 model.ts 严格采用不可变数据结构更新，直接保存不可变引用即可实现结构共享，
 * 避免每步 JSON.parse(JSON.stringify) 带来的 GC 与内存开销，同时恢复撤销/重做前的选中节点。
 */
export class MindmapHistoryStack {
  private undoStack: MindmapHistorySnapshot[] = [];
  private redoStack: MindmapHistorySnapshot[] = [];
  private lastMergeKey: string | null = null;
  private lastMergeAt = 0;

  constructor(private readonly maxDepth = 100) {}

  clear(): void {
    this.undoStack = [];
    this.redoStack = [];
    this.lastMergeKey = null;
    this.lastMergeAt = 0;
  }

  get canUndo(): boolean {
    return this.undoStack.length > 0;
  }

  get canRedo(): boolean {
    return this.redoStack.length > 0;
  }

  recordBeforeChange(
    currentDoc: MindmapDocumentV1,
    selectedId?: string,
    mergeKey?: string
  ): void {
    const now = Date.now();
    if (
      mergeKey &&
      this.lastMergeKey === mergeKey &&
      now - this.lastMergeAt < 500 &&
      this.undoStack.length > 0
    ) {
      this.lastMergeAt = now;
      this.redoStack = [];
      return;
    }
    this.undoStack.push({ doc: currentDoc, selectedId });
    if (this.undoStack.length > this.maxDepth) {
      this.undoStack.shift();
    }
    this.redoStack = [];
    this.lastMergeKey = mergeKey ?? null;
    this.lastMergeAt = now;
  }

  undoWithState(
    currentDoc: MindmapDocumentV1,
    currentSelectedId?: string
  ): MindmapHistorySnapshot | null {
    const prev = this.undoStack.pop();
    if (!prev) return null;
    this.lastMergeKey = null;
    this.redoStack.push({ doc: currentDoc, selectedId: currentSelectedId });
    return prev;
  }

  redoWithState(
    currentDoc: MindmapDocumentV1,
    currentSelectedId?: string
  ): MindmapHistorySnapshot | null {
    const next = this.redoStack.pop();
    if (!next) return null;
    this.lastMergeKey = null;
    this.undoStack.push({ doc: currentDoc, selectedId: currentSelectedId });
    return next;
  }

  undo(currentDoc: MindmapDocumentV1): MindmapDocumentV1 | null {
    return this.undoWithState(currentDoc)?.doc ?? null;
  }

  redo(currentDoc: MindmapDocumentV1): MindmapDocumentV1 | null {
    return this.redoWithState(currentDoc)?.doc ?? null;
  }
}
