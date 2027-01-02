import { parseMdastTree } from './parse';
import type { CursorBlockAnchor, MarkdownSourceSnapshot } from './types';

const BLOCK_LINE_PREFIX_RE =
  /^(?:[ \t]*#{1,6}[ \t]+|[ \t]*(?:[-*+]|\d+\.)[ \t]+(?:\[[ xX]\][ \t]+)?|[ \t]*>[ \t]?)/;

/**
 * 粗略剥离单块 Markdown 中的语法定界符以估算可见文本长度，
 * 用于双模式切换时将源码偏移与块内可见文本偏移做近似对齐。
 */
export function stripSyntaxForVisibleOffset(slice: string): string {
  return slice
    .replace(/^[ \t]*#{1,6}[ \t]+/gm, '')
    .replace(/^[ \t]*(?:[-*+]|\d+\.)[ \t]+(?:\[[ xX]\][ \t]+)?/gm, '')
    .replace(/^[ \t]*>[ \t]?/gm, '')
    .replace(/(\*\*|__|~~|`|[*_])/g, '');
}

/**
 * 在单个 Markdown 块文本内，将可见文本偏移转换为块内字符偏移（零 AST 解析）。
 */
export function computeOffsetInBlockText(blockText: string, textOffset: number): number {
  if (textOffset <= 0 || blockText.length === 0) return 0;

  let visibleCount = 0;
  let i = 0;
  while (i < blockText.length && visibleCount < textOffset) {
    if (i === 0 || blockText[i - 1] === '\n') {
      const rest = blockText.slice(i);
      const prefixMatch = BLOCK_LINE_PREFIX_RE.exec(rest);
      if (prefixMatch) {
        i += prefixMatch[0].length;
        continue;
      }
    }
    const ch = blockText[i]!;
    if (ch !== '*' && ch !== '_' && ch !== '~' && ch !== '`') {
      visibleCount += 1;
    }
    i += 1;
  }

  return Math.min(i, blockText.length);
}

/**
 * 复用已解析的 MarkdownSourceSnapshot 中的块偏移信息，将 Markdown 源码偏移量映射到
 * (顶层块索引, 块内可见文本偏移)，彻底避免二次 parseMdastTree。
 */
export function mapMarkdownOffsetToBlockAnchorFromSnapshot(
  markdown: string,
  snapshot: MarkdownSourceSnapshot,
  offset: number
): CursorBlockAnchor {
  const records = snapshot.records;
  if (records.length === 0) {
    return { blockIndex: 0, textOffset: 0 };
  }

  const bomDelta = snapshot.styleProfile.hasBom ? 1 : 0;
  const normalized =
    snapshot.styleProfile.lineEnding === '\r\n'
      ? markdown.replace(/\r\n/g, '\n')
      : markdown;
  const clampedOffset = Math.max(0, Math.min(offset, normalized.length));

  // 检查是否包含精确 startOffset/endOffset（支持 O(log N) 二分定位）
  const hasExactSpans =
    typeof records[0]!.startOffset === 'number' && typeof records[0]!.endOffset === 'number';
  if (hasExactSpans) {
    let lo = 0;
    let hi = records.length - 1;
    while (lo < hi) {
      const mid = (lo + hi) >>> 1;
      const midEnd = (records[mid]!.endOffset ?? 0) + bomDelta;
      if (clampedOffset <= midEnd) {
        hi = mid;
      } else {
        lo = mid + 1;
      }
    }
    const rec = records[lo]!;
    const start = (rec.startOffset ?? 0) + bomDelta;
    const end = (rec.endOffset ?? start) + bomDelta;
    const localSlice = normalized.slice(start, Math.max(start, Math.min(clampedOffset, end)));
    return {
      blockIndex: lo,
      textOffset: stripSyntaxForVisibleOffset(localSlice).length,
    };
  }

  // 回退：顺序累计偏移
  let cursor = bomDelta + snapshot.leadingWhitespace.length;
  for (let i = 0; i < records.length; i += 1) {
    const rec = records[i]!;
    const start = cursor;
    const end = start + rec.rawSlice.length;
    if (clampedOffset <= end || i === records.length - 1) {
      const localSlice = normalized.slice(start, Math.max(start, Math.min(clampedOffset, end)));
      return {
        blockIndex: i,
        textOffset: stripSyntaxForVisibleOffset(localSlice).length,
      };
    }
    cursor = end + (rec.gapAfter ? rec.gapAfter.length : 0);
  }
  return { blockIndex: Math.max(0, records.length - 1), textOffset: 0 };
}

/**
 * 将 Markdown 源码字符偏移量映射到 (顶层块索引, 块内可见文本偏移)。
 */
export function mapMarkdownOffsetToBlockAnchor(
  markdown: string,
  offset: number
): CursorBlockAnchor {
  const normalized = markdown.replace(/\r\n/g, '\n');
  if (!normalized.trim()) {
    return { blockIndex: 0, textOffset: 0 };
  }
  const tree = parseMdastTree(normalized);
  const children = tree.children ?? [];
  if (children.length === 0) {
    return { blockIndex: 0, textOffset: 0 };
  }

  const clampedOffset = Math.max(0, Math.min(offset, normalized.length));
  for (let i = 0; i < children.length; i += 1) {
    const pos = children[i]!.position;
    const start = pos?.start?.offset ?? 0;
    const end = pos?.end?.offset ?? start;
    if (clampedOffset <= end || i === children.length - 1) {
      const localSlice = normalized.slice(start, Math.max(start, Math.min(clampedOffset, end)));
      const textOffset = stripSyntaxForVisibleOffset(localSlice).length;
      return { blockIndex: i, textOffset };
    }
  }
  return { blockIndex: Math.max(0, children.length - 1), textOffset: 0 };
}

/**
 * 将 (顶层块索引, 块内可见文本偏移) 映射回 Markdown 源码字符偏移量。
 */
export function mapBlockAnchorToMarkdownOffset(
  markdown: string,
  anchor: CursorBlockAnchor
): number {
  const normalized = markdown.replace(/\r\n/g, '\n');
  if (!normalized.trim()) return 0;
  const tree = parseMdastTree(normalized);
  const children = tree.children ?? [];
  if (children.length === 0) return 0;

  const blockIdx = Math.max(0, Math.min(anchor.blockIndex, children.length - 1));
  const pos = children[blockIdx]!.position;
  const start = pos?.start?.offset ?? 0;
  const end = pos?.end?.offset ?? start;
  const blockText = normalized.slice(start, end);

  if (anchor.textOffset <= 0) return start;
  return Math.min(start + computeOffsetInBlockText(blockText, anchor.textOffset), end);
}
