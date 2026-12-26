import type { JSONContent } from '@tiptap/core';
import { extractSemanticDocumentView, stripContentExtension } from '@sedge/core';
import type { SemanticDocumentView } from '@sedge/shared-types';
import {
  parseAndMigrateRichDocument,
  type RichDocumentPayloadV1,
} from './schema';

export interface LossyConversionWarning {
  readonly code:
    | 'text-color'
    | 'highlight'
    | 'underline'
    | 'details-state'
    | 'image-width'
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

let blockCounter = 0;
function nextBlockId(): string {
  blockCounter += 1;
  return `blk_${Date.now().toString(36)}_${blockCounter.toString(36)}`;
}

/**
 * 解析 Markdown 行内元素（粗体、斜体、删除线、行内代码、链接、双链）为 Tiptap JSONContent[]
 */
function parseMarkdownInline(text: string): JSONContent[] {
  if (!text) return [];
  const nodes: JSONContent[] = [];
  const tokenRegex =
    /(\*\*[^*]+\*\*|~~[^~]+~~|`[^`]+`|\*[^*]+\*|\[\[[^\]]+\]\]|\[[^\]]+\]\([^)]+\))/g;

  let lastIdx = 0;
  let match: RegExpExecArray | null;
  while ((match = tokenRegex.exec(text)) !== null) {
    if (match.index > lastIdx) {
      nodes.push({ type: 'text', text: text.slice(lastIdx, match.index) });
    }
    const raw = match[0];
    if (raw.startsWith('**') && raw.endsWith('**')) {
      nodes.push({
        type: 'text',
        text: raw.slice(2, -2),
        marks: [{ type: 'bold' }],
      });
    } else if (raw.startsWith('~~') && raw.endsWith('~~')) {
      nodes.push({
        type: 'text',
        text: raw.slice(2, -2),
        marks: [{ type: 'strike' }],
      });
    } else if (raw.startsWith('`') && raw.endsWith('`')) {
      nodes.push({
        type: 'text',
        text: raw.slice(1, -1),
        marks: [{ type: 'code' }],
      });
    } else if (raw.startsWith('*') && raw.endsWith('*')) {
      nodes.push({
        type: 'text',
        text: raw.slice(1, -1),
        marks: [{ type: 'italic' }],
      });
    } else if (raw.startsWith('[[') && raw.endsWith(']]')) {
      const inner = raw.slice(2, -2);
      const [target, alias] = inner.split('|');
      const cleanTarget = target!.trim();
      nodes.push({
        type: 'docRef',
        attrs: {
          targetPath: cleanTarget,
          label: alias?.trim() || stripContentExtension(cleanTarget.split('/').pop() ?? cleanTarget),
          contentKind: 'markdown',
        },
      });
    } else if (raw.startsWith('[')) {
      const linkMatch = /^\[([^\]]+)\]\(([^)]+)\)$/.exec(raw);
      if (linkMatch) {
        nodes.push({
          type: 'text',
          text: linkMatch[1]!,
          marks: [{ type: 'link', attrs: { href: linkMatch[2]! } }],
        });
      }
    }
    lastIdx = match.index + raw.length;
  }

  if (lastIdx < text.length) {
    nodes.push({ type: 'text', text: text.slice(lastIdx) });
  }
  return nodes;
}

/**
 * 将标准 CommonMark + GFM Markdown 导入转换为版本化富文本 (.doc.json)
 */
export function markdownToRichDocument(
  markdown: string,
  title: string
): RichDocumentPayloadV1 {
  const lines = markdown.split(/\r?\n/);
  const content: JSONContent[] = [];
  let i = 0;

  // 跳过顶部 YAML Frontmatter
  if (lines[0]?.trim() === '---') {
    const endIdx = lines.slice(1).findIndex((l) => l.trim() === '---');
    if (endIdx >= 0) {
      i = endIdx + 2;
    }
  }

  while (i < lines.length) {
    const line = lines[i]!;
    const trimmed = line.trim();
    if (!trimmed) {
      i += 1;
      continue;
    }

    // 分割线
    if (/^([-*_])\1{2,}$/.test(trimmed)) {
      content.push({ type: 'horizontalRule', attrs: { blockId: nextBlockId() } });
      i += 1;
      continue;
    }

    // 代码块
    const fenceMatch = /^```([a-zA-Z0-9_-]*)/.exec(trimmed);
    if (fenceMatch) {
      const language = fenceMatch[1] || 'plaintext';
      const codeLines: string[] = [];
      i += 1;
      while (i < lines.length && !lines[i]!.trim().startsWith('```')) {
        codeLines.push(lines[i]!);
        i += 1;
      }
      i += 1;
      content.push({
        type: 'codeBlock',
        attrs: { language, blockId: nextBlockId() },
        content: codeLines.length > 0 ? [{ type: 'text', text: codeLines.join('\n') }] : undefined,
      });
      continue;
    }

    // 块级公式 $$ ... $$
    if (trimmed.startsWith('$$')) {
      const mathLines: string[] = [];
      if (trimmed.length > 4 && trimmed.endsWith('$$')) {
        mathLines.push(trimmed.slice(2, -2).trim());
        i += 1;
      } else {
        i += 1;
        while (i < lines.length && !lines[i]!.trim().startsWith('$$')) {
          mathLines.push(lines[i]!);
          i += 1;
        }
        i += 1;
      }
      content.push({
        type: 'mathBlock',
        attrs: { latex: mathLines.join('\n').trim(), blockId: nextBlockId() },
      });
      continue;
    }

    // 独立图片行 ![alt](src)
    const imgMatch = /^!\[([^\]]*)\]\(([^)\s]+)\)$/.exec(trimmed);
    if (imgMatch) {
      content.push({
        type: 'sedgeImage',
        attrs: {
          assetPath: imgMatch[2]!,
          caption: imgMatch[1] || '',
          widthPercent: 100,
          blockId: nextBlockId(),
        },
      });
      i += 1;
      continue;
    }

    // 标题
    const hMatch = /^(#{1,4})\s+(.+)$/.exec(trimmed);
    if (hMatch) {
      content.push({
        type: 'heading',
        attrs: { level: hMatch[1]!.length, blockId: nextBlockId() },
        content: parseMarkdownInline(hMatch[2]!),
      });
      i += 1;
      continue;
    }

    // GFM 表格
    if (
      trimmed.startsWith('|') &&
      i + 1 < lines.length &&
      /^\|?[\s:|-]+\|?$/.test(lines[i + 1]!.trim()) &&
      lines[i + 1]!.includes('-')
    ) {
      const splitRow = (r: string) =>
        r
          .trim()
          .replace(/^\|/, '')
          .replace(/\|$/, '')
          .split('|')
          .map((c) => c.trim());
      const headerCells = splitRow(trimmed);
      i += 2;
      const rows: JSONContent[] = [
        {
          type: 'tableRow',
          content: headerCells.map((cell) => ({
            type: 'tableHeader',
            content: [{ type: 'paragraph', content: parseMarkdownInline(cell) }],
          })),
        },
      ];
      while (i < lines.length && lines[i]!.trim().startsWith('|')) {
        const bodyCells = splitRow(lines[i]!);
        rows.push({
          type: 'tableRow',
          content: bodyCells.map((cell) => ({
            type: 'tableCell',
            content: [{ type: 'paragraph', content: parseMarkdownInline(cell) }],
          })),
        });
        i += 1;
      }
      content.push({
        type: 'table',
        attrs: { blockId: nextBlockId() },
        content: rows,
      });
      continue;
    }

    // Callout / 引用块
    if (trimmed.startsWith('>')) {
      const quoteLines: string[] = [];
      while (i < lines.length && lines[i]!.trim().startsWith('>')) {
        quoteLines.push(lines[i]!.trim().replace(/^>\s?/, ''));
        i += 1;
      }
      const calloutHeader = /^\[!(NOTE|TIP|IMPORTANT|WARNING|CAUTION)\](?:\s+(.*))?$/i.exec(
        quoteLines[0] ?? ''
      );
      const highlightHeader = !calloutHeader
        ? /^(\p{Extended_Pictographic}(?:\uFE0F|\u200D\p{Extended_Pictographic})*)(?:\s+(.*))?$/u.exec(
            quoteLines[0] ?? ''
          )
        : null;
      if (calloutHeader) {
        const calloutType = calloutHeader[1]!.toLowerCase();
        const bodyLines = quoteLines.slice(1).filter((l) => l.length > 0);
        content.push({
          type: 'callout',
          attrs: { calloutType, blockId: nextBlockId() },
          content:
            bodyLines.length > 0
              ? bodyLines.map((l) => ({
                  type: 'paragraph',
                  content: parseMarkdownInline(l),
                }))
              : [{ type: 'paragraph' }],
        });
      } else if (highlightHeader) {
        const emoji = highlightHeader[1]!;
        const firstLine = (highlightHeader[2] ?? '').trim();
        const bodyLines = [
          ...(firstLine ? [firstLine] : []),
          ...quoteLines.slice(1).filter((l) => l.length > 0),
        ];
        content.push({
          type: 'highlightBlock',
          attrs: { emoji, color: 'amber', blockId: nextBlockId() },
          content:
            bodyLines.length > 0
              ? bodyLines.map((l) => ({
                  type: 'paragraph',
                  content: parseMarkdownInline(l),
                }))
              : [{ type: 'paragraph' }],
        });
      } else {
        content.push({
          type: 'blockquote',
          attrs: { blockId: nextBlockId() },
          content: quoteLines.map((l) => ({
            type: 'paragraph',
            content: parseMarkdownInline(l),
          })),
        });
      }
      continue;
    }

    // 任务列表
    if (/^[-*+]\s+\[[ xX]\]\s+/.test(trimmed)) {
      const items: JSONContent[] = [];
      while (i < lines.length && /^[-*+]\s+\[[ xX]\]\s+/.test(lines[i]!.trim())) {
        const m = /^[-*+]\s+\[([ xX])\]\s+(.*)$/.exec(lines[i]!.trim())!;
        items.push({
          type: 'taskItem',
          attrs: { checked: m[1]!.toLowerCase() === 'x' },
          content: [{ type: 'paragraph', content: parseMarkdownInline(m[2]!) }],
        });
        i += 1;
      }
      content.push({ type: 'taskList', attrs: { blockId: nextBlockId() }, content: items });
      continue;
    }

    // 无序列表
    if (/^[-*+]\s+/.test(trimmed)) {
      const items: JSONContent[] = [];
      while (i < lines.length && /^[-*+]\s+/.test(lines[i]!.trim())) {
        const itemText = lines[i]!.trim().replace(/^[-*+]\s+/, '');
        items.push({
          type: 'listItem',
          content: [{ type: 'paragraph', content: parseMarkdownInline(itemText) }],
        });
        i += 1;
      }
      content.push({ type: 'bulletList', attrs: { blockId: nextBlockId() }, content: items });
      continue;
    }

    // 有序列表
    if (/^\d+\.\s+/.test(trimmed)) {
      const items: JSONContent[] = [];
      while (i < lines.length && /^\d+\.\s+/.test(lines[i]!.trim())) {
        const itemText = lines[i]!.trim().replace(/^\d+\.\s+/, '');
        items.push({
          type: 'listItem',
          content: [{ type: 'paragraph', content: parseMarkdownInline(itemText) }],
        });
        i += 1;
      }
      content.push({ type: 'orderedList', attrs: { blockId: nextBlockId() }, content: items });
      continue;
    }

    // 普通段落
    content.push({
      type: 'paragraph',
      attrs: { blockId: nextBlockId() },
      content: parseMarkdownInline(trimmed),
    });
    i += 1;
  }

  return {
    format: 'sedge-richtext',
    schemaVersion: 1,
    title,
    updatedAt: new Date().toISOString(),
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
      ? parseAndMigrateRichDocument(rawOrPayload, '未命名文档').payload
      : rawOrPayload;

  const counts = {
    textColor: 0,
    highlight: 0,
    underline: 0,
    detailsState: 0,
    imageWidth: 0,
    docRefCard: 0,
    blockIds: 0,
  };

  const renderInline = (nodes?: JSONContent[]): string => {
    if (!nodes) return '';
    return nodes
      .map((node) => {
        if (node.type === 'hardBreak') return '  \n';
        if (node.type === 'docRef') {
          counts.docRefCard += 1;
          const targetPath = String(node.attrs?.targetPath ?? '');
          const label = String(node.attrs?.label ?? targetPath);
          const stem = stripContentExtension(targetPath);
          return label && label !== stem ? `[[${stem}|${label}]]` : `[[${stem}]]`;
        }
        if (node.type === 'sedgeFileInline') {
          const assetPath = String(node.attrs?.assetPath ?? '');
          const fileName = String(node.attrs?.fileName ?? '') || assetPath.split('/').pop() || '附件';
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
          const summary = String(node.attrs?.summary ?? '展开详情');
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
        case 'mathBlock': {
          const latex = String(node.attrs?.latex ?? '');
          blocks.push(`$$\n${latex}\n$$`);
          break;
        }
        case 'countdownBlock': {
          const targetAt =
            typeof node.attrs?.targetAt === 'number' && Number.isFinite(node.attrs.targetAt)
              ? new Date(node.attrs.targetAt)
              : null;
          if (targetAt) {
            const pad = (n: number) => String(n).padStart(2, '0');
            const formatted = `${targetAt.getFullYear()}-${pad(targetAt.getMonth() + 1)}-${pad(targetAt.getDate())} ${pad(targetAt.getHours())}:${pad(targetAt.getMinutes())}`;
            blocks.push(`> ⏱ 倒计时（目标时间：${formatted}）`);
          } else {
            blocks.push(`> ⏱ 倒计时`);
          }
          break;
        }
        case 'htmlPreviewBlock': {
          const assetPath = String(node.attrs?.assetPath ?? '').trim();
          const title = String(node.attrs?.title ?? '').trim() || 'HTML 预览';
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
          blocks.push(`![${caption}](${assetPath})`);
          break;
        }
        case 'sedgeVideo': {
          const assetPath = String(node.attrs?.assetPath ?? '');
          const fileName = String(node.attrs?.fileName ?? '') || assetPath.split('/').pop() || '附件';
          blocks.push(`[📎 ${fileName}](${assetPath})`);
          break;
        }
        case 'sedgeFile': {
          const assetPath = String(node.attrs?.assetPath ?? '');
          const fileName = String(node.attrs?.fileName ?? '') || assetPath.split('/').pop() || '附件';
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
        case 'documentEmbed':
        case 'databaseEmbed': {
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

  const markdown = `${renderBlocks(payload.doc.content)}\n`;
  const warnings: LossyConversionWarning[] = [];

  if (counts.textColor > 0) {
    warnings.push({
      code: 'text-color',
      label: '自定义文字颜色',
      count: counts.textColor,
      detail: '标准 Markdown 不支持文字颜色属性，将降级为普通纯文本。',
    });
  }
  if (counts.highlight > 0) {
    warnings.push({
      code: 'highlight',
      label: '荧光高亮底色',
      count: counts.highlight,
      detail: '文字背景高亮底色将移除，保留文字内容。',
    });
  }
  if (counts.underline > 0) {
    warnings.push({
      code: 'underline',
      label: '下划线样式',
      count: counts.underline,
      detail: 'CommonMark 无原生下划线语法，将降级为常规文本。',
    });
  }
  if (counts.detailsState > 0) {
    warnings.push({
      code: 'details-state',
      label: '折叠详情块展开状态',
      count: counts.detailsState,
      detail: '将降级为标准 HTML <details> 块，不保留编辑器私有折叠状态属性。',
    });
  }
  if (counts.imageWidth > 0) {
    warnings.push({
      code: 'image-width',
      label: '图片自定义排版宽度比例',
      count: counts.imageWidth,
      detail: '将降级为标准相对路径图片语法 ![图注](路径)，自定义缩放百分比不保留。',
    });
  }
  if (counts.docRefCard > 0) {
    warnings.push({
      code: 'doc-ref-card',
      label: '文档引用卡片元数据',
      count: counts.docRefCard,
      detail: '将转换为标准 [[目标路径|标题]] 双链语法，丢失卡片类型徽章元数据。',
    });
  }
  if (counts.blockIds > 0) {
    warnings.push({
      code: 'block-ids',
      label: '块级稳定锚点 ID (blockId)',
      count: counts.blockIds,
      detail: 'Markdown 纯文本不包含富文本块的唯一 blockId 锚点标识。',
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
