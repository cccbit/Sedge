import React, { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import {
  DndContext,
  PointerSensor,
  useDraggable,
  useDroppable,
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
  AlertCircle,
  ArrowUpDown,
  Columns3,
  Download,
  ExternalLink,
  Eye,
  EyeOff,
  FileSpreadsheet,
  Filter,
  Kanban,
  LayoutGrid,
  Link2,
  Lock,
  Paperclip,
  Plus,
  Redo2,
  Search,
  Table2,
  Trash2,
  Undo2,
  Upload,
  X,
} from 'lucide-react';
import { computeAssetRelativePath, extractAssetSubPathFromRef } from '@sedge/core';
import {
  importCsvIntoDatabase,
  inferColumnsFromCsv,
  parseCsv,
  serializeCsv,
} from './csv';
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
  PillColorToken,
  SortRule,
} from './types';
import { createUlid } from './ulid';

export interface DatabaseDocSuggestion {
  readonly relativePath: string;
  readonly title: string;
  readonly contentKind?: string;
}

export interface DatabaseEditorProps {
  readonly relativePath: string;
  readonly rawContent: string;
  readonly contentRevision: number;
  readonly colorScheme: 'light' | 'dark';
  readonly linkSuggestions?: readonly DatabaseDocSuggestion[];
  readonly onChange: (nextJson: string) => void;
  readonly onOpenLink?: (targetPath: string) => void;
  readonly resolveAssetUrl?: (assetSubPath: string) => Promise<string | null>;
  readonly onOpenAssetPicker?: (
    onSelect: (assetSubPath: string, fileName: string) => void
  ) => void;
}

import { PILL_COLORS, GalleryCoverImage, KanbanDraggableCard, KanbanDroppableColumn } from './DatabaseCards';

interface DatabaseTableMeta {
  readonly relativePath: string;
  readonly disabled: boolean;
  readonly validDocPathSet: ReadonlySet<string>;
  readonly linkSuggestions: readonly DatabaseDocSuggestion[];
  readonly onCellChange: (recordId: string, colId: string, value: CellValue) => void;
  readonly onOpenDetail: (recordId: string) => void;
  readonly onOpenLink?: (targetPath: string) => void;
  readonly onOpenAssetPicker?: (
    onSelect: (assetSubPath: string, fileName: string) => void
  ) => void;
}

interface DatabaseCellProps {
  readonly record: DatabaseRecord;
  readonly col: DatabaseColumn;
  readonly meta: DatabaseTableMeta;
  readonly inDrawer?: boolean;
}

/**
 * 顶层稳定单元格编辑组件：
 * 严禁在组件内部动态定义并传入 TanStack Table 的 flexRender，
 * 否则每次按键更新 bundle 都会导致单元格卸载重挂载、输入框失焦及中文输入法中断。
 */
const DatabaseCell: React.FC<DatabaseCellProps> = ({ record, col, meta, inDrawer = false }) => {
  const val = record.values[col.id];
  const { disabled, validDocPathSet, linkSuggestions, relativePath, onCellChange, onOpenDetail, onOpenLink, onOpenAssetPicker } = meta;

  if (col.type === 'checkbox') {
    return (
      <div className="flex h-8 items-center">
        <input
          type="checkbox"
          disabled={disabled}
          checked={Boolean(val)}
          onChange={(e) => onCellChange(record.id, col.id, e.target.checked)}
          className="h-4 w-4 cursor-pointer rounded accent-[var(--accent)]"
        />
      </div>
    );
  }

  if (col.type === 'number') {
    return (
      <input
        type="number"
        disabled={disabled}
        value={typeof val === 'number' ? val : ''}
        placeholder="—"
        onChange={(e) => {
          const raw = e.target.value;
          onCellChange(record.id, col.id, raw === '' ? null : Number(raw));
        }}
        className="selectable-text h-8 w-full rounded px-1.5 bg-transparent text-right font-mono text-xs text-[var(--fg-primary)] outline-none hover:bg-[var(--bg-muted)]/40 focus:bg-[var(--bg-app)] focus:ring-1 focus:ring-[var(--accent)]"
      />
    );
  }

  if (col.type === 'date') {
    return (
      <input
        type="date"
        disabled={disabled}
        value={typeof val === 'string' ? val : ''}
        onChange={(e) => onCellChange(record.id, col.id, e.target.value)}
        className="h-8 w-full rounded px-1.5 bg-transparent text-xs text-[var(--fg-primary)] outline-none hover:bg-[var(--bg-muted)]/40 focus:bg-[var(--bg-app)] focus:ring-1 focus:ring-[var(--accent)]"
      />
    );
  }

  if (col.type === 'select' || col.type === 'status') {
    const options = col.options ?? [];
    const currentOpt = options.find((o) => o.id === val);
    return (
      <select
        disabled={disabled}
        value={typeof val === 'string' ? val : ''}
        onChange={(e) => onCellChange(record.id, col.id, e.target.value)}
        className={`max-w-full cursor-pointer rounded-md border px-2 py-1 text-xs outline-none focus:ring-1 focus:ring-[var(--accent)] ${
          currentOpt
            ? PILL_COLOR_CLASSES[currentOpt.color]
            : 'border-transparent bg-transparent text-[var(--fg-muted)] hover:bg-[var(--bg-muted)]/50'
        }`}
      >
        <option value="">未设置</option>
        {options.map((o) => (
          <option key={o.id} value={o.id}>
            {o.label}
          </option>
        ))}
      </select>
    );
  }

  if (col.type === 'multi_select') {
    const selected = Array.isArray(val) ? val : [];
    const options = col.options ?? [];
    return (
      <div className="flex flex-wrap items-center gap-1 py-0.5">
        {selected.map((optId) => {
          const opt = options.find((o) => o.id === optId);
          return (
            <span
              key={optId}
              className={`inline-flex items-center gap-1 rounded-md border px-1.5 py-0.5 text-[11px] ${
                PILL_COLOR_CLASSES[opt?.color ?? 'slate']
              }`}
            >
              {opt?.label ?? optId}
              {!disabled && (
                <button
                  type="button"
                  onClick={() =>
                    onCellChange(
                      record.id,
                      col.id,
                      selected.filter((x) => x !== optId)
                    )
                  }
                >
                  ×
                </button>
              )}
            </span>
          );
        })}
        {!disabled && options.length > 0 && (
          <select
            value=""
            onChange={(e) => {
              if (!e.target.value || selected.includes(e.target.value)) return;
              onCellChange(record.id, col.id, [...selected, e.target.value]);
            }}
            className="w-5 cursor-pointer bg-transparent text-xs text-[var(--fg-muted)] outline-none"
          >
            <option value="">+</option>
            {options
              .filter((o) => !selected.includes(o.id))
              .map((o) => (
                <option key={o.id} value={o.id}>
                  {o.label}
                </option>
              ))}
          </select>
        )}
      </div>
    );
  }

  if (col.type === 'relation') {
    const refs = Array.isArray(val) ? val : typeof val === 'string' && val ? [val] : [];
    return (
      <div className="flex flex-wrap items-center gap-1">
        {refs.map((targetPath) => {
          const exists = validDocPathSet.size === 0 || validDocPathSet.has(targetPath);
          const matched = linkSuggestions.find((s) => s.relativePath === targetPath);
          return exists ? (
            <button
              key={targetPath}
              type="button"
              onClick={() => onOpenLink?.(targetPath)}
              className="inline-flex items-center gap-1 rounded-md border border-blue-500/25 bg-blue-500/10 px-1.5 py-0.5 text-[11px] text-blue-600 dark:text-blue-300 hover:underline"
            >
              <Link2 className="h-2.5 w-2.5" />
              {matched?.title ?? targetPath.split('/').pop()}
            </button>
          ) : (
            <span
              key={targetPath}
              title={`目标文档已不存在：${targetPath}`}
              className="inline-flex items-center gap-1 rounded-md border border-amber-500/30 bg-amber-500/10 px-1.5 py-0.5 text-[11px] text-amber-600 dark:text-amber-400"
            >
              <AlertCircle className="h-2.5 w-2.5" />
              已失效引用
            </span>
          );
        })}
        {!disabled && (
          <button
            type="button"
            onClick={() => onOpenDetail(record.id)}
            className="rounded px-1 text-[11px] text-[var(--fg-muted)] hover:bg-[var(--bg-muted)]"
          >
            +关联
          </button>
        )}
      </div>
    );
  }

  if (col.type === 'attachment') {
    const items = Array.isArray(val) ? val : [];
    return (
      <div className="flex h-8 items-center gap-1 text-xs text-[var(--fg-secondary)]">
        <Paperclip className="h-3 w-3 text-[var(--fg-muted)]" />
        <span>{items.length > 0 ? `${items.length} 个附件` : '—'}</span>
        {!disabled && onOpenAssetPicker && (
          <button
            type="button"
            onClick={() =>
              onOpenAssetPicker((subPath) => {
                const relRef = computeAssetRelativePath(relativePath, subPath);
                onCellChange(record.id, col.id, [...items, relRef]);
              })
            }
            className="ml-auto rounded px-1 text-[11px] text-[var(--accent)] hover:bg-[var(--bg-muted)]"
          >
            +
          </button>
        )}
      </div>
    );
  }

  if (col.type === 'url') {
    const str = typeof val === 'string' ? val : '';
    return (
      <div className="flex items-center gap-1">
        <input
          type="text"
          disabled={disabled}
          value={str}
          placeholder="https://..."
          onChange={(e) => onCellChange(record.id, col.id, e.target.value)}
          className="selectable-text h-8 min-w-0 flex-1 rounded px-1.5 bg-transparent text-xs text-[var(--accent)] outline-none hover:bg-[var(--bg-muted)]/40 focus:bg-[var(--bg-app)] focus:ring-1 focus:ring-[var(--accent)]"
        />
        {/^https?:\/\//i.test(str.trim()) && (
          <a
            href={str.trim()}
            target="_blank"
            rel="noopener noreferrer"
            className="text-[var(--fg-muted)] hover:text-[var(--accent)]"
          >
            <ExternalLink className="h-3 w-3" />
          </a>
        )}
      </div>
    );
  }

  // title / text
  return (
    <div className="flex items-center gap-1.5">
      <input
        type="text"
        disabled={disabled}
        value={typeof val === 'string' ? val : ''}
        placeholder={col.type === 'title' ? '输入标题…' : '点击输入…'}
        onChange={(e) => onCellChange(record.id, col.id, e.target.value)}
        className={`selectable-text h-8 min-w-0 flex-1 rounded px-1.5 bg-transparent text-xs outline-none hover:bg-[var(--bg-muted)]/40 focus:bg-[var(--bg-app)] focus:ring-1 focus:ring-[var(--accent)] ${
          col.type === 'title' ? 'font-medium text-[var(--fg-primary)]' : 'text-[var(--fg-secondary)]'
        }`}
      />
      {col.type === 'title' && !inDrawer && (
        <button
          type="button"
          onClick={() => onOpenDetail(record.id)}
          className="shrink-0 rounded px-1.5 py-0.5 text-[10.5px] text-[var(--fg-muted)] opacity-0 transition-opacity group-hover/row:opacity-100 hover:bg-[var(--bg-muted)] hover:text-[var(--fg-primary)]"
        >
          详情
        </button>
      )}
    </div>
  );
};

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
  const [activeCell, setActiveCell] = useState<{ rowIndex: number; colIndex: number } | null>(null);
  const [columnMenuId, setColumnMenuId] = useState<string | null>(null);
  const [colRenameDraft, setColRenameDraft] = useState('');
  const [colNewOptionLabel, setColNewOptionLabel] = useState('');
  const [resizingCol, setResizingCol] = useState<{
    colId: string;
    startX: number;
    startWidth: number;
    liveWidth: number;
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
  const [openToolbarPanel, setOpenToolbarPanel] = useState<
    null | 'filter' | 'sort' | 'fields' | 'add-column' | 'add-view'
  >(null);
  const [detailRecordId, setDetailRecordId] = useState<string | null>(null);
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
      setOpenToolbarPanel(null);
      setCsvModal({ open: false, mode: 'export', text: '' });
    }
  }, [relativePath, contentRevision, rawContent]);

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

  const queryResult = useMemo(
    () =>
      repo.queryRecords({
        search: quickSearch,
        filters: activeView.filters,
        sorts: activeView.sorts,
      }),
    [repo, quickSearch, activeView.filters, activeView.sorts]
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

  const updateActiveView = (patch: Partial<DatabaseView>) => {
    mutateBundle((r) =>
      r.updateSchema((schema) => ({
        ...schema,
        views: schema.views.map((v) => (v.id === activeView.id ? { ...v, ...patch } : v)),
      }))
    );
  };

  const handleAddRecord = (presetValues?: Record<string, CellValue>) => {
    mutateBundle((r) => {
      const res = r.insertRecord({
        [titleColumn.id]: '未命名记录',
        ...presetValues,
      });
      return res.bundle;
    });
  };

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
    mutateBundle((r) =>
      r.updateSchema((s) => ({ ...s, columns: [...s.columns, col] }))
    );
    setNewColName('');
    setOpenToolbarPanel(null);
  };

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

  const handleAddColumnOption = (colId: string, label: string) => {
    const trimmed = label.trim();
    if (!trimmed) return;
    const palette: Array<'blue' | 'emerald' | 'amber' | 'purple' | 'rose' | 'slate' | 'indigo' | 'cyan'> = [
      'blue',
      'emerald',
      'amber',
      'purple',
      'rose',
      'indigo',
      'cyan',
      'slate',
    ];
    mutateBundle((r) =>
      r.updateSchema((s) => ({
        ...s,
        columns: s.columns.map((c) => {
          if (c.id !== colId) return c;
          const opts = c.options ?? [];
          return {
            ...c,
            options: [
              ...opts,
              {
                id: createUlid('opt'),
                label: trimmed,
                color: palette[opts.length % palette.length]!,
              },
            ],
          };
        }),
      }))
    );
    setColNewOptionLabel('');
  };

  const handleDeleteColumnOption = (colId: string, optionId: string) => {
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
  };

  useEffect(() => {
    if (!resizingCol) return;
    const onMouseMove = (e: MouseEvent) => {
      const nextWidth = Math.max(96, Math.min(600, Math.round(resizingCol.startWidth + (e.clientX - resizingCol.startX))));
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

  const handleAddView = () => {
    const name = newViewName.trim() || (newViewType === 'kanban' ? '看板视图' : newViewType === 'gallery' ? '画廊视图' : '表格视图');
    const groupCol = bundle.schema.columns.find((c) => c.type === 'status' || c.type === 'select');
    const view: DatabaseView = {
      id: createUlid('view'),
      name,
      type: newViewType,
      groupByColumnId: newViewType === 'kanban' ? groupCol?.id : undefined,
      filters: [],
      sorts: [],
      hiddenColumnIds: [],
    };
    mutateBundle((r) => r.updateSchema((s) => ({ ...s, views: [...s.views, view] })));
    setActiveViewId(view.id);
    setNewViewName('');
    setOpenToolbarPanel(null);
  };

  const handleCellChange = useCallback(
    (recordId: string, colId: string, value: CellValue) => {
      mutateBundle((r) => r.mutateCell(recordId, colId, value));
    },
    [mutateBundle]
  );

  const tableMeta = useMemo<DatabaseTableMeta>(
    () => ({
      relativePath,
      disabled: Boolean(readOnlyReason),
      validDocPathSet,
      linkSuggestions,
      onCellChange: handleCellChange,
      onOpenDetail: setDetailRecordId,
      onOpenLink,
      onOpenAssetPicker,
    }),
    [
      relativePath,
      readOnlyReason,
      validDocPathSet,
      linkSuggestions,
      handleCellChange,
      onOpenLink,
      onOpenAssetPicker,
    ]
  );

  // TanStack Table 列定义（不依赖 records/bundle，且使用顶层稳定 DatabaseTableCell，避免按键失焦）
  const tableColumns = useMemo<ColumnDef<DatabaseRecord>[]>(() => {
    return visibleColumns.map((col) => {
      const colMeta = { column: col };
      const width =
        resizingCol && resizingCol.colId === col.id
          ? resizingCol.liveWidth
          : (col.width ?? 160);
      return {
        id: col.id,
        header: () => (
          <div className="relative flex w-full items-center justify-between gap-1 pr-1">
            <button
              type="button"
              disabled={Boolean(readOnlyReason)}
              onClick={() => {
                if (columnMenuId === col.id) {
                  setColumnMenuId(null);
                } else {
                  setColumnMenuId(col.id);
                  setColRenameDraft(col.name);
                  setColNewOptionLabel('');
                }
              }}
              className="flex min-w-0 flex-1 items-center justify-between gap-1 rounded px-0.5 py-0.5 text-left hover:bg-[var(--bg-muted)] disabled:cursor-default"
              title="点击管理字段列"
            >
              <span className="truncate font-medium text-[var(--fg-secondary)]">{col.name}</span>
              <span className="shrink-0 text-[10px] text-[var(--fg-muted)]">
                {COLUMN_TYPE_LABELS[col.type]}
              </span>
            </button>

            {!readOnlyReason && (
              <div
                role="separator"
                aria-orientation="vertical"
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
                className="absolute -right-3 top-0 h-full w-1.5 cursor-col-resize hover:bg-[var(--accent)]/50"
              />
            )}

            {columnMenuId === col.id && !readOnlyReason && (
              <div
                onClick={(e) => e.stopPropagation()}
                className="absolute left-0 top-full z-40 mt-1.5 w-60 rounded-xl border border-[var(--border-default)] bg-[var(--bg-elevated)] p-2.5 text-xs shadow-xl"
              >
                <div className="mb-2 flex items-center justify-between">
                  <span className="font-semibold text-[var(--fg-primary)]">列设置</span>
                  <button
                    type="button"
                    onClick={() => setColumnMenuId(null)}
                    className="rounded p-0.5 text-[var(--fg-muted)] hover:bg-[var(--bg-muted)]"
                  >
                    <X className="h-3.5 w-3.5" />
                  </button>
                </div>
                <label className="block text-[11px] text-[var(--fg-muted)]">字段名称</label>
                <div className="mt-1 flex items-center gap-1">
                  <input
                    type="text"
                    value={colRenameDraft}
                    onChange={(e) => setColRenameDraft(e.target.value)}
                    onKeyDown={(e) => {
                      if (e.nativeEvent.isComposing || e.keyCode === 229) return;
                      if (e.key === 'Enter') {
                        handleRenameColumn(col.id, colRenameDraft);
                      }
                    }}
                    className="selectable-text min-w-0 flex-1 rounded border border-[var(--border-subtle)] bg-[var(--bg-surface)] px-2 py-1 text-xs outline-none focus:border-[var(--accent)]"
                  />
                  <button
                    type="button"
                    onClick={() => handleRenameColumn(col.id, colRenameDraft)}
                    className="shrink-0 rounded bg-[var(--accent)] px-2 py-1 text-[11px] text-white"
                  >
                    保存
                  </button>
                </div>

                {col.type !== 'title' && (
                  <>
                    <label className="mt-2 block text-[11px] text-[var(--fg-muted)]">字段类型</label>
                    <select
                      value={col.type}
                      onChange={(e) =>
                        handleChangeColumnType(col.id, e.target.value as DatabaseColumnType)
                      }
                      className="mt-1 w-full rounded border border-[var(--border-subtle)] bg-[var(--bg-surface)] px-2 py-1 text-xs outline-none focus:border-[var(--accent)]"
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

                {(col.type === 'select' || col.type === 'multi_select' || col.type === 'status') && (
                  <div className="mt-2 border-t border-[var(--border-subtle)] pt-2">
                    <div className="mb-1 text-[11px] text-[var(--fg-muted)]">选项管理</div>
                    <div className="max-h-28 space-y-1 overflow-y-auto">
                      {(col.options ?? []).map((opt) => (
                        <div key={opt.id} className="flex items-center justify-between gap-1">
                          <span className={`truncate rounded border px-1.5 py-0.5 text-[11px] ${PILL_COLOR_CLASSES[opt.color]}`}>
                            {opt.label}
                          </span>
                          <button
                            type="button"
                            onClick={() => handleDeleteColumnOption(col.id, opt.id)}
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
                            handleAddColumnOption(col.id, colNewOptionLabel);
                          }
                        }}
                        placeholder="新增选项…"
                        className="selectable-text min-w-0 flex-1 rounded border border-[var(--border-subtle)] bg-[var(--bg-surface)] px-2 py-1 text-[11px] outline-none focus:border-[var(--accent)]"
                      />
                      <button
                        type="button"
                        onClick={() => handleAddColumnOption(col.id, colNewOptionLabel)}
                        className="shrink-0 rounded border border-[var(--border-subtle)] px-2 py-1 text-[11px] hover:bg-[var(--bg-muted)]"
                      >
                        添加
                      </button>
                    </div>
                  </div>
                )}

                <div className="mt-2.5 flex items-center gap-1 border-t border-[var(--border-subtle)] pt-2">
                  <button
                    type="button"
                    onClick={() => handleMoveColumn(col.id, -1)}
                    className="flex-1 rounded border border-[var(--border-subtle)] py-1 text-[11px] hover:bg-[var(--bg-muted)]"
                  >
                    ← 左移
                  </button>
                  <button
                    type="button"
                    onClick={() => handleMoveColumn(col.id, 1)}
                    className="flex-1 rounded border border-[var(--border-subtle)] py-1 text-[11px] hover:bg-[var(--bg-muted)]"
                  >
                    右移 →
                  </button>
                </div>

                {col.type !== 'title' && (
                  <button
                    type="button"
                    onClick={() => handleDeleteColumn(col.id)}
                    className="mt-1.5 flex w-full items-center justify-center gap-1 rounded border border-red-500/30 py-1 text-[11px] text-red-500 hover:bg-red-500/10"
                  >
                    <Trash2 className="h-3 w-3" /> 删除字段列
                  </button>
                )}
              </div>
            )}
          </div>
        ),
        size: width,
        meta: colMeta,
        cell: DatabaseTableCell,
      };
    });
  }, [visibleColumns, resizingCol, columnMenuId, colRenameDraft, colNewOptionLabel, readOnlyReason]);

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
    estimateSize: () => 38,
    overscan: 12,
  });

  // Kanban 拖拽传感器与分组列
  const sensors = useSensors(useSensor(PointerSensor, { activationConstraint: { distance: 6 } }));
  const kanbanGroupColumn = useMemo(() => {
    if (activeView.groupByColumnId) {
      const found = bundle.schema.columns.find((c) => c.id === activeView.groupByColumnId);
      if (found) return found;
    }
    return (
      bundle.schema.columns.find((c) => c.type === 'status' || c.type === 'select') ?? null
    );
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

  const csvPreviewColumns = useMemo(
    () => (csvModal.mode === 'import' && csvModal.text.trim() ? inferColumnsFromCsv(parseCsv(csvModal.text)) : []),
    [csvModal.mode, csvModal.text]
  );

  return (
    <div className="relative flex h-full w-full flex-1 flex-col overflow-hidden bg-[var(--bg-surface)]">
      {/* 顶部多视图切换与筛选/排序/字段/CSV 工具栏 */}
      <div className="flex flex-wrap items-center justify-between gap-2 border-b border-[var(--border-subtle)] bg-[var(--bg-surface)] px-3.5 py-2 text-xs">
        <div className="flex items-center gap-1">
          {bundle.schema.views.map((v) => {
            const Icon = v.type === 'kanban' ? Kanban : v.type === 'gallery' ? LayoutGrid : Table2;
            const active = v.id === activeView.id;
            return (
              <button
                key={v.id}
                type="button"
                onClick={() => setActiveViewId(v.id)}
                className={`inline-flex items-center gap-1.5 rounded-lg px-2.5 py-1 transition-colors ${
                  active
                    ? 'bg-[var(--accent)]/12 font-medium text-[var(--accent)]'
                    : 'text-[var(--fg-secondary)] hover:bg-[var(--bg-muted)]'
                }`}
              >
                <Icon className="h-3.5 w-3.5" />
                {v.name}
              </button>
            );
          })}
          {!readOnlyReason && (
            <button
              type="button"
              onClick={() =>
                setOpenToolbarPanel((p) => (p === 'add-view' ? null : 'add-view'))
              }
              className="inline-flex items-center gap-1 rounded-lg px-2 py-1 text-[var(--fg-muted)] hover:bg-[var(--bg-muted)] hover:text-[var(--fg-primary)]"
            >
              <Plus className="h-3.5 w-3.5" />
              视图
            </button>
          )}
        </div>

        <div className="flex flex-wrap items-center gap-1.5">
          {!readOnlyReason && (
            <div className="flex items-center gap-0.5 border-r border-[var(--border-subtle)] pr-1.5">
              <button
                type="button"
                title="撤销 (Ctrl+Z)"
                disabled={undoStackRef.current.length === 0}
                onClick={handleUndo}
                className="rounded p-1 text-[var(--fg-secondary)] hover:bg-[var(--bg-muted)] disabled:opacity-35"
              >
                <Undo2 className="h-3.5 w-3.5" />
              </button>
              <button
                type="button"
                title="重做 (Ctrl+Y)"
                disabled={redoStackRef.current.length === 0}
                onClick={handleRedo}
                className="rounded p-1 text-[var(--fg-secondary)] hover:bg-[var(--bg-muted)] disabled:opacity-35"
              >
                <Redo2 className="h-3.5 w-3.5" />
              </button>
            </div>
          )}
          <div className="relative flex items-center">
            <Search className="pointer-events-none absolute left-2 h-3.5 w-3.5 text-[var(--fg-muted)]" />
            <input
              type="text"
              value={quickSearch}
              onChange={(e) => setQuickSearch(e.target.value)}
              placeholder="表内搜索…"
              className="selectable-text h-7 w-36 rounded-lg border border-[var(--border-subtle)] bg-[var(--bg-app)] pl-7 pr-2 text-xs text-[var(--fg-primary)] outline-none focus:border-[var(--accent)]"
            />
          </div>

          <button
            type="button"
            onClick={() => setOpenToolbarPanel((p) => (p === 'filter' ? null : 'filter'))}
            className={`inline-flex items-center gap-1 rounded-lg px-2 py-1 ${
              (activeView.filters?.length ?? 0) > 0
                ? 'bg-[var(--accent)]/12 text-[var(--accent)]'
                : 'text-[var(--fg-secondary)] hover:bg-[var(--bg-muted)]'
            }`}
          >
            <Filter className="h-3.5 w-3.5" />
            筛选{(activeView.filters?.length ?? 0) > 0 ? ` (${activeView.filters!.length})` : ''}
          </button>

          <button
            type="button"
            onClick={() => setOpenToolbarPanel((p) => (p === 'sort' ? null : 'sort'))}
            className={`inline-flex items-center gap-1 rounded-lg px-2 py-1 ${
              (activeView.sorts?.length ?? 0) > 0
                ? 'bg-[var(--accent)]/12 text-[var(--accent)]'
                : 'text-[var(--fg-secondary)] hover:bg-[var(--bg-muted)]'
            }`}
          >
            <ArrowUpDown className="h-3.5 w-3.5" />
            排序{(activeView.sorts?.length ?? 0) > 0 ? ` (${activeView.sorts!.length})` : ''}
          </button>

          <button
            type="button"
            onClick={() => setOpenToolbarPanel((p) => (p === 'fields' ? null : 'fields'))}
            className="inline-flex items-center gap-1 rounded-lg px-2 py-1 text-[var(--fg-secondary)] hover:bg-[var(--bg-muted)]"
          >
            <Columns3 className="h-3.5 w-3.5" />
            字段
          </button>

          <button
            type="button"
            onClick={() =>
              setCsvModal({
                open: true,
                mode: 'export',
                text: serializeCsv(visibleColumns, queryResult.records),
              })
            }
            className="inline-flex items-center gap-1 rounded-lg px-2 py-1 text-[var(--fg-secondary)] hover:bg-[var(--bg-muted)]"
          >
            <Download className="h-3.5 w-3.5" />
            导出 CSV
          </button>

          {!readOnlyReason && (
            <>
              <button
                type="button"
                onClick={() => setCsvModal({ open: true, mode: 'import', text: '' })}
                className="inline-flex items-center gap-1 rounded-lg px-2 py-1 text-[var(--fg-secondary)] hover:bg-[var(--bg-muted)]"
              >
                <Upload className="h-3.5 w-3.5" />
                导入 CSV
              </button>
              <button
                type="button"
                onClick={() => handleAddRecord()}
                className="inline-flex items-center gap-1 rounded-lg bg-[var(--accent)] px-2.5 py-1 font-medium text-white hover:opacity-90"
              >
                <Plus className="h-3.5 w-3.5" />
                新增记录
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

      {/* 顶部展开的工具面板（筛选 / 排序 / 字段显隐 / 新增列 / 新增视图） */}
      {openToolbarPanel && (
        <div className="border-b border-[var(--border-subtle)] bg-[var(--bg-app)]/80 px-4 py-2.5 text-xs">
          {openToolbarPanel === 'filter' && (
            <div className="space-y-2">
              {(activeView.filters ?? []).map((f) => (
                <div key={f.id} className="flex flex-wrap items-center gap-2">
                  <select
                    value={f.columnId}
                    onChange={(e) =>
                      updateActiveView({
                        filters: (activeView.filters ?? []).map((x) =>
                          x.id === f.id ? { ...x, columnId: e.target.value } : x
                        ),
                      })
                    }
                    className="rounded border border-[var(--border-subtle)] bg-[var(--bg-surface)] px-2 py-1"
                  >
                    {bundle.schema.columns.map((c) => (
                      <option key={c.id} value={c.id}>
                        {c.name}
                      </option>
                    ))}
                  </select>
                  <select
                    value={f.operator}
                    onChange={(e) =>
                      updateActiveView({
                        filters: (activeView.filters ?? []).map((x) =>
                          x.id === f.id ? { ...x, operator: e.target.value as FilterOperator } : x
                        ),
                      })
                    }
                    className="rounded border border-[var(--border-subtle)] bg-[var(--bg-surface)] px-2 py-1"
                  >
                    <option value="contains">包含</option>
                    <option value="equals">等于</option>
                    <option value="not_equals">不等于</option>
                    <option value="gt">大于</option>
                    <option value="lt">小于</option>
                    <option value="is_empty">为空</option>
                    <option value="is_not_empty">非空</option>
                  </select>
                  {f.operator !== 'is_empty' && f.operator !== 'is_not_empty' && (
                    <input
                      type="text"
                      value={f.value}
                      placeholder="筛选值…"
                      onChange={(e) =>
                        updateActiveView({
                          filters: (activeView.filters ?? []).map((x) =>
                            x.id === f.id ? { ...x, value: e.target.value } : x
                          ),
                        })
                      }
                      className="selectable-text rounded border border-[var(--border-subtle)] bg-[var(--bg-surface)] px-2 py-1 outline-none"
                    />
                  )}
                  <button
                    type="button"
                    onClick={() =>
                      updateActiveView({
                        filters: (activeView.filters ?? []).filter((x) => x.id !== f.id),
                      })
                    }
                    className="text-red-500 hover:underline"
                  >
                    移除
                  </button>
                </div>
              ))}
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
                className="inline-flex items-center gap-1 text-[var(--accent)] hover:underline"
              >
                <Plus className="h-3 w-3" /> 添加筛选条件
              </button>
            </div>
          )}

          {openToolbarPanel === 'sort' && (
            <div className="space-y-2">
              {(activeView.sorts ?? []).map((s, idx) => (
                <div key={idx} className="flex items-center gap-2">
                  <select
                    value={s.columnId}
                    onChange={(e) =>
                      updateActiveView({
                        sorts: (activeView.sorts ?? []).map((x, i) =>
                          i === idx ? { ...x, columnId: e.target.value } : x
                        ),
                      })
                    }
                    className="rounded border border-[var(--border-subtle)] bg-[var(--bg-surface)] px-2 py-1"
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
                    className="rounded border border-[var(--border-subtle)] bg-[var(--bg-surface)] px-2 py-1"
                  >
                    <option value="asc">升序 (A → Z)</option>
                    <option value="desc">降序 (Z → A)</option>
                  </select>
                  <button
                    type="button"
                    onClick={() =>
                      updateActiveView({
                        sorts: (activeView.sorts ?? []).filter((_, i) => i !== idx),
                      })
                    }
                    className="text-red-500 hover:underline"
                  >
                    移除
                  </button>
                </div>
              ))}
              <button
                type="button"
                onClick={() => {
                  const nextSort: SortRule = { columnId: titleColumn.id, direction: 'asc' };
                  updateActiveView({ sorts: [...(activeView.sorts ?? []), nextSort] });
                }}
                className="inline-flex items-center gap-1 text-[var(--accent)] hover:underline"
              >
                <Plus className="h-3 w-3" /> 添加排序规则
              </button>
            </div>
          )}

          {openToolbarPanel === 'fields' && (
            <div className="flex flex-wrap items-center gap-2">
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
                    className={`inline-flex items-center gap-1 rounded-lg border px-2 py-1 ${
                      isHidden
                        ? 'border-[var(--border-subtle)] text-[var(--fg-muted)] line-through'
                        : 'border-[var(--accent)]/30 bg-[var(--accent)]/10 text-[var(--fg-primary)]'
                    }`}
                  >
                    {isHidden ? <EyeOff className="h-3 w-3" /> : <Eye className="h-3 w-3" />}
                    {col.name}
                  </button>
                );
              })}
              {!readOnlyReason && (
                <button
                  type="button"
                  onClick={() => setOpenToolbarPanel('add-column')}
                  className="inline-flex items-center gap-1 rounded-lg border border-dashed border-[var(--accent)] px-2.5 py-1 text-[var(--accent)]"
                >
                  <Plus className="h-3 w-3" /> 新增字段列
                </button>
              )}
            </div>
          )}

          {openToolbarPanel === 'add-column' && (
            <div className="flex flex-wrap items-center gap-2">
              <input
                type="text"
                autoFocus
                value={newColName}
                onChange={(e) => setNewColName(e.target.value)}
                onKeyDown={(e) => {
                  if (e.key === 'Enter' && !e.nativeEvent.isComposing) {
                    e.preventDefault();
                    handleAddColumn();
                  } else if (e.key === 'Escape') {
                    setNewColName('');
                    setOpenToolbarPanel(null);
                  }
                }}
                placeholder="新字段名称…"
                className="selectable-text rounded border border-[var(--border-subtle)] bg-[var(--bg-surface)] px-2.5 py-1 outline-none focus:border-[var(--accent)]"
              />
              <select
                value={newColType}
                onChange={(e) => setNewColType(e.target.value as DatabaseColumnType)}
                className="rounded border border-[var(--border-subtle)] bg-[var(--bg-surface)] px-2 py-1"
              >
                {(Object.keys(COLUMN_TYPE_LABELS) as DatabaseColumnType[])
                  .filter((t) => t !== 'title')
                  .map((t) => (
                    <option key={t} value={t}>
                      {COLUMN_TYPE_LABELS[t]}
                    </option>
                  ))}
              </select>
              <button
                type="button"
                onClick={handleAddColumn}
                className="rounded-lg bg-[var(--accent)] px-3 py-1 font-medium text-white"
              >
                确认添加
              </button>
              <button
                type="button"
                onClick={() => {
                  setNewColName('');
                  setOpenToolbarPanel(null);
                }}
                className="rounded-lg border border-[var(--border-subtle)] px-3 py-1 text-[var(--fg-secondary)] hover:bg-[var(--bg-muted)]"
              >
                取消
              </button>
            </div>
          )}

          {openToolbarPanel === 'add-view' && (
            <div className="flex flex-wrap items-center gap-2">
              <input
                type="text"
                autoFocus
                value={newViewName}
                onChange={(e) => setNewViewName(e.target.value)}
                onKeyDown={(e) => {
                  if (e.key === 'Enter' && !e.nativeEvent.isComposing) {
                    e.preventDefault();
                    handleAddView();
                  } else if (e.key === 'Escape') {
                    setNewViewName('');
                    setOpenToolbarPanel(null);
                  }
                }}
                placeholder="新视图名称…"
                className="selectable-text rounded border border-[var(--border-subtle)] bg-[var(--bg-surface)] px-2.5 py-1 outline-none focus:border-[var(--accent)]"
              />
              <select
                value={newViewType}
                onChange={(e) => setNewViewType(e.target.value as DatabaseViewType)}
                className="rounded border border-[var(--border-subtle)] bg-[var(--bg-surface)] px-2 py-1"
              >
                <option value="table">表格视图</option>
                <option value="kanban">看板视图</option>
                <option value="gallery">画廊视图</option>
              </select>
              <button
                type="button"
                onClick={handleAddView}
                className="rounded-lg bg-[var(--accent)] px-3 py-1 font-medium text-white"
              >
                创建视图
              </button>
              <button
                type="button"
                onClick={() => {
                  setNewViewName('');
                  setOpenToolbarPanel(null);
                }}
                className="rounded-lg border border-[var(--border-subtle)] px-3 py-1 text-[var(--fg-secondary)] hover:bg-[var(--bg-muted)]"
              >
                取消
              </button>
            </div>
          )}
        </div>
      )}

      {/* 主视图渲染区：Table / Kanban / Gallery */}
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
              if (e.key === 'Enter' && target instanceof HTMLButtonElement) return;
              e.preventDefault();
              nextRow = Math.min(rows.length - 1, nextRow + 1);
            } else if (e.key === 'ArrowUp') {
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
                'input, select, textarea, button'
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
          <div style={{ minWidth: `${visibleColumns.reduce((acc, c) => acc + (c.width ?? 160), 96)}px` }}>
            {/* 固定表头 */}
            <div className="sticky top-0 z-10 flex border-b border-[var(--border-subtle)] bg-[var(--bg-app)] text-xs">
              {table.getHeaderGroups()[0]?.headers.map((header, idx) => (
                <div
                  key={header.id}
                  style={{ width: `${header.getSize()}px` }}
                  className={`shrink-0 border-r border-[var(--border-subtle)] px-3 py-2 ${
                    idx === 0 ? 'sticky left-0 z-20 bg-[var(--bg-app)]' : ''
                  }`}
                >
                  {flexRender(header.column.columnDef.header, header.getContext())}
                </div>
              ))}
              {!readOnlyReason && (
                <button
                  type="button"
                  onClick={() => setOpenToolbarPanel('add-column')}
                  className="flex w-24 shrink-0 items-center justify-center gap-1 px-2 text-[var(--fg-muted)] hover:bg-[var(--bg-muted)] hover:text-[var(--fg-primary)]"
                >
                  <Plus className="h-3.5 w-3.5" />
                  新增列
                </button>
              )}
            </div>

            {/* 虚拟化数据行 */}
            <div
              style={{ height: `${rowVirtualizer.getTotalSize()}px`, position: 'relative' }}
            >
              {rowVirtualizer.getVirtualItems().map((vRow) => {
                const row = rows[vRow.index]!;
                return (
                  <div
                    key={row.id}
                    style={{
                      position: 'absolute',
                      top: 0,
                      left: 0,
                      width: '100%',
                      height: `${vRow.size}px`,
                      transform: `translateY(${vRow.start}px)`,
                    }}
                    className="group/row flex items-center border-b border-[var(--border-subtle)] hover:bg-[var(--bg-muted)]/40"
                  >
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
                          className={`flex h-full shrink-0 items-center border-r border-[var(--border-subtle)] px-3 ${
                            idx === 0
                              ? 'sticky left-0 z-[5] bg-[var(--bg-surface)] group-hover/row:bg-[var(--bg-muted)]/40'
                              : ''
                          } ${isActive ? 'ring-1 ring-inset ring-[var(--accent)]/60' : ''}`}
                        >
                          <div className="w-full overflow-hidden">
                            {flexRender(cell.column.columnDef.cell, cell.getContext())}
                          </div>
                        </div>
                      );
                    })}
                    {!readOnlyReason && (
                      <div className="flex w-24 shrink-0 items-center justify-center">
                        <button
                          type="button"
                          title="删除记录"
                          onClick={() =>
                            mutateBundle((r) => r.deleteRecord(row.original.id))
                          }
                          className="rounded p-1 text-[var(--fg-muted)] opacity-0 group-hover/row:opacity-100 hover:bg-red-500/10 hover:text-red-500"
                        >
                          <Trash2 className="h-3.5 w-3.5" />
                        </button>
                      </div>
                    )}
                  </div>
                );
              })}
            </div>

            {/* 底部统计与列聚合行 */}
            <div className="sticky bottom-0 z-10 flex border-t border-[var(--border-subtle)] bg-[var(--bg-app)]/95 text-[11px] text-[var(--fg-muted)]">
              {visibleColumns.map((col, idx) => {
                const aggText =
                  idx === 0
                    ? `共 ${queryResult.totalCount} 条记录`
                    : columnAggregations.get(col.id) ?? null;
                return (
                  <div
                    key={col.id}
                    style={{ width: `${col.width ?? 160}px` }}
                    className="flex shrink-0 items-center justify-between border-r border-[var(--border-subtle)] px-3 py-1.5"
                  >
                    <span>{aggText ?? ''}</span>
                    {col.type === 'number' && !readOnlyReason && (
                      <select
                        value={col.aggregation ?? 'sum'}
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
                        className="bg-transparent text-[10.5px] outline-none"
                      >
                        <option value="sum">求和</option>
                        <option value="avg">均值</option>
                        <option value="min">最小</option>
                        <option value="max">最大</option>
                        <option value="count">计数</option>
                        <option value="none">关闭</option>
                      </select>
                    )}
                  </div>
                );
              })}
            </div>
          </div>
        </div>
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
              ].map((opt) => {
                const groupRecords = queryResult.records.filter((r) => {
                  const v = r.values[kanbanGroupColumn.id];
                  if (opt.id === '__unassigned__') {
                    return !v || !(kanbanGroupColumn.options ?? []).some((o) => o.id === v);
                  }
                  return v === opt.id;
                });
                const previewCols = visibleColumns
                  .filter((c) => c.id !== titleColumn.id && c.id !== kanbanGroupColumn.id)
                  .slice(0, 3);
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

      {activeView.type === 'gallery' && (
        <div className="sedge-scroll flex-1 overflow-y-auto p-4">
          <div className="grid grid-cols-1 gap-3.5 sm:grid-cols-2 lg:grid-cols-3 xl:grid-cols-4">
            {queryResult.records.map((rec) => {
              const attachCol = bundle.schema.columns.find((c) => c.type === 'attachment');
              const firstAttach = attachCol && Array.isArray(rec.values[attachCol.id])
                ? (rec.values[attachCol.id] as string[])[0]
                : undefined;
              const title = formatCellToString(titleColumn, rec.values[titleColumn.id]) || '未命名记录';
              return (
                <div
                  key={rec.id}
                  onClick={() => setDetailRecordId(rec.id)}
                  className="cursor-pointer rounded-xl border border-[var(--border-subtle)] bg-[var(--bg-surface)] p-3.5 shadow-xs transition-all hover:border-[var(--accent)]/50 hover:shadow-md"
                >
                  {firstAttach && (
                    <div className="mb-2.5">
                      <GalleryCoverImage
                        assetPath={firstAttach}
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
                      .slice(0, 4)
                      .map((col) => {
                        const txt = formatCellToString(col, rec.values[col.id]);
                        if (!txt) return null;
                        return (
                          <div key={col.id} className="flex items-center justify-between gap-2">
                            <span className="text-[var(--fg-muted)]">{col.name}</span>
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
      )}

      {/* 右侧行详情抽屉（支持全字段编辑、文档 Relation 选择器与失效引用保护） */}
      {detailRecord && (
        <div className="absolute top-0 right-0 z-30 flex h-full w-96 max-w-full flex-col border-l border-[var(--border-subtle)] bg-[var(--bg-elevated)] shadow-2xl">
          <div className="flex items-center justify-between border-b border-[var(--border-subtle)] px-4 py-3">
            <span className="text-xs font-semibold text-[var(--fg-primary)]">记录详情</span>
            <div className="flex items-center gap-1">
              {!readOnlyReason && (
                <button
                  type="button"
                  onClick={() => {
                    mutateBundle((r) => r.deleteRecord(detailRecord.id));
                    setDetailRecordId(null);
                  }}
                  className="rounded p-1 text-red-500 hover:bg-red-500/10"
                  title="删除此记录"
                >
                  <Trash2 className="h-3.5 w-3.5" />
                </button>
              )}
              <button
                type="button"
                onClick={() => setDetailRecordId(null)}
                className="rounded p-1 text-[var(--fg-muted)] hover:bg-[var(--bg-muted)]"
              >
                <X className="h-4 w-4" />
              </button>
            </div>
          </div>

          <div className="sedge-scroll flex-1 space-y-4 overflow-y-auto p-4 text-xs">
            {bundle.schema.columns.map((col) => (
              <div key={col.id} className="space-y-1">
                <div className="flex items-center justify-between text-[11px] font-medium text-[var(--fg-muted)]">
                  <span>{col.name}</span>
                  <span>{COLUMN_TYPE_LABELS[col.type]}</span>
                </div>
                {col.type === 'relation' ? (
                  <div className="space-y-1.5">
                    <div className="flex flex-wrap gap-1">
                      {(Array.isArray(detailRecord.values[col.id])
                        ? (detailRecord.values[col.id] as string[])
                        : []
                      ).map((path) => {
                        const exists = validDocPathSet.size === 0 || validDocPathSet.has(path);
                        return (
                          <span
                            key={path}
                            className={`inline-flex items-center gap-1 rounded-md border px-2 py-0.5 text-[11px] ${
                              exists
                                ? 'border-blue-500/25 bg-blue-500/10 text-blue-600 dark:text-blue-300'
                                : 'border-amber-500/30 bg-amber-500/10 text-amber-600'
                            }`}
                          >
                            <button type="button" onClick={() => exists && onOpenLink?.(path)}>
                              {exists ? path : `已失效引用 (${path})`}
                            </button>
                            {!readOnlyReason && (
                              <button
                                type="button"
                                onClick={() =>
                                  handleCellChange(
                                    detailRecord.id,
                                    col.id,
                                    (detailRecord.values[col.id] as string[]).filter(
                                      (x) => x !== path
                                    )
                                  )
                                }
                              >
                                ×
                              </button>
                            )}
                          </span>
                        );
                      })}
                    </div>
                    {!readOnlyReason && (
                      <select
                        value=""
                        onChange={(e) => {
                          if (!e.target.value) return;
                          const prev = Array.isArray(detailRecord.values[col.id])
                            ? (detailRecord.values[col.id] as string[])
                            : [];
                          if (!prev.includes(e.target.value)) {
                            handleCellChange(detailRecord.id, col.id, [...prev, e.target.value]);
                          }
                        }}
                        className="w-full rounded-lg border border-[var(--border-subtle)] bg-[var(--bg-app)] px-2 py-1.5 text-xs"
                      >
                        <option value="">+ 关联工作空间文档…</option>
                        {linkSuggestions.map((s) => (
                          <option key={s.relativePath} value={s.relativePath}>
                            {s.title} ({s.relativePath})
                          </option>
                        ))}
                      </select>
                    )}
                  </div>
                ) : (
                  <div className="rounded-lg border border-[var(--border-subtle)] bg-[var(--bg-app)]/60 px-2.5 py-1.5">
                    <DatabaseCell record={detailRecord} col={col} meta={tableMeta} inDrawer />
                  </div>
                )}
              </div>
            ))}
          </div>
        </div>
      )}

      {/* CSV 导入/导出弹窗 */}
      {csvModal.open && (
        <div className="fixed inset-0 z-50 flex items-center justify-center bg-black/40 p-4 backdrop-blur-xs">
          <div className="flex w-full max-w-2xl flex-col rounded-2xl border border-[var(--border-subtle)] bg-[var(--bg-elevated)] p-5 shadow-2xl">
            <div className="mb-3 flex items-center justify-between">
              <div className="flex items-center gap-2">
                <FileSpreadsheet className="h-4 w-4 text-[var(--accent)]" />
                <h3 className="text-sm font-semibold text-[var(--fg-primary)]">
                  {csvModal.mode === 'import'
                    ? '导入标准 RFC 4180 CSV（自动字段类型推断）'
                    : '导出当前视图为 UTF-8 CSV'}
                </h3>
              </div>
              <button
                type="button"
                onClick={() => setCsvModal((s) => ({ ...s, open: false }))}
                className="rounded-lg p-1 text-[var(--fg-muted)] hover:bg-[var(--bg-muted)]"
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
                <label className="cursor-pointer rounded-lg border border-[var(--border-subtle)] px-3 py-1.5 text-xs text-[var(--fg-secondary)] hover:bg-[var(--bg-muted)]">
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
                      className="rounded-lg border border-[var(--border-subtle)] px-3 py-1.5 text-xs text-[var(--fg-secondary)] hover:bg-[var(--bg-muted)]"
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
