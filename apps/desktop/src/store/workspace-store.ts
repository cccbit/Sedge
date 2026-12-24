import { create } from 'zustand';
import { toast } from 'sonner';
import {
  buildFileNameForKind,
  getParentFolder,
  GLOBAL_DEFAULT_DOCUMENT_THEME_ID,
  inferContentKindFromPath,
  isAutoUntitledPath,
  joinRelativePath,
  markAutoUntitledPath,
  moveAutoUntitledPath,
  resolveDocLinkTarget,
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
  WorkspaceConfig,
  WorkspaceNode,
} from '@sedge/shared-types';
import type { OpenTabItem } from '@sedge/ui';
import { getPlatformAdapter } from '../platform';
import { saveDocVersion } from '../platform/tauri-adapter';
import { extractReadableTextForDiff } from '../components/doc-diff';
import { loadUiTypographySettings } from '../components/settings-typography';

const APP_THEME_KEY = 'sedge_app_theme_mode';
const GLOBAL_DOC_THEME_KEY = 'sedge_global_doc_theme_id';
const LAST_VAULT_KEY = 'sedge_last_vault_path';
const TRASH_AUTO_CLEANUP_DAYS_KEY = 'sedge_trash_auto_cleanup_days';
const WORKSPACE_SESSION_PREFIX = 'sedge_workspace_session_v1:';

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
}

let isRestoringSession = false;

function readWorkspaceSession(rootPath: string): PersistedWorkspaceSession | null {
  if (typeof window === 'undefined') return null;
  try {
    const raw = window.localStorage.getItem(`${WORKSPACE_SESSION_PREFIX}${rootPath}`);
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
    };
  } catch {
    return null;
  }
}

function writeWorkspaceSession(
  rootPath: string,
  tabs: OpenTabItem[],
  activeTabPath: string | null,
  splitTabPath: string | null
): void {
  if (typeof window === 'undefined' || !rootPath || isRestoringSession) return;
  try {
    const payload: PersistedWorkspaceSession = {
      tabs: tabs.map((t) => ({
        relativePath: t.relativePath,
        ...(t.isPinned ? { isPinned: true } : {}),
      })),
      activeTabPath,
      splitTabPath,
    };
    window.localStorage.setItem(
      `${WORKSPACE_SESSION_PREFIX}${rootPath}`,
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
  rootPath: string,
  mapPath: (p: string) => string | null
): void {
  if (typeof window === 'undefined') return;
  try {
    const lastKey = `sedge_last_open_doc_v1:${rootPath}`;
    const prevLast = window.localStorage.getItem(lastKey);
    if (prevLast) {
      const mappedLast = mapPath(prevLast);
      if (mappedLast === null) {
        window.localStorage.removeItem(lastKey);
      } else if (mappedLast !== prevLast) {
        window.localStorage.setItem(lastKey, mappedLast);
      }
    }
    const iconsKey = `sedge_doc_icons_v1:${rootPath || 'default'}`;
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
              detail: { rootPath, icons: nextIcons },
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
  readonly tree: WorkspaceNode[];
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
  pickAndOpenWorkspace(): Promise<void>;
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
  jumpToOutlineAnchor(relativePath: string, anchorId: string): void;

  openDocument(relativePath: string, options?: { inSplit?: boolean }): Promise<void>;
  openOrCreateLinkedDocument(sourcePath: string, rawTarget: string): Promise<{ created: boolean; path: string }>;
  selectTab(relativePath: string): Promise<void>;
  closeTab(relativePath: string): void;
  closeOtherTabs(keepPath: string): void;
  togglePinTab(relativePath: string): void;
  closeSplitPane(): void;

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

export const useWorkspaceStore = create<WorkspaceState>((set, get) => {
  const initialMode = loadSavedAppThemeMode();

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
    tree: [],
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
      assetDataUrlCache.clear();
      assetInflightRequests.clear();

      const info = await adapter.openOrInitWorkspace(rootPath);
      try {
        localStorage.setItem(LAST_VAULT_KEY, info.rootPath);
      } catch {
        // ignore
      }

      const [tree, docMetaStore, customThemes] = await Promise.all([
        adapter.listWorkspaceTree(info.rootPath),
        adapter.readDocumentMetadataStore(info.rootPath),
        adapter.listCustomDocumentThemes(info.rootPath),
      ]);

      set({
        initialized: true,
        rootPath: info.rootPath,
        config: info.config,
        tree,
        expandedFolders: new Set(info.config.expandedFolders ?? ['开始使用']),
        docMetaStore,
        customThemes,
        tabs: [],
        activeTabPath: null,
        splitTabPath: null,
        documentContents: {},
        contentRevisions: {},
        externalModifiedPaths: {},
        externalDiskSnapshots: {},
        activeBacklinks: [],
        outlineJump: null,
      });

      // 非阻塞加载索引状态、回收站和附件列表，避免大仓库拖慢左侧目录树首屏显示
      void Promise.all([
        adapter.getIndexStatus(info.rootPath),
        adapter.listTrash(info.rootPath),
        adapter.listAssets(info.rootPath),
      ])
        .then(([indexStatus, trashItems, assets]) => {
          if (get().rootPath !== info.rootPath) return;
          set({ indexStatus, trashItems, assets });
          // 加载完回收站后再执行超期自动清理
          void get().purgeExpiredTrashItems();
        })
        .catch(() => undefined);

      const findDocByPath = (nodes: WorkspaceNode[], target: string): WorkspaceNode | null => {
        for (const n of nodes) {
          if (n.nodeType === 'document' && n.relativePath === target) return n;
          if (n.children) {
            const found = findDocByPath(n.children, target);
            if (found) return found;
          }
        }
        return null;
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
        lastOpenDocPath = window.localStorage.getItem(`sedge_last_open_doc_v1:${info.rootPath}`);
      } catch {
        // ignore storage errors
      }

      if (startupOpenMode === 'folder') {
        set({ sidebarOpen: true });
      } else if (startupOpenMode === 'new-doc') {
        await get().createDocument('', 'document');
      } else {
        const savedSession = readWorkspaceSession(info.rootPath);
        const validSessionTabs = savedSession
          ? savedSession.tabs.filter((t) => Boolean(findDocByPath(tree, t.relativePath)))
          : [];

        if (savedSession && validSessionTabs.length > 0) {
          isRestoringSession = true;
          try {
            const pinnedSet = new Set(
              validSessionTabs.filter((t) => t.isPinned).map((t) => t.relativePath)
            );
            for (const item of validSessionTabs) {
              try {
                await get().openDocument(item.relativePath);
              } catch {
                // 单篇历史标签页读取失败时跳过，不阻塞工作空间启动
              }
            }
            const validActive =
              savedSession.activeTabPath &&
              validSessionTabs.some((t) => t.relativePath === savedSession.activeTabPath)
                ? savedSession.activeTabPath
                : validSessionTabs[0]!.relativePath;
            const validSplit =
              savedSession.splitTabPath &&
              savedSession.splitTabPath !== validActive &&
              validSessionTabs.some((t) => t.relativePath === savedSession.splitTabPath)
                ? savedSession.splitTabPath
                : null;
            set((s) => ({
              tabs: s.tabs.map((t) =>
                pinnedSet.has(t.relativePath) ? { ...t, isPinned: true } : t
              ),
              activeTabPath: validActive,
              splitTabPath: validSplit,
            }));
          } finally {
            isRestoringSession = false;
          }
          const finalState = get();
          writeWorkspaceSession(
            info.rootPath,
            finalState.tabs,
            finalState.activeTabPath,
            finalState.splitTabPath
          );
        } else {
          const rememberedDoc = lastOpenDocPath ? findDocByPath(tree, lastOpenDocPath) : null;
          const targetDoc = rememberedDoc ?? findFirstDoc(tree);
          if (targetDoc) {
            await get().openDocument(targetDoc.relativePath);
          }
        }
      }

      let externalRefreshTimer: { current: ReturnType<typeof setTimeout> | null } = { current: null };
      const rawUnlisten = await adapter.subscribeExternalChanges(info.rootPath, (ev) => {
        const state = get();
        if (state.rootPath !== info.rootPath) return;
        if (externalRefreshTimer.current) {
          clearTimeout(externalRefreshTimer.current);
        }
        externalRefreshTimer.current = setTimeout(() => {
          externalRefreshTimer.current = null;
          if (get().rootPath === info.rootPath) {
            void get().refreshTreeAndStatus();
          }
        }, 300);

        if (ev.kind === 'modified' && ev.relativePath in state.documentContents) {
          const tab = state.tabs.find((t) => t.relativePath === ev.relativePath);
          if (tab?.isDirty) {
            void adapter
              .readDocumentText(info.rootPath, ev.relativePath)
              .then((diskLatest) => {
                if (get().rootPath !== info.rootPath) return;
                set((s) => ({
                  externalModifiedPaths: { ...s.externalModifiedPaths, [ev.relativePath]: true },
                  externalDiskSnapshots: { ...s.externalDiskSnapshots, [ev.relativePath]: diskLatest },
                }));
              })
              .catch(() => {
                if (get().rootPath !== info.rootPath) return;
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
    },

    pickAndOpenWorkspace: async () => {
      const adapter = getPlatformAdapter();
      const picked = await adapter.pickDirectoryDialog('选择或新建 Sedge 知识库目录');
      if (picked) {
        await get().flushAllDirtyDocuments();
        await get().openWorkspace(picked);
      }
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
      set({ tree, indexStatus, trashItems });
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
      const nextCfg: WorkspaceConfig = {
        ...config,
        name: trimmed,
        updatedAt: new Date().toISOString(),
      };
      set({ config: nextCfg });
      await getPlatformAdapter().saveWorkspaceConfig(rootPath, nextCfg);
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
      const next = new Set(get().expandedFolders);
      if (next.has(folderPath)) next.delete(folderPath);
      else next.add(folderPath);
      set({ expandedFolders: next });

      const { rootPath, config } = get();
      if (rootPath && config) {
        const nextCfg: WorkspaceConfig = {
          ...config,
          expandedFolders: Array.from(next),
          updatedAt: new Date().toISOString(),
        };
        set({ config: nextCfg });
        void getPlatformAdapter().saveWorkspaceConfig(rootPath, nextCfg);
      }
    },

    collapseAllFolders: () => {
      const next = new Set<string>();
      set({ expandedFolders: next });
      const { rootPath, config } = get();
      if (rootPath && config) {
        const nextCfg: WorkspaceConfig = {
          ...config,
          expandedFolders: [],
          updatedAt: new Date().toISOString(),
        };
        set({ config: nextCfg });
        void getPlatformAdapter().saveWorkspaceConfig(rootPath, nextCfg);
      }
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
      const { rootPath, tabs, documentContents, activeTabPath } = get();
      if (!rootPath) return;

      // 切换标签前先将原活跃 Dirty 标签立即原子落盘
      if (activeTabPath && activeTabPath !== relativePath) {
        const prevTab = tabs.find((t) => t.relativePath === activeTabPath);
        if (prevTab?.isDirty) {
          await get().saveDocumentNow(activeTabPath);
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

      const exists = get().tabs.some((t) => t.relativePath === relativePath);
      const nextTabs = exists
        ? get().tabs
        : [...get().tabs, { relativePath, title, contentKind, isDirty: false }];

      set((s) => ({
        tabs: nextTabs,
        documentContents: { ...s.documentContents, [relativePath]: content! },
        activeTabPath: options?.inSplit ? s.activeTabPath ?? relativePath : relativePath,
        splitTabPath: options?.inSplit ? relativePath : s.splitTabPath,
      }));
      try {
        window.localStorage.setItem(`sedge_last_open_doc_v1:${rootPath}`, relativePath);
      } catch {
        // ignore storage errors
      }

      const backlinks = await adapter.getBacklinks(rootPath, relativePath);
      if (get().activeTabPath === relativePath) {
        set({ activeBacklinks: backlinks });
      }
    },

    openOrCreateLinkedDocument: async (sourcePath, rawTarget) => {
      const allDocs = flattenWorkspaceDocSuggestions(get().tree).map((d) => d.relativePath);
      const matched = resolveDocLinkTarget(sourcePath, rawTarget, allDocs);
      if (matched) {
        await get().openDocument(matched);
        return { created: false, path: matched };
      }

      // 悬空链接：按路径与名称自动创建新 Markdown 笔记并闭合引用关系
      const cleaned = rawTarget.trim().replace(/\\/g, '/').replace(/^\.\//, '');
      const segments = cleaned.split('/').filter((s) => s && s !== '.' && s !== '..');
      const rawName = segments.pop() ?? '未命名笔记';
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
      if (prevActive && prevActive !== relativePath) {
        const prevTab = get().tabs.find((t) => t.relativePath === prevActive);
        if (prevTab?.isDirty) {
          await get().saveDocumentNow(prevActive);
        }
      }
      set({ activeTabPath: relativePath });
      const { rootPath } = get();
      if (rootPath) {
        try {
          window.localStorage.setItem(`sedge_last_open_doc_v1:${rootPath}`, relativePath);
        } catch {
          // ignore storage errors
        }
        const backlinks = await getPlatformAdapter().getBacklinks(rootPath, relativePath);
        if (get().activeTabPath === relativePath) {
          set({ activeBacklinks: backlinks });
        }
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
        const nextSplit = cur.splitTabPath === relativePath ? null : cur.splitTabPath;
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

        if (activeTabPath === relativePath && nextActive && rootPath) {
          void getPlatformAdapter()
            .getBacklinks(rootPath, nextActive)
            .then((backlinks) => {
              if (get().activeTabPath === nextActive && get().rootPath === rootPath) {
                set({ activeBacklinks: backlinks });
              }
            })
            .catch(() => {});
        }
      };

      if (targetTab?.isDirty) {
        void get()
          .saveDocumentNow(relativePath)
          .then((ok) => {
            if (ok) {
              performClose();
            } else {
              toast.error(`无法关闭「${targetTab.title}」：保存失败，已保留标签页与未保存草稿`);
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
          toast.error(`有 ${failedPaths.size} 个标签页保存失败，已保留以免丢失修改`);
        }

        if (rootPath) {
          void getPlatformAdapter()
            .getBacklinks(rootPath, keepPath)
            .then((backlinks) => {
              if (get().activeTabPath === keepPath && get().rootPath === rootPath) {
                set({ activeBacklinks: backlinks });
              }
            })
            .catch(() => {});
        }
      })();
    },

    togglePinTab: (relativePath) => {
      set((s) => ({
        tabs: s.tabs.map((t) =>
          t.relativePath === relativePath ? { ...t, isPinned: !t.isPinned } : t
        ),
      }));
    },

    closeSplitPane: () => set({ splitTabPath: null }),

    updateDocumentDraft: (relativePath, content) => {
      if (get().documentContents[relativePath] === content) return;
      set((s) => ({
        documentContents: { ...s.documentContents, [relativePath]: content },
        tabs: s.tabs.map((t) =>
          t.relativePath === relativePath ? { ...t, isDirty: true } : t
        ),
      }));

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
          t.relativePath === relativePath ? { ...t, isDirty: true } : t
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
          // 仅当开启自动保存历史版本且正文可读内容确有改动时，才按节流间隔留存快照
          const hasRealChange = Boolean(expectedHash && nextHash && expectedHash !== nextHash);
          if (hasRealChange) {
            const prefs = loadUiTypographySettings();
            if (prefs.docHistoryAutoSave !== false) {
              const contentKind = inferContentKindFromPath(relativePath) ?? 'markdown';
              const readableText = extractReadableTextForDiff(content, contentKind);
              const prevSnapshotText = lastDocSnapshotTexts.get(relativePath);
              if (prevSnapshotText === undefined || prevSnapshotText !== readableText) {
                const nowMs = Date.now();
                const lastSnapMs = lastDocSnapshotTimes.get(relativePath) ?? 0;
                const intervalMs =
                  Math.max(1, Math.min(60, Math.floor(prefs.docHistoryIntervalMinutes ?? 3))) *
                  60 *
                  1000;
                if (nowMs - lastSnapMs >= intervalMs) {
                  lastDocSnapshotTimes.set(relativePath, nowMs);
                  lastDocSnapshotTexts.set(relativePath, readableText);
                  void saveDocVersion({
                    rootPath,
                    relativePath,
                    content,
                    reason: '变更快照',
                    source: 'auto',
                    force: false,
                    maxVersions: prefs.docHistoryMaxCount ?? 20,
                  }).catch(() => undefined);
                }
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
              toast.warning('检测到外部修改冲突，已保留本地草稿，请对比差异后再决定', {
                id: `save-conflict:${relativePath}`,
                duration: 10000,
              });
              return false;
            }

            set({
              savingState: 'error',
              lastSaveError: { path: relativePath, message },
            });
            toast.error(`保存失败：${message}`, {
              id: `save-error:${relativePath}`,
              duration: 8000,
              action: {
                label: '重试',
                onClick: () => {
                  void get().saveDocumentNow(relativePath).then((ok) => {
                    if (ok) toast.success('已保存');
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
      await Promise.all(
        Array.from(openPaths).map(async (p) => {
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
      if (active) {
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
      const copyName = `${base}.本地修改副本-${stamp}`;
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
        markdown: '未命名笔记',
        document: '未命名文档',
        database: '未命名数据库',
        canvas: '未命名画板',
        mindmap: '未命名导图',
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
      await get().refreshTreeAndStatus();
      await get().openDocument(node.relativePath);
      return node;
    },

    createFolder: async (parentFolder, folderName) => {
      const { rootPath } = get();
      const node = await getPlatformAdapter().createFolder(rootPath, parentFolder, folderName);
      const nextExpanded = new Set(get().expandedFolders);
      if (parentFolder) nextExpanded.add(parentFolder);
      nextExpanded.add(node.relativePath);
      set({ expandedFolders: nextExpanded });
      await get().refreshTreeAndStatus();
      return node;
    },

    renameNode: async (node, nextDisplayName) => {
      await get().flushAllDirtyDocuments();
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
      await adapter.renameOrMoveNode(rootPath, node.relativePath, nextRelPath);
      const docMetaStore = await adapter.readDocumentMetadataStore(rootPath);

      const mapPath = (p: string) => {
        if (p === node.relativePath) return nextRelPath;
        if (node.nodeType === 'folder' && p.startsWith(`${node.relativePath}/`)) {
          return `${nextRelPath}${p.slice(node.relativePath.length)}`;
        }
        return p;
      };
      migrateDocLocalMetadata(rootPath, mapPath);

      // 重新读取已打开标签的内容以同步自动重写的反向链接与附件路径
      const openPathsToRefresh = new Set<string>();
      for (const tab of get().tabs) {
        openPathsToRefresh.add(mapPath(tab.relativePath));
      }

      const refreshedContents: Record<string, string> = {};
      const nextRevisions = { ...get().contentRevisions };
      for (const p of openPathsToRefresh) {
        try {
          refreshedContents[p] = await adapter.readDocumentText(rootPath, p);
          nextRevisions[p] = (nextRevisions[p] ?? 0) + 1;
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
          activeTabPath: s.activeTabPath ? mapPath(s.activeTabPath) : null,
          splitTabPath: s.splitTabPath ? mapPath(s.splitTabPath) : null,
          tabs: s.tabs.map((t) => {
            const mapped = mapPath(t.relativePath);
            if (mapped === t.relativePath) return t;
            const mappedFileName = mapped.split('/').pop() ?? mapped;
            return {
              ...t,
              relativePath: mapped,
              title: stripContentExtension(mappedFileName),
            };
          }),
        };
      });
      await get().refreshTreeAndStatus();
      if (node.nodeType === 'folder') {
        moveAutoUntitledPath(node.relativePath, nextRelPath);
      } else {
        unmarkAutoUntitledPath(node.relativePath);
      }
      const active = get().activeTabPath;
      if (active) {
        const backlinks = await adapter.getBacklinks(rootPath, active);
        set({ activeBacklinks: backlinks });
      }
    },

    moveNode: async (sourcePath, targetFolderPath) => {
      await get().flushAllDirtyDocuments();
      const { rootPath } = get();
      const fileName = sourcePath.split('/').pop() ?? sourcePath;
      const nextRelPath = joinRelativePath(targetFolderPath, fileName);
      if (nextRelPath === sourcePath) return;

      const adapter = getPlatformAdapter();
      await adapter.renameOrMoveNode(rootPath, sourcePath, nextRelPath);
      const docMetaStore = await adapter.readDocumentMetadataStore(rootPath);

      const mapPath = (p: string) => {
        if (p === sourcePath) return nextRelPath;
        if (p.startsWith(`${sourcePath}/`)) {
          return `${nextRelPath}${p.slice(sourcePath.length)}`;
        }
        return p;
      };
      migrateDocLocalMetadata(rootPath, mapPath);

      const refreshedContents: Record<string, string> = {};
      const nextRevisions = { ...get().contentRevisions };
      for (const tab of get().tabs) {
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
          activeTabPath: s.activeTabPath ? mapPath(s.activeTabPath) : null,
          splitTabPath: s.splitTabPath ? mapPath(s.splitTabPath) : null,
          tabs: s.tabs.map((t) => ({
            ...t,
            relativePath: mapPath(t.relativePath),
          })),
        };
      });
      await get().refreshTreeAndStatus();
      moveAutoUntitledPath(sourcePath, nextRelPath);
      const active = get().activeTabPath;
      if (active) {
        const backlinks = await adapter.getBacklinks(rootPath, active);
        set({ activeBacklinks: backlinks });
      }
    },

    trashNode: async (node) => {
      const { rootPath } = get();
      // 移入回收站前先取消对应节点及子路径的防抖保存定时器，严禁保存回调重新复活已删除文件
      clearSaveTimersMatching(node.relativePath);
      await getPlatformAdapter().moveToTrash(rootPath, node.relativePath);
      unmarkAutoUntitledPath(node.relativePath, node.nodeType === 'folder');

      const matchesDeleted = (p: string) =>
        p === node.relativePath ||
        (node.nodeType === 'folder' && p.startsWith(`${node.relativePath}/`));
      migrateDocLocalMetadata(rootPath, (p) => (matchesDeleted(p) ? null : p));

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
      const active = get().activeTabPath;
      if (active && rootPath) {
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
      if (!rootPath) throw new Error('工作空间未初始化');
      const saved = await getPlatformAdapter().saveAsset(rootPath, file);
      void get().refreshAssets();
      return saved.assetPath;
    },

    importAssetsFromDialog: async () => {
      const { rootPath } = get();
      if (!rootPath) return [];
      const adapter = getPlatformAdapter();
      const picked = await adapter.pickAssetFilesDialog();
      if (picked.length === 0) return [];
      const createdPaths = new Set<string>();
      for (const file of picked) {
        const saved = await adapter.saveAsset(rootPath, file);
        createdPaths.add(saved.assetPath);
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
      const req = getPlatformAdapter()
        .readAssetDataUrl(rootPath, assetPath)
        .then((dataUrl) => {
          if (get().rootPath === rootPath) {
            setAssetCacheEntry(cacheKey, dataUrl);
          }
          return dataUrl;
        })
        .catch(() => null)
        .finally(() => {
          assetInflightRequests.delete(cacheKey);
        });
      assetInflightRequests.set(cacheKey, req);
      return req;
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
  let sessionSaveTimer: ReturnType<typeof setTimeout> | null = null;
  useWorkspaceStore.subscribe((state) => {
    if (!state.rootPath || isRestoringSession) return;
    const sig = JSON.stringify([
      state.rootPath,
      state.tabs.map((t) => [t.relativePath, Boolean(t.isPinned)]),
      state.activeTabPath,
      state.splitTabPath,
    ]);
    if (sig === prevSessionSig) return;
    prevSessionSig = sig;
    if (sessionSaveTimer) clearTimeout(sessionSaveTimer);
    const snapshot = {
      rootPath: state.rootPath,
      tabs: state.tabs,
      activeTabPath: state.activeTabPath,
      splitTabPath: state.splitTabPath,
    };
    sessionSaveTimer = setTimeout(() => {
      sessionSaveTimer = null;
      writeWorkspaceSession(
        snapshot.rootPath,
        snapshot.tabs,
        snapshot.activeTabPath,
        snapshot.splitTabPath
      );
    }, 200);
  });
}
