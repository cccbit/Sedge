import type {
  AssetEntry,
  PickedLocalAsset,
  SaveAssetRequest,
  SaveAssetResult,
} from './assets';
import type {
  ContentKind,
  DocumentMetadataStore,
  TrashItem,
  WorkspaceConfig,
  WorkspaceInfo,
  WorkspaceNode,
} from './content';
import type {
  BacklinkItem,
  ExternalChangeEvent,
  IndexStatus,
  SearchQuery,
  SearchResultItem,
} from './search';
import type { SnapshotEntry, ZipBackupResult, ZipRestoreValidation } from './sync';
import type { DocumentThemeDefinition } from './theme';

export interface CreateDocumentRequest {
  readonly parentFolderPath: string;
  readonly name: string;
  readonly contentKind: ContentKind;
  readonly initialContent?: string;
}

export interface RenameOrMoveResult {
  readonly oldRelativePath: string;
  readonly newRelativePath: string;
  readonly updatedReferenceCount: number;
}

export interface PlatformAdapter {
  readonly platformName: 'desktop-tauri' | 'web-preview' | 'web-opfs' | 'mobile-sandbox';

  // 工作空间生命周期
  openOrInitWorkspace(rootPath: string): Promise<WorkspaceInfo>;
  getDefaultWorkspacePath(): Promise<string>;
  pickDirectoryDialog(title?: string, defaultPath?: string): Promise<string | null>;
  saveWorkspaceConfig(rootPath: string, config: WorkspaceConfig): Promise<void>;
  canRenameWorkspaceFolder?(
    rootPath: string
  ): Promise<{ readonly canRename: boolean; readonly reason?: string | null }>;
  renameWorkspaceFolder?(rootPath: string, newName: string): Promise<string>;

  // 文件与目录操作（所有路径均相对于工作空间根目录）
  listWorkspaceTree(rootPath: string): Promise<WorkspaceNode[]>;
  readDocumentText(rootPath: string, relativePath: string): Promise<string>;
  writeDocumentText(
    rootPath: string,
    relativePath: string,
    content: string,
    expectedHash?: string
  ): Promise<{ updatedAtMs: number; contentHash?: string }>;
  createFolder(rootPath: string, parentFolderPath: string, folderName: string): Promise<WorkspaceNode>;
  createDocument(rootPath: string, request: CreateDocumentRequest): Promise<WorkspaceNode>;
  renameOrMoveNode(
    rootPath: string,
    oldRelativePath: string,
    newRelativePath: string
  ): Promise<RenameOrMoveResult>;
  moveToTrash(rootPath: string, relativePath: string): Promise<TrashItem>;
  listTrash(rootPath: string): Promise<TrashItem[]>;
  restoreFromTrash(rootPath: string, trashId: string): Promise<string>;
  permanentlyDeleteTrashItem(rootPath: string, trashId: string): Promise<void>;

  // 非侵入式文档元数据与自定义主题
  readDocumentMetadataStore(rootPath: string): Promise<DocumentMetadataStore>;
  saveDocumentMetadataStore(rootPath: string, store: DocumentMetadataStore): Promise<void>;
  listCustomDocumentThemes(rootPath: string): Promise<DocumentThemeDefinition[]>;
  saveCustomDocumentTheme(rootPath: string, theme: DocumentThemeDefinition): Promise<void>;
  deleteCustomDocumentTheme(rootPath: string, themeId: string): Promise<void>;

  // 搜索索引与双向链接
  searchWorkspace(rootPath: string, query: SearchQuery): Promise<SearchResultItem[]>;
  getBacklinks(rootPath: string, targetRelativePath: string): Promise<BacklinkItem[]>;
  getIndexStatus(rootPath: string): Promise<IndexStatus>;
  rebuildSearchIndex(rootPath: string): Promise<IndexStatus>;
  listDocumentIcons?(rootPath: string): Promise<Record<string, string>>;
  /** 批量获取文档纯文本预览摘要（优先走索引表直出，避免逐篇读整文件） */
  getDocumentPreviews?(
    rootPath: string,
    relativePaths: string[]
  ): Promise<Record<string, string>>;
  /** 批量获取工作空间内所有文档路径及内容 SHA-256 哈希（用于增量同步免全量读盘） */
  listWorkspaceFileHashes?(rootPath: string): Promise<Record<string, string>>;
  /** 监听后台索引状态更新（可选） */
  subscribeIndexStatus?(
    rootPath: string,
    onStatus: (status: IndexStatus) => void
  ): Promise<() => void>;

  // 统一附件管理（所有图片/附件统一存入 Vault assets/，正文仅存相对路径）
  saveAsset(rootPath: string, request: SaveAssetRequest): Promise<SaveAssetResult>;
  readAssetDataUrl(rootPath: string, assetPath: string): Promise<string>;
  /** 优先返回支持 Range 分片播放的自定义流式协议 URL（零 Base64 膨胀） */
  resolveAssetStreamUrl?(rootPath: string, assetPath: string): Promise<string>;
  checkAssetExists?(rootPath: string, assetPath: string): Promise<boolean>;
  listAssets(rootPath: string): Promise<AssetEntry[]>;
  deleteAssets(rootPath: string, assetPaths: string[]): Promise<{ deletedCount: number }>;
  pickAssetFilesDialog(): Promise<PickedLocalAsset[]>;
  /** 桌面端原生零 Base64 选文件并直接拷贝入 .assets/ */
  pickAndImportAssetsDialog?(rootPath: string): Promise<SaveAssetResult[]>;

  // 外部变更监听
  subscribeExternalChanges(
    rootPath: string,
    onEvent: (event: ExternalChangeEvent) => void
  ): Promise<() => void>;

  // 第四阶段：本地快照备份与整库 ZIP 导入导出（按平台能力实现）
  createSnapshot?(rootPath: string, reason?: string): Promise<SnapshotEntry>;
  listSnapshots?(rootPath: string): Promise<SnapshotEntry[]>;
  restoreSnapshot?(rootPath: string, snapshotId: string): Promise<{ restoredFiles: number }>;
  deleteSnapshot?(rootPath: string, snapshotId: string): Promise<void>;
  exportVaultZip?(rootPath: string, targetZipPath?: string): Promise<ZipBackupResult>;
  validateAndRestoreVaultZip?(
    rootPath: string,
    zipPathOrBase64: string,
    dryRun?: boolean
  ): Promise<ZipRestoreValidation>;

  // 桌面窗口控制（Web / 移动端可安全空实现）
  windowControls: {
    minimize(): Promise<void>;
    toggleMaximize(): Promise<void>;
    close(): Promise<void>;
    isMaximized(): Promise<boolean>;
  };
}
