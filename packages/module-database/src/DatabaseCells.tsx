import React, { useEffect, useMemo, useRef, useState } from 'react';
import {
  AlertCircle,
  Calendar as CalendarIcon,
  Check,
  ChevronLeft,
  ChevronRight,
  Copy,
  ExternalLink,
  FileText,
  FolderOpen,
  Link2,
  Mail,
  MapPin,
  MoreHorizontal,
  Paperclip,
  Phone,
  Plus,
  QrCode,
  Search,
  Star,
  Trash2,
  X,
} from 'lucide-react';
import {
  computeAssetRelativePath,
  extractAssetSubPathFromRef,
  getRevealInFileManagerLabel,
  hasNativeClipboardAdapter,
  readClipboardRich,
} from '@sedge/core';
import { formatDate, useTranslation } from '@sedge/i18n';
import { WorkspaceDocPickerPanel } from '@sedge/ui';
import { PILL_COLORS } from './DatabaseCards';
import { AnchoredPopover } from './DatabasePopover';
import {
  computeProgressRatio,
  evaluateFormula,
  formatAutoNumber,
  formatCurrencyDisplay,
  formatFormulaDisplay,
  formatProgressPercent,
} from './formula';
import { formatNumberDisplay, PILL_COLOR_CLASSES, PILL_PALETTE_44 } from './repository';
import type {
  CellValue,
  DatabaseColumn,
  DatabaseRecord,
  PillColorToken,
  SelectOption,
} from './types';

export interface DatabaseDocSuggestion {
  readonly relativePath: string;
  readonly title: string;
  readonly contentKind?: string;
  readonly updatedAtMs?: number;
}

export interface DatabaseTableMeta {
  readonly relativePath: string;
  readonly disabled: boolean;
  readonly wrapCells: boolean;
  readonly columns?: readonly DatabaseColumn[];
  readonly recordIndexMap?: ReadonlyMap<string, number>;
  readonly validDocPathSet: ReadonlySet<string>;
  readonly linkSuggestions: readonly DatabaseDocSuggestion[];
  readonly onCellChange: (recordId: string, colId: string, value: CellValue) => void;
  readonly onOpenDetail: (recordId: string) => void;
  readonly onOpenLink?: (targetPath: string) => void;
  readonly resolveAssetUrl?: (assetSubPath: string) => Promise<string | null>;
  readonly onRevealAsset?: (assetSubPath: string) => void;
  readonly onOpenAssetPicker?: (
    onSelect: (assetSubPath: string, fileName: string) => void
  ) => void;
  readonly onCreateOption: (colId: string, label: string, color?: PillColorToken) => SelectOption | null;
  readonly onRenameOption: (colId: string, optionId: string, label: string) => void;
  readonly onRecolorOption: (colId: string, optionId: string, color: PillColorToken) => void;
  readonly onDeleteOption: (colId: string, optionId: string) => void;
}

export interface DatabaseCellProps {
  readonly record: DatabaseRecord;
  readonly col: DatabaseColumn;
  readonly meta: DatabaseTableMeta;
  readonly inDrawer?: boolean;
}

const IMAGE_EXT_RE = /\.(png|jpe?g|gif|webp|svg|bmp|avif)$/i;

const ASSET_PREFIX_RE = /^ast_[0-9a-f]{8}_(.+)$/i;

function getFileNameFromRef(ref: string): string {
  const clean = ref.replace(/\\/g, '/').split('?')[0] ?? ref;
  const rawName = clean.split('/').pop() ?? ref;
  let decoded = rawName;
  try {
    decoded = decodeURIComponent(rawName);
  } catch {
    decoded = rawName;
  }
  const match = ASSET_PREFIX_RE.exec(decoded);
  return match?.[1] ?? decoded;
}

/* ———— 选项单选/多选浮层 ———— */
const OptionPickerCell: React.FC<{
  record: DatabaseRecord;
  col: DatabaseColumn;
  meta: DatabaseTableMeta;
  multiple: boolean;
}> = ({ record, col, meta, multiple }) => {
  const { t } = useTranslation('database');
  const triggerRef = useRef<HTMLDivElement | null>(null);
  const [open, setOpen] = useState(false);
  const [query, setQuery] = useState('');
  const [editingOptId, setEditingOptId] = useState<string | null>(null);
  const [editingLabel, setEditingLabel] = useState('');

  const options = col.options ?? [];
  const rawVal = record.values[col.id];
  const selectedIds = multiple
    ? Array.isArray(rawVal)
      ? rawVal
      : typeof rawVal === 'string' && rawVal
        ? [rawVal]
        : []
    : typeof rawVal === 'string' && rawVal
      ? [rawVal]
      : [];

  const [containerWidth, setContainerWidth] = useState<number>(0);

  useEffect(() => {
    if (!multiple || meta.wrapCells) return;
    const el = triggerRef.current;
    if (!el) return;
    const update = () => {
      setContainerWidth(el.clientWidth);
    };
    update();
    if (typeof ResizeObserver === 'undefined') return;
    const ro = new ResizeObserver(update);
    ro.observe(el);
    return () => ro.disconnect();
  }, [multiple, meta.wrapCells]);

  const trimmedQuery = query.trim();
  const filteredOptions = useMemo(() => {
    if (!trimmedQuery) return options;
    const low = trimmedQuery.toLowerCase();
    return options.filter((o) => o.label.toLowerCase().includes(low));
  }, [options, trimmedQuery]);

  const exactExists = options.some(
    (o) => o.label.toLowerCase() === trimmedQuery.toLowerCase()
  );

  const toggleOption = (optId: string) => {
    if (multiple) {
      const next = selectedIds.includes(optId)
        ? selectedIds.filter((id) => id !== optId)
        : [...selectedIds, optId];
      meta.onCellChange(record.id, col.id, next);
    } else {
      const next = selectedIds[0] === optId ? '' : optId;
      meta.onCellChange(record.id, col.id, next);
      setOpen(false);
      setQuery('');
    }
  };

  const handleCreate = () => {
    if (!trimmedQuery) return;
    const created = meta.onCreateOption(col.id, trimmedQuery);
    if (!created) return;
    if (multiple) {
      meta.onCellChange(record.id, col.id, [...selectedIds, created.id]);
    } else {
      meta.onCellChange(record.id, col.id, created.id);
      setOpen(false);
    }
    setQuery('');
  };

  const { visibleIds, overflowIds } = useMemo(() => {
    if (!multiple || meta.wrapCells || selectedIds.length <= 1 || containerWidth <= 0) {
      return { visibleIds: selectedIds, overflowIds: [] as string[] };
    }
    const available = Math.max(0, containerWidth - 8); // px-1 padding
    const gap = 4; // gap-1
    const pillPad = 16; // px-2 * 2
    const minTruncatedPillWidth = 44; // 足够显示部分文字 + 省略号
    const badgeBaseWidth = 28; // +N 标签预留宽度

    const estimateLabelWidth = (text: string) => {
      let w = 0;
      for (const ch of text) {
        w += /[^\x00-\xff]/.test(ch) ? 12 : 7;
      }
      return Math.ceil(w);
    };

    const pillWidths = selectedIds.map((id) => {
      const opt = options.find((o) => o.id === id);
      return estimateLabelWidth(opt?.label ?? id) + pillPad;
    });

    const totalAll =
      pillWidths.reduce((sum, w) => sum + w, 0) + gap * Math.max(0, pillWidths.length - 1);
    if (totalAll <= available) {
      return { visibleIds: selectedIds, overflowIds: [] as string[] };
    }

    let used = 0;
    let count = 0;
    for (let i = 0; i < selectedIds.length; i++) {
      const remainingAfter = selectedIds.length - (i + 1);
      const badgeReserve = remainingAfter > 0 ? gap + badgeBaseWidth : 0;
      const neededGap = i > 0 ? gap : 0;
      const roomForThis = available - used - neededGap - badgeReserve;
      const w = pillWidths[i]!;

      if (i === 0) {
        used += Math.min(w, Math.max(minTruncatedPillWidth, roomForThis));
        count = 1;
        if (w > roomForThis) break;
      } else if (roomForThis >= w) {
        used += neededGap + w;
        count = i + 1;
      } else if (roomForThis >= minTruncatedPillWidth) {
        // 允许最后一个可见标签适度省略文字（如 business... +2）
        used += neededGap + roomForThis;
        count = i + 1;
        break;
      } else {
        break;
      }
    }

    return {
      visibleIds: selectedIds.slice(0, count),
      overflowIds: selectedIds.slice(count),
    };
  }, [multiple, meta.wrapCells, selectedIds, containerWidth, options]);

  const overflowTitle = useMemo(() => {
    if (overflowIds.length === 0) return undefined;
    return overflowIds
      .map((id) => options.find((o) => o.id === id)?.label ?? id)
      .join('、');
  }, [overflowIds, options]);

  return (
    <>
      <div
        ref={triggerRef}
        onClick={() => {
          if (meta.disabled) return;
          setOpen((v) => !v);
        }}
        className={`flex min-h-[30px] w-full items-center gap-1 overflow-hidden rounded px-1 py-0.5 transition-colors ${
          meta.wrapCells ? 'flex-wrap' : 'flex-nowrap'
        } ${meta.disabled ? '' : 'cursor-pointer hover:bg-[var(--bg-muted)]/45'}`}
      >
        {selectedIds.length === 0 ? (
          <span className="px-1 text-[1em] text-[var(--fg-muted)]/60">—</span>
        ) : (
          <>
            {visibleIds.map((id, idx) => {
              const opt = options.find((o) => o.id === id);
              const label = opt?.label ?? id;
              const isLastVisible = idx === visibleIds.length - 1;
              return (
                <span
                  key={id}
                  title={label}
                  className={`group/pill inline-flex max-w-full items-center gap-0.5 rounded-full border px-2 py-0.5 text-[0.85em] leading-snug ${
                    isLastVisible && !meta.wrapCells ? 'min-w-0 shrink' : 'min-w-0 shrink-0'
                  } ${PILL_COLOR_CLASSES[opt?.color ?? 'gray_1']}`}
                >
                  <span className="truncate">{label}</span>
                  {multiple && !meta.disabled && meta.wrapCells && (
                    <button
                      type="button"
                      aria-label={t('cells.removeOptionAria')}
                      onClick={(e) => {
                        e.stopPropagation();
                        meta.onCellChange(
                          record.id,
                          col.id,
                          selectedIds.filter((x) => x !== id)
                        );
                      }}
                      className="hidden shrink-0 rounded-full opacity-65 hover:opacity-100 group-hover/pill:inline-flex"
                    >
                      <X className="h-2.5 w-2.5" />
                    </button>
                  )}
                </span>
              );
            })}
            {overflowIds.length > 0 && (
              <span
                title={overflowTitle}
                className="inline-flex shrink-0 items-center rounded-full bg-[var(--bg-muted)] px-1.5 py-0.5 text-[0.85em] font-normal leading-snug tabular-nums text-[var(--fg-secondary)]"
              >
                +{overflowIds.length}
              </span>
            )}
          </>
        )}
      </div>

      <AnchoredPopover
        open={open}
        anchorEl={triggerRef.current}
        onClose={() => {
          setOpen(false);
          setQuery('');
          setEditingOptId(null);
        }}
        minWidth={240}
        className="w-60 p-1.5 text-sm"
      >
        <div className="mb-1.5 flex h-8 items-center gap-1.5 rounded-lg border border-[var(--border-default)] bg-[var(--bg-surface)] px-2.5 transition-colors focus-within:border-[var(--accent)]">
          <Search className="h-3.5 w-3.5 shrink-0 text-[var(--fg-muted)]" />
          <input
            type="text"
            autoFocus
            value={query}
            onChange={(e) => setQuery(e.target.value)}
            onKeyDown={(e) => {
              if (e.nativeEvent.isComposing || e.keyCode === 229) return;
              if (e.key === 'Enter' && trimmedQuery) {
                e.preventDefault();
                const first = filteredOptions[0];
                if (exactExists && first) {
                  toggleOption(first.id);
                } else {
                  handleCreate();
                }
              }
            }}
            placeholder={t('cells.searchOrCreateOption')}
            className="selectable-text min-w-0 flex-1 bg-transparent text-sm text-[var(--fg-primary)] outline-none placeholder:text-[var(--fg-muted)]"
          />
          {query && (
            <button
              type="button"
              onClick={() => setQuery('')}
              className="rounded p-0.5 text-[var(--fg-muted)] transition-colors hover:bg-[var(--bg-hover)] hover:text-[var(--fg-primary)]"
            >
              <X className="h-3 w-3" />
            </button>
          )}
        </div>

        <div className="sedge-scroll max-h-60 space-y-0.5 overflow-y-auto">
          {filteredOptions.map((opt) => {
            const isSelected = selectedIds.includes(opt.id);
            const isEditing = editingOptId === opt.id;
            return (
              <div
                key={opt.id}
                className={`group/opt rounded-lg transition-colors ${
                  isEditing
                    ? 'bg-[var(--bg-muted)]/45 p-2'
                    : isSelected
                      ? 'bg-[var(--accent-soft)]'
                      : 'hover:bg-[var(--bg-hover)]'
                }`}
              >
                {isEditing ? (
                  <div className="space-y-2">
                    <div className="flex items-center gap-1.5">
                      <input
                        type="text"
                        autoFocus
                        value={editingLabel}
                        onChange={(e) => setEditingLabel(e.target.value)}
                        onKeyDown={(e) => {
                          if (e.nativeEvent.isComposing || e.keyCode === 229) return;
                          if (e.key === 'Enter') {
                            const next = editingLabel.trim();
                            if (next) meta.onRenameOption(col.id, opt.id, next);
                            setEditingOptId(null);
                          } else if (e.key === 'Escape') {
                            setEditingOptId(null);
                          }
                        }}
                        className="selectable-text h-7 min-w-0 flex-1 rounded-lg border border-[var(--border-default)] bg-[var(--bg-surface)] px-2 text-xs text-[var(--fg-primary)] outline-none focus:border-[var(--accent)]"
                      />
                      <button
                        type="button"
                        onClick={() => {
                          const next = editingLabel.trim();
                          if (next) meta.onRenameOption(col.id, opt.id, next);
                          setEditingOptId(null);
                        }}
                        className="h-7 shrink-0 rounded-lg bg-[var(--accent)] px-2.5 text-xs font-medium text-[var(--accent-fg)] transition-opacity hover:opacity-90"
                      >
                        {t('actions.save')}
                      </button>
                    </div>
                    <div className="flex items-start justify-between gap-1.5">
                      <div className="grid grid-cols-11 gap-1">
                        {PILL_PALETTE_44.map((swatch) => (
                          <button
                            key={swatch.token}
                            type="button"
                            onClick={() => meta.onRecolorOption(col.id, opt.id, swatch.token)}
                            style={{ backgroundColor: swatch.bg }}
                            className={`h-3.5 w-3.5 rounded-[3px] transition-transform hover:scale-110 ${
                              opt.color === swatch.token
                                ? 'ring-2 ring-[var(--accent)] ring-offset-1 ring-offset-[var(--bg-elevated)]'
                                : ''
                            }`}
                          />
                        ))}
                      </div>
                      <button
                        type="button"
                        title={t('cells.deleteOption')}
                        onClick={() => {
                          meta.onDeleteOption(col.id, opt.id);
                          setEditingOptId(null);
                        }}
                        className="rounded-md p-1 text-red-500 transition-colors hover:bg-red-500/10"
                      >
                        <Trash2 className="h-3.5 w-3.5" />
                      </button>
                    </div>
                  </div>
                ) : (
                  <div className="flex items-center gap-1 px-2 py-1.5">
                    <button
                      type="button"
                      onClick={() => toggleOption(opt.id)}
                      className="flex min-w-0 flex-1 items-center justify-between gap-2 text-left cursor-pointer"
                    >
                      <span
                        title={opt.label}
                        className={`inline-flex max-w-full truncate rounded-full border px-2 py-0.5 text-[0.85em] leading-snug ${PILL_COLOR_CLASSES[opt.color]}`}
                      >
                        {opt.label}
                      </span>
                      {isSelected && (
                        <Check className="h-3.5 w-3.5 shrink-0 text-[var(--accent)]" />
                      )}
                    </button>
                    <button
                      type="button"
                      title={t('cells.editOption')}
                      onClick={(e) => {
                        e.stopPropagation();
                        setEditingOptId(opt.id);
                        setEditingLabel(opt.label);
                      }}
                      className="rounded-md p-1 text-[var(--fg-muted)] opacity-0 transition-opacity hover:bg-[var(--bg-muted)] hover:text-[var(--fg-primary)] group-hover/opt:opacity-100"
                    >
                      <MoreHorizontal className="h-3.5 w-3.5" />
                    </button>
                  </div>
                )}
              </div>
            );
          })}

          {trimmedQuery && !exactExists && (
            <button
              type="button"
              onClick={handleCreate}
              className="flex w-full items-center gap-2 rounded-lg px-2 py-1.5 text-left text-sm text-[var(--accent)] transition-colors hover:bg-[var(--bg-hover)]"
            >
              <Plus className="h-3.5 w-3.5 shrink-0" />
              <span className="truncate">{t('cells.createOption', { name: trimmedQuery })}</span>
            </button>
          )}

          {filteredOptions.length === 0 && !trimmedQuery && (
            <div className="px-2 py-4 text-center text-xs text-[var(--fg-muted)]">
              {t('cells.emptyOptionsHint')}
            </div>
          )}
        </div>

        {!multiple && selectedIds.length > 0 && (
          <div className="mt-1 border-t border-[var(--border-subtle)] pt-1">
            <button
              type="button"
              onClick={() => {
                meta.onCellChange(record.id, col.id, '');
                setOpen(false);
              }}
              className="flex w-full items-center justify-center rounded-lg px-2 py-1.5 text-xs text-[var(--fg-muted)] transition-colors hover:bg-[var(--bg-hover)] hover:text-[var(--fg-primary)]"
            >
              {t('cells.clearSelection')}
            </button>
          </div>
        )}
      </AnchoredPopover>
    </>
  );
};

/* ———— 自定义轻量日期选择器 ———— */
function formatDateParts(y: number, m: number, d: number): string {
  const mm = String(m + 1).padStart(2, '0');
  const dd = String(d).padStart(2, '0');
  return `${y}-${mm}-${dd}`;
}

function parseDateValue(str: string): Date | null {
  const match = /^(\d{4})-(\d{2})-(\d{2})/.exec(str.trim());
  if (!match) return null;
  const y = Number(match[1]);
  const m = Number(match[2]) - 1;
  const d = Number(match[3]);
  const date = new Date(y, m, d);
  return Number.isNaN(date.getTime()) ? null : date;
}

function extractTimePart(str: string): string {
  const match = /(?:T|\s)(\d{2}:\d{2})/.exec(str.trim());
  return match ? match[1]! : '';
}

function formatDateDisplay(
  rawStr: string,
  dateFormat: DatabaseColumn['dateFormat'] = 'YYYY/MM/DD',
  includeTime = false
): string {
  const match = /^(\d{4})-(\d{2})-(\d{2})/.exec(rawStr.trim());
  if (!match) return rawStr;
  const [, yyyy, mm, dd] = match;
  let formatted: string;
  switch (dateFormat) {
    case 'YYYY-MM-DD':
      formatted = `${yyyy}-${mm}-${dd}`;
      break;
    case 'YYYY年MM月DD日':
      formatted = `${yyyy}年${mm}月${dd}日`;
      break;
    case 'MM/DD/YYYY':
      formatted = `${mm}/${dd}/${yyyy}`;
      break;
    case 'DD/MM/YYYY':
      formatted = `${dd}/${mm}/${yyyy}`;
      break;
    case 'YYYY/MM/DD':
    default:
      formatted = `${yyyy}/${mm}/${dd}`;
      break;
  }
  if (includeTime) {
    const timePart = extractTimePart(rawStr) || '00:00';
    return `${formatted} ${timePart}`;
  }
  return formatted;
}

function formatTimestampDisplay(
  isoTs: string | number,
  dateFormat: DatabaseColumn['dateFormat'] = 'YYYY/MM/DD',
  includeTime = true
): string {
  const d = new Date(isoTs);
  if (Number.isNaN(d.getTime())) return '—';
  const pad = (n: number) => String(n).padStart(2, '0');
  const localStr = `${d.getFullYear()}-${pad(d.getMonth() + 1)}-${pad(d.getDate())} ${pad(d.getHours())}:${pad(d.getMinutes())}`;
  return formatDateDisplay(localStr, dateFormat, includeTime);
}

const DATE_PICKER_WEEKDAY_KEYS = ['mon', 'tue', 'wed', 'thu', 'fri', 'sat', 'sun'] as const;

const DatePickerCell: React.FC<{
  record: DatabaseRecord;
  col: DatabaseColumn;
  meta: DatabaseTableMeta;
}> = ({ record, col, meta }) => {
  const { t } = useTranslation('database');
  const triggerRef = useRef<HTMLButtonElement | null>(null);
  const [open, setOpen] = useState(false);
  const rawStr = typeof record.values[col.id] === 'string' ? (record.values[col.id] as string) : '';
  const selectedDate = useMemo(() => parseDateValue(rawStr), [rawStr]);
  const selectedIsoDate = useMemo(() => {
    const match = /^(\d{4}-\d{2}-\d{2})/.exec(rawStr.trim());
    return match ? match[1]! : '';
  }, [rawStr]);
  const [timeDraft, setTimeDraft] = useState(() => extractTimePart(rawStr) || '09:00');
  const [viewYear, setViewYear] = useState(() => (selectedDate ?? new Date()).getFullYear());
  const [viewMonth, setViewMonth] = useState(() => (selectedDate ?? new Date()).getMonth());

  useEffect(() => {
    if (!open) return;
    const base = parseDateValue(rawStr) ?? new Date();
    setViewYear(base.getFullYear());
    setViewMonth(base.getMonth());
    const extracted = extractTimePart(rawStr);
    if (extracted) {
      setTimeDraft(extracted);
    } else {
      const now = new Date();
      setTimeDraft(
        `${String(now.getHours()).padStart(2, '0')}:${String(now.getMinutes()).padStart(2, '0')}`
      );
    }
  }, [open, rawStr]);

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

  const displayText = useMemo(
    () => (rawStr ? formatDateDisplay(rawStr, col.dateFormat, col.includeTime) : ''),
    [rawStr, col.dateFormat, col.includeTime]
  );

  const shiftMonth = (delta: number) => {
    const next = new Date(viewYear, viewMonth + delta, 1);
    setViewYear(next.getFullYear());
    setViewMonth(next.getMonth());
  };

  const commitDate = (isoDate: string, nextTime?: string) => {
    if (col.includeTime) {
      const t = nextTime ?? timeDraft ?? '00:00';
      meta.onCellChange(record.id, col.id, `${isoDate} ${t}`);
    } else {
      meta.onCellChange(record.id, col.id, isoDate);
    }
  };

  return (
    <>
      <button
        ref={triggerRef}
        type="button"
        disabled={meta.disabled}
        onClick={() => setOpen((v) => !v)}
        className={`flex h-8 w-full items-center gap-1.5 rounded px-1.5 text-left text-[1em] transition-colors ${
          meta.disabled ? '' : 'cursor-pointer hover:bg-[var(--bg-muted)]/45'
        } ${rawStr ? 'text-[var(--fg-primary)]' : 'text-[var(--fg-muted)]/60'}`}
      >
        {rawStr ? (
          <>
            <CalendarIcon className="h-3 w-3 shrink-0 text-[var(--sidebar-icon)]" />
            <span className="truncate tabular-nums">{displayText}</span>
          </>
        ) : (
          <span>—</span>
        )}
      </button>

      <AnchoredPopover
        open={open}
        anchorEl={triggerRef.current}
        onClose={() => setOpen(false)}
        minWidth={248}
        className="w-[248px] p-2.5"
      >
        <div className="mb-2 flex items-center justify-between">
          <button
            type="button"
            onClick={() => shiftMonth(-1)}
            className="rounded-md p-1 text-[var(--fg-secondary)] hover:bg-[var(--bg-hover)]"
            aria-label={t('calendar.prevMonth')}
          >
            <ChevronLeft className="h-3.5 w-3.5" />
          </button>
          <span className="truncate px-1 text-xs font-semibold tabular-nums text-[var(--fg-primary)]">
            {formatDate(new Date(viewYear, viewMonth, 1), { year: 'numeric', month: 'long' })}
          </span>
          <button
            type="button"
            onClick={() => shiftMonth(1)}
            className="rounded-md p-1 text-[var(--fg-secondary)] hover:bg-[var(--bg-hover)]"
            aria-label={t('calendar.nextMonth')}
          >
            <ChevronRight className="h-3.5 w-3.5" />
          </button>
        </div>

        <div className="mb-1 grid grid-cols-7 text-center text-[10.5px] text-[var(--fg-muted)]">
          {DATE_PICKER_WEEKDAY_KEYS.map((key) => (
            <span key={key} className="py-0.5">
              {t(`datePicker.weekdays.${key}`)}
            </span>
          ))}
        </div>

        <div className="grid grid-cols-7 gap-0.5">
          {calendarDays.map((cell, idx) => {
            if (!cell.iso || cell.day === null) {
              return <div key={idx} className="h-7" />;
            }
            const isSelected = selectedIsoDate === cell.iso;
            const isToday = todayIso === cell.iso;
            return (
              <button
                key={cell.iso}
                type="button"
                onClick={() => {
                  commitDate(cell.iso!);
                  if (!col.includeTime) setOpen(false);
                }}
                className={`flex h-7 items-center justify-center rounded-md text-xs tabular-nums transition-colors ${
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

        {col.includeTime && (
          <div className="mt-2 flex items-center justify-between gap-2 border-t border-[var(--border-subtle)] pt-2 text-xs">
            <span className="text-[var(--fg-muted)]">{t('datePicker.time')}</span>
            <input
              type="time"
              value={timeDraft}
              onChange={(e) => {
                const nextT = e.target.value;
                setTimeDraft(nextT);
                if (selectedIsoDate && nextT) {
                  commitDate(selectedIsoDate, nextT);
                }
              }}
              className="rounded-md border border-[var(--border-subtle)] bg-[var(--bg-surface)] px-2 py-0.5 text-xs tabular-nums text-[var(--fg-primary)] outline-none focus:border-[var(--accent)]"
            />
          </div>
        )}

        <div className="mt-2 flex items-center justify-between border-t border-[var(--border-subtle)] pt-2 text-[11px]">
          <button
            type="button"
            onClick={() => {
              const now = new Date();
              const nowTime = `${String(now.getHours()).padStart(2, '0')}:${String(
                now.getMinutes()
              ).padStart(2, '0')}`;
              setTimeDraft(nowTime);
              commitDate(todayIso, nowTime);
              setOpen(false);
            }}
            className="rounded px-2 py-0.5 text-[var(--accent)] hover:bg-[var(--accent)]/10"
          >
            {col.includeTime ? t('datePicker.now') : t('calendar.today')}
          </button>
          {rawStr && (
            <button
              type="button"
              onClick={() => {
                meta.onCellChange(record.id, col.id, '');
                setOpen(false);
              }}
              className="rounded px-2 py-0.5 text-[var(--fg-muted)] hover:bg-[var(--bg-hover)] hover:text-[var(--fg-primary)]"
            >
              {t('actions.clear')}
            </button>
          )}
        </div>
      </AnchoredPopover>
    </>
  );
};

/* ———— 可搜索关联文档选择器 ———— */
const RelationPickerCell: React.FC<{
  record: DatabaseRecord;
  col: DatabaseColumn;
  meta: DatabaseTableMeta;
}> = ({ record, col, meta }) => {
  const { t } = useTranslation('database');
  const triggerRef = useRef<HTMLDivElement | null>(null);
  const [open, setOpen] = useState(false);
  const [query, setQuery] = useState('');

  const rawVal = record.values[col.id];
  const refs = Array.isArray(rawVal)
    ? rawVal
    : typeof rawVal === 'string' && rawVal
      ? [rawVal]
      : [];

  const toggleDoc = (path: string) => {
    const next = refs.includes(path) ? refs.filter((p) => p !== path) : [...refs, path];
    meta.onCellChange(record.id, col.id, next);
  };

  return (
    <>
      <div
        ref={triggerRef}
        onClick={() => {
          if (meta.disabled) return;
          setOpen((v) => !v);
        }}
        className={`flex min-h-[30px] w-full flex-wrap items-center gap-1 rounded px-1 py-0.5 transition-colors ${
          meta.disabled ? '' : 'cursor-pointer hover:bg-[var(--bg-muted)]/45'
        }`}
      >
        {refs.length === 0 ? (
          <span className="px-1 text-[1em] text-[var(--fg-muted)]/60">—</span>
        ) : (
          refs.map((targetPath) => {
            const exists = meta.validDocPathSet.size === 0 || meta.validDocPathSet.has(targetPath);
            const matched = meta.linkSuggestions.find((s) => s.relativePath === targetPath);
            return exists ? (
              <button
                key={targetPath}
                type="button"
                onClick={(e) => {
                  e.stopPropagation();
                  meta.onOpenLink?.(targetPath);
                }}
                className="inline-flex max-w-full items-center gap-1 rounded-md border border-blue-500/25 bg-blue-500/10 px-1.5 py-0.5 text-[1em] text-blue-600 hover:underline dark:text-blue-300"
              >
                <Link2 className="h-2.5 w-2.5 shrink-0" />
                <span className="truncate">{matched?.title ?? targetPath.split('/').pop()}</span>
              </button>
            ) : (
              <span
                key={targetPath}
                title={t('cells.brokenRelationTooltip', { path: targetPath })}
                className="inline-flex max-w-full items-center gap-1 rounded-md border border-amber-500/30 bg-amber-500/10 px-1.5 py-0.5 text-[1em] text-amber-600 dark:text-amber-400"
              >
                <AlertCircle className="h-2.5 w-2.5 shrink-0" />
                <span className="truncate">{t('cells.brokenRelation')}</span>
              </span>
            );
          })
        )}
      </div>

      <AnchoredPopover
        open={open}
        anchorEl={triggerRef.current}
        onClose={() => {
          setOpen(false);
          setQuery('');
        }}
        minWidth={300}
        className="w-[300px] overflow-hidden p-0"
      >
        <WorkspaceDocPickerPanel
          items={meta.linkSuggestions}
          excludePath={meta.relativePath}
          selectedPaths={refs}
          query={query}
          onQueryChange={setQuery}
          autoFocus
          emptyText={t('cells.noRelationDocs')}
          onSelect={(item) => toggleDoc(item.relativePath)}
          onEscape={() => {
            setOpen(false);
            setQuery('');
          }}
        />
      </AnchoredPopover>
    </>
  );
};

/* ———— 附件缩略图与管理浮层 ———— */
const AttachmentThumb: React.FC<{
  assetRef: string;
  sizeClass?: string;
  resolveAssetUrl?: (subPath: string) => Promise<string | null>;
}> = ({ assetRef, sizeClass = 'h-5 w-5', resolveAssetUrl }) => {
  const [url, setUrl] = useState('');
  const isImage = IMAGE_EXT_RE.test(assetRef);

  useEffect(() => {
    if (!isImage || !resolveAssetUrl) return;
    let active = true;
    const sub = extractAssetSubPathFromRef(assetRef);
    if (!sub) return;
    void resolveAssetUrl(sub)
      .then((u) => {
        if (active) setUrl(u ?? '');
      })
      .catch(() => undefined);
    return () => {
      active = false;
    };
  }, [assetRef, isImage, resolveAssetUrl]);

  if (isImage && url) {
    return (
      <img
        src={url}
        alt=""
        className={`${sizeClass} shrink-0 rounded border border-[var(--border-subtle)] object-cover`}
      />
    );
  }
  return <Paperclip className="h-3.5 w-3.5 shrink-0 text-[var(--sidebar-icon)]" />;
};

const AttachmentPickerCell: React.FC<{
  record: DatabaseRecord;
  col: DatabaseColumn;
  meta: DatabaseTableMeta;
}> = ({ record, col, meta }) => {
  const { t } = useTranslation('database');
  const triggerRef = useRef<HTMLDivElement | null>(null);
  const dropZoneRef = useRef<HTMLDivElement | null>(null);
  const [open, setOpen] = useState(false);
  const [isDragOver, setIsDragOver] = useState(false);
  const items = Array.isArray(record.values[col.id])
    ? (record.values[col.id] as string[])
    : [];
  const itemsRef = useRef<string[]>(items);
  itemsRef.current = items;

  const appendAssetSubPath = (subPath: string) => {
    const relRef = computeAssetRelativePath(meta.relativePath, subPath);
    const next = itemsRef.current.includes(relRef)
      ? itemsRef.current
      : [...itemsRef.current, relRef];
    itemsRef.current = next;
    meta.onCellChange(record.id, col.id, next);
  };

  const appendRef = useRef(appendAssetSubPath);
  appendRef.current = appendAssetSubPath;

  useEffect(() => {
    if (!open || meta.disabled) {
      setIsDragOver(false);
      return;
    }
    const onNativeDrag = (e: Event) => {
      const detail = (
        e as CustomEvent<{
          phase: 'enter' | 'over' | 'leave' | 'drop';
          x: number;
          y: number;
          paths?: string[];
        }>
      ).detail;
      if (!detail) return;
      if (detail.phase === 'leave') {
        setIsDragOver(false);
        return;
      }
      const el = dropZoneRef.current;
      if (!el) return;
      const rect = el.getBoundingClientRect();
      const inside =
        detail.x >= rect.left &&
        detail.x <= rect.right &&
        detail.y >= rect.top &&
        detail.y <= rect.bottom;
      if (detail.phase === 'drop') {
        setIsDragOver(false);
        if (inside && detail.paths && detail.paths.length > 0) {
          window.dispatchEvent(
            new CustomEvent('sedge://import-dropped-assets', {
              detail: {
                paths: detail.paths,
                onSelect: (subPath: string) => appendRef.current(subPath),
              },
            })
          );
        }
        return;
      }
      setIsDragOver(inside);
    };
    window.addEventListener('sedge://native-file-drag', onNativeDrag);
    return () => {
      window.removeEventListener('sedge://native-file-drag', onNativeDrag);
      setIsDragOver(false);
    };
  }, [open, meta.disabled]);

  // 附件面板展开时支持 Ctrl+V / Cmd+V 直接粘贴剪贴板截图或本地文件
  useEffect(() => {
    if (!open || meta.disabled) return;

    const normalizePastedFiles = (files: File[]): File[] => {
      const now = new Date();
      const pad = (n: number) => String(n).padStart(2, '0');
      const stamp = `${now.getFullYear()}${pad(now.getMonth() + 1)}${pad(now.getDate())}-${pad(now.getHours())}${pad(now.getMinutes())}${pad(now.getSeconds())}`;
      return files.map((file, idx) => {
        const isGenericName =
          !file.name || /^(image|pasted-\d+)\.(png|jpe?g|webp|gif|bmp)$/i.test(file.name);
        if (!isGenericName) return file;
        const ext = file.type?.split('/')[1]?.replace('jpeg', 'jpg') || 'png';
        const suffix = files.length > 1 ? `-${idx + 1}` : '';
        return new File([file], `screenshot-${stamp}${suffix}.${ext}`, {
          type: file.type || 'image/png',
        });
      });
    };

    const isEditableTarget = (target: HTMLElement | null): boolean =>
      Boolean(
        target &&
          (target.tagName === 'INPUT' ||
            target.tagName === 'TEXTAREA' ||
            target.isContentEditable)
      );

    // 桌面端通过 keydown + 原生系统剪贴板接管 Ctrl+V，规避 WebView2 无焦点时不触发 paste 事件及拿不到资源管理器文件的问题
    const onKeyDown = (e: KeyboardEvent) => {
      if (!hasNativeClipboardAdapter()) return;
      if (!(e.ctrlKey || e.metaKey) || e.altKey || e.shiftKey) return;
      if (e.key.toLowerCase() !== 'v') return;
      if (isEditableTarget(e.target as HTMLElement | null)) return;

      e.preventDefault();
      e.stopPropagation();
      void (async () => {
        try {
          const rich = await readClipboardRich();
          if (rich.filePaths && rich.filePaths.length > 0) {
            window.dispatchEvent(
              new CustomEvent('sedge://import-pasted-assets', {
                detail: {
                  paths: rich.filePaths,
                  onSelect: (subPath: string) => appendRef.current(subPath),
                },
              })
            );
            return;
          }
          if (rich.imageFiles && rich.imageFiles.length > 0) {
            window.dispatchEvent(
              new CustomEvent('sedge://import-pasted-assets', {
                detail: {
                  files: normalizePastedFiles(rich.imageFiles),
                  onSelect: (subPath: string) => appendRef.current(subPath),
                },
              })
            );
          }
        } catch {
          // 读取系统剪贴板失败时静默忽略
        }
      })();
    };

    const onPaste = (e: ClipboardEvent) => {
      if (hasNativeClipboardAdapter()) return;
      if (isEditableTarget(e.target as HTMLElement | null)) return;
      const clipboard = e.clipboardData;
      if (!clipboard) return;
      const files: File[] = [];
      if (clipboard.items && clipboard.items.length > 0) {
        for (const item of Array.from(clipboard.items)) {
          if (item.kind === 'file') {
            const f = item.getAsFile();
            if (f) files.push(f);
          }
        }
      } else if (clipboard.files && clipboard.files.length > 0) {
        for (const f of Array.from(clipboard.files)) {
          files.push(f);
        }
      }
      if (files.length === 0) return;

      e.preventDefault();
      e.stopPropagation();

      window.dispatchEvent(
        new CustomEvent('sedge://import-pasted-assets', {
          detail: {
            files: normalizePastedFiles(files),
            onSelect: (subPath: string) => appendRef.current(subPath),
          },
        })
      );
    };

    window.addEventListener('keydown', onKeyDown, true);
    window.addEventListener('paste', onPaste, true);
    return () => {
      window.removeEventListener('keydown', onKeyDown, true);
      window.removeEventListener('paste', onPaste, true);
    };
  }, [open, meta.disabled]);

  const triggerAssetPicker = () => {
    if (meta.disabled || !meta.onOpenAssetPicker) return;
    meta.onOpenAssetPicker((subPath) => {
      appendAssetSubPath(subPath);
    });
  };

  return (
    <>
      <div
        ref={triggerRef}
        onClick={() => setOpen((v) => !v)}
        className="flex min-h-[30px] w-full cursor-pointer items-center gap-1.5 overflow-hidden rounded px-1 py-0.5 transition-colors hover:bg-[var(--bg-muted)]/45"
      >
        {items.length > 0 && (
          <div className="flex min-w-0 items-center gap-1.5">
            {items.slice(0, 2).map((ref) => {
              const name = getFileNameFromRef(ref);
              const isImg = IMAGE_EXT_RE.test(ref);
              return (
                <span
                  key={ref}
                  title={name}
                  className="inline-flex max-w-[140px] items-center gap-1 rounded-md border border-[var(--border-subtle)] bg-[var(--bg-app)] px-1.5 py-0.5 text-[1em] text-[var(--fg-primary)]"
                >
                  <AttachmentThumb
                    assetRef={ref}
                    sizeClass="h-4 w-4"
                    resolveAssetUrl={meta.resolveAssetUrl}
                  />
                  {!isImg && <span className="truncate">{name}</span>}
                </span>
              );
            })}
            {items.length > 2 && (
              <span className="shrink-0 text-[0.8125em] tabular-nums text-[var(--fg-muted)]">
                +{items.length - 2}
              </span>
            )}
          </div>
        )}
      </div>

      <AnchoredPopover
        open={open}
        anchorEl={triggerRef.current}
        onClose={() => setOpen(false)}
        minWidth={304}
        className="w-80 p-4 text-sm"
      >
        <div className="mb-3 flex items-center justify-between gap-2">
          <div className="flex min-w-0 items-center gap-1.5">
            <span className="truncate text-sm font-medium text-[var(--fg-primary)]">
              {t('columnTypes.attachment')}
            </span>
            <span className="shrink-0 rounded-full bg-[var(--bg-muted)] px-1.5 py-0.5 text-[11px] tabular-nums text-[var(--fg-muted)]">
              {items.length}
            </span>
          </div>
          {!meta.disabled && meta.onOpenAssetPicker && (
            <button
              type="button"
              onClick={triggerAssetPicker}
              className="inline-flex shrink-0 items-center gap-1 rounded-xl bg-[var(--fg-primary)] px-3 py-1.5 text-xs font-medium text-[var(--bg-surface)] transition-opacity hover:opacity-90"
            >
              <Plus className="h-3.5 w-3.5" />
              <span>{t('cells.addAttachment')}</span>
            </button>
          )}
        </div>

        <div
          ref={dropZoneRef}
          data-sedge-attachment-dropzone="true"
          className={`relative rounded-xl p-2 transition-colors ${
            isDragOver
              ? 'bg-[color-mix(in_srgb,var(--accent)_10%,var(--bg-surface))] ring-1 ring-inset ring-[var(--accent)]'
              : 'bg-[color-mix(in_srgb,var(--bg-muted)_55%,var(--bg-surface))]'
          }`}
        >
          {isDragOver && (
            <div className="pointer-events-none absolute inset-1.5 z-10 flex flex-col items-center justify-center gap-1 rounded-xl border border-dashed border-[var(--accent)] bg-[var(--bg-surface)]/90 text-[var(--accent)] backdrop-blur-[1px]">
              <Paperclip className="h-4 w-4" />
              <span className="text-xs font-medium">{t('cells.dropToAttach')}</span>
            </div>
          )}
          {items.length === 0 ? (
            <button
              type="button"
              disabled={meta.disabled || !meta.onOpenAssetPicker}
              onClick={triggerAssetPicker}
              className="flex w-full flex-col items-center justify-center gap-1.5 rounded-xl border border-dashed border-[var(--border-default)] bg-[var(--bg-surface)]/80 px-4 py-6 text-center transition-colors hover:border-[var(--accent)] hover:bg-[var(--bg-surface)] disabled:cursor-default disabled:hover:border-[var(--border-default)]"
            >
              <span className="flex h-8 w-8 items-center justify-center rounded-full bg-[var(--bg-muted)] text-[var(--fg-secondary)]">
                <Paperclip className="h-4 w-4" />
              </span>
              <span className="text-sm font-medium text-[var(--fg-primary)]">
                {t('cells.noAttachments')}
              </span>
              {!meta.disabled && meta.onOpenAssetPicker && (
                <span className="text-xs text-[var(--fg-muted)]">{t('cells.attachmentHint')}</span>
              )}
            </button>
          ) : (
            <div className="sedge-scroll max-h-60 space-y-1.5 overflow-y-auto pr-0.5">
              {items.map((ref) => {
                const name = getFileNameFromRef(ref);
                const dotIdx = name.lastIndexOf('.');
                const extLabel = dotIdx > 0 ? name.slice(dotIdx + 1).toUpperCase() : 'FILE';
                const isImg = IMAGE_EXT_RE.test(ref);
                const subPath = extractAssetSubPathFromRef(ref);
                return (
                  <div
                    key={ref}
                    className="group flex items-center gap-2.5 rounded-xl border border-[var(--border-default)] bg-[var(--bg-surface)] px-2.5 py-2 transition-colors hover:border-[var(--border-strong)]"
                  >
                    {isImg ? (
                      <AttachmentThumb
                        assetRef={ref}
                        sizeClass="h-9 w-9"
                        resolveAssetUrl={meta.resolveAssetUrl}
                      />
                    ) : (
                      <span className="flex h-9 w-9 shrink-0 items-center justify-center rounded-lg bg-[var(--bg-muted)]/75 text-[var(--fg-secondary)]">
                        <Paperclip className="h-4 w-4" />
                      </span>
                    )}
                    <div className="min-w-0 flex-1">
                      <div
                        className="truncate text-sm text-[var(--fg-primary)]"
                        title={name}
                      >
                        {name}
                      </div>
                      <div className="text-[11px] text-[var(--fg-muted)]">{extLabel}</div>
                    </div>
                    <div className="flex shrink-0 items-center gap-0.5">
                      {subPath && meta.onRevealAsset && (
                        <button
                          type="button"
                          title={getRevealInFileManagerLabel()}
                          onClick={() => meta.onRevealAsset?.(subPath)}
                          className="rounded-lg p-1.5 text-[var(--fg-muted)] transition-colors hover:bg-[var(--bg-hover)] hover:text-[var(--fg-primary)]"
                        >
                          <FolderOpen className="h-3.5 w-3.5" />
                        </button>
                      )}
                      {!meta.disabled && (
                        <button
                          type="button"
                          title={t('cells.removeAttachment')}
                          onClick={() =>
                            meta.onCellChange(
                              record.id,
                              col.id,
                              items.filter((x) => x !== ref)
                            )
                          }
                          className="rounded-lg p-1.5 text-[var(--fg-muted)] transition-colors hover:bg-red-500/10 hover:text-red-500"
                        >
                          <X className="h-3.5 w-3.5" />
                        </button>
                      )}
                    </div>
                  </div>
                );
              })}
            </div>
          )}
        </div>
      </AnchoredPopover>
    </>
  );
};

/* ———— 进度单元格（进度条 + 百分比，点击进入数值编辑） ———— */
const ProgressCell: React.FC<{
  record: DatabaseRecord;
  col: DatabaseColumn;
  meta: DatabaseTableMeta;
}> = ({ record, col, meta }) => {
  const [editing, setEditing] = useState(false);
  const val = record.values[col.id];
  const hasNum = typeof val === 'number' && Number.isFinite(val);
  const start = col.progressStart ?? 0;
  const target = col.progressTarget ?? 100;
  const decimals = col.decimalPlaces ?? 0;

  if (!editing) {
    const ratio = hasNum ? computeProgressRatio(val, start, target) : 0;
    const clampedPct = Math.max(0, Math.min(100, ratio * 100));
    const pctLabel = hasNum ? formatProgressPercent(val, start, target, decimals) : '';
    return (
      <button
        type="button"
        disabled={meta.disabled}
        onClick={() => !meta.disabled && setEditing(true)}
        className="flex h-8 w-full items-center gap-2 rounded px-1.5 transition-colors hover:bg-[var(--bg-muted)]/40 disabled:cursor-default"
      >
        {hasNum && (
          <>
            <div className="h-1.5 min-w-[40px] flex-1 overflow-hidden rounded-full bg-[var(--bg-muted)]">
              <div
                style={{ width: `${clampedPct}%` }}
                className={`h-full rounded-full transition-all ${
                  clampedPct >= 100 ? 'bg-emerald-500' : 'bg-[var(--accent)]'
                }`}
              />
            </div>
            <span className="shrink-0 font-mono text-[0.875em] tabular-nums text-[var(--fg-secondary)]">
              {pctLabel}
            </span>
          </>
        )}
      </button>
    );
  }

  return (
    <input
      type="number"
      autoFocus
      disabled={meta.disabled}
      value={hasNum ? String(val) : ''}
      onBlur={() => setEditing(false)}
      onKeyDown={(e) => {
        if (e.key === 'Enter' || e.key === 'Escape') {
          (e.currentTarget as HTMLInputElement).blur();
        }
      }}
      onChange={(e) => {
        const raw = e.target.value.trim();
        meta.onCellChange(record.id, col.id, raw === '' ? null : Number(raw));
      }}
      className="selectable-text h-8 w-full bg-transparent px-1.5 text-right font-mono text-[1em] tabular-nums text-[var(--fg-primary)] outline-none"
    />
  );
};

/* ———— 货币单元格（按币种与小数位格式化，点击进入数值编辑） ———— */
const CurrencyCell: React.FC<{
  record: DatabaseRecord;
  col: DatabaseColumn;
  meta: DatabaseTableMeta;
}> = ({ record, col, meta }) => {
  const [editing, setEditing] = useState(false);
  const val = record.values[col.id];
  const hasNum = typeof val === 'number' && Number.isFinite(val);
  const currencyCode = col.currencyCode ?? 'CNY';
  const decimals = col.decimalPlaces ?? 2;

  if (!editing) {
    return (
      <button
        type="button"
        disabled={meta.disabled}
        onClick={() => !meta.disabled && setEditing(true)}
        className="flex h-8 w-full items-center justify-end rounded px-1.5 font-mono text-[1em] tabular-nums text-[var(--fg-primary)] transition-colors hover:bg-[var(--bg-muted)]/40 disabled:cursor-default"
      >
        {hasNum ? formatCurrencyDisplay(val, currencyCode, decimals) : ''}
      </button>
    );
  }

  return (
    <input
      type="number"
      autoFocus
      disabled={meta.disabled}
      value={hasNum ? String(val) : ''}
      onBlur={() => setEditing(false)}
      onKeyDown={(e) => {
        if (e.key === 'Enter' || e.key === 'Escape') {
          (e.currentTarget as HTMLInputElement).blur();
        }
      }}
      onChange={(e) => {
        const raw = e.target.value.trim();
        meta.onCellChange(record.id, col.id, raw === '' ? null : Number(raw));
      }}
      className="selectable-text h-8 w-full bg-transparent px-1.5 text-right font-mono text-[1em] tabular-nums text-[var(--fg-primary)] outline-none"
    />
  );
};

/* ———— 条码单元格（文本输入 + 悬浮条码预览与复制） ———— */
const BarcodeCell: React.FC<{
  record: DatabaseRecord;
  col: DatabaseColumn;
  meta: DatabaseTableMeta;
}> = ({ record, col, meta }) => {
  const { t } = useTranslation('database');
  const triggerRef = useRef<HTMLButtonElement | null>(null);
  const [open, setOpen] = useState(false);
  const [copied, setCopied] = useState(false);
  const str = typeof record.values[col.id] === 'string' ? (record.values[col.id] as string) : '';
  const trimmed = str.trim();

  const bars = useMemo(() => {
    if (!trimmed) return [];
    const list: Array<{ x: number; w: number }> = [];
    let x = 8;
    // 起始保护条
    list.push({ x, w: 2 }, { x: x + 4, w: 1 });
    x += 8;
    for (let i = 0; i < Math.min(trimmed.length, 28); i++) {
      const code = trimmed.charCodeAt(i);
      for (let b = 0; b < 4; b++) {
        const bit = (code >> b) & 1;
        const w = bit ? 2.5 : 1.2;
        if (b % 2 === 0) list.push({ x, w });
        x += w + 1.2;
      }
    }
    // 结束保护条
    list.push({ x, w: 1 }, { x: x + 3, w: 2 });
    return list;
  }, [trimmed]);

  const svgWidth = bars.length > 0 ? bars[bars.length - 1]!.x + 12 : 120;

  return (
    <div className="flex items-center gap-1">
      <input
        type="text"
        disabled={meta.disabled}
        value={str}
        onChange={(e) => meta.onCellChange(record.id, col.id, e.target.value)}
        className="selectable-text h-full min-w-0 flex-1 bg-transparent px-1.5 font-mono text-[1em] text-[var(--fg-primary)] outline-none"
      />
      {trimmed.length > 0 && (
        <button
          ref={triggerRef}
          type="button"
          onClick={() => setOpen((v) => !v)}
          className="shrink-0 rounded p-1 text-[var(--sidebar-icon)] hover:bg-[var(--bg-hover)]"
          title={t('cells.viewBarcode')}
        >
          <QrCode className="h-3 w-3" />
        </button>
      )}
      <AnchoredPopover
        open={open}
        anchorEl={triggerRef.current}
        onClose={() => setOpen(false)}
        minWidth={240}
        className="w-64 p-3.5 text-sm"
      >
        <div className="mb-2 flex items-center justify-between gap-2">
          <span className="truncate text-sm font-medium text-[var(--fg-primary)]">
            {t('cells.barcodePreview')}
          </span>
          <button
            type="button"
            onClick={() => {
              navigator.clipboard?.writeText(trimmed).catch(() => {});
              setCopied(true);
              setTimeout(() => setCopied(false), 1500);
            }}
            className="inline-flex shrink-0 items-center gap-1 rounded-lg px-2 py-1 text-xs text-[var(--fg-secondary)] hover:bg-[var(--bg-hover)] hover:text-[var(--fg-primary)]"
          >
            {copied ? <Check className="h-3 w-3 text-emerald-500" /> : <Copy className="h-3 w-3" />}
            <span>{copied ? t('actions.copied') : t('actions.copy')}</span>
          </button>
        </div>
        <div className="flex flex-col items-center rounded-xl border border-[var(--border-default)] bg-white px-3 py-3 text-slate-900">
          <svg viewBox={`0 0 ${svgWidth} 44`} className="h-11 w-full max-w-[200px]">
            {bars.map((bar, idx) => (
              <rect key={idx} x={bar.x} y={2} width={bar.w} height={40} fill="currentColor" />
            ))}
          </svg>
          <div className="mt-1.5 break-all text-center font-mono text-xs tracking-wider text-slate-700">
            {trimmed}
          </div>
        </div>
      </AnchoredPopover>
    </div>
  );
};

/* ———— 数值格式化单元格（聚焦输纯数字，失焦按千分位/货币/百分比展示） ———— */
const NumberCell: React.FC<{
  record: DatabaseRecord;
  col: DatabaseColumn;
  meta: DatabaseTableMeta;
}> = ({ record, col, meta }) => {
  const [editing, setEditing] = useState(false);
  const val = record.values[col.id];
  const hasNum = typeof val === 'number' && Number.isFinite(val);
  const format = col.numberFormat ?? 'plain';

  const hasDecimals = typeof col.decimalPlaces === 'number' && Number.isFinite(col.decimalPlaces);

  if (!editing && (format !== 'plain' || hasDecimals) && !meta.disabled) {
    return (
      <button
        type="button"
        onClick={() => setEditing(true)}
        className={`flex h-8 w-full items-center justify-end rounded px-1.5 font-mono text-[1em] tabular-nums transition-colors hover:bg-[var(--bg-muted)]/40 ${
          hasNum ? 'text-[var(--fg-primary)]' : 'text-[var(--fg-muted)]/60'
        }`}
      >
        {hasNum ? formatNumberDisplay(val, format, col.decimalPlaces) : '—'}
      </button>
    );
  }

  return (
    <input
      type="number"
      autoFocus={editing}
      disabled={meta.disabled}
      value={hasNum ? val : ''}
      placeholder="—"
      onBlur={() => setEditing(false)}
      onChange={(e) => {
        const raw = e.target.value;
        meta.onCellChange(record.id, col.id, raw === '' ? null : Number(raw));
      }}
      className="selectable-text h-full w-full bg-transparent px-1.5 text-right font-mono text-[1em] tabular-nums text-[var(--fg-primary)] outline-none"
    />
  );
};

/* ———— 本地缓冲文本输入组件：避免单元格每敲一字直接触发全表筛选排序与历史压栈 ———— */
const BufferedCellInput: React.FC<{
  type?: string;
  disabled?: boolean;
  value: string;
  onCommit: (next: string) => void;
  className?: string;
  dataRole?: string;
}> = ({ type = 'text', disabled, value, onCommit, className, dataRole }) => {
  const [draft, setDraft] = useState(value);
  const draftRef = useRef(value);
  const dirtyRef = useRef(false);
  const composingRef = useRef(false);
  const timerRef = useRef<number | null>(null);
  const onCommitRef = useRef(onCommit);
  onCommitRef.current = onCommit;

  useEffect(() => {
    if (!dirtyRef.current && draftRef.current !== value) {
      draftRef.current = value;
      setDraft(value);
    }
  }, [value]);

  const flush = () => {
    if (timerRef.current !== null) {
      window.clearTimeout(timerRef.current);
      timerRef.current = null;
    }
    if (!dirtyRef.current) return;
    dirtyRef.current = false;
    onCommitRef.current(draftRef.current);
  };

  useEffect(() => {
    return () => {
      flush();
    };
  }, []);

  return (
    <input
      type={type}
      data-role={dataRole}
      disabled={disabled}
      value={draft}
      onCompositionStart={() => {
        composingRef.current = true;
      }}
      onCompositionEnd={(e) => {
        composingRef.current = false;
        const next = e.currentTarget.value;
        draftRef.current = next;
        setDraft(next);
        dirtyRef.current = true;
        if (timerRef.current !== null) window.clearTimeout(timerRef.current);
        timerRef.current = window.setTimeout(flush, 280);
      }}
      onChange={(e) => {
        const next = e.target.value;
        draftRef.current = next;
        setDraft(next);
        dirtyRef.current = true;
        if (composingRef.current) return;
        if (timerRef.current !== null) window.clearTimeout(timerRef.current);
        timerRef.current = window.setTimeout(flush, 280);
      }}
      onBlur={flush}
      onKeyDown={(e) => {
        if (e.key === 'Enter' && !e.nativeEvent.isComposing && e.keyCode !== 229) {
          flush();
        }
      }}
      className={className}
    />
  );
};

const BufferedCellTextarea: React.FC<{
  disabled?: boolean;
  value: string;
  onCommit: (next: string) => void;
  className?: string;
  dataRole?: string;
}> = ({ disabled, value, onCommit, className, dataRole }) => {
  const [draft, setDraft] = useState(value);
  const draftRef = useRef(value);
  const dirtyRef = useRef(false);
  const composingRef = useRef(false);
  const timerRef = useRef<number | null>(null);
  const onCommitRef = useRef(onCommit);
  onCommitRef.current = onCommit;

  useEffect(() => {
    if (!dirtyRef.current && draftRef.current !== value) {
      draftRef.current = value;
      setDraft(value);
    }
  }, [value]);

  const flush = () => {
    if (timerRef.current !== null) {
      window.clearTimeout(timerRef.current);
      timerRef.current = null;
    }
    if (!dirtyRef.current) return;
    dirtyRef.current = false;
    onCommitRef.current(draftRef.current);
  };

  useEffect(() => {
    return () => {
      flush();
    };
  }, []);

  const rows = Math.max(
    1,
    draft.split('\n').reduce((acc, line) => acc + Math.max(1, Math.ceil(line.length / 18)), 0)
  );

  return (
    <textarea
      data-role={dataRole}
      rows={rows}
      disabled={disabled}
      value={draft}
      onCompositionStart={() => {
        composingRef.current = true;
      }}
      onCompositionEnd={(e) => {
        composingRef.current = false;
        const next = e.currentTarget.value;
        draftRef.current = next;
        setDraft(next);
        dirtyRef.current = true;
        if (timerRef.current !== null) window.clearTimeout(timerRef.current);
        timerRef.current = window.setTimeout(flush, 280);
      }}
      onChange={(e) => {
        const next = e.target.value;
        draftRef.current = next;
        setDraft(next);
        dirtyRef.current = true;
        if (composingRef.current) return;
        if (timerRef.current !== null) window.clearTimeout(timerRef.current);
        timerRef.current = window.setTimeout(flush, 280);
      }}
      onBlur={flush}
      className={className}
    />
  );
};

/* ———— 顶层稳定单元格组件（React.memo 隔离无关行重渲染） ———— */
export const DatabaseCell: React.FC<DatabaseCellProps> = React.memo(({
  record,
  col,
  meta,
  inDrawer = false,
}) => {
  const { t } = useTranslation('database');
  const val = record.values[col.id];
  const { disabled, wrapCells, onCellChange, onOpenDetail } = meta;

  if (col.type === 'created_time' || col.type === 'updated_time') {
    const ts = col.type === 'created_time' ? record.createdAt : record.updatedAt;
    const text = ts
      ? formatTimestampDisplay(ts, col.dateFormat, col.includeTime ?? true)
      : '—';
    return (
      <span className="block truncate px-1.5 text-[1em] tabular-nums text-[var(--fg-muted)]">
        {text}
      </span>
    );
  }

  if (col.type === 'rating') {
    const score = typeof val === 'number' && Number.isFinite(val) ? Math.max(0, Math.min(5, Math.round(val))) : 0;
    return (
      <div className="flex h-8 items-center gap-0.5 px-1">
        {[1, 2, 3, 4, 5].map((star) => (
          <button
            key={star}
            type="button"
            disabled={disabled}
            aria-label={t('cells.ratingAria', { count: star })}
            onClick={() => onCellChange(record.id, col.id, score === star ? null : star)}
            className="rounded p-0.5 transition-transform hover:scale-110 disabled:cursor-default disabled:hover:scale-100"
          >
            <Star
              className={`h-3.5 w-3.5 ${
                star <= score
                  ? 'fill-amber-400 text-amber-400'
                  : 'text-[var(--fg-muted)]/35 hover:text-amber-300'
              }`}
            />
          </button>
        ))}
      </div>
    );
  }

  if (col.type === 'email') {
    const str = typeof val === 'string' ? val : '';
    return (
      <div className="flex items-center gap-1">
        <BufferedCellInput
          type="email"
          disabled={disabled}
          value={str}
          onCommit={(next) => onCellChange(record.id, col.id, next)}
          className="selectable-text h-full min-w-0 flex-1 bg-transparent px-1.5 text-[1em] text-[var(--fg-primary)] outline-none"
        />
        {str.includes('@') && (
          <a
            href={`mailto:${str.trim()}`}
            className="shrink-0 rounded p-1 text-[var(--sidebar-icon)] hover:bg-[var(--bg-hover)]"
            title={t('cells.sendEmail')}
          >
            <Mail className="h-3 w-3" />
          </a>
        )}
      </div>
    );
  }

  if (col.type === 'phone') {
    const str = typeof val === 'string' ? val : '';
    return (
      <div className="flex items-center gap-1">
        <BufferedCellInput
          type="tel"
          disabled={disabled}
          value={str}
          onCommit={(next) => onCellChange(record.id, col.id, next)}
          className="selectable-text h-full min-w-0 flex-1 bg-transparent px-1.5 text-[1em] tabular-nums text-[var(--fg-primary)] outline-none"
        />
        {str.trim().length >= 3 && (
          <a
            href={`tel:${str.trim()}`}
            className="shrink-0 rounded p-1 text-[var(--sidebar-icon)] hover:bg-[var(--bg-hover)]"
            title={t('cells.callPhone')}
          >
            <Phone className="h-3 w-3" />
          </a>
        )}
      </div>
    );
  }

  if (col.type === 'checkbox') {
    const checked = Boolean(val);
    return (
      <div className="flex h-8 items-center px-1">
        <button
          type="button"
          role="checkbox"
          aria-checked={checked}
          disabled={disabled}
          onClick={() => onCellChange(record.id, col.id, !checked)}
          className={`flex h-4 w-4 items-center justify-center rounded border transition-colors ${
            checked
              ? 'border-[var(--accent)] bg-[var(--accent)] text-[var(--accent-fg)]'
              : 'border-[var(--border-default)] bg-[var(--bg-surface)] hover:border-[var(--accent)]/60'
          } ${disabled ? 'cursor-default opacity-60' : 'cursor-pointer'}`}
        >
          {checked && <Check className="h-3 w-3 stroke-[2.75]" />}
        </button>
      </div>
    );
  }

  if (col.type === 'number') {
    return <NumberCell record={record} col={col} meta={meta} />;
  }

  if (col.type === 'date') {
    return <DatePickerCell record={record} col={col} meta={meta} />;
  }

  if (col.type === 'select' || col.type === 'status') {
    return <OptionPickerCell record={record} col={col} meta={meta} multiple={false} />;
  }

  if (col.type === 'multi_select') {
    return <OptionPickerCell record={record} col={col} meta={meta} multiple />;
  }

  if (col.type === 'relation') {
    return <RelationPickerCell record={record} col={col} meta={meta} />;
  }

  if (col.type === 'attachment') {
    return <AttachmentPickerCell record={record} col={col} meta={meta} />;
  }

  if (col.type === 'formula') {
    const res = evaluateFormula(col.formulaExpression, record, meta.columns ?? [], col.id);
    const text = formatFormulaDisplay(res);
    return (
      <span
        title={res.ok ? text : res.error}
        className={`block truncate px-1.5 text-[1em] tabular-nums ${
          res.ok ? 'text-[var(--fg-primary)]' : 'text-[var(--danger)]'
        }`}
      >
        {text}
      </span>
    );
  }

  if (col.type === 'auto_number') {
    const seq = (meta.recordIndexMap?.get(record.id) ?? 0) + 1;
    const text =
      typeof val === 'string' && val.trim().length > 0
        ? val
        : formatAutoNumber(col.autoNumberRules, seq, record.createdAt ?? Date.now());
    return (
      <span className="block truncate px-1.5 font-mono text-[1em] tabular-nums text-[var(--fg-secondary)]">
        {text}
      </span>
    );
  }

  if (col.type === 'location') {
    const str = typeof val === 'string' ? val : '';
    return (
      <div className="flex items-center gap-1">
        <BufferedCellInput
          type="text"
          disabled={disabled}
          value={str}
          onCommit={(next) => onCellChange(record.id, col.id, next)}
          className="selectable-text h-full min-w-0 flex-1 bg-transparent px-1.5 text-[1em] text-[var(--fg-primary)] outline-none"
        />
        {str.trim().length > 0 && (
          <a
            href={`https://uri.amap.com/search?keyword=${encodeURIComponent(str.trim())}`}
            target="_blank"
            rel="noopener noreferrer"
            className="shrink-0 rounded p-1 text-[var(--sidebar-icon)] hover:bg-[var(--bg-hover)]"
            title={t('cells.openInMap')}
          >
            <MapPin className="h-3 w-3" />
          </a>
        )}
      </div>
    );
  }

  if (col.type === 'barcode') {
    return <BarcodeCell record={record} col={col} meta={meta} />;
  }

  if (col.type === 'progress') {
    return <ProgressCell record={record} col={col} meta={meta} />;
  }

  if (col.type === 'currency') {
    return <CurrencyCell record={record} col={col} meta={meta} />;
  }

  if (col.type === 'url') {
    const str = typeof val === 'string' ? val : '';
    return (
      <div className="flex items-center gap-1">
        <BufferedCellInput
          type="text"
          disabled={disabled}
          value={str}
          onCommit={(next) => onCellChange(record.id, col.id, next)}
          className="selectable-text h-full min-w-0 flex-1 bg-transparent px-1.5 text-[1em] text-[var(--accent)] outline-none"
        />
        {/^https?:\/\//i.test(str.trim()) && (
          <a
            href={str.trim()}
            target="_blank"
            rel="noopener noreferrer"
            className="shrink-0 rounded p-1 text-[var(--sidebar-icon)] hover:bg-[var(--bg-hover)]"
            title={t('cells.openUrl')}
          >
            <ExternalLink className="h-3 w-3" />
          </a>
        )}
      </div>
    );
  }

  // title / text
  const textVal = typeof val === 'string' ? val : '';
  return (
    <div className="relative flex h-full w-full items-center">
      {wrapCells && !inDrawer && (col.type === 'text' || col.type === 'title') ? (
        <BufferedCellTextarea
          dataRole={col.type === 'title' ? 'title-input' : undefined}
          disabled={disabled}
          value={textVal}
          onCommit={(next) => onCellChange(record.id, col.id, next)}
          className={`selectable-text min-h-[28px] w-full resize-none overflow-hidden bg-transparent px-1.5 py-1.5 text-[1em] leading-relaxed outline-none ${
            col.type === 'title'
              ? 'text-[var(--fg-primary)] group-hover/row:pr-12'
              : 'text-[var(--fg-secondary)]'
          }`}
        />
      ) : (
        <BufferedCellInput
          type="text"
          dataRole={col.type === 'title' ? 'title-input' : undefined}
          disabled={disabled}
          value={textVal}
          onCommit={(next) => onCellChange(record.id, col.id, next)}
          className={`selectable-text h-full min-w-0 flex-1 bg-transparent px-1.5 text-[1em] outline-none ${
            col.type === 'title'
              ? `text-[var(--fg-primary)] ${!inDrawer ? 'group-hover/row:pr-12' : ''}`
              : 'text-[var(--fg-secondary)]'
          }`}
        />
      )}
      {col.type === 'title' && !inDrawer && (
        <button
          type="button"
          onClick={() => onOpenDetail(record.id)}
          className="pointer-events-none absolute right-1 shrink-0 rounded-md border border-[var(--border-subtle)] bg-[var(--bg-surface)] px-1.5 py-0.5 text-[0.8125em] text-[var(--fg-secondary)] opacity-0 shadow-xs transition-opacity hover:border-[var(--border-default)] hover:text-[var(--fg-primary)] group-hover/row:pointer-events-auto group-hover/row:opacity-100"
        >
          {t('cells.openDetail')}
        </button>
      )}
    </div>
  );
});
