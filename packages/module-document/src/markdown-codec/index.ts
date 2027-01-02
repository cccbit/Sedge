import type { JSONContent } from '@tiptap/core';
import { t } from '@sedge/i18n';
import { parseAndMigrateRichDocument, type RichDocumentPayloadV1 } from '../schema';

export { computeBlockSemanticHash } from './hash';
export { parseMarkdownToUnifiedDoc, parseMdastTree, sniffMarkdownStyle } from './parse';
export { serializeBlockToMarkdown, serializeUnifiedDocLossless } from './serialize';
export {
  computeOffsetInBlockText,
  mapBlockAnchorToMarkdownOffset,
  mapMarkdownOffsetToBlockAnchor,
  mapMarkdownOffsetToBlockAnchorFromSnapshot,
} from './cursor-map';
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
  SerializeLosslessOptions,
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
      ? parseAndMigrateRichDocument(rawOrPayload, t('document:converter.untitledDoc')).payload
      : rawOrPayload;

  const lost = new Set<string>();

  if (payload.icon) lost.add(t('document:loss.icon'));
  if (payload.cover) lost.add(t('document:loss.cover'));

  const walk = (node: JSONContent | undefined) => {
    if (!node) return;
    const type = node.type ?? '';

    if (type === 'text' && Array.isArray(node.marks)) {
      for (const mark of node.marks) {
        if (mark.type === 'textStyle' && mark.attrs?.color) lost.add(t('document:loss.textColor'));
        if (mark.type === 'highlight') lost.add(t('document:loss.highlight'));
        if (mark.type === 'underline') lost.add(t('document:loss.underline'));
      }
    }

    if (type === 'columns') lost.add(t('document:loss.columns'));
    if (type === 'highlightBlock') lost.add(t('document:loss.highlightBlock'));
    if (type === 'actionButton') lost.add(t('document:loss.actionButton'));
    if (type === 'countdownBlock') lost.add(t('document:loss.countdown'));
    if (type === 'dateReminder') lost.add(t('document:loss.dateReminder'));
    if (type === 'mention') lost.add(t('document:loss.mention'));
    if (type === 'htmlPreviewBlock') lost.add(t('document:loss.htmlPreview'));
    if (type === 'documentEmbed') lost.add(t('document:loss.documentEmbed'));

    if (type === 'tableCell' || type === 'tableHeader') {
      const colspan = Number(node.attrs?.colspan ?? 1);
      const rowspan = Number(node.attrs?.rowspan ?? 1);
      if (colspan > 1 || rowspan > 1) lost.add(t('document:loss.mergedCell'));
      if (node.attrs?.backgroundColor) lost.add(t('document:loss.cellBackground'));
    }

    for (const child of node.content ?? []) {
      walk(child);
    }
  };

  walk(payload.doc);
  return Array.from(lost);
}
