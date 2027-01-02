import { t } from '@sedge/i18n';
import type {
  SemanticDocumentView,
  SemanticOutlineNode,
  SemanticRelationTriple,
} from '@sedge/shared-types';
import { parseMindmapDocument } from './model';

/**
 * 思维导图标准化语义内容提取器：
 * 输出完整根节点至叶节点大纲树、备注说明、内部文档链接与跨分支关联关系。
 */
export function extractMindmapSemanticView(
  relativePath: string,
  rawContent: string,
  fallbackTitle = t('mindmap:defaults.untitledMindmap'),
  options?: { maxDepth?: number }
): SemanticDocumentView {
  const { document: doc } = parseMindmapDocument(rawContent, fallbackTitle);
  const outline: SemanticOutlineNode[] = [];
  const textParts: string[] = [];
  const links = new Set<string>();
  const tags = new Set<string>();
  const maxDepth = options?.maxDepth ?? Infinity;

  const walk = (id: string, level: number, visited: Set<string>) => {
    if (!id || visited.has(id) || level > maxDepth) return;
    visited.add(id);
    const node = doc.nodes[id];
    if (!node) return;
    const text = node.text.trim();
    if (text) {
      outline.push({ level, text, anchorId: id });
      textParts.push(`${'  '.repeat(Math.max(0, level - 1))}- ${text}`);
      for (const m of text.matchAll(/(?:^|\s)#([\p{L}\p{N}_/-]+)/gu)) {
        if (m[1]) tags.add(m[1]);
      }
    }
    if (node.tags) {
      for (const t of node.tags) {
        if (t.trim()) tags.add(t.trim());
      }
    }
    if (node.note?.trim()) {
      textParts.push(
        `${'  '.repeat(level)}${t('mindmap:semantic.notePrefix', { note: node.note.trim() })}`
      );
    }
    if (node.docLink?.trim()) {
      links.add(node.docLink.trim());
    }
    for (const cid of node.childrenIds) {
      walk(cid, level + 1, visited);
    }
  };

  walk(doc.rootId, 1, new Set());

  const relations: SemanticRelationTriple[] = [];
  for (const rel of doc.relations) {
    const from = doc.nodes[rel.fromNodeId]?.text.trim();
    const to = doc.nodes[rel.toNodeId]?.text.trim();
    if (from && to) {
      relations.push({
        fromLabel: from,
        relationLabel: rel.label?.trim() || undefined,
        toLabel: to,
      });
    }
  }

  return {
    relativePath,
    title: doc.title,
    contentKind: 'mindmap',
    plainText: textParts.join('\n'),
    outline,
    tags: Array.from(tags),
    links: Array.from(links),
    relations: relations.length > 0 ? relations : undefined,
    metadata: {
      schemaVersion: doc.schemaVersion,
      layout: doc.layout,
      nodeCount: Object.keys(doc.nodes).length,
    },
  };
}
