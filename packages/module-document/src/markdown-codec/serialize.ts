import type { JSONContent } from '@tiptap/core';
import {
  formatAlignBlock,
  formatImageMarkdown,
  formatVideoTag,
  type MarkdownAlign,
  type MarkdownImageAlign,
} from '@sedge/editor-shared';
import { computeOffsetInBlockText } from './cursor-map';
import { computeBlockSemanticHash } from './hash';
import { parseMdastTree } from './parse';
import type {
  CursorBlockAnchor,
  MarkdownSourceSnapshot,
  MarkdownStyleProfile,
  SerializeLosslessOptions,
  SerializeLosslessResult,
  SourceBlockRecord,
} from './types';

interface CachedDirtyBlockSerialization {
  readonly semanticHash: string;
  readonly text: string;
  readonly ok: boolean;
  readonly note?: string;
}

const snapshotDirtyBlockCache = new WeakMap<
  MarkdownSourceSnapshot,
  Map<string, CachedDirtyBlockSerialization>
>();

function computeSnapshotCursorOffset(
  snapshot: MarkdownSourceSnapshot,
  anchor: CursorBlockAnchor
): number {
  const records = snapshot.records;
  if (records.length === 0) return 0;
  const blockIdx = Math.max(0, Math.min(anchor.blockIndex, records.length - 1));
  const rec = records[blockIdx]!;
  const bomDelta = snapshot.styleProfile.hasBom ? 1 : 0;

  let start: number;
  if (typeof rec.startOffset === 'number') {
    start = rec.startOffset + bomDelta;
  } else {
    start = bomDelta + snapshot.leadingWhitespace.length;
    for (let i = 0; i < blockIdx; i += 1) {
      const prev = records[i]!;
      start += prev.rawSlice.length + (prev.gapAfter ? prev.gapAfter.length : 0);
    }
  }
  const end = start + rec.rawSlice.length;
  if (anchor.textOffset <= 0) return start;
  return Math.min(start + computeOffsetInBlockText(rec.rawSlice, anchor.textOffset), end);
}

const DEFAULT_STYLE: MarkdownStyleProfile = {
  lineEnding: '\n',
  trailingNewline: false,
  hasBom: false,
  bulletMarker: '-',
  emphasisMarker: '*',
  strongMarker: '**',
  fenceChar: '`',
  hrMarker: '---',
};

function computeFenceMarker(code: string, fenceChar: '`' | '~'): string {
  const re = fenceChar === '~' ? /~+/g : /`+/g;
  let maxLen = 0;
  for (const m of code.matchAll(re)) {
    if (m[0].length > maxLen) maxLen = m[0].length;
  }
  return fenceChar.repeat(Math.max(3, maxLen + 1));
}

function wrapInlineCode(text: string): string {
  let maxTicks = 0;
  for (const m of text.matchAll(/`+/g)) {
    if (m[0].length > maxTicks) maxTicks = m[0].length;
  }
  const delim = '`'.repeat(maxTicks + 1);
  const needsSpace = text.startsWith('`') || text.endsWith('`');
  return needsSpace ? `${delim} ${text} ${delim}` : `${delim}${text}${delim}`;
}

function serializeInlineNodes(
  nodes: readonly JSONContent[] | undefined,
  style: MarkdownStyleProfile,
  inTableCell = false
): string {
  if (!nodes || nodes.length === 0) return '';
  let out = '';

  for (const node of nodes) {
    if (node.type === 'text') {
      let text = node.text ?? '';
      const marks = node.marks ?? [];
      const hasCode = marks.some((m) => m.type === 'code');

      if (inTableCell) {
        text = text.replace(/\|/g, '\\|');
      }

      if (hasCode) {
        text = wrapInlineCode(text);
      }

      const hasBold = marks.some((m) => m.type === 'bold');
      const hasItalic = marks.some((m) => m.type === 'italic');
      const hasStrike = marks.some((m) => m.type === 'strike');
      const linkMark = marks.find((m) => m.type === 'link');

      if (hasItalic) text = `${style.emphasisMarker}${text}${style.emphasisMarker}`;
      if (hasBold) text = `${style.strongMarker}${text}${style.strongMarker}`;
      if (hasStrike) text = `~~${text}~~`;
      if (linkMark) {
        const refId = typeof linkMark.attrs?.refId === 'string' ? linkMark.attrs.refId.trim() : '';
        const refType = typeof linkMark.attrs?.refType === 'string' ? linkMark.attrs.refType : '';
        const href = typeof linkMark.attrs?.href === 'string' ? linkMark.attrs.href.trim() : '';
        if (refId) {
          if (refType === 'shortcut') {
            text = `[${text}]`;
          } else if (refType === 'collapsed') {
            text = `[${text}][]`;
          } else {
            text = `[${text}][${refId}]`;
          }
        } else if (href) {
          text = `[${text}](${href})`;
        }
      }

      out += text;
      continue;
    }

    if (node.type === 'hardBreak') {
      out += inTableCell ? '<br>' : '  \n';
      continue;
    }

    if (node.type === 'mathBlock') {
      const latex = String(node.attrs?.latex ?? '').trim();
      out += `$${latex}$`;
      continue;
    }

    if (node.type === 'docRef') {
      const target = String(node.attrs?.targetPath ?? '').trim();
      const label = String(node.attrs?.label ?? '').trim();
      if (target) {
        out += label && label !== target ? `[[${target}|${label}]]` : `[[${target}]]`;
      }
      continue;
    }

    if (node.type === 'sedgeFileInline') {
      const assetPath = String(node.attrs?.assetPath ?? '').trim();
      const fileName = String(node.attrs?.fileName ?? assetPath.split('/').pop() ?? '附件').trim();
      if (assetPath) {
        out += `[${fileName}](${assetPath})`;
      }
      continue;
    }

    if (node.type === 'dateReminder') {
      const dateStr = String(node.attrs?.date ?? '').trim();
      const timeStr = String(node.attrs?.time ?? '').trim();
      const label = [dateStr, timeStr].filter(Boolean).join(' ');
      if (label) out += label;
      continue;
    }

    if (node.type === 'rawMarkdownInline') {
      out += String(node.attrs?.raw ?? '');
      continue;
    }
  }

  return out;
}

function indentLines(text: string, prefix: string): string {
  return text
    .split('\n')
    .map((line) => (line ? `${prefix}${line}` : prefix.trimEnd()))
    .join('\n');
}

function serializeTable(node: JSONContent, style: MarkdownStyleProfile): string {
  const rows = node.content ?? [];
  if (rows.length === 0) return '';

  const matrix: string[][] = [];
  const aligns: Array<'left' | 'center' | 'right' | null> = [];

  for (let r = 0; r < rows.length; r += 1) {
    const cells = rows[r]!.content ?? [];
    const serializedRow: string[] = [];
    for (let c = 0; c < cells.length; c += 1) {
      const cell = cells[c]!;
      const cellParagraphs = cell.content ?? [];
      const cellText = cellParagraphs
        .map((p) => serializeInlineNodes(p.content, style, true))
        .join('<br>')
        .replace(/\n/g, '<br>')
        .trim();
      serializedRow.push(cellText);
      if (r === 0) {
        const pAlign = cellParagraphs[0]?.attrs?.textAlign ?? cell.attrs?.textAlign;
        aligns.push(
          pAlign === 'left' || pAlign === 'center' || pAlign === 'right' ? pAlign : null
        );
      }
    }
    matrix.push(serializedRow);
  }

  const colCount = Math.max(...matrix.map((r) => r.length), 1);
  const padRow = (r: string[]) => {
    const padded = [...r];
    while (padded.length < colCount) padded.push('');
    return `| ${padded.join(' | ')} |`;
  };

  const dividerCells: string[] = [];
  for (let c = 0; c < colCount; c += 1) {
    const a = aligns[c];
    if (a === 'left') dividerCells.push(':---');
    else if (a === 'center') dividerCells.push(':---:');
    else if (a === 'right') dividerCells.push('---:');
    else dividerCells.push('---');
  }

  const lines = [padRow(matrix[0] ?? []), `| ${dividerCells.join(' | ')} |`];
  for (let r = 1; r < matrix.length; r += 1) {
    lines.push(padRow(matrix[r]!));
  }
  return lines.join('\n');
}

function serializeListItem(
  item: JSONContent,
  marker: string,
  style: MarkdownStyleProfile
): string {
  const blocks = item.content ?? [];
  if (blocks.length === 0) return marker.trimEnd();
  const indent = ' '.repeat(marker.length);
  const parts = blocks.map((b) => serializeBlockToMarkdown(b, style));
  const [first, ...rest] = parts;
  const firstLines = (first ?? '').split('\n');
  const head = `${marker}${firstLines[0] ?? ''}`;
  const firstTail = firstLines
    .slice(1)
    .map((l) => (l ? `${indent}${l}` : ''))
    .join('\n');
  const firstCombined = firstTail ? `${head}\n${firstTail}` : head;
  if (rest.length === 0) return firstCombined;
  const restCombined = rest.map((part) => indentLines(part, indent)).join('\n\n');
  const firstRestIsList =
    blocks[1]?.type === 'bulletList' ||
    blocks[1]?.type === 'orderedList' ||
    blocks[1]?.type === 'taskList';
  return firstRestIsList ? `${firstCombined}\n${restCombined}` : `${firstCombined}\n\n${restCombined}`;
}

export function serializeBlockToMarkdown(
  node: JSONContent,
  style: MarkdownStyleProfile = DEFAULT_STYLE
): string {
  switch (node.type) {
    case 'frontmatterBlock':
      return String(node.attrs?.raw ?? '').trimEnd();
    case 'rawMarkdownBlock':
      return String(node.attrs?.raw ?? '').trimEnd();
    case 'heading': {
      const level = Math.min(6, Math.max(1, Number(node.attrs?.level ?? 1) || 1));
      const inner = serializeInlineNodes(node.content, style);
      return `${'#'.repeat(level)} ${inner}`.trimEnd();
    }
    case 'paragraph': {
      const inner = serializeInlineNodes(node.content, style);
      const align = node.attrs?.textAlign as MarkdownAlign | null | undefined;
      if (align && align !== 'left' && inner) {
        return formatAlignBlock(inner, align);
      }
      return inner;
    }
    case 'blockquote': {
      const inner = (node.content ?? []).map((b) => serializeBlockToMarkdown(b, style)).join('\n\n');
      return inner
        .split('\n')
        .map((line) => (line ? `> ${line}` : '>'))
        .join('\n');
    }
    case 'callout': {
      const kind = String(node.attrs?.calloutType ?? 'note').toUpperCase();
      const bodyText = (node.content ?? [])
        .map((b) => serializeBlockToMarkdown(b, style))
        .join('\n\n')
        .trim();
      if (!bodyText) return `> [!${kind}]`;
      const quotedBody = bodyText
        .split('\n')
        .map((line) => (line ? `> ${line}` : '>'))
        .join('\n');
      return `> [!${kind}]\n${quotedBody}`;
    }
    case 'highlightBlock': {
      const emoji = String(node.attrs?.emoji ?? '💡').trim();
      const bodyText = (node.content ?? [])
        .map((b) => serializeBlockToMarkdown(b, style))
        .join('\n\n')
        .trim();
      const lines = (bodyText ? `${emoji} ${bodyText}` : emoji).split('\n');
      return lines.map((line) => (line ? `> ${line}` : '>')).join('\n');
    }
    case 'detailsBlock': {
      const summary = String(node.attrs?.summary ?? '折叠列表').trim();
      const bodyText = (node.content ?? [])
        .map((b) => serializeBlockToMarkdown(b, style))
        .join('\n\n')
        .trim();
      return `<details>\n<summary>${summary}</summary>\n\n${bodyText}\n\n</details>`;
    }
    case 'bulletList':
      return (node.content ?? [])
        .map((item) => serializeListItem(item, `${style.bulletMarker} `, style))
        .join('\n');
    case 'orderedList': {
      const start = Math.max(1, Number(node.attrs?.start ?? 1) || 1);
      return (node.content ?? [])
        .map((item, idx) => serializeListItem(item, `${start + idx}. `, style))
        .join('\n');
    }
    case 'taskList':
      return (node.content ?? [])
        .map((item) => {
          const mark = item.attrs?.checked ? `${style.bulletMarker} [x] ` : `${style.bulletMarker} [ ] `;
          return serializeListItem(item, mark, style);
        })
        .join('\n');
    case 'codeBlock': {
      const rawLang = String(node.attrs?.language ?? '').trim();
      const lang = rawLang === 'plaintext' ? '' : rawLang;
      const code = (node.content ?? []).map((c) => c.text ?? '').join('');
      const fence = computeFenceMarker(code, style.fenceChar);
      return `${fence}${lang}\n${code}\n${fence}`;
    }
    case 'horizontalRule':
      return style.hrMarker || '---';
    case 'table':
      return serializeTable(node, style);
    case 'displayMathBlock':
    case 'mathBlock': {
      const latex = String(node.attrs?.latex ?? '').trim();
      return `$$\n${latex}\n$$`;
    }
    case 'sedgeImage': {
      const src = String(node.attrs?.assetPath ?? '').trim();
      const caption = String(node.attrs?.caption ?? '');
      const widthPercent =
        typeof node.attrs?.widthPercent === 'number' ? node.attrs.widthPercent : 100;
      const align: MarkdownImageAlign =
        node.attrs?.align === 'left' || node.attrs?.align === 'right'
          ? node.attrs.align
          : 'center';
      return formatImageMarkdown(caption, src, widthPercent, align);
    }
    case 'sedgeVideo': {
      const src = String(node.attrs?.assetPath ?? '').trim();
      const title = String(node.attrs?.fileName ?? '').trim();
      return formatVideoTag(src, title || undefined);
    }
    case 'sedgeFile': {
      const src = String(node.attrs?.assetPath ?? '').trim();
      const name = String(node.attrs?.fileName ?? src.split('/').pop() ?? '附件').trim();
      return src ? `[${name}](${src})` : name;
    }
    case 'columns': {
      const flattened: string[] = [];
      for (const col of node.content ?? []) {
        for (const child of col.content ?? []) {
          const text = serializeBlockToMarkdown(child, style).trim();
          if (text) flattened.push(text);
        }
      }
      return flattened.join('\n\n');
    }
    default:
      return '';
  }
}

/**
 * 轻量 Read-back 校验与最小行首转义：
 * 防止普通脏段落因行首出现 `# ` / `- ` / `> ` / `1. ` 等字符在回读时意外变成标题/列表/引用。
 */
// 行首快速预检：只有包含可能触发 Markdown 块级语法的行首符号时，才走完整的 unified parseMdastTree 回读校验
const POTENTIAL_BLOCK_START_RE = /(?:^|\n)[ \t]*(?:#{1,6}[ \t]|[-*+][ \t]|>[ \t]?|\d+[.)][ \t]|```|~~~|={3,}[ \t]*$|-{3,}[ \t]*$|\*{3,}[ \t]*$|_[ \t]*_[ \t]*_|<|:::|\$\$|\|)/;

function ensureParagraphReadbackSafe(node: JSONContent, serialized: string): {
  text: string;
  ok: boolean;
  note?: string;
} {
  if (node.type !== 'paragraph' || !serialized.trim() || node.attrs?.textAlign) {
    return { text: serialized, ok: true };
  }
  if (!POTENTIAL_BLOCK_START_RE.test(serialized)) {
    return { text: serialized, ok: true };
  }
  const tree = parseMdastTree(serialized);
  const first = tree.children?.[0];
  if (tree.children?.length === 1 && first?.type === 'paragraph') {
    return { text: serialized, ok: true };
  }
  // 仅对触发块级语法的行首符号施加最小转义
  const escaped = serialized.replace(/^([ \t]*)(#{1,6}[ \t]|[-*+][ \t]|>[ \t]?|\d+\.[ \t])/gm, '$1\\$2');
  const reTree = parseMdastTree(escaped);
  const reOk = reTree.children?.length === 1 && reTree.children[0]?.type === 'paragraph';
  return {
    text: reOk ? escaped : serialized,
    ok: reOk,
    note: reOk ? undefined : 'paragraph-readback-drift',
  };
}

/**
 * 局部无损序列化器：
 * - L0：整篇未变更时零重写直接返回原文；
 * - L1：双层块匹配（blockId 主索引 + nodeType/semanticHash 回退），未改块原样保留 rawSlice；
 * - 邻接感知分隔符：仅当相邻两块在原文也是连续相邻时复用原 gapAfter，移动/插入/拆分/合并自动规范为 \n\n；
 * - L3：对脏段落做轻量 Read-back 校验与最小上下文转义。
 */
export function serializeUnifiedDocLossless(
  doc: JSONContent,
  snapshot?: MarkdownSourceSnapshot | null,
  options?: SerializeLosslessOptions
): SerializeLosslessResult {
  const blocks = doc.content ?? [];
  const style = snapshot?.styleProfile ?? DEFAULT_STYLE;
  const cursorAnchor = options?.cursorAnchor;

  const isEmptyDoc =
    blocks.length === 0 ||
    (blocks.length === 1 &&
      blocks[0]!.type === 'paragraph' &&
      (!blocks[0]!.content || blocks[0]!.content.length === 0));

  if (isEmptyDoc) {
    if (snapshot && snapshot.records.length === 0) {
      return {
        markdown: snapshot.canonicalMarkdown,
        usedFastPath: true,
        dirtyBlockCount: 0,
        readbackOk: true,
        ...(cursorAnchor ? { cursorOffset: 0 } : {}),
      };
    }
    return {
      markdown: '',
      usedFastPath: false,
      dirtyBlockCount: blocks.length,
      readbackOk: true,
      ...(cursorAnchor ? { cursorOffset: 0 } : {}),
    };
  }

  const currentHashes = blocks.map((b) => computeBlockSemanticHash(b));

  // L0 零改动短路
  if (snapshot && snapshot.records.length === blocks.length) {
    let allExact = true;
    for (let i = 0; i < blocks.length; i += 1) {
      const rec = snapshot.records[i]!;
      const blockId = typeof blocks[i]!.attrs?.blockId === 'string' ? (blocks[i]!.attrs!.blockId as string) : '';
      if (rec.semanticHash !== currentHashes[i] || (blockId && rec.initialBlockId !== blockId)) {
        allExact = false;
        break;
      }
    }
    if (allExact) {
      return {
        markdown: snapshot.canonicalMarkdown,
        usedFastPath: true,
        dirtyBlockCount: 0,
        readbackOk: true,
        ...(cursorAnchor
          ? { cursorOffset: computeSnapshotCursorOffset(snapshot, cursorAnchor) }
          : {}),
      };
    }
  }

  // L1 双层块匹配
  const matchedRecords: Array<SourceBlockRecord | null> = new Array(blocks.length).fill(null);
  const consumedIndices = new Set<number>();

  if (snapshot && snapshot.records.length > 0) {
    const byBlockId = new Map<string, SourceBlockRecord>();
    for (const rec of snapshot.records) {
      byBlockId.set(rec.initialBlockId, rec);
    }

    // Pass 1：精确 blockId + semanticHash 命中
    for (let i = 0; i < blocks.length; i += 1) {
      const blockId = typeof blocks[i]!.attrs?.blockId === 'string' ? (blocks[i]!.attrs!.blockId as string) : '';
      if (!blockId) continue;
      const rec = byBlockId.get(blockId);
      if (rec && !consumedIndices.has(rec.originalIndex) && rec.semanticHash === currentHashes[i]) {
        matchedRecords[i] = rec;
        consumedIndices.add(rec.originalIndex);
      }
    }

    // Pass 2：Undo / 重建场景下的 (nodeType + semanticHash) 回退命中（预建桶索引实现 O(N) 按原序一一消费）
    const buckets = new Map<string, SourceBlockRecord[]>();
    const bucketCursors = new Map<string, number>();
    for (const rec of snapshot.records) {
      if (consumedIndices.has(rec.originalIndex)) continue;
      const key = `${rec.nodeType}\0${rec.semanticHash}`;
      let list = buckets.get(key);
      if (!list) {
        list = [];
        buckets.set(key, list);
      }
      list.push(rec);
    }
    for (let i = 0; i < blocks.length; i += 1) {
      if (matchedRecords[i]) continue;
      const key = `${blocks[i]!.type ?? ''}\0${currentHashes[i]!}`;
      const list = buckets.get(key);
      if (!list) continue;
      let cursor = bucketCursors.get(key) ?? 0;
      while (cursor < list.length && consumedIndices.has(list[cursor]!.originalIndex)) {
        cursor += 1;
      }
      if (cursor < list.length) {
        const candidate = list[cursor]!;
        bucketCursors.set(key, cursor + 1);
        matchedRecords[i] = candidate;
        consumedIndices.add(candidate.originalIndex);
      }
    }
  }

  let dirtyCache: Map<string, CachedDirtyBlockSerialization> | null = null;
  if (snapshot) {
    dirtyCache = snapshotDirtyBlockCache.get(snapshot) ?? null;
    if (!dirtyCache) {
      dirtyCache = new Map();
      snapshotDirtyBlockCache.set(snapshot, dirtyCache);
    }
  }

  let dirtyBlockCount = 0;
  let readbackOk = true;
  let readbackNote: string | undefined;
  const serializedBlocks: string[] = new Array(blocks.length);

  for (let i = 0; i < blocks.length; i += 1) {
    const matched = matchedRecords[i];
    if (matched) {
      serializedBlocks[i] = matched.rawSlice;
      continue;
    }

    dirtyBlockCount += 1;
    const block = blocks[i]!;
    const semanticHash = currentHashes[i]!;
    const blockId = typeof block.attrs?.blockId === 'string' ? (block.attrs.blockId as string) : '';

    if (dirtyCache && blockId) {
      const cached = dirtyCache.get(blockId);
      if (cached && cached.semanticHash === semanticHash) {
        if (!cached.ok) {
          readbackOk = false;
          readbackNote = cached.note;
        }
        serializedBlocks[i] = cached.text;
        continue;
      }
    }

    const rawSerialized = serializeBlockToMarkdown(block, style);
    const checked = ensureParagraphReadbackSafe(block, rawSerialized);
    if (!checked.ok) {
      readbackOk = false;
      readbackNote = checked.note;
    }
    serializedBlocks[i] = checked.text;

    if (dirtyCache && blockId) {
      if (dirtyCache.size > 512) {
        dirtyCache.clear();
      }
      dirtyCache.set(blockId, {
        semanticHash,
        text: checked.text,
        ok: checked.ok,
        ...(checked.note ? { note: checked.note } : {}),
      });
    }
  }

  const leading = snapshot ? snapshot.leadingWhitespace : '';
  const trailing = snapshot
    ? snapshot.trailingWhitespace
    : style.trailingNewline
      ? '\n'
      : '';

  // 邻接感知分隔符拼接（同时可选 O(1) 计算目标光标锚点的字符偏移，消除二次 AST 解析）
  const targetBlockIdx = cursorAnchor
    ? Math.max(0, Math.min(cursorAnchor.blockIndex, serializedBlocks.length - 1))
    : -1;
  let runningOffset = (style.hasBom ? 1 : 0) + leading.length;
  let computedCursorOffset: number | undefined;

  const parts: string[] = [];
  for (let i = 0; i < serializedBlocks.length; i += 1) {
    if (i > 0) {
      const prevRec = matchedRecords[i - 1] ?? null;
      const currRec = matchedRecords[i] ?? null;
      const isOriginalAdjacent =
        prevRec !== null &&
        currRec !== null &&
        currRec.originalIndex === prevRec.originalIndex + 1 &&
        prevRec.gapAfter !== null;
      const gap = isOriginalAdjacent && prevRec ? prevRec.gapAfter! : '\n\n';
      parts.push(gap);
      runningOffset += gap.length;
    }
    const blockText = serializedBlocks[i]!;
    if (i === targetBlockIdx && cursorAnchor) {
      const blockStart = runningOffset;
      const inBlock =
        cursorAnchor.textOffset <= 0
          ? 0
          : computeOffsetInBlockText(blockText, cursorAnchor.textOffset);
      computedCursorOffset = Math.min(blockStart + inBlock, blockStart + blockText.length);
    }
    parts.push(blockText);
    runningOffset += blockText.length;
  }

  const body = parts.join('');
  let finalText = `${leading}${body}${trailing}`;
  if (style.lineEnding === '\r\n') {
    finalText = finalText.replace(/\r?\n/g, '\r\n');
  }
  if (style.hasBom) {
    finalText = `\uFEFF${finalText}`;
  }

  return {
    markdown: finalText,
    usedFastPath: false,
    dirtyBlockCount,
    readbackOk,
    ...(readbackNote ? { readbackNote } : {}),
    ...(computedCursorOffset !== undefined ? { cursorOffset: computedCursorOffset } : {}),
  };
}
