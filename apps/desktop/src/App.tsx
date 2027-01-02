import React, { Suspense, lazy, useCallback, useEffect, useMemo, useRef, useState } from 'react';
import { Toaster, toast } from 'sonner';
import { createExportToast } from './services/export-toast';
import {
  Archive,
  ArrowUpDown,
  Check,
  CheckSquare,
  ChevronDown,
  ChevronRight,
  ChevronsDownUp,
  Copy,
  FileCode2,
  FileJson,
  FilePlus,
  FileSpreadsheet,
  FileText,
  Folder,
  FolderInput,
  FolderOpen,
  FolderPlus,
  GripVertical,
  Images,
  Import,
  MoreHorizontal,
  PanelLeft,
  Pencil,
  Plus,
  RefreshCw,
  Search,
  Settings,
  Trash2,
  X,
} from 'lucide-react';
import {
  formatAutoUntitledDisplayName,
  formatSortPolicyLabel,
  getRevealInFileManagerLabel,
  normalizeTreeSortConfig,
  resolveFolderSortPolicy,
} from '@sedge/core';
import { useLocale, useTranslation } from '@sedge/i18n';
import {
  CONTENT_KIND_META,
  type ContentKind,
  type TreeSortDirection,
  type TreeSortMode,
  type TreeSortPolicy,
  type WorkspaceNode,
} from '@sedge/shared-types';
import {
  AssetManagerDialog,
  Button,
  ConfirmDialog,
  ContentKindIcon,
  ContextMenu,
  ContextMenuContent,
  ContextMenuItem,
  ContextMenuSeparator,
  ContextMenuSub,
  ContextMenuSubContent,
  ContextMenuSubTrigger,
  ContextMenuTrigger,
  Dialog,
  DialogContent,
  DropdownMenu,
  DropdownMenuContent,
  DropdownMenuItem,
  DropdownMenuSeparator,
  DropdownMenuSub,
  DropdownMenuSubContent,
  DropdownMenuSubTrigger,
  DropdownMenuTrigger,
  EmojiPicker,
  GlobalSearchDialog,
  Input,
  TooltipProvider,
  TrashDialog,
  VirtualizedFileTree,
  WorkspaceTabBar,
} from '@sedge/ui';
import { getPlatformAdapter } from './platform';
import { isTauriRuntime, pickSaveZipDialog, revealNodeInExplorer, syncAppLocale } from './platform/tauri-adapter';
import {
  getFolderPathFromTabPath,
  isFolderTabPath,
  useWorkspaceStore,
} from './store/workspace-store';
import { SaveStatusIndicator, TitleBar } from './components/TitleBar';
import {
  SHORTCUTS_CHANGED_EVENT,
  getEffectiveShortcuts,
  matchesShortcut,
  type ShortcutActionId,
} from './components/shortcuts';
import { StageViewer } from './components/StageViewer';
import {
  applyUiTypographySettings,
  loadUiTypographySettings,
} from './components/settings-typography';

const LazyFolderBrowserView = lazy(() =>
  import('./components/FolderBrowserView').then((m) => ({ default: m.FolderBrowserView }))
);
const LazySyncBackupDialog = lazy(() =>
  import('./components/SyncBackupDialog').then((m) => ({ default: m.SyncBackupDialog }))
);
const LazySettingsPage = lazy(() =>
  import('./components/SettingsPage').then((m) => ({ default: m.SettingsPage }))
);

const ALL_KINDS: ContentKind[] = ['document', 'markdown', 'database', 'board', 'mindmap'];

export function App() {
  const { t } = useTranslation(['shell', 'common']);
  const { resolvedLocale } = useLocale();

  useEffect(() => {
    void syncAppLocale(resolvedLocale);
  }, [resolvedLocale]);
  const [searchOpen, setSearchOpen] = useState(false);
  const [trashOpen, setTrashOpen] = useState(false);
  const [syncBackupOpen, setSyncBackupOpen] = useState(false);
  const [settingsOpen, setSettingsOpen] = useState(false);
  const [assetDialogState, setAssetDialogState] = useState<{
    open: boolean;
    mode: 'picker' | 'manager';
  }>({ open: false, mode: 'manager' });
  const assetPickCallbackRef = useRef<((assetSubPath: string, fileName: string) => void) | null>(
    null
  );

  const [autoRenamePath, setAutoRenamePath] = useState<string | null>(null);
  const [renameWorkspaceOpen, setRenameWorkspaceOpen] = useState(false);
  const [workspaceNameDraft, setWorkspaceNameDraft] = useState('');
  const [batchMode, setBatchMode] = useState(false);
  const [sidebarWidth, setSidebarWidth] = useState<number>(() => {
    try {
      const saved = Number(window.localStorage.getItem('sedge_sidebar_width_v1'));
      if (Number.isFinite(saved) && saved >= 200 && saved <= 360) return saved;
    } catch {
      // ignore
    }
    return 244;
  });
  const sidebarAsideRef = useRef<HTMLElement | null>(null);
  const startResizeSidebar = useCallback((e: React.MouseEvent) => {
    e.preventDefault();
    const startX = e.clientX;
    const startWidth = sidebarWidth;
    document.body.style.userSelect = 'none';
    document.body.style.cursor = 'col-resize';
    const onMove = (ev: MouseEvent) => {
      const next = Math.min(360, Math.max(200, startWidth + ev.clientX - startX));
      if (sidebarAsideRef.current) {
        sidebarAsideRef.current.style.width = `${next}px`;
      }
    };
    const onUp = (ev: MouseEvent) => {
      document.body.style.userSelect = '';
      document.body.style.cursor = '';
      window.removeEventListener('mousemove', onMove);
      window.removeEventListener('mouseup', onUp);
      const finalWidth = Math.min(360, Math.max(200, startWidth + ev.clientX - startX));
      setSidebarWidth(finalWidth);
      try {
        window.localStorage.setItem('sedge_sidebar_width_v1', String(finalWidth));
      } catch {
        // ignore
      }
    };
    window.addEventListener('mousemove', onMove);
    window.addEventListener('mouseup', onUp);
  }, [sidebarWidth]);
  const [selectedPaths, setSelectedPaths] = useState<Set<string>>(() => new Set());
  const [documentIcons, setDocumentIcons] = useState<Record<string, string>>({});
  const [showTreeIndentGuides, setShowTreeIndentGuides] = useState<boolean>(
    () => loadUiTypographySettings().showTreeIndentGuides === true
  );

  useEffect(() => {
    const onTreeGuidesChanged = (e: Event) => {
      const detail = (e as CustomEvent<boolean>).detail;
      setShowTreeIndentGuides(detail === true);
    };
    window.addEventListener('sedge:tree-indent-guides-changed', onTreeGuidesChanged);
    return () => {
      window.removeEventListener('sedge:tree-indent-guides-changed', onTreeGuidesChanged);
    };
  }, []);

  const initialized = useWorkspaceStore((s) => s.initialized);
  const resolvedAppColorScheme = useWorkspaceStore((s) => s.resolvedAppColorScheme);
  const sidebarOpen = useWorkspaceStore((s) => s.sidebarOpen);
  const rootPath = useWorkspaceStore((s) => s.rootPath);
  const config = useWorkspaceStore((s) => s.config);
  const canRenameWorkspace = useWorkspaceStore((s) => s.canRenameWorkspace);
  const renameWorkspaceBlockReason = useWorkspaceStore((s) => s.renameWorkspaceBlockReason);
  const indexStatus = useWorkspaceStore((s) => s.indexStatus);
  const workspaceStorageKey = config?.workspaceId?.trim() || rootPath || 'default';

  // 按工作空间 UUID 加载并实时同步文档自定义图标（改名或移动文件夹时天然保留）
  useEffect(() => {
    const storageKey = `sedge_doc_icons_v1:${workspaceStorageKey}`;
    try {
      const raw = window.localStorage.getItem(storageKey);
      if (raw) {
        const parsed = JSON.parse(raw) as Record<string, string>;
        if (parsed && typeof parsed === 'object') setDocumentIcons(parsed);
      } else {
        setDocumentIcons({});
      }
    } catch {
      setDocumentIcons({});
    }
    const onDocIconChanged = (e: Event) => {
      const detail = (
        e as CustomEvent<{ relativePath?: string; icon?: string; source?: string }>
      ).detail;
      if (!detail?.relativePath) return;
      const rel = detail.relativePath;
      const nextIcon = detail.icon?.trim() ?? '';
      setDocumentIcons((prev) => {
        const next = { ...prev };
        if (nextIcon) {
          next[rel] = nextIcon;
        } else {
          delete next[rel];
        }
        try {
          window.localStorage.setItem(storageKey, JSON.stringify(next));
        } catch {
          // ignore
        }
        return next;
      });

      // 从侧边栏修改未在当前编辑面板挂载的文档图标时，直接无损写回磁盘文件（覆盖全部 5 种格式）
      if (detail.source === 'sidebar' && rootPath) {
        const lower = rel.toLowerCase();
        const isMd = lower.endsWith('.md');
        const isTopLevelJson =
          lower.endsWith('.doc.json') ||
          lower.endsWith('.board.json') ||
          lower.endsWith('.mindmap.json');
        const isTable = lower.endsWith('.table');
        if (isMd || isTopLevelJson || isTable) {
          const storeState = useWorkspaceStore.getState();
          const isMountedInEditor =
            storeState.activeTabPath === rel || storeState.splitTabPath === rel;
          if (!isMountedInEditor) {
            const adapter = getPlatformAdapter();
            void (async () => {
              const rawDoc = await adapter.readDocumentText(rootPath, rel);
              let nextContent: string | null = null;
              if (isMd) {
                const { applyIconToMarkdownFrontmatter } = await import('@sedge/module-document');
                const updated = applyIconToMarkdownFrontmatter(rawDoc, nextIcon);
                if (updated !== rawDoc) nextContent = updated;
              } else if (isTopLevelJson) {
                const parsed = JSON.parse(rawDoc) as Record<string, unknown>;
                if (parsed && typeof parsed === 'object') {
                  if (nextIcon) {
                    parsed.icon = nextIcon;
                  } else {
                    delete parsed.icon;
                  }
                  parsed.updatedAt = new Date().toISOString();
                  nextContent = JSON.stringify(parsed, null, 2);
                }
              } else if (isTable) {
                const parsed = JSON.parse(rawDoc) as {
                  schema?: Record<string, unknown>;
                  records?: unknown[];
                };
                if (parsed && typeof parsed === 'object' && parsed.schema && typeof parsed.schema === 'object') {
                  if (nextIcon) {
                    parsed.schema.icon = nextIcon;
                  } else {
                    delete parsed.schema.icon;
                  }
                  parsed.schema.updatedAt = new Date().toISOString();
                  nextContent = JSON.stringify(parsed, null, 2);
                }
              }
              if (nextContent !== null) {
                await adapter.writeDocumentText(rootPath, rel, nextContent);
              }
            })().catch(() => {
              // ignore background icon persist failure
            });
          }
        }
      }
    };
    const onDocIconsMigrated = (e: Event) => {
      const detail = (e as CustomEvent<{ workspaceKey?: string; icons?: Record<string, string> }>).detail;
      if (detail?.workspaceKey !== workspaceStorageKey || !detail?.icons) return;
      setDocumentIcons(detail.icons);
    };
    window.addEventListener('sedge:doc-icon-changed', onDocIconChanged);
    window.addEventListener('sedge:doc-icons-migrated', onDocIconsMigrated);
    return () => {
      window.removeEventListener('sedge:doc-icon-changed', onDocIconChanged);
      window.removeEventListener('sedge:doc-icons-migrated', onDocIconsMigrated);
    };
  }, [workspaceStorageKey, rootPath]);

  // 冷启动及 SQLite 索引更新后，一次性同步全部 5 种已索引文档的图标（< 1ms，不扫描磁盘）
  useEffect(() => {
    if (!initialized || !rootPath) return;
    const adapter = getPlatformAdapter();
    if (!adapter.listDocumentIcons) return;
    let cancelled = false;
    const storageKey = `sedge_doc_icons_v1:${workspaceStorageKey}`;
    const isIndexedDocPath = (p: string): boolean => {
      const lower = p.toLowerCase();
      return (
        lower.endsWith('.md') ||
        lower.endsWith('.doc.json') ||
        lower.endsWith('.board.json') ||
        lower.endsWith('.mindmap.json') ||
        lower.endsWith('.table')
      );
    };
    void adapter
      .listDocumentIcons(rootPath)
      .then((indexedIcons) => {
        if (cancelled || !indexedIcons) return;
        setDocumentIcons((prev) => {
          let changed = false;
          const next: Record<string, string> = {};
          // 保留非文档节点（如文件夹）的本地图标
          for (const [k, v] of Object.entries(prev)) {
            if (!isIndexedDocPath(k)) {
              next[k] = v;
            }
          }
          // 若 SQLite 已有索引记录，以文件真值为准合并全部 5 种文档图标
          if ((indexStatus?.indexedDocumentCount ?? 0) > 0 || Object.keys(indexedIcons).length > 0) {
            for (const [k, v] of Object.entries(indexedIcons)) {
              const clean = v.trim();
              if (clean) next[k] = clean;
            }
          } else {
            // 索引尚未完成时暂保留本地缓存，避免冷启动瞬间闪烁
            Object.assign(next, prev);
          }
          const prevKeys = Object.keys(prev);
          const nextKeys = Object.keys(next);
          if (
            prevKeys.length !== nextKeys.length ||
            nextKeys.some((k) => prev[k] !== next[k])
          ) {
            changed = true;
          }
          if (!changed) return prev;
          try {
            window.localStorage.setItem(storageKey, JSON.stringify(next));
          } catch {
            // ignore
          }
          return next;
        });
      })
      .catch(() => {
        // ignore
      });
    return () => {
      cancelled = true;
    };
  }, [initialized, rootPath, workspaceStorageKey, indexStatus?.lastIndexedAtMs, indexStatus?.indexedDocumentCount]);
  const tree = useWorkspaceStore((s) => s.tree);
  const expandedFolders = useWorkspaceStore((s) => s.expandedFolders);

  const trashItems = useWorkspaceStore((s) => s.trashItems);
  const assets = useWorkspaceStore((s) => s.assets);
  const assetsLoading = useWorkspaceStore((s) => s.assetsLoading);
  const tabs = useWorkspaceStore((s) => s.tabs);
  const activeTabPath = useWorkspaceStore((s) => s.activeTabPath);
  const splitTabPath = useWorkspaceStore((s) => s.splitTabPath);
  const splitAnchorPath = useWorkspaceStore((s) => s.splitAnchorPath);
  const activePane = useWorkspaceStore((s) => s.activePane);
  const splitRatio = useWorkspaceStore((s) => s.splitRatio);
  const isViewingSplit = Boolean(
    splitTabPath && splitAnchorPath && activeTabPath === splitAnchorPath
  );
  const activeFolderPath = isFolderTabPath(activeTabPath)
    ? getFolderPathFromTabPath(activeTabPath!)
    : null;
  const splitContainerRef = useRef<HTMLDivElement | null>(null);
  const leftPaneRef = useRef<HTMLDivElement | null>(null);
  const [isDraggingSplit, setIsDraggingSplit] = useState(false);
  // 标签页 LRU 按需挂载保活：仅挂载当前可见窗格 + 最近访问的 4 个非目录标签，避免冷启动同步挂载全部后台编辑器
  const [mountedTabOrder, setMountedTabOrder] = useState<string[]>(() => {
    const initial: string[] = [];
    if (activeTabPath && !isFolderTabPath(activeTabPath)) initial.push(activeTabPath);
    if (splitTabPath && !isFolderTabPath(splitTabPath) && !initial.includes(splitTabPath)) {
      initial.push(splitTabPath);
    }
    return initial;
  });
  useEffect(() => {
    const openDocPaths = new Set(
      tabs.filter((t) => !t.isFolder).map((t) => t.relativePath)
    );
    setMountedTabOrder((prev) => {
      const next = prev.filter((p) => openDocPaths.has(p));
      const touch = (p: string | null) => {
        if (!p || isFolderTabPath(p) || !openDocPaths.has(p)) return;
        const idx = next.indexOf(p);
        if (idx >= 0) next.splice(idx, 1);
        next.push(p);
      };
      touch(splitTabPath);
      touch(activeTabPath);
      const MAX_MOUNTED_TABS = 4;
      while (next.length > MAX_MOUNTED_TABS) {
        const dropIdx = next.findIndex((p) => p !== activeTabPath && p !== splitTabPath);
        if (dropIdx < 0) break;
        next.splice(dropIdx, 1);
      }
      if (next.length === prev.length && next.every((v, i) => v === prev[i])) {
        return prev;
      }
      return next;
    });
  }, [tabs, activeTabPath, splitTabPath]);
  const mountedTabPathSet = useMemo(() => new Set(mountedTabOrder), [mountedTabOrder]);
  const initApp = useWorkspaceStore((s) => s.initApp);
  const knownWorkspaces = useWorkspaceStore((s) => s.knownWorkspaces);
  const pickAndOpenWorkspace = useWorkspaceStore((s) => s.pickAndOpenWorkspace);
  const switchWorkspace = useWorkspaceStore((s) => s.switchWorkspace);
  const removeKnownWorkspace = useWorkspaceStore((s) => s.removeKnownWorkspace);
  const restoreKnownWorkspace = useWorkspaceStore((s) => s.restoreKnownWorkspace);
  const reorderKnownWorkspaces = useWorkspaceStore((s) => s.reorderKnownWorkspaces);
  const syncSystemColorScheme = useWorkspaceStore((s) => s.syncSystemColorScheme);
  const setPreferredLinkFormat = useWorkspaceStore((s) => s.setPreferredLinkFormat);
  const renameWorkspace = useWorkspaceStore((s) => s.renameWorkspace);

  const [workspaceMenuOpen, setWorkspaceMenuOpen] = useState(false);
  const [workspaceSearch, setWorkspaceSearch] = useState('');
  const [draggingWorkspacePath, setDraggingWorkspacePath] = useState<string | null>(null);
  const [workspaceDropTarget, setWorkspaceDropTarget] = useState<{
    path: string;
    position: 'before' | 'after';
  } | null>(null);
  const workspaceSearchInputRef = useRef<HTMLInputElement | null>(null);
  const workspaceListRef = useRef<HTMLDivElement | null>(null);
  const suppressWorkspaceClickRef = useRef(false);

  const normalizeWsKey = (p: string) => p.trim().replace(/[\\/]+$/, '').toLowerCase();
  const formatMiddleEllipsisPath = (rawPath: string, maxLen = 22) => {
    const cleaned = rawPath.trim().replace(/[\\/]+$/, '');
    if (cleaned.length <= maxLen) return cleaned;
    const headLen = Math.max(4, Math.floor((maxLen - 1) * 0.42));
    const tailLen = Math.max(4, maxLen - 1 - headLen);
    return `${cleaned.slice(0, headLen)}…${cleaned.slice(-tailLen)}`;
  };

  const displayedWorkspaces = useMemo(() => {
    const list =
      knownWorkspaces.length > 0
        ? knownWorkspaces
        : rootPath
          ? [{ path: rootPath, name: config?.name ?? t('shell:app.defaultWorkspaceName'), lastOpenedAt: 0 }]
          : [];
    const q = workspaceSearch.trim().toLowerCase();
    if (!q) return list;
    return list.filter(
      (item) =>
        item.name.toLowerCase().includes(q) || item.path.toLowerCase().includes(q)
    );
  }, [knownWorkspaces, rootPath, config?.name, workspaceSearch, t]);

  const handleSelectWorkspace = useCallback(
    async (targetPath: string, targetName: string) => {
      setWorkspaceMenuOpen(false);
      setWorkspaceSearch('');
      if (rootPath && normalizeWsKey(rootPath) === normalizeWsKey(targetPath)) {
        return;
      }
      try {
        await switchWorkspace(targetPath);
        toast.success(t('shell:app.workspaceSwitched', { name: targetName }));
      } catch (err) {
        toast.error(
          t('shell:app.workspaceOpenFailed', { name: targetName, error: String(err) }),
          {
            action: {
              label: t('shell:app.removeFromList'),
              onClick: () => {
                removeKnownWorkspace(targetPath);
              },
            },
          }
        );
      }
    },
    [rootPath, switchWorkspace, removeKnownWorkspace, t]
  );

  const handleRemoveWorkspaceFromList = useCallback(
    (e: React.MouseEvent, targetPath: string) => {
      e.preventDefault();
      e.stopPropagation();
      const removed = removeKnownWorkspace(targetPath);
      if (!removed) return;
      toast.success(t('shell:app.workspaceRemoved', { name: removed.item.name }), {
        action: {
          label: t('common:actions.undo'),
          onClick: () => {
            restoreKnownWorkspace(removed.item, removed.index);
          },
        },
      });
    },
    [removeKnownWorkspace, restoreKnownWorkspace, t]
  );

  // 使用 Pointer Events 实现拖拽排序（兼容 Tauri WebView2 与 Radix DropdownMenu，避免 HTML5 DnD 被拦截）
  const handleWorkspaceRowPointerDown = useCallback(
    (e: React.PointerEvent<HTMLDivElement>, sourcePath: string, canDrag: boolean) => {
      if (!canDrag || e.button !== 0) return;
      const targetEl = e.target as HTMLElement | null;
      if (targetEl?.closest('button')) return;

      const startX = e.clientX;
      const startY = e.clientY;
      let started = false;
      let latestTarget: { path: string; position: 'before' | 'after' } | null = null;
      const sourceKey = normalizeWsKey(sourcePath);

      const computeTarget = (clientY: number) => {
        const container = workspaceListRef.current;
        if (!container) return null;
        const rows = Array.from(
          container.querySelectorAll<HTMLElement>('[data-workspace-item-path]')
        );
        if (rows.length === 0) return null;

        for (const row of rows) {
          const rect = row.getBoundingClientRect();
          if (clientY >= rect.top && clientY <= rect.bottom) {
            const path = row.dataset.workspaceItemPath;
            if (!path || normalizeWsKey(path) === sourceKey) return null;
            return {
              path,
              position: (clientY < rect.top + rect.height / 2 ? 'before' : 'after') as
                | 'before'
                | 'after',
            };
          }
        }

        const firstRow = rows[0]!;
        const lastRow = rows[rows.length - 1]!;
        if (clientY < firstRow.getBoundingClientRect().top) {
          const path = firstRow.dataset.workspaceItemPath;
          return path && normalizeWsKey(path) !== sourceKey
            ? { path, position: 'before' as const }
            : null;
        }
        if (clientY > lastRow.getBoundingClientRect().bottom) {
          const path = lastRow.dataset.workspaceItemPath;
          return path && normalizeWsKey(path) !== sourceKey
            ? { path, position: 'after' as const }
            : null;
        }
        return null;
      };

      const onPointerMove = (moveEvent: PointerEvent) => {
        if (!started) {
          const dx = moveEvent.clientX - startX;
          const dy = moveEvent.clientY - startY;
          if (Math.hypot(dx, dy) < 4) return;
          started = true;
          suppressWorkspaceClickRef.current = true;
          setDraggingWorkspacePath(sourcePath);
          document.body.style.cursor = 'grabbing';
        }
        moveEvent.preventDefault();
        const nextTarget = computeTarget(moveEvent.clientY);
        latestTarget = nextTarget;
        setWorkspaceDropTarget((prev) => {
          if (!nextTarget) return prev === null ? prev : null;
          if (prev && prev.path === nextTarget.path && prev.position === nextTarget.position) {
            return prev;
          }
          return nextTarget;
        });
      };

      const cleanup = () => {
        window.removeEventListener('pointermove', onPointerMove);
        window.removeEventListener('pointerup', onPointerUp);
        window.removeEventListener('pointercancel', onPointerCancel);
        document.body.style.cursor = '';
        setDraggingWorkspacePath(null);
        setWorkspaceDropTarget(null);
        if (started) {
          window.setTimeout(() => {
            suppressWorkspaceClickRef.current = false;
          }, 0);
        }
      };

      const onPointerUp = () => {
        if (started && latestTarget && normalizeWsKey(latestTarget.path) !== sourceKey) {
          reorderKnownWorkspaces(sourcePath, latestTarget.path, latestTarget.position);
        }
        cleanup();
      };

      const onPointerCancel = () => {
        cleanup();
      };

      window.addEventListener('pointermove', onPointerMove);
      window.addEventListener('pointerup', onPointerUp);
      window.addEventListener('pointercancel', onPointerCancel);
    },
    [reorderKnownWorkspaces]
  );
  const toggleSidebar = useWorkspaceStore((s) => s.toggleSidebar);
  const toggleFolder = useWorkspaceStore((s) => s.toggleFolder);
  const collapseAllFolders = useWorkspaceStore((s) => s.collapseAllFolders);
  const openDocument = useWorkspaceStore((s) => s.openDocument);
  const openFolder = useWorkspaceStore((s) => s.openFolder);
  const handleSelectFolder = useCallback(
    (folder: string) => openFolder(folder, { preview: true }),
    [openFolder]
  );
  const selectTab = useWorkspaceStore((s) => s.selectTab);
  const closeTab = useWorkspaceStore((s) => s.closeTab);
  const closeOtherTabs = useWorkspaceStore((s) => s.closeOtherTabs);
  const togglePinTab = useWorkspaceStore((s) => s.togglePinTab);
  const promotePreviewTab = useWorkspaceStore((s) => s.promotePreviewTab);
  const reorderTabs = useWorkspaceStore((s) => s.reorderTabs);
  const closeSplitPane = useWorkspaceStore((s) => s.closeSplitPane);
  const setActivePane = useWorkspaceStore((s) => s.setActivePane);
  const setSplitRatio = useWorkspaceStore((s) => s.setSplitRatio);
  const swapSplitPanes = useWorkspaceStore((s) => s.swapSplitPanes);
  const saveDocumentNow = useWorkspaceStore((s) => s.saveDocumentNow);
  const flushAllDirtyDocuments = useWorkspaceStore((s) => s.flushAllDirtyDocuments);
  const createDocument = useWorkspaceStore((s) => s.createDocument);
  const createFolder = useWorkspaceStore((s) => s.createFolder);
  const renameNode = useWorkspaceStore((s) => s.renameNode);
  const moveNode = useWorkspaceStore((s) => s.moveNode);
  const setDefaultTreeSort = useWorkspaceStore((s) => s.setDefaultTreeSort);
  const setFolderTreeSortOverride = useWorkspaceStore((s) => s.setFolderTreeSortOverride);
  const setTreeSortConfig = useWorkspaceStore((s) => s.setTreeSortConfig);
  const reorderTreeNode = useWorkspaceStore((s) => s.reorderTreeNode);
  const uploadAsset = useWorkspaceStore((s) => s.uploadAsset);

  const treeSortConfig = useMemo(
    () => normalizeTreeSortConfig(config?.treeSort),
    [config?.treeSort]
  );
  const globalSortPolicy = useMemo(
    () => resolveFolderSortPolicy(treeSortConfig, '').policy,
    [treeSortConfig]
  );

  const globalSortPresets: ReadonlyArray<{
    readonly mode: TreeSortMode;
    readonly direction: TreeSortDirection;
    readonly label: string;
  }> = [
    { mode: 'manual', direction: 'asc', label: t('shell:sort.manual') },
    { mode: 'name', direction: 'asc', label: t('shell:sort.nameAsc') },
    { mode: 'name', direction: 'desc', label: t('shell:sort.nameDesc') },
    { mode: 'updated', direction: 'desc', label: t('shell:sort.updatedDesc') },
    { mode: 'updated', direction: 'asc', label: t('shell:sort.updatedAsc') },
    { mode: 'created', direction: 'desc', label: t('shell:sort.createdDesc') },
    { mode: 'created', direction: 'asc', label: t('shell:sort.createdAsc') },
    { mode: 'kind', direction: 'asc', label: t('shell:sort.kindAsc') },
  ];

  const handleApplyGlobalSortPolicy = useCallback(
    (nextPolicy: TreeSortPolicy) => {
      void setDefaultTreeSort(nextPolicy).catch((e) => toast.error(String(e)));
    },
    [setDefaultTreeSort]
  );

  const handleApplyFolderSortPolicy = useCallback(
    (targetFolder: string, nextPolicy: TreeSortPolicy | null) => {
      if (!targetFolder) {
        if (nextPolicy) {
          void setDefaultTreeSort(nextPolicy).catch((e) => toast.error(String(e)));
        }
        return;
      }
      void setFolderTreeSortOverride(targetFolder, nextPolicy)
        .then(() => {
          if (nextPolicy === null) {
            toast.success(t('shell:sort.restoredFollowGlobal'));
          }
        })
        .catch((e) => toast.error(String(e)));
    },
    [setDefaultTreeSort, setFolderTreeSortOverride, t]
  );
  const trashNode = useWorkspaceStore((s) => s.trashNode);

  const allTreePaths = useMemo(() => {
    const paths: string[] = [];
    const collect = (list: readonly WorkspaceNode[]) => {
      for (const n of list) {
        paths.push(n.relativePath);
        if (n.children?.length) collect(n.children);
      }
    };
    collect(tree);
    return paths;
  }, [tree]);

  const pruneNestedPaths = useCallback((paths: readonly string[]) => {
    const unique = Array.from(new Set(paths)).sort((a, b) => a.length - b.length);
    const kept: string[] = [];
    for (const p of unique) {
      if (kept.some((ancestor) => p.startsWith(`${ancestor}/`))) continue;
      kept.push(p);
    }
    return kept;
  }, []);

  const batchTargetFolders = useMemo(() => {
    const selectedList = Array.from(selectedPaths);
    const folders: Array<{ path: string; name: string; depth: number }> = [];
    const collect = (list: readonly WorkspaceNode[], depth: number) => {
      for (const n of list) {
        if (n.nodeType === 'folder') {
          const blocked = selectedList.some(
            (sel) => n.relativePath === sel || n.relativePath.startsWith(`${sel}/`)
          );
          if (!blocked) {
            folders.push({ path: n.relativePath, name: n.name, depth });
          }
          if (n.children?.length) collect(n.children, depth + 1);
        }
      }
    };
    collect(tree, 0);
    return folders;
  }, [tree, selectedPaths]);

  const handleBatchMovePaths = useCallback(
    (paths: readonly string[], targetFolderPath: string) => {
      const topLevelPaths = pruneNestedPaths(paths);
      void (async () => {
        let count = 0;
        for (const p of topLevelPaths) {
          const parent = p.includes('/') ? p.slice(0, p.lastIndexOf('/')) : '';
          if (parent === targetFolderPath) continue;
          if (targetFolderPath === p || targetFolderPath.startsWith(`${p}/`)) continue;
          await moveNode(p, targetFolderPath);
          count += 1;
        }
        setSelectedPaths(new Set());
        setBatchMode(false);
        if (count > 0) {
          toast.success(
            t('shell:app.batchMoved', {
              count,
              target: targetFolderPath || t('shell:app.rootFolder'),
            })
          );
        }
      })().catch((e) => toast.error(String(e)));
    },
    [moveNode, pruneNestedPaths, t]
  );

  const handleBatchTrashPaths = useCallback(
    (paths: readonly string[]) => {
      const findNode = (
        list: readonly WorkspaceNode[],
        target: string
      ): WorkspaceNode | null => {
        for (const n of list) {
          if (n.relativePath === target) return n;
          if (n.children?.length) {
            const found = findNode(n.children, target);
            if (found) return found;
          }
        }
        return null;
      };
      const targets = pruneNestedPaths(paths)
        .map((p) => findNode(tree, p))
        .filter((n): n is WorkspaceNode => Boolean(n));
      void (async () => {
        let count = 0;
        for (const node of targets) {
          await trashNode(node);
          count += 1;
        }
        setSelectedPaths(new Set());
        setBatchMode(false);
        if (count > 0) {
          toast.success(t('shell:app.batchDeleted', { count }));
        }
      })().catch((e) => toast.error(String(e)));
    },
    [pruneNestedPaths, trashNode, tree, t]
  );

  const handleSelectAllPaths = useCallback(() => {
    setSelectedPaths(new Set(allTreePaths));
  }, [allTreePaths]);
  const restoreTrashItem = useWorkspaceStore((s) => s.restoreTrashItem);
  const permanentlyDeleteTrashItem = useWorkspaceStore((s) => s.permanentlyDeleteTrashItem);
  const refreshAssets = useWorkspaceStore((s) => s.refreshAssets);
  const importAssetsFromDialog = useWorkspaceStore((s) => s.importAssetsFromDialog);
  const deleteAssets = useWorkspaceStore((s) => s.deleteAssets);
  const resolveAssetUrl = useWorkspaceStore((s) => s.resolveAssetUrl);
  const rebuildSearchIndex = useWorkspaceStore((s) => s.rebuildSearchIndex);

  const didInitRef = useRef(false);
  const importMdInputRef = useRef<HTMLInputElement | null>(null);
  const importFolderInputRef = useRef<HTMLInputElement | null>(null);
  const importXmlInputRef = useRef<HTMLInputElement | null>(null);
  const importJsonInputRef = useRef<HTMLInputElement | null>(null);
  const importCsvInputRef = useRef<HTMLInputElement | null>(null);
  const importTargetFolderRef = useRef('');

  const triggerImport = useCallback(
    (parentFolder: string, mode: 'markdown' | 'folder' | 'xml' | 'json' | 'csv') => {
      importTargetFolderRef.current = parentFolder;
      if (mode === 'markdown') importMdInputRef.current?.click();
      else if (mode === 'folder') importFolderInputRef.current?.click();
      else if (mode === 'xml') importXmlInputRef.current?.click();
      else if (mode === 'json') importJsonInputRef.current?.click();
      else if (mode === 'csv') importCsvInputRef.current?.click();
    },
    []
  );

  const stripExt = (name: string) =>
    name
      .replace(/\.(doc|board|mindmap)\.json$/i, '')
      .replace(/\.(md|markdown|txt|xml|opml|json|csv)$/i, '')
      .trim() || t('shell:app.untitledFallback');

  const handleImportMarkdownFiles = async (files: FileList | null) => {
    if (!files || files.length === 0) return;
    const baseFolder = importTargetFolderRef.current;
    let count = 0;
    for (const file of Array.from(files)) {
      const text = await file.text();
      await createDocument(baseFolder, 'markdown', stripExt(file.name), text);
      count += 1;
    }
    if (count > 0) toast.success(t('shell:app.importedMarkdown', { count }));
  };

  const handleImportFolder = async (files: FileList | null) => {
    if (!files || files.length === 0) return;
    const baseFolder = importTargetFolderRef.current;
    const ensuredFolders = new Set<string>();
    const ensureFolderPath = async (folderPath: string) => {
      if (!folderPath) return;
      const parts = folderPath.split('/').filter(Boolean);
      let current = baseFolder;
      for (const part of parts) {
        const next = current ? `${current}/${part}` : part;
        if (!ensuredFolders.has(next)) {
          try {
            await createFolder(current, part);
          } catch {
            // 目录已存在时忽略错误继续导入文件
          }
          ensuredFolders.add(next);
        }
        current = next;
      }
    };

    let count = 0;
    for (const file of Array.from(files)) {
      const lower = file.name.toLowerCase();
      if (
        !lower.endsWith('.md') &&
        !lower.endsWith('.markdown') &&
        !lower.endsWith('.txt') &&
        !lower.endsWith('.doc.json') &&
        !lower.endsWith('.board.json') &&
        !lower.endsWith('.mindmap.json')
      ) {
        continue;
      }
      const rel = ((file as File & { webkitRelativePath?: string }).webkitRelativePath || file.name).replace(/\\/g, '/');
      const parts = rel.split('/').filter(Boolean);
      parts.pop();
      const relFolder = parts.join('/');
      if (relFolder) await ensureFolderPath(relFolder);
      const targetFolder = baseFolder && relFolder ? `${baseFolder}/${relFolder}` : baseFolder || relFolder;
      const text = await file.text();
      const kind: ContentKind = lower.endsWith('.doc.json')
        ? 'document'
        : lower.endsWith('.board.json')
          ? 'board'
          : lower.endsWith('.mindmap.json')
            ? 'mindmap'
            : 'markdown';
      await createDocument(targetFolder, kind, stripExt(file.name), text);
      count += 1;
    }
    if (count > 0) {
      toast.success(t('shell:app.importedFromFolder', { count }));
    } else {
      toast.info(t('shell:app.noImportableFilesInFolder'));
    }
  };

  const handleImportXmlFiles = async (files: FileList | null) => {
    if (!files || files.length === 0) return;
    const baseFolder = importTargetFolderRef.current;
    let count = 0;
    for (const file of Array.from(files)) {
      const text = await file.text();
      const title = stripExt(file.name);
      const md = `# ${title}\n\n\`\`\`xml\n${text.trim()}\n\`\`\`\n`;
      await createDocument(baseFolder, 'markdown', title, md);
      count += 1;
    }
    if (count > 0) toast.success(t('shell:app.importedXml', { count }));
  };

  const handleImportJsonFiles = async (files: FileList | null) => {
    if (!files || files.length === 0) return;
    const baseFolder = importTargetFolderRef.current;
    let count = 0;
    for (const file of Array.from(files)) {
      const text = await file.text();
      const title = stripExt(file.name);
      let kind: ContentKind | null = null;
      try {
        const parsed = JSON.parse(text) as { format?: string };
        if (parsed.format === 'sedge-richtext') kind = 'document';
        else if (parsed.format === 'sedge-board') kind = 'board';
        else if (parsed.format === 'sedge-mindmap') kind = 'mindmap';
      } catch {
        // 非 JSON 或格式异常，降级为 Markdown 代码块
      }
      if (kind) {
        await createDocument(baseFolder, kind, title, text);
      } else {
        const md = `# ${title}\n\n\`\`\`json\n${text.trim()}\n\`\`\`\n`;
        await createDocument(baseFolder, 'markdown', title, md);
      }
      count += 1;
    }
    if (count > 0) toast.success(t('shell:app.importedJson', { count }));
  };

  const handleImportCsvFile = async (files: FileList | null) => {
    if (!files || files.length === 0) return;
    const baseFolder = importTargetFolderRef.current;
    const file = files[0]!;
    const text = await file.text();
    const title = stripExt(file.name);
    const {
      createEmptyDatabaseBundle,
      importCsvIntoDatabase,
      serializeDatabaseBundle,
    } = await import('@sedge/module-database');
    const { bundle, importedCount } = importCsvIntoDatabase(
      createEmptyDatabaseBundle(title),
      text
    );
    const content = serializeDatabaseBundle(bundle);
    await createDocument(baseFolder, 'database', title, content);
    toast.success(t('shell:app.importedCsvDatabase', { title, count: importedCount }));
  };
  useEffect(() => {
    if (didInitRef.current) return;
    didInitRef.current = true;
    applyUiTypographySettings(loadUiTypographySettings());
    void initApp().catch((err) => {
      toast.error(t('shell:app.initWorkspaceFailed', { error: String(err) }));
    });
  }, [initApp, t]);

  useEffect(() => {
    const onCountdownFinished = (e: Event) => {
      const detail = (e as CustomEvent<{ id?: string; title?: string; message?: string }>).detail;
      if (!detail?.title) return;
      toast.info(detail.title, {
        toasterId: 'sedge-countdown',
        id: `countdown:${detail.id ?? Date.now()}`,
        description: detail.message,
        duration: Infinity,
        closeButton: true,
      });
    };
    window.addEventListener('sedge:countdown-finished', onCountdownFinished);
    return () => window.removeEventListener('sedge:countdown-finished', onCountdownFinished);
  }, []);

  useEffect(() => {
    document.documentElement.dataset.appTheme = resolvedAppColorScheme;
    const ua = typeof navigator !== 'undefined' ? navigator.userAgent : '';
    const plat = typeof navigator !== 'undefined' ? navigator.platform || ua : '';
    if (isTauriRuntime()) {
      if (/mac/i.test(plat)) {
        document.documentElement.dataset.platform = 'macos';
      } else if (/win/i.test(plat)) {
        document.documentElement.dataset.platform = 'windows';
      } else if (/linux/i.test(ua) && !/android/i.test(ua)) {
        document.documentElement.dataset.platform = 'linux';
      }
      void import('@tauri-apps/api/window')
        .then(({ getCurrentWindow }) => getCurrentWindow().setTheme(resolvedAppColorScheme))
        .catch(() => undefined);
      void import('@tauri-apps/api/core')
        .then(({ invoke }) =>
          invoke('set_window_vibrancy_theme', {
            dark: resolvedAppColorScheme === 'dark',
          })
        )
        .catch(() => undefined);
    } else {
      document.documentElement.dataset.platform = 'web';
    }
  }, [resolvedAppColorScheme]);

  useEffect(() => {
    if (!window.matchMedia) return;
    const mq = window.matchMedia('(prefers-color-scheme: dark)');
    const handler = () => syncSystemColorScheme();
    mq.addEventListener('change', handler);
    return () => mq.removeEventListener('change', handler);
  }, [syncSystemColorScheme]);

  // 全局监听滚动，给当前滚动的 .sedge-scroll 容器标记 data-scrolling="true"（停滚 900ms 自动淡出）
  useEffect(() => {
    const timers = new WeakMap<HTMLElement, number>();
    const onScrollCapture = (e: Event) => {
      const target = e.target;
      if (!(target instanceof HTMLElement)) return;
      if (!target.classList.contains('sedge-scroll')) return;
      if (target.dataset.scrolling !== 'true') {
        target.dataset.scrolling = 'true';
      }
      const prevTimer = timers.get(target);
      if (prevTimer !== undefined) window.clearTimeout(prevTimer);
      const nextTimer = window.setTimeout(() => {
        delete target.dataset.scrolling;
        timers.delete(target);
      }, 900);
      timers.set(target, nextTimer);
    };
    window.addEventListener('scroll', onScrollCapture, { capture: true, passive: true });
    return () => {
      window.removeEventListener('scroll', onScrollCapture, { capture: true });
    };
  }, []);

  // 桌面端原生体验：禁止界面非输入区弹出浏览器/系统默认右键菜单（保留自定义菜单与表单输入框粘贴菜单）
  useEffect(() => {
    const onGlobalContextMenu = (e: MouseEvent) => {
      if (e.defaultPrevented) return;
      const target = e.target as HTMLElement | null;
      if (
        target &&
        (target.tagName === 'INPUT' ||
          target.tagName === 'TEXTAREA' ||
          target.isContentEditable)
      ) {
        return;
      }
      e.preventDefault();
    };
    window.addEventListener('contextmenu', onGlobalContextMenu);
    return () => window.removeEventListener('contextmenu', onGlobalContextMenu);
  }, []);

  // 窗口关闭前立即刷盘未保存修改（Tauri 运行时拦截关闭等待异步落盘完成）
  const [forceCloseConfirmOpen, setForceCloseConfirmOpen] = useState(false);
  const forceCloseActionRef = useRef<(() => void) | null>(null);

  useEffect(() => {
    const onBeforeUnload = () => {
      void flushAllDirtyDocuments();
    };
    window.addEventListener('beforeunload', onBeforeUnload);

    let disposed = false;
    let unlistenClose: (() => void) | undefined;
    if (isTauriRuntime()) {
      void import('@tauri-apps/api/window').then(({ getCurrentWindow }) => {
        if (disposed) return;
        const win = getCurrentWindow();
        let allowNextClose = false;
        void win
          .onCloseRequested((event) => {
            if (allowNextClose) return;
            const hasDirty = useWorkspaceStore.getState().tabs.some((t) => t.isDirty);
            if (!hasDirty) return;
            event.preventDefault();
            void flushAllDirtyDocuments().then((allOk) => {
              if (allOk) {
                allowNextClose = true;
                void win.close();
              } else {
                forceCloseActionRef.current = () => {
                  allowNextClose = true;
                  void win.close();
                };
                setForceCloseConfirmOpen(true);
              }
            });
          })
          .then((unlisten) => {
            if (disposed) unlisten();
            else unlistenClose = unlisten;
          });
      });
    }

    return () => {
      disposed = true;
      window.removeEventListener('beforeunload', onBeforeUnload);
      if (unlistenClose) unlistenClose();
    };
  }, [flushAllDirtyDocuments]);

  // 集中快捷键监听（支持自定义快捷键实时生效）
  const [effectiveShortcuts, setEffectiveShortcuts] = useState<Record<ShortcutActionId, string>>(
    () => getEffectiveShortcuts(),
  );

  useEffect(() => {
    const sync = () => setEffectiveShortcuts(getEffectiveShortcuts());
    window.addEventListener(SHORTCUTS_CHANGED_EVENT, sync);
    return () => window.removeEventListener(SHORTCUTS_CHANGED_EVENT, sync);
  }, []);

  useEffect(() => {
    const onKeyDown = (e: KeyboardEvent) => {
      // 快捷键录制期间或 IME 组合输入期间暂停全局快捷键触发
      if (
        (window as unknown as { __sedgeRecordingShortcut?: boolean }).__sedgeRecordingShortcut ||
        e.isComposing ||
        e.keyCode === 229
      ) {
        return;
      }

      const targetEl = e.target as HTMLElement | null;
      const isEditingInput = Boolean(
        targetEl &&
          (targetEl.tagName === 'INPUT' ||
            targetEl.tagName === 'TEXTAREA' ||
            targetEl.isContentEditable)
      );
      const hasModalOpen =
        settingsOpen ||
        searchOpen ||
        trashOpen ||
        syncBackupOpen ||
        renameWorkspaceOpen ||
        assetDialogState.open;

      const matchesOther = (combo: string, except: ShortcutActionId) =>
        (Object.entries(effectiveShortcuts) as Array<[ShortcutActionId, string]>).some(
          ([id, c]) => id !== except && c === combo,
        );

      // 无 Ctrl/Cmd 修饰的自定义功能键/Alt 快捷键在输入框内不劫持焦点
      const safeMatch = (combo: string): boolean => {
        if (!matchesShortcut(e, combo)) return false;
        if (isEditingInput && !combo.toLowerCase().includes('mod')) return false;
        return true;
      };

      const isSearchAlias =
        (matchesShortcut(e, 'mod+p') && !matchesOther('mod+p', 'search')) ||
        (matchesShortcut(e, 'mod+shift+f') && !matchesOther('mod+shift+f', 'search'));

      if (safeMatch(effectiveShortcuts.search) || isSearchAlias) {
        e.preventDefault();
        setSearchOpen((v) => !v);
      } else if (safeMatch(effectiveShortcuts.openSettings)) {
        e.preventDefault();
        setSettingsOpen((v) => !v);
      } else if (hasModalOpen) {
        // 弹窗打开期间屏蔽后台工作区操作快捷键（如新建、关标签、切标签、保存）
        return;
      } else if (safeMatch(effectiveShortcuts.toggleSidebar)) {
        e.preventDefault();
        toggleSidebar();
      } else if (safeMatch(effectiveShortcuts.newNote)) {
        e.preventDefault();
        void createDocument('', 'markdown', t('common:untitled.markdown')).then(() => {
          toast.success(t('shell:app.noteCreated'));
        });
      } else if (safeMatch(effectiveShortcuts.closeTab)) {
        const state = useWorkspaceStore.getState();
        const targetClosePath =
          state.activePane === 'right' && state.splitTabPath
            ? state.splitTabPath
            : activeTabPath;
        if (targetClosePath) {
          e.preventDefault();
          void closeTab(targetClosePath);
        }
      } else if (safeMatch(effectiveShortcuts.nextTab)) {
        if (tabs.length > 1 && activeTabPath) {
          e.preventDefault();
          const idx = tabs.findIndex((t) => t.relativePath === activeTabPath);
          if (idx >= 0) {
            const nextTab = tabs[(idx + 1) % tabs.length];
            if (nextTab) selectTab(nextTab.relativePath);
          }
        }
      } else if (safeMatch(effectiveShortcuts.prevTab)) {
        if (tabs.length > 1 && activeTabPath) {
          e.preventDefault();
          const idx = tabs.findIndex((t) => t.relativePath === activeTabPath);
          if (idx >= 0) {
            const nextTab = tabs[(idx - 1 + tabs.length) % tabs.length];
            if (nextTab) selectTab(nextTab.relativePath);
          }
        }
      } else if (safeMatch(effectiveShortcuts.save)) {
        e.preventDefault();
        const state = useWorkspaceStore.getState();
        const targetSavePath =
          state.activePane === 'right' && state.splitTabPath
            ? state.splitTabPath
            : activeTabPath;
        if (targetSavePath && !isFolderTabPath(targetSavePath)) {
          void saveDocumentNow(targetSavePath).then((ok) => {
            if (ok) toast.success(t('shell:titleBar.saved'));
          });
        }
      }
    };
    window.addEventListener('keydown', onKeyDown);
    return () => window.removeEventListener('keydown', onKeyDown);
  }, [
    activeTabPath,
    assetDialogState.open,
    closeTab,
    createDocument,
    effectiveShortcuts,
    renameWorkspaceOpen,
    saveDocumentNow,
    searchOpen,
    selectTab,
    settingsOpen,
    syncBackupOpen,
    tabs,
    toggleSidebar,
    trashOpen,
  ]);

  // 批量管理模式下支持 Ctrl/Cmd + A 全选侧边栏目录树项目
  useEffect(() => {
    if (!batchMode) return;
    const onBatchKeyDown = (e: KeyboardEvent) => {
      if ((window as unknown as { __sedgeRecordingShortcut?: boolean }).__sedgeRecordingShortcut) {
        return;
      }
      if (searchOpen || settingsOpen || trashOpen || renameWorkspaceOpen || assetDialogState.open) {
        return;
      }
      if ((e.ctrlKey || e.metaKey) && !e.altKey && !e.shiftKey && e.key.toLowerCase() === 'a') {
        const target = e.target as HTMLElement | null;
        const active = document.activeElement as HTMLElement | null;
        const isEditable = (el: HTMLElement | null): boolean => {
          if (!el) return false;
          const tag = el.tagName;
          if (tag === 'INPUT' || tag === 'TEXTAREA' || tag === 'SELECT') return true;
          if (el.isContentEditable) return true;
          return Boolean(el.closest('[contenteditable="true"], .ProseMirror, .cm-content'));
        };
        if (isEditable(target) || isEditable(active)) {
          return;
        }
        e.preventDefault();
        handleSelectAllPaths();
      }
    };
    window.addEventListener('keydown', onBatchKeyDown);
    return () => window.removeEventListener('keydown', onBatchKeyDown);
  }, [
    assetDialogState.open,
    batchMode,
    handleSelectAllPaths,
    renameWorkspaceOpen,
    searchOpen,
    settingsOpen,
    trashOpen,
  ]);




  const handleOpenAssetPicker = (onSelect: (assetSubPath: string, fileName: string) => void) => {
    void (async () => {
      try {
        const picked = await getPlatformAdapter().pickAssetFilesDialog();
        if (!picked || picked.length === 0) return;
        for (const item of picked) {
          const savedSubPath = await uploadAsset({
            fileName: item.fileName,
            mimeType: item.mimeType,
            bytesBase64: item.bytesBase64,
          });
          onSelect(savedSubPath, item.fileName);
        }
        toast.success(t('shell:app.assetsInserted', { count: picked.length }));
      } catch (err) {
        toast.error(t('shell:app.importAssetsFailed', { error: String(err) }));
      }
    })();
  };

  // 监听 Tauri 原生文件拖放事件，广播逻辑像素坐标给附件面板等投放区域
  useEffect(() => {
    if (!isTauriRuntime()) return;
    let disposed = false;
    let unlisten: (() => void) | undefined;
    void import('@tauri-apps/api/window')
      .then(({ getCurrentWindow }) =>
        getCurrentWindow().onDragDropEvent((event) => {
          const dpr = window.devicePixelRatio || 1;
          const payload = event.payload;
          if (payload.type === 'leave') {
            window.dispatchEvent(
              new CustomEvent('sedge://native-file-drag', {
                detail: { phase: 'leave', x: -1, y: -1 },
              })
            );
            return;
          }
          const x = payload.position.x / dpr;
          const y = payload.position.y / dpr;
          const paths = 'paths' in payload ? payload.paths : undefined;
          window.dispatchEvent(
            new CustomEvent('sedge://native-file-drag', {
              detail: { phase: payload.type, x, y, paths },
            })
          );
        })
      )
      .then((fn) => {
        if (disposed) {
          fn();
        } else {
          unlisten = fn;
        }
      })
      .catch(() => undefined);

    return () => {
      disposed = true;
      unlisten?.();
    };
  }, []);

  // 处理来自附件面板拖放命中的本地文件直接归集（零 base64 开销）
  useEffect(() => {
    const onImportDropped = (e: Event) => {
      const custom = e as CustomEvent<{
        paths?: string[];
        onSelect?: (assetSubPath: string, fileName: string) => void;
      }>;
      const paths = custom.detail?.paths;
      const onSelect = custom.detail?.onSelect;
      if (!paths || paths.length === 0 || !onSelect) return;
      if (!rootPath) {
        toast.error(t('shell:app.workspaceNotInitialized'));
        return;
      }
      if (!isTauriRuntime()) return;
      void (async () => {
        try {
          const { invoke } = await import('@tauri-apps/api/core');
          const savedList = await invoke<
            Array<{ assetPath: string; fileName: string; mimeType: string; sizeBytes: number }>
          >('import_local_assets', { rootPath, filePaths: paths });
          if (savedList.length === 0) return;
          for (const saved of savedList) {
            onSelect(saved.assetPath, saved.fileName);
          }
          void refreshAssets();
          toast.success(t('shell:app.droppedAssetsImported', { count: savedList.length }));
        } catch (err) {
          toast.error(t('shell:app.importDroppedAssetsFailed', { error: String(err) }));
        }
      })();
    };
    window.addEventListener('sedge://import-dropped-assets', onImportDropped);
    return () => {
      window.removeEventListener('sedge://import-dropped-assets', onImportDropped);
    };
  }, [rootPath, refreshAssets, t]);

  // 处理来自附件面板 Ctrl+V / Cmd+V 粘贴的剪贴板截图或文件并自动归集
  useEffect(() => {
    const fileToBase64 = (file: File): Promise<string> =>
      new Promise((resolve, reject) => {
        const reader = new FileReader();
        reader.onload = () => {
          const result = typeof reader.result === 'string' ? reader.result : '';
          const commaIdx = result.indexOf(',');
          resolve(commaIdx >= 0 ? result.slice(commaIdx + 1) : result);
        };
        reader.onerror = () =>
          reject(reader.error ?? new Error(t('shell:app.readClipboardFileFailed')));
        reader.readAsDataURL(file);
      });

    const onImportPasted = (e: Event) => {
      const custom = e as CustomEvent<{
        files?: File[];
        paths?: string[];
        onSelect?: (assetSubPath: string, fileName: string) => void;
      }>;
      const files = custom.detail?.files;
      const paths = custom.detail?.paths;
      const onSelect = custom.detail?.onSelect;
      if (((!files || files.length === 0) && (!paths || paths.length === 0)) || !onSelect) return;
      if (!rootPath) {
        toast.error(t('shell:app.workspaceNotInitialized'));
        return;
      }
      void (async () => {
        try {
          let importedCount = 0;
          if (paths && paths.length > 0 && isTauriRuntime()) {
            const { invoke } = await import('@tauri-apps/api/core');
            const savedList = await invoke<
              Array<{ assetPath: string; fileName: string; mimeType: string; sizeBytes: number }>
            >('import_local_assets', { rootPath, filePaths: paths });
            for (const saved of savedList) {
              onSelect(saved.assetPath, saved.fileName);
              importedCount += 1;
            }
          } else if (files && files.length > 0) {
            for (const file of files) {
              const bytesBase64 = await fileToBase64(file);
              const savedSubPath = await uploadAsset({
                fileName: file.name,
                mimeType: file.type || 'application/octet-stream',
                bytesBase64,
              });
              onSelect(savedSubPath, file.name);
              importedCount += 1;
            }
          }
          if (importedCount > 0) {
            void refreshAssets();
            toast.success(t('shell:app.pastedAssetsImported', { count: importedCount }));
          }
        } catch (err) {
          toast.error(t('shell:app.pasteAssetsFailed', { error: String(err) }));
        }
      })();
    };

    window.addEventListener('sedge://import-pasted-assets', onImportPasted);
    return () => {
      window.removeEventListener('sedge://import-pasted-assets', onImportPasted);
    };
  }, [rootPath, uploadAsset, refreshAssets, t]);

  const handleOpenAssetManager = () => {
    assetPickCallbackRef.current = null;
    setAssetDialogState({ open: true, mode: 'manager' });
  };

  const handleSearch = useCallback(
    async (keyword: string, kinds: ContentKind[]) => {
      if (!rootPath) return [];
      return getPlatformAdapter().searchWorkspace(rootPath, {
        keyword,
        contentKinds: kinds,
        limit: 40,
      });
    },
    [rootPath]
  );

  const handleRebuildIndex = async () => {
    try {
      await rebuildSearchIndex();
      toast.success(t('shell:app.rebuildIndexSuccess'));
    } catch (err) {
      toast.error(t('shell:app.rebuildIndexFailed', { error: String(err) }));
    }
  };

  const handleCreateFolderInline = useCallback(
    async (parentFolder: string) => {
      const EMPTY_NODES: readonly WorkspaceNode[] = [];
      const findChildren = (
        list: readonly WorkspaceNode[],
        target: string
      ): readonly WorkspaceNode[] => {
        if (!target) return list;
        for (const n of list) {
          if (n.nodeType === 'folder') {
            if (n.relativePath === target) return n.children ?? [];
            if (n.children?.length) {
              const found = findChildren(n.children, target);
              if (found !== EMPTY_NODES) return found;
            }
          }
        }
        return EMPTY_NODES;
      };
      const siblings = findChildren(tree, parentFolder);
      const existingNames = new Set(siblings.map((n) => n.name.toLowerCase()));
      const baseFolderName = t('shell:app.untitledFolder');
      let candidateName = baseFolderName;
      if (existingNames.has(candidateName.toLowerCase())) {
        let seq = 2;
        while (existingNames.has(`${baseFolderName} (${seq})`.toLowerCase())) {
          seq += 1;
        }
        candidateName = `${baseFolderName} (${seq})`;
      }
      try {
        const created = await createFolder(parentFolder, candidateName);
        setAutoRenamePath(created.relativePath);
      } catch (err) {
        toast.error(String(err));
      }
    },
    [createFolder, tree, t]
  );

  const isMacDesktop =
    isTauriRuntime() &&
    typeof navigator !== 'undefined' &&
    /mac/i.test(navigator.platform || navigator.userAgent);

  return (
    <TooltipProvider>
      <div className="sedge-app-shell sedge-sidebar-glass flex h-screen w-screen flex-row overflow-hidden text-[var(--fg-primary)]">
        {/* 全高通顶可折叠毛玻璃侧边栏（与顶部工具栏共享同一底色） */}
        {sidebarOpen && (
          <aside
            ref={sidebarAsideRef}
            style={{ width: `${sidebarWidth}px` }}
            className="sedge-sidebar-surface relative flex shrink-0 flex-col bg-transparent"
          >
            {/* 侧栏最顶部一行（与右侧窗口顶栏 h-10 齐平，支持拖拽窗口，左对齐空间名放置收起侧栏与全局搜索按钮） */}
            <div
              data-tauri-drag-region
              className={`flex h-10 shrink-0 items-center justify-start gap-1 pr-2 ${
                isMacDesktop ? 'pl-[78px]' : 'pl-[14px]'
              }`}
            >
              <Button
                variant="ghost"
                size="icon"
                onClick={toggleSidebar}
                title={t('shell:app.collapseSidebarWithShortcut')}
                aria-label={t('shell:titleBar.collapseSidebar')}
              >
                <PanelLeft className="h-4 w-4 text-[var(--sidebar-icon)]" strokeWidth={1.75} />
              </Button>
              <Button
                variant="ghost"
                size="icon"
                onClick={() => setSearchOpen(true)}
                title={t('shell:app.quickSearchWithShortcut')}
                aria-label={t('shell:app.searchWorkspaceAria')}
              >
                <Search className="h-4 w-4 text-[var(--sidebar-icon)]" strokeWidth={1.75} />
              </Button>
              <SaveStatusIndicator />
            </div>

            {/* 侧栏第二行：空间切换 + 更多操作 + 新建 */}
            <div className="group/ws-header flex h-10 shrink-0 items-center justify-between gap-1 px-2">
              <DropdownMenu
                open={workspaceMenuOpen}
                onOpenChange={(open) => {
                  setWorkspaceMenuOpen(open);
                  if (!open) {
                    setWorkspaceSearch('');
                    setDraggingWorkspacePath(null);
                    setWorkspaceDropTarget(null);
                  }
                }}
              >
                <ContextMenu>
                  <ContextMenuTrigger asChild>
                    <DropdownMenuTrigger asChild>
                      <button
                        type="button"
                        title={config?.name ?? t('shell:app.defaultWorkspaceName')}
                        className="flex min-w-0 flex-1 items-center gap-1 rounded-md py-1 pl-[13px] pr-1.5 text-left outline-none transition-colors hover:bg-[var(--bg-hover)] focus-visible:ring-1 focus-visible:ring-[var(--accent)] cursor-pointer"
                      >
                        <span className="min-w-0 truncate text-[0.875rem] font-semibold tracking-tight text-[var(--fg-primary)]">
                          {config?.name ?? t('shell:app.defaultWorkspaceName')}
                        </span>
                        <ChevronDown className="h-3.5 w-3.5 shrink-0 text-[var(--fg-muted)]" />
                      </button>
                    </DropdownMenuTrigger>
                  </ContextMenuTrigger>

                    <ContextMenuContent className="w-52">
                    <ContextMenuSub>
                      <ContextMenuSubTrigger>
                        <FilePlus className="h-3.5 w-3.5 text-[var(--sidebar-icon)]" />
                        <span className="flex-1">{t('shell:app.newDocument')}</span>
                        <ChevronRight className="h-3.5 w-3.5 text-[var(--fg-muted)]" />
                      </ContextMenuSubTrigger>
                      <ContextMenuSubContent>
                        {ALL_KINDS.map((kind) => (
                          <ContextMenuItem
                            key={kind}
                            onSelect={() => {
                              void createDocument('', kind).then((n) =>
                                toast.success(
                                  t('shell:app.createdItemToast', {
                                    kind: t(`common:contentKinds.${kind}`, {
                                      defaultValue: CONTENT_KIND_META[kind].shortLabel,
                                    }),
                                    name: formatAutoUntitledDisplayName(n.name, n.relativePath),
                                  })
                                )
                              );
                            }}
                          >
                            <ContentKindIcon kind={kind} className="h-4 w-4 text-[var(--sidebar-icon)]" />
                            <span>
                              {t(`common:contentKinds.${kind}`, {
                                defaultValue: CONTENT_KIND_META[kind].label,
                              })}
                            </span>
                          </ContextMenuItem>
                        ))}
                      </ContextMenuSubContent>
                    </ContextMenuSub>

                    <ContextMenuItem
                      onSelect={() => {
                        void handleCreateFolderInline('');
                      }}
                    >
                      <FolderPlus className="h-4 w-4 text-[var(--sidebar-icon)]" />
                      {t('shell:app.newFolder')}
                    </ContextMenuItem>

                    <ContextMenuSeparator />

                    <ContextMenuItem
                      onSelect={() => {
                        setBatchMode((prev) => {
                          if (prev) setSelectedPaths(new Set());
                          return !prev;
                        });
                      }}
                    >
                      <CheckSquare className="h-3.5 w-3.5 text-[var(--sidebar-icon)]" />
                      {batchMode ? t('shell:app.exitBatchManage') : t('shell:app.batchManage')}
                    </ContextMenuItem>

                    <ContextMenuItem
                      onSelect={() => {
                        collapseAllFolders();
                        toast.success(t('shell:app.collapsedAllFoldersToast'));
                      }}
                    >
                      <ChevronsDownUp className="h-3.5 w-3.5 text-[var(--sidebar-icon)]" />
                      {t('shell:app.collapseAllFolders')}
                    </ContextMenuItem>

                    <ContextMenuItem
                      disabled={!canRenameWorkspace}
                      title={renameWorkspaceBlockReason ?? t('shell:app.renameWorkspaceTooltip')}
                      onSelect={() => {
                        if (!canRenameWorkspace) return;
                        setWorkspaceNameDraft(config?.name ?? t('shell:app.defaultWorkspaceName'));
                        setRenameWorkspaceOpen(true);
                      }}
                    >
                      <Pencil className="h-3.5 w-3.5 text-[var(--sidebar-icon)]" />
                      {t('common:actions.rename')}
                    </ContextMenuItem>

                    <ContextMenuSub>
                      <ContextMenuSubTrigger>
                        <ArrowUpDown className="h-3.5 w-3.5 text-[var(--sidebar-icon)]" />
                        <span className="flex-1">{t('shell:sort.sortBy')}</span>
                        <ChevronRight className="h-3.5 w-3.5 text-[var(--fg-muted)]" />
                      </ContextMenuSubTrigger>
                      <ContextMenuSubContent className="w-44">
                        {globalSortPresets.map((preset) => {
                          const isActive =
                            globalSortPolicy.mode === preset.mode &&
                            (preset.mode === 'manual' ||
                              globalSortPolicy.direction === preset.direction);
                          return (
                            <ContextMenuItem
                              key={`${preset.mode}-${preset.direction}`}
                              onSelect={() =>
                                handleApplyGlobalSortPolicy({
                                  mode: preset.mode,
                                  direction: preset.direction,
                                  foldersFirst:
                                    preset.mode === 'manual'
                                      ? false
                                      : (globalSortPolicy.foldersFirst ?? true),
                                })
                              }
                            >
                              <Check
                                className={`h-3.5 w-3.5 ${
                                  isActive ? 'opacity-100 text-[var(--accent)]' : 'opacity-0'
                                }`}
                              />
                              <span>{preset.label}</span>
                            </ContextMenuItem>
                          );
                        })}
                        {globalSortPolicy.mode !== 'manual' && (
                          <>
                            <ContextMenuSeparator />
                            <ContextMenuItem
                              onSelect={() =>
                                handleApplyGlobalSortPolicy({
                                  ...globalSortPolicy,
                                  foldersFirst: !(globalSortPolicy.foldersFirst !== false),
                                })
                              }
                            >
                              <Check
                                className={`h-3.5 w-3.5 ${
                                  globalSortPolicy.foldersFirst !== false
                                    ? 'opacity-100 text-[var(--accent)]'
                                    : 'opacity-0'
                                }`}
                              />
                              <span>{t('shell:sort.foldersFirst')}</span>
                            </ContextMenuItem>
                          </>
                        )}
                      </ContextMenuSubContent>
                    </ContextMenuSub>

                    <ContextMenuSeparator />

                    {isTauriRuntime() && (
                      <ContextMenuItem
                        onSelect={() => {
                          if (!rootPath) return;
                          void revealNodeInExplorer(rootPath, '').catch((e) =>
                            toast.error(String(e))
                          );
                        }}
                      >
                        <FolderOpen className="h-3.5 w-3.5 text-[var(--sidebar-icon)]" />
                        {getRevealInFileManagerLabel()}
                      </ContextMenuItem>
                    )}

                    <ContextMenuItem
                      onSelect={() => {
                        const adapter = getPlatformAdapter();
                        if (!rootPath || !adapter.exportVaultZip) {
                          toast.error(t('shell:app.exportZipUnsupported'));
                          return;
                        }
                        const runZipExport = async () => {
                          const safeName = (config?.name ?? 'Sedge')
                            .replace(/[\\/:*?"<>|]/g, '_')
                            .trim() || 'Sedge';
                          const stamp = new Date().toISOString().slice(0, 10);
                          const defaultName = `${safeName}-${stamp}.zip`;
                          let targetZipPath: string | undefined;
                          if (isTauriRuntime()) {
                            const picked = await pickSaveZipDialog(defaultName);
                            if (!picked) return;
                            targetZipPath = picked;
                          }
                          const exportToast = createExportToast(defaultName);
                          exportToast.start();
                          try {
                            await flushAllDirtyDocuments();
                            const res = await adapter.exportVaultZip!(rootPath, targetZipPath);
                            exportToast.success({ savedPath: res.outputPath });
                          } catch (e) {
                            exportToast.error(e, () => {
                              void runZipExport();
                            });
                          }
                        };
                        void runZipExport();
                      }}
                    >
                      <Archive className="h-3.5 w-3.5 text-[var(--sidebar-icon)]" />
                      {t('shell:app.exportAsZip')}
                    </ContextMenuItem>

                    <ContextMenuItem
                      onSelect={() => {
                        if (!rootPath) {
                          toast.error(t('shell:app.noWorkspacePath'));
                          return;
                        }
                        void navigator.clipboard
                          ?.writeText(rootPath)
                          .then(() => toast.success(t('shell:app.workspacePathCopied')))
                          .catch(() => toast.error(t('shell:app.copyPathFailed')));
                      }}
                    >
                      <Copy className="h-3.5 w-3.5 text-[var(--sidebar-icon)]" />
                      {t('shell:app.copyPath')}
                    </ContextMenuItem>
                  </ContextMenuContent>
                </ContextMenu>

                <DropdownMenuContent
                  align="start"
                  className="w-72 p-1.5"
                  onCloseAutoFocus={(e) => e.preventDefault()}
                >
                  {/* 顶部无边框背景直输搜索框 */}
                  <div className="flex items-center gap-2 border-b border-[var(--border-subtle)] px-2 pb-2 pt-1">
                    <Search className="h-3.5 w-3.5 shrink-0 text-[var(--fg-muted)]" />
                    <input
                      ref={workspaceSearchInputRef}
                      type="text"
                      value={workspaceSearch}
                      onChange={(e) => setWorkspaceSearch(e.target.value)}
                      onKeyDown={(e) => {
                        if (e.key === 'Escape') {
                          setWorkspaceMenuOpen(false);
                          return;
                        }
                        if (e.key === 'Enter' && displayedWorkspaces.length > 0) {
                          e.preventDefault();
                          const first = displayedWorkspaces[0]!;
                          void handleSelectWorkspace(first.path, first.name);
                          return;
                        }
                        e.stopPropagation();
                      }}
                      placeholder={t('shell:app.searchSpacesPlaceholder')}
                      aria-label={t('shell:app.searchSpacesAria')}
                      className="min-w-0 flex-1 bg-transparent text-xs text-[var(--fg-primary)] placeholder:text-[var(--fg-muted)]/75 outline-none"
                    />
                    {workspaceSearch && (
                      <button
                        type="button"
                        onClick={() => {
                          setWorkspaceSearch('');
                          workspaceSearchInputRef.current?.focus();
                        }}
                        aria-label={t('shell:app.clearSearchAria')}
                        className="flex h-4 w-4 shrink-0 items-center justify-center rounded text-[var(--fg-muted)] hover:bg-[var(--bg-hover)] hover:text-[var(--fg-primary)] cursor-pointer"
                      >
                        <X className="h-3 w-3" />
                      </button>
                    )}
                  </div>

                  {/* 空间列表（单行显示 + 路径中间省略 + 指针拖拽改顺序） */}
                  <div
                    ref={workspaceListRef}
                    className="sedge-scroll max-h-[220px] space-y-0.5 overflow-y-auto py-1"
                  >
                    {displayedWorkspaces.length === 0 ? (
                      <div className="px-2.5 py-4 text-center text-xs text-[var(--fg-muted)]">
                        {t('shell:app.noMatchingWorkspaces')}
                      </div>
                    ) : (
                      displayedWorkspaces.map((item) => {
                        const isActive =
                          Boolean(rootPath) &&
                          normalizeWsKey(item.path) === normalizeWsKey(rootPath);
                        const canDrag =
                          !workspaceSearch.trim() && displayedWorkspaces.length > 1;
                        const isDragging =
                          draggingWorkspacePath !== null &&
                          normalizeWsKey(draggingWorkspacePath) === normalizeWsKey(item.path);
                        const dropPos =
                          workspaceDropTarget &&
                          normalizeWsKey(workspaceDropTarget.path) === normalizeWsKey(item.path)
                            ? workspaceDropTarget.position
                            : null;

                        return (
                          <div
                            key={item.path}
                            role="menuitem"
                            tabIndex={0}
                            data-workspace-item-path={item.path}
                            title={`${item.name}\n${item.path}`}
                            onPointerDown={(e) =>
                              handleWorkspaceRowPointerDown(e, item.path, canDrag)
                            }
                            onClick={() => {
                              if (suppressWorkspaceClickRef.current) return;
                              void handleSelectWorkspace(item.path, item.name);
                            }}
                            onKeyDown={(e) => {
                              if (e.key === 'Enter' || e.key === ' ') {
                                e.preventDefault();
                                void handleSelectWorkspace(item.path, item.name);
                              }
                            }}
                            className={`group relative flex items-center gap-2 rounded-md px-2 py-1.5 text-sm transition-colors cursor-pointer select-none ${
                              isActive
                                ? 'bg-[var(--bg-hover)]/80 text-[var(--fg-primary)]'
                                : 'text-[var(--fg-primary)] hover:bg-[var(--bg-hover)]'
                            } ${isDragging ? 'opacity-45' : ''}`}
                          >
                            {dropPos === 'before' && (
                              <span
                                aria-hidden="true"
                                className="pointer-events-none absolute inset-x-2 -top-[1px] h-[2px] rounded-full bg-[var(--accent)]"
                              />
                            )}
                            {dropPos === 'after' && (
                              <span
                                aria-hidden="true"
                                className="pointer-events-none absolute inset-x-2 -bottom-[1px] h-[2px] rounded-full bg-[var(--accent)]"
                              />
                            )}

                            {canDrag && (
                              <GripVertical
                                aria-hidden="true"
                                className="h-3.5 w-3.5 shrink-0 text-[var(--fg-muted)]/45 transition-colors group-hover:text-[var(--fg-muted)] cursor-grab active:cursor-grabbing"
                              />
                            )}

                            <span className="max-w-[116px] shrink-0 truncate text-[13px] font-medium">
                              {item.name}
                            </span>

                            <span className="min-w-0 flex-1 truncate text-[11px] text-[var(--fg-muted)]">
                              {formatMiddleEllipsisPath(item.path)}
                            </span>

                            {isActive ? (
                              <Check className="h-3.5 w-3.5 shrink-0 text-[var(--accent)]" />
                            ) : (
                              <button
                                type="button"
                                title={t('shell:app.removeFromListTooltip')}
                                aria-label={t('shell:app.removeSpaceAria', { name: item.name })}
                                onClick={(e) => handleRemoveWorkspaceFromList(e, item.path)}
                                className="flex h-4 w-4 shrink-0 items-center justify-center rounded text-[var(--fg-muted)] opacity-0 transition-opacity hover:bg-[var(--bg-active)] hover:text-[var(--fg-primary)] group-hover:opacity-100 cursor-pointer"
                              >
                                <X className="h-3 w-3" />
                              </button>
                            )}
                          </div>
                        );
                      })
                    )}
                  </div>

                  {isTauriRuntime() ? (
                    <DropdownMenuItem
                      onSelect={() => {
                        setWorkspaceMenuOpen(false);
                        void pickAndOpenWorkspace();
                      }}
                    >
                      <Plus className="h-3.5 w-3.5 shrink-0 text-[var(--sidebar-icon)]" />
                      <span>{t('shell:app.addOrOpenSpace')}</span>
                    </DropdownMenuItem>
                  ) : (
                    <DropdownMenuItem disabled>
                      <FolderOpen className="h-3.5 w-3.5 shrink-0 text-[var(--sidebar-icon)]" />
                      <span>{t('shell:app.desktopMountLocalHint')}</span>
                    </DropdownMenuItem>
                  )}

                  <DropdownMenuSeparator />
                  <DropdownMenuItem
                    className="justify-between gap-3"
                    onSelect={handleOpenAssetManager}
                  >
                    <span className="flex min-w-0 items-center gap-2">
                      <Images className="h-3.5 w-3.5 shrink-0 text-[var(--sidebar-icon)]" />
                      <span className="truncate">{t('shell:app.assetLibrary')}</span>
                    </span>
                    <span className="shrink-0 text-[11px] tabular-nums text-[var(--fg-muted)]">
                      {assets.length}
                    </span>
                  </DropdownMenuItem>
                  <DropdownMenuItem onSelect={() => void handleRebuildIndex()}>
                    <RefreshCw className="h-3.5 w-3.5 shrink-0 text-[var(--sidebar-icon)]" />
                    <span>{t('shell:app.rebuildIndex')}</span>
                  </DropdownMenuItem>
                  <DropdownMenuItem
                    className="justify-between gap-3"
                    onSelect={() => setTrashOpen(true)}
                  >
                    <span className="flex min-w-0 items-center gap-2">
                      <Trash2 className="h-3.5 w-3.5 shrink-0 text-[var(--sidebar-icon)]" />
                      <span className="truncate">{t('shell:app.trash')}</span>
                    </span>
                    <span className="shrink-0 text-[11px] tabular-nums text-[var(--fg-muted)]">
                      {trashItems.length}
                    </span>
                  </DropdownMenuItem>
                </DropdownMenuContent>
              </DropdownMenu>

                <DropdownMenu>
                  <DropdownMenuTrigger asChild>
                    <button
                      type="button"
                      title={t('shell:app.moreActions')}
                      aria-label={t('shell:app.moreActions')}
                      className="flex h-6 w-6 shrink-0 items-center justify-center rounded-md text-[var(--sidebar-icon)] opacity-0 outline-none transition-[opacity,background-color] hover:bg-[var(--bg-hover)] active:bg-[var(--bg-active)] group-hover/ws-header:opacity-100 group-focus-within/ws-header:opacity-100 data-[state=open]:bg-[var(--bg-hover)] data-[state=open]:opacity-100 focus-visible:ring-1 focus-visible:ring-[var(--accent)] cursor-pointer"
                    >
                      <MoreHorizontal className="h-4 w-4" strokeWidth={1.75} />
                    </button>
                  </DropdownMenuTrigger>
                  <DropdownMenuContent
                    align="end"
                    className="w-52"
                    onCloseAutoFocus={(e) => e.preventDefault()}
                  >
                    <DropdownMenuItem
                      onSelect={() => {
                        setBatchMode((prev) => {
                          if (prev) setSelectedPaths(new Set());
                          return !prev;
                        });
                      }}
                    >
                      <CheckSquare className="h-3.5 w-3.5 shrink-0 text-[var(--sidebar-icon)]" />
                      <span>{batchMode ? t('shell:app.exitBatchManage') : t('shell:app.batchManage')}</span>
                    </DropdownMenuItem>

                    <DropdownMenuItem
                      onSelect={() => {
                        collapseAllFolders();
                        toast.success(t('shell:app.collapsedAllFoldersToast'));
                      }}
                    >
                      <ChevronsDownUp className="h-3.5 w-3.5 shrink-0 text-[var(--sidebar-icon)]" />
                      <span>{t('shell:app.collapseAllFolders')}</span>
                    </DropdownMenuItem>

                    <DropdownMenuSeparator />

                    <DropdownMenuItem
                      disabled={!canRenameWorkspace}
                      title={renameWorkspaceBlockReason ?? t('shell:app.renameWorkspaceTooltip')}
                      onSelect={() => {
                        if (!canRenameWorkspace) return;
                        setWorkspaceNameDraft(config?.name ?? t('shell:app.defaultWorkspaceName'));
                        setRenameWorkspaceOpen(true);
                      }}
                    >
                      <Pencil className="h-3.5 w-3.5 shrink-0 text-[var(--sidebar-icon)]" />
                      <span>{t('common:actions.rename')}</span>
                    </DropdownMenuItem>

                    <DropdownMenuSub>
                      <DropdownMenuSubTrigger>
                        <ArrowUpDown className="h-3.5 w-3.5 shrink-0 text-[var(--sidebar-icon)]" />
                        <span className="flex-1">{t('shell:sort.sortBy')}</span>
                        <ChevronRight className="h-3.5 w-3.5 text-[var(--fg-muted)]" />
                      </DropdownMenuSubTrigger>
                      <DropdownMenuSubContent className="w-44">
                        {globalSortPresets.map((preset) => {
                          const isActive =
                            globalSortPolicy.mode === preset.mode &&
                            (preset.mode === 'manual' ||
                              globalSortPolicy.direction === preset.direction);
                          return (
                            <DropdownMenuItem
                              key={`${preset.mode}-${preset.direction}`}
                              onSelect={() =>
                                handleApplyGlobalSortPolicy({
                                  mode: preset.mode,
                                  direction: preset.direction,
                                  foldersFirst:
                                    preset.mode === 'manual'
                                      ? false
                                      : (globalSortPolicy.foldersFirst ?? true),
                                })
                              }
                            >
                              <Check
                                className={`h-3.5 w-3.5 shrink-0 ${
                                  isActive ? 'opacity-100 text-[var(--accent)]' : 'opacity-0'
                                }`}
                              />
                              <span>{preset.label}</span>
                            </DropdownMenuItem>
                          );
                        })}
                        {globalSortPolicy.mode !== 'manual' && (
                          <>
                            <DropdownMenuSeparator />
                            <DropdownMenuItem
                              onSelect={() =>
                                handleApplyGlobalSortPolicy({
                                  ...globalSortPolicy,
                                  foldersFirst: !(globalSortPolicy.foldersFirst !== false),
                                })
                              }
                            >
                              <Check
                                className={`h-3.5 w-3.5 shrink-0 ${
                                  globalSortPolicy.foldersFirst !== false
                                    ? 'opacity-100 text-[var(--accent)]'
                                    : 'opacity-0'
                                }`}
                              />
                              <span>{t('shell:sort.foldersFirst')}</span>
                            </DropdownMenuItem>
                          </>
                        )}
                      </DropdownMenuSubContent>
                    </DropdownMenuSub>

                    <DropdownMenuSeparator />

                    {isTauriRuntime() && (
                      <DropdownMenuItem
                        onSelect={() => {
                          if (!rootPath) return;
                          void revealNodeInExplorer(rootPath, '').catch((e) =>
                            toast.error(String(e))
                          );
                        }}
                      >
                        <FolderOpen className="h-3.5 w-3.5 shrink-0 text-[var(--sidebar-icon)]" />
                        <span>{getRevealInFileManagerLabel()}</span>
                      </DropdownMenuItem>
                    )}

                    <DropdownMenuItem
                      onSelect={() => {
                        const adapter = getPlatformAdapter();
                        if (!rootPath || !adapter.exportVaultZip) {
                          toast.error(t('shell:app.exportZipUnsupported'));
                          return;
                        }
                        const runZipExport = async () => {
                          const safeName =
                            (config?.name ?? 'Sedge')
                              .replace(/[\\/:*?"<>|]/g, '_')
                              .trim() || 'Sedge';
                          const stamp = new Date().toISOString().slice(0, 10);
                          const defaultName = `${safeName}-${stamp}.zip`;
                          let targetZipPath: string | undefined;
                          if (isTauriRuntime()) {
                            const picked = await pickSaveZipDialog(defaultName);
                            if (!picked) return;
                            targetZipPath = picked;
                          }
                          const exportToast = createExportToast(defaultName);
                          exportToast.start();
                          try {
                            await flushAllDirtyDocuments();
                            const res = await adapter.exportVaultZip!(rootPath, targetZipPath);
                            exportToast.success({ savedPath: res.outputPath });
                          } catch (e) {
                            exportToast.error(e, () => {
                              void runZipExport();
                            });
                          }
                        };
                        void runZipExport();
                      }}
                    >
                      <Archive className="h-3.5 w-3.5 shrink-0 text-[var(--sidebar-icon)]" />
                      <span>{t('shell:app.exportAsZipEllipsis')}</span>
                    </DropdownMenuItem>

                    <DropdownMenuItem
                      onSelect={() => {
                        if (!rootPath) {
                          toast.error(t('shell:app.noWorkspacePath'));
                          return;
                        }
                        void navigator.clipboard
                          ?.writeText(rootPath)
                          .then(() => toast.success(t('shell:app.workspacePathCopied')))
                          .catch(() => toast.error(t('shell:app.copyPathFailed')));
                      }}
                    >
                      <Copy className="h-3.5 w-3.5 shrink-0 text-[var(--sidebar-icon)]" />
                      <span>{t('shell:app.copyPath')}</span>
                    </DropdownMenuItem>
                  </DropdownMenuContent>
                </DropdownMenu>

                <DropdownMenu>
                  <DropdownMenuTrigger asChild>
                    <button
                      type="button"
                      title={t('shell:app.newContent')}
                      aria-label={t('shell:app.newContent')}
                      className="mr-2 flex h-6 w-6 shrink-0 items-center justify-center rounded-md text-[var(--sidebar-icon)] opacity-0 outline-none transition-[opacity,background-color] hover:bg-[var(--bg-hover)] active:bg-[var(--bg-active)] group-hover/ws-header:opacity-100 group-focus-within/ws-header:opacity-100 data-[state=open]:bg-[var(--bg-hover)] data-[state=open]:opacity-100 focus-visible:ring-1 focus-visible:ring-[var(--accent)] cursor-pointer"
                    >
                      <Plus className="h-4 w-4" strokeWidth={1.75} />
                    </button>
                  </DropdownMenuTrigger>
                  <DropdownMenuContent
                    align="end"
                    onCloseAutoFocus={(e) => e.preventDefault()}
                  >
                    {ALL_KINDS.map((kind) => (
                      <DropdownMenuItem
                        key={kind}
                        onSelect={() => {
                          void createDocument('', kind).then((n) =>
                            toast.success(
                              t('shell:app.createdItemToast', {
                                kind: t(`common:contentKinds.${kind}`, {
                                  defaultValue: CONTENT_KIND_META[kind].shortLabel,
                                }),
                                name: formatAutoUntitledDisplayName(n.name, n.relativePath),
                              })
                            )
                          );
                        }}
                      >
                        <ContentKindIcon kind={kind} className="h-4 w-4 shrink-0 text-[var(--sidebar-icon)]" />
                        <span>
                          {t(`common:contentKinds.${kind}`, {
                            defaultValue: CONTENT_KIND_META[kind].label,
                          })}
                        </span>
                      </DropdownMenuItem>
                    ))}
                    <DropdownMenuItem
                      onSelect={() => {
                        void handleCreateFolderInline('');
                      }}
                    >
                      <FolderPlus className="h-4 w-4 shrink-0 text-[var(--sidebar-icon)]" />
                      <span>{t('common:contentKinds.folder')}</span>
                    </DropdownMenuItem>
                    <DropdownMenuSeparator />
                    <DropdownMenuSub>
                      <DropdownMenuSubTrigger className="justify-between">
                        <span className="flex items-center gap-2">
                          <Import className="h-4 w-4 shrink-0 text-[var(--sidebar-icon)]" />
                          <span>{t('common:actions.import')}</span>
                        </span>
                        <ChevronRight className="h-3.5 w-3.5 shrink-0 text-[var(--fg-muted)]" />
                      </DropdownMenuSubTrigger>
                      <DropdownMenuSubContent>
                        <DropdownMenuItem onSelect={() => triggerImport('', 'markdown')}>
                          <FileText className="h-4 w-4 shrink-0 text-[var(--sidebar-icon)]" />
                          <span>{t('shell:app.importMarkdown')}</span>
                        </DropdownMenuItem>
                        <DropdownMenuItem onSelect={() => triggerImport('', 'folder')}>
                          <FolderOpen className="h-4 w-4 shrink-0 text-[var(--sidebar-icon)]" />
                          <span>{t('shell:app.importFolder')}</span>
                        </DropdownMenuItem>
                        <DropdownMenuItem onSelect={() => triggerImport('', 'xml')}>
                          <FileCode2 className="h-4 w-4 shrink-0 text-[var(--sidebar-icon)]" />
                          <span>{t('shell:app.importXml')}</span>
                        </DropdownMenuItem>
                        <DropdownMenuItem onSelect={() => triggerImport('', 'json')}>
                          <FileJson className="h-4 w-4 shrink-0 text-[var(--sidebar-icon)]" />
                          <span>{t('shell:app.importJson')}</span>
                        </DropdownMenuItem>
                        <DropdownMenuItem onSelect={() => triggerImport('', 'csv')}>
                          <FileSpreadsheet className="h-4 w-4 shrink-0 text-[var(--sidebar-icon)]" />
                          <span>{t('shell:app.importCsvDatabase')}</span>
                        </DropdownMenuItem>
                      </DropdownMenuSubContent>
                    </DropdownMenuSub>
                  </DropdownMenuContent>
                </DropdownMenu>
              </div>

              {batchMode && (() => {
                const allSelected =
                  allTreePaths.length > 0 && selectedPaths.size >= allTreePaths.length;
                const someSelected = selectedPaths.size > 0 && !allSelected;
                return (
                  <div className="flex items-center justify-between gap-2 border-b border-[var(--border-subtle)] bg-[var(--bg-hover)]/50 px-3 py-1.5 text-[length:var(--text-xs)]">
                    <div className="flex min-w-0 items-center gap-2">
                      <button
                        type="button"
                        disabled={allTreePaths.length === 0}
                        title={
                          allSelected
                            ? t('shell:app.deselectAll')
                            : t('shell:app.selectAllWithShortcut')
                        }
                        aria-label={allSelected ? t('shell:app.deselectAll') : t('shell:app.selectAll')}
                        onClick={() => {
                          if (allSelected) {
                            setSelectedPaths(new Set());
                          } else {
                            handleSelectAllPaths();
                          }
                        }}
                        className="flex h-6 w-6 shrink-0 items-center justify-center rounded-md transition-colors hover:bg-[var(--bg-hover)] active:bg-[var(--bg-active)] disabled:cursor-not-allowed disabled:opacity-40 cursor-pointer"
                      >
                        <span
                          className={`flex h-3.5 w-3.5 items-center justify-center rounded-[4px] border transition-colors ${
                            allSelected || someSelected
                              ? 'border-[var(--accent)] bg-[var(--accent)] text-[var(--accent-fg)]'
                              : 'border-[var(--border-strong)] bg-transparent'
                          }`}
                        >
                          {allSelected ? (
                            <Check className="h-2.5 w-2.5" strokeWidth={2.25} />
                          ) : someSelected ? (
                            <span className="h-[1.5px] w-2 rounded-full bg-current" />
                          ) : null}
                        </span>
                      </button>
                      <span className="truncate font-medium tabular-nums text-[var(--fg-secondary)]">
                        {t('shell:app.selectedCount', { count: selectedPaths.size })}
                      </span>
                    </div>
                    <div className="flex shrink-0 items-center gap-0.5">
                      <DropdownMenu>
                        <DropdownMenuTrigger asChild>
                          <button
                            type="button"
                            disabled={selectedPaths.size === 0}
                            title={t('shell:app.moveTo')}
                            aria-label={t('shell:app.moveTo')}
                            className="flex h-6 w-6 shrink-0 items-center justify-center rounded-md text-[var(--sidebar-icon)] outline-none transition-colors hover:bg-[var(--bg-hover)] hover:text-[var(--fg-primary)] active:bg-[var(--bg-active)] focus-visible:ring-1 focus-visible:ring-[var(--accent)] disabled:cursor-not-allowed disabled:opacity-40 cursor-pointer"
                          >
                            <FolderInput className="h-4 w-4" strokeWidth={1.75} />
                          </button>
                        </DropdownMenuTrigger>
                        <DropdownMenuContent
                          align="end"
                          className="sedge-scroll max-h-64 w-48 overflow-y-auto"
                        >
                          <DropdownMenuItem
                            onSelect={() =>
                              handleBatchMovePaths(Array.from(selectedPaths), '')
                            }
                          >
                            <Folder className="h-4 w-4 shrink-0 text-[var(--sidebar-icon)]" strokeWidth={1.75} />
                            <span>{t('shell:app.rootFolder')}</span>
                          </DropdownMenuItem>
                          {batchTargetFolders.length > 0 && <DropdownMenuSeparator />}
                          {batchTargetFolders.map((folder) => (
                            <DropdownMenuItem
                              key={folder.path}
                              onSelect={() =>
                                handleBatchMovePaths(Array.from(selectedPaths), folder.path)
                              }
                              style={{ paddingLeft: `${8 + folder.depth * 12}px` }}
                            >
                              <Folder className="h-4 w-4 shrink-0 text-[var(--sidebar-icon)]" strokeWidth={1.75} />
                              <span className="truncate">{folder.name}</span>
                            </DropdownMenuItem>
                          ))}
                        </DropdownMenuContent>
                      </DropdownMenu>
                      <button
                        type="button"
                        disabled={selectedPaths.size === 0}
                        title={t('common:actions.delete')}
                        aria-label={t('common:actions.delete')}
                        onClick={() => handleBatchTrashPaths(Array.from(selectedPaths))}
                        className="flex h-6 w-6 shrink-0 items-center justify-center rounded-md text-[var(--sidebar-icon)] outline-none transition-colors hover:bg-[var(--danger-soft)] hover:text-[var(--danger)] active:bg-[var(--bg-active)] focus-visible:ring-1 focus-visible:ring-[var(--accent)] disabled:cursor-not-allowed disabled:opacity-40 cursor-pointer"
                      >
                        <Trash2 className="h-4 w-4" strokeWidth={1.75} />
                      </button>
                      <button
                        type="button"
                        title={t('shell:app.exitBatchManage')}
                        aria-label={t('shell:app.exitBatchManage')}
                        onClick={() => {
                          setBatchMode(false);
                          setSelectedPaths(new Set());
                        }}
                        className="flex h-6 w-6 shrink-0 items-center justify-center rounded-md text-[var(--sidebar-icon)] outline-none transition-colors hover:bg-[var(--bg-hover)] hover:text-[var(--fg-primary)] active:bg-[var(--bg-active)] focus-visible:ring-1 focus-visible:ring-[var(--accent)] cursor-pointer"
                      >
                        <X className="h-4 w-4" strokeWidth={1.75} />
                      </button>
                    </div>
                  </div>
                );
              })()}

              {!initialized ? (
                <div className="p-4 text-xs text-[var(--fg-muted)]">{t('shell:app.loadingWorkspaceTree')}</div>
              ) : (
                <VirtualizedFileTree
                  nodes={tree}
                  activePath={activeFolderPath ?? activeTabPath}
                  expandedFolders={expandedFolders}
                  documentIcons={documentIcons}
                  onImportIntoFolder={triggerImport}
                  renderIconPicker={({ selectedIcon, onSelect, onRemove }) => (
                    <EmojiPicker
                      selectedEmoji={selectedIcon}
                      onSelect={onSelect}
                      onRemove={onRemove}
                    />
                  )}
                  sortConfig={treeSortConfig}
                  showIndentGuides={showTreeIndentGuides}
                  batchMode={batchMode}
                  selectedPaths={selectedPaths}
                  onToggleSelectPath={(relPath) => {
                    setSelectedPaths((prev) => {
                      const next = new Set(prev);
                      if (next.has(relPath)) next.delete(relPath);
                      else next.add(relPath);
                      return next;
                    });
                  }}
                  onBatchMovePaths={handleBatchMovePaths}
                  onBatchTrashPaths={handleBatchTrashPaths}
                  onSelectAllPaths={handleSelectAllPaths}
                  onClearSelectedPaths={() => setSelectedPaths(new Set())}
                  onExitBatchMode={() => {
                    setBatchMode(false);
                    setSelectedPaths(new Set());
                  }}
                  onToggleFolder={toggleFolder}
                  onSelectFolder={(folderPath, options) => openFolder(folderPath, options)}
                  onOpenDocument={(node, options) => {
                    void openDocument(node.relativePath, options);
                  }}
                  onOpenSplitDocument={(node) => {
                    void openDocument(node.relativePath, { inSplit: true });
                  }}
                  onCreateDocument={(parent, kind) => {
                    void createDocument(parent, kind).then((n) =>
                      toast.success(
                        t('shell:app.createdItemToast', {
                          kind: t(`common:contentKinds.${kind}`, {
                            defaultValue: CONTENT_KIND_META[kind].shortLabel,
                          }),
                          name: formatAutoUntitledDisplayName(n.name, n.relativePath),
                        })
                      )
                    );
                  }}
                  onCreateSubDocument={(parentDoc, kind) => {
                    const lastSlash = parentDoc.relativePath.lastIndexOf('/');
                    const parentFolder =
                      lastSlash >= 0 ? parentDoc.relativePath.slice(0, lastSlash) : '';
                    const subFolder = parentFolder
                      ? `${parentFolder}/${parentDoc.name}`
                      : parentDoc.name;
                    const folderExists = (nodes: readonly WorkspaceNode[], target: string): boolean => {
                      for (const n of nodes) {
                        if (n.nodeType === 'folder' && n.relativePath === target) return true;
                        if (n.children?.length && folderExists(n.children, target)) return true;
                      }
                      return false;
                    };
                    void (async () => {
                      if (!folderExists(tree, subFolder)) {
                        await createFolder(parentFolder, parentDoc.name);
                      } else if (!expandedFolders.has(subFolder)) {
                        toggleFolder(subFolder);
                      }
                      const created = await createDocument(subFolder, kind);
                      toast.success(
                        t('shell:app.createdSubItemToast', {
                          parent: parentDoc.name,
                          kind: t(`common:contentKinds.${kind}`, {
                            defaultValue: CONTENT_KIND_META[kind].shortLabel,
                          }),
                          name: created.name,
                        })
                      );
                    })().catch((e) => toast.error(String(e)));
                  }}
                  onCreateFolder={(parent) => {
                    void handleCreateFolderInline(parent);
                  }}
                  autoRenamePath={autoRenamePath}
                  onAutoRenameHandled={() => setAutoRenamePath(null)}
                  onRenameNode={(node, nextName) => {
                    void renameNode(node, nextName)
                      .then(() => toast.success(t('shell:app.renamedToast', { name: nextName })))
                      .catch((e) => toast.error(String(e)));
                  }}
                  onMoveNode={(src, targetFolder) => {
                    void moveNode(src, targetFolder)
                      .then(() => toast.success(t('shell:app.movedToast')))
                      .catch((e) => toast.error(String(e)));
                  }}
                  onReorderNode={(src, targetPath, position, overrideTargetFolder) => {
                    void reorderTreeNode(src, targetPath, position, overrideTargetFolder)
                      .then((res) => {
                        if (res.autoSwitchedToManualScope && res.previousSortConfig) {
                          const prev = res.previousSortConfig;
                          toast(
                            res.autoSwitchedToManualScope === 'folder'
                              ? t('shell:sort.switchedToManualFolder')
                              : t('shell:sort.switchedToManualGlobal'),
                            {
                              action: {
                                label: t('common:actions.undo'),
                                onClick: () => {
                                  void setTreeSortConfig(prev);
                                },
                              },
                            }
                          );
                        } else if (res.movedAcrossFolders) {
                          toast.success(t('shell:app.movedAndReorderedToast'));
                        }
                      })
                      .catch((e) => toast.error(String(e)));
                  }}
                  onChangeFolderSortOverride={handleApplyFolderSortPolicy}
                  onTrashNode={(node) => {
                    void trashNode(node)
                      .then(() => toast.success(t('shell:app.deletedItemToast', { name: node.name })))
                      .catch((e) => toast.error(String(e)));
                  }}
                  onRevealInExplorer={
                    isTauriRuntime()
                      ? (relPath) => {
                          if (!rootPath) return;
                          void revealNodeInExplorer(rootPath, relPath).catch((e) =>
                            toast.error(String(e))
                          );
                        }
                      : undefined
                  }
                />
              )}

              {/* 侧栏底部轻量常驻工具栏：设置 */}
              <div className="pointer-events-none absolute inset-x-0 bottom-0 flex items-center px-2 pb-2 pt-1">
                <button
                  type="button"
                  onClick={() => setSettingsOpen(true)}
                  title={t('shell:app.settingsWithShortcut')}
                  className="pointer-events-auto flex w-full items-center gap-2 rounded-md px-2 py-1.5 text-left text-sm text-[var(--fg-secondary)] transition-colors hover:bg-[var(--bg-hover)] hover:text-[var(--fg-primary)] cursor-pointer"
                >
                  <Settings className="h-4 w-4 shrink-0 text-[var(--sidebar-icon)]" />
                  <span className="truncate">{t('shell:app.settings')}</span>
                </button>
              </div>

              {/* 右边缘拖拽调宽手柄（双击复位 244px，从主画布圆角下缘开始到底部，不穿透顶栏与圆角） */}
              <div
                onMouseDown={startResizeSidebar}
                onDoubleClick={() => {
                  setSidebarWidth(244);
                  try {
                    window.localStorage.setItem('sedge_sidebar_width_v1', '244');
                  } catch {
                    // ignore
                  }
                }}
                title={t('shell:app.resizeSidebarTooltip')}
                className="absolute top-[56px] bottom-0 -right-[2px] z-20 w-1 cursor-col-resize rounded-t-full transition-colors hover:bg-[var(--accent)]/50"
              />
            </aside>
          )}

          {/* 中部多标签与分屏主内容舞台（顶部工具栏与左侧栏底色一致，主画布左上角内嵌圆角） */}
          <main className="flex min-w-0 flex-1 flex-col overflow-hidden bg-transparent">
            <div
              data-tauri-drag-region
              className="relative z-30 flex h-10 min-w-0 shrink-0 items-center bg-transparent"
            >
              {!sidebarOpen && (
                <div
                  data-tauri-drag-region
                  className={`flex shrink-0 items-center gap-1 ${
                    isMacDesktop ? 'pl-[78px]' : 'pl-[14px]'
                  }`}
                >
                  <Button
                    variant="ghost"
                    size="icon"
                    onClick={toggleSidebar}
                    title={t('shell:app.expandSidebarWithShortcut')}
                    aria-label={t('shell:titleBar.expandSidebar')}
                  >
                    <PanelLeft className="h-4 w-4 text-[var(--sidebar-icon)]" strokeWidth={1.75} />
                  </Button>
                  <Button
                    variant="ghost"
                    size="icon"
                    onClick={() => setSearchOpen(true)}
                    title={t('shell:app.quickSearchWithShortcut')}
                    aria-label={t('shell:app.searchWorkspaceAria')}
                  >
                    <Search className="h-4 w-4 text-[var(--sidebar-icon)]" strokeWidth={1.75} />
                  </Button>
                  <SaveStatusIndicator />
                </div>
              )}

              <div
                data-tauri-drag-region
                className="flex h-full min-w-0 flex-1 items-end overflow-x-clip overflow-y-visible"
              >
                <WorkspaceTabBar
                  tabs={tabs}
                  activePath={activeTabPath}
                  documentIcons={documentIcons}
                  isSplitMode={isViewingSplit}
                  splitPath={splitTabPath}
                  splitAnchorPath={splitAnchorPath}
                  activePane={activePane}
                  onSelectPane={(pane) => {
                    if (!isViewingSplit && splitAnchorPath) {
                      void selectTab(splitAnchorPath);
                    }
                    setActivePane(pane);
                  }}
                  onSwapSplit={swapSplitPanes}
                  onCloseSplit={closeSplitPane}
                  className="h-10 border-b-0 bg-transparent"
                  onSelectTab={(p) => {
                    void selectTab(p);
                  }}
                  onCloseTab={closeTab}
                  onCloseOtherTabs={closeOtherTabs}
                  onTogglePinTab={togglePinTab}
                  onPromotePreviewTab={promotePreviewTab}
                  onReorderTabs={reorderTabs}
                  onSplitRight={(p) => {
                    if (!isFolderTabPath(p)) {
                      void openDocument(p, { inSplit: true });
                    }
                  }}
                  onNewTab={() => {
                    const targetParent = activeFolderPath ?? '';
                    void createDocument(targetParent, 'document').catch((e) =>
                      toast.error(String(e))
                    );
                  }}
                />
              </div>

              <TitleBar
                embedded
                showSearch={false}
                onOpenSearch={() => setSearchOpen(true)}
              />
            </div>

            {/* 主内容画布容器：单栏保持原有圆角画布；分屏时切换为 Edge 风格双圆角卡片并排 + 可拖拽分割缝 */}
            <div
              className={
                isViewingSplit
                  ? `relative flex min-h-0 flex-1 flex-col overflow-hidden bg-transparent pb-1.5 pr-1.5 pt-0.5 ${
                      sidebarOpen ? '' : 'pl-1.5'
                    }`
                  : sidebarOpen
                  ? 'sedge-stage-canvas sedge-stage-canvas-rounded relative flex min-h-0 flex-1 flex-col overflow-hidden bg-[var(--bg-surface)]'
                  : 'sedge-stage-canvas relative flex min-h-0 flex-1 flex-col overflow-hidden border-t border-[var(--border-subtle)] bg-[var(--bg-surface)]'
              }
            >
            {activeTabPath ? (
              <div
                ref={splitContainerRef}
                className={
                  isViewingSplit
                    ? `flex min-h-0 flex-1 items-stretch overflow-hidden ${isDraggingSplit ? 'select-none' : ''}`
                    : 'flex min-h-0 flex-1 overflow-hidden'
                }
              >
                {/* 左侧主窗格 */}
                <div
                  ref={leftPaneRef}
                  onPointerDownCapture={() => {
                    if (isViewingSplit && activePane !== 'left') setActivePane('left');
                  }}
                  style={
                    isViewingSplit
                      ? { flex: `0 0 calc(${(splitRatio * 100).toFixed(2)}% - 4px)` }
                      : undefined
                  }
                  className={
                    isViewingSplit
                      ? `relative flex min-h-0 min-w-[260px] flex-col overflow-hidden rounded-xl border bg-[var(--bg-surface)] transition-colors ${
                          activePane === 'left'
                            ? 'border-[var(--border-strong)] shadow-[var(--shadow-xs)]'
                            : 'border-[var(--border-subtle)] opacity-95'
                        }`
                      : 'relative flex min-h-0 min-w-0 flex-1 overflow-hidden'
                  }
                >
                  {activeFolderPath !== null && (
                    <Suspense fallback={null}>
                      <LazyFolderBrowserView
                        rootPath={rootPath}
                        workspaceName={config?.name ?? t('shell:app.defaultWorkspaceName')}
                        folderPath={activeFolderPath}
                        tree={tree}
                        documentIcons={documentIcons}
                        sortConfig={treeSortConfig}
                        onChangeSortPolicy={handleApplyFolderSortPolicy}
                        onSelectFolder={(nextFolder) => {
                          openFolder(nextFolder, { preview: true });
                          if (nextFolder && !expandedFolders.has(nextFolder)) {
                            toggleFolder(nextFolder);
                          }
                        }}
                        onOpenDocument={(node) => {
                          void openDocument(node.relativePath, { preview: true });
                        }}
                        onCreateDocument={(parent, kind) => {
                          void createDocument(parent, kind).then((n) =>
                            toast.success(
                              t('shell:app.createdItemToast', {
                                kind: t(`common:contentKinds.${kind}`, {
                                  defaultValue: CONTENT_KIND_META[kind].shortLabel,
                                }),
                                name: formatAutoUntitledDisplayName(n.name, n.relativePath),
                              })
                            )
                          );
                        }}
                        onCreateFolder={(parent) => {
                          void handleCreateFolderInline(parent);
                        }}
                      />
                    </Suspense>
                  )}

                  {tabs.map((tab) => {
                    if (tab.isFolder) return null;
                    const isActive = tab.relativePath === activeTabPath;
                    // 未访问或超出 LRU 槽位的后台标签不挂载，避免冷启动同步初始化全部编辑器
                    if (!isActive && !mountedTabPathSet.has(tab.relativePath)) return null;
                    // 若该标签目前也在右侧分屏打开，主窗格仅在它成为主活跃标签时渲染避免同路径双写冲突
                    const skipBecauseOnlyInSplit =
                      !isActive && tab.relativePath === splitTabPath;
                    if (skipBecauseOnlyInSplit) return null;
                    return (
                      <div
                        key={tab.tabId ?? tab.relativePath}
                        className={
                          isActive
                            ? 'flex min-h-0 min-w-0 flex-1 flex-col overflow-hidden'
                            : 'hidden'
                        }
                      >
                        <StageViewer
                          relativePath={tab.relativePath}
                          isSplitActive={isViewingSplit}
                          onSwapSplit={
                            isViewingSplit && splitTabPath !== activeTabPath
                              ? swapSplitPanes
                              : undefined
                          }
                          onCloseSplit={isViewingSplit ? closeSplitPane : undefined}
                          onOpenAssetPicker={handleOpenAssetPicker}
                          onSelectFolder={handleSelectFolder}
                        />
                      </div>
                    );
                  })}
                </div>

                {/* 可拖拽分割缝（双击重置 50/50） */}
                {isViewingSplit && (
                  <div
                    role="separator"
                    aria-orientation="vertical"
                    aria-label={t('shell:app.resizeSplitAria')}
                    title={t('shell:app.resizeSplitTooltip')}
                    onDoubleClick={() => setSplitRatio(0.5)}
                    onPointerDown={(e) => {
                      e.preventDefault();
                      const container = splitContainerRef.current;
                      if (!container) return;
                      setIsDraggingSplit(true);
                      const rect = container.getBoundingClientRect();
                      let latestRatio = splitRatio;
                      let rafId = 0;
                      const applyPaneFlex = () => {
                        rafId = 0;
                        if (leftPaneRef.current) {
                          leftPaneRef.current.style.flex = `0 0 calc(${(latestRatio * 100).toFixed(2)}% - 4px)`;
                        }
                      };
                      const onMove = (ev: PointerEvent) => {
                        if (rect.width <= 0) return;
                        latestRatio = Math.max(0.2, Math.min(0.8, (ev.clientX - rect.left) / rect.width));
                        if (!rafId) {
                          rafId = window.requestAnimationFrame(applyPaneFlex);
                        }
                      };
                      const onUp = () => {
                        if (rafId) {
                          window.cancelAnimationFrame(rafId);
                          rafId = 0;
                        }
                        setIsDraggingSplit(false);
                        setSplitRatio(latestRatio);
                        window.removeEventListener('pointermove', onMove);
                        window.removeEventListener('pointerup', onUp);
                      };
                      window.addEventListener('pointermove', onMove);
                      window.addEventListener('pointerup', onUp);
                    }}
                    className="group relative flex w-2 shrink-0 cursor-col-resize items-center justify-center"
                  >
                    <span
                      className={`h-12 w-[3px] rounded-full transition-colors ${
                        isDraggingSplit
                          ? 'bg-[var(--accent)]/65'
                          : 'bg-transparent group-hover:bg-[var(--border-strong)]'
                      }`}
                    />
                  </div>
                )}

                {/* 右侧对照分屏窗格 */}
                {isViewingSplit && splitTabPath && (
                  <div
                    onPointerDownCapture={() => {
                      if (activePane !== 'right') setActivePane('right');
                    }}
                    style={{ flex: '1 1 0%' }}
                    className={`relative flex min-h-0 min-w-[260px] flex-col overflow-hidden rounded-xl border bg-[var(--bg-surface)] transition-colors ${
                      activePane === 'right'
                        ? 'border-[var(--border-strong)] shadow-[var(--shadow-xs)]'
                        : 'border-[var(--border-subtle)] opacity-95'
                    }`}
                  >
                    <StageViewer
                      key={`split::${tabs.find((t) => t.relativePath === splitTabPath)?.tabId ?? splitTabPath}`}
                      relativePath={splitTabPath}
                      isSplitPane
                      isSplitActive={isViewingSplit}
                      isReadOnlyMirror={splitTabPath === activeTabPath}
                      onSwapSplit={
                        splitTabPath !== activeTabPath ? swapSplitPanes : undefined
                      }
                      onCloseSplit={closeSplitPane}
                      onOpenAssetPicker={handleOpenAssetPicker}
                      onSelectFolder={handleSelectFolder}
                    />
                  </div>
                )}
              </div>
            ) : (
              <div className="flex flex-1 flex-col items-center justify-center px-6 text-center">
                <div className="mb-4 flex h-12 w-12 items-center justify-center rounded-2xl bg-[var(--accent)] text-xl font-bold text-[var(--accent-fg)] shadow-sm">
                  S
                </div>
                <h2 className="text-base font-semibold tracking-tight text-[var(--fg-primary)]">
                  {t('shell:app.welcomeTitle')}
                </h2>
                <p className="mt-1.5 max-w-md text-xs text-[var(--fg-muted)]">
                  {t('shell:app.welcomeSubtitle')}
                </p>
                <div className="mt-5 flex flex-wrap justify-center gap-2">
                  {ALL_KINDS.map((kind) => (
                    <Button
                      key={kind}
                      variant="secondary"
                      size="sm"
                      onClick={() => void createDocument('', kind)}
                    >
                      <ContentKindIcon kind={kind} className="h-3.5 w-3.5 text-[var(--sidebar-icon)]" />
                      {t(`common:contentKinds.${kind}`, {
                        defaultValue: CONTENT_KIND_META[kind].shortLabel,
                      })}
                    </Button>
                  ))}
                </div>
                <div className="mt-7 flex flex-wrap items-center justify-center gap-4 text-[11px] text-[var(--fg-muted)]">
                  <button
                    type="button"
                    onClick={() => setSearchOpen(true)}
                    className="inline-flex items-center gap-1.5 rounded-md px-2 py-1 transition-colors hover:bg-[var(--bg-hover)] hover:text-[var(--fg-primary)] cursor-pointer"
                  >
                    <kbd className="rounded border border-[var(--border-default)] bg-[var(--bg-app)] px-1.5 py-0.5 font-mono text-[10px]">
                      Ctrl+K
                    </kbd>
                    <span>{t('shell:app.quickSearchShort')}</span>
                  </button>
                  <button
                    type="button"
                    onClick={() => void createDocument('', 'markdown', t('common:untitled.markdown'))}
                    className="inline-flex items-center gap-1.5 rounded-md px-2 py-1 transition-colors hover:bg-[var(--bg-hover)] hover:text-[var(--fg-primary)] cursor-pointer"
                  >
                    <kbd className="rounded border border-[var(--border-default)] bg-[var(--bg-app)] px-1.5 py-0.5 font-mono text-[10px]">
                      Ctrl+N
                    </kbd>
                    <span>{t('shell:app.newNoteShort')}</span>
                  </button>
                  <button
                    type="button"
                    onClick={() => setSettingsOpen(true)}
                    className="inline-flex items-center gap-1.5 rounded-md px-2 py-1 transition-colors hover:bg-[var(--bg-hover)] hover:text-[var(--fg-primary)] cursor-pointer"
                  >
                    <kbd className="rounded border border-[var(--border-default)] bg-[var(--bg-app)] px-1.5 py-0.5 font-mono text-[10px]">
                      Ctrl+,
                    </kbd>
                    <span>{t('shell:app.openSettingsShort')}</span>
                  </button>
                </div>
              </div>
            )}
            </div>
          </main>

          {/* 软件设置大尺寸弹窗（按需懒加载挂载，关闭态零订阅/零重渲染开销） */}
          {settingsOpen && (
            <Suspense fallback={null}>
              <LazySettingsPage
                open={settingsOpen}
                onClose={() => setSettingsOpen(false)}
                onOpenAssets={handleOpenAssetManager}
                onOpenSyncBackup={() => setSyncBackupOpen(true)}
                onOpenTrash={() => setTrashOpen(true)}
                onRebuildIndex={() => void handleRebuildIndex()}
                onPreferredLinkFormatChanged={(fmt) =>
                  toast.success(
                    fmt === 'wikilink'
                      ? t('shell:app.linkFormatWikiToast')
                      : t('shell:app.linkFormatRelativeToast')
                  )
                }
                onDocumentThemeChanged={(name) =>
                  toast.success(t('shell:app.docThemeAppliedToast', { name }))
                }
              />
            </Suspense>
          )}

        {/* 全局搜索与命令面板 (Ctrl/Cmd + K)，仅打开时挂载 */}
        {searchOpen && (
          <GlobalSearchDialog
            open={searchOpen}
            onOpenChange={setSearchOpen}
            documentIcons={documentIcons}
            onSearch={handleSearch}
            onSelectResult={(item) => void openDocument(item.relativePath)}
            onQuickCreate={(kind) => void createDocument('', kind)}
            onRebuildIndex={() => void handleRebuildIndex()}
          />
        )}

        {/* 统一附件选择器与孤立资源清理面板，仅打开时挂载 */}
        {assetDialogState.open && (
          <AssetManagerDialog
            open={assetDialogState.open}
            mode={assetDialogState.mode}
            assets={assets}
            loading={assetsLoading}
            onOpenChange={(open) => setAssetDialogState((s) => ({ ...s, open }))}
            resolveAssetUrl={resolveAssetUrl}
            onImportLocalAssets={importAssetsFromDialog}
            onSelectAsset={(asset) => {
              assetPickCallbackRef.current?.(asset.assetPath, asset.fileName);
            }}
            onDeleteAssets={async (paths) => {
              const count = await deleteAssets(paths);
              toast.success(t('shell:app.cleanedOrphanAssets', { count }));
            }}
            onRefresh={refreshAssets}
          />
        )}

        {/* 回收站弹窗，仅打开时挂载 */}
        {trashOpen && (
          <TrashDialog
            open={trashOpen}
            onOpenChange={setTrashOpen}
            items={trashItems}
            onRestore={(id) =>
              void restoreTrashItem(id).then(() => toast.success(t('shell:app.restoredFromTrash')))
            }
            onPermanentDelete={(id) =>
              void permanentlyDeleteTrashItem(id).then(() =>
                toast.success(t('shell:app.permanentlyDeleted'))
              )
            }
          />
        )}

        {/* 第四阶段：本地快照、整库 ZIP 备份与多端增量同步/冲突合并弹窗（按需懒加载） */}
        {syncBackupOpen && (
          <Suspense fallback={null}>
            <LazySyncBackupDialog open={syncBackupOpen} onOpenChange={setSyncBackupOpen} />
          </Suspense>
        )}

        {/* 重命名笔记空间弹窗 */}
        <Dialog open={renameWorkspaceOpen} onOpenChange={setRenameWorkspaceOpen}>
          <DialogContent title={t('shell:app.renameSpaceTitle')} className="max-w-sm">
            <form
              onSubmit={(e) => {
                e.preventDefault();
                const trimmed = workspaceNameDraft.trim();
                if (!trimmed) return;
                void renameWorkspace(trimmed)
                  .then(() => {
                    setRenameWorkspaceOpen(false);
                    toast.success(t('shell:app.renameSpaceSuccess', { name: trimmed }));
                  })
                  .catch((err) => toast.error(String(err)));
              }}
              className="space-y-3"
            >
              <Input
                autoFocus
                value={workspaceNameDraft}
                onChange={(e) => setWorkspaceNameDraft(e.target.value)}
                placeholder={t('shell:app.renameSpacePlaceholder')}
              />
              <div className="flex justify-end gap-2">
                <Button
                  variant="ghost"
                  size="sm"
                  onClick={() => setRenameWorkspaceOpen(false)}
                >
                  {t('common:actions.cancel')}
                </Button>
                <Button variant="primary" size="sm" type="submit">
                  {t('common:actions.save')}
                </Button>
              </div>
            </form>
          </DialogContent>
        </Dialog>

        <input
          ref={importMdInputRef}
          type="file"
          accept=".md,.markdown,text/markdown"
          multiple
          className="hidden"
          onChange={(e) => {
            void handleImportMarkdownFiles(e.target.files).catch((err) =>
              toast.error(t('shell:app.importMarkdownFailed', { error: String(err) }))
            );
            e.target.value = '';
          }}
        />
        <input
          ref={importFolderInputRef}
          type="file"
          multiple
          className="hidden"
          {...({ webkitdirectory: '' } as React.InputHTMLAttributes<HTMLInputElement>)}
          onChange={(e) => {
            void handleImportFolder(e.target.files).catch((err) =>
              toast.error(t('shell:app.importFolderFailed', { error: String(err) }))
            );
            e.target.value = '';
          }}
        />
        <input
          ref={importXmlInputRef}
          type="file"
          accept=".xml,.opml,text/xml,application/xml"
          multiple
          className="hidden"
          onChange={(e) => {
            void handleImportXmlFiles(e.target.files).catch((err) =>
              toast.error(t('shell:app.importXmlFailed', { error: String(err) }))
            );
            e.target.value = '';
          }}
        />
        <input
          ref={importJsonInputRef}
          type="file"
          accept=".json,application/json"
          multiple
          className="hidden"
          onChange={(e) => {
            void handleImportJsonFiles(e.target.files).catch((err) =>
              toast.error(t('shell:app.importJsonFailed', { error: String(err) }))
            );
            e.target.value = '';
          }}
        />
        <input
          ref={importCsvInputRef}
          type="file"
          accept=".csv,text/csv"
          className="hidden"
          onChange={(e) => {
            void handleImportCsvFile(e.target.files).catch((err) =>
              toast.error(t('shell:app.importCsvFailed', { error: String(err) }))
            );
            e.target.value = '';
          }}
        />

        <ConfirmDialog
          open={forceCloseConfirmOpen}
          onOpenChange={setForceCloseConfirmOpen}
          tone="danger"
          title={t('shell:app.forceCloseTitle')}
          description={t('shell:app.forceCloseDesc')}
          confirmLabel={t('shell:app.forceCloseConfirm')}
          cancelLabel={t('shell:app.forceCloseCancel')}
          onConfirm={() => {
            forceCloseActionRef.current?.();
          }}
        />

        <Toaster
          position="bottom-right"
          theme={resolvedAppColorScheme}
          duration={3000}
          visibleToasts={3}
          toastOptions={{
            className: 'text-xs',
            style: { fontFamily: 'var(--font-ui)' },
          }}
        />

        <Toaster
          id="sedge-countdown"
          position="top-right"
          theme={resolvedAppColorScheme}
          visibleToasts={5}
          expand
          closeButton
          toastOptions={{
            className: 'text-xs',
            style: { fontFamily: 'var(--font-ui)' },
          }}
        />
      </div>
    </TooltipProvider>
  );
}
