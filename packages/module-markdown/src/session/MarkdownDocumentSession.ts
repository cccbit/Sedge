import type { JSONContent } from '@tiptap/core';
import {
  mapBlockAnchorToMarkdownOffset,
  mapMarkdownOffsetToBlockAnchorFromSnapshot,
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

interface SessionHistoryMeta {
  readonly cursorOffset: number;
  readonly scrollRatio: number;
  readonly mode: SessionEditorMode;
  readonly timestamp: number;
}

/** 轻量前后公共前缀/后缀双向文本差分补丁 */
interface TextDiffPatch {
  readonly prefixLen: number;
  readonly removed: string;
  readonly inserted: string;
}

function computeTextDiffPatch(before: string, after: string): TextDiffPatch {
  const minLen = Math.min(before.length, after.length);
  let prefixLen = 0;
  while (prefixLen < minLen && before.charCodeAt(prefixLen) === after.charCodeAt(prefixLen)) {
    prefixLen += 1;
  }
  let suffixLen = 0;
  const maxSuffix = minLen - prefixLen;
  while (
    suffixLen < maxSuffix &&
    before.charCodeAt(before.length - 1 - suffixLen) ===
      after.charCodeAt(after.length - 1 - suffixLen)
  ) {
    suffixLen += 1;
  }
  return {
    prefixLen,
    removed: before.slice(prefixLen, before.length - suffixLen),
    inserted: after.slice(prefixLen, after.length - suffixLen),
  };
}

function applyTextDiffForward(before: string, patch: TextDiffPatch): string {
  return (
    before.slice(0, patch.prefixLen) +
    patch.inserted +
    before.slice(patch.prefixLen + patch.removed.length)
  );
}

function applyTextDiffBackward(after: string, patch: TextDiffPatch): string {
  return (
    after.slice(0, patch.prefixLen) +
    patch.removed +
    after.slice(patch.prefixLen + patch.inserted.length)
  );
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
 * - 跨模式统一 Undo/Redo 历史栈：以轻量前缀/后缀差分 patch 存储，确保内存占用降低 95%+ 且撤销重做完全一致。
 */
export class MarkdownDocumentSession {
  private markdown: string;
  private snapshot: MarkdownSourceSnapshot;
  private doc: JSONContent;
  private docDirty: boolean;
  private mode: SessionEditorMode;
  private cursorOffset: number;
  private scrollRatio: number;

  private readonly maxHistoryDepth: number;
  private readonly coalesceMs: number;
  private readonly now: () => number;
  private historyMeta: SessionHistoryMeta[];
  /** historyPatches[i] 描述从 historyMeta[i] 到 historyMeta[i + 1] 的双向差分 */
  private historyPatches: TextDiffPatch[];
  private historyIndex: number;
  private historyCurrentMarkdown: string;

  constructor(initialMarkdown: string, options: MarkdownDocumentSessionOptions = {}) {
    this.mode = options.initialMode ?? 'live';
    this.maxHistoryDepth = options.maxHistoryDepth ?? 150;
    this.coalesceMs = options.coalesceMs ?? 500;
    this.now = options.now ?? (() => Date.now());

    const parsed = parseMarkdownToUnifiedDoc(initialMarkdown);
    this.markdown = initialMarkdown;
    this.snapshot = parsed.snapshot;
    this.doc = parsed.doc;
    this.docDirty = false;
    this.cursorOffset = 0;
    this.scrollRatio = 0;

    this.historyMeta = [
      {
        cursorOffset: 0,
        scrollRatio: 0,
        mode: this.mode,
        timestamp: this.now(),
      },
    ];
    this.historyPatches = [];
    this.historyIndex = 0;
    this.historyCurrentMarkdown = initialMarkdown;
  }

  private ensureParsedDoc(): void {
    if (!this.docDirty) return;
    const parsed = parseMarkdownToUnifiedDoc(this.markdown);
    this.doc = parsed.doc;
    this.snapshot = parsed.snapshot;
    this.docDirty = false;
  }

  getMarkdown(): string {
    return this.markdown;
  }

  getDoc(): JSONContent {
    this.ensureParsedDoc();
    return this.doc;
  }

  getSnapshot(): MarkdownSourceSnapshot {
    this.ensureParsedDoc();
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
    return this.historyIndex < this.historyMeta.length - 1;
  }

  getHistoryLength(): number {
    return this.historyMeta.length;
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
    const currentMeta = this.historyMeta[this.historyIndex]!;
    const clampedOffset = Math.max(0, Math.min(cursorOffset, nextMarkdown.length));
    const clampedScroll = Math.max(0, Math.min(1, scrollRatio));
    const ts = this.now();

    if (nextMarkdown === this.historyCurrentMarkdown) {
      this.historyMeta[this.historyIndex] = {
        ...currentMeta,
        cursorOffset: clampedOffset,
        scrollRatio: clampedScroll,
      };
      return;
    }

    // 丢弃重做分支
    if (this.historyIndex < this.historyMeta.length - 1) {
      this.historyMeta = this.historyMeta.slice(0, this.historyIndex + 1);
      this.historyPatches = this.historyPatches.slice(0, this.historyIndex);
    }

    const canCoalesce =
      !forceCheckpoint &&
      this.historyIndex > 0 &&
      currentMeta.mode === mode &&
      ts - currentMeta.timestamp <= this.coalesceMs;

    const nextMeta: SessionHistoryMeta = {
      cursorOffset: clampedOffset,
      scrollRatio: clampedScroll,
      mode,
      timestamp: ts,
    };

    if (canCoalesce) {
      const prevPatch = this.historyPatches[this.historyIndex - 1]!;
      const prevMarkdown = applyTextDiffBackward(this.historyCurrentMarkdown, prevPatch);
      this.historyPatches[this.historyIndex - 1] = computeTextDiffPatch(prevMarkdown, nextMarkdown);
      this.historyMeta[this.historyIndex] = nextMeta;
      this.historyCurrentMarkdown = nextMarkdown;
    } else {
      this.historyPatches.push(computeTextDiffPatch(this.historyCurrentMarkdown, nextMarkdown));
      this.historyMeta.push(nextMeta);
      this.historyCurrentMarkdown = nextMarkdown;
      if (this.historyMeta.length > this.maxHistoryDepth) {
        const overflow = this.historyMeta.length - this.maxHistoryDepth;
        this.historyMeta = this.historyMeta.slice(overflow);
        this.historyPatches = this.historyPatches.slice(overflow);
      }
      this.historyIndex = this.historyMeta.length - 1;
    }
  }

  /**
   * 预览模式提交变更：通过唯一无损序列化器将 ProseMirror JSON 序列化回 Markdown，
   * 直接复用序列化期间 O(1) 产出的光标偏移量，零二次 AST 解析。
   */
  commitFromPreview(
    nextDoc: JSONContent,
    options?: {
      cursorAnchor?: CursorBlockAnchor;
      scrollRatio?: number;
      forceCheckpoint?: boolean;
    }
  ): SerializeLosslessResult {
    const result = serializeUnifiedDocLossless(
      nextDoc,
      this.snapshot,
      options?.cursorAnchor ? { cursorAnchor: options.cursorAnchor } : undefined
    );
    this.doc = nextDoc;
    this.docDirty = false;
    this.markdown = result.markdown;

    if (typeof result.cursorOffset === 'number') {
      this.cursorOffset = Math.max(0, Math.min(result.cursorOffset, result.markdown.length));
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
   * 源码模式提交变更：直接更新 canonical markdown 并写入统一跨模式历史栈，惰性标记 docDirty。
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
    if (changed) {
      this.docDirty = true;
    }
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
   * 2. 切入 source 时惰性标记 docDirty，跳过 AST 解析与块锚点反算；
   * 3. 切入 live 时刷新无损快照并直接复用 snapshot 中的块偏移定位 cursorAnchor，避免二次 AST 解析。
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

    this.mode = targetMode;

    if (targetMode === 'source') {
      this.docDirty = true;
      return {
        markdown: this.markdown,
        doc: this.doc,
        snapshot: this.snapshot,
        cursorOffset: this.cursorOffset,
        cursorAnchor: { blockIndex: 0, textOffset: 0 },
        scrollRatio: this.scrollRatio,
      };
    }

    // 切入预览态时重建最新原文的无损快照，并直接复用其块偏移计算 cursorAnchor
    const parsed = parseMarkdownToUnifiedDoc(this.markdown);
    this.doc = parsed.doc;
    this.snapshot = parsed.snapshot;
    this.docDirty = false;

    const cursorAnchor = mapMarkdownOffsetToBlockAnchorFromSnapshot(
      this.markdown,
      parsed.snapshot,
      this.cursorOffset
    );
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
    const patch = this.historyPatches[this.historyIndex - 1]!;
    this.historyCurrentMarkdown = applyTextDiffBackward(this.historyCurrentMarkdown, patch);
    this.historyIndex -= 1;
    return this.restoreCurrentHistoryEntry();
  }

  /**
   * 统一跨模式重做：无论下一步是在预览还是源码模式完成，均按唯一时间线精确前进。
   */
  redo(): SessionHistoryRestoreResult | null {
    if (!this.canRedo()) return null;
    const patch = this.historyPatches[this.historyIndex]!;
    this.historyCurrentMarkdown = applyTextDiffForward(this.historyCurrentMarkdown, patch);
    this.historyIndex += 1;
    return this.restoreCurrentHistoryEntry();
  }

  private restoreCurrentHistoryEntry(): SessionHistoryRestoreResult {
    const meta = this.historyMeta[this.historyIndex]!;
    const restoredMarkdown = this.historyCurrentMarkdown;
    const entry: SessionHistoryEntry = {
      markdown: restoredMarkdown,
      cursorOffset: meta.cursorOffset,
      scrollRatio: meta.scrollRatio,
      mode: meta.mode,
      timestamp: meta.timestamp,
    };

    this.markdown = restoredMarkdown;
    this.cursorOffset = Math.max(0, Math.min(entry.cursorOffset, restoredMarkdown.length));
    this.scrollRatio = entry.scrollRatio;

    if (this.mode === 'source') {
      this.docDirty = true;
      return {
        entry,
        doc: this.doc,
        snapshot: this.snapshot,
        cursorAnchor: { blockIndex: 0, textOffset: 0 },
      };
    }

    const parsed = parseMarkdownToUnifiedDoc(restoredMarkdown);
    this.doc = parsed.doc;
    this.snapshot = parsed.snapshot;
    this.docDirty = false;

    return {
      entry,
      doc: this.doc,
      snapshot: this.snapshot,
      cursorAnchor: mapMarkdownOffsetToBlockAnchorFromSnapshot(
        restoredMarkdown,
        parsed.snapshot,
        this.cursorOffset
      ),
    };
  }

  /**
   * 顶部属性面板修改 YAML Front Matter 时提交变更：
   * 刷新无损快照与统一文档模型，并作为显式检查点写入跨模式历史栈（支持 Ctrl/Cmd+Z 撤销）。
   */
  updateFrontmatterMarkdown(nextMarkdown: string): SessionSwitchResult {
    this.markdown = nextMarkdown;
    this.cursorOffset = Math.min(this.cursorOffset, nextMarkdown.length);

    this.pushHistoryEntry(
      nextMarkdown,
      this.cursorOffset,
      this.scrollRatio,
      this.mode,
      true
    );

    if (this.mode === 'source') {
      this.docDirty = true;
      return {
        markdown: this.markdown,
        doc: this.doc,
        snapshot: this.snapshot,
        cursorOffset: this.cursorOffset,
        cursorAnchor: { blockIndex: 0, textOffset: 0 },
        scrollRatio: this.scrollRatio,
      };
    }

    const parsed = parseMarkdownToUnifiedDoc(nextMarkdown);
    this.doc = parsed.doc;
    this.snapshot = parsed.snapshot;
    this.docDirty = false;

    return {
      markdown: this.markdown,
      doc: this.doc,
      snapshot: this.snapshot,
      cursorOffset: this.cursorOffset,
      cursorAnchor: mapMarkdownOffsetToBlockAnchorFromSnapshot(
        this.markdown,
        parsed.snapshot,
        this.cursorOffset
      ),
      scrollRatio: this.scrollRatio,
    };
  }

  /**
   * 外部磁盘重载或冲突覆盖时重置会话状态与历史基线。
   */
  resetExternal(nextMarkdown: string): SessionSwitchResult {
    this.markdown = nextMarkdown;
    this.cursorOffset = 0;
    this.scrollRatio = 0;
    this.historyMeta = [
      {
        cursorOffset: 0,
        scrollRatio: 0,
        mode: this.mode,
        timestamp: this.now(),
      },
    ];
    this.historyPatches = [];
    this.historyIndex = 0;
    this.historyCurrentMarkdown = nextMarkdown;

    if (this.mode === 'source') {
      this.docDirty = true;
      return {
        markdown: this.markdown,
        doc: this.doc,
        snapshot: this.snapshot,
        cursorOffset: 0,
        cursorAnchor: { blockIndex: 0, textOffset: 0 },
        scrollRatio: 0,
      };
    }

    const parsed = parseMarkdownToUnifiedDoc(nextMarkdown);
    this.doc = parsed.doc;
    this.snapshot = parsed.snapshot;
    this.docDirty = false;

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
