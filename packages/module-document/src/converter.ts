import type { JSONContent } from '@tiptap/core';
import { unified } from 'unified';
import remarkParse from 'remark-parse';
import remarkFrontmatter from 'remark-frontmatter';
import remarkGfm from 'remark-gfm';
import remarkMath from 'remark-math';
import { extractSemanticDocumentView, stripContentExtension } from '@sedge/core';
import { t } from '@sedge/i18n';
import {
  formatVideoTag,
  parseAlignBlock,
  parseImageMeta,
  parseVideoTag,
} from '@sedge/editor-shared';
import type { SemanticDocumentView } from '@sedge/shared-types';
import {
  parseAndMigrateRichDocument,
  type RichDocumentPayloadV1,
  type RichDocumentProperty,
} from './schema';
import {
  parseFrontmatterYaml,
  serializePropertiesToYamlBlock,
} from './markdown-codec/frontmatter-codec';

export interface LossyConversionWarning {
  readonly code:
    | 'text-color'
    | 'highlight'
    | 'underline'
    | 'details-state'
    | 'image-width'
    | 'image-crop'
    | 'columns'
    | 'interactive-block'
    | 'doc-ref-card'
    | 'block-ids';
  readonly label: string;
  readonly count: number;
  readonly detail: string;
}

export interface RichDocToMarkdownResult {
  readonly markdown: string;
  readonly warnings: LossyConversionWarning[];
  readonly isLossy: boolean;
}

interface MdastNode {
  type: string;
  value?: string;
  depth?: number;
  ordered?: boolean;
  checked?: boolean | null;
  lang?: string | null;
  url?: string;
  alt?: string | null;
  align?: Array<'left' | 'center' | 'right' | null>;
  children?: MdastNode[];
}

const mdastParser = unified()
  .use(remarkParse)
  .use(remarkFrontmatter, ['yaml'])
  .use(remarkGfm)
  .use(remarkMath);

let blockCounter = 0;
function nextBlockId(): string {
  blockCounter += 1;
  return `blk_${Date.now().toString(36)}_${blockCounter.toString(36)}`;
}

type TiptapMark = NonNullable<JSONContent['marks']>[number];

function pushTextWithWikiLinks(
  text: string,
  marks: TiptapMark[],
  out: JSONContent[]
): void {
  if (!text) return;
  if (!text.includes('[[')) {
    out.push(marks.length > 0 ? { type: 'text', text, marks: [...marks] } : { type: 'text', text });
    return;
  }
  const regex = /\[\[([^\]|]+)(?:\|([^\]]+))?\]\]/g;
  let lastIdx = 0;
  let match: RegExpExecArray | null;
  while ((match = regex.exec(text)) !== null) {
    if (match.index > lastIdx) {
      const seg = text.slice(lastIdx, match.index);
      out.push(
        marks.length > 0 ? { type: 'text', text: seg, marks: [...marks] } : { type: 'text', text: seg }
      );
    }
    const cleanTarget = match[1]!.trim();
    const alias = match[2]?.trim();
    out.push({
      type: 'docRef',
      attrs: {
        targetPath: cleanTarget,
        label: alias || stripContentExtension(cleanTarget.split('/').pop() ?? cleanTarget),
        contentKind: 'markdown',
      },
    });
    lastIdx = match.index + match[0].length;
  }
  if (lastIdx < text.length) {
    const tail = text.slice(lastIdx);
    out.push(
      marks.length > 0 ? { type: 'text', text: tail, marks: [...marks] } : { type: 'text', text: tail }
    );
  }
}

function convertMdastInline(nodes: readonly MdastNode[] | undefined, inheritedMarks: TiptapMark[] = []): JSONContent[] {
  if (!nodes || nodes.length === 0) return [];
  const out: JSONContent[] = [];

  for (const node of nodes) {
    switch (node.type) {
      case 'text': {
        if (node.value) {
          pushTextWithWikiLinks(node.value, inheritedMarks, out);
        }
        break;
      }
      case 'strong': {
        out.push(...convertMdastInline(node.children, [...inheritedMarks, { type: 'bold' }]));
        break;
      }
      case 'emphasis': {
        out.push(...convertMdastInline(node.children, [...inheritedMarks, { type: 'italic' }]));
        break;
      }
      case 'delete': {
        out.push(...convertMdastInline(node.children, [...inheritedMarks, { type: 'strike' }]));
        break;
      }
      case 'inlineCode': {
        if (node.value) {
          out.push({
            type: 'text',
            text: node.value,
            marks: [...inheritedMarks, { type: 'code' }],
          });
        }
        break;
      }
      case 'inlineMath': {
        const latex = (node.value ?? '').trim();
        if (latex) {
          out.push({
            type: 'mathBlock',
            attrs: { latex },
          });
        }
        break;
      }
      case 'link': {
        const href = node.url ?? '';
        const linkMarks: TiptapMark[] = [...inheritedMarks, { type: 'link', attrs: { href } }];
        const children = convertMdastInline(node.children, linkMarks);
        if (children.length > 0) {
          out.push(...children);
        } else if (href) {
          out.push({ type: 'text', text: href, marks: linkMarks });
        }
        break;
      }
      case 'image': {
        // 段落内混排图片降级保留可读文本链接或描述
        const meta = parseImageMeta(node.alt ?? '');
        const label = meta.cleanAlt || node.url || t('document:converter.defaultImage');
        out.push({
          type: 'text',
          text: label,
          marks: node.url ? [...inheritedMarks, { type: 'link', attrs: { href: node.url } }] : inheritedMarks.length > 0 ? [...inheritedMarks] : undefined,
        });
        break;
      }
      case 'break': {
        out.push({ type: 'hardBreak' });
        break;
      }
      default: {
        if (node.children) {
          out.push(...convertMdastInline(node.children, inheritedMarks));
        } else if (node.value) {
          pushTextWithWikiLinks(node.value, inheritedMarks, out);
        }
      }
    }
  }

  return out;
}

function parseFrontmatterProperties(yamlText: string): RichDocumentProperty[] {
  const parsed = parseFrontmatterYaml(yamlText);
  return parsed.properties;
}

function convertMdastParagraph(node: MdastNode, isTopLevel: boolean): JSONContent {
  const children = node.children ?? [];

  // 1. 独立图片段落 ![alt|width%|align](src) -> sedgeImage
  if (isTopLevel && children.length === 1 && children[0]?.type === 'image') {
    const img = children[0];
    const meta = parseImageMeta(img.alt ?? '');
    return {
      type: 'sedgeImage',
      attrs: {
        assetPath: img.url ?? '',
        caption: meta.cleanAlt,
        widthPercent: meta.widthPercent,
        align: meta.align,
        blockId: nextBlockId(),
      },
    };
  }

  // 2. 独立 <video ...></video> 行（CommonMark 拆为连续 inline html 节点）-> sedgeVideo
  if (
    isTopLevel &&
    children.length > 0 &&
    children.every((c) => c.type === 'html' && typeof c.value === 'string')
  ) {
    const joined = children.map((c) => c.value ?? '').join('');
    const video = parseVideoTag(joined);
    if (video) {
      return {
        type: 'sedgeVideo',
        attrs: {
          assetPath: video.src,
          fileName: video.title || video.src.split('/').pop() || t('document:converter.defaultVideo'),
          blockId: nextBlockId(),
        },
      };
    }
  }

  // 3. 独立嵌入文档语法 ![[target|alias]] -> documentEmbed
  if (isTopLevel && children.length === 1 && children[0]?.type === 'text' && children[0].value) {
    const embedMatch = /^!\[\[([^\]|]+)(?:\|([^\]]+))?\]\]$/.exec(children[0].value.trim());
    if (embedMatch?.[1]) {
      const targetPath = embedMatch[1].trim();
      const label =
        embedMatch[2]?.trim() ||
        stripContentExtension(targetPath.split('/').pop() ?? targetPath);
      return {
        type: 'documentEmbed',
        attrs: {
          targetPath,
          label,
          blockId: nextBlockId(),
        },
      };
    }
  }

  const inline = convertMdastInline(children);
  return {
    type: 'paragraph',
    ...(isTopLevel ? { attrs: { blockId: nextBlockId() } } : {}),
    ...(inline.length > 0 ? { content: inline } : {}),
  };
}

function convertMdastBlockquote(node: MdastNode, isTopLevel: boolean): JSONContent {
  const children = node.children ?? [];
  const firstPara = children[0];

  if (firstPara?.type === 'paragraph' && Array.isArray(firstPara.children) && firstPara.children[0]?.type === 'text') {
    const firstText = firstPara.children[0].value ?? '';

    // 1. GitHub / Obsidian Callout: > [!NOTE|TIP|IMPORTANT|WARNING|CAUTION]
    const calloutHeader = /^\[!(NOTE|TIP|IMPORTANT|WARNING|CAUTION)\](?:[ \t]+([^\n]*))?(?:\r?\n)?([\s\S]*)$/i.exec(
      firstText
    );
    if (calloutHeader) {
      const calloutType = calloutHeader[1]!.toLowerCase();
      const remainder = calloutHeader[3] ?? '';
      const clonedFirst: MdastNode = {
        ...firstPara,
        children: [
          ...(remainder ? [{ type: 'text', value: remainder }] : []),
          ...firstPara.children.slice(1),
        ],
      };
      const restBlocks = children.slice(1);
      const bodyNodes: JSONContent[] = [];
      if ((clonedFirst.children ?? []).length > 0) {
        bodyNodes.push(convertMdastParagraph(clonedFirst, false));
      }
      bodyNodes.push(...convertMdastBlocks(restBlocks, false));
      return {
        type: 'callout',
        attrs: {
          calloutType,
          ...(isTopLevel ? { blockId: nextBlockId() } : {}),
        },
        content: bodyNodes.length > 0 ? bodyNodes : [{ type: 'paragraph' }],
      };
    }

    // 2. 飞书风格 Emoji 高亮块: > 💡 内容
    const highlightHeader =
      /^(\p{Extended_Pictographic}(?:\uFE0F|\u200D\p{Extended_Pictographic})*)(?:[ \t]+([\s\S]*))?$/u.exec(
        firstText
      );
    if (highlightHeader) {
      const emoji = highlightHeader[1]!;
      const remainder = highlightHeader[2] ?? '';
      const clonedFirst: MdastNode = {
        ...firstPara,
        children: [
          ...(remainder ? [{ type: 'text', value: remainder }] : []),
          ...firstPara.children.slice(1),
        ],
      };
      const restBlocks = children.slice(1);
      const bodyNodes: JSONContent[] = [];
      if ((clonedFirst.children ?? []).length > 0) {
        bodyNodes.push(convertMdastParagraph(clonedFirst, false));
      }
      bodyNodes.push(...convertMdastBlocks(restBlocks, false));
      return {
        type: 'highlightBlock',
        attrs: {
          emoji,
          color: 'amber',
          ...(isTopLevel ? { blockId: nextBlockId() } : {}),
        },
        content: bodyNodes.length > 0 ? bodyNodes : [{ type: 'paragraph' }],
      };
    }
  }

  const inner = convertMdastBlocks(children, false);
  return {
    type: 'blockquote',
    ...(isTopLevel ? { attrs: { blockId: nextBlockId() } } : {}),
    content: inner.length > 0 ? inner : [{ type: 'paragraph' }],
  };
}

function convertMdastList(node: MdastNode, isTopLevel: boolean): JSONContent {
  const items = node.children ?? [];
  const isTaskList = items.some((item) => typeof item.checked === 'boolean');

  if (isTaskList) {
    return {
      type: 'taskList',
      ...(isTopLevel ? { attrs: { blockId: nextBlockId() } } : {}),
      content: items.map((item) => {
        const inner = convertMdastBlocks(item.children, false);
        return {
          type: 'taskItem',
          attrs: { checked: item.checked === true },
          content: inner.length > 0 ? inner : [{ type: 'paragraph' }],
        };
      }),
    };
  }

  return {
    type: node.ordered ? 'orderedList' : 'bulletList',
    ...(isTopLevel ? { attrs: { blockId: nextBlockId() } } : {}),
    content: items.map((item) => {
      const inner = convertMdastBlocks(item.children, false);
      return {
        type: 'listItem',
        content: inner.length > 0 ? inner : [{ type: 'paragraph' }],
      };
    }),
  };
}

function convertMdastTable(node: MdastNode, isTopLevel: boolean): JSONContent {
  const rows = node.children ?? [];
  return {
    type: 'table',
    ...(isTopLevel ? { attrs: { blockId: nextBlockId() } } : {}),
    content: rows.map((row, rowIdx) => ({
      type: 'tableRow',
      content: (row.children ?? []).map((cell) => {
        const inline = convertMdastInline(cell.children);
        return {
          type: rowIdx === 0 ? 'tableHeader' : 'tableCell',
          content: [{ type: 'paragraph', ...(inline.length > 0 ? { content: inline } : {}) }],
        };
      }),
    })),
  };
}

function convertMdastBlocks(nodes: readonly MdastNode[] | undefined, isTopLevel: boolean): JSONContent[] {
  if (!nodes || nodes.length === 0) return [];
  const out: JSONContent[] = [];

  for (let i = 0; i < nodes.length; i += 1) {
    const node = nodes[i]!;
    switch (node.type) {
      case 'yaml':
      case 'toml':
        break;
      case 'thematicBreak': {
        out.push({
          type: 'horizontalRule',
          ...(isTopLevel ? { attrs: { blockId: nextBlockId() } } : {}),
        });
        break;
      }
      case 'heading': {
        const level = Math.min(5, Math.max(1, Number(node.depth ?? 1)));
        const inline = convertMdastInline(node.children);
        out.push({
          type: 'heading',
          attrs: { level, ...(isTopLevel ? { blockId: nextBlockId() } : {}) },
          ...(inline.length > 0 ? { content: inline } : {}),
        });
        break;
      }
      case 'paragraph': {
        out.push(convertMdastParagraph(node, isTopLevel));
        break;
      }
      case 'code': {
        const language = (node.lang ?? '').trim() || 'plaintext';
        const codeText = node.value ?? '';
        out.push({
          type: 'codeBlock',
          attrs: { language, ...(isTopLevel ? { blockId: nextBlockId() } : {}) },
          ...(codeText ? { content: [{ type: 'text', text: codeText }] } : {}),
        });
        break;
      }
      case 'math': {
        out.push({
          type: 'displayMathBlock',
          attrs: {
            latex: (node.value ?? '').trim(),
            ...(isTopLevel ? { blockId: nextBlockId() } : {}),
          },
        });
        break;
      }
      case 'blockquote': {
        out.push(convertMdastBlockquote(node, isTopLevel));
        break;
      }
      case 'list': {
        out.push(convertMdastList(node, isTopLevel));
        break;
      }
      case 'table': {
        out.push(convertMdastTable(node, isTopLevel));
        break;
      }
      case 'html': {
        const raw = (node.value ?? '').trim();
        if (!raw) break;

        // 1. 单行对齐块 <div align="...">内容</div>
        const aligned = parseAlignBlock(raw);
        if (aligned) {
          const parsedInner = mdastParser.parse(aligned.inner) as MdastNode;
          const firstChild = parsedInner.children?.[0];
          const inline =
            firstChild?.type === 'paragraph'
              ? convertMdastInline(firstChild.children)
              : aligned.inner
                ? [{ type: 'text', text: aligned.inner }]
                : [];
          out.push({
            type: 'paragraph',
            attrs: {
              textAlign: aligned.align,
              ...(isTopLevel ? { blockId: nextBlockId() } : {}),
            },
            ...(inline.length > 0 ? { content: inline } : {}),
          });
          break;
        }

        // 2. <video ...></video>
        const video = parseVideoTag(raw);
        if (video) {
          out.push({
            type: 'sedgeVideo',
            attrs: {
              assetPath: video.src,
              fileName: video.title || video.src.split('/').pop() || t('document:converter.defaultVideo'),
              ...(isTopLevel ? { blockId: nextBlockId() } : {}),
            },
          });
          break;
        }

        // 3. <details><summary>...</summary>...</details> 折叠块
        const detailsOpen = /^<details\b[^>]*>\s*<summary>([\s\S]*?)<\/summary>/i.exec(raw);
        if (detailsOpen) {
          const summary = (detailsOpen[1] ?? '').trim() || t('document:converter.defaultDetailsSummary');
          const collectedInner: MdastNode[] = [];
          const tailAfterSummary = raw
            .slice(detailsOpen[0].length)
            .replace(/<\/details>\s*$/i, '')
            .trim();
          if (tailAfterSummary) {
            const parsedTail = mdastParser.parse(tailAfterSummary) as MdastNode;
            collectedInner.push(...(parsedTail.children ?? []));
          }
          if (!/<\/details>\s*$/i.test(raw)) {
            while (i + 1 < nodes.length) {
              i += 1;
              const nextNode = nodes[i]!;
              if (nextNode.type === 'html' && /^\s*<\/details>\s*$/i.test(nextNode.value ?? '')) {
                break;
              }
              collectedInner.push(nextNode);
            }
          }
          const bodyNodes = convertMdastBlocks(collectedInner, false);
          out.push({
            type: 'detailsBlock',
            attrs: {
              summary,
              open: true,
              ...(isTopLevel ? { blockId: nextBlockId() } : {}),
            },
            content: bodyNodes.length > 0 ? bodyNodes : [{ type: 'paragraph' }],
          });
          break;
        }
        break;
      }
      default: {
        if (node.children) {
          out.push(...convertMdastBlocks(node.children, isTopLevel));
        }
      }
    }
  }

  return out;
}

/**
 * 将标准 CommonMark + GFM + Math Markdown 基于 Unified `mdast` 无损解析转换为版本化富文本 (.doc.json)
 */
export function markdownToRichDocument(
  markdown: string,
  title: string
): RichDocumentPayloadV1 {
  const tree = mdastParser.parse(markdown) as MdastNode;
  const rootChildren = tree.children ?? [];

  let properties: RichDocumentProperty[] | undefined;
  const yamlNode = rootChildren.find((n) => n.type === 'yaml');
  if (yamlNode?.value) {
    const parsedProps = parseFrontmatterProperties(yamlNode.value);
    if (parsedProps.length > 0) {
      properties = parsedProps;
    }
  }

  const content = convertMdastBlocks(rootChildren, true);

  return {
    format: 'sedge-richtext',
    schemaVersion: 1,
    title,
    updatedAt: new Date().toISOString(),
    ...(properties ? { properties } : {}),
    doc: {
      type: 'doc',
      content:
        content.length > 0
          ? content
          : [{ type: 'paragraph', attrs: { blockId: nextBlockId() } }],
    },
  };
}

/**
 * 将富文本文档 (.doc.json) 导出/转换为标准 Markdown，并返回诚实透明的有损降级警告列表。
 */
export function richDocumentToMarkdownWithReport(
  rawOrPayload: string | RichDocumentPayloadV1
): RichDocToMarkdownResult {
  const payload =
    typeof rawOrPayload === 'string'
      ? parseAndMigrateRichDocument(rawOrPayload, t('document:converter.untitledDoc')).payload
      : rawOrPayload;

  const counts = {
    textColor: 0,
    highlight: 0,
    underline: 0,
    detailsState: 0,
    imageWidth: 0,
    imageCrop: 0,
    columns: 0,
    interactiveBlock: 0,
    docRefCard: 0,
    blockIds: 0,
  };

  const renderInline = (nodes?: JSONContent[]): string => {
    if (!nodes) return '';
    return nodes
      .map((node) => {
        if (node.type === 'hardBreak') return '  \n';
        if (node.type === 'mathBlock') {
          const latex = String(node.attrs?.latex ?? '').trim();
          return latex ? `$${latex}$` : '';
        }
        if (node.type === 'dateReminder') {
          counts.interactiveBlock += 1;
          const date = String(node.attrs?.date ?? '');
          const time = node.attrs?.hasTime ? String(node.attrs?.time ?? '') : '';
          return `⏰ ${[date, time].filter(Boolean).join(' ')}`.trim();
        }
        if (node.type === 'docRef') {
          counts.docRefCard += 1;
          const targetPath = String(node.attrs?.targetPath ?? '');
          const label = String(node.attrs?.label ?? targetPath);
          const stem = stripContentExtension(targetPath);
          return label && label !== stem ? `[[${stem}|${label}]]` : `[[${stem}]]`;
        }
        if (node.type === 'sedgeFileInline') {
          const assetPath = String(node.attrs?.assetPath ?? '');
          const fileName = String(node.attrs?.fileName ?? '') || assetPath.split('/').pop() || t('document:converter.defaultAttachment');
          return `[📎 ${fileName}](${assetPath})`;
        }
        if (node.type !== 'text') return '';
        let out = node.text ?? '';
        for (const mark of node.marks ?? []) {
          if (mark.type === 'code') {
            out = `\`${out}\``;
          } else if (mark.type === 'bold') {
            out = `**${out}**`;
          } else if (mark.type === 'italic') {
            out = `*${out}*`;
          } else if (mark.type === 'strike') {
            out = `~~${out}~~`;
          } else if (mark.type === 'link') {
            const href = String(mark.attrs?.href ?? '');
            out = `[${out}](${href})`;
          } else if (mark.type === 'underline') {
            counts.underline += 1;
          } else if (mark.type === 'highlight') {
            counts.highlight += 1;
          } else if (mark.type === 'textStyle' && mark.attrs?.color) {
            counts.textColor += 1;
          }
        }
        return out;
      })
      .join('');
  };

  const renderBlocks = (nodes?: JSONContent[]): string => {
    if (!nodes) return '';
    const blocks: string[] = [];

    for (const node of nodes) {
      if (node.attrs && typeof node.attrs.blockId === 'string') {
        counts.blockIds += 1;
      }
      switch (node.type) {
        case 'heading': {
          const level = Math.min(6, Math.max(1, Number(node.attrs?.level ?? 1)));
          blocks.push(`${'#'.repeat(level)} ${renderInline(node.content)}`);
          break;
        }
        case 'paragraph': {
          const text = renderInline(node.content);
          blocks.push(text);
          break;
        }
        case 'bulletList': {
          const items = (node.content ?? []).map(
            (li) => `- ${renderBlocks(li.content).replace(/\n/g, '\n  ')}`
          );
          blocks.push(items.join('\n'));
          break;
        }
        case 'orderedList': {
          const items = (node.content ?? []).map(
            (li, idx) => `${idx + 1}. ${renderBlocks(li.content).replace(/\n/g, '\n   ')}`
          );
          blocks.push(items.join('\n'));
          break;
        }
        case 'taskList': {
          const items = (node.content ?? []).map((ti) => {
            const checked = Boolean(ti.attrs?.checked);
            return `- [${checked ? 'x' : ' '}] ${renderBlocks(ti.content).replace(/\n/g, '\n  ')}`;
          });
          blocks.push(items.join('\n'));
          break;
        }
        case 'blockquote': {
          const inner = renderBlocks(node.content)
            .split('\n')
            .map((l) => `> ${l}`)
            .join('\n');
          blocks.push(inner);
          break;
        }
        case 'callout': {
          const kind = String(node.attrs?.calloutType ?? 'note').toUpperCase();
          const inner = renderBlocks(node.content)
            .split('\n')
            .map((l) => `> ${l}`)
            .join('\n');
          blocks.push(`> [!${kind}]\n${inner}`);
          break;
        }
        case 'highlightBlock': {
          const emoji = String(node.attrs?.emoji ?? '🐵');
          const lines = renderBlocks(node.content).split('\n');
          const formatted = lines.map((l, idx) => (idx === 0 ? `> ${emoji} ${l}` : `> ${l}`)).join('\n');
          blocks.push(formatted);
          break;
        }
        case 'columns': {
          counts.columns += 1;
          const cols = (node.content ?? []).map((col) => renderBlocks(col.content)).filter(Boolean);
          if (cols.length > 0) {
            blocks.push(cols.join('\n\n---\n\n'));
          }
          break;
        }
        case 'column': {
          blocks.push(renderBlocks(node.content));
          break;
        }
        case 'detailsBlock': {
          counts.detailsState += 1;
          const summary = String(node.attrs?.summary ?? t('document:converter.defaultDetailsSummaryExport'));
          const inner = renderBlocks(node.content);
          blocks.push(`<details>\n<summary>${summary}</summary>\n\n${inner}\n\n</details>`);
          break;
        }
        case 'codeBlock': {
          const lang = String(node.attrs?.language ?? '');
          const code = (node.content ?? []).map((c) => c.text ?? '').join('');
          blocks.push(`\`\`\`${lang === 'plaintext' ? '' : lang}\n${code}\n\`\`\``);
          break;
        }
        case 'mathBlock':
        case 'displayMathBlock': {
          const latex = String(node.attrs?.latex ?? '');
          blocks.push(`$$\n${latex}\n$$`);
          break;
        }
        case 'actionButton': {
          counts.interactiveBlock += 1;
          const label = String(node.attrs?.label ?? t('document:converter.defaultButton'));
          const url = String(node.attrs?.url ?? '').trim();
          blocks.push(url ? `[${label}](${url})` : `> 🔘 ${label}`);
          break;
        }
        case 'countdownBlock': {
          counts.interactiveBlock += 1;
          const targetAt =
            typeof node.attrs?.targetAt === 'number' && Number.isFinite(node.attrs.targetAt)
              ? new Date(node.attrs.targetAt)
              : null;
          if (targetAt) {
            const pad = (n: number) => String(n).padStart(2, '0');
            const formatted = `${targetAt.getFullYear()}-${pad(targetAt.getMonth() + 1)}-${pad(targetAt.getDate())} ${pad(targetAt.getHours())}:${pad(targetAt.getMinutes())}`;
            blocks.push(`> ⏱ ${t('document:converter.countdownWithTarget', { time: formatted })}`);
          } else {
            blocks.push(`> ⏱ ${t('document:converter.countdownNoTarget')}`);
          }
          break;
        }
        case 'htmlPreviewBlock': {
          counts.interactiveBlock += 1;
          const assetPath = String(node.attrs?.assetPath ?? '').trim();
          const title = String(node.attrs?.title ?? '').trim() || t('document:converter.defaultHtmlPreview');
          const html = String(node.attrs?.html ?? '').trim();
          if (assetPath) {
            blocks.push(`[🌐 ${title}](${assetPath})`);
          } else if (html) {
            blocks.push(`\`\`\`html\n${html}\n\`\`\``);
          }
          break;
        }
        case 'sedgeImage': {
          const assetPath = String(node.attrs?.assetPath ?? '');
          const caption = String(node.attrs?.caption ?? '');
          const widthPercent = Number(node.attrs?.widthPercent ?? 100);
          if (widthPercent !== 100) {
            counts.imageWidth += 1;
          }
          if (node.attrs?.crop) {
            counts.imageCrop += 1;
          }
          blocks.push(`![${caption}](${assetPath})`);
          break;
        }
        case 'sedgeVideo': {
          const assetPath = String(node.attrs?.assetPath ?? '');
          const fileName = String(node.attrs?.fileName ?? '') || assetPath.split('/').pop() || t('document:converter.defaultVideo');
          blocks.push(formatVideoTag(assetPath, fileName));
          break;
        }
        case 'sedgeFile': {
          const assetPath = String(node.attrs?.assetPath ?? '');
          const fileName = String(node.attrs?.fileName ?? '') || assetPath.split('/').pop() || t('document:converter.defaultAttachment');
          blocks.push(`[📎 ${fileName}](${assetPath})`);
          break;
        }
        case 'table': {
          const rows = node.content ?? [];
          if (rows.length === 0) break;
          const mdRows = rows.map((row) => {
            const cells = (row.content ?? []).map((cell) =>
              renderBlocks(cell.content).replace(/\n+/g, ' ').replace(/\|/g, '\\|')
            );
            return `| ${cells.join(' | ')} |`;
          });
          const colCount = rows[0]?.content?.length ?? 1;
          const divider = `| ${new Array(colCount).fill('---').join(' | ')} |`;
          blocks.push([mdRows[0], divider, ...mdRows.slice(1)].join('\n'));
          break;
        }
        case 'documentEmbed': {
          const targetPath = String(node.attrs?.targetPath ?? '');
          const label = String(node.attrs?.label ?? targetPath);
          const stem = stripContentExtension(targetPath);
          blocks.push(label && label !== stem ? `![[${stem}|${label}]]` : `![[${stem}]]`);
          break;
        }
        case 'horizontalRule': {
          blocks.push('---');
          break;
        }
        default: {
          if (node.content) {
            blocks.push(renderBlocks(node.content));
          }
        }
      }
    }

    return blocks.filter((b) => b !== '').join('\n\n');
  };

  const frontmatterBlock =
    payload.properties && payload.properties.length > 0
      ? serializePropertiesToYamlBlock(payload.properties)
      : '';
  const bodyMarkdown = renderBlocks(payload.doc.content);
  const markdown = frontmatterBlock
    ? bodyMarkdown
      ? `${frontmatterBlock}\n${bodyMarkdown}\n`
      : `${frontmatterBlock}\n`
    : `${bodyMarkdown}\n`;
  const warnings: LossyConversionWarning[] = [];

  if (counts.textColor > 0) {
    warnings.push({
      code: 'text-color',
      label: t('document:converter.warnings.textColor.label'),
      count: counts.textColor,
      detail: t('document:converter.warnings.textColor.detail'),
    });
  }
  if (counts.highlight > 0) {
    warnings.push({
      code: 'highlight',
      label: t('document:converter.warnings.highlight.label'),
      count: counts.highlight,
      detail: t('document:converter.warnings.highlight.detail'),
    });
  }
  if (counts.underline > 0) {
    warnings.push({
      code: 'underline',
      label: t('document:converter.warnings.underline.label'),
      count: counts.underline,
      detail: t('document:converter.warnings.underline.detail'),
    });
  }
  if (counts.detailsState > 0) {
    warnings.push({
      code: 'details-state',
      label: t('document:converter.warnings.detailsState.label'),
      count: counts.detailsState,
      detail: t('document:converter.warnings.detailsState.detail'),
    });
  }
  if (counts.imageWidth > 0) {
    warnings.push({
      code: 'image-width',
      label: t('document:converter.warnings.imageWidth.label'),
      count: counts.imageWidth,
      detail: t('document:converter.warnings.imageWidth.detail'),
    });
  }
  if (counts.imageCrop > 0) {
    warnings.push({
      code: 'image-crop',
      label: t('document:converter.warnings.imageCrop.label'),
      count: counts.imageCrop,
      detail: t('document:converter.warnings.imageCrop.detail'),
    });
  }
  if (counts.columns > 0) {
    warnings.push({
      code: 'columns',
      label: t('document:converter.warnings.columns.label'),
      count: counts.columns,
      detail: t('document:converter.warnings.columns.detail'),
    });
  }
  if (counts.interactiveBlock > 0) {
    warnings.push({
      code: 'interactive-block',
      label: t('document:converter.warnings.interactiveBlock.label'),
      count: counts.interactiveBlock,
      detail: t('document:converter.warnings.interactiveBlock.detail'),
    });
  }
  if (counts.docRefCard > 0) {
    warnings.push({
      code: 'doc-ref-card',
      label: t('document:converter.warnings.docRefCard.label'),
      count: counts.docRefCard,
      detail: t('document:converter.warnings.docRefCard.detail'),
    });
  }
  if (counts.blockIds > 0) {
    warnings.push({
      code: 'block-ids',
      label: t('document:converter.warnings.blockIds.label'),
      count: counts.blockIds,
      detail: t('document:converter.warnings.blockIds.detail'),
    });
  }

  return {
    markdown,
    warnings,
    isLossy: warnings.length > 0,
  };
}

export function extractRichDocumentSemanticView(
  relativePath: string,
  rawJson: string
): SemanticDocumentView {
  return extractSemanticDocumentView(relativePath, 'document', rawJson);
}
