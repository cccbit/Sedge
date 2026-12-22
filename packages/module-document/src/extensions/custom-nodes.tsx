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
  ChevronDown,
  ChevronRight,
  ExternalLink,
  FileText,
  Flame,
  Info,
  Lightbulb,
  MessageSquareText,
  Sparkles,
  Sigma,
  Table2,
  Trash2,
} from 'lucide-react';
import { DocEmojiView, EmojiPickerPopover } from '../EmojiPickerPopover';
import { RichDocColorSchemeContext } from './context';
export { RichDocColorSchemeContext };
export {
  SedgeImageNode,
  SedgeVideoNode,
  SedgeFileNode,
  type SedgeImageNodeOptions,
  type SedgeVideoNodeOptions,
  type SedgeFileNodeOptions,
} from './media-nodes';
export {
  SedgeCodeBlockNode,
  type SedgeCodeBlockOptions,
} from './code-block-node';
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
  'databaseEmbed',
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
   3. MathBlock 数学公式块（KaTeX 渲染，轻量悬浮输入）
   ============================================================================ */
function MathBlockNodeView({ node, updateAttributes, editor }: NodeViewProps) {
  const latex = String(node.attrs.latex ?? '');
  const [editing, setEditing] = useState(!latex);
  const rootRef = useRef<HTMLDivElement | null>(null);

  useEffect(() => {
    if (!editing) return;
    const onDocDown = (e: MouseEvent) => {
      if (rootRef.current && !rootRef.current.contains(e.target as globalThis.Node)) {
        setEditing(false);
      }
    };
    document.addEventListener('mousedown', onDocDown);
    return () => document.removeEventListener('mousedown', onDocDown);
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
            onMouseDown={(e) => e.stopPropagation()}
            className="absolute left-0 top-full z-30 mt-1.5 block w-[min(420px,80vw)] rounded-xl border border-[var(--border-default)] bg-[var(--bg-elevated)] p-2.5 shadow-[var(--shadow-lg)]"
          >
            <textarea
              autoFocus
              value={latex}
              onChange={(e) => updateAttributes({ latex: e.target.value })}
              onKeyDown={(e) => {
                e.stopPropagation();
                if (e.key === 'Escape') {
                  e.preventDefault();
                  setEditing(false);
                }
              }}
              rows={2}
              placeholder="输入 LaTeX 公式，例如 E = mc^2"
              className="w-full resize-none rounded-lg border border-[var(--border-default)] bg-[var(--bg-surface)] px-2.5 py-2 font-[var(--font-mono)] text-[13px] leading-relaxed text-[var(--fg-primary)] placeholder:text-[var(--fg-muted)]/70 outline-none transition-all focus:border-[var(--accent)] focus:ring-2 focus:ring-[var(--accent)]/15"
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
      latex: { default: 'E = mc^2' },
    };
  },

  parseHTML() {
    return [{ tag: 'span[data-sedge-math]' }, { tag: 'div[data-sedge-math]' }];
  },

  renderHTML({ HTMLAttributes }) {
    return ['span', mergeAttributes(HTMLAttributes, { 'data-sedge-math': '' })];
  },

  addNodeView() {
    return ReactNodeViewRenderer(MathBlockNodeView);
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
   6. DatabaseEmbedNode 内嵌数据库块节点
   ============================================================================ */
export interface DatabaseEmbedNodeOptions {
  onOpenLink?: (targetPath: string) => void;
  renderEmbeddedDatabase?: (params: {
    targetPath: string;
    label: string;
    onOpenFull: () => void;
  }) => React.ReactNode;
}

function DatabaseEmbedNodeView({ node, extension, deleteNode }: NodeViewProps) {
  const targetPath = String(node.attrs.targetPath ?? '');
  const label = String(node.attrs.label ?? (targetPath.split('/').pop() || '数据库'));
  const height = Number(node.attrs.height ?? 380);
  const opts = extension.options as DatabaseEmbedNodeOptions;

  const handleOpenFull = () => {
    if (targetPath) opts.onOpenLink?.(targetPath);
  };

  return (
    <NodeViewWrapper
      as="div"
      contentEditable={false}
      className="my-4 overflow-hidden rounded-xl border border-[var(--border-default)] bg-[var(--bg-surface)] shadow-xs"
    >
      <div className="flex items-center justify-between gap-2 border-b border-[var(--border-subtle)] bg-[var(--bg-app)]/70 px-3 py-1.5 text-xs">
        <div className="flex min-w-0 items-center gap-1.5">
          <Table2 className="h-3.5 w-3.5 shrink-0 text-[var(--sidebar-icon)]" />
          <span className="truncate font-medium text-[var(--fg-primary)]">{label}</span>
          <span className="truncate text-[10.5px] text-[var(--fg-muted)]">{targetPath}</span>
        </div>
        <div className="flex shrink-0 items-center gap-1">
          <button
            type="button"
            onClick={handleOpenFull}
            title="在新标签页打开完整数据库"
            className="inline-flex items-center gap-1 rounded-md px-1.5 py-0.5 text-[11px] text-[var(--fg-secondary)] hover:bg-[var(--bg-hover)] hover:text-[var(--fg-primary)] cursor-pointer"
          >
            <ExternalLink className="h-3 w-3 text-[var(--sidebar-icon)]" />
            打开
          </button>
          <button
            type="button"
            onClick={() => deleteNode()}
            title="移除嵌入（不会删除原数据库文件）"
            className="rounded-md p-1 text-[var(--fg-muted)] hover:bg-red-500/10 hover:text-red-500 cursor-pointer"
          >
            <Trash2 className="h-3 w-3" />
          </button>
        </div>
      </div>

      <div
        className="relative flex w-full flex-col overflow-hidden"
        style={{ height: `${Math.max(220, Math.min(720, height))}px` }}
      >
        {opts.renderEmbeddedDatabase ? (
          opts.renderEmbeddedDatabase({
            targetPath,
            label,
            onOpenFull: handleOpenFull,
          })
        ) : (
          <div className="flex flex-1 flex-col items-center justify-center gap-2 text-xs text-[var(--fg-muted)]">
            <Table2 className="h-6 w-6 opacity-50" />
            <span>{label}</span>
            <button
              type="button"
              onClick={handleOpenFull}
              className="rounded-md border border-[var(--border-subtle)] px-2.5 py-1 text-[11px] text-[var(--fg-primary)] hover:bg-[var(--bg-hover)] cursor-pointer"
            >
              点击打开数据库
            </button>
          </div>
        )}
      </div>
    </NodeViewWrapper>
  );
}

export const DatabaseEmbedNode = Node.create<DatabaseEmbedNodeOptions>({
  name: 'databaseEmbed',
  group: 'block',
  atom: true,
  draggable: true,

  addOptions() {
    return {
      onOpenLink: undefined,
      renderEmbeddedDatabase: undefined,
    };
  },

  addAttributes() {
    return {
      targetPath: { default: '' },
      label: { default: '' },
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
    return ReactNodeViewRenderer(DatabaseEmbedNodeView);
  },
});
