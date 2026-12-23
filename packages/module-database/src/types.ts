export const CURRENT_DATABASE_SCHEMA_VERSION = 1;

export type DatabaseColumnType =
  | 'title'
  | 'text'
  | 'number'
  | 'select'
  | 'multi_select'
  | 'status'
  | 'date'
  | 'checkbox'
  | 'url'
  | 'email'
  | 'phone'
  | 'rating'
  | 'created_time'
  | 'updated_time'
  | 'attachment'
  | 'relation'
  | 'formula'
  | 'auto_number'
  | 'location'
  | 'barcode'
  | 'progress'
  | 'currency';

export type NumberFormatType = 'plain' | 'percent' | 'comma';

export type DateFormatType =
  | 'YYYY/MM/DD'
  | 'YYYY-MM-DD'
  | 'YYYY年MM月DD日'
  | 'MM/DD/YYYY'
  | 'DD/MM/YYYY';

export type AutoNumberDateFormat =
  | 'YYYYMMDD'
  | 'YYYY-MM-DD'
  | 'YYYY/MM/DD'
  | 'YYYYMM'
  | 'YYMMDD';

export interface AutoNumberRule {
  id: string;
  type: 'auto_increment' | 'fixed_text' | 'create_date';
  digits?: number;
  text?: string;
  dateFormat?: AutoNumberDateFormat;
}

export type CurrencyCode = 'CNY' | 'USD' | 'EUR' | 'GBP' | 'JPY' | 'HKD' | 'TWD' | 'SGD';

export type PillColorToken =
  | 'red_1' | 'orange_1' | 'yellow_1' | 'lime_1' | 'green_1' | 'teal_1' | 'sky_1' | 'blue_1' | 'pink_1' | 'purple_1' | 'gray_1'
  | 'red_2' | 'orange_2' | 'yellow_2' | 'lime_2' | 'green_2' | 'teal_2' | 'sky_2' | 'blue_2' | 'pink_2' | 'purple_2' | 'gray_2'
  | 'red_3' | 'orange_3' | 'yellow_3' | 'lime_3' | 'green_3' | 'teal_3' | 'sky_3' | 'blue_3' | 'pink_3' | 'purple_3' | 'gray_3'
  | 'red_4' | 'orange_4' | 'yellow_4' | 'lime_4' | 'green_4' | 'teal_4' | 'sky_4' | 'blue_4' | 'pink_4' | 'purple_4' | 'gray_4'
  | 'slate'
  | 'gray'
  | 'blue'
  | 'sky'
  | 'indigo'
  | 'emerald'
  | 'lime'
  | 'teal'
  | 'yellow'
  | 'amber'
  | 'orange'
  | 'red'
  | 'rose'
  | 'pink'
  | 'fuchsia'
  | 'purple'
  | 'violet'
  | 'cyan';

export interface SelectOption {
  id: string;
  label: string;
  color: PillColorToken;
}

export type AggregationType =
  | 'none'
  | 'count'
  | 'count_all'
  | 'count_empty'
  | 'percent_filled'
  | 'sum'
  | 'avg'
  | 'min'
  | 'max'
  | 'checked_count'
  | 'checked_percent';

export interface DatabaseColumn {
  id: string;
  name: string;
  type: DatabaseColumnType;
  width?: number;
  options?: SelectOption[];
  aggregation?: AggregationType;
  numberFormat?: NumberFormatType;
  defaultValue?: CellValue;
  dateFormat?: DateFormatType;
  includeTime?: boolean;
  defaultToCreateDate?: boolean;
  formulaExpression?: string;
  autoNumberRules?: AutoNumberRule[];
  progressStart?: number;
  progressTarget?: number;
  decimalPlaces?: number;
  currencyCode?: CurrencyCode;
}

export type DatabaseViewType = 'table' | 'kanban' | 'gallery' | 'calendar' | 'list';

export type FilterOperator =
  | 'contains'
  | 'equals'
  | 'not_equals'
  | 'is_empty'
  | 'is_not_empty'
  | 'gt'
  | 'lt';

export interface FilterCondition {
  id: string;
  columnId: string;
  operator: FilterOperator;
  value: string;
}

export interface SortRule {
  columnId: string;
  direction: 'asc' | 'desc';
}

export interface GroupRule {
  columnId: string;
  direction: 'asc' | 'desc';
}

export type RowHeightType = 'compact' | 'normal' | 'medium' | 'tall' | 'auto';

export interface RowColorCondition {
  id: string;
  color: string;
  columnId: string;
  operator: FilterOperator;
  value: string;
}

export interface DatabaseView {
  id: string;
  name: string;
  type: DatabaseViewType;
  groupByColumnId?: string;
  groups?: GroupRule[];
  dateColumnId?: string;
  hiddenColumnIds?: string[];
  filters?: FilterCondition[];
  filterMatchMode?: 'and' | 'or';
  sorts?: SortRule[];
  wrapCells?: boolean;
  rowHeight?: RowHeightType;
  rowColorConditions?: RowColorCondition[];
  hideEmptyGroups?: boolean;
  galleryCoverColumnId?: string;
  galleryCoverFit?: 'cover' | 'contain';
  galleryCardSize?: 'sm' | 'md' | 'lg';
  frozenColumnCount?: number;
}

export interface DatabaseSchemaV1 {
  format: 'sedge-database-schema';
  schemaVersion: number;
  title: string;
  icon?: string;
  description?: string;
  updatedAt: string;
  columns: DatabaseColumn[];
  views: DatabaseView[];
}

/**
 * 单元格值类型：
 * - title / text / date / url / select / status: string
 * - number: number | null
 * - checkbox: boolean
 * - multi_select / attachment / relation: string[]
 */
export type CellValue = string | number | boolean | string[] | null | undefined;

export interface DatabaseRecord {
  id: string;
  createdAt?: number;
  updatedAt?: number;
  note?: string;
  values: Record<string, CellValue>;
  cellColors?: Record<string, string>;
}

export interface DatabaseBundle {
  schema: DatabaseSchemaV1;
  records: DatabaseRecord[];
}

export interface ParsedDatabaseResult {
  bundle: DatabaseBundle;
  readOnly: boolean;
  readOnlyReason?: string;
}

export interface QueryRecordsParams {
  search?: string;
  filters?: readonly FilterCondition[];
  filterMatchMode?: 'and' | 'or';
  sorts?: readonly SortRule[];
  offset?: number;
  limit?: number;
}

export interface QueryRecordsResult {
  records: DatabaseRecord[];
  totalCount: number;
}
