import React, {
  forwardRef,
  useCallback,
  useEffect,
  useImperativeHandle,
  useLayoutEffect,
  useRef,
} from 'react';
import {
  resolveTextStyleSegments,
  type InlineStyleAttr,
  type ResolvedInlineStyle,
} from './rich-text';
import type { CanvasTextStyleRun } from './types';

export interface ParsedCanvasLine {
  readonly kind: 'plain' | 'ordered' | 'unordered';
  readonly indent: string;
  readonly prefix: string;
  readonly content: string;
  readonly orderedNum?: number;
  readonly bullet?: string;
}

export interface LineOffsetPoint {
  readonly line: number;
  readonly offset: number;
}

export interface CanvasRichTextEditorHandle {
  focus: () => void;
  hasSelection: () => boolean;
  getSelectedText: () => string;
  deleteSelection: () => void;
  insertText: (text: string) => void;
  selectAll: () => void;
  measureContentHeight: () => number;
}

export interface CanvasRichTextSelection {
  readonly start: number;
  readonly end: number;
  readonly startLine: number;
  readonly endLine: number;
}

export interface CanvasRichTextEditorProps {
  readonly value: string;
  readonly baseInlineStyle?: ResolvedInlineStyle;
  readonly inlineStyles?: readonly CanvasTextStyleRun[];
  readonly textBackgroundColor?: string;
  readonly selectAllOnFocus?: boolean;
  readonly style?: React.CSSProperties;
  readonly className?: string;
  readonly onChange: (nextValue: string) => void;
  readonly onSelectionChange?: (selection: CanvasRichTextSelection) => void;
  readonly onToggleInlineStyle?: (attr: InlineStyleAttr) => void;
  readonly onBlur?: () => void;
  readonly onCancel?: () => void;
  readonly onCommit?: () => void;
  readonly onMouseDown?: (e: React.MouseEvent<HTMLDivElement>) => void;
  readonly onContextMenu?: (e: React.MouseEvent<HTMLDivElement>, hasSelection: boolean) => void;
}

/** 解析单行文本，拆出有序/无序列表前缀与正文 */
export function parseCanvasTextLine(rawLine: string): ParsedCanvasLine {
  const ordMatch = rawLine.match(/^(\s*)(\d+)\.\s(.*)$/);
  if (ordMatch) {
    const indent = ordMatch[1] ?? '';
    const numStr = ordMatch[2] ?? '1';
    const content = ordMatch[3] ?? '';
    return {
      kind: 'ordered',
      indent,
      prefix: `${indent}${numStr}. `,
      content,
      orderedNum: Number(numStr),
    };
  }
  const unordMatch = rawLine.match(/^(\s*)([•\-*])\s(.*)$/);
  if (unordMatch) {
    const indent = unordMatch[1] ?? '';
    const bullet = unordMatch[2] ?? '•';
    const content = unordMatch[3] ?? '';
    return {
      kind: 'unordered',
      indent,
      prefix: `${indent}${bullet} `,
      content,
      bullet,
    };
  }
  return {
    kind: 'plain',
    indent: '',
    prefix: '',
    content: rawLine,
  };
}

export function parseCanvasTextLines(raw: string): ParsedCanvasLine[] {
  return raw.split('\n').map(parseCanvasTextLine);
}

export function serializeCanvasTextLines(lines: readonly ParsedCanvasLine[]): string {
  return lines.map((l) => `${l.prefix}${l.content}`).join('\n');
}

/** 将指定行之后的连续同级有序列表项顺延重排 */
export function renumberOrderedLines(
  lines: ParsedCanvasLine[],
  startLineIdx: number,
  firstNum: number
): ParsedCanvasLine[] {
  const next = lines.slice();
  let cur = firstNum;
  for (let i = startLineIdx; i < next.length; i += 1) {
    const line = next[i]!;
    if (line.kind !== 'ordered') break;
    next[i] = {
      ...line,
      prefix: `${line.indent}${cur}. `,
      orderedNum: cur,
    };
    cur += 1;
  }
  return next;
}

/** 删除指定行坐标范围内的正文，并顺延重排受影响的有序列表 */
export function deleteLineRange(
  lines: ParsedCanvasLine[],
  start: LineOffsetPoint,
  end: LineOffsetPoint
): { lines: ParsedCanvasLine[]; caret: LineOffsetPoint } {
  const sLine = Math.max(0, Math.min(lines.length - 1, start.line));
  const eLine = Math.max(sLine, Math.min(lines.length - 1, end.line));
  const first = lines[sLine]!;
  const last = lines[eLine]!;
  const sOff = Math.max(0, Math.min(first.content.length, start.offset));
  const eOff = Math.max(0, Math.min(last.content.length, end.offset));

  if (sLine === eLine) {
    const mergedContent = first.content.slice(0, sOff) + first.content.slice(eOff);
    const nextLines = lines.slice();
    nextLines[sLine] = { ...first, content: mergedContent };
    return { lines: nextLines, caret: { line: sLine, offset: sOff } };
  }

  const mergedContent = first.content.slice(0, sOff) + last.content.slice(eOff);
  let nextLines = [
    ...lines.slice(0, sLine),
    { ...first, content: mergedContent },
    ...lines.slice(eLine + 1),
  ];

  // 若删除跨越了有序列表行，顺延重排后续连续有序列表
  const hadOrderedInRemoved = lines
    .slice(sLine + 1, eLine + 1)
    .some((l) => l.kind === 'ordered');
  if (hadOrderedInRemoved || first.kind === 'ordered') {
    const nextStartNum = first.kind === 'ordered' ? (first.orderedNum ?? 1) + 1 : 1;
    nextLines = renumberOrderedLines(nextLines, sLine + 1, nextStartNum);
  }

  return { lines: nextLines, caret: { line: sLine, offset: sOff } };
}

/** 在指定行坐标范围插入纯文本（支持多行） */
export function insertTextAtLineRange(
  lines: ParsedCanvasLine[],
  start: LineOffsetPoint,
  end: LineOffsetPoint,
  rawInsert: string
): { lines: ParsedCanvasLine[]; caret: LineOffsetPoint } {
  const { lines: baseLines, caret } = deleteLineRange(lines, start, end);
  const normalized = rawInsert.replace(/\r\n?/g, '\n');
  const parts = normalized.split('\n');
  const curLine = baseLines[caret.line]!;
  const before = curLine.content.slice(0, caret.offset);
  const after = curLine.content.slice(caret.offset);

  if (parts.length === 1) {
    const inserted = parts[0] ?? '';
    const nextContent = before + inserted + after;
    const nextLines = baseLines.slice();
    if (curLine.kind === 'plain') {
      const reparsed = parseCanvasTextLine(nextContent);
      nextLines[caret.line] = reparsed;
      const newOffset = Math.max(
        0,
        caret.offset + inserted.length - reparsed.prefix.length
      );
      return { lines: nextLines, caret: { line: caret.line, offset: newOffset } };
    }
    nextLines[caret.line] = { ...curLine, content: nextContent };
    return {
      lines: nextLines,
      caret: { line: caret.line, offset: caret.offset + inserted.length },
    };
  }

  const firstPart = parts[0] ?? '';
  const middleParts = parts.slice(1, -1);
  const lastPart = parts[parts.length - 1] ?? '';

  const updatedFirst: ParsedCanvasLine =
    curLine.kind === 'plain'
      ? parseCanvasTextLine(before + firstPart)
      : { ...curLine, content: before + firstPart };

  const parsedMiddle = middleParts.map(parseCanvasTextLine);
  const parsedLastBase = parseCanvasTextLine(lastPart + after);
  const lastCaretOffset = Math.max(0, lastPart.length - parsedLastBase.prefix.length);

  const nextLines = [
    ...baseLines.slice(0, caret.line),
    updatedFirst,
    ...parsedMiddle,
    parsedLastBase,
    ...baseLines.slice(caret.line + 1),
  ];

  return {
    lines: nextLines,
    caret: {
      line: caret.line + parts.length - 1,
      offset: lastCaretOffset,
    },
  };
}

/** 处理 Enter 键（自动续编或退出有序/无序列表） */
export function applyEnterKey(
  lines: ParsedCanvasLine[],
  start: LineOffsetPoint,
  end: LineOffsetPoint,
  plainNewline = false
): { lines: ParsedCanvasLine[]; caret: LineOffsetPoint } {
  const isCollapsed = start.line === end.line && start.offset === end.offset;
  const { lines: baseLines, caret } = isCollapsed
    ? { lines: lines.slice(), caret: start }
    : deleteLineRange(lines, start, end);

  const cur = baseLines[caret.line]!;
  const before = cur.content.slice(0, caret.offset);
  const after = cur.content.slice(caret.offset);

  if (!plainNewline && cur.kind === 'ordered') {
    const curNum = cur.orderedNum ?? 1;
    if (isCollapsed && !cur.content.trim()) {
      // 空有序列表项按 Enter：退出列表并顺延重排后续项
      let nextLines = baseLines.slice();
      nextLines[caret.line] = {
        kind: 'plain',
        indent: '',
        prefix: '',
        content: '',
      };
      nextLines = renumberOrderedLines(nextLines, caret.line + 1, curNum);
      return { lines: nextLines, caret: { line: caret.line, offset: 0 } };
    }
    const newLine: ParsedCanvasLine = {
      kind: 'ordered',
      indent: cur.indent,
      prefix: `${cur.indent}${curNum + 1}. `,
      content: after,
      orderedNum: curNum + 1,
    };
    let nextLines = [
      ...baseLines.slice(0, caret.line),
      { ...cur, content: before },
      newLine,
      ...baseLines.slice(caret.line + 1),
    ];
    nextLines = renumberOrderedLines(nextLines, caret.line + 2, curNum + 2);
    return { lines: nextLines, caret: { line: caret.line + 1, offset: 0 } };
  }

  if (!plainNewline && cur.kind === 'unordered') {
    const bullet = cur.bullet ?? '•';
    if (isCollapsed && !cur.content.trim()) {
      // 空无序列表项按 Enter：退出列表
      const nextLines = baseLines.slice();
      nextLines[caret.line] = {
        kind: 'plain',
        indent: '',
        prefix: '',
        content: '',
      };
      return { lines: nextLines, caret: { line: caret.line, offset: 0 } };
    }
    const newLine: ParsedCanvasLine = {
      kind: 'unordered',
      indent: cur.indent,
      prefix: `${cur.indent}${bullet} `,
      content: after,
      bullet,
    };
    const nextLines = [
      ...baseLines.slice(0, caret.line),
      { ...cur, content: before },
      newLine,
      ...baseLines.slice(caret.line + 1),
    ];
    return { lines: nextLines, caret: { line: caret.line + 1, offset: 0 } };
  }

  const nextLines = [
    ...baseLines.slice(0, caret.line),
    { ...cur, content: before },
    { kind: 'plain' as const, indent: '', prefix: '', content: after },
    ...baseLines.slice(caret.line + 1),
  ];
  return { lines: nextLines, caret: { line: caret.line + 1, offset: 0 } };
}

/** 处理 Backspace 键：行首整组移除列表前缀，跨行/行首合并 */
export function applyBackspaceKey(
  lines: ParsedCanvasLine[],
  start: LineOffsetPoint,
  end: LineOffsetPoint
): { lines: ParsedCanvasLine[]; caret: LineOffsetPoint } | null {
  const isCollapsed = start.line === end.line && start.offset === end.offset;
  if (!isCollapsed) {
    return deleteLineRange(lines, start, end);
  }
  const cur = lines[start.line];
  if (!cur) return null;
  if (start.offset > 0) return null;

  if (cur.kind === 'ordered' || cur.kind === 'unordered') {
    let nextLines = lines.slice();
    nextLines[start.line] = {
      kind: 'plain',
      indent: '',
      prefix: '',
      content: cur.content,
    };
    if (cur.kind === 'ordered') {
      nextLines = renumberOrderedLines(nextLines, start.line + 1, cur.orderedNum ?? 1);
    }
    return { lines: nextLines, caret: { line: start.line, offset: 0 } };
  }

  if (start.line > 0) {
    const prev = lines[start.line - 1]!;
    const mergeOffset = prev.content.length;
    const nextLines = [
      ...lines.slice(0, start.line - 1),
      { ...prev, content: prev.content + cur.content },
      ...lines.slice(start.line + 1),
    ];
    return { lines: nextLines, caret: { line: start.line - 1, offset: mergeOffset } };
  }

  return null;
}

/** 处理 Delete 键：行尾合并下一行并重排有序列表 */
export function applyDeleteKey(
  lines: ParsedCanvasLine[],
  start: LineOffsetPoint,
  end: LineOffsetPoint
): { lines: ParsedCanvasLine[]; caret: LineOffsetPoint } | null {
  const isCollapsed = start.line === end.line && start.offset === end.offset;
  if (!isCollapsed) {
    return deleteLineRange(lines, start, end);
  }
  const cur = lines[start.line];
  if (!cur) return null;
  if (start.offset < cur.content.length) return null;
  if (start.line >= lines.length - 1) return null;

  const nextLine = lines[start.line + 1]!;
  let nextLines = [
    ...lines.slice(0, start.line),
    { ...cur, content: cur.content + nextLine.content },
    ...lines.slice(start.line + 2),
  ];
  if (nextLine.kind === 'ordered') {
    const nextNum = cur.kind === 'ordered' ? (cur.orderedNum ?? 1) + 1 : nextLine.orderedNum ?? 1;
    nextLines = renumberOrderedLines(nextLines, start.line + 1, nextNum);
  }
  return { lines: nextLines, caret: { line: start.line, offset: cur.content.length } };
}

/** 从 DOM 行节点提取正文文本（忽略用于撑开空行的占位 <br>） */
function extractLineNodeText(lineEl: Node): string {
  if (lineEl.nodeType === Node.TEXT_NODE) {
    return (lineEl.nodeValue ?? '').replace(/\u00A0/g, ' ');
  }
  let text = '';
  const children = lineEl.childNodes;
  for (let i = 0; i < children.length; i += 1) {
    const child = children[i]!;
    if (child.nodeType === Node.TEXT_NODE) {
      text += (child.nodeValue ?? '').replace(/\u00A0/g, ' ');
    } else if (child.nodeType === Node.ELEMENT_NODE) {
      const tag = (child as HTMLElement).tagName;
      if (tag === 'BR') {
        // 单个/末尾占位 BR 不产生字符
        if (i < children.length - 1) {
          text += '\n';
        }
      } else {
        text += extractLineNodeText(child);
      }
    }
  }
  return text;
}

/** 将 DOM 内容读取为 ParsedCanvasLine[]，并标记结构是否需要规范化 */
function readLinesFromDom(root: HTMLDivElement): {
  lines: ParsedCanvasLine[];
  needsNormalize: boolean;
} {
  const result: ParsedCanvasLine[] = [];
  let needsNormalize = false;

  if (root.childNodes.length === 0) {
    return {
      lines: [{ kind: 'plain', indent: '', prefix: '', content: '' }],
      needsNormalize: true,
    };
  }

  for (let i = 0; i < root.childNodes.length; i += 1) {
    const node = root.childNodes[i]!;
    if (node.nodeType === Node.ELEMENT_NODE && (node as HTMLElement).tagName === 'DIV') {
      const div = node as HTMLDivElement;
      const prefixAttr = div.getAttribute('data-list-prefix') ?? '';
      const rawContent = extractLineNodeText(div);
      if (div.getAttribute('data-canvas-line') !== 'true') {
        needsNormalize = true;
      }
      if (rawContent.includes('\n')) {
        needsNormalize = true;
        const subLines = rawContent.split('\n');
        subLines.forEach((sub, idx) => {
          result.push(parseCanvasTextLine(idx === 0 ? `${prefixAttr}${sub}` : sub));
        });
      } else if (prefixAttr) {
        result.push(parseCanvasTextLine(`${prefixAttr}${rawContent}`));
      } else {
        const parsed = parseCanvasTextLine(rawContent);
        if (parsed.prefix) {
          needsNormalize = true;
        }
        result.push(parsed);
      }
    } else if (node.nodeType === Node.TEXT_NODE) {
      needsNormalize = true;
      const raw = (node.nodeValue ?? '').replace(/\u00A0/g, ' ');
      raw.split('\n').forEach((sub) => result.push(parseCanvasTextLine(sub)));
    } else if (node.nodeType === Node.ELEMENT_NODE) {
      needsNormalize = true;
      const tag = (node as HTMLElement).tagName;
      if (tag === 'BR') {
        result.push({ kind: 'plain', indent: '', prefix: '', content: '' });
      } else {
        const raw = extractLineNodeText(node);
        raw.split('\n').forEach((sub) => result.push(parseCanvasTextLine(sub)));
      }
    }
  }

  if (result.length === 0) {
    result.push({ kind: 'plain', indent: '', prefix: '', content: '' });
    needsNormalize = true;
  }

  return { lines: result, needsNormalize };
}

/** 将行坐标转换为整段 el.text 中的字符索引 */
function linePointToGlobalOffset(lines: readonly ParsedCanvasLine[], pt: LineOffsetPoint): number {
  const safeLine = Math.max(0, Math.min(lines.length - 1, pt.line));
  let acc = 0;
  for (let i = 0; i < safeLine; i += 1) {
    acc += lines[i]!.prefix.length + lines[i]!.content.length + 1;
  }
  const cur = lines[safeLine]!;
  const safeOff = Math.max(0, Math.min(cur.content.length, pt.offset));
  return acc + cur.prefix.length + safeOff;
}

const DEFAULT_BASE_INLINE_STYLE: ResolvedInlineStyle = {
  bold: false,
  italic: false,
  underline: false,
  strikethrough: false,
};

/** 将 ParsedCanvasLine[] 与局部行内样式渲染到 contentEditable 根容器（前缀通过 data-list-prefix + ::before 显示，完全不可选中） */
function renderLinesToDom(
  root: HTMLDivElement,
  lines: readonly ParsedCanvasLine[],
  baseStyle: ResolvedInlineStyle = DEFAULT_BASE_INLINE_STYLE,
  inlineStyles?: readonly CanvasTextStyleRun[],
  textBackgroundColor?: string
): void {
  const frag = document.createDocumentFragment();
  const safeLines =
    lines.length > 0
      ? lines
      : [{ kind: 'plain' as const, indent: '', prefix: '', content: '' }];

  const fullText = serializeCanvasTextLines(safeLines);
  const segments = resolveTextStyleSegments(fullText.length, baseStyle, inlineStyles);
  const hasBg = Boolean(textBackgroundColor && textBackgroundColor !== 'transparent');

  let lineGlobalStart = 0;
  for (let i = 0; i < safeLines.length; i += 1) {
    const line = safeLines[i]!;
    const div = document.createElement('div');
    div.setAttribute('data-canvas-line', 'true');
    if (line.prefix) {
      div.setAttribute('data-list-prefix', line.prefix);
    }

    const contentGlobalStart = lineGlobalStart + line.prefix.length;
    const contentGlobalEnd = contentGlobalStart + line.content.length;

    if (line.content.length > 0) {
      for (const seg of segments) {
        if (seg.end <= contentGlobalStart || seg.start >= contentGlobalEnd) continue;
        const s = Math.max(seg.start, contentGlobalStart);
        const e = Math.min(seg.end, contentGlobalEnd);
        if (s >= e) continue;
        const sliceText = line.content.slice(s - contentGlobalStart, e - contentGlobalStart);
        const hasAnyStyle =
          seg.bold || seg.italic || seg.underline || seg.strikethrough || hasBg;
        if (!hasAnyStyle) {
          div.appendChild(document.createTextNode(sliceText));
        } else {
          const span = document.createElement('span');
          span.setAttribute('data-rt-seg', 'true');
          if (seg.bold) span.style.fontWeight = 'bold';
          if (seg.italic) span.style.fontStyle = 'italic';
          const decos: string[] = [];
          if (seg.underline) decos.push('underline');
          if (seg.strikethrough) decos.push('line-through');
          if (decos.length > 0) span.style.textDecoration = decos.join(' ');
          if (hasBg && textBackgroundColor) {
            span.style.backgroundColor = textBackgroundColor;
            span.style.borderRadius = '3px';
            span.style.padding = '0 1px';
            span.style.boxDecorationBreak = 'clone';
          }
          span.appendChild(document.createTextNode(sliceText));
          div.appendChild(span);
        }
      }
    } else {
      div.appendChild(document.createElement('br'));
    }

    frag.appendChild(div);
    lineGlobalStart = contentGlobalEnd + 1;
  }
  root.replaceChildren(frag);
}

/** 计算节点内某个 DOM 点对应的字符偏移（相对于该行 div） */
function getOffsetWithinLine(lineDiv: HTMLElement, targetNode: Node, targetOffset: number): number {
  if (targetNode === lineDiv) {
    let acc = 0;
    const limit = Math.min(targetOffset, lineDiv.childNodes.length);
    for (let i = 0; i < limit; i += 1) {
      acc += extractLineNodeText(lineDiv.childNodes[i]!).length;
    }
    return acc;
  }
  try {
    const range = document.createRange();
    range.setStart(lineDiv, 0);
    range.setEnd(targetNode, targetOffset);
    return range.toString().length;
  } catch {
    return extractLineNodeText(lineDiv).length;
  }
}

/** 查找 DOM 节点所属的直接行 div 索引 */
function findLineIndexForNode(root: HTMLDivElement, node: Node, offset: number): LineOffsetPoint {
  const lineDivs = Array.from(root.children) as HTMLElement[];
  if (lineDivs.length === 0) return { line: 0, offset: 0 };

  if (node === root) {
    if (offset <= 0) return { line: 0, offset: 0 };
    if (offset >= lineDivs.length) {
      const lastIdx = lineDivs.length - 1;
      return { line: lastIdx, offset: extractLineNodeText(lineDivs[lastIdx]!).length };
    }
    return { line: offset, offset: 0 };
  }

  let cur: Node | null = node;
  while (cur && cur.parentNode !== root) {
    cur = cur.parentNode;
  }
  if (cur) {
    const idx = lineDivs.indexOf(cur as HTMLElement);
    if (idx !== -1) {
      return {
        line: idx,
        offset: getOffsetWithinLine(lineDivs[idx]!, node, offset),
      };
    }
  }
  return { line: 0, offset: 0 };
}

/** 获取编辑器当前的规范化选区（行号 + 正文内偏移） */
function getEditorSelection(
  root: HTMLDivElement
): { start: LineOffsetPoint; end: LineOffsetPoint } | null {
  const sel = window.getSelection();
  if (!sel || sel.rangeCount === 0) return null;
  const range = sel.getRangeAt(0);
  if (!root.contains(range.startContainer) || !root.contains(range.endContainer)) {
    return null;
  }
  const start = findLineIndexForNode(root, range.startContainer, range.startOffset);
  const end = findLineIndexForNode(root, range.endContainer, range.endOffset);
  if (start.line > end.line || (start.line === end.line && start.offset > end.offset)) {
    return { start: end, end: start };
  }
  return { start, end };
}

/** 将行坐标定位回 DOM 节点与偏移 */
function resolveDomPoint(
  root: HTMLDivElement,
  point: LineOffsetPoint
): { node: Node; offset: number } {
  const lineDivs = Array.from(root.children) as HTMLElement[];
  if (lineDivs.length === 0) return { node: root, offset: 0 };
  const lineIdx = Math.max(0, Math.min(lineDivs.length - 1, point.line));
  const lineDiv = lineDivs[lineIdx]!;

  let remaining = Math.max(0, point.offset);
  const walker = document.createTreeWalker(lineDiv, NodeFilter.SHOW_TEXT);
  let lastText: Text | null = null;
  while (walker.nextNode()) {
    const textNode = walker.currentNode as Text;
    lastText = textNode;
    const len = textNode.nodeValue?.length ?? 0;
    if (remaining <= len) {
      return { node: textNode, offset: remaining };
    }
    remaining -= len;
  }
  if (lastText) {
    return { node: lastText, offset: lastText.nodeValue?.length ?? 0 };
  }
  return { node: lineDiv, offset: 0 };
}

function setEditorSelection(
  root: HTMLDivElement,
  start: LineOffsetPoint,
  end: LineOffsetPoint = start
): void {
  const sel = window.getSelection();
  if (!sel) return;
  const startDom = resolveDomPoint(root, start);
  const endDom = resolveDomPoint(root, end);
  const range = document.createRange();
  range.setStart(startDom.node, startDom.offset);
  range.setEnd(endDom.node, endDom.offset);
  sel.removeAllRanges();
  sel.addRange(range);
}

export const CanvasRichTextEditor = forwardRef<CanvasRichTextEditorHandle, CanvasRichTextEditorProps>(
  function CanvasRichTextEditor(
    {
      value,
      baseInlineStyle = DEFAULT_BASE_INLINE_STYLE,
      inlineStyles,
      textBackgroundColor,
      selectAllOnFocus,
      style,
      className,
      onChange,
      onSelectionChange,
      onToggleInlineStyle,
      onBlur,
      onCancel,
      onCommit,
      onMouseDown,
      onContextMenu,
    },
    ref
  ) {
    const rootRef = useRef<HTMLDivElement | null>(null);
    const lastEmittedValueRef = useRef<string | null>(null);
    const lastStyleSigRef = useRef<string>('');
    const isComposingRef = useRef(false);
    const lastSelectionRef = useRef<{ start: LineOffsetPoint; end: LineOffsetPoint }>({
      start: { line: 0, offset: 0 },
      end: { line: 0, offset: 0 },
    });

    const styleSig = JSON.stringify({
      b: baseInlineStyle,
      r: inlineStyles ?? null,
      bg: textBackgroundColor ?? null,
    });
    const baseStyleRef = useRef(baseInlineStyle);
    const inlineStylesRef = useRef(inlineStyles);
    const textBgRef = useRef(textBackgroundColor);
    baseStyleRef.current = baseInlineStyle;
    inlineStylesRef.current = inlineStyles;
    textBgRef.current = textBackgroundColor;

    const emitSelection = useCallback(
      (
        sel: { start: LineOffsetPoint; end: LineOffsetPoint } | null,
        linesOverride?: readonly ParsedCanvasLine[]
      ) => {
        if (!sel) return;
        lastSelectionRef.current = sel;
        const root = rootRef.current;
        const lines = linesOverride ?? (root ? readLinesFromDom(root).lines : parseCanvasTextLines(value));
        const globalStart = linePointToGlobalOffset(lines, sel.start);
        const globalEnd = linePointToGlobalOffset(lines, sel.end);
        onSelectionChange?.({
          start: globalStart,
          end: globalEnd,
          startLine: sel.start.line,
          endLine: sel.end.line,
        });
      },
      [onSelectionChange, value]
    );

    const applyLinesAndSelection = useCallback(
      (
        nextLines: ParsedCanvasLine[],
        caretStart: LineOffsetPoint,
        caretEnd: LineOffsetPoint = caretStart
      ) => {
        const root = rootRef.current;
        if (!root) return;
        renderLinesToDom(
          root,
          nextLines,
          baseStyleRef.current,
          inlineStylesRef.current,
          textBgRef.current
        );
        setEditorSelection(root, caretStart, caretEnd);
        emitSelection({ start: caretStart, end: caretEnd }, nextLines);
        const nextVal = serializeCanvasTextLines(nextLines);
        lastEmittedValueRef.current = nextVal;
        onChange(nextVal);
      },
      [emitSelection, onChange]
    );

    // 首次挂载：渲染 DOM 并聚焦设置初始光标/选区
    useLayoutEffect(() => {
      const root = rootRef.current;
      if (!root) return;
      const lines = parseCanvasTextLines(value);
      renderLinesToDom(root, lines, baseInlineStyle, inlineStyles, textBackgroundColor);
      lastEmittedValueRef.current = value;
      lastStyleSigRef.current = styleSig;
      root.focus();
      const lastLineIdx = Math.max(0, lines.length - 1);
      const lastLineLen = lines[lastLineIdx]?.content.length ?? 0;
      if (selectAllOnFocus) {
        const start = { line: 0, offset: 0 };
        const end = { line: lastLineIdx, offset: lastLineLen };
        setEditorSelection(root, start, end);
        emitSelection({ start, end }, lines);
      } else {
        const end = { line: lastLineIdx, offset: lastLineLen };
        setEditorSelection(root, end, end);
        emitSelection({ start: end, end }, lines);
      }
      // 仅在首次挂载时初始化焦点和默认选区
      // eslint-disable-next-line react-hooks/exhaustive-deps
    }, []);

    // 外部 value 或局部样式变更（例如工具栏切换列表或加粗/斜体/下划线/删除线）：同步 DOM 并保持选区
    useLayoutEffect(() => {
      const root = rootRef.current;
      if (!root) return;
      if (lastEmittedValueRef.current === value && lastStyleSigRef.current === styleSig) return;
      const prevSel = getEditorSelection(root) ?? lastSelectionRef.current;
      const lines = parseCanvasTextLines(value);
      renderLinesToDom(root, lines, baseInlineStyle, inlineStyles, textBackgroundColor);
      lastEmittedValueRef.current = value;
      lastStyleSigRef.current = styleSig;

      if (document.activeElement === root) {
        const clampPoint = (pt: LineOffsetPoint): LineOffsetPoint => {
          const line = Math.max(0, Math.min(lines.length - 1, pt.line));
          const offset = Math.max(0, Math.min(lines[line]!.content.length, pt.offset));
          return { line, offset };
        };
        const nextStart = clampPoint(prevSel.start);
        const nextEnd = clampPoint(prevSel.end);
        setEditorSelection(root, nextStart, nextEnd);
        emitSelection({ start: nextStart, end: nextEnd }, lines);
      }
    }, [value, styleSig, baseInlineStyle, inlineStyles, textBackgroundColor, emitSelection]);

    // 监听全局 selectionchange，实时同步选区给工具栏
    useEffect(() => {
      const onSelectionChangeDom = () => {
        const root = rootRef.current;
        if (!root || document.activeElement !== root) return;
        const sel = getEditorSelection(root);
        if (sel) emitSelection(sel);
      };
      document.addEventListener('selectionchange', onSelectionChangeDom);
      return () => document.removeEventListener('selectionchange', onSelectionChangeDom);
    }, [emitSelection]);

    useImperativeHandle(
      ref,
      () => ({
        focus: () => {
          rootRef.current?.focus();
        },
        hasSelection: () => {
          const root = rootRef.current;
          if (!root) return false;
          const sel = getEditorSelection(root);
          if (!sel) return false;
          return sel.start.line !== sel.end.line || sel.start.offset !== sel.end.offset;
        },
        getSelectedText: () => {
          const sel = window.getSelection();
          return sel ? sel.toString() : '';
        },
        deleteSelection: () => {
          const root = rootRef.current;
          if (!root) return;
          const sel = getEditorSelection(root) ?? lastSelectionRef.current;
          if (sel.start.line === sel.end.line && sel.start.offset === sel.end.offset) return;
          const { lines } = readLinesFromDom(root);
          const next = deleteLineRange(lines, sel.start, sel.end);
          applyLinesAndSelection(next.lines, next.caret);
        },
        insertText: (text: string) => {
          const root = rootRef.current;
          if (!root) return;
          const sel = getEditorSelection(root) ?? lastSelectionRef.current;
          const { lines } = readLinesFromDom(root);
          const next = insertTextAtLineRange(lines, sel.start, sel.end, text);
          applyLinesAndSelection(next.lines, next.caret);
        },
        selectAll: () => {
          const root = rootRef.current;
          if (!root) return;
          root.focus();
          const { lines } = readLinesFromDom(root);
          const lastIdx = Math.max(0, lines.length - 1);
          const end = { line: lastIdx, offset: lines[lastIdx]?.content.length ?? 0 };
          setEditorSelection(root, { line: 0, offset: 0 }, end);
          emitSelection({ start: { line: 0, offset: 0 }, end }, lines);
        },
        measureContentHeight: () => {
          const root = rootRef.current;
          if (!root) return 0;
          const cs = window.getComputedStyle(root);
          const padY = (parseFloat(cs.paddingTop) || 0) + (parseFloat(cs.paddingBottom) || 0);
          let linesH = 0;
          for (let i = 0; i < root.children.length; i += 1) {
            linesH += (root.children[i] as HTMLElement).offsetHeight;
          }
          return Math.ceil(padY + linesH);
        },
      }),
      [applyLinesAndSelection, emitSelection]
    );

    const handleInput = () => {
      const root = rootRef.current;
      if (!root) return;
      const { lines, needsNormalize } = readLinesFromDom(root);
      const nextVal = serializeCanvasTextLines(lines);

      if (!isComposingRef.current && needsNormalize) {
        const sel = getEditorSelection(root);
        // 计算规范化后的新光标位置（如果普通行刚输入了 "1. " / "• " 被提升为前缀，光标移到正文开头）
        let caret = sel?.start ?? { line: 0, offset: 0 };
        const clampedLine = Math.max(0, Math.min(lines.length - 1, caret.line));
        const targetLine = lines[clampedLine]!;
        const lineDiv = root.children[clampedLine] as HTMLElement | undefined;
        const hadPrefixBefore = Boolean(lineDiv?.getAttribute('data-list-prefix'));
        if (!hadPrefixBefore && targetLine.prefix) {
          caret = {
            line: clampedLine,
            offset: Math.max(0, caret.offset - targetLine.prefix.length),
          };
        } else {
          caret = {
            line: clampedLine,
            offset: Math.max(0, Math.min(targetLine.content.length, caret.offset)),
          };
        }
        renderLinesToDom(
          root,
          lines,
          baseStyleRef.current,
          inlineStylesRef.current,
          textBgRef.current
        );
        setEditorSelection(root, caret, caret);
        emitSelection({ start: caret, end: caret }, lines);
      } else {
        const sel = getEditorSelection(root);
        if (sel) emitSelection(sel, lines);
      }

      lastEmittedValueRef.current = nextVal;
      onChange(nextVal);
    };

    const handleKeyDown = (e: React.KeyboardEvent<HTMLDivElement>) => {
      if (e.key === 'Escape' && !e.nativeEvent.isComposing && !isComposingRef.current) {
        e.preventDefault();
        onCancel?.();
        return;
      }
      if ((e.metaKey || e.ctrlKey) && e.key === 'Enter') {
        e.preventDefault();
        onCommit?.();
        return;
      }
      if (e.nativeEvent.isComposing || isComposingRef.current) return;

      // 快捷键：Ctrl/Cmd + B / I / U 切换加粗/斜体/下划线
      if ((e.metaKey || e.ctrlKey) && !e.altKey && !e.shiftKey) {
        const lower = e.key.toLowerCase();
        if (lower === 'b') {
          e.preventDefault();
          onToggleInlineStyle?.('bold');
          return;
        }
        if (lower === 'i') {
          e.preventDefault();
          onToggleInlineStyle?.('italic');
          return;
        }
        if (lower === 'u') {
          e.preventDefault();
          onToggleInlineStyle?.('underline');
          return;
        }
      }

      const root = rootRef.current;
      if (!root) return;

      if (e.key === 'Enter' && !e.metaKey && !e.ctrlKey && !e.altKey) {
        e.preventDefault();
        const sel = getEditorSelection(root) ?? lastSelectionRef.current;
        const { lines } = readLinesFromDom(root);
        const next = applyEnterKey(lines, sel.start, sel.end, e.shiftKey);
        applyLinesAndSelection(next.lines, next.caret);
        return;
      }

      if (e.key === 'Backspace' && !e.metaKey && !e.ctrlKey && !e.altKey) {
        const sel = getEditorSelection(root) ?? lastSelectionRef.current;
        const { lines } = readLinesFromDom(root);
        const next = applyBackspaceKey(lines, sel.start, sel.end);
        if (next) {
          e.preventDefault();
          applyLinesAndSelection(next.lines, next.caret);
        }
        return;
      }

      if (e.key === 'Delete' && !e.metaKey && !e.ctrlKey && !e.altKey) {
        const sel = getEditorSelection(root) ?? lastSelectionRef.current;
        const { lines } = readLinesFromDom(root);
        const next = applyDeleteKey(lines, sel.start, sel.end);
        if (next) {
          e.preventDefault();
          applyLinesAndSelection(next.lines, next.caret);
        }
      }
    };

    const handlePaste = (e: React.ClipboardEvent<HTMLDivElement>) => {
      e.preventDefault();
      const root = rootRef.current;
      if (!root) return;
      const clipText = e.clipboardData.getData('text/plain');
      if (!clipText) return;
      const sel = getEditorSelection(root) ?? lastSelectionRef.current;
      const { lines } = readLinesFromDom(root);
      const next = insertTextAtLineRange(lines, sel.start, sel.end, clipText);
      applyLinesAndSelection(next.lines, next.caret);
    };

    const handleCut = (e: React.ClipboardEvent<HTMLDivElement>) => {
      const root = rootRef.current;
      if (!root) return;
      const sel = getEditorSelection(root);
      if (!sel || (sel.start.line === sel.end.line && sel.start.offset === sel.end.offset)) return;
      e.preventDefault();
      const selectedText = window.getSelection()?.toString() ?? '';
      e.clipboardData.setData('text/plain', selectedText);
      const { lines } = readLinesFromDom(root);
      const next = deleteLineRange(lines, sel.start, sel.end);
      applyLinesAndSelection(next.lines, next.caret);
    };

    return (
      <div
        ref={rootRef}
        contentEditable
        suppressContentEditableWarning
        spellCheck={false}
        onMouseDown={onMouseDown}
        onContextMenu={(e) => {
          const root = rootRef.current;
          const sel = root ? getEditorSelection(root) : null;
          const hasSelection = Boolean(
            sel && (sel.start.line !== sel.end.line || sel.start.offset !== sel.end.offset)
          );
          onContextMenu?.(e, hasSelection);
        }}
        onCompositionStart={() => {
          isComposingRef.current = true;
        }}
        onCompositionEnd={() => {
          isComposingRef.current = false;
          handleInput();
        }}
        onInput={handleInput}
        onKeyDown={handleKeyDown}
        onPaste={handlePaste}
        onCut={handleCut}
        onBlur={onBlur}
        style={{
          ...style,
          whiteSpace: 'pre-wrap',
          overflowWrap: 'anywhere',
          wordBreak: 'break-all',
        }}
        className={`sedge-canvas-text-editor selectable-text ${className ?? ''}`}
      />
    );
  }
);
