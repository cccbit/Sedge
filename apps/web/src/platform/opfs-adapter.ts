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
  ContentKind,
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
  SnapshotEntry,
  TrashItem,
  WorkspaceConfig,
  WorkspaceInfo,
  WorkspaceNode,
  ZipBackupResult,
  ZipRestoreValidation,
} from '@sedge/shared-types';
import { WebHybridSearchIndex } from './search-index';
import {
  base64ToUint8Array,
  decodeZipStore,
  encodeZipStore,
  uint8ArrayToBase64,
  type ZipArchiveEntry,
} from './zip-io';

export interface WebStorageQuotaStatus {
  readonly backend: 'opfs' | 'memory-fallback';
  readonly persisted: boolean;
  readonly usageBytes: number;
  readonly quotaBytes: number;
}

interface RawFsBackend {
  readonly backendType: 'opfs' | 'memory-fallback';
  readText(path: string): Promise<string | null>;
  writeText(path: string, content: string): Promise<void>;
  readBytes(path: string): Promise<Uint8Array | null>;
  writeBytes(path: string, bytes: Uint8Array): Promise<void>;
  deleteFile(path: string): Promise<void>;
  listAllFiles(prefix?: string): Promise<Array<{ path: string; size: number; updatedAtMs: number }>>;
}

class MemoryRawFs implements RawFsBackend {
  readonly backendType = 'memory-fallback' as const;
  private readonly files = new Map<string, { bytes: Uint8Array; updatedAtMs: number }>();

  async readText(path: string): Promise<string | null> {
    const entry = this.files.get(path);
    return entry ? new TextDecoder().decode(entry.bytes) : null;
  }

  async writeText(path: string, content: string): Promise<void> {
    this.files.set(path, {
      bytes: new TextEncoder().encode(content),
      updatedAtMs: Date.now(),
    });
  }

  async readBytes(path: string): Promise<Uint8Array | null> {
    const entry = this.files.get(path);
    return entry ? entry.bytes.slice() : null;
  }

  async writeBytes(path: string, bytes: Uint8Array): Promise<void> {
    this.files.set(path, { bytes: bytes.slice(), updatedAtMs: Date.now() });
  }

  async deleteFile(path: string): Promise<void> {
    this.files.delete(path);
  }

  async listAllFiles(prefix = ''): Promise<Array<{ path: string; size: number; updatedAtMs: number }>> {
    const out: Array<{ path: string; size: number; updatedAtMs: number }> = [];
    for (const [p, v] of this.files.entries()) {
      if (!prefix || p.startsWith(prefix)) {
        out.push({ path: p, size: v.bytes.byteLength, updatedAtMs: v.updatedAtMs });
      }
    }
    return out.sort((a, b) => a.path.localeCompare(b.path));
  }
}

class OpfsRawFs implements RawFsBackend {
  readonly backendType = 'opfs' as const;
  private readonly writeLocks = new Map<string, Promise<void>>();

  constructor(private readonly rootHandle: FileSystemDirectoryHandle) {}

  private enqueueWrite(key: string, task: () => Promise<void>): Promise<void> {
    const prev = this.writeLocks.get(key) ?? Promise.resolve();
    const next = prev.catch(() => undefined).then(task);
    const tail = next.finally(() => {
      if (this.writeLocks.get(key) === tail) {
        this.writeLocks.delete(key);
      }
    });
    this.writeLocks.set(key, tail);
    return next;
  }

  private async resolveParentDir(
    relPath: string,
    create: boolean
  ): Promise<{ dir: FileSystemDirectoryHandle; fileName: string } | null> {
    if (relPath.includes('\0')) return null;
    const parts = relPath.replace(/\\/g, '/').replace(/^\/+/, '').split('/').filter(Boolean);
    if (parts.some((seg) => seg === '.' || seg === '..')) return null;
    const fileName = parts.pop();
    if (!fileName) return null;
    let dir = this.rootHandle;
    for (const seg of parts) {
      try {
        dir = await dir.getDirectoryHandle(seg, { create });
      } catch {
        return null;
      }
    }
    return { dir, fileName };
  }

  async readBytes(path: string): Promise<Uint8Array | null> {
    const resolved = await this.resolveParentDir(path, false);
    if (!resolved) return null;
    try {
      const fh = await resolved.dir.getFileHandle(resolved.fileName, { create: false });
      const file = await fh.getFile();
      return new Uint8Array(await file.arrayBuffer());
    } catch {
      return null;
    }
  }

  async readText(path: string): Promise<string | null> {
    const bytes = await this.readBytes(path);
    return bytes ? new TextDecoder().decode(bytes) : null;
  }

  async writeBytes(path: string, bytes: Uint8Array): Promise<void> {
    const normalizedKey = path.replace(/\\/g, '/').replace(/^\/+/, '');
    await this.enqueueWrite(normalizedKey, async () => {
      const resolved = await this.resolveParentDir(normalizedKey, true);
      if (!resolved) {
        throw new Error(`非法存储路径: ${path}`);
      }
      const fh = await resolved.dir.getFileHandle(resolved.fileName, { create: true });
      const writable = await fh.createWritable();
      try {
        const copy = new Uint8Array(bytes.byteLength);
        copy.set(bytes);
        await writable.write(copy);
        await writable.close();
      } catch (err) {
        try {
          await writable.abort();
        } catch {
          // ignore abort failure
        }
        throw err;
      }
    });
  }

  async writeText(path: string, content: string): Promise<void> {
    await this.writeBytes(path, new TextEncoder().encode(content));
  }

  async deleteFile(path: string): Promise<void> {
    const resolved = await this.resolveParentDir(path, false);
    if (!resolved) return;
    try {
      await resolved.dir.removeEntry(resolved.fileName);
    } catch {
      // ignore if missing
    }
  }

  async listAllFiles(prefix = ''): Promise<Array<{ path: string; size: number; updatedAtMs: number }>> {
    const results: Array<{ path: string; size: number; updatedAtMs: number }> = [];
    const walk = async (dir: FileSystemDirectoryHandle, base: string) => {
      const iter = (dir as unknown as {
        entries(): AsyncIterableIterator<[string, FileSystemHandle]>;
      }).entries();
      for await (const [name, handle] of iter) {
        const full = base ? `${base}/${name}` : name;
        if (handle.kind === 'directory') {
          await walk(handle as FileSystemDirectoryHandle, full);
        } else if (handle.kind === 'file') {
          if (!prefix || full.startsWith(prefix)) {
            const f = await (handle as FileSystemFileHandle).getFile();
            results.push({ path: full, size: f.size, updatedAtMs: f.lastModified });
          }
        }
      }
    };
    await walk(this.rootHandle, '');
    return results.sort((a, b) => a.path.localeCompare(b.path));
  }
}

async function createBestFsBackend(vaultKey: string): Promise<RawFsBackend> {
  const supportsWritable =
    typeof FileSystemFileHandle !== 'undefined' &&
    typeof FileSystemFileHandle.prototype.createWritable === 'function';
  if (
    supportsWritable &&
    typeof navigator !== 'undefined' &&
    navigator.storage &&
    typeof navigator.storage.getDirectory === 'function'
  ) {
    try {
      const opfsRoot = await navigator.storage.getDirectory();
      const vaultDir = await opfsRoot.getDirectoryHandle(
        vaultKey.replace(/[^a-zA-Z0-9_-]/g, '_') || 'sedge_default_vault',
        { create: true }
      );
      return new OpfsRawFs(vaultDir);
    } catch {
      // fall through to memory fallback
    }
  }
  return new MemoryRawFs();
}

export async function getWebStorageQuotaStatus(
  backend: 'opfs' | 'memory-fallback'
): Promise<WebStorageQuotaStatus> {
  let persisted = false;
  let usageBytes = 0;
  let quotaBytes = 0;
  if (typeof navigator !== 'undefined' && navigator.storage) {
    try {
      if (typeof navigator.storage.persisted === 'function') {
        persisted = await navigator.storage.persisted();
      }
      if (!persisted && typeof navigator.storage.persist === 'function') {
        persisted = await navigator.storage.persist();
      }
      if (typeof navigator.storage.estimate === 'function') {
        const est = await navigator.storage.estimate();
        usageBytes = est.usage ?? 0;
        quotaBytes = est.quota ?? 0;
      }
    } catch {
      // ignore
    }
  }
  return { backend, persisted, usageBytes, quotaBytes };
}

function makeUniqueId(prefix: string): string {
  return `${prefix}_${Date.now().toString(36)}_${Math.random().toString(36).slice(2, 7)}`;
}

function assertSingleSegmentId(id: string, label: string): string {
  const trimmed = id.trim();
  if (!trimmed || trimmed === '.' || trimmed === '..' || /[\\/\0]/.test(trimmed)) {
    throw new Error(`非法 ${label}: ${id}`);
  }
  return trimmed;
}

function assertSafeRelPath(relPath: string): string {
  const clean = normalizeRelativePath(relPath);
  if (!clean) {
    throw new Error('相对路径不能为空');
  }
  return clean;
}

function guessMimeFromPath(filePath: string): string {
  const ext = filePath.split('.').pop()?.toLowerCase() ?? '';
  switch (ext) {
    case 'png':
      return 'image/png';
    case 'jpg':
    case 'jpeg':
      return 'image/jpeg';
    case 'gif':
      return 'image/gif';
    case 'webp':
      return 'image/webp';
    case 'avif':
      return 'image/avif';
    case 'bmp':
      return 'image/bmp';
    case 'svg':
      return 'image/svg+xml';
    case 'pdf':
      return 'application/pdf';
    default:
      return 'application/octet-stream';
  }
}

/**
 * Web 端 OPFS PlatformAdapter 实现：
 * 支持五类内容持久化、中文混合分词检索、附件管理、本地快照与标准 ZIP 整库导入导出。
 */
export class WebOpfsPlatformAdapter implements PlatformAdapter {
  readonly platformName = 'web-opfs' as const;
  private fsPromise: Promise<RawFsBackend> | null = null;
  private fsType: 'opfs' | 'memory-fallback' = 'memory-fallback';
  private readonly searchIndex = new WebHybridSearchIndex();

  constructor(private readonly vaultKey = 'sedge-web-vault') {}

  private async fs(): Promise<RawFsBackend> {
    if (!this.fsPromise) {
      this.fsPromise = createBestFsBackend(this.vaultKey).then((backend) => {
        this.fsType = backend.backendType;
        return backend;
      });
    }
    return this.fsPromise;
  }

  async getQuotaStatus(): Promise<WebStorageQuotaStatus> {
    await this.fs();
    return getWebStorageQuotaStatus(this.fsType);
  }

  async getDefaultWorkspacePath(): Promise<string> {
    return `opfs://${this.vaultKey}`;
  }

  async pickDirectoryDialog(): Promise<string | null> {
    return this.getDefaultWorkspacePath();
  }

  async openOrInitWorkspace(rootPath: string): Promise<WorkspaceInfo> {
    const store = await this.fs();
    const cfgRaw = await store.readText('.workspace/config/workspace.json');
    let config: WorkspaceConfig | null = null;
    if (cfgRaw) {
      try {
        config = JSON.parse(cfgRaw) as WorkspaceConfig;
      } catch {
        config = null;
      }
    }

    if (!config) {
      config = {
        schemaVersion: 1,
        workspaceId: makeUniqueId('web'),
        name: 'Sedge Web Vault',
        defaultDocumentThemeId: 'modern-clean',
        preferredLinkFormat: 'relative-markdown',
        pinnedPaths: [],
        expandedFolders: [],
        updatedAt: new Date().toISOString(),
      };
      await store.writeText('.workspace/config/workspace.json', JSON.stringify(config, null, 2));
      const existingWelcome = await store.readText('notes/欢迎使用 Sedge Web.md');
      if (existingWelcome === null) {
        await store.writeText(
          'notes/欢迎使用 Sedge Web.md',
          '# 欢迎使用 Sedge Web\n\n本工作空间基于浏览器 **OPFS（Origin Private File System）** 本地持久化存储，支持五类内容编辑与整库 ZIP 导出恢复。'
        );
      }
    }

    await this.rebuildSearchIndex(rootPath);
    return { rootPath, config };
  }

  async saveWorkspaceConfig(_rootPath: string, config: WorkspaceConfig): Promise<void> {
    const store = await this.fs();
    await store.writeText('.workspace/config/workspace.json', JSON.stringify(config, null, 2));
  }

  async listWorkspaceTree(_rootPath: string): Promise<WorkspaceNode[]> {
    const store = await this.fs();
    const files = await store.listAllFiles('notes/');
    const rootNodes: WorkspaceNode[] = [];
    const folderMap = new Map<string, WorkspaceNode & { children: WorkspaceNode[] }>();

    const ensureFolder = (folderRel: string): WorkspaceNode & { children: WorkspaceNode[] } => {
      const existing = folderMap.get(folderRel);
      if (existing) return existing;
      const parts = folderRel.split('/');
      const name = parts[parts.length - 1]!;
      const now = Date.now();
      const node: WorkspaceNode & { children: WorkspaceNode[] } = {
        name,
        fileName: name,
        relativePath: folderRel,
        nodeType: 'folder',
        sizeBytes: 0,
        createdAtMs: now,
        updatedAtMs: now,
        children: [],
      };
      folderMap.set(folderRel, node);
      if (parts.length === 1) {
        rootNodes.push(node);
      } else {
        const parent = ensureFolder(parts.slice(0, -1).join('/'));
        parent.children.push(node);
      }
      return node;
    };

    for (const f of files) {
      const rel = f.path.slice('notes/'.length);
      if (!rel) continue;
      const kind = inferContentKindFromPath(rel);
      if (!kind) continue;
      const parts = rel.split('/');
      const fileName = parts[parts.length - 1]!;
      const docNode: WorkspaceNode = {
        name: stripContentExtension(fileName),
        fileName,
        relativePath: rel,
        nodeType: 'document',
        contentKind: kind,
        sizeBytes: f.size,
        createdAtMs: f.updatedAtMs,
        updatedAtMs: f.updatedAtMs,
      };
      if (parts.length === 1) {
        rootNodes.push(docNode);
      } else {
        const parent = ensureFolder(parts.slice(0, -1).join('/'));
        parent.children.push(docNode);
      }
    }

    return rootNodes;
  }

  async readDocumentText(_rootPath: string, relativePath: string): Promise<string> {
    const store = await this.fs();
    const clean = assertSafeRelPath(relativePath);
    const content = await store.readText(`notes/${clean}`);
    if (content === null) throw new Error(`文档不存在: ${clean}`);
    return content;
  }

  async writeDocumentText(
    _rootPath: string,
    relativePath: string,
    content: string
  ): Promise<{ updatedAtMs: number }> {
    const store = await this.fs();
    const clean = assertSafeRelPath(relativePath);
    const updatedAtMs = Date.now();
    await store.writeText(`notes/${clean}`, content);
    this.searchIndex.upsert(clean, content, updatedAtMs);
    return { updatedAtMs };
  }

  async createFolder(
    _rootPath: string,
    parentFolderPath: string,
    folderName: string
  ): Promise<WorkspaceNode> {
    const cleanParent = normalizeRelativePath(parentFolderPath);
    const safeName = assertSingleSegmentId(folderName, '文件夹名');
    const rel = cleanParent ? `${cleanParent}/${safeName}` : safeName;
    const now = Date.now();
    return {
      name: safeName,
      fileName: safeName,
      relativePath: rel,
      nodeType: 'folder',
      sizeBytes: 0,
      createdAtMs: now,
      updatedAtMs: now,
      children: [],
    };
  }

  async createDocument(_rootPath: string, request: CreateDocumentRequest): Promise<WorkspaceNode> {
    const store = await this.fs();
    const cleanParent = normalizeRelativePath(request.parentFolderPath);
    const fileName = buildFileNameForKind(request.name, request.contentKind);
    const relPath = assertSafeRelPath(cleanParent ? `${cleanParent}/${fileName}` : fileName);
    const title = stripContentExtension(fileName);
    const content =
      request.initialContent ?? createInitialContentForKind(request.contentKind, title);
    const updatedAtMs = Date.now();
    await store.writeText(`notes/${relPath}`, content);
    this.searchIndex.upsert(relPath, content, updatedAtMs);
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
    const store = await this.fs();
    const cleanOld = assertSafeRelPath(oldRelativePath);
    const cleanNew = assertSafeRelPath(newRelativePath);
    const content = await store.readText(`notes/${cleanOld}`);
    if (content === null) throw new Error(`原文件不存在: ${cleanOld}`);
    await store.writeText(`notes/${cleanNew}`, content);
    if (cleanOld !== cleanNew) {
      await store.deleteFile(`notes/${cleanOld}`);
    }
    this.searchIndex.remove(cleanOld);
    this.searchIndex.upsert(cleanNew, content, Date.now());
    return {
      oldRelativePath: cleanOld,
      newRelativePath: cleanNew,
      updatedReferenceCount: 0,
    };
  }

  async moveToTrash(_rootPath: string, relativePath: string): Promise<TrashItem> {
    const store = await this.fs();
    const clean = assertSafeRelPath(relativePath);
    const content = (await store.readText(`notes/${clean}`)) ?? '';
    const trashId = makeUniqueId('trash');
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
    await store.writeText(`.workspace/trash/${trashId}.json`, JSON.stringify({ item, content }));
    await store.deleteFile(`notes/${clean}`);
    this.searchIndex.remove(clean);
    return item;
  }

  async listTrash(_rootPath: string): Promise<TrashItem[]> {
    const store = await this.fs();
    const files = await store.listAllFiles('.workspace/trash/');
    const items: TrashItem[] = [];
    for (const f of files) {
      const raw = await store.readText(f.path);
      if (!raw) continue;
      try {
        const parsed = JSON.parse(raw) as { item?: TrashItem };
        if (parsed.item) items.push(parsed.item);
      } catch {
        // skip corrupted trash metadata
      }
    }
    return items.sort((a, b) => b.deletedAtMs - a.deletedAtMs);
  }

  async restoreFromTrash(_rootPath: string, trashId: string): Promise<string> {
    const store = await this.fs();
    const safeId = assertSingleSegmentId(trashId, 'trashId');
    const raw = await store.readText(`.workspace/trash/${safeId}.json`);
    if (!raw) throw new Error('回收站条目不存在');
    const parsed = JSON.parse(raw) as { item: TrashItem; content: string };
    const cleanOrig = assertSafeRelPath(parsed.item.originalRelativePath);
    await store.writeText(`notes/${cleanOrig}`, parsed.content);
    await store.deleteFile(`.workspace/trash/${safeId}.json`);
    this.searchIndex.upsert(cleanOrig, parsed.content, Date.now());
    return cleanOrig;
  }

  async permanentlyDeleteTrashItem(_rootPath: string, trashId: string): Promise<void> {
    const store = await this.fs();
    const safeId = assertSingleSegmentId(trashId, 'trashId');
    await store.deleteFile(`.workspace/trash/${safeId}.json`);
  }

  async readDocumentMetadataStore(_rootPath: string): Promise<DocumentMetadataStore> {
    const store = await this.fs();
    const raw = await store.readText('.workspace/config/doc-meta.json');
    if (!raw) return { schemaVersion: 1, entries: {} };
    try {
      return JSON.parse(raw) as DocumentMetadataStore;
    } catch {
      return { schemaVersion: 1, entries: {} };
    }
  }

  async saveDocumentMetadataStore(_rootPath: string, meta: DocumentMetadataStore): Promise<void> {
    const store = await this.fs();
    await store.writeText('.workspace/config/doc-meta.json', JSON.stringify(meta, null, 2));
  }

  async listCustomDocumentThemes(_rootPath: string): Promise<DocumentThemeDefinition[]> {
    const store = await this.fs();
    const files = await store.listAllFiles('.workspace/config/themes/');
    const out: DocumentThemeDefinition[] = [];
    for (const f of files) {
      const raw = await store.readText(f.path);
      if (!raw) continue;
      try {
        out.push(JSON.parse(raw) as DocumentThemeDefinition);
      } catch {
        // skip corrupted theme json
      }
    }
    return out;
  }

  async saveCustomDocumentTheme(_rootPath: string, theme: DocumentThemeDefinition): Promise<void> {
    const store = await this.fs();
    const safeId = assertSingleSegmentId(theme.id, 'themeId');
    await store.writeText(
      `.workspace/config/themes/${safeId}.theme.json`,
      JSON.stringify(theme, null, 2)
    );
  }

  async deleteCustomDocumentTheme(_rootPath: string, themeId: string): Promise<void> {
    const store = await this.fs();
    const safeId = assertSingleSegmentId(themeId, 'themeId');
    await store.deleteFile(`.workspace/config/themes/${safeId}.theme.json`);
  }

  async searchWorkspace(_rootPath: string, query: SearchQuery): Promise<SearchResultItem[]> {
    return this.searchIndex.search(query);
  }

  async getBacklinks(_rootPath: string, targetRelativePath: string): Promise<BacklinkItem[]> {
    const store = await this.fs();
    const files = await store.listAllFiles('notes/');
    const targetName = stripContentExtension(targetRelativePath.split('/').pop() ?? targetRelativePath);
    const out: BacklinkItem[] = [];
    for (const f of files) {
      const rel = f.path.slice('notes/'.length);
      if (rel === targetRelativePath || !rel.endsWith('.md')) continue;
      const text = (await store.readText(f.path)) ?? '';
      const hasLink =
        text.includes(`[[${targetName}`) ||
        text.includes(`[[${targetRelativePath}`) ||
        text.includes(`(${targetRelativePath})`) ||
        text.includes(`(./${targetRelativePath})`);
      if (hasLink) {
        out.push({
          sourceRelativePath: rel,
          sourceTitle: stripContentExtension(rel.split('/').pop() ?? rel),
          sourceContentKind: 'markdown',
          excerpt: text.slice(0, 120),
        });
      }
    }
    return out;
  }

  async getIndexStatus(_rootPath: string): Promise<IndexStatus> {
    return {
      indexedDocumentCount: this.searchIndex.getDocumentCount(),
      lastIndexedAtMs: Date.now(),
      isRebuilding: false,
      tokenizerName: 'web-hybrid-cjk-bigram',
    };
  }

  async rebuildSearchIndex(_rootPath: string): Promise<IndexStatus> {
    const store = await this.fs();
    this.searchIndex.clear();
    const files = await store.listAllFiles('notes/');
    for (const f of files) {
      const rel = f.path.slice('notes/'.length);
      const raw = await store.readText(f.path);
      if (raw !== null) {
        this.searchIndex.upsert(rel, raw, f.updatedAtMs);
      }
    }
    return this.getIndexStatus(_rootPath);
  }

  async saveAsset(_rootPath: string, request: SaveAssetRequest): Promise<SaveAssetResult> {
    const store = await this.fs();
    const bytes = base64ToUint8Array(request.bytesBase64);
    const safeName = (request.fileName || 'asset.bin').replace(/[^a-zA-Z0-9._\-\u4e00-\u9fff]/g, '_');
    const assetPath = `web/${makeUniqueId('ast')}_${safeName}`;
    await store.writeBytes(`.assets/${assetPath}`, bytes);
    return {
      assetPath,
      fileName: request.fileName,
      mimeType: request.mimeType,
      sizeBytes: bytes.byteLength,
    };
  }

  async readAssetDataUrl(_rootPath: string, assetPath: string): Promise<string> {
    const store = await this.fs();
    const clean = assertSafeRelPath(assetPath.replace(/^\.?assets\//, ''));
    const bytes = await store.readBytes(`.assets/${clean}`);
    if (!bytes) throw new Error(`附件不存在: ${clean}`);
    const mime = guessMimeFromPath(clean);
    return `data:${mime};base64,${uint8ArrayToBase64(bytes)}`;
  }

  async listAssets(_rootPath: string): Promise<AssetEntry[]> {
    const store = await this.fs();
    const files = await store.listAllFiles('.assets/');
    return files.map((f) => {
      const assetPath = f.path.slice('.assets/'.length);
      return {
        assetPath,
        fileName: assetPath.split('/').pop() ?? assetPath,
        mimeType: guessMimeFromPath(assetPath),
        sizeBytes: f.size,
        updatedAtMs: f.updatedAtMs,
        referencedBy: [],
        isOrphan: false,
      };
    });
  }

  async deleteAssets(_rootPath: string, assetPaths: string[]): Promise<{ deletedCount: number }> {
    const store = await this.fs();
    let deletedCount = 0;
    for (const p of assetPaths) {
      const clean = assertSafeRelPath(p.replace(/^assets\//, ''));
      await store.deleteFile(`assets/${clean}`);
      deletedCount += 1;
    }
    return { deletedCount };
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

  async createSnapshot(_rootPath: string, reason = 'Web 本地快照'): Promise<SnapshotEntry> {
    const store = await this.fs();
    const id = makeUniqueId('snap');
    const allFiles = (await store.listAllFiles()).filter(
      (f) =>
        f.path.startsWith('notes/') ||
        f.path.startsWith('.assets/') ||
        f.path.startsWith('.workspace/config/')
    );
    const payload: Record<string, string> = {};
    let totalBytes = 0;
    for (const f of allFiles) {
      const bytes = await store.readBytes(f.path);
      if (bytes) {
        totalBytes += bytes.byteLength;
        payload[f.path] = uint8ArrayToBase64(bytes);
      }
    }
    const entry: SnapshotEntry = {
      id,
      createdAtMs: Date.now(),
      reason,
      fileCount: allFiles.length,
      totalBytes,
    };
    await store.writeText(
      `.workspace/sync/snapshots/${id}.json`,
      JSON.stringify({ entry, payload })
    );
    return entry;
  }

  async listSnapshots(_rootPath: string): Promise<SnapshotEntry[]> {
    const store = await this.fs();
    const files = await store.listAllFiles('.workspace/sync/snapshots/');
    const out: SnapshotEntry[] = [];
    for (const f of files) {
      const raw = await store.readText(f.path);
      if (!raw) continue;
      try {
        const parsed = JSON.parse(raw) as { entry?: SnapshotEntry };
        if (parsed.entry) out.push(parsed.entry);
      } catch {
        // skip corrupted snapshot json
      }
    }
    return out.sort((a, b) => b.createdAtMs - a.createdAtMs);
  }

  async restoreSnapshot(rootPath: string, snapshotId: string): Promise<{ restoredFiles: number }> {
    const store = await this.fs();
    const safeId = assertSingleSegmentId(snapshotId, 'snapshotId');
    const raw = await store.readText(`.workspace/sync/snapshots/${safeId}.json`);
    if (!raw) throw new Error(`快照不存在: ${safeId}`);
    const parsed = JSON.parse(raw) as { payload: Record<string, string> };
    let restoredFiles = 0;
    for (const [p, b64] of Object.entries(parsed.payload)) {
      const clean = assertSafeRelPath(p);
      await store.writeBytes(clean, base64ToUint8Array(b64));
      restoredFiles += 1;
    }
    await this.rebuildSearchIndex(rootPath);
    return { restoredFiles };
  }

  async deleteSnapshot(_rootPath: string, snapshotId: string): Promise<void> {
    const store = await this.fs();
    const safeId = assertSingleSegmentId(snapshotId, 'snapshotId');
    await store.deleteFile(`.workspace/sync/snapshots/${safeId}.json`);
  }

  /** 导出整库 ZIP（返回 base64 data URI 于 outputPath，供浏览器下载或测试校验） */
  async exportVaultZip(_rootPath: string): Promise<ZipBackupResult> {
    const store = await this.fs();
    const allFiles = (await store.listAllFiles()).filter(
      (f) =>
        f.path.startsWith('notes/') ||
        f.path.startsWith('.assets/') ||
        f.path.startsWith('.workspace/config/')
    );
    const entries: ZipArchiveEntry[] = [];
    for (const f of allFiles) {
      const bytes = await store.readBytes(f.path);
      if (bytes) entries.push({ path: f.path, data: bytes });
    }
    const zipBytes = encodeZipStore(entries);
    return {
      outputPath: uint8ArrayToBase64(zipBytes),
      fileCount: entries.length,
      totalBytes: zipBytes.byteLength,
      createdAtMs: Date.now(),
    };
  }

  async validateAndRestoreVaultZip(
    rootPath: string,
    zipBase64: string,
    dryRun = false
  ): Promise<ZipRestoreValidation> {
    try {
      const entries = decodeZipStore(base64ToUint8Array(zipBase64));
      let noteFileCount = 0;
      let assetFileCount = 0;
      let configFileCount = 0;
      const warnings: string[] = [];
      const errors: string[] = [];

      const normalizedEntries: Array<{ path: string; data: Uint8Array }> = [];
      for (const e of entries) {
        const normalized = e.path.replace(/\\/g, '/');
        if (normalized.endsWith('/')) continue;
        const segments = normalized.split('/');
        if (
          normalized.startsWith('/') ||
          /^[a-zA-Z]:/.test(normalized) ||
          normalized.includes('\0') ||
          segments.some((s) => s === '..' || s === '.')
        ) {
          errors.push(`不安全路径: ${e.path}`);
          continue;
        }
        if (normalized.startsWith('notes/')) {
          noteFileCount += 1;
          normalizedEntries.push({ path: normalized, data: e.data });
        } else if (normalized.startsWith('.assets/') || normalized.startsWith('assets/')) {
          assetFileCount += 1;
          const mappedPath = normalized.startsWith('assets/')
            ? `.assets/${normalized.slice('assets/'.length)}`
            : normalized;
          normalizedEntries.push({ path: mappedPath, data: e.data });
        } else if (normalized.startsWith('.workspace/config/')) {
          configFileCount += 1;
          normalizedEntries.push({ path: normalized, data: e.data });
        } else {
          warnings.push(`忽略条目: ${e.path}`);
        }
      }

      if (noteFileCount === 0 && configFileCount === 0) {
        errors.push('归档包缺少有效的 notes/ 或 .workspace/config/ 内容');
      }

      const valid = errors.length === 0;
      if (dryRun || !valid) {
        return { valid, dryRun, noteFileCount, assetFileCount, configFileCount, warnings, errors };
      }

      const store = await this.fs();
      let restoredFiles = 0;
      for (const e of normalizedEntries) {
        await store.writeBytes(e.path, e.data);
        restoredFiles += 1;
      }
      await this.rebuildSearchIndex(rootPath);
      return {
        valid: true,
        dryRun: false,
        noteFileCount,
        assetFileCount,
        configFileCount,
        warnings,
        errors,
        restoredFiles,
      };
    } catch (err) {
      return {
        valid: false,
        dryRun,
        noteFileCount: 0,
        assetFileCount: 0,
        configFileCount: 0,
        warnings: [],
        errors: [String(err)],
      };
    }
  }

  windowControls = {
    minimize: async () => undefined,
    toggleMaximize: async () => undefined,
    close: async () => undefined,
    isMaximized: async () => false,
  };
}
