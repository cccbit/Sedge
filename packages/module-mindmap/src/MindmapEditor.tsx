import React, { useCallback, useEffect, useLayoutEffect, useMemo, useRef, useState } from 'react';
import {
  Background,
  BackgroundVariant,
  MiniMap,
  ReactFlow,
  ReactFlowProvider,
  SelectionMode,
  useReactFlow,
  useUpdateNodeInternals,
  type Edge,
  type Node,
  type NodeChange,
} from '@xyflow/react';
import '@xyflow/react/dist/style.css';
import {
  ArrowLeft,
  ChevronRight,
  Copy,
  Download,
  FileText,
  Focus,
  Hand,
  Image as ImageIcon,
  Keyboard,
  Lock,
  Map as MapIcon,
  MoreHorizontal,
  Palette,
  Presentation,
  Printer,
  Redo2,
  Search,
  Spline,
  Undo2,
  Upload,
  ZoomIn,
  ZoomOut,
} from 'lucide-react';
import { readClipboardText } from '@sedge/core';
import { useTranslation } from '@sedge/i18n';
import { MindmapBottomBar } from './components/MindmapBottomBar';
import { MindmapContextMenu } from './components/MindmapContextMenu';
import { MindmapIoDialog, type IoModalMode } from './components/MindmapIoDialog';
import {
  MindmapNodeCard,
  type CustomNodeData,
  type MindmapNodeCallbacks,
} from './components/MindmapNodeCard';
import { MindmapOutlineView } from './components/MindmapOutlineView';
import { MindmapPresentationModal } from './components/MindmapPresentationModal';
import {
  computeDefaultRelationControls,
  intersectRayWithRect,
  MindmapBoundaryNode,
  MindmapBranchEdge,
  MindmapRelationEdge,
  MindmapSummaryNode,
  MindmapTreeEdge,
  type BoundaryNodeData,
  type RelationEdgeCallbacks,
  type RelationEdgeData,
  type SummaryNodeData,
} from './components/MindmapOverlays';
import { MindmapSearchBar } from './components/MindmapSearchBar';
import { MindmapShortcutDialog } from './components/MindmapShortcutDialog';
import { MindmapThemePanel } from './components/MindmapThemePanel';
import { MindmapViewSwitcher } from './components/MindmapViewSwitcher';
import {
  buildMindmapSvg,
  copySvgAsPngToClipboard,
  printMindmapSvgAsPdf,
} from './export-media';
import { MindmapHistoryStack } from './history';
import {
  clipboardTreesToPlainText,
  freemindToMindmap,
  markdownOutlineToMindmap,
  mindmapToOpml,
  opmlToMindmap,
  parsePlainTextToClipboardTrees,
  xmindJsonToMindmap,
} from './io';
import {
  computeMindmapLayout,
  findDirectionalNeighbor,
  type LayoutedMindmapNode,
  type MeasuredSize,
} from './layout';
import { toggleMarkerInList } from './markers';
import {
  addChildNode,
  addRelation,
  addSiblingNode,
  addSummary,
  buildParentMap,
  countHiddenDescendants,
  createMindmapId,
  deleteNodes,
  deleteRelation,
  deleteSingleNode,
  deleteSubtree,
  deleteSummary,
  duplicateNodeSubtree,
  expandToLevel,
  findParentId,
  getMindmapColorPreset,
  getSubtreeTaskProgress,
  insertClipboardTrees,
  insertParentNode,
  isDescendantOf,
  parseMindmapDocument,
  reparentNode,
  reorderSibling,
  serializeMindmapDocument,
  serializeSubtreeToClipboard,
  toggleBoundary,
  toggleCollapse,
  toggleNodeTask,
  toggleNodeTaskEnabled,
  updateNode,
  updateRelation,
  updateSummary,
  updateSummaryStyle,
  type MindmapClipboardTree,
} from './model';
import type { MindmapDocumentV1, MindmapEdgeStyle, MindmapNodeStyle } from './types';

export interface MindmapDocSuggestion {
  readonly relativePath: string;
  readonly title: string;
}

export type MindmapToolbarActionType =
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

export interface MindmapToolbarActionRequest {
  readonly type: MindmapToolbarActionType;
  readonly token: number;
}

export interface MindmapToolbarState {
  readonly canUndo: boolean;
  readonly canRedo: boolean;
  readonly readOnly: boolean;
  readonly searchExpanded: boolean;
  readonly themePanelOpen: boolean;
  readonly minimapOpen: boolean;
  readonly viewMode: 'map' | 'outline';
}

export interface MindmapEditorProps {
  readonly relativePath: string;
  readonly rawContent: string;
  readonly contentRevision: number;
  readonly colorScheme: 'light' | 'dark';
  readonly linkSuggestions?: readonly MindmapDocSuggestion[];
  readonly locked?: boolean;
  /** 宿主顶部栏接管搜索/撤销/重做/更多操作时设为 true */
  readonly hideTopRightToolbar?: boolean;
  readonly toolbarActionRequest?: MindmapToolbarActionRequest | null;
  readonly onToolbarStateChange?: (state: MindmapToolbarState) => void;
  readonly onChange: (nextJson: string) => void;
  readonly onOpenLink?: (targetPath: string) => void;
  /** 宿主提供自定义导出保存（如桌面端走原生保存对话框）；未提供时回退为浏览器下载 */
  readonly onSaveExport?: (payload: {
    readonly fileName: string;
    readonly ext: 'opml' | 'md';
    readonly content: string;
  }) => Promise<void> | void;
  /** 宿主提供窗口系统级全屏查询与切换能力（未提供时演示模式自动回退到浏览器 Fullscreen API） */
  readonly getWindowFullscreen?: () => Promise<boolean>;
  readonly setWindowFullscreen?: (fullscreen: boolean) => Promise<void>;
}

const HIGHLIGHT_SHORTCUT_MAP: Readonly<Record<string, string | undefined>> = {
  r: '#FECACA',
  y: '#FDE68A',
  p: '#FBCFE8',
  b: '#BFDBFE',
  c: '#99F6E4',
  o: '#D9F99D',
  g: undefined,
};

const NODE_TYPES = {
  mindmapNode: MindmapNodeCard,
  mindmapBoundary: MindmapBoundaryNode,
  mindmapSummary: MindmapSummaryNode,
};

const EDGE_TYPES = {
  mindmapRelation: MindmapRelationEdge,
  mindmapTree: MindmapTreeEdge,
  mindmapBranch: MindmapBranchEdge,
};

const MindmapInner: React.FC<MindmapEditorProps> = ({
  relativePath,
  rawContent,
  contentRevision,
  colorScheme,
  linkSuggestions = [],
  locked = false,
  hideTopRightToolbar = false,
  toolbarActionRequest = null,
  onToolbarStateChange,
  onChange,
  onOpenLink,
  onSaveExport,
  getWindowFullscreen,
  setWindowFullscreen,
}) => {
  const { t } = useTranslation('mindmap');
  const isDark = colorScheme === 'dark';
  const { fitView, getViewport, setCenter, zoomIn, zoomOut, zoomTo } = useReactFlow();
  const updateNodeInternals = useUpdateNodeInternals();
  const historyRef = useRef<MindmapHistoryStack>(new MindmapHistoryStack(100));
  const lastEmittedRef = useRef<string>('');
  const lastPathRef = useRef<string>(relativePath);
  const containerRef = useRef<HTMLDivElement | null>(null);
  const flowWrapperRef = useRef<HTMLDivElement | null>(null);
  const imeProxyRef = useRef<HTMLTextAreaElement | null>(null);
  const imeComposingRef = useRef(false);

  const initialParsed = useMemo(() => parseMindmapDocument(rawContent), []);
  const [doc, setDoc] = useState<MindmapDocumentV1>(() => initialParsed.document);
  const docRef = useRef<MindmapDocumentV1>(doc);
  docRef.current = doc;

  const [readOnlyReason, setReadOnlyReason] = useState<string | undefined>(
    () => initialParsed.readOnlyReason
  );
  const isReadOnly = Boolean(readOnlyReason || locked);

  const [viewMode, setViewMode] = useState<'map' | 'outline'>('map');
  const viewModeRef = useRef<'map' | 'outline'>('map');
  viewModeRef.current = viewMode;
  const [focusRootId, setFocusRootId] = useState<string | undefined>(undefined);
  const [selectedId, setSelectedId] = useState<string>(() => initialParsed.document.rootId);
  const [hasActiveSelection, setHasActiveSelection] = useState(false);
  const hasActiveSelectionRef = useRef(false);
  hasActiveSelectionRef.current = hasActiveSelection;
  const [multiSelectedIds, setMultiSelectedIds] = useState<Set<string>>(() => new Set());
  const [editingId, setEditingId] = useState<string | null>(null);
  const editingIdRef = useRef<string | null>(null);
  editingIdRef.current = editingId;
  const [editingDraft, setEditingDraft] = useState<string>('');
  const [editingNoteId, setEditingNoteId] = useState<string | null>(null);
  const editingNoteIdRef = useRef<string | null>(null);
  editingNoteIdRef.current = editingNoteId;
  const [measuredSizes, setMeasuredSizes] = useState<Record<string, MeasuredSize>>({});
  const rawMeasuredRef = useRef<Record<string, MeasuredSize>>({});
  const [fallbackMenuOpen, setFallbackMenuOpen] = useState(false);
  const [fallbackExportOpen, setFallbackExportOpen] = useState(false);
  const [fallbackExpandMenuOpen, setFallbackExpandMenuOpen] = useState(false);
  const lastActionTokenRef = useRef<number>(0);
  const [dropIntent, setDropIntent] = useState<{
    targetId: string;
    zone: 'before' | 'child' | 'after';
  } | null>(null);
  const [relationSourceId, setRelationSourceId] = useState<string | null>(null);
  const [relationCursorPos, setRelationCursorPos] = useState<{ x: number; y: number } | null>(null);
  const [hoveredRelationTargetId, setHoveredRelationTargetId] = useState<string | null>(null);
  const [selectedRelationId, setSelectedRelationId] = useState<string | null>(null);
  const selectedRelationIdRef = useRef<string | null>(null);
  selectedRelationIdRef.current = selectedRelationId;
  const [selectedSummaryId, setSelectedSummaryId] = useState<string | null>(null);
  const selectedSummaryIdRef = useRef<string | null>(null);
  selectedSummaryIdRef.current = selectedSummaryId;
  const editingTargetKindRef = useRef<'node' | 'summary'>('node');
  const [selectionSwitchTick, setSelectionSwitchTick] = useState(0);
  const [contextMenu, setContextMenu] = useState<{
    nodeId: string;
    x: number;
    y: number;
  } | null>(null);
  const [showThemePanel, setShowThemePanel] = useState(false);
  const [showShortcuts, setShowShortcuts] = useState(false);
  const [showPresentation, setShowPresentation] = useState(false);
  const [showSearch, setShowSearch] = useState(false);
  const [minimapOpen, setMinimapOpen] = useState(false);
  const [handPanMode, setHandPanMode] = useState(false);
  const [zoomLevel, setZoomLevel] = useState(1);
  const [zoomMenuOpen, setZoomMenuOpen] = useState(false);
  const [stageWidth, setStageWidth] = useState(1200);
  const zoomMenuCloseTimerRef = useRef<number | null>(null);
  const pendingInitialFitRef = useRef<boolean>(true);
  const lastFitSizeRef = useRef<{ w: number; h: number } | null>(null);

  useEffect(() => {
    const el = containerRef.current;
    if (!el || typeof ResizeObserver === 'undefined') return;
    let rafId: number | null = null;
    const scheduleAutoFitIfNeeded = (w: number, h: number) => {
      if (!pendingInitialFitRef.current || w < 120 || h < 120) return;
      const last = lastFitSizeRef.current;
      // 仅在首次拿到有效尺寸，或容器在用户操作前明显变大（如从隐藏/小窗展开）时重新居中适配
      if (last && w <= last.w + 40 && h <= last.h + 40) return;
      lastFitSizeRef.current = { w, h };
      if (rafId !== null) window.cancelAnimationFrame(rafId);
      rafId = window.requestAnimationFrame(() => {
        rafId = null;
        if (!pendingInitialFitRef.current) return;
        void fitView({ padding: 0.28, maxZoom: 1 });
      });
    };
    const ro = new ResizeObserver((entries) => {
      const rect = entries[0]?.contentRect;
      const w = rect?.width;
      const h = rect?.height;
      if (typeof w === 'number' && w > 0) setStageWidth(Math.round(w));
      if (typeof w === 'number' && typeof h === 'number') {
        scheduleAutoFitIfNeeded(w, h);
      }
    });
    ro.observe(el);
    const initialRect = el.getBoundingClientRect();
    setStageWidth(Math.round(initialRect.width) || 1200);
    scheduleAutoFitIfNeeded(initialRect.width, initialRect.height);
    return () => {
      if (rafId !== null) window.cancelAnimationFrame(rafId);
      ro.disconnect();
    };
  }, [fitView]);

  const isCompactZoom = stageWidth < 760;
  const reservedZoomW = isCompactZoom ? 112 : 204;

  const openZoomMenuByHover = () => {
    if (zoomMenuCloseTimerRef.current !== null) {
      window.clearTimeout(zoomMenuCloseTimerRef.current);
      zoomMenuCloseTimerRef.current = null;
    }
    setZoomMenuOpen(true);
  };

  const scheduleZoomMenuClose = () => {
    if (zoomMenuCloseTimerRef.current !== null) {
      window.clearTimeout(zoomMenuCloseTimerRef.current);
    }
    zoomMenuCloseTimerRef.current = window.setTimeout(() => {
      setZoomMenuOpen(false);
      zoomMenuCloseTimerRef.current = null;
    }, 150);
  };
  const [searchQuery, setSearchQuery] = useState('');
  const [debouncedSearchQuery, setDebouncedSearchQuery] = useState('');
  const [replaceText, setReplaceText] = useState('');
  const [searchIdx, setSearchIdx] = useState(0);

  useEffect(() => {
    const trimmed = searchQuery.trim();
    if (!trimmed) {
      setDebouncedSearchQuery('');
      return;
    }
    const timer = window.setTimeout(() => {
      setDebouncedSearchQuery(searchQuery);
    }, 80);
    return () => window.clearTimeout(timer);
  }, [searchQuery]);

  const onChangeRef = useRef(onChange);
  onChangeRef.current = onChange;
  const pendingEmitDocRef = useRef<MindmapDocumentV1 | null>(null);
  const emitTimerRef = useRef<number | null>(null);

  const flushPendingEmit = useCallback(() => {
    if (emitTimerRef.current !== null) {
      window.clearTimeout(emitTimerRef.current);
      emitTimerRef.current = null;
    }
    const pending = pendingEmitDocRef.current;
    if (!pending) return;
    pendingEmitDocRef.current = null;
    const serialized = serializeMindmapDocument(pending);
    lastEmittedRef.current = serialized;
    onChangeRef.current(serialized);
  }, []);

  useEffect(() => {
    return () => {
      flushPendingEmit();
    };
  }, [flushPendingEmit]);

  const [ioModal, setIoModal] = useState<{
    open: boolean;
    mode: IoModalMode;
    text: string;
  }>({ open: false, mode: 'export-opml', text: '' });
  const [historyTick, setHistoryTick] = useState(0);

  const clipboardRef = useRef<{
    trees: MindmapClipboardTree[];
    plainText: string;
  } | null>(null);

  useEffect(() => {
    const pathChanged = lastPathRef.current !== relativePath;
    if (pathChanged) {
      flushPendingEmit();
    }
    lastPathRef.current = relativePath;
    if (!pathChanged && rawContent === lastEmittedRef.current) return;
    if (!pathChanged && pendingEmitDocRef.current) {
      // 仍有未落盘的本地编辑，不让旧 rawContent 覆盖
      return;
    }
    const parsed = parseMindmapDocument(rawContent);
    docRef.current = parsed.document;
    setDoc(parsed.document);
    setReadOnlyReason(parsed.readOnlyReason);
    setSelectedId(parsed.document.rootId);
    setMultiSelectedIds(new Set());
    setEditingId(null);
    setEditingDraft('');
    setEditingNoteId(null);
    if (imeProxyRef.current) imeProxyRef.current.value = '';
    imeComposingRef.current = false;
    setFocusRootId(undefined);
    setRelationSourceId(null);
    setRelationCursorPos(null);
    setHoveredRelationTargetId(null);
    setSelectedRelationId(null);
    setSelectedSummaryId(null);
    editingTargetKindRef.current = 'node';
    rawMeasuredRef.current = {};
    setMeasuredSizes({});
    historyRef.current.clear();
    setHistoryTick((t) => t + 1);
    if (pathChanged) {
      pendingInitialFitRef.current = true;
      lastFitSizeRef.current = null;
      setTimeout(() => {
        if (!pendingInitialFitRef.current) return;
        const rect = containerRef.current?.getBoundingClientRect();
        if (!rect || rect.width < 120 || rect.height < 120) return;
        lastFitSizeRef.current = { w: rect.width, h: rect.height };
        void fitView({ padding: 0.28, maxZoom: 1 });
      }, 60);
    }
  }, [relativePath, contentRevision, rawContent]);

  const emitChange = useCallback((nextDoc: MindmapDocumentV1) => {
    pendingEmitDocRef.current = nextDoc;
    if (emitTimerRef.current !== null) {
      window.clearTimeout(emitTimerRef.current);
    }
    emitTimerRef.current = window.setTimeout(() => {
      emitTimerRef.current = null;
      const pending = pendingEmitDocRef.current;
      if (!pending) return;
      pendingEmitDocRef.current = null;
      const serialized = serializeMindmapDocument(pending);
      lastEmittedRef.current = serialized;
      onChangeRef.current(serialized);
    }, 150);
  }, []);

  // 打开或加载思维导图文件时，将文件内保存的 icon 同步至侧边栏与标签页
  useEffect(() => {
    if (!relativePath || typeof window === 'undefined') return;
    window.dispatchEvent(
      new CustomEvent('sedge:doc-icon-changed', {
        detail: { relativePath, icon: doc.icon ?? '', source: 'editor' },
      })
    );
  }, [relativePath, doc.icon]);

  // 监听来自左侧栏的图标修改
  useEffect(() => {
    if (typeof window === 'undefined') return;
    const onSidebarIconChanged = (e: Event) => {
      const detail = (
        e as CustomEvent<{ relativePath?: string; icon?: string; source?: string }>
      ).detail;
      if (detail?.source !== 'sidebar') return;
      if (!detail.relativePath || detail.relativePath !== relativePath) return;
      if (readOnlyReason) return;
      const nextIcon = detail.icon?.trim() || undefined;
      const prev = docRef.current;
      if ((prev.icon || undefined) === nextIcon) return;
      const next: MindmapDocumentV1 = { ...prev };
      if (nextIcon) next.icon = nextIcon;
      else delete next.icon;
      docRef.current = next;
      setDoc(next);
      emitChange(next);
    };
    window.addEventListener('sedge:doc-icon-changed', onSidebarIconChanged);
    return () => window.removeEventListener('sedge:doc-icon-changed', onSidebarIconChanged);
  }, [relativePath, readOnlyReason, emitChange]);

  const selectedIdRef = useRef(selectedId);
  selectedIdRef.current = selectedId;

  const applyMutation = useCallback(
    (
      mutator: (prev: MindmapDocumentV1) => MindmapDocumentV1,
      options?: { recordHistory?: boolean; mergeKey?: string }
    ) => {
      if (isReadOnly) return;
      const prev = docRef.current;
      if (options?.recordHistory !== false) {
        historyRef.current.recordBeforeChange(prev, selectedIdRef.current, options?.mergeKey);
      }
      const next = mutator(prev);
      if (next === prev) return;
      docRef.current = next;
      setDoc(next);
      emitChange(next);
      setHistoryTick((t) => t + 1);
    },
    [emitChange, isReadOnly]
  );

  const handleUndo = useCallback(() => {
    if (isReadOnly) return;
    const prev = docRef.current;
    const snap = historyRef.current.undoWithState(prev, selectedIdRef.current);
    if (!snap) return;
    docRef.current = snap.doc;
    setDoc(snap.doc);
    if (snap.selectedId && snap.doc.nodes[snap.selectedId]) {
      setSelectedId(snap.selectedId);
    } else {
      setSelectedId(snap.doc.rootId);
    }
    setMultiSelectedIds(new Set());
    setEditingId(null);
    emitChange(snap.doc);
    setHistoryTick((t) => t + 1);
  }, [emitChange, isReadOnly]);

  const handleRedo = useCallback(() => {
    if (isReadOnly) return;
    const prev = docRef.current;
    const snap = historyRef.current.redoWithState(prev, selectedIdRef.current);
    if (!snap) return;
    docRef.current = snap.doc;
    setDoc(snap.doc);
    if (snap.selectedId && snap.doc.nodes[snap.selectedId]) {
      setSelectedId(snap.selectedId);
    }
    setMultiSelectedIds(new Set());
    setEditingId(null);
    emitChange(snap.doc);
    setHistoryTick((t) => t + 1);
  }, [emitChange, isReadOnly]);

  const parentMap = useMemo(() => buildParentMap(doc), [doc]);
  const effectiveFocusRoot =
    focusRootId && doc.nodes[focusRootId] ? focusRootId : undefined;
  const cachedLayoutRef = useRef<ReturnType<typeof computeMindmapLayout> | null>(null);
  const layoutResult = useMemo(() => {
    // 处于大纲视图时跳过后台全量 d3-flextree 布局计算；仅当几何相关字段变化且位于导图视图时重算
    if (viewMode === 'outline' && cachedLayoutRef.current) {
      return cachedLayoutRef.current;
    }
    const next = computeMindmapLayout(doc, measuredSizes, effectiveFocusRoot);
    cachedLayoutRef.current = next;
    return next;
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [
    doc.nodes,
    doc.rootId,
    doc.layout,
    doc.summaries,
    doc.boundaries,
    measuredSizes,
    effectiveFocusRoot,
    viewMode,
  ]);
  const layoutRef = useRef(layoutResult);
  layoutRef.current = layoutResult;

  // 单次 O(N) 自底向上计算全树待办进度，避免在 rfNodes 构建中对每个节点 O(N) 递归导致 O(N²)
  const subtreeTaskProgressMap = useMemo(() => {
    const map = new Map<string, { done: number; total: number }>();
    const visited = new Set<string>();
    const dfs = (id: string): { done: number; total: number } => {
      if (visited.has(id)) return map.get(id) ?? { done: 0, total: 0 };
      visited.add(id);
      const node = doc.nodes[id];
      if (!node) return { done: 0, total: 0 };
      let done = 0;
      let total = 0;
      for (const cid of node.childrenIds) {
        const child = doc.nodes[cid];
        if (!child) continue;
        if (child.task) {
          total += 1;
          if (child.task.checked) done += 1;
        }
        const sub = dfs(cid);
        done += sub.done;
        total += sub.total;
      }
      const res = { done, total };
      map.set(id, res);
      return res;
    };
    dfs(doc.rootId);
    return map;
  }, [doc.nodes, doc.rootId]);
  const preset = useMemo(() => getMindmapColorPreset(doc.colorPresetId), [doc.colorPresetId]);
  const mapCanvasBg =
    doc.canvasBg ??
    (isDark
      ? preset.isDarkSurface
        ? preset.canvasBg ?? '#0F172A'
        : '#0F172A'
      : preset.canvasBg ?? '#FFFFFF');
  const isCustomDarkBg = useMemo(() => {
    const hex = mapCanvasBg.trim();
    if (!/^#[0-9a-fA-F]{6}$/.test(hex)) return false;
    const r = parseInt(hex.slice(1, 3), 16);
    const g = parseInt(hex.slice(3, 5), 16);
    const b = parseInt(hex.slice(5, 7), 16);
    return 0.299 * r + 0.587 * g + 0.114 * b < 120;
  }, [mapCanvasBg]);
  const effectiveMapDark = doc.canvasBg ? isCustomDarkBg : isDark || Boolean(preset.isDarkSurface);

  /**
   * 当新建、导航或搜索跳转到屏幕外节点时，平滑移动视口使其可见
   */
  const ensureNodeVisible = useCallback(
    (nodeId: string, forceCenter = false) => {
      if (viewMode !== 'map') return;
      requestAnimationFrame(() => {
        const ln = layoutRef.current.nodeMap.get(nodeId);
        const wrapper = flowWrapperRef.current;
        if (!ln || !wrapper) return;
        const rect = wrapper.getBoundingClientRect();
        const vp = getViewport();
        const screenX = ln.x * vp.zoom + vp.x;
        const screenY = ln.y * vp.zoom + vp.y;
        const screenW = ln.width * vp.zoom;
        const screenH = ln.height * vp.zoom;
        const margin = 64;
        const isOutside =
          screenX < margin ||
          screenY < margin ||
          screenX + screenW > rect.width - margin ||
          screenY + screenH > rect.height - margin;
        if (forceCenter || isOutside) {
          void setCenter(ln.x + ln.width / 2, ln.y + ln.height / 2, {
            zoom: vp.zoom,
            duration: 200,
          });
        }
      });
    },
    [getViewport, setCenter, viewMode]
  );

  const pendingMeasuredRef = useRef<Record<string, MeasuredSize>>({});
  const measuredRafRef = useRef<number | null>(null);

  useEffect(() => {
    return () => {
      if (measuredRafRef.current !== null) {
        cancelAnimationFrame(measuredRafRef.current);
        measuredRafRef.current = null;
      }
    };
  }, []);

  /**
   * 监听 ReactFlow 真实 DOM 尺寸回填与框选（select）状态同步
   */
  const handleNodesChange = useCallback((changes: NodeChange[]) => {
    let hasUpdates = false;
    const selectAdded: string[] = [];
    const selectRemoved: string[] = [];
    let hasSelectChange = false;

    for (const ch of changes) {
      if (ch.type === 'dimensions' && ch.dimensions && ch.dimensions.width > 0 && ch.dimensions.height > 0) {
        if (ch.id.startsWith('bnd-') || ch.id.startsWith('sum-')) continue;
        // 同步缓存 ReactFlow 真实测量尺寸并回传给 rfNodes.measured，
        // 防止 adoptUserNodes 因 userNode.measured 缺失而清空 handleBounds 导致全部连线闪动一帧
        rawMeasuredRef.current[ch.id] = {
          width: ch.dimensions.width,
          height: ch.dimensions.height,
        };
        // 正在编辑中的节点暂不触发重布局，避免打字期间焦点抖动
        if (ch.id === editingIdRef.current || ch.id === editingNoteIdRef.current) continue;
        const nextW = Math.ceil(ch.dimensions.width);
        const nextH = Math.ceil(ch.dimensions.height);
        pendingMeasuredRef.current[ch.id] = { width: nextW, height: nextH };
        hasUpdates = true;
      } else if (ch.type === 'select') {
        if (ch.id.startsWith('bnd-') || ch.id.startsWith('sum-')) continue;
        hasSelectChange = true;
        if (ch.selected) selectAdded.push(ch.id);
        else selectRemoved.push(ch.id);
      }
    }

    if (hasSelectChange) {
      setMultiSelectedIds((prev) => {
        const next = new Set(prev);
        if (next.size === 0 && hasActiveSelectionRef.current && selectedIdRef.current) {
          next.add(selectedIdRef.current);
        }
        for (const id of selectRemoved) next.delete(id);
        for (const id of selectAdded) next.add(id);

        if (next.size > 1) {
          setSelectedId(selectAdded[0] ?? Array.from(next)[0]!);
          setHasActiveSelection(true);
          if (selectAdded.length > 0) setSelectionSwitchTick((t) => t + 1);
          return next;
        }
        if (next.size === 1) {
          const onlyId = Array.from(next)[0]!;
          setSelectedId(onlyId);
          setHasActiveSelection(true);
          if (selectAdded.length > 0) setSelectionSwitchTick((t) => t + 1);
          return next;
        }
        setHasActiveSelection(false);
        return new Set();
      });
    }

    if (!hasUpdates) return;
    if (measuredRafRef.current === null) {
      measuredRafRef.current = requestAnimationFrame(() => {
        measuredRafRef.current = null;
        const batch = pendingMeasuredRef.current;
        pendingMeasuredRef.current = {};
        if (Object.keys(batch).length === 0) return;
        setMeasuredSizes((prev) => {
          let changed = false;
          for (const [id, sz] of Object.entries(batch)) {
            const old = prev[id];
            if (
              !old ||
              Math.abs(old.width - sz.width) >= 2 ||
              Math.abs(old.height - sz.height) >= 1
            ) {
              changed = true;
              break;
            }
          }
          if (!changed) return prev;
          return { ...prev, ...batch };
        });
      });
    }
  }, []);

  // 搜索匹配节点集合（使用 80ms 防抖后的搜索词，消除大导图每键全树扫描）
  const searchMatches = useMemo(() => {
    const q = debouncedSearchQuery.trim().toLowerCase();
    if (!showSearch || !q) return [];
    const hits: string[] = [];
    for (const ln of layoutResult.nodes) {
      const n = ln.node;
      if (
        n.text.toLowerCase().includes(q) ||
        (n.note && n.note.toLowerCase().includes(q)) ||
        (n.tags && n.tags.some((t) => t.toLowerCase().includes(q)))
      ) {
        hits.push(n.id);
      }
    }
    return hits;
  }, [showSearch, debouncedSearchQuery, layoutResult.nodes]);

  const searchMatchSet = useMemo(() => new Set(searchMatches), [searchMatches]);
  const safeSearchIdx = searchMatches.length > 0 ? searchIdx % searchMatches.length : 0;
  const currentSearchMatchId = searchMatches[safeSearchIdx] ?? null;

  useEffect(() => {
    if (currentSearchMatchId) {
      setSelectedId(currentSearchMatchId);
      ensureNodeVisible(currentSearchMatchId, true);
    }
  }, [currentSearchMatchId, ensureNodeVisible]);

  const imeColorCacheRef = useRef<{ key: string; color: string } | null>(null);

  /**
   * 精确同步单例编辑框（imeProxyRef）的位置、尺寸与字体样式到目标节点的文字区域
   * （读写彻底分离 + 缓存 getComputedStyle + 直接读取镜像占位框高度，零强制同步回流）
   */
  const positionImeProxy = useCallback(
    (targetNodeId?: string, kind?: 'node' | 'summary') => {
      const proxy = imeProxyRef.current;
      const wrapper = flowWrapperRef.current;
      if (!proxy || !wrapper) return;
      const resolvedKind =
        kind ??
        (editingIdRef.current
          ? editingTargetKindRef.current
          : selectedSummaryIdRef.current
            ? 'summary'
            : 'node');
      const vp = getViewport();

      if (resolvedKind === 'summary') {
        const sid = targetNodeId ?? editingIdRef.current ?? selectedSummaryIdRef.current;
        if (!sid) return;
        const rawSummary = (docRef.current.summaries ?? []).find((s) => s.id === sid);
        const sumStyle = rawSummary?.style;
        const textBoxEl = wrapper.querySelector<HTMLElement>(`[data-summary-text-box="${sid}"]`);

        // 1) 集中读取阶段（零写交错）
        const colorKey = `summary:${sid}:${effectiveMapDark}:${sumStyle?.textColor ?? ''}`;
        let computedFg = '';
        if (imeColorCacheRef.current?.key === colorKey) {
          computedFg = imeColorCacheRef.current.color;
        } else if (textBoxEl) {
          computedFg = window.getComputedStyle(textBoxEl).color;
          imeColorCacheRef.current = { key: colorKey, color: computedFg };
        }
        const boxRect = textBoxEl ? textBoxEl.getBoundingClientRect() : null;
        const wrapRect = boxRect ? wrapper.getBoundingClientRect() : null;

        // 2) 集中写入阶段（直接使用镜像占位框高度，不触发 scrollHeight 回流）
        proxy.style.fontSize = `${12 * vp.zoom}px`;
        proxy.style.fontWeight = sumStyle?.bold ? '700' : '500';
        proxy.style.fontStyle = sumStyle?.italic ? 'italic' : 'normal';
        proxy.style.lineHeight = '1.375';
        proxy.style.textAlign = 'center';
        proxy.style.color = computedFg || sumStyle?.textColor || (effectiveMapDark ? '#F1F5F9' : '#0F172A');

        if (boxRect && wrapRect) {
          const targetW = Math.max(boxRect.width + 6, 36 * vp.zoom);
          const boxCenterX = boxRect.left - wrapRect.left + boxRect.width / 2;
          const neededH = Math.max(18, Math.ceil(boxRect.height) + 2);
          proxy.style.left = `${boxCenterX - targetW / 2}px`;
          proxy.style.top = `${boxRect.top - wrapRect.top}px`;
          proxy.style.width = `${targetW}px`;
          proxy.style.height = `${neededH}px`;
        }
        proxy.scrollTop = 0;
        proxy.scrollLeft = 0;
        return;
      }

      const nid = targetNodeId ?? editingIdRef.current ?? selectedIdRef.current;
      const ln = layoutRef.current.nodeMap.get(nid);
      if (!ln) return;
      const isRootNode = nid === docRef.current.rootId || nid === effectiveFocusRoot;
      const customStyle = ln.node.style;
      const baseFontSize = customStyle?.fontSize ?? (isRootNode ? 15 : ln.depth === 1 ? 13.5 : 13);
      const isBold = customStyle?.bold ?? false;
      const isItalic = customStyle?.italic ?? false;
      const isSolidPrimary =
        !isRootNode && ln.depth === 1 && Boolean(preset.fillPrimaryBranch) && customStyle?.shape !== 'underline';
      const fallbackFg =
        customStyle?.textColor ??
        (isRootNode
          ? preset.rootFg
          : isSolidPrimary && !customStyle?.fillColor
            ? '#FFFFFF'
            : preset.nodeFg ?? (effectiveMapDark ? '#F1F5F9' : '#0F172A'));
      const textBoxEl = wrapper.querySelector<HTMLElement>(`[data-node-text-box="${nid}"]`);

      // 1) 集中读取阶段
      const colorKey = `node:${nid}:${effectiveMapDark}:${customStyle?.textColor ?? ''}:${customStyle?.fillColor ?? ''}:${preset.rootFg}:${preset.nodeFg ?? ''}:${ln.depth}`;
      let computedFg = '';
      if (imeColorCacheRef.current?.key === colorKey) {
        computedFg = imeColorCacheRef.current.color;
      } else if (textBoxEl) {
        computedFg = window.getComputedStyle(textBoxEl).color;
        imeColorCacheRef.current = { key: colorKey, color: computedFg };
      }
      const boxRect = textBoxEl ? textBoxEl.getBoundingClientRect() : null;
      const wrapRect = boxRect ? wrapper.getBoundingClientRect() : null;

      // 2) 集中写入阶段（直接使用镜像占位框高度，彻底消除 height='0px' + scrollHeight 回流）
      const resolvedFg = computedFg || fallbackFg;
      proxy.style.fontSize = `${baseFontSize * vp.zoom}px`;
      proxy.style.fontWeight = isBold ? '600' : '400';
      proxy.style.fontStyle = isItalic ? 'italic' : 'normal';
      proxy.style.lineHeight = '1.375';
      proxy.style.textAlign = 'left';
      proxy.style.color = resolvedFg;

      if (boxRect && wrapRect) {
        const targetW = Math.max(boxRect.width + 6, 32 * vp.zoom);
        const neededH = Math.max(22, Math.ceil(boxRect.height) + 2);
        proxy.style.left = `${boxRect.left - wrapRect.left}px`;
        proxy.style.top = `${boxRect.top - wrapRect.top}px`;
        proxy.style.width = `${targetW}px`;
        proxy.style.height = `${neededH}px`;
      } else {
        const left = Math.max(0, Math.round((ln.x + 14) * vp.zoom + vp.x));
        const top = Math.max(0, Math.round((ln.y + 8) * vp.zoom + vp.y));
        proxy.style.left = `${left}px`;
        proxy.style.top = `${top}px`;
        proxy.style.width = `${Math.max(64, Math.round((ln.width - 28) * vp.zoom))}px`;
        proxy.style.height = `${Math.max(24, Math.round((ln.height - 16) * vp.zoom))}px`;
      }
      proxy.scrollTop = 0;
      proxy.scrollLeft = 0;
    },
    [effectiveFocusRoot, effectiveMapDark, getViewport, preset.fillPrimaryBranch, preset.nodeFg, preset.rootFg]
  );

  // 切回导图模式或节点变化时增量刷新 Handle 坐标（仅方向变化或切回 map 时全量更新）
  const layoutNodeIdsKey = useMemo(
    () => layoutResult.nodes.map((n) => n.id).join(','),
    [layoutResult.nodes]
  );
  const prevLayoutNodeIdsRef = useRef<Set<string>>(new Set());
  const prevLayoutDirRef = useRef(doc.layout);
  const prevViewModeForInternalsRef = useRef<'map' | 'outline'>(viewMode);

  useEffect(() => {
    const prevMode = prevViewModeForInternalsRef.current;
    prevViewModeForInternalsRef.current = viewMode;
    if (viewMode !== 'map') {
      // 切到大纲模式时清理导图内联编辑态，避免污染
      if (editingIdRef.current) {
        editingIdRef.current = null;
        setEditingId(null);
        setEditingDraft('');
      }
      if (editingNoteIdRef.current) {
        editingNoteIdRef.current = null;
        setEditingNoteId(null);
      }
      setShowThemePanel(false);
      return;
    }
    const allIds = layoutResult.nodes.map((n) => n.id);
    if (allIds.length === 0) {
      prevLayoutNodeIdsRef.current = new Set();
      return;
    }
    const currentSet = new Set(allIds);
    const prevSet = prevLayoutNodeIdsRef.current;
    const layoutDirChanged = prevLayoutDirRef.current !== doc.layout;
    prevLayoutDirRef.current = doc.layout;

    let targetIds: string[];
    if (prevMode !== 'map' || layoutDirChanged || prevSet.size === 0) {
      targetIds = allIds;
    } else {
      const affected = new Set<string>();
      const pMap = parentMap;
      for (const id of currentSet) {
        if (!prevSet.has(id)) {
          affected.add(id);
          const pid = pMap.get(id);
          if (pid && currentSet.has(pid)) affected.add(pid);
        }
      }
      for (const oldId of prevSet) {
        if (!currentSet.has(oldId)) {
          const pid = pMap.get(oldId);
          if (pid && currentSet.has(pid)) affected.add(pid);
        }
      }
      targetIds = Array.from(affected);
    }
    prevLayoutNodeIdsRef.current = currentSet;

    if (targetIds.length === 0) return;
    const raf = requestAnimationFrame(() => {
      updateNodeInternals(targetIds);
    });
    return () => cancelAnimationFrame(raf);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [viewMode, layoutNodeIdsKey, doc.layout, updateNodeInternals]);

  // 编辑草稿变化时，同步单例输入框尺寸与节点镜像文本盒严丝合缝贴合（单次同步定位，无冗余二次 rAF）
  useLayoutEffect(() => {
    if (!editingId) return;
    positionImeProxy(editingId);
  }, [editingId, editingDraft, layoutResult, measuredSizes, positionImeProxy]);

  /**
   * 将焦点交给单例编辑框（待命态，确保中文输入法从第一个键起即激活）
   */
  const focusCanvas = useCallback(
    (targetNodeId?: string) => {
      if (viewMode === 'map' && !isReadOnly && imeProxyRef.current) {
        positionImeProxy(targetNodeId);
        if (!editingIdRef.current) {
          imeProxyRef.current.value = '';
        }
        imeProxyRef.current.focus({ preventScroll: true });
      } else {
        containerRef.current?.focus({ preventScroll: true });
      }
    },
    [isReadOnly, positionImeProxy, viewMode]
  );

  /**
   * 显式进入某节点的编辑态（双击 / Space / F2 / Tab / Enter 新建节点）
   */
  const openNodeEditor = useCallback(
    (nodeId: string, initialText?: string, selectAll = true) => {
      if (isReadOnly) return;
      const text = initialText !== undefined ? initialText : (docRef.current.nodes[nodeId]?.text ?? '');
      editingTargetKindRef.current = 'node';
      editingIdRef.current = nodeId;
      setEditingId(nodeId);
      setEditingDraft(text);
      const proxy = imeProxyRef.current;
      if (proxy) {
        proxy.value = text;
        imeColorCacheRef.current = null;
        positionImeProxy(nodeId, 'node');
        proxy.focus({ preventScroll: true });
        if (selectAll) {
          proxy.select();
        } else {
          proxy.setSelectionRange(text.length, text.length);
        }
      }
    },
    [isReadOnly, positionImeProxy]
  );

  /**
   * 显式进入概要的无缝编辑态（复用单例 imeProxyRef，确保中文 IME 零焦点切换）
   */
  const openSummaryEditor = useCallback(
    (summaryId: string, initialText?: string, selectAll = true) => {
      if (isReadOnly) return;
      const raw = (docRef.current.summaries ?? []).find((s) => s.id === summaryId);
      const text = initialText !== undefined ? initialText : (raw?.text ?? '');
      selectedSummaryIdRef.current = summaryId;
      selectedRelationIdRef.current = null;
      hasActiveSelectionRef.current = false;
      setSelectedSummaryId(summaryId);
      setSelectedRelationId(null);
      setHasActiveSelection(false);
      setMultiSelectedIds(new Set());
      editingTargetKindRef.current = 'summary';
      editingIdRef.current = summaryId;
      setEditingId(summaryId);
      setEditingDraft(text);
      const proxy = imeProxyRef.current;
      if (proxy) {
        proxy.value = text;
        imeColorCacheRef.current = null;
        positionImeProxy(summaryId, 'summary');
        proxy.focus({ preventScroll: true });
        if (selectAll) {
          proxy.select();
        } else {
          proxy.setSelectionRange(text.length, text.length);
        }
      }
    },
    [isReadOnly, positionImeProxy]
  );

  /**
   * 提交并退出当前编辑态（keepFocus=true 时焦点继续留在单例编辑框待命）
   */
  const commitActiveEditor = useCallback(
    (keepFocus = true) => {
      const id = editingIdRef.current;
      if (!id) return;
      const kind = editingTargetKindRef.current;
      const text = imeProxyRef.current?.value ?? '';
      editingIdRef.current = null;
      editingTargetKindRef.current = 'node';
      imeComposingRef.current = false;
      setEditingId(null);
      setEditingDraft('');
      if (imeProxyRef.current) {
        imeProxyRef.current.value = '';
      }
      if (kind === 'summary') {
        const cur = (docRef.current.summaries ?? []).find((s) => s.id === id);
        if (cur && cur.text !== text) {
          applyMutation((prev) => updateSummary(prev, id, { text }));
        }
      } else if (docRef.current.nodes[id]?.text !== text) {
        applyMutation((prev) => updateNode(prev, id, { text }));
      }
      if (keepFocus) {
        requestAnimationFrame(() => {
          focusCanvas(kind === 'node' ? id : undefined);
        });
      }
    },
    [applyMutation, focusCanvas]
  );

  const cancelActiveEditor = useCallback(() => {
    const id = editingIdRef.current;
    const kind = editingTargetKindRef.current;
    editingIdRef.current = null;
    editingTargetKindRef.current = 'node';
    imeComposingRef.current = false;
    setEditingId(null);
    setEditingDraft('');
    setEditingNoteId(null);
    if (imeProxyRef.current) {
      imeProxyRef.current.value = '';
    }
    requestAnimationFrame(() => {
      focusCanvas(kind === 'node' ? (id ?? undefined) : undefined);
    });
  }, [focusCanvas]);

  const openNoteEditor = useCallback(
    (nodeId: string) => {
      if (isReadOnly) return;
      if (editingIdRef.current) {
        commitActiveEditor(false);
      }
      setSelectedId(nodeId);
      setHasActiveSelection(true);
      setMultiSelectedIds(new Set([nodeId]));
      editingNoteIdRef.current = nodeId;
      setEditingNoteId(nodeId);
      ensureNodeVisible(nodeId);
    },
    [commitActiveEditor, ensureNodeVisible, isReadOnly]
  );

  const commitNoteEditor = useCallback(
    (nodeId: string, nextNote: string | undefined, refocusCanvas = false) => {
      if (editingNoteIdRef.current === nodeId) {
        editingNoteIdRef.current = null;
        setEditingNoteId(null);
      }
      if ((docRef.current.nodes[nodeId]?.note ?? undefined) !== nextNote) {
        applyMutation((prev) => updateNode(prev, nodeId, { note: nextNote }));
      }
      if (refocusCanvas) {
        requestAnimationFrame(() => {
          focusCanvas(nodeId);
        });
      }
    },
    [applyMutation, focusCanvas]
  );

  const handleToggleCollapse = useCallback(
    (id: string) => {
      // 折叠/展开作为视图状态变更，不污染撤销栈
      applyMutation((prev) => toggleCollapse(prev, id), { recordHistory: false });
    },
    [applyMutation]
  );

  const handleAddChild = useCallback(
    (parentId: string) => {
      if (isReadOnly) return;
      const prev = docRef.current;
      historyRef.current.recordBeforeChange(prev, selectedIdRef.current);
      const res = addChildNode(prev, parentId, '');
      docRef.current = res.doc;
      setDoc(res.doc);
      emitChange(res.doc);
      setHistoryTick((t) => t + 1);
      setSelectedId(res.newNodeId);
      setHasActiveSelection(true);
      setMultiSelectedIds(new Set([res.newNodeId]));
      if (viewModeRef.current === 'map') {
        openNodeEditor(res.newNodeId, '', false);
        ensureNodeVisible(res.newNodeId);
      }
    },
    [emitChange, ensureNodeVisible, isReadOnly, openNodeEditor]
  );

  const handleAddSibling = useCallback(
    (nodeId: string) => {
      if (isReadOnly) return;
      const prev = docRef.current;
      historyRef.current.recordBeforeChange(prev, selectedIdRef.current);
      const res = addSiblingNode(prev, nodeId, '');
      // 平衡图下继承同级节点的 side
      const curNode = prev.nodes[nodeId];
      let nextDoc = res.doc;
      if (prev.layout === 'balanced' && curNode?.side) {
        nextDoc = updateNode(nextDoc, res.newNodeId, { side: curNode.side });
      }
      docRef.current = nextDoc;
      setDoc(nextDoc);
      emitChange(nextDoc);
      setHistoryTick((t) => t + 1);
      setSelectedId(res.newNodeId);
      setHasActiveSelection(true);
      setMultiSelectedIds(new Set([res.newNodeId]));
      if (viewModeRef.current === 'map') {
        openNodeEditor(res.newNodeId, '', false);
        ensureNodeVisible(res.newNodeId);
      }
    },
    [emitChange, ensureNodeVisible, isReadOnly, openNodeEditor]
  );

  const handleInsertParent = useCallback(
    (nodeId: string) => {
      if (isReadOnly || nodeId === docRef.current.rootId) return;
      const prev = docRef.current;
      historyRef.current.recordBeforeChange(prev, selectedIdRef.current);
      const res = insertParentNode(prev, nodeId, '');
      docRef.current = res.doc;
      setDoc(res.doc);
      emitChange(res.doc);
      setHistoryTick((t) => t + 1);
      setSelectedId(res.newNodeId);
      setHasActiveSelection(true);
      setMultiSelectedIds(new Set([res.newNodeId]));
      if (viewModeRef.current === 'map') {
        openNodeEditor(res.newNodeId, '', false);
        ensureNodeVisible(res.newNodeId);
      }
    },
    [emitChange, ensureNodeVisible, isReadOnly, openNodeEditor]
  );

  const handleDeleteSubtree = useCallback(
    (nodeId: string) => {
      const prev = docRef.current;
      if (readOnlyReason) return;
      if (multiSelectedIds.size > 1) {
        historyRef.current.recordBeforeChange(prev, selectedIdRef.current);
        const res = deleteNodes(prev, Array.from(multiSelectedIds));
        docRef.current = res.doc;
        setDoc(res.doc);
        emitChange(res.doc);
        setHistoryTick((t) => t + 1);
        setSelectedId(res.nextFocusId);
        setMultiSelectedIds(new Set());
        return;
      }
      if (nodeId === prev.rootId) return;
      historyRef.current.recordBeforeChange(prev, selectedIdRef.current);
      const res = deleteSubtree(prev, nodeId);
      docRef.current = res.doc;
      setDoc(res.doc);
      emitChange(res.doc);
      setHistoryTick((t) => t + 1);
      setSelectedId(res.nextFocusId);
      setMultiSelectedIds(new Set());
    },
    [emitChange, multiSelectedIds, readOnlyReason]
  );

  const handleDeleteSingle = useCallback(
    (nodeId: string) => {
      const prev = docRef.current;
      if (readOnlyReason || nodeId === prev.rootId) return;
      historyRef.current.recordBeforeChange(prev, selectedIdRef.current);
      const res = deleteSingleNode(prev, nodeId);
      docRef.current = res.doc;
      setDoc(res.doc);
      emitChange(res.doc);
      setHistoryTick((t) => t + 1);
      setSelectedId(res.nextFocusId);
      setMultiSelectedIds(new Set());
    },
    [emitChange, readOnlyReason]
  );

  const handleDuplicate = useCallback(
    (nodeId: string) => {
      const prev = docRef.current;
      if (readOnlyReason || nodeId === prev.rootId) return;
      historyRef.current.recordBeforeChange(prev, selectedIdRef.current);
      const res = duplicateNodeSubtree(prev, nodeId);
      docRef.current = res.doc;
      setDoc(res.doc);
      emitChange(res.doc);
      setHistoryTick((t) => t + 1);
      setSelectedId(res.newNodeId);
      ensureNodeVisible(res.newNodeId);
    },
    [emitChange, ensureNodeVisible, readOnlyReason]
  );

  const handleCopy = useCallback((nodeId: string) => {
    const prev = docRef.current;
    const ids = multiSelectedIds.size > 1 ? Array.from(multiSelectedIds) : [nodeId];
    const trees = ids
      .map((id) => serializeSubtreeToClipboard(prev, id))
      .filter((t): t is MindmapClipboardTree => t !== null);
    if (trees.length === 0) return;
    const plainText = clipboardTreesToPlainText(trees);
    clipboardRef.current = { trees, plainText };
    void navigator.clipboard?.writeText(plainText).catch(() => {});
  }, [multiSelectedIds]);

  const handleCut = useCallback(
    (nodeId: string) => {
      if (readOnlyReason) return;
      handleCopy(nodeId);
      handleDeleteSubtree(nodeId);
    },
    [handleCopy, handleDeleteSubtree, readOnlyReason]
  );

  const handlePaste = useCallback(
    async (targetParentId: string) => {
      if (readOnlyReason) return;
      let trees: MindmapClipboardTree[] = [];
      try {
        const sysText = await readClipboardText();
        if (sysText && sysText.trim()) {
          if (clipboardRef.current && clipboardRef.current.plainText === sysText) {
            trees = clipboardRef.current.trees;
          } else {
            trees = parsePlainTextToClipboardTrees(sysText);
          }
        }
      } catch {
        // 浏览器未授权剪贴板读取时回退内部剪贴板
      }
      if (trees.length === 0 && clipboardRef.current) {
        trees = clipboardRef.current.trees;
      }
      if (trees.length === 0) return;

      const prev = docRef.current;
      historyRef.current.recordBeforeChange(prev, selectedIdRef.current);
      const res = insertClipboardTrees(prev, targetParentId, trees);
      docRef.current = res.doc;
      setDoc(res.doc);
      emitChange(res.doc);
      setHistoryTick((t) => t + 1);
      if (res.insertedRootIds[0]) {
        setSelectedId(res.insertedRootIds[0]);
        ensureNodeVisible(res.insertedRootIds[0]);
      }
    },
    [emitChange, ensureNodeVisible, readOnlyReason]
  );

  const handleAddSummaryForNode = useCallback(
    (nodeId: string) => {
      const prev = docRef.current;
      if (readOnlyReason || nodeId === prev.rootId) return;
      const pId = findParentId(prev, nodeId, parentMap);
      if (!pId) return;
      const parent = prev.nodes[pId];
      if (!parent) return;
      const idx = parent.childrenIds.indexOf(nodeId);
      if (idx === -1) return;
      let createdSummaryId = '';
      applyMutation((d) => {
        const res = addSummary(d, pId, idx, idx);
        createdSummaryId = res.summaryId;
        return res.doc;
      });
      if (createdSummaryId) {
        setSelectedSummaryId(createdSummaryId);
        setSelectedRelationId(null);
        setHasActiveSelection(false);
        setMultiSelectedIds(new Set());
        setSelectionSwitchTick((t) => t + 1);
      }
    },
    [applyMutation, parentMap, readOnlyReason]
  );

  const handleToggleTask = useCallback(
    (nodeId: string) => {
      applyMutation((prev) => toggleNodeTask(prev, nodeId));
    },
    [applyMutation]
  );

  // 稳定化节点回调引用，避免选中变化时重建全部节点回调函数
  const callbacksRef = useRef<MindmapNodeCallbacks>({
    onStartEdit: () => {},
    onStartEditNote: () => {},
    onCommitNote: () => {},
    onToggleCollapse: () => {},
    onQuickAddChild: () => {},
    onToggleTask: () => {},
    onOpenDocLink: undefined,
    onOpenContextMenu: () => {},
  });
  callbacksRef.current = {
    onStartEdit: (id) => {
      if (!isReadOnly) {
        setSelectedId(id);
        setHasActiveSelection(true);
        openNodeEditor(id, undefined, true);
      }
    },
    onStartEditNote: openNoteEditor,
    onCommitNote: commitNoteEditor,
    onToggleCollapse: handleToggleCollapse,
    onQuickAddChild: handleAddChild,
    onToggleTask: handleToggleTask,
    onOpenDocLink: onOpenLink,
    onOpenContextMenu: (id, clientX, clientY) => {
      setSelectedId(id);
      setContextMenu({ nodeId: id, x: clientX, y: clientY });
    },
  };

  const handleToggleAllCollapse = useCallback(() => {
    const cur = docRef.current;
    const hasCollapsed = Object.values(cur.nodes).some(
      (n) => n.id !== cur.rootId && n.childrenIds.length > 0 && n.collapsed
    );
    applyMutation((prev) => expandToLevel(prev, hasCollapsed ? Infinity : 1), {
      recordHistory: false,
    });
    if (viewMode === 'map') {
      setTimeout(() => void fitView({ padding: 0.25, maxZoom: 1 }), 60);
    }
  }, [applyMutation, fitView, viewMode]);

  // 通用节点样式快捷键（Alt+R/Y/P/B/C/O/G 高亮、Ctrl+B/I/U、Ctrl+Alt+1/2/3/4）
  const handleStyleShortcut = useCallback(
    (e: React.KeyboardEvent<HTMLElement>, targetIds: readonly string[]): boolean => {
      if (isReadOnly || targetIds.length === 0) return false;
      const mod = e.metaKey || e.ctrlKey;
      const key = e.key.toLowerCase();

      // 高亮：Alt + R, Y, P, B, C, O, G
      if (e.altKey && !mod && !e.shiftKey && Object.prototype.hasOwnProperty.call(HIGHLIGHT_SHORTCUT_MAP, key)) {
        e.preventDefault();
        const nextColor = HIGHLIGHT_SHORTCUT_MAP[key];
        applyMutation((prev) => {
          const nextNodes = { ...prev.nodes };
          for (const id of targetIds) {
            const n = nextNodes[id];
            if (!n) continue;
            const curColor = n.style?.highlightColor;
            const resolved = nextColor === undefined || curColor === nextColor ? undefined : nextColor;
            nextNodes[id] = {
              ...n,
              style: { ...(n.style ?? {}), highlightColor: resolved },
            };
          }
          return { ...prev, nodes: nextNodes };
        });
        return true;
      }

      // 标题/正文：Ctrl + Alt + 1 / 2 / 3 / 4
      if (mod && e.altKey && !e.shiftKey && ['1', '2', '3', '4'].includes(key)) {
        e.preventDefault();
        const sizeMap: Record<string, number | undefined> = {
          '1': 20,
          '2': 17,
          '3': 15,
          '4': undefined,
        };
        const nextSize = sizeMap[key];
        applyMutation((prev) => {
          const nextNodes = { ...prev.nodes };
          for (const id of targetIds) {
            const n = nextNodes[id];
            if (!n) continue;
            nextNodes[id] = {
              ...n,
              style: { ...(n.style ?? {}), fontSize: nextSize },
            };
          }
          return { ...prev, nodes: nextNodes };
        });
        return true;
      }

      // 加粗 / 斜体 / 下划线：Ctrl + B / I / U
      if (mod && !e.altKey && !e.shiftKey && (key === 'b' || key === 'i' || key === 'u')) {
        e.preventDefault();
        const field = key === 'b' ? 'bold' : key === 'i' ? 'italic' : 'underline';
        const primary = docRef.current.nodes[targetIds[0]!];
        const nextVal = !primary?.style?.[field];
        applyMutation((prev) => {
          const nextNodes = { ...prev.nodes };
          for (const id of targetIds) {
            const n = nextNodes[id];
            if (!n) continue;
            nextNodes[id] = {
              ...n,
              style: { ...(n.style ?? {}), [field]: nextVal },
            };
          }
          return { ...prev, nodes: nextNodes };
        });
        return true;
      }

      return false;
    },
    [applyMutation, isReadOnly]
  );

  // 键盘驱动核心交互流（单例编辑框处于待命态时拦截快捷键，处于编辑态时仅处理 Enter / Esc）
  const handleKeyDown = (e: React.KeyboardEvent<HTMLElement>) => {
    if (e.nativeEvent.isComposing || e.keyCode === 229 || imeComposingRef.current) return;
    if (editingIdRef.current) {
      if (e.key === 'Enter' && e.shiftKey && !e.metaKey && !e.ctrlKey && !e.altKey) {
        e.preventDefault();
        if (editingTargetKindRef.current === 'node') {
          const targetId = editingIdRef.current;
          if (!isReadOnly) openNoteEditor(targetId);
        } else {
          commitActiveEditor(true);
        }
      } else if (e.key === 'Enter' && !e.shiftKey) {
        e.preventDefault();
        commitActiveEditor(true);
      } else if (e.key === 'Escape') {
        e.preventDefault();
        cancelActiveEditor();
      }
      return;
    }
    if (ioModal.open || showShortcuts || showPresentation || viewMode === 'outline') {
      return;
    }
    const target = e.target as HTMLElement | null;
    if (
      target &&
      target !== imeProxyRef.current &&
      (target.tagName === 'INPUT' || target.tagName === 'TEXTAREA')
    ) {
      return;
    }

    const mod = e.metaKey || e.ctrlKey;
    const activeTargets =
      multiSelectedIds.size > 1 ? Array.from(multiSelectedIds) : [selectedId];

    // 导图视图下展开至指定层级：Ctrl + Alt + 1 / 2 / 3
    if (mod && e.altKey && !e.shiftKey && (e.key === '1' || e.key === '2' || e.key === '3')) {
      e.preventDefault();
      applyMutation((prev) => expandToLevel(prev, Number(e.key)), { recordHistory: false });
      setTimeout(() => void fitView({ padding: 0.25, maxZoom: 1 }), 60);
      return;
    }

    // 节点样式快捷键（Alt+R/Y/P/B/C/O/G 高亮、Ctrl+B/I/U、Ctrl+Alt+1/2/3/4）
    if (handleStyleShortcut(e, activeTargets)) {
      return;
    }

    if (e.key === 'Escape') {
      if (relationSourceId) {
        setRelationSourceId(null);
        setRelationCursorPos(null);
        setHoveredRelationTargetId(null);
      }
      if (selectedRelationId) setSelectedRelationId(null);
      if (selectedSummaryId) setSelectedSummaryId(null);
      if (contextMenu) setContextMenu(null);
      if (showSearch) setShowSearch(false);
      if (showThemePanel) setShowThemePanel(false);
      if (multiSelectedIds.size > 0) setMultiSelectedIds(new Set());
      setHasActiveSelection(false);
      return;
    }
    if (mod && !e.altKey && !e.shiftKey && e.key.toLowerCase() === 'a') {
      e.preventDefault();
      const allIds = layoutResult.nodes.map((n) => n.id);
      if (allIds.length > 0) {
        setMultiSelectedIds(new Set(allIds));
        setSelectedId(allIds[0]!);
        setHasActiveSelection(true);
      }
      return;
    }
    if (mod && e.key.toLowerCase() === 'f') {
      e.preventDefault();
      setShowSearch(true);
      return;
    }
    if (mod && e.key.toLowerCase() === 'z') {
      e.preventDefault();
      if (e.shiftKey) handleRedo();
      else handleUndo();
      return;
    }
    if (mod && e.key.toLowerCase() === 'y') {
      e.preventDefault();
      handleRedo();
      return;
    }
    if (mod && e.key.toLowerCase() === 'c') {
      e.preventDefault();
      handleCopy(selectedId);
      return;
    }
    if (mod && e.key.toLowerCase() === 'x') {
      e.preventDefault();
      handleCut(selectedId);
      return;
    }
    if (mod && e.key.toLowerCase() === 'v') {
      e.preventDefault();
      void handlePaste(selectedId);
      return;
    }
    if (mod && e.key.toLowerCase() === 'd') {
      e.preventDefault();
      handleDuplicate(selectedId);
      return;
    }
    if (mod && e.key === '/') {
      e.preventDefault();
      handleToggleCollapse(selectedId);
      return;
    }
    // 展开/折叠：Alt + . ；全部展开/折叠：Alt + Shift + .
    if (e.altKey && !mod && (e.key === '.' || e.key === '>' || e.code === 'Period')) {
      e.preventDefault();
      if (e.shiftKey) handleToggleAllCollapse();
      else handleToggleCollapse(selectedId);
      return;
    }
    // 聚焦当前节点：Ctrl + ]
    if (mod && !e.altKey && e.key === ']') {
      e.preventDefault();
      if (selectedId !== doc.rootId) {
        setFocusRootId(selectedId);
        setTimeout(() => void fitView({ padding: 0.25, maxZoom: 1 }), 60);
      }
      return;
    }
    // 切换完成状态：Ctrl + Enter
    if (mod && !e.altKey && !e.shiftKey && e.key === 'Enter') {
      e.preventDefault();
      applyMutation((prev) => {
        let cur = prev;
        for (const id of activeTargets) cur = toggleNodeTask(cur, id);
        return cur;
      });
      return;
    }
    // 切换/编辑描述：Shift + Enter（导图模式下直接内联编辑节点描述）
    if (e.shiftKey && !mod && !e.altKey && e.key === 'Enter') {
      e.preventDefault();
      if (!isReadOnly) openNoteEditor(selectedId);
      return;
    }
    if (e.key === '?' && !mod) {
      e.preventDefault();
      setShowShortcuts((v) => !v);
      return;
    }
    // 上下移动节点：Ctrl + Shift + ↑/↓ 或 Alt + ↑/↓
    if (
      ((mod && e.shiftKey && !e.altKey) || (e.altKey && !mod && !e.shiftKey)) &&
      (e.key === 'ArrowUp' || e.key === 'ArrowDown')
    ) {
      e.preventDefault();
      applyMutation((prev) =>
        reorderSibling(prev, selectedId, e.key === 'ArrowUp' ? 'up' : 'down')
      );
      return;
    }
    // 向上/向下多选：Shift + ↑/↓
    if (e.shiftKey && !mod && !e.altKey && (e.key === 'ArrowUp' || e.key === 'ArrowDown')) {
      e.preventDefault();
      const neighbor = findDirectionalNeighbor(layoutResult, selectedId, e.key);
      if (neighbor) {
        setMultiSelectedIds((prev) => {
          const next = new Set(prev);
          if (selectedId) next.add(selectedId);
          next.add(neighbor);
          return next;
        });
        setSelectedId(neighbor);
        setHasActiveSelection(true);
        ensureNodeVisible(neighbor);
      }
      return;
    }
    if (e.key === 'Tab') {
      e.preventDefault();
      if (e.shiftKey) handleInsertParent(selectedId);
      else handleAddChild(selectedId);
      return;
    }
    if (e.key === 'Enter') {
      e.preventDefault();
      if (selectedSummaryId) {
        if (!isReadOnly) openSummaryEditor(selectedSummaryId, undefined, true);
        return;
      }
      if (!hasActiveSelection) return;
      handleAddSibling(selectedId);
      return;
    }
    if (e.key === ' ' || e.key === 'F2') {
      e.preventDefault();
      if (!isReadOnly) {
        if (selectedSummaryId) {
          openSummaryEditor(selectedSummaryId, undefined, true);
        } else if (hasActiveSelection) {
          openNodeEditor(selectedId, undefined, true);
        }
      }
      return;
    }
    // 删除连接线或节点：Delete 或 Ctrl + Shift + Backspace/Delete
    if (
      e.key === 'Delete' ||
      (mod && e.shiftKey && (e.key === 'Backspace' || e.key === 'Delete'))
    ) {
      e.preventDefault();
      if (selectedRelationId) {
        const rid = selectedRelationId;
        setSelectedRelationId(null);
        applyMutation((prev) => deleteRelation(prev, rid));
        return;
      }
      if (selectedSummaryId) {
        const sid = selectedSummaryId;
        setSelectedSummaryId(null);
        applyMutation((prev) => deleteSummary(prev, sid));
        return;
      }
      handleDeleteSubtree(selectedId);
      return;
    }
    if (e.key === 'Backspace') {
      e.preventDefault();
      if (selectedRelationId) {
        const rid = selectedRelationId;
        setSelectedRelationId(null);
        applyMutation((prev) => deleteRelation(prev, rid));
        return;
      }
      if (selectedSummaryId) {
        const sid = selectedSummaryId;
        setSelectedSummaryId(null);
        applyMutation((prev) => deleteSummary(prev, sid));
        return;
      }
      if (multiSelectedIds.size > 1) {
        handleDeleteSubtree(selectedId);
      } else {
        handleDeleteSingle(selectedId);
      }
      return;
    }
    if (
      e.key === 'ArrowUp' ||
      e.key === 'ArrowDown' ||
      e.key === 'ArrowLeft' ||
      e.key === 'ArrowRight'
    ) {
      e.preventDefault();
      const neighbor = findDirectionalNeighbor(layoutResult, selectedId, e.key);
      if (neighbor) {
        setSelectedId(neighbor);
        setHasActiveSelection(true);
        setMultiSelectedIds(new Set());
        ensureNodeVisible(neighbor);
        positionImeProxy(neighbor);
      }
      return;
    }
    // 如果焦点恰好在普通 div（而非单例编辑框）上，兜底直接开启对应对象的编辑态
    if (
      target !== imeProxyRef.current &&
      !mod &&
      !e.altKey &&
      e.key.length === 1 &&
      !isReadOnly
    ) {
      e.preventDefault();
      if (selectedSummaryId) {
        openSummaryEditor(selectedSummaryId, e.key, false);
      } else if (!selectedRelationId && hasActiveSelection) {
        openNodeEditor(selectedId, e.key, false);
      }
    }
  };

  // 按节点复用的 ReactFlow Node 对象缓存 + 大纲视图冻结缓存，彻底消除 N 节点全量重渲染
  const nodeCacheRef = useRef<Map<string, Node>>(new Map());
  const frozenRfNodesRef = useRef<Node[] | null>(null);
  const relationCallbacksRef = useRef<RelationEdgeCallbacks>({
    onSelectRelation: () => undefined,
    onUpdateRelation: () => undefined,
    onDeleteRelation: () => undefined,
  });
  relationCallbacksRef.current = {
    onSelectRelation: (rid) => {
      setSelectedRelationId(rid);
      setSelectedSummaryId(null);
      setHasActiveSelection(false);
      setMultiSelectedIds(new Set());
      setSelectionSwitchTick((t) => t + 1);
    },
    onUpdateRelation: (rid, patch) => applyMutation((prev) => updateRelation(prev, rid, patch)),
    onDeleteRelation: (rid) => {
      setSelectedRelationId((cur) => (cur === rid ? null : cur));
      applyMutation((prev) => deleteRelation(prev, rid));
    },
  };

  // 将布局结果映射为 ReactFlow Nodes（主节点 + 外框背景节点 + 概要大括号节点）
  const rfNodes = useMemo<Node[]>(() => {
    if (viewMode === 'outline' && frozenRfNodesRef.current) {
      return frozenRfNodesRef.current;
    }

    const cache = nodeCacheRef.current;
    const activeIds = new Set<string>();

    const boundaryNodes: Node<BoundaryNodeData>[] = layoutResult.boundaries.map((b) => {
      const id = `bnd-${b.id}`;
      activeIds.add(id);
      return {
        id,
        type: 'mindmapBoundary',
        position: { x: b.x, y: b.y },
        draggable: false,
        selectable: false,
        focusable: false,
        zIndex: -10,
        data: {
          boundary: b,
          readOnly: isReadOnly,
          onDeleteBoundary: (bid) =>
            applyMutation((prev) => {
              const target = (prev.boundaries ?? []).find((item) => item.id === bid);
              return target ? toggleBoundary(prev, target.nodeId) : prev;
            }),
        },
      };
    });

    const summaryById = new Map((doc.summaries ?? []).map((item) => [item.id, item]));
    const summaryNodes: Node<SummaryNodeData>[] = layoutResult.summaries.map((s) => {
      const id = `sum-${s.id}`;
      activeIds.add(id);
      return {
        id,
        type: 'mindmapSummary',
        position: { x: s.braceX, y: s.braceY },
        draggable: false,
        selectable: false,
        focusable: false,
        zIndex: s.id === selectedSummaryId ? 25 : 5,
        data: {
          summary: s,
          summaryStyle: summaryById.get(s.id)?.style,
          isSelected: s.id === selectedSummaryId,
          isEditing: editingId === s.id && editingTargetKindRef.current === 'summary',
          editingDraft:
            editingId === s.id && editingTargetKindRef.current === 'summary'
              ? editingDraft
              : undefined,
          isDark,
          readOnly: isReadOnly,
          onSelectSummary: (sid) => {
            if (editingIdRef.current) commitActiveEditor(false);
            selectedSummaryIdRef.current = sid;
            selectedRelationIdRef.current = null;
            hasActiveSelectionRef.current = false;
            setSelectedSummaryId(sid);
            setSelectedRelationId(null);
            setHasActiveSelection(false);
            setMultiSelectedIds(new Set());
            setSelectionSwitchTick((t) => t + 1);
            focusCanvas();
          },
          onStartEdit: (sid) => {
            if (editingIdRef.current) commitActiveEditor(false);
            openSummaryEditor(sid, undefined, true);
          },
          onUpdateSummary: (sid, text) => applyMutation((prev) => updateSummary(prev, sid, { text })),
          onDeleteSummary: (sid) => {
            setSelectedSummaryId((cur) => (cur === sid ? null : cur));
            applyMutation((prev) => deleteSummary(prev, sid));
          },
        },
      };
    });

    const presetNodeBg = isDark && !preset.isDarkSurface ? undefined : preset.nodeBg;
    const presetNodeFg = isDark && !preset.isDarkSurface ? undefined : preset.nodeFg;
    const presetNodeBorder = isDark && !preset.isDarkSurface ? undefined : preset.nodeBorder;
    const isRelationMode = Boolean(relationSourceId);

    const mainNodes: Node<CustomNodeData>[] = layoutResult.nodes.map((ln) => {
      activeIds.add(ln.id);
      const progress = subtreeTaskProgressMap.get(ln.id);
      const taskProgress = progress && progress.total > 0 ? progress : undefined;
      const isRoot = ln.id === doc.rootId || ln.id === effectiveFocusRoot;
      const isSelected = hasActiveSelection && ln.id === selectedId;
      const isMultiSelected = multiSelectedIds.has(ln.id);
      const isEditingThis = ln.id === editingId;
      const isEditingNoteThis = ln.id === editingNoteId;
      const nextEditingDraft = isEditingThis ? editingDraft : undefined;
      const isSearchMatch = searchMatchSet.has(ln.id);
      const isCurrentSearchMatch = ln.id === currentSearchMatchId;
      const isRelationSource = ln.id === relationSourceId;
      const isDropTarget = ln.id === dropIntent?.targetId;
      const dropZone = isDropTarget ? dropIntent?.zone : undefined;
      const hiddenCount = ln.node.collapsed ? countHiddenDescendants(doc, ln.id) : 0;
      const measured = rawMeasuredRef.current[ln.id];
      const rfSelected = hasActiveSelection && (ln.id === selectedId || isMultiSelected);
      const draggable =
        !isReadOnly &&
        !handPanMode &&
        !isEditingThis &&
        !isEditingNoteThis &&
        !isRoot;
      const zIndex = ln.id === selectedId ? 20 : 10;

      const prev = cache.get(ln.id) as Node<CustomNodeData> | undefined;
      if (prev) {
        const pd = prev.data;
        const prevMeasured = prev.measured;
        const sameMeasured =
          prevMeasured?.width === measured?.width && prevMeasured?.height === measured?.height;
        if (
          prev.position.x === ln.x &&
          prev.position.y === ln.y &&
          prev.initialWidth === ln.width &&
          prev.initialHeight === ln.height &&
          sameMeasured &&
          prev.selected === rfSelected &&
          prev.draggable === draggable &&
          prev.zIndex === zIndex &&
          pd.layoutNode.node === ln.node &&
          pd.layoutNode.branchColor === ln.branchColor &&
          pd.layoutNode.depth === ln.depth &&
          pd.layoutNode.side === ln.side &&
          pd.isRoot === isRoot &&
          pd.isSelected === isSelected &&
          pd.isMultiSelected === isMultiSelected &&
          pd.isEditing === isEditingThis &&
          pd.isEditingNote === isEditingNoteThis &&
          pd.editingDraft === nextEditingDraft &&
          pd.isSearchMatch === isSearchMatch &&
          pd.isCurrentSearchMatch === isCurrentSearchMatch &&
          pd.isRelationSource === isRelationSource &&
          pd.isRelationMode === isRelationMode &&
          pd.isDropTarget === isDropTarget &&
          pd.dropZone === dropZone &&
          pd.hiddenCount === hiddenCount &&
          pd.taskProgress?.done === taskProgress?.done &&
          pd.taskProgress?.total === taskProgress?.total &&
          pd.rootBg === preset.rootBg &&
          pd.rootFg === preset.rootFg &&
          pd.rootBorder === preset.rootBorder &&
          pd.presetNodeBg === presetNodeBg &&
          pd.presetNodeFg === presetNodeFg &&
          pd.presetNodeBorder === presetNodeBorder &&
          pd.fillPrimaryBranch === preset.fillPrimaryBranch &&
          pd.isDark === effectiveMapDark &&
          pd.layoutMode === doc.layout &&
          pd.readOnly === isReadOnly
        ) {
          return prev;
        }
      }

      const nextNode: Node<CustomNodeData> = {
        id: ln.id,
        type: 'mindmapNode',
        position: { x: ln.x, y: ln.y },
        initialWidth: ln.width,
        initialHeight: ln.height,
        ...(measured ? { measured } : {}),
        selected: rfSelected,
        draggable,
        zIndex,
        data: {
          layoutNode: ln,
          isRoot,
          isSelected,
          isMultiSelected,
          isEditing: isEditingThis,
          isEditingNote: isEditingNoteThis,
          editingDraft: nextEditingDraft,
          isSearchMatch,
          isCurrentSearchMatch,
          isRelationSource,
          isRelationMode,
          isDropTarget,
          dropZone,
          hiddenCount,
          taskProgress,
          rootBg: preset.rootBg,
          rootFg: preset.rootFg,
          rootBorder: preset.rootBorder,
          presetNodeBg,
          presetNodeFg,
          presetNodeBorder,
          fillPrimaryBranch: preset.fillPrimaryBranch,
          isDark: effectiveMapDark,
          layoutMode: doc.layout,
          readOnly: isReadOnly,
          callbacksRef,
        },
      };
      cache.set(ln.id, nextNode);
      return nextNode;
    });

    for (const key of cache.keys()) {
      if (!activeIds.has(key)) {
        cache.delete(key);
      }
    }

    const result = [...boundaryNodes, ...mainNodes, ...summaryNodes];
    frozenRfNodesRef.current = result;
    return result;
  }, [
    viewMode,
    layoutResult,
    subtreeTaskProgressMap,
    doc,
    effectiveFocusRoot,
    selectedId,
    hasActiveSelection,
    multiSelectedIds,
    editingId,
    editingNoteId,
    editingDraft,
    selectedSummaryId,
    openSummaryEditor,
    searchMatchSet,
    currentSearchMatchId,
    relationSourceId,
    dropIntent,
    preset,
    isDark,
    effectiveMapDark,
    isReadOnly,
    handPanMode,
    applyMutation,
  ]);

  const frozenRfEdgesRef = useRef<Edge[] | null>(null);

  // 树连线 + 可编辑跨分支连接线（大纲视图时冻结引用，关系边走稳定 callbacksRef）
  const rfEdges = useMemo<Edge[]>(() => {
    if (viewMode === 'outline' && frozenRfEdgesRef.current) {
      return frozenRfEdgesRef.current;
    }

    const globalEdgeStyle: MindmapEdgeStyle = doc.edgeStyle ?? 'step';
    const globalBranchLine = doc.branchLineStyle;

    const treeEdges: Edge[] = layoutResult.edges.map((e) => {
      const targetNodeOverride = doc.nodes[e.target]?.style?.branchLine;
      const sourceNodeOverride =
        e.source === doc.rootId || e.source === effectiveFocusRoot
          ? doc.nodes[e.source]?.style?.branchLine
          : undefined;
      const nodeOverride = targetNodeOverride ?? sourceNodeOverride;

      const resolvedEdgeStyle = nodeOverride?.edgeStyle ?? globalEdgeStyle;
      const resolvedDash = nodeOverride?.lineDash ?? globalBranchLine?.lineDash ?? 'solid';
      const resolvedStartMarker =
        nodeOverride?.startMarker ?? globalBranchLine?.startMarker ?? 'none';
      const resolvedEndMarker = nodeOverride?.endMarker ?? globalBranchLine?.endMarker ?? 'none';
      const resolvedWidthKey = nodeOverride?.lineWidth ?? globalBranchLine?.lineWidth ?? 'medium';
      const resolvedColor = nodeOverride?.color ?? e.branchColor;
      const resolvedWidth =
        resolvedWidthKey === 'thin'
          ? 1.5
          : resolvedWidthKey === 'thick'
            ? 3.25
            : 2.25;

      const isTreeLayout = doc.layout === 'tree-right';
      return {
        id: e.id,
        source: e.source,
        target: e.target,
        sourceHandle:
          doc.layout === 'balanced' && (e.source === doc.rootId || e.source === effectiveFocusRoot)
            ? e.side
            : undefined,
        type: isTreeLayout ? 'mindmapTree' : 'mindmapBranch',
        data: isTreeLayout
          ? {
              sharp: resolvedEdgeStyle === 'sharp-step',
              lineDash: resolvedDash,
              startMarker: resolvedStartMarker,
              endMarker: resolvedEndMarker,
            }
          : {
              edgeStyle: resolvedEdgeStyle,
              side: e.side,
              lineDash: resolvedDash,
              startMarker: resolvedStartMarker,
              endMarker: resolvedEndMarker,
            },
        style: {
          stroke: resolvedColor,
          strokeWidth: resolvedWidth,
        },
      };
    });

    const crossEdges: Edge<RelationEdgeData>[] = doc.relations
      .filter((r) => layoutResult.nodeMap.has(r.fromNodeId) && layoutResult.nodeMap.has(r.toNodeId))
      .map((r) => {
        const fromLn = layoutResult.nodeMap.get(r.fromNodeId)!;
        const toLn = layoutResult.nodeMap.get(r.toNodeId)!;
        const fromMeasured = rawMeasuredRef.current[r.fromNodeId];
        const toMeasured = rawMeasuredRef.current[r.toNodeId];
        return {
          id: `rel-${r.id}`,
          source: r.fromNodeId,
          target: r.toNodeId,
          sourceHandle: 'rel-top',
          targetHandle: 'rel-top-target',
          type: 'mindmapRelation',
          zIndex: r.id === selectedRelationId ? 30 : 15,
          data: {
            relationId: r.id,
            label: r.label,
            labelOrientation: r.labelOrientation,
            color: r.color,
            dashed: r.dashed,
            strokeWidth: r.strokeWidth,
            startMarker: r.startMarker,
            endMarker: r.endMarker,
            control1: r.control1,
            control2: r.control2,
            fromRect: {
              x: fromLn.x,
              y: fromLn.y,
              width: fromMeasured?.width ?? fromLn.width,
              height: fromMeasured?.height ?? fromLn.height,
            },
            toRect: {
              x: toLn.x,
              y: toLn.y,
              width: toMeasured?.width ?? toLn.width,
              height: toMeasured?.height ?? toLn.height,
            },
            isSelected: r.id === selectedRelationId,
            readOnly: isReadOnly,
            callbacksRef: relationCallbacksRef,
          },
        };
      });

    const result = [...treeEdges, ...crossEdges];
    frozenRfEdgesRef.current = result;
    return result;
  }, [
    viewMode,
    layoutResult.edges,
    layoutResult.nodeMap,
    doc.edgeStyle,
    doc.branchLineStyle,
    doc.nodes,
    doc.layout,
    doc.rootId,
    doc.relations,
    effectiveFocusRoot,
    selectedRelationId,
    isReadOnly,
  ]);

  // 拖拽节点投放意图：组织图按 X 轴判断同级前后，横向布局按 Y 轴判断
  const findDropIntent = useCallback(
    (draggedNode: Node): { targetId: string; zone: 'before' | 'child' | 'after' } | null => {
      const draggedLayout = layoutResult.nodeMap.get(draggedNode.id);
      const dw = draggedLayout?.width ?? draggedNode.measured?.width ?? 120;
      const dh = draggedLayout?.height ?? draggedNode.measured?.height ?? 40;
      const cx = draggedNode.position.x + dw / 2;
      const cy = draggedNode.position.y + dh / 2;
      let best: { ln: LayoutedMindmapNode; dist: number } | null = null;

      for (const ln of layoutResult.nodes) {
        if (ln.id === draggedNode.id) continue;
        if (isDescendantOf(doc, ln.id, draggedNode.id)) continue;
        const tx = ln.x + ln.width / 2;
        const ty = ln.y + ln.height / 2;
        if (Math.abs(cx - tx) > ln.width / 2 + 90 || Math.abs(cy - ty) > ln.height / 2 + 52) {
          continue;
        }
        const dist = Math.hypot(cx - tx, cy - ty);
        if (!best || dist < best.dist) {
          best = { ln, dist };
        }
      }
      if (!best) return null;
      const { ln } = best;
      if (ln.id === doc.rootId || ln.id === effectiveFocusRoot) {
        return { targetId: ln.id, zone: 'child' };
      }
      if (doc.layout === 'org-down') {
        const relX = (cx - ln.x) / Math.max(1, ln.width);
        const zone: 'before' | 'child' | 'after' =
          relX < 0.25 ? 'before' : relX > 0.75 ? 'after' : 'child';
        return { targetId: ln.id, zone };
      }
      const relY = (cy - ln.y) / Math.max(1, ln.height);
      const zone: 'before' | 'child' | 'after' =
        relY < 0.25 ? 'before' : relY > 0.75 ? 'after' : 'child';
      return { targetId: ln.id, zone };
    },
    [doc, effectiveFocusRoot, layoutResult.nodeMap, layoutResult.nodes]
  );

  const selectedNode = doc.nodes[selectedId] ?? doc.nodes[doc.rootId];
  const selectedRelation = useMemo(
    () => (selectedRelationId ? doc.relations.find((r) => r.id === selectedRelationId) ?? null : null),
    [doc.relations, selectedRelationId]
  );
  const selectedSummary = useMemo(
    () =>
      selectedSummaryId
        ? (doc.summaries ?? []).find((s) => s.id === selectedSummaryId) ?? null
        : null,
    [doc.summaries, selectedSummaryId]
  );
  const hasBoundaryOnSelected = Boolean(
    selectedNode && (doc.boundaries ?? []).some((b) => b.nodeId === selectedNode.id)
  );

  // 导入提交（支持直接传入 .xmind 解析文档，或自动识别 FreeMind / XMind JSON / OPML / Markdown）
  const handleImportSubmit = (strategy: 'replace' | 'append', directDoc?: MindmapDocumentV1) => {
    let imported: MindmapDocumentV1 | null = directDoc ?? null;
    if (!imported) {
      const raw = ioModal.text.trim();
      if (!raw) return;
      if (raw.includes('<opml')) {
        imported = opmlToMindmap(raw, doc.title);
      } else if (raw.includes('<map') && raw.includes('<node')) {
        imported = freemindToMindmap(raw, doc.title);
      } else if (
        (raw.startsWith('[') || raw.startsWith('{')) &&
        raw.includes('"rootTopic"')
      ) {
        try {
          imported = xmindJsonToMindmap(raw, doc.title);
        } catch {
          imported = markdownOutlineToMindmap(raw, doc.title);
        }
      } else {
        imported = markdownOutlineToMindmap(raw, doc.title);
      }
    }

    if (strategy === 'replace') {
      applyMutation(() => imported);
      setSelectedId(imported.rootId);
      setFocusRootId(undefined);
      rawMeasuredRef.current = {};
      setMeasuredSizes({});
      setIoModal((s) => ({ ...s, open: false }));
      setTimeout(() => void fitView({ padding: 0.25, maxZoom: 1 }), 80);
      return;
    }

    const targetParentId = doc.nodes[selectedId] ? selectedId : doc.rootId;
    const idMap = new Map<string, string>();
    for (const oldId of Object.keys(imported.nodes)) {
      idMap.set(oldId, createMindmapId('n'));
    }
    const newRootId = idMap.get(imported.rootId)!;
    applyMutation((prev) => {
      const parent = prev.nodes[targetParentId] ?? prev.nodes[prev.rootId]!;
      const nextNodes = { ...prev.nodes };
      for (const [oldId, n] of Object.entries(imported.nodes)) {
        const mappedId = idMap.get(oldId)!;
        nextNodes[mappedId] = {
          ...n,
          id: mappedId,
          childrenIds: n.childrenIds.map((cid) => idMap.get(cid)!).filter(Boolean),
        };
      }
      nextNodes[parent.id] = {
        ...parent,
        collapsed: false,
        childrenIds: [...parent.childrenIds, newRootId],
      };
      return { ...prev, nodes: nextNodes };
    });
    setSelectedId(newRootId);
    setIoModal((s) => ({ ...s, open: false }));
    ensureNodeVisible(newRootId, true);
  };

  // 大纲视图中的 Tab 缩进与 Shift+Tab 升级
  const handleOutlineIndent = useCallback(
    (nodeId: string) => {
      const prev = docRef.current;
      const pId = findParentId(prev, nodeId, parentMap);
      if (!pId) return;
      const parent = prev.nodes[pId]!;
      const idx = parent.childrenIds.indexOf(nodeId);
      if (idx <= 0) return;
      const prevSiblingId = parent.childrenIds[idx - 1]!;
      applyMutation((d) => reparentNode(d, nodeId, prevSiblingId));
    },
    [applyMutation, parentMap]
  );

  const handleOutlineOutdent = useCallback(
    (nodeId: string) => {
      const prev = docRef.current;
      const pId = findParentId(prev, nodeId, parentMap);
      if (!pId || pId === prev.rootId) return;
      const grandParentId = findParentId(prev, pId, parentMap);
      if (!grandParentId) return;
      const grandParent = prev.nodes[grandParentId]!;
      const parentIdx = grandParent.childrenIds.indexOf(pId);
      applyMutation((d) => reparentNode(d, nodeId, grandParentId, parentIdx + 1));
    },
    [applyMutation, parentMap]
  );

  // 上报工具栏状态给宿主（StageViewer 右上角搜索/撤销/重做/主题按钮与小地图开关）
  useEffect(() => {
    onToolbarStateChange?.({
      canUndo: historyRef.current.canUndo,
      canRedo: historyRef.current.canRedo,
      readOnly: isReadOnly,
      searchExpanded: showSearch,
      themePanelOpen: showThemePanel,
      minimapOpen,
      viewMode,
    });
  }, [onToolbarStateChange, isReadOnly, showSearch, showThemePanel, minimapOpen, viewMode, historyTick]);

  // 响应宿主顶部栏与“更多操作”下发的指令
  useEffect(() => {
    if (!toolbarActionRequest || toolbarActionRequest.token === lastActionTokenRef.current) {
      return;
    }
    lastActionTokenRef.current = toolbarActionRequest.token;
    const curDoc = docRef.current;
    const curLayout = layoutRef.current;
    switch (toolbarActionRequest.type) {
      case 'search':
        setShowSearch((v) => {
          const next = !v;
          if (next) setShowThemePanel(false);
          return next;
        });
        break;
      case 'undo':
        handleUndo();
        break;
      case 'redo':
        handleRedo();
        break;
      case 'toggle-theme':
        setShowThemePanel((v) => {
          const next = !v;
          if (next) {
            setShowSearch(false);
          }
          return next;
        });
        break;
      case 'expand-level-all':
        applyMutation((prev) => expandToLevel(prev, Infinity), { recordHistory: false });
        setTimeout(() => void fitView({ padding: 0.25, maxZoom: 1 }), 60);
        break;
      case 'expand-level-1':
        applyMutation((prev) => expandToLevel(prev, 1), { recordHistory: false });
        setTimeout(() => void fitView({ padding: 0.25, maxZoom: 1 }), 60);
        break;
      case 'expand-level-2':
        applyMutation((prev) => expandToLevel(prev, 2), { recordHistory: false });
        setTimeout(() => void fitView({ padding: 0.25, maxZoom: 1 }), 60);
        break;
      case 'expand-level-3':
        applyMutation((prev) => expandToLevel(prev, 3), { recordHistory: false });
        setTimeout(() => void fitView({ padding: 0.25, maxZoom: 1 }), 60);
        break;
      case 'toggle-minimap':
        setMinimapOpen((v) => !v);
        break;
      case 'open-import':
        setIoModal({ open: true, mode: 'import', text: '' });
        break;
      case 'open-export-outline':
        setIoModal({ open: true, mode: 'export-opml', text: mindmapToOpml(curDoc) });
        break;
      case 'open-export-image':
        setIoModal({
          open: true,
          mode: 'export-png',
          text: buildMindmapSvg(curDoc, curLayout, isDark),
        });
        break;
      case 'open-export-pdf':
      case 'print-mindmap':
        printMindmapSvgAsPdf(buildMindmapSvg(curDoc, curLayout, false), curDoc.title);
        break;
      case 'copy-image-clipboard':
        void copySvgAsPngToClipboard(buildMindmapSvg(curDoc, curLayout, isDark), 2).catch(() => {});
        break;
      case 'open-presentation':
        setShowPresentation(true);
        break;
      case 'open-shortcuts':
        setShowShortcuts(true);
        break;
    }
  }, [toolbarActionRequest, handleUndo, handleRedo, isDark]);

  void historyTick;

  const handleBatchUpdateStyle = useCallback(
    (stylePatch: Partial<MindmapNodeStyle>, branchColor?: string) => {
      const targets =
        multiSelectedIds.size > 1
          ? Array.from(multiSelectedIds)
          : selectedNode
            ? [selectedNode.id]
            : [];
      if (targets.length === 0) return;
      applyMutation((prev) => {
        const nextNodes = { ...prev.nodes };
        for (const id of targets) {
          const n = nextNodes[id];
          if (!n) continue;
          nextNodes[id] = {
            ...n,
            ...(branchColor ? { branchColor } : {}),
            ...(Object.keys(stylePatch).length > 0
              ? { style: { ...(n.style ?? {}), ...stylePatch } }
              : {}),
          };
        }
        return { ...prev, nodes: nextNodes };
      });
    },
    [applyMutation, multiSelectedIds, selectedNode]
  );

  return (
    <div
      ref={containerRef}
      tabIndex={0}
      onKeyDown={handleKeyDown}
      onContextMenu={(e) => e.preventDefault()}
      className={`relative flex h-full w-full flex-1 flex-col overflow-hidden outline-none ${
        isDark ? 'bg-[#0F172A]' : 'bg-white'
      }`}
    >
      {/* 只读保护横幅 */}
      {readOnlyReason && (
        <div className="flex items-center justify-center gap-2 border-b border-[var(--warning-border)] bg-[var(--warning-soft)] px-4 py-1.5 text-[length:var(--text-xs)] text-[var(--fg-primary)]">
          <Lock className="h-3.5 w-3.5 text-[var(--warning)]" />
          <span>{readOnlyReason}</span>
        </div>
      )}

      {/* 聚焦分支横幅 */}
      {effectiveFocusRoot && doc.nodes[effectiveFocusRoot] && (
        <div className="flex flex-wrap items-center justify-between gap-2 border-b border-[var(--border-subtle)] bg-[var(--accent)]/8 px-4 py-1.5 text-xs text-[var(--fg-primary)]">
          <span className="inline-flex min-w-0 items-center gap-1.5 font-medium">
            <Focus className="h-3.5 w-3.5 shrink-0 text-[var(--accent)]" />
            <span className="truncate">
              {t('editor.focusBanner', { title: doc.nodes[effectiveFocusRoot]!.text })}
            </span>
          </span>
          <button
            type="button"
            onClick={() => {
              setFocusRootId(undefined);
              setTimeout(() => void fitView({ padding: 0.25, maxZoom: 1 }), 60);
            }}
            className="inline-flex shrink-0 items-center gap-1 whitespace-nowrap rounded-lg bg-[var(--bg-elevated)] px-2.5 py-0.5 text-xs font-medium text-[var(--accent)] shadow-xs hover:bg-[var(--bg-muted)] cursor-pointer"
          >
            <ArrowLeft className="h-3 w-3 shrink-0" />
            {t('editor.backToFullMap')}
          </button>
        </div>
      )}

      {/* 连接绘制提示横幅 */}
      {relationSourceId && (
        <div className="flex flex-wrap items-center justify-center gap-2 border-b border-indigo-500/25 bg-indigo-500/8 px-4 py-1.5 text-xs text-indigo-700 dark:text-indigo-300">
          <Spline className="h-3.5 w-3.5 shrink-0" />
          <span className="min-w-0 truncate">
            {t('editor.relationBanner', {
              name: doc.nodes[relationSourceId]?.text.slice(0, 14) || t('defaults.nodeFallback'),
            })}
          </span>
          <button
            type="button"
            onClick={() => {
              setRelationSourceId(null);
              setRelationCursorPos(null);
              setHoveredRelationTargetId(null);
            }}
            className="ml-2 shrink-0 whitespace-nowrap rounded bg-indigo-500/15 px-2 py-0.5 text-[11px] font-medium hover:bg-indigo-500/25 cursor-pointer"
          >
            {t('editor.cancel')}
          </button>
        </div>
      )}

      {/* 主视图容器：左侧视图切换 + 独立右上角操作（未接管时） + 主画布/大纲 + 底部样式栏 */}
      <div className="relative flex flex-1 overflow-hidden">
        {/* 左侧竖排双按钮视图切换（大纲 / 导图） */}
        <MindmapViewSwitcher viewMode={viewMode} onChange={setViewMode} />

        {/* 独立模式右上角轻量操作胶囊（撤销、重做、搜索、展开/折叠、主题、更多菜单） */}
        {!hideTopRightToolbar && (
          <div className="pointer-events-auto absolute top-3 right-3 z-20 flex items-center gap-0.5 rounded-xl border border-[var(--border-default)] bg-[var(--bg-elevated)]/95 p-1 shadow-md backdrop-blur-md">
            {!isReadOnly && (
              <>
                <button
                  type="button"
                  title={t('editor.toolbar.undoTitle')}
                  aria-label={t('editor.toolbar.undo')}
                  disabled={!historyRef.current.canUndo}
                  onClick={handleUndo}
                  className="flex h-7 w-7 items-center justify-center rounded-lg text-[var(--fg-secondary)] hover:bg-[var(--bg-hover)] disabled:opacity-35 cursor-pointer"
                >
                  <Undo2 className="h-3.5 w-3.5" />
                </button>
                <button
                  type="button"
                  title={t('editor.toolbar.redoTitle')}
                  aria-label={t('editor.toolbar.redo')}
                  disabled={!historyRef.current.canRedo}
                  onClick={handleRedo}
                  className="flex h-7 w-7 items-center justify-center rounded-lg text-[var(--fg-secondary)] hover:bg-[var(--bg-hover)] disabled:opacity-35 cursor-pointer"
                >
                  <Redo2 className="h-3.5 w-3.5" />
                </button>
                <div className="mx-0.5 h-4 w-px bg-[var(--border-subtle)]" aria-hidden="true" />
              </>
            )}
            <button
              type="button"
              title={t('editor.toolbar.searchTitle')}
              aria-label={t('editor.toolbar.search')}
              onClick={() => setShowSearch((v) => !v)}
              className={`flex h-7 w-7 items-center justify-center rounded-lg transition-colors cursor-pointer ${
                showSearch
                  ? 'bg-[var(--bg-hover)] text-[var(--accent)]'
                  : 'text-[var(--fg-secondary)] hover:bg-[var(--bg-hover)]'
              }`}
            >
              <Search className="h-3.5 w-3.5" />
            </button>
            <div className="relative">
              <button
                type="button"
                title={t('editor.toolbar.expandCollapseTitle')}
                aria-label={t('editor.toolbar.expandCollapseTitle')}
                onClick={() => setFallbackExpandMenuOpen((v) => !v)}
                className={`flex h-7 w-7 items-center justify-center rounded-lg transition-colors cursor-pointer ${
                  fallbackExpandMenuOpen
                    ? 'bg-[var(--bg-hover)] text-[var(--accent)]'
                    : 'text-[var(--fg-secondary)] hover:bg-[var(--bg-hover)]'
                }`}
              >
                <svg
                  width="15"
                  height="15"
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
              {fallbackExpandMenuOpen && (
                <>
                  <div
                    className="fixed inset-0 z-30"
                    onClick={() => setFallbackExpandMenuOpen(false)}
                  />
                  <div className="absolute top-full right-0 z-40 mt-1.5 min-w-52 max-w-[260px] space-y-0.5 rounded-xl border border-[var(--border-default)] bg-[var(--bg-elevated)] p-1.5 text-xs shadow-[var(--shadow-md)]">
                    {[
                      { key: 'expandAll', shortcut: 'Alt+Shift+.', level: Infinity },
                      { key: 'expandLevel1', shortcut: 'Ctrl+Alt+1', level: 1 },
                      { key: 'expandLevel2', shortcut: 'Ctrl+Alt+2', level: 2 },
                      { key: 'expandLevel3', shortcut: 'Ctrl+Alt+3', level: 3 },
                    ].map((opt) => (
                      <button
                        key={opt.key}
                        type="button"
                        onClick={() => {
                          applyMutation((prev) => expandToLevel(prev, opt.level), {
                            recordHistory: false,
                          });
                          setTimeout(() => void fitView({ padding: 0.25, maxZoom: 1 }), 60);
                          setFallbackExpandMenuOpen(false);
                        }}
                        className="flex w-full items-center justify-between gap-2 rounded-lg px-2.5 py-1.5 text-left text-[var(--fg-primary)] hover:bg-[var(--bg-hover)] cursor-pointer"
                      >
                        <span className="min-w-0 truncate">{t(`editor.toolbar.${opt.key}`)}</span>
                        <span className="shrink-0 whitespace-nowrap text-[11px] text-[var(--fg-muted)]">
                          {opt.shortcut}
                        </span>
                      </button>
                    ))}
                  </div>
                </>
              )}
            </div>
            {viewMode === 'map' && (
              <button
                type="button"
                title={t('editor.toolbar.themeSettings')}
                aria-label={t('editor.toolbar.themeSettings')}
                onClick={() =>
                  setShowThemePanel((v) => {
                    const next = !v;
                    if (next) {
                      setShowSearch(false);
                    }
                    return next;
                  })
                }
                className={`flex h-7 w-7 items-center justify-center rounded-lg transition-colors cursor-pointer ${
                  showThemePanel
                    ? 'bg-[var(--bg-hover)] text-[var(--accent)]'
                    : 'text-[var(--fg-secondary)] hover:bg-[var(--bg-hover)]'
                }`}
              >
                <Palette className="h-3.5 w-3.5" />
              </button>
            )}
            <div className="mx-0.5 h-4 w-px bg-[var(--border-subtle)]" />
            <div className="relative">
              <button
                type="button"
                title={t('editor.toolbar.moreActions')}
                aria-label={t('editor.toolbar.moreActions')}
                onClick={() => {
                  setFallbackMenuOpen((v) => !v);
                  setFallbackExportOpen(false);
                }}
                className="flex h-7 w-7 items-center justify-center rounded-lg text-[var(--fg-secondary)] hover:bg-[var(--bg-hover)] cursor-pointer"
              >
                <MoreHorizontal className="h-4 w-4" />
              </button>
              {fallbackMenuOpen && (
                <>
                  <div
                    className="fixed inset-0 z-30"
                    onClick={() => {
                      setFallbackMenuOpen(false);
                      setFallbackExportOpen(false);
                    }}
                  />
                  <div className="absolute top-full right-0 z-40 mt-1.5 min-w-48 max-w-[260px] space-y-0.5 rounded-xl border border-[var(--border-default)] bg-[var(--bg-elevated)] p-1.5 text-xs shadow-xl">
                    <button
                      type="button"
                      onClick={() => setMinimapOpen((v) => !v)}
                      className="flex w-full items-center justify-between gap-2 rounded-lg px-2.5 py-1.5 text-left text-[var(--fg-primary)] hover:bg-[var(--bg-hover)] cursor-pointer"
                    >
                      <span className="flex min-w-0 items-center gap-2">
                        <MapIcon className="h-3.5 w-3.5 shrink-0 text-[var(--fg-muted)]" />
                        <span className="truncate">{t('editor.toolbar.minimap')}</span>
                      </span>
                      <span
                        aria-hidden="true"
                        className={`relative inline-flex h-[18px] w-[32px] shrink-0 items-center rounded-full transition-colors ${
                          minimapOpen
                            ? 'bg-[var(--accent)]'
                            : 'bg-[var(--border-strong,var(--bg-muted))]'
                        }`}
                      >
                        <span
                          className={`inline-block h-[14px] w-[14px] transform rounded-full bg-white shadow-xs transition-transform ${
                            minimapOpen ? 'translate-x-[16px]' : 'translate-x-[2px]'
                          }`}
                        />
                      </span>
                    </button>
                    <button
                      type="button"
                      onClick={() => {
                        setShowPresentation(true);
                        setFallbackMenuOpen(false);
                      }}
                      className="flex w-full items-center gap-2 rounded-lg px-2.5 py-1.5 text-left text-[var(--fg-primary)] hover:bg-[var(--bg-hover)] cursor-pointer"
                    >
                      <Presentation className="h-3.5 w-3.5 shrink-0 text-[var(--fg-muted)]" />
                      <span className="truncate">{t('editor.toolbar.presentation')}</span>
                    </button>
                    {!isReadOnly && (
                      <button
                        type="button"
                        onClick={() => {
                          setIoModal({ open: true, mode: 'import', text: '' });
                          setFallbackMenuOpen(false);
                        }}
                        className="flex w-full items-center gap-2 rounded-lg px-2.5 py-1.5 text-left text-[var(--fg-primary)] hover:bg-[var(--bg-hover)] cursor-pointer"
                      >
                        <Upload className="h-3.5 w-3.5 shrink-0 text-[var(--fg-muted)]" />
                        <span className="truncate">{t('editor.toolbar.import')}</span>
                      </button>
                    )}
                    <div
                      className="relative"
                      onMouseEnter={() => setFallbackExportOpen(true)}
                    >
                      <button
                        type="button"
                        onClick={() => setFallbackExportOpen((v) => !v)}
                        className="flex w-full items-center justify-between gap-2 rounded-lg px-2.5 py-1.5 text-left text-[var(--fg-primary)] hover:bg-[var(--bg-hover)] cursor-pointer"
                      >
                        <span className="flex min-w-0 items-center gap-2">
                          <Download className="h-3.5 w-3.5 shrink-0 text-[var(--fg-muted)]" />
                          <span className="truncate">{t('editor.toolbar.export')}</span>
                        </span>
                        <ChevronRight className="h-3.5 w-3.5 shrink-0 text-[var(--fg-muted)]" />
                      </button>
                      {fallbackExportOpen && (
                        <div className="absolute top-0 right-full z-50 pr-1.5">
                          <div className="min-w-48 max-w-[260px] space-y-0.5 rounded-xl border border-[var(--border-default)] bg-[var(--bg-elevated)] p-1.5 shadow-xl">
                            <button
                              type="button"
                              onClick={() => {
                                setIoModal({
                                  open: true,
                                  mode: 'export-opml',
                                  text: mindmapToOpml(doc),
                                });
                                setFallbackMenuOpen(false);
                                setFallbackExportOpen(false);
                              }}
                              className="flex w-full items-center gap-2 rounded-lg px-2.5 py-1.5 text-left text-[var(--fg-primary)] hover:bg-[var(--bg-hover)] cursor-pointer"
                            >
                              <FileText className="h-3.5 w-3.5 shrink-0 text-[var(--fg-muted)]" />
                              <span className="truncate">{t('editor.toolbar.exportOpmlMd')}</span>
                            </button>
                            <button
                              type="button"
                              onClick={() => {
                                setIoModal({
                                  open: true,
                                  mode: 'export-png',
                                  text: buildMindmapSvg(doc, layoutResult, isDark),
                                });
                                setFallbackMenuOpen(false);
                                setFallbackExportOpen(false);
                              }}
                              className="flex w-full items-center gap-2 rounded-lg px-2.5 py-1.5 text-left text-[var(--fg-primary)] hover:bg-[var(--bg-hover)] cursor-pointer"
                            >
                              <ImageIcon className="h-3.5 w-3.5 shrink-0 text-[var(--fg-muted)]" />
                              <span className="truncate">{t('editor.toolbar.exportPngSvg')}</span>
                            </button>
                            <button
                              type="button"
                              onClick={() => {
                                printMindmapSvgAsPdf(
                                  buildMindmapSvg(doc, layoutResult, false),
                                  doc.title
                                );
                                setFallbackMenuOpen(false);
                                setFallbackExportOpen(false);
                              }}
                              className="flex w-full items-center gap-2 rounded-lg px-2.5 py-1.5 text-left text-[var(--fg-primary)] hover:bg-[var(--bg-hover)] cursor-pointer"
                            >
                              <FileText className="h-3.5 w-3.5 shrink-0 text-[var(--fg-muted)]" />
                              <span className="truncate">{t('editor.toolbar.exportPdf')}</span>
                            </button>
                            <div className="my-1 h-px bg-[var(--border-subtle)]" />
                            <button
                              type="button"
                              onClick={() => {
                                void copySvgAsPngToClipboard(
                                  buildMindmapSvg(doc, layoutResult, isDark),
                                  2
                                ).catch(() => {});
                                setFallbackMenuOpen(false);
                                setFallbackExportOpen(false);
                              }}
                              className="flex w-full items-center gap-2 rounded-lg px-2.5 py-1.5 text-left text-[var(--fg-primary)] hover:bg-[var(--bg-hover)] cursor-pointer"
                            >
                              <Copy className="h-3.5 w-3.5 shrink-0 text-[var(--fg-muted)]" />
                              <span className="truncate">{t('editor.toolbar.copyAsImage')}</span>
                            </button>
                          </div>
                        </div>
                      )}
                    </div>
                    <button
                      type="button"
                      onClick={() => {
                        printMindmapSvgAsPdf(
                          buildMindmapSvg(doc, layoutResult, false),
                          doc.title
                        );
                        setFallbackMenuOpen(false);
                      }}
                      className="flex w-full items-center gap-2 rounded-lg px-2.5 py-1.5 text-left text-[var(--fg-primary)] hover:bg-[var(--bg-hover)] cursor-pointer"
                    >
                      <Printer className="h-3.5 w-3.5 shrink-0 text-[var(--fg-muted)]" />
                      <span className="truncate">{t('editor.toolbar.print')}</span>
                    </button>
                    <div className="my-1 h-px bg-[var(--border-subtle)]" />
                    <button
                      type="button"
                      onClick={() => {
                        setShowShortcuts(true);
                        setFallbackMenuOpen(false);
                      }}
                      className="flex w-full items-center gap-2 rounded-lg px-2.5 py-1.5 text-left text-[var(--fg-primary)] hover:bg-[var(--bg-hover)] cursor-pointer"
                    >
                      <Keyboard className="h-3.5 w-3.5 shrink-0 text-[var(--fg-muted)]" />
                      <span className="truncate">{t('editor.toolbar.shortcuts')}</span>
                    </button>
                  </div>
                </>
              )}
            </div>
          </div>
        )}

        {/* 大纲视图覆盖层：不卸载底层导图，大纲中新建节点时底层实时完成测量与布局，切回导图零闪烁 */}
        {viewMode === 'outline' && (
          <div
            className={`absolute inset-0 z-15 flex overflow-hidden pl-14 ${
              isDark ? 'bg-[#0F172A]' : 'bg-white'
            }`}
          >
            <MindmapOutlineView
              doc={doc}
              focusRootId={effectiveFocusRoot}
              selectedId={selectedId}
              multiSelectedIds={multiSelectedIds}
              isDark={isDark}
              readOnly={isReadOnly}
              onSelect={(id, extendMulti) => {
                if (extendMulti) {
                  setMultiSelectedIds((prev) => {
                    const next = new Set(prev);
                    if (next.size === 0 && selectedId) next.add(selectedId);
                    if (next.has(id)) next.delete(id);
                    else next.add(id);
                    return next;
                  });
                } else {
                  setMultiSelectedIds(new Set([id]));
                }
                setSelectedId(id);
                setHasActiveSelection(true);
              }}
              onSelectMultiple={(ids, focusId) => {
                setMultiSelectedIds(new Set(ids));
                setSelectedId(focusId);
                setHasActiveSelection(true);
              }}
              onStyleShortcut={(e, targets) => handleStyleShortcut(e, targets)}
              onUndo={handleUndo}
              onRedo={handleRedo}
              onReorderSibling={(id, dir) =>
                applyMutation((prev) => reorderSibling(prev, id, dir))
              }
              onToggleAllCollapse={handleToggleAllCollapse}
              onUpdateText={(id, text) => applyMutation((prev) => updateNode(prev, id, { text }))}
              onUpdateNode={(id, patch) => applyMutation((prev) => updateNode(prev, id, patch))}
              onBatchUpdateStyle={(patch) => handleBatchUpdateStyle(patch)}
              onBatchToggleTask={(ids) => {
                applyMutation((prev) => {
                  let cur = prev;
                  for (const id of ids) cur = toggleNodeTask(cur, id);
                  return cur;
                });
              }}
              onCopy={(id) => handleCopy(id)}
              onPaste={(id) => void handlePaste(id)}
              hasClipboard={Boolean(clipboardRef.current)}
              onMoveNode={(draggedId, targetId, zone) => {
                applyMutation((prev) => {
                  if (zone === 'child') {
                    return reparentNode(prev, draggedId, targetId);
                  }
                  const targetParentId = findParentId(prev, targetId);
                  if (!targetParentId) return prev;
                  const parent = prev.nodes[targetParentId];
                  if (!parent) return prev;
                  const targetIdx = parent.childrenIds.indexOf(targetId);
                  if (targetIdx === -1) return prev;
                  let insertIndex = zone === 'before' ? targetIdx : targetIdx + 1;
                  const oldParentId = findParentId(prev, draggedId);
                  if (oldParentId === targetParentId) {
                    const oldIdx = parent.childrenIds.indexOf(draggedId);
                    if (oldIdx !== -1 && oldIdx < insertIndex) {
                      insertIndex -= 1;
                    }
                  }
                  return reparentNode(prev, draggedId, targetParentId, insertIndex);
                });
              }}
              onAddChild={handleAddChild}
              onAddSibling={handleAddSibling}
              onIndent={handleOutlineIndent}
              onOutdent={handleOutlineOutdent}
              onFocusBranch={(id) => setFocusRootId(id)}
              onDuplicate={handleDuplicate}
              onDeleteSingle={handleDeleteSingle}
              onDeleteSubtree={handleDeleteSubtree}
              onToggleCollapse={handleToggleCollapse}
              onToggleTask={handleToggleTask}
              onOpenDocLink={onOpenLink}
            />
          </div>
        )}

        <div
          ref={flowWrapperRef}
          aria-hidden={viewMode !== 'map'}
          style={{ backgroundColor: mapCanvasBg }}
          onMouseMove={(e) => {
            if (!relationSourceId || !flowWrapperRef.current) return;
            const rect = flowWrapperRef.current.getBoundingClientRect();
            setRelationCursorPos({
              x: e.clientX - rect.left,
              y: e.clientY - rect.top,
            });
          }}
          className="relative flex-1"
        >
            {/* 连接绘制时的实时动效预览曲线（跟随鼠标并吸附目标节点） */}
            {relationSourceId &&
              viewMode === 'map' &&
              (() => {
                const srcLn = layoutResult.nodeMap.get(relationSourceId);
                if (!srcLn) return null;
                const vp = getViewport();
                const srcMeasured = rawMeasuredRef.current[srcLn.id];
                const srcRectScreen = {
                  x: srcLn.x * vp.zoom + vp.x,
                  y: srcLn.y * vp.zoom + vp.y,
                  width: (srcMeasured?.width ?? srcLn.width) * vp.zoom,
                  height: (srcMeasured?.height ?? srcLn.height) * vp.zoom,
                };
                const srcCenterX = srcRectScreen.x + srcRectScreen.width / 2;
                const srcCenterY = srcRectScreen.y + srcRectScreen.height / 2;

                const hoveredLn =
                  hoveredRelationTargetId && hoveredRelationTargetId !== relationSourceId
                    ? layoutResult.nodeMap.get(hoveredRelationTargetId)
                    : undefined;

                let startX: number;
                let startY: number;
                let endX: number;
                let endY: number;
                let c1x: number;
                let c1y: number;
                let c2x: number;
                let c2y: number;

                if (hoveredLn) {
                  const dstMeasured = rawMeasuredRef.current[hoveredLn.id];
                  const dstRectScreen = {
                    x: hoveredLn.x * vp.zoom + vp.x,
                    y: hoveredLn.y * vp.zoom + vp.y,
                    width: (dstMeasured?.width ?? hoveredLn.width) * vp.zoom,
                    height: (dstMeasured?.height ?? hoveredLn.height) * vp.zoom,
                  };
                  const defaults = computeDefaultRelationControls(srcRectScreen, dstRectScreen);
                  const dstCenterX = dstRectScreen.x + dstRectScreen.width / 2;
                  const dstCenterY = dstRectScreen.y + dstRectScreen.height / 2;
                  c1x = srcCenterX + defaults.c1.dx;
                  c1y = srcCenterY + defaults.c1.dy;
                  c2x = dstCenterX + defaults.c2.dx;
                  c2y = dstCenterY + defaults.c2.dy;
                  const sPt = intersectRayWithRect(srcRectScreen, c1x, c1y, 2);
                  const ePt = intersectRayWithRect(dstRectScreen, c2x, c2y, 2);
                  startX = sPt.x;
                  startY = sPt.y;
                  endX = ePt.x;
                  endY = ePt.y;
                } else {
                  endX = relationCursorPos?.x ?? srcCenterX + 80;
                  endY = relationCursorPos?.y ?? srcCenterY - 60;
                  const dist = Math.hypot(endX - srcCenterX, endY - srcCenterY);
                  const arch = Math.max(40, Math.min(160, dist * 0.36));
                  c1x = srcCenterX + (endX - srcCenterX) * 0.25;
                  c1y = srcCenterY + (endY - srcCenterY) * 0.25 - arch * 0.35;
                  c2x = endX - (endX - srcCenterX) * 0.25;
                  c2y = endY - (endY - srcCenterY) * 0.25 - arch * 0.2;
                  const sPt = intersectRayWithRect(srcRectScreen, c1x, c1y, 2);
                  startX = sPt.x;
                  startY = sPt.y;
                }
                const previewPath = `M ${startX} ${startY} C ${c1x} ${c1y}, ${c2x} ${c2y}, ${endX} ${endY}`;

                return (
                  <svg className="pointer-events-none absolute inset-0 z-25 h-full w-full overflow-visible">
                    <style>{`
                      @keyframes sedgeMindmapDashFlow {
                        from { stroke-dashoffset: 22; }
                        to { stroke-dashoffset: 0; }
                      }
                    `}</style>
                    <defs>
                      <marker
                        id="mm-rel-preview-arrow"
                        markerWidth="10"
                        markerHeight="10"
                        refX="7.5"
                        refY="5"
                        orient="auto"
                        markerUnits="strokeWidth"
                      >
                        <path
                          d="M 1 1.5 L 8.5 5 L 1 8.5 L 2.8 5 Z"
                          fill={hoveredLn ? '#4F46E5' : '#94A3B8'}
                        />
                      </marker>
                    </defs>
                    {hoveredLn && (
                      <path
                        d={previewPath}
                        fill="none"
                        stroke="#6366F1"
                        strokeOpacity={0.22}
                        strokeWidth={7}
                        strokeLinecap="round"
                      />
                    )}
                    <path
                      d={previewPath}
                      fill="none"
                      stroke={hoveredLn ? '#4F46E5' : '#94A3B8'}
                      strokeWidth={2}
                      strokeDasharray="6 5"
                      strokeLinecap="round"
                      markerEnd="url(#mm-rel-preview-arrow)"
                      style={{ animation: 'sedgeMindmapDashFlow 0.65s linear infinite' }}
                    />
                    <circle
                      cx={startX}
                      cy={startY}
                      r={3.5}
                      fill="#FFFFFF"
                      stroke={hoveredLn ? '#4F46E5' : '#94A3B8'}
                      strokeWidth={1.75}
                    />
                  </svg>
                );
              })()}
            {/* 单例非受控无缝编辑框：待命态透明承接焦点与中文 IME，输入态原地变可见覆盖节点文字，全程零焦点切换 */}
            <textarea
              ref={imeProxyRef}
              data-ime-proxy="true"
              aria-label={t('node.editAriaLabel')}
              placeholder={editingId ? t('node.inputPlaceholder') : undefined}
              tabIndex={-1}
              autoComplete="off"
              autoCorrect="off"
              autoCapitalize="off"
              spellCheck={false}
              onMouseDown={(e) => e.stopPropagation()}
              onPointerDown={(e) => e.stopPropagation()}
              onClick={(e) => e.stopPropagation()}
              onKeyDown={(e) => {
                e.stopPropagation();
                handleKeyDown(e);
              }}
              onCompositionStart={(e) => {
                if (isReadOnly) return;
                if (!editingIdRef.current) {
                  if (selectedSummaryIdRef.current) {
                    imeComposingRef.current = true;
                    const sid = selectedSummaryIdRef.current;
                    editingTargetKindRef.current = 'summary';
                    editingIdRef.current = sid;
                    setEditingId(sid);
                    setEditingDraft(e.currentTarget.value);
                    positionImeProxy(sid, 'summary');
                    return;
                  }
                  if (selectedRelationIdRef.current || !hasActiveSelectionRef.current) {
                    e.currentTarget.value = '';
                    return;
                  }
                  imeComposingRef.current = true;
                  const targetId = selectedIdRef.current;
                  editingTargetKindRef.current = 'node';
                  editingIdRef.current = targetId;
                  setEditingId(targetId);
                  setEditingDraft(e.currentTarget.value);
                  positionImeProxy(targetId, 'node');
                } else {
                  imeComposingRef.current = true;
                }
              }}
              onCompositionUpdate={(e) => {
                if (!editingIdRef.current) return;
                setEditingDraft(e.currentTarget.value);
              }}
              onCompositionEnd={(e) => {
                imeComposingRef.current = false;
                if (editingIdRef.current) {
                  setEditingDraft(e.currentTarget.value);
                }
              }}
              onChange={(e) => {
                if (isReadOnly) return;
                const val = e.currentTarget.value;
                if (!editingIdRef.current) {
                  if (!val) return;
                  if (selectedSummaryIdRef.current) {
                    const sid = selectedSummaryIdRef.current;
                    editingTargetKindRef.current = 'summary';
                    editingIdRef.current = sid;
                    setEditingId(sid);
                    setEditingDraft(val);
                    positionImeProxy(sid, 'summary');
                    return;
                  }
                  if (selectedRelationIdRef.current || !hasActiveSelectionRef.current) {
                    e.currentTarget.value = '';
                    return;
                  }
                  const targetId = selectedIdRef.current;
                  editingTargetKindRef.current = 'node';
                  editingIdRef.current = targetId;
                  setEditingId(targetId);
                  setEditingDraft(val);
                  positionImeProxy(targetId, 'node');
                  return;
                }
                setEditingDraft(val);
              }}
              onScroll={(e) => {
                if (e.currentTarget.scrollTop !== 0) {
                  e.currentTarget.scrollTop = 0;
                }
              }}
              onBlur={() => {
                if (editingIdRef.current) {
                  commitActiveEditor(false);
                }
              }}
              className="selectable-text bg-transparent outline-none placeholder:font-normal placeholder:text-current placeholder:opacity-60"
              style={{
                position: 'absolute',
                opacity: editingId ? 1 : 0,
                pointerEvents: editingId ? 'auto' : 'none',
                zIndex: editingId ? 25 : -1,
                border: 0,
                padding: 0,
                margin: 0,
                overflow: 'hidden',
                resize: 'none',
                whiteSpace: 'pre-wrap',
                wordBreak: 'break-word',
              }}
            />
            <ReactFlow
              nodes={rfNodes}
              edges={rfEdges}
              nodeTypes={NODE_TYPES}
              edgeTypes={EDGE_TYPES}
              onlyRenderVisibleElements
              onNodesChange={handleNodesChange}
              onMoveStart={(event) => {
                if (event) pendingInitialFitRef.current = false;
                if (editingIdRef.current) commitActiveEditor(false);
              }}
              onMoveEnd={(_, vp) => {
                setZoomLevel(vp.zoom);
              }}
              onInit={(inst) => {
                setZoomLevel(inst.getViewport().zoom);
              }}
              fitView
              fitViewOptions={{ padding: 0.28, maxZoom: 1 }}
              minZoom={0.18}
              maxZoom={2.5}
              nodesConnectable={false}
              nodesFocusable={false}
              deleteKeyCode={null}
              panOnDrag={handPanMode ? true : [1, 2]}
              selectionOnDrag={!handPanMode}
              selectionMode={SelectionMode.Partial}
              className={handPanMode ? 'cursor-grab active:cursor-grabbing' : ''}
              onPaneClick={() => {
                setContextMenu(null);
                setHasActiveSelection(false);
                setSelectedRelationId(null);
                setSelectedSummaryId(null);
                if (relationSourceId) {
                  setRelationSourceId(null);
                  setRelationCursorPos(null);
                  setHoveredRelationTargetId(null);
                }
                if (multiSelectedIds.size > 0) setMultiSelectedIds(new Set());
                focusCanvas();
              }}
              onNodeMouseEnter={(_, node) => {
                if (
                  relationSourceId &&
                  !node.id.startsWith('bnd-') &&
                  !node.id.startsWith('sum-') &&
                  node.id !== relationSourceId
                ) {
                  setHoveredRelationTargetId(node.id);
                }
              }}
              onNodeMouseLeave={(_, node) => {
                if (hoveredRelationTargetId === node.id) {
                  setHoveredRelationTargetId(null);
                }
              }}
              onNodeClick={(e, node) => {
                if (node.id.startsWith('bnd-') || node.id.startsWith('sum-')) return;
                if (node.id === editingIdRef.current) return;
                setContextMenu(null);

                // 如果处于连接绘制模式，点击目标节点直接创建连接并选中该连接线
                if (relationSourceId) {
                  const srcId = relationSourceId;
                  setRelationSourceId(null);
                  setRelationCursorPos(null);
                  setHoveredRelationTargetId(null);
                  if (srcId !== node.id) {
                    let createdRelId = '';
                    applyMutation((prev) => {
                      const res = addRelation(prev, srcId, node.id);
                      createdRelId = res.relationId;
                      return res.doc;
                    });
                    if (createdRelId) {
                      setSelectedRelationId(createdRelId);
                      setHasActiveSelection(false);
                      setMultiSelectedIds(new Set());
                      setSelectionSwitchTick((t) => t + 1);
                    }
                  }
                  focusCanvas(node.id);
                  return;
                }

                setSelectedRelationId(null);
                setSelectedSummaryId(null);

                // Shift / Ctrl 多选支持
                if (e.shiftKey || e.ctrlKey || e.metaKey) {
                  setMultiSelectedIds((prev) => {
                    const next = new Set(prev);
                    if (next.size === 0 && hasActiveSelectionRef.current && selectedId) {
                      next.add(selectedId);
                    }
                    if (next.has(node.id)) next.delete(node.id);
                    else next.add(node.id);
                    return next;
                  });
                } else {
                  setMultiSelectedIds(new Set([node.id]));
                }

                setSelectedId(node.id);
                setHasActiveSelection(true);
                setSelectionSwitchTick((t) => t + 1);
                focusCanvas(node.id);
              }}
              onNodeDrag={(_, node) => {
                setDropIntent(findDropIntent(node));
              }}
              onNodeDragStop={(_, node) => {
                const intent = findDropIntent(node);
                setDropIntent(null);
                if (!intent || intent.targetId === node.id) return;
                applyMutation((prev) => {
                  if (intent.zone === 'child') {
                    let targetSide: 'left' | 'right' | undefined;
                    if (prev.layout === 'balanced' && intent.targetId === prev.rootId) {
                      const rootLn = layoutRef.current.nodeMap.get(prev.rootId);
                      const rootCenterX = rootLn ? rootLn.x + rootLn.width / 2 : 0;
                      targetSide = node.position.x < rootCenterX ? 'left' : 'right';
                    }
                    return reparentNode(prev, node.id, intent.targetId, undefined, targetSide);
                  }
                  const targetParentId = findParentId(prev, intent.targetId);
                  if (!targetParentId) return prev;
                  const parent = prev.nodes[targetParentId];
                  if (!parent) return prev;
                  const targetIdx = parent.childrenIds.indexOf(intent.targetId);
                  if (targetIdx === -1) return prev;
                  let insertIndex = intent.zone === 'before' ? targetIdx : targetIdx + 1;
                  const oldParentId = findParentId(prev, node.id);
                  if (oldParentId === targetParentId) {
                    const oldIdx = parent.childrenIds.indexOf(node.id);
                    if (oldIdx !== -1 && oldIdx < insertIndex) {
                      insertIndex -= 1;
                    }
                  }
                  let targetSide: 'left' | 'right' | undefined;
                  if (prev.layout === 'balanced' && targetParentId === prev.rootId) {
                    const siblingLn = layoutRef.current.nodeMap.get(intent.targetId);
                    if (siblingLn?.side === 'left' || siblingLn?.side === 'right') {
                      targetSide = siblingLn.side;
                    }
                  }
                  return reparentNode(prev, node.id, targetParentId, insertIndex, targetSide);
                });
              }}
              proOptions={{ hideAttribution: true }}
            >
              <style>{`
                .react-flow__node-mindmapNode,
                .react-flow__node-mindmapNode:hover,
                .react-flow__node-mindmapNode.selected,
                .react-flow__node-mindmapSummary,
                .react-flow__node-mindmapBoundary {
                  box-shadow: none !important;
                }
              `}</style>
              <Background
                variant={BackgroundVariant.Dots}
                gap={22}
                size={1}
                color={effectiveMapDark ? '#334155' : '#E2E8F0'}
              />
              {minimapOpen && (
                <MiniMap
                  pannable
                  zoomable
                  nodeStrokeWidth={2}
                  style={{ width: 176, height: 112 }}
                  bgColor={isDark ? '#1E293B' : '#F8FAFC'}
                  maskColor={isDark ? 'rgba(15, 23, 42, 0.58)' : 'rgba(148, 163, 184, 0.22)'}
                  nodeColor={(n) => {
                    if (n.type === 'mindmapBoundary' || n.type === 'mindmapSummary') {
                      return 'transparent';
                    }
                    const d = n.data as CustomNodeData | undefined;
                    if (d?.isRoot) return preset.rootBg;
                    return d?.layoutNode?.branchColor ?? (isDark ? '#64748B' : '#94A3B8');
                  }}
                  className="!bottom-16 !right-4 !m-0 !overflow-hidden !rounded-xl !border !border-[var(--border-default)] !shadow-lg"
                />
              )}
            </ReactFlow>

            {/* 右下角白板风格缩放与抓手胶囊（窄屏自动折叠 +/- 到菜单内，仅导图模式显示） */}
            {viewMode === 'map' && (
              <div
                onMouseDown={(e) => e.stopPropagation()}
                className="pointer-events-auto absolute right-4 bottom-4 z-20 flex items-center gap-0.5 rounded-xl border border-[var(--border-default)] bg-[var(--bg-elevated)]/95 px-1.5 py-1 text-[var(--fg-secondary)] shadow-[var(--shadow-md)] backdrop-blur-md"
              >
                <button
                  type="button"
                  title={handPanMode ? t('editor.zoom.handMode') : t('editor.zoom.selectMode')}
                  aria-label={handPanMode ? t('editor.zoom.handMode') : t('editor.zoom.selectMode')}
                  onClick={() => setHandPanMode((v) => !v)}
                  className={`flex h-8 w-8 items-center justify-center rounded-lg transition-colors cursor-pointer ${
                    handPanMode
                      ? 'bg-[var(--accent-soft,rgba(37,99,235,0.12))] text-[var(--accent)]'
                      : 'text-[var(--fg-primary)] hover:bg-[var(--bg-hover)]'
                  }`}
                >
                  <Hand className="h-4 w-4" />
                </button>
                <div className="mx-0.5 h-4 w-px bg-[var(--border-subtle)]" />
                {!isCompactZoom && (
                  <button
                    type="button"
                    title={t('editor.zoom.zoomOut')}
                    aria-label={t('editor.zoom.zoomOut')}
                    onClick={() => void zoomOut({ duration: 150 })}
                    className="flex h-8 w-8 items-center justify-center rounded-lg transition-colors hover:bg-[var(--bg-hover)] hover:text-[var(--fg-primary)] cursor-pointer"
                  >
                    <ZoomOut className="h-4 w-4" />
                  </button>
                )}
                <div
                  className="relative"
                  onMouseEnter={openZoomMenuByHover}
                  onMouseLeave={scheduleZoomMenuClose}
                >
                  <button
                    type="button"
                    title={t('editor.zoom.zoomOptions')}
                    onClick={() => setZoomMenuOpen((v) => !v)}
                    className={`flex h-8 min-w-12 items-center justify-center rounded-lg px-2 text-center font-mono text-[12px] font-medium tabular-nums transition-colors cursor-pointer ${
                      zoomMenuOpen
                        ? 'bg-[var(--accent-soft,rgba(37,99,235,0.12))] text-[var(--accent)]'
                        : 'text-[var(--fg-primary)] hover:bg-[var(--bg-hover)]'
                    }`}
                  >
                    {Math.round(zoomLevel * 100)}%
                  </button>
                  {zoomMenuOpen && (
                    <div
                      onMouseDown={(e) => e.stopPropagation()}
                      className={`absolute bottom-full z-30 pb-2 ${
                        isCompactZoom ? '-right-2' : '-right-11'
                      }`}
                    >
                      <div className="w-[216px] rounded-xl border border-[var(--border-default)] bg-[var(--bg-elevated)] p-1.5 text-[13px] text-[var(--fg-primary)] shadow-[var(--shadow-lg)]">
                        {isCompactZoom && (
                          <>
                            <div className="flex items-center justify-between gap-1 px-1.5 pb-1.5">
                              <button
                                type="button"
                                title={t('editor.zoom.zoomOut')}
                                aria-label={t('editor.zoom.zoomOut')}
                                onClick={() => void zoomOut({ duration: 150 })}
                                className="flex h-7 w-7 items-center justify-center rounded-lg text-[var(--fg-secondary)] transition-colors hover:bg-[var(--bg-hover)] hover:text-[var(--fg-primary)] cursor-pointer"
                              >
                                <ZoomOut className="h-3.5 w-3.5" />
                              </button>
                              <span className="font-mono text-[12px] font-medium tabular-nums text-[var(--fg-muted)]">
                                {Math.round(zoomLevel * 100)}%
                              </span>
                              <button
                                type="button"
                                title={t('editor.zoom.zoomIn')}
                                aria-label={t('editor.zoom.zoomIn')}
                                onClick={() => void zoomIn({ duration: 150 })}
                                className="flex h-7 w-7 items-center justify-center rounded-lg text-[var(--fg-secondary)] transition-colors hover:bg-[var(--bg-hover)] hover:text-[var(--fg-primary)] cursor-pointer"
                              >
                                <ZoomIn className="h-3.5 w-3.5" />
                              </button>
                            </div>
                            <div className="my-1 h-px bg-[var(--border-subtle)]" />
                          </>
                        )}
                        <button
                          type="button"
                          onClick={() => {
                            void zoomTo(1, { duration: 180 });
                            setZoomMenuOpen(false);
                          }}
                          className="flex w-full items-center justify-between rounded-lg px-2.5 py-1.5 text-left transition-colors hover:bg-[var(--bg-hover)] cursor-pointer"
                        >
                          <span className="truncate">{t('editor.zoom.zoomTo100')}</span>
                        </button>
                        <button
                          type="button"
                          onClick={() => {
                            void fitView({ padding: 0.28, maxZoom: 1, duration: 200 });
                            setZoomMenuOpen(false);
                          }}
                          className="flex w-full items-center justify-between rounded-lg px-2.5 py-1.5 text-left transition-colors hover:bg-[var(--bg-hover)] cursor-pointer"
                        >
                          <span className="truncate">{t('editor.zoom.fitCanvas')}</span>
                        </button>
                        <div className="my-1 h-px bg-[var(--border-subtle)]" />
                        {[0.5, 0.75, 1.25, 1.5, 2].map((z) => (
                          <button
                            key={z}
                            type="button"
                            onClick={() => {
                              void zoomTo(z, { duration: 180 });
                              setZoomMenuOpen(false);
                            }}
                            className="flex w-full items-center justify-between rounded-lg px-2.5 py-1 text-left transition-colors hover:bg-[var(--bg-hover)] cursor-pointer"
                          >
                            <span className="font-mono text-[12px] tabular-nums">
                              {Math.round(z * 100)}%
                            </span>
                          </button>
                        ))}
                      </div>
                    </div>
                  )}
                </div>
                {!isCompactZoom && (
                  <button
                    type="button"
                    title={t('editor.zoom.zoomIn')}
                    aria-label={t('editor.zoom.zoomIn')}
                    onClick={() => void zoomIn({ duration: 150 })}
                    className="flex h-8 w-8 items-center justify-center rounded-lg transition-colors hover:bg-[var(--bg-hover)] hover:text-[var(--fg-primary)] cursor-pointer"
                  >
                    <ZoomIn className="h-4 w-4" />
                  </button>
                )}
              </div>
            )}

            {/* 右键上下文菜单 */}
            {contextMenu && doc.nodes[contextMenu.nodeId] && (
              <MindmapContextMenu
                x={contextMenu.x}
                y={contextMenu.y}
                isRoot={
                  contextMenu.nodeId === doc.rootId || contextMenu.nodeId === effectiveFocusRoot
                }
                hasChildren={doc.nodes[contextMenu.nodeId]!.childrenIds.length > 0}
                isCollapsed={doc.nodes[contextMenu.nodeId]!.collapsed}
                hasTask={Boolean(doc.nodes[contextMenu.nodeId]!.task)}
                hasClipboard={Boolean(clipboardRef.current)}
                readOnly={isReadOnly}
                onClose={() => setContextMenu(null)}
                onAddChild={() => handleAddChild(contextMenu.nodeId)}
                onAddSibling={() => handleAddSibling(contextMenu.nodeId)}
                onInsertParent={() => handleInsertParent(contextMenu.nodeId)}
                onCopy={() => handleCopy(contextMenu.nodeId)}
                onCut={() => handleCut(contextMenu.nodeId)}
                onPaste={() => void handlePaste(contextMenu.nodeId)}
                onDuplicate={() => handleDuplicate(contextMenu.nodeId)}
                onStartRelation={() => setRelationSourceId(contextMenu.nodeId)}
                onAddSummary={() => handleAddSummaryForNode(contextMenu.nodeId)}
                onToggleBoundary={() =>
                  applyMutation((prev) => toggleBoundary(prev, contextMenu.nodeId))
                }
                onToggleTask={() =>
                  applyMutation((prev) => toggleNodeTaskEnabled(prev, contextMenu.nodeId))
                }
                onToggleCollapse={() => handleToggleCollapse(contextMenu.nodeId)}
                onFocusBranch={() => {
                  setFocusRootId(contextMenu.nodeId);
                  setTimeout(() => void fitView({ padding: 0.25, maxZoom: 1 }), 60);
                }}
                onDeleteSingle={() => handleDeleteSingle(contextMenu.nodeId)}
                onDeleteSubtree={() => handleDeleteSubtree(contextMenu.nodeId)}
              />
            )}
          </div>

        {/* 全局主题与上下文样式设置面板（全局样式 + 连接线样式 / 主题样式） */}
        {showThemePanel && !showSearch && (
          <MindmapThemePanel
            layout={doc.layout}
            layoutDensity={doc.layoutDensity ?? 'default'}
            edgeStyle={doc.edgeStyle ?? 'step'}
            branchLineColor={doc.branchLineColor}
            branchLineStyle={doc.branchLineStyle}
            rainbowLines={Boolean(doc.rainbowLines)}
            colorPresetId={doc.colorPresetId}
            canvasBg={doc.canvasBg}
            readOnly={isReadOnly}
            selectedRelation={selectedRelation}
            selectedSummary={selectedSummary}
            selectedNode={hasActiveSelection && selectedNode ? selectedNode : null}
            selectionSwitchTick={selectionSwitchTick}
            isSelectedNodeRoot={Boolean(
              selectedNode &&
                (selectedNode.id === doc.rootId || selectedNode.id === effectiveFocusRoot)
            )}
            multiSelectCount={multiSelectedIds.size}
            onLayoutChange={(nextLayout) => {
              applyMutation((prev) => ({ ...prev, layout: nextLayout }));
              setTimeout(() => void fitView({ padding: 0.25, maxZoom: 1 }), 60);
            }}
            onLayoutDensityChange={(nextDensity) => {
              applyMutation((prev) => ({ ...prev, layoutDensity: nextDensity }));
            }}
            onEdgeStyleChange={(nextEdgeStyle) =>
              applyMutation((prev) => ({ ...prev, edgeStyle: nextEdgeStyle }))
            }
            onBranchLineColorChange={(nextColor) =>
              applyMutation((prev) => {
                if (nextColor) return { ...prev, branchLineColor: nextColor, rainbowLines: false };
                const { branchLineColor: _cleared, ...rest } = prev;
                return rest;
              })
            }
            onBranchLineStyleChange={(patch) =>
              applyMutation((prev) => ({
                ...prev,
                branchLineStyle: { ...(prev.branchLineStyle ?? {}), ...patch },
              }))
            }
            onRainbowLinesChange={(enabled) =>
              applyMutation((prev) => ({ ...prev, rainbowLines: enabled }))
            }
            onUpdateNodeBranchLine={(patch) => {
              const targets =
                multiSelectedIds.size > 1
                  ? Array.from(multiSelectedIds)
                  : selectedNode
                    ? [selectedNode.id]
                    : [];
              if (targets.length === 0) return;
              applyMutation((prev) => {
                const nextNodes = { ...prev.nodes };
                for (const id of targets) {
                  const n = nextNodes[id];
                  if (!n) continue;
                  const nextBranchLine = { ...(n.style?.branchLine ?? {}), ...patch };
                  if (patch.color === undefined && Object.prototype.hasOwnProperty.call(patch, 'color')) {
                    delete nextBranchLine.color;
                  }
                  nextNodes[id] = {
                    ...n,
                    style: { ...(n.style ?? {}), branchLine: nextBranchLine },
                  };
                }
                return { ...prev, nodes: nextNodes };
              });
            }}
            onColorPresetChange={(nextPresetId) =>
              applyMutation((prev) => {
                const {
                  canvasBg: _clearedBg,
                  branchLineColor: _clearedLine,
                  rainbowLines: _clearedRainbow,
                  ...rest
                } = prev;
                return { ...rest, colorPresetId: nextPresetId };
              })
            }
            onCanvasBgChange={(nextBg) =>
              applyMutation((prev) => {
                if (nextBg) return { ...prev, canvasBg: nextBg };
                const { canvasBg: _cleared, ...rest } = prev;
                return rest;
              })
            }
            onApplyGlobalDefault={(style) => {
              applyMutation((prev) => {
                const {
                  canvasBg: _clearedBg,
                  layoutDensity: _d,
                  branchLineColor: _clearedLine,
                  branchLineStyle: _clearedStyle,
                  rainbowLines: _clearedRainbow,
                  ...rest
                } = prev;
                return {
                  ...rest,
                  layout: style.layout,
                  ...(style.layoutDensity ? { layoutDensity: style.layoutDensity } : {}),
                  colorPresetId: style.colorPresetId,
                  ...(style.canvasBg ? { canvasBg: style.canvasBg } : {}),
                  edgeStyle: style.edgeStyle,
                  ...(style.branchLineColor ? { branchLineColor: style.branchLineColor } : {}),
                  ...(style.branchLineStyle ? { branchLineStyle: style.branchLineStyle } : {}),
                  ...(style.rainbowLines !== undefined ? { rainbowLines: style.rainbowLines } : {}),
                };
              });
              setTimeout(() => void fitView({ padding: 0.25, maxZoom: 1 }), 60);
            }}
            onResetAllNodeStyles={() => {
              applyMutation((prev) => {
                const nextNodes = { ...prev.nodes };
                let changed = false;
                for (const [id, n] of Object.entries(nextNodes)) {
                  if (n.branchColor || n.style) {
                    const { branchColor: _b, style: _s, ...rest } = n;
                    nextNodes[id] = rest;
                    changed = true;
                  }
                }
                return changed ? { ...prev, nodes: nextNodes } : prev;
              });
            }}
            onUpdateNodeStyle={handleBatchUpdateStyle}
            onApplyNodeStyleToSiblings={() => {
              if (!selectedNode) return;
              const pId = findParentId(docRef.current, selectedNode.id, parentMap);
              if (!pId) return;
              const parent = docRef.current.nodes[pId];
              if (!parent) return;
              applyMutation((prev) => {
                const nextNodes = { ...prev.nodes };
                for (const sibId of parent.childrenIds) {
                  const sib = nextNodes[sibId];
                  if (!sib) continue;
                  nextNodes[sibId] = {
                    ...sib,
                    ...(selectedNode.branchColor
                      ? { branchColor: selectedNode.branchColor }
                      : {}),
                    ...(selectedNode.style ? { style: { ...selectedNode.style } } : {}),
                  };
                }
                return { ...prev, nodes: nextNodes };
              });
            }}
            onResetSelectedNodeStyle={() => {
              const targets =
                multiSelectedIds.size > 1
                  ? Array.from(multiSelectedIds)
                  : selectedNode
                    ? [selectedNode.id]
                    : [];
              if (targets.length === 0) return;
              applyMutation((prev) => {
                const nextNodes = { ...prev.nodes };
                for (const id of targets) {
                  const n = nextNodes[id];
                  if (!n) continue;
                  const { branchColor: _b, style: _s, ...rest } = n;
                  nextNodes[id] = rest;
                }
                return { ...prev, nodes: nextNodes };
              });
            }}
            onUpdateRelation={(rid, patch) =>
              applyMutation((prev) => updateRelation(prev, rid, patch))
            }
            onDeleteRelation={(rid) => {
              setSelectedRelationId((cur) => (cur === rid ? null : cur));
              applyMutation((prev) => deleteRelation(prev, rid));
            }}
            onUpdateSummaryStyle={(sid, stylePatch) =>
              applyMutation((prev) => updateSummaryStyle(prev, sid, stylePatch))
            }
            onResetSummaryStyle={(sid) =>
              applyMutation((prev) => updateSummary(prev, sid, { style: undefined }))
            }
            onDeleteSummary={(sid) => {
              setSelectedSummaryId((cur) => (cur === sid ? null : cur));
              applyMutation((prev) => deleteSummary(prev, sid));
            }}
            onClose={() => setShowThemePanel(false)}
          />
        )}

        {/* 搜索与替换浮窗（导图和大纲双视图通用） */}
        {showSearch && (
          <MindmapSearchBar
            query={searchQuery}
            replaceText={replaceText}
            matchCount={searchMatches.length}
            currentIndex={safeSearchIdx}
            readOnly={isReadOnly}
            onQueryChange={(q) => {
              setSearchQuery(q);
              setSearchIdx(0);
            }}
            onReplaceTextChange={setReplaceText}
            onPrev={() =>
              setSearchIdx((i) =>
                searchMatches.length > 0
                  ? (i - 1 + searchMatches.length) % searchMatches.length
                  : 0
              )
            }
            onNext={() =>
              setSearchIdx((i) => (searchMatches.length > 0 ? (i + 1) % searchMatches.length : 0))
            }
            onReplaceCurrent={() => {
              if (!currentSearchMatchId || !searchQuery) return;
              const node = doc.nodes[currentSearchMatchId];
              if (!node) return;
              const escaped = searchQuery.replace(/[.*+?^${}()|[\]\\]/g, '\\$&');
              const nextText = node.text.replace(new RegExp(escaped, 'gi'), replaceText);
              applyMutation((prev) => updateNode(prev, currentSearchMatchId, { text: nextText }));
            }}
            onReplaceAll={() => {
              if (!searchQuery || searchMatches.length === 0) return;
              const escaped = searchQuery.replace(/[.*+?^${}()|[\]\\]/g, '\\$&');
              const re = new RegExp(escaped, 'gi');
              applyMutation((prev) => {
                const nextNodes = { ...prev.nodes };
                for (const id of searchMatches) {
                  const n = nextNodes[id];
                  if (n) nextNodes[id] = { ...n, text: n.text.replace(re, replaceText) };
                }
                return { ...prev, nodes: nextNodes };
              });
            }}
            onClose={() => {
              setShowSearch(false);
              focusCanvas();
            }}
          />
        )}

        {/* 底部纯图标样式悬浮条：导图模式下统一复用一份工具条，按选中对象（节点 / 概要 / 连接线）显示通用功能图标 */}
        {viewMode === 'map' &&
          !isReadOnly &&
          (selectedRelation || selectedSummary || (hasActiveSelection && selectedNode)) && (
          <MindmapBottomBar
            stageWidth={stageWidth}
            reservedRightWidth={reservedZoomW}
            node={hasActiveSelection && selectedNode ? selectedNode : null}
            summary={selectedSummary}
            relation={selectedRelation}
            isRoot={Boolean(
              selectedNode &&
                (selectedNode.id === doc.rootId || selectedNode.id === effectiveFocusRoot)
            )}
            multiSelectCount={hasActiveSelection ? multiSelectedIds.size : 0}
            allMultiSelectedHaveTask={
              hasActiveSelection &&
              multiSelectedIds.size > 1 &&
              Array.from(multiSelectedIds).every((id) => Boolean(doc.nodes[id]?.task))
            }
            hasBoundary={hasBoundaryOnSelected}
            isRelationMode={Boolean(relationSourceId)}
            linkSuggestions={linkSuggestions}
            onUpdateNode={(patch) => {
              if (!selectedNode) return;
              applyMutation((prev) => updateNode(prev, selectedNode.id, patch));
            }}
            onBatchUpdateStyle={handleBatchUpdateStyle}
            onBatchToggleMarker={(markerId) => {
              if (!selectedNode) return;
              const targets =
                multiSelectedIds.size > 1 ? Array.from(multiSelectedIds) : [selectedNode.id];
              applyMutation((prev) => {
                const nextNodes = { ...prev.nodes };
                for (const id of targets) {
                  const n = nextNodes[id];
                  if (!n) continue;
                  const nextMarkers = toggleMarkerInList(n.markers, markerId);
                  nextNodes[id] = {
                    ...n,
                    markers: nextMarkers.length > 0 ? nextMarkers : undefined,
                  };
                }
                return { ...prev, nodes: nextNodes };
              });
            }}
            onUpdateSummaryStyle={(sid, stylePatch) =>
              applyMutation((prev) => updateSummaryStyle(prev, sid, stylePatch))
            }
            onResetSummaryStyle={(sid) =>
              applyMutation((prev) => updateSummary(prev, sid, { style: undefined }))
            }
            onDeleteSummary={(sid) => {
              setSelectedSummaryId((cur) => (cur === sid ? null : cur));
              applyMutation((prev) => deleteSummary(prev, sid));
            }}
            onUpdateRelation={(rid, patch) =>
              applyMutation((prev) => updateRelation(prev, rid, patch))
            }
            onDeleteRelation={(rid) => {
              setSelectedRelationId((cur) => (cur === rid ? null : cur));
              applyMutation((prev) => deleteRelation(prev, rid));
            }}
            onCopy={() => selectedNode && handleCopy(selectedNode.id)}
            onPaste={() => selectedNode && void handlePaste(selectedNode.id)}
            hasClipboard={Boolean(clipboardRef.current)}
            onAddChild={() => selectedNode && handleAddChild(selectedNode.id)}
            onAddSibling={() => selectedNode && handleAddSibling(selectedNode.id)}
            onInsertParent={() => selectedNode && handleInsertParent(selectedNode.id)}
            onEditDescription={() => selectedNode && openNoteEditor(selectedNode.id)}
            onToggleTask={() => {
              if (!selectedNode) return;
              if (multiSelectedIds.size > 1) {
                const targets = Array.from(multiSelectedIds);
                const allHave = targets.every((id) => Boolean(docRef.current.nodes[id]?.task));
                applyMutation((prev) => {
                  let cur = prev;
                  for (const id of targets) {
                    cur = toggleNodeTaskEnabled(cur, id, !allHave);
                  }
                  return cur;
                });
              } else {
                applyMutation((prev) => toggleNodeTaskEnabled(prev, selectedNode.id));
              }
            }}
            onStartRelation={() =>
              selectedNode &&
              setRelationSourceId((cur) => (cur ? null : selectedNode.id))
            }
            onAddSummary={() => selectedNode && handleAddSummaryForNode(selectedNode.id)}
            onToggleBoundary={() =>
              selectedNode &&
              applyMutation((prev) => toggleBoundary(prev, selectedNode.id))
            }
            onFocusBranch={() => {
              if (!selectedNode) return;
              setFocusRootId(selectedNode.id);
              setTimeout(() => void fitView({ padding: 0.25, maxZoom: 1 }), 60);
            }}
            onDeleteSingle={() => selectedNode && handleDeleteSingle(selectedNode.id)}
            onDeleteSubtree={() => selectedNode && handleDeleteSubtree(selectedNode.id)}
          />
        )}
      </div>

      {/* 导入导出弹窗（OPML / Markdown / SVG） */}
      <MindmapIoDialog
        open={ioModal.open}
        mode={ioModal.mode}
        text={ioModal.text}
        doc={doc}
        layout={layoutResult}
        isDark={isDark}
        onOpenChange={(open) => setIoModal((s) => ({ ...s, open }))}
        onModeAndTextChange={(mode, text) => setIoModal({ open: true, mode, text })}
        onTextChange={(text) => setIoModal((s) => ({ ...s, text }))}
        onImportSubmit={handleImportSubmit}
        onSaveExport={onSaveExport}
      />

      {/* 快捷键速查弹窗 */}
      <MindmapShortcutDialog open={showShortcuts} onOpenChange={setShowShortcuts} />

      {/* 演示放映模式 */}
      <MindmapPresentationModal
        open={showPresentation}
        doc={doc}
        isDark={isDark}
        getWindowFullscreen={getWindowFullscreen}
        setWindowFullscreen={setWindowFullscreen}
        onClose={() => {
          setShowPresentation(false);
          focusCanvas();
        }}
      />
    </div>
  );
};

export const MindmapEditor: React.FC<MindmapEditorProps> = (props) => (
  <ReactFlowProvider>
    <MindmapInner {...props} />
  </ReactFlowProvider>
);
