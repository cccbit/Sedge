import React, { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import { createPortal } from 'react-dom';
import {
  DndContext,
  PointerSensor,
  useSensor,
  useSensors,
  type DragEndEvent,
} from '@dnd-kit/core';
import {
  flexRender,
  getCoreRowModel,
  useReactTable,
  type CellContext,
  type ColumnDef,
} from '@tanstack/react-table';
import { useVirtualizer } from '@tanstack/react-virtual';
import {
  ArrowDown,
  ArrowDownAZ,
  ArrowLeftToLine,
  ArrowRightToLine,
  ArrowUp,
  ArrowUpAZ,
  ArrowUpDown,
  Calendar,
  Check,
  ChevronDown,
  ChevronLeft,
  ChevronRight,
  ChevronUp,
  ClipboardPaste,
  Copy,
  Download,
  Eye,
  EyeOff,
  FileSpreadsheet,
  Filter,
  GripVertical,
  HelpCircle,
  Kanban,
  LayoutGrid,
  List,
  Lock,
  MoreHorizontal,
  PaintBucket,
  Pencil,
  Pin,
  Plus,
  Redo2,
  Rows3,
  Search,
  Settings,
  Settings2,
  Table2,
  Trash2,
  Undo2,
  Upload,
  WrapText,
  X,
} from 'lucide-react';
import {
  AUTO_UNTITLED_CHANGED_EVENT,
  formatAutoUntitledDisplayName,
  isAutoUntitledPath,
} from '@sedge/core';
import {
  importCsvIntoDatabase,
  inferColumnsFromCsv,
  parseCsv,
  serializeCsv,
} from './csv';
import {
  GalleryCoverImage,
  KanbanDraggableCard,
  KanbanDroppableColumn,
  PILL_COLORS,
} from './DatabaseCards';
import {
  DatabaseCell,
  type DatabaseDocSuggestion,
  type DatabaseTableMeta,
} from './DatabaseCells';
import { DatabaseDetailView } from './DatabaseDetailView';
import { DatabaseEmojiPicker } from './DatabaseEmojiPicker';
import { DatabaseCalendarView, DatabaseListView } from './DatabaseExtraViews';
import {
  AnchoredPopover,
  ColumnTypeIcon,
  DatabaseSelect,
  type AnchorRectLike,
} from './DatabasePopover';
import {
  AUTO_NUMBER_DATE_FORMATS,
  CURRENCY_OPTIONS,
  DEFAULT_AUTO_NUMBER_RULES,
  evaluateFormula,
  formatAutoNumber,
  formatCurrencyDisplay,
  formatFormulaDisplay,
  formatProgressPercent,
} from './formula';
import {
  COLUMN_TYPE_LABELS,
  DEFAULT_STATUS_OPTIONS,
  JsonlDatabaseRepository,
  PILL_COLOR_CLASSES,
  PILL_PALETTE_44,
  formatCellToString,
  getPillSwatchStyle,
  matchesFilter,
  parseDatabaseBundle,
  serializeDatabaseBundle,
} from './repository';
import type {
  AggregationType,
  AutoNumberDateFormat,
  AutoNumberRule,
  CellValue,
  CurrencyCode,
  DatabaseBundle,
  DatabaseColumn,
  DatabaseColumnType,
  DatabaseRecord,
  DatabaseView,
  DatabaseViewType,
  DateFormatType,
  FilterCondition,
  FilterOperator,
  GroupRule,
  NumberFormatType,
  PillColorToken,
  RowColorCondition,
  RowHeightType,
  SelectOption,
  SortRule,
} from './types';
import { createUlid } from './ulid';

export type { DatabaseDocSuggestion };

export interface DatabaseEditorProps {
  readonly relativePath: string;
  readonly documentTitle?: string;
  readonly onRenameTitle?: (nextTitle: string) => void;
  readonly showDatabaseHeader?: boolean;
  /** 紧凑工具栏模式（如嵌入预览时仅显示图标，隐藏按钮文字） */
  readonly compactToolbar?: boolean;
  /** 隐藏内部视图栏右侧「更多操作」按钮（由外层页面工具栏统一承载时开启） */
  readonly hideMoreMenu?: boolean;
  /** 由外层页面工具栏触发的数据库快捷操作 */
  readonly actionRequest?: {
    readonly type: 'copy-markdown' | 'export-csv' | 'import-csv';
    readonly token: number;
  } | null;
  readonly rawContent: string;
  readonly contentRevision: number;
  readonly colorScheme: 'light' | 'dark';
  readonly linkSuggestions?: readonly DatabaseDocSuggestion[];
  readonly onChange: (nextJson: string) => void;
  readonly onOpenLink?: (targetPath: string) => void;
  readonly resolveAssetUrl?: (assetSubPath: string) => Promise<string | null>;
  readonly onRevealAsset?: (assetSubPath: string) => void;
  readonly onExportCsv?: (defaultFileName: string, csvText: string) => Promise<boolean>;
  readonly onOpenAssetPicker?: (
    onSelect: (assetSubPath: string, fileName: string) => void
  ) => void;
}

const DB_EMOJI_PRESETS = [
  '📊', '📋', '🗂️', '📁', '🎯', '✅', '🚀', '💡',
  '📚', '🗓️', '🧾', '🏷️', '🔬', '🛠️', '📦', '🌟',
];



const ROW_HEIGHT_OPTIONS: ReadonlyArray<{
  value: RowHeightType;
  label: string;
  px: number;
  hint?: string;
}> = [
  { value: 'compact', label: '低', px: 32, hint: '32px' },
  { value: 'normal', label: '中等', px: 40, hint: '默认' },
  { value: 'medium', label: '高', px: 56, hint: '56px' },
  { value: 'tall', label: '超高', px: 76, hint: '76px' },
  { value: 'auto', label: '适应内容', px: 40, hint: '自动' },
];

const CELL_FILL_SWATCHES: ReadonlyArray<{ value: string; label: string }> = [
  { value: '#fef2f2', label: '淡红' },
  { value: '#fff7ed', label: '淡橙' },
  { value: '#fefce8', label: '淡黄' },
  { value: '#f0fdf4', label: '淡绿' },
  { value: '#ecfeff', label: '淡青' },
  { value: '#eff6ff', label: '淡蓝' },
  { value: '#f5f3ff', label: '淡紫' },
  { value: '#fdf2f8', label: '淡粉' },
  { value: '#fee2e2', label: '浅红' },
  { value: '#ffedd5', label: '浅橙' },
  { value: '#fef9c3', label: '浅黄' },
  { value: '#dcfce7', label: '浅绿' },
  { value: '#cffafe', label: '浅青' },
  { value: '#dbeafe', label: '浅蓝' },
  { value: '#ede9fe', label: '浅紫' },
  { value: '#fce7f3', label: '浅粉' },
];

const COLUMN_TYPE_GROUPS: ReadonlyArray<{
  group: string;
  types: readonly DatabaseColumnType[];
}> = [
  {
    group: '常规',
    types: ['text', 'number', 'select', 'multi_select', 'date', 'checkbox', 'url', 'attachment', 'formula'],
  },
  {
    group: '业务',
    types: ['email', 'phone', 'rating', 'auto_number', 'location', 'barcode', 'progress', 'currency'],
  },
  {
    group: '高级',
    types: ['relation', 'created_time', 'updated_time'],
  },
];

const PRIMARY_KEY_ALLOWED_TYPES = new Set<DatabaseColumnType>([
  'title',
  'text',
  'number',
  'select',
  'date',
  'url',
  'email',
  'phone',
  'auto_number',
  'formula',
]);

const AGG_OPTIONS_COMMON: Array<{ value: AggregationType; label: string }> = [
  { value: 'none', label: '关闭' },
  { value: 'count_all', label: '总行数' },
  { value: 'count', label: '填写数' },
  { value: 'count_empty', label: '未填数' },
  { value: 'percent_filled', label: '填写率' },
];

const AGG_OPTIONS_NUMBER: Array<{ value: AggregationType; label: string }> = [
  { value: 'sum', label: '求和' },
  { value: 'avg', label: '均值' },
  { value: 'min', label: '最小' },
  { value: 'max', label: '最大' },
  ...AGG_OPTIONS_COMMON,
];

const AGG_OPTIONS_CHECKBOX: Array<{ value: AggregationType; label: string }> = [
  { value: 'checked_count', label: '已勾选' },
  { value: 'checked_percent', label: '完成率' },
  ...AGG_OPTIONS_COMMON,
];

function getAggregationOptions(colType: DatabaseColumnType) {
  if (colType === 'number') return AGG_OPTIONS_NUMBER;
  if (colType === 'checkbox') return AGG_OPTIONS_CHECKBOX;
  return AGG_OPTIONS_COMMON;
}

function getFilterOperatorsForType(colType: DatabaseColumnType): Array<{ value: FilterOperator; label: string }> {
  if (colType === 'checkbox') {
    return [{ value: 'equals', label: '状态为' }];
  }
  if (colType === 'select' || colType === 'status') {
    return [
      { value: 'equals', label: '是' },
      { value: 'not_equals', label: '不是' },
      { value: 'is_empty', label: '为空' },
      { value: 'is_not_empty', label: '非空' },
    ];
  }
  if (colType === 'number' || colType === 'date') {
    return [
      { value: 'equals', label: '等于' },
      { value: 'not_equals', label: '不等于' },
      { value: 'gt', label: colType === 'date' ? '晚于' : '大于' },
      { value: 'lt', label: colType === 'date' ? '早于' : '小于' },
      { value: 'is_empty', label: '为空' },
      { value: 'is_not_empty', label: '非空' },
    ];
  }
  return [
    { value: 'contains', label: '包含' },
    { value: 'equals', label: '等于' },
    { value: 'not_equals', label: '不等于' },
    { value: 'is_empty', label: '为空' },
    { value: 'is_not_empty', label: '非空' },
  ];
}

/**
 * 顶层稳定 TanStack Table cell 渲染器（函数引用永不变化，彻底避免输入框重挂载失焦）
 */
function DatabaseTableCell(ctx: CellContext<DatabaseRecord, unknown>) {
  const col = (ctx.column.columnDef.meta as { column?: DatabaseColumn } | undefined)?.column;
  const meta = ctx.table.options.meta as DatabaseTableMeta | undefined;
  if (!col || !meta) return null;
  return <DatabaseCell record={ctx.row.original} col={col} meta={meta} />;
}

export const DatabaseEditor: React.FC<DatabaseEditorProps> = ({
  relativePath,
  documentTitle,
  onRenameTitle,
  showDatabaseHeader = false,
  compactToolbar = false,
  hideMoreMenu = false,
  actionRequest = null,
  rawContent,
  contentRevision,
  linkSuggestions = [],
  onChange,
  onOpenLink,
  resolveAssetUrl,
  onRevealAsset,
  onExportCsv,
  onOpenAssetPicker,
}) => {
  const lastEmittedRef = useRef<string>('');
  const lastPathRef = useRef<string>(relativePath);
  const emitTimerRef = useRef<number | null>(null);
  const pendingEmitBundleRef = useRef<DatabaseBundle | null>(null);
  const undoStackRef = useRef<DatabaseBundle[]>([]);
  const redoStackRef = useRef<DatabaseBundle[]>([]);
  const [historyTick, setHistoryTick] = useState(0);
  const tableScrollRef = useRef<HTMLDivElement | null>(null);
  const lastSelectedIdxRef = useRef<number | null>(null);
  const pendingFocusRecordIdRef = useRef<string | null>(null);

  // 工具栏锚点 ref
  const iconAnchorRef = useRef<HTMLButtonElement | null>(null);
  const addViewAnchorRef = useRef<HTMLButtonElement | null>(null);
  const viewMenuAnchorRef = useRef<HTMLElement | null>(null);
  const viewSettingsAnchorRef = useRef<HTMLButtonElement | null>(null);
  const filterAnchorRef = useRef<HTMLButtonElement | null>(null);
  const groupAnchorRef = useRef<HTMLButtonElement | null>(null);
  const sortAnchorRef = useRef<HTMLButtonElement | null>(null);
  const fieldsAnchorRef = useRef<HTMLButtonElement | null>(null);
  const rowHeightAnchorRef = useRef<HTMLButtonElement | null>(null);
  const fillColorAnchorRef = useRef<HTMLButtonElement | null>(null);
  const searchAnchorRef = useRef<HTMLButtonElement | null>(null);
  const moreAnchorRef = useRef<HTMLButtonElement | null>(null);
  const addColAnchorRef = useRef<HTMLButtonElement | null>(null);
  const bulkStatusAnchorRef = useRef<HTMLButtonElement | null>(null);
  const headerRefs = useRef<Map<string, HTMLElement>>(new Map());
  const viewTabRefs = useRef<Map<string, HTMLElement>>(new Map());

  const [activeCell, setActiveCell] = useState<{ rowIndex: number; colIndex: number } | null>(null);
  const [cellRange, setCellRange] = useState<{
    startRow: number;
    startCol: number;
    endRow: number;
    endCol: number;
  } | null>(null);
  const isSelectingRangeRef = useRef(false);
  const [selectedRowIds, setSelectedRowIds] = useState<Set<string>>(() => new Set());
  const [columnMenuId, setColumnMenuId] = useState<string | null>(null);
  const [columnMenuMode, setColumnMenuMode] = useState<'menu' | 'edit'>('menu');
  const [inlineRenameColId, setInlineRenameColId] = useState<string | null>(null);
  const [inlineRenameDraft, setInlineRenameDraft] = useState('');
  const columnMenuIdRef = useRef<string | null>(null);
  columnMenuIdRef.current = columnMenuId;
  const [columnMenuAnchorRect, setColumnMenuAnchorRect] = useState<AnchorRectLike | null>(null);
  const [colRenameDraft, setColRenameDraft] = useState('');
  const [colNewOptionLabel, setColNewOptionLabel] = useState('');
  const [colEditDraft, setColEditDraft] = useState<{
    name: string;
    type: DatabaseColumnType;
    defaultValue: string;
    numberFormat: NumberFormatType;
    options: SelectOption[];
    dateFormat: DateFormatType;
    includeTime: boolean;
    defaultToCreateDate: boolean;
    formulaExpression: string;
    autoNumberRules: AutoNumberRule[];
    progressStart: string;
    progressTarget: string;
    decimalPlaces: number;
    currencyCode: CurrencyCode;
  } | null>(null);
  const [draggingAutoRuleId, setDraggingAutoRuleId] = useState<string | null>(null);

  useEffect(() => {
    if (!draggingAutoRuleId) return;
    const onUp = () => setDraggingAutoRuleId(null);
    window.addEventListener('pointerup', onUp);
    window.addEventListener('pointercancel', onUp);
    return () => {
      window.removeEventListener('pointerup', onUp);
      window.removeEventListener('pointercancel', onUp);
    };
  }, [draggingAutoRuleId]);
  const [openColorPicker, setOpenColorPicker] = useState<{
    optId: string;
    rect: { top: number; left: number; right: number; bottom: number };
  } | null>(null);
  const editOptListRef = useRef<HTMLDivElement | null>(null);
  const [editOptDrag, setEditOptDrag] = useState<{
    optId: string;
    startIndex: number;
    targetIndex: number;
    offsetY: number;
    rowStep: number;
  } | null>(null);

  const startEditOptDrag = useCallback(
    (e: React.PointerEvent, optId: string, startIndex: number, optCount: number) => {
      if (e.button !== 0 || optCount < 2) return;
      e.preventDefault();
      e.stopPropagation();
      setOpenColorPicker(null);

      const listEl = editOptListRef.current;
      const rowEls = listEl
        ? Array.from(listEl.querySelectorAll<HTMLElement>('[data-edit-opt-id]'))
        : [];
      let rowStep = 38;
      if (rowEls.length >= 2) {
        const r0 = rowEls[0]!.getBoundingClientRect();
        const r1 = rowEls[1]!.getBoundingClientRect();
        const measured = r1.top - r0.top;
        if (measured > 10) rowStep = measured;
      } else if (rowEls.length === 1) {
        rowStep = rowEls[0]!.getBoundingClientRect().height + 6;
      }

      const startY = e.clientY;
      const minOffset = -startIndex * rowStep;
      const maxOffset = (optCount - 1 - startIndex) * rowStep;
      let latestTarget = startIndex;

      setEditOptDrag({
        optId,
        startIndex,
        targetIndex: startIndex,
        offsetY: 0,
        rowStep,
      });

      const onMove = (ev: PointerEvent) => {
        const rawOffset = ev.clientY - startY;
        const offsetY = Math.max(minOffset, Math.min(maxOffset, rawOffset));
        const deltaSteps = Math.round(offsetY / rowStep);
        const targetIndex = Math.max(0, Math.min(optCount - 1, startIndex + deltaSteps));
        latestTarget = targetIndex;
        setEditOptDrag((prev) => (prev ? { ...prev, offsetY, targetIndex } : prev));
      };

      const onUp = () => {
        window.removeEventListener('pointermove', onMove);
        window.removeEventListener('pointerup', onUp);
        window.removeEventListener('pointercancel', onUp);
        setEditOptDrag(null);
        if (latestTarget !== startIndex) {
          setColEditDraft((prev) => {
            if (!prev) return prev;
            if (startIndex < 0 || startIndex >= prev.options.length) return prev;
            const nextOpts = [...prev.options];
            const [moved] = nextOpts.splice(startIndex, 1);
            if (!moved) return prev;
            nextOpts.splice(latestTarget, 0, moved);
            return { ...prev, options: nextOpts };
          });
        }
      };

      window.addEventListener('pointermove', onMove);
      window.addEventListener('pointerup', onUp);
      window.addEventListener('pointercancel', onUp);
    },
    []
  );

  useEffect(() => {
    if (!openColorPicker) return;
    const onDown = (e: MouseEvent) => {
      const target = e.target as Element | null;
      if (target?.closest('[data-sedge-color-picker]') || target?.closest('[data-sedge-color-trigger]')) {
        return;
      }
      setOpenColorPicker(null);
    };
    const onKey = (e: KeyboardEvent) => {
      if (e.key === 'Escape') {
        e.stopPropagation();
        setOpenColorPicker(null);
      }
    };
    document.addEventListener('mousedown', onDown, true);
    document.addEventListener('keydown', onKey, true);
    return () => {
      document.removeEventListener('mousedown', onDown, true);
      document.removeEventListener('keydown', onKey, true);
    };
  }, [openColorPicker]);
  const [resizingCol, setResizingCol] = useState<{
    colId: string;
    startX: number;
    startWidth: number;
    liveWidth: number;
  } | null>(null);
  const draggingColIdRef = useRef<string | null>(null);
  const [draggingColId, setDraggingColId] = useState<string | null>(null);
  const [selectedColumnId, setSelectedColumnId] = useState<string | null>(null);
  const [dragColOffsetX, setDragColOffsetX] = useState(0);
  const dragColShiftRef = useRef<{
    fromIdx: number;
    toIdx: number;
    width: number;
  } | null>(null);
  const [dragColShiftInfo, setDragColShiftInfo] = useState<{
    fromIdx: number;
    toIdx: number;
    width: number;
  } | null>(null);
  const dragOverColStateRef = useRef<{
    id: string;
    position: 'before' | 'after';
  } | null>(null);
  const [dragOverColState, setDragOverColState] = useState<{
    id: string;
    position: 'before' | 'after';
  } | null>(null);
  const suppressColClickRef = useRef<boolean>(false);
  const draggingRowIdRef = useRef<string | null>(null);
  const [draggingRowId, setDraggingRowId] = useState<string | null>(null);
  const [dragRowOffsetY, setDragRowOffsetY] = useState(0);
  const dragOverRowStateRef = useRef<{
    id: string;
    position: 'before' | 'after';
  } | null>(null);
  const [dragOverRowState, setDragOverRowState] = useState<{
    id: string;
    position: 'before' | 'after';
  } | null>(null);

  const [rowContextMenu, setRowContextMenu] = useState<{
    recordId: string;
    rowIndex: number;
    x: number;
    y: number;
  } | null>(null);

  const initialParsed = useMemo(() => parseDatabaseBundle(rawContent), []);
  const [bundle, setBundle] = useState<DatabaseBundle>(() => initialParsed.bundle);
  const bundleRef = useRef<DatabaseBundle>(bundle);
  bundleRef.current = bundle;

  const [autoUntitledTick, setAutoUntitledTick] = useState(0);
  useEffect(() => {
    const onAutoUntitledChange = () => setAutoUntitledTick((v) => v + 1);
    window.addEventListener(AUTO_UNTITLED_CHANGED_EVENT, onAutoUntitledChange);
    return () => window.removeEventListener(AUTO_UNTITLED_CHANGED_EVENT, onAutoUntitledChange);
  }, []);

  const effectiveTitle = documentTitle ?? bundle.schema.title;
  const [titleDraft, setTitleDraft] = useState(() =>
    isAutoUntitledPath(relativePath)
      ? ''
      : formatAutoUntitledDisplayName(effectiveTitle, relativePath)
  );
  useEffect(() => {
    setTitleDraft(
      isAutoUntitledPath(relativePath)
        ? ''
        : formatAutoUntitledDisplayName(effectiveTitle, relativePath)
    );
  }, [relativePath, effectiveTitle, autoUntitledTick]);

  const commitTitleRename = () => {
    const trimmed = titleDraft.trim();
    if (trimmed && (trimmed !== effectiveTitle || isAutoUntitledPath(relativePath))) {
      mutateBundle((r) => r.updateSchema((s) => ({ ...s, title: trimmed })));
      onRenameTitle?.(trimmed);
    }
  };

  const [readOnlyReason, setReadOnlyReason] = useState<string | undefined>(
    () => initialParsed.readOnlyReason
  );
  const [activeViewId, setActiveViewId] = useState<string>(
    () => initialParsed.bundle.schema.views[0]?.id ?? 'v_table'
  );
  const [quickSearch, setQuickSearch] = useState('');
  const [searchExpanded, setSearchExpanded] = useState(false);
  const [activeSearchMatchIdx, setActiveSearchMatchIdx] = useState(0);
  const searchInputRef = useRef<HTMLInputElement | null>(null);
  const [openToolbarPanel, setOpenToolbarPanel] = useState<
    | null
    | 'icon'
    | 'filter'
    | 'group'
    | 'sort'
    | 'fields'
    | 'row-height'
    | 'fill-color'
    | 'search'
    | 'add-column'
    | 'add-view'
    | 'view-menu'
    | 'view-settings'
    | 'more'
    | 'bulk-status'
  >(null);
  const [openFillColorSwatchRuleId, setOpenFillColorSwatchRuleId] = useState<string | null>(null);
  const [collapsedGroupKeys, setCollapsedGroupKeys] = useState<Set<string>>(() => new Set());
  const [menuViewId, setMenuViewId] = useState<string | null>(null);
  const [viewRenameDraft, setViewRenameDraft] = useState('');
  const [detailRecordId, setDetailRecordId] = useState<string | null>(null);
  const [peekMode, setPeekMode] = useState<'side' | 'center'>('side');
  const [csvModal, setCsvModal] = useState<{
    open: boolean;
    mode: 'import' | 'export';
    text: string;
  }>({ open: false, mode: 'export', text: '' });

  // 新增列表单状态
  const [newColName, setNewColName] = useState('');
  const [newColType, setNewColType] = useState<DatabaseColumnType>('text');

  // 新增视图表单状态
  const [newViewName, setNewViewName] = useState('');
  const [newViewType, setNewViewType] = useState<DatabaseViewType>('table');

  useEffect(() => {
    const pathChanged = lastPathRef.current !== relativePath;
    lastPathRef.current = relativePath;
    if (!pathChanged && rawContent === lastEmittedRef.current) return;
    const parsed = parseDatabaseBundle(rawContent);
    bundleRef.current = parsed.bundle;
    setBundle(parsed.bundle);
    setReadOnlyReason(parsed.readOnlyReason);
    setActiveViewId((prev) =>
      !pathChanged && parsed.bundle.schema.views.some((v) => v.id === prev)
        ? prev
        : parsed.bundle.schema.views[0]?.id ?? 'v_table'
    );
    setDetailRecordId(null);
    if (pathChanged) {
      undoStackRef.current = [];
      redoStackRef.current = [];
      setHistoryTick((t) => t + 1);
      setQuickSearch('');
      setSearchExpanded(false);
      setOpenToolbarPanel(null);
      setColumnMenuId(null);
      setSelectedRowIds(new Set());
      setRowContextMenu(null);
      setCsvModal({ open: false, mode: 'export', text: '' });
    }
  }, [relativePath, contentRevision, rawContent]);

  // 关闭行右键菜单
  useEffect(() => {
    if (!rowContextMenu) return;
    const onClose = () => setRowContextMenu(null);
    const onKey = (e: KeyboardEvent) => {
      if (e.key === 'Escape') setRowContextMenu(null);
    };
    window.addEventListener('mousedown', onClose);
    window.addEventListener('keydown', onKey);
    return () => {
      window.removeEventListener('mousedown', onClose);
      window.removeEventListener('keydown', onKey);
    };
  }, [rowContextMenu]);

  const flushPendingEmit = useCallback(() => {
    if (emitTimerRef.current !== null) {
      window.clearTimeout(emitTimerRef.current);
      emitTimerRef.current = null;
    }
    const pending = pendingEmitBundleRef.current;
    if (!pending) return;
    pendingEmitBundleRef.current = null;
    const serialized = serializeDatabaseBundle(pending);
    lastEmittedRef.current = serialized;
    onChange(serialized);
  }, [onChange]);

  const emitChange = useCallback(
    (nextBundle: DatabaseBundle) => {
      pendingEmitBundleRef.current = nextBundle;
      if (emitTimerRef.current !== null) {
        window.clearTimeout(emitTimerRef.current);
      }
      emitTimerRef.current = window.setTimeout(() => {
        flushPendingEmit();
      }, 300);
    },
    [flushPendingEmit]
  );

  useEffect(() => {
    return () => {
      flushPendingEmit();
    };
  }, [flushPendingEmit]);

  const repo = useMemo(() => new JsonlDatabaseRepository(bundle), [bundle]);

  const activeView: DatabaseView = useMemo(
    () =>
      bundle.schema.views.find((v) => v.id === activeViewId) ??
      bundle.schema.views[0] ?? { id: 'v_table', name: '表格', type: 'table' },
    [bundle.schema.views, activeViewId]
  );

  const visibleColumns = useMemo(() => {
    const hidden = new Set(activeView.hiddenColumnIds ?? []);
    return bundle.schema.columns.filter((c) => c.type === 'title' || !hidden.has(c.id));
  }, [bundle.schema.columns, activeView.hiddenColumnIds]);

  const frozenColumnCount = Math.max(
    1,
    Math.min(visibleColumns.length, activeView.frozenColumnCount ?? 1)
  );
  const frozenLeftOffsets = useMemo(() => {
    const offsets: number[] = [];
    let left = 56; // w-14 左侧序号/手柄列宽
    for (let i = 0; i < frozenColumnCount; i += 1) {
      offsets.push(left);
      const col = visibleColumns[i];
      if (!col) break;
      const w =
        resizingCol && resizingCol.colId === col.id
          ? resizingCol.liveWidth
          : (col.width ?? 160);
      left += w;
    }
    return offsets;
  }, [visibleColumns, frozenColumnCount, resizingCol]);

  const titleColumn = useMemo(
    () =>
      bundle.schema.columns.find((c) => c.type === 'title') ??
      bundle.schema.columns[0] ?? { id: 'col_title', name: '文本', type: 'title' as const },
    [bundle.schema.columns]
  );

  const primaryStatusCol = useMemo(
    () => bundle.schema.columns.find((c) => c.type === 'status' || c.type === 'select') ?? null,
    [bundle.schema.columns]
  );

  const queryResult = useMemo(
    () =>
      repo.queryRecords({
        search: '',
        filters: activeView.filters,
        filterMatchMode: activeView.filterMatchMode,
        sorts: activeView.sorts,
      }),
    [repo, activeView.filters, activeView.filterMatchMode, activeView.sorts]
  );

  const columnAggregations = useMemo(() => {
    const map = new Map<string, string | null>();
    for (const col of visibleColumns) {
      map.set(col.id, repo.computeColumnAggregation(col.id, queryResult.records));
    }
    return map;
  }, [repo, visibleColumns, queryResult.records]);

  const validDocPathSet = useMemo(
    () => new Set(linkSuggestions.map((s) => s.relativePath)),
    [linkSuggestions]
  );

  const mutateBundle = useCallback(
    (updater: (currentRepo: JsonlDatabaseRepository) => DatabaseBundle) => {
      if (readOnlyReason) return;
      const prev = bundleRef.current;
      const freshRepo = new JsonlDatabaseRepository(prev);
      const next = updater(freshRepo);
      if (next !== prev) {
        undoStackRef.current.push(prev);
        if (undoStackRef.current.length > 50) {
          undoStackRef.current.shift();
        }
        redoStackRef.current = [];
        setHistoryTick((t) => t + 1);
      }
      bundleRef.current = next;
      setBundle(next);
      emitChange(next);
    },
    [emitChange, readOnlyReason]
  );

  useEffect(() => {
    if (!relativePath) return;
    const onIconChanged = (e: Event) => {
      const detail = (
        e as CustomEvent<{ relativePath?: string; icon?: string; source?: string }>
      ).detail;
      if (detail?.source !== 'sidebar' || detail.relativePath !== relativePath) return;
      const nextIcon = detail.icon || undefined;
      if ((bundleRef.current.schema.icon || undefined) === nextIcon) return;
      mutateBundle((r) => r.updateSchema((s) => ({ ...s, icon: nextIcon })));
    };
    window.addEventListener('sedge:doc-icon-changed', onIconChanged);
    return () => window.removeEventListener('sedge:doc-icon-changed', onIconChanged);
  }, [relativePath, mutateBundle]);

  const handleUndo = useCallback(() => {
    if (readOnlyReason) return;
    const prev = undoStackRef.current.pop();
    if (!prev) return;
    redoStackRef.current.push(bundleRef.current);
    bundleRef.current = prev;
    setBundle(prev);
    emitChange(prev);
    setHistoryTick((t) => t + 1);
  }, [emitChange, readOnlyReason]);

  const handleRedo = useCallback(() => {
    if (readOnlyReason) return;
    const next = redoStackRef.current.pop();
    if (!next) return;
    undoStackRef.current.push(bundleRef.current);
    bundleRef.current = next;
    setBundle(next);
    emitChange(next);
    setHistoryTick((t) => t + 1);
  }, [emitChange, readOnlyReason]);

  useEffect(() => {
    const onKeyDown = (e: KeyboardEvent) => {
      const mod = e.ctrlKey || e.metaKey;
      if (mod && e.key.toLowerCase() === 's') {
        flushPendingEmit();
        return;
      }
      const target = e.target as HTMLElement | null;
      if (
        target &&
        (target.tagName === 'INPUT' || target.tagName === 'TEXTAREA' || target.isContentEditable)
      ) {
        return;
      }
      if (!mod) return;
      if (e.key.toLowerCase() === 'z' && !e.shiftKey) {
        e.preventDefault();
        handleUndo();
      } else if (e.key.toLowerCase() === 'y' || (e.key.toLowerCase() === 'z' && e.shiftKey)) {
        e.preventDefault();
        handleRedo();
      }
    };
    window.addEventListener('keydown', onKeyDown);
    return () => window.removeEventListener('keydown', onKeyDown);
  }, [handleUndo, handleRedo, flushPendingEmit]);
  void historyTick;

  const updateActiveView = useCallback(
    (patch: Partial<DatabaseView>) => {
      mutateBundle((r) =>
        r.updateSchema((schema) => ({
          ...schema,
          views: schema.views.map((v) => (v.id === activeView.id ? { ...v, ...patch } : v)),
        }))
      );
    },
    [mutateBundle, activeView.id]
  );

  const buildDefaultRecordValues = useCallback(
    (columns: readonly DatabaseColumn[], existingCount: number): Record<string, CellValue> => {
      const values: Record<string, CellValue> = {};
      const now = new Date();
      const nowMs = now.getTime();
      const pad = (n: number) => String(n).padStart(2, '0');
      const todayDate = `${now.getFullYear()}-${pad(now.getMonth() + 1)}-${pad(now.getDate())}`;
      const nowDateTime = `${todayDate} ${pad(now.getHours())}:${pad(now.getMinutes())}`;
      for (const col of columns) {
        if (col.type === 'auto_number') {
          values[col.id] = formatAutoNumber(col.autoNumberRules, existingCount + 1, nowMs);
        } else if (col.type === 'date' && col.defaultToCreateDate) {
          values[col.id] = col.includeTime ? nowDateTime : todayDate;
        } else if (
          col.defaultValue !== undefined &&
          col.defaultValue !== null &&
          col.defaultValue !== ''
        ) {
          values[col.id] = col.defaultValue;
        }
      }
      return values;
    },
    []
  );

  const handleAddRecord = useCallback(
    (presetValues?: Record<string, CellValue>, focusTitle = false) => {
      let createdId: string | null = null;
      mutateBundle((r) => {
        const cur = r.getBundle();
        const defaults = buildDefaultRecordValues(cur.schema.columns, cur.records.length);
        const titleDefault = defaults[titleColumn.id];
        const res = r.insertRecord({
          ...defaults,
          [titleColumn.id]:
            titleDefault !== undefined && titleDefault !== ''
              ? titleDefault
              : focusTitle
                ? ''
                : '未命名记录',
          ...presetValues,
        });
        createdId = res.record.id;
        return res.bundle;
      });
      if (focusTitle && createdId) {
        pendingFocusRecordIdRef.current = createdId;
      }
    },
    [buildDefaultRecordValues, mutateBundle, titleColumn.id]
  );

  const handleInsertRecordAt = useCallback(
    (recordIndex: number) => {
      let createdId: string | null = null;
      mutateBundle((r) => {
        const cur = r.getBundle();
        const defaults = buildDefaultRecordValues(cur.schema.columns, cur.records.length);
        const res = r.insertRecordAt(recordIndex, {
          [titleColumn.id]: '',
          ...defaults,
        });
        createdId = res.record.id;
        return res.bundle;
      });
      if (createdId) {
        pendingFocusRecordIdRef.current = createdId;
      }
    },
    [buildDefaultRecordValues, mutateBundle, titleColumn.id]
  );

  const makeUniqueColumnName = (baseName: string, columns: readonly DatabaseColumn[]) => {
    const existingNames = new Set(columns.map((c) => c.name));
    if (!existingNames.has(baseName)) return baseName;
    let suffix = 2;
    while (existingNames.has(`${baseName} ${suffix}`)) {
      suffix += 1;
    }
    return `${baseName} ${suffix}`;
  };

  const handleAddColumn = () => {
    const baseName = newColName.trim() || COLUMN_TYPE_LABELS[newColType];
    const name = makeUniqueColumnName(baseName, bundleRef.current.schema.columns);
    const col: DatabaseColumn = {
      id: createUlid('col'),
      name,
      type: newColType,
      width: 160,
      options:
        newColType === 'status'
          ? [...DEFAULT_STATUS_OPTIONS]
          : newColType === 'select' || newColType === 'multi_select'
            ? [{ id: createUlid('opt'), label: '选项 1', color: 'blue' }]
            : undefined,
      aggregation: newColType === 'number' ? 'sum' : 'none',
    };
    mutateBundle((r) => r.updateSchema((s) => ({ ...s, columns: [...s.columns, col] })));
    setNewColName('');
    setOpenToolbarPanel(null);
  };

  const handleDuplicateColumn = useCallback(
    (colId: string) => {
      mutateBundle((r) =>
        r.updateSchema((s) => {
          const idx = s.columns.findIndex((c) => c.id === colId);
          if (idx === -1) return s;
          const src = s.columns[idx]!;
          const baseName = src.name.replace(/\s+\d+$/, '').trim() || src.name;
          const copy: DatabaseColumn = {
            ...src,
            id: createUlid('col'),
            name: makeUniqueColumnName(baseName, s.columns),
            type: src.type === 'title' ? 'text' : src.type,
            options: src.options ? src.options.map((o) => ({ ...o })) : undefined,
          };
          const next = [...s.columns];
          next.splice(idx + 1, 0, copy);
          return { ...s, columns: next };
        })
      );
      setColumnMenuId(null);
    },
    [mutateBundle]
  );

  const handleRenameColumn = (colId: string, nextName: string) => {
    const trimmed = nextName.trim();
    if (!trimmed) return;
    mutateBundle((r) =>
      r.updateSchema((s) => ({
        ...s,
        columns: s.columns.map((c) => (c.id === colId ? { ...c, name: trimmed } : c)),
      }))
    );
  };

  const handleChangeColumnType = (colId: string, nextType: DatabaseColumnType) => {
    mutateBundle((r) =>
      r.updateSchema((s) => ({
        ...s,
        columns: s.columns.map((c) => {
          if (c.id !== colId || c.type === 'title') return c;
          const needsOptions =
            nextType === 'select' || nextType === 'multi_select' || nextType === 'status';
          const options = needsOptions
            ? c.options && c.options.length > 0
              ? c.options
              : nextType === 'status'
                ? [...DEFAULT_STATUS_OPTIONS]
                : [{ id: createUlid('opt'), label: '选项 1', color: 'blue' as const }]
            : c.options;
          return {
            ...c,
            type: nextType,
            options,
            aggregation: nextType === 'number' ? 'sum' : 'none',
          };
        }),
      }))
    );
  };

  const handleMoveColumn = (colId: string, direction: -1 | 1) => {
    mutateBundle((r) =>
      r.updateSchema((s) => {
        const idx = s.columns.findIndex((c) => c.id === colId);
        const targetIdx = idx + direction;
        if (idx === -1 || targetIdx < 0 || targetIdx >= s.columns.length) return s;
        const nextCols = [...s.columns];
        const [moved] = nextCols.splice(idx, 1);
        nextCols.splice(targetIdx, 0, moved!);
        return { ...s, columns: nextCols };
      })
    );
  };

  const handleDeleteColumn = (colId: string) => {
    mutateBundle((r) =>
      r.updateSchema((s) => ({
        ...s,
        columns: s.columns.filter((c) => c.id !== colId || c.type === 'title'),
        views: s.views.map((v) => ({
          ...v,
          hiddenColumnIds: (v.hiddenColumnIds ?? []).filter((id) => id !== colId),
          filters: (v.filters ?? []).filter((f) => f.columnId !== colId),
          sorts: (v.sorts ?? []).filter((sr) => sr.columnId !== colId),
          groups: (v.groups ?? []).filter((g) => g.columnId !== colId),
          groupByColumnId: v.groupByColumnId === colId ? undefined : v.groupByColumnId,
        })),
      }))
    );
    setColumnMenuId(null);
  };

  const handleCreateOption = useCallback(
    (colId: string, label: string, color?: PillColorToken): SelectOption | null => {
      const trimmed = label.trim();
      if (!trimmed) return null;
      let created: SelectOption | null = null;
      mutateBundle((r) =>
        r.updateSchema((s) => ({
          ...s,
          columns: s.columns.map((c) => {
            if (c.id !== colId) return c;
            const opts = c.options ?? [];
            const opt: SelectOption = {
              id: createUlid('opt'),
              label: trimmed,
              color: color ?? PILL_COLORS[opts.length % PILL_COLORS.length]!,
            };
            created = opt;
            return { ...c, options: [...opts, opt] };
          }),
        }))
      );
      setColNewOptionLabel('');
      return created;
    },
    [mutateBundle]
  );

  const handleRenameOption = useCallback(
    (colId: string, optionId: string, label: string) => {
      mutateBundle((r) => r.renameSelectOption(colId, optionId, label));
    },
    [mutateBundle]
  );

  const handleRecolorOption = useCallback(
    (colId: string, optionId: string, color: PillColorToken) => {
      mutateBundle((r) => r.updateOptionColor(colId, optionId, color));
    },
    [mutateBundle]
  );

  const handleDeleteOption = useCallback(
    (colId: string, optionId: string) => {
      mutateBundle((r) =>
        r.updateSchema((s) => ({
          ...s,
          columns: s.columns.map((c) =>
            c.id === colId
              ? { ...c, options: (c.options ?? []).filter((o) => o.id !== optionId) }
              : c
          ),
        }))
      );
    },
    [mutateBundle]
  );

  const handleQuickSortColumn = useCallback(
    (colId: string, direction: 'asc' | 'desc') => {
      const others = (activeView.sorts ?? []).filter((s) => s.columnId !== colId);
      updateActiveView({ sorts: [{ columnId: colId, direction }, ...others] });
      setColumnMenuId(null);
    },
    [activeView.sorts, updateActiveView]
  );

  useEffect(() => {
    if (!resizingCol) return;
    const onMouseMove = (e: MouseEvent) => {
      const nextWidth = Math.max(
        96,
        Math.min(600, Math.round(resizingCol.startWidth + (e.clientX - resizingCol.startX)))
      );
      setResizingCol((prev) => (prev ? { ...prev, liveWidth: nextWidth } : null));
    };
    const onMouseUp = () => {
      const finalWidth = resizingCol.liveWidth;
      const targetId = resizingCol.colId;
      setResizingCol(null);
      mutateBundle((r) =>
        r.updateSchema((s) => ({
          ...s,
          columns: s.columns.map((c) => (c.id === targetId ? { ...c, width: finalWidth } : c)),
        }))
      );
    };
    window.addEventListener('mousemove', onMouseMove);
    window.addEventListener('mouseup', onMouseUp);
    return () => {
      window.removeEventListener('mousemove', onMouseMove);
      window.removeEventListener('mouseup', onMouseUp);
    };
  }, [resizingCol, mutateBundle]);

  const handleReorderColumn = useCallback(
    (sourceColId: string, targetColId: string, position: 'before' | 'after' = 'before') => {
      if (sourceColId === targetColId) return;
      mutateBundle((r) =>
        r.updateSchema((s) => {
          const fromIdx = s.columns.findIndex((c) => c.id === sourceColId);
          const toIdx = s.columns.findIndex((c) => c.id === targetColId);
          if (fromIdx === -1 || toIdx === -1) return s;
          const next = [...s.columns];
          const [moved] = next.splice(fromIdx, 1);
          let insertIdx = next.findIndex((c) => c.id === targetColId);
          if (position === 'after') insertIdx += 1;
          next.splice(insertIdx, 0, moved!);
          return { ...s, columns: next };
        })
      );
    },
    [mutateBundle]
  );

  const handleInsertColumnRelative = useCallback(
    (targetColId: string, side: 'left' | 'right') => {
      const newId = createUlid('col');
      const existingNames = new Set(bundleRef.current.schema.columns.map((c) => c.name));
      let idx = 1;
      let candidate = `文本 ${idx}`;
      while (existingNames.has(candidate)) {
        idx += 1;
        candidate = `文本 ${idx}`;
      }
      const newCol: DatabaseColumn = {
        id: newId,
        name: candidate,
        type: 'text',
        width: 160,
      };
      mutateBundle((r) =>
        r.updateSchema((s) => {
          const pos = s.columns.findIndex((c) => c.id === targetColId);
          if (pos === -1) return s;
          const nextCols = [...s.columns];
          const insertAt = side === 'left' ? pos : pos + 1;
          nextCols.splice(insertAt, 0, newCol);
          return { ...s, columns: nextCols };
        })
      );
      setInlineRenameColId(newId);
      setInlineRenameDraft(candidate);
    },
    [mutateBundle]
  );

  const startColumnDrag = useCallback(
    (colId: string, e: React.PointerEvent<HTMLElement>) => {
      if (e.button !== 0 || readOnlyReason) return;
      const startX = e.clientX;
      const startY = e.clientY;
      let started = false;
      let prevCursor = '';
      let prevUserSelect = '';
      let snapshot: Array<{ id: string; left: number; width: number; centerX: number; isTitle: boolean }> = [];
      let fromIdx = -1;
      let dragW = 0;

      const cleanup = () => {
        window.removeEventListener('pointermove', onPointerMove);
        window.removeEventListener('pointerup', onPointerUp);
        window.removeEventListener('pointercancel', onPointerCancel);
        if (started) {
          document.body.style.cursor = prevCursor;
          document.body.style.userSelect = prevUserSelect;
        }
        draggingColIdRef.current = null;
        dragColShiftRef.current = null;
        dragOverColStateRef.current = null;
        setDraggingColId(null);
        setDragColOffsetX(0);
        setDragColShiftInfo(null);
        setDragOverColState(null);
      };

      const onPointerMove = (ev: PointerEvent) => {
        if (!started) {
          if (Math.hypot(ev.clientX - startX, ev.clientY - startY) < 5) return;
          started = true;
          suppressColClickRef.current = true;
          setSelectedColumnId(colId);
          setActiveCell(null);
          setSelectedRowIds((prev) => (prev.size > 0 ? new Set() : prev));
          if (document.activeElement instanceof HTMLElement) {
            document.activeElement.blur();
          }
          window.getSelection()?.removeAllRanges();

          // 仅在当前表格滚动容器内快照各列原始几何信息（避免匹配到其他标签页或分屏中的表格）
          const container = tableScrollRef.current;
          const headerNodes = container
            ? Array.from(container.querySelectorAll<HTMLElement>('[data-db-col-id]'))
            : [];
          snapshot = headerNodes.map((node) => {
            const id = node.dataset.dbColId ?? '';
            const rect = node.getBoundingClientRect();
            const colDef = bundleRef.current.schema.columns.find((c) => c.id === id);
            return {
              id,
              left: rect.left,
              width: rect.width,
              centerX: rect.left + rect.width / 2,
              isTitle: colDef?.type === 'title',
            };
          });
          fromIdx = snapshot.findIndex((item) => item.id === colId);
          dragW = fromIdx !== -1 ? snapshot[fromIdx]!.width : 160;

          draggingColIdRef.current = colId;
          const initShift = { fromIdx, toIdx: fromIdx, width: dragW };
          dragColShiftRef.current = initShift;
          setDraggingColId(colId);
          setDragColShiftInfo(initShift);

          prevCursor = document.body.style.cursor;
          prevUserSelect = document.body.style.userSelect;
          document.body.style.cursor = 'grabbing';
          document.body.style.userSelect = 'none';
        }

        const offsetX = ev.clientX - startX;
        setDragColOffsetX(offsetX);

        if (fromIdx === -1 || snapshot.length === 0) return;

        // 按被拖动列的前缘（右缘/左缘）与目标列中点比较，刚拖到对方一半宽度就立即替补让位
        const firstMovableIdx = snapshot.findIndex((item) => !item.isTitle);
        const minIdx = firstMovableIdx === -1 ? 0 : firstMovableIdx;
        const dragStartLeft = snapshot[fromIdx]!.left;
        const dragRightEdge = dragStartLeft + dragW + offsetX;
        const dragLeftEdge = dragStartLeft + offsetX;
        let toIdx = fromIdx;
        if (offsetX > 0) {
          for (let j = fromIdx + 1; j < snapshot.length; j += 1) {
            if (dragRightEdge > snapshot[j]!.centerX) {
              toIdx = j;
            } else {
              break;
            }
          }
        } else if (offsetX < 0) {
          for (let j = fromIdx - 1; j >= minIdx; j -= 1) {
            if (dragLeftEdge < snapshot[j]!.centerX) {
              toIdx = j;
            } else {
              break;
            }
          }
        }

        const cur = dragColShiftRef.current;
        if (!cur || cur.toIdx !== toIdx) {
          const nextShift = { fromIdx, toIdx, width: dragW };
          dragColShiftRef.current = nextShift;
          setDragColShiftInfo(nextShift);

          if (toIdx !== fromIdx) {
            const targetSnap = snapshot[toIdx]!;
            const nextOver = {
              id: targetSnap.id,
              position: (toIdx > fromIdx ? 'after' : 'before') as 'before' | 'after',
            };
            dragOverColStateRef.current = nextOver;
            setDragOverColState(nextOver);
          } else {
            dragOverColStateRef.current = null;
            setDragOverColState(null);
          }
        }
      };

      const onPointerUp = () => {
        const wasStarted = started;
        const src = draggingColIdRef.current;
        const target = dragOverColStateRef.current;
        cleanup();
        if (wasStarted) {
          window.setTimeout(() => {
            suppressColClickRef.current = false;
          }, 0);
          if (src && target && src !== target.id) {
            handleReorderColumn(src, target.id, target.position);
          }
        }
      };

      const onPointerCancel = () => {
        const wasStarted = started;
        cleanup();
        if (wasStarted) {
          window.setTimeout(() => {
            suppressColClickRef.current = false;
          }, 0);
        }
      };

      window.addEventListener('pointermove', onPointerMove);
      window.addEventListener('pointerup', onPointerUp);
      window.addEventListener('pointercancel', onPointerCancel);
    },
    [handleReorderColumn, readOnlyReason]
  );

  const handleReorderRow = useCallback(
    (sourceRowId: string, targetRowId: string, position: 'before' | 'after') => {
      if (sourceRowId === targetRowId) return;
      mutateBundle((r) => {
        const cur = r.getBundle();
        const fromIdx = cur.records.findIndex((rec) => rec.id === sourceRowId);
        const toIdx = cur.records.findIndex((rec) => rec.id === targetRowId);
        if (fromIdx === -1 || toIdx === -1) return cur;
        const nextRecords = [...cur.records];
        const [moved] = nextRecords.splice(fromIdx, 1);
        let insertIdx = nextRecords.findIndex((rec) => rec.id === targetRowId);
        if (position === 'after') insertIdx += 1;
        nextRecords.splice(insertIdx, 0, moved!);
        return { ...cur, records: nextRecords };
      });
    },
    [mutateBundle]
  );

  const startRowDrag = useCallback(
    (rowId: string, e: React.PointerEvent<HTMLButtonElement>) => {
      if (e.button !== 0 || readOnlyReason) return;
      e.preventDefault();
      e.stopPropagation();

      const startY = e.clientY;
      setActiveCell(null);
      setSelectedColumnId(null);
      setSelectedRowIds((prev) => (prev.size > 0 ? new Set() : prev));
      if (document.activeElement instanceof HTMLElement) {
        document.activeElement.blur();
      }
      window.getSelection()?.removeAllRanges();
      draggingRowIdRef.current = rowId;
      dragOverRowStateRef.current = null;
      setDraggingRowId(rowId);
      setDragRowOffsetY(0);
      setDragOverRowState(null);

      const prevCursor = document.body.style.cursor;
      const prevUserSelect = document.body.style.userSelect;
      document.body.style.cursor = 'grabbing';
      document.body.style.userSelect = 'none';

      const cleanup = () => {
        window.removeEventListener('pointermove', onPointerMove);
        window.removeEventListener('pointerup', onPointerUp);
        window.removeEventListener('pointercancel', onPointerCancel);
        document.body.style.cursor = prevCursor;
        document.body.style.userSelect = prevUserSelect;
        draggingRowIdRef.current = null;
        dragOverRowStateRef.current = null;
        setDraggingRowId(null);
        setDragRowOffsetY(0);
        setDragOverRowState(null);
      };

      const onPointerMove = (ev: PointerEvent) => {
        setDragRowOffsetY(ev.clientY - startY);
        const el = document.elementFromPoint(ev.clientX, ev.clientY);
        const rowEl = el?.closest('[data-db-row-id]') as HTMLElement | null;
        const targetId = rowEl?.dataset.dbRowId ?? null;
        if (!rowEl || !targetId || targetId === draggingRowIdRef.current) {
          if (dragOverRowStateRef.current) {
            dragOverRowStateRef.current = null;
            setDragOverRowState(null);
          }
          return;
        }
        const rect = rowEl.getBoundingClientRect();
        const position: 'before' | 'after' =
          ev.clientY - rect.top < rect.height / 2 ? 'before' : 'after';
        const cur = dragOverRowStateRef.current;
        if (!cur || cur.id !== targetId || cur.position !== position) {
          const next = { id: targetId, position };
          dragOverRowStateRef.current = next;
          setDragOverRowState(next);
        }
      };

      const onPointerUp = () => {
        const src = draggingRowIdRef.current;
        const target = dragOverRowStateRef.current;
        cleanup();
        if (src && target && src !== target.id) {
          handleReorderRow(src, target.id, target.position);
        }
      };

      const onPointerCancel = () => {
        cleanup();
      };

      window.addEventListener('pointermove', onPointerMove);
      window.addEventListener('pointerup', onPointerUp);
      window.addEventListener('pointercancel', onPointerCancel);
    },
    [handleReorderRow, readOnlyReason]
  );

  const handleAutoFitColumnWidth = useCallback(
    (colId: string) => {
      const col = bundleRef.current.schema.columns.find((c) => c.id === colId);
      if (!col) return;
      let maxChars = col.name.length + 2;
      for (const rec of bundleRef.current.records.slice(0, 200)) {
        const str = formatCellToString(col, rec.values[col.id]);
        if (str.length > maxChars) maxChars = str.length;
      }
      const estimated = Math.max(104, Math.min(480, Math.round(maxChars * 9 + 44)));
      mutateBundle((r) =>
        r.updateSchema((s) => ({
          ...s,
          columns: s.columns.map((c) => (c.id === colId ? { ...c, width: estimated } : c)),
        }))
      );
    },
    [mutateBundle]
  );

  const handleAddView = () => {
    const name =
      newViewName.trim() ||
      (newViewType === 'kanban'
        ? '看板'
        : newViewType === 'gallery'
          ? '画册'
          : newViewType === 'calendar'
            ? '日历'
            : newViewType === 'list'
              ? '清单'
              : '表格');
    const groupCol = bundle.schema.columns.find((c) => c.type === 'status' || c.type === 'select');
    const dateCol = bundle.schema.columns.find((c) => c.type === 'date');
    const attachCol = bundle.schema.columns.find((c) => c.type === 'attachment');
    const view: DatabaseView = {
      id: createUlid('view'),
      name,
      type: newViewType,
      groupByColumnId: newViewType === 'kanban' ? groupCol?.id : undefined,
      dateColumnId: newViewType === 'calendar' ? dateCol?.id : undefined,
      galleryCoverColumnId: newViewType === 'gallery' ? attachCol?.id : undefined,
      galleryCoverFit: 'cover',
      galleryCardSize: 'md',
      filters: [],
      filterMatchMode: 'and',
      sorts: [],
      hiddenColumnIds: [],
    };
    mutateBundle((r) => r.updateSchema((s) => ({ ...s, views: [...s.views, view] })));
    setActiveViewId(view.id);
    setNewViewName('');
    setOpenToolbarPanel(null);
  };

  const handleRenameView = (viewId: string, nextName: string) => {
    const trimmed = nextName.trim();
    if (!trimmed) return;
    mutateBundle((r) =>
      r.updateSchema((s) => ({
        ...s,
        views: s.views.map((v) => (v.id === viewId ? { ...v, name: trimmed } : v)),
      }))
    );
  };

  const handleDuplicateView = (viewId: string) => {
    const src = bundle.schema.views.find((v) => v.id === viewId);
    if (!src) return;
    const copy: DatabaseView = {
      ...src,
      id: createUlid('view'),
      name: `${src.name} 副本`,
      hiddenColumnIds: src.hiddenColumnIds ? [...src.hiddenColumnIds] : [],
      filters: src.filters ? src.filters.map((f) => ({ ...f, id: createUlid('flt') })) : [],
      sorts: src.sorts ? src.sorts.map((sr) => ({ ...sr })) : [],
    };
    mutateBundle((r) => {
      const idx = r.getBundle().schema.views.findIndex((v) => v.id === viewId);
      return r.updateSchema((s) => {
        const nextViews = [...s.views];
        nextViews.splice(idx + 1, 0, copy);
        return { ...s, views: nextViews };
      });
    });
    setActiveViewId(copy.id);
    setOpenToolbarPanel(null);
  };

  const handleMoveView = (viewId: string, direction: -1 | 1) => {
    mutateBundle((r) =>
      r.updateSchema((s) => {
        const idx = s.views.findIndex((v) => v.id === viewId);
        const targetIdx = idx + direction;
        if (idx === -1 || targetIdx < 0 || targetIdx >= s.views.length) return s;
        const nextViews = [...s.views];
        const [moved] = nextViews.splice(idx, 1);
        nextViews.splice(targetIdx, 0, moved!);
        return { ...s, views: nextViews };
      })
    );
  };

  const handleDeleteView = (viewId: string) => {
    if (bundle.schema.views.length <= 1) return;
    const remaining = bundle.schema.views.filter((v) => v.id !== viewId);
    mutateBundle((r) => r.updateSchema((s) => ({ ...s, views: remaining })));
    if (activeViewId === viewId) {
      setActiveViewId(remaining[0]!.id);
    }
    setOpenToolbarPanel(null);
  };

  const handleCellChange = useCallback(
    (recordId: string, colId: string, value: CellValue) => {
      mutateBundle((r) => r.mutateCell(recordId, colId, value));
    },
    [mutateBundle]
  );

  const handleExportCsvAction = useCallback(async () => {
    setOpenToolbarPanel(null);
    const csvText = serializeCsv(visibleColumns, queryResult.records);
    const fileName = `${bundle.schema.title || 'database'}.csv`;
    if (onExportCsv) {
      await onExportCsv(fileName, '\uFEFF' + csvText);
      return;
    }
    setCsvModal({ open: true, mode: 'export', text: csvText });
  }, [visibleColumns, queryResult.records, bundle.schema.title, onExportCsv]);

  const recordIndexMap = useMemo(() => {
    const map = new Map<string, number>();
    bundle.records.forEach((rec, idx) => map.set(rec.id, idx));
    return map;
  }, [bundle.records]);

  const tableMeta = useMemo<DatabaseTableMeta>(
    () => ({
      relativePath,
      disabled: Boolean(readOnlyReason),
      wrapCells: activeView.wrapCells === true || activeView.rowHeight === 'auto',
      columns: bundle.schema.columns,
      recordIndexMap,
      validDocPathSet,
      linkSuggestions,
      onCellChange: handleCellChange,
      onOpenDetail: setDetailRecordId,
      onOpenLink,
      resolveAssetUrl,
      onRevealAsset,
      onOpenAssetPicker,
      onCreateOption: handleCreateOption,
      onRenameOption: handleRenameOption,
      onRecolorOption: handleRecolorOption,
      onDeleteOption: handleDeleteOption,
    }),
    [
      relativePath,
      readOnlyReason,
      activeView.wrapCells,
      activeView.rowHeight,
      bundle.schema.columns,
      recordIndexMap,
      validDocPathSet,
      linkSuggestions,
      handleCellChange,
      onOpenLink,
      resolveAssetUrl,
      onRevealAsset,
      onOpenAssetPicker,
      handleCreateOption,
      handleRenameOption,
      handleRecolorOption,
      handleDeleteOption,
    ]
  );

  // TanStack Table 列定义（稳定引用，仅展示类型图标 + 列名）
  const tableColumns = useMemo<ColumnDef<DatabaseRecord>[]>(() => {
    return visibleColumns.map((col) => {
      const colMeta = { column: col };
      const width =
        resizingCol && resizingCol.colId === col.id
          ? resizingCol.liveWidth
          : (col.width ?? 160);
      const sortRule = (activeView.sorts ?? []).find((s) => s.columnId === col.id);
      return {
        id: col.id,
        header: () => (
          <div
            ref={(el) => {
              if (el) headerRefs.current.set(col.id, el);
              else headerRefs.current.delete(col.id);
            }}
            className="group/col relative flex w-full items-center justify-between gap-1"
          >
            {inlineRenameColId === col.id ? (
              <div className="flex min-w-0 flex-1 items-center gap-1.5 px-1 py-0.5">
                <ColumnTypeIcon type={col.type} />
                <input
                  type="text"
                  autoFocus
                  value={inlineRenameDraft}
                  onChange={(e) => setInlineRenameDraft(e.target.value)}
                  onPointerDown={(e) => e.stopPropagation()}
                  onBlur={() => {
                    const trimmed = inlineRenameDraft.trim();
                    if (trimmed && trimmed !== col.name) {
                      handleRenameColumn(col.id, trimmed);
                    }
                    setInlineRenameColId(null);
                  }}
                  onKeyDown={(e) => {
                    if (e.nativeEvent.isComposing || e.keyCode === 229) return;
                    if (e.key === 'Enter') {
                      e.preventDefault();
                      const trimmed = inlineRenameDraft.trim();
                      if (trimmed && trimmed !== col.name) {
                        handleRenameColumn(col.id, trimmed);
                      }
                      setInlineRenameColId(null);
                    } else if (e.key === 'Escape') {
                      e.preventDefault();
                      setInlineRenameColId(null);
                    }
                  }}
                  className="selectable-text min-w-0 flex-1 rounded border border-[var(--accent)] bg-[var(--bg-surface)] px-1.5 py-0 text-sm font-medium text-[var(--fg-primary)] outline-none"
                />
              </div>
            ) : (
              <div
                onPointerDown={(e) => {
                  if (!readOnlyReason && col.type !== 'title') {
                    startColumnDrag(col.id, e);
                  }
                }}
                onClick={() => {
                  if (suppressColClickRef.current) return;
                  setSelectedColumnId(col.id);
                  setActiveCell(null);
                  setSelectedRowIds((prev) => (prev.size > 0 ? new Set() : prev));
                  if (document.activeElement instanceof HTMLElement) {
                    document.activeElement.blur();
                  }
                }}
                onDoubleClick={(e) => {
                  if (readOnlyReason) return;
                  e.preventDefault();
                  e.stopPropagation();
                  setInlineRenameColId(col.id);
                  setInlineRenameDraft(col.name);
                }}
                className={`flex min-w-0 flex-1 select-none items-center gap-1.5 rounded px-1 py-0.5 text-left transition-colors hover:bg-[var(--bg-muted)]/60 ${
                  !readOnlyReason && col.type !== 'title'
                    ? 'cursor-grab active:cursor-grabbing'
                    : 'cursor-default'
                }`}
                title={
                  readOnlyReason
                    ? col.name
                    : col.type === 'title'
                      ? '双击修改列名，右键或点击右侧箭头打开菜单'
                      : '双击修改列名，按住拖动调整列序，右键或点击右侧箭头打开菜单'
                }
              >
                <ColumnTypeIcon type={col.type} />
                <span className="truncate font-medium text-[var(--fg-secondary)]">{col.name}</span>
                {sortRule &&
                  (sortRule.direction === 'asc' ? (
                    <ArrowUp className="ml-auto h-3 w-3 shrink-0 text-[var(--accent)]" />
                  ) : (
                    <ArrowDown className="ml-auto h-3 w-3 shrink-0 text-[var(--accent)]" />
                  ))}
              </div>
            )}

            {!readOnlyReason && inlineRenameColId !== col.id && (
              <button
                type="button"
                aria-label={`${col.name} 列菜单`}
                title="字段菜单"
                onPointerDown={(e) => e.stopPropagation()}
                onClick={(e) => {
                  e.stopPropagation();
                  if (columnMenuIdRef.current === col.id && columnMenuMode === 'menu') {
                    setColumnMenuId(null);
                    setColumnMenuAnchorRect(null);
                  } else {
                    const rect = e.currentTarget.getBoundingClientRect();
                    setColumnMenuAnchorRect({
                      top: rect.top,
                      left: rect.left,
                      bottom: rect.bottom,
                      right: rect.right,
                      width: rect.width,
                      height: rect.height,
                    });
                    setColumnMenuMode('menu');
                    setColumnMenuId(col.id);
                    setColRenameDraft(col.name);
                    setColNewOptionLabel('');
                  }
                }}
                className={`flex h-5 w-5 shrink-0 items-center justify-center rounded text-[var(--fg-muted)] hover:bg-[var(--bg-hover)] hover:text-[var(--fg-primary)] focus-visible:opacity-100 ${
                  resizingCol
                    ? 'pointer-events-none opacity-0'
                    : columnMenuId === col.id || selectedColumnId === col.id
                      ? 'opacity-100 transition-opacity'
                      : 'opacity-0 transition-opacity group-hover/col:opacity-100'
                }`}
              >
                <ChevronDown className="h-3.5 w-3.5" />
              </button>
            )}

            {!readOnlyReason && (
              <div
                role="separator"
                aria-orientation="vertical"
                title="拖动调整列宽，双击自适应"
                onDoubleClick={(e) => {
                  e.preventDefault();
                  e.stopPropagation();
                  handleAutoFitColumnWidth(col.id);
                }}
                onPointerDown={(e) => e.stopPropagation()}
                onMouseDown={(e) => {
                  e.preventDefault();
                  e.stopPropagation();
                  setResizingCol({
                    colId: col.id,
                    startX: e.clientX,
                    startWidth: col.width ?? 160,
                    liveWidth: col.width ?? 160,
                  });
                }}
                className="absolute -right-2.5 top-0 h-full w-1.5 cursor-col-resize hover:bg-[var(--accent)]/60"
              />
            )}
          </div>
        ),
        size: width,
        meta: colMeta,
        cell: DatabaseTableCell,
      };
    });
  }, [
    visibleColumns,
    resizingCol,
    readOnlyReason,
    activeView.sorts,
    inlineRenameColId,
    inlineRenameDraft,
    columnMenuId,
    columnMenuMode,
    selectedColumnId,
    startColumnDrag,
    handleAutoFitColumnWidth,
    handleRenameColumn,
  ]);

  const table = useReactTable({
    data: queryResult.records,
    columns: tableColumns,
    meta: tableMeta,
    getRowId: (row) => row.id,
    getCoreRowModel: getCoreRowModel(),
  });

  const rows = table.getRowModel().rows;
  const activeRowHeight: RowHeightType = activeView.rowHeight ?? 'normal';
  const isAutoRowHeight = activeRowHeight === 'auto';
  const rowHeightPx =
    ROW_HEIGHT_OPTIONS.find((o) => o.value === activeRowHeight)?.px ?? 40;

  const columnMap = useMemo(() => {
    const map = new Map<string, DatabaseColumn>();
    for (const col of bundle.schema.columns) {
      map.set(col.id, col);
    }
    return map;
  }, [bundle.schema.columns]);

  const rowColorConditions = useMemo<RowColorCondition[]>(
    () => activeView.rowColorConditions ?? [],
    [activeView.rowColorConditions]
  );
  const rowColorConditionCount = rowColorConditions.length;

  const getRowFillColor = useCallback(
    (record: DatabaseRecord): string | undefined => {
      if (rowColorConditions.length === 0) return undefined;
      for (const cond of rowColorConditions) {
        if (!cond.color) continue;
        const requiresValue =
          cond.operator !== 'is_empty' && cond.operator !== 'is_not_empty';
        if (requiresValue && cond.value.trim() === '') continue;
        if (
          matchesFilter(
            record,
            {
              id: cond.id,
              columnId: cond.columnId,
              operator: cond.operator,
              value: cond.value,
            },
            columnMap
          )
        ) {
          return cond.color;
        }
      }
      return undefined;
    },
    [rowColorConditions, columnMap]
  );

  const rowVirtualizer = useVirtualizer({
    count: rows.length,
    getScrollElement: () => tableScrollRef.current,
    estimateSize: () => rowHeightPx,
    measureElement: isAutoRowHeight
      ? (el) => el.getBoundingClientRect().height
      : undefined,
    overscan: 12,
  });

  useEffect(() => {
    rowVirtualizer.measure();
  }, [rowHeightPx, isAutoRowHeight, rows, rowVirtualizer]);

  const normalizedQuickSearch = quickSearch.trim().toLowerCase();

  const searchMatches = useMemo(() => {
    if (!normalizedQuickSearch) return [] as Array<{ recordId: string; colId: string; rowIndex: number }>;
    const list: Array<{ recordId: string; colId: string; rowIndex: number }> = [];
    rows.forEach((row, rowIndex) => {
      for (const col of visibleColumns) {
        const text = formatCellToString(col, row.original.values[col.id]).toLowerCase();
        if (text && text.includes(normalizedQuickSearch)) {
          list.push({ recordId: row.original.id, colId: col.id, rowIndex });
        }
      }
    });
    return list;
  }, [normalizedQuickSearch, rows, visibleColumns]);

  const searchMatchSet = useMemo(() => {
    const set = new Set<string>();
    for (const m of searchMatches) set.add(`${m.recordId}::${m.colId}`);
    return set;
  }, [searchMatches]);

  const safeActiveSearchMatchIdx =
    searchMatches.length === 0 ? 0 : Math.min(activeSearchMatchIdx, searchMatches.length - 1);

  const activeSearchMatchKey =
    searchMatches.length > 0
      ? `${searchMatches[safeActiveSearchMatchIdx]!.recordId}::${searchMatches[safeActiveSearchMatchIdx]!.colId}`
      : null;

  const scrollToSearchMatch = useCallback(
    (idx: number) => {
      const m = searchMatches[idx];
      if (!m) return;
      rowVirtualizer.scrollToIndex(m.rowIndex, { align: 'center' });
    },
    [searchMatches, rowVirtualizer]
  );

  const handleNextSearchMatch = useCallback(() => {
    if (searchMatches.length === 0) return;
    const next = (safeActiveSearchMatchIdx + 1) % searchMatches.length;
    setActiveSearchMatchIdx(next);
    scrollToSearchMatch(next);
  }, [searchMatches.length, safeActiveSearchMatchIdx, scrollToSearchMatch]);

  const handlePrevSearchMatch = useCallback(() => {
    if (searchMatches.length === 0) return;
    const prev = (safeActiveSearchMatchIdx - 1 + searchMatches.length) % searchMatches.length;
    setActiveSearchMatchIdx(prev);
    scrollToSearchMatch(prev);
  }, [searchMatches.length, safeActiveSearchMatchIdx, scrollToSearchMatch]);

  const handleCloseSearch = useCallback(() => {
    setSearchExpanded(false);
    setQuickSearch('');
    setActiveSearchMatchIdx(0);
  }, []);

  useEffect(() => {
    setActiveSearchMatchIdx(0);
  }, [normalizedQuickSearch]);

  // 自动聚焦到新建行标题
  useEffect(() => {
    const targetId = pendingFocusRecordIdRef.current;
    if (!targetId) return;
    const idx = rows.findIndex((r) => r.original.id === targetId);
    if (idx === -1) return;
    pendingFocusRecordIdRef.current = null;
    rowVirtualizer.scrollToIndex(idx, { align: 'end' });
    setActiveCell({ rowIndex: idx, colIndex: 0 });
    requestAnimationFrame(() => {
      const el = tableScrollRef.current?.querySelector<HTMLInputElement>(
        `[data-row-index="${idx}"][data-col-index="0"] input[data-role="title-input"]`
      );
      el?.focus();
    });
  }, [rows, rowVirtualizer]);

  const allVisibleSelected =
    rows.length > 0 && rows.every((r) => selectedRowIds.has(r.original.id));

  const toggleSelectAll = () => {
    if (allVisibleSelected) {
      setSelectedRowIds(new Set());
    } else {
      setSelectedRowIds(new Set(rows.map((r) => r.original.id)));
    }
  };

  const toggleRowSelection = (recordId: string, rowIndex: number, shiftKey: boolean) => {
    setSelectedRowIds((prev) => {
      const next = new Set(prev);
      if (shiftKey && lastSelectedIdxRef.current !== null) {
        const start = Math.min(lastSelectedIdxRef.current, rowIndex);
        const end = Math.max(lastSelectedIdxRef.current, rowIndex);
        for (let i = start; i <= end; i += 1) {
          const id = rows[i]?.original.id;
          if (id) next.add(id);
        }
      } else {
        if (next.has(recordId)) next.delete(recordId);
        else next.add(recordId);
      }
      lastSelectedIdxRef.current = rowIndex;
      return next;
    });
  };

  const activeMenuColumn = useMemo(
    () => (columnMenuId ? bundle.schema.columns.find((c) => c.id === columnMenuId) ?? null : null),
    [columnMenuId, bundle.schema.columns]
  );

  // Kanban 拖拽传感器与分组列
  const sensors = useSensors(useSensor(PointerSensor, { activationConstraint: { distance: 6 } }));
  const kanbanGroupColumn = useMemo(() => {
    if (activeView.groupByColumnId) {
      const found = bundle.schema.columns.find((c) => c.id === activeView.groupByColumnId);
      if (found) return found;
    }
    return bundle.schema.columns.find((c) => c.type === 'status' || c.type === 'select') ?? null;
  }, [activeView.groupByColumnId, bundle.schema.columns]);

  const handleKanbanDragEnd = (event: DragEndEvent) => {
    if (readOnlyReason || !kanbanGroupColumn) return;
    const { active, over } = event;
    if (!over) return;
    const recordId = String(active.id);
    const targetOptionId = String(over.id) === '__unassigned__' ? '' : String(over.id);
    handleCellChange(recordId, kanbanGroupColumn.id, targetOptionId);
  };

  const detailRecord = detailRecordId
    ? bundle.records.find((r) => r.id === detailRecordId) ?? null
    : null;

  const detailRecordIndexInQuery = useMemo(
    () => (detailRecordId ? queryResult.records.findIndex((r) => r.id === detailRecordId) : -1),
    [detailRecordId, queryResult.records]
  );

  const menuView = useMemo(
    () => (menuViewId ? bundle.schema.views.find((v) => v.id === menuViewId) ?? null : null),
    [menuViewId, bundle.schema.views]
  );

  const groupableColumns = useMemo(
    () => bundle.schema.columns.filter((c) => c.type === 'status' || c.type === 'select'),
    [bundle.schema.columns]
  );

  // 通用多级分组（支持所有字段类型）
  const activeGroups = useMemo<GroupRule[]>(() => {
    const validIds = new Set(bundle.schema.columns.map((c) => c.id));
    return (activeView.groups ?? []).filter((g) => validIds.has(g.columnId));
  }, [activeView.groups, bundle.schema.columns]);
  const groupCount = activeGroups.length;

  const getRecordGroupLabel = useCallback(
    (record: DatabaseRecord, col: DatabaseColumn): string => {
      const val = record.values[col.id];
      let text = '';
      if (col.type === 'checkbox') {
        text = val ? '已勾选' : '未勾选';
      } else if (col.type === 'formula') {
        const res = evaluateFormula(
          col.formulaExpression ?? '',
          record,
          bundle.schema.columns
        );
        text = formatFormulaDisplay(res).trim();
      } else if (col.type === 'currency') {
        text =
          typeof val === 'number' && Number.isFinite(val)
            ? formatCurrencyDisplay(val, col.currencyCode, col.decimalPlaces)
            : '';
      } else if (col.type === 'progress') {
        text =
          typeof val === 'number' && Number.isFinite(val)
            ? formatProgressPercent(
                val,
                col.progressStart ?? 0,
                col.progressTarget ?? 100,
                col.decimalPlaces ?? 0
              )
            : '';
      } else if (col.type === 'auto_number') {
        text = formatAutoNumber(
          col.autoNumberRules ?? DEFAULT_AUTO_NUMBER_RULES,
          (recordIndexMap.get(record.id) ?? 0) + 1,
          record.createdAt ?? Date.now()
        );
      } else if (col.type === 'attachment') {
        text = Array.isArray(val) && val.length > 0 ? `${val.length} 个附件` : '';
      } else if (col.type === 'relation') {
        text = Array.isArray(val) && val.length > 0 ? `${val.length} 条关联` : '';
      } else if (col.type === 'created_time') {
        text = record.createdAt ? new Date(record.createdAt).toISOString().slice(0, 10) : '';
      } else if (col.type === 'updated_time') {
        text = record.updatedAt ? new Date(record.updatedAt).toISOString().slice(0, 10) : '';
      } else if (col.type === 'date') {
        text = typeof val === 'string' && val ? val.slice(0, 10) : '';
      } else {
        text = formatCellToString(col, val).trim();
      }
      return text || '未设置';
    },
    [bundle.schema.columns, recordIndexMap]
  );

  const groupedDisplayData = useMemo(() => {
    if (activeGroups.length === 0) {
      return { items: [] as Array<
        | { kind: 'group'; key: string; depth: number; col: DatabaseColumn; label: string; count: number; isCollapsed: boolean }
        | { kind: 'row'; row: (typeof rows)[number]; index: number }
      >, allKeys: [] as string[] };
    }
    const colMap = new Map(bundle.schema.columns.map((c) => [c.id, c]));
    const items: Array<
      | { kind: 'group'; key: string; depth: number; col: DatabaseColumn; label: string; count: number; isCollapsed: boolean }
      | { kind: 'row'; row: (typeof rows)[number]; index: number }
    > = [];
    const allKeys: string[] = [];

    const buildLevel = (
      levelRows: Array<{ row: (typeof rows)[number]; index: number }>,
      depth: number,
      parentKey: string
    ) => {
      const rule = activeGroups[depth];
      if (!rule) {
        for (const entry of levelRows) {
          items.push({ kind: 'row', row: entry.row, index: entry.index });
        }
        return;
      }
      const col = colMap.get(rule.columnId);
      if (!col) {
        buildLevel(levelRows, depth + 1, parentKey);
        return;
      }
      const buckets = new Map<string, Array<{ row: (typeof rows)[number]; index: number }>>();
      for (const entry of levelRows) {
        const label = getRecordGroupLabel(entry.row.original, col);
        const list = buckets.get(label);
        if (list) list.push(entry);
        else buckets.set(label, [entry]);
      }
      const sortedLabels = Array.from(buckets.keys()).sort((a, b) => {
        if (a === '未设置' && b !== '未设置') return 1;
        if (b === '未设置' && a !== '未设置') return -1;
        const cmp = a.localeCompare(b, 'zh-CN', { numeric: true });
        return rule.direction === 'desc' ? -cmp : cmp;
      });
      for (const label of sortedLabels) {
        const bucketRows = buckets.get(label)!;
        const groupKey = `${parentKey}${depth}:${col.id}=${encodeURIComponent(label)}|`;
        allKeys.push(groupKey);
        const isCollapsed = collapsedGroupKeys.has(groupKey);
        items.push({
          kind: 'group',
          key: groupKey,
          depth,
          col,
          label,
          count: bucketRows.length,
          isCollapsed,
        });
        if (!isCollapsed) {
          buildLevel(bucketRows, depth + 1, groupKey);
        }
      }
    };

    buildLevel(
      rows.map((row, index) => ({ row, index })),
      0,
      ''
    );
    return { items, allKeys };
  }, [activeGroups, bundle.schema.columns, rows, collapsedGroupKeys, getRecordGroupLabel]);

  // 单元格纯文本序列化（用于复制 Markdown 表格与框选复制）
  const getCellPlainText = useCallback(
    (record: DatabaseRecord, col: DatabaseColumn): string => {
      const val = record.values[col.id];
      if (col.type === 'checkbox') return val ? 'true' : 'false';
      if (col.type === 'formula') {
        const res = evaluateFormula(
          col.formulaExpression ?? '',
          record,
          bundle.schema.columns
        );
        return formatFormulaDisplay(res);
      }
      if (col.type === 'currency') {
        return typeof val === 'number' && Number.isFinite(val)
          ? formatCurrencyDisplay(val, col.currencyCode, col.decimalPlaces)
          : '';
      }
      if (col.type === 'progress') {
        return typeof val === 'number' && Number.isFinite(val)
          ? formatProgressPercent(
              val,
              col.progressStart ?? 0,
              col.progressTarget ?? 100,
              col.decimalPlaces ?? 0
            )
          : '';
      }
      if (col.type === 'auto_number') {
        return formatAutoNumber(
          col.autoNumberRules ?? DEFAULT_AUTO_NUMBER_RULES,
          (recordIndexMap.get(record.id) ?? 0) + 1,
          record.createdAt ?? Date.now()
        );
      }
      if (col.type === 'created_time') return record.createdAt ? new Date(record.createdAt).toISOString() : '';
      if (col.type === 'updated_time') return record.updatedAt ? new Date(record.updatedAt).toISOString() : '';
      if (col.type === 'date') return typeof val === 'string' ? val : '';
      return formatCellToString(col, val);
    },
    [bundle.schema.columns, recordIndexMap]
  );

  // 将粘贴的纯文本按列类型转换为合法的 CellValue（只读计算列返回 undefined 跳过）
  const parsePastedCellValue = useCallback(
    (col: DatabaseColumn, raw: string): CellValue | undefined => {
      if (
        col.type === 'formula' ||
        col.type === 'auto_number' ||
        col.type === 'created_time' ||
        col.type === 'updated_time' ||
        col.type === 'attachment' ||
        col.type === 'relation'
      ) {
        return undefined;
      }
      const trimmed = raw.trim();
      if (col.type === 'checkbox') {
        const lower = trimmed.toLowerCase();
        return (
          lower === 'true' ||
          lower === '1' ||
          lower === 'yes' ||
          lower === '是' ||
          lower === '已勾选' ||
          lower === '✓' ||
          lower === '☑'
        );
      }
      if (
        col.type === 'number' ||
        col.type === 'currency' ||
        col.type === 'progress' ||
        col.type === 'rating'
      ) {
        if (!trimmed) return null;
        const cleaned = trimmed
          .replace(/[,¥$€£₩%\s]/g, '')
          .replace(/^(HK|NT|S)\$/i, '');
        const num = Number(cleaned);
        if (!Number.isFinite(num)) return undefined;
        return col.type === 'progress' && trimmed.endsWith('%') ? num : num;
      }
      if (col.type === 'select' || col.type === 'status') {
        if (!trimmed) return '';
        const matched = (col.options ?? []).find(
          (o) => o.id === trimmed || o.label.toLowerCase() === trimmed.toLowerCase()
        );
        return matched ? matched.id : '';
      }
      if (col.type === 'multi_select') {
        if (!trimmed) return [];
        const parts = trimmed
          .split(/[,，、;；]/)
          .map((s) => s.trim())
          .filter(Boolean);
        const ids: string[] = [];
        for (const p of parts) {
          const matched = (col.options ?? []).find(
            (o) => o.id === p || o.label.toLowerCase() === p.toLowerCase()
          );
          if (matched && !ids.includes(matched.id)) ids.push(matched.id);
        }
        return ids;
      }
      return raw;
    },
    []
  );

  // 复制当前视图为 Markdown 表格
  const handleCopyMarkdownTable = useCallback(() => {
    const escapeMd = (s: string) =>
      s.replace(/\r?\n/g, ' ').replace(/\|/g, '\\|').trim();
    const header = `| ${visibleColumns.map((c) => escapeMd(c.name)).join(' | ')} |`;
    const divider = `| ${visibleColumns.map(() => '---').join(' | ')} |`;
    const body = rows.map(
      (r) => `| ${visibleColumns.map((c) => escapeMd(getCellPlainText(r.original, c))).join(' | ')} |`
    );
    const md = [header, divider, ...body].join('\n');
    void navigator.clipboard?.writeText(md);
  }, [visibleColumns, rows, getCellPlainText]);

  const lastHandledActionTokenRef = useRef<number>(0);
  useEffect(() => {
    if (!actionRequest || actionRequest.token === lastHandledActionTokenRef.current) return;
    lastHandledActionTokenRef.current = actionRequest.token;
    if (actionRequest.type === 'copy-markdown') {
      handleCopyMarkdownTable();
    } else if (actionRequest.type === 'export-csv') {
      void handleExportCsvAction();
    } else if (actionRequest.type === 'import-csv') {
      if (!readOnlyReason) {
        setCsvModal({ open: true, mode: 'import', text: '' });
      }
    }
  }, [actionRequest, handleCopyMarkdownTable, handleExportCsvAction, readOnlyReason]);

  const normalizedCellRange = useMemo(() => {
    if (!cellRange) return null;
    return {
      minRow: Math.min(cellRange.startRow, cellRange.endRow),
      maxRow: Math.max(cellRange.startRow, cellRange.endRow),
      minCol: Math.min(cellRange.startCol, cellRange.endCol),
      maxCol: Math.max(cellRange.startCol, cellRange.endCol),
    };
  }, [cellRange]);

  const isMultiCellRange = Boolean(
    normalizedCellRange &&
      (normalizedCellRange.maxRow > normalizedCellRange.minRow ||
        normalizedCellRange.maxCol > normalizedCellRange.minCol)
  );

  // 鼠标拖动框选单元格
  useEffect(() => {
    const onMove = (e: MouseEvent) => {
      if (!isSelectingRangeRef.current) return;
      const hit = document
        .elementFromPoint(e.clientX, e.clientY)
        ?.closest<HTMLElement>('[data-row-index][data-col-index]');
      if (!hit) return;
      const nextRow = Number(hit.dataset.rowIndex);
      const nextCol = Number(hit.dataset.colIndex);
      if (!Number.isFinite(nextRow) || !Number.isFinite(nextCol)) return;
      setCellRange((prev) => {
        if (!prev) return null;
        if (prev.endRow === nextRow && prev.endCol === nextCol) return prev;
        // 一旦框选超过 1 个单元格，清掉原生文本选中并让输入框失焦以便复制粘贴
        if (prev.startRow !== nextRow || prev.startCol !== nextCol) {
          window.getSelection()?.removeAllRanges();
          if (
            document.activeElement instanceof HTMLInputElement ||
            document.activeElement instanceof HTMLTextAreaElement
          ) {
            document.activeElement.blur();
          }
        }
        return { ...prev, endRow: nextRow, endCol: nextCol };
      });
    };
    const onUp = () => {
      isSelectingRangeRef.current = false;
    };
    window.addEventListener('mousemove', onMove);
    window.addEventListener('mouseup', onUp);
    return () => {
      window.removeEventListener('mousemove', onMove);
      window.removeEventListener('mouseup', onUp);
    };
  }, []);

  // 框选多单元格复制 / 粘贴（TSV 格式，兼容 Excel / 飞书 / Notion）
  useEffect(() => {
    const onCopy = (e: ClipboardEvent) => {
      if (activeView.type !== 'table') return;
      const target = e.target as HTMLElement | null;
      const isEditingText =
        target instanceof HTMLInputElement ||
        target instanceof HTMLTextAreaElement ||
        Boolean(target?.isContentEditable);
      if (isEditingText && !isMultiCellRange) {
        const hasSelection =
          (target instanceof HTMLInputElement || target instanceof HTMLTextAreaElement) &&
          target.selectionStart !== target.selectionEnd;
        if (hasSelection) return;
      }
      if (!normalizedCellRange && !activeCell) return;
      const container = tableScrollRef.current;
      if (container && target && !container.contains(target) && document.activeElement !== document.body) {
        return;
      }
      const range = normalizedCellRange ?? {
        minRow: activeCell!.rowIndex,
        maxRow: activeCell!.rowIndex,
        minCol: activeCell!.colIndex,
        maxCol: activeCell!.colIndex,
      };
      const lines: string[] = [];
      for (let r = range.minRow; r <= range.maxRow; r++) {
        const rowObj = rows[r];
        if (!rowObj) continue;
        const cells: string[] = [];
        for (let c = range.minCol; c <= range.maxCol; c++) {
          const colObj = visibleColumns[c];
          if (!colObj) continue;
          cells.push(getCellPlainText(rowObj.original, colObj).replace(/\r?\n/g, ' '));
        }
        lines.push(cells.join('\t'));
      }
      if (lines.length === 0) return;
      e.clipboardData?.setData('text/plain', lines.join('\n'));
      e.preventDefault();
    };

    const onPaste = (e: ClipboardEvent) => {
      if (activeView.type !== 'table' || readOnlyReason) return;
      const target = e.target as HTMLElement | null;
      const isEditingText =
        target instanceof HTMLInputElement ||
        target instanceof HTMLTextAreaElement ||
        Boolean(target?.isContentEditable);
      const rawText = e.clipboardData?.getData('text/plain') ?? '';
      if (!rawText) return;
      const isTabular = rawText.includes('\t') || rawText.includes('\n');
      if (isEditingText && !isMultiCellRange && !isTabular) return;
      if (!normalizedCellRange && !activeCell) return;
      const container = tableScrollRef.current;
      if (container && target && !container.contains(target) && document.activeElement !== document.body) {
        return;
      }

      const startRow = normalizedCellRange ? normalizedCellRange.minRow : activeCell!.rowIndex;
      const startCol = normalizedCellRange ? normalizedCellRange.minCol : activeCell!.colIndex;
      const normalizedLines = rawText.replace(/\r\n/g, '\n').replace(/\r/g, '\n').split('\n');
      if (normalizedLines.length > 1 && normalizedLines[normalizedLines.length - 1] === '') {
        normalizedLines.pop();
      }
      const matrix = normalizedLines.map((line) => line.split('\t'));
      if (matrix.length === 0) return;

      const patchMap = new Map<string, Record<string, CellValue>>();
      for (let dr = 0; dr < matrix.length; dr++) {
        const rowObj = rows[startRow + dr];
        if (!rowObj) break;
        const rowCells = matrix[dr]!;
        for (let dc = 0; dc < rowCells.length; dc++) {
          const colObj = visibleColumns[startCol + dc];
          if (!colObj) break;
          const parsed = parsePastedCellValue(colObj, rowCells[dc] ?? '');
          if (parsed === undefined) continue;
          const existing = patchMap.get(rowObj.original.id) ?? {};
          existing[colObj.id] = parsed;
          patchMap.set(rowObj.original.id, existing);
        }
      }
      if (patchMap.size === 0) return;
      e.preventDefault();
      mutateBundle((repo) => {
        let next = bundleRef.current;
        for (const [recId, vals] of patchMap) {
          for (const [colId, val] of Object.entries(vals)) {
            next = repo.mutateCell(recId, colId, val);
          }
        }
        return next;
      });
    };

    window.addEventListener('copy', onCopy);
    window.addEventListener('paste', onPaste);
    return () => {
      window.removeEventListener('copy', onCopy);
      window.removeEventListener('paste', onPaste);
    };
  }, [
    activeView.type,
    readOnlyReason,
    normalizedCellRange,
    isMultiCellRange,
    activeCell,
    rows,
    visibleColumns,
    getCellPlainText,
    parsePastedCellValue,
    mutateBundle,
  ]);

  const attachmentColumns = useMemo(
    () => bundle.schema.columns.filter((c) => c.type === 'attachment'),
    [bundle.schema.columns]
  );

  const dateColumns = useMemo(
    () => bundle.schema.columns.filter((c) => c.type === 'date'),
    [bundle.schema.columns]
  );

  const calendarDateColumn = useMemo(() => {
    if (activeView.dateColumnId) {
      const found = dateColumns.find((c) => c.id === activeView.dateColumnId);
      if (found) return found;
    }
    return dateColumns[0] ?? null;
  }, [activeView.dateColumnId, dateColumns]);

  const csvPreviewColumns = useMemo(
    () =>
      csvModal.mode === 'import' && csvModal.text.trim()
        ? inferColumnsFromCsv(parseCsv(csvModal.text))
        : [],
    [csvModal.mode, csvModal.text]
  );

  const filterCount = activeView.filters?.length ?? 0;
  const sortCount = activeView.sorts?.length ?? 0;
  const totalTableWidth = visibleColumns.reduce((acc, c) => acc + (c.width ?? 160), 88);

  return (
    <div className="relative flex h-full w-full flex-1 flex-col overflow-hidden bg-[var(--bg-surface)]">
      {/* 第一行：可选数据库头部信息 + 多视图标签栏 + 右侧更多操作 */}
      <div className="flex items-center justify-between gap-3 border-b border-[var(--border-subtle)] px-5 py-1.5 text-sm">
        <div className="sedge-scroll flex min-w-0 items-center gap-1.5 overflow-x-auto whitespace-nowrap">
          {showDatabaseHeader && (
            <>
              <div className="mr-3 flex shrink-0 items-center gap-2">
                <button
                  ref={iconAnchorRef}
                  type="button"
                  disabled={Boolean(readOnlyReason)}
                  onClick={() => setOpenToolbarPanel((p) => (p === 'icon' ? null : 'icon'))}
                  title="更改数据库图标"
                  className="flex h-8 w-8 shrink-0 items-center justify-center rounded-lg text-lg transition-colors hover:bg-[var(--bg-hover)] disabled:cursor-default cursor-pointer"
                >
                  {bundle.schema.icon || <Table2 className="h-4 w-4 text-[var(--sidebar-icon)]" />}
                </button>
                <div className="flex min-w-0 max-w-[260px] flex-col items-start justify-center">
                  <div className="inline-grid max-w-full items-center">
                    <span
                      aria-hidden="true"
                      className="invisible col-start-1 row-start-1 overflow-hidden whitespace-pre pr-1 text-sm font-semibold leading-tight"
                    >
                      {titleDraft || '未命名数据库'}
                    </span>
                    <input
                      type="text"
                      size={1}
                      disabled={Boolean(readOnlyReason)}
                      value={titleDraft}
                      onChange={(e) => setTitleDraft(e.target.value)}
                      onBlur={commitTitleRename}
                      onKeyDown={(e) => {
                        if (e.nativeEvent.isComposing || e.keyCode === 229) return;
                        if (e.key === 'Enter') {
                          e.currentTarget.blur();
                        }
                      }}
                      placeholder="未命名数据库"
                      className="selectable-text col-start-1 row-start-1 w-full min-w-0 bg-transparent text-sm font-semibold leading-tight text-[var(--fg-primary)] outline-none placeholder:text-[var(--fg-muted)]"
                    />
                  </div>
                  <div className="inline-grid max-w-full items-center">
                    <span
                      aria-hidden="true"
                      className="invisible col-start-1 row-start-1 overflow-hidden whitespace-pre pr-1 text-[11px] leading-tight"
                    >
                      {bundle.schema.description || '添加简介…'}
                    </span>
                    <input
                      type="text"
                      size={1}
                      disabled={Boolean(readOnlyReason)}
                      value={bundle.schema.description ?? ''}
                      onChange={(e) =>
                        mutateBundle((r) =>
                          r.updateSchema((s) => ({ ...s, description: e.target.value }))
                        )
                      }
                      placeholder="添加简介…"
                      className="selectable-text col-start-1 row-start-1 w-full min-w-0 bg-transparent text-[11px] leading-tight text-[var(--fg-muted)] outline-none placeholder:text-[var(--fg-muted)]/60"
                    />
                  </div>
                </div>
              </div>
              <span className="mr-1.5 h-5 w-px shrink-0 bg-[var(--border-subtle)]" aria-hidden="true" />
            </>
          )}
          {bundle.schema.views.map((v) => {
            const Icon =
              v.type === 'kanban'
                ? Kanban
                : v.type === 'gallery'
                  ? LayoutGrid
                  : v.type === 'calendar'
                    ? Calendar
                    : v.type === 'list'
                      ? List
                      : Table2;
            const active = v.id === activeView.id;
            return (
              <div
                key={v.id}
                ref={(el) => {
                  if (el) viewTabRefs.current.set(v.id, el);
                  else viewTabRefs.current.delete(v.id);
                }}
                onContextMenu={(e) => {
                  if (readOnlyReason) return;
                  e.preventDefault();
                  viewMenuAnchorRef.current = viewTabRefs.current.get(v.id) ?? null;
                  setMenuViewId(v.id);
                  setViewRenameDraft(v.name);
                  setOpenToolbarPanel('view-menu');
                }}
                className="relative flex shrink-0 items-center"
              >
                <button
                  type="button"
                  onClick={() => {
                    if (active && !readOnlyReason) {
                      viewMenuAnchorRef.current = viewTabRefs.current.get(v.id) ?? null;
                      setMenuViewId(v.id);
                      setViewRenameDraft(v.name);
                      setOpenToolbarPanel((p) => (p === 'view-menu' && menuViewId === v.id ? null : 'view-menu'));
                    } else {
                      setActiveViewId(v.id);
                    }
                  }}
                  className={`inline-flex h-8 items-center gap-1.5 rounded-lg border px-2.5 text-sm transition-colors cursor-pointer ${
                    active
                      ? 'border-[var(--border-default)] bg-[var(--bg-surface)] font-medium text-[var(--fg-primary)] hover:bg-[var(--bg-hover)]'
                      : 'border-transparent text-[var(--fg-secondary)] hover:bg-[var(--bg-hover)] hover:text-[var(--fg-primary)]'
                  }`}
                >
                  <Icon
                    className={`h-3.5 w-3.5 shrink-0 ${
                      active ? 'text-[var(--fg-primary)]' : 'text-[var(--fg-muted)]'
                    }`}
                  />
                  <span>{v.name}</span>
                  {active && !readOnlyReason && (
                    <ChevronDown className="h-3 w-3 shrink-0 opacity-60" />
                  )}
                </button>
              </div>
            );
          })}
          {!readOnlyReason && (
            <button
              ref={addViewAnchorRef}
              type="button"
              onClick={() => setOpenToolbarPanel((p) => (p === 'add-view' ? null : 'add-view'))}
              title="新建视图"
              aria-label="新建视图"
              className="group/addview inline-flex h-8 w-8 shrink-0 items-center justify-center rounded-lg transition-colors hover:bg-[var(--bg-hover)] cursor-pointer"
            >
              <Plus className="h-3.5 w-3.5 text-[var(--fg-muted)]/75 transition-colors group-hover/addview:text-[var(--fg-primary)]" />
            </button>
          )}
        </div>

        {!hideMoreMenu && (
          <button
            ref={moreAnchorRef}
            type="button"
            title="更多操作"
            aria-label="更多操作"
            onClick={() => setOpenToolbarPanel((p) => (p === 'more' ? null : 'more'))}
            className={`inline-flex h-8 w-8 shrink-0 items-center justify-center rounded-lg text-[var(--sidebar-icon)] transition-colors hover:bg-[var(--bg-hover)] hover:text-[var(--fg-primary)] cursor-pointer ${
              openToolbarPanel === 'more' ? 'bg-[var(--bg-active)] text-[var(--fg-primary)]' : ''
            }`}
          >
            <MoreHorizontal className="h-4 w-4" />
          </button>
        )}
      </div>

      {/* 第二行：工具栏（左侧添加记录与常用操作图标，右侧搜索 + 撤销/重做） */}
      <div className="flex items-center justify-between gap-3 border-b border-[var(--border-subtle)] px-5 py-1.5 text-sm">
        <div className="sedge-scroll flex min-w-0 items-center gap-1 overflow-x-auto whitespace-nowrap">
          {!readOnlyReason && (
            <button
              type="button"
              title="添加记录"
              aria-label="添加记录"
              onClick={() => handleAddRecord(undefined, true)}
              className={`inline-flex h-8 shrink-0 items-center justify-center rounded-lg text-sm font-medium text-[var(--accent)] transition-colors hover:bg-[var(--bg-hover)] cursor-pointer ${
                compactToolbar ? 'w-8' : 'mr-1.5 gap-1.5 px-2.5'
              }`}
            >
              <Plus className="h-3.5 w-3.5" />
              {!compactToolbar && <span>添加记录</span>}
            </button>
          )}

          {(activeView.type === 'kanban' ||
            activeView.type === 'gallery' ||
            (activeView.type === 'calendar' && dateColumns.length > 1)) && (
            <button
              ref={viewSettingsAnchorRef}
              type="button"
              title={
                activeView.type === 'kanban'
                  ? '分组设置'
                  : activeView.type === 'calendar'
                    ? '日期字段'
                    : '画册设置'
              }
              aria-label={
                activeView.type === 'kanban'
                  ? '分组设置'
                  : activeView.type === 'calendar'
                    ? '日期字段'
                    : '画册设置'
              }
              onClick={() =>
                setOpenToolbarPanel((p) => (p === 'view-settings' ? null : 'view-settings'))
              }
              className={`inline-flex h-8 items-center justify-center rounded-lg text-sm transition-colors cursor-pointer ${
                compactToolbar ? 'w-8' : 'gap-1.5 px-2'
              } ${
                openToolbarPanel === 'view-settings'
                  ? 'bg-[var(--bg-active)] font-medium text-[var(--fg-primary)]'
                  : 'text-[var(--fg-secondary)] hover:bg-[var(--bg-hover)] hover:text-[var(--fg-primary)]'
              }`}
            >
              <Settings2 className="h-3.5 w-3.5 text-[var(--sidebar-icon)]" />
              {!compactToolbar && (
                <span>
                  {activeView.type === 'kanban'
                    ? '分组'
                    : activeView.type === 'calendar'
                      ? '日期'
                      : '画册'}
                </span>
              )}
            </button>
          )}

          <button
            ref={filterAnchorRef}
            type="button"
            title={filterCount > 0 ? `筛选 (${filterCount})` : '筛选'}
            aria-label="筛选"
            onClick={() => setOpenToolbarPanel((p) => (p === 'filter' ? null : 'filter'))}
            className={`inline-flex h-8 items-center justify-center rounded-lg text-sm transition-colors cursor-pointer ${
              compactToolbar ? 'w-8' : 'gap-1.5 px-2'
            } ${
              filterCount > 0 || openToolbarPanel === 'filter'
                ? 'bg-[var(--accent-soft)] font-medium text-[var(--accent)]'
                : 'text-[var(--fg-secondary)] hover:bg-[var(--bg-hover)] hover:text-[var(--fg-primary)]'
            }`}
          >
            <Filter className={`h-3.5 w-3.5 ${filterCount > 0 || openToolbarPanel === 'filter' ? 'text-[var(--accent)]' : 'text-[var(--sidebar-icon)]'}`} />
            {!compactToolbar && <span>筛选{filterCount > 0 ? ` ${filterCount}` : ''}</span>}
          </button>

          <button
            ref={sortAnchorRef}
            type="button"
            title={sortCount > 0 ? `排序 (${sortCount})` : '排序'}
            aria-label="排序"
            onClick={() => setOpenToolbarPanel((p) => (p === 'sort' ? null : 'sort'))}
            className={`inline-flex h-8 items-center justify-center rounded-lg text-sm transition-colors cursor-pointer ${
              compactToolbar ? 'w-8' : 'gap-1.5 px-2'
            } ${
              sortCount > 0 || openToolbarPanel === 'sort'
                ? 'bg-[var(--accent-soft)] font-medium text-[var(--accent)]'
                : 'text-[var(--fg-secondary)] hover:bg-[var(--bg-hover)] hover:text-[var(--fg-primary)]'
            }`}
          >
            <ArrowUpDown className={`h-3.5 w-3.5 ${sortCount > 0 || openToolbarPanel === 'sort' ? 'text-[var(--accent)]' : 'text-[var(--sidebar-icon)]'}`} />
            {!compactToolbar && <span>排序{sortCount > 0 ? ` ${sortCount}` : ''}</span>}
          </button>

          <button
            ref={groupAnchorRef}
            type="button"
            title={groupCount > 0 ? `分组 (${groupCount})` : '分组'}
            aria-label="分组"
            onClick={() => setOpenToolbarPanel((p) => (p === 'group' ? null : 'group'))}
            className={`inline-flex h-8 items-center justify-center rounded-lg text-sm transition-colors cursor-pointer ${
              compactToolbar ? 'w-8' : 'gap-1.5 px-2'
            } ${
              groupCount > 0 || openToolbarPanel === 'group'
                ? 'bg-[var(--accent-soft)] font-medium text-[var(--accent)]'
                : 'text-[var(--fg-secondary)] hover:bg-[var(--bg-hover)] hover:text-[var(--fg-primary)]'
            }`}
          >
            <List className={`h-3.5 w-3.5 ${groupCount > 0 || openToolbarPanel === 'group' ? 'text-[var(--accent)]' : 'text-[var(--sidebar-icon)]'}`} />
            {!compactToolbar && <span>分组{groupCount > 0 ? ` ${groupCount}` : ''}</span>}
          </button>

          <button
            ref={fieldsAnchorRef}
            type="button"
            title="字段"
            aria-label="字段"
            onClick={() => setOpenToolbarPanel((p) => (p === 'fields' ? null : 'fields'))}
            className={`inline-flex h-8 items-center justify-center rounded-lg text-sm transition-colors cursor-pointer ${
              compactToolbar ? 'w-8' : 'gap-1.5 px-2'
            } ${
              openToolbarPanel === 'fields'
                ? 'bg-[var(--bg-active)] font-medium text-[var(--fg-primary)]'
                : 'text-[var(--fg-secondary)] hover:bg-[var(--bg-hover)] hover:text-[var(--fg-primary)]'
            }`}
          >
            <Settings className="h-3.5 w-3.5 text-[var(--sidebar-icon)]" />
            {!compactToolbar && <span>字段</span>}
          </button>

          {activeView.type === 'table' && (
            <button
              ref={rowHeightAnchorRef}
              type="button"
              title="行高"
              aria-label="行高"
              onClick={() => setOpenToolbarPanel((p) => (p === 'row-height' ? null : 'row-height'))}
              className={`inline-flex h-8 items-center justify-center rounded-lg text-sm transition-colors cursor-pointer ${
                compactToolbar ? 'w-8' : 'gap-1.5 px-2'
              } ${
                openToolbarPanel === 'row-height'
                  ? 'bg-[var(--bg-active)] font-medium text-[var(--fg-primary)]'
                  : 'text-[var(--fg-secondary)] hover:bg-[var(--bg-hover)] hover:text-[var(--fg-primary)]'
              }`}
            >
              <svg
                viewBox="0 0 24 24"
                fill="none"
                stroke="currentColor"
                strokeWidth="2"
                strokeLinecap="round"
                strokeLinejoin="round"
                className="h-3.5 w-3.5 text-[var(--sidebar-icon)]"
                aria-hidden="true"
              >
                <path d="M3 6h8" />
                <path d="M3 12h8" />
                <path d="M3 18h8" />
                <path d="M18 4v16" />
                <path d="m14.5 7.5 3.5-3.5 3.5 3.5" />
                <path d="m14.5 16.5 3.5 3.5 3.5-3.5" />
              </svg>
              {!compactToolbar && <span>行高</span>}
            </button>
          )}

          {activeView.type === 'table' && !readOnlyReason && (
            <button
              ref={fillColorAnchorRef}
              type="button"
              title={rowColorConditionCount > 0 ? `填色 (${rowColorConditionCount})` : '填色'}
              aria-label="填色"
              onClick={() => {
                setOpenFillColorSwatchRuleId(null);
                setOpenToolbarPanel((p) => (p === 'fill-color' ? null : 'fill-color'));
              }}
              className={`inline-flex h-8 items-center justify-center rounded-lg text-sm transition-colors cursor-pointer ${
                compactToolbar ? 'w-8' : 'gap-1.5 px-2'
              } ${
                rowColorConditionCount > 0 || openToolbarPanel === 'fill-color'
                  ? 'bg-[var(--accent-soft)] font-medium text-[var(--accent)]'
                  : 'text-[var(--fg-secondary)] hover:bg-[var(--bg-hover)] hover:text-[var(--fg-primary)]'
              }`}
            >
              <PaintBucket
                className={`h-3.5 w-3.5 ${
                  rowColorConditionCount > 0 || openToolbarPanel === 'fill-color'
                    ? 'text-[var(--accent)]'
                    : 'text-[var(--sidebar-icon)]'
                }`}
              />
              {!compactToolbar && <span>填色{rowColorConditionCount > 0 ? ` ${rowColorConditionCount}` : ''}</span>}
            </button>
          )}
        </div>

        <div className="flex shrink-0 items-center gap-1">
          <button
            ref={searchAnchorRef}
            type="button"
            title="表内搜索"
            aria-label="表内搜索"
            onClick={() => {
              setSearchExpanded(true);
              requestAnimationFrame(() => searchInputRef.current?.focus());
            }}
            className="inline-flex h-8 w-8 items-center justify-center rounded-lg text-[var(--sidebar-icon)] transition-colors hover:bg-[var(--bg-hover)] hover:text-[var(--fg-primary)] cursor-pointer"
          >
            <Search className="h-3.5 w-3.5" />
          </button>

          {!readOnlyReason && (
            <>
              <span className="mx-1 h-4 w-px bg-[var(--border-subtle)]" aria-hidden="true" />
              <button
                type="button"
                title="撤销 (Ctrl+Z)"
                aria-label="撤销"
                disabled={undoStackRef.current.length === 0}
                onClick={handleUndo}
                className="inline-flex h-8 w-8 items-center justify-center rounded-lg text-[var(--sidebar-icon)] transition-colors hover:bg-[var(--bg-hover)] hover:text-[var(--fg-primary)] disabled:pointer-events-none disabled:opacity-35 cursor-pointer"
              >
                <Undo2 className="h-3.5 w-3.5" />
              </button>
              <button
                type="button"
                title="重做 (Ctrl+Y)"
                aria-label="重做"
                disabled={redoStackRef.current.length === 0}
                onClick={handleRedo}
                className="inline-flex h-8 w-8 items-center justify-center rounded-lg text-[var(--sidebar-icon)] transition-colors hover:bg-[var(--bg-hover)] hover:text-[var(--fg-primary)] disabled:pointer-events-none disabled:opacity-35 cursor-pointer"
              >
                <Redo2 className="h-3.5 w-3.5" />
              </button>
            </>
          )}
        </div>
      </div>

      {readOnlyReason && (
        <div className="flex items-center justify-center gap-2 border-b border-amber-500/30 bg-amber-500/10 px-4 py-1.5 text-xs text-[var(--fg-primary)]">
          <Lock className="h-3.5 w-3.5 text-amber-500" />
          <span>{readOnlyReason}</span>
        </div>
      )}

      {/* ———— 工具栏 Popover 浮层集合 ———— */}
      <AnchoredPopover
        open={openToolbarPanel === 'icon'}
        anchorEl={iconAnchorRef.current}
        onClose={() => setOpenToolbarPanel(null)}
        minWidth={360}
        className="overflow-hidden p-0"
      >
        <DatabaseEmojiPicker
          selectedEmoji={bundle.schema.icon ?? ''}
          onSelect={(em) => {
            mutateBundle((r) => r.updateSchema((s) => ({ ...s, icon: em })));
            if (relativePath) {
              window.dispatchEvent(
                new CustomEvent('sedge:doc-icon-changed', {
                  detail: { relativePath, icon: em, source: 'editor' },
                })
              );
            }
            setOpenToolbarPanel(null);
          }}
          onRemove={() => {
            mutateBundle((r) => r.updateSchema((s) => ({ ...s, icon: undefined })));
            if (relativePath) {
              window.dispatchEvent(
                new CustomEvent('sedge:doc-icon-changed', {
                  detail: { relativePath, icon: '', source: 'editor' },
                })
              );
            }
            setOpenToolbarPanel(null);
          }}
        />
      </AnchoredPopover>
      <AnchoredPopover
        open={openToolbarPanel === 'filter'}
        anchorEl={filterAnchorRef.current}
        onClose={() => setOpenToolbarPanel(null)}
        align="start"
        minWidth={440}
        className="w-[460px] max-w-[92vw] p-4 text-sm"
      >
        <div className="mb-3 flex items-center justify-between gap-2">
          <div className="flex items-center gap-2.5">
            <span className="text-sm font-medium text-[var(--fg-primary)]">设置筛选条件</span>
            {filterCount >= 2 && (
              <div className="inline-flex shrink-0 items-center rounded-xl bg-[var(--bg-muted)] p-0.5">
                <button
                  type="button"
                  onClick={() => updateActiveView({ filterMatchMode: 'and' })}
                  className={`rounded-[10px] px-2.5 py-1 text-xs font-medium transition-colors ${
                    (activeView.filterMatchMode ?? 'and') === 'and'
                      ? 'bg-[var(--bg-surface)] text-[var(--fg-primary)] shadow-sm'
                      : 'text-[var(--fg-muted)] hover:text-[var(--fg-primary)]'
                  }`}
                >
                  且
                </button>
                <button
                  type="button"
                  onClick={() => updateActiveView({ filterMatchMode: 'or' })}
                  className={`rounded-[10px] px-2.5 py-1 text-xs font-medium transition-colors ${
                    activeView.filterMatchMode === 'or'
                      ? 'bg-[var(--bg-surface)] text-[var(--fg-primary)] shadow-sm'
                      : 'text-[var(--fg-muted)] hover:text-[var(--fg-primary)]'
                  }`}
                >
                  或
                </button>
              </div>
            )}
          </div>
          {filterCount > 0 && (
            <button
              type="button"
              onClick={() => updateActiveView({ filters: [] })}
              className="text-xs text-[var(--fg-muted)] transition-colors hover:text-[var(--fg-primary)]"
            >
              清空筛选
            </button>
          )}
        </div>
        <div className="space-y-2.5">
          {(activeView.filters ?? []).map((f) => {
            const targetCol = bundle.schema.columns.find((c) => c.id === f.columnId) ?? titleColumn;
            const ops = getFilterOperatorsForType(targetCol.type);
            const hideValue = f.operator === 'is_empty' || f.operator === 'is_not_empty';
            return (
              <div key={f.id} className="flex items-center gap-2">
                <div className="w-[132px] shrink-0">
                  <DatabaseSelect
                    size="md"
                    value={f.columnId}
                    onChange={(nextColId) => {
                      const nextCol = bundle.schema.columns.find((c) => c.id === nextColId);
                      const nextOps = getFilterOperatorsForType(nextCol?.type ?? 'text');
                      const nextDefaultOp = nextOps[0]?.value ?? 'contains';
                      updateActiveView({
                        filters: (activeView.filters ?? []).map((x) =>
                          x.id === f.id
                            ? {
                                ...x,
                                columnId: nextColId,
                                operator: nextDefaultOp,
                                value: nextCol?.type === 'checkbox' ? 'true' : '',
                              }
                            : x
                        ),
                      });
                    }}
                    options={bundle.schema.columns.map((c) => ({
                      value: c.id,
                      label: c.name,
                      icon: <ColumnTypeIcon type={c.type} />,
                    }))}
                    className="w-full rounded-xl"
                  />
                </div>
                <div className="w-[96px] shrink-0">
                  <DatabaseSelect
                    size="md"
                    value={ops.some((o) => o.value === f.operator) ? f.operator : ops[0]!.value}
                    onChange={(nextOp) =>
                      updateActiveView({
                        filters: (activeView.filters ?? []).map((x) =>
                          x.id === f.id ? { ...x, operator: nextOp as FilterOperator } : x
                        ),
                      })
                    }
                    options={ops.map((op) => ({
                      value: op.value,
                      label: op.label,
                    }))}
                    className="w-full rounded-xl"
                  />
                </div>
                {!hideValue ? (
                  targetCol.type === 'checkbox' ? (
                    <div className="min-w-0 flex-1">
                      <DatabaseSelect
                        size="md"
                        value={f.value === 'false' ? 'false' : 'true'}
                        onChange={(nextVal) =>
                          updateActiveView({
                            filters: (activeView.filters ?? []).map((x) =>
                              x.id === f.id ? { ...x, value: nextVal } : x
                            ),
                          })
                        }
                        options={[
                          { value: 'true', label: '已勾选' },
                          { value: 'false', label: '未勾选' },
                        ]}
                        className="w-full rounded-xl"
                      />
                    </div>
                  ) : (targetCol.type === 'select' ||
                      targetCol.type === 'status' ||
                      targetCol.type === 'multi_select') &&
                    (targetCol.options?.length ?? 0) > 0 ? (
                    <div className="min-w-0 flex-1">
                      <DatabaseSelect
                        size="md"
                        value={f.value}
                        onChange={(nextVal) =>
                          updateActiveView({
                            filters: (activeView.filters ?? []).map((x) =>
                              x.id === f.id ? { ...x, value: nextVal } : x
                            ),
                          })
                        }
                        placeholder="选择选项…"
                        options={(targetCol.options ?? []).map((opt) => ({
                          value: opt.id,
                          label: opt.label,
                        }))}
                        className="w-full rounded-xl"
                      />
                    </div>
                  ) : (
                    <input
                      type={
                        targetCol.type === 'number'
                          ? 'number'
                          : targetCol.type === 'date'
                            ? 'date'
                            : 'text'
                      }
                      value={f.value}
                      placeholder="输入值…"
                      onChange={(e) =>
                        updateActiveView({
                          filters: (activeView.filters ?? []).map((x) =>
                            x.id === f.id ? { ...x, value: e.target.value } : x
                          ),
                        })
                      }
                      className="selectable-text h-9 min-w-0 flex-1 rounded-xl border border-[var(--border-subtle)] bg-[var(--bg-surface)] px-3 text-sm text-[var(--fg-primary)] outline-none placeholder:text-[var(--fg-muted)] focus:border-[var(--accent)]"
                    />
                  )
                ) : (
                  <div className="min-w-0 flex-1" />
                )}
                <button
                  type="button"
                  title="移除此筛选条件"
                  onClick={() =>
                    updateActiveView({
                      filters: (activeView.filters ?? []).filter((x) => x.id !== f.id),
                    })
                  }
                  className="shrink-0 rounded-lg p-1 text-[var(--fg-muted)] transition-colors hover:bg-[var(--bg-hover)] hover:text-[var(--fg-primary)]"
                >
                  <X className="h-3.5 w-3.5" />
                </button>
              </div>
            );
          })}
          <button
            type="button"
            onClick={() => {
              const nextFilter: FilterCondition = {
                id: createUlid('flt'),
                columnId: titleColumn.id,
                operator: 'contains',
                value: '',
              };
              updateActiveView({ filters: [...(activeView.filters ?? []), nextFilter] });
            }}
            className="inline-flex items-center gap-1.5 rounded-xl px-1.5 py-1 text-sm text-[var(--fg-primary)] transition-colors hover:bg-[var(--bg-hover)]"
          >
            <Plus className="h-4 w-4" /> 添加条件
          </button>
        </div>
      </AnchoredPopover>

      <AnchoredPopover
        open={openToolbarPanel === 'group'}
        anchorEl={groupAnchorRef.current}
        onClose={() => setOpenToolbarPanel(null)}
        align="start"
        minWidth={360}
        className="w-[380px] p-4 text-sm"
      >
        <div className="mb-3 text-sm font-medium text-[var(--fg-primary)]">设置分组条件</div>
        <div className="space-y-2.5">
          {activeGroups.map((rule, idx) => {
            const usedElsewhere = new Set(
              activeGroups.filter((_, i) => i !== idx).map((g) => g.columnId)
            );
            const colOptions = bundle.schema.columns
              .filter((c) => !usedElsewhere.has(c.id))
              .map((c) => ({
                value: c.id,
                label: c.name,
                icon: <ColumnTypeIcon type={c.type} />,
              }));
            return (
              <div key={`${rule.columnId}-${idx}`} className="flex items-center gap-2">
                <div className="min-w-0 flex-1">
                  <DatabaseSelect
                    size="md"
                    value={rule.columnId}
                    onChange={(nextColId) => {
                      const next = activeGroups.map((g, i) =>
                        i === idx ? { ...g, columnId: nextColId } : g
                      );
                      updateActiveView({ groups: next });
                    }}
                    options={colOptions}
                    className="w-full rounded-xl"
                  />
                </div>
                <div className="inline-flex shrink-0 items-center rounded-xl bg-[var(--bg-muted)] p-0.5">
                  <button
                    type="button"
                    onClick={() => {
                      const next = activeGroups.map((g, i) =>
                        i === idx ? { ...g, direction: 'asc' as const } : g
                      );
                      updateActiveView({ groups: next });
                    }}
                    className={`rounded-[10px] px-2.5 py-1 text-xs font-medium transition-colors ${
                      rule.direction === 'asc'
                        ? 'bg-[var(--bg-surface)] text-[var(--fg-primary)] shadow-sm'
                        : 'text-[var(--fg-muted)] hover:text-[var(--fg-primary)]'
                    }`}
                  >
                    A → Z
                  </button>
                  <button
                    type="button"
                    onClick={() => {
                      const next = activeGroups.map((g, i) =>
                        i === idx ? { ...g, direction: 'desc' as const } : g
                      );
                      updateActiveView({ groups: next });
                    }}
                    className={`rounded-[10px] px-2.5 py-1 text-xs font-medium transition-colors ${
                      rule.direction === 'desc'
                        ? 'bg-[var(--bg-surface)] text-[var(--fg-primary)] shadow-sm'
                        : 'text-[var(--fg-muted)] hover:text-[var(--fg-primary)]'
                    }`}
                  >
                    Z → A
                  </button>
                </div>
                <button
                  type="button"
                  title="移除此分组条件"
                  onClick={() => {
                    const next = activeGroups.filter((_, i) => i !== idx);
                    updateActiveView({ groups: next });
                    if (next.length === 0) setCollapsedGroupKeys(new Set());
                  }}
                  className="shrink-0 rounded-lg p-1 text-[var(--fg-muted)] transition-colors hover:bg-[var(--bg-hover)] hover:text-[var(--fg-primary)]"
                >
                  <X className="h-3.5 w-3.5" />
                </button>
              </div>
            );
          })}

          {(() => {
            const usedIds = new Set(activeGroups.map((g) => g.columnId));
            const availableCols = bundle.schema.columns.filter((c) => !usedIds.has(c.id));
            if (availableCols.length === 0) return null;
            return (
              <div className={activeGroups.length === 0 ? 'w-44' : 'w-44'}>
                <DatabaseSelect
                  size="md"
                  value=""
                  placeholder="选择条件"
                  onChange={(colId) => {
                    if (!colId) return;
                    updateActiveView({
                      groups: [...activeGroups, { columnId: colId, direction: 'asc' }],
                    });
                  }}
                  options={availableCols.map((c) => ({
                    value: c.id,
                    label: c.name,
                    icon: <ColumnTypeIcon type={c.type} />,
                  }))}
                  className="w-full rounded-xl"
                />
              </div>
            );
          })()}
        </div>

        {activeGroups.length > 0 && (
          <div className="mt-3 flex items-center gap-4 border-t border-[var(--border-subtle)] pt-3">
            <button
              type="button"
              onClick={() => setCollapsedGroupKeys(new Set(groupedDisplayData.allKeys))}
              className="text-sm text-[var(--fg-primary)] transition-colors hover:text-[var(--accent)]"
            >
              全部折叠
            </button>
            <button
              type="button"
              onClick={() => setCollapsedGroupKeys(new Set())}
              className="text-sm text-[var(--fg-primary)] transition-colors hover:text-[var(--accent)]"
            >
              全部展开
            </button>
          </div>
        )}
      </AnchoredPopover>

      <AnchoredPopover
        open={openToolbarPanel === 'sort'}
        anchorEl={sortAnchorRef.current}
        onClose={() => setOpenToolbarPanel(null)}
        align="start"
        minWidth={360}
        className="w-[380px] p-4 text-sm"
      >
        <div className="mb-3 flex items-center justify-between gap-2">
          <span className="text-sm font-medium text-[var(--fg-primary)]">设置排序条件</span>
          {sortCount > 0 && (
            <button
              type="button"
              onClick={() => updateActiveView({ sorts: [] })}
              className="text-xs text-[var(--fg-muted)] transition-colors hover:text-[var(--fg-primary)]"
            >
              清空排序
            </button>
          )}
        </div>
        <div className="space-y-2.5">
          {(activeView.sorts ?? []).map((s, idx) => (
            <div key={idx} className="flex items-center gap-2">
              <div className="flex shrink-0 flex-col">
                <button
                  type="button"
                  disabled={idx === 0}
                  onClick={() => {
                    const next = [...(activeView.sorts ?? [])];
                    const [moved] = next.splice(idx, 1);
                    next.splice(idx - 1, 0, moved!);
                    updateActiveView({ sorts: next });
                  }}
                  title="上移优先级"
                  className="rounded px-0.5 text-[var(--fg-muted)] transition-colors hover:text-[var(--fg-primary)] disabled:opacity-25"
                >
                  <ArrowUp className="h-2.5 w-2.5" />
                </button>
                <button
                  type="button"
                  disabled={idx === (activeView.sorts?.length ?? 1) - 1}
                  onClick={() => {
                    const next = [...(activeView.sorts ?? [])];
                    const [moved] = next.splice(idx, 1);
                    next.splice(idx + 1, 0, moved!);
                    updateActiveView({ sorts: next });
                  }}
                  title="下移优先级"
                  className="rounded px-0.5 text-[var(--fg-muted)] transition-colors hover:text-[var(--fg-primary)] disabled:opacity-25"
                >
                  <ArrowDown className="h-2.5 w-2.5" />
                </button>
              </div>
              <div className="min-w-0 flex-1">
                <DatabaseSelect
                  size="md"
                  value={s.columnId}
                  onChange={(nextColId) =>
                    updateActiveView({
                      sorts: (activeView.sorts ?? []).map((x, i) =>
                        i === idx ? { ...x, columnId: nextColId } : x
                      ),
                    })
                  }
                  options={bundle.schema.columns.map((c) => ({
                    value: c.id,
                    label: c.name,
                    icon: <ColumnTypeIcon type={c.type} />,
                  }))}
                  className="w-full rounded-xl"
                />
              </div>
              <div className="inline-flex shrink-0 items-center rounded-xl bg-[var(--bg-muted)] p-0.5">
                <button
                  type="button"
                  onClick={() =>
                    updateActiveView({
                      sorts: (activeView.sorts ?? []).map((x, i) =>
                        i === idx ? { ...x, direction: 'asc' as const } : x
                      ),
                    })
                  }
                  className={`rounded-[10px] px-2.5 py-1 text-xs font-medium transition-colors ${
                    s.direction === 'asc'
                      ? 'bg-[var(--bg-surface)] text-[var(--fg-primary)] shadow-sm'
                      : 'text-[var(--fg-muted)] hover:text-[var(--fg-primary)]'
                  }`}
                >
                  A → Z
                </button>
                <button
                  type="button"
                  onClick={() =>
                    updateActiveView({
                      sorts: (activeView.sorts ?? []).map((x, i) =>
                        i === idx ? { ...x, direction: 'desc' as const } : x
                      ),
                    })
                  }
                  className={`rounded-[10px] px-2.5 py-1 text-xs font-medium transition-colors ${
                    s.direction === 'desc'
                      ? 'bg-[var(--bg-surface)] text-[var(--fg-primary)] shadow-sm'
                      : 'text-[var(--fg-muted)] hover:text-[var(--fg-primary)]'
                  }`}
                >
                  Z → A
                </button>
              </div>
              <button
                type="button"
                title="移除此排序条件"
                onClick={() =>
                  updateActiveView({
                    sorts: (activeView.sorts ?? []).filter((_, i) => i !== idx),
                  })
                }
                className="shrink-0 rounded-lg p-1 text-[var(--fg-muted)] transition-colors hover:bg-[var(--bg-hover)] hover:text-[var(--fg-primary)]"
              >
                <X className="h-3.5 w-3.5" />
              </button>
            </div>
          ))}
          <button
            type="button"
            onClick={() => {
              const nextSort: SortRule = { columnId: titleColumn.id, direction: 'asc' };
              updateActiveView({ sorts: [...(activeView.sorts ?? []), nextSort] });
            }}
            className="inline-flex items-center gap-1.5 rounded-xl px-1.5 py-1 text-sm text-[var(--fg-primary)] transition-colors hover:bg-[var(--bg-hover)]"
          >
            <Plus className="h-4 w-4" /> 添加条件
          </button>
        </div>
      </AnchoredPopover>

      {/* 视图管理菜单（重命名 / 左移右移 / 复制 / 删除） */}
      <AnchoredPopover
        open={openToolbarPanel === 'view-menu' && Boolean(menuView)}
        anchorEl={viewMenuAnchorRef.current}
        onClose={() => setOpenToolbarPanel(null)}
        minWidth={224}
        className="w-56 p-2.5 text-sm"
      >
        {menuView && (
          <div className="space-y-2">
            <div className="flex items-center gap-1">
              <input
                type="text"
                value={viewRenameDraft}
                onChange={(e) => setViewRenameDraft(e.target.value)}
                onKeyDown={(e) => {
                  if (e.nativeEvent.isComposing || e.keyCode === 229) return;
                  if (e.key === 'Enter') {
                    handleRenameView(menuView.id, viewRenameDraft);
                    setOpenToolbarPanel(null);
                  }
                }}
                className="selectable-text min-w-0 flex-1 rounded-md border border-[var(--border-subtle)] bg-[var(--bg-surface)] px-2 py-1 text-sm outline-none focus:border-[var(--accent)]"
              />
              <button
                type="button"
                onClick={() => {
                  handleRenameView(menuView.id, viewRenameDraft);
                  setOpenToolbarPanel(null);
                }}
                className="shrink-0 rounded-md bg-[var(--accent)] px-2 py-1 text-[0.875em] text-[var(--accent-fg)]"
              >
                保存
              </button>
            </div>
            <div className="flex items-center gap-1">
              <button
                type="button"
                onClick={() => handleMoveView(menuView.id, -1)}
                className="flex-1 rounded-md border border-[var(--border-subtle)] py-1 text-[0.875em] hover:bg-[var(--bg-hover)]"
              >
                ← 左移
              </button>
              <button
                type="button"
                onClick={() => handleMoveView(menuView.id, 1)}
                className="flex-1 rounded-md border border-[var(--border-subtle)] py-1 text-[0.875em] hover:bg-[var(--bg-hover)]"
              >
                右移 →
              </button>
            </div>
            <div className="space-y-0.5 border-t border-[var(--border-subtle)] pt-1.5">
              <button
                type="button"
                onClick={() => handleDuplicateView(menuView.id)}
                className="flex w-full items-center gap-2 rounded-md px-2 py-1.5 text-left hover:bg-[var(--bg-hover)]"
              >
                <Copy className="h-3.5 w-3.5 text-[var(--sidebar-icon)]" /> 复制视图
              </button>
              {bundle.schema.views.length > 1 && (
                <button
                  type="button"
                  onClick={() => handleDeleteView(menuView.id)}
                  className="flex w-full items-center gap-2 rounded-md px-2 py-1.5 text-left text-red-500 hover:bg-red-500/10"
                >
                  <Trash2 className="h-3.5 w-3.5" /> 删除视图
                </button>
              )}
            </div>
          </div>
        )}
      </AnchoredPopover>

      {/* 看板 / 画册 视图设置浮层 */}
      <AnchoredPopover
        open={openToolbarPanel === 'view-settings'}
        anchorEl={viewSettingsAnchorRef.current}
        onClose={() => setOpenToolbarPanel(null)}
        align="end"
        minWidth={240}
        className="w-60 p-3 text-sm"
      >
        {activeView.type === 'calendar' ? (
          <div>
            <div className="mb-1 text-[0.875em] font-medium text-[var(--fg-muted)]">日期字段</div>
            <DatabaseSelect
              value={calendarDateColumn?.id ?? ''}
              onChange={(nextColId) => updateActiveView({ dateColumnId: nextColId })}
              options={dateColumns.map((col) => ({
                value: col.id,
                label: col.name,
              }))}
              className="w-full"
            />
          </div>
        ) : activeView.type === 'kanban' ? (
          <div className="space-y-3">
            <div>
              <div className="mb-1 text-[0.875em] font-medium text-[var(--fg-muted)]">分组依据</div>
              {groupableColumns.length === 0 ? (
                <div className="text-[0.875em] text-[var(--fg-muted)]">
                  请先添加单选或状态列
                </div>
              ) : (
                <DatabaseSelect
                  value={kanbanGroupColumn?.id ?? ''}
                  onChange={(nextColId) => updateActiveView({ groupByColumnId: nextColId })}
                  options={groupableColumns.map((col) => ({
                    value: col.id,
                    label: col.name,
                  }))}
                  className="w-full"
                />
              )}
            </div>
            <button
              type="button"
              onClick={() => updateActiveView({ hideEmptyGroups: !activeView.hideEmptyGroups })}
              className="flex w-full items-center justify-between rounded-md px-1.5 py-1 hover:bg-[var(--bg-hover)]"
            >
              <span className="text-[var(--fg-primary)]">隐藏空分组</span>
              {activeView.hideEmptyGroups ? (
                <Check className="h-3.5 w-3.5 text-[var(--accent)]" />
              ) : (
                <span className="h-3.5 w-3.5 rounded border border-[var(--border-default)]" />
              )}
            </button>
          </div>
        ) : (
          <div className="space-y-3">
            <div>
              <div className="mb-1 text-[0.875em] font-medium text-[var(--fg-muted)]">封面来源</div>
              <DatabaseSelect
                value={activeView.galleryCoverColumnId ?? '__none__'}
                onChange={(nextVal) =>
                  updateActiveView({
                    galleryCoverColumnId: nextVal === '__none__' ? '' : nextVal,
                  })
                }
                options={[
                  { value: '__none__', label: '无封面' },
                  ...attachmentColumns.map((col) => ({
                    value: col.id,
                    label: col.name,
                  })),
                ]}
                className="w-full"
              />
            </div>
            <div>
              <div className="mb-1 text-[0.875em] font-medium text-[var(--fg-muted)]">封面填充</div>
              <div className="grid grid-cols-2 gap-1 rounded-md bg-[var(--bg-app)] p-0.5">
                {([
                  { id: 'cover', label: '裁切填满' },
                  { id: 'contain', label: '完整显示' },
                ] as const).map((opt) => (
                  <button
                    key={opt.id}
                    type="button"
                    onClick={() => updateActiveView({ galleryCoverFit: opt.id })}
                    className={`rounded py-1 text-[0.875em] ${
                      (activeView.galleryCoverFit ?? 'cover') === opt.id
                        ? 'bg-[var(--bg-surface)] font-medium text-[var(--fg-primary)] shadow-xs'
                        : 'text-[var(--fg-muted)]'
                    }`}
                  >
                    {opt.label}
                  </button>
                ))}
              </div>
            </div>
            <div>
              <div className="mb-1 text-[0.875em] font-medium text-[var(--fg-muted)]">卡片尺寸</div>
              <div className="grid grid-cols-3 gap-1 rounded-md bg-[var(--bg-app)] p-0.5">
                {([
                  { id: 'sm', label: '小' },
                  { id: 'md', label: '中' },
                  { id: 'lg', label: '大' },
                ] as const).map((opt) => (
                  <button
                    key={opt.id}
                    type="button"
                    onClick={() => updateActiveView({ galleryCardSize: opt.id })}
                    className={`rounded py-1 text-[0.875em] ${
                      (activeView.galleryCardSize ?? 'md') === opt.id
                        ? 'bg-[var(--bg-surface)] font-medium text-[var(--fg-primary)] shadow-xs'
                        : 'text-[var(--fg-muted)]'
                    }`}
                  >
                    {opt.label}
                  </button>
                ))}
              </div>
            </div>
          </div>
        )}
      </AnchoredPopover>

      <AnchoredPopover
        open={openToolbarPanel === 'fields'}
        anchorEl={fieldsAnchorRef.current}
        onClose={() => setOpenToolbarPanel(null)}
        align="start"
        minWidth={260}
        className="w-[280px] p-4 text-sm"
      >
        <div className="mb-3 text-sm font-medium text-[var(--fg-primary)]">设置显示字段</div>
        <div className="sedge-scroll max-h-64 space-y-1 overflow-y-auto">
          {bundle.schema.columns.map((col) => {
            const isHidden = (activeView.hiddenColumnIds ?? []).includes(col.id);
            return (
              <button
                key={col.id}
                type="button"
                disabled={col.type === 'title'}
                onClick={() => {
                  const prev = activeView.hiddenColumnIds ?? [];
                  updateActiveView({
                    hiddenColumnIds: isHidden
                      ? prev.filter((id) => id !== col.id)
                      : [...prev, col.id],
                  });
                }}
                className="flex w-full items-center gap-2.5 rounded-xl px-2.5 py-2 text-left transition-colors hover:bg-[var(--bg-hover)] disabled:opacity-60"
              >
                <ColumnTypeIcon type={col.type} />
                <span className={`min-w-0 flex-1 truncate ${isHidden ? 'text-[var(--fg-muted)]' : 'text-[var(--fg-primary)]'}`}>
                  {col.name}
                </span>
                {isHidden ? (
                  <EyeOff className="h-3.5 w-3.5 shrink-0 text-[var(--fg-muted)]" />
                ) : (
                  <Eye className="h-3.5 w-3.5 shrink-0 text-[var(--sidebar-icon)]" />
                )}
              </button>
            );
          })}
        </div>
        {!readOnlyReason && (
          <div className="mt-3 border-t border-[var(--border-subtle)] pt-3">
            <button
              type="button"
              onClick={() => setOpenToolbarPanel('add-column')}
              className="inline-flex items-center gap-1.5 text-sm text-[var(--fg-primary)] transition-colors hover:text-[var(--accent)]"
            >
              <Plus className="h-4 w-4" /> 新增字段列
            </button>
          </div>
        )}
      </AnchoredPopover>

      <AnchoredPopover
        open={openToolbarPanel === 'fill-color'}
        anchorEl={fillColorAnchorRef.current}
        onClose={() => {
          setOpenFillColorSwatchRuleId(null);
          setOpenToolbarPanel(null);
        }}
        align="start"
        minWidth={480}
        className="w-[520px] max-w-[92vw] p-4 text-sm"
      >
        <div className="mb-3 flex items-center justify-between gap-2">
          <span className="text-sm font-medium text-[var(--fg-primary)]">设置填色条件</span>
          {rowColorConditionCount > 0 && (
            <button
              type="button"
              onClick={() => {
                setOpenFillColorSwatchRuleId(null);
                updateActiveView({ rowColorConditions: [] });
              }}
              className="text-xs text-[var(--fg-muted)] transition-colors hover:text-[var(--fg-primary)]"
            >
              清空条件
            </button>
          )}
        </div>
        <div className="space-y-2.5">
          {rowColorConditions.map((rule) => {
            const targetCol =
              bundle.schema.columns.find((c) => c.id === rule.columnId) ?? titleColumn;
            const ops = getFilterOperatorsForType(targetCol.type);
            const effectiveOp = ops.some((o) => o.value === rule.operator)
              ? rule.operator
              : ops[0]!.value;
            const hideValue = effectiveOp === 'is_empty' || effectiveOp === 'is_not_empty';
            const isSwatchOpen = openFillColorSwatchRuleId === rule.id;

            return (
              <div key={rule.id} className="relative flex items-center gap-2">
                <div className="relative shrink-0">
                  <button
                    type="button"
                    title="选择行填充色"
                    onClick={() =>
                      setOpenFillColorSwatchRuleId((cur) => (cur === rule.id ? null : rule.id))
                    }
                    style={{ backgroundColor: rule.color }}
                    className={`h-9 w-9 rounded-xl border transition-transform hover:scale-105 ${
                      isSwatchOpen
                        ? 'border-[var(--accent)] ring-2 ring-[var(--accent)]/25'
                        : 'border-black/10 dark:border-white/15'
                    }`}
                  />
                  {isSwatchOpen && (
                    <div
                      onMouseDown={(e) => e.stopPropagation()}
                      className="absolute left-0 top-11 z-50 w-[232px] rounded-xl border border-[var(--border-subtle)] bg-[var(--bg-surface)] p-2.5 shadow-lg"
                    >
                      <div className="grid grid-cols-8 gap-1.5">
                        {CELL_FILL_SWATCHES.map((sw) => {
                          const isSelectedSwatch =
                            rule.color.toLowerCase() === sw.value.toLowerCase();
                          return (
                            <button
                              key={sw.value}
                              type="button"
                              title={sw.label}
                              onClick={() => {
                                updateActiveView({
                                  rowColorConditions: rowColorConditions.map((x) =>
                                    x.id === rule.id ? { ...x, color: sw.value } : x
                                  ),
                                });
                                setOpenFillColorSwatchRuleId(null);
                              }}
                              style={{ backgroundColor: sw.value }}
                              className={`flex h-5 w-5 items-center justify-center rounded-md border transition-transform hover:scale-110 ${
                                isSelectedSwatch
                                  ? 'border-[var(--accent)] ring-1 ring-[var(--accent)]'
                                  : 'border-black/10'
                              }`}
                            >
                              {isSelectedSwatch && (
                                <Check className="h-3 w-3 text-[var(--fg-primary)]" />
                              )}
                            </button>
                          );
                        })}
                      </div>
                    </div>
                  )}
                </div>

                <div className="w-[132px] shrink-0">
                  <DatabaseSelect
                    size="md"
                    value={targetCol.id}
                    onChange={(nextColId) => {
                      const nextCol = bundle.schema.columns.find((c) => c.id === nextColId);
                      const nextOps = getFilterOperatorsForType(nextCol?.type ?? 'text');
                      const nextDefaultOp = nextOps[0]?.value ?? 'contains';
                      updateActiveView({
                        rowColorConditions: rowColorConditions.map((x) =>
                          x.id === rule.id
                            ? {
                                ...x,
                                columnId: nextColId,
                                operator: nextDefaultOp,
                                value: nextCol?.type === 'checkbox' ? 'true' : '',
                              }
                            : x
                        ),
                      });
                    }}
                    options={bundle.schema.columns.map((c) => ({
                      value: c.id,
                      label: c.name,
                      icon: <ColumnTypeIcon type={c.type} />,
                    }))}
                    className="w-full rounded-xl"
                  />
                </div>

                <div className="w-[96px] shrink-0">
                  <DatabaseSelect
                    size="md"
                    value={effectiveOp}
                    onChange={(nextOp) =>
                      updateActiveView({
                        rowColorConditions: rowColorConditions.map((x) =>
                          x.id === rule.id ? { ...x, operator: nextOp as FilterOperator } : x
                        ),
                      })
                    }
                    options={ops.map((op) => ({
                      value: op.value,
                      label: op.label,
                    }))}
                    className="w-full rounded-xl"
                  />
                </div>

                {!hideValue ? (
                  targetCol.type === 'checkbox' ? (
                    <div className="min-w-0 flex-1">
                      <DatabaseSelect
                        size="md"
                        value={rule.value === 'false' ? 'false' : 'true'}
                        onChange={(nextVal) =>
                          updateActiveView({
                            rowColorConditions: rowColorConditions.map((x) =>
                              x.id === rule.id ? { ...x, value: nextVal } : x
                            ),
                          })
                        }
                        options={[
                          { value: 'true', label: '已勾选' },
                          { value: 'false', label: '未勾选' },
                        ]}
                        className="w-full rounded-xl"
                      />
                    </div>
                  ) : (targetCol.type === 'select' ||
                      targetCol.type === 'status' ||
                      targetCol.type === 'multi_select') &&
                    (targetCol.options?.length ?? 0) > 0 ? (
                    <div className="min-w-0 flex-1">
                      <DatabaseSelect
                        size="md"
                        value={rule.value}
                        onChange={(nextVal) =>
                          updateActiveView({
                            rowColorConditions: rowColorConditions.map((x) =>
                              x.id === rule.id ? { ...x, value: nextVal } : x
                            ),
                          })
                        }
                        placeholder="选择选项…"
                        options={(targetCol.options ?? []).map((opt) => ({
                          value: opt.id,
                          label: opt.label,
                        }))}
                        className="w-full rounded-xl"
                      />
                    </div>
                  ) : (
                    <input
                      type={
                        targetCol.type === 'number'
                          ? 'number'
                          : targetCol.type === 'date'
                            ? 'date'
                            : 'text'
                      }
                      value={rule.value}
                      placeholder="输入值…"
                      onChange={(e) =>
                        updateActiveView({
                          rowColorConditions: rowColorConditions.map((x) =>
                            x.id === rule.id ? { ...x, value: e.target.value } : x
                          ),
                        })
                      }
                      className="selectable-text h-9 min-w-0 flex-1 rounded-xl border border-[var(--border-subtle)] bg-[var(--bg-surface)] px-3 text-sm text-[var(--fg-primary)] outline-none placeholder:text-[var(--fg-muted)] focus:border-[var(--accent)]"
                    />
                  )
                ) : (
                  <div className="min-w-0 flex-1" />
                )}

                <button
                  type="button"
                  title="移除此填色条件"
                  onClick={() => {
                    if (openFillColorSwatchRuleId === rule.id) {
                      setOpenFillColorSwatchRuleId(null);
                    }
                    updateActiveView({
                      rowColorConditions: rowColorConditions.filter((x) => x.id !== rule.id),
                    });
                  }}
                  className="shrink-0 rounded-lg p-1 text-[var(--fg-muted)] transition-colors hover:bg-[var(--bg-hover)] hover:text-[var(--fg-primary)]"
                >
                  <X className="h-3.5 w-3.5" />
                </button>
              </div>
            );
          })}

          <button
            type="button"
            onClick={() => {
              const defaultSwatch =
                CELL_FILL_SWATCHES[
                  (rowColorConditions.length + 10) % CELL_FILL_SWATCHES.length
                ]?.value ?? '#fef9c3';
              const ops = getFilterOperatorsForType(titleColumn.type);
              const nextRule: RowColorCondition = {
                id: createUlid('rcc'),
                color: defaultSwatch,
                columnId: titleColumn.id,
                operator: ops[0]?.value ?? 'contains',
                value: '',
              };
              updateActiveView({
                rowColorConditions: [...rowColorConditions, nextRule],
              });
            }}
            className="inline-flex items-center gap-1.5 rounded-xl px-1.5 py-1 text-sm text-[var(--fg-primary)] transition-colors hover:bg-[var(--bg-hover)]"
          >
            <Plus className="h-4 w-4" /> 添加条件
          </button>
        </div>
      </AnchoredPopover>

      <AnchoredPopover
        open={openToolbarPanel === 'add-column'}
        anchorEl={addColAnchorRef.current ?? fieldsAnchorRef.current}
        onClose={() => {
          setNewColName('');
          setOpenToolbarPanel(null);
        }}
        align="start"
        minWidth={280}
        className="w-[300px] p-4 text-sm"
      >
        <div className="mb-3 text-sm font-medium text-[var(--fg-primary)]">新增字段列</div>
        <div className="space-y-3">
          <input
            type="text"
            autoFocus
            value={newColName}
            onChange={(e) => setNewColName(e.target.value)}
            onKeyDown={(e) => {
              if (e.nativeEvent.isComposing || e.keyCode === 229) return;
              if (e.key === 'Enter') {
                e.preventDefault();
                handleAddColumn();
              }
            }}
            placeholder="字段名称…"
            className="selectable-text h-9 w-full rounded-xl border border-[var(--border-default)] bg-[var(--bg-surface)] px-3 text-sm text-[var(--fg-primary)] outline-none transition-colors placeholder:text-[var(--fg-muted)] focus:border-[var(--accent)]"
          />
          <DatabaseSelect
            size="md"
            value={newColType}
            onChange={(nextType) => setNewColType(nextType as DatabaseColumnType)}
            options={COLUMN_TYPE_GROUPS.flatMap(({ group, types }) =>
              types.map((t) => ({
                value: t,
                label: COLUMN_TYPE_LABELS[t],
                group,
                icon: <ColumnTypeIcon type={t} className="h-4 w-4 text-[var(--fg-secondary)]" />,
              }))
            )}
            className="w-full"
          />
          <div className="flex items-center justify-end gap-2 pt-1">
            <button
              type="button"
              onClick={() => {
                setNewColName('');
                setOpenToolbarPanel(null);
              }}
              className="h-8 rounded-lg px-3 text-sm text-[var(--fg-secondary)] transition-colors hover:bg-[var(--bg-hover)] hover:text-[var(--fg-primary)]"
            >
              取消
            </button>
            <button
              type="button"
              onClick={handleAddColumn}
              className="h-8 rounded-lg bg-[var(--accent)] px-3.5 text-sm font-medium text-[var(--accent-fg)] transition-opacity hover:opacity-90"
            >
              添加
            </button>
          </div>
        </div>
      </AnchoredPopover>

      <AnchoredPopover
        open={openToolbarPanel === 'add-view'}
        anchorEl={addViewAnchorRef.current}
        onClose={() => {
          setNewViewName('');
          setOpenToolbarPanel(null);
        }}
        minWidth={300}
        className="w-[320px] p-4 text-sm"
      >
        <div className="mb-3 text-sm font-medium text-[var(--fg-primary)]">新建视图</div>
        <div className="space-y-3">
          <input
            type="text"
            autoFocus
            value={newViewName}
            onChange={(e) => setNewViewName(e.target.value)}
            onKeyDown={(e) => {
              if (e.nativeEvent.isComposing || e.keyCode === 229) return;
              if (e.key === 'Enter') {
                e.preventDefault();
                handleAddView();
              }
            }}
            placeholder="视图名称…"
            className="selectable-text h-9 w-full rounded-xl border border-[var(--border-default)] bg-[var(--bg-surface)] px-3 text-sm text-[var(--fg-primary)] outline-none transition-colors placeholder:text-[var(--fg-muted)] focus:border-[var(--accent)]"
          />
          <div className="grid grid-cols-5 gap-1.5">
            {(
              [
                { id: 'table', label: '表格', Icon: Table2 },
                { id: 'kanban', label: '看板', Icon: Kanban },
                { id: 'gallery', label: '画册', Icon: LayoutGrid },
                { id: 'calendar', label: '日历', Icon: Calendar },
                { id: 'list', label: '清单', Icon: List },
              ] as const
            ).map(({ id, label, Icon }) => (
              <button
                key={id}
                type="button"
                onClick={() => setNewViewType(id)}
                className={`flex flex-col items-center gap-1 rounded-xl border py-2 text-xs transition-colors cursor-pointer ${
                  newViewType === id
                    ? 'border-[var(--accent)]/40 bg-[var(--accent-soft)] font-medium text-[var(--accent)]'
                    : 'border-[var(--border-default)] bg-[var(--bg-surface)] text-[var(--fg-secondary)] hover:bg-[var(--bg-hover)] hover:text-[var(--fg-primary)]'
                }`}
              >
                <Icon className="h-4 w-4" />
                <span>{label}</span>
              </button>
            ))}
          </div>
          <div className="flex items-center justify-end gap-2 pt-1">
            <button
              type="button"
              onClick={() => {
                setNewViewName('');
                setOpenToolbarPanel(null);
              }}
              className="h-8 rounded-lg px-3 text-sm text-[var(--fg-secondary)] transition-colors hover:bg-[var(--bg-hover)] hover:text-[var(--fg-primary)]"
            >
              取消
            </button>
            <button
              type="button"
              onClick={handleAddView}
              className="h-8 rounded-lg bg-[var(--accent)] px-3.5 text-sm font-medium text-[var(--accent-fg)] transition-opacity hover:opacity-90"
            >
              创建
            </button>
          </div>
        </div>
      </AnchoredPopover>

      <AnchoredPopover
        open={openToolbarPanel === 'row-height'}
        anchorEl={rowHeightAnchorRef.current}
        onClose={() => setOpenToolbarPanel(null)}
        align="start"
        minWidth={180}
        className="w-48 p-1.5 text-sm"
      >
        <div className="space-y-0.5">
          {ROW_HEIGHT_OPTIONS.map((opt) => {
            const isCurrent = activeRowHeight === opt.value;
            return (
              <button
                key={opt.value}
                type="button"
                onClick={() => {
                  updateActiveView({ rowHeight: opt.value });
                  setOpenToolbarPanel(null);
                }}
                className={`flex w-full items-center justify-between rounded-lg px-2.5 py-1.5 text-left text-sm transition-colors cursor-pointer ${
                  isCurrent
                    ? 'bg-[var(--accent-soft)] font-medium text-[var(--accent)]'
                    : 'text-[var(--fg-primary)] hover:bg-[var(--bg-hover)]'
                }`}
              >
                <span>{opt.label}</span>
                <span className="flex items-center gap-1.5 text-xs">
                  <span className={isCurrent ? 'text-[var(--accent)]/80' : 'text-[var(--fg-muted)]'}>
                    {opt.hint ?? `${opt.px}px`}
                  </span>
                  {isCurrent && <Check className="h-3.5 w-3.5 shrink-0 text-[var(--accent)]" />}
                </span>
              </button>
            );
          })}
        </div>
      </AnchoredPopover>

      <AnchoredPopover
        open={!hideMoreMenu && openToolbarPanel === 'more'}
        anchorEl={moreAnchorRef.current}
        onClose={() => setOpenToolbarPanel(null)}
        align="end"
        minWidth={200}
        className="w-52 p-1.5 text-sm"
      >
        <div className="px-2.5 pb-1 pt-1 text-xs font-medium text-[var(--fg-muted)]">
          数据与导出
        </div>
        <div className="space-y-0.5">
          <button
            type="button"
            onClick={() => {
              handleCopyMarkdownTable();
              setOpenToolbarPanel(null);
            }}
            className="flex w-full items-center gap-2 rounded-lg px-2.5 py-1.5 text-left text-[var(--fg-primary)] transition-colors hover:bg-[var(--bg-hover)]"
          >
            <Copy className="h-3.5 w-3.5 text-[var(--sidebar-icon)]" />
            <span>复制 Markdown 表格</span>
          </button>
          <button
            type="button"
            onClick={() => void handleExportCsvAction()}
            className="flex w-full items-center gap-2 rounded-lg px-2.5 py-1.5 text-left text-[var(--fg-primary)] transition-colors hover:bg-[var(--bg-hover)]"
          >
            <Download className="h-3.5 w-3.5 text-[var(--sidebar-icon)]" />
            <span>导出 CSV</span>
          </button>
          {!readOnlyReason && (
            <button
              type="button"
              onClick={() => {
                setOpenToolbarPanel(null);
                setCsvModal({ open: true, mode: 'import', text: '' });
              }}
              className="flex w-full items-center gap-2 rounded-lg px-2.5 py-1.5 text-left text-[var(--fg-primary)] transition-colors hover:bg-[var(--bg-hover)]"
            >
              <Upload className="h-3.5 w-3.5 text-[var(--sidebar-icon)]" />
              <span>导入 CSV</span>
            </button>
          )}
        </div>
      </AnchoredPopover>

      {/* ———— 表头列菜单 / 字段编辑浮层（Portal 防裁剪 + 点击外部关闭） ———— */}
      <AnchoredPopover
        open={Boolean(activeMenuColumn && !readOnlyReason)}
        anchorEl={
          columnMenuAnchorRect
            ? null
            : activeMenuColumn
              ? headerRefs.current.get(activeMenuColumn.id) ?? null
              : null
        }
        anchorRect={columnMenuAnchorRect}
        onClose={() => {
          setColumnMenuId(null);
          setColumnMenuAnchorRect(null);
          setColumnMenuMode('menu');
          setColEditDraft(null);
          setOpenColorPicker(null);
          setEditOptDrag(null);
        }}
        minWidth={columnMenuMode === 'menu' ? 224 : 320}
        className={columnMenuMode === 'menu' ? 'w-56 p-1.5 text-sm' : 'w-80 p-4 text-sm'}
      >
        {activeMenuColumn && columnMenuMode === 'menu' && (() => {
          const colVisibleIdx = visibleColumns.findIndex((c) => c.id === activeMenuColumn.id);
          const isFrozenHere =
            colVisibleIdx !== -1 && (activeView.frozenColumnCount ?? 1) === colVisibleIdx + 1;
          const canGroupBy = true;
          const isWrapped = activeView.wrapCells === true;
          return (
            <div className="space-y-0.5 text-[var(--fg-primary)]">
              <button
                type="button"
                onClick={() => {
                  const rawDef = activeMenuColumn.defaultValue;
                  const defaultVal =
                    rawDef === null || rawDef === undefined
                      ? ''
                      : Array.isArray(rawDef)
                        ? typeof rawDef[0] === 'string'
                          ? rawDef[0]
                          : ''
                        : typeof rawDef === 'string' || typeof rawDef === 'number'
                          ? String(rawDef)
                          : '';
                  const initialOptions = (activeMenuColumn.options ?? []).map((o) => ({ ...o }));
                  const needsOpts =
                    activeMenuColumn.type === 'select' ||
                    activeMenuColumn.type === 'multi_select' ||
                    activeMenuColumn.type === 'status';
                  setColEditDraft({
                    name: activeMenuColumn.name,
                    type: activeMenuColumn.type === 'status' ? 'select' : activeMenuColumn.type,
                    defaultValue: defaultVal,
                    numberFormat: activeMenuColumn.numberFormat ?? 'plain',
                    options:
                      needsOpts && initialOptions.length === 0
                        ? [{ id: createUlid('opt'), label: '', color: 'blue_1' }]
                        : initialOptions,
                    dateFormat: activeMenuColumn.dateFormat ?? 'YYYY/MM/DD',
                    includeTime:
                      activeMenuColumn.type === 'created_time' ||
                      activeMenuColumn.type === 'updated_time'
                        ? (activeMenuColumn.includeTime ?? true)
                        : Boolean(activeMenuColumn.includeTime),
                    defaultToCreateDate: Boolean(activeMenuColumn.defaultToCreateDate),
                    formulaExpression: activeMenuColumn.formulaExpression ?? '',
                    autoNumberRules:
                      activeMenuColumn.autoNumberRules && activeMenuColumn.autoNumberRules.length > 0
                        ? activeMenuColumn.autoNumberRules.map((r) => ({ ...r }))
                        : DEFAULT_AUTO_NUMBER_RULES.map((r) => ({ ...r })),
                    progressStart: String(activeMenuColumn.progressStart ?? 0),
                    progressTarget: String(activeMenuColumn.progressTarget ?? 100),
                    decimalPlaces:
                      activeMenuColumn.decimalPlaces ??
                      (activeMenuColumn.type === 'currency' ? 2 : 0),
                    currencyCode: activeMenuColumn.currencyCode ?? 'CNY',
                  });
                  setOpenColorPicker(null);
                  setEditOptDrag(null);
                  setColumnMenuMode('edit');
                }}
                className="flex w-full items-center gap-2.5 rounded-lg px-2.5 py-1.5 text-left transition-colors hover:bg-[var(--bg-hover)]"
              >
                <Pencil className="h-4 w-4 shrink-0 text-[var(--sidebar-icon)]" />
                <span>修改字段/列</span>
              </button>
              <button
                type="button"
                onClick={() => {
                  handleDuplicateColumn(activeMenuColumn.id);
                  setColumnMenuMode('menu');
                }}
                className="flex w-full items-center gap-2.5 rounded-lg px-2.5 py-1.5 text-left transition-colors hover:bg-[var(--bg-hover)]"
              >
                <Copy className="h-4 w-4 shrink-0 text-[var(--sidebar-icon)]" />
                <span>复制字段/列</span>
              </button>

              <div className="my-1 border-t border-[var(--border-subtle)]" />

              <button
                type="button"
                disabled={activeMenuColumn.type === 'title'}
                onClick={() => {
                  handleInsertColumnRelative(activeMenuColumn.id, 'left');
                  setColumnMenuId(null);
                  setColumnMenuAnchorRect(null);
                }}
                className="flex w-full items-center gap-2.5 rounded-lg px-2.5 py-1.5 text-left transition-colors hover:bg-[var(--bg-hover)] disabled:opacity-40 disabled:hover:bg-transparent"
              >
                <ArrowLeftToLine className="h-4 w-4 shrink-0 text-[var(--sidebar-icon)]" />
                <span>向左插入字段/列</span>
              </button>
              <button
                type="button"
                onClick={() => {
                  handleInsertColumnRelative(activeMenuColumn.id, 'right');
                  setColumnMenuId(null);
                  setColumnMenuAnchorRect(null);
                }}
                className="flex w-full items-center gap-2.5 rounded-lg px-2.5 py-1.5 text-left transition-colors hover:bg-[var(--bg-hover)]"
              >
                <ArrowRightToLine className="h-4 w-4 shrink-0 text-[var(--sidebar-icon)]" />
                <span>向右插入字段/列</span>
              </button>
              <button
                type="button"
                onClick={() => {
                  if (colVisibleIdx !== -1) {
                    updateActiveView({
                      frozenColumnCount: isFrozenHere ? 1 : colVisibleIdx + 1,
                    });
                  }
                  setColumnMenuId(null);
                  setColumnMenuAnchorRect(null);
                }}
                className="flex w-full items-center gap-2.5 rounded-lg px-2.5 py-1.5 text-left transition-colors hover:bg-[var(--bg-hover)]"
              >
                <Pin
                  className={`h-4 w-4 shrink-0 ${
                    isFrozenHere ? 'text-[var(--accent)]' : 'text-[var(--sidebar-icon)]'
                  }`}
                />
                <span className="flex-1">
                  {isFrozenHere && colVisibleIdx > 0 ? '取消冻结至此列' : '冻结至此字段/列'}
                </span>
              </button>
              <button
                type="button"
                onClick={() => updateActiveView({ wrapCells: !isWrapped })}
                className="flex w-full items-center gap-2.5 rounded-lg px-2.5 py-1.5 text-left transition-colors hover:bg-[var(--bg-hover)]"
              >
                <WrapText className="h-4 w-4 shrink-0 text-[var(--sidebar-icon)]" />
                <span className="flex-1">自动换行</span>
                <span
                  aria-hidden
                  className={`inline-flex h-5 w-9 shrink-0 items-center rounded-full p-0.5 transition-colors ${
                    isWrapped ? 'bg-[var(--fg-primary)]' : 'bg-[var(--border-default)]'
                  }`}
                >
                  <span
                    className={`h-4 w-4 rounded-full bg-white shadow-sm transition-transform ${
                      isWrapped ? 'translate-x-4' : 'translate-x-0'
                    }`}
                  />
                </span>
              </button>

              <div className="my-1 border-t border-[var(--border-subtle)]" />

              <button
                type="button"
                onClick={() => handleQuickSortColumn(activeMenuColumn.id, 'asc')}
                className="flex w-full items-center gap-2.5 rounded-lg px-2.5 py-1.5 text-left transition-colors hover:bg-[var(--bg-hover)]"
              >
                <ArrowUpAZ className="h-4 w-4 shrink-0 text-[var(--sidebar-icon)]" />
                <span>按 A 到 Z 排序</span>
              </button>
              <button
                type="button"
                onClick={() => handleQuickSortColumn(activeMenuColumn.id, 'desc')}
                className="flex w-full items-center gap-2.5 rounded-lg px-2.5 py-1.5 text-left transition-colors hover:bg-[var(--bg-hover)]"
              >
                <ArrowDownAZ className="h-4 w-4 shrink-0 text-[var(--sidebar-icon)]" />
                <span>按 Z 到 A 排序</span>
              </button>
              <button
                type="button"
                onClick={() => {
                  const ops = getFilterOperatorsForType(activeMenuColumn.type);
                  const newFilter: FilterCondition = {
                    id: createUlid('flt'),
                    columnId: activeMenuColumn.id,
                    operator: ops[0]?.value ?? 'contains',
                    value: activeMenuColumn.type === 'checkbox' ? 'true' : '',
                  };
                  updateActiveView({
                    filters: [...(activeView.filters ?? []), newFilter],
                  });
                  setColumnMenuId(null);
                  setColumnMenuAnchorRect(null);
                  setOpenToolbarPanel('filter');
                }}
                className="flex w-full items-center gap-2.5 rounded-lg px-2.5 py-1.5 text-left transition-colors hover:bg-[var(--bg-hover)]"
              >
                <Filter className="h-4 w-4 shrink-0 text-[var(--sidebar-icon)]" />
                <span>按此字段筛选</span>
              </button>
              <button
                type="button"
                disabled={!canGroupBy}
                title="按此字段分组"
                onClick={() => {
                  const targetColId = activeMenuColumn.id;
                  if (activeView.type === 'kanban') {
                    updateActiveView({ groupByColumnId: targetColId });
                  } else {
                    const exists = activeGroups.some((g) => g.columnId === targetColId);
                    if (!exists) {
                      updateActiveView({
                        groups: [...activeGroups, { columnId: targetColId, direction: 'asc' }],
                      });
                    }
                    setOpenToolbarPanel('group');
                  }
                  setColumnMenuId(null);
                  setColumnMenuAnchorRect(null);
                }}
                className="flex w-full items-center gap-2.5 rounded-lg px-2.5 py-1.5 text-left transition-colors hover:bg-[var(--bg-hover)] disabled:opacity-40 disabled:hover:bg-transparent"
              >
                <List className="h-4 w-4 shrink-0 text-[var(--sidebar-icon)]" />
                <span>按此字段分组</span>
              </button>

              {activeMenuColumn.type !== 'title' && (
                <>
                  <div className="my-1 border-t border-[var(--border-subtle)]" />
                  <button
                    type="button"
                    onClick={() => {
                      const prev = activeView.hiddenColumnIds ?? [];
                      if (!prev.includes(activeMenuColumn.id)) {
                        updateActiveView({ hiddenColumnIds: [...prev, activeMenuColumn.id] });
                      }
                      setColumnMenuId(null);
                      setColumnMenuAnchorRect(null);
                    }}
                    className="flex w-full items-center gap-2.5 rounded-lg px-2.5 py-1.5 text-left transition-colors hover:bg-[var(--bg-hover)]"
                  >
                    <EyeOff className="h-4 w-4 shrink-0 text-[var(--sidebar-icon)]" />
                    <span>隐藏字段/列</span>
                  </button>
                  <button
                    type="button"
                    onClick={() => {
                      handleDeleteColumn(activeMenuColumn.id);
                      setColumnMenuMode('menu');
                    }}
                    className="flex w-full items-center gap-2.5 rounded-lg px-2.5 py-1.5 text-left text-[var(--danger)] transition-colors hover:bg-[var(--danger-soft)]"
                  >
                    <Trash2 className="h-4 w-4 shrink-0" />
                    <span>删除字段/列</span>
                  </button>
                </>
              )}
            </div>
          );
        })()}

        {activeMenuColumn && columnMenuMode === 'edit' && colEditDraft && (() => {
          const closeEdit = () => {
            setColumnMenuId(null);
            setColumnMenuAnchorRect(null);
            setColumnMenuMode('menu');
            setColEditDraft(null);
            setOpenColorPicker(null);
            setEditOptDrag(null);
          };
          const commitEdit = () => {
            const colId = activeMenuColumn.id;
            const draft = colEditDraft;
            mutateBundle((r) =>
              r.updateSchema((s) => ({
                ...s,
                columns: s.columns.map((c) => {
                  if (c.id !== colId) return c;
                  const nextType = c.type === 'title' ? 'title' : draft.type;
                  const nextName = draft.name.trim() || c.name;
                  const isTextLike =
                    nextType === 'text' ||
                    nextType === 'title' ||
                    nextType === 'url' ||
                    nextType === 'email' ||
                    nextType === 'phone' ||
                    nextType === 'location' ||
                    nextType === 'barcode';
                  const isNumericLike =
                    nextType === 'number' || nextType === 'progress' || nextType === 'currency';
                  const isOptionType =
                    nextType === 'select' ||
                    nextType === 'multi_select' ||
                    nextType === 'status';
                  const cleanedOptions = isOptionType
                    ? draft.options
                        .map((o) => ({ ...o, label: o.label.trim() }))
                        .filter((o) => o.label.length > 0)
                    : c.options;
                  let nextDefaultValue: CellValue | undefined = undefined;
                  if (isNumericLike) {
                    const trimmed = draft.defaultValue.trim();
                    if (trimmed !== '' && Number.isFinite(Number(trimmed))) {
                      nextDefaultValue = Number(trimmed);
                    }
                  } else if (isTextLike) {
                    if (draft.defaultValue !== '') {
                      nextDefaultValue = draft.defaultValue;
                    }
                  } else if (isOptionType && draft.defaultValue) {
                    const validOpt = cleanedOptions?.some((o) => o.id === draft.defaultValue);
                    if (validOpt) {
                      nextDefaultValue =
                        nextType === 'multi_select' ? [draft.defaultValue] : draft.defaultValue;
                    }
                  }
                  const parsedStart = Number(draft.progressStart);
                  const parsedTarget = Number(draft.progressTarget);
                  const nextAggregation =
                    nextType !== c.type
                      ? nextType === 'number' || nextType === 'currency'
                        ? 'sum'
                        : 'none'
                      : c.aggregation;
                  return {
                    ...c,
                    name: nextName,
                    type: nextType,
                    defaultValue: nextDefaultValue,
                    numberFormat: nextType === 'number' ? draft.numberFormat : c.numberFormat,
                    options: cleanedOptions,
                    dateFormat:
                      nextType === 'date' ||
                      nextType === 'created_time' ||
                      nextType === 'updated_time'
                        ? draft.dateFormat
                        : c.dateFormat,
                    includeTime:
                      nextType === 'date' ||
                      nextType === 'created_time' ||
                      nextType === 'updated_time'
                        ? draft.includeTime
                        : c.includeTime,
                    defaultToCreateDate:
                      nextType === 'date' ? draft.defaultToCreateDate : c.defaultToCreateDate,
                    formulaExpression:
                      nextType === 'formula' ? draft.formulaExpression : c.formulaExpression,
                    autoNumberRules:
                      nextType === 'auto_number' ? draft.autoNumberRules : c.autoNumberRules,
                    progressStart:
                      nextType === 'progress'
                        ? Number.isFinite(parsedStart)
                          ? parsedStart
                          : 0
                        : c.progressStart,
                    progressTarget:
                      nextType === 'progress'
                        ? Number.isFinite(parsedTarget)
                          ? parsedTarget
                          : 100
                        : c.progressTarget,
                    decimalPlaces:
                      nextType === 'number' || nextType === 'progress' || nextType === 'currency'
                        ? draft.decimalPlaces
                        : c.decimalPlaces,
                    currencyCode:
                      nextType === 'currency' ? draft.currencyCode : c.currencyCode,
                    aggregation: nextAggregation,
                  };
                }),
              }))
            );
            closeEdit();
          };
          const isTextLikeDraft =
            colEditDraft.type === 'text' ||
            colEditDraft.type === 'title' ||
            colEditDraft.type === 'url' ||
            colEditDraft.type === 'email' ||
            colEditDraft.type === 'phone' ||
            colEditDraft.type === 'location' ||
            colEditDraft.type === 'barcode';
          const isOptionDraft =
            colEditDraft.type === 'select' ||
            colEditDraft.type === 'multi_select' ||
            colEditDraft.type === 'status';
          return (
            <div className="space-y-3.5 text-[var(--fg-primary)]">
              <div>
                <label className="mb-1.5 block text-sm font-medium text-[var(--fg-primary)]">
                  标题
                </label>
                <input
                  type="text"
                  autoFocus
                  value={colEditDraft.name}
                  onChange={(e) =>
                    setColEditDraft((prev) => (prev ? { ...prev, name: e.target.value } : prev))
                  }
                  onFocus={(e) => e.currentTarget.select()}
                  onKeyDown={(e) => {
                    if (e.nativeEvent.isComposing || e.keyCode === 229) return;
                    if (e.key === 'Enter') {
                      e.preventDefault();
                      commitEdit();
                    }
                  }}
                  placeholder="请输入标题"
                  className="selectable-text w-full rounded-xl border border-[var(--border-default)] bg-[var(--bg-surface)] px-3 py-2 text-sm text-[var(--fg-primary)] outline-none transition-shadow placeholder:text-[var(--fg-muted)] focus:border-[var(--border-strong)] focus:ring-2 focus:ring-[var(--fg-muted)]/20"
                />
              </div>

              <div>
                <label className="mb-1.5 block text-sm font-medium text-[var(--fg-primary)]">
                  字段类型
                </label>
                {(() => {
                  const isPrimaryColumn =
                    activeMenuColumn.type === 'title' || activeMenuColumn.id === titleColumn.id;
                  const selectValue =
                    colEditDraft.type === 'title' ? 'text' : colEditDraft.type;
                  return (
                    <DatabaseSelect
                      size="md"
                      value={selectValue}
                      onChange={(next) => {
                        const nextType = next as DatabaseColumnType;
                        setOpenColorPicker(null);
                        setColEditDraft((prev) => {
                          if (!prev) return prev;
                          const needsOpts =
                            nextType === 'select' ||
                            nextType === 'multi_select' ||
                            nextType === 'status';
                          const nextOptions = needsOpts
                            ? prev.options.length > 0
                              ? prev.options
                              : nextType === 'status'
                                ? DEFAULT_STATUS_OPTIONS.map((o) => ({ ...o }))
                                : [{ id: createUlid('opt'), label: '', color: 'blue_1' as const }]
                            : prev.options;
                          const isTimestamp =
                            nextType === 'created_time' || nextType === 'updated_time';
                          return {
                            ...prev,
                            type: nextType,
                            defaultValue: '',
                            options: nextOptions,
                            includeTime: isTimestamp ? true : prev.includeTime,
                            decimalPlaces:
                              nextType === 'currency'
                                ? 2
                                : nextType === 'progress'
                                  ? 0
                                  : prev.decimalPlaces,
                          };
                        });
                      }}
                      options={COLUMN_TYPE_GROUPS.flatMap(({ group, types }) =>
                        types.map((t) => {
                          const disabled = isPrimaryColumn && !PRIMARY_KEY_ALLOWED_TYPES.has(t);
                          return {
                            value: t,
                            label: COLUMN_TYPE_LABELS[t],
                            group,
                            disabled,
                            icon: (
                              <ColumnTypeIcon
                                type={t}
                                className={`h-4 w-4 ${disabled ? 'text-[var(--fg-muted)]' : 'text-[var(--fg-secondary)]'}`}
                              />
                            ),
                          };
                        })
                      )}
                      className="w-full rounded-xl"
                    />
                  );
                })()}
              </div>

              {colEditDraft.type === 'number' && (
                <div className="space-y-3">
                  <div>
                    <label className="mb-1.5 block text-sm font-medium text-[var(--fg-primary)]">
                      数值格式
                    </label>
                    <DatabaseSelect
                      size="md"
                      value={colEditDraft.numberFormat}
                      onChange={(nextFmt) =>
                        setColEditDraft((prev) =>
                          prev ? { ...prev, numberFormat: nextFmt as NumberFormatType } : prev
                        )
                      }
                      options={[
                        { value: 'plain', label: '数字' },
                        { value: 'percent', label: '百分比' },
                        { value: 'comma', label: '千分位' },
                      ]}
                      className="w-full rounded-xl"
                    />
                  </div>
                  <div>
                    <label className="mb-1.5 block text-sm font-medium text-[var(--fg-primary)]">
                      小数位数
                    </label>
                    <DatabaseSelect
                      size="md"
                      value={String(colEditDraft.decimalPlaces)}
                      onChange={(val) =>
                        setColEditDraft((prev) =>
                          prev ? { ...prev, decimalPlaces: Number(val) } : prev
                        )
                      }
                      options={[
                        { value: '0', label: '整数 (0)' },
                        { value: '1', label: '1 位小数 (0.0)' },
                        { value: '2', label: '2 位小数 (0.00)' },
                        { value: '3', label: '3 位小数 (0.000)' },
                        { value: '4', label: '4 位小数 (0.0000)' },
                      ]}
                      className="w-full rounded-xl"
                    />
                  </div>
                </div>
              )}

              {(isTextLikeDraft || colEditDraft.type === 'number') && (
                <div>
                  <label className="mb-1.5 block text-sm font-medium text-[var(--fg-primary)]">
                    默认值
                  </label>
                  <input
                    type={colEditDraft.type === 'number' ? 'number' : 'text'}
                    value={colEditDraft.defaultValue}
                    onChange={(e) =>
                      setColEditDraft((prev) =>
                        prev ? { ...prev, defaultValue: e.target.value } : prev
                      )
                    }
                    onKeyDown={(e) => {
                      if (e.nativeEvent.isComposing || e.keyCode === 229) return;
                      if (e.key === 'Enter') {
                        e.preventDefault();
                        commitEdit();
                      }
                    }}
                    placeholder="请输入默认值"
                    className="selectable-text w-full rounded-xl border border-[var(--border-default)] bg-[var(--bg-surface)] px-3 py-2 text-sm text-[var(--fg-primary)] outline-none transition-shadow placeholder:text-[var(--fg-muted)] focus:border-[var(--border-strong)] focus:ring-2 focus:ring-[var(--fg-muted)]/20"
                  />
                </div>
              )}

              {isOptionDraft && (
                <>
                  <div>
                    <label className="mb-1.5 block text-sm font-medium text-[var(--fg-primary)]">
                      选项内容
                    </label>
                    <div className="rounded-xl bg-[color-mix(in_srgb,var(--bg-muted)_55%,var(--bg-surface))] p-2.5">
                      <button
                        type="button"
                        onClick={() =>
                          setColEditDraft((prev) =>
                            prev
                              ? {
                                  ...prev,
                                  options: [
                                    ...prev.options,
                                    {
                                      id: createUlid('opt'),
                                      label: '',
                                      color:
                                        PILL_COLORS[prev.options.length % PILL_COLORS.length]!,
                                    },
                                  ],
                                }
                              : prev
                          )
                        }
                        className="mb-2 flex items-center gap-1 rounded-lg px-1.5 py-1 text-sm font-medium text-[var(--accent)] transition-colors hover:bg-[var(--bg-hover)]"
                      >
                        <Plus className="h-4 w-4" />
                        <span>添加选项</span>
                      </button>
                      <div
                        ref={editOptListRef}
                        className="sedge-scroll max-h-56 space-y-1.5 overflow-y-auto pr-0.5"
                      >
                        {colEditDraft.options.map((opt, optIdx) => {
                          const swatchStyle = getPillSwatchStyle(opt.color);
                          const isDraggingOpt = editOptDrag?.optId === opt.id;
                          let optShiftY = 0;
                          if (editOptDrag && !isDraggingOpt) {
                            if (
                              editOptDrag.startIndex < editOptDrag.targetIndex &&
                              optIdx > editOptDrag.startIndex &&
                              optIdx <= editOptDrag.targetIndex
                            ) {
                              optShiftY = -editOptDrag.rowStep;
                            } else if (
                              editOptDrag.startIndex > editOptDrag.targetIndex &&
                              optIdx >= editOptDrag.targetIndex &&
                              optIdx < editOptDrag.startIndex
                            ) {
                              optShiftY = editOptDrag.rowStep;
                            }
                          }
                          return (
                            <div
                              key={opt.id}
                              data-edit-opt-id={opt.id}
                              style={{
                                position: 'relative',
                                zIndex: isDraggingOpt ? 20 : undefined,
                                transform: isDraggingOpt
                                  ? `translateY(${editOptDrag.offsetY}px)`
                                  : optShiftY !== 0
                                    ? `translateY(${optShiftY}px)`
                                    : undefined,
                                transition:
                                  editOptDrag && !isDraggingOpt
                                    ? 'transform 150ms cubic-bezier(0.2, 0, 0, 1)'
                                    : undefined,
                              }}
                              className={`flex items-center gap-1.5 rounded-lg ${
                                editOptDrag ? 'select-none' : ''
                              }`}
                            >
                              <span
                                title="拖动排序"
                                onPointerDown={(e) =>
                                  startEditOptDrag(e, opt.id, optIdx, colEditDraft.options.length)
                                }
                                className={`flex h-5 w-4 shrink-0 cursor-grab items-center justify-center transition-colors active:cursor-grabbing ${
                                  isDraggingOpt
                                    ? 'text-[var(--accent)]'
                                    : 'text-[var(--fg-muted)] hover:text-[var(--fg-primary)]'
                                }`}
                              >
                                <GripVertical className="h-3.5 w-3.5" />
                              </span>
                              <button
                                type="button"
                                title="选择颜色"
                                data-sedge-color-trigger="true"
                                onClick={(e) => {
                                  const rect = e.currentTarget.getBoundingClientRect();
                                  setOpenColorPicker((prev) =>
                                    prev?.optId === opt.id
                                      ? null
                                      : {
                                          optId: opt.id,
                                          rect: {
                                            top: rect.top,
                                            left: rect.left,
                                            right: rect.right,
                                            bottom: rect.bottom,
                                          },
                                        }
                                  );
                                }}
                                style={{
                                  backgroundColor: swatchStyle.bg,
                                  color: swatchStyle.fg,
                                }}
                                className="flex h-5 w-5 shrink-0 items-center justify-center rounded-full transition-transform hover:scale-105"
                              >
                                <svg viewBox="0 0 10 6" className="h-1.5 w-2 fill-current">
                                  <path d="M1 1l4 4 4-4H1z" />
                                </svg>
                              </button>
                              <input
                                type="text"
                                value={opt.label}
                                onChange={(e) => {
                                  const nextLabel = e.target.value;
                                  setColEditDraft((prev) =>
                                    prev
                                      ? {
                                          ...prev,
                                          options: prev.options.map((o) =>
                                            o.id === opt.id ? { ...o, label: nextLabel } : o
                                          ),
                                        }
                                      : prev
                                  );
                                }}
                                onKeyDown={(e) => {
                                  if (e.nativeEvent.isComposing || e.keyCode === 229) return;
                                  if (e.key === 'Enter') {
                                    e.preventDefault();
                                    setColEditDraft((prev) =>
                                      prev
                                        ? {
                                            ...prev,
                                            options: [
                                              ...prev.options,
                                              {
                                                id: createUlid('opt'),
                                                label: '',
                                                color:
                                                  PILL_COLORS[
                                                    prev.options.length % PILL_COLORS.length
                                                  ]!,
                                              },
                                            ],
                                          }
                                        : prev
                                    );
                                  }
                                }}
                                placeholder="请输入选项"
                                className="selectable-text min-w-0 flex-1 rounded-lg border border-[var(--border-default)] bg-[var(--bg-surface)] px-2.5 py-1.5 text-sm text-[var(--fg-primary)] outline-none transition-shadow placeholder:text-[var(--fg-muted)] focus:border-[var(--border-strong)] focus:ring-2 focus:ring-[var(--fg-muted)]/20"
                              />
                              <button
                                type="button"
                                title="删除选项"
                                onClick={() => {
                                  if (openColorPicker?.optId === opt.id) {
                                    setOpenColorPicker(null);
                                  }
                                  setColEditDraft((prev) =>
                                    prev
                                      ? {
                                          ...prev,
                                          defaultValue:
                                            prev.defaultValue === opt.id ? '' : prev.defaultValue,
                                          options: prev.options.filter((o) => o.id !== opt.id),
                                        }
                                      : prev
                                  );
                                }}
                                className="shrink-0 rounded-lg p-1 text-[var(--fg-muted)] transition-colors hover:bg-[var(--bg-hover)] hover:text-[var(--fg-primary)]"
                              >
                                <X className="h-3.5 w-3.5" />
                              </button>
                            </div>
                          );
                        })}
                      </div>
                    </div>
                  </div>
                  <div>
                    <label className="mb-1.5 block text-sm font-medium text-[var(--fg-primary)]">
                      默认值
                    </label>
                    <DatabaseSelect
                      size="md"
                      value={colEditDraft.defaultValue}
                      onChange={(nextVal) =>
                        setColEditDraft((prev) =>
                          prev ? { ...prev, defaultValue: nextVal } : prev
                        )
                      }
                      placeholder="请选择选项"
                      options={[
                        { value: '', label: '无默认值' },
                        ...colEditDraft.options
                          .filter((o) => o.label.trim().length > 0)
                          .map((o) => ({
                            value: o.id,
                            label: o.label.trim(),
                            icon: (
                              <span
                                className="h-2.5 w-2.5 shrink-0 rounded-full"
                                style={{ backgroundColor: getPillSwatchStyle(o.color).bg }}
                              />
                            ),
                          })),
                      ]}
                      className="w-full rounded-xl"
                    />
                  </div>
                  {openColorPicker &&
                    typeof document !== 'undefined' &&
                    (() => {
                      const activeOpt = colEditDraft.options.find(
                        (o) => o.id === openColorPicker.optId
                      );
                      if (!activeOpt) return null;
                      const paletteWidth = 304;
                      const paletteHeight = 128;
                      const margin = 10;
                      let left = openColorPicker.rect.right + 10;
                      if (left + paletteWidth > window.innerWidth - margin) {
                        left = Math.max(margin, openColorPicker.rect.left - paletteWidth - 10);
                      }
                      let top = openColorPicker.rect.top - 24;
                      if (top + paletteHeight > window.innerHeight - margin) {
                        top = window.innerHeight - paletteHeight - margin;
                      }
                      top = Math.max(margin, top);
                      return createPortal(
                        <div
                          data-sedge-select-menu="true"
                          data-sedge-color-picker="true"
                          style={{ position: 'fixed', top, left, width: paletteWidth }}
                          onMouseDown={(e) => e.stopPropagation()}
                          onClick={(e) => e.stopPropagation()}
                          className="z-[95] rounded-xl border border-[var(--border-default)] bg-[var(--bg-elevated)] p-3 shadow-xl"
                        >
                          <div className="grid grid-cols-11 gap-1.5">
                            {PILL_PALETTE_44.map((swatch) => {
                              const active = activeOpt.color === swatch.token;
                              return (
                                <button
                                  key={swatch.token}
                                  type="button"
                                  onClick={() => {
                                    setColEditDraft((prev) =>
                                      prev
                                        ? {
                                            ...prev,
                                            options: prev.options.map((o) =>
                                              o.id === activeOpt.id
                                                ? { ...o, color: swatch.token }
                                                : o
                                            ),
                                          }
                                        : prev
                                    );
                                    setOpenColorPicker(null);
                                  }}
                                  style={{ backgroundColor: swatch.bg }}
                                  className={`h-5 w-5 rounded-[5px] transition-transform hover:scale-110 ${
                                    active
                                      ? 'ring-2 ring-[var(--accent)] ring-offset-2 ring-offset-[var(--bg-elevated)]'
                                      : ''
                                  }`}
                                />
                              );
                            })}
                          </div>
                        </div>,
                        document.body
                      );
                    })()}
                </>
              )}

              {(colEditDraft.type === 'date' ||
                colEditDraft.type === 'created_time' ||
                colEditDraft.type === 'updated_time') && (
                <>
                  <div>
                    <label className="mb-1.5 block text-sm font-medium text-[var(--fg-primary)]">
                      日期格式
                    </label>
                    <DatabaseSelect
                      size="md"
                      value={colEditDraft.dateFormat}
                      onChange={(nextFmt) =>
                        setColEditDraft((prev) =>
                          prev ? { ...prev, dateFormat: nextFmt as DateFormatType } : prev
                        )
                      }
                      options={[
                        { value: 'YYYY/MM/DD', label: '2026/01/30' },
                        { value: 'YYYY-MM-DD', label: '2026-01-30' },
                        { value: 'YYYY年MM月DD日', label: '2026年01月30日' },
                        { value: 'MM/DD/YYYY', label: '01/30/2026' },
                        { value: 'DD/MM/YYYY', label: '30/01/2026' },
                      ]}
                      className="w-full rounded-xl"
                    />
                  </div>
                  <div className="flex items-center justify-between py-0.5">
                    <span className="text-sm text-[var(--fg-primary)]">显示时间</span>
                    <button
                      type="button"
                      role="switch"
                      aria-checked={colEditDraft.includeTime}
                      onClick={() =>
                        setColEditDraft((prev) =>
                          prev ? { ...prev, includeTime: !prev.includeTime } : prev
                        )
                      }
                      className={`relative inline-flex h-6 w-11 shrink-0 cursor-pointer items-center rounded-full transition-colors ${
                        colEditDraft.includeTime
                          ? 'bg-[var(--accent)]'
                          : 'bg-[var(--border-default)]'
                      }`}
                    >
                      <span
                        className={`inline-block h-5 w-5 transform rounded-full bg-white shadow transition-transform ${
                          colEditDraft.includeTime ? 'translate-x-5' : 'translate-x-0.5'
                        }`}
                      />
                    </button>
                  </div>
                  {colEditDraft.type === 'date' && (
                    <div className="flex items-center justify-between py-0.5">
                      <span className="text-sm text-[var(--fg-primary)]">
                        新记录默认填入创建日期
                      </span>
                      <button
                        type="button"
                        role="switch"
                        aria-checked={colEditDraft.defaultToCreateDate}
                        onClick={() =>
                          setColEditDraft((prev) =>
                            prev
                              ? { ...prev, defaultToCreateDate: !prev.defaultToCreateDate }
                              : prev
                          )
                        }
                        className={`relative inline-flex h-6 w-11 shrink-0 cursor-pointer items-center rounded-full transition-colors ${
                          colEditDraft.defaultToCreateDate
                            ? 'bg-[var(--accent)]'
                            : 'bg-[var(--border-default)]'
                        }`}
                      >
                        <span
                          className={`inline-block h-5 w-5 transform rounded-full bg-white shadow transition-transform ${
                            colEditDraft.defaultToCreateDate ? 'translate-x-5' : 'translate-x-0.5'
                          }`}
                        />
                      </button>
                    </div>
                  )}
                </>
              )}

              {colEditDraft.type === 'formula' && (
                <div className="space-y-2.5">
                  <div>
                    <label className="mb-1.5 block text-sm font-medium text-[var(--fg-primary)]">
                      公式表达式
                    </label>
                    <textarea
                      rows={3}
                      value={colEditDraft.formulaExpression}
                      onChange={(e) =>
                        setColEditDraft((prev) =>
                          prev ? { ...prev, formulaExpression: e.target.value } : prev
                        )
                      }
                      placeholder="例如：IF([金额] > 1000, [金额] * 0.9, [金额])"
                      className="selectable-text w-full resize-none rounded-xl border border-[var(--border-default)] bg-[var(--bg-surface)] px-3 py-2 font-mono text-xs text-[var(--fg-primary)] outline-none transition-shadow placeholder:text-[var(--fg-muted)] focus:border-[var(--border-strong)] focus:ring-2 focus:ring-[var(--fg-muted)]/20"
                    />
                  </div>
                  <div>
                    <div className="mb-1 text-xs text-[var(--fg-muted)]">点击插入引用字段</div>
                    <div className="flex flex-wrap gap-1">
                      {bundle.schema.columns
                        .filter((c) => c.id !== activeMenuColumn.id)
                        .map((c) => (
                          <button
                            key={c.id}
                            type="button"
                            onClick={() =>
                              setColEditDraft((prev) =>
                                prev
                                  ? {
                                      ...prev,
                                      formulaExpression: `${prev.formulaExpression}[${c.name}]`,
                                    }
                                  : prev
                              )
                            }
                            className="inline-flex items-center gap-1 rounded-md border border-[var(--border-default)] bg-[var(--bg-surface)] px-2 py-0.5 text-xs text-[var(--fg-secondary)] transition-colors hover:border-[var(--accent)] hover:text-[var(--accent)]"
                          >
                            <ColumnTypeIcon type={c.type} className="h-3 w-3" />
                            <span>{c.name}</span>
                          </button>
                        ))}
                    </div>
                  </div>
                  <div className="rounded-lg bg-[var(--bg-muted)]/50 px-2.5 py-1.5 text-[11px] leading-relaxed text-[var(--fg-muted)]">
                    支持 Excel 常用函数：IF、IFS、AND、OR、IFERROR、SUM、AVERAGE、MIN、MAX、ROUND、ABS、CONCAT、LEFT、RIGHT、MID、LEN、TODAY、DATEDIF 等
                  </div>
                </div>
              )}

              {colEditDraft.type === 'auto_number' && (
                <div className="space-y-2.5">
                  <label className="block text-sm font-medium text-[var(--fg-primary)]">
                    编号规则
                  </label>
                  <div className="rounded-xl bg-[color-mix(in_srgb,var(--bg-muted)_55%,var(--bg-surface))] p-2.5">
                    <div className="space-y-2">
                      {colEditDraft.autoNumberRules.map((rule) => (
                        <div
                          key={rule.id}
                          onPointerEnter={() => {
                            if (!draggingAutoRuleId || draggingAutoRuleId === rule.id) return;
                            setColEditDraft((prev) => {
                              if (!prev) return prev;
                              const fromIdx = prev.autoNumberRules.findIndex(
                                (r) => r.id === draggingAutoRuleId
                              );
                              const toIdx = prev.autoNumberRules.findIndex((r) => r.id === rule.id);
                              if (fromIdx === -1 || toIdx === -1 || fromIdx === toIdx) return prev;
                              const next = [...prev.autoNumberRules];
                              const [moved] = next.splice(fromIdx, 1);
                              next.splice(toIdx, 0, moved!);
                              return { ...prev, autoNumberRules: next };
                            });
                          }}
                          className={`flex items-center gap-2 ${
                            draggingAutoRuleId === rule.id ? 'opacity-60' : ''
                          }`}
                        >
                          <span
                            title="拖动排序"
                            onPointerDown={(e) => {
                              e.preventDefault();
                              setDraggingAutoRuleId(rule.id);
                            }}
                            className="flex h-5 w-4 shrink-0 cursor-grab items-center justify-center text-[var(--fg-muted)] hover:text-[var(--fg-primary)] active:cursor-grabbing"
                          >
                            <GripVertical className="h-3.5 w-3.5" />
                          </span>

                          {rule.type === 'auto_increment' && (
                            <>
                              <div className="flex w-[76px] shrink-0 items-center gap-1 text-sm text-[var(--fg-primary)]">
                                <span>自增数字</span>
                                <span className="group relative inline-flex items-center">
                                  <HelpCircle className="h-3.5 w-3.5 text-[var(--fg-muted)]" />
                                  <span className="pointer-events-none absolute bottom-full left-1/2 z-50 mb-1.5 hidden w-max max-w-[220px] -translate-x-1/2 rounded-lg bg-[#1F2329] px-2.5 py-1.5 text-xs text-white shadow-lg group-hover:block">
                                    超过当前位数最大值后，数字将自动递增
                                  </span>
                                </span>
                              </div>
                              <div className="flex h-8 flex-1 items-stretch overflow-hidden rounded-lg border border-[var(--border-default)] bg-[var(--bg-surface)]">
                                <input
                                  type="number"
                                  min={1}
                                  max={9}
                                  value={rule.digits ?? 3}
                                  onChange={(e) => {
                                    const n = Math.max(1, Math.min(9, Number(e.target.value) || 1));
                                    setColEditDraft((prev) =>
                                      prev
                                        ? {
                                            ...prev,
                                            autoNumberRules: prev.autoNumberRules.map((r) =>
                                              r.id === rule.id ? { ...r, digits: n } : r
                                            ),
                                          }
                                        : prev
                                    );
                                  }}
                                  className="selectable-text min-w-0 flex-1 bg-transparent px-2.5 text-sm tabular-nums text-[var(--fg-primary)] outline-none [appearance:textfield] [&::-webkit-inner-spin-button]:appearance-none [&::-webkit-outer-spin-button]:appearance-none"
                                />
                                <div className="flex w-6 shrink-0 flex-col border-l border-[var(--border-default)]">
                                  <button
                                    type="button"
                                    onClick={() =>
                                      setColEditDraft((prev) =>
                                        prev
                                          ? {
                                              ...prev,
                                              autoNumberRules: prev.autoNumberRules.map((r) =>
                                                r.id === rule.id
                                                  ? { ...r, digits: Math.min(9, (r.digits ?? 3) + 1) }
                                                  : r
                                              ),
                                            }
                                          : prev
                                      )
                                    }
                                    className="flex flex-1 items-center justify-center border-b border-[var(--border-default)] text-[var(--fg-muted)] hover:bg-[var(--bg-hover)] hover:text-[var(--fg-primary)]"
                                  >
                                    <ChevronUp className="h-2.5 w-2.5" />
                                  </button>
                                  <button
                                    type="button"
                                    onClick={() =>
                                      setColEditDraft((prev) =>
                                        prev
                                          ? {
                                              ...prev,
                                              autoNumberRules: prev.autoNumberRules.map((r) =>
                                                r.id === rule.id
                                                  ? { ...r, digits: Math.max(1, (r.digits ?? 3) - 1) }
                                                  : r
                                              ),
                                            }
                                          : prev
                                      )
                                    }
                                    className="flex flex-1 items-center justify-center text-[var(--fg-muted)] hover:bg-[var(--bg-hover)] hover:text-[var(--fg-primary)]"
                                  >
                                    <ChevronDown className="h-2.5 w-2.5" />
                                  </button>
                                </div>
                                <span className="flex items-center border-l border-[var(--border-default)] bg-[var(--bg-muted)]/60 px-2.5 text-xs text-[var(--fg-secondary)]">
                                  位
                                </span>
                              </div>
                              <span className="w-6 shrink-0" />
                            </>
                          )}

                          {rule.type === 'fixed_text' && (
                            <>
                              <span className="w-[76px] shrink-0 text-sm text-[var(--fg-primary)]">
                                固定字符
                              </span>
                              <input
                                type="text"
                                value={rule.text ?? ''}
                                onChange={(e) => {
                                  const nextText = e.target.value;
                                  setColEditDraft((prev) =>
                                    prev
                                      ? {
                                          ...prev,
                                          autoNumberRules: prev.autoNumberRules.map((r) =>
                                            r.id === rule.id ? { ...r, text: nextText } : r
                                          ),
                                        }
                                      : prev
                                  );
                                }}
                                placeholder="如 XX"
                                className="selectable-text h-8 min-w-0 flex-1 rounded-lg border border-[var(--border-default)] bg-[var(--bg-surface)] px-2.5 text-sm text-[var(--fg-primary)] outline-none placeholder:text-[var(--fg-muted)] focus:border-[var(--border-strong)]"
                              />
                              <button
                                type="button"
                                title="删除规则"
                                onClick={() =>
                                  setColEditDraft((prev) =>
                                    prev
                                      ? {
                                          ...prev,
                                          autoNumberRules: prev.autoNumberRules.filter(
                                            (r) => r.id !== rule.id
                                          ),
                                        }
                                      : prev
                                  )
                                }
                                className="flex h-6 w-6 shrink-0 items-center justify-center rounded-lg text-[var(--fg-muted)] hover:bg-[var(--bg-hover)] hover:text-[var(--fg-primary)]"
                              >
                                <X className="h-3.5 w-3.5" />
                              </button>
                            </>
                          )}

                          {rule.type === 'create_date' && (
                            <>
                              <span className="w-[76px] shrink-0 text-sm text-[var(--fg-primary)]">
                                创建日期
                              </span>
                              <DatabaseSelect
                                size="md"
                                value={rule.dateFormat ?? 'YYYYMMDD'}
                                onChange={(nextFmt) =>
                                  setColEditDraft((prev) =>
                                    prev
                                      ? {
                                          ...prev,
                                          autoNumberRules: prev.autoNumberRules.map((r) =>
                                            r.id === rule.id
                                              ? {
                                                  ...r,
                                                  dateFormat: nextFmt as AutoNumberDateFormat,
                                                }
                                              : r
                                          ),
                                        }
                                      : prev
                                  )
                                }
                                options={AUTO_NUMBER_DATE_FORMATS.map((f) => ({
                                  value: f.value,
                                  label: f.label,
                                }))}
                                className="min-w-0 flex-1 rounded-lg"
                              />
                              <button
                                type="button"
                                title="删除规则"
                                onClick={() =>
                                  setColEditDraft((prev) =>
                                    prev
                                      ? {
                                          ...prev,
                                          autoNumberRules: prev.autoNumberRules.filter(
                                            (r) => r.id !== rule.id
                                          ),
                                        }
                                      : prev
                                  )
                                }
                                className="flex h-6 w-6 shrink-0 items-center justify-center rounded-lg text-[var(--fg-muted)] hover:bg-[var(--bg-hover)] hover:text-[var(--fg-primary)]"
                              >
                                <X className="h-3.5 w-3.5" />
                              </button>
                            </>
                          )}
                        </div>
                      ))}
                    </div>
                    <div className="mt-2.5 flex items-center gap-2 border-t border-[var(--border-subtle)] pt-2">
                      <button
                        type="button"
                        onClick={() =>
                          setColEditDraft((prev) =>
                            prev
                              ? {
                                  ...prev,
                                  autoNumberRules: [
                                    ...prev.autoNumberRules,
                                    { id: createUlid('rule'), type: 'fixed_text', text: '' },
                                  ],
                                }
                              : prev
                          )
                        }
                        className="inline-flex items-center gap-1 rounded-lg px-2 py-1 text-xs font-medium text-[var(--accent)] hover:bg-[var(--bg-hover)]"
                      >
                        <Plus className="h-3.5 w-3.5" />
                        <span>固定字符</span>
                      </button>
                      <button
                        type="button"
                        onClick={() =>
                          setColEditDraft((prev) =>
                            prev
                              ? {
                                  ...prev,
                                  autoNumberRules: [
                                    ...prev.autoNumberRules,
                                    {
                                      id: createUlid('rule'),
                                      type: 'create_date',
                                      dateFormat: 'YYYYMMDD',
                                    },
                                  ],
                                }
                              : prev
                          )
                        }
                        className="inline-flex items-center gap-1 rounded-lg px-2 py-1 text-xs font-medium text-[var(--accent)] hover:bg-[var(--bg-hover)]"
                      >
                        <Plus className="h-3.5 w-3.5" />
                        <span>创建日期</span>
                      </button>
                    </div>
                  </div>
                  <div className="flex items-center justify-between rounded-lg bg-[var(--bg-muted)]/50 px-2.5 py-1.5 text-xs">
                    <span className="text-[var(--fg-muted)]">预览效果</span>
                    <span className="font-mono font-medium text-[var(--fg-primary)]">
                      {formatAutoNumber(colEditDraft.autoNumberRules, 1, Date.now())}
                    </span>
                  </div>
                </div>
              )}

              {colEditDraft.type === 'progress' && (
                <div className="space-y-3">
                  <div className="grid grid-cols-2 gap-2.5">
                    <div>
                      <label className="mb-1.5 block text-sm font-medium text-[var(--fg-primary)]">
                        起始值
                      </label>
                      <input
                        type="number"
                        value={colEditDraft.progressStart}
                        onChange={(e) =>
                          setColEditDraft((prev) =>
                            prev ? { ...prev, progressStart: e.target.value } : prev
                          )
                        }
                        className="selectable-text w-full rounded-xl border border-[var(--border-default)] bg-[var(--bg-surface)] px-3 py-2 text-sm tabular-nums text-[var(--fg-primary)] outline-none focus:border-[var(--border-strong)]"
                      />
                    </div>
                    <div>
                      <label className="mb-1.5 block text-sm font-medium text-[var(--fg-primary)]">
                        目标值
                      </label>
                      <input
                        type="number"
                        value={colEditDraft.progressTarget}
                        onChange={(e) =>
                          setColEditDraft((prev) =>
                            prev ? { ...prev, progressTarget: e.target.value } : prev
                          )
                        }
                        className="selectable-text w-full rounded-xl border border-[var(--border-default)] bg-[var(--bg-surface)] px-3 py-2 text-sm tabular-nums text-[var(--fg-primary)] outline-none focus:border-[var(--border-strong)]"
                      />
                    </div>
                  </div>
                  <div>
                    <label className="mb-1.5 block text-sm font-medium text-[var(--fg-primary)]">
                      小数点
                    </label>
                    <DatabaseSelect
                      size="md"
                      value={String(colEditDraft.decimalPlaces)}
                      onChange={(val) =>
                        setColEditDraft((prev) =>
                          prev ? { ...prev, decimalPlaces: Number(val) } : prev
                        )
                      }
                      options={[
                        { value: '0', label: '整数 (0%)' },
                        { value: '1', label: '1 位小数 (0.0%)' },
                        { value: '2', label: '2 位小数 (0.00%)' },
                      ]}
                      className="w-full rounded-xl"
                    />
                  </div>
                  <div>
                    <label className="mb-1.5 block text-sm font-medium text-[var(--fg-primary)]">
                      默认值
                    </label>
                    <input
                      type="number"
                      value={colEditDraft.defaultValue}
                      onChange={(e) =>
                        setColEditDraft((prev) =>
                          prev ? { ...prev, defaultValue: e.target.value } : prev
                        )
                      }
                      placeholder="请输入默认值"
                      className="selectable-text w-full rounded-xl border border-[var(--border-default)] bg-[var(--bg-surface)] px-3 py-2 text-sm tabular-nums text-[var(--fg-primary)] outline-none placeholder:text-[var(--fg-muted)] focus:border-[var(--border-strong)]"
                    />
                  </div>
                </div>
              )}

              {colEditDraft.type === 'currency' && (
                <div className="space-y-3">
                  <div>
                    <label className="mb-1.5 block text-sm font-medium text-[var(--fg-primary)]">
                      货币
                    </label>
                    <DatabaseSelect
                      size="md"
                      value={colEditDraft.currencyCode}
                      onChange={(val) =>
                        setColEditDraft((prev) =>
                          prev ? { ...prev, currencyCode: val as CurrencyCode } : prev
                        )
                      }
                      options={CURRENCY_OPTIONS.map((c) => ({
                        value: c.code,
                        label: c.label,
                      }))}
                      className="w-full rounded-xl"
                    />
                  </div>
                  <div>
                    <label className="mb-1.5 block text-sm font-medium text-[var(--fg-primary)]">
                      小数点
                    </label>
                    <DatabaseSelect
                      size="md"
                      value={String(colEditDraft.decimalPlaces)}
                      onChange={(val) =>
                        setColEditDraft((prev) =>
                          prev ? { ...prev, decimalPlaces: Number(val) } : prev
                        )
                      }
                      options={[
                        { value: '0', label: '整数 (0)' },
                        { value: '1', label: '1 位小数 (0.0)' },
                        { value: '2', label: '2 位小数 (0.00)' },
                        { value: '3', label: '3 位小数 (0.000)' },
                        { value: '4', label: '4 位小数 (0.0000)' },
                      ]}
                      className="w-full rounded-xl"
                    />
                  </div>
                  <div>
                    <label className="mb-1.5 block text-sm font-medium text-[var(--fg-primary)]">
                      默认值
                    </label>
                    <input
                      type="number"
                      value={colEditDraft.defaultValue}
                      onChange={(e) =>
                        setColEditDraft((prev) =>
                          prev ? { ...prev, defaultValue: e.target.value } : prev
                        )
                      }
                      placeholder="请输入默认值"
                      className="selectable-text w-full rounded-xl border border-[var(--border-default)] bg-[var(--bg-surface)] px-3 py-2 text-sm tabular-nums text-[var(--fg-primary)] outline-none placeholder:text-[var(--fg-muted)] focus:border-[var(--border-strong)]"
                    />
                  </div>
                </div>
              )}

              <div className="flex items-center justify-end gap-2 pt-1">
                <button
                  type="button"
                  onClick={closeEdit}
                  className="rounded-xl border border-[var(--border-default)] bg-[var(--bg-surface)] px-4 py-1.5 text-sm font-medium text-[var(--fg-primary)] transition-colors hover:bg-[var(--bg-hover)]"
                >
                  取消
                </button>
                <button
                  type="button"
                  onClick={commitEdit}
                  className="rounded-xl bg-[var(--fg-primary)] px-4 py-1.5 text-sm font-medium text-[var(--bg-surface)] transition-opacity hover:opacity-90"
                >
                  确定
                </button>
              </div>
            </div>
          );
        })()}
      </AnchoredPopover>

      {/* ———— 简化浮动搜索条（参考图样式，点击空白处不消失，点叉关闭） ———— */}
      {searchExpanded && activeView.type === 'table' && (
        <div className="relative z-30 h-0 w-full">
          <div className="absolute right-4 top-2 flex items-center gap-2 rounded-2xl border border-[var(--border-subtle)] bg-[var(--bg-surface)] px-3.5 py-2 shadow-[0_6px_24px_rgba(15,23,42,0.12)]">
            <Search className="h-4 w-4 shrink-0 text-[var(--fg-muted)]" />
            <input
              ref={searchInputRef}
              type="text"
              autoFocus
              value={quickSearch}
              onChange={(e) => setQuickSearch(e.target.value)}
              onKeyDown={(e) => {
                if (e.nativeEvent.isComposing || e.keyCode === 229) return;
                if (e.key === 'Enter') {
                  e.preventDefault();
                  if (e.shiftKey) {
                    handlePrevSearchMatch();
                  } else {
                    handleNextSearchMatch();
                  }
                } else if (e.key === 'Escape') {
                  e.preventDefault();
                  handleCloseSearch();
                }
              }}
              placeholder="搜索表格内容…"
              className="selectable-text w-44 min-w-0 bg-transparent text-sm text-[var(--fg-primary)] outline-none placeholder:text-[var(--fg-muted)]"
            />
            {normalizedQuickSearch && (
              <span className="shrink-0 px-1 text-xs tabular-nums text-[var(--fg-muted)]">
                {searchMatches.length > 0
                  ? `${safeActiveSearchMatchIdx + 1}/${searchMatches.length}`
                  : '0/0'}
              </span>
            )}
            <button
              type="button"
              title="上一个匹配项 (Shift+Enter)"
              disabled={searchMatches.length === 0}
              onClick={handlePrevSearchMatch}
              className="shrink-0 rounded-md p-1 text-[var(--fg-secondary)] transition-colors hover:bg-[var(--bg-hover)] hover:text-[var(--fg-primary)] disabled:opacity-35 disabled:hover:bg-transparent"
            >
              <ChevronLeft className="h-4 w-4" />
            </button>
            <button
              type="button"
              title="下一个匹配项 (Enter)"
              disabled={searchMatches.length === 0}
              onClick={handleNextSearchMatch}
              className="shrink-0 rounded-md p-1 text-[var(--fg-secondary)] transition-colors hover:bg-[var(--bg-hover)] hover:text-[var(--fg-primary)] disabled:opacity-35 disabled:hover:bg-transparent"
            >
              <ChevronRight className="h-4 w-4" />
            </button>
            <button
              type="button"
              title="关闭搜索 (Esc)"
              onClick={handleCloseSearch}
              className="shrink-0 rounded-md p-1 text-[var(--fg-secondary)] transition-colors hover:bg-[var(--bg-hover)] hover:text-[var(--fg-primary)]"
            >
              <X className="h-4 w-4" />
            </button>
          </div>
        </div>
      )}

      {/* ———— 主视图渲染区：Table / Kanban / Gallery ———— */}
      {activeView.type === 'table' && (
        <div
          ref={tableScrollRef}
          onKeyDown={(e) => {
            if (e.nativeEvent.isComposing || e.keyCode === 229) return;
            if (!activeCell || rows.length === 0 || visibleColumns.length === 0) return;
            const target = e.target as HTMLElement | null;
            const isTextInput =
              target instanceof HTMLInputElement &&
              (target.type === 'text' || target.type === 'url' || target.type === 'number');
            let nextRow = activeCell.rowIndex;
            let nextCol = activeCell.colIndex;
            if (e.key === 'Tab') {
              e.preventDefault();
              if (e.shiftKey) {
                nextCol -= 1;
                if (nextCol < 0) {
                  nextCol = visibleColumns.length - 1;
                  nextRow = Math.max(0, nextRow - 1);
                }
              } else {
                nextCol += 1;
                if (nextCol >= visibleColumns.length) {
                  nextCol = 0;
                  nextRow = Math.min(rows.length - 1, nextRow + 1);
                }
              }
            } else if (e.key === 'ArrowDown' || e.key === 'Enter') {
              if (e.key === 'Enter' && (target instanceof HTMLButtonElement || target instanceof HTMLTextAreaElement)) return;
              if (e.key === 'ArrowDown' && target instanceof HTMLTextAreaElement) return;
              e.preventDefault();
              nextRow = Math.min(rows.length - 1, nextRow + 1);
            } else if (e.key === 'ArrowUp') {
              if (target instanceof HTMLTextAreaElement) return;
              e.preventDefault();
              nextRow = Math.max(0, nextRow - 1);
            } else if (e.key === 'ArrowRight' && (!isTextInput || e.altKey)) {
              e.preventDefault();
              nextCol = Math.min(visibleColumns.length - 1, nextCol + 1);
            } else if (e.key === 'ArrowLeft' && (!isTextInput || e.altKey)) {
              e.preventDefault();
              nextCol = Math.max(0, nextCol - 1);
            } else {
              return;
            }
            if (nextRow === activeCell.rowIndex && nextCol === activeCell.colIndex) return;
            setActiveCell({ rowIndex: nextRow, colIndex: nextCol });
            rowVirtualizer.scrollToIndex(nextRow, { align: 'auto' });
            requestAnimationFrame(() => {
              const cellEl = tableScrollRef.current?.querySelector(
                `[data-row-index="${nextRow}"][data-col-index="${nextCol}"]`
              );
              const focusable = cellEl?.querySelector<HTMLElement>(
                'input, textarea, select, button'
              );
              focusable?.focus();
            });
          }}
          onPaste={(e) => {
            if (readOnlyReason || !activeCell) return;
            const text = e.clipboardData?.getData('text/plain') ?? '';
            if (!text.includes('\t') && !/\r?\n/.test(text.trimEnd())) return;
            e.preventDefault();
            const parsedRows = text
              .replace(/\r?\n$/, '')
              .split(/\r?\n/)
              .map((line) => line.split('\t'));
            if (parsedRows.length === 0) return;

            const startRow = activeCell.rowIndex;
            const startCol = activeCell.colIndex;
            const rowIds = rows.map((r) => r.original.id);

            mutateBundle((repoInst) => {
              let working = repoInst;
              const coerceValue = (col: DatabaseColumn, raw: string): CellValue => {
                if (col.type === 'number') {
                  const trimmed = raw.trim();
                  if (!trimmed) return null;
                  const num = Number(trimmed);
                  return Number.isFinite(num) ? num : null;
                }
                if (col.type === 'checkbox') {
                  const low = raw.trim().toLowerCase();
                  return low === 'true' || low === '1' || low === 'yes' || low === '是' || low === '✓';
                }
                if (col.type === 'select' || col.type === 'status') {
                  const found = col.options?.find((o) => o.label === raw.trim() || o.id === raw.trim());
                  return found ? found.id : raw.trim();
                }
                return raw;
              };

              for (let rIdx = 0; rIdx < parsedRows.length; rIdx += 1) {
                const cells = parsedRows[rIdx]!;
                const targetRowPos = startRow + rIdx;
                const patch: Record<string, CellValue> = {};
                for (let cIdx = 0; cIdx < cells.length; cIdx += 1) {
                  const col = visibleColumns[startCol + cIdx];
                  if (!col) break;
                  patch[col.id] = coerceValue(col, cells[cIdx]!);
                }
                if (Object.keys(patch).length === 0) continue;

                const existingId = rowIds[targetRowPos];
                if (existingId) {
                  let nextBundle = working.getBundle();
                  for (const [colId, val] of Object.entries(patch)) {
                    nextBundle = new JsonlDatabaseRepository(nextBundle).mutateCell(
                      existingId,
                      colId,
                      val
                    );
                  }
                  working = new JsonlDatabaseRepository(nextBundle);
                } else {
                  const inserted = working.insertRecord(patch);
                  working = new JsonlDatabaseRepository(inserted.bundle);
                }
              }
              return working.getBundle();
            });
          }}
          className="sedge-scroll relative min-h-0 flex-1 overflow-auto"
        >
          <div style={{ minWidth: `${totalTableWidth}px` }}>
            {/* 固定表头（更淡的不透明浅灰背景） */}
            <div className="sticky top-0 z-10 flex border-b border-[var(--border-subtle)] bg-[color-mix(in_srgb,var(--bg-app)_45%,var(--bg-surface))] text-sm">
              {/* 左侧拖拽/全选/行号表头 */}
              <div className="sticky left-0 z-20 flex w-14 shrink-0 items-center justify-end border-r border-[var(--border-subtle)] bg-[color-mix(in_srgb,var(--bg-app)_45%,var(--bg-surface))] pr-2.5">
                {!readOnlyReason ? (
                  <button
                    type="button"
                    aria-label="全选"
                    onClick={toggleSelectAll}
                    className={`flex h-3.5 w-3.5 items-center justify-center rounded border transition-colors ${
                      allVisibleSelected
                        ? 'border-[var(--accent)] bg-[var(--accent)] text-[var(--accent-fg)]'
                        : 'border-[var(--border-default)] bg-[var(--bg-surface)] hover:border-[var(--accent)]'
                    }`}
                  >
                    {allVisibleSelected && <Check className="h-2.5 w-2.5 stroke-[3]" />}
                  </button>
                ) : (
                  <span className="select-none text-[0.8125em] text-[var(--fg-muted)]/60">#</span>
                )}
              </div>

              {table.getHeaderGroups()[0]?.headers.map((header, idx) => {
                const isColDragging = draggingColId === header.column.id;
                const isColSelected = selectedColumnId === header.column.id;
                const isFrozen = idx < frozenColumnCount;
                const stickyLeft = isFrozen ? frozenLeftOffsets[idx] : undefined;
                const isLastFrozen = isFrozen && idx === frozenColumnCount - 1;

                let colShiftX = 0;
                if (dragColShiftInfo && !isColDragging) {
                  const { fromIdx, toIdx, width: dragW } = dragColShiftInfo;
                  if (toIdx > fromIdx && idx > fromIdx && idx <= toIdx) {
                    colShiftX = -dragW;
                  } else if (toIdx < fromIdx && idx >= toIdx && idx < fromIdx) {
                    colShiftX = dragW;
                  }
                }

                return (
                  <div
                    key={header.id}
                    data-db-col-id={header.column.id}
                    onContextMenu={(e) => {
                      if (readOnlyReason) return;
                      e.preventDefault();
                      e.stopPropagation();
                      const col = bundleRef.current.schema.columns.find(
                        (c) => c.id === header.column.id
                      );
                      if (!col) return;
                      setSelectedColumnId(col.id);
                      setActiveCell(null);
                      setSelectedRowIds((prev) => (prev.size > 0 ? new Set() : prev));
                      setColumnMenuAnchorRect({
                        top: e.clientY,
                        left: e.clientX,
                        bottom: e.clientY,
                        right: e.clientX,
                        width: 1,
                        height: 1,
                      });
                      setColumnMenuMode('menu');
                      setColumnMenuId(col.id);
                      setColRenameDraft(col.name);
                      setColNewOptionLabel('');
                    }}
                    style={{
                      width: `${header.getSize()}px`,
                      left: stickyLeft !== undefined ? `${stickyLeft}px` : undefined,
                      transform: isColDragging
                        ? `translateX(${dragColOffsetX}px)`
                        : colShiftX !== 0
                          ? `translateX(${colShiftX}px)`
                          : undefined,
                      transition:
                        draggingColId && !isColDragging
                          ? 'transform 150ms cubic-bezier(0.2, 0, 0, 1)'
                          : undefined,
                      position: isColDragging && !isFrozen ? 'relative' : undefined,
                      zIndex: isColDragging ? 35 : undefined,
                    }}
                    className={`shrink-0 border-r border-[var(--border-subtle)] px-2 py-1.5 ${
                      isColDragging
                        ? 'pointer-events-none border-l border-[var(--border-subtle)] bg-[color-mix(in_srgb,var(--bg-app)_88%,var(--bg-surface))]'
                        : isFrozen
                          ? `sticky z-20 ${
                              isColSelected
                                ? 'bg-[color-mix(in_srgb,var(--bg-app)_88%,var(--bg-surface))]'
                                : 'bg-[color-mix(in_srgb,var(--bg-app)_45%,var(--bg-surface))]'
                            } ${isLastFrozen ? 'shadow-[2px_0_6px_-2px_rgba(0,0,0,0.06)]' : ''}`
                          : isColSelected
                            ? 'bg-[color-mix(in_srgb,var(--bg-app)_88%,var(--bg-surface))]'
                            : ''
                    }`}
                  >
                    {flexRender(header.column.columnDef.header, header.getContext())}
                  </div>
                );
              })}

              {!readOnlyReason && (
                <button
                  ref={addColAnchorRef}
                  type="button"
                  title="新增字段列"
                  onClick={() =>
                    setOpenToolbarPanel((p) => (p === 'add-column' ? null : 'add-column'))
                  }
                  className="group/addcol flex w-9 shrink-0 items-center justify-center transition-colors hover:bg-[var(--bg-hover)] cursor-pointer"
                >
                  <Plus className="h-3.5 w-3.5 text-[var(--fg-muted)]/75 transition-colors group-hover/addcol:text-[var(--fg-primary)]" />
                </button>
              )}
            </div>

            {/* 数据行（有分组时渲染多级可折叠分组，无分组时保持虚拟化滚动） */}
            {activeGroups.length > 0 ? (
              <div>
                {(() => {
                  let displayRowNum = 0;
                  return groupedDisplayData.items.map((item) => {
                  if (item.kind === 'group') {
                    return (
                      <div
                        key={item.key}
                        onClick={() => {
                          setCollapsedGroupKeys((prev) => {
                            const next = new Set(prev);
                            if (next.has(item.key)) next.delete(item.key);
                            else next.add(item.key);
                            return next;
                          });
                        }}
                        className="flex h-9 w-full cursor-pointer items-center border-b border-[var(--border-subtle)] bg-[color-mix(in_srgb,var(--bg-app)_45%,var(--bg-surface))] transition-colors hover:bg-[color-mix(in_srgb,var(--bg-app)_75%,var(--bg-surface))]"
                      >
                        <div
                          className="sticky left-0 z-[6] flex items-center gap-1.5 px-3"
                          style={{ paddingLeft: `${12 + item.depth * 20}px` }}
                        >
                          {item.isCollapsed ? (
                            <ChevronRight className="h-3.5 w-3.5 shrink-0 text-[var(--fg-muted)]" />
                          ) : (
                            <ChevronDown className="h-3.5 w-3.5 shrink-0 text-[var(--fg-muted)]" />
                          )}
                          <ColumnTypeIcon type={item.col.type} />
                          <span className="text-xs text-[var(--fg-muted)]">{item.col.name}:</span>
                          <span className="max-w-[320px] truncate text-sm font-medium text-[var(--fg-primary)]">
                            {item.label}
                          </span>
                          <span className="ml-1 rounded-full bg-[var(--bg-muted)] px-1.5 py-0.5 text-[11px] tabular-nums text-[var(--fg-muted)]">
                            {item.count}
                          </span>
                        </div>
                      </div>
                    );
                  }
                  const { row, index: rowIdx } = item;
                  displayRowNum += 1;
                  const currentDisplayNum = displayRowNum;
                  const isSelected = selectedRowIds.has(row.original.id);
                  const rowFillColor = getRowFillColor(row.original);
                  return (
                    <div
                      key={row.id}
                      data-db-row-id={row.original.id}
                      onContextMenu={(e) => {
                        if (readOnlyReason) return;
                        e.preventDefault();
                        setRowContextMenu({
                          recordId: row.original.id,
                          rowIndex: rowIdx,
                          x: e.clientX,
                          y: e.clientY,
                        });
                      }}
                      style={{
                        minHeight: `${rowHeightPx}px`,
                        backgroundColor: !isSelected && rowFillColor ? rowFillColor : undefined,
                      }}
                      className={`group/row flex items-stretch border-b border-[var(--border-subtle)] transition-colors ${
                        isSelected
                          ? 'bg-[color-mix(in_srgb,var(--bg-muted)_78%,var(--bg-surface))]'
                          : rowFillColor
                            ? 'hover:brightness-[0.98]'
                            : 'hover:bg-[var(--bg-muted)]/35'
                      }`}
                    >
                      <div
                        style={{
                          backgroundColor: !isSelected && rowFillColor ? rowFillColor : undefined,
                        }}
                        className={`sticky left-0 z-[6] flex w-14 shrink-0 items-center justify-end gap-1 border-r border-[var(--border-subtle)] pr-2 ${
                          isSelected
                            ? 'bg-[color-mix(in_srgb,var(--bg-muted)_78%,var(--bg-surface))]'
                            : rowFillColor
                              ? ''
                              : 'bg-[var(--bg-surface)] group-hover/row:bg-[var(--bg-muted)]/35'
                        }`}
                      >
                        <div className="relative flex h-5 w-5 shrink-0 items-center justify-center">
                          {!readOnlyReason && (
                            <button
                              type="button"
                              aria-label={`选择第 ${currentDisplayNum} 行`}
                              onClick={(e) => toggleRowSelection(row.original.id, rowIdx, e.shiftKey)}
                              className={`peer relative z-[1] flex h-3.5 w-3.5 items-center justify-center rounded border transition-opacity ${
                                isSelected
                                  ? 'border-[var(--accent)] bg-[var(--accent)] text-[var(--accent-fg)] opacity-100'
                                  : 'border-[var(--border-default)] bg-[var(--bg-surface)] opacity-0 group-hover/row:opacity-100 focus-visible:opacity-100 hover:border-[var(--accent)]'
                              }`}
                            >
                              {isSelected && <Check className="h-2.5 w-2.5 stroke-[3]" />}
                            </button>
                          )}
                          <span
                            aria-hidden={!readOnlyReason}
                            className={`pointer-events-none absolute inset-0 flex select-none items-center justify-center text-[0.8125em] tabular-nums text-[var(--fg-muted)]/60 transition-opacity ${
                              !readOnlyReason
                                ? isSelected
                                  ? 'opacity-0'
                                  : 'opacity-100 group-hover/row:opacity-0 peer-focus-visible:opacity-0'
                                : 'opacity-100'
                            }`}
                          >
                            {currentDisplayNum}
                          </span>
                        </div>
                      </div>
                      {row.getVisibleCells().map((cell, idx) => {
                        const isActive =
                          activeCell?.rowIndex === rowIdx && activeCell?.colIndex === idx;
                        const isInRange =
                          Boolean(normalizedCellRange) &&
                          isMultiCellRange &&
                          rowIdx >= normalizedCellRange!.minRow &&
                          rowIdx <= normalizedCellRange!.maxRow &&
                          idx >= normalizedCellRange!.minCol &&
                          idx <= normalizedCellRange!.maxCol;
                        const isCellColSelected = selectedColumnId === cell.column.id;
                        const isFrozen = idx < frozenColumnCount;
                        const stickyLeft = isFrozen ? frozenLeftOffsets[idx] : undefined;
                        const isLastFrozen = isFrozen && idx === frozenColumnCount - 1;
                        const searchCellKey = `${row.original.id}::${cell.column.id}`;
                        const isActiveSearchMatch =
                          activeSearchMatchKey === searchCellKey;
                        const isSearchMatch =
                          isActiveSearchMatch || searchMatchSet.has(searchCellKey);
                        const cellBg = isActiveSearchMatch
                          ? 'rgba(245, 208, 97, 0.72)'
                          : isSearchMatch
                            ? 'rgba(254, 240, 138, 0.5)'
                            : row.original.cellColors?.[cell.column.id] ||
                              (!isSelected && isFrozen ? rowFillColor : undefined);
                        return (
                          <div
                            key={cell.id}
                            data-row-index={rowIdx}
                            data-col-index={idx}
                            onMouseDown={(e) => {
                              if (e.button !== 0) return;
                              if (e.shiftKey && activeCell) {
                                e.preventDefault();
                                setCellRange({
                                  startRow: activeCell.rowIndex,
                                  startCol: activeCell.colIndex,
                                  endRow: rowIdx,
                                  endCol: idx,
                                });
                              } else {
                                setActiveCell({ rowIndex: rowIdx, colIndex: idx });
                                setCellRange({
                                  startRow: rowIdx,
                                  startCol: idx,
                                  endRow: rowIdx,
                                  endCol: idx,
                                });
                                isSelectingRangeRef.current = true;
                              }
                              if (selectedColumnId) setSelectedColumnId(null);
                            }}
                            style={{
                              width: `${cell.column.getSize()}px`,
                              left: stickyLeft !== undefined ? `${stickyLeft}px` : undefined,
                              minHeight: `${rowHeightPx}px`,
                              backgroundColor: cellBg || undefined,
                            }}
                            className={`flex shrink-0 items-center border-r border-[var(--border-subtle)] px-1.5 ${
                              isFrozen
                                ? `sticky z-[5] ${
                                    isLastFrozen ? 'shadow-[2px_0_6px_-2px_rgba(0,0,0,0.06)]' : ''
                                  } ${
                                    isSelected
                                      ? 'bg-[color-mix(in_srgb,var(--bg-muted)_78%,var(--bg-surface))]'
                                      : isCellColSelected
                                        ? 'bg-[color-mix(in_srgb,var(--bg-app)_45%,var(--bg-surface))]'
                                        : cellBg
                                          ? ''
                                          : 'bg-[var(--bg-surface)] group-hover/row:bg-[var(--bg-muted)]/35'
                                  }`
                                : isCellColSelected
                                  ? 'bg-[color-mix(in_srgb,var(--bg-app)_45%,var(--bg-surface))]'
                                  : ''
                            } ${isInRange ? 'bg-[var(--accent)]/[0.08]' : ''} ${
                              isActive
                                ? 'bg-[var(--accent)]/[0.04] ring-1 ring-inset ring-[var(--accent)]/50'
                                : ''
                            }`}
                          >
                            <div className="sedge-db-cell-content flex h-full w-full items-center overflow-hidden">
                              {flexRender(cell.column.columnDef.cell, cell.getContext())}
                            </div>
                          </div>
                        );
                      })}
                    </div>
                  );
                  });
                })()}
              </div>
            ) : (
            <div style={{ height: `${rowVirtualizer.getTotalSize()}px`, position: 'relative' }}>
              {rowVirtualizer.getVirtualItems().map((vRow) => {
                const row = rows[vRow.index]!;
                const isSelected = selectedRowIds.has(row.original.id);
                const isDragging = draggingRowId === row.original.id;
                const isDragOver = dragOverRowState?.id === row.original.id;
                const dropBefore = isDragOver && dragOverRowState?.position === 'before';
                const dropAfter = isDragOver && dragOverRowState?.position === 'after';
                const rowFillColor = getRowFillColor(row.original);
                return (
                  <div
                    key={row.id}
                    ref={isAutoRowHeight ? rowVirtualizer.measureElement : undefined}
                    data-index={vRow.index}
                    data-db-row-id={row.original.id}
                    onContextMenu={(e) => {
                      if (readOnlyReason) return;
                      e.preventDefault();
                      setRowContextMenu({
                        recordId: row.original.id,
                        rowIndex: vRow.index,
                        x: e.clientX,
                        y: e.clientY,
                      });
                    }}
                    style={{
                      position: 'absolute',
                      top: 0,
                      left: 0,
                      width: '100%',
                      height: isAutoRowHeight ? undefined : `${vRow.size}px`,
                      minHeight: isAutoRowHeight ? `${rowHeightPx}px` : undefined,
                      transform: `translateY(${vRow.start + (isDragging ? dragRowOffsetY : 0)}px)`,
                      zIndex: isDragging ? 30 : undefined,
                      backgroundColor:
                        !isDragging && !isSelected && rowFillColor ? rowFillColor : undefined,
                    }}
                    className={`group/row flex items-stretch border-b border-[var(--border-subtle)] ${
                      isDragging
                        ? 'pointer-events-none bg-[color-mix(in_srgb,var(--bg-muted)_78%,var(--bg-surface))] shadow-[inset_0_1px_0_var(--border-default),inset_0_-1px_0_var(--border-default)]'
                        : 'transition-colors'
                    } ${
                      !isDragging && isSelected
                        ? 'bg-[color-mix(in_srgb,var(--bg-muted)_78%,var(--bg-surface))]'
                        : !isDragging
                          ? rowFillColor
                            ? 'hover:brightness-[0.98]'
                            : 'hover:bg-[var(--bg-muted)]/35'
                          : ''
                    } ${dropBefore ? 'border-t-2 border-t-[var(--accent)]' : ''} ${
                      dropAfter ? 'border-b-2 border-b-[var(--accent)]' : ''
                    }`}
                  >
                    {/* 左侧拖动排序手柄 + 行号/行选择 */}
                    <div
                      style={{
                        backgroundColor:
                          !isDragging && !isSelected && rowFillColor ? rowFillColor : undefined,
                      }}
                      className={`sticky left-0 z-[6] flex w-14 shrink-0 items-center justify-end gap-1 border-r border-[var(--border-subtle)] pr-2 ${
                        isDragging || isSelected
                          ? 'bg-[color-mix(in_srgb,var(--bg-muted)_78%,var(--bg-surface))]'
                          : rowFillColor
                            ? ''
                            : 'bg-[var(--bg-surface)] group-hover/row:bg-[var(--bg-muted)]/35'
                      }`}
                    >
                      {!readOnlyReason && (
                        <button
                          type="button"
                          aria-label={`拖动移动第 ${vRow.index + 1} 行`}
                          title="拖动调整行位置"
                          onPointerDown={(e) => startRowDrag(row.original.id, e)}
                          className={`flex h-5 w-4 shrink-0 cursor-grab touch-none items-center justify-center rounded text-[var(--fg-muted)] transition-opacity hover:bg-[var(--bg-hover)] hover:text-[var(--fg-primary)] active:cursor-grabbing ${
                            isDragging
                              ? 'opacity-100'
                              : 'opacity-0 group-hover/row:opacity-100'
                          }`}
                        >
                          <GripVertical className="h-3.5 w-3.5" />
                        </button>
                      )}
                      <div className="relative flex h-5 w-5 shrink-0 items-center justify-center">
                        {!readOnlyReason && (
                          <button
                            type="button"
                            aria-label={`选择第 ${vRow.index + 1} 行`}
                            onClick={(e) => toggleRowSelection(row.original.id, vRow.index, e.shiftKey)}
                            className={`peer relative z-[1] flex h-3.5 w-3.5 items-center justify-center rounded border transition-opacity ${
                              isSelected
                                ? 'border-[var(--accent)] bg-[var(--accent)] text-[var(--accent-fg)] opacity-100'
                                : 'border-[var(--border-default)] bg-[var(--bg-surface)] opacity-0 group-hover/row:opacity-100 focus-visible:opacity-100 hover:border-[var(--accent)]'
                            }`}
                          >
                            {isSelected && <Check className="h-2.5 w-2.5 stroke-[3]" />}
                          </button>
                        )}
                        <span
                          aria-hidden={!readOnlyReason}
                          className={`pointer-events-none absolute inset-0 flex select-none items-center justify-center text-[0.8125em] tabular-nums text-[var(--fg-muted)]/60 transition-opacity ${
                            !readOnlyReason
                              ? isSelected
                                ? 'opacity-0'
                                : 'opacity-100 group-hover/row:opacity-0 peer-focus-visible:opacity-0'
                              : 'opacity-100'
                          }`}
                        >
                          {vRow.index + 1}
                        </span>
                      </div>
                    </div>

                    {row.getVisibleCells().map((cell, idx) => {
                      const isActive =
                        !draggingColId &&
                        !draggingRowId &&
                        activeCell?.rowIndex === vRow.index &&
                        activeCell?.colIndex === idx;
                      const isCellColDragging = draggingColId === cell.column.id;
                      const isCellColSelected = selectedColumnId === cell.column.id;
                      const isFrozen = idx < frozenColumnCount;
                      const stickyLeft = isFrozen ? frozenLeftOffsets[idx] : undefined;
                      const isLastFrozen = isFrozen && idx === frozenColumnCount - 1;
                      const searchCellKey = `${row.original.id}::${cell.column.id}`;
                      const isActiveSearchMatch =
                        activeSearchMatchKey === searchCellKey;
                      const isSearchMatch =
                        isActiveSearchMatch || searchMatchSet.has(searchCellKey);
                      const cellBg = isActiveSearchMatch
                        ? 'rgba(245, 208, 97, 0.72)'
                        : isSearchMatch
                          ? 'rgba(254, 240, 138, 0.5)'
                          : row.original.cellColors?.[cell.column.id] ||
                            (!isDragging && !isSelected && isFrozen ? rowFillColor : undefined);

                      let cellColShiftX = 0;
                      if (dragColShiftInfo && !isCellColDragging) {
                        const { fromIdx, toIdx, width: dragW } = dragColShiftInfo;
                        if (toIdx > fromIdx && idx > fromIdx && idx <= toIdx) {
                          cellColShiftX = -dragW;
                        } else if (toIdx < fromIdx && idx >= toIdx && idx < fromIdx) {
                          cellColShiftX = dragW;
                        }
                      }

                      const isInRange =
                        !draggingColId &&
                        !draggingRowId &&
                        Boolean(normalizedCellRange) &&
                        isMultiCellRange &&
                        vRow.index >= normalizedCellRange!.minRow &&
                        vRow.index <= normalizedCellRange!.maxRow &&
                        idx >= normalizedCellRange!.minCol &&
                        idx <= normalizedCellRange!.maxCol;

                      return (
                        <div
                          key={cell.id}
                          data-row-index={vRow.index}
                          data-col-index={idx}
                          onMouseDown={(e) => {
                            if (e.button !== 0) return;
                            if (draggingColIdRef.current || draggingRowIdRef.current) return;
                            if (e.shiftKey && activeCell) {
                              e.preventDefault();
                              setCellRange({
                                startRow: activeCell.rowIndex,
                                startCol: activeCell.colIndex,
                                endRow: vRow.index,
                                endCol: idx,
                              });
                            } else {
                              setActiveCell({ rowIndex: vRow.index, colIndex: idx });
                              setCellRange({
                                startRow: vRow.index,
                                startCol: idx,
                                endRow: vRow.index,
                                endCol: idx,
                              });
                              isSelectingRangeRef.current = true;
                            }
                            if (selectedColumnId) setSelectedColumnId(null);
                          }}
                          style={{
                            width: `${cell.column.getSize()}px`,
                            left: stickyLeft !== undefined ? `${stickyLeft}px` : undefined,
                            backgroundColor: cellBg || undefined,
                            transform: isCellColDragging
                              ? `translateX(${dragColOffsetX}px)`
                              : cellColShiftX !== 0
                                ? `translateX(${cellColShiftX}px)`
                                : undefined,
                            transition:
                              draggingColId && !isCellColDragging
                                ? 'transform 150ms cubic-bezier(0.2, 0, 0, 1)'
                                : undefined,
                            position: isCellColDragging && !isFrozen ? 'relative' : undefined,
                            zIndex: isCellColDragging ? 15 : undefined,
                          }}
                          className={`flex shrink-0 items-center border-r border-[var(--border-subtle)] px-1.5 ${
                            isCellColDragging
                              ? 'pointer-events-none border-l border-[var(--border-subtle)] bg-[color-mix(in_srgb,var(--bg-muted)_78%,var(--bg-surface))]'
                              : isFrozen
                                ? `sticky z-[5] ${
                                    isLastFrozen
                                      ? 'shadow-[2px_0_6px_-2px_rgba(0,0,0,0.06)]'
                                      : ''
                                  } ${
                                    isDragging || isSelected
                                      ? 'bg-[color-mix(in_srgb,var(--bg-muted)_78%,var(--bg-surface))]'
                                      : isCellColSelected
                                        ? 'bg-[color-mix(in_srgb,var(--bg-app)_45%,var(--bg-surface))]'
                                        : cellBg
                                          ? ''
                                          : 'bg-[var(--bg-surface)] group-hover/row:bg-[var(--bg-muted)]/35'
                                  }`
                                : isCellColSelected
                                  ? 'bg-[color-mix(in_srgb,var(--bg-app)_45%,var(--bg-surface))]'
                                  : ''
                          } ${isInRange ? 'bg-[var(--accent)]/[0.08]' : ''} ${
                            isActive
                              ? 'bg-[var(--accent)]/[0.04] ring-1 ring-inset ring-[var(--accent)]/50'
                              : ''
                          }`}
                        >
                          <div className="sedge-db-cell-content flex h-full w-full items-center overflow-hidden">
                            {flexRender(cell.column.columnDef.cell, cell.getContext())}
                          </div>
                        </div>
                      );
                    })}
                  </div>
                );
              })}
            </div>
            )}

            {/* 仅在搜索/筛选无结果时展示提示，普通无记录直接依赖左下角「新建」 */}
            {rows.length === 0 && (quickSearch || filterCount > 0) && (
              <div className="flex flex-col items-center justify-center gap-2 border-b border-[var(--border-subtle)] py-10 text-sm text-[var(--fg-muted)]">
                <span>没有找到符合条件的记录</span>
                <button
                  type="button"
                  onClick={() => {
                    setQuickSearch('');
                    setSearchExpanded(false);
                    if (filterCount > 0) updateActiveView({ filters: [] });
                  }}
                  className="rounded-md border border-[var(--border-subtle)] px-2.5 py-1 text-[0.875em] text-[var(--fg-primary)] hover:bg-[var(--bg-hover)]"
                >
                  清空筛选与搜索
                </button>
              </div>
            )}

            {/* 行尾快捷新建行 */}
            {!readOnlyReason && (
              <button
                type="button"
                onClick={() => handleAddRecord(undefined, true)}
                title="添加记录"
                aria-label="添加记录"
                className="group/add flex h-10 w-full items-center border-b border-[var(--border-subtle)] text-sm text-[var(--fg-muted)] transition-colors hover:bg-[var(--bg-hover)]"
              >
                <span className="sticky left-0 flex h-full w-14 shrink-0 items-center justify-end pr-2">
                  <span className="flex h-5 w-5 shrink-0 items-center justify-center">
                    <Plus className="h-3.5 w-3.5 text-[var(--fg-muted)]/75 transition-colors group-hover/add:text-[var(--fg-primary)]" />
                  </span>
                </span>
              </button>
            )}

            {/* 底部统计与全列聚合行（无底色，保持与表体一致） */}
            <div className="sticky bottom-0 z-10 flex border-t border-[var(--border-subtle)] bg-[var(--bg-surface)] text-xs text-[var(--fg-muted)]">
              <div className="w-14 shrink-0 border-r border-[var(--border-subtle)]" />
              {visibleColumns.map((col, idx) => {
                const aggText =
                  idx === 0 && (!col.aggregation || col.aggregation === 'none')
                    ? `共 ${queryResult.totalCount} 条`
                    : columnAggregations.get(col.id) ?? null;
                const aggOptions = getAggregationOptions(col.type);
                return (
                  <div
                    key={col.id}
                    style={{ width: `${col.width ?? 160}px` }}
                    className="group/agg flex shrink-0 items-center justify-between gap-1 border-r border-[var(--border-subtle)] px-2.5 py-1.5"
                  >
                    <span className="truncate tabular-nums">{aggText ?? ''}</span>
                    {!readOnlyReason && (
                      <DatabaseSelect
                        size="sm"
                        variant="ghost"
                        align="right"
                        value={col.aggregation ?? (col.type === 'number' ? 'sum' : 'none')}
                        onChange={(nextAgg) =>
                          mutateBundle((r) =>
                            r.updateSchema((s) => ({
                              ...s,
                              columns: s.columns.map((c) =>
                                c.id === col.id
                                  ? { ...c, aggregation: nextAgg as AggregationType }
                                  : c
                              ),
                            }))
                          )
                        }
                        options={aggOptions}
                        className={`shrink-0 ${
                          col.aggregation && col.aggregation !== 'none'
                            ? 'opacity-70 hover:opacity-100'
                            : 'opacity-0 group-hover/agg:opacity-70 hover:opacity-100'
                        }`}
                      />
                    )}
                  </div>
                );
              })}
            </div>
          </div>
        </div>
      )}

      {/* 批量操作浮条 */}
      {activeView.type === 'table' && selectedRowIds.size > 0 && !readOnlyReason && (
        <div className="absolute bottom-11 left-1/2 z-30 flex -translate-x-1/2 items-center gap-2 rounded-xl border border-[var(--border-default)] bg-[var(--bg-elevated)] px-3 py-1.5 text-sm shadow-xl">
          <span className="font-medium tabular-nums text-[var(--fg-primary)]">
            已选 {selectedRowIds.size} 项
          </span>
          <div className="h-3.5 w-px bg-[var(--border-subtle)]" />
          {primaryStatusCol && (primaryStatusCol.options?.length ?? 0) > 0 && (
            <>
              <button
                ref={bulkStatusAnchorRef}
                type="button"
                onClick={() => setOpenToolbarPanel((p) => (p === 'bulk-status' ? null : 'bulk-status'))}
                className="rounded-md px-2 py-1 text-[var(--fg-primary)] hover:bg-[var(--bg-hover)]"
              >
                设为{primaryStatusCol.name}…
              </button>
              <AnchoredPopover
                open={openToolbarPanel === 'bulk-status'}
                anchorEl={bulkStatusAnchorRef.current}
                onClose={() => setOpenToolbarPanel(null)}
                minWidth={160}
                className="w-44 p-1.5 text-sm"
              >
                {(primaryStatusCol.options ?? []).map((opt) => (
                  <button
                    key={opt.id}
                    type="button"
                    onClick={() => {
                      mutateBundle((r) => {
                        let next = r.getBundle();
                        for (const id of selectedRowIds) {
                          next = new JsonlDatabaseRepository(next).mutateCell(
                            id,
                            primaryStatusCol.id,
                            opt.id
                          );
                        }
                        return next;
                      });
                      setOpenToolbarPanel(null);
                    }}
                    className="flex w-full items-center gap-2 rounded-md px-2 py-1 text-left hover:bg-[var(--bg-hover)]"
                  >
                    <span className={`inline-flex rounded border px-1.5 py-0.5 text-[0.875em] ${PILL_COLOR_CLASSES[opt.color]}`}>
                      {opt.label}
                    </span>
                  </button>
                ))}
              </AnchoredPopover>
            </>
          )}
          <button
            type="button"
            onClick={() => {
              const targetRecords = bundle.records.filter((r) => selectedRowIds.has(r.id));
              const csvText = serializeCsv(visibleColumns, targetRecords);
              void navigator.clipboard?.writeText(csvText);
            }}
            className="inline-flex items-center gap-1 rounded-md px-2 py-1 text-[var(--fg-primary)] hover:bg-[var(--bg-hover)]"
          >
            <Copy className="h-3.5 w-3.5 text-[var(--sidebar-icon)]" /> 复制 CSV
          </button>
          <button
            type="button"
            onClick={() => {
              mutateBundle((r) => r.deleteRecords(selectedRowIds));
              setSelectedRowIds(new Set());
            }}
            className="inline-flex items-center gap-1 rounded-md px-2 py-1 text-red-500 hover:bg-red-500/10"
          >
            <Trash2 className="h-3.5 w-3.5" /> 删除
          </button>
          <button
            type="button"
            onClick={() => setSelectedRowIds(new Set())}
            className="rounded-md p-1 text-[var(--fg-muted)] hover:bg-[var(--bg-hover)]"
            title="取消选择"
          >
            <X className="h-3.5 w-3.5" />
          </button>
        </div>
      )}

      {/* 行右键菜单 */}
      {rowContextMenu &&
        typeof document !== 'undefined' &&
        createPortal(
          <div
            style={{
              position: 'fixed',
              left: Math.min(rowContextMenu.x, window.innerWidth - 180),
              top: Math.min(rowContextMenu.y, window.innerHeight - 200),
            }}
            onMouseDown={(e) => e.stopPropagation()}
            className="z-[90] w-44 rounded-xl border border-[var(--border-default)] bg-[var(--bg-elevated)] p-1.5 text-sm shadow-xl"
          >
            <button
              type="button"
              onClick={() => {
                setDetailRecordId(rowContextMenu.recordId);
                setRowContextMenu(null);
              }}
              className="flex w-full items-center gap-2 rounded-md px-2.5 py-1.5 text-left hover:bg-[var(--bg-hover)]"
            >
              <Eye className="h-3.5 w-3.5 text-[var(--sidebar-icon)]" /> 打开详情
            </button>
            {(normalizedCellRange || activeCell) && (
              <>
                <button
                  type="button"
                  onClick={() => {
                    const range = normalizedCellRange ?? {
                      minRow: activeCell!.rowIndex,
                      maxRow: activeCell!.rowIndex,
                      minCol: activeCell!.colIndex,
                      maxCol: activeCell!.colIndex,
                    };
                    const lines: string[] = [];
                    for (let r = range.minRow; r <= range.maxRow; r++) {
                      const rowObj = rows[r];
                      if (!rowObj) continue;
                      const cells: string[] = [];
                      for (let c = range.minCol; c <= range.maxCol; c++) {
                        const colObj = visibleColumns[c];
                        if (!colObj) continue;
                        cells.push(getCellPlainText(rowObj.original, colObj).replace(/\r?\n/g, ' '));
                      }
                      lines.push(cells.join('\t'));
                    }
                    if (lines.length > 0) {
                      void navigator.clipboard?.writeText(lines.join('\n'));
                    }
                    setRowContextMenu(null);
                  }}
                  className="flex w-full items-center gap-2 rounded-md px-2.5 py-1.5 text-left hover:bg-[var(--bg-hover)]"
                >
                  <Copy className="h-3.5 w-3.5 text-[var(--sidebar-icon)]" />
                  <span className="flex-1">复制</span>
                  <span className="text-[11px] text-[var(--fg-muted)]">Ctrl+C</span>
                </button>
                <button
                  type="button"
                  onClick={() => {
                    const range = normalizedCellRange ?? {
                      minRow: activeCell!.rowIndex,
                      maxRow: activeCell!.rowIndex,
                      minCol: activeCell!.colIndex,
                      maxCol: activeCell!.colIndex,
                    };
                    void navigator.clipboard
                      ?.readText()
                      .then((rawText) => {
                        if (!rawText) return;
                        const normalizedLines = rawText
                          .replace(/\r\n/g, '\n')
                          .replace(/\r/g, '\n')
                          .split('\n');
                        if (
                          normalizedLines.length > 1 &&
                          normalizedLines[normalizedLines.length - 1] === ''
                        ) {
                          normalizedLines.pop();
                        }
                        const matrix = normalizedLines.map((line) => line.split('\t'));
                        const patchMap = new Map<string, Record<string, CellValue>>();
                        for (let dr = 0; dr < matrix.length; dr++) {
                          const rowObj = rows[range.minRow + dr];
                          if (!rowObj) break;
                          const rowCells = matrix[dr]!;
                          for (let dc = 0; dc < rowCells.length; dc++) {
                            const colObj = visibleColumns[range.minCol + dc];
                            if (!colObj) break;
                            const parsed = parsePastedCellValue(colObj, rowCells[dc] ?? '');
                            if (parsed === undefined) continue;
                            const existing = patchMap.get(rowObj.original.id) ?? {};
                            existing[colObj.id] = parsed;
                            patchMap.set(rowObj.original.id, existing);
                          }
                        }
                        if (patchMap.size === 0) return;
                        mutateBundle((repo) => {
                          let next = bundleRef.current;
                          for (const [recId, vals] of patchMap) {
                            for (const [colId, val] of Object.entries(vals)) {
                              next = repo.mutateCell(recId, colId, val);
                            }
                          }
                          return next;
                        });
                      })
                      .catch(() => undefined);
                    setRowContextMenu(null);
                  }}
                  className="flex w-full items-center gap-2 rounded-md px-2.5 py-1.5 text-left hover:bg-[var(--bg-hover)]"
                >
                  <ClipboardPaste className="h-3.5 w-3.5 text-[var(--sidebar-icon)]" />
                  <span className="flex-1">粘贴</span>
                  <span className="text-[11px] text-[var(--fg-muted)]">Ctrl+V</span>
                </button>
                <div className="my-1 border-t border-[var(--border-subtle)]" />
              </>
            )}
            <button
              type="button"
              onClick={() => {
                const idx = bundle.records.findIndex((r) => r.id === rowContextMenu.recordId);
                if (idx !== -1) handleInsertRecordAt(idx);
                setRowContextMenu(null);
              }}
              className="flex w-full items-center gap-2 rounded-md px-2.5 py-1.5 text-left hover:bg-[var(--bg-hover)]"
            >
              <Plus className="h-3.5 w-3.5 text-[var(--sidebar-icon)]" /> 在上方插入行
            </button>
            <button
              type="button"
              onClick={() => {
                const idx = bundle.records.findIndex((r) => r.id === rowContextMenu.recordId);
                if (idx !== -1) handleInsertRecordAt(idx + 1);
                setRowContextMenu(null);
              }}
              className="flex w-full items-center gap-2 rounded-md px-2.5 py-1.5 text-left hover:bg-[var(--bg-hover)]"
            >
              <Plus className="h-3.5 w-3.5 text-[var(--sidebar-icon)]" /> 在下方插入行
            </button>
            <button
              type="button"
              onClick={() => {
                mutateBundle((r) => r.duplicateRecord(rowContextMenu.recordId).bundle);
                setRowContextMenu(null);
              }}
              className="flex w-full items-center gap-2 rounded-md px-2.5 py-1.5 text-left hover:bg-[var(--bg-hover)]"
            >
              <Copy className="h-3.5 w-3.5 text-[var(--sidebar-icon)]" /> 复制此行
            </button>
            <div className="my-1 border-t border-[var(--border-subtle)]" />
            <button
              type="button"
              onClick={() => {
                mutateBundle((r) => r.deleteRecord(rowContextMenu.recordId));
                setSelectedRowIds((prev) => {
                  if (!prev.has(rowContextMenu.recordId)) return prev;
                  const next = new Set(prev);
                  next.delete(rowContextMenu.recordId);
                  return next;
                });
                setRowContextMenu(null);
              }}
              className="flex w-full items-center gap-2 rounded-md px-2.5 py-1.5 text-left text-red-500 hover:bg-red-500/10"
            >
              <Trash2 className="h-3.5 w-3.5" /> 删除行
            </button>
          </div>,
          document.body
        )}

      {activeView.type === 'kanban' && (
        <div className="sedge-scroll flex flex-1 gap-3 overflow-x-auto p-4">
          {!kanbanGroupColumn ? (
            <div className="m-auto text-xs text-[var(--fg-muted)]">
              当前数据库缺少「单选」或「状态」字段，请先添加一个单选/状态列以启用看板分组。
            </div>
          ) : (
            <DndContext sensors={sensors} onDragEnd={handleKanbanDragEnd}>
              {[
                ...(kanbanGroupColumn.options ?? []),
                { id: '__unassigned__', label: '未分组', color: 'slate' as PillColorToken },
              ]
                .map((opt) => {
                  const groupRecords = queryResult.records.filter((r) => {
                    const v = r.values[kanbanGroupColumn.id];
                    if (opt.id === '__unassigned__') {
                      return !v || !(kanbanGroupColumn.options ?? []).some((o) => o.id === v);
                    }
                    return v === opt.id;
                  });
                  return { opt, groupRecords };
                })
                .filter(({ groupRecords }) => !activeView.hideEmptyGroups || groupRecords.length > 0)
                .map(({ opt, groupRecords }) => {
                  const previewCols = visibleColumns.filter(
                    (c) => c.id !== titleColumn.id && c.id !== kanbanGroupColumn.id
                  );
                  return (
                    <KanbanDroppableColumn
                      key={opt.id}
                      id={opt.id}
                      label={opt.label}
                      color={opt.color}
                      count={groupRecords.length}
                      readOnly={Boolean(readOnlyReason)}
                      onQuickAdd={() =>
                        handleAddRecord(
                          opt.id === '__unassigned__' ? {} : { [kanbanGroupColumn.id]: opt.id }
                        )
                      }
                    >
                      {groupRecords.map((rec) => (
                        <KanbanDraggableCard
                          key={rec.id}
                          record={rec}
                          titleCol={titleColumn}
                          previewCols={previewCols}
                          readOnly={Boolean(readOnlyReason)}
                          onOpenDetail={setDetailRecordId}
                        />
                      ))}
                    </KanbanDroppableColumn>
                  );
                })}
            </DndContext>
          )}
        </div>
      )}

      {activeView.type === 'gallery' && (() => {
        const cardSize = activeView.galleryCardSize ?? 'md';
        const gridClass =
          cardSize === 'sm'
            ? 'grid-cols-2 gap-3 sm:grid-cols-3 lg:grid-cols-4 xl:grid-cols-5'
            : cardSize === 'lg'
              ? 'grid-cols-1 gap-4 sm:grid-cols-2 lg:grid-cols-3'
              : 'grid-cols-1 gap-3.5 sm:grid-cols-2 lg:grid-cols-3 xl:grid-cols-4';
        const coverHeightClass =
          cardSize === 'sm' ? 'h-24' : cardSize === 'lg' ? 'h-44' : 'h-32';
        const coverColId =
          activeView.galleryCoverColumnId === ''
            ? null
            : activeView.galleryCoverColumnId ?? attachmentColumns[0]?.id ?? null;
        const coverFit = activeView.galleryCoverFit ?? 'cover';

        return (
          <div className="sedge-scroll flex-1 overflow-y-auto p-4">
            <div className={`grid ${gridClass}`}>
              {queryResult.records.map((rec) => {
                const firstAttach =
                  coverColId && Array.isArray(rec.values[coverColId])
                    ? (rec.values[coverColId] as string[])[0]
                    : undefined;
                const title =
                  formatCellToString(titleColumn, rec.values[titleColumn.id]) || '未命名记录';
                return (
                  <div
                    key={rec.id}
                    onClick={() => setDetailRecordId(rec.id)}
                    className="group/card relative cursor-pointer rounded-xl border border-[var(--border-subtle)] bg-[var(--bg-surface)] p-3.5 shadow-xs transition-all hover:border-[var(--accent)]/50 hover:shadow-md"
                  >
                    {!readOnlyReason && (
                      <div
                        onClick={(e) => e.stopPropagation()}
                        className="absolute right-2 top-2 z-10 flex items-center gap-0.5 rounded-lg border border-[var(--border-subtle)] bg-[var(--bg-elevated)]/95 p-0.5 opacity-0 shadow-sm transition-opacity group-hover/card:opacity-100"
                      >
                        <button
                          type="button"
                          title="复制记录"
                          onClick={() => mutateBundle((r) => r.duplicateRecord(rec.id).bundle)}
                          className="rounded p-1 text-[var(--sidebar-icon)] hover:bg-[var(--bg-hover)]"
                        >
                          <Copy className="h-3 w-3" />
                        </button>
                        <button
                          type="button"
                          title="删除记录"
                          onClick={() => mutateBundle((r) => r.deleteRecord(rec.id))}
                          className="rounded p-1 text-red-500 hover:bg-red-500/10"
                        >
                          <Trash2 className="h-3 w-3" />
                        </button>
                      </div>
                    )}
                    {firstAttach && (
                      <div className="mb-2.5">
                        <GalleryCoverImage
                          assetPath={firstAttach}
                          fit={coverFit}
                          heightClass={coverHeightClass}
                          resolveAssetUrl={resolveAssetUrl}
                        />
                      </div>
                    )}
                    <div className="text-sm font-semibold text-[var(--fg-primary)] line-clamp-2">
                      {title}
                    </div>
                    <div className="mt-2.5 space-y-1.5 text-xs">
                      {visibleColumns
                        .filter((c) => c.id !== titleColumn.id && c.type !== 'attachment')
                        .map((col) => {
                          const txt = formatCellToString(col, rec.values[col.id]);
                          if (!txt) return null;
                          return (
                            <div key={col.id} className="flex items-center justify-between gap-2">
                              <span className="shrink-0 text-[var(--fg-muted)]">{col.name}</span>
                              <span className="truncate text-[var(--fg-secondary)]">{txt}</span>
                            </div>
                          );
                        })}
                    </div>
                  </div>
                );
              })}
            </div>
          </div>
        );
      })()}

      {activeView.type === 'list' && (
        <DatabaseListView
          records={queryResult.records}
          titleColumn={titleColumn}
          visibleColumns={visibleColumns}
          readOnly={Boolean(readOnlyReason)}
          onOpenDetail={setDetailRecordId}
          onAddRecord={() => handleAddRecord(undefined, true)}
        />
      )}

      {activeView.type === 'calendar' && (
        <DatabaseCalendarView
          records={queryResult.records}
          titleColumn={titleColumn}
          dateColumn={calendarDateColumn}
          statusColumn={primaryStatusCol}
          readOnly={Boolean(readOnlyReason)}
          onOpenDetail={setDetailRecordId}
          onAddRecordWithDate={(isoDate) => {
            if (!calendarDateColumn) return;
            handleAddRecord({ [calendarDateColumn.id]: isoDate }, false);
          }}
        />
      )}

      {/* 记录详情页（Side Peek / Center Peek + 正文备注区） */}
      {detailRecord && (
        <DatabaseDetailView
          record={detailRecord}
          columns={bundle.schema.columns}
          titleColumn={titleColumn}
          meta={tableMeta}
          readOnly={Boolean(readOnlyReason)}
          peekMode={peekMode}
          onChangePeekMode={setPeekMode}
          onClose={() => setDetailRecordId(null)}
          onPrev={
            detailRecordIndexInQuery > 0
              ? () => setDetailRecordId(queryResult.records[detailRecordIndexInQuery - 1]!.id)
              : null
          }
          onNext={
            detailRecordIndexInQuery !== -1 &&
            detailRecordIndexInQuery < queryResult.records.length - 1
              ? () => setDetailRecordId(queryResult.records[detailRecordIndexInQuery + 1]!.id)
              : null
          }
          onDuplicate={() => {
            mutateBundle((r) => r.duplicateRecord(detailRecord.id).bundle);
          }}
          onDelete={() => {
            mutateBundle((r) => r.deleteRecord(detailRecord.id));
            setDetailRecordId(null);
          }}
          onNoteChange={(note) => {
            mutateBundle((r) => r.updateRecordNote(detailRecord.id, note));
          }}
        />
      )}

      {/* CSV 导入/导出弹窗 */}
      {csvModal.open && (
        <div className="fixed inset-0 z-50 flex items-center justify-center bg-black/40 p-4">
          <div className="flex w-full max-w-2xl flex-col rounded-2xl border border-[var(--border-subtle)] bg-[var(--bg-elevated)] p-5 shadow-2xl">
            <div className="mb-3 flex items-center justify-between">
              <div className="flex items-center gap-2">
                <FileSpreadsheet className="h-4 w-4 text-[var(--sidebar-icon)]" />
                <h3 className="text-sm font-semibold text-[var(--fg-primary)]">
                  {csvModal.mode === 'import'
                    ? '导入标准 RFC 4180 CSV（自动字段类型推断）'
                    : '导出当前视图为 UTF-8 CSV'}
                </h3>
              </div>
              <button
                type="button"
                onClick={() => setCsvModal((s) => ({ ...s, open: false }))}
                className="rounded-lg p-1 text-[var(--sidebar-icon)] hover:bg-[var(--bg-hover)]"
              >
                <X className="h-4 w-4" />
              </button>
            </div>

            <textarea
              rows={10}
              value={csvModal.text}
              readOnly={csvModal.mode === 'export'}
              placeholder="粘贴 CSV 文本（首行为列头）…"
              onChange={(e) => setCsvModal((s) => ({ ...s, text: e.target.value }))}
              className="sedge-scroll selectable-text w-full rounded-xl border border-[var(--border-subtle)] bg-[var(--bg-app)] p-3 font-[var(--font-mono)] text-xs text-[var(--fg-primary)] outline-none focus:border-[var(--accent)]"
            />

            {csvModal.mode === 'import' && csvPreviewColumns.length > 0 && (
              <div className="mt-2.5 flex flex-wrap gap-1.5 text-[11px]">
                <span className="text-[var(--fg-muted)]">自动推断字段：</span>
                {csvPreviewColumns.map((c) => (
                  <span
                    key={c.index}
                    className="rounded-md bg-[var(--bg-muted)] px-2 py-0.5 text-[var(--fg-secondary)]"
                  >
                    {c.headerName} → {COLUMN_TYPE_LABELS[c.inferredType]}
                  </span>
                ))}
              </div>
            )}

            <div className="mt-4 flex items-center justify-between gap-2">
              {csvModal.mode === 'import' ? (
                <label className="cursor-pointer rounded-lg border border-[var(--border-subtle)] px-3 py-1.5 text-xs text-[var(--fg-secondary)] hover:bg-[var(--bg-hover)]">
                  选择本地 CSV 文件
                  <input
                    type="file"
                    accept=".csv,text/csv"
                    className="hidden"
                    onChange={(e) => {
                      const file = e.target.files?.[0];
                      e.target.value = '';
                      if (!file) return;
                      void file.text().then((text) => {
                        setCsvModal((s) => ({ ...s, text }));
                      });
                    }}
                  />
                </label>
              ) : (
                <span />
              )}
              <div className="flex items-center gap-2">
                {csvModal.mode === 'import' ? (
                  <button
                    type="button"
                    onClick={() => {
                      if (readOnlyReason) return;
                      const res = importCsvIntoDatabase(bundleRef.current, csvModal.text);
                      if (res.importedCount > 0) {
                        bundleRef.current = res.bundle;
                        setBundle(res.bundle);
                        emitChange(res.bundle);
                      }
                      setCsvModal((s) => ({ ...s, open: false }));
                    }}
                    className="rounded-lg bg-[var(--accent)] px-4 py-1.5 text-xs font-medium text-[var(--accent-fg)] hover:opacity-90"
                  >
                    确认导入
                  </button>
                ) : (
                  <>
                    <button
                      type="button"
                      onClick={() => {
                        const bom = '\uFEFF';
                        const blob = new Blob([bom + csvModal.text], {
                          type: 'text/csv;charset=utf-8;',
                        });
                        const url = URL.createObjectURL(blob);
                        const a = document.createElement('a');
                        a.href = url;
                        a.download = `${bundle.schema.title || 'database'}.csv`;
                        document.body.appendChild(a);
                        a.click();
                        document.body.removeChild(a);
                        URL.revokeObjectURL(url);
                      }}
                      className="rounded-lg border border-[var(--border-subtle)] px-3 py-1.5 text-xs text-[var(--fg-secondary)] hover:bg-[var(--bg-hover)]"
                    >
                      下载 CSV 文件
                    </button>
                    <button
                      type="button"
                      onClick={() => void navigator.clipboard?.writeText(csvModal.text)}
                      className="rounded-lg bg-[var(--accent)] px-4 py-1.5 text-xs font-medium text-[var(--accent-fg)] hover:opacity-90"
                    >
                      复制 CSV 内容
                    </button>
                  </>
                )}
              </div>
            </div>
          </div>
        </div>
      )}
    </div>
  );
};
