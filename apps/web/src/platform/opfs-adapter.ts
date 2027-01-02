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

export interface ListFilesOptions {
  readonly excludeDotDirs?: boolean;
}

interface ListedFile {
  path: string;
  size: number;
  updatedAtMs: number;
}

interface RawFsBackend {
  readonly backendType: 'opfs' | 'memory-fallback';
  readText(path: string): Promise<string | null>;
  writeText(path: string, content: string): Promise<void>;
  readBytes(path: string): Promise<Uint8Array | null>;
  writeBytes(path: string, bytes: Uint8Array): Promise<void>;
  deleteFile(path: string): Promise<void>;
  listAllFiles(prefix?: string, options?: ListFilesOptions): Promise<ListedFile[]>;
}

const TEXT_ENCODER = new TextEncoder();
const TEXT_DECODER = new TextDecoder();
const IO_CONCURRENCY = 16;
const ASSET_DATA_URL_LRU_LIMIT = 64;

/** 有界并发工作池 */
async function runWithConcurrency<T, R>(
  items: readonly T[],
  limit: number,
  worker: (item: T, index: number) => Promise<R>
): Promise<R[]> {
  if (items.length === 0) return [];
  const results = new Array<R>(items.length);
  let cursor = 0;
  const workerCount = Math.min(Math.max(1, limit), items.length);
  const runners = Array.from({ length: workerCount }, async () => {
    while (true) {
      const idx = cursor;
      cursor += 1;
      if (idx >= items.length) break;
      results[idx] = await worker(items[idx]!, idx);
    }
  });
  await Promise.all(runners);
  return results;
}

function hasDotDirSegment(path: string, prefixLen = 0): boolean {
  const rest = prefixLen > 0 ? path.slice(prefixLen) : path;
  if (!rest) return false;
  if (rest.startsWith('.')) return true;
  return rest.includes('/.');
}

class MemoryRawFs implements RawFsBackend {
  readonly backendType = 'memory-fallback' as const;
  private readonly files = new Map<string, { bytes: Uint8Array; updatedAtMs: number }>();

  async readText(path: string): Promise<string | null> {
    const entry = this.files.get(path);
    return entry ? TEXT_DECODER.decode(entry.bytes) : null;
  }

  async writeText(path: string, content: string): Promise<void> {
    this.files.set(path, {
      bytes: TEXT_ENCODER.encode(content),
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

  async listAllFiles(prefix = '', options?: ListFilesOptions): Promise<ListedFile[]> {
    const cleanPrefix = prefix.replace(/\\/g, '/').replace(/^\/+/, '');
    const excludeDotDirs = options?.excludeDotDirs ?? false;
    const out: ListedFile[] = [];
    for (const [p, v] of this.files.entries()) {
      if (cleanPrefix && !p.startsWith(cleanPrefix)) continue;
      if (excludeDotDirs && hasDotDirSegment(p, cleanPrefix.length)) continue;
      out.push({ path: p, size: v.bytes.byteLength, updatedAtMs: v.updatedAtMs });
    }
    return out.sort((a, b) => a.path.localeCompare(b.path));
  }
}

class OpfsRawFs implements RawFsBackend {
  readonly backendType = 'opfs' as const;
  private readonly writeLocks = new Map<string, Promise<void>>();
  private readonly dirHandleCache = new Map<string, FileSystemDirectoryHandle>();

  constructor(private readonly rootHandle: FileSystemDirectoryHandle) {
    this.dirHandleCache.set('', rootHandle);
  }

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

  private async resolveDir(
    dirPath: string,
    create: boolean
  ): Promise<FileSystemDirectoryHandle | null> {
    if (dirPath === '') return this.rootHandle;
    if (dirPath.includes('\0')) return null;
    const cached = this.dirHandleCache.get(dirPath);
    if (cached) return cached;

    const parts = dirPath.split('/').filter(Boolean);
    if (parts.some((seg) => seg === '.' || seg === '..')) return null;

    let dir = this.rootHandle;
    let currentPath = '';
    for (const seg of parts) {
      currentPath = currentPath ? `${currentPath}/${seg}` : seg;
      const hit = this.dirHandleCache.get(currentPath);
      if (hit) {
        dir = hit;
        continue;
      }
      try {
        dir = await dir.getDirectoryHandle(seg, { create });
        this.dirHandleCache.set(currentPath, dir);
      } catch {
        return null;
      }
    }
    return dir;
  }

  private async resolveParentDir(
    relPath: string,
    create: boolean
  ): Promise<{ dir: FileSystemDirectoryHandle; fileName: string; dirPath: string } | null> {
    if (relPath.includes('\0')) return null;
    const parts = relPath.replace(/\\/g, '/').replace(/^\/+/, '').split('/').filter(Boolean);
    if (parts.some((seg) => seg === '.' || seg === '..')) return null;
    const fileName = parts.pop();
    if (!fileName) return null;
    const dirPath = parts.join('/');
    const dir = await this.resolveDir(dirPath, create);
    if (!dir) return null;
    return { dir, fileName, dirPath };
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
    return bytes ? TEXT_DECODER.decode(bytes) : null;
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
        // 避免对常规 ArrayBuffer-backed Uint8Array 的多余整块拷贝；仅 SharedArrayBuffer 时才复制
        let payload: Uint8Array<ArrayBuffer>;
        if (bytes.buffer instanceof ArrayBuffer) {
          payload = new Uint8Array(bytes.buffer, bytes.byteOffset, bytes.byteLength);
        } else {
          payload = new Uint8Array(bytes.byteLength);
          payload.set(bytes);
        }
        await writable.write(payload);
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
    await this.writeBytes(path, TEXT_ENCODER.encode(content));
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

  async listAllFiles(prefix = '', options?: ListFilesOptions): Promise<ListedFile[]> {
    const cleanPrefix = prefix.replace(/\\/g, '/').replace(/^\/+/, '');
    const excludeDotDirs = options?.excludeDotDirs ?? false;

    // 1. Prefix 子目录直达，避免从根全盘递归扫描
    let startDir = this.rootHandle;
    let startBase = '';
    if (cleanPrefix) {
      const lastSlash = cleanPrefix.lastIndexOf('/');
      if (lastSlash >= 0) {
        const dirPrefix = cleanPrefix.slice(0, lastSlash);
        const resolved = await this.resolveDir(dirPrefix, false);
        if (!resolved) return [];
        startDir = resolved;
        startBase = dirPrefix;
      }
    }

    // 2. 遍历目录收集文件句柄，支持目录级点目录剪枝
    const fileHandles: Array<{ path: string; handle: FileSystemFileHandle }> = [];
    const walk = async (dir: FileSystemDirectoryHandle, base: string): Promise<void> => {
      const iter = (
        dir as unknown as {
          entries(): AsyncIterableIterator<[string, FileSystemHandle]>;
        }
      ).entries();
      const subDirs: Array<{ handle: FileSystemDirectoryHandle; path: string }> = [];
      for await (const [name, handle] of iter) {
        const full = base ? `${base}/${name}` : name;
        if (handle.kind === 'directory') {
          if (excludeDotDirs && name.startsWith('.')) {
            continue;
          }
          // 若指定了 prefix，仅深入可能与 prefix 相交的子目录
          if (cleanPrefix && !full.startsWith(cleanPrefix) && !cleanPrefix.startsWith(`${full}/`)) {
            continue;
          }
          this.dirHandleCache.set(full, handle as FileSystemDirectoryHandle);
          subDirs.push({ handle: handle as FileSystemDirectoryHandle, path: full });
        } else if (handle.kind === 'file') {
          if (!cleanPrefix || full.startsWith(cleanPrefix)) {
            fileHandles.push({ path: full, handle: handle as FileSystemFileHandle });
          }
        }
      }
      for (const sub of subDirs) {
        await walk(sub.handle, sub.path);
      }
    };

    await walk(startDir, startBase);

    // 3. 16 并发工作池批量读取文件元信息
    const listed = await runWithConcurrency(fileHandles, IO_CONCURRENCY, async ({ path, handle }) => {
      const f = await handle.getFile();
      return { path, size: f.size, updatedAtMs: f.lastModified };
    });

    return listed.sort((a, b) => a.path.localeCompare(b.path));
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

const WIKILINK_RE = /\[\[([^\]|#\r\n]+)(?:[|#][^\]]*)?\]\]/g;
const MDLINK_RE = /\((\.\/)?([^)#?\r\n\s]+)(?:[?#][^)\r\n]*)?\)/g;

/** 提取 Markdown 文本中的出链目标键（支持 [[name]]、[[relPath]]、(relPath)、(./relPath)） */
function extractMarkdownLinkKeys(text: string): Set<string> {
  const keys = new Set<string>();
  if (!text) return keys;

  if (text.includes('[[')) {
    WIKILINK_RE.lastIndex = 0;
    let m: RegExpExecArray | null;
    while ((m = WIKILINK_RE.exec(text)) !== null) {
      const target = m[1]?.trim();
      if (!target) continue;
      keys.add(`wiki:${target}`);
      const stripped = stripContentExtension(target);
      if (stripped !== target) {
        keys.add(`wiki:${stripped}`);
      }
      const base = target.split('/').pop();
      if (base && base !== target) {
        keys.add(`wiki:${base}`);
        keys.add(`wiki:${stripContentExtension(base)}`);
      }
    }
  }

  if (text.includes('(')) {
    MDLINK_RE.lastIndex = 0;
    let m: RegExpExecArray | null;
    while ((m = MDLINK_RE.exec(text)) !== null) {
      const href = m[2]?.trim();
      if (!href || href.startsWith('http://') || href.startsWith('https://')) continue;
      keys.add(`md:${href}`);
    }
  }

  return keys;
}

const SNAPSHOT_INDEX_PATH = '.sedge/sync/snapshots/index.json';
const TRASH_INDEX_PATH = '.sedge/trash/index.json';

interface BacklinkDocSummary {
  title: string;
  contentKind: ContentKind;
  excerpt: string;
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

  // 内存增量反向链接索引
  private readonly outgoingLinks = new Map<string, Set<string>>();
  private readonly incomingLinks = new Map<string, Set<string>>();
  private readonly backlinkSummaries = new Map<string, BacklinkDocSummary>();

  // 后台索引重建状态与并发保护
  private pendingIndexRebuild: Promise<IndexStatus> | null = null;
  private isRebuildingIndex = false;
  private lastIndexedAtMs = 0;
  private dirtyDuringRebuild: Set<string> | null = null;

  // 附件 DataURL LRU 缓存（64 项）
  private readonly assetDataUrlCache = new Map<string, string>();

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

  private removeBacklinkDoc(relativePath: string): void {
    const prevKeys = this.outgoingLinks.get(relativePath);
    if (prevKeys) {
      for (const key of prevKeys) {
        const sources = this.incomingLinks.get(key);
        if (sources) {
          sources.delete(relativePath);
          if (sources.size === 0) {
            this.incomingLinks.delete(key);
          }
        }
      }
      this.outgoingLinks.delete(relativePath);
    }
    this.backlinkSummaries.delete(relativePath);
  }

  private upsertBacklinkDoc(relativePath: string, content: string): void {
    this.removeBacklinkDoc(relativePath);
    if (!relativePath.endsWith('.md')) return;
    const keys = extractMarkdownLinkKeys(content);
    if (keys.size === 0) return;
    this.outgoingLinks.set(relativePath, keys);
    for (const key of keys) {
      let sources = this.incomingLinks.get(key);
      if (!sources) {
        sources = new Set<string>();
        this.incomingLinks.set(key, sources);
      }
      sources.add(relativePath);
    }
    this.backlinkSummaries.set(relativePath, {
      title: stripContentExtension(relativePath.split('/').pop() ?? relativePath),
      contentKind: 'markdown',
      excerpt: content.slice(0, 120),
    });
  }

  private clearBacklinkIndex(): void {
    this.outgoingLinks.clear();
    this.incomingLinks.clear();
    this.backlinkSummaries.clear();
  }

  private indexDocumentLive(relativePath: string, content: string, updatedAtMs: number): void {
    if (this.dirtyDuringRebuild) {
      this.dirtyDuringRebuild.add(relativePath);
    }
    this.searchIndex.upsert(relativePath, content, updatedAtMs);
    this.upsertBacklinkDoc(relativePath, content);
  }

  private removeDocumentLive(relativePath: string): void {
    if (this.dirtyDuringRebuild) {
      this.dirtyDuringRebuild.add(relativePath);
    }
    this.searchIndex.remove(relativePath);
    this.removeBacklinkDoc(relativePath);
  }

  private getCachedAssetDataUrl(cleanAssetPath: string): string | null {
    const hit = this.assetDataUrlCache.get(cleanAssetPath);
    if (hit === undefined) return null;
    // LRU 刷新
    this.assetDataUrlCache.delete(cleanAssetPath);
    this.assetDataUrlCache.set(cleanAssetPath, hit);
    return hit;
  }

  private setCachedAssetDataUrl(cleanAssetPath: string, dataUrl: string): void {
    if (this.assetDataUrlCache.has(cleanAssetPath)) {
      this.assetDataUrlCache.delete(cleanAssetPath);
    } else if (this.assetDataUrlCache.size >= ASSET_DATA_URL_LRU_LIMIT) {
      const oldestKey = this.assetDataUrlCache.keys().next().value;
      if (oldestKey !== undefined) {
        this.assetDataUrlCache.delete(oldestKey);
      }
    }
    this.assetDataUrlCache.set(cleanAssetPath, dataUrl);
  }

  private async readJsonArray<T>(store: RawFsBackend, path: string): Promise<T[] | null> {
    const raw = await store.readText(path);
    if (!raw) return null;
    try {
      const parsed = JSON.parse(raw) as unknown;
      return Array.isArray(parsed) ? (parsed as T[]) : null;
    } catch {
      return null;
    }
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
    const cfgRaw = await store.readText('.sedge/config/workspace.json');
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
      await store.writeText('.sedge/config/workspace.json', JSON.stringify(config, null, 2));
      const existingWelcome = await store.readText('欢迎使用 Sedge Web.md');
      if (existingWelcome === null) {
        await store.writeText(
          '欢迎使用 Sedge Web.md',
          '# 欢迎使用 Sedge Web\n\n本工作空间基于浏览器 **OPFS（Origin Private File System）** 本地持久化存储，支持五类内容编辑与整库 ZIP 导出恢复。'
        );
      }
    }

    // 立即返回 WorkspaceInfo，后台分片异步重建搜索与反链索引
    void this.startBackgroundIndexRebuild(rootPath);
    return { rootPath, config };
  }

  private startBackgroundIndexRebuild(rootPath: string): Promise<IndexStatus> {
    if (this.pendingIndexRebuild) {
      return this.pendingIndexRebuild;
    }
    const task = this.runIndexRebuild(rootPath, true).finally(() => {
      if (this.pendingIndexRebuild === task) {
        this.pendingIndexRebuild = null;
      }
    });
    this.pendingIndexRebuild = task;
    return task;
  }

  async saveWorkspaceConfig(_rootPath: string, config: WorkspaceConfig): Promise<void> {
    const store = await this.fs();
    await store.writeText('.sedge/config/workspace.json', JSON.stringify(config, null, 2));
  }

  async listWorkspaceTree(_rootPath: string): Promise<WorkspaceNode[]> {
    const store = await this.fs();
    const files = await store.listAllFiles('', { excludeDotDirs: true });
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
      const rel = f.path;
      if (!rel || rel.startsWith('.')) continue;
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
    const content = await store.readText(clean);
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
    await store.writeText(clean, content);
    this.indexDocumentLive(clean, content, updatedAtMs);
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
    await store.writeText(relPath, content);
    this.indexDocumentLive(relPath, content, updatedAtMs);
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
    const content = await store.readText(cleanOld);
    if (content === null) throw new Error(`原文件不存在: ${cleanOld}`);
    await store.writeText(cleanNew, content);
    if (cleanOld !== cleanNew) {
      await store.deleteFile(cleanOld);
    }
    this.removeDocumentLive(cleanOld);
    this.indexDocumentLive(cleanNew, content, Date.now());
    return {
      oldRelativePath: cleanOld,
      newRelativePath: cleanNew,
      updatedReferenceCount: 0,
    };
  }

  async moveToTrash(_rootPath: string, relativePath: string): Promise<TrashItem> {
    const store = await this.fs();
    const clean = assertSafeRelPath(relativePath);
    const content = (await store.readText(clean)) ?? '';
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

    // 元数据与正文分离存储
    await store.writeText(`.sedge/trash/${trashId}.data`, content);
    const existing = await this.loadTrashIndexWithLegacyCompat(store);
    existing.unshift(item);
    await store.writeText(TRASH_INDEX_PATH, JSON.stringify(existing));

    await store.deleteFile(clean);
    this.removeDocumentLive(clean);
    return item;
  }

  private async loadTrashIndexWithLegacyCompat(store: RawFsBackend): Promise<TrashItem[]> {
    const indexed = (await this.readJsonArray<TrashItem>(store, TRASH_INDEX_PATH)) ?? [];
    const byId = new Map<string, TrashItem>();
    for (const item of indexed) {
      if (item && item.trashId) byId.set(item.trashId, item);
    }

    // 向下兼容旧版单文件 .sedge/trash/<id>.json
    const files = await store.listAllFiles('.sedge/trash/');
    const legacyFiles = files.filter(
      (f) => f.path.endsWith('.json') && f.path !== TRASH_INDEX_PATH
    );
    let hasLegacyAdditions = false;
    if (legacyFiles.length > 0) {
      await runWithConcurrency(legacyFiles, IO_CONCURRENCY, async (f) => {
        const raw = await store.readText(f.path);
        if (!raw) return;
        try {
          const parsed = JSON.parse(raw) as { item?: TrashItem };
          if (parsed.item && !byId.has(parsed.item.trashId)) {
            byId.set(parsed.item.trashId, parsed.item);
            hasLegacyAdditions = true;
          }
        } catch {
          // skip corrupted trash metadata
        }
      });
    }

    const sorted = Array.from(byId.values()).sort((a, b) => b.deletedAtMs - a.deletedAtMs);
    if (hasLegacyAdditions) {
      await store.writeText(TRASH_INDEX_PATH, JSON.stringify(sorted));
    }
    return sorted;
  }

  async listTrash(_rootPath: string): Promise<TrashItem[]> {
    const store = await this.fs();
    return this.loadTrashIndexWithLegacyCompat(store);
  }

  async restoreFromTrash(_rootPath: string, trashId: string): Promise<string> {
    const store = await this.fs();
    const safeId = assertSingleSegmentId(trashId, 'trashId');

    const index = await this.loadTrashIndexWithLegacyCompat(store);
    const meta = index.find((entry) => entry.trashId === safeId);
    const separatedContent = await store.readText(`.sedge/trash/${safeId}.data`);

    let originalRelativePath: string;
    let content: string;

    if (meta && separatedContent !== null) {
      originalRelativePath = meta.originalRelativePath;
      content = separatedContent;
      await store.deleteFile(`.sedge/trash/${safeId}.data`);
    } else {
      // 向下兼容旧版单文件 .sedge/trash/<id>.json
      const raw = await store.readText(`.sedge/trash/${safeId}.json`);
      if (!raw) throw new Error('回收站条目不存在');
      const parsed = JSON.parse(raw) as { item: TrashItem; content: string };
      originalRelativePath = parsed.item.originalRelativePath;
      content = parsed.content;
      await store.deleteFile(`.sedge/trash/${safeId}.json`);
    }

    const remaining = index.filter((entry) => entry.trashId !== safeId);
    await store.writeText(TRASH_INDEX_PATH, JSON.stringify(remaining));

    const cleanOrig = assertSafeRelPath(originalRelativePath);
    await store.writeText(cleanOrig, content);
    this.indexDocumentLive(cleanOrig, content, Date.now());
    return cleanOrig;
  }

  async permanentlyDeleteTrashItem(_rootPath: string, trashId: string): Promise<void> {
    const store = await this.fs();
    const safeId = assertSingleSegmentId(trashId, 'trashId');
    await Promise.all([
      store.deleteFile(`.sedge/trash/${safeId}.data`),
      store.deleteFile(`.sedge/trash/${safeId}.json`),
    ]);
    const existing = await this.readJsonArray<TrashItem>(store, TRASH_INDEX_PATH);
    if (existing) {
      const filtered = existing.filter((entry) => entry.trashId !== safeId);
      await store.writeText(TRASH_INDEX_PATH, JSON.stringify(filtered));
    }
  }

  async readDocumentMetadataStore(_rootPath: string): Promise<DocumentMetadataStore> {
    const store = await this.fs();
    const raw = await store.readText('.sedge/config/doc-meta.json');
    if (!raw) return { schemaVersion: 1, entries: {} };
    try {
      return JSON.parse(raw) as DocumentMetadataStore;
    } catch {
      return { schemaVersion: 1, entries: {} };
    }
  }

  async saveDocumentMetadataStore(_rootPath: string, meta: DocumentMetadataStore): Promise<void> {
    const store = await this.fs();
    await store.writeText('.sedge/config/doc-meta.json', JSON.stringify(meta, null, 2));
  }

  async listCustomDocumentThemes(_rootPath: string): Promise<DocumentThemeDefinition[]> {
    const store = await this.fs();
    const files = await store.listAllFiles('.sedge/config/themes/');
    const results = await runWithConcurrency(files, IO_CONCURRENCY, async (f) => {
      const raw = await store.readText(f.path);
      if (!raw) return null;
      try {
        return JSON.parse(raw) as DocumentThemeDefinition;
      } catch {
        return null;
      }
    });
    return results.filter((t): t is DocumentThemeDefinition => t !== null);
  }

  async saveCustomDocumentTheme(_rootPath: string, theme: DocumentThemeDefinition): Promise<void> {
    const store = await this.fs();
    const safeId = assertSingleSegmentId(theme.id, 'themeId');
    await store.writeText(
      `.sedge/config/themes/${safeId}.theme.json`,
      JSON.stringify(theme, null, 2)
    );
  }

  async deleteCustomDocumentTheme(_rootPath: string, themeId: string): Promise<void> {
    const store = await this.fs();
    const safeId = assertSingleSegmentId(themeId, 'themeId');
    await store.deleteFile(`.sedge/config/themes/${safeId}.theme.json`);
  }

  async searchWorkspace(_rootPath: string, query: SearchQuery): Promise<SearchResultItem[]> {
    if (this.pendingIndexRebuild) {
      await this.pendingIndexRebuild;
    }
    return this.searchIndex.search(query);
  }

  async getBacklinks(_rootPath: string, targetRelativePath: string): Promise<BacklinkItem[]> {
    if (this.pendingIndexRebuild) {
      await this.pendingIndexRebuild;
    }
    const cleanTarget = normalizeRelativePath(targetRelativePath);
    const targetBase = cleanTarget.split('/').pop() ?? cleanTarget;
    const targetName = stripContentExtension(targetBase);

    const lookupKeys = [
      `wiki:${targetName}`,
      `wiki:${cleanTarget}`,
      `wiki:${stripContentExtension(cleanTarget)}`,
      `md:${cleanTarget}`,
    ];

    const matchedSources = new Set<string>();
    for (const key of lookupKeys) {
      const sources = this.incomingLinks.get(key);
      if (!sources) continue;
      for (const src of sources) {
        if (src !== cleanTarget && src !== targetRelativePath) {
          matchedSources.add(src);
        }
      }
    }

    const out: BacklinkItem[] = [];
    for (const src of matchedSources) {
      const summary = this.backlinkSummaries.get(src);
      out.push({
        sourceRelativePath: src,
        sourceTitle: summary?.title ?? stripContentExtension(src.split('/').pop() ?? src),
        sourceContentKind: summary?.contentKind ?? 'markdown',
        excerpt: summary?.excerpt ?? '',
      });
    }
    return out;
  }

  async getIndexStatus(_rootPath: string): Promise<IndexStatus> {
    return {
      indexedDocumentCount: this.searchIndex.getDocumentCount(),
      lastIndexedAtMs: this.lastIndexedAtMs || Date.now(),
      isRebuilding: this.isRebuildingIndex,
      tokenizerName: 'web-hybrid-cjk-bigram',
    };
  }

  private async runIndexRebuild(rootPath: string, background: boolean): Promise<IndexStatus> {
    const store = await this.fs();
    this.isRebuildingIndex = true;
    const dirtySet = new Set<string>();
    this.dirtyDuringRebuild = dirtySet;

    try {
      const files = await store.listAllFiles('', { excludeDotDirs: true });
      const docFiles = files.filter((f) => !f.path.startsWith('.') && inferContentKindFromPath(f.path));

      if (!background) {
        // 显式全量重建：清空现有索引（保留重建期间写入的脏文档）
        this.searchIndex.clear();
        this.clearBacklinkIndex();
      }

      const CHUNK_SIZE = IO_CONCURRENCY;
      for (let offset = 0; offset < docFiles.length; offset += CHUNK_SIZE) {
        const chunk = docFiles.slice(offset, offset + CHUNK_SIZE);
        const contents = await Promise.all(
          chunk.map(async (f) => ({
            file: f,
            raw: await store.readText(f.path),
          }))
        );
        for (const { file, raw } of contents) {
          if (dirtySet.has(file.path)) continue;
          if (raw !== null) {
            this.searchIndex.upsert(file.path, raw, file.updatedAtMs);
            this.upsertBacklinkDoc(file.path, raw);
          }
        }
        if (background && offset + CHUNK_SIZE < docFiles.length) {
          await new Promise<void>((resolve) => setTimeout(resolve, 0));
        }
      }

      this.lastIndexedAtMs = Date.now();
    } finally {
      this.dirtyDuringRebuild = null;
      this.isRebuildingIndex = false;
    }

    return this.getIndexStatus(rootPath);
  }

  async rebuildSearchIndex(rootPath: string): Promise<IndexStatus> {
    const task = this.runIndexRebuild(rootPath, false).finally(() => {
      if (this.pendingIndexRebuild === task) {
        this.pendingIndexRebuild = null;
      }
    });
    this.pendingIndexRebuild = task;
    return task;
  }

  async saveAsset(_rootPath: string, request: SaveAssetRequest): Promise<SaveAssetResult> {
    const store = await this.fs();
    const bytes = base64ToUint8Array(request.bytesBase64);
    const safeName = (request.fileName || 'asset.bin').replace(/[^a-zA-Z0-9._\-\u4e00-\u9fff]/g, '_');
    const assetPath = `web/${makeUniqueId('ast')}_${safeName}`;
    await store.writeBytes(`.assets/${assetPath}`, bytes);
    const mime = request.mimeType || guessMimeFromPath(assetPath);
    this.setCachedAssetDataUrl(assetPath, `data:${mime};base64,${request.bytesBase64}`);
    return {
      assetPath,
      fileName: request.fileName,
      mimeType: request.mimeType,
      sizeBytes: bytes.byteLength,
    };
  }

  async readAssetDataUrl(_rootPath: string, assetPath: string): Promise<string> {
    const clean = assertSafeRelPath(assetPath.replace(/^\.?assets\//, ''));
    const cached = this.getCachedAssetDataUrl(clean);
    if (cached !== null) return cached;

    const store = await this.fs();
    const bytes = await store.readBytes(`.assets/${clean}`);
    if (!bytes) throw new Error(`附件不存在: ${clean}`);
    const mime = guessMimeFromPath(clean);
    const dataUrl = `data:${mime};base64,${uint8ArrayToBase64(bytes)}`;
    this.setCachedAssetDataUrl(clean, dataUrl);
    return dataUrl;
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
      const clean = assertSafeRelPath(p.replace(/^\.?assets\//, ''));
      this.assetDataUrlCache.delete(clean);
      await Promise.all([
        store.deleteFile(`.assets/${clean}`),
        store.deleteFile(`assets/${clean}`),
      ]);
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

  private async listBackupTargetFiles(store: RawFsBackend): Promise<ListedFile[]> {
    const [docFiles, assetFiles, configFiles] = await Promise.all([
      store.listAllFiles('', { excludeDotDirs: true }),
      store.listAllFiles('.assets/'),
      store.listAllFiles('.sedge/config/'),
    ]);
    return [...docFiles, ...assetFiles, ...configFiles];
  }

  private async loadSnapshotIndexWithLegacyCompat(store: RawFsBackend): Promise<SnapshotEntry[]> {
    const indexed = (await this.readJsonArray<SnapshotEntry>(store, SNAPSHOT_INDEX_PATH)) ?? [];
    const byId = new Map<string, SnapshotEntry>();
    for (const item of indexed) {
      if (item && item.id) byId.set(item.id, item);
    }

    // 向下兼容旧版单文件 .sedge/sync/snapshots/<id>.json（跳过 .zip 内容体）
    const files = await store.listAllFiles('.sedge/sync/snapshots/');
    const legacyFiles = files.filter(
      (f) => f.path.endsWith('.json') && f.path !== SNAPSHOT_INDEX_PATH
    );
    let hasLegacyAdditions = false;
    if (legacyFiles.length > 0) {
      await runWithConcurrency(legacyFiles, IO_CONCURRENCY, async (f) => {
        const raw = await store.readText(f.path);
        if (!raw) return;
        try {
          const parsed = JSON.parse(raw) as { entry?: SnapshotEntry };
          if (parsed.entry && !byId.has(parsed.entry.id)) {
            byId.set(parsed.entry.id, parsed.entry);
            hasLegacyAdditions = true;
          }
        } catch {
          // skip corrupted snapshot json
        }
      });
    }

    const sorted = Array.from(byId.values()).sort((a, b) => b.createdAtMs - a.createdAtMs);
    if (hasLegacyAdditions) {
      await store.writeText(SNAPSHOT_INDEX_PATH, JSON.stringify(sorted));
    }
    return sorted;
  }

  async createSnapshot(_rootPath: string, reason = 'Web 本地快照'): Promise<SnapshotEntry> {
    const store = await this.fs();
    const id = makeUniqueId('snap');
    const allFiles = await this.listBackupTargetFiles(store);

    const readResults = await runWithConcurrency(allFiles, IO_CONCURRENCY, async (f) => {
      const bytes = await store.readBytes(f.path);
      return bytes ? { path: f.path, data: bytes } : null;
    });

    const zipEntries: ZipArchiveEntry[] = [];
    let totalBytes = 0;
    for (const item of readResults) {
      if (!item) continue;
      zipEntries.push(item);
      totalBytes += item.data.byteLength;
    }

    const zipBytes = encodeZipStore(zipEntries);
    await store.writeBytes(`.sedge/sync/snapshots/${id}.zip`, zipBytes);

    const entry: SnapshotEntry = {
      id,
      createdAtMs: Date.now(),
      reason,
      fileCount: zipEntries.length,
      totalBytes,
    };

    const existing = await this.loadSnapshotIndexWithLegacyCompat(store);
    existing.unshift(entry);
    await store.writeText(SNAPSHOT_INDEX_PATH, JSON.stringify(existing));

    return entry;
  }

  async listSnapshots(_rootPath: string): Promise<SnapshotEntry[]> {
    const store = await this.fs();
    return this.loadSnapshotIndexWithLegacyCompat(store);
  }

  async restoreSnapshot(rootPath: string, snapshotId: string): Promise<{ restoredFiles: number }> {
    const store = await this.fs();
    const safeId = assertSingleSegmentId(snapshotId, 'snapshotId');

    // 优先读取新版 ZIP 内容体，失败则向下兼容读取旧版 JSON 快照
    const zipBytes = await store.readBytes(`.sedge/sync/snapshots/${safeId}.zip`);
    let restoredFiles = 0;

    if (zipBytes) {
      const entries = decodeZipStore(zipBytes);
      await runWithConcurrency(entries, IO_CONCURRENCY, async (e) => {
        const clean = assertSafeRelPath(e.path);
        await store.writeBytes(clean, e.data);
      });
      restoredFiles = entries.length;
    } else {
      const raw = await store.readText(`.sedge/sync/snapshots/${safeId}.json`);
      if (!raw) throw new Error(`快照不存在: ${safeId}`);
      const parsed = JSON.parse(raw) as { payload: Record<string, string> };
      const pairs = Object.entries(parsed.payload);
      await runWithConcurrency(pairs, IO_CONCURRENCY, async ([p, b64]) => {
        const clean = assertSafeRelPath(p);
        await store.writeBytes(clean, base64ToUint8Array(b64));
      });
      restoredFiles = pairs.length;
    }

    this.assetDataUrlCache.clear();
    await this.rebuildSearchIndex(rootPath);
    return { restoredFiles };
  }

  async deleteSnapshot(_rootPath: string, snapshotId: string): Promise<void> {
    const store = await this.fs();
    const safeId = assertSingleSegmentId(snapshotId, 'snapshotId');
    await Promise.all([
      store.deleteFile(`.sedge/sync/snapshots/${safeId}.zip`),
      store.deleteFile(`.sedge/sync/snapshots/${safeId}.json`),
    ]);
    const existing = await this.readJsonArray<SnapshotEntry>(store, SNAPSHOT_INDEX_PATH);
    if (existing) {
      const filtered = existing.filter((entry) => entry.id !== safeId);
      await store.writeText(SNAPSHOT_INDEX_PATH, JSON.stringify(filtered));
    }
  }

  /** 导出整库 ZIP（返回 base64 data URI 于 outputPath，供浏览器下载或测试校验） */
  async exportVaultZip(_rootPath: string): Promise<ZipBackupResult> {
    const store = await this.fs();
    const allFiles = await this.listBackupTargetFiles(store);
    const readResults = await runWithConcurrency(allFiles, IO_CONCURRENCY, async (f) => {
      const bytes = await store.readBytes(f.path);
      return bytes ? { path: f.path, data: bytes } : null;
    });
    const entries: ZipArchiveEntry[] = [];
    for (const item of readResults) {
      if (item) entries.push(item);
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
        if (normalized.startsWith('.assets/')) {
          assetFileCount += 1;
          normalizedEntries.push({ path: normalized, data: e.data });
        } else if (normalized.startsWith('.sedge/config/')) {
          configFileCount += 1;
          normalizedEntries.push({ path: normalized, data: e.data });
        } else if (!normalized.startsWith('.')) {
          noteFileCount += 1;
          normalizedEntries.push({ path: normalized, data: e.data });
        } else {
          warnings.push(`忽略条目: ${e.path}`);
        }
      }

      if (noteFileCount === 0 && configFileCount === 0) {
        errors.push('归档包缺少有效的文档或 .sedge/config/ 内容');
      }

      const valid = errors.length === 0;
      if (dryRun || !valid) {
        return { valid, dryRun, noteFileCount, assetFileCount, configFileCount, warnings, errors };
      }

      const store = await this.fs();
      await runWithConcurrency(normalizedEntries, IO_CONCURRENCY, async (e) => {
        await store.writeBytes(e.path, e.data);
      });
      this.assetDataUrlCache.clear();
      await this.rebuildSearchIndex(rootPath);
      return {
        valid: true,
        dryRun: false,
        noteFileCount,
        assetFileCount,
        configFileCount,
        warnings,
        errors,
        restoredFiles: normalizedEntries.length,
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
