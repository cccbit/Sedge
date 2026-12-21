import type { MindmapDocumentV1 } from './types';

function cloneDoc(doc: MindmapDocumentV1): MindmapDocumentV1 {
  return JSON.parse(JSON.stringify(doc)) as MindmapDocumentV1;
}

/**
 * 思维导图独立撤销/重做历史栈
 */
export class MindmapHistoryStack {
  private undoStack: MindmapDocumentV1[] = [];
  private redoStack: MindmapDocumentV1[] = [];

  constructor(private readonly maxDepth = 100) {}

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

  recordBeforeChange(currentDoc: MindmapDocumentV1): void {
    this.undoStack.push(cloneDoc(currentDoc));
    if (this.undoStack.length > this.maxDepth) {
      this.undoStack.shift();
    }
    this.redoStack = [];
  }

  undo(currentDoc: MindmapDocumentV1): MindmapDocumentV1 | null {
    const prev = this.undoStack.pop();
    if (!prev) return null;
    this.redoStack.push(cloneDoc(currentDoc));
    return prev;
  }

  redo(currentDoc: MindmapDocumentV1): MindmapDocumentV1 | null {
    const next = this.redoStack.pop();
    if (!next) return null;
    this.undoStack.push(cloneDoc(currentDoc));
    return next;
  }
}
