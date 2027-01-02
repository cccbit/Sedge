import React, { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import {
  ArrowDown,
  ArrowUp,
  ArrowUpDown,
  Check,
  ChevronRight,
  FolderPlus,
  LayoutGrid,
  List,
  MoreHorizontal,
  PanelsTopLeft,
  Plus,
  Search,
  X,
} from 'lucide-react';
import {
  formatAutoUntitledDisplayName,
  formatSortPolicyLabel,
  formatSortPolicyShortLabel,
  mergePairedDocumentEntries,
  resolveFolderSortPolicy,
  sortPairedWorkspaceEntries,
} from '@sedge/core';
import { t as i18nT, useTranslation } from '@sedge/i18n';
import {
  CONTENT_KIND_META,
  type ContentKind,
  type TreeSortDirection,
  type TreeSortMode,
  type TreeSortPolicy,
  type WorkspaceNode,
  type WorkspaceTreeSortConfig,
} from '@sedge/shared-types';
import {
  ContentKindIcon,
  DropdownMenu,
  DropdownMenuContent,
  DropdownMenuItem,
  DropdownMenuSeparator,
  DropdownMenuTrigger,
  FolderNodeIcon,
} from '@sedge/ui';
import emptyFolderDarkImg from '../assets/empty-folder-dark.webp';
import emptyFolderLightImg from '../assets/empty-folder-light.webp';
import { getPlatformAdapter } from '../platform';
import { useWorkspaceStore } from '../store/workspace-store';
import { SubfolderGlassCard, pickSubfolderPreviewDocs } from './SubfolderGlassCard';

export type FolderViewMode = 'grid' | 'masonry' | 'list';

const FOLDER_SORT_PRESETS: ReadonlyArray<{
  readonly mode: TreeSortMode;
  readonly direction: TreeSortDirection;
  readonly labelKey:
    | 'manual'
    | 'nameAsc'
    | 'nameDesc'
    | 'updatedDesc'
    | 'updatedAsc'
    | 'createdDesc'
    | 'createdAsc'
    | 'kindAsc';
}> = [
  { mode: 'manual', direction: 'asc', labelKey: 'manual' },
  { mode: 'name', direction: 'asc', labelKey: 'nameAsc' },
  { mode: 'name', direction: 'desc', labelKey: 'nameDesc' },
  { mode: 'updated', direction: 'desc', labelKey: 'updatedDesc' },
  { mode: 'updated', direction: 'asc', labelKey: 'updatedAsc' },
  { mode: 'created', direction: 'desc', labelKey: 'createdDesc' },
  { mode: 'created', direction: 'asc', labelKey: 'createdAsc' },
  { mode: 'kind', direction: 'asc', labelKey: 'kindAsc' },
];

const VIEW_MODE_STORAGE_KEY = 'sedge_folder_view_mode_v1';
const SHOW_CONTENT_STORAGE_KEY = 'sedge_folder_show_content_v1';
const ALL_KINDS: ContentKind[] = ['document', 'markdown', 'database', 'board', 'mindmap'];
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
  | { readonly kind: 'board'; readonly texts: string[] };

const PREVIEW_CACHE_MAX_ENTRIES = 300;
const previewCache = new Map<string, DocumentPreviewData>();

function setPreviewCache(key: string, value: DocumentPreviewData): void {
  if (previewCache.has(key)) {
    previewCache.delete(key);
  }
  previewCache.set(key, value);
  if (previewCache.size > PREVIEW_CACHE_MAX_ENTRIES) {
    const oldest = previewCache.keys().next().value;
    if (oldest !== undefined) previewCache.delete(oldest);
  }
}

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

function loadSavedShowContent(): boolean {
  if (typeof window === 'undefined') return true;
  try {
    const raw = window.localStorage.getItem(SHOW_CONTENT_STORAGE_KEY);
    if (raw === 'false') return false;
  } catch {
    // ignore
  }
  return true;
}

function formatRelativeTime(ms: number): string {
  if (!ms) return '—';
  const diff = Date.now() - ms;
  if (diff < 60_000) return i18nT('shell:folderBrowser.justNow');
  if (diff < 3_600_000) {
    return i18nT('shell:folderBrowser.minutesAgo', { count: Math.floor(diff / 60_000) });
  }
  if (diff < 86_400_000) {
    return i18nT('shell:folderBrowser.hoursAgo', { count: Math.floor(diff / 3_600_000) });
  }
  if (diff < 7 * 86_400_000) {
    return i18nT('shell:folderBrowser.daysAgo', { count: Math.floor(diff / 86_400_000) });
  }
  const d = new Date(ms);
  const y = d.getFullYear();
  const m = String(d.getMonth() + 1).padStart(2, '0');
  const day = String(d.getDate()).padStart(2, '0');
  return `${y}-${m}-${day}`;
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
      .replace(/```[\s\S]*?```/g, i18nT('shell:folderBrowser.codePlaceholder'))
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
      const colNames = visibleCols.map((c) => c.name?.trim() || i18nT('shell:app.untitledFallback'));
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

  if (kind === 'board') {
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
      return { kind: 'board', texts };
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
  readonly sortConfig?: WorkspaceTreeSortConfig;
  readonly onChangeSortPolicy?: (folderPath: string, policy: TreeSortPolicy | null) => void;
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
  sortConfig,
  onChangeSortPolicy,
  onSelectFolder,
  onOpenDocument,
  onCreateDocument,
  onCreateFolder,
}) => {
  const { t } = useTranslation(['shell', 'common']);
  const resolvedAppColorScheme = useWorkspaceStore((s) => s.resolvedAppColorScheme);
  const [viewMode, setViewMode] = useState<FolderViewMode>(() => loadSavedViewMode());
  const [showContent, setShowContent] = useState<boolean>(() => loadSavedShowContent());
  const [filterQuery, setFilterQuery] = useState('');
  const [filterOpen, setFilterOpen] = useState(false);
  const filterInputRef = useRef<HTMLInputElement | null>(null);
  const [previews, setPreviews] = useState<Record<string, DocumentPreviewData>>({});
  const contentContainerRef = useRef<HTMLDivElement | null>(null);
  const [masonryCols, setMasonryCols] = useState(4);
  const [scrollMetrics, setScrollMetrics] = useState({
    scrollTop: 0,
    viewportHeight: 720,
    innerWidth: 960,
  });

  useEffect(() => {
    setFilterQuery('');
    setFilterOpen(false);
  }, [folderPath]);

  useEffect(() => {
    if (filterOpen) {
      filterInputRef.current?.focus();
    }
  }, [filterOpen]);

  useEffect(() => {
    const el = contentContainerRef.current;
    if (!el) return;
    const updateCols = () => {
      // 扣除 px-6 (48px) 左右内边距后，按与网格视图完全一致的规则计算列数
      const innerWidth = Math.max(0, el.clientWidth - 48);
      const cols = Math.max(1, Math.floor((innerWidth + CARD_GAP) / (CARD_MIN_WIDTH + CARD_GAP)));
      setMasonryCols(cols);
      setScrollMetrics((prev) =>
        prev.viewportHeight === el.clientHeight && prev.innerWidth === innerWidth
          ? prev
          : { ...prev, viewportHeight: el.clientHeight, innerWidth }
      );
    };
    updateCols();
    let scrollRafId = 0;
    const onScroll = () => {
      if (scrollRafId) return;
      scrollRafId = window.requestAnimationFrame(() => {
        scrollRafId = 0;
        setScrollMetrics((prev) =>
          Math.abs(prev.scrollTop - el.scrollTop) < 16
            ? prev
            : { ...prev, scrollTop: el.scrollTop }
        );
      });
    };
    el.addEventListener('scroll', onScroll, { passive: true });
    const ro = typeof ResizeObserver !== 'undefined' ? new ResizeObserver(updateCols) : null;
    ro?.observe(el);
    return () => {
      el.removeEventListener('scroll', onScroll);
      if (scrollRafId) window.cancelAnimationFrame(scrollRafId);
      ro?.disconnect();
    };
  }, []);

  const handleSetViewMode = (mode: FolderViewMode) => {
    setViewMode(mode);
    try {
      window.localStorage.setItem(VIEW_MODE_STORAGE_KEY, mode);
    } catch {
      // ignore
    }
  };

  const handleToggleShowContent = () => {
    setShowContent((prev) => {
      const next = !prev;
      try {
        window.localStorage.setItem(SHOW_CONTENT_STORAGE_KEY, String(next));
      } catch {
        // ignore
      }
      return next;
    });
  };

  const folderNode = useMemo(() => {
    if (!folderPath) return null;
    return findFolderNode(tree, folderPath);
  }, [tree, folderPath]);

  const rawItems = useMemo(() => {
    if (!folderPath) return tree;
    return folderNode?.children ?? [];
  }, [folderPath, folderNode, tree]);

  const { policy: activeSortPolicy, isOverridden: isSortOverridden } = useMemo(
    () => resolveFolderSortPolicy(sortConfig, folderPath),
    [sortConfig, folderPath]
  );
  const globalSortPolicy = useMemo(
    () => resolveFolderSortPolicy(sortConfig, '').policy,
    [sortConfig]
  );

  const items = useMemo(() => {
    const pairedEntries = mergePairedDocumentEntries(rawItems);
    const sortedEntries = sortPairedWorkspaceEntries(pairedEntries, folderPath, sortConfig);
    const sortedNodes = sortedEntries.map((e) => e.node);
    const q = filterQuery.trim().toLowerCase();
    if (!q) return sortedNodes;
    return sortedNodes.filter((item) => {
      const display = formatAutoUntitledDisplayName(item.name, item.relativePath).toLowerCase();
      return display.includes(q);
    });
  }, [rawItems, filterQuery, folderPath, sortConfig]);

  const subfolders = useMemo(
    () => items.filter((i) => i.nodeType === 'folder'),
    [items]
  );
  const docs = useMemo(
    () => items.filter((i) => i.nodeType !== 'folder'),
    [items]
  );
  const visibleDocs = showContent ? docs : [];
  const hasVisibleItems = subfolders.length > 0 || visibleDocs.length > 0;
  const shouldMixFoldersAndDocs =
    showContent &&
    (activeSortPolicy.mode === 'manual' || activeSortPolicy.foldersFirst === false);

  const handleToggleColumnSort = (mode: Exclude<TreeSortMode, 'manual'>) => {
    if (!onChangeSortPolicy) return;
    const defaultDir: TreeSortDirection =
      mode === 'updated' || mode === 'created' ? 'desc' : 'asc';
    const nextDir: TreeSortDirection =
      activeSortPolicy.mode === mode
        ? activeSortPolicy.direction === 'asc'
          ? 'desc'
          : 'asc'
        : defaultDir;
    onChangeSortPolicy(folderPath, {
      mode,
      direction: nextDir,
      foldersFirst: activeSortPolicy.foldersFirst ?? true,
    });
  };

  const breadcrumbs = useMemo(() => {
    if (!folderPath) return [];
    const parts = folderPath.split('/').filter(Boolean);
    return parts.map((label, idx) => ({
      label,
      path: parts.slice(0, idx + 1).join('/'),
    }));
  }, [folderPath]);

  // 每个子文件夹仅选取最多 3 篇直属文档（优先覆盖不同内容类型，不递归深层目录）
  const subfolderPreviewDocsMap = useMemo(() => {
    const map = new Map<string, WorkspaceNode[]>();
    for (const folder of subfolders) {
      map.set(folder.relativePath, pickSubfolderPreviewDocs(folder, 3));
    }
    return map;
  }, [subfolders]);

  // 跟踪视口内可见的子文件夹，用于按需加载和限制同时渲染预览的文件夹数量
  const [visibleSubfolderPaths, setVisibleSubfolderPaths] = useState<ReadonlySet<string>>(
    () => new Set()
  );
  const inFlightPreviewKeysRef = useRef<Set<string>>(new Set());

  const handleSubfolderVisibilityChange = useCallback((path: string, visible: boolean) => {
    setVisibleSubfolderPaths((prev) => {
      const has = prev.has(path);
      if (visible && has) return prev;
      if (!visible && !has) return prev;
      const next = new Set(prev);
      if (visible) next.add(path);
      else next.delete(path);
      return next;
    });
  }, []);

  // 限制同时激活渲染详细预览内容的子文件夹上限，避免超大目录造成 DOM 压力
  const activePreviewSubfolderSet = useMemo(() => {
    const MAX_ACTIVE_PREVIEW_FOLDERS = 18;
    const active = new Set<string>();
    for (const folder of subfolders) {
      if (visibleSubfolderPaths.has(folder.relativePath)) {
        active.add(folder.relativePath);
        if (active.size >= MAX_ACTIVE_PREVIEW_FOLDERS) break;
      }
    }
    return active;
  }, [subfolders, visibleSubfolderPaths]);

  // 根据当前滚动视口动态计算需要加载摘要的文档区间（突破 36 篇上限，支持千文件目录按需滚动加载）
  const previewWindowRange = useMemo(() => {
    if (!showContent || docs.length === 0) return { start: 0, end: 0 };
    const cardWidth = Math.max(
      CARD_MIN_WIDTH,
      (scrollMetrics.innerWidth - CARD_GAP * Math.max(0, masonryCols - 1)) / Math.max(1, masonryCols)
    );
    const estRowHeight = Math.max(180, Math.round((cardWidth * 4) / 3) + CARD_GAP);
    const startRow = Math.max(0, Math.floor(scrollMetrics.scrollTop / estRowHeight) - 2);
    const visibleRows = Math.max(3, Math.ceil((scrollMetrics.viewportHeight || 720) / estRowHeight) + 4);
    const start = Math.max(0, startRow * masonryCols);
    const end = Math.min(docs.length, Math.max(36, (startRow + visibleRows) * masonryCols));
    return { start, end };
  }, [showContent, docs.length, scrollMetrics, masonryCols]);

  // 网格 / 瀑布流视图下优先走 SQLite 批量摘要查询，结构化文档或未命中项再按需并发读盘
  useEffect(() => {
    if (viewMode === 'list' || !rootPath) return;
    let cancelled = false;
    const adapter = getPlatformAdapter();

    const candidateDocs: WorkspaceNode[] = [];
    const seenPaths = new Set<string>();

    if (showContent && previewWindowRange.end > previewWindowRange.start) {
      for (const doc of docs.slice(previewWindowRange.start, previewWindowRange.end)) {
        if (!seenPaths.has(doc.relativePath)) {
          seenPaths.add(doc.relativePath);
          candidateDocs.push(doc);
        }
      }
    }

    for (const folderPathKey of activePreviewSubfolderSet) {
      const subDocs = subfolderPreviewDocsMap.get(folderPathKey) ?? [];
      for (const doc of subDocs) {
        if (!seenPaths.has(doc.relativePath)) {
          seenPaths.add(doc.relativePath);
          candidateDocs.push(doc);
        }
      }
    }

    const cachedBatch: Record<string, DocumentPreviewData> = {};
    const toFetch: WorkspaceNode[] = [];
    for (const doc of candidateDocs) {
      const cacheKey = `${rootPath}::${doc.relativePath}::${doc.updatedAtMs}`;
      const hit = previewCache.get(cacheKey);
      if (hit !== undefined) {
        cachedBatch[doc.relativePath] = hit;
      } else if (!inFlightPreviewKeysRef.current.has(cacheKey)) {
        toFetch.push(doc);
      }
    }

    if (Object.keys(cachedBatch).length > 0) {
      setPreviews((prev) => {
        let changed = false;
        for (const [k, v] of Object.entries(cachedBatch)) {
          if (prev[k] !== v) {
            changed = true;
            break;
          }
        }
        return changed ? { ...prev, ...cachedBatch } : prev;
      });
    }
    if (toFetch.length === 0) return;

    let pendingUpdates: Record<string, DocumentPreviewData> = {};
    let flushRafId = 0;

    const scheduleFlush = () => {
      if (flushRafId || cancelled) return;
      flushRafId = window.requestAnimationFrame(() => {
        flushRafId = 0;
        if (cancelled) return;
        const batch = pendingUpdates;
        pendingUpdates = {};
        if (Object.keys(batch).length > 0) {
          setPreviews((prev) => ({ ...prev, ...batch }));
        }
      });
    };

    const runFetchPipeline = async () => {
      let remaining: WorkspaceNode[] = toFetch;
      if (adapter.getDocumentPreviews) {
        const textDocs = toFetch.filter(
          (d) => d.contentKind === 'document' || d.contentKind === 'markdown'
        );
        if (textDocs.length > 0) {
          try {
            const dbPreviews = await adapter.getDocumentPreviews(
              rootPath,
              textDocs.map((d) => d.relativePath)
            );
            if (!cancelled && dbPreviews) {
              const handledPaths = new Set<string>();
              for (const doc of textDocs) {
                const rawText = dbPreviews[doc.relativePath];
                if (typeof rawText === 'string' && rawText.trim().length > 0) {
                  const cleaned = rawText.replace(/\s+/g, ' ').trim().slice(0, 260);
                  const preview: DocumentPreviewData = { kind: 'text', text: cleaned };
                  const cacheKey = `${rootPath}::${doc.relativePath}::${doc.updatedAtMs}`;
                  setPreviewCache(cacheKey, preview);
                  pendingUpdates[doc.relativePath] = preview;
                  handledPaths.add(doc.relativePath);
                }
              }
              if (handledPaths.size > 0) {
                scheduleFlush();
                remaining = toFetch.filter((d) => !handledPaths.has(d.relativePath));
              }
            }
          } catch {
            // SQLite 批量预览失败时回退到单篇读取
          }
        }
      }

      if (cancelled || remaining.length === 0) return;

      const MAX_CONCURRENCY = 4;
      let cursor = 0;
      const runWorker = async () => {
        while (!cancelled && cursor < remaining.length) {
          const doc = remaining[cursor++]!;
          const cacheKey = `${rootPath}::${doc.relativePath}::${doc.updatedAtMs}`;
          if (previewCache.has(cacheKey) || inFlightPreviewKeysRef.current.has(cacheKey)) {
            continue;
          }
          inFlightPreviewKeysRef.current.add(cacheKey);
          try {
            const raw = await adapter.readDocumentText(rootPath, doc.relativePath);
            const preview = extractDocumentPreview(doc.contentKind, raw, doc.name);
            setPreviewCache(cacheKey, preview);
            if (!cancelled) {
              pendingUpdates[doc.relativePath] = preview;
              scheduleFlush();
            }
          } catch {
            // 单篇读取失败时忽略
          } finally {
            inFlightPreviewKeysRef.current.delete(cacheKey);
          }
        }
      };

      const workerCount = Math.min(MAX_CONCURRENCY, remaining.length);
      await Promise.all(Array.from({ length: workerCount }, () => runWorker()));
    };

    void runFetchPipeline();

    return () => {
      cancelled = true;
      if (flushRafId) window.cancelAnimationFrame(flushRafId);
    };
  }, [
    docs,
    rootPath,
    viewMode,
    showContent,
    previewWindowRange.start,
    previewWindowRange.end,
    activePreviewSubfolderSet,
    subfolderPreviewDocsMap,
  ]);

  const renderDocumentPreviewBody = useCallback((rawPreview: unknown) => {
    const preview = rawPreview as DocumentPreviewData | undefined;
    if (!preview) {
      return <p className="text-[11.5px] text-[var(--fg-muted)]/70">{t('shell:folderBrowser.noBodyContent')}</p>;
    }
    if (preview.kind === 'table') {
      if (preview.columns.length === 0 && preview.rows.length === 0) {
        return <p className="text-[11.5px] text-[var(--fg-muted)]/70">{t('shell:folderBrowser.noTableContent')}</p>;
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
            <div className="px-2 py-2 text-[var(--fg-muted)]/70">{t('shell:folderBrowser.noTableRows')}</div>
          )}
        </div>
      );
    }
    if (preview.kind === 'mindmap') {
      if (preview.lines.length === 0) {
        return <p className="text-[11.5px] text-[var(--fg-muted)]/70">{t('shell:folderBrowser.noMindmapNodes')}</p>;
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
    if (preview.kind === 'board') {
      if (preview.texts.length === 0) {
        return <p className="text-[11.5px] text-[var(--fg-muted)]/70">{t('shell:folderBrowser.noBoardText')}</p>;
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
      <p className="text-[11.5px] text-[var(--fg-muted)]/70">{t('shell:folderBrowser.noBodyContent')}</p>
    );
  }, [t]);

  const renderNodeIcon = useCallback((node: WorkspaceNode, sizeClass = 'h-4 w-4') => {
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
  }, [documentIcons]);

  return (
    <div className="relative flex min-h-0 min-w-0 flex-1 flex-col overflow-hidden bg-[var(--bg-surface)]">
      {/* 页面顶部悬浮工具栏：与文档页 h-10 / px-5 规范完全一致，无底部分隔线，底部边缘柔和淡出 */}
      <header
        className="sedge-page-toolbar"
        style={
          {
            '--page-toolbar-bg': 'var(--bg-surface)',
          } as React.CSSProperties
        }
      >
        <div aria-hidden="true" className="sedge-page-toolbar-backdrop" />
        <div className="pointer-events-auto relative z-10 flex h-10 items-center justify-between gap-3 px-5">
          {/* 左侧：文件夹路径面包屑（超长中间折叠 + 当前目录前置图标） */}
          <div className="flex min-w-0 flex-1 items-center gap-0.5 text-[13px]">
            {(() => {
              const allCrumbs = [
                { label: workspaceName, path: '' },
                ...breadcrumbs.map((b) => ({ label: b.label, path: b.path })),
              ];
              const currentCrumb = allCrumbs[allCrumbs.length - 1]!;
              const parentCrumbs = allCrumbs.slice(0, -1);
              const isCollapsed = parentCrumbs.length > 2;
              const firstCrumb = parentCrumbs[0];
              const hiddenCrumbs = isCollapsed ? parentCrumbs.slice(1, -1) : [];
              const lastParentCrumb = isCollapsed
                ? parentCrumbs[parentCrumbs.length - 1]
                : null;

              const renderParentBtn = (crumb: { label: string; path: string }) => (
                <button
                  key={crumb.path || '__root__'}
                  type="button"
                  title={crumb.label}
                  onClick={() => onSelectFolder(crumb.path)}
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
                <>
                  {isCollapsed && firstCrumb ? (
                    <>
                      {renderParentBtn(firstCrumb)}
                      {renderSep('sep-first')}
                      <DropdownMenu>
                        <DropdownMenuTrigger asChild>
                          <button
                            type="button"
                            title={t('shell:stage.expandMiddleFoldersTooltip', { count: hiddenCrumbs.length })}
                            aria-label={t('shell:stage.expandMiddleFoldersAria')}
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
                              onSelect={() => onSelectFolder(crumb.path)}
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
                      {lastParentCrumb && renderParentBtn(lastParentCrumb)}
                      {renderSep('sep-last')}
                    </>
                  ) : (
                    parentCrumbs.map((crumb) => (
                      <React.Fragment key={crumb.path || '__root__'}>
                        {renderParentBtn(crumb)}
                        {renderSep(`sep-${crumb.path || 'root'}`)}
                      </React.Fragment>
                    ))
                  )}

                  <button
                    type="button"
                    title={currentCrumb.label}
                    onClick={() => onSelectFolder(currentCrumb.path)}
                    className="min-w-0 truncate rounded-md px-1.5 py-0.5 font-medium text-[var(--fg-primary)] transition-colors hover:bg-[var(--bg-hover)] cursor-pointer"
                  >
                    {currentCrumb.label}
                  </button>
                </>
              );
            })()}
          </div>

          {/* 右侧：与文档工具栏一致的轻量无边框图标操作栏 */}
          <div className="flex shrink-0 items-center gap-1">
            {/* 目录内快速筛选：默认收起为搜索图标按钮，点击原地展开轻量筛选框 */}
            {filterOpen || filterQuery ? (
              <div className="relative flex h-7 w-44 items-center rounded-md bg-[var(--bg-hover)] px-2 transition-colors focus-within:ring-1 focus-within:ring-[var(--border-default)]">
                <Search
                  className="mr-1.5 h-3.5 w-3.5 shrink-0 text-[var(--sidebar-icon)] opacity-75"
                  strokeWidth={1.75}
                />
                <input
                  ref={filterInputRef}
                  type="text"
                  value={filterQuery}
                  onChange={(e) => setFilterQuery(e.target.value)}
                  onBlur={() => {
                    if (!filterQuery.trim()) setFilterOpen(false);
                  }}
                  onKeyDown={(e) => {
                    if (e.key === 'Escape') {
                      setFilterQuery('');
                      setFilterOpen(false);
                    }
                  }}
                  placeholder={t('shell:folderBrowser.filterPlaceholder')}
                  className="min-w-0 flex-1 bg-transparent text-xs text-[var(--fg-primary)] outline-none placeholder:text-[var(--fg-muted)]"
                />
                <button
                  type="button"
                  aria-label={t('shell:folderBrowser.clearFilterAria')}
                  onMouseDown={(e) => e.preventDefault()}
                  onClick={() => {
                    setFilterQuery('');
                    setFilterOpen(false);
                  }}
                  className="ml-1 flex h-4 w-4 shrink-0 items-center justify-center rounded text-[var(--fg-muted)] transition-colors hover:text-[var(--fg-primary)] cursor-pointer"
                >
                  <X className="h-3 w-3" strokeWidth={1.75} />
                </button>
              </div>
            ) : (
              <button
                type="button"
                title={t('shell:folderBrowser.filterFolder')}
                aria-label={t('shell:folderBrowser.filterFolder')}
                onClick={() => setFilterOpen(true)}
                className="flex h-7 w-7 items-center justify-center rounded-md text-[var(--sidebar-icon)] transition-colors hover:bg-[var(--bg-hover)] cursor-pointer"
              >
                <Search className="h-4 w-4" strokeWidth={1.75} />
              </button>
            )}

            <span aria-hidden="true" className="mx-0.5 h-3.5 w-px bg-[var(--border-subtle)]" />

            {/* 视图切换：网格 / 瀑布流 / 列表 */}
            <div
              role="group"
              aria-label={t('shell:folderBrowser.switchViewGroupAria')}
              className="flex items-center gap-0.5"
            >
              {(
                [
                  { mode: 'grid', label: t('shell:folderBrowser.viewGrid'), icon: LayoutGrid },
                  { mode: 'masonry', label: t('shell:folderBrowser.viewMasonry'), icon: PanelsTopLeft },
                  { mode: 'list', label: t('shell:folderBrowser.viewList'), icon: List },
                ] as const
              ).map(({ mode, label, icon: Icon }) => {
                const active = viewMode === mode;
                return (
                  <button
                    key={mode}
                    type="button"
                    title={label}
                    aria-label={label}
                    aria-pressed={active}
                    onClick={() => handleSetViewMode(mode)}
                    className={`flex h-7 w-7 items-center justify-center rounded-md transition-colors outline-none cursor-pointer ${
                      active
                        ? 'bg-[var(--bg-hover)] text-[var(--sidebar-icon)]'
                        : 'text-[var(--fg-muted)] hover:bg-[var(--bg-hover)] hover:text-[var(--sidebar-icon)]'
                    }`}
                  >
                    <Icon className="h-4 w-4" strokeWidth={1.75} />
                  </button>
                );
              })}
            </div>

            <span aria-hidden="true" className="mx-0.5 h-3.5 w-px bg-[var(--border-subtle)]" />

            {/* 排序方式（与侧边栏共享当前目录排序规则） */}
            {onChangeSortPolicy && (
              <DropdownMenu>
                <DropdownMenuTrigger asChild>
                  <button
                    type="button"
                    title={
                      isSortOverridden
                        ? t('shell:sort.sortTooltipOverridden', {
                            label: formatSortPolicyLabel(activeSortPolicy),
                          })
                        : t('shell:sort.sortTooltip', {
                            label: formatSortPolicyLabel(activeSortPolicy),
                          })
                    }
                    aria-label={t('shell:sort.sortMethod')}
                    className="relative flex h-7 w-7 items-center justify-center rounded-md text-[var(--sidebar-icon)] outline-none transition-colors hover:bg-[var(--bg-hover)] data-[state=open]:bg-[var(--bg-hover)] focus-visible:ring-1 focus-visible:ring-[var(--accent)] cursor-pointer"
                  >
                    <ArrowUpDown className="h-4 w-4" strokeWidth={1.75} />
                    {isSortOverridden && (
                      <span
                        aria-hidden="true"
                        className="absolute top-1 right-1 h-1.5 w-1.5 rounded-full bg-[var(--accent)]"
                      />
                    )}
                  </button>
                </DropdownMenuTrigger>
                <DropdownMenuContent
                  align="end"
                  className="min-w-[204px] w-auto"
                  onCloseAutoFocus={(e) => e.preventDefault()}
                >
                  {folderPath && (
                    <>
                      <DropdownMenuItem
                        onSelect={() => onChangeSortPolicy(folderPath, null)}
                        className="gap-3"
                      >
                        <span className="flex shrink-0 items-center gap-2">
                          <Check
                            className={`h-3.5 w-3.5 shrink-0 ${
                              !isSortOverridden ? 'opacity-100 text-[var(--accent)]' : 'opacity-0'
                            }`}
                          />
                          <span>{t('shell:sort.followGlobal')}</span>
                        </span>
                        <span className="ml-auto shrink-0 text-[11px] text-[var(--fg-muted)]">
                          {formatSortPolicyShortLabel(globalSortPolicy)}
                        </span>
                      </DropdownMenuItem>
                      <DropdownMenuSeparator />
                    </>
                  )}
                  {FOLDER_SORT_PRESETS.map((preset) => {
                    const isActive =
                      (!folderPath || isSortOverridden) &&
                      activeSortPolicy.mode === preset.mode &&
                      (preset.mode === 'manual' ||
                        activeSortPolicy.direction === preset.direction);
                    return (
                      <DropdownMenuItem
                        key={`${preset.mode}-${preset.direction}`}
                        onSelect={() =>
                          onChangeSortPolicy(folderPath, {
                            mode: preset.mode,
                            direction: preset.direction,
                            foldersFirst:
                              preset.mode === 'manual'
                                ? false
                                : (activeSortPolicy.foldersFirst ?? true),
                          })
                        }
                      >
                        <Check
                          className={`h-3.5 w-3.5 shrink-0 ${
                            isActive ? 'opacity-100 text-[var(--accent)]' : 'opacity-0'
                          }`}
                        />
                        <span>{t(`shell:sort.${preset.labelKey}`)}</span>
                      </DropdownMenuItem>
                    );
                  })}
                  {activeSortPolicy.mode !== 'manual' && (
                    <>
                      <DropdownMenuSeparator />
                      <DropdownMenuItem
                        onSelect={() =>
                          onChangeSortPolicy(folderPath, {
                            ...activeSortPolicy,
                            foldersFirst: !(activeSortPolicy.foldersFirst !== false),
                          })
                        }
                      >
                        <Check
                          className={`h-3.5 w-3.5 shrink-0 ${
                            activeSortPolicy.foldersFirst !== false
                              ? 'opacity-100 text-[var(--accent)]'
                              : 'opacity-0'
                          }`}
                        />
                        <span>{t('shell:sort.foldersFirst')}</span>
                      </DropdownMenuItem>
                    </>
                  )}
                </DropdownMenuContent>
              </DropdownMenu>
            )}

            {/* 在当前文件夹新建 */}
            <DropdownMenu>
              <DropdownMenuTrigger asChild>
                <button
                  type="button"
                  title={t('shell:folderBrowser.createInFolder')}
                  aria-label={t('shell:folderBrowser.createInFolder')}
                  className="flex h-7 w-7 items-center justify-center rounded-md text-[var(--sidebar-icon)] outline-none transition-colors hover:bg-[var(--bg-hover)] data-[state=open]:bg-[var(--bg-hover)] focus-visible:ring-1 focus-visible:ring-[var(--accent)] cursor-pointer"
                >
                  <Plus className="h-4 w-4" strokeWidth={1.75} />
                </button>
              </DropdownMenuTrigger>
              <DropdownMenuContent align="end" onCloseAutoFocus={(e) => e.preventDefault()}>
                {ALL_KINDS.map((kind) => (
                  <DropdownMenuItem
                    key={kind}
                    onSelect={() => onCreateDocument(folderPath, kind)}
                  >
                    <ContentKindIcon kind={kind} className="h-4 w-4 shrink-0 text-[var(--sidebar-icon)]" />
                    <span>{t(`common:contentKinds.${kind}`, { defaultValue: CONTENT_KIND_META[kind].label })}</span>
                  </DropdownMenuItem>
                ))}
                <DropdownMenuItem onSelect={() => onCreateFolder(folderPath)}>
                  <FolderPlus className="h-4 w-4 shrink-0 text-[var(--sidebar-icon)]" />
                  <span>{t('shell:folderBrowser.subfolder')}</span>
                </DropdownMenuItem>
              </DropdownMenuContent>
            </DropdownMenu>

            {/* 更多操作 */}
            <DropdownMenu>
              <DropdownMenuTrigger asChild>
                <button
                  type="button"
                  title={t('shell:app.moreActions')}
                  aria-label={t('shell:app.moreActions')}
                  className="flex h-7 w-7 items-center justify-center rounded-md text-[var(--sidebar-icon)] outline-none transition-colors hover:bg-[var(--bg-hover)] data-[state=open]:bg-[var(--bg-hover)] focus-visible:ring-1 focus-visible:ring-[var(--accent)] cursor-pointer"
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
                  onSelect={(e) => {
                    e.preventDefault();
                    handleToggleShowContent();
                  }}
                  className="justify-between gap-3"
                >
                  <span>{t('shell:folderBrowser.showSubfolderContent')}</span>
                  <span
                    aria-hidden="true"
                    className={`relative inline-flex h-[18px] w-8 shrink-0 items-center rounded-full transition-colors ${
                      showContent ? 'bg-[var(--accent)]' : 'bg-[var(--bg-active)]'
                    }`}
                  >
                    <span
                      className={`inline-block h-3.5 w-3.5 rounded-full bg-white shadow-xs transition-transform ${
                        showContent ? 'translate-x-[15px]' : 'translate-x-[2px]'
                      }`}
                    />
                  </span>
                </DropdownMenuItem>
              </DropdownMenuContent>
            </DropdownMenu>
          </div>
        </div>
      </header>

      {/* 内容展示区（顶部留白让内容初始落在悬浮工具栏下方，滚动时在顶部边缘轻柔淡出） */}
      <div
        ref={contentContainerRef}
        className="sedge-scroll min-h-0 flex-1 overflow-y-auto px-6 pt-[54px] pb-6"
      >
        {!hasVisibleItems ? (
          <div className="flex h-full min-h-[260px] flex-col items-center justify-center text-center select-none">
            <img
              src={resolvedAppColorScheme === 'dark' ? emptyFolderDarkImg : emptyFolderLightImg}
              alt={t('shell:folderBrowser.emptyFolderAlt')}
              draggable={false}
              className="pointer-events-none mb-4 h-auto w-36 object-contain"
            />
            <p className="text-sm text-[var(--fg-muted)]">
              {filterQuery.trim()
                ? t('shell:folderBrowser.noMatchingItems')
                : t('shell:folderBrowser.emptyFolderText')}
            </p>
          </div>
        ) : (
          <div className="space-y-6">
            {(() => {
              const renderGroupHeader = (label: string, count: number) => (
                <div className="mb-3 flex items-center gap-1.5 text-xs font-medium text-[var(--fg-muted)]">
                  <span>
                    {label}（{count}）
                  </span>
                </div>
              );

              const renderGridSection = (list: WorkspaceNode[]) => {
                const shouldVirtualize = list.length > 80;
                const cols = Math.max(1, masonryCols);
                const cardWidth = Math.max(
                  CARD_MIN_WIDTH,
                  (scrollMetrics.innerWidth - CARD_GAP * Math.max(0, cols - 1)) / cols
                );
                const rowHeight = Math.max(200, Math.round((cardWidth * 4) / 3) + CARD_GAP);
                const totalRows = Math.ceil(list.length / cols);
                let startRow = 0;
                let endRow = totalRows;
                let topPad = 0;
                let bottomPad = 0;
                if (shouldVirtualize) {
                  startRow = Math.max(0, Math.floor(scrollMetrics.scrollTop / rowHeight) - 3);
                  const visibleRows = Math.max(
                    4,
                    Math.ceil((scrollMetrics.viewportHeight || 720) / rowHeight) + 6
                  );
                  endRow = Math.min(totalRows, startRow + visibleRows);
                  topPad = startRow * rowHeight;
                  bottomPad = Math.max(0, (totalRows - endRow) * rowHeight);
                }
                const visibleSlice = shouldVirtualize
                  ? list.slice(startRow * cols, endRow * cols)
                  : list;

                return (
                  <div
                    style={
                      shouldVirtualize ? { paddingTop: topPad, paddingBottom: bottomPad } : undefined
                    }
                  >
                    <div className="grid grid-cols-[repeat(auto-fill,minmax(196px,1fr))] items-start gap-5">
                      {visibleSlice.map((item) => {
                        const isFolder = item.nodeType === 'folder';
                        const displayName = formatAutoUntitledDisplayName(item.name, item.relativePath);
                        const preview = previews[item.relativePath];
                        const childList = item.children ?? [];

                        if (isFolder) {
                          const folderPreviewDocs =
                            subfolderPreviewDocsMap.get(item.relativePath) ?? [];
                          const folderDocPreviews = folderPreviewDocs.map(
                            (doc) => previews[doc.relativePath]
                          );
                          return (
                            <SubfolderGlassCard
                              key={item.relativePath}
                              folder={item}
                              displayName={displayName}
                              itemCount={childList.length}
                              previewDocs={folderPreviewDocs}
                              docPreviews={folderDocPreviews}
                              isDark={resolvedAppColorScheme === 'dark'}
                              shouldRenderPreviews={activePreviewSubfolderSet.has(item.relativePath)}
                              onVisibilityChange={handleSubfolderVisibilityChange}
                              scrollRootRef={contentContainerRef}
                              renderNodeIcon={renderNodeIcon}
                              renderPreviewBody={renderDocumentPreviewBody}
                              onSelect={onSelectFolder}
                            />
                          );
                        }

                        return (
                          <button
                            key={item.relativePath}
                            type="button"
                            onClick={() => onOpenDocument(item)}
                            className="group relative flex aspect-[3/4] w-full flex-col overflow-hidden rounded-xl border border-[var(--border-subtle)] bg-[var(--bg-elevated)] text-left shadow-[0_1px_2px_rgba(0,0,0,0.03)] transition-[transform,border-color,box-shadow] hover:-translate-y-0.5 hover:border-[var(--border-strong,var(--border-default))] hover:shadow-md outline-none focus-visible:ring-1 focus-visible:ring-[var(--accent)] cursor-pointer"
                          >
                            <div className="relative flex min-h-0 flex-1 flex-col overflow-hidden px-4 pt-4 pb-5">
                              <h3 className="truncate text-[15px] font-semibold leading-snug tracking-tight text-[var(--fg-primary)]">
                                {displayName}
                              </h3>

                              <div className="mt-2.5 min-h-0 flex-1 overflow-hidden">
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
                  </div>
                );
              };

              const renderMasonrySection = (list: WorkspaceNode[]) => {
                const cols: Array<Array<{ item: WorkspaceNode; height: number }>> = Array.from(
                  { length: masonryCols },
                  () => []
                );
                const colHeights = new Array<number>(masonryCols).fill(0);

                list.forEach((item, idx) => {
                  const height = item.nodeType === 'folder' ? 168 : getMasonryCardHeight(idx);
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
                            const folderPreviewDocs =
                              subfolderPreviewDocsMap.get(item.relativePath) ?? [];
                            const folderDocPreviews = folderPreviewDocs.map(
                              (doc) => previews[doc.relativePath]
                            );
                            return (
                              <SubfolderGlassCard
                                key={item.relativePath}
                                folder={item}
                                displayName={displayName}
                                itemCount={childList.length}
                                previewDocs={folderPreviewDocs}
                                docPreviews={folderDocPreviews}
                                isDark={resolvedAppColorScheme === 'dark'}
                                shouldRenderPreviews={activePreviewSubfolderSet.has(
                                  item.relativePath
                                )}
                                onVisibilityChange={handleSubfolderVisibilityChange}
                                scrollRootRef={contentContainerRef}
                                renderNodeIcon={renderNodeIcon}
                                renderPreviewBody={renderDocumentPreviewBody}
                                onSelect={onSelectFolder}
                              />
                            );
                          }

                          return (
                            <button
                              key={item.relativePath}
                              type="button"
                              style={{
                                height: `${height}px`,
                                contentVisibility: 'auto',
                                containIntrinsicSize: `200px ${height}px`,
                              }}
                              onClick={() => onOpenDocument(item)}
                              className="group relative flex w-full flex-col overflow-hidden rounded-xl border border-[var(--border-subtle)] bg-[var(--bg-elevated)] text-left shadow-[0_1px_2px_rgba(0,0,0,0.03)] transition-[transform,border-color,box-shadow] hover:-translate-y-0.5 hover:border-[var(--border-strong,var(--border-default))] hover:shadow-md outline-none focus-visible:ring-1 focus-visible:ring-[var(--accent)] cursor-pointer"
                            >
                              <div className="relative flex min-h-0 flex-1 flex-col overflow-hidden px-4 pt-4 pb-5">
                                <h3 className="truncate text-[15px] font-semibold leading-snug tracking-tight text-[var(--fg-primary)]">
                                  {displayName}
                                </h3>

                                <div className="mt-2.5 min-h-0 flex-1 overflow-hidden">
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
              };

              const renderSortColumnHeader = (
                label: string,
                mode: Exclude<TreeSortMode, 'manual'>,
                align: 'left' | 'right' = 'left'
              ) => {
                const isActive = activeSortPolicy.mode === mode;
                const Icon = activeSortPolicy.direction === 'desc' ? ArrowDown : ArrowUp;
                return (
                  <button
                    type="button"
                    onClick={() => handleToggleColumnSort(mode)}
                    className={`inline-flex items-center gap-1 transition-colors hover:text-[var(--fg-primary)] cursor-pointer ${
                      align === 'right' ? 'justify-end' : 'justify-start'
                    } ${isActive ? 'text-[var(--fg-primary)]' : ''}`}
                  >
                    <span>{label}</span>
                    {isActive && <Icon className="h-3 w-3 shrink-0 text-[var(--accent)]" />}
                  </button>
                );
              };

              const renderListSection = (list: WorkspaceNode[]) => {
                const LIST_ROW_HEIGHT = 40;
                const shouldVirtualize = list.length > 80;
                let startIdx = 0;
                let endIdx = list.length;
                let topPad = 0;
                let bottomPad = 0;
                if (shouldVirtualize) {
                  startIdx = Math.max(0, Math.floor(scrollMetrics.scrollTop / LIST_ROW_HEIGHT) - 10);
                  const visibleCount = Math.max(
                    20,
                    Math.ceil((scrollMetrics.viewportHeight || 720) / LIST_ROW_HEIGHT) + 20
                  );
                  endIdx = Math.min(list.length, startIdx + visibleCount);
                  topPad = startIdx * LIST_ROW_HEIGHT;
                  bottomPad = Math.max(0, (list.length - endIdx) * LIST_ROW_HEIGHT);
                }
                const visibleList = shouldVirtualize ? list.slice(startIdx, endIdx) : list;
                return (
                  <div className="overflow-hidden rounded-xl border border-[var(--border-subtle)] bg-[var(--bg-elevated)]">
                    <div className="grid grid-cols-[minmax(0,1fr)_96px_116px_116px] items-center gap-3 border-b border-[var(--border-subtle)] px-4 py-2 text-[11px] font-medium text-[var(--fg-muted)]">
                      {renderSortColumnHeader(t('shell:folderBrowser.colName'), 'name', 'left')}
                      {renderSortColumnHeader(t('shell:folderBrowser.colType'), 'kind', 'left')}
                      {renderSortColumnHeader(t('shell:folderBrowser.colCreated'), 'created', 'right')}
                      {renderSortColumnHeader(t('shell:folderBrowser.colUpdated'), 'updated', 'right')}
                    </div>
                    <div
                      className="divide-y divide-[var(--border-subtle)]/70"
                      style={
                        shouldVirtualize
                          ? { paddingTop: topPad, paddingBottom: bottomPad }
                          : undefined
                      }
                    >
                      {visibleList.map((item) => {
                        const isFolder = item.nodeType === 'folder';
                        const displayName = formatAutoUntitledDisplayName(item.name, item.relativePath);
                        const kindLabel = isFolder
                          ? t('common:contentKinds.folder')
                          : item.contentKind
                            ? t(`common:contentKinds.${item.contentKind}`, {
                                defaultValue: CONTENT_KIND_META[item.contentKind].shortLabel,
                              })
                            : t('common:contentKinds.document');

                        return (
                          <button
                            key={item.relativePath}
                            type="button"
                            onClick={() =>
                              isFolder ? onSelectFolder(item.relativePath) : onOpenDocument(item)
                            }
                            className="grid w-full grid-cols-[minmax(0,1fr)_96px_116px_116px] items-center gap-3 px-4 py-2.5 text-left text-sm transition-colors hover:bg-[var(--bg-hover)] outline-none focus-visible:bg-[var(--bg-hover)] cursor-pointer"
                          >
                            <span className="flex min-w-0 items-center gap-2.5">
                              {renderNodeIcon(item)}
                              <span className="truncate font-medium text-[var(--fg-primary)]">
                                {displayName}
                              </span>
                            </span>
                            <span className="truncate text-xs text-[var(--fg-muted)]">{kindLabel}</span>
                            <span className="truncate text-right text-xs tabular-nums text-[var(--fg-muted)]">
                              {formatRelativeTime(item.createdAtMs)}
                            </span>
                            <span className="truncate text-right text-xs tabular-nums text-[var(--fg-muted)]">
                              {formatRelativeTime(item.updatedAtMs)}
                            </span>
                          </button>
                        );
                      })}
                    </div>
                  </div>
                );
              };

              const renderSectionBody = (list: WorkspaceNode[]) => {
                if (viewMode === 'grid') return renderGridSection(list);
                if (viewMode === 'masonry') return renderMasonrySection(list);
                return renderListSection(list);
              };

              if (!showContent) {
                return renderSectionBody(subfolders);
              }

              if (shouldMixFoldersAndDocs) {
                return renderSectionBody(items);
              }

              return (
                <>
                  {subfolders.length > 0 && (
                    <section>
                      {renderGroupHeader(t('shell:folderBrowser.groupSubfolders'), subfolders.length)}
                      {renderSectionBody(subfolders)}
                    </section>
                  )}
                  {docs.length > 0 && (
                    <section>
                      {renderGroupHeader(t('shell:folderBrowser.groupContent'), docs.length)}
                      {renderSectionBody(docs)}
                    </section>
                  )}
                </>
              );
            })()}
          </div>
        )}
      </div>
    </div>
  );
};
