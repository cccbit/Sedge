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
  | 'relation';

export type NumberFormatType = 'plain' | 'comma' | 'cny' | 'usd' | 'percent';

export type PillColorToken =
  | 'slate'
  | 'blue'
  | 'indigo'
  | 'emerald'
  | 'amber'
  | 'rose'
  | 'purple'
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

export interface DatabaseView {
  id: string;
  name: string;
  type: DatabaseViewType;
  groupByColumnId?: string;
  dateColumnId?: string;
  hiddenColumnIds?: string[];
  filters?: FilterCondition[];
  filterMatchMode?: 'and' | 'or';
  sorts?: SortRule[];
  wrapCells?: boolean;
  hideEmptyGroups?: boolean;
  galleryCoverColumnId?: string;
  galleryCoverFit?: 'cover' | 'contain';
  galleryCardSize?: 'sm' | 'md' | 'lg';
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
