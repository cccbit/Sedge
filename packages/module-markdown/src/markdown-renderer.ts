import { unified } from 'unified';
import remarkParse from 'remark-parse';
import remarkGfm from 'remark-gfm';
import remarkFrontmatter from 'remark-frontmatter';
import remarkMath from 'remark-math';
import remarkRehype from 'remark-rehype';
import rehypeKatex from 'rehype-katex';
import rehypeStringify from 'rehype-stringify';
import { extractAssetSubPathFromRef } from '@sedge/core';
import {
  CALLOUT_TITLES,
  parseAlignBlock,
  parseImageMeta,
  parseVideoTag,
} from '@sedge/editor-shared';
import { t } from '@sedge/i18n';

export interface RenderMarkdownHtmlOptions {
  readonly mode?: 'preview' | 'print' | 'word';
  readonly resolveAssetUrl?: (assetSubPath: string) => Promise<string | null>;
  readonly measureImageSize?: (src: string) => Promise<{ w: number; h: number } | null>;
}

interface MdastNode {
  type: string;
  value?: string;
  url?: string;
  alt?: string;
  title?: string | null;
  children?: MdastNode[];
  data?: {
    hName?: string;
    hProperties?: Record<string, unknown>;
  };
}

/**
 * Remark 插件：将 [[target|alias]] 与 ![[target|alias]] 转为带 data-wikilink-target 的安全交互元素
 */
function remarkWikiLinks() {
  return (tree: MdastNode) => {
    const walk = (node: MdastNode) => {
      if (!Array.isArray(node.children)) return;
      const nextChildren: MdastNode[] = [];
      for (const child of node.children) {
        if (child.type === 'text' && typeof child.value === 'string' && child.value.includes('[[')) {
          const text = child.value;
          const regex = /(!?)\[\[([^\]|]+)(?:\|([^\]]+))?\]\]/g;
          let lastIdx = 0;
          let match: RegExpExecArray | null;
          while ((match = regex.exec(text)) !== null) {
            if (match.index > lastIdx) {
              nextChildren.push({ type: 'text', value: text.slice(lastIdx, match.index) });
            }
            const target = match[2]!.trim();
            const alias = match[3]?.trim() || target;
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
              const customTitle = match[2]?.trim() || CALLOUT_TITLES[kind as keyof typeof CALLOUT_TITLES] || kind.toUpperCase();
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

/**
 * Remark 插件：解析 Sedge 扩展的 `<video ...></video>` 与 `<div align="left|center|right|justify">...</div>`
 * 兼容 CommonMark 对 `<video>` 拆分为开/闭两个 inline `html` 节点的解析行为，同时避免启用不安全的 allowDangerousHtml。
 */
function remarkSedgeHtmlBlocks(mode: 'preview' | 'print' | 'word') {
  const buildVideoNode = (video: { src: string; title: string; width: string }): MdastNode => {
    if (mode === 'preview') {
      return {
        type: 'sedgeVideo',
        data: {
          hName: 'video',
          hProperties: {
            src: video.src,
            controls: true,
            width: video.width,
            title: video.title || undefined,
            className: ['sedge-md-video'],
          },
        },
      };
    }
    const label = video.title || video.src.split('/').pop() || t('markdown:media.videoAttachment');
    return {
      type: 'sedgeVideoFallback',
      data: {
        hName: 'p',
        hProperties: { className: ['export-attachment'] },
      },
      children: [{ type: 'text', value: `🎬 ${label}` }],
    };
  };

  return (tree: MdastNode) => {
    const walk = (node: MdastNode) => {
      if (!Array.isArray(node.children)) return;
      const nextChildren: MdastNode[] = [];
      for (const child of node.children) {
        // CommonMark 会把独立一行的 <video ...></video> 解析为 paragraph 内连续的两个 html 节点
        if (child.type === 'paragraph' && Array.isArray(child.children)) {
          const joinedRaw = child.children
            .every((c) => c.type === 'html' && typeof c.value === 'string')
            ? child.children.map((c) => c.value ?? '').join('')
            : '';
          const inlineVideo = joinedRaw ? parseVideoTag(joinedRaw) : null;
          if (inlineVideo) {
            nextChildren.push(buildVideoNode(inlineVideo));
            continue;
          }
        }

        if (child.type === 'html' && typeof child.value === 'string') {
          const video = parseVideoTag(child.value);
          if (video) {
            nextChildren.push(buildVideoNode(video));
            continue;
          }

          const alignBlock = parseAlignBlock(child.value.trim());
          if (alignBlock) {
            nextChildren.push({
              type: 'sedgeAlignBlock',
              data: {
                hName: 'div',
                hProperties: {
                  className: ['sedge-align-block', `sedge-align-${alignBlock.align}`],
                  style: `text-align:${alignBlock.align};`,
                },
              },
              children: [{ type: 'text', value: alignBlock.inner }],
            });
            continue;
          }
        }
        walk(child);
        nextChildren.push(child);
      }
      node.children = nextChildren;
    };
    walk(tree);
  };
}

/**
 * Remark 插件：解析图片 alt 中的 `描述|宽度%|对齐` 元数据，写入 `data-width-percent` 与 `data-align`。
 */
function remarkImageMeta() {
  return (tree: MdastNode) => {
    const walk = (node: MdastNode) => {
      if (!Array.isArray(node.children)) return;
      for (const child of node.children) {
        if (child.type === 'image') {
          const meta = parseImageMeta(child.alt ?? '');
          child.alt = meta.cleanAlt;
          child.data = {
            ...child.data,
            hProperties: {
              ...(child.data?.hProperties ?? {}),
              'data-width-percent': String(meta.widthPercent),
              'data-align': meta.align,
              style:
                meta.widthPercent < 100
                  ? `width:${meta.widthPercent}%;max-width:100%;height:auto;`
                  : 'max-width:100%;height:auto;',
            },
          };
        } else {
          walk(child);
        }
      }
    };
    walk(tree);
  };
}

/**
 * Remark 插件：Word 导出模式下的公式降级（避免 Word 打开 HTML 时 KaTeX 绝对定位错乱）
 */
function remarkWordMathFallback() {
  return (tree: MdastNode) => {
    const walk = (node: MdastNode) => {
      if (!Array.isArray(node.children)) return;
      for (const child of node.children) {
        if (child.type === 'math' || child.type === 'inlineMath') {
          const latex = (child.value ?? '').trim();
          const isBlock = child.type === 'math';
          child.data = {
            hName: isBlock ? 'p' : 'code',
            hProperties: {
              className: [isBlock ? 'export-math-block' : 'export-math'],
            },
          };
          child.children = [{ type: 'text', value: latex }];
        } else {
          walk(child);
        }
      }
    };
    walk(tree);
  };
}

function createProcessor(mode: 'preview' | 'print' | 'word') {
  const base = unified()
    .use(remarkParse)
    .use(remarkFrontmatter, ['yaml'])
    .use(remarkGfm)
    .use(remarkMath)
    .use(remarkWikiLinks)
    .use(remarkCallouts)
    .use(remarkSedgeHtmlBlocks, mode)
    .use(remarkImageMeta);

  if (mode === 'word') {
    return base
      .use(remarkWordMathFallback)
      .use(remarkRehype)
      .use(rehypeStringify);
  }

  return base
    .use(remarkRehype)
    .use(rehypeKatex)
    .use(rehypeStringify);
}

const previewProcessor = createProcessor('preview');
const printProcessor = createProcessor('print');
const wordProcessor = createProcessor('word');

export async function renderMarkdownToHtml(
  markdown: string,
  mode: 'preview' | 'print' | 'word' = 'preview'
): Promise<string> {
  const proc =
    mode === 'word' ? wordProcessor : mode === 'print' ? printProcessor : previewProcessor;
  const file = await proc.process(markdown);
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
 * 彻底剔除 script / on* 事件与危险协议，同时保留 KaTeX MathML/SVG、对齐/宽度样式与安全媒体标签。
 * 在无浏览器 DOM 的 Node 环境中提供确定性安全过滤兜底（Unified 管线本身已禁用 allowDangerousHtml）。
 */
export async function sanitizeMarkdownHtml(rawHtml: string): Promise<string> {
  const DOMPurify = await getDomPurify();
  if (DOMPurify && typeof DOMPurify.sanitize === 'function') {
    return DOMPurify.sanitize(rawHtml, {
      USE_PROFILES: { html: true, svg: true, mathMl: true },
      ADD_TAGS: ['video'],
      ADD_ATTR: [
        'data-wikilink-target',
        'data-callout-type',
        'data-width-percent',
        'data-align',
        'target',
        'rel',
        'controls',
        'width',
        'height',
        'style',
        'title',
      ],
      FORBID_TAGS: ['script', 'iframe', 'object', 'embed', 'form'],
    });
  }
  return rawHtml
    .replace(/<(script|iframe|object|embed|form)\b[\s\S]*?<\/\1>/gi, '')
    .replace(/<(script|iframe|object|embed|form)\b[^>]*\/?>/gi, '')
    .replace(/\s+on[a-z]+\s*=\s*(?:"[^"]*"|'[^']*'|[^\s>]+)/gi, '')
    .replace(/\b(href|src)\s*=\s*(["'])\s*javascript:[^"']*\2/gi, '$1=$2#$2');
}

function escapeAttr(val: string): string {
  return val
    .replace(/&/g, '&amp;')
    .replace(/"/g, '&quot;')
    .replace(/</g, '&lt;')
    .replace(/>/g, '&gt;');
}

/**
 * 统一 Markdown 安全渲染入口（供阅读渲染、PDF 打印与 Word 导出复用）：
 * 1. 基于 Unified + Remark + Rehype + KaTeX 产出语义 HTML；
 * 2. 解析本地 `.assets/` 图片与视频地址；
 * 3. 在 Word 模式下按图片比例补全精确像素 `width` / `height`；
 * 4. 经 DOMPurify 净化后返回安全 HTML。
 */
export async function renderMarkdownToSafeHtml(
  markdown: string,
  options: RenderMarkdownHtmlOptions = {}
): Promise<string> {
  const mode = options.mode ?? 'preview';
  const rawHtml = await renderMarkdownToHtml(markdown, mode);
  let safeHtml = await sanitizeMarkdownHtml(rawHtml);

  const { resolveAssetUrl, measureImageSize } = options;
  if (!resolveAssetUrl && mode !== 'word') {
    return safeHtml;
  }

  // 解析 <img ...> 的本地资产地址，并在 Word 模式下补充精确宽高像素（Word 不支持 max-width:100%）
  const imgMatches = Array.from(safeHtml.matchAll(/<img\b[^>]*>/gi));
  if (imgMatches.length > 0) {
    const replacements = await Promise.all(
      imgMatches.map(async (m) => {
        const tag = m[0];
        const srcMatch = /\bsrc\s*=\s*"([^"]*)"/i.exec(tag);
        if (!srcMatch?.[1]) return { original: tag, next: tag };
        const rawSrc = srcMatch[1];
        let resolvedSrc = rawSrc;
        if (resolveAssetUrl && !/^(?:https?:|data:|blob:)/i.test(rawSrc)) {
          const sub = extractAssetSubPathFromRef(rawSrc);
          if (sub) {
            const url = await resolveAssetUrl(sub).catch(() => null);
            if (url) resolvedSrc = url;
          }
        }

        let nextTag =
          resolvedSrc !== rawSrc
            ? tag.replace(srcMatch[0], `src="${escapeAttr(resolvedSrc)}"`)
            : tag;

        if (mode === 'word') {
          const pctMatch = /\bdata-width-percent\s*=\s*"(\d+)"/i.exec(nextTag);
          const widthPercent = pctMatch?.[1]
            ? Math.min(100, Math.max(15, Number(pctMatch[1])))
            : 100;
          const MAX_DOC_CONTENT_PX = 580;
          const targetBoxW = Math.round((MAX_DOC_CONTENT_PX * widthPercent) / 100);
          const natural = measureImageSize ? await measureImageSize(resolvedSrc) : null;
          let sizeAttrs = `width="${targetBoxW}"`;
          let sizeStyle = `width:${targetBoxW}px;max-width:100%;height:auto;border-radius:8px;`;
          if (natural && natural.w > 0 && natural.h > 0) {
            const displayW =
              widthPercent === 100 ? Math.min(natural.w, targetBoxW) : targetBoxW;
            const displayH = Math.max(1, Math.round((displayW * natural.h) / natural.w));
            sizeAttrs = `width="${displayW}" height="${displayH}"`;
            sizeStyle = `width:${displayW}px;height:${displayH}px;max-width:100%;border-radius:8px;`;
          }
          nextTag = nextTag
            .replace(/\s+(?:width|height)\s*=\s*"[^"]*"/gi, '')
            .replace(/\s+style\s*=\s*"[^"]*"/gi, '')
            .replace(/\/?>$/, ` ${sizeAttrs} style="${sizeStyle}" />`);
        }

        return { original: tag, next: nextTag };
      })
    );

    for (const rep of replacements) {
      if (rep.original !== rep.next) {
        safeHtml = safeHtml.replace(rep.original, rep.next);
      }
    }
  }

  // 解析预览态 <video src="..."> 的本地资产地址
  if (mode === 'preview' && resolveAssetUrl) {
    const videoMatches = Array.from(safeHtml.matchAll(/<video\b[^>]*>/gi));
    for (const m of videoMatches) {
      const tag = m[0];
      const srcMatch = /\bsrc\s*=\s*"([^"]*)"/i.exec(tag);
      if (!srcMatch?.[1] || /^(?:https?:|data:|blob:)/i.test(srcMatch[1])) continue;
      const sub = extractAssetSubPathFromRef(srcMatch[1]);
      if (!sub) continue;
      const url = await resolveAssetUrl(sub).catch(() => null);
      if (url) {
        const nextTag = tag.replace(srcMatch[0], `src="${escapeAttr(url)}"`);
        safeHtml = safeHtml.replace(tag, nextTag);
      }
    }
  }

  return safeHtml;
}
