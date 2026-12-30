import React, { useCallback, useEffect, useLayoutEffect, useRef, useState } from 'react';
import {
  Bold,
  Check,
  ChevronRight,
  Italic,
  Paintbrush,
  Palette,
  RotateCcw,
  Strikethrough,
  Trash2,
  Underline,
  X,
} from 'lucide-react';
import {
  getMindmapColorPreset,
  loadMindmapDefaultStyle,
  MINDMAP_COLOR_PRESETS,
  saveMindmapDefaultStyle,
  type MindmapDefaultStyle,
} from '../model';
import {
  loadMindmapCustomColors,
  MindmapCustomColorSection,
  saveMindmapCustomColors,
} from './MindmapCustomColorSection';
import type {
  MindmapBranchLineConfig,
  MindmapEdgeStyle,
  MindmapLayoutDensity,
  MindmapLayoutType,
  MindmapLineDash,
  MindmapLineMarker,
  MindmapLineWidth,
  MindmapNode,
  MindmapNodeShape,
  MindmapNodeStyle,
  MindmapRelation,
  MindmapRelationMarker,
  MindmapSummary,
  MindmapSummaryBorderStyle,
  MindmapSummaryStyle,
} from '../types';

export interface MindmapThemePanelProps {
  readonly layout: MindmapLayoutType;
  readonly layoutDensity: MindmapLayoutDensity;
  readonly edgeStyle: MindmapEdgeStyle;
  readonly branchLineColor?: string;
  readonly branchLineStyle?: MindmapBranchLineConfig;
  readonly rainbowLines?: boolean;
  readonly colorPresetId: string;
  readonly canvasBg?: string;
  readonly readOnly: boolean;
  /** 当前选中的连接线（优先级高于节点，选中时第二 Tab 自动变为「连接线样式」） */
  readonly selectedRelation: MindmapRelation | null;
  /** 当前选中的概要（选中时第二 Tab 自动变为「概要样式」） */
  readonly selectedSummary?: MindmapSummary | null;
  /** 当前选中的节点（未选连接线和概要且有选中节点时，第二 Tab 自动变为「主题样式」） */
  readonly selectedNode: MindmapNode | null;
  /** 每次画布主动选中节点或连接线时递增，用于驱动已打开的面板自动切到上下文 Tab */
  readonly selectionSwitchTick?: number;
  readonly isSelectedNodeRoot?: boolean;
  readonly multiSelectCount?: number;
  readonly onLayoutChange: (layout: MindmapLayoutType) => void;
  readonly onLayoutDensityChange: (density: MindmapLayoutDensity) => void;
  readonly onEdgeStyleChange: (edgeStyle: MindmapEdgeStyle) => void;
  readonly onBranchLineColorChange: (color: string | undefined) => void;
  readonly onBranchLineStyleChange: (patch: Partial<MindmapBranchLineConfig>) => void;
  readonly onRainbowLinesChange: (enabled: boolean) => void;
  readonly onUpdateNodeBranchLine: (patch: Partial<MindmapBranchLineConfig>) => void;
  readonly onColorPresetChange: (presetId: string) => void;
  readonly onCanvasBgChange: (canvasBg: string | undefined) => void;
  readonly onApplyGlobalDefault?: (style: MindmapDefaultStyle) => void;
  readonly onResetAllNodeStyles: () => void;
  readonly onUpdateNodeStyle: (patch: Partial<MindmapNodeStyle>, branchColor?: string) => void;
  readonly onApplyNodeStyleToSiblings?: () => void;
  readonly onResetSelectedNodeStyle?: () => void;
  readonly onUpdateRelation: (
    relationId: string,
    patch: Partial<Omit<MindmapRelation, 'id' | 'fromNodeId' | 'toNodeId'>>
  ) => void;
  readonly onDeleteRelation: (relationId: string) => void;
  readonly onUpdateSummaryStyle?: (
    summaryId: string,
    patch: Partial<MindmapSummaryStyle>
  ) => void;
  readonly onResetSummaryStyle?: (summaryId: string) => void;
  readonly onDeleteSummary?: (summaryId: string) => void;
  readonly onClose: () => void;
}

type SubPanelKey =
  | 'layout'
  | 'density'
  | 'preset'
  | 'canvasBg'
  | 'edgeStyle'
  | 'branchLineDash'
  | 'branchStartMarker'
  | 'branchEndMarker'
  | 'branchLineWidth'
  | 'branchLineColor'
  | 'nodeEdgeStyle'
  | 'nodeBranchLineDash'
  | 'nodeBranchStartMarker'
  | 'nodeBranchEndMarker'
  | 'nodeBranchLineWidth'
  | 'nodeBranchLineColor'
  | 'relLabelOrientation'
  | 'relDash'
  | 'relStartMarker'
  | 'relEndMarker'
  | 'relWidth'
  | 'relColor'
  | 'summaryShape'
  | 'summaryBorderStyle'
  | 'summaryBorderColor'
  | 'summaryFill'
  | 'summaryTextColor'
  | 'summaryBracketDash'
  | 'summaryBracketMarker'
  | 'summaryBracketColor'
  | 'nodeShape'
  | 'nodeFill'
  | 'nodeBorder'
  | null;

const LINE_DASH_OPTIONS: readonly { id: MindmapLineDash; label: string; dash?: string }[] = [
  { id: 'solid', label: '实线' },
  { id: 'dashed', label: '虚线', dash: '5 3' },
  { id: 'dotted', label: '点线', dash: '1.5 3' },
];

const LINE_WIDTH_OPTIONS: readonly { id: MindmapLineWidth; label: string; px: number }[] = [
  { id: 'thin', label: '细', px: 1.5 },
  { id: 'medium', label: '中', px: 2.25 },
  { id: 'thick', label: '粗', px: 3.25 },
];

const DENSITY_OPTIONS: readonly { id: MindmapLayoutDensity; label: string }[] = [
  { id: 'compact', label: '紧凑' },
  { id: 'default', label: '默认' },
  { id: 'relaxed', label: '宽松' },
];

const CANVAS_BG_SWATCHES: readonly { color: string; label: string }[] = [
  { color: '#FFFFFF', label: '纯白' },
  { color: '#F8FAFC', label: '浅灰' },
  { color: '#FAF5EC', label: '暖米' },
  { color: '#F3F9FF', label: '晴空' },
  { color: '#F4FBF6', label: '薄荷' },
  { color: '#FAF6FF', label: '淡紫' },
  { color: '#FFF7F2', label: '浅桃' },
  { color: '#FEFCE8', label: '暖黄' },
  { color: '#1E293B', label: '深蓝灰' },
  { color: '#121316', label: '极夜黑' },
  { color: '#0B1120', label: '午夜蓝' },
  { color: '#140E1F', label: '暗夜紫' },
];

const LAYOUT_OPTIONS: readonly {
  id: MindmapLayoutType;
  label: string;
  preview: React.ReactNode;
}[] = [
  {
    id: 'logic-right',
    label: '向右逻辑图',
    preview: (
      <svg width="64" height="36" viewBox="0 0 68 38" fill="none">
        <path d="M 24 19 C 31 19, 31 7, 42 7" stroke="#64748B" strokeWidth="1.5" strokeLinecap="round" />
        <path d="M 24 19 L 42 19" stroke="#64748B" strokeWidth="1.5" strokeLinecap="round" />
        <path d="M 24 19 C 31 19, 31 31, 42 31" stroke="#64748B" strokeWidth="1.5" strokeLinecap="round" />
        <rect x="6" y="14" width="18" height="10" rx="5" fill="#1E293B" />
        <rect x="42" y="3.5" width="20" height="7" rx="3.5" fill="#DCE3EC" />
        <rect x="42" y="15.5" width="20" height="7" rx="3.5" fill="#DCE3EC" />
        <rect x="42" y="27.5" width="20" height="7" rx="3.5" fill="#DCE3EC" />
      </svg>
    ),
  },
  {
    id: 'balanced',
    label: '左右平衡图',
    preview: (
      <svg width="64" height="36" viewBox="0 0 68 38" fill="none">
        <path d="M 43 19 C 47 19, 47 10, 52 10" stroke="#64748B" strokeWidth="1.5" strokeLinecap="round" />
        <path d="M 43 19 C 47 19, 47 28, 52 28" stroke="#64748B" strokeWidth="1.5" strokeLinecap="round" />
        <path d="M 25 19 C 21 19, 21 10, 16 10" stroke="#64748B" strokeWidth="1.5" strokeLinecap="round" />
        <path d="M 25 19 C 21 19, 21 28, 16 28" stroke="#64748B" strokeWidth="1.5" strokeLinecap="round" />
        <rect x="25" y="14" width="18" height="10" rx="5" fill="#1E293B" />
        <rect x="52" y="6.5" width="13" height="7" rx="3.5" fill="#DCE3EC" />
        <rect x="52" y="24.5" width="13" height="7" rx="3.5" fill="#DCE3EC" />
        <rect x="3" y="6.5" width="13" height="7" rx="3.5" fill="#DCE3EC" />
        <rect x="3" y="24.5" width="13" height="7" rx="3.5" fill="#DCE3EC" />
      </svg>
    ),
  },
  {
    id: 'logic-left',
    label: '向左逻辑图',
    preview: (
      <svg width="64" height="36" viewBox="0 0 68 38" fill="none">
        <path d="M 44 19 C 37 19, 37 7, 26 7" stroke="#64748B" strokeWidth="1.5" strokeLinecap="round" />
        <path d="M 44 19 L 26 19" stroke="#64748B" strokeWidth="1.5" strokeLinecap="round" />
        <path d="M 44 19 C 37 19, 37 31, 26 31" stroke="#64748B" strokeWidth="1.5" strokeLinecap="round" />
        <rect x="44" y="14" width="18" height="10" rx="5" fill="#1E293B" />
        <rect x="6" y="3.5" width="20" height="7" rx="3.5" fill="#DCE3EC" />
        <rect x="6" y="15.5" width="20" height="7" rx="3.5" fill="#DCE3EC" />
        <rect x="6" y="27.5" width="20" height="7" rx="3.5" fill="#DCE3EC" />
      </svg>
    ),
  },
  {
    id: 'org-down',
    label: '组织架构图',
    preview: (
      <svg width="64" height="36" viewBox="0 0 68 38" fill="none">
        <path d="M 34 13 V 19 M 13 19 H 55 M 13 19 V 25 M 34 19 V 25 M 55 19 V 25" stroke="#64748B" strokeWidth="1.5" strokeLinecap="round" />
        <rect x="24" y="3" width="20" height="10" rx="5" fill="#1E293B" />
        <rect x="5" y="25" width="16" height="8" rx="4" fill="#DCE3EC" />
        <rect x="26" y="25" width="16" height="8" rx="4" fill="#DCE3EC" />
        <rect x="47" y="25" width="16" height="8" rx="4" fill="#DCE3EC" />
      </svg>
    ),
  },
  {
    id: 'tree-right',
    label: '目录树图',
    preview: (
      <svg width="64" height="36" viewBox="0 0 68 38" fill="none">
        <path d="M 16 12 V 29 Q 16 31 18 31 H 28 M 16 20 Q 16 21 18 21 H 28" stroke="#64748B" strokeWidth="1.5" strokeLinecap="round" />
        <rect x="8" y="3" width="24" height="9" rx="4.5" fill="#1E293B" />
        <rect x="28" y="17.5" width="28" height="7" rx="3.5" fill="#DCE3EC" />
        <rect x="28" y="27.5" width="28" height="7" rx="3.5" fill="#DCE3EC" />
      </svg>
    ),
  },
];

const EDGE_STYLE_OPTIONS: readonly {
  id: MindmapEdgeStyle;
  label: string;
  preview: React.ReactNode;
}[] = [
  {
    id: 'sharp-step',
    label: '直角折线',
    preview: (
      <svg width="26" height="18" viewBox="0 0 28 20" fill="none" stroke="currentColor" strokeWidth="1.7">
        <path d="M3 10H13M13 4V16M13 4H24M13 16H24" strokeLinecap="square" strokeLinejoin="miter" />
      </svg>
    ),
  },
  {
    id: 'step',
    label: '圆角折线',
    preview: (
      <svg width="26" height="18" viewBox="0 0 28 20" fill="none" stroke="currentColor" strokeWidth="1.7">
        <path d="M3 10H12M12 10V7Q12 4 15 4H24M12 10V13Q12 16 15 16H24" strokeLinecap="round" />
      </svg>
    ),
  },
  {
    id: 'bevel-step',
    label: '斜角折线',
    preview: (
      <svg width="26" height="18" viewBox="0 0 28 20" fill="none" stroke="currentColor" strokeWidth="1.7">
        <path d="M3 10H11L16 4H24M11 10L16 16H24" strokeLinecap="round" strokeLinejoin="round" />
      </svg>
    ),
  },
  {
    id: 'bezier',
    label: '曲线',
    preview: (
      <svg width="26" height="18" viewBox="0 0 28 20" fill="none" stroke="currentColor" strokeWidth="1.7">
        <path d="M3 10C12 10 14 4 24 4M3 10C12 10 14 16 24 16" strokeLinecap="round" />
      </svg>
    ),
  },
  {
    id: 'arc',
    label: '弧线',
    preview: (
      <svg width="26" height="18" viewBox="0 0 28 20" fill="none" stroke="currentColor" strokeWidth="1.7">
        <path d="M5 10Q8 4 24 4M5 10Q8 16 24 16" strokeLinecap="round" />
      </svg>
    ),
  },
  {
    id: 'straight',
    label: '直线',
    preview: (
      <svg width="26" height="18" viewBox="0 0 28 20" fill="none" stroke="currentColor" strokeWidth="1.7">
        <path d="M3 10H11L24 4M11 10L24 16" strokeLinecap="round" strokeLinejoin="round" />
      </svg>
    ),
  },
];

const PRESET_CATEGORIES: readonly {
  id: 'minimal' | 'rainbow' | 'light' | 'dark';
  label: string;
}[] = [
  { id: 'minimal', label: '简约' },
  { id: 'rainbow', label: '彩虹色' },
  { id: 'light', label: '浅色' },
  { id: 'dark', label: '深色' },
];

const SHAPE_OPTIONS: readonly { id: MindmapNodeShape; label: string }[] = [
  { id: 'rounded', label: '圆角' },
  { id: 'pill', label: '胶囊' },
  { id: 'underline', label: '下划线' },
  { id: 'rectangle', label: '直角' },
];

const RELATION_COLORS = [
  '#94A3B8',
  '#475569',
  '#DC2626',
  '#EA580C',
  '#EAB308',
  '#16A34A',
  '#2563EB',
  '#9333EA',
];

const NODE_FILL_SWATCHES = [
  '#FFFFFF',
  '#EFF6FF',
  '#F5F3FF',
  '#FDF2F8',
  '#FEF2F2',
  '#FFF7ED',
  '#FEFCE8',
  '#ECFDF5',
  '#F1F5F9',
  '#1E293B',
];

const NODE_BORDER_SWATCHES = [
  '#2563EB',
  '#3B82F6',
  '#8B5CF6',
  '#EC4899',
  '#DC2626',
  '#EA580C',
  '#EAB308',
  '#16A34A',
  '#06B6D4',
  '#64748B',
];

const MARKER_OPTIONS: readonly { id: MindmapRelationMarker; label: string }[] = [
  { id: 'none', label: '无' },
  { id: 'dot', label: '圆点' },
  { id: 'arrow', label: '箭头' },
];

const STROKE_WIDTH_OPTIONS: readonly { value: number; label: string }[] = [
  { value: 1.5, label: '细' },
  { value: 2, label: '中' },
  { value: 3, label: '粗' },
];

export const MindmapThemePanel: React.FC<MindmapThemePanelProps> = ({
  layout,
  layoutDensity,
  edgeStyle,
  branchLineColor,
  branchLineStyle,
  rainbowLines = false,
  colorPresetId,
  canvasBg,
  readOnly,
  selectedRelation,
  selectedSummary = null,
  selectedNode,
  selectionSwitchTick = 0,
  isSelectedNodeRoot = false,
  multiSelectCount = 0,
  onLayoutChange,
  onLayoutDensityChange,
  onEdgeStyleChange,
  onBranchLineColorChange,
  onBranchLineStyleChange,
  onRainbowLinesChange,
  onUpdateNodeBranchLine,
  onColorPresetChange,
  onCanvasBgChange,
  onApplyGlobalDefault,
  onResetAllNodeStyles,
  onUpdateNodeStyle,
  onApplyNodeStyleToSiblings,
  onResetSelectedNodeStyle,
  onUpdateRelation,
  onDeleteRelation,
  onUpdateSummaryStyle,
  onResetSummaryStyle,
  onDeleteSummary,
  onClose,
}) => {
  const hasContext = Boolean(selectedRelation || selectedSummary || selectedNode);
  const contextKind: 'relation' | 'summary' | 'node' | 'none' = selectedRelation
    ? 'relation'
    : selectedSummary
      ? 'summary'
      : selectedNode
        ? 'node'
        : 'none';
  const contextTabLabel =
    contextKind === 'relation'
      ? '连接线样式'
      : contextKind === 'summary'
        ? '概要样式'
        : '主题样式';

  const [activeTab, setActiveTab] = useState<'global' | 'context'>(() =>
    selectedRelation || selectedSummary ? 'context' : 'global'
  );
  const [relLabelDraft, setRelLabelDraft] = useState(selectedRelation?.label ?? '');
  const [openSub, setOpenSub] = useState<SubPanelKey>(null);
  const [subTop, setSubTop] = useState<number>(48);
  const [savedDefault, setSavedDefault] = useState<MindmapDefaultStyle | null>(() =>
    loadMindmapDefaultStyle()
  );
  const [justSaved, setJustSaved] = useState(false);
  const [customColors, setCustomColors] = useState<string[]>(() => loadMindmapCustomColors());
  const [customPickerOpen, setCustomPickerOpen] = useState(false);
  const customPickerOpenRef = useRef(false);
  customPickerOpenRef.current = customPickerOpen;
  const customPickerDraggingRef = useRef(false);

  const handleCommitCustomColor = useCallback((hex: string) => {
    setCustomColors((prev) => {
      const filtered = prev.filter((c) => c.toUpperCase() !== hex.toUpperCase());
      const next = [hex.toUpperCase(), ...filtered].slice(0, 14);
      saveMindmapCustomColors(next);
      return next;
    });
  }, []);

  const handleDeleteCustomColor = useCallback((hex: string) => {
    setCustomColors((prev) => {
      const next = prev.filter((c) => c.toUpperCase() !== hex.toUpperCase());
      saveMindmapCustomColors(next);
      return next;
    });
  }, []);

  const panelRef = useRef<HTMLDivElement | null>(null);
  const subPanelRef = useRef<HTMLDivElement | null>(null);
  const subAnchorRowRef = useRef<HTMLElement | null>(null);
  const subCloseTimerRef = useRef<number | null>(null);
  const prevSwitchTickRef = useRef(selectionSwitchTick);

  const cancelSubClose = useCallback(() => {
    if (subCloseTimerRef.current !== null) {
      window.clearTimeout(subCloseTimerRef.current);
      subCloseTimerRef.current = null;
    }
  }, []);

  const scheduleSubClose = useCallback(() => {
    cancelSubClose();
    subCloseTimerRef.current = window.setTimeout(() => {
      subCloseTimerRef.current = null;
      if (customPickerOpenRef.current || customPickerDraggingRef.current) return;
      setOpenSub(null);
    }, 160);
  }, [cancelSubClose]);

  useEffect(() => () => cancelSubClose(), [cancelSubClose]);

  const updateSubPanelTop = useCallback(() => {
    const panelEl = panelRef.current;
    const subEl = subPanelRef.current;
    const rowEl = subAnchorRowRef.current;
    if (!panelEl || !rowEl) return;
    const panelRect = panelEl.getBoundingClientRect();
    const rowRect = rowEl.getBoundingClientRect();
    const idealTop = Math.round(rowRect.top - panelRect.top - 6);
    const subHeight = subEl ? subEl.getBoundingClientRect().height : 0;
    const maxTop = Math.max(8, Math.round(panelRect.height - subHeight - 8));
    setSubTop(Math.max(8, Math.min(idealTop, maxTop)));
  }, []);

  const openSubPanel = (key: SubPanelKey, rowEl?: HTMLElement | null) => {
    cancelSubClose();
    if (key !== openSub) {
      setCustomPickerOpen(false);
    }
    subAnchorRowRef.current = rowEl ?? null;
    if (rowEl && panelRef.current) {
      const panelRect = panelRef.current.getBoundingClientRect();
      const rowRect = rowEl.getBoundingClientRect();
      setSubTop(Math.max(8, Math.round(rowRect.top - panelRect.top - 6)));
    }
    setOpenSub(key);
  };

  useLayoutEffect(() => {
    if (!openSub) return;
    updateSubPanelTop();
  }, [openSub, customColors.length, updateSubPanelTop]);

  // 面板已打开时：选中节点自动切到「主题样式」，选中连接线切到「连接线样式」，选中概要切到「概要样式」；清空选中切回「全局样式」
  useEffect(() => {
    setOpenSub(null);
    if (selectedRelation) {
      setRelLabelDraft(selectedRelation.label ?? '');
    }
    if (!selectedRelation && !selectedSummary && !selectedNode) {
      setActiveTab('global');
      prevSwitchTickRef.current = selectionSwitchTick;
      return;
    }
    if (selectionSwitchTick !== prevSwitchTickRef.current) {
      prevSwitchTickRef.current = selectionSwitchTick;
      setActiveTab('context');
    }
  }, [selectedRelation, selectedSummary, selectedNode, selectionSwitchTick]);

  const effectiveTab: 'global' | 'context' =
    activeTab === 'context' && hasContext ? 'context' : 'global';

  const curPreset = getMindmapColorPreset(colorPresetId);
  const curLayoutOpt = LAYOUT_OPTIONS.find((o) => o.id === layout) ?? LAYOUT_OPTIONS[0]!;
  const curDensityOpt =
    DENSITY_OPTIONS.find((o) => o.id === layoutDensity) ?? DENSITY_OPTIONS[1]!;
  const effectiveCanvasBg = canvasBg ?? curPreset.canvasBg ?? '#FFFFFF';
  const curEdgeOpt = EDGE_STYLE_OPTIONS.find((o) => o.id === edgeStyle) ?? EDGE_STYLE_OPTIONS[0]!;
  const globalDash: MindmapLineDash = branchLineStyle?.lineDash ?? 'solid';
  const globalStartMarker: MindmapLineMarker = branchLineStyle?.startMarker ?? 'none';
  const globalEndMarker: MindmapLineMarker = branchLineStyle?.endMarker ?? 'none';
  const globalWidth: MindmapLineWidth = branchLineStyle?.lineWidth ?? 'medium';

  const curNodeStyle = selectedNode?.style ?? {};
  const nodeBranchLine = curNodeStyle.branchLine ?? {};
  const nodeEdgeStyle: MindmapEdgeStyle = nodeBranchLine.edgeStyle ?? edgeStyle;
  const curNodeEdgeOpt =
    EDGE_STYLE_OPTIONS.find((o) => o.id === nodeEdgeStyle) ?? EDGE_STYLE_OPTIONS[0]!;
  const nodeDash: MindmapLineDash = nodeBranchLine.lineDash ?? globalDash;
  const nodeStartMarker: MindmapLineMarker = nodeBranchLine.startMarker ?? globalStartMarker;
  const nodeEndMarker: MindmapLineMarker = nodeBranchLine.endMarker ?? globalEndMarker;
  const nodeWidth: MindmapLineWidth = nodeBranchLine.lineWidth ?? globalWidth;
  const nodeLineColor = nodeBranchLine.color ?? branchLineColor;

  const renderDashPreview = (dash: MindmapLineDash) => (
    <svg width="22" height="10" viewBox="0 0 22 10" fill="none">
      <line
        x1="1"
        y1="5"
        x2="21"
        y2="5"
        stroke="currentColor"
        strokeWidth="1.7"
        strokeDasharray={dash === 'dashed' ? '5 3' : dash === 'dotted' ? '1.5 3' : undefined}
        strokeLinecap="round"
      />
    </svg>
  );

  const renderMarkerPreview = (marker: MindmapLineMarker, isStart: boolean) => (
    <svg width="22" height="10" viewBox="0 0 22 10" fill="none">
      <line x1="3" y1="5" x2="19" y2="5" stroke="currentColor" strokeWidth="1.6" strokeLinecap="round" />
      {marker === 'dot' && <circle cx={isStart ? 4 : 18} cy="5" r="2.4" fill="currentColor" />}
      {marker === 'arrow' &&
        (isStart ? (
          <path d="M8 2L2.5 5L8 8" stroke="currentColor" strokeWidth="1.6" strokeLinecap="round" strokeLinejoin="round" />
        ) : (
          <path d="M14 2L19.5 5L14 8" stroke="currentColor" strokeWidth="1.6" strokeLinecap="round" strokeLinejoin="round" />
        ))}
    </svg>
  );
  const availableShapeOptions = isSelectedNodeRoot
    ? SHAPE_OPTIONS.filter((s) => s.id !== 'underline')
    : SHAPE_OPTIONS;
  const curShapeOpt =
    SHAPE_OPTIONS.find((s) => s.id === (curNodeStyle.shape ?? 'rounded')) ?? SHAPE_OPTIONS[0]!;

  const rowBtnCls = (active: boolean) =>
    `flex w-full items-center justify-between rounded-lg px-2.5 py-2 text-left text-[12.5px] transition-colors cursor-pointer disabled:opacity-50 ${
      active
        ? 'bg-[var(--bg-hover)] text-[var(--fg-primary)]'
        : 'text-[var(--fg-primary)] hover:bg-[var(--bg-hover)]'
    }`;

  return (
    <div
      ref={panelRef}
      onMouseDown={(e) => e.stopPropagation()}
      onKeyDown={(e) => e.stopPropagation()}
      className="pointer-events-auto absolute top-3 right-3 bottom-[72px] z-25 flex w-[272px] flex-col rounded-2xl border border-[var(--border-default)] bg-[var(--bg-elevated)]/98 text-xs shadow-[var(--shadow-md)] backdrop-blur-md"
    >
      {/* 左侧二级弹出面板：精准对齐触发行，并按真实高度自动防溢出底边 */}
      {openSub && (
        <div
          ref={subPanelRef}
          onMouseEnter={cancelSubClose}
          onMouseLeave={scheduleSubClose}
          style={{ top: `${subTop}px` }}
          className="absolute right-full z-30 pr-2"
        >
          <div
            className={`rounded-xl border border-[var(--border-default)] bg-[var(--bg-elevated)] shadow-[var(--shadow-md)] ${
              openSub === 'preset' ? 'overflow-hidden' : 'overflow-visible p-2.5'
            }`}
          >
            {openSub === 'layout' && (
              <div className="w-[288px]">
                <div className="mb-1.5 text-[11px] font-medium text-[var(--fg-muted)]">
                  导图结构
                </div>
                <div className="grid grid-cols-3 gap-2">
                  {LAYOUT_OPTIONS.map((opt) => {
                    const active = layout === opt.id;
                    return (
                      <button
                        key={opt.id}
                        type="button"
                        title={opt.label}
                        aria-label={opt.label}
                        disabled={readOnly}
                        onClick={() => onLayoutChange(opt.id)}
                        className={`relative flex flex-col items-center justify-center gap-1 rounded-xl border bg-[var(--bg-app)]/70 px-1.5 py-2 transition-all cursor-pointer ${
                          active
                            ? 'border-[var(--accent)] ring-2 ring-[var(--accent)]/30'
                            : 'border-[var(--border-subtle)] hover:border-[var(--border-strong)]'
                        }`}
                      >
                        {opt.preview}
                        <span className="text-[10px] text-[var(--fg-secondary)]">{opt.label}</span>
                        {active && (
                          <span className="absolute top-1 right-1 flex h-3.5 w-3.5 items-center justify-center rounded-full bg-[var(--accent)] text-white shadow-2xs">
                            <Check className="h-2.5 w-2.5 stroke-[3]" />
                          </span>
                        )}
                      </button>
                    );
                  })}
                </div>
              </div>
            )}

            {openSub === 'density' && (
              <div className="w-32 space-y-1">
                {DENSITY_OPTIONS.map((opt) => {
                  const active = layoutDensity === opt.id;
                  return (
                    <button
                      key={opt.id}
                      type="button"
                      disabled={readOnly}
                      onClick={() => onLayoutDensityChange(opt.id)}
                      className={`flex w-full items-center justify-between rounded-lg px-2.5 py-1.5 text-[11.5px] transition-colors cursor-pointer ${
                        active
                          ? 'bg-[var(--accent)]/12 font-medium text-[var(--accent)]'
                          : 'text-[var(--fg-secondary)] hover:bg-[var(--bg-hover)] hover:text-[var(--fg-primary)]'
                      }`}
                    >
                      <span>{opt.label}</span>
                      {active && <Check className="h-3 w-3" />}
                    </button>
                  );
                })}
              </div>
            )}

            {openSub === 'canvasBg' && (
              <div className="w-48 space-y-2">
                <div className="grid grid-cols-4 gap-1.5">
                  {CANVAS_BG_SWATCHES.map((sw) => {
                    const active = effectiveCanvasBg.toLowerCase() === sw.color.toLowerCase();
                    return (
                      <button
                        key={sw.color}
                        type="button"
                        title={sw.label}
                        disabled={readOnly}
                        onClick={() => onCanvasBgChange(sw.color)}
                        style={{ backgroundColor: sw.color }}
                        className={`h-7 w-full rounded-lg border border-black/15 transition-transform hover:scale-105 cursor-pointer ${
                          active ? 'ring-2 ring-[var(--accent)] ring-offset-1' : ''
                        }`}
                      />
                    );
                  })}
                </div>
                {!readOnly && (
                  <MindmapCustomColorSection
                    customColors={customColors}
                    activeColor={effectiveCanvasBg}
                    columns={4}
                    swatchShape="rounded"
                    isPickerOpen={customPickerOpen}
                    onPickerOpenChange={setCustomPickerOpen}
                    onDraggingChange={(dragging) => {
                      customPickerDraggingRef.current = dragging;
                    }}
                    onApplyColor={(hex) => onCanvasBgChange(hex)}
                    onCommitCustomColor={handleCommitCustomColor}
                    onDeleteColor={handleDeleteCustomColor}
                  />
                )}
                {canvasBg && (
                  <button
                    type="button"
                    disabled={readOnly}
                    onClick={() => onCanvasBgChange(undefined)}
                    className="flex w-full items-center justify-center gap-1 rounded-lg border border-[var(--border-subtle)] py-1 text-[11px] text-[var(--fg-secondary)] hover:bg-[var(--bg-hover)] cursor-pointer"
                  >
                    <RotateCcw className="h-3 w-3" />
                    跟随配色方案
                  </button>
                )}
              </div>
            )}

            {openSub === 'preset' && (
              <div className="sedge-scroll max-h-[430px] w-[308px] space-y-3.5 overflow-y-auto p-3">
                {PRESET_CATEGORIES.map((cat) => {
                  const items = MINDMAP_COLOR_PRESETS.filter((p) => p.category === cat.id);
                  return (
                    <div key={cat.id}>
                      <div className="mb-1.5 text-[11px] font-medium text-[var(--fg-muted)]">
                        {cat.label}
                      </div>
                      <div className="grid grid-cols-3 gap-2">
                        {items.map((preset) => {
                          const active = colorPresetId === preset.id;
                          const bg = preset.canvasBg ?? '#FFFFFF';
                          const b0 = preset.branches[0] ?? '#64748B';
                          const b1 = preset.branches[1] ?? b0;
                          const b2 = preset.branches[2] ?? b0;
                          const isRainbow = preset.category === 'rainbow';
                          const childFill = (branchColor: string) =>
                            isRainbow
                              ? branchColor
                              : preset.isDarkSurface
                                ? (preset.nodeBg ?? '#1E293B')
                                : preset.category === 'light'
                                  ? (preset.nodeBg ?? `${branchColor}26`)
                                  : preset.nodeBg === '#EFF1F4'
                                    ? '#EFF1F4'
                                    : '#E2E8F0';
                          const childStroke = (branchColor: string) =>
                            preset.isDarkSurface
                              ? `${branchColor}88`
                              : preset.category === 'light'
                                ? `${branchColor}55`
                                : 'none';
                          return (
                            <button
                              key={preset.id}
                              type="button"
                              title={preset.name}
                              aria-label={preset.name}
                              disabled={readOnly}
                              onClick={() => onColorPresetChange(preset.id)}
                              style={{ backgroundColor: bg }}
                              className={`group relative flex h-[58px] items-center justify-center rounded-xl border transition-all cursor-pointer ${
                                active
                                  ? 'border-[var(--accent)] ring-2 ring-[var(--accent)]/30'
                                  : 'border-[var(--border-subtle)] hover:border-[var(--border-strong)]'
                              }`}
                            >
                              <svg width="68" height="38" viewBox="0 0 68 38" fill="none">
                                {/* 曲线分支 */}
                                <path
                                  d="M 24 19 C 31 19, 31 7, 42 7"
                                  stroke={b0}
                                  strokeWidth="1.5"
                                  strokeLinecap="round"
                                />
                                <path
                                  d="M 24 19 L 42 19"
                                  stroke={b1}
                                  strokeWidth="1.5"
                                  strokeLinecap="round"
                                />
                                <path
                                  d="M 24 19 C 31 19, 31 31, 42 31"
                                  stroke={b2}
                                  strokeWidth="1.5"
                                  strokeLinecap="round"
                                />
                                {/* 根节点胶囊 */}
                                <rect
                                  x="6"
                                  y="14"
                                  width="18"
                                  height="10"
                                  rx="5"
                                  fill={preset.rootBg}
                                  stroke={preset.rootBorder ?? 'none'}
                                  strokeWidth={preset.rootBorder ? 1.4 : 0}
                                />
                                {/* 三个子节点胶囊 */}
                                <rect
                                  x="42"
                                  y="3.5"
                                  width="20"
                                  height="7"
                                  rx="3.5"
                                  fill={childFill(b0)}
                                  stroke={childStroke(b0)}
                                  strokeWidth={childStroke(b0) !== 'none' ? 1 : 0}
                                />
                                <rect
                                  x="42"
                                  y="15.5"
                                  width="20"
                                  height="7"
                                  rx="3.5"
                                  fill={childFill(b1)}
                                  stroke={childStroke(b1)}
                                  strokeWidth={childStroke(b1) !== 'none' ? 1 : 0}
                                />
                                <rect
                                  x="42"
                                  y="27.5"
                                  width="20"
                                  height="7"
                                  rx="3.5"
                                  fill={childFill(b2)}
                                  stroke={childStroke(b2)}
                                  strokeWidth={childStroke(b2) !== 'none' ? 1 : 0}
                                />
                              </svg>
                              {active && (
                                <span className="absolute top-1 right-1 flex h-3.5 w-3.5 items-center justify-center rounded-full bg-[var(--accent)] text-white shadow-2xs">
                                  <Check className="h-2.5 w-2.5 stroke-[3]" />
                                </span>
                              )}
                            </button>
                          );
                        })}
                      </div>
                    </div>
                  );
                })}
              </div>
            )}

            {(openSub === 'edgeStyle' || openSub === 'nodeEdgeStyle') && (
              <div className="grid w-56 grid-cols-3 gap-1.5">
                {EDGE_STYLE_OPTIONS.map((opt) => {
                  const isNodeScope = openSub === 'nodeEdgeStyle';
                  const active = (isNodeScope ? nodeEdgeStyle : edgeStyle) === opt.id;
                  return (
                    <button
                      key={opt.id}
                      type="button"
                      title={opt.label}
                      disabled={readOnly}
                      onClick={() =>
                        isNodeScope
                          ? onUpdateNodeBranchLine({ edgeStyle: opt.id })
                          : onEdgeStyleChange(opt.id)
                      }
                      className={`flex flex-col items-center gap-1 rounded-xl border py-2.5 text-[10.5px] transition-colors cursor-pointer ${
                        active
                          ? 'border-[var(--accent)] bg-[var(--accent)]/10 font-medium text-[var(--accent)]'
                          : 'border-[var(--border-subtle)] text-[var(--fg-secondary)] hover:bg-[var(--bg-hover)]'
                      }`}
                    >
                      {opt.preview}
                      <span>{opt.label}</span>
                    </button>
                  );
                })}
              </div>
            )}

            {(openSub === 'branchLineDash' || openSub === 'nodeBranchLineDash') && (
              <div className="w-36 space-y-1">
                {LINE_DASH_OPTIONS.map((opt) => {
                  const isNodeScope = openSub === 'nodeBranchLineDash';
                  const active = (isNodeScope ? nodeDash : globalDash) === opt.id;
                  return (
                    <button
                      key={opt.id}
                      type="button"
                      disabled={readOnly}
                      onClick={() =>
                        isNodeScope
                          ? onUpdateNodeBranchLine({ lineDash: opt.id })
                          : onBranchLineStyleChange({ lineDash: opt.id })
                      }
                      className={`flex w-full items-center justify-between rounded-lg px-2.5 py-1.5 text-[11.5px] cursor-pointer ${
                        active
                          ? 'bg-[var(--accent)]/12 font-medium text-[var(--accent)]'
                          : 'text-[var(--fg-secondary)] hover:bg-[var(--bg-hover)]'
                      }`}
                    >
                      <span>{opt.label}</span>
                      {renderDashPreview(opt.id)}
                    </button>
                  );
                })}
              </div>
            )}

            {(openSub === 'branchStartMarker' ||
              openSub === 'branchEndMarker' ||
              openSub === 'nodeBranchStartMarker' ||
              openSub === 'nodeBranchEndMarker') && (
              <div className="w-36 space-y-1">
                {MARKER_OPTIONS.map((opt) => {
                  const isNodeScope =
                    openSub === 'nodeBranchStartMarker' || openSub === 'nodeBranchEndMarker';
                  const isStart =
                    openSub === 'branchStartMarker' || openSub === 'nodeBranchStartMarker';
                  const currentVal = isNodeScope
                    ? isStart
                      ? nodeStartMarker
                      : nodeEndMarker
                    : isStart
                      ? globalStartMarker
                      : globalEndMarker;
                  const active = currentVal === opt.id;
                  return (
                    <button
                      key={opt.id}
                      type="button"
                      disabled={readOnly}
                      onClick={() => {
                        const patch = isStart
                          ? { startMarker: opt.id }
                          : { endMarker: opt.id };
                        if (isNodeScope) onUpdateNodeBranchLine(patch);
                        else onBranchLineStyleChange(patch);
                      }}
                      className={`flex w-full items-center justify-between rounded-lg px-2.5 py-1.5 text-[11.5px] cursor-pointer ${
                        active
                          ? 'bg-[var(--accent)]/12 font-medium text-[var(--accent)]'
                          : 'text-[var(--fg-secondary)] hover:bg-[var(--bg-hover)]'
                      }`}
                    >
                      <span>{opt.label}</span>
                      {renderMarkerPreview(opt.id, isStart)}
                    </button>
                  );
                })}
              </div>
            )}

            {(openSub === 'branchLineWidth' || openSub === 'nodeBranchLineWidth') && (
              <div className="w-32 space-y-1">
                {LINE_WIDTH_OPTIONS.map((opt) => {
                  const isNodeScope = openSub === 'nodeBranchLineWidth';
                  const active = (isNodeScope ? nodeWidth : globalWidth) === opt.id;
                  return (
                    <button
                      key={opt.id}
                      type="button"
                      disabled={readOnly}
                      onClick={() =>
                        isNodeScope
                          ? onUpdateNodeBranchLine({ lineWidth: opt.id })
                          : onBranchLineStyleChange({ lineWidth: opt.id })
                      }
                      className={`flex w-full items-center justify-between rounded-lg px-2.5 py-1.5 text-[11.5px] cursor-pointer ${
                        active
                          ? 'bg-[var(--accent)]/12 font-medium text-[var(--accent)]'
                          : 'text-[var(--fg-secondary)] hover:bg-[var(--bg-hover)]'
                      }`}
                    >
                      <span>{opt.label}</span>
                      <span
                        style={{ height: `${opt.px}px` }}
                        className="w-7 rounded-full bg-current"
                      />
                    </button>
                  );
                })}
              </div>
            )}

            {(openSub === 'branchLineColor' || openSub === 'nodeBranchLineColor') && (
              <div className="w-48 space-y-2">
                {(() => {
                  const isNodeScope = openSub === 'nodeBranchLineColor';
                  const curVal = isNodeScope ? nodeBranchLine.color : branchLineColor;
                  const onPick = (c: string | undefined) =>
                    isNodeScope
                      ? onUpdateNodeBranchLine({ color: c })
                      : onBranchLineColorChange(c);
                  return (
                    <>
                      <div className="grid grid-cols-5 gap-1.5">
                        {NODE_BORDER_SWATCHES.map((c) => {
                          const active = curVal?.toLowerCase() === c.toLowerCase();
                          return (
                            <button
                              key={c}
                              type="button"
                              disabled={readOnly}
                              onClick={() => onPick(c)}
                              style={{ backgroundColor: c }}
                              className={`h-6 w-6 rounded-full border border-black/15 transition-transform hover:scale-110 cursor-pointer ${
                                active ? 'ring-2 ring-[var(--accent)] ring-offset-1' : ''
                              }`}
                            />
                          );
                        })}
                      </div>
                      {!readOnly && (
                        <MindmapCustomColorSection
                          customColors={customColors}
                          activeColor={curVal ?? curPreset.branches[0]}
                          columns={5}
                          swatchShape="circle"
                          isPickerOpen={customPickerOpen}
                          onPickerOpenChange={setCustomPickerOpen}
                          onDraggingChange={(dragging) => {
                            customPickerDraggingRef.current = dragging;
                          }}
                          onApplyColor={(hex) => onPick(hex)}
                          onCommitCustomColor={handleCommitCustomColor}
                          onDeleteColor={handleDeleteCustomColor}
                        />
                      )}
                      {curVal && (
                        <button
                          type="button"
                          disabled={readOnly}
                          onClick={() => onPick(undefined)}
                          className="flex w-full items-center justify-center gap-1 rounded-lg border border-[var(--border-subtle)] py-1 text-[11px] text-[var(--fg-secondary)] hover:bg-[var(--bg-hover)] cursor-pointer"
                        >
                          <RotateCcw className="h-3 w-3" />
                          {isNodeScope ? '跟随全局' : '跟随配色方案'}
                        </button>
                      )}
                    </>
                  );
                })()}
              </div>
            )}

            {openSub === 'relLabelOrientation' && selectedRelation && (
              <div className="w-32 space-y-1">
                {(
                  [
                    { value: 'horizontal', label: '水平' },
                    { value: 'aligned', label: '跟随线条' },
                  ] as const
                ).map((opt) => {
                  const active =
                    (selectedRelation.labelOrientation ?? 'horizontal') === opt.value;
                  return (
                    <button
                      key={opt.value}
                      type="button"
                      disabled={readOnly}
                      onClick={() =>
                        onUpdateRelation(selectedRelation.id, {
                          labelOrientation: opt.value,
                        })
                      }
                      className={`flex w-full items-center justify-between rounded-lg px-2.5 py-1.5 text-[11.5px] cursor-pointer ${
                        active
                          ? 'bg-[var(--accent)]/12 font-medium text-[var(--accent)]'
                          : 'text-[var(--fg-secondary)] hover:bg-[var(--bg-hover)]'
                      }`}
                    >
                      <span>{opt.label}</span>
                      {active && <Check className="h-3.5 w-3.5" />}
                    </button>
                  );
                })}
              </div>
            )}

            {openSub === 'relDash' && selectedRelation && (
              <div className="w-36 space-y-1">
                {(
                  [
                    { dashed: false, dashId: 'solid' as const, label: '实线' },
                    { dashed: true, dashId: 'dashed' as const, label: '虚线' },
                  ] as const
                ).map((opt) => {
                  const active = (selectedRelation.dashed !== false) === opt.dashed;
                  return (
                    <button
                      key={opt.label}
                      type="button"
                      disabled={readOnly}
                      onClick={() =>
                        onUpdateRelation(selectedRelation.id, { dashed: opt.dashed })
                      }
                      className={`flex w-full items-center justify-between rounded-lg px-2.5 py-1.5 text-[11.5px] cursor-pointer ${
                        active
                          ? 'bg-[var(--accent)]/12 font-medium text-[var(--accent)]'
                          : 'text-[var(--fg-secondary)] hover:bg-[var(--bg-hover)]'
                      }`}
                    >
                      <span>{opt.label}</span>
                      {renderDashPreview(opt.dashId)}
                    </button>
                  );
                })}
              </div>
            )}

            {(openSub === 'relStartMarker' || openSub === 'relEndMarker') && selectedRelation && (
              <div className="w-36 space-y-1">
                {MARKER_OPTIONS.map((opt) => {
                  const isStart = openSub === 'relStartMarker';
                  const currentVal = isStart
                    ? (selectedRelation.startMarker ?? 'none')
                    : (selectedRelation.endMarker ?? 'arrow');
                  const active = currentVal === opt.id;
                  return (
                    <button
                      key={opt.id}
                      type="button"
                      disabled={readOnly}
                      onClick={() =>
                        onUpdateRelation(
                          selectedRelation.id,
                          isStart ? { startMarker: opt.id } : { endMarker: opt.id }
                        )
                      }
                      className={`flex w-full items-center justify-between rounded-lg px-2.5 py-1.5 text-[11.5px] cursor-pointer ${
                        active
                          ? 'bg-[var(--accent)]/12 font-medium text-[var(--accent)]'
                          : 'text-[var(--fg-secondary)] hover:bg-[var(--bg-hover)]'
                      }`}
                    >
                      <span>{opt.label}</span>
                      {renderMarkerPreview(opt.id, isStart)}
                    </button>
                  );
                })}
              </div>
            )}

            {openSub === 'relWidth' && selectedRelation && (
              <div className="w-32 space-y-1">
                {STROKE_WIDTH_OPTIONS.map((opt) => {
                  const active = (selectedRelation.strokeWidth ?? 2) === opt.value;
                  return (
                    <button
                      key={opt.label}
                      type="button"
                      disabled={readOnly}
                      onClick={() =>
                        onUpdateRelation(selectedRelation.id, { strokeWidth: opt.value })
                      }
                      className={`flex w-full items-center justify-between rounded-lg px-2.5 py-1.5 text-[11.5px] cursor-pointer ${
                        active
                          ? 'bg-[var(--accent)]/12 font-medium text-[var(--accent)]'
                          : 'text-[var(--fg-secondary)] hover:bg-[var(--bg-hover)]'
                      }`}
                    >
                      <span>{opt.label}</span>
                      <span
                        style={{ height: `${opt.value}px` }}
                        className="w-7 rounded-full bg-current"
                      />
                    </button>
                  );
                })}
              </div>
            )}

            {openSub === 'relColor' && selectedRelation && (
              <div className="w-48 space-y-2">
                <div className="grid grid-cols-5 gap-1.5">
                  {NODE_BORDER_SWATCHES.map((c) => {
                    const active =
                      (selectedRelation.color ?? '#94A3B8').toLowerCase() === c.toLowerCase();
                    return (
                      <button
                        key={c}
                        type="button"
                        disabled={readOnly}
                        onClick={() => onUpdateRelation(selectedRelation.id, { color: c })}
                        style={{ backgroundColor: c }}
                        className={`h-6 w-6 rounded-full border border-black/15 transition-transform hover:scale-110 cursor-pointer ${
                          active ? 'ring-2 ring-[var(--accent)] ring-offset-1' : ''
                        }`}
                      />
                    );
                  })}
                </div>
                {!readOnly && (
                  <MindmapCustomColorSection
                    customColors={customColors}
                    activeColor={selectedRelation.color ?? '#94A3B8'}
                    columns={5}
                    swatchShape="circle"
                    isPickerOpen={customPickerOpen}
                    onPickerOpenChange={setCustomPickerOpen}
                    onDraggingChange={(dragging) => {
                      customPickerDraggingRef.current = dragging;
                    }}
                    onApplyColor={(hex) =>
                      onUpdateRelation(selectedRelation.id, { color: hex })
                    }
                    onCommitCustomColor={handleCommitCustomColor}
                    onDeleteColor={handleDeleteCustomColor}
                  />
                )}
              </div>
            )}

            {openSub === 'summaryShape' && selectedSummary && onUpdateSummaryStyle && (
              <div className="grid w-40 grid-cols-2 gap-1">
                {SHAPE_OPTIONS.map((opt) => (
                  <button
                    key={opt.id}
                    type="button"
                    disabled={readOnly}
                    onClick={() => onUpdateSummaryStyle(selectedSummary.id, { shape: opt.id })}
                    className={`rounded-lg border py-1.5 text-center text-[11px] transition-colors cursor-pointer ${
                      (selectedSummary.style?.shape ?? 'rounded') === opt.id
                        ? 'border-[var(--accent)] bg-[var(--accent)]/12 font-medium text-[var(--accent)]'
                        : 'border-[var(--border-subtle)] text-[var(--fg-secondary)] hover:bg-[var(--bg-hover)]'
                    }`}
                  >
                    {opt.label}
                  </button>
                ))}
              </div>
            )}

            {openSub === 'summaryBorderStyle' && selectedSummary && onUpdateSummaryStyle && (
              <div className="w-36 space-y-1">
                {(
                  [
                    { id: 'none' as MindmapSummaryBorderStyle, label: '无边框' },
                    { id: 'solid' as MindmapSummaryBorderStyle, label: '实线' },
                    { id: 'dashed' as MindmapSummaryBorderStyle, label: '虚线' },
                  ] as const
                ).map((opt) => {
                  const active = (selectedSummary.style?.borderStyle ?? 'solid') === opt.id;
                  return (
                    <button
                      key={opt.id}
                      type="button"
                      disabled={readOnly}
                      onClick={() =>
                        onUpdateSummaryStyle(selectedSummary.id, { borderStyle: opt.id })
                      }
                      className={`flex w-full items-center justify-between rounded-lg px-2.5 py-1.5 text-[11.5px] cursor-pointer ${
                        active
                          ? 'bg-[var(--accent)]/12 font-medium text-[var(--accent)]'
                          : 'text-[var(--fg-secondary)] hover:bg-[var(--bg-hover)]'
                      }`}
                    >
                      <span>{opt.label}</span>
                      <span
                        className={`h-3.5 w-6 rounded-[3px] ${
                          opt.id === 'none'
                            ? 'border border-dashed border-[var(--border-subtle)] opacity-40'
                            : opt.id === 'dashed'
                              ? 'border border-dashed border-current'
                              : 'border border-current'
                        }`}
                      />
                    </button>
                  );
                })}
              </div>
            )}

            {openSub === 'summaryBorderColor' && selectedSummary && onUpdateSummaryStyle && (
              <div className="w-48 space-y-2">
                <div className="grid grid-cols-5 gap-1.5">
                  {NODE_BORDER_SWATCHES.map((c) => {
                    const active =
                      selectedSummary.style?.borderColor?.toLowerCase() === c.toLowerCase();
                    return (
                      <button
                        key={c}
                        type="button"
                        disabled={readOnly}
                        onClick={() =>
                          onUpdateSummaryStyle(selectedSummary.id, { borderColor: c })
                        }
                        style={{ backgroundColor: c }}
                        className={`h-6 w-6 rounded-full border border-black/15 transition-transform hover:scale-110 cursor-pointer ${
                          active ? 'ring-2 ring-[var(--accent)] ring-offset-1' : ''
                        }`}
                      />
                    );
                  })}
                </div>
                {!readOnly && (
                  <MindmapCustomColorSection
                    customColors={customColors}
                    activeColor={selectedSummary.style?.borderColor ?? curPreset.branches[0]}
                    columns={5}
                    swatchShape="circle"
                    isPickerOpen={customPickerOpen}
                    onPickerOpenChange={setCustomPickerOpen}
                    onDraggingChange={(dragging) => {
                      customPickerDraggingRef.current = dragging;
                    }}
                    onApplyColor={(hex) =>
                      onUpdateSummaryStyle(selectedSummary.id, { borderColor: hex })
                    }
                    onCommitCustomColor={handleCommitCustomColor}
                    onDeleteColor={handleDeleteCustomColor}
                  />
                )}
                {selectedSummary.style?.borderColor && (
                  <button
                    type="button"
                    disabled={readOnly}
                    onClick={() =>
                      onUpdateSummaryStyle(selectedSummary.id, { borderColor: undefined })
                    }
                    className="flex w-full items-center justify-center gap-1 rounded-lg border border-[var(--border-subtle)] py-1 text-[11px] text-[var(--fg-secondary)] hover:bg-[var(--bg-hover)] cursor-pointer"
                  >
                    <RotateCcw className="h-3 w-3" />
                    跟随分支色
                  </button>
                )}
              </div>
            )}

            {openSub === 'summaryFill' && selectedSummary && onUpdateSummaryStyle && (
              <div className="w-48 space-y-2">
                <div className="grid grid-cols-5 gap-1.5">
                  <button
                    type="button"
                    disabled={readOnly}
                    title="无背景"
                    onClick={() =>
                      onUpdateSummaryStyle(selectedSummary.id, { fillColor: 'transparent' })
                    }
                    className={`relative flex h-6 w-6 items-center justify-center rounded-md border border-[var(--border-strong)] bg-[var(--bg-elevated)] transition-transform hover:scale-110 cursor-pointer ${
                      selectedSummary.style?.fillColor === 'transparent'
                        ? 'ring-2 ring-[var(--accent)] ring-offset-1'
                        : ''
                    }`}
                  >
                    <svg width="14" height="14" viewBox="0 0 14 14" fill="none" aria-hidden="true">
                      <path d="M3 11L11 3" stroke="#94A3B8" strokeWidth="1.5" strokeLinecap="round" />
                    </svg>
                  </button>
                  {NODE_FILL_SWATCHES.map((c) => {
                    const active =
                      selectedSummary.style?.fillColor?.toLowerCase() === c.toLowerCase();
                    return (
                      <button
                        key={c}
                        type="button"
                        disabled={readOnly}
                        onClick={() =>
                          onUpdateSummaryStyle(selectedSummary.id, { fillColor: c })
                        }
                        style={{ backgroundColor: c }}
                        className={`h-6 w-6 rounded-md border border-black/15 transition-transform hover:scale-110 cursor-pointer ${
                          active ? 'ring-2 ring-[var(--accent)] ring-offset-1' : ''
                        }`}
                      />
                    );
                  })}
                </div>
                {!readOnly && (
                  <MindmapCustomColorSection
                    customColors={customColors}
                    activeColor={
                      selectedSummary.style?.fillColor &&
                      selectedSummary.style.fillColor !== 'transparent'
                        ? selectedSummary.style.fillColor
                        : '#FFFFFF'
                    }
                    columns={5}
                    swatchShape="rounded"
                    isPickerOpen={customPickerOpen}
                    onPickerOpenChange={setCustomPickerOpen}
                    onDraggingChange={(dragging) => {
                      customPickerDraggingRef.current = dragging;
                    }}
                    onApplyColor={(hex) =>
                      onUpdateSummaryStyle(selectedSummary.id, { fillColor: hex })
                    }
                    onCommitCustomColor={handleCommitCustomColor}
                    onDeleteColor={handleDeleteCustomColor}
                  />
                )}
              </div>
            )}

            {openSub === 'summaryTextColor' && selectedSummary && onUpdateSummaryStyle && (
              <div className="w-48 space-y-2">
                <div className="grid grid-cols-5 gap-1.5">
                  {NODE_BORDER_SWATCHES.map((c) => {
                    const active =
                      selectedSummary.style?.textColor?.toLowerCase() === c.toLowerCase();
                    return (
                      <button
                        key={c}
                        type="button"
                        disabled={readOnly}
                        onClick={() =>
                          onUpdateSummaryStyle(selectedSummary.id, { textColor: c })
                        }
                        style={{ backgroundColor: c }}
                        className={`h-6 w-6 rounded-full border border-black/15 transition-transform hover:scale-110 cursor-pointer ${
                          active ? 'ring-2 ring-[var(--accent)] ring-offset-1' : ''
                        }`}
                      />
                    );
                  })}
                </div>
                {!readOnly && (
                  <MindmapCustomColorSection
                    customColors={customColors}
                    activeColor={selectedSummary.style?.textColor ?? '#0F172A'}
                    columns={5}
                    swatchShape="circle"
                    isPickerOpen={customPickerOpen}
                    onPickerOpenChange={setCustomPickerOpen}
                    onDraggingChange={(dragging) => {
                      customPickerDraggingRef.current = dragging;
                    }}
                    onApplyColor={(hex) =>
                      onUpdateSummaryStyle(selectedSummary.id, { textColor: hex })
                    }
                    onCommitCustomColor={handleCommitCustomColor}
                    onDeleteColor={handleDeleteCustomColor}
                  />
                )}
                {selectedSummary.style?.textColor && (
                  <button
                    type="button"
                    disabled={readOnly}
                    onClick={() =>
                      onUpdateSummaryStyle(selectedSummary.id, { textColor: undefined })
                    }
                    className="flex w-full items-center justify-center gap-1 rounded-lg border border-[var(--border-subtle)] py-1 text-[11px] text-[var(--fg-secondary)] hover:bg-[var(--bg-hover)] cursor-pointer"
                  >
                    <RotateCcw className="h-3 w-3" />
                    恢复默认
                  </button>
                )}
              </div>
            )}

            {openSub === 'summaryBracketDash' && selectedSummary && onUpdateSummaryStyle && (
              <div className="w-36 space-y-1">
                {LINE_DASH_OPTIONS.map((opt) => {
                  const active = (selectedSummary.style?.bracketDash ?? 'solid') === opt.id;
                  return (
                    <button
                      key={opt.id}
                      type="button"
                      disabled={readOnly}
                      onClick={() =>
                        onUpdateSummaryStyle(selectedSummary.id, { bracketDash: opt.id })
                      }
                      className={`flex w-full items-center justify-between rounded-lg px-2.5 py-1.5 text-[11.5px] cursor-pointer ${
                        active
                          ? 'bg-[var(--accent)]/12 font-medium text-[var(--accent)]'
                          : 'text-[var(--fg-secondary)] hover:bg-[var(--bg-hover)]'
                      }`}
                    >
                      <span>{opt.label}</span>
                      {renderDashPreview(opt.id)}
                    </button>
                  );
                })}
              </div>
            )}

            {openSub === 'summaryBracketMarker' && selectedSummary && onUpdateSummaryStyle && (
              <div className="w-36 space-y-1">
                {MARKER_OPTIONS.map((opt) => {
                  const active = (selectedSummary.style?.bracketMarker ?? 'none') === opt.id;
                  return (
                    <button
                      key={opt.id}
                      type="button"
                      disabled={readOnly}
                      onClick={() =>
                        onUpdateSummaryStyle(selectedSummary.id, { bracketMarker: opt.id })
                      }
                      className={`flex w-full items-center justify-between rounded-lg px-2.5 py-1.5 text-[11.5px] cursor-pointer ${
                        active
                          ? 'bg-[var(--accent)]/12 font-medium text-[var(--accent)]'
                          : 'text-[var(--fg-secondary)] hover:bg-[var(--bg-hover)]'
                      }`}
                    >
                      <span>{opt.label}</span>
                      {renderMarkerPreview(opt.id, false)}
                    </button>
                  );
                })}
              </div>
            )}

            {openSub === 'summaryBracketColor' && selectedSummary && onUpdateSummaryStyle && (
              <div className="w-48 space-y-2">
                <div className="grid grid-cols-5 gap-1.5">
                  {NODE_BORDER_SWATCHES.map((c) => {
                    const active =
                      selectedSummary.style?.bracketColor?.toLowerCase() === c.toLowerCase();
                    return (
                      <button
                        key={c}
                        type="button"
                        disabled={readOnly}
                        onClick={() =>
                          onUpdateSummaryStyle(selectedSummary.id, { bracketColor: c })
                        }
                        style={{ backgroundColor: c }}
                        className={`h-6 w-6 rounded-full border border-black/15 transition-transform hover:scale-110 cursor-pointer ${
                          active ? 'ring-2 ring-[var(--accent)] ring-offset-1' : ''
                        }`}
                      />
                    );
                  })}
                </div>
                {!readOnly && (
                  <MindmapCustomColorSection
                    customColors={customColors}
                    activeColor={selectedSummary.style?.bracketColor ?? curPreset.branches[0]}
                    columns={5}
                    swatchShape="circle"
                    isPickerOpen={customPickerOpen}
                    onPickerOpenChange={setCustomPickerOpen}
                    onDraggingChange={(dragging) => {
                      customPickerDraggingRef.current = dragging;
                    }}
                    onApplyColor={(hex) =>
                      onUpdateSummaryStyle(selectedSummary.id, { bracketColor: hex })
                    }
                    onCommitCustomColor={handleCommitCustomColor}
                    onDeleteColor={handleDeleteCustomColor}
                  />
                )}
                {selectedSummary.style?.bracketColor && (
                  <button
                    type="button"
                    disabled={readOnly}
                    onClick={() =>
                      onUpdateSummaryStyle(selectedSummary.id, { bracketColor: undefined })
                    }
                    className="flex w-full items-center justify-center gap-1 rounded-lg border border-[var(--border-subtle)] py-1 text-[11px] text-[var(--fg-secondary)] hover:bg-[var(--bg-hover)] cursor-pointer"
                  >
                    <RotateCcw className="h-3 w-3" />
                    跟随分支色
                  </button>
                )}
              </div>
            )}

            {openSub === 'nodeShape' && selectedNode && (
              <div className="grid w-40 grid-cols-2 gap-1">
                {availableShapeOptions.map((opt) => (
                  <button
                    key={opt.id}
                    type="button"
                    disabled={readOnly}
                    onClick={() => onUpdateNodeStyle({ shape: opt.id })}
                    className={`rounded-lg border py-1.5 text-center text-[11px] transition-colors cursor-pointer ${
                      (curNodeStyle.shape ?? 'rounded') === opt.id
                        ? 'border-[var(--accent)] bg-[var(--accent)]/12 font-medium text-[var(--accent)]'
                        : 'border-[var(--border-subtle)] text-[var(--fg-secondary)] hover:bg-[var(--bg-hover)]'
                    }`}
                  >
                    {opt.label}
                  </button>
                ))}
              </div>
            )}

            {openSub === 'nodeFill' && selectedNode && (
              <div className="grid w-40 grid-cols-5 gap-1.5">
                {NODE_FILL_SWATCHES.map((c) => (
                  <button
                    key={c}
                    type="button"
                    disabled={readOnly}
                    onClick={() => onUpdateNodeStyle({ fillColor: c })}
                    style={{ backgroundColor: c }}
                    className={`h-6 w-6 rounded-md border border-black/15 transition-transform hover:scale-110 cursor-pointer ${
                      curNodeStyle.fillColor === c
                        ? 'ring-2 ring-[var(--accent)] ring-offset-1'
                        : ''
                    }`}
                  />
                ))}
              </div>
            )}

            {openSub === 'nodeBorder' && selectedNode && (
              <div className="grid w-40 grid-cols-5 gap-1.5">
                {NODE_BORDER_SWATCHES.map((c) => (
                  <button
                    key={c}
                    type="button"
                    disabled={readOnly}
                    onClick={() => onUpdateNodeStyle({ borderColor: c })}
                    style={{ backgroundColor: c }}
                    className={`h-6 w-6 rounded-full border border-black/15 transition-transform hover:scale-110 cursor-pointer ${
                      curNodeStyle.borderColor === c
                        ? 'ring-2 ring-[var(--accent)] ring-offset-1'
                        : ''
                    }`}
                  />
                ))}
              </div>
            )}
          </div>
        </div>
      )}

      {/* 顶部双 Tab 胶囊 */}
      <div className="flex shrink-0 items-center gap-1.5 border-b border-[var(--border-subtle)] px-2.5 py-2">
        <div className="grid flex-1 grid-cols-2 rounded-full bg-[var(--bg-muted)]/80 p-0.5">
          <button
            type="button"
            onClick={() => {
              setActiveTab('global');
              setOpenSub(null);
            }}
            className={`rounded-full py-1 text-center text-[11.5px] font-medium transition-all cursor-pointer ${
              effectiveTab === 'global'
                ? 'bg-[var(--bg-elevated)] text-[var(--fg-primary)] shadow-xs'
                : 'text-[var(--fg-muted)] hover:text-[var(--fg-primary)]'
            }`}
          >
            全局样式
          </button>
          <button
            type="button"
            disabled={!hasContext}
            onClick={() => {
              if (hasContext) {
                setActiveTab('context');
                setOpenSub(null);
              }
            }}
            className={`rounded-full py-1 text-center text-[11.5px] font-medium transition-all ${
              !hasContext
                ? 'cursor-not-allowed text-[var(--fg-muted)]/45'
                : effectiveTab === 'context'
                  ? 'bg-[var(--bg-elevated)] text-[var(--fg-primary)] shadow-xs cursor-pointer'
                  : 'text-[var(--fg-muted)] hover:text-[var(--fg-primary)] cursor-pointer'
            }`}
          >
            {contextTabLabel}
          </button>
        </div>
        <button
          type="button"
          title="关闭"
          aria-label="关闭样式面板"
          onClick={onClose}
          className="shrink-0 rounded-lg p-1 text-[var(--fg-muted)] transition-colors hover:bg-[var(--bg-hover)] hover:text-[var(--fg-primary)] cursor-pointer"
        >
          <X className="h-3.5 w-3.5" />
        </button>
      </div>

      {/* 主体区域（滚动条紧贴边缘，撑满至底部栏上方） */}
      <div className="sedge-scroll flex-1 space-y-3.5 overflow-y-auto px-3 py-3">
        {effectiveTab === 'global' ? (
          <>
            {/* 结构 */}
            <div className="space-y-0.5">
              <div className="px-2.5 pb-0.5 text-[11px] font-medium text-[var(--fg-muted)]">
                结构
              </div>
              <button
                type="button"
                disabled={readOnly}
                onMouseEnter={(e) => openSubPanel('layout', e.currentTarget)}
                onMouseLeave={scheduleSubClose}
                onClick={(e) => openSubPanel('layout', e.currentTarget)}
                className={rowBtnCls(openSub === 'layout')}
              >
                <span>导图结构</span>
                <span className="flex items-center gap-1.5 text-[11.5px] text-[var(--fg-muted)]">
                  <span>{curLayoutOpt.label}</span>
                  <ChevronRight className="h-3.5 w-3.5" />
                </span>
              </button>
              <button
                type="button"
                disabled={readOnly}
                onMouseEnter={(e) => openSubPanel('density', e.currentTarget)}
                onMouseLeave={scheduleSubClose}
                onClick={(e) => openSubPanel('density', e.currentTarget)}
                className={rowBtnCls(openSub === 'density')}
              >
                <span>布局紧凑度</span>
                <span className="flex items-center gap-1.5 text-[11.5px] text-[var(--fg-muted)]">
                  <span>{curDensityOpt.label}</span>
                  <ChevronRight className="h-3.5 w-3.5" />
                </span>
              </button>
            </div>

            <div className="h-px bg-[var(--border-subtle)]" />

            {/* 配色 */}
            <div className="space-y-0.5">
              <div className="px-2.5 pb-0.5 text-[11px] font-medium text-[var(--fg-muted)]">
                配色
              </div>
              <button
                type="button"
                disabled={readOnly}
                onMouseEnter={(e) => openSubPanel('preset', e.currentTarget)}
                onMouseLeave={scheduleSubClose}
                onClick={(e) => openSubPanel('preset', e.currentTarget)}
                className={rowBtnCls(openSub === 'preset')}
              >
                <span>配色方案</span>
                <span className="flex items-center gap-1.5">
                  <span className="inline-flex overflow-hidden rounded border border-black/10">
                    <span style={{ backgroundColor: curPreset.rootBg }} className="h-4 w-4" />
                    <span
                      style={{ backgroundColor: curPreset.branches[0] }}
                      className="h-4 w-4"
                    />
                    <span
                      style={{ backgroundColor: curPreset.branches[1] }}
                      className="h-4 w-4"
                    />
                  </span>
                  <ChevronRight className="h-3.5 w-3.5 text-[var(--fg-muted)]" />
                </span>
              </button>
              <button
                type="button"
                disabled={readOnly}
                onMouseEnter={(e) => openSubPanel('canvasBg', e.currentTarget)}
                onMouseLeave={scheduleSubClose}
                onClick={(e) => openSubPanel('canvasBg', e.currentTarget)}
                className={rowBtnCls(openSub === 'canvasBg')}
              >
                <span>画布背景色</span>
                <span className="flex items-center gap-1.5">
                  <span
                    style={{ backgroundColor: effectiveCanvasBg }}
                    className="h-4 w-7 rounded border border-black/15"
                  />
                  <ChevronRight className="h-3.5 w-3.5 text-[var(--fg-muted)]" />
                </span>
              </button>
            </div>

            <div className="h-px bg-[var(--border-subtle)]" />

            {/* 分支线 */}
            <div className="space-y-0.5">
              <div className="px-2.5 pb-0.5 text-[11px] font-medium text-[var(--fg-muted)]">
                分支线
              </div>
              <button
                type="button"
                disabled={readOnly}
                onMouseEnter={(e) => openSubPanel('edgeStyle', e.currentTarget)}
                onMouseLeave={scheduleSubClose}
                onClick={(e) => openSubPanel('edgeStyle', e.currentTarget)}
                className={rowBtnCls(openSub === 'edgeStyle')}
              >
                <span>线条形状</span>
                <span className="flex items-center gap-1.5 text-[11.5px] text-[var(--fg-muted)]">
                  {curEdgeOpt.preview}
                  <ChevronRight className="h-3.5 w-3.5" />
                </span>
              </button>
              <button
                type="button"
                disabled={readOnly}
                onMouseEnter={(e) => openSubPanel('branchLineDash', e.currentTarget)}
                onMouseLeave={scheduleSubClose}
                onClick={(e) => openSubPanel('branchLineDash', e.currentTarget)}
                className={rowBtnCls(openSub === 'branchLineDash')}
              >
                <span>线条虚实</span>
                <span className="flex items-center gap-1.5 text-[var(--fg-muted)]">
                  {renderDashPreview(globalDash)}
                  <ChevronRight className="h-3.5 w-3.5" />
                </span>
              </button>
              <button
                type="button"
                disabled={readOnly}
                onMouseEnter={(e) => openSubPanel('branchStartMarker', e.currentTarget)}
                onMouseLeave={scheduleSubClose}
                onClick={(e) => openSubPanel('branchStartMarker', e.currentTarget)}
                className={rowBtnCls(openSub === 'branchStartMarker')}
              >
                <span>起点形状</span>
                <span className="flex items-center gap-1.5 text-[var(--fg-muted)]">
                  {renderMarkerPreview(globalStartMarker, true)}
                  <ChevronRight className="h-3.5 w-3.5" />
                </span>
              </button>
              <button
                type="button"
                disabled={readOnly}
                onMouseEnter={(e) => openSubPanel('branchEndMarker', e.currentTarget)}
                onMouseLeave={scheduleSubClose}
                onClick={(e) => openSubPanel('branchEndMarker', e.currentTarget)}
                className={rowBtnCls(openSub === 'branchEndMarker')}
              >
                <span>终点形状</span>
                <span className="flex items-center gap-1.5 text-[var(--fg-muted)]">
                  {renderMarkerPreview(globalEndMarker, false)}
                  <ChevronRight className="h-3.5 w-3.5" />
                </span>
              </button>
              <button
                type="button"
                disabled={readOnly}
                onMouseEnter={(e) => openSubPanel('branchLineWidth', e.currentTarget)}
                onMouseLeave={scheduleSubClose}
                onClick={(e) => openSubPanel('branchLineWidth', e.currentTarget)}
                className={rowBtnCls(openSub === 'branchLineWidth')}
              >
                <span>线条粗细</span>
                <span className="flex items-center gap-1.5 text-[11.5px] text-[var(--fg-muted)]">
                  <span>{LINE_WIDTH_OPTIONS.find((w) => w.id === globalWidth)?.label ?? '细'}</span>
                  <ChevronRight className="h-3.5 w-3.5" />
                </span>
              </button>
              <button
                type="button"
                disabled={readOnly}
                onMouseEnter={(e) => openSubPanel('branchLineColor', e.currentTarget)}
                onMouseLeave={scheduleSubClose}
                onClick={(e) => openSubPanel('branchLineColor', e.currentTarget)}
                className={rowBtnCls(openSub === 'branchLineColor')}
              >
                <span>线条颜色</span>
                <span className="flex items-center gap-1.5">
                  {branchLineColor ? (
                    <span
                      style={{ backgroundColor: branchLineColor }}
                      className="h-4 w-7 rounded border border-black/15"
                    />
                  ) : (
                    <span className="text-[11px] text-[var(--fg-muted)]">跟随主题</span>
                  )}
                  <ChevronRight className="h-3.5 w-3.5 text-[var(--fg-muted)]" />
                </span>
              </button>
              <button
                type="button"
                disabled={readOnly}
                onClick={() => onRainbowLinesChange(!rainbowLines)}
                className="flex w-full items-center justify-between rounded-lg px-2.5 py-2 text-left text-[12.5px] text-[var(--fg-primary)] transition-colors hover:bg-[var(--bg-hover)] cursor-pointer disabled:opacity-50"
              >
                <span>彩虹线条</span>
                <span
                  aria-hidden="true"
                  className={`relative inline-flex h-[18px] w-[32px] shrink-0 items-center rounded-full transition-colors ${
                    rainbowLines
                      ? 'bg-[var(--accent)]'
                      : 'bg-[var(--border-strong,var(--bg-muted))]'
                  }`}
                >
                  <span
                    className={`inline-block h-[14px] w-[14px] transform rounded-full bg-white shadow-xs transition-transform ${
                      rainbowLines ? 'translate-x-[16px]' : 'translate-x-[2px]'
                    }`}
                  />
                </span>
              </button>
            </div>

            {!readOnly && (
              <div className="border-t border-[var(--border-subtle)] px-2.5 pt-3">
                <button
                  type="button"
                  onClick={onResetAllNodeStyles}
                  className="flex w-full items-center justify-center gap-1.5 rounded-lg border border-[var(--border-subtle)] py-1.5 text-[11.5px] text-[var(--fg-secondary)] hover:bg-[var(--bg-hover)] hover:text-[var(--fg-primary)] cursor-pointer"
                >
                  <RotateCcw className="h-3.5 w-3.5" />
                  重置节点样式
                </button>
              </div>
            )}
          </>
        ) : contextKind === 'relation' && selectedRelation ? (
          /* 连接线样式 Tab（与分支线面板样式完全统一） */
          <>
            {/* 文字 */}
            <div className="space-y-0.5">
              <div className="px-2.5 pb-0.5 text-[11px] font-medium text-[var(--fg-muted)]">
                文字
              </div>
              <div className="px-2.5 py-1">
                <input
                  value={relLabelDraft}
                  disabled={readOnly}
                  placeholder="输入连接文字"
                  onChange={(e) => setRelLabelDraft(e.target.value)}
                  onBlur={() =>
                    onUpdateRelation(selectedRelation.id, {
                      label: relLabelDraft.trim() || undefined,
                    })
                  }
                  onKeyDown={(e) => {
                    if (e.key === 'Enter') {
                      e.preventDefault();
                      onUpdateRelation(selectedRelation.id, {
                        label: relLabelDraft.trim() || undefined,
                      });
                    }
                  }}
                  className="selectable-text w-full rounded-lg border border-[var(--border-subtle)] bg-[var(--bg-app)] px-2.5 py-1.5 text-[12px] text-[var(--fg-primary)] outline-none focus:border-[var(--accent)]"
                />
              </div>
              <button
                type="button"
                disabled={readOnly}
                onMouseEnter={(e) => openSubPanel('relLabelOrientation', e.currentTarget)}
                onMouseLeave={scheduleSubClose}
                onClick={(e) => openSubPanel('relLabelOrientation', e.currentTarget)}
                className={rowBtnCls(openSub === 'relLabelOrientation')}
              >
                <span>文字方向</span>
                <span className="flex items-center gap-1.5 text-[11.5px] text-[var(--fg-muted)]">
                  <span>
                    {(selectedRelation.labelOrientation ?? 'horizontal') === 'aligned'
                      ? '跟随线条'
                      : '水平'}
                  </span>
                  <ChevronRight className="h-3.5 w-3.5" />
                </span>
              </button>
            </div>

            <div className="h-px bg-[var(--border-subtle)]" />

            {/* 连接线 */}
            <div className="space-y-0.5">
              <div className="px-2.5 pb-0.5 text-[11px] font-medium text-[var(--fg-muted)]">
                连接线
              </div>
              <button
                type="button"
                disabled={readOnly}
                onMouseEnter={(e) => openSubPanel('relDash', e.currentTarget)}
                onMouseLeave={scheduleSubClose}
                onClick={(e) => openSubPanel('relDash', e.currentTarget)}
                className={rowBtnCls(openSub === 'relDash')}
              >
                <span>线条虚实</span>
                <span className="flex items-center gap-1.5 text-[var(--fg-muted)]">
                  {renderDashPreview(selectedRelation.dashed === false ? 'solid' : 'dashed')}
                  <ChevronRight className="h-3.5 w-3.5" />
                </span>
              </button>
              <button
                type="button"
                disabled={readOnly}
                onMouseEnter={(e) => openSubPanel('relStartMarker', e.currentTarget)}
                onMouseLeave={scheduleSubClose}
                onClick={(e) => openSubPanel('relStartMarker', e.currentTarget)}
                className={rowBtnCls(openSub === 'relStartMarker')}
              >
                <span>起点形状</span>
                <span className="flex items-center gap-1.5 text-[var(--fg-muted)]">
                  {renderMarkerPreview(selectedRelation.startMarker ?? 'none', true)}
                  <ChevronRight className="h-3.5 w-3.5" />
                </span>
              </button>
              <button
                type="button"
                disabled={readOnly}
                onMouseEnter={(e) => openSubPanel('relEndMarker', e.currentTarget)}
                onMouseLeave={scheduleSubClose}
                onClick={(e) => openSubPanel('relEndMarker', e.currentTarget)}
                className={rowBtnCls(openSub === 'relEndMarker')}
              >
                <span>终点形状</span>
                <span className="flex items-center gap-1.5 text-[var(--fg-muted)]">
                  {renderMarkerPreview(selectedRelation.endMarker ?? 'arrow', false)}
                  <ChevronRight className="h-3.5 w-3.5" />
                </span>
              </button>
              <button
                type="button"
                disabled={readOnly}
                onMouseEnter={(e) => openSubPanel('relWidth', e.currentTarget)}
                onMouseLeave={scheduleSubClose}
                onClick={(e) => openSubPanel('relWidth', e.currentTarget)}
                className={rowBtnCls(openSub === 'relWidth')}
              >
                <span>线条粗细</span>
                <span className="flex items-center gap-1.5 text-[11.5px] text-[var(--fg-muted)]">
                  <span>
                    {STROKE_WIDTH_OPTIONS.find(
                      (w) => w.value === (selectedRelation.strokeWidth ?? 2)
                    )?.label ?? '中'}
                  </span>
                  <ChevronRight className="h-3.5 w-3.5" />
                </span>
              </button>
              <button
                type="button"
                disabled={readOnly}
                onMouseEnter={(e) => openSubPanel('relColor', e.currentTarget)}
                onMouseLeave={scheduleSubClose}
                onClick={(e) => openSubPanel('relColor', e.currentTarget)}
                className={rowBtnCls(openSub === 'relColor')}
              >
                <span>线条颜色</span>
                <span className="flex items-center gap-1.5">
                  <span
                    style={{ backgroundColor: selectedRelation.color ?? '#94A3B8' }}
                    className="h-4 w-7 rounded border border-black/15"
                  />
                  <ChevronRight className="h-3.5 w-3.5 text-[var(--fg-muted)]" />
                </span>
              </button>
            </div>

            {!readOnly && (
              <div className="flex items-center gap-1.5 border-t border-[var(--border-subtle)] px-2.5 pt-3">
                {(selectedRelation.control1 || selectedRelation.control2) && (
                  <button
                    type="button"
                    onClick={() =>
                      onUpdateRelation(selectedRelation.id, {
                        control1: undefined,
                        control2: undefined,
                      })
                    }
                    className="flex flex-1 items-center justify-center gap-1 rounded-lg border border-[var(--border-subtle)] py-1.5 text-[11.5px] text-[var(--fg-secondary)] hover:bg-[var(--bg-hover)] hover:text-[var(--fg-primary)] cursor-pointer"
                  >
                    <RotateCcw className="h-3.5 w-3.5" />
                    重置弧度
                  </button>
                )}
                <button
                  type="button"
                  onClick={() => onDeleteRelation(selectedRelation.id)}
                  className="flex flex-1 items-center justify-center gap-1 rounded-lg border border-[var(--danger)]/30 py-1.5 text-[11.5px] font-medium text-[var(--danger)] hover:bg-[var(--danger-soft)] cursor-pointer"
                >
                  <Trash2 className="h-3.5 w-3.5" />
                  删除连接
                </button>
              </div>
            )}
          </>
        ) : contextKind === 'summary' && selectedSummary ? (
          /* 概要样式 Tab（对照参考图：形状样式 + 括号样式） */
          <>
            {/* 形状样式 */}
            <div className="space-y-0.5">
              <div className="px-2.5 pb-0.5 text-[11px] font-medium text-[var(--fg-muted)]">
                形状样式
              </div>
              <button
                type="button"
                disabled={readOnly}
                onMouseEnter={(e) => openSubPanel('summaryShape', e.currentTarget)}
                onMouseLeave={scheduleSubClose}
                onClick={(e) => openSubPanel('summaryShape', e.currentTarget)}
                className={rowBtnCls(openSub === 'summaryShape')}
              >
                <span>形状</span>
                <span className="flex items-center gap-1.5 text-[var(--fg-muted)]">
                  <span
                    className={`h-4 w-7 border border-current ${
                      (selectedSummary.style?.shape ?? 'rounded') === 'pill'
                        ? 'rounded-full'
                        : (selectedSummary.style?.shape ?? 'rounded') === 'rectangle'
                          ? 'rounded-none'
                          : (selectedSummary.style?.shape ?? 'rounded') === 'underline'
                            ? 'rounded-none border-x-0 border-t-0 border-b-2'
                            : 'rounded-[4px]'
                    }`}
                  />
                  <ChevronRight className="h-3.5 w-3.5" />
                </span>
              </button>
              <button
                type="button"
                disabled={readOnly}
                onMouseEnter={(e) => openSubPanel('summaryBorderStyle', e.currentTarget)}
                onMouseLeave={scheduleSubClose}
                onClick={(e) => openSubPanel('summaryBorderStyle', e.currentTarget)}
                className={rowBtnCls(openSub === 'summaryBorderStyle')}
              >
                <span>边框</span>
                <span className="flex items-center gap-1.5 text-[var(--fg-muted)]">
                  <span
                    className={`h-4 w-7 ${
                      (selectedSummary.style?.borderStyle ?? 'solid') === 'none'
                        ? 'rounded-[2px] border border-dashed border-[var(--border-subtle)] opacity-45'
                        : (selectedSummary.style?.borderStyle ?? 'solid') === 'dashed'
                          ? 'rounded-[2px] border border-dashed border-current'
                          : 'rounded-[2px] border border-current'
                    }`}
                  />
                  <ChevronRight className="h-3.5 w-3.5" />
                </span>
              </button>
              <button
                type="button"
                disabled={readOnly}
                onMouseEnter={(e) => openSubPanel('summaryBorderColor', e.currentTarget)}
                onMouseLeave={scheduleSubClose}
                onClick={(e) => openSubPanel('summaryBorderColor', e.currentTarget)}
                className={rowBtnCls(openSub === 'summaryBorderColor')}
              >
                <span>边框色</span>
                <span className="flex items-center gap-1.5">
                  <span
                    style={{
                      backgroundColor:
                        selectedSummary.style?.borderColor ?? curPreset.branches[0],
                    }}
                    className="h-4 w-7 rounded border border-black/15"
                  />
                  <ChevronRight className="h-3.5 w-3.5 text-[var(--fg-muted)]" />
                </span>
              </button>
              <button
                type="button"
                disabled={readOnly}
                onMouseEnter={(e) => openSubPanel('summaryFill', e.currentTarget)}
                onMouseLeave={scheduleSubClose}
                onClick={(e) => openSubPanel('summaryFill', e.currentTarget)}
                className={rowBtnCls(openSub === 'summaryFill')}
              >
                <span>背景色</span>
                <span className="flex items-center gap-1.5">
                  {selectedSummary.style?.fillColor === 'transparent' ? (
                    <span className="flex h-4 w-7 items-center justify-center rounded border border-[var(--border-strong)] bg-[var(--bg-elevated)]">
                      <svg width="12" height="12" viewBox="0 0 14 14" fill="none" aria-hidden="true">
                        <path
                          d="M3 11L11 3"
                          stroke="#94A3B8"
                          strokeWidth="1.5"
                          strokeLinecap="round"
                        />
                      </svg>
                    </span>
                  ) : (
                    <span
                      style={{
                        backgroundColor: selectedSummary.style?.fillColor ?? '#FFFFFF',
                      }}
                      className="h-4 w-7 rounded border border-black/15"
                    />
                  )}
                  <ChevronRight className="h-3.5 w-3.5 text-[var(--fg-muted)]" />
                </span>
              </button>
              <button
                type="button"
                disabled={readOnly}
                onMouseEnter={(e) => openSubPanel('summaryTextColor', e.currentTarget)}
                onMouseLeave={scheduleSubClose}
                onClick={(e) => openSubPanel('summaryTextColor', e.currentTarget)}
                className={rowBtnCls(openSub === 'summaryTextColor')}
              >
                <span>文字颜色</span>
                <span className="flex items-center gap-1.5">
                  <span
                    style={{
                      backgroundColor: selectedSummary.style?.textColor ?? '#334155',
                    }}
                    className="h-4 w-7 rounded border border-black/15"
                  />
                  <ChevronRight className="h-3.5 w-3.5 text-[var(--fg-muted)]" />
                </span>
              </button>
            </div>

            <div className="h-px bg-[var(--border-subtle)]" />

            {/* 括号样式 */}
            <div className="space-y-0.5">
              <div className="px-2.5 pb-0.5 text-[11px] font-medium text-[var(--fg-muted)]">
                括号样式
              </div>
              <button
                type="button"
                disabled={readOnly}
                onMouseEnter={(e) => openSubPanel('summaryBracketDash', e.currentTarget)}
                onMouseLeave={scheduleSubClose}
                onClick={(e) => openSubPanel('summaryBracketDash', e.currentTarget)}
                className={rowBtnCls(openSub === 'summaryBracketDash')}
              >
                <span>线条虚实</span>
                <span className="flex items-center gap-1.5 text-[var(--fg-muted)]">
                  {renderDashPreview(selectedSummary.style?.bracketDash ?? 'solid')}
                  <ChevronRight className="h-3.5 w-3.5" />
                </span>
              </button>
              <button
                type="button"
                disabled={readOnly}
                onMouseEnter={(e) => openSubPanel('summaryBracketMarker', e.currentTarget)}
                onMouseLeave={scheduleSubClose}
                onClick={(e) => openSubPanel('summaryBracketMarker', e.currentTarget)}
                className={rowBtnCls(openSub === 'summaryBracketMarker')}
              >
                <span>两端形状</span>
                <span className="flex items-center gap-1.5 text-[var(--fg-muted)]">
                  {renderMarkerPreview(selectedSummary.style?.bracketMarker ?? 'none', false)}
                  <ChevronRight className="h-3.5 w-3.5" />
                </span>
              </button>
              <button
                type="button"
                disabled={readOnly}
                onMouseEnter={(e) => openSubPanel('summaryBracketColor', e.currentTarget)}
                onMouseLeave={scheduleSubClose}
                onClick={(e) => openSubPanel('summaryBracketColor', e.currentTarget)}
                className={rowBtnCls(openSub === 'summaryBracketColor')}
              >
                <span>线条颜色</span>
                <span className="flex items-center gap-1.5">
                  <span
                    style={{
                      backgroundColor:
                        selectedSummary.style?.bracketColor ?? curPreset.branches[0],
                    }}
                    className="h-4 w-7 rounded border border-black/15"
                  />
                  <ChevronRight className="h-3.5 w-3.5 text-[var(--fg-muted)]" />
                </span>
              </button>
            </div>

            {!readOnly && (
              <div className="flex items-center gap-1.5 border-t border-[var(--border-subtle)] px-2.5 pt-3">
                {selectedSummary.style && onResetSummaryStyle && (
                  <button
                    type="button"
                    onClick={() => onResetSummaryStyle(selectedSummary.id)}
                    className="flex flex-1 items-center justify-center gap-1 rounded-lg border border-[var(--border-subtle)] py-1.5 text-[11.5px] text-[var(--fg-secondary)] hover:bg-[var(--bg-hover)] hover:text-[var(--fg-primary)] cursor-pointer"
                  >
                    <RotateCcw className="h-3.5 w-3.5" />
                    恢复默认
                  </button>
                )}
                {onDeleteSummary && (
                  <button
                    type="button"
                    onClick={() => onDeleteSummary(selectedSummary.id)}
                    className="flex flex-1 items-center justify-center gap-1 rounded-lg border border-[var(--danger)]/30 py-1.5 text-[11.5px] font-medium text-[var(--danger)] hover:bg-[var(--danger-soft)] cursor-pointer"
                  >
                    <Trash2 className="h-3.5 w-3.5" />
                    删除概要
                  </button>
                )}
              </div>
            )}
          </>
        ) : (
          /* 主题样式 Tab（紧凑版） */
          selectedNode && (
            <div className="space-y-1.5">
              {multiSelectCount > 1 && (
                <div className="mx-1 rounded-md bg-[var(--accent)]/8 px-2 py-1 text-[11px] text-[var(--accent)]">
                  批量编辑 {multiSelectCount} 个主题
                </div>
              )}

              <div className="px-2.5 pb-0.5 text-[11px] font-medium text-[var(--fg-muted)]">
                形状样式
              </div>

              <button
                type="button"
                disabled={readOnly}
                onMouseEnter={(e) => openSubPanel('nodeShape', e.currentTarget)}
                onMouseLeave={scheduleSubClose}
                onClick={(e) => openSubPanel('nodeShape', e.currentTarget)}
                className={rowBtnCls(openSub === 'nodeShape')}
              >
                <span>形状</span>
                <span className="flex items-center gap-1.5 text-[11px] text-[var(--fg-muted)]">
                  <span>{curShapeOpt.label}</span>
                  <ChevronRight className="h-3.5 w-3.5" />
                </span>
              </button>

              <button
                type="button"
                disabled={readOnly}
                onMouseEnter={(e) => openSubPanel('nodeFill', e.currentTarget)}
                onMouseLeave={scheduleSubClose}
                onClick={(e) => openSubPanel('nodeFill', e.currentTarget)}
                className={rowBtnCls(openSub === 'nodeFill')}
              >
                <span>背景色</span>
                <span className="flex items-center gap-1.5">
                  <span
                    style={{ backgroundColor: curNodeStyle.fillColor ?? '#FFFFFF' }}
                    className="h-4 w-6 rounded border border-black/15"
                  />
                  <ChevronRight className="h-3.5 w-3.5 text-[var(--fg-muted)]" />
                </span>
              </button>

              <button
                type="button"
                disabled={readOnly}
                onMouseEnter={(e) => openSubPanel('nodeBorder', e.currentTarget)}
                onMouseLeave={scheduleSubClose}
                onClick={(e) => openSubPanel('nodeBorder', e.currentTarget)}
                className={rowBtnCls(openSub === 'nodeBorder')}
              >
                <span>边框色</span>
                <span className="flex items-center gap-1.5">
                  <span
                    style={{
                      backgroundColor: curNodeStyle.borderColor ?? curPreset.rootBg,
                    }}
                    className="h-4 w-6 rounded border border-black/15"
                  />
                  <ChevronRight className="h-3.5 w-3.5 text-[var(--fg-muted)]" />
                </span>
              </button>

              <div className="flex items-center justify-between px-2 py-1">
                <span className="text-[11px] text-[var(--fg-muted)]">文字样式</span>
                <div className="flex items-center gap-1">
                  <button
                    type="button"
                    disabled={readOnly}
                    title="加粗"
                    onClick={() => onUpdateNodeStyle({ bold: !curNodeStyle.bold })}
                    className={`rounded-md border p-1 cursor-pointer ${
                      curNodeStyle.bold
                        ? 'border-[var(--accent)] bg-[var(--accent)]/12 text-[var(--accent)]'
                        : 'border-[var(--border-subtle)] text-[var(--fg-secondary)] hover:bg-[var(--bg-hover)]'
                    }`}
                  >
                    <Bold className="h-3.5 w-3.5" />
                  </button>
                  <button
                    type="button"
                    disabled={readOnly}
                    title="斜体"
                    onClick={() => onUpdateNodeStyle({ italic: !curNodeStyle.italic })}
                    className={`rounded-md border p-1 cursor-pointer ${
                      curNodeStyle.italic
                        ? 'border-[var(--accent)] bg-[var(--accent)]/12 text-[var(--accent)]'
                        : 'border-[var(--border-subtle)] text-[var(--fg-secondary)] hover:bg-[var(--bg-hover)]'
                    }`}
                  >
                    <Italic className="h-3.5 w-3.5" />
                  </button>
                  <button
                    type="button"
                    disabled={readOnly}
                    title="下划线"
                    onClick={() => onUpdateNodeStyle({ underline: !curNodeStyle.underline })}
                    className={`rounded-md border p-1 cursor-pointer ${
                      curNodeStyle.underline
                        ? 'border-[var(--accent)] bg-[var(--accent)]/12 text-[var(--accent)]'
                        : 'border-[var(--border-subtle)] text-[var(--fg-secondary)] hover:bg-[var(--bg-hover)]'
                    }`}
                  >
                    <Underline className="h-3.5 w-3.5" />
                  </button>
                  <button
                    type="button"
                    disabled={readOnly}
                    title="删除线"
                    onClick={() =>
                      onUpdateNodeStyle({ strikethrough: !curNodeStyle.strikethrough })
                    }
                    className={`rounded-md border p-1 cursor-pointer ${
                      curNodeStyle.strikethrough
                        ? 'border-[var(--accent)] bg-[var(--accent)]/12 text-[var(--accent)]'
                        : 'border-[var(--border-subtle)] text-[var(--fg-secondary)] hover:bg-[var(--bg-hover)]'
                    }`}
                  >
                    <Strikethrough className="h-3.5 w-3.5" />
                  </button>
                </div>
              </div>

              <div className="h-px bg-[var(--border-subtle)]" />

              {/* 选中节点的分支线局部设置 */}
              <div className="space-y-0.5 pt-0.5">
                <div className="px-2.5 pb-0.5 text-[11px] font-medium text-[var(--fg-muted)]">
                  分支线
                </div>
                <button
                  type="button"
                  disabled={readOnly}
                  onMouseEnter={(e) => openSubPanel('nodeEdgeStyle', e.currentTarget)}
                  onMouseLeave={scheduleSubClose}
                  onClick={(e) => openSubPanel('nodeEdgeStyle', e.currentTarget)}
                  className={rowBtnCls(openSub === 'nodeEdgeStyle')}
                >
                  <span>线条形状</span>
                  <span className="flex items-center gap-1.5 text-[var(--fg-muted)]">
                    {curNodeEdgeOpt.preview}
                    <ChevronRight className="h-3.5 w-3.5" />
                  </span>
                </button>
                <button
                  type="button"
                  disabled={readOnly}
                  onMouseEnter={(e) => openSubPanel('nodeBranchLineDash', e.currentTarget)}
                  onMouseLeave={scheduleSubClose}
                  onClick={(e) => openSubPanel('nodeBranchLineDash', e.currentTarget)}
                  className={rowBtnCls(openSub === 'nodeBranchLineDash')}
                >
                  <span>线条虚实</span>
                  <span className="flex items-center gap-1.5 text-[var(--fg-muted)]">
                    {renderDashPreview(nodeDash)}
                    <ChevronRight className="h-3.5 w-3.5" />
                  </span>
                </button>
                <button
                  type="button"
                  disabled={readOnly}
                  onMouseEnter={(e) => openSubPanel('nodeBranchStartMarker', e.currentTarget)}
                  onMouseLeave={scheduleSubClose}
                  onClick={(e) => openSubPanel('nodeBranchStartMarker', e.currentTarget)}
                  className={rowBtnCls(openSub === 'nodeBranchStartMarker')}
                >
                  <span>起点形状</span>
                  <span className="flex items-center gap-1.5 text-[var(--fg-muted)]">
                    {renderMarkerPreview(nodeStartMarker, true)}
                    <ChevronRight className="h-3.5 w-3.5" />
                  </span>
                </button>
                <button
                  type="button"
                  disabled={readOnly}
                  onMouseEnter={(e) => openSubPanel('nodeBranchEndMarker', e.currentTarget)}
                  onMouseLeave={scheduleSubClose}
                  onClick={(e) => openSubPanel('nodeBranchEndMarker', e.currentTarget)}
                  className={rowBtnCls(openSub === 'nodeBranchEndMarker')}
                >
                  <span>终点形状</span>
                  <span className="flex items-center gap-1.5 text-[var(--fg-muted)]">
                    {renderMarkerPreview(nodeEndMarker, false)}
                    <ChevronRight className="h-3.5 w-3.5" />
                  </span>
                </button>
                <button
                  type="button"
                  disabled={readOnly}
                  onMouseEnter={(e) => openSubPanel('nodeBranchLineWidth', e.currentTarget)}
                  onMouseLeave={scheduleSubClose}
                  onClick={(e) => openSubPanel('nodeBranchLineWidth', e.currentTarget)}
                  className={rowBtnCls(openSub === 'nodeBranchLineWidth')}
                >
                  <span>线条粗细</span>
                  <span className="flex items-center gap-1.5 text-[11.5px] text-[var(--fg-muted)]">
                    <span>{LINE_WIDTH_OPTIONS.find((w) => w.id === nodeWidth)?.label ?? '细'}</span>
                    <ChevronRight className="h-3.5 w-3.5" />
                  </span>
                </button>
                <button
                  type="button"
                  disabled={readOnly}
                  onMouseEnter={(e) => openSubPanel('nodeBranchLineColor', e.currentTarget)}
                  onMouseLeave={scheduleSubClose}
                  onClick={(e) => openSubPanel('nodeBranchLineColor', e.currentTarget)}
                  className={rowBtnCls(openSub === 'nodeBranchLineColor')}
                >
                  <span>线条颜色</span>
                  <span className="flex items-center gap-1.5">
                    {nodeLineColor ? (
                      <span
                        style={{ backgroundColor: nodeLineColor }}
                        className="h-4 w-7 rounded border border-black/15"
                      />
                    ) : (
                      <span className="text-[11px] text-[var(--fg-muted)]">跟随全局</span>
                    )}
                    <ChevronRight className="h-3.5 w-3.5 text-[var(--fg-muted)]" />
                  </span>
                </button>
              </div>

              {!readOnly && (
                <div className="pt-2">
                  <div className="flex items-center overflow-hidden rounded-full border border-[var(--border-subtle)] bg-[var(--bg-app)]/70">
                    {!isSelectedNodeRoot && multiSelectCount <= 1 && onApplyNodeStyleToSiblings && (
                      <>
                        <button
                          type="button"
                          onClick={onApplyNodeStyleToSiblings}
                          className="flex-1 py-1.5 text-center text-[11.5px] font-medium text-[var(--fg-primary)] transition-colors hover:bg-[var(--bg-hover)] cursor-pointer"
                        >
                          应用到同级主题
                        </button>
                        {onResetSelectedNodeStyle && (
                          <span
                            aria-hidden="true"
                            className="h-3.5 w-px shrink-0 bg-[var(--border-subtle)]"
                          />
                        )}
                      </>
                    )}
                    {onResetSelectedNodeStyle && (
                      <button
                        type="button"
                        onClick={onResetSelectedNodeStyle}
                        className={`${
                          !isSelectedNodeRoot && multiSelectCount <= 1 && onApplyNodeStyleToSiblings
                            ? 'px-3.5'
                            : 'flex-1'
                        } py-1.5 text-center text-[11.5px] text-[var(--fg-muted)] transition-colors hover:bg-[var(--bg-hover)] hover:text-[var(--fg-primary)] cursor-pointer`}
                      >
                        恢复默认
                      </button>
                    )}
                  </div>
                </div>
              )}
            </div>
          )
        )}
      </div>

      {/* 全局样式底部栏：保存为默认样式 / 应用默认样式（参考图） */}
      {effectiveTab === 'global' && !readOnly && (
        <div className="grid shrink-0 grid-cols-2 divide-x divide-[var(--border-subtle)] border-t border-[var(--border-subtle)]">
          <div className="group/save-default relative">
            <button
              type="button"
              onClick={() => {
                const next: MindmapDefaultStyle = {
                  layout,
                  layoutDensity,
                  colorPresetId,
                  ...(canvasBg ? { canvasBg } : {}),
                  edgeStyle,
                  ...(branchLineColor ? { branchLineColor } : {}),
                  ...(branchLineStyle ? { branchLineStyle } : {}),
                  ...(rainbowLines ? { rainbowLines } : {}),
                };
                saveMindmapDefaultStyle(next);
                setSavedDefault(next);
                setJustSaved(true);
                window.setTimeout(() => setJustSaved(false), 1800);
              }}
              className="flex w-full items-center justify-center gap-1.5 rounded-bl-2xl py-2.5 text-[11px] text-[var(--fg-secondary)] transition-colors hover:bg-[var(--bg-hover)] hover:text-[var(--fg-primary)] cursor-pointer"
            >
              {justSaved ? (
                <>
                  <Check className="h-3.5 w-3.5 text-emerald-500" />
                  <span className="text-emerald-600 dark:text-emerald-400">已保存默认</span>
                </>
              ) : (
                <>
                  <Palette className="h-3.5 w-3.5" />
                  <span>保存为默认样式</span>
                </>
              )}
            </button>
            <div className="pointer-events-none invisible absolute bottom-full left-2 z-40 mb-2 w-max max-w-[252px] rounded-lg bg-[#1F2329] px-2.5 py-1.5 text-[11px] leading-snug text-white opacity-0 shadow-[var(--shadow-md)] transition-opacity duration-150 group-hover/save-default:visible group-hover/save-default:opacity-100">
              保存当前样式后新建思维导图时会默认使用
            </div>
          </div>
          <button
            type="button"
            disabled={!savedDefault}
            onClick={() => {
              if (!savedDefault) return;
              if (onApplyGlobalDefault) {
                onApplyGlobalDefault(savedDefault);
              } else {
                onLayoutChange(savedDefault.layout);
                onColorPresetChange(savedDefault.colorPresetId);
                onEdgeStyleChange(savedDefault.edgeStyle);
              }
            }}
            className="flex items-center justify-center gap-1.5 py-2.5 text-[11px] text-[var(--fg-secondary)] transition-colors hover:bg-[var(--bg-hover)] hover:text-[var(--fg-primary)] disabled:pointer-events-none disabled:opacity-40 cursor-pointer"
          >
            <Paintbrush className="h-3.5 w-3.5" />
            <span>应用默认样式</span>
          </button>
        </div>
      )}
    </div>
  );
};
