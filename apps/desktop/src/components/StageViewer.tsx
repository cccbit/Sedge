import React, { Suspense, lazy, useCallback, useEffect, useMemo, useRef, useState } from 'react';
import { createPortal } from 'react-dom';
import { toast } from 'sonner';
import {
  AlertTriangle,
  AlignCenter,
  AlignLeft,
  ArrowLeftRight,
  CaseSensitive,
  Check,
  ChevronLeft,
  ChevronRight,
  CirclePlus,
  Columns2,
  Copy,
  CopyPlus,
  Download,
  Eye,
  FileCode2,
  FileOutput,
  FileText,
  FileVideo,
  Focus,
  FolderOpen,
  GitCompare,
  Grid3x3,
  HelpCircle,
  History,
  Image as ImageIcon,
  IndentIncrease,
  Info,
  Keyboard,
  Lock,
  LockOpen,
  Map as MapIcon,
  Maximize2,
  MoreHorizontal,
  Palette,
  PanelLeftClose,
  PanelLeftOpen,
  Paperclip,
  Presentation,
  Printer,
  Redo2,
  Search,
  SlidersHorizontal,
  Trash2,
  Undo2,
  Upload,
  X,
} from 'lucide-react';
import {
  documentThemeToCssVariables,
  extractSemanticDocumentView,
  formatAutoUntitledDisplayName,
  getAllDocumentThemes,
  getParentFolder,
  getRevealInFileManagerLabel,
  inferContentKindFromPath,
  resolveDocumentTheme,
  stripContentExtension,
} from '@sedge/core';
import { CONTENT_KIND_META, type ContentKind, type LinkSuggestionItem, type WorkspaceNode } from '@sedge/shared-types';
import {
  Button,
  ContentKindIcon,
  DropdownMenu,
  DropdownMenuContent,
  DropdownMenuItem,
  DropdownMenuTrigger,
  EditorErrorBoundary,
  ExternalConflictDiffDialog,
  FolderNodeIcon,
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
import {
  exportBoardBinaryWithDialog,
  exportBoardSvgWithDialog,
  exportCsvWithDialog,
  exportMarkdownWithAssetsDialog,
  exportMarkdownWithDialog,
  exportMindmapWithDialog,
  exportWordWithDialog,
  getWindowFullscreen,
  isTauriRuntime,
  openAssetWithDefaultApp,
  revealNodeInExplorer,
  setWindowFullscreen,
} from '../platform/tauri-adapter';
import {
  buildWordDocumentHtml,
  rewriteMarkdownAssetsForBundle,
  stripMarkdownMediaAndAttachments,
  type MarkdownExportScope,
} from '../services/document-export';
import { createExportToast } from '../services/export-toast';
import { getPlatformAdapter } from '../platform';
import { DocumentInfoDrawer } from './DocumentInfoDrawer';
import { VersionHistoryDrawer } from './VersionHistoryDrawer';
import { PrintPreviewDialog, type PrintPreviewSource } from './PrintPreviewDialog';

async function saveMindmapExportWithCard(payload: {
  readonly fileName: string;
  readonly ext: 'opml' | 'md';
  readonly content: string;
}): Promise<void> {
  const exportToast = createExportToast(payload.fileName);
  try {
    const savedPath = await exportMindmapWithDialog(
      payload.fileName,
      payload.ext,
      payload.content,
      () => exportToast.start()
    );
    if (!savedPath) {
      exportToast.cancel();
      return;
    }
    exportToast.success({ savedPath });
  } catch (err) {
    exportToast.error(err, () => {
      void saveMindmapExportWithCard(payload);
    });
  }
}

async function saveBoardExportWithCard(payload: {
  readonly fileName: string;
  readonly ext: 'svg' | 'png' | 'pdf';
  readonly content: string;
}): Promise<void> {
  const exportToast = createExportToast(payload.fileName);
  try {
    const savedPath =
      payload.ext === 'svg'
        ? await exportBoardSvgWithDialog(payload.fileName, payload.content, () =>
            exportToast.start()
          )
        : await exportBoardBinaryWithDialog(payload.fileName, payload.ext, payload.content, () =>
            exportToast.start()
          );
    if (!savedPath) {
      exportToast.cancel();
      return;
    }
    exportToast.success({ savedPath });
  } catch (err) {
    exportToast.error(err, () => {
      void saveBoardExportWithCard(payload);
    });
  }
}

function getParentFolderFromRelativePath(relPath: string): string {
  const normalized = relPath.replace(/\\/g, '/');
  const idx = normalized.lastIndexOf('/');
  return idx >= 0 ? normalized.slice(0, idx) : '';
}

const LazyMarkdownEditor = lazy(() =>
  import('@sedge/module-markdown').then((m) => ({ default: m.MarkdownEditor }))
);

const LazyRichDocumentEditor = lazy(() =>
  import('@sedge/module-document').then((m) => ({ default: m.RichDocumentEditor }))
);

const LazyBoardEditor = lazy(() =>
  import('@sedge/module-board').then((m) => ({ default: m.BoardEditor }))
);

const LazyMindmapEditor = lazy(() =>
  import('@sedge/module-mindmap').then((m) => ({ default: m.MindmapEditor }))
);

const LazyDatabaseEditor = lazy(() =>
  import('@sedge/module-database').then((m) => ({ default: m.DatabaseEditor }))
);

const MAX_EMBED_DEPTH = 3;

interface EmbeddedDocumentFrameProps {
  readonly rootPath: string | null;
  readonly targetPath: string;
  readonly contentKind?: ContentKind;
  readonly colorScheme: 'light' | 'dark';
  readonly appColorScheme: 'light' | 'dark';
  readonly preferredLinkFormat: 'relative-markdown' | 'wikilink';
  readonly linkSuggestions: LinkSuggestionItem[];
  readonly ancestorPaths: readonly string[];
  readonly onOpenLink: (path: string) => void;
  readonly onUploadAsset: (file: {
    fileName: string;
    mimeType: string;
    bytesBase64: string;
  }) => Promise<string>;
  readonly resolveAssetUrl: (assetSubPath: string) => Promise<string | null>;
  readonly onOpenAssetPicker?: (onSelect: (assetSubPath: string, fileName: string) => void) => void;
}

function collectTipTapText(node: unknown, out: string[]): void {
  if (!node || typeof node !== 'object') return;
  if (out.join(' ').length > 160) return;
  const obj = node as Record<string, unknown>;
  if (typeof obj.text === 'string' && obj.text.trim()) {
    out.push(obj.text.trim());
  }
  if (Array.isArray(obj.content)) {
    for (const child of obj.content) {
      collectTipTapText(child, out);
      if (out.join(' ').length > 160) break;
    }
  }
}

function stripMarkdownToLine(raw: string): string {
  const withoutFm = raw.replace(/^---\s*\r?\n[\s\S]*?\r?\n---\s*(?:\r?\n|$)/, '');
  const lines = withoutFm
    .split(/\r?\n/)
    .map((line) =>
      line
        .replace(/```[\s\S]*?```/g, ' ')
        .replace(/!\[[^\]]*\]\([^)]*\)/g, '')
        .replace(/\[([^\]]+)\]\([^)]*\)/g, '$1')
        .replace(/^[#>*\-+]+\s+/, '')
        .replace(/^\d+\.\s+/, '')
        .replace(/[`*_~]/g, '')
        .replace(/\s+/g, ' ')
        .trim()
    )
    .filter((line) => line && !line.startsWith('```') && !line.startsWith('|'));
  return lines.join(' ').slice(0, 140).trim();
}

function extractEmbeddedSnippet(rawContent: string, kind: ContentKind): string {
  const trimmed = rawContent.trim();
  if (!trimmed) return '';
  if (kind === 'markdown') {
    return stripMarkdownToLine(trimmed);
  }
  try {
    const parsed = JSON.parse(trimmed) as Record<string, unknown>;
    if (kind === 'document') {
      const parts: string[] = [];
      const docRoot = parsed.body ?? parsed.doc ?? parsed;
      collectTipTapText(docRoot, parts);
      return parts.join(' ').replace(/\s+/g, ' ').slice(0, 140).trim();
    }
    if (kind === 'database') {
      const schema = parsed.schema as
        | {
            columns?: Array<{
              id?: string;
              type?: string;
              options?: Array<{ id?: string; label?: string }>;
            }>;
          }
        | undefined;
      const columns = Array.isArray(schema?.columns) ? schema.columns : [];
      const records = Array.isArray(parsed.records)
        ? parsed.records
        : Array.isArray(parsed.rows)
          ? parsed.rows
          : [];
      const texts: string[] = [];
      const pushValue = (
        v: unknown,
        col?: { type?: string; options?: Array<{ id?: string; label?: string }> }
      ) => {
        if (typeof v === 'string') {
          const s = v.trim().replace(/\s+/g, ' ');
          if (!s) return;
          if (col?.options?.length) {
            const opt = col.options.find((o) => o.id === s);
            if (opt?.label?.trim()) {
              texts.push(opt.label.trim());
              return;
            }
          }
          texts.push(s);
        } else if (typeof v === 'number' && Number.isFinite(v)) {
          texts.push(String(v));
        } else if (Array.isArray(v)) {
          for (const item of v) {
            pushValue(item, col);
            if (texts.join(' · ').length > 140) break;
          }
        }
      };
      for (const row of records) {
        if (!row || typeof row !== 'object') continue;
        const r = row as Record<string, unknown>;
        const cells = (r.values ?? r.cells ?? {}) as Record<string, unknown>;
        if (columns.length > 0) {
          for (const col of columns) {
            if (!col.id) continue;
            if (col.type === 'checkbox' || col.type === 'attachment') continue;
            pushValue(cells[col.id], col);
            if (texts.join(' · ').length > 140) break;
          }
        } else {
          for (const v of Object.values(cells)) {
            pushValue(v);
            if (texts.join(' · ').length > 140) break;
          }
        }
        if (texts.join(' · ').length > 140) break;
      }
      return texts.join(' · ').slice(0, 140).trim();
    }
    if (kind === 'mindmap') {
      const labels: string[] = [];
      const walk = (n: unknown) => {
        if (!n || typeof n !== 'object' || labels.length >= 6) return;
        const o = n as Record<string, unknown>;
        const txt = o.text ?? o.label ?? o.title;
        if (typeof txt === 'string' && txt.trim()) labels.push(txt.trim());
        const kids = o.children ?? o.nodes;
        if (Array.isArray(kids)) {
          for (const k of kids) walk(k);
        }
      };
      walk(parsed.root ?? parsed.data ?? parsed);
      return labels.join(' · ').slice(0, 140).trim();
    }
    if (kind === 'board') {
      const elements = parsed.elements;
      const texts: string[] = [];
      if (elements && typeof elements === 'object') {
        const list = Array.isArray(elements) ? elements : Object.values(elements);
        for (const el of list) {
          if (!el || typeof el !== 'object') continue;
          const o = el as Record<string, unknown>;
          const txt = o.text ?? o.label ?? o.title;
          if (typeof txt === 'string' && txt.trim()) {
            texts.push(txt.trim().replace(/\s+/g, ' '));
            if (texts.join(' · ').length > 140) break;
          }
        }
      }
      return texts.join(' · ').slice(0, 140).trim();
    }
  } catch {
    if (kind === 'document') {
      return stripMarkdownToLine(trimmed);
    }
  }
  return '';
}

const EmbeddedDocumentSnippet: React.FC<{
  readonly rootPath: string | null;
  readonly targetPath: string;
  readonly contentKind: ContentKind;
}> = ({ rootPath, targetPath, contentKind }) => {
  const openContent = useWorkspaceStore((s) => s.documentContents[targetPath]);
  const [diskContent, setDiskContent] = useState<string | null>(null);

  useEffect(() => {
    if (openContent !== undefined || !rootPath || !targetPath) return;
    let active = true;
    void getPlatformAdapter()
      .readDocumentText(rootPath, targetPath)
      .then((text) => {
        if (active) setDiskContent(text);
      })
      .catch(() => {
        if (active) setDiskContent('');
      });
    return () => {
      active = false;
    };
  }, [openContent, rootPath, targetPath]);

  const raw = openContent !== undefined ? openContent : diskContent;
  const snippet = useMemo(() => {
    if (raw === null) return '';
    return extractEmbeddedSnippet(raw, contentKind);
  }, [raw, contentKind]);

  if (!snippet) {
    return null;
  }
  return <span>{snippet}</span>;
};

const EmbeddedDocumentFrame: React.FC<EmbeddedDocumentFrameProps> = ({
  rootPath,
  targetPath,
  contentKind,
  colorScheme,
  appColorScheme,
  preferredLinkFormat,
  linkSuggestions,
  ancestorPaths,
  onOpenLink,
  onUploadAsset,
  resolveAssetUrl,
  onOpenAssetPicker,
}) => {
  const resolvedKind: ContentKind = contentKind ?? inferContentKindFromPath(targetPath) ?? 'document';
  const kindLabel = CONTENT_KIND_META[resolvedKind]?.shortLabel ?? '文档';
  const isCycle = ancestorPaths.includes(targetPath);
  const isTooDeep = ancestorPaths.length >= MAX_EMBED_DEPTH;

  const openContent = useWorkspaceStore((s) => s.documentContents[targetPath]);
  const openRevision = useWorkspaceStore((s) => s.contentRevisions[targetPath] ?? 0);
  const updateDocumentDraft = useWorkspaceStore((s) => s.updateDocumentDraft);
  const createDocument = useWorkspaceStore((s) => s.createDocument);

  const [diskContent, setDiskContent] = useState<string | null>(null);
  const [loadError, setLoadError] = useState<string | null>(null);
  const [boardToolbarPosition, setBoardToolbarPosition] = useState<'left' | 'bottom'>(() =>
    document.documentElement.dataset.boardToolbarPosition === 'bottom' ? 'bottom' : 'left'
  );
  const saveTimerRef = useRef<number | null>(null);

  useEffect(() => {
    const onAppearanceChanged = (e: Event) => {
      const detail = (e as CustomEvent<{ boardToolbarPosition?: 'left' | 'bottom' }>).detail;
      if (detail?.boardToolbarPosition) {
        setBoardToolbarPosition(detail.boardToolbarPosition);
      }
    };
    window.addEventListener('sedge:doc-appearance-changed', onAppearanceChanged);
    return () => window.removeEventListener('sedge:doc-appearance-changed', onAppearanceChanged);
  }, []);

  useEffect(() => {
    if (isCycle || isTooDeep || openContent !== undefined || !rootPath || !targetPath) return;
    let active = true;
    setDiskContent(null);
    setLoadError(null);
    void getPlatformAdapter()
      .readDocumentText(rootPath, targetPath)
      .then((text) => {
        if (active) setDiskContent(text);
      })
      .catch((err) => {
        if (active) setLoadError(`加载${kindLabel}失败：${String(err)}`);
      });
    return () => {
      active = false;
    };
  }, [isCycle, isTooDeep, kindLabel, openContent, rootPath, targetPath]);

  useEffect(() => {
    return () => {
      if (saveTimerRef.current !== null) window.clearTimeout(saveTimerRef.current);
    };
  }, []);

  const effectiveContent = openContent !== undefined ? openContent : diskContent;

  const handleChange = useCallback(
    (nextContent: string) => {
      if (openContent !== undefined) {
        updateDocumentDraft(targetPath, nextContent);
        return;
      }
      setDiskContent(nextContent);
      if (!rootPath) return;
      if (saveTimerRef.current !== null) window.clearTimeout(saveTimerRef.current);
      saveTimerRef.current = window.setTimeout(() => {
        void getPlatformAdapter()
          .writeDocumentText(rootPath, targetPath, nextContent)
          .catch((err) => toast.error(`保存内嵌${kindLabel}失败：${String(err)}`));
      }, 400);
    },
    [kindLabel, openContent, rootPath, targetPath, updateDocumentDraft]
  );

  if (isCycle) {
    return (
      <div className="flex flex-1 flex-col items-center justify-center gap-2 p-4 text-xs text-[var(--fg-muted)]">
        <span>检测到循环嵌套，无法在此处递归显示「{targetPath}」</span>
        <button
          type="button"
          onClick={() => onOpenLink(targetPath)}
          className="rounded-md border border-[var(--border-subtle)] px-2.5 py-1 text-[11px] text-[var(--fg-primary)] hover:bg-[var(--bg-hover)] cursor-pointer"
        >
          打开原文档
        </button>
      </div>
    );
  }

  if (isTooDeep) {
    return (
      <div className="flex flex-1 flex-col items-center justify-center gap-2 p-4 text-xs text-[var(--fg-muted)]">
        <span>已达到最大嵌套层级（{MAX_EMBED_DEPTH} 层），请点击打开查看完整内容</span>
        <button
          type="button"
          onClick={() => onOpenLink(targetPath)}
          className="rounded-md border border-[var(--border-subtle)] px-2.5 py-1 text-[11px] text-[var(--fg-primary)] hover:bg-[var(--bg-hover)] cursor-pointer"
        >
          打开原文档
        </button>
      </div>
    );
  }

  if (loadError) {
    return (
      <div className="flex flex-1 items-center justify-center p-4 text-xs text-[var(--fg-muted)]">
        {loadError}
      </div>
    );
  }
  if (effectiveContent === null) {
    return (
      <div className="flex flex-1 items-center justify-center p-4 text-xs text-[var(--fg-muted)]">
        正在加载{kindLabel}…
      </div>
    );
  }

  const docTitle = stripContentExtension(targetPath.split('/').pop() ?? targetPath);
  const nextAncestors = [...ancestorPaths, targetPath];
  const handleRevealAsset =
    isTauriRuntime() && rootPath
      ? (subPath: string) => {
          void revealNodeInExplorer(rootPath, `.assets/${subPath}`).catch((err) =>
            toast.error(`打开附件位置失败：${String(err)}`)
          );
        }
      : undefined;
  const handleOpenAsset =
    isTauriRuntime() && rootPath
      ? (subPath: string) => {
          void openAssetWithDefaultApp(rootPath, `.assets/${subPath}`).catch((err) =>
            toast.error(`使用系统程序打开失败：${String(err)}`)
          );
        }
      : undefined;

  return (
    <EditorErrorBoundary resetKey={`${targetPath}:${openRevision}`}>
      <Suspense fallback={<div className="flex-1" />}>
        {resolvedKind === 'database' ? (
          <LazyDatabaseEditor
            relativePath={targetPath}
            showDatabaseHeader={document.documentElement.dataset.showDatabaseHeader === 'true'}
            compactToolbar
            rawContent={effectiveContent}
            contentRevision={openRevision}
            colorScheme={appColorScheme}
            linkSuggestions={linkSuggestions}
            onChange={handleChange}
            onOpenLink={onOpenLink}
            resolveAssetUrl={resolveAssetUrl}
            onRevealAsset={handleRevealAsset}
            onOpenAssetPicker={onOpenAssetPicker}
          />
        ) : resolvedKind === 'board' ? (
          <LazyBoardEditor
            relativePath={targetPath}
            rawContent={effectiveContent}
            contentRevision={openRevision}
            colorScheme={appColorScheme}
            linkSuggestions={linkSuggestions}
            onChange={handleChange}
            onOpenLink={onOpenLink}
            onUploadAsset={onUploadAsset}
            resolveAssetUrl={resolveAssetUrl}
            onOpenAssetPicker={onOpenAssetPicker}
            toolbarPosition={boardToolbarPosition}
            onSaveExport={isTauriRuntime() ? saveBoardExportWithCard : undefined}
            onCreateDocument={async ({ title, content }) => {
              const created = await createDocument(
                getParentFolderFromRelativePath(targetPath),
                'markdown',
                title,
                content
              );
              return created
                ? {
                    relativePath: created.relativePath,
                    title: created.name,
                    contentKind: created.contentKind,
                  }
                : null;
            }}
          />
        ) : resolvedKind === 'mindmap' ? (
          <LazyMindmapEditor
            relativePath={targetPath}
            rawContent={effectiveContent}
            contentRevision={openRevision}
            colorScheme={appColorScheme}
            linkSuggestions={linkSuggestions}
            onChange={handleChange}
            onOpenLink={onOpenLink}
            onSaveExport={isTauriRuntime() ? saveMindmapExportWithCard : undefined}
            getWindowFullscreen={getWindowFullscreen}
            setWindowFullscreen={setWindowFullscreen}
          />
        ) : resolvedKind === 'markdown' ? (
          <div className="sedge-scroll flex min-h-0 flex-1 flex-col overflow-y-auto">
            <LazyMarkdownEditor
              relativePath={targetPath}
              documentTitle={docTitle}
              content={effectiveContent}
              contentRevision={openRevision}
              colorScheme={colorScheme}
              preferredLinkFormat={preferredLinkFormat}
              linkSuggestions={linkSuggestions}
              onChange={handleChange}
              onOpenLink={onOpenLink}
              onUploadAsset={onUploadAsset}
              resolveAssetUrl={resolveAssetUrl}
              onOpenAsset={handleOpenAsset}
              onOpenAssetPicker={onOpenAssetPicker}
              embedded
              titleStyleOverride="hidden"
              pageWidthOverride="full"
            />
          </div>
        ) : (
          <div className="sedge-scroll flex min-h-0 flex-1 flex-col overflow-y-auto">
            <LazyRichDocumentEditor
              relativePath={targetPath}
              documentTitle={docTitle}
              rawContent={effectiveContent}
              contentRevision={openRevision}
              colorScheme={colorScheme}
              linkSuggestions={linkSuggestions}
              onChange={handleChange}
              onOpenLink={onOpenLink}
              onUploadAsset={onUploadAsset}
              resolveAssetUrl={resolveAssetUrl}
              onRevealAsset={handleRevealAsset}
              onOpenAsset={handleOpenAsset}
              onOpenAssetPicker={onOpenAssetPicker}
              embedded
              titleStyleOverride="hidden"
              pageWidthOverride="full"
              renderEmbeddedDocument={({
                targetPath: nestedPath,
                contentKind: nestedKind,
                viewMode: nestedViewMode,
              }) =>
                nestedViewMode === 'card' ? (
                  <EmbeddedDocumentSnippet
                    rootPath={rootPath}
                    targetPath={nestedPath}
                    contentKind={nestedKind}
                  />
                ) : (
                  <EmbeddedDocumentFrame
                    rootPath={rootPath}
                    targetPath={nestedPath}
                    contentKind={nestedKind}
                    colorScheme={colorScheme}
                    appColorScheme={appColorScheme}
                    preferredLinkFormat={preferredLinkFormat}
                    linkSuggestions={linkSuggestions}
                    ancestorPaths={nextAncestors}
                    onOpenLink={onOpenLink}
                    onUploadAsset={onUploadAsset}
                    resolveAssetUrl={resolveAssetUrl}
                    onOpenAssetPicker={onOpenAssetPicker}
                  />
                )
              }
            />
          </div>
        )}
      </Suspense>
    </EditorErrorBoundary>
  );
};

export interface StageViewerProps {
  readonly relativePath: string;
  readonly isSplitPane?: boolean;
  readonly isSplitActive?: boolean;
  readonly isReadOnlyMirror?: boolean;
  readonly onSwapSplit?: () => void;
  readonly onCloseSplit?: () => void;
  readonly onSelectFolder?: (folderPath: string) => void;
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
  isSplitActive,
  isReadOnlyMirror,
  onSwapSplit,
  onCloseSplit,
  onSelectFolder,
  onOpenAssetPicker,
}: StageViewerProps) {
  const showSplitSubmenu = isSplitActive ?? Boolean(isSplitPane);
  const [diffDialogOpen, setDiffDialogOpen] = useState(false);
  const [docInfoOpen, setDocInfoOpen] = useState(false);
  const [versionHistoryOpen, setVersionHistoryOpen] = useState(false);
  const [markdownMode, setMarkdownMode] = useState<'live' | 'source'>('live');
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
  const [showDatabaseHeader, setShowDatabaseHeader] = useState<boolean>(
    () => document.documentElement.dataset.showDatabaseHeader === 'true'
  );
  const [boardToolbarPosition, setBoardToolbarPosition] = useState<'left' | 'bottom'>(() =>
    document.documentElement.dataset.boardToolbarPosition === 'bottom' ? 'bottom' : 'left'
  );
  const [globalDocPageWidth, setGlobalDocPageWidth] = useState<'standard' | 'wide' | 'full'>(() => {
    const raw = document.documentElement.dataset.docPageWidth;
    return raw === 'wide' || raw === 'full' ? raw : 'standard';
  });
  const [typewriterMode, setTypewriterMode] = useState<boolean>(
    () => document.documentElement.dataset.typewriterMode === 'true'
  );
  const [focusParagraphMode, setFocusParagraphMode] = useState<boolean>(
    () => document.documentElement.dataset.focusParagraphMode === 'true'
  );
  const [pageMenuOpen, setPageMenuOpen] = useState(false);
  const [pageMenuView, setPageMenuView] = useState<'main' | 'page-settings' | 'view' | 'export' | 'split' | 'board-grid'>('main');
  const [markdownExportDialogOpen, setMarkdownExportDialogOpen] = useState(false);
  const [markdownExportScope, setMarkdownExportScope] = useState<MarkdownExportScope>('text-only');
  const [printPreviewSource, setPrintPreviewSource] = useState<PrintPreviewSource | null>(null);
  const [exporting, setExporting] = useState(false);
  const pageMenuRef = useRef<HTMLDivElement | null>(null);
  const [findReplaceRequest, setFindReplaceRequest] = useState<{
    mode: 'find' | 'replace';
    token: number;
  } | null>(null);
  const [formatActionRequest, setFormatActionRequest] = useState<{
    type: 'first-line-indent' | 'capitalize-first-letter';
    token: number;
  } | null>(null);
  const [insertMediaRequest, setInsertMediaRequest] = useState<{
    kind: 'video' | 'file';
    token: number;
  } | null>(null);
  const [databaseActionRequest, setDatabaseActionRequest] = useState<{
    type: 'copy-markdown' | 'export-csv' | 'import-csv' | 'search' | 'undo' | 'redo';
    token: number;
  } | null>(null);
  const [textHistoryRequest, setTextHistoryRequest] = useState<{
    type: 'undo' | 'redo';
    token: number;
  } | null>(null);
  const [textHistoryState, setTextHistoryState] = useState({
    canUndo: false,
    canRedo: false,
  });
  useEffect(() => {
    setTextHistoryState({ canUndo: false, canRedo: false });
  }, [relativePath]);
  const [databaseToolbarState, setDatabaseToolbarState] = useState({
    searchExpanded: false,
    canUndo: false,
    canRedo: false,
    readOnly: false,
  });
  const [boardActionRequest, setBoardActionRequest] = useState<{
    type:
      | 'undo'
      | 'redo'
      | 'import-drawio'
      | 'open-export-image'
      | 'open-export-pdf'
      | 'print-board'
      | 'copy-image-clipboard'
      | 'export-png'
      | 'export-selection-png'
      | 'export-svg'
      | 'toggle-minimap'
      | 'toggle-quick-create'
      | 'grid-dots'
      | 'grid-lines'
      | 'grid-none';
    token: number;
  } | null>(null);
  const [boardToolbarState, setBoardToolbarState] = useState<{
    canUndo: boolean;
    canRedo: boolean;
    hasSelection: boolean;
    readOnly: boolean;
    minimapOpen: boolean;
    quickCreateOpen: boolean;
    gridMode: 'dots' | 'lines' | 'none';
  }>({
    canUndo: false,
    canRedo: false,
    hasSelection: false,
    readOnly: false,
    minimapOpen: false,
    quickCreateOpen: true,
    gridMode: 'dots',
  });
  const [mindmapActionRequest, setMindmapActionRequest] = useState<{
    type:
      | 'search'
      | 'undo'
      | 'redo'
      | 'toggle-theme'
      | 'expand-level-all'
      | 'expand-level-1'
      | 'expand-level-2'
      | 'expand-level-3'
      | 'toggle-minimap'
      | 'open-import'
      | 'open-export-outline'
      | 'open-export-image'
      | 'open-export-pdf'
      | 'print-mindmap'
      | 'copy-image-clipboard'
      | 'open-presentation'
      | 'open-shortcuts';
    token: number;
  } | null>(null);
  const [mindmapExpandMenuOpen, setMindmapExpandMenuOpen] = useState(false);
  const [mindmapToolbarState, setMindmapToolbarState] = useState<{
    canUndo: boolean;
    canRedo: boolean;
    readOnly: boolean;
    searchExpanded: boolean;
    themePanelOpen: boolean;
    minimapOpen: boolean;
    viewMode: 'map' | 'outline';
  }>({
    canUndo: false,
    canRedo: false,
    readOnly: false,
    searchExpanded: false,
    themePanelOpen: false,
    minimapOpen: false,
    viewMode: 'map',
  });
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
  const replaceDocumentContent = useWorkspaceStore((s) => s.replaceDocumentContent);
  const reloadExternalDocument = useWorkspaceStore((s) => s.reloadExternalDocument);
  const saveDirtyTabAsCopyAndReloadExternal = useWorkspaceStore(
    (s) => s.saveDirtyTabAsCopyAndReloadExternal
  );
  const dismissExternalNotice = useWorkspaceStore((s) => s.dismissExternalNotice);
  const openOrCreateLinkedDocument = useWorkspaceStore((s) => s.openOrCreateLinkedDocument);
  const uploadAsset = useWorkspaceStore((s) => s.uploadAsset);
  const resolveAssetUrl = useWorkspaceStore((s) => s.resolveAssetUrl);
  const checkAssetExists = useWorkspaceStore((s) => s.checkAssetExists);
  const deleteAssets = useWorkspaceStore((s) => s.deleteAssets);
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
          docPageWidth?: 'standard' | 'wide' | 'full';
          docOutlinePosition?: 'left' | 'right' | 'off';
          showDocInfo?: boolean;
          showDocProperties?: boolean;
          showDatabaseHeader?: boolean;
          boardToolbarPosition?: 'left' | 'bottom';
        }>
      ).detail;
      if (detail?.docPageWidth) {
        setGlobalDocPageWidth(detail.docPageWidth);
      }
      if (detail?.docOutlinePosition) {
        setOutlinePosition(detail.docOutlinePosition);
      }
      if (typeof detail?.showDocInfo === 'boolean') {
        setShowDocInfo(detail.showDocInfo);
      }
      if (typeof detail?.showDocProperties === 'boolean') {
        setShowDocProperties(detail.showDocProperties);
      }
      if (typeof detail?.showDatabaseHeader === 'boolean') {
        setShowDatabaseHeader(detail.showDatabaseHeader);
      }
      if (detail?.boardToolbarPosition) {
        setBoardToolbarPosition(detail.boardToolbarPosition);
      }
    };
    const onFocusModesChanged = (e: Event) => {
      const detail = (
        e as CustomEvent<{
          typewriterMode?: boolean;
          focusParagraphMode?: boolean;
        }>
      ).detail;
      if (typeof detail?.typewriterMode === 'boolean') {
        setTypewriterMode(detail.typewriterMode);
      }
      if (typeof detail?.focusParagraphMode === 'boolean') {
        setFocusParagraphMode(detail.focusParagraphMode);
      }
    };
    window.addEventListener('sedge:doc-appearance-changed', onAppearanceChanged);
    window.addEventListener('sedge:editor-focus-modes-changed', onFocusModesChanged);
    return () => {
      window.removeEventListener('sedge:doc-appearance-changed', onAppearanceChanged);
      window.removeEventListener('sedge:editor-focus-modes-changed', onFocusModesChanged);
    };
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
      const { detectRichDocToMarkdownLoss, richDocumentToMarkdownWithReport } = await import(
        '@sedge/module-document'
      );
      const lostItems = detectRichDocToMarkdownLoss(currentJson);
      const result = richDocumentToMarkdownWithReport(currentJson);

      if (lostItems.length === 0) {
        const parent = getParentFolder(relativePath);
        const created = await createDocument(
          parent,
          'markdown',
          `${title} (Markdown)`,
          result.markdown
        );
        toast.success(`已另存为 Markdown「${created.name}」（原文档已完整保留）`);
        return;
      }

      setConvertDialogState({
        open: true,
        markdown: result.markdown,
        warnings: lostItems.map((label, index) => ({
          code: `loss-${index}`,
          label,
          count: 1,
          detail: 'Markdown 不支持该特性，转换后可能会丢失或降级为普通文本。',
        })),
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
      toast.success(`已另存为 Markdown「${created.name}」（原文档已完整保留）`);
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
        `${title} (Sedge文档)`,
        JSON.stringify(payload, null, 2)
      );
      toast.success(`已另存为 Sedge文档「${created.name}」（原 Markdown 已完整保留）`);
    } catch (err) {
      toast.error(`另存为 Sedge文档失败：${String(err)}`);
    }
  };

  const updateGlobalAppearance = (patch: {
    showDocInfo?: boolean;
    showDocProperties?: boolean;
    docOutlinePosition?: DocOutlinePositionId;
    typewriterMode?: boolean;
    focusParagraphMode?: boolean;
  }) => {
    const current = loadUiTypographySettings();
    applyUiTypographySettings({ ...current, ...patch });
  };

  const handleFormatActionResult = useCallback(
    (result: { type: 'first-line-indent' | 'capitalize-first-letter'; count: number }) => {
      if (result.type === 'first-line-indent') {
        if (result.count > 0) {
          toast.success(`已为 ${result.count} 个正文段落设置首行缩进`);
        } else {
          toast.info('未发现需要设置首行缩进的正文段落');
        }
      } else {
        if (result.count > 0) {
          toast.success(`已将 ${result.count} 个正文段落的首字母大写`);
        } else {
          toast.info('未发现需要首字母大写的英文开头段落');
        }
      }
    },
    []
  );

  const handleToggleLockPage = () => {
    const nextLocked = !isPageLocked;
    void updateDocumentMetadata(relativePath, { locked: nextLocked })
      .then(() => {
        toast.success(nextLocked ? '已锁定当前页面（只读模式）' : '已解锁当前页面');
      })
      .catch((err) => toast.error(`更新锁定状态失败：${String(err)}`));
  };

  const handleExportMarkdown = async (scope: MarkdownExportScope) => {
    if (exporting) return;
    setExporting(true);
    const fileName = `${title || 'document'}.md`;
    const exportToast = createExportToast(fileName);
    try {
      let markdownText = content;
      if (contentKind === 'document') {
        const { richDocumentToMarkdownWithReport } = await import('@sedge/module-document');
        const report = richDocumentToMarkdownWithReport(content);
        markdownText = report.markdown;
      }

      if (scope === 'text-only') {
        markdownText = stripMarkdownMediaAndAttachments(markdownText);
        if (isTauriRuntime()) {
          const savedPath = await exportMarkdownWithDialog(fileName, markdownText, () =>
            exportToast.start()
          );
          if (!savedPath) {
            exportToast.cancel();
            return;
          }
          exportToast.success({ savedPath });
          return;
        }
      } else {
        const bundled = rewriteMarkdownAssetsForBundle(markdownText);
        if (isTauriRuntime()) {
          const savedPath =
            rootPath && bundled.assetSubPaths.length > 0
              ? await exportMarkdownWithAssetsDialog(
                  rootPath,
                  fileName,
                  bundled.markdown,
                  bundled.assetSubPaths,
                  () => exportToast.start()
                )
              : await exportMarkdownWithDialog(fileName, markdownText, () => exportToast.start());
          if (!savedPath) {
            exportToast.cancel();
            return;
          }
          exportToast.success({ savedPath });
          return;
        }
        markdownText = bundled.markdown;
      }

      const blob = new Blob([markdownText], { type: 'text/markdown;charset=utf-8' });
      const url = URL.createObjectURL(blob);
      const a = document.createElement('a');
      a.href = url;
      a.download = fileName;
      document.body.appendChild(a);
      a.click();
      document.body.removeChild(a);
      URL.revokeObjectURL(url);
      exportToast.success({ fileName, allowOpen: false });
    } catch (err) {
      exportToast.error(err, () => {
        void handleExportMarkdown(scope);
      });
    } finally {
      setExporting(false);
    }
  };

  useEffect(() => {
    const onOpenPrintPreview = (e: Event) => {
      if (e.defaultPrevented) return;
      const state = useWorkspaceStore.getState();
      const targetPath =
        state.activePane === 'right' && state.splitTabPath
          ? state.splitTabPath
          : state.activeTabPath;
      const matchesPane = Boolean(isSplitPane) === (state.activePane === 'right' && Boolean(state.splitTabPath));
      if (!matchesPane || relativePath !== targetPath) return;

      const detail = (e as CustomEvent<PrintPreviewSource>).detail;
      if (!detail) return;
      e.preventDefault();
      setPrintPreviewSource(detail);
    };
    window.addEventListener('sedge:open-print-preview', onOpenPrintPreview);
    return () => window.removeEventListener('sedge:open-print-preview', onOpenPrintPreview);
  }, [isSplitPane, relativePath]);

  const handleExportPdf = () => {
    if (contentKind !== 'document' && contentKind !== 'markdown') return;
    setPrintPreviewSource({
      kind: contentKind,
      content,
      title: title || '未命名文档',
      resolveAssetUrl,
    });
  };

  const handleExportWord = async () => {
    if (exporting || (contentKind !== 'document' && contentKind !== 'markdown')) return;
    setExporting(true);
    const fileName = `${title || 'document'}.doc`;
    const exportToast = createExportToast(fileName);
    try {
      const wordHtml = await buildWordDocumentHtml({
        contentKind,
        content,
        title: title || '未命名文档',
        resolveAssetUrl,
      });
      if (isTauriRuntime()) {
        const savedPath = await exportWordWithDialog(fileName, wordHtml, () =>
          exportToast.start()
        );
        if (!savedPath) {
          exportToast.cancel();
          return;
        }
        exportToast.success({ savedPath });
        return;
      }
      const blob = new Blob([wordHtml], { type: 'application/msword;charset=utf-8' });
      const url = URL.createObjectURL(blob);
      const a = document.createElement('a');
      a.href = url;
      a.download = fileName;
      document.body.appendChild(a);
      a.click();
      document.body.removeChild(a);
      URL.revokeObjectURL(url);
      exportToast.success({ fileName, allowOpen: false });
    } catch (err) {
      exportToast.error(err, () => {
        void handleExportWord();
      });
    } finally {
      setExporting(false);
    }
  };

  // 导出 Markdown 设置弹窗键盘快捷键
  useEffect(() => {
    if (!markdownExportDialogOpen) return;
    const onKey = (e: KeyboardEvent) => {
      if (e.key === 'Escape') {
        e.preventDefault();
        setMarkdownExportDialogOpen(false);
      } else if (e.key === 'Enter' && !e.isComposing) {
        e.preventDefault();
        setMarkdownExportDialogOpen(false);
        void handleExportMarkdown(markdownExportScope);
      }
    };
    window.addEventListener('keydown', onKey);
    return () => window.removeEventListener('keydown', onKey);
  }, [markdownExportDialogOpen, markdownExportScope]);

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
      .then(() => toast.success(`已删除「${title}」`))
      .catch((err) => toast.error(`删除失败：${String(err)}`));
  };

  const closePageMenu = () => {
    setPageMenuOpen(false);
    setPageMenuView('main');
  };

  const focusMode = useWorkspaceStore((s) => s.focusMode);
  const toggleFocusMode = useWorkspaceStore((s) => s.toggleFocusMode);
  const displayTitle = formatAutoUntitledDisplayName(title, relativePath);
  const parentFolderPath = getParentFolder(relativePath);
  const parentFolderSegments = useMemo(
    () => (parentFolderPath ? parentFolderPath.split('/').filter(Boolean) : []),
    [parentFolderPath]
  );
  const pageToolbarBg = isTextDocument
    ? resolvedTheme.activePalette.background
    : 'var(--bg-surface)';

  const pageMenuElement = (
        <div ref={pageMenuRef} className="relative">
          <button
            type="button"
            aria-label="页面更多设置"
            title="页面设置与更多操作"
            onClick={() => {
              setPageMenuOpen((v) => !v);
              setPageMenuView('main');
            }}
            className={`flex h-7 w-7 items-center justify-center rounded-md text-[var(--sidebar-icon)] transition-colors cursor-pointer ${
              pageMenuOpen
                ? 'bg-[var(--bg-hover)]'
                : 'hover:bg-[var(--bg-hover)]'
            }`}
          >
            <MoreHorizontal className="h-4 w-4" strokeWidth={1.75} />
          </button>

          {pageMenuOpen && (
            <div className="absolute right-0 top-full z-50 mt-1.5 w-[264px] rounded-xl border border-[var(--border-default)] bg-[var(--bg-elevated)] p-1.5 font-[family-name:var(--font-ui)] text-sm text-[var(--fg-primary)] shadow-xl">
              <div className="space-y-0.5">
                {isTextDocument && (
                  <>
                    {/* 页面设置（独立侧出二级面板） */}
                    <div
                      className="relative"
                      onMouseEnter={() => setPageMenuView('page-settings')}
                    >
                      <button
                        type="button"
                        onClick={() =>
                          setPageMenuView((v) => (v === 'page-settings' ? 'main' : 'page-settings'))
                        }
                        className={`flex w-full items-center justify-between rounded-lg px-2.5 py-1.5 text-left transition-colors cursor-pointer ${
                          pageMenuView === 'page-settings'
                            ? 'bg-[var(--bg-hover)]'
                            : 'hover:bg-[var(--bg-hover)]'
                        }`}
                      >
                        <span className="flex items-center gap-2">
                          <SlidersHorizontal className="h-3.5 w-3.5 text-[var(--sidebar-icon)]" />
                          <span>页面设置</span>
                        </span>
                        <ChevronRight className="h-3.5 w-3.5 text-[var(--fg-muted)]" />
                      </button>

                      {pageMenuView === 'page-settings' && (
                        <div className="absolute right-full top-0 z-50 pr-1.5">
                          <div className="w-[272px] rounded-xl border border-[var(--border-default)] bg-[var(--bg-elevated)] p-1.5 font-[family-name:var(--font-ui)] text-sm text-[var(--fg-primary)] shadow-xl">
                            {/* 页宽选择（参考卡片式缩略图） */}
                            <div className="px-1.5 pb-1.5 pt-1">
                              <div className="mb-2 flex items-center gap-1 px-0.5 text-xs text-[var(--fg-muted)]">
                                <span>为当前窗口选择合适页宽</span>
                                <span
                                  title="仅对当前文档生效；未单独设置时继承全局默认页宽"
                                  className="inline-flex items-center text-[var(--fg-muted)]/80"
                                >
                                  <HelpCircle className="h-3.5 w-3.5" strokeWidth={1.75} />
                                </span>
                              </div>
                              <div className="grid grid-cols-3 gap-2">
                                {(
                                  [
                                    { id: 'standard', label: '默认', barWidths: ['w-6', 'w-6', 'w-6', 'w-4'] },
                                    { id: 'wide', label: '较宽', barWidths: ['w-9', 'w-9', 'w-9', 'w-6'] },
                                    { id: 'full', label: '全宽', barWidths: ['w-full', 'w-full', 'w-full', 'w-3/5'] },
                                  ] as const
                                ).map((opt) => {
                                  const effectiveWidth = pageWidthOverride ?? globalDocPageWidth;
                                  const active = effectiveWidth === opt.id;
                                  return (
                                    <button
                                      key={opt.id}
                                      type="button"
                                      onClick={() =>
                                        void updateDocumentMetadata(relativePath, { pageWidth: opt.id })
                                      }
                                      className={`flex flex-col items-center rounded-xl border p-1.5 pb-2 transition-colors cursor-pointer ${
                                        active
                                          ? 'border-[#60a5fa] bg-[var(--bg-elevated)] text-[#2563eb] dark:border-blue-400/80 dark:text-blue-400'
                                          : 'border-[var(--border-default)] bg-[var(--bg-elevated)] text-[var(--fg-primary)] hover:bg-[var(--bg-hover)]'
                                      }`}
                                    >
                                      <div
                                        className={`mb-2 flex h-10 w-full flex-col items-start justify-center gap-[3px] rounded-lg px-1.5 ${
                                          active
                                            ? 'bg-[#e8f0fe] dark:bg-blue-500/20'
                                            : 'bg-[var(--bg-muted)]'
                                        }`}
                                      >
                                        {opt.barWidths.map((w, idx) => (
                                          <span
                                            key={idx}
                                            className={`block h-[2.5px] rounded-full ${
                                              opt.id === 'full' ? w : `mx-auto ${w}`
                                            } ${
                                              active
                                                ? 'bg-[#60a5fa] dark:bg-blue-400'
                                                : 'bg-[var(--fg-muted)]/45'
                                            }`}
                                          />
                                        ))}
                                      </div>
                                      <span className={`text-xs leading-none ${active ? 'font-medium' : ''}`}>
                                        {opt.label}
                                      </span>
                                    </button>
                                  );
                                })}
                              </div>
                            </div>

                            <div className="my-1 h-px bg-[var(--border-subtle)]" />

                            {/* 标题样式 */}
                            <div className="px-1.5 py-1">
                              <div className="mb-1.5 px-1 text-xs text-[var(--fg-muted)]">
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
                                      className={`rounded-md py-1 text-xs transition-colors cursor-pointer ${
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

                            <div className="my-1 h-px bg-[var(--border-subtle)]" />

                            {/* 全文排版操作 */}
                            <div className="space-y-0.5">
                              <button
                                type="button"
                                disabled={isPageLocked || Boolean(isReadOnlyMirror)}
                                onClick={() => {
                                  setFormatActionRequest({
                                    type: 'first-line-indent',
                                    token: Date.now(),
                                  });
                                  closePageMenu();
                                }}
                                className="flex w-full items-center gap-2 rounded-lg px-2.5 py-1.5 text-left text-sm text-[var(--fg-primary)] transition-colors hover:bg-[var(--bg-hover)] disabled:cursor-not-allowed disabled:opacity-45 cursor-pointer"
                              >
                                <IndentIncrease className="h-3.5 w-3.5 shrink-0 text-[var(--sidebar-icon)]" />
                                <span>全文首行缩进</span>
                              </button>

                              <button
                                type="button"
                                disabled={isPageLocked || Boolean(isReadOnlyMirror)}
                                onClick={() => {
                                  setFormatActionRequest({
                                    type: 'capitalize-first-letter',
                                    token: Date.now(),
                                  });
                                  closePageMenu();
                                }}
                                className="flex w-full items-center gap-2 rounded-lg px-2.5 py-1.5 text-left text-sm text-[var(--fg-primary)] transition-colors hover:bg-[var(--bg-hover)] disabled:cursor-not-allowed disabled:opacity-45 cursor-pointer"
                              >
                                <CaseSensitive className="h-3.5 w-3.5 shrink-0 text-[var(--sidebar-icon)]" />
                                <span>全文首字母大写</span>
                              </button>
                            </div>
                          </div>
                        </div>
                      )}
                    </div>

                    {/* 文档视图（独立侧出二级面板） */}
                    <div
                      className="relative"
                      onMouseEnter={() => setPageMenuView('view')}
                    >
                      <button
                        type="button"
                        onClick={() =>
                          setPageMenuView((v) => (v === 'view' ? 'main' : 'view'))
                        }
                        className={`flex w-full items-center justify-between rounded-lg px-2.5 py-1.5 text-left transition-colors cursor-pointer ${
                          pageMenuView === 'view'
                            ? 'bg-[var(--bg-hover)]'
                            : 'hover:bg-[var(--bg-hover)]'
                        }`}
                      >
                        <span className="flex items-center gap-2">
                          <Eye className="h-3.5 w-3.5 text-[var(--sidebar-icon)]" />
                          <span>文档视图</span>
                        </span>
                        <ChevronRight className="h-3.5 w-3.5 text-[var(--fg-muted)]" />
                      </button>

                      {pageMenuView === 'view' && (
                        <div className="absolute right-full top-0 z-50 pr-1.5">
                          <div className="w-[216px] space-y-0.5 rounded-xl border border-[var(--border-default)] bg-[var(--bg-elevated)] p-1.5 font-[family-name:var(--font-ui)] text-sm text-[var(--fg-primary)] shadow-xl">
                            {/* 打字机模式 */}
                            <button
                              type="button"
                              onClick={() =>
                                updateGlobalAppearance({ typewriterMode: !typewriterMode })
                              }
                              className="flex w-full items-center justify-between gap-2 rounded-lg px-2.5 py-1.5 text-left transition-colors hover:bg-[var(--bg-hover)] cursor-pointer"
                            >
                              <span className="flex items-center gap-2">
                                <AlignCenter className="h-3.5 w-3.5 shrink-0 text-[var(--sidebar-icon)]" />
                                <span>打字机模式</span>
                              </span>
                              <span
                                aria-hidden="true"
                                className={`relative inline-flex h-[18px] w-[32px] shrink-0 items-center rounded-full transition-colors ${
                                  typewriterMode
                                    ? 'bg-[var(--accent)]'
                                    : 'bg-[var(--border-strong,var(--bg-muted))]'
                                }`}
                              >
                                <span
                                  className={`inline-block h-[14px] w-[14px] transform rounded-full bg-white shadow-xs transition-transform ${
                                    typewriterMode ? 'translate-x-[16px]' : 'translate-x-[2px]'
                                  }`}
                                />
                              </span>
                            </button>

                            {/* 段落聚焦 */}
                            <button
                              type="button"
                              onClick={() =>
                                updateGlobalAppearance({ focusParagraphMode: !focusParagraphMode })
                              }
                              className="flex w-full items-center justify-between gap-2 rounded-lg px-2.5 py-1.5 text-left transition-colors hover:bg-[var(--bg-hover)] cursor-pointer"
                            >
                              <span className="flex items-center gap-2">
                                <Focus className="h-3.5 w-3.5 shrink-0 text-[var(--sidebar-icon)]" />
                                <span>段落聚焦</span>
                              </span>
                              <span
                                aria-hidden="true"
                                className={`relative inline-flex h-[18px] w-[32px] shrink-0 items-center rounded-full transition-colors ${
                                  focusParagraphMode
                                    ? 'bg-[var(--accent)]'
                                    : 'bg-[var(--border-strong,var(--bg-muted))]'
                                }`}
                              >
                                <span
                                  className={`inline-block h-[14px] w-[14px] transform rounded-full bg-white shadow-xs transition-transform ${
                                    focusParagraphMode ? 'translate-x-[16px]' : 'translate-x-[2px]'
                                  }`}
                                />
                              </span>
                            </button>

                            <div className="my-1 h-px bg-[var(--border-subtle)]" />

                            <button
                              type="button"
                              onClick={() => {
                                toggleFocusMode();
                                closePageMenu();
                              }}
                              className="flex w-full items-center gap-2 rounded-lg px-2.5 py-1.5 text-left text-sm text-[var(--fg-primary)] transition-colors hover:bg-[var(--bg-hover)] cursor-pointer"
                            >
                              <Maximize2 className="h-3.5 w-3.5 shrink-0 text-[var(--sidebar-icon)]" />
                              <span>{focusMode ? '退出专注模式' : '沉浸专注模式'}</span>
                            </button>
                          </div>
                        </div>
                      )}
                    </div>

                    <button
                      type="button"
                      onMouseEnter={() => setPageMenuView('main')}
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
                        <Search className="h-3.5 w-3.5 text-[var(--sidebar-icon)]" />
                        <span>查找和替换</span>
                      </span>
                      <span className="text-[11px] text-[var(--fg-muted)]">Ctrl+H</span>
                    </button>

                    <button
                      type="button"
                      onMouseEnter={() => setPageMenuView('main')}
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
                          <Lock className="h-3.5 w-3.5 text-[var(--sidebar-icon)]" />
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

                    <div className="my-1 h-px bg-[var(--border-subtle)]" />
                  </>
                )}

                {!showSplitSubmenu ? (
                  <button
                    type="button"
                    onMouseEnter={() => setPageMenuView('main')}
                    onClick={() => {
                      void openDocument(relativePath, { inSplit: true });
                      closePageMenu();
                    }}
                    className="flex w-full items-center gap-2 rounded-lg px-2.5 py-1.5 text-left transition-colors hover:bg-[var(--bg-hover)] cursor-pointer"
                  >
                    <Columns2 className="h-3.5 w-3.5 text-[var(--sidebar-icon)]" />
                    <span>分屏</span>
                  </button>
                ) : (
                  <div
                    className="relative"
                    onMouseEnter={() => setPageMenuView('split')}
                  >
                    <button
                      type="button"
                      onClick={() =>
                        setPageMenuView((v) => (v === 'split' ? 'main' : 'split'))
                      }
                      className={`flex w-full items-center justify-between gap-2 rounded-lg px-2.5 py-1.5 text-left transition-colors cursor-pointer ${
                        pageMenuView === 'split'
                          ? 'bg-[var(--bg-hover)]'
                          : 'hover:bg-[var(--bg-hover)]'
                      }`}
                    >
                      <span className="flex items-center gap-2">
                        <Columns2 className="h-3.5 w-3.5 text-[var(--sidebar-icon)]" />
                        <span>分屏</span>
                      </span>
                      <ChevronRight className="h-3.5 w-3.5 text-[var(--fg-muted)]" />
                    </button>
                    {pageMenuView === 'split' && (
                      <div className="absolute right-full top-0 z-50 pr-1.5">
                        <div className="w-[168px] space-y-0.5 rounded-xl border border-[var(--border-default)] bg-[var(--bg-elevated)] p-1.5 shadow-xl">
                          {onSwapSplit && (
                            <button
                              type="button"
                              onClick={() => {
                                onSwapSplit();
                                closePageMenu();
                              }}
                              className="flex w-full items-center gap-2 rounded-lg px-2.5 py-1.5 text-left transition-colors hover:bg-[var(--bg-hover)] cursor-pointer"
                            >
                              <ArrowLeftRight className="h-3.5 w-3.5 text-[var(--sidebar-icon)]" />
                              <span>左右互换</span>
                            </button>
                          )}
                          {onCloseSplit && (
                            <button
                              type="button"
                              onClick={() => {
                                onCloseSplit();
                                closePageMenu();
                              }}
                              className="flex w-full items-center gap-2 rounded-lg px-2.5 py-1.5 text-left transition-colors hover:bg-[var(--bg-hover)] cursor-pointer"
                            >
                              <X className="h-3.5 w-3.5 text-[var(--sidebar-icon)]" />
                              <span>关闭分屏</span>
                            </button>
                          )}
                        </div>
                      </div>
                    )}
                  </div>
                )}

                {contentKind === 'database' && (
                  <>
                    <button
                      type="button"
                      onMouseEnter={() => setPageMenuView('main')}
                      onClick={() => {
                        setDatabaseActionRequest({ type: 'copy-markdown', token: Date.now() });
                        toast.success('已复制 Markdown 表格');
                        closePageMenu();
                      }}
                      className="flex w-full items-center gap-2 rounded-lg px-2.5 py-1.5 text-left transition-colors hover:bg-[var(--bg-hover)] cursor-pointer"
                    >
                      <Copy className="h-3.5 w-3.5 text-[var(--sidebar-icon)]" />
                      <span>复制 Markdown 表格</span>
                    </button>

                    <button
                      type="button"
                      onMouseEnter={() => setPageMenuView('main')}
                      onClick={() => {
                        setDatabaseActionRequest({ type: 'import-csv', token: Date.now() });
                        closePageMenu();
                      }}
                      className="flex w-full items-center gap-2 rounded-lg px-2.5 py-1.5 text-left transition-colors hover:bg-[var(--bg-hover)] cursor-pointer"
                    >
                      <Upload className="h-3.5 w-3.5 text-[var(--sidebar-icon)]" />
                      <span>导入 CSV</span>
                    </button>

                    <button
                      type="button"
                      onMouseEnter={() => setPageMenuView('main')}
                      onClick={() => {
                        setDatabaseActionRequest({ type: 'export-csv', token: Date.now() });
                        closePageMenu();
                      }}
                      className="flex w-full items-center gap-2 rounded-lg px-2.5 py-1.5 text-left transition-colors hover:bg-[var(--bg-hover)] cursor-pointer"
                    >
                      <Download className="h-3.5 w-3.5 text-[var(--sidebar-icon)]" />
                      <span>导出 CSV</span>
                    </button>
                  </>
                )}

                {isTextDocument && (
                  <>
                    {/* 导出（独立侧出二级面板） */}
                    <div
                      className="relative"
                      onMouseEnter={() => setPageMenuView('export')}
                    >
                      <button
                        type="button"
                        onClick={() =>
                          setPageMenuView((v) => (v === 'export' ? 'main' : 'export'))
                        }
                        className={`flex w-full items-center justify-between rounded-lg px-2.5 py-1.5 text-left transition-colors cursor-pointer ${
                          pageMenuView === 'export'
                            ? 'bg-[var(--bg-hover)]'
                            : 'hover:bg-[var(--bg-hover)]'
                        }`}
                      >
                        <span className="flex items-center gap-2">
                          <Download className="h-3.5 w-3.5 text-[var(--sidebar-icon)]" />
                          <span>导出</span>
                        </span>
                        <ChevronRight className="h-3.5 w-3.5 text-[var(--fg-muted)]" />
                      </button>

                      {pageMenuView === 'export' && (
                        <div className="absolute right-full top-0 z-50 pr-1.5">
                          <div className="w-[168px] space-y-0.5 rounded-xl border border-[var(--border-default)] bg-[var(--bg-elevated)] p-1.5 shadow-xl">
                            <button
                              type="button"
                              onClick={() => {
                                closePageMenu();
                                setMarkdownExportDialogOpen(true);
                              }}
                              className="flex w-full items-center gap-2 rounded-lg px-2.5 py-1.5 text-left transition-colors hover:bg-[var(--bg-hover)] cursor-pointer"
                            >
                              <FileCode2 className="h-3.5 w-3.5 text-[var(--sidebar-icon)]" />
                              <span>Markdown</span>
                            </button>

                            <button
                              type="button"
                              onClick={() => {
                                closePageMenu();
                                void handleExportPdf();
                              }}
                              className="flex w-full items-center gap-2 rounded-lg px-2.5 py-1.5 text-left transition-colors hover:bg-[var(--bg-hover)] cursor-pointer"
                            >
                              <FileOutput className="h-3.5 w-3.5 text-[var(--sidebar-icon)]" />
                              <span>PDF</span>
                            </button>

                            <button
                              type="button"
                              onClick={() => {
                                closePageMenu();
                                void handleExportWord();
                              }}
                              className="flex w-full items-center gap-2 rounded-lg px-2.5 py-1.5 text-left transition-colors hover:bg-[var(--bg-hover)] cursor-pointer"
                            >
                              <FileText className="h-3.5 w-3.5 text-[var(--sidebar-icon)]" />
                              <span>Word</span>
                            </button>
                          </div>
                        </div>
                      )}
                    </div>

                    <button
                      type="button"
                      onMouseEnter={() => setPageMenuView('main')}
                      onClick={() => {
                        closePageMenu();
                        handleExportPdf();
                      }}
                      className="flex w-full items-center gap-2 rounded-lg px-2.5 py-1.5 text-left transition-colors hover:bg-[var(--bg-hover)] cursor-pointer"
                    >
                      <Printer className="h-3.5 w-3.5 text-[var(--sidebar-icon)]" />
                      <span>打印</span>
                    </button>

                    <button
                      type="button"
                      onMouseEnter={() => setPageMenuView('main')}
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
                      <FileOutput className="h-3.5 w-3.5 text-[var(--sidebar-icon)]" />
                      <span>
                        {contentKind === 'document'
                          ? '另存为 Markdown 副本'
                          : '另存为 Sedge文档副本'}
                      </span>
                    </button>
                  </>
                )}

                {contentKind === 'board' && (
                  <>
                    <button
                      type="button"
                      onMouseEnter={() => setPageMenuView('main')}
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
                          <Lock className="h-3.5 w-3.5 text-[var(--sidebar-icon)]" />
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

                    <div className="my-1 h-px bg-[var(--border-subtle)]" />

                    {/* 小地图开关（对标文档视图开关样式） */}
                    <button
                      type="button"
                      onMouseEnter={() => setPageMenuView('main')}
                      onClick={() =>
                        setBoardActionRequest((prev) => ({
                          type: 'toggle-minimap',
                          token: (prev?.token ?? 0) + 1,
                        }))
                      }
                      className="flex w-full items-center justify-between gap-2 rounded-lg px-2.5 py-1.5 text-left transition-colors hover:bg-[var(--bg-hover)] cursor-pointer"
                    >
                      <span className="flex items-center gap-2">
                        <MapIcon className="h-3.5 w-3.5 shrink-0 text-[var(--sidebar-icon)]" />
                        <span>小地图</span>
                      </span>
                      <span
                        aria-hidden="true"
                        className={`relative inline-flex h-[18px] w-[32px] shrink-0 items-center rounded-full transition-colors ${
                          boardToolbarState.minimapOpen
                            ? 'bg-[var(--accent)]'
                            : 'bg-[var(--border-strong,var(--bg-muted))]'
                        }`}
                      >
                        <span
                          className={`inline-block h-[14px] w-[14px] transform rounded-full bg-white shadow-xs transition-transform ${
                            boardToolbarState.minimapOpen ? 'translate-x-[16px]' : 'translate-x-[2px]'
                          }`}
                        />
                      </span>
                    </button>

                    {/* 快捷创建开关（Shift+Q） */}
                    <div
                      className="group/quick-create relative"
                      onMouseEnter={() => setPageMenuView('main')}
                    >
                      <button
                        type="button"
                        onClick={() =>
                          setBoardActionRequest((prev) => ({
                            type: 'toggle-quick-create',
                            token: (prev?.token ?? 0) + 1,
                          }))
                        }
                        className="flex w-full items-center justify-between gap-2 rounded-lg px-2.5 py-1.5 text-left transition-colors hover:bg-[var(--bg-hover)] cursor-pointer"
                      >
                        <span className="flex items-center gap-2">
                          <CirclePlus className="h-3.5 w-3.5 shrink-0 text-[var(--sidebar-icon)]" />
                          <span>快捷创建</span>
                        </span>
                        <span className="flex items-center gap-2">
                          <span className="text-[11px] text-[var(--fg-muted)]">Shift+Q</span>
                          <span
                            aria-hidden="true"
                            className={`relative inline-flex h-[18px] w-[32px] shrink-0 items-center rounded-full transition-colors ${
                              boardToolbarState.quickCreateOpen
                                ? 'bg-[var(--accent)]'
                                : 'bg-[var(--border-strong,var(--bg-muted))]'
                            }`}
                          >
                            <span
                              className={`inline-block h-[14px] w-[14px] transform rounded-full bg-white shadow-xs transition-transform ${
                                boardToolbarState.quickCreateOpen ? 'translate-x-[16px]' : 'translate-x-[2px]'
                              }`}
                            />
                          </span>
                        </span>
                      </button>
                      <div className="pointer-events-none invisible absolute right-full top-1/2 z-50 mr-2 w-[196px] -translate-y-1/2 rounded-lg border border-[var(--border-default)] bg-[var(--bg-elevated)] px-2.5 py-2 text-[11px] leading-[1.45] text-[var(--fg-secondary)] opacity-0 shadow-xl transition-opacity duration-150 group-hover/quick-create:visible group-hover/quick-create:opacity-100">
                        显示或隐藏图形周围的快捷创建入口
                      </div>
                    </div>

                    {/* 背景网格设置（独立侧出二级面板） */}
                    <div
                      className="relative"
                      onMouseEnter={() => setPageMenuView('board-grid')}
                    >
                      <button
                        type="button"
                        onClick={() =>
                          setPageMenuView((v) => (v === 'board-grid' ? 'main' : 'board-grid'))
                        }
                        className={`flex w-full items-center justify-between rounded-lg px-2.5 py-1.5 text-left transition-colors cursor-pointer ${
                          pageMenuView === 'board-grid'
                            ? 'bg-[var(--bg-hover)]'
                            : 'hover:bg-[var(--bg-hover)]'
                        }`}
                      >
                        <span className="flex items-center gap-2">
                          <Grid3x3 className="h-3.5 w-3.5 text-[var(--sidebar-icon)]" />
                          <span>背景网格</span>
                        </span>
                        <span className="flex items-center gap-1 text-xs text-[var(--fg-muted)]">
                          <span>
                            {boardToolbarState.gridMode === 'dots'
                              ? '点阵'
                              : boardToolbarState.gridMode === 'lines'
                                ? '网格'
                                : '无'}
                          </span>
                          <ChevronRight className="h-3.5 w-3.5 text-[var(--fg-muted)]" />
                        </span>
                      </button>

                      {pageMenuView === 'board-grid' && (
                        <div className="absolute right-full top-0 z-50 pr-1.5">
                          <div className="w-[148px] space-y-0.5 rounded-xl border border-[var(--border-default)] bg-[var(--bg-elevated)] p-1.5 shadow-xl">
                            {(
                              [
                                { id: 'dots', action: 'grid-dots', label: '点阵' },
                                { id: 'lines', action: 'grid-lines', label: '网格' },
                                { id: 'none', action: 'grid-none', label: '无背景' },
                              ] as const
                            ).map((opt) => (
                              <button
                                key={opt.id}
                                type="button"
                                onClick={() => {
                                  setBoardActionRequest((prev) => ({
                                    type: opt.action,
                                    token: (prev?.token ?? 0) + 1,
                                  }));
                                  closePageMenu();
                                }}
                                className="flex w-full items-center justify-between rounded-lg px-2.5 py-1.5 text-left transition-colors hover:bg-[var(--bg-hover)] cursor-pointer"
                              >
                                <span>{opt.label}</span>
                                {boardToolbarState.gridMode === opt.id && (
                                  <Check className="h-3.5 w-3.5 text-[var(--accent)]" />
                                )}
                              </button>
                            ))}
                          </div>
                        </div>
                      )}
                    </div>

                    <div
                      className="group/import-drawio relative"
                      onMouseEnter={() => setPageMenuView('main')}
                    >
                      <button
                        type="button"
                        disabled={isPageLocked}
                        onClick={() => {
                          setBoardActionRequest((prev) => ({
                            type: 'import-drawio',
                            token: (prev?.token ?? 0) + 1,
                          }));
                          closePageMenu();
                        }}
                        className="flex w-full items-center gap-2 rounded-lg px-2.5 py-1.5 text-left transition-colors hover:bg-[var(--bg-hover)] disabled:cursor-not-allowed disabled:opacity-45 cursor-pointer"
                      >
                        <Upload className="h-3.5 w-3.5 text-[var(--sidebar-icon)]" />
                        <span>导入…</span>
                      </button>
                      <div className="pointer-events-none invisible absolute right-full top-1/2 z-50 mr-2 w-[224px] -translate-y-1/2 rounded-lg border border-[var(--border-default)] bg-[var(--bg-elevated)] px-2.5 py-2 text-[11px] leading-[1.45] text-[var(--fg-secondary)] opacity-0 shadow-xl transition-opacity duration-150 group-hover/import-drawio:visible group-hover/import-drawio:opacity-100">
                        支持导入 .drawio / .xml / .drawio.svg 文件；已尽可能兼容常见图形与连线，导入后的图形可能与源文件不完全一致。
                      </div>
                    </div>

                    <div
                      className="relative"
                      onMouseEnter={() => setPageMenuView('export')}
                    >
                    <button
                      type="button"
                      onClick={() =>
                        setPageMenuView((v) => (v === 'export' ? 'main' : 'export'))
                      }
                      className={`flex w-full items-center justify-between rounded-lg px-2.5 py-1.5 text-left transition-colors cursor-pointer ${
                        pageMenuView === 'export'
                          ? 'bg-[var(--bg-hover)]'
                          : 'hover:bg-[var(--bg-hover)]'
                      }`}
                    >
                      <span className="flex items-center gap-2">
                        <Download className="h-3.5 w-3.5 text-[var(--sidebar-icon)]" />
                        <span>导出</span>
                      </span>
                      <ChevronRight className="h-3.5 w-3.5 text-[var(--fg-muted)]" />
                    </button>

                    {pageMenuView === 'export' && (
                      <div className="absolute right-full top-0 z-50 pr-1.5">
                        <div className="w-[216px] space-y-0.5 rounded-xl border border-[var(--border-default)] bg-[var(--bg-elevated)] p-1.5 shadow-xl">
                          <button
                            type="button"
                            onClick={() => {
                              setBoardActionRequest((prev) => ({
                                type: 'open-export-image',
                                token: (prev?.token ?? 0) + 1,
                              }));
                              closePageMenu();
                            }}
                            className="flex w-full items-center gap-2 rounded-lg px-2.5 py-1.5 text-left transition-colors hover:bg-[var(--bg-hover)] cursor-pointer"
                          >
                            <ImageIcon className="h-3.5 w-3.5 text-[var(--sidebar-icon)]" />
                            <span>导出 PNG / SVG…</span>
                          </button>

                          <button
                            type="button"
                            onClick={() => {
                              setBoardActionRequest((prev) => ({
                                type: 'open-export-pdf',
                                token: (prev?.token ?? 0) + 1,
                              }));
                              closePageMenu();
                            }}
                            className="flex w-full items-center gap-2 rounded-lg px-2.5 py-1.5 text-left transition-colors hover:bg-[var(--bg-hover)] cursor-pointer"
                          >
                            <FileText className="h-3.5 w-3.5 text-[var(--sidebar-icon)]" />
                            <span>导出 PDF…</span>
                          </button>

                          <div className="my-1 h-px bg-[var(--border-subtle)]" />

                          <button
                            type="button"
                            onClick={() => {
                              setBoardActionRequest((prev) => ({
                                type: 'copy-image-clipboard',
                                token: (prev?.token ?? 0) + 1,
                              }));
                              closePageMenu();
                            }}
                            className="flex w-full items-center justify-between gap-2 rounded-lg px-2.5 py-1.5 text-left transition-colors hover:bg-[var(--bg-hover)] cursor-pointer"
                          >
                            <span className="flex items-center gap-2">
                              <Copy className="h-3.5 w-3.5 text-[var(--sidebar-icon)]" />
                              <span>复制到剪贴板</span>
                            </span>
                            <span className="text-[11px] text-[var(--fg-muted)]">Ctrl+Shift+C</span>
                          </button>
                        </div>
                      </div>
                    )}
                  </div>

                    <button
                      type="button"
                      onMouseEnter={() => setPageMenuView('main')}
                      onClick={() => {
                        setBoardActionRequest((prev) => ({
                          type: 'print-board',
                          token: (prev?.token ?? 0) + 1,
                        }));
                        closePageMenu();
                      }}
                      className="flex w-full items-center gap-2 rounded-lg px-2.5 py-1.5 text-left transition-colors hover:bg-[var(--bg-hover)] cursor-pointer"
                    >
                      <Printer className="h-3.5 w-3.5 text-[var(--sidebar-icon)]" />
                      <span>打印</span>
                    </button>
                  </>
                )}

                {contentKind === 'mindmap' && (
                  <>
                    <div className="my-1 h-px bg-[var(--border-subtle)]" />

                    {/* 小地图开关（对齐白板样式） */}
                    <button
                      type="button"
                      onMouseEnter={() => setPageMenuView('main')}
                      onClick={() =>
                        setMindmapActionRequest((prev) => ({
                          type: 'toggle-minimap',
                          token: (prev?.token ?? 0) + 1,
                        }))
                      }
                      className="flex w-full items-center justify-between gap-2 rounded-lg px-2.5 py-1.5 text-left transition-colors hover:bg-[var(--bg-hover)] cursor-pointer"
                    >
                      <span className="flex items-center gap-2">
                        <MapIcon className="h-3.5 w-3.5 shrink-0 text-[var(--sidebar-icon)]" />
                        <span>小地图</span>
                      </span>
                      <span
                        aria-hidden="true"
                        className={`relative inline-flex h-[18px] w-[32px] shrink-0 items-center rounded-full transition-colors ${
                          mindmapToolbarState.minimapOpen
                            ? 'bg-[var(--accent)]'
                            : 'bg-[var(--border-strong,var(--bg-muted))]'
                        }`}
                      >
                        <span
                          className={`inline-block h-[14px] w-[14px] transform rounded-full bg-white shadow-xs transition-transform ${
                            mindmapToolbarState.minimapOpen
                              ? 'translate-x-[16px]'
                              : 'translate-x-[2px]'
                          }`}
                        />
                      </span>
                    </button>

                    <button
                      type="button"
                      onMouseEnter={() => setPageMenuView('main')}
                      onClick={() => {
                        setMindmapActionRequest((prev) => ({
                          type: 'open-presentation',
                          token: (prev?.token ?? 0) + 1,
                        }));
                        closePageMenu();
                      }}
                      className="flex w-full items-center gap-2 rounded-lg px-2.5 py-1.5 text-left transition-colors hover:bg-[var(--bg-hover)] cursor-pointer"
                    >
                      <Presentation className="h-3.5 w-3.5 text-[var(--sidebar-icon)]" />
                      <span>演示放映</span>
                    </button>

                    <div
                      className="group/import-mindmap relative"
                      onMouseEnter={() => setPageMenuView('main')}
                    >
                      <button
                        type="button"
                        disabled={isPageLocked}
                        onClick={() => {
                          setMindmapActionRequest((prev) => ({
                            type: 'open-import',
                            token: (prev?.token ?? 0) + 1,
                          }));
                          closePageMenu();
                        }}
                        className="flex w-full items-center gap-2 rounded-lg px-2.5 py-1.5 text-left transition-colors hover:bg-[var(--bg-hover)] disabled:cursor-not-allowed disabled:opacity-45 cursor-pointer"
                      >
                        <Upload className="h-3.5 w-3.5 text-[var(--sidebar-icon)]" />
                        <span>导入…</span>
                      </button>
                      <div className="pointer-events-none invisible absolute right-full top-1/2 z-50 mr-2 w-[224px] -translate-y-1/2 rounded-lg border border-[var(--border-default)] bg-[var(--bg-elevated)] px-2.5 py-2 text-[11px] leading-[1.45] text-[var(--fg-secondary)] opacity-0 shadow-xl transition-opacity duration-150 group-hover/import-mindmap:visible group-hover/import-mindmap:opacity-100">
                        支持导入 .xmind、.mm（FreeMind）、.opml 与 Markdown 缩进大纲文件。
                      </div>
                    </div>

                    <div
                      className="relative"
                      onMouseEnter={() => setPageMenuView('export')}
                    >
                      <button
                        type="button"
                        onClick={() =>
                          setPageMenuView((v) => (v === 'export' ? 'main' : 'export'))
                        }
                        className={`flex w-full items-center justify-between rounded-lg px-2.5 py-1.5 text-left transition-colors cursor-pointer ${
                          pageMenuView === 'export'
                            ? 'bg-[var(--bg-hover)]'
                            : 'hover:bg-[var(--bg-hover)]'
                        }`}
                      >
                        <span className="flex items-center gap-2">
                          <Download className="h-3.5 w-3.5 text-[var(--sidebar-icon)]" />
                          <span>导出</span>
                        </span>
                        <ChevronRight className="h-3.5 w-3.5 text-[var(--fg-muted)]" />
                      </button>

                      {pageMenuView === 'export' && (
                        <div className="absolute right-full top-0 z-50 pr-1.5">
                          <div className="w-[216px] space-y-0.5 rounded-xl border border-[var(--border-default)] bg-[var(--bg-elevated)] p-1.5 shadow-xl">
                            <button
                              type="button"
                              onClick={() => {
                                setMindmapActionRequest((prev) => ({
                                  type: 'open-export-outline',
                                  token: (prev?.token ?? 0) + 1,
                                }));
                                closePageMenu();
                              }}
                              className="flex w-full items-center gap-2 rounded-lg px-2.5 py-1.5 text-left transition-colors hover:bg-[var(--bg-hover)] cursor-pointer"
                            >
                              <FileOutput className="h-3.5 w-3.5 text-[var(--sidebar-icon)]" />
                              <span>导出 OPML / Markdown…</span>
                            </button>

                            <button
                              type="button"
                              onClick={() => {
                                setMindmapActionRequest((prev) => ({
                                  type: 'open-export-image',
                                  token: (prev?.token ?? 0) + 1,
                                }));
                                closePageMenu();
                              }}
                              className="flex w-full items-center gap-2 rounded-lg px-2.5 py-1.5 text-left transition-colors hover:bg-[var(--bg-hover)] cursor-pointer"
                            >
                              <ImageIcon className="h-3.5 w-3.5 text-[var(--sidebar-icon)]" />
                              <span>导出 PNG / SVG…</span>
                            </button>

                            <button
                              type="button"
                              onClick={() => {
                                setMindmapActionRequest((prev) => ({
                                  type: 'open-export-pdf',
                                  token: (prev?.token ?? 0) + 1,
                                }));
                                closePageMenu();
                              }}
                              className="flex w-full items-center gap-2 rounded-lg px-2.5 py-1.5 text-left transition-colors hover:bg-[var(--bg-hover)] cursor-pointer"
                            >
                              <FileText className="h-3.5 w-3.5 text-[var(--sidebar-icon)]" />
                              <span>导出 PDF…</span>
                            </button>

                            <div className="my-1 h-px bg-[var(--border-subtle)]" />

                            <button
                              type="button"
                              onClick={() => {
                                setMindmapActionRequest((prev) => ({
                                  type: 'copy-image-clipboard',
                                  token: (prev?.token ?? 0) + 1,
                                }));
                                closePageMenu();
                              }}
                              className="flex w-full items-center gap-2 rounded-lg px-2.5 py-1.5 text-left transition-colors hover:bg-[var(--bg-hover)] cursor-pointer"
                            >
                              <Copy className="h-3.5 w-3.5 text-[var(--sidebar-icon)]" />
                              <span>复制为图片</span>
                            </button>
                          </div>
                        </div>
                      )}
                    </div>

                    <button
                      type="button"
                      onMouseEnter={() => setPageMenuView('main')}
                      onClick={() => {
                        setMindmapActionRequest((prev) => ({
                          type: 'print-mindmap',
                          token: (prev?.token ?? 0) + 1,
                        }));
                        closePageMenu();
                      }}
                      className="flex w-full items-center gap-2 rounded-lg px-2.5 py-1.5 text-left transition-colors hover:bg-[var(--bg-hover)] cursor-pointer"
                    >
                      <Printer className="h-3.5 w-3.5 text-[var(--sidebar-icon)]" />
                      <span>打印</span>
                    </button>

                    <button
                      type="button"
                      onMouseEnter={() => setPageMenuView('main')}
                      onClick={() => {
                        setMindmapActionRequest((prev) => ({
                          type: 'open-shortcuts',
                          token: (prev?.token ?? 0) + 1,
                        }));
                        closePageMenu();
                      }}
                      className="flex w-full items-center gap-2 rounded-lg px-2.5 py-1.5 text-left transition-colors hover:bg-[var(--bg-hover)] cursor-pointer"
                    >
                      <Keyboard className="h-3.5 w-3.5 text-[var(--sidebar-icon)]" />
                      <span>快捷键说明</span>
                    </button>
                  </>
                )}

                <div className="my-1 h-px bg-[var(--border-subtle)]" />

                <button
                  type="button"
                  onMouseEnter={() => setPageMenuView('main')}
                  onClick={() => {
                    setDocInfoOpen(true);
                    closePageMenu();
                  }}
                  className="flex w-full items-center gap-2 rounded-lg px-2.5 py-1.5 text-left transition-colors hover:bg-[var(--bg-hover)] cursor-pointer"
                >
                  <Info className="h-3.5 w-3.5 text-[var(--sidebar-icon)]" />
                  <span>文档信息</span>
                </button>

                {isTauriRuntime() && (
                  <button
                    type="button"
                    onMouseEnter={() => setPageMenuView('main')}
                    onClick={() => {
                      setVersionHistoryOpen(true);
                      closePageMenu();
                    }}
                    className="flex w-full items-center gap-2 rounded-lg px-2.5 py-1.5 text-left transition-colors hover:bg-[var(--bg-hover)] cursor-pointer"
                  >
                    <History className="h-3.5 w-3.5 text-[var(--sidebar-icon)]" />
                    <span>版本历史</span>
                  </button>
                )}

                {isTauriRuntime() && rootPath && (
                  <button
                    type="button"
                    onMouseEnter={() => setPageMenuView('main')}
                    onClick={() => {
                      handleRevealInExplorer();
                      closePageMenu();
                    }}
                    className="flex w-full items-center gap-2 rounded-lg px-2.5 py-1.5 text-left transition-colors hover:bg-[var(--bg-hover)] cursor-pointer"
                  >
                    <FolderOpen className="h-3.5 w-3.5 text-[var(--sidebar-icon)]" />
                    <span>{getRevealInFileManagerLabel()}</span>
                  </button>
                )}

                {currentNode && (
                  <button
                    type="button"
                    onMouseEnter={() => setPageMenuView('main')}
                    onClick={handleMoveToTrash}
                    className="flex w-full items-center gap-2 rounded-lg px-2.5 py-1.5 text-left text-red-500 transition-colors hover:bg-red-500/10 cursor-pointer"
                  >
                    <Trash2 className="h-3.5 w-3.5" />
                    <span>删除</span>
                  </button>
                )}
              </div>
            </div>
          )}
        </div>
  );

  return (
    <div
      className="relative flex min-h-0 min-w-0 flex-1 flex-col overflow-hidden bg-[var(--bg-surface)]"
      style={
        {
          '--page-toolbar-bg': pageToolbarBg,
        } as React.CSSProperties
      }
    >
      {/* 页面顶部工具栏：文本类文档悬浮覆盖并带短距底部模糊淡出；数据库/画板/导图采用独立无底线页头，不遮挡内部菜单 */}
      <header
        className={
          isTextDocument
            ? 'sedge-page-toolbar'
            : 'relative z-20 shrink-0 bg-[var(--bg-surface)]'
        }
      >
        {isTextDocument && (
          <div aria-hidden="true" className="sedge-page-toolbar-backdrop" />
        )}
        <div
          className={`pointer-events-auto relative z-10 flex items-center justify-between gap-3 px-5 ${
            isTextDocument ? 'h-10' : 'h-11'
          }`}
        >
          {/* 左侧：文档路径面包屑与当前文档名 */}
          <div className="flex min-w-0 flex-1 items-center gap-1 text-[13px]">
            {parentFolderSegments.length > 0 && (() => {
              const folderCrumbs = parentFolderSegments.map((seg, idx) => ({
                label: seg,
                path: parentFolderSegments.slice(0, idx + 1).join('/'),
              }));
              const isCollapsed = folderCrumbs.length > 2;
              const firstCrumb = folderCrumbs[0]!;
              const hiddenCrumbs = isCollapsed ? folderCrumbs.slice(1, -1) : [];
              const lastCrumb = isCollapsed ? folderCrumbs[folderCrumbs.length - 1]! : null;
              const visibleDirect = isCollapsed ? [] : folderCrumbs;

              const renderCrumbBtn = (crumb: { label: string; path: string }) => (
                <button
                  key={crumb.path}
                  type="button"
                  title={crumb.label}
                  onClick={() => onSelectFolder?.(crumb.path)}
                  className="max-w-[136px] shrink truncate rounded-md px-1.5 py-0.5 text-[var(--fg-muted)] transition-colors hover:bg-[var(--bg-hover)] hover:text-[var(--fg-primary)] cursor-pointer"
                >
                  {crumb.label}
                </button>
              );

              const renderSep = (key: string) => (
                <span
                  key={key}
                  aria-hidden="true"
                  className="shrink-0 select-none text-[var(--fg-muted)]/50"
                >
                  /
                </span>
              );

              return (
                <div className="flex min-w-0 shrink items-center gap-0.5">
                  {isCollapsed ? (
                    <>
                      {renderCrumbBtn(firstCrumb)}
                      {renderSep('sep-first')}
                      <DropdownMenu>
                        <DropdownMenuTrigger asChild>
                          <button
                            type="button"
                            title={`展开 ${hiddenCrumbs.length} 级中间目录`}
                            aria-label="展开中间目录"
                            className="flex h-6 shrink-0 items-center justify-center rounded-md px-1.5 text-[var(--fg-muted)] outline-none transition-colors hover:bg-[var(--bg-hover)] hover:text-[var(--fg-primary)] data-[state=open]:bg-[var(--bg-hover)] data-[state=open]:text-[var(--fg-primary)] cursor-pointer"
                          >
                            <MoreHorizontal className="h-3.5 w-3.5" strokeWidth={1.75} />
                          </button>
                        </DropdownMenuTrigger>
                        <DropdownMenuContent
                          align="start"
                          className="w-48"
                          onCloseAutoFocus={(e) => e.preventDefault()}
                        >
                          {hiddenCrumbs.map((crumb) => (
                            <DropdownMenuItem
                              key={crumb.path}
                              onSelect={() => onSelectFolder?.(crumb.path)}
                              title={crumb.label}
                            >
                              <FolderNodeIcon
                                expanded={false}
                                className="h-3.5 w-3.5 shrink-0 text-[var(--sidebar-icon)]"
                              />
                              <span className="truncate">{crumb.label}</span>
                            </DropdownMenuItem>
                          ))}
                        </DropdownMenuContent>
                      </DropdownMenu>
                      {renderSep('sep-ellipsis')}
                      {lastCrumb && renderCrumbBtn(lastCrumb)}
                      {renderSep('sep-last')}
                    </>
                  ) : (
                    visibleDirect.map((crumb) => (
                      <React.Fragment key={crumb.path}>
                        {renderCrumbBtn(crumb)}
                        {renderSep(`sep-${crumb.path}`)}
                      </React.Fragment>
                    ))
                  )}
                </div>
              );
            })()}
            <span
              title={displayTitle}
              className="min-w-0 truncate pl-0.5 font-medium text-[var(--fg-primary)]"
            >
              {displayTitle}
            </span>
            {isReadOnlyMirror && (
              <span
                title="左右打开了同一篇文档，右栏自动设为只读对照以防编辑冲突"
                className="ml-1.5 shrink-0 rounded px-1.5 py-0.5 text-[11px] font-medium text-[var(--fg-muted)] bg-[var(--bg-muted)]"
              >
                只读对照
              </span>
            )}
            {(isTextDocument || contentKind === 'board') && isPageLocked && (
              <button
                type="button"
                onClick={handleToggleLockPage}
                title="当前页面已锁定，点击解锁"
                className="ml-1 flex h-6 shrink-0 items-center gap-1 rounded-md border border-amber-500/30 bg-amber-500/10 px-2 text-[11px] font-medium text-amber-600 transition-colors hover:bg-amber-500/20 cursor-pointer"
              >
                <Lock className="h-3 w-3" />
                <span>已锁定</span>
              </button>
            )}
          </div>

          {/* 右侧：统一三组划分（第一组：编辑历史｜第二组：内容专属区域｜第三组：通用更多操作） */}
          {(() => {
            const historyGroup =
              contentKind === 'database' && !databaseToolbarState.readOnly ? (
                <>
                  <button
                    type="button"
                    title="撤销 (Ctrl+Z)"
                    aria-label="撤销"
                    disabled={!databaseToolbarState.canUndo}
                    onClick={() =>
                      setDatabaseActionRequest((prev) => ({
                        type: 'undo',
                        token: (prev?.token ?? 0) + 1,
                      }))
                    }
                    className="flex h-7 w-7 items-center justify-center rounded-md text-[var(--sidebar-icon)] transition-colors hover:bg-[var(--bg-hover)] disabled:pointer-events-none disabled:opacity-35 cursor-pointer"
                  >
                    <Undo2 className="h-4 w-4" strokeWidth={1.75} />
                  </button>
                  <button
                    type="button"
                    title="重做 (Ctrl+Y)"
                    aria-label="重做"
                    disabled={!databaseToolbarState.canRedo}
                    onClick={() =>
                      setDatabaseActionRequest((prev) => ({
                        type: 'redo',
                        token: (prev?.token ?? 0) + 1,
                      }))
                    }
                    className="flex h-7 w-7 items-center justify-center rounded-md text-[var(--sidebar-icon)] transition-colors hover:bg-[var(--bg-hover)] disabled:pointer-events-none disabled:opacity-35 cursor-pointer"
                  >
                    <Redo2 className="h-4 w-4" strokeWidth={1.75} />
                  </button>
                </>
              ) : contentKind === 'board' && !boardToolbarState.readOnly ? (
                <>
                  <button
                    type="button"
                    title="撤销 (Ctrl+Z)"
                    aria-label="撤销"
                    disabled={!boardToolbarState.canUndo}
                    onClick={() =>
                      setBoardActionRequest((prev) => ({
                        type: 'undo',
                        token: (prev?.token ?? 0) + 1,
                      }))
                    }
                    className="flex h-7 w-7 items-center justify-center rounded-md text-[var(--sidebar-icon)] transition-colors hover:bg-[var(--bg-hover)] disabled:pointer-events-none disabled:opacity-35 cursor-pointer"
                  >
                    <Undo2 className="h-4 w-4" strokeWidth={1.75} />
                  </button>
                  <button
                    type="button"
                    title="重做 (Ctrl+Y)"
                    aria-label="重做"
                    disabled={!boardToolbarState.canRedo}
                    onClick={() =>
                      setBoardActionRequest((prev) => ({
                        type: 'redo',
                        token: (prev?.token ?? 0) + 1,
                      }))
                    }
                    className="flex h-7 w-7 items-center justify-center rounded-md text-[var(--sidebar-icon)] transition-colors hover:bg-[var(--bg-hover)] disabled:pointer-events-none disabled:opacity-35 cursor-pointer"
                  >
                    <Redo2 className="h-4 w-4" strokeWidth={1.75} />
                  </button>
                </>
              ) : contentKind === 'mindmap' && !mindmapToolbarState.readOnly ? (
                <>
                  <button
                    type="button"
                    title="撤销 (Ctrl+Z)"
                    aria-label="撤销"
                    disabled={!mindmapToolbarState.canUndo}
                    onClick={() =>
                      setMindmapActionRequest((prev) => ({
                        type: 'undo',
                        token: (prev?.token ?? 0) + 1,
                      }))
                    }
                    className="flex h-7 w-7 items-center justify-center rounded-md text-[var(--sidebar-icon)] transition-colors hover:bg-[var(--bg-hover)] disabled:pointer-events-none disabled:opacity-35 cursor-pointer"
                  >
                    <Undo2 className="h-4 w-4" strokeWidth={1.75} />
                  </button>
                  <button
                    type="button"
                    title="重做 (Ctrl+Y)"
                    aria-label="重做"
                    disabled={!mindmapToolbarState.canRedo}
                    onClick={() =>
                      setMindmapActionRequest((prev) => ({
                        type: 'redo',
                        token: (prev?.token ?? 0) + 1,
                      }))
                    }
                    className="flex h-7 w-7 items-center justify-center rounded-md text-[var(--sidebar-icon)] transition-colors hover:bg-[var(--bg-hover)] disabled:pointer-events-none disabled:opacity-35 cursor-pointer"
                  >
                    <Redo2 className="h-4 w-4" strokeWidth={1.75} />
                  </button>
                </>
              ) : isTextDocument && !isPageLocked && !isReadOnlyMirror ? (
                <>
                  <button
                    type="button"
                    title="撤销 (Ctrl+Z)"
                    aria-label="撤销"
                    disabled={!textHistoryState.canUndo}
                    onClick={() =>
                      setTextHistoryRequest((prev) => ({
                        type: 'undo',
                        token: (prev?.token ?? 0) + 1,
                      }))
                    }
                    className="flex h-7 w-7 items-center justify-center rounded-md text-[var(--sidebar-icon)] transition-colors hover:bg-[var(--bg-hover)] disabled:pointer-events-none disabled:opacity-35 cursor-pointer"
                  >
                    <Undo2 className="h-4 w-4" strokeWidth={1.75} />
                  </button>
                  <button
                    type="button"
                    title="重做 (Ctrl+Y)"
                    aria-label="重做"
                    disabled={!textHistoryState.canRedo}
                    onClick={() =>
                      setTextHistoryRequest((prev) => ({
                        type: 'redo',
                        token: (prev?.token ?? 0) + 1,
                      }))
                    }
                    className="flex h-7 w-7 items-center justify-center rounded-md text-[var(--sidebar-icon)] transition-colors hover:bg-[var(--bg-hover)] disabled:pointer-events-none disabled:opacity-35 cursor-pointer"
                  >
                    <Redo2 className="h-4 w-4" strokeWidth={1.75} />
                  </button>
                </>
              ) : null;

            const contentGroup =
              contentKind === 'database' ? (
                <button
                  type="button"
                  title="表内搜索"
                  aria-label="表内搜索"
                  onClick={() =>
                    setDatabaseActionRequest((prev) => ({
                      type: 'search',
                      token: (prev?.token ?? 0) + 1,
                    }))
                  }
                  className={`flex h-7 w-7 items-center justify-center rounded-md text-[var(--sidebar-icon)] transition-colors cursor-pointer ${
                    databaseToolbarState.searchExpanded
                      ? 'bg-[var(--bg-hover)] text-[var(--fg-primary)]'
                      : 'hover:bg-[var(--bg-hover)]'
                  }`}
                >
                  <Search className="h-4 w-4" strokeWidth={1.75} />
                </button>
              ) : contentKind === 'board' ? null : contentKind === 'mindmap' ? (
                <>
                  <button
                    type="button"
                    title="导图搜索 (Ctrl+F)"
                    aria-label="导图搜索"
                    onClick={() =>
                      setMindmapActionRequest((prev) => ({
                        type: 'search',
                        token: (prev?.token ?? 0) + 1,
                      }))
                    }
                    className={`flex h-7 w-7 items-center justify-center rounded-md text-[var(--sidebar-icon)] transition-colors cursor-pointer ${
                      mindmapToolbarState.searchExpanded
                        ? 'bg-[var(--bg-hover)] text-[var(--fg-primary)]'
                        : 'hover:bg-[var(--bg-hover)]'
                    }`}
                  >
                    <Search className="h-4 w-4" strokeWidth={1.75} />
                  </button>

                  <div className="relative">
                    <button
                      type="button"
                      title="展开/折叠主题"
                      aria-label="展开/折叠主题"
                      onClick={() => setMindmapExpandMenuOpen((v) => !v)}
                      className={`flex h-7 w-7 items-center justify-center rounded-md text-[var(--sidebar-icon)] transition-colors cursor-pointer ${
                        mindmapExpandMenuOpen
                          ? 'bg-[var(--bg-hover)] text-[var(--fg-primary)]'
                          : 'hover:bg-[var(--bg-hover)]'
                      }`}
                    >
                      <svg
                        width="16"
                        height="16"
                        viewBox="0 0 18 18"
                        fill="none"
                        stroke="currentColor"
                        strokeWidth="1.65"
                        strokeLinecap="round"
                        strokeLinejoin="round"
                      >
                        <line x1="2.5" y1="5" x2="8.5" y2="5" />
                        <line x1="2.5" y1="9" x2="8.5" y2="9" />
                        <line x1="2.5" y1="13" x2="8.5" y2="13" />
                        <path d="M11.5 6.8L13.5 4.8L15.5 6.8" />
                        <path d="M11.5 11.2L13.5 13.2L15.5 11.2" />
                      </svg>
                    </button>
                    {mindmapExpandMenuOpen && (
                      <>
                        <div
                          className="fixed inset-0 z-30"
                          onClick={() => setMindmapExpandMenuOpen(false)}
                        />
                        <div className="absolute top-full right-0 z-40 mt-1.5 w-52 space-y-0.5 rounded-xl border border-[var(--border-default)] bg-[var(--bg-elevated)] p-1.5 text-[13px] shadow-[var(--shadow-md)]">
                          {(
                            [
                              {
                                label: '全部主题',
                                shortcut: 'Alt+Shift+.',
                                type: 'expand-level-all' as const,
                              },
                              {
                                label: '1 级主题',
                                shortcut: 'Ctrl+Alt+1',
                                type: 'expand-level-1' as const,
                              },
                              {
                                label: '2 级主题',
                                shortcut: 'Ctrl+Alt+2',
                                type: 'expand-level-2' as const,
                              },
                              {
                                label: '3 级主题',
                                shortcut: 'Ctrl+Alt+3',
                                type: 'expand-level-3' as const,
                              },
                            ]
                          ).map((opt) => (
                            <button
                              key={opt.type}
                              type="button"
                              onClick={() => {
                                setMindmapActionRequest((prev) => ({
                                  type: opt.type,
                                  token: (prev?.token ?? 0) + 1,
                                }));
                                setMindmapExpandMenuOpen(false);
                              }}
                              className="flex w-full items-center justify-between rounded-lg px-2.5 py-1.5 text-left text-[var(--fg-primary)] transition-colors hover:bg-[var(--bg-hover)] cursor-pointer"
                            >
                              <span>{opt.label}</span>
                              <span className="text-[11px] text-[var(--fg-muted)]">
                                {opt.shortcut}
                              </span>
                            </button>
                          ))}
                        </div>
                      </>
                    )}
                  </div>

                  {mindmapToolbarState.viewMode === 'map' && (
                    <button
                      type="button"
                      title="全局主题设置"
                      aria-label="全局主题设置"
                      onClick={() =>
                        setMindmapActionRequest((prev) => ({
                          type: 'toggle-theme',
                          token: (prev?.token ?? 0) + 1,
                        }))
                      }
                      className={`flex h-7 w-7 items-center justify-center rounded-md text-[var(--sidebar-icon)] transition-colors cursor-pointer ${
                        mindmapToolbarState.themePanelOpen
                          ? 'bg-[var(--bg-hover)] text-[var(--fg-primary)]'
                          : 'hover:bg-[var(--bg-hover)]'
                      }`}
                    >
                      <Palette className="h-4 w-4" strokeWidth={1.75} />
                    </button>
                  )}
                </>
              ) : isTextDocument ? (
                <>
                  {contentKind === 'markdown' && (
                    <button
                      type="button"
                      title={
                        markdownMode === 'live'
                          ? '切换到源码模式 (Ctrl+Shift+M)'
                          : '切换到预览模式 (Ctrl+Shift+M)'
                      }
                      aria-label={markdownMode === 'live' ? '切换到源码模式' : '切换到预览模式'}
                      onClick={() =>
                        setMarkdownMode((prev) => (prev === 'live' ? 'source' : 'live'))
                      }
                      className={`flex h-7 items-center gap-1 rounded-md px-2 text-[12px] font-medium transition-colors cursor-pointer ${
                        markdownMode === 'source'
                          ? 'bg-[var(--accent-soft)] text-[var(--accent)]'
                          : 'text-[var(--fg-secondary)] hover:bg-[var(--bg-hover)] hover:text-[var(--fg-primary)]'
                      }`}
                    >
                      <FileCode2 className="h-3.5 w-3.5" strokeWidth={1.75} />
                      <span>{markdownMode === 'source' ? '源码' : '预览'}</span>
                    </button>
                  )}
                  <button
                    type="button"
                    title="查找 (Ctrl+F)"
                    aria-label="查找"
                    onClick={() =>
                      setFindReplaceRequest({
                        mode: 'find',
                        token: Date.now(),
                      })
                    }
                    className="flex h-7 w-7 items-center justify-center rounded-md text-[var(--sidebar-icon)] transition-colors hover:bg-[var(--bg-hover)] cursor-pointer"
                  >
                    <Search className="h-4 w-4" strokeWidth={1.75} />
                  </button>
                </>
              ) : null;

            return (
              <div className="flex shrink-0 items-center gap-1">
                {historyGroup}
                {historyGroup && contentGroup && (
                  <span className="mx-1 h-4 w-px bg-[var(--border-subtle)]" aria-hidden="true" />
                )}
                {contentGroup}
                {(historyGroup || contentGroup) && (
                  <span className="mx-1 h-4 w-px bg-[var(--border-subtle)]" aria-hidden="true" />
                )}
                {pageMenuElement}
              </div>
            );
          })()}
        </div>
      </header>

      {/* 外部修改冲突提示卡片（无外层底带与分割线，悬浮在正文上方） */}
      {externalModified && (
        <div
          className={`pointer-events-none relative z-20 flex justify-center px-4 pb-1 ${
            isTextDocument ? 'pt-12' : 'pt-2'
          }`}
        >
          <div className="pointer-events-auto flex w-full max-w-[760px] flex-wrap items-center justify-between gap-2.5 rounded-xl border border-[var(--border-default)] bg-[var(--bg-elevated)] px-3.5 py-2 text-xs shadow-[var(--shadow-md)]">
            <div className="flex min-w-0 items-center gap-2 text-[var(--fg-primary)]">
              <span className="flex h-5 w-5 shrink-0 items-center justify-center rounded-full bg-amber-500/15 text-[var(--warning)]">
                <AlertTriangle className="h-3 w-3" />
              </span>
              <span className="truncate">文件已在外部更新，当前有未保存的修改</span>
            </div>
            <div className="flex shrink-0 items-center gap-1.5">
              <Button size="xs" variant="primary" onClick={() => setDiffDialogOpen(true)}>
                <GitCompare className="h-3 w-3" />
                查看差异
              </Button>
              <Button
                size="xs"
                variant="secondary"
                onClick={() => dismissExternalNotice(relativePath)}
              >
                保留当前
              </Button>
            </div>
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
                top: `${Math.max(outlineAnchorTop, 72)}px`,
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
                paddingTop: `${Math.max(54, Math.max(outlineAnchorTop, 72) - 18)}px`,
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
                  onOpenAsset={
                    isTauriRuntime() && rootPath
                      ? (subPath) => {
                          void openAssetWithDefaultApp(rootPath, `.assets/${subPath}`).catch((err) =>
                            toast.error(`使用系统程序打开失败：${String(err)}`)
                          );
                        }
                      : undefined
                  }
                  onOpenAssetPicker={onOpenAssetPicker}
                  onOutlineAnchorChange={setOutlineAnchorTop}
                  createdAtMs={currentNode?.createdAtMs}
                  updatedAtMs={currentNode?.updatedAtMs}
                  locked={isPageLocked || Boolean(isReadOnlyMirror)}
                  pageWidthOverride={pageWidthOverride}
                  titleStyleOverride={titleStyleOverride}
                  findReplaceRequest={findReplaceRequest}
                  formatActionRequest={formatActionRequest}
                  onFormatActionResult={handleFormatActionResult}
                  insertMediaRequest={insertMediaRequest}
                  historyActionRequest={textHistoryRequest}
                  onHistoryStateChange={setTextHistoryState}
                  editorMode={markdownMode}
                  onEditorModeChange={setMarkdownMode}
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
                  checkAssetExists={checkAssetExists}
                  onRevealAsset={
                    isTauriRuntime() && rootPath
                      ? (subPath) => {
                          void revealNodeInExplorer(rootPath, `.assets/${subPath}`).catch((err) =>
                            toast.error(`打开文件位置失败：${String(err)}`)
                          );
                        }
                      : undefined
                  }
                  onOpenAsset={
                    isTauriRuntime() && rootPath
                      ? (subPath) => {
                          void openAssetWithDefaultApp(rootPath, `.assets/${subPath}`).catch((err) =>
                            toast.error(`使用系统程序打开失败：${String(err)}`)
                          );
                        }
                      : undefined
                  }
                  onDeleteAsset={(subPath) => {
                    void deleteAssets([subPath]).catch((err) =>
                      toast.error(`清理附件文件失败：${String(err)}`)
                    );
                  }}
                  onOpenAssetPicker={onOpenAssetPicker}
                  historyActionRequest={textHistoryRequest}
                  onHistoryStateChange={setTextHistoryState}
                  renderEmbeddedDocument={({
                    targetPath: embedPath,
                    contentKind: embedKind,
                    viewMode: embedViewMode,
                  }) =>
                    embedViewMode === 'card' ? (
                      <EmbeddedDocumentSnippet
                        rootPath={rootPath}
                        targetPath={embedPath}
                        contentKind={embedKind}
                      />
                    ) : (
                      <EmbeddedDocumentFrame
                        rootPath={rootPath}
                        targetPath={embedPath}
                        contentKind={embedKind}
                        colorScheme={resolvedTheme.effectiveColorScheme}
                        appColorScheme={resolvedAppColorScheme}
                        preferredLinkFormat={config?.preferredLinkFormat ?? 'relative-markdown'}
                        linkSuggestions={linkSuggestions}
                        ancestorPaths={[relativePath]}
                        onOpenLink={handleOpenLink}
                        onUploadAsset={uploadAsset}
                        resolveAssetUrl={resolveAssetUrl}
                        onOpenAssetPicker={onOpenAssetPicker}
                      />
                    )
                  }
                  onRequestConvertToMarkdown={(json) => void handleRequestConvertDocToMd(json)}
                  onDuplicateDocument={() => {
                    const lastSlash = relativePath.lastIndexOf('/');
                    const parentFolder = lastSlash >= 0 ? relativePath.slice(0, lastSlash) : '';
                    const siblingTitles = new Set(
                      linkSuggestions
                        .filter((s) => {
                          const idx = s.relativePath.lastIndexOf('/');
                          const folder = idx >= 0 ? s.relativePath.slice(0, idx) : '';
                          return folder === parentFolder && s.contentKind === 'document';
                        })
                        .map((s) => s.title.toLowerCase())
                    );
                    let copyName = `${title} 副本`;
                    if (siblingTitles.has(copyName.toLowerCase())) {
                      let seq = 2;
                      while (siblingTitles.has(`${title} 副本 ${seq}`.toLowerCase())) {
                        seq += 1;
                      }
                      copyName = `${title} 副本 ${seq}`;
                    }
                    void createDocument(parentFolder, 'document', copyName, content)
                      .then(() => toast.success(`已创建副本：${copyName}`))
                      .catch((err) => toast.error(`创建副本失败：${String(err)}`));
                  }}
                  onOutlineAnchorChange={setOutlineAnchorTop}
                  createdAtMs={currentNode?.createdAtMs}
                  updatedAtMs={currentNode?.updatedAtMs}
                  locked={isPageLocked || Boolean(isReadOnlyMirror)}
                  pageWidthOverride={pageWidthOverride}
                  titleStyleOverride={titleStyleOverride}
                  findReplaceRequest={findReplaceRequest}
                  formatActionRequest={formatActionRequest}
                  onFormatActionResult={handleFormatActionResult}
                  insertMediaRequest={insertMediaRequest}
                />
              </Suspense>
            )}
          </div>
        </div>
      ) : contentKind === 'board' ? (
        <div className="flex min-h-0 flex-1 flex-col overflow-hidden">
          <Suspense fallback={<div className="flex-1" />}>
            <LazyBoardEditor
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
              toolbarPosition={boardToolbarPosition}
              locked={isPageLocked}
              hideTopRightToolbar
              toolbarActionRequest={boardActionRequest}
              onToolbarStateChange={setBoardToolbarState}
              onSaveExport={isTauriRuntime() ? saveBoardExportWithCard : undefined}
              onCreateDocument={async ({ title, content: noteContent }) => {
                const created = await createDocument(
                  getParentFolderFromRelativePath(relativePath),
                  'markdown',
                  title,
                  noteContent
                );
                return created
                  ? {
                      relativePath: created.relativePath,
                      title: created.name,
                      contentKind: created.contentKind,
                    }
                  : null;
              }}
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
              locked={isPageLocked}
              hideTopRightToolbar
              toolbarActionRequest={mindmapActionRequest}
              onToolbarStateChange={setMindmapToolbarState}
              onChange={(nextJson) => updateDocumentDraft(relativePath, nextJson)}
              onOpenLink={handleOpenLink}
              onSaveExport={isTauriRuntime() ? saveMindmapExportWithCard : undefined}
              getWindowFullscreen={getWindowFullscreen}
              setWindowFullscreen={setWindowFullscreen}
            />
          </Suspense>
        </div>
      ) : (
        <div className="flex min-h-0 flex-1 flex-col overflow-hidden">
          <Suspense fallback={<div className="flex-1" />}>
            <LazyDatabaseEditor
              relativePath={relativePath}
              showDatabaseHeader={showDatabaseHeader}
              hideMoreMenu
              hideSearchAndHistoryControls
              actionRequest={databaseActionRequest}
              onToolbarStateChange={setDatabaseToolbarState}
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
              colorScheme={resolvedAppColorScheme}
              linkSuggestions={linkSuggestions}
              onChange={(nextJson) => updateDocumentDraft(relativePath, nextJson)}
              onOpenLink={handleOpenLink}
              resolveAssetUrl={resolveAssetUrl}
              onRevealAsset={
                isTauriRuntime() && rootPath
                  ? (subPath) => {
                      void revealNodeInExplorer(rootPath, `.assets/${subPath}`).catch((err) =>
                        toast.error(`打开附件位置失败：${String(err)}`)
                      );
                    }
                  : undefined
              }
              onExportCsv={
                isTauriRuntime()
                  ? async (defaultFileName, csvText) => {
                      const runExport = async (): Promise<boolean> => {
                        const exportToast = createExportToast(defaultFileName);
                        try {
                          const savedPath = await exportCsvWithDialog(
                            defaultFileName,
                            csvText,
                            () => exportToast.start()
                          );
                          if (!savedPath) {
                            exportToast.cancel();
                            return false;
                          }
                          exportToast.success({ savedPath });
                          return true;
                        } catch (err) {
                          exportToast.error(err, () => {
                            void runExport();
                          });
                          return false;
                        }
                      };
                      return runExport();
                    }
                  : undefined
              }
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

      {/* 文档信息抽屉（概览 / 文档统计 / 存储位置） */}
      <DocumentInfoDrawer
        open={docInfoOpen}
        onClose={() => setDocInfoOpen(false)}
        title={title}
        relativePath={relativePath}
        rootPath={rootPath}
        contentKind={contentKind}
        content={content}
        locked={isPageLocked || Boolean(isReadOnlyMirror)}
        createdAtMs={currentNode?.createdAtMs}
        updatedAtMs={currentNode?.updatedAtMs}
        wordCount={docStats?.wordCount}
        charCount={docStats?.charCount}
        readingMinutes={docStats?.readingMinutes}
        canRevealInExplorer={Boolean(isTauriRuntime() && rootPath)}
        onRevealInExplorer={handleRevealInExplorer}
      />

      {/* 版本历史抽屉（行级改动对比 / 恢复版本 / 留存副本） */}
      <VersionHistoryDrawer
        open={versionHistoryOpen}
        onClose={() => setVersionHistoryOpen(false)}
        rootPath={rootPath}
        relativePath={relativePath}
        title={title}
        contentKind={contentKind}
        currentContent={content}
        locked={isPageLocked || Boolean(isReadOnlyMirror)}
        onRestoreVersion={async (restoredContent) => {
          await replaceDocumentContent(relativePath, restoredContent);
        }}
        onSaveCopy={async (copyContent, versionLabel) => {
          if (!rootPath) return;
          const parentFolder = getParentFolder(relativePath);
          const copyTitle = `${title || '未命名文档'}（历史副本-${versionLabel}）`;
          const created = await createDocument(parentFolder, contentKind, copyTitle);
          await getPlatformAdapter().writeDocumentText(
            rootPath,
            created.relativePath,
            copyContent
          );
          await openDocument(created.relativePath);
          toast.success(`已留存副本「${copyTitle}」`);
          setVersionHistoryOpen(false);
        }}
      />

      {/* 应用内真 PDF 打印预览与系统打印弹窗（Portal 到 body） */}
      {printPreviewSource &&
        typeof document !== 'undefined' &&
        createPortal(
          <PrintPreviewDialog
            open
            source={printPreviewSource}
            onClose={() => setPrintPreviewSource(null)}
          />,
          document.body
        )}

      {/* 导出 Markdown 设置弹窗（Portal 到 body，避免被父级层叠上下文限制导致标签栏透出） */}
      {markdownExportDialogOpen &&
        typeof document !== 'undefined' &&
        createPortal(
          <div
            className="fixed inset-0 z-[130] flex items-center justify-center bg-black/35 p-4 font-[family-name:var(--font-ui)]"
            onMouseDown={(e) => {
              if (e.target === e.currentTarget) setMarkdownExportDialogOpen(false);
            }}
          >
          <div className="w-full max-w-[520px] rounded-2xl border border-[var(--border-default)] bg-[var(--bg-elevated)] px-6 py-5 text-[var(--fg-primary)] shadow-2xl">
            <div className="mb-5 flex items-center justify-between">
              <h3 className="text-[15px] font-semibold text-[var(--fg-primary)]">
                导出 Markdown 设置
              </h3>
              <button
                type="button"
                aria-label="关闭"
                onClick={() => setMarkdownExportDialogOpen(false)}
                className="flex h-7 w-7 items-center justify-center rounded-lg text-[var(--fg-muted)] transition-colors hover:bg-[var(--bg-hover)] hover:text-[var(--fg-primary)] cursor-pointer"
              >
                <X className="h-4 w-4" />
              </button>
            </div>

            <div className="flex flex-wrap items-center gap-x-6 gap-y-3 py-1">
              <span className="shrink-0 text-[13.5px] text-[var(--fg-muted)]">内容范围</span>
              <div className="flex flex-wrap items-center gap-6">
                {(
                  [
                    { id: 'text-only', label: '仅文本（不含图片和附件）' },
                    { id: 'all', label: '所有内容' },
                  ] as const
                ).map((option) => {
                  const active = markdownExportScope === option.id;
                  return (
                    <button
                      key={option.id}
                      type="button"
                      role="radio"
                      aria-checked={active}
                      onClick={() => setMarkdownExportScope(option.id)}
                      className="flex items-center gap-2 text-[13.5px] text-[var(--fg-primary)] cursor-pointer"
                    >
                      <span
                        className={`flex h-4 w-4 shrink-0 items-center justify-center rounded-full transition-colors ${
                          active
                            ? 'border-[5px] border-[var(--accent)] bg-[var(--bg-elevated)]'
                            : 'border border-[var(--border-strong)] bg-transparent'
                        }`}
                      />
                      <span>{option.label}</span>
                    </button>
                  );
                })}
              </div>
            </div>

            <div className="mt-7 flex items-center justify-end gap-2.5">
              <button
                type="button"
                onClick={() => setMarkdownExportDialogOpen(false)}
                className="h-8 rounded-lg border border-[var(--border-default)] bg-[var(--bg-surface)] px-4 text-[13px] font-medium text-[var(--fg-primary)] transition-colors hover:bg-[var(--bg-hover)] cursor-pointer"
              >
                取消
              </button>
              <button
                type="button"
                disabled={exporting}
                onClick={() => {
                  setMarkdownExportDialogOpen(false);
                  void handleExportMarkdown(markdownExportScope);
                }}
                className="h-8 rounded-lg bg-[var(--accent)] px-4 text-[13px] font-medium text-[var(--accent-fg)] transition-opacity hover:opacity-90 disabled:opacity-50 cursor-pointer"
              >
                导出
              </button>
            </div>
          </div>
        </div>,
          document.body
        )}
    </div>
  );
}
