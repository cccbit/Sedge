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
  ArrowUp,
  ArrowUpAZ,
  ArrowUpDown,
  Calendar,
  Check,
  ChevronDown,
  Columns3,
  Copy,
  Download,
  Eye,
  EyeOff,
  FileSpreadsheet,
  Filter,
  Kanban,
  LayoutGrid,
  List,
  Lock,
  MoreHorizontal,
  Plus,
  Redo2,
  Search,
  Settings2,
  Table2,
  Trash2,
  Undo2,
  Upload,
  WrapText,
  X,
} from 'lucide-react';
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
import { DatabaseCalendarView, DatabaseListView } from './DatabaseExtraViews';
import { AnchoredPopover, ColumnTypeIcon, type AnchorRectLike } from './DatabasePopover';
import {
  COLUMN_TYPE_LABELS,
  DEFAULT_STATUS_OPTIONS,
  JsonlDatabaseRepository,
  PILL_COLOR_CLASSES,
  formatCellToString,
  parseDatabaseBundle,
  serializeDatabaseBundle,
} from './repository';
import type {
  AggregationType,
  CellValue,
  DatabaseBundle,
  DatabaseColumn,
  DatabaseColumnType,
  DatabaseRecord,
  DatabaseView,
  DatabaseViewType,
  FilterCondition,
  FilterOperator,
  NumberFormatType,
  PillColorToken,
  SelectOption,
  SortRule,
} from './types';
import { createUlid } from './ulid';

export type { DatabaseDocSuggestion };

export interface DatabaseEditorProps {
  readonly relativePath: string;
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

const PILL_DOT_CLASSES: Record<PillColorToken, string> = {
  slate: 'bg-slate-400',
  blue: 'bg-blue-500',
  indigo: 'bg-indigo-500',
  emerald: 'bg-emerald-500',
  amber: 'bg-amber-500',
  rose: 'bg-rose-500',
  purple: 'bg-purple-500',
  cyan: 'bg-cyan-500',
};

const AGG_OPTIONS_COMMON: Array<{ value: AggregationType; label: string }> = [
  { value: 'none', label: '关闭' },
  { value: 'count_all', label: '总行数' },
  { value: 'count', label: '非空数' },
  { value: 'count_empty', label: '空值数' },
  { value: 'percent_filled', label: '填充率' },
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
  const sortAnchorRef = useRef<HTMLButtonElement | null>(null);
  const fieldsAnchorRef = useRef<HTMLButtonElement | null>(null);
  const moreAnchorRef = useRef<HTMLButtonElement | null>(null);
  const addColAnchorRef = useRef<HTMLButtonElement | null>(null);
  const bulkStatusAnchorRef = useRef<HTMLButtonElement | null>(null);
  const headerRefs = useRef<Map<string, HTMLElement>>(new Map());
  const viewTabRefs = useRef<Map<string, HTMLElement>>(new Map());

  const [activeCell, setActiveCell] = useState<{ rowIndex: number; colIndex: number } | null>(null);
  const [selectedRowIds, setSelectedRowIds] = useState<Set<string>>(() => new Set());
  const [columnMenuId, setColumnMenuId] = useState<string | null>(null);
  const columnMenuIdRef = useRef<string | null>(null);
  columnMenuIdRef.current = columnMenuId;
  const [columnMenuAnchorRect, setColumnMenuAnchorRect] = useState<AnchorRectLike | null>(null);
  const [colRenameDraft, setColRenameDraft] = useState('');
  const [colNewOptionLabel, setColNewOptionLabel] = useState('');
  const [resizingCol, setResizingCol] = useState<{
    colId: string;
    startX: number;
    startWidth: number;
    liveWidth: number;
  } | null>(null);
  const draggingColIdRef = useRef<string | null>(null);
  const [dragOverColId, setDragOverColId] = useState<string | null>(null);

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
  const [readOnlyReason, setReadOnlyReason] = useState<string | undefined>(
    () => initialParsed.readOnlyReason
  );
  const [activeViewId, setActiveViewId] = useState<string>(
    () => initialParsed.bundle.schema.views[0]?.id ?? 'v_table'
  );
  const [quickSearch, setQuickSearch] = useState('');
  const [searchExpanded, setSearchExpanded] = useState(false);
  const [openToolbarPanel, setOpenToolbarPanel] = useState<
    | null
    | 'icon'
    | 'filter'
    | 'sort'
    | 'fields'
    | 'add-column'
    | 'add-view'
    | 'view-menu'
    | 'view-settings'
    | 'more'
    | 'bulk-status'
  >(null);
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
      bundle.schema.views[0] ?? { id: 'v_table', name: '全部记录', type: 'table' },
    [bundle.schema.views, activeViewId]
  );

  const visibleColumns = useMemo(() => {
    const hidden = new Set(activeView.hiddenColumnIds ?? []);
    return bundle.schema.columns.filter((c) => c.type === 'title' || !hidden.has(c.id));
  }, [bundle.schema.columns, activeView.hiddenColumnIds]);

  const titleColumn = useMemo(
    () =>
      bundle.schema.columns.find((c) => c.type === 'title') ??
      bundle.schema.columns[0] ?? { id: 'col_title', name: '名称', type: 'title' as const },
    [bundle.schema.columns]
  );

  const primaryStatusCol = useMemo(
    () => bundle.schema.columns.find((c) => c.type === 'status' || c.type === 'select') ?? null,
    [bundle.schema.columns]
  );

  const queryResult = useMemo(
    () =>
      repo.queryRecords({
        search: quickSearch,
        filters: activeView.filters,
        filterMatchMode: activeView.filterMatchMode,
        sorts: activeView.sorts,
      }),
    [repo, quickSearch, activeView.filters, activeView.filterMatchMode, activeView.sorts]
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

  const handleAddRecord = useCallback(
    (presetValues?: Record<string, CellValue>, focusTitle = false) => {
      let createdId: string | null = null;
      mutateBundle((r) => {
        const res = r.insertRecord({
          [titleColumn.id]: focusTitle ? '' : '未命名记录',
          ...presetValues,
        });
        createdId = res.record.id;
        return res.bundle;
      });
      if (focusTitle && createdId) {
        pendingFocusRecordIdRef.current = createdId;
      }
    },
    [mutateBundle, titleColumn.id]
  );

  const handleInsertRecordAt = useCallback(
    (recordIndex: number) => {
      let createdId: string | null = null;
      mutateBundle((r) => {
        const res = r.insertRecordAt(recordIndex, { [titleColumn.id]: '' });
        createdId = res.record.id;
        return res.bundle;
      });
      if (createdId) {
        pendingFocusRecordIdRef.current = createdId;
      }
    },
    [mutateBundle, titleColumn.id]
  );

  const handleAddColumn = () => {
    const name = newColName.trim();
    if (!name) return;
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
          const copy: DatabaseColumn = {
            ...src,
            id: createUlid('col'),
            name: `${src.name} 副本`,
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
    (sourceColId: string, targetColId: string) => {
      if (sourceColId === targetColId) return;
      mutateBundle((r) =>
        r.updateSchema((s) => {
          const fromIdx = s.columns.findIndex((c) => c.id === sourceColId);
          const toIdx = s.columns.findIndex((c) => c.id === targetColId);
          if (fromIdx === -1 || toIdx === -1) return s;
          const next = [...s.columns];
          const [moved] = next.splice(fromIdx, 1);
          next.splice(toIdx, 0, moved!);
          return { ...s, columns: next };
        })
      );
    },
    [mutateBundle]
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
        ? '看板视图'
        : newViewType === 'gallery'
          ? '画廊视图'
          : newViewType === 'calendar'
            ? '日历视图'
            : newViewType === 'list'
              ? '清单视图'
              : '表格视图');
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

  const tableMeta = useMemo<DatabaseTableMeta>(
    () => ({
      relativePath,
      disabled: Boolean(readOnlyReason),
      wrapCells: activeView.wrapCells === true,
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
            draggable={!readOnlyReason && col.type !== 'title'}
            onDragStart={(e) => {
              draggingColIdRef.current = col.id;
              e.dataTransfer.effectAllowed = 'move';
            }}
            onDragOver={(e) => {
              if (!draggingColIdRef.current || draggingColIdRef.current === col.id) return;
              e.preventDefault();
              setDragOverColId(col.id);
            }}
            onDragLeave={() => {
              setDragOverColId((prev) => (prev === col.id ? null : prev));
            }}
            onDrop={(e) => {
              e.preventDefault();
              const src = draggingColIdRef.current;
              draggingColIdRef.current = null;
              setDragOverColId(null);
              if (src && src !== col.id) {
                handleReorderColumn(src, col.id);
              }
            }}
            onDragEnd={() => {
              draggingColIdRef.current = null;
              setDragOverColId(null);
            }}
            className={`relative flex w-full items-center justify-between gap-1 ${
              dragOverColId === col.id ? 'border-l-2 border-[var(--accent)]' : ''
            }`}
          >
            <button
              type="button"
              disabled={Boolean(readOnlyReason)}
              onClick={(e) => {
                if (columnMenuIdRef.current === col.id) {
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
                  setColumnMenuId(col.id);
                  setColRenameDraft(col.name);
                  setColNewOptionLabel('');
                }
              }}
              className="flex min-w-0 flex-1 items-center gap-1.5 rounded px-1 py-0.5 text-left transition-colors hover:bg-[var(--bg-muted)] disabled:cursor-default"
              title="点击管理字段列（可拖拽调整列序）"
            >
              <ColumnTypeIcon type={col.type} />
              <span className="truncate font-medium text-[var(--fg-secondary)]">{col.name}</span>
              {sortRule &&
                (sortRule.direction === 'asc' ? (
                  <ArrowUp className="ml-auto h-3 w-3 shrink-0 text-[var(--accent)]" />
                ) : (
                  <ArrowDown className="ml-auto h-3 w-3 shrink-0 text-[var(--accent)]" />
                ))}
            </button>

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
                className="absolute -right-3 top-0 h-full w-1.5 cursor-col-resize hover:bg-[var(--accent)]/60"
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
    dragOverColId,
    handleReorderColumn,
    handleAutoFitColumnWidth,
  ]);

  const table = useReactTable({
    data: queryResult.records,
    columns: tableColumns,
    meta: tableMeta,
    getRowId: (row) => row.id,
    getCoreRowModel: getCoreRowModel(),
  });

  const rows = table.getRowModel().rows;
  const rowVirtualizer = useVirtualizer({
    count: rows.length,
    getScrollElement: () => tableScrollRef.current,
    estimateSize: () => (activeView.wrapCells ? 52 : 38),
    overscan: 12,
  });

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
  const totalTableWidth = visibleColumns.reduce((acc, c) => acc + (c.width ?? 160), 68);

  return (
    <div className="relative flex h-full w-full flex-1 flex-col overflow-hidden bg-[var(--bg-surface)]">
      {/* 数据库页头（图标 + 大标题 + 可选简介） */}
      <div className="flex items-start gap-2.5 px-5 pt-4 pb-2">
        <button
          ref={iconAnchorRef}
          type="button"
          disabled={Boolean(readOnlyReason)}
          onClick={() => setOpenToolbarPanel((p) => (p === 'icon' ? null : 'icon'))}
          title="更改数据库图标"
          className="mt-0.5 flex h-9 w-9 shrink-0 items-center justify-center rounded-lg text-2xl transition-colors hover:bg-[var(--bg-hover)] disabled:cursor-default"
        >
          {bundle.schema.icon || <Table2 className="h-5 w-5 text-[var(--sidebar-icon)]" />}
        </button>
        <div className="min-w-0 flex-1">
          <input
            type="text"
            disabled={Boolean(readOnlyReason)}
            value={bundle.schema.title}
            onChange={(e) =>
              mutateBundle((r) => r.updateSchema((s) => ({ ...s, title: e.target.value })))
            }
            placeholder="未命名数据库"
            className="selectable-text w-full bg-transparent text-xl font-bold tracking-tight text-[var(--fg-primary)] outline-none placeholder:text-[var(--fg-muted)]"
          />
          <input
            type="text"
            disabled={Boolean(readOnlyReason)}
            value={bundle.schema.description ?? ''}
            onChange={(e) =>
              mutateBundle((r) => r.updateSchema((s) => ({ ...s, description: e.target.value })))
            }
            placeholder="添加数据库简介…"
            className="selectable-text mt-0.5 w-full bg-transparent text-xs text-[var(--fg-muted)] outline-none placeholder:text-[var(--fg-muted)]/60"
          />
        </div>
      </div>

      {/* 顶部多视图标签栏与精简工具栏 */}
      <div className="flex items-center justify-between gap-3 border-b border-[var(--border-subtle)] px-5 text-xs">
        <div className="flex min-w-0 items-center gap-1 overflow-x-auto">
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
                  className={`inline-flex items-center gap-1.5 px-2.5 py-2 transition-colors ${
                    active
                      ? 'font-medium text-[var(--fg-primary)]'
                      : 'text-[var(--fg-muted)] hover:text-[var(--fg-primary)]'
                  }`}
                >
                  <Icon className="h-3.5 w-3.5 text-[var(--sidebar-icon)]" />
                  <span>{v.name}</span>
                  {active && !readOnlyReason && (
                    <ChevronDown className="h-3 w-3 opacity-60" />
                  )}
                </button>
                {active && (
                  <span className="absolute inset-x-1 bottom-0 h-[2px] rounded-full bg-[var(--accent)]" />
                )}
              </div>
            );
          })}
          {!readOnlyReason && (
            <button
              ref={addViewAnchorRef}
              type="button"
              onClick={() => setOpenToolbarPanel((p) => (p === 'add-view' ? null : 'add-view'))}
              title="新建视图"
              className="ml-0.5 inline-flex shrink-0 items-center gap-1 rounded-md px-2 py-1 text-[var(--fg-muted)] hover:bg-[var(--bg-hover)] hover:text-[var(--fg-primary)]"
            >
              <Plus className="h-3.5 w-3.5 text-[var(--sidebar-icon)]" />
            </button>
          )}
        </div>

        <div className="flex shrink-0 items-center gap-1 py-1.5">
          {(activeView.type === 'kanban' ||
            activeView.type === 'gallery' ||
            (activeView.type === 'calendar' && dateColumns.length > 1)) && (
            <button
              ref={viewSettingsAnchorRef}
              type="button"
              onClick={() =>
                setOpenToolbarPanel((p) => (p === 'view-settings' ? null : 'view-settings'))
              }
              className={`inline-flex items-center gap-1 rounded-md px-2 py-1 transition-colors ${
                openToolbarPanel === 'view-settings'
                  ? 'bg-[var(--bg-active)] text-[var(--fg-primary)]'
                  : 'text-[var(--fg-secondary)] hover:bg-[var(--bg-hover)]'
              }`}
            >
              <Settings2 className="h-3.5 w-3.5 text-[var(--sidebar-icon)]" />
              <span>
                {activeView.type === 'kanban'
                  ? '分组'
                  : activeView.type === 'calendar'
                    ? '日期'
                    : '画廊'}
              </span>
            </button>
          )}

          <button
            ref={filterAnchorRef}
            type="button"
            onClick={() => setOpenToolbarPanel((p) => (p === 'filter' ? null : 'filter'))}
            className={`inline-flex items-center gap-1 rounded-md px-2 py-1 transition-colors ${
              filterCount > 0 || openToolbarPanel === 'filter'
                ? 'bg-[var(--accent)]/12 font-medium text-[var(--accent)]'
                : 'text-[var(--fg-secondary)] hover:bg-[var(--bg-hover)]'
            }`}
          >
            <Filter className={`h-3.5 w-3.5 ${filterCount > 0 ? 'text-[var(--accent)]' : 'text-[var(--sidebar-icon)]'}`} />
            <span>筛选{filterCount > 0 ? ` ${filterCount}` : ''}</span>
          </button>

          <button
            ref={sortAnchorRef}
            type="button"
            onClick={() => setOpenToolbarPanel((p) => (p === 'sort' ? null : 'sort'))}
            className={`inline-flex items-center gap-1 rounded-md px-2 py-1 transition-colors ${
              sortCount > 0 || openToolbarPanel === 'sort'
                ? 'bg-[var(--accent)]/12 font-medium text-[var(--accent)]'
                : 'text-[var(--fg-secondary)] hover:bg-[var(--bg-hover)]'
            }`}
          >
            <ArrowUpDown className={`h-3.5 w-3.5 ${sortCount > 0 ? 'text-[var(--accent)]' : 'text-[var(--sidebar-icon)]'}`} />
            <span>排序{sortCount > 0 ? ` ${sortCount}` : ''}</span>
          </button>

          <button
            ref={fieldsAnchorRef}
            type="button"
            onClick={() => setOpenToolbarPanel((p) => (p === 'fields' ? null : 'fields'))}
            className={`inline-flex items-center gap-1 rounded-md px-2 py-1 transition-colors ${
              openToolbarPanel === 'fields'
                ? 'bg-[var(--bg-active)] text-[var(--fg-primary)]'
                : 'text-[var(--fg-secondary)] hover:bg-[var(--bg-hover)]'
            }`}
          >
            <Columns3 className="h-3.5 w-3.5 text-[var(--sidebar-icon)]" />
            <span>字段</span>
          </button>

          {searchExpanded || quickSearch ? (
            <div className="relative flex items-center">
              <Search className="pointer-events-none absolute left-2 h-3.5 w-3.5 text-[var(--sidebar-icon)]" />
              <input
                type="text"
                autoFocus={searchExpanded && !quickSearch}
                value={quickSearch}
                onChange={(e) => setQuickSearch(e.target.value)}
                onBlur={() => {
                  if (!quickSearch) setSearchExpanded(false);
                }}
                onKeyDown={(e) => {
                  if (e.key === 'Escape') {
                    setQuickSearch('');
                    setSearchExpanded(false);
                  }
                }}
                placeholder="搜索"
                className="selectable-text h-7 w-36 rounded-md border border-[var(--border-subtle)] bg-[var(--bg-app)] pl-7 pr-6 text-xs text-[var(--fg-primary)] outline-none focus:border-[var(--accent)]"
              />
              {quickSearch && (
                <button
                  type="button"
                  onClick={() => {
                    setQuickSearch('');
                    setSearchExpanded(false);
                  }}
                  className="absolute right-1.5 text-[var(--fg-muted)] hover:text-[var(--fg-primary)]"
                >
                  <X className="h-3 w-3" />
                </button>
              )}
            </div>
          ) : (
            <button
              type="button"
              title="表内搜索"
              onClick={() => setSearchExpanded(true)}
              className="rounded-md p-1.5 text-[var(--sidebar-icon)] hover:bg-[var(--bg-hover)]"
            >
              <Search className="h-3.5 w-3.5" />
            </button>
          )}

          <button
            ref={moreAnchorRef}
            type="button"
            title="更多操作"
            onClick={() => setOpenToolbarPanel((p) => (p === 'more' ? null : 'more'))}
            className={`rounded-md p-1.5 text-[var(--sidebar-icon)] hover:bg-[var(--bg-hover)] ${
              openToolbarPanel === 'more' ? 'bg-[var(--bg-active)]' : ''
            }`}
          >
            <MoreHorizontal className="h-3.5 w-3.5" />
          </button>

          {!readOnlyReason && (
            <button
              type="button"
              onClick={() => handleAddRecord(undefined, true)}
              className="ml-1 inline-flex items-center gap-1 rounded-md bg-[var(--accent)] px-2.5 py-1 font-medium text-white transition-opacity hover:opacity-90"
            >
              <Plus className="h-3.5 w-3.5" />
              <span>新建</span>
            </button>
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
        minWidth={240}
        className="w-60 p-2.5"
      >
        <div className="mb-2 flex items-center justify-between text-[11px] font-medium text-[var(--fg-muted)]">
          <span>选择图标</span>
          {bundle.schema.icon && (
            <button
              type="button"
              onClick={() => {
                mutateBundle((r) => r.updateSchema((s) => ({ ...s, icon: undefined })));
                setOpenToolbarPanel(null);
              }}
              className="text-[var(--fg-muted)] hover:text-[var(--fg-primary)]"
            >
              清除
            </button>
          )}
        </div>
        <div className="grid grid-cols-8 gap-1">
          {DB_EMOJI_PRESETS.map((em) => (
            <button
              key={em}
              type="button"
              onClick={() => {
                mutateBundle((r) => r.updateSchema((s) => ({ ...s, icon: em })));
                setOpenToolbarPanel(null);
              }}
              className="flex h-7 w-7 items-center justify-center rounded-md text-base hover:bg-[var(--bg-hover)]"
            >
              {em}
            </button>
          ))}
        </div>
      </AnchoredPopover>

      <AnchoredPopover
        open={openToolbarPanel === 'filter'}
        anchorEl={filterAnchorRef.current}
        onClose={() => setOpenToolbarPanel(null)}
        align="end"
        minWidth={400}
        className="w-[440px] p-3 text-xs"
      >
        <div className="mb-2 flex items-center justify-between gap-2">
          <div className="flex items-center gap-2">
            <span className="font-semibold text-[var(--fg-primary)]">筛选条件</span>
            {filterCount >= 2 && (
              <div className="flex items-center rounded-md border border-[var(--border-subtle)] bg-[var(--bg-app)] p-0.5 text-[10.5px]">
                <button
                  type="button"
                  onClick={() => updateActiveView({ filterMatchMode: 'and' })}
                  className={`rounded px-1.5 py-0.5 ${
                    (activeView.filterMatchMode ?? 'and') === 'and'
                      ? 'bg-[var(--bg-surface)] font-medium text-[var(--fg-primary)] shadow-xs'
                      : 'text-[var(--fg-muted)]'
                  }`}
                >
                  且
                </button>
                <button
                  type="button"
                  onClick={() => updateActiveView({ filterMatchMode: 'or' })}
                  className={`rounded px-1.5 py-0.5 ${
                    activeView.filterMatchMode === 'or'
                      ? 'bg-[var(--bg-surface)] font-medium text-[var(--fg-primary)] shadow-xs'
                      : 'text-[var(--fg-muted)]'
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
              className="text-[11px] text-[var(--fg-muted)] hover:text-red-500"
            >
              清空筛选
            </button>
          )}
        </div>
        <div className="space-y-2">
          {(activeView.filters ?? []).length === 0 && (
            <div className="py-2 text-[11px] text-[var(--fg-muted)]">暂无筛选条件</div>
          )}
          {(activeView.filters ?? []).map((f) => {
            const targetCol = bundle.schema.columns.find((c) => c.id === f.columnId) ?? titleColumn;
            const ops = getFilterOperatorsForType(targetCol.type);
            const hideValue = f.operator === 'is_empty' || f.operator === 'is_not_empty';
            return (
              <div key={f.id} className="flex items-center gap-1.5">
                <select
                  value={f.columnId}
                  onChange={(e) => {
                    const nextCol = bundle.schema.columns.find((c) => c.id === e.target.value);
                    const nextOps = getFilterOperatorsForType(nextCol?.type ?? 'text');
                    const nextDefaultOp = nextOps[0]?.value ?? 'contains';
                    updateActiveView({
                      filters: (activeView.filters ?? []).map((x) =>
                        x.id === f.id
                          ? {
                              ...x,
                              columnId: e.target.value,
                              operator: nextDefaultOp,
                              value: nextCol?.type === 'checkbox' ? 'true' : '',
                            }
                          : x
                      ),
                    });
                  }}
                  className="max-w-[120px] rounded-md border border-[var(--border-subtle)] bg-[var(--bg-surface)] px-2 py-1 text-xs outline-none focus:border-[var(--accent)]"
                >
                  {bundle.schema.columns.map((c) => (
                    <option key={c.id} value={c.id}>
                      {c.name}
                    </option>
                  ))}
                </select>
                <select
                  value={ops.some((o) => o.value === f.operator) ? f.operator : ops[0]!.value}
                  onChange={(e) =>
                    updateActiveView({
                      filters: (activeView.filters ?? []).map((x) =>
                        x.id === f.id ? { ...x, operator: e.target.value as FilterOperator } : x
                      ),
                    })
                  }
                  className="rounded-md border border-[var(--border-subtle)] bg-[var(--bg-surface)] px-2 py-1 text-xs outline-none focus:border-[var(--accent)]"
                >
                  {ops.map((op) => (
                    <option key={op.value} value={op.value}>
                      {op.label}
                    </option>
                  ))}
                </select>
                {!hideValue &&
                  (targetCol.type === 'checkbox' ? (
                    <select
                      value={f.value === 'false' ? 'false' : 'true'}
                      onChange={(e) =>
                        updateActiveView({
                          filters: (activeView.filters ?? []).map((x) =>
                            x.id === f.id ? { ...x, value: e.target.value } : x
                          ),
                        })
                      }
                      className="min-w-0 flex-1 rounded-md border border-[var(--border-subtle)] bg-[var(--bg-surface)] px-2 py-1 text-xs outline-none focus:border-[var(--accent)]"
                    >
                      <option value="true">已勾选</option>
                      <option value="false">未勾选</option>
                    </select>
                  ) : (targetCol.type === 'select' ||
                      targetCol.type === 'status' ||
                      targetCol.type === 'multi_select') &&
                    (targetCol.options?.length ?? 0) > 0 ? (
                    <select
                      value={f.value}
                      onChange={(e) =>
                        updateActiveView({
                          filters: (activeView.filters ?? []).map((x) =>
                            x.id === f.id ? { ...x, value: e.target.value } : x
                          ),
                        })
                      }
                      className="min-w-0 flex-1 rounded-md border border-[var(--border-subtle)] bg-[var(--bg-surface)] px-2 py-1 text-xs outline-none focus:border-[var(--accent)]"
                    >
                      <option value="">选择选项…</option>
                      {(targetCol.options ?? []).map((opt) => (
                        <option key={opt.id} value={opt.id}>
                          {opt.label}
                        </option>
                      ))}
                    </select>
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
                      className="selectable-text min-w-0 flex-1 rounded-md border border-[var(--border-subtle)] bg-[var(--bg-surface)] px-2 py-1 text-xs outline-none focus:border-[var(--accent)]"
                    />
                  ))}
                <button
                  type="button"
                  onClick={() =>
                    updateActiveView({
                      filters: (activeView.filters ?? []).filter((x) => x.id !== f.id),
                    })
                  }
                  className="rounded p-1 text-[var(--fg-muted)] hover:bg-red-500/10 hover:text-red-500"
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
            className="inline-flex items-center gap-1 rounded-md px-1.5 py-1 text-[11px] font-medium text-[var(--accent)] hover:bg-[var(--accent)]/10"
          >
            <Plus className="h-3.5 w-3.5" /> 添加筛选条件
          </button>
        </div>
      </AnchoredPopover>

      <AnchoredPopover
        open={openToolbarPanel === 'sort'}
        anchorEl={sortAnchorRef.current}
        onClose={() => setOpenToolbarPanel(null)}
        align="end"
        minWidth={330}
        className="w-[340px] p-3 text-xs"
      >
        <div className="mb-2 flex items-center justify-between">
          <span className="font-semibold text-[var(--fg-primary)]">排序规则</span>
          {sortCount > 0 && (
            <button
              type="button"
              onClick={() => updateActiveView({ sorts: [] })}
              className="text-[11px] text-[var(--fg-muted)] hover:text-red-500"
            >
              清空排序
            </button>
          )}
        </div>
        <div className="space-y-2">
          {(activeView.sorts ?? []).length === 0 && (
            <div className="py-2 text-[11px] text-[var(--fg-muted)]">暂无排序规则</div>
          )}
          {(activeView.sorts ?? []).map((s, idx) => (
            <div key={idx} className="flex items-center gap-1">
              <div className="flex flex-col">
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
                  className="rounded px-0.5 text-[var(--fg-muted)] hover:text-[var(--fg-primary)] disabled:opacity-25"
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
                  className="rounded px-0.5 text-[var(--fg-muted)] hover:text-[var(--fg-primary)] disabled:opacity-25"
                >
                  <ArrowDown className="h-2.5 w-2.5" />
                </button>
              </div>
              <select
                value={s.columnId}
                onChange={(e) =>
                  updateActiveView({
                    sorts: (activeView.sorts ?? []).map((x, i) =>
                      i === idx ? { ...x, columnId: e.target.value } : x
                    ),
                  })
                }
                className="min-w-0 flex-1 rounded-md border border-[var(--border-subtle)] bg-[var(--bg-surface)] px-2 py-1 text-xs outline-none focus:border-[var(--accent)]"
              >
                {bundle.schema.columns.map((c) => (
                  <option key={c.id} value={c.id}>
                    {c.name}
                  </option>
                ))}
              </select>
              <select
                value={s.direction}
                onChange={(e) =>
                  updateActiveView({
                    sorts: (activeView.sorts ?? []).map((x, i) =>
                      i === idx ? { ...x, direction: e.target.value as 'asc' | 'desc' } : x
                    ),
                  })
                }
                className="rounded-md border border-[var(--border-subtle)] bg-[var(--bg-surface)] px-2 py-1 text-xs outline-none focus:border-[var(--accent)]"
              >
                <option value="asc">升序</option>
                <option value="desc">降序</option>
              </select>
              <button
                type="button"
                onClick={() =>
                  updateActiveView({
                    sorts: (activeView.sorts ?? []).filter((_, i) => i !== idx),
                  })
                }
                className="rounded p-1 text-[var(--fg-muted)] hover:bg-red-500/10 hover:text-red-500"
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
            className="inline-flex items-center gap-1 rounded-md px-1.5 py-1 text-[11px] font-medium text-[var(--accent)] hover:bg-[var(--accent)]/10"
          >
            <Plus className="h-3.5 w-3.5" /> 添加排序规则
          </button>
        </div>
      </AnchoredPopover>

      {/* 视图管理菜单（重命名 / 左移右移 / 复制 / 删除） */}
      <AnchoredPopover
        open={openToolbarPanel === 'view-menu' && Boolean(menuView)}
        anchorEl={viewMenuAnchorRef.current}
        onClose={() => setOpenToolbarPanel(null)}
        minWidth={224}
        className="w-56 p-2.5 text-xs"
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
                className="selectable-text min-w-0 flex-1 rounded-md border border-[var(--border-subtle)] bg-[var(--bg-surface)] px-2 py-1 text-xs outline-none focus:border-[var(--accent)]"
              />
              <button
                type="button"
                onClick={() => {
                  handleRenameView(menuView.id, viewRenameDraft);
                  setOpenToolbarPanel(null);
                }}
                className="shrink-0 rounded-md bg-[var(--accent)] px-2 py-1 text-[11px] text-white"
              >
                保存
              </button>
            </div>
            <div className="flex items-center gap-1">
              <button
                type="button"
                onClick={() => handleMoveView(menuView.id, -1)}
                className="flex-1 rounded-md border border-[var(--border-subtle)] py-1 text-[11px] hover:bg-[var(--bg-hover)]"
              >
                ← 左移
              </button>
              <button
                type="button"
                onClick={() => handleMoveView(menuView.id, 1)}
                className="flex-1 rounded-md border border-[var(--border-subtle)] py-1 text-[11px] hover:bg-[var(--bg-hover)]"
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

      {/* 看板 / 画廊 视图设置浮层 */}
      <AnchoredPopover
        open={openToolbarPanel === 'view-settings'}
        anchorEl={viewSettingsAnchorRef.current}
        onClose={() => setOpenToolbarPanel(null)}
        align="end"
        minWidth={240}
        className="w-60 p-3 text-xs"
      >
        {activeView.type === 'calendar' ? (
          <div>
            <div className="mb-1 text-[11px] font-medium text-[var(--fg-muted)]">日期字段</div>
            <select
              value={calendarDateColumn?.id ?? ''}
              onChange={(e) => updateActiveView({ dateColumnId: e.target.value })}
              className="w-full rounded-md border border-[var(--border-subtle)] bg-[var(--bg-surface)] px-2 py-1.5 text-xs outline-none focus:border-[var(--accent)]"
            >
              {dateColumns.map((col) => (
                <option key={col.id} value={col.id}>
                  {col.name}
                </option>
              ))}
            </select>
          </div>
        ) : activeView.type === 'kanban' ? (
          <div className="space-y-3">
            <div>
              <div className="mb-1 text-[11px] font-medium text-[var(--fg-muted)]">分组依据</div>
              {groupableColumns.length === 0 ? (
                <div className="text-[11px] text-[var(--fg-muted)]">
                  请先添加单选或状态列
                </div>
              ) : (
                <select
                  value={kanbanGroupColumn?.id ?? ''}
                  onChange={(e) => updateActiveView({ groupByColumnId: e.target.value })}
                  className="w-full rounded-md border border-[var(--border-subtle)] bg-[var(--bg-surface)] px-2 py-1.5 text-xs outline-none focus:border-[var(--accent)]"
                >
                  {groupableColumns.map((col) => (
                    <option key={col.id} value={col.id}>
                      {col.name}
                    </option>
                  ))}
                </select>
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
              <div className="mb-1 text-[11px] font-medium text-[var(--fg-muted)]">封面来源</div>
              <select
                value={activeView.galleryCoverColumnId ?? '__none__'}
                onChange={(e) =>
                  updateActiveView({
                    galleryCoverColumnId:
                      e.target.value === '__none__' ? '' : e.target.value,
                  })
                }
                className="w-full rounded-md border border-[var(--border-subtle)] bg-[var(--bg-surface)] px-2 py-1.5 text-xs outline-none focus:border-[var(--accent)]"
              >
                <option value="__none__">无封面</option>
                {attachmentColumns.map((col) => (
                  <option key={col.id} value={col.id}>
                    {col.name}
                  </option>
                ))}
              </select>
            </div>
            <div>
              <div className="mb-1 text-[11px] font-medium text-[var(--fg-muted)]">封面填充</div>
              <div className="grid grid-cols-2 gap-1 rounded-md bg-[var(--bg-app)] p-0.5">
                {([
                  { id: 'cover', label: '裁切填满' },
                  { id: 'contain', label: '完整显示' },
                ] as const).map((opt) => (
                  <button
                    key={opt.id}
                    type="button"
                    onClick={() => updateActiveView({ galleryCoverFit: opt.id })}
                    className={`rounded py-1 text-[11px] ${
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
              <div className="mb-1 text-[11px] font-medium text-[var(--fg-muted)]">卡片尺寸</div>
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
                    className={`rounded py-1 text-[11px] ${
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
        align="end"
        minWidth={240}
        className="w-60 p-2.5 text-xs"
      >
        <div className="mb-2 font-semibold text-[var(--fg-primary)]">显示字段</div>
        <div className="sedge-scroll max-h-64 space-y-0.5 overflow-y-auto">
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
                className="flex w-full items-center gap-2 rounded-md px-2 py-1.5 text-left transition-colors hover:bg-[var(--bg-hover)] disabled:opacity-60"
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
          <button
            type="button"
            onClick={() => setOpenToolbarPanel('add-column')}
            className="mt-2 flex w-full items-center gap-1.5 border-t border-[var(--border-subtle)] px-2 pt-2 text-[var(--accent)] hover:opacity-80"
          >
            <Plus className="h-3.5 w-3.5" /> 新增字段列
          </button>
        )}
      </AnchoredPopover>

      <AnchoredPopover
        open={openToolbarPanel === 'add-column'}
        anchorEl={addColAnchorRef.current ?? fieldsAnchorRef.current}
        onClose={() => {
          setNewColName('');
          setOpenToolbarPanel(null);
        }}
        align="end"
        minWidth={260}
        className="w-64 p-3 text-xs"
      >
        <div className="mb-2 font-semibold text-[var(--fg-primary)]">新增字段列</div>
        <div className="space-y-2">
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
            className="selectable-text w-full rounded-md border border-[var(--border-subtle)] bg-[var(--bg-surface)] px-2.5 py-1.5 text-xs outline-none focus:border-[var(--accent)]"
          />
          <select
            value={newColType}
            onChange={(e) => setNewColType(e.target.value as DatabaseColumnType)}
            className="w-full rounded-md border border-[var(--border-subtle)] bg-[var(--bg-surface)] px-2 py-1.5 text-xs outline-none focus:border-[var(--accent)]"
          >
            {(Object.keys(COLUMN_TYPE_LABELS) as DatabaseColumnType[])
              .filter((t) => t !== 'title')
              .map((t) => (
                <option key={t} value={t}>
                  {COLUMN_TYPE_LABELS[t]}
                </option>
              ))}
          </select>
          <div className="flex justify-end gap-1.5 pt-1">
            <button
              type="button"
              onClick={() => {
                setNewColName('');
                setOpenToolbarPanel(null);
              }}
              className="rounded-md border border-[var(--border-subtle)] px-2.5 py-1 text-[var(--fg-secondary)] hover:bg-[var(--bg-hover)]"
            >
              取消
            </button>
            <button
              type="button"
              onClick={handleAddColumn}
              className="rounded-md bg-[var(--accent)] px-3 py-1 font-medium text-white hover:opacity-90"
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
        minWidth={240}
        className="w-60 p-3 text-xs"
      >
        <div className="mb-2 font-semibold text-[var(--fg-primary)]">新建视图</div>
        <div className="space-y-2">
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
            className="selectable-text w-full rounded-md border border-[var(--border-subtle)] bg-[var(--bg-surface)] px-2.5 py-1.5 text-xs outline-none focus:border-[var(--accent)]"
          />
          <div className="grid grid-cols-5 gap-1">
            {(
              [
                { id: 'table', label: '表格', Icon: Table2 },
                { id: 'kanban', label: '看板', Icon: Kanban },
                { id: 'gallery', label: '画廊', Icon: LayoutGrid },
                { id: 'calendar', label: '日历', Icon: Calendar },
                { id: 'list', label: '清单', Icon: List },
              ] as const
            ).map(({ id, label, Icon }) => (
              <button
                key={id}
                type="button"
                onClick={() => setNewViewType(id)}
                className={`flex flex-col items-center gap-1 rounded-md border py-1.5 text-[11px] transition-colors ${
                  newViewType === id
                    ? 'border-[var(--accent)] bg-[var(--accent)]/10 text-[var(--accent)]'
                    : 'border-[var(--border-subtle)] text-[var(--fg-secondary)] hover:bg-[var(--bg-hover)]'
                }`}
              >
                <Icon className="h-3.5 w-3.5" />
                {label}
              </button>
            ))}
          </div>
          <div className="flex justify-end gap-1.5 pt-1">
            <button
              type="button"
              onClick={() => {
                setNewViewName('');
                setOpenToolbarPanel(null);
              }}
              className="rounded-md border border-[var(--border-subtle)] px-2.5 py-1 text-[var(--fg-secondary)] hover:bg-[var(--bg-hover)]"
            >
              取消
            </button>
            <button
              type="button"
              onClick={handleAddView}
              className="rounded-md bg-[var(--accent)] px-3 py-1 font-medium text-white hover:opacity-90"
            >
              创建
            </button>
          </div>
        </div>
      </AnchoredPopover>

      <AnchoredPopover
        open={openToolbarPanel === 'more'}
        anchorEl={moreAnchorRef.current}
        onClose={() => setOpenToolbarPanel(null)}
        align="end"
        minWidth={184}
        className="w-48 p-1.5 text-xs"
      >
        {!readOnlyReason && (
          <>
            <button
              type="button"
              disabled={undoStackRef.current.length === 0}
              onClick={() => {
                handleUndo();
                setOpenToolbarPanel(null);
              }}
              className="flex w-full items-center gap-2 rounded-md px-2.5 py-1.5 text-left text-[var(--fg-primary)] hover:bg-[var(--bg-hover)] disabled:opacity-40"
            >
              <Undo2 className="h-3.5 w-3.5 text-[var(--sidebar-icon)]" />
              <span className="flex-1">撤销</span>
              <span className="text-[10.5px] text-[var(--fg-muted)]">Ctrl+Z</span>
            </button>
            <button
              type="button"
              disabled={redoStackRef.current.length === 0}
              onClick={() => {
                handleRedo();
                setOpenToolbarPanel(null);
              }}
              className="flex w-full items-center gap-2 rounded-md px-2.5 py-1.5 text-left text-[var(--fg-primary)] hover:bg-[var(--bg-hover)] disabled:opacity-40"
            >
              <Redo2 className="h-3.5 w-3.5 text-[var(--sidebar-icon)]" />
              <span className="flex-1">重做</span>
              <span className="text-[10.5px] text-[var(--fg-muted)]">Ctrl+Y</span>
            </button>
            <div className="my-1 border-t border-[var(--border-subtle)]" />
          </>
        )}
        {activeView.type === 'table' && (
          <button
            type="button"
            onClick={() => {
              updateActiveView({ wrapCells: !activeView.wrapCells });
              setOpenToolbarPanel(null);
            }}
            className="flex w-full items-center gap-2 rounded-md px-2.5 py-1.5 text-left text-[var(--fg-primary)] hover:bg-[var(--bg-hover)]"
          >
            <WrapText className="h-3.5 w-3.5 text-[var(--sidebar-icon)]" />
            <span className="flex-1">单元格换行</span>
            {activeView.wrapCells && <Check className="h-3.5 w-3.5 text-[var(--accent)]" />}
          </button>
        )}
        <button
          type="button"
          onClick={() => void handleExportCsvAction()}
          className="flex w-full items-center gap-2 rounded-md px-2.5 py-1.5 text-left text-[var(--fg-primary)] hover:bg-[var(--bg-hover)]"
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
            className="flex w-full items-center gap-2 rounded-md px-2.5 py-1.5 text-left text-[var(--fg-primary)] hover:bg-[var(--bg-hover)]"
          >
            <Upload className="h-3.5 w-3.5 text-[var(--sidebar-icon)]" />
            <span>导入 CSV</span>
          </button>
        )}
      </AnchoredPopover>

      {/* ———— 表头列设置浮层（Portal 防裁剪 + 点击外部关闭） ———— */}
      <AnchoredPopover
        open={Boolean(activeMenuColumn && !readOnlyReason)}
        anchorEl={activeMenuColumn ? headerRefs.current.get(activeMenuColumn.id) ?? null : null}
        anchorRect={columnMenuAnchorRect}
        onClose={() => {
          setColumnMenuId(null);
          setColumnMenuAnchorRect(null);
        }}
        minWidth={248}
        className="w-64 p-2.5 text-xs"
      >
        {activeMenuColumn && (
          <div>
            <label className="block text-[11px] text-[var(--fg-muted)]">字段名称</label>
            <div className="mt-1 flex items-center gap-1">
              <input
                type="text"
                value={colRenameDraft}
                onChange={(e) => setColRenameDraft(e.target.value)}
                onKeyDown={(e) => {
                  if (e.nativeEvent.isComposing || e.keyCode === 229) return;
                  if (e.key === 'Enter') {
                    handleRenameColumn(activeMenuColumn.id, colRenameDraft);
                  }
                }}
                className="selectable-text min-w-0 flex-1 rounded-md border border-[var(--border-subtle)] bg-[var(--bg-surface)] px-2 py-1 text-xs outline-none focus:border-[var(--accent)]"
              />
              <button
                type="button"
                onClick={() => handleRenameColumn(activeMenuColumn.id, colRenameDraft)}
                className="shrink-0 rounded-md bg-[var(--accent)] px-2 py-1 text-[11px] text-white"
              >
                保存
              </button>
            </div>

            {activeMenuColumn.type !== 'title' && (
              <>
                <label className="mt-2 block text-[11px] text-[var(--fg-muted)]">字段类型</label>
                <select
                  value={activeMenuColumn.type}
                  onChange={(e) =>
                    handleChangeColumnType(activeMenuColumn.id, e.target.value as DatabaseColumnType)
                  }
                  className="mt-1 w-full rounded-md border border-[var(--border-subtle)] bg-[var(--bg-surface)] px-2 py-1 text-xs outline-none focus:border-[var(--accent)]"
                >
                  {(Object.keys(COLUMN_TYPE_LABELS) as DatabaseColumnType[])
                    .filter((t) => t !== 'title')
                    .map((t) => (
                      <option key={t} value={t}>
                        {COLUMN_TYPE_LABELS[t]}
                      </option>
                    ))}
                </select>
              </>
            )}

            {activeMenuColumn.type === 'number' && (
              <>
                <label className="mt-2 block text-[11px] text-[var(--fg-muted)]">数值格式</label>
                <select
                  value={activeMenuColumn.numberFormat ?? 'plain'}
                  onChange={(e) =>
                    mutateBundle((r) =>
                      r.updateSchema((s) => ({
                        ...s,
                        columns: s.columns.map((c) =>
                          c.id === activeMenuColumn.id
                            ? { ...c, numberFormat: e.target.value as NumberFormatType }
                            : c
                        ),
                      }))
                    )
                  }
                  className="mt-1 w-full rounded-md border border-[var(--border-subtle)] bg-[var(--bg-surface)] px-2 py-1 text-xs outline-none focus:border-[var(--accent)]"
                >
                  <option value="plain">纯数字</option>
                  <option value="comma">千分位 (1,234)</option>
                  <option value="cny">人民币 (¥)</option>
                  <option value="usd">美元 ($)</option>
                  <option value="percent">百分比 (%)</option>
                </select>
              </>
            )}

            <div className="mt-2 space-y-0.5 border-t border-[var(--border-subtle)] pt-2">
              <button
                type="button"
                onClick={() => handleQuickSortColumn(activeMenuColumn.id, 'asc')}
                className="flex w-full items-center gap-2 rounded-md px-2 py-1 text-left hover:bg-[var(--bg-hover)]"
              >
                <ArrowUpAZ className="h-3.5 w-3.5 text-[var(--sidebar-icon)]" /> 升序排列
              </button>
              <button
                type="button"
                onClick={() => handleQuickSortColumn(activeMenuColumn.id, 'desc')}
                className="flex w-full items-center gap-2 rounded-md px-2 py-1 text-left hover:bg-[var(--bg-hover)]"
              >
                <ArrowDownAZ className="h-3.5 w-3.5 text-[var(--sidebar-icon)]" /> 降序排列
              </button>
              {activeMenuColumn.type !== 'title' && (
                <button
                  type="button"
                  onClick={() => {
                    const prev = activeView.hiddenColumnIds ?? [];
                    if (!prev.includes(activeMenuColumn.id)) {
                      updateActiveView({ hiddenColumnIds: [...prev, activeMenuColumn.id] });
                    }
                    setColumnMenuId(null);
                  }}
                  className="flex w-full items-center gap-2 rounded-md px-2 py-1 text-left hover:bg-[var(--bg-hover)]"
                >
                  <EyeOff className="h-3.5 w-3.5 text-[var(--sidebar-icon)]" /> 隐藏此列
                </button>
              )}
              <button
                type="button"
                onClick={() => handleDuplicateColumn(activeMenuColumn.id)}
                className="flex w-full items-center gap-2 rounded-md px-2 py-1 text-left hover:bg-[var(--bg-hover)]"
              >
                <Copy className="h-3.5 w-3.5 text-[var(--sidebar-icon)]" /> 复制此列
              </button>
            </div>

            {(activeMenuColumn.type === 'select' ||
              activeMenuColumn.type === 'multi_select' ||
              activeMenuColumn.type === 'status') && (
              <div className="mt-2 border-t border-[var(--border-subtle)] pt-2">
                <div className="mb-1 text-[11px] text-[var(--fg-muted)]">选项管理</div>
                <div className="sedge-scroll max-h-32 space-y-1 overflow-y-auto">
                  {(activeMenuColumn.options ?? []).map((opt) => (
                    <div key={opt.id} className="flex items-center gap-1">
                      <button
                        type="button"
                        title="点击切换颜色"
                        onClick={() => {
                          const idx = PILL_COLORS.indexOf(opt.color);
                          const nextColor = PILL_COLORS[(idx + 1) % PILL_COLORS.length]!;
                          handleRecolorOption(activeMenuColumn.id, opt.id, nextColor);
                        }}
                        className={`h-3.5 w-3.5 shrink-0 rounded-full ${PILL_DOT_CLASSES[opt.color]}`}
                      />
                      <input
                        type="text"
                        defaultValue={opt.label}
                        onBlur={(e) => {
                          const next = e.target.value.trim();
                          if (next && next !== opt.label) {
                            handleRenameOption(activeMenuColumn.id, opt.id, next);
                          }
                        }}
                        className="selectable-text min-w-0 flex-1 rounded px-1 py-0.5 text-[11px] outline-none hover:bg-[var(--bg-hover)] focus:bg-[var(--bg-surface)] focus:ring-1 focus:ring-[var(--accent)]"
                      />
                      <button
                        type="button"
                        onClick={() => handleDeleteOption(activeMenuColumn.id, opt.id)}
                        className="rounded p-0.5 text-[var(--fg-muted)] hover:bg-red-500/10 hover:text-red-500"
                        title="删除选项"
                      >
                        <Trash2 className="h-3 w-3" />
                      </button>
                    </div>
                  ))}
                </div>
                <div className="mt-1.5 flex items-center gap-1">
                  <input
                    type="text"
                    value={colNewOptionLabel}
                    onChange={(e) => setColNewOptionLabel(e.target.value)}
                    onKeyDown={(e) => {
                      if (e.nativeEvent.isComposing || e.keyCode === 229) return;
                      if (e.key === 'Enter') {
                        handleCreateOption(activeMenuColumn.id, colNewOptionLabel);
                      }
                    }}
                    placeholder="新增选项…"
                    className="selectable-text min-w-0 flex-1 rounded-md border border-[var(--border-subtle)] bg-[var(--bg-surface)] px-2 py-1 text-[11px] outline-none focus:border-[var(--accent)]"
                  />
                  <button
                    type="button"
                    onClick={() => handleCreateOption(activeMenuColumn.id, colNewOptionLabel)}
                    className="shrink-0 rounded-md border border-[var(--border-subtle)] px-2 py-1 text-[11px] hover:bg-[var(--bg-hover)]"
                  >
                    添加
                  </button>
                </div>
              </div>
            )}

            <div className="mt-2 flex items-center gap-1 border-t border-[var(--border-subtle)] pt-2">
              <button
                type="button"
                onClick={() => handleMoveColumn(activeMenuColumn.id, -1)}
                className="flex-1 rounded-md border border-[var(--border-subtle)] py-1 text-[11px] hover:bg-[var(--bg-hover)]"
              >
                ← 左移
              </button>
              <button
                type="button"
                onClick={() => handleMoveColumn(activeMenuColumn.id, 1)}
                className="flex-1 rounded-md border border-[var(--border-subtle)] py-1 text-[11px] hover:bg-[var(--bg-hover)]"
              >
                右移 →
              </button>
            </div>

            {activeMenuColumn.type !== 'title' && (
              <button
                type="button"
                onClick={() => handleDeleteColumn(activeMenuColumn.id)}
                className="mt-1.5 flex w-full items-center justify-center gap-1 rounded-md border border-red-500/30 py-1 text-[11px] text-red-500 hover:bg-red-500/10"
              >
                <Trash2 className="h-3 w-3" /> 删除字段列
              </button>
            )}
          </div>
        )}
      </AnchoredPopover>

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
            {/* 固定表头 */}
            <div className="sticky top-0 z-10 flex border-b border-[var(--border-subtle)] bg-[var(--bg-app)] text-xs">
              {/* 左侧全选/行操作表头 */}
              <div className="sticky left-0 z-20 flex w-9 shrink-0 items-center justify-center border-r border-[var(--border-subtle)] bg-[var(--bg-app)]">
                {!readOnlyReason && (
                  <button
                    type="button"
                    aria-label="全选"
                    onClick={toggleSelectAll}
                    className={`flex h-3.5 w-3.5 items-center justify-center rounded border transition-colors ${
                      allVisibleSelected
                        ? 'border-[var(--accent)] bg-[var(--accent)] text-white'
                        : 'border-[var(--border-default)] bg-[var(--bg-surface)] hover:border-[var(--accent)]'
                    }`}
                  >
                    {allVisibleSelected && <Check className="h-2.5 w-2.5 stroke-[3]" />}
                  </button>
                )}
              </div>

              {table.getHeaderGroups()[0]?.headers.map((header, idx) => (
                <div
                  key={header.id}
                  style={{ width: `${header.getSize()}px` }}
                  className={`shrink-0 border-r border-[var(--border-subtle)] px-2.5 py-1.5 ${
                    idx === 0
                      ? 'sticky left-9 z-20 bg-[var(--bg-app)] shadow-[2px_0_6px_-2px_rgba(0,0,0,0.06)]'
                      : ''
                  }`}
                >
                  {flexRender(header.column.columnDef.header, header.getContext())}
                </div>
              ))}

              {!readOnlyReason && (
                <button
                  ref={addColAnchorRef}
                  type="button"
                  title="新增字段列"
                  onClick={() =>
                    setOpenToolbarPanel((p) => (p === 'add-column' ? null : 'add-column'))
                  }
                  className="flex w-9 shrink-0 items-center justify-center text-[var(--sidebar-icon)] hover:bg-[var(--bg-hover)]"
                >
                  <Plus className="h-3.5 w-3.5" />
                </button>
              )}
            </div>

            {/* 虚拟化数据行 */}
            <div style={{ height: `${rowVirtualizer.getTotalSize()}px`, position: 'relative' }}>
              {rowVirtualizer.getVirtualItems().map((vRow) => {
                const row = rows[vRow.index]!;
                const isSelected = selectedRowIds.has(row.original.id);
                return (
                  <div
                    key={row.id}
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
                      height: `${vRow.size}px`,
                      transform: `translateY(${vRow.start}px)`,
                    }}
                    className={`group/row flex items-center border-b border-[var(--border-subtle)] transition-colors ${
                      isSelected ? 'bg-[var(--accent)]/6' : 'hover:bg-[var(--bg-muted)]/35'
                    }`}
                  >
                    {/* 左侧行选择 & 菜单 */}
                    <div
                      className={`sticky left-0 z-[6] flex h-full w-9 shrink-0 items-center justify-center border-r border-[var(--border-subtle)] ${
                        isSelected
                          ? 'bg-[var(--accent)]/8'
                          : 'bg-[var(--bg-surface)] group-hover/row:bg-[var(--bg-muted)]/35'
                      }`}
                    >
                      {!readOnlyReason && (
                        <button
                          type="button"
                          aria-label="选择行"
                          onClick={(e) => toggleRowSelection(row.original.id, vRow.index, e.shiftKey)}
                          className={`flex h-3.5 w-3.5 items-center justify-center rounded border transition-opacity ${
                            isSelected
                              ? 'border-[var(--accent)] bg-[var(--accent)] text-white opacity-100'
                              : 'border-[var(--border-default)] bg-[var(--bg-surface)] opacity-0 group-hover/row:opacity-100 hover:border-[var(--accent)]'
                          }`}
                        >
                          {isSelected && <Check className="h-2.5 w-2.5 stroke-[3]" />}
                        </button>
                      )}
                    </div>

                    {row.getVisibleCells().map((cell, idx) => {
                      const isActive =
                        activeCell?.rowIndex === vRow.index && activeCell?.colIndex === idx;
                      return (
                        <div
                          key={cell.id}
                          data-row-index={vRow.index}
                          data-col-index={idx}
                          onMouseDown={() => setActiveCell({ rowIndex: vRow.index, colIndex: idx })}
                          style={{ width: `${cell.column.getSize()}px` }}
                          className={`flex h-full shrink-0 items-center border-r border-[var(--border-subtle)] px-2 ${
                            idx === 0
                              ? `sticky left-9 z-[5] shadow-[2px_0_6px_-2px_rgba(0,0,0,0.06)] ${
                                  isSelected
                                    ? 'bg-[var(--accent)]/8'
                                    : 'bg-[var(--bg-surface)] group-hover/row:bg-[var(--bg-muted)]/35'
                                }`
                              : ''
                          } ${isActive ? 'ring-1 ring-inset ring-[var(--accent)]/60' : ''}`}
                        >
                          <div className="w-full overflow-hidden">
                            {flexRender(cell.column.columnDef.cell, cell.getContext())}
                          </div>
                        </div>
                      );
                    })}
                  </div>
                );
              })}
            </div>

            {/* 空状态引导 */}
            {rows.length === 0 && (
              <div className="flex flex-col items-center justify-center gap-2 border-b border-[var(--border-subtle)] py-10 text-xs text-[var(--fg-muted)]">
                <span>
                  {quickSearch || filterCount > 0 ? '没有找到符合条件的记录' : '暂无记录'}
                </span>
                <div className="flex items-center gap-2">
                  {(quickSearch || filterCount > 0) && (
                    <button
                      type="button"
                      onClick={() => {
                        setQuickSearch('');
                        setSearchExpanded(false);
                        if (filterCount > 0) updateActiveView({ filters: [] });
                      }}
                      className="rounded-md border border-[var(--border-subtle)] px-2.5 py-1 text-[11px] text-[var(--fg-primary)] hover:bg-[var(--bg-hover)]"
                    >
                      清空筛选与搜索
                    </button>
                  )}
                  {!readOnlyReason && (
                    <button
                      type="button"
                      onClick={() => handleAddRecord(undefined, true)}
                      className="rounded-md bg-[var(--accent)] px-2.5 py-1 text-[11px] font-medium text-white hover:opacity-90"
                    >
                      新增记录
                    </button>
                  )}
                </div>
              </div>
            )}

            {/* 行尾快捷新建行 */}
            {!readOnlyReason && (
              <button
                type="button"
                onClick={() => handleAddRecord(undefined, true)}
                className="flex h-9 w-full items-center gap-1.5 border-b border-[var(--border-subtle)] px-3 text-xs text-[var(--fg-muted)] transition-colors hover:bg-[var(--bg-hover)] hover:text-[var(--fg-primary)]"
              >
                <Plus className="h-3.5 w-3.5 text-[var(--sidebar-icon)]" />
                <span>新建</span>
              </button>
            )}

            {/* 底部统计与全列聚合行 */}
            <div className="sticky bottom-0 z-10 flex border-t border-[var(--border-subtle)] bg-[var(--bg-app)]/95 text-[11px] text-[var(--fg-muted)]">
              <div className="w-9 shrink-0 border-r border-[var(--border-subtle)]" />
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
                      <select
                        value={col.aggregation ?? (col.type === 'number' ? 'sum' : 'none')}
                        onChange={(e) =>
                          mutateBundle((r) =>
                            r.updateSchema((s) => ({
                              ...s,
                              columns: s.columns.map((c) =>
                                c.id === col.id
                                  ? { ...c, aggregation: e.target.value as AggregationType }
                                  : c
                              ),
                            }))
                          )
                        }
                        className={`cursor-pointer bg-transparent text-[10.5px] outline-none ${
                          col.aggregation && col.aggregation !== 'none'
                            ? 'opacity-70 hover:opacity-100'
                            : 'opacity-0 group-hover/agg:opacity-70 hover:opacity-100'
                        }`}
                      >
                        {aggOptions.map((o) => (
                          <option key={o.value} value={o.value}>
                            {o.label}
                          </option>
                        ))}
                      </select>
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
        <div className="absolute bottom-11 left-1/2 z-30 flex -translate-x-1/2 items-center gap-2 rounded-xl border border-[var(--border-default)] bg-[var(--bg-elevated)] px-3 py-1.5 text-xs shadow-xl">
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
                className="w-44 p-1.5"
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
                    <span className={`inline-flex rounded border px-1.5 py-0.5 text-[11px] ${PILL_COLOR_CLASSES[opt.color]}`}>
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
            className="z-[90] w-44 rounded-xl border border-[var(--border-default)] bg-[var(--bg-elevated)] p-1.5 text-xs shadow-xl"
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
        <div className="fixed inset-0 z-50 flex items-center justify-center bg-black/40 p-4 backdrop-blur-xs">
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
                    className="rounded-lg bg-[var(--accent)] px-4 py-1.5 text-xs font-medium text-white hover:opacity-90"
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
                      className="rounded-lg bg-[var(--accent)] px-4 py-1.5 text-xs font-medium text-white hover:opacity-90"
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
