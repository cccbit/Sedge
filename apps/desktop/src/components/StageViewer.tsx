import React, { Suspense, lazy, useEffect, useMemo, useRef, useState } from 'react';
import { toast } from 'sonner';
import {
  AlertTriangle,
  AlignLeft,
  Check,
  ChevronLeft,
  ChevronRight,
  Columns2,
  CopyPlus,
  Download,
  Eye,
  FileOutput,
  FileVideo,
  FolderOpen,
  GitCompare,
  Lock,
  LockOpen,
  MoreHorizontal,
  PanelLeftClose,
  PanelLeftOpen,
  Paperclip,
  Search,
  SlidersHorizontal,
  Trash2,
  X,
} from 'lucide-react';
import {
  documentThemeToCssVariables,
  extractSemanticDocumentView,
  getAllDocumentThemes,
  getParentFolder,
  inferContentKindFromPath,
  resolveDocumentTheme,
  stripContentExtension,
} from '@sedge/core';
import type { ContentKind, WorkspaceNode } from '@sedge/shared-types';
import {
  Button,
  EditorErrorBoundary,
  ExternalConflictDiffDialog,
  LossyConvertDialog,
  type LossyWarningItem,
} from '@sedge/ui';
import {
  flattenWorkspaceDocSuggestions,
  useWorkspaceStore,
} from '../store/workspace-store';
import {
  applyUiTypographySettings,
  loadUiTypographySettings,
  type DocOutlinePositionId,
} from './SettingsPage';
import { isTauriRuntime, revealNodeInExplorer } from '../platform/tauri-adapter';

const LazyMarkdownEditor = lazy(() =>
  import('@sedge/module-markdown').then((m) => ({ default: m.MarkdownEditor }))
);

const LazyRichDocumentEditor = lazy(() =>
  import('@sedge/module-document').then((m) => ({ default: m.RichDocumentEditor }))
);

const LazyCanvasEditor = lazy(() =>
  import('@sedge/module-canvas').then((m) => ({ default: m.CanvasEditor }))
);

const LazyMindmapEditor = lazy(() =>
  import('@sedge/module-mindmap').then((m) => ({ default: m.MindmapEditor }))
);

const LazyDatabaseEditor = lazy(() =>
  import('@sedge/module-database').then((m) => ({ default: m.DatabaseEditor }))
);

export interface StageViewerProps {
  readonly relativePath: string;
  readonly isSplitPane?: boolean;
  readonly onCloseSplit?: () => void;
  readonly onOpenAssetPicker?: (
    onSelect: (assetSubPath: string, fileName: string) => void
  ) => void;
}

function findWorkspaceNode(
  nodes: readonly WorkspaceNode[],
  targetPath: string
): WorkspaceNode | null {
  for (const node of nodes) {
    if (node.relativePath === targetPath) return node;
    if (node.children?.length) {
      const found = findWorkspaceNode(node.children, targetPath);
      if (found) return found;
    }
  }
  return null;
}

export function StageViewer({
  relativePath,
  isSplitPane,
  onCloseSplit,
  onOpenAssetPicker,
}: StageViewerProps) {
  const [diffDialogOpen, setDiffDialogOpen] = useState(false);
  const [outlineCollapsed, setOutlineCollapsed] = useState(true);
  const [outlineAnchorTop, setOutlineAnchorTop] = useState<number>(42);
  const [outlinePosition, setOutlinePosition] = useState<'left' | 'right' | 'off'>(() => {
    const raw = document.documentElement.dataset.docOutlinePosition;
    return raw === 'right' || raw === 'off' ? raw : 'left';
  });
  const [showDocInfo, setShowDocInfo] = useState<boolean>(
    () => document.documentElement.dataset.showDocInfo === 'true'
  );
  const [showDocProperties, setShowDocProperties] = useState<boolean>(
    () => document.documentElement.dataset.showDocProperties === 'true'
  );
  const [pageMenuOpen, setPageMenuOpen] = useState(false);
  const [pageMenuView, setPageMenuView] = useState<'main' | 'page-settings' | 'view'>('main');
  const pageMenuRef = useRef<HTMLDivElement | null>(null);
  const [findReplaceRequest, setFindReplaceRequest] = useState<{
    mode: 'find' | 'replace';
    token: number;
  } | null>(null);
  const [insertMediaRequest, setInsertMediaRequest] = useState<{
    kind: 'video' | 'file';
    token: number;
  } | null>(null);
  const [convertDialogState, setConvertDialogState] = useState<{
    open: boolean;
    markdown: string;
    warnings: LossyWarningItem[];
  }>({ open: false, markdown: '', warnings: [] });

  const rootPath = useWorkspaceStore((s) => s.rootPath);
  const content = useWorkspaceStore((s) => s.documentContents[relativePath] ?? '');
  const contentRevision = useWorkspaceStore((s) => s.contentRevisions[relativePath] ?? 0);
  const config = useWorkspaceStore((s) => s.config);
  const globalDefaultDocumentThemeId = useWorkspaceStore((s) => s.globalDefaultDocumentThemeId);
  const customThemes = useWorkspaceStore((s) => s.customThemes);
  const resolvedAppColorScheme = useWorkspaceStore((s) => s.resolvedAppColorScheme);
  const externalModified = useWorkspaceStore((s) => Boolean(s.externalModifiedPaths[relativePath]));
  const externalDiskSnapshot = useWorkspaceStore(
    (s) => s.externalDiskSnapshots[relativePath] ?? ''
  );
  const tree = useWorkspaceStore((s) => s.tree);
  const outlineJump = useWorkspaceStore((s) => s.outlineJump);
  const sidebarOpen = useWorkspaceStore((s) => s.sidebarOpen);
  const docMetaEntry = useWorkspaceStore((s) => s.docMetaStore.entries[relativePath]);

  const updateDocumentDraft = useWorkspaceStore((s) => s.updateDocumentDraft);
  const reloadExternalDocument = useWorkspaceStore((s) => s.reloadExternalDocument);
  const saveDirtyTabAsCopyAndReloadExternal = useWorkspaceStore(
    (s) => s.saveDirtyTabAsCopyAndReloadExternal
  );
  const dismissExternalNotice = useWorkspaceStore((s) => s.dismissExternalNotice);
  const openOrCreateLinkedDocument = useWorkspaceStore((s) => s.openOrCreateLinkedDocument);
  const uploadAsset = useWorkspaceStore((s) => s.uploadAsset);
  const resolveAssetUrl = useWorkspaceStore((s) => s.resolveAssetUrl);
  const createDocument = useWorkspaceStore((s) => s.createDocument);
  const renameNode = useWorkspaceStore((s) => s.renameNode);
  const jumpToOutlineAnchor = useWorkspaceStore((s) => s.jumpToOutlineAnchor);
  const toggleSidebar = useWorkspaceStore((s) => s.toggleSidebar);
  const openDocument = useWorkspaceStore((s) => s.openDocument);
  const trashNode = useWorkspaceStore((s) => s.trashNode);
  const setDocumentThemeOverride = useWorkspaceStore((s) => s.setDocumentThemeOverride);
  const updateDocumentMetadata = useWorkspaceStore((s) => s.updateDocumentMetadata);

  const contentKind: ContentKind = inferContentKindFromPath(relativePath) ?? 'markdown';
  const isTextDocument = contentKind === 'markdown' || contentKind === 'document';
  const fileName = relativePath.split('/').pop() ?? relativePath;
  const title = stripContentExtension(fileName);

  const isPageLocked = Boolean(docMetaEntry?.locked);
  const pageWidthOverride = docMetaEntry?.pageWidth;
  const titleStyleOverride = docMetaEntry?.titleStyle;
  const docThemeOverride = docMetaEntry?.documentThemeId ?? 'inherit';

  const linkSuggestions = useMemo(() => flattenWorkspaceDocSuggestions(tree), [tree]);
  const currentNode = useMemo(() => findWorkspaceNode(tree, relativePath), [tree, relativePath]);
  const allDocThemes = useMemo(() => getAllDocumentThemes(customThemes), [customThemes]);

  // 应用当前页面覆盖或软件设置中的文档排版主题
  const resolvedTheme = useMemo(
    () =>
      resolveDocumentTheme({
        documentThemeId: docThemeOverride,
        workspaceDefaultThemeId: config?.defaultDocumentThemeId,
        globalDefaultThemeId: globalDefaultDocumentThemeId,
        customThemes,
        resolvedAppColorScheme,
      }),
    [
      docThemeOverride,
      config?.defaultDocumentThemeId,
      globalDefaultDocumentThemeId,
      customThemes,
      resolvedAppColorScheme,
    ]
  );

  // 监听设置-外观-文档大纲/文档信息/文档属性变化
  useEffect(() => {
    const onAppearanceChanged = (e: Event) => {
      const detail = (
        e as CustomEvent<{
          docOutlinePosition?: 'left' | 'right' | 'off';
          showDocInfo?: boolean;
          showDocProperties?: boolean;
        }>
      ).detail;
      if (detail?.docOutlinePosition) {
        setOutlinePosition(detail.docOutlinePosition);
      }
      if (typeof detail?.showDocInfo === 'boolean') {
        setShowDocInfo(detail.showDocInfo);
      }
      if (typeof detail?.showDocProperties === 'boolean') {
        setShowDocProperties(detail.showDocProperties);
      }
    };
    window.addEventListener('sedge:doc-appearance-changed', onAppearanceChanged);
    return () => window.removeEventListener('sedge:doc-appearance-changed', onAppearanceChanged);
  }, []);

  // 切换文档时关闭页面菜单
  useEffect(() => {
    setPageMenuOpen(false);
    setPageMenuView('main');
  }, [relativePath]);

  // 点击外部或按 Escape 关闭右上角页面菜单
  useEffect(() => {
    if (!pageMenuOpen) return;
    const onPointerDown = (e: MouseEvent) => {
      if (pageMenuRef.current && !pageMenuRef.current.contains(e.target as Node)) {
        setPageMenuOpen(false);
        setPageMenuView('main');
      }
    };
    const onKeyDown = (e: KeyboardEvent) => {
      if (e.key === 'Escape') {
        setPageMenuOpen(false);
        setPageMenuView('main');
      }
    };
    window.addEventListener('mousedown', onPointerDown);
    window.addEventListener('keydown', onKeyDown);
    return () => {
      window.removeEventListener('mousedown', onPointerDown);
      window.removeEventListener('keydown', onKeyDown);
    };
  }, [pageMenuOpen]);

  // 文档语义视图（大纲与字数统计）
  const semanticView = useMemo(() => {
    if (!isTextDocument) return null;
    return extractSemanticDocumentView(relativePath, contentKind, content);
  }, [relativePath, contentKind, content, isTextDocument]);

  const outlineItems = semanticView?.outline ?? [];

  const docStats = useMemo(() => {
    if (!semanticView) return null;
    const plain = semanticView.plainText.trim();
    if (!plain) return { wordCount: 0, charCount: 0, readingMinutes: 1 };
    const cjkCount = (plain.match(/[\u4e00-\u9fff\u3040-\u30ff\uac00-\ud7af]/g) ?? []).length;
    const latinWords = (
      plain
        .replace(/[\u4e00-\u9fff\u3040-\u30ff\uac00-\ud7af]/g, ' ')
        .match(/[A-Za-z0-9_'-]+/g) ?? []
    ).length;
    const wordCount = cjkCount + latinWords;
    const charCount = plain.replace(/\s+/g, '').length;
    const readingMinutes = Math.max(1, Math.ceil(wordCount / 300));
    return { wordCount, charCount, readingMinutes };
  }, [semanticView]);

  const docCssVars = useMemo(
    () => documentThemeToCssVariables(resolvedTheme) as React.CSSProperties,
    [resolvedTheme]
  );

  const scrollToLine = useMemo(() => {
    if (!outlineJump || outlineJump.relativePath !== relativePath) return null;
    const m = /^line-(\d+)$/.exec(outlineJump.anchorId);
    if (!m) return null;
    return { line: Number(m[1]), token: outlineJump.token };
  }, [outlineJump, relativePath]);

  const scrollToBlockId = useMemo(() => {
    if (!outlineJump || outlineJump.relativePath !== relativePath) return null;
    if (outlineJump.anchorId.startsWith('line-')) return null;
    return { blockId: outlineJump.anchorId, token: outlineJump.token };
  }, [outlineJump, relativePath]);

  const handleOpenLink = (rawTarget: string) => {
    void openOrCreateLinkedDocument(relativePath, rawTarget)
      .then((res) => {
        if (res.created) {
          toast.success(`已自动创建悬空引用笔记「${res.path}」并闭合双链`);
        }
      })
      .catch((err) => toast.error(`打开链接失败：${String(err)}`));
  };

  const handleRequestConvertDocToMd = async (currentJson: string) => {
    try {
      const { richDocumentToMarkdownWithReport } = await import('@sedge/module-document');
      const result = richDocumentToMarkdownWithReport(currentJson);
      setConvertDialogState({
        open: true,
        markdown: result.markdown,
        warnings: result.warnings,
      });
    } catch (err) {
      toast.error(`转换预览失败：${String(err)}`);
    }
  };

  const handleConfirmSaveDocAsMarkdown = async () => {
    try {
      const parent = getParentFolder(relativePath);
      const created = await createDocument(
        parent,
        'markdown',
        `${title} (Markdown)`,
        convertDialogState.markdown
      );
      setConvertDialogState((s) => ({ ...s, open: false }));
      toast.success(`已另存为 Markdown 笔记「${created.name}」（原文档已完整保留）`);
    } catch (err) {
      toast.error(`另存为 Markdown 失败：${String(err)}`);
    }
  };

  const handleConvertMarkdownToRichDoc = async () => {
    try {
      const { markdownToRichDocument } = await import('@sedge/module-document');
      const payload = markdownToRichDocument(content, title);
      const parent = getParentFolder(relativePath);
      const created = await createDocument(
        parent,
        'document',
        `${title} (富文本)`,
        JSON.stringify(payload, null, 2)
      );
      toast.success(`已另存为文档「${created.name}」（原 Markdown 笔记已完整保留）`);
    } catch (err) {
      toast.error(`另存为富文本失败：${String(err)}`);
    }
  };

  const updateGlobalAppearance = (patch: {
    showDocInfo?: boolean;
    showDocProperties?: boolean;
    docOutlinePosition?: DocOutlinePositionId;
  }) => {
    const current = loadUiTypographySettings();
    applyUiTypographySettings({ ...current, ...patch });
  };

  const handleToggleLockPage = () => {
    const nextLocked = !isPageLocked;
    void updateDocumentMetadata(relativePath, { locked: nextLocked })
      .then(() => {
        toast.success(nextLocked ? '已锁定当前页面（只读模式）' : '已解锁当前页面');
      })
      .catch((err) => toast.error(`更新锁定状态失败：${String(err)}`));
  };

  const handleExportMarkdown = async () => {
    try {
      let markdownText = content;
      if (contentKind === 'document') {
        const { richDocumentToMarkdownWithReport } = await import('@sedge/module-document');
        markdownText = richDocumentToMarkdownWithReport(content).markdown;
      }
      const blob = new Blob([markdownText], { type: 'text/markdown;charset=utf-8' });
      const url = URL.createObjectURL(blob);
      const a = document.createElement('a');
      a.href = url;
      a.download = `${title || 'document'}.md`;
      document.body.appendChild(a);
      a.click();
      document.body.removeChild(a);
      URL.revokeObjectURL(url);
      toast.success(`已导出为「${title || 'document'}.md」`);
    } catch (err) {
      toast.error(`导出 Markdown 失败：${String(err)}`);
    }
  };

  const handleRevealInExplorer = () => {
    if (!rootPath || !isTauriRuntime()) return;
    void revealNodeInExplorer(rootPath, relativePath).catch((err) =>
      toast.error(`打开文件位置失败：${String(err)}`)
    );
  };

  const handleMoveToTrash = () => {
    if (!currentNode) return;
    setPageMenuOpen(false);
    void trashNode(currentNode)
      .then(() => toast.success(`已将「${title}」移入回收站`))
      .catch((err) => toast.error(`移入回收站失败：${String(err)}`));
  };

  const closePageMenu = () => {
    setPageMenuOpen(false);
    setPageMenuView('main');
  };

  return (
    <div className="relative flex min-h-0 min-w-0 flex-1 flex-col overflow-hidden bg-[var(--bg-surface)]">
      {/* 右上角页面浮动控制区：锁定标识 + 更多设置菜单（...）+ 分屏关闭 */}
      <div className="absolute right-3 top-2 z-30 flex items-center gap-1">
        {isTextDocument && isPageLocked && (
          <button
            type="button"
            onClick={handleToggleLockPage}
            title="当前页面已锁定，点击解锁"
            className="flex h-7 items-center gap-1 rounded-md border border-amber-500/30 bg-amber-500/10 px-2 text-[11px] font-medium text-amber-600 transition-colors hover:bg-amber-500/20 dark:text-amber-400 cursor-pointer"
          >
            <Lock className="h-3 w-3" />
            <span>已锁定</span>
          </button>
        )}

        <div ref={pageMenuRef} className="relative">
          <button
            type="button"
            aria-label="页面更多设置"
            title="页面设置与更多操作"
            onClick={() => {
              setPageMenuOpen((v) => !v);
              setPageMenuView('main');
            }}
            className={`flex h-7 w-7 items-center justify-center rounded-md transition-colors cursor-pointer ${
              pageMenuOpen
                ? 'bg-[var(--bg-hover)] text-[var(--fg-primary)]'
                : 'text-[var(--fg-muted)] hover:bg-[var(--bg-hover)] hover:text-[var(--fg-primary)]'
            }`}
          >
            <MoreHorizontal className="h-4 w-4" />
          </button>

          {pageMenuOpen && (
            <div className="absolute right-0 top-full z-50 mt-1.5 w-[264px] rounded-xl border border-[var(--border-default)] bg-[var(--bg-elevated)] p-1.5 font-[family-name:var(--font-ui)] text-[13px] text-[var(--fg-primary)] shadow-xl">
              {pageMenuView === 'main' && (
                <div className="space-y-0.5">
                  {isTextDocument && (
                    <>
                      <button
                        type="button"
                        onClick={() => setPageMenuView('page-settings')}
                        className="flex w-full items-center justify-between rounded-lg px-2.5 py-1.5 text-left transition-colors hover:bg-[var(--bg-hover)] cursor-pointer"
                      >
                        <span className="flex items-center gap-2">
                          <SlidersHorizontal className="h-3.5 w-3.5 text-[var(--fg-muted)]" />
                          <span>页面设置</span>
                        </span>
                        <ChevronRight className="h-3.5 w-3.5 text-[var(--fg-muted)]" />
                      </button>

                      <button
                        type="button"
                        onClick={() => setPageMenuView('view')}
                        className="flex w-full items-center justify-between rounded-lg px-2.5 py-1.5 text-left transition-colors hover:bg-[var(--bg-hover)] cursor-pointer"
                      >
                        <span className="flex items-center gap-2">
                          <Eye className="h-3.5 w-3.5 text-[var(--fg-muted)]" />
                          <span>视图</span>
                        </span>
                        <ChevronRight className="h-3.5 w-3.5 text-[var(--fg-muted)]" />
                      </button>

                      <button
                        type="button"
                        onClick={() => {
                          setFindReplaceRequest({
                            mode: isPageLocked ? 'find' : 'replace',
                            token: Date.now(),
                          });
                          closePageMenu();
                        }}
                        className="flex w-full items-center justify-between rounded-lg px-2.5 py-1.5 text-left transition-colors hover:bg-[var(--bg-hover)] cursor-pointer"
                      >
                        <span className="flex items-center gap-2">
                          <Search className="h-3.5 w-3.5 text-[var(--fg-muted)]" />
                          <span>查找和替换</span>
                        </span>
                        <span className="text-[11px] text-[var(--fg-muted)]">Ctrl+H</span>
                      </button>

                      <button
                        type="button"
                        onClick={() => {
                          handleToggleLockPage();
                          closePageMenu();
                        }}
                        className="flex w-full items-center justify-between rounded-lg px-2.5 py-1.5 text-left transition-colors hover:bg-[var(--bg-hover)] cursor-pointer"
                      >
                        <span className="flex items-center gap-2">
                          {isPageLocked ? (
                            <LockOpen className="h-3.5 w-3.5 text-amber-500" />
                          ) : (
                            <Lock className="h-3.5 w-3.5 text-[var(--fg-muted)]" />
                          )}
                          <span>{isPageLocked ? '解锁页面' : '锁定页面'}</span>
                        </span>
                        <span
                          className={`rounded-full px-1.5 py-0.5 text-[10px] font-medium ${
                            isPageLocked
                              ? 'bg-amber-500/15 text-amber-600 dark:text-amber-400'
                              : 'bg-[var(--bg-muted)] text-[var(--fg-muted)]'
                          }`}
                        >
                          {isPageLocked ? '已锁' : '关'}
                        </span>
                      </button>

                      {!isPageLocked && (
                        <>
                          <div className="my-1 h-px bg-[var(--border-subtle)]" />
                          <button
                            type="button"
                            onClick={() => {
                              setInsertMediaRequest({ kind: 'video', token: Date.now() });
                              closePageMenu();
                            }}
                            className="flex w-full items-center gap-2 rounded-lg px-2.5 py-1.5 text-left transition-colors hover:bg-[var(--bg-hover)] cursor-pointer"
                          >
                            <FileVideo className="h-3.5 w-3.5 text-[var(--fg-muted)]" />
                            <span>插入视频</span>
                          </button>
                          <button
                            type="button"
                            onClick={() => {
                              setInsertMediaRequest({ kind: 'file', token: Date.now() });
                              closePageMenu();
                            }}
                            className="flex w-full items-center gap-2 rounded-lg px-2.5 py-1.5 text-left transition-colors hover:bg-[var(--bg-hover)] cursor-pointer"
                          >
                            <Paperclip className="h-3.5 w-3.5 text-[var(--fg-muted)]" />
                            <span>插入文件</span>
                          </button>
                        </>
                      )}

                      <div className="my-1 h-px bg-[var(--border-subtle)]" />
                    </>
                  )}

                  {!isSplitPane && (
                    <button
                      type="button"
                      onClick={() => {
                        void openDocument(relativePath, { inSplit: true });
                        closePageMenu();
                      }}
                      className="flex w-full items-center gap-2 rounded-lg px-2.5 py-1.5 text-left transition-colors hover:bg-[var(--bg-hover)] cursor-pointer"
                    >
                      <Columns2 className="h-3.5 w-3.5 text-[var(--fg-muted)]" />
                      <span>向右分屏打开</span>
                    </button>
                  )}

                  {isTextDocument && (
                    <>
                      <button
                        type="button"
                        onClick={() => {
                          void handleExportMarkdown();
                          closePageMenu();
                        }}
                        className="flex w-full items-center gap-2 rounded-lg px-2.5 py-1.5 text-left transition-colors hover:bg-[var(--bg-hover)] cursor-pointer"
                      >
                        <Download className="h-3.5 w-3.5 text-[var(--fg-muted)]" />
                        <span>导出为 Markdown</span>
                      </button>

                      <button
                        type="button"
                        onClick={() => {
                          if (contentKind === 'document') {
                            void handleRequestConvertDocToMd(content);
                          } else {
                            void handleConvertMarkdownToRichDoc();
                          }
                          closePageMenu();
                        }}
                        className="flex w-full items-center gap-2 rounded-lg px-2.5 py-1.5 text-left transition-colors hover:bg-[var(--bg-hover)] cursor-pointer"
                      >
                        <FileOutput className="h-3.5 w-3.5 text-[var(--fg-muted)]" />
                        <span>
                          {contentKind === 'document'
                            ? '另存为 Markdown 副本'
                            : '另存为富文本副本'}
                        </span>
                      </button>
                    </>
                  )}

                  {isTauriRuntime() && rootPath && (
                    <button
                      type="button"
                      onClick={() => {
                        handleRevealInExplorer();
                        closePageMenu();
                      }}
                      className="flex w-full items-center gap-2 rounded-lg px-2.5 py-1.5 text-left transition-colors hover:bg-[var(--bg-hover)] cursor-pointer"
                    >
                      <FolderOpen className="h-3.5 w-3.5 text-[var(--fg-muted)]" />
                      <span>在文件管理器中显示</span>
                    </button>
                  )}

                  {currentNode && (
                    <>
                      <div className="my-1 h-px bg-[var(--border-subtle)]" />
                      <button
                        type="button"
                        onClick={handleMoveToTrash}
                        className="flex w-full items-center gap-2 rounded-lg px-2.5 py-1.5 text-left text-red-500 transition-colors hover:bg-red-500/10 cursor-pointer"
                      >
                        <Trash2 className="h-3.5 w-3.5" />
                        <span>移入回收站</span>
                      </button>
                    </>
                  )}

                  {docStats && (
                    <div className="mt-1 border-t border-[var(--border-subtle)] px-2.5 pb-0.5 pt-1.5 text-[11px] text-[var(--fg-muted)]">
                      字数 {docStats.wordCount} · 字符 {docStats.charCount} · 约{' '}
                      {docStats.readingMinutes} 分钟阅读
                    </div>
                  )}
                </div>
              )}

              {pageMenuView === 'page-settings' && (
                <div className="space-y-2.5 p-1">
                  <button
                    type="button"
                    onClick={() => setPageMenuView('main')}
                    className="flex w-full items-center gap-1.5 rounded-md px-1.5 py-1 text-xs font-medium text-[var(--fg-secondary)] hover:bg-[var(--bg-hover)] hover:text-[var(--fg-primary)] cursor-pointer"
                  >
                    <ChevronLeft className="h-3.5 w-3.5" />
                    <span>页面设置</span>
                  </button>

                  <div>
                    <div className="mb-1 px-1 text-[11px] font-medium text-[var(--fg-muted)]">
                      页面宽度
                    </div>
                    <div className="grid grid-cols-4 gap-1 rounded-lg bg-[var(--bg-muted)] p-0.5">
                      {(
                        [
                          { id: null, label: '默认' },
                          { id: 'standard', label: '标准' },
                          { id: 'wide', label: '较宽' },
                          { id: 'full', label: '全宽' },
                        ] as const
                      ).map((opt) => {
                        const active = (pageWidthOverride ?? null) === opt.id;
                        return (
                          <button
                            key={opt.label}
                            type="button"
                            onClick={() =>
                              void updateDocumentMetadata(relativePath, { pageWidth: opt.id })
                            }
                            className={`rounded-md py-1 text-[11px] transition-colors cursor-pointer ${
                              active
                                ? 'bg-[var(--bg-elevated)] font-medium text-[var(--fg-primary)] shadow-xs'
                                : 'text-[var(--fg-muted)] hover:text-[var(--fg-primary)]'
                            }`}
                          >
                            {opt.label}
                          </button>
                        );
                      })}
                    </div>
                  </div>

                  <div>
                    <div className="mb-1 px-1 text-[11px] font-medium text-[var(--fg-muted)]">
                      标题样式
                    </div>
                    <div className="grid grid-cols-4 gap-1 rounded-lg bg-[var(--bg-muted)] p-0.5">
                      {(
                        [
                          { id: null, label: '默认' },
                          { id: 'standard', label: '标准' },
                          { id: 'small', label: '小' },
                          { id: 'hidden', label: '隐藏' },
                        ] as const
                      ).map((opt) => {
                        const active = (titleStyleOverride ?? null) === opt.id;
                        return (
                          <button
                            key={opt.label}
                            type="button"
                            onClick={() =>
                              void updateDocumentMetadata(relativePath, { titleStyle: opt.id })
                            }
                            className={`rounded-md py-1 text-[11px] transition-colors cursor-pointer ${
                              active
                                ? 'bg-[var(--bg-elevated)] font-medium text-[var(--fg-primary)] shadow-xs'
                                : 'text-[var(--fg-muted)] hover:text-[var(--fg-primary)]'
                            }`}
                          >
                            {opt.label}
                          </button>
                        );
                      })}
                    </div>
                  </div>

                  <div>
                    <div className="mb-1 px-1 text-[11px] font-medium text-[var(--fg-muted)]">
                      页面排版主题
                    </div>
                    <div className="sedge-scroll max-h-32 space-y-0.5 overflow-y-auto rounded-lg border border-[var(--border-subtle)] p-1">
                      <button
                        type="button"
                        onClick={() => void setDocumentThemeOverride(relativePath, 'inherit')}
                        className="flex w-full items-center justify-between rounded-md px-2 py-1 text-left text-xs transition-colors hover:bg-[var(--bg-hover)] cursor-pointer"
                      >
                        <span className="truncate">跟随全局默认</span>
                        {docThemeOverride === 'inherit' && (
                          <Check className="h-3.5 w-3.5 shrink-0 text-[var(--accent)]" />
                        )}
                      </button>
                      {allDocThemes.map((t) => (
                        <button
                          key={t.id}
                          type="button"
                          onClick={() => void setDocumentThemeOverride(relativePath, t.id)}
                          className="flex w-full items-center justify-between rounded-md px-2 py-1 text-left text-xs transition-colors hover:bg-[var(--bg-hover)] cursor-pointer"
                        >
                          <span className="truncate">{t.name}</span>
                          {docThemeOverride === t.id && (
                            <Check className="h-3.5 w-3.5 shrink-0 text-[var(--accent)]" />
                          )}
                        </button>
                      ))}
                    </div>
                  </div>

                  <div className="space-y-0.5 border-t border-[var(--border-subtle)] pt-1.5">
                    <button
                      type="button"
                      onClick={() => updateGlobalAppearance({ showDocInfo: !showDocInfo })}
                      className="flex w-full items-center justify-between rounded-md px-1.5 py-1.5 text-xs hover:bg-[var(--bg-hover)] cursor-pointer"
                    >
                      <span>显示文档信息（时间）</span>
                      <span
                        className={`rounded-full px-1.5 py-0.5 text-[10px] font-medium ${
                          showDocInfo
                            ? 'bg-[var(--accent)]/15 text-[var(--accent)]'
                            : 'bg-[var(--bg-muted)] text-[var(--fg-muted)]'
                        }`}
                      >
                        {showDocInfo ? '开' : '关'}
                      </span>
                    </button>
                    <button
                      type="button"
                      onClick={() =>
                        updateGlobalAppearance({ showDocProperties: !showDocProperties })
                      }
                      className="flex w-full items-center justify-between rounded-md px-1.5 py-1.5 text-xs hover:bg-[var(--bg-hover)] cursor-pointer"
                    >
                      <span>显示文档属性</span>
                      <span
                        className={`rounded-full px-1.5 py-0.5 text-[10px] font-medium ${
                          showDocProperties
                            ? 'bg-[var(--accent)]/15 text-[var(--accent)]'
                            : 'bg-[var(--bg-muted)] text-[var(--fg-muted)]'
                        }`}
                      >
                        {showDocProperties ? '开' : '关'}
                      </span>
                    </button>
                  </div>
                </div>
              )}

              {pageMenuView === 'view' && (
                <div className="space-y-2.5 p-1">
                  <button
                    type="button"
                    onClick={() => setPageMenuView('main')}
                    className="flex w-full items-center gap-1.5 rounded-md px-1.5 py-1 text-xs font-medium text-[var(--fg-secondary)] hover:bg-[var(--bg-hover)] hover:text-[var(--fg-primary)] cursor-pointer"
                  >
                    <ChevronLeft className="h-3.5 w-3.5" />
                    <span>视图</span>
                  </button>

                  <div>
                    <div className="mb-1 px-1 text-[11px] font-medium text-[var(--fg-muted)]">
                      文档大纲位置
                    </div>
                    <div className="grid grid-cols-3 gap-1 rounded-lg bg-[var(--bg-muted)] p-0.5">
                      {(
                        [
                          { id: 'left', label: '左侧' },
                          { id: 'right', label: '右侧' },
                          { id: 'off', label: '关闭' },
                        ] as const
                      ).map((opt) => {
                        const active = outlinePosition === opt.id;
                        return (
                          <button
                            key={opt.id}
                            type="button"
                            onClick={() =>
                              updateGlobalAppearance({ docOutlinePosition: opt.id })
                            }
                            className={`rounded-md py-1 text-[11px] transition-colors cursor-pointer ${
                              active
                                ? 'bg-[var(--bg-elevated)] font-medium text-[var(--fg-primary)] shadow-xs'
                                : 'text-[var(--fg-muted)] hover:text-[var(--fg-primary)]'
                            }`}
                          >
                            {opt.label}
                          </button>
                        );
                      })}
                    </div>
                  </div>

                  <div className="space-y-0.5 border-t border-[var(--border-subtle)] pt-1.5">
                    {outlinePosition !== 'off' && outlineItems.length > 0 && (
                      <button
                        type="button"
                        onClick={() => {
                          setOutlineCollapsed((v) => !v);
                          closePageMenu();
                        }}
                        className="flex w-full items-center justify-between rounded-md px-1.5 py-1.5 text-xs hover:bg-[var(--bg-hover)] cursor-pointer"
                      >
                        <span className="flex items-center gap-2">
                          <AlignLeft className="h-3.5 w-3.5 text-[var(--fg-muted)]" />
                          <span>{outlineCollapsed ? '展开文档大纲' : '收起文档大纲'}</span>
                        </span>
                      </button>
                    )}

                    <button
                      type="button"
                      onClick={() => {
                        toggleSidebar();
                        closePageMenu();
                      }}
                      className="flex w-full items-center justify-between rounded-md px-1.5 py-1.5 text-xs hover:bg-[var(--bg-hover)] cursor-pointer"
                    >
                      <span className="flex items-center gap-2">
                        {sidebarOpen ? (
                          <PanelLeftClose className="h-3.5 w-3.5 text-[var(--fg-muted)]" />
                        ) : (
                          <PanelLeftOpen className="h-3.5 w-3.5 text-[var(--fg-muted)]" />
                        )}
                        <span>{sidebarOpen ? '专注模式（隐藏侧边栏）' : '显示左侧边栏'}</span>
                      </span>
                    </button>
                  </div>
                </div>
              )}
            </div>
          )}
        </div>

        {isSplitPane && onCloseSplit && (
          <Button variant="ghost" size="icon" onClick={onCloseSplit} title="关闭分屏">
            <X className="h-3.5 w-3.5" />
          </Button>
        )}
      </div>

      {/* 外部编辑器并发修改安全提示条（查看差异 / 采纳外部版本 / 另存当前副本 / 保留当前） */}
      {externalModified && (
        <div className="flex flex-wrap items-center justify-between gap-2 border-b border-amber-500/30 bg-amber-500/10 px-4 py-2 text-xs text-[var(--fg-primary)]">
          <div className="flex items-center gap-2">
            <AlertTriangle className="h-4 w-4 shrink-0 text-[var(--warning)]" />
            <span>检测到该文件已被外部程序修改，且当前标签存在未落盘更改。</span>
          </div>
          <div className="flex flex-wrap items-center gap-1.5">
            <Button size="xs" variant="secondary" onClick={() => setDiffDialogOpen(true)}>
              <GitCompare className="h-3 w-3" />
              查看差异
            </Button>
            <Button
              size="xs"
              variant="secondary"
              onClick={() =>
                void saveDirtyTabAsCopyAndReloadExternal(relativePath).then((copyPath) => {
                  if (copyPath) {
                    toast.success(`已将当前修改另存为「${copyPath}」并加载外部版本`);
                  }
                })
              }
            >
              <CopyPlus className="h-3 w-3" />
              另存当前修改
            </Button>
            <Button
              size="xs"
              variant="primary"
              onClick={() =>
                void reloadExternalDocument(relativePath).then(() =>
                  toast.success('已采纳外部磁盘最新版本')
                )
              }
            >
              采纳外部版本
            </Button>
            <Button
              size="xs"
              variant="ghost"
              onClick={() => dismissExternalNotice(relativePath)}
            >
              保留当前
            </Button>
          </div>
        </div>
      )}

      {/* 主内容视口 */}
      <EditorErrorBoundary
        resetKey={`${relativePath}::${contentRevision}`}
        title="当前文档视图渲染异常"
      >
      {contentKind === 'markdown' || contentKind === 'document' ? (
        <div
          style={docCssVars}
          data-quote-style={resolvedTheme.theme.layout.quoteStyle}
          data-list-marker={resolvedTheme.theme.layout.listMarkerStyle}
          className={`doc-theme-scope relative flex min-h-0 flex-1 overflow-hidden transition-colors duration-150 ${
            outlinePosition === 'right' ? 'flex-row-reverse' : 'flex-row'
          }`}
        >
          {/* 统一的大纲展开/收起按钮：展开态与收起态始终固定在同一像素位置，方便原地快速点击 */}
          {outlinePosition !== 'off' && outlineItems.length > 0 && (
            <button
              type="button"
              onClick={() => setOutlineCollapsed((v) => !v)}
              title={outlineCollapsed ? '展开文档大纲' : '收起文档大纲'}
              style={{
                top: `${outlinePosition === 'right' ? Math.max(outlineAnchorTop, 56) : outlineAnchorTop}px`,
              }}
              className={`absolute z-30 flex h-7 w-7 -translate-y-1/2 items-center justify-center rounded-md text-[var(--fg-muted)] transition-colors hover:bg-[var(--bg-hover)] hover:text-[var(--fg-primary)] cursor-pointer ${
                outlinePosition === 'right' ? 'right-4' : 'left-4'
              }`}
            >
              {outlineCollapsed ? (
                <AlignLeft className="h-4 w-4" />
              ) : outlinePosition === 'right' ? (
                <ChevronRight className="h-4 w-4" />
              ) : (
                <ChevronLeft className="h-4 w-4" />
              )}
            </button>
          )}

          {/* 展开态文档大纲栏：作为独立分栏占据空间，正文自动腾开不遮挡，且顶部目录行与按钮齐平 */}
          {outlinePosition !== 'off' && outlineItems.length > 0 && !outlineCollapsed && (
            <nav
              aria-label="文档大纲"
              style={{
                paddingTop: `${Math.max(
                  6,
                  (outlinePosition === 'right' ? Math.max(outlineAnchorTop, 56) : outlineAnchorTop) - 18
                )}px`,
              }}
              className={`flex w-[220px] shrink-0 flex-col bg-transparent px-2 pb-3 font-[family-name:var(--font-ui)] text-[0.8125rem] ${
                outlinePosition === 'right'
                  ? 'border-l border-[var(--border-subtle)]/70'
                  : 'border-r border-[var(--border-subtle)]/70'
              }`}
            >
              <div
                className={`flex h-9 shrink-0 items-center ${
                  outlinePosition === 'right' ? 'justify-end pr-11 pl-2' : 'pl-11 pr-2'
                }`}
              >
                <span className="text-xs font-medium text-[var(--fg-muted)]">目录</span>
              </div>
              <div className="sedge-scroll flex-1 space-y-0.5 overflow-y-auto pt-1">
                {outlineItems.map((item, idx) => (
                  <button
                    key={`${item.anchorId ?? idx}::${idx}`}
                    type="button"
                    onClick={() => {
                      if (item.anchorId) {
                        jumpToOutlineAnchor(relativePath, item.anchorId);
                      }
                    }}
                    style={{ paddingLeft: `${Math.max(0, item.level - 1) * 12 + 6}px` }}
                    title={item.text}
                    className="block w-full truncate rounded-md py-1 pr-2 text-left text-[0.78125rem] text-[var(--fg-secondary)] hover:bg-[var(--bg-hover)] hover:text-[var(--fg-primary)] cursor-pointer"
                  >
                    {item.text}
                  </button>
                ))}
              </div>
            </nav>
          )}

          <div className="flex min-h-0 min-w-0 flex-1 flex-col overflow-hidden">
            {contentKind === 'markdown' ? (
              <Suspense fallback={<div className="flex-1" />}>
                <LazyMarkdownEditor
                  relativePath={relativePath}
                  documentTitle={title}
                  onRenameTitle={(nextTitle) => {
                    void renameNode(
                      currentNode ?? {
                        relativePath,
                        name: title,
                        fileName: relativePath.split('/').pop() ?? relativePath,
                        nodeType: 'document',
                        contentKind,
                        sizeBytes: 0,
                        updatedAtMs: 0,
                        createdAtMs: 0,
                      },
                      nextTitle
                    ).catch((err) => toast.error(String(err)));
                  }}
                  content={content}
                  contentRevision={contentRevision}
                  colorScheme={resolvedTheme.effectiveColorScheme}
                  preferredLinkFormat={config?.preferredLinkFormat ?? 'relative-markdown'}
                  linkSuggestions={linkSuggestions}
                  scrollToLine={scrollToLine}
                  onChange={(next) => updateDocumentDraft(relativePath, next)}
                  onOpenLink={handleOpenLink}
                  onUploadAsset={uploadAsset}
                  resolveAssetUrl={resolveAssetUrl}
                  onOpenAssetPicker={onOpenAssetPicker}
                  onConvertToRichDoc={() => void handleConvertMarkdownToRichDoc()}
                  onOutlineAnchorChange={setOutlineAnchorTop}
                  createdAtMs={currentNode?.createdAtMs}
                  updatedAtMs={currentNode?.updatedAtMs}
                  locked={isPageLocked}
                  pageWidthOverride={pageWidthOverride}
                  titleStyleOverride={titleStyleOverride}
                  findReplaceRequest={findReplaceRequest}
                  insertMediaRequest={insertMediaRequest}
                />
              </Suspense>
            ) : (
              <Suspense fallback={<div className="flex-1" />}>
                <LazyRichDocumentEditor
                  relativePath={relativePath}
                  documentTitle={title}
                  onRenameTitle={(nextTitle) => {
                    void renameNode(
                      currentNode ?? {
                        relativePath,
                        name: title,
                        fileName: relativePath.split('/').pop() ?? relativePath,
                        nodeType: 'document',
                        contentKind,
                        sizeBytes: 0,
                        updatedAtMs: 0,
                        createdAtMs: 0,
                      },
                      nextTitle
                    ).catch((err) => toast.error(String(err)));
                  }}
                  rawContent={content}
                  contentRevision={contentRevision}
                  colorScheme={resolvedTheme.effectiveColorScheme}
                  linkSuggestions={linkSuggestions}
                  scrollToBlockId={scrollToBlockId}
                  onChange={(nextJson) => updateDocumentDraft(relativePath, nextJson)}
                  onOpenLink={handleOpenLink}
                  onUploadAsset={uploadAsset}
                  resolveAssetUrl={resolveAssetUrl}
                  onOpenAssetPicker={onOpenAssetPicker}
                  onRequestConvertToMarkdown={(json) => void handleRequestConvertDocToMd(json)}
                  onOutlineAnchorChange={setOutlineAnchorTop}
                  createdAtMs={currentNode?.createdAtMs}
                  updatedAtMs={currentNode?.updatedAtMs}
                  locked={isPageLocked}
                  pageWidthOverride={pageWidthOverride}
                  titleStyleOverride={titleStyleOverride}
                  findReplaceRequest={findReplaceRequest}
                  insertMediaRequest={insertMediaRequest}
                />
              </Suspense>
            )}
          </div>
        </div>
      ) : contentKind === 'canvas' ? (
        <div className="flex min-h-0 flex-1 flex-col overflow-hidden">
          <Suspense fallback={<div className="flex-1" />}>
            <LazyCanvasEditor
              relativePath={relativePath}
              rawContent={content}
              contentRevision={contentRevision}
              colorScheme={resolvedAppColorScheme}
              linkSuggestions={linkSuggestions}
              onChange={(nextJson) => updateDocumentDraft(relativePath, nextJson)}
              onOpenLink={handleOpenLink}
              onUploadAsset={uploadAsset}
              resolveAssetUrl={resolveAssetUrl}
              onOpenAssetPicker={onOpenAssetPicker}
            />
          </Suspense>
        </div>
      ) : contentKind === 'mindmap' ? (
        <div className="flex min-h-0 flex-1 flex-col overflow-hidden">
          <Suspense fallback={<div className="flex-1" />}>
            <LazyMindmapEditor
              relativePath={relativePath}
              rawContent={content}
              contentRevision={contentRevision}
              colorScheme={resolvedAppColorScheme}
              linkSuggestions={linkSuggestions}
              onChange={(nextJson) => updateDocumentDraft(relativePath, nextJson)}
              onOpenLink={handleOpenLink}
            />
          </Suspense>
        </div>
      ) : (
        <div className="flex min-h-0 flex-1 flex-col overflow-hidden">
          <Suspense fallback={<div className="flex-1" />}>
            <LazyDatabaseEditor
              relativePath={relativePath}
              rawContent={content}
              contentRevision={contentRevision}
              colorScheme={resolvedAppColorScheme}
              linkSuggestions={linkSuggestions}
              onChange={(nextJson) => updateDocumentDraft(relativePath, nextJson)}
              onOpenLink={handleOpenLink}
              resolveAssetUrl={resolveAssetUrl}
              onOpenAssetPicker={onOpenAssetPicker}
            />
          </Suspense>
        </div>
      )}
      </EditorErrorBoundary>

      {/* 外部修改并发差异对比弹窗 */}
      <ExternalConflictDiffDialog
        open={diffDialogOpen}
        relativePath={relativePath}
        localContent={content}
        externalContent={externalDiskSnapshot}
        onOpenChange={setDiffDialogOpen}
        onAdoptExternal={() => {
          setDiffDialogOpen(false);
          void reloadExternalDocument(relativePath).then(() =>
            toast.success('已采纳外部磁盘最新版本')
          );
        }}
        onSaveLocalAsCopy={() => {
          setDiffDialogOpen(false);
          void saveDirtyTabAsCopyAndReloadExternal(relativePath).then((copyPath) => {
            if (copyPath) {
              toast.success(`已另存当前修改为「${copyPath}」并载入外部磁盘版本`);
            }
          });
        }}
        onKeepLocal={() => {
          setDiffDialogOpen(false);
          dismissExternalNotice(relativePath);
        }}
      />

      {/* 富文本转 Markdown 有损降级前置确认弹窗 */}
      <LossyConvertDialog
        open={convertDialogState.open}
        sourcePath={relativePath}
        warnings={convertDialogState.warnings}
        markdownPreview={convertDialogState.markdown}
        onOpenChange={(open) => setConvertDialogState((s) => ({ ...s, open }))}
        onConfirmSaveAsMarkdown={() => void handleConfirmSaveDocAsMarkdown()}
      />
    </div>
  );
}
