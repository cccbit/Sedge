import React, { useEffect, useState } from 'react';
import { useDraggable, useDroppable } from '@dnd-kit/core';
import { Paperclip, Plus } from 'lucide-react';
import { extractAssetSubPathFromRef } from '@sedge/core';
import { useTranslation } from '@sedge/i18n';
import { PILL_COLOR_CLASSES, formatCellToString } from './repository';
import type { DatabaseColumn, DatabaseRecord, PillColorToken } from './types';
export const PILL_COLORS: PillColorToken[] = [
  'blue_1',
  'orange_1',
  'sky_1',
  'yellow_1',
  'teal_1',
  'red_1',
  'purple_1',
  'green_1',
  'pink_1',
  'lime_1',
  'gray_1',
];

export const GalleryCoverImage: React.FC<{
  assetPath: string;
  fit?: 'cover' | 'contain';
  heightClass?: string;
  resolveAssetUrl?: (subPath: string) => Promise<string | null>;
}> = ({ assetPath, fit = 'cover', heightClass = 'h-32', resolveAssetUrl }) => {
  const { t } = useTranslation('database');
  const [url, setUrl] = useState<string>('');
  useEffect(() => {
    let active = true;
    const sub = extractAssetSubPathFromRef(assetPath);
    if (!sub || !resolveAssetUrl) {
      setUrl('');
      return;
    }
    void resolveAssetUrl(sub)
      .then((u) => {
        if (active) setUrl(u ?? '');
      })
      .catch(() => {
        if (active) setUrl('');
      });
    return () => {
      active = false;
    };
  }, [assetPath, resolveAssetUrl]);

  if (!url) {
    return (
      <div className={`flex ${heightClass} w-full items-center justify-center rounded-lg bg-[var(--bg-muted)] px-2 text-[11px] text-[var(--fg-muted)]`}>
        <Paperclip className="mr-1 h-3.5 w-3.5 shrink-0" />
        <span className="truncate">{t('cards.attachmentPreview')}</span>
      </div>
    );
  }
  return (
    <img
      src={url}
      alt=""
      className={`${heightClass} w-full rounded-lg ${fit === 'contain' ? 'bg-[var(--bg-muted)]/50 object-contain' : 'object-cover'}`}
    />
  );
};

export const KanbanDraggableCard: React.FC<{
  record: DatabaseRecord;
  titleCol: DatabaseColumn;
  previewCols: DatabaseColumn[];
  readOnly: boolean;
  onOpenDetail: (recId: string) => void;
}> = ({ record, titleCol, previewCols, readOnly, onOpenDetail }) => {
  const { t } = useTranslation('database');
  const { attributes, listeners, setNodeRef, transform, isDragging } = useDraggable({
    id: record.id,
    disabled: readOnly,
  });

  const style: React.CSSProperties = transform
    ? { transform: `translate3d(${transform.x}px, ${transform.y}px, 0)` }
    : {};

  const title =
    formatCellToString(titleCol, record.values[titleCol.id]) || t('defaults.untitledRecord');

  return (
    <div
      ref={setNodeRef}
      style={style}
      {...attributes}
      {...listeners}
      onClick={() => onOpenDetail(record.id)}
      className={`cursor-pointer rounded-xl border border-[var(--border-subtle)] bg-[var(--bg-surface)] p-3 shadow-xs transition-shadow hover:border-[var(--accent)]/50 hover:shadow-sm ${
        isDragging ? 'z-30 opacity-80 shadow-lg ring-2 ring-[var(--accent)]' : ''
      }`}
    >
      <div className="text-[13px] font-medium text-[var(--fg-primary)] line-clamp-2">{title}</div>
      {previewCols.length > 0 && (
        <div className="mt-2 flex flex-wrap gap-1.5">
          {previewCols.map((col) => {
            const val = record.values[col.id];
            const txt = formatCellToString(col, val);
            if (!txt) return null;
            if (col.type === 'select' || col.type === 'status') {
              const opt = col.options?.find((o) => o.id === val);
              const optLabel = opt?.label ?? txt;
              return (
                <span
                  key={col.id}
                  title={optLabel}
                  className={`inline-flex max-w-full items-center rounded-md border px-1.5 py-0.5 text-[11px] ${
                    PILL_COLOR_CLASSES[opt?.color ?? 'gray_1']
                  }`}
                >
                  <span className="truncate">{optLabel}</span>
                </span>
              );
            }
            return (
              <span
                key={col.id}
                title={`${col.name}: ${txt}`}
                className="max-w-full truncate rounded bg-[var(--bg-muted)] px-1.5 py-0.5 text-[11px] text-[var(--fg-secondary)]"
              >
                {col.name}: {txt}
              </span>
            );
          })}
        </div>
      )}
    </div>
  );
};

export const KanbanDroppableColumn: React.FC<{
  id: string;
  label: string;
  color: PillColorToken;
  count: number;
  readOnly: boolean;
  onQuickAdd: () => void;
  children: React.ReactNode;
}> = ({ id, label, color, count, readOnly, onQuickAdd, children }) => {
  const { t } = useTranslation('database');
  const { setNodeRef, isOver } = useDroppable({ id });
  return (
    <div
      ref={setNodeRef}
      className={`flex h-full w-72 shrink-0 flex-col rounded-xl border p-2.5 transition-colors ${
        isOver
          ? 'border-[var(--accent)] bg-[var(--accent)]/5'
          : 'border-[var(--border-subtle)] bg-[var(--bg-app)]/70'
      }`}
    >
      <div className="mb-2.5 flex items-center justify-between gap-2 px-1">
        <div className="flex min-w-0 flex-1 items-center gap-2">
          <span
            title={label}
            className={`inline-flex max-w-full min-w-0 items-center rounded-md border px-2 py-0.5 text-xs font-medium ${PILL_COLOR_CLASSES[color]}`}
          >
            <span className="truncate">{label}</span>
          </span>
          <span className="shrink-0 text-xs tabular-nums text-[var(--fg-muted)]">{count}</span>
        </div>
        {!readOnly && (
          <button
            type="button"
            onClick={onQuickAdd}
            title={t('kanban.addRecordInGroup')}
            className="shrink-0 rounded p-1 text-[var(--fg-muted)] hover:bg-[var(--bg-muted)] hover:text-[var(--fg-primary)]"
          >
            <Plus className="h-3.5 w-3.5" />
          </button>
        )}
      </div>
      <div className="sedge-scroll flex flex-1 flex-col gap-2 overflow-y-auto pr-0.5">
        {children}
      </div>
    </div>
  );
};
