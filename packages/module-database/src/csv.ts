import { t } from '@sedge/i18n';
import { formatCellToString } from './repository';
import type {
  CellValue,
  DatabaseBundle,
  DatabaseColumn,
  DatabaseColumnType,
  DatabaseRecord,
  PillColorToken,
} from './types';
import { createUlid } from './ulid';

const AUTO_COLORS: PillColorToken[] = ['blue_1', 'green_1', 'yellow_1', 'purple_1', 'pink_1', 'teal_1', 'sky_1'];

/**
 * 标准 RFC 4180 CSV 解析器（完整支持双引号转义、字段内逗号、字段内换行与 UTF-8 BOM）
 */
export function parseCsv(input: string): string[][] {
  const clean = input.replace(/^\uFEFF/, '');
  const rows: string[][] = [];
  let row: string[] = [];
  let field = '';
  let inQuotes = false;

  for (let i = 0; i < clean.length; i += 1) {
    const ch = clean[i]!;
    const next = clean[i + 1];

    if (inQuotes) {
      if (ch === '"') {
        if (next === '"') {
          field += '"';
          i += 1;
        } else {
          inQuotes = false;
        }
      } else {
        field += ch;
      }
      continue;
    }

    if (ch === '"' && field.length === 0) {
      inQuotes = true;
    } else if (ch === ',') {
      row.push(field);
      field = '';
    } else if (ch === '\r') {
      if (next === '\n') i += 1;
      row.push(field);
      rows.push(row);
      row = [];
      field = '';
    } else if (ch === '\n') {
      row.push(field);
      rows.push(row);
      row = [];
      field = '';
    } else {
      field += ch;
    }
  }

  if (field.length > 0 || row.length > 0) {
    row.push(field);
    rows.push(row);
  }

  return rows.filter((r) => !(r.length === 1 && r[0]!.trim() === ''));
}

function neutralizeCsvFormula(value: string): string {
  if (!value) return value;
  const first = value[0]!;
  if (first === '=' || first === '@' || first === '\t' || first === '\r') {
    return `'${value}`;
  }
  if ((first === '+' || first === '-') && !/^[+-]\d+(?:\.\d+)?$/.test(value.trim())) {
    return `'${value}`;
  }
  return value;
}

function escapeCsvCell(value: string): string {
  const safe = neutralizeCsvFormula(value);
  if (/[",\r\n]/.test(safe)) {
    return `"${safe.replace(/"/g, '""')}"`;
  }
  return safe;
}

/**
 * 标准 RFC 4180 UTF-8 CSV 导出器
 */
export function serializeCsv(
  columns: readonly DatabaseColumn[],
  records: readonly DatabaseRecord[]
): string {
  const header = columns.map((c) => escapeCsvCell(c.name)).join(',');
  const lines = [header];
  for (const rec of records) {
    const line = columns
      .map((c) => escapeCsvCell(formatCellToString(c, rec.values[c.id])))
      .join(',');
    lines.push(line);
  }
  return lines.join('\r\n') + '\r\n';
}

export interface InferredCsvColumn {
  index: number;
  headerName: string;
  inferredType: DatabaseColumnType;
  sampleValues: string[];
}

/**
 * 根据 CSV 表头与样本行自动推断字段类型（title / number / checkbox / date / url / select / text）
 */
export function inferColumnsFromCsv(rows: string[][]): InferredCsvColumn[] {
  if (rows.length === 0) return [];
  const headers = rows[0]!;
  const dataRows = rows.slice(1);

  return headers.map((header, colIdx) => {
    const samples = dataRows
      .map((r) => (r[colIdx] ?? '').trim())
      .filter((v) => v.length > 0);

    let inferredType: DatabaseColumnType = colIdx === 0 ? 'title' : 'text';
    if (colIdx > 0 && samples.length > 0) {
      const allBool = samples.every((s) => /^(true|false|是|否|yes|no)$/i.test(s));
      const allNum = samples.every((s) => /^-?\d+(?:\.\d+)?$/.test(s));
      const allDate = samples.every((s) => /^\d{4}-\d{2}-\d{2}/.test(s));
      const allUrl = samples.every((s) => /^https?:\/\//i.test(s));
      const uniqueCount = new Set(samples).size;

      if (allBool) inferredType = 'checkbox';
      else if (allNum) inferredType = 'number';
      else if (allDate) inferredType = 'date';
      else if (allUrl) inferredType = 'url';
      else if (samples.length >= 3 && uniqueCount <= Math.min(8, Math.ceil(samples.length * 0.5))) {
        inferredType = 'select';
      }
    }

    return {
      index: colIdx,
      headerName: header.trim() || t('database:csv.defaultColumnName', { index: colIdx + 1 }),
      inferredType,
      sampleValues: samples.slice(0, 3),
    };
  });
}

/**
 * 将解析后的 CSV 导入到现有数据库（自动按名称匹配列或创建新列，单选列自动生成稳定 optionId）
 */
export function importCsvIntoDatabase(
  bundle: DatabaseBundle,
  csvText: string
): { bundle: DatabaseBundle; importedCount: number } {
  const rows = parseCsv(csvText);
  if (rows.length < 2) return { bundle, importedCount: 0 };

  const inferred = inferColumnsFromCsv(rows);
  const nextColumns: DatabaseColumn[] = bundle.schema.columns.map((c) => ({
    ...c,
    ...(c.options ? { options: [...c.options] } : {}),
  }));

  const colMapping: DatabaseColumn[] = inferred.map((inf) => {
    const existing = nextColumns.find(
      (c) => c.name.trim().toLowerCase() === inf.headerName.toLowerCase()
    );
    if (existing) return existing;

    const newCol: DatabaseColumn = {
      id: createUlid('col'),
      name: inf.headerName,
      type: inf.inferredType === 'title' && nextColumns.some((c) => c.type === 'title')
        ? 'text'
        : inf.inferredType,
      width: inf.inferredType === 'title' ? 220 : 150,
      ...(inf.inferredType === 'select' || inf.inferredType === 'multi_select'
        ? { options: [] }
        : {}),
    };
    nextColumns.push(newCol);
    return newCol;
  });

  const now = Date.now();
  const addedRecords: DatabaseRecord[] = [];

  for (const dataRow of rows.slice(1)) {
    const values: Record<string, CellValue> = {};
    for (let i = 0; i < colMapping.length; i += 1) {
      const col = colMapping[i]!;
      const raw = (dataRow[i] ?? '').trim();
      if (!raw) continue;

      if (col.type === 'number') {
        const n = Number(raw);
        values[col.id] = Number.isFinite(n) ? n : null;
      } else if (col.type === 'checkbox') {
        values[col.id] = /^(true|是|yes|1)$/i.test(raw);
      } else if (col.type === 'select' || col.type === 'status') {
        col.options = col.options ?? [];
        let opt = col.options.find((o) => o.label === raw || o.id === raw);
        if (!opt) {
          opt = {
            id: createUlid('opt'),
            label: raw,
            color: AUTO_COLORS[col.options.length % AUTO_COLORS.length]!,
          };
          col.options.push(opt);
        }
        values[col.id] = opt.id;
      } else if (col.type === 'multi_select') {
        col.options = col.options ?? [];
        const parts = raw.split(/[,，;；]/).map((s) => s.trim()).filter(Boolean);
        const ids: string[] = [];
        for (const p of parts) {
          let opt = col.options.find((o) => o.label === p || o.id === p);
          if (!opt) {
            opt = {
              id: createUlid('opt'),
              label: p,
              color: AUTO_COLORS[col.options.length % AUTO_COLORS.length]!,
            };
            col.options.push(opt);
          }
          ids.push(opt.id);
        }
        values[col.id] = ids;
      } else if (col.type === 'relation' || col.type === 'attachment') {
        values[col.id] = raw.split(/[,，]/).map((s) => s.trim()).filter(Boolean);
      } else {
        values[col.id] = raw;
      }
    }
    addedRecords.push({
      id: createUlid('rec'),
      createdAt: now,
      updatedAt: now,
      values,
    });
  }

  return {
    bundle: {
      schema: { ...bundle.schema, columns: nextColumns },
      records: [...bundle.records, ...addedRecords],
    },
    importedCount: addedRecords.length,
  };
}
