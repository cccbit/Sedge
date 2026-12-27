import type { JSONContent } from '@tiptap/core';
import { parseAndMigrateRichDocument, type RichDocumentPayloadV1 } from '../schema';

export { computeBlockSemanticHash } from './hash';
export { parseMarkdownToUnifiedDoc, parseMdastTree, sniffMarkdownStyle } from './parse';
export { serializeBlockToMarkdown, serializeUnifiedDocLossless } from './serialize';
export { mapBlockAnchorToMarkdownOffset, mapMarkdownOffsetToBlockAnchor } from './cursor-map';
export {
  FRONTMATTER_ICON_KEY,
  extractFrontmatterSection,
  parseFrontmatterYaml,
  serializePropertiesToYamlBlock,
  applyPropertiesToMarkdownFrontmatter,
  applyIconToMarkdownFrontmatter,
  applyRawYamlToMarkdownFrontmatter,
} from './frontmatter-codec';
export type {
  ExtractedFrontmatterSection,
  ParsedFrontmatterResult,
} from './frontmatter-codec';
export type {
  CursorBlockAnchor,
  MarkdownSourceSnapshot,
  MarkdownStyleProfile,
  ParsedMarkdownDocument,
  SerializeLosslessResult,
  SourceBlockRecord,
} from './types';

/**
 * 极简格式转换预检：
 * 检测富文档（.doc.json）转为 Markdown（.md）时可能丢失的内容类别。
 * - 返回空数组表示无内容损失，可直接静默转换；
 * - 返回非空数组时，由上层弹出简单确认提示即可，不构造复杂损失报告。
 */
export function detectRichDocToMarkdownLoss(
  rawOrPayload: string | RichDocumentPayloadV1
): string[] {
  const payload =
    typeof rawOrPayload === 'string'
      ? parseAndMigrateRichDocument(rawOrPayload, '未命名文档').payload
      : rawOrPayload;

  const lost = new Set<string>();

  if (payload.icon) lost.add('页面图标');
  if (payload.cover) lost.add('页面封面');

  const walk = (node: JSONContent | undefined) => {
    if (!node) return;
    const type = node.type ?? '';

    if (type === 'text' && Array.isArray(node.marks)) {
      for (const mark of node.marks) {
        if (mark.type === 'textStyle' && mark.attrs?.color) lost.add('文字颜色');
        if (mark.type === 'highlight') lost.add('文字背景色');
        if (mark.type === 'underline') lost.add('下划线');
      }
    }

    if (type === 'columns') lost.add('多栏布局');
    if (type === 'highlightBlock') lost.add('高亮块样式');
    if (type === 'actionButton') lost.add('按钮');
    if (type === 'countdownBlock') lost.add('倒计时');
    if (type === 'dateReminder') lost.add('日期提醒');
    if (type === 'mention') lost.add('提及');
    if (type === 'htmlPreviewBlock') lost.add('HTML 预览');
    if (type === 'documentEmbed' || type === 'databaseEmbed') lost.add('嵌入文档/数据库');

    if (type === 'tableCell' || type === 'tableHeader') {
      const colspan = Number(node.attrs?.colspan ?? 1);
      const rowspan = Number(node.attrs?.rowspan ?? 1);
      if (colspan > 1 || rowspan > 1) lost.add('合并单元格');
      if (node.attrs?.backgroundColor) lost.add('单元格背景');
    }

    for (const child of node.content ?? []) {
      walk(child);
    }
  };

  walk(payload.doc);
  return Array.from(lost);
}
