import { t } from '@sedge/i18n';
import type {
  SemanticDocumentView,
  SemanticOutlineNode,
  SemanticRelationTriple,
} from '@sedge/shared-types';
import { collectMindmapText } from './mindmap';
import { findElementsInsideSection, parseBoardDocument } from './model';
import { collectTableText } from './table';
import type { BoardElement } from './types';

function getElementReadableLabel(el: BoardElement | undefined): string {
  if (!el) return '';
  switch (el.type) {
    case 'text':
    case 'sticky':
    case 'shape':
      return el.text.trim();
    case 'section':
      return el.title.trim();
    case 'doc-ref':
      return el.title.trim() || el.targetPath;
    case 'image':
      return (el.caption || el.fileName || el.assetPath).trim();
    case 'connector':
      return (el.label ?? '').trim();
    case 'mermaid':
      return el.code.trim();
    case 'mindmap':
      return collectMindmapText(el.root).join(' / ');
    case 'table':
      return collectTableText(el).join(' / ');
    case 'path':
      return '';
  }
}

/**
 * 无限画板标准化语义内容提取器：
 * 剥离像素坐标与视觉渲染噪音，提取文本、便签、形状文字、分区包含关系、文档引用，
 * 并将绑定连线解析为结构化有向关系三元组 [起点元素] --(连线标签)--> [终点元素]。
 */
export function extractBoardSemanticView(
  relativePath: string,
  rawContent: string,
  fallbackTitle = t('board:common.untitledBoard')
): SemanticDocumentView {
  const { document: doc } = parseBoardDocument(rawContent, fallbackTitle);
  const elements = doc.elements;
  const textParts: string[] = [];
  const outline: SemanticOutlineNode[] = [];
  const links = new Set<string>();
  const tags = new Set<string>();
  const relations: SemanticRelationTriple[] = [];
  const sectionMemberships: Record<string, string[]> = {};

  const sorted = Object.values(elements).sort((a, b) => a.zIndex - b.zIndex);

  for (const el of sorted) {
    const label = getElementReadableLabel(el);
    if (label) {
      for (const m of label.matchAll(/(?:^|\s)#([\p{L}\p{N}_/-]+)/gu)) {
        if (m[1]) tags.add(m[1]);
      }
    }

    if (el.type === 'section') {
      if (label) {
        outline.push({ level: 1, text: label, anchorId: el.id });
        textParts.push(t('board:semantic.sectionPrefix', { label }));
      }
      const memberIds = findElementsInsideSection(el, elements);
      if (memberIds.length > 0) {
        const baseKey = label || el.id;
        let uniqueKey = baseKey;
        let suffix = 2;
        while (Object.prototype.hasOwnProperty.call(sectionMemberships, uniqueKey)) {
          uniqueKey = `${baseKey} (${suffix})`;
          suffix += 1;
        }
        sectionMemberships[uniqueKey] = memberIds
          .map((id) => getElementReadableLabel(elements[id]))
          .filter(Boolean);
      }
    } else if (el.type === 'doc-ref') {
      if (el.targetPath) links.add(el.targetPath);
      if (label) {
        textParts.push(
          t('board:semantic.docRefPrefix', { label, targetPath: el.targetPath })
        );
      }
      if (el.summary?.trim()) textParts.push(el.summary.trim());
    } else if (el.type === 'connector') {
      const fromEl = el.startBinding ? elements[el.startBinding.elementId] : undefined;
      const toEl = el.endBinding ? elements[el.endBinding.elementId] : undefined;
      const fromLabel = getElementReadableLabel(fromEl);
      const toLabel = getElementReadableLabel(toEl);
      if (fromLabel && toLabel) {
        relations.push({
          fromLabel,
          relationLabel: el.label?.trim() || undefined,
          toLabel,
        });
      }
      if (el.label?.trim()) {
        textParts.push(el.label.trim());
      }
    } else if (el.type === 'mindmap') {
      const rootTitle = el.root.text.trim();
      if (rootTitle) {
        outline.push({ level: 1, text: rootTitle, anchorId: el.id });
      }
      const lines = collectMindmapText(el.root);
      if (lines.length > 0) {
        textParts.push(lines.join('\n'));
      }
    } else if (label) {
      textParts.push(label);
    }
  }

  return {
    relativePath,
    title: doc.title,
    contentKind: 'board',
    plainText: textParts.join('\n'),
    outline,
    tags: Array.from(tags),
    links: Array.from(links),
    relations,
    metadata: {
      schemaVersion: doc.schemaVersion,
      elementCount: sorted.length,
      relationCount: relations.length,
      sectionMemberships,
    },
  };
}
