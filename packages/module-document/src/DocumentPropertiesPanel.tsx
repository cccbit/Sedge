import React, { useEffect, useLayoutEffect, useMemo, useRef, useState } from 'react';
import { createPortal } from 'react-dom';
import { useTranslation } from '@sedge/i18n';
import {
  AlignLeft,
  Calendar,
  CalendarClock,
  Check,
  CheckSquare,
  ChevronDown,
  ChevronLeft,
  ChevronRight,
  Clock,
  Code2,
  Hash,
  List,
  Pencil,
  Plus,
  Trash2,
  X,
} from 'lucide-react';
import {
  convertDocumentPropertyType,
  type DocumentPropertyType,
  type RichDocumentProperty,
} from './schema';

export interface DocumentPropertiesPanelProps {
  readonly properties: readonly RichDocumentProperty[];
  readonly editable: boolean;
  readonly onChange: (nextProperties: RichDocumentProperty[]) => void;
  /** 是否显示右上角「源码 / 完成」切换按钮（Markdown YAML Front Matter 模式开启） */
  readonly allowYamlSource?: boolean;
  /** 源码模式下的原始 YAML 文本（不含首尾 ---） */
  readonly yamlSourceText?: string;
  /** 源码模式提交保存回调；返回错误消息字符串时留在源码态并提示 */
  readonly onApplyYamlSource?: (nextYaml: string) => string | null;
  /** 当存在暂不支持可视化编辑的高级嵌套 YAML 字段时展示轻量提示 */
  readonly advancedYamlFieldCount?: number;
  /** 默认是否折叠 */
  readonly defaultCollapsed?: boolean;
}

const PROPERTY_TYPE_OPTIONS: ReadonlyArray<{
  readonly type: DocumentPropertyType;
  readonly labelKey: string;
  readonly icon: React.ComponentType<{ className?: string }>;
}> = [
  { type: 'text', labelKey: 'properties.types.text', icon: AlignLeft },
  { type: 'list', labelKey: 'properties.types.list', icon: List },
  { type: 'number', labelKey: 'properties.types.number', icon: Hash },
  { type: 'checkbox', labelKey: 'properties.types.checkbox', icon: CheckSquare },
  { type: 'date', labelKey: 'properties.types.date', icon: Calendar },
  { type: 'datetime', labelKey: 'properties.types.datetime', icon: CalendarClock },
];

const WEEKDAY_KEYS = ['mon', 'tue', 'wed', 'thu', 'fri', 'sat', 'sun'] as const;

const TIME_OPTIONS: readonly string[] = Array.from({ length: 48 }, (_, idx) => {
  const h = Math.floor(idx / 2);
  const m = idx % 2 === 0 ? '00' : '30';
  return `${String(h).padStart(2, '0')}:${m}`;
});

function pad2(n: number): string {
  return String(Math.max(0, Math.floor(n))).padStart(2, '0');
}

function toIsoDate(year: number, monthIndex: number, day: number): string {
  return `${year}-${pad2(monthIndex + 1)}-${pad2(day)}`;
}

function getTodayIsoDate(): string {
  const d = new Date();
  return toIsoDate(d.getFullYear(), d.getMonth(), d.getDate());
}

function getNowTimeStr(): string {
  const d = new Date();
  return `${pad2(d.getHours())}:${pad2(d.getMinutes())}`;
}

function parseDateParts(raw: string): { dateIso: string; timeStr: string } {
  const trimmed = raw.trim();
  const dtMatch = /^(\d{4}-\d{2}-\d{2})[T ](\d{2}:\d{2})/.exec(trimmed);
  if (dtMatch) {
    return { dateIso: dtMatch[1]!, timeStr: dtMatch[2]! };
  }
  const dMatch = /^(\d{4}-\d{2}-\d{2})$/.exec(trimmed);
  if (dMatch) {
    return { dateIso: dMatch[1]!, timeStr: '09:00' };
  }
  return { dateIso: '', timeStr: '09:00' };
}

function parseIsoYearMonth(isoDate: string): { year: number; monthIndex: number } {
  const m = /^(\d{4})-(\d{2})-(\d{2})$/.exec(isoDate);
  if (m) {
    const year = Number(m[1]);
    const monthIndex = Number(m[2]) - 1;
    if (Number.isFinite(year) && monthIndex >= 0 && monthIndex <= 11) {
      return { year, monthIndex };
    }
  }
  const now = new Date();
  return { year: now.getFullYear(), monthIndex: now.getMonth() };
}

function buildCalendarCells(
  year: number,
  monthIndex: number
): Array<{ readonly iso: string; readonly day: number; readonly inMonth: boolean }> {
  const firstDay = new Date(year, monthIndex, 1);
  // 周一为一周第一天（0..6）
  const startWeekday = (firstDay.getDay() + 6) % 7;
  const daysInMonth = new Date(year, monthIndex + 1, 0).getDate();
  const prevMonthDays = new Date(year, monthIndex, 0).getDate();

  const cells: Array<{ readonly iso: string; readonly day: number; readonly inMonth: boolean }> = [];
  for (let i = startWeekday - 1; i >= 0; i--) {
    const d = prevMonthDays - i;
    const prevDate = new Date(year, monthIndex - 1, d);
    cells.push({
      iso: toIsoDate(prevDate.getFullYear(), prevDate.getMonth(), prevDate.getDate()),
      day: d,
      inMonth: false,
    });
  }
  for (let d = 1; d <= daysInMonth; d++) {
    cells.push({
      iso: toIsoDate(year, monthIndex, d),
      day: d,
      inMonth: true,
    });
  }
  const remain = 42 - cells.length;
  for (let d = 1; d <= remain; d++) {
    const nextDate = new Date(year, monthIndex + 1, d);
    cells.push({
      iso: toIsoDate(nextDate.getFullYear(), nextDate.getMonth(), nextDate.getDate()),
      day: d,
      inMonth: false,
    });
  }
  return cells;
}

function isPropertyValueEmpty(prop: RichDocumentProperty): boolean {
  const v = prop.value;
  if (v === '' || v === null || v === undefined) return true;
  if (Array.isArray(v)) return v.length === 0;
  return false;
}

function PropertyTypeIcon({
  type,
  className = 'h-3.5 w-3.5 shrink-0',
}: {
  type: DocumentPropertyType;
  className?: string;
}) {
  const found = PROPERTY_TYPE_OPTIONS.find((item) => item.type === type);
  const Icon = found?.icon ?? AlignLeft;
  return <Icon className={className} />;
}

interface ListPropertyEditorProps {
  readonly values: readonly string[];
  readonly editable: boolean;
  readonly onChange: (next: string[]) => void;
}

function ListPropertyEditor({ values, editable, onChange }: ListPropertyEditorProps) {
  const { t } = useTranslation('document');
  const [draft, setDraft] = useState('');

  const commitDraft = (raw: string) => {
    const items = raw
      .split(/[,，\n]+/)
      .map((s) => s.trim())
      .filter(Boolean);
    if (items.length === 0) return;
    onChange([...values, ...items]);
    setDraft('');
  };

  return (
    <div className="flex min-h-[26px] flex-wrap items-center gap-1.5 py-0.5">
      {values.map((tag, tagIdx) => (
        <span
          key={`${tag}-${tagIdx}`}
          className="inline-flex items-center gap-1 rounded-full border border-[var(--border-subtle)] bg-[var(--bg-hover)] px-2.5 py-0.5 text-[12px] leading-tight text-[var(--fg-secondary)]"
        >
          <span>{tag}</span>
          {editable && (
            <button
              type="button"
              onClick={() => onChange(values.filter((_, i) => i !== tagIdx))}
              className="rounded-full p-0.5 text-[var(--fg-muted)] transition-colors hover:bg-[var(--border-default)]/70 hover:text-[var(--fg-primary)] cursor-pointer"
              title={t('properties.removeTag')}
            >
              <X className="h-2.5 w-2.5" />
            </button>
          )}
        </span>
      ))}
      {editable && (
        <input
          type="text"
          value={draft}
          onChange={(e) => setDraft(e.target.value)}
          onBlur={() => {
            if (draft.trim()) commitDraft(draft);
          }}
          onKeyDown={(e) => {
            if (e.nativeEvent.isComposing || e.keyCode === 229) return;
            if (e.key === 'Enter' || e.key === ',' || e.key === '，') {
              e.preventDefault();
              commitDraft(draft);
            } else if (e.key === 'Backspace' && draft === '' && values.length > 0) {
              onChange(values.slice(0, -1));
            }
          }}
          placeholder={values.length === 0 ? t('properties.listPlaceholder') : ''}
          className="min-w-[68px] flex-1 bg-transparent px-1 py-0.5 text-[13px] text-[var(--fg-primary)] placeholder:text-[var(--fg-muted)]/60 outline-none"
        />
      )}
    </div>
  );
}

interface NumberPropertyEditorProps {
  readonly value: number | string;
  readonly editable: boolean;
  readonly onChange: (nextValue: number | string) => void;
}

function NumberPropertyEditor({ value, editable, onChange }: NumberPropertyEditorProps) {
  const { t } = useTranslation('document');
  const externalText = value === '' || value === undefined ? '' : String(value);
  const [draft, setDraft] = useState(externalText);
  const [focused, setFocused] = useState(false);

  useEffect(() => {
    if (!focused) {
      setDraft(externalText);
    }
  }, [externalText, focused]);

  return (
    <input
      type="text"
      inputMode="decimal"
      value={draft}
      disabled={!editable}
      onFocus={() => setFocused(true)}
      onBlur={() => {
        setFocused(false);
        const trimmed = draft.trim();
        if (!trimmed) {
          setDraft('');
          onChange('');
          return;
        }
        const num = Number(trimmed);
        if (Number.isFinite(num)) {
          setDraft(String(num));
          onChange(num);
        } else {
          // 无效数字输入回退为外部值
          setDraft(externalText);
        }
      }}
      onChange={(e) => {
        const raw = e.target.value;
        // 仅允许数字、正负号、小数点与科学计数法 e/E
        if (raw !== '' && !/^[+-]?\d*\.?\d*(?:[eE][+-]?\d*)?$/.test(raw)) {
          return;
        }
        setDraft(raw);
        const trimmed = raw.trim();
        if (trimmed === '') {
          onChange('');
          return;
        }
        // 中间输入态（如 "-"、"1."、"-."）暂不强制回写，避免打断输入
        if (
          trimmed === '-' ||
          trimmed === '+' ||
          trimmed === '.' ||
          trimmed === '-.' ||
          trimmed === '+.' ||
          trimmed.endsWith('.') ||
          /[eE][+-]?$/.test(trimmed)
        ) {
          return;
        }
        const num = Number(trimmed);
        if (Number.isFinite(num)) {
          onChange(num);
        }
      }}
      placeholder={t('properties.numberPlaceholder')}
      className="w-full rounded-md bg-transparent px-1.5 py-1 text-[13px] tabular-nums text-[var(--fg-primary)] placeholder:text-[var(--fg-muted)]/60 outline-none focus:bg-[var(--bg-surface)]"
    />
  );
}

interface PropertyDatePickerProps {
  readonly mode: 'date' | 'datetime';
  readonly value: string;
  readonly editable: boolean;
  readonly onChange: (nextValue: string) => void;
}

function PropertyDatePicker({ mode, value, editable, onChange }: PropertyDatePickerProps) {
  const { t } = useTranslation('document');
  const { dateIso, timeStr } = useMemo(() => parseDateParts(value), [value]);
  const initialYm = useMemo(() => parseIsoYearMonth(dateIso), [dateIso]);

  const [open, setOpen] = useState(false);
  const [monthPickerOpen, setMonthPickerOpen] = useState(false);
  const [timeSelectOpen, setTimeSelectOpen] = useState(false);
  const [viewYear, setViewYear] = useState(initialYm.year);
  const [viewMonth, setViewMonth] = useState(initialYm.monthIndex);
  const [pos, setPos] = useState<{ top: number; left: number; ready: boolean }>({
    top: 0,
    left: 0,
    ready: false,
  });

  const triggerRef = useRef<HTMLButtonElement | null>(null);
  const panelRef = useRef<HTMLDivElement | null>(null);

  const todayIso = getTodayIsoDate();
  const calendarCells = useMemo(() => buildCalendarCells(viewYear, viewMonth), [viewYear, viewMonth]);

  useEffect(() => {
    if (open) {
      const ym = parseIsoYearMonth(dateIso);
      setViewYear(ym.year);
      setViewMonth(ym.monthIndex);
      setMonthPickerOpen(false);
      setTimeSelectOpen(false);
    }
  }, [open, dateIso]);

  useLayoutEffect(() => {
    if (!open || !triggerRef.current) return;
    const updatePosition = () => {
      if (!triggerRef.current) return;
      const rect = triggerRef.current.getBoundingClientRect();
      const panelWidth = 288;
      const panelHeight = mode === 'datetime' ? 396 : 332;
      const margin = 10;
      let left = rect.left;
      if (left + panelWidth > window.innerWidth - margin) {
        left = Math.max(margin, window.innerWidth - panelWidth - margin);
      }
      let top = rect.bottom + 6;
      if (top + panelHeight > window.innerHeight - margin) {
        top = Math.max(margin, rect.top - panelHeight - 6);
      }
      setPos({ top: Math.round(top), left: Math.round(left), ready: true });
    };
    updatePosition();
    window.addEventListener('resize', updatePosition);
    window.addEventListener('scroll', updatePosition, true);
    return () => {
      window.removeEventListener('resize', updatePosition);
      window.removeEventListener('scroll', updatePosition, true);
    };
  }, [open, mode]);

  useEffect(() => {
    if (!open) return;
    const onDown = (e: MouseEvent) => {
      const target = e.target as Node;
      if (panelRef.current?.contains(target) || triggerRef.current?.contains(target)) {
        return;
      }
      setOpen(false);
    };
    const onKey = (e: KeyboardEvent) => {
      if (e.key === 'Escape') setOpen(false);
    };
    document.addEventListener('mousedown', onDown, true);
    document.addEventListener('keydown', onKey);
    return () => {
      document.removeEventListener('mousedown', onDown, true);
      document.removeEventListener('keydown', onKey);
    };
  }, [open]);

  const shiftMonth = (delta: number) => {
    const next = new Date(viewYear, viewMonth + delta, 1);
    setViewYear(next.getFullYear());
    setViewMonth(next.getMonth());
  };

  const commitDate = (nextIso: string, nextTime?: string) => {
    const t = nextTime ?? (dateIso ? timeStr : getNowTimeStr());
    if (mode === 'datetime') {
      onChange(`${nextIso}T${t}`);
    } else {
      onChange(nextIso);
      setOpen(false);
    }
  };

  const commitTime = (nextTime: string) => {
    const baseDate = dateIso || todayIso;
    onChange(`${baseDate}T${nextTime}`);
  };

  const displayText = dateIso
    ? mode === 'datetime'
      ? `${dateIso} ${timeStr}`
      : dateIso
    : mode === 'datetime'
      ? t('properties.selectDateTime')
      : t('properties.selectDate');

  return (
    <div className="flex min-w-0 items-center gap-1">
      <button
        ref={triggerRef}
        type="button"
        disabled={!editable}
        onClick={() => editable && setOpen((v) => !v)}
        className={`inline-flex min-h-[28px] min-w-0 items-center gap-1.5 rounded-md px-1.5 py-1 text-[13px] tabular-nums transition-colors ${
          dateIso ? 'text-[var(--fg-primary)]' : 'text-[var(--fg-muted)]/60'
        } ${editable ? 'hover:bg-[var(--bg-hover)] cursor-pointer' : ''} ${
          open ? 'bg-[var(--bg-surface)] ring-1 ring-[var(--accent)]/50' : ''
        }`}
      >
        <span className="truncate">{displayText}</span>
      </button>

      {editable && dateIso && (
        <button
          type="button"
          onClick={() => onChange('')}
          title={t('properties.clearDate')}
          className="rounded-md p-0.5 text-[var(--fg-muted)] opacity-0 transition-opacity hover:bg-[var(--bg-hover)] hover:text-[var(--fg-primary)] group-hover/prop:opacity-100 cursor-pointer"
        >
          <X className="h-3 w-3" />
        </button>
      )}

      {open &&
        editable &&
        typeof document !== 'undefined' &&
        createPortal(
          <div
            ref={panelRef}
            style={{
              position: 'fixed',
              top: pos.top,
              left: pos.left,
              visibility: pos.ready ? 'visible' : 'hidden',
            }}
            onMouseDown={(e) => e.stopPropagation()}
            onClick={(e) => e.stopPropagation()}
            className="z-[120] w-[288px] rounded-xl border border-[var(--border-default)] bg-[var(--bg-elevated)] font-[family-name:var(--font-ui)] text-sm text-[var(--fg-primary)] shadow-[var(--shadow-lg)] select-none"
          >
            {/* 头部：年月选择 + 翻月 */}
            <div className="px-4 pt-3.5 pb-2">
              <div className="mb-3 flex items-center justify-between">
                <button
                  type="button"
                  onClick={() => setMonthPickerOpen((v) => !v)}
                  className="inline-flex items-center gap-1 rounded-md px-1.5 py-1 text-[14px] font-medium text-[var(--fg-primary)] transition-colors hover:bg-[var(--bg-hover)] cursor-pointer"
                >
                  <span className="tabular-nums">
                    {t('common.yearMonthLabel', { year: viewYear, month: viewMonth + 1 })}
                  </span>
                  <ChevronDown
                    className={`h-3.5 w-3.5 text-[var(--fg-muted)] transition-transform ${
                      monthPickerOpen ? 'rotate-180' : ''
                    }`}
                  />
                </button>

                <div className="flex items-center gap-0.5">
                  <button
                    type="button"
                    aria-label={t('common.prevMonth')}
                    onClick={() => shiftMonth(-1)}
                    className="flex h-7 w-7 items-center justify-center rounded-md text-[var(--fg-secondary)] transition-colors hover:bg-[var(--bg-hover)] hover:text-[var(--fg-primary)] cursor-pointer"
                  >
                    <ChevronLeft className="h-4 w-4" />
                  </button>
                  <button
                    type="button"
                    aria-label={t('common.nextMonth')}
                    onClick={() => shiftMonth(1)}
                    className="flex h-7 w-7 items-center justify-center rounded-md text-[var(--fg-secondary)] transition-colors hover:bg-[var(--bg-hover)] hover:text-[var(--fg-primary)] cursor-pointer"
                  >
                    <ChevronRight className="h-4 w-4" />
                  </button>
                </div>
              </div>

              {monthPickerOpen ? (
                <div className="pb-2">
                  <div className="mb-2 flex items-center justify-between px-1">
                    <button
                      type="button"
                      onClick={() => setViewYear((y) => y - 1)}
                      className="flex h-7 w-7 items-center justify-center rounded-md text-[var(--fg-secondary)] hover:bg-[var(--bg-hover)] cursor-pointer"
                    >
                      <ChevronLeft className="h-3.5 w-3.5" />
                    </button>
                    <span className="text-sm font-medium tabular-nums">
                      {t('common.yearLabel', { year: viewYear })}
                    </span>
                    <button
                      type="button"
                      onClick={() => setViewYear((y) => y + 1)}
                      className="flex h-7 w-7 items-center justify-center rounded-md text-[var(--fg-secondary)] hover:bg-[var(--bg-hover)] cursor-pointer"
                    >
                      <ChevronRight className="h-3.5 w-3.5" />
                    </button>
                  </div>
                  <div className="grid grid-cols-3 gap-1.5">
                    {Array.from({ length: 12 }, (_, mIdx) => {
                      const isCurrent = mIdx === viewMonth;
                      return (
                        <button
                          key={mIdx}
                          type="button"
                          onClick={() => {
                            setViewMonth(mIdx);
                            setMonthPickerOpen(false);
                          }}
                          className={`h-8 rounded-lg text-xs transition-colors cursor-pointer ${
                            isCurrent
                              ? 'bg-[var(--accent)] font-medium text-[var(--accent-fg)]'
                              : 'text-[var(--fg-primary)] hover:bg-[var(--bg-hover)]'
                          }`}
                        >
                          {t('common.monthLabel', { month: mIdx + 1 })}
                        </button>
                      );
                    })}
                  </div>
                </div>
              ) : (
                <>
                  {/* 星期表头 */}
                  <div className="mb-1.5 grid grid-cols-7 text-center text-[12px] text-[var(--fg-muted)]">
                    {WEEKDAY_KEYS.map((w) => (
                      <div key={w} className="py-1">
                        {t(`common.weekdays.${w}`)}
                      </div>
                    ))}
                  </div>

                  {/* 日期网格 */}
                  <div className="grid grid-cols-7 gap-y-1 text-center text-[13px]">
                    {calendarCells.map((cell) => {
                      const isSelected = cell.iso === dateIso;
                      const isToday = cell.iso === todayIso;
                      return (
                        <button
                          key={cell.iso}
                          type="button"
                          onClick={() => {
                            commitDate(cell.iso);
                            const ym = parseIsoYearMonth(cell.iso);
                            setViewYear(ym.year);
                            setViewMonth(ym.monthIndex);
                          }}
                          className={`mx-auto flex h-8 w-8 items-center justify-center rounded-full tabular-nums transition-colors cursor-pointer ${
                            isSelected
                              ? 'bg-[var(--accent)] font-medium text-[var(--accent-fg)]'
                              : isToday
                                ? 'border border-[var(--accent)] font-medium text-[var(--accent)] hover:bg-[var(--accent-soft)]'
                                : cell.inMonth
                                  ? 'text-[var(--fg-primary)] hover:bg-[var(--bg-hover)]'
                                  : 'text-[var(--fg-muted)]/55 hover:bg-[var(--bg-hover)]'
                          }`}
                        >
                          {cell.day}
                        </button>
                      );
                    })}
                  </div>
                </>
              )}
            </div>

            {/* 时间选择区（仅 datetime 模式） */}
            {mode === 'datetime' && (
              <div className="border-t border-[var(--border-subtle)] px-4 py-2.5">
                <div className="relative flex items-center gap-2">
                  <Clock className="h-3.5 w-3.5 shrink-0 text-[var(--fg-muted)]" />
                  <span className="text-[12.5px] text-[var(--fg-muted)]">{t('common.time')}</span>
                  <button
                    type="button"
                    onClick={() => setTimeSelectOpen((v) => !v)}
                    className="ml-auto flex h-8 min-w-[112px] items-center justify-between rounded-lg border border-[var(--border-default)] bg-[var(--bg-surface)] px-2.5 text-[13px] tabular-nums text-[var(--fg-primary)] transition-colors hover:bg-[var(--bg-hover)] cursor-pointer"
                  >
                    <span>{timeStr}</span>
                    <ChevronDown className="h-3.5 w-3.5 text-[var(--fg-muted)]" />
                  </button>
                  {timeSelectOpen && (
                    <div className="sedge-scroll absolute right-0 bottom-full z-20 mb-1 max-h-48 w-[124px] overflow-y-auto rounded-lg border border-[var(--border-default)] bg-[var(--bg-elevated)] p-1 shadow-xl">
                      {TIME_OPTIONS.map((t) => (
                        <button
                          key={t}
                          type="button"
                          onClick={() => {
                            commitTime(t);
                            setTimeSelectOpen(false);
                          }}
                          className={`flex w-full items-center justify-between rounded-md px-2.5 py-1.5 text-left text-[13px] tabular-nums transition-colors cursor-pointer ${
                            t === timeStr
                              ? 'bg-[var(--accent-soft)] font-medium text-[var(--accent)]'
                              : 'text-[var(--fg-primary)] hover:bg-[var(--bg-hover)]'
                          }`}
                        >
                          <span>{t}</span>
                          {t === timeStr && <Check className="h-3.5 w-3.5 text-[var(--accent)]" />}
                        </button>
                      ))}
                    </div>
                  )}
                </div>
              </div>
            )}

            {/* 底部快捷栏：今天 / 清除 */}
            <div className="flex items-center justify-between border-t border-[var(--border-subtle)] px-3 py-2 text-[12px]">
              <button
                type="button"
                onClick={() => {
                  const nowTime = getNowTimeStr();
                  commitDate(todayIso, nowTime);
                  const ym = parseIsoYearMonth(todayIso);
                  setViewYear(ym.year);
                  setViewMonth(ym.monthIndex);
                }}
                className="rounded-md px-2 py-1 font-medium text-[var(--accent)] transition-colors hover:bg-[var(--accent-soft)] cursor-pointer"
              >
                {mode === 'datetime' ? t('common.now') : t('common.today')}
              </button>
              <div className="flex items-center gap-1">
                {dateIso && (
                  <button
                    type="button"
                    onClick={() => {
                      onChange('');
                      setOpen(false);
                    }}
                    className="rounded-md px-2 py-1 text-[var(--fg-muted)] transition-colors hover:bg-[var(--bg-hover)] hover:text-[var(--fg-primary)] cursor-pointer"
                  >
                    {t('common.clear')}
                  </button>
                )}
                {mode === 'datetime' && (
                  <button
                    type="button"
                    onClick={() => setOpen(false)}
                    className="rounded-md bg-[var(--accent)] px-2.5 py-1 font-medium text-[var(--accent-fg)] transition-opacity hover:opacity-90 cursor-pointer"
                  >
                    {t('common.confirm')}
                  </button>
                )}
              </div>
            </div>
          </div>,
          document.body
        )}
    </div>
  );
}

/**
 * 统一文档属性面板（富文档与 Markdown 预览态共用）：
 * - 支持 6 种字段类型：文本 / 列表 / 数字 / 复选框 / 日期 / 日期和时间；
 * - 点击左侧属性名弹出类型切换、重命名与删除菜单；
 * - 重命名若与已有属性名重复则不保存重复项，直接跳转聚焦至已有属性；
 * - 可选开启内联 YAML 源码编辑视图（<> 源码 / <> 完成）。
 */
export function DocumentPropertiesPanel({
  properties,
  editable,
  onChange,
  allowYamlSource = false,
  yamlSourceText = '',
  onApplyYamlSource,
  advancedYamlFieldCount = 0,
  defaultCollapsed = false,
}: DocumentPropertiesPanelProps) {
  const { t } = useTranslation('document');
  const [collapsed, setCollapsed] = useState(defaultCollapsed);
  const [menuOpenIndex, setMenuOpenIndex] = useState<number | null>(null);
  const [renamingIndex, setRenamingIndex] = useState<number | null>(null);
  const [renameDraft, setRenameDraft] = useState('');
  const [flashIndex, setFlashIndex] = useState<number | null>(null);
  /** 记录空值属性在前端显式切换过的类型（避免 Markdown YAML 空值回读时掉回 text） */
  const [typeOverrides, setTypeOverrides] = useState<Record<string, DocumentPropertyType>>({});
  const [yamlMode, setYamlMode] = useState(false);
  const [yamlDraft, setYamlDraft] = useState(yamlSourceText);
  const [yamlError, setYamlError] = useState<string | null>(null);

  const panelRef = useRef<HTMLDivElement | null>(null);
  const renameInputRef = useRef<HTMLInputElement | null>(null);
  const newlyAddedIndexRef = useRef<number | null>(null);
  const rowRefs = useRef<Record<number, HTMLDivElement | null>>({});
  const flashTimerRef = useRef<number | null>(null);

  useEffect(() => {
    if (!yamlMode) {
      setYamlDraft(yamlSourceText);
      setYamlError(null);
    }
  }, [yamlSourceText, yamlMode]);

  useEffect(() => {
    return () => {
      if (flashTimerRef.current !== null) {
        window.clearTimeout(flashTimerRef.current);
      }
    };
  }, []);

  useEffect(() => {
    if (menuOpenIndex === null) return;
    const onDown = (e: MouseEvent) => {
      if (panelRef.current && !panelRef.current.contains(e.target as Node)) {
        setMenuOpenIndex(null);
      }
    };
    const onKey = (e: KeyboardEvent) => {
      if (e.key === 'Escape') setMenuOpenIndex(null);
    };
    document.addEventListener('mousedown', onDown);
    document.addEventListener('keydown', onKey);
    return () => {
      document.removeEventListener('mousedown', onDown);
      document.removeEventListener('keydown', onKey);
    };
  }, [menuOpenIndex]);

  useEffect(() => {
    if (renamingIndex !== null) {
      requestAnimationFrame(() => {
        renameInputRef.current?.focus();
        renameInputRef.current?.select();
      });
    }
  }, [renamingIndex]);

  const jumpToExistingProperty = (targetIdx: number) => {
    setFlashIndex(targetIdx);
    if (flashTimerRef.current !== null) {
      window.clearTimeout(flashTimerRef.current);
    }
    flashTimerRef.current = window.setTimeout(() => {
      setFlashIndex(null);
      flashTimerRef.current = null;
    }, 950);

    requestAnimationFrame(() => {
      const rowEl = rowRefs.current[targetIdx];
      if (!rowEl) return;
      rowEl.scrollIntoView({ block: 'nearest' });
      const valueContainer = rowEl.querySelector('[data-prop-value-cell="true"]');
      const focusable = valueContainer?.querySelector<HTMLElement>(
        'input:not([disabled]), button:not([disabled])'
      );
      focusable?.focus();
    });
  };

  const getEffectiveType = (prop: RichDocumentProperty): DocumentPropertyType => {
    if (!isPropertyValueEmpty(prop)) {
      return prop.type ?? 'text';
    }
    return typeOverrides[prop.key] ?? prop.type ?? 'text';
  };

  const updateAt = (index: number, nextProp: RichDocumentProperty) => {
    const next = properties.map((p, i) => (i === index ? nextProp : p));
    onChange(next);
  };

  const removeAt = (index: number) => {
    const target = properties[index];
    setMenuOpenIndex(null);
    setRenamingIndex(null);
    newlyAddedIndexRef.current = null;
    if (target) {
      setTypeOverrides((prev) => {
        if (!(target.key in prev)) return prev;
        const copy = { ...prev };
        delete copy[target.key];
        return copy;
      });
    }
    onChange(properties.filter((_, i) => i !== index));
  };

  const startRename = (index: number) => {
    const target = properties[index];
    if (!target) return;
    setMenuOpenIndex(null);
    setRenameDraft(target.key);
    setRenamingIndex(index);
  };

  const commitRename = (index: number) => {
    const current = properties[index];
    if (!current) {
      setRenamingIndex(null);
      newlyAddedIndexRef.current = null;
      return;
    }
    const nextKey = renameDraft.trim();
    const isNewlyAdded = newlyAddedIndexRef.current === index;
    setRenamingIndex(null);
    newlyAddedIndexRef.current = null;

    if (!nextKey || nextKey === current.key) {
      return;
    }

    const existingIdx = properties.findIndex(
      (p, i) => i !== index && p.key.trim() === nextKey
    );
    if (existingIdx !== -1) {
      // 属性名已存在：不保存重复项；若是刚新建的空属性则移除临时行，并直接跳转聚焦到已有属性
      if (isNewlyAdded && isPropertyValueEmpty(current)) {
        const adjustedTarget = existingIdx > index ? existingIdx - 1 : existingIdx;
        onChange(properties.filter((_, i) => i !== index));
        jumpToExistingProperty(adjustedTarget);
      } else {
        jumpToExistingProperty(existingIdx);
      }
      return;
    }

    // 迁移本地类型覆盖键
    setTypeOverrides((prev) => {
      if (!(current.key in prev)) return prev;
      const copy = { ...prev };
      copy[nextKey] = copy[current.key]!;
      delete copy[current.key];
      return copy;
    });
    updateAt(index, { ...current, key: nextKey });
  };

  const handleAddProperty = () => {
    const baseName = t('properties.defaultPropertyName');
    const existingKeys = new Set(properties.map((p) => p.key.trim()));
    let candidate = baseName;
    let suffix = 2;
    while (existingKeys.has(candidate)) {
      candidate = `${baseName}${suffix}`;
      suffix += 1;
    }
    const nextIdx = properties.length;
    newlyAddedIndexRef.current = nextIdx;
    onChange([...properties, { key: candidate, type: 'text', value: '' }]);
    setCollapsed(false);
    setRenameDraft(candidate);
    setRenamingIndex(nextIdx);
  };

  const handleToggleYamlMode = () => {
    if (!yamlMode) {
      setYamlDraft(yamlSourceText);
      setYamlError(null);
      setCollapsed(false);
      setMenuOpenIndex(null);
      setYamlMode(true);
      return;
    }
    if (onApplyYamlSource) {
      const err = onApplyYamlSource(yamlDraft);
      if (err) {
        setYamlError(err);
        return;
      }
    }
    setYamlError(null);
    setYamlMode(false);
  };

  return (
    <div
      ref={panelRef}
      className="mt-3 select-none font-[family-name:var(--font-ui)] text-[13px]"
    >
      {/* 顶部折叠栏 + 可选源码切换按钮 */}
      <div className="mb-1.5 flex items-center justify-between gap-2">
        <button
          type="button"
          onClick={() => setCollapsed((v) => !v)}
          className="inline-flex items-center gap-1 rounded-md px-1 py-0.5 -ml-1 text-[13px] font-medium text-[var(--fg-muted)] transition-colors hover:bg-[var(--bg-hover)] hover:text-[var(--fg-primary)] cursor-pointer"
        >
          {collapsed ? (
            <ChevronRight className="h-3.5 w-3.5" />
          ) : (
            <ChevronDown className="h-3.5 w-3.5" />
          )}
          <span>{t('properties.title')}</span>
        </button>

        {allowYamlSource && editable && (
          <button
            type="button"
            onClick={handleToggleYamlMode}
            className="inline-flex shrink-0 items-center gap-1 whitespace-nowrap rounded-md px-2 py-0.5 text-[12px] text-[var(--fg-muted)] transition-colors hover:bg-[var(--bg-hover)] hover:text-[var(--fg-primary)] cursor-pointer"
          >
            <Code2 className="h-3.5 w-3.5 shrink-0" />
            <span>{yamlMode ? t('properties.done') : t('properties.source')}</span>
          </button>
        )}
      </div>

      {!collapsed &&
        (yamlMode ? (
          <div className="space-y-1.5">
            <textarea
              value={yamlDraft}
              onChange={(e) => {
                setYamlDraft(e.target.value);
                if (yamlError) setYamlError(null);
              }}
              rows={Math.max(4, Math.min(14, yamlDraft.split('\n').length + 1))}
              spellCheck={false}
              placeholder={t('properties.yamlPlaceholder')}
              className="w-full resize-y rounded-xl border border-[var(--border-subtle)] bg-[var(--bg-surface)] px-3.5 py-2.5 font-[family-name:var(--font-mono)] text-[12.5px] leading-relaxed text-[var(--fg-primary)] outline-none focus:border-[var(--accent)]"
            />
            {yamlError && (
              <div className="rounded-lg border border-[var(--danger-border,rgba(239,68,68,0.3))] bg-[var(--danger-soft,rgba(239,68,68,0.08))] px-2.5 py-1.5 text-[12px] text-[var(--danger)]">
                {t('properties.yamlError', { message: yamlError })}
              </div>
            )}
          </div>
        ) : (
          <div className="space-y-1">
            {properties.map((prop, idx) => {
              const propType = getEffectiveType(prop);
              const isMenuOpen = menuOpenIndex === idx;
              const isRenaming = renamingIndex === idx;
              const isFlashing = flashIndex === idx;

              return (
                <div
                  key={idx}
                  ref={(el) => {
                    rowRefs.current[idx] = el;
                  }}
                  className={`group/prop relative flex items-start gap-2 rounded-lg py-0.5 transition-colors hover:bg-[var(--bg-hover)]/45 ${
                    isFlashing ? 'bg-[var(--accent-soft)] ring-1 ring-[var(--accent)]/50' : ''
                  }`}
                >
                  {/* 左列：类型图标 + 属性名（点击打开类型/重命名/删除菜单） */}
                  <div className="relative w-36 shrink-0">
                    {isRenaming && editable ? (
                      <div className="flex items-center gap-1.5 rounded-md bg-[var(--bg-surface)] px-2 py-1 ring-1 ring-[var(--accent)]/60">
                        <PropertyTypeIcon
                          type={propType}
                          className="h-3.5 w-3.5 shrink-0 text-[var(--fg-muted)]"
                        />
                        <input
                          ref={renameInputRef}
                          type="text"
                          value={renameDraft}
                          onChange={(e) => setRenameDraft(e.target.value)}
                          onBlur={() => commitRename(idx)}
                          onKeyDown={(e) => {
                            if (e.nativeEvent.isComposing || e.keyCode === 229) return;
                            if (e.key === 'Enter') {
                              e.preventDefault();
                              commitRename(idx);
                            } else if (e.key === 'Escape') {
                              e.preventDefault();
                              setRenamingIndex(null);
                              newlyAddedIndexRef.current = null;
                            }
                          }}
                          placeholder={t('properties.propertyNamePlaceholder')}
                          className="min-w-0 flex-1 bg-transparent text-[13px] text-[var(--fg-primary)] outline-none"
                        />
                      </div>
                    ) : (
                      <button
                        type="button"
                        disabled={!editable}
                        onClick={() => setMenuOpenIndex((cur) => (cur === idx ? null : idx))}
                        className={`flex w-full min-w-0 items-center gap-2 rounded-md px-2 py-1 text-left text-[13px] text-[var(--fg-muted)] transition-colors ${
                          editable ? 'hover:bg-[var(--bg-hover)] hover:text-[var(--fg-primary)] cursor-pointer' : ''
                        } ${isMenuOpen ? 'bg-[var(--bg-hover)] text-[var(--fg-primary)]' : ''}`}
                      >
                        <PropertyTypeIcon type={propType} className="h-3.5 w-3.5 shrink-0 opacity-80" />
                        <span className="min-w-0 truncate">{prop.key || t('properties.unnamedProperty')}</span>
                      </button>
                    )}

                    {/* 属性类型 & 操作下拉菜单 */}
                    {isMenuOpen && editable && (
                      <div
                        onMouseDown={(e) => e.stopPropagation()}
                        className="absolute left-0 top-full z-50 mt-1 w-48 rounded-xl border border-[var(--border-default)] bg-[var(--bg-elevated)] p-1.5 text-[13px] text-[var(--fg-primary)] shadow-xl"
                      >
                        <div className="truncate px-2.5 py-1 text-[11px] font-medium text-[var(--fg-muted)]">
                          {t('properties.propertyType')}
                        </div>
                        {PROPERTY_TYPE_OPTIONS.map((opt) => {
                          const Icon = opt.icon;
                          const active = propType === opt.type;
                          return (
                            <button
                              key={opt.type}
                              type="button"
                              onClick={() => {
                                const converted = convertDocumentPropertyType(prop, opt.type);
                                setTypeOverrides((prev) => ({
                                  ...prev,
                                  [prop.key]: opt.type,
                                }));
                                updateAt(idx, converted);
                                setMenuOpenIndex(null);
                                // 切换为数字/文本/列表后自动聚焦右侧输入框，便于立即键入
                                if (opt.type === 'number' || opt.type === 'text' || opt.type === 'list') {
                                  requestAnimationFrame(() => {
                                    const rowEl = rowRefs.current[idx];
                                    const input = rowEl?.querySelector<HTMLInputElement>(
                                      '[data-prop-value-cell="true"] input'
                                    );
                                    input?.focus();
                                  });
                                }
                              }}
                              className="flex w-full min-w-0 items-center justify-between gap-2 rounded-lg px-2.5 py-1.5 text-left transition-colors hover:bg-[var(--bg-hover)] cursor-pointer"
                            >
                              <span className="flex min-w-0 items-center gap-2">
                                <Icon className="h-3.5 w-3.5 shrink-0 text-[var(--fg-muted)]" />
                                <span className="truncate">{t(opt.labelKey)}</span>
                              </span>
                              {active && <Check className="h-3.5 w-3.5 shrink-0 text-[var(--fg-primary)]" />}
                            </button>
                          );
                        })}
                        <div className="my-1 h-px bg-[var(--border-subtle)]" />
                        <button
                          type="button"
                          onClick={() => startRename(idx)}
                          className="flex w-full min-w-0 items-center gap-2 rounded-lg px-2.5 py-1.5 text-left transition-colors hover:bg-[var(--bg-hover)] cursor-pointer"
                        >
                          <Pencil className="h-3.5 w-3.5 shrink-0 text-[var(--fg-muted)]" />
                          <span className="truncate">{t('properties.rename')}</span>
                        </button>
                        <button
                          type="button"
                          onClick={() => removeAt(idx)}
                          className="flex w-full min-w-0 items-center gap-2 rounded-lg px-2.5 py-1.5 text-left text-red-500 transition-colors hover:bg-red-500/10 cursor-pointer"
                        >
                          <Trash2 className="h-3.5 w-3.5 shrink-0" />
                          <span className="truncate">{t('properties.deleteProperty')}</span>
                        </button>
                      </div>
                    )}
                  </div>

                  {/* 右列：对应类型的编辑控件 */}
                  <div data-prop-value-cell="true" className="min-w-0 flex-1 px-1">
                    {propType === 'list' && (
                      <ListPropertyEditor
                        values={Array.isArray(prop.value) ? prop.value : []}
                        editable={editable}
                        onChange={(nextList) => updateAt(idx, { ...prop, type: 'list', value: nextList })}
                      />
                    )}

                    {propType === 'checkbox' && (
                      <div className="flex min-h-[28px] items-center">
                        <input
                          type="checkbox"
                          checked={Boolean(prop.value)}
                          disabled={!editable}
                          onChange={(e) =>
                            updateAt(idx, { ...prop, type: 'checkbox', value: e.target.checked })
                          }
                          className="h-4 w-4 rounded border-[var(--border-default)] accent-[var(--accent)] cursor-pointer"
                        />
                      </div>
                    )}

                    {propType === 'number' && (
                      <NumberPropertyEditor
                        value={
                          typeof prop.value === 'number' || typeof prop.value === 'string'
                            ? prop.value
                            : ''
                        }
                        editable={editable}
                        onChange={(nextNum) => {
                          setTypeOverrides((prev) => ({ ...prev, [prop.key]: 'number' }));
                          updateAt(idx, { ...prop, type: 'number', value: nextNum });
                        }}
                      />
                    )}

                    {propType === 'date' && (
                      <PropertyDatePicker
                        mode="date"
                        value={typeof prop.value === 'string' ? prop.value : ''}
                        editable={editable}
                        onChange={(nextDate) => {
                          setTypeOverrides((prev) => ({ ...prev, [prop.key]: 'date' }));
                          updateAt(idx, { ...prop, type: 'date', value: nextDate });
                        }}
                      />
                    )}

                    {propType === 'datetime' && (
                      <PropertyDatePicker
                        mode="datetime"
                        value={typeof prop.value === 'string' ? prop.value : ''}
                        editable={editable}
                        onChange={(nextDateTime) => {
                          setTypeOverrides((prev) => ({ ...prev, [prop.key]: 'datetime' }));
                          updateAt(idx, { ...prop, type: 'datetime', value: nextDateTime });
                        }}
                      />
                    )}

                    {propType === 'text' && (
                      <input
                        type="text"
                        value={typeof prop.value === 'string' ? prop.value : String(prop.value ?? '')}
                        disabled={!editable}
                        onChange={(e) =>
                          updateAt(idx, { ...prop, type: 'text', value: e.target.value })
                        }
                        placeholder={t('properties.emptyPlaceholder')}
                        className="w-full rounded-md bg-transparent px-1.5 py-1 text-[13px] text-[var(--fg-primary)] placeholder:text-[var(--fg-muted)]/50 outline-none focus:bg-[var(--bg-surface)]"
                      />
                    )}
                  </div>
                </div>
              );
            })}

            {advancedYamlFieldCount > 0 && allowYamlSource && (
              <div className="px-2 pt-0.5 text-[11.5px] text-[var(--fg-muted)]">
                {t('properties.advancedYamlNotice', { count: advancedYamlFieldCount })}
              </div>
            )}

            {editable && (
              <button
                type="button"
                onClick={handleAddProperty}
                className="mt-0.5 inline-flex items-center gap-1.5 whitespace-nowrap rounded-md px-2 py-1 text-[13px] text-[var(--fg-muted)] transition-colors hover:bg-[var(--bg-hover)] hover:text-[var(--fg-primary)] cursor-pointer"
              >
                <Plus className="h-3.5 w-3.5 shrink-0" />
                <span>{t('properties.addProperty')}</span>
              </button>
            )}
          </div>
        ))}
    </div>
  );
}
