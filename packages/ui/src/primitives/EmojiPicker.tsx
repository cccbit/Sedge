import React, { useEffect, useMemo, useRef, useState } from 'react';
import {
  Apple,
  Car,
  Cat,
  Clock,
  Hash,
  Lightbulb,
  Search,
  Shuffle,
  Smile,
  Trophy,
} from 'lucide-react';
import { useTranslation } from '@sedge/i18n';
import { cn } from './cn';
import {
  ALL_EMOJIS,
  EMOJI_CATEGORIES,
  FLUENT_EMOJI_BASE,
  FLUENT_EMOJI_MAP,
  loadRecentEmojis,
  pushRecentEmoji,
  type EmojiCategoryId,
} from './emoji-catalog';

const CATEGORY_ICONS: Record<
  EmojiCategoryId,
  React.ComponentType<{ className?: string; strokeWidth?: number }>
> = {
  smileys: Smile,
  animals: Cat,
  food: Apple,
  activities: Trophy,
  travel: Car,
  objects: Lightbulb,
  symbols: Hash,
};

function readGlobalEmojiStyle(): 'fluent' | 'system' {
  if (typeof document === 'undefined') return 'fluent';
  return document.documentElement.dataset.emojiStyle === 'system' ? 'system' : 'fluent';
}

export function useResolvedEmojiStyle(explicit?: 'fluent' | 'system'): 'fluent' | 'system' {
  const [globalStyle, setGlobalStyle] = useState<'fluent' | 'system'>(readGlobalEmojiStyle);

  useEffect(() => {
    if (explicit) return;
    const onChange = (e: Event) => {
      const detail = (e as CustomEvent<'fluent' | 'system'>).detail;
      setGlobalStyle(detail === 'system' ? 'system' : readGlobalEmojiStyle());
    };
    window.addEventListener('sedge:emoji-style-changed', onChange);
    return () => window.removeEventListener('sedge:emoji-style-changed', onChange);
  }, [explicit]);

  return explicit ?? globalStyle;
}

export function EmojiView({
  emoji,
  styleMode,
  size = 36,
}: {
  readonly emoji: string;
  readonly styleMode?: 'fluent' | 'system';
  readonly size?: number;
}) {
  const resolvedStyle = useResolvedEmojiStyle(styleMode);
  const [imgFailed, setImgFailed] = useState(false);

  useEffect(() => {
    setImgFailed(false);
  }, [emoji, resolvedStyle]);

  const fluentPath = FLUENT_EMOJI_MAP[emoji];
  if (resolvedStyle === 'fluent' && fluentPath && !imgFailed) {
    return (
      <img
        src={`${FLUENT_EMOJI_BASE}/${fluentPath}`}
        alt={emoji}
        width={size}
        height={size}
        draggable={false}
        loading="lazy"
        onError={() => setImgFailed(true)}
        className="inline-block border-0 object-contain shadow-none ring-0 outline-none select-none"
        style={{ width: size, height: size, border: 'none', boxShadow: 'none' }}
      />
    );
  }
  return (
    <span
      className="inline-flex items-center justify-center leading-none select-none"
      style={{ fontSize: Math.round(size * 0.84), width: size, height: size }}
    >
      {emoji}
    </span>
  );
}

/** 向下兼容富文本模块原有命名 */
export const DocEmojiView = EmojiView;

export interface EmojiPickerProps {
  readonly selectedEmoji: string;
  readonly styleMode?: 'fluent' | 'system';
  readonly onSelect: (emoji: string) => void;
  readonly onRemove?: () => void;
  /** 为 true 时自带绝对定位浮层外壳（用于页头图标下直接挂载）；默认 false 供 Popover / AnchoredPopover 内嵌使用 */
  readonly floating?: boolean;
  readonly className?: string;
}

/**
 * 全局统一表情符号选择器（合并文档与数据库双份实现，自动跟随「设置 -> 外观 -> 表情风格」）
 */
export function EmojiPicker({
  selectedEmoji,
  styleMode,
  onSelect,
  onRemove,
  floating = false,
  className,
}: EmojiPickerProps) {
  const { t } = useTranslation('ui');
  const resolvedStyle = useResolvedEmojiStyle(styleMode);
  const [query, setQuery] = useState('');
  const [recent, setRecent] = useState<string[]>(() => loadRecentEmojis());
  const [activeCategory, setActiveCategory] = useState<string>('recent');
  const scrollContainerRef = useRef<HTMLDivElement | null>(null);
  const sectionRefs = useRef<Record<string, HTMLDivElement | null>>({});

  const normalizedQuery = query.trim().toLowerCase();

  const filteredItems = useMemo(() => {
    if (!normalizedQuery) return [];
    return ALL_EMOJIS.filter(
      (item) =>
        item.emoji.includes(normalizedQuery) ||
        item.keywords.toLowerCase().includes(normalizedQuery)
    );
  }, [normalizedQuery]);

  const handlePick = (emoji: string) => {
    setRecent(pushRecentEmoji(emoji));
    onSelect(emoji);
  };

  const handleRandom = () => {
    const picked = ALL_EMOJIS[Math.floor(Math.random() * ALL_EMOJIS.length)];
    if (picked) handlePick(picked.emoji);
  };

  const scrollToSection = (id: string) => {
    setActiveCategory(id);
    setQuery('');
    requestAnimationFrame(() => {
      const target = sectionRefs.current[id];
      const scroller = scrollContainerRef.current;
      if (target && scroller) {
        scroller.scrollTo({ top: target.offsetTop - 6, behavior: 'smooth' });
      }
    });
  };

  return (
    <div
      className={cn(
        'flex w-[360px] flex-col overflow-hidden font-[family-name:var(--font-ui)] select-none',
        floating
          ? 'absolute left-0 top-full z-[var(--z-floating)] mt-1.5 rounded-[var(--radius-xl)] border border-[var(--border-default)] bg-[var(--bg-elevated)] shadow-[var(--shadow-xl)]'
          : 'rounded-[var(--radius-lg)]',
        className
      )}
    >
      {/* 顶部标题栏：表情符号 + 移除 */}
      <div className="flex items-center justify-between gap-2 px-4 pb-2 pt-3">
        <span className="min-w-0 truncate text-[length:var(--text-base)] font-semibold text-[var(--fg-primary)]">
          {t('emojiPicker.title')}
        </span>
        {selectedEmoji && onRemove && (
          <button
            type="button"
            onClick={onRemove}
            className="shrink-0 cursor-pointer rounded-[var(--radius-sm)] px-2 py-0.5 text-[length:var(--text-xs)] text-[var(--fg-muted)] transition-colors duration-[var(--duration-fast)] hover:bg-[var(--bg-hover)] hover:text-[var(--fg-primary)]"
          >
            {t('emojiPicker.remove')}
          </button>
        )}
      </div>

      {/* 搜索框 + 随机抽取按钮 */}
      <div className="flex items-center gap-2 px-3.5 pb-2.5">
        <div className="flex h-9 flex-1 items-center gap-2 rounded-[var(--radius-md)] border border-[var(--border-default)] bg-[var(--bg-surface)] px-3 transition-colors duration-[var(--duration-fast)] focus-within:border-[var(--accent)] focus-within:ring-2 focus-within:ring-[var(--accent-soft)]">
          <Search className="h-4 w-4 shrink-0 text-[var(--fg-muted)]" strokeWidth={1.75} />
          <input
            type="text"
            value={query}
            onChange={(e) => setQuery(e.target.value)}
            placeholder={t('emojiPicker.searchPlaceholder')}
            autoFocus
            className="min-w-0 flex-1 bg-transparent text-[length:var(--text-sm)] text-[var(--fg-primary)] placeholder:text-[var(--fg-muted)] outline-none"
          />
        </div>
        <button
          type="button"
          onClick={handleRandom}
          aria-label={t('emojiPicker.random')}
          title={t('emojiPicker.random')}
          className="flex h-9 w-9 shrink-0 cursor-pointer items-center justify-center rounded-[var(--radius-md)] border border-[var(--border-default)] bg-[var(--bg-surface)] text-[var(--fg-secondary)] transition-colors duration-[var(--duration-fast)] hover:bg-[var(--bg-hover)] hover:text-[var(--fg-primary)] active:bg-[var(--bg-active)]"
        >
          <Shuffle className="h-4 w-4" strokeWidth={1.75} />
        </button>
      </div>

      {/* 表情列表滚动区 */}
      <div
        ref={scrollContainerRef}
        className="sedge-scroll relative max-h-[280px] overflow-y-auto px-3 pb-3"
      >
        {normalizedQuery ? (
          filteredItems.length === 0 ? (
            <div className="py-10 text-center text-[length:var(--text-xs)] text-[var(--fg-muted)]">
              {t('emojiPicker.noResults')}
            </div>
          ) : (
            <div className="grid grid-cols-9 gap-0.5 pt-1">
              {filteredItems.map((item) => (
                <button
                  key={item.emoji}
                  type="button"
                  title={item.keywords.split(' ')[0]}
                  onClick={() => handlePick(item.emoji)}
                  className={cn(
                    'flex h-9 w-9 cursor-pointer items-center justify-center rounded-[var(--radius-md)] border-0 outline-none transition-colors duration-[var(--duration-fast)] focus-visible:ring-2 focus-visible:ring-[var(--accent)]',
                    selectedEmoji === item.emoji
                      ? 'bg-[var(--accent-soft)]'
                      : 'hover:bg-[var(--bg-hover)]'
                  )}
                >
                  <EmojiView emoji={item.emoji} styleMode={resolvedStyle} size={24} />
                </button>
              ))}
            </div>
          )
        ) : (
          <>
            {/* 最近使用 */}
            <div
              ref={(el) => {
                sectionRefs.current.recent = el;
              }}
              className="mb-2.5"
            >
              <div className="mb-1 px-1 text-[length:var(--text-xs)] font-medium text-[var(--fg-muted)]">
                {t('emojiPicker.recent')}
              </div>
              <div className="grid grid-cols-9 gap-0.5">
                {recent.map((emoji) => (
                  <button
                    key={`recent-${emoji}`}
                    type="button"
                    onClick={() => handlePick(emoji)}
                    className={cn(
                      'flex h-9 w-9 cursor-pointer items-center justify-center rounded-[var(--radius-md)] border-0 outline-none transition-colors duration-[var(--duration-fast)] focus-visible:ring-2 focus-visible:ring-[var(--accent)]',
                      selectedEmoji === emoji
                        ? 'bg-[var(--accent-soft)]'
                        : 'hover:bg-[var(--bg-hover)]'
                    )}
                  >
                    <EmojiView emoji={emoji} styleMode={resolvedStyle} size={24} />
                  </button>
                ))}
              </div>
            </div>

            {/* 全部分类 */}
            {EMOJI_CATEGORIES.map((category) => (
              <div
                key={category.id}
                ref={(el) => {
                  sectionRefs.current[category.id] = el;
                }}
                style={{ contentVisibility: 'auto', containIntrinsicSize: 'auto 180px' }}
                className="mb-3 last:mb-0"
              >
                <div className="mb-1 px-1 text-[length:var(--text-xs)] font-medium text-[var(--fg-muted)]">
                  {t(`emojiPicker.categories.${category.id}`)}
                </div>
                <div className="grid grid-cols-9 gap-0.5">
                  {category.items.map((item) => (
                    <button
                      key={`${category.id}-${item.emoji}`}
                      type="button"
                      title={item.keywords.split(' ')[0]}
                      onClick={() => handlePick(item.emoji)}
                      className={cn(
                        'flex h-9 w-9 cursor-pointer items-center justify-center rounded-[var(--radius-md)] border-0 outline-none transition-colors duration-[var(--duration-fast)] focus-visible:ring-2 focus-visible:ring-[var(--accent)]',
                        selectedEmoji === item.emoji
                          ? 'bg-[var(--accent-soft)]'
                          : 'hover:bg-[var(--bg-hover)]'
                      )}
                    >
                      <EmojiView emoji={item.emoji} styleMode={resolvedStyle} size={24} />
                    </button>
                  ))}
                </div>
              </div>
            ))}
          </>
        )}
      </div>

      {/* 底部 8 分类快速切换栏 */}
      <div className="flex items-center justify-between border-t border-[var(--border-subtle)] bg-[var(--bg-surface)]/80 px-2.5 py-1.5">
        <button
          type="button"
          aria-label={t('emojiPicker.recentLabel')}
          title={t('emojiPicker.recentLabel')}
          onClick={() => scrollToSection('recent')}
          className={cn(
            'flex h-8 w-8 cursor-pointer items-center justify-center rounded-[var(--radius-md)] transition-colors duration-[var(--duration-fast)]',
            activeCategory === 'recent'
              ? 'bg-[var(--bg-active)] text-[var(--fg-primary)]'
              : 'text-[var(--fg-muted)] hover:bg-[var(--bg-hover)] hover:text-[var(--fg-primary)]'
          )}
        >
          <Clock className="h-4 w-4" strokeWidth={1.75} />
        </button>
        {EMOJI_CATEGORIES.map((cat) => {
          const Icon = CATEGORY_ICONS[cat.id];
          const active = activeCategory === cat.id;
          const catLabel = t(`emojiPicker.categories.${cat.id}`);
          return (
            <button
              key={cat.id}
              type="button"
              aria-label={catLabel}
              title={catLabel}
              onClick={() => scrollToSection(cat.id)}
              className={cn(
                'flex h-8 w-8 cursor-pointer items-center justify-center rounded-[var(--radius-md)] transition-colors duration-[var(--duration-fast)]',
                active
                  ? 'bg-[var(--bg-active)] text-[var(--fg-primary)]'
                  : 'text-[var(--fg-muted)] hover:bg-[var(--bg-hover)] hover:text-[var(--fg-primary)]'
              )}
            >
              <Icon className="h-4 w-4" strokeWidth={1.75} />
            </button>
          );
        })}
      </div>
    </div>
  );
}
