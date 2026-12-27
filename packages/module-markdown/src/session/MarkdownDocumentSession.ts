import type { JSONContent } from '@tiptap/core';
import {
  mapBlockAnchorToMarkdownOffset,
  mapMarkdownOffsetToBlockAnchor,
  parseMarkdownToUnifiedDoc,
  serializeUnifiedDocLossless,
  type CursorBlockAnchor,
  type MarkdownSourceSnapshot,
  type SerializeLosslessResult,
} from '@sedge/module-document';

export type SessionEditorMode = 'live' | 'source';

export interface SessionHistoryEntry {
  readonly markdown: string;
  readonly cursorOffset: number;
  readonly scrollRatio: number;
  readonly mode: SessionEditorMode;
  readonly timestamp: number;
}

export interface SessionSwitchResult {
  readonly markdown: string;
  readonly doc: JSONContent;
  readonly snapshot: MarkdownSourceSnapshot;
  readonly cursorOffset: number;
  readonly cursorAnchor: CursorBlockAnchor;
  readonly scrollRatio: number;
}

export interface SessionHistoryRestoreResult {
  readonly entry: SessionHistoryEntry;
  readonly doc: JSONContent;
  readonly snapshot: MarkdownSourceSnapshot;
  readonly cursorAnchor: CursorBlockAnchor;
}

export interface MarkdownDocumentSessionOptions {
  readonly initialMode?: SessionEditorMode;
  readonly maxHistoryDepth?: number;
  readonly coalesceMs?: number;
  readonly now?: () => number;
}

/**
 * Markdown 双模式统一会话控制器：
 * - 单一数据源：统一维护 canonical markdown、无损快照 snapshot 与统一 ProseMirror JSON doc；
 * - 双模式切换：协调预览态（RichDocumentEditor）与源码态（CodeMirror 6）的内容、光标与滚动比例；
 * - 跨模式统一 Undo/Redo 历史栈：确保在预览与源码之间交替编辑、切换后连续撤销与重做完全一致。
 */
export class MarkdownDocumentSession {
  private markdown: string;
  private snapshot: MarkdownSourceSnapshot;
  private doc: JSONContent;
  private mode: SessionEditorMode;
  private cursorOffset: number;
  private scrollRatio: number;

  private readonly maxHistoryDepth: number;
  private readonly coalesceMs: number;
  private readonly now: () => number;
  private entries: SessionHistoryEntry[];
  private historyIndex: number;

  constructor(initialMarkdown: string, options: MarkdownDocumentSessionOptions = {}) {
    this.mode = options.initialMode ?? 'live';
    this.maxHistoryDepth = options.maxHistoryDepth ?? 150;
    this.coalesceMs = options.coalesceMs ?? 500;
    this.now = options.now ?? (() => Date.now());

    const parsed = parseMarkdownToUnifiedDoc(initialMarkdown);
    this.markdown = initialMarkdown;
    this.snapshot = parsed.snapshot;
    this.doc = parsed.doc;
    this.cursorOffset = 0;
    this.scrollRatio = 0;

    this.entries = [
      {
        markdown: initialMarkdown,
        cursorOffset: 0,
        scrollRatio: 0,
        mode: this.mode,
        timestamp: this.now(),
      },
    ];
    this.historyIndex = 0;
  }

  getMarkdown(): string {
    return this.markdown;
  }

  getDoc(): JSONContent {
    return this.doc;
  }

  getSnapshot(): MarkdownSourceSnapshot {
    return this.snapshot;
  }

  getMode(): SessionEditorMode {
    return this.mode;
  }

  getCursorOffset(): number {
    return this.cursorOffset;
  }

  getScrollRatio(): number {
    return this.scrollRatio;
  }

  canUndo(): boolean {
    return this.historyIndex > 0;
  }

  canRedo(): boolean {
    return this.historyIndex < this.entries.length - 1;
  }

  getHistoryLength(): number {
    return this.entries.length;
  }

  getHistoryIndex(): number {
    return this.historyIndex;
  }

  private pushHistoryEntry(
    nextMarkdown: string,
    cursorOffset: number,
    scrollRatio: number,
    mode: SessionEditorMode,
    forceCheckpoint = false
  ): void {
    const current = this.entries[this.historyIndex]!;
    const clampedOffset = Math.max(0, Math.min(cursorOffset, nextMarkdown.length));
    const clampedScroll = Math.max(0, Math.min(1, scrollRatio));
    const ts = this.now();

    if (nextMarkdown === current.markdown) {
      this.entries[this.historyIndex] = {
        ...current,
        cursorOffset: clampedOffset,
        scrollRatio: clampedScroll,
      };
      return;
    }

    // 丢弃重做分支
    if (this.historyIndex < this.entries.length - 1) {
      this.entries = this.entries.slice(0, this.historyIndex + 1);
    }

    const canCoalesce =
      !forceCheckpoint &&
      this.historyIndex > 0 &&
      current.mode === mode &&
      ts - current.timestamp <= this.coalesceMs;

    const nextEntry: SessionHistoryEntry = {
      markdown: nextMarkdown,
      cursorOffset: clampedOffset,
      scrollRatio: clampedScroll,
      mode,
      timestamp: ts,
    };

    if (canCoalesce) {
      this.entries[this.historyIndex] = nextEntry;
    } else {
      this.entries.push(nextEntry);
      if (this.entries.length > this.maxHistoryDepth) {
        const overflow = this.entries.length - this.maxHistoryDepth;
        this.entries = this.entries.slice(overflow);
      }
      this.historyIndex = this.entries.length - 1;
    }
  }

  /**
   * 预览模式提交变更：通过唯一无损序列化器将 ProseMirror JSON 序列化回 Markdown，
   * 并写入统一跨模式历史栈。
   */
  commitFromPreview(
    nextDoc: JSONContent,
    options?: {
      cursorAnchor?: CursorBlockAnchor;
      scrollRatio?: number;
      forceCheckpoint?: boolean;
    }
  ): SerializeLosslessResult {
    const result = serializeUnifiedDocLossless(nextDoc, this.snapshot);
    this.doc = nextDoc;
    this.markdown = result.markdown;

    if (options?.cursorAnchor) {
      this.cursorOffset = mapBlockAnchorToMarkdownOffset(result.markdown, options.cursorAnchor);
    } else {
      this.cursorOffset = Math.min(this.cursorOffset, result.markdown.length);
    }
    if (typeof options?.scrollRatio === 'number' && Number.isFinite(options.scrollRatio)) {
      this.scrollRatio = Math.max(0, Math.min(1, options.scrollRatio));
    }

    this.pushHistoryEntry(
      result.markdown,
      this.cursorOffset,
      this.scrollRatio,
      'live',
      Boolean(options?.forceCheckpoint)
    );
    return result;
  }

  /**
   * 源码模式提交变更：直接更新 canonical markdown 并写入统一跨模式历史栈。
   */
  commitFromSource(
    nextMarkdown: string,
    options?: {
      cursorOffset?: number;
      scrollRatio?: number;
      forceCheckpoint?: boolean;
    }
  ): boolean {
    const changed = nextMarkdown !== this.markdown;
    this.markdown = nextMarkdown;
    if (typeof options?.cursorOffset === 'number' && Number.isFinite(options.cursorOffset)) {
      this.cursorOffset = Math.max(0, Math.min(options.cursorOffset, nextMarkdown.length));
    } else {
      this.cursorOffset = Math.min(this.cursorOffset, nextMarkdown.length);
    }
    if (typeof options?.scrollRatio === 'number' && Number.isFinite(options.scrollRatio)) {
      this.scrollRatio = Math.max(0, Math.min(1, options.scrollRatio));
    }

    this.pushHistoryEntry(
      nextMarkdown,
      this.cursorOffset,
      this.scrollRatio,
      'source',
      Boolean(options?.forceCheckpoint)
    );
    return changed;
  }

  /**
   * 切换编辑模式（live <-> source）：
   * 1. 先刷出并固化切出前的最后一次修改为显式历史检查点；
   * 2. 计算精准的光标锚点/偏移映射与滚动比例；
   * 3. 刷新无损快照与统一文档模型，返回切入端所需的完整状态。
   */
  switchMode(
    targetMode: SessionEditorMode,
    outgoing?: {
      markdown?: string;
      doc?: JSONContent;
      cursorOffset?: number;
      cursorAnchor?: CursorBlockAnchor;
      scrollRatio?: number;
    }
  ): SessionSwitchResult {
    if (this.mode === 'live' && outgoing?.doc) {
      this.commitFromPreview(outgoing.doc, {
        cursorAnchor: outgoing.cursorAnchor,
        scrollRatio: outgoing.scrollRatio,
        forceCheckpoint: true,
      });
    } else if (this.mode === 'source' && typeof outgoing?.markdown === 'string') {
      this.commitFromSource(outgoing.markdown, {
        cursorOffset: outgoing.cursorOffset,
        scrollRatio: outgoing.scrollRatio,
        forceCheckpoint: true,
      });
    } else {
      if (outgoing?.cursorAnchor) {
        this.cursorOffset = mapBlockAnchorToMarkdownOffset(this.markdown, outgoing.cursorAnchor);
      } else if (typeof outgoing?.cursorOffset === 'number') {
        this.cursorOffset = Math.max(0, Math.min(outgoing.cursorOffset, this.markdown.length));
      }
      if (typeof outgoing?.scrollRatio === 'number' && Number.isFinite(outgoing.scrollRatio)) {
        this.scrollRatio = Math.max(0, Math.min(1, outgoing.scrollRatio));
      }
    }

    // 每次模式切换时重新建立最新原文的无损快照，确保切入预览态后以最新源码为基准
    const parsed = parseMarkdownToUnifiedDoc(this.markdown);
    this.doc = parsed.doc;
    this.snapshot = parsed.snapshot;
    this.mode = targetMode;

    const cursorAnchor = mapMarkdownOffsetToBlockAnchor(this.markdown, this.cursorOffset);
    return {
      markdown: this.markdown,
      doc: this.doc,
      snapshot: this.snapshot,
      cursorOffset: this.cursorOffset,
      cursorAnchor,
      scrollRatio: this.scrollRatio,
    };
  }

  /**
   * 统一跨模式撤销：无论上一步是在预览还是源码模式完成，均按唯一时间线精确回退。
   */
  undo(): SessionHistoryRestoreResult | null {
    if (!this.canUndo()) return null;
    this.historyIndex -= 1;
    return this.restoreCurrentHistoryEntry();
  }

  /**
   * 统一跨模式重做：无论下一步是在预览还是源码模式完成，均按唯一时间线精确前进。
   */
  redo(): SessionHistoryRestoreResult | null {
    if (!this.canRedo()) return null;
    this.historyIndex += 1;
    return this.restoreCurrentHistoryEntry();
  }

  private restoreCurrentHistoryEntry(): SessionHistoryRestoreResult {
    const entry = this.entries[this.historyIndex]!;
    const parsed = parseMarkdownToUnifiedDoc(entry.markdown);
    this.markdown = entry.markdown;
    this.doc = parsed.doc;
    this.snapshot = parsed.snapshot;
    this.cursorOffset = Math.max(0, Math.min(entry.cursorOffset, entry.markdown.length));
    this.scrollRatio = entry.scrollRatio;

    return {
      entry,
      doc: this.doc,
      snapshot: this.snapshot,
      cursorAnchor: mapMarkdownOffsetToBlockAnchor(entry.markdown, this.cursorOffset),
    };
  }

  /**
   * 顶部属性面板修改 YAML Front Matter 时提交变更：
   * 刷新无损快照与统一文档模型，并作为显式检查点写入跨模式历史栈（支持 Ctrl/Cmd+Z 撤销）。
   */
  updateFrontmatterMarkdown(nextMarkdown: string): SessionSwitchResult {
    const parsed = parseMarkdownToUnifiedDoc(nextMarkdown);
    this.markdown = nextMarkdown;
    this.doc = parsed.doc;
    this.snapshot = parsed.snapshot;
    this.cursorOffset = Math.min(this.cursorOffset, nextMarkdown.length);

    this.pushHistoryEntry(
      nextMarkdown,
      this.cursorOffset,
      this.scrollRatio,
      this.mode,
      true
    );

    return {
      markdown: this.markdown,
      doc: this.doc,
      snapshot: this.snapshot,
      cursorOffset: this.cursorOffset,
      cursorAnchor: mapMarkdownOffsetToBlockAnchor(this.markdown, this.cursorOffset),
      scrollRatio: this.scrollRatio,
    };
  }

  /**
   * 外部磁盘重载或冲突覆盖时重置会话状态与历史基线。
   */
  resetExternal(nextMarkdown: string): SessionSwitchResult {
    const parsed = parseMarkdownToUnifiedDoc(nextMarkdown);
    this.markdown = nextMarkdown;
    this.doc = parsed.doc;
    this.snapshot = parsed.snapshot;
    this.cursorOffset = 0;
    this.scrollRatio = 0;
    this.entries = [
      {
        markdown: nextMarkdown,
        cursorOffset: 0,
        scrollRatio: 0,
        mode: this.mode,
        timestamp: this.now(),
      },
    ];
    this.historyIndex = 0;

    return {
      markdown: this.markdown,
      doc: this.doc,
      snapshot: this.snapshot,
      cursorOffset: 0,
      cursorAnchor: { blockIndex: 0, textOffset: 0 },
      scrollRatio: 0,
    };
  }
}
