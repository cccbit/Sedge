import { unified } from 'unified';
import remarkParse from 'remark-parse';
import remarkGfm from 'remark-gfm';
import remarkFrontmatter from 'remark-frontmatter';
import remarkMath from 'remark-math';
import remarkRehype from 'remark-rehype';
import rehypeKatex from 'rehype-katex';
import rehypeStringify from 'rehype-stringify';

const CALLOUT_LABELS: Record<string, string> = {
  note: '说明',
  tip: '提示',
  important: '重要',
  warning: '注意',
  caution: '警告',
};

interface MdastNode {
  type: string;
  value?: string;
  url?: string;
  children?: MdastNode[];
  data?: {
    hName?: string;
    hProperties?: Record<string, unknown>;
  };
}

/**
 * Remark 插件：将 [[target|alias]] 转为带 data-wikilink-target 的安全交互元素
 */
function remarkWikiLinks() {
  return (tree: MdastNode) => {
    const walk = (node: MdastNode) => {
      if (!Array.isArray(node.children)) return;
      const nextChildren: MdastNode[] = [];
      for (const child of node.children) {
        if (child.type === 'text' && typeof child.value === 'string' && child.value.includes('[[')) {
          const text = child.value;
          const regex = /\[\[([^\]|]+)(?:\|([^\]]+))?\]\]/g;
          let lastIdx = 0;
          let match: RegExpExecArray | null;
          while ((match = regex.exec(text)) !== null) {
            if (match.index > lastIdx) {
              nextChildren.push({ type: 'text', value: text.slice(lastIdx, match.index) });
            }
            const target = match[1]!.trim();
            const alias = match[2]?.trim() || target;
            nextChildren.push({
              type: 'sedgeWikiLink',
              data: {
                hName: 'a',
                hProperties: {
                  href: `#wikilink:${encodeURIComponent(target)}`,
                  className: ['doc-wikilink'],
                  'data-wikilink-target': target,
                },
              },
              children: [{ type: 'text', value: alias }],
            });
            lastIdx = match.index + match[0].length;
          }
          if (lastIdx < text.length) {
            nextChildren.push({ type: 'text', value: text.slice(lastIdx) });
          }
        } else {
          walk(child);
          nextChildren.push(child);
        }
      }
      node.children = nextChildren;
    };
    walk(tree);
  };
}

/**
 * Remark 插件：支持 GitHub / Obsidian 通用 Callout (> [!NOTE] / [!TIP] / [!WARNING] / [!CAUTION] / [!IMPORTANT])
 */
function remarkCallouts() {
  return (tree: MdastNode) => {
    const walk = (node: MdastNode) => {
      if (!Array.isArray(node.children)) return;
      for (const child of node.children) {
        if (child.type === 'blockquote' && Array.isArray(child.children) && child.children.length > 0) {
          const first = child.children[0];
          if (first?.type === 'paragraph' && Array.isArray(first.children) && first.children[0]?.type === 'text') {
            const raw = first.children[0].value ?? '';
            const match = /^\[!(NOTE|TIP|IMPORTANT|WARNING|CAUTION)\](?:[ \t]+([^\n]*))?(?:\r?\n)?([\s\S]*)$/i.exec(raw);
            if (match) {
              const kind = match[1]!.toLowerCase();
              const customTitle = match[2]?.trim() || CALLOUT_LABELS[kind] || kind.toUpperCase();
              const remainder = match[3] ?? '';
              first.children[0].value = remainder;
              if (!remainder && first.children.length === 1) {
                child.children.shift();
              }
              child.data = {
                hName: 'div',
                hProperties: {
                  className: ['sedge-callout', `sedge-callout-${kind}`],
                  'data-callout-type': kind,
                },
              };
              child.children.unshift({
                type: 'sedgeCalloutTitle',
                data: {
                  hName: 'div',
                  hProperties: { className: ['sedge-callout-title'] },
                },
                children: [{ type: 'text', value: customTitle }],
              });
            }
          }
        }
        walk(child);
      }
    };
    walk(tree);
  };
}

const processor = unified()
  .use(remarkParse)
  .use(remarkFrontmatter, ['yaml'])
  .use(remarkGfm)
  .use(remarkMath)
  .use(remarkWikiLinks)
  .use(remarkCallouts)
  .use(remarkRehype)
  .use(rehypeKatex)
  .use(rehypeStringify);

export async function renderMarkdownToHtml(markdown: string): Promise<string> {
  const file = await processor.process(markdown);
  return String(file);
}

let domPurifyPromise: Promise<{ sanitize: (html: string, cfg?: Record<string, unknown>) => string }> | null =
  null;

async function getDomPurify() {
  if (!domPurifyPromise) {
    domPurifyPromise = import('dompurify').then((m) => m.default ?? (m as unknown as { sanitize: (h: string, c?: Record<string, unknown>) => string }));
  }
  return domPurifyPromise;
}

/**
 * 安全净化并注入渲染后的 Markdown HTML：
 * 遵循 Modern Web Guidance，彻底剔除 script / on* 事件与危险协议，同时保留 KaTeX MathML/SVG 与 data-wikilink-target。
 */
export async function sanitizeMarkdownHtml(rawHtml: string): Promise<string> {
  const DOMPurify = await getDomPurify();
  return DOMPurify.sanitize(rawHtml, {
    USE_PROFILES: { html: true, svg: true, mathMl: true },
    ADD_ATTR: ['data-wikilink-target', 'data-callout-type', 'target', 'rel'],
    FORBID_TAGS: ['script', 'iframe', 'object', 'embed', 'form'],
  });
}
