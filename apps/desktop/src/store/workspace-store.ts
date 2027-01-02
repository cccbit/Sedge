import { create } from 'zustand';
import { toast } from 'sonner';
import { t as i18nT } from '@sedge/i18n';
import {
  appendFileNameToManualOrder,
  buildFileNameForKind,
  getParentFolder,
  GLOBAL_DEFAULT_DOCUMENT_THEME_ID,
  inferContentKindFromPath,
  insertFileNameIntoManualOrder,
  isAutoUntitledPath,
  joinRelativePath,
  markAutoUntitledPath,
  mergePairedDocumentEntries,
  migrateSortConfigOnPathChange,
  moveAutoUntitledPath,
  normalizeTreeSortConfig,
  removePathFromSortConfig,
  reorderSiblingInSortConfig,
  resolveDocLinkTarget,
  setDefaultTreeSortPolicy,
  setFolderTreeSortOverride,
  sortPairedWorkspaceEntries,
  stripContentExtension,
  unmarkAutoUntitledPath,
} from '@sedge/core';
import type {
  AppThemeMode,
  AssetEntry,
  BacklinkItem,
  ContentKind,
  DocumentMetadataStore,
  DocumentThemeDefinition,
  IndexStatus,
  LinkSuggestionItem,
  TrashItem,
  TreeSortPolicy,
  WorkspaceConfig,
  WorkspaceNode,
  WorkspaceTreeSortConfig,
} from '@sedge/shared-types';
import type { OpenTabItem } from '@sedge/ui';
import { getPlatformAdapter } from '../platform';
import { saveDocVersion } from '../platform/tauri-adapter';
import { loadUiTypographySettings } from '../components/settings-typography';

/** 惰性清理 Markdown CodeMirror 独立撤销栈缓存（不增加首屏打包体积） */
function evictMarkdownStateCache(relativePath?: string, includeChildren = false): void {
  void import('@sedge/module-markdown')
    .then((mod) => {
      mod.clearMarkdownStateCache(relativePath, includeChildren);
    })
    .catch(() => {
      // ignore lazy chunk cleanup failure
    });
}

const APP_THEME_KEY = 'sedge_app_theme_mode';
let tabIdCounter = 0;
function createStableTabId(): string {
  tabIdCounter += 1;
  return `tab_${Date.now().toString(36)}_${tabIdCounter}`;
}
const GLOBAL_DOC_THEME_KEY = 'sedge_global_doc_theme_id';
const LAST_VAULT_KEY = 'sedge_last_vault_path';
const KNOWN_WORKSPACES_KEY = 'sedge_known_workspaces_v1';
const TRASH_AUTO_CLEANUP_DAYS_KEY = 'sedge_trash_auto_cleanup_days';

export interface KnownWorkspaceItem {
  readonly path: string;
  readonly name: string;
  readonly lastOpenedAt: number;
}

function normalizeWorkspacePathKey(rawPath: string): string {
  return rawPath.trim().replace(/[\\/]+$/, '').toLowerCase();
}

function deriveWorkspaceDisplayName(rawPath: string, fallback?: string): string {
  const trimmedFallback = fallback?.trim();
  if (trimmedFallback) return trimmedFallback;
  const cleaned = rawPath.trim().replace(/[\\/]+$/, '');
  const parts = cleaned.split(/[\\/]/).filter(Boolean);
  return parts[parts.length - 1] || cleaned || i18nT('common:untitled.workspace');
}

function loadKnownWorkspaces(): KnownWorkspaceItem[] {
  try {
    if (typeof localStorage === 'undefined') return [];
    const raw = localStorage.getItem(KNOWN_WORKSPACES_KEY);
    if (!raw) return [];
    const parsed = JSON.parse(raw);
    if (!Array.isArray(parsed)) return [];
    const seen = new Set<string>();
    const result: KnownWorkspaceItem[] = [];
    for (const item of parsed) {
      if (!item || typeof item !== 'object') continue;
      const path = typeof item.path === 'string' ? item.path.trim() : '';
      if (!path) continue;
      const key = normalizeWorkspacePathKey(path);
      if (seen.has(key)) continue;
      seen.add(key);
      result.push({
        path,
        name: deriveWorkspaceDisplayName(
          path,
          typeof item.name === 'string' ? item.name : undefined
        ),
        lastOpenedAt:
          typeof item.lastOpenedAt === 'number' && Number.isFinite(item.lastOpenedAt)
            ? item.lastOpenedAt
            : Date.now(),
      });
    }
    return result;
  } catch {
    return [];
  }
}

function saveKnownWorkspaces(items: readonly KnownWorkspaceItem[]): void {
  try {
    if (typeof localStorage === 'undefined') return;
    localStorage.setItem(KNOWN_WORKSPACES_KEY, JSON.stringify(items));
  } catch {
    // ignore storage errors
  }
}

function upsertKnownWorkspace(
  list: readonly KnownWorkspaceItem[],
  entry: KnownWorkspaceItem
): KnownWorkspaceItem[] {
  const key = normalizeWorkspacePathKey(entry.path);
  const idx = list.findIndex((item) => normalizeWorkspacePathKey(item.path) === key);
  if (idx >= 0) {
    const next = list.slice();
    next[idx] = entry;
    return next;
  }
  return [...list, entry];
}
const WORKSPACE_SESSION_PREFIX = 'sedge_workspace_session_v1:';
export const FOLDER_TAB_PREFIX = 'folder:';

export function toFolderTabPath(folderPath: string): string {
  return `${FOLDER_TAB_PREFIX}${folderPath}`;
}

export function isFolderTabPath(tabPath: string | null | undefined): boolean {
  return typeof tabPath === 'string' && tabPath.startsWith(FOLDER_TAB_PREFIX);
}

export function getFolderPathFromTabPath(tabPath: string): string {
  return tabPath.startsWith(FOLDER_TAB_PREFIX)
    ? tabPath.slice(FOLDER_TAB_PREFIX.length)
    : tabPath;
}

function folderExistsInTree(nodes: readonly WorkspaceNode[], target: string): boolean {
  if (target === '') return true;
  for (const n of nodes) {
    if (n.nodeType === 'folder') {
      if (n.relativePath === target) return true;
      if (n.children?.length && folderExistsInTree(n.children, target)) return true;
    }
  }
  return false;
}

const diskContentHashes = new Map<string, string>();
const saveQueues = new Map<string, Promise<boolean>>();
const lastDocSnapshotTimes = new Map<string, number>();
const lastDocSnapshotTexts = new Map<string, string>();
const DOC_AUTO_SNAPSHOT_INTERVAL_MS = 3 * 60 * 1000;

async function computeTextSha256(text: string): Promise<string | undefined> {
  if (typeof globalThis.crypto?.subtle?.digest !== 'function') return undefined;
  try {
    const encoded = new TextEncoder().encode(text);
    const digest = await globalThis.crypto.subtle.digest('SHA-256', encoded);
    return Array.from(new Uint8Array(digest))
      .map((b) => b.toString(16).padStart(2, '0'))
      .join('');
  } catch {
    return undefined;
  }
}

interface PersistedWorkspaceSession {
  tabs: Array<{ relativePath: string; isPinned?: boolean }>;
  activeTabPath: string | null;
  splitTabPath: string | null;
  splitAnchorPath?: string | null;
  splitRatio?: number;
}

function clampSplitRatio(ratio: number | undefined): number {
  if (typeof ratio !== 'number' || !Number.isFinite(ratio)) return 0.5;
  return Math.min(0.75, Math.max(0.25, ratio));
}

let isRestoringSession = false;

function getWorkspaceStorageKey(workspaceId?: string | null, rootPath?: string): string {
  const id = workspaceId?.trim();
  if (id) return id;
  return rootPath || 'default';
}

function readWorkspaceSession(storageKey: string): PersistedWorkspaceSession | null {
  if (typeof window === 'undefined') return null;
  try {
    const raw = window.localStorage.getItem(`${WORKSPACE_SESSION_PREFIX}${storageKey}`);
    if (!raw) return null;
    const parsed = JSON.parse(raw) as Partial<PersistedWorkspaceSession>;
    if (!parsed || !Array.isArray(parsed.tabs)) return null;
    return {
      tabs: parsed.tabs.filter(
        (t): t is { relativePath: string; isPinned?: boolean } =>
          Boolean(t && typeof t.relativePath === 'string')
      ),
      activeTabPath: typeof parsed.activeTabPath === 'string' ? parsed.activeTabPath : null,
      splitTabPath: typeof parsed.splitTabPath === 'string' ? parsed.splitTabPath : null,
      splitAnchorPath:
        typeof parsed.splitAnchorPath === 'string' ? parsed.splitAnchorPath : null,
      splitRatio: clampSplitRatio(parsed.splitRatio),
    };
  } catch {
    return null;
  }
}

function writeWorkspaceSession(
  storageKey: string,
  tabs: OpenTabItem[],
  activeTabPath: string | null,
  splitTabPath: string | null,
  splitRatio = 0.5,
  splitAnchorPath: string | null = null
): void {
  if (typeof window === 'undefined' || !storageKey || isRestoringSession) return;
  try {
    const payload: PersistedWorkspaceSession = {
      tabs: tabs.map((t) => ({
        relativePath: t.relativePath,
        ...(t.isPinned ? { isPinned: true } : {}),
      })),
      activeTabPath,
      splitTabPath,
      splitAnchorPath,
      splitRatio: clampSplitRatio(splitRatio),
    };
    window.localStorage.setItem(
      `${WORKSPACE_SESSION_PREFIX}${storageKey}`,
      JSON.stringify(payload)
    );
  } catch {
    // ignore storage errors
  }
}

function findFolderChildren(nodes: WorkspaceNode[], folder: string): WorkspaceNode[] | null {
  if (!folder) return nodes;
  for (const n of nodes) {
    if (n.nodeType === 'folder') {
      if (n.relativePath === folder) return n.children ?? [];
      const sub = findFolderChildren(n.children ?? [], folder);
      if (sub !== null) return sub;
    }
  }
  return null;
}

function migrateDocLocalMetadata(
  storageKey: string,
  mapPath: (p: string) => string | null
): void {
  if (typeof window === 'undefined') return;
  try {
    const lastKey = `sedge_last_open_doc_v1:${storageKey}`;
    const prevLast = window.localStorage.getItem(lastKey);
    if (prevLast) {
      const mappedLast = mapPath(prevLast);
      if (mappedLast === null) {
        window.localStorage.removeItem(lastKey);
      } else if (mappedLast !== prevLast) {
        window.localStorage.setItem(lastKey, mappedLast);
      }
    }
    const iconsKey = `sedge_doc_icons_v1:${storageKey || 'default'}`;
    const rawIcons = window.localStorage.getItem(iconsKey);
    if (rawIcons) {
      const parsed = JSON.parse(rawIcons) as Record<string, string>;
      if (parsed && typeof parsed === 'object') {
        const nextIcons: Record<string, string> = {};
        let changed = false;
        for (const [k, v] of Object.entries(parsed)) {
          const mapped = mapPath(k);
          if (mapped === null) {
            changed = true;
            continue;
          }
          if (mapped !== k) changed = true;
          nextIcons[mapped] = v;
        }
        if (changed) {
          window.localStorage.setItem(iconsKey, JSON.stringify(nextIcons));
          window.dispatchEvent(
            new CustomEvent('sedge:doc-icons-migrated', {
              detail: { workspaceKey: storageKey, icons: nextIcons },
            })
          );
        }
      }
    }
  } catch {
    // ignore storage errors
  }
}

function loadTrashAutoCleanupDays(): number {
  if (typeof localStorage === 'undefined') return 30;
  try {
    const raw = localStorage.getItem(TRASH_AUTO_CLEANUP_DAYS_KEY);
    if (raw === null || raw === '') return 30;
    const parsed = Number(raw);
    if (parsed === 0) return 0;
    return Number.isFinite(parsed) && parsed > 0 ? Math.min(3650, Math.floor(parsed)) : 30;
  } catch {
    return 30;
  }
}

const saveTimers = new Map<string, ReturnType<typeof setTimeout>>();
let expandedFoldersSaveTimer: ReturnType<typeof setTimeout> | null = null;
const embeddedDocFlushers = new Map<string, () => Promise<boolean>>();

function clearExpandedFoldersSaveTimer(): void {
  if (expandedFoldersSaveTimer !== null) {
    clearTimeout(expandedFoldersSaveTimer);
    expandedFoldersSaveTimer = null;
  }
}

export function registerEmbeddedDocFlusher(key: string, flusher: () => Promise<boolean>): void {
  embeddedDocFlushers.set(key, flusher);
}

export function unregisterEmbeddedDocFlusher(key: string): void {
  embeddedDocFlushers.delete(key);
}
const ASSET_CACHE_MAX_ENTRIES = 120;
const assetDataUrlCache = new Map<string, string>();
const assetInflightRequests = new Map<string, Promise<string | null>>();

function clearSaveTimer(relativePath: string): void {
  const timer = saveTimers.get(relativePath);
  if (timer) {
    clearTimeout(timer);
    saveTimers.delete(relativePath);
  }
}

function clearSaveTimersMatching(targetPath: string): void {
  const prefix = `${targetPath}/`;
  for (const [key, timer] of Array.from(saveTimers.entries())) {
    if (key === targetPath || key.startsWith(prefix)) {
      clearTimeout(timer);
      saveTimers.delete(key);
    }
  }
}

function clearAllSaveTimers(): void {
  for (const timer of saveTimers.values()) {
    clearTimeout(timer);
  }
  saveTimers.clear();
  clearExpandedFoldersSaveTimer();
}

function setAssetCacheEntry(key: string, value: string): void {
  if (assetDataUrlCache.has(key)) {
    assetDataUrlCache.delete(key);
  } else if (assetDataUrlCache.size >= ASSET_CACHE_MAX_ENTRIES) {
    const oldestKey = assetDataUrlCache.keys().next().value;
    if (oldestKey !== undefined) {
      assetDataUrlCache.delete(oldestKey);
    }
  }
  assetDataUrlCache.set(key, value);
}

function readSystemDark(): boolean {
  if (typeof window === 'undefined' || !window.matchMedia) return false;
  return window.matchMedia('(prefers-color-scheme: dark)').matches;
}

function resolveAppColorScheme(mode: AppThemeMode): 'light' | 'dark' {
  if (mode === 'system') return readSystemDark() ? 'dark' : 'light';
  return mode;
}

function loadSavedAppThemeMode(): AppThemeMode {
  try {
    const raw = localStorage.getItem(APP_THEME_KEY);
    if (raw === 'light' || raw === 'dark' || raw === 'system') return raw;
  } catch {
    // ignore
  }
  return 'system';
}

export function flattenWorkspaceDocSuggestions(nodes: WorkspaceNode[]): LinkSuggestionItem[] {
  const out: LinkSuggestionItem[] = [];
  const walk = (list: WorkspaceNode[]) => {
    for (const node of list) {
      if (node.nodeType === 'document' && node.contentKind) {
        out.push({
          relativePath: node.relativePath,
          title: node.name,
          contentKind: node.contentKind,
          folder: getParentFolder(node.relativePath),
          updatedAtMs: node.updatedAtMs,
        });
      }
      if (node.children) walk(node.children);
    }
  };
  walk(nodes);
  return out;
}

function buildTreeDerivedIndexes(nodes: readonly WorkspaceNode[]): {
  docSuggestions: LinkSuggestionItem[];
  nodeByPathMap: ReadonlyMap<string, WorkspaceNode>;
} {
  const docSuggestions: LinkSuggestionItem[] = [];
  const nodeByPathMap = new Map<string, WorkspaceNode>();
  const walk = (list: readonly WorkspaceNode[]) => {
    for (const node of list) {
      nodeByPathMap.set(node.relativePath, node);
      if (node.nodeType === 'document' && node.contentKind) {
        docSuggestions.push({
          relativePath: node.relativePath,
          title: node.name,
          contentKind: node.contentKind,
          folder: getParentFolder(node.relativePath),
          updatedAtMs: node.updatedAtMs,
        });
      }
      if (node.children?.length) walk(node.children);
    }
  };
  walk(nodes);
  return { docSuggestions, nodeByPathMap };
}

const EMPTY_DOC_SUGGESTIONS: LinkSuggestionItem[] = [];
const EMPTY_NODE_BY_PATH_MAP: ReadonlyMap<string, WorkspaceNode> = new Map();

export interface OutlineJumpRequest {
  readonly relativePath: string;
  readonly anchorId: string;
  readonly token: number;
}

export interface WorkspaceState {
  // 应用外壳状态
  readonly initialized: boolean;
  readonly appThemeMode: AppThemeMode;
  readonly resolvedAppColorScheme: 'light' | 'dark';
  readonly globalDefaultDocumentThemeId: string;
  readonly sidebarOpen: boolean;
  readonly inspectorOpen: boolean;
  readonly focusMode: boolean;

  // 当前工作空间状态
  readonly rootPath: string;
  readonly config: WorkspaceConfig | null;
  readonly knownWorkspaces: KnownWorkspaceItem[];
  readonly canRenameWorkspace: boolean;
  readonly renameWorkspaceBlockReason: string | null;
  readonly tree: WorkspaceNode[];
  /** 与 tree 同步更新的文档双链建议列表，供所有 StageViewer 共享复用 */
  readonly docSuggestions: LinkSuggestionItem[];
  /** 与 tree 同步更新的 O(1) 节点路径索引，供 StageViewer / 操作逻辑复用 */
  readonly nodeByPathMap: ReadonlyMap<string, WorkspaceNode>;
  readonly expandedFolders: Set<string>;
  readonly docMetaStore: DocumentMetadataStore;
  readonly customThemes: DocumentThemeDefinition[];
  readonly indexStatus: IndexStatus | null;
  readonly trashItems: TrashItem[];
  /** 回收站自动清理天数（0 表示关闭自动清理） */
  readonly trashAutoCleanupDays: number;
  readonly assets: AssetEntry[];
  readonly assetsLoading: boolean;

  // 多标签页与分屏状态
  readonly tabs: OpenTabItem[];
  readonly activeTabPath: string | null;
  readonly splitTabPath: string | null;
  readonly splitAnchorPath: string | null;
  readonly activePane: 'left' | 'right';
  readonly splitRatio: number;
  readonly documentContents: Record<string, string>;
  /** 每次外部磁盘重载或移动重写后递增，通知对应编辑器安全刷新 */
  readonly contentRevisions: Record<string, number>;
  readonly externalModifiedPaths: Record<string, boolean>;
  readonly externalDiskSnapshots: Record<string, string>;
  readonly activeBacklinks: BacklinkItem[];
  readonly savingState: 'idle' | 'saving' | 'saved' | 'error';
  readonly lastSaveError: { path: string; message: string } | null;
  readonly outlineJump: OutlineJumpRequest | null;

  // Actions
  initApp(): Promise<void>;
  openWorkspace(rootPath: string): Promise<void>;
  switchWorkspace(targetPath: string): Promise<void>;
  pickAndOpenWorkspace(): Promise<void>;
  removeKnownWorkspace(targetPath: string): { item: KnownWorkspaceItem; index: number } | null;
  restoreKnownWorkspace(item: KnownWorkspaceItem, index?: number): void;
  reorderKnownWorkspaces(
    sourcePath: string,
    targetPath: string,
    position: 'before' | 'after'
  ): void;
  refreshTreeAndStatus(): Promise<void>;

  setAppThemeMode(mode: AppThemeMode): void;
  syncSystemColorScheme(): void;
  setPreferredLinkFormat(format: 'relative-markdown' | 'wikilink'): Promise<void>;
  renameWorkspace(nextName: string): Promise<void>;
  toggleSidebar(): void;
  toggleInspector(): void;
  toggleFocusMode(): void;
  toggleFolder(folderPath: string): void;
  collapseAllFolders(): void;
  setDefaultTreeSort(policy: TreeSortPolicy): Promise<void>;
  setFolderTreeSortOverride(folderPath: string, policy: TreeSortPolicy | null): Promise<void>;
  setTreeSortConfig(nextSortConfig: WorkspaceTreeSortConfig): Promise<void>;
  reorderTreeNode(
    sourcePath: string,
    targetPath: string,
    position: 'before' | 'after',
    overrideTargetFolderPath?: string
  ): Promise<{
    movedAcrossFolders: boolean;
    autoSwitchedToManualScope: 'global' | 'folder' | null;
    previousSortConfig?: WorkspaceTreeSortConfig;
  }>;
  jumpToOutlineAnchor(relativePath: string, anchorId: string): void;

  openDocument(
    relativePath: string,
    options?: { inSplit?: boolean; preview?: boolean }
  ): Promise<void>;
  openFolder(
    folderPath: string,
    options?: { preview?: boolean }
  ): void;
  openOrCreateLinkedDocument(sourcePath: string, rawTarget: string): Promise<{ created: boolean; path: string }>;
  selectTab(relativePath: string): Promise<void>;
  closeTab(relativePath: string): void;
  closeOtherTabs(keepPath: string): void;
  togglePinTab(relativePath: string): void;
  promotePreviewTab(relativePath: string): void;
  reorderTabs(sourcePath: string, targetPath: string): void;
  closeSplitPane(): void;
  setActivePane(pane: 'left' | 'right'): void;
  setSplitRatio(ratio: number): void;
  swapSplitPanes(): void;

  updateDocumentDraft(relativePath: string, content: string): void;
  replaceDocumentContent(relativePath: string, content: string): Promise<boolean>;
  saveDocumentNow(relativePath: string): Promise<boolean>;
  flushAllDirtyDocuments(): Promise<boolean>;
  clearSaveError(): void;
  reloadExternalDocument(relativePath: string): Promise<void>;
  reloadAllOpenTabs(): Promise<void>;
  saveDirtyTabAsCopyAndReloadExternal(relativePath: string): Promise<string | null>;
  dismissExternalNotice(relativePath: string): void;

  createDocument(
    parentFolder: string,
    kind: ContentKind,
    customName?: string,
    initialContent?: string
  ): Promise<WorkspaceNode>;
  createFolder(parentFolder: string, folderName: string): Promise<WorkspaceNode>;
  renameNode(node: WorkspaceNode, nextDisplayName: string): Promise<void>;
  moveNode(sourcePath: string, targetFolderPath: string): Promise<void>;
  trashNode(node: WorkspaceNode): Promise<void>;
  refreshTrash(): Promise<void>;
  restoreTrashItem(trashId: string): Promise<void>;
  permanentlyDeleteTrashItem(trashId: string): Promise<void>;
  emptyTrash(): Promise<number>;
  setTrashAutoCleanupDays(days: number): Promise<number>;
  purgeExpiredTrashItems(): Promise<number>;

  // 附件管理
  refreshAssets(): Promise<void>;
  uploadAsset(file: { fileName: string; mimeType: string; bytesBase64: string }): Promise<string>;
  importAssetsFromDialog(): Promise<AssetEntry[]>;
  deleteAssets(assetPaths: string[]): Promise<number>;
  resolveAssetUrl(assetPath: string): Promise<string | null>;
  checkAssetExists(assetPath: string): Promise<boolean>;

  // 主题、单页设置与索引
  setDocumentThemeOverride(relativePath: string, themeId: string | 'inherit'): Promise<void>;
  updateDocumentMetadata(
    relativePath: string,
    patch: {
      locked?: boolean;
      pageWidth?: 'standard' | 'wide' | 'full' | null;
      titleStyle?: 'standard' | 'small' | 'hidden' | null;
    }
  ): Promise<void>;
  setWorkspaceDefaultDocumentTheme(themeId: string): Promise<void>;
  saveCustomDocumentTheme(theme: DocumentThemeDefinition): Promise<void>;
  deleteCustomDocumentTheme(themeId: string): Promise<void>;
  rebuildSearchIndex(): Promise<void>;
}

let unlistenExternal: (() => void) | null = null;
let unlistenIndexStatus: (() => void) | null = null;

export const useWorkspaceStore = create<WorkspaceState>((set, get) => {
  const initialMode = loadSavedAppThemeMode();

  const bindExternalChanges = async (targetRootPath: string) => {
    if (unlistenExternal) {
      unlistenExternal();
      unlistenExternal = null;
    }
    const adapter = getPlatformAdapter();
    let externalRefreshTimer: { current: ReturnType<typeof setTimeout> | null } = { current: null };
    const rawUnlisten = await adapter.subscribeExternalChanges(targetRootPath, (ev) => {
      const state = get();
      if (state.rootPath !== targetRootPath) return;
      if (externalRefreshTimer.current) {
        clearTimeout(externalRefreshTimer.current);
      }
      externalRefreshTimer.current = setTimeout(() => {
        externalRefreshTimer.current = null;
        if (get().rootPath === targetRootPath) {
          void get().refreshTreeAndStatus();
        }
      }, 300);

      if (ev.kind === 'modified' && ev.relativePath in state.documentContents) {
        const tab = state.tabs.find((t) => t.relativePath === ev.relativePath);
        if (tab?.isDirty) {
          void adapter
            .readDocumentText(targetRootPath, ev.relativePath)
            .then((diskLatest) => {
              if (get().rootPath !== targetRootPath) return;
              set((s) => ({
                externalModifiedPaths: { ...s.externalModifiedPaths, [ev.relativePath]: true },
                externalDiskSnapshots: { ...s.externalDiskSnapshots, [ev.relativePath]: diskLatest },
              }));
            })
            .catch(() => {
              if (get().rootPath !== targetRootPath) return;
              set((s) => ({
                externalModifiedPaths: { ...s.externalModifiedPaths, [ev.relativePath]: true },
              }));
            });
        } else {
          void state.reloadExternalDocument(ev.relativePath);
        }
      }
    });
    unlistenExternal = () => {
      if (externalRefreshTimer.current) {
        clearTimeout(externalRefreshTimer.current);
        externalRefreshTimer.current = null;
      }
      rawUnlisten();
    };
  };

  return {
    initialized: false,
    appThemeMode: initialMode,
    resolvedAppColorScheme: resolveAppColorScheme(initialMode),
    globalDefaultDocumentThemeId:
      (typeof localStorage !== 'undefined' && localStorage.getItem(GLOBAL_DOC_THEME_KEY)) ||
      GLOBAL_DEFAULT_DOCUMENT_THEME_ID,
    sidebarOpen: true,
    inspectorOpen: true,
    focusMode: false,

    rootPath: '',
    config: null,
    knownWorkspaces: loadKnownWorkspaces(),
    canRenameWorkspace: true,
    renameWorkspaceBlockReason: null,
    tree: [],
    docSuggestions: EMPTY_DOC_SUGGESTIONS,
    nodeByPathMap: EMPTY_NODE_BY_PATH_MAP,
    expandedFolders: new Set(['开始使用']),
    docMetaStore: { schemaVersion: 1, entries: {} },
    customThemes: [],
    indexStatus: null,
    trashItems: [],
    trashAutoCleanupDays: loadTrashAutoCleanupDays(),
    assets: [],
    assetsLoading: false,

    tabs: [],
    activeTabPath: null,
    splitTabPath: null,
    splitAnchorPath: null,
    activePane: 'left',
    splitRatio: 0.5,
    documentContents: {},
    contentRevisions: {},
    externalModifiedPaths: {},
    externalDiskSnapshots: {},
    activeBacklinks: [],
    savingState: 'idle',
    lastSaveError: null,
    outlineJump: null,

    initApp: async () => {
      const adapter = getPlatformAdapter();
      const savedPath =
        typeof localStorage !== 'undefined' ? localStorage.getItem(LAST_VAULT_KEY) : null;
      const targetPath = savedPath || (await adapter.getDefaultWorkspacePath());
      await get().openWorkspace(targetPath);
      set({ initialized: true });
    },

    openWorkspace: async (rootPath: string) => {
      const adapter = getPlatformAdapter();
      clearAllSaveTimers();
      if (unlistenExternal) {
        unlistenExternal();
        unlistenExternal = null;
      }
      if (unlistenIndexStatus) {
        unlistenIndexStatus();
        unlistenIndexStatus = null;
      }
      assetDataUrlCache.clear();
      assetInflightRequests.clear();
      diskContentHashes.clear();
      lastDocSnapshotTimes.clear();
      lastDocSnapshotTexts.clear();
      evictMarkdownStateCache();

      const info = await adapter.openOrInitWorkspace(rootPath);
      try {
        localStorage.setItem(LAST_VAULT_KEY, info.rootPath);
      } catch {
        // ignore
      }

      const [tree, docMetaStore, customThemes, renameCheck] = await Promise.all([
        adapter.listWorkspaceTree(info.rootPath),
        adapter.readDocumentMetadataStore(info.rootPath),
        adapter.listCustomDocumentThemes(info.rootPath),
        adapter.canRenameWorkspaceFolder
          ? adapter.canRenameWorkspaceFolder(info.rootPath).catch(() => ({
              canRename: true,
              reason: null,
            }))
          : Promise.resolve({ canRename: true, reason: null }),
      ]);

      // 清理旧版全局 localStorage 排序残留，确保未配置 treeSort 的工作区严格默认按「名称 A → Z 自然排序」
      try {
        window.localStorage.removeItem('sedge_tree_sort_mode_v1');
      } catch {
        // ignore
      }

      const nextKnownWorkspaces = upsertKnownWorkspace(get().knownWorkspaces, {
        path: info.rootPath,
        name: deriveWorkspaceDisplayName(info.rootPath, info.config.name),
        lastOpenedAt: Date.now(),
      });
      saveKnownWorkspaces(nextKnownWorkspaces);

      const { docSuggestions, nodeByPathMap } = buildTreeDerivedIndexes(tree);

      set({
        initialized: true,
        rootPath: info.rootPath,
        config: info.config,
        knownWorkspaces: nextKnownWorkspaces,
        canRenameWorkspace: renameCheck.canRename,
        renameWorkspaceBlockReason: renameCheck.reason ?? null,
        tree,
        docSuggestions,
        nodeByPathMap,
        expandedFolders: new Set(info.config.expandedFolders ?? []),
        docMetaStore,
        customThemes,
        assets: [],
        tabs: [],
        activeTabPath: null,
        splitTabPath: null,
        splitAnchorPath: null,
        documentContents: {},
        contentRevisions: {},
        externalModifiedPaths: {},
        externalDiskSnapshots: {},
        activeBacklinks: [],
        outlineJump: null,
      });

      // 非阻塞加载索引状态与回收站；附件列表延后到打开附件管理器时懒加载，不阻塞冷启动
      void Promise.allSettled([
        adapter.getIndexStatus(info.rootPath),
        adapter.listTrash(info.rootPath),
      ]).then(([idxRes, trashRes]) => {
        if (get().rootPath !== info.rootPath) return;
        set((s) => ({
          indexStatus: idxRes.status === 'fulfilled' ? idxRes.value : s.indexStatus,
          trashItems: trashRes.status === 'fulfilled' ? trashRes.value : s.trashItems,
        }));
        if (trashRes.status === 'fulfilled') {
          void get().purgeExpiredTrashItems();
        }
      });

      // 可选订阅后台索引完成事件（Rust 异步后台索引完成后实时同步状态）
      if (adapter.subscribeIndexStatus) {
        void adapter
          .subscribeIndexStatus(info.rootPath, (status) => {
            if (get().rootPath !== info.rootPath) return;
            set({ indexStatus: status });
          })
          .then((unlisten) => {
            if (get().rootPath !== info.rootPath) {
              unlisten();
            } else {
              unlistenIndexStatus = unlisten;
            }
          })
          .catch(() => undefined);
      }

      const findDocByPath = (target: string): WorkspaceNode | null => {
        const found = nodeByPathMap.get(target);
        return found && found.nodeType === 'document' ? found : null;
      };
      const findFirstDoc = (nodes: WorkspaceNode[]): WorkspaceNode | null => {
        for (const n of nodes) {
          if (n.nodeType === 'document') return n;
        }
        for (const n of nodes) {
          if (n.children) {
            const found = findFirstDoc(n.children);
            if (found) return found;
          }
        }
        return null;
      };

      const wsStorageKey = getWorkspaceStorageKey(info.config.workspaceId, info.rootPath);
      let startupOpenMode: 'last-doc' | 'folder' | 'new-doc' = 'last-doc';
      let lastOpenDocPath: string | null = null;
      try {
        const rawTypo = window.localStorage.getItem('sedge_ui_typography_v2');
        if (rawTypo) {
          const parsed = JSON.parse(rawTypo) as { startupOpenMode?: string };
          if (parsed.startupOpenMode === 'folder' || parsed.startupOpenMode === 'new-doc') {
            startupOpenMode = parsed.startupOpenMode;
          }
        }
        lastOpenDocPath =
          window.localStorage.getItem(`sedge_last_open_doc_v1:${wsStorageKey}`) ??
          (wsStorageKey !== info.rootPath
            ? window.localStorage.getItem(`sedge_last_open_doc_v1:${info.rootPath}`)
            : null);
      } catch {
        // ignore storage errors
      }

      if (startupOpenMode === 'folder') {
        set({ sidebarOpen: true });
      } else if (startupOpenMode === 'new-doc') {
        await get().createDocument('', 'document');
      } else {
        const savedSession =
          readWorkspaceSession(wsStorageKey) ??
          (wsStorageKey !== info.rootPath ? readWorkspaceSession(info.rootPath) : null);
        const validSessionTabs = savedSession
          ? savedSession.tabs.filter((t) =>
              isFolderTabPath(t.relativePath)
                ? folderExistsInTree(tree, getFolderPathFromTabPath(t.relativePath))
                : Boolean(findDocByPath(t.relativePath))
            )
          : [];

        if (savedSession && validSessionTabs.length > 0) {
          isRestoringSession = true;
          try {
            const restoredTabs: OpenTabItem[] = [];
            const seenTabPaths = new Set<string>();
            for (const item of validSessionTabs) {
              if (seenTabPaths.has(item.relativePath)) continue;
              seenTabPaths.add(item.relativePath);
              if (isFolderTabPath(item.relativePath)) {
                const folderPath = getFolderPathFromTabPath(item.relativePath);
                const title = folderPath
                  ? (folderPath.split('/').pop() ?? folderPath)
                  : (info.config.name ?? i18nT('shell:app.defaultWorkspaceName'));
                restoredTabs.push({
                  tabId: createStableTabId(),
                  relativePath: item.relativePath,
                  title,
                  isFolder: true,
                  isDirty: false,
                  isPinned: Boolean(item.isPinned),
                  isPreview: false,
                });
              } else {
                const fileName = item.relativePath.split('/').pop() ?? item.relativePath;
                restoredTabs.push({
                  tabId: createStableTabId(),
                  relativePath: item.relativePath,
                  title: stripContentExtension(fileName),
                  contentKind: inferContentKindFromPath(item.relativePath) ?? 'markdown',
                  isDirty: false,
                  isPinned: Boolean(item.isPinned),
                  isPreview: false,
                });
              }
            }

            const validActive =
              savedSession.activeTabPath &&
              restoredTabs.some((t) => t.relativePath === savedSession.activeTabPath)
                ? savedSession.activeTabPath
                : restoredTabs[0]!.relativePath;
            const validSplit =
              savedSession.splitTabPath &&
              restoredTabs.some((t) => t.relativePath === savedSession.splitTabPath)
                ? savedSession.splitTabPath
                : null;
            const candidateAnchor = savedSession.splitAnchorPath ?? validActive;
            const validAnchor =
              validSplit && restoredTabs.some((t) => t.relativePath === candidateAnchor)
                ? candidateAnchor
                : null;
            const resolvedSplitTab = validAnchor ? validSplit : null;

            // 仅立即读取当前可见窗格（最多 1–2 篇文档），其余历史标签按需懒水合
            const pathsToHydrate = new Set<string>();
            if (validActive && !isFolderTabPath(validActive)) {
              pathsToHydrate.add(validActive);
            }
            if (resolvedSplitTab && !isFolderTabPath(resolvedSplitTab)) {
              pathsToHydrate.add(resolvedSplitTab);
            }

            const hydratedContents: Record<string, string> = {};
            await Promise.all(
              Array.from(pathsToHydrate).map(async (relPath) => {
                try {
                  const text = await adapter.readDocumentText(info.rootPath, relPath);
                  hydratedContents[relPath] = text;
                  const hash = await computeTextSha256(text);
                  if (hash) diskContentHashes.set(relPath, hash);
                } catch {
                  // 单篇可见标签读取失败时不阻塞工作空间启动
                }
              })
            );

            set({
              tabs: restoredTabs,
              documentContents: hydratedContents,
              activeTabPath: validActive,
              splitTabPath: resolvedSplitTab,
              splitAnchorPath: validAnchor,
              activePane: 'left',
              splitRatio: clampSplitRatio(savedSession.splitRatio),
            });

            if (validActive && !isFolderTabPath(validActive)) {
              void adapter
                .getBacklinks(info.rootPath, validActive)
                .then((backlinks) => {
                  if (get().rootPath === info.rootPath && get().activeTabPath === validActive) {
                    set({ activeBacklinks: backlinks });
                  }
                })
                .catch(() => undefined);
            }
          } finally {
            isRestoringSession = false;
          }
          const finalState = get();
          writeWorkspaceSession(
            wsStorageKey,
            finalState.tabs,
            finalState.activeTabPath,
            finalState.splitTabPath,
            finalState.splitRatio,
            finalState.splitAnchorPath
          );
        } else {
          const rememberedDoc = lastOpenDocPath ? findDocByPath(lastOpenDocPath) : null;
          const targetDoc = rememberedDoc ?? findFirstDoc(tree);
          if (targetDoc) {
            await get().openDocument(targetDoc.relativePath);
          }
        }
      }

      await bindExternalChanges(info.rootPath);
    },

    switchWorkspace: async (targetPath) => {
      const { rootPath } = get();
      if (
        rootPath &&
        normalizeWorkspacePathKey(rootPath) === normalizeWorkspacePathKey(targetPath)
      ) {
        return;
      }
      const flushed = await get().flushAllDirtyDocuments();
      if (!flushed) {
        toast.error(i18nT('shell:store.unsavedBeforeSwitch'));
        return;
      }
      await get().openWorkspace(targetPath);
    },

    pickAndOpenWorkspace: async () => {
      const { rootPath } = get();
      const adapter = getPlatformAdapter();
      const picked = await adapter.pickDirectoryDialog(
        i18nT('shell:nativeDialog.pickOrCreateWorkspaceTitle'),
        rootPath || undefined
      );
      if (picked) {
        const flushed = await get().flushAllDirtyDocuments();
        if (!flushed) {
          toast.error(i18nT('shell:store.unsavedBeforeSwitch'));
          return;
        }
        await get().openWorkspace(picked);
      }
    },

    removeKnownWorkspace: (targetPath) => {
      const { knownWorkspaces, rootPath } = get();
      const targetKey = normalizeWorkspacePathKey(targetPath);
      if (rootPath && normalizeWorkspacePathKey(rootPath) === targetKey) {
        return null;
      }
      const index = knownWorkspaces.findIndex(
        (item) => normalizeWorkspacePathKey(item.path) === targetKey
      );
      if (index < 0) return null;
      const removed = knownWorkspaces[index]!;
      const next = knownWorkspaces.filter((_, i) => i !== index);
      saveKnownWorkspaces(next);
      set({ knownWorkspaces: next });
      return { item: removed, index };
    },

    restoreKnownWorkspace: (item, index) => {
      const { knownWorkspaces } = get();
      const key = normalizeWorkspacePathKey(item.path);
      if (knownWorkspaces.some((w) => normalizeWorkspacePathKey(w.path) === key)) {
        return;
      }
      const next = knownWorkspaces.slice();
      const insertAt =
        typeof index === 'number' && index >= 0 && index <= next.length ? index : next.length;
      next.splice(insertAt, 0, item);
      saveKnownWorkspaces(next);
      set({ knownWorkspaces: next });
    },

    reorderKnownWorkspaces: (sourcePath, targetPath, position) => {
      const { knownWorkspaces } = get();
      const sourceKey = normalizeWorkspacePathKey(sourcePath);
      const targetKey = normalizeWorkspacePathKey(targetPath);
      if (sourceKey === targetKey) return;
      const sourceIdx = knownWorkspaces.findIndex(
        (item) => normalizeWorkspacePathKey(item.path) === sourceKey
      );
      const targetIdx = knownWorkspaces.findIndex(
        (item) => normalizeWorkspacePathKey(item.path) === targetKey
      );
      if (sourceIdx < 0 || targetIdx < 0) return;

      const next = knownWorkspaces.slice();
      const [moved] = next.splice(sourceIdx, 1);
      if (!moved) return;
      const newTargetIdx = next.findIndex(
        (item) => normalizeWorkspacePathKey(item.path) === targetKey
      );
      if (newTargetIdx < 0) return;
      const insertIdx = position === 'before' ? newTargetIdx : newTargetIdx + 1;
      next.splice(insertIdx, 0, moved);
      saveKnownWorkspaces(next);
      set({ knownWorkspaces: next });
    },

    refreshTreeAndStatus: async () => {
      const { rootPath } = get();
      if (!rootPath) return;
      const adapter = getPlatformAdapter();
      const [tree, indexStatus, trashItems] = await Promise.all([
        adapter.listWorkspaceTree(rootPath),
        adapter.getIndexStatus(rootPath),
        adapter.listTrash(rootPath),
      ]);
      const { docSuggestions, nodeByPathMap } = buildTreeDerivedIndexes(tree);
      set((s) => {
        const missingFolders = s.tabs.some(
          (t) => t.isFolder && !folderExistsInTree(tree, getFolderPathFromTabPath(t.relativePath))
        );
        if (!missingFolders) {
          return { tree, docSuggestions, nodeByPathMap, indexStatus, trashItems };
        }
        const nextTabs = s.tabs.filter(
          (t) => !t.isFolder || folderExistsInTree(tree, getFolderPathFromTabPath(t.relativePath))
        );
        const nextActive =
          s.activeTabPath && nextTabs.some((t) => t.relativePath === s.activeTabPath)
            ? s.activeTabPath
            : nextTabs[0]?.relativePath ?? null;
        return {
          tree,
          docSuggestions,
          nodeByPathMap,
          indexStatus,
          trashItems,
          tabs: nextTabs,
          activeTabPath: nextActive,
        };
      });
    },

    setAppThemeMode: (mode) => {
      try {
        localStorage.setItem(APP_THEME_KEY, mode);
      } catch {
        // ignore
      }
      set({
        appThemeMode: mode,
        resolvedAppColorScheme: resolveAppColorScheme(mode),
      });
    },

    syncSystemColorScheme: () => {
      const { appThemeMode } = get();
      if (appThemeMode === 'system') {
        set({ resolvedAppColorScheme: resolveAppColorScheme('system') });
      }
    },

    setPreferredLinkFormat: async (format) => {
      const { rootPath, config } = get();
      if (!rootPath || !config) return;
      const nextCfg: WorkspaceConfig = {
        ...config,
        preferredLinkFormat: format,
        updatedAt: new Date().toISOString(),
      };
      set({ config: nextCfg });
      await getPlatformAdapter().saveWorkspaceConfig(rootPath, nextCfg);
    },

    renameWorkspace: async (nextName) => {
      const trimmed = nextName.trim();
      const { rootPath, config } = get();
      if (!rootPath || !config || !trimmed) return;

      // 1. 改名前完整清理：刷盘脏文档、等待挂起的保存队列结束、暂停旧路径外部监听
      clearAllSaveTimers();
      await get().flushAllDirtyDocuments();
      if (saveQueues.size > 0) {
        await Promise.allSettled(Array.from(saveQueues.values()));
      }
      if (unlistenExternal) {
        unlistenExternal();
        unlistenExternal = null;
      }

      const adapter = getPlatformAdapter();
      let nextRootPath = rootPath;
      try {
        if (adapter.renameWorkspaceFolder) {
          nextRootPath = await adapter.renameWorkspaceFolder(rootPath, trimmed);
        }
      } catch (err) {
        // 改名失败时恢复旧路径外部监听并原样抛出，保留原名与用户输入
        await bindExternalChanges(rootPath);
        throw err;
      }

      // 2. 根目录显示名直接等于磁盘目录名（桌面端无需额外回写 workspace.json）
      const nextCfg: WorkspaceConfig = {
        ...config,
        name: trimmed,
        updatedAt: new Date().toISOString(),
      };
      if (!adapter.renameWorkspaceFolder) {
        await adapter.saveWorkspaceConfig(nextRootPath, nextCfg);
      }

      if (nextRootPath !== rootPath) {
        try {
          localStorage.setItem(LAST_VAULT_KEY, nextRootPath);
        } catch {
          // ignore
        }
      }

      const renameCheck = adapter.canRenameWorkspaceFolder
        ? await adapter.canRenameWorkspaceFolder(nextRootPath).catch(() => ({
            canRename: true,
            reason: null,
          }))
        : { canRename: true, reason: null };

      const oldKey = normalizeWorkspacePathKey(rootPath);
      const nextKnownWorkspaces = (() => {
        const list = get().knownWorkspaces;
        const idx = list.findIndex((item) => normalizeWorkspacePathKey(item.path) === oldKey);
        const updatedEntry: KnownWorkspaceItem = {
          path: nextRootPath,
          name: trimmed,
          lastOpenedAt: Date.now(),
        };
        if (idx >= 0) {
          const next = list.slice();
          next[idx] = updatedEntry;
          return next;
        }
        return upsertKnownWorkspace(list, updatedEntry);
      })();
      saveKnownWorkspaces(nextKnownWorkspaces);

      set((s) => ({
        rootPath: nextRootPath,
        config: nextCfg,
        knownWorkspaces: nextKnownWorkspaces,
        canRenameWorkspace: renameCheck.canRename,
        renameWorkspaceBlockReason: renameCheck.reason ?? null,
        tabs: s.tabs.map((t) =>
          t.isFolder && t.relativePath === toFolderTabPath('')
            ? { ...t, title: trimmed }
            : t
        ),
      }));

      // 3. 将前端外部文件监听无缝迁到新路径
      await bindExternalChanges(nextRootPath);
    },

    toggleSidebar: () =>
      set((s) => {
        const nextSidebarOpen = !s.sidebarOpen;
        return {
          sidebarOpen: nextSidebarOpen,
          ...(nextSidebarOpen ? { focusMode: false } : {}),
        };
      }),
    toggleInspector: () => set((s) => ({ inspectorOpen: !s.inspectorOpen })),
    toggleFocusMode: () =>
      set((s) => ({
        focusMode: !s.focusMode,
        sidebarOpen: s.focusMode ? true : false,
        inspectorOpen: s.focusMode ? true : false,
      })),

    toggleFolder: (folderPath) => {
      const { rootPath, config, expandedFolders } = get();
      const next = new Set(expandedFolders);
      if (next.has(folderPath)) next.delete(folderPath);
      else next.add(folderPath);

      if (rootPath && config) {
        const nextCfg: WorkspaceConfig = {
          ...config,
          expandedFolders: Array.from(next),
          updatedAt: new Date().toISOString(),
        };
        set({ expandedFolders: next, config: nextCfg });
        clearExpandedFoldersSaveTimer();
        expandedFoldersSaveTimer = setTimeout(() => {
          expandedFoldersSaveTimer = null;
          const latest = get();
          if (latest.rootPath !== rootPath || !latest.config) return;
          void getPlatformAdapter().saveWorkspaceConfig(rootPath, latest.config);
        }, 500);
      } else {
        set({ expandedFolders: next });
      }
    },

    collapseAllFolders: () => {
      const next = new Set<string>();
      const { rootPath, config } = get();
      if (rootPath && config) {
        const nextCfg: WorkspaceConfig = {
          ...config,
          expandedFolders: [],
          updatedAt: new Date().toISOString(),
        };
        set({ expandedFolders: next, config: nextCfg });
        clearExpandedFoldersSaveTimer();
        expandedFoldersSaveTimer = setTimeout(() => {
          expandedFoldersSaveTimer = null;
          const latest = get();
          if (latest.rootPath !== rootPath || !latest.config) return;
          void getPlatformAdapter().saveWorkspaceConfig(rootPath, latest.config);
        }, 500);
      } else {
        set({ expandedFolders: next });
      }
    },

    setDefaultTreeSort: async (policy) => {
      const { rootPath, config } = get();
      if (!rootPath || !config) return;
      const nextSort = setDefaultTreeSortPolicy(config.treeSort, policy);
      const nextCfg: WorkspaceConfig = {
        ...config,
        treeSort: nextSort,
        updatedAt: new Date().toISOString(),
      };
      set({ config: nextCfg });
      await getPlatformAdapter().saveWorkspaceConfig(rootPath, nextCfg);
    },

    setFolderTreeSortOverride: async (folderPath, policy) => {
      const { rootPath, config } = get();
      if (!rootPath || !config) return;
      const nextSort = setFolderTreeSortOverride(config.treeSort, folderPath, policy);
      const nextCfg: WorkspaceConfig = {
        ...config,
        treeSort: nextSort,
        updatedAt: new Date().toISOString(),
      };
      set({ config: nextCfg });
      await getPlatformAdapter().saveWorkspaceConfig(rootPath, nextCfg);
    },

    setTreeSortConfig: async (nextSortConfig) => {
      const { rootPath, config } = get();
      if (!rootPath || !config) return;
      const nextCfg: WorkspaceConfig = {
        ...config,
        treeSort: normalizeTreeSortConfig(nextSortConfig),
        updatedAt: new Date().toISOString(),
      };
      set({ config: nextCfg });
      await getPlatformAdapter().saveWorkspaceConfig(rootPath, nextCfg);
    },

    reorderTreeNode: async (sourcePath, targetPath, position, overrideTargetFolderPath) => {
      const { rootPath, config, tree } = get();
      if (!rootPath || !config) {
        return { movedAcrossFolders: false, autoSwitchedToManualScope: null };
      }
      const sourceParent = getParentFolder(sourcePath);
      const sourceFileName = sourcePath.split('/').pop() ?? sourcePath;
      const targetFolder =
        overrideTargetFolderPath !== undefined
          ? overrideTargetFolderPath
          : getParentFolder(targetPath);
      const targetFileName = targetPath.split('/').pop() ?? targetPath;

      const previousSortConfig = normalizeTreeSortConfig(config.treeSort);

      // 情形 1：同级手动重排
      if (sourceParent === targetFolder) {
        if (sourcePath === targetPath) {
          return { movedAcrossFolders: false, autoSwitchedToManualScope: null };
        }
        const siblings = findFolderChildren(tree, targetFolder) ?? [];
        const visibleEntries = sortPairedWorkspaceEntries(
          mergePairedDocumentEntries(siblings),
          targetFolder,
          previousSortConfig
        );
        const visibleFileNames = visibleEntries.map((e) => e.node.fileName);
        const { nextConfig, autoSwitchedToManualScope } = reorderSiblingInSortConfig(
          previousSortConfig,
          targetFolder,
          visibleFileNames,
          sourceFileName,
          targetFileName,
          position
        );
        const nextCfg: WorkspaceConfig = {
          ...config,
          treeSort: nextConfig,
          updatedAt: new Date().toISOString(),
        };
        set({ config: nextCfg });
        await getPlatformAdapter().saveWorkspaceConfig(rootPath, nextCfg);
        return {
          movedAcrossFolders: false,
          autoSwitchedToManualScope,
          previousSortConfig,
        };
      }

      // 情形 2：跨目录拖拽到目标节点的上方/下方（或展开文件夹/母文档的子级首位）
      if (targetFolder === sourcePath || targetFolder.startsWith(`${sourcePath}/`)) {
        return { movedAcrossFolders: false, autoSwitchedToManualScope: null };
      }

      const targetSiblingsBefore = findFolderChildren(tree, targetFolder) ?? [];
      const targetVisibleBefore = sortPairedWorkspaceEntries(
        mergePairedDocumentEntries(targetSiblingsBefore),
        targetFolder,
        previousSortConfig
      ).map((e) => e.node.fileName);

      await get().moveNode(sourcePath, targetFolder);

      const latestConfig = get().config;
      if (!latestConfig) {
        return { movedAcrossFolders: true, autoSwitchedToManualScope: null };
      }

      const anchorFileName =
        overrideTargetFolderPath !== undefined
          ? targetVisibleBefore[0]
          : targetFileName;
      const insertPos: 'before' | 'after' =
        overrideTargetFolderPath !== undefined ? 'before' : position;

      const { nextConfig, autoSwitchedToManualScope } = insertFileNameIntoManualOrder(
        latestConfig.treeSort,
        targetFolder,
        targetVisibleBefore,
        sourceFileName,
        anchorFileName,
        insertPos
      );
      const nextCfg: WorkspaceConfig = {
        ...latestConfig,
        treeSort: nextConfig,
        updatedAt: new Date().toISOString(),
      };
      set({ config: nextCfg });
      await getPlatformAdapter().saveWorkspaceConfig(rootPath, nextCfg);
      return {
        movedAcrossFolders: true,
        autoSwitchedToManualScope,
        previousSortConfig,
      };
    },

    jumpToOutlineAnchor: (relativePath, anchorId) => {
      set({
        outlineJump: {
          relativePath,
          anchorId,
          token: Date.now(),
        },
      });
    },

    openDocument: async (relativePath, options) => {
      const {
        rootPath,
        tabs,
        documentContents,
        activeTabPath,
        splitTabPath,
        splitAnchorPath,
        activePane,
      } = get();
      if (!rootPath) return;

      const isViewingSplit = Boolean(
        splitTabPath && splitAnchorPath && activeTabPath === splitAnchorPath
      );
      const openInSplit =
        options?.inSplit === true ||
        (options?.inSplit === undefined && isViewingSplit && activePane === 'right');
      const wantPreview = Boolean(options?.preview && !openInSplit);
      const existingTab = tabs.find((t) => t.relativePath === relativePath);

      // 规则 4：目标笔记已在某个标签中打开时，直接切换过去，不重复创建；非预览打开（如双击/Ctrl+点击）则同时将其固定
      if (existingTab && !openInSplit) {
        if (activeTabPath && activeTabPath !== relativePath) {
          const prevTab = tabs.find((t) => t.relativePath === activeTabPath);
          if (prevTab?.isDirty) {
            void get().saveDocumentNow(activeTabPath);
          }
        }
        const needsHydrate = !(relativePath in documentContents);
        let hydratedContent: string | undefined;
        if (needsHydrate) {
          hydratedContent = await getPlatformAdapter().readDocumentText(rootPath, relativePath);
          const hash = await computeTextSha256(hydratedContent);
          if (hash) diskContentHashes.set(relativePath, hash);
        }
        set((s) => ({
          activeTabPath: relativePath,
          ...(hydratedContent !== undefined && !(relativePath in s.documentContents)
            ? { documentContents: { ...s.documentContents, [relativePath]: hydratedContent } }
            : {}),
          tabs:
            !wantPreview && existingTab.isPreview
              ? s.tabs.map((t) =>
                  t.relativePath === relativePath ? { ...t, isPreview: false } : t
                )
              : s.tabs,
        }));
        try {
          const wsKey = getWorkspaceStorageKey(get().config?.workspaceId, rootPath);
          window.localStorage.setItem(`sedge_last_open_doc_v1:${wsKey}`, relativePath);
        } catch {
          // ignore storage errors
        }
        void getPlatformAdapter()
          .getBacklinks(rootPath, relativePath)
          .then((backlinks) => {
            if (get().activeTabPath === relativePath) {
              set({ activeBacklinks: backlinks });
            }
          })
          .catch(() => {});
        return;
      }

      // 切换前后台异步保存原活跃 Dirty 标签，不阻塞新文档打开响应
      if (activeTabPath && activeTabPath !== relativePath) {
        const prevTab = tabs.find((t) => t.relativePath === activeTabPath);
        if (prevTab?.isDirty) {
          void get().saveDocumentNow(activeTabPath);
        }
      }

      const adapter = getPlatformAdapter();
      let content = documentContents[relativePath];
      if (content === undefined) {
        content = await adapter.readDocumentText(rootPath, relativePath);
        const hash = await computeTextSha256(content);
        if (hash) diskContentHashes.set(relativePath, hash);
      }

      const fileName = relativePath.split('/').pop() ?? relativePath;
      const title = stripContentExtension(fileName);
      const contentKind = inferContentKindFromPath(relativePath) ?? 'markdown';

      set((s) => {
        const curExisting = s.tabs.find((t) => t.relativePath === relativePath);
        let nextTabs = s.tabs;
        let replacedPreviewPath: string | null = null;

        if (curExisting) {
          if (!wantPreview && curExisting.isPreview) {
            nextTabs = s.tabs.map((t) =>
              t.relativePath === relativePath ? { ...t, isPreview: false } : t
            );
          }
        } else if (wantPreview) {
          // 规则 1：全局最多 1 个预览标签，已存在则原位替换内容
          const previewIdx = s.tabs.findIndex((t) => t.isPreview && !t.isPinned);
          const newTab: OpenTabItem = {
            tabId: createStableTabId(),
            relativePath,
            title,
            contentKind,
            isDirty: false,
            isPreview: true,
          };
          if (previewIdx >= 0) {
            replacedPreviewPath = s.tabs[previewIdx]!.relativePath;
            nextTabs = s.tabs.map((t, i) => (i === previewIdx ? newTab : t));
          } else {
            nextTabs = [...s.tabs, newTab];
          }
        } else {
          // 规则 3 / 5：直接打开为固定标签
          nextTabs = [
            ...s.tabs,
            {
              tabId: createStableTabId(),
              relativePath,
              title,
              contentKind,
              isDirty: false,
              isPreview: false,
            },
          ];
        }

        const nextContents = { ...s.documentContents, [relativePath]: content! };
        const nextExt = { ...s.externalModifiedPaths };
        const nextSnaps = { ...s.externalDiskSnapshots };
        if (
          replacedPreviewPath &&
          replacedPreviewPath !== relativePath &&
          replacedPreviewPath !== s.splitTabPath &&
          !saveTimers.has(replacedPreviewPath)
        ) {
          delete nextContents[replacedPreviewPath];
          delete nextExt[replacedPreviewPath];
          delete nextSnaps[replacedPreviewPath];
        }

        return {
          tabs: nextTabs,
          documentContents: nextContents,
          externalModifiedPaths: nextExt,
          externalDiskSnapshots: nextSnaps,
          activeTabPath: openInSplit ? s.activeTabPath ?? relativePath : relativePath,
          splitTabPath: openInSplit ? relativePath : s.splitTabPath,
          splitAnchorPath: openInSplit ? s.activeTabPath ?? relativePath : s.splitAnchorPath,
          activePane: openInSplit ? 'right' : s.activePane,
        };
      });
      try {
        const wsKey = getWorkspaceStorageKey(get().config?.workspaceId, rootPath);
        window.localStorage.setItem(`sedge_last_open_doc_v1:${wsKey}`, relativePath);
      } catch {
        // ignore storage errors
      }

      const backlinks = await adapter.getBacklinks(rootPath, relativePath);
      if (get().activeTabPath === relativePath) {
        set({ activeBacklinks: backlinks });
      }
    },

    openFolder: (folderPath, options) => {
      const { rootPath, tabs, activeTabPath, config } = get();
      if (!rootPath) return;

      const tabPath = toFolderTabPath(folderPath);
      const wantPreview = Boolean(options?.preview);
      const existingTab = tabs.find((t) => t.relativePath === tabPath);
      const title = folderPath
        ? (folderPath.split('/').pop() ?? folderPath)
        : (config?.name ?? i18nT('shell:app.defaultWorkspaceName'));

      // 切换前后台异步保存原活跃 Dirty 文档标签
      if (activeTabPath && activeTabPath !== tabPath && !isFolderTabPath(activeTabPath)) {
        const prevTab = tabs.find((t) => t.relativePath === activeTabPath);
        if (prevTab?.isDirty) {
          void get().saveDocumentNow(activeTabPath);
        }
      }

      if (existingTab) {
        set((s) => ({
          activeTabPath: tabPath,
          activeBacklinks: [],
          tabs:
            !wantPreview && existingTab.isPreview
              ? s.tabs.map((t) =>
                  t.relativePath === tabPath ? { ...t, isPreview: false, title } : t
                )
              : s.tabs.map((t) =>
                  t.relativePath === tabPath && t.title !== title ? { ...t, title } : t
                ),
        }));
        return;
      }

      set((s) => {
        const curExisting = s.tabs.find((t) => t.relativePath === tabPath);
        let nextTabs = s.tabs;
        let replacedPreviewPath: string | null = null;

        if (curExisting) {
          if (!wantPreview && curExisting.isPreview) {
            nextTabs = s.tabs.map((t) =>
              t.relativePath === tabPath ? { ...t, isPreview: false, title } : t
            );
          }
        } else if (wantPreview) {
          const previewIdx = s.tabs.findIndex((t) => t.isPreview && !t.isPinned);
          const newTab: OpenTabItem = {
            tabId: createStableTabId(),
            relativePath: tabPath,
            title,
            isFolder: true,
            isDirty: false,
            isPreview: true,
          };
          if (previewIdx >= 0) {
            replacedPreviewPath = s.tabs[previewIdx]!.relativePath;
            nextTabs = s.tabs.map((t, i) => (i === previewIdx ? newTab : t));
          } else {
            nextTabs = [...s.tabs, newTab];
          }
        } else {
          nextTabs = [
            ...s.tabs,
            {
              tabId: createStableTabId(),
              relativePath: tabPath,
              title,
              isFolder: true,
              isDirty: false,
              isPreview: false,
            },
          ];
        }

        const nextContents = { ...s.documentContents };
        const nextExt = { ...s.externalModifiedPaths };
        const nextSnaps = { ...s.externalDiskSnapshots };
        if (
          replacedPreviewPath &&
          !isFolderTabPath(replacedPreviewPath) &&
          replacedPreviewPath !== s.splitTabPath &&
          !saveTimers.has(replacedPreviewPath)
        ) {
          delete nextContents[replacedPreviewPath];
          delete nextExt[replacedPreviewPath];
          delete nextSnaps[replacedPreviewPath];
        }

        return {
          tabs: nextTabs,
          activeTabPath: tabPath,
          activeBacklinks: [],
          documentContents: nextContents,
          externalModifiedPaths: nextExt,
          externalDiskSnapshots: nextSnaps,
        };
      });
    },

    openOrCreateLinkedDocument: async (sourcePath, rawTarget) => {
      const allDocs = get().docSuggestions.map((d) => d.relativePath);
      const matched = resolveDocLinkTarget(sourcePath, rawTarget, allDocs);
      if (matched) {
        await get().openDocument(matched);
        return { created: false, path: matched };
      }

      // 悬空链接：按路径与名称自动创建新 Markdown 笔记并闭合引用关系
      const cleaned = rawTarget.trim().replace(/\\/g, '/').replace(/^\.\//, '');
      const segments = cleaned.split('/').filter((s) => s && s !== '.' && s !== '..');
      const rawName = segments.pop() ?? i18nT('common:untitled.markdown');
      const parentFolder = segments.join('/');
      const createdNode = await get().createDocument(
        parentFolder,
        'markdown',
        stripContentExtension(rawName)
      );
      return { created: true, path: createdNode.relativePath };
    },

    selectTab: async (relativePath) => {
      const prevActive = get().activeTabPath;
      const isFolder = isFolderTabPath(relativePath);
      // 立即切换激活态消除等待延迟，旧 Dirty 标签在后台异步落盘
      set({
        activeTabPath: relativePath,
        ...(isFolder ? { activeBacklinks: [] } : {}),
      });
      if (prevActive && prevActive !== relativePath && !isFolderTabPath(prevActive)) {
        const prevTab = get().tabs.find((t) => t.relativePath === prevActive);
        if (prevTab?.isDirty) {
          void get().saveDocumentNow(prevActive);
        }
      }
      if (isFolder) return;
      const { rootPath, config } = get();
      if (!rootPath) return;

      const adapter = getPlatformAdapter();
      // 懒水合：若会话恢复的后台标签尚未读盘，在首次切入时按需读取
      if (!(relativePath in get().documentContents)) {
        try {
          const text = await adapter.readDocumentText(rootPath, relativePath);
          const hash = await computeTextSha256(text);
          if (hash) diskContentHashes.set(relativePath, hash);
          if (get().rootPath === rootPath && !(relativePath in get().documentContents)) {
            set((s) => ({
              documentContents: { ...s.documentContents, [relativePath]: text },
            }));
          }
        } catch (err) {
          toast.error(i18nT('shell:store.readDocFailed', { error: String(err) }));
        }
      }

      try {
        const wsKey = getWorkspaceStorageKey(config?.workspaceId, rootPath);
        window.localStorage.setItem(`sedge_last_open_doc_v1:${wsKey}`, relativePath);
      } catch {
        // ignore storage errors
      }
      const backlinks = await adapter.getBacklinks(rootPath, relativePath);
      if (get().activeTabPath === relativePath) {
        set({ activeBacklinks: backlinks });
      }
    },

    closeTab: (relativePath) => {
      const { tabs, activeTabPath, splitTabPath, rootPath } = get();
      const targetTab = tabs.find((t) => t.relativePath === relativePath);
      const idx = tabs.findIndex((t) => t.relativePath === relativePath);
      if (idx === -1) return;

      const performClose = () => {
        const cur = get();
        const curIdx = cur.tabs.findIndex((t) => t.relativePath === relativePath);
        if (curIdx === -1) return;
        const nextTabs = cur.tabs.filter((t) => t.relativePath !== relativePath);
        const closesSplit =
          cur.splitTabPath === relativePath || cur.splitAnchorPath === relativePath;
        const nextSplit = closesSplit ? null : cur.splitTabPath;
        const nextAnchor = closesSplit ? null : cur.splitAnchorPath;
        let nextActive = cur.activeTabPath;
        if (cur.activeTabPath === relativePath) {
          nextActive = nextTabs[Math.max(0, curIdx - 1)]?.relativePath ?? nextTabs[0]?.relativePath ?? null;
        }
        set((s) => {
          const nextExt = { ...s.externalModifiedPaths };
          const nextSnaps = { ...s.externalDiskSnapshots };
          const nextContents = { ...s.documentContents };
          delete nextExt[relativePath];
          delete nextSnaps[relativePath];
          delete nextContents[relativePath];
          diskContentHashes.delete(relativePath);
          lastDocSnapshotTimes.delete(relativePath);
          lastDocSnapshotTexts.delete(relativePath);
          evictMarkdownStateCache(relativePath);
          return {
            tabs: nextTabs,
            activeTabPath: nextActive,
            splitTabPath: nextSplit,
            splitAnchorPath: nextAnchor,
            activePane: closesSplit ? 'left' : s.activePane,
            documentContents: nextContents,
            externalModifiedPaths: nextExt,
            externalDiskSnapshots: nextSnaps,
            ...(nextActive === null ? { activeBacklinks: [] } : {}),
          };
        });

        if (activeTabPath === relativePath && nextActive && rootPath) {
          if (isFolderTabPath(nextActive)) {
            set({ activeBacklinks: [] });
          } else {
            void getPlatformAdapter()
              .getBacklinks(rootPath, nextActive)
              .then((backlinks) => {
                if (get().activeTabPath === nextActive && get().rootPath === rootPath) {
                  set({ activeBacklinks: backlinks });
                }
              })
              .catch(() => {});
          }
        }
      };

      if (targetTab?.isDirty) {
        void get()
          .saveDocumentNow(relativePath)
          .then((ok) => {
            if (ok) {
              performClose();
            } else {
              toast.error(i18nT('shell:store.closeTabSaveFailed', { title: targetTab.title }));
            }
          });
        return;
      }

      performClose();
    },

    closeOtherTabs: (keepPath) => {
      const { tabs, rootPath } = get();
      const candidates = tabs.filter((t) => t.relativePath !== keepPath && !t.isPinned);

      void (async () => {
        const failedPaths = new Set<string>();
        for (const tab of candidates) {
          if (tab.isDirty) {
            const ok = await get().saveDocumentNow(tab.relativePath);
            if (!ok) {
              failedPaths.add(tab.relativePath);
            }
          }
        }
        const closingSet = new Set(
          candidates
            .map((t) => t.relativePath)
            .filter((p) => !failedPaths.has(p))
        );

        set((s) => {
          const kept = s.tabs.filter((t) => !closingSet.has(t.relativePath));
          const keptSet = new Set(kept.map((t) => t.relativePath));
          const nextSplit =
            s.splitTabPath && keptSet.has(s.splitTabPath) && s.splitTabPath !== keepPath
              ? s.splitTabPath
              : null;
          const nextContents = { ...s.documentContents };
          const nextExt = { ...s.externalModifiedPaths };
          const nextSnaps = { ...s.externalDiskSnapshots };
          for (const p of closingSet) {
            if (!keptSet.has(p) && p !== nextSplit && !saveTimers.has(p)) {
              delete nextContents[p];
              delete nextExt[p];
              delete nextSnaps[p];
            }
          }
          return {
            tabs: kept,
            activeTabPath: keptSet.has(keepPath) ? keepPath : kept[0]?.relativePath ?? null,
            splitTabPath: nextSplit,
            documentContents: nextContents,
            externalModifiedPaths: nextExt,
            externalDiskSnapshots: nextSnaps,
          };
        });

        if (failedPaths.size > 0) {
          toast.error(i18nT('shell:store.closeOtherTabsSaveFailed', { count: failedPaths.size }));
        }

        if (rootPath) {
          if (isFolderTabPath(keepPath)) {
            set({ activeBacklinks: [] });
          } else {
            void getPlatformAdapter()
              .getBacklinks(rootPath, keepPath)
              .then((backlinks) => {
                if (get().activeTabPath === keepPath && get().rootPath === rootPath) {
                  set({ activeBacklinks: backlinks });
                }
              })
              .catch(() => {});
          }
        }
      })();
    },

    togglePinTab: (relativePath) => {
      set((s) => ({
        tabs: s.tabs.map((t) =>
          t.relativePath === relativePath
            ? { ...t, isPinned: !t.isPinned, isPreview: false }
            : t
        ),
      }));
    },

    promotePreviewTab: (relativePath) => {
      set((s) => {
        const target = s.tabs.find((t) => t.relativePath === relativePath);
        if (!target?.isPreview) return s;
        return {
          tabs: s.tabs.map((t) =>
            t.relativePath === relativePath ? { ...t, isPreview: false } : t
          ),
        };
      });
    },

    reorderTabs: (sourcePath, targetPath) => {
      if (sourcePath === targetPath) return;
      set((s) => {
        const fromIdx = s.tabs.findIndex((t) => t.relativePath === sourcePath);
        const toIdx = s.tabs.findIndex((t) => t.relativePath === targetPath);
        if (fromIdx === -1 || toIdx === -1) return s;
        const nextTabs = [...s.tabs];
        const [moved] = nextTabs.splice(fromIdx, 1);
        if (!moved) return s;
        // 拖动标签同步将其转为固定标签
        nextTabs.splice(toIdx, 0, moved.isPreview ? { ...moved, isPreview: false } : moved);
        return { tabs: nextTabs };
      });
    },

    closeSplitPane: () => set({ splitTabPath: null, splitAnchorPath: null, activePane: 'left' }),
    setActivePane: (pane) =>
      set((s) => (s.activePane === pane ? s : { activePane: pane })),
    setSplitRatio: (ratio) =>
      set((s) => {
        const next = clampSplitRatio(ratio);
        return Math.abs(s.splitRatio - next) < 0.001 ? s : { splitRatio: next };
      }),
    swapSplitPanes: () =>
      set((s) => {
        if (!s.splitTabPath || !s.splitAnchorPath || s.splitTabPath === s.splitAnchorPath) return s;
        const nextLeft = s.splitTabPath;
        const nextRight = s.splitAnchorPath;
        return {
          activeTabPath:
            s.activeTabPath === s.splitAnchorPath ? nextLeft : s.activeTabPath,
          splitAnchorPath: nextLeft,
          splitTabPath: nextRight,
          activePane: s.activePane === 'left' ? 'right' : 'left',
        };
      }),

    updateDocumentDraft: (relativePath, content) => {
      if (get().documentContents[relativePath] === content) return;
      set((s) => {
        const targetTab = s.tabs.find((t) => t.relativePath === relativePath);
        const needsTabUpdate = Boolean(targetTab && (!targetTab.isDirty || targetTab.isPreview));
        return {
          documentContents: { ...s.documentContents, [relativePath]: content },
          // 目标标签已是 dirty 且非 preview 时复用原 tabs 引用，避免每次按键触发 App 与隐藏标签页整树重渲染
          ...(needsTabUpdate
            ? {
                tabs: s.tabs.map((t) =>
                  t.relativePath === relativePath
                    ? { ...t, isDirty: true, isPreview: false }
                    : t
                ),
              }
            : {}),
        };
      });

      const prevTimer = saveTimers.get(relativePath);
      if (prevTimer) clearTimeout(prevTimer);
      const timer = setTimeout(() => {
        void get().saveDocumentNow(relativePath);
      }, 900);
      saveTimers.set(relativePath, timer);
    },

    replaceDocumentContent: async (relativePath, content) => {
      set((s) => ({
        documentContents: { ...s.documentContents, [relativePath]: content },
        contentRevisions: {
          ...s.contentRevisions,
          [relativePath]: (s.contentRevisions[relativePath] ?? 0) + 1,
        },
        tabs: s.tabs.map((t) =>
          t.relativePath === relativePath ? { ...t, isDirty: true, isPreview: false } : t
        ),
      }));
      return get().saveDocumentNow(relativePath);
    },

    clearSaveError: () => set({ lastSaveError: null }),

    saveDocumentNow: async (relativePath) => {
      clearSaveTimer(relativePath);
      const prevInFlight = saveQueues.get(relativePath);
      const run = async (): Promise<boolean> => {
        if (prevInFlight) {
          await prevInFlight.catch(() => false);
        }
        const { rootPath, documentContents } = get();
        const content = documentContents[relativePath];
        if (!rootPath || content === undefined) return true;

        set({ savingState: 'saving' });
        try {
          const adapter = getPlatformAdapter();
          const expectedHash = diskContentHashes.get(relativePath);
          const writeRes = await adapter.writeDocumentText(
            rootPath,
            relativePath,
            content,
            expectedHash
          );
          const nextHash = writeRes.contentHash ?? (await computeTextSha256(content));
          if (nextHash) {
            diskContentHashes.set(relativePath, nextHash);
          }
          // 仅当开启自动保存历史版本且已满足时间门控间隔时，才按需动态加载并计算可读文本快照
          const hasRealChange = Boolean(expectedHash && nextHash && expectedHash !== nextHash);
          if (hasRealChange) {
            const prefs = loadUiTypographySettings();
            if (prefs.docHistoryAutoSave !== false) {
              const nowMs = Date.now();
              const lastSnapMs = lastDocSnapshotTimes.get(relativePath) ?? 0;
              const intervalMs =
                Math.max(1, Math.min(60, Math.floor(prefs.docHistoryIntervalMinutes ?? 3))) *
                60 *
                1000;
              if (nowMs - lastSnapMs >= intervalMs) {
                const contentKind = inferContentKindFromPath(relativePath) ?? 'markdown';
                void import('../components/doc-diff')
                  .then(({ extractReadableTextForDiff }) => {
                    const readableText = extractReadableTextForDiff(content, contentKind);
                    const prevSnapshotText = lastDocSnapshotTexts.get(relativePath);
                    if (prevSnapshotText === undefined || prevSnapshotText !== readableText) {
                      lastDocSnapshotTimes.set(relativePath, nowMs);
                      lastDocSnapshotTexts.set(relativePath, readableText);
                      return saveDocVersion({
                        rootPath,
                        relativePath,
                        content,
                        reason: i18nT('shell:store.autoSnapshotReason'),
                        source: 'auto',
                        force: false,
                        maxVersions: prefs.docHistoryMaxCount ?? 20,
                      });
                    }
                    return undefined;
                  })
                  .catch(() => undefined);
              }
            }
          }
          if (get().rootPath !== rootPath) return false;
          set((s) => {
            // 若异步落盘期间用户又产生了新的草稿输入，则保留 isDirty = true，防止脏状态丢失
            const stillMatches = s.documentContents[relativePath] === content;
            const nextError =
              s.lastSaveError?.path === relativePath ? null : s.lastSaveError;
            return {
              savingState: nextError ? 'error' : 'saved',
              lastSaveError: nextError,
              tabs: s.tabs.map((t) =>
                t.relativePath === relativePath && stillMatches ? { ...t, isDirty: false } : t
              ),
            };
          });
          const currentActive = get().activeTabPath;
          const [status, backlinks] = await Promise.all([
            adapter.getIndexStatus(rootPath),
            currentActive ? adapter.getBacklinks(rootPath, currentActive) : Promise.resolve([]),
          ]);
          if (get().rootPath === rootPath) {
            set({
              indexStatus: status,
              ...(get().activeTabPath === currentActive ? { activeBacklinks: backlinks } : {}),
            });
          }
          return true;
        } catch (err) {
          const message = err instanceof Error ? err.message : String(err);
          if (get().rootPath === rootPath) {
            if (message.includes('CONFLICT:')) {
              try {
                const diskLatest = await getPlatformAdapter().readDocumentText(
                  rootPath,
                  relativePath
                );
                const diskHash = await computeTextSha256(diskLatest);
                if (diskHash) diskContentHashes.set(relativePath, diskHash);
                set((s) => ({
                  savingState: 'error',
                  lastSaveError: { path: relativePath, message },
                  externalModifiedPaths: {
                    ...s.externalModifiedPaths,
                    [relativePath]: true,
                  },
                  externalDiskSnapshots: {
                    ...s.externalDiskSnapshots,
                    [relativePath]: diskLatest,
                  },
                }));
              } catch {
                set({
                  savingState: 'error',
                  lastSaveError: { path: relativePath, message },
                });
              }
              toast.warning(i18nT('shell:store.externalConflictWarning'), {
                id: `save-conflict:${relativePath}`,
                duration: 10000,
              });
              return false;
            }

            set({
              savingState: 'error',
              lastSaveError: { path: relativePath, message },
            });
            toast.error(i18nT('shell:store.saveFailedToast', { message }), {
              id: `save-error:${relativePath}`,
              duration: 8000,
              action: {
                label: i18nT('common:actions.retry'),
                onClick: () => {
                  void get().saveDocumentNow(relativePath).then((ok) => {
                    if (ok) toast.success(i18nT('shell:titleBar.saved'));
                  });
                },
              },
            });
          }
          return false;
        }
      };

      const task = run().finally(() => {
        if (saveQueues.get(relativePath) === task) {
          saveQueues.delete(relativePath);
        }
      });
      saveQueues.set(relativePath, task);
      return task;
    },

    flushAllDirtyDocuments: async () => {
      const dirtyPaths = get()
        .tabs.filter((t) => t.isDirty)
        .map((t) => t.relativePath);
      let allOk = true;
      for (const path of dirtyPaths) {
        const ok = await get().saveDocumentNow(path);
        if (!ok) allOk = false;
      }
      for (const flusher of Array.from(embeddedDocFlushers.values())) {
        try {
          const ok = await flusher();
          if (!ok) allOk = false;
        } catch {
          allOk = false;
        }
      }
      return allOk;
    },

    reloadExternalDocument: async (relativePath) => {
      const { rootPath } = get();
      if (!rootPath) return;
      const fresh = await getPlatformAdapter().readDocumentText(rootPath, relativePath);
      const hash = await computeTextSha256(fresh);
      if (hash) diskContentHashes.set(relativePath, hash);
      set((s) => {
        const nextExt = { ...s.externalModifiedPaths };
        const nextSnaps = { ...s.externalDiskSnapshots };
        delete nextExt[relativePath];
        delete nextSnaps[relativePath];
        return {
          documentContents: { ...s.documentContents, [relativePath]: fresh },
          contentRevisions: {
            ...s.contentRevisions,
            [relativePath]: (s.contentRevisions[relativePath] ?? 0) + 1,
          },
          externalModifiedPaths: nextExt,
          externalDiskSnapshots: nextSnaps,
          tabs: s.tabs.map((t) =>
            t.relativePath === relativePath ? { ...t, isDirty: false } : t
          ),
        };
      });
    },

    reloadAllOpenTabs: async () => {
      const { rootPath, tabs, splitTabPath } = get();
      if (!rootPath) return;
      clearAllSaveTimers();
      const adapter = getPlatformAdapter();
      const openPaths = new Set(tabs.map((t) => t.relativePath));
      if (splitTabPath) openPaths.add(splitTabPath);

      const reloaded: Record<string, string> = {};
      const missing = new Set<string>();
      const curTree = get().tree;
      await Promise.all(
        Array.from(openPaths).map(async (p) => {
          if (isFolderTabPath(p)) {
            if (!folderExistsInTree(curTree, getFolderPathFromTabPath(p))) {
              missing.add(p);
            }
            return;
          }
          try {
            const text = await adapter.readDocumentText(rootPath, p);
            reloaded[p] = text;
            const hash = await computeTextSha256(text);
            if (hash) diskContentHashes.set(p, hash);
          } catch {
            missing.add(p);
          }
        })
      );

      if (get().rootPath !== rootPath) return;
      set((s) => {
        const nextTabs = s.tabs
          .filter((t) => !missing.has(t.relativePath))
          .map((t) => (t.relativePath in reloaded ? { ...t, isDirty: false } : t));
        const nextContents = { ...s.documentContents };
        const nextRevisions = { ...s.contentRevisions };
        const nextExt = { ...s.externalModifiedPaths };
        const nextSnaps = { ...s.externalDiskSnapshots };
        for (const p of missing) {
          delete nextContents[p];
          delete nextExt[p];
          delete nextSnaps[p];
        }
        for (const [p, text] of Object.entries(reloaded)) {
          nextContents[p] = text;
          nextRevisions[p] = (nextRevisions[p] ?? 0) + 1;
          delete nextExt[p];
          delete nextSnaps[p];
        }
        const nextActive =
          s.activeTabPath && !missing.has(s.activeTabPath)
            ? s.activeTabPath
            : nextTabs[0]?.relativePath ?? null;
        const nextSplit =
          s.splitTabPath && !missing.has(s.splitTabPath) && s.splitTabPath !== nextActive
            ? s.splitTabPath
            : null;
        return {
          tabs: nextTabs,
          activeTabPath: nextActive,
          splitTabPath: nextSplit,
          documentContents: nextContents,
          contentRevisions: nextRevisions,
          externalModifiedPaths: nextExt,
          externalDiskSnapshots: nextSnaps,
        };
      });

      const active = get().activeTabPath;
      if (active && !isFolderTabPath(active)) {
        const backlinks = await adapter.getBacklinks(rootPath, active).catch(() => []);
        if (get().activeTabPath === active && get().rootPath === rootPath) {
          set({ activeBacklinks: backlinks });
        }
      } else {
        set({ activeBacklinks: [] });
      }
    },

    saveDirtyTabAsCopyAndReloadExternal: async (relativePath) => {
      const { documentContents } = get();
      const localDraft = documentContents[relativePath];
      if (localDraft === undefined) return null;
      const kind = inferContentKindFromPath(relativePath) ?? 'markdown';
      const parent = getParentFolder(relativePath);
      const base = stripContentExtension(relativePath.split('/').pop() ?? relativePath);
      const stamp = new Date()
        .toISOString()
        .replace(/[-:T]/g, '')
        .slice(0, 12);
      const copyName = `${base}.${i18nT('shell:store.localCopySuffix')}-${stamp}`;
      const created = await get().createDocument(parent, kind, copyName, localDraft);
      await get().reloadExternalDocument(relativePath);
      return created.relativePath;
    },

    dismissExternalNotice: (relativePath) => {
      // 用户选择保留本地内容后清除旧基准哈希，确保下次主动保存可顺利覆盖
      diskContentHashes.delete(relativePath);
      set((s) => {
        const nextExt = { ...s.externalModifiedPaths };
        const nextSnaps = { ...s.externalDiskSnapshots };
        delete nextExt[relativePath];
        delete nextSnaps[relativePath];
        return { externalModifiedPaths: nextExt, externalDiskSnapshots: nextSnaps };
      });
    },

    createDocument: async (parentFolder, kind, customName, initialContent) => {
      const { rootPath, tree } = get();
      const defaultTitleMap: Record<ContentKind, string> = {
        markdown: i18nT('common:untitled.markdown'),
        document: i18nT('common:untitled.document'),
        database: i18nT('common:untitled.database'),
        board: i18nT('common:untitled.board'),
        mindmap: i18nT('common:untitled.mindmap'),
      };
      let base = customName?.trim() || defaultTitleMap[kind];
      if (!customName?.trim()) {
        // 检查同目录已有文件，不重名时直接用干净的默认名（不带随机数字），仅重名时按 (2)、(3) 递增
        const siblings = findFolderChildren(tree, parentFolder) ?? [];
        const existingNames = new Set(
          siblings.map((n) => n.relativePath.split('/').pop()?.toLowerCase() ?? '')
        );
        const candidateFileName = (title: string) =>
          buildFileNameForKind(title, kind).toLowerCase();
        if (existingNames.has(candidateFileName(base))) {
          let seq = 2;
          while (existingNames.has(candidateFileName(`${base} (${seq})`))) {
            seq += 1;
          }
          base = `${base} (${seq})`;
        }
      }
      const node = await getPlatformAdapter().createDocument(rootPath, {
        parentFolderPath: parentFolder,
        name: base,
        contentKind: kind,
        initialContent,
      });
      if (!customName?.trim()) {
        markAutoUntitledPath(node.relativePath);
      }
      if (parentFolder) {
        const nextExpanded = new Set(get().expandedFolders);
        nextExpanded.add(parentFolder);
        set({ expandedFolders: nextExpanded });
      }
      // 决策 4-A：手动排序模式下，新建文档追加到当前目录末尾
      const cfgBeforeCreate = get().config;
      if (cfgBeforeCreate) {
        const siblingsBefore = findFolderChildren(tree, parentFolder) ?? [];
        const visibleBefore = sortPairedWorkspaceEntries(
          mergePairedDocumentEntries(siblingsBefore),
          parentFolder,
          cfgBeforeCreate.treeSort
        ).map((e) => e.node.fileName);
        const nextSort = appendFileNameToManualOrder(
          cfgBeforeCreate.treeSort,
          parentFolder,
          node.fileName,
          visibleBefore
        );
        if (nextSort !== cfgBeforeCreate.treeSort) {
          const nextCfg: WorkspaceConfig = {
            ...cfgBeforeCreate,
            treeSort: nextSort,
            updatedAt: new Date().toISOString(),
          };
          set({ config: nextCfg });
          void getPlatformAdapter().saveWorkspaceConfig(rootPath, nextCfg);
        }
      }
      await get().refreshTreeAndStatus();
      // 规则 5：新建笔记直接打开为固定标签
      await get().openDocument(node.relativePath, { preview: false });
      return node;
    },

    createFolder: async (parentFolder, folderName) => {
      const { rootPath, tree } = get();
      const node = await getPlatformAdapter().createFolder(rootPath, parentFolder, folderName);
      const nextExpanded = new Set(get().expandedFolders);
      if (parentFolder) nextExpanded.add(parentFolder);
      nextExpanded.add(node.relativePath);
      set({ expandedFolders: nextExpanded });
      // 决策 4-A：手动排序模式下，新建文件夹追加到当前目录末尾
      const cfgBeforeCreate = get().config;
      if (cfgBeforeCreate) {
        const siblingsBefore = findFolderChildren(tree, parentFolder) ?? [];
        const visibleBefore = sortPairedWorkspaceEntries(
          mergePairedDocumentEntries(siblingsBefore),
          parentFolder,
          cfgBeforeCreate.treeSort
        ).map((e) => e.node.fileName);
        const nextSort = appendFileNameToManualOrder(
          cfgBeforeCreate.treeSort,
          parentFolder,
          node.fileName,
          visibleBefore
        );
        if (nextSort !== cfgBeforeCreate.treeSort) {
          const nextCfg: WorkspaceConfig = {
            ...cfgBeforeCreate,
            treeSort: nextSort,
            updatedAt: new Date().toISOString(),
          };
          set({ config: nextCfg });
          void getPlatformAdapter().saveWorkspaceConfig(rootPath, nextCfg);
        }
      }
      await get().refreshTreeAndStatus();
      return node;
    },

    renameNode: async (node, nextDisplayName) => {
      const flushed = await get().flushAllDirtyDocuments();
      if (!flushed) {
        toast.error(i18nT('shell:store.unsavedBeforeRename'));
        return;
      }
      const { rootPath, tree } = get();
      const parent = getParentFolder(node.relativePath);
      const rawTitle = nextDisplayName.trim();
      if (!rawTitle) return;

      // 检查同目录其他节点是否重名（排除自身），冲突时在用户输入的名称后追加 (2)、(3)...
      const siblings = findFolderChildren(tree, parent) ?? [];
      const existingNames = new Set(
        siblings
          .filter((n) => n.relativePath !== node.relativePath)
          .map((n) => n.relativePath.split('/').pop()?.toLowerCase() ?? '')
      );
      const toFileName = (title: string) =>
        node.nodeType !== 'folder' && node.contentKind
          ? buildFileNameForKind(title, node.contentKind)
          : title.trim();

      let nextFileName = toFileName(rawTitle);
      if (existingNames.has(nextFileName.toLowerCase())) {
        let seq = 2;
        while (existingNames.has(toFileName(`${rawTitle} (${seq})`).toLowerCase())) {
          seq += 1;
        }
        nextFileName = toFileName(`${rawTitle} (${seq})`);
      }

      const nextRelPath = joinRelativePath(parent, nextFileName);
      if (nextRelPath === node.relativePath) {
        // 即使落盘路径未变（例如用户把系统生成的「未命名文档 (2)」显式确认为该名称），也转为手动命名以完整显示
        if (node.nodeType !== 'folder' && isAutoUntitledPath(node.relativePath)) {
          unmarkAutoUntitledPath(node.relativePath);
        }
        return;
      }

      const adapter = getPlatformAdapter();
      // 检测带子文档的母文档是否存在同名伴生文件夹，重命名时一并联动避免子文档脱钩
      const pairedFolderNode =
        node.nodeType === 'document'
          ? siblings.find((n) => n.nodeType === 'folder' && n.name === node.name)
          : undefined;
      const nextDisplayNameResolved =
        node.nodeType === 'document' ? stripContentExtension(nextFileName) : nextFileName;
      const oldPairedFolderPath = pairedFolderNode?.relativePath;
      const newPairedFolderPath = pairedFolderNode
        ? joinRelativePath(parent, nextDisplayNameResolved)
        : undefined;

      await adapter.renameOrMoveNode(rootPath, node.relativePath, nextRelPath);
      evictMarkdownStateCache(node.relativePath, node.nodeType === 'folder');
      if (
        oldPairedFolderPath &&
        newPairedFolderPath &&
        oldPairedFolderPath !== newPairedFolderPath &&
        !siblings.some((n) => n.nodeType === 'folder' && n.relativePath === newPairedFolderPath)
      ) {
        await adapter.renameOrMoveNode(rootPath, oldPairedFolderPath, newPairedFolderPath);
        evictMarkdownStateCache(oldPairedFolderPath, true);
      }
      const docMetaStore = await adapter.readDocumentMetadataStore(rootPath);

      const mapPath = (p: string) => {
        if (p === node.relativePath) return nextRelPath;
        if (node.nodeType === 'folder' && p.startsWith(`${node.relativePath}/`)) {
          return `${nextRelPath}${p.slice(node.relativePath.length)}`;
        }
        if (oldPairedFolderPath && newPairedFolderPath) {
          if (p === oldPairedFolderPath) return newPairedFolderPath;
          if (p.startsWith(`${oldPairedFolderPath}/`)) {
            return `${newPairedFolderPath}${p.slice(oldPairedFolderPath.length)}`;
          }
        }
        return p;
      };
      const mapTabPath = (p: string) =>
        isFolderTabPath(p)
          ? toFolderTabPath(mapPath(getFolderPathFromTabPath(p)))
          : mapPath(p);
      migrateDocLocalMetadata(getWorkspaceStorageKey(get().config?.workspaceId, rootPath), mapPath);

      // 重新读取已打开标签的内容以同步自动重写的反向链接与附件路径
      // 若被重命名文档在异步重命名期间用户已切入正文继续输入（isDirty），保留内存草稿不覆盖
      const renamedTabDirtyDuringRename = Boolean(
        get().tabs.find((t) => t.relativePath === node.relativePath)?.isDirty
      );
      const loadedBeforeRename = get().documentContents;
      const openPathsToRefresh = new Set<string>();
      for (const tab of get().tabs) {
        if (!tab.isFolder && tab.relativePath in loadedBeforeRename) {
          const mapped = mapPath(tab.relativePath);
          if (mapped === nextRelPath && renamedTabDirtyDuringRename) {
            continue;
          }
          openPathsToRefresh.add(mapped);
        }
      }

      const refreshedContents: Record<string, string> = {};
      const nextRevisions = { ...get().contentRevisions };
      for (const p of openPathsToRefresh) {
        try {
          const diskText = await adapter.readDocumentText(rootPath, p);
          refreshedContents[p] = diskText;
          // 若重命名后正文内容与内存一致，不额外递增 contentRevision，避免编辑器不必要地重建实例
          const prevMemKey = p === nextRelPath ? node.relativePath : p;
          if (diskText !== get().documentContents[prevMemKey]) {
            nextRevisions[p] = (nextRevisions[p] ?? 0) + 1;
          }
        } catch {
          // ignore
        }
      }

      set((s) => {
        const nextContents: Record<string, string> = {};
        for (const [k, v] of Object.entries(s.documentContents)) {
          nextContents[mapPath(k)] = v;
        }
        Object.assign(nextContents, refreshedContents);
        const nextExpanded = new Set<string>();
        for (const folder of s.expandedFolders) {
          nextExpanded.add(mapPath(folder));
        }
        return {
          docMetaStore,
          expandedFolders: nextExpanded,
          documentContents: nextContents,
          contentRevisions: nextRevisions,
          activeTabPath: s.activeTabPath ? mapTabPath(s.activeTabPath) : null,
          splitTabPath: s.splitTabPath ? mapTabPath(s.splitTabPath) : null,
      splitAnchorPath: s.splitAnchorPath ? mapTabPath(s.splitAnchorPath) : null,
          tabs: s.tabs.map((t) => {
            const mapped = mapTabPath(t.relativePath);
            if (mapped === t.relativePath) return t;
            if (t.isFolder) {
              const mappedFolder = getFolderPathFromTabPath(mapped);
              return {
                ...t,
                relativePath: mapped,
                title: mappedFolder.split('/').pop() ?? mappedFolder,
              };
            }
            const mappedFileName = mapped.split('/').pop() ?? mapped;
            return {
              ...t,
              relativePath: mapped,
              title: stripContentExtension(mappedFileName),
              // 规则 2：编辑标题时将预览标签转为固定标签
              isPreview: false,
            };
          }),
        };
      });
      if (renamedTabDirtyDuringRename) {
        clearSaveTimer(node.relativePath);
        const migratedTimer = setTimeout(() => {
          void get().saveDocumentNow(nextRelPath);
        }, 900);
        saveTimers.set(nextRelPath, migratedTimer);
      }
      await get().refreshTreeAndStatus();
      const cfgAfterRename = get().config;
      if (cfgAfterRename?.treeSort) {
        const nextSort = migrateSortConfigOnPathChange(
          cfgAfterRename.treeSort,
          node.relativePath,
          nextRelPath,
          {
            isFolder: node.nodeType === 'folder',
            oldPairedFolderPath,
            newPairedFolderPath,
          }
        );
        const nextCfg: WorkspaceConfig = {
          ...cfgAfterRename,
          treeSort: nextSort,
          updatedAt: new Date().toISOString(),
        };
        set({ config: nextCfg });
        void adapter.saveWorkspaceConfig(rootPath, nextCfg);
      }
      if (node.nodeType === 'folder') {
        moveAutoUntitledPath(node.relativePath, nextRelPath);
      } else {
        unmarkAutoUntitledPath(node.relativePath);
        if (oldPairedFolderPath && newPairedFolderPath) {
          moveAutoUntitledPath(oldPairedFolderPath, newPairedFolderPath);
        }
      }
      const active = get().activeTabPath;
      if (active && !isFolderTabPath(active)) {
        const backlinks = await adapter.getBacklinks(rootPath, active);
        set({ activeBacklinks: backlinks });
      }
    },

    moveNode: async (sourcePath, targetFolderPath) => {
      const flushed = await get().flushAllDirtyDocuments();
      if (!flushed) {
        toast.error(i18nT('shell:store.unsavedBeforeMove'));
        return;
      }
      const { rootPath, tree } = get();
      const fileName = sourcePath.split('/').pop() ?? sourcePath;
      const nextRelPath = joinRelativePath(targetFolderPath, fileName);
      if (nextRelPath === sourcePath) return;

      const sourceParent = getParentFolder(sourcePath);
      const sourceSiblings = findFolderChildren(tree, sourceParent) ?? [];
      const sourceNode = sourceSiblings.find((n) => n.relativePath === sourcePath);
      const isFolder = sourceNode?.nodeType === 'folder';
      // 若移动的是带子文档的母文档，同步移动其同名伴生文件夹
      const pairedFolderNode =
        sourceNode?.nodeType === 'document'
          ? sourceSiblings.find((n) => n.nodeType === 'folder' && n.name === sourceNode.name)
          : undefined;
      const oldPairedFolderPath = pairedFolderNode?.relativePath;
      const newPairedFolderPath = pairedFolderNode
        ? joinRelativePath(targetFolderPath, pairedFolderNode.fileName)
        : undefined;

      const adapter = getPlatformAdapter();
      await adapter.renameOrMoveNode(rootPath, sourcePath, nextRelPath);
      evictMarkdownStateCache(sourcePath, isFolder);
      if (
        oldPairedFolderPath &&
        newPairedFolderPath &&
        oldPairedFolderPath !== newPairedFolderPath &&
        !targetFolderPath.startsWith(`${oldPairedFolderPath}/`) &&
        targetFolderPath !== oldPairedFolderPath
      ) {
        await adapter.renameOrMoveNode(rootPath, oldPairedFolderPath, newPairedFolderPath);
        evictMarkdownStateCache(oldPairedFolderPath, true);
      }
      const docMetaStore = await adapter.readDocumentMetadataStore(rootPath);

      const mapPath = (p: string) => {
        if (p === sourcePath) return nextRelPath;
        if (p.startsWith(`${sourcePath}/`)) {
          return `${nextRelPath}${p.slice(sourcePath.length)}`;
        }
        if (oldPairedFolderPath && newPairedFolderPath) {
          if (p === oldPairedFolderPath) return newPairedFolderPath;
          if (p.startsWith(`${oldPairedFolderPath}/`)) {
            return `${newPairedFolderPath}${p.slice(oldPairedFolderPath.length)}`;
          }
        }
        return p;
      };
      const mapTabPath = (p: string) =>
        isFolderTabPath(p)
          ? toFolderTabPath(mapPath(getFolderPathFromTabPath(p)))
          : mapPath(p);
      migrateDocLocalMetadata(getWorkspaceStorageKey(get().config?.workspaceId, rootPath), mapPath);

      const loadedBeforeMove = get().documentContents;
      const refreshedContents: Record<string, string> = {};
      const nextRevisions = { ...get().contentRevisions };
      for (const tab of get().tabs) {
        if (tab.isFolder || !(tab.relativePath in loadedBeforeMove)) continue;
        const mapped = mapPath(tab.relativePath);
        try {
          refreshedContents[mapped] = await adapter.readDocumentText(rootPath, mapped);
          nextRevisions[mapped] = (nextRevisions[mapped] ?? 0) + 1;
        } catch {
          // ignore
        }
      }

      set((s) => {
        const nextContents: Record<string, string> = {};
        for (const [k, v] of Object.entries(s.documentContents)) {
          nextContents[mapPath(k)] = v;
        }
        Object.assign(nextContents, refreshedContents);
        return {
          docMetaStore,
          documentContents: nextContents,
          contentRevisions: nextRevisions,
          activeTabPath: s.activeTabPath ? mapTabPath(s.activeTabPath) : null,
          splitTabPath: s.splitTabPath ? mapTabPath(s.splitTabPath) : null,
      splitAnchorPath: s.splitAnchorPath ? mapTabPath(s.splitAnchorPath) : null,
          tabs: s.tabs.map((t) => ({
            ...t,
            relativePath: mapTabPath(t.relativePath),
          })),
        };
      });
      await get().refreshTreeAndStatus();
      const cfgAfterMove = get().config;
      if (cfgAfterMove?.treeSort) {
        const nextSort = migrateSortConfigOnPathChange(
          cfgAfterMove.treeSort,
          sourcePath,
          nextRelPath,
          {
            isFolder,
            oldPairedFolderPath,
            newPairedFolderPath,
          }
        );
        const nextCfg: WorkspaceConfig = {
          ...cfgAfterMove,
          treeSort: nextSort,
          updatedAt: new Date().toISOString(),
        };
        set({ config: nextCfg });
        void adapter.saveWorkspaceConfig(rootPath, nextCfg);
      }
      moveAutoUntitledPath(sourcePath, nextRelPath);
      if (oldPairedFolderPath && newPairedFolderPath) {
        moveAutoUntitledPath(oldPairedFolderPath, newPairedFolderPath);
      }
      const active = get().activeTabPath;
      if (active && !isFolderTabPath(active)) {
        const backlinks = await adapter.getBacklinks(rootPath, active);
        set({ activeBacklinks: backlinks });
      }
    },

    trashNode: async (node) => {
      const { rootPath } = get();
      // 移入回收站前先取消对应节点及子路径的防抖保存定时器，严禁保存回调重新复活已删除文件
      clearSaveTimersMatching(node.relativePath);
      await getPlatformAdapter().moveToTrash(rootPath, node.relativePath);
      evictMarkdownStateCache(node.relativePath, node.nodeType === 'folder');
      unmarkAutoUntitledPath(node.relativePath, node.nodeType === 'folder');

      const matchesDeleted = (p: string) => {
        const raw = isFolderTabPath(p) ? getFolderPathFromTabPath(p) : p;
        return (
          raw === node.relativePath ||
          (node.nodeType === 'folder' && raw.startsWith(`${node.relativePath}/`))
        );
      };
      migrateDocLocalMetadata(
        getWorkspaceStorageKey(get().config?.workspaceId, rootPath),
        (p) => (matchesDeleted(p) ? null : p)
      );

      set((s) => {
        const nextTabs = s.tabs.filter((t) => !matchesDeleted(t.relativePath));
        const nextContents = { ...s.documentContents };
        const nextExt = { ...s.externalModifiedPaths };
        const nextSnaps = { ...s.externalDiskSnapshots };
        for (const key of Object.keys(nextContents)) {
          if (matchesDeleted(key)) delete nextContents[key];
        }
        for (const key of Object.keys(nextExt)) {
          if (matchesDeleted(key)) delete nextExt[key];
        }
        for (const key of Object.keys(nextSnaps)) {
          if (matchesDeleted(key)) delete nextSnaps[key];
        }
        const nextActive =
          s.activeTabPath && !matchesDeleted(s.activeTabPath)
            ? s.activeTabPath
            : nextTabs[0]?.relativePath ?? null;
        const nextSplit =
          s.splitTabPath && !matchesDeleted(s.splitTabPath) && s.splitTabPath !== nextActive
            ? s.splitTabPath
            : null;
        return {
          tabs: nextTabs,
          activeTabPath: nextActive,
          splitTabPath: nextSplit,
          documentContents: nextContents,
          externalModifiedPaths: nextExt,
          externalDiskSnapshots: nextSnaps,
          ...(nextActive === null ? { activeBacklinks: [] } : {}),
        };
      });

      await get().refreshTreeAndStatus();
      const cfgAfterTrash = get().config;
      if (cfgAfterTrash?.treeSort) {
        const nextSort = removePathFromSortConfig(cfgAfterTrash.treeSort, node.relativePath, {
          isFolder: node.nodeType === 'folder',
        });
        const nextCfg: WorkspaceConfig = {
          ...cfgAfterTrash,
          treeSort: nextSort,
          updatedAt: new Date().toISOString(),
        };
        set({ config: nextCfg });
        void getPlatformAdapter().saveWorkspaceConfig(rootPath, nextCfg);
      }
      const active = get().activeTabPath;
      if (active && rootPath && !isFolderTabPath(active)) {
        const backlinks = await getPlatformAdapter().getBacklinks(rootPath, active).catch(() => []);
        if (get().activeTabPath === active) {
          set({ activeBacklinks: backlinks });
        }
      }
    },

    refreshTrash: async () => {
      const { rootPath } = get();
      if (!rootPath) return;
      const trashItems = await getPlatformAdapter().listTrash(rootPath);
      set({ trashItems });
    },

    restoreTrashItem: async (trashId) => {
      const { rootPath } = get();
      await getPlatformAdapter().restoreFromTrash(rootPath, trashId);
      await get().refreshTreeAndStatus();
    },

    permanentlyDeleteTrashItem: async (trashId) => {
      const { rootPath } = get();
      await getPlatformAdapter().permanentlyDeleteTrashItem(rootPath, trashId);
      await get().refreshTrash();
    },

    emptyTrash: async () => {
      const { rootPath } = get();
      if (!rootPath) return 0;
      const adapter = getPlatformAdapter();
      const list = await adapter.listTrash(rootPath);
      if (list.length === 0) return 0;
      let deletedCount = 0;
      for (const item of list) {
        try {
          await adapter.permanentlyDeleteTrashItem(rootPath, item.trashId);
          deletedCount += 1;
        } catch {
          // 忽略单项删除失败，继续清理其余项目
        }
      }
      await get().refreshTrash();
      return deletedCount;
    },

    setTrashAutoCleanupDays: async (days) => {
      const normalized = Number.isFinite(days) && days > 0 ? Math.min(3650, Math.floor(days)) : 0;
      try {
        localStorage.setItem(TRASH_AUTO_CLEANUP_DAYS_KEY, String(normalized));
      } catch {
        // ignore
      }
      set({ trashAutoCleanupDays: normalized });
      if (normalized > 0) {
        return get().purgeExpiredTrashItems();
      }
      return 0;
    },

    purgeExpiredTrashItems: async () => {
      const { rootPath, trashAutoCleanupDays } = get();
      if (!rootPath || trashAutoCleanupDays <= 0) return 0;
      const adapter = getPlatformAdapter();
      const list = await adapter.listTrash(rootPath);
      const cutoffMs = Date.now() - trashAutoCleanupDays * 24 * 60 * 60 * 1000;
      const expired = list.filter((item) => item.deletedAtMs > 0 && item.deletedAtMs <= cutoffMs);
      if (expired.length === 0) return 0;
      let deletedCount = 0;
      for (const item of expired) {
        try {
          await adapter.permanentlyDeleteTrashItem(rootPath, item.trashId);
          deletedCount += 1;
        } catch {
          // ignore
        }
      }
      if (deletedCount > 0) {
        await get().refreshTrash();
      }
      return deletedCount;
    },

    refreshAssets: async () => {
      const { rootPath } = get();
      if (!rootPath) return;
      set({ assetsLoading: true });
      try {
        const assets = await getPlatformAdapter().listAssets(rootPath);
        set({ assets });
      } finally {
        set({ assetsLoading: false });
      }
    },

    uploadAsset: async (file) => {
      const { rootPath } = get();
      if (!rootPath) throw new Error(i18nT('shell:app.workspaceNotInitialized'));
      const saved = await getPlatformAdapter().saveAsset(rootPath, file);
      set((s) => {
        if (s.rootPath !== rootPath) return s;
        if (s.assets.some((a) => a.assetPath === saved.assetPath)) return s;
        const entry: AssetEntry = {
          assetPath: saved.assetPath,
          fileName: saved.fileName,
          mimeType: saved.mimeType,
          sizeBytes: saved.sizeBytes,
          updatedAtMs: Date.now(),
          referencedBy: [],
          isOrphan: false,
        };
        return { assets: [entry, ...s.assets] };
      });
      return saved.assetPath;
    },

    importAssetsFromDialog: async () => {
      const { rootPath } = get();
      if (!rootPath) return [];
      const adapter = getPlatformAdapter();
      const createdPaths = new Set<string>();
      if (adapter.pickAndImportAssetsDialog) {
        const imported = await adapter.pickAndImportAssetsDialog(rootPath);
        if (imported.length === 0) return [];
        for (const item of imported) {
          createdPaths.add(item.assetPath);
        }
      } else {
        const picked = await adapter.pickAssetFilesDialog();
        if (picked.length === 0) return [];
        for (const file of picked) {
          const saved = await adapter.saveAsset(rootPath, file);
          createdPaths.add(saved.assetPath);
        }
      }
      const latest = await adapter.listAssets(rootPath);
      set({ assets: latest });
      return latest.filter((a) => createdPaths.has(a.assetPath));
    },

    deleteAssets: async (assetPaths) => {
      const { rootPath } = get();
      if (!rootPath || assetPaths.length === 0) return 0;
      const res = await getPlatformAdapter().deleteAssets(rootPath, assetPaths);
      for (const p of assetPaths) {
        assetDataUrlCache.delete(`${rootPath}::${p}`);
      }
      await get().refreshAssets();
      if (typeof window !== 'undefined') {
        window.dispatchEvent(new CustomEvent('sedge:assets-changed'));
      }
      return res.deletedCount;
    },

    resolveAssetUrl: async (assetPath) => {
      const { rootPath } = get();
      if (!rootPath) return null;
      const cacheKey = `${rootPath}::${assetPath}`;
      const hit = assetDataUrlCache.get(cacheKey);
      if (hit) {
        // LRU 刷新热度
        setAssetCacheEntry(cacheKey, hit);
        return hit;
      }
      const inflight = assetInflightRequests.get(cacheKey);
      if (inflight) return inflight;
      const adapter = getPlatformAdapter();
      const req = (
        adapter.resolveAssetStreamUrl
          ? adapter
              .resolveAssetStreamUrl(rootPath, assetPath)
              .catch(() => adapter.readAssetDataUrl(rootPath, assetPath))
          : adapter.readAssetDataUrl(rootPath, assetPath)
      )
        .then((resolvedUrl) => {
          if (get().rootPath === rootPath) {
            setAssetCacheEntry(cacheKey, resolvedUrl);
          }
          return resolvedUrl;
        })
        .catch(() => null)
        .finally(() => {
          assetInflightRequests.delete(cacheKey);
        });
      assetInflightRequests.set(cacheKey, req);
      return req;
    },

    checkAssetExists: async (assetPath) => {
      const { rootPath } = get();
      if (!rootPath) return false;
      const adapter = getPlatformAdapter();
      if (adapter.checkAssetExists) {
        try {
          const exists = await adapter.checkAssetExists(rootPath, assetPath);
          if (!exists) {
            assetDataUrlCache.delete(`${rootPath}::${assetPath}`);
          }
          return exists;
        } catch {
          return false;
        }
      }
      const url = await get().resolveAssetUrl(assetPath);
      return url !== null;
    },

    setDocumentThemeOverride: async (relativePath, themeId) => {
      const { rootPath, docMetaStore } = get();
      const nextEntries = { ...docMetaStore.entries };
      if (themeId === 'inherit') {
        const prev = { ...(nextEntries[relativePath] ?? {}) };
        delete prev.documentThemeId;
        if (Object.keys(prev).length === 0) {
          delete nextEntries[relativePath];
        } else {
          nextEntries[relativePath] = prev;
        }
      } else {
        nextEntries[relativePath] = {
          ...(nextEntries[relativePath] ?? {}),
          documentThemeId: themeId,
          updatedAt: new Date().toISOString(),
        };
      }
      const nextStore: DocumentMetadataStore = {
        schemaVersion: 1,
        entries: nextEntries,
      };
      // 仅更新 .sedge/config/doc-meta.json，不修改原始 .md / .doc.json 文件
      set({ docMetaStore: nextStore });
      await getPlatformAdapter().saveDocumentMetadataStore(rootPath, nextStore);
    },

    updateDocumentMetadata: async (relativePath, patch) => {
      const { rootPath, docMetaStore } = get();
      if (!rootPath) return;
      const nextEntries = { ...docMetaStore.entries };
      const current = { ...(nextEntries[relativePath] ?? {}) } as Record<string, unknown>;
      if ('locked' in patch) {
        if (patch.locked) current.locked = true;
        else delete current.locked;
      }
      if ('pageWidth' in patch) {
        if (patch.pageWidth) current.pageWidth = patch.pageWidth;
        else delete current.pageWidth;
      }
      if ('titleStyle' in patch) {
        if (patch.titleStyle) current.titleStyle = patch.titleStyle;
        else delete current.titleStyle;
      }
      delete current.updatedAt;
      if (Object.keys(current).length === 0) {
        delete nextEntries[relativePath];
      } else {
        nextEntries[relativePath] = {
          ...current,
          updatedAt: new Date().toISOString(),
        };
      }
      const nextStore: DocumentMetadataStore = {
        schemaVersion: 1,
        entries: nextEntries,
      };
      set({ docMetaStore: nextStore });
      await getPlatformAdapter().saveDocumentMetadataStore(rootPath, nextStore);
    },

    setWorkspaceDefaultDocumentTheme: async (themeId) => {
      const { rootPath, config } = get();
      if (!rootPath || !config) return;
      const nextCfg: WorkspaceConfig = {
        ...config,
        defaultDocumentThemeId: themeId,
        updatedAt: new Date().toISOString(),
      };
      set({ config: nextCfg });
      await getPlatformAdapter().saveWorkspaceConfig(rootPath, nextCfg);
    },

    saveCustomDocumentTheme: async (theme) => {
      const { rootPath, customThemes } = get();
      await getPlatformAdapter().saveCustomDocumentTheme(rootPath, theme);
      set({
        customThemes: [...customThemes.filter((t) => t.id !== theme.id), theme],
      });
    },

    deleteCustomDocumentTheme: async (themeId) => {
      const { rootPath, customThemes } = get();
      await getPlatformAdapter().deleteCustomDocumentTheme(rootPath, themeId);
      set({
        customThemes: customThemes.filter((t) => t.id !== themeId),
      });
    },

    rebuildSearchIndex: async () => {
      const { rootPath } = get();
      if (!rootPath) return;
      const status = await getPlatformAdapter().rebuildSearchIndex(rootPath);
      set({ indexStatus: status });
    },
  };
});

// 自动持久化工作空间标签页会话（标签列表、固定状态、激活标签与分屏路径）
if (typeof window !== 'undefined') {
  let prevSessionSig = '';
  let lastRootPath = '';
  let lastTabsRef: OpenTabItem[] | null = null;
  let lastActiveTab: string | null = null;
  let lastSplitTab: string | null = null;
  let lastSplitAnchor: string | null = null;
  let lastSplitRatio = -1;
  let sessionSaveTimer: ReturnType<typeof setTimeout> | null = null;
  useWorkspaceStore.subscribe((state) => {
    if (!state.rootPath || isRestoringSession) return;
    // 浅引用快速早退：编辑正文（documentContents 变化）时不执行 JSON.stringify
    if (
      state.rootPath === lastRootPath &&
      state.tabs === lastTabsRef &&
      state.activeTabPath === lastActiveTab &&
      state.splitTabPath === lastSplitTab &&
      state.splitAnchorPath === lastSplitAnchor &&
      state.splitRatio === lastSplitRatio
    ) {
      return;
    }
    lastRootPath = state.rootPath;
    lastTabsRef = state.tabs;
    lastActiveTab = state.activeTabPath;
    lastSplitTab = state.splitTabPath;
    lastSplitAnchor = state.splitAnchorPath;
    lastSplitRatio = state.splitRatio;

    const wsKey = getWorkspaceStorageKey(state.config?.workspaceId, state.rootPath);
    const sig = JSON.stringify([
      wsKey,
      state.tabs.map((t) => [t.relativePath, Boolean(t.isPinned)]),
      state.activeTabPath,
      state.splitTabPath,
      state.splitAnchorPath,
      Math.round(state.splitRatio * 100),
    ]);
    if (sig === prevSessionSig) return;
    prevSessionSig = sig;
    if (sessionSaveTimer) clearTimeout(sessionSaveTimer);
    const snapshot = {
      wsKey,
      tabs: state.tabs,
      activeTabPath: state.activeTabPath,
      splitTabPath: state.splitTabPath,
      splitAnchorPath: state.splitAnchorPath,
      splitRatio: state.splitRatio,
    };
    sessionSaveTimer = setTimeout(() => {
      sessionSaveTimer = null;
      writeWorkspaceSession(
        snapshot.wsKey,
        snapshot.tabs,
        snapshot.activeTabPath,
        snapshot.splitTabPath,
        snapshot.splitRatio,
        snapshot.splitAnchorPath
      );
    }, 200);
  });
}
