import React, { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import { Toaster, toast } from 'sonner';
import {
  Archive,
  ArrowUpDown,
  Check,
  CheckSquare,
  ChevronRight,
  ChevronsDownUp,
  Copy,
  FilePlus,
  FolderOpen,
  FolderPlus,
  Images,
  Pencil,
  Plus,
  RefreshCw,
  Settings,
  Trash2,
} from 'lucide-react';
import { CONTENT_KIND_META, type ContentKind, type WorkspaceNode } from '@sedge/shared-types';
import {
  AssetManagerDialog,
  Button,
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
  DropdownMenuTrigger,
  EmptyState,
  GlobalSearchDialog,
  Input,
  TooltipProvider,
  TrashDialog,
  VirtualizedFileTree,
  WorkspaceTabBar,
  type FileTreeSortMode,
} from '@sedge/ui';
import { getPlatformAdapter } from './platform';
import { isTauriRuntime, pickSaveZipDialog, revealNodeInExplorer } from './platform/tauri-adapter';
import { useWorkspaceStore } from './store/workspace-store';
import { TitleBar } from './components/TitleBar';
import { StageViewer } from './components/StageViewer';
import { SyncBackupDialog } from './components/SyncBackupDialog';
import {
  SettingsPage,
  applyUiTypographySettings,
  loadUiTypographySettings,
} from './components/SettingsPage';

const ALL_KINDS: ContentKind[] = ['document', 'markdown', 'database', 'canvas', 'mindmap'];

export function App() {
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

  const [newFolderParent, setNewFolderParent] = useState<string | null>(null);
  const [newFolderName, setNewFolderName] = useState('');
  const [renameWorkspaceOpen, setRenameWorkspaceOpen] = useState(false);
  const [workspaceNameDraft, setWorkspaceNameDraft] = useState('');
  const [batchMode, setBatchMode] = useState(false);
  const [selectedPaths, setSelectedPaths] = useState<Set<string>>(() => new Set());
  const [sortMode, setSortMode] = useState<FileTreeSortMode>(() => {
    try {
      const saved = window.localStorage.getItem('sedge_tree_sort_mode_v1');
      if (
        saved === 'default' ||
        saved === 'name-asc' ||
        saved === 'name-desc' ||
        saved === 'updated-desc' ||
        saved === 'created-desc'
      ) {
        return saved;
      }
    } catch {
      // ignore
    }
    return 'default';
  });
  const [documentIcons, setDocumentIcons] = useState<Record<string, string>>({});

  const initialized = useWorkspaceStore((s) => s.initialized);
  const resolvedAppColorScheme = useWorkspaceStore((s) => s.resolvedAppColorScheme);
  const sidebarOpen = useWorkspaceStore((s) => s.sidebarOpen);
  const rootPath = useWorkspaceStore((s) => s.rootPath);

  // 按工作空间加载并实时同步文档自定义图标（用于左侧栏目录与顶部标签页）
  useEffect(() => {
    const storageKey = `sedge_doc_icons_v1:${rootPath || 'default'}`;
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
      const detail = (e as CustomEvent<{ relativePath?: string; icon?: string }>).detail;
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
    };
    window.addEventListener('sedge:doc-icon-changed', onDocIconChanged);
    return () => window.removeEventListener('sedge:doc-icon-changed', onDocIconChanged);
  }, [rootPath]);
  const config = useWorkspaceStore((s) => s.config);
  const tree = useWorkspaceStore((s) => s.tree);
  const expandedFolders = useWorkspaceStore((s) => s.expandedFolders);

  const trashItems = useWorkspaceStore((s) => s.trashItems);
  const assets = useWorkspaceStore((s) => s.assets);
  const assetsLoading = useWorkspaceStore((s) => s.assetsLoading);
  const tabs = useWorkspaceStore((s) => s.tabs);
  const activeTabPath = useWorkspaceStore((s) => s.activeTabPath);
  const splitTabPath = useWorkspaceStore((s) => s.splitTabPath);

  const initApp = useWorkspaceStore((s) => s.initApp);
  const pickAndOpenWorkspace = useWorkspaceStore((s) => s.pickAndOpenWorkspace);
  const syncSystemColorScheme = useWorkspaceStore((s) => s.syncSystemColorScheme);
  const setPreferredLinkFormat = useWorkspaceStore((s) => s.setPreferredLinkFormat);
  const renameWorkspace = useWorkspaceStore((s) => s.renameWorkspace);
  const toggleSidebar = useWorkspaceStore((s) => s.toggleSidebar);
  const toggleFolder = useWorkspaceStore((s) => s.toggleFolder);
  const collapseAllFolders = useWorkspaceStore((s) => s.collapseAllFolders);
  const openDocument = useWorkspaceStore((s) => s.openDocument);
  const selectTab = useWorkspaceStore((s) => s.selectTab);
  const closeTab = useWorkspaceStore((s) => s.closeTab);
  const closeOtherTabs = useWorkspaceStore((s) => s.closeOtherTabs);
  const togglePinTab = useWorkspaceStore((s) => s.togglePinTab);
  const closeSplitPane = useWorkspaceStore((s) => s.closeSplitPane);
  const saveDocumentNow = useWorkspaceStore((s) => s.saveDocumentNow);
  const flushAllDirtyDocuments = useWorkspaceStore((s) => s.flushAllDirtyDocuments);
  const createDocument = useWorkspaceStore((s) => s.createDocument);
  const createFolder = useWorkspaceStore((s) => s.createFolder);
  const renameNode = useWorkspaceStore((s) => s.renameNode);
  const moveNode = useWorkspaceStore((s) => s.moveNode);
  const uploadAsset = useWorkspaceStore((s) => s.uploadAsset);
  const trashNode = useWorkspaceStore((s) => s.trashNode);
  const restoreTrashItem = useWorkspaceStore((s) => s.restoreTrashItem);
  const permanentlyDeleteTrashItem = useWorkspaceStore((s) => s.permanentlyDeleteTrashItem);
  const refreshAssets = useWorkspaceStore((s) => s.refreshAssets);
  const importAssetsFromDialog = useWorkspaceStore((s) => s.importAssetsFromDialog);
  const deleteAssets = useWorkspaceStore((s) => s.deleteAssets);
  const resolveAssetUrl = useWorkspaceStore((s) => s.resolveAssetUrl);
  const rebuildSearchIndex = useWorkspaceStore((s) => s.rebuildSearchIndex);

  useEffect(() => {
    applyUiTypographySettings(loadUiTypographySettings());
    void initApp().catch((err) => {
      toast.error(`初始化工作空间失败：${String(err)}`);
    });
  }, [initApp]);

  useEffect(() => {
    document.documentElement.dataset.appTheme = resolvedAppColorScheme;
  }, [resolvedAppColorScheme]);

  useEffect(() => {
    if (!window.matchMedia) return;
    const mq = window.matchMedia('(prefers-color-scheme: dark)');
    const handler = () => syncSystemColorScheme();
    mq.addEventListener('change', handler);
    return () => mq.removeEventListener('change', handler);
  }, [syncSystemColorScheme]);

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

  // 窗口关闭前立即刷盘未保存修改
  useEffect(() => {
    const onBeforeUnload = () => {
      void flushAllDirtyDocuments();
    };
    window.addEventListener('beforeunload', onBeforeUnload);
    return () => window.removeEventListener('beforeunload', onBeforeUnload);
  }, [flushAllDirtyDocuments]);

  // 集中快捷键监听
  useEffect(() => {
    const onKeyDown = (e: KeyboardEvent) => {
      const mod = e.ctrlKey || e.metaKey;
      if (mod && e.key.toLowerCase() === 'k') {
        e.preventDefault();
        setSearchOpen((v) => !v);
      } else if (mod && e.key === '\\') {
        e.preventDefault();
        toggleSidebar();
      } else if (mod && e.key.toLowerCase() === 's') {
        e.preventDefault();
        if (activeTabPath) {
          void saveDocumentNow(activeTabPath).then(() => toast.success('已原子保存至本地文件'));
        }
      }
    };
    window.addEventListener('keydown', onKeyDown);
    return () => window.removeEventListener('keydown', onKeyDown);
  }, [activeTabPath, saveDocumentNow, toggleSidebar]);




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
        toast.success(`已插入并自动归集 ${picked.length} 个图片附件`);
      } catch (err) {
        toast.error(`导入图片失败：${String(err)}`);
      }
    })();
  };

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
      toast.success('已从本地开放文件无损重建 SQLite 检索索引');
    } catch (err) {
      toast.error(`重建索引失败：${String(err)}`);
    }
  };

  const handleConfirmCreateFolder = async () => {
    if (newFolderParent === null) return;
    const name = newFolderName.trim();
    if (!name) return;
    try {
      await createFolder(newFolderParent, name);
      setNewFolderParent(null);
      setNewFolderName('');
      toast.success(`已创建文件夹「${name}」`);
    } catch (err) {
      toast.error(String(err));
    }
  };

  return (
    <TooltipProvider>
      <div className="sedge-app-shell flex h-screen w-screen flex-col overflow-hidden text-[var(--fg-primary)]">
        <TitleBar onOpenSearch={() => setSearchOpen(true)} />

        <div className="relative flex min-h-0 flex-1 overflow-hidden">
          {/* 左侧可折叠工作空间侧边栏（进入设置页时隐藏，避免透出在设置侧栏毛玻璃后方） */}
          {sidebarOpen && (
            <aside
              className={
                settingsOpen
                  ? 'hidden'
                  : 'sedge-sidebar-glass relative flex w-[256px] shrink-0 flex-col border-r border-[var(--border-subtle)]'
              }
            >
              <div className="flex items-center justify-between gap-1.5 border-b border-[var(--border-subtle)] px-2.5 py-2">
                <DropdownMenu>
                  <ContextMenu>
                    <ContextMenuTrigger asChild>
                      <DropdownMenuTrigger asChild>
                        <button
                          type="button"
                          className="flex min-w-0 flex-1 items-center gap-2 rounded-md px-1.5 py-1.5 text-left transition-colors hover:bg-[var(--bg-hover)] cursor-pointer"
                        >
                          <span className="flex h-6 w-6 shrink-0 items-center justify-center rounded-md border border-[var(--border-default)] bg-[var(--bg-surface)] text-xs font-semibold text-[var(--fg-primary)]">
                            {(config?.name ?? 'S').slice(0, 1)}
                          </span>
                          <div className="min-w-0 flex-1 truncate text-[0.8125rem] font-medium text-[var(--fg-primary)]">
                            {config?.name ?? 'Sedge 知识库'}
                          </div>
                        </button>
                      </DropdownMenuTrigger>
                    </ContextMenuTrigger>

                    <ContextMenuContent className="w-52">
                    <ContextMenuSub>
                      <ContextMenuSubTrigger>
                        <FilePlus className="h-3.5 w-3.5 text-[var(--fg-muted)]" />
                        <span className="flex-1">新建文档</span>
                        <ChevronRight className="h-3.5 w-3.5 text-[var(--fg-muted)]" />
                      </ContextMenuSubTrigger>
                      <ContextMenuSubContent>
                        {ALL_KINDS.map((kind) => (
                          <ContextMenuItem
                            key={kind}
                            onSelect={() => {
                              void createDocument('', kind).then((n) =>
                                toast.success(`已新建${CONTENT_KIND_META[kind].shortLabel}「${n.name}」`)
                              );
                            }}
                          >
                            <ContentKindIcon kind={kind} className="h-3.5 w-3.5" />
                            <span>{CONTENT_KIND_META[kind].label}</span>
                          </ContextMenuItem>
                        ))}
                      </ContextMenuSubContent>
                    </ContextMenuSub>

                    <ContextMenuItem
                      onSelect={() => {
                        setNewFolderParent('');
                        setNewFolderName('');
                      }}
                    >
                      <FolderPlus className="h-3.5 w-3.5 text-[var(--fg-muted)]" />
                      新建文件夹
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
                      <CheckSquare className="h-3.5 w-3.5 text-[var(--fg-muted)]" />
                      {batchMode ? '退出批量管理' : '批量管理'}
                    </ContextMenuItem>

                    <ContextMenuItem
                      onSelect={() => {
                        collapseAllFolders();
                        toast.success('已折叠全部文件夹');
                      }}
                    >
                      <ChevronsDownUp className="h-3.5 w-3.5 text-[var(--fg-muted)]" />
                      全部折叠
                    </ContextMenuItem>

                    <ContextMenuItem
                      onSelect={() => {
                        setWorkspaceNameDraft(config?.name ?? 'Sedge 知识库');
                        setRenameWorkspaceOpen(true);
                      }}
                    >
                      <Pencil className="h-3.5 w-3.5 text-[var(--fg-muted)]" />
                      重命名
                    </ContextMenuItem>

                    <ContextMenuSub>
                      <ContextMenuSubTrigger>
                        <ArrowUpDown className="h-3.5 w-3.5 text-[var(--fg-muted)]" />
                        <span className="flex-1">排序</span>
                        <ChevronRight className="h-3.5 w-3.5 text-[var(--fg-muted)]" />
                      </ContextMenuSubTrigger>
                      <ContextMenuSubContent>
                        {(
                          [
                            ['default', '默认顺序'],
                            ['name-asc', '名称 (A → Z)'],
                            ['name-desc', '名称 (Z → A)'],
                            ['updated-desc', '最近修改'],
                            ['created-desc', '创建时间'],
                          ] as Array<[FileTreeSortMode, string]>
                        ).map(([mode, label]) => (
                          <ContextMenuItem
                            key={mode}
                            onSelect={() => {
                              setSortMode(mode);
                              try {
                                window.localStorage.setItem('sedge_tree_sort_mode_v1', mode);
                              } catch {
                                // ignore
                              }
                            }}
                          >
                            <Check
                              className={`h-3.5 w-3.5 ${
                                sortMode === mode ? 'opacity-100 text-[var(--accent)]' : 'opacity-0'
                              }`}
                            />
                            <span>{label}</span>
                          </ContextMenuItem>
                        ))}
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
                        <FolderOpen className="h-3.5 w-3.5 text-[var(--fg-muted)]" />
                        在文件资源管理器中打开
                      </ContextMenuItem>
                    )}

                    <ContextMenuItem
                      onSelect={() => {
                        const adapter = getPlatformAdapter();
                        if (!rootPath || !adapter.exportVaultZip) {
                          toast.error('当前运行环境暂不支持导出压缩包');
                          return;
                        }
                        void (async () => {
                          let targetZipPath: string | undefined;
                          if (isTauriRuntime()) {
                            const safeName = (config?.name ?? 'Sedge')
                              .replace(/[\\/:*?"<>|]/g, '_')
                              .trim() || 'Sedge';
                            const stamp = new Date().toISOString().slice(0, 10);
                            const picked = await pickSaveZipDialog(`${safeName}-${stamp}.zip`);
                            if (!picked) return;
                            targetZipPath = picked;
                          }
                          await flushAllDirtyDocuments();
                          const res = await adapter.exportVaultZip!(rootPath, targetZipPath);
                          toast.success(`已导出压缩包（${res.fileCount} 个文件）：${res.outputPath}`);
                        })().catch((e) => toast.error(`导出失败：${String(e)}`));
                      }}
                    >
                      <Archive className="h-3.5 w-3.5 text-[var(--fg-muted)]" />
                      导出为压缩包
                    </ContextMenuItem>

                    <ContextMenuItem
                      onSelect={() => {
                        if (!rootPath) {
                          toast.error('当前无可用的工作空间路径');
                          return;
                        }
                        void navigator.clipboard
                          ?.writeText(rootPath)
                          .then(() => toast.success('已复制空间路径'))
                          .catch(() => toast.error('复制路径失败'));
                      }}
                    >
                      <Copy className="h-3.5 w-3.5 text-[var(--fg-muted)]" />
                      复制路径
                    </ContextMenuItem>
                  </ContextMenuContent>
                </ContextMenu>

                <DropdownMenuContent align="start" className="w-64">
                  {isTauriRuntime() ? (
                    <DropdownMenuItem onSelect={() => void pickAndOpenWorkspace()}>
                      <FolderOpen className="h-3.5 w-3.5 text-[var(--fg-muted)]" />
                      打开或新建本地 Vault 目录…
                    </DropdownMenuItem>
                  ) : (
                    <DropdownMenuItem disabled>
                      <FolderOpen className="h-3.5 w-3.5 text-[var(--fg-muted)]" />
                      桌面端运行可挂载任意本地目录
                    </DropdownMenuItem>
                  )}
                  <DropdownMenuSeparator />
                  <DropdownMenuItem
                    onSelect={() =>
                      void setPreferredLinkFormat('relative-markdown').then(() =>
                        toast.success('双链写入格式已设为：标准相对 Markdown 链接')
                      )
                    }
                  >
                    <Check
                      className={`h-3.5 w-3.5 ${
                        (config?.preferredLinkFormat ?? 'relative-markdown') ===
                        'relative-markdown'
                          ? 'opacity-100 text-[var(--accent)]'
                          : 'opacity-0'
                      }`}
                    />
                    新建双链：标准相对链接 [标题](./路径)
                  </DropdownMenuItem>
                  <DropdownMenuItem
                    onSelect={() =>
                      void setPreferredLinkFormat('wikilink').then(() =>
                        toast.success('双链写入格式已设为：WikiLink [[路径]]')
                      )
                    }
                  >
                    <Check
                      className={`h-3.5 w-3.5 ${
                        config?.preferredLinkFormat === 'wikilink'
                          ? 'opacity-100 text-[var(--accent)]'
                          : 'opacity-0'
                      }`}
                    />
                    新建双链：WikiLink [[路径]]
                  </DropdownMenuItem>
                  <DropdownMenuSeparator />
                  <DropdownMenuItem onSelect={handleOpenAssetManager}>
                    <Images className="h-3.5 w-3.5 text-[var(--fg-muted)]" />
                    附件库与孤立清理 ({assets.length})
                  </DropdownMenuItem>
                  <DropdownMenuItem onSelect={() => void handleRebuildIndex()}>
                    <RefreshCw className="h-3.5 w-3.5 text-[var(--fg-muted)]" />
                    重建 SQLite 派生索引
                  </DropdownMenuItem>
                  <DropdownMenuItem onSelect={() => setTrashOpen(true)}>
                    <Trash2 className="h-3.5 w-3.5 text-[var(--fg-muted)]" />
                    回收站 ({trashItems.length})
                  </DropdownMenuItem>
                </DropdownMenuContent>
              </DropdownMenu>

                <DropdownMenu>
                  <DropdownMenuTrigger asChild>
                    <Button variant="secondary" size="icon" title="新建内容">
                      <Plus className="h-4 w-4 text-[var(--sidebar-icon)]" />
                    </Button>
                  </DropdownMenuTrigger>
                  <DropdownMenuContent align="end">
                    {ALL_KINDS.map((kind) => (
                      <DropdownMenuItem
                        key={kind}
                        onSelect={() => {
                          void createDocument('', kind).then((n) =>
                            toast.success(`已新建${CONTENT_KIND_META[kind].shortLabel}「${n.name}」`)
                          );
                        }}
                      >
                        <ContentKindIcon kind={kind} className="h-3.5 w-3.5" />
                        新建{CONTENT_KIND_META[kind].label}
                      </DropdownMenuItem>
                    ))}
                    <DropdownMenuSeparator />
                    <DropdownMenuItem
                      onSelect={() => {
                        setNewFolderParent('');
                        setNewFolderName('');
                      }}
                    >
                      <FolderPlus className="h-3.5 w-3.5 text-[var(--fg-muted)]" />
                      新建文件夹
                    </DropdownMenuItem>
                  </DropdownMenuContent>
                </DropdownMenu>
              </div>

              {batchMode && (
                <div className="flex items-center justify-between gap-1 border-b border-[var(--border-subtle)] bg-[var(--accent-soft)]/50 px-2.5 py-1.5 text-xs">
                  <span className="truncate font-medium text-[var(--fg-primary)]">
                    已选 {selectedPaths.size} 项
                  </span>
                  <div className="flex shrink-0 items-center gap-1">
                    <Button
                      variant="ghost"
                      size="xs"
                      disabled={selectedPaths.size === 0}
                      onClick={() => {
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
                        const targets = Array.from(selectedPaths)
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
                          toast.success(`已批量移入回收站 ${count} 项`);
                        })().catch((e) => toast.error(String(e)));
                      }}
                      className="text-[var(--danger)] hover:bg-[var(--danger-soft)]"
                    >
                      删除
                    </Button>
                    <Button
                      variant="ghost"
                      size="xs"
                      onClick={() => {
                        setBatchMode(false);
                        setSelectedPaths(new Set());
                      }}
                    >
                      完成
                    </Button>
                  </div>
                </div>
              )}

              {!initialized ? (
                <div className="p-4 text-xs text-[var(--fg-muted)]">正在加载知识库目录…</div>
              ) : (
                <VirtualizedFileTree
                  nodes={tree}
                  activePath={activeTabPath}
                  expandedFolders={expandedFolders}
                  documentIcons={documentIcons}
                  sortMode={sortMode}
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
                  onToggleFolder={toggleFolder}
                  onOpenDocument={(node) => void openDocument(node.relativePath)}
                  onOpenSplitDocument={(node) =>
                    void openDocument(node.relativePath, { inSplit: true })
                  }
                  onCreateDocument={(parent, kind) => {
                    void createDocument(parent, kind).then((n) =>
                      toast.success(`已新建${CONTENT_KIND_META[kind].shortLabel}「${n.name}」`)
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
                        `已在「${parentDoc.name}」下新建子${CONTENT_KIND_META[kind].shortLabel}「${created.name}」`
                      );
                    })().catch((e) => toast.error(String(e)));
                  }}
                  onCreateFolder={(parent) => {
                    setNewFolderParent(parent);
                    setNewFolderName('');
                  }}
                  onRenameNode={(node, nextName) => {
                    void renameNode(node, nextName)
                      .then(() => toast.success(`已重命名为「${nextName}」并同步更新全库引用`))
                      .catch((e) => toast.error(String(e)));
                  }}
                  onMoveNode={(src, targetFolder) => {
                    void moveNode(src, targetFolder)
                      .then(() =>
                        toast.success('已移动并同步重算附件路径、双向链接与主题元数据')
                      )
                      .catch((e) => toast.error(String(e)));
                  }}
                  onTrashNode={(node) => {
                    void trashNode(node)
                      .then(() => toast.success(`已移入回收站「${node.name}」`))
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

              {/* 侧栏底部设置入口（无边线、无额外背景色或模糊条，列表文字靠 mask 平滑淡出） */}
              <div className="pointer-events-none absolute inset-x-0 bottom-0 p-2">
                <button
                  type="button"
                  onClick={() => setSettingsOpen(true)}
                  title="软件设置"
                  className="pointer-events-auto flex w-full items-center gap-2 rounded-lg px-2.5 py-1.5 text-sm text-[var(--fg-secondary)] transition-colors hover:bg-[var(--bg-hover)] hover:text-[var(--fg-primary)] cursor-pointer"
                >
                  <Settings className="h-4 w-4 shrink-0 text-[var(--sidebar-icon)]" />
                  <span>设置</span>
                </button>
              </div>
            </aside>
          )}

          {/* 中部多标签与分屏主内容舞台（为已打开的标签页保留独立撤销栈实例） */}
          <main
            className={
              settingsOpen
                ? 'hidden'
                : 'flex min-w-0 flex-1 flex-col overflow-hidden bg-[var(--bg-surface)]'
            }
          >
            <WorkspaceTabBar
              tabs={tabs}
              activePath={activeTabPath}
              documentIcons={documentIcons}
              onSelectTab={(p) => void selectTab(p)}
              onCloseTab={closeTab}
              onCloseOtherTabs={closeOtherTabs}
              onTogglePinTab={togglePinTab}
              onSplitRight={(p) => void openDocument(p, { inSplit: true })}
            />

            {activeTabPath ? (
              <div className="flex min-h-0 flex-1 divide-x divide-[var(--border-subtle)] overflow-hidden">
                {/* 主窗格：常驻挂载已打开的标签页，非活跃标签隐藏以完整保留各标签独立 Undo/Redo 历史栈 */}
                <div className="relative flex min-h-0 min-w-0 flex-1 overflow-hidden">
                  {tabs.map((tab) => {
                    const isActive = tab.relativePath === activeTabPath;
                    // 若该标签目前也在右侧分屏打开，主窗格仅在它成为主活跃标签时渲染避免同路径双写冲突
                    const skipBecauseOnlyInSplit =
                      !isActive && tab.relativePath === splitTabPath;
                    if (skipBecauseOnlyInSplit) return null;
                    return (
                      <div
                        key={tab.relativePath}
                        className={
                          isActive
                            ? 'flex min-h-0 min-w-0 flex-1 flex-col overflow-hidden'
                            : 'hidden'
                        }
                      >
                        <StageViewer
                          relativePath={tab.relativePath}
                          onOpenAssetPicker={handleOpenAssetPicker}
                        />
                      </div>
                    );
                  })}
                </div>

                {/* 右侧对照分屏窗格 */}
                {splitTabPath && splitTabPath !== activeTabPath && (
                  <StageViewer
                    key={`split::${splitTabPath}`}
                    relativePath={splitTabPath}
                    isSplitPane
                    onCloseSplit={closeSplitPane}
                    onOpenAssetPicker={handleOpenAssetPicker}
                  />
                )}
              </div>
            ) : (
              <EmptyState
                className="flex-1"
                title="欢迎回到 Sedge"
                description="从左侧目录树选择一篇笔记，或快速新建 Markdown、富文本、画板、思维导图与数据库。"
                action={
                  <div className="flex flex-wrap justify-center gap-2">
                    {ALL_KINDS.map((kind) => (
                      <Button
                        key={kind}
                        variant="secondary"
                        size="sm"
                        onClick={() => void createDocument('', kind)}
                      >
                        <ContentKindIcon kind={kind} className="h-3.5 w-3.5" />
                        新建{CONTENT_KIND_META[kind].shortLabel}
                      </Button>
                    ))}
                  </div>
                }
              />
            )}
          </main>

          {/* 独立软件设置页面：从左往右平滑展开 */}
          <SettingsPage
            open={settingsOpen}
            onClose={() => setSettingsOpen(false)}
            onOpenAssets={handleOpenAssetManager}
            onOpenSyncBackup={() => setSyncBackupOpen(true)}
            onOpenTrash={() => setTrashOpen(true)}
            onRebuildIndex={() => void handleRebuildIndex()}
            onPreferredLinkFormatChanged={(fmt) =>
              toast.success(
                fmt === 'wikilink'
                  ? '双链写入格式已设为：WikiLink [[路径]]'
                  : '双链写入格式已设为：标准相对 Markdown 链接'
              )
            }
            onDocumentThemeChanged={(name) =>
              toast.success(`已统一应用文档排版主题「${name}」`)
            }
          />
        </div>

        {/* 全局搜索与命令面板 (Ctrl/Cmd + K) */}
        <GlobalSearchDialog
          open={searchOpen}
          onOpenChange={setSearchOpen}
          onSearch={handleSearch}
          onSelectResult={(item) => void openDocument(item.relativePath)}
          onQuickCreate={(kind) => void createDocument('', kind)}
          onRebuildIndex={() => void handleRebuildIndex()}
        />

        {/* 统一附件选择器与孤立资源清理面板 */}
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
            toast.success(`已安全清理 ${count} 个未引用孤立附件`);
          }}
          onRefresh={refreshAssets}
        />

        {/* 回收站弹窗 */}
        <TrashDialog
          open={trashOpen}
          onOpenChange={setTrashOpen}
          items={trashItems}
          onRestore={(id) =>
            void restoreTrashItem(id).then(() => toast.success('已从回收站还原'))
          }
          onPermanentDelete={(id) =>
            void permanentlyDeleteTrashItem(id).then(() => toast.success('已彻底删除'))
          }
        />

        {/* 第四阶段：本地快照、整库 ZIP 备份与多端增量同步/冲突合并弹窗 */}
        <SyncBackupDialog open={syncBackupOpen} onOpenChange={setSyncBackupOpen} />

        {/* 新建文件夹弹窗 */}
        <Dialog
          open={newFolderParent !== null}
          onOpenChange={(open) => {
            if (!open) setNewFolderParent(null);
          }}
        >
          <DialogContent
            title="新建文件夹"
            description={
              newFolderParent
                ? `将在 notes/${newFolderParent} 下创建子文件夹`
                : '将在知识库根目录 notes/ 下创建文件夹'
            }
            className="max-w-sm"
          >
            <form
              onSubmit={(e) => {
                e.preventDefault();
                void handleConfirmCreateFolder();
              }}
              className="space-y-3"
            >
              <Input
                autoFocus
                value={newFolderName}
                onChange={(e) => setNewFolderName(e.target.value)}
                placeholder="输入文件夹名称…"
              />
              <div className="flex justify-end gap-2">
                <Button variant="ghost" size="sm" onClick={() => setNewFolderParent(null)}>
                  取消
                </Button>
                <Button variant="primary" size="sm" type="submit">
                  创建
                </Button>
              </div>
            </form>
          </DialogContent>
        </Dialog>

        {/* 重命名笔记空间弹窗 */}
        <Dialog open={renameWorkspaceOpen} onOpenChange={setRenameWorkspaceOpen}>
          <DialogContent title="重命名笔记空间" className="max-w-sm">
            <form
              onSubmit={(e) => {
                e.preventDefault();
                const trimmed = workspaceNameDraft.trim();
                if (!trimmed) return;
                void renameWorkspace(trimmed)
                  .then(() => {
                    setRenameWorkspaceOpen(false);
                    toast.success(`空间已重命名为「${trimmed}」`);
                  })
                  .catch((err) => toast.error(String(err)));
              }}
              className="space-y-3"
            >
              <Input
                autoFocus
                value={workspaceNameDraft}
                onChange={(e) => setWorkspaceNameDraft(e.target.value)}
                placeholder="输入新的空间名称…"
              />
              <div className="flex justify-end gap-2">
                <Button
                  variant="ghost"
                  size="sm"
                  onClick={() => setRenameWorkspaceOpen(false)}
                >
                  取消
                </Button>
                <Button variant="primary" size="sm" type="submit">
                  保存
                </Button>
              </div>
            </form>
          </DialogContent>
        </Dialog>

        <Toaster
          position="bottom-right"
          theme={resolvedAppColorScheme}
          toastOptions={{
            className: 'text-xs',
            style: { fontFamily: 'var(--font-ui)' },
          }}
        />
      </div>
    </TooltipProvider>
  );
}
