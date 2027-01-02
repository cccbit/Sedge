import React, { useEffect } from 'react';
import {
  ChevronDown,
  ChevronUp,
  Copy,
  Maximize2,
  PanelRight,
  Trash2,
  X,
} from 'lucide-react';
import { formatDate, useTranslation } from '@sedge/i18n';
import { DatabaseCell, type DatabaseTableMeta } from './DatabaseCells';
import { ColumnTypeIcon } from './DatabasePopover';
import type { DatabaseColumn, DatabaseRecord } from './types';

export interface DatabaseDetailViewProps {
  readonly record: DatabaseRecord;
  readonly columns: readonly DatabaseColumn[];
  readonly titleColumn: DatabaseColumn;
  readonly meta: DatabaseTableMeta;
  readonly readOnly: boolean;
  readonly peekMode: 'side' | 'center';
  readonly onChangePeekMode: (mode: 'side' | 'center') => void;
  readonly onClose: () => void;
  readonly onPrev: (() => void) | null;
  readonly onNext: (() => void) | null;
  readonly onDuplicate: () => void;
  readonly onDelete: () => void;
  readonly onNoteChange: (note: string) => void;
}

function formatTimestamp(ms?: number): string {
  if (!ms) return '—';
  try {
    return (
      formatDate(ms, {
        year: 'numeric',
        month: '2-digit',
        day: '2-digit',
        hour: '2-digit',
        minute: '2-digit',
      }) || '—'
    );
  } catch {
    return '—';
  }
}

export const DatabaseDetailView: React.FC<DatabaseDetailViewProps> = ({
  record,
  columns,
  titleColumn,
  meta,
  readOnly,
  peekMode,
  onChangePeekMode,
  onClose,
  onPrev,
  onNext,
  onDuplicate,
  onDelete,
  onNoteChange,
}) => {
  const { t } = useTranslation('database');
  useEffect(() => {
    const onKeyDown = (e: KeyboardEvent) => {
      if (e.key === 'Escape') {
        onClose();
      }
    };
    window.addEventListener('keydown', onKeyDown);
    return () => window.removeEventListener('keydown', onKeyDown);
  }, [onClose]);

  const titleValue =
    typeof record.values[titleColumn.id] === 'string'
      ? (record.values[titleColumn.id] as string)
      : '';
  const propertyColumns = columns.filter((c) => c.id !== titleColumn.id);

  const panelContent = (
    <div
      onClick={(e) => e.stopPropagation()}
      className={
        peekMode === 'center'
          ? 'flex max-h-[85vh] w-full max-w-2xl flex-col overflow-hidden rounded-2xl border border-[var(--border-default)] bg-[var(--bg-elevated)] shadow-2xl'
          : 'flex h-full w-[440px] max-w-full flex-col border-l border-[var(--border-subtle)] bg-[var(--bg-elevated)] shadow-2xl'
      }
    >
      {/* 顶部控制栏 */}
      <div className="flex items-center justify-between border-b border-[var(--border-subtle)] px-4 py-2.5">
        <div className="flex items-center gap-0.5">
          <button
            type="button"
            disabled={!onPrev}
            onClick={() => onPrev?.()}
            title={t('detail.prevRecord')}
            className="rounded-md p-1 text-[var(--sidebar-icon)] hover:bg-[var(--bg-hover)] disabled:opacity-30"
          >
            <ChevronUp className="h-4 w-4" />
          </button>
          <button
            type="button"
            disabled={!onNext}
            onClick={() => onNext?.()}
            title={t('detail.nextRecord')}
            className="rounded-md p-1 text-[var(--sidebar-icon)] hover:bg-[var(--bg-hover)] disabled:opacity-30"
          >
            <ChevronDown className="h-4 w-4" />
          </button>
          <div className="mx-1.5 h-3.5 w-px bg-[var(--border-subtle)]" />
          <button
            type="button"
            onClick={() => onChangePeekMode(peekMode === 'side' ? 'center' : 'side')}
            title={peekMode === 'side' ? t('detail.switchToCenter') : t('detail.switchToSide')}
            className="rounded-md p-1 text-[var(--sidebar-icon)] hover:bg-[var(--bg-hover)]"
          >
            {peekMode === 'side' ? (
              <Maximize2 className="h-3.5 w-3.5" />
            ) : (
              <PanelRight className="h-3.5 w-3.5" />
            )}
          </button>
        </div>

        <div className="flex items-center gap-1">
          {!readOnly && (
            <>
              <button
                type="button"
                onClick={onDuplicate}
                title={t('detail.duplicateRecord')}
                className="rounded-md p-1 text-[var(--sidebar-icon)] hover:bg-[var(--bg-hover)]"
              >
                <Copy className="h-3.5 w-3.5" />
              </button>
              <button
                type="button"
                onClick={onDelete}
                title={t('detail.deleteRecord')}
                className="rounded-md p-1 text-red-500 hover:bg-red-500/10"
              >
                <Trash2 className="h-3.5 w-3.5" />
              </button>
            </>
          )}
          <button
            type="button"
            onClick={onClose}
            title={t('detail.closeWithEsc')}
            className="rounded-md p-1 text-[var(--sidebar-icon)] hover:bg-[var(--bg-hover)]"
          >
            <X className="h-4 w-4" />
          </button>
        </div>
      </div>

      {/* 内容区：大标题 + 属性表 + 正文备注 + 元信息 */}
      <div className="sedge-scroll flex-1 overflow-y-auto px-6 py-5">
        <input
          type="text"
          disabled={readOnly}
          value={titleValue}
          onChange={(e) => meta.onCellChange(record.id, titleColumn.id, e.target.value)}
          placeholder={t('defaults.untitledRecord')}
          className="selectable-text w-full bg-transparent text-xl font-bold tracking-tight text-[var(--fg-primary)] outline-none placeholder:text-[var(--fg-muted)]"
        />

        {propertyColumns.length > 0 && (
          <div className="mt-4 space-y-1.5 border-b border-[var(--border-subtle)] pb-4 text-xs">
            {propertyColumns.map((col) => (
              <div key={col.id} className="flex items-start gap-3">
                <div
                  title={col.name}
                  className="flex w-28 shrink-0 items-center gap-1.5 pt-1.5 text-[11.5px] text-[var(--fg-muted)]"
                >
                  <ColumnTypeIcon
                    type={col.type}
                    className="h-3.5 w-3.5 shrink-0 text-[var(--sidebar-icon)]"
                  />
                  <span className="truncate">{col.name}</span>
                </div>
                <div className="min-w-0 flex-1 rounded-md px-1 py-0.5 hover:bg-[var(--bg-hover)]/60">
                  <DatabaseCell record={record} col={col} meta={meta} inDrawer />
                </div>
              </div>
            ))}
          </div>
        )}

        <div className="mt-4">
          <div className="mb-1.5 text-[11.5px] font-medium text-[var(--fg-muted)]">
            {t('detail.notesLabel')}
          </div>
          <textarea
            disabled={readOnly}
            value={record.note ?? ''}
            onChange={(e) => onNoteChange(e.target.value)}
            placeholder={t('detail.notesPlaceholder')}
            rows={8}
            className="selectable-text min-h-[160px] w-full resize-y rounded-lg border border-transparent bg-[var(--bg-app)]/50 p-3 text-[13px] leading-relaxed text-[var(--fg-primary)] outline-none transition-colors placeholder:text-[var(--fg-muted)]/60 hover:border-[var(--border-subtle)] focus:border-[var(--accent)] focus:bg-[var(--bg-surface)]"
          />
        </div>

        <div className="mt-4 flex flex-wrap items-center justify-between gap-2 border-t border-[var(--border-subtle)] pt-3 text-[11px] text-[var(--fg-muted)]">
          <span>{t('detail.createdAt', { time: formatTimestamp(record.createdAt) })}</span>
          <span>{t('detail.updatedAt', { time: formatTimestamp(record.updatedAt) })}</span>
        </div>
      </div>
    </div>
  );

  if (peekMode === 'center') {
    return (
      <div
        onClick={onClose}
        className="fixed inset-0 z-50 flex items-center justify-center bg-black/25 p-6"
      >
        {panelContent}
      </div>
    );
  }

  return (
    <>
      <div onClick={onClose} className="absolute inset-0 z-20" />
      <div className="absolute top-0 right-0 z-30 h-full max-w-full">{panelContent}</div>
    </>
  );
};
