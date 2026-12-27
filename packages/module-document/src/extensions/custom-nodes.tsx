import React, { useContext, useEffect, useMemo, useRef, useState } from 'react';
import { Extension, InputRule, Node, mergeAttributes } from '@tiptap/core';
import { Plugin, PluginKey, TextSelection } from '@tiptap/pm/state';
import {
  NodeViewContent,
  NodeViewWrapper,
  ReactNodeViewRenderer,
  type NodeViewProps,
} from '@tiptap/react';
import katex from 'katex';
import DOMPurify from 'dompurify';
import {
  AlertTriangle,
  AppWindow,
  Check,
  ChevronDown,
  ChevronRight,
  Copy,
  CreditCard,
  ExternalLink,
  FileText,
  Flame,
  GitFork,
  Info,
  Lightbulb,
  MessageSquareText,
  Palette,
  Pencil,
  RefreshCw,
  Shapes,
  Sparkles,
  Sigma,
  Trash2,
} from 'lucide-react';
import { inferContentKindFromPath } from '@sedge/core';
import { CONTENT_KIND_META, type ContentKind } from '@sedge/shared-types';
import { DocEmojiView, EmojiPickerPopover } from '../EmojiPickerPopover';
import { TEXT_COLORS } from '../color-picker-panel';
import {
  LINK_RULE_HINT,
  LinkMenuIcon,
  normalizeLinkHref,
  openExternalUrl,
} from '../LinkHoverToolbar';
import { RichDocColorSchemeContext } from './context';
export { RichDocColorSchemeContext };
export {
  SedgeImageNode,
  SedgeVideoNode,
  SedgeFileNode,
  SedgeFileInlineNode,
  type SedgeImageNodeOptions,
  type SedgeVideoNodeOptions,
  type SedgeFileNodeOptions,
} from './media-nodes';
export {
  SedgeCodeBlockNode,
  type SedgeCodeBlockOptions,
} from './code-block-node';
export {
  ColumnsNode,
  ColumnNode,
  ColumnPickerPopover,
  createColumnsContent,
  type ColumnPickerPopoverProps,
} from './columns-node';
export {
  CountdownNode,
  COUNTDOWN_COLORS,
  type CountdownColorId,
  type CountdownMode,
} from './countdown-node';
export { HtmlPreviewNode } from './html-preview-node';
const BLOCK_ID_TYPES = [
  'paragraph',
  'heading',
  'bulletList',
  'orderedList',
  'taskList',
  'blockquote',
  'callout',
  'highlightBlock',
  'detailsBlock',
  'codeBlock',
  'mathBlock',
  'displayMathBlock',
  'frontmatterBlock',
  'rawMarkdownBlock',
  'countdownBlock',
  'htmlPreviewBlock',
  'sedgeImage',
  'sedgeVideo',
  'sedgeFile',
  'columns',
  'documentEmbed',
  'databaseEmbed',
  'actionButton',
  'table',
  'horizontalRule',
];

function createBlockId(): string {
  return `blk_${Math.random().toString(36).slice(2, 10)}`;
}

/**
 * 稳定块级唯一标识扩展（纯 MIT 自研实现，不依赖任何闭源扩展）
 */
export const UniqueBlockId = Extension.create({
  name: 'uniqueBlockId',

  addGlobalAttributes() {
    return [
      {
        types: BLOCK_ID_TYPES,
        attributes: {
          blockId: {
            default: null,
            parseHTML: (element) => element.getAttribute('data-block-id'),
            renderHTML: (attributes) => {
              if (!attributes.blockId) return {};
              return { 'data-block-id': attributes.blockId };
            },
          },
        },
      },
    ];
  },

  addProseMirrorPlugins() {
    return [
      new Plugin({
        key: new PluginKey('sedgeUniqueBlockId'),
        appendTransaction(transactions, _oldState, newState) {
          if (!transactions.some((tr) => tr.docChanged)) return null;
          const isInternal = transactions.every(
            (tr) => Boolean(tr.getMeta('preventUpdate') || tr.getMeta('sedgeInternal'))
          );
          const seen = new Set<string>();
          let tr = newState.tr;
          let modified = false;

          newState.doc.forEach((node, pos) => {
            if (!BLOCK_ID_TYPES.includes(node.type.name)) return;
            const existing = node.attrs.blockId as string | null | undefined;
            if (!existing || seen.has(existing)) {
              const id = createBlockId();
              seen.add(id);
              tr = tr.setNodeMarkup(pos, undefined, {
                ...node.attrs,
                blockId: id,
              });
              modified = true;
            } else {
              seen.add(existing);
            }
          });

          if (!modified) return null;
          tr.setMeta('addToHistory', false);
          if (isInternal) {
            tr.setMeta('preventUpdate', true).setMeta('sedgeInternal', true);
          }
          return tr;
        },
      }),
    ];
  },
});

/* ============================================================================
   1. Callout 提示块节点
   ============================================================================ */
const CALLOUT_META: Record<
  string,
  { label: string; colorClass: string; icon: React.ComponentType<{ className?: string }> }
> = {
  note: { label: '说明', colorClass: 'sedge-rt-callout-note', icon: Info },
  tip: { label: '提示', colorClass: 'sedge-rt-callout-tip', icon: Lightbulb },
  important: { label: '重要', colorClass: 'sedge-rt-callout-important', icon: Sparkles },
  warning: { label: '注意', colorClass: 'sedge-rt-callout-warning', icon: AlertTriangle },
  caution: { label: '警告', colorClass: 'sedge-rt-callout-caution', icon: Flame },
};

function CalloutNodeView({ node, updateAttributes, editor }: NodeViewProps) {
  const kind = String(node.attrs.calloutType || 'note');
  const meta = CALLOUT_META[kind] ?? CALLOUT_META.note!;
  const Icon = meta.icon;

  return (
    <NodeViewWrapper
      className={`sedge-rt-callout ${meta.colorClass}`}
      data-block-id={node.attrs.blockId ?? undefined}
    >
      <div className="sedge-rt-callout-header" contentEditable={false}>
        <span className="inline-flex items-center gap-1.5 font-medium">
          <Icon className="h-3.5 w-3.5" />
          {meta.label}
        </span>
        {editor.isEditable && (
          <div className="flex items-center gap-1">
            {Object.entries(CALLOUT_META).map(([k, info]) => (
              <button
                key={k}
                type="button"
                onClick={() => updateAttributes({ calloutType: k })}
                className={`rounded px-1.5 py-0.5 text-[10.5px] transition-colors cursor-pointer ${
                  k === kind
                    ? 'bg-[var(--bg-surface)] font-medium text-[var(--fg-primary)] shadow-xs'
                    : 'opacity-65 hover:opacity-100'
                }`}
              >
                {info.label}
              </button>
            ))}
          </div>
        )}
      </div>
      <NodeViewContent className="sedge-rt-callout-body" />
    </NodeViewWrapper>
  );
}

export const CalloutNode = Node.create({
  name: 'callout',
  group: 'block',
  content: 'block+',
  defining: true,

  addAttributes() {
    return {
      calloutType: {
        default: 'note',
      },
    };
  },

  parseHTML() {
    return [{ tag: 'div[data-sedge-callout]' }];
  },

  renderHTML({ HTMLAttributes }) {
    return ['div', mergeAttributes(HTMLAttributes, { 'data-sedge-callout': '' }), 0];
  },

  addNodeView() {
    return ReactNodeViewRenderer(CalloutNodeView);
  },
});

/* ============================================================================
   1.5 HighlightBlock 高亮块节点（飞书风格：左侧可换表情 + 柔和底色卡片，对应 > 🐵 文本）
   ============================================================================ */
type HighlightColorKey = 'amber' | 'blue' | 'green' | 'red' | 'purple' | 'gray';

const HIGHLIGHT_BLOCK_PALETTES: Record<
  HighlightColorKey,
  {
    label: string;
    light: { bg: string; border: string; dot: string };
    dark: { bg: string; border: string; dot: string };
  }
> = {
  amber: {
    label: '暖橙',
    light: { bg: '#fff5eb', border: '#ffba6b', dot: '#ffba6b' },
    dark: { bg: 'rgba(245, 158, 11, 0.14)', border: 'rgba(245, 158, 11, 0.34)', dot: '#fbbf24' },
  },
  blue: {
    label: '晴蓝',
    light: { bg: '#eff6ff', border: '#bfdbfe', dot: '#3b82f6' },
    dark: { bg: 'rgba(59, 130, 246, 0.15)', border: 'rgba(96, 165, 250, 0.35)', dot: '#60a5fa' },
  },
  green: {
    label: '翠绿',
    light: { bg: '#ecfdf5', border: '#a7f3d0', dot: '#10b981' },
    dark: { bg: 'rgba(16, 185, 129, 0.14)', border: 'rgba(52, 211, 153, 0.34)', dot: '#34d399' },
  },
  red: {
    label: '绯红',
    light: { bg: '#fef2f2', border: '#fecaca', dot: '#ef4444' },
    dark: { bg: 'rgba(239, 68, 68, 0.14)', border: 'rgba(248, 113, 113, 0.34)', dot: '#f87171' },
  },
  purple: {
    label: '丁香',
    light: { bg: '#f5f3ff', border: '#ddd6fe', dot: '#8b5cf6' },
    dark: { bg: 'rgba(139, 92, 246, 0.15)', border: 'rgba(167, 139, 250, 0.35)', dot: '#a78bfa' },
  },
  gray: {
    label: '素灰',
    light: { bg: '#f4f5f7', border: '#e2e5ea', dot: '#6b7280' },
    dark: { bg: 'rgba(148, 163, 184, 0.14)', border: 'rgba(148, 163, 184, 0.3)', dot: '#94a3b8' },
  },
};

const HIGHLIGHT_BORDER_COLORS: Array<{ label: string; value: string }> = [
  { label: '无边框', value: 'none' },
  { label: '灰', value: '#dee0e3' },
  { label: '红', value: '#f98e8b' },
  { label: '橙', value: '#ffba6b' },
  { label: '黄', value: '#fff67a' },
  { label: '绿', value: '#8ee085' },
  { label: '蓝', value: '#82a7fc' },
  { label: '紫', value: '#ad82f7' },
];

const HIGHLIGHT_BG_COLOR_ROWS: Array<Array<{ label: string; value: string }>> = [
  [
    { label: '无背景', value: '' },
    { label: '浅灰', value: '#f5f6f7' },
    { label: '浅红', value: '#fef1f1' },
    { label: '浅橙', value: '#fff5eb' },
    { label: '浅黄', value: '#fefff0' },
    { label: '浅绿', value: '#f0fbef' },
    { label: '浅蓝', value: '#f0f4ff' },
    { label: '浅紫', value: '#f6f1fe' },
  ],
  [
    { label: '中灰', value: '#f2f3f5' },
    { label: '深灰', value: '#eff0f1' },
    { label: '红', value: '#fde2e2' },
    { label: '橙', value: '#feead2' },
    { label: '黄', value: '#ffffcc' },
    { label: '绿', value: '#d9f5d6' },
    { label: '蓝', value: '#e1eaff' },
    { label: '紫', value: '#ece2fe' },
  ],
];

const HIGHLIGHT_RANDOM_SCHEMES: Array<{
  colorKey: HighlightColorKey;
  textColor: string;
  borderColor: string;
  bgColor: string;
}> = [
  { colorKey: 'amber', textColor: '', borderColor: '#ffba6b', bgColor: '#fff5eb' },
  { colorKey: 'red', textColor: '#d83931', borderColor: '#f98e8b', bgColor: '#fef1f1' },
  { colorKey: 'green', textColor: '#2ea121', borderColor: '#8ee085', bgColor: '#f0fbef' },
  { colorKey: 'blue', textColor: '#245bdb', borderColor: '#82a7fc', bgColor: '#f0f4ff' },
  { colorKey: 'purple', textColor: '#6425d0', borderColor: '#ad82f7', bgColor: '#f6f1fe' },
  { colorKey: 'amber', textColor: '#dc9b04', borderColor: '#fff67a', bgColor: '#fefff0' },
  { colorKey: 'gray', textColor: '', borderColor: '#dee0e3', bgColor: '#f5f6f7' },
];

function HighlightBlockNodeView({ node, updateAttributes, editor }: NodeViewProps) {
  const colorScheme = useContext(RichDocColorSchemeContext);
  const rawColor = String(node.attrs.color ?? 'amber');
  const colorKey: HighlightColorKey =
    rawColor in HIGHLIGHT_BLOCK_PALETTES ? (rawColor as HighlightColorKey) : 'amber';
  const palette = HIGHLIGHT_BLOCK_PALETTES[colorKey][colorScheme];
  const emoji = String(node.attrs.emoji ?? '🐵');

  const rawTextColor = String(node.attrs.textColor ?? '');
  const rawBorderColor = String(node.attrs.borderColor ?? '');
  const rawBgColor = String(node.attrs.bgColor ?? '');

  const resolvedTextColor = rawTextColor || undefined;
  const resolvedBorderColor =
    rawBorderColor === 'none' ? 'transparent' : rawBorderColor || palette.border;
  const resolvedBgColor =
    rawBgColor === 'none' ? 'transparent' : rawBgColor || palette.bg;

  const [pickerOpen, setPickerOpen] = useState(false);
  const [toolbarOpen, setToolbarOpen] = useState(false);
  const [colorPanelOpen, setColorPanelOpen] = useState(false);
  const [emojiStyle, setEmojiStyle] = useState<'fluent' | 'system'>(() =>
    document.documentElement.dataset.emojiStyle === 'system' ? 'system' : 'fluent'
  );
  const wrapperRef = useRef<HTMLDivElement | null>(null);
  const pickerRef = useRef<HTMLDivElement | null>(null);
  const toolbarRef = useRef<HTMLDivElement | null>(null);
  const hoverCloseTimerRef = useRef<number | null>(null);

  const clearHoverCloseTimer = () => {
    if (hoverCloseTimerRef.current !== null) {
      window.clearTimeout(hoverCloseTimerRef.current);
      hoverCloseTimerRef.current = null;
    }
  };

  useEffect(() => {
    const onStyleChanged = (e: Event) => {
      const detail = (e as CustomEvent<'fluent' | 'system'>).detail;
      setEmojiStyle(detail === 'system' ? 'system' : 'fluent');
    };
    window.addEventListener('sedge:emoji-style-changed', onStyleChanged);
    return () => {
      clearHoverCloseTimer();
      window.removeEventListener('sedge:emoji-style-changed', onStyleChanged);
    };
  }, []);

  useEffect(() => {
    if (!pickerOpen) return;
    const onMouseDown = (e: MouseEvent) => {
      if (pickerRef.current && !pickerRef.current.contains(e.target as globalThis.Node)) {
        setPickerOpen(false);
      }
    };
    document.addEventListener('mousedown', onMouseDown);
    return () => document.removeEventListener('mousedown', onMouseDown);
  }, [pickerOpen]);

  useEffect(() => {
    if (!toolbarOpen && !colorPanelOpen) return;
    const onMouseDown = (e: MouseEvent) => {
      const target = e.target as globalThis.Node;
      if (wrapperRef.current?.contains(target) || toolbarRef.current?.contains(target)) {
        return;
      }
      setColorPanelOpen(false);
      setToolbarOpen(false);
    };
    const onKeyDown = (e: KeyboardEvent) => {
      if (e.key === 'Escape') {
        setColorPanelOpen(false);
        setToolbarOpen(false);
      }
    };
    document.addEventListener('mousedown', onMouseDown);
    document.addEventListener('keydown', onKeyDown);
    return () => {
      document.removeEventListener('mousedown', onMouseDown);
      document.removeEventListener('keydown', onKeyDown);
    };
  }, [toolbarOpen, colorPanelOpen]);

  const normText = rawTextColor.trim().toLowerCase();
  const normBorder = rawBorderColor.trim().toLowerCase();
  const normBg = rawBgColor.trim().toLowerCase();

  const handleRandomScheme = () => {
    const candidates = HIGHLIGHT_RANDOM_SCHEMES.filter(
      (s) =>
        s.textColor.toLowerCase() !== normText ||
        s.borderColor.toLowerCase() !== normBorder ||
        s.bgColor.toLowerCase() !== normBg
    );
    const pool = candidates.length > 0 ? candidates : HIGHLIGHT_RANDOM_SCHEMES;
    const picked = pool[Math.floor(Math.random() * pool.length)];
    if (!picked) return;
    updateAttributes({
      color: picked.colorKey,
      textColor: picked.textColor,
      borderColor: picked.borderColor,
      bgColor: picked.bgColor,
    });
  };

  const stopAll = (e: React.SyntheticEvent) => {
    e.preventDefault();
    e.stopPropagation();
  };

  return (
    <NodeViewWrapper
      ref={wrapperRef}
      className={`sedge-rt-highlight group/hl relative ${toolbarOpen || colorPanelOpen ? 'z-30' : ''}`}
      style={{
        backgroundColor: resolvedBgColor,
        borderColor: resolvedBorderColor,
        color: resolvedTextColor,
      }}
      data-block-id={node.attrs.blockId ?? undefined}
      onMouseDown={() => {
        if (editor.isEditable) setToolbarOpen(true);
      }}
      onClick={() => {
        if (editor.isEditable) setToolbarOpen(true);
      }}
    >
      <div ref={pickerRef} className="sedge-rt-highlight-emoji-wrap relative" contentEditable={false}>
        <button
          type="button"
          disabled={!editor.isEditable}
          onClick={() => {
            if (!editor.isEditable) return;
            setColorPanelOpen(false);
            setPickerOpen((v) => !v);
          }}
          title="点击更换图标"
          style={{ border: 'none', boxShadow: 'none' }}
          className="inline-flex h-7 w-7 appearance-none items-center justify-center rounded-md border-none bg-transparent p-0 shadow-none ring-0 outline-none transition-colors hover:bg-black/5 dark:hover:bg-white/10 cursor-pointer"
        >
          <DocEmojiView emoji={emoji || '🐵'} styleMode={emojiStyle} size={22} />
        </button>
        {pickerOpen && editor.isEditable && (
          <EmojiPickerPopover
            selectedEmoji={emoji}
            styleMode={emojiStyle}
            onSelect={(nextEmoji) => {
              updateAttributes({ emoji: nextEmoji });
              setPickerOpen(false);
            }}
            onRemove={() => {
              updateAttributes({ emoji: '💡' });
              setPickerOpen(false);
            }}
          />
        )}
      </div>

      <NodeViewContent className="sedge-rt-highlight-body" />

      {editor.isEditable && toolbarOpen && (
        <div
          ref={toolbarRef}
          contentEditable={false}
          onPointerDown={stopAll}
          onMouseDown={stopAll}
          onMouseUp={(e) => e.stopPropagation()}
          onClick={(e) => e.stopPropagation()}
          className="absolute bottom-full left-1/2 z-40 mb-1.5 -translate-x-1/2 select-none font-[family-name:var(--font-ui)]"
        >
          <div className="flex items-center gap-1 rounded-xl border border-[var(--border-default)] bg-[var(--bg-elevated)] p-1.5 text-[var(--fg-primary)] shadow-[var(--shadow-lg)]">
            <div
              className="relative"
              onMouseEnter={() => {
                clearHoverCloseTimer();
                setColorPanelOpen(true);
              }}
              onMouseLeave={() => {
                clearHoverCloseTimer();
                hoverCloseTimerRef.current = window.setTimeout(() => {
                  setColorPanelOpen(false);
                }, 160);
              }}
            >
              <button
                type="button"
                title="高亮块颜色"
                aria-label="高亮块颜色"
                onClick={(e) => {
                  e.stopPropagation();
                  clearHoverCloseTimer();
                  setColorPanelOpen((v) => !v);
                }}
                className={`flex h-8 w-8 items-center justify-center rounded-lg transition-colors cursor-pointer ${
                  colorPanelOpen
                    ? 'bg-[var(--accent-soft)] text-[var(--accent)]'
                    : 'text-[var(--fg-primary)] hover:bg-[var(--bg-hover)]'
                }`}
              >
                <Palette className="h-[18px] w-[18px]" />
              </button>

              {colorPanelOpen && (
                <div
                  onMouseEnter={clearHoverCloseTimer}
                  onMouseLeave={() => {
                    clearHoverCloseTimer();
                    hoverCloseTimerRef.current = window.setTimeout(() => {
                      setColorPanelOpen(false);
                    }, 160);
                  }}
                  onPointerDown={stopAll}
                  onMouseDown={stopAll}
                  onMouseUp={(e) => e.stopPropagation()}
                  onClick={(e) => e.stopPropagation()}
                  className="absolute left-1/2 top-full z-50 mt-2 w-[264px] -translate-x-1/2 rounded-xl border border-[var(--border-default)] bg-[var(--bg-elevated)] p-3 font-[family-name:var(--font-ui)] text-[var(--fg-primary)] shadow-[var(--shadow-xl)]"
                >
                  <div className="mb-2 flex items-center justify-between gap-2">
                    <span className="text-[12px] font-medium text-[var(--fg-secondary)]">字体颜色</span>
                    <button
                      type="button"
                      title="随机切换一组配色方案"
                      onClick={handleRandomScheme}
                      className="inline-flex items-center gap-1 rounded px-1 py-0.5 text-[12px] font-medium text-[var(--accent)] transition-colors hover:bg-[var(--accent-soft)] cursor-pointer"
                    >
                      <RefreshCw className="h-3.5 w-3.5" />
                      <span>随机</span>
                    </button>
                  </div>
                  <div className="grid grid-cols-8 gap-1.5">
                    {TEXT_COLORS.map((c) => {
                      const isActive = normText === c.value.toLowerCase();
                      return (
                        <button
                          key={c.label}
                          type="button"
                          title={`字体颜色：${c.label}`}
                          onClick={() => updateAttributes({ textColor: c.value })}
                          className={`flex h-7 w-7 items-center justify-center rounded-md border bg-[var(--bg-surface)] text-[14px] font-medium transition-colors cursor-pointer ${
                            isActive
                              ? 'border-[var(--accent)] ring-1 ring-[var(--accent)]/40'
                              : 'border-[var(--border-default)] hover:border-[var(--border-strong)] hover:bg-[var(--bg-hover)]'
                          }`}
                          style={{ color: c.value || 'var(--fg-primary)' }}
                        >
                          A
                        </button>
                      );
                    })}
                  </div>

                  <div className="mb-2 mt-3 text-[12px] font-medium text-[var(--fg-secondary)]">边框颜色</div>
                  <div className="grid grid-cols-8 gap-1.5">
                    {HIGHLIGHT_BORDER_COLORS.map((c) => {
                      const isNone = c.value === 'none';
                      const isActive =
                        normBorder === c.value.toLowerCase() ||
                        (!normBorder && palette.border.toLowerCase() === c.value.toLowerCase());
                      return (
                        <button
                          key={c.label}
                          type="button"
                          title={`边框颜色：${c.label}`}
                          onClick={() => updateAttributes({ borderColor: c.value })}
                          className={`relative flex h-7 w-7 items-center justify-center rounded-md border transition-transform cursor-pointer hover:scale-[1.04] ${
                            isActive
                              ? 'border-[var(--accent)] ring-1 ring-[var(--accent)]/40'
                              : isNone
                              ? 'border-[var(--border-default)] bg-[var(--bg-surface)] hover:border-[var(--border-strong)]'
                              : 'border-transparent hover:border-[var(--border-strong)]'
                          }`}
                          style={isNone ? undefined : { backgroundColor: c.value }}
                        >
                          {isNone && (
                            <svg viewBox="0 0 20 20" className="h-4 w-4 text-[var(--fg-muted)]" aria-hidden="true">
                              <line x1="3" y1="17" x2="17" y2="3" stroke="currentColor" strokeWidth="1.5" strokeLinecap="round" />
                            </svg>
                          )}
                        </button>
                      );
                    })}
                  </div>

                  <div className="mb-2 mt-3 text-[12px] font-medium text-[var(--fg-secondary)]">填充颜色</div>
                  <div className="space-y-1.5">
                    {HIGHLIGHT_BG_COLOR_ROWS.map((row, rowIdx) => (
                      <div key={rowIdx} className="grid grid-cols-8 gap-1.5">
                        {row.map((c) => {
                          const targetVal = c.value || 'none';
                          const isNone = !c.value;
                          const isActive =
                            normBg === targetVal.toLowerCase() ||
                            (!normBg && Boolean(c.value) && palette.bg.toLowerCase() === c.value.toLowerCase());
                          return (
                            <button
                              key={c.label}
                              type="button"
                              title={`填充颜色：${c.label}`}
                              onClick={() => updateAttributes({ bgColor: targetVal })}
                              className={`relative flex h-7 w-7 items-center justify-center rounded-md border transition-transform cursor-pointer hover:scale-[1.04] ${
                                isActive
                                  ? 'border-[var(--accent)] ring-1 ring-[var(--accent)]/40'
                                  : isNone
                                  ? 'border-[var(--border-default)] bg-[var(--bg-surface)] hover:border-[var(--border-strong)]'
                                  : 'border-transparent hover:border-[var(--border-strong)]'
                              }`}
                              style={isNone ? undefined : { backgroundColor: c.value }}
                            >
                              {isNone && (
                                <svg viewBox="0 0 20 20" className="h-4 w-4 text-[var(--fg-muted)]" aria-hidden="true">
                                  <line x1="3" y1="17" x2="17" y2="3" stroke="currentColor" strokeWidth="1.5" strokeLinecap="round" />
                                </svg>
                              )}
                            </button>
                          );
                        })}
                      </div>
                    ))}
                  </div>

                  <button
                    type="button"
                    onClick={() =>
                      updateAttributes({
                        color: 'amber',
                        textColor: '',
                        borderColor: '',
                        bgColor: '',
                      })
                    }
                    className="mt-3 flex h-8 w-full items-center justify-center rounded-lg border border-[var(--border-default)] bg-[var(--bg-surface)] text-[12.5px] font-medium text-[var(--fg-primary)] transition-colors hover:bg-[var(--bg-hover)] cursor-pointer"
                  >
                    恢复默认
                  </button>
                </div>
              )}
            </div>
          </div>
        </div>
      )}
    </NodeViewWrapper>
  );
}

export const HighlightBlockNode = Node.create({
  name: 'highlightBlock',
  group: 'block',
  content: 'block+',
  defining: true,

  addAttributes() {
    return {
      emoji: {
        default: '🐵',
        parseHTML: (element) => element.getAttribute('data-emoji') || '🐵',
        renderHTML: (attributes) => ({ 'data-emoji': String(attributes.emoji ?? '🐵') }),
      },
      color: {
        default: 'amber',
        parseHTML: (element) => {
          const raw = element.getAttribute('data-color') || 'amber';
          return raw in HIGHLIGHT_BLOCK_PALETTES ? raw : 'amber';
        },
        renderHTML: (attributes) => ({ 'data-color': String(attributes.color ?? 'amber') }),
      },
      textColor: {
        default: '',
        parseHTML: (element) => element.getAttribute('data-text-color') || '',
        renderHTML: (attributes) =>
          attributes.textColor ? { 'data-text-color': String(attributes.textColor) } : {},
      },
      borderColor: {
        default: '',
        parseHTML: (element) => element.getAttribute('data-border-color') || '',
        renderHTML: (attributes) =>
          attributes.borderColor ? { 'data-border-color': String(attributes.borderColor) } : {},
      },
      bgColor: {
        default: '',
        parseHTML: (element) => element.getAttribute('data-bg-color') || '',
        renderHTML: (attributes) =>
          attributes.bgColor ? { 'data-bg-color': String(attributes.bgColor) } : {},
      },
    };
  },

  parseHTML() {
    return [{ tag: 'div[data-sedge-highlight-block]' }];
  },

  renderHTML({ HTMLAttributes }) {
    return ['div', mergeAttributes(HTMLAttributes, { 'data-sedge-highlight-block': '' }), 0];
  },

  addInputRules() {
    return [
      // 在引用块首行输入「🐵 + 空格」时自动转为高亮块（配合 > 空格 触发引用块，即完整支持 > 🐵 文本）
      new InputRule({
        find: /^(\p{Extended_Pictographic}(?:\uFE0F|\u200D\p{Extended_Pictographic})*)\s$/u,
        handler: ({ state, range, match }) => {
          const $from = state.doc.resolve(range.from);
          if ($from.depth < 2) return null;
          const parentBlock = $from.node($from.depth - 1);
          if (parentBlock.type.name !== 'blockquote') return null;
          if ($from.index($from.depth - 1) !== 0) return null;
          const emoji = match[1] ?? '🐵';
          const bqStart = $from.before($from.depth - 1);
          const bqEnd = $from.after($from.depth - 1);
          const paragraphType = state.schema.nodes.paragraph;
          if (!paragraphType) return null;
          const highlightNode = this.type.create(
            { emoji, color: 'amber' },
            paragraphType.create()
          );
          state.tr.replaceWith(bqStart, bqEnd, highlightNode);
          const cursorPos = Math.min(bqStart + 2, state.tr.doc.content.size);
          state.tr.setSelection(TextSelection.near(state.tr.doc.resolve(cursorPos)));
          return;
        },
      }),
      // 直接在段首输入「> 🐵 + 空格」时直接转为高亮块
      new InputRule({
        find: /^>\s*(\p{Extended_Pictographic}(?:\uFE0F|\u200D\p{Extended_Pictographic})*)\s$/u,
        handler: ({ state, range, match }) => {
          const $from = state.doc.resolve(range.from);
          if ($from.parent.type.name !== 'paragraph') return null;
          const emoji = match[1] ?? '🐵';
          const pStart = $from.before($from.depth);
          const pEnd = $from.after($from.depth);
          const paragraphType = state.schema.nodes.paragraph;
          if (!paragraphType) return null;
          const highlightNode = this.type.create(
            { emoji, color: 'amber' },
            paragraphType.create()
          );
          state.tr.replaceWith(pStart, pEnd, highlightNode);
          const cursorPos = Math.min(pStart + 2, state.tr.doc.content.size);
          state.tr.setSelection(TextSelection.near(state.tr.doc.resolve(cursorPos)));
          return;
        },
      }),
    ];
  },

  addNodeView() {
    return ReactNodeViewRenderer(HighlightBlockNodeView);
  },
});

/* ============================================================================
   2. Details 折叠列表节点
   ============================================================================ */
function DetailsNodeView({ node, updateAttributes, editor }: NodeViewProps) {
  const attrOpen = Boolean(node.attrs.open ?? true);
  const [localReadOnlyOpen, setLocalReadOnlyOpen] = useState(attrOpen);
  const isOpen = editor.isEditable ? attrOpen : localReadOnlyOpen;
  const summary = String(node.attrs.summary ?? '');

  return (
    <NodeViewWrapper
      className="sedge-rt-details"
      data-open={isOpen ? 'true' : 'false'}
      data-block-id={node.attrs.blockId ?? undefined}
    >
      <div className="sedge-rt-details-header" contentEditable={false}>
        <button
          type="button"
          onClick={() => {
            if (editor.isEditable) {
              updateAttributes({ open: !attrOpen });
            } else {
              setLocalReadOnlyOpen((v) => !v);
            }
          }}
          className="sedge-rt-details-toggle"
          aria-label={isOpen ? '折叠列表' : '展开列表'}
        >
          <svg
            viewBox="0 0 12 12"
            fill="currentColor"
            aria-hidden="true"
            className={`h-2.5 w-2.5 transition-transform duration-150 ${isOpen ? 'rotate-90' : ''}`}
          >
            <path d="M3.5 2L9.5 6L3.5 10Z" />
          </svg>
        </button>
        <input
          type="text"
          value={summary}
          readOnly={!editor.isEditable}
          onChange={(e) => updateAttributes({ summary: e.target.value })}
          placeholder="输入折叠列表标题…"
          className="sedge-rt-details-title"
        />
      </div>
      <div className={isOpen ? 'sedge-rt-details-body' : 'hidden'}>
        <NodeViewContent />
      </div>
    </NodeViewWrapper>
  );
}

export const DetailsBlockNode = Node.create({
  name: 'detailsBlock',
  group: 'block',
  content: 'block+',
  defining: true,

  addAttributes() {
    return {
      summary: { default: '折叠列表' },
      open: { default: true },
    };
  },

  parseHTML() {
    return [{ tag: 'div[data-sedge-details]' }];
  },

  renderHTML({ HTMLAttributes }) {
    return ['div', mergeAttributes(HTMLAttributes, { 'data-sedge-details': '' }), 0];
  },

  addNodeView() {
    return ReactNodeViewRenderer(DetailsNodeView);
  },
});

/* ============================================================================
   3. MathBlock 数学公式块（KaTeX 渲染，轻量悬浮输入）
   ============================================================================ */
function MathBlockNodeView({ node, updateAttributes, editor, getPos }: NodeViewProps) {
  const latex = String(node.attrs.latex ?? '');
  const [editing, setEditing] = useState(!latex);
  const rootRef = useRef<HTMLDivElement | null>(null);
  const textareaRef = useRef<HTMLTextAreaElement | null>(null);

  const selectThisNode = () => {
    if (typeof getPos === 'function') {
      const pos = getPos();
      if (typeof pos === 'number') {
        const sel = editor.state.selection as { from: number; to: number; node?: unknown };
        const alreadySelected = Boolean(sel.node && sel.from === pos);
        if (!alreadySelected) {
          editor.commands.setNodeSelection(pos);
        }
      }
    }
  };

  useEffect(() => {
    if (!editing) return;
    const focusTextarea = () => {
      const el = textareaRef.current;
      if (!el) return;
      el.focus();
      const len = el.value.length;
      try {
        el.setSelectionRange(len, len);
      } catch {
        // ignore
      }
    };
    const raf = window.requestAnimationFrame(focusTextarea);
    const timer = window.setTimeout(focusTextarea, 30);
    const onDocDown = (e: MouseEvent) => {
      if (rootRef.current && !rootRef.current.contains(e.target as globalThis.Node)) {
        setEditing(false);
      }
    };
    document.addEventListener('mousedown', onDocDown, true);
    return () => {
      window.cancelAnimationFrame(raf);
      window.clearTimeout(timer);
      document.removeEventListener('mousedown', onDocDown, true);
    };
  }, [editing]);

  const rendered = useMemo(() => {
    try {
      const html = katex.renderToString(latex || 'E = mc^2', {
        throwOnError: false,
        displayMode: false,
        trust: false,
      });
      return { html, error: null as string | null };
    } catch (err) {
      return {
        html: null as string | null,
        error: err instanceof Error ? err.message : 'LaTeX 渲染失败',
      };
    }
  }, [latex]);

  return (
    <NodeViewWrapper
      as="span"
      className="sedge-rt-math"
      data-block-id={node.attrs.blockId ?? undefined}
      onContextMenu={() => {
        selectThisNode();
      }}
      contentEditable={false}
    >
      <span ref={rootRef} className="relative inline align-baseline">
        {rendered.html !== null ? (
          <span
            onClick={() => editor.isEditable && setEditing(true)}
            title={editor.isEditable ? '点击编辑公式' : undefined}
            className={`inline rounded px-1 align-baseline transition-colors ${
              editing
                ? 'bg-[#3b82f6]/18 dark:bg-[#60a5fa]/25'
                : editor.isEditable
                  ? 'cursor-pointer hover:bg-[var(--bg-hover)]'
                  : ''
            }`}
            dangerouslySetInnerHTML={{ __html: DOMPurify.sanitize(rendered.html) }}
          />
        ) : (
          <span
            onClick={() => editor.isEditable && setEditing(true)}
            className={`inline rounded px-1 align-baseline font-[var(--font-mono)] text-xs text-[var(--danger)] ${
              editing ? 'bg-[#3b82f6]/18 dark:bg-[#60a5fa]/25' : 'cursor-pointer hover:bg-[var(--bg-hover)]'
            }`}
          >
            {rendered.error}: {latex}
          </span>
        )}

        {editing && editor.isEditable && (
          <span
            data-no-block-drag="true"
            onPointerDown={(e) => e.stopPropagation()}
            onMouseDown={(e) => e.stopPropagation()}
            onClick={(e) => e.stopPropagation()}
            className="absolute left-0 top-full z-40 mt-1.5 block w-[min(420px,80vw)] rounded-xl border border-[var(--border-default)] bg-[var(--bg-elevated)] p-2.5 shadow-[var(--shadow-lg)]"
          >
            <textarea
              ref={textareaRef}
              autoFocus
              value={latex}
              style={{ caretColor: 'var(--fg-primary)' }}
              onChange={(e) => updateAttributes({ latex: e.target.value })}
              onPointerDown={(e) => e.stopPropagation()}
              onMouseDown={(e) => e.stopPropagation()}
              onClick={(e) => e.stopPropagation()}
              onKeyDown={(e) => {
                e.stopPropagation();
                if (e.key === 'Escape') {
                  e.preventDefault();
                  setEditing(false);
                  editor.commands.focus();
                }
              }}
              rows={2}
              placeholder="输入 LaTeX 公式，例如 E = mc^2"
              className="w-full resize-none select-text rounded-lg border border-[var(--border-default)] bg-[var(--bg-surface)] px-2.5 py-2 font-[family-name:var(--font-mono)] text-[13px] leading-relaxed text-[var(--fg-primary)] placeholder:text-[var(--fg-muted)]/70 selection:bg-blue-500/30 selection:text-[var(--fg-primary)] outline-none transition-all focus:border-[var(--accent)] focus:ring-2 focus:ring-[var(--accent)]/15"
            />
            <span className="mt-1.5 block text-[11.5px] text-[var(--fg-muted)]">
              按 ESC 完成输入
            </span>
          </span>
        )}
      </span>
    </NodeViewWrapper>
  );
}

export const MathBlockNode = Node.create({
  name: 'mathBlock',
  group: 'inline',
  inline: true,
  atom: true,

  addAttributes() {
    return {
      latex: {
        default: 'E = mc^2',
        parseHTML: (el) => el.getAttribute('latex') || el.getAttribute('data-latex') || 'E = mc^2',
        renderHTML: (attrs) => ({ latex: String(attrs.latex ?? '') }),
      },
    };
  },

  parseHTML() {
    return [{ tag: 'span[data-sedge-math]' }, { tag: 'div[data-sedge-math]' }];
  },

  renderHTML({ HTMLAttributes }) {
    return ['span', mergeAttributes(HTMLAttributes, { 'data-sedge-math': '' })];
  },

  addInputRules() {
    return [
      // 双美元 $$...$$ 即时转为公式节点
      new InputRule({
        find: /(?<!\\)\$\$([^$\n]+?)\$\$$/,
        handler: ({ state, range, match }) => {
          const latex = (match[1] ?? '').trim();
          if (!latex) return;
          state.tr.replaceWith(range.from, range.to, this.type.create({ latex }));
        },
      }),
      // 单美元 $...$ 即时转为公式节点（排除开头/结尾空白与货币价格）
      new InputRule({
        find: /(?<!\\|\$)\$([^\s$](?:[^$\n]*?[^\s$])?)\$$/,
        handler: ({ state, range, match }) => {
          const inner = match[1] ?? '';
          const latex = inner.trim();
          if (!latex) return;
          if (/^\d+(?:[.,]\d+)?\s+[^+\-*/=^_<>\\|()[\]{}]/.test(inner)) return;
          state.tr.replaceWith(range.from, range.to, this.type.create({ latex }));
        },
      }),
    ];
  },

  addNodeView() {
    return ReactNodeViewRenderer(MathBlockNodeView);
  },
});

/* ============================================================================
   3b. DisplayMathBlock 块级数学公式节点（独立 block NodeSpec，对应 $$...$$）
   ============================================================================ */
function DisplayMathBlockNodeView({ node, updateAttributes, editor, getPos }: NodeViewProps) {
  const latex = String(node.attrs.latex ?? '');
  const [editing, setEditing] = useState(!latex);
  const rootRef = useRef<HTMLDivElement | null>(null);
  const textareaRef = useRef<HTMLTextAreaElement | null>(null);

  const selectThisNode = () => {
    if (typeof getPos === 'function') {
      const pos = getPos();
      if (typeof pos === 'number') {
        const sel = editor.state.selection as { from: number; to: number; node?: unknown };
        const alreadySelected = Boolean(sel.node && sel.from === pos);
        if (!alreadySelected) {
          editor.commands.setNodeSelection(pos);
        }
      }
    }
  };

  useEffect(() => {
    if (!editing) return;
    const focusTextarea = () => {
      const el = textareaRef.current;
      if (!el) return;
      el.focus();
      const len = el.value.length;
      try {
        el.setSelectionRange(len, len);
      } catch {
        // ignore
      }
    };
    const raf = window.requestAnimationFrame(focusTextarea);
    const timer = window.setTimeout(focusTextarea, 30);
    const onDocDown = (e: MouseEvent) => {
      if (rootRef.current && !rootRef.current.contains(e.target as globalThis.Node)) {
        setEditing(false);
      }
    };
    document.addEventListener('mousedown', onDocDown, true);
    return () => {
      window.cancelAnimationFrame(raf);
      window.clearTimeout(timer);
      document.removeEventListener('mousedown', onDocDown, true);
    };
  }, [editing]);

  const rendered = useMemo(() => {
    try {
      const html = katex.renderToString(latex || 'E = mc^2', {
        throwOnError: false,
        displayMode: true,
        trust: false,
      });
      return { html, error: null as string | null };
    } catch (err) {
      return {
        html: null as string | null,
        error: err instanceof Error ? err.message : 'LaTeX 渲染失败',
      };
    }
  }, [latex]);

  return (
    <NodeViewWrapper
      as="div"
      className="sedge-rt-display-math my-2"
      data-block-id={node.attrs.blockId ?? undefined}
      onContextMenu={() => {
        selectThisNode();
      }}
      contentEditable={false}
    >
      <div ref={rootRef} className="relative">
        {rendered.html !== null ? (
          <div
            onClick={() => editor.isEditable && setEditing(true)}
            title={editor.isEditable ? '点击编辑块级公式' : undefined}
            className={`overflow-x-auto rounded-lg px-3 py-2 text-center transition-colors ${
              editing
                ? 'bg-[#3b82f6]/12 dark:bg-[#60a5fa]/18'
                : editor.isEditable
                  ? 'cursor-pointer hover:bg-[var(--bg-hover)]'
                  : ''
            }`}
            dangerouslySetInnerHTML={{ __html: DOMPurify.sanitize(rendered.html) }}
          />
        ) : (
          <div
            onClick={() => editor.isEditable && setEditing(true)}
            className={`rounded-lg px-3 py-2 text-center font-[var(--font-mono)] text-xs text-[var(--danger)] ${
              editing ? 'bg-[#3b82f6]/12 dark:bg-[#60a5fa]/18' : 'cursor-pointer hover:bg-[var(--bg-hover)]'
            }`}
          >
            {rendered.error}: {latex}
          </div>
        )}

        {editing && editor.isEditable && (
          <div
            data-no-block-drag="true"
            onPointerDown={(e) => e.stopPropagation()}
            onMouseDown={(e) => e.stopPropagation()}
            onClick={(e) => e.stopPropagation()}
            className="mx-auto mt-1.5 w-[min(480px,90%)] rounded-xl border border-[var(--border-default)] bg-[var(--bg-elevated)] p-2.5 shadow-[var(--shadow-lg)]"
          >
            <textarea
              ref={textareaRef}
              autoFocus
              value={latex}
              style={{ caretColor: 'var(--fg-primary)' }}
              onChange={(e) => updateAttributes({ latex: e.target.value })}
              onPointerDown={(e) => e.stopPropagation()}
              onMouseDown={(e) => e.stopPropagation()}
              onClick={(e) => e.stopPropagation()}
              onKeyDown={(e) => {
                e.stopPropagation();
                if (e.key === 'Escape') {
                  e.preventDefault();
                  setEditing(false);
                  editor.commands.focus();
                }
              }}
              rows={3}
              placeholder="输入块级 LaTeX 公式，例如 \int_0^\infty e^{-x^2} dx = \frac{\sqrt{\pi}}{2}"
              className="w-full resize-y select-text rounded-lg border border-[var(--border-default)] bg-[var(--bg-surface)] px-2.5 py-2 font-[family-name:var(--font-mono)] text-[13px] leading-relaxed text-[var(--fg-primary)] placeholder:text-[var(--fg-muted)]/70 selection:bg-blue-500/30 selection:text-[var(--fg-primary)] outline-none transition-all focus:border-[var(--accent)] focus:ring-2 focus:ring-[var(--accent)]/15"
            />
            <span className="mt-1.5 block text-[11.5px] text-[var(--fg-muted)]">
              按 ESC 完成输入
            </span>
          </div>
        )}
      </div>
    </NodeViewWrapper>
  );
}

export const DisplayMathBlockNode = Node.create({
  name: 'displayMathBlock',
  group: 'block',
  inline: false,
  atom: true,
  selectable: true,

  addAttributes() {
    return {
      latex: {
        default: '',
        parseHTML: (el) => el.getAttribute('latex') || el.getAttribute('data-latex') || '',
        renderHTML: (attrs) => ({ 'data-latex': String(attrs.latex ?? '') }),
      },
    };
  },

  parseHTML() {
    return [{ tag: 'div[data-sedge-display-math]' }];
  },

  renderHTML({ HTMLAttributes }) {
    return ['div', mergeAttributes(HTMLAttributes, { 'data-sedge-display-math': '' })];
  },

  addNodeView() {
    return ReactNodeViewRenderer(DisplayMathBlockNodeView);
  },
});

/* ============================================================================
   5. DocRefNode 行内工作空间全类型文档引用节点
   ============================================================================ */
export interface DocRefNodeOptions {
  onOpenLink?: (targetPath: string) => void;
}

function DocRefNodeView({ node, editor, extension, getPos, deleteNode, selected }: NodeViewProps) {
  const targetPath = String(node.attrs.targetPath ?? '');
  const label = String(node.attrs.label ?? targetPath);
  const contentKind = resolveEmbedContentKind(node.attrs.contentKind, targetPath);
  const embedHeight = Number(node.attrs.embedHeight ?? 0) || (contentKind === 'canvas' || contentKind === 'mindmap' ? 420 : 380);
  const onOpenLink = (extension.options as DocRefNodeOptions).onOpenLink;

  const [hovered, setHovered] = useState(false);
  const hideTimerRef = useRef<number | null>(null);

  const clearHideTimer = () => {
    if (hideTimerRef.current !== null) {
      window.clearTimeout(hideTimerRef.current);
      hideTimerRef.current = null;
    }
  };

  const handleMouseEnter = () => {
    clearHideTimer();
    setHovered(true);
  };

  const handleMouseLeave = () => {
    clearHideTimer();
    hideTimerRef.current = window.setTimeout(() => {
      setHovered(false);
    }, 180);
  };

  useEffect(() => {
    return () => {
      clearHideTimer();
    };
  }, []);

  const showToolbar = Boolean(selected) || hovered;

  const switchToEmbedBlock = (targetMode: 'preview' | 'card') => {
    const pos = typeof getPos === 'function' ? getPos() : null;
    if (typeof pos !== 'number') return;
    editor
      .chain()
      .focus()
      .insertContentAt(
        { from: pos, to: pos + node.nodeSize },
        {
          type: 'documentEmbed',
          attrs: {
            targetPath,
            label,
            contentKind,
            viewMode: targetMode,
            height: embedHeight,
          },
        }
      )
      .run();
  };

  const selectThisNode = () => {
    if (typeof getPos === 'function') {
      const pos = getPos();
      if (typeof pos === 'number') {
        const sel = editor.state.selection as { from: number; to: number; node?: unknown };
        const alreadySelected = Boolean(sel.node && sel.from === pos);
        if (!alreadySelected) {
          editor.commands.setNodeSelection(pos);
        }
      }
    }
  };

  return (
    <NodeViewWrapper
      as="span"
      onMouseEnter={handleMouseEnter}
      onMouseLeave={handleMouseLeave}
      onContextMenu={() => {
        selectThisNode();
      }}
      className="relative inline-flex items-baseline align-baseline"
    >
      <button
        type="button"
        contentEditable={false}
        onClick={(e) => {
          e.preventDefault();
          onOpenLink?.(targetPath);
        }}
        title={`打开：${label}`}
        className="inline-flex cursor-pointer items-center gap-2 rounded-md px-1.5 py-0.5 align-middle font-normal text-[var(--doc-accent,var(--accent))] transition-colors hover:bg-[var(--bg-hover)] hover:underline"
        style={{
          fontFamily: 'var(--doc-font-body, var(--font-ui))',
          fontSize: 'var(--doc-font-size, 15px)',
          lineHeight: 'inherit',
        }}
      >
        <EmbedKindIcon
          kind={contentKind}
          className="h-4 w-4 shrink-0 text-[var(--doc-accent,var(--accent))]"
        />
        <span className="truncate">{label}</span>
      </button>

      {editor.isEditable && (
        <span
          contentEditable={false}
          onMouseEnter={handleMouseEnter}
          onMouseLeave={handleMouseLeave}
          className={`absolute bottom-full left-0 z-40 pb-1.5 transition-opacity ${
            showToolbar
              ? 'opacity-100 pointer-events-auto'
              : 'pointer-events-none opacity-0 focus-within:pointer-events-auto focus-within:opacity-100'
          }`}
        >
        <span className="flex items-center gap-1 whitespace-nowrap rounded-xl border border-[var(--border-default)] bg-[var(--bg-elevated)] p-1.5 font-[family-name:var(--font-ui)] text-[var(--fg-primary)] shadow-[var(--shadow-lg)]">
          <button
            type="button"
            onClick={(e) => {
              e.preventDefault();
              e.stopPropagation();
              switchToEmbedBlock('preview');
            }}
            title="预览视图"
            aria-label="预览视图"
            className="flex h-8 w-8 shrink-0 cursor-pointer items-center justify-center rounded-lg text-[var(--fg-primary)] transition-colors hover:bg-[var(--bg-hover)]"
          >
            <AppWindow className="h-[18px] w-[18px]" strokeWidth={1.75} />
          </button>
          <button
            type="button"
            onClick={(e) => {
              e.preventDefault();
              e.stopPropagation();
              switchToEmbedBlock('card');
            }}
            title="卡片视图"
            aria-label="卡片视图"
            className="flex h-8 w-8 shrink-0 cursor-pointer items-center justify-center rounded-lg text-[var(--fg-primary)] transition-colors hover:bg-[var(--bg-hover)]"
          >
            <CreditCard className="h-[18px] w-[18px]" strokeWidth={1.75} />
          </button>
          <button
            type="button"
            onClick={(e) => {
              e.preventDefault();
              e.stopPropagation();
            }}
            title="链接视图"
            aria-label="链接视图"
            aria-pressed="true"
            className="flex h-8 w-8 shrink-0 cursor-pointer items-center justify-center rounded-lg bg-[var(--bg-hover)] text-[var(--fg-primary)] transition-colors"
          >
            <LinkMenuIcon className="h-[18px] w-[18px]" strokeWidth={1.85} />
          </button>
          <span className="mx-1 h-5 w-px shrink-0 bg-[var(--border-subtle)]" />
          <button
            type="button"
            onClick={(e) => {
              e.preventDefault();
              e.stopPropagation();
              onOpenLink?.(targetPath);
            }}
            title="在新标签页打开原文档"
            aria-label="在新标签页打开原文档"
            className="flex h-8 w-8 shrink-0 cursor-pointer items-center justify-center rounded-lg text-[var(--fg-primary)] transition-colors hover:bg-[var(--bg-hover)]"
          >
            <ExternalLink className="h-[18px] w-[18px]" strokeWidth={1.75} />
          </button>
          <button
            type="button"
            onClick={(e) => {
              e.preventDefault();
              e.stopPropagation();
              deleteNode();
            }}
            title="移除引用"
            aria-label="移除引用"
            className="flex h-8 w-8 shrink-0 cursor-pointer items-center justify-center rounded-lg text-[var(--fg-primary)] transition-colors hover:bg-red-500/10 hover:text-red-500"
          >
            <Trash2 className="h-[18px] w-[18px]" strokeWidth={1.75} />
          </button>
        </span>
        </span>
      )}
    </NodeViewWrapper>
  );
}

export const DocRefNode = Node.create<DocRefNodeOptions>({
  name: 'docRef',
  group: 'inline',
  inline: true,
  atom: true,

  addOptions() {
    return {
      onOpenLink: undefined,
    };
  },

  addAttributes() {
    return {
      targetPath: { default: '' },
      label: { default: '' },
      contentKind: { default: 'markdown' },
      embedHeight: { default: 0 },
    };
  },

  parseHTML() {
    return [{ tag: 'span[data-sedge-doc-ref]' }];
  },

  renderHTML({ HTMLAttributes }) {
    return ['span', mergeAttributes(HTMLAttributes, { 'data-sedge-doc-ref': '' })];
  },

  addNodeView() {
    return ReactNodeViewRenderer(DocRefNodeView);
  },
});

/* ============================================================================
   6. DocumentEmbedNode 内嵌文档块节点（支持文档/Markdown/数据库/画板/导图）
   ============================================================================ */
export interface EmbeddedDocumentRenderParams {
  targetPath: string;
  label: string;
  contentKind: ContentKind;
  onOpenFull: () => void;
  viewMode?: 'preview' | 'card';
}

export interface DocumentEmbedNodeOptions {
  onOpenLink?: (targetPath: string) => void;
  renderEmbeddedDocument?: (params: EmbeddedDocumentRenderParams) => React.ReactNode;
  /** 兼容旧版仅支持嵌入数据库的回调 */
  renderEmbeddedDatabase?: (params: {
    targetPath: string;
    label: string;
    onOpenFull: () => void;
  }) => React.ReactNode;
}

/** 兼容旧版类型名 */
export type DatabaseEmbedNodeOptions = DocumentEmbedNodeOptions;

export function EmbedKindIcon({ kind, className }: { kind: ContentKind; className?: string }) {
  const cls = className ?? 'h-4 w-4 shrink-0 text-[var(--sidebar-icon)]';
  switch (kind) {
    case 'markdown':
      return (
        <svg
          viewBox="0 0 24 24"
          fill="none"
          stroke="currentColor"
          strokeWidth={1.75}
          strokeLinecap="round"
          strokeLinejoin="round"
          aria-hidden="true"
          className={cls}
        >
          <path d="M15 2H6a2 2 0 0 0-2 2v16a2 2 0 0 0 2 2h12a2 2 0 0 0 2-2V7Z" />
          <path d="M14 2v4a2 2 0 0 0 2 2h4" />
          <path d="M7.25 17.5V12L9.4 15L11.55 12V17.5" strokeWidth={1.5} />
          <path
            d="M13.45 12H14.65C15.95 12 16.75 13.05 16.75 14.75C16.75 16.45 15.95 17.5 14.65 17.5H13.45V12Z"
            strokeWidth={1.5}
          />
        </svg>
      );
    case 'database':
      return (
        <svg
          viewBox="0 0 24 24"
          fill="none"
          stroke="currentColor"
          strokeWidth={1.75}
          strokeLinecap="round"
          strokeLinejoin="round"
          aria-hidden="true"
          className={cls}
        >
          <rect x="4" y="2" width="16" height="20" rx="2" />
          <line x1="9.5" y1="8" x2="9.5" y2="22" />
          <line x1="4" y1="8" x2="20" y2="8" />
          <line x1="4" y1="15" x2="20" y2="15" />
        </svg>
      );
    case 'canvas':
      return (
        <svg
          viewBox="0 0 24 24"
          fill="none"
          stroke="currentColor"
          strokeWidth={1.75}
          strokeLinecap="round"
          strokeLinejoin="round"
          aria-hidden="true"
          className={cls}
        >
          <path d="M4 15.2V4a2 2 0 0 1 2-2h12a2 2 0 0 1 2 2v4.6" />
          <path d="M5.4 19.6c1.4-2.2 2.9-2.2 3.7-.3.7 1.7 2 1.7 3-.1" strokeWidth={1.65} />
          <path
            d="M20.2 12.6 15.2 17.6 12.8 18.1 13.3 15.7 18.3 10.7a1.34 1.34 0 0 1 1.9 1.9Z"
            fill="currentColor"
            stroke="none"
          />
        </svg>
      );
    case 'mindmap':
      return (
        <svg
          viewBox="0 0 24 24"
          fill="none"
          stroke="currentColor"
          strokeWidth={1.75}
          strokeLinecap="round"
          strokeLinejoin="round"
          aria-hidden="true"
          className={cls}
        >
          <rect x="4" y="2" width="16" height="20" rx="2" />
          <path d="M7.2 12H8.8" strokeWidth={1.65} />
          <path d="M8.8 12C9.6 9.3 10.7 8.2 12.2 8.2H16.6" strokeWidth={1.65} />
          <path d="M8.8 12C9.6 14.7 10.7 15.8 12.2 15.8H16.6" strokeWidth={1.65} />
          <path d="M12.2 12H16.6" strokeWidth={1.65} />
        </svg>
      );
    case 'document':
    default:
      return (
        <svg
          viewBox="0 0 24 24"
          fill="none"
          stroke="currentColor"
          strokeWidth={1.75}
          strokeLinecap="round"
          strokeLinejoin="round"
          aria-hidden="true"
          className={cls}
        >
          <path d="M15 2H6a2 2 0 0 0-2 2v16a2 2 0 0 0 2 2h12a2 2 0 0 0 2-2V7Z" />
          <path d="M14 2v4a2 2 0 0 0 2 2h4" />
          <path d="M8 9h2" />
          <path d="M8 13h8" />
          <path d="M8 17h8" />
        </svg>
      );
  }
}

function resolveEmbedContentKind(rawKind: unknown, targetPath: string): ContentKind {
  if (
    rawKind === 'document' ||
    rawKind === 'markdown' ||
    rawKind === 'database' ||
    rawKind === 'canvas' ||
    rawKind === 'mindmap'
  ) {
    return rawKind;
  }
  return (targetPath ? inferContentKindFromPath(targetPath) : null) ?? 'document';
}

type EmbedViewMode = 'preview' | 'card' | 'link';

function resolveEmbedViewMode(raw: unknown): EmbedViewMode {
  if (raw === 'card' || raw === 'link' || raw === 'preview') return raw;
  return 'preview';
}

function DocumentEmbedNodeView({ node, editor, extension, getPos, deleteNode, updateAttributes, selected }: NodeViewProps) {
  const targetPath = String(node.attrs.targetPath ?? '');
  const contentKind = resolveEmbedContentKind(node.attrs.contentKind, targetPath);
  const kindMeta = CONTENT_KIND_META[contentKind];
  const viewMode = resolveEmbedViewMode(node.attrs.viewMode);
  const defaultHeight = contentKind === 'canvas' || contentKind === 'mindmap' ? 420 : 380;
  const savedHeight = Number(node.attrs.height ?? defaultHeight);
  const label = String(
    node.attrs.label ?? (targetPath.split('/').pop() || kindMeta?.shortLabel || '文档')
  );
  const opts = extension.options as DocumentEmbedNodeOptions;

  const [dragHeight, setDragHeight] = useState<number | null>(null);
  const effectiveHeight = Math.max(220, Math.min(840, dragHeight ?? savedHeight));

  const handleOpenFull = () => {
    if (targetPath) opts.onOpenLink?.(targetPath);
  };

  const convertToInlineLink = () => {
    const pos = typeof getPos === 'function' ? getPos() : null;
    if (typeof pos !== 'number') {
      updateAttributes({ viewMode: 'link' });
      return;
    }
    editor
      .chain()
      .focus()
      .insertContentAt(
        { from: pos, to: pos + node.nodeSize },
        {
          type: 'paragraph',
          content: [
            {
              type: 'docRef',
              attrs: {
                targetPath,
                label,
                contentKind,
                embedHeight: savedHeight,
              },
            },
          ],
        }
      )
      .run();
  };

  const handleResizeMouseDown = (e: React.MouseEvent) => {
    e.preventDefault();
    e.stopPropagation();
    const startY = e.clientY;
    const startH = effectiveHeight;
    let latestH = startH;

    const onMove = (ev: MouseEvent) => {
      latestH = Math.max(220, Math.min(840, Math.round(startH + (ev.clientY - startY))));
      setDragHeight(latestH);
    };
    const onUp = () => {
      window.removeEventListener('mousemove', onMove);
      window.removeEventListener('mouseup', onUp);
      setDragHeight(null);
      if (latestH !== savedHeight) {
        updateAttributes({ height: latestH });
      }
    };
    window.addEventListener('mousemove', onMove);
    window.addEventListener('mouseup', onUp);
  };

  const viewButtons: Array<{
    id: EmbedViewMode;
    title: string;
    icon: React.ComponentType<{ className?: string; strokeWidth?: number }>;
  }> = [
    { id: 'preview', title: '预览视图', icon: AppWindow },
    { id: 'card', title: '卡片视图', icon: CreditCard },
    { id: 'link', title: '链接视图', icon: LinkMenuIcon },
  ];

  const actionControls = (
    <div
      className={`flex shrink-0 items-center gap-0.5 transition-opacity ${
        selected ? 'opacity-100' : 'opacity-0 group-hover:opacity-100 focus-within:opacity-100'
      }`}
    >
      {viewButtons.map((btn) => {
        const Icon = btn.icon;
        const active = viewMode === btn.id;
        return (
          <button
            key={btn.id}
            type="button"
            onClick={(e) => {
              e.stopPropagation();
              if (active) return;
              if (btn.id === 'link') {
                convertToInlineLink();
              } else {
                updateAttributes({ viewMode: btn.id });
              }
            }}
            title={btn.title}
            aria-label={btn.title}
            aria-pressed={active}
            className={`flex h-6 w-6 items-center justify-center rounded-md transition-colors cursor-pointer ${
              active
                ? 'bg-[var(--bg-hover)] text-[var(--fg-primary)]'
                : 'text-[var(--sidebar-icon)] hover:bg-[var(--bg-hover)] hover:text-[var(--fg-primary)]'
            }`}
          >
            <Icon className="h-3.5 w-3.5" strokeWidth={1.75} />
          </button>
        );
      })}
      <div className="mx-1 h-3.5 w-px bg-[var(--border-subtle)]" />
      <button
        type="button"
        onClick={(e) => {
          e.stopPropagation();
          handleOpenFull();
        }}
        title="在新标签页打开原文档"
        aria-label="在新标签页打开原文档"
        className="flex h-6 w-6 items-center justify-center rounded-md text-[var(--sidebar-icon)] transition-colors hover:bg-[var(--bg-hover)] hover:text-[var(--fg-primary)] cursor-pointer"
      >
        <ExternalLink className="h-3.5 w-3.5" strokeWidth={1.75} />
      </button>
      <button
        type="button"
        onClick={(e) => {
          e.stopPropagation();
          deleteNode();
        }}
        title="移除嵌入（不会删除原文档）"
        aria-label="移除嵌入"
        className="flex h-6 w-6 items-center justify-center rounded-md text-[var(--sidebar-icon)] transition-colors hover:bg-red-500/10 hover:text-red-500 cursor-pointer"
      >
        <Trash2 className="h-3.5 w-3.5" strokeWidth={1.75} />
      </button>
    </div>
  );

  const selectThisNode = () => {
    if (typeof getPos === 'function') {
      const pos = getPos();
      if (typeof pos === 'number') {
        const sel = editor.state.selection as { from: number; to: number; node?: unknown };
        const alreadySelected = Boolean(sel.node && sel.from === pos);
        if (!alreadySelected) {
          editor.commands.setNodeSelection(pos);
        }
      }
    }
  };

  if (viewMode === 'link') {
    return (
      <NodeViewWrapper
        as="div"
        contentEditable={false}
        onContextMenu={() => {
          selectThisNode();
        }}
        className="group my-2 inline-flex max-w-full items-center gap-1.5"
      >
        <button
          type="button"
          onClick={handleOpenFull}
          className="inline-flex min-w-0 cursor-pointer items-center gap-2 rounded-md px-1.5 py-0.5 text-left font-normal text-[var(--doc-accent,var(--accent))] transition-colors hover:bg-[var(--bg-hover)] hover:underline"
          style={{
            fontFamily: 'var(--doc-font-body, var(--font-ui))',
            fontSize: 'var(--doc-font-size, 15px)',
            lineHeight: 'inherit',
          }}
        >
          <EmbedKindIcon
            kind={contentKind}
            className="h-4 w-4 shrink-0 text-[var(--doc-accent,var(--accent))]"
          />
          <span className="truncate">{label}</span>
        </button>
        {actionControls}
      </NodeViewWrapper>
    );
  }

  if (viewMode === 'card') {
    const cardSnippet = opts.renderEmbeddedDocument
      ? opts.renderEmbeddedDocument({
          targetPath,
          label,
          contentKind,
          onOpenFull: handleOpenFull,
          viewMode: 'card',
        })
      : null;

    return (
      <NodeViewWrapper
        as="div"
        contentEditable={false}
        onClick={handleOpenFull}
        onContextMenu={() => {
          selectThisNode();
        }}
        className="group my-3 flex w-fit min-w-[260px] max-w-[min(420px,100%)] items-center justify-between gap-4 rounded-lg border border-[var(--doc-border,var(--border-default))] bg-[var(--bg-surface)] px-3.5 py-2.5 transition-colors hover:border-[var(--border-strong)] hover:bg-[var(--bg-elevated)] cursor-pointer"
      >
        <div className="flex min-w-0 flex-col">
          <div className="flex min-w-0 items-center gap-2">
            <EmbedKindIcon
              kind={contentKind}
              className="h-4 w-4 shrink-0 text-[var(--sidebar-icon)]"
            />
            <span
              className="truncate font-medium leading-snug text-[var(--fg-primary)]"
              style={{
                fontFamily: 'var(--doc-font-body, var(--font-ui))',
                fontSize: 'var(--doc-font-size, 15px)',
              }}
            >
              {label}
            </span>
            <span className="shrink-0 rounded-md border border-[var(--border-subtle)] bg-[var(--bg-app)] px-1.5 py-0.5 text-[10.5px] leading-none text-[var(--fg-muted)]">
              {kindMeta?.shortLabel ?? '文档'}
            </span>
          </div>
          {cardSnippet ? (
            <div className="mt-1 min-w-0 truncate pl-6 text-[12px] leading-snug text-[var(--fg-muted)] empty:hidden">
              {cardSnippet}
            </div>
          ) : null}
        </div>
        {actionControls}
      </NodeViewWrapper>
    );
  }

  const renderedBody = opts.renderEmbeddedDocument
    ? opts.renderEmbeddedDocument({
        targetPath,
        label,
        contentKind,
        onOpenFull: handleOpenFull,
        viewMode: 'preview',
      })
    : contentKind === 'database' && opts.renderEmbeddedDatabase
      ? opts.renderEmbeddedDatabase({
          targetPath,
          label,
          onOpenFull: handleOpenFull,
        })
      : null;

  return (
    <NodeViewWrapper
      as="div"
      contentEditable={false}
      className="group my-3.5 overflow-hidden rounded-lg border border-[var(--doc-border,var(--border-default))] bg-[var(--bg-surface)]"
    >
      <div
        onContextMenu={() => {
          selectThisNode();
        }}
        className="flex items-center justify-between gap-2 border-b border-[var(--border-subtle)] bg-[var(--bg-elevated)] px-3 py-1.5"
      >
        <div className="flex min-w-0 items-center gap-2">
          <EmbedKindIcon
            kind={contentKind}
            className="h-4 w-4 shrink-0 text-[var(--sidebar-icon)]"
          />
          <span
            className="truncate font-medium text-[var(--fg-primary)]"
            style={{
              fontFamily: 'var(--doc-font-body, var(--font-ui))',
              fontSize: 'var(--doc-font-size, 15px)',
            }}
          >
            {label}
          </span>
          <span className="shrink-0 rounded-md border border-[var(--border-subtle)] bg-[var(--bg-app)] px-1.5 py-0.5 text-[10.5px] leading-none text-[var(--fg-muted)]">
            {kindMeta?.shortLabel ?? '文档'}
          </span>
        </div>
        {actionControls}
      </div>

      <div
        className="relative flex w-full flex-col overflow-hidden bg-[var(--bg-surface)]"
        style={{ height: `${effectiveHeight}px` }}
      >
        {renderedBody ?? (
          <div className="flex flex-1 flex-col items-center justify-center gap-2 text-xs text-[var(--fg-muted)]">
            <EmbedKindIcon kind={contentKind} className="h-6 w-6 opacity-50" />
            <span
              style={{
                fontFamily: 'var(--doc-font-body, var(--font-ui))',
                fontSize: 'var(--doc-font-size, 15px)',
              }}
            >
              {label}
            </span>
            <button
              type="button"
              onClick={handleOpenFull}
              className="rounded-md border border-[var(--border-subtle)] px-2.5 py-1 text-[11px] text-[var(--fg-primary)] hover:bg-[var(--bg-hover)] cursor-pointer"
            >
              点击打开{kindMeta?.shortLabel ?? '文档'}
            </button>
          </div>
        )}
      </div>

      {/* 底部拖拽调节高度手柄 */}
      <div
        role="separator"
        aria-orientation="horizontal"
        title="拖拽调整嵌入窗口高度"
        onMouseDown={handleResizeMouseDown}
        className="group flex h-2 w-full cursor-ns-resize items-center justify-center border-t border-[var(--border-subtle)] bg-[var(--bg-elevated)] transition-colors hover:bg-[var(--bg-hover)]"
      >
        <div className="h-0.5 w-10 rounded-full bg-[var(--border-default)] transition-colors group-hover:bg-[var(--fg-muted)]" />
      </div>
    </NodeViewWrapper>
  );
}

export const DocumentEmbedNode = Node.create<DocumentEmbedNodeOptions>({
  name: 'documentEmbed',
  group: 'block',
  atom: true,
  draggable: true,

  addOptions() {
    return {
      onOpenLink: undefined,
      renderEmbeddedDocument: undefined,
      renderEmbeddedDatabase: undefined,
    };
  },

  addAttributes() {
    return {
      targetPath: { default: '' },
      label: { default: '' },
      contentKind: { default: '' },
      viewMode: { default: 'preview' },
      height: { default: 380 },
    };
  },

  parseHTML() {
    return [{ tag: 'div[data-sedge-doc-embed]' }];
  },

  renderHTML({ HTMLAttributes }) {
    return ['div', mergeAttributes(HTMLAttributes, { 'data-sedge-doc-embed': '' })];
  },

  addNodeView() {
    return ReactNodeViewRenderer(DocumentEmbedNodeView);
  },
});

/** 兼容旧版 .doc.json 中已保存的 databaseEmbed 节点 */
export const DatabaseEmbedNode = Node.create<DocumentEmbedNodeOptions>({
  name: 'databaseEmbed',
  group: 'block',
  atom: true,
  draggable: true,

  addOptions() {
    return {
      onOpenLink: undefined,
      renderEmbeddedDocument: undefined,
      renderEmbeddedDatabase: undefined,
    };
  },

  addAttributes() {
    return {
      targetPath: { default: '' },
      label: { default: '' },
      contentKind: { default: 'database' },
      viewMode: { default: 'preview' },
      height: { default: 380 },
    };
  },

  parseHTML() {
    return [{ tag: 'div[data-sedge-db-embed]' }];
  },

  renderHTML({ HTMLAttributes }) {
    return ['div', mergeAttributes(HTMLAttributes, { 'data-sedge-db-embed': '' })];
  },

  addNodeView() {
    return ReactNodeViewRenderer(DocumentEmbedNodeView);
  },
});

/* ============================================================================
   6. ActionButton 交互按钮块节点（打开超链接 / 创建副本）
   ============================================================================ */
export interface ActionButtonNodeOptions {
  onDuplicateDocument?: () => void;
}

export type ActionButtonKind = 'link' | 'duplicate';
export type ActionButtonColorId =
  | 'red-soft'
  | 'orange-soft'
  | 'green-soft'
  | 'cyan-soft'
  | 'blue-soft'
  | 'pink-soft'
  | 'purple-soft'
  | 'gray-soft'
  | 'red'
  | 'orange'
  | 'green'
  | 'cyan'
  | 'blue'
  | 'pink'
  | 'purple'
  | 'dark';

export interface ActionButtonColorPreset {
  readonly id: ActionButtonColorId;
  readonly label: string;
  readonly swatch: string;
  readonly swatchBorder: string;
  readonly activeRing: string;
  readonly buttonStyle: React.CSSProperties;
}

export const ACTION_BUTTON_COLORS: readonly ActionButtonColorPreset[] = [
  // Row 1: 8 浅色柔彩按钮
  {
    id: 'red-soft',
    label: '浅红',
    swatch: '#fde4e4',
    swatchBorder: '#f7c5c5',
    activeRing: '#ef4444',
    buttonStyle: { backgroundColor: '#fde4e4', borderColor: '#f5bcbc', color: '#c82d2d' },
  },
  {
    id: 'orange-soft',
    label: '浅橙',
    swatch: '#feebd6',
    swatchBorder: '#f9d3ab',
    activeRing: '#f97316',
    buttonStyle: { backgroundColor: '#feebd6', borderColor: '#f7c998', color: '#c45508' },
  },
  {
    id: 'green-soft',
    label: '浅绿',
    swatch: '#d7f7e7',
    swatchBorder: '#aaeac9',
    activeRing: '#10b981',
    buttonStyle: { backgroundColor: '#d7f7e7', borderColor: '#9be4be', color: '#0c7c4d' },
  },
  {
    id: 'cyan-soft',
    label: '浅青',
    swatch: '#d6f7fc',
    swatchBorder: '#a8eaf4',
    activeRing: '#06b6d4',
    buttonStyle: { backgroundColor: '#d6f7fc', borderColor: '#97e3f0', color: '#0a7a91' },
  },
  {
    id: 'blue-soft',
    label: '浅蓝',
    swatch: '#e3ecfd',
    swatchBorder: '#b8cffb',
    activeRing: '#2563eb',
    buttonStyle: { backgroundColor: '#e3ecfd', borderColor: '#b0c9fb', color: '#1d56d8' },
  },
  {
    id: 'pink-soft',
    label: '浅粉',
    swatch: '#fae1ee',
    swatchBorder: '#f2bdd8',
    activeRing: '#ec4899',
    buttonStyle: { backgroundColor: '#fae1ee', borderColor: '#efb0d1', color: '#be2672' },
  },
  {
    id: 'purple-soft',
    label: '浅紫',
    swatch: '#ebe6fd',
    swatchBorder: '#d2c8fb',
    activeRing: '#7c3aed',
    buttonStyle: { backgroundColor: '#ebe6fd', borderColor: '#c9bdf9', color: '#5f35d4' },
  },
  {
    id: 'gray-soft',
    label: '浅灰',
    swatch: '#efefef',
    swatchBorder: '#d9dce1',
    activeRing: '#4b5563',
    buttonStyle: {
      backgroundColor: 'var(--bg-muted)',
      borderColor: 'var(--border-default)',
      color: 'var(--fg-primary)',
    },
  },
  // Row 2: 8 深色实心按钮
  {
    id: 'red',
    label: '红色',
    swatch: '#f52e31',
    swatchBorder: '#f52e31',
    activeRing: '#b91c1c',
    buttonStyle: { backgroundColor: '#f52e31', borderColor: '#e22326', color: '#ffffff' },
  },
  {
    id: 'orange',
    label: '橙色',
    swatch: '#fb6404',
    swatchBorder: '#fb6404',
    activeRing: '#c2410c',
    buttonStyle: { backgroundColor: '#fb6404', borderColor: '#e65800', color: '#ffffff' },
  },
  {
    id: 'green',
    label: '绿色',
    swatch: '#00a968',
    swatchBorder: '#00a968',
    activeRing: '#047857',
    buttonStyle: { backgroundColor: '#00a968', borderColor: '#00935a', color: '#ffffff' },
  },
  {
    id: 'cyan',
    label: '青色',
    swatch: '#00b1d2',
    swatchBorder: '#00b1d2',
    activeRing: '#0e7490',
    buttonStyle: { backgroundColor: '#00b1d2', borderColor: '#009bb9', color: '#ffffff' },
  },
  {
    id: 'blue',
    label: '蓝色',
    swatch: '#327cf6',
    swatchBorder: '#327cf6',
    activeRing: '#1d4ed8',
    buttonStyle: { backgroundColor: '#327cf6', borderColor: '#256de4', color: '#ffffff' },
  },
  {
    id: 'pink',
    label: '粉色',
    swatch: '#f02f8b',
    swatchBorder: '#f02f8b',
    activeRing: '#be185d',
    buttonStyle: { backgroundColor: '#f02f8b', borderColor: '#db227b', color: '#ffffff' },
  },
  {
    id: 'purple',
    label: '紫色',
    swatch: '#8b45f9',
    swatchBorder: '#8b45f9',
    activeRing: '#6d28d9',
    buttonStyle: { backgroundColor: '#8b45f9', borderColor: '#7933e6', color: '#ffffff' },
  },
  {
    id: 'dark',
    label: '深灰',
    swatch: '#2d3135',
    swatchBorder: '#2d3135',
    activeRing: '#111827',
    buttonStyle: { backgroundColor: '#2d3135', borderColor: '#1f2326', color: '#ffffff' },
  },
];

const LEGACY_BUTTON_COLOR_MAP: Record<string, ActionButtonColorId> = {
  default: 'blue-soft',
  amber: 'orange',
  rose: 'red',
};

export function getActionButtonColorPreset(color: unknown): ActionButtonColorPreset {
  const raw = String(color ?? 'blue-soft');
  const key = LEGACY_BUTTON_COLOR_MAP[raw] ?? raw;
  return (
    ACTION_BUTTON_COLORS.find((item) => item.id === key) ??
    ACTION_BUTTON_COLORS.find((item) => item.id === 'blue-soft')!
  );
}

function normalizeActionUrl(raw: string): string {
  const trimmed = raw.trim();
  if (!trimmed) return '';
  if (/^[a-zA-Z][a-zA-Z0-9+.-]*:/.test(trimmed)) return trimmed;
  return `https://${trimmed}`;
}

function ActionButtonNodeView({ node, updateAttributes, editor, extension, getPos }: NodeViewProps) {
  const opts = extension.options as ActionButtonNodeOptions;
  const buttonType: ActionButtonKind = node.attrs.buttonType === 'duplicate' ? 'duplicate' : 'link';
  const defaultLabel = buttonType === 'duplicate' ? '创建副本' : '打开超链接';
  const label = String(node.attrs.label || defaultLabel);
  const url = String(node.attrs.url ?? '');
  const colorPreset = getActionButtonColorPreset(node.attrs.color);

  const [configOpen, setConfigOpen] = useState(false);
  const [typeMenuOpen, setTypeMenuOpen] = useState(false);
  const [draftType, setDraftType] = useState<ActionButtonKind>(buttonType);
  const [draftLabel, setDraftLabel] = useState(label);
  const [draftColor, setDraftColor] = useState<ActionButtonColorId>(colorPreset.id);
  const [draftUrl, setDraftUrl] = useState(url);
  const [urlError, setUrlError] = useState<string | null>(null);
  const [hint, setHint] = useState<string | null>(null);
  const wrapRef = useRef<HTMLDivElement | null>(null);
  const urlInputRef = useRef<HTMLInputElement | null>(null);

  useEffect(() => {
    if (!configOpen) {
      setTypeMenuOpen(false);
      return;
    }
    const onDown = (e: MouseEvent) => {
      if (wrapRef.current && !wrapRef.current.contains(e.target as globalThis.Node)) {
        setConfigOpen(false);
      }
    };
    const onKey = (e: KeyboardEvent) => {
      if (e.key === 'Escape') setConfigOpen(false);
    };
    window.addEventListener('mousedown', onDown);
    window.addEventListener('keydown', onKey);
    return () => {
      window.removeEventListener('mousedown', onDown);
      window.removeEventListener('keydown', onKey);
    };
  }, [configOpen]);

  useEffect(() => {
    if (!hint) return;
    const timer = window.setTimeout(() => setHint(null), 2200);
    return () => window.clearTimeout(timer);
  }, [hint]);

  const openConfig = () => {
    setDraftType(buttonType);
    setDraftLabel(label);
    setDraftColor(colorPreset.id);
    setDraftUrl(url);
    setUrlError(null);
    setTypeMenuOpen(false);
    setConfigOpen(true);
    requestAnimationFrame(() => urlInputRef.current?.focus());
  };

  const saveConfig = () => {
    let nextUrl = '';
    if (draftType === 'link') {
      const normalized = normalizeLinkHref(draftUrl);
      if (!normalized) {
        setUrlError(draftUrl.trim() ? LINK_RULE_HINT : '请输入链接地址');
        requestAnimationFrame(() => urlInputRef.current?.focus());
        return;
      }
      nextUrl = normalized;
    }
    const nextLabel = draftLabel.trim() || (draftType === 'duplicate' ? '创建副本' : '打开超链接');
    updateAttributes({
      buttonType: draftType,
      label: nextLabel,
      color: draftColor,
      url: nextUrl,
    });
    setUrlError(null);
    setConfigOpen(false);
  };

  const handlePrimaryClick = () => {
    if (buttonType === 'link') {
      const target = normalizeLinkHref(url);
      if (!target) {
        if (editor.isEditable) {
          openConfig();
        } else {
          setHint('未设置链接');
        }
        return;
      }
      openExternalUrl(target);
      return;
    }
    if (opts.onDuplicateDocument) {
      opts.onDuplicateDocument();
    } else {
      setHint('暂未绑定副本操作');
    }
  };

  const selectThisNode = () => {
    if (typeof getPos === 'function') {
      const pos = getPos();
      if (typeof pos === 'number') {
        const sel = editor.state.selection as { from: number; to: number; node?: unknown };
        const alreadySelected = Boolean(sel.node && sel.from === pos);
        if (!alreadySelected) {
          editor.commands.setNodeSelection(pos);
        }
      }
    }
  };

  return (
    <NodeViewWrapper
      className="my-2"
      data-block-id={node.attrs.blockId ?? undefined}
      onContextMenu={() => {
        selectThisNode();
      }}
      contentEditable={false}
    >
      <div ref={wrapRef} className="group/action-btn relative inline-flex items-center gap-1.5">
        <button
          type="button"
          onClick={handlePrimaryClick}
          style={colorPreset.buttonStyle}
          className="inline-flex items-center gap-1.5 rounded-lg border px-3 py-1.5 text-[13px] font-medium shadow-xs transition-[filter] hover:brightness-95 cursor-pointer"
          title={buttonType === 'link' && url ? normalizeActionUrl(url) : undefined}
        >
          {buttonType === 'duplicate' ? (
            <Copy className="h-3.5 w-3.5 shrink-0 opacity-85" />
          ) : (
            <ExternalLink className="h-3.5 w-3.5 shrink-0 opacity-85" />
          )}
          <span>{label}</span>
        </button>

        {editor.isEditable && !configOpen && (
          <div
            onMouseDown={(e) => e.stopPropagation()}
            className="pointer-events-none invisible absolute bottom-full left-1/2 z-30 -translate-x-1/2 pb-1.5 opacity-0 transition-opacity duration-150 group-hover/action-btn:pointer-events-auto group-hover/action-btn:visible group-hover/action-btn:opacity-100"
          >
            <div className="flex items-center gap-1 rounded-xl border border-[var(--border-default)] bg-[var(--bg-elevated)] p-1.5 text-[var(--fg-primary)] shadow-[var(--shadow-lg)]">
              <button
                type="button"
                onClick={openConfig}
                title="编辑"
                aria-label="编辑"
                className="flex h-8 w-8 items-center justify-center rounded-lg transition-colors hover:bg-[var(--bg-hover)] cursor-pointer"
              >
                <Pencil className="h-[18px] w-[18px]" />
              </button>
            </div>
          </div>
        )}

        {hint && (
          <span className="text-[12px] text-[var(--fg-muted)]">{hint}</span>
        )}

        {configOpen && (
          <div
            onMouseDown={(e) => e.stopPropagation()}
            className="absolute left-0 top-full z-40 mt-1.5 w-[272px] rounded-xl border border-[var(--border-default)] bg-[var(--bg-elevated)] p-3 font-[family-name:var(--font-ui)] text-[var(--fg-primary)] shadow-[var(--shadow-lg)]"
          >
            <div className="space-y-2.5">
              <label className="block space-y-1">
                <span className="block text-xs font-medium text-[var(--fg-secondary)]">按钮文字</span>
                <input
                  type="text"
                  value={draftLabel}
                  onChange={(e) => setDraftLabel(e.target.value)}
                  onKeyDown={(e) => {
                    if (e.key === 'Enter') saveConfig();
                  }}
                  placeholder={draftType === 'duplicate' ? '创建副本' : '打开超链接'}
                  className="h-8 w-full rounded-lg border border-[var(--border-default)] bg-[var(--bg-surface)] px-2.5 text-[12.5px] text-[var(--fg-primary)] outline-none placeholder:text-[var(--fg-muted)] focus:border-[var(--accent)]"
                />
              </label>

              <div className="space-y-1">
                <span className="block text-xs font-medium text-[var(--fg-secondary)]">按钮颜色</span>
                <div className="grid grid-cols-8 gap-1.5">
                  {ACTION_BUTTON_COLORS.map((preset) => {
                    const active = draftColor === preset.id;
                    return (
                      <button
                        key={preset.id}
                        type="button"
                        onClick={() => setDraftColor(preset.id)}
                        title={preset.label}
                        aria-label={preset.label}
                        style={{
                          backgroundColor: preset.swatch,
                          borderColor: active ? preset.activeRing : preset.swatchBorder,
                        }}
                        className={`h-6 w-6 rounded-md transition-transform cursor-pointer ${
                          active ? 'border-2' : 'border hover:scale-105'
                        }`}
                      />
                    );
                  })}
                </div>
              </div>

              <div className="space-y-1">
                <span className="block text-xs font-medium text-[var(--fg-secondary)]">执行操作</span>
                <div className="relative">
                  <button
                    type="button"
                    onClick={() => setTypeMenuOpen((v) => !v)}
                    className={`flex h-8 w-full items-center justify-between rounded-lg border bg-[var(--bg-surface)] px-2.5 text-[12.5px] text-[var(--fg-primary)] transition-colors hover:bg-[var(--bg-hover)] cursor-pointer ${
                      typeMenuOpen ? 'border-[var(--accent)]' : 'border-[var(--border-default)]'
                    }`}
                  >
                    <span>{draftType === 'duplicate' ? '创建副本' : '打开超链接'}</span>
                    <ChevronDown
                      className={`h-3.5 w-3.5 text-[var(--fg-muted)] transition-transform ${
                        typeMenuOpen ? 'rotate-180' : ''
                      }`}
                    />
                  </button>
                  {typeMenuOpen && (
                    <div className="absolute left-0 right-0 top-full z-50 mt-1 rounded-xl border border-[var(--border-default)] bg-[var(--bg-elevated)] p-1 shadow-[var(--shadow-lg)]">
                      {(
                        [
                          { value: 'link', label: '打开超链接' },
                          { value: 'duplicate', label: '创建副本' },
                        ] as const
                      ).map((opt) => {
                        const selected = draftType === opt.value;
                        return (
                          <button
                            key={opt.value}
                            type="button"
                            onClick={() => {
                              setDraftType(opt.value);
                              setUrlError(null);
                              if (draftLabel === '打开超链接' || draftLabel === '创建副本' || !draftLabel.trim()) {
                                setDraftLabel(opt.label);
                              }
                              setTypeMenuOpen(false);
                            }}
                            className={`flex w-full items-center justify-between rounded-lg px-2.5 py-1.5 text-left text-[12.5px] transition-colors cursor-pointer ${
                              selected
                                ? 'bg-[var(--accent-soft)] font-medium text-[var(--fg-primary)]'
                                : 'text-[var(--fg-primary)] hover:bg-[var(--bg-hover)]'
                            }`}
                          >
                            <span>{opt.label}</span>
                            {selected && <Check className="h-3.5 w-3.5 text-[var(--accent)]" />}
                          </button>
                        );
                      })}
                    </div>
                  )}
                </div>
              </div>

              {draftType === 'link' && (
                <label className="block space-y-1">
                  <span className="block text-xs font-medium text-[var(--fg-secondary)]">超链接地址</span>
                  <input
                    ref={urlInputRef}
                    type="text"
                    value={draftUrl}
                    onChange={(e) => {
                      setDraftUrl(e.target.value);
                      if (urlError) setUrlError(null);
                    }}
                    onKeyDown={(e) => {
                      if (e.key === 'Enter') saveConfig();
                    }}
                    placeholder="请输入链接地址"
                    className={`h-8 w-full rounded-lg border bg-[var(--bg-surface)] px-2.5 text-[12.5px] text-[var(--fg-primary)] outline-none placeholder:text-[var(--fg-muted)] ${
                      urlError
                        ? 'border-[var(--danger)] focus:border-[var(--danger)]'
                        : 'border-[var(--border-default)] focus:border-[var(--accent)]'
                    }`}
                  />
                  {urlError && (
                    <span className="block text-[11px] leading-snug text-[var(--danger)]">
                      {urlError}
                    </span>
                  )}
                </label>
              )}
            </div>

            <div className="mt-3 flex items-center justify-end gap-1.5">
              <button
                type="button"
                onClick={() => setConfigOpen(false)}
                className="h-7 rounded-lg border border-[var(--border-default)] bg-[var(--bg-surface)] px-3 text-xs font-medium text-[var(--fg-primary)] hover:bg-[var(--bg-hover)] cursor-pointer"
              >
                取消
              </button>
              <button
                type="button"
                onClick={saveConfig}
                className={`h-7 rounded-lg bg-[var(--accent)] px-3 text-xs font-medium text-[var(--accent-fg)] transition-opacity cursor-pointer ${
                  draftType === 'link' && !normalizeLinkHref(draftUrl)
                    ? 'opacity-45 hover:opacity-60'
                    : 'hover:opacity-90'
                }`}
              >
                确定
              </button>
            </div>
          </div>
        )}
      </div>
    </NodeViewWrapper>
  );
}

export const ActionButtonNode = Node.create<ActionButtonNodeOptions>({
  name: 'actionButton',
  group: 'block',
  atom: true,
  draggable: true,

  addOptions() {
    return {
      onDuplicateDocument: undefined,
    };
  },

  addAttributes() {
    return {
      buttonType: {
        default: 'link',
        parseHTML: (el) =>
          el.getAttribute('data-button-type') || el.getAttribute('buttonType') || 'link',
      },
      label: {
        default: '打开超链接',
        parseHTML: (el) =>
          el.getAttribute('data-label') || el.getAttribute('label') || '打开超链接',
      },
      color: {
        default: 'blue-soft',
        parseHTML: (el) =>
          el.getAttribute('data-color') || el.getAttribute('color') || 'blue-soft',
      },
      url: {
        default: '',
        parseHTML: (el) => el.getAttribute('data-url') || el.getAttribute('url') || '',
      },
    };
  },

  parseHTML() {
    return [{ tag: 'div[data-sedge-action-button]' }];
  },

  renderHTML({ HTMLAttributes }) {
    return ['div', mergeAttributes(HTMLAttributes, { 'data-sedge-action-button': '' })];
  },

  addNodeView() {
    return ReactNodeViewRenderer(ActionButtonNodeView);
  },
});
