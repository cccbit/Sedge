import React, { useMemo, useState } from 'react';
import { useTranslation } from '@sedge/i18n';
import { Node, mergeAttributes } from '@tiptap/core';
import { NodeViewWrapper, ReactNodeViewRenderer, type NodeViewProps } from '@tiptap/react';
import DOMPurify from 'dompurify';

const FORBIDDEN_HTML_TAGS = [
  'script',
  'iframe',
  'object',
  'embed',
  'applet',
  'style',
  'link',
  'meta',
  'base',
  'form',
  'input',
  'button',
  'textarea',
  'select',
];

const FORBIDDEN_HTML_ATTRS = [
  'onerror',
  'onload',
  'onclick',
  'onmouseover',
  'onmouseenter',
  'onfocus',
  'onblur',
  'onsubmit',
  'formaction',
  'srcdoc',
];

const SANITIZE_HTML_CACHE_MAX = 256;
const sanitizeHtmlLruCache = new Map<string, string>();

/**
 * 严格净化未知原始 Markdown HTML，禁止任何脚本、表单、嵌入帧与事件属性执行。
 * 预览态仅可渲染净化后的安全 HTML，原始文本始终无损保存在节点 raw 属性中。
 * 内置模块级 LRU 缓存避免重复 DOMPurify 解析。
 */
export function sanitizeRawMarkdownHtml(raw: string): string {
  const input = raw.trim();
  if (!input) return '';
  // 纯 HTML 注释在 DOMPurify 净化后为空，不渲染任何可执行节点
  if (/^<!--[\s\S]*-->$/.test(input)) return '';
  const cached = sanitizeHtmlLruCache.get(input);
  if (cached !== undefined) {
    sanitizeHtmlLruCache.delete(input);
    sanitizeHtmlLruCache.set(input, cached);
    return cached;
  }
  if (typeof DOMPurify?.sanitize !== 'function') {
    return '';
  }
  const cleaned = DOMPurify.sanitize(input, {
    FORBID_TAGS: FORBIDDEN_HTML_TAGS,
    FORBID_ATTR: FORBIDDEN_HTML_ATTRS,
    ALLOW_UNKNOWN_PROTOCOLS: false,
  }).trim();
  if (input.length <= 16384) {
    if (sanitizeHtmlLruCache.size >= SANITIZE_HTML_CACHE_MAX) {
      const oldestKey = sanitizeHtmlLruCache.keys().next().value;
      if (oldestKey !== undefined) {
        sanitizeHtmlLruCache.delete(oldestKey);
      }
    }
    sanitizeHtmlLruCache.set(input, cleaned);
  }
  return cleaned;
}

export interface MarkdownPassthroughNodeOptions {
  onSwitchToSource?: () => void;
  /** Markdown 预览态由顶部 DocumentPropertiesPanel 接管 Front Matter 时，正文中隐藏重复卡片但保留节点实现无损往返 */
  hiddenInPreview?: boolean;
}

/* ============================================================================
   1. FrontmatterBlockNode：YAML Front Matter 折叠卡片（无损保留 raw）
   ============================================================================ */
function FrontmatterBlockView({ node, extension }: NodeViewProps) {
  const { t } = useTranslation('document');
  const raw = String(node.attrs.raw ?? '');
  const [expanded, setExpanded] = useState(false);
  const opts = extension.options as MarkdownPassthroughNodeOptions;

  if (opts.hiddenInPreview) {
    return (
      <NodeViewWrapper
        className="hidden"
        aria-hidden="true"
        data-block-id={node.attrs.blockId ?? undefined}
        contentEditable={false}
      />
    );
  }

  return (
    <NodeViewWrapper
      className="my-2 rounded-lg border border-[var(--border-subtle)] bg-[var(--bg-subtle)]/60 px-3 py-2 text-xs text-[var(--fg-secondary)] select-none"
      data-block-id={node.attrs.blockId ?? undefined}
      contentEditable={false}
    >
      <div className="flex items-center justify-between gap-2">
        <button
          type="button"
          onClick={() => setExpanded((v) => !v)}
          className="inline-flex items-center gap-1.5 font-medium text-[var(--fg-primary)] hover:text-[var(--accent)] cursor-pointer"
        >
          <span>{t('passthrough.yamlMeta')}</span>
          <span className="text-[11px] font-normal text-[var(--fg-muted)]">
            {expanded ? t('passthrough.collapse') : t('passthrough.expand')}
          </span>
        </button>
        {opts.onSwitchToSource && (
          <button
            type="button"
            onClick={() => opts.onSwitchToSource?.()}
            className="shrink-0 whitespace-nowrap rounded px-1.5 py-0.5 text-[11px] text-[var(--fg-muted)] hover:bg-[var(--bg-hover)] hover:text-[var(--fg-primary)] cursor-pointer"
          >
            {t('passthrough.sourceEdit')}
          </button>
        )}
      </div>
      {expanded && (
        <pre className="mt-2 overflow-x-auto whitespace-pre-wrap rounded-md bg-[var(--bg-surface)] p-2 font-[family-name:var(--font-mono)] text-[12px] leading-relaxed text-[var(--fg-primary)] select-text">
          {raw}
        </pre>
      )}
    </NodeViewWrapper>
  );
}

export const FrontmatterBlockNode = Node.create<MarkdownPassthroughNodeOptions>({
  name: 'frontmatterBlock',
  group: 'block',
  atom: true,
  selectable: false,

  addOptions() {
    return { onSwitchToSource: undefined };
  },

  addAttributes() {
    return {
      raw: { default: '' },
    };
  },

  parseHTML() {
    return [{ tag: 'div[data-sedge-frontmatter]' }];
  },

  renderHTML({ HTMLAttributes }) {
    return ['div', mergeAttributes(HTMLAttributes, { 'data-sedge-frontmatter': 'true' })];
  },

  addNodeView() {
    return ReactNodeViewRenderer(FrontmatterBlockView);
  },
});

/* ============================================================================
   2. RawMarkdownBlockNode：未知 HTML 块 / 脚注定义 / 引用定义 / HTML 注释安全透传
   ============================================================================ */
function RawMarkdownBlockView({ node, extension }: NodeViewProps) {
  const { t } = useTranslation('document');
  const raw = String(node.attrs.raw ?? '');
  const safeHtml = useMemo(() => sanitizeRawMarkdownHtml(raw), [raw]);
  const opts = extension.options as MarkdownPassthroughNodeOptions;

  return (
    <NodeViewWrapper
      className="my-2 rounded-lg border border-dashed border-[var(--border-default)] bg-[var(--bg-subtle)]/40 px-3 py-2"
      data-block-id={node.attrs.blockId ?? undefined}
      contentEditable={false}
    >
      <div className="mb-1 flex items-center justify-between gap-2 text-[11px] text-[var(--fg-muted)] select-none">
        <span className="truncate">{t('passthrough.rawMarkdownBlock')}</span>
        {opts.onSwitchToSource && (
          <button
            type="button"
            onClick={() => opts.onSwitchToSource?.()}
            className="shrink-0 whitespace-nowrap rounded px-1.5 py-0.5 hover:bg-[var(--bg-hover)] hover:text-[var(--fg-primary)] cursor-pointer"
          >
            {t('passthrough.sourceEdit')}
          </button>
        )}
      </div>
      {safeHtml ? (
        <div
          className="text-sm text-[var(--fg-primary)]"
          dangerouslySetInnerHTML={{ __html: safeHtml }}
        />
      ) : (
        <pre className="overflow-x-auto whitespace-pre-wrap font-[family-name:var(--font-mono)] text-[12px] leading-relaxed text-[var(--fg-secondary)] select-text">
          {raw}
        </pre>
      )}
    </NodeViewWrapper>
  );
}

export const RawMarkdownBlockNode = Node.create<MarkdownPassthroughNodeOptions>({
  name: 'rawMarkdownBlock',
  group: 'block',
  atom: true,
  selectable: true,

  addOptions() {
    return { onSwitchToSource: undefined };
  },

  addAttributes() {
    return {
      raw: { default: '' },
    };
  },

  parseHTML() {
    return [{ tag: 'div[data-sedge-raw-md-block]' }];
  },

  renderHTML({ HTMLAttributes }) {
    return ['div', mergeAttributes(HTMLAttributes, { 'data-sedge-raw-md-block': 'true' })];
  },

  addNodeView() {
    return ReactNodeViewRenderer(RawMarkdownBlockView);
  },
});

/* ============================================================================
   3. RawMarkdownInlineNode：未知行内 HTML / 脚注引用 / 行内扩展安全透传
   ============================================================================ */
function RawMarkdownInlineView({ node }: NodeViewProps) {
  const raw = String(node.attrs.raw ?? '');
  const safeHtml = useMemo(() => sanitizeRawMarkdownHtml(raw), [raw]);

  if (safeHtml) {
    return (
      <NodeViewWrapper
        as="span"
        className="inline align-baseline"
        contentEditable={false}
        dangerouslySetInnerHTML={{ __html: safeHtml }}
      />
    );
  }

  return (
    <NodeViewWrapper
      as="span"
      className="inline-block rounded bg-[var(--bg-subtle)] px-1 py-0.5 font-[family-name:var(--font-mono)] text-[12px] text-[var(--fg-secondary)] align-baseline"
      contentEditable={false}
    >
      {raw}
    </NodeViewWrapper>
  );
}

export const RawMarkdownInlineNode = Node.create({
  name: 'rawMarkdownInline',
  group: 'inline',
  inline: true,
  atom: true,
  selectable: true,

  addAttributes() {
    return {
      raw: { default: '' },
    };
  },

  parseHTML() {
    return [{ tag: 'span[data-sedge-raw-md-inline]' }];
  },

  renderHTML({ HTMLAttributes }) {
    return ['span', mergeAttributes(HTMLAttributes, { 'data-sedge-raw-md-inline': 'true' })];
  },

  addNodeView() {
    return ReactNodeViewRenderer(RawMarkdownInlineView);
  },
});
