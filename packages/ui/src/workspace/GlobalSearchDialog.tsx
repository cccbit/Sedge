import React, { useEffect, useRef, useState } from 'react';
import { CornerDownLeft, Loader2, Search, X } from 'lucide-react';
import { useTranslation } from '@sedge/i18n';
import type { ContentKind, SearchResultItem } from '@sedge/shared-types';
import { cn } from '../primitives/cn';
import { Kbd } from '../primitives/Kbd';
import { Dialog, DialogContent } from '../primitives/Overlay';
import { ContentKindIcon } from './ContentKindIcon';

const ALL_KINDS: ContentKind[] = ['document', 'markdown', 'database', 'board', 'mindmap'];

function stripInternalExtension(relativePath: string): string {
  return relativePath.replace(/\.(doc\.json|board\.json|mindmap\.json|table|md)$/i, '');
}

function getParentFolder(relativePath: string): string {
  const cleaned = stripInternalExtension(relativePath).replace(/\\/g, '/');
  const idx = cleaned.lastIndexOf('/');
  return idx > 0 ? cleaned.slice(0, idx) : '';
}

function renderHighlightedText(text: string, query: string): React.ReactNode {
  const trimmed = query.trim();
  if (!trimmed) return text;
  const escaped = trimmed.replace(/[.*+?^${}()|[\]\\]/g, '\\$&');
  try {
    const regex = new RegExp(`(${escaped})`, 'ig');
    const parts = text.split(regex);
    if (parts.length <= 1) return text;
    return parts.map((part, i) =>
      i % 2 === 1 ? (
        <mark
          key={i}
          className="rounded-[3px] bg-[var(--accent-soft)] px-[2px] font-medium text-[var(--accent)]"
        >
          {part}
        </mark>
      ) : (
        part
      )
    );
  } catch {
    return text;
  }
}

export interface GlobalSearchDialogProps {
  readonly open: boolean;
  readonly onOpenChange: (open: boolean) => void;
  readonly onSearch: (keyword: string, kinds: ContentKind[]) => Promise<SearchResultItem[]>;
  readonly onSelectResult: (item: SearchResultItem) => void;
  readonly onQuickCreate?: (kind: ContentKind) => void;
  readonly onRebuildIndex?: () => void;
  readonly documentIcons?: Record<string, string>;
}

export function GlobalSearchDialog({
  open,
  onOpenChange,
  onSearch,
  onSelectResult,
  documentIcons,
}: GlobalSearchDialogProps) {
  const { t } = useTranslation('ui');
  const [keyword, setKeyword] = useState('');
  const [selectedKind, setSelectedKind] = useState<ContentKind | 'all'>('all');
  const [results, setResults] = useState<SearchResultItem[]>([]);
  const [activeIndex, setActiveIndex] = useState(0);
  const [loading, setLoading] = useState(false);
  const inputRef = useRef<HTMLInputElement | null>(null);
  const resultRefs = useRef<Array<HTMLDivElement | null>>([]);

  const isSearching = keyword.trim().length > 0;
  const visibleResults = isSearching ? results : results.slice(0, 20);
  const [searchError, setSearchError] = useState<string | null>(null);
  const onSearchRef = useRef(onSearch);
  onSearchRef.current = onSearch;

  useEffect(() => {
    if (!open || visibleResults.length === 0) return;
    resultRefs.current[activeIndex]?.scrollIntoView({ block: 'nearest' });
  }, [activeIndex, open, visibleResults.length]);

  useEffect(() => {
    if (!open) return;
    const timer = setTimeout(() => {
      inputRef.current?.focus();
    }, 20);
    return () => clearTimeout(timer);
  }, [open]);

  useEffect(() => {
    if (!open) return;
    let cancelled = false;
    setSearchError(null);
    const kinds = selectedKind === 'all' ? [] : [selectedKind];
    const timer = setTimeout(() => {
      if (cancelled) return;
      setLoading(true);
      void onSearchRef
        .current(keyword, kinds)
        .then((items) => {
          if (!cancelled) {
            setResults(items);
            setActiveIndex(0);
            setLoading(false);
          }
        })
        .catch((err) => {
          if (!cancelled) {
            setResults([]);
            setActiveIndex(0);
            setSearchError(
              err instanceof Error ? err.message : t('globalSearch.searchErrorFallback')
            );
            setLoading(false);
          }
        });
    }, 90);
    return () => {
      cancelled = true;
      clearTimeout(timer);
    };
  }, [open, keyword, selectedKind, t]);

  const handleKeyDown = (e: React.KeyboardEvent) => {
    if (e.nativeEvent.isComposing || e.keyCode === 229) return;
    if (e.key === 'ArrowDown') {
      e.preventDefault();
      setActiveIndex((prev) => Math.min(prev + 1, Math.max(0, visibleResults.length - 1)));
    } else if (e.key === 'ArrowUp') {
      e.preventDefault();
      setActiveIndex((prev) => Math.max(prev - 1, 0));
    } else if (e.key === 'Enter' && !loading && visibleResults[activeIndex]) {
      e.preventDefault();
      onSelectResult(visibleResults[activeIndex]!);
      onOpenChange(false);
    }
  };

  return (
    <Dialog open={open} onOpenChange={onOpenChange}>
      <DialogContent
        hideClose
        onKeyDown={handleKeyDown}
        overlayClassName="bg-black/25"
        style={{
          backgroundColor: 'color-mix(in srgb, var(--bg-elevated) 92%, transparent)',
          backdropFilter: 'blur(10px) saturate(130%)',
          WebkitBackdropFilter: 'blur(10px) saturate(130%)',
          borderColor: 'color-mix(in srgb, var(--border-default) 70%, transparent)',
        }}
        className="top-1/2 flex max-h-[calc(100vh-48px)] w-[min(620px,calc(100vw-32px))] max-w-[620px] flex-col overflow-hidden rounded-xl p-0 font-[family-name:var(--font-ui)] shadow-[var(--shadow-xl)]"
      >
        {/* 顶部搜索输入栏 */}
        <div
          style={{
            borderBottomColor: 'color-mix(in srgb, var(--border-subtle) 65%, transparent)',
          }}
          className="flex h-[52px] shrink-0 items-center gap-3 border-b px-4"
        >
          {loading ? (
            <Loader2 className="h-4 w-4 shrink-0 animate-spin text-[var(--accent)]" />
          ) : (
            <Search className="h-4 w-4 shrink-0 text-[var(--sidebar-icon)]" />
          )}
          <input
            ref={inputRef}
            value={keyword}
            onChange={(e) => setKeyword(e.target.value)}
            placeholder={t('globalSearch.placeholder')}
            aria-label={t('globalSearch.placeholder')}
            role="combobox"
            aria-expanded={open}
            aria-controls="sedge-global-search-listbox"
            className="w-full bg-transparent text-[14.5px] leading-none text-[var(--fg-primary)] placeholder:text-[var(--fg-muted)]/75 outline-none"
          />
          <div className="flex shrink-0 items-center gap-1.5">
            {keyword && (
              <button
                type="button"
                aria-label={t('globalSearch.clearSearch')}
                onClick={() => {
                  setKeyword('');
                  inputRef.current?.focus();
                }}
                className="flex h-6 w-6 items-center justify-center rounded-md text-[var(--fg-muted)] transition-colors hover:bg-[var(--bg-hover)] hover:text-[var(--fg-primary)] cursor-pointer"
              >
                <X className="h-3.5 w-3.5" />
              </button>
            )}
            <Kbd>ESC</Kbd>
          </div>
        </div>

        {/* 检索结果列表 */}
        <div
          id="sedge-global-search-listbox"
          role="listbox"
          aria-label={t('globalSearch.resultsAriaLabel')}
          style={{ height: 'clamp(220px, 52vh, 440px)' }}
          className="sedge-scroll min-h-0 shrink overflow-y-auto p-1.5"
        >
          {searchError ? (
            <div className="flex h-full flex-col items-center justify-center gap-1.5 px-4 text-center">
              <p className="text-[13px] font-medium text-[var(--danger)]">
                {t('globalSearch.searchFailed')}
              </p>
              <p className="text-[12px] text-[var(--fg-muted)]">{searchError}</p>
            </div>
          ) : loading && results.length === 0 ? (
            <div className="flex h-full flex-col items-center justify-center gap-2 px-4 text-[12.5px] text-[var(--fg-muted)]">
              <Loader2 className="h-4 w-4 animate-spin opacity-60" />
              <span>{t('globalSearch.searching')}</span>
            </div>
          ) : results.length === 0 ? (
            <div className="flex h-full flex-col items-center justify-center gap-1.5 px-4 text-center">
              <Search className="mb-1 h-5 w-5 text-[var(--fg-muted)]/50" />
              <p className="text-[13px] font-medium text-[var(--fg-secondary)]">
                {keyword.trim()
                  ? t('globalSearch.noMatchForKeyword', { keyword: keyword.trim() })
                  : t('globalSearch.noDocuments')}
              </p>
              {keyword.trim() && (
                <p className="text-[12px] text-[var(--fg-muted)]">
                  {t('globalSearch.tryDifferentKeyword')}
                </p>
              )}
            </div>
          ) : (
            <div className={cn('space-y-0.5 transition-opacity', loading && 'opacity-60')}>
              <div className="flex items-center justify-between px-2.5 pb-1 pt-1.5 text-[11px] font-medium text-[var(--fg-muted)]">
                <span>
                  {isSearching ? t('globalSearch.sectionResults') : t('globalSearch.sectionRecent')}
                </span>
                {isSearching && (
                  <span className="tabular-nums opacity-80">
                    {t('globalSearch.resultCount', { count: visibleResults.length })}
                  </span>
                )}
              </div>
              {visibleResults.map((item, idx) => {
                const active = idx === activeIndex;
                const folder = getParentFolder(item.relativePath);
                return (
                  <div
                    key={item.relativePath}
                    ref={(el) => {
                      resultRefs.current[idx] = el;
                    }}
                    role="option"
                    aria-selected={active}
                    onMouseEnter={() => setActiveIndex(idx)}
                    onClick={() => {
                      onSelectResult(item);
                      onOpenChange(false);
                    }}
                    className={cn(
                      'group flex cursor-pointer flex-col gap-0.5 rounded-lg px-2.5 py-2 transition-colors',
                      active
                        ? 'bg-[var(--bg-active)]'
                        : 'hover:bg-[var(--bg-hover)]/70'
                    )}
                  >
                    <div className="flex items-center justify-between gap-2.5">
                      <div className="flex min-w-0 items-center gap-2">
                        {documentIcons?.[item.relativePath] ? (
                          <span className="inline-flex h-4 w-4 shrink-0 items-center justify-center text-[13px] leading-none">
                            {documentIcons[item.relativePath]}
                          </span>
                        ) : (
                          <ContentKindIcon
                            kind={item.contentKind}
                            className="h-4 w-4 shrink-0 text-[var(--sidebar-icon)]"
                          />
                        )}
                        <span className="truncate text-[13.5px] font-medium text-[var(--fg-primary)]">
                          {renderHighlightedText(item.title, keyword)}
                        </span>
                        {isSearching && folder && (
                          <span className="truncate text-[11.5px] text-[var(--fg-muted)]">
                            {folder}
                          </span>
                        )}
                      </div>
                      <div className="flex shrink-0 items-center gap-1.5">
                        <span className="inline-flex h-5 items-center rounded bg-[var(--bg-muted)]/60 px-1.5 text-[11px] text-[var(--fg-muted)]">
                          {t(`contentKinds.short.${item.contentKind}`)}
                        </span>
                        {active && (
                          <CornerDownLeft className="h-3.5 w-3.5 text-[var(--fg-muted)]" />
                        )}
                      </div>
                    </div>
                    {isSearching ? (
                      item.snippet && (
                        <p className="line-clamp-1 pl-6 text-[12px] leading-snug text-[var(--fg-secondary)]">
                          {renderHighlightedText(item.snippet, keyword)}
                        </p>
                      )
                    ) : (
                      folder && (
                        <p className="truncate pl-6 text-[11.5px] leading-snug text-[var(--fg-muted)]">
                          {folder}
                        </p>
                      )
                    )}
                    {item.tags.length > 0 && (
                      <div className="flex flex-wrap gap-1 pl-6 pt-0.5">
                        {item.tags.slice(0, 5).map((tag) => (
                          <span
                            key={tag}
                            className="rounded bg-[var(--accent-soft)] px-1.5 py-0.5 text-[10.5px] leading-none text-[var(--accent)]"
                          >
                            #{tag}
                          </span>
                        ))}
                      </div>
                    )}
                  </div>
                );
              })}
            </div>
          )}
        </div>

        {/* 底部筛选项与键盘提示 */}
        <div
          style={{
            borderTopColor: 'color-mix(in srgb, var(--border-subtle) 65%, transparent)',
          }}
          className="flex flex-wrap shrink-0 items-center justify-between gap-2 border-t px-3 py-2 text-[11px] text-[var(--fg-muted)]"
        >
          <div className="flex flex-wrap items-center gap-1">
            <button
              type="button"
              onClick={() => {
                setSelectedKind('all');
                inputRef.current?.focus();
              }}
              className={cn(
                'inline-flex h-6 items-center rounded-md px-2 text-[11.5px] transition-colors cursor-pointer',
                selectedKind === 'all'
                  ? 'bg-[var(--bg-surface)] font-medium text-[var(--fg-primary)] shadow-[var(--shadow-xs)]'
                  : 'text-[var(--fg-secondary)] hover:bg-[var(--bg-hover)]/70 hover:text-[var(--fg-primary)]'
              )}
            >
              {t('globalSearch.filterAll')}
            </button>
            {ALL_KINDS.map((kind) => (
              <button
                key={kind}
                type="button"
                onClick={() => {
                  setSelectedKind(kind);
                  inputRef.current?.focus();
                }}
                className={cn(
                  'inline-flex h-6 items-center gap-1 rounded-md px-2 text-[11.5px] transition-colors cursor-pointer',
                  selectedKind === kind
                    ? 'bg-[var(--bg-surface)] font-medium text-[var(--fg-primary)] shadow-[var(--shadow-xs)]'
                    : 'text-[var(--fg-secondary)] hover:bg-[var(--bg-hover)]/70 hover:text-[var(--fg-primary)]'
                )}
              >
                <ContentKindIcon
                  kind={kind}
                  className="h-3 w-3 shrink-0 text-[var(--sidebar-icon)]"
                />
                {t(`contentKinds.short.${kind}`)}
              </button>
            ))}
          </div>
          <div className="hidden shrink-0 items-center gap-2 sm:flex">
            <span className="inline-flex items-center gap-1">
              <Kbd>↑</Kbd>
              <Kbd>↓</Kbd>
              <span>{t('globalSearch.kbdSelect')}</span>
            </span>
            <span className="inline-flex items-center gap-1">
              <Kbd>↵</Kbd>
              <span>{t('globalSearch.kbdOpen')}</span>
            </span>
          </div>
        </div>
      </DialogContent>
    </Dialog>
  );
}
