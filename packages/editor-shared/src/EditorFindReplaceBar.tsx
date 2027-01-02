import React from 'react';
import { useTranslation } from '@sedge/i18n';
import {
  CaseSensitive,
  ChevronDown,
  ChevronRight,
  ChevronUp,
  Search,
  X,
} from 'lucide-react';

export interface EditorFindReplaceBarProps {
  readonly open: boolean;
  readonly embedded?: boolean;
  readonly readOnly?: boolean;
  readonly showReplaceRow: boolean;
  readonly onToggleReplaceRow: () => void;
  readonly findQuery: string;
  readonly onFindQueryChange: (value: string) => void;
  readonly replaceQuery: string;
  readonly onReplaceQueryChange: (value: string) => void;
  readonly caseSensitive: boolean;
  readonly onToggleCaseSensitive: () => void;
  readonly matchCount: number;
  readonly activeMatchIndex: number;
  readonly onPrevMatch: () => void;
  readonly onNextMatch: () => void;
  readonly onReplaceCurrent: () => void;
  readonly onReplaceAll: () => void;
  readonly onClose: () => void;
  readonly inputRef?: React.RefObject<HTMLInputElement | null>;
}

/**
 * 富文档与 Markdown 共享的页内查找与替换浮层
 */
export const EditorFindReplaceBar: React.FC<EditorFindReplaceBarProps> = ({
  open,
  embedded = false,
  readOnly = false,
  showReplaceRow,
  onToggleReplaceRow,
  findQuery,
  onFindQueryChange,
  replaceQuery,
  onReplaceQueryChange,
  caseSensitive,
  onToggleCaseSensitive,
  matchCount,
  activeMatchIndex,
  onPrevMatch,
  onNextMatch,
  onReplaceCurrent,
  onReplaceAll,
  onClose,
  inputRef,
}) => {
  const { t } = useTranslation('editor');
  if (!open) return null;

  return (
    <div
      role="dialog"
      aria-label={t('findReplace.dialogLabel')}
      onKeyDown={(e) => {
        if (e.key === 'Escape') {
          e.stopPropagation();
          onClose();
        }
      }}
      className={`absolute right-6 z-40 w-[388px] max-w-[calc(100vw-2rem)] rounded-[10px] border border-[var(--border-default)] bg-[var(--bg-elevated)]/95 p-2 font-[family-name:var(--font-ui)] shadow-[var(--shadow-lg)] backdrop-blur-md ${
        embedded ? 'top-3' : 'top-[52px]'
      }`}
    >
      <div className="flex items-center gap-1.5">
        <button
          type="button"
          aria-label={showReplaceRow ? t('findReplace.collapseReplace') : t('findReplace.expandReplace')}
          title={showReplaceRow ? t('findReplace.collapseReplace') : t('findReplace.expandReplace')}
          onClick={onToggleReplaceRow}
          className="flex h-[30px] w-6 shrink-0 items-center justify-center rounded-md text-[var(--fg-muted)] transition-colors hover:bg-[var(--bg-hover)] hover:text-[var(--fg-primary)] cursor-pointer"
        >
          {showReplaceRow ? (
            <ChevronDown className="h-3.5 w-3.5" />
          ) : (
            <ChevronRight className="h-3.5 w-3.5" />
          )}
        </button>
        <div className="relative flex min-w-0 flex-1 items-center">
          <Search className="pointer-events-none absolute left-2.5 h-3.5 w-3.5 text-[var(--sidebar-icon)]" />
          <input
            ref={inputRef}
            type="text"
            value={findQuery}
            onChange={(e) => onFindQueryChange(e.target.value)}
            onKeyDown={(e) => {
              if (e.nativeEvent.isComposing || e.keyCode === 229) return;
              if (e.key === 'Enter') {
                e.preventDefault();
                if (e.shiftKey) {
                  onPrevMatch();
                } else {
                  onNextMatch();
                }
              }
            }}
            placeholder={t('findReplace.findPlaceholder')}
            className="h-[30px] w-full min-w-0 rounded-md border border-[var(--border-default)] bg-[var(--bg-surface)] pl-8 pr-[72px] text-[13px] leading-none text-[var(--fg-primary)] placeholder:text-[var(--fg-muted)]/75 outline-none transition-all focus:border-[var(--accent)] focus:ring-2 focus:ring-[var(--accent)]/15"
          />
          <div className="absolute right-1 flex items-center gap-1">
            {findQuery && (
              <span
                className={`pointer-events-none select-none px-1 text-[11px] font-medium tabular-nums leading-none ${
                  matchCount === 0 ? 'text-[var(--danger)]' : 'text-[var(--fg-muted)]'
                }`}
              >
                {matchCount > 0 ? `${activeMatchIndex + 1}/${matchCount}` : '0/0'}
              </span>
            )}
            <button
              type="button"
              aria-label={t('findReplace.caseSensitive')}
              aria-pressed={caseSensitive}
              title={t('findReplace.caseSensitive')}
              onClick={onToggleCaseSensitive}
              className={`flex h-5 w-5 shrink-0 items-center justify-center rounded transition-colors cursor-pointer ${
                caseSensitive
                  ? 'bg-[var(--accent-soft)] text-[var(--accent)]'
                  : 'text-[var(--fg-muted)] hover:bg-[var(--bg-hover)] hover:text-[var(--fg-primary)]'
              }`}
            >
              <CaseSensitive className="h-3.5 w-3.5" />
            </button>
          </div>
        </div>
        <div className="flex shrink-0 items-center gap-0.5 border-l border-[var(--border-subtle)] pl-1">
          <button
            type="button"
            aria-label={t('findReplace.previousMatch')}
            title={t('findReplace.previousMatchTitle')}
            disabled={matchCount === 0}
            onClick={onPrevMatch}
            className="flex h-7 w-7 items-center justify-center rounded-md text-[var(--fg-muted)] transition-colors hover:bg-[var(--bg-hover)] hover:text-[var(--fg-primary)] disabled:cursor-not-allowed disabled:opacity-35 disabled:hover:bg-transparent cursor-pointer"
          >
            <ChevronUp className="h-3.5 w-3.5" />
          </button>
          <button
            type="button"
            aria-label={t('findReplace.nextMatch')}
            title={t('findReplace.nextMatchTitle')}
            disabled={matchCount === 0}
            onClick={onNextMatch}
            className="flex h-7 w-7 items-center justify-center rounded-md text-[var(--fg-muted)] transition-colors hover:bg-[var(--bg-hover)] hover:text-[var(--fg-primary)] disabled:cursor-not-allowed disabled:opacity-35 disabled:hover:bg-transparent cursor-pointer"
          >
            <ChevronDown className="h-3.5 w-3.5" />
          </button>
          <button
            type="button"
            aria-label={t('findReplace.closeLabel')}
            title={t('findReplace.closeTitle')}
            onClick={onClose}
            className="flex h-7 w-7 items-center justify-center rounded-md text-[var(--fg-muted)] transition-colors hover:bg-[var(--bg-hover)] hover:text-[var(--fg-primary)] cursor-pointer"
          >
            <X className="h-3.5 w-3.5" />
          </button>
        </div>
      </div>
      {showReplaceRow && (
        <div className="mt-1.5 flex items-center gap-1.5 pl-[30px]">
          <input
            type="text"
            value={replaceQuery}
            disabled={readOnly}
            onChange={(e) => onReplaceQueryChange(e.target.value)}
            onKeyDown={(e) => {
              if (e.nativeEvent.isComposing || e.keyCode === 229) return;
              if (e.key === 'Enter') {
                e.preventDefault();
                onReplaceCurrent();
              }
            }}
            placeholder={
              readOnly
                ? t('findReplace.replaceLockedPlaceholder')
                : t('findReplace.replacePlaceholder')
            }
            className="h-[30px] min-w-0 flex-1 rounded-md border border-[var(--border-default)] bg-[var(--bg-surface)] px-2.5 text-[13px] leading-none text-[var(--fg-primary)] placeholder:text-[var(--fg-muted)]/75 outline-none transition-all focus:border-[var(--accent)] focus:ring-2 focus:ring-[var(--accent)]/15 disabled:cursor-not-allowed disabled:opacity-50"
          />
          <button
            type="button"
            disabled={readOnly || matchCount === 0}
            onClick={onReplaceCurrent}
            className="h-[30px] shrink-0 whitespace-nowrap rounded-md border border-[var(--border-default)] bg-[var(--bg-surface)] px-2.5 text-[12px] font-medium text-[var(--fg-primary)] transition-colors hover:bg-[var(--bg-hover)] disabled:cursor-not-allowed disabled:opacity-40 disabled:hover:bg-[var(--bg-surface)] cursor-pointer"
          >
            {t('findReplace.replace')}
          </button>
          <button
            type="button"
            disabled={readOnly || matchCount === 0}
            onClick={onReplaceAll}
            className="h-[30px] shrink-0 whitespace-nowrap rounded-md border border-[var(--border-default)] bg-[var(--bg-surface)] px-2.5 text-[12px] font-medium text-[var(--fg-primary)] transition-colors hover:border-[var(--accent)]/40 hover:bg-[var(--accent-soft)] hover:text-[var(--accent)] disabled:cursor-not-allowed disabled:opacity-40 disabled:hover:border-[var(--border-default)] disabled:hover:bg-[var(--bg-surface)] disabled:hover:text-[var(--fg-primary)] cursor-pointer"
          >
            {t('findReplace.replaceAll')}
          </button>
        </div>
      )}
    </div>
  );
};
