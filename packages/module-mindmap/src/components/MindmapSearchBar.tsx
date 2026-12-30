import React, { useEffect, useRef } from 'react';
import { ChevronDown, ChevronUp, Replace, X } from 'lucide-react';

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
  const inputRef = useRef<HTMLInputElement | null>(null);

  useEffect(() => {
    inputRef.current?.focus();
    inputRef.current?.select();
  }, []);

  return (
    <div className="absolute top-3 right-3 z-30 w-76 rounded-xl border border-[var(--border-subtle)] bg-[var(--bg-elevated)] p-2.5 text-xs shadow-[var(--shadow-lg)]">
      <div className="flex items-center gap-1.5">
        <input
          ref={inputRef}
          value={query}
          placeholder="搜索节点文本、备注或标签…"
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
          title="上一个 (Shift+Enter)"
          className="rounded p-1 text-[var(--fg-secondary)] hover:bg-[var(--bg-muted)] disabled:opacity-35"
        >
          <ChevronUp className="h-3.5 w-3.5" />
        </button>
        <button
          type="button"
          disabled={matchCount === 0}
          onClick={onNext}
          title="下一个 (Enter)"
          className="rounded p-1 text-[var(--fg-secondary)] hover:bg-[var(--bg-muted)] disabled:opacity-35"
        >
          <ChevronDown className="h-3.5 w-3.5" />
        </button>
        <button
          type="button"
          onClick={onClose}
          title="关闭 (Esc)"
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
            placeholder="替换为…"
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
            className="shrink-0 rounded-md bg-[var(--bg-muted)] px-2 py-1 text-[11px] text-[var(--fg-primary)] hover:bg-[var(--accent)] hover:text-[var(--accent-fg)] disabled:opacity-35"
          >
            替换
          </button>
          <button
            type="button"
            disabled={matchCount === 0 || !query}
            onClick={onReplaceAll}
            className="shrink-0 rounded-md bg-[var(--bg-muted)] px-2 py-1 text-[11px] text-[var(--fg-primary)] hover:bg-[var(--accent)] hover:text-[var(--accent-fg)] disabled:opacity-35"
          >
            全部
          </button>
        </div>
      )}
    </div>
  );
};
