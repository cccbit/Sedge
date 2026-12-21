import {
  buildFileNameForKind,
  createInitialContentForKind,
  inferContentKindFromPath,
  normalizeRelativePath,
  stripContentExtension,
} from '@sedge/core';
import type {
  AssetEntry,
  BacklinkItem,
  CreateDocumentRequest,
  DocumentMetadataStore,
  DocumentThemeDefinition,
  ExternalChangeEvent,
  IndexStatus,
  PickedLocalAsset,
  PlatformAdapter,
  RenameOrMoveResult,
  SaveAssetRequest,
  SaveAssetResult,
  SearchQuery,
  SearchResultItem,
  TrashItem,
  WorkspaceConfig,
  WorkspaceInfo,
  WorkspaceNode,
} from '@sedge/shared-types';

const STORAGE_KEY_PREFIX = 'sedge_mobile_sandbox_v1:';

interface MobileSandboxSnapshot {
  config: WorkspaceConfig;
  files: Record<string, { content: string; updatedAtMs: number }>;
  trash: Record<string, { item: TrashItem; content: string }>;
  docMeta: DocumentMetadataStore;
}

/**
 * 移动端沙盒存储适配层（iOS App Documents / Android 应用专属目录契约；
 * 在移动浏览器预览或测试环境自动回退至 localStorage / 内存持久化）。
 */
export class MobileSandboxAdapter implements PlatformAdapter {
  readonly platformName = 'mobile-sandbox' as const;
  private state: MobileSandboxSnapshot | null = null;

  constructor(private readonly sandboxId = 'sedge-mobile-vault') {}

  private loadState(): MobileSandboxSnapshot {
    if (this.state) return this.state;

    if (typeof localStorage !== 'undefined') {
      try {
        const raw = localStorage.getItem(`${STORAGE_KEY_PREFIX}${this.sandboxId}`);
        if (raw) {
          this.state = JSON.parse(raw) as MobileSandboxSnapshot;
          return this.state;
        }
      } catch {
        // ignore
      }
    }

    const now = Date.now();
    this.state = {
      config: {
        schemaVersion: 1,
        workspaceId: `mobile_${now}`,
        name: 'Sedge 移动空间',
        defaultDocumentThemeId: 'craft-paper',
        preferredLinkFormat: 'relative-markdown',
        pinnedPaths: [],
        expandedFolders: [],
        updatedAt: new Date(now).toISOString(),
      },
      files: {
        '闪念速记.md': {
          content: '# 闪念速记\n\n- [ ] 体验软键盘上方吸附的触控工具栏\n- [ ] 通过增量同步与桌面端 Vault 保持一致\n',
          updatedAtMs: now,
        },
        '今日阅读.md': {
          content: '# 今日阅读\n\n移动端采用独立单屏页面栈与底部导航，所有触控热区均不小于 44×44px。\n',
          updatedAtMs: now - 1000,
        },
      },
      trash: {},
      docMeta: { schemaVersion: 1, entries: {} },
    };
    this.persist();
    return this.state;
  }

  private persist(throwOnQuota = false): void {
    if (!this.state || typeof localStorage === 'undefined') return;
    try {
      localStorage.setItem(`${STORAGE_KEY_PREFIX}${this.sandboxId}`, JSON.stringify(this.state));
    } catch (err) {
      if (throwOnQuota) {
        throw new Error(
          `本地存储空间不足，无法写入更改：${err instanceof Error ? err.message : String(err)}`
        );
      }
    }
  }

  async getDefaultWorkspacePath(): Promise<string> {
    return `sandbox://${this.sandboxId}`;
  }

  async pickDirectoryDialog(): Promise<string | null> {
    return this.getDefaultWorkspacePath();
  }

  async openOrInitWorkspace(rootPath: string): Promise<WorkspaceInfo> {
    const s = this.loadState();
    return { rootPath, config: s.config };
  }

  async saveWorkspaceConfig(_rootPath: string, config: WorkspaceConfig): Promise<void> {
    const s = this.loadState();
    s.config = config;
    this.persist();
  }

  async listWorkspaceTree(_rootPath: string): Promise<WorkspaceNode[]> {
    const s = this.loadState();
    return Object.entries(s.files)
      .map(([relPath, entry]): WorkspaceNode => {
        const fileName = relPath.split('/').pop() ?? relPath;
        return {
          name: stripContentExtension(fileName),
          fileName,
          relativePath: relPath,
          nodeType: 'document',
          contentKind: inferContentKindFromPath(relPath) ?? 'markdown',
          sizeBytes: entry.content.length,
          createdAtMs: entry.updatedAtMs,
          updatedAtMs: entry.updatedAtMs,
        };
      })
      .sort((a, b) => b.updatedAtMs - a.updatedAtMs);
  }

  async readDocumentText(_rootPath: string, relativePath: string): Promise<string> {
    const s = this.loadState();
    const entry = s.files[relativePath];
    if (!entry) throw new Error(`文档不存在: ${relativePath}`);
    return entry.content;
  }

  async writeDocumentText(
    _rootPath: string,
    relativePath: string,
    content: string
  ): Promise<{ updatedAtMs: number }> {
    const s = this.loadState();
    const clean = normalizeRelativePath(relativePath);
    if (!clean) throw new Error('文档路径不能为空');
    const updatedAtMs = Date.now();
    s.files[clean] = { content, updatedAtMs };
    this.persist(true);
    return { updatedAtMs };
  }

  async createFolder(
    _rootPath: string,
    parentFolderPath: string,
    folderName: string
  ): Promise<WorkspaceNode> {
    const rel = parentFolderPath ? `${parentFolderPath}/${folderName}` : folderName;
    const now = Date.now();
    return {
      name: folderName,
      fileName: folderName,
      relativePath: rel,
      nodeType: 'folder',
      sizeBytes: 0,
      createdAtMs: now,
      updatedAtMs: now,
      children: [],
    };
  }

  async createDocument(_rootPath: string, request: CreateDocumentRequest): Promise<WorkspaceNode> {
    const s = this.loadState();
    const cleanParent = normalizeRelativePath(request.parentFolderPath);
    let candidateName = request.name;
    let fileName = buildFileNameForKind(candidateName, request.contentKind);
    let relPath = normalizeRelativePath(cleanParent ? `${cleanParent}/${fileName}` : fileName);
    let suffix = 2;
    while (s.files[relPath]) {
      candidateName = `${request.name}-${suffix}`;
      fileName = buildFileNameForKind(candidateName, request.contentKind);
      relPath = normalizeRelativePath(cleanParent ? `${cleanParent}/${fileName}` : fileName);
      suffix += 1;
    }
    const title = stripContentExtension(fileName);
    const content =
      request.initialContent ?? createInitialContentForKind(request.contentKind, title);
    const updatedAtMs = Date.now();
    s.files[relPath] = { content, updatedAtMs };
    this.persist(true);
    return {
      name: title,
      fileName,
      relativePath: relPath,
      nodeType: 'document',
      contentKind: request.contentKind,
      sizeBytes: content.length,
      createdAtMs: updatedAtMs,
      updatedAtMs,
    };
  }

  async renameOrMoveNode(
    _rootPath: string,
    oldRelativePath: string,
    newRelativePath: string
  ): Promise<RenameOrMoveResult> {
    const s = this.loadState();
    const existing = s.files[oldRelativePath];
    if (!existing) throw new Error(`原文件不存在: ${oldRelativePath}`);
    s.files[newRelativePath] = { ...existing, updatedAtMs: Date.now() };
    delete s.files[oldRelativePath];
    this.persist();
    return { oldRelativePath, newRelativePath, updatedReferenceCount: 0 };
  }

  async moveToTrash(_rootPath: string, relativePath: string): Promise<TrashItem> {
    const s = this.loadState();
    const clean = normalizeRelativePath(relativePath);
    const existing = s.files[clean];
    const trashId = `trash_${Date.now().toString(36)}_${Math.random().toString(36).slice(2, 6)}`;
    const fileName = clean.split('/').pop() ?? clean;
    const kind = inferContentKindFromPath(clean);
    const item: TrashItem = {
      trashId,
      originalRelativePath: clean,
      fileName,
      nodeType: 'document',
      deletedAtMs: Date.now(),
      ...(kind ? { contentKind: kind } : {}),
    };
    s.trash[trashId] = { item, content: existing?.content ?? '' };
    delete s.files[clean];
    this.persist();
    return item;
  }

  async listTrash(): Promise<TrashItem[]> {
    return Object.values(this.loadState().trash).map((t) => t.item);
  }

  async restoreFromTrash(_rootPath: string, trashId: string): Promise<string> {
    const s = this.loadState();
    const entry = s.trash[trashId];
    if (!entry) throw new Error('回收站条目不存在');
    s.files[entry.item.originalRelativePath] = {
      content: entry.content,
      updatedAtMs: Date.now(),
    };
    delete s.trash[trashId];
    this.persist();
    return entry.item.originalRelativePath;
  }

  async permanentlyDeleteTrashItem(_rootPath: string, trashId: string): Promise<void> {
    const s = this.loadState();
    delete s.trash[trashId];
    this.persist();
  }

  async readDocumentMetadataStore(): Promise<DocumentMetadataStore> {
    return this.loadState().docMeta;
  }

  async saveDocumentMetadataStore(_rootPath: string, store: DocumentMetadataStore): Promise<void> {
    this.loadState().docMeta = store;
    this.persist();
  }

  async listCustomDocumentThemes(): Promise<DocumentThemeDefinition[]> {
    return [];
  }

  async saveCustomDocumentTheme(): Promise<void> {
    return undefined;
  }

  async deleteCustomDocumentTheme(): Promise<void> {
    return undefined;
  }

  async searchWorkspace(_rootPath: string, query: SearchQuery): Promise<SearchResultItem[]> {
    const q = query.keyword.trim().toLowerCase();
    const s = this.loadState();
    const out: SearchResultItem[] = [];
    for (const [relPath, entry] of Object.entries(s.files)) {
      const kind = inferContentKindFromPath(relPath) ?? 'markdown';
      if (query.contentKinds?.length && !query.contentKinds.includes(kind)) continue;
      const title = stripContentExtension(relPath.split('/').pop() ?? relPath);
      if (!q || title.toLowerCase().includes(q) || entry.content.toLowerCase().includes(q)) {
        out.push({
          relativePath: relPath,
          title,
          contentKind: kind,
          snippet: entry.content.slice(0, 100).replace(/\s+/g, ' '),
          tags: [],
          score: title.toLowerCase().includes(q) ? 100 : 50,
          updatedAtMs: entry.updatedAtMs,
        });
      }
    }
    const sorted = out.sort((a, b) => b.score - a.score || b.updatedAtMs - a.updatedAtMs);
    return typeof query.limit === 'number' && query.limit > 0
      ? sorted.slice(0, query.limit)
      : sorted;
  }

  async getBacklinks(): Promise<BacklinkItem[]> {
    return [];
  }

  async getIndexStatus(): Promise<IndexStatus> {
    return {
      indexedDocumentCount: Object.keys(this.loadState().files).length,
      lastIndexedAtMs: Date.now(),
      isRebuilding: false,
      tokenizerName: 'mobile-sandbox-index',
    };
  }

  async rebuildSearchIndex(_rootPath: string): Promise<IndexStatus> {
    return this.getIndexStatus();
  }

  async saveAsset(_rootPath: string, request: SaveAssetRequest): Promise<SaveAssetResult> {
    return {
      assetPath: `mobile/${Date.now()}_${request.fileName}`,
      fileName: request.fileName,
      mimeType: request.mimeType,
      sizeBytes: request.bytesBase64.length,
    };
  }

  async readAssetDataUrl(): Promise<string> {
    return '';
  }

  async listAssets(): Promise<AssetEntry[]> {
    return [];
  }

  async deleteAssets(): Promise<{ deletedCount: number }> {
    return { deletedCount: 0 };
  }

  async pickAssetFilesDialog(): Promise<PickedLocalAsset[]> {
    return [];
  }

  async subscribeExternalChanges(
    _rootPath: string,
    _onEvent: (event: ExternalChangeEvent) => void
  ): Promise<() => void> {
    return () => undefined;
  }

  windowControls = {
    minimize: async () => undefined,
    toggleMaximize: async () => undefined,
    close: async () => undefined,
    isMaximized: async () => false,
  };
}
