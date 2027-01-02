export { RichDocumentEditor } from './RichDocumentEditor';
export type { RichDocumentEditorProps } from './RichDocumentEditor';
export {
  RICH_DOC_CAPABILITIES,
  MARKDOWN_CAPABILITIES,
  sanitizeDocForCapabilities,
  createCapabilitiesGuardExtension,
} from './capabilities';
export type { DocumentCapabilities } from './capabilities';
export {
  FrontmatterBlockNode,
  RawMarkdownBlockNode,
  RawMarkdownInlineNode,
  sanitizeRawMarkdownHtml,
} from './extensions/markdown-passthrough-nodes';
export { DisplayMathBlockNode, MathBlockNode } from './extensions/custom-nodes';
export {
  RICH_DOCUMENT_LATEST_VERSION,
  createEmptyRichDocumentPayload,
  parseAndMigrateRichDocument,
  serializeRichDocument,
  getDefaultPropertyValue,
  inferPropertyTypeFromValue,
  normalizeDocumentProperty,
  convertDocumentPropertyType,
} from './schema';
export type {
  DocumentPropertyType,
  DocumentPropertyValue,
  RichDocumentProperty,
  RichDocumentPayloadV1,
  ParsedRichDocument,
} from './schema';
export { DocumentPropertiesPanel } from './DocumentPropertiesPanel';
export type { DocumentPropertiesPanelProps } from './DocumentPropertiesPanel';
export { DocEmojiView, EmojiPickerPopover } from './EmojiPickerPopover';
export {
  markdownToRichDocument,
  richDocumentToMarkdownWithReport,
  extractRichDocumentSemanticView,
} from './converter';
export { PdfPagesCanvasViewer } from '@sedge/editor-shared';
export type { PdfPagesCanvasViewerProps } from '@sedge/editor-shared';
export type { LossyConversionWarning, RichDocToMarkdownResult } from './converter';
export {
  computeBlockSemanticHash,
  parseMarkdownToUnifiedDoc,
  parseMdastTree,
  sniffMarkdownStyle,
  serializeBlockToMarkdown,
  serializeUnifiedDocLossless,
  computeOffsetInBlockText,
  mapBlockAnchorToMarkdownOffset,
  mapMarkdownOffsetToBlockAnchor,
  mapMarkdownOffsetToBlockAnchorFromSnapshot,
  detectRichDocToMarkdownLoss,
  FRONTMATTER_ICON_KEY,
  extractFrontmatterSection,
  parseFrontmatterYaml,
  serializePropertiesToYamlBlock,
  applyPropertiesToMarkdownFrontmatter,
  applyIconToMarkdownFrontmatter,
  applyRawYamlToMarkdownFrontmatter,
} from './markdown-codec';
export type {
  CursorBlockAnchor,
  ExtractedFrontmatterSection,
  MarkdownSourceSnapshot,
  MarkdownStyleProfile,
  ParsedFrontmatterResult,
  ParsedMarkdownDocument,
  SerializeLosslessOptions,
  SerializeLosslessResult,
  SourceBlockRecord,
} from './markdown-codec';
