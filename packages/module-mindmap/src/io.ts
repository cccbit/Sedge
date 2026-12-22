import { createMindmapId } from './model';
import {
  CURRENT_MINDMAP_SCHEMA_VERSION,
  type MindmapDocumentV1,
  type MindmapNode,
} from './types';

function escapeXmlAttr(value: string): string {
  return value
    .replace(/&/g, '&amp;')
    .replace(/"/g, '&quot;')
    .replace(/</g, '&lt;')
    .replace(/>/g, '&gt;')
    .replace(/\r?\n/g, '&#10;');
}

function unescapeXmlAttr(value: string): string {
  return value
    .replace(/&#10;/g, '\n')
    .replace(/&quot;/g, '"')
    .replace(/&lt;/g, '<')
    .replace(/&gt;/g, '>')
    .replace(/&amp;/g, '&');
}

/**
 * 导出为标准 Markdown 标题与缩进列表大纲
 * 边界说明：导出为 Markdown 大纲时仅保留层级文本与备注，跨分支关联虚线与自定义节点色彩将被忽略。
 */
export function mindmapToMarkdownOutline(doc: MindmapDocumentV1): string {
  const lines: string[] = [];
  const root = doc.nodes[doc.rootId];
  if (!root) return '';

  lines.push(`# ${root.text.replace(/\r?\n/g, ' ')}`);
  if (root.note?.trim()) {
    lines.push('', `> ${root.note.trim().replace(/\r?\n/g, '\n> ')}`);
  }
  lines.push('');

  const walk = (nodeId: string, depth: number, visited: Set<string>) => {
    if (visited.has(nodeId)) return;
    visited.add(nodeId);
    const node = doc.nodes[nodeId];
    if (!node) return;
    const indent = '  '.repeat(Math.max(0, depth - 1));
    const singleLine = node.text.replace(/\r?\n/g, ' ');
    lines.push(`${indent}- ${singleLine}`);
    if (node.note?.trim()) {
      lines.push(`${indent}  > ${node.note.trim().replace(/\r?\n/g, ' ')}`);
    }
    for (const cid of node.childrenIds) {
      walk(cid, depth + 1, visited);
    }
  };

  for (const cid of root.childrenIds) {
    walk(cid, 1, new Set([doc.rootId]));
  }
  return lines.join('\n').trim() + '\n';
}

/**
 * 从 Markdown 标题 / 缩进列表大纲导入构建思维导图
 */
export function markdownOutlineToMindmap(
  markdown: string,
  fallbackTitle = '导入导图'
): MindmapDocumentV1 {
  const rawLines = markdown.split(/\r?\n/);
  const nodes: Record<string, MindmapNode> = {};
  const rootId = 'root';

  let rootTitle = fallbackTitle;
  const items: Array<{ depth: number; text: string; note?: string }> = [];

  for (const rawLine of rawLines) {
    const trimmed = rawLine.trim();
    if (!trimmed) continue;

    const noteMatch = /^\s*>\s?(.*)$/.exec(rawLine);
    if (noteMatch) {
      const noteText = noteMatch[1]!.trim();
      if (noteText && items.length > 0) {
        const last = items[items.length - 1]!;
        last.note = last.note ? `${last.note}\n${noteText}` : noteText;
      }
      continue;
    }

    const headingMatch = /^(#{1,6})\s+(.+)$/.exec(trimmed);
    if (headingMatch) {
      const level = headingMatch[1]!.length;
      const text = headingMatch[2]!.trim();
      if (level === 1 && items.length === 0 && rootTitle === fallbackTitle) {
        rootTitle = text;
      } else {
        items.push({ depth: Math.max(1, level - 1), text });
      }
      continue;
    }

    const listMatch = /^(\s*)[-*+]\s+(.+)$/.exec(rawLine);
    if (listMatch) {
      const spaces = listMatch[1]!.replace(/\t/g, '  ').length;
      const depth = Math.floor(spaces / 2) + 1;
      items.push({ depth, text: listMatch[2]!.trim() });
    }
  }

  nodes[rootId] = {
    id: rootId,
    text: rootTitle,
    childrenIds: [],
    collapsed: false,
  };

  const stack: Array<{ depth: number; id: string }> = [{ depth: 0, id: rootId }];
  for (const item of items) {
    while (stack.length > 1 && stack[stack.length - 1]!.depth >= item.depth) {
      stack.pop();
    }
    const parentId = stack[stack.length - 1]!.id;
    const id = createMindmapId('n');
    nodes[id] = {
      id,
      text: item.text,
      note: item.note,
      childrenIds: [],
      collapsed: false,
    };
    nodes[parentId]!.childrenIds.push(id);
    stack.push({ depth: item.depth, id });
  }

  return {
    format: 'sedge-mindmap',
    schemaVersion: CURRENT_MINDMAP_SCHEMA_VERSION,
    title: rootTitle,
    updatedAt: new Date().toISOString(),
    layout: 'logic-right',
    colorPresetId: 'modern-indigo',
    rootId,
    nodes,
    relations: [],
  };
}

/**
 * 导出标准 OPML 2.0（.opml）文件
 * 边界说明：OPML 保留树层级文本与 _note 备注，不包含跨分支关联虚线与节点局部配色。
 */
export function mindmapToOpml(doc: MindmapDocumentV1): string {
  const root = doc.nodes[doc.rootId];
  if (!root) return '';

  const renderOutline = (nodeId: string, indent: number, visited: Set<string>): string => {
    if (visited.has(nodeId)) return '';
    visited.add(nodeId);
    const node = doc.nodes[nodeId];
    if (!node) return '';
    const pad = '  '.repeat(indent);
    const attrs = [`text="${escapeXmlAttr(node.text)}"`];
    if (node.note?.trim()) {
      attrs.push(`_note="${escapeXmlAttr(node.note.trim())}"`);
    }
    if (node.externalUrl?.trim()) {
      attrs.push(`url="${escapeXmlAttr(node.externalUrl.trim())}"`);
    }
    if (node.childrenIds.length === 0) {
      return `${pad}<outline ${attrs.join(' ')} />`;
    }
    const childrenXml = node.childrenIds
      .map((cid) => renderOutline(cid, indent + 1, visited))
      .filter(Boolean)
      .join('\n');
    return `${pad}<outline ${attrs.join(' ')}>\n${childrenXml}\n${pad}</outline>`;
  };

  const bodyContent = renderOutline(doc.rootId, 2, new Set());
  return [
    '<?xml version="1.0" encoding="UTF-8"?>',
    '<opml version="2.0">',
    '  <head>',
    `    <title>${escapeXmlAttr(doc.title)}</title>`,
    `    <dateModified>${new Date().toUTCString()}</dateModified>`,
    '  </head>',
    '  <body>',
    bodyContent,
    '  </body>',
    '</opml>',
    '',
  ].join('\n');
}

/**
 * 解析标准 OPML 2.0 XML 导入为思维导图（浏览器环境优先使用 DOMParser，Node 环境回退正则解析器）
 */
export function opmlToMindmap(opmlXml: string, fallbackTitle = 'OPML 导入导图'): MindmapDocumentV1 {
  const nodes: Record<string, MindmapNode> = {};
  const topLevelIds: string[] = [];

  if (typeof DOMParser !== 'undefined') {
    const parser = new DOMParser();
    const xmlDoc = parser.parseFromString(opmlXml, 'text/xml');
    const parseError = xmlDoc.querySelector('parsererror');
    if (!parseError) {
      const titleEl = xmlDoc.querySelector('head > title');
      const headTitle = titleEl?.textContent?.trim() || fallbackTitle;
      const bodyEl = xmlDoc.querySelector('body');

      const walkOutline = (el: Element): string => {
        const id = createMindmapId('n');
        const text =
          el.getAttribute('text') ?? el.getAttribute('title') ?? '未命名节点';
        const note = el.getAttribute('_note') ?? undefined;
        const externalUrl = el.getAttribute('url') ?? undefined;
        const childElements = Array.from(el.children).filter(
          (child) => child.tagName.toLowerCase() === 'outline'
        );
        const childrenIds = childElements.map(walkOutline);
        nodes[id] = {
          id,
          text,
          childrenIds,
          collapsed: false,
          note: note || undefined,
          externalUrl: externalUrl || undefined,
        };
        return id;
      };

      if (bodyEl) {
        const rootOutlines = Array.from(bodyEl.children).filter(
          (child) => child.tagName.toLowerCase() === 'outline'
        );
        for (const el of rootOutlines) {
          topLevelIds.push(walkOutline(el));
        }
      }

      if (topLevelIds.length > 0) {
        const rootId =
          topLevelIds.length === 1
            ? topLevelIds[0]!
            : (() => {
                const rid = 'root';
                nodes[rid] = {
                  id: rid,
                  text: headTitle,
                  childrenIds: topLevelIds,
                  collapsed: false,
                };
                return rid;
              })();

        return {
          format: 'sedge-mindmap',
          schemaVersion: CURRENT_MINDMAP_SCHEMA_VERSION,
          title: nodes[rootId]?.text || headTitle,
          updatedAt: new Date().toISOString(),
          layout: 'logic-right',
          colorPresetId: 'modern-indigo',
          rootId,
          nodes,
          relations: [],
        };
      }
    }
  }

  const titleMatch = /<title>([\s\S]*?)<\/title>/i.exec(opmlXml);
  const headTitle = titleMatch ? unescapeXmlAttr(titleMatch[1]!.trim()) : fallbackTitle;
  const parentStack: string[] = [];

  const tagRegex = /<\/?outline\b([^>]*)>/gi;
  let match: RegExpExecArray | null;

  while ((match = tagRegex.exec(opmlXml)) !== null) {
    const fullTag = match[0];
    if (fullTag.toLowerCase().startsWith('</outline')) {
      parentStack.pop();
      continue;
    }

    const attrsStr = match[1] ?? '';
    const isSelfClosing = fullTag.endsWith('/>');
    const getAttr = (name: string): string | undefined => {
      const m = new RegExp(`\\b${name}\\s*=\\s*"([^"]*)"`, 'i').exec(attrsStr);
      return m ? unescapeXmlAttr(m[1]!) : undefined;
    };

    const text = getAttr('text') ?? getAttr('title') ?? '未命名节点';
    const note = getAttr('_note');
    const externalUrl = getAttr('url');

    const id = createMindmapId('n');
    nodes[id] = {
      id,
      text,
      childrenIds: [],
      collapsed: false,
      note: note || undefined,
      externalUrl: externalUrl || undefined,
    };

    if (parentStack.length === 0) {
      topLevelIds.push(id);
    } else {
      const parentId = parentStack[parentStack.length - 1]!;
      nodes[parentId]!.childrenIds.push(id);
    }

    if (!isSelfClosing) {
      parentStack.push(id);
    }
  }

  let rootId: string;
  if (topLevelIds.length === 1) {
    rootId = topLevelIds[0]!;
  } else {
    rootId = 'root';
    nodes[rootId] = {
      id: rootId,
      text: headTitle,
      childrenIds: topLevelIds,
      collapsed: false,
    };
  }

  return {
    format: 'sedge-mindmap',
    schemaVersion: CURRENT_MINDMAP_SCHEMA_VERSION,
    title: nodes[rootId]?.text || headTitle,
    updatedAt: new Date().toISOString(),
    layout: 'logic-right',
    colorPresetId: 'modern-indigo',
    rootId,
    nodes,
    relations: [],
  };
}
