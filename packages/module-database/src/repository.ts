import {
  CURRENT_DATABASE_SCHEMA_VERSION,
  type AggregationType,
  type CellValue,
  type DatabaseBundle,
  type DatabaseColumn,
  type DatabaseColumnType,
  type DatabaseRecord,
  type DatabaseSchemaV1,
  type DatabaseView,
  type FilterCondition,
  type ParsedDatabaseResult,
  type PillColorToken,
  type QueryRecordsParams,
  type QueryRecordsResult,
  type SelectOption,
  type SortRule,
} from './types';
import { createUlid } from './ulid';

export const DEFAULT_STATUS_OPTIONS: SelectOption[] = [
  { id: 'st_todo', label: '待开始', color: 'slate' },
  { id: 'st_doing', label: '进行中', color: 'blue' },
  { id: 'st_done', label: '已完成', color: 'emerald' },
];

export const PILL_COLOR_CLASSES: Record<PillColorToken, string> = {
  slate: 'bg-slate-500/15 text-slate-700 dark:text-slate-300 border-slate-500/20',
  blue: 'bg-blue-500/15 text-blue-700 dark:text-blue-300 border-blue-500/20',
  indigo: 'bg-indigo-500/15 text-indigo-700 dark:text-indigo-300 border-indigo-500/20',
  emerald: 'bg-emerald-500/15 text-emerald-700 dark:text-emerald-300 border-emerald-500/20',
  amber: 'bg-amber-500/15 text-amber-700 dark:text-amber-300 border-amber-500/20',
  rose: 'bg-rose-500/15 text-rose-700 dark:text-rose-300 border-rose-500/20',
  purple: 'bg-purple-500/15 text-purple-700 dark:text-purple-300 border-purple-500/20',
  cyan: 'bg-cyan-500/15 text-cyan-700 dark:text-cyan-300 border-cyan-500/20',
};

export const COLUMN_TYPE_LABELS: Record<DatabaseColumnType, string> = {
  title: '主键标题',
  text: '纯文本',
  number: '数值',
  select: '单选',
  multi_select: '多选',
  status: '状态',
  date: '日期',
  checkbox: '复选框',
  url: '链接',
  email: '邮箱',
  phone: '电话',
  rating: '评分',
  created_time: '创建时间',
  updated_time: '更新时间',
  attachment: '附件',
  relation: '关联文档',
};

export function createEmptyDatabaseBundle(title = '未命名数据库'): DatabaseBundle {
  const titleColId = createUlid('col');
  const statusColId = createUlid('col');
  const tagsColId = createUlid('col');
  const dateColId = createUlid('col');

  return {
    schema: {
      format: 'sedge-database-schema',
      schemaVersion: CURRENT_DATABASE_SCHEMA_VERSION,
      title,
      updatedAt: new Date().toISOString(),
      columns: [
        { id: titleColId, name: '名称', type: 'title', width: 240 },
        {
          id: statusColId,
          name: '状态',
          type: 'status',
          width: 120,
          options: [...DEFAULT_STATUS_OPTIONS],
        },
        {
          id: tagsColId,
          name: '标签',
          type: 'multi_select',
          width: 160,
          options: [
            { id: createUlid('opt'), label: '高优先级', color: 'rose' },
            { id: createUlid('opt'), label: '长期', color: 'indigo' },
          ],
        },
        { id: dateColId, name: '日期', type: 'date', width: 130 },
      ],
      views: [
        { id: createUlid('view'), name: '全部记录', type: 'table' },
        { id: createUlid('view'), name: '状态看板', type: 'kanban', groupByColumnId: statusColId },
        { id: createUlid('view'), name: '卡片画廊', type: 'gallery' },
      ],
    },
    records: [
      {
        id: createUlid('rec'),
        createdAt: Date.now(),
        updatedAt: Date.now(),
        values: {
          [titleColId]: '示例记录 1',
          [statusColId]: 'st_todo',
        },
      },
    ],
  };
}

const VALID_AGGREGATIONS: readonly AggregationType[] = [
  'none',
  'count',
  'count_all',
  'count_empty',
  'percent_filled',
  'sum',
  'avg',
  'min',
  'max',
  'checked_count',
  'checked_percent',
];

function normalizeColumn(raw: Record<string, unknown>): DatabaseColumn {
  const typeRaw = typeof raw.type === 'string' ? raw.type : 'text';
  const validTypes: DatabaseColumnType[] = [
    'title',
    'text',
    'number',
    'select',
    'multi_select',
    'status',
    'date',
    'checkbox',
    'url',
    'email',
    'phone',
    'rating',
    'created_time',
    'updated_time',
    'attachment',
    'relation',
  ];
  const type: DatabaseColumnType = validTypes.includes(typeRaw as DatabaseColumnType)
    ? (typeRaw as DatabaseColumnType)
    : 'text';

  let options: SelectOption[] | undefined;
  if (Array.isArray(raw.options)) {
    options = raw.options
      .filter((o): o is Record<string, unknown> => Boolean(o && typeof o === 'object'))
      .map((o) => ({
        id: typeof o.id === 'string' && o.id ? o.id : createUlid('opt'),
        label: typeof o.label === 'string' ? o.label : '选项',
        color:
          typeof o.color === 'string' && o.color in PILL_COLOR_CLASSES
            ? (o.color as PillColorToken)
            : 'blue',
      }));
  } else if (type === 'status') {
    options = [...DEFAULT_STATUS_OPTIONS];
  } else if (type === 'select' || type === 'multi_select') {
    options = [];
  }

  return {
    id: typeof raw.id === 'string' && raw.id ? raw.id : createUlid('col'),
    name: typeof raw.name === 'string' && raw.name.trim() ? raw.name : '未命名列',
    type,
    width: typeof raw.width === 'number' && raw.width >= 80 ? raw.width : 160,
    options,
    aggregation:
      typeof raw.aggregation === 'string' &&
      VALID_AGGREGATIONS.includes(raw.aggregation as AggregationType)
        ? (raw.aggregation as AggregationType)
        : 'none',
    numberFormat:
      raw.numberFormat === 'comma' ||
      raw.numberFormat === 'cny' ||
      raw.numberFormat === 'usd' ||
      raw.numberFormat === 'percent'
        ? raw.numberFormat
        : 'plain',
  };
}

export function parseDatabaseBundle(
  rawContent: string,
  fallbackTitle = '未命名数据库'
): ParsedDatabaseResult {
  if (!rawContent || !rawContent.trim()) {
    return { bundle: createEmptyDatabaseBundle(fallbackTitle), readOnly: false };
  }

  try {
    const parsed = JSON.parse(rawContent) as Record<string, unknown>;
    const rawSchema = (parsed.schema ?? parsed) as Record<string, unknown>;
    const schemaVersion =
      typeof rawSchema.schemaVersion === 'number'
        ? rawSchema.schemaVersion
        : CURRENT_DATABASE_SCHEMA_VERSION;
    const readOnly = schemaVersion > CURRENT_DATABASE_SCHEMA_VERSION;
    const readOnlyReason = readOnly
      ? `该数据库结构版本 (v${schemaVersion}) 高于当前客户端支持版本 (v${CURRENT_DATABASE_SCHEMA_VERSION})，已锁定为只读安全预览模式。`
      : undefined;

    const rawColumns = Array.isArray(rawSchema.columns)
      ? (rawSchema.columns as Record<string, unknown>[])
      : [];
    const columns =
      rawColumns.length > 0
        ? rawColumns.map(normalizeColumn)
        : [{ id: 'col_title', name: '名称', type: 'title' as const, width: 240 }];

    const rawViews = Array.isArray(rawSchema.views)
      ? (rawSchema.views as Record<string, unknown>[])
      : [];
    const views: DatabaseView[] =
      rawViews.length > 0
        ? rawViews.map((v, idx) => ({
            id: typeof v.id === 'string' && v.id ? v.id : `v_${idx + 1}`,
            name: typeof v.name === 'string' && v.name ? v.name : `视图 ${idx + 1}`,
            type:
              v.type === 'kanban' ||
              v.type === 'gallery' ||
              v.type === 'table' ||
              v.type === 'calendar' ||
              v.type === 'list'
                ? v.type
                : 'table',
            groupByColumnId:
              typeof v.groupByColumnId === 'string' ? v.groupByColumnId : undefined,
            dateColumnId:
              typeof v.dateColumnId === 'string' ? v.dateColumnId : undefined,
            hiddenColumnIds: Array.isArray(v.hiddenColumnIds)
              ? (v.hiddenColumnIds as string[])
              : [],
            filters: Array.isArray(v.filters) ? (v.filters as FilterCondition[]) : [],
            filterMatchMode: v.filterMatchMode === 'or' ? 'or' : 'and',
            sorts: Array.isArray(v.sorts) ? (v.sorts as SortRule[]) : [],
            wrapCells: v.wrapCells === true,
            hideEmptyGroups: v.hideEmptyGroups === true,
            galleryCoverColumnId:
              typeof v.galleryCoverColumnId === 'string' ? v.galleryCoverColumnId : undefined,
            galleryCoverFit: v.galleryCoverFit === 'contain' ? 'contain' : 'cover',
            galleryCardSize:
              v.galleryCardSize === 'sm' || v.galleryCardSize === 'lg' ? v.galleryCardSize : 'md',
          }))
        : [{ id: 'v_table', name: '全部记录', type: 'table' }];

    const rawRecords = Array.isArray(parsed.records)
      ? (parsed.records as Record<string, unknown>[])
      : [];
    const records: DatabaseRecord[] = rawRecords.map((r) => ({
      id: typeof r.id === 'string' && r.id ? r.id : createUlid('rec'),
      createdAt: typeof r.createdAt === 'number' ? r.createdAt : undefined,
      updatedAt: typeof r.updatedAt === 'number' ? r.updatedAt : undefined,
      note: typeof r.note === 'string' ? r.note : undefined,
      values:
        r.values && typeof r.values === 'object'
          ? { ...(r.values as Record<string, CellValue>) }
          : {},
    }));

    // 兼容 Phase 1 种子数据：若 status 列中直接存了中文标签（如 "已完成"），自动映射到对应选项 ID
    const statusCols = columns.filter((c) => c.type === 'status' && c.options?.length);
    for (const col of statusCols) {
      for (const rec of records) {
        const val = rec.values[col.id];
        if (typeof val === 'string' && val) {
          const byId = col.options!.find((o) => o.id === val);
          if (!byId) {
            const byLabel = col.options!.find((o) => o.label === val);
            if (byLabel) {
              rec.values[col.id] = byLabel.id;
            }
          }
        }
      }
    }

    return {
      bundle: {
        schema: {
          format: 'sedge-database-schema',
          schemaVersion,
          title:
            typeof rawSchema.title === 'string' && rawSchema.title.trim()
              ? rawSchema.title
              : fallbackTitle,
          icon: typeof rawSchema.icon === 'string' ? rawSchema.icon : undefined,
          description: typeof rawSchema.description === 'string' ? rawSchema.description : undefined,
          updatedAt:
            typeof rawSchema.updatedAt === 'string'
              ? rawSchema.updatedAt
              : new Date().toISOString(),
          columns,
          views,
        },
        records,
      },
      readOnly,
      readOnlyReason,
    };
  } catch {
    return {
      bundle: createEmptyDatabaseBundle(fallbackTitle),
      readOnly: true,
      readOnlyReason: '数据库 JSON 格式受损，已锁定为只读保护模式防止自动覆写原文件。',
    };
  }
}

export function serializeDatabaseBundle(bundle: DatabaseBundle): string {
  return JSON.stringify({
    schema: {
      ...bundle.schema,
      format: 'sedge-database-schema',
      updatedAt: new Date().toISOString(),
    },
    records: bundle.records,
  });
}

export function resolveOptionLabel(col: DatabaseColumn, value: unknown): string {
  if (typeof value !== 'string' || !value) return '';
  const found = col.options?.find((o) => o.id === value);
  return found ? found.label : value;
}

export function formatNumberDisplay(
  value: number,
  format: DatabaseColumn['numberFormat'] = 'plain'
): string {
  if (!Number.isFinite(value)) return '';
  switch (format) {
    case 'comma':
      return value.toLocaleString('zh-CN');
    case 'cny':
      return `¥${value.toLocaleString('zh-CN', { minimumFractionDigits: 2, maximumFractionDigits: 2 })}`;
    case 'usd':
      return `$${value.toLocaleString('en-US', { minimumFractionDigits: 2, maximumFractionDigits: 2 })}`;
    case 'percent':
      return `${Number((value * 100).toFixed(2))}%`;
    default:
      return String(value);
  }
}

export function formatCellToString(col: DatabaseColumn, val: CellValue): string {
  if (val === null || val === undefined) return '';
  if (col.type === 'checkbox') return val ? 'true' : 'false';
  if (col.type === 'number' && typeof val === 'number') {
    return formatNumberDisplay(val, col.numberFormat);
  }
  if (col.type === 'rating' && typeof val === 'number') {
    return `${val} ★`;
  }
  if (col.type === 'select' || col.type === 'status') {
    return resolveOptionLabel(col, val);
  }
  if (col.type === 'multi_select') {
    const arr = Array.isArray(val) ? val : typeof val === 'string' && val ? [val] : [];
    return arr.map((id) => resolveOptionLabel(col, id)).join(', ');
  }
  if (Array.isArray(val)) return val.join(', ');
  return String(val);
}

/**
 * 统一数据库存储访问仓储抽象（DatabaseStorageRepository）。
 * 上层视图（Table / Kanban / Gallery）完全面向此接口编程，屏蔽底层 JSONL 或独立 SQLite 引擎差异。
 */
export interface DatabaseStorageRepository {
  readonly engineName: 'jsonl-memory' | 'sqlite-table';
  getBundle(): DatabaseBundle;
  queryRecords(params?: QueryRecordsParams): QueryRecordsResult;
  mutateCell(recordId: string, columnId: string, value: CellValue): DatabaseBundle;
  insertRecord(initialValues?: Record<string, CellValue>): {
    bundle: DatabaseBundle;
    record: DatabaseRecord;
  };
  batchInsert(records: Array<Record<string, CellValue>>): DatabaseBundle;
  deleteRecord(recordId: string): DatabaseBundle;
  updateSchema(updater: (schema: DatabaseSchemaV1) => DatabaseSchemaV1): DatabaseBundle;
  renameSelectOption(columnId: string, optionId: string, newLabel: string): DatabaseBundle;
  computeColumnAggregation(
    columnId: string,
    records: readonly DatabaseRecord[],
    type?: AggregationType
  ): string | null;
}

function parseFiniteNumber(val: unknown): number | null {
  if (typeof val === 'number') {
    return Number.isFinite(val) ? val : null;
  }
  if (typeof val === 'string') {
    const trimmed = val.trim();
    if (!trimmed) return null;
    const n = Number(trimmed);
    return Number.isFinite(n) ? n : null;
  }
  return null;
}

function matchesFilter(
  record: DatabaseRecord,
  filter: FilterCondition,
  colMap: Map<string, DatabaseColumn>
): boolean {
  const col = colMap.get(filter.columnId);
  if (!col) return true;
  const rawVal = record.values[filter.columnId];
  const strVal = formatCellToString(col, rawVal).toLowerCase();
  const target = filter.value.trim().toLowerCase();

  switch (filter.operator) {
    case 'is_empty':
      return Array.isArray(rawVal)
        ? rawVal.length === 0
        : rawVal === null || rawVal === undefined || String(rawVal).trim() === '';
    case 'is_not_empty':
      return Array.isArray(rawVal)
        ? rawVal.length > 0
        : rawVal !== null && rawVal !== undefined && String(rawVal).trim() !== '';
    case 'contains':
      return strVal.includes(target);
    case 'equals':
      return (
        strVal === target ||
        (typeof rawVal === 'string' && rawVal.toLowerCase() === target) ||
        (typeof rawVal === 'boolean' && String(rawVal) === target)
      );
    case 'not_equals':
      return strVal !== target && String(rawVal ?? '').toLowerCase() !== target;
    case 'gt': {
      const a = parseFiniteNumber(rawVal);
      const b = parseFiniteNumber(filter.value);
      if (col.type === 'number') {
        return a !== null && b !== null && a > b;
      }
      return a !== null && b !== null ? a > b : strVal !== '' && strVal > target;
    }
    case 'lt': {
      const a = parseFiniteNumber(rawVal);
      const b = parseFiniteNumber(filter.value);
      if (col.type === 'number') {
        return a !== null && b !== null && a < b;
      }
      return a !== null && b !== null ? a < b : strVal !== '' && strVal < target;
    }
  }
}

/**
 * 默认开放文本仓储实现（基于 schema.json + records.jsonl 真值与内存索引查询）
 */
export class JsonlDatabaseRepository implements DatabaseStorageRepository {
  readonly engineName = 'jsonl-memory' as const;
  private bundle: DatabaseBundle;

  constructor(initialBundle: DatabaseBundle) {
    this.bundle = initialBundle;
  }

  getBundle(): DatabaseBundle {
    return this.bundle;
  }

  queryRecords(params: QueryRecordsParams = {}): QueryRecordsResult {
    const colMap = new Map(this.bundle.schema.columns.map((c) => [c.id, c]));
    let list = [...this.bundle.records];

    if (params.search && params.search.trim()) {
      const q = params.search.trim().toLowerCase();
      list = list.filter((rec) =>
        this.bundle.schema.columns.some((col) =>
          formatCellToString(col, rec.values[col.id]).toLowerCase().includes(q)
        )
      );
    }

    if (params.filters && params.filters.length > 0) {
      const isOr = params.filterMatchMode === 'or';
      list = list.filter((rec) =>
        isOr
          ? params.filters!.some((f) => matchesFilter(rec, f, colMap))
          : params.filters!.every((f) => matchesFilter(rec, f, colMap))
      );
    }

    if (params.sorts && params.sorts.length > 0) {
      list.sort((a, b) => {
        for (const rule of params.sorts!) {
          const col = colMap.get(rule.columnId);
          if (!col) continue;
          const va = a.values[rule.columnId];
          const vb = b.values[rule.columnId];
          let cmp = 0;
          if (col.type === 'number') {
            const na = parseFiniteNumber(va);
            const nb = parseFiniteNumber(vb);
            if (na === null && nb === null) cmp = 0;
            else if (na === null) return 1;
            else if (nb === null) return -1;
            else cmp = na - nb;
          } else if (col.type === 'checkbox') {
            cmp = Number(Boolean(va)) - Number(Boolean(vb));
          } else {
            cmp = formatCellToString(col, va).localeCompare(formatCellToString(col, vb), 'zh-CN');
          }
          if (cmp !== 0) {
            return rule.direction === 'asc' ? cmp : -cmp;
          }
        }
        return 0;
      });
    }

    const totalCount = list.length;
    const offset = Math.max(0, params.offset ?? 0);
    const sliced =
      typeof params.limit === 'number' ? list.slice(offset, offset + params.limit) : list.slice(offset);

    return { records: sliced, totalCount };
  }

  mutateCell(recordId: string, columnId: string, value: CellValue): DatabaseBundle {
    const now = Date.now();
    this.bundle = {
      ...this.bundle,
      records: this.bundle.records.map((r) =>
        r.id === recordId
          ? { ...r, updatedAt: now, values: { ...r.values, [columnId]: value } }
          : r
      ),
    };
    return this.bundle;
  }

  insertRecord(initialValues: Record<string, CellValue> = {}): {
    bundle: DatabaseBundle;
    record: DatabaseRecord;
  } {
    const now = Date.now();
    const record: DatabaseRecord = {
      id: createUlid('rec'),
      createdAt: now,
      updatedAt: now,
      values: { ...initialValues },
    };
    this.bundle = {
      ...this.bundle,
      records: [...this.bundle.records, record],
    };
    return { bundle: this.bundle, record };
  }

  batchInsert(rows: Array<Record<string, CellValue>>): DatabaseBundle {
    const now = Date.now();
    const created: DatabaseRecord[] = rows.map((values) => ({
      id: createUlid('rec'),
      createdAt: now,
      updatedAt: now,
      values: { ...values },
    }));
    this.bundle = {
      ...this.bundle,
      records: [...this.bundle.records, ...created],
    };
    return this.bundle;
  }

  deleteRecord(recordId: string): DatabaseBundle {
    this.bundle = {
      ...this.bundle,
      records: this.bundle.records.filter((r) => r.id !== recordId),
    };
    return this.bundle;
  }

  deleteRecords(recordIds: ReadonlySet<string>): DatabaseBundle {
    this.bundle = {
      ...this.bundle,
      records: this.bundle.records.filter((r) => !recordIds.has(r.id)),
    };
    return this.bundle;
  }

  insertRecordAt(
    index: number,
    initialValues: Record<string, CellValue> = {}
  ): { bundle: DatabaseBundle; record: DatabaseRecord } {
    const now = Date.now();
    const record: DatabaseRecord = {
      id: createUlid('rec'),
      createdAt: now,
      updatedAt: now,
      values: { ...initialValues },
    };
    const next = [...this.bundle.records];
    const clamped = Math.max(0, Math.min(next.length, index));
    next.splice(clamped, 0, record);
    this.bundle = { ...this.bundle, records: next };
    return { bundle: this.bundle, record };
  }

  updateRecordNote(recordId: string, note: string): DatabaseBundle {
    const now = Date.now();
    this.bundle = {
      ...this.bundle,
      records: this.bundle.records.map((r) =>
        r.id === recordId ? { ...r, updatedAt: now, note } : r
      ),
    };
    return this.bundle;
  }

  duplicateRecord(recordId: string): { bundle: DatabaseBundle; record: DatabaseRecord | null } {
    const idx = this.bundle.records.findIndex((r) => r.id === recordId);
    if (idx === -1) return { bundle: this.bundle, record: null };
    const source = this.bundle.records[idx]!;
    const copiedValues: Record<string, CellValue> = {};
    for (const [k, v] of Object.entries(source.values)) {
      copiedValues[k] = Array.isArray(v) ? [...v] : v;
    }
    const inserted = this.insertRecordAt(idx + 1, copiedValues);
    if (source.note) {
      return {
        bundle: this.updateRecordNote(inserted.record.id, source.note),
        record: inserted.record,
      };
    }
    return inserted;
  }

  updateOptionColor(
    columnId: string,
    optionId: string,
    color: PillColorToken
  ): DatabaseBundle {
    return this.updateSchema((schema) => ({
      ...schema,
      columns: schema.columns.map((col) =>
        col.id === columnId && col.options
          ? {
              ...col,
              options: col.options.map((o) => (o.id === optionId ? { ...o, color } : o)),
            }
          : col
      ),
    }));
  }

  updateSchema(updater: (schema: DatabaseSchemaV1) => DatabaseSchemaV1): DatabaseBundle {
    this.bundle = {
      ...this.bundle,
      schema: updater(this.bundle.schema),
    };
    return this.bundle;
  }

  /**
   * 仅修改 SelectOption.label，保持稳定 optionId 不变，绝不破坏已有记录的选项引用
   */
  renameSelectOption(columnId: string, optionId: string, newLabel: string): DatabaseBundle {
    return this.updateSchema((schema) => ({
      ...schema,
      columns: schema.columns.map((col) =>
        col.id === columnId && col.options
          ? {
              ...col,
              options: col.options.map((o) => (o.id === optionId ? { ...o, label: newLabel } : o)),
            }
          : col
      ),
    }));
  }

  computeColumnAggregation(
    columnId: string,
    records: readonly DatabaseRecord[],
    explicitType?: AggregationType
  ): string | null {
    const col = this.bundle.schema.columns.find((c) => c.id === columnId);
    if (!col) return null;
    const agg = explicitType ?? col.aggregation ?? (col.type === 'number' ? 'sum' : 'none');
    if (agg === 'none') return null;

    if (agg === 'count_all') {
      return `总数 ${records.length}`;
    }

    const isFilled = (v: CellValue) =>
      Array.isArray(v) ? v.length > 0 : v !== null && v !== undefined && String(v).trim() !== '';

    if (agg === 'count') {
      const filled = records.filter((r) => isFilled(r.values[columnId])).length;
      return `非空 ${filled}`;
    }

    if (agg === 'count_empty') {
      const empty = records.filter((r) => !isFilled(r.values[columnId])).length;
      return `为空 ${empty}`;
    }

    if (agg === 'percent_filled') {
      if (records.length === 0) return '0%';
      const filled = records.filter((r) => isFilled(r.values[columnId])).length;
      return `填充 ${Math.round((filled / records.length) * 100)}%`;
    }

    if (agg === 'checked_count') {
      const checked = records.filter((r) => Boolean(r.values[columnId])).length;
      return `已选 ${checked}`;
    }

    if (agg === 'checked_percent') {
      if (records.length === 0) return '0%';
      const checked = records.filter((r) => Boolean(r.values[columnId])).length;
      return `完成 ${Math.round((checked / records.length) * 100)}%`;
    }

    const nums: number[] = [];
    for (const r of records) {
      const n = parseFiniteNumber(r.values[columnId]);
      if (n !== null) nums.push(n);
    }
    if (nums.length === 0) return '—';

    if (agg === 'sum') {
      let sum = 0;
      for (const n of nums) sum += n;
      return `求和 ${Number(sum.toFixed(2))}`;
    }
    if (agg === 'avg') {
      let sum = 0;
      for (const n of nums) sum += n;
      return `均值 ${Number((sum / nums.length).toFixed(2))}`;
    }
    if (agg === 'min') {
      let minVal = nums[0]!;
      for (let i = 1; i < nums.length; i += 1) {
        if (nums[i]! < minVal) minVal = nums[i]!;
      }
      return `最小 ${minVal}`;
    }
    if (agg === 'max') {
      let maxVal = nums[0]!;
      for (let i = 1; i < nums.length; i += 1) {
        if (nums[i]! > maxVal) maxVal = nums[i]!;
      }
      return `最大 ${maxVal}`;
    }
    return null;
  }
}
