import { t } from '@sedge/i18n';
import {
  createMindmapId,
  serializeSubtreeToClipboard,
  type MindmapClipboardTree,
} from './model';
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
    const taskPrefix = node.task ? (node.task.checked ? '[x] ' : '[ ] ') : '';
    lines.push(`${indent}- ${taskPrefix}${singleLine}`);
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
  fallbackTitle = t('mindmap:io.importedMindmap')
): MindmapDocumentV1 {
  const rawLines = markdown.split(/\r?\n/);
  const nodes: Record<string, MindmapNode> = {};
  const rootId = 'root';

  let rootTitle = fallbackTitle;
  const items: Array<{ depth: number; text: string; note?: string; task?: { checked: boolean } }> = [];

  for (const rawLine of rawLines) {
    const trimmed = rawLine.trim();
    if (!trimmed) continue;

    const noteMatch = /^\s*(?:>|[｜|])\s?(.*)$/.exec(rawLine);
    if (noteMatch && items.length > 0) {
      const noteText = noteMatch[1]!.trim();
      if (noteText) {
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

    const listMatch = /^(\s*)(?:[-*+]|\d+\.)\s+(.+)$/.exec(rawLine);
    if (listMatch) {
      const spaces = listMatch[1]!.replace(/\t/g, '  ').length;
      const depth = Math.floor(spaces / 2) + 1;
      let text = listMatch[2]!.trim();
      let task: { checked: boolean } | undefined;
      const taskMatch = /^\[([ xX])\]\s+(.*)$/.exec(text);
      if (taskMatch) {
        task = { checked: taskMatch[1]!.toLowerCase() === 'x' };
        text = taskMatch[2]!.trim();
      }
      items.push({ depth, text, task });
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
      ...(item.task ? { task: item.task } : {}),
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
 * 将剪贴板节点子树序列化为纯文本大纲（含描述行，兼容飞书/Markdown 粘贴回填）
 */
export function clipboardTreesToPlainText(trees: readonly MindmapClipboardTree[]): string {
  const lines: string[] = [];
  const walk = (tree: MindmapClipboardTree, depth: number) => {
    const pad = '  '.repeat(depth);
    lines.push(`${pad}- ${tree.text}`);
    if (tree.note?.trim()) {
      for (const noteLine of tree.note.trim().split(/\r?\n/)) {
        const cleaned = noteLine.trim();
        if (cleaned) lines.push(`${pad}｜ ${cleaned}`);
      }
    }
    for (const c of tree.children) walk(c, depth + 1);
  };
  for (const t of trees) walk(t, 0);
  return lines.join('\n');
}

/**
 * 解析剪贴板纯文本为节点子树：
 * - 兼容飞书思维笔记复制格式（节点文字下一行以全角「｜」或半角「|」开头的描述）
 * - 兼容 Markdown 大纲（- / * / + / 1. 及 > 引用描述）与普通缩进文本
 */
export function parsePlainTextToClipboardTrees(raw: string): MindmapClipboardTree[] {
  const trimmed = raw.trim();
  if (!trimmed) return [];
  const lines = trimmed.split(/\r?\n/).filter((l) => l.trim().length > 0);
  if (lines.length === 1 && !/^[-*+]\s+/.test(lines[0]!.trim())) {
    return [{ text: lines[0]!.trim(), children: [] }];
  }
  const mdLines: string[] = [];
  let hasPrevNode = false;
  for (const line of lines) {
    const descMatch = /^\s*(?:>|[｜|])\s*(.*)$/.exec(line);
    if (descMatch && hasPrevNode) {
      const descText = descMatch[1]!.trim();
      if (descText) {
        mdLines.push(`> ${descText}`);
      }
      continue;
    }
    if (/^\s*(?:[-*+]|\d+\.)\s+/.test(line)) {
      mdLines.push(line);
      hasPrevNode = true;
      continue;
    }
    const match = /^(\s*)(.*)$/.exec(line);
    const indent = match ? match[1]!.replace(/\t/g, '  ') : '';
    const content = match ? match[2]!.trim() : line.trim();
    mdLines.push(`${indent}- ${content}`);
    hasPrevNode = true;
  }
  const parsed = markdownOutlineToMindmap(mdLines.join('\n'), t('mindmap:io.pasted'));
  const root = parsed.nodes[parsed.rootId];
  if (!root) return [];
  return root.childrenIds
    .map((cid) => serializeSubtreeToClipboard(parsed, cid))
    .filter((t): t is MindmapClipboardTree => t !== null);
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
export function opmlToMindmap(
  opmlXml: string,
  fallbackTitle = t('mindmap:io.opmlImported')
): MindmapDocumentV1 {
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
          el.getAttribute('text') ??
          el.getAttribute('title') ??
          t('mindmap:defaults.untitledNode');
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

    const text = getAttr('text') ?? getAttr('title') ?? t('mindmap:defaults.untitledNode');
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

/**
 * 解析 FreeMind (.mm) XML 导入为思维导图
 */
export function freemindToMindmap(
  mmXml: string,
  fallbackTitle = t('mindmap:io.freemindImported')
): MindmapDocumentV1 {
  const nodes: Record<string, MindmapNode> = {};

  if (typeof DOMParser !== 'undefined') {
    const parser = new DOMParser();
    const xmlDoc = parser.parseFromString(mmXml, 'text/xml');
    const parseError = xmlDoc.querySelector('parsererror');
    if (!parseError) {
      const rootNodeEl = xmlDoc.querySelector('map > node');
      if (rootNodeEl) {
        const walkNode = (el: Element): string => {
          const id = createMindmapId('n');
          const text = el.getAttribute('TEXT') ?? t('mindmap:defaults.untitledNode');
          const externalUrl = el.getAttribute('LINK') ?? undefined;
          const collapsed = el.getAttribute('FOLDED') === 'true';

          let note: string | undefined;
          for (const child of Array.from(el.children)) {
            if (
              child.tagName.toLowerCase() === 'richcontent' &&
              child.getAttribute('TYPE')?.toUpperCase() === 'NOTE'
            ) {
              const extracted = child.textContent?.trim();
              if (extracted) note = extracted;
            }
          }

          const childNodes = Array.from(el.children).filter(
            (c) => c.tagName.toLowerCase() === 'node'
          );
          const childrenIds = childNodes.map(walkNode);
          nodes[id] = {
            id,
            text,
            childrenIds,
            collapsed,
            ...(note ? { note } : {}),
            ...(externalUrl ? { externalUrl } : {}),
          };
          return id;
        };

        const rootId = walkNode(rootNodeEl);
        return {
          format: 'sedge-mindmap',
          schemaVersion: CURRENT_MINDMAP_SCHEMA_VERSION,
          title: nodes[rootId]?.text || fallbackTitle,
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

  // Node / 无 DOMParser 回退解析器
  const parentStack: string[] = [];
  let rootId = '';
  const tagRegex = /<\/?node\b([^>]*)>/gi;
  let match: RegExpExecArray | null;

  while ((match = tagRegex.exec(mmXml)) !== null) {
    const fullTag = match[0];
    if (fullTag.toLowerCase().startsWith('</node')) {
      parentStack.pop();
      continue;
    }
    const attrsStr = match[1] ?? '';
    const isSelfClosing = fullTag.endsWith('/>');
    const getAttr = (name: string): string | undefined => {
      const m = new RegExp(`\\b${name}\\s*=\\s*"([^"]*)"`, 'i').exec(attrsStr);
      return m ? unescapeXmlAttr(m[1]!) : undefined;
    };

    const id = createMindmapId('n');
    const text = getAttr('TEXT') ?? t('mindmap:defaults.untitledNode');
    const externalUrl = getAttr('LINK');
    const collapsed = getAttr('FOLDED')?.toLowerCase() === 'true';

    nodes[id] = {
      id,
      text,
      childrenIds: [],
      collapsed,
      ...(externalUrl ? { externalUrl } : {}),
    };

    if (parentStack.length === 0) {
      if (!rootId) rootId = id;
    } else {
      const pid = parentStack[parentStack.length - 1]!;
      nodes[pid]!.childrenIds.push(id);
    }
    if (!isSelfClosing) parentStack.push(id);
  }

  if (!rootId) {
    rootId = 'root';
    nodes[rootId] = { id: rootId, text: fallbackTitle, childrenIds: [], collapsed: false };
  }

  return {
    format: 'sedge-mindmap',
    schemaVersion: CURRENT_MINDMAP_SCHEMA_VERSION,
    title: nodes[rootId]?.text || fallbackTitle,
    updatedAt: new Date().toISOString(),
    layout: 'logic-right',
    colorPresetId: 'modern-indigo',
    rootId,
    nodes,
    relations: [],
  };
}

interface XmindTopicRaw {
  id?: string;
  title?: string;
  href?: string;
  labels?: string[];
  branch?: string;
  notes?: {
    plain?: { content?: string };
  };
  children?: {
    attached?: XmindTopicRaw[];
  };
}

/**
 * 解析 XMind (Zen / 8+ content.json) 为思维导图文档
 */
export function xmindJsonToMindmap(
  rawJson: string,
  fallbackTitle = t('mindmap:io.xmindImported')
): MindmapDocumentV1 {
  const parsed = JSON.parse(rawJson) as unknown;
  const sheet = Array.isArray(parsed)
    ? (parsed[0] as Record<string, unknown> | undefined)
    : (parsed as Record<string, unknown> | undefined);
  const rootTopic = (sheet?.rootTopic ?? sheet) as XmindTopicRaw | undefined;

  const nodes: Record<string, MindmapNode> = {};

  const walkTopic = (topic: XmindTopicRaw): string => {
    const id = createMindmapId('n');
    const text =
      typeof topic.title === 'string' && topic.title.trim()
        ? topic.title
        : t('mindmap:defaults.untitledTopic');
    const note = topic.notes?.plain?.content?.trim() || undefined;
    const externalUrl =
      typeof topic.href === 'string' && /^https?:\/\//i.test(topic.href) ? topic.href : undefined;
    const tags = Array.isArray(topic.labels)
      ? topic.labels.filter((l): l is string => typeof l === 'string' && l.trim().length > 0)
      : undefined;
    const collapsed = topic.branch === 'folded';
    const attached = Array.isArray(topic.children?.attached) ? topic.children!.attached : [];
    const childrenIds = attached.map(walkTopic);

    nodes[id] = {
      id,
      text,
      childrenIds,
      collapsed,
      ...(note ? { note } : {}),
      ...(externalUrl ? { externalUrl } : {}),
      ...(tags && tags.length > 0 ? { tags } : {}),
    };
    return id;
  };

  let rootId: string;
  if (rootTopic && typeof rootTopic === 'object') {
    rootId = walkTopic(rootTopic);
  } else {
    rootId = 'root';
    nodes[rootId] = { id: rootId, text: fallbackTitle, childrenIds: [], collapsed: false };
  }

  return {
    format: 'sedge-mindmap',
    schemaVersion: CURRENT_MINDMAP_SCHEMA_VERSION,
    title: nodes[rootId]?.text || fallbackTitle,
    updatedAt: new Date().toISOString(),
    layout: 'balanced',
    colorPresetId: 'modern-indigo',
    rootId,
    nodes,
    relations: [],
  };
}

/**
 * 零依赖 ZIP 条目读取器：解析 Central Directory 并利用原生 DecompressionStream 解压 deflate-raw 条目，
 * 用于在浏览器/桌面端直接打开 .xmind 压缩包读取 content.json。
 */
export async function extractTextFromZip(
  buffer: ArrayBuffer,
  targetFileName: string
): Promise<string | null> {
  const bytes = new Uint8Array(buffer);
  const view = new DataView(buffer);

  // 从末尾向前查找 End of Central Directory (EOCD: 0x06054b50)
  let eocdOffset = -1;
  const minOffset = Math.max(0, bytes.length - 65557);
  for (let i = bytes.length - 22; i >= minOffset; i -= 1) {
    if (view.getUint32(i, true) === 0x06054b50) {
      eocdOffset = i;
      break;
    }
  }
  if (eocdOffset === -1) return null;

  const entryCount = view.getUint16(eocdOffset + 10, true);
  let cdOffset = view.getUint32(eocdOffset + 16, true);
  const decoder = new TextDecoder('utf-8');

  for (let idx = 0; idx < entryCount; idx += 1) {
    if (cdOffset + 46 > bytes.length || view.getUint32(cdOffset, true) !== 0x02014b50) break;
    const compressionMethod = view.getUint16(cdOffset + 10, true);
    const compressedSize = view.getUint32(cdOffset + 20, true);
    const fileNameLen = view.getUint16(cdOffset + 28, true);
    const extraLen = view.getUint16(cdOffset + 30, true);
    const commentLen = view.getUint16(cdOffset + 32, true);
    const localHeaderOffset = view.getUint32(cdOffset + 42, true);

    const fileName = decoder.decode(bytes.subarray(cdOffset + 46, cdOffset + 46 + fileNameLen));
    cdOffset += 46 + fileNameLen + extraLen + commentLen;

    if (fileName !== targetFileName) continue;

    if (
      localHeaderOffset + 30 > bytes.length ||
      view.getUint32(localHeaderOffset, true) !== 0x04034b50
    ) {
      return null;
    }
    const localNameLen = view.getUint16(localHeaderOffset + 26, true);
    const localExtraLen = view.getUint16(localHeaderOffset + 28, true);
    const dataStart = localHeaderOffset + 30 + localNameLen + localExtraLen;
    const compressedSlice = bytes.subarray(dataStart, dataStart + compressedSize);

    if (compressionMethod === 0) {
      return decoder.decode(compressedSlice);
    }
    if (compressionMethod === 8 && typeof DecompressionStream !== 'undefined') {
      const ds = new DecompressionStream('deflate-raw');
      const writer = ds.writable.getWriter();
      void writer.write(compressedSlice);
      void writer.close();
      const chunks: Uint8Array[] = [];
      const reader = ds.readable.getReader();
      while (true) {
        const { done, value } = await reader.read();
        if (done) break;
        if (value) chunks.push(value);
      }
      const totalLen = chunks.reduce((acc, c) => acc + c.byteLength, 0);
      const merged = new Uint8Array(totalLen);
      let pos = 0;
      for (const c of chunks) {
        merged.set(c, pos);
        pos += c.byteLength;
      }
      return decoder.decode(merged);
    }
    return null;
  }

  return null;
}

/**
 * 直接从 .xmind 文件二进制流解析导入思维导图
 */
export async function importXmindFileBuffer(
  buffer: ArrayBuffer,
  fallbackTitle = t('mindmap:io.xmindImported')
): Promise<MindmapDocumentV1> {
  const contentJson = await extractTextFromZip(buffer, 'content.json');
  if (contentJson) {
    return xmindJsonToMindmap(contentJson, fallbackTitle);
  }
  throw new Error(t('mindmap:io.xmindMissingContentJson'));
}
