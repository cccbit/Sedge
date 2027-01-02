import { formatNumber, t } from '@sedge/i18n';
import type {
  AutoNumberDateFormat,
  AutoNumberRule,
  CurrencyCode,
  DatabaseColumn,
  DatabaseRecord,
} from './types';

/* ———— 货币与进度格式化工具 ———— */

export interface CurrencyOption {
  readonly code: CurrencyCode;
  readonly symbol: string;
  readonly label: string;
}

export const CURRENCY_OPTIONS: readonly CurrencyOption[] = [
  { code: 'CNY', symbol: '¥', label: '人民币 (CNY ¥)' },
  { code: 'USD', symbol: '$', label: '美元 (USD $)' },
  { code: 'EUR', symbol: '€', label: '欧元 (EUR €)' },
  { code: 'GBP', symbol: '£', label: '英镑 (GBP £)' },
  { code: 'JPY', symbol: '¥', label: '日元 (JPY ¥)' },
  { code: 'HKD', symbol: 'HK$', label: '港币 (HKD HK$)' },
  { code: 'TWD', symbol: 'NT$', label: '新台币 (TWD NT$)' },
  { code: 'SGD', symbol: 'S$', label: '新加坡元 (SGD S$)' },
];

export function getCurrencyOptionLabel(code: CurrencyCode): string {
  return t(`database:currencies.${code}`);
}

export function getCurrencySymbol(code: CurrencyCode = 'CNY'): string {
  return CURRENCY_OPTIONS.find((c) => c.code === code)?.symbol ?? '¥';
}

export function formatCurrencyDisplay(
  value: number,
  currencyCode: CurrencyCode = 'CNY',
  decimalPlaces = 2
): string {
  if (!Number.isFinite(value)) return '';
  const digits = Math.max(0, Math.min(4, Math.round(decimalPlaces)));
  const symbol = getCurrencySymbol(currencyCode);
  const absFormatted = formatNumber(Math.abs(value), {
    minimumFractionDigits: digits,
    maximumFractionDigits: digits,
  });
  return value < 0 ? `-${symbol}${absFormatted}` : `${symbol}${absFormatted}`;
}

export function computeProgressRatio(
  value: number,
  start = 0,
  target = 100
): number {
  const span = target - start;
  if (!Number.isFinite(value) || !Number.isFinite(span) || span === 0) return 0;
  return (value - start) / span;
}

export function formatProgressPercent(
  value: number,
  start = 0,
  target = 100,
  decimalPlaces = 0
): string {
  const pct = computeProgressRatio(value, start, target) * 100;
  const digits = Math.max(0, Math.min(2, Math.round(decimalPlaces)));
  return `${pct.toFixed(digits)}%`;
}

/* ———— 自动编号工具 ———— */

export const AUTO_NUMBER_DATE_FORMATS: ReadonlyArray<{
  value: AutoNumberDateFormat;
  label: string;
}> = [
  { value: 'YYYYMMDD', label: '20260130' },
  { value: 'YYYY-MM-DD', label: '2026-01-30' },
  { value: 'YYYY/MM/DD', label: '2026/01/30' },
  { value: 'YYYYMM', label: '202601' },
  { value: 'YYMMDD', label: '260130' },
];

export const DEFAULT_AUTO_NUMBER_RULES: readonly AutoNumberRule[] = [
  { id: 'rule_inc', type: 'auto_increment', digits: 3 },
];

function formatAutoNumberDate(dateMs: number, fmt: AutoNumberDateFormat = 'YYYYMMDD'): string {
  const d = new Date(dateMs);
  if (Number.isNaN(d.getTime())) return '';
  const yyyy = String(d.getFullYear());
  const yy = yyyy.slice(-2);
  const mm = String(d.getMonth() + 1).padStart(2, '0');
  const dd = String(d.getDate()).padStart(2, '0');
  switch (fmt) {
    case 'YYYY-MM-DD':
      return `${yyyy}-${mm}-${dd}`;
    case 'YYYY/MM/DD':
      return `${yyyy}/${mm}/${dd}`;
    case 'YYYYMM':
      return `${yyyy}${mm}`;
    case 'YYMMDD':
      return `${yy}${mm}${dd}`;
    case 'YYYYMMDD':
    default:
      return `${yyyy}${mm}${dd}`;
  }
}

export function formatAutoNumber(
  rules: readonly AutoNumberRule[] | undefined,
  sequenceNumber: number,
  createdAtMs: number
): string {
  const activeRules = rules && rules.length > 0 ? rules : DEFAULT_AUTO_NUMBER_RULES;
  return activeRules
    .map((rule) => {
      if (rule.type === 'auto_increment') {
        const digits = Math.max(1, Math.min(9, Math.round(rule.digits ?? 3)));
        return String(Math.max(1, Math.floor(sequenceNumber))).padStart(digits, '0');
      }
      if (rule.type === 'fixed_text') {
        return rule.text ?? '';
      }
      if (rule.type === 'create_date') {
        return formatAutoNumberDate(createdAtMs, rule.dateFormat ?? 'YYYYMMDD');
      }
      return '';
    })
    .join('');
}

/* ———— Excel 风格公式解析与求值引擎（无 eval，纯递归下降） ———— */

export type FormulaValue = number | string | boolean | null;

export type FormulaResult =
  | { readonly ok: true; readonly value: FormulaValue }
  | { readonly ok: false; readonly error: string };

type TokenType =
  | 'number'
  | 'string'
  | 'ident'
  | 'colref'
  | 'op'
  | 'lparen'
  | 'rparen'
  | 'comma'
  | 'eof';

interface Token {
  type: TokenType;
  value: string;
}

function tokenize(input: string): Token[] {
  const tokens: Token[] = [];
  let i = 0;
  const src = input.trim().startsWith('=') ? input.trim().slice(1) : input.trim();

  while (i < src.length) {
    const ch = src[i]!;
    if (/\s/.test(ch)) {
      i++;
      continue;
    }
    if (ch === '(') {
      tokens.push({ type: 'lparen', value: '(' });
      i++;
      continue;
    }
    if (ch === ')') {
      tokens.push({ type: 'rparen', value: ')' });
      i++;
      continue;
    }
    if (ch === ',' || ch === '，') {
      tokens.push({ type: 'comma', value: ',' });
      i++;
      continue;
    }
    if (ch === '[' || ch === '{') {
      const closeCh = ch === '[' ? ']' : '}';
      const end = src.indexOf(closeCh, i + 1);
      if (end === -1) {
        throw new Error(t('database:formulaErrors.missingClosingBracket', { char: closeCh }));
      }
      tokens.push({ type: 'colref', value: src.slice(i + 1, end).trim() });
      i = end + 1;
      continue;
    }
    if (ch === '"' || ch === "'") {
      const quote = ch;
      let str = '';
      i++;
      while (i < src.length && src[i] !== quote) {
        if (src[i] === '\\' && i + 1 < src.length) {
          str += src[i + 1];
          i += 2;
        } else {
          str += src[i];
          i++;
        }
      }
      if (i >= src.length) throw new Error(t('database:formulaErrors.unterminatedString'));
      i++;
      tokens.push({ type: 'string', value: str });
      continue;
    }
    if (/[0-9]/.test(ch) || (ch === '.' && i + 1 < src.length && /[0-9]/.test(src[i + 1]!))) {
      let numStr = '';
      let hasDot = false;
      while (i < src.length && (/[0-9]/.test(src[i]!) || (!hasDot && src[i] === '.'))) {
        if (src[i] === '.') hasDot = true;
        numStr += src[i];
        i++;
      }
      if (i < src.length && src[i] === '%') {
        i++;
        tokens.push({ type: 'number', value: String(Number(numStr) / 100) });
      } else {
        tokens.push({ type: 'number', value: numStr });
      }
      continue;
    }
    const two = src.slice(i, i + 2);
    if (two === '>=' || two === '<=' || two === '<>' || two === '!=' || two === '==' || two === '&&' || two === '||') {
      tokens.push({ type: 'op', value: two });
      i += 2;
      continue;
    }
    if ('+-*/%^&=<>!'.includes(ch)) {
      tokens.push({ type: 'op', value: ch });
      i++;
      continue;
    }
    if (/[A-Za-z_\u4e00-\u9fa5]/.test(ch)) {
      let ident = '';
      while (i < src.length && /[A-Za-z0-9_.\u4e00-\u9fa5]/.test(src[i]!)) {
        ident += src[i];
        i++;
      }
      tokens.push({ type: 'ident', value: ident });
      continue;
    }
    throw new Error(t('database:formulaErrors.unrecognizedChar', { char: ch }));
  }
  tokens.push({ type: 'eof', value: '' });
  return tokens;
}

function toNum(v: FormulaValue): number {
  if (typeof v === 'number') return Number.isFinite(v) ? v : 0;
  if (typeof v === 'boolean') return v ? 1 : 0;
  if (typeof v === 'string') {
    const cleaned = v.trim().replace(/,/g, '').replace(/%$/, '');
    if (!cleaned) return 0;
    const n = Number(cleaned);
    if (Number.isFinite(n)) return v.trim().endsWith('%') ? n / 100 : n;
  }
  return 0;
}

function toBool(v: FormulaValue): boolean {
  if (typeof v === 'boolean') return v;
  if (typeof v === 'number') return v !== 0;
  if (typeof v === 'string') {
    const s = v.trim().toLowerCase();
    return s !== '' && s !== 'false' && s !== '0';
  }
  return false;
}

function toStr(v: FormulaValue): string {
  if (v === null || v === undefined) return '';
  if (typeof v === 'boolean') return v ? 'TRUE' : 'FALSE';
  return String(v);
}

function toDateObj(v: FormulaValue): Date | null {
  if (v === null || v === undefined || v === '') return null;
  if (typeof v === 'number') {
    const d = new Date(v);
    return Number.isNaN(d.getTime()) ? null : d;
  }
  const s = String(v).trim().replace(/\//g, '-');
  const d = new Date(s);
  return Number.isNaN(d.getTime()) ? null : d;
}

function resolveColumnValue(
  refName: string,
  record: DatabaseRecord,
  columns: readonly DatabaseColumn[],
  visited: Set<string>,
  colLookup?: Map<string, DatabaseColumn>
): FormulaValue {
  const col = colLookup
    ? colLookup.get(refName)
    : columns.find((c) => c.name === refName || c.id === refName);
  if (!col) throw new Error(t('database:formulaErrors.columnNotFound', { name: refName }));
  if (col.type === 'created_time') return record.createdAt ? new Date(record.createdAt).toISOString() : '';
  if (col.type === 'updated_time') return record.updatedAt ? new Date(record.updatedAt).toISOString() : '';
  if (col.type === 'formula') {
    if (visited.has(col.id)) throw new Error(t('database:formulaErrors.circularReference'));
    visited.add(col.id);
    const sub = evaluateFormulaInternal(col.formulaExpression ?? '', record, columns, visited, colLookup);
    visited.delete(col.id);
    if (!sub.ok) throw new Error(sub.error);
    return sub.value;
  }
  const raw = record.values[col.id];
  if (raw === null || raw === undefined) return null;
  if (col.type === 'select' || col.type === 'status') {
    const opt = col.options?.find((o) => o.id === raw);
    return opt ? opt.label : String(raw);
  }
  if (col.type === 'multi_select') {
    if (Array.isArray(raw)) {
      return raw
        .map((id) => col.options?.find((o) => o.id === id)?.label ?? id)
        .join(', ');
    }
    return String(raw);
  }
  if (Array.isArray(raw)) return raw.join(', ');
  return raw;
}

function callExcelFunction(nameRaw: string, args: FormulaValue[]): FormulaValue {
  const name = nameRaw.toUpperCase();
  const nums = () => args.filter((a) => a !== null && a !== '').map(toNum);

  switch (name) {
    // 数学函数
    case 'SUM':
      return nums().reduce((a, b) => a + b, 0);
    case 'AVERAGE':
    case 'AVG': {
      const list = nums();
      return list.length ? list.reduce((a, b) => a + b, 0) / list.length : 0;
    }
    case 'MIN': {
      const list = nums();
      return list.length ? Math.min(...list) : 0;
    }
    case 'MAX': {
      const list = nums();
      return list.length ? Math.max(...list) : 0;
    }
    case 'ABS':
      return Math.abs(toNum(args[0] ?? 0));
    case 'ROUND': {
      const n = toNum(args[0] ?? 0);
      const d = Math.round(toNum(args[1] ?? 0));
      const f = Math.pow(10, d);
      return Math.round(n * f) / f;
    }
    case 'ROUNDUP': {
      const n = toNum(args[0] ?? 0);
      const d = Math.round(toNum(args[1] ?? 0));
      const f = Math.pow(10, d);
      return (n >= 0 ? Math.ceil(n * f) : Math.floor(n * f)) / f;
    }
    case 'ROUNDDOWN': {
      const n = toNum(args[0] ?? 0);
      const d = Math.round(toNum(args[1] ?? 0));
      const f = Math.pow(10, d);
      return Math.trunc(n * f) / f;
    }
    case 'INT':
      return Math.floor(toNum(args[0] ?? 0));
    case 'CEILING': {
      const n = toNum(args[0] ?? 0);
      const sig = toNum(args[1] ?? 1) || 1;
      return Math.ceil(n / sig) * sig;
    }
    case 'FLOOR': {
      const n = toNum(args[0] ?? 0);
      const sig = toNum(args[1] ?? 1) || 1;
      return Math.floor(n / sig) * sig;
    }
    case 'MOD': {
      const d = toNum(args[1] ?? 1);
      if (d === 0) throw new Error(t('database:formulaErrors.divideByZero'));
      return toNum(args[0] ?? 0) % d;
    }
    case 'POWER':
      return Math.pow(toNum(args[0] ?? 0), toNum(args[1] ?? 1));
    case 'SQRT':
      return Math.sqrt(Math.max(0, toNum(args[0] ?? 0)));
    case 'PRODUCT': {
      const list = nums();
      return list.length ? list.reduce((a, b) => a * b, 1) : 0;
    }
    case 'COUNT':
      return args.filter((a) => typeof a === 'number' && Number.isFinite(a)).length;
    case 'COUNTA':
      return args.filter((a) => a !== null && a !== '').length;
    case 'SIGN':
      return Math.sign(toNum(args[0] ?? 0));
    case 'PI':
      return Math.PI;
    case 'RAND':
      return Math.random();

    // 逻辑函数
    case 'IF':
      return toBool(args[0] ?? false) ? (args[1] ?? true) : (args[2] ?? false);
    case 'IFS': {
      for (let i = 0; i < args.length - 1; i += 2) {
        if (toBool(args[i] ?? false)) return args[i + 1] ?? null;
      }
      return null;
    }
    case 'SWITCH': {
      const target = args[0];
      for (let i = 1; i < args.length - 1; i += 2) {
        if (args[i] === target || toStr(args[i] ?? null) === toStr(target ?? null)) {
          return args[i + 1] ?? null;
        }
      }
      return args.length % 2 === 0 ? (args[args.length - 1] ?? null) : null;
    }
    case 'AND':
      return args.every(toBool);
    case 'OR':
      return args.some(toBool);
    case 'NOT':
      return !toBool(args[0] ?? false);
    case 'XOR':
      return args.filter(toBool).length % 2 === 1;
    case 'ISBLANK':
    case 'ISEMPTY':
      return args[0] === null || args[0] === undefined || args[0] === '';
    case 'ISNUMBER':
      return typeof args[0] === 'number' && Number.isFinite(args[0]);
    case 'ISTEXT':
      return typeof args[0] === 'string';

    // 文本函数
    case 'CONCAT':
    case 'CONCATENATE':
      return args.map(toStr).join('');
    case 'LEN':
      return toStr(args[0] ?? '').length;
    case 'LEFT':
      return toStr(args[0] ?? '').slice(0, Math.max(0, Math.round(toNum(args[1] ?? 1))));
    case 'RIGHT': {
      const s = toStr(args[0] ?? '');
      const n = Math.max(0, Math.round(toNum(args[1] ?? 1)));
      return n === 0 ? '' : s.slice(-n);
    }
    case 'MID': {
      const s = toStr(args[0] ?? '');
      const start = Math.max(1, Math.round(toNum(args[1] ?? 1))) - 1;
      const len = Math.max(0, Math.round(toNum(args[2] ?? s.length)));
      return s.slice(start, start + len);
    }
    case 'TRIM':
      return toStr(args[0] ?? '').trim().replace(/\s+/g, ' ');
    case 'UPPER':
      return toStr(args[0] ?? '').toUpperCase();
    case 'LOWER':
      return toStr(args[0] ?? '').toLowerCase();
    case 'FIND': {
      const needle = toStr(args[0] ?? '');
      const hay = toStr(args[1] ?? '');
      const start = Math.max(1, Math.round(toNum(args[2] ?? 1))) - 1;
      const idx = hay.indexOf(needle, start);
      return idx === -1 ? 0 : idx + 1;
    }
    case 'SEARCH': {
      const needle = toStr(args[0] ?? '').toLowerCase();
      const hay = toStr(args[1] ?? '').toLowerCase();
      const start = Math.max(1, Math.round(toNum(args[2] ?? 1))) - 1;
      const idx = hay.indexOf(needle, start);
      return idx === -1 ? 0 : idx + 1;
    }
    case 'CONTAINS':
      return toStr(args[0] ?? '').toLowerCase().includes(toStr(args[1] ?? '').toLowerCase());
    case 'SUBSTITUTE': {
      const text = toStr(args[0] ?? '');
      const oldText = toStr(args[1] ?? '');
      const newText = toStr(args[2] ?? '');
      if (!oldText) return text;
      return text.split(oldText).join(newText);
    }
    case 'REPLACE': {
      const text = toStr(args[0] ?? '');
      const start = Math.max(1, Math.round(toNum(args[1] ?? 1))) - 1;
      const count = Math.max(0, Math.round(toNum(args[2] ?? 0)));
      const repl = toStr(args[3] ?? '');
      return text.slice(0, start) + repl + text.slice(start + count);
    }
    case 'REPT':
      return toStr(args[0] ?? '').repeat(Math.max(0, Math.min(100, Math.round(toNum(args[1] ?? 0)))));
    case 'EXACT':
      return toStr(args[0] ?? '') === toStr(args[1] ?? '');
    case 'VALUE':
      return toNum(args[0] ?? 0);
    case 'TEXT': {
      const val = args[0];
      const fmt = toStr(args[1] ?? '');
      if (typeof val === 'number' && fmt.includes('%')) {
        const decMatch = /\.([0#]+)/.exec(fmt);
        const dec = decMatch ? decMatch[1]!.length : 0;
        return `${(val * 100).toFixed(dec)}%`;
      }
      if (typeof val === 'number' && fmt.includes('.')) {
        const decMatch = /\.([0#]+)/.exec(fmt);
        const dec = decMatch ? decMatch[1]!.length : 2;
        return fmt.includes(',')
          ? formatNumber(val, { minimumFractionDigits: dec, maximumFractionDigits: dec })
          : val.toFixed(dec);
      }
      return toStr(val ?? '');
    }

    // 日期函数
    case 'TODAY': {
      const now = new Date();
      const pad = (n: number) => String(n).padStart(2, '0');
      return `${now.getFullYear()}-${pad(now.getMonth() + 1)}-${pad(now.getDate())}`;
    }
    case 'NOW': {
      const now = new Date();
      const pad = (n: number) => String(n).padStart(2, '0');
      return `${now.getFullYear()}-${pad(now.getMonth() + 1)}-${pad(now.getDate())} ${pad(now.getHours())}:${pad(now.getMinutes())}`;
    }
    case 'YEAR': {
      const d = toDateObj(args[0] ?? null);
      return d ? d.getFullYear() : 0;
    }
    case 'MONTH': {
      const d = toDateObj(args[0] ?? null);
      return d ? d.getMonth() + 1 : 0;
    }
    case 'DAY': {
      const d = toDateObj(args[0] ?? null);
      return d ? d.getDate() : 0;
    }
    case 'HOUR': {
      const d = toDateObj(args[0] ?? null);
      return d ? d.getHours() : 0;
    }
    case 'MINUTE': {
      const d = toDateObj(args[0] ?? null);
      return d ? d.getMinutes() : 0;
    }
    case 'WEEKDAY': {
      const d = toDateObj(args[0] ?? null);
      return d ? (d.getDay() === 0 ? 7 : d.getDay()) : 0;
    }
    case 'DAYS': {
      const end = toDateObj(args[0] ?? null);
      const start = toDateObj(args[1] ?? null);
      if (!end || !start) return 0;
      return Math.round((end.getTime() - start.getTime()) / 86400000);
    }
    case 'DATEDIF': {
      const start = toDateObj(args[0] ?? null);
      const end = toDateObj(args[1] ?? null);
      const unit = toStr(args[2] ?? 'D').toUpperCase();
      if (!start || !end) return 0;
      const diffMs = end.getTime() - start.getTime();
      if (unit === 'Y') return end.getFullYear() - start.getFullYear();
      if (unit === 'M') {
        return (end.getFullYear() - start.getFullYear()) * 12 + (end.getMonth() - start.getMonth());
      }
      return Math.floor(diffMs / 86400000);
    }
    case 'DATEADD':
    case 'EDATE': {
      const d = toDateObj(args[0] ?? null);
      const amount = Math.round(toNum(args[1] ?? 0));
      const unit = name === 'EDATE' ? 'M' : toStr(args[2] ?? 'D').toUpperCase();
      if (!d) return '';
      const next = new Date(d.getTime());
      if (unit === 'Y') next.setFullYear(next.getFullYear() + amount);
      else if (unit === 'M') next.setMonth(next.getMonth() + amount);
      else next.setDate(next.getDate() + amount);
      const pad = (n: number) => String(n).padStart(2, '0');
      return `${next.getFullYear()}-${pad(next.getMonth() + 1)}-${pad(next.getDate())}`;
    }

    default:
      throw new Error(t('database:formulaErrors.unsupportedFunction', { name }));
  }
}

type FormulaAstNode =
  | { readonly kind: 'number'; readonly value: number }
  | { readonly kind: 'string'; readonly value: string }
  | { readonly kind: 'boolean'; readonly value: boolean }
  | { readonly kind: 'colref'; readonly name: string }
  | { readonly kind: 'unary'; readonly op: '-' | '+' | '!'; readonly arg: FormulaAstNode }
  | {
      readonly kind: 'binary';
      readonly op: string;
      readonly left: FormulaAstNode;
      readonly right: FormulaAstNode;
    }
  | {
      readonly kind: 'iferror';
      readonly primary: FormulaAstNode | null;
      readonly primaryCompileError: string | null;
      readonly fallback: FormulaAstNode | null;
    }
  | { readonly kind: 'call'; readonly name: string; readonly args: readonly FormulaAstNode[] };

const AST_CACHE_MAX = 256;
type CompiledFormulaEntry =
  | { readonly ok: true; readonly ast: FormulaAstNode }
  | { readonly ok: false; readonly error: string };

const formulaAstCache = new Map<string, CompiledFormulaEntry>();
const columnLookupCache = new WeakMap<readonly DatabaseColumn[], Map<string, DatabaseColumn>>();

function getColumnLookup(columns: readonly DatabaseColumn[]): Map<string, DatabaseColumn> {
  let map = columnLookupCache.get(columns);
  if (!map) {
    map = new Map<string, DatabaseColumn>();
    // 保持与 columns.find(c => c.name === refName || c.id === refName) 一致的先匹配优先顺序
    for (let i = columns.length - 1; i >= 0; i -= 1) {
      const col = columns[i]!;
      map.set(col.id, col);
      map.set(col.name, col);
    }
    columnLookupCache.set(columns, map);
  }
  return map;
}

function parseFormulaToAst(expression: string): FormulaAstNode {
  const tokens = tokenize(expression);
  let pos = 0;

  const peek = () => tokens[pos]!;
  const consume = () => tokens[pos++]!;

  const parseExpression = (): FormulaAstNode => parseOr();

  const parseOr = (): FormulaAstNode => {
    let left = parseAnd();
    while (peek().type === 'op' && peek().value === '||') {
      consume();
      const right = parseAnd();
      left = { kind: 'binary', op: '||', left, right };
    }
    return left;
  };

  const parseAnd = (): FormulaAstNode => {
    let left = parseComparison();
    while (peek().type === 'op' && peek().value === '&&') {
      consume();
      const right = parseComparison();
      left = { kind: 'binary', op: '&&', left, right };
    }
    return left;
  };

  const parseComparison = (): FormulaAstNode => {
    let left = parseConcat();
    while (
      peek().type === 'op' &&
      (peek().value === '=' ||
        peek().value === '==' ||
        peek().value === '!=' ||
        peek().value === '<>' ||
        peek().value === '<' ||
        peek().value === '<=' ||
        peek().value === '>' ||
        peek().value === '>=')
    ) {
      const op = consume().value;
      const right = parseConcat();
      left = { kind: 'binary', op, left, right };
    }
    return left;
  };

  const parseConcat = (): FormulaAstNode => {
    let left = parseAdditive();
    while (peek().type === 'op' && peek().value === '&') {
      consume();
      const right = parseAdditive();
      left = { kind: 'binary', op: '&', left, right };
    }
    return left;
  };

  const parseAdditive = (): FormulaAstNode => {
    let left = parseMultiplicative();
    while (peek().type === 'op' && (peek().value === '+' || peek().value === '-')) {
      const op = consume().value;
      const right = parseMultiplicative();
      left = { kind: 'binary', op, left, right };
    }
    return left;
  };

  const parseMultiplicative = (): FormulaAstNode => {
    let left = parsePower();
    while (
      peek().type === 'op' &&
      (peek().value === '*' || peek().value === '/' || peek().value === '%')
    ) {
      const op = consume().value;
      const right = parsePower();
      left = { kind: 'binary', op, left, right };
    }
    return left;
  };

  const parsePower = (): FormulaAstNode => {
    let left = parseUnary();
    while (peek().type === 'op' && peek().value === '^') {
      consume();
      const right = parseUnary();
      left = { kind: 'binary', op: '^', left, right };
    }
    return left;
  };

  const parseUnary = (): FormulaAstNode => {
    if (
      peek().type === 'op' &&
      (peek().value === '-' || peek().value === '+' || peek().value === '!')
    ) {
      const op = consume().value as '-' | '+' | '!';
      const arg = parseUnary();
      return { kind: 'unary', op, arg };
    }
    return parsePrimary();
  };

  const parsePrimary = (): FormulaAstNode => {
    const tok = peek();
    if (tok.type === 'number') {
      consume();
      return { kind: 'number', value: Number(tok.value) };
    }
    if (tok.type === 'string') {
      consume();
      return { kind: 'string', value: tok.value };
    }
    if (tok.type === 'colref') {
      consume();
      return { kind: 'colref', name: tok.value };
    }
    if (tok.type === 'lparen') {
      consume();
      const node = parseExpression();
      if (peek().type !== 'rparen') throw new Error(t('database:formulaErrors.missingRightParen'));
      consume();
      return node;
    }
    if (tok.type === 'ident') {
      consume();
      const upper = tok.value.toUpperCase();
      if (peek().type === 'lparen') {
        consume();
        if (upper === 'IFERROR') {
          const savedPos = pos;
          let primary: FormulaAstNode | null = null;
          let primaryCompileError: string | null = null;
          try {
            primary = parseExpression();
          } catch (err) {
            primaryCompileError = err instanceof Error ? err.message : t('database:formulaErrors.generic');
            pos = savedPos;
            let depth = 0;
            while (peek().type !== 'eof') {
              if (peek().type === 'lparen') depth++;
              else if (peek().type === 'rparen') {
                if (depth === 0) break;
                depth--;
              } else if (peek().type === 'comma' && depth === 0) {
                break;
              }
              consume();
            }
          }
          let fallback: FormulaAstNode | null = null;
          if (peek().type === 'comma') {
            consume();
            fallback = parseExpression();
          }
          if (peek().type !== 'rparen') throw new Error(t('database:formulaErrors.iferrorMissingRightParen'));
          consume();
          return { kind: 'iferror', primary, primaryCompileError, fallback };
        }

        const args: FormulaAstNode[] = [];
        if (peek().type !== 'rparen') {
          args.push(parseExpression());
          while (peek().type === 'comma') {
            consume();
            args.push(parseExpression());
          }
        }
        if (peek().type !== 'rparen') {
          throw new Error(t('database:formulaErrors.functionMissingRightParen', { name: tok.value }));
        }
        consume();
        return { kind: 'call', name: tok.value, args };
      }
      if (upper === 'TRUE') return { kind: 'boolean', value: true };
      if (upper === 'FALSE') return { kind: 'boolean', value: false };
      return { kind: 'colref', name: tok.value };
    }
    throw new Error(t('database:formulaErrors.unexpectedToken', { token: tok.value }));
  };

  const ast = parseExpression();
  if (peek().type !== 'eof') {
    throw new Error(t('database:formulaErrors.extraToken', { token: peek().value }));
  }
  return ast;
}

function compileFormulaCached(expression: string): CompiledFormulaEntry {
  const cached = formulaAstCache.get(expression);
  if (cached) {
    // LRU 刷新
    formulaAstCache.delete(expression);
    formulaAstCache.set(expression, cached);
    return cached;
  }
  let entry: CompiledFormulaEntry;
  try {
    entry = { ok: true, ast: parseFormulaToAst(expression) };
  } catch (err) {
    entry = {
      ok: false,
      error: err instanceof Error ? err.message : t('database:formulaErrors.generic'),
    };
  }
  formulaAstCache.set(expression, entry);
  if (formulaAstCache.size > AST_CACHE_MAX) {
    const oldestKey = formulaAstCache.keys().next().value;
    if (oldestKey !== undefined) {
      formulaAstCache.delete(oldestKey);
    }
  }
  return entry;
}

function evalFormulaAst(
  node: FormulaAstNode,
  record: DatabaseRecord,
  columns: readonly DatabaseColumn[],
  visited: Set<string>,
  colLookup: Map<string, DatabaseColumn>
): FormulaValue {
  switch (node.kind) {
    case 'number':
      return node.value;
    case 'string':
      return node.value;
    case 'boolean':
      return node.value;
    case 'colref':
      return resolveColumnValue(node.name, record, columns, visited, colLookup);
    case 'unary': {
      const val = evalFormulaAst(node.arg, record, columns, visited, colLookup);
      if (node.op === '-') return -toNum(val);
      if (node.op === '+') return toNum(val);
      return !toBool(val);
    }
    case 'binary': {
      const left = evalFormulaAst(node.left, record, columns, visited, colLookup);
      const right = evalFormulaAst(node.right, record, columns, visited, colLookup);
      switch (node.op) {
        case '||':
          return toBool(left) || toBool(right);
        case '&&':
          return toBool(left) && toBool(right);
        case '=':
        case '==':
          return typeof left === 'number' || typeof right === 'number'
            ? toNum(left) === toNum(right)
            : toStr(left) === toStr(right);
        case '!=':
        case '<>':
          return typeof left === 'number' || typeof right === 'number'
            ? toNum(left) !== toNum(right)
            : toStr(left) !== toStr(right);
        case '<':
          return toNum(left) < toNum(right);
        case '<=':
          return toNum(left) <= toNum(right);
        case '>':
          return toNum(left) > toNum(right);
        case '>=':
          return toNum(left) >= toNum(right);
        case '&':
          return toStr(left) + toStr(right);
        case '+':
          return toNum(left) + toNum(right);
        case '-':
          return toNum(left) - toNum(right);
        case '*':
          return toNum(left) * toNum(right);
        case '/': {
          const denom = toNum(right);
          if (denom === 0) throw new Error('#DIV/0!');
          return toNum(left) / denom;
        }
        case '%': {
          const denom = toNum(right);
          if (denom === 0) throw new Error('#DIV/0!');
          return toNum(left) % denom;
        }
        case '^':
          return Math.pow(toNum(left), toNum(right));
        default:
          throw new Error(t('database:formulaErrors.unsupportedOperator', { op: node.op }));
      }
    }
    case 'iferror': {
      if (node.primary === null || node.primaryCompileError !== null) {
        return node.fallback
          ? evalFormulaAst(node.fallback, record, columns, visited, colLookup)
          : '';
      }
      try {
        return evalFormulaAst(node.primary, record, columns, visited, colLookup);
      } catch {
        return node.fallback
          ? evalFormulaAst(node.fallback, record, columns, visited, colLookup)
          : '';
      }
    }
    case 'call': {
      const args: FormulaValue[] = new Array(node.args.length);
      for (let i = 0; i < node.args.length; i += 1) {
        args[i] = evalFormulaAst(node.args[i]!, record, columns, visited, colLookup);
      }
      return callExcelFunction(node.name, args);
    }
  }
}

function evaluateFormulaInternal(
  expression: string,
  record: DatabaseRecord,
  columns: readonly DatabaseColumn[],
  visited: Set<string>,
  colLookup?: Map<string, DatabaseColumn>
): FormulaResult {
  const trimmed = expression.trim();
  if (!trimmed) return { ok: true, value: null };

  const compiled = compileFormulaCached(trimmed);
  if (!compiled.ok) {
    return { ok: false, error: compiled.error };
  }

  try {
    const lookup = colLookup ?? getColumnLookup(columns);
    const value = evalFormulaAst(compiled.ast, record, columns, visited, lookup);
    return { ok: true, value };
  } catch (err) {
    return {
      ok: false,
      error: err instanceof Error ? err.message : t('database:formulaErrors.generic'),
    };
  }
}

export function evaluateFormula(
  expression: string | undefined,
  record: DatabaseRecord,
  columns: readonly DatabaseColumn[],
  selfColId?: string
): FormulaResult {
  if (!expression || !expression.trim()) return { ok: true, value: null };
  const visited = new Set<string>(selfColId ? [selfColId] : []);
  return evaluateFormulaInternal(expression, record, columns, visited, getColumnLookup(columns));
}

export function formatFormulaDisplay(result: FormulaResult): string {
  if (!result.ok) return '#ERR';
  if (result.value === null || result.value === undefined) return '';
  if (typeof result.value === 'boolean') return result.value ? 'TRUE' : 'FALSE';
  if (typeof result.value === 'number') {
    if (!Number.isFinite(result.value)) return '#ERR';
    return Number.isInteger(result.value)
      ? String(result.value)
      : String(Number(result.value.toFixed(6)));
  }
  return result.value;
}
