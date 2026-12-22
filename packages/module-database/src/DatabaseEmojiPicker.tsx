import React, { useMemo, useRef, useState } from 'react';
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
import {
  ALL_EMOJIS,
  EMOJI_CATEGORIES,
  loadRecentEmojis,
  pushRecentEmoji,
  type EmojiCategoryId,
} from './emoji-catalog';

const CATEGORY_ICONS: Record<EmojiCategoryId, React.ComponentType<{ className?: string }>> = {
  smileys: Smile,
  animals: Cat,
  food: Apple,
  activities: Trophy,
  travel: Car,
  objects: Lightbulb,
  symbols: Hash,
};

export const DatabaseEmojiPicker: React.FC<{
  selectedEmoji: string;
  onSelect: (emoji: string) => void;
  onRemove?: () => void;
}> = ({ selectedEmoji, onSelect, onRemove }) => {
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
    <div className="flex w-[360px] flex-col overflow-hidden rounded-xl select-none">
      {/* 顶部标题栏：表情符号 + 移除 */}
      <div className="flex items-center justify-between px-4 pb-2 pt-3">
        <span className="text-sm font-semibold text-[var(--fg-primary)]">表情符号</span>
        {selectedEmoji && onRemove && (
          <button
            type="button"
            onClick={onRemove}
            className="cursor-pointer rounded-md px-2 py-0.5 text-xs text-[var(--fg-muted)] transition-colors hover:bg-[var(--bg-hover)] hover:text-[var(--fg-primary)]"
          >
            移除
          </button>
        )}
      </div>

      {/* 搜索框 + 随机抽取按钮 */}
      <div className="flex items-center gap-2 px-3.5 pb-2.5">
        <div className="flex h-9 flex-1 items-center gap-2 rounded-xl border border-[var(--border-default)] bg-[var(--bg-surface)] px-3 transition-colors focus-within:border-[var(--accent)] focus-within:ring-2 focus-within:ring-[var(--accent)]/15">
          <Search className="h-4 w-4 shrink-0 text-[var(--fg-muted)]" />
          <input
            type="text"
            value={query}
            onChange={(e) => setQuery(e.target.value)}
            placeholder="搜索"
            autoFocus
            className="min-w-0 flex-1 bg-transparent text-sm text-[var(--fg-primary)] outline-none placeholder:text-[var(--fg-muted)]"
          />
        </div>
        <button
          type="button"
          onClick={handleRandom}
          title="随机选择一个图标"
          className="flex h-9 w-9 shrink-0 cursor-pointer items-center justify-center rounded-xl border border-[var(--border-default)] bg-[var(--bg-surface)] text-[var(--fg-secondary)] transition-colors hover:bg-[var(--bg-hover)] hover:text-[var(--fg-primary)]"
        >
          <Shuffle className="h-4 w-4" />
        </button>
      </div>

      {/* 表情列表滚动区 */}
      <div
        ref={scrollContainerRef}
        className="sedge-scroll relative max-h-[280px] overflow-y-auto px-3 pb-3"
      >
        {normalizedQuery ? (
          filteredItems.length === 0 ? (
            <div className="py-10 text-center text-xs text-[var(--fg-muted)]">
              未找到匹配的表情符号
            </div>
          ) : (
            <div className="grid grid-cols-9 gap-0.5 pt-1">
              {filteredItems.map((item) => (
                <button
                  key={item.emoji}
                  type="button"
                  title={item.keywords.split(' ')[0]}
                  onClick={() => handlePick(item.emoji)}
                  className={`flex h-9 w-9 cursor-pointer items-center justify-center rounded-lg border-0 text-xl leading-none outline-none transition-colors focus:outline-none ${
                    selectedEmoji === item.emoji
                      ? 'bg-[var(--accent-soft)]'
                      : 'hover:bg-[var(--bg-hover)]'
                  }`}
                >
                  {item.emoji}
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
              <div className="mb-1 px-1 text-xs font-medium text-[var(--fg-muted)]">最近</div>
              <div className="grid grid-cols-9 gap-0.5">
                {recent.map((emoji) => (
                  <button
                    key={`recent-${emoji}`}
                    type="button"
                    onClick={() => handlePick(emoji)}
                    className={`flex h-9 w-9 cursor-pointer items-center justify-center rounded-lg border-0 text-xl leading-none outline-none transition-colors focus:outline-none ${
                      selectedEmoji === emoji
                        ? 'bg-[var(--accent-soft)]'
                        : 'hover:bg-[var(--bg-hover)]'
                    }`}
                  >
                    {emoji}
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
                className="mb-3 last:mb-0"
              >
                <div className="mb-1 px-1 text-xs font-medium text-[var(--fg-muted)]">
                  {category.label}
                </div>
                <div className="grid grid-cols-9 gap-0.5">
                  {category.items.map((item) => (
                    <button
                      key={`${category.id}-${item.emoji}`}
                      type="button"
                      title={item.keywords.split(' ')[0]}
                      onClick={() => handlePick(item.emoji)}
                      className={`flex h-9 w-9 cursor-pointer items-center justify-center rounded-lg border-0 text-xl leading-none outline-none transition-colors focus:outline-none ${
                        selectedEmoji === item.emoji
                          ? 'bg-[var(--accent-soft)]'
                          : 'hover:bg-[var(--bg-hover)]'
                      }`}
                    >
                      {item.emoji}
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
          title="最近使用"
          onClick={() => scrollToSection('recent')}
          className={`flex h-8 w-8 cursor-pointer items-center justify-center rounded-lg transition-colors ${
            activeCategory === 'recent'
              ? 'bg-[var(--bg-active)] text-[var(--fg-primary)]'
              : 'text-[var(--fg-muted)] hover:bg-[var(--bg-hover)] hover:text-[var(--fg-primary)]'
          }`}
        >
          <Clock className="h-4 w-4" />
        </button>
        {EMOJI_CATEGORIES.map((cat) => {
          const Icon = CATEGORY_ICONS[cat.id];
          const active = activeCategory === cat.id;
          return (
            <button
              key={cat.id}
              type="button"
              title={cat.label}
              onClick={() => scrollToSection(cat.id)}
              className={`flex h-8 w-8 cursor-pointer items-center justify-center rounded-lg transition-colors ${
                active
                  ? 'bg-[var(--bg-active)] text-[var(--fg-primary)]'
                  : 'text-[var(--fg-muted)] hover:bg-[var(--bg-hover)] hover:text-[var(--fg-primary)]'
              }`}
            >
              <Icon className="h-4 w-4" />
            </button>
          );
        })}
      </div>
    </div>
  );
};
