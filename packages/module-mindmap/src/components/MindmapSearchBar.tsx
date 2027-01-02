import React, { useEffect, useRef } from 'react';
import { ChevronDown, ChevronUp, Replace, X } from 'lucide-react';
import { useTranslation } from '@sedge/i18n';

export interface MindmapSearchBarProps {
  readonly query: string;
  readonly replaceText: string;
  readonly matchCount: number;
  readonly currentIndex: number;
  readonly readOnly: boolean;
  readonly onQueryChange: (q: string) => void;
  readonly onReplaceTextChange: (r: string) => void;
  readonly onPrev: () => void;
  readonly onNext: () => void;
  readonly onReplaceCurrent: () => void;
  readonly onReplaceAll: () => void;
  readonly onClose: () => void;
}

export const MindmapSearchBar: React.FC<MindmapSearchBarProps> = ({
  query,
  replaceText,
  matchCount,
  currentIndex,
  readOnly,
  onQueryChange,
  onReplaceTextChange,
  onPrev,
  onNext,
  onReplaceCurrent,
  onReplaceAll,
  onClose,
}) => {
  const { t } = useTranslation('mindmap');
  const inputRef = useRef<HTMLInputElement | null>(null);

  useEffect(() => {
    inputRef.current?.focus();
    inputRef.current?.select();
  }, []);

  return (
    <div className="absolute top-3 right-3 z-30 w-80 max-w-[calc(100%-24px)] rounded-xl border border-[var(--border-subtle)] bg-[var(--bg-elevated)] p-2.5 text-xs shadow-[var(--shadow-lg)]">
      <div className="flex items-center gap-1.5">
        <input
          ref={inputRef}
          value={query}
          placeholder={t('search.placeholder')}
          onChange={(e) => onQueryChange(e.target.value)}
          onKeyDown={(e) => {
            e.stopPropagation();
            if (e.key === 'Escape') onClose();
            else if (e.key === 'Enter') {
              e.preventDefault();
              if (e.shiftKey) onPrev();
              else onNext();
            }
          }}
          className="selectable-text min-w-0 flex-1 rounded-lg border border-[var(--border-subtle)] bg-[var(--bg-app)] px-2.5 py-1.5 text-xs text-[var(--fg-primary)] outline-none focus:border-[var(--accent)]"
        />
        <span className="shrink-0 text-[11px] text-[var(--fg-muted)] tabular-nums">
          {matchCount > 0 ? `${currentIndex + 1}/${matchCount}` : '0/0'}
        </span>
        <button
          type="button"
          disabled={matchCount === 0}
          onClick={onPrev}
          title={t('search.prev')}
          className="rounded p-1 text-[var(--fg-secondary)] hover:bg-[var(--bg-muted)] disabled:opacity-35"
        >
          <ChevronUp className="h-3.5 w-3.5" />
        </button>
        <button
          type="button"
          disabled={matchCount === 0}
          onClick={onNext}
          title={t('search.next')}
          className="rounded p-1 text-[var(--fg-secondary)] hover:bg-[var(--bg-muted)] disabled:opacity-35"
        >
          <ChevronDown className="h-3.5 w-3.5" />
        </button>
        <button
          type="button"
          onClick={onClose}
          title={t('search.close')}
          className="rounded p-1 text-[var(--fg-muted)] hover:bg-[var(--bg-muted)]"
        >
          <X className="h-3.5 w-3.5" />
        </button>
      </div>

      {!readOnly && (
        <div className="mt-2 flex items-center gap-1.5">
          <Replace className="h-3.5 w-3.5 shrink-0 text-[var(--fg-muted)]" />
          <input
            value={replaceText}
            placeholder={t('search.replacePlaceholder')}
            onChange={(e) => onReplaceTextChange(e.target.value)}
            onKeyDown={(e) => {
              e.stopPropagation();
              if (e.key === 'Escape') onClose();
            }}
            className="selectable-text min-w-0 flex-1 rounded-lg border border-[var(--border-subtle)] bg-[var(--bg-app)] px-2.5 py-1 text-xs text-[var(--fg-primary)] outline-none focus:border-[var(--accent)]"
          />
          <button
            type="button"
            disabled={matchCount === 0 || !query}
            onClick={onReplaceCurrent}
            className="shrink-0 whitespace-nowrap rounded-md bg-[var(--bg-muted)] px-2 py-1 text-[11px] text-[var(--fg-primary)] hover:bg-[var(--accent)] hover:text-[var(--accent-fg)] disabled:opacity-35"
          >
            {t('search.replace')}
          </button>
          <button
            type="button"
            disabled={matchCount === 0 || !query}
            onClick={onReplaceAll}
            className="shrink-0 whitespace-nowrap rounded-md bg-[var(--bg-muted)] px-2 py-1 text-[11px] text-[var(--fg-primary)] hover:bg-[var(--accent)] hover:text-[var(--accent-fg)] disabled:opacity-35"
          >
            {t('search.replaceAll')}
          </button>
        </div>
      )}
    </div>
  );
};
