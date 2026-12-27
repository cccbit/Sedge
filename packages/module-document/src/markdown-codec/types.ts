import type { JSONContent } from '@tiptap/core';

export interface MarkdownStyleProfile {
  readonly lineEnding: '\n' | '\r\n';
  readonly trailingNewline: boolean;
  readonly hasBom: boolean;
  readonly bulletMarker: '-' | '*' | '+';
  readonly emphasisMarker: '*' | '_';
  readonly strongMarker: '**' | '__';
  readonly fenceChar: '`' | '~';
  readonly hrMarker: string;
}

export interface SourceBlockRecord {
  readonly initialBlockId: string;
  readonly nodeType: string;
  readonly semanticHash: string;
  readonly rawSlice: string;
  readonly originalIndex: number;
  /** 原文中当前块末尾到下一块开头的精确空白/换行片段（最后一块为 null） */
  readonly gapAfter: string | null;
}

export interface MarkdownSourceSnapshot {
  readonly canonicalMarkdown: string;
  readonly styleProfile: MarkdownStyleProfile;
  readonly records: readonly SourceBlockRecord[];
  readonly leadingWhitespace: string;
  readonly trailingWhitespace: string;
}

export interface ParsedMarkdownDocument {
  readonly doc: JSONContent;
  readonly snapshot: MarkdownSourceSnapshot;
}

export interface SerializeLosslessResult {
  readonly markdown: string;
  readonly usedFastPath: boolean;
  readonly dirtyBlockCount: number;
  readonly readbackOk: boolean;
  readonly readbackNote?: string;
}

export interface CursorBlockAnchor {
  /** 顶层块索引（0-based） */
  readonly blockIndex: number;
  /** 该块内从块首开始的可见文本偏移（0-based） */
  readonly textOffset: number;
}
