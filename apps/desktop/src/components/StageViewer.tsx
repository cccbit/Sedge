import React, { Suspense, lazy, useEffect, useMemo, useState } from 'react';
import { toast } from 'sonner';
import {
  AlertTriangle,
  AlignLeft,
  ChevronLeft,
  ChevronRight,
  CopyPlus,
  GitCompare,
  X,
} from 'lucide-react';
import {
  documentThemeToCssVariables,
  extractSemanticDocumentView,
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
  const [convertDialogState, setConvertDialogState] = useState<{
    open: boolean;
    markdown: string;
    warnings: LossyWarningItem[];
  }>({ open: false, markdown: '', warnings: [] });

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

  const contentKind: ContentKind = inferContentKindFromPath(relativePath) ?? 'markdown';
  const fileName = relativePath.split('/').pop() ?? relativePath;
  const title = stripContentExtension(fileName);

  const linkSuggestions = useMemo(() => flattenWorkspaceDocSuggestions(tree), [tree]);
  const currentNode = useMemo(() => findWorkspaceNode(tree, relativePath), [tree, relativePath]);

  // 统一应用软件设置中的文档排版主题
  const resolvedTheme = useMemo(
    () =>
      resolveDocumentTheme({
        documentThemeId: 'inherit',
        workspaceDefaultThemeId: config?.defaultDocumentThemeId,
        globalDefaultThemeId: globalDefaultDocumentThemeId,
        customThemes,
        resolvedAppColorScheme,
      }),
    [
      config?.defaultDocumentThemeId,
      globalDefaultDocumentThemeId,
      customThemes,
      resolvedAppColorScheme,
    ]
  );

  // 监听设置-外观-文档大纲位置变化（左侧 / 右侧 / 关闭）
  useEffect(() => {
    const onAppearanceChanged = (e: Event) => {
      const detail = (e as CustomEvent<{ docOutlinePosition?: 'left' | 'right' | 'off' }>).detail;
      if (detail?.docOutlinePosition) {
        setOutlinePosition(detail.docOutlinePosition);
      }
    };
    window.addEventListener('sedge:doc-appearance-changed', onAppearanceChanged);
    return () => window.removeEventListener('sedge:doc-appearance-changed', onAppearanceChanged);
  }, []);

  // 文档大纲：仅针对 Markdown / 富文本文档且存在标题时展示
  const outlineItems = useMemo(() => {
    if (contentKind !== 'markdown' && contentKind !== 'document') return [];
    return extractSemanticDocumentView(relativePath, contentKind, content).outline;
  }, [relativePath, contentKind, content]);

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

  return (
    <div className="relative flex min-h-0 min-w-0 flex-1 flex-col overflow-hidden bg-[var(--bg-surface)]">
      {isSplitPane && onCloseSplit && (
        <div className="absolute right-2 top-1.5 z-20">
          <Button variant="ghost" size="icon" onClick={onCloseSplit} title="关闭分屏">
            <X className="h-3.5 w-3.5" />
          </Button>
        </div>
      )}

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
              style={{ top: `${outlineAnchorTop}px` }}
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
              style={{ paddingTop: `${Math.max(6, outlineAnchorTop - 18)}px` }}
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
