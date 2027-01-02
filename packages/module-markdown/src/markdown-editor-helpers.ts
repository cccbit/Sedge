import { syntaxTree } from '@codemirror/language';
import type { EditorState } from '@codemirror/state';
import type { EditorView } from '@codemirror/view';
import {
  SLASH_GRID_COLS,
  formatRelativeDocTimestamp as formatMdTimestamp,
  navigateSlashMenuIndex,
  parseAlignBlock,
  readEditorCodeBlockPrefs as readMarkdownCodeBlockPrefs,
  type EditorCodeBlockPrefs as MarkdownCodeBlockPrefs,
  type MarkdownAlign,
} from '@sedge/editor-shared';
import { t } from '@sedge/i18n';

export {
  SLASH_GRID_COLS,
  formatMdTimestamp,
  navigateSlashMenuIndex,
  readMarkdownCodeBlockPrefs,
};
export type { MarkdownCodeBlockPrefs };

/**
 * 清理从 AI 回复复制进 Markdown 编辑器的多余空行：
 * - 完整保留围栏代码块（``` / ~~~）内部内容；
 * - 代码块外移除纯空白/零宽字符行，合并连续多余空行，并去掉列表项之间的多余空行。
 */
export function normalizeMarkdownPastedText(rawText: string): string {
  if (!rawText) return rawText;
  const lines = rawText.replace(/\r\n?/g, '\n').split('\n');
  const out: string[] = [];
  let inFence = false;
  let fenceChar = '';
  let fenceLen = 0;
  let prevWasBlank = true;

  const isListLine = (s: string) => /^\s*(?:[-*+]\s+|\d+\.\s+)/.test(s);

  for (let i = 0; i < lines.length; i += 1) {
    const line = lines[i]!;
    const trimmed = line.replace(/[\u00A0\u200B\uFEFF]/g, '').trim();
    const fenceMatch = /^(`{3,}|~{3,})/.exec(trimmed);
    if (!inFence && fenceMatch) {
      inFence = true;
      fenceChar = fenceMatch[1]![0] ?? '`';
      fenceLen = fenceMatch[1]!.length;
      out.push(line);
      prevWasBlank = false;
      continue;
    }
    if (inFence) {
      out.push(line);
      if (
        trimmed.length >= fenceLen &&
        trimmed.startsWith(fenceChar.repeat(fenceLen)) &&
        /^[`~]+$/.test(trimmed)
      ) {
        inFence = false;
      }
      continue;
    }
    if (trimmed.length === 0) {
      if (prevWasBlank) continue;
      const prevLine = out[out.length - 1] ?? '';
      let nextIdx = i + 1;
      while (
        nextIdx < lines.length &&
        lines[nextIdx]!.replace(/[\u00A0\u200B\uFEFF]/g, '').trim().length === 0
      ) {
        nextIdx += 1;
      }
      const nextLine = nextIdx < lines.length ? lines[nextIdx]! : '';
      if (!nextLine) continue;
      if (isListLine(prevLine) && isListLine(nextLine)) continue;
      out.push('');
      prevWasBlank = true;
      continue;
    }
    out.push(line.replace(/[\u200B\uFEFF]/g, ''));
    prevWasBlank = false;
  }

  while (out.length > 0 && out[out.length - 1] === '') {
    out.pop();
  }
  return out.join('\n');
}

/**
 * 智能包裹/反包裹选区：
 * 若选区本身已被 `before`/`after` 包裹（或在选区两侧紧邻），再次触发则自动剥离标记实现反切换。
 */
export function toggleWrapSelection(
  view: EditorView,
  before: string,
  after = before,
  fallback?: string
): void {
  if (view.state.readOnly) return;
  const doc = view.state.doc;
  const { from, to } = view.state.selection.main;
  const selected = doc.sliceString(from, to);

  // 1. 选区外侧紧邻包裹标记（如选中 **文本** 中的「文本」）
  const outerFrom = from - before.length;
  const outerTo = to + after.length;
  if (
    outerFrom >= 0 &&
    outerTo <= doc.length &&
    doc.sliceString(outerFrom, from) === before &&
    doc.sliceString(to, outerTo) === after
  ) {
    view.dispatch({
      changes: { from: outerFrom, to: outerTo, insert: selected },
      selection: { anchor: outerFrom, head: outerFrom + selected.length },
    });
    view.focus();
    return;
  }

  // 2. 选区自身首尾包含包裹标记（如选中了完整的 **文本**）
  if (
    selected.length >= before.length + after.length &&
    selected.startsWith(before) &&
    selected.endsWith(after)
  ) {
    const inner = selected.slice(before.length, selected.length - after.length);
    view.dispatch({
      changes: { from, to, insert: inner },
      selection: { anchor: from, head: from + inner.length },
    });
    view.focus();
    return;
  }

  const content = selected || fallback || t('markdown:snippets.defaultText');
  const insert = `${before}${content}${after}`;
  view.dispatch({
    changes: { from, to, insert },
    selection: { anchor: from + before.length, head: from + before.length + content.length },
  });
  view.focus();
}

export const wrapSelection = toggleWrapSelection;

/** 检测当前选区是否已被指定行内标记包裹（供精简选区工具栏高亮激活态） */
export function isSelectionWrappedWith(
  state: EditorState,
  before: string,
  after = before
): boolean {
  const { from, to } = state.selection.main;
  if (from === to) return false;
  const doc = state.doc;
  const selected = doc.sliceString(from, to);
  if (
    selected.length >= before.length + after.length &&
    selected.startsWith(before) &&
    selected.endsWith(after)
  ) {
    return true;
  }
  const outerFrom = from - before.length;
  const outerTo = to + after.length;
  return (
    outerFrom >= 0 &&
    outerTo <= doc.length &&
    doc.sliceString(outerFrom, from) === before &&
    doc.sliceString(to, outerTo) === after
  );
}

/** 列表回车自动续行，空列表项按回车自动退出列表 */
export function handleSmartListEnter(view: EditorView): boolean {
  if (view.composing || view.state.readOnly) return false;
  const sel = view.state.selection.main;
  if (!sel.empty) return false;
  const line = view.state.doc.lineAt(sel.from);
  if (sel.from !== line.to) return false;

  const taskMatch = /^(\s*)([-*+]\s+\[[ xX]\]\s+)(.*)$/.exec(line.text);
  if (taskMatch) {
    if (!taskMatch[3]!.trim()) {
      view.dispatch({
        changes: { from: line.from, to: line.to, insert: '' },
        selection: { anchor: line.from },
      });
    } else {
      const insert = `\n${taskMatch[1]}- [ ] `;
      view.dispatch({
        changes: { from: sel.from, insert },
        selection: { anchor: sel.from + insert.length },
      });
    }
    return true;
  }

  const bulletMatch = /^(\s*)([-*+]\s+)(.*)$/.exec(line.text);
  if (bulletMatch) {
    if (!bulletMatch[3]!.trim()) {
      view.dispatch({
        changes: { from: line.from, to: line.to, insert: '' },
        selection: { anchor: line.from },
      });
    } else {
      const insert = `\n${bulletMatch[1]}- `;
      view.dispatch({
        changes: { from: sel.from, insert },
        selection: { anchor: sel.from + insert.length },
      });
    }
    return true;
  }

  const orderedMatch = /^(\s*)(\d+)\.\s+(.*)$/.exec(line.text);
  if (orderedMatch) {
    if (!orderedMatch[3]!.trim()) {
      view.dispatch({
        changes: { from: line.from, to: line.to, insert: '' },
        selection: { anchor: line.from },
      });
    } else {
      const nextNum = Number(orderedMatch[2]) + 1;
      const insert = `\n${orderedMatch[1]}${nextNum}. `;
      view.dispatch({
        changes: { from: sel.from, insert },
        selection: { anchor: sel.from + insert.length },
      });
    }
    return true;
  }

  return false;
}

/** 剥离行首块级前缀（标题、列表、任务、引用）及对齐标签，返回纯正文 */
export function stripLineBlockWrapper(raw: string): {
  text: string;
  align: MarkdownAlign | null;
} {
  let text = raw;
  let align: MarkdownAlign | null = null;
  const parsedAlign = parseAlignBlock(text);
  if (parsedAlign) {
    align = parsedAlign.align;
    text = parsedAlign.inner;
  }
  text = text
    .replace(/^\s*#{1,6}\s+/, '')
    .replace(/^\s*[-*+]\s+\[[ xX]\]\s+/, '')
    .replace(/^\s*[-*+]\s+/, '')
    .replace(/^\s*\d+\.\s+/, '')
    .replace(/^\s*>\s?/, '');
  return { text, align };
}

/** 快捷键切换当前行标题级别（1~5 级，重复按则还原为普通段落） */
export function toggleHeadingLevel(view: EditorView, level: 1 | 2 | 3 | 4 | 5): boolean {
  if (view.state.readOnly) return false;
  const sel = view.state.selection.main;
  const line = view.state.doc.lineAt(sel.from);
  const currentMatch = /^(#{1,6})\s+/.exec(line.text);
  const prefix = `${'#'.repeat(level)} `;
  if (currentMatch && currentMatch[1]!.length === level) {
    view.dispatch({
      changes: { from: line.from, to: line.from + currentMatch[0].length, insert: '' },
    });
    return true;
  }
  const replaceEnd = currentMatch ? line.from + currentMatch[0].length : line.from;
  view.dispatch({
    changes: { from: line.from, to: replaceEnd, insert: prefix },
  });
  return true;
}

export interface SemanticBlockLineRange {
  readonly startLine: number;
  readonly endLine: number;
}

/**
 * 基于文档结构识别光标所在的完整语义块起止行号：
 * - 完整覆盖多行围栏代码块（``` / ~~~）、多行块级公式（$$ ... $$）、GFM 表格、引用块、列表与段落
 * - 避免右键「上移块 / 下移块」把多行块拆碎
 */
export function getSemanticBlockLineRange(
  state: EditorState,
  pos: number
): SemanticBlockLineRange {
  const doc = state.doc;
  const line = doc.lineAt(Math.max(0, Math.min(pos, doc.length)));

  let fenceChar: string | null = null;
  let fenceLen = 0;
  let fenceStartLine = 0;
  let mathStartLine = 0;

  for (let n = 1; n <= doc.lines; n += 1) {
    const t = doc.line(n).text.trim();
    const fenceMatch = /^(`{3,}|~{3,})/.exec(t);
    if (fenceMatch) {
      const marker = fenceMatch[1]!;
      if (!fenceChar) {
        fenceChar = marker[0]!;
        fenceLen = marker.length;
        fenceStartLine = n;
        mathStartLine = 0;
      } else if (
        marker[0] === fenceChar &&
        marker.length >= fenceLen &&
        t.length === marker.length
      ) {
        if (line.number >= fenceStartLine && line.number <= n) {
          return { startLine: fenceStartLine, endLine: n };
        }
        fenceChar = null;
        fenceLen = 0;
        fenceStartLine = 0;
      }
      continue;
    }
    if (fenceChar) continue;

    if (t === '$$') {
      if (!mathStartLine) {
        mathStartLine = n;
      } else {
        if (line.number >= mathStartLine && line.number <= n) {
          return { startLine: mathStartLine, endLine: n };
        }
        mathStartLine = 0;
      }
    }
  }
  if (fenceChar && line.number >= fenceStartLine) {
    return { startLine: fenceStartLine, endLine: doc.lines };
  }

  const tree = syntaxTree(state);
  let node = tree.resolveInner(line.from, 1);
  let topBlock: typeof node | null = null;
  while (node.parent) {
    if (node.parent.name === 'Document') {
      topBlock = node;
      break;
    }
    node = node.parent;
  }

  if (topBlock && topBlock.name !== 'Document') {
    const startLine = doc.lineAt(topBlock.from).number;
    const endPos = Math.max(topBlock.from, topBlock.to - 1);
    const endLine = doc.lineAt(endPos).number;
    if (line.number >= startLine && line.number <= endLine) {
      return { startLine, endLine };
    }
  }

  return { startLine: line.number, endLine: line.number };
}

/**
 * 整体上移或下移当前语义块（支持多行代码块、表格、引用块、列表与多行公式），并保持光标相对偏移。
 */
export function moveSemanticBlock(view: EditorView, direction: -1 | 1): boolean {
  if (view.state.readOnly) return false;
  const doc = view.state.doc;
  const sel = view.state.selection.main;
  const current = getSemanticBlockLineRange(view.state, sel.from);

  if (direction === -1) {
    if (current.startLine <= 1) return false;
    let probe = current.startLine - 1;
    while (probe > 1 && doc.line(probe).text.trim() === '') {
      probe -= 1;
    }
    const target =
      doc.line(probe).text.trim() === ''
        ? { startLine: current.startLine - 1, endLine: current.startLine - 1 }
        : getSemanticBlockLineRange(view.state, doc.line(probe).from);

    const targetFrom = doc.line(target.startLine).from;
    const targetTo = doc.line(target.endLine).to;
    const currentFrom = doc.line(current.startLine).from;
    const currentTo = doc.line(current.endLine).to;
    const gap = doc.sliceString(targetTo, currentFrom);
    const targetText = doc.sliceString(targetFrom, targetTo);
    const currentText = doc.sliceString(currentFrom, currentTo);
    const cursorOffset = sel.from - currentFrom;

    view.dispatch({
      changes: {
        from: targetFrom,
        to: currentTo,
        insert: `${currentText}${gap}${targetText}`,
      },
      selection: { anchor: targetFrom + cursorOffset },
    });
    return true;
  }

  if (current.endLine >= doc.lines) return false;
  let probe = current.endLine + 1;
  while (probe < doc.lines && doc.line(probe).text.trim() === '') {
    probe += 1;
  }
  const target =
    doc.line(probe).text.trim() === ''
      ? { startLine: current.endLine + 1, endLine: current.endLine + 1 }
      : getSemanticBlockLineRange(view.state, doc.line(probe).from);

  const currentFrom = doc.line(current.startLine).from;
  const currentTo = doc.line(current.endLine).to;
  const targetFrom = doc.line(target.startLine).from;
  const targetTo = doc.line(target.endLine).to;
  const gap = doc.sliceString(currentTo, targetFrom);
  const currentText = doc.sliceString(currentFrom, currentTo);
  const targetText = doc.sliceString(targetFrom, targetTo);
  const cursorOffset = sel.from - currentFrom;

  view.dispatch({
    changes: {
      from: currentFrom,
      to: targetTo,
      insert: `${targetText}${gap}${currentText}`,
    },
    selection: { anchor: currentFrom + targetText.length + gap.length + cursorOffset },
  });
  return true;
}
