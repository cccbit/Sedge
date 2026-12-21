import React, { useEffect, useRef, useState } from 'react';
import { RefreshCw, Search, Sparkles } from 'lucide-react';
import {
  CONTENT_KIND_META,
  type ContentKind,
  type SearchResultItem,
} from '@sedge/shared-types';
import { cn } from '../primitives/cn';
import { Dialog, DialogContent } from '../primitives/Overlay';
import { Badge } from '../primitives/Input';
import { ContentKindIcon } from './ContentKindIcon';

const ALL_KINDS: ContentKind[] = ['document', 'markdown', 'database', 'canvas', 'mindmap'];

export interface GlobalSearchDialogProps {
  readonly open: boolean;
  readonly onOpenChange: (open: boolean) => void;
  readonly onSearch: (keyword: string, kinds: ContentKind[]) => Promise<SearchResultItem[]>;
  readonly onSelectResult: (item: SearchResultItem) => void;
  readonly onQuickCreate: (kind: ContentKind) => void;
  readonly onRebuildIndex: () => void;
}

export function GlobalSearchDialog({
  open,
  onOpenChange,
  onSearch,
  onSelectResult,
  onQuickCreate,
  onRebuildIndex,
}: GlobalSearchDialogProps) {
  const [keyword, setKeyword] = useState('');
  const [selectedKind, setSelectedKind] = useState<ContentKind | 'all'>('all');
  const [results, setResults] = useState<SearchResultItem[]>([]);
  const [activeIndex, setActiveIndex] = useState(0);
  const [loading, setLoading] = useState(false);
  const inputRef = useRef<HTMLInputElement | null>(null);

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
    setLoading(true);
    const kinds = selectedKind === 'all' ? [] : [selectedKind];
    const timer = setTimeout(() => {
      void onSearch(keyword, kinds)
        .then((items) => {
          if (!cancelled) {
            setResults(items);
            setActiveIndex(0);
            setLoading(false);
          }
        })
        .catch(() => {
          if (!cancelled) {
            setResults([]);
            setActiveIndex(0);
            setLoading(false);
          }
        });
    }, 90);
    return () => {
      cancelled = true;
      clearTimeout(timer);
    };
  }, [open, keyword, selectedKind, onSearch]);

  const handleKeyDown = (e: React.KeyboardEvent) => {
    if (e.key === 'ArrowDown') {
      e.preventDefault();
      setActiveIndex((prev) => Math.min(prev + 1, Math.max(0, results.length - 1)));
    } else if (e.key === 'ArrowUp') {
      e.preventDefault();
      setActiveIndex((prev) => Math.max(prev - 1, 0));
    } else if (e.key === 'Enter' && results[activeIndex]) {
      e.preventDefault();
      onSelectResult(results[activeIndex]!);
      onOpenChange(false);
    }
  };

  return (
    <Dialog open={open} onOpenChange={onOpenChange}>
      <DialogContent
        hideClose
        className="max-w-2xl overflow-hidden p-0 top-[42%]"
      >
        <div
          className="flex items-center gap-2.5 border-b border-[var(--border-subtle)] px-4 py-3"
          onKeyDown={handleKeyDown}
        >
          <Search className="h-4 w-4 shrink-0 text-[var(--fg-muted)]" />
          <input
            ref={inputRef}
            value={keyword}
            onChange={(e) => setKeyword(e.target.value)}
            placeholder="搜索标题、正文（支持中文单/双字词）、标签或跳转文档…"
            className="w-full bg-transparent text-sm text-[var(--fg-primary)] placeholder:text-[var(--fg-muted)] outline-none"
          />
          <kbd className="rounded border border-[var(--border-default)] bg-[var(--bg-muted)] px-1.5 py-0.5 text-[10px] font-medium text-[var(--fg-muted)]">
            ESC
          </kbd>
        </div>

        {/* 分类过滤胶囊条 */}
        <div className="flex items-center justify-between gap-2 border-b border-[var(--border-subtle)] bg-[var(--bg-app)]/60 px-3.5 py-2">
          <div className="flex flex-wrap items-center gap-1">
            <button
              type="button"
              onClick={() => setSelectedKind('all')}
              className={cn(
                'rounded-md px-2 py-0.5 text-xs transition-colors cursor-pointer',
                selectedKind === 'all'
                  ? 'bg-[var(--bg-surface)] text-[var(--fg-primary)] font-medium shadow-[var(--shadow-xs)]'
                  : 'text-[var(--fg-secondary)] hover:bg-[var(--bg-hover)]'
              )}
            >
              全部
            </button>
            {ALL_KINDS.map((kind) => (
              <button
                key={kind}
                type="button"
                onClick={() => setSelectedKind(kind)}
                className={cn(
                  'inline-flex items-center gap-1 rounded-md px-2 py-0.5 text-xs transition-colors cursor-pointer',
                  selectedKind === kind
                    ? 'bg-[var(--bg-surface)] text-[var(--fg-primary)] font-medium shadow-[var(--shadow-xs)]'
                    : 'text-[var(--fg-secondary)] hover:bg-[var(--bg-hover)]'
                )}
              >
                <ContentKindIcon kind={kind} className="h-3 w-3" />
                {CONTENT_KIND_META[kind].shortLabel}
              </button>
            ))}
          </div>

          <button
            type="button"
            onClick={() => {
              onRebuildIndex();
            }}
            className="inline-flex items-center gap-1 rounded px-1.5 py-0.5 text-[11px] text-[var(--fg-muted)] hover:bg-[var(--bg-hover)] hover:text-[var(--fg-primary)] cursor-pointer"
          >
            <RefreshCw className="h-3 w-3" />
            重建索引
          </button>
        </div>

        {/* 检索结果列表 */}
        <div className="sedge-scroll max-h-[360px] overflow-y-auto p-2">
          {loading ? (
            <div className="px-3 py-8 text-center text-xs text-[var(--fg-muted)]">
              正在检索本地 SQLite 中文混合分词索引…
            </div>
          ) : results.length === 0 ? (
            <div className="px-3 py-8 text-center text-xs text-[var(--fg-muted)]">
              未找到匹配「{keyword}」的内容。可尝试更换关键词或点击下方快速新建。
            </div>
          ) : (
            <div className="space-y-0.5">
              {results.map((item, idx) => (
                <div
                  key={item.relativePath}
                  onMouseEnter={() => setActiveIndex(idx)}
                  onClick={() => {
                    onSelectResult(item);
                    onOpenChange(false);
                  }}
                  className={cn(
                    'flex cursor-pointer flex-col gap-1 rounded-lg px-3 py-2 transition-colors',
                    idx === activeIndex
                      ? 'bg-[var(--bg-active)]'
                      : 'hover:bg-[var(--bg-hover)]'
                  )}
                >
                  <div className="flex items-center justify-between gap-2">
                    <div className="flex min-w-0 items-center gap-2">
                      <ContentKindIcon kind={item.contentKind} className="h-3.5 w-3.5" />
                      <span className="truncate text-[0.8125rem] font-medium text-[var(--fg-primary)]">
                        {item.title}
                      </span>
                      <span className="truncate text-[11px] text-[var(--fg-muted)]">
                        {item.relativePath}
                      </span>
                    </div>
                    <Badge>{CONTENT_KIND_META[item.contentKind].shortLabel}</Badge>
                  </div>
                  {item.snippet && (
                    <p className="line-clamp-1 pl-5 text-xs text-[var(--fg-secondary)]">
                      {item.snippet}
                    </p>
                  )}
                  {item.tags.length > 0 && (
                    <div className="flex flex-wrap gap-1 pl-5">
                      {item.tags.slice(0, 5).map((tag) => (
                        <span
                          key={tag}
                          className="rounded bg-[var(--accent-soft)] px-1.5 py-0.5 text-[10px] text-[var(--accent)]"
                        >
                          #{tag}
                        </span>
                      ))}
                    </div>
                  )}
                </div>
              ))}
            </div>
          )}
        </div>

        {/* 快捷新建命令条 */}
        <div className="flex items-center justify-between border-t border-[var(--border-subtle)] bg-[var(--bg-app)]/70 px-3.5 py-2 text-[11.5px] text-[var(--fg-muted)]">
          <div className="flex items-center gap-1.5">
            <Sparkles className="h-3.5 w-3.5 text-[var(--accent)]" />
            <span>快捷新建：</span>
            {ALL_KINDS.map((kind) => (
              <button
                key={kind}
                type="button"
                onClick={() => {
                  onQuickCreate(kind);
                  onOpenChange(false);
                }}
                className="rounded px-1.5 py-0.5 text-[var(--fg-secondary)] hover:bg-[var(--bg-hover)] hover:text-[var(--fg-primary)] cursor-pointer"
              >
                +{CONTENT_KIND_META[kind].shortLabel}
              </button>
            ))}
          </div>
          <span>↑↓ 导航 · Enter 打开</span>
        </div>
      </DialogContent>
    </Dialog>
  );
}
