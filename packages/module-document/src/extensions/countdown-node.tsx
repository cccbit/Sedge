import React, { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import { createPortal } from 'react-dom';
import { t as i18nT, useTranslation } from '@sedge/i18n';
import { Node, mergeAttributes } from '@tiptap/core';
import { NodeViewWrapper, ReactNodeViewRenderer, type NodeViewProps } from '@tiptap/react';
import {
  Calendar as CalendarIcon,
  Check,
  ChevronLeft,
  ChevronRight,
  Palette,
  Pause,
  Play,
  RotateCcw,
  Settings2,
  Trash2,
  X,
} from 'lucide-react';

export type CountdownColorId =
  | 'red'
  | 'orange'
  | 'yellow'
  | 'green'
  | 'blue'
  | 'purple'
  | 'gray';

export type CountdownMode = 'duration' | 'date';

export interface CountdownColorPreset {
  readonly id: CountdownColorId;
  readonly labelKey: string;
  readonly label: string;
  readonly bg: string;
  readonly text: string;
  readonly ring: string;
}

export const COUNTDOWN_COLORS: readonly CountdownColorPreset[] = [
  { id: 'red', labelKey: 'countdown.colors.red', label: '珊瑚红', bg: '#f06259', text: '#f06259', ring: '#2563eb' },
  { id: 'orange', labelKey: 'countdown.colors.orange', label: '活力橙', bg: '#f5821f', text: '#f5821f', ring: '#2563eb' },
  { id: 'yellow', labelKey: 'countdown.colors.yellow', label: '琥珀黄', bg: '#f2b818', text: '#e5a400', ring: '#2563eb' },
  { id: 'green', labelKey: 'countdown.colors.green', label: '翠绿', bg: '#47c15a', text: '#3da84f', ring: '#2563eb' },
  { id: 'blue', labelKey: 'countdown.colors.blue', label: '晴空蓝', bg: '#3b82f6', text: '#3b82f6', ring: '#2563eb' },
  { id: 'purple', labelKey: 'countdown.colors.purple', label: '罗兰紫', bg: '#9b5cf6', text: '#9b5cf6', ring: '#2563eb' },
  { id: 'gray', labelKey: 'countdown.colors.gray', label: '雅灰', bg: '#9ca3af', text: '#8b929e', ring: '#2563eb' },
] as const;

function getColorPreset(id: unknown): CountdownColorPreset {
  const found = COUNTDOWN_COLORS.find((item) => item.id === id);
  return found ?? COUNTDOWN_COLORS.find((item) => item.id === 'blue') ?? COUNTDOWN_COLORS[0]!;
}

function pad2(n: number): string {
  return String(Math.max(0, Math.floor(n))).padStart(2, '0');
}

function splitDurationMs(totalMs: number): {
  days: number;
  hours: number;
  minutes: number;
  seconds: number;
} {
  const totalSec = Math.max(0, Math.ceil(totalMs / 1000));
  const days = Math.floor(totalSec / 86400);
  const hours = Math.floor((totalSec % 86400) / 3600);
  const minutes = Math.floor((totalSec % 3600) / 60);
  const seconds = totalSec % 60;
  return { days, hours, minutes, seconds };
}

function formatDateTimeLocalInput(timestampMs: number): string {
  const d = new Date(timestampMs);
  const yyyy = d.getFullYear();
  const mm = pad2(d.getMonth() + 1);
  const dd = pad2(d.getDate());
  const hh = pad2(d.getHours());
  const mi = pad2(d.getMinutes());
  return `${yyyy}-${mm}-${dd}T${hh}:${mi}`;
}

function formatReadableDateTime(timestampMs: number): string {
  const d = new Date(timestampMs);
  return `${d.getFullYear()}-${pad2(d.getMonth() + 1)}-${pad2(d.getDate())} ${pad2(d.getHours())}:${pad2(d.getMinutes())}`;
}

function clampInt(raw: string, max: number): number {
  const parsed = Number.parseInt(raw.replace(/[^\d]/g, ''), 10);
  if (!Number.isFinite(parsed) || parsed < 0) return 0;
  return Math.min(max, parsed);
}

function dispatchSystemNotification(title: string, body: string): void {
  if (typeof window === 'undefined') return;
  const fallbackWebNotification = () => {
    if (typeof Notification === 'undefined') return;
    if (Notification.permission === 'granted') {
      new Notification(title, { body });
    } else if (Notification.permission !== 'denied') {
      void Notification.requestPermission().then((perm) => {
        if (perm === 'granted') {
          new Notification(title, { body });
        }
      });
    }
  };
  try {
    const tauriInvoke = (
      window as unknown as {
        __TAURI_INTERNALS__?: {
          invoke?: (cmd: string, args?: Record<string, unknown>) => Promise<unknown>;
        };
      }
    ).__TAURI_INTERNALS__?.invoke;
    if (typeof tauriInvoke === 'function') {
      void tauriInvoke('send_system_notification', { title, body }).catch(() => {
        fallbackWebNotification();
      });
      return;
    }
  } catch {
    // 忽略异常，降级为浏览器通知
  }
  fallbackWebNotification();
}

function formatDateParts(year: number, monthIndex: number, day: number): string {
  return `${year}-${pad2(monthIndex + 1)}-${pad2(day)}`;
}

function parseDateTimeLocalValue(raw: string): {
  year: number;
  monthIndex: number;
  day: number;
  hour: number;
  minute: number;
  isoDate: string;
} | null {
  const match = /^(\d{4})-(\d{2})-(\d{2})T(\d{2}):(\d{2})/.exec(raw.trim());
  if (!match) return null;
  const year = Number(match[1]);
  const monthIndex = Number(match[2]) - 1;
  const day = Number(match[3]);
  const hour = Number(match[4]);
  const minute = Number(match[5]);
  if (
    !Number.isFinite(year) ||
    !Number.isFinite(monthIndex) ||
    !Number.isFinite(day) ||
    !Number.isFinite(hour) ||
    !Number.isFinite(minute)
  ) {
    return null;
  }
  return {
    year,
    monthIndex,
    day,
    hour: Math.min(23, Math.max(0, hour)),
    minute: Math.min(59, Math.max(0, minute)),
    isoDate: `${match[1]}-${match[2]}-${match[3]}`,
  };
}

const WEEKDAY_KEYS = ['mon', 'tue', 'wed', 'thu', 'fri', 'sat', 'sun'] as const;

interface CountdownDateTimePickerProps {
  readonly value: string;
  readonly active: boolean;
  readonly open: boolean;
  readonly onOpenChange: (open: boolean) => void;
  readonly onActivate: () => void;
  readonly onChange: (nextValue: string) => void;
}

const CountdownDateTimePicker: React.FC<CountdownDateTimePickerProps> = ({
  value,
  active,
  open,
  onOpenChange,
  onActivate,
  onChange,
}) => {
  const { t } = useTranslation('document');
  const triggerRef = useRef<HTMLButtonElement | null>(null);
  const popoverRef = useRef<HTMLDivElement | null>(null);
  const parsed = useMemo(() => parseDateTimeLocalValue(value), [value]);

  const [viewYear, setViewYear] = useState(() => (parsed ? parsed.year : new Date().getFullYear()));
  const [viewMonth, setViewMonth] = useState(() =>
    parsed ? parsed.monthIndex : new Date().getMonth()
  );
  const [popoverPos, setPopoverPos] = useState<{ top: number; left: number; placement: 'bottom' | 'top' }>({
    top: 0,
    left: 0,
    placement: 'bottom',
  });

  useEffect(() => {
    if (!open) return;
    const base = parsed ? new Date(parsed.year, parsed.monthIndex, parsed.day) : new Date();
    setViewYear(base.getFullYear());
    setViewMonth(base.getMonth());

    const rect = triggerRef.current?.getBoundingClientRect();
    if (rect) {
      const popoverHeight = 328;
      const spaceBelow = window.innerHeight - rect.bottom;
      const placement = spaceBelow < popoverHeight && rect.top > popoverHeight ? 'top' : 'bottom';
      const top = placement === 'bottom' ? rect.bottom + 6 : rect.top - 6;
      const left = Math.min(
        Math.max(12, rect.left),
        Math.max(12, window.innerWidth - 268)
      );
      setPopoverPos({ top, left, placement });
    }
  }, [open, parsed]);

  useEffect(() => {
    if (!open) return;
    const onDown = (e: MouseEvent) => {
      const target = e.target as globalThis.Node;
      if (
        popoverRef.current?.contains(target) ||
        triggerRef.current?.contains(target)
      ) {
        return;
      }
      onOpenChange(false);
    };
    document.addEventListener('mousedown', onDown, true);
    return () => document.removeEventListener('mousedown', onDown, true);
  }, [open, onOpenChange]);

  const calendarDays = useMemo(() => {
    const firstDay = new Date(viewYear, viewMonth, 1);
    const startOffset = (firstDay.getDay() + 6) % 7; // 周一为首列
    const daysInMonth = new Date(viewYear, viewMonth + 1, 0).getDate();
    const cells: Array<{ day: number | null; iso: string | null }> = [];
    for (let i = 0; i < startOffset; i += 1) {
      cells.push({ day: null, iso: null });
    }
    for (let d = 1; d <= daysInMonth; d += 1) {
      cells.push({ day: d, iso: formatDateParts(viewYear, viewMonth, d) });
    }
    return cells;
  }, [viewYear, viewMonth]);

  const todayIso = useMemo(() => {
    const now = new Date();
    return formatDateParts(now.getFullYear(), now.getMonth(), now.getDate());
  }, []);

  const shiftMonth = (delta: number) => {
    const next = new Date(viewYear, viewMonth + delta, 1);
    setViewYear(next.getFullYear());
    setViewMonth(next.getMonth());
  };

  const currentHour = parsed?.hour ?? new Date().getHours();
  const currentMinute = parsed?.minute ?? new Date().getMinutes();
  const currentIsoDate = parsed?.isoDate ?? todayIso;

  const commit = (isoDate: string, hour: number, minute: number) => {
    onActivate();
    onChange(`${isoDate}T${pad2(hour)}:${pad2(minute)}`);
  };

  const displayDateText = parsed
    ? `${parsed.isoDate}   ${pad2(parsed.hour)}:${pad2(parsed.minute)}`
    : t('countdown.selectDateTime');

  return (
    <>
      <button
        ref={triggerRef}
        type="button"
        onClick={(e) => {
          e.stopPropagation();
          onActivate();
          onOpenChange(!open);
        }}
        className={`flex h-9 w-full max-w-[260px] items-center justify-between gap-2 rounded-lg border px-3 text-[13px] tabular-nums transition-colors cursor-pointer ${
          open
            ? 'border-[var(--accent)] bg-[var(--bg-elevated)] text-[var(--fg-primary)]'
            : active
              ? 'border-[var(--border-default)] bg-[var(--bg-elevated)] text-[var(--fg-primary)] hover:border-[var(--border-strong)]'
              : 'border-[var(--border-default)] bg-[var(--bg-hover)]/60 text-[var(--fg-muted)] hover:border-[var(--border-strong)]'
        }`}
      >
        <span className="truncate">{displayDateText}</span>
        <CalendarIcon className="h-4 w-4 shrink-0 text-[var(--fg-muted)]" />
      </button>

      {open &&
        typeof document !== 'undefined' &&
        createPortal(
          <div
            ref={popoverRef}
            data-no-block-drag="true"
            onMouseDown={(e) => e.stopPropagation()}
            style={{
              top: `${popoverPos.top}px`,
              left: `${popoverPos.left}px`,
              ...(popoverPos.placement === 'top' ? { transform: 'translateY(-100%)' } : {}),
            }}
            className="fixed z-[140] w-[256px] rounded-xl border border-[var(--border-default)] bg-[var(--bg-elevated)] p-2.5 font-[family-name:var(--font-ui)] text-[var(--fg-primary)] shadow-[var(--shadow-lg)]"
          >
            {/* 月份切换栏（与数据库 DatePickerCell 保持一致） */}
            <div className="mb-2 flex items-center justify-between">
              <button
                type="button"
                onClick={() => shiftMonth(-1)}
                className="rounded-md p-1 text-[var(--fg-secondary)] transition-colors hover:bg-[var(--bg-hover)] cursor-pointer"
                aria-label={t('common.prevMonth')}
              >
                <ChevronLeft className="h-3.5 w-3.5" />
              </button>
              <span className="text-xs font-semibold tabular-nums text-[var(--fg-primary)]">
                {t('common.yearMonthLabel', { year: viewYear, month: viewMonth + 1 })}
              </span>
              <button
                type="button"
                onClick={() => shiftMonth(1)}
                className="rounded-md p-1 text-[var(--fg-secondary)] transition-colors hover:bg-[var(--bg-hover)] cursor-pointer"
                aria-label={t('common.nextMonth')}
              >
                <ChevronRight className="h-3.5 w-3.5" />
              </button>
            </div>

            {/* 星期标题 */}
            <div className="mb-1 grid grid-cols-7 text-center text-[10.5px] text-[var(--fg-muted)]">
              {WEEKDAY_KEYS.map((w) => (
                <span key={w} className="py-0.5">
                  {t(`common.weekdays.${w}`)}
                </span>
              ))}
            </div>

            {/* 日期网格 */}
            <div className="grid grid-cols-7 gap-0.5">
              {calendarDays.map((cell, idx) => {
                if (!cell.iso || cell.day === null) {
                  return <div key={idx} className="h-7" />;
                }
                const isSelected = parsed?.isoDate === cell.iso;
                const isToday = todayIso === cell.iso;
                return (
                  <button
                    key={cell.iso}
                    type="button"
                    onClick={() => commit(cell.iso!, currentHour, currentMinute)}
                    className={`flex h-7 items-center justify-center rounded-md text-xs tabular-nums transition-colors cursor-pointer ${
                      isSelected
                        ? 'bg-[var(--accent)] font-medium text-[var(--accent-fg)]'
                        : isToday
                          ? 'border border-[var(--accent)]/60 font-medium text-[var(--accent)] hover:bg-[var(--accent)]/10'
                          : 'text-[var(--fg-primary)] hover:bg-[var(--bg-hover)]'
                    }`}
                  >
                    {cell.day}
                  </button>
                );
              })}
            </div>

            {/* 时间输入行（纯自绘时分输入，避免弹出原生系统控件） */}
            <div className="mt-2 flex items-center justify-between gap-2 border-t border-[var(--border-subtle)] pt-2 text-xs">
              <span className="text-[var(--fg-muted)]">{t('common.time')}</span>
              <div className="flex items-center gap-1">
                <input
                  type="text"
                  inputMode="numeric"
                  aria-label={t('countdown.hour')}
                  value={pad2(currentHour)}
                  onFocus={(e) => e.currentTarget.select()}
                  onChange={(e) => {
                    const nextH = clampInt(e.target.value, 23);
                    commit(currentIsoDate, nextH, currentMinute);
                  }}
                  className="h-6 w-10 rounded-md border border-[var(--border-subtle)] bg-[var(--bg-surface)] text-center text-xs tabular-nums text-[var(--fg-primary)] outline-none focus:border-[var(--accent)]"
                />
                <span className="text-[var(--fg-muted)]">:</span>
                <input
                  type="text"
                  inputMode="numeric"
                  aria-label={t('countdown.minute')}
                  value={pad2(currentMinute)}
                  onFocus={(e) => e.currentTarget.select()}
                  onChange={(e) => {
                    const nextM = clampInt(e.target.value, 59);
                    commit(currentIsoDate, currentHour, nextM);
                  }}
                  className="h-6 w-10 rounded-md border border-[var(--border-subtle)] bg-[var(--bg-surface)] text-center text-xs tabular-nums text-[var(--fg-primary)] outline-none focus:border-[var(--accent)]"
                />
              </div>
            </div>

            {/* 底部快捷操作栏 */}
            <div className="mt-2 flex items-center justify-between border-t border-[var(--border-subtle)] pt-2 text-[11px]">
              <button
                type="button"
                onClick={() => {
                  const now = new Date();
                  const nextIso = formatDateParts(
                    now.getFullYear(),
                    now.getMonth(),
                    now.getDate()
                  );
                  setViewYear(now.getFullYear());
                  setViewMonth(now.getMonth());
                  commit(nextIso, now.getHours(), now.getMinutes());
                }}
                className="rounded px-2 py-0.5 text-[var(--accent)] hover:bg-[var(--accent)]/10 cursor-pointer"
              >
                {t('common.now')}
              </button>
              <button
                type="button"
                onClick={() => onOpenChange(false)}
                className="rounded px-2 py-0.5 font-medium text-[var(--fg-secondary)] hover:bg-[var(--bg-hover)] hover:text-[var(--fg-primary)] cursor-pointer"
              >
                {t('common.done')}
              </button>
            </div>
          </div>,
          document.body
        )}
    </>
  );
};

function formatDurationCompact(ms: number): string {
  const totalSec = Math.max(1, Math.round(ms / 1000));
  const h = Math.floor(totalSec / 3600);
  const m = Math.floor((totalSec % 3600) / 60);
  const s = totalSec % 60;
  const parts: string[] = [];
  if (h > 0) parts.push(i18nT('document:countdown.compactUnits.hours', { value: h }));
  if (m > 0) parts.push(i18nT('document:countdown.compactUnits.minutes', { value: m }));
  if (s > 0 || parts.length === 0) {
    parts.push(i18nT('document:countdown.compactUnits.seconds', { value: s }));
  }
  return parts.join('');
}

const CountdownNodeView: React.FC<NodeViewProps> = ({
  node,
  editor,
  selected,
  updateAttributes,
  deleteNode,
  getPos,
}) => {
  const { t } = useTranslation('document');
  const mode: CountdownMode = node.attrs.mode === 'date' ? 'date' : 'duration';
  const targetAt: number | null =
    typeof node.attrs.targetAt === 'number' && Number.isFinite(node.attrs.targetAt)
      ? node.attrs.targetAt
      : null;
  const durationMs: number =
    typeof node.attrs.durationMs === 'number' && Number.isFinite(node.attrs.durationMs)
      ? Math.max(0, node.attrs.durationMs)
      : 0;
  const pausedRemainingMs: number | null =
    typeof node.attrs.pausedRemainingMs === 'number' &&
    Number.isFinite(node.attrs.pausedRemainingMs)
      ? Math.max(0, node.attrs.pausedRemainingMs)
      : null;
  const colorPreset = getColorPreset(node.attrs.color);
  const notifyOnEnd: boolean = node.attrs.notifyOnEnd !== false;
  const systemNotifyOnEnd: boolean = node.attrs.systemNotifyOnEnd === true;

  const [nowMs, setNowMs] = useState<number>(() => Date.now());
  const [paletteOpen, setPaletteOpen] = useState(false);
  const [settingsOpen, setSettingsOpen] = useState(false);

  // 设置弹窗草稿状态
  const [draftMode, setDraftMode] = useState<CountdownMode>('duration');
  const [draftDays, setDraftDays] = useState(0);
  const [draftHours, setDraftHours] = useState(0);
  const [draftMinutes, setDraftMinutes] = useState(0);
  const [draftSeconds, setDraftSeconds] = useState(0);
  const [draftDateValue, setDraftDateValue] = useState('');
  const [draftNotify, setDraftNotify] = useState(true);
  const [draftSystemNotify, setDraftSystemNotify] = useState(false);
  const [datePickerOpen, setDatePickerOpen] = useState(false);
  const [dateError, setDateError] = useState<string | null>(null);

  const paletteRef = useRef<HTMLDivElement | null>(null);
  const notifiedTargetRef = useRef<number | null>(null);
  const prevRemainingRef = useRef<number | null>(null);

  const isRunning = targetAt !== null && pausedRemainingMs === null;
  const remainingMs = useMemo(() => {
    if (pausedRemainingMs !== null) return pausedRemainingMs;
    if (targetAt === null) return 0;
    return Math.max(0, targetAt - nowMs);
  }, [pausedRemainingMs, targetAt, nowMs]);

  const isFinished = targetAt !== null && pausedRemainingMs === null && remainingMs <= 0;
  const isConfigured = targetAt !== null || pausedRemainingMs !== null;

  // 运行态按秒边界对齐刷新，仅当显示秒数真正变化时触发 setState，归零/暂停后立即释放定时器
  useEffect(() => {
    if (!isRunning || targetAt === null) return;
    let cancelled = false;
    let timerId: number | null = null;
    let lastDisplayedSec = Math.max(0, Math.ceil((targetAt - Date.now()) / 1000));

    const scheduleNext = () => {
      if (cancelled) return;
      const now = Date.now();
      const rem = targetAt - now;
      if (rem <= 0) {
        if (lastDisplayedSec !== 0) {
          lastDisplayedSec = 0;
          setNowMs(now);
        }
        return;
      }
      // 对齐到下一个显示秒数跳变点（rem 跨过整数秒），避免每秒 4 次无效重渲染
      const delayMs = Math.max(40, ((rem - 1) % 1000) + 15);
      timerId = window.setTimeout(() => {
        timerId = null;
        if (cancelled) return;
        const t = Date.now();
        const nextSec = Math.max(0, Math.ceil((targetAt - t) / 1000));
        if (nextSec !== lastDisplayedSec) {
          lastDisplayedSec = nextSec;
          setNowMs(t);
        }
        if (targetAt - t > 0) {
          scheduleNext();
        }
      }, delayMs);
    };

    if (targetAt - Date.now() <= 0) {
      setNowMs(Date.now());
      return;
    }
    scheduleNext();
    return () => {
      cancelled = true;
      if (timerId !== null) window.clearTimeout(timerId);
    };
  }, [isRunning, targetAt]);

  // 检测倒计时从 >0 跨越至 0，触发结束气泡提醒与/或系统通知
  useEffect(() => {
    const prev = prevRemainingRef.current;
    prevRemainingRef.current = remainingMs;
    if (
      (notifyOnEnd || systemNotifyOnEnd) &&
      isRunning &&
      targetAt !== null &&
      remainingMs <= 0 &&
      prev !== null &&
      prev > 0 &&
      notifiedTargetRef.current !== targetAt
    ) {
      notifiedTargetRef.current = targetAt;
      const msg =
        mode === 'date'
          ? t('countdown.finishedDateMsg', { time: formatReadableDateTime(targetAt) })
          : t('countdown.finishedDurationMsg', { duration: formatDurationCompact(durationMs) });
      const reminderTitle =
        mode === 'date'
          ? t('countdown.finishedDateTitle', { time: formatReadableDateTime(targetAt) })
          : t('countdown.finishedDurationTitle', { duration: formatDurationCompact(durationMs) });
      if (notifyOnEnd && typeof window !== 'undefined') {
        const instanceId = `${mode}-${targetAt}-${typeof getPos === 'function' ? getPos() : Math.random().toString(36).slice(2, 8)}`;
        window.dispatchEvent(
          new CustomEvent('sedge:countdown-finished', {
            detail: { id: instanceId, title: reminderTitle, message: msg },
          })
        );
      }
      if (systemNotifyOnEnd) {
        dispatchSystemNotification(t('countdown.notifyTitle'), msg);
      }
    }
  }, [remainingMs, notifyOnEnd, systemNotifyOnEnd, isRunning, targetAt, mode, durationMs, getPos, t]);

  // 点击外部或按 Esc 关闭调色盘
  useEffect(() => {
    if (!paletteOpen) return;
    const onDown = (e: MouseEvent) => {
      if (paletteRef.current && !paletteRef.current.contains(e.target as globalThis.Node)) {
        setPaletteOpen(false);
      }
    };
    const onKey = (e: KeyboardEvent) => {
      if (e.key === 'Escape') setPaletteOpen(false);
    };
    document.addEventListener('mousedown', onDown, true);
    window.addEventListener('keydown', onKey);
    return () => {
      document.removeEventListener('mousedown', onDown, true);
      window.removeEventListener('keydown', onKey);
    };
  }, [paletteOpen]);

  const openSettings = useCallback(() => {
    if (!editor.isEditable) return;
    setPaletteOpen(false);
    setDatePickerOpen(false);
    setDateError(null);
    setDraftMode(mode);
    setDraftNotify(notifyOnEnd);
    setDraftSystemNotify(systemNotifyOnEnd);

    const seedMs =
      remainingMs > 0 ? remainingMs : durationMs > 0 ? durationMs : 0;
    const parts = splitDurationMs(seedMs);
    setDraftDays(parts.days);
    setDraftHours(parts.hours);
    setDraftMinutes(parts.minutes);
    setDraftSeconds(parts.seconds);

    const seedDate =
      mode === 'date' && targetAt !== null && targetAt > Date.now()
        ? targetAt
        : Date.now() + 10 * 60 * 1000;
    setDraftDateValue(formatDateTimeLocalInput(seedDate));
    setSettingsOpen(true);
  }, [editor.isEditable, mode, notifyOnEnd, systemNotifyOnEnd, remainingMs, durationMs, targetAt]);

  const handleConfirmSettings = useCallback(() => {
    if (draftMode === 'duration') {
      const nextDurationMs =
        ((draftDays * 24 + draftHours) * 3600 + draftMinutes * 60 + draftSeconds) * 1000;
      const now = Date.now();
      setNowMs(now);
      notifiedTargetRef.current = null;
      prevRemainingRef.current = nextDurationMs;
      updateAttributes({
        mode: 'duration',
        durationMs: nextDurationMs,
        targetAt: nextDurationMs > 0 ? now + nextDurationMs : null,
        pausedRemainingMs: null,
        notifyOnEnd: draftNotify,
        systemNotifyOnEnd: draftSystemNotify,
      });
      setSettingsOpen(false);
      return;
    }

    const parsedDate = draftDateValue ? new Date(draftDateValue).getTime() : Number.NaN;
    if (!Number.isFinite(parsedDate)) {
      setDateError(t('countdown.invalidDateError'));
      return;
    }
    const now = Date.now();
    const diff = Math.max(0, parsedDate - now);
    setNowMs(now);
    notifiedTargetRef.current = null;
    prevRemainingRef.current = diff;
    updateAttributes({
      mode: 'date',
      durationMs: diff,
      targetAt: parsedDate,
      pausedRemainingMs: null,
      notifyOnEnd: draftNotify,
      systemNotifyOnEnd: draftSystemNotify,
    });
    setSettingsOpen(false);
  }, [
    draftMode,
    draftDays,
    draftHours,
    draftMinutes,
    draftSeconds,
    draftDateValue,
    draftNotify,
    draftSystemNotify,
    updateAttributes,
  ]);

  // 弹窗 Esc / Enter 快捷键
  useEffect(() => {
    if (!settingsOpen) return;
    const onKey = (e: KeyboardEvent) => {
      if (e.key === 'Escape') {
        e.preventDefault();
        if (datePickerOpen) {
          setDatePickerOpen(false);
        } else {
          setSettingsOpen(false);
        }
      } else if (e.key === 'Enter' && !e.isComposing && !datePickerOpen) {
        e.preventDefault();
        handleConfirmSettings();
      }
    };
    window.addEventListener('keydown', onKey);
    return () => window.removeEventListener('keydown', onKey);
  }, [settingsOpen, datePickerOpen, handleConfirmSettings]);

  const handleTogglePause = (e: React.MouseEvent) => {
    e.stopPropagation();
    if (!editor.isEditable) return;
    if (isRunning && remainingMs > 0) {
      updateAttributes({ pausedRemainingMs: remainingMs });
    } else if (pausedRemainingMs !== null && pausedRemainingMs > 0) {
      const now = Date.now();
      setNowMs(now);
      prevRemainingRef.current = pausedRemainingMs;
      updateAttributes({
        targetAt: now + pausedRemainingMs,
        pausedRemainingMs: null,
      });
    }
  };

  const handleReset = (e: React.MouseEvent) => {
    e.stopPropagation();
    if (!editor.isEditable) return;
    if (mode === 'duration' && durationMs > 0) {
      const now = Date.now();
      setNowMs(now);
      notifiedTargetRef.current = null;
      prevRemainingRef.current = durationMs;
      updateAttributes({
        targetAt: now + durationMs,
        pausedRemainingMs: null,
      });
    } else {
      openSettings();
    }
  };

  const parts = splitDurationMs(remainingMs);
  const units: ReadonlyArray<{ key: string; value: string; label: string }> = [
    { key: 'days', value: pad2(parts.days), label: t('countdown.units.days') },
    { key: 'hours', value: pad2(parts.hours), label: t('countdown.units.hours') },
    { key: 'minutes', value: pad2(parts.minutes), label: t('countdown.units.minutes') },
    { key: 'seconds', value: pad2(parts.seconds), label: t('countdown.units.seconds') },
  ];

  const showPauseControl =
    editor.isEditable && ((isRunning && remainingMs > 0) || (pausedRemainingMs !== null && pausedRemainingMs > 0));

  const selectThisNode = () => {
    if (typeof getPos === 'function') {
      const pos = getPos();
      if (typeof pos === 'number') {
        const sel = editor.state.selection as { from: number; to: number; node?: unknown };
        const alreadySelected = Boolean(sel.node && sel.from === pos);
        if (!alreadySelected) {
          editor.commands.setNodeSelection(pos);
        }
      }
    }
  };

  return (
    <NodeViewWrapper
      as="div"
      data-countdown-block="true"
      onContextMenu={() => {
        selectThisNode();
      }}
      className="my-3 select-none font-[family-name:var(--font-ui)]"
    >
      <div
        onClick={() => {
          if (editor.isEditable) openSettings();
        }}
        className={`group relative flex flex-col items-center justify-center rounded-2xl border bg-[var(--bg-surface)] px-6 py-6 transition-all ${
          editor.isEditable ? 'cursor-pointer' : ''
        } ${
          selected
            ? 'border-[var(--accent)] ring-1 ring-[var(--accent)]/20'
            : 'border-[var(--border-default)] hover:border-[var(--border-strong)]'
        }`}
      >
        {/* 右上角快捷操作栏（悬停 / 选中 / 调色盘展开时显现；拖拽时隐藏且不纳入预览） */}
        {editor.isEditable && (
          <div
            ref={paletteRef}
            data-no-block-drag="true"
            data-drag-ghost-omit="true"
            onClick={(e) => e.stopPropagation()}
            onMouseDown={(e) => e.stopPropagation()}
            className={`absolute right-3 top-3 z-20 flex items-center gap-1 transition-opacity ${
              selected || paletteOpen
                ? 'opacity-100 pointer-events-auto'
                : 'opacity-0 pointer-events-none group-hover:opacity-100 group-hover:pointer-events-auto'
            }`}
          >
            {showPauseControl && (
              <button
                type="button"
                title={pausedRemainingMs !== null ? t('countdown.resume') : t('countdown.pause')}
                aria-label={pausedRemainingMs !== null ? t('countdown.resume') : t('countdown.pause')}
                onClick={handleTogglePause}
                className="flex h-7 w-7 items-center justify-center rounded-lg text-[var(--fg-secondary)] transition-colors hover:bg-[var(--bg-hover)] hover:text-[var(--fg-primary)] cursor-pointer"
              >
                {pausedRemainingMs !== null ? (
                  <Play className="h-3.5 w-3.5" />
                ) : (
                  <Pause className="h-3.5 w-3.5" />
                )}
              </button>
            )}

            {mode === 'duration' && durationMs > 0 && isConfigured && (
              <button
                type="button"
                title={t('countdown.restart')}
                aria-label={t('countdown.restart')}
                onClick={handleReset}
                className="flex h-7 w-7 items-center justify-center rounded-lg text-[var(--fg-secondary)] transition-colors hover:bg-[var(--bg-hover)] hover:text-[var(--fg-primary)] cursor-pointer"
              >
                <RotateCcw className="h-3.5 w-3.5" />
              </button>
            )}

            <button
              type="button"
              title={t('countdown.settings')}
              aria-label={t('countdown.settings')}
              onClick={() => openSettings()}
              className="flex h-7 w-7 items-center justify-center rounded-lg text-[var(--fg-secondary)] transition-colors hover:bg-[var(--bg-hover)] hover:text-[var(--fg-primary)] cursor-pointer"
            >
              <Settings2 className="h-3.5 w-3.5" />
            </button>

            <div className="relative">
              <button
                type="button"
                title={t('countdown.changeColor')}
                aria-label={t('countdown.changeColor')}
                onClick={() => setPaletteOpen((v) => !v)}
                className={`flex h-7 w-7 items-center justify-center rounded-lg transition-colors cursor-pointer ${
                  paletteOpen
                    ? 'bg-[var(--bg-hover)] text-[var(--fg-primary)]'
                    : 'text-[var(--fg-secondary)] hover:bg-[var(--bg-hover)] hover:text-[var(--fg-primary)]'
                }`}
              >
                <Palette className="h-4 w-4" />
              </button>

              {paletteOpen && (
                <div
                  data-no-block-drag="true"
                  className="absolute right-0 top-full z-30 mt-1.5 rounded-xl border border-[var(--border-default)] bg-[var(--bg-elevated)] p-3 shadow-[var(--shadow-lg)]"
                >
                  <div className="mb-2 text-xs font-medium text-[var(--fg-secondary)]">{t('common.color')}</div>
                  <div className="flex items-center gap-2">
                    {COUNTDOWN_COLORS.map((preset) => {
                      const active = preset.id === colorPreset.id;
                      const colorLabel = t(preset.labelKey);
                      return (
                        <button
                          key={preset.id}
                          type="button"
                          title={colorLabel}
                          aria-label={colorLabel}
                          onClick={() => {
                            updateAttributes({ color: preset.id });
                            setPaletteOpen(false);
                          }}
                          style={{ backgroundColor: preset.bg }}
                          className={`relative h-6 w-6 rounded-md transition-transform cursor-pointer ${
                            active
                              ? 'ring-2 ring-[var(--accent)] ring-offset-2 ring-offset-[var(--bg-elevated)]'
                              : 'hover:scale-105'
                          }`}
                        />
                      );
                    })}
                  </div>
                </div>
              )}
            </div>

            <button
              type="button"
              title={t('countdown.delete')}
              aria-label={t('countdown.delete')}
              onClick={() => deleteNode()}
              className="flex h-7 w-7 items-center justify-center rounded-lg text-[var(--fg-secondary)] transition-colors hover:bg-red-500/10 hover:text-red-500 cursor-pointer"
            >
              <Trash2 className="h-3.5 w-3.5" />
            </button>
          </div>
        )}

        {/* 主体倒计时数字卡片 */}
        <div className="flex items-start justify-center gap-2 sm:gap-2.5">
          {units.map((unit, idx) => (
            <React.Fragment key={unit.key}>
              <div className="flex flex-col items-center gap-1.5">
                <div
                  style={{ backgroundColor: colorPreset.bg }}
                  className="flex h-[56px] min-w-[54px] items-center justify-center rounded-xl px-2.5 font-[family-name:var(--font-mono)] text-[28px] font-semibold leading-none tracking-tight text-white tabular-nums shadow-xs transition-colors"
                >
                  {unit.value}
                </div>
                <span
                  style={{ color: colorPreset.text }}
                  className="text-[12.5px] font-medium leading-none"
                >
                  {unit.label}
                </span>
              </div>

              {idx < units.length - 1 && (
                <div
                  aria-hidden="true"
                  className="flex h-[56px] flex-col items-center justify-center gap-2 px-0.5"
                >
                  <span
                    style={{ backgroundColor: colorPreset.bg }}
                    className="h-1.5 w-1.5 rounded-[2px] opacity-90"
                  />
                  <span
                    style={{ backgroundColor: colorPreset.bg }}
                    className="h-1.5 w-1.5 rounded-[2px] opacity-90"
                  />
                </div>
              )}
            </React.Fragment>
          ))}
        </div>

        {/* 状态副信息（仅在暂停、已结束或设定具体日期时轻量展示） */}
        {(pausedRemainingMs !== null || isFinished || (mode === 'date' && targetAt !== null)) && (
          <div className="mt-3 flex flex-wrap items-center justify-center gap-2 text-[11.5px] text-[var(--fg-muted)]">
            {pausedRemainingMs !== null && (
              <span className="rounded-md bg-[var(--bg-hover)] px-2 py-0.5 text-[var(--fg-secondary)]">
                {t('countdown.paused')}
              </span>
            )}
            {isFinished && (
              <span className="rounded-md bg-[var(--bg-hover)] px-2 py-0.5 text-[var(--fg-secondary)]">
                {t('countdown.finished')}
              </span>
            )}
            {mode === 'date' && targetAt !== null && (
              <span>{t('countdown.targetTime', { time: formatReadableDateTime(targetAt) })}</span>
            )}
          </div>
        )}
      </div>

      {/* 倒计时设置弹窗（Portal 渲染，严格对齐 Sedge 弹窗规范） */}
      {settingsOpen &&
        typeof document !== 'undefined' &&
        createPortal(
          <div
            data-no-block-drag="true"
            className="fixed inset-0 z-[130] flex items-center justify-center bg-black/35 p-4 font-[family-name:var(--font-ui)]"
            onMouseDown={(e) => {
              if (e.target === e.currentTarget) setSettingsOpen(false);
            }}
          >
            <div className="w-full max-w-[468px] rounded-2xl border border-[var(--border-default)] bg-[var(--bg-elevated)] p-5 text-[var(--fg-primary)] shadow-2xl">
              {/* 顶部标题栏 */}
              <div className="mb-4 flex items-center justify-between">
                <h3 className="text-[15px] font-semibold text-[var(--fg-primary)]">
                  {t('countdown.settings')}
                </h3>
                <button
                  type="button"
                  aria-label={t('common.close')}
                  onClick={() => setSettingsOpen(false)}
                  className="flex h-7 w-7 items-center justify-center rounded-lg text-[var(--fg-muted)] transition-colors hover:bg-[var(--bg-hover)] hover:text-[var(--fg-primary)] cursor-pointer"
                >
                  <X className="h-4 w-4" />
                </button>
              </div>

              {/* 模式一：输入倒计时时长 */}
              <div
                onClick={() => setDraftMode('duration')}
                className={`rounded-xl border p-4 transition-colors cursor-pointer ${
                  draftMode === 'duration'
                    ? 'border-[var(--accent)] bg-[var(--bg-surface)] ring-1 ring-[var(--accent)]/15'
                    : 'border-[var(--border-default)] bg-[var(--bg-surface)]/50 hover:border-[var(--border-strong)]'
                }`}
              >
                <div className="flex items-center gap-2.5">
                  <span
                    className={`flex h-4 w-4 items-center justify-center rounded-full border transition-colors ${
                      draftMode === 'duration'
                        ? 'border-[var(--accent)] bg-[var(--accent)]'
                        : 'border-[var(--border-strong)] bg-transparent'
                    }`}
                  >
                    {draftMode === 'duration' && (
                      <span className="h-1.5 w-1.5 rounded-full bg-[var(--accent-fg)]" />
                    )}
                  </span>
                  <span className="text-[13.5px] font-medium text-[var(--fg-primary)]">
                    {t('countdown.modeDuration')}
                  </span>
                </div>

                <div className="mt-3.5 grid grid-cols-4 gap-2.5">
                  {(
                    [
                      { key: 'days', label: t('countdown.units.days'), value: draftDays, max: 999, set: setDraftDays },
                      { key: 'hours', label: t('countdown.units.hours'), value: draftHours, max: 23, set: setDraftHours },
                      { key: 'minutes', label: t('countdown.units.minutes'), value: draftMinutes, max: 59, set: setDraftMinutes },
                      { key: 'seconds', label: t('countdown.units.seconds'), value: draftSeconds, max: 59, set: setDraftSeconds },
                    ] as const
                  ).map((field) => (
                    <label key={field.key} className="flex items-center gap-1.5">
                      <input
                        type="text"
                        inputMode="numeric"
                        value={String(field.value)}
                        onFocus={(e) => {
                          setDraftMode('duration');
                          e.currentTarget.select();
                        }}
                        onChange={(e) => {
                          setDraftMode('duration');
                          field.set(clampInt(e.target.value, field.max));
                        }}
                        className="h-8 w-full min-w-0 rounded-lg border border-[var(--border-default)] bg-[var(--bg-elevated)] px-2.5 text-[13px] text-[var(--fg-primary)] tabular-nums outline-none transition-colors focus:border-[var(--accent)]"
                      />
                      <span className="shrink-0 text-[13px] text-[var(--fg-secondary)]">
                        {field.label}
                      </span>
                    </label>
                  ))}
                </div>
              </div>

              {/* 模式二：选择具体日期 */}
              <div
                onClick={() => setDraftMode('date')}
                className={`mt-3 rounded-xl border p-4 transition-colors cursor-pointer ${
                  draftMode === 'date'
                    ? 'border-[var(--accent)] bg-[var(--bg-surface)] ring-1 ring-[var(--accent)]/15'
                    : 'border-[var(--border-default)] bg-[var(--bg-surface)]/50 hover:border-[var(--border-strong)]'
                }`}
              >
                <div className="flex items-center gap-2.5">
                  <span
                    className={`flex h-4 w-4 items-center justify-center rounded-full border transition-colors ${
                      draftMode === 'date'
                        ? 'border-[var(--accent)] bg-[var(--accent)]'
                        : 'border-[var(--border-strong)] bg-transparent'
                    }`}
                  >
                    {draftMode === 'date' && (
                      <span className="h-1.5 w-1.5 rounded-full bg-[var(--accent-fg)]" />
                    )}
                  </span>
                  <span className="text-[13.5px] font-medium text-[var(--fg-primary)]">
                    {t('countdown.modeDate')}
                  </span>
                </div>

                <div className="mt-3.5">
                  <CountdownDateTimePicker
                    value={draftDateValue}
                    active={draftMode === 'date'}
                    open={datePickerOpen}
                    onOpenChange={setDatePickerOpen}
                    onActivate={() => setDraftMode('date')}
                    onChange={(nextVal) => {
                      setDateError(null);
                      setDraftDateValue(nextVal);
                    }}
                  />
                  {dateError && (
                    <div className="mt-1.5 text-xs text-red-500">{dateError}</div>
                  )}
                </div>
              </div>

              {/* 底部：气泡提醒 / 系统通知 + 取消/确定 */}
              <div className="mt-5 flex flex-wrap items-center justify-between gap-3">
                <div className="flex flex-wrap items-center gap-4">
                  <button
                    type="button"
                    role="checkbox"
                    aria-checked={draftNotify}
                    onClick={() => setDraftNotify((v) => !v)}
                    className="flex items-center gap-2 text-[13px] text-[var(--fg-primary)] cursor-pointer"
                  >
                    <span
                      className={`flex h-4 w-4 items-center justify-center rounded-[4px] border transition-colors ${
                        draftNotify
                          ? 'border-[var(--accent)] bg-[var(--accent)] text-[var(--accent-fg)]'
                          : 'border-[var(--border-strong)] bg-transparent'
                      }`}
                    >
                      {draftNotify && <Check className="h-3 w-3 stroke-[2.5]" />}
                    </span>
                    <span className="whitespace-nowrap">{t('countdown.bubbleNotify')}</span>
                  </button>

                  <button
                    type="button"
                    role="checkbox"
                    aria-checked={draftSystemNotify}
                    onClick={() => setDraftSystemNotify((v) => !v)}
                    className="flex items-center gap-2 text-[13px] text-[var(--fg-primary)] cursor-pointer"
                  >
                    <span
                      className={`flex h-4 w-4 items-center justify-center rounded-[4px] border transition-colors ${
                        draftSystemNotify
                          ? 'border-[var(--accent)] bg-[var(--accent)] text-[var(--accent-fg)]'
                          : 'border-[var(--border-strong)] bg-transparent'
                      }`}
                    >
                      {draftSystemNotify && <Check className="h-3 w-3 stroke-[2.5]" />}
                    </span>
                    <span className="whitespace-nowrap">{t('countdown.systemNotify')}</span>
                  </button>
                </div>

                <div className="flex items-center gap-2">
                  <button
                    type="button"
                    onClick={() => setSettingsOpen(false)}
                    className="h-8 whitespace-nowrap rounded-lg border border-[var(--border-default)] bg-[var(--bg-surface)] px-3.5 text-[13px] font-medium text-[var(--fg-primary)] transition-colors hover:bg-[var(--bg-hover)] cursor-pointer"
                  >
                    {t('common.cancel')}
                  </button>
                  <button
                    type="button"
                    onClick={handleConfirmSettings}
                    className="h-8 whitespace-nowrap rounded-lg bg-[var(--accent)] px-4 text-[13px] font-medium text-[var(--accent-fg)] transition-opacity hover:opacity-90 cursor-pointer"
                  >
                    {t('common.confirm')}
                  </button>
                </div>
              </div>
            </div>
          </div>,
          document.body
        )}

      {/* 倒计时结束提醒已统一通过 sedge:countdown-finished 事件交由宿主 Toaster（右上角常驻）展示 */}
    </NodeViewWrapper>
  );
};

export const CountdownNode = Node.create({
  name: 'countdownBlock',
  group: 'block',
  atom: true,
  selectable: true,
  draggable: false,

  addAttributes() {
    return {
      mode: {
        default: 'duration',
        parseHTML: (el) => (el.getAttribute('data-mode') === 'date' ? 'date' : 'duration'),
        renderHTML: (attrs) => ({ 'data-mode': attrs.mode ?? 'duration' }),
      },
      targetAt: {
        default: null,
        parseHTML: (el) => {
          const raw = el.getAttribute('data-target-at');
          if (!raw) return null;
          const n = Number(raw);
          return Number.isFinite(n) ? n : null;
        },
        renderHTML: (attrs) =>
          typeof attrs.targetAt === 'number' ? { 'data-target-at': String(attrs.targetAt) } : {},
      },
      durationMs: {
        default: 0,
        parseHTML: (el) => {
          const n = Number(el.getAttribute('data-duration-ms') ?? '0');
          return Number.isFinite(n) && n >= 0 ? n : 0;
        },
        renderHTML: (attrs) => ({ 'data-duration-ms': String(attrs.durationMs ?? 0) }),
      },
      pausedRemainingMs: {
        default: null,
        parseHTML: (el) => {
          const raw = el.getAttribute('data-paused-remaining-ms');
          if (!raw) return null;
          const n = Number(raw);
          return Number.isFinite(n) && n >= 0 ? n : null;
        },
        renderHTML: (attrs) =>
          typeof attrs.pausedRemainingMs === 'number'
            ? { 'data-paused-remaining-ms': String(attrs.pausedRemainingMs) }
            : {},
      },
      color: {
        default: 'blue',
        parseHTML: (el) => getColorPreset(el.getAttribute('data-color')).id,
        renderHTML: (attrs) => ({ 'data-color': getColorPreset(attrs.color).id }),
      },
      notifyOnEnd: {
        default: true,
        parseHTML: (el) => el.getAttribute('data-notify-on-end') !== 'false',
        renderHTML: (attrs) => ({
          'data-notify-on-end': attrs.notifyOnEnd === false ? 'false' : 'true',
        }),
      },
      systemNotifyOnEnd: {
        default: false,
        parseHTML: (el) => el.getAttribute('data-system-notify-on-end') === 'true',
        renderHTML: (attrs) => ({
          'data-system-notify-on-end': attrs.systemNotifyOnEnd === true ? 'true' : 'false',
        }),
      },
    };
  },

  parseHTML() {
    return [{ tag: 'div[data-countdown-block]' }];
  },

  renderHTML({ HTMLAttributes }) {
    return [
      'div',
      mergeAttributes(HTMLAttributes, { 'data-countdown-block': 'true' }),
      i18nT('document:countdown.defaultLabel'),
    ];
  },

  addNodeView() {
    return ReactNodeViewRenderer(CountdownNodeView);
  },
});
