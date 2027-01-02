import React, { useCallback, useEffect, useLayoutEffect, useMemo, useRef, useState } from 'react';
import { createPortal } from 'react-dom';
import { Check, ChevronDown, Clock, Search, Star, X } from 'lucide-react';
import { useTranslation } from '@sedge/i18n';
import { listSystemFonts } from '../platform/tauri-adapter';

export interface FontPickerPreset {
  id: string;
  label: string;
  stack: string;
}

export interface FontPickerValue {
  presetId: string;
  customFamily?: string;
}

export interface FontPickerProps {
  presets: FontPickerPreset[];
  value: FontPickerValue;
  onChange: (next: FontPickerValue) => void;
  /** 样张类型：中文 / 代码等宽 */
  sampleKind?: 'ui' | 'doc' | 'code';
}

const FONT_PREFS_STORAGE_KEY = 'sedge_font_prefs_v1';
const MAX_RECENT_FONTS = 8;

type FontCategoryId =
  | 'sans-zh'
  | 'serif-zh'
  | 'kaiti-zh'
  | 'mono'
  | 'sans-en'
  | 'serif-en'
  | 'other';

const FONT_CATEGORIES: Array<{ id: FontCategoryId; labelKey: string; shortLabelKey: string }> = [
  { id: 'sans-zh', labelKey: 'settings:fontPicker.categories.sansZh.label', shortLabelKey: 'settings:fontPicker.categories.sansZh.shortLabel' },
  { id: 'serif-zh', labelKey: 'settings:fontPicker.categories.serifZh.label', shortLabelKey: 'settings:fontPicker.categories.serifZh.shortLabel' },
  { id: 'kaiti-zh', labelKey: 'settings:fontPicker.categories.kaitiZh.label', shortLabelKey: 'settings:fontPicker.categories.kaitiZh.shortLabel' },
  { id: 'mono', labelKey: 'settings:fontPicker.categories.mono.label', shortLabelKey: 'settings:fontPicker.categories.mono.shortLabel' },
  { id: 'sans-en', labelKey: 'settings:fontPicker.categories.sansEn.label', shortLabelKey: 'settings:fontPicker.categories.sansEn.shortLabel' },
  { id: 'serif-en', labelKey: 'settings:fontPicker.categories.serifEn.label', shortLabelKey: 'settings:fontPicker.categories.serifEn.shortLabel' },
  { id: 'other', labelKey: 'settings:fontPicker.categories.other.label', shortLabelKey: 'settings:fontPicker.categories.other.shortLabel' },
];

function classifySystemFont(family: string): FontCategoryId {
  const f = family.toLowerCase();

  // 等宽优先判定（避免 "Noto Sans Mono" 被归到黑体）
  if (
    /mono|code|consolas|courier|menlo|monaco|inconsolata|hack|jetbrains|cascadia|fixedsys|terminal|lucide console|anonymous pro|ibm plex mono|roboto mono|ubuntu mono|space mono/.test(
      f,
    )
  ) {
    return 'mono';
  }

  // 楷体 / 手写 / 艺术书法
  if (
    /楷|kaiti|stkaiti|行楷|xingkai|隶书|lisu|wenkai|lxgw|霞鹜|手写|草书|魏碑|颜体|欧体|柳体|script|brush|hand|cursive|comic|freestyle|segoe print|segoe script|lucida handwriting|mistral|pristina|bradley|chiller|edwardian|french script|gabriola|ink free|papyrus|kristen|viner/.test(
      f,
    )
  ) {
    return 'kaiti-zh';
  }

  // 中文宋体 / 仿宋 / 明体
  if (
    /宋|仿宋|明体|明朝|simsun|nsimsun|fangsong|stsong|stfangsong|stzhongsong|songti|mingliu|pmingliu|source han serif|noto serif sc|noto serif tc|noto serif jp|noto serif kr|方正书宋|方正小标宋|方正仿宋|fzsong|fzxbs|fzfs|biaokai|新细明|细明/.test(
      f,
    )
  ) {
    return 'serif-zh';
  }

  // 中文黑体 / 圆体 / 现代无衬线中文字体
  if (
    /[\u4e00-\u9fff]|yahei|microsoft jhenghei|pingfang|source han sans|noto sans sc|noto sans tc|noto sans cjk|harmonyos|misans|alibaba|oppo|vivo|smiley|dengxian|simhei|youyuan|hiragino|heiti|stheiti|stxihei|lanting|yuanti|wenquanyi|sarasa|更纱|得意黑|站酷|zcool|方正兰亭|fzlt|fzhei|jhenghei|ms gothic|meiryo|yu gothic|malgun/.test(
      f,
    )
  ) {
    return 'sans-zh';
  }

  // 常见符号字体归入其他
  if (/symbol|wingding|webding|dingbat|emoji|marlett|hololens|mdl2|fluent icons|segmdl/.test(f)) {
    return 'other';
  }

  // 西文衬线
  if (
    /serif|times|georgia|cambria|garamond|palatino|baskerville|bookman|century|constantia|didot|bodoni|playfair|merriweather|lora|minion|caslon|sylfaen|rockwell|book antiqua|perpetua|calisto|centaur|footlight|goudy|imprint|niagara|poor richard|sitka/.test(
      f,
    )
  ) {
    return 'serif-en';
  }

  // 西文无衬线
  if (
    /sans|segoe|inter|roboto|arial|helvetica|calibri|verdana|tahoma|trebuchet|open sans|lato|montserrat|nunito|poppins|sf pro|gothic|gill|franklin|lucida|bahnschrift|aptos|candara|corbel|ebrima|gadugi|leelawadee|nirmala|yu gothic|avenir|futura|optima|myriad|proxima|work sans|dm sans|plus jakarta|source sans|noto sans|dejavu sans|liberation sans/.test(
      f,
    )
  ) {
    return 'sans-en';
  }

  return 'other';
}

const FALLBACK_SYSTEM_FONTS = [
  'Microsoft YaHei UI',
  'Microsoft YaHei',
  'PingFang SC',
  'Segoe UI',
  'HarmonyOS Sans SC',
  'Noto Sans SC',
  'Source Han Sans SC',
  'Noto Serif SC',
  'Source Han Serif SC',
  'SimSun',
  'SimHei',
  'KaiTi',
  'FangSong',
  'DengXian',
  'LXGW WenKai',
  'Inter',
  'Roboto',
  'Arial',
  'Helvetica Neue',
  'Georgia',
  'Times New Roman',
  'JetBrains Mono',
  'Cascadia Code',
  'Fira Code',
  'Consolas',
  'SF Mono',
  'Source Code Pro',
];

let cachedSystemFonts: string[] | null = null;
let systemFontsPromise: Promise<string[]> | null = null;

async function fetchSystemFontsCached(): Promise<string[]> {
  if (cachedSystemFonts) return cachedSystemFonts;
  if (!systemFontsPromise) {
    systemFontsPromise = listSystemFonts()
      .then((list) => {
        const cleaned = Array.from(
          new Set(list.map((f) => f.trim()).filter((f) => f.length > 0 && !f.startsWith('@'))),
        );
        cachedSystemFonts = cleaned.length > 0 ? cleaned : FALLBACK_SYSTEM_FONTS;
        return cachedSystemFonts;
      })
      .catch(() => {
        cachedSystemFonts = FALLBACK_SYSTEM_FONTS;
        return cachedSystemFonts;
      });
  }
  return systemFontsPromise;
}

interface FontPrefs {
  favorites: string[];
  recent: string[];
}

function loadFontPrefs(): FontPrefs {
  try {
    const raw = window.localStorage.getItem(FONT_PREFS_STORAGE_KEY);
    if (!raw) return { favorites: [], recent: [] };
    const parsed = JSON.parse(raw) as Partial<FontPrefs>;
    return {
      favorites: Array.isArray(parsed.favorites)
        ? parsed.favorites.filter((s): s is string => typeof s === 'string' && s.length > 0)
        : [],
      recent: Array.isArray(parsed.recent)
        ? parsed.recent.filter((s): s is string => typeof s === 'string' && s.length > 0).slice(0, MAX_RECENT_FONTS)
        : [],
    };
  } catch {
    return { favorites: [], recent: [] };
  }
}

function saveFontPrefs(prefs: FontPrefs): void {
  try {
    window.localStorage.setItem(FONT_PREFS_STORAGE_KEY, JSON.stringify(prefs));
  } catch {
    // ignore storage errors
  }
  window.dispatchEvent(new CustomEvent('sedge:font-prefs-changed'));
}

function makeFontKey(kind: 'preset' | 'system', id: string): string {
  return `${kind}:${id}`;
}

function stackForSystemFont(family: string, isCode: boolean): string {
  const escaped = family.replace(/"/g, '\\"');
  return isCode
    ? `"${escaped}", Consolas, monospace`
    : `"${escaped}", system-ui, sans-serif`;
}

interface FontItem {
  key: string;
  kind: 'preset' | 'system';
  id: string;
  label: string;
  stack: string;
}

export function FontPicker({
  presets,
  value,
  onChange,
  sampleKind = 'ui',
}: FontPickerProps) {
  const { t } = useTranslation(['settings']);
  const [open, setOpen] = useState(false);
  const [query, setQuery] = useState('');
  const [categoryFilter, setCategoryFilter] = useState<'all' | FontCategoryId>('all');
  const [systemFonts, setSystemFonts] = useState<string[]>(cachedSystemFonts ?? []);
  const [loadingFonts, setLoadingFonts] = useState(false);
  const [prefs, setPrefs] = useState<FontPrefs>(() => loadFontPrefs());
  const [panelPos, setPanelPos] = useState<{ top: number; left: number; width: number; maxHeight: number }>({
    top: 0,
    left: 0,
    width: 480,
    maxHeight: 440,
  });

  const triggerRef = useRef<HTMLButtonElement | null>(null);
  const panelRef = useRef<HTMLDivElement | null>(null);
  const searchInputRef = useRef<HTMLInputElement | null>(null);

  const isCode = sampleKind === 'code';
  const sampleText = isCode ? 'const x = 123;' : t('settings:fontPicker.sampleText');

  // 同步不同选择器之间的收藏/最近使用状态
  useEffect(() => {
    const sync = () => setPrefs(loadFontPrefs());
    window.addEventListener('sedge:font-prefs-changed', sync);
    return () => window.removeEventListener('sedge:font-prefs-changed', sync);
  }, []);

  const computePanelPos = useCallback(() => {
    const btn = triggerRef.current;
    if (!btn) return null;
    const rect = btn.getBoundingClientRect();
    const vw = window.innerWidth;
    const vh = window.innerHeight;
    const margin = 12;
    const panelWidth = Math.min(480, vw - margin * 2);

    const left = Math.max(margin, Math.min(rect.right - panelWidth, vw - panelWidth - margin));
    const spaceBelow = vh - rect.bottom - margin;
    const spaceAbove = rect.top - margin;

    if (spaceBelow >= 280 || spaceBelow >= spaceAbove) {
      return {
        top: rect.bottom + 6,
        left,
        width: panelWidth,
        maxHeight: Math.min(500, Math.max(240, spaceBelow - 6)),
      };
    }
    const mh = Math.min(500, Math.max(240, spaceAbove - 6));
    return {
      top: Math.max(margin, rect.top - mh - 6),
      left,
      width: panelWidth,
      maxHeight: mh,
    };
  }, []);

  // 打开前同步定位，避免第一帧在左上角闪烁
  useLayoutEffect(() => {
    if (!open) return;
    const pos = computePanelPos();
    if (pos) setPanelPos(pos);
  }, [open, computePanelPos]);

  // 打开面板时加载本机字体并绑定事件
  useEffect(() => {
    if (!open) return;

    if (!cachedSystemFonts) {
      setLoadingFonts(true);
      void fetchSystemFontsCached().then((list) => {
        setSystemFonts(list);
        setLoadingFonts(false);
      });
    } else if (systemFonts.length === 0) {
      setSystemFonts(cachedSystemFonts);
    }

    const updatePosition = () => {
      const pos = computePanelPos();
      if (pos) setPanelPos(pos);
    };

    const raf = window.requestAnimationFrame(() => searchInputRef.current?.focus());

    const onDocDown = (e: MouseEvent) => {
      const target = e.target as Node;
      if (triggerRef.current?.contains(target) || panelRef.current?.contains(target)) return;
      setOpen(false);
    };
    const onKeyDown = (e: KeyboardEvent) => {
      if (e.key === 'Escape') {
        e.preventDefault();
        e.stopPropagation();
        setOpen(false);
        triggerRef.current?.focus();
      }
    };

    document.addEventListener('mousedown', onDocDown);
    window.addEventListener('keydown', onKeyDown, true);
    window.addEventListener('resize', updatePosition);
    window.addEventListener('scroll', updatePosition, true);
    return () => {
      window.cancelAnimationFrame(raf);
      document.removeEventListener('mousedown', onDocDown);
      window.removeEventListener('keydown', onKeyDown, true);
      window.removeEventListener('resize', updatePosition);
      window.removeEventListener('scroll', updatePosition, true);
    };
  }, [open, systemFonts.length, computePanelPos]);

  const activeKey = value.customFamily?.trim()
    ? makeFontKey('system', value.customFamily.trim())
    : makeFontKey('preset', value.presetId);

  const presetItems: FontItem[] = useMemo(
    () =>
      presets.map((p) => ({
        key: makeFontKey('preset', p.id),
        kind: 'preset',
        id: p.id,
        label: p.label,
        stack: p.stack || 'inherit',
      })),
    [presets],
  );

  const systemItems: FontItem[] = useMemo(
    () =>
      systemFonts.map((family) => ({
        key: makeFontKey('system', family),
        kind: 'system',
        id: family,
        label: family,
        stack: stackForSystemFont(family, isCode),
      })),
    [systemFonts, isCode],
  );

  const itemByKey = useMemo(() => {
    const map = new Map<string, FontItem>();
    for (const item of presetItems) map.set(item.key, item);
    for (const item of systemItems) map.set(item.key, item);
    return map;
  }, [presetItems, systemItems]);

  const currentItem: FontItem = useMemo(() => {
    const found = itemByKey.get(activeKey);
    if (found) return found;
    if (value.customFamily?.trim()) {
      const fam = value.customFamily.trim();
      return {
        key: makeFontKey('system', fam),
        kind: 'system',
        id: fam,
        label: fam,
        stack: stackForSystemFont(fam, isCode),
      };
    }
    return presetItems[0]!;
  }, [activeKey, itemByKey, isCode, presetItems, value.customFamily]);

  const needle = query.trim().toLowerCase();

  const matches = (item: FontItem) =>
    !needle ||
    item.label.toLowerCase().includes(needle) ||
    item.id.toLowerCase().includes(needle);

  const favoriteItems = useMemo(
    () =>
      prefs.favorites
        .map((k) => {
          const hit = itemByKey.get(k);
          if (hit) return hit;
          if (k.startsWith('system:')) {
            const fam = k.slice('system:'.length);
            return {
              key: k,
              kind: 'system' as const,
              id: fam,
              label: fam,
              stack: stackForSystemFont(fam, isCode),
            };
          }
          return null;
        })
        .filter((x): x is FontItem => x !== null && matches(x)),
    [prefs.favorites, itemByKey, isCode, needle],
  );

  const favoriteSet = useMemo(() => new Set(prefs.favorites), [prefs.favorites]);

  const recentItems = useMemo(
    () =>
      prefs.recent
        .map((k) => {
          const hit = itemByKey.get(k);
          if (hit) return hit;
          if (k.startsWith('system:')) {
            const fam = k.slice('system:'.length);
            return {
              key: k,
              kind: 'system' as const,
              id: fam,
              label: fam,
              stack: stackForSystemFont(fam, isCode),
            };
          }
          return null;
        })
        .filter((x): x is FontItem => x !== null && matches(x)),
    [prefs.recent, itemByKey, isCode, needle],
  );

  const filteredPresets = useMemo(
    () => (categoryFilter === 'all' ? presetItems.filter(matches) : []),
    [presetItems, needle, categoryFilter],
  );
  const filteredSystem = useMemo(() => systemItems.filter(matches), [systemItems, needle]);

  const groupedSystem = useMemo(() => {
    const groups = new Map<FontCategoryId, FontItem[]>();
    for (const cat of FONT_CATEGORIES) {
      groups.set(cat.id, []);
    }
    for (const item of filteredSystem) {
      const catId = classifySystemFont(item.id);
      groups.get(catId)?.push(item);
    }
    return FONT_CATEGORIES.map((cat) => ({
      ...cat,
      items: groups.get(cat.id) ?? [],
    })).filter((g) => g.items.length > 0);
  }, [filteredSystem]);

  const visibleSystemGroups = useMemo(
    () =>
      categoryFilter === 'all'
        ? groupedSystem
        : groupedSystem.filter((g) => g.id === categoryFilter),
    [groupedSystem, categoryFilter],
  );

  const availableCategoryIds = useMemo(
    () => new Set(groupedSystem.map((g) => g.id)),
    [groupedSystem],
  );

  const handleSelect = (item: FontItem) => {
    const nextRecent = [item.key, ...prefs.recent.filter((k) => k !== item.key)].slice(
      0,
      MAX_RECENT_FONTS,
    );
    const nextPrefs: FontPrefs = { favorites: prefs.favorites, recent: nextRecent };
    setPrefs(nextPrefs);
    saveFontPrefs(nextPrefs);

    if (item.kind === 'preset') {
      onChange({ presetId: item.id, customFamily: '' });
    } else {
      onChange({ presetId: value.presetId, customFamily: item.id });
    }
    setOpen(false);
    setQuery('');
  };

  const toggleFavorite = (e: React.MouseEvent, key: string) => {
    e.preventDefault();
    e.stopPropagation();
    const exists = favoriteSet.has(key);
    const nextFavs = exists
      ? prefs.favorites.filter((k) => k !== key)
      : [key, ...prefs.favorites];
    const nextPrefs: FontPrefs = { favorites: nextFavs, recent: prefs.recent };
    setPrefs(nextPrefs);
    saveFontPrefs(nextPrefs);
  };

  const renderRow = (item: FontItem, sectionPrefix: string) => {
    const isActive = item.key === activeKey;
    const isFav = favoriteSet.has(item.key);
    return (
      <div
        key={`${sectionPrefix}:${item.key}`}
        role="option"
        aria-selected={isActive}
        onClick={() => handleSelect(item)}
        style={{ contentVisibility: 'auto', containIntrinsicSize: '0 40px' }}
        className={`group flex h-[40px] cursor-pointer items-center justify-between gap-3 rounded-lg px-2.5 transition-colors ${
          isActive
            ? 'bg-[var(--accent-soft)] text-[var(--fg-primary)]'
            : 'text-[var(--fg-primary)] hover:bg-[var(--bg-hover)]'
        }`}
      >
        <div className="flex min-w-0 flex-1 items-center gap-2">
          <span className="flex h-3.5 w-3.5 shrink-0 items-center justify-center">
            {isActive && <Check className="h-3.5 w-3.5 text-[var(--accent)]" />}
          </span>
          <span
            className="truncate text-[13.5px]"
            style={{ fontFamily: item.stack === 'inherit' ? undefined : item.stack }}
          >
            {item.label}
          </span>
        </div>

        <div className="flex shrink-0 items-center gap-2">
          <span
            className={`shrink-0 overflow-hidden whitespace-nowrap text-left text-[13px] text-[var(--fg-muted)] ${
              isCode ? 'w-[124px]' : 'w-[156px]'
            }`}
            style={{ fontFamily: item.stack === 'inherit' ? undefined : item.stack }}
          >
            {sampleText}
          </span>
          <button
            type="button"
            title={isFav ? t('settings:fontPicker.unfavorite') : t('settings:fontPicker.favorite')}
            onClick={(e) => toggleFavorite(e, item.key)}
            className={`flex h-5 w-5 shrink-0 items-center justify-center rounded transition-opacity cursor-pointer ${
              isFav
                ? 'opacity-100 text-amber-500'
                : 'opacity-0 text-[var(--fg-muted)] hover:text-amber-500 group-hover:opacity-100'
            }`}
          >
            <Star className={`h-3 w-3 ${isFav ? 'fill-amber-500' : ''}`} />
          </button>
        </div>
      </div>
    );
  };

  const hasAnyResult =
    (categoryFilter === 'all' && (favoriteItems.length > 0 || recentItems.length > 0 || filteredPresets.length > 0)) ||
    visibleSystemGroups.length > 0;

  return (
    <>
      <button
        ref={triggerRef}
        type="button"
        aria-haspopup="listbox"
        aria-expanded={open}
        onClick={() => {
          if (!open) {
            const pos = computePanelPos();
            if (pos) setPanelPos(pos);
          }
          setOpen((prev) => !prev);
        }}
        className="flex h-8 min-w-[176px] max-w-[230px] items-center justify-between gap-2 rounded-lg border border-[var(--border-default)] bg-[var(--bg-surface)] px-2.5 text-[13px] text-[var(--fg-primary)] transition-colors hover:border-[var(--border-strong)] hover:bg-[var(--bg-hover)] cursor-pointer"
      >
        <span
          className="truncate"
          style={{ fontFamily: currentItem.stack === 'inherit' ? undefined : currentItem.stack }}
        >
          {currentItem.label}
        </span>
        <ChevronDown className="h-3.5 w-3.5 shrink-0 text-[var(--fg-muted)]" />
      </button>

      {open &&
        createPortal(
          <div
            ref={panelRef}
            role="listbox"
            aria-label={t('settings:fontPicker.selectFontAria')}
            style={{
              top: `${panelPos.top}px`,
              left: `${panelPos.left}px`,
              width: `${panelPos.width}px`,
              maxHeight: `${panelPos.maxHeight}px`,
            }}
            className="fixed z-[1100] flex flex-col overflow-hidden rounded-xl border border-[var(--border-default)] bg-[var(--bg-elevated)] text-[var(--fg-primary)] shadow-[var(--shadow-xl)]"
          >
            {/* 搜索栏 */}
            <div className="flex shrink-0 items-center gap-2 border-b border-[var(--border-subtle)] px-3.5 py-2.5">
              <Search className="h-3.5 w-3.5 shrink-0 text-[var(--fg-muted)]" />
              <input
                ref={searchInputRef}
                type="text"
                value={query}
                onChange={(e) => setQuery(e.target.value)}
                placeholder={t('settings:fontPicker.searchPlaceholder')}
                className="w-full bg-transparent text-[13px] text-[var(--fg-primary)] placeholder:text-[var(--fg-muted)] outline-none"
              />
              {query && (
                <button
                  type="button"
                  aria-label={t('settings:fontPicker.clearSearch')}
                  onClick={() => {
                    setQuery('');
                    searchInputRef.current?.focus();
                  }}
                  className="flex h-4 w-4 shrink-0 items-center justify-center rounded text-[var(--fg-muted)] hover:text-[var(--fg-primary)] cursor-pointer"
                >
                  <X className="h-3 w-3" />
                </button>
              )}
            </div>

            {/* 分类筛选条 */}
            <div className="sedge-scroll flex shrink-0 items-center gap-1 overflow-x-auto border-b border-[var(--border-subtle)] px-2.5 py-1.5">
              <button
                type="button"
                onClick={() => setCategoryFilter('all')}
                className={`h-6 shrink-0 rounded-md px-2 text-[11.5px] font-medium transition-colors cursor-pointer ${
                  categoryFilter === 'all'
                    ? 'bg-[var(--bg-active)] text-[var(--fg-primary)] font-semibold'
                    : 'text-[var(--fg-secondary)] hover:bg-[var(--bg-hover)] hover:text-[var(--fg-primary)]'
                }`}
              >
                {t('settings:fontPicker.allCategories')}
              </button>
              {FONT_CATEGORIES.filter((c) => availableCategoryIds.has(c.id)).map((cat) => (
                <button
                  key={cat.id}
                  type="button"
                  onClick={() => setCategoryFilter(cat.id)}
                  className={`h-6 shrink-0 rounded-md px-2 text-[11.5px] font-medium transition-colors cursor-pointer ${
                    categoryFilter === cat.id
                      ? 'bg-[var(--bg-active)] text-[var(--fg-primary)] font-semibold'
                      : 'text-[var(--fg-secondary)] hover:bg-[var(--bg-hover)] hover:text-[var(--fg-primary)]'
                  }`}
                >
                  {t(cat.shortLabelKey)}
                </button>
              ))}
            </div>

            {/* 字体列表 */}
            <div className="sedge-scroll flex-1 overflow-y-auto p-1.5">
              {categoryFilter === 'all' && favoriteItems.length > 0 && (
                <div className="mb-2">
                  <div className="flex items-center gap-1 px-2.5 py-1 text-[11px] font-medium text-[var(--fg-muted)]">
                    <Star className="h-3 w-3 fill-amber-500 text-amber-500" />
                    <span>{t('settings:fontPicker.favoritesSection')}</span>
                  </div>
                  {favoriteItems.map((item) => renderRow(item, 'fav'))}
                </div>
              )}

              {categoryFilter === 'all' && recentItems.length > 0 && (
                <div className="mb-2">
                  <div className="flex items-center gap-1 px-2.5 py-1 text-[11px] font-medium text-[var(--fg-muted)]">
                    <Clock className="h-3 w-3" />
                    <span>{t('settings:fontPicker.recentSection')}</span>
                  </div>
                  {recentItems.map((item) => renderRow(item, 'recent'))}
                </div>
              )}

              {filteredPresets.length > 0 && (
                <div className="mb-2">
                  <div className="px-2.5 py-1 text-[11px] font-medium text-[var(--fg-muted)]">
                    {t('settings:fontPicker.presetsSection')}
                  </div>
                  {filteredPresets.map((item) => renderRow(item, 'preset'))}
                </div>
              )}

              {loadingFonts ? (
                <div className="px-2.5 py-6 text-center text-[12px] text-[var(--fg-muted)]">
                  {t('settings:fontPicker.loadingSystemFonts')}
                </div>
              ) : visibleSystemGroups.length > 0 ? (
                visibleSystemGroups.map((group) => (
                  <div key={group.id} className="mb-2 last:mb-0">
                    <div className="flex items-center justify-between px-2.5 py-1 text-[11px] font-medium text-[var(--fg-muted)]">
                      <span>{t(group.labelKey)}</span>
                      <span>{group.items.length}</span>
                    </div>
                    {group.items.map((item) => renderRow(item, `sys-${group.id}`))}
                  </div>
                ))
              ) : !hasAnyResult ? (
                <div className="px-2.5 py-6 text-center text-[12px] text-[var(--fg-muted)]">
                  {t('settings:fontPicker.noMatchingFonts')}
                </div>
              ) : (
                <div className="px-2.5 py-2 text-center text-[12px] text-[var(--fg-muted)]">
                  {t('settings:fontPicker.noMatchingSystemFonts')}
                </div>
              )}
            </div>
          </div>,
          document.body,
        )}
    </>
  );
}
