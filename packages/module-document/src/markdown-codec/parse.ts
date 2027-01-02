import type { JSONContent } from '@tiptap/core';
import { unified } from 'unified';
import remarkParse from 'remark-parse';
import remarkFrontmatter from 'remark-frontmatter';
import remarkGfm from 'remark-gfm';
import remarkMath from 'remark-math';
import { stripContentExtension } from '@sedge/core';
import {
  parseAlignBlock,
  parseCalloutHeader,
  parseImageMeta,
  parseVideoTag,
} from '@sedge/editor-shared';
import { computeBlockSemanticHash } from './hash';
import type {
  MarkdownSourceSnapshot,
  MarkdownStyleProfile,
  ParsedMarkdownDocument,
  SourceBlockRecord,
} from './types';

export interface MdastPosition {
  start?: { line?: number; column?: number; offset?: number };
  end?: { line?: number; column?: number; offset?: number };
}

export interface MdastNode {
  type: string;
  value?: string;
  depth?: number;
  ordered?: boolean;
  start?: number | null;
  checked?: boolean | null;
  lang?: string | null;
  meta?: string | null;
  url?: string;
  alt?: string | null;
  title?: string | null;
  align?: Array<'left' | 'center' | 'right' | null>;
  identifier?: string;
  label?: string;
  referenceType?: 'shortcut' | 'collapsed' | 'full';
  children?: MdastNode[];
  position?: MdastPosition;
}

const mdParser = unified()
  .use(remarkParse)
  .use(remarkFrontmatter, ['yaml'])
  .use(remarkGfm)
  .use(remarkMath);

export function parseMdastTree(markdown: string): MdastNode {
  return mdParser.parse(markdown) as unknown as MdastNode;
}

function getRawSlice(source: string, node: MdastNode): string | null {
  const start = node.position?.start?.offset;
  const end = node.position?.end?.offset;
  if (typeof start === 'number' && typeof end === 'number' && start >= 0 && end >= start) {
    return source.slice(start, end);
  }
  return null;
}

const SNIFF_MAX_BYTES = 16 * 1024;
const SNIFF_MAX_LINES = 400;
const SNIFF_BULLET_RE = /^[ \t]*([-*+])[ \t]+\S/;
const SNIFF_TILDE_FENCE_RE = /^[ \t]*~{3,}/;
const SNIFF_TICK_FENCE_RE = /^[ \t]*`{3,}/;
const SNIFF_HR_RE = /^[ \t]*(-{3,}|\*{3,}|_{3,})[ \t]*$/;
const SNIFF_UNDERSCORE_STRONG_RE = /__[^_\n]+__/g;
const SNIFF_STAR_STRONG_RE = /\*\*[^*\n]+\*\*/g;
const SNIFF_UNDERSCORE_EM_RE = /(?<!_)_[^_\n]+_(?!_)/g;
const SNIFF_STAR_EM_RE = /(?<!\*)\*[^*\n]+\*(?!\*)/g;

function countRegexMatches(text: string, re: RegExp): number {
  re.lastIndex = 0;
  let count = 0;
  while (re.exec(text) !== null) {
    count += 1;
  }
  return count;
}

export function sniffMarkdownStyle(rawMarkdown: string): MarkdownStyleProfile {
  const hasBom = rawMarkdown.startsWith('\uFEFF');
  const contentStart = hasBom ? 1 : 0;
  const trailingNewline = rawMarkdown.length > contentStart && rawMarkdown.endsWith('\n');

  const sampleEnd = Math.min(rawMarkdown.length, contentStart + SNIFF_MAX_BYTES);
  let crlfCount = 0;
  let lfCount = 0;
  const bulletCounts = { '-': 0, '*': 0, '+': 0 };
  let tildeFences = 0;
  let tickFences = 0;
  let underscoreStrong = 0;
  let starStrong = 0;
  let underscoreEm = 0;
  let starEm = 0;
  let hrMarker: string | null = null;

  let lineStart = contentStart;
  let lineCount = 0;
  while (lineStart < sampleEnd && lineCount < SNIFF_MAX_LINES) {
    const nlIdx = rawMarkdown.indexOf('\n', lineStart);
    const hasNewline = nlIdx !== -1 && nlIdx < sampleEnd;
    let lineEnd = hasNewline ? nlIdx : sampleEnd;
    if (hasNewline) {
      if (nlIdx > lineStart && rawMarkdown.charCodeAt(nlIdx - 1) === 13) {
        crlfCount += 1;
        lineEnd = nlIdx - 1;
      } else {
        lfCount += 1;
      }
    }

    const line = rawMarkdown.slice(lineStart, lineEnd);
    if (line.length > 0) {
      const bm = SNIFF_BULLET_RE.exec(line);
      if (bm) {
        bulletCounts[bm[1] as '-' | '*' | '+'] += 1;
      } else if (SNIFF_TILDE_FENCE_RE.test(line)) {
        tildeFences += 1;
      } else if (SNIFF_TICK_FENCE_RE.test(line)) {
        tickFences += 1;
      } else if (hrMarker === null) {
        const hm = SNIFF_HR_RE.exec(line);
        if (hm) {
          hrMarker = hm[1]!;
        }
      }

      if (line.includes('_')) {
        underscoreStrong += countRegexMatches(line, SNIFF_UNDERSCORE_STRONG_RE);
        underscoreEm += countRegexMatches(line, SNIFF_UNDERSCORE_EM_RE);
      }
      if (line.includes('*')) {
        starStrong += countRegexMatches(line, SNIFF_STAR_STRONG_RE);
        starEm += countRegexMatches(line, SNIFF_STAR_EM_RE);
      }
    }

    lineCount += 1;
    if (!hasNewline) break;
    lineStart = nlIdx + 1;
  }

  const lineEnding: '\n' | '\r\n' = crlfCount > lfCount ? '\r\n' : '\n';

  let bulletMarker: '-' | '*' | '+' = '-';
  if (bulletCounts['*'] > bulletCounts['-'] && bulletCounts['*'] >= bulletCounts['+']) {
    bulletMarker = '*';
  } else if (bulletCounts['+'] > bulletCounts['-'] && bulletCounts['+'] > bulletCounts['*']) {
    bulletMarker = '+';
  }

  const fenceChar: '`' | '~' = tildeFences > tickFences ? '~' : '`';
  const strongMarker: '**' | '__' = underscoreStrong > starStrong ? '__' : '**';
  const emphasisMarker: '*' | '_' = underscoreEm > starEm ? '_' : '*';

  return {
    lineEnding,
    trailingNewline,
    hasBom,
    bulletMarker,
    emphasisMarker,
    strongMarker,
    fenceChar,
    hrMarker: hrMarker ?? '---',
  };
}

let codecBlockSeq = 0;
function nextCodecBlockId(): string {
  codecBlockSeq += 1;
  return `mdblk_${codecBlockSeq.toString(36)}`;
}

type PmMark = NonNullable<JSONContent['marks']>[number];

const WIKILINK_RE = /\[\[([^\]|]+)(?:\|([^\]]+))?\]\]/g;

function pushTextWithWikiLinks(text: string, marks: PmMark[], out: JSONContent[]): void {
  if (!text) return;
  if (!text.includes('[[')) {
    out.push(marks.length > 0 ? { type: 'text', text, marks: [...marks] } : { type: 'text', text });
    return;
  }
  WIKILINK_RE.lastIndex = 0;
  let lastIdx = 0;
  let match: RegExpExecArray | null;
  while ((match = WIKILINK_RE.exec(text)) !== null) {
    if (match.index > lastIdx) {
      const seg = text.slice(lastIdx, match.index);
      out.push(marks.length > 0 ? { type: 'text', text: seg, marks: [...marks] } : { type: 'text', text: seg });
    }
    const targetPath = (match[1] ?? '').trim();
    const alias = match[2]?.trim();
    if (targetPath) {
      out.push({
        type: 'docRef',
        attrs: {
          targetPath,
          label: alias || stripContentExtension(targetPath.split('/').pop() ?? targetPath),
          contentKind: 'markdown',
        },
      });
    }
    lastIdx = match.index + match[0].length;
  }
  if (lastIdx < text.length) {
    const tail = text.slice(lastIdx);
    out.push(marks.length > 0 ? { type: 'text', text: tail, marks: [...marks] } : { type: 'text', text: tail });
  }
}

interface RefDefMap {
  readonly urls: Map<string, string>;
}

function collectDefinitions(tree: MdastNode): RefDefMap {
  const urls = new Map<string, string>();
  const walk = (node: MdastNode) => {
    if (node.type === 'definition' && node.identifier && node.url) {
      urls.set(node.identifier.toLowerCase(), node.url);
    }
    for (const child of node.children ?? []) {
      walk(child);
    }
  };
  walk(tree);
  return { urls };
}

function convertMdastInlines(
  nodes: readonly MdastNode[] | undefined,
  source: string,
  defs: RefDefMap,
  activeMarks: PmMark[] = []
): JSONContent[] {
  if (!nodes || nodes.length === 0) return [];
  const out: JSONContent[] = [];

  for (const node of nodes) {
    switch (node.type) {
      case 'text': {
        if (node.value) {
          pushTextWithWikiLinks(node.value, activeMarks, out);
        }
        break;
      }
      case 'strong': {
        out.push(...convertMdastInlines(node.children, source, defs, [...activeMarks, { type: 'bold' }]));
        break;
      }
      case 'emphasis': {
        out.push(...convertMdastInlines(node.children, source, defs, [...activeMarks, { type: 'italic' }]));
        break;
      }
      case 'delete': {
        out.push(...convertMdastInlines(node.children, source, defs, [...activeMarks, { type: 'strike' }]));
        break;
      }
      case 'inlineCode': {
        if (node.value) {
          out.push({
            type: 'text',
            text: node.value,
            marks: [...activeMarks, { type: 'code' }],
          });
        }
        break;
      }
      case 'inlineMath': {
        const latex = (node.value ?? '').trim();
        out.push({
          type: 'mathBlock',
          attrs: { latex },
        });
        break;
      }
      case 'link': {
        const href = (node.url ?? '').trim();
        const nextMarks: PmMark[] = href
          ? [...activeMarks, { type: 'link', attrs: { href } }]
          : activeMarks;
        const inner = convertMdastInlines(node.children, source, defs, nextMarks);
        if (inner.length > 0) {
          out.push(...inner);
        } else if (href) {
          out.push({ type: 'text', text: href, marks: nextMarks });
        }
        break;
      }
      case 'linkReference': {
        const refId = node.label || node.identifier || '';
        const href = defs.urls.get((node.identifier ?? refId).toLowerCase()) ?? '';
        const refType = node.referenceType ?? 'full';
        const nextMarks: PmMark[] = [
          ...activeMarks,
          {
            type: 'link',
            attrs: { href: href || `#ref:${refId}`, refId, refType },
          },
        ];
        const inner = convertMdastInlines(node.children, source, defs, nextMarks);
        if (inner.length > 0) {
          out.push(...inner);
        } else if (refId) {
          out.push({ type: 'text', text: refId, marks: nextMarks });
        }
        break;
      }
      case 'image':
      case 'imageReference': {
        // 段落内混排图片/徽章通过 rawMarkdownInline 安全保留，独立图片段落已在 convertMdastParagraph 映射为 SedgeImageNode
        const raw = getRawSlice(source, node) ?? `![${node.alt ?? ''}](${node.url ?? ''})`;
        out.push({ type: 'rawMarkdownInline', attrs: { raw } });
        break;
      }
      case 'break': {
        out.push({ type: 'hardBreak' });
        break;
      }
      case 'html': {
        const raw = node.value ?? '';
        if (/^<br\s*\/?>$/i.test(raw.trim())) {
          out.push({ type: 'hardBreak' });
        } else if (raw) {
          out.push({ type: 'rawMarkdownInline', attrs: { raw } });
        }
        break;
      }
      case 'footnoteReference': {
        const id = node.identifier ?? node.label ?? '';
        if (id) {
          out.push({ type: 'rawMarkdownInline', attrs: { raw: `[^${id}]` } });
        }
        break;
      }
      default: {
        const exactRaw = getRawSlice(source, node);
        if (exactRaw) {
          out.push({ type: 'rawMarkdownInline', attrs: { raw: exactRaw } });
        } else if (Array.isArray(node.children)) {
          out.push(...convertMdastInlines(node.children, source, defs, activeMarks));
        }
        break;
      }
    }
  }

  return out;
}

function parseInlineFragment(rawInline: string, defs: RefDefMap): JSONContent[] {
  const tree = parseMdastTree(rawInline);
  const first = tree.children?.[0];
  if (first && first.type === 'paragraph') {
    return convertMdastInlines(first.children, rawInline, defs);
  }
  return rawInline ? [{ type: 'text', text: rawInline }] : [];
}

function extractPlainText(node: MdastNode): string {
  if (typeof node.value === 'string') return node.value;
  if (!Array.isArray(node.children)) return '';
  return node.children.map(extractPlainText).join('');
}

function convertMdastParagraph(
  node: MdastNode,
  source: string,
  defs: RefDefMap,
  isTopLevel: boolean,
  blockId?: string
): JSONContent {
  const children = node.children ?? [];
  const topAttrs = isTopLevel && blockId ? { blockId } : {};

  // 1. 独立图片段落 -> 复用统一 SedgeImageNode
  if (isTopLevel && children.length === 1 && children[0]?.type === 'image') {
    const img = children[0];
    const meta = parseImageMeta(img.alt ?? '');
    return {
      type: 'sedgeImage',
      attrs: {
        assetPath: (img.url ?? '').trim(),
        caption: meta.cleanAlt,
        widthPercent: meta.widthPercent,
        align: meta.align,
        ...topAttrs,
      },
    };
  }

  // 2. 独立 <video ...></video> 行
  if (children.length > 0 && children.every((c) => c.type === 'html')) {
    const joined = children.map((c) => c.value ?? '').join('').trim();
    const video = parseVideoTag(joined);
    if (video && isTopLevel) {
      return {
        type: 'sedgeVideo',
        attrs: {
          assetPath: video.src,
          fileName: video.title || video.src.split('/').pop() || '视频',
          ...topAttrs,
        },
      };
    }
    const aligned = parseAlignBlock(joined);
    if (aligned) {
      const inner = parseInlineFragment(aligned.inner, defs);
      return {
        type: 'paragraph',
        attrs: { textAlign: aligned.align, ...topAttrs },
        ...(inner.length > 0 ? { content: inner } : {}),
      };
    }
  }

  // 3. 单行 <div align="...">...</div>
  const rawSlice = getRawSlice(source, node);
  if (rawSlice && !rawSlice.includes('\n')) {
    const aligned = parseAlignBlock(rawSlice);
    if (aligned) {
      const inner = parseInlineFragment(aligned.inner, defs);
      return {
        type: 'paragraph',
        attrs: { textAlign: aligned.align, ...topAttrs },
        ...(inner.length > 0 ? { content: inner } : {}),
      };
    }
  }

  const content = convertMdastInlines(children, source, defs);
  return {
    type: 'paragraph',
    ...(Object.keys(topAttrs).length > 0 ? { attrs: topAttrs } : {}),
    ...(content.length > 0 ? { content } : {}),
  };
}

function convertMdastBlockquote(
  node: MdastNode,
  source: string,
  defs: RefDefMap,
  isTopLevel: boolean,
  blockId?: string
): JSONContent {
  const children = node.children ?? [];
  const topAttrs = isTopLevel && blockId ? { blockId } : {};

  if (children.length > 0 && children[0]!.type === 'paragraph') {
    const firstPara = children[0]!;
    const firstText = extractPlainText(firstPara);
    const lines = firstText.split('\n');
    const firstLine = (lines[0] ?? '').trim();
    const calloutHeader = parseCalloutHeader(`> ${firstLine}`);
    if (calloutHeader) {
      const bodyBlocks: JSONContent[] = [];
      const restOfFirst = lines.slice(1).join('\n').trim();
      if (restOfFirst) {
        const inner = parseInlineFragment(restOfFirst, defs);
        bodyBlocks.push(inner.length > 0 ? { type: 'paragraph', content: inner } : { type: 'paragraph' });
      }
      for (const child of children.slice(1)) {
        bodyBlocks.push(...convertMdastBlockList([child], source, defs, false));
      }
      if (bodyBlocks.length === 0) {
        bodyBlocks.push({ type: 'paragraph' });
      }
      return {
        type: 'callout',
        attrs: {
          calloutType: calloutHeader.kind,
          ...topAttrs,
        },
        content: bodyBlocks,
      };
    }
  }

  const converted = convertMdastBlockList(children, source, defs, false);
  return {
    type: 'blockquote',
    ...(Object.keys(topAttrs).length > 0 ? { attrs: topAttrs } : {}),
    content: converted.length > 0 ? converted : [{ type: 'paragraph' }],
  };
}

function convertMdastList(
  node: MdastNode,
  source: string,
  defs: RefDefMap,
  isTopLevel: boolean,
  blockId?: string
): JSONContent {
  const items = node.children ?? [];
  const topAttrs = isTopLevel && blockId ? { blockId } : {};
  const isTaskList = items.some((item) => typeof item.checked === 'boolean');

  if (isTaskList) {
    return {
      type: 'taskList',
      ...(Object.keys(topAttrs).length > 0 ? { attrs: topAttrs } : {}),
      content: items.map((item) => {
        const blocks = convertMdastBlockList(item.children ?? [], source, defs, false);
        return {
          type: 'taskItem',
          attrs: { checked: Boolean(item.checked) },
          content: blocks.length > 0 ? blocks : [{ type: 'paragraph' }],
        };
      }),
    };
  }

  if (node.ordered) {
    return {
      type: 'orderedList',
      attrs: {
        start: typeof node.start === 'number' && node.start > 0 ? node.start : 1,
        ...topAttrs,
      },
      content: items.map((item) => {
        const blocks = convertMdastBlockList(item.children ?? [], source, defs, false);
        return {
          type: 'listItem',
          content: blocks.length > 0 ? blocks : [{ type: 'paragraph' }],
        };
      }),
    };
  }

  return {
    type: 'bulletList',
    ...(Object.keys(topAttrs).length > 0 ? { attrs: topAttrs } : {}),
    content: items.map((item) => {
      const blocks = convertMdastBlockList(item.children ?? [], source, defs, false);
      return {
        type: 'listItem',
        content: blocks.length > 0 ? blocks : [{ type: 'paragraph' }],
      };
    }),
  };
}

function convertMdastTable(
  node: MdastNode,
  source: string,
  defs: RefDefMap,
  isTopLevel: boolean,
  blockId?: string
): JSONContent {
  const rows = node.children ?? [];
  const aligns = node.align ?? [];
  const topAttrs = isTopLevel && blockId ? { blockId } : {};
  return {
    type: 'table',
    ...(Object.keys(topAttrs).length > 0 ? { attrs: topAttrs } : {}),
    content: rows.map((row, rowIdx) => {
      const cells = row.children ?? [];
      return {
        type: 'tableRow',
        content: cells.map((cell, colIdx) => {
          const inlines = convertMdastInlines(cell.children, source, defs);
          const colAlign = aligns[colIdx] ?? null;
          return {
            type: rowIdx === 0 ? 'tableHeader' : 'tableCell',
            content: [
              {
                type: 'paragraph',
                ...(colAlign ? { attrs: { textAlign: colAlign } } : {}),
                ...(inlines.length > 0 ? { content: inlines } : {}),
              },
            ],
          };
        }),
      };
    }),
  };
}

function convertSingleMdastBlock(
  node: MdastNode,
  source: string,
  defs: RefDefMap,
  isTopLevel: boolean,
  blockId?: string
): JSONContent | null {
  const topAttrs = isTopLevel && blockId ? { blockId } : {};

  switch (node.type) {
    case 'yaml': {
      const raw = getRawSlice(source, node) ?? `---\n${node.value ?? ''}\n---`;
      return { type: 'frontmatterBlock', attrs: { raw, ...topAttrs } };
    }
    case 'heading': {
      const level = Math.min(6, Math.max(1, node.depth ?? 1));
      const content = convertMdastInlines(node.children, source, defs);
      return {
        type: 'heading',
        attrs: { level, ...topAttrs },
        ...(content.length > 0 ? { content } : {}),
      };
    }
    case 'paragraph':
      return convertMdastParagraph(node, source, defs, isTopLevel, blockId);
    case 'blockquote':
      return convertMdastBlockquote(node, source, defs, isTopLevel, blockId);
    case 'list':
      return convertMdastList(node, source, defs, isTopLevel, blockId);
    case 'code': {
      const language = (node.lang ?? '').trim() || 'plaintext';
      const value = node.value ?? '';
      return {
        type: 'codeBlock',
        attrs: { language, ...topAttrs },
        ...(value ? { content: [{ type: 'text', text: value }] } : {}),
      };
    }
    case 'thematicBreak':
      return {
        type: 'horizontalRule',
        ...(Object.keys(topAttrs).length > 0 ? { attrs: topAttrs } : {}),
      };
    case 'table':
      return convertMdastTable(node, source, defs, isTopLevel, blockId);
    case 'math':
      return {
        type: 'displayMathBlock',
        attrs: { latex: (node.value ?? '').trim(), ...topAttrs },
      };
    case 'html': {
      const rawTrimmed = (node.value ?? '').trim();
      const video = parseVideoTag(rawTrimmed);
      if (video && isTopLevel) {
        return {
          type: 'sedgeVideo',
          attrs: {
            assetPath: video.src,
            fileName: video.title || video.src.split('/').pop() || '视频',
            ...topAttrs,
          },
        };
      }
      const aligned = parseAlignBlock(rawTrimmed);
      if (aligned) {
        const inner = parseInlineFragment(aligned.inner, defs);
        return {
          type: 'paragraph',
          attrs: { textAlign: aligned.align, ...topAttrs },
          ...(inner.length > 0 ? { content: inner } : {}),
        };
      }
      const exactRaw = getRawSlice(source, node) ?? node.value ?? '';
      return { type: 'rawMarkdownBlock', attrs: { raw: exactRaw, ...topAttrs } };
    }
    case 'definition':
    case 'footnoteDefinition': {
      const exactRaw = getRawSlice(source, node) ?? '';
      return exactRaw ? { type: 'rawMarkdownBlock', attrs: { raw: exactRaw, ...topAttrs } } : null;
    }
    default: {
      const exactRaw = getRawSlice(source, node);
      return exactRaw ? { type: 'rawMarkdownBlock', attrs: { raw: exactRaw, ...topAttrs } } : null;
    }
  }
}

function convertMdastBlockList(
  nodes: readonly MdastNode[],
  source: string,
  defs: RefDefMap,
  isTopLevel: boolean
): JSONContent[] {
  const out: JSONContent[] = [];
  for (let i = 0; i < nodes.length; i += 1) {
    const node = nodes[i]!;
    // 识别多节点跨度 <details><summary>...</summary> ... </details>
    if (node.type === 'html') {
      const raw = (node.value ?? '').trim();
      const detailsOpen = /^<details\b[^>]*>\s*<summary>([\s\S]*?)<\/summary>/i.exec(raw);
      if (detailsOpen) {
        const summary = (detailsOpen[1] ?? '').trim() || '折叠列表';
        const innerMdast: MdastNode[] = [];
        const tailAfterSummary = raw
          .slice(detailsOpen[0].length)
          .replace(/<\/details>\s*$/i, '')
          .trim();
        if (tailAfterSummary) {
          innerMdast.push(...(parseMdastTree(tailAfterSummary).children ?? []));
        }
        if (!/<\/details>\s*$/i.test(raw)) {
          while (i + 1 < nodes.length) {
            i += 1;
            const nextNode = nodes[i]!;
            if (nextNode.type === 'html' && /^\s*<\/details>\s*$/i.test(nextNode.value ?? '')) {
              break;
            }
            innerMdast.push(nextNode);
          }
        }
        const bodyNodes = convertMdastBlockList(innerMdast, source, defs, false);
        const topAttrs = isTopLevel ? { blockId: nextCodecBlockId() } : {};
        out.push({
          type: 'detailsBlock',
          attrs: { summary, open: true, ...topAttrs },
          content: bodyNodes.length > 0 ? bodyNodes : [{ type: 'paragraph' }],
        });
        continue;
      }
    }

    const blockId = isTopLevel ? nextCodecBlockId() : undefined;
    const converted = convertSingleMdastBlock(node, source, defs, isTopLevel, blockId);
    if (converted) {
      out.push(converted);
    }
  }
  return out;
}

/**
 * 将标准 Markdown 解析为统一 Schema 的 ProseMirror JSON，并同时生成块级源切片快照供无损保存使用。
 */
export function parseMarkdownToUnifiedDoc(rawMarkdown: string): ParsedMarkdownDocument {
  const styleProfile = sniffMarkdownStyle(rawMarkdown);
  const withoutBom = styleProfile.hasBom ? rawMarkdown.slice(1) : rawMarkdown;
  const normalized = withoutBom.replace(/\r\n/g, '\n');

  if (!normalized.trim()) {
    const emptyBlock: JSONContent = {
      type: 'paragraph',
      attrs: { blockId: nextCodecBlockId() },
    };
    const snapshot: MarkdownSourceSnapshot = {
      canonicalMarkdown: rawMarkdown,
      styleProfile,
      records: [],
      leadingWhitespace: normalized,
      trailingWhitespace: '',
    };
    return {
      doc: { type: 'doc', content: [emptyBlock] },
      snapshot,
    };
  }

  const tree = parseMdastTree(normalized);
  const defs = collectDefinitions(tree);
  const topNodes = tree.children ?? [];

  const blocks: JSONContent[] = [];
  const rawSpans: Array<{ start: number; end: number; block: JSONContent; blockId: string }> = [];

  for (let i = 0; i < topNodes.length; i += 1) {
    const node = topNodes[i]!;
    const startOffset = node.position?.start?.offset ?? 0;
    let endOffset = node.position?.end?.offset ?? startOffset;

    // 跨节点 <details> 合并为一个顶层块，保持完整原始切片区间
    if (node.type === 'html') {
      const raw = (node.value ?? '').trim();
      const detailsOpen = /^<details\b[^>]*>\s*<summary>([\s\S]*?)<\/summary>/i.exec(raw);
      if (detailsOpen) {
        const summary = (detailsOpen[1] ?? '').trim() || '折叠列表';
        const innerMdast: MdastNode[] = [];
        const tailAfterSummary = raw
          .slice(detailsOpen[0].length)
          .replace(/<\/details>\s*$/i, '')
          .trim();
        if (tailAfterSummary) {
          innerMdast.push(...(parseMdastTree(tailAfterSummary).children ?? []));
        }
        if (!/<\/details>\s*$/i.test(raw)) {
          while (i + 1 < topNodes.length) {
            i += 1;
            const nextNode = topNodes[i]!;
            endOffset = nextNode.position?.end?.offset ?? endOffset;
            if (nextNode.type === 'html' && /^\s*<\/details>\s*$/i.test(nextNode.value ?? '')) {
              break;
            }
            innerMdast.push(nextNode);
          }
        }
        const bodyNodes = convertMdastBlockList(innerMdast, normalized, defs, false);
        const blockId = nextCodecBlockId();
        const block: JSONContent = {
          type: 'detailsBlock',
          attrs: { summary, open: true, blockId },
          content: bodyNodes.length > 0 ? bodyNodes : [{ type: 'paragraph' }],
        };
        blocks.push(block);
        rawSpans.push({ start: startOffset, end: endOffset, block, blockId });
        continue;
      }
    }

    const blockId = nextCodecBlockId();
    const block = convertSingleMdastBlock(node, normalized, defs, true, blockId);
    if (block) {
      blocks.push(block);
      rawSpans.push({ start: startOffset, end: endOffset, block, blockId });
    }
  }

  const leadingWhitespace =
    rawSpans.length > 0 ? normalized.slice(0, rawSpans[0]!.start) : '';
  const trailingWhitespace =
    rawSpans.length > 0 ? normalized.slice(rawSpans[rawSpans.length - 1]!.end) : '';

  const records: SourceBlockRecord[] = rawSpans.map((span, idx) => {
    const nextSpan = rawSpans[idx + 1];
    const gapAfter = nextSpan ? normalized.slice(span.end, nextSpan.start) : null;
    return {
      initialBlockId: span.blockId,
      nodeType: span.block.type ?? 'paragraph',
      semanticHash: computeBlockSemanticHash(span.block),
      rawSlice: normalized.slice(span.start, span.end),
      originalIndex: idx,
      gapAfter,
      startOffset: span.start,
      endOffset: span.end,
    };
  });

  const snapshot: MarkdownSourceSnapshot = {
    canonicalMarkdown: rawMarkdown,
    styleProfile,
    records,
    leadingWhitespace,
    trailingWhitespace,
  };

  return {
    doc: {
      type: 'doc',
      content: blocks.length > 0 ? blocks : [{ type: 'paragraph', attrs: { blockId: nextCodecBlockId() } }],
    },
    snapshot,
  };
}
