import React, { createContext, useContext, useEffect, useMemo, useRef, useState } from 'react';
import { Extension, InputRule, Node, mergeAttributes } from '@tiptap/core';
import { Plugin, PluginKey, TextSelection } from '@tiptap/pm/state';
import {
  NodeViewContent,
  NodeViewWrapper,
  ReactNodeViewRenderer,
  type NodeViewProps,
} from '@tiptap/react';
import CodeBlock from '@tiptap/extension-code-block';
import katex from 'katex';
import {
  AlertTriangle,
  AlignCenter,
  AlignLeft,
  AlignRight,
  Check,
  ChevronDown,
  ChevronRight,
  Code2,
  Copy,
  Download,
  Eye,
  FileArchive,
  FileAudio,
  FileSpreadsheet,
  FileText,
  FileVideo,
  Flame,
  Info,
  Lightbulb,
  MessageSquareText,
  Paperclip,
  Sparkles,
  Sigma,
  Trash2,
} from 'lucide-react';
import { extractAssetSubPathFromRef } from '@sedge/core';
import { highlightRichCodeBlock } from '../shiki-highlighter';
import { DocEmojiView, EmojiPickerPopover } from '../EmojiPickerPopover';

export const RichDocColorSchemeContext = createContext<'light' | 'dark'>('light');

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
  'sedgeImage',
  'sedgeVideo',
  'sedgeFile',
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

          return modified ? tr.setMeta('addToHistory', false) : null;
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
    light: { bg: '#fff6e8', border: '#f7d5a8', dot: '#f59e0b' },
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

function HighlightBlockNodeView({ node, updateAttributes, editor }: NodeViewProps) {
  const colorScheme = useContext(RichDocColorSchemeContext);
  const rawColor = String(node.attrs.color ?? 'amber');
  const colorKey: HighlightColorKey =
    rawColor in HIGHLIGHT_BLOCK_PALETTES ? (rawColor as HighlightColorKey) : 'amber';
  const palette = HIGHLIGHT_BLOCK_PALETTES[colorKey][colorScheme];
  const emoji = String(node.attrs.emoji ?? '🐵');
  const [pickerOpen, setPickerOpen] = useState(false);
  const [emojiStyle, setEmojiStyle] = useState<'fluent' | 'system'>(() =>
    document.documentElement.dataset.emojiStyle === 'system' ? 'system' : 'fluent'
  );
  const pickerRef = useRef<HTMLDivElement | null>(null);

  useEffect(() => {
    const onStyleChanged = (e: Event) => {
      const detail = (e as CustomEvent<'fluent' | 'system'>).detail;
      setEmojiStyle(detail === 'system' ? 'system' : 'fluent');
    };
    window.addEventListener('sedge:emoji-style-changed', onStyleChanged);
    return () => window.removeEventListener('sedge:emoji-style-changed', onStyleChanged);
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

  return (
    <NodeViewWrapper
      className="sedge-rt-highlight group/hl relative"
      style={{ backgroundColor: palette.bg, borderColor: palette.border }}
      data-block-id={node.attrs.blockId ?? undefined}
    >
      <div ref={pickerRef} className="sedge-rt-highlight-emoji-wrap relative" contentEditable={false}>
        <button
          type="button"
          disabled={!editor.isEditable}
          onClick={() => {
            if (!editor.isEditable) return;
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

      {editor.isEditable && (
        <div
          contentEditable={false}
          className="absolute right-2.5 top-2 flex items-center gap-1 rounded-full bg-[var(--bg-elevated)]/90 px-1.5 py-1 opacity-0 shadow-xs ring-1 ring-[var(--border-subtle)] transition-opacity group-hover/hl:opacity-100"
        >
          {(Object.keys(HIGHLIGHT_BLOCK_PALETTES) as HighlightColorKey[]).map((key) => {
            const swatch = HIGHLIGHT_BLOCK_PALETTES[key][colorScheme];
            const active = key === colorKey;
            return (
              <button
                key={key}
                type="button"
                title={HIGHLIGHT_BLOCK_PALETTES[key].label}
                onMouseDown={(e) => e.preventDefault()}
                onClick={() => updateAttributes({ color: key })}
                style={{ backgroundColor: swatch.dot }}
                className={`h-3.5 w-3.5 rounded-full transition-transform cursor-pointer ${
                  active ? 'scale-110 ring-2 ring-[var(--fg-primary)]/40 ring-offset-1' : 'opacity-75 hover:opacity-100'
                }`}
              />
            );
          })}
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
   2. Details 折叠详情块节点
   ============================================================================ */
function DetailsNodeView({ node, updateAttributes, editor }: NodeViewProps) {
  const attrOpen = Boolean(node.attrs.open ?? true);
  const [localReadOnlyOpen, setLocalReadOnlyOpen] = useState(attrOpen);
  const isOpen = editor.isEditable ? attrOpen : localReadOnlyOpen;
  const summary = String(node.attrs.summary ?? '点击展开详情');

  return (
    <NodeViewWrapper
      className="sedge-rt-details"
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
          className="flex h-5 w-5 shrink-0 items-center justify-center rounded hover:bg-[var(--bg-hover)] cursor-pointer"
          aria-label={isOpen ? '折叠详情块' : '展开详情块'}
        >
          {isOpen ? (
            <ChevronDown className="h-3.5 w-3.5" />
          ) : (
            <ChevronRight className="h-3.5 w-3.5" />
          )}
        </button>
        <input
          type="text"
          value={summary}
          readOnly={!editor.isEditable}
          onChange={(e) => updateAttributes({ summary: e.target.value })}
          placeholder="输入折叠标题…"
          className="min-w-0 flex-1 bg-transparent text-[13.5px] font-medium outline-none"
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
      summary: { default: '折叠详情标题' },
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
   3. MathBlock 数学公式块（KaTeX 渲染）
   ============================================================================ */
function MathBlockNodeView({ node, updateAttributes, editor }: NodeViewProps) {
  const latex = String(node.attrs.latex ?? '');
  const [editing, setEditing] = useState(!latex);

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
      className="sedge-rt-math"
      data-block-id={node.attrs.blockId ?? undefined}
      contentEditable={false}
    >
      <div className="flex items-center justify-between border-b border-[var(--border-subtle)] px-3 py-1.5 text-[11px] text-[var(--fg-muted)]">
        <span className="inline-flex items-center gap-1 font-medium">
          <Sigma className="h-3.5 w-3.5" />
          LaTeX 数学公式块
        </span>
        {editor.isEditable && (
          <button
            type="button"
            onClick={() => setEditing((v) => !v)}
            className="rounded px-1.5 py-0.5 hover:bg-[var(--bg-hover)] hover:text-[var(--fg-primary)] cursor-pointer"
          >
            {editing ? '完成渲染' : '编辑公式'}
          </button>
        )}
      </div>

      {editing && editor.isEditable ? (
        <div className="p-3">
          <textarea
            value={latex}
            onChange={(e) => updateAttributes({ latex: e.target.value })}
            rows={2}
            placeholder="输入 LaTeX 公式，例如 \int_0^\infty e^{-x^2} dx = \frac{\sqrt{\pi}}{2}"
            className="w-full resize-y rounded-md border border-[var(--border-default)] bg-[var(--bg-surface)] p-2 font-[var(--font-mono)] text-xs outline-none focus:border-[var(--accent)]"
          />
        </div>
      ) : null}

      {rendered.html !== null ? (
        <div
          onClick={() => editor.isEditable && setEditing(true)}
          className="overflow-x-auto px-4 py-3 text-center cursor-pointer"
          dangerouslySetInnerHTML={{ __html: rendered.html }}
        />
      ) : (
        <div
          onClick={() => editor.isEditable && setEditing(true)}
          className="overflow-x-auto px-4 py-3 text-center font-[var(--font-mono)] text-xs text-[var(--danger)] cursor-pointer"
        >
          {rendered.error}: {latex}
        </div>
      )}
    </NodeViewWrapper>
  );
}

export const MathBlockNode = Node.create({
  name: 'mathBlock',
  group: 'block',
  atom: true,

  addAttributes() {
    return {
      latex: { default: 'E = mc^2' },
    };
  },

  parseHTML() {
    return [{ tag: 'div[data-sedge-math]' }];
  },

  renderHTML({ HTMLAttributes }) {
    return ['div', mergeAttributes(HTMLAttributes, { 'data-sedge-math': '' })];
  },

  addNodeView() {
    return ReactNodeViewRenderer(MathBlockNodeView);
  },
});

/* ============================================================================
   4. SedgeImageNode 图片/附件块（仅存相对路径，绝不写 Base64）
   ============================================================================ */
export interface SedgeImageNodeOptions {
  resolveAssetUrl?: (assetSubPath: string) => Promise<string | null>;
}

function SedgeImageNodeView({
  node,
  updateAttributes,
  editor,
  extension,
  selected,
  deleteNode,
}: NodeViewProps) {
  const assetPath = String(node.attrs.assetPath ?? '');
  const caption = String(node.attrs.caption ?? '');
  const widthPercent = Number(node.attrs.widthPercent ?? 100);
  const align = (node.attrs.align as 'left' | 'center' | 'right') || 'center';
  const [resolvedSrc, setResolvedSrc] = useState<string | null>(null);
  const [loadFailed, setLoadFailed] = useState(false);
  const [draggingWidth, setDraggingWidth] = useState<number | null>(null);
  const [active, setActive] = useState(false);
  const [editingCaption, setEditingCaption] = useState(false);
  const [captionDraft, setCaptionDraft] = useState(caption);
  const figureRef = React.useRef<HTMLDivElement | null>(null);
  const captionInputRef = React.useRef<HTMLInputElement | null>(null);

  useEffect(() => {
    if (!editingCaption) {
      setCaptionDraft(caption);
    }
  }, [caption, editingCaption]);

  const openCaptionEditor = () => {
    if (!editor.isEditable) return;
    setActive(true);
    setCaptionDraft(caption);
    setEditingCaption(true);
    window.requestAnimationFrame(() => {
      captionInputRef.current?.focus();
      captionInputRef.current?.select();
    });
  };

  const commitCaption = () => {
    const trimmed = captionDraft.trim();
    setEditingCaption(false);
    if (trimmed !== caption) {
      updateAttributes({ caption: trimmed });
    }
  };

  const resolver = (extension.options as SedgeImageNodeOptions).resolveAssetUrl;

  useEffect(() => {
    let cancelled = false;
    setLoadFailed(false);
    if (!assetPath) {
      setResolvedSrc(null);
      return;
    }
    if (/^https?:\/\//i.test(assetPath)) {
      setResolvedSrc(assetPath);
      return;
    }
    const subPath = extractAssetSubPathFromRef(assetPath);
    if (!subPath || !resolver) {
      setLoadFailed(true);
      return;
    }
    void resolver(subPath)
      .then((url) => {
        if (!cancelled) {
          if (url) setResolvedSrc(url);
          else setLoadFailed(true);
        }
      })
      .catch(() => {
        if (!cancelled) setLoadFailed(true);
      });
    return () => {
      cancelled = true;
    };
  }, [assetPath, resolver]);

  useEffect(() => {
    if (!active) return;
    const onDocDown = (e: MouseEvent) => {
      if (figureRef.current && !figureRef.current.contains(e.target as globalThis.Node)) {
        setActive(false);
      }
    };
    document.addEventListener('mousedown', onDocDown);
    return () => document.removeEventListener('mousedown', onDocDown);
  }, [active]);

  const startCornerResize = (corner: 'nw' | 'ne' | 'sw' | 'se', e: React.MouseEvent) => {
    if (!editor.isEditable) return;
    e.preventDefault();
    e.stopPropagation();
    setActive(true);

    const containerEl = figureRef.current?.parentElement;
    const containerWidth = containerEl?.getBoundingClientRect().width || 680;
    const startX = e.clientX;
    const startPct = widthPercent;
    const isLeft = corner === 'nw' || corner === 'sw';
    const multiplier = align === 'center' ? 2 : 1;
    let latestPct = startPct;

    const onMouseMove = (moveEvent: MouseEvent) => {
      const deltaX = moveEvent.clientX - startX;
      const signedDelta = isLeft ? -deltaX : deltaX;
      const deltaPct = ((signedDelta * multiplier) / containerWidth) * 100;
      latestPct = Math.round(Math.min(100, Math.max(15, startPct + deltaPct)));
      setDraggingWidth(latestPct);
    };

    const onMouseUp = () => {
      window.removeEventListener('mousemove', onMouseMove);
      window.removeEventListener('mouseup', onMouseUp);
      setDraggingWidth(null);
      if (latestPct !== startPct) {
        updateAttributes({ widthPercent: latestPct });
      }
    };

    window.addEventListener('mousemove', onMouseMove);
    window.addEventListener('mouseup', onMouseUp);
  };

  const displayWidth = draggingWidth ?? widthPercent;
  const isSelected = selected || active || draggingWidth !== null;
  const alignClass = align === 'left' ? 'mr-auto' : align === 'right' ? 'ml-auto' : 'mx-auto';
  const presets = [25, 50, 75, 100] as const;

  return (
    <NodeViewWrapper
      className="sedge-rt-image-figure my-3"
      data-block-id={node.attrs.blockId ?? undefined}
      contentEditable={false}
    >
      <div
        ref={figureRef}
        onClick={() => setActive(true)}
        className={`group relative flex flex-col ${alignClass}`}
        style={{ width: `${displayWidth}%` }}
      >
        {/* 顶部悬浮快捷调节工具条 */}
        {editor.isEditable && resolvedSrc && (
          <div
            onMouseDown={(e) => e.stopPropagation()}
            className={`absolute -top-11 left-1/2 z-20 flex -translate-x-1/2 items-center gap-0.5 whitespace-nowrap rounded-lg border border-[var(--border-default)] bg-[var(--bg-elevated)] px-1.5 py-1 text-[12px] text-[var(--fg-primary)] shadow-[var(--shadow-lg)] transition-opacity ${
              isSelected ? 'opacity-100 pointer-events-auto' : 'opacity-0 pointer-events-none group-hover:opacity-100 group-hover:pointer-events-auto'
            }`}
          >
            <button
              type="button"
              title="左对齐"
              onClick={() => updateAttributes({ align: 'left' })}
              className={`flex h-6 w-6 items-center justify-center rounded transition-colors cursor-pointer ${
                align === 'left' ? 'bg-[var(--bg-hover)] text-[var(--fg-primary)]' : 'text-[var(--fg-secondary)] hover:bg-[var(--bg-hover)]'
              }`}
            >
              <AlignLeft className="h-3.5 w-3.5" />
            </button>
            <button
              type="button"
              title="居中"
              onClick={() => updateAttributes({ align: 'center' })}
              className={`flex h-6 w-6 items-center justify-center rounded transition-colors cursor-pointer ${
                align === 'center' ? 'bg-[var(--bg-hover)] text-[var(--fg-primary)]' : 'text-[var(--fg-secondary)] hover:bg-[var(--bg-hover)]'
              }`}
            >
              <AlignCenter className="h-3.5 w-3.5" />
            </button>
            <button
              type="button"
              title="右对齐"
              onClick={() => updateAttributes({ align: 'right' })}
              className={`flex h-6 w-6 items-center justify-center rounded transition-colors cursor-pointer ${
                align === 'right' ? 'bg-[var(--bg-hover)] text-[var(--fg-primary)]' : 'text-[var(--fg-secondary)] hover:bg-[var(--bg-hover)]'
              }`}
            >
              <AlignRight className="h-3.5 w-3.5" />
            </button>

            <span className="mx-1 h-3.5 w-px bg-[var(--border-subtle)]" />

            {presets.map((pct) => (
              <button
                key={pct}
                type="button"
                onClick={() => updateAttributes({ widthPercent: pct })}
                className={`rounded px-1.5 py-0.5 text-[11.5px] font-medium transition-colors cursor-pointer ${
                  widthPercent === pct
                    ? 'bg-[var(--bg-hover)] text-[var(--fg-primary)] font-semibold'
                    : 'text-[var(--fg-secondary)] hover:bg-[var(--bg-hover)]'
                }`}
              >
                {pct}%
              </button>
            ))}

            <span className="mx-1 h-3.5 w-px bg-[var(--border-subtle)]" />

            <button
              type="button"
              title={caption.trim() ? '编辑图片描述' : '增加图片描述'}
              onClick={() => {
                if (editingCaption && !captionDraft.trim() && !caption.trim()) {
                  setEditingCaption(false);
                  return;
                }
                openCaptionEditor();
              }}
              className={`flex h-6 w-6 items-center justify-center rounded transition-colors cursor-pointer ${
                editingCaption || caption.trim()
                  ? 'bg-[var(--bg-hover)] text-[var(--fg-primary)]'
                  : 'text-[var(--fg-secondary)] hover:bg-[var(--bg-hover)]'
              }`}
            >
              <MessageSquareText className="h-3.5 w-3.5" />
            </button>
            <button
              type="button"
              title="复制图片路径"
              onClick={() => {
                void navigator.clipboard?.writeText(assetPath);
              }}
              className="flex h-6 w-6 items-center justify-center rounded text-[var(--fg-secondary)] transition-colors hover:bg-[var(--bg-hover)] cursor-pointer"
            >
              <Copy className="h-3.5 w-3.5" />
            </button>
            <button
              type="button"
              title="删除图片"
              onClick={() => deleteNode()}
              className="flex h-6 w-6 items-center justify-center rounded text-[var(--fg-secondary)] transition-colors hover:bg-red-500/10 hover:text-red-500 cursor-pointer"
            >
              <Trash2 className="h-3.5 w-3.5" />
            </button>
          </div>
        )}

        <div
          className={`relative w-full transition-shadow ${
            isSelected
              ? 'ring-[1.5px] ring-[#2563eb]'
              : 'group-hover:ring-1 group-hover:ring-[#2563eb]/60'
          }`}
        >
          {resolvedSrc ? (
            <img
              src={resolvedSrc}
              alt=""
              draggable={false}
              className="block w-full object-contain select-none"
            />
          ) : (
            <div className="flex w-full items-center justify-center rounded-lg border border-dashed border-[var(--border-default)] bg-[var(--bg-muted)]/40 px-4 py-8 text-xs text-[var(--fg-muted)]">
              {loadFailed ? '无法加载图片附件' : '正在读取本地附件…'}
            </div>
          )}

          {/* 四个角拖拽缩放控制柄 */}
          {editor.isEditable && resolvedSrc && (
            <>
              <div
                onMouseDown={(e) => startCornerResize('nw', e)}
                title="拖动左上角缩放图片"
                className={`absolute -left-1.5 -top-1.5 z-10 h-3 w-3 rounded-full border-[1.5px] border-[#2563eb] bg-white shadow-sm transition-opacity cursor-nwse-resize ${
                  isSelected ? 'opacity-100' : 'opacity-0 group-hover:opacity-100'
                }`}
              />
              <div
                onMouseDown={(e) => startCornerResize('ne', e)}
                title="拖动右上角缩放图片"
                className={`absolute -right-1.5 -top-1.5 z-10 h-3 w-3 rounded-full border-[1.5px] border-[#2563eb] bg-white shadow-sm transition-opacity cursor-nesw-resize ${
                  isSelected ? 'opacity-100' : 'opacity-0 group-hover:opacity-100'
                }`}
              />
              <div
                onMouseDown={(e) => startCornerResize('sw', e)}
                title="拖动左下角缩放图片"
                className={`absolute -bottom-1.5 -left-1.5 z-10 h-3 w-3 rounded-full border-[1.5px] border-[#2563eb] bg-white shadow-sm transition-opacity cursor-nesw-resize ${
                  isSelected ? 'opacity-100' : 'opacity-0 group-hover:opacity-100'
                }`}
              />
              <div
                onMouseDown={(e) => startCornerResize('se', e)}
                title="拖动右下角缩放图片"
                className={`absolute -bottom-1.5 -right-1.5 z-10 h-3 w-3 rounded-full border-[1.5px] border-[#2563eb] bg-white shadow-sm transition-opacity cursor-nwse-resize ${
                  isSelected ? 'opacity-100' : 'opacity-0 group-hover:opacity-100'
                }`}
              />
            </>
          )}

          {/* 拖拽时实时显示缩放比例 */}
          {draggingWidth !== null && (
            <div className="pointer-events-none absolute right-2 top-2 rounded-md bg-black/70 px-2 py-0.5 text-[11px] font-medium text-white">
              {draggingWidth}%
            </div>
          )}
        </div>

        {/* 图片文字描述：点击顶部“增加描述”按钮或已有描述后可就地编辑 */}
        {editingCaption && editor.isEditable ? (
          <input
            ref={captionInputRef}
            type="text"
            value={captionDraft}
            placeholder="输入图片描述…"
            onChange={(e) => setCaptionDraft(e.target.value)}
            onMouseDown={(e) => e.stopPropagation()}
            onClick={(e) => e.stopPropagation()}
            onBlur={commitCaption}
            onKeyDown={(e) => {
              e.stopPropagation();
              if (e.key === 'Enter') {
                e.preventDefault();
                commitCaption();
              } else if (e.key === 'Escape') {
                e.preventDefault();
                setCaptionDraft(caption);
                setEditingCaption(false);
              }
            }}
            className="mt-1.5 w-full rounded-md border border-[var(--border-default)] bg-[var(--bg-surface)] px-2.5 py-1 text-center text-[12.5px] leading-relaxed text-[var(--fg-primary)] placeholder:text-[var(--fg-muted)]/70 outline-none focus:border-[var(--accent)]"
          />
        ) : caption.trim() ? (
          <figcaption
            onClick={(e) => {
              if (!editor.isEditable) return;
              e.stopPropagation();
              openCaptionEditor();
            }}
            title={editor.isEditable ? '点击编辑图片描述' : undefined}
            className={`mt-1.5 w-full break-words text-center text-[12.5px] leading-relaxed text-[var(--fg-muted)] ${
              editor.isEditable ? 'cursor-text hover:text-[var(--fg-secondary)]' : ''
            }`}
          >
            {caption}
          </figcaption>
        ) : null}
      </div>
    </NodeViewWrapper>
  );
}

export const SedgeImageNode = Node.create<SedgeImageNodeOptions>({
  name: 'sedgeImage',
  group: 'block',
  atom: true,

  addOptions() {
    return {
      resolveAssetUrl: undefined,
    };
  },

  addAttributes() {
    return {
      assetPath: { default: '' },
      caption: { default: '' },
      widthPercent: { default: 100 },
      align: { default: 'center' },
    };
  },

  parseHTML() {
    return [{ tag: 'figure[data-sedge-image]' }];
  },

  renderHTML({ HTMLAttributes }) {
    return ['figure', mergeAttributes(HTMLAttributes, { 'data-sedge-image': '' })];
  },

  addNodeView() {
    return ReactNodeViewRenderer(SedgeImageNodeView);
  },
});

/* ============================================================================
   5. DocRefNode 行内工作空间全类型文档引用节点
   ============================================================================ */
export interface DocRefNodeOptions {
  onOpenLink?: (targetPath: string) => void;
}

function DocRefNodeView({ node, extension }: NodeViewProps) {
  const targetPath = String(node.attrs.targetPath ?? '');
  const label = String(node.attrs.label ?? targetPath);
  const onOpenLink = (extension.options as DocRefNodeOptions).onOpenLink;

  return (
    <NodeViewWrapper as="span" className="inline-block align-baseline">
      <button
        type="button"
        contentEditable={false}
        onClick={(e) => {
          e.preventDefault();
          onOpenLink?.(targetPath);
        }}
        title={`打开工作空间文档：notes/${targetPath}`}
        className="sedge-rt-docref"
      >
        <FileText className="h-3 w-3 shrink-0 opacity-75" />
        <span>{label}</span>
      </button>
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
   6. SedgeCodeBlockNode 支持语言切换与按需 Shiki 语法高亮预览
   ============================================================================ */
const CODE_LANGUAGES = [
  { value: 'typescript', label: 'TypeScript' },
  { value: 'javascript', label: 'JavaScript' },
  { value: 'rust', label: 'Rust' },
  { value: 'python', label: 'Python' },
  { value: 'json', label: 'JSON' },
  { value: 'bash', label: 'Bash' },
  { value: 'sql', label: 'SQL' },
  { value: 'css', label: 'CSS' },
  { value: 'html', label: 'HTML' },
  { value: 'markdown', label: 'Markdown' },
  { value: 'plaintext', label: '纯文本' },
];

export interface SedgeCodeBlockOptions {
  colorScheme: 'light' | 'dark';
}

function SedgeCodeBlockView({ node, updateAttributes, editor }: NodeViewProps) {
  const language = String(node.attrs.language || 'typescript');
  const [previewShiki, setPreviewShiki] = useState(false);
  const [shikiHtml, setShikiHtml] = useState<string | null>(null);
  const [langMenuOpen, setLangMenuOpen] = useState(false);
  const langMenuRef = useRef<HTMLDivElement | null>(null);
  const colorScheme = useContext(RichDocColorSchemeContext);

  const currentLangLabel =
    CODE_LANGUAGES.find((l) => l.value === language)?.label ?? language;

  useEffect(() => {
    if (!langMenuOpen) return;
    const onPointerDown = (e: MouseEvent) => {
      if (langMenuRef.current && !langMenuRef.current.contains(e.target as globalThis.Node)) {
        setLangMenuOpen(false);
      }
    };
    const onKeyDown = (e: KeyboardEvent) => {
      if (e.key === 'Escape') setLangMenuOpen(false);
    };
    window.addEventListener('mousedown', onPointerDown);
    window.addEventListener('keydown', onKeyDown);
    return () => {
      window.removeEventListener('mousedown', onPointerDown);
      window.removeEventListener('keydown', onKeyDown);
    };
  }, [langMenuOpen]);

  useEffect(() => {
    if (!previewShiki) return;
    let cancelled = false;
    const raw = node.textContent;
    if (language === 'plaintext') {
      setShikiHtml(null);
      return;
    }
    void highlightRichCodeBlock(raw, language, colorScheme)
      .then((html) => {
        if (!cancelled) setShikiHtml(html);
      })
      .catch(() => {
        if (!cancelled) setShikiHtml(null);
      });
    return () => {
      cancelled = true;
    };
  }, [previewShiki, node.textContent, language, colorScheme]);

  return (
    <NodeViewWrapper
      className="sedge-rt-codeblock"
      data-block-id={node.attrs.blockId ?? undefined}
    >
      <div className="sedge-rt-codeblock-bar" contentEditable={false}>
        <div className="flex items-center gap-1.5">
          <Code2 className="h-3.5 w-3.5 opacity-65" />
          <div ref={langMenuRef} className="relative">
            <button
              type="button"
              disabled={!editor.isEditable}
              onClick={() => editor.isEditable && setLangMenuOpen((v) => !v)}
              className="inline-flex h-6 items-center gap-1 rounded-md px-1.5 text-[11.5px] font-medium text-[var(--fg-primary)] transition-colors hover:bg-[var(--bg-hover)] disabled:cursor-default disabled:opacity-70 cursor-pointer"
            >
              <span>{currentLangLabel}</span>
              <ChevronDown
                className={`h-3 w-3 text-[var(--fg-muted)] transition-transform duration-150 ${
                  langMenuOpen ? 'rotate-180 text-[var(--fg-primary)]' : ''
                }`}
              />
            </button>
            {langMenuOpen && (
              <div className="sedge-scroll absolute left-0 top-full z-50 mt-1 max-h-56 w-36 overflow-y-auto rounded-xl border border-[var(--border-default)] bg-[var(--bg-elevated)] p-1 text-[var(--fg-primary)] shadow-xl">
                {CODE_LANGUAGES.map((l) => {
                  const active = l.value === language;
                  return (
                    <button
                      key={l.value}
                      type="button"
                      onClick={() => {
                        updateAttributes({ language: l.value });
                        setLangMenuOpen(false);
                      }}
                      className={`flex w-full items-center justify-between rounded-lg px-2 py-1 text-left text-xs transition-colors cursor-pointer ${
                        active
                          ? 'bg-[var(--accent-soft)] font-medium text-[var(--accent)]'
                          : 'hover:bg-[var(--bg-hover)]'
                      }`}
                    >
                      <span className="truncate">{l.label}</span>
                      {active && <Check className="h-3 w-3 shrink-0 text-[var(--accent)]" />}
                    </button>
                  );
                })}
              </div>
            )}
          </div>
        </div>
        <button
          type="button"
          onClick={() => setPreviewShiki((v) => !v)}
          className="inline-flex items-center gap-1 rounded px-1.5 py-0.5 text-[11px] hover:bg-[var(--bg-hover)] cursor-pointer"
        >
          <Eye className="h-3 w-3" />
          {previewShiki ? '编辑代码' : 'Shiki 高亮'}
        </button>
      </div>
      {previewShiki && shikiHtml && (
        <div
          contentEditable={false}
          onClick={() => editor.isEditable && setPreviewShiki(false)}
          className="sedge-rt-codeblock-shiki cursor-pointer"
          dangerouslySetInnerHTML={{ __html: shikiHtml }}
        />
      )}
      <pre className={previewShiki && shikiHtml ? 'hidden' : '!my-0 !border-0 !rounded-none'}>
        <NodeViewContent as="code" />
      </pre>
    </NodeViewWrapper>
  );
}

export const SedgeCodeBlockNode = CodeBlock.extend<SedgeCodeBlockOptions>({
  addOptions() {
    return {
      ...this.parent?.(),
      colorScheme: 'light',
    };
  },

  addNodeView() {
    return ReactNodeViewRenderer(SedgeCodeBlockView);
  },
});

/* ============================================================================
   7. SedgeVideoNode 视频块（仅存相对路径，支持内嵌播放、对齐、宽度调节与下载）
   ============================================================================ */
export interface SedgeVideoNodeOptions {
  resolveAssetUrl?: (assetSubPath: string) => Promise<string | null>;
}

function formatBytesLabel(bytes: number): string {
  if (!Number.isFinite(bytes) || bytes <= 0) return '';
  if (bytes < 1024) return `${bytes} B`;
  if (bytes < 1024 * 1024) return `${(bytes / 1024).toFixed(1)} KB`;
  return `${(bytes / (1024 * 1024)).toFixed(1)} MB`;
}

function SedgeVideoNodeView({
  node,
  updateAttributes,
  deleteNode,
  extension,
  editor,
  selected,
}: NodeViewProps) {
  const assetPath = String(node.attrs.assetPath ?? '');
  const fileName = String(node.attrs.fileName ?? '') || assetPath.split('/').pop() || '视频';
  const widthPercent = Number(node.attrs.widthPercent ?? 100);
  const align = (node.attrs.align as 'left' | 'center' | 'right') || 'center';
  const [resolvedSrc, setResolvedSrc] = useState<string | null>(null);
  const [loadFailed, setLoadFailed] = useState(false);
  const resolver = (extension.options as SedgeVideoNodeOptions).resolveAssetUrl;

  useEffect(() => {
    let cancelled = false;
    const sub = extractAssetSubPathFromRef(assetPath);
    if (!sub) {
      if (assetPath.startsWith('http://') || assetPath.startsWith('https://') || assetPath.startsWith('data:')) {
        setResolvedSrc(assetPath);
        setLoadFailed(false);
      } else {
        setResolvedSrc(null);
        setLoadFailed(true);
      }
      return;
    }
    if (!resolver) return;
    void resolver(sub)
      .then((url) => {
        if (cancelled) return;
        setResolvedSrc(url);
        setLoadFailed(!url);
      })
      .catch(() => {
        if (!cancelled) setLoadFailed(true);
      });
    return () => {
      cancelled = true;
    };
  }, [assetPath, resolver]);

  const alignClass =
    align === 'left' ? 'mr-auto ml-0' : align === 'right' ? 'ml-auto mr-0' : 'mx-auto';
  const presets = [50, 75, 100];

  const handleDownload = () => {
    if (!resolvedSrc) return;
    const a = document.createElement('a');
    a.href = resolvedSrc;
    a.download = fileName;
    a.click();
  };

  return (
    <NodeViewWrapper
      className="my-3"
      data-block-id={node.attrs.blockId ?? undefined}
      contentEditable={false}
    >
      <div
        className={`group relative ${alignClass}`}
        style={{ width: `${Math.max(30, Math.min(100, widthPercent))}%` }}
      >
        {editor.isEditable && (
          <div
            className={`absolute -top-9 left-1/2 z-20 flex -translate-x-1/2 items-center gap-0.5 whitespace-nowrap rounded-lg border border-[var(--border-default)] bg-[var(--bg-elevated)] px-1.5 py-1 shadow-md transition-opacity ${
              selected ? 'opacity-100' : 'opacity-0 pointer-events-none group-hover:opacity-100 group-hover:pointer-events-auto'
            }`}
          >
            <button
              type="button"
              title="左对齐"
              onClick={() => updateAttributes({ align: 'left' })}
              className={`flex h-6 w-6 items-center justify-center rounded transition-colors cursor-pointer ${
                align === 'left' ? 'bg-[var(--bg-hover)] text-[var(--fg-primary)]' : 'text-[var(--fg-secondary)] hover:bg-[var(--bg-hover)]'
              }`}
            >
              <AlignLeft className="h-3.5 w-3.5" />
            </button>
            <button
              type="button"
              title="居中对齐"
              onClick={() => updateAttributes({ align: 'center' })}
              className={`flex h-6 w-6 items-center justify-center rounded transition-colors cursor-pointer ${
                align === 'center' ? 'bg-[var(--bg-hover)] text-[var(--fg-primary)]' : 'text-[var(--fg-secondary)] hover:bg-[var(--bg-hover)]'
              }`}
            >
              <AlignCenter className="h-3.5 w-3.5" />
            </button>
            <button
              type="button"
              title="右对齐"
              onClick={() => updateAttributes({ align: 'right' })}
              className={`flex h-6 w-6 items-center justify-center rounded transition-colors cursor-pointer ${
                align === 'right' ? 'bg-[var(--bg-hover)] text-[var(--fg-primary)]' : 'text-[var(--fg-secondary)] hover:bg-[var(--bg-hover)]'
              }`}
            >
              <AlignRight className="h-3.5 w-3.5" />
            </button>
            <span className="mx-1 h-3.5 w-px bg-[var(--border-subtle)]" />
            {presets.map((pct) => (
              <button
                key={pct}
                type="button"
                onClick={() => updateAttributes({ widthPercent: pct })}
                className={`rounded px-1.5 py-0.5 text-[11.5px] font-medium transition-colors cursor-pointer ${
                  widthPercent === pct
                    ? 'bg-[var(--bg-hover)] text-[var(--fg-primary)] font-semibold'
                    : 'text-[var(--fg-secondary)] hover:bg-[var(--bg-hover)]'
                }`}
              >
                {pct}%
              </button>
            ))}
            <span className="mx-1 h-3.5 w-px bg-[var(--border-subtle)]" />
            {resolvedSrc && (
              <button
                type="button"
                title="下载视频"
                onClick={handleDownload}
                className="flex h-6 w-6 items-center justify-center rounded text-[var(--fg-secondary)] transition-colors hover:bg-[var(--bg-hover)] cursor-pointer"
              >
                <Download className="h-3.5 w-3.5" />
              </button>
            )}
            <button
              type="button"
              title="删除视频"
              onClick={() => deleteNode()}
              className="flex h-6 w-6 items-center justify-center rounded text-[var(--fg-secondary)] transition-colors hover:bg-red-500/10 hover:text-red-500 cursor-pointer"
            >
              <Trash2 className="h-3.5 w-3.5" />
            </button>
          </div>
        )}

        <div
          className={`overflow-hidden rounded-xl border border-[var(--border-subtle)] bg-black/90 transition-shadow ${
            selected ? 'ring-[1.5px] ring-[#2563eb]' : 'group-hover:ring-1 group-hover:ring-[#2563eb]/60'
          }`}
        >
          {resolvedSrc ? (
            <video
              src={resolvedSrc}
              controls
              playsInline
              preload="metadata"
              className="block max-h-[540px] w-full bg-black"
            />
          ) : (
            <div className="flex w-full items-center justify-center gap-2 bg-[var(--bg-muted)]/60 px-4 py-10 text-xs text-[var(--fg-muted)]">
              <FileVideo className="h-4 w-4" />
              <span>{loadFailed ? `无法加载视频：${fileName}` : `正在读取本地视频「${fileName}」…`}</span>
            </div>
          )}
        </div>
      </div>
    </NodeViewWrapper>
  );
}

export const SedgeVideoNode = Node.create<SedgeVideoNodeOptions>({
  name: 'sedgeVideo',
  group: 'block',
  atom: true,

  addOptions() {
    return {
      resolveAssetUrl: undefined,
    };
  },

  addAttributes() {
    return {
      assetPath: { default: '' },
      fileName: { default: '' },
      widthPercent: { default: 100 },
      align: { default: 'center' },
      sizeBytes: { default: 0 },
    };
  },

  parseHTML() {
    return [{ tag: 'figure[data-sedge-video]' }];
  },

  renderHTML({ HTMLAttributes }) {
    return ['figure', mergeAttributes(HTMLAttributes, { 'data-sedge-video': '' })];
  },

  addNodeView() {
    return ReactNodeViewRenderer(SedgeVideoNodeView);
  },
});

/* ============================================================================
   8. SedgeFileNode 通用附件文件卡片块（仅存相对路径，支持一键下载与类型识别）
   ============================================================================ */
export interface SedgeFileNodeOptions {
  resolveAssetUrl?: (assetSubPath: string) => Promise<string | null>;
}

function pickFileIcon(fileName: string, mimeType: string) {
  const ext = fileName.split('.').pop()?.toLowerCase() ?? '';
  if (mimeType.startsWith('video/') || ['mp4', 'webm', 'mov', 'mkv', 'm4v', 'avi'].includes(ext)) {
    return FileVideo;
  }
  if (mimeType.startsWith('audio/') || ['mp3', 'wav', 'ogg', 'm4a', 'flac'].includes(ext)) {
    return FileAudio;
  }
  if (['zip', '7z', 'rar', 'tar', 'gz'].includes(ext)) {
    return FileArchive;
  }
  if (['xls', 'xlsx', 'csv'].includes(ext)) {
    return FileSpreadsheet;
  }
  if (['pdf', 'doc', 'docx', 'txt', 'md', 'ppt', 'pptx'].includes(ext)) {
    return FileText;
  }
  return Paperclip;
}

function SedgeFileNodeView({
  node,
  deleteNode,
  extension,
  editor,
  selected,
}: NodeViewProps) {
  const assetPath = String(node.attrs.assetPath ?? '');
  const fileName = String(node.attrs.fileName ?? '') || assetPath.split('/').pop() || '附件文件';
  const mimeType = String(node.attrs.mimeType ?? '');
  const sizeBytes = Number(node.attrs.sizeBytes ?? 0);
  const [downloading, setDownloading] = useState(false);
  const [errorMsg, setErrorMsg] = useState<string | null>(null);
  const resolver = (extension.options as SedgeFileNodeOptions).resolveAssetUrl;

  const extLabel = (fileName.includes('.') ? fileName.split('.').pop()?.toUpperCase() : '') || 'FILE';
  const sizeLabel = formatBytesLabel(sizeBytes);
  const Icon = pickFileIcon(fileName, mimeType);

  const handleDownload = async () => {
    if (downloading) return;
    setErrorMsg(null);
    setDownloading(true);
    try {
      let url: string | null = null;
      const sub = extractAssetSubPathFromRef(assetPath);
      if (sub && resolver) {
        url = await resolver(sub);
      } else if (assetPath.startsWith('http://') || assetPath.startsWith('https://') || assetPath.startsWith('data:')) {
        url = assetPath;
      }
      if (!url) {
        setErrorMsg('无法读取该本地文件');
        return;
      }
      const a = document.createElement('a');
      a.href = url;
      a.download = fileName;
      a.click();
    } catch {
      setErrorMsg('下载失败');
    } finally {
      setDownloading(false);
    }
  };

  return (
    <NodeViewWrapper
      className="my-2.5"
      data-block-id={node.attrs.blockId ?? undefined}
      contentEditable={false}
    >
      <div
        className={`group flex items-center justify-between gap-3 rounded-xl border border-[var(--border-subtle)] bg-[var(--bg-muted)]/35 px-3.5 py-2.5 font-[family-name:var(--font-ui)] transition-all hover:border-[var(--border-default)] hover:bg-[var(--bg-muted)]/55 ${
          selected ? 'ring-[1.5px] ring-[var(--accent)]' : ''
        }`}
      >
        <div className="flex min-w-0 items-center gap-3">
          <div className="flex h-9 w-9 shrink-0 items-center justify-center rounded-lg border border-[var(--border-subtle)] bg-[var(--bg-surface)] text-[var(--accent)]">
            <Icon className="h-4 w-4" />
          </div>
          <div className="min-w-0">
            <div className="truncate text-[13.5px] font-medium text-[var(--fg-primary)]" title={fileName}>
              {fileName}
            </div>
            <div className="mt-0.5 flex items-center gap-2 text-[11.5px] text-[var(--fg-muted)]">
              <span className="rounded bg-[var(--bg-surface)] px-1.5 py-0.2 font-mono text-[10.5px] text-[var(--fg-secondary)]">
                {extLabel}
              </span>
              {sizeLabel && <span>{sizeLabel}</span>}
              {errorMsg && <span className="text-[var(--danger)]">{errorMsg}</span>}
            </div>
          </div>
        </div>
        <div className="flex shrink-0 items-center gap-1">
          <button
            type="button"
            disabled={downloading}
            onClick={() => void handleDownload()}
            title="下载或打开文件"
            className="inline-flex h-7 items-center gap-1 rounded-md border border-[var(--border-default)] bg-[var(--bg-surface)] px-2.5 text-[12px] font-medium text-[var(--fg-primary)] transition-colors hover:bg-[var(--bg-hover)] disabled:opacity-50 cursor-pointer"
          >
            <Download className="h-3.5 w-3.5" />
            <span>{downloading ? '读取中…' : '下载'}</span>
          </button>
          {editor.isEditable && (
            <>
              <button
                type="button"
                title="复制附件路径"
                onClick={() => void navigator.clipboard?.writeText(assetPath)}
                className="flex h-7 w-7 items-center justify-center rounded-md text-[var(--fg-muted)] transition-colors hover:bg-[var(--bg-hover)] hover:text-[var(--fg-primary)] cursor-pointer"
              >
                <Copy className="h-3.5 w-3.5" />
              </button>
              <button
                type="button"
                title="删除附件"
                onClick={() => deleteNode()}
                className="flex h-7 w-7 items-center justify-center rounded-md text-[var(--fg-muted)] transition-colors hover:bg-red-500/10 hover:text-[var(--danger)] cursor-pointer"
              >
                <Trash2 className="h-3.5 w-3.5" />
              </button>
            </>
          )}
        </div>
      </div>
    </NodeViewWrapper>
  );
}

export const SedgeFileNode = Node.create<SedgeFileNodeOptions>({
  name: 'sedgeFile',
  group: 'block',
  atom: true,

  addOptions() {
    return {
      resolveAssetUrl: undefined,
    };
  },

  addAttributes() {
    return {
      assetPath: { default: '' },
      fileName: { default: '' },
      mimeType: { default: '' },
      sizeBytes: { default: 0 },
    };
  },

  parseHTML() {
    return [{ tag: 'div[data-sedge-file]' }];
  },

  renderHTML({ HTMLAttributes }) {
    return ['div', mergeAttributes(HTMLAttributes, { 'data-sedge-file': '' })];
  },

  addNodeView() {
    return ReactNodeViewRenderer(SedgeFileNodeView);
  },
});
