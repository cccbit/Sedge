import React, { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import { useTranslation, t as i18nT, zhCNResources, enUSResources } from '@sedge/i18n';
import {
  Arrow,
  Circle,
  Ellipse,
  Group,
  Image as KonvaImage,
  Layer,
  Line,
  Rect,
  Shape as KonvaShape,
  Stage,
  Text as KonvaText,
  Transformer,
} from 'react-konva';
import type Konva from 'konva';
import {
  ArrowUpRight,
  CheckSquare,
  ChevronDown,
  Circle as CircleIcon,
  ClipboardPaste,
  Copy,
  CornerDownRight,
  Database,
  Diamond,
  Download,
  Eraser,
  FileText,
  Frame,
  Hand,
  Highlighter,
  Image as ImageIcon,
  Lock,
  Maximize2,
  MousePointer2,
  MousePointerClick,
  Paintbrush,
  Pencil,
  Pill,
  Printer,
  RectangleHorizontal,
  Redo2,
  Scan,
  Scissors,
  Spline,
  Square,
  StickyNote,
  Table2,
  Triangle,
  Type,
  Undo2,
  Upload,
  Workflow,
  ZoomIn,
  ZoomOut,
} from 'lucide-react';
import { WorkspaceDocPickerPanel } from '@sedge/ui';
import {
  computeAssetRelativePath,
  hasNativeClipboardAdapter,
  readClipboardRich,
  readClipboardText,
} from '@sedge/core';
import {
  drawConnectorArrowHead,
  drawRoundedPolylinePath,
  getConnectorEndpointAngles,
  getElementAnchorPoint,
  pickBestAnchorSide,
  resolveConnectorGeometry,
} from './connector';
import {
  BoardExportDialog,
  type BoardExportModalKind,
  type BoardImageExportPrefs,
  type BoardPdfExportPrefs,
} from './BoardExportDialog';
import {
  base64ToBlob,
  computeBoardExportBounds,
  dataUrlToBase64,
  embedBoardDataInPngBase64,
  encodeJpegToSinglePagePdfBase64,
  exportBoardToSvg,
  resolveExportEffectiveIsDark,
  type BoardExportBackground,
  type BoardExportScope,
} from './export';
import { parseDrawioToBoardElements } from './import-drawio';
import {
  buildFormatPaintPatch,
  extractBoardElementStyle,
  isFormatPaintableElement,
  type BoardStyleSnapshot,
} from './format-painter';
import { ShapeGlyph, ShapeGridPicker } from './ShapeGridPicker';
import {
  getCalloutTailTip,
  getRingArcHandlePoint,
  getRingArcInnerRatio,
  getShapeDefinition,
  isCalloutShape,
  isLifelineShape,
} from './shapes';
import { computeSmartGuides, type AlignmentGuideLine } from './guides';
import { BoardHistoryStack, buildPatchesFromDiff } from './history';
import {
  alignBoardElements,
  cloneClipboardPayload,
  collectClipboardPayload,
  distributeBoardElements,
  estimateBoardLabelWidth,
  type AlignDirection,
  type BoardClipboardPayload,
  type DistributeAxis,
} from './layout';
import {
  DEFAULT_IMAGE_HEIGHT,
  DEFAULT_IMAGE_WIDTH,
  SECTION_PRESETS,
  SHAPE_PRESETS,
  STICKY_PRESETS,
  createBoardId,
  createConnectorElement,
  createDocRefElement,
  createImageElement,
  fitInitialImageSize,
  createMermaidElement,
  createMindmapElement,
  createPathElement,
  createSectionElement,
  createShapeElement,
  createStickyElement,
  createTableElement,
  createTextElement,
  deleteBoardElements,
  findElementsInsideSection,
  getMinZIndex,
  getNextZIndex,
  groupBoardElements,
  isAdaptiveDefaultColor,
  parseBoardDocument,
  resolveAdaptiveBoardColor,
  serializeBoardDocument,
  ungroupBoardElements,
} from './model';
import {
  eraseStrokeWithCircle,
  normalizeStrokePoints,
  simplifyPolyline,
} from './path';
import { BoardSpatialIndex, getElementBounds } from './spatial-index';

const PATH2D_CACHE_MAX = 512;
const path2DCache = new Map<string, Path2D>();
function getCachedPath2D(d: string): Path2D {
  const hit = path2DCache.get(d);
  if (hit) return hit;
  const p = new Path2D(d);
  if (path2DCache.size >= PATH2D_CACHE_MAX) {
    const oldest = path2DCache.keys().next().value;
    if (oldest !== undefined) path2DCache.delete(oldest);
  }
  path2DCache.set(d, p);
  return p;
}
import { BoardMinimap } from './BoardMinimap';
import {
  BoardBrushDock,
  BoardContextMenu,
  BoardSelectionBar,
  type BoardContextMenuState,
} from './BoardToolbar';
import {
  BoardRichTextEditor,
  type BoardRichTextEditorHandle,
} from './BoardRichTextEditor';
import { BoardTableNode } from './BoardTableNode';
import {
  deleteTableCol,
  deleteTableRow,
  getTableCellSpanRect,
  insertTableCol,
  insertTableRow,
  mergeTableCells,
  moveTableCol,
  moveTableRow,
  resizeTableCol,
  resizeTableRow,
  scaleTableElement,
  splitTableCells,
  updateTableCell,
  updateTableCellRange,
  type TableCellRange,
} from './table';
import {
  drawRichTextOnCanvas,
  measureWrappedRichTextHeight,
  remapInlineStylesByDiff,
  toggleInlineStyleInRange,
  type InlineStyleAttr,
} from './rich-text';
import {
  BOARD_IMAGE_EXPORT_PREFS_KEY,
  BOARD_PDF_EXPORT_PREFS_KEY,
  BOARD_QUICK_CREATE_STORAGE_KEY,
  BOARD_TOOL_DEFAULTS_STORAGE_KEY,
  getElementRotatedCorners,
  getElementVisualCenter,
  getRotateCursorCss,
  loadBoardImageExportPrefs,
  loadBoardPdfExportPrefs,
  loadBoardQuickCreateOpen,
  loadBoardToolDefaults,
  normalizeAngleDeg,
  openBoardLinkUrl,
  positionFromCenterAndRotation,
  type BrushToolId,
  type PersistedBoardToolDefaults,
} from './editor-utils';
import type {
  AnchorSide,
  BoardConnectorElement,
  BoardDocumentV1,
  BoardElement,
  BoardGridMode,
  BoardImageElement,
  BoardTableCell,
  BoardTableElement,
  BoardTextElement,
  BoardTextStyleRun,
  BoardPathElement,
  BoardPoint,
  BoardShapeVariant,
  BoardToolMode,
  ConnectorRouting,
} from './types';

export interface BoardDocSuggestion {
  readonly relativePath: string;
  readonly title: string;
  readonly contentKind?: string;
}

export interface BoardToolbarState {
  readonly canUndo: boolean;
  readonly canRedo: boolean;
  readonly hasSelection: boolean;
  readonly readOnly: boolean;
  readonly minimapOpen: boolean;
  readonly quickCreateOpen: boolean;
  readonly gridMode: BoardGridMode;
}

export interface BoardActionRequest {
  readonly type:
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
  readonly token: number;
}

export interface BoardEditorProps {
  readonly relativePath: string;
  readonly rawContent: string;
  readonly contentRevision: number;
  readonly colorScheme: 'light' | 'dark';
  readonly linkSuggestions?: readonly BoardDocSuggestion[];
  readonly onChange: (nextJson: string) => void;
  readonly onOpenLink?: (targetPath: string) => void;
  readonly onUploadAsset?: (file: {
    fileName: string;
    mimeType: string;
    bytesBase64: string;
  }) => Promise<string>;
  readonly resolveAssetUrl?: (assetSubPath: string) => Promise<string | null>;
  readonly onOpenAssetPicker?: (
    onSelect: (assetSubPath: string, fileName: string) => void
  ) => void;
  readonly onCreateDocument?: (params: {
    title: string;
    content: string;
  }) => Promise<{ relativePath: string; title: string; contentKind?: string } | null>;
  readonly onSaveExport?: (payload: {
    readonly fileName: string;
    readonly ext: 'svg' | 'png' | 'pdf';
    readonly content: string;
  }) => Promise<void> | void;
  /** 主工具坞停靠位置：bottom（底部横向）或 left（左侧纵向） */
  readonly toolbarPosition?: 'bottom' | 'left';
  /** 宿主页面锁定状态（只读模式，允许平移缩放与导出，禁止编辑） */
  readonly locked?: boolean;
  /** 由宿主顶部状态栏接管撤销/重做与导出入口时隐藏画板内右上角浮条 */
  readonly hideTopRightToolbar?: boolean;
  /** 来自宿主顶部状态栏的撤销/重做/导出动作指令 */
  readonly toolbarActionRequest?: BoardActionRequest | null;
  /** 向宿主顶部状态栏同步撤销/重做/选中/只读状态 */
  readonly onToolbarStateChange?: (state: BoardToolbarState) => void;
}

interface MemoBoardElementItemProps {
  readonly element: BoardElement;
  readonly isSelected: boolean;
  readonly isDark: boolean;
  readonly boardFontFamily: string;
  readonly extraKey: string;
  readonly renderRef: React.MutableRefObject<(el: BoardElement) => React.ReactNode>;
}

/**
 * 图元级 React.memo 渲染隔离壳：
 * 当画布平移、工具栏开关、菜单弹出、对齐线刷新或选中其他图元时，未变更图元跳过内部 JSX 重建与 Konva diff。
 */
const MemoBoardElementItem: React.FC<MemoBoardElementItemProps> = React.memo(
  ({ element, renderRef }) => <>{renderRef.current(element)}</>,
  (prev, next) =>
    prev.element === next.element &&
    prev.isSelected === next.isSelected &&
    prev.isDark === next.isDark &&
    prev.boardFontFamily === next.boardFontFamily &&
    prev.extraKey === next.extraKey
);
MemoBoardElementItem.displayName = 'MemoBoardElementItem';

interface TextEditOverlayState {
  elementId: string;
  elementType: 'section' | 'connector' | 'sticky' | 'text' | 'shape' | 'mindmap' | 'table';
  mindmapNodeId?: string;
  tableCell?: { row: number; col: number };
  tableTitle?: boolean;
  value: string;
  initialValue: string;
  x: number;
  y: number;
  /** 连线标签水平中心点（屏幕坐标），用于输入时居中向两侧自适应展开 */
  centerX?: number;
  width: number;
  height: number;
  /** 原始元素高度（屏幕坐标下限），防止内容删减时缩得比原元素更小 */
  minHeight?: number;
  fontSize: number;
  lineHeight: number;
  paddingTop: number;
  paddingRight: number;
  paddingBottom: number;
  paddingLeft: number;
  color: string;
  align: 'left' | 'center' | 'right';
  verticalCenter?: boolean;
  fontWeight?: 'normal' | 'bold' | 500 | 600;
  italic?: boolean;
  underline?: boolean;
  strikethrough?: boolean;
  inlineStyles?: BoardTextStyleRun[];
  initialInlineStyles?: BoardTextStyleRun[];
  backgroundColor?: string;
  rotation?: number;
  /** 单行就地编辑态（分区标题 / 连线标签），支持动态宽度与 Enter 确认 */
  singleLine?: boolean;
  /** 进入编辑态时是否自动全选默认占位文字 */
  selectAllOnFocus?: boolean;
  /** 画布缩放倍率 */
  zoom: number;
}

interface TextEditContextMenuState {
  x: number;
  y: number;
  hasSelection: boolean;
}

interface MarqueeBox {
  startX: number;
  startY: number;
  currentX: number;
  currentY: number;
}

interface DraftConnectorState {
  startBinding?: { elementId: string; anchor: AnchorSide };
  startPoint: BoardPoint;
  currentPoint: BoardPoint;
  hoverTargetId?: string;
  hoverTargetAnchor?: Exclude<AnchorSide, 'auto'>;
  fromNodeAnchor?: boolean;
  /** 纯直线模式：不吸附锚点、默认无箭头 */
  isPlainLine?: boolean;
}

interface RebindConnectorState {
  connectorId: string;
  end: 'start' | 'end';
  currentPoint: BoardPoint;
  hoverTargetId?: string;
  hoverTargetAnchor?: Exclude<AnchorSide, 'auto'>;
}

interface DraftCreateState {
  tool: Exclude<BoardToolMode, 'select' | 'pan' | 'connector'>;
  startX: number;
  startY: number;
  currentX: number;
  currentY: number;
}

interface DraftStrokeState {
  mode: 'pen' | 'highlighter';
  points: BoardPoint[];
  stroke: string;
  strokeWidth: number;
  opacity: number;
}

interface QuickConnectMenuState {
  startBinding: { elementId: string; anchor: AnchorSide };
  startPoint: BoardPoint;
  worldPoint: BoardPoint;
  screenX: number;
  screenY: number;
}

const DEFAULT_BOARD_FONT_FAMILY =
  'system-ui, -apple-system, BlinkMacSystemFont, "Segoe UI", "Microsoft YaHei UI", "PingFang SC", sans-serif';

const DEFAULT_PLACEHOLDER_TEXTS = new Set([
  '',
  zhCNResources.board.placeholders.doubleClickText,
  zhCNResources.board.placeholders.stickyNote,
  zhCNResources.board.placeholders.moduleNode,
  zhCNResources.board.placeholders.state,
  zhCNResources.board.placeholders.condition,
  zhCNResources.board.placeholders.startEnd,
  zhCNResources.board.placeholders.database,
  zhCNResources.board.placeholders.merge,
  zhCNResources.board.placeholders.inputOutput,
  zhCNResources.board.placeholders.node,
  enUSResources.board.placeholders.doubleClickText,
  enUSResources.board.placeholders.stickyNote,
  enUSResources.board.placeholders.moduleNode,
  enUSResources.board.placeholders.state,
  enUSResources.board.placeholders.condition,
  enUSResources.board.placeholders.startEnd,
  enUSResources.board.placeholders.database,
  enUSResources.board.placeholders.merge,
  enUSResources.board.placeholders.inputOutput,
  enUSResources.board.placeholders.node,
]);

function isDefaultPlaceholderText(value: string): boolean {
  const trimmed = value.trim();
  if (DEFAULT_PLACEHOLDER_TEXTS.has(trimmed)) return true;
  return (
    trimmed === i18nT('board:placeholders.doubleClickText') ||
    trimmed === i18nT('board:placeholders.stickyNote') ||
    trimmed === i18nT('board:placeholders.moduleNode') ||
    trimmed === i18nT('board:placeholders.state') ||
    trimmed === i18nT('board:placeholders.condition') ||
    trimmed === i18nT('board:placeholders.startEnd') ||
    trimmed === i18nT('board:placeholders.database') ||
    trimmed === i18nT('board:placeholders.merge') ||
    trimmed === i18nT('board:placeholders.inputOutput') ||
    trimmed === i18nT('board:placeholders.node')
  );
}

import { BoardImageNode } from './BoardImageNode';
import { BoardMermaidNode } from './BoardMermaidNode';
import { BoardMindmapNode } from './BoardMindmapNode';
import { MermaidEditorModal } from './MermaidEditorModal';
import { MindmapLayoutPicker } from './MindmapLayoutPicker';
import { TableGridPicker } from './TableGridPicker';
import { prewarmMermaidElements } from './mermaidRenderer';
import {
  addMindmapChildNode,
  addMindmapSiblingNode,
  computeMindmapLayout,
  deleteMindmapNodeById,
  findMindmapNode,
  findMindmapParent,
  getMindmapPalette,
  scaleMindmapFontSizes,
  toggleMindmapNodeCollapse,
  updateMindmapNodeProps,
  updateMindmapNodeText,
  type MindmapNodeStylePatch,
} from './mindmap';
import type {
  BoardMermaidElement,
  BoardMermaidStyleMode,
  BoardMindmapElement,
  MindmapLayoutType,
  MindmapNodeData,
} from './types';

export const BoardEditor: React.FC<BoardEditorProps> = ({
  relativePath,
  rawContent,
  contentRevision,
  colorScheme,
  linkSuggestions = [],
  onChange,
  onOpenLink,
  onUploadAsset,
  resolveAssetUrl,
  onOpenAssetPicker,
  onCreateDocument,
  onSaveExport,
  toolbarPosition = 'left',
  locked = false,
  hideTopRightToolbar = false,
  toolbarActionRequest,
  onToolbarStateChange,
}) => {
  const { t } = useTranslation('board');
  const isDark = colorScheme === 'dark';
  const selectionColor = useMemo(() => {
    if (typeof window === 'undefined' || typeof document === 'undefined') return '#2563EB';
    const val = getComputedStyle(document.documentElement)
      .getPropertyValue('--selection-accent')
      .trim();
    return val || '#2563EB';
  }, [colorScheme]);
  const containerRef = useRef<HTMLDivElement | null>(null);
  const mainDockRef = useRef<HTMLDivElement | null>(null);
  const stageRef = useRef<Konva.Stage | null>(null);
  const sceneLayerRef = useRef<Konva.Layer | null>(null);
  const quickCopyTimerRef = useRef<number | null>(null);
  const exportCopiedTimerRef = useRef<number | null>(null);
  const rotateCleanupRef = useRef<(() => void) | null>(null);
  const clipboardRef = useRef<BoardClipboardPayload>({ nodes: [], connectors: [] });
  const preferInternalPasteRef = useRef<boolean>(false);

  const [exportModalKind, setExportModalKind] = useState<BoardExportModalKind | null>(null);
  const [mermaidModal, setMermaidModal] = useState<{
    mode: 'create' | 'edit';
    elementId?: string;
    initialCode?: string;
    initialStyleMode?: BoardMermaidStyleMode;
  } | null>(null);
  const [imageExportPrefs, setImageExportPrefs] = useState<BoardImageExportPrefs>(() =>
    loadBoardImageExportPrefs()
  );
  const [pdfExportPrefs, setPdfExportPrefs] = useState<BoardPdfExportPrefs>(() =>
    loadBoardPdfExportPrefs()
  );
  const [exportPreviewUrl, setExportPreviewUrl] = useState<string | null>(null);
  const [exportPreviewMeta, setExportPreviewMeta] = useState<string>('');
  const [exportPreviewLoading, setExportPreviewLoading] = useState<boolean>(false);
  const [exportOversized, setExportOversized] = useState<boolean>(false);
  const [exportBusy, setExportBusy] = useState<boolean>(false);
  const [exportCopied, setExportCopied] = useState<boolean>(false);
  const [quickCopyNotice, setQuickCopyNotice] = useState<string | null>(null);
  const transformerRef = useRef<Konva.Transformer | null>(null);
  const historyRef = useRef<BoardHistoryStack>(new BoardHistoryStack(150));
  const lastEmittedRef = useRef<string>('');
  const lastPathRef = useRef<string>(relativePath);

  const initialParsed = useMemo(() => parseBoardDocument(rawContent), []);
  const [stageSize, setStageSize] = useState({ width: 960, height: 640 });
  const [mainDockWidth, setMainDockWidth] = useState(496);
  const [doc, setDoc] = useState<BoardDocumentV1>(() => initialParsed.document);
  const docRef = useRef<BoardDocumentV1>(doc);
  docRef.current = doc;
  const [parseReadOnlyReason, setParseReadOnlyReason] = useState<string | undefined>(
    () => initialParsed.readOnlyReason
  );
  const readOnlyReason = locked ? t('readOnly.lockedMode') : parseReadOnlyReason;
  const [tool, setTool] = useState<BoardToolMode>('select');
  const [selectedIds, setSelectedIds] = useState<string[]>([]);
  const [hoveredElementId, setHoveredElementId] = useState<string | null>(null);
  const hoverClearTimerRef = useRef<number | null>(null);
  const cancelHoverClear = useCallback(() => {
    if (hoverClearTimerRef.current !== null) {
      window.clearTimeout(hoverClearTimerRef.current);
      hoverClearTimerRef.current = null;
    }
  }, []);
  const scheduleHoverClear = useCallback(
    (elementId: string) => {
      cancelHoverClear();
      hoverClearTimerRef.current = window.setTimeout(() => {
        setHoveredElementId((prev) => (prev === elementId ? null : prev));
        hoverClearTimerRef.current = null;
      }, 220);
    },
    [cancelHoverClear]
  );
  useEffect(() => () => cancelHoverClear(), [cancelHoverClear]);
  const [draggingIds, setDraggingIds] = useState<Set<string>>(() => new Set());
  const [rotateIndicator, setRotateIndicator] = useState<{ x: number; y: number; angle: number } | null>(null);
  const [openLinkToken, setOpenLinkToken] = useState(0);
  const [hoveredLinkTip, setHoveredLinkTip] = useState<{
    elementId: string;
    x: number;
    y: number;
    url: string;
  } | null>(null);
  const calloutTailBeforeRef = useRef<BoardElement | null>(null);
  const ringRatioBeforeRef = useRef<BoardElement | null>(null);
  const lifelineBeforeRef = useRef<BoardElement | null>(null);
  const textTransformAnchorRef = useRef<string>('');
  const transformSnapshotRef = useRef<{
    elementsBefore: Record<string, BoardElement>;
    touchedIds: Set<string>;
  } | null>(null);
  const [liveTransformBox, setLiveTransformBox] = useState<{
    elementId: string;
    x: number;
    y: number;
    width: number;
    height: number;
    rotation: number;
  } | null>(null);
  const rotateDragRef = useRef<{
    center: { x: number; y: number };
    startPointerAngleDeg: number;
    elementsBefore: Record<string, BoardElement>;
    items: Array<{
      id: string;
      width: number;
      height: number;
      cx: number;
      cy: number;
      rotation: number;
    }>;
  } | null>(null);
  const [guides, setGuides] = useState<AlignmentGuideLine[]>([]);
  const [marquee, setMarquee] = useState<MarqueeBox | null>(null);
  const [draftConnector, setDraftConnector] = useState<DraftConnectorState | null>(null);
  const [rebindConnector, setRebindConnector] = useState<RebindConnectorState | null>(null);
  const [dragConnectorControl, setDragConnectorControl] = useState<
    | {
        connectorId: string;
        kind: 'elbow';
        axis: 'x' | 'y';
        startWorld: BoardPoint;
        baseOffset: number;
        currentOffset: number;
      }
    | {
        connectorId: string;
        kind: 'curve';
        startWorld: BoardPoint;
        baseOffset: BoardPoint;
        currentOffset: BoardPoint;
      }
    | null
  >(null);
  const [connectorDragOffset, setConnectorDragOffset] = useState<{
    id: string;
    dx: number;
    dy: number;
  } | null>(null);
  const [hoveredConnectorId, setHoveredConnectorId] = useState<string | null>(null);
  const [draftCreate, setDraftCreate] = useState<DraftCreateState | null>(null);
  const [dockDrag, setDockDrag] = useState<{
    payload:
      | { kind: 'text' }
      | { kind: 'sticky' }
      | { kind: 'shape'; variant: BoardShapeVariant }
      | { kind: 'line'; routing: ConnectorRouting; plainLine: boolean }
      | { kind: 'section' }
      | { kind: 'table' }
      | { kind: 'mindmap'; layout: MindmapLayoutType };
    startClientX: number;
    startClientY: number;
    clientX: number;
    clientY: number;
    active: boolean;
    overCancelZone: boolean;
  } | null>(null);
  const suppressNextDockClickRef = useRef(false);
  const dockDragRef = useRef(dockDrag);
  dockDragRef.current = dockDrag;

  const startDockDrag = useCallback(
    (
      payload:
        | { kind: 'text' }
        | { kind: 'sticky' }
        | { kind: 'shape'; variant: BoardShapeVariant }
        | { kind: 'line'; routing: ConnectorRouting; plainLine: boolean }
        | { kind: 'section' }
        | { kind: 'table' }
        | { kind: 'mindmap'; layout: MindmapLayoutType },
      e: React.PointerEvent<HTMLElement>
    ) => {
      if (readOnlyReason || e.button !== 0) return;
      setDockDrag({
        payload,
        startClientX: e.clientX,
        startClientY: e.clientY,
        clientX: e.clientX,
        clientY: e.clientY,
        active: false,
        overCancelZone: true,
      });
    },
    [readOnlyReason]
  );
  const initialToolDefaultsRef = useRef<PersistedBoardToolDefaults | null>(null);
  if (!initialToolDefaultsRef.current) {
    initialToolDefaultsRef.current = loadBoardToolDefaults();
  }
  const initialToolDefaults = initialToolDefaultsRef.current;

  const [draftStroke, setDraftStroke] = useState<DraftStrokeState | null>(null);
  const [penColor, setPenColor] = useState<string>(initialToolDefaults.penColor);
  const [highlighterColor, setHighlighterColor] = useState<string>(initialToolDefaults.highlighterColor);
  const [penWidth, setPenWidth] = useState<number>(initialToolDefaults.penWidth);
  // 橡皮擦指示器直接操作 Konva Circle ref，鼠标移动时 0 次 React 重渲染
  const eraserCircleRef = useRef<Konva.Circle | null>(null);
  const updateEraserCursorVisual = useCallback((pt: BoardPoint | null) => {
    const circle = eraserCircleRef.current;
    if (!circle) return;
    if (pt) {
      circle.position({ x: pt.x, y: pt.y });
      if (!circle.visible()) circle.visible(true);
    } else if (circle.visible()) {
      circle.visible(false);
    }
    circle.getLayer()?.batchDraw();
  }, []);
  const [activeShapeVariant, setActiveShapeVariant] = useState<BoardShapeVariant>(
    initialToolDefaults.shapeVariant
  );
  const [activeConnectorRouting, setActiveConnectorRouting] = useState<ConnectorRouting>(
    initialToolDefaults.connectorRouting
  );
  const [activeConnectorPlainLine, setActiveConnectorPlainLine] = useState<boolean>(
    Boolean(initialToolDefaults.connectorPlainLine)
  );
  const [lastBrushTool, setLastBrushTool] = useState<BrushToolId>(initialToolDefaults.brushTool);
  const [shapeMenuOpen, setShapeMenuOpen] = useState(false);
  const [connectorMenuOpen, setConnectorMenuOpen] = useState(false);
  const [sectionMenuOpen, setSectionMenuOpen] = useState(false);
  const [brushMenuOpen, setBrushMenuOpen] = useState(false);
  const [tableMenuOpen, setTableMenuOpen] = useState(false);
  const [mindmapMenuOpen, setMindmapMenuOpen] = useState(false);
  const [activeMindmapLayout, setActiveMindmapLayout] = useState<MindmapLayoutType>('right');
  const [selectedMindmapNode, setSelectedMindmapNode] = useState<{
    elementId: string;
    nodeId: string;
  } | null>(null);
  const [selectedTableCell, setSelectedTableCell] = useState<{
    elementId: string;
    startRow: number;
    startCol: number;
    endRow: number;
    endCol: number;
  } | null>(null);
  const [quickConnectMenu, setQuickConnectMenu] = useState<QuickConnectMenuState | null>(null);
  const [minimapOpen, setMinimapOpen] = useState(false);
  const [quickCreateOpen, setQuickCreateOpen] = useState<boolean>(() =>
    loadBoardQuickCreateOpen()
  );
  const [exportMenuOpen, setExportMenuOpen] = useState(false);
  const [zoomMenuOpen, setZoomMenuOpen] = useState(false);
  const [textEdit, setTextEdit] = useState<TextEditOverlayState | null>(null);
  const textEditRef = useRef<TextEditOverlayState | null>(null);
  textEditRef.current = textEdit;
  const commitTextEditRef = useRef<() => void>(() => {});
  const [textEditLineRange, setTextEditLineRange] = useState<{
    startLine: number;
    endLine: number;
  } | null>(null);
  const [textEditSelection, setTextEditSelection] = useState<{
    start: number;
    end: number;
  } | null>(null);
  const syncTextEditLineRange = useCallback(
    (el: HTMLTextAreaElement | HTMLInputElement | null) => {
      if (!el) return;
      const val = el.value;
      const selStart = el.selectionStart ?? 0;
      const selEnd = el.selectionEnd ?? selStart;
      const startLine = val.slice(0, selStart).split('\n').length - 1;
      const endPos = selEnd > selStart && val[selEnd - 1] === '\n' ? selEnd - 1 : selEnd;
      const endLine = Math.max(startLine, val.slice(0, endPos).split('\n').length - 1);
      setTextEditLineRange((prev) =>
        prev && prev.startLine === startLine && prev.endLine === endLine
          ? prev
          : { startLine, endLine }
      );
    },
    []
  );
  const [textContextMenu, setTextContextMenu] = useState<TextEditContextMenuState | null>(null);
  const [contextMenu, setContextMenu] = useState<BoardContextMenuState | null>(null);
  const [copiedStyle, setCopiedStyle] = useState<BoardStyleSnapshot | null>(null);
  const [formatPainter, setFormatPainter] = useState<{
    readonly mode: 'once' | 'continuous';
    readonly style: BoardStyleSnapshot;
  } | null>(null);
  const [docRefMenuOpen, setDocRefMenuOpen] = useState(false);
  const [docRefQuery, setDocRefQuery] = useState('');
  const docRefSearchInputRef = useRef<HTMLInputElement | null>(null);
  const tableMenuRef = useRef<HTMLDivElement | null>(null);
  const dockHoverCloseTimerRef = useRef<number | null>(null);
  const zoomHoverCloseTimerRef = useRef<number | null>(null);
  const drawioInputRef = useRef<HTMLInputElement | null>(null);

  const openZoomMenuByHover = useCallback(() => {
    if (zoomHoverCloseTimerRef.current !== null) {
      window.clearTimeout(zoomHoverCloseTimerRef.current);
      zoomHoverCloseTimerRef.current = null;
    }
    setZoomMenuOpen(true);
  }, []);

  const scheduleZoomMenuClose = useCallback(() => {
    if (zoomHoverCloseTimerRef.current !== null) {
      window.clearTimeout(zoomHoverCloseTimerRef.current);
    }
    zoomHoverCloseTimerRef.current = window.setTimeout(() => {
      setZoomMenuOpen(false);
      zoomHoverCloseTimerRef.current = null;
    }, 160);
  }, []);

  useEffect(() => {
    return () => {
      if (zoomHoverCloseTimerRef.current !== null) {
        window.clearTimeout(zoomHoverCloseTimerRef.current);
      }
    };
  }, []);

  // 持久化工具栏上一次使用的默认子工具与画笔样式
  useEffect(() => {
    if (typeof window === 'undefined') return;
    try {
      const payload: PersistedBoardToolDefaults = {
        shapeVariant: activeShapeVariant,
        connectorRouting: activeConnectorRouting,
        connectorPlainLine: activeConnectorPlainLine,
        brushTool: lastBrushTool,
        penColor,
        highlighterColor,
        penWidth,
      };
      window.localStorage.setItem(BOARD_TOOL_DEFAULTS_STORAGE_KEY, JSON.stringify(payload));
    } catch {
      // 忽略隐私模式或配额限制
    }
  }, [
    activeShapeVariant,
    activeConnectorRouting,
    activeConnectorPlainLine,
    lastBrushTool,
    penColor,
    highlighterColor,
    penWidth,
  ]);

  const cancelDockMenuClose = useCallback(() => {
    if (dockHoverCloseTimerRef.current !== null) {
      window.clearTimeout(dockHoverCloseTimerRef.current);
      dockHoverCloseTimerRef.current = null;
    }
  }, []);

  const openDockMenuByHover = useCallback(
    (menu: 'shape' | 'connector' | 'section' | 'table' | 'brush' | 'mindmap' | 'docRef') => {
      cancelDockMenuClose();
      setShapeMenuOpen(menu === 'shape');
      setConnectorMenuOpen(menu === 'connector');
      setSectionMenuOpen(menu === 'section');
      setTableMenuOpen(menu === 'table');
      setBrushMenuOpen(menu === 'brush');
      setMindmapMenuOpen(menu === 'mindmap');
      setDocRefMenuOpen(menu === 'docRef');
    },
    [cancelDockMenuClose]
  );

  const scheduleDockMenuClose = useCallback(() => {
    cancelDockMenuClose();
    dockHoverCloseTimerRef.current = window.setTimeout(() => {
      setShapeMenuOpen(false);
      setConnectorMenuOpen(false);
      setSectionMenuOpen(false);
      const isEditingTableSize =
        tableMenuRef.current !== null &&
        document.activeElement instanceof HTMLInputElement &&
        tableMenuRef.current.contains(document.activeElement);
      if (!isEditingTableSize) {
        setTableMenuOpen(false);
      }
      setBrushMenuOpen(false);
      setMindmapMenuOpen(false);
      const isSearchingDocRef =
        docRefSearchInputRef.current !== null &&
        document.activeElement === docRefSearchInputRef.current;
      if (!isSearchingDocRef) {
        setDocRefMenuOpen(false);
      }
      dockHoverCloseTimerRef.current = null;
    }, 150);
  }, [cancelDockMenuClose]);

  useEffect(() => {
    if (!docRefMenuOpen) {
      setDocRefQuery('');
    }
  }, [docRefMenuOpen]);

  useEffect(() => () => cancelDockMenuClose(), [cancelDockMenuClose]);

  useEffect(() => {
    if (toolbarPosition !== 'bottom' || readOnlyReason) return;
    const node = mainDockRef.current;
    if (!node) return;
    const updateWidth = () => {
      const w = Math.round(node.getBoundingClientRect().width);
      if (w > 0) setMainDockWidth((prev) => (Math.abs(prev - w) > 1 ? w : prev));
    };
    updateWidth();
    if (typeof ResizeObserver === 'undefined') return;
    const ro = new ResizeObserver(updateWidth);
    ro.observe(node);
    return () => ro.disconnect();
  }, [toolbarPosition, readOnlyReason]);
  const [spacePressed, setSpacePressed] = useState(false);
  const [shiftPressed, setShiftPressed] = useState(false);
  const [historyTick, setHistoryTick] = useState(0);
  const openTextEditorRef = useRef<((el: BoardElement, initialChar?: string) => void) | null>(null);
  const textEditInputRef = useRef<HTMLInputElement | HTMLTextAreaElement | null>(null);
  const richTextEditRef = useRef<BoardRichTextEditorHandle | null>(null);

  // 拖拽事务快照：pointerdown 记录起点，pointerup 合并单条原子补丁
  const dragSnapshotRef = useRef<{
    elementsBefore: Record<string, BoardElement>;
    movingIds: string[];
    startPointer?: BoardPoint;
    initialPositions: Record<string, { x: number; y: number }>;
  } | null>(null);

  // 橡皮擦单次按压事务快照：松手时合并为单条原子 Undo 记录
  const eraserSnapshotRef = useRef<{
    elementsBefore: Record<string, BoardElement>;
    touchedIds: Set<string>;
  } | null>(null);

  const isPanningRef = useRef(false);
  const panLastPosRef = useRef<BoardPoint | null>(null);
  const rightPanRef = useRef<{ start: BoardPoint; moved: boolean } | null>(null);
  const suppressNextContextMenuRef = useRef(false);

  // 切换文档或卸载前，若存在未提交的内联文本编辑，先以旧文档上下文自动提交防丢字
  useEffect(() => {
    return () => {
      const pending = textEditRef.current;
      if (pending && pending.value !== pending.initialValue) {
        commitTextEditRef.current();
      }
    };
  }, [relativePath]);

  // 当切换文档或外部强制重载（contentRevision 变化）时重新解析文档并清空独立历史栈
  useEffect(() => {
    const pathChanged = lastPathRef.current !== relativePath;
    lastPathRef.current = relativePath;
    if (!pathChanged && rawContent === lastEmittedRef.current) return;
    const parsed = parseBoardDocument(rawContent);
    docRef.current = parsed.document;
    setDoc(parsed.document);
    setParseReadOnlyReason(parsed.readOnlyReason);
    setSelectedIds([]);
    setTextEdit(null);
    setTextContextMenu(null);
    setContextMenu(null);
    historyRef.current.clear();
    setHistoryTick((t) => t + 1);
  }, [relativePath, contentRevision, rawContent]);

  // 锁定白板时自动退出选中/编辑态并切到抓手便于浏览，解锁时恢复选择工具
  useEffect(() => {
    if (locked) {
      setSelectedIds([]);
      setTextEdit(null);
      setTextContextMenu(null);
      setContextMenu(null);
      setDraftStroke(null);
      setDraftCreate(null);
      setDraftConnector(null);
      setTool('pan');
    } else {
      setTool((prev) => (prev === 'pan' ? 'select' : prev));
    }
  }, [locked]);

  // 同步 Sedge 全局 --font-ui 字体栈，并在设置页切换字体时实时响应更新
  const readUiFontFamily = () => {
    if (typeof window === 'undefined') return DEFAULT_BOARD_FONT_FAMILY;
    const computed = getComputedStyle(document.documentElement)
      .getPropertyValue('--font-ui')
      .trim();
    return computed || DEFAULT_BOARD_FONT_FAMILY;
  };
  const [boardFontFamily, setBoardFontFamily] = useState<string>(readUiFontFamily);
  useEffect(() => {
    if (typeof window === 'undefined') return;
    const syncFont = () => {
      const next = readUiFontFamily();
      setBoardFontFamily((prev) => (prev === next ? prev : next));
    };
    syncFont();
    const mo = new MutationObserver(syncFont);
    mo.observe(document.documentElement, { attributes: true, attributeFilter: ['style'] });
    return () => mo.disconnect();
  }, []);

  // 实时跟踪屏幕 DPR 变化（如多屏拖放或调整系统缩放），首次挂载与变更时均按真实 DPR 同步各 Konva Layer
  const [devicePixelRatio, setDevicePixelRatio] = useState<number>(() =>
    typeof window !== 'undefined' && window.devicePixelRatio > 0 ? window.devicePixelRatio : 1
  );
  useEffect(() => {
    if (typeof window === 'undefined') return;
    const syncStagePixelRatio = (dpr: number) => {
      const stage = stageRef.current;
      if (!stage) return;
      for (const layer of stage.getLayers()) {
        if (layer.getCanvas().getPixelRatio() !== dpr) {
          layer.getCanvas().setPixelRatio(dpr);
          layer.batchDraw();
        }
      }
    };
    let mediaQuery: MediaQueryList | null = null;
    const handleDprChange = () => {
      const nextDpr = window.devicePixelRatio > 0 ? window.devicePixelRatio : 1;
      setDevicePixelRatio(nextDpr);
      syncStagePixelRatio(nextDpr);
      bindMediaQuery();
    };
    const bindMediaQuery = () => {
      mediaQuery?.removeEventListener('change', handleDprChange);
      const curDpr = window.devicePixelRatio > 0 ? window.devicePixelRatio : 1;
      mediaQuery = window.matchMedia(`(resolution: ${curDpr}dppx)`);
      mediaQuery.addEventListener('change', handleDprChange);
    };
    syncStagePixelRatio(window.devicePixelRatio > 0 ? window.devicePixelRatio : 1);
    bindMediaQuery();
    return () => {
      mediaQuery?.removeEventListener('change', handleDprChange);
    };
  }, []);

  // 监听容器尺寸变化：按当前 DPR 对齐 CSS 宽高步进（如 1.5x 对齐偶数、1.25x/1.75x 对齐 4 的倍数），
  // 确保 Konva 内部 canvas.width = width * dpr 严格为整数，消除非整数 DPR 截断引起的整屏二次插值
  useEffect(() => {
    const el = containerRef.current;
    if (!el) return;
    const getCssSizeStep = (dpr: number): number => {
      for (let k = 1; k <= 8; k += 1) {
        if (Math.abs(k * dpr - Math.round(k * dpr)) < 1e-4) {
          return k;
        }
      }
      return 1;
    };
    const updateSize = () => {
      const rect = el.getBoundingClientRect();
      if (rect.width > 0 && rect.height > 0) {
        const step = getCssSizeStep(devicePixelRatio);
        const width = Math.max(step, Math.floor(rect.width / step) * step);
        const height = Math.max(step, Math.floor(rect.height / step) * step);
        setStageSize((prev) =>
          prev.width === width && prev.height === height ? prev : { width, height }
        );
      }
    };
    updateSize();
    const ro = new ResizeObserver(updateSize);
    ro.observe(el);
    return () => ro.disconnect();
  }, [devicePixelRatio]);

  // 组件卸载时兜底清理全局定时器与未释放的旋转窗口监听
  useEffect(() => {
    return () => {
      if (quickCopyTimerRef.current) {
        window.clearTimeout(quickCopyTimerRef.current);
        quickCopyTimerRef.current = null;
      }
      if (exportCopiedTimerRef.current) {
        window.clearTimeout(exportCopiedTimerRef.current);
        exportCopiedTimerRef.current = null;
      }
      rotateCleanupRef.current?.();
      rotateCleanupRef.current = null;
    };
  }, []);

  // 增量同步 rbush 空间索引；拖拽/旋转/控点调整期间暂停重建，松手后增量 diff 更新
  const spatialIndexRef = useRef<BoardSpatialIndex | null>(null);
  const isRotating = rotateIndicator !== null;
  const spatialIndex = useMemo(() => {
    const suspended =
      draggingIds.size > 0 ||
      isRotating ||
      calloutTailBeforeRef.current !== null ||
      ringRatioBeforeRef.current !== null ||
      lifelineBeforeRef.current !== null;
    if (suspended && spatialIndexRef.current) {
      return spatialIndexRef.current;
    }
    const idx = spatialIndexRef.current ?? new BoardSpatialIndex();
    idx.syncDiff(doc.elements);
    spatialIndexRef.current = idx;
    return idx;
  }, [doc.elements, draggingIds.size, isRotating]);

  const emitTimerRef = useRef<number | null>(null);
  const pendingEmitDocRef = useRef<BoardDocumentV1 | null>(null);
  const onChangeLatestRef = useRef(onChange);
  onChangeLatestRef.current = onChange;

  const flushPendingEmitDoc = useCallback(() => {
    if (emitTimerRef.current !== null) {
      window.clearTimeout(emitTimerRef.current);
      emitTimerRef.current = null;
    }
    const pending = pendingEmitDocRef.current;
    if (!pending) return;
    pendingEmitDocRef.current = null;
    const serialized = serializeBoardDocument(pending);
    lastEmittedRef.current = serialized;
    onChangeLatestRef.current(serialized);
  }, []);

  useEffect(() => {
    return () => {
      flushPendingEmitDoc();
    };
  }, [flushPendingEmitDoc]);

  const emitDocChange = useCallback(
    (nextDoc: BoardDocumentV1) => {
      pendingEmitDocRef.current = nextDoc;
      if (emitTimerRef.current !== null) {
        window.clearTimeout(emitTimerRef.current);
      }
      emitTimerRef.current = window.setTimeout(() => {
        emitTimerRef.current = null;
        const latest = pendingEmitDocRef.current;
        if (!latest) return;
        pendingEmitDocRef.current = null;
        const serialized = serializeBoardDocument(latest);
        lastEmittedRef.current = serialized;
        onChangeLatestRef.current(serialized);
      }, 150);
    },
    []
  );

  // 打开或加载白板文件时，将文件内保存的 icon 同步至侧边栏与标签页
  useEffect(() => {
    if (!relativePath || typeof window === 'undefined') return;
    window.dispatchEvent(
      new CustomEvent('sedge:doc-icon-changed', {
        detail: { relativePath, icon: doc.icon ?? '', source: 'editor' },
      })
    );
  }, [relativePath, doc.icon]);

  // 监听来自左侧栏的图标修改，实时写入当前打开的 .board.json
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
      const next: BoardDocumentV1 = { ...prev };
      if (nextIcon) {
        next.icon = nextIcon;
      } else {
        delete next.icon;
      }
      docRef.current = next;
      setDoc(next);
      emitDocChange(next);
    };
    window.addEventListener('sedge:doc-icon-changed', onSidebarIconChanged);
    return () => {
      window.removeEventListener('sedge:doc-icon-changed', onSidebarIconChanged);
    };
  }, [relativePath, readOnlyReason, emitDocChange]);

  const commitElementsChange = useCallback(
    (
      label: string,
      updater: (prev: BoardDocumentV1) => BoardDocumentV1,
      touchedIds?: Iterable<string>,
      recordHistory = true
    ) => {
      if (readOnlyReason) return;
      const prev = docRef.current;
      const next = updater(prev);
      if (recordHistory) {
        const ids =
          touchedIds ??
          new Set([...Object.keys(prev.elements), ...Object.keys(next.elements)]);
        const patches = buildPatchesFromDiff(prev.elements, next.elements, ids);
        const groupsChanged = JSON.stringify(prev.groups) !== JSON.stringify(next.groups);
        if (patches.length > 0 || groupsChanged) {
          historyRef.current.push({
            label,
            patches,
            groupsBefore: groupsChanged ? prev.groups : undefined,
            groupsAfter: groupsChanged ? next.groups : undefined,
          });
          setHistoryTick((t) => t + 1);
        }
      }
      docRef.current = next;
      setDoc(next);
      emitDocChange(next);
    },
    [emitDocChange, readOnlyReason]
  );

  const insertPresetSection = useCallback(
    (width: number, height: number) => {
      const vp = docRef.current.viewport;
      const cx = (stageSize.width / 2 - vp.x) / Math.max(0.1, vp.zoom);
      const cy = (stageSize.height / 2 - vp.y) / Math.max(0.1, vp.zoom);
      const base = createSectionElement(
        Math.round(cx - width / 2),
        Math.round(cy - height / 2),
        getMinZIndex(docRef.current.elements)
      );
      const created = { ...base, width, height };
      commitElementsChange(
        t('history.addSection'),
        (prev) => ({ ...prev, elements: { ...prev.elements, [created.id]: created } }),
        [created.id]
      );
      setSelectedIds([created.id]);
      setSectionMenuOpen(false);
      setTool('select');
    },
    [commitElementsChange, stageSize.height, stageSize.width]
  );

  const openCreateMermaidModal = useCallback(() => {
    if (readOnlyReason) return;
    setMermaidModal({ mode: 'create', initialStyleMode: 'board' });
  }, [readOnlyReason]);

  const openEditMermaidModal = useCallback(
    (el: BoardMermaidElement) => {
      if (readOnlyReason) return;
      setMermaidModal({
        mode: 'edit',
        elementId: el.id,
        initialCode: el.code,
        initialStyleMode: el.styleMode,
      });
    },
    [readOnlyReason]
  );

  const handleConfirmMermaidModal = useCallback(
    (payload: {
      code: string;
      styleMode: BoardMermaidStyleMode;
      naturalWidth: number;
      naturalHeight: number;
    }) => {
      if (!mermaidModal || readOnlyReason) return;
      if (mermaidModal.mode === 'edit' && mermaidModal.elementId) {
        const targetId = mermaidModal.elementId;
        commitElementsChange(
          t('history.updateMermaid'),
          (prev) => {
            const existing = prev.elements[targetId];
            if (!existing || existing.type !== 'mermaid') return prev;
            const baseNatW = Math.max(1, existing.naturalWidth ?? existing.width);
            const visualScale = Math.min(4, Math.max(0.25, existing.width / baseNatW));
            const nextWidth = Math.max(80, Math.round(payload.naturalWidth * visualScale));
            const nextHeight = Math.max(60, Math.round(payload.naturalHeight * visualScale));
            return {
              ...prev,
              elements: {
                ...prev.elements,
                [targetId]: {
                  ...existing,
                  code: payload.code,
                  styleMode: payload.styleMode,
                  width: nextWidth,
                  height: nextHeight,
                  naturalWidth: payload.naturalWidth,
                  naturalHeight: payload.naturalHeight,
                },
              },
            };
          },
          [targetId]
        );
      } else {
        const vp = docRef.current.viewport;
        const centerX = (stageSize.width / 2 - vp.x) / vp.zoom;
        const centerY = (stageSize.height / 2 - vp.y) / vp.zoom;
        const maxInitialSide = 560;
        const fitScale = Math.min(
          1,
          maxInitialSide / Math.max(payload.naturalWidth, payload.naturalHeight, 1)
        );
        const w = Math.max(120, Math.round(payload.naturalWidth * fitScale));
        const h = Math.max(80, Math.round(payload.naturalHeight * fitScale));
        const created = createMermaidElement({
          x: Math.round(centerX - w / 2),
          y: Math.round(centerY - h / 2),
          width: w,
          height: h,
          zIndex: getNextZIndex(docRef.current.elements),
          code: payload.code,
          styleMode: payload.styleMode,
          naturalWidth: payload.naturalWidth,
          naturalHeight: payload.naturalHeight,
        });
        commitElementsChange(
          t('history.insertMermaid'),
          (prev) => ({ ...prev, elements: { ...prev.elements, [created.id]: created } }),
          [created.id]
        );
        setSelectedIds([created.id]);
        setTool('select');
      }
      setMermaidModal(null);
    },
    [commitElementsChange, mermaidModal, readOnlyReason, stageSize.height, stageSize.width]
  );

  // 当选中元素变化时清理不匹配的思维导图子节点选中态
  useEffect(() => {
    setSelectedMindmapNode((prev) => {
      if (!prev) return null;
      if (selectedIds.length === 1 && selectedIds[0] === prev.elementId) return prev;
      return null;
    });
  }, [selectedIds]);

  const openMindmapNodeEditor = useCallback(
    (el: BoardMindmapElement, nodeId: string, initialChar?: string) => {
      if (readOnlyReason || el.locked) return;
      const targetNode = findMindmapNode(el.root, nodeId);
      if (!targetNode) return;
      const computed = computeMindmapLayout(el.root, el.layout, boardFontFamily, isDark);
      const posNode = computed.nodes.find((n) => n.id === nodeId);
      if (!posNode) return;
      const palette = getMindmapPalette(isDark);
      const branch = palette.branches[Math.max(0, posNode.branchIndex) % palette.branches.length]!;
      const textColor =
        posNode.depth === 0
          ? palette.rootText
          : posNode.depth === 1
            ? branch.text
            : palette.leafText;
      const { x: vx, y: vy, zoom } = docRef.current.viewport;
      const rawText = targetNode.text;
      const isPlaceholder =
        rawText === zhCNResources.board.placeholders.centerTopic ||
        rawText === zhCNResources.board.placeholders.subTopic ||
        rawText === zhCNResources.board.placeholders.branchTopic ||
        rawText.startsWith(`${zhCNResources.board.placeholders.branchTopic} `) ||
        rawText === enUSResources.board.placeholders.centerTopic ||
        rawText === enUSResources.board.placeholders.subTopic ||
        rawText === enUSResources.board.placeholders.branchTopic ||
        rawText.startsWith(`${enUSResources.board.placeholders.branchTopic} `) ||
        rawText === t('placeholders.centerTopic') ||
        rawText === t('placeholders.subTopic') ||
        rawText === t('placeholders.branchTopic') ||
        rawText.startsWith(`${t('placeholders.branchTopic')} `);
      const value =
        initialChar !== undefined
          ? isPlaceholder
            ? initialChar
            : `${rawText}${initialChar}`
          : rawText;
      const screenW = Math.max(posNode.w, 60) * zoom;
      const centerX = (el.x + posNode.x + posNode.w / 2) * zoom + vx;
      setTextContextMenu(null);
      setContextMenu(null);
      const quoteIndent = posNode.blockType === 'quote' ? 10 : 0;
      const resolvedNodeColor = posNode.color
        ? resolveAdaptiveBoardColor(posNode.color, isDark)
        : posNode.linkUrl
          ? isDark
            ? '#60A5FA'
            : '#3B63D1'
          : textColor;
      const nodeWeight: TextEditOverlayState['fontWeight'] =
        posNode.fontWeight === '700' || posNode.fontWeight === 'bold'
          ? 'bold'
          : posNode.fontWeight === '600'
            ? 600
            : posNode.fontWeight === '500'
              ? 500
              : 'normal';
      setTextEdit({
        elementId: el.id,
        elementType: 'mindmap',
        mindmapNodeId: nodeId,
        value,
        initialValue: rawText,
        x: centerX - screenW / 2,
        centerX,
        y: (el.y + posNode.y) * zoom + vy,
        width: screenW,
        height: posNode.h * zoom,
        fontSize: posNode.fontSize * zoom,
        lineHeight: posNode.lineHeight / posNode.fontSize,
        paddingTop: posNode.py * zoom,
        paddingRight: posNode.px * zoom,
        paddingBottom: posNode.py * zoom,
        paddingLeft: (posNode.px + quoteIndent) * zoom,
        color: resolvedNodeColor,
        align: posNode.align,
        verticalCenter: true,
        fontWeight: nodeWeight,
        italic: Boolean(posNode.italic),
        underline: Boolean(posNode.underline),
        strikethrough: Boolean(posNode.strikethrough),
        inlineStyles: posNode.inlineStyles,
        initialInlineStyles: posNode.inlineStyles,
        backgroundColor: posNode.backgroundColor,
        selectAllOnFocus: initialChar === undefined,
        zoom,
      });
    },
    [boardFontFamily, isDark, readOnlyReason]
  );

  const applyMindmapMutation = useCallback(
    (
      elementId: string,
      label: string,
      mutate: (
        el: BoardMindmapElement
      ) => { root: MindmapNodeData; layout?: MindmapLayoutType; selectNodeId?: string; editNewNode?: boolean } | null
    ) => {
      if (readOnlyReason) return;
      const existing = docRef.current.elements[elementId];
      if (!existing || existing.type !== 'mindmap' || existing.locked) return;
      const result = mutate(existing);
      if (!result) return;
      const nextLayout = result.layout ?? existing.layout;
      const oldComputed = computeMindmapLayout(existing.root, existing.layout, boardFontFamily, isDark);
      const newComputed = computeMindmapLayout(result.root, nextLayout, boardFontFamily, isDark);
      const oldRootPos = oldComputed.nodes.find((n) => n.id === existing.root.id);
      const newRootPos = newComputed.nodes.find((n) => n.id === result.root.id);
      const nextX =
        oldRootPos && newRootPos
          ? Math.round(existing.x + oldRootPos.x - newRootPos.x)
          : existing.x;
      const nextY =
        oldRootPos && newRootPos
          ? Math.round(existing.y + oldRootPos.y - newRootPos.y)
          : existing.y;
      const updatedEl: BoardMindmapElement = {
        ...existing,
        x: nextX,
        y: nextY,
        width: newComputed.width,
        height: newComputed.height,
        layout: nextLayout,
        root: result.root,
      };
      commitElementsChange(
        label,
        (prev) => ({ ...prev, elements: { ...prev.elements, [elementId]: updatedEl } }),
        [elementId]
      );
      if (result.selectNodeId) {
        setSelectedIds([elementId]);
        setSelectedMindmapNode({ elementId, nodeId: result.selectNodeId });
        if (result.editNewNode) {
          const targetNodeId = result.selectNodeId;
          window.requestAnimationFrame(() => {
            openMindmapNodeEditor(updatedEl, targetNodeId);
          });
        }
      }
    },
    [boardFontFamily, commitElementsChange, isDark, openMindmapNodeEditor, readOnlyReason]
  );

  const openTableTitleEditor = useCallback(
    (el: BoardTableElement) => {
      if (readOnlyReason || el.locked) return;
      const { x: vx, y: vy, zoom } = docRef.current.viewport;
      const rawTitle = el.title || t('common.table');
      const labelWidthWorld = Math.max(46, estimateBoardLabelWidth(rawTitle, 12) + 16);
      setTextContextMenu(null);
      setContextMenu(null);
      setTextEdit({
        elementId: el.id,
        elementType: 'table',
        tableTitle: true,
        value: rawTitle,
        initialValue: el.title ?? '',
        x: el.x * zoom + vx,
        y: (el.y - 40) * zoom + vy,
        width: labelWidthWorld * zoom,
        height: 24 * zoom,
        fontSize: 12 * zoom,
        lineHeight: 1.2,
        paddingTop: 0,
        paddingRight: 8 * zoom,
        paddingBottom: 0,
        paddingLeft: 8 * zoom,
        color: isDark ? '#E2E8F0' : '#475569',
        align: 'left',
        fontWeight: 500,
        singleLine: true,
        selectAllOnFocus: true,
        zoom,
      });
    },
    [isDark, readOnlyReason]
  );

  const openTableCellEditor = useCallback(
    (el: BoardTableElement, row: number, col: number, initialChar?: string) => {
      if (readOnlyReason || el.locked) return;
      const spanRect = getTableCellSpanRect(el, row, col);
      const safeRow = spanRect.row;
      const safeCol = spanRect.col;
      const cell = el.cells[safeRow]?.[safeCol];
      if (!cell) return;
      const { x: vx, y: vy, zoom } = docRef.current.viewport;
      const rawText = cell.text;
      const value = initialChar !== undefined ? `${rawText}${initialChar}` : rawText;
      const cellFontSize = cell.fontSize ?? el.fontSize;
      const quoteIndent = cell.blockType === 'quote' ? 10 : 0;
      const rawColor = cell.color ?? el.color;
      const editColor =
        cell.linkUrl && isAdaptiveDefaultColor(rawColor)
          ? isDark
            ? '#60A5FA'
            : '#3B63D1'
          : resolveAdaptiveBoardColor(rawColor, isDark);
      const rawWeight = cell.fontWeight ?? 'normal';
      const fontWeight: TextEditOverlayState['fontWeight'] =
        rawWeight === 'medium' ? 500 : rawWeight === 'semibold' ? 600 : rawWeight;
      const rSpan = Math.max(1, cell.rowSpan ?? 1);
      const cSpan = Math.max(1, cell.colSpan ?? 1);
      setTextContextMenu(null);
      setContextMenu(null);
      setSelectedIds([el.id]);
      setSelectedTableCell({
        elementId: el.id,
        startRow: safeRow,
        startCol: safeCol,
        endRow: safeRow + rSpan - 1,
        endCol: safeCol + cSpan - 1,
      });
      setTextEdit({
        elementId: el.id,
        elementType: 'table',
        tableCell: { row: safeRow, col: safeCol },
        value,
        initialValue: rawText,
        x: (el.x + spanRect.x) * zoom + vx,
        y: (el.y + spanRect.y) * zoom + vy,
        width: spanRect.width * zoom,
        height: spanRect.height * zoom,
        minHeight: spanRect.height * zoom,
        fontSize: cellFontSize * zoom,
        lineHeight: 1.4,
        paddingTop: 8 * zoom,
        paddingRight: 10 * zoom,
        paddingBottom: 8 * zoom,
        paddingLeft: (10 + quoteIndent) * zoom,
        color: editColor,
        align: cell.align ?? 'center',
        verticalCenter: true,
        fontWeight,
        italic: Boolean(cell.italic),
        underline: Boolean(cell.underline),
        strikethrough: Boolean(cell.strikethrough),
        inlineStyles: cell.inlineStyles,
        initialInlineStyles: cell.inlineStyles,
        backgroundColor: cell.backgroundColor,
        selectAllOnFocus: false,
        zoom,
      });
    },
    [isDark, readOnlyReason]
  );

  const handleInsertTable = useCallback(
    (rows = 3, cols = 3) => {
      if (readOnlyReason) return;
      const vp = docRef.current.viewport;
      const centerX = (stageSize.width / 2 - vp.x) / vp.zoom;
      const centerY = (stageSize.height / 2 - vp.y) / vp.zoom;
      const draft = createTableElement(0, 0, getNextZIndex(docRef.current.elements), rows, cols);
      const placed: BoardTableElement = {
        ...draft,
        x: Math.round(centerX - draft.width / 2),
        y: Math.round(centerY - draft.height / 2),
      };
      commitElementsChange(
        t('history.addTable'),
        (prev) => ({ ...prev, elements: { ...prev.elements, [placed.id]: placed } }),
        [placed.id]
      );
      setTool('select');
      setSelectedIds([placed.id]);
      setSelectedTableCell({
        elementId: placed.id,
        startRow: 0,
        startCol: 0,
        endRow: 0,
        endCol: 0,
      });
      setShapeMenuOpen(false);
      setConnectorMenuOpen(false);
      setTableMenuOpen(false);
      setBrushMenuOpen(false);
      setSectionMenuOpen(false);
      setMindmapMenuOpen(false);
      setDocRefMenuOpen(false);
    },
    [commitElementsChange, readOnlyReason, stageSize.height, stageSize.width]
  );

  const mutateTable = useCallback(
    (
      tableId: string,
      label: string,
      updater: (cur: BoardTableElement) => BoardTableElement,
      nextRange?: TableCellRange
    ) => {
      if (readOnlyReason) return;
      commitElementsChange(
        label,
        (prev) => {
          const cur = prev.elements[tableId];
          if (!cur || cur.type !== 'table' || cur.locked) return prev;
          const nextEl = updater(cur);
          if (nextEl === cur) return prev;
          return { ...prev, elements: { ...prev.elements, [tableId]: nextEl } };
        },
        [tableId]
      );
      if (nextRange) {
        setSelectedTableCell({ elementId: tableId, ...nextRange });
      }
    },
    [commitElementsChange, readOnlyReason]
  );

  const handleUpdateTableCell = useCallback(
    (tableId: string, row: number, col: number, patch: Partial<BoardTableCell>) => {
      if (readOnlyReason) return;
      if (
        textEdit &&
        textEdit.elementType === 'table' &&
        textEdit.elementId === tableId &&
        textEdit.tableCell?.row === row &&
        textEdit.tableCell?.col === col
      ) {
        const nextValue = typeof patch.text === 'string' ? patch.text : textEdit.value;
        const nextInlineStyles =
          'inlineStyles' in patch
            ? patch.inlineStyles
            : typeof patch.text === 'string' && textEdit.inlineStyles
              ? remapInlineStylesByDiff(textEdit.value, patch.text, textEdit.inlineStyles)
              : textEdit.inlineStyles;
        setTextEdit((prev) => {
          if (
            !prev ||
            prev.elementId !== tableId ||
            prev.tableCell?.row !== row ||
            prev.tableCell?.col !== col
          ) {
            return prev;
          }
          const z = prev.zoom;
          const fw =
            patch.fontWeight === 'medium'
              ? 500
              : patch.fontWeight === 'semibold'
                ? 600
                : patch.fontWeight ?? prev.fontWeight;
          const quoteIndent =
            'blockType' in patch ? (patch.blockType === 'quote' ? 10 : 0) : null;
          return {
            ...prev,
            value: nextValue,
            fontSize: patch.fontSize ? patch.fontSize * z : prev.fontSize,
            fontWeight: fw,
            color: patch.color ? resolveAdaptiveBoardColor(patch.color, isDark) : prev.color,
            align: patch.align ?? prev.align,
            italic: 'italic' in patch ? Boolean(patch.italic) : prev.italic,
            underline: 'underline' in patch ? Boolean(patch.underline) : prev.underline,
            strikethrough:
              'strikethrough' in patch ? Boolean(patch.strikethrough) : prev.strikethrough,
            inlineStyles: nextInlineStyles,
            backgroundColor:
              'backgroundColor' in patch ? patch.backgroundColor : prev.backgroundColor,
            paddingLeft:
              quoteIndent !== null ? (10 + quoteIndent) * z : prev.paddingLeft,
          };
        });
      }
      mutateTable(tableId, t('history.updateCellStyle'), (cur) => updateTableCell(cur, row, col, patch));
    },
    [isDark, mutateTable, readOnlyReason, textEdit]
  );

  const handleInsertMindmap = useCallback(
    (layout: MindmapLayoutType) => {
      if (readOnlyReason) return;
      setActiveMindmapLayout(layout);
      setMindmapMenuOpen(false);
      const vp = docRef.current.viewport;
      const centerX = (stageSize.width / 2 - vp.x) / vp.zoom;
      const centerY = (stageSize.height / 2 - vp.y) / vp.zoom;
      const draft = createMindmapElement({
        x: 0,
        y: 0,
        zIndex: getNextZIndex(docRef.current.elements),
        layout,
        fontFamily: boardFontFamily,
        isDark,
      });
      const created: BoardMindmapElement = {
        ...draft,
        x: Math.round(centerX - draft.width / 2),
        y: Math.round(centerY - draft.height / 2),
      };
      commitElementsChange(
        t('history.insertMindmap'),
        (prev) => ({ ...prev, elements: { ...prev.elements, [created.id]: created } }),
        [created.id]
      );
      setSelectedIds([created.id]);
      setSelectedMindmapNode({ elementId: created.id, nodeId: created.root.id });
      setTool('select');
    },
    [boardFontFamily, commitElementsChange, isDark, readOnlyReason, stageSize.height, stageSize.width]
  );

  const handleAddMindmapChild = useCallback(
    (elementId: string, parentNodeId: string) => {
      applyMindmapMutation(elementId, t('history.addMindmapChild'), (el) => {
        const { root, createdId } = addMindmapChildNode(el.root, parentNodeId, t('placeholders.subTopic'));
        return { root, selectNodeId: createdId, editNewNode: true };
      });
    },
    [applyMindmapMutation]
  );

  const handleAddMindmapSibling = useCallback(
    (elementId: string, targetNodeId: string) => {
      applyMindmapMutation(elementId, t('history.addMindmapSibling'), (el) => {
        const { root, createdId } = addMindmapSiblingNode(el.root, targetNodeId, t('placeholders.branchTopic'));
        return { root, selectNodeId: createdId, editNewNode: true };
      });
    },
    [applyMindmapMutation]
  );

  const handleDeleteMindmapNode = useCallback(
    (elementId: string, targetNodeId: string) => {
      const existing = docRef.current.elements[elementId];
      if (!existing || existing.type !== 'mindmap') return;
      if (targetNodeId === existing.root.id) {
        if (existing.locked) return;
        setSelectedMindmapNode(null);
        commitElementsChange(t('history.deleteMindmap'), (prev) =>
          deleteBoardElements(prev, new Set([elementId]))
        );
        setSelectedIds([]);
        return;
      }
      applyMindmapMutation(elementId, t('history.deleteMindmapNode'), (el) => {
        const { root, fallbackSelectedId } = deleteMindmapNodeById(el.root, targetNodeId);
        return { root, selectNodeId: fallbackSelectedId };
      });
    },
    [applyMindmapMutation, commitElementsChange]
  );

  const handleToggleMindmapCollapse = useCallback(
    (elementId: string, nodeId: string) => {
      applyMindmapMutation(elementId, t('history.toggleMindmapCollapse'), (el) => ({
        root: toggleMindmapNodeCollapse(el.root, nodeId),
        selectNodeId: nodeId,
      }));
    },
    [applyMindmapMutation]
  );

  const handleChangeMindmapLayout = useCallback(
    (elementId: string, nextLayout: MindmapLayoutType) => {
      setActiveMindmapLayout(nextLayout);
      applyMindmapMutation(elementId, t('history.switchMindmapLayout'), (el) => ({
        root: el.root,
        layout: nextLayout,
      }));
    },
    [applyMindmapMutation]
  );

  // 监听左侧工作空间文件树拖拽释放到当前画板：在落点插入文档引用卡
  useEffect(() => {
    if (typeof window === 'undefined') return;
    const onBoardDropDoc = (e: Event) => {
      if (readOnlyReason) return;
      const detail = (
        e as CustomEvent<{
          relativePath?: string;
          title?: string;
          contentKind?: string;
          clientX?: number;
          clientY?: number;
        }>
      ).detail;
      if (!detail?.relativePath || typeof detail.clientX !== 'number' || typeof detail.clientY !== 'number') {
        return;
      }
      const container = containerRef.current;
      if (!container) return;
      const rect = container.getBoundingClientRect();
      if (
        detail.clientX < rect.left ||
        detail.clientX > rect.right ||
        detail.clientY < rect.top ||
        detail.clientY > rect.bottom
      ) {
        return;
      }
      const { x: vx, y: vy, zoom } = docRef.current.viewport;
      const worldX = (detail.clientX - rect.left - vx) / zoom;
      const worldY = (detail.clientY - rect.top - vy) / zoom;
      const refEl = createDocRefElement(
        Math.round(worldX - 130),
        Math.round(worldY - 46),
        getNextZIndex(docRef.current.elements),
        detail.relativePath,
        detail.title || detail.relativePath,
        detail.contentKind
      );
      commitElementsChange(
        t('history.dropDocRef'),
        (prev) => ({ ...prev, elements: { ...prev.elements, [refEl.id]: refEl } }),
        [refEl.id]
      );
      setSelectedIds([refEl.id]);
    };
    window.addEventListener('sedge:board-drop-doc', onBoardDropDoc);
    return () => {
      window.removeEventListener('sedge:board-drop-doc', onBoardDropDoc);
    };
  }, [commitElementsChange, readOnlyReason]);

  const handleUndo = useCallback(() => {
    if (readOnlyReason) return;
    const undone = historyRef.current.undo(docRef.current);
    if (!undone) return;
    docRef.current = undone;
    setDoc(undone);
    setSelectedIds((prev) => prev.filter((id) => Boolean(undone.elements[id])));
    emitDocChange(undone);
    setHistoryTick((t) => t + 1);
  }, [emitDocChange, readOnlyReason]);

  const handleRedo = useCallback(() => {
    if (readOnlyReason) return;
    const redone = historyRef.current.redo(docRef.current);
    if (!redone) return;
    docRef.current = redone;
    setDoc(redone);
    setSelectedIds((prev) => prev.filter((id) => Boolean(redone.elements[id])));
    emitDocChange(redone);
    setHistoryTick((t) => t + 1);
  }, [emitDocChange, readOnlyReason]);

  const handleDeleteSelected = useCallback(() => {
    if (readOnlyReason || selectedIds.length === 0) return;
    const toDelete = new Set(
      selectedIds.filter((id) => {
        const el = docRef.current.elements[id];
        return Boolean(el && !el.locked);
      })
    );
    if (toDelete.size === 0) return;
    commitElementsChange(
      t('history.deleteElements'),
      (prev) => deleteBoardElements(prev, toDelete),
      undefined,
      true
    );
    setSelectedIds((prev) => prev.filter((id) => !toDelete.has(id)));
  }, [commitElementsChange, readOnlyReason, selectedIds]);

  const pasteClipboardPayload = useCallback(
    (payload: BoardClipboardPayload) => {
      if (readOnlyReason) return;
      if (payload.nodes.length === 0 && payload.connectors.length === 0) return;
      let newIds: string[] = [];
      commitElementsChange(t('history.duplicatePaste'), (prev) => {
        const result = cloneClipboardPayload(
          payload,
          getNextZIndex(prev.elements),
          createBoardId,
          24
        );
        if (result.elements.length === 0) return prev;
        const nextElements: Record<string, BoardElement> = { ...prev.elements };
        for (const el of result.elements) {
          nextElements[el.id] = el;
        }
        newIds = result.newIds;
        const nextGroups =
          Object.keys(result.newGroups).length > 0
            ? { ...prev.groups, ...result.newGroups }
            : prev.groups;
        return { ...prev, elements: nextElements, groups: nextGroups };
      });
      if (newIds.length > 0) setSelectedIds(newIds);
    },
    [commitElementsChange, readOnlyReason]
  );

  const measureImageFileSize = useCallback(
    async (file: File, dataUrl: string): Promise<{ width: number; height: number } | null> => {
      try {
        if (typeof createImageBitmap === 'function') {
          const bmp = await createImageBitmap(file);
          const size = { width: bmp.width, height: bmp.height };
          bmp.close();
          if (size.width > 0 && size.height > 0) return size;
        }
      } catch {
        // 回退至 HTMLImageElement 解码
      }
      return new Promise((resolve) => {
        const img = new window.Image();
        img.onload = () => {
          const nw = img.naturalWidth || img.width;
          const nh = img.naturalHeight || img.height;
          resolve(nw > 0 && nh > 0 ? { width: nw, height: nh } : null);
        };
        img.onerror = () => resolve(null);
        img.src = dataUrl;
      });
    },
    []
  );

  const uploadAndInsertImages = useCallback(
    async (
      files: File[],
      worldAnchor: BoardPoint,
      options?: { centerAtAnchor?: boolean }
    ) => {
      if (readOnlyReason || !onUploadAsset || files.length === 0) return;
      const createdIds: string[] = [];
      for (let i = 0; i < files.length; i += 1) {
        const file = files[i]!;
        const dataUrl = await new Promise<string>((resolve, reject) => {
          const reader = new FileReader();
          reader.onload = () => {
            resolve(typeof reader.result === 'string' ? reader.result : '');
          };
          reader.onerror = () => reject(reader.error ?? new Error(t('notices.readImageFailed')));
          reader.readAsDataURL(file);
        });
        const commaIdx = dataUrl.indexOf(',');
        const bytesBase64 = commaIdx >= 0 ? dataUrl.slice(commaIdx + 1) : dataUrl;
        const fileName = file.name || `pasted-image-${Date.now()}.png`;
        const [naturalSize, assetSubPath] = await Promise.all([
          measureImageFileSize(file, dataUrl),
          onUploadAsset({
            fileName,
            mimeType: file.type || 'image/png',
            bytesBase64,
          }),
        ]);
        const relRef = computeAssetRelativePath(relativePath, assetSubPath);
        const fitted = naturalSize
          ? fitInitialImageSize(naturalSize.width, naturalSize.height)
          : { width: DEFAULT_IMAGE_WIDTH, height: DEFAULT_IMAGE_HEIGHT };
        const posX = options?.centerAtAnchor
          ? Math.round(worldAnchor.x - fitted.width / 2) + i * 24
          : Math.round(worldAnchor.x) + i * 24;
        const posY = options?.centerAtAnchor
          ? Math.round(worldAnchor.y - fitted.height / 2) + i * 24
          : Math.round(worldAnchor.y) + i * 24;
        const createdIdHolder: { id: string } = { id: '' };
        commitElementsChange(
          t('history.insertImage'),
          (prev) => {
            const imgEl = createImageElement(
              posX,
              posY,
              getNextZIndex(prev.elements),
              relRef,
              fileName,
              naturalSize
                ? {
                    width: fitted.width,
                    height: fitted.height,
                    naturalWidth: naturalSize.width,
                    naturalHeight: naturalSize.height,
                  }
                : undefined
            );
            createdIdHolder.id = imgEl.id;
            return { ...prev, elements: { ...prev.elements, [imgEl.id]: imgEl } };
          },
          undefined
        );
        if (createdIdHolder.id) createdIds.push(createdIdHolder.id);
      }
      if (createdIds.length > 0) setSelectedIds(createdIds);
    },
    [commitElementsChange, measureImageFileSize, onUploadAsset, readOnlyReason, relativePath]
  );

  const handleImageNaturalSizeLoaded = useCallback(
    (elementId: string, naturalWidth: number, naturalHeight: number) => {
      if (naturalWidth <= 0 || naturalHeight <= 0) return;
      setDoc((prev) => {
        const existing = prev.elements[elementId];
        if (!existing || existing.type !== 'image') return prev;
        const hadNatural = Boolean(existing.naturalWidth && existing.naturalHeight);
        const isDefaultPlaceholderSize =
          Math.abs(existing.width - DEFAULT_IMAGE_WIDTH) <= 1 &&
          Math.abs(existing.height - DEFAULT_IMAGE_HEIGHT) <= 1;
        if (
          existing.naturalWidth === naturalWidth &&
          existing.naturalHeight === naturalHeight &&
          (!isDefaultPlaceholderSize || hadNatural)
        ) {
          return prev;
        }
        let nextX = existing.x;
        let nextY = existing.y;
        let nextW = existing.width;
        let nextH = existing.height;
        // 仅当元素此前未记录真实尺寸且仍处于默认 280x190 占位比例时，静默按真实比例居中校正
        if (!hadNatural && isDefaultPlaceholderSize) {
          const fitted = fitInitialImageSize(naturalWidth, naturalHeight);
          nextX = Math.round(existing.x + (existing.width - fitted.width) / 2);
          nextY = Math.round(existing.y + (existing.height - fitted.height) / 2);
          nextW = fitted.width;
          nextH = fitted.height;
        }
        const updated: BoardImageElement = {
          ...existing,
          x: nextX,
          y: nextY,
          width: nextW,
          height: nextH,
          naturalWidth,
          naturalHeight,
        };
        const nextDoc: BoardDocumentV1 = {
          ...prev,
          elements: { ...prev.elements, [elementId]: updated },
        };
        docRef.current = nextDoc;
        if (!readOnlyReason) {
          emitDocChange(nextDoc);
        }
        return nextDoc;
      });
    },
    [emitDocChange, readOnlyReason]
  );

  const insertPastedTextElement = useCallback(
    (rawText: string, worldAnchor: { x: number; y: number }): boolean => {
      if (readOnlyReason) return false;
      const text = rawText.replace(/\r\n/g, '\n').replace(/\r/g, '\n').trim();
      if (!text) return false;
      const base = createTextElement(0, 0, getNextZIndex(docRef.current.elements), text);
      const measured = measureTextBoxWorldSize(base.text, base.fontSize, base.fontWeight);
      const created: BoardTextElement = {
        ...base,
        x: Math.round(worldAnchor.x - measured.width / 2),
        y: Math.round(worldAnchor.y - measured.height / 2),
        width: measured.width,
        height: measured.height,
      };
      commitElementsChange(
        t('history.pasteText'),
        (prev) => ({ ...prev, elements: { ...prev.elements, [created.id]: created } }),
        [created.id]
      );
      setSelectedIds([created.id]);
      return true;
    },
    [commitElementsChange, readOnlyReason]
  );

  const pasteExternalClipboardAt = useCallback(
    async (worldAnchor: { x: number; y: number }): Promise<boolean> => {
      if (readOnlyReason) return false;
      try {
        const rich = await readClipboardRich();
        if (rich.imageFiles && rich.imageFiles.length > 0 && onUploadAsset) {
          await uploadAndInsertImages(rich.imageFiles, worldAnchor, { centerAtAnchor: true });
          return true;
        }
        if (rich.filePaths && rich.filePaths.length > 0 && onUploadAsset) {
          const imagePaths = rich.filePaths.filter((p) =>
            /\.(png|jpe?g|webp|gif|bmp|svg)$/i.test(p)
          );
          if (imagePaths.length > 0) {
            let insertOffset = 0;
            window.dispatchEvent(
              new CustomEvent('sedge://import-pasted-assets', {
                detail: {
                  paths: imagePaths,
                  onSelect: (assetSubPath: string, fileName: string) => {
                    const relRef = computeAssetRelativePath(relativePath, assetSubPath);
                    const offset = insertOffset * 24;
                    insertOffset += 1;
                    const createdIdHolder: { id: string } = { id: '' };
                    commitElementsChange(
                      t('history.insertImage'),
                      (prev) => {
                        const imgEl = createImageElement(
                          Math.round(worldAnchor.x - 140 + offset),
                          Math.round(worldAnchor.y - 95 + offset),
                          getNextZIndex(prev.elements),
                          relRef,
                          fileName
                        );
                        createdIdHolder.id = imgEl.id;
                        return { ...prev, elements: { ...prev.elements, [imgEl.id]: imgEl } };
                      },
                      undefined
                    );
                    if (createdIdHolder.id) setSelectedIds([createdIdHolder.id]);
                  },
                },
              })
            );
            return true;
          }
        }
        if (rich.text && rich.text.trim()) {
          return insertPastedTextElement(rich.text, worldAnchor);
        }
      } catch {
        // 读取系统剪贴板失败时静默忽略
      }
      return false;
    },
    [
      commitElementsChange,
      insertPastedTextElement,
      onUploadAsset,
      readOnlyReason,
      relativePath,
      uploadAndInsertImages,
    ]
  );

  const showQuickCopyNotice = useCallback((msg: string) => {
    setQuickCopyNotice(msg);
    if (quickCopyTimerRef.current) {
      window.clearTimeout(quickCopyTimerRef.current);
    }
    quickCopyTimerRef.current = window.setTimeout(() => {
      setQuickCopyNotice(null);
      quickCopyTimerRef.current = null;
    }, 2200);
  }, []);

  const canFormatPaintSelected =
    selectedIds.length === 1 && isFormatPaintableElement(doc.elements[selectedIds[0]!]);

  const applyStyleToElementIds = useCallback(
    (targetIds: readonly string[], style: BoardStyleSnapshot, label: string): number => {
      if (readOnlyReason || targetIds.length === 0) return 0;
      const currentElements = docRef.current.elements;
      const uniqueIds = Array.from(new Set(targetIds));
      const patches = new Map<string, Partial<BoardElement>>();
      for (const id of uniqueIds) {
        const el = currentElements[id];
        if (!el) continue;
        const patch = buildFormatPaintPatch(el, style);
        if (patch) patches.set(id, patch);
      }
      if (patches.size === 0) return 0;
      commitElementsChange(label, (prev) => {
        const nextElements: Record<string, BoardElement> = { ...prev.elements };
        for (const [id, patch] of patches) {
          const cur = nextElements[id];
          if (!cur) continue;
          nextElements[id] = { ...cur, ...patch } as BoardElement;
        }
        return { ...prev, elements: nextElements };
      });
      return patches.size;
    },
    [commitElementsChange, readOnlyReason]
  );

  const handleCopyStyle = useCallback(() => {
    if (selectedIds.length !== 1) return;
    const source = docRef.current.elements[selectedIds[0]!];
    if (!source) return;
    const snapshot = extractBoardElementStyle(source);
    if (!snapshot) {
      showQuickCopyNotice(t('notices.unsupportedCopyStyle'));
      return;
    }
    setCopiedStyle(snapshot);
    showQuickCopyNotice(t('notices.styleCopied'));
  }, [selectedIds, showQuickCopyNotice]);

  const handlePasteStyle = useCallback(() => {
    if (readOnlyReason || !copiedStyle || selectedIds.length === 0) return;
    const applied = applyStyleToElementIds(selectedIds, copiedStyle, t('history.pasteStyle'));
    if (applied > 0) {
      showQuickCopyNotice(
        applied > 1 ? t('notices.styleAppliedMany', { count: applied }) : t('notices.stylePasted')
      );
    } else {
      showQuickCopyNotice(t('notices.noCompatibleStyle'));
    }
  }, [applyStyleToElementIds, copiedStyle, readOnlyReason, selectedIds, showQuickCopyNotice]);

  const handleStartFormatPainter = useCallback(
    (continuous: boolean) => {
      if (readOnlyReason || selectedIds.length !== 1) return;
      const source = docRef.current.elements[selectedIds[0]!];
      if (!source) return;
      const snapshot = extractBoardElementStyle(source);
      if (!snapshot) {
        showQuickCopyNotice(t('notices.unsupportedFormatPainter'));
        return;
      }
      setCopiedStyle(snapshot);
      setTool('select');
      setFormatPainter({ mode: continuous ? 'continuous' : 'once', style: snapshot });
    },
    [readOnlyReason, selectedIds, showQuickCopyNotice]
  );

  const handleStopFormatPainter = useCallback(() => {
    setFormatPainter(null);
  }, []);

  // 切换到非选择工具或进入只读模式时自动退出格式刷
  useEffect(() => {
    if (formatPainter && (tool !== 'select' || readOnlyReason)) {
      setFormatPainter(null);
    }
  }, [formatPainter, tool, readOnlyReason]);

  const updateImageExportPrefs = useCallback((patch: Partial<BoardImageExportPrefs>) => {
    setImageExportPrefs((prev) => {
      const next = { ...prev, ...patch };
      try {
        localStorage.setItem(BOARD_IMAGE_EXPORT_PREFS_KEY, JSON.stringify(next));
      } catch {
        // ignore storage quota errors
      }
      return next;
    });
  }, []);

  const updatePdfExportPrefs = useCallback((patch: Partial<BoardPdfExportPrefs>) => {
    setPdfExportPrefs((prev) => {
      const next = { ...prev, ...patch };
      try {
        localStorage.setItem(BOARD_PDF_EXPORT_PREFS_KEY, JSON.stringify(next));
      } catch {
        // ignore storage quota errors
      }
      return next;
    });
  }, []);

  /**
   * 纯净无杂物的画布栅格化导出（不截取 InteractionLayer 选中框/锚点，支持超视口全内容渲染）。
   */
  const renderExportCompositeCanvas = useCallback(
    (opts: {
      scope: BoardExportScope;
      background: BoardExportBackground;
      includeGrid: boolean;
      scale: number;
      padding: number;
      maxDim?: number;
    }): { canvas: HTMLCanvasElement; widthPx: number; heightPx: number; oversized: boolean } | null => {
      const layer = sceneLayerRef.current;
      if (!layer) return null;
      const currentDoc = docRef.current;
      const bounds = computeBoardExportBounds(
        currentDoc,
        opts.scope,
        selectedIds,
        opts.padding,
        stageSize
      );
      const rawW = bounds.width * opts.scale;
      const rawH = bounds.height * opts.scale;
      const oversized = rawW > 8192 || rawH > 8192;
      const maxAllowed = opts.maxDim ?? 8192;
      const clampFactor = Math.min(1, maxAllowed / Math.max(1, rawW, rawH));
      const effectiveScale = opts.scale * clampFactor;
      const widthPx = Math.max(1, Math.round(bounds.width * effectiveScale));
      const heightPx = Math.max(1, Math.round(bounds.height * effectiveScale));

      const exportIsDark =
        opts.background === 'dark' ? true : opts.background === 'white' ? false : isDark;

      // 临时重置 SceneLayer 变换，并按导出背景明暗临时适配语义默认前景色
      const savedX = layer.x();
      const savedY = layer.y();
      const savedScaleX = layer.scaleX();
      const savedScaleY = layer.scaleY();
      const restoredNodes: Array<() => void> = [];
      let sceneCanvas: HTMLCanvasElement;
      try {
        if (exportIsDark !== isDark) {
          const targetColor = exportIsDark ? '#F1F5F9' : '#1E293B';
          for (const node of layer.find('.sedge-adaptive-stroke')) {
            const shape = node as Konva.Shape;
            const prevStroke = shape.stroke();
            shape.stroke(targetColor);
            restoredNodes.push(() => shape.stroke(prevStroke));
          }
          for (const node of layer.find('.sedge-adaptive-text')) {
            const shape = node as Konva.Shape;
            const prevFill = shape.fill();
            shape.fill(targetColor);
            restoredNodes.push(() => shape.fill(prevFill));
          }
        }
        // 将目标包围盒左上角对齐到 (0, 0) 并以 x/y = 0 导出，避免 Konva bufferCanvas 对负坐标阴影图元的硬裁剪
        layer.x(-bounds.minX);
        layer.y(-bounds.minY);
        layer.scaleX(1);
        layer.scaleY(1);
        sceneCanvas = layer.toCanvas({
          x: 0,
          y: 0,
          width: bounds.width,
          height: bounds.height,
          pixelRatio: effectiveScale,
        });
      } finally {
        for (const restore of restoredNodes) restore();
        layer.x(savedX);
        layer.y(savedY);
        layer.scaleX(savedScaleX);
        layer.scaleY(savedScaleY);
      }

      const out = document.createElement('canvas');
      out.width = widthPx;
      out.height = heightPx;
      const ctx = out.getContext('2d');
      if (!ctx) return { canvas: sceneCanvas, widthPx, heightPx, oversized };

      if (opts.background !== 'transparent') {
        const bgColor = opts.background === 'dark' ? '#0F172A' : '#FFFFFF';
        ctx.fillStyle = bgColor;
        ctx.fillRect(0, 0, widthPx, heightPx);

        if (opts.includeGrid && currentDoc.viewport.gridMode !== 'none') {
          const gridSpacingWorld = 28;
          const stepPx = gridSpacingWorld * effectiveScale;
          if (stepPx >= 6) {
            const startWorldX = Math.floor(bounds.minX / gridSpacingWorld) * gridSpacingWorld;
            const startWorldY = Math.floor(bounds.minY / gridSpacingWorld) * gridSpacingWorld;
            const useDarkGrid = opts.background === 'dark';
            if (currentDoc.viewport.gridMode === 'dots') {
              ctx.fillStyle = useDarkGrid
                ? 'rgba(148, 163, 184, 0.22)'
                : 'rgba(100, 116, 139, 0.24)';
              const r = Math.max(0.8, Math.min(2.2, effectiveScale));
              for (let wx = startWorldX; wx <= bounds.minX + bounds.width; wx += gridSpacingWorld) {
                const px = (wx - bounds.minX) * effectiveScale;
                for (let wy = startWorldY; wy <= bounds.minY + bounds.height; wy += gridSpacingWorld) {
                  const py = (wy - bounds.minY) * effectiveScale;
                  ctx.beginPath();
                  ctx.arc(px, py, r, 0, Math.PI * 2);
                  ctx.fill();
                }
              }
            } else {
              ctx.strokeStyle = useDarkGrid
                ? 'rgba(148, 163, 184, 0.08)'
                : 'rgba(100, 116, 139, 0.09)';
              ctx.lineWidth = Math.max(1, effectiveScale * 0.75);
              ctx.beginPath();
              for (let wx = startWorldX; wx <= bounds.minX + bounds.width; wx += gridSpacingWorld) {
                const px = (wx - bounds.minX) * effectiveScale;
                ctx.moveTo(px, 0);
                ctx.lineTo(px, heightPx);
              }
              for (let wy = startWorldY; wy <= bounds.minY + bounds.height; wy += gridSpacingWorld) {
                const py = (wy - bounds.minY) * effectiveScale;
                ctx.moveTo(0, py);
                ctx.lineTo(widthPx, py);
              }
              ctx.stroke();
            }
          }
        }
      }

      ctx.drawImage(sceneCanvas, 0, 0, widthPx, heightPx);
      return { canvas: out, widthPx, heightPx, oversized };
    },
    [isDark, selectedIds, stageSize]
  );

  // 打开导出弹窗时自动同步默认范围（有选中默认选中区域，否则全部内容）
  const openExportModal = useCallback(
    (kind: BoardExportModalKind) => {
      if (kind === 'pdf') {
        if (Object.keys(docRef.current.elements).length === 0) {
          showQuickCopyNotice(t('notices.nothingToPrint'));
          return;
        }
        const hasSelection = selectedIds.length > 0;
        const initialScope: BoardExportScope = hasSelection ? 'selection' : 'all';
        const renderBoardPreviewImage = (opts: {
          scope: BoardExportScope;
          background: 'white' | 'dark';
          includeGrid: boolean;
        }) => {
          const out = renderExportCompositeCanvas({
            scope: opts.scope,
            background: opts.background,
            includeGrid: opts.includeGrid,
            scale: 2,
            padding: 32,
            maxDim: 4096,
          });
          return out ? out.canvas.toDataURL('image/png') : null;
        };
        const initialDataUrl = renderBoardPreviewImage({
          scope: initialScope,
          background: 'white',
          includeGrid: false,
        });
        if (initialDataUrl) {
          const printTitle = docRef.current.title?.trim() || t('common.board');
          const previewEvent = new CustomEvent('sedge:open-print-preview', {
            cancelable: true,
            detail: {
              kind: 'image',
              dataUrl: initialDataUrl,
              title: printTitle,
              boardOptions: {
                hasSelection,
                initialScope,
                initialBackground: 'white' as const,
                initialIncludeGrid: false,
                renderImage: renderBoardPreviewImage,
              },
            },
          });
          if (!window.dispatchEvent(previewEvent)) {
            return;
          }
        }
        setPdfExportPrefs((prev) => ({
          ...prev,
          scope: prev.scope === 'selection' && selectedIds.length === 0 ? 'all' : initialScope,
        }));
        setExportCopied(false);
        setExportModalKind('pdf');
        return;
      }

      const defaultScope: BoardExportScope = selectedIds.length > 0 ? 'selection' : 'all';
      setImageExportPrefs((prev) => ({
        ...prev,
        scope: prev.scope === 'selection' && selectedIds.length === 0 ? 'all' : defaultScope,
      }));
      setExportCopied(false);
      setExportModalKind(kind);
    },
    [renderExportCompositeCanvas, selectedIds.length, showQuickCopyNotice]
  );

  const collectSvgImageDataUrls = useCallback(
    async (elements: Record<string, BoardElement>): Promise<Record<string, string>> => {
      const out: Record<string, string> = {};
      if (!resolveAssetUrl) return out;
      const assetPaths = new Set<string>();
      for (const el of Object.values(elements)) {
        if (el.type === 'image' && el.assetPath) {
          assetPaths.add(el.assetPath);
        }
      }
      if (assetPaths.size === 0) return out;

      await Promise.all(
        Array.from(assetPaths).map(async (assetPath) => {
          try {
            const resolved = await resolveAssetUrl(assetPath);
            if (!resolved) return;
            if (resolved.startsWith('data:')) {
              out[assetPath] = resolved;
              return;
            }
            const resp = await fetch(resolved);
            if (!resp.ok) {
              out[assetPath] = resolved;
              return;
            }
            const blob = await resp.blob();
            const dataUrl = await new Promise<string>((resolve, reject) => {
              const reader = new FileReader();
              reader.onloadend = () =>
                typeof reader.result === 'string'
                  ? resolve(reader.result)
                  : reject(new Error('read failed'));
              reader.onerror = () => reject(new Error('read failed'));
              reader.readAsDataURL(blob);
            });
            out[assetPath] = dataUrl;
          } catch {
            // 单张图片解析失败时降级为占位框，不阻断整体 SVG 导出
          }
        })
      );
      return out;
    },
    [resolveAssetUrl]
  );

  // 弹窗打开或参数变更时实时生成缩略预览与输出尺寸提示
  useEffect(() => {
    if (!exportModalKind) return;
    let cancelled = false;
    setExportPreviewLoading(true);
    const timer = window.setTimeout(() => {
      void (async () => {
        if (cancelled) return;
        try {
          const currentDoc = docRef.current;
          if (exportModalKind === 'image' && imageExportPrefs.format === 'svg') {
            const exportIsDark = resolveExportEffectiveIsDark(imageExportPrefs.background, isDark);
            const [, imageDataUrls] = await Promise.all([
              prewarmMermaidElements(currentDoc.elements, exportIsDark),
              collectSvgImageDataUrls(currentDoc.elements),
            ]);
            if (cancelled) return;
            const svg = exportBoardToSvg(currentDoc, {
              scope: imageExportPrefs.scope,
              selectedIds,
              background: imageExportPrefs.background,
              padding: imageExportPrefs.padding,
              isDark: exportIsDark,
              viewportSize: stageSize,
              imageDataUrls,
            });
          const bounds = computeBoardExportBounds(
            currentDoc,
            imageExportPrefs.scope,
            selectedIds,
            imageExportPrefs.padding,
            stageSize
          );
          const url = `data:image/svg+xml;charset=utf-8,${encodeURIComponent(svg)}`;
          if (!cancelled) {
            setExportPreviewUrl(url);
            setExportPreviewMeta(
            t('exportDialog.svgVectorMeta', { width: bounds.width, height: bounds.height })
          );
            setExportOversized(false);
          }
        } else {
          const isPdf = exportModalKind === 'pdf';
          const scope = isPdf ? pdfExportPrefs.scope : imageExportPrefs.scope;
          const background = isPdf ? pdfExportPrefs.background : imageExportPrefs.background;
          const includeGrid = isPdf ? pdfExportPrefs.includeGrid : imageExportPrefs.includeGrid;
          const scale = isPdf ? pdfExportPrefs.scale : imageExportPrefs.scale;
          const padding = isPdf ? pdfExportPrefs.padding : imageExportPrefs.padding;

          const bounds = computeBoardExportBounds(currentDoc, scope, selectedIds, padding, stageSize);
          const targetW = Math.round(bounds.width * scale);
          const targetH = Math.round(bounds.height * scale);
          const oversized = targetW > 8192 || targetH > 8192;

          const rendered = renderExportCompositeCanvas({
            scope,
            background,
            includeGrid,
            scale: Math.min(scale, 640 / Math.max(1, bounds.width, bounds.height)),
            padding,
            maxDim: 640,
          });
          if (!cancelled) {
            setExportPreviewUrl(rendered ? rendered.canvas.toDataURL('image/png') : null);
            if (isPdf) {
              const pdfMeta =
                pdfExportPrefs.pageSize === 'a4-landscape'
                  ? t('exportDialog.a4LandscapeMeta')
                  : pdfExportPrefs.pageSize === 'a4-portrait'
                    ? t('exportDialog.a4PortraitMeta')
                    : t('exportDialog.fitSinglePageMeta', { width: targetW, height: targetH });
              setExportPreviewMeta(pdfMeta);
            } else {
              setExportPreviewMeta(`${targetW} × ${targetH} px`);
            }
            setExportOversized(oversized);
          }
        }
      } catch {
        if (!cancelled) {
          setExportPreviewUrl(null);
          setExportPreviewMeta(t('exportDialog.previewFailed'));
        }
        } finally {
          if (!cancelled) setExportPreviewLoading(false);
        }
      })();
    }, 60);
    return () => {
      cancelled = true;
      window.clearTimeout(timer);
    };
  }, [
    doc,
    exportModalKind,
    imageExportPrefs,
    isDark,
    pdfExportPrefs,
    renderExportCompositeCanvas,
    selectedIds,
    stageSize,
  ]);

  const copyBoardPngToClipboard = useCallback(
    async (scope: BoardExportScope, background: BoardExportBackground, includeGrid: boolean, scale: number, padding: number) => {
      const rendered = renderExportCompositeCanvas({
        scope,
        background,
        includeGrid,
        scale,
        padding,
      });
      if (!rendered) {
        showQuickCopyNotice(t('notices.cannotGenerateImage'));
        return false;
      }
      const dataUrl = rendered.canvas.toDataURL('image/png');
      const blob = base64ToBlob(dataUrlToBase64(dataUrl), 'image/png');
      if (typeof ClipboardItem !== 'undefined' && navigator.clipboard?.write) {
        await navigator.clipboard.write([new ClipboardItem({ 'image/png': blob })]);
        return true;
      }
      showQuickCopyNotice(t('notices.clipboardNotSupported'));
      return false;
    },
    [renderExportCompositeCanvas, showQuickCopyNotice]
  );

  const handleQuickCopyToClipboard = useCallback(async () => {
    try {
      const scope: BoardExportScope = selectedIds.length > 0 ? 'selection' : 'all';
      const ok = await copyBoardPngToClipboard(
        scope,
        imageExportPrefs.background,
        imageExportPrefs.includeGrid,
        imageExportPrefs.scale,
        imageExportPrefs.padding
      );
      if (ok) {
        showQuickCopyNotice(
        scope === 'selection' ? t('notices.copiedSelectionImage') : t('notices.copiedCanvasImage')
      );
      }
    } catch {
      showQuickCopyNotice(t('notices.copyFailed'));
    }
  }, [copyBoardPngToClipboard, imageExportPrefs, selectedIds.length, showQuickCopyNotice]);

  const handleDialogCopyToClipboard = useCallback(async () => {
    if (exportModalKind !== 'image') return;
    setExportBusy(true);
    try {
      if (imageExportPrefs.format === 'svg') {
        const currentDoc = docRef.current;
        const exportIsDark = resolveExportEffectiveIsDark(imageExportPrefs.background, isDark);
        const [, imageDataUrls] = await Promise.all([
          prewarmMermaidElements(currentDoc.elements, exportIsDark),
          collectSvgImageDataUrls(currentDoc.elements),
        ]);
        const svg = exportBoardToSvg(currentDoc, {
          scope: imageExportPrefs.scope,
          selectedIds,
          background: imageExportPrefs.background,
          padding: imageExportPrefs.padding,
          isDark: exportIsDark,
          viewportSize: stageSize,
          imageDataUrls,
          embedSceneJson: imageExportPrefs.embedSceneData
            ? serializeBoardDocument(currentDoc)
            : undefined,
        });
        await navigator.clipboard.writeText(svg);
        setExportCopied(true);
        showQuickCopyNotice(t('notices.copiedSvgCode'));
      } else {
        const ok = await copyBoardPngToClipboard(
          imageExportPrefs.scope,
          imageExportPrefs.background,
          imageExportPrefs.includeGrid,
          imageExportPrefs.scale,
          imageExportPrefs.padding
        );
        if (ok) {
          setExportCopied(true);
          showQuickCopyNotice(t('notices.copiedImage'));
        }
      }
      if (exportCopiedTimerRef.current) {
        window.clearTimeout(exportCopiedTimerRef.current);
      }
      exportCopiedTimerRef.current = window.setTimeout(() => {
        setExportCopied(false);
        exportCopiedTimerRef.current = null;
      }, 1800);
    } catch {
      showQuickCopyNotice(t('notices.copyFailed'));
    } finally {
      setExportBusy(false);
    }
  }, [
    copyBoardPngToClipboard,
    exportModalKind,
    imageExportPrefs,
    isDark,
    selectedIds,
    showQuickCopyNotice,
    stageSize,
  ]);

  const triggerBrowserDownload = useCallback((url: string, fileName: string, revoke = false) => {
    const a = document.createElement('a');
    a.href = url;
    a.download = fileName;
    document.body.appendChild(a);
    a.click();
    document.body.removeChild(a);
    if (revoke) URL.revokeObjectURL(url);
  }, []);

  const handleConfirmExport = useCallback(async () => {
    if (!exportModalKind) return;
    setExportBusy(true);
    try {
      const currentDoc = docRef.current;
      const baseName = currentDoc.title || 'board';
      const embeddedSceneJson =
        exportModalKind === 'image' && imageExportPrefs.embedSceneData
          ? serializeBoardDocument(currentDoc)
          : undefined;

      if (exportModalKind === 'image' && imageExportPrefs.format === 'svg') {
        const exportIsDark = resolveExportEffectiveIsDark(imageExportPrefs.background, isDark);
        const [, imageDataUrls] = await Promise.all([
          prewarmMermaidElements(currentDoc.elements, exportIsDark),
          collectSvgImageDataUrls(currentDoc.elements),
        ]);
        const svg = exportBoardToSvg(currentDoc, {
          scope: imageExportPrefs.scope,
          selectedIds,
          background: imageExportPrefs.background,
          padding: imageExportPrefs.padding,
          isDark: exportIsDark,
          viewportSize: stageSize,
          imageDataUrls,
          embedSceneJson: embeddedSceneJson,
        });
        const fileName = `${baseName}${imageExportPrefs.scope === 'selection' ? '-selection' : ''}.svg`;
        setExportModalKind(null);
        if (onSaveExport) {
          await onSaveExport({ fileName, ext: 'svg', content: svg });
        } else {
          const blob = new Blob([svg], { type: 'image/svg+xml;charset=utf-8' });
          triggerBrowserDownload(URL.createObjectURL(blob), fileName, true);
        }
        return;
      }

      if (exportModalKind === 'image') {
        const rendered = renderExportCompositeCanvas({
          scope: imageExportPrefs.scope,
          background: imageExportPrefs.background,
          includeGrid: imageExportPrefs.includeGrid,
          scale: imageExportPrefs.scale,
          padding: imageExportPrefs.padding,
        });
        if (!rendered) return;
        const dataUrl = rendered.canvas.toDataURL('image/png');
        const rawPngBase64 = dataUrlToBase64(dataUrl);
        const pngBase64 = embeddedSceneJson
          ? embedBoardDataInPngBase64(rawPngBase64, embeddedSceneJson)
          : rawPngBase64;
        const fileName = `${baseName}${imageExportPrefs.scope === 'selection' ? '-selection' : ''}.png`;
        setExportModalKind(null);
        if (onSaveExport) {
          await onSaveExport({ fileName, ext: 'png', content: pngBase64 });
        } else {
          const outUrl = embeddedSceneJson
            ? `data:image/png;base64,${pngBase64}`
            : dataUrl;
          triggerBrowserDownload(outUrl, fileName);
        }
        return;
      }

      // PDF 导出
      const rendered = renderExportCompositeCanvas({
        scope: pdfExportPrefs.scope,
        background: pdfExportPrefs.background,
        includeGrid: pdfExportPrefs.includeGrid,
        scale: pdfExportPrefs.scale,
        padding: pdfExportPrefs.padding,
      });
      if (!rendered) return;
      const bgHex = pdfExportPrefs.background === 'dark' ? '#0F172A' : '#FFFFFF';
      const jpegDataUrl = rendered.canvas.toDataURL('image/jpeg', 0.92);
      const pdfBase64 = encodeJpegToSinglePagePdfBase64(
        jpegDataUrl,
        rendered.widthPx,
        rendered.heightPx,
        pdfExportPrefs.pageSize,
        bgHex
      );
      const fileName = `${baseName}${pdfExportPrefs.scope === 'selection' ? '-selection' : ''}.pdf`;
      setExportModalKind(null);
      if (onSaveExport) {
        await onSaveExport({ fileName, ext: 'pdf', content: pdfBase64 });
      } else {
        const blob = base64ToBlob(pdfBase64, 'application/pdf');
        triggerBrowserDownload(URL.createObjectURL(blob), fileName, true);
      }
    } finally {
      setExportBusy(false);
    }
  }, [
    exportModalKind,
    imageExportPrefs,
    isDark,
    onSaveExport,
    pdfExportPrefs,
    renderExportCompositeCanvas,
    selectedIds,
    stageSize,
    triggerBrowserDownload,
  ]);

  const handlePrintBoard = useCallback(async () => {
    if (Object.keys(docRef.current.elements).length === 0) {
      showQuickCopyNotice(t('notices.nothingToPrint'));
      return;
    }
    const hasSelection = selectedIds.length > 0;
    const initialScope: BoardExportScope = hasSelection ? 'selection' : 'all';
    const renderBoardPreviewImage = (opts: {
      scope: BoardExportScope;
      background: 'white' | 'dark';
      includeGrid: boolean;
    }) => {
      const out = renderExportCompositeCanvas({
        scope: opts.scope,
        background: opts.background,
        includeGrid: opts.includeGrid,
        scale: 2,
        padding: 32,
        maxDim: 4096,
      });
      return out ? out.canvas.toDataURL('image/png') : null;
    };
    const rendered = renderExportCompositeCanvas({
      scope: initialScope,
      background: 'white',
      includeGrid: false,
      scale: 2,
      padding: 32,
      maxDim: 4096,
    });
    if (!rendered) {
      showQuickCopyNotice(t('notices.printPrepFailed'));
      return;
    }

    const dataUrl = rendered.canvas.toDataURL('image/png');
    const orientation = rendered.widthPx >= rendered.heightPx ? 'landscape' : 'portrait';
    const printTitle = docRef.current.title?.trim() || t('common.board');

    // 优先交由桌面端统一的 PrintPreviewDialog 打开真 PDF 预览与系统打印弹窗
    const previewEvent = new CustomEvent('sedge:open-print-preview', {
      cancelable: true,
      detail: {
        kind: 'image',
        dataUrl,
        title: printTitle,
        boardOptions: {
          hasSelection,
          initialScope,
          initialBackground: 'white' as const,
          initialIncludeGrid: false,
          renderImage: renderBoardPreviewImage,
        },
      },
    });
    if (!window.dispatchEvent(previewEvent)) {
      return;
    }

    // 独立浏览器兜底：采用主窗口 @media print 隔离层，避免 Windows WebView2 使用隐藏 iframe 打印后焦点锁死
    document.getElementById('sedge-board-print-root')?.remove();
    document.getElementById('sedge-board-print-style')?.remove();

    const styleEl = document.createElement('style');
    styleEl.id = 'sedge-board-print-style';
    styleEl.textContent = `
      #sedge-board-print-root { display: none; }
      @page { size: ${orientation}; margin: 10mm; }
      @media print {
        html[data-sedge-board-printing="true"] body > :not(#sedge-board-print-root) {
          display: none !important;
        }
        html[data-sedge-board-printing="true"],
        html[data-sedge-board-printing="true"] body {
          margin: 0 !important;
          padding: 0 !important;
          width: 100% !important;
          height: 100% !important;
          overflow: visible !important;
          background: #ffffff !important;
        }
        html[data-sedge-board-printing="true"] #sedge-board-print-root {
          display: flex !important;
          align-items: center;
          justify-content: center;
          width: 100%;
          height: 100%;
          background: #ffffff;
        }
        html[data-sedge-board-printing="true"] #sedge-board-print-root img {
          display: block;
          max-width: 100%;
          max-height: 100vh;
          width: auto;
          height: auto;
          object-fit: contain;
        }
      }
    `;

    const printRoot = document.createElement('div');
    printRoot.id = 'sedge-board-print-root';
    const img = document.createElement('img');
    img.src = dataUrl;
    img.alt = printTitle;
    printRoot.appendChild(img);

    document.head.appendChild(styleEl);
    document.body.appendChild(printRoot);
    document.documentElement.setAttribute('data-sedge-board-printing', 'true');

    const prevDocTitle = document.title;
    document.title = printTitle;

    let cleaned = false;
    const cleanup = () => {
      if (cleaned) return;
      cleaned = true;
      document.title = prevDocTitle;
      document.documentElement.removeAttribute('data-sedge-board-printing');
      printRoot.remove();
      styleEl.remove();
      window.focus();
    };

    try {
      if (!img.complete) {
        await new Promise<void>((resolve) => {
          img.onload = () => resolve();
          img.onerror = () => resolve();
        });
      }
      await new Promise<void>((resolve) => {
        const onAfterPrint = () => {
          cleanup();
          resolve();
        };
        window.addEventListener('afterprint', onAfterPrint, { once: true });
        window.print();
        window.setTimeout(() => {
          window.removeEventListener('afterprint', onAfterPrint);
          cleanup();
          resolve();
        }, 200);
      });
    } catch {
      cleanup();
    }
  }, [renderExportCompositeCanvas, showQuickCopyNotice]);

  const toggleQuickCreate = useCallback(() => {
    setQuickCreateOpen((prev) => {
      const next = !prev;
      try {
        localStorage.setItem(BOARD_QUICK_CREATE_STORAGE_KEY, next ? '1' : '0');
      } catch {
        // 忽略存储异常
      }
      showQuickCopyNotice(next ? t('tools.quickCreateShown') : t('tools.quickCreateHidden'));
      return next;
    });
  }, [showQuickCopyNotice]);

  // 向宿主顶部状态栏同步画板撤销/重做/选中/只读/小地图/快捷创建/背景网格状态
  useEffect(() => {
    onToolbarStateChange?.({
      canUndo: historyRef.current.canUndo,
      canRedo: historyRef.current.canRedo,
      hasSelection: selectedIds.length > 0,
      readOnly: Boolean(readOnlyReason),
      minimapOpen,
      quickCreateOpen,
      gridMode: doc.viewport.gridMode,
    });
  }, [
    doc.viewport.gridMode,
    historyTick,
    minimapOpen,
    onToolbarStateChange,
    quickCreateOpen,
    readOnlyReason,
    relativePath,
    selectedIds.length,
  ]);

  const triggerDrawioImport = useCallback(() => {
    if (readOnlyReason) {
      showQuickCopyNotice(t('readOnly.cannotImport'));
      return;
    }
    drawioInputRef.current?.click();
  }, [readOnlyReason, showQuickCopyNotice]);

  const handleDrawioFileChange = useCallback(
    async (e: React.ChangeEvent<HTMLInputElement>) => {
      const file = e.target.files?.[0];
      e.target.value = '';
      if (!file) return;
      if (readOnlyReason) {
        showQuickCopyNotice(t('readOnly.cannotImport'));
        return;
      }

      try {
        const rawText = await file.text();
        const result = await parseDrawioToBoardElements(rawText, {
          existingElements: docRef.current.elements,
          isDark: colorScheme === 'dark',
        });

        // 写入新元素与分组，支持一步 Ctrl+Z 撤销
        commitElementsChange(
          t('history.importDrawio'),
          (prev) => ({
            ...prev,
            elements: { ...prev.elements, ...result.elements },
            groups: { ...prev.groups, ...result.groups },
          }),
          result.elementIds
        );

        setSelectedIds(result.elementIds);
        setTool('select');

        // 将视图居中缩放到刚导入的内容范围
        let minX = Infinity;
        let minY = Infinity;
        let maxX = -Infinity;
        let maxY = -Infinity;
        for (const el of Object.values(result.elements)) {
          if (el.type === 'connector') continue;
          minX = Math.min(minX, el.x);
          minY = Math.min(minY, el.y);
          maxX = Math.max(maxX, el.x + el.width);
          maxY = Math.max(maxY, el.y + el.height);
        }
        if (Number.isFinite(minX) && stageSize.width > 0 && stageSize.height > 0) {
          const pad = 80;
          const contentW = Math.max(120, maxX - minX + pad * 2);
          const contentH = Math.max(120, maxY - minY + pad * 2);
          const zoom = Math.min(
            1.1,
            Math.max(0.25, Math.min(stageSize.width / contentW, stageSize.height / contentH))
          );
          const x = (stageSize.width - (maxX - minX) * zoom) / 2 - minX * zoom;
          const y = (stageSize.height - (maxY - minY) * zoom) / 2 - minY * zoom;
          setDoc((prev) => ({ ...prev, viewport: { ...prev.viewport, x, y, zoom } }));
        }

        const totalNodes = result.stats.shapes + result.stats.texts + result.stats.sections;
        const summary = t('notices.importDrawioSummary', {
          nodes: totalNodes,
          connectors:
            result.stats.connectors > 0
              ? t('notices.importDrawioConnectorsPart', { count: result.stats.connectors })
              : '',
          simplified:
            result.warnings.length > 0 ? t('notices.importDrawioSimplifiedPart') : '',
        });
        showQuickCopyNotice(summary);
      } catch (err) {
        const message = err instanceof Error ? err.message : t('notices.importDrawioFailed');
        showQuickCopyNotice(message);
      }
    },
    [
      colorScheme,
      commitElementsChange,
      readOnlyReason,
      showQuickCopyNotice,
      stageSize.height,
      stageSize.width,
    ]
  );

  // 响应宿主顶部状态栏发出的撤销/重做/导入/导出/小地图/背景网格动作
  const lastHandledActionTokenRef = useRef<number>(0);
  useEffect(() => {
    if (!toolbarActionRequest || toolbarActionRequest.token === lastHandledActionTokenRef.current) {
      return;
    }
    lastHandledActionTokenRef.current = toolbarActionRequest.token;
    if (toolbarActionRequest.type === 'undo') {
      handleUndo();
    } else if (toolbarActionRequest.type === 'redo') {
      handleRedo();
    } else if (toolbarActionRequest.type === 'import-drawio') {
      triggerDrawioImport();
    } else if (toolbarActionRequest.type === 'open-export-image') {
      openExportModal('image');
    } else if (toolbarActionRequest.type === 'open-export-pdf') {
      openExportModal('pdf');
    } else if (toolbarActionRequest.type === 'print-board') {
      void handlePrintBoard();
    } else if (toolbarActionRequest.type === 'copy-image-clipboard') {
      void handleQuickCopyToClipboard();
    } else if (toolbarActionRequest.type === 'export-png') {
      openExportModal('image');
    } else if (toolbarActionRequest.type === 'export-selection-png') {
      openExportModal('image');
    } else if (toolbarActionRequest.type === 'export-svg') {
      updateImageExportPrefs({ format: 'svg' });
      openExportModal('image');
    } else if (toolbarActionRequest.type === 'toggle-minimap') {
      setMinimapOpen((v) => !v);
    } else if (toolbarActionRequest.type === 'toggle-quick-create') {
      toggleQuickCreate();
    } else if (
      toolbarActionRequest.type === 'grid-dots' ||
      toolbarActionRequest.type === 'grid-lines' ||
      toolbarActionRequest.type === 'grid-none'
    ) {
      if (readOnlyReason) return;
      const nextGridMode: BoardGridMode =
        toolbarActionRequest.type === 'grid-dots'
          ? 'dots'
          : toolbarActionRequest.type === 'grid-lines'
            ? 'lines'
            : 'none';
      const prev = docRef.current;
      if (prev.viewport.gridMode !== nextGridMode) {
        const nextDoc: BoardDocumentV1 = {
          ...prev,
          viewport: { ...prev.viewport, gridMode: nextGridMode },
          updatedAt: new Date().toISOString(),
        };
        docRef.current = nextDoc;
        setDoc(nextDoc);
        emitDocChange(nextDoc);
      }
    }
  }, [
    emitDocChange,
    handlePrintBoard,
    handleQuickCopyToClipboard,
    handleRedo,
    handleUndo,
    openExportModal,
    toolbarActionRequest,
    toggleQuickCreate,
    triggerDrawioImport,
    updateImageExportPrefs,
  ]);

  const applyEraseAtPoint = useCallback((worldPt: BoardPoint) => {
    const snap = eraserSnapshotRef.current;
    if (!snap || readOnlyReason) return;
    const radius = 14 / Math.max(0.4, docRef.current.viewport.zoom);
    const currentElements = docRef.current.elements;
    let mutated = false;
    const nextElements: Record<string, BoardElement> = { ...currentElements };

    for (const el of Object.values(currentElements)) {
      if (el.type !== 'path' || el.locked) continue;
      const res = eraseStrokeWithCircle(el, worldPt.x, worldPt.y, radius, createBoardId);
      if (!res.changed) continue;
      mutated = true;
      snap.touchedIds.add(el.id);
      delete nextElements[el.id];
      for (const piece of res.replacements) {
        nextElements[piece.id] = piece;
        snap.touchedIds.add(piece.id);
      }
    }

    if (mutated) {
      const nextDoc: BoardDocumentV1 = { ...docRef.current, elements: nextElements };
      docRef.current = nextDoc;
      setDoc(nextDoc);
    }
  }, [readOnlyReason]);

  const flushEraserTransaction = useCallback(() => {
    const snap = eraserSnapshotRef.current;
    if (!snap) return;
    eraserSnapshotRef.current = null;
    if (snap.touchedIds.size === 0) return;
    const current = docRef.current;
    const patches = buildPatchesFromDiff(snap.elementsBefore, current.elements, snap.touchedIds);
    if (patches.length > 0) {
      historyRef.current.push({ label: t('history.partialErase'), patches });
      setHistoryTick((t) => t + 1);
      setSelectedIds((prev) => prev.filter((id) => Boolean(current.elements[id])));
      emitDocChange(current);
    }
  }, [emitDocChange]);

  // 键盘快捷键（空格临时平移、Undo/Redo、全选、复制/粘贴/创建副本、方向键微调、Delete、Escape）
  useEffect(() => {
    const onKeyDown = (e: KeyboardEvent) => {
      if (textEdit || mermaidModal || exportModalKind) return;
      const target = e.target as HTMLElement | null;
      if (
        target &&
        (target.tagName === 'INPUT' ||
          target.tagName === 'TEXTAREA' ||
          target.tagName === 'SELECT' ||
          target.isContentEditable)
      ) {
        return;
      }

      const mod = e.metaKey || e.ctrlKey;
      const key = e.key.toLowerCase();

      if (e.key === 'Shift') {
        setShiftPressed(true);
      }

      // 单选可编辑元素时：思维导图支持 Tab 子节点 / Enter 同级 / F2 编辑 / 方向键导航 / 直接打字；其余元素支持 Enter/F2/直接打字
      if (!readOnlyReason && selectedIds.length === 1 && !mod && !e.altKey) {
        const singleEl = docRef.current.elements[selectedIds[0]!];
        if (singleEl && !singleEl.locked) {
          if (singleEl.type === 'table') {
            const curRow =
              selectedTableCell?.elementId === singleEl.id ? selectedTableCell.startRow : 0;
            const curCol =
              selectedTableCell?.elementId === singleEl.id ? selectedTableCell.startCol : 0;
            const rowCount = singleEl.rowHeights.length;
            const colCount = singleEl.colWidths.length;
            if (e.key === 'Tab') {
              e.preventDefault();
              if (e.shiftKey) {
                let nr = curRow;
                let nc = curCol - 1;
                if (nc < 0) {
                  nr = Math.max(0, curRow - 1);
                  nc = curRow > 0 ? colCount - 1 : 0;
                }
                setSelectedTableCell({
                  elementId: singleEl.id,
                  startRow: nr,
                  startCol: nc,
                  endRow: nr,
                  endCol: nc,
                });
              } else {
                let nr = curRow;
                let nc = curCol + 1;
                if (nc >= colCount) {
                  nc = 0;
                  nr = curRow + 1;
                  if (nr >= rowCount) {
                    mutateTable(
                      singleEl.id,
                      t('history.appendTableRow'),
                      (cur) => insertTableRow(cur, cur.rowHeights.length),
                      { startRow: rowCount, startCol: 0, endRow: rowCount, endCol: 0 }
                    );
                    return;
                  }
                }
                setSelectedTableCell({
                  elementId: singleEl.id,
                  startRow: nr,
                  startCol: nc,
                  endRow: nr,
                  endCol: nc,
                });
              }
              return;
            }
            if (e.key === 'Enter' || e.key === 'F2') {
              e.preventDefault();
              openTableCellEditor(singleEl, curRow, curCol);
              return;
            }
            if (
              e.key === 'ArrowUp' ||
              e.key === 'ArrowDown' ||
              e.key === 'ArrowLeft' ||
              e.key === 'ArrowRight'
            ) {
              e.preventDefault();
              const nr =
                e.key === 'ArrowUp'
                  ? Math.max(0, curRow - 1)
                  : e.key === 'ArrowDown'
                    ? Math.min(rowCount - 1, curRow + 1)
                    : curRow;
              const nc =
                e.key === 'ArrowLeft'
                  ? Math.max(0, curCol - 1)
                  : e.key === 'ArrowRight'
                    ? Math.min(colCount - 1, curCol + 1)
                    : curCol;
              setSelectedTableCell({
                elementId: singleEl.id,
                startRow: nr,
                startCol: nc,
                endRow: nr,
                endCol: nc,
              });
              return;
            }
            if (e.key !== ' ' && (e.key.length === 1 || e.key === 'Process')) {
              if (e.key.length === 1) {
                e.preventDefault();
                openTableCellEditor(singleEl, curRow, curCol, e.key);
              } else {
                openTableCellEditor(singleEl, curRow, curCol);
              }
              return;
            }
          }
          if (singleEl.type === 'mindmap') {
            const activeNodeId =
              selectedMindmapNode?.elementId === singleEl.id
                ? selectedMindmapNode.nodeId
                : singleEl.root.id;
            if (e.key === 'Tab') {
              e.preventDefault();
              handleAddMindmapChild(singleEl.id, activeNodeId);
              return;
            }
            if (e.key === 'Enter') {
              e.preventDefault();
              handleAddMindmapSibling(singleEl.id, activeNodeId);
              return;
            }
            if (e.key === 'F2') {
              e.preventDefault();
              openMindmapNodeEditor(singleEl, activeNodeId);
              return;
            }
            if (e.key === 'Delete' || e.key === 'Backspace') {
              e.preventDefault();
              handleDeleteMindmapNode(singleEl.id, activeNodeId);
              return;
            }
            if (
              selectedMindmapNode?.elementId === singleEl.id &&
              (e.key === 'ArrowUp' ||
                e.key === 'ArrowDown' ||
                e.key === 'ArrowLeft' ||
                e.key === 'ArrowRight')
            ) {
              e.preventDefault();
              const curNode = findMindmapNode(singleEl.root, activeNodeId);
              const parentInfo = findMindmapParent(singleEl.root, activeNodeId);
              if (e.key === 'ArrowUp' && parentInfo && parentInfo.index > 0) {
                setSelectedMindmapNode({
                  elementId: singleEl.id,
                  nodeId: parentInfo.parent.children[parentInfo.index - 1]!.id,
                });
              } else if (
                e.key === 'ArrowDown' &&
                parentInfo &&
                parentInfo.index + 1 < parentInfo.parent.children.length
              ) {
                setSelectedMindmapNode({
                  elementId: singleEl.id,
                  nodeId: parentInfo.parent.children[parentInfo.index + 1]!.id,
                });
              } else if (e.key === 'ArrowLeft') {
                if (singleEl.layout === 'left' || singleEl.layout === 'tree-left') {
                  if (curNode && !curNode.collapsed && curNode.children.length > 0) {
                    setSelectedMindmapNode({ elementId: singleEl.id, nodeId: curNode.children[0]!.id });
                  }
                } else if (parentInfo) {
                  setSelectedMindmapNode({ elementId: singleEl.id, nodeId: parentInfo.parent.id });
                }
              } else if (e.key === 'ArrowRight') {
                if (singleEl.layout === 'left' || singleEl.layout === 'tree-left') {
                  if (parentInfo) {
                    setSelectedMindmapNode({ elementId: singleEl.id, nodeId: parentInfo.parent.id });
                  }
                } else if (curNode && !curNode.collapsed && curNode.children.length > 0) {
                  setSelectedMindmapNode({ elementId: singleEl.id, nodeId: curNode.children[0]!.id });
                }
              }
              return;
            }
            if (e.key !== ' ' && (e.key.length === 1 || e.key === 'Process')) {
              if (e.key.length === 1) {
                e.preventDefault();
                openMindmapNodeEditor(singleEl, activeNodeId, e.key);
              } else {
                openMindmapNodeEditor(singleEl, activeNodeId);
              }
              return;
            }
          } else if (e.key === 'Enter' || e.key === 'F2') {
            if (singleEl.type !== 'image' && singleEl.type !== 'path') {
              e.preventDefault();
              openTextEditorRef.current?.(singleEl);
              return;
            }
          } else if (
            (singleEl.type === 'sticky' || singleEl.type === 'text' || singleEl.type === 'shape') &&
            e.key !== ' ' &&
            (e.key.length === 1 || e.key === 'Process')
          ) {
            if (e.key.length === 1) {
              e.preventDefault();
              openTextEditorRef.current?.(singleEl, e.key);
            } else {
              openTextEditorRef.current?.(singleEl);
            }
            return;
          }
        }
      }

      if (mod && !e.altKey && key === 'k' && !readOnlyReason) {
        if (selectedIds.length === 1) {
          const singleEl = docRef.current.elements[selectedIds[0]!];
          if (singleEl && singleEl.type === 'text' && !singleEl.locked) {
            e.preventDefault();
            setOpenLinkToken((t) => t + 1);
            return;
          }
        }
      }

      if (e.code === 'Space' && !e.repeat) {
        setSpacePressed(true);
      } else if (!mod && !e.altKey && key === 'v') {
        setTool('select');
      } else if (!mod && !e.altKey && key === 'h') {
        setTool('pan');
      } else if (!mod && !e.altKey && !readOnlyReason && key === 't') {
        setTool('text');
      } else if (!mod && !e.altKey && !readOnlyReason && key === 's') {
        setTool('sticky');
      } else if (!mod && !e.altKey && e.shiftKey && key === 'q') {
        e.preventDefault();
        toggleQuickCreate();
      } else if (!mod && !e.altKey && !readOnlyReason && key === 'r') {
        setActiveShapeVariant('rounded-rect');
        setTool('shape-rect');
      } else if (!mod && !e.altKey && !readOnlyReason && key === 'o') {
        setActiveShapeVariant('ellipse');
        setTool('shape-ellipse');
      } else if (!mod && !e.altKey && !readOnlyReason && key === 'd') {
        setActiveShapeVariant('diamond');
        setTool('shape-diamond');
      } else if (!mod && !e.altKey && !readOnlyReason && key === 'l') {
        setTool('connector');
      } else if (!mod && !e.altKey && !readOnlyReason && key === 'f') {
        setTool('section');
      } else if (!mod && !e.altKey && !readOnlyReason && key === 'p') {
        setLastBrushTool('pen');
        setTool('pen');
      } else if (!mod && !e.altKey && !readOnlyReason && key === 'm') {
        setLastBrushTool('highlighter');
        setTool('highlighter');
      } else if (!mod && !e.altKey && !readOnlyReason && key === 'e') {
        setLastBrushTool('eraser');
        setTool('eraser');
      } else if (mod && key === 'z') {
        e.preventDefault();
        if (e.shiftKey) handleRedo();
        else handleUndo();
      } else if (mod && key === 'y') {
        e.preventDefault();
        handleRedo();
      } else if (mod && key === 'a') {
        e.preventDefault();
        const allIds = Object.values(docRef.current.elements)
          .filter((el) => !el.locked)
          .map((el) => el.id);
        setSelectedIds(allIds);
      } else if (mod && e.altKey && key === 'c') {
        e.preventDefault();
        handleCopyStyle();
      } else if (mod && e.altKey && key === 'v') {
        e.preventDefault();
        handlePasteStyle();
      } else if (mod && key === 'c') {
        if (e.shiftKey) {
          e.preventDefault();
          void handleQuickCopyToClipboard();
        } else if (selectedIds.length > 0) {
          clipboardRef.current = collectClipboardPayload(selectedIds, docRef.current.elements);
          preferInternalPasteRef.current = true;
        }
      } else if (mod && key === 'v') {
        const hasInternal =
          clipboardRef.current.nodes.length > 0 ||
          clipboardRef.current.connectors.length > 0;
        if (preferInternalPasteRef.current && hasInternal) {
          e.preventDefault();
          pasteClipboardPayload(clipboardRef.current);
        } else if (hasNativeClipboardAdapter()) {
          e.preventDefault();
          const vp = docRef.current.viewport;
          const centerWorld = {
            x: (stageSize.width / 2 - vp.x) / vp.zoom,
            y: (stageSize.height / 2 - vp.y) / vp.zoom,
          };
          void (async () => {
            const pastedExternal = await pasteExternalClipboardAt(centerWorld);
            if (!pastedExternal && hasInternal) {
              pasteClipboardPayload(clipboardRef.current);
            }
          })();
        } else if (hasInternal) {
          e.preventDefault();
          pasteClipboardPayload(clipboardRef.current);
        }
      } else if (mod && key === 'd') {
        if (selectedIds.length > 0) {
          e.preventDefault();
          const payload = collectClipboardPayload(selectedIds, docRef.current.elements);
          pasteClipboardPayload(payload);
        }
      } else if (
        (e.key === 'ArrowUp' ||
          e.key === 'ArrowDown' ||
          e.key === 'ArrowLeft' ||
          e.key === 'ArrowRight') &&
        selectedIds.length > 0 &&
        !readOnlyReason
      ) {
        e.preventDefault();
        const step = e.shiftKey ? 10 : 1;
        const dx = e.key === 'ArrowLeft' ? -step : e.key === 'ArrowRight' ? step : 0;
        const dy = e.key === 'ArrowUp' ? -step : e.key === 'ArrowDown' ? step : 0;
        const nextElements: Record<string, BoardElement> = { ...docRef.current.elements };
        let moved = false;
        for (const id of selectedIds) {
          const el = nextElements[id];
          if (!el || el.locked) continue;
          if (el.type === 'connector') {
            if (el.startBinding || el.endBinding) continue;
            const nextStart = { x: el.startPoint.x + dx, y: el.startPoint.y + dy };
            const nextEnd = { x: el.endPoint.x + dx, y: el.endPoint.y + dy };
            nextElements[id] = {
              ...el,
              x: Math.min(nextStart.x, nextEnd.x),
              y: Math.min(nextStart.y, nextEnd.y),
              width: Math.max(1, Math.abs(nextEnd.x - nextStart.x)),
              height: Math.max(1, Math.abs(nextEnd.y - nextStart.y)),
              startPoint: nextStart,
              endPoint: nextEnd,
            };
            moved = true;
            continue;
          }
          nextElements[id] = { ...el, x: el.x + dx, y: el.y + dy };
          moved = true;
        }
        if (moved) {
          commitElementsChange('nudge', (prev) => ({
            ...prev,
            elements: nextElements,
          }));
        }
      } else if (mod && e.key === '0') {
        e.preventDefault();
        setDoc((prev) => ({
          ...prev,
          viewport: { ...prev.viewport, zoom: 1 },
        }));
      } else if (!mod && !e.altKey && e.shiftKey && (e.code === 'Digit1' || e.key === '!')) {
        e.preventDefault();
        handleFitView();
      } else if (!mod && !e.altKey && e.shiftKey && (e.code === 'Digit2' || e.key === '@')) {
        e.preventDefault();
        handleFitSelection();
      } else if (e.key === 'Delete' || e.key === 'Backspace') {
        if (selectedIds.length > 0) {
          e.preventDefault();
          handleDeleteSelected();
        }
      } else if (e.key === 'Escape') {
        if (formatPainter) {
          setFormatPainter(null);
          return;
        }
        if (selectedTableCell && selectedIds.length === 1 && selectedIds[0] === selectedTableCell.elementId) {
          setSelectedTableCell(null);
          return;
        }
        setTool('select');
        setSelectedIds([]);
        setSelectedTableCell(null);
        setDraftConnector(null);
        setRebindConnector(null);
        setDragConnectorControl(null);
        setDraftCreate(null);
        setDraftStroke(null);
        updateEraserCursorVisual(null);
        setContextMenu(null);
        setDocRefMenuOpen(false);
        setExportMenuOpen(false);
        setZoomMenuOpen(false);
        setShapeMenuOpen(false);
        setConnectorMenuOpen(false);
        setTableMenuOpen(false);
        setBrushMenuOpen(false);
        setMindmapMenuOpen(false);
        setSelectedMindmapNode(null);
        setQuickConnectMenu(null);
      }
    };
    const onPaste = (e: ClipboardEvent) => {
      if (hasNativeClipboardAdapter()) return;
      if (textEdit || readOnlyReason) return;
      const target = e.target as HTMLElement | null;
      if (
        target &&
        (target.tagName === 'INPUT' ||
          target.tagName === 'TEXTAREA' ||
          target.tagName === 'SELECT' ||
          target.isContentEditable)
      ) {
        return;
      }
      const vp = docRef.current.viewport;
      const centerWorld = {
        x: (stageSize.width / 2 - vp.x) / vp.zoom,
        y: (stageSize.height / 2 - vp.y) / vp.zoom,
      };
      const items = Array.from(e.clipboardData?.items ?? []);
      const imageFiles = items
        .filter((item) => item.type.startsWith('image/'))
        .map((item) => item.getAsFile())
        .filter((f): f is File => Boolean(f));
      if (imageFiles.length > 0 && onUploadAsset) {
        e.preventDefault();
        void uploadAndInsertImages(imageFiles, centerWorld, { centerAtAnchor: true });
        return;
      }
      const plainText = e.clipboardData?.getData('text/plain') ?? '';
      if (plainText.trim()) {
        e.preventDefault();
        insertPastedTextElement(plainText, centerWorld);
      }
    };
    const onKeyUp = (e: KeyboardEvent) => {
      if (e.code === 'Space') setSpacePressed(false);
      if (e.key === 'Shift') setShiftPressed(false);
    };
    const onWindowFocus = () => {
      preferInternalPasteRef.current = false;
    };
    const onWindowBlurOrMouseUp = () => {
      setSpacePressed(false);
      setShiftPressed(false);
      isPanningRef.current = false;
      panLastPosRef.current = null;
      rightPanRef.current = null;
      setMarquee(null);
      setDraftCreate(null);
      setDraftStroke(null);
      updateEraserCursorVisual(null);
      setRebindConnector(null);
      setDragConnectorControl(null);
      flushEraserTransaction();
    };
    window.addEventListener('keydown', onKeyDown);
    window.addEventListener('keyup', onKeyUp);
    window.addEventListener('paste', onPaste);
    window.addEventListener('focus', onWindowFocus);
    window.addEventListener('blur', onWindowBlurOrMouseUp);
    window.addEventListener('mouseup', onWindowBlurOrMouseUp);
    return () => {
      window.removeEventListener('keydown', onKeyDown);
      window.removeEventListener('keyup', onKeyUp);
      window.removeEventListener('paste', onPaste);
      window.removeEventListener('focus', onWindowFocus);
      window.removeEventListener('blur', onWindowBlurOrMouseUp);
      window.removeEventListener('mouseup', onWindowBlurOrMouseUp);
    };
  }, [
    commitElementsChange,
    flushEraserTransaction,
    formatPainter,
    handleAddMindmapChild,
    handleAddMindmapSibling,
    handleCopyStyle,
    handleDeleteMindmapNode,
    handleDeleteSelected,
    handlePasteStyle,
    handleRedo,
    handleUndo,
    insertPastedTextElement,
    onUploadAsset,
    openMindmapNodeEditor,
    pasteClipboardPayload,
    pasteExternalClipboardAt,
    readOnlyReason,
    selectedIds,
    selectedMindmapNode,
    stageSize.height,
    stageSize.width,
    textEdit,
    mermaidModal,
    exportModalKind,
    uploadAndInsertImages,
  ]);

  // 屏幕坐标转世界坐标
  const screenToWorld = useCallback(
    (pt: BoardPoint): BoardPoint => ({
      x: (pt.x - doc.viewport.x) / doc.viewport.zoom,
      y: (pt.y - doc.viewport.y) / doc.viewport.zoom,
    }),
    [doc.viewport]
  );

  // 视口裁剪：计算当前屏幕可见的世界区域并查询 rbush
  const visibleElementIds = useMemo(() => {
    const { x, y, zoom } = doc.viewport;
    const minX = -x / zoom;
    const minY = -y / zoom;
    const maxX = (stageSize.width - x) / zoom;
    const maxY = (stageSize.height - y) / zoom;
    const ids = spatialIndex.queryViewport({ minX, minY, maxX, maxY }, 360);
    for (const sid of selectedIds) ids.add(sid);
    for (const did of draggingIds) ids.add(did);
    return ids;
  }, [doc.viewport, spatialIndex, stageSize, selectedIds, draggingIds]);

  // 统一承载视口裁剪后的可见图元：直接按 visibleElementIds 做 O(k) 索引替代全量 O(N) 扫描
  const visibleElements = useMemo(() => {
    const list: BoardElement[] = [];
    for (const id of visibleElementIds) {
      const el = doc.elements[id];
      if (el) list.push(el);
    }
    list.sort((a, b) => {
      // 分区始终位于底层，其余图元（含表格与连线/箭头）严格按 zIndex 排序
      const rank = (el: BoardElement) => (el.type === 'section' ? 0 : 1);
      const rDiff = rank(a) - rank(b);
      return rDiff !== 0 ? rDiff : a.zIndex - b.zIndex;
    });
    return list;
  }, [doc.elements, visibleElementIds]);

  // 仅当选中集合、锁定状态或节点显隐变化时重绑 Transformer（拖拽帧中绝不重复 tr.nodes）
  const selectedTransformKey = useMemo(
    () =>
      selectedIds
        .map((id) => {
          const el = doc.elements[id];
          if (!el || el.type === 'connector' || el.locked || !visibleElementIds.has(id)) return '';
          return `${id}:${el.width}x${el.height}:${el.rotation ?? 0}`;
        })
        .filter(Boolean)
        .join('|'),
    [selectedIds, doc.elements, visibleElementIds]
  );

  // 同步 Konva Transformer 绑定节点
  useEffect(() => {
    if (draggingIds.size > 0) return;
    const tr = transformerRef.current;
    const stage = stageRef.current;
    if (!tr || !stage) return;
    if (readOnlyReason || selectedIds.length === 0) {
      tr.nodes([]);
      tr.getLayer()?.batchDraw();
      return;
    }
    const nodes: Konva.Node[] = [];
    for (const id of selectedIds) {
      const el = docRef.current.elements[id];
      if (!el || el.type === 'connector' || el.type === 'mindmap' || el.locked) continue;
      if (el.type === 'table') {
        // 表格对象态时 Transformer 精准绑定到单元格主体边界 #table-body-xxx；单元格操作态由选区蓝框接管
        if (selectedTableCell?.elementId === id) continue;
        const bodyNode = stage.findOne(`#table-body-${id}`);
        if (bodyNode) nodes.push(bodyNode);
        continue;
      }
      const node = stage.findOne(`#node-${id}`);
      if (node) nodes.push(node);
    }
    tr.nodes(nodes);
    tr.forceUpdate();
    tr.getLayer()?.batchDraw();
    if (textEdit) {
      const raf = requestAnimationFrame(() => {
        tr.forceUpdate();
        tr.getLayer()?.batchDraw();
      });
      return () => cancelAnimationFrame(raf);
    }
  }, [
    selectedIds,
    selectedTableCell?.elementId,
    selectedTransformKey,
    readOnlyReason,
    draggingIds.size,
    textEdit?.elementId,
    textEdit?.width,
    textEdit?.height,
  ]);

  // 平移事件 rAF 合批缓冲：每帧最多触发一次 React setDoc，消除高刷鼠标/触控板掉帧
  const pendingPanDeltaRef = useRef<{ dx: number; dy: number }>({ dx: 0, dy: 0 });
  const panRafIdRef = useRef<number | null>(null);
  const dotPatternCacheRef = useRef<{
    key: string;
    canvas: HTMLCanvasElement;
  } | null>(null);

  const scheduleViewportPan = useCallback((dx: number, dy: number) => {
    pendingPanDeltaRef.current.dx += dx;
    pendingPanDeltaRef.current.dy += dy;
    if (panRafIdRef.current !== null) return;
    panRafIdRef.current = window.requestAnimationFrame(() => {
      panRafIdRef.current = null;
      const { dx: accX, dy: accY } = pendingPanDeltaRef.current;
      pendingPanDeltaRef.current.dx = 0;
      pendingPanDeltaRef.current.dy = 0;
      if (accX === 0 && accY === 0) return;
      setDoc((prev) => ({
        ...prev,
        viewport: {
          ...prev.viewport,
          x: prev.viewport.x + accX,
          y: prev.viewport.y + accY,
        },
      }));
    });
  }, []);

  useEffect(() => {
    return () => {
      if (panRafIdRef.current !== null) {
        window.cancelAnimationFrame(panRafIdRef.current);
        panRafIdRef.current = null;
      }
    };
  }, []);

  // Ctrl/Cmd+滚轮（含触控板双指捏合）缩放；普通滚轮/双指滑动平移画布
  const handleWheel = (e: Konva.KonvaEventObject<WheelEvent>) => {
    e.evt.preventDefault();
    if (textEdit) {
      commitTextEdit();
    }
    const stage = stageRef.current;
    if (!stage) return;

    if (e.evt.ctrlKey || e.evt.metaKey) {
      const pointer = stage.getPointerPosition();
      if (!pointer) return;
      const scaleBy = 1.07;
      const direction = e.evt.deltaY > 0 ? -1 : 1;
      // 使用函数式更新读取 prev.viewport，避免同帧连续 wheel 事件产生陈旧闭包跳动
      setDoc((prev) => {
        const oldZoom = prev.viewport.zoom;
        const nextZoom = Math.min(
          3.5,
          Math.max(0.2, direction > 0 ? oldZoom * scaleBy : oldZoom / scaleBy)
        );
        const mousePointTo = {
          x: (pointer.x - prev.viewport.x) / oldZoom,
          y: (pointer.y - prev.viewport.y) / oldZoom,
        };
        return {
          ...prev,
          viewport: {
            ...prev.viewport,
            zoom: nextZoom,
            x: pointer.x - mousePointTo.x * nextZoom,
            y: pointer.y - mousePointTo.y * nextZoom,
          },
        };
      });
    } else {
      scheduleViewportPan(-e.evt.deltaX, -e.evt.deltaY);
    }
  };

  const findElementAtPoint = (pt: BoardPoint): BoardElement | null => {
    // 先通过 RBush 空间索引裁剪候选集，避免拖拽连线时每帧遍历并排序全量图元
    const candidateIds = spatialIndex.queryViewport(
      { minX: pt.x - 4, minY: pt.y - 4, maxX: pt.x + 4, maxY: pt.y + 4 },
      24
    );
    const candidates: BoardElement[] = [];
    for (const id of candidateIds) {
      const el = doc.elements[id];
      if (el && el.type !== 'connector' && el.type !== 'section' && !el.locked) {
        candidates.push(el);
      }
    }
    candidates.sort((a, b) => b.zIndex - a.zIndex);
    for (const el of candidates) {
      const rad = -((el.rotation ?? 0) * Math.PI) / 180;
      const cos = Math.cos(rad);
      const sin = Math.sin(rad);
      const dx = pt.x - el.x;
      const dy = pt.y - el.y;
      const lx = dx * cos - dy * sin;
      const ly = dx * sin + dy * cos;

      if (el.type === 'shape' && el.shape === 'ellipse') {
        const rx = el.width / 2;
        const ry = el.height / 2;
        if (rx > 0 && ry > 0) {
          const nx = (lx - rx) / rx;
          const ny = (ly - ry) / ry;
          if (nx * nx + ny * ny <= 1) return el;
        }
        continue;
      }

      if (el.type === 'shape' && el.shape === 'diamond') {
        const rx = el.width / 2;
        const ry = el.height / 2;
        if (rx > 0 && ry > 0) {
          if (Math.abs(lx - rx) / rx + Math.abs(ly - ry) / ry <= 1) return el;
        }
        continue;
      }

      if (lx >= 0 && lx <= el.width && ly >= 0 && ly <= el.height) {
        return el;
      }
    }
    return null;
  };

  const handleStageMouseDown = (e: Konva.KonvaEventObject<MouseEvent>) => {
    setContextMenu(null);
    setTextContextMenu(null);
    setDocRefMenuOpen(false);
    setExportMenuOpen(false);
    setZoomMenuOpen(false);
    setShapeMenuOpen(false);
    setConnectorMenuOpen(false);
    setTableMenuOpen(false);
    setBrushMenuOpen(false);
    setMindmapMenuOpen(false);
    setQuickConnectMenu(null);
    const stage = stageRef.current;
    if (!stage) return;
    const pointer = stage.getPointerPosition();
    if (!pointer) return;

    // 右键按下：记录起点以支持右键拖拽平移（拖动超过阈值时抑制右键菜单，单击仍弹菜单）
    if (e.evt.button === 2) {
      rightPanRef.current = { start: pointer, moved: false };
      panLastPosRef.current = pointer;
      return;
    }

    // 空格或中键或抓手工具：进入平滑拖拽视口
    if (spacePressed || tool === 'pan' || e.evt.button === 1) {
      isPanningRef.current = true;
      panLastPosRef.current = pointer;
      return;
    }

    const worldPt = screenToWorld(pointer);
    const clickedEmpty = e.target === stage;

    if ((tool === 'pen' || tool === 'highlighter') && !readOnlyReason) {
      const isHi = tool === 'highlighter';
      setDraftStroke({
        mode: tool,
        points: [worldPt],
        stroke: isHi ? highlighterColor : penColor,
        strokeWidth: isHi ? Math.max(14, penWidth * 4) : penWidth,
        opacity: isHi ? 0.4 : 1,
      });
      return;
    }

    if (tool === 'eraser' && !readOnlyReason) {
      eraserSnapshotRef.current = {
        elementsBefore: docRef.current.elements,
        touchedIds: new Set(),
      };
      updateEraserCursorVisual(worldPt);
      applyEraseAtPoint(worldPt);
      return;
    }

    if (tool === 'connector' && !readOnlyReason) {
      if (activeConnectorPlainLine) {
        setDraftConnector({
          startPoint: worldPt,
          currentPoint: worldPt,
          isPlainLine: true,
        });
        return;
      }
      const hit = findElementAtPoint(worldPt);
      const startAnchor = hit ? pickBestAnchorSide(hit, worldPt) : undefined;
      setDraftConnector({
        startBinding: hit ? { elementId: hit.id, anchor: startAnchor ?? 'auto' } : undefined,
        startPoint: hit && startAnchor ? getElementAnchorPoint(hit, startAnchor) : worldPt,
        currentPoint: worldPt,
      });
      return;
    }

    if (
      clickedEmpty &&
      tool !== 'select' &&
      tool !== 'connector' &&
      tool !== 'pen' &&
      tool !== 'highlighter' &&
      tool !== 'eraser' &&
      !readOnlyReason
    ) {
      setDraftCreate({
        tool,
        startX: worldPt.x,
        startY: worldPt.y,
        currentX: worldPt.x,
        currentY: worldPt.y,
      });
      return;
    }

    if (clickedEmpty && tool === 'select') {
      if (formatPainter) {
        setFormatPainter(null);
        setSelectedIds([]);
        return;
      }
      setSelectedIds([]);
      setMarquee({
        startX: worldPt.x,
        startY: worldPt.y,
        currentX: worldPt.x,
        currentY: worldPt.y,
      });
    }
  };

  const handleStageMouseMove = (e: Konva.KonvaEventObject<MouseEvent>) => {
    const stage = stageRef.current;
    if (!stage) return;
    const pointer = stage.getPointerPosition();
    if (!pointer) return;

    if (rightPanRef.current && panLastPosRef.current) {
      const rp = rightPanRef.current;
      if (!rp.moved && Math.hypot(pointer.x - rp.start.x, pointer.y - rp.start.y) > 3) {
        rp.moved = true;
      }
      if (rp.moved) {
        const dx = pointer.x - panLastPosRef.current.x;
        const dy = pointer.y - panLastPosRef.current.y;
        panLastPosRef.current = pointer;
        scheduleViewportPan(dx, dy);
      }
      return;
    }

    if (isPanningRef.current && panLastPosRef.current) {
      const dx = pointer.x - panLastPosRef.current.x;
      const dy = pointer.y - panLastPosRef.current.y;
      panLastPosRef.current = pointer;
      scheduleViewportPan(dx, dy);
      return;
    }

    const worldPt = screenToWorld(pointer);
    if (dragConnectorControl) {
      if (dragConnectorControl.kind === 'elbow') {
        const delta =
          dragConnectorControl.axis === 'x'
            ? worldPt.x - dragConnectorControl.startWorld.x
            : worldPt.y - dragConnectorControl.startWorld.y;
        const nextOffset = Math.round(dragConnectorControl.baseOffset + delta);
        setDragConnectorControl((prev) =>
          prev && prev.kind === 'elbow' ? { ...prev, currentOffset: nextOffset } : prev
        );
      } else {
        const nextOffset = {
          x: Math.round(dragConnectorControl.baseOffset.x + (worldPt.x - dragConnectorControl.startWorld.x)),
          y: Math.round(dragConnectorControl.baseOffset.y + (worldPt.y - dragConnectorControl.startWorld.y)),
        };
        setDragConnectorControl((prev) =>
          prev && prev.kind === 'curve' ? { ...prev, currentOffset: nextOffset } : prev
        );
      }
      return;
    }

    if (draftStroke) {
      setDraftStroke((prev) => {
        if (!prev) return null;
        const last = prev.points[prev.points.length - 1];
        if (last && Math.hypot(worldPt.x - last.x, worldPt.y - last.y) < 2 / Math.max(0.4, doc.viewport.zoom)) {
          return prev;
        }
        return { ...prev, points: [...prev.points, worldPt] };
      });
      return;
    }

    if (tool === 'eraser' && !readOnlyReason) {
      updateEraserCursorVisual(worldPt);
      if (eraserSnapshotRef.current) {
        applyEraseAtPoint(worldPt);
      }
      return;
    }

    if (rebindConnector) {
      const connEl = doc.elements[rebindConnector.connectorId];
      const otherBoundId =
        connEl?.type === 'connector'
          ? rebindConnector.end === 'start'
            ? connEl.endBinding?.elementId
            : connEl.startBinding?.elementId
          : undefined;
      const hit = findElementAtPoint(worldPt);
      const validHit = hit && hit.id !== otherBoundId ? hit : null;
      const hoverTargetAnchor = validHit ? pickBestAnchorSide(validHit, worldPt) : undefined;
      const snappedPt =
        validHit && hoverTargetAnchor
          ? getElementAnchorPoint(validHit, hoverTargetAnchor)
          : worldPt;
      setRebindConnector((prev) =>
        prev
          ? {
              ...prev,
              currentPoint: snappedPt,
              hoverTargetId: validHit?.id,
              hoverTargetAnchor,
            }
          : null
      );
      return;
    }

    if (draftConnector) {
      let currentPoint = worldPt;
      if (e.evt.shiftKey) {
        const dx = worldPt.x - draftConnector.startPoint.x;
        const dy = worldPt.y - draftConnector.startPoint.y;
        const len = Math.hypot(dx, dy);
        if (len > 0) {
          const snappedAngle = Math.round(Math.atan2(dy, dx) / (Math.PI / 4)) * (Math.PI / 4);
          currentPoint = {
            x: draftConnector.startPoint.x + Math.cos(snappedAngle) * len,
            y: draftConnector.startPoint.y + Math.sin(snappedAngle) * len,
          };
        }
      }
      if (draftConnector.isPlainLine) {
        setDraftConnector((prev) =>
          prev
            ? {
                ...prev,
                currentPoint,
                hoverTargetId: undefined,
                hoverTargetAnchor: undefined,
              }
            : null
        );
        return;
      }
      const hit = findElementAtPoint(currentPoint);
      const validHit = hit && hit.id !== draftConnector.startBinding?.elementId ? hit : null;
      const hoverTargetAnchor = validHit ? pickBestAnchorSide(validHit, currentPoint) : undefined;
      const snappedEnd =
        validHit && hoverTargetAnchor
          ? getElementAnchorPoint(validHit, hoverTargetAnchor)
          : currentPoint;
      setDraftConnector((prev) =>
        prev
          ? {
              ...prev,
              currentPoint: snappedEnd,
              hoverTargetId: validHit?.id,
              hoverTargetAnchor,
            }
          : null
      );
      return;
    }

    if (draftCreate) {
      let cx = worldPt.x;
      let cy = worldPt.y;
      if (e.evt.shiftKey) {
        const dx = cx - draftCreate.startX;
        const dy = cy - draftCreate.startY;
        const side = Math.max(Math.abs(dx), Math.abs(dy));
        cx = draftCreate.startX + Math.sign(dx || 1) * side;
        cy = draftCreate.startY + Math.sign(dy || 1) * side;
      }
      setDraftCreate((prev) => (prev ? { ...prev, currentX: cx, currentY: cy } : null));
      return;
    }

    if (marquee) {
      setMarquee((prev) => (prev ? { ...prev, currentX: worldPt.x, currentY: worldPt.y } : null));
    }
  };

  const handleStageMouseUp = () => {
    if (rightPanRef.current) {
      if (rightPanRef.current.moved) {
        suppressNextContextMenuRef.current = true;
        window.setTimeout(() => {
          suppressNextContextMenuRef.current = false;
        }, 120);
      }
      rightPanRef.current = null;
      panLastPosRef.current = null;
      return;
    }

    if (isPanningRef.current) {
      isPanningRef.current = false;
      panLastPosRef.current = null;
      return;
    }

    if (draftStroke && !readOnlyReason) {
      const stroke = draftStroke;
      setDraftStroke(null);
      const pts = stroke.points.length === 1
        ? [stroke.points[0]!, { x: stroke.points[0]!.x + 1, y: stroke.points[0]!.y + 1 }]
        : simplifyPolyline(stroke.points, 1.4 / Math.max(0.5, doc.viewport.zoom));
      const norm = normalizeStrokePoints(pts, Math.max(4, Math.ceil(stroke.strokeWidth / 2)));
      if (norm) {
        const pathEl = createPathElement({
          x: norm.x,
          y: norm.y,
          width: norm.width,
          height: norm.height,
          points: norm.points,
          zIndex: getNextZIndex(docRef.current.elements),
          mode: stroke.mode,
          stroke: stroke.stroke,
          strokeWidth: stroke.strokeWidth,
          opacity: stroke.opacity,
        });
        commitElementsChange(
          stroke.mode === 'highlighter' ? t('history.highlighterStroke') : t('history.freeDraw'),
          (prev) => ({ ...prev, elements: { ...prev.elements, [pathEl.id]: pathEl } }),
          [pathEl.id]
        );
      }
      return;
    }

    if (eraserSnapshotRef.current) {
      flushEraserTransaction();
      return;
    }

    if (dragConnectorControl && !readOnlyReason) {
      const ctrl = dragConnectorControl;
      setDragConnectorControl(null);
      commitElementsChange(
        ctrl.kind === 'elbow' ? t('history.adjustElbow') : t('history.adjustCurve'),
        (prev) => {
          const cur = prev.elements[ctrl.connectorId];
          if (!cur || cur.type !== 'connector' || cur.locked) return prev;
          return {
            ...prev,
            elements: {
              ...prev.elements,
              [ctrl.connectorId]:
                ctrl.kind === 'elbow'
                  ? { ...cur, elbowOffset: ctrl.currentOffset }
                  : { ...cur, curveMidOffset: ctrl.currentOffset },
            },
          };
        },
        [ctrl.connectorId]
      );
      return;
    }

    if (rebindConnector && !readOnlyReason) {
      const { connectorId, end, currentPoint, hoverTargetId, hoverTargetAnchor } = rebindConnector;
      setRebindConnector(null);
      commitElementsChange(
        t('history.adjustConnectorEndpoint'),
        (prev) => {
          const cur = prev.elements[connectorId];
          if (!cur || cur.type !== 'connector' || cur.locked) return prev;
          const nextConn: BoardConnectorElement = { ...cur };
          if (end === 'start') {
            nextConn.startPoint = currentPoint;
            nextConn.startBinding = hoverTargetId
              ? { elementId: hoverTargetId, anchor: hoverTargetAnchor ?? 'auto' }
              : undefined;
          } else {
            nextConn.endPoint = currentPoint;
            nextConn.endBinding = hoverTargetId
              ? { elementId: hoverTargetId, anchor: hoverTargetAnchor ?? 'auto' }
              : undefined;
          }
          return { ...prev, elements: { ...prev.elements, [connectorId]: nextConn } };
        },
        [connectorId]
      );
      return;
    }

    if (draftConnector && !readOnlyReason) {
      const hitEnd = draftConnector.hoverTargetId
        ? doc.elements[draftConnector.hoverTargetId]
        : findElementAtPoint(draftConnector.currentPoint);
      const dist = Math.hypot(
        draftConnector.currentPoint.x - draftConnector.startPoint.x,
        draftConnector.currentPoint.y - draftConnector.startPoint.y
      );
      const wasFromNodeAnchor = Boolean(draftConnector.fromNodeAnchor);
      const hasValidTarget = Boolean(hitEnd && hitEnd.id !== draftConnector.startBinding?.elementId);

      if (wasFromNodeAnchor && draftConnector.startBinding && !hasValidTarget) {
        const binding = draftConnector.startBinding;
        const startPt = draftConnector.startPoint;
        const endPt = draftConnector.currentPoint;
        setDraftConnector(null);
        if (dist <= 14) {
          // 单击节点 4 向锚点：沿该方向自动生成同类型相邻节点并建立连线
          spawnConnectedNode(binding.elementId, binding.anchor, 'same');
        } else {
          // 从锚点拖至空白处释放：弹出“连接到新节点”快捷面板
          const { x: vx, y: vy, zoom } = docRef.current.viewport;
          setQuickConnectMenu({
            startBinding: binding,
            startPoint: startPt,
            worldPoint: endPt,
            screenX: endPt.x * zoom + vx,
            screenY: endPt.y * zoom + vy,
          });
        }
        return;
      }

      if (dist > 14 || hasValidTarget) {
        const isPlainLine = Boolean(draftConnector.isPlainLine);
        const newConn = createConnectorElement({
          zIndex: getNextZIndex(doc.elements),
          startPoint: draftConnector.startPoint,
          endPoint: draftConnector.currentPoint,
          startBinding: isPlainLine ? undefined : draftConnector.startBinding,
          endBinding:
            !isPlainLine && hasValidTarget && hitEnd
              ? { elementId: hitEnd.id, anchor: draftConnector.hoverTargetAnchor ?? 'auto' }
              : undefined,
          routing: isPlainLine ? 'straight' : activeConnectorRouting,
          startArrow: 'none',
          endArrow: isPlainLine ? 'none' : 'arrow',
        });
        commitElementsChange(
          isPlainLine ? t('history.addLine') : t('history.addConnector'),
          (prev) => ({ ...prev, elements: { ...prev.elements, [newConn.id]: newConn } }),
          [newConn.id]
        );
        setSelectedIds([newConn.id]);
      }
      setDraftConnector(null);
      if (!wasFromNodeAnchor) {
        setTool('select');
      }
      return;
    }

    if (draftCreate && !readOnlyReason) {
      const minX = Math.min(draftCreate.startX, draftCreate.currentX);
      const minY = Math.min(draftCreate.startY, draftCreate.currentY);
      const dragW = Math.abs(draftCreate.currentX - draftCreate.startX);
      const dragH = Math.abs(draftCreate.currentY - draftCreate.startY);
      const isDragSized = dragW >= 24 && dragH >= 24;
      const nextZ = getNextZIndex(doc.elements);
      let created: BoardElement | null = null;
      const cx = draftCreate.startX;
      const cy = draftCreate.startY;

      const defaultLabelForShape = (variant: BoardShapeVariant): string => {
        return getShapeDefinition(variant).defaultText;
      };

      if (draftCreate.tool === 'text') {
        const baseText = createTextElement(0, 0, nextZ);
        if (isDragSized) {
          const fixedW = Math.max(48, Math.round(dragW));
          const measured = measureTextBoxWorldSize(baseText.text, baseText.fontSize, baseText.fontWeight, fixedW);
          created = {
            ...baseText,
            x: Math.round(minX),
            y: Math.round(minY),
            width: measured.width,
            height: Math.max(measured.height, Math.round(dragH)),
            fixedWidth: true,
          };
        } else {
          const measured = measureTextBoxWorldSize(baseText.text, baseText.fontSize, baseText.fontWeight);
          created = {
            ...baseText,
            x: Math.round(cx - measured.width / 2),
            y: Math.round(cy - measured.height / 2),
            width: measured.width,
            height: measured.height,
          };
        }
      } else if (draftCreate.tool === 'sticky') {
        created = createStickyElement(
          Math.round(isDragSized ? minX : cx - 100),
          Math.round(isDragSized ? minY : cy - 75),
          nextZ,
          t('placeholders.stickyNote'),
          Object.keys(doc.elements).length
        );
        if (isDragSized) created = { ...created, width: Math.round(Math.max(120, dragW)), height: Math.round(Math.max(90, dragH)) };
      } else if (draftCreate.tool === 'shape-rect') {
        const variant = activeShapeVariant;
        const def = getShapeDefinition(variant);
        created = createShapeElement(
          Math.round(isDragSized ? minX : cx - def.defaultWidth / 2),
          Math.round(isDragSized ? minY : cy - def.defaultHeight / 2),
          nextZ,
          variant,
          defaultLabelForShape(variant)
        );
        if (isDragSized) created = { ...created, width: Math.round(Math.max(60, dragW)), height: Math.round(Math.max(40, dragH)) };
      } else if (draftCreate.tool === 'shape-ellipse') {
        const def = getShapeDefinition('ellipse');
        created = createShapeElement(
          Math.round(isDragSized ? minX : cx - def.defaultWidth / 2),
          Math.round(isDragSized ? minY : cy - def.defaultHeight / 2),
          nextZ,
          'ellipse',
          t('placeholders.state')
        );
        if (isDragSized) created = { ...created, width: Math.round(Math.max(60, dragW)), height: Math.round(Math.max(40, dragH)) };
      } else if (draftCreate.tool === 'shape-diamond') {
        const def = getShapeDefinition('diamond');
        created = createShapeElement(
          Math.round(isDragSized ? minX : cx - def.defaultWidth / 2),
          Math.round(isDragSized ? minY : cy - def.defaultHeight / 2),
          nextZ,
          'diamond',
          t('placeholders.condition')
        );
        if (isDragSized) created = { ...created, width: Math.round(Math.max(70, dragW)), height: Math.round(Math.max(50, dragH)) };
      } else if (draftCreate.tool === 'section') {
        created = createSectionElement(Math.round(isDragSized ? minX : cx - 220), Math.round(isDragSized ? minY : cy - 150), getMinZIndex(doc.elements));
        if (isDragSized) created = { ...created, width: Math.round(Math.max(180, dragW)), height: Math.round(Math.max(120, dragH)) };
      }

      setDraftCreate(null);
      if (created) {
        const elToAdd = created;
        commitElementsChange(
          t('history.addElement'),
          (prev) => ({ ...prev, elements: { ...prev.elements, [elToAdd.id]: elToAdd } }),
          [elToAdd.id]
        );
        setSelectedIds([elToAdd.id]);
        setTool('select');
        if (elToAdd.type === 'text' || elToAdd.type === 'sticky' || elToAdd.type === 'shape') {
          openTextEditor(elToAdd);
        }
      }
      return;
    }

    if (marquee) {
      const minX = Math.min(marquee.startX, marquee.currentX);
      const maxX = Math.max(marquee.startX, marquee.currentX);
      const minY = Math.min(marquee.startY, marquee.currentY);
      const maxY = Math.max(marquee.startY, marquee.currentY);
      if (maxX - minX > 4 || maxY - minY > 4) {
        const hitIds = spatialIndex.queryMarquee({ minX, minY, maxX, maxY });
        setSelectedIds(hitIds);
      }
      setMarquee(null);
    }
  };

  const handleSelectElement = (el: BoardElement, shiftKey: boolean) => {
    if (tool !== 'select') return;
    if (formatPainter && !readOnlyReason) {
      if (el.locked) {
        showQuickCopyNotice(t('notices.targetLocked'));
      } else {
        const applied = applyStyleToElementIds([el.id], formatPainter.style, t('history.formatPainter'));
        if (applied > 0) {
          setSelectedIds([el.id]);
        } else {
          showQuickCopyNotice(t('notices.targetNoCompatibleStyle'));
        }
      }
      if (formatPainter.mode === 'once') {
        setFormatPainter(null);
      }
      return;
    }
    // 若元素属于某个 Group，自动选中整组成员
    const groupMembers =
      el.groupId && doc.groups[el.groupId] ? doc.groups[el.groupId]!.memberIds : [el.id];

    if (shiftKey) {
      setSelectedIds((prev) => {
        const set = new Set(prev);
        const allPresent = groupMembers.every((id) => set.has(id));
        if (allPresent) {
          groupMembers.forEach((id) => set.delete(id));
        } else {
          groupMembers.forEach((id) => set.add(id));
        }
        return Array.from(set);
      });
    } else {
      setSelectedIds(groupMembers);
    }
  };

  const handleElementDragStart = (el: BoardElement) => {
    if (readOnlyReason || el.locked) return;
    const currentDoc = docRef.current;
    const baseSelection = selectedIds.includes(el.id)
      ? [...selectedIds]
      : el.groupId && currentDoc.groups[el.groupId]
        ? [...currentDoc.groups[el.groupId]!.memberIds]
        : [el.id];
    let movingIds = baseSelection;

    // 拖动分区（Section）时，自动携带分区内部包含的全部未锁定子元素同步平移
    if (el.type === 'section') {
      const contained = findElementsInsideSection(el, currentDoc.elements);
      movingIds = Array.from(new Set([...movingIds, ...contained]));
    }
    movingIds = movingIds.filter((id) => {
      const item = currentDoc.elements[id];
      return Boolean(item && !item.locked);
    });
    if (movingIds.length === 0) return;

    const initialPositions: Record<string, { x: number; y: number }> = {};
    for (const id of movingIds) {
      const item = currentDoc.elements[id];
      if (item) initialPositions[id] = { x: item.x, y: item.y };
    }

    dragSnapshotRef.current = {
      elementsBefore: currentDoc.elements,
      movingIds,
      initialPositions,
    };
    if (!selectedIds.includes(el.id)) {
      setSelectedIds(baseSelection);
    }
    const container = stageRef.current?.container();
    if (container) container.style.cursor = 'grabbing';
    setDraggingIds(new Set(movingIds));
  };

  const handleElementDragMove = (el: BoardElement, e: Konva.KonvaEventObject<DragEvent>) => {
    const snap = dragSnapshotRef.current;
    if (!snap) return;

    const rawX = e.target.x();
    const rawY = e.target.y();

    const exclude = new Set(snap.movingIds);
    const visibleCandidates: BoardElement[] = [];
    for (const id of visibleElementIds) {
      if (exclude.has(id)) continue;
      const cand = doc.elements[id];
      if (cand) visibleCandidates.push(cand);
    }
    const guideResult = computeSmartGuides(
      { x: rawX, y: rawY, width: el.width, height: el.height },
      exclude,
      visibleCandidates,
      6 / Math.max(doc.viewport.zoom, 0.2)
    );

    e.target.x(guideResult.x);
    e.target.y(guideResult.y);
    setGuides(guideResult.guides);

    const orig = snap.initialPositions[el.id] ?? { x: el.x, y: el.y };
    const dx = guideResult.x - orig.x;
    const dy = guideResult.y - orig.y;

    // 仅更新局部 React 瞬态坐标，不写入历史栈（待 pointerup 合并为单条原子补丁）
    setDoc((prev) => {
      const nextElements = { ...prev.elements };
      for (const mid of snap.movingIds) {
        const cur = nextElements[mid];
        const initPos = snap.initialPositions[mid];
        if (!cur || !initPos) continue;
        nextElements[mid] = {
          ...cur,
          x: initPos.x + dx,
          y: initPos.y + dy,
        };
      }
      return { ...prev, elements: nextElements };
    });
  };

  const handleElementDragEnd = () => {
    const snap = dragSnapshotRef.current;
    setGuides([]);
    setDraggingIds(new Set());
    const container = stageRef.current?.container();
    if (container) container.style.cursor = tool === 'select' ? 'move' : '';
    if (!snap) return;
    dragSnapshotRef.current = null;

    // 拖拽落位后对最终世界坐标取整，保持拖拽过程丝滑的同时让静止图形与文字对齐像素网格
    let current = docRef.current;
    let roundedChanged = false;
    const roundedElements = { ...current.elements };
    for (const id of snap.movingIds) {
      const cur = roundedElements[id];
      if (!cur || cur.type === 'connector') continue;
      const rx = Math.round(cur.x);
      const ry = Math.round(cur.y);
      if (rx !== cur.x || ry !== cur.y) {
        roundedElements[id] = { ...cur, x: rx, y: ry };
        roundedChanged = true;
      }
    }
    if (roundedChanged) {
      current = { ...current, elements: roundedElements };
      docRef.current = current;
      setDoc(current);
    }

    const patches = buildPatchesFromDiff(snap.elementsBefore, current.elements, snap.movingIds);
    if (patches.length > 0) {
      historyRef.current.push({ label: t('history.moveElements'), patches });
      setHistoryTick((t) => t + 1);
      emitDocChange(current);
    }
  };

  const handleRotateSelected90 = useCallback(() => {
    if (readOnlyReason || selectedIds.length === 0) return;
    const rotatable = selectedIds
      .map((id) => docRef.current.elements[id])
      .filter(
        (el): el is BoardElement =>
          el != null && !el.locked && el.type !== 'connector' && el.type !== 'section'
      );
    if (rotatable.length === 0) return;

    let groupCx = 0;
    let groupCy = 0;
    if (rotatable.length === 1) {
      const c = getElementVisualCenter(rotatable[0]!);
      groupCx = c.x;
      groupCy = c.y;
    } else {
      let minX = Number.POSITIVE_INFINITY;
      let minY = Number.POSITIVE_INFINITY;
      let maxX = Number.NEGATIVE_INFINITY;
      let maxY = Number.NEGATIVE_INFINITY;
      for (const el of rotatable) {
        for (const pt of getElementRotatedCorners(el)) {
          if (pt.x < minX) minX = pt.x;
          if (pt.x > maxX) maxX = pt.x;
          if (pt.y < minY) minY = pt.y;
          if (pt.y > maxY) maxY = pt.y;
        }
      }
      groupCx = (minX + maxX) / 2;
      groupCy = (minY + maxY) / 2;
    }

    const ids = rotatable.map((el) => el.id);
    commitElementsChange(
      t('history.rotate90'),
      (prev) => {
        const nextElements = { ...prev.elements };
        for (const id of ids) {
          const cur = nextElements[id];
          if (!cur || cur.locked || cur.type === 'connector' || cur.type === 'section') continue;
          const c = getElementVisualCenter(cur);
          const dx = c.x - groupCx;
          const dy = c.y - groupCy;
          // 顺时针旋转 90°: (dx, dy) -> (-dy, dx)
          const newCx = groupCx - dy;
          const newCy = groupCy + dx;
          const nextRotation = normalizeAngleDeg(Math.round((cur.rotation ?? 0) + 90));
          const nextPos = positionFromCenterAndRotation(newCx, newCy, cur.width, cur.height, nextRotation);
          nextElements[id] = {
            ...cur,
            x: Math.round(nextPos.x),
            y: Math.round(nextPos.y),
            rotation: nextRotation,
          };
        }
        return { ...prev, elements: nextElements };
      },
      ids
    );
  }, [commitElementsChange, readOnlyReason, selectedIds]);

  const startCornerRotate = useCallback(
    (cursorAngleDeg: number) => {
      if (readOnlyReason) return;
      const stage = stageRef.current;
      if (!stage) return;
      const pointer = stage.getPointerPosition();
      if (!pointer) return;

      const rotatable = selectedIds
        .map((id) => docRef.current.elements[id])
        .filter(
          (el): el is BoardElement =>
            el != null && !el.locked && el.type !== 'connector' && el.type !== 'section'
        );
      if (rotatable.length === 0) return;

      const items = rotatable.map((el) => {
        const c = getElementVisualCenter(el);
        return {
          id: el.id,
          width: el.width,
          height: el.height,
          cx: c.x,
          cy: c.y,
          rotation: el.rotation ?? 0,
        };
      });

      let center = { x: items[0]!.cx, y: items[0]!.cy };
      if (items.length > 1) {
        let minX = Number.POSITIVE_INFINITY;
        let minY = Number.POSITIVE_INFINITY;
        let maxX = Number.NEGATIVE_INFINITY;
        let maxY = Number.NEGATIVE_INFINITY;
        for (const el of rotatable) {
          for (const pt of getElementRotatedCorners(el)) {
            if (pt.x < minX) minX = pt.x;
            if (pt.x > maxX) maxX = pt.x;
            if (pt.y < minY) minY = pt.y;
            if (pt.y > maxY) maxY = pt.y;
          }
        }
        center = { x: (minX + maxX) / 2, y: (minY + maxY) / 2 };
      }

      const vp = docRef.current.viewport;
      const worldStart = {
        x: (pointer.x - vp.x) / Math.max(0.1, vp.zoom),
        y: (pointer.y - vp.y) / Math.max(0.1, vp.zoom),
      };
      const startPointerAngleDeg =
        (Math.atan2(worldStart.y - center.y, worldStart.x - center.x) * 180) / Math.PI;

      rotateDragRef.current = {
        center,
        startPointerAngleDeg,
        elementsBefore: docRef.current.elements,
        items,
      };

      const container = stage.container();
      container.style.cursor = getRotateCursorCss(cursorAngleDeg);
      setRotateIndicator({
        x: pointer.x + 14,
        y: pointer.y - 28,
        angle: Math.round(normalizeAngleDeg(items.length === 1 ? items[0]!.rotation : 0)),
      });

      const onWindowMouseMove = (ev: MouseEvent) => {
        const drag = rotateDragRef.current;
        const st = stageRef.current;
        if (!drag || !st) return;
        const rect = st.container().getBoundingClientRect();
        const sx = ev.clientX - rect.left;
        const sy = ev.clientY - rect.top;
        const curVp = docRef.current.viewport;
        const wx = (sx - curVp.x) / Math.max(0.1, curVp.zoom);
        const wy = (sy - curVp.y) / Math.max(0.1, curVp.zoom);
        const curPointerAngleDeg =
          (Math.atan2(wy - drag.center.y, wx - drag.center.x) * 180) / Math.PI;
        let deltaDeg = curPointerAngleDeg - drag.startPointerAngleDeg;

        if (drag.items.length === 1) {
          const baseRot = drag.items[0]!.rotation;
          let targetRot = baseRot + deltaDeg;
          if (ev.shiftKey) {
            targetRot = Math.round(targetRot / 15) * 15;
          } else {
            const nearestRight = Math.round(targetRot / 90) * 90;
            if (Math.abs(targetRot - nearestRight) <= 3) {
              targetRot = nearestRight;
            }
          }
          deltaDeg = targetRot - baseRot;
        } else {
          if (ev.shiftKey) {
            deltaDeg = Math.round(deltaDeg / 15) * 15;
          } else {
            const nearestRight = Math.round(deltaDeg / 90) * 90;
            if (Math.abs(deltaDeg - nearestRight) <= 3) {
              deltaDeg = nearestRight;
            }
          }
        }

        const deltaRad = (deltaDeg * Math.PI) / 180;
        const cosD = Math.cos(deltaRad);
        const sinD = Math.sin(deltaRad);
        const current = docRef.current;
        const nextElements = { ...current.elements };

        for (const item of drag.items) {
          const curEl = nextElements[item.id];
          if (!curEl || curEl.type === 'connector') continue;
          const dx = item.cx - drag.center.x;
          const dy = item.cy - drag.center.y;
          const newCx = drag.center.x + dx * cosD - dy * sinD;
          const newCy = drag.center.y + dx * sinD + dy * cosD;
          const nextRotation = normalizeAngleDeg(Math.round(item.rotation + deltaDeg));
          const nextPos = positionFromCenterAndRotation(
            newCx,
            newCy,
            item.width,
            item.height,
            nextRotation
          );
          nextElements[item.id] = {
            ...curEl,
            x: nextPos.x,
            y: nextPos.y,
            rotation: nextRotation,
          };
        }

        const nextDoc: BoardDocumentV1 = { ...current, elements: nextElements };
        docRef.current = nextDoc;
        setDoc(nextDoc);
        st.container().style.cursor = getRotateCursorCss(cursorAngleDeg + deltaDeg);
        const displayAngle =
          drag.items.length === 1
            ? Math.round(normalizeAngleDeg(drag.items[0]!.rotation + deltaDeg))
            : Math.round(normalizeAngleDeg(deltaDeg));
        setRotateIndicator({ x: sx + 14, y: sy - 28, angle: displayAngle });
      };

      const detachRotateListeners = () => {
        window.removeEventListener('mousemove', onWindowMouseMove);
        window.removeEventListener('mouseup', onWindowMouseUp);
        if (rotateCleanupRef.current === detachRotateListeners) {
          rotateCleanupRef.current = null;
        }
      };

      const onWindowMouseUp = () => {
        detachRotateListeners();
        const drag = rotateDragRef.current;
        rotateDragRef.current = null;
        setRotateIndicator(null);
        const st = stageRef.current;
        if (st) st.container().style.cursor = '';
        if (!drag) return;

        let current = docRef.current;
        let roundedChanged = false;
        const roundedElements = { ...current.elements };
        const touchedIds = drag.items.map((it) => it.id);
        for (const id of touchedIds) {
          const cur = roundedElements[id];
          if (!cur || cur.type === 'connector') continue;
          const rx = Math.round(cur.x);
          const ry = Math.round(cur.y);
          const rr = normalizeAngleDeg(Math.round(cur.rotation ?? 0));
          if (rx !== cur.x || ry !== cur.y || rr !== (cur.rotation ?? 0)) {
            roundedElements[id] = { ...cur, x: rx, y: ry, rotation: rr };
            roundedChanged = true;
          }
        }
        if (roundedChanged) {
          current = { ...current, elements: roundedElements };
          docRef.current = current;
          setDoc(current);
        }

        const patches = buildPatchesFromDiff(drag.elementsBefore, current.elements, touchedIds);
        if (patches.length > 0) {
          historyRef.current.push({ label: t('history.rotateElements'), patches });
          setHistoryTick((t) => t + 1);
          emitDocChange(current);
        }
      };

      rotateCleanupRef.current?.();
      rotateCleanupRef.current = detachRotateListeners;
      window.addEventListener('mousemove', onWindowMouseMove);
      window.addEventListener('mouseup', onWindowMouseUp);
    },
    [emitDocChange, readOnlyReason, selectedIds]
  );

  const handleTransformEnd = (el: BoardElement, e: Konva.KonvaEventObject<Event>) => {
    if (readOnlyReason) return;
    setLiveTransformBox(null);
    const node = e.target;
    const scaleX = node.scaleX();
    const scaleY = node.scaleY();
    node.scaleX(1);
    node.scaleY(1);

    const anchor = textTransformAnchorRef.current;
    const snap = transformSnapshotRef.current;
    const isSideAnchor =
      anchor === 'middle-left' ||
      anchor === 'middle-right' ||
      anchor === 'top-center' ||
      anchor === 'bottom-center';
    const isCornerAnchor =
      anchor === 'top-left' ||
      anchor === 'top-right' ||
      anchor === 'bottom-left' ||
      anchor === 'bottom-right';

    const curNow = docRef.current.elements[el.id] ?? el;
    const baseW =
      (curNow.type === 'text' || curNow.type === 'sticky' || curNow.type === 'shape') &&
      node.width() > 0
        ? node.width()
        : curNow.width;
    const baseH =
      (curNow.type === 'sticky' || curNow.type === 'shape') && node.height() > 0
        ? node.height()
        : curNow.height;
    const nextWidth = Math.max(40, Math.round(baseW * scaleX));
    const nextHeight = Math.max(28, Math.round(baseH * scaleY));
    const nextX = Math.round(node.x());
    const nextY = Math.round(node.y());
    const nextRotation = Math.round(node.rotation());

    const applyFinalTransform = (prev: BoardDocumentV1): BoardDocumentV1 => {
      const cur = prev.elements[el.id];
      if (!cur) return prev;
      if (cur.type === 'path') {
        const sx = cur.width > 0 ? nextWidth / cur.width : scaleX;
        const sy = cur.height > 0 ? nextHeight / cur.height : scaleY;
        const scaledPoints = cur.points.map((v, idx) =>
          Math.round(v * (idx % 2 === 0 ? sx : sy) * 10) / 10
        );
        const nextPath: BoardPathElement = {
          ...cur,
          x: nextX,
          y: nextY,
          width: nextWidth,
          height: nextHeight,
          rotation: nextRotation,
          points: scaledPoints,
        };
        return {
          ...prev,
          elements: { ...prev.elements, [el.id]: nextPath },
        };
      }
      if (cur.type === 'text') {
        const isWidthOnly =
          anchor === 'middle-left' ||
          anchor === 'middle-right' ||
          (Math.abs(scaleY - 1) < 0.01 && Math.abs(scaleX - 1) >= 0.01);

        if (isWidthOnly) {
          const quoteIndent = cur.blockType === 'quote' ? 12 : 0;
          const fixedW = Math.max(36, nextWidth);
          const measured = measureTextBoxWorldSize(
            cur.text,
            cur.fontSize,
            cur.fontWeight,
            Math.max(24, fixedW - quoteIndent)
          );
          return {
            ...prev,
            elements: {
              ...prev.elements,
              [el.id]: {
                ...cur,
                x: nextX,
                y: nextY,
                width: measured.width + quoteIndent,
                height: measured.height,
                rotation: nextRotation,
                fixedWidth: true,
              },
            },
          };
        }

        const scale = Math.max(0.05, (Math.abs(scaleX) + Math.abs(scaleY)) / 2);
        const nextFontSize = Math.max(8, Math.min(200, Math.round(cur.fontSize * scale)));
        const quoteIndent = cur.blockType === 'quote' ? 12 : 0;
        const nextFixedWidth = cur.fixedWidth
          ? Math.max(36, Math.round((cur.width - quoteIndent) * scale))
          : undefined;
        const measured = measureTextBoxWorldSize(
          cur.text,
          nextFontSize,
          cur.fontWeight,
          nextFixedWidth
        );
        return {
          ...prev,
          elements: {
            ...prev.elements,
            [el.id]: {
              ...cur,
              x: nextX,
              y: nextY,
              width: measured.width + quoteIndent,
              height: measured.height,
              fontSize: nextFontSize,
              rotation: nextRotation,
              fixedWidth: cur.fixedWidth,
            },
          },
        };
      }
      if (cur.type === 'sticky' || cur.type === 'shape') {
        const scale = Math.max(0.05, (Math.abs(scaleX) + Math.abs(scaleY)) / 2);
        const shouldScaleFont =
          isCornerAnchor || (!isSideAnchor && Math.abs(scale - 1) >= 0.01);
        const nextFontSize = shouldScaleFont
          ? Math.max(8, Math.min(200, Math.round(cur.fontSize * scale)))
          : cur.fontSize;
        const finalHeight =
          cur.type === 'sticky'
            ? Math.max(
                nextHeight,
                estimateMultilineWorldHeight(cur.text, nextWidth, nextFontSize, 'sticky')
              )
            : nextHeight;
        return {
          ...prev,
          elements: {
            ...prev.elements,
            [el.id]: {
              ...cur,
              x: nextX,
              y: nextY,
              width: nextWidth,
              height: finalHeight,
              fontSize: nextFontSize,
              rotation: nextRotation,
            },
          },
        };
      }
      if (cur.type === 'table') {
        // table-body 为表格 Group 内局部节点，坐标偏移需叠加回表格世界坐标并归零局部偏移
        const localDx = Math.round(node.x());
        const localDy = Math.round(node.y());
        node.x(0);
        node.y(0);
        const scale = Math.max(0.05, (Math.abs(scaleX) + Math.abs(scaleY)) / 2);
        const shouldScaleFont =
          isCornerAnchor || (!isSideAnchor && Math.abs(scale - 1) >= 0.01);
        const scaled = scaleTableElement(cur, Math.abs(scaleX), Math.abs(scaleY), shouldScaleFont);
        return {
          ...prev,
          elements: {
            ...prev.elements,
            [el.id]: {
              ...scaled,
              x: cur.x + localDx,
              y: cur.y + localDy,
            },
          },
        };
      }
      if (cur.type === 'mindmap') {
        const scale = Math.max(0.05, (Math.abs(scaleX) + Math.abs(scaleY)) / 2);
        if (Math.abs(scale - 1) >= 0.01) {
          const nextRoot = scaleMindmapFontSizes(cur.root, scale);
          const computed = computeMindmapLayout(nextRoot, cur.layout, boardFontFamily, isDark);
          return {
            ...prev,
            elements: {
              ...prev.elements,
              [el.id]: {
                ...cur,
                x: nextX,
                y: nextY,
                width: computed.width,
                height: computed.height,
                root: nextRoot,
              },
            },
          };
        }
        return {
          ...prev,
          elements: {
            ...prev.elements,
            [el.id]: {
              ...cur,
              x: nextX,
              y: nextY,
            },
          },
        };
      }
      return {
        ...prev,
        elements: {
          ...prev.elements,
          [el.id]: {
            ...cur,
            x: nextX,
            y: nextY,
            width: nextWidth,
            height: nextHeight,
            rotation: nextRotation,
          },
        },
      };
    };

    if (snap && snap.touchedIds.has(el.id)) {
      const nextDoc = applyFinalTransform(docRef.current);
      docRef.current = nextDoc;
      setDoc(nextDoc);
      const patches = buildPatchesFromDiff(snap.elementsBefore, nextDoc.elements, [el.id]);
      if (patches.length > 0) {
        historyRef.current.push({ label: t('history.transformElements'), patches });
        setHistoryTick((t) => t + 1);
        emitDocChange(nextDoc);
      }
      snap.touchedIds.delete(el.id);
      if (snap.touchedIds.size === 0) {
        transformSnapshotRef.current = null;
      }
      return;
    }

    commitElementsChange(t('history.transformElements'), applyFinalTransform, [el.id]);
  };

  // 精确测量文本框（Auto-Width 或固定宽度折行）的紧贴世界坐标宽高
  const measureTextBoxWorldSize = (
    value: string,
    fontSize: number,
    fontWeight: 'normal' | 'medium' | 'semibold' | 'bold' = 'normal',
    fixedWorldWidth?: number
  ): { width: number; height: number } => {
    const size = fontSize || 15;
    const padX = 4;
    const padY = 3;
    const lineHeightPx = size * 1.4;
    const rawLines = (value || ' ').split('\n');
    const cssWeight = fontWeight === 'bold' ? '700' : fontWeight === 'semibold' ? '600' : fontWeight === 'medium' ? '500' : '400';

    let ctx: CanvasRenderingContext2D | null = null;
    if (typeof document !== 'undefined') {
      const c = document.createElement('canvas');
      ctx = c.getContext('2d');
      if (ctx) { ctx.font = `${cssWeight} ${size}px ${boardFontFamily}`; }
    }
    const measureLine = (str: string): number => {
      if (!str) return 0;
      if (ctx) return ctx.measureText(str).width;
      let w = 0;
      for (const ch of str) w += ch.charCodeAt(0) > 255 ? size : size * 0.56;
      return w;
    };

    if (fixedWorldWidth !== undefined) {
      const targetW = Math.max(36, Math.round(fixedWorldWidth));
      const innerW = Math.max(20, targetW - padX * 2);
      let visualLines = 0;
      for (const rawLine of rawLines) {
        if (!rawLine) {
          visualLines += 1;
          continue;
        }
        let currentW = 0;
        let lineCount = 1;
        for (const ch of rawLine) {
          const cw = measureLine(ch);
          if (currentW > 0 && currentW + cw > innerW) {
            lineCount += 1;
            currentW = cw;
          } else {
            currentW += cw;
          }
        }
        visualLines += lineCount;
      }
      return {
        width: targetW,
        height: Math.ceil(Math.max(1, visualLines) * lineHeightPx + padY * 2),
      };
    }

    let maxLineW = 0;
    for (const rawLine of rawLines) {
      const lw = measureLine(rawLine);
      if (lw > maxLineW) maxLineW = lw;
    }
    const minW = Math.ceil(size * 2) + padX * 2;
    const width = Math.max(minW, Math.ceil(maxLineW) + padX * 2 + 2);
    const height = Math.ceil(Math.max(1, rawLines.length) * lineHeightPx + padY * 2);
    return { width, height };
  };

  // 估算便签多行折行后的世界坐标高度（编辑态实时撑高与提交态保持完全一致）
  const estimateMultilineWorldHeight = (
    value: string,
    worldWidth: number,
    fontSize: number,
    elementType: 'sticky' | 'text'
  ): number => {
    const padX = elementType === 'sticky' ? 28 : 8;
    const padY = elementType === 'sticky' ? 28 : 6;
    const innerW = Math.max(40, worldWidth - padX);
    const lineHeightPx = (fontSize || 14) * 1.48;
    let visualLines = 0;
    for (const rawLine of value.split('\n')) {
      let linePx = 0;
      for (const ch of rawLine) {
        linePx += ch.charCodeAt(0) > 255 ? fontSize : fontSize * 0.56;
      }
      visualLines += Math.max(1, Math.ceil(linePx / innerW));
    }
    return Math.ceil(visualLines * lineHeightPx + padY);
  };

  // 双击 / Enter / 直接输入进入透明无缝就地编辑态（中文 IME 安全，视觉直接贴合元素本身）
  const openTextEditor = (el: BoardElement, initialChar?: string) => {
    if (readOnlyReason) return;
    if (el.type === 'doc-ref') {
      if (!initialChar && el.targetPath) onOpenLink?.(el.targetPath);
      return;
    }
    if (el.type === 'mermaid') {
      if (!initialChar) openEditMermaidModal(el);
      return;
    }
    if (el.type === 'table') {
      const targetRow =
        selectedTableCell?.elementId === el.id ? selectedTableCell.startRow : 0;
      const targetCol =
        selectedTableCell?.elementId === el.id ? selectedTableCell.startCol : 0;
      openTableCellEditor(el, targetRow, targetCol, initialChar);
      return;
    }
    if (el.type === 'mindmap') {
      const targetNodeId =
        selectedMindmapNode?.elementId === el.id ? selectedMindmapNode.nodeId : el.root.id;
      openMindmapNodeEditor(el, targetNodeId, initialChar);
      return;
    }
    if (el.type === 'image' || el.type === 'path') return;

    setTextContextMenu(null);
    setContextMenu(null);
    const { x: vx, y: vy, zoom } = docRef.current.viewport;
    if (el.type === 'connector') {
      const geom = resolveConnectorGeometry(el, docRef.current.elements);
      const baseLabel = el.label ?? '';
      const value = initialChar ? `${baseLabel}${initialChar}` : baseLabel;
      const labelW = Math.max(44, estimateBoardLabelWidth(value || t('placeholders.enterText'), 12) + 16);
      const centerX = geom.labelPosition.x * zoom + vx;
      const screenW = labelW * zoom;
      setTextEdit({
        elementId: el.id,
        elementType: 'connector',
        value,
        initialValue: baseLabel,
        x: centerX - screenW / 2,
        centerX,
        y: (geom.labelPosition.y - 12) * zoom + vy,
        width: screenW,
        height: 24 * zoom,
        fontSize: 12 * zoom,
        lineHeight: 1.2,
        paddingTop: 0,
        paddingRight: 8 * zoom,
        paddingBottom: 0,
        paddingLeft: 8 * zoom,
        color: isDark ? '#E2E8F0' : '#334155',
        align: 'center',
        singleLine: true,
        selectAllOnFocus: initialChar === undefined && baseLabel.length > 0,
        zoom,
      });
      return;
    }

    if (el.type === 'section') {
      const rawTitle = el.title || t('common.section');
      const value =
        initialChar !== undefined
          ? isDefaultPlaceholderText(rawTitle) ||
            rawTitle.trim() === zhCNResources.board.placeholders.newSection ||
            rawTitle.trim() === zhCNResources.board.common.section ||
            rawTitle.trim() === enUSResources.board.placeholders.newSection ||
            rawTitle.trim() === enUSResources.board.common.section ||
            rawTitle.trim() === t('placeholders.newSection') ||
            rawTitle.trim() === t('common.section')
            ? initialChar
            : `${rawTitle}${initialChar}`
          : rawTitle;
      const labelWidthWorld = Math.max(54, estimateBoardLabelWidth(value || t('common.section'), 13) + 14);
      setTextEdit({
        elementId: el.id,
        elementType: 'section',
        value,
        initialValue: el.title,
        x: el.x * zoom + vx,
        y: (el.y - 36) * zoom + vy,
        width: labelWidthWorld * zoom,
        height: 28 * zoom,
        fontSize: 13 * zoom,
        lineHeight: 1.2,
        paddingTop: 0,
        paddingRight: 10 * zoom,
        paddingBottom: 0,
        paddingLeft: 10 * zoom,
        color: isDark ? '#E2E8F0' : '#475569',
        align: 'left',
        fontWeight: 500,
        rotation: el.rotation ?? 0,
        singleLine: true,
        selectAllOnFocus: initialChar === undefined,
        zoom,
      });
      return;
    }

    const rawValue = el.text;
    const isPlaceholder = DEFAULT_PLACEHOLDER_TEXTS.has(rawValue.trim());
    const value =
      initialChar !== undefined
        ? isPlaceholder
          ? initialChar
          : `${rawValue}${initialChar}`
        : rawValue;
    const fontSize = el.fontSize;
    const color =
      el.type === 'text' && isDark && el.color === '#1E293B'
        ? '#F1F5F9'
        : el.color;
    const align =
      el.type === 'shape'
        ? (el.align ?? 'center')
        : el.type === 'text'
          ? el.align
          : (el.align ?? 'left');
    const rawWeight = el.fontWeight ?? 'normal';
    const fontWeight: TextEditOverlayState['fontWeight'] =
      rawWeight === 'medium' ? 500 : rawWeight === 'semibold' ? 600 : rawWeight;

    if (el.type === 'shape') {
      const def = getShapeDefinition(el.shape);
      if (def.disableText) return;
      const geom = def.buildGeometry(el.width, el.height, {
        tailTip: el.tailTip,
        ringInnerRatio: el.ringInnerRatio,
      });
      const quoteIndent = el.blockType === 'quote' ? 12 : 0;
      const shapeEditColor =
        el.linkUrl && isAdaptiveDefaultColor(el.color)
          ? isDark
            ? '#60A5FA'
            : '#3B63D1'
          : resolveAdaptiveBoardColor(el.color, isDark);
      if (geom.externalBottomLabel) {
        const labelW = Math.max(el.width, 120);
        const offsetX = (el.width - labelW) / 2;
        const offsetY = geom.externalLabelY ?? el.height + 6;
        const rad = ((el.rotation ?? 0) * Math.PI) / 180;
        const cos = Math.cos(rad);
        const sin = Math.sin(rad);
        const worldX = el.x + offsetX * cos - offsetY * sin;
        const worldY = el.y + offsetX * sin + offsetY * cos;
        setTextEdit({
          elementId: el.id,
          elementType: 'shape',
          value,
          initialValue: rawValue,
          x: worldX * zoom + vx,
          y: worldY * zoom + vy,
          width: labelW * zoom,
          height: Math.max(24, fontSize * 1.6) * zoom,
          fontSize: fontSize * zoom,
          lineHeight: 1.35,
          paddingTop: 0,
          paddingRight: 0,
          paddingBottom: 0,
          paddingLeft: quoteIndent * zoom,
          color: shapeEditColor,
          align,
          verticalCenter: false,
          fontWeight,
          italic: Boolean(el.italic),
          underline: Boolean(el.underline),
          strikethrough: Boolean(el.strikethrough),
          inlineStyles: el.inlineStyles,
          initialInlineStyles: el.inlineStyles,
          backgroundColor: el.backgroundColor,
          rotation: el.rotation ?? 0,
          selectAllOnFocus: initialChar === undefined && isPlaceholder,
          zoom,
        });
        return;
      }
      const pad =
        el.tailTip && isCalloutShape(el.shape)
          ? { top: 8, right: 12, bottom: 8, left: 12 }
          : def.getTextPadding(el.width, el.height);
      setTextEdit({
        elementId: el.id,
        elementType: 'shape',
        value,
        initialValue: rawValue,
        x: el.x * zoom + vx,
        y: el.y * zoom + vy,
        width: el.width * zoom,
        height: el.height * zoom,
        fontSize: fontSize * zoom,
        lineHeight: 1.35,
        paddingTop: pad.top * zoom,
        paddingRight: pad.right * zoom,
        paddingBottom: pad.bottom * zoom,
        paddingLeft: (pad.left + quoteIndent) * zoom,
        color: shapeEditColor,
        align,
        verticalCenter: true,
        fontWeight,
        italic: Boolean(el.italic),
        underline: Boolean(el.underline),
        strikethrough: Boolean(el.strikethrough),
        inlineStyles: el.inlineStyles,
        initialInlineStyles: el.inlineStyles,
        backgroundColor: el.backgroundColor,
        rotation: el.rotation ?? 0,
        selectAllOnFocus: initialChar === undefined && isPlaceholder,
        zoom,
      });
      return;
    }

    if (el.type === 'text') {
      const quoteIndent = el.blockType === 'quote' ? 12 : 0;
      const editColor =
        el.linkUrl && isAdaptiveDefaultColor(el.color)
          ? isDark
            ? '#60A5FA'
            : '#3B63D1'
          : el.blockType === 'quote' && isAdaptiveDefaultColor(el.color)
            ? isDark
              ? '#CBD5E1'
              : '#475569'
            : color;
      const measured = measureTextBoxWorldSize(
        value,
        fontSize,
        el.fontWeight,
        el.fixedWidth ? Math.max(24, el.width - quoteIndent) : undefined
      );
      setTextEdit({
        elementId: el.id,
        elementType: 'text',
        value,
        initialValue: rawValue,
        x: el.x * zoom + vx,
        y: el.y * zoom + vy,
        width: (el.fixedWidth ? el.width : measured.width + quoteIndent) * zoom,
        height: Math.max(el.height, measured.height) * zoom,
        fontSize: fontSize * zoom,
        lineHeight: 1.4,
        paddingTop: 3 * zoom,
        paddingRight: 4 * zoom,
        paddingBottom: 3 * zoom,
        paddingLeft: (4 + quoteIndent) * zoom,
        color: editColor,
        align,
        fontWeight,
        italic: Boolean(el.italic),
        underline: Boolean(el.underline),
        strikethrough: Boolean(el.strikethrough),
        inlineStyles: el.inlineStyles,
        initialInlineStyles: el.inlineStyles,
        backgroundColor: el.backgroundColor,
        rotation: el.rotation ?? 0,
        selectAllOnFocus: initialChar === undefined && isPlaceholder,
        zoom,
      });
      return;
    }

    const padWorld = 14;
    const stickyQuoteIndent = el.blockType === 'quote' ? 12 : 0;
    const stickyEditColor =
      el.linkUrl && isAdaptiveDefaultColor(el.color)
        ? isDark
          ? '#60A5FA'
          : '#3B63D1'
        : color;
    const screenH = el.height * zoom;
    setTextEdit({
      elementId: el.id,
      elementType: el.type,
      value,
      initialValue: rawValue,
      x: el.x * zoom + vx,
      y: el.y * zoom + vy,
      width: el.width * zoom,
      height: screenH,
      minHeight: screenH,
      fontSize: fontSize * zoom,
      lineHeight: 1.45,
      paddingTop: padWorld * zoom,
      paddingRight: padWorld * zoom,
      paddingBottom: padWorld * zoom,
      paddingLeft: (padWorld + stickyQuoteIndent) * zoom,
      color: stickyEditColor,
      align,
      fontWeight,
      italic: Boolean(el.italic),
      underline: Boolean(el.underline),
      strikethrough: Boolean(el.strikethrough),
      inlineStyles: el.inlineStyles,
      initialInlineStyles: el.inlineStyles,
      backgroundColor: el.backgroundColor,
      rotation: el.rotation ?? 0,
      selectAllOnFocus: initialChar === undefined && isPlaceholder,
      zoom,
    });
  };
  openTextEditorRef.current = openTextEditor;

  // 主工具坞 / 二级面板直接拖拽新建元素（飞书白板风格：Pointer Events + 5px 阈值 + 跟随缩放幽灵预览）
  useEffect(() => {
    if (!dockDrag) return;

    const isInsideRect = (x: number, y: number, r: DOMRect) =>
      x >= r.left && x <= r.right && y >= r.top && y <= r.bottom;

    const handlePointerMove = (e: PointerEvent) => {
      const cur = dockDragRef.current;
      if (!cur) return;
      const dist = Math.hypot(e.clientX - cur.startClientX, e.clientY - cur.startClientY);
      const nextActive = cur.active || dist >= 5;
      if (nextActive && !cur.active) {
        suppressNextDockClickRef.current = true;
        setShapeMenuOpen(false);
        setConnectorMenuOpen(false);
        setSectionMenuOpen(false);
        setTableMenuOpen(false);
        setBrushMenuOpen(false);
        setMindmapMenuOpen(false);
        setDocRefMenuOpen(false);
      }

      const containerRect = containerRef.current?.getBoundingClientRect();
      const dockRect = mainDockRef.current?.getBoundingClientRect();
      const inContainer = containerRect ? isInsideRect(e.clientX, e.clientY, containerRect) : false;
      const inDock = dockRect ? isInsideRect(e.clientX, e.clientY, dockRect) : false;
      const overCancelZone = !inContainer || inDock;

      setDockDrag({
        ...cur,
        clientX: e.clientX,
        clientY: e.clientY,
        active: nextActive,
        overCancelZone,
      });
    };

    const handlePointerUp = (e: PointerEvent) => {
      const cur = dockDragRef.current;
      setDockDrag(null);
      if (cur?.active) {
        window.setTimeout(() => {
          suppressNextDockClickRef.current = false;
        }, 0);
      } else {
        suppressNextDockClickRef.current = false;
        return;
      }

      const containerRect = containerRef.current?.getBoundingClientRect();
      const dockRect = mainDockRef.current?.getBoundingClientRect();
      if (!containerRect || !isInsideRect(e.clientX, e.clientY, containerRect)) return;
      if (dockRect && isInsideRect(e.clientX, e.clientY, dockRect)) return;

      const vp = docRef.current.viewport;
      const worldX = (e.clientX - containerRect.left - vp.x) / vp.zoom;
      const worldY = (e.clientY - containerRect.top - vp.y) / vp.zoom;
      const nextZ = getNextZIndex(docRef.current.elements);
      const payload = cur.payload;

      let created: BoardElement | null = null;
      let commitLabel = t('history.addElement');

      if (payload.kind === 'text') {
        const baseText = createTextElement(0, 0, nextZ);
        const measured = measureTextBoxWorldSize(baseText.text, baseText.fontSize, baseText.fontWeight);
        created = {
          ...baseText,
          x: Math.round(worldX - measured.width / 2),
          y: Math.round(worldY - measured.height / 2),
          width: measured.width,
          height: measured.height,
        };
        commitLabel = t('history.addText');
      } else if (payload.kind === 'sticky') {
        created = createStickyElement(
          Math.round(worldX - 100),
          Math.round(worldY - 75),
          nextZ,
          t('placeholders.stickyNote'),
          Object.keys(docRef.current.elements).length
        );
        commitLabel = t('history.addSticky');
      } else if (payload.kind === 'shape') {
        setActiveShapeVariant(payload.variant);
        const def = getShapeDefinition(payload.variant);
        created = createShapeElement(
          Math.round(worldX - def.defaultWidth / 2),
          Math.round(worldY - def.defaultHeight / 2),
          nextZ,
          payload.variant,
          def.defaultText
        );
        commitLabel = t('history.addShape');
      } else if (payload.kind === 'line') {
        setActiveConnectorPlainLine(payload.plainLine);
        setActiveConnectorRouting(payload.routing);
        const halfLen = 80;
        const dy = payload.routing === 'orthogonal' || payload.routing === 'curve' ? 32 : 0;
        created = createConnectorElement({
          zIndex: nextZ,
          startPoint: { x: Math.round(worldX - halfLen), y: Math.round(worldY - dy) },
          endPoint: { x: Math.round(worldX + halfLen), y: Math.round(worldY + dy) },
          routing: payload.plainLine ? 'straight' : payload.routing,
          startArrow: 'none',
          endArrow: payload.plainLine ? 'none' : 'arrow',
        });
        commitLabel = payload.plainLine ? t('history.addLine') : t('history.addConnector');
      } else if (payload.kind === 'section') {
        created = createSectionElement(
          Math.round(worldX - 220),
          Math.round(worldY - 150),
          getMinZIndex(docRef.current.elements)
        );
        commitLabel = t('history.addSection');
      } else if (payload.kind === 'table') {
        const draft = createTableElement(0, 0, nextZ, 3, 3);
        created = {
          ...draft,
          x: Math.round(worldX - draft.width / 2),
          y: Math.round(worldY - draft.height / 2),
        };
        commitLabel = t('history.addTable');
      } else if (payload.kind === 'mindmap') {
        setActiveMindmapLayout(payload.layout);
        const draft = createMindmapElement({
          x: 0,
          y: 0,
          zIndex: nextZ,
          layout: payload.layout,
          fontFamily: boardFontFamily,
          isDark,
        });
        created = {
          ...draft,
          x: Math.round(worldX - draft.width / 2),
          y: Math.round(worldY - draft.height / 2),
        };
        commitLabel = t('history.insertMindmap');
      }

      if (!created) return;
      const elToAdd = created;
      commitElementsChange(
        commitLabel,
        (prev) => ({ ...prev, elements: { ...prev.elements, [elToAdd.id]: elToAdd } }),
        [elToAdd.id]
      );
      setTool('select');
      setSelectedIds([elToAdd.id]);

      if (elToAdd.type === 'text' || elToAdd.type === 'sticky') {
        openTextEditorRef.current?.(elToAdd);
      } else if (elToAdd.type === 'mindmap') {
        setSelectedMindmapNode({ elementId: elToAdd.id, nodeId: elToAdd.root.id });
      } else if (elToAdd.type === 'table') {
        setSelectedTableCell(null);
      }
    };

    const handleCancel = () => {
      setDockDrag(null);
      window.setTimeout(() => {
        suppressNextDockClickRef.current = false;
      }, 0);
    };

    const handleKeyDown = (e: KeyboardEvent) => {
      if (e.key === 'Escape') {
        handleCancel();
      }
    };

    window.addEventListener('pointermove', handlePointerMove);
    window.addEventListener('pointerup', handlePointerUp);
    window.addEventListener('pointercancel', handleCancel);
    window.addEventListener('keydown', handleKeyDown);
    return () => {
      window.removeEventListener('pointermove', handlePointerMove);
      window.removeEventListener('pointerup', handlePointerUp);
      window.removeEventListener('pointercancel', handleCancel);
      window.removeEventListener('keydown', handleKeyDown);
    };
  }, [Boolean(dockDrag), boardFontFamily, commitElementsChange, isDark]);

  // 飞书画板式：从锚点单击或拖到空白处快速生成相连节点
  const spawnConnectedNode = (
    sourceId: string,
    side: AnchorSide,
    kind: 'same' | 'rounded-rect' | 'ellipse' | 'diamond' | 'sticky' | 'text' | 'free-line',
    targetWorldPoint?: BoardPoint
  ) => {
    if (readOnlyReason) return;
    const currentDoc = docRef.current;
    const sourceEl = currentDoc.elements[sourceId];
    if (!sourceEl) return;
    const resolvedSide: Exclude<AnchorSide, 'auto'> = side === 'auto' ? 'right' : side;
    const oppositeMap: Record<Exclude<AnchorSide, 'auto'>, Exclude<AnchorSide, 'auto'>> = {
      top: 'bottom',
      right: 'left',
      bottom: 'top',
      left: 'right',
    };
    const startPt = getElementAnchorPoint(sourceEl, resolvedSide);

    if (kind === 'free-line' && targetWorldPoint) {
      const newConn = createConnectorElement({
        zIndex: getNextZIndex(currentDoc.elements),
        startPoint: startPt,
        endPoint: targetWorldPoint,
        startBinding: { elementId: sourceId, anchor: resolvedSide },
        routing: activeConnectorRouting,
      });
      commitElementsChange(
        t('history.addConnector'),
        (prev) => ({ ...prev, elements: { ...prev.elements, [newConn.id]: newConn } }),
        [newConn.id]
      );
      setSelectedIds([newConn.id]);
      return;
    }

    const nextZ = getNextZIndex(currentDoc.elements);
    let newNode: BoardElement;
    if (kind === 'sticky' || (kind === 'same' && sourceEl.type === 'sticky')) {
      newNode = createStickyElement(
        0,
        0,
        nextZ,
        t('placeholders.stickyNote'),
        Object.keys(currentDoc.elements).length
      );
      if (sourceEl.type === 'sticky') {
        newNode = { ...newNode, width: sourceEl.width, height: sourceEl.height, fill: sourceEl.fill };
      }
    } else if (kind === 'text' || (kind === 'same' && sourceEl.type === 'text')) {
      newNode = createTextElement(0, 0, nextZ, t('placeholders.doubleClickText'));
    } else if (kind === 'ellipse') {
      newNode = createShapeElement(0, 0, nextZ, 'ellipse', t('placeholders.state'));
    } else if (kind === 'diamond') {
      newNode = createShapeElement(0, 0, nextZ, 'diamond', t('placeholders.condition'));
    } else if (kind === 'same' && sourceEl.type === 'shape') {
      newNode = createShapeElement(0, 0, nextZ, sourceEl.shape, t('placeholders.moduleNode'));
      newNode = {
        ...newNode,
        width: sourceEl.width,
        height: sourceEl.height,
        fill: sourceEl.fill,
        stroke: sourceEl.stroke,
        color: sourceEl.color,
      };
    } else {
      newNode = createShapeElement(0, 0, nextZ, 'rounded-rect', t('placeholders.moduleNode'));
    }

    const gap = 76;
    let nx = sourceEl.x;
    let ny = sourceEl.y;
    if (targetWorldPoint) {
      if (resolvedSide === 'right') {
        nx = targetWorldPoint.x;
        ny = targetWorldPoint.y - newNode.height / 2;
      } else if (resolvedSide === 'left') {
        nx = targetWorldPoint.x - newNode.width;
        ny = targetWorldPoint.y - newNode.height / 2;
      } else if (resolvedSide === 'bottom') {
        nx = targetWorldPoint.x - newNode.width / 2;
        ny = targetWorldPoint.y;
      } else {
        nx = targetWorldPoint.x - newNode.width / 2;
        ny = targetWorldPoint.y - newNode.height;
      }
    } else {
      if (resolvedSide === 'right') {
        nx = sourceEl.x + sourceEl.width + gap;
        ny = sourceEl.y + (sourceEl.height - newNode.height) / 2;
      } else if (resolvedSide === 'left') {
        nx = sourceEl.x - gap - newNode.width;
        ny = sourceEl.y + (sourceEl.height - newNode.height) / 2;
      } else if (resolvedSide === 'bottom') {
        nx = sourceEl.x + (sourceEl.width - newNode.width) / 2;
        ny = sourceEl.y + sourceEl.height + gap;
      } else {
        nx = sourceEl.x + (sourceEl.width - newNode.width) / 2;
        ny = sourceEl.y - gap - newNode.height;
      }
    }

    newNode = { ...newNode, x: Math.round(nx), y: Math.round(ny) };
    const targetAnchor = oppositeMap[resolvedSide];
    const endPt = getElementAnchorPoint(newNode, targetAnchor);
    const newConn = createConnectorElement({
      zIndex: nextZ + 1,
      startPoint: startPt,
      endPoint: endPt,
      startBinding: { elementId: sourceId, anchor: resolvedSide },
      endBinding: { elementId: newNode.id, anchor: targetAnchor },
      routing: activeConnectorRouting,
    });

    commitElementsChange(
      t('history.quickCreateNode'),
      (prev) => ({
        ...prev,
        elements: {
          ...prev.elements,
          [newNode.id]: newNode,
          [newConn.id]: newConn,
        },
      }),
      [newNode.id, newConn.id]
    );
    setSelectedIds([newNode.id]);
    openTextEditor(newNode);
  };

  const commitTextEdit = () => {
    if (!textEdit) return;
    const {
      elementId,
      mindmapNodeId,
      tableCell,
      tableTitle,
      value,
      initialValue,
      inlineStyles,
      initialInlineStyles,
    } = textEdit;
    setTextEdit(null);
    setTextContextMenu(null);
    setTextEditSelection(null);
    const stylesUnchanged =
      JSON.stringify(inlineStyles ?? null) === JSON.stringify(initialInlineStyles ?? null);
    if (value === initialValue && stylesUnchanged) return;
    commitElementsChange(
      t('history.editText'),
      (prev) => {
        const cur = prev.elements[elementId];
        if (!cur) return prev;
        let updated: BoardElement = cur;
        if (cur.type === 'section') {
          updated = { ...cur, title: value };
        } else if (cur.type === 'connector') {
          updated = { ...cur, label: value };
        } else if (cur.type === 'shape') {
          updated = { ...cur, text: value, inlineStyles };
        } else if (cur.type === 'table' && tableTitle) {
          updated = { ...cur, title: value };
        } else if (cur.type === 'table' && tableCell) {
          const nextTable = updateTableCell(cur, tableCell.row, tableCell.col, {
            text: value,
            inlineStyles,
          });
          // 若编辑后内容高度超过当前行/跨度高度，自动撑高对应行
          const cellData = nextTable.cells[tableCell.row]?.[tableCell.col];
          const spanRect = getTableCellSpanRect(nextTable, tableCell.row, tableCell.col);
          const quoteIndent = cellData?.blockType === 'quote' ? 10 : 0;
          const cellFontSize = cellData?.fontSize ?? nextTable.fontSize;
          const measuredTextH = measureWrappedRichTextHeight({
            text: value,
            width: Math.max(12, spanRect.width - 20 - quoteIndent),
            fontSize: cellFontSize,
            lineHeight: cellFontSize * 1.4,
            fontFamily: boardFontFamily,
            baseStyle: {
              bold: cellData?.fontWeight === 'bold',
              italic: Boolean(cellData?.italic),
              underline: Boolean(cellData?.underline),
              strikethrough: Boolean(cellData?.strikethrough),
            },
            inlineStyles,
          });
          const editWorldH = Math.ceil(textEdit.height / Math.max(0.1, textEdit.zoom));
          const neededH = Math.ceil(Math.max(measuredTextH + 16, editWorldH));
          if (neededH > spanRect.height) {
            const rSpan = Math.max(
              1,
              Math.min(nextTable.rowHeights.length - spanRect.row, cellData?.rowSpan ?? 1)
            );
            const targetRow = spanRect.row + rSpan - 1;
            const targetRowH = nextTable.rowHeights[targetRow] ?? 40;
            updated = resizeTableRow(
              nextTable,
              targetRow,
              targetRowH + (neededH - spanRect.height)
            );
          } else {
            updated = nextTable;
          }
        } else if (cur.type === 'mindmap' && mindmapNodeId) {
          const nextRoot = updateMindmapNodeProps(cur.root, mindmapNodeId, {
            text: value.trim() || t('placeholders.topic'),
            inlineStyles,
          });
          const oldComputed = computeMindmapLayout(cur.root, cur.layout, boardFontFamily, isDark);
          const newComputed = computeMindmapLayout(nextRoot, cur.layout, boardFontFamily, isDark);
          const oldRootPos = oldComputed.nodes.find((n) => n.id === cur.root.id);
          const newRootPos = newComputed.nodes.find((n) => n.id === nextRoot.id);
          updated = {
            ...cur,
            x: oldRootPos && newRootPos ? Math.round(cur.x + oldRootPos.x - newRootPos.x) : cur.x,
            y: oldRootPos && newRootPos ? Math.round(cur.y + oldRootPos.y - newRootPos.y) : cur.y,
            width: newComputed.width,
            height: newComputed.height,
            root: nextRoot,
          };
        } else if (cur.type === 'text') {
          const quoteIndent = cur.blockType === 'quote' ? 12 : 0;
          const measured = measureTextBoxWorldSize(
            value,
            cur.fontSize || 15,
            cur.fontWeight,
            cur.fixedWidth ? Math.max(24, cur.width - quoteIndent) : undefined
          );
          const editWorldH = Math.ceil(textEdit.height / Math.max(0.1, textEdit.zoom));
          updated = {
            ...cur,
            text: value,
            inlineStyles,
            width: cur.fixedWidth ? cur.width : measured.width + quoteIndent,
            height: Math.max(measured.height, editWorldH),
          };
        } else if (cur.type === 'sticky') {
          const neededHeight = estimateMultilineWorldHeight(
            value,
            cur.width,
            cur.fontSize || 14,
            'sticky'
          );
          updated = {
            ...cur,
            text: value,
            inlineStyles,
            height: Math.max(cur.height, neededHeight),
          };
        }
        return { ...prev, elements: { ...prev.elements, [elementId]: updated } };
      },
      [elementId]
    );
  };
  commitTextEditRef.current = commitTextEdit;

  const updateTextEditValue = (nextVal: string) => {
    setTextEdit((prev) => {
      if (!prev) return null;
      if (prev.elementType === 'section' || prev.tableTitle) {
        const nextW = prev.tableTitle
          ? Math.max(46, estimateBoardLabelWidth(nextVal || t('common.table'), 12) + 16) * prev.zoom
          : Math.max(54, estimateBoardLabelWidth(nextVal || t('common.section'), 13) + 14) * prev.zoom;
        return { ...prev, value: nextVal, width: nextW };
      }
      if (prev.elementType === 'connector') {
        const nextW = Math.max(44, estimateBoardLabelWidth(nextVal || t('placeholders.enterText'), 12) + 16) * prev.zoom;
        const centerX = prev.centerX ?? prev.x + prev.width / 2;
        return { ...prev, value: nextVal, width: nextW, x: centerX - nextW / 2 };
      }
      if (prev.elementType === 'mindmap') {
        const worldFontSize = Math.max(12, prev.fontSize / prev.zoom);
        const lines = (nextVal || t('placeholders.topic')).split('\n');
        const maxLineW = Math.max(...lines.map((l) => estimateBoardLabelWidth(l || t('placeholders.topic'), worldFontSize)));
        const nextW = Math.max(64, maxLineW + 32) * prev.zoom;
        const nextH = Math.max(
          prev.height,
          Math.ceil(lines.length * worldFontSize * prev.lineHeight + 16) * prev.zoom
        );
        const centerX = prev.centerX ?? prev.x + prev.width / 2;
        return {
          ...prev,
          value: nextVal,
          inlineStyles: prev.inlineStyles
            ? remapInlineStylesByDiff(prev.value, nextVal, prev.inlineStyles)
            : undefined,
          width: nextW,
          height: nextH,
          x: centerX - nextW / 2,
        };
      }
      if (prev.elementType === 'text') {
        const curEl = docRef.current.elements[prev.elementId];
        if (curEl && curEl.type === 'text') {
          const quoteIndent = curEl.blockType === 'quote' ? 12 : 0;
          const measured = measureTextBoxWorldSize(
            nextVal,
            curEl.fontSize || 15,
            curEl.fontWeight,
            curEl.fixedWidth ? Math.max(24, curEl.width - quoteIndent) : undefined
          );
          return {
            ...prev,
            value: nextVal,
            inlineStyles: prev.inlineStyles
              ? remapInlineStylesByDiff(prev.value, nextVal, prev.inlineStyles)
              : undefined,
            width: (curEl.fixedWidth ? curEl.width : measured.width + quoteIndent) * prev.zoom,
            height: measured.height * prev.zoom,
          };
        }
      }
      if (prev.elementType === 'table' && prev.tableCell) {
        const curEl = docRef.current.elements[prev.elementId];
        if (curEl && curEl.type === 'table') {
          const cellData = curEl.cells[prev.tableCell.row]?.[prev.tableCell.col];
          const spanRect = getTableCellSpanRect(curEl, prev.tableCell.row, prev.tableCell.col);
          const quoteIndent = cellData?.blockType === 'quote' ? 10 : 0;
          const cellFontSize = cellData?.fontSize ?? curEl.fontSize;
          const nextInlineStyles = prev.inlineStyles
            ? remapInlineStylesByDiff(prev.value, nextVal, prev.inlineStyles)
            : undefined;
          const measuredTextH = measureWrappedRichTextHeight({
            text: nextVal,
            width: Math.max(12, spanRect.width - 20 - quoteIndent),
            fontSize: cellFontSize,
            lineHeight: cellFontSize * 1.4,
            fontFamily: boardFontFamily,
            baseStyle: {
              bold: prev.fontWeight === 'bold',
              italic: Boolean(prev.italic),
              underline: Boolean(prev.underline),
              strikethrough: Boolean(prev.strikethrough),
            },
            inlineStyles: nextInlineStyles,
          });
          const nextH = Math.max(
            prev.minHeight ?? spanRect.height * prev.zoom,
            Math.ceil(measuredTextH + 16) * prev.zoom
          );
          return {
            ...prev,
            value: nextVal,
            inlineStyles: nextInlineStyles,
            height: nextH,
          };
        }
      }
      if (prev.elementType === 'sticky') {
        const curEl = docRef.current.elements[prev.elementId];
        if (curEl && curEl.type === 'sticky') {
          const neededWorldH = estimateMultilineWorldHeight(
            nextVal,
            curEl.width,
            curEl.fontSize || 14,
            'sticky'
          );
          const nextH = Math.max(prev.minHeight ?? curEl.height * prev.zoom, neededWorldH * prev.zoom);
          return {
            ...prev,
            value: nextVal,
            inlineStyles: prev.inlineStyles
              ? remapInlineStylesByDiff(prev.value, nextVal, prev.inlineStyles)
              : undefined,
            height: nextH,
          };
        }
      }
      return {
        ...prev,
        value: nextVal,
        inlineStyles: prev.inlineStyles
          ? remapInlineStylesByDiff(prev.value, nextVal, prev.inlineStyles)
          : undefined,
      };
    });
  };

  const handleTextEditContextMenu = (
    e: React.MouseEvent<HTMLInputElement | HTMLTextAreaElement>
  ) => {
    e.preventDefault();
    e.stopPropagation();
    const rect = containerRef.current?.getBoundingClientRect();
    if (!rect) return;
    const inputEl = e.currentTarget;
    const hasSelection = (inputEl.selectionEnd ?? 0) > (inputEl.selectionStart ?? 0);
    setTextContextMenu({
      x: e.clientX - rect.left,
      y: e.clientY - rect.top,
      hasSelection,
    });
  };

  const handleTextEditClipboardAction = async (
    action: 'cut' | 'copy' | 'paste' | 'selectAll'
  ) => {
    setTextContextMenu(null);
    if (!textEdit) return;

    const isRichEditType =
      textEdit.elementType === 'text' ||
      textEdit.elementType === 'sticky' ||
      textEdit.elementType === 'shape' ||
      textEdit.elementType === 'mindmap' ||
      textEdit.elementType === 'table';
    if (isRichEditType && richTextEditRef.current) {
      const editor = richTextEditRef.current;
      editor.focus();
      if (action === 'selectAll') {
        editor.selectAll();
        return;
      }
      if (action === 'copy' || action === 'cut') {
        if (!editor.hasSelection()) return;
        const selectedText = editor.getSelectedText();
        try {
          await navigator.clipboard.writeText(selectedText);
        } catch {
          // 剪贴板权限受限时静默降级
        }
        if (action === 'cut') {
          editor.deleteSelection();
        }
        return;
      }
      if (action === 'paste') {
        try {
          const clipText = await readClipboardText();
          if (!clipText) return;
          editor.insertText(clipText);
        } catch {
          // 剪贴板读取受限时静默忽略
        }
      }
      return;
    }

    const inputEl = textEditInputRef.current;
    if (!inputEl) return;
    inputEl.focus();
    const start = inputEl.selectionStart ?? 0;
    const end = inputEl.selectionEnd ?? 0;

    if (action === 'selectAll') {
      inputEl.select();
      return;
    }
    if (action === 'copy' || action === 'cut') {
      if (end <= start) return;
      const selectedText = inputEl.value.slice(start, end);
      try {
        await navigator.clipboard.writeText(selectedText);
      } catch {
        // 剪贴板权限受限时静默降级
      }
      if (action === 'cut') {
        const nextVal = inputEl.value.slice(0, start) + inputEl.value.slice(end);
        updateTextEditValue(nextVal);
        requestAnimationFrame(() => {
          textEditInputRef.current?.setSelectionRange(start, start);
        });
      }
      return;
    }
    if (action === 'paste') {
      try {
        const clipText = await readClipboardText();
        if (!clipText) return;
        const normalized = textEdit.singleLine ? clipText.replace(/[\r\n]+/g, ' ') : clipText;
        const nextVal = inputEl.value.slice(0, start) + normalized + inputEl.value.slice(end);
        const caretPos = start + normalized.length;
        updateTextEditValue(nextVal);
        requestAnimationFrame(() => {
          textEditInputRef.current?.setSelectionRange(caretPos, caretPos);
        });
      } catch {
        // 剪贴板读取受限时静默忽略
      }
    }
  };

  // 成组 / 解组
  const handleGroupSelected = () => {
    if (selectedIds.length < 2 || readOnlyReason) return;
    const gid = createBoardId('grp');
    commitElementsChange(t('history.group'), (prev) => groupBoardElements(prev, selectedIds, gid));
  };

  const handleUngroupSelected = () => {
    if (selectedIds.length === 0 || readOnlyReason) return;
    commitElementsChange(t('history.ungroup'), (prev) => ungroupBoardElements(prev, selectedIds));
  };

  const handleReorderZ = (direction: 'front' | 'back' | 'forward' | 'backward') => {
    if (selectedIds.length === 0 || readOnlyReason) return;
    const labelMap = {
      front: t('history.bringToFront'),
      back: t('history.sendToBack'),
      forward: t('history.bringForward'),
      backward: t('history.sendBackward'),
    } as const;
    commitElementsChange(labelMap[direction], (prev) => {
      const nextElements = { ...prev.elements };
      if (direction === 'front' || direction === 'back') {
        let z = direction === 'front' ? getNextZIndex(prev.elements) : getMinZIndex(prev.elements);
        for (const id of selectedIds) {
          const cur = nextElements[id];
          if (!cur || cur.locked) continue;
          nextElements[id] = { ...cur, zIndex: z };
          z += direction === 'front' ? 1 : -1;
        }
        return { ...prev, elements: nextElements };
      }

      const selectedSet = new Set(selectedIds.filter((id) => !prev.elements[id]?.locked));
      if (selectedSet.size === 0) return prev;
      const sorted = Object.values(prev.elements).sort((a, b) => a.zIndex - b.zIndex);
      if (direction === 'forward') {
        for (let i = sorted.length - 2; i >= 0; i -= 1) {
          if (selectedSet.has(sorted[i]!.id) && !selectedSet.has(sorted[i + 1]!.id)) {
            const tmp = sorted[i]!;
            sorted[i] = sorted[i + 1]!;
            sorted[i + 1] = tmp;
          }
        }
      } else {
        for (let i = 1; i < sorted.length; i += 1) {
          if (selectedSet.has(sorted[i]!.id) && !selectedSet.has(sorted[i - 1]!.id)) {
            const tmp = sorted[i]!;
            sorted[i] = sorted[i - 1]!;
            sorted[i - 1] = tmp;
          }
        }
      }
      sorted.forEach((el, idx) => {
        const targetZ = idx + 1;
        if (el.zIndex !== targetZ) {
          nextElements[el.id] = { ...el, zIndex: targetZ };
        }
      });
      return { ...prev, elements: nextElements };
    });
  };

  // 插入图片（仅存 assets/ 相对路径）
  const handleInsertImage = () => {
    if (readOnlyReason) return;
    const center = screenToWorld({ x: stageSize.width / 2, y: stageSize.height / 2 });
    if (onOpenAssetPicker) {
      onOpenAssetPicker((assetSubPath, fileName) => {
        const relRef = computeAssetRelativePath(relativePath, assetSubPath);
        const imgEl = createImageElement(
          center.x - 140,
          center.y - 95,
          getNextZIndex(doc.elements),
          relRef,
          fileName
        );
        commitElementsChange(
          t('history.insertImage'),
          (prev) => ({ ...prev, elements: { ...prev.elements, [imgEl.id]: imgEl } }),
          [imgEl.id]
        );
        setSelectedIds([imgEl.id]);
      });
    }
  };

  // 拖入工作空间文档卡片或本地图片文件
  const handleDropFile = async (e: React.DragEvent<HTMLDivElement>) => {
    e.preventDefault();
    if (readOnlyReason) return;
    const rect = containerRef.current?.getBoundingClientRect();
    const dropWorld = screenToWorld({
      x: e.clientX - (rect?.left ?? 0),
      y: e.clientY - (rect?.top ?? 0),
    });

    const docPayloadRaw = e.dataTransfer.getData('application/x-sedge-doc');
    if (docPayloadRaw) {
      try {
        const parsed = JSON.parse(docPayloadRaw) as {
          relativePath?: string;
          title?: string;
          contentKind?: string;
          summary?: string;
        };
        if (parsed.relativePath && parsed.title) {
          const refEl = createDocRefElement(
            dropWorld.x - 115,
            dropWorld.y - 41,
            getNextZIndex(docRef.current.elements),
            parsed.relativePath,
            parsed.title,
            parsed.contentKind
          );
          if (parsed.summary) {
            refEl.summary = parsed.summary;
            refEl.height = 104;
          }
          commitElementsChange(
            t('history.dropDocRef'),
            (prev) => ({ ...prev, elements: { ...prev.elements, [refEl.id]: refEl } }),
            [refEl.id]
          );
          setSelectedIds([refEl.id]);
          return;
        }
      } catch {
        // ignore malformed drag payload
      }
    }

    if (!onUploadAsset) return;
    const files = Array.from(e.dataTransfer.files).filter((f) => f.type.startsWith('image/'));
    if (files.length === 0) return;
    await uploadAndInsertImages(files, dropWorld, { centerAtAnchor: true });
  };

  const handleInsertDocRef = (suggestion: BoardDocSuggestion) => {
    const center = screenToWorld({ x: stageSize.width / 2, y: stageSize.height / 2 });
    const refEl = createDocRefElement(
      center.x - 115,
      center.y - 41,
      getNextZIndex(doc.elements),
      suggestion.relativePath,
      suggestion.title,
      suggestion.contentKind
    );
    commitElementsChange(
      t('history.insertDocRef'),
      (prev) => ({ ...prev, elements: { ...prev.elements, [refEl.id]: refEl } }),
      [refEl.id]
    );
    setSelectedIds([refEl.id]);
    setDocRefMenuOpen(false);
  };

  const handleFitView = () => {
    const els = Object.values(doc.elements);
    if (els.length === 0) {
      setDoc((prev) => ({ ...prev, viewport: { ...prev.viewport, x: 0, y: 0, zoom: 1 } }));
      return;
    }
    let minX = Infinity;
    let minY = Infinity;
    let maxX = -Infinity;
    let maxY = -Infinity;
    for (const el of els) {
      if (el.type === 'connector') continue;
      const b = getElementBounds(el, doc.elements);
      minX = Math.min(minX, b.minX);
      minY = Math.min(minY, b.minY);
      maxX = Math.max(maxX, b.maxX);
      maxY = Math.max(maxY, b.maxY);
    }
    if (!Number.isFinite(minX)) return;
    const pad = 80;
    const contentW = Math.max(120, maxX - minX + pad * 2);
    const contentH = Math.max(120, maxY - minY + pad * 2);
    const zoom = Math.min(1.2, Math.max(0.25, Math.min(stageSize.width / contentW, stageSize.height / contentH)));
    const x = (stageSize.width - (maxX - minX) * zoom) / 2 - minX * zoom;
    const y = (stageSize.height - (maxY - minY) * zoom) / 2 - minY * zoom;
    setDoc((prev) => ({ ...prev, viewport: { ...prev.viewport, x, y, zoom } }));
  };

  const handleFitSelection = () => {
    if (selectedIds.length === 0) return;
    let minX = Infinity;
    let minY = Infinity;
    let maxX = -Infinity;
    let maxY = -Infinity;
    for (const id of selectedIds) {
      const el = doc.elements[id];
      if (!el) continue;
      const b = getElementBounds(el, doc.elements);
      minX = Math.min(minX, b.minX);
      minY = Math.min(minY, b.minY);
      maxX = Math.max(maxX, b.maxX);
      maxY = Math.max(maxY, b.maxY);
    }
    if (!Number.isFinite(minX)) return;
    const pad = 80;
    const contentW = Math.max(120, maxX - minX + pad * 2);
    const contentH = Math.max(120, maxY - minY + pad * 2);
    const zoom = Math.min(1.5, Math.max(0.25, Math.min(stageSize.width / contentW, stageSize.height / contentH)));
    const x = (stageSize.width - (maxX - minX) * zoom) / 2 - minX * zoom;
    const y = (stageSize.height - (maxY - minY) * zoom) / 2 - minY * zoom;
    setDoc((prev) => ({ ...prev, viewport: { ...prev.viewport, x, y, zoom } }));
    setZoomMenuOpen(false);
  };

  const handleConvertSelectedToDoc = async () => {
    if (!onCreateDocument || readOnlyReason || selectedIds.length !== 1) return;
    const target = docRef.current.elements[selectedIds[0]!];
    if (!target || (target.type !== 'sticky' && target.type !== 'text')) return;
    const rawText = target.text.trim();
    const lines = rawText.split(/\r?\n/).map((l) => l.trim()).filter(Boolean);
    const title = (lines[0] || t('placeholders.newNote')).slice(0, 48);
    const created = await onCreateDocument({ title, content: rawText });
    if (!created) return;
    const refEl = createDocRefElement(
      target.x,
      target.y,
      target.zIndex,
      created.relativePath,
      created.title,
      created.contentKind
    );
    const summaryText = lines.slice(1).join(' ').slice(0, 80) || rawText.slice(0, 80);
    if (summaryText) {
      refEl.summary = summaryText;
      refEl.height = 104;
    }
    commitElementsChange(t('history.convertToLinkedDoc'), (prev) => {
      const nextElements = { ...prev.elements };
      const prevTarget = nextElements[target.id];
      delete nextElements[target.id];
      const nextRefEl = prevTarget?.groupId ? { ...refEl, groupId: prevTarget.groupId } : refEl;
      nextElements[nextRefEl.id] = nextRefEl;

      // 将原绑定在 target.id 上的连线重绑到新的文档引用卡
      for (const el of Object.values(nextElements)) {
        if (el.type !== 'connector') continue;
        let changed = false;
        const copy = { ...el };
        if (copy.startBinding?.elementId === target.id) {
          copy.startBinding = { ...copy.startBinding, elementId: nextRefEl.id };
          changed = true;
        }
        if (copy.endBinding?.elementId === target.id) {
          copy.endBinding = { ...copy.endBinding, elementId: nextRefEl.id };
          changed = true;
        }
        if (changed) nextElements[el.id] = copy;
      }

      // 同步替换分组中的成员 ID
      let nextGroups = prev.groups;
      if (prevTarget?.groupId && prev.groups[prevTarget.groupId]) {
        const grp = prev.groups[prevTarget.groupId]!;
        nextGroups = {
          ...prev.groups,
          [grp.id]: {
            ...grp,
            memberIds: grp.memberIds.map((id) => (id === target.id ? nextRefEl.id : id)),
          },
        };
      }
      return { ...prev, elements: nextElements, groups: nextGroups };
    });
    setSelectedIds([refEl.id]);
  };

  const selectedElements = useMemo(
    () =>
      selectedIds
        .map((id) => doc.elements[id])
        .filter((el): el is BoardElement => Boolean(el)),
    [doc.elements, selectedIds]
  );

  const selectionAnchorRect = useMemo(() => {
    if (selectedElements.length === 0) return null;
    let minX = Number.POSITIVE_INFINITY;
    let minY = Number.POSITIVE_INFINITY;
    let maxX = Number.NEGATIVE_INFINITY;
    let maxY = Number.NEGATIVE_INFINITY;

    for (const rawEl of selectedElements) {
      const liveBox =
        liveTransformBox && liveTransformBox.elementId === rawEl.id
          ? liveTransformBox
          : null;
      const el: BoardElement = liveBox
        ? {
            ...rawEl,
            x: liveBox.x,
            y: liveBox.y,
            width: liveBox.width,
            height: liveBox.height,
            rotation: liveBox.rotation,
          }
        : rawEl;
      if (el.type === 'connector') {
        const geom = resolveConnectorGeometry(el, doc.elements);
        for (let i = 0; i < geom.points.length; i += 2) {
          const px = geom.points[i]!;
          const py = geom.points[i + 1]!;
          if (px < minX) minX = px;
          if (px > maxX) maxX = px;
          if (py < minY) minY = py;
          if (py > maxY) maxY = py;
        }
      } else if (el.type === 'section' || !el.rotation) {
        const topY =
          el.type === 'section'
            ? el.y - 36
            : el.type === 'table'
              ? el.y - (el.showTitle ? 46 : 26)
              : el.y;
        if (el.x < minX) minX = el.x;
        if (topY < minY) minY = topY;
        if (el.x + el.width > maxX) maxX = el.x + el.width;
        if (el.y + el.height > maxY) maxY = el.y + el.height;
      } else {
        for (const pt of getElementRotatedCorners(el)) {
          if (pt.x < minX) minX = pt.x;
          if (pt.x > maxX) maxX = pt.x;
          if (pt.y < minY) minY = pt.y;
          if (pt.y > maxY) maxY = pt.y;
        }
      }
    }

    if (!Number.isFinite(minX) || !Number.isFinite(minY)) return null;
    const { x: vx, y: vy, zoom } = doc.viewport;
    return {
      left: minX * zoom + vx,
      top: minY * zoom + vy,
      right: maxX * zoom + vx,
      bottom: maxY * zoom + vy,
    };
  }, [selectedElements, doc.elements, doc.viewport, liveTransformBox]);

  const selectedHasImage = useMemo(
    () => selectedElements.some((el) => el.type === 'image' || el.type === 'mermaid'),
    [selectedElements]
  );

  const allSelectedLocked =
    selectedElements.length > 0 && selectedElements.every((el) => Boolean(el.locked));

  const hasSelectedGroup = selectedElements.some((el) => Boolean(el.groupId));

  const handleUpdateSelectedElements = (patch: Partial<BoardElement>) => {
    if (selectedIds.length === 0 || readOnlyReason) return;
    if (textEdit && selectedIds.includes(textEdit.elementId)) {
      const curEl = docRef.current.elements[textEdit.elementId];
      const nextPatch = patch as Partial<{
        text: string;
        blockType: 'plain' | 'quote';
        fontSize: number;
        fontWeight: 'normal' | 'medium' | 'semibold' | 'bold';
        color: string;
        backgroundColor?: string;
        align: 'left' | 'center' | 'right';
        italic?: boolean;
        underline?: boolean;
        strikethrough?: boolean;
        inlineStyles?: BoardTextStyleRun[];
        linkUrl?: string;
      }>;
      if (typeof nextPatch.text === 'string') {
        updateTextEditValue(nextPatch.text);
      }
      if (curEl && (curEl.type === 'text' || curEl.type === 'sticky' || curEl.type === 'shape')) {
        const merged = { ...curEl, ...nextPatch };
        const z = textEdit.zoom;
        const quoteIndent = merged.blockType === 'quote' ? 12 : 0;
        const nextValue = typeof nextPatch.text === 'string' ? nextPatch.text : textEdit.value;
        const nextInlineStyles =
          'inlineStyles' in nextPatch
            ? nextPatch.inlineStyles
            : typeof nextPatch.text === 'string' && textEdit.inlineStyles
              ? remapInlineStylesByDiff(textEdit.value, nextPatch.text, textEdit.inlineStyles)
              : textEdit.inlineStyles;
        const editColor =
          merged.linkUrl && isAdaptiveDefaultColor(merged.color)
            ? isDark
              ? '#60A5FA'
              : '#3B63D1'
            : curEl.type === 'text' && merged.blockType === 'quote' && isAdaptiveDefaultColor(merged.color)
              ? isDark
                ? '#CBD5E1'
                : '#475569'
              : resolveAdaptiveBoardColor(merged.color, isDark);
        const fw =
          merged.fontWeight === 'medium'
            ? 500
            : merged.fontWeight === 'semibold'
              ? 600
              : (merged.fontWeight ?? 'normal');

        if (curEl.type === 'text') {
          const textMerged = merged as BoardTextElement;
          const measured = measureTextBoxWorldSize(
            nextValue,
            textMerged.fontSize || 15,
            textMerged.fontWeight,
            textMerged.fixedWidth ? Math.max(24, textMerged.width - quoteIndent) : undefined
          );
          setTextEdit((prev) =>
            prev && prev.elementId === textEdit.elementId
              ? {
                  ...prev,
                  value: nextValue,
                  fontSize: (textMerged.fontSize || 15) * z,
                  fontWeight: fw,
                  color: editColor,
                  align: textMerged.align,
                  italic: Boolean(textMerged.italic),
                  underline: Boolean(textMerged.underline),
                  strikethrough: Boolean(textMerged.strikethrough),
                  inlineStyles: nextInlineStyles,
                  backgroundColor: textMerged.backgroundColor,
                  paddingLeft: (4 + quoteIndent) * z,
                  width: (textMerged.fixedWidth ? textMerged.width : measured.width + quoteIndent) * z,
                  height: measured.height * z,
                }
              : prev
          );
        } else {
          const basePadLeft =
            curEl.type === 'sticky'
              ? 14
              : curEl.tailTip && isCalloutShape(curEl.shape)
                ? 12
                : getShapeDefinition(curEl.shape).getTextPadding(curEl.width, curEl.height).left;
          const nextAlign =
            merged.align ?? (curEl.type === 'shape' ? 'center' : 'left');
          setTextEdit((prev) =>
            prev && prev.elementId === textEdit.elementId
              ? {
                  ...prev,
                  value: nextValue,
                  fontSize: (merged.fontSize || 14) * z,
                  fontWeight: fw,
                  color: editColor,
                  align: nextAlign,
                  italic: Boolean(merged.italic),
                  underline: Boolean(merged.underline),
                  strikethrough: Boolean(merged.strikethrough),
                  inlineStyles: nextInlineStyles,
                  backgroundColor: merged.backgroundColor,
                  paddingLeft: (basePadLeft + quoteIndent) * z,
                }
              : prev
          );
        }
      }
    }
    commitElementsChange(
      t('history.updateProps'),
      (prev) => {
        const nextElements = { ...prev.elements };
        let changed = false;
        for (const id of selectedIds) {
          const cur = nextElements[id];
          if (!cur || cur.locked) continue;
          let nextEl = { ...cur, ...patch } as BoardElement;
          if (
            nextEl.type === 'text' &&
            ('fontSize' in patch || 'fontWeight' in patch || 'blockType' in patch || 'text' in patch)
          ) {
            const quoteIndent = nextEl.blockType === 'quote' ? 12 : 0;
            const measured = measureTextBoxWorldSize(
              nextEl.text,
              nextEl.fontSize,
              nextEl.fontWeight,
              nextEl.fixedWidth ? Math.max(24, nextEl.width - quoteIndent) : undefined
            );
            nextEl = {
              ...nextEl,
              width: nextEl.fixedWidth ? nextEl.width : measured.width + quoteIndent,
              height: measured.height,
            };
          }
          nextElements[id] = nextEl;
          changed = true;
        }
        return changed ? { ...prev, elements: nextElements } : prev;
      },
      selectedIds
    );
  };

  const handleUpdateMindmapNode = (
    mmId: string,
    nodeId: string,
    patch: MindmapNodeStylePatch
  ) => {
    if (readOnlyReason) return;
    if (
      textEdit &&
      textEdit.elementType === 'mindmap' &&
      textEdit.elementId === mmId &&
      textEdit.mindmapNodeId === nodeId
    ) {
      const nextValue = typeof patch.text === 'string' ? patch.text : textEdit.value;
      const nextInlineStyles =
        'inlineStyles' in patch
          ? patch.inlineStyles
          : typeof patch.text === 'string' && textEdit.inlineStyles
            ? remapInlineStylesByDiff(textEdit.value, patch.text, textEdit.inlineStyles)
            : textEdit.inlineStyles;
      setTextEdit((prev) => {
        if (!prev || prev.elementId !== mmId || prev.mindmapNodeId !== nodeId) return prev;
        const z = prev.zoom;
        const fw =
          patch.fontWeight === 'medium'
            ? 500
            : patch.fontWeight === 'semibold'
              ? 600
              : patch.fontWeight ?? prev.fontWeight;
        return {
          ...prev,
          value: nextValue,
          fontSize: patch.fontSize ? patch.fontSize * z : prev.fontSize,
          fontWeight: fw,
          color: patch.color ? resolveAdaptiveBoardColor(patch.color, isDark) : prev.color,
          align: patch.align ?? prev.align,
          italic: 'italic' in patch ? Boolean(patch.italic) : prev.italic,
          underline: 'underline' in patch ? Boolean(patch.underline) : prev.underline,
          strikethrough:
            'strikethrough' in patch ? Boolean(patch.strikethrough) : prev.strikethrough,
          inlineStyles: nextInlineStyles,
          backgroundColor:
            'backgroundColor' in patch ? patch.backgroundColor : prev.backgroundColor,
        };
      });
    }
    commitElementsChange(
      t('history.updateMindmapStyle'),
      (prev) => {
        const cur = prev.elements[mmId];
        if (!cur || cur.type !== 'mindmap' || cur.locked) return prev;
        const nextRoot = updateMindmapNodeProps(cur.root, nodeId, patch);
        const oldComputed = computeMindmapLayout(cur.root, cur.layout, boardFontFamily, isDark);
        const newComputed = computeMindmapLayout(nextRoot, cur.layout, boardFontFamily, isDark);
        const oldRootPos = oldComputed.nodes.find((n) => n.id === cur.root.id);
        const newRootPos = newComputed.nodes.find((n) => n.id === nextRoot.id);
        return {
          ...prev,
          elements: {
            ...prev.elements,
            [mmId]: {
              ...cur,
              x: oldRootPos && newRootPos ? Math.round(cur.x + oldRootPos.x - newRootPos.x) : cur.x,
              y: oldRootPos && newRootPos ? Math.round(cur.y + oldRootPos.y - newRootPos.y) : cur.y,
              width: newComputed.width,
              height: newComputed.height,
              root: nextRoot,
            },
          },
        };
      },
      [mmId]
    );
  };

  const handleToggleInlineTextStyle = (attr: InlineStyleAttr) => {
    if (!textEdit || readOnlyReason) return;
    if (
      textEdit.elementType !== 'text' &&
      textEdit.elementType !== 'sticky' &&
      textEdit.elementType !== 'shape' &&
      textEdit.elementType !== 'mindmap' &&
      textEdit.elementType !== 'table'
    ) {
      return;
    }
    if (!textEditSelection || textEditSelection.end <= textEditSelection.start) return;
    const baseStyle = {
      bold: textEdit.fontWeight === 'bold',
      italic: Boolean(textEdit.italic),
      underline: Boolean(textEdit.underline),
      strikethrough: Boolean(textEdit.strikethrough),
    };
    const nextInlineStyles = toggleInlineStyleInRange(
      textEdit.value.length,
      baseStyle,
      textEdit.inlineStyles,
      textEditSelection.start,
      textEditSelection.end,
      attr
    );
    if (textEdit.elementType === 'mindmap' && textEdit.mindmapNodeId) {
      handleUpdateMindmapNode(textEdit.elementId, textEdit.mindmapNodeId, {
        text: textEdit.value,
        inlineStyles: nextInlineStyles,
      });
      return;
    }
    if (textEdit.elementType === 'table' && textEdit.tableCell) {
      handleUpdateTableCell(textEdit.elementId, textEdit.tableCell.row, textEdit.tableCell.col, {
        text: textEdit.value,
        inlineStyles: nextInlineStyles,
      });
      return;
    }
    handleUpdateSelectedElements({
      text: textEdit.value,
      inlineStyles: nextInlineStyles,
    });
  };

  const handleToggleLock = () => {
    if (selectedIds.length === 0 || readOnlyReason) return;
    const nextLocked = !allSelectedLocked;
    commitElementsChange(
      nextLocked ? t('history.lockElements') : t('history.unlockElements'),
      (prev) => {
        const nextElements = { ...prev.elements };
        for (const id of selectedIds) {
          const cur = nextElements[id];
          if (!cur) continue;
          nextElements[id] = { ...cur, locked: nextLocked };
        }
        return { ...prev, elements: nextElements };
      },
      selectedIds
    );
  };

  const handleAlignSelected = (direction: AlignDirection) => {
    if (selectedIds.length < 2 || readOnlyReason) return;
    commitElementsChange(
      t('history.alignElements'),
      (prev) => ({
        ...prev,
        elements: alignBoardElements(prev.elements, selectedIds, direction),
      }),
      selectedIds
    );
  };

  const handleDistributeSelected = (axis: DistributeAxis) => {
    if (selectedIds.length < 3 || readOnlyReason) return;
    commitElementsChange(
      t('history.distributeElements'),
      (prev) => ({
        ...prev,
        elements: distributeBoardElements(prev.elements, selectedIds, axis),
      }),
      selectedIds
    );
  };

  const handleCopySelected = () => {
    if (selectedIds.length === 0) return;
    clipboardRef.current = collectClipboardPayload(selectedIds, docRef.current.elements);
    preferInternalPasteRef.current = true;
  };

  const handlePasteClipboard = () => {
    const hasInternal =
      clipboardRef.current.nodes.length > 0 ||
      clipboardRef.current.connectors.length > 0;
    if (preferInternalPasteRef.current && hasInternal) {
      pasteClipboardPayload(clipboardRef.current);
      return;
    }
    const vp = docRef.current.viewport;
    const anchorScreenX = contextMenu ? contextMenu.x : stageSize.width / 2;
    const anchorScreenY = contextMenu ? contextMenu.y : stageSize.height / 2;
    const worldAnchor = {
      x: (anchorScreenX - vp.x) / vp.zoom,
      y: (anchorScreenY - vp.y) / vp.zoom,
    };
    void (async () => {
      const pastedExternal = await pasteExternalClipboardAt(worldAnchor);
      if (!pastedExternal && hasInternal) {
        pasteClipboardPayload(clipboardRef.current);
      }
    })();
  };

  const handleDuplicateSelected = () => {
    if (selectedIds.length > 0) {
      const payload = collectClipboardPayload(selectedIds, docRef.current.elements);
      pasteClipboardPayload(payload);
    }
  };

  const handleSelectAll = () => {
    const allIds = Object.values(docRef.current.elements)
      .filter((el) => !el.locked)
      .map((el) => el.id);
    setSelectedIds(allIds);
  };

  const handleCycleGrid = () => {
    if (readOnlyReason) return;
    const order: BoardGridMode[] = ['dots', 'lines', 'none'];
    const current = docRef.current;
    const next = order[(order.indexOf(current.viewport.gridMode) + 1) % order.length]!;
    const updated: BoardDocumentV1 = {
      ...current,
      viewport: { ...current.viewport, gridMode: next },
    };
    docRef.current = updated;
    setDoc(updated);
    emitDocChange(updated);
  };

  // 渲染单个图元
  const openElementContextMenu = (el: BoardElement, e: Konva.KonvaEventObject<PointerEvent>) => {
    e.evt.preventDefault();
    e.cancelBubble = true;
    if (suppressNextContextMenuRef.current) {
      suppressNextContextMenuRef.current = false;
      return;
    }
    if (readOnlyReason) return;
    if (!selectedIds.includes(el.id)) {
      handleSelectElement(el, false);
    }
    const rect = containerRef.current?.getBoundingClientRect();
    if (!rect) return;
    setContextMenu({
      x: e.evt.clientX - rect.left,
      y: e.evt.clientY - rect.top,
      hasSelection: true,
    });
  };

  const selectedIdSet = useMemo(() => new Set(selectedIds), [selectedIds]);
  const renderElementNodeRef = useRef<(el: BoardElement) => React.ReactNode>(() => null);

  const renderElementNode = (el: BoardElement) => {
    const isSelected = selectedIdSet.has(el.id);

    if (el.type === 'connector') {
      let effectiveConnector = el;
      if (rebindConnector && rebindConnector.connectorId === el.id) {
        effectiveConnector =
          rebindConnector.end === 'start'
            ? {
                ...el,
                startPoint: rebindConnector.currentPoint,
                startBinding: rebindConnector.hoverTargetId
                  ? {
                      elementId: rebindConnector.hoverTargetId,
                      anchor: rebindConnector.hoverTargetAnchor ?? 'auto',
                    }
                  : undefined,
              }
            : {
                ...el,
                endPoint: rebindConnector.currentPoint,
                endBinding: rebindConnector.hoverTargetId
                  ? {
                      elementId: rebindConnector.hoverTargetId,
                      anchor: rebindConnector.hoverTargetAnchor ?? 'auto',
                    }
                  : undefined,
              };
      }
      if (dragConnectorControl && dragConnectorControl.connectorId === el.id) {
        effectiveConnector =
          dragConnectorControl.kind === 'elbow'
            ? { ...effectiveConnector, elbowOffset: dragConnectorControl.currentOffset }
            : { ...effectiveConnector, curveMidOffset: dragConnectorControl.currentOffset };
      }
      const geom = resolveConnectorGeometry(effectiveConnector, doc.elements);
      const strokeColor = isSelected ? selectionColor : el.stroke;
      const isEditingConnector = textEdit?.elementId === el.id;
      const activeConnectorLabel = isEditingConnector ? textEdit.value : (el.label ?? '');
      const labelW =
        isEditingConnector || el.label
          ? Math.max(
              isEditingConnector ? 64 : 0,
              estimateBoardLabelWidth(activeConnectorLabel || t('placeholders.label'), 12) +
                (isEditingConnector ? 16 : 0)
            )
          : 0;
      const isConnectorDraggable =
        !readOnlyReason &&
        !el.locked &&
        !el.startBinding &&
        !el.endBinding &&
        tool === 'select' &&
        !spacePressed &&
        !rebindConnector;
      const isConnectorHovered = hoveredConnectorId === el.id;
      const labelFontSize = el.labelFontSize ?? 12;
      const dynLabelW =
        isEditingConnector || el.label
          ? Math.max(
              isEditingConnector ? 64 : 0,
              estimateBoardLabelWidth(activeConnectorLabel || t('placeholders.label'), labelFontSize) +
                (isEditingConnector ? 16 : 0)
            )
          : 0;
      const dynLabelH = Math.max(24, Math.ceil(labelFontSize * 1.6) + 6);
      const labelRotationDeg = el.labelOrientation === 'aligned' ? geom.labelAngle : 0;
      const shouldKnockoutLine = Boolean(el.label?.trim()) && !isConnectorHovered && !isEditingConnector;
      const effStrokeWidth = isSelected ? el.strokeWidth + 0.75 : el.strokeWidth;

      return (
        <Group
          key={el.id}
          id={`node-${el.id}`}
          draggable={isConnectorDraggable}
          onMouseEnter={(e) => {
            setHoveredConnectorId(el.id);
            if (!isConnectorDraggable) return;
            const container = e.target.getStage()?.container();
            if (container && draggingIds.size === 0) {
              container.style.cursor = 'move';
            }
          }}
          onMouseLeave={(e) => {
            setHoveredConnectorId((prev) => (prev === el.id ? null : prev));
            const container = e.target.getStage()?.container();
            if (container && draggingIds.size === 0) {
              container.style.cursor = '';
            }
          }}
          onDragStart={(e) => {
            e.cancelBubble = true;
            if (!selectedIds.includes(el.id)) {
              setSelectedIds([el.id]);
            }
            setDraggingIds(new Set([el.id]));
            setConnectorDragOffset({ id: el.id, dx: 0, dy: 0 });
          }}
          onDragMove={(e) => {
            e.cancelBubble = true;
            setConnectorDragOffset({
              id: el.id,
              dx: e.target.x(),
              dy: e.target.y(),
            });
          }}
          onDragEnd={(e) => {
            e.cancelBubble = true;
            const dx = e.target.x();
            const dy = e.target.y();
            e.target.position({ x: 0, y: 0 });
            setDraggingIds(new Set());
            setConnectorDragOffset(null);
            if (Math.abs(dx) < 0.5 && Math.abs(dy) < 0.5) return;
            const pts = geom.points;
            const baseStart =
              pts.length >= 2 ? { x: pts[0]!, y: pts[1]! } : el.startPoint;
            const baseEnd =
              pts.length >= 2
                ? { x: pts[pts.length - 2]!, y: pts[pts.length - 1]! }
                : el.endPoint;
            const nextStart = {
              x: Math.round(baseStart.x + dx),
              y: Math.round(baseStart.y + dy),
            };
            const nextEnd = {
              x: Math.round(baseEnd.x + dx),
              y: Math.round(baseEnd.y + dy),
            };
            commitElementsChange(
              t('history.moveLine'),
              (prev) => {
                const cur = prev.elements[el.id];
                if (!cur || cur.type !== 'connector' || cur.locked) return prev;
                return {
                  ...prev,
                  elements: {
                    ...prev.elements,
                    [el.id]: {
                      ...cur,
                      x: Math.min(nextStart.x, nextEnd.x),
                      y: Math.min(nextStart.y, nextEnd.y),
                      width: Math.max(1, Math.abs(nextEnd.x - nextStart.x)),
                      height: Math.max(1, Math.abs(nextEnd.y - nextStart.y)),
                      startPoint: nextStart,
                      endPoint: nextEnd,
                      startBinding: undefined,
                      endBinding: undefined,
                    },
                  },
                };
              },
              [el.id]
            );
          }}
          onClick={(e) => {
            if (e.evt.button !== 0) return;
            e.cancelBubble = true;
            handleSelectElement(el, e.evt.shiftKey);
          }}
          onDblClick={(e) => {
            e.cancelBubble = true;
            openTextEditor(el);
          }}
          onContextMenu={(e) => openElementContextMenu(el, e)}
        >
          {/* 透明命中线：确保整条线（含文字避让间隙）均可顺畅悬停与点击 */}
          <Line
            points={geom.points}
            stroke="transparent"
            strokeWidth={effStrokeWidth}
            tension={geom.tension}
            hitStrokeWidth={16}
          />
          {/* 可见连线主体：常态下在连线说明区域自动镂空避让，悬停时显示完整连线 */}
          <KonvaShape
            listening={false}
            sceneFunc={(ctx) => {
              const raw = ctx._context;
              raw.save();
              if (shouldKnockoutLine && dynLabelW > 0) {
                const padW = dynLabelW + 10;
                const padH = dynLabelH + 2;
                const rad = (labelRotationDeg * Math.PI) / 180;
                const cos = Math.cos(rad);
                const sin = Math.sin(rad);
                const cx = geom.labelPosition.x;
                const cy = geom.labelPosition.y;
                const hw = padW / 2;
                const hh = padH / 2;
                const corners: Array<[number, number]> = [
                  [-hw, -hh],
                  [hw, -hh],
                  [hw, hh],
                  [-hw, hh],
                ];
                raw.beginPath();
                raw.rect(-100000, -100000, 200000, 200000);
                corners.forEach(([lx, ly], idx) => {
                  const wx = cx + lx * cos - ly * sin;
                  const wy = cy + lx * sin + ly * cos;
                  if (idx === 0) raw.moveTo(wx, wy);
                  else raw.lineTo(wx, wy);
                });
                raw.closePath();
                raw.clip('evenodd');
              }

              raw.beginPath();
              const pts = geom.points;
              if (el.routing === 'curve' && pts.length === 8) {
                raw.moveTo(pts[0]!, pts[1]!);
                raw.bezierCurveTo(pts[2]!, pts[3]!, pts[4]!, pts[5]!, pts[6]!, pts[7]!);
              } else if (pts.length >= 4) {
                drawRoundedPolylinePath(raw, pts, geom.cornerRadius ?? 0);
              }
              raw.strokeStyle = isConnectorHovered && !isSelected ? selectionColor : strokeColor;
              raw.globalAlpha = isConnectorHovered && !isSelected ? 0.55 : 1;
              raw.lineWidth = effStrokeWidth;
              raw.lineCap = 'round';
              raw.lineJoin = 'round';
              if (el.dash?.length) {
                raw.setLineDash(el.dash);
              }
              raw.stroke();
              raw.restore();
            }}
          />
          {(el.startArrow !== 'none' || el.endArrow !== 'none') && (
            <KonvaShape
              listening={false}
              sceneFunc={(ctx) => {
                const { startAngle, endAngle } = getConnectorEndpointAngles(geom.points);
                const hollowFill = isDark ? '#0F172A' : '#FFFFFF';
                const arrowColor = isConnectorHovered && !isSelected ? selectionColor : strokeColor;
                if (el.startArrow !== 'none') {
                  drawConnectorArrowHead(
                    ctx._context,
                    el.startArrow,
                    geom.start.x,
                    geom.start.y,
                    startAngle,
                    arrowColor,
                    effStrokeWidth,
                    hollowFill
                  );
                }
                if (el.endArrow !== 'none') {
                  drawConnectorArrowHead(
                    ctx._context,
                    el.endArrow,
                    geom.end.x,
                    geom.end.y,
                    endAngle,
                    arrowColor,
                    effStrokeWidth,
                    hollowFill
                  );
                }
              }}
            />
          )}
          {(el.label || isEditingConnector) && (() => {
            const hasCustomLabelBg = Boolean(
              el.labelBackgroundColor && el.labelBackgroundColor !== 'transparent'
            );
            const labelFill = el.labelColor
              ? resolveAdaptiveBoardColor(el.labelColor, isDark)
              : isDark
                ? '#E2E8F0'
                : '#334155';
            const labelFontStyle = `${el.labelItalic ? 'italic ' : ''}${
              el.labelFontWeight === 'bold' ? 'bold' : 'normal'
            }`.trim();
            const labelDecoration = [
              el.labelUnderline ? 'underline' : '',
              el.labelStrikethrough ? 'line-through' : '',
            ]
              .filter(Boolean)
              .join(' ');
            return (
              <Group
                x={Math.round(geom.labelPosition.x)}
                y={Math.round(geom.labelPosition.y)}
                offsetX={dynLabelW / 2}
                offsetY={dynLabelH / 2}
                rotation={labelRotationDeg}
              >
                {hasCustomLabelBg && !isEditingConnector && (
                  <Rect
                    width={dynLabelW}
                    height={dynLabelH}
                    fill={el.labelBackgroundColor}
                    cornerRadius={4}
                  />
                )}
                {!isEditingConnector && el.label && (
                  <KonvaText
                    text={el.label}
                    width={dynLabelW}
                    height={dynLabelH}
                    align="center"
                    verticalAlign="middle"
                    fontSize={labelFontSize}
                    fontStyle={labelFontStyle}
                    textDecoration={labelDecoration}
                    fontFamily={boardFontFamily}
                    fill={labelFill}
                  />
                )}
              </Group>
            );
          })()}
        </Group>
      );
    }

    const commonGroupProps = {
      id: `node-${el.id}`,
      x: el.x,
      y: el.y,
      rotation: el.rotation ?? 0,
      draggable:
        !readOnlyReason &&
        !el.locked &&
        tool === 'select' &&
        !spacePressed &&
        (el.type !== 'table' || (isSelected && selectedTableCell?.elementId !== el.id)),
      onMouseEnter: (e: Konva.KonvaEventObject<MouseEvent>) => {
        const linkUrlOfEl =
          el.type === 'text' || el.type === 'sticky' || el.type === 'shape'
            ? el.linkUrl
            : undefined;
        const hasTextLink = Boolean(linkUrlOfEl);
        if (linkUrlOfEl) {
          const vp = docRef.current.viewport;
          setHoveredLinkTip({
            elementId: el.id,
            x: (el.x + el.width / 2) * vp.zoom + vp.x,
            y: el.y * vp.zoom + vp.y - 8,
            url: linkUrlOfEl,
          });
        }
        if (!readOnlyReason && !el.locked && tool === 'select' && !spacePressed) {
          if (el.type !== 'section' && el.type !== 'path') {
            cancelHoverClear();
            setHoveredElementId(el.id);
          }
          const container = e.target.getStage()?.container();
          if (container && draggingIds.size === 0) {
            const modPressed = e.evt.ctrlKey || e.evt.metaKey;
            container.style.cursor = hasTextLink && modPressed ? 'pointer' : 'move';
          }
        } else if (hasTextLink) {
          const container = e.target.getStage()?.container();
          if (container) container.style.cursor = 'pointer';
        }
      },
      onMouseLeave: (e: Konva.KonvaEventObject<MouseEvent>) => {
        if (
          (el.type === 'text' || el.type === 'sticky' || el.type === 'shape') &&
          el.linkUrl
        ) {
          setHoveredLinkTip(null);
        }
        scheduleHoverClear(el.id);
        const container = e.target.getStage()?.container();
        if (container && draggingIds.size === 0) {
          container.style.cursor = '';
        }
      },
      onClick: (e: Konva.KonvaEventObject<MouseEvent>) => {
        if (e.evt.button !== 0) return;
        e.cancelBubble = true;
        const linkUrlOfEl =
          el.type === 'text' || el.type === 'sticky' || el.type === 'shape'
            ? el.linkUrl
            : undefined;
        if (
          linkUrlOfEl &&
          (e.evt.ctrlKey || e.evt.metaKey) &&
          draggingIds.size === 0
        ) {
          openBoardLinkUrl(linkUrlOfEl);
          return;
        }
        handleSelectElement(el, e.evt.shiftKey);
      },
      onDblClick: (e: Konva.KonvaEventObject<MouseEvent>) => {
        e.cancelBubble = true;
        openTextEditor(el);
      },
      onContextMenu: (e: Konva.KonvaEventObject<PointerEvent>) => openElementContextMenu(el, e),
      onDragStart: () => handleElementDragStart(el),
      onDragMove: (e: Konva.KonvaEventObject<DragEvent>) => handleElementDragMove(el, e),
      onDragEnd: handleElementDragEnd,
      onTransformEnd: (e: Konva.KonvaEventObject<Event>) => handleTransformEnd(el, e),
    };

    if (el.type === 'section') {
      const isEditingTitle = textEdit?.elementId === el.id;
      const labelText = isEditingTitle ? textEdit.value : (el.title || t('common.section'));
      const labelW = Math.max(54, estimateBoardLabelWidth(labelText || t('common.section'), 13) + 14);
      const baseStrokeWidth = el.strokeWidth ?? 1.25;
      const hasBorder = baseStrokeWidth > 0;
      return (
        <React.Fragment key={el.id}>
          {/* 分区主体容器：Transformer 紧贴此主体框，不包含上方外部标题胶囊 */}
          <Group {...commonGroupProps}>
            <Rect
              width={el.width}
              height={el.height}
              fill={isDark ? 'rgba(30, 41, 59, 0.42)' : el.fill}
              stroke={isSelected ? selectionColor : hasBorder ? (isDark ? '#475569' : el.stroke) : 'transparent'}
              strokeWidth={isSelected ? Math.max(1.5, baseStrokeWidth) : baseStrokeWidth}
              dash={hasBorder ? el.dash : undefined}
              cornerRadius={10}
            />
          </Group>
          {/* 分区上方外部独立标题胶囊（编辑时保留原位胶囊，仅隐藏文字由透明输入层无缝接管） */}
          <Group
            x={el.x}
            y={el.y - 36}
            rotation={el.rotation ?? 0}
            onMouseEnter={(e) => {
              if (!readOnlyReason && !el.locked && tool === 'select' && !spacePressed) {
                const container = e.target.getStage()?.container();
                if (container && draggingIds.size === 0) {
                  container.style.cursor = 'pointer';
                }
              }
            }}
            onMouseLeave={(e) => {
              const container = e.target.getStage()?.container();
              if (container && draggingIds.size === 0) {
                container.style.cursor = '';
              }
            }}
            onClick={(e) => {
              if (e.evt.button !== 0) return;
              e.cancelBubble = true;
              handleSelectElement(el, e.evt.shiftKey);
            }}
            onDblClick={(e) => {
              e.cancelBubble = true;
              openTextEditor(el);
            }}
            onContextMenu={(e) => openElementContextMenu(el, e)}
          >
            <Rect
              width={labelW}
              height={28}
              fill={isDark ? '#1E293B' : '#F3F4F6'}
              stroke={isSelected || isEditingTitle ? selectionColor : isDark ? '#475569' : '#CBD5E1'}
              strokeWidth={isSelected || isEditingTitle ? 1.5 : 1}
              cornerRadius={6}
            />
            {!isEditingTitle && (
              <KonvaText
                x={10}
                y={0}
                width={labelW - 20}
                height={28}
                text={labelText}
                fontSize={13}
                fontFamily={boardFontFamily}
                fontStyle="500"
                fill={isDark ? '#E2E8F0' : '#475569'}
                verticalAlign="middle"
              />
            )}
          </Group>
        </React.Fragment>
      );
    }

    if (el.type === 'sticky') {
      const isEditingSticky = textEdit?.elementId === el.id;
      const displayHeight = isEditingSticky
        ? Math.max(el.height, textEdit.height / textEdit.zoom)
        : el.height;
      const isQuote = el.blockType === 'quote';
      const quoteIndent = isQuote ? 12 : 0;
      const stickyFillColor =
        el.linkUrl && isAdaptiveDefaultColor(el.color)
          ? isDark
            ? '#60A5FA'
            : '#3B63D1'
          : el.color;
      return (
        <Group key={el.id} {...commonGroupProps}>
          <Rect
            width={el.width}
            height={displayHeight}
            fill={el.fill}
            cornerRadius={10}
            shadowColor="rgba(15, 23, 42, 0.14)"
            shadowBlur={14}
            shadowOffsetY={4}
            stroke={isSelected || isEditingSticky ? selectionColor : 'rgba(0,0,0,0.06)'}
            strokeWidth={isSelected || isEditingSticky ? 2 : 1}
          />
          {isQuote && (
            <Rect
              x={14}
              y={14}
              width={3}
              height={Math.max(14, displayHeight - 28)}
              fill="rgba(120, 53, 15, 0.45)"
              cornerRadius={2}
              listening={false}
            />
          )}
          {!isEditingSticky && (
            <KonvaShape
              listening={false}
              sceneFunc={(ctx) => {
                drawRichTextOnCanvas(ctx._context, {
                  text: el.text,
                  x: 14 + quoteIndent,
                  y: 14,
                  width: Math.max(12, el.width - 28 - quoteIndent),
                  height: Math.max(12, displayHeight - 28),
                  fontSize: el.fontSize,
                  lineHeight: el.fontSize * 1.45,
                  fontFamily: boardFontFamily,
                  color: stickyFillColor,
                  align: el.align ?? 'left',
                  verticalAlign: 'top',
                  baseStyle: {
                    bold: el.fontWeight === 'bold',
                    italic: Boolean(el.italic),
                    underline: Boolean(el.underline),
                    strikethrough: Boolean(el.strikethrough),
                  },
                  inlineStyles: el.inlineStyles,
                  backgroundColor: el.backgroundColor,
                });
              }}
            />
          )}
        </Group>
      );
    }

    if (el.type === 'text') {
      const isEditingText = textEdit?.elementId === el.id;
      const displayWidth = isEditingText ? textEdit.width / textEdit.zoom : el.width;
      const displayHeight = isEditingText ? textEdit.height / textEdit.zoom : el.height;
      const hasBg = Boolean(el.backgroundColor && el.backgroundColor !== 'transparent');
      const isQuote = el.blockType === 'quote';
      const quoteIndent = isQuote ? 12 : 0;
      const textStartX = 4 + quoteIndent;
      const textAvailW = Math.max(12, displayWidth - 8 - quoteIndent);
      const isBold = el.fontWeight === 'bold';
      const fontStyleStr =
        isBold && el.italic
          ? 'bold italic'
          : isBold
            ? 'bold'
            : el.italic
              ? 'italic'
              : 'normal';
      const decos: string[] = [];
      if (el.underline) decos.push('underline');
      if (el.strikethrough) decos.push('line-through');
      const textDecoration = decos.join(' ');
      const lineH = el.fontSize * 1.4;
      const resolvedFill = resolveAdaptiveBoardColor(el.color, isDark);
      const textFill =
        el.linkUrl && isAdaptiveDefaultColor(el.color)
          ? isDark
            ? '#60A5FA'
            : '#3B63D1'
          : isQuote && isAdaptiveDefaultColor(el.color)
            ? isDark
              ? '#CBD5E1'
              : '#475569'
            : resolvedFill;
      return (
        <Group key={el.id} {...commonGroupProps}>
          <Rect
            name="sedge-text-box"
            width={displayWidth}
            height={displayHeight}
            fill="transparent"
            stroke={isSelected || isEditingText ? selectionColor : 'transparent'}
            strokeWidth={1}
            dash={[4, 4]}
            cornerRadius={4}
          />
          {isQuote && (
            <Rect
              name="sedge-quote-bar"
              x={2}
              y={3}
              width={3}
              height={Math.max(14, displayHeight - 6)}
              fill={isDark ? '#64748B' : '#8E96A4'}
              cornerRadius={2}
            />
          )}
          {!isEditingText && el.inlineStyles && el.inlineStyles.length > 0 ? (
            <KonvaShape
              listening={false}
              sceneFunc={(ctx) => {
                drawRichTextOnCanvas(ctx._context, {
                  text: el.text || '',
                  x: textStartX,
                  y: 3,
                  width: textAvailW,
                  height: Math.max(12, displayHeight - 6),
                  fontSize: el.fontSize,
                  lineHeight: lineH,
                  fontFamily: boardFontFamily,
                  color: textFill,
                  align: el.align,
                  verticalAlign: 'middle',
                  baseStyle: {
                    bold: isBold,
                    italic: Boolean(el.italic),
                    underline: Boolean(el.underline),
                    strikethrough: Boolean(el.strikethrough),
                  },
                  inlineStyles: el.inlineStyles,
                  backgroundColor: hasBg ? el.backgroundColor : undefined,
                });
              }}
            />
          ) : (
            <>
              {!isEditingText && hasBg && el.backgroundColor && (
                <KonvaShape
                  listening={false}
                  sceneFunc={(ctx, shapeNode) => {
                    const nativeCtx = ctx._context;
                    nativeCtx.save();
                    nativeCtx.font = `${isBold ? 'bold ' : ''}${el.italic ? 'italic ' : ''}${el.fontSize}px ${boardFontFamily}`;
                    nativeCtx.fillStyle = el.backgroundColor!;
                    const siblingText = shapeNode.getParent()?.findOne('Text') as
                      | (Konva.Text & { textArr?: Array<{ text: string; width: number }> })
                      | undefined;
                    const renderedLines: Array<{ text: string; width: number }> =
                      siblingText?.textArr && siblingText.textArr.length > 0
                        ? siblingText.textArr
                        : (el.text || '').split('\n').map((t) => ({
                            text: t,
                            width: Math.min(textAvailW, nativeCtx.measureText(t).width),
                          }));
                    const totalTextH = renderedLines.length * lineH;
                    const boxInnerH = Math.max(12, displayHeight - 6);
                    const startY =
                      3 +
                      Math.max(0, (boxInnerH - totalTextH) / 2) +
                      Math.round(el.fontSize * 0.04);
                    renderedLines.forEach((lineObj, idx) => {
                      if (!lineObj.text) return;
                      const lw = Math.min(textAvailW, lineObj.width);
                      if (lw <= 0) return;
                      const padX = 2;
                      const lx =
                        el.align === 'center'
                          ? textStartX + (textAvailW - lw) / 2 - padX
                          : el.align === 'right'
                            ? textStartX + textAvailW - lw - padX
                            : textStartX - padX;
                      const ly = startY + idx * lineH;
                      const lh = Math.max(el.fontSize + 2, lineH - 1);
                      const rw = lw + padX * 2;
                      const r = Math.min(3, lh / 4);
                      nativeCtx.beginPath();
                      nativeCtx.moveTo(lx + r, ly);
                      nativeCtx.lineTo(lx + rw - r, ly);
                      nativeCtx.quadraticCurveTo(lx + rw, ly, lx + rw, ly + r);
                      nativeCtx.lineTo(lx + rw, ly + lh - r);
                      nativeCtx.quadraticCurveTo(lx + rw, ly + lh, lx + rw - r, ly + lh);
                      nativeCtx.lineTo(lx + r, ly + lh);
                      nativeCtx.quadraticCurveTo(lx, ly + lh, lx, ly + lh - r);
                      nativeCtx.lineTo(lx, ly + r);
                      nativeCtx.quadraticCurveTo(lx, ly, lx + r, ly);
                      nativeCtx.closePath();
                      nativeCtx.fill();
                    });
                    nativeCtx.restore();
                  }}
                />
              )}
              {!isEditingText && (
                <KonvaText
                  name={isAdaptiveDefaultColor(el.color) ? 'sedge-adaptive-text' : undefined}
                  x={textStartX}
                  y={3 + Math.round(el.fontSize * 0.08)}
                  width={textAvailW}
                  height={Math.max(12, displayHeight - 6)}
                  text={el.text}
                  fontSize={el.fontSize}
                  fontFamily={boardFontFamily}
                  fontStyle={fontStyleStr}
                  textDecoration={textDecoration}
                  fill={textFill}
                  align={el.align}
                  verticalAlign="middle"
                  wrap="char"
                  lineHeight={1.4}
                />
              )}
            </>
          )}
        </Group>
      );
    }

    if (el.type === 'image') {
      return (
        <Group key={el.id} {...commonGroupProps}>
          <BoardImageNode
            element={el}
            resolveAssetUrl={resolveAssetUrl}
            isDark={isDark}
            onNaturalSizeLoaded={handleImageNaturalSizeLoaded}
          />
          {isSelected && (
            <Rect
              width={el.width}
              height={el.height}
              stroke={selectionColor}
              strokeWidth={2}
              cornerRadius={8}
              listening={false}
            />
          )}
        </Group>
      );
    }

    if (el.type === 'mermaid') {
      return (
        <Group key={el.id} {...commonGroupProps}>
          <BoardMermaidNode element={el} isDark={isDark} fontFamily={boardFontFamily} />
          {isSelected && (
            <Rect
              width={el.width}
              height={el.height}
              stroke={selectionColor}
              strokeWidth={1.5}
              cornerRadius={6}
              listening={false}
            />
          )}
        </Group>
      );
    }

    if (el.type === 'table') {
      const isEditingTableTitle =
        textEdit?.elementType === 'table' &&
        textEdit.elementId === el.id &&
        Boolean(textEdit.tableTitle);
      const tableTitleText = isEditingTableTitle ? textEdit!.value : (el.title || t('common.table'));
      const tableLabelW = Math.max(46, estimateBoardLabelWidth(tableTitleText || t('common.table'), 12) + 16);
      const editingCellCoord =
        textEdit?.elementType === 'table' &&
        textEdit.elementId === el.id &&
        !textEdit.tableTitle
          ? (textEdit.tableCell ?? null)
          : null;
      let editingLiveRowResize: { readonly rowIndex: number; readonly height: number } | null = null;
      if (editingCellCoord && textEdit) {
        const spanRect = getTableCellSpanRect(el, editingCellCoord.row, editingCellCoord.col);
        const editWorldH = Math.ceil(textEdit.height / Math.max(0.1, textEdit.zoom));
        if (editWorldH > spanRect.height) {
          const cellData = el.cells[editingCellCoord.row]?.[editingCellCoord.col];
          const rSpan = Math.max(
            1,
            Math.min(el.rowHeights.length - spanRect.row, cellData?.rowSpan ?? 1)
          );
          const targetRow = spanRect.row + rSpan - 1;
          const targetRowH = el.rowHeights[targetRow] ?? 40;
          editingLiveRowResize = {
            rowIndex: targetRow,
            height: targetRowH + (editWorldH - spanRect.height),
          };
        }
      }
      return (
        <React.Fragment key={el.id}>
          <Group {...commonGroupProps}>
            <BoardTableNode
              element={el}
              isDark={isDark}
              fontFamily={boardFontFamily}
              selectionColor={selectionColor}
              isSelected={isSelected}
              selectedRange={
                selectedTableCell?.elementId === el.id
                  ? {
                      startRow: selectedTableCell.startRow,
                      startCol: selectedTableCell.startCol,
                      endRow: selectedTableCell.endRow,
                      endCol: selectedTableCell.endCol,
                    }
                  : null
              }
              editingCell={editingCellCoord}
              externalLiveRowResize={editingLiveRowResize}
              readOnly={Boolean(readOnlyReason || el.locked)}
              onSelectTableOnly={(shiftKey) => {
                handleSelectElement(el, shiftKey);
                setSelectedTableCell(null);
              }}
              onSelectRange={(range, shiftKey) => {
                handleSelectElement(el, shiftKey);
                setSelectedTableCell({ elementId: el.id, ...range });
              }}
              onEditCell={(row, col) => openTableCellEditor(el, row, col)}
              onBodyTransformEnd={(e) => handleTransformEnd(el, e)}
              onInsertRow={(atIndex) => {
                const col =
                  selectedTableCell?.elementId === el.id ? selectedTableCell.startCol : 0;
                mutateTable(el.id, t('history.insertTableRow'), (cur) => insertTableRow(cur, atIndex), {
                  startRow: atIndex,
                  startCol: col,
                  endRow: atIndex,
                  endCol: col,
                });
              }}
              onInsertCol={(atIndex) => {
                const row =
                  selectedTableCell?.elementId === el.id ? selectedTableCell.startRow : 0;
                mutateTable(el.id, t('history.insertTableCol'), (cur) => insertTableCol(cur, atIndex), {
                  startRow: row,
                  startCol: atIndex,
                  endRow: row,
                  endCol: atIndex,
                });
              }}
              onResizeCol={(colIdx, nextW) =>
                mutateTable(el.id, t('history.resizeTableCol'), (cur) => resizeTableCol(cur, colIdx, nextW))
              }
              onResizeRow={(rowIdx, nextH) =>
                mutateTable(el.id, t('history.resizeTableRow'), (cur) => resizeTableRow(cur, rowIdx, nextH))
              }
              onMoveCol={(fromCol, toCol) =>
                mutateTable(el.id, t('history.moveTableCol'), (cur) => moveTableCol(cur, fromCol, toCol), {
                  startRow: 0,
                  startCol: toCol,
                  endRow: el.rowHeights.length - 1,
                  endCol: toCol,
                })
              }
              onMoveRow={(fromRow, toRow) =>
                mutateTable(el.id, t('history.moveTableRow'), (cur) => moveTableRow(cur, fromRow, toRow), {
                  startRow: toRow,
                  startCol: 0,
                  endRow: toRow,
                  endCol: el.colWidths.length - 1,
                })
              }
            />
          </Group>
          {/* 表格上方外部独立标题胶囊（同分区胶囊实现：不计入 Transformer 包围盒，双击可编辑） */}
          {el.showTitle && (
            <Group
              x={el.x}
              y={el.y - 40}
              onMouseEnter={(e) => {
                if (!readOnlyReason && !el.locked && tool === 'select' && !spacePressed) {
                  const container = e.target.getStage()?.container();
                  if (container && draggingIds.size === 0) {
                    container.style.cursor = 'pointer';
                  }
                }
              }}
              onMouseLeave={(e) => {
                const container = e.target.getStage()?.container();
                if (container && draggingIds.size === 0) {
                  container.style.cursor = '';
                }
              }}
              onClick={(e) => {
                if (e.evt.button !== 0) return;
                e.cancelBubble = true;
                handleSelectElement(el, e.evt.shiftKey);
                setSelectedTableCell(null);
              }}
              onDblClick={(e) => {
                e.cancelBubble = true;
                openTableTitleEditor(el);
              }}
              onContextMenu={(e) => openElementContextMenu(el, e)}
            >
              <Rect
                width={tableLabelW}
                height={24}
                fill={isDark ? '#1E293B' : '#F3F4F6'}
                stroke={
                  isSelected || isEditingTableTitle
                    ? selectionColor
                    : isDark
                      ? '#475569'
                      : '#CBD5E1'
                }
                strokeWidth={isSelected || isEditingTableTitle ? 1.25 : 1}
                cornerRadius={6}
              />
              {!isEditingTableTitle && (
                <KonvaText
                  x={8}
                  y={0}
                  width={tableLabelW - 16}
                  height={24}
                  text={tableTitleText}
                  fontSize={12}
                  fontFamily={boardFontFamily}
                  fontStyle="500"
                  fill={isDark ? '#E2E8F0' : '#475569'}
                  verticalAlign="middle"
                />
              )}
            </Group>
          )}
        </React.Fragment>
      );
    }

    if (el.type === 'mindmap') {
      return (
        <Group key={el.id} {...commonGroupProps}>
          <BoardMindmapNode
            element={el}
            isDark={isDark}
            fontFamily={boardFontFamily}
            selectionColor={selectionColor}
            isSelected={isSelected}
            selectedNodeId={
              selectedMindmapNode?.elementId === el.id ? selectedMindmapNode.nodeId : null
            }
            editingNodeId={
              textEdit?.elementId === el.id && textEdit.elementType === 'mindmap'
                ? (textEdit.mindmapNodeId ?? null)
                : null
            }
            readOnly={Boolean(readOnlyReason || el.locked)}
            onSelectNode={(nodeId, shiftKey) => {
              if (shiftKey) {
                handleSelectElement(el, true);
              } else {
                setSelectedIds([el.id]);
                setSelectedMindmapNode({ elementId: el.id, nodeId });
              }
            }}
            onEditNode={(nodeId) => {
              setSelectedIds([el.id]);
              setSelectedMindmapNode({ elementId: el.id, nodeId });
              openMindmapNodeEditor(el, nodeId);
            }}
            onAddChild={(nodeId) => handleAddMindmapChild(el.id, nodeId)}
            onToggleCollapse={(nodeId) => handleToggleMindmapCollapse(el.id, nodeId)}
          />
        </Group>
      );
    }

    if (el.type === 'doc-ref') {
      return (
        <Group key={el.id} {...commonGroupProps}>
          <Rect
            width={el.width}
            height={el.height}
            fill={isDark ? '#1E293B' : '#FFFFFF'}
            stroke={isSelected ? selectionColor : isDark ? '#334155' : '#E2E8F0'}
            strokeWidth={isSelected ? 2 : 1.25}
            cornerRadius={10}
            shadowColor="rgba(15, 23, 42, 0.08)"
            shadowBlur={10}
            shadowOffsetY={2}
          />
          <Rect x={12} y={12} width={28} height={28} fill="#DBEAFE" cornerRadius={6} />
          <KonvaText x={19} y={18} text="↗" fontSize={14} fontFamily={boardFontFamily} fill={selectionColor} fontStyle="bold" />
          <KonvaText
            x={48}
            y={13}
            width={el.width - 60}
            text={el.title}
            fontSize={14}
            fontFamily={boardFontFamily}
            fontStyle="600"
            fill={isDark ? '#F1F5F9' : '#0F172A'}
            ellipsis
            wrap="none"
          />
          <KonvaText
            x={48}
            y={32}
            width={el.width - 60}
            text={el.targetPath}
            fontSize={12}
            fontFamily={boardFontFamily}
            fill={isDark ? '#94A3B8' : '#64748B'}
            ellipsis
            wrap="none"
          />
          {el.summary && (
            <KonvaText
              x={14}
              y={50}
              width={el.width - 28}
              height={Math.max(16, el.height - 74)}
              text={el.summary}
              fontSize={12}
              fontFamily={boardFontFamily}
              lineHeight={1.35}
              fill={isDark ? '#CBD5E1' : '#475569'}
              ellipsis
            />
          )}
          <KonvaText
            x={14}
            y={el.height - 22}
            text={t('placeholders.doubleClickOpenDoc')}
            fontSize={12}
            fontFamily={boardFontFamily}
            fill="#3B82F6"
          />
        </Group>
      );
    }

    if (el.type === 'path') {
      return (
        <Group key={el.id} {...commonGroupProps}>
          <Line
            name={
              el.mode === 'pen' && isAdaptiveDefaultColor(el.stroke)
                ? 'sedge-adaptive-stroke'
                : undefined
            }
            points={el.points}
            stroke={
              el.mode === 'pen'
                ? resolveAdaptiveBoardColor(el.stroke, isDark)
                : el.stroke
            }
            strokeWidth={el.strokeWidth}
            opacity={el.opacity}
            tension={0.4}
            lineCap="round"
            lineJoin="round"
            hitStrokeWidth={Math.max(14, el.strokeWidth + 10)}
          />
          {isSelected && (
            <Rect
              width={el.width}
              height={el.height}
              fill="rgba(0, 0, 0, 0)"
              stroke={selectionColor}
              strokeWidth={1 / doc.viewport.zoom}
              dash={[4 / doc.viewport.zoom, 3 / doc.viewport.zoom]}
            />
          )}
        </Group>
      );
    }

    // shape
    const isEditingShape = textEdit?.elementId === el.id;
    const shapeStroke = isSelected || isEditingShape ? selectionColor : el.stroke;
    const shapeStrokeWidth = isSelected || isEditingShape ? 2.2 : el.strokeWidth;
    return (
      <Group key={el.id} {...commonGroupProps}>
        {renderShapeGeometry({
          shape: el.shape,
          width: el.width,
          height: el.height,
          fill: el.fill,
          stroke: shapeStroke,
          strokeWidth: shapeStrokeWidth,
          dash: el.dash,
          tailTip: el.tailTip,
          ringInnerRatio: el.ringInnerRatio,
        })}
        {!isEditingShape && (() => {
          const def = getShapeDefinition(el.shape);
          if (def.disableText) return null;
          const geom = def.buildGeometry(el.width, el.height, {
            tailTip: el.tailTip,
            ringInnerRatio: el.ringInnerRatio,
          });
          const pad =
            el.tailTip && isCalloutShape(el.shape)
              ? { top: 8, right: 12, bottom: 8, left: 12 }
              : def.getTextPadding(el.width, el.height);
          const isQuote = el.blockType === 'quote';
          const quoteIndent = isQuote ? 12 : 0;
          const shapeTextColor =
            el.linkUrl && isAdaptiveDefaultColor(el.color)
              ? isDark
                ? '#60A5FA'
                : '#3B63D1'
              : el.color;
          const shapeAlign = el.align ?? 'center';
          if (geom.externalBottomLabel) {
            const labelW = Math.max(el.width, 120);
            const lx = (el.width - labelW) / 2;
            const ly = Math.round(geom.externalLabelY ?? el.height + 6);
            return (
              <KonvaShape
                listening={false}
                sceneFunc={(ctx) => {
                  drawRichTextOnCanvas(ctx._context, {
                    text: el.text,
                    x: lx + quoteIndent,
                    y: ly,
                    width: Math.max(12, labelW - quoteIndent),
                    height: Math.max(20, el.fontSize * 1.6),
                    fontSize: el.fontSize,
                    lineHeight: el.fontSize * 1.35,
                    fontFamily: boardFontFamily,
                    color: shapeTextColor,
                    align: shapeAlign,
                    verticalAlign: 'top',
                    baseStyle: {
                      bold: el.fontWeight === 'bold',
                      italic: Boolean(el.italic),
                      underline: Boolean(el.underline),
                      strikethrough: Boolean(el.strikethrough),
                    },
                    inlineStyles: el.inlineStyles,
                    backgroundColor: el.backgroundColor,
                  });
                }}
              />
            );
          }
          return (
            <>
              {isQuote && (
                <Rect
                  x={pad.left}
                  y={pad.top}
                  width={3}
                  height={Math.max(14, el.height - pad.top - pad.bottom)}
                  fill={isDark ? '#64748B' : '#8E96A4'}
                  cornerRadius={2}
                  listening={false}
                />
              )}
              <KonvaShape
                listening={false}
                sceneFunc={(ctx) => {
                  drawRichTextOnCanvas(ctx._context, {
                    text: el.text,
                    x: pad.left + quoteIndent,
                    y: pad.top,
                    width: Math.max(12, el.width - pad.left - pad.right - quoteIndent),
                    height: Math.max(16, el.height - pad.top - pad.bottom),
                    fontSize: el.fontSize,
                    lineHeight: el.fontSize * 1.35,
                    fontFamily: boardFontFamily,
                    color: shapeTextColor,
                    align: shapeAlign,
                    verticalAlign: 'middle',
                    baseStyle: {
                      bold: el.fontWeight === 'bold',
                      italic: Boolean(el.italic),
                      underline: Boolean(el.underline),
                      strikethrough: Boolean(el.strikethrough),
                    },
                    inlineStyles: el.inlineStyles,
                    backgroundColor: el.backgroundColor,
                  });
                }}
              />
            </>
          );
        })()}
      </Group>
    );
  };

  // 共享图形几何渲染：正式图元与拉框实时预览完全复用统一注册表，确保与 SVG 导出像素级一致
  function renderShapeGeometry(params: {
    shape: BoardShapeVariant;
    width: number;
    height: number;
    fill: string;
    stroke: string;
    strokeWidth: number;
    dash?: number[];
    tailTip?: BoardPoint;
    ringInnerRatio?: number;
  }) {
    const { shape, width, height, fill, stroke, strokeWidth, dash, tailTip, ringInnerRatio } = params;
    const def = getShapeDefinition(shape);
    const geom = def.buildGeometry(Math.max(4, width), Math.max(4, height), {
      tailTip,
      ringInnerRatio,
    });

    return (
      <KonvaShape
        width={width}
        height={height}
        fill={fill}
        stroke={stroke}
        strokeWidth={strokeWidth}
        dash={dash}
        shadowColor={shape === 'rect' || shape === 'rounded-rect' || shape === 'pill' ? 'rgba(15, 23, 42, 0.06)' : undefined}
        shadowBlur={shape === 'rect' || shape === 'rounded-rect' || shape === 'pill' ? 8 : 0}
        shadowOffsetY={shape === 'rect' || shape === 'rounded-rect' || shape === 'pill' ? 2 : 0}
        sceneFunc={(ctx, konvaShape) => {
          const nativeCtx = ctx._context;
          nativeCtx.lineJoin = 'round';
          nativeCtx.lineCap = 'round';
          for (const d of geom.fillPaths) {
            const p = getCachedPath2D(d);
            if (fill && fill !== 'transparent') {
              nativeCtx.fillStyle = fill;
              nativeCtx.fill(p);
            }
            if (strokeWidth > 0 && stroke && stroke !== 'transparent') {
              nativeCtx.strokeStyle = stroke;
              nativeCtx.lineWidth = strokeWidth;
              nativeCtx.setLineDash(dash ?? []);
              nativeCtx.stroke(p);
            }
          }
          if (geom.strokePaths?.length && strokeWidth > 0 && stroke && stroke !== 'transparent') {
            nativeCtx.strokeStyle = stroke;
            nativeCtx.lineWidth = strokeWidth;
            nativeCtx.setLineDash(dash ?? []);
            for (const d of geom.strokePaths) {
              nativeCtx.stroke(getCachedPath2D(d));
            }
          }
          if (geom.dashedStrokePaths?.length && strokeWidth > 0 && stroke && stroke !== 'transparent') {
            nativeCtx.strokeStyle = stroke;
            nativeCtx.lineWidth = strokeWidth;
            nativeCtx.setLineDash([5, 5]);
            for (const d of geom.dashedStrokePaths) {
              nativeCtx.stroke(getCachedPath2D(d));
            }
          }
          if (geom.solidPaths?.length && stroke && stroke !== 'transparent') {
            nativeCtx.fillStyle = stroke;
            for (const d of geom.solidPaths) {
              nativeCtx.fill(getCachedPath2D(d));
            }
          }
          nativeCtx.setLineDash([]);
          // 通知 Konva 命中检测绘制外轮廓
          ctx.beginPath();
          ctx.rect(0, 0, Math.max(4, width), Math.max(4, height));
          ctx.closePath();
          void konvaShape;
        }}
        hitFunc={(ctx, konvaShape) => {
          const nativeCtx = ctx._context;
          nativeCtx.beginPath();
          nativeCtx.rect(0, 0, Math.max(4, width), Math.max(4, height));
          nativeCtx.closePath();
          ctx.fillStrokeShape(konvaShape);
        }}
      />
    );
  }

  // 使用 historyTick 触发按钮禁用态同步
  void historyTick;

  return (
    <div
      ref={containerRef}
      data-sedge-board-dropzone="true"
      onDragOver={(e) => e.preventDefault()}
      onDrop={(e) => void handleDropFile(e)}
      className="relative flex h-full w-full flex-1 overflow-hidden bg-[var(--bg-app)] select-none"
      style={{
        cursor:
          spacePressed || tool === 'pan'
            ? 'grab'
            : formatPainter
              ? 'copy'
              : tool === 'select'
                ? 'default'
                : 'crosshair',
      }}
    >
      {/* 格式刷激活状态提示胶囊 */}
      {formatPainter && !readOnlyReason && (
        <div
          onMouseDown={(e) => e.stopPropagation()}
          className="absolute top-3 left-1/2 z-[var(--z-toolbar)] flex max-w-[calc(100%-24px)] -translate-x-1/2 items-center gap-2 rounded-full border border-[var(--accent)]/35 bg-[var(--bg-elevated)]/95 px-3.5 py-1.5 text-[12px] text-[var(--fg-primary)] shadow-[var(--shadow-md)] backdrop-blur-md"
        >
          <Paintbrush className="h-3.5 w-3.5 shrink-0 text-[var(--accent)]" />
          <span className="truncate">
            {formatPainter.mode === 'continuous'
              ? t('toolbar.formatPainterContinuousBanner')
              : t('toolbar.formatPainterBanner')}
          </span>
          <button
            type="button"
            onClick={() => setFormatPainter(null)}
            className="ml-1 shrink-0 whitespace-nowrap rounded-full bg-[var(--bg-hover)] px-2 py-0.5 text-[11px] font-medium text-[var(--fg-secondary)] transition-colors hover:text-[var(--fg-primary)] cursor-pointer"
          >
            {t('common.exitEsc')}
          </button>
        </div>
      )}

      {/* 向前兼容只读保护提示条（宿主锁定由顶部状态栏已锁定徽章承接，不重复弹出） */}
      {parseReadOnlyReason && (
        <div className="absolute top-3 left-1/2 z-[var(--z-toolbar)] flex -translate-x-1/2 items-center gap-2 rounded-[var(--radius-md)] border border-[var(--warning-border)] bg-[var(--warning-soft)] px-3.5 py-1.5 text-[length:var(--text-xs)] text-[var(--fg-primary)] backdrop-blur-md">
          <Lock className="h-3.5 w-3.5 text-[var(--warning)]" />
          <span>{parseReadOnlyReason}</span>
        </div>
      )}

      {/* 选中对象上方悬浮上下文工具条（拖拽/框选/新建过程中自动隐藏） */}
      {!readOnlyReason &&
        selectedElements.length > 0 &&
        draggingIds.size === 0 &&
        !rotateIndicator &&
        !marquee &&
        !draftCreate && (
          <BoardSelectionBar
            selectedElements={
              textEdit &&
              selectedElements.length === 1 &&
              selectedElements[0]?.id === textEdit.elementId &&
              (selectedElements[0]?.type === 'text' ||
                selectedElements[0]?.type === 'sticky' ||
                selectedElements[0]?.type === 'shape')
                ? [
                    {
                      ...selectedElements[0],
                      text: textEdit.value,
                      inlineStyles: textEdit.inlineStyles,
                    },
                  ]
                : textEdit &&
                    textEdit.elementType === 'mindmap' &&
                    textEdit.mindmapNodeId &&
                    selectedElements.length === 1 &&
                    selectedElements[0]?.id === textEdit.elementId &&
                    selectedElements[0]?.type === 'mindmap'
                  ? [
                      {
                        ...selectedElements[0],
                        root: updateMindmapNodeProps(
                          selectedElements[0].root,
                          textEdit.mindmapNodeId,
                          { text: textEdit.value, inlineStyles: textEdit.inlineStyles }
                        ),
                      },
                    ]
                  : textEdit &&
                      textEdit.elementType === 'table' &&
                      textEdit.tableCell &&
                      selectedElements.length === 1 &&
                      selectedElements[0]?.id === textEdit.elementId &&
                      selectedElements[0]?.type === 'table'
                    ? [
                        updateTableCell(
                          selectedElements[0],
                          textEdit.tableCell.row,
                          textEdit.tableCell.col,
                          { text: textEdit.value, inlineStyles: textEdit.inlineStyles }
                        ),
                      ]
                    : selectedElements
            }
            anchorRect={selectionAnchorRect}
            containerWidth={stageSize.width}
            containerHeight={stageSize.height}
            isDark={isDark}
            onUpdateElements={handleUpdateSelectedElements}
            openLinkToken={openLinkToken}
            activeTextLineRange={
              textEdit &&
              (textEdit.elementType === 'text' ||
                textEdit.elementType === 'sticky' ||
                textEdit.elementType === 'shape' ||
                textEdit.elementType === 'mindmap' ||
                textEdit.elementType === 'table')
                ? textEditLineRange
                : null
            }
            activeTextSelection={
              textEdit &&
              (textEdit.elementType === 'text' ||
                textEdit.elementType === 'sticky' ||
                textEdit.elementType === 'shape' ||
                textEdit.elementType === 'mindmap' ||
                textEdit.elementType === 'table')
                ? textEditSelection
                : null
            }
            onToggleInlineTextStyle={handleToggleInlineTextStyle}
            isEditingText={Boolean(
              textEdit &&
                !textEdit.tableTitle &&
                (textEdit.elementType === 'text' ||
                  textEdit.elementType === 'sticky' ||
                  textEdit.elementType === 'shape' ||
                  textEdit.elementType === 'mindmap' ||
                  textEdit.elementType === 'table')
            )}
            onAlign={handleAlignSelected}
            onDistribute={handleDistributeSelected}
            onReorderZ={handleReorderZ}
            onToggleLock={handleToggleLock}
            onDuplicate={handleDuplicateSelected}
            canFormatPaint={canFormatPaintSelected}
            formatPainterMode={formatPainter?.mode ?? 'off'}
            onStartFormatPainter={handleStartFormatPainter}
            onStopFormatPainter={handleStopFormatPainter}
            onGroup={handleGroupSelected}
            onUngroup={handleUngroupSelected}
            onDelete={handleDeleteSelected}
            onRotate90={handleRotateSelected90}
            onEditMermaid={
              selectedElements.length === 1 && selectedElements[0]?.type === 'mermaid'
                ? () => openEditMermaidModal(selectedElements[0] as BoardMermaidElement)
                : undefined
            }
            selectedMindmapNodeId={
              selectedElements.length === 1 && selectedElements[0]?.type === 'mindmap'
                ? (selectedMindmapNode?.elementId === selectedElements[0].id
                    ? selectedMindmapNode.nodeId
                    : selectedElements[0].root.id)
                : null
            }
            onUpdateMindmapNode={
              selectedElements.length === 1 && selectedElements[0]?.type === 'mindmap'
                ? (patch) => {
                    const mm = selectedElements[0] as BoardMindmapElement;
                    const nodeId =
                      selectedMindmapNode?.elementId === mm.id
                        ? selectedMindmapNode.nodeId
                        : mm.root.id;
                    handleUpdateMindmapNode(mm.id, nodeId, patch);
                  }
                : undefined
            }
            onChangeMindmapLayout={
              selectedElements.length === 1 && selectedElements[0]?.type === 'mindmap'
                ? (nextLayout) => handleChangeMindmapLayout(selectedElements[0]!.id, nextLayout)
                : undefined
            }
            onAddMindmapChild={
              selectedElements.length === 1 && selectedElements[0]?.type === 'mindmap'
                ? () => {
                    const mm = selectedElements[0] as BoardMindmapElement;
                    const nodeId =
                      selectedMindmapNode?.elementId === mm.id
                        ? selectedMindmapNode.nodeId
                        : mm.root.id;
                    handleAddMindmapChild(mm.id, nodeId);
                  }
                : undefined
            }
            onAddMindmapSibling={
              selectedElements.length === 1 && selectedElements[0]?.type === 'mindmap'
                ? () => {
                    const mm = selectedElements[0] as BoardMindmapElement;
                    const nodeId =
                      selectedMindmapNode?.elementId === mm.id
                        ? selectedMindmapNode.nodeId
                        : mm.root.id;
                    handleAddMindmapSibling(mm.id, nodeId);
                  }
                : undefined
            }
            onDeleteMindmapNode={
              selectedElements.length === 1 && selectedElements[0]?.type === 'mindmap'
                ? () => {
                    const mm = selectedElements[0] as BoardMindmapElement;
                    const nodeId =
                      selectedMindmapNode?.elementId === mm.id
                        ? selectedMindmapNode.nodeId
                        : mm.root.id;
                    handleDeleteMindmapNode(mm.id, nodeId);
                  }
                : undefined
            }
            selectedTableCell={
              selectedElements.length === 1 && selectedElements[0]?.type === 'table'
                ? selectedTableCell?.elementId === selectedElements[0].id
                  ? { row: selectedTableCell.startRow, col: selectedTableCell.startCol }
                  : { row: 0, col: 0 }
                : null
            }
            selectedTableRange={
              selectedElements.length === 1 &&
              selectedElements[0]?.type === 'table' &&
              selectedTableCell?.elementId === selectedElements[0].id
                ? {
                    startRow: selectedTableCell.startRow,
                    startCol: selectedTableCell.startCol,
                    endRow: selectedTableCell.endRow,
                    endCol: selectedTableCell.endCol,
                  }
                : null
            }
            onEditConnectorLabel={
              selectedElements.length === 1 && selectedElements[0]?.type === 'connector'
                ? () => openTextEditor(selectedElements[0]!)
                : undefined
            }
            onToggleTableTitle={
              selectedElements.length === 1 && selectedElements[0]?.type === 'table'
                ? () => {
                    const tbl = selectedElements[0] as BoardTableElement;
                    const nextShow = !tbl.showTitle;
                    mutateTable(tbl.id, nextShow ? t('history.showTableTitle') : t('history.hideTableTitle'), (cur) => ({
                      ...cur,
                      showTitle: nextShow,
                      title: nextShow ? (cur.title || t('common.table')) : cur.title,
                    }));
                  }
                : undefined
            }
            onMergeTableCells={
              selectedElements.length === 1 &&
              selectedElements[0]?.type === 'table' &&
              selectedTableCell?.elementId === selectedElements[0].id
                ? () => {
                    const tbl = selectedElements[0] as BoardTableElement;
                    const res = mergeTableCells(tbl, selectedTableCell);
                    mutateTable(tbl.id, t('history.mergeCells'), () => res.table, res.mergedRange);
                  }
                : undefined
            }
            onSplitTableCells={
              selectedElements.length === 1 &&
              selectedElements[0]?.type === 'table' &&
              selectedTableCell?.elementId === selectedElements[0].id
                ? () => {
                    const tbl = selectedElements[0] as BoardTableElement;
                    const res = splitTableCells(tbl, selectedTableCell);
                    mutateTable(tbl.id, t('history.splitCells'), () => res.table, res.splitRange);
                  }
                : undefined
            }
            onUpdateTableCell={
              selectedElements.length === 1 && selectedElements[0]?.type === 'table'
                ? (patch) => {
                    const tbl = selectedElements[0] as BoardTableElement;
                    const isEditingThisCell =
                      textEdit?.elementType === 'table' && textEdit.elementId === tbl.id;
                    if (!isEditingThisCell && selectedTableCell?.elementId !== tbl.id) {
                      // 表格对象态：批量应用到整表所有单元格
                      mutateTable(tbl.id, t('history.batchUpdateTableStyle'), (cur) =>
                        updateTableCellRange(
                          cur,
                          {
                            startRow: 0,
                            startCol: 0,
                            endRow: cur.rowHeights.length - 1,
                            endCol: cur.colWidths.length - 1,
                          },
                          patch
                        )
                      );
                      return;
                    }
                    const activeSel =
                      selectedTableCell?.elementId === tbl.id
                        ? selectedTableCell
                        : { startRow: 0, startCol: 0, endRow: 0, endCol: 0 };
                    const isMultiRange =
                      !isEditingThisCell &&
                      (activeSel.endRow > activeSel.startRow ||
                        activeSel.endCol > activeSel.startCol);
                    if (isMultiRange) {
                      mutateTable(tbl.id, t('history.batchUpdateCellStyle'), (cur) =>
                        updateTableCellRange(cur, activeSel, patch)
                      );
                    } else {
                      handleUpdateTableCell(tbl.id, activeSel.startRow, activeSel.startCol, patch);
                    }
                  }
                : undefined
            }
            onInsertTableRow={
              selectedElements.length === 1 && selectedElements[0]?.type === 'table'
                ? (position) => {
                    const tbl = selectedElements[0] as BoardTableElement;
                    const r =
                      selectedTableCell?.elementId === tbl.id ? selectedTableCell.startRow : 0;
                    const c =
                      selectedTableCell?.elementId === tbl.id ? selectedTableCell.startCol : 0;
                    const at = position === 'above' ? r : r + 1;
                    mutateTable(tbl.id, t('history.insertTableRow'), (cur) => insertTableRow(cur, at), {
                      startRow: at,
                      startCol: c,
                      endRow: at,
                      endCol: c,
                    });
                  }
                : undefined
            }
            onDeleteTableRow={
              selectedElements.length === 1 && selectedElements[0]?.type === 'table'
                ? () => {
                    const tbl = selectedElements[0] as BoardTableElement;
                    const r =
                      selectedTableCell?.elementId === tbl.id ? selectedTableCell.startRow : 0;
                    const c =
                      selectedTableCell?.elementId === tbl.id ? selectedTableCell.startCol : 0;
                    const nextR = Math.max(0, Math.min(tbl.rowHeights.length - 2, r));
                    mutateTable(tbl.id, t('history.deleteTableRow'), (cur) => deleteTableRow(cur, r), {
                      startRow: nextR,
                      startCol: c,
                      endRow: nextR,
                      endCol: c,
                    });
                  }
                : undefined
            }
            onInsertTableCol={
              selectedElements.length === 1 && selectedElements[0]?.type === 'table'
                ? (position) => {
                    const tbl = selectedElements[0] as BoardTableElement;
                    const r =
                      selectedTableCell?.elementId === tbl.id ? selectedTableCell.startRow : 0;
                    const c =
                      selectedTableCell?.elementId === tbl.id ? selectedTableCell.startCol : 0;
                    const at = position === 'left' ? c : c + 1;
                    mutateTable(tbl.id, t('history.insertTableCol'), (cur) => insertTableCol(cur, at), {
                      startRow: r,
                      startCol: at,
                      endRow: r,
                      endCol: at,
                    });
                  }
                : undefined
            }
            onDeleteTableCol={
              selectedElements.length === 1 && selectedElements[0]?.type === 'table'
                ? () => {
                    const tbl = selectedElements[0] as BoardTableElement;
                    const r =
                      selectedTableCell?.elementId === tbl.id ? selectedTableCell.startRow : 0;
                    const c =
                      selectedTableCell?.elementId === tbl.id ? selectedTableCell.startCol : 0;
                    const nextC = Math.max(0, Math.min(tbl.colWidths.length - 2, c));
                    mutateTable(tbl.id, t('history.deleteTableCol'), (cur) => deleteTableCol(cur, c), {
                      startRow: r,
                      startCol: nextC,
                      endRow: r,
                      endCol: nextC,
                    });
                  }
                : undefined
            }
            onConvertToDoc={onCreateDocument ? () => void handleConvertSelectedToDoc() : undefined}
          />
        )}

      {/* 拖拽角落旋转时的实时角度提示胶囊 */}
      {rotateIndicator && (
        <div
          style={{
            left: `${Math.max(8, Math.min(rotateIndicator.x, stageSize.width - 56))}px`,
            top: `${Math.max(8, Math.min(rotateIndicator.y, stageSize.height - 30))}px`,
          }}
          className="pointer-events-none absolute z-30 rounded-md border border-[var(--border-default)] bg-[var(--bg-elevated)] px-2 py-0.5 font-[family-name:var(--font-ui)] text-[11px] font-medium tabular-nums text-[var(--fg-primary)] shadow-[var(--shadow-md)]"
        >
          {rotateIndicator.angle}°
        </div>
      )}

      {/* 右上角撤销/重做与导出菜单（宿主顶部状态栏接管时隐藏） */}
      {!hideTopRightToolbar && (
        <div className="absolute top-3 right-3 z-20 flex items-center gap-0.5 rounded-xl border border-[var(--border-default)] bg-[var(--bg-elevated)] p-1 font-[family-name:var(--font-ui)] shadow-[var(--shadow-lg)]">
          <button
            type="button"
            disabled={!historyRef.current.canUndo}
            onClick={handleUndo}
            title={t('toolbar.undoShortcut')}
            aria-label={t('toolbar.undo')}
            className="flex h-7 w-7 items-center justify-center rounded-lg text-[var(--fg-secondary)] transition-colors hover:bg-[var(--bg-hover)] hover:text-[var(--fg-primary)] disabled:opacity-35 cursor-pointer"
          >
            <Undo2 className="h-4 w-4" />
          </button>
          <button
            type="button"
            disabled={!historyRef.current.canRedo}
            onClick={handleRedo}
            title={t('toolbar.redoShortcut')}
            aria-label={t('toolbar.redo')}
            className="flex h-7 w-7 items-center justify-center rounded-lg text-[var(--fg-secondary)] transition-colors hover:bg-[var(--bg-hover)] hover:text-[var(--fg-primary)] disabled:opacity-35 cursor-pointer"
          >
            <Redo2 className="h-4 w-4" />
          </button>
          <div className="mx-0.5 h-4 w-px bg-[var(--border-subtle)]" />
          <div className="relative">
            <button
              type="button"
              onClick={() => setExportMenuOpen((v) => !v)}
              title={t('toolbar.exportBoardShortcut')}
              aria-label={t('toolbar.exportBoard')}
              className={`flex h-7 w-7 items-center justify-center rounded-lg transition-colors cursor-pointer ${
                exportMenuOpen
                  ? 'bg-[var(--accent-soft)] text-[var(--accent)]'
                  : 'text-[var(--fg-primary)] hover:bg-[var(--bg-hover)]'
              }`}
            >
              <Download className="h-4 w-4" />
            </button>
            {exportMenuOpen && (
              <div
                onMouseDown={(e) => e.stopPropagation()}
                className="absolute top-9 right-0 z-30 w-60 rounded-xl border border-[var(--border-default)] bg-[var(--bg-elevated)] p-1.5 font-[family-name:var(--font-ui)] text-[length:var(--text-sm)] text-[var(--fg-primary)] shadow-[var(--shadow-lg)]"
              >
                <div className="group/import-drawio relative">
                  <button
                    type="button"
                    disabled={Boolean(readOnlyReason)}
                    onClick={() => {
                      setExportMenuOpen(false);
                      triggerDrawioImport();
                    }}
                    className="flex w-full min-w-0 items-center gap-2 rounded-md px-2.5 py-1.5 text-left text-[var(--fg-primary)] transition-colors hover:bg-[var(--bg-hover)] disabled:cursor-not-allowed disabled:opacity-45 cursor-pointer"
                  >
                    <Upload className="h-3.5 w-3.5 shrink-0 text-[var(--fg-muted)]" />
                    <span className="truncate">{t('toolbar.importEllipsis')}</span>
                  </button>
                  <div className="pointer-events-none invisible absolute right-full top-1/2 z-50 mr-2 w-[224px] -translate-y-1/2 rounded-lg border border-[var(--border-default)] bg-[var(--bg-elevated)] px-2.5 py-2 text-[11px] leading-[1.45] text-[var(--fg-secondary)] opacity-0 shadow-[var(--shadow-lg)] transition-opacity duration-150 group-hover/import-drawio:visible group-hover/import-drawio:opacity-100">
                    {t('toolbar.importDrawioHint')}
                  </div>
                </div>
                <div className="my-1 h-px bg-[var(--border-subtle)]" />
                <button
                  type="button"
                  onClick={() => {
                    setExportMenuOpen(false);
                    openExportModal('image');
                  }}
                  className="flex w-full min-w-0 items-center rounded-md px-2.5 py-1.5 text-left text-[var(--fg-primary)] transition-colors hover:bg-[var(--bg-hover)] cursor-pointer"
                >
                  <span className="truncate">{t('toolbar.exportPngSvg')}</span>
                </button>
                <button
                  type="button"
                  onClick={() => {
                    setExportMenuOpen(false);
                    openExportModal('pdf');
                  }}
                  className="flex w-full min-w-0 items-center rounded-md px-2.5 py-1.5 text-left text-[var(--fg-primary)] transition-colors hover:bg-[var(--bg-hover)] cursor-pointer"
                >
                  <span className="truncate">{t('toolbar.exportPdf')}</span>
                </button>
                <button
                  type="button"
                  onClick={() => {
                    setExportMenuOpen(false);
                    void handlePrintBoard();
                  }}
                  className="flex w-full min-w-0 items-center gap-2 rounded-md px-2.5 py-1.5 text-left text-[var(--fg-primary)] transition-colors hover:bg-[var(--bg-hover)] cursor-pointer"
                >
                  <Printer className="h-3.5 w-3.5 shrink-0 text-[var(--fg-muted)]" />
                  <span className="truncate">{t('toolbar.print')}</span>
                </button>
                <div className="my-1 h-px bg-[var(--border-subtle)]" />
                <button
                  type="button"
                  onClick={() => {
                    setExportMenuOpen(false);
                    void handleQuickCopyToClipboard();
                  }}
                  className="flex w-full min-w-0 items-center justify-between gap-2 rounded-md px-2.5 py-1.5 text-left text-[var(--fg-primary)] transition-colors hover:bg-[var(--bg-hover)] cursor-pointer"
                >
                  <span className="truncate">{t('toolbar.copyToClipboard')}</span>
                  <span className="shrink-0 whitespace-nowrap text-[11px] text-[var(--fg-muted)]">Ctrl+Shift+C</span>
                </button>
              </div>
            )}
          </div>
        </div>
      )}

      {/* 隐藏的 Draw.io 文件选择器 */}
      <input
        ref={drawioInputRef}
        type="file"
        accept=".drawio,.xml,.svg"
        onChange={handleDrawioFileChange}
        className="hidden"
        aria-hidden="true"
        tabIndex={-1}
      />

      {/* Konva 三层动静隔离主舞台 */}
      <Stage
        ref={stageRef}
        width={stageSize.width}
        height={stageSize.height}
        onWheel={handleWheel}
        onMouseDown={handleStageMouseDown}
        onMouseMove={handleStageMouseMove}
        onMouseUp={handleStageMouseUp}
        onContextMenu={(e) => {
          e.evt.preventDefault();
          if (suppressNextContextMenuRef.current) {
            suppressNextContextMenuRef.current = false;
            return;
          }
          if (readOnlyReason) return;
          const rect = containerRef.current?.getBoundingClientRect();
          if (!rect) return;
          const clickX = e.evt.clientX - rect.left;
          const clickY = e.evt.clientY - rect.top;
          const hitTransformer =
            transformerRef.current != null &&
            ((e.target as unknown) === transformerRef.current ||
              e.target.getParent() === transformerRef.current);
          const inSelectionBox =
            selectedIds.length > 0 &&
            selectionAnchorRect != null &&
            clickX >= selectionAnchorRect.left &&
            clickX <= selectionAnchorRect.right &&
            clickY >= selectionAnchorRect.top &&
            clickY <= selectionAnchorRect.bottom;
          if (hitTransformer || inSelectionBox) {
            setContextMenu({
              x: clickX,
              y: clickY,
              hasSelection: true,
            });
            return;
          }
          if (e.target === stageRef.current) {
            setSelectedIds([]);
            setContextMenu({
              x: clickX,
              y: clickY,
              hasSelection: false,
            });
          }
        }}
      >
        {/* Layer 1: BackgroundLayer — 关闭事件拾取，纯网格/点阵背景 */}
        <Layer listening={false}>
          <KonvaShape
            sceneFunc={(ctx) => {
              const mode = doc.viewport.gridMode;
              if (mode === 'none') return;
              const zoom = doc.viewport.zoom;
              const spacing = 28 * zoom;
              if (spacing < 8) return;
              const offsetX = ((doc.viewport.x % spacing) + spacing) % spacing;
              const offsetY = ((doc.viewport.y % spacing) + spacing) % spacing;
              ctx.fillStyle = isDark ? 'rgba(148, 163, 184, 0.22)' : 'rgba(100, 116, 139, 0.24)';
              ctx.strokeStyle = isDark ? 'rgba(148, 163, 184, 0.08)' : 'rgba(100, 116, 139, 0.09)';
              ctx.lineWidth = 1;

              if (mode === 'dots') {
                const r = Math.max(0.8, Math.min(1.5, zoom));
                // 使用离屏单格 CanvasPattern 平铺，将低缩放下每帧数万次 arc+fill 降为 1 次 fillRect
                const tileSize = Math.max(8, Math.round(spacing * 4) / 4);
                const dotColor = isDark ? 'rgba(148, 163, 184, 0.22)' : 'rgba(100, 116, 139, 0.24)';
                const patternKey = `${tileSize}:${r.toFixed(2)}:${dotColor}`;
                let tile = dotPatternCacheRef.current;
                if (!tile || tile.key !== patternKey) {
                  const off = document.createElement('canvas');
                  const pxSize = Math.max(8, Math.ceil(tileSize));
                  off.width = pxSize;
                  off.height = pxSize;
                  const octx = off.getContext('2d');
                  if (octx) {
                    octx.fillStyle = dotColor;
                    octx.beginPath();
                    octx.arc(r, r, r, 0, Math.PI * 2);
                    octx.fill();
                  }
                  tile = { key: patternKey, canvas: off };
                  dotPatternCacheRef.current = tile;
                }
                const pattern = ctx.createPattern(tile.canvas, 'repeat');
                if (pattern) {
                  ctx.save();
                  ctx.translate(offsetX - r, offsetY - r);
                  ctx.fillStyle = pattern;
                  ctx.fillRect(
                    -(offsetX - r),
                    -(offsetY - r),
                    stageSize.width + tile.canvas.width,
                    stageSize.height + tile.canvas.height
                  );
                  ctx.restore();
                }
              } else {
                ctx.beginPath();
                for (let x = offsetX; x < stageSize.width; x += spacing) {
                  ctx.moveTo(x, 0);
                  ctx.lineTo(x, stageSize.height);
                }
                for (let y = offsetY; y < stageSize.height; y += spacing) {
                  ctx.moveTo(0, y);
                  ctx.lineTo(stageSize.width, y);
                }
                ctx.stroke();
              }
            }}
          />
        </Layer>

        {/* Layer 2: SceneLayer — 视口坐标对齐到物理像素网格 + 单图元 React.memo 渲染隔离 */}
        <Layer
          ref={sceneLayerRef}
          x={Math.round(doc.viewport.x * devicePixelRatio) / devicePixelRatio}
          y={Math.round(doc.viewport.y * devicePixelRatio) / devicePixelRatio}
          scaleX={doc.viewport.zoom}
          scaleY={doc.viewport.zoom}
        >
          {(() => {
            renderElementNodeRef.current = renderElementNode;
            return visibleElements.map((el) => {
              const isSel = selectedIdSet.has(el.id);
              let extraKey = '';
              if (el.type === 'connector') {
                const sb = el.startBinding?.elementId ? doc.elements[el.startBinding.elementId] : undefined;
                const eb = el.endBinding?.elementId ? doc.elements[el.endBinding.elementId] : undefined;
                const rb = rebindConnector?.connectorId === el.id ? `${rebindConnector.end}:${rebindConnector.currentPoint.x},${rebindConnector.currentPoint.y}` : '';
                const dc = dragConnectorControl?.connectorId === el.id ? `${dragConnectorControl.kind}:${dragConnectorControl.currentOffset}` : '';
                const te = textEdit?.elementId === el.id ? textEdit.value : '';
                extraKey = `c:${sb ? `${sb.x},${sb.y},${sb.width},${sb.height},${sb.rotation ?? 0}` : ''}|${eb ? `${eb.x},${eb.y},${eb.width},${eb.height},${eb.rotation ?? 0}` : ''}|${rb}|${dc}|${te}`;
              } else if (el.type === 'table') {
                const cellKey =
                  selectedTableCell?.elementId === el.id
                    ? `${selectedTableCell.startRow}:${selectedTableCell.startCol}:${selectedTableCell.endRow}:${selectedTableCell.endCol}`
                    : '';
                const editKey = textEdit?.elementId === el.id ? textEdit.value : '';
                extraKey = `t:${cellKey}|${editKey}`;
              } else if (el.type === 'mindmap') {
                const mmKey =
                  selectedMindmapNode?.elementId === el.id ? selectedMindmapNode.nodeId : '';
                const editKey = textEdit?.elementId === el.id ? `${textEdit.mindmapNodeId ?? ''}:${textEdit.value}` : '';
                extraKey = `m:${mmKey}|${editKey}`;
              } else if (textEdit?.elementId === el.id) {
                extraKey = `e:${textEdit.value}`;
              } else if (draggingIds.has(el.id)) {
                extraKey = 'd:1';
              } else if (readOnlyReason || spacePressed || tool === 'pan' || tool === 'eraser') {
                extraKey = `r:${readOnlyReason ? 1 : 0}:${spacePressed ? 1 : 0}:${tool}`;
              }
              return (
                <MemoBoardElementItem
                  key={el.id}
                  element={el}
                  isSelected={isSel}
                  isDark={isDark}
                  boardFontFamily={boardFontFamily}
                  extraKey={extraKey}
                  renderRef={renderElementNodeRef}
                />
              );
            });
          })()}
        </Layer>

        {/* Layer 3: InteractionLayer — 锚点手柄、实时绘制预览、智能对齐线、框选与 Transformer */}
        <Layer
          x={Math.round(doc.viewport.x * devicePixelRatio) / devicePixelRatio}
          y={Math.round(doc.viewport.y * devicePixelRatio) / devicePixelRatio}
          scaleX={doc.viewport.zoom}
          scaleY={doc.viewport.zoom}
        >

          {/* 节点悬停/单选 4 向锚点直拖连线手柄 */}
          {!readOnlyReason &&
            quickCreateOpen &&
            tool === 'select' &&
            draggingIds.size === 0 &&
            !marquee &&
            !draftConnector &&
            !rebindConnector &&
            !draftCreate &&
            (() => {
              const candidateId =
                hoveredElementId ??
                (selectedElements.length === 1 ? selectedElements[0]!.id : null);
              if (!candidateId) return null;
              const host = doc.elements[candidateId];
              if (
                !host ||
                host.locked ||
                host.type === 'connector' ||
                host.type === 'section' ||
                host.type === 'path'
              ) {
                return null;
              }
              const liveBox =
                liveTransformBox && liveTransformBox.elementId === host.id
                  ? liveTransformBox
                  : null;
              const hostX = liveBox ? liveBox.x : host.x;
              const hostY = liveBox ? liveBox.y : host.y;
              const hostW = liveBox ? liveBox.width : host.width;
              const hostH = liveBox ? liveBox.height : host.height;
              const hostRot = liveBox ? liveBox.rotation : (host.rotation ?? 0);
              const offset = 14 / doc.viewport.zoom;
              const r = 5.5 / doc.viewport.zoom;
              const sides: ReadonlyArray<{ side: Exclude<AnchorSide, 'auto'>; x: number; y: number }> = [
                { side: 'top', x: hostW / 2, y: -offset },
                { side: 'right', x: hostW + offset, y: hostH / 2 },
                { side: 'bottom', x: hostW / 2, y: hostH + offset },
                { side: 'left', x: -offset, y: hostH / 2 },
              ];
              return (
                <Group x={hostX} y={hostY} rotation={hostRot}>
                  {sides.map((s) => (
                    <Circle
                      key={s.side}
                      x={s.x}
                      y={s.y}
                      radius={r}
                      fill="#FFFFFF"
                      stroke={selectionColor}
                      strokeWidth={1.75 / doc.viewport.zoom}
                      hitStrokeWidth={14 / doc.viewport.zoom}
                      onMouseEnter={(e) => {
                        cancelHoverClear();
                        setHoveredElementId(host.id);
                        const container = e.target.getStage()?.container();
                        if (container) container.style.cursor = 'crosshair';
                      }}
                      onMouseLeave={(e) => {
                        scheduleHoverClear(host.id);
                        const container = e.target.getStage()?.container();
                        if (container) container.style.cursor = '';
                      }}
                      onMouseDown={(e) => {
                        e.cancelBubble = true;
                        const startPt = getElementAnchorPoint(host, s.side);
                        setDraftConnector({
                          startBinding: { elementId: host.id, anchor: s.side },
                          startPoint: startPt,
                          currentPoint: startPt,
                          fromNodeAnchor: true,
                        });
                      }}
                    />
                  ))}
                </Group>
              );
            })()}

          {/* 单选对话气泡的橙色尖角拖拽手柄 */}
          {!readOnlyReason &&
            tool === 'select' &&
            selectedElements.length === 1 &&
            selectedElements[0]!.type === 'shape' &&
            !selectedElements[0]!.locked &&
            isCalloutShape(selectedElements[0]!.shape) &&
            (() => {
              const host = selectedElements[0] as Extract<BoardElement, { type: 'shape' }>;
              const tip = getCalloutTailTip(host.shape, host.width, host.height, host.tailTip);
              const handleR = 5.5 / doc.viewport.zoom;
              const hitR = 14 / doc.viewport.zoom;
              return (
                <Group x={host.x} y={host.y} rotation={host.rotation ?? 0}>
                  <Circle
                    x={tip.x}
                    y={tip.y}
                    radius={handleR}
                    fill="#FFFFFF"
                    stroke="#F59E0B"
                    strokeWidth={2 / doc.viewport.zoom}
                    hitStrokeWidth={hitR}
                    draggable
                    onMouseEnter={(e) => {
                      cancelHoverClear();
                      const container = e.target.getStage()?.container();
                      if (container) container.style.cursor = 'grab';
                    }}
                    onMouseLeave={(e) => {
                      const container = e.target.getStage()?.container();
                      if (container) container.style.cursor = '';
                    }}
                    onMouseDown={(e) => {
                      e.cancelBubble = true;
                    }}
                    onDragStart={(e) => {
                      e.cancelBubble = true;
                      calloutTailBeforeRef.current = docRef.current.elements[host.id] ?? null;
                      const container = e.target.getStage()?.container();
                      if (container) container.style.cursor = 'grabbing';
                    }}
                    onDragMove={(e) => {
                      e.cancelBubble = true;
                      const nextTip = {
                        x: Math.round(e.target.x()),
                        y: Math.round(e.target.y()),
                      };
                      setDoc((prev) => {
                        const target = prev.elements[host.id];
                        if (!target || target.type !== 'shape') return prev;
                        const nextDoc = {
                          ...prev,
                          elements: {
                            ...prev.elements,
                            [host.id]: { ...target, tailTip: nextTip },
                          },
                        };
                        docRef.current = nextDoc;
                        return nextDoc;
                      });
                    }}
                    onDragEnd={(e) => {
                      e.cancelBubble = true;
                      const container = e.target.getStage()?.container();
                      if (container) container.style.cursor = 'grab';
                      const nextTip = {
                        x: Math.round(e.target.x()),
                        y: Math.round(e.target.y()),
                      };
                      const beforeEl = calloutTailBeforeRef.current;
                      calloutTailBeforeRef.current = null;
                      const cur = docRef.current.elements[host.id];
                      if (!cur || cur.type !== 'shape') return;
                      const afterEl: Extract<BoardElement, { type: 'shape' }> = { ...cur, tailTip: nextTip };
                      const nextDoc: BoardDocumentV1 = {
                        ...docRef.current,
                        elements: { ...docRef.current.elements, [host.id]: afterEl },
                        updatedAt: new Date().toISOString(),
                      };
                      if (beforeEl) {
                        historyRef.current.push({
                          label: t('history.adjustCalloutTip'),
                          patches: [{ elementId: host.id, before: beforeEl, after: afterEl }],
                        });
                        setHistoryTick((t) => t + 1);
                      }
                      docRef.current = nextDoc;
                      setDoc(nextDoc);
                      emitDocChange(nextDoc);
                    }}
                  />
                </Group>
              );
            })()}

          {/* 单选圆环弧（moon）的内角橙色控制点：调整圆环宽度 */}
          {!readOnlyReason &&
            tool === 'select' &&
            selectedElements.length === 1 &&
            selectedElements[0]!.type === 'shape' &&
            !selectedElements[0]!.locked &&
            selectedElements[0]!.shape === 'moon' &&
            (() => {
              const host = selectedElements[0] as Extract<BoardElement, { type: 'shape' }>;
              const outerR = Math.max(2, Math.min(host.width, host.height) / 2);
              const cx = host.width / 2;
              const cy = host.height / 2;
              const handlePt = getRingArcHandlePoint(
                host.width,
                host.height,
                host.ringInnerRatio
              );
              const handleR = 5.5 / doc.viewport.zoom;
              const hitR = 14 / doc.viewport.zoom;
              const calcRatio = (px: number) =>
                getRingArcInnerRatio((px - cx) / Math.max(1, outerR));
              return (
                <Group x={host.x} y={host.y} rotation={host.rotation ?? 0}>
                  <Circle
                    x={handlePt.x}
                    y={handlePt.y}
                    radius={handleR}
                    fill="#FFFFFF"
                    stroke="#F59E0B"
                    strokeWidth={2 / doc.viewport.zoom}
                    hitStrokeWidth={hitR}
                    draggable
                    onMouseEnter={(e) => {
                      cancelHoverClear();
                      const container = e.target.getStage()?.container();
                      if (container) container.style.cursor = 'ew-resize';
                    }}
                    onMouseLeave={(e) => {
                      const container = e.target.getStage()?.container();
                      if (container) container.style.cursor = '';
                    }}
                    onMouseDown={(e) => {
                      e.cancelBubble = true;
                    }}
                    onDragStart={(e) => {
                      e.cancelBubble = true;
                      ringRatioBeforeRef.current = docRef.current.elements[host.id] ?? null;
                      const container = e.target.getStage()?.container();
                      if (container) container.style.cursor = 'ew-resize';
                    }}
                    onDragMove={(e) => {
                      e.cancelBubble = true;
                      const nextRatio = calcRatio(e.target.x());
                      const snappedX = cx + outerR * nextRatio;
                      e.target.x(snappedX);
                      e.target.y(cy);
                      setDoc((prev) => {
                        const target = prev.elements[host.id];
                        if (!target || target.type !== 'shape') return prev;
                        const nextDoc = {
                          ...prev,
                          elements: {
                            ...prev.elements,
                            [host.id]: { ...target, ringInnerRatio: nextRatio },
                          },
                        };
                        docRef.current = nextDoc;
                        return nextDoc;
                      });
                    }}
                    onDragEnd={(e) => {
                      e.cancelBubble = true;
                      const nextRatio = calcRatio(e.target.x());
                      const beforeEl = ringRatioBeforeRef.current;
                      ringRatioBeforeRef.current = null;
                      const cur = docRef.current.elements[host.id];
                      if (!cur || cur.type !== 'shape') return;
                      const afterEl: Extract<BoardElement, { type: 'shape' }> = {
                        ...cur,
                        ringInnerRatio: nextRatio,
                      };
                      const nextDoc: BoardDocumentV1 = {
                        ...docRef.current,
                        elements: { ...docRef.current.elements, [host.id]: afterEl },
                        updatedAt: new Date().toISOString(),
                      };
                      if (beforeEl) {
                        historyRef.current.push({
                          label: t('history.adjustRingWidth'),
                          patches: [{ elementId: host.id, before: beforeEl, after: afterEl }],
                        });
                        setHistoryTick((t) => t + 1);
                      }
                      docRef.current = nextDoc;
                      setDoc(nextDoc);
                      emitDocChange(nextDoc);
                    }}
                  />
                </Group>
              );
            })()}

          {/* 单选时序图生命线的底部橙色控制点：自由上下拖动调节虚线长度 */}
          {!readOnlyReason &&
            tool === 'select' &&
            selectedElements.length === 1 &&
            selectedElements[0]!.type === 'shape' &&
            !selectedElements[0]!.locked &&
            isLifelineShape(selectedElements[0]!.shape) &&
            (() => {
              const host = selectedElements[0] as Extract<BoardElement, { type: 'shape' }>;
              const hx = host.width / 2;
              const hy = host.height;
              const minH = 92;
              const handleR = 5.5 / doc.viewport.zoom;
              const hitR = 14 / doc.viewport.zoom;
              return (
                <Group x={host.x} y={host.y} rotation={host.rotation ?? 0}>
                  <Circle
                    x={hx}
                    y={hy}
                    radius={handleR}
                    fill="#FFFFFF"
                    stroke="#F59E0B"
                    strokeWidth={2 / doc.viewport.zoom}
                    hitStrokeWidth={hitR}
                    draggable
                    onMouseEnter={(e) => {
                      cancelHoverClear();
                      const container = e.target.getStage()?.container();
                      if (container) container.style.cursor = 'ns-resize';
                    }}
                    onMouseLeave={(e) => {
                      const container = e.target.getStage()?.container();
                      if (container) container.style.cursor = '';
                    }}
                    onMouseDown={(e) => {
                      e.cancelBubble = true;
                    }}
                    onDragStart={(e) => {
                      e.cancelBubble = true;
                      lifelineBeforeRef.current = docRef.current.elements[host.id] ?? null;
                      const container = e.target.getStage()?.container();
                      if (container) container.style.cursor = 'ns-resize';
                    }}
                    onDragMove={(e) => {
                      e.cancelBubble = true;
                      const nextH = Math.max(minH, Math.round(e.target.y()));
                      e.target.x(hx);
                      e.target.y(nextH);
                      setDoc((prev) => {
                        const target = prev.elements[host.id];
                        if (!target || target.type !== 'shape') return prev;
                        const nextDoc = {
                          ...prev,
                          elements: {
                            ...prev.elements,
                            [host.id]: { ...target, height: nextH },
                          },
                        };
                        docRef.current = nextDoc;
                        return nextDoc;
                      });
                    }}
                    onDragEnd={(e) => {
                      e.cancelBubble = true;
                      const nextH = Math.max(minH, Math.round(e.target.y()));
                      const beforeEl = lifelineBeforeRef.current;
                      lifelineBeforeRef.current = null;
                      const cur = docRef.current.elements[host.id];
                      if (!cur || cur.type !== 'shape') return;
                      const afterEl: Extract<BoardElement, { type: 'shape' }> = {
                        ...cur,
                        height: nextH,
                      };
                      const nextDoc: BoardDocumentV1 = {
                        ...docRef.current,
                        elements: { ...docRef.current.elements, [host.id]: afterEl },
                        updatedAt: new Date().toISOString(),
                      };
                      if (beforeEl) {
                        historyRef.current.push({
                          label: t('history.adjustLifelineLength'),
                          patches: [{ elementId: host.id, before: beforeEl, after: afterEl }],
                        });
                        setHistoryTick((t) => t + 1);
                      }
                      docRef.current = nextDoc;
                      setDoc(nextDoc);
                      emitDocChange(nextDoc);
                    }}
                  />
                </Group>
              );
            })()}

          {/* 单选连线的起止端点重绑手柄 */}
          {!readOnlyReason &&
            tool === 'select' &&
            selectedElements.length === 1 &&
            selectedElements[0]?.type === 'connector' &&
            !selectedElements[0].locked &&
            (() => {
              const conn = selectedElements[0] as BoardConnectorElement;
              const effectiveConn: BoardConnectorElement =
                rebindConnector && rebindConnector.connectorId === conn.id
                  ? rebindConnector.end === 'start'
                    ? {
                        ...conn,
                        startPoint: rebindConnector.currentPoint,
                        startBinding: rebindConnector.hoverTargetId
                          ? {
                              elementId: rebindConnector.hoverTargetId,
                              anchor: rebindConnector.hoverTargetAnchor ?? 'auto',
                            }
                          : undefined,
                      }
                    : {
                        ...conn,
                        endPoint: rebindConnector.currentPoint,
                        endBinding: rebindConnector.hoverTargetId
                          ? {
                              elementId: rebindConnector.hoverTargetId,
                              anchor: rebindConnector.hoverTargetAnchor ?? 'auto',
                            }
                          : undefined,
                      }
                  : conn;
              const effectiveConnWithCtrl: BoardConnectorElement =
                dragConnectorControl && dragConnectorControl.connectorId === conn.id
                  ? dragConnectorControl.kind === 'elbow'
                    ? { ...effectiveConn, elbowOffset: dragConnectorControl.currentOffset }
                    : { ...effectiveConn, curveMidOffset: dragConnectorControl.currentOffset }
                  : effectiveConn;
              const geom = resolveConnectorGeometry(effectiveConnWithCtrl, doc.elements);
              const handleR = 6 / doc.viewport.zoom;
              const dragDx =
                connectorDragOffset?.id === conn.id ? connectorDragOffset.dx : 0;
              const dragDy =
                connectorDragOffset?.id === conn.id ? connectorDragOffset.dy : 0;
              const elbowHandle = geom.elbowHandle;
              const curveHandle = geom.curveHandle;
              const hasLabel = Boolean(conn.label?.trim());
              const pillLong = 14 / doc.viewport.zoom;
              const pillShort = 5 / doc.viewport.zoom;
              const elbowPillPositions: BoardPoint[] = (() => {
                if (!elbowHandle) return [];
                const segLen = Math.hypot(
                  elbowHandle.segEnd.x - elbowHandle.segStart.x,
                  elbowHandle.segEnd.y - elbowHandle.segStart.y
                );
                if (!hasLabel || segLen < 64) {
                  return [{ x: elbowHandle.x, y: elbowHandle.y }];
                }
                const offset = Math.min(segLen * 0.3, Math.max(26, segLen * 0.25));
                const ux = (elbowHandle.segEnd.x - elbowHandle.segStart.x) / segLen;
                const uy = (elbowHandle.segEnd.y - elbowHandle.segStart.y) / segLen;
                return [
                  { x: elbowHandle.x - ux * offset, y: elbowHandle.y - uy * offset },
                  { x: elbowHandle.x + ux * offset, y: elbowHandle.y + uy * offset },
                ];
              })();
              return (
                <>
                  {/* 折线中段调节手柄（蓝色胶囊，双击恢复默认） */}
                  {elbowHandle &&
                    elbowPillPositions.map((pos, idx) => {
                      const isVerticalSeg = elbowHandle.axis === 'x';
                      const w = isVerticalSeg ? pillShort : pillLong;
                      const h = isVerticalSeg ? pillLong : pillShort;
                      return (
                        <Rect
                          key={`elbow-${idx}`}
                          x={pos.x + dragDx - w / 2}
                          y={pos.y + dragDy - h / 2}
                          width={w}
                          height={h}
                          cornerRadius={pillShort / 2}
                          fill={selectionColor}
                          stroke="#FFFFFF"
                          strokeWidth={1.5 / doc.viewport.zoom}
                          hitStrokeWidth={12 / doc.viewport.zoom}
                          onMouseEnter={(e) => {
                            const container = e.target.getStage()?.container();
                            if (container) {
                              container.style.cursor =
                                elbowHandle.axis === 'x' ? 'ew-resize' : 'ns-resize';
                            }
                          }}
                          onMouseLeave={(e) => {
                            const container = e.target.getStage()?.container();
                            if (container) container.style.cursor = '';
                          }}
                          onMouseDown={(e) => {
                            e.cancelBubble = true;
                            const stage = stageRef.current;
                            const pointer = stage?.getPointerPosition();
                            if (!pointer) return;
                            const startWorld = screenToWorld(pointer);
                            const baseOffset = conn.elbowOffset ?? 0;
                            setDragConnectorControl({
                              connectorId: conn.id,
                              kind: 'elbow',
                              axis: elbowHandle.axis,
                              startWorld,
                              baseOffset,
                              currentOffset: baseOffset,
                            });
                          }}
                          onDblClick={(e) => {
                            e.cancelBubble = true;
                            commitElementsChange(
                              t('history.resetElbow'),
                              (prev) => {
                                const cur = prev.elements[conn.id];
                                if (!cur || cur.type !== 'connector') return prev;
                                return {
                                  ...prev,
                                  elements: {
                                    ...prev.elements,
                                    [conn.id]: { ...cur, elbowOffset: undefined },
                                  },
                                };
                              },
                              [conn.id]
                            );
                          }}
                        />
                      );
                    })}

                  {/* 曲线中点曲度调节手柄（蓝色圆环，拖动改变弧度，双击重置） */}
                  {curveHandle && (
                    <Circle
                      x={curveHandle.x + dragDx}
                      y={curveHandle.y + dragDy}
                      radius={handleR * 0.95}
                      fill="#FFFFFF"
                      stroke={selectionColor}
                      strokeWidth={2.2 / doc.viewport.zoom}
                      hitStrokeWidth={14 / doc.viewport.zoom}
                      onMouseEnter={(e) => {
                        const container = e.target.getStage()?.container();
                        if (container) container.style.cursor = 'grab';
                      }}
                      onMouseLeave={(e) => {
                        const container = e.target.getStage()?.container();
                        if (container) container.style.cursor = '';
                      }}
                      onMouseDown={(e) => {
                        e.cancelBubble = true;
                        const stage = stageRef.current;
                        const pointer = stage?.getPointerPosition();
                        if (!pointer) return;
                        const startWorld = screenToWorld(pointer);
                        const midX = (geom.start.x + geom.end.x) / 2;
                        const midY = (geom.start.y + geom.end.y) / 2;
                        const baseOffset = conn.curveMidOffset ?? {
                          x: Math.round(curveHandle.x - midX),
                          y: Math.round(curveHandle.y - midY),
                        };
                        setDragConnectorControl({
                          connectorId: conn.id,
                          kind: 'curve',
                          startWorld,
                          baseOffset,
                          currentOffset: baseOffset,
                        });
                      }}
                      onDblClick={(e) => {
                        e.cancelBubble = true;
                        commitElementsChange(
                          t('history.resetCurve'),
                          (prev) => {
                            const cur = prev.elements[conn.id];
                            if (!cur || cur.type !== 'connector') return prev;
                            return {
                              ...prev,
                              elements: {
                                ...prev.elements,
                                [conn.id]: { ...cur, curveMidOffset: undefined },
                              },
                            };
                          },
                          [conn.id]
                        );
                      }}
                    />
                  )}

                  {(['start', 'end'] as const).map((end) => {
                    const pt = end === 'start' ? geom.start : geom.end;
                    return (
                      <Circle
                        key={end}
                        x={pt.x + dragDx}
                        y={pt.y + dragDy}
                        radius={handleR}
                        fill="#FFFFFF"
                        stroke={selectionColor}
                        strokeWidth={2 / doc.viewport.zoom}
                        hitStrokeWidth={12 / doc.viewport.zoom}
                        onMouseEnter={(e) => {
                          const container = e.target.getStage()?.container();
                          if (container) container.style.cursor = 'grab';
                        }}
                        onMouseLeave={(e) => {
                          const container = e.target.getStage()?.container();
                          if (container) container.style.cursor = '';
                        }}
                        onMouseDown={(e) => {
                          e.cancelBubble = true;
                          setRebindConnector({
                            connectorId: conn.id,
                            end,
                            currentPoint: pt,
                          });
                        }}
                      />
                    );
                  })}
                </>
              );
            })()}

          {/* 连线绘制或端点重绑时的目标元素高亮与 4 向吸附锚点 */}
          {(draftConnector || rebindConnector) && (() => {
            const targetId = draftConnector?.hoverTargetId ?? rebindConnector?.hoverTargetId;
            const activeAnchor =
              draftConnector?.hoverTargetAnchor ?? rebindConnector?.hoverTargetAnchor;
            const targetEl = targetId ? doc.elements[targetId] : undefined;
            const anchorR = 5 / doc.viewport.zoom;
            return (
              <>
                {targetEl && (
                  <Group
                    x={targetEl.x}
                    y={targetEl.y}
                    rotation={targetEl.rotation ?? 0}
                    listening={false}
                  >
                    <Rect
                      x={-3 / doc.viewport.zoom}
                      y={-3 / doc.viewport.zoom}
                      width={targetEl.width + 6 / doc.viewport.zoom}
                      height={targetEl.height + 6 / doc.viewport.zoom}
                      stroke={selectionColor}
                      strokeWidth={2 / doc.viewport.zoom}
                      dash={[4 / doc.viewport.zoom, 3 / doc.viewport.zoom]}
                      cornerRadius={6}
                    />
                    {([
                      { side: 'top', x: targetEl.width / 2, y: 0 },
                      { side: 'right', x: targetEl.width, y: targetEl.height / 2 },
                      { side: 'bottom', x: targetEl.width / 2, y: targetEl.height },
                      { side: 'left', x: 0, y: targetEl.height / 2 },
                    ] as const).map((pt) => (
                      <Circle
                        key={pt.side}
                        x={pt.x}
                        y={pt.y}
                        radius={activeAnchor === pt.side ? anchorR * 1.35 : anchorR}
                        fill={activeAnchor === pt.side ? selectionColor : '#FFFFFF'}
                        stroke={selectionColor}
                        strokeWidth={2 / doc.viewport.zoom}
                      />
                    ))}
                  </Group>
                )}
                {draftConnector &&
                  (draftConnector.isPlainLine ? (
                    <Line
                      points={[
                        draftConnector.startPoint.x,
                        draftConnector.startPoint.y,
                        draftConnector.currentPoint.x,
                        draftConnector.currentPoint.y,
                      ]}
                      stroke={selectionColor}
                      strokeWidth={2}
                      dash={[6, 4]}
                      listening={false}
                    />
                  ) : (
                    <Arrow
                      points={[
                        draftConnector.startPoint.x,
                        draftConnector.startPoint.y,
                        draftConnector.currentPoint.x,
                        draftConnector.currentPoint.y,
                      ]}
                      stroke={selectionColor}
                      fill={selectionColor}
                      strokeWidth={2}
                      dash={[6, 4]}
                      pointerLength={8}
                      pointerWidth={8}
                      listening={false}
                    />
                  ))}
              </>
            );
          })()}

          {/* 拖拽拉框创建：WYSIWYG 实时实体预览 + 实时尺寸角标 */}
          {draftCreate && (() => {
            const w = Math.abs(draftCreate.currentX - draftCreate.startX);
            const h = Math.abs(draftCreate.currentY - draftCreate.startY);
            if (w < 6 && h < 6) return null;
            const x = Math.min(draftCreate.startX, draftCreate.currentX);
            const y = Math.min(draftCreate.startY, draftCreate.currentY);
            const pw = Math.max(4, w);
            const ph = Math.max(4, h);
            const zoom = Math.max(0.2, doc.viewport.zoom);
            const invZoom = 1 / zoom;
            const sizeText = `${Math.round(w)} × ${Math.round(h)}`;
            const badgeW = Math.max(66, sizeText.length * 7 + 14);
            const stickyPreset =
              STICKY_PRESETS[Object.keys(doc.elements).length % STICKY_PRESETS.length]!;
            const shapePreset = SHAPE_PRESETS[0]!;
            const sectionPreset = SECTION_PRESETS[0]!;
            const previewVariant: BoardShapeVariant =
              draftCreate.tool === 'shape-ellipse'
                ? 'ellipse'
                : draftCreate.tool === 'shape-diamond'
                  ? 'diamond'
                  : activeShapeVariant;

            return (
              <Group x={x} y={y} listening={false}>
                <Group opacity={0.9}>
                  {draftCreate.tool === 'sticky' ? (
                    <Rect
                      width={pw}
                      height={ph}
                      fill={stickyPreset.fill}
                      cornerRadius={10}
                      shadowColor="rgba(15, 23, 42, 0.14)"
                      shadowBlur={14}
                      shadowOffsetY={4}
                      stroke={selectionColor}
                      strokeWidth={1.5 * invZoom}
                    />
                  ) : draftCreate.tool === 'section' ? (
                    <>
                      <Group x={0} y={-36}>
                        <Rect
                          width={64}
                          height={28}
                          fill={isDark ? '#1E293B' : '#F3F4F6'}
                          stroke={selectionColor}
                          strokeWidth={1.25 * invZoom}
                          cornerRadius={6}
                        />
                        <KonvaText
                          x={10}
                          y={0}
                          width={72}
                          height={28}
                          text={t('placeholders.newSection')}
                          fontSize={13}
                          fontFamily={boardFontFamily}
                          fontStyle="500"
                          fill={isDark ? '#E2E8F0' : '#475569'}
                          verticalAlign="middle"
                        />
                      </Group>
                      <Rect
                        width={pw}
                        height={ph}
                        fill={isDark ? 'rgba(30, 41, 59, 0.42)' : sectionPreset.fill}
                        stroke={selectionColor}
                        strokeWidth={1.5 * invZoom}
                        cornerRadius={10}
                      />
                    </>
                  ) : draftCreate.tool === 'text' ? (
                    <>
                      <Rect
                        width={pw}
                        height={ph}
                        fill={isDark ? 'rgba(15, 23, 42, 0.28)' : 'rgba(255, 255, 255, 0.55)'}
                        stroke={selectionColor}
                        strokeWidth={1.25 * invZoom}
                        dash={[4 * invZoom, 3 * invZoom]}
                        cornerRadius={4}
                      />
                      {pw >= 44 && ph >= 22 && (
                        <KonvaText
                          x={6}
                          y={6}
                          width={Math.max(10, pw - 12)}
                          height={Math.max(12, ph - 12)}
                          text={t('placeholders.enterTextEllipsis')}
                          fontSize={15}
                          fontFamily={boardFontFamily}
                          fill={isDark ? 'rgba(241, 245, 249, 0.45)' : 'rgba(30, 41, 59, 0.4)'}
                          lineHeight={1.45}
                        />
                      )}
                    </>
                  ) : (
                    renderShapeGeometry({
                      shape: previewVariant,
                      width: pw,
                      height: ph,
                      fill: shapePreset.fill,
                      stroke: selectionColor,
                      strokeWidth: 1.8,
                    })
                  )}
                </Group>
                {/* 右下角实时宽高尺寸角标 */}
                <Group x={pw + 6 * invZoom} y={ph + 6 * invZoom} scaleX={invZoom} scaleY={invZoom}>
                  <Rect
                    width={badgeW}
                    height={20}
                    fill={isDark ? 'rgba(15, 23, 42, 0.92)' : 'rgba(15, 23, 42, 0.85)'}
                    cornerRadius={5}
                  />
                  <KonvaText
                    width={badgeW}
                    height={20}
                    text={sizeText}
                    fontSize={11}
                    fontFamily="ui-monospace, SFMono-Regular, Menlo, monospace"
                    fill="#F8FAFC"
                    align="center"
                    verticalAlign="middle"
                  />
                </Group>
              </Group>
            );
          })()}

          {/* 拖拽对齐辅助线 */}
          {guides.map((g, idx) => (
            <Line
              key={idx}
              points={
                g.orientation === 'vertical'
                  ? [g.position, g.start, g.position, g.end]
                  : [g.start, g.position, g.end, g.position]
              }
              stroke="#EC4899"
              strokeWidth={1 / doc.viewport.zoom}
              dash={[4 / doc.viewport.zoom, 4 / doc.viewport.zoom]}
              listening={false}
            />
          ))}

          {/* 框选矩形 */}
          {marquee && (
            <Rect
              x={Math.min(marquee.startX, marquee.currentX)}
              y={Math.min(marquee.startY, marquee.currentY)}
              width={Math.abs(marquee.currentX - marquee.startX)}
              height={Math.abs(marquee.currentY - marquee.startY)}
              fill="rgba(37, 99, 235, 0.08)"
              stroke={selectionColor}
              strokeWidth={1 / doc.viewport.zoom}
              listening={false}
            />
          )}

          {/* 自由画笔 / 荧光笔实时绘制预览 */}
          {draftStroke && draftStroke.points.length >= 2 && (
            <Line
              points={draftStroke.points.flatMap((p) => [p.x, p.y])}
              stroke={
                draftStroke.mode === 'highlighter'
                  ? draftStroke.stroke
                  : resolveAdaptiveBoardColor(draftStroke.stroke, isDark)
              }
              strokeWidth={draftStroke.strokeWidth}
              opacity={draftStroke.opacity}
              tension={0.4}
              lineCap="round"
              lineJoin="round"
              listening={false}
            />
          )}

          {/* 局部橡皮擦圆环指示器（通过 Konva ref 直操位置与可见性，零 React 重渲染） */}
          <Circle
            ref={eraserCircleRef}
            visible={false}
            x={0}
            y={0}
            radius={14 / Math.max(0.4, doc.viewport.zoom)}
            stroke={selectionColor}
            strokeWidth={1.5 / doc.viewport.zoom}
            fill="rgba(239, 68, 68, 0.1)"
            listening={false}
          />

          {/* Figma 风格四角外侧悬停旋转热区（位于 Transformer 之下，不遮挡四角缩放手柄） */}
          {tool === 'select' &&
            !readOnlyReason &&
            !spacePressed &&
            draggingIds.size === 0 &&
            !liveTransformBox &&
            !marquee &&
            !draftCreate &&
            !textEdit &&
            (() => {
              const rotatable = selectedElements.filter(
                (el) => !el.locked && el.type !== 'connector' && el.type !== 'section'
              );
              if (rotatable.length === 0) return null;
              const invZoom = 1 / Math.max(0.2, doc.viewport.zoom);
              const zoneSize = 20 * invZoom;
              const inset = 3 * invZoom;

              let boxX = 0;
              let boxY = 0;
              let boxW = 0;
              let boxH = 0;
              let boxRot = 0;
              if (rotatable.length === 1) {
                const target = rotatable[0]!;
                boxX = target.x;
                boxY = target.y;
                boxW = target.width;
                boxH = target.height;
                boxRot = target.rotation ?? 0;
              } else {
                let minX = Number.POSITIVE_INFINITY;
                let minY = Number.POSITIVE_INFINITY;
                let maxX = Number.NEGATIVE_INFINITY;
                let maxY = Number.NEGATIVE_INFINITY;
                for (const el of rotatable) {
                  for (const pt of getElementRotatedCorners(el)) {
                    if (pt.x < minX) minX = pt.x;
                    if (pt.x > maxX) maxX = pt.x;
                    if (pt.y < minY) minY = pt.y;
                    if (pt.y > maxY) maxY = pt.y;
                  }
                }
                boxX = minX;
                boxY = minY;
                boxW = maxX - minX;
                boxH = maxY - minY;
              }

              const corners = [
                { key: 'tl', x: -zoneSize + inset, y: -zoneSize + inset, angle: 0 + boxRot },
                { key: 'tr', x: boxW - inset, y: -zoneSize + inset, angle: 90 + boxRot },
                { key: 'br', x: boxW - inset, y: boxH - inset, angle: 180 + boxRot },
                { key: 'bl', x: -zoneSize + inset, y: boxH - inset, angle: 270 + boxRot },
              ];

              return (
                <Group x={boxX} y={boxY} rotation={boxRot}>
                  {corners.map((corner) => (
                    <Rect
                      key={corner.key}
                      x={corner.x}
                      y={corner.y}
                      width={zoneSize}
                      height={zoneSize}
                      fill="rgba(0,0,0,0.001)"
                      onMouseEnter={(e) => {
                        if (rotateDragRef.current) return;
                        const container = e.target.getStage()?.container();
                        if (container) container.style.cursor = getRotateCursorCss(corner.angle);
                      }}
                      onMouseLeave={(e) => {
                        if (rotateDragRef.current) return;
                        const container = e.target.getStage()?.container();
                        if (container) container.style.cursor = '';
                      }}
                      onMouseDown={(e) => {
                        e.cancelBubble = true;
                        startCornerRotate(corner.angle);
                      }}
                    />
                  ))}
                </Group>
              );
            })()}

          <Transformer
            ref={transformerRef}
            rotateEnabled={false}
            keepRatio={selectedHasImage || shiftPressed}
            enabledAnchors={
              selectedElements.length === 1 && selectedElements[0]?.type === 'text'
                ? [
                    'top-left',
                    'top-right',
                    'bottom-left',
                    'bottom-right',
                    'middle-left',
                    'middle-right',
                  ]
                : selectedElements.length === 1 &&
                    (selectedElements[0]?.type === 'mermaid' ||
                      selectedElements[0]?.type === 'mindmap')
                  ? ['top-left', 'top-right', 'bottom-left', 'bottom-right']
                  : undefined
            }
            onTransformStart={() => {
              const tr = transformerRef.current;
              const active = tr?.getActiveAnchor() ?? '';
              textTransformAnchorRef.current = active;
              const isSide =
                active === 'middle-left' ||
                active === 'middle-right' ||
                active === 'top-center' ||
                active === 'bottom-center';
              const isCorner =
                active === 'top-left' ||
                active === 'top-right' ||
                active === 'bottom-left' ||
                active === 'bottom-right';
              if (selectedElements.length === 1) {
                const target = selectedElements[0]!;
                const isRichScalable =
                  target.type === 'text' ||
                  target.type === 'sticky' ||
                  target.type === 'shape' ||
                  target.type === 'mindmap';
                if (tr && isRichScalable) {
                  tr.keepRatio(isCorner || !isSide);
                }
                if (
                  isSide &&
                  (target.type === 'text' || target.type === 'sticky' || target.type === 'shape')
                ) {
                  transformSnapshotRef.current = {
                    elementsBefore: { ...docRef.current.elements },
                    touchedIds: new Set([target.id]),
                  };
                } else {
                  transformSnapshotRef.current = null;
                }
              } else {
                transformSnapshotRef.current = null;
              }
            }}
            onTransform={() => {
              const tr = transformerRef.current;
              if (!tr || selectedElements.length !== 1) return;
              const target = selectedElements[0];
              if (!target) return;
              const nodes = tr.nodes();
              const node = nodes[0] as Konva.Group | undefined;
              if (!node) return;

              const curEl = docRef.current.elements[target.id];
              if (!curEl) return;

              const active = textTransformAnchorRef.current;
              const isSide =
                active === 'middle-left' ||
                active === 'middle-right' ||
                active === 'top-center' ||
                active === 'bottom-center';
              const shouldReflowLive =
                isSide &&
                (curEl.type === 'text' || curEl.type === 'sticky' || curEl.type === 'shape');

              if (!shouldReflowLive) {
                const rawSx = node.scaleX();
                const rawSy = node.scaleY();
                if (curEl.type === 'table') {
                  setLiveTransformBox({
                    elementId: curEl.id,
                    x: curEl.x + node.x(),
                    y: curEl.y + node.y(),
                    width: curEl.width * Math.abs(rawSx),
                    height: curEl.height * Math.abs(rawSy),
                    rotation: curEl.rotation ?? 0,
                  });
                } else {
                  const rot = node.rotation();
                  const rad = (rot * Math.PI) / 180;
                  const localOffsetX = rawSx < 0 ? curEl.width * rawSx : 0;
                  const localOffsetY = rawSy < 0 ? curEl.height * rawSy : 0;
                  setLiveTransformBox({
                    elementId: curEl.id,
                    x: node.x() + localOffsetX * Math.cos(rad) - localOffsetY * Math.sin(rad),
                    y: node.y() + localOffsetX * Math.sin(rad) + localOffsetY * Math.cos(rad),
                    width: curEl.width * Math.abs(rawSx),
                    height: curEl.height * Math.abs(rawSy),
                    rotation: rot,
                  });
                }
                return;
              }
              setLiveTransformBox(null);
              const sx = Math.abs(node.scaleX());
              const sy = Math.abs(node.scaleY());
              if (Math.abs(sx - 1) < 0.001 && Math.abs(sy - 1) < 0.001) return;

              // 重置 scale 为 1，改为实时更新真实宽高并重排换行，保证拉宽/拉高全程文字与边框零变形
              node.scaleX(1);
              node.scaleY(1);
              const nextX = Math.round(node.x());
              const nextY = Math.round(node.y());

              if (curEl.type === 'text') {
                const quoteIndent = curEl.blockType === 'quote' ? 12 : 0;
                const curW = Math.max(36, Math.round(curEl.width * sx));
                const curMeasured = measureTextBoxWorldSize(
                  curEl.text,
                  curEl.fontSize,
                  curEl.fontWeight,
                  Math.max(24, curW - quoteIndent)
                );
                const finalW = curMeasured.width + quoteIndent;
                const finalH = curMeasured.height;
                node.width(finalW);
                node.height(finalH);
                const nextDoc: BoardDocumentV1 = {
                  ...docRef.current,
                  elements: {
                    ...docRef.current.elements,
                    [curEl.id]: {
                      ...curEl,
                      x: nextX,
                      y: nextY,
                      width: finalW,
                      height: finalH,
                      fixedWidth: true,
                    },
                  },
                };
                docRef.current = nextDoc;
                setDoc(nextDoc);
              } else {
                const nextW = Math.max(40, Math.round(curEl.width * sx));
                const rawH = Math.max(28, Math.round(curEl.height * sy));
                const nextH =
                  curEl.type === 'sticky'
                    ? Math.max(
                        rawH,
                        estimateMultilineWorldHeight(curEl.text, nextW, curEl.fontSize, 'sticky')
                      )
                    : rawH;
                node.width(nextW);
                node.height(nextH);
                const nextDoc: BoardDocumentV1 = {
                  ...docRef.current,
                  elements: {
                    ...docRef.current.elements,
                    [curEl.id]: {
                      ...curEl,
                      x: nextX,
                      y: nextY,
                      width: nextW,
                      height: nextH,
                    },
                  },
                };
                docRef.current = nextDoc;
                setDoc(nextDoc);
              }

              tr.forceUpdate();
              node.getLayer()?.batchDraw();
              requestAnimationFrame(() => {
                if (transformerRef.current && tr.nodes().length > 0) {
                  tr.forceUpdate();
                  tr.getLayer()?.batchDraw();
                }
              });
            }}
            onTransformEnd={() => {
              const tr = transformerRef.current;
              textTransformAnchorRef.current = '';
              setLiveTransformBox(null);
              if (tr && selectedElements.length === 1) {
                const t = selectedElements[0]?.type;
                if (t === 'text' || t === 'sticky' || t === 'shape' || t === 'mindmap') {
                  tr.keepRatio(selectedHasImage || shiftPressed);
                }
              }
            }}
            borderStroke={selectionColor}
            anchorStroke={selectionColor}
            anchorFill="#FFFFFF"
            anchorSize={7}
            anchorCornerRadius={2}
          />
        </Layer>
      </Stage>

      {/* 悬停超链接文本时的地址提示气泡（未单选该元素时显示 Ctrl+点击提示；单选时下方已有可点击预览条） */}
      {hoveredLinkTip &&
        !textEdit &&
        !(selectedIds.length === 1 && selectedIds[0] === hoveredLinkTip.elementId) && (
          <div
            style={{
              left: Math.max(12, Math.min(stageSize.width - 260, hoveredLinkTip.x)),
              top: Math.max(12, hoveredLinkTip.y),
            }}
            className="pointer-events-none absolute z-40 max-w-[260px] -translate-x-1/2 -translate-y-full truncate rounded-lg border border-[var(--border-default)] bg-[var(--bg-elevated)] px-2.5 py-1 text-[11px] text-[var(--fg-secondary)] shadow-[var(--shadow-md)]"
          >
            {typeof navigator !== 'undefined' && /Mac/i.test(navigator.platform)
              ? t('toolbar.cmdClickOpen')
              : t('toolbar.ctrlClickOpen')}
            {hoveredLinkTip.url}
          </div>
        )}

      {/* 飞书同款无缝就地文本编辑层：完全透明、无边框阴影，直接贴合底层元素与胶囊原位编辑 */}
      {textEdit && (textEdit.singleLine ? (
        <input
          ref={(node) => {
            textEditInputRef.current = node;
          }}
          type="text"
          autoFocus
          value={textEdit.value}
          placeholder={textEdit.elementType === 'connector' ? t('placeholders.enterText') : undefined}
          onMouseDown={() => setTextContextMenu(null)}
          onContextMenu={handleTextEditContextMenu}
          onFocus={(e) => {
            if (textEdit.selectAllOnFocus) {
              e.currentTarget.select();
            } else {
              const len = e.currentTarget.value.length;
              e.currentTarget.setSelectionRange(len, len);
            }
            syncTextEditLineRange(e.currentTarget);
          }}
          onSelect={(e) => syncTextEditLineRange(e.currentTarget)}
          onClick={(e) => syncTextEditLineRange(e.currentTarget)}
          onKeyUp={(e) => syncTextEditLineRange(e.currentTarget)}
          onChange={(e) => {
            updateTextEditValue(e.target.value);
            const node = e.currentTarget;
            syncTextEditLineRange(node);
            requestAnimationFrame(() => {
              if (!node || !node.isConnected) return;
              const sh = node.scrollHeight;
              setTextEdit((prev) =>
                prev && prev.elementType === 'text' && sh > prev.height + 2
                  ? { ...prev, height: sh }
                  : prev
              );
            });
          }}
          onBlur={commitTextEdit}
          onKeyDown={(e) => {
            setTextContextMenu(null);
            if (e.key === 'Escape' && !e.nativeEvent.isComposing) {
              setTextEdit(null);
              setTextContextMenu(null);
            }
            if (e.key === 'Enter' && !e.nativeEvent.isComposing) {
              e.preventDefault();
              commitTextEdit();
            }
          }}
          style={{
            position: 'absolute',
            left: `${textEdit.x}px`,
            top: `${textEdit.y}px`,
            width: `${textEdit.width}px`,
            height: `${textEdit.height}px`,
            padding: `${textEdit.paddingTop}px ${textEdit.paddingRight}px ${textEdit.paddingBottom}px ${textEdit.paddingLeft}px`,
            fontSize: `${textEdit.fontSize}px`,
            lineHeight: `${textEdit.height}px`,
            fontWeight: textEdit.fontWeight ?? 500,
            fontFamily: 'var(--font-ui)',
            color: textEdit.color,
            textAlign: textEdit.align,
            backgroundColor:
              textEdit.elementType === 'connector' ? 'var(--bg-elevated)' : 'transparent',
            transform: textEdit.rotation ? `rotate(${textEdit.rotation}deg)` : undefined,
            transformOrigin: '0 0',
          }}
          className={`selectable-text z-30 outline-none shadow-none ${
            textEdit.elementType === 'connector'
              ? 'rounded-[2px] border-[1.5px] border-[#2563EB] placeholder:text-[var(--fg-muted)]/60'
              : 'border-0'
          }`}
        />
      ) : textEdit.elementType === 'text' ||
        textEdit.elementType === 'sticky' ||
        textEdit.elementType === 'shape' ||
        textEdit.elementType === 'mindmap' ||
        textEdit.elementType === 'table' ? (
        (() => {
          const richEditorNode = (
            <BoardRichTextEditor
              key={`${textEdit.elementId}:${textEdit.mindmapNodeId ?? ''}:${textEdit.tableCell ? `${textEdit.tableCell.row}_${textEdit.tableCell.col}` : ''}`}
              ref={richTextEditRef}
              value={textEdit.value}
              baseInlineStyle={{
                bold:
                  textEdit.fontWeight === 'bold' ||
                  textEdit.fontWeight === 600 ||
                  textEdit.fontWeight === 500,
                italic: Boolean(textEdit.italic),
                underline: Boolean(textEdit.underline),
                strikethrough: Boolean(textEdit.strikethrough),
              }}
              inlineStyles={textEdit.inlineStyles}
              textBackgroundColor={textEdit.backgroundColor}
              selectAllOnFocus={textEdit.selectAllOnFocus}
              onMouseDown={() => setTextContextMenu(null)}
              onContextMenu={(e, hasSelection) => {
                e.preventDefault();
                e.stopPropagation();
                const rect = containerRef.current?.getBoundingClientRect();
                if (!rect) return;
                setTextContextMenu({
                  x: e.clientX - rect.left,
                  y: e.clientY - rect.top,
                  hasSelection,
                });
              }}
              onSelectionChange={(sel) => {
                setTextEditSelection((prev) =>
                  prev && prev.start === sel.start && prev.end === sel.end
                    ? prev
                    : { start: sel.start, end: sel.end }
                );
                setTextEditLineRange((prev) =>
                  prev && prev.startLine === sel.startLine && prev.endLine === sel.endLine
                    ? prev
                    : { startLine: sel.startLine, endLine: sel.endLine }
                );
              }}
              onToggleInlineStyle={handleToggleInlineTextStyle}
              onChange={(nextVal) => {
                updateTextEditValue(nextVal);
                requestAnimationFrame(() => {
                  const contentH = richTextEditRef.current?.measureContentHeight() ?? 0;
                  if (contentH <= 0) return;
                  setTextEdit((prev) => {
                    if (!prev) return prev;
                    if (prev.elementType === 'text' && contentH > prev.height + 2) {
                      return { ...prev, height: contentH };
                    }
                    if (prev.elementType === 'table' && prev.tableCell) {
                      const nextH = Math.max(
                        prev.minHeight ?? prev.height,
                        Math.ceil(contentH + prev.paddingTop + prev.paddingBottom)
                      );
                      if (Math.abs(nextH - prev.height) > 1) {
                        return { ...prev, height: nextH };
                      }
                    }
                    return prev;
                  });
                });
              }}
              onBlur={commitTextEdit}
              onCancel={() => {
                setTextEdit(null);
                setTextContextMenu(null);
                setTextEditSelection(null);
              }}
              onCommit={commitTextEdit}
              style={
                textEdit.verticalCenter
                  ? {
                      width: '100%',
                      maxHeight: '100%',
                      fontSize: `${textEdit.fontSize}px`,
                      lineHeight: textEdit.lineHeight,
                      fontFamily: 'var(--font-ui)',
                      color: textEdit.color,
                      textAlign: textEdit.align,
                      backgroundColor: 'transparent',
                    }
                  : {
                      position: 'absolute',
                      left: `${textEdit.x}px`,
                      top: `${textEdit.y}px`,
                      width: `${textEdit.width}px`,
                      height: `${textEdit.height}px`,
                      padding: `${textEdit.paddingTop}px ${textEdit.paddingRight}px ${textEdit.paddingBottom}px ${textEdit.paddingLeft}px`,
                      fontSize: `${textEdit.fontSize}px`,
                      lineHeight: textEdit.lineHeight,
                      fontFamily: 'var(--font-ui)',
                      color: textEdit.color,
                      textAlign: textEdit.align,
                      backgroundColor: 'transparent',
                      transform: textEdit.rotation ? `rotate(${textEdit.rotation}deg)` : undefined,
                      transformOrigin: '0 0',
                    }
              }
              className={
                textEdit.verticalCenter
                  ? 'overflow-hidden border-0 p-0 outline-none shadow-none'
                  : 'z-30 overflow-hidden border-0 outline-none shadow-none'
              }
            />
          );
          if (textEdit.verticalCenter) {
            return (
              <div
                onMouseDown={(e) => {
                  setTextContextMenu(null);
                  if (e.target === e.currentTarget) {
                    e.preventDefault();
                    richTextEditRef.current?.focus();
                  }
                }}
                style={{
                  position: 'absolute',
                  left: `${textEdit.x}px`,
                  top: `${textEdit.y}px`,
                  width: `${textEdit.width}px`,
                  height: `${textEdit.height}px`,
                  padding: `${textEdit.paddingTop}px ${textEdit.paddingRight}px ${textEdit.paddingBottom}px ${textEdit.paddingLeft}px`,
                  transform: textEdit.rotation ? `rotate(${textEdit.rotation}deg)` : undefined,
                  transformOrigin: '0 0',
                }}
                className="z-30 flex items-center justify-center overflow-hidden"
              >
                {richEditorNode}
              </div>
            );
          }
          return richEditorNode;
        })()
      ) : (
        <textarea
          ref={(node) => {
            textEditInputRef.current = node;
          }}
          autoFocus
          value={textEdit.value}
          onMouseDown={() => setTextContextMenu(null)}
          onContextMenu={handleTextEditContextMenu}
          onFocus={(e) => {
            if (textEdit.selectAllOnFocus) {
              e.currentTarget.select();
            } else {
              const len = e.currentTarget.value.length;
              e.currentTarget.setSelectionRange(len, len);
            }
            syncTextEditLineRange(e.currentTarget);
          }}
          onSelect={(e) => syncTextEditLineRange(e.currentTarget)}
          onClick={(e) => syncTextEditLineRange(e.currentTarget)}
          onKeyUp={(e) => syncTextEditLineRange(e.currentTarget)}
          onChange={(e) => {
            updateTextEditValue(e.target.value);
            syncTextEditLineRange(e.currentTarget);
          }}
          onBlur={commitTextEdit}
          onKeyDown={(e) => {
            setTextContextMenu(null);
            if (e.key === 'Escape' && !e.nativeEvent.isComposing) {
              setTextEdit(null);
              setTextContextMenu(null);
              return;
            }
            if ((e.metaKey || e.ctrlKey) && e.key === 'Enter') {
              commitTextEdit();
            }
          }}
          style={{
            position: 'absolute',
            left: `${textEdit.x}px`,
            top: `${textEdit.y}px`,
            width: `${textEdit.width}px`,
            height: `${textEdit.height}px`,
            padding: `${textEdit.paddingTop}px ${textEdit.paddingRight}px ${textEdit.paddingBottom}px ${textEdit.paddingLeft}px`,
            fontSize: `${textEdit.fontSize}px`,
            lineHeight: textEdit.lineHeight,
            fontWeight: textEdit.fontWeight ?? 'normal',
            fontStyle: textEdit.italic ? 'italic' : 'normal',
            textDecoration:
              [
                textEdit.underline ? 'underline' : '',
                textEdit.strikethrough ? 'line-through' : '',
              ]
                .filter(Boolean)
                .join(' ') || undefined,
            fontFamily: 'var(--font-ui)',
            color: textEdit.color,
            textAlign: textEdit.align,
            overflowWrap: 'anywhere',
            wordBreak: 'break-all',
            backgroundColor: 'transparent',
            transform: textEdit.rotation ? `rotate(${textEdit.rotation}deg)` : undefined,
            transformOrigin: '0 0',
          }}
          className="selectable-text z-30 resize-none overflow-hidden border-0 outline-none shadow-none"
        />
      ))}

      {/* 文本就地编辑右键菜单（替代系统右键面板，与 Sedge 菜单规范统一） */}
      {textEdit && textContextMenu && (() => {
        const menuW = 168;
        const menuH = 152;
        const left = Math.max(8, Math.min(stageSize.width - menuW - 8, textContextMenu.x));
        const top = Math.max(8, Math.min(stageSize.height - menuH - 8, textContextMenu.y));
        return (
          <div
            onMouseDown={(e) => {
              e.preventDefault();
              e.stopPropagation();
            }}
            onContextMenu={(e) => e.preventDefault()}
            style={{ left: `${left}px`, top: `${top}px`, width: `${menuW}px` }}
            className="absolute z-40 rounded-xl border border-[var(--border-default)] bg-[var(--bg-elevated)] p-1.5 font-[family-name:var(--font-ui)] text-[length:var(--text-sm)] text-[var(--fg-primary)] shadow-[var(--shadow-lg)]"
          >
            <button
              type="button"
              disabled={!textContextMenu.hasSelection}
              onMouseDown={(e) => e.preventDefault()}
              onClick={() => void handleTextEditClipboardAction('cut')}
              className="flex w-full items-center justify-between rounded-md px-2.5 py-1.5 text-left transition-colors hover:bg-[var(--bg-hover)] disabled:opacity-40 cursor-pointer"
            >
              <span className="flex min-w-0 items-center gap-2">
                <Scissors className="h-4 w-4 shrink-0 text-[var(--sidebar-icon)]" />
                <span className="truncate">{t('common.cut')}</span>
              </span>
              <span className="shrink-0 whitespace-nowrap font-mono text-[length:var(--text-2xs)] text-[var(--fg-muted)]">Ctrl+X</span>
            </button>
            <button
              type="button"
              disabled={!textContextMenu.hasSelection}
              onMouseDown={(e) => e.preventDefault()}
              onClick={() => void handleTextEditClipboardAction('copy')}
              className="flex w-full items-center justify-between rounded-md px-2.5 py-1.5 text-left transition-colors hover:bg-[var(--bg-hover)] disabled:opacity-40 cursor-pointer"
            >
              <span className="flex min-w-0 items-center gap-2">
                <Copy className="h-4 w-4 shrink-0 text-[var(--sidebar-icon)]" />
                <span className="truncate">{t('common.copy')}</span>
              </span>
              <span className="shrink-0 whitespace-nowrap font-mono text-[length:var(--text-2xs)] text-[var(--fg-muted)]">Ctrl+C</span>
            </button>
            <button
              type="button"
              onMouseDown={(e) => e.preventDefault()}
              onClick={() => void handleTextEditClipboardAction('paste')}
              className="flex w-full items-center justify-between rounded-md px-2.5 py-1.5 text-left transition-colors hover:bg-[var(--bg-hover)] cursor-pointer"
            >
              <span className="flex min-w-0 items-center gap-2">
                <ClipboardPaste className="h-4 w-4 shrink-0 text-[var(--sidebar-icon)]" />
                <span className="truncate">{t('common.paste')}</span>
              </span>
              <span className="shrink-0 whitespace-nowrap font-mono text-[length:var(--text-2xs)] text-[var(--fg-muted)]">Ctrl+V</span>
            </button>
            <div className="my-1 h-px bg-[var(--border-subtle)]" />
            <button
              type="button"
              onMouseDown={(e) => e.preventDefault()}
              onClick={() => void handleTextEditClipboardAction('selectAll')}
              className="flex w-full items-center justify-between rounded-md px-2.5 py-1.5 text-left transition-colors hover:bg-[var(--bg-hover)] cursor-pointer"
            >
              <span className="flex min-w-0 items-center gap-2">
                <CheckSquare className="h-4 w-4 shrink-0 text-[var(--sidebar-icon)]" />
                <span className="truncate">{t('common.selectAll')}</span>
              </span>
              <span className="shrink-0 whitespace-nowrap font-mono text-[length:var(--text-2xs)] text-[var(--fg-muted)]">Ctrl+A</span>
            </button>
          </div>
        );
      })()}

      {/* 右键上下文菜单 */}
      {!readOnlyReason && (
        <BoardContextMenu
          menu={contextMenu}
          containerWidth={stageSize.width}
          containerHeight={stageSize.height}
          selectedCount={selectedElements.length}
          allLocked={allSelectedLocked}
          hasGroup={hasSelectedGroup}
          canPaste={!readOnlyReason}
          onClose={() => setContextMenu(null)}
          onCopy={handleCopySelected}
          onPaste={handlePasteClipboard}
          onDuplicate={handleDuplicateSelected}
          canFormatPaint={canFormatPaintSelected}
          canPasteStyle={Boolean(copiedStyle)}
          onFormatPaint={() => handleStartFormatPainter(false)}
          onCopyStyle={handleCopyStyle}
          onPasteStyle={handlePasteStyle}
          onSelectAll={handleSelectAll}
          onReorderZ={handleReorderZ}
          onGroup={handleGroupSelected}
          onUngroup={handleUngroupSelected}
          onToggleLock={handleToggleLock}
          onDelete={handleDeleteSelected}
          onFitView={handleFitView}
          onCycleGrid={handleCycleGrid}
          canResetImageRatio={selectedElements.some(
            (el) =>
              el.type === 'image' &&
              !el.locked &&
              Boolean(el.naturalWidth && el.naturalHeight)
          )}
          onResetImageRatio={() => {
            commitElementsChange(t('history.restoreImageAspect'), (prev) => {
              let changed = false;
              const nextElements = { ...prev.elements };
              for (const id of selectedIds) {
                const item = nextElements[id];
                if (!item || item.type !== 'image' || item.locked) continue;
                if (!item.naturalWidth || !item.naturalHeight) continue;
                const targetH = Math.max(
                  24,
                  Math.round((item.width * item.naturalHeight) / item.naturalWidth)
                );
                if (Math.abs(targetH - item.height) < 1) continue;
                changed = true;
                nextElements[id] = {
                  ...item,
                  y: Math.round(item.y + (item.height - targetH) / 2),
                  height: targetH,
                };
              }
              return changed ? { ...prev, elements: nextElements } : prev;
            });
          }}
        />
      )}

      {/* 画笔 / 荧光笔 / 橡皮擦底部胶囊工具条 */}
      {!readOnlyReason && (tool === 'pen' || tool === 'highlighter' || tool === 'eraser') && (
        <BoardBrushDock
          activeTool={tool}
          penColor={penColor}
          highlighterColor={highlighterColor}
          penWidth={penWidth}
          toolbarPosition={toolbarPosition}
          isDark={isDark}
          onSelectTool={(nextBrush) => {
            setLastBrushTool(nextBrush);
            setTool(nextBrush);
          }}
          onChangeColor={(color) => {
            if (tool === 'highlighter') setHighlighterColor(color);
            else setPenColor(color);
          }}
          onChangeWidth={setPenWidth}
          onClose={() => {
            setTool('select');
            updateEraserCursorVisual(null);
          }}
        />
      )}

      {/* 锚点拖至空白处释放时的“连接到新节点”快捷浮层 */}
      {!readOnlyReason && quickConnectMenu && (() => {
        const menuW = 204;
        const menuH = 248;
        const left = Math.max(12, Math.min(stageSize.width - menuW - 12, quickConnectMenu.screenX + 8));
        const top = Math.max(12, Math.min(stageSize.height - menuH - 12, quickConnectMenu.screenY - 24));
        const pick = (
          kind: 'rounded-rect' | 'ellipse' | 'diamond' | 'sticky' | 'text' | 'free-line'
        ) => {
          const m = quickConnectMenu;
          setQuickConnectMenu(null);
          spawnConnectedNode(m.startBinding.elementId, m.startBinding.anchor, kind, m.worldPoint);
        };
        return (
          <div
            onMouseDown={(e) => e.stopPropagation()}
            style={{ left: `${left}px`, top: `${top}px`, width: `${menuW}px` }}
            className="absolute z-30 rounded-xl border border-[var(--border-default)] bg-[var(--bg-elevated)] p-1.5 font-[family-name:var(--font-ui)] text-[length:var(--text-sm)] text-[var(--fg-primary)] shadow-[var(--shadow-lg)]"
          >
            <div className="truncate px-2.5 py-1 text-[length:var(--text-xs)] font-medium text-[var(--fg-muted)]">
              {t('tools.connectToNewNode')}
            </div>
            {([
              { id: 'rounded-rect', label: t('tools.roundedRect'), icon: Square },
              { id: 'ellipse', label: t('tools.ellipseState'), icon: CircleIcon },
              { id: 'diamond', label: t('tools.diamondDecision'), icon: Diamond },
              { id: 'sticky', label: t('tools.stickyIdea'), icon: StickyNote },
              { id: 'text', label: t('tools.textBox'), icon: Type },
              { id: 'free-line', label: t('tools.keepLineOnly'), icon: ArrowUpRight },
            ] as const).map((item) => {
              const Icon = item.icon;
              return (
                <button
                  key={item.id}
                  type="button"
                  onClick={() => pick(item.id)}
                  className="flex w-full min-w-0 items-center gap-2 rounded-md px-2.5 py-1.5 text-left text-[var(--fg-primary)] transition-colors hover:bg-[var(--bg-hover)] cursor-pointer"
                >
                  <Icon className="h-4 w-4 shrink-0 text-[var(--sidebar-icon)]" />
                  <span className="truncate">{item.label}</span>
                </button>
              );
            })}
          </div>
        );
      })()}

      {/* 从主工具坞/二级面板拖拽新建元素时的缩放幽灵预览 */}
      {dockDrag?.active && (() => {
        const containerRect = containerRef.current?.getBoundingClientRect();
        if (!containerRect) return null;
        const left = dockDrag.clientX - containerRect.left;
        const top = dockDrag.clientY - containerRect.top;
        const zoom = doc.viewport.zoom;
        const p = dockDrag.payload;
        const baseSize =
          p.kind === 'text'
            ? { w: 140, h: 36 }
            : p.kind === 'sticky'
              ? { w: 200, h: 150 }
              : p.kind === 'shape'
                ? { w: 180, h: 84 }
                : p.kind === 'line'
                  ? { w: 160, h: 48 }
                  : p.kind === 'section'
                  ? { w: 440, h: 300 }
                  : p.kind === 'table'
                    ? { w: 390, h: 132 }
                    : { w: 280, h: 140 };
        const screenW = Math.max(56, Math.min(520, Math.round(baseSize.w * zoom)));
        const screenH = Math.max(30, Math.min(360, Math.round(baseSize.h * zoom)));

        return (
          <div
            aria-hidden="true"
            style={{
              left: `${left}px`,
              top: `${top}px`,
              width: `${screenW}px`,
              height: `${screenH}px`,
            }}
            className={`pointer-events-none absolute z-40 -translate-x-1/2 -translate-y-1/2 transition-opacity duration-100 ${
              dockDrag.overCancelZone ? 'opacity-35 scale-95' : 'opacity-90'
            }`}
          >
            {p.kind === 'sticky' && (
              <div className="flex h-full w-full items-start rounded-xl border border-amber-400/70 bg-amber-100/85 p-3 shadow-md dark:border-amber-400/50 dark:bg-amber-300/25">
                <span className="text-[12px] text-amber-900/70 dark:text-amber-100/80">
                  {t('common.sticky')}
                </span>
              </div>
            )}
            {p.kind === 'text' && (
              <div className="flex h-full w-full items-center justify-center rounded-md border border-dashed border-[var(--accent)] bg-[var(--accent-soft)]/50 px-2">
                <span className="truncate text-[12px] font-medium text-[var(--accent)]">
                  {t('placeholders.enterText')}
                </span>
              </div>
            )}
            {p.kind === 'shape' && (
              <div className="flex h-full w-full items-center justify-center rounded-xl border border-dashed border-[var(--accent)]/80 bg-[var(--bg-elevated)]/80 shadow-sm">
                <ShapeGlyph
                  variant={p.variant}
                  className="h-7 w-7 text-[var(--accent)]"
                  strokeWidth={1.6}
                />
              </div>
            )}
            {p.kind === 'line' && (
              <div className="flex h-full w-full items-center justify-center">
                <svg width="100%" height="100%" viewBox="0 0 160 48" fill="none" className="text-[var(--accent)]">
                  {p.plainLine ? (
                    <line x1="8" y1="24" x2="152" y2="24" stroke="currentColor" strokeWidth="2.2" strokeLinecap="round" />
                  ) : p.routing === 'orthogonal' ? (
                    <>
                      <path d="M 8 10 H 80 V 38 H 148" stroke="currentColor" strokeWidth="2.2" strokeLinecap="round" strokeLinejoin="round" />
                      <path d="M 142 33 L 151 38 L 142 43" stroke="currentColor" strokeWidth="2.2" strokeLinecap="round" strokeLinejoin="round" />
                    </>
                  ) : p.routing === 'curve' ? (
                    <>
                      <path d="M 8 10 C 68 10, 92 38, 148 38" stroke="currentColor" strokeWidth="2.2" strokeLinecap="round" />
                      <path d="M 142 33 L 151 38 L 142 43" stroke="currentColor" strokeWidth="2.2" strokeLinecap="round" strokeLinejoin="round" />
                    </>
                  ) : (
                    <>
                      <line x1="8" y1="24" x2="148" y2="24" stroke="currentColor" strokeWidth="2.2" strokeLinecap="round" />
                      <path d="M 142 19 L 151 24 L 142 29" stroke="currentColor" strokeWidth="2.2" strokeLinecap="round" strokeLinejoin="round" />
                    </>
                  )}
                </svg>
              </div>
            )}
            {p.kind === 'section' && (
              <div className="relative h-full w-full rounded-xl border-2 border-dashed border-[var(--accent)]/70 bg-[var(--accent-soft)]/25">
                <span className="absolute -top-6 left-0 whitespace-nowrap rounded-md border border-[var(--border-default)] bg-[var(--bg-elevated)] px-2 py-0.5 text-[11px] font-medium text-[var(--fg-secondary)] shadow-xs">
                  {t('common.section')}
                </span>
              </div>
            )}
            {p.kind === 'table' && (
              <div className="grid h-full w-full grid-cols-3 grid-rows-3 overflow-hidden rounded-md border border-[var(--accent)]/80 bg-[var(--bg-elevated)]/85 shadow-sm">
                {Array.from({ length: 9 }).map((_, idx) => (
                  <div
                    key={idx}
                    className="border-r border-b border-[var(--border-default)]/80 last:border-r-0"
                  />
                ))}
              </div>
            )}
            {p.kind === 'mindmap' && (
              <div className="flex h-full w-full items-center justify-center gap-2 rounded-xl border border-dashed border-[var(--accent)]/80 bg-[var(--bg-elevated)]/85 shadow-sm">
                <span className="truncate rounded-md bg-[var(--accent-soft)] px-2.5 py-1 text-[11px] font-medium text-[var(--accent)]">
                  {t('tools.mindmap')}
                </span>
              </div>
            )}
          </div>
        );
      })()}

      {/* 主悬浮工具坞（支持底部横向 / 左侧纵向，对标飞书画板交互） */}
      {!readOnlyReason && (() => {
        const isLeftDock = toolbarPosition === 'left';
        const isShapeTool =
          tool === 'shape-rect' || tool === 'shape-ellipse' || tool === 'shape-diamond';
        const isBrushTool = tool === 'pen' || tool === 'highlighter' || tool === 'eraser';
        const connectorOptions: readonly {
          id: 'plain-line' | ConnectorRouting;
          routing: ConnectorRouting;
          plainLine: boolean;
          label: string;
          icon?: typeof ArrowUpRight;
        }[] = [
          { id: 'plain-line', routing: 'straight', plainLine: true, label: t('tools.line') },
          { id: 'straight', routing: 'straight', plainLine: false, label: t('tools.straightConnector'), icon: ArrowUpRight },
          { id: 'orthogonal', routing: 'orthogonal', plainLine: false, label: t('tools.orthogonalConnector'), icon: CornerDownRight },
          { id: 'curve', routing: 'curve', plainLine: false, label: t('tools.curveConnector'), icon: Spline },
        ];
        const activeLineId: 'plain-line' | ConnectorRouting = activeConnectorPlainLine
          ? 'plain-line'
          : activeConnectorRouting;
        const activeConnectorOption =
          connectorOptions.find((opt) => opt.id === activeLineId) ?? connectorOptions[0]!;
        const ActiveConnectorIcon = activeConnectorOption.icon;
        const ActiveBrushIcon =
          lastBrushTool === 'highlighter'
            ? Highlighter
            : lastBrushTool === 'eraser'
              ? Eraser
              : Pencil;
        const activeShapeLabel = getShapeDefinition(activeShapeVariant).label;
        const dividerClass = isLeftDock
          ? 'my-0.5 h-px w-5 bg-[var(--border-subtle)]'
          : 'mx-0.5 h-5 w-px bg-[var(--border-subtle)]';
        const isCompactZoomForDock = stageSize.width < 720;
        const reservedZoomW = isCompactZoomForDock ? 124 : 212;
        const centeredLeft = (stageSize.width - mainDockWidth) / 2;
        const maxLeft = stageSize.width - 16 - reservedZoomW - 12 - mainDockWidth;
        const bottomDockLeft = Math.round(Math.max(16, Math.min(centeredLeft, maxLeft)));
        return (
          <div
            ref={mainDockRef}
            onMouseDown={(e) => e.stopPropagation()}
            style={isLeftDock ? undefined : { left: `${bottomDockLeft}px` }}
            className={`absolute z-20 flex items-center gap-1 rounded-xl border border-[var(--border-default)] bg-[var(--bg-elevated)] font-[family-name:var(--font-ui)] shadow-[var(--shadow-lg)] ${
              isLeftDock
                ? 'left-3 top-1/2 -translate-y-1/2 flex-col px-1.5 py-2'
                : 'bottom-4 flex-row px-2 py-1.5'
            }`}
          >
            {/* 核心构建组：图形二级面板 + 文本 / 便签 / 连线二级面板 / 分区 */}
            <div
              className="relative"
              onMouseEnter={() => openDockMenuByHover('shape')}
              onMouseLeave={scheduleDockMenuClose}
            >
              <button
                type="button"
                title={t('tools.shapeTool', { label: activeShapeLabel })}
                onPointerDown={(e) => startDockDrag({ kind: 'shape', variant: activeShapeVariant }, e)}
                onClick={() => {
                  if (suppressNextDockClickRef.current) return;
                  if (!isShapeTool) {
                    setTool('shape-rect');
                    setShapeMenuOpen(false);
                  } else {
                    setShapeMenuOpen((v) => !v);
                  }
                  setConnectorMenuOpen(false);
                  setBrushMenuOpen(false);
                  setDocRefMenuOpen(false);
                }}
                className={`relative flex h-8 items-center justify-center rounded-lg transition-colors cursor-pointer ${
                  isLeftDock ? 'w-8' : 'gap-0.5 px-1.5'
                } ${
                  isShapeTool
                    ? 'bg-[var(--accent-soft)] text-[var(--accent)]'
                    : 'text-[var(--fg-primary)] hover:bg-[var(--bg-hover)]'
                }`}
              >
                <ShapeGlyph variant={activeShapeVariant} className="h-[18px] w-[18px]" strokeWidth={1.8} />
                {isLeftDock ? (
                  <span className="pointer-events-none absolute right-1 bottom-1 h-1 w-1 rounded-full bg-current opacity-60" />
                ) : (
                  <ChevronDown className="h-3 w-3 opacity-70" />
                )}
              </button>
              {shapeMenuOpen && (
                <div
                  className={`absolute z-30 overflow-hidden rounded-xl border border-[var(--border-default)] bg-[var(--bg-elevated)] p-0 font-[family-name:var(--font-ui)] text-[length:var(--text-sm)] text-[var(--fg-primary)] shadow-[var(--shadow-lg)] ${
                    isLeftDock
                      ? 'left-full top-0 ml-2.5'
                      : 'bottom-11 left-1/2 -translate-x-1/2'
                  }`}
                >
                  <ShapeGridPicker
                    activeVariant={activeShapeVariant}
                    onItemPointerDown={(variant, e) =>
                      startDockDrag({ kind: 'shape', variant }, e)
                    }
                    onSelect={(variant) => {
                      if (suppressNextDockClickRef.current) return;
                      setActiveShapeVariant(variant);
                      setTool('shape-rect');
                      setShapeMenuOpen(false);
                    }}
                  />
                </div>
              )}
            </div>

            {([
              { id: 'text', icon: Type, label: t('tools.textBox') },
              { id: 'sticky', icon: StickyNote, label: t('tools.sticky') },
            ] as const).map((item) => {
              const Icon = item.icon;
              const active = tool === item.id;
              return (
                <button
                  key={item.id}
                  type="button"
                  title={item.label}
                  onPointerDown={(e) => startDockDrag({ kind: item.id }, e)}
                  onClick={() => {
                    if (suppressNextDockClickRef.current) return;
                    setTool(item.id);
                    setShapeMenuOpen(false);
                    setConnectorMenuOpen(false);
                    setBrushMenuOpen(false);
                  }}
                  className={`flex h-8 w-8 items-center justify-center rounded-lg transition-colors cursor-pointer ${
                    active
                      ? 'bg-[var(--accent-soft)] text-[var(--accent)]'
                      : 'text-[var(--fg-primary)] hover:bg-[var(--bg-hover)]'
                  }`}
                >
                  <Icon className="h-4 w-4" />
                </button>
              );
            })}

            {/* 线条与智能连线二级面板（直线 / 直线连接器 / 折线连接器 / 曲线连接器） */}
            <div
              className="relative"
              onMouseEnter={() => openDockMenuByHover('connector')}
              onMouseLeave={scheduleDockMenuClose}
            >
              <button
                type="button"
                title={activeConnectorOption.label}
                onPointerDown={(e) =>
                  startDockDrag(
                    {
                      kind: 'line',
                      routing: activeConnectorOption.routing,
                      plainLine: activeConnectorOption.plainLine,
                    },
                    e
                  )
                }
                onClick={() => {
                  if (suppressNextDockClickRef.current) return;
                  if (tool !== 'connector') {
                    setTool('connector');
                    setConnectorMenuOpen(false);
                  } else {
                    setConnectorMenuOpen((v) => !v);
                  }
                  setShapeMenuOpen(false);
                  setBrushMenuOpen(false);
                  setDocRefMenuOpen(false);
                }}
                className={`relative flex h-8 items-center justify-center rounded-lg transition-colors cursor-pointer ${
                  isLeftDock ? 'w-8' : 'gap-0.5 px-1.5'
                } ${
                  tool === 'connector'
                    ? 'bg-[var(--accent-soft)] text-[var(--accent)]'
                    : 'text-[var(--fg-primary)] hover:bg-[var(--bg-hover)]'
                }`}
              >
                {ActiveConnectorIcon ? (
                  <ActiveConnectorIcon className="h-4 w-4" />
                ) : (
                  <svg width="16" height="16" viewBox="0 0 16 16" fill="none" className="h-4 w-4" aria-hidden="true">
                    <line x1="3" y1="13" x2="13" y2="3" stroke="currentColor" strokeWidth="1.75" strokeLinecap="round" />
                  </svg>
                )}
                {isLeftDock ? (
                  <span className="pointer-events-none absolute right-1 bottom-1 h-1 w-1 rounded-full bg-current opacity-60" />
                ) : (
                  <ChevronDown className="h-3 w-3 opacity-70" />
                )}
              </button>
              {connectorMenuOpen && (
                <div
                  className={`absolute z-30 flex w-48 flex-col gap-0.5 rounded-xl border border-[var(--border-default)] bg-[var(--bg-elevated)] p-1.5 font-[family-name:var(--font-ui)] text-[length:var(--text-sm)] text-[var(--fg-primary)] shadow-[var(--shadow-lg)] ${
                    isLeftDock
                      ? 'left-full top-0 ml-2.5'
                      : 'bottom-11 left-1/2 -translate-x-1/2'
                  }`}
                >
                  {connectorOptions.map((opt) => {
                    const Icon = opt.icon;
                    const active = activeLineId === opt.id;
                    return (
                      <button
                        key={opt.id}
                        type="button"
                        onPointerDown={(e) =>
                          startDockDrag(
                            { kind: 'line', routing: opt.routing, plainLine: opt.plainLine },
                            e
                          )
                        }
                        onClick={() => {
                          if (suppressNextDockClickRef.current) return;
                          setActiveConnectorPlainLine(opt.plainLine);
                          setActiveConnectorRouting(opt.routing);
                          setTool('connector');
                          setConnectorMenuOpen(false);
                        }}
                        className={`flex items-center justify-between rounded-md px-2.5 py-1.5 text-left text-[length:var(--text-sm)] transition-colors cursor-pointer ${
                          active
                            ? 'bg-[var(--accent-soft)] text-[var(--accent)] font-medium'
                            : 'text-[var(--fg-primary)] hover:bg-[var(--bg-hover)]'
                        }`}
                      >
                        <span className="flex items-center gap-2">
                          {Icon ? (
                            <Icon
                              className={`h-4 w-4 shrink-0 ${
                                active ? 'text-[var(--accent)]' : 'text-[var(--sidebar-icon)]'
                              }`}
                            />
                          ) : (
                            <svg
                              width="16"
                              height="16"
                              viewBox="0 0 16 16"
                              fill="none"
                              className={`h-4 w-4 shrink-0 ${
                                active ? 'text-[var(--accent)]' : 'text-[var(--sidebar-icon)]'
                              }`}
                              aria-hidden="true"
                            >
                              <line x1="3" y1="13" x2="13" y2="3" stroke="currentColor" strokeWidth="1.75" strokeLinecap="round" />
                            </svg>
                          )}
                          <span>{opt.label}</span>
                        </span>
                      </button>
                    );
                  })}
                </div>
              )}
            </div>

            {/* 分区容器：自定义拖拽 + 预设比例（16:9 / 4:3 / 1:1 / A4）二级菜单 */}
            <div
              className="relative"
              onMouseEnter={() => openDockMenuByHover('section')}
              onMouseLeave={scheduleDockMenuClose}
            >
              <button
                type="button"
                title={t('tools.sectionContainer')}
                onPointerDown={(e) => startDockDrag({ kind: 'section' }, e)}
                onClick={() => {
                  if (suppressNextDockClickRef.current) return;
                  if (tool !== 'section') {
                    setTool('section');
                    setSectionMenuOpen(false);
                  } else {
                    setSectionMenuOpen((v) => !v);
                  }
                  setShapeMenuOpen(false);
                  setConnectorMenuOpen(false);
                  setBrushMenuOpen(false);
                  setDocRefMenuOpen(false);
                }}
                className={`relative flex h-8 items-center justify-center rounded-lg transition-colors cursor-pointer ${
                  isLeftDock ? 'w-8' : 'gap-0.5 px-1.5'
                } ${
                  tool === 'section' || sectionMenuOpen
                    ? 'bg-[var(--accent-soft)] text-[var(--accent)]'
                    : 'text-[var(--fg-primary)] hover:bg-[var(--bg-hover)]'
                }`}
              >
                <svg width="16" height="16" viewBox="0 0 20 20" fill="none" className="h-4 w-4">
                  <path
                    d="M11 4.5H16C16.8284 4.5 17.5 5.17157 17.5 6V14.5C17.5 15.3284 16.8284 16 16 16H4C3.17157 16 2.5 15.3284 2.5 14.5V11.5"
                    stroke="currentColor"
                    strokeWidth="1.6"
                    strokeLinecap="round"
                    strokeLinejoin="round"
                  />
                  <rect
                    x="2.5"
                    y="3.5"
                    width="6.5"
                    height="4.5"
                    rx="1.2"
                    stroke="currentColor"
                    strokeWidth="1.6"
                  />
                </svg>
                {isLeftDock ? (
                  <span className="pointer-events-none absolute right-1 bottom-1 h-1 w-1 rounded-full bg-current opacity-60" />
                ) : (
                  <ChevronDown className="h-3 w-3 opacity-70" />
                )}
              </button>
              {sectionMenuOpen && (
                <div
                  className={`absolute z-30 w-[228px] rounded-xl border border-[var(--border-default)] bg-[var(--bg-elevated)] p-3 font-[family-name:var(--font-ui)] text-[var(--fg-primary)] shadow-[var(--shadow-lg)] ${
                    isLeftDock
                      ? 'left-full top-0 ml-2.5'
                      : 'bottom-11 left-1/2 -translate-x-1/2'
                  }`}
                >
                  <div className="mb-2.5 flex items-center gap-2">
                    <span className="truncate text-[13px] font-medium text-[var(--fg-primary)]">
                      {t('common.section')}
                    </span>
                    <span className="shrink-0 rounded bg-[var(--bg-hover)] px-1.5 py-0.5 text-[11px] font-medium text-[var(--fg-muted)]">
                      F
                    </span>
                  </div>
                  <div className="grid grid-cols-3 gap-1.5">
                    <button
                      type="button"
                      onClick={() => {
                        setTool('section');
                        setSectionMenuOpen(false);
                      }}
                      className={`flex flex-col items-center justify-center gap-1.5 rounded-lg py-2 text-[12px] transition-colors cursor-pointer ${
                        tool === 'section'
                          ? 'bg-[var(--accent-soft)] text-[var(--accent)]'
                          : 'text-[var(--fg-primary)] hover:bg-[var(--bg-hover)]'
                      }`}
                    >
                      <svg width="20" height="20" viewBox="0 0 20 20" fill="none">
                        <path
                          d="M3 7V5a2 2 0 0 1 2-2h2M13 3h2a2 2 0 0 1 2 2v2M17 13v2a2 2 0 0 1-2 2h-2M7 17H5a2 2 0 0 1-2-2v-2"
                          stroke="currentColor"
                          strokeWidth="1.6"
                          strokeLinecap="round"
                          strokeLinejoin="round"
                        />
                      </svg>
                      <span className="max-w-full truncate px-1">{t('common.custom')}</span>
                    </button>

                    <button
                      type="button"
                      onClick={() => insertPresetSection(960, 540)}
                      className="flex flex-col items-center justify-center gap-1.5 rounded-lg py-2 text-[12px] text-[var(--fg-secondary)] transition-colors hover:bg-[var(--bg-hover)] hover:text-[var(--fg-primary)] cursor-pointer"
                    >
                      <svg width="22" height="20" viewBox="0 0 22 20" fill="none">
                        <rect x="2" y="4.5" width="18" height="11" rx="1.6" stroke="currentColor" strokeWidth="1.6" />
                      </svg>
                      <span>16 : 9</span>
                    </button>

                    <button
                      type="button"
                      onClick={() => insertPresetSection(800, 600)}
                      className="flex flex-col items-center justify-center gap-1.5 rounded-lg py-2 text-[12px] text-[var(--fg-secondary)] transition-colors hover:bg-[var(--bg-hover)] hover:text-[var(--fg-primary)] cursor-pointer"
                    >
                      <svg width="20" height="20" viewBox="0 0 20 20" fill="none">
                        <rect x="2.5" y="4" width="15" height="12" rx="1.6" stroke="currentColor" strokeWidth="1.6" />
                      </svg>
                      <span>4 : 3</span>
                    </button>

                    <button
                      type="button"
                      onClick={() => insertPresetSection(600, 600)}
                      className="flex flex-col items-center justify-center gap-1.5 rounded-lg py-2 text-[12px] text-[var(--fg-secondary)] transition-colors hover:bg-[var(--bg-hover)] hover:text-[var(--fg-primary)] cursor-pointer"
                    >
                      <svg width="20" height="20" viewBox="0 0 20 20" fill="none">
                        <rect x="3.5" y="3.5" width="13" height="13" rx="1.6" stroke="currentColor" strokeWidth="1.6" />
                      </svg>
                      <span>1 : 1</span>
                    </button>

                    <button
                      type="button"
                      onClick={() => insertPresetSection(595, 842)}
                      className="flex flex-col items-center justify-center gap-1.5 rounded-lg py-2 text-[12px] text-[var(--fg-secondary)] transition-colors hover:bg-[var(--bg-hover)] hover:text-[var(--fg-primary)] cursor-pointer"
                    >
                      <svg width="20" height="20" viewBox="0 0 20 20" fill="none">
                        <path
                          d="M5 3.2A1.2 1.2 0 0 1 6.2 2h5.2L15 5.6v11.2a1.2 1.2 0 0 1-1.2 1.2H6.2A1.2 1.2 0 0 1 5 16.8V3.2Z"
                          stroke="currentColor"
                          strokeWidth="1.6"
                          strokeLinejoin="round"
                        />
                        <path d="M11 2v4h4" stroke="currentColor" strokeWidth="1.5" strokeLinejoin="round" />
                      </svg>
                      <span>A4</span>
                    </button>
                  </div>
                </div>
              )}
            </div>

            {/* 表格快捷插入按钮及行列框选二级面板 */}
            <div
              ref={tableMenuRef}
              className="relative"
              onMouseEnter={() => openDockMenuByHover('table')}
              onMouseLeave={scheduleDockMenuClose}
            >
              <button
                type="button"
                title={t('tools.insertTable')}
                aria-label={t('tools.insertTable')}
                aria-expanded={tableMenuOpen}
                onPointerDown={(e) => startDockDrag({ kind: 'table' }, e)}
                onClick={() => {
                  if (suppressNextDockClickRef.current) return;
                  handleInsertTable(3, 3);
                }}
                className={`flex h-8 w-8 items-center justify-center rounded-lg transition-colors cursor-pointer ${
                  tableMenuOpen
                    ? 'bg-[var(--accent-soft)] text-[var(--accent)]'
                    : 'text-[var(--fg-primary)] hover:bg-[var(--bg-hover)]'
                }`}
              >
                <Table2 className="h-4 w-4" />
              </button>
              {tableMenuOpen && (
                <div
                  className={`absolute z-30 ${
                    isLeftDock
                      ? "left-full top-1/2 -translate-y-1/2 ml-2.5 before:content-[''] before:absolute before:inset-y-0 before:-left-3 before:w-3"
                      : "bottom-11 left-1/2 -translate-x-1/2 before:content-[''] before:absolute before:inset-x-0 before:-bottom-3 before:h-3"
                  }`}
                >
                  <TableGridPicker
                    defaultRows={3}
                    defaultCols={3}
                    onSelect={(rows, cols) => {
                      if (suppressNextDockClickRef.current) return;
                      handleInsertTable(rows, cols);
                    }}
                  />
                </div>
              )}
            </div>

            <div className={dividerClass} />

            {/* 自由绘制组：画笔 / 荧光笔 / 橡皮擦二级面板 + 连续绘制锁定 */}
            <div
              className="relative"
              onMouseEnter={() => openDockMenuByHover('brush')}
              onMouseLeave={scheduleDockMenuClose}
            >
              <button
                type="button"
                title={t('tools.freeDraw')}
                onClick={() => {
                  if (!isBrushTool) {
                    setTool(lastBrushTool);
                    setBrushMenuOpen(false);
                  } else {
                    setBrushMenuOpen((v) => !v);
                  }
                  setShapeMenuOpen(false);
                  setConnectorMenuOpen(false);
                  setDocRefMenuOpen(false);
                }}
                className={`relative flex h-8 items-center justify-center rounded-lg transition-colors cursor-pointer ${
                  isLeftDock ? 'w-8' : 'gap-0.5 px-1.5'
                } ${
                  isBrushTool
                    ? 'bg-[var(--accent-soft)] text-[var(--accent)]'
                    : 'text-[var(--fg-primary)] hover:bg-[var(--bg-hover)]'
                }`}
              >
                <ActiveBrushIcon className="h-4 w-4" />
                {isLeftDock ? (
                  <span className="pointer-events-none absolute right-1 bottom-1 h-1 w-1 rounded-full bg-current opacity-60" />
                ) : (
                  <ChevronDown className="h-3 w-3 opacity-70" />
                )}
              </button>
              {brushMenuOpen && (
                <div
                  className={`absolute z-30 flex min-w-44 w-max max-w-[calc(100vw-16px)] flex-col gap-0.5 rounded-xl border border-[var(--border-default)] bg-[var(--bg-elevated)] p-1.5 font-[family-name:var(--font-ui)] text-[length:var(--text-sm)] text-[var(--fg-primary)] shadow-[var(--shadow-lg)] ${
                    isLeftDock
                      ? 'left-full top-0 ml-2.5'
                      : 'bottom-11 left-1/2 -translate-x-1/2'
                  }`}
                >
                  {([
                    { id: 'pen', label: t('tools.pen'), shortcut: 'P', icon: Pencil },
                    { id: 'highlighter', label: t('tools.highlighter'), shortcut: 'M', icon: Highlighter },
                    { id: 'eraser', label: t('tools.eraser'), shortcut: 'E', icon: Eraser },
                  ] as const).map((b) => {
                    const Icon = b.icon;
                    const active = lastBrushTool === b.id;
                    return (
                      <button
                        key={b.id}
                        type="button"
                        onClick={() => {
                          setLastBrushTool(b.id);
                          setTool(b.id);
                          setBrushMenuOpen(false);
                        }}
                        className={`flex items-center justify-between rounded-md px-2.5 py-1.5 text-left text-[length:var(--text-sm)] transition-colors cursor-pointer ${
                          active
                            ? 'bg-[var(--accent-soft)] text-[var(--accent)] font-medium'
                            : 'text-[var(--fg-primary)] hover:bg-[var(--bg-hover)]'
                        }`}
                      >
                        <span className="flex items-center gap-2">
                          <Icon
                            className={`h-4 w-4 shrink-0 ${
                              active ? 'text-[var(--accent)]' : 'text-[var(--sidebar-icon)]'
                            }`}
                          />
                          <span>{b.label}</span>
                        </span>
                        <span className="font-mono text-[length:var(--text-2xs)] text-[var(--fg-muted)]">
                          {b.shortcut}
                        </span>
                      </button>
                    );
                  })}
                </div>
              )}
            </div>

            <div className={dividerClass} />

            {/* 思维导图、图表与媒体引用组 */}
            <div
              className="relative"
              onMouseEnter={() => openDockMenuByHover('mindmap')}
              onMouseLeave={scheduleDockMenuClose}
            >
              <button
                type="button"
                title={t('tools.mindmap')}
                onPointerDown={(e) =>
                  startDockDrag({ kind: 'mindmap', layout: activeMindmapLayout }, e)
                }
                onClick={() => {
                  if (suppressNextDockClickRef.current) return;
                  setMindmapMenuOpen((v) => !v);
                  setShapeMenuOpen(false);
                  setConnectorMenuOpen(false);
                  setSectionMenuOpen(false);
                  setBrushMenuOpen(false);
                  setDocRefMenuOpen(false);
                }}
                className={`relative flex h-8 w-8 items-center justify-center rounded-lg transition-colors cursor-pointer ${
                  mindmapMenuOpen
                    ? 'bg-[var(--accent-soft)] text-[var(--accent)]'
                    : 'text-[var(--fg-primary)] hover:bg-[var(--bg-hover)]'
                }`}
              >
                {/* 飞书风格思维导图工具图标 */}
                <svg width="16" height="16" viewBox="0 0 18 18" fill="none" className="h-4 w-4">
                  <path
                    d="M3.5 9H6.5M6.5 9V4.8C6.5 4.1 7 3.6 7.7 3.6H14.5M6.5 9H14.5M6.5 9V13.2C6.5 13.9 7 14.4 7.7 14.4H14.5"
                    stroke="currentColor"
                    strokeWidth="1.6"
                    strokeLinecap="round"
                    strokeLinejoin="round"
                  />
                  <circle cx="3.5" cy="9" r="1.4" fill="currentColor" />
                </svg>
              </button>
              {mindmapMenuOpen && (
                <div
                  className={`absolute z-30 ${
                    isLeftDock
                      ? 'left-full top-1/2 -translate-y-1/2 ml-2.5'
                      : 'bottom-11 left-1/2 -translate-x-1/2'
                  }`}
                >
                  <MindmapLayoutPicker
                    value={activeMindmapLayout}
                    onItemPointerDown={(layout, e) =>
                      startDockDrag({ kind: 'mindmap', layout }, e)
                    }
                    onSelect={(layout) => {
                      if (suppressNextDockClickRef.current) return;
                      handleInsertMindmap(layout);
                    }}
                  />
                </div>
              )}
            </div>
            <button
              type="button"
              title={t('tools.insertMermaid')}
              onClick={openCreateMermaidModal}
              className="flex h-8 w-8 items-center justify-center rounded-lg text-[var(--fg-primary)] transition-colors hover:bg-[var(--bg-hover)] cursor-pointer"
            >
              <Workflow className="h-4 w-4" />
            </button>
            <button
              type="button"
              title={t('tools.insertImage')}
              onClick={handleInsertImage}
              className="flex h-8 w-8 items-center justify-center rounded-lg text-[var(--fg-primary)] transition-colors hover:bg-[var(--bg-hover)] cursor-pointer"
            >
              <ImageIcon className="h-4 w-4" />
            </button>
            <div
              className="relative"
              onMouseEnter={() => openDockMenuByHover('docRef')}
              onMouseLeave={scheduleDockMenuClose}
            >
              <button
                type="button"
                title={t('tools.embedDoc')}
                onClick={() => {
                  setDocRefMenuOpen((v) => !v);
                  setShapeMenuOpen(false);
                  setConnectorMenuOpen(false);
                  setBrushMenuOpen(false);
                }}
                className={`flex h-8 w-8 items-center justify-center rounded-lg transition-colors cursor-pointer ${
                  docRefMenuOpen
                    ? 'bg-[var(--accent-soft)] text-[var(--accent)]'
                    : 'text-[var(--fg-primary)] hover:bg-[var(--bg-hover)]'
                }`}
              >
                <FileText className="h-4 w-4" />
              </button>
              {docRefMenuOpen && (
                <div
                  className={`absolute z-30 w-[300px] overflow-hidden rounded-xl border border-[var(--border-default)] bg-[var(--bg-elevated)] shadow-[var(--shadow-lg)] ${
                    isLeftDock ? 'left-full bottom-0 ml-2.5' : 'bottom-11 right-0'
                  }`}
                >
                  <WorkspaceDocPickerPanel
                    items={linkSuggestions}
                    excludePath={relativePath}
                    query={docRefQuery}
                    onQueryChange={setDocRefQuery}
                    inputRef={docRefSearchInputRef}
                    emptyText={t('tools.noEmbeddableDocs')}
                    onSelect={(item) => {
                      const matched = linkSuggestions.find(
                        (s) => s.relativePath === item.relativePath
                      );
                      if (matched) handleInsertDocRef(matched);
                    }}
                    onEscape={() => setDocRefMenuOpen(false)}
                  />
                </div>
              )}
            </div>
          </div>
        );
      })()}

      {/* 可折叠画布小地图 */}
      {minimapOpen && (
        <BoardMinimap
          elements={doc.elements}
          viewport={doc.viewport}
          stageWidth={stageSize.width}
          stageHeight={stageSize.height}
          isDark={isDark}
          onPanTo={(nextX, nextY) =>
            setDoc((prev) => ({
              ...prev,
              viewport: { ...prev.viewport, x: nextX, y: nextY },
            }))
          }
        />
      )}

      {/* 右下角缩放控制条（始终显示：窄屏自动收起为单百分比按钮，底部主工具栏弹性左移防重叠） */}
      {(() => {
        const isBrushDockVisible =
          !readOnlyReason && (tool === 'pen' || tool === 'highlighter' || tool === 'eraser');
        const isCompactZoom =
          toolbarPosition === 'bottom'
            ? stageSize.width < 720
            : isBrushDockVisible && stageSize.width < 680;
        const zoomOut = () =>
          setDoc((prev) => ({
            ...prev,
            viewport: { ...prev.viewport, zoom: Math.max(0.2, prev.viewport.zoom / 1.2) },
          }));
        const zoomIn = () =>
          setDoc((prev) => ({
            ...prev,
            viewport: { ...prev.viewport, zoom: Math.min(3.5, prev.viewport.zoom * 1.2) },
          }));

        return (
          <div
            onMouseDown={(e) => e.stopPropagation()}
            className="absolute right-3 bottom-4 z-20 flex items-center gap-1 rounded-xl border border-[var(--border-default)] bg-[var(--bg-elevated)] px-2 py-1.5 font-[family-name:var(--font-ui)] text-[var(--fg-secondary)] shadow-[var(--shadow-lg)]"
          >
            {!readOnlyReason && (
              <>
                <div className="group/panbtn relative">
                  <button
                    type="button"
                    aria-label={t('tools.panCanvas')}
                    onClick={() => {
                      setTool((prev) => (prev === 'pan' ? 'select' : 'pan'));
                      setShapeMenuOpen(false);
                      setConnectorMenuOpen(false);
                      setTableMenuOpen(false);
                      setBrushMenuOpen(false);
                      setDocRefMenuOpen(false);
                      setMindmapMenuOpen(false);
                    }}
                    className={`flex h-8 w-8 items-center justify-center rounded-lg transition-colors cursor-pointer ${
                      tool === 'pan'
                        ? 'bg-[var(--accent-soft)] text-[var(--accent)]'
                        : 'text-[var(--fg-primary)] hover:bg-[var(--bg-hover)]'
                    }`}
                  >
                    <Hand className="h-4 w-4" />
                  </button>
                  <div className="pointer-events-none invisible absolute bottom-full left-1/2 z-50 mb-2.5 -translate-x-1/2 whitespace-nowrap rounded-xl bg-[#1E2430] px-3 py-2 text-[12px] font-medium text-white opacity-0 shadow-lg transition-opacity duration-150 group-hover/panbtn:visible group-hover/panbtn:opacity-100">
                    <span className="inline-flex items-center gap-1.5">
                      <span>{t('tools.panCanvas')}</span>
                      <kbd className="rounded bg-white/15 px-1.5 py-0.5 font-sans text-[11px] font-normal text-white/95">
                        H
                      </kbd>
                      <kbd className="rounded bg-white/15 px-1.5 py-0.5 font-sans text-[11px] font-normal text-white/95">
                        {t('tools.panHintSpace')}
                      </kbd>
                      <kbd className="rounded bg-white/15 px-1.5 py-0.5 font-sans text-[11px] font-normal text-white/95">
                        {t('tools.panHintRightClick')}
                      </kbd>
                    </span>
                    <span
                      aria-hidden="true"
                      className="absolute top-full left-1/2 h-2 w-2 -translate-x-1/2 -translate-y-1 rotate-45 bg-[#1E2430]"
                    />
                  </div>
                </div>
                <div className="mx-0.5 h-4 w-px bg-[var(--border-subtle)]" />
              </>
            )}
            {!isCompactZoom && (
              <button
                type="button"
                title={t('zoom.zoomOut')}
                aria-label={t('zoom.zoomOut')}
                onClick={zoomOut}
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
                title={t('zoom.zoomOptions')}
                onClick={() => setZoomMenuOpen((v) => !v)}
                className={`flex h-8 min-w-12 items-center justify-center rounded-lg px-2 text-center font-mono text-[12px] font-medium tabular-nums transition-colors cursor-pointer ${
                  zoomMenuOpen
                    ? 'bg-[var(--accent-soft)] text-[var(--accent)]'
                    : 'text-[var(--fg-primary)] hover:bg-[var(--bg-hover)]'
                }`}
              >
                {Math.round(doc.viewport.zoom * 100)}%
              </button>
              {zoomMenuOpen && (
                <div
                  onMouseDown={(e) => e.stopPropagation()}
                  className={`absolute bottom-full z-30 pb-2 ${
                    isCompactZoom ? '-right-2' : '-right-11'
                  }`}
                >
                  <div className="w-[236px] rounded-xl border border-[var(--border-default)] bg-[var(--bg-elevated)] p-1.5 font-[family-name:var(--font-ui)] text-[13px] text-[var(--fg-primary)] shadow-[var(--shadow-lg)]">
                    {isCompactZoom && (
                      <>
                        <div className="flex items-center justify-between gap-1 px-1.5 pb-1.5">
                          <button
                            type="button"
                            title={t('zoom.zoomOut')}
                            aria-label={t('zoom.zoomOut')}
                            onClick={zoomOut}
                            className="flex h-7 w-7 items-center justify-center rounded-lg text-[var(--fg-secondary)] transition-colors hover:bg-[var(--bg-hover)] hover:text-[var(--fg-primary)] cursor-pointer"
                          >
                            <ZoomOut className="h-3.5 w-3.5" />
                          </button>
                          <span className="font-mono text-[12px] font-medium tabular-nums text-[var(--fg-muted)]">
                            {Math.round(doc.viewport.zoom * 100)}%
                          </span>
                          <button
                            type="button"
                            title={t('zoom.zoomIn')}
                            aria-label={t('zoom.zoomIn')}
                            onClick={zoomIn}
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
                        setDoc((prev) => ({
                          ...prev,
                          viewport: { ...prev.viewport, zoom: 1 },
                        }));
                        setZoomMenuOpen(false);
                      }}
                      className="flex w-full min-w-0 items-center justify-between gap-2 rounded-lg px-2.5 py-2 text-left transition-colors hover:bg-[var(--bg-hover)] cursor-pointer"
                    >
                      <span className="flex min-w-0 items-center gap-2.5">
                        <Maximize2 className="h-4 w-4 shrink-0 text-[var(--fg-secondary)]" />
                        <span className="truncate">{t('zoom.zoomTo100')}</span>
                      </span>
                      <span className="shrink-0 whitespace-nowrap text-[12px] text-[var(--fg-muted)]">
                        {typeof navigator !== 'undefined' && /Mac/i.test(navigator.platform)
                          ? '⌘ + 0'
                          : 'Ctrl + 0'}
                      </span>
                    </button>
                    <button
                      type="button"
                      onClick={() => {
                        handleFitView();
                        setZoomMenuOpen(false);
                      }}
                      className="flex w-full min-w-0 items-center justify-between gap-2 rounded-lg px-2.5 py-2 text-left transition-colors hover:bg-[var(--bg-hover)] cursor-pointer"
                    >
                      <span className="flex min-w-0 items-center gap-2.5">
                        <Scan className="h-4 w-4 shrink-0 text-[var(--fg-secondary)]" />
                        <span className="truncate">{t('zoom.fitAll')}</span>
                      </span>
                      <span className="shrink-0 whitespace-nowrap text-[12px] text-[var(--fg-muted)]">Shift + 1</span>
                    </button>
                    <button
                      type="button"
                      disabled={selectedIds.length === 0}
                      onClick={() => {
                        handleFitSelection();
                        setZoomMenuOpen(false);
                      }}
                      className="flex w-full min-w-0 items-center justify-between gap-2 rounded-lg px-2.5 py-2 text-left transition-colors hover:bg-[var(--bg-hover)] disabled:cursor-not-allowed disabled:opacity-40 cursor-pointer"
                    >
                      <span className="flex min-w-0 items-center gap-2.5">
                        <MousePointerClick className="h-4 w-4 shrink-0 text-[var(--fg-secondary)]" />
                        <span className="truncate">{t('zoom.fitSelection')}</span>
                      </span>
                      <span className="shrink-0 whitespace-nowrap text-[12px] text-[var(--fg-muted)]">Shift + 2</span>
                    </button>
                  </div>
                </div>
              )}
            </div>
            {!isCompactZoom && (
              <button
                type="button"
                title={t('zoom.zoomIn')}
                aria-label={t('zoom.zoomIn')}
                onClick={zoomIn}
                className="flex h-8 w-8 items-center justify-center rounded-lg transition-colors hover:bg-[var(--bg-hover)] hover:text-[var(--fg-primary)] cursor-pointer"
              >
                <ZoomIn className="h-4 w-4" />
              </button>
            )}
          </div>
        );
      })()}

      {/* Mermaid 图表编辑弹窗（左预览 + 右代码） */}
      <MermaidEditorModal
        open={mermaidModal !== null}
        mode={mermaidModal?.mode ?? 'create'}
        initialCode={mermaidModal?.initialCode}
        initialStyleMode={mermaidModal?.initialStyleMode ?? 'board'}
        isDark={isDark}
        fontFamily={boardFontFamily}
        onClose={() => setMermaidModal(null)}
        onConfirm={handleConfirmMermaidModal}
      />

      {/* 导出图片 / PDF 设置弹窗（样式对标文档导出 Markdown 弹窗） */}
      <BoardExportDialog
        open={exportModalKind !== null}
        kind={exportModalKind ?? 'image'}
        hasSelection={selectedIds.length > 0}
        imagePrefs={imageExportPrefs}
        pdfPrefs={pdfExportPrefs}
        previewUrl={exportPreviewUrl}
        previewMeta={exportPreviewMeta}
        previewIsTransparent={
          exportModalKind === 'image' && imageExportPrefs.background === 'transparent'
        }
        previewLoading={exportPreviewLoading}
        busy={exportBusy}
        copied={exportCopied}
        oversizedWarning={exportOversized}
        onChangeImagePrefs={(patch) => updateImageExportPrefs(patch)}
        onChangePdfPrefs={(patch) => updatePdfExportPrefs(patch)}
        onClose={() => setExportModalKind(null)}
        onCopy={() => void handleDialogCopyToClipboard()}
        onConfirmExport={() => void handleConfirmExport()}
      />

      {/* 快捷复制轻量提示 */}
      {quickCopyNotice && (
        <div className="pointer-events-none fixed bottom-16 left-1/2 z-[140] -translate-x-1/2 rounded-lg border border-[var(--border-default)] bg-[var(--bg-elevated)] px-3.5 py-1.5 font-[family-name:var(--font-ui)] text-[12.5px] font-medium text-[var(--fg-primary)] shadow-lg">
          {quickCopyNotice}
        </div>
      )}
    </div>
  );
};
