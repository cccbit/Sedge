import React, { useCallback, useEffect, useLayoutEffect, useMemo, useRef, useState } from 'react';
import { createPortal } from 'react-dom';
import { t as i18nT, useTranslation } from '@sedge/i18n';
import { Node, mergeAttributes } from '@tiptap/core';
import { NodeViewWrapper, ReactNodeViewRenderer, type NodeViewProps } from '@tiptap/react';
import {
  AlarmClock,
  Calendar as CalendarIcon,
  Check,
  ChevronDown,
  ChevronLeft,
  ChevronRight,
} from 'lucide-react';

const WEEKDAY_KEYS = ['mon', 'tue', 'wed', 'thu', 'fri', 'sat', 'sun'] as const;

const REMIND_OFFSET_VALUES = [0, 5, 15, 30, 60, 120, 1440, 2880, 10080] as const;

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

function getTomorrowIsoDate(): string {
  const d = new Date();
  d.setDate(d.getDate() + 1);
  return toIsoDate(d.getFullYear(), d.getMonth(), d.getDate());
}

function parseIsoDate(raw: unknown): { year: number; monthIndex: number; day: number } {
  if (typeof raw === 'string') {
    const match = /^(\d{4})-(\d{2})-(\d{2})$/.exec(raw.trim());
    if (match) {
      const year = Number(match[1]);
      const monthIndex = Number(match[2]) - 1;
      const day = Number(match[3]);
      if (
        Number.isFinite(year) &&
        Number.isFinite(monthIndex) &&
        monthIndex >= 0 &&
        monthIndex <= 11 &&
        Number.isFinite(day) &&
        day >= 1 &&
        day <= 31
      ) {
        return { year, monthIndex, day };
      }
    }
  }
  const d = new Date();
  d.setDate(d.getDate() + 1);
  return { year: d.getFullYear(), monthIndex: d.getMonth(), day: d.getDate() };
}

function parseTimeStr(raw: unknown): { hour: number; minute: number; text: string } {
  if (typeof raw === 'string') {
    const match = /^(\d{1,2}):(\d{2})$/.exec(raw.trim());
    if (match) {
      const hour = Math.min(23, Math.max(0, Number(match[1])));
      const minute = Math.min(59, Math.max(0, Number(match[2])));
      return { hour, minute, text: `${pad2(hour)}:${pad2(minute)}` };
    }
  }
  return { hour: 9, minute: 0, text: '09:00' };
}

function formatRelativeDateLabel(isoDate: string): string {
  const parsed = parseIsoDate(isoDate);
  const now = new Date();
  const todayStart = new Date(now.getFullYear(), now.getMonth(), now.getDate()).getTime();
  const targetStart = new Date(parsed.year, parsed.monthIndex, parsed.day).getTime();
  const diffDays = Math.round((targetStart - todayStart) / 86400000);

  if (diffDays === 0) return i18nT('document:dateReminder.today');
  if (diffDays === 1) return i18nT('document:dateReminder.tomorrow');
  if (diffDays === 2) return i18nT('document:dateReminder.dayAfterTomorrow');
  if (diffDays === -1) return i18nT('document:dateReminder.yesterday');
  if (diffDays === -2) return i18nT('document:dateReminder.dayBeforeYesterday');
  if (parsed.year === now.getFullYear()) {
    return i18nT('document:dateReminder.monthDay', {
      month: parsed.monthIndex + 1,
      day: parsed.day,
    });
  }
  return i18nT('document:dateReminder.yearMonthDay', {
    year: parsed.year,
    month: parsed.monthIndex + 1,
    day: parsed.day,
  });
}

function getTargetTimestampMs(isoDate: string, hasTime: boolean, timeStr: string): number {
  const { year, monthIndex, day } = parseIsoDate(isoDate);
  if (hasTime) {
    const { hour, minute } = parseTimeStr(timeStr);
    return new Date(year, monthIndex, day, hour, minute, 0, 0).getTime();
  }
  return new Date(year, monthIndex, day, 9, 0, 0, 0).getTime();
}

function buildCalendarGrid(year: number, monthIndex: number) {
  const firstDay = new Date(year, monthIndex, 1);
  // 周一为 0，周日为 6
  const startOffset = (firstDay.getDay() + 6) % 7;
  const daysInMonth = new Date(year, monthIndex + 1, 0).getDate();
  const daysInPrevMonth = new Date(year, monthIndex, 0).getDate();

  const cells: Array<{
    iso: string;
    day: number;
    inMonth: boolean;
  }> = [];

  for (let i = startOffset - 1; i >= 0; i -= 1) {
    const d = daysInPrevMonth - i;
    const prevDate = new Date(year, monthIndex - 1, d);
    cells.push({
      iso: toIsoDate(prevDate.getFullYear(), prevDate.getMonth(), prevDate.getDate()),
      day: d,
      inMonth: false,
    });
  }

  for (let d = 1; d <= daysInMonth; d += 1) {
    cells.push({
      iso: toIsoDate(year, monthIndex, d),
      day: d,
      inMonth: true,
    });
  }

  const remaining = 42 - cells.length;
  for (let d = 1; d <= remaining; d += 1) {
    const nextDate = new Date(year, monthIndex + 1, d);
    cells.push({
      iso: toIsoDate(nextDate.getFullYear(), nextDate.getMonth(), nextDate.getDate()),
      day: d,
      inMonth: false,
    });
  }

  return cells;
}

function dispatchReminderNotification(title: string, body: string): void {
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

const ReminderCheckbox: React.FC<{
  checked: boolean;
  label: string;
  onChange: (next: boolean) => void;
}> = ({ checked, label, onChange }) => (
  <button
    type="button"
    role="checkbox"
    aria-checked={checked}
    onClick={() => onChange(!checked)}
    className="flex w-fit items-center gap-2 text-[13px] text-[var(--fg-primary)] select-none cursor-pointer"
  >
    <span
      className={`flex h-4 w-4 shrink-0 items-center justify-center rounded-[5px] border transition-colors ${
        checked
          ? 'border-[var(--accent)] bg-[var(--accent)] text-[var(--accent-fg)]'
          : 'border-[var(--border-strong,var(--border-default))] bg-[var(--bg-surface)]'
      }`}
    >
      {checked && <Check className="h-3 w-3" strokeWidth={2.75} />}
    </span>
    <span>{label}</span>
  </button>
);

function DateReminderNodeView({
  node,
  updateAttributes,
  editor,
  getPos,
  selected,
}: NodeViewProps) {
  const { t } = useTranslation('document');
  const dateIso = typeof node.attrs.date === 'string' && node.attrs.date ? node.attrs.date : getTomorrowIsoDate();
  const hasTime = node.attrs.hasTime !== false;
  const timeStr = parseTimeStr(node.attrs.time).text;
  const remind = node.attrs.remind !== false;
  const remindOffsetMinutes =
    typeof node.attrs.remindOffsetMinutes === 'number' && Number.isFinite(node.attrs.remindOffsetMinutes)
      ? node.attrs.remindOffsetMinutes
      : 0;
  const notified = node.attrs.notified === true;
  const autoOpen = node.attrs.autoOpen === true;

  const [open, setOpen] = useState(autoOpen);
  const autoOpenedRef = useRef(false);
  const [monthPickerOpen, setMonthPickerOpen] = useState(false);
  const [openSelect, setOpenSelect] = useState<null | 'time' | 'remind'>(null);

  // 新插入节点时自动弹出设置面板，并立即清除标记避免后续重开文档时自动弹出
  useEffect(() => {
    if (!autoOpen || autoOpenedRef.current) return;
    autoOpenedRef.current = true;
    setOpen(true);
    updateAttributes({ autoOpen: false });
  }, [autoOpen, updateAttributes]);

  const initialParsed = parseIsoDate(dateIso);
  const [viewYear, setViewYear] = useState(initialParsed.year);
  const [viewMonth, setViewMonth] = useState(initialParsed.monthIndex);

  const triggerRef = useRef<HTMLButtonElement | null>(null);
  const panelRef = useRef<HTMLDivElement | null>(null);
  const [pos, setPos] = useState<{ top: number; left: number; ready: boolean }>({
    top: 0,
    left: 0,
    ready: false,
  });

  const now = new Date();
  const todayIso = toIsoDate(now.getFullYear(), now.getMonth(), now.getDate());
  const targetMs = getTargetTimestampMs(dateIso, hasTime, timeStr);
  const isOverdue = remind && targetMs < Date.now();

  // 打开面板时同步展示月份
  useEffect(() => {
    if (!open) {
      setMonthPickerOpen(false);
      setOpenSelect(null);
      return;
    }
    const p = parseIsoDate(dateIso);
    setViewYear(p.year);
    setViewMonth(p.monthIndex);
  }, [open, dateIso]);

  // 智能锚定定位，避免被编辑器裁剪或溢出视口
  useLayoutEffect(() => {
    if (!open || !triggerRef.current) {
      setPos((p) => (p.ready ? { ...p, ready: false } : p));
      return;
    }
    const compute = () => {
      const trigger = triggerRef.current;
      if (!trigger || !trigger.isConnected) return;
      const rect = trigger.getBoundingClientRect();
      const panelW = panelRef.current?.offsetWidth ?? 292;
      const panelH = panelRef.current?.offsetHeight ?? 440;
      const margin = 8;

      let left = rect.left;
      if (left + panelW > window.innerWidth - margin) {
        left = Math.max(margin, window.innerWidth - panelW - margin);
      }
      if (left < margin) left = margin;

      const spaceBelow = window.innerHeight - rect.bottom - margin;
      const spaceAbove = rect.top - margin;
      let top = rect.bottom + 6;
      if (spaceBelow < panelH && spaceAbove > spaceBelow) {
        top = Math.max(margin, rect.top - panelH - 6);
      } else if (top + panelH > window.innerHeight - margin) {
        top = Math.max(margin, window.innerHeight - panelH - margin);
      }

      setPos({ top, left, ready: true });
    };
    compute();
    const raf = requestAnimationFrame(compute);
    window.addEventListener('resize', compute);
    window.addEventListener('scroll', compute, true);
    return () => {
      cancelAnimationFrame(raf);
      window.removeEventListener('resize', compute);
      window.removeEventListener('scroll', compute, true);
    };
  }, [open, hasTime, remind, monthPickerOpen]);

  // 点击外部 / Esc 关闭
  useEffect(() => {
    if (!open) return;
    const onPointerDown = (e: MouseEvent) => {
      const target = e.target as globalThis.Node | null;
      if (!target) return;
      if (panelRef.current?.contains(target)) return;
      if (triggerRef.current?.contains(target)) return;
      setOpen(false);
    };
    const onKeyDown = (e: KeyboardEvent) => {
      if (e.key === 'Escape') {
        e.preventDefault();
        e.stopPropagation();
        if (openSelect) {
          setOpenSelect(null);
        } else if (monthPickerOpen) {
          setMonthPickerOpen(false);
        } else {
          setOpen(false);
        }
      }
    };
    document.addEventListener('mousedown', onPointerDown, true);
    document.addEventListener('keydown', onKeyDown, true);
    return () => {
      document.removeEventListener('mousedown', onPointerDown, true);
      document.removeEventListener('keydown', onKeyDown, true);
    };
  }, [open, openSelect, monthPickerOpen]);

  // 低频提醒检查（每 30 秒一次，仅在开启提醒且未通知过时运行）
  useEffect(() => {
    if (!remind || notified) return;
    const triggerMs = targetMs - remindOffsetMinutes * 60000;
    const check = () => {
      const diff = Date.now() - triggerMs;
      // 仅在到达后 24 小时内触发，避免打开很久以前的历史文档时轰炸弹窗
      if (diff >= 0 && diff < 86400000) {
        updateAttributes({ notified: true });
        const label = `${formatRelativeDateLabel(dateIso)}${hasTime ? ` ${timeStr}` : ''}`;
        dispatchReminderNotification(
          t('dateReminder.notifyTitle'),
          t('dateReminder.notifyBody', { label })
        );
      }
    };
    check();
    const timer = window.setInterval(check, 30000);
    return () => window.clearInterval(timer);
  }, [remind, notified, targetMs, remindOffsetMinutes, dateIso, hasTime, timeStr, updateAttributes, t]);

  const calendarCells = useMemo(
    () => buildCalendarGrid(viewYear, viewMonth),
    [viewYear, viewMonth]
  );

  const displayLabel = `${formatRelativeDateLabel(dateIso)}${hasTime ? ` ${timeStr}` : ''}`;
  const getRemindOffsetLabel = (val: number) => {
    const key = String(val);
    if ((REMIND_OFFSET_VALUES as readonly number[]).includes(val)) {
      return t(`dateReminder.offsets.${key}`);
    }
    return t('dateReminder.offsets.0');
  };
  const remindOffsetLabel = getRemindOffsetLabel(remindOffsetMinutes);

  const selectThisNode = useCallback(() => {
    if (typeof getPos === 'function') {
      const posVal = getPos();
      if (typeof posVal === 'number') {
        const sel = editor.state.selection as { from: number; to: number; node?: unknown };
        const alreadySelected = Boolean(sel.node && sel.from === posVal);
        if (!alreadySelected) {
          editor.commands.setNodeSelection(posVal);
        }
      }
    }
  }, [editor, getPos]);

  const shiftMonth = (delta: number) => {
    const next = new Date(viewYear, viewMonth + delta, 1);
    setViewYear(next.getFullYear());
    setViewMonth(next.getMonth());
  };

  return (
    <NodeViewWrapper
      as="span"
      data-date-reminder=""
      onContextMenu={() => {
        selectThisNode();
      }}
      className="relative inline-flex items-baseline align-baseline"
    >
      <button
        ref={triggerRef}
        type="button"
        contentEditable={false}
        onClick={(e) => {
          e.preventDefault();
          e.stopPropagation();
          selectThisNode();
          if (editor.isEditable) {
            setOpen((v) => !v);
          }
        }}
        title={
          remind
            ? `${dateIso}${hasTime ? ` ${timeStr}` : ''} · ${remindOffsetLabel}`
            : `${dateIso}${hasTime ? ` ${timeStr}` : ''}`
        }
        className={`inline-flex items-center gap-1 rounded-md px-1.5 py-0.5 align-baseline font-[family-name:var(--font-ui)] text-[0.95em] leading-[1.35] transition-colors select-none cursor-pointer ${
          remind
            ? isOverdue
              ? 'text-red-500 hover:bg-red-500/10 dark:text-red-400'
              : 'text-[#f97316] hover:bg-[#f97316]/10 dark:text-[#fb923c]'
            : 'text-[var(--fg-secondary)] hover:bg-[var(--bg-hover)]'
        } ${selected || open ? 'ring-[1.5px] ring-[var(--accent)]/60 bg-[var(--bg-hover)]/60' : ''}`}
      >
        {remind ? (
          <AlarmClock className="h-[1em] w-[1em] shrink-0" strokeWidth={2.2} />
        ) : (
          <CalendarIcon className="h-[0.95em] w-[0.95em] shrink-0" strokeWidth={2} />
        )}
        <span className="whitespace-nowrap font-medium tabular-nums">{displayLabel}</span>
      </button>

      {open &&
        editor.isEditable &&
        typeof document !== 'undefined' &&
        createPortal(
          <div
            ref={panelRef}
            data-no-block-drag="true"
            style={{
              position: 'fixed',
              top: pos.top,
              left: pos.left,
              visibility: pos.ready ? 'visible' : 'hidden',
            }}
            onMouseDown={(e) => e.stopPropagation()}
            onClick={(e) => e.stopPropagation()}
            className="z-[110] w-[292px] rounded-xl border border-[var(--border-default)] bg-[var(--bg-elevated)] font-[family-name:var(--font-ui)] text-sm text-[var(--fg-primary)] shadow-[var(--shadow-lg)] select-none"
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
                            updateAttributes({ date: cell.iso, notified: false });
                            const p = parseIsoDate(cell.iso);
                            setViewYear(p.year);
                            setViewMonth(p.monthIndex);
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

            {/* 下半部：设置时间与提醒 */}
            <div className="space-y-3 border-t border-[var(--border-subtle)] px-4 py-3.5">
              {/* 设置时间 */}
              <div className="space-y-2">
                <ReminderCheckbox
                  checked={hasTime}
                  label={t('dateReminder.setTime')}
                  onChange={(checked) => {
                    updateAttributes({ hasTime: checked, notified: false });
                    if (!checked) setOpenSelect(null);
                  }}
                />
                {hasTime && (
                  <div className="relative">
                    <button
                      type="button"
                      onClick={() => setOpenSelect((s) => (s === 'time' ? null : 'time'))}
                      className="flex h-9 w-full items-center justify-between rounded-lg border border-[var(--border-default)] bg-[var(--bg-surface)] px-3 text-[13px] text-[var(--fg-primary)] transition-colors hover:bg-[var(--bg-hover)] cursor-pointer"
                    >
                      <span className="tabular-nums">{timeStr}</span>
                      <ChevronDown className="h-3.5 w-3.5 text-[var(--fg-muted)]" />
                    </button>
                    {openSelect === 'time' && (
                      <div className="sedge-scroll absolute left-0 right-0 bottom-full z-20 mb-1 max-h-48 overflow-y-auto rounded-lg border border-[var(--border-default)] bg-[var(--bg-elevated)] p-1 shadow-xl">
                        {TIME_OPTIONS.map((t) => (
                          <button
                            key={t}
                            type="button"
                            onClick={() => {
                              updateAttributes({ time: t, notified: false });
                              setOpenSelect(null);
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
                )}
              </div>

              {/* 提醒 */}
              <div className="space-y-2">
                <ReminderCheckbox
                  checked={remind}
                  label={t('dateReminder.remind')}
                  onChange={(checked) => {
                    updateAttributes({ remind: checked, notified: false });
                    if (!checked) setOpenSelect(null);
                  }}
                />
                {remind && (
                  <div className="relative">
                    <button
                      type="button"
                      onClick={() => setOpenSelect((s) => (s === 'remind' ? null : 'remind'))}
                      className="flex h-9 w-full items-center justify-between rounded-lg border border-[var(--border-default)] bg-[var(--bg-surface)] px-3 text-[13px] text-[var(--fg-primary)] transition-colors hover:bg-[var(--bg-hover)] cursor-pointer"
                    >
                      <span className="truncate">{remindOffsetLabel}</span>
                      <ChevronDown className="h-3.5 w-3.5 shrink-0 text-[var(--fg-muted)]" />
                    </button>
                    {openSelect === 'remind' && (
                      <div className="sedge-scroll absolute left-0 right-0 bottom-full z-20 mb-1 max-h-48 overflow-y-auto rounded-lg border border-[var(--border-default)] bg-[var(--bg-elevated)] p-1 shadow-xl">
                        {REMIND_OFFSET_VALUES.map((val) => {
                          const optLabel = getRemindOffsetLabel(val);
                          return (
                            <button
                              key={val}
                              type="button"
                              onClick={() => {
                                updateAttributes({ remindOffsetMinutes: val, notified: false });
                                setOpenSelect(null);
                              }}
                              className={`flex w-full items-center justify-between rounded-md px-2.5 py-1.5 text-left text-[13px] transition-colors cursor-pointer ${
                                val === remindOffsetMinutes
                                  ? 'bg-[var(--accent-soft)] font-medium text-[var(--accent)]'
                                  : 'text-[var(--fg-primary)] hover:bg-[var(--bg-hover)]'
                              }`}
                            >
                              <span className="truncate">{optLabel}</span>
                              {val === remindOffsetMinutes && (
                                <Check className="h-3.5 w-3.5 shrink-0 text-[var(--accent)]" />
                              )}
                            </button>
                          );
                        })}
                      </div>
                    )}
                  </div>
                )}
              </div>

              {remind && (
                <div className="pt-0.5 text-[12px] text-[var(--fg-muted)]">
                  {remindOffsetMinutes === 0
                    ? t('dateReminder.remindSummaryAtTime')
                    : t('dateReminder.remindSummaryBefore', { offset: remindOffsetLabel })}
                </div>
              )}
            </div>
          </div>,
          document.body
        )}
    </NodeViewWrapper>
  );
}

export const DateReminderNode = Node.create({
  name: 'dateReminder',
  group: 'inline',
  inline: true,
  atom: true,

  addAttributes() {
    return {
      date: { default: '' },
      hasTime: { default: true },
      time: { default: '09:00' },
      remind: { default: true },
      remindOffsetMinutes: { default: 0 },
      notified: { default: false },
      autoOpen: { default: false },
    };
  },

  parseHTML() {
    return [{ tag: 'span[data-date-reminder]' }];
  },

  renderHTML({ HTMLAttributes }) {
    return ['span', mergeAttributes(HTMLAttributes, { 'data-date-reminder': '' })];
  },

  addNodeView() {
    return ReactNodeViewRenderer(DateReminderNodeView);
  },
});

export { getTomorrowIsoDate };
