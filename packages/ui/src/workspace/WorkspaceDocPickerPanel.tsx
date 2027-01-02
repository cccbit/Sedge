import React, { useEffect, useMemo, useState } from 'react';
import { Check, Search } from 'lucide-react';
import { inferContentKindFromPath } from '@sedge/core';
import { useTranslation } from '@sedge/i18n';
import {
  CONTENT_KIND_META,
  type ContentKind,
} from '@sedge/shared-types';
import { cn } from '../primitives/cn';
import { ContentKindIcon } from './ContentKindIcon';

export interface WorkspaceDocPickerItem {
  readonly relativePath: string;
  readonly title: string;
  readonly contentKind?: ContentKind | string;
  readonly updatedAtMs?: number;
}

export interface WorkspaceDocPickerPanelProps {
  readonly items: readonly WorkspaceDocPickerItem[];
  /** 排除当前文档自身 */
  readonly excludePath?: string;
  /** 已选中的文档路径集合（多选场景显示勾选标记，如数据库关联文档列） */
  readonly selectedPaths?: readonly string[];
  /** 未输入搜索词时默认展示最近修改的条数，默认 10 */
  readonly maxRecent?: number;
  readonly query?: string;
  readonly onQueryChange?: (next: string) => void;
  readonly inputRef?: React.RefObject<HTMLInputElement | null>;
  readonly autoFocus?: boolean;
  readonly placeholder?: string;
  readonly emptyText?: string;
  readonly noMatchText?: string;
  readonly onSelect: (item: WorkspaceDocPickerItem) => void;
  readonly onEscape?: () => void;
  readonly className?: string;
  readonly listClassName?: string;
}

const VALID_KINDS = new Set<ContentKind>([
  'markdown',
  'document',
  'database',
  'board',
  'mindmap',
]);

function resolveContentKind(item: WorkspaceDocPickerItem): ContentKind {
  if (item.contentKind && VALID_KINDS.has(item.contentKind as ContentKind)) {
    return item.contentKind as ContentKind;
  }
  return inferContentKindFromPath(item.relativePath) ?? 'document';
}

function getParentFolderPath(relativePath: string): string {
  const normalized = relativePath.replace(/\\/g, '/');
  const idx = normalized.lastIndexOf('/');
  return idx > 0 ? normalized.slice(0, idx) : '';
}

/**
 * 统一的工作空间文档选择面板（用于富文档「嵌入文档」、白板「嵌入文档」、数据库「关联文档」）。
 * 默认按最近修改时间展示前 10 篇，支持按标题/路径/类型多词搜索。
 */
export function WorkspaceDocPickerPanel({
  items,
  excludePath,
  selectedPaths,
  maxRecent = 10,
  query: controlledQuery,
  onQueryChange,
  inputRef,
  autoFocus = false,
  placeholder,
  emptyText,
  noMatchText,
  onSelect,
  onEscape,
  className,
  listClassName,
}: WorkspaceDocPickerPanelProps) {
  const { t } = useTranslation('ui');
  const resolvedPlaceholder = placeholder ?? t('docPicker.placeholder');
  const resolvedEmptyText = emptyText ?? t('docPicker.empty');
  const resolvedNoMatchText = noMatchText ?? t('docPicker.noMatch');
  const [innerQuery, setInnerQuery] = useState('');
  const query = controlledQuery !== undefined ? controlledQuery : innerQuery;
  const setQuery = (next: string) => {
    if (controlledQuery === undefined) {
      setInnerQuery(next);
    }
    onQueryChange?.(next);
  };

  const selectedSet = useMemo(
    () => (selectedPaths && selectedPaths.length > 0 ? new Set(selectedPaths) : null),
    [selectedPaths]
  );

  const sortedItems = useMemo(() => {
    const base = excludePath
      ? items.filter((item) => item.relativePath !== excludePath)
      : items.slice();
    return base.sort((a, b) => (b.updatedAtMs ?? 0) - (a.updatedAtMs ?? 0));
  }, [items, excludePath]);

  const filteredItems = useMemo(() => {
    const kw = query.trim().toLowerCase();
    if (!kw) return sortedItems.slice(0, maxRecent);
    const tokens = kw.split(/\s+/).filter(Boolean);
    return sortedItems.filter((item) => {
      const kind = resolveContentKind(item);
      const meta = CONTENT_KIND_META[kind];
      const haystack = [
        item.title,
        item.relativePath,
        meta?.label ?? '',
        meta?.shortLabel ?? '',
        t(`contentKinds.label.${kind}`),
        t(`contentKinds.short.${kind}`),
      ]
        .join(' ')
        .toLowerCase();
      return tokens.every((tkn) => haystack.includes(tkn));
    });
  }, [sortedItems, query, maxRecent, t]);

  const [activeIndex, setActiveIndex] = useState(0);
  useEffect(() => {
    setActiveIndex(0);
  }, [query, filteredItems.length]);

  return (
    <div
      className={cn(
        'flex flex-col overflow-hidden bg-[var(--bg-elevated)] font-[family-name:var(--font-ui)] text-[var(--fg-primary)]',
        className
      )}
    >
      <div className="flex items-center gap-2 border-b border-[var(--border-subtle)] px-3 py-2">
        <Search className="h-3.5 w-3.5 shrink-0 text-[var(--sidebar-icon)]" />
        <input
          ref={inputRef}
          type="text"
          autoFocus={autoFocus}
          value={query}
          onChange={(e) => setQuery(e.target.value)}
          onKeyDown={(e) => {
            e.stopPropagation();
            if (e.nativeEvent.isComposing || e.keyCode === 229) return;
            if (e.key === 'Escape') {
              if (query) {
                setQuery('');
              } else {
                onEscape?.();
              }
            } else if (e.key === 'ArrowDown') {
              e.preventDefault();
              setActiveIndex((prev) => Math.min(prev + 1, Math.max(0, filteredItems.length - 1)));
            } else if (e.key === 'ArrowUp') {
              e.preventDefault();
              setActiveIndex((prev) => Math.max(prev - 1, 0));
            } else if (e.key === 'Enter' && filteredItems[activeIndex]) {
              e.preventDefault();
              onSelect(filteredItems[activeIndex]!);
            }
          }}
          placeholder={resolvedPlaceholder}
          className="selectable-text min-w-0 flex-1 bg-transparent text-xs text-[var(--fg-primary)] outline-none placeholder:text-[var(--fg-muted)]"
        />
      </div>

      <div className={cn('sedge-scroll max-h-64 space-y-0.5 overflow-y-auto p-1.5', listClassName)}>
        {filteredItems.length === 0 ? (
          <div className="py-5 text-center text-xs text-[var(--fg-muted)]">
            {sortedItems.length > 0 ? resolvedNoMatchText : resolvedEmptyText}
          </div>
        ) : (
          filteredItems.map((item) => {
            const kind = resolveContentKind(item);
            const folderPath = getParentFolderPath(item.relativePath);
            const isSelected = selectedSet?.has(item.relativePath) ?? false;
            return (
              <button
                key={item.relativePath}
                type="button"
                onClick={() => onSelect(item)}
                className="flex w-full items-center gap-2.5 rounded-lg px-2.5 py-1.5 text-left transition-colors hover:bg-[var(--bg-hover)] cursor-pointer"
              >
                <ContentKindIcon
                  kind={kind}
                  className="h-4 w-4 shrink-0 text-[var(--sidebar-icon)]"
                />
                <div className="min-w-0 flex-1">
                  <div
                    title={item.title}
                    className="truncate text-xs font-medium text-[var(--fg-primary)]"
                  >
                    {item.title}
                  </div>
                  {folderPath ? (
                    <div
                      title={folderPath}
                      className="truncate text-[10.5px] text-[var(--fg-muted)]"
                    >
                      {folderPath}
                    </div>
                  ) : null}
                </div>
                <span className="shrink-0 rounded bg-[var(--bg-hover)] px-1.5 py-0.5 text-[10px] text-[var(--fg-muted)]">
                  {t(`contentKinds.short.${kind}`)}
                </span>
                {isSelected && (
                  <Check className="h-3.5 w-3.5 shrink-0 text-[var(--accent)]" />
                )}
              </button>
            );
          })
        )}
      </div>
    </div>
  );
}
