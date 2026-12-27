import { parseMdastTree } from './parse';
import type { CursorBlockAnchor } from './types';

/**
 * 粗略剥离单块 Markdown 中的语法定界符以估算可见文本长度，
 * 用于双模式切换时将源码偏移与块内可见文本偏移做近似对齐。
 */
function stripSyntaxForVisibleOffset(slice: string): string {
  return slice
    .replace(/^[ \t]*#{1,6}[ \t]+/gm, '')
    .replace(/^[ \t]*(?:[-*+]|\d+\.)[ \t]+(?:\[[ xX]\][ \t]+)?/gm, '')
    .replace(/^[ \t]*>[ \t]?/gm, '')
    .replace(/(\*\*|__|~~|`|[*_])/g, '');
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

  // 在块内向前推进，直到累计的可见字符数达到目标 textOffset
  let visibleCount = 0;
  let i = 0;
  while (i < blockText.length && visibleCount < anchor.textOffset) {
    // 跳过行首常见语法前缀
    if (i === 0 || blockText[i - 1] === '\n') {
      const rest = blockText.slice(i);
      const prefixMatch =
        /^(?:[ \t]*#{1,6}[ \t]+|[ \t]*(?:[-*+]|\d+\.)[ \t]+(?:\[[ xX]\][ \t]+)?|[ \t]*>[ \t]?)/.exec(
          rest
        );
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

  return Math.min(start + i, end);
}
