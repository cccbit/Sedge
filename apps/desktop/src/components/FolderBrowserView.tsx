import React, { useEffect, useMemo, useRef, useState } from 'react';
import {
  ChevronRight,
  FolderOpen,
  FolderPlus,
  LayoutGrid,
  List,
  PanelsTopLeft,
  Plus,
  Search,
} from 'lucide-react';
import { formatAutoUntitledDisplayName } from '@sedge/core';
import {
  CONTENT_KIND_META,
  type ContentKind,
  type WorkspaceNode,
} from '@sedge/shared-types';
import {
  Button,
  ContentKindIcon,
  DropdownMenu,
  DropdownMenuContent,
  DropdownMenuItem,
  DropdownMenuTrigger,
  FolderNodeIcon,
} from '@sedge/ui';
import { getPlatformAdapter } from '../platform';

export type FolderViewMode = 'grid' | 'masonry' | 'list';

const VIEW_MODE_STORAGE_KEY = 'sedge_folder_view_mode_v1';
const ALL_KINDS: ContentKind[] = ['document', 'markdown', 'database', 'canvas', 'mindmap'];
const CARD_MIN_WIDTH = 196;
const CARD_GAP = 20;
const MASONRY_HEIGHTS = [196, 308, 240, 340, 212, 280] as const;

function getMasonryCardHeight(idx: number): number {
  return MASONRY_HEIGHTS[idx % MASONRY_HEIGHTS.length]!;
}

type DocumentPreviewData =
  | { readonly kind: 'text'; readonly text: string }
  | { readonly kind: 'table'; readonly columns: string[]; readonly rows: string[][] }
  | { readonly kind: 'mindmap'; readonly lines: Array<{ depth: number; text: string }> }
  | { readonly kind: 'canvas'; readonly texts: string[] };

const previewCache = new Map<string, DocumentPreviewData>();

function loadSavedViewMode(): FolderViewMode {
  if (typeof window === 'undefined') return 'grid';
  try {
    const raw = window.localStorage.getItem(VIEW_MODE_STORAGE_KEY);
    if (raw === 'grid' || raw === 'masonry' || raw === 'list') return raw;
  } catch {
    // ignore
  }
  return 'grid';
}

function formatRelativeTime(ms: number): string {
  if (!ms) return '—';
  const diff = Date.now() - ms;
  if (diff < 60_000) return '刚刚';
  if (diff < 3_600_000) return `${Math.floor(diff / 60_000)} 分钟前`;
  if (diff < 86_400_000) return `${Math.floor(diff / 3_600_000)} 小时前`;
  if (diff < 7 * 86_400_000) return `${Math.floor(diff / 86_400_000)} 天前`;
  const d = new Date(ms);
  const y = d.getFullYear();
  const m = String(d.getMonth() + 1).padStart(2, '0');
  const day = String(d.getDate()).padStart(2, '0');
  return `${y}-${m}-${day}`;
}

function formatFileSize(bytes: number): string {
  if (!bytes || bytes <= 0) return '—';
  if (bytes < 1024) return `${bytes} B`;
  if (bytes < 1024 * 1024) return `${(bytes / 1024).toFixed(1)} KB`;
  return `${(bytes / (1024 * 1024)).toFixed(1)} MB`;
}

function extractTiptapText(node: unknown, out: string[]): void {
  if (!node || typeof node !== 'object' || out.length >= 60) return;
  const n = node as { type?: unknown; text?: unknown; content?: unknown; attrs?: Record<string, unknown> };
  if (typeof n.text === 'string' && n.text.trim()) {
    out.push(n.text.trim());
  } else if (n.type === 'docRef' && typeof n.attrs?.label === 'string' && n.attrs.label.trim()) {
    out.push(n.attrs.label.trim());
  } else if (n.type === 'tableRow' && Array.isArray(n.content)) {
    const cells: string[] = [];
    for (const cell of n.content) {
      const cellParts: string[] = [];
      extractTiptapText(cell, cellParts);
      if (cellParts.length > 0) cells.push(cellParts.join(' '));
    }
    if (cells.length > 0) out.push(cells.join(' | '));
    return;
  }
  if (Array.isArray(n.content)) {
    for (const child of n.content) {
      extractTiptapText(child, out);
      if (out.length >= 60) break;
    }
  }
}

function formatDatabaseCellValue(
  val: unknown,
  optionLabelMap?: Map<string, string>
): string {
  if (val === null || val === undefined || val === '') return '';
  if (typeof val === 'boolean') return val ? '✓' : '';
  if (typeof val === 'number') return String(val);
  if (typeof val === 'string') {
    return optionLabelMap?.get(val) ?? val;
  }
  if (Array.isArray(val)) {
    return val
      .map((item) => {
        if (typeof item === 'string') return optionLabelMap?.get(item) ?? item;
        if (item && typeof item === 'object') {
          const obj = item as { label?: unknown; name?: unknown; title?: unknown };
          if (typeof obj.label === 'string') return obj.label;
          if (typeof obj.name === 'string') return obj.name;
          if (typeof obj.title === 'string') return obj.title;
        }
        return String(item ?? '');
      })
      .filter(Boolean)
      .join('、');
  }
  if (typeof val === 'object') {
    const obj = val as { label?: unknown; name?: unknown; title?: unknown; text?: unknown };
    if (typeof obj.label === 'string') return obj.label;
    if (typeof obj.name === 'string') return obj.name;
    if (typeof obj.title === 'string') return obj.title;
    if (typeof obj.text === 'string') return obj.text;
  }
  return '';
}

function extractDocumentPreview(
  kind: ContentKind | undefined,
  raw: string,
  docTitle?: string
): DocumentPreviewData {
  if (!raw.trim()) return { kind: 'text', text: '' };
  const normTitle = docTitle?.trim().toLowerCase() ?? '';
  const stripDuplicateHeading = (text: string): string => {
    const lines = text
      .split(/\r?\n/)
      .map((l) => l.trim())
      .filter(Boolean);
    if (lines.length > 1 && normTitle && lines[0]!.toLowerCase() === normTitle) {
      return lines.slice(1).join('\n');
    }
    return lines.join('\n');
  };

  if (kind === 'markdown') {
    const cleaned = raw
      .replace(/^---[\s\S]*?---\s*/m, '')
      .replace(/```[\s\S]*?```/g, '[代码]')
      .replace(/!\[[^\]]*\]\([^)]*\)/g, '')
      .replace(/\[([^\]]+)\]\([^)]*\)/g, '$1')
      .replace(/^#+\s+/gm, '')
      .replace(/[*_~`>]/g, '')
      .trim();
    return { kind: 'text', text: stripDuplicateHeading(cleaned).slice(0, 650) };
  }

  if (kind === 'document') {
    try {
      const parsed = JSON.parse(raw) as { doc?: unknown };
      const parts: string[] = [];
      extractTiptapText(parsed.doc ?? parsed, parts);
      return { kind: 'text', text: stripDuplicateHeading(parts.join('\n')).slice(0, 650) };
    } catch {
      return { kind: 'text', text: '' };
    }
  }

  if (kind === 'database') {
    try {
      const parsed = JSON.parse(raw) as {
        schema?: {
          columns?: Array<{
            id?: string;
            name?: string;
            options?: Array<{ id?: string; label?: string; name?: string }>;
          }>;
          fields?: Array<{
            id?: string;
            name?: string;
            options?: Array<{ id?: string; label?: string; name?: string }>;
          }>;
        };
        records?: Array<{ values?: Record<string, unknown> }>;
      };
      const rawCols = parsed.schema?.columns ?? parsed.schema?.fields ?? [];
      const visibleCols = rawCols.slice(0, 3);
      const colNames = visibleCols.map((c) => c.name?.trim() || '未命名');
      const optionMaps = visibleCols.map((c) => {
        const map = new Map<string, string>();
        for (const opt of c.options ?? []) {
          if (opt.id) {
            map.set(opt.id, opt.label ?? opt.name ?? opt.id);
          }
        }
        return map;
      });
      const rows: string[][] = [];
      for (const rec of (parsed.records ?? []).slice(0, 8)) {
        const values = rec.values ?? {};
        const rowCells = visibleCols.map((c, idx) =>
          c.id ? formatDatabaseCellValue(values[c.id], optionMaps[idx]) : ''
        );
        if (rowCells.some(Boolean)) {
          rows.push(rowCells);
        }
      }
      return { kind: 'table', columns: colNames, rows };
    } catch {
      return { kind: 'text', text: '' };
    }
  }

  if (kind === 'mindmap') {
    try {
      const parsed = JSON.parse(raw) as {
        rootId?: string;
        nodes?: Record<string, { id?: string; text?: string; childrenIds?: string[] }>;
        root?: { text?: string; children?: Array<{ text?: string }> };
      };
      const lines: Array<{ depth: number; text: string }> = [];
      if (parsed.nodes && typeof parsed.nodes === 'object') {
        const rootId = parsed.rootId ?? 'node_root';
        const visited = new Set<string>();
        const walk = (id: string, depth: number) => {
          if (visited.has(id) || lines.length >= 14) return;
          visited.add(id);
          const node = parsed.nodes?.[id];
          if (!node) return;
          const text = (node.text ?? '').trim();
          // 根节点若与文档名重复则跳过，只保留正文分支
          const skipRoot = depth === 0 && normTitle && text.toLowerCase() === normTitle;
          if (text && !skipRoot) {
            lines.push({ depth: skipRoot ? 0 : Math.max(0, depth - (normTitle ? 1 : 0)), text });
          }
          for (const cid of node.childrenIds ?? []) {
            walk(cid, depth + 1);
            if (lines.length >= 14) break;
          }
        };
        walk(rootId, 0);
      } else if (parsed.root) {
        for (const c of parsed.root.children ?? []) {
          if (c.text?.trim()) lines.push({ depth: 0, text: c.text.trim() });
          if (lines.length >= 12) break;
        }
      }
      return { kind: 'mindmap', lines };
    } catch {
      return { kind: 'text', text: '' };
    }
  }

  if (kind === 'canvas') {
    try {
      const parsed = JSON.parse(raw) as {
        elements?:
          | Record<string, Record<string, unknown>>
          | Array<Record<string, unknown>>;
      };
      const list = Array.isArray(parsed.elements)
        ? parsed.elements
        : parsed.elements && typeof parsed.elements === 'object'
          ? Object.values(parsed.elements)
          : [];
      const texts: string[] = [];
      for (const el of list) {
        if (!el || typeof el !== 'object') continue;
        const candidate =
          (typeof el.text === 'string' && el.text.trim()) ||
          (typeof el.title === 'string' && el.title.trim()) ||
          (typeof el.label === 'string' && el.label.trim()) ||
          (typeof el.caption === 'string' && el.caption.trim()) ||
          (typeof el.docTitle === 'string' && el.docTitle.trim()) ||
          '';
        if (candidate) {
          texts.push(candidate.replace(/\r?\n+/g, ' ').slice(0, 80));
        }
        if (texts.length >= 12) break;
      }
      return { kind: 'canvas', texts };
    } catch {
      return { kind: 'text', text: '' };
    }
  }

  return { kind: 'text', text: '' };
}

function findFolderNode(
  nodes: readonly WorkspaceNode[],
  targetPath: string
): WorkspaceNode | null {
  for (const n of nodes) {
    if (n.nodeType === 'folder' && n.relativePath === targetPath) return n;
    if (n.children?.length) {
      const found = findFolderNode(n.children, targetPath);
      if (found) return found;
    }
  }
  return null;
}

export interface FolderBrowserViewProps {
  readonly rootPath: string;
  readonly workspaceName: string;
  readonly folderPath: string;
  readonly tree: readonly WorkspaceNode[];
  readonly documentIcons?: Record<string, string>;
  readonly onSelectFolder: (folderPath: string) => void;
  readonly onOpenDocument: (node: WorkspaceNode) => void;
  readonly onCreateDocument: (parentFolder: string, kind: ContentKind) => void;
  readonly onCreateFolder: (parentFolder: string) => void;
}

export const FolderBrowserView: React.FC<FolderBrowserViewProps> = ({
  rootPath,
  workspaceName,
  folderPath,
  tree,
  documentIcons,
  onSelectFolder,
  onOpenDocument,
  onCreateDocument,
  onCreateFolder,
}) => {
  const [viewMode, setViewMode] = useState<FolderViewMode>(() => loadSavedViewMode());
  const [filterQuery, setFilterQuery] = useState('');
  const [previews, setPreviews] = useState<Record<string, DocumentPreviewData>>({});
  const contentContainerRef = useRef<HTMLDivElement | null>(null);
  const [masonryCols, setMasonryCols] = useState(4);

  useEffect(() => {
    const el = contentContainerRef.current;
    if (!el) return;
    const updateCols = () => {
      // 扣除 px-6 (48px) 左右内边距后，按与网格视图完全一致的规则计算列数
      const innerWidth = Math.max(0, el.clientWidth - 48);
      const cols = Math.max(1, Math.floor((innerWidth + CARD_GAP) / (CARD_MIN_WIDTH + CARD_GAP)));
      setMasonryCols(cols);
    };
    updateCols();
    if (typeof ResizeObserver === 'undefined') return;
    const ro = new ResizeObserver(updateCols);
    ro.observe(el);
    return () => ro.disconnect();
  }, []);

  const handleSetViewMode = (mode: FolderViewMode) => {
    setViewMode(mode);
    try {
      window.localStorage.setItem(VIEW_MODE_STORAGE_KEY, mode);
    } catch {
      // ignore
    }
  };

  const folderNode = useMemo(() => {
    if (!folderPath) return null;
    return findFolderNode(tree, folderPath);
  }, [tree, folderPath]);

  const rawItems = useMemo(() => {
    if (!folderPath) return tree;
    return folderNode?.children ?? [];
  }, [folderPath, folderNode, tree]);

  const items = useMemo(() => {
    const q = filterQuery.trim().toLowerCase();
    const list = q
      ? rawItems.filter((item) => {
          const display = formatAutoUntitledDisplayName(item.name, item.relativePath).toLowerCase();
          return display.includes(q);
        })
      : [...rawItems];

    return list.sort((a, b) => {
      const aDir = a.nodeType === 'folder' ? 0 : 1;
      const bDir = b.nodeType === 'folder' ? 0 : 1;
      if (aDir !== bDir) return aDir - bDir;
      return a.name.localeCompare(b.name, 'zh-CN');
    });
  }, [rawItems, filterQuery]);

  const folderCount = useMemo(
    () => items.filter((i) => i.nodeType === 'folder').length,
    [items]
  );
  const docCount = items.length - folderCount;

  const breadcrumbs = useMemo(() => {
    if (!folderPath) return [];
    const parts = folderPath.split('/').filter(Boolean);
    return parts.map((label, idx) => ({
      label,
      path: parts.slice(0, idx + 1).join('/'),
    }));
  }, [folderPath]);

  // 网格 / 瀑布流视图下轻量预读当前目录文档的内容摘要（带缓存）
  useEffect(() => {
    if (viewMode === 'list' || !rootPath) return;
    let cancelled = false;
    const docs = items.filter((i) => i.nodeType === 'document').slice(0, 36);
    const adapter = getPlatformAdapter();

    const cachedBatch: Record<string, DocumentPreviewData> = {};
    const toFetch: WorkspaceNode[] = [];
    for (const doc of docs) {
      const cacheKey = `${rootPath}::${doc.relativePath}::${doc.updatedAtMs}`;
      const hit = previewCache.get(cacheKey);
      if (hit !== undefined) {
        cachedBatch[doc.relativePath] = hit;
      } else {
        toFetch.push(doc);
      }
    }
    if (Object.keys(cachedBatch).length > 0) {
      setPreviews((prev) => ({ ...prev, ...cachedBatch }));
    }
    if (toFetch.length === 0) return;

    void (async () => {
      for (const doc of toFetch) {
        if (cancelled) return;
        try {
          const raw = await adapter.readDocumentText(rootPath, doc.relativePath);
          const preview = extractDocumentPreview(doc.contentKind, raw, doc.name);
          const cacheKey = `${rootPath}::${doc.relativePath}::${doc.updatedAtMs}`;
          previewCache.set(cacheKey, preview);
          if (!cancelled) {
            setPreviews((prev) => ({ ...prev, [doc.relativePath]: preview }));
          }
        } catch {
          // 单篇读取失败时忽略
        }
      }
    })();

    return () => {
      cancelled = true;
    };
  }, [items, rootPath, viewMode]);

  const renderDocumentPreviewBody = (preview: DocumentPreviewData | undefined) => {
    if (!preview) {
      return <p className="text-[11.5px] text-[var(--fg-muted)]/70">暂无正文内容…</p>;
    }
    if (preview.kind === 'table') {
      if (preview.columns.length === 0 && preview.rows.length === 0) {
        return <p className="text-[11.5px] text-[var(--fg-muted)]/70">暂无表格内容…</p>;
      }
      return (
        <div className="overflow-hidden rounded-md border border-[var(--border-subtle)] text-[10.5px]">
          {preview.columns.length > 0 && (
            <div
              className="grid border-b border-[var(--border-subtle)] bg-[var(--bg-app)]/80 font-medium text-[var(--fg-secondary)]"
              style={{ gridTemplateColumns: `repeat(${preview.columns.length}, minmax(0, 1fr))` }}
            >
              {preview.columns.map((col, i) => (
                <div
                  key={i}
                  className="truncate border-r border-[var(--border-subtle)]/70 px-1.5 py-1 last:border-r-0"
                >
                  {col}
                </div>
              ))}
            </div>
          )}
          {preview.rows.length > 0 ? (
            <div className="divide-y divide-[var(--border-subtle)]/60">
              {preview.rows.map((row, rIdx) => (
                <div
                  key={rIdx}
                  className="grid text-[var(--fg-secondary)]"
                  style={{
                    gridTemplateColumns: `repeat(${Math.max(1, preview.columns.length)}, minmax(0, 1fr))`,
                  }}
                >
                  {row.map((cell, cIdx) => (
                    <div
                      key={cIdx}
                      className="truncate border-r border-[var(--border-subtle)]/50 px-1.5 py-1 last:border-r-0"
                    >
                      {cell || '—'}
                    </div>
                  ))}
                </div>
              ))}
            </div>
          ) : (
            <div className="px-2 py-2 text-[var(--fg-muted)]/70">暂无数据行</div>
          )}
        </div>
      );
    }
    if (preview.kind === 'mindmap') {
      if (preview.lines.length === 0) {
        return <p className="text-[11.5px] text-[var(--fg-muted)]/70">暂无导图节点…</p>;
      }
      return (
        <div className="space-y-1">
          {preview.lines.map((line, i) => (
            <div
              key={i}
              style={{ paddingLeft: `${Math.min(line.depth, 3) * 10}px` }}
              className="flex items-start gap-1.5 text-[11.5px] leading-[1.55] text-[var(--fg-secondary)]"
            >
              <span className="mt-[6px] h-1 w-1 shrink-0 rounded-full bg-[var(--fg-muted)]/70" />
              <span className="truncate">{line.text}</span>
            </div>
          ))}
        </div>
      );
    }
    if (preview.kind === 'canvas') {
      if (preview.texts.length === 0) {
        return <p className="text-[11.5px] text-[var(--fg-muted)]/70">暂无画板文本…</p>;
      }
      return (
        <div className="flex flex-wrap gap-1.5">
          {preview.texts.map((text, i) => (
            <span
              key={i}
              className="max-w-full truncate rounded-md border border-[var(--border-subtle)] bg-[var(--bg-app)]/70 px-2 py-0.5 text-[11px] leading-[1.5] text-[var(--fg-secondary)]"
            >
              {text}
            </span>
          ))}
        </div>
      );
    }
    return preview.text ? (
      <p className="whitespace-pre-line text-[11.5px] leading-[1.7] text-[var(--fg-secondary)]">
        {preview.text}
      </p>
    ) : (
      <p className="text-[11.5px] text-[var(--fg-muted)]/70">暂无正文内容…</p>
    );
  };

  const renderNodeIcon = (node: WorkspaceNode, sizeClass = 'h-4 w-4') => {
    if (node.nodeType === 'folder') {
      return <FolderNodeIcon expanded={false} className={`${sizeClass} text-[var(--sidebar-icon)]`} />;
    }
    if (documentIcons?.[node.relativePath]) {
      return (
        <span className="inline-flex h-4 w-4 shrink-0 items-center justify-center text-[15px] leading-none">
          {documentIcons[node.relativePath]}
        </span>
      );
    }
    if (node.contentKind) {
      return (
        <ContentKindIcon
          kind={node.contentKind}
          className={`${sizeClass} text-[var(--sidebar-icon)]`}
        />
      );
    }
    return null;
  };

  return (
    <div className="relative flex min-h-0 min-w-0 flex-1 flex-col overflow-hidden bg-[var(--bg-surface)]">
      {/* 页面顶部悬浮工具栏：无底部分隔线，底部边缘柔和模糊并淡出 */}
      <div
        className="sedge-page-toolbar"
        style={
          {
            '--page-toolbar-bg': 'var(--bg-surface)',
          } as React.CSSProperties
        }
      >
        <div aria-hidden="true" className="sedge-page-toolbar-backdrop" />
        <div className="pointer-events-auto relative z-10 flex flex-wrap items-center justify-between gap-3 px-6 pt-3 pb-2.5">
          <div className="min-w-0 flex-1">
            <div className="flex flex-wrap items-center gap-1 text-sm">
              <button
                type="button"
                onClick={() => onSelectFolder('')}
                className={`rounded px-1 py-0.5 transition-colors hover:bg-[var(--bg-hover)] cursor-pointer ${
                  breadcrumbs.length === 0
                    ? 'font-semibold text-[var(--fg-primary)]'
                    : 'text-[var(--fg-muted)] hover:text-[var(--fg-primary)]'
                }`}
              >
                {workspaceName}
              </button>
              {breadcrumbs.map((crumb, idx) => {
                const isLast = idx === breadcrumbs.length - 1;
                return (
                  <React.Fragment key={crumb.path}>
                    <ChevronRight className="h-3.5 w-3.5 shrink-0 text-[var(--fg-muted)]" />
                    <button
                      type="button"
                      onClick={() => onSelectFolder(crumb.path)}
                      className={`max-w-[200px] truncate rounded px-1 py-0.5 transition-colors hover:bg-[var(--bg-hover)] cursor-pointer ${
                        isLast
                          ? 'font-semibold text-[var(--fg-primary)]'
                          : 'text-[var(--fg-muted)] hover:text-[var(--fg-primary)]'
                      }`}
                    >
                      {crumb.label}
                    </button>
                  </React.Fragment>
                );
              })}
            </div>
            <p className="mt-0.5 pl-1 text-xs text-[var(--fg-muted)]">
              {folderCount > 0 ? `${folderCount} 个文件夹` : ''}
              {folderCount > 0 && docCount > 0 ? ' · ' : ''}
              {docCount > 0 ? `${docCount} 篇文档` : ''}
              {items.length === 0 ? '空文件夹' : ''}
            </p>
          </div>

          <div className="flex shrink-0 items-center gap-2">
            {/* 目录内快速筛选 */}
            <div className="relative flex items-center">
              <Search className="pointer-events-none absolute left-2.5 h-3.5 w-3.5 text-[var(--fg-muted)]" />
              <input
                type="text"
                value={filterQuery}
                onChange={(e) => setFilterQuery(e.target.value)}
                placeholder="筛选当前目录…"
                className="h-7 w-40 rounded-md border border-[var(--border-default)] bg-[var(--bg-app)]/85 pl-7 pr-2 text-xs text-[var(--fg-primary)] outline-none transition-colors placeholder:text-[var(--fg-muted)] focus:border-[var(--accent)]"
              />
            </div>

            {/* 视图切换：网格 / 瀑布流 / 列表 */}
            <div
              role="group"
              aria-label="切换文件夹视图"
              className="inline-flex items-center rounded-lg border border-[var(--border-default)] bg-[var(--bg-app)]/85 p-0.5"
            >
              {(
                [
                  { mode: 'grid', label: '网格', icon: LayoutGrid },
                  { mode: 'masonry', label: '瀑布流', icon: PanelsTopLeft },
                  { mode: 'list', label: '列表', icon: List },
                ] as const
              ).map(({ mode, label, icon: Icon }) => {
                const active = viewMode === mode;
                return (
                  <button
                    key={mode}
                    type="button"
                    title={`${label}视图`}
                    onClick={() => handleSetViewMode(mode)}
                    className={`inline-flex h-6 items-center gap-1 rounded-md px-2 text-xs transition-colors outline-none cursor-pointer ${
                      active
                        ? 'bg-[var(--bg-elevated)] font-medium text-[var(--fg-primary)] shadow-xs'
                        : 'text-[var(--fg-muted)] hover:text-[var(--fg-primary)]'
                    }`}
                  >
                    <Icon className="h-3.5 w-3.5" />
                    <span>{label}</span>
                  </button>
                );
              })}
            </div>

            {/* 在当前文件夹新建 */}
            <DropdownMenu>
              <DropdownMenuTrigger asChild>
                <Button variant="secondary" size="sm" className="h-7 gap-1 px-2.5 text-xs">
                  <Plus className="h-3.5 w-3.5" />
                  <span>新建</span>
                </Button>
              </DropdownMenuTrigger>
              <DropdownMenuContent align="end" onCloseAutoFocus={(e) => e.preventDefault()}>
                {ALL_KINDS.map((kind) => (
                  <DropdownMenuItem
                    key={kind}
                    onSelect={() => onCreateDocument(folderPath, kind)}
                  >
                    <ContentKindIcon kind={kind} className="h-4 w-4 shrink-0 text-[var(--sidebar-icon)]" />
                    <span>{CONTENT_KIND_META[kind].label}</span>
                  </DropdownMenuItem>
                ))}
                <DropdownMenuItem onSelect={() => onCreateFolder(folderPath)}>
                  <FolderPlus className="h-4 w-4 shrink-0 text-[var(--sidebar-icon)]" />
                  <span>子文件夹</span>
                </DropdownMenuItem>
              </DropdownMenuContent>
            </DropdownMenu>
          </div>
        </div>
      </div>

      {/* 内容展示区（顶部留白让内容初始落在悬浮工具栏下方，滚动时在顶部边缘模糊淡出） */}
      <div
        ref={contentContainerRef}
        className="sedge-scroll min-h-0 flex-1 overflow-y-auto px-6 pt-[68px] pb-6"
      >
        {items.length === 0 ? (
          <div className="flex h-full min-h-[260px] flex-col items-center justify-center text-center">
            <div className="mb-3 flex h-12 w-12 items-center justify-center rounded-2xl bg-[var(--bg-hover)] text-[var(--fg-muted)]">
              <FolderOpen className="h-6 w-6" />
            </div>
            <p className="text-sm font-medium text-[var(--fg-primary)]">
              {filterQuery.trim() ? '未找到匹配的项目' : '此文件夹暂无内容'}
            </p>
            <p className="mt-1 text-xs text-[var(--fg-muted)]">
              {filterQuery.trim()
                ? '试试更换关键词，或清空筛选条件。'
                : '可以直接在此文件夹内新建文档或子文件夹。'}
            </p>
            {!filterQuery.trim() && (
              <div className="mt-4 flex flex-wrap justify-center gap-2">
                <Button
                  variant="secondary"
                  size="sm"
                  onClick={() => onCreateDocument(folderPath, 'document')}
                >
                  <ContentKindIcon kind="document" className="h-4 w-4 text-[var(--sidebar-icon)]" />
                  新建富文本文档
                </Button>
                <Button
                  variant="secondary"
                  size="sm"
                  onClick={() => onCreateFolder(folderPath)}
                >
                  <FolderPlus className="h-4 w-4 text-[var(--sidebar-icon)]" />
                  新建子文件夹
                </Button>
              </div>
            )}
          </div>
        ) : viewMode === 'grid' ? (
          /* 1. 网格视图（默认）：3:4 比例文档卡片 */
          <div className="grid grid-cols-[repeat(auto-fill,minmax(196px,1fr))] gap-5">
            {items.map((item) => {
              const isFolder = item.nodeType === 'folder';
              const displayName = formatAutoUntitledDisplayName(item.name, item.relativePath);
              const preview = previews[item.relativePath];
              const childList = item.children ?? [];

              if (isFolder) {
                return (
                  <button
                    key={item.relativePath}
                    type="button"
                    onClick={() => onSelectFolder(item.relativePath)}
                    className="group flex aspect-[3/4] w-full flex-col justify-between overflow-hidden rounded-xl border border-[var(--border-subtle)] bg-[var(--bg-elevated)] p-4 text-left shadow-[0_1px_2px_rgba(0,0,0,0.03)] transition-all hover:-translate-y-0.5 hover:border-[var(--border-strong,var(--border-default))] hover:shadow-md outline-none focus-visible:ring-1 focus-visible:ring-[var(--accent)] cursor-pointer"
                  >
                    <div className="min-h-0 flex-1 overflow-hidden">
                      <div className="flex items-center gap-2">
                        {renderNodeIcon(item)}
                        <span className="min-w-0 flex-1 truncate text-[13.5px] font-semibold text-[var(--fg-primary)]">
                          {displayName}
                        </span>
                      </div>
                      <div className="mt-3 space-y-1.5">
                        {childList.length === 0 ? (
                          <p className="text-xs text-[var(--fg-muted)]">空文件夹</p>
                        ) : (
                          childList.slice(0, 6).map((child) => (
                            <div
                              key={child.relativePath}
                              className="flex items-center gap-1.5 rounded-md bg-[var(--bg-app)]/70 px-2 py-1 text-xs text-[var(--fg-secondary)]"
                            >
                              {renderNodeIcon(child, 'h-3.5 w-3.5')}
                              <span className="truncate">
                                {formatAutoUntitledDisplayName(child.name, child.relativePath)}
                              </span>
                            </div>
                          ))
                        )}
                      </div>
                    </div>
                    <div className="mt-2 flex items-center justify-between gap-2 pt-2 text-[11px] text-[var(--fg-muted)]">
                      <span>{childList.length} 项</span>
                      <span className="truncate">{formatRelativeTime(item.updatedAtMs)}</span>
                    </div>
                  </button>
                );
              }

              return (
                <button
                  key={item.relativePath}
                  type="button"
                  onClick={() => onOpenDocument(item)}
                  className="group relative flex aspect-[3/4] w-full flex-col overflow-hidden rounded-xl border border-[var(--border-subtle)] bg-[var(--bg-elevated)] text-left shadow-[0_1px_2px_rgba(0,0,0,0.03)] transition-all hover:-translate-y-0.5 hover:border-[var(--border-strong,var(--border-default))] hover:shadow-md outline-none focus-visible:ring-1 focus-visible:ring-[var(--accent)] cursor-pointer"
                >
                  <div className="relative flex min-h-0 flex-1 flex-col overflow-hidden px-4 pt-4 pb-5">
                    <div className="flex items-center gap-2">
                      {renderNodeIcon(item)}
                      <h3 className="min-w-0 flex-1 truncate text-[13.5px] font-semibold tracking-tight text-[var(--fg-primary)]">
                        {displayName}
                      </h3>
                    </div>

                    <div className="mt-3 min-h-0 flex-1 overflow-hidden">
                      {renderDocumentPreviewBody(preview)}
                    </div>

                    <div
                      aria-hidden="true"
                      className="pointer-events-none absolute inset-x-0 bottom-0 h-12 bg-gradient-to-t from-[var(--bg-elevated)] via-[var(--bg-elevated)]/85 to-transparent"
                    />
                  </div>
                </button>
              );
            })}
          </div>
        ) : viewMode === 'masonry' ? (
          /* 2. 瀑布流视图：与网格完全一致的列数与卡片宽度，最短列优先分配 + 明显错落高度 */
          (() => {
            const cols: Array<Array<{ item: WorkspaceNode; height: number }>> = Array.from(
              { length: masonryCols },
              () => []
            );
            const colHeights = new Array<number>(masonryCols).fill(0);

            items.forEach((item, idx) => {
              const height = getMasonryCardHeight(idx);
              let minCol = 0;
              for (let c = 1; c < masonryCols; c++) {
                if (colHeights[c]! < colHeights[minCol]!) {
                  minCol = c;
                }
              }
              cols[minCol]!.push({ item, height });
              colHeights[minCol] = colHeights[minCol]! + height + CARD_GAP;
            });

            return (
              <div
                className="grid items-start gap-5"
                style={{ gridTemplateColumns: `repeat(${masonryCols}, minmax(0, 1fr))` }}
              >
                {cols.map((colItems, colIdx) => (
                  <div key={colIdx} className="flex min-w-0 flex-col gap-5">
                    {colItems.map(({ item, height }) => {
                      const isFolder = item.nodeType === 'folder';
                      const displayName = formatAutoUntitledDisplayName(
                        item.name,
                        item.relativePath
                      );
                      const preview = previews[item.relativePath];
                      const childList = item.children ?? [];

                      if (isFolder) {
                        return (
                          <button
                            key={item.relativePath}
                            type="button"
                            style={{ height: `${height}px` }}
                            onClick={() => onSelectFolder(item.relativePath)}
                            className="group flex w-full flex-col justify-between overflow-hidden rounded-xl border border-[var(--border-subtle)] bg-[var(--bg-elevated)] p-4 text-left shadow-[0_1px_2px_rgba(0,0,0,0.03)] transition-all hover:-translate-y-0.5 hover:border-[var(--border-strong,var(--border-default))] hover:shadow-md outline-none focus-visible:ring-1 focus-visible:ring-[var(--accent)] cursor-pointer"
                          >
                            <div className="min-h-0 flex-1 overflow-hidden">
                              <div className="flex items-center gap-2">
                                {renderNodeIcon(item)}
                                <span className="min-w-0 flex-1 truncate text-[13.5px] font-semibold text-[var(--fg-primary)]">
                                  {displayName}
                                </span>
                              </div>
                              <div className="mt-3 space-y-1.5">
                                {childList.length === 0 ? (
                                  <p className="text-xs text-[var(--fg-muted)]">空文件夹</p>
                                ) : (
                                  childList.slice(0, 7).map((child) => (
                                    <div
                                      key={child.relativePath}
                                      className="flex items-center gap-1.5 rounded-md bg-[var(--bg-app)]/70 px-2 py-1 text-xs text-[var(--fg-secondary)]"
                                    >
                                      {renderNodeIcon(child, 'h-3.5 w-3.5')}
                                      <span className="truncate">
                                        {formatAutoUntitledDisplayName(
                                          child.name,
                                          child.relativePath
                                        )}
                                      </span>
                                    </div>
                                  ))
                                )}
                              </div>
                            </div>
                            <div className="mt-2 flex items-center justify-between gap-2 pt-2 text-[11px] text-[var(--fg-muted)]">
                              <span>{childList.length} 项</span>
                              <span className="truncate">{formatRelativeTime(item.updatedAtMs)}</span>
                            </div>
                          </button>
                        );
                      }

                      return (
                        <button
                          key={item.relativePath}
                          type="button"
                          style={{ height: `${height}px` }}
                          onClick={() => onOpenDocument(item)}
                          className="group relative flex w-full flex-col overflow-hidden rounded-xl border border-[var(--border-subtle)] bg-[var(--bg-elevated)] text-left shadow-[0_1px_2px_rgba(0,0,0,0.03)] transition-all hover:-translate-y-0.5 hover:border-[var(--border-strong,var(--border-default))] hover:shadow-md outline-none focus-visible:ring-1 focus-visible:ring-[var(--accent)] cursor-pointer"
                        >
                          <div className="relative flex min-h-0 flex-1 flex-col overflow-hidden px-4 pt-4 pb-5">
                            <div className="flex items-center gap-2">
                              {renderNodeIcon(item)}
                              <h3 className="min-w-0 flex-1 truncate text-[13.5px] font-semibold tracking-tight text-[var(--fg-primary)]">
                                {displayName}
                              </h3>
                            </div>

                            <div className="mt-3 min-h-0 flex-1 overflow-hidden">
                              {renderDocumentPreviewBody(preview)}
                            </div>

                            <div
                              aria-hidden="true"
                              className="pointer-events-none absolute inset-x-0 bottom-0 h-12 bg-gradient-to-t from-[var(--bg-elevated)] via-[var(--bg-elevated)]/85 to-transparent"
                            />
                          </div>
                        </button>
                      );
                    })}
                  </div>
                ))}
              </div>
            );
          })()
        ) : (
          /* 3. 列表视图 */
          <div className="overflow-hidden rounded-xl border border-[var(--border-subtle)] bg-[var(--bg-elevated)]">
            <div className="grid grid-cols-[minmax(0,1fr)_96px_90px_116px] items-center gap-3 border-b border-[var(--border-subtle)] bg-[var(--bg-app)]/70 px-4 py-2 text-[11px] font-medium text-[var(--fg-muted)]">
              <span>名称</span>
              <span>类型</span>
              <span>大小 / 项数</span>
              <span className="text-right">最近修改</span>
            </div>
            <div className="divide-y divide-[var(--border-subtle)]/70">
              {items.map((item) => {
                const isFolder = item.nodeType === 'folder';
                const displayName = formatAutoUntitledDisplayName(item.name, item.relativePath);
                const kindLabel = isFolder
                  ? '文件夹'
                  : item.contentKind
                    ? CONTENT_KIND_META[item.contentKind].shortLabel
                    : '文档';
                const childCount = item.children?.length ?? 0;

                return (
                  <button
                    key={item.relativePath}
                    type="button"
                    onClick={() =>
                      isFolder ? onSelectFolder(item.relativePath) : onOpenDocument(item)
                    }
                    className="grid w-full grid-cols-[minmax(0,1fr)_96px_90px_116px] items-center gap-3 px-4 py-2.5 text-left text-sm transition-colors hover:bg-[var(--bg-hover)] outline-none focus-visible:bg-[var(--bg-hover)] cursor-pointer"
                  >
                    <span className="flex min-w-0 items-center gap-2.5">
                      {renderNodeIcon(item)}
                      <span className="truncate font-medium text-[var(--fg-primary)]">
                        {displayName}
                      </span>
                    </span>
                    <span className="truncate text-xs text-[var(--fg-muted)]">{kindLabel}</span>
                    <span className="truncate text-xs text-[var(--fg-muted)]">
                      {isFolder ? `${childCount} 项` : formatFileSize(item.sizeBytes)}
                    </span>
                    <span className="truncate text-right text-xs text-[var(--fg-muted)]">
                      {formatRelativeTime(item.updatedAtMs)}
                    </span>
                  </button>
                );
              })}
            </div>
          </div>
        )}
      </div>
    </div>
  );
};
