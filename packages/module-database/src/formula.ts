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
  const absFormatted = Math.abs(value).toLocaleString('zh-CN', {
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
        throw new Error(`缺少右括号 ${closeCh}`);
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
      if (i >= src.length) throw new Error('字符串缺少闭合引号');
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
    throw new Error(`无法识别的字符: ${ch}`);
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
  visited: Set<string>
): FormulaValue {
  const col = columns.find((c) => c.name === refName || c.id === refName);
  if (!col) throw new Error(`未找到字段: ${refName}`);
  if (col.type === 'created_time') return record.createdAt ? new Date(record.createdAt).toISOString() : '';
  if (col.type === 'updated_time') return record.updatedAt ? new Date(record.updatedAt).toISOString() : '';
  if (col.type === 'formula') {
    if (visited.has(col.id)) throw new Error('公式存在循环引用');
    visited.add(col.id);
    const sub = evaluateFormulaInternal(col.formulaExpression ?? '', record, columns, visited);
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
      if (d === 0) throw new Error('除数不能为 0');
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
          ? val.toLocaleString('zh-CN', { minimumFractionDigits: dec, maximumFractionDigits: dec })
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
      throw new Error(`不支持的函数: ${name}`);
  }
}

function evaluateFormulaInternal(
  expression: string,
  record: DatabaseRecord,
  columns: readonly DatabaseColumn[],
  visited: Set<string>
): FormulaResult {
  const trimmed = expression.trim();
  if (!trimmed) return { ok: true, value: null };

  try {
    const tokens = tokenize(trimmed);
    let pos = 0;

    const peek = () => tokens[pos]!;
    const consume = () => tokens[pos++]!;

    const parseExpression = (): FormulaValue => parseOr();

    const parseOr = (): FormulaValue => {
      let left = parseAnd();
      while (peek().type === 'op' && peek().value === '||') {
        consume();
        const right = parseAnd();
        left = toBool(left) || toBool(right);
      }
      return left;
    };

    const parseAnd = (): FormulaValue => {
      let left = parseComparison();
      while (peek().type === 'op' && peek().value === '&&') {
        consume();
        const right = parseComparison();
        left = toBool(left) && toBool(right);
      }
      return left;
    };

    const parseComparison = (): FormulaValue => {
      let left = parseConcat();
      while (
        peek().type === 'op' &&
        ['=', '==', '!=', '<>', '<', '<=', '>', '>='].includes(peek().value)
      ) {
        const op = consume().value;
        const right = parseConcat();
        if (op === '=' || op === '==') {
          left =
            typeof left === 'number' || typeof right === 'number'
              ? toNum(left) === toNum(right)
              : toStr(left) === toStr(right);
        } else if (op === '!=' || op === '<>') {
          left =
            typeof left === 'number' || typeof right === 'number'
              ? toNum(left) !== toNum(right)
              : toStr(left) !== toStr(right);
        } else if (op === '<') {
          left = toNum(left) < toNum(right);
        } else if (op === '<=') {
          left = toNum(left) <= toNum(right);
        } else if (op === '>') {
          left = toNum(left) > toNum(right);
        } else if (op === '>=') {
          left = toNum(left) >= toNum(right);
        }
      }
      return left;
    };

    const parseConcat = (): FormulaValue => {
      let left = parseAdditive();
      while (peek().type === 'op' && peek().value === '&') {
        consume();
        const right = parseAdditive();
        left = toStr(left) + toStr(right);
      }
      return left;
    };

    const parseAdditive = (): FormulaValue => {
      let left = parseMultiplicative();
      while (peek().type === 'op' && (peek().value === '+' || peek().value === '-')) {
        const op = consume().value;
        const right = parseMultiplicative();
        left = op === '+' ? toNum(left) + toNum(right) : toNum(left) - toNum(right);
      }
      return left;
    };

    const parseMultiplicative = (): FormulaValue => {
      let left = parsePower();
      while (
        peek().type === 'op' &&
        (peek().value === '*' || peek().value === '/' || peek().value === '%')
      ) {
        const op = consume().value;
        const right = parsePower();
        if (op === '*') {
          left = toNum(left) * toNum(right);
        } else if (op === '/') {
          const denom = toNum(right);
          if (denom === 0) throw new Error('#DIV/0!');
          left = toNum(left) / denom;
        } else {
          const denom = toNum(right);
          if (denom === 0) throw new Error('#DIV/0!');
          left = toNum(left) % denom;
        }
      }
      return left;
    };

    const parsePower = (): FormulaValue => {
      let left = parseUnary();
      while (peek().type === 'op' && peek().value === '^') {
        consume();
        const right = parseUnary();
        left = Math.pow(toNum(left), toNum(right));
      }
      return left;
    };

    const parseUnary = (): FormulaValue => {
      if (peek().type === 'op' && (peek().value === '-' || peek().value === '+' || peek().value === '!')) {
        const op = consume().value;
        const val = parseUnary();
        if (op === '-') return -toNum(val);
        if (op === '+') return toNum(val);
        return !toBool(val);
      }
      return parsePrimary();
    };

    const parsePrimary = (): FormulaValue => {
      const tok = peek();
      if (tok.type === 'number') {
        consume();
        return Number(tok.value);
      }
      if (tok.type === 'string') {
        consume();
        return tok.value;
      }
      if (tok.type === 'colref') {
        consume();
        return resolveColumnValue(tok.value, record, columns, visited);
      }
      if (tok.type === 'lparen') {
        consume();
        const val = parseExpression();
        if (peek().type !== 'rparen') throw new Error('缺少右括号 )');
        consume();
        return val;
      }
      if (tok.type === 'ident') {
        consume();
        const upper = tok.value.toUpperCase();
        if (peek().type === 'lparen') {
          consume();
          // IFERROR 特殊短路求值
          if (upper === 'IFERROR') {
            const savedPos = pos;
            let firstVal: FormulaValue = null;
            let failed = false;
            try {
              firstVal = parseExpression();
            } catch {
              failed = true;
              // 跳过第一个参数直到顶层逗号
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
            let fallback: FormulaValue = '';
            if (peek().type === 'comma') {
              consume();
              fallback = parseExpression();
            }
            if (peek().type !== 'rparen') throw new Error('IFERROR 缺少右括号 )');
            consume();
            return failed ? fallback : firstVal;
          }

          const args: FormulaValue[] = [];
          if (peek().type !== 'rparen') {
            args.push(parseExpression());
            while (peek().type === 'comma') {
              consume();
              args.push(parseExpression());
            }
          }
          if (peek().type !== 'rparen') throw new Error(`函数 ${tok.value} 缺少右括号 )`);
          consume();
          return callExcelFunction(tok.value, args);
        }
        if (upper === 'TRUE') return true;
        if (upper === 'FALSE') return false;
        // 允许直接通过字段名引用（无括号）
        return resolveColumnValue(tok.value, record, columns, visited);
      }
      throw new Error(`语法错误: 意外的符号 "${tok.value}"`);
    };

    const value = parseExpression();
    if (peek().type !== 'eof') {
      throw new Error(`语法错误: 多余的符号 "${peek().value}"`);
    }
    return { ok: true, value };
  } catch (err) {
    return {
      ok: false,
      error: err instanceof Error ? err.message : '公式错误',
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
  return evaluateFormulaInternal(expression, record, columns, visited);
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
