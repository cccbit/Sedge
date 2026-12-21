import type { ContentKind } from './content';

export interface SearchQuery {
  readonly keyword: string;
  readonly contentKinds?: ContentKind[];
  readonly tags?: string[];
  readonly limit?: number;
}

export interface SearchResultItem {
  readonly relativePath: string;
  readonly title: string;
  readonly contentKind: ContentKind;
  /** FTS5 高亮摘要片段 */
  readonly snippet: string;
  readonly tags: string[];
  readonly updatedAtMs: number;
  readonly score: number;
}

export interface BacklinkItem {
  readonly sourceRelativePath: string;
  readonly sourceTitle: string;
  readonly sourceContentKind: ContentKind;
  readonly excerpt: string;
}

export interface IndexStatus {
  readonly indexedDocumentCount: number;
  readonly lastIndexedAtMs: number | null;
  readonly isRebuilding: boolean;
  readonly tokenizerName: string;
}

export interface ExternalChangeEvent {
  readonly kind: 'created' | 'modified' | 'deleted' | 'renamed';
  readonly relativePath: string;
  readonly timestampMs: number;
}
