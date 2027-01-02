import React, { useMemo, useState } from 'react';
import { ChevronLeft, ChevronRight, Plus } from 'lucide-react';
import { formatDate, useTranslation } from '@sedge/i18n';
import { PILL_COLOR_CLASSES, formatCellToString } from './repository';
import type { DatabaseColumn, DatabaseRecord } from './types';

function formatIsoDate(y: number, m: number, d: number): string {
  return `${y}-${String(m + 1).padStart(2, '0')}-${String(d).padStart(2, '0')}`;
}

const WEEKDAY_KEYS = ['mon', 'tue', 'wed', 'thu', 'fri', 'sat', 'sun'] as const;

export const DatabaseListView: React.FC<{
  records: readonly DatabaseRecord[];
  titleColumn: DatabaseColumn;
  visibleColumns: readonly DatabaseColumn[];
  readOnly: boolean;
  onOpenDetail: (recordId: string) => void;
  onAddRecord: () => void;
}> = ({ records, titleColumn, visibleColumns, readOnly, onOpenDetail, onAddRecord }) => {
  const { t } = useTranslation('database');
  const metaColumns = visibleColumns.filter((c) => c.id !== titleColumn.id).slice(0, 4);

  return (
    <div className="sedge-scroll flex-1 overflow-y-auto px-5 py-3">
      <div className="mx-auto max-w-4xl divide-y divide-[var(--border-subtle)] rounded-xl border border-[var(--border-subtle)] bg-[var(--bg-surface)]">
        {records.map((rec) => {
          const title =
            formatCellToString(titleColumn, rec.values[titleColumn.id]) ||
            t('defaults.untitledRecord');
          return (
            <button
              key={rec.id}
              type="button"
              onClick={() => onOpenDetail(rec.id)}
              className="flex w-full items-center justify-between gap-4 px-4 py-2.5 text-left transition-colors hover:bg-[var(--bg-hover)]"
            >
              <span
                title={title}
                className="min-w-0 flex-1 truncate text-[13px] font-medium text-[var(--fg-primary)]"
              >
                {title}
              </span>
              <div className="flex shrink-0 items-center gap-2">
                {metaColumns.map((col) => {
                  const raw = rec.values[col.id];
                  const txt = formatCellToString(col, raw);
                  if (!txt) return null;
                  if (col.type === 'select' || col.type === 'status') {
                    const opt = col.options?.find((o) => o.id === raw);
                    const optLabel = opt?.label ?? txt;
                    return (
                      <span
                        key={col.id}
                        title={optLabel}
                        className={`inline-flex max-w-[140px] rounded-md border px-1.5 py-0.5 text-[11px] ${PILL_COLOR_CLASSES[opt?.color ?? 'gray_1']}`}
                      >
                        <span className="truncate">{optLabel}</span>
                      </span>
                    );
                  }
                  return (
                    <span
                      key={col.id}
                      title={txt}
                      className="max-w-[140px] truncate text-[11.5px] tabular-nums text-[var(--fg-muted)]"
                    >
                      {txt}
                    </span>
                  );
                })}
              </div>
            </button>
          );
        })}

        {!readOnly && (
          <button
            type="button"
            onClick={onAddRecord}
            className="flex w-full items-center gap-1.5 px-4 py-2.5 text-xs text-[var(--fg-muted)] transition-colors hover:bg-[var(--bg-hover)] hover:text-[var(--fg-primary)]"
          >
            <Plus className="h-3.5 w-3.5 text-[var(--sidebar-icon)]" />
            <span>{t('list.newRecord')}</span>
          </button>
        )}
      </div>
    </div>
  );
};

export const DatabaseCalendarView: React.FC<{
  records: readonly DatabaseRecord[];
  titleColumn: DatabaseColumn;
  dateColumn: DatabaseColumn | null;
  statusColumn: DatabaseColumn | null;
  readOnly: boolean;
  onOpenDetail: (recordId: string) => void;
  onAddRecordWithDate: (isoDate: string) => void;
}> = ({
  records,
  titleColumn,
  dateColumn,
  statusColumn,
  readOnly,
  onOpenDetail,
  onAddRecordWithDate,
}) => {
  const { t } = useTranslation('database');
  const now = useMemo(() => new Date(), []);
  const [viewYear, setViewYear] = useState(now.getFullYear());
  const [viewMonth, setViewMonth] = useState(now.getMonth());
  const todayIso = formatIsoDate(now.getFullYear(), now.getMonth(), now.getDate());

  const recordsByDate = useMemo(() => {
    const map = new Map<string, DatabaseRecord[]>();
    if (!dateColumn) return map;
    for (const rec of records) {
      const raw = rec.values[dateColumn.id];
      if (typeof raw !== 'string') continue;
      const key = raw.trim().slice(0, 10);
      if (!/^\d{4}-\d{2}-\d{2}$/.test(key)) continue;
      const list = map.get(key) ?? [];
      list.push(rec);
      map.set(key, list);
    }
    return map;
  }, [records, dateColumn]);

  const calendarCells = useMemo(() => {
    const first = new Date(viewYear, viewMonth, 1);
    const offset = (first.getDay() + 6) % 7;
    const daysInMonth = new Date(viewYear, viewMonth + 1, 0).getDate();
    const total = Math.ceil((offset + daysInMonth) / 7) * 7;
    const cells: Array<{ day: number; iso: string; inMonth: boolean }> = [];
    for (let i = 0; i < total; i += 1) {
      const d = new Date(viewYear, viewMonth, 1 - offset + i);
      cells.push({
        day: d.getDate(),
        iso: formatIsoDate(d.getFullYear(), d.getMonth(), d.getDate()),
        inMonth: d.getMonth() === viewMonth,
      });
    }
    return cells;
  }, [viewYear, viewMonth]);

  if (!dateColumn) {
    return (
      <div className="flex flex-1 items-center justify-center p-6 text-xs text-[var(--fg-muted)]">
        {t('calendar.missingDateColumn')}
      </div>
    );
  }

  const shiftMonth = (delta: number) => {
    const next = new Date(viewYear, viewMonth + delta, 1);
    setViewYear(next.getFullYear());
    setViewMonth(next.getMonth());
  };

  const monthHeading = formatDate(new Date(viewYear, viewMonth, 1), {
    year: 'numeric',
    month: 'long',
  });

  return (
    <div className="flex min-h-0 flex-1 flex-col overflow-hidden px-5 py-3">
      <div className="mb-2.5 flex flex-wrap items-center justify-between gap-2">
        <div className="flex min-w-0 items-center gap-2">
          <span className="truncate text-sm font-semibold tabular-nums text-[var(--fg-primary)]">
            {monthHeading}
          </span>
          <span
            title={t('calendar.byColumn', { name: dateColumn.name })}
            className="max-w-[180px] truncate rounded-md bg-[var(--bg-muted)] px-1.5 py-0.5 text-[10.5px] text-[var(--fg-muted)]"
          >
            {t('calendar.byColumn', { name: dateColumn.name })}
          </span>
        </div>
        <div className="flex shrink-0 items-center gap-1">
          <button
            type="button"
            onClick={() => shiftMonth(-1)}
            className="rounded-md border border-[var(--border-subtle)] p-1 text-[var(--sidebar-icon)] hover:bg-[var(--bg-hover)]"
            aria-label={t('calendar.prevMonth')}
          >
            <ChevronLeft className="h-3.5 w-3.5" />
          </button>
          <button
            type="button"
            onClick={() => {
              setViewYear(now.getFullYear());
              setViewMonth(now.getMonth());
            }}
            className="rounded-md border border-[var(--border-subtle)] px-2.5 py-1 text-xs text-[var(--fg-primary)] hover:bg-[var(--bg-hover)]"
          >
            {t('calendar.today')}
          </button>
          <button
            type="button"
            onClick={() => shiftMonth(1)}
            className="rounded-md border border-[var(--border-subtle)] p-1 text-[var(--sidebar-icon)] hover:bg-[var(--bg-hover)]"
            aria-label={t('calendar.nextMonth')}
          >
            <ChevronRight className="h-3.5 w-3.5" />
          </button>
        </div>
      </div>

      <div className="grid grid-cols-7 border-x border-t border-[var(--border-subtle)] bg-[var(--bg-app)] text-center text-[11px] font-medium text-[var(--fg-muted)] rounded-t-xl">
        {WEEKDAY_KEYS.map((key) => (
          <div
            key={key}
            className="truncate border-r border-[var(--border-subtle)] px-1 py-1.5 last:border-r-0"
          >
            {t(`calendar.weekdays.${key}`)}
          </div>
        ))}
      </div>

      <div className="sedge-scroll grid flex-1 grid-cols-7 auto-rows-fr overflow-y-auto border-x border-b border-[var(--border-subtle)] rounded-b-xl">
        {calendarCells.map((cell, idx) => {
          const items = recordsByDate.get(cell.iso) ?? [];
          const isToday = cell.iso === todayIso;
          return (
            <div
              key={cell.iso}
              className={`group/day flex min-h-[88px] flex-col gap-1 border-t border-r border-[var(--border-subtle)] p-1.5 ${
                (idx + 1) % 7 === 0 ? 'border-r-0' : ''
              } ${cell.inMonth ? 'bg-[var(--bg-surface)]' : 'bg-[var(--bg-app)]/50'}`}
            >
              <div className="flex items-center justify-between">
                <span
                  className={`inline-flex h-5 min-w-5 items-center justify-center rounded-full px-1 text-[11px] tabular-nums ${
                    isToday
                      ? 'bg-[var(--accent)] font-semibold text-[var(--accent-fg)]'
                      : cell.inMonth
                        ? 'text-[var(--fg-primary)]'
                        : 'text-[var(--fg-muted)]/60'
                  }`}
                >
                  {cell.day}
                </span>
                {!readOnly && (
                  <button
                    type="button"
                    title={t('calendar.addRecordOnDate')}
                    onClick={() => onAddRecordWithDate(cell.iso)}
                    className="rounded p-0.5 text-[var(--sidebar-icon)] opacity-0 transition-opacity hover:bg-[var(--bg-hover)] group-hover/day:opacity-100"
                  >
                    <Plus className="h-3 w-3" />
                  </button>
                )}
              </div>

              <div className="space-y-0.5 overflow-hidden">
                {items.slice(0, 3).map((rec) => {
                  const title =
                    formatCellToString(titleColumn, rec.values[titleColumn.id]) ||
                    t('defaults.untitledRecord');
                  const statusOpt =
                    statusColumn && typeof rec.values[statusColumn.id] === 'string'
                      ? statusColumn.options?.find((o) => o.id === rec.values[statusColumn.id])
                      : undefined;
                  return (
                    <button
                      key={rec.id}
                      type="button"
                      title={title}
                      onClick={() => onOpenDetail(rec.id)}
                      className={`block w-full truncate rounded border px-1.5 py-0.5 text-left text-[11px] transition-opacity hover:opacity-85 ${
                        statusOpt
                          ? PILL_COLOR_CLASSES[statusOpt.color]
                          : 'border-[var(--border-subtle)] bg-[var(--bg-app)] text-[var(--fg-primary)]'
                      }`}
                    >
                      {title}
                    </button>
                  );
                })}
                {items.length > 3 && (
                  <div className="truncate px-1 text-[10px] text-[var(--fg-muted)]">
                    {t('calendar.moreCount', { count: items.length - 3 })}
                  </div>
                )}
              </div>
            </div>
          );
        })}
      </div>
    </div>
  );
};
