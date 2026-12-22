import React, { useEffect, useMemo, useRef, useState } from 'react';
import {
  AlertCircle,
  Calendar as CalendarIcon,
  Check,
  ChevronLeft,
  ChevronRight,
  ExternalLink,
  FileText,
  FolderOpen,
  Link2,
  Mail,
  MoreHorizontal,
  Paperclip,
  Phone,
  Plus,
  Search,
  Star,
  Trash2,
  X,
} from 'lucide-react';
import { computeAssetRelativePath, extractAssetSubPathFromRef } from '@sedge/core';
import { PILL_COLORS } from './DatabaseCards';
import { AnchoredPopover } from './DatabasePopover';
import { formatNumberDisplay, PILL_COLOR_CLASSES } from './repository';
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
}

export interface DatabaseTableMeta {
  readonly relativePath: string;
  readonly disabled: boolean;
  readonly wrapCells: boolean;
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

const PILL_DOT_CLASSES: Record<PillColorToken, string> = {
  slate: 'bg-slate-400',
  blue: 'bg-blue-500',
  indigo: 'bg-indigo-500',
  emerald: 'bg-emerald-500',
  amber: 'bg-amber-500',
  rose: 'bg-rose-500',
  purple: 'bg-purple-500',
  cyan: 'bg-cyan-500',
};

function getFileNameFromRef(ref: string): string {
  const clean = ref.replace(/\\/g, '/').split('?')[0] ?? ref;
  const rawName = clean.split('/').pop() ?? ref;
  try {
    return decodeURIComponent(rawName);
  } catch {
    return rawName;
  }
}

/* ———— 选项单选/多选浮层 ———— */
const OptionPickerCell: React.FC<{
  record: DatabaseRecord;
  col: DatabaseColumn;
  meta: DatabaseTableMeta;
  multiple: boolean;
}> = ({ record, col, meta, multiple }) => {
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
        {selectedIds.length === 0 ? (
          <span className="px-1 text-xs text-[var(--fg-muted)]/60">—</span>
        ) : (
          selectedIds.map((id) => {
            const opt = options.find((o) => o.id === id);
            return (
              <span
                key={id}
                className={`inline-flex max-w-full items-center gap-1 rounded-md border px-1.5 py-0.5 text-[11px] leading-tight ${
                  PILL_COLOR_CLASSES[opt?.color ?? 'slate']
                }`}
              >
                <span className="truncate">{opt?.label ?? id}</span>
                {multiple && !meta.disabled && (
                  <button
                    type="button"
                    aria-label="移除选项"
                    onClick={(e) => {
                      e.stopPropagation();
                      meta.onCellChange(
                        record.id,
                        col.id,
                        selectedIds.filter((x) => x !== id)
                      );
                    }}
                    className="rounded-sm opacity-65 hover:opacity-100"
                  >
                    <X className="h-2.5 w-2.5" />
                  </button>
                )}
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
          setEditingOptId(null);
        }}
        minWidth={240}
        className="w-60 p-2"
      >
        <div className="mb-1.5 flex flex-wrap items-center gap-1 rounded-lg border border-[var(--border-subtle)] bg-[var(--bg-surface)] px-2 py-1 focus-within:border-[var(--accent)]">
          <Search className="h-3.5 w-3.5 shrink-0 text-[var(--sidebar-icon)]" />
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
            placeholder="搜索或新建选项…"
            className="selectable-text min-w-0 flex-1 bg-transparent text-xs text-[var(--fg-primary)] outline-none placeholder:text-[var(--fg-muted)]"
          />
          {query && (
            <button
              type="button"
              onClick={() => setQuery('')}
              className="text-[var(--fg-muted)] hover:text-[var(--fg-primary)]"
            >
              <X className="h-3 w-3" />
            </button>
          )}
        </div>

        <div className="sedge-scroll max-h-56 space-y-0.5 overflow-y-auto">
          {filteredOptions.map((opt) => {
            const isSelected = selectedIds.includes(opt.id);
            const isEditing = editingOptId === opt.id;
            return (
              <div
                key={opt.id}
                className="group/opt rounded-lg px-1.5 py-1 hover:bg-[var(--bg-hover)]"
              >
                {isEditing ? (
                  <div className="space-y-1.5 py-0.5">
                    <div className="flex items-center gap-1">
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
                        className="selectable-text min-w-0 flex-1 rounded border border-[var(--border-subtle)] bg-[var(--bg-surface)] px-1.5 py-0.5 text-xs outline-none focus:border-[var(--accent)]"
                      />
                      <button
                        type="button"
                        onClick={() => {
                          const next = editingLabel.trim();
                          if (next) meta.onRenameOption(col.id, opt.id, next);
                          setEditingOptId(null);
                        }}
                        className="rounded bg-[var(--accent)] px-1.5 py-0.5 text-[10.5px] text-white"
                      >
                        保存
                      </button>
                    </div>
                    <div className="flex items-center justify-between gap-1">
                      <div className="flex items-center gap-1">
                        {PILL_COLORS.map((c) => (
                          <button
                            key={c}
                            type="button"
                            title={c}
                            onClick={() => meta.onRecolorOption(col.id, opt.id, c)}
                            className={`h-4 w-4 rounded-full transition-transform hover:scale-110 ${PILL_DOT_CLASSES[c]} ${
                              opt.color === c ? 'ring-2 ring-[var(--fg-primary)]/40 ring-offset-1' : ''
                            }`}
                          />
                        ))}
                      </div>
                      <button
                        type="button"
                        title="删除选项"
                        onClick={() => {
                          meta.onDeleteOption(col.id, opt.id);
                          setEditingOptId(null);
                        }}
                        className="rounded p-1 text-red-500 hover:bg-red-500/10"
                      >
                        <Trash2 className="h-3 w-3" />
                      </button>
                    </div>
                  </div>
                ) : (
                  <div className="flex items-center justify-between gap-1.5">
                    <button
                      type="button"
                      onClick={() => toggleOption(opt.id)}
                      className="flex min-w-0 flex-1 items-center gap-1.5 text-left"
                    >
                      <span
                        className={`inline-flex max-w-full truncate rounded-md border px-1.5 py-0.5 text-[11px] ${PILL_COLOR_CLASSES[opt.color]}`}
                      >
                        {opt.label}
                      </span>
                      {isSelected && (
                        <Check className="h-3.5 w-3.5 shrink-0 text-[var(--accent)]" />
                      )}
                    </button>
                    <button
                      type="button"
                      title="编辑名称与颜色"
                      onClick={() => {
                        setEditingOptId(opt.id);
                        setEditingLabel(opt.label);
                      }}
                      className="rounded p-1 text-[var(--sidebar-icon)] opacity-0 transition-opacity hover:bg-[var(--bg-muted)] group-hover/opt:opacity-100"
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
              className="flex w-full items-center gap-1.5 rounded-lg px-2 py-1.5 text-left text-xs text-[var(--accent)] hover:bg-[var(--bg-hover)]"
            >
              <Plus className="h-3.5 w-3.5 shrink-0" />
              <span className="truncate">创建「{trimmedQuery}」</span>
            </button>
          )}

          {filteredOptions.length === 0 && !trimmedQuery && (
            <div className="px-2 py-3 text-center text-[11px] text-[var(--fg-muted)]">
              暂无选项，输入名称回车新建
            </div>
          )}
        </div>

        {!multiple && selectedIds.length > 0 && (
          <button
            type="button"
            onClick={() => {
              meta.onCellChange(record.id, col.id, '');
              setOpen(false);
            }}
            className="mt-1.5 flex w-full items-center justify-center gap-1 border-t border-[var(--border-subtle)] pt-1.5 text-[11px] text-[var(--fg-muted)] hover:text-[var(--fg-primary)]"
          >
            清除选择
          </button>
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

const WEEKDAYS = ['一', '二', '三', '四', '五', '六', '日'];

const DatePickerCell: React.FC<{
  record: DatabaseRecord;
  col: DatabaseColumn;
  meta: DatabaseTableMeta;
}> = ({ record, col, meta }) => {
  const triggerRef = useRef<HTMLButtonElement | null>(null);
  const [open, setOpen] = useState(false);
  const rawStr = typeof record.values[col.id] === 'string' ? (record.values[col.id] as string) : '';
  const selectedDate = useMemo(() => parseDateValue(rawStr), [rawStr]);
  const [viewYear, setViewYear] = useState(() => (selectedDate ?? new Date()).getFullYear());
  const [viewMonth, setViewMonth] = useState(() => (selectedDate ?? new Date()).getMonth());

  useEffect(() => {
    if (!open) return;
    const base = parseDateValue(rawStr) ?? new Date();
    setViewYear(base.getFullYear());
    setViewMonth(base.getMonth());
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

  const shiftMonth = (delta: number) => {
    const next = new Date(viewYear, viewMonth + delta, 1);
    setViewYear(next.getFullYear());
    setViewMonth(next.getMonth());
  };

  return (
    <>
      <button
        ref={triggerRef}
        type="button"
        disabled={meta.disabled}
        onClick={() => setOpen((v) => !v)}
        className={`flex h-8 w-full items-center gap-1.5 rounded px-1.5 text-left text-xs transition-colors ${
          meta.disabled ? '' : 'cursor-pointer hover:bg-[var(--bg-muted)]/45'
        } ${rawStr ? 'text-[var(--fg-primary)]' : 'text-[var(--fg-muted)]/60'}`}
      >
        {rawStr ? (
          <>
            <CalendarIcon className="h-3 w-3 shrink-0 text-[var(--sidebar-icon)]" />
            <span className="truncate tabular-nums">{rawStr}</span>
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
            aria-label="上个月"
          >
            <ChevronLeft className="h-3.5 w-3.5" />
          </button>
          <span className="text-xs font-semibold tabular-nums text-[var(--fg-primary)]">
            {viewYear} 年 {viewMonth + 1} 月
          </span>
          <button
            type="button"
            onClick={() => shiftMonth(1)}
            className="rounded-md p-1 text-[var(--fg-secondary)] hover:bg-[var(--bg-hover)]"
            aria-label="下个月"
          >
            <ChevronRight className="h-3.5 w-3.5" />
          </button>
        </div>

        <div className="mb-1 grid grid-cols-7 text-center text-[10.5px] text-[var(--fg-muted)]">
          {WEEKDAYS.map((w) => (
            <span key={w} className="py-0.5">
              {w}
            </span>
          ))}
        </div>

        <div className="grid grid-cols-7 gap-0.5">
          {calendarDays.map((cell, idx) => {
            if (!cell.iso || cell.day === null) {
              return <div key={idx} className="h-7" />;
            }
            const isSelected = rawStr === cell.iso;
            const isToday = todayIso === cell.iso;
            return (
              <button
                key={cell.iso}
                type="button"
                onClick={() => {
                  meta.onCellChange(record.id, col.id, cell.iso!);
                  setOpen(false);
                }}
                className={`flex h-7 items-center justify-center rounded-md text-xs tabular-nums transition-colors ${
                  isSelected
                    ? 'bg-[var(--accent)] font-medium text-white'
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

        <div className="mt-2 flex items-center justify-between border-t border-[var(--border-subtle)] pt-2 text-[11px]">
          <button
            type="button"
            onClick={() => {
              meta.onCellChange(record.id, col.id, todayIso);
              setOpen(false);
            }}
            className="rounded px-2 py-0.5 text-[var(--accent)] hover:bg-[var(--accent)]/10"
          >
            今天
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
              清除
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
  const triggerRef = useRef<HTMLDivElement | null>(null);
  const [open, setOpen] = useState(false);
  const [query, setQuery] = useState('');

  const rawVal = record.values[col.id];
  const refs = Array.isArray(rawVal)
    ? rawVal
    : typeof rawVal === 'string' && rawVal
      ? [rawVal]
      : [];

  const filteredDocs = useMemo(() => {
    const kw = query.trim().toLowerCase();
    if (!kw) return meta.linkSuggestions;
    return meta.linkSuggestions.filter(
      (doc) =>
        doc.title.toLowerCase().includes(kw) || doc.relativePath.toLowerCase().includes(kw)
    );
  }, [meta.linkSuggestions, query]);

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
          <span className="px-1 text-xs text-[var(--fg-muted)]/60">—</span>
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
                className="inline-flex max-w-full items-center gap-1 rounded-md border border-blue-500/25 bg-blue-500/10 px-1.5 py-0.5 text-[11px] text-blue-600 hover:underline dark:text-blue-300"
              >
                <Link2 className="h-2.5 w-2.5 shrink-0" />
                <span className="truncate">{matched?.title ?? targetPath.split('/').pop()}</span>
              </button>
            ) : (
              <span
                key={targetPath}
                title={`目标文档已不存在：${targetPath}`}
                className="inline-flex items-center gap-1 rounded-md border border-amber-500/30 bg-amber-500/10 px-1.5 py-0.5 text-[11px] text-amber-600 dark:text-amber-400"
              >
                <AlertCircle className="h-2.5 w-2.5 shrink-0" />
                已失效引用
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
        minWidth={280}
        className="w-72 p-2"
      >
        <div className="mb-1.5 flex items-center gap-1.5 rounded-lg border border-[var(--border-subtle)] bg-[var(--bg-surface)] px-2 py-1 focus-within:border-[var(--accent)]">
          <Search className="h-3.5 w-3.5 shrink-0 text-[var(--sidebar-icon)]" />
          <input
            type="text"
            autoFocus
            value={query}
            onChange={(e) => setQuery(e.target.value)}
            placeholder="搜索知识库文档…"
            className="selectable-text min-w-0 flex-1 bg-transparent text-xs text-[var(--fg-primary)] outline-none placeholder:text-[var(--fg-muted)]"
          />
          {query && (
            <button
              type="button"
              onClick={() => setQuery('')}
              className="text-[var(--fg-muted)] hover:text-[var(--fg-primary)]"
            >
              <X className="h-3 w-3" />
            </button>
          )}
        </div>

        <div className="sedge-scroll max-h-60 space-y-0.5 overflow-y-auto">
          {filteredDocs.length === 0 ? (
            <div className="px-2 py-4 text-center text-[11px] text-[var(--fg-muted)]">
              未找到匹配文档
            </div>
          ) : (
            filteredDocs.map((doc) => {
              const checked = refs.includes(doc.relativePath);
              const folder = doc.relativePath.includes('/')
                ? doc.relativePath.split('/').slice(0, -1).join('/')
                : '根目录';
              return (
                <button
                  key={doc.relativePath}
                  type="button"
                  onClick={() => toggleDoc(doc.relativePath)}
                  className="flex w-full items-center gap-2 rounded-lg px-2 py-1.5 text-left transition-colors hover:bg-[var(--bg-hover)]"
                >
                  <FileText className="h-3.5 w-3.5 shrink-0 text-[var(--sidebar-icon)]" />
                  <div className="min-w-0 flex-1">
                    <div className="truncate text-xs text-[var(--fg-primary)]">{doc.title}</div>
                    <div className="truncate text-[10.5px] text-[var(--fg-muted)]">{folder}</div>
                  </div>
                  {checked && <Check className="h-3.5 w-3.5 shrink-0 text-[var(--accent)]" />}
                </button>
              );
            })
          )}
        </div>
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
  const triggerRef = useRef<HTMLDivElement | null>(null);
  const [open, setOpen] = useState(false);
  const items = Array.isArray(record.values[col.id])
    ? (record.values[col.id] as string[])
    : [];

  return (
    <>
      <div
        ref={triggerRef}
        onClick={() => setOpen((v) => !v)}
        className="flex min-h-[30px] w-full cursor-pointer items-center gap-1.5 overflow-hidden rounded px-1 py-0.5 transition-colors hover:bg-[var(--bg-muted)]/45"
      >
        {items.length === 0 ? (
          <span className="px-0.5 text-xs text-[var(--fg-muted)]/60">—</span>
        ) : (
          <div className="flex min-w-0 items-center gap-1.5">
            {items.slice(0, 2).map((ref) => {
              const name = getFileNameFromRef(ref);
              const isImg = IMAGE_EXT_RE.test(ref);
              return (
                <span
                  key={ref}
                  title={name}
                  className="inline-flex max-w-[140px] items-center gap-1 rounded-md border border-[var(--border-subtle)] bg-[var(--bg-app)] px-1.5 py-0.5 text-[11px] text-[var(--fg-primary)]"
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
              <span className="shrink-0 text-[10.5px] tabular-nums text-[var(--fg-muted)]">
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
        minWidth={260}
        className="w-72 p-2.5"
      >
        <div className="mb-2 flex items-center justify-between">
          <span className="text-xs font-semibold text-[var(--fg-primary)]">
            附件（{items.length}）
          </span>
          {!meta.disabled && meta.onOpenAssetPicker && (
            <button
              type="button"
              onClick={() => {
                setOpen(false);
                meta.onOpenAssetPicker?.((subPath) => {
                  const relRef = computeAssetRelativePath(meta.relativePath, subPath);
                  meta.onCellChange(record.id, col.id, [...items, relRef]);
                });
              }}
              className="inline-flex items-center gap-1 rounded-md bg-[var(--accent)] px-2 py-0.5 text-[11px] font-medium text-white hover:opacity-90"
            >
              <Plus className="h-3 w-3" />
              添加
            </button>
          )}
        </div>

        {items.length === 0 ? (
          <div className="rounded-lg border border-dashed border-[var(--border-subtle)] py-4 text-center text-[11px] text-[var(--fg-muted)]">
            暂无附件
          </div>
        ) : (
          <div className="sedge-scroll max-h-56 space-y-1.5 overflow-y-auto">
            {items.map((ref) => {
              const name = getFileNameFromRef(ref);
              const subPath = extractAssetSubPathFromRef(ref);
              return (
                <div
                  key={ref}
                  className="flex items-center gap-2 rounded-lg border border-[var(--border-subtle)] bg-[var(--bg-surface)] px-2 py-1.5"
                >
                  <AttachmentThumb
                    assetRef={ref}
                    sizeClass="h-8 w-8"
                    resolveAssetUrl={meta.resolveAssetUrl}
                  />
                  <span className="min-w-0 flex-1 truncate text-xs text-[var(--fg-primary)]" title={name}>
                    {name}
                  </span>
                  {subPath && meta.onRevealAsset && (
                    <button
                      type="button"
                      title="在文件管理器中显示"
                      onClick={() => meta.onRevealAsset?.(subPath)}
                      className="rounded p-1 text-[var(--sidebar-icon)] hover:bg-[var(--bg-hover)]"
                    >
                      <FolderOpen className="h-3.5 w-3.5" />
                    </button>
                  )}
                  {!meta.disabled && (
                    <button
                      type="button"
                      title="移除附件"
                      onClick={() =>
                        meta.onCellChange(
                          record.id,
                          col.id,
                          items.filter((x) => x !== ref)
                        )
                      }
                      className="rounded p-1 text-red-500 hover:bg-red-500/10"
                    >
                      <Trash2 className="h-3.5 w-3.5" />
                    </button>
                  )}
                </div>
              );
            })}
          </div>
        )}
      </AnchoredPopover>
    </>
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

  if (!editing && format !== 'plain' && !meta.disabled) {
    return (
      <button
        type="button"
        onClick={() => setEditing(true)}
        className={`flex h-8 w-full items-center justify-end rounded px-1.5 font-mono text-xs tabular-nums transition-colors hover:bg-[var(--bg-muted)]/40 ${
          hasNum ? 'text-[var(--fg-primary)]' : 'text-[var(--fg-muted)]/60'
        }`}
      >
        {hasNum ? formatNumberDisplay(val, format) : '—'}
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
      className="selectable-text h-8 w-full rounded bg-transparent px-1.5 text-right font-mono text-xs tabular-nums text-[var(--fg-primary)] outline-none hover:bg-[var(--bg-muted)]/40 focus:bg-[var(--bg-app)] focus:ring-1 focus:ring-[var(--accent)]"
    />
  );
};

/* ———— 顶层稳定单元格组件 ———— */
export const DatabaseCell: React.FC<DatabaseCellProps> = ({
  record,
  col,
  meta,
  inDrawer = false,
}) => {
  const val = record.values[col.id];
  const { disabled, wrapCells, onCellChange, onOpenDetail } = meta;

  if (col.type === 'created_time' || col.type === 'updated_time') {
    const ts = col.type === 'created_time' ? record.createdAt : record.updatedAt;
    const text = ts
      ? new Date(ts).toLocaleString('zh-CN', {
          year: 'numeric',
          month: '2-digit',
          day: '2-digit',
          hour: '2-digit',
          minute: '2-digit',
        })
      : '—';
    return (
      <span className="block truncate px-1.5 text-[11.5px] tabular-nums text-[var(--fg-muted)]">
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
            aria-label={`评分 ${star} 星`}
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
        <input
          type="email"
          disabled={disabled}
          value={str}
          placeholder="name@example.com"
          onChange={(e) => onCellChange(record.id, col.id, e.target.value)}
          className="selectable-text h-8 min-w-0 flex-1 rounded bg-transparent px-1.5 text-xs text-[var(--fg-primary)] outline-none hover:bg-[var(--bg-muted)]/40 focus:bg-[var(--bg-app)] focus:ring-1 focus:ring-[var(--accent)]"
        />
        {str.includes('@') && (
          <a
            href={`mailto:${str.trim()}`}
            className="shrink-0 rounded p-1 text-[var(--sidebar-icon)] hover:bg-[var(--bg-hover)]"
            title="发送邮件"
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
        <input
          type="tel"
          disabled={disabled}
          value={str}
          placeholder="电话号码…"
          onChange={(e) => onCellChange(record.id, col.id, e.target.value)}
          className="selectable-text h-8 min-w-0 flex-1 rounded bg-transparent px-1.5 text-xs tabular-nums text-[var(--fg-primary)] outline-none hover:bg-[var(--bg-muted)]/40 focus:bg-[var(--bg-app)] focus:ring-1 focus:ring-[var(--accent)]"
        />
        {str.trim().length >= 3 && (
          <a
            href={`tel:${str.trim()}`}
            className="shrink-0 rounded p-1 text-[var(--sidebar-icon)] hover:bg-[var(--bg-hover)]"
            title="拨打电话"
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
              ? 'border-[var(--accent)] bg-[var(--accent)] text-white'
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

  if (col.type === 'url') {
    const str = typeof val === 'string' ? val : '';
    return (
      <div className="flex items-center gap-1">
        <input
          type="text"
          disabled={disabled}
          value={str}
          placeholder="https://..."
          onChange={(e) => onCellChange(record.id, col.id, e.target.value)}
          className="selectable-text h-8 min-w-0 flex-1 rounded bg-transparent px-1.5 text-xs text-[var(--accent)] outline-none hover:bg-[var(--bg-muted)]/40 focus:bg-[var(--bg-app)] focus:ring-1 focus:ring-[var(--accent)]"
        />
        {/^https?:\/\//i.test(str.trim()) && (
          <a
            href={str.trim()}
            target="_blank"
            rel="noopener noreferrer"
            className="shrink-0 rounded p-1 text-[var(--sidebar-icon)] hover:bg-[var(--bg-hover)]"
            title="打开链接"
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
    <div className="flex w-full items-center gap-1.5">
      {wrapCells && !inDrawer && col.type === 'text' ? (
        <textarea
          rows={Math.max(1, Math.min(4, Math.ceil(textVal.length / 18)))}
          disabled={disabled}
          value={textVal}
          placeholder="输入文本…"
          onChange={(e) => onCellChange(record.id, col.id, e.target.value)}
          className="selectable-text w-full resize-none rounded bg-transparent px-1.5 py-1 text-xs leading-relaxed text-[var(--fg-secondary)] outline-none hover:bg-[var(--bg-muted)]/40 focus:bg-[var(--bg-app)] focus:ring-1 focus:ring-[var(--accent)]"
        />
      ) : (
        <input
          type="text"
          data-role={col.type === 'title' ? 'title-input' : undefined}
          disabled={disabled}
          value={textVal}
          placeholder={col.type === 'title' ? '输入标题…' : '输入文本…'}
          onChange={(e) => onCellChange(record.id, col.id, e.target.value)}
          className={`selectable-text h-8 min-w-0 flex-1 rounded bg-transparent px-1.5 text-xs outline-none hover:bg-[var(--bg-muted)]/40 focus:bg-[var(--bg-app)] focus:ring-1 focus:ring-[var(--accent)] ${
            col.type === 'title'
              ? 'font-medium text-[var(--fg-primary)]'
              : 'text-[var(--fg-secondary)]'
          }`}
        />
      )}
      {col.type === 'title' && !inDrawer && (
        <button
          type="button"
          onClick={() => onOpenDetail(record.id)}
          className="shrink-0 rounded-md border border-[var(--border-subtle)] bg-[var(--bg-surface)] px-1.5 py-0.5 text-[10.5px] text-[var(--fg-secondary)] opacity-0 shadow-xs transition-opacity hover:border-[var(--border-default)] hover:text-[var(--fg-primary)] group-hover/row:opacity-100"
        >
          打开
        </button>
      )}
    </div>
  );
};
