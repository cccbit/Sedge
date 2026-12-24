import type { ContentKind } from './content';

export interface AssetEntry {
  /** 相对于 Vault 根目录 assets/ 下的路径，例如 "2026-12/ast_01jf9x_arch.png" */
  readonly assetPath: string;
  readonly fileName: string;
  readonly mimeType: string;
  readonly sizeBytes: number;
  readonly updatedAtMs: number;
  /** 引用了该附件的文档相对路径（相对于 notes/） */
  readonly referencedBy: string[];
  readonly isOrphan: boolean;
}

export interface SaveAssetRequest {
  readonly fileName: string;
  readonly mimeType: string;
  /** 二进制文件的 Base64 内容（不含 data: 前缀） */
  readonly bytesBase64: string;
}

export interface SaveAssetResult {
  /** 相对于 Vault assets/ 的路径，如 "2026-12/ast_ab12cd34_screenshot.png" */
  readonly assetPath: string;
  readonly fileName: string;
  readonly mimeType: string;
  readonly sizeBytes: number;
}

export interface PickedLocalAsset {
  readonly fileName: string;
  readonly mimeType: string;
  readonly bytesBase64: string;
}

export interface LinkSuggestionItem {
  readonly relativePath: string;
  readonly title: string;
  readonly contentKind: ContentKind;
  readonly folder: string;
  readonly updatedAtMs?: number;
}
