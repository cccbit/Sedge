import {
  CURRENT_DATABASE_SCHEMA_VERSION,
  type AggregationType,
  type AutoNumberDateFormat,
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

export interface PillSwatchStyle {
  readonly token: PillColorToken;
  readonly bg: string;
  readonly fg: string;
  readonly border: string;
}

/** 4 行 × 11 列标准选项色卡 */
export const PILL_PALETTE_44: readonly PillSwatchStyle[] = [
  // Row 1: 极浅柔色
  { token: 'red_1', bg: '#FDE2E2', fg: '#1F2329', border: '#F8CECE' },
  { token: 'orange_1', bg: '#FDE8D3', fg: '#1F2329', border: '#F9D8B8' },
  { token: 'yellow_1', bg: '#FBF0C9', fg: '#1F2329', border: '#F6E3A6' },
  { token: 'lime_1', bg: '#E4F0B4', fg: '#1F2329', border: '#D4E690' },
  { token: 'green_1', bg: '#D4F3D5', fg: '#1F2329', border: '#B9E8BA' },
  { token: 'teal_1', bg: '#C6F2EA', fg: '#1F2329', border: '#A5E7DC' },
  { token: 'sky_1', bg: '#C8EEFD', fg: '#1F2329', border: '#A5E2FB' },
  { token: 'blue_1', bg: '#DCE6FE', fg: '#1F2329', border: '#C0D2FD' },
  { token: 'pink_1', bg: '#FCE0EE', fg: '#1F2329', border: '#F8C6DF' },
  { token: 'purple_1', bg: '#EBE1FD', fg: '#1F2329', border: '#DAC8FB' },
  { token: 'gray_1', bg: '#EEEEEF', fg: '#1F2329', border: '#DFDFE2' },
  // Row 2: 柔和浅色
  { token: 'red_2', bg: '#FBC4C4', fg: '#1F2329', border: '#F6ADAD' },
  { token: 'orange_2', bg: '#FCC696', fg: '#1F2329', border: '#F9B275' },
  { token: 'yellow_2', bg: '#FCE082', fg: '#1F2329', border: '#F7D25E' },
  { token: 'lime_2', bg: '#C5DF67', fg: '#1F2329', border: '#B3D346' },
  { token: 'green_2', bg: '#9AE2A2', fg: '#1F2329', border: '#7DD688' },
  { token: 'teal_2', bg: '#75E6D3', fg: '#1F2329', border: '#52DBC4' },
  { token: 'sky_2', bg: '#8DD8FA', fg: '#1F2329', border: '#6BCBF7' },
  { token: 'blue_2', bg: '#B8CEFD', fg: '#1F2329', border: '#99B8FB' },
  { token: 'pink_2', bg: '#F7BCD9', fg: '#1F2329', border: '#F29EC8' },
  { token: 'purple_2', bg: '#D5BCFA', fg: '#1F2329', border: '#C29FF7' },
  { token: 'gray_2', bg: '#DCDDE0', fg: '#1F2329', border: '#CBCBD0' },
  // Row 3: 鲜明标准色
  { token: 'red_3', bg: '#F54A45', fg: '#FFFFFF', border: '#F54A45' },
  { token: 'orange_3', bg: '#EE6C00', fg: '#FFFFFF', border: '#EE6C00' },
  { token: 'yellow_3', bg: '#D99300', fg: '#FFFFFF', border: '#D99300' },
  { token: 'lime_3', bg: '#7C9600', fg: '#FFFFFF', border: '#7C9600' },
  { token: 'green_3', bg: '#33A852', fg: '#FFFFFF', border: '#33A852' },
  { token: 'teal_3', bg: '#00A88F', fg: '#FFFFFF', border: '#00A88F' },
  { token: 'sky_3', bg: '#0090C8', fg: '#FFFFFF', border: '#0090C8' },
  { token: 'blue_3', bg: '#3B74F2', fg: '#FFFFFF', border: '#3B74F2' },
  { token: 'pink_3', bg: '#DE4899', fg: '#FFFFFF', border: '#DE4899' },
  { token: 'purple_3', bg: '#9A5CE5', fg: '#FFFFFF', border: '#9A5CE5' },
  { token: 'gray_3', bg: '#646A73', fg: '#FFFFFF', border: '#646A73' },
  // Row 4: 深邃沉稳色
  { token: 'red_4', bg: '#B82822', fg: '#FFFFFF', border: '#B82822' },
  { token: 'orange_4', bg: '#A84700', fg: '#FFFFFF', border: '#A84700' },
  { token: 'yellow_4', bg: '#8F5E00', fg: '#FFFFFF', border: '#8F5E00' },
  { token: 'lime_4', bg: '#586B00', fg: '#FFFFFF', border: '#586B00' },
  { token: 'green_4', bg: '#1A6E2C', fg: '#FFFFFF', border: '#1A6E2C' },
  { token: 'teal_4', bg: '#006B5B', fg: '#FFFFFF', border: '#006B5B' },
  { token: 'sky_4', bg: '#006088', fg: '#FFFFFF', border: '#006088' },
  { token: 'blue_4', bg: '#0B4ED9', fg: '#FFFFFF', border: '#0B4ED9' },
  { token: 'pink_4', bg: '#A81E68', fg: '#FFFFFF', border: '#A81E68' },
  { token: 'purple_4', bg: '#6E22E8', fg: '#FFFFFF', border: '#6E22E8' },
  { token: 'gray_4', bg: '#373C43', fg: '#FFFFFF', border: '#373C43' },
];

const PILL_SWATCH_MAP: Record<string, PillSwatchStyle> = Object.fromEntries([
  ...PILL_PALETTE_44.map((item) => [item.token, item]),
  // 兼容旧版颜色 token，映射到对应的柔和浅色
  ['blue', { token: 'blue', bg: '#DCE6FE', fg: '#1F2329', border: '#C0D2FD' }],
  ['sky', { token: 'sky', bg: '#C8EEFD', fg: '#1F2329', border: '#A5E2FB' }],
  ['indigo', { token: 'indigo', bg: '#DCE6FE', fg: '#1F2329', border: '#C0D2FD' }],
  ['emerald', { token: 'emerald', bg: '#D4F3D5', fg: '#1F2329', border: '#B9E8BA' }],
  ['lime', { token: 'lime', bg: '#E4F0B4', fg: '#1F2329', border: '#D4E690' }],
  ['teal', { token: 'teal', bg: '#C6F2EA', fg: '#1F2329', border: '#A5E7DC' }],
  ['cyan', { token: 'cyan', bg: '#C6F2EA', fg: '#1F2329', border: '#A5E7DC' }],
  ['yellow', { token: 'yellow', bg: '#FBF0C9', fg: '#1F2329', border: '#F6E3A6' }],
  ['amber', { token: 'amber', bg: '#FBF0C9', fg: '#1F2329', border: '#F6E3A6' }],
  ['orange', { token: 'orange', bg: '#FDE8D3', fg: '#1F2329', border: '#F9D8B8' }],
  ['red', { token: 'red', bg: '#FDE2E2', fg: '#1F2329', border: '#F8CECE' }],
  ['rose', { token: 'rose', bg: '#FCE0EE', fg: '#1F2329', border: '#F8C6DF' }],
  ['pink', { token: 'pink', bg: '#FCE0EE', fg: '#1F2329', border: '#F8C6DF' }],
  ['fuchsia', { token: 'fuchsia', bg: '#FCE0EE', fg: '#1F2329', border: '#F8C6DF' }],
  ['purple', { token: 'purple', bg: '#EBE1FD', fg: '#1F2329', border: '#DAC8FB' }],
  ['violet', { token: 'violet', bg: '#EBE1FD', fg: '#1F2329', border: '#DAC8FB' }],
  ['slate', { token: 'slate', bg: '#EEEEEF', fg: '#1F2329', border: '#DFDFE2' }],
  ['gray', { token: 'gray', bg: '#EEEEEF', fg: '#1F2329', border: '#DFDFE2' }],
]);

export function getPillSwatchStyle(color?: string): PillSwatchStyle {
  return (color && PILL_SWATCH_MAP[color]) || PILL_SWATCH_MAP.blue_1!;
}

export const PILL_COLOR_CLASSES: Record<PillColorToken, string> = {
  red_1: 'bg-[#FDE2E2] text-[#1F2329] border-[#F8CECE]',
  orange_1: 'bg-[#FDE8D3] text-[#1F2329] border-[#F9D8B8]',
  yellow_1: 'bg-[#FBF0C9] text-[#1F2329] border-[#F6E3A6]',
  lime_1: 'bg-[#E4F0B4] text-[#1F2329] border-[#D4E690]',
  green_1: 'bg-[#D4F3D5] text-[#1F2329] border-[#B9E8BA]',
  teal_1: 'bg-[#C6F2EA] text-[#1F2329] border-[#A5E7DC]',
  sky_1: 'bg-[#C8EEFD] text-[#1F2329] border-[#A5E2FB]',
  blue_1: 'bg-[#DCE6FE] text-[#1F2329] border-[#C0D2FD]',
  pink_1: 'bg-[#FCE0EE] text-[#1F2329] border-[#F8C6DF]',
  purple_1: 'bg-[#EBE1FD] text-[#1F2329] border-[#DAC8FB]',
  gray_1: 'bg-[#EEEEEF] text-[#1F2329] border-[#DFDFE2]',
  red_2: 'bg-[#FBC4C4] text-[#1F2329] border-[#F6ADAD]',
  orange_2: 'bg-[#FCC696] text-[#1F2329] border-[#F9B275]',
  yellow_2: 'bg-[#FCE082] text-[#1F2329] border-[#F7D25E]',
  lime_2: 'bg-[#C5DF67] text-[#1F2329] border-[#B3D346]',
  green_2: 'bg-[#9AE2A2] text-[#1F2329] border-[#7DD688]',
  teal_2: 'bg-[#75E6D3] text-[#1F2329] border-[#52DBC4]',
  sky_2: 'bg-[#8DD8FA] text-[#1F2329] border-[#6BCBF7]',
  blue_2: 'bg-[#B8CEFD] text-[#1F2329] border-[#99B8FB]',
  pink_2: 'bg-[#F7BCD9] text-[#1F2329] border-[#F29EC8]',
  purple_2: 'bg-[#D5BCFA] text-[#1F2329] border-[#C29FF7]',
  gray_2: 'bg-[#DCDDE0] text-[#1F2329] border-[#CBCBD0]',
  red_3: 'bg-[#F54A45] text-white border-[#F54A45]',
  orange_3: 'bg-[#EE6C00] text-white border-[#EE6C00]',
  yellow_3: 'bg-[#D99300] text-white border-[#D99300]',
  lime_3: 'bg-[#7C9600] text-white border-[#7C9600]',
  green_3: 'bg-[#33A852] text-white border-[#33A852]',
  teal_3: 'bg-[#00A88F] text-white border-[#00A88F]',
  sky_3: 'bg-[#0090C8] text-white border-[#0090C8]',
  blue_3: 'bg-[#3B74F2] text-white border-[#3B74F2]',
  pink_3: 'bg-[#DE4899] text-white border-[#DE4899]',
  purple_3: 'bg-[#9A5CE5] text-white border-[#9A5CE5]',
  gray_3: 'bg-[#646A73] text-white border-[#646A73]',
  red_4: 'bg-[#B82822] text-white border-[#B82822]',
  orange_4: 'bg-[#A84700] text-white border-[#A84700]',
  yellow_4: 'bg-[#8F5E00] text-white border-[#8F5E00]',
  lime_4: 'bg-[#586B00] text-white border-[#586B00]',
  green_4: 'bg-[#1A6E2C] text-white border-[#1A6E2C]',
  teal_4: 'bg-[#006B5B] text-white border-[#006B5B]',
  sky_4: 'bg-[#006088] text-white border-[#006088]',
  blue_4: 'bg-[#0B4ED9] text-white border-[#0B4ED9]',
  pink_4: 'bg-[#A81E68] text-white border-[#A81E68]',
  purple_4: 'bg-[#6E22E8] text-white border-[#6E22E8]',
  gray_4: 'bg-[#373C43] text-white border-[#373C43]',
  slate: 'bg-[#EEEEEF] text-[#1F2329] border-[#DFDFE2]',
  gray: 'bg-[#EEEEEF] text-[#1F2329] border-[#DFDFE2]',
  blue: 'bg-[#DCE6FE] text-[#1F2329] border-[#C0D2FD]',
  sky: 'bg-[#C8EEFD] text-[#1F2329] border-[#A5E2FB]',
  indigo: 'bg-[#DCE6FE] text-[#1F2329] border-[#C0D2FD]',
  emerald: 'bg-[#D4F3D5] text-[#1F2329] border-[#B9E8BA]',
  lime: 'bg-[#E4F0B4] text-[#1F2329] border-[#D4E690]',
  teal: 'bg-[#C6F2EA] text-[#1F2329] border-[#A5E7DC]',
  yellow: 'bg-[#FBF0C9] text-[#1F2329] border-[#F6E3A6]',
  amber: 'bg-[#FBF0C9] text-[#1F2329] border-[#F6E3A6]',
  orange: 'bg-[#FDE8D3] text-[#1F2329] border-[#F9D8B8]',
  red: 'bg-[#FDE2E2] text-[#1F2329] border-[#F8CECE]',
  rose: 'bg-[#FCE0EE] text-[#1F2329] border-[#F8C6DF]',
  pink: 'bg-[#FCE0EE] text-[#1F2329] border-[#F8C6DF]',
  fuchsia: 'bg-[#FCE0EE] text-[#1F2329] border-[#F8C6DF]',
  purple: 'bg-[#EBE1FD] text-[#1F2329] border-[#DAC8FB]',
  violet: 'bg-[#EBE1FD] text-[#1F2329] border-[#DAC8FB]',
  cyan: 'bg-[#C6F2EA] text-[#1F2329] border-[#A5E7DC]',
};

export const COLUMN_TYPE_LABELS: Record<DatabaseColumnType, string> = {
  title: '主键标题',
  text: '文本',
  number: '数值',
  select: '单选',
  multi_select: '多选',
  status: '单选',
  date: '日期',
  checkbox: '复选框',
  url: '超链接',
  email: '邮箱',
  phone: '电话',
  rating: '评分',
  created_time: '创建时间',
  updated_time: '更新时间',
  attachment: '附件',
  relation: '关联文档',
  formula: '公式',
  auto_number: '自动编号',
  location: '地理位置',
  barcode: '条码',
  progress: '进度',
  currency: '货币',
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
        { id: titleColId, name: '文本', type: 'title', width: 240 },
        {
          id: statusColId,
          name: '单选',
          type: 'select',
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
        { id: createUlid('view'), name: '表格', type: 'table' },
        { id: createUlid('view'), name: '状态看板', type: 'kanban', groupByColumnId: statusColId },
        { id: createUlid('view'), name: '画册', type: 'gallery' },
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
    'formula',
    'auto_number',
    'location',
    'barcode',
    'progress',
    'currency',
  ];
  const parsedType: DatabaseColumnType = validTypes.includes(typeRaw as DatabaseColumnType)
    ? (typeRaw as DatabaseColumnType)
    : 'text';
  const type: DatabaseColumnType = parsedType === 'status' ? 'select' : parsedType;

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
            : 'blue_1',
      }));
  } else if (parsedType === 'status') {
    options = [...DEFAULT_STATUS_OPTIONS];
  } else if (type === 'select' || type === 'multi_select') {
    options = [];
  }

  const autoNumberRules = Array.isArray(raw.autoNumberRules)
    ? raw.autoNumberRules
        .filter((r): r is Record<string, unknown> => Boolean(r && typeof r === 'object'))
        .map((r) => ({
          id: typeof r.id === 'string' && r.id ? r.id : createUlid('rule'),
          type:
            r.type === 'fixed_text' || r.type === 'create_date' || r.type === 'auto_increment'
              ? (r.type as 'auto_increment' | 'fixed_text' | 'create_date')
              : ('auto_increment' as const),
          digits: typeof r.digits === 'number' ? r.digits : undefined,
          text: typeof r.text === 'string' ? r.text : undefined,
          dateFormat:
            r.dateFormat === 'YYYYMMDD' ||
            r.dateFormat === 'YYYY-MM-DD' ||
            r.dateFormat === 'YYYY/MM/DD' ||
            r.dateFormat === 'YYYYMM' ||
            r.dateFormat === 'YYMMDD'
              ? (r.dateFormat as AutoNumberDateFormat)
              : undefined,
        }))
    : undefined;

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
      raw.numberFormat === 'comma' || raw.numberFormat === 'percent'
        ? raw.numberFormat
        : 'plain',
    defaultValue:
      raw.defaultValue !== undefined && raw.defaultValue !== null
        ? (raw.defaultValue as CellValue)
        : undefined,
    dateFormat:
      raw.dateFormat === 'YYYY/MM/DD' ||
      raw.dateFormat === 'YYYY-MM-DD' ||
      raw.dateFormat === 'YYYY年MM月DD日' ||
      raw.dateFormat === 'MM/DD/YYYY' ||
      raw.dateFormat === 'DD/MM/YYYY'
        ? raw.dateFormat
        : undefined,
    includeTime: typeof raw.includeTime === 'boolean' ? raw.includeTime : undefined,
    defaultToCreateDate:
      typeof raw.defaultToCreateDate === 'boolean' ? raw.defaultToCreateDate : undefined,
    formulaExpression: typeof raw.formulaExpression === 'string' ? raw.formulaExpression : undefined,
    autoNumberRules,
    progressStart: typeof raw.progressStart === 'number' ? raw.progressStart : undefined,
    progressTarget: typeof raw.progressTarget === 'number' ? raw.progressTarget : undefined,
    decimalPlaces: typeof raw.decimalPlaces === 'number' ? raw.decimalPlaces : undefined,
    currencyCode:
      raw.currencyCode === 'CNY' ||
      raw.currencyCode === 'USD' ||
      raw.currencyCode === 'EUR' ||
      raw.currencyCode === 'GBP' ||
      raw.currencyCode === 'JPY' ||
      raw.currencyCode === 'HKD' ||
      raw.currencyCode === 'TWD' ||
      raw.currencyCode === 'SGD'
        ? raw.currencyCode
        : undefined,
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
        : [{ id: 'col_title', name: '文本', type: 'title' as const, width: 240 }];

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
            groups: Array.isArray(v.groups)
              ? (v.groups as Array<Record<string, unknown>>)
                  .filter((g) => typeof g?.columnId === 'string' && g.columnId.length > 0)
                  .map((g) => ({
                    columnId: g.columnId as string,
                    direction: g.direction === 'desc' ? 'desc' : 'asc',
                  }))
              : [],
            dateColumnId:
              typeof v.dateColumnId === 'string' ? v.dateColumnId : undefined,
            hiddenColumnIds: Array.isArray(v.hiddenColumnIds)
              ? (v.hiddenColumnIds as string[])
              : [],
            filters: Array.isArray(v.filters) ? (v.filters as FilterCondition[]) : [],
            filterMatchMode: v.filterMatchMode === 'or' ? 'or' : 'and',
            sorts: Array.isArray(v.sorts) ? (v.sorts as SortRule[]) : [],
            wrapCells: v.wrapCells === true,
            rowHeight:
              v.rowHeight === 'compact' ||
              v.rowHeight === 'medium' ||
              v.rowHeight === 'tall' ||
              v.rowHeight === 'auto'
                ? v.rowHeight
                : 'normal',
            rowColorConditions: Array.isArray(v.rowColorConditions)
              ? (v.rowColorConditions as Array<Record<string, unknown>>)
                  .filter(
                    (c) =>
                      typeof c?.id === 'string' &&
                      typeof c?.color === 'string' &&
                      typeof c?.columnId === 'string' &&
                      typeof c?.operator === 'string'
                  )
                  .map((c) => ({
                    id: c.id as string,
                    color: c.color as string,
                    columnId: c.columnId as string,
                    operator: c.operator as FilterCondition['operator'],
                    value: typeof c.value === 'string' ? c.value : '',
                  }))
              : [],
            hideEmptyGroups: v.hideEmptyGroups === true,
            galleryCoverColumnId:
              typeof v.galleryCoverColumnId === 'string' ? v.galleryCoverColumnId : undefined,
            galleryCoverFit: v.galleryCoverFit === 'contain' ? 'contain' : 'cover',
            galleryCardSize:
              v.galleryCardSize === 'sm' || v.galleryCardSize === 'lg' ? v.galleryCardSize : 'md',
          }))
        : [{ id: 'v_table', name: '表格', type: 'table' }];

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
      cellColors:
        r.cellColors && typeof r.cellColors === 'object'
          ? { ...(r.cellColors as Record<string, string>) }
          : undefined,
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
  format: DatabaseColumn['numberFormat'] = 'plain',
  decimalPlaces?: number
): string {
  if (!Number.isFinite(value)) return '';
  const hasDp = typeof decimalPlaces === 'number' && Number.isFinite(decimalPlaces);
  const dp = hasDp ? Math.max(0, Math.min(6, Math.round(decimalPlaces))) : undefined;
  switch (format) {
    case 'comma':
      return dp !== undefined
        ? value.toLocaleString('zh-CN', {
            minimumFractionDigits: dp,
            maximumFractionDigits: dp,
          })
        : value.toLocaleString('zh-CN');
    case 'percent':
      return dp !== undefined
        ? `${(value * 100).toFixed(dp)}%`
        : `${Number((value * 100).toFixed(2))}%`;
    default:
      return dp !== undefined ? value.toFixed(dp) : String(value);
  }
}

export function formatCellToString(col: DatabaseColumn, val: CellValue): string {
  if (val === null || val === undefined) return '';
  if (col.type === 'checkbox') return val ? 'true' : 'false';
  if (col.type === 'number' && typeof val === 'number') {
    return formatNumberDisplay(val, col.numberFormat, col.decimalPlaces);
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

export function matchesFilter(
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
      return `填写 ${filled}`;
    }

    if (agg === 'count_empty') {
      const empty = records.filter((r) => !isFilled(r.values[columnId])).length;
      return `未填 ${empty}`;
    }

    if (agg === 'percent_filled') {
      if (records.length === 0) return '0%';
      const filled = records.filter((r) => isFilled(r.values[columnId])).length;
      return `填写率 ${Math.round((filled / records.length) * 100)}%`;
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
