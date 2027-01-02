import type { BoardTextStyleRun } from './types';

export type InlineStyleAttr = 'bold' | 'italic' | 'underline' | 'strikethrough';

export interface ResolvedInlineStyle {
  readonly bold: boolean;
  readonly italic: boolean;
  readonly underline: boolean;
  readonly strikethrough: boolean;
}

export interface ResolvedStyleSegment extends ResolvedInlineStyle {
  readonly start: number;
  readonly end: number;
}

function sameResolvedStyle(a: ResolvedInlineStyle, b: ResolvedInlineStyle): boolean {
  return (
    a.bold === b.bold &&
    a.italic === b.italic &&
    a.underline === b.underline &&
    a.strikethrough === b.strikethrough
  );
}

/** 将元素默认样式与局部样式区间合并，返回覆盖 [0, textLen) 的有序不重叠片段 */
export function resolveTextStyleSegments(
  textLen: number,
  base: ResolvedInlineStyle,
  runs?: readonly BoardTextStyleRun[]
): ResolvedStyleSegment[] {
  if (textLen <= 0) return [];
  if (!runs || runs.length === 0) {
    return [{ start: 0, end: textLen, ...base }];
  }

  const cuts = new Set<number>([0, textLen]);
  for (const r of runs) {
    const s = Math.max(0, Math.min(textLen, r.start));
    const e = Math.max(0, Math.min(textLen, r.end));
    if (s < e) {
      cuts.add(s);
      cuts.add(e);
    }
  }
  const sortedCuts = Array.from(cuts).sort((a, b) => a - b);

  const segments: ResolvedStyleSegment[] = [];
  for (let i = 0; i < sortedCuts.length - 1; i += 1) {
    const segStart = sortedCuts[i]!;
    const segEnd = sortedCuts[i + 1]!;
    if (segStart >= segEnd) continue;
    let bold = base.bold;
    let italic = base.italic;
    let underline = base.underline;
    let strikethrough = base.strikethrough;
    for (const r of runs) {
      if (r.start <= segStart && r.end >= segEnd) {
        if (typeof r.bold === 'boolean') bold = r.bold;
        if (typeof r.italic === 'boolean') italic = r.italic;
        if (typeof r.underline === 'boolean') underline = r.underline;
        if (typeof r.strikethrough === 'boolean') strikethrough = r.strikethrough;
      }
    }
    const style: ResolvedInlineStyle = { bold, italic, underline, strikethrough };
    const prev = segments[segments.length - 1];
    if (prev && prev.end === segStart && sameResolvedStyle(prev, style)) {
      segments[segments.length - 1] = { ...prev, end: segEnd };
    } else {
      segments.push({ start: segStart, end: segEnd, ...style });
    }
  }

  return segments;
}

/** 将已解析的样式片段压回紧凑的 BoardTextStyleRun[]（仅保留与 base 不同的差异项） */
export function compactStyleSegments(
  segments: readonly ResolvedStyleSegment[],
  base: ResolvedInlineStyle
): BoardTextStyleRun[] | undefined {
  const runs: BoardTextStyleRun[] = [];
  for (const seg of segments) {
    if (seg.start >= seg.end) continue;
    const diff: BoardTextStyleRun = { start: seg.start, end: seg.end };
    let hasDiff = false;
    if (seg.bold !== base.bold) {
      diff.bold = seg.bold;
      hasDiff = true;
    }
    if (seg.italic !== base.italic) {
      diff.italic = seg.italic;
      hasDiff = true;
    }
    if (seg.underline !== base.underline) {
      diff.underline = seg.underline;
      hasDiff = true;
    }
    if (seg.strikethrough !== base.strikethrough) {
      diff.strikethrough = seg.strikethrough;
      hasDiff = true;
    }
    if (!hasDiff) continue;
    const prev = runs[runs.length - 1];
    if (
      prev &&
      prev.end === diff.start &&
      prev.bold === diff.bold &&
      prev.italic === diff.italic &&
      prev.underline === diff.underline &&
      prev.strikethrough === diff.strikethrough
    ) {
      prev.end = diff.end;
    } else {
      runs.push(diff);
    }
  }
  return runs.length > 0 ? runs : undefined;
}

/** 检查选区 [rangeStart, rangeEnd) 内是否已全部启用指定行内样式 */
export function isInlineStyleActiveInRange(
  textLen: number,
  base: ResolvedInlineStyle,
  runs: readonly BoardTextStyleRun[] | undefined,
  rangeStart: number,
  rangeEnd: number,
  attr: InlineStyleAttr
): boolean {
  const s = Math.max(0, Math.min(textLen, rangeStart));
  const e = Math.max(s, Math.min(textLen, rangeEnd));
  if (s >= e) {
    if (textLen <= 0) return base[attr];
    const probe = Math.max(0, Math.min(textLen - 1, s > 0 ? s - 1 : 0));
    const segs = resolveTextStyleSegments(textLen, base, runs);
    const hit = segs.find((seg) => seg.start <= probe && probe < seg.end);
    return hit ? hit[attr] : base[attr];
  }

  const segs = resolveTextStyleSegments(textLen, base, runs);
  let covered = false;
  for (const seg of segs) {
    if (seg.end <= s || seg.start >= e) continue;
    covered = true;
    if (!seg[attr]) return false;
  }
  return covered;
}

/** 对选区 [rangeStart, rangeEnd) 切换指定行内样式，返回更新后的 inlineStyles */
export function toggleInlineStyleInRange(
  textLen: number,
  base: ResolvedInlineStyle,
  runs: readonly BoardTextStyleRun[] | undefined,
  rangeStart: number,
  rangeEnd: number,
  attr: InlineStyleAttr
): BoardTextStyleRun[] | undefined {
  const s = Math.max(0, Math.min(textLen, rangeStart));
  const e = Math.max(s, Math.min(textLen, rangeEnd));
  if (s >= e) return runs ? runs.map((r) => ({ ...r })) : undefined;

  const currentlyActive = isInlineStyleActiveInRange(textLen, base, runs, s, e, attr);
  const nextVal = !currentlyActive;

  const baseSegments = resolveTextStyleSegments(textLen, base, runs);
  const updated: ResolvedStyleSegment[] = [];

  for (const seg of baseSegments) {
    if (seg.end <= s || seg.start >= e) {
      updated.push(seg);
      continue;
    }
    if (seg.start < s) {
      updated.push({ ...seg, end: s });
    }
    const midStart = Math.max(seg.start, s);
    const midEnd = Math.min(seg.end, e);
    if (midStart < midEnd) {
      updated.push({ ...seg, start: midStart, end: midEnd, [attr]: nextVal });
    }
    if (seg.end > e) {
      updated.push({ ...seg, start: e });
    }
  }

  return compactStyleSegments(updated, base);
}

/** 清除全部 inlineStyles 中某个属性的覆盖（用于整块切换样式时统一状态） */
export function stripInlineStyleAttr(
  runs: readonly BoardTextStyleRun[] | undefined,
  attr: InlineStyleAttr
): BoardTextStyleRun[] | undefined {
  if (!runs || runs.length === 0) return undefined;
  const next: BoardTextStyleRun[] = [];
  for (const r of runs) {
    const copy: BoardTextStyleRun = { ...r };
    delete copy[attr];
    if (
      copy.bold !== undefined ||
      copy.italic !== undefined ||
      copy.underline !== undefined ||
      copy.strikethrough !== undefined
    ) {
      next.push(copy);
    }
  }
  return next.length > 0 ? next : undefined;
}

/** 文本发生单次编辑（输入/删除/粘贴/回车）时，按前后公共子串自动重映射 inlineStyles 索引 */
export function remapInlineStylesByDiff(
  oldText: string,
  newText: string,
  runs?: readonly BoardTextStyleRun[]
): BoardTextStyleRun[] | undefined {
  if (!runs || runs.length === 0) return undefined;
  if (oldText === newText) return runs.map((r) => ({ ...r }));
  if (newText.length === 0) return undefined;

  const oldLen = oldText.length;
  const newLen = newText.length;

  let prefixLen = 0;
  const minLen = Math.min(oldLen, newLen);
  while (prefixLen < minLen && oldText[prefixLen] === newText[prefixLen]) {
    prefixLen += 1;
  }

  let suffixLen = 0;
  while (
    suffixLen < minLen - prefixLen &&
    oldText[oldLen - 1 - suffixLen] === newText[newLen - 1 - suffixLen]
  ) {
    suffixLen += 1;
  }

  const oldChangeStart = prefixLen;
  const oldChangeEnd = oldLen - suffixLen;
  const newChangeEnd = newLen - suffixLen;
  const delta = newLen - oldLen;
  const isPureInsert = oldChangeStart === oldChangeEnd && delta > 0;

  const next: BoardTextStyleRun[] = [];
  for (const r of runs) {
    let s = r.start;
    let e = r.end;

    if (isPureInsert) {
      if (e < oldChangeStart) {
        // 区间在插入点之前：不变
      } else if (s > oldChangeStart) {
        // 区间在插入点之后：整体右移
        s += delta;
        e += delta;
      } else if (s === oldChangeStart) {
        // 插入点正好在区间起点：区间右移（不向左侧扩张）
        s += delta;
        e += delta;
      } else {
        // 插入点在区间内部或末尾：跟随扩展，保持连续输入样式
        e += delta;
      }
    } else {
      if (e <= oldChangeStart) {
        // 完全在变更区之前
      } else if (s >= oldChangeEnd) {
        // 完全在变更区之后
        s += delta;
        e += delta;
      } else {
        // 与变更区有重叠
        if (s > oldChangeStart && s < oldChangeEnd) {
          s = newChangeEnd;
        }
        if (e > oldChangeStart && e < oldChangeEnd) {
          e = oldChangeStart;
        } else if (e >= oldChangeEnd) {
          e += delta;
        }
      }
    }

    s = Math.max(0, Math.min(newLen, s));
    e = Math.max(0, Math.min(newLen, e));
    if (s < e) {
      next.push({ ...r, start: s, end: e });
    }
  }

  return next.length > 0 ? next : undefined;
}

/** 逐行变换前缀（如工具栏切换有序/无序列表）时，精确重映射 inlineStyles 索引 */
export function remapInlineStylesByLines(
  oldText: string,
  newText: string,
  runs?: readonly BoardTextStyleRun[]
): BoardTextStyleRun[] | undefined {
  if (!runs || runs.length === 0) return undefined;
  const oldLines = oldText.split('\n');
  const newLines = newText.split('\n');
  if (oldLines.length !== newLines.length) {
    return remapInlineStylesByDiff(oldText, newText, runs);
  }

  const lineMaps: Array<{
    oldStart: number;
    oldEnd: number;
    newStart: number;
    newEnd: number;
    prefixDelta: number;
  }> = [];

  let oldCursor = 0;
  let newCursor = 0;
  for (let i = 0; i < oldLines.length; i += 1) {
    const oLine = oldLines[i]!;
    const nLine = newLines[i]!;
    // 行正文在行尾对齐，差值就是前缀长度变化
    const prefixDelta = nLine.length - oLine.length;
    lineMaps.push({
      oldStart: oldCursor,
      oldEnd: oldCursor + oLine.length,
      newStart: newCursor,
      newEnd: newCursor + nLine.length,
      prefixDelta,
    });
    oldCursor += oLine.length + 1;
    newCursor += nLine.length + 1;
  }

  const mapPos = (pos: number): number => {
    for (const lm of lineMaps) {
      if (pos <= lm.oldEnd) {
        const local = Math.max(0, pos - lm.oldStart);
        const mappedLocal = Math.max(0, Math.min(lm.newEnd - lm.newStart, local + lm.prefixDelta));
        return lm.newStart + mappedLocal;
      }
    }
    return newText.length;
  };

  const next: BoardTextStyleRun[] = [];
  for (const r of runs) {
    const s = mapPos(r.start);
    const e = mapPos(r.end);
    if (s < e) {
      next.push({ ...r, start: s, end: e });
    }
  }
  return next.length > 0 ? next : undefined;
}

export interface DrawRichTextOptions {
  readonly text: string;
  readonly x: number;
  readonly y: number;
  readonly width: number;
  readonly height: number;
  readonly fontSize: number;
  readonly lineHeight: number;
  readonly fontFamily: string;
  readonly color: string;
  readonly align: 'left' | 'center' | 'right';
  readonly verticalAlign: 'top' | 'middle' | 'bottom';
  readonly baseStyle: ResolvedInlineStyle;
  readonly inlineStyles?: readonly BoardTextStyleRun[];
  readonly backgroundColor?: string;
}

/** 测量富文本在给定可用宽度下自动折行后的总高度（与 drawRichTextOnCanvas 使用相同的换行规则） */
export function measureWrappedRichTextHeight(opts: {
  readonly text: string;
  readonly width: number;
  readonly fontSize: number;
  readonly lineHeight: number;
  readonly fontFamily: string;
  readonly baseStyle: ResolvedInlineStyle;
  readonly inlineStyles?: readonly BoardTextStyleRun[];
}): number {
  const fullText = opts.text || '';
  if (!fullText) return opts.lineHeight;
  const maxW = Math.max(12, opts.width);

  let measureCtx: CanvasRenderingContext2D | null = null;
  if (typeof document !== 'undefined') {
    const canvas = document.createElement('canvas');
    measureCtx = canvas.getContext('2d');
  }

  const estimateCharWidth = (ch: string, bold: boolean): number => {
    const code = ch.charCodeAt(0);
    const factor = bold ? 1.06 : 1;
    if (code > 255) return opts.fontSize * factor;
    if (ch === ' ') return opts.fontSize * 0.3 * factor;
    return opts.fontSize * 0.56 * factor;
  };

  const segs = resolveTextStyleSegments(fullText.length, opts.baseStyle, opts.inlineStyles);
  const rawLines = fullText.split('\n');
  let globalOffset = 0;
  let lineCount = 0;

  for (const rawLine of rawLines) {
    const lineStart = globalOffset;
    const lineEnd = lineStart + rawLine.length;
    globalOffset = lineEnd + 1;

    if (rawLine.length === 0) {
      lineCount += 1;
      continue;
    }

    let curWidth = 0;
    for (const seg of segs) {
      if (seg.end <= lineStart || seg.start >= lineEnd) continue;
      const s = Math.max(seg.start, lineStart);
      const e = Math.min(seg.end, lineEnd);
      const slice = fullText.slice(s, e);
      const font = `${seg.italic ? 'italic ' : ''}${seg.bold ? 'bold ' : ''}${opts.fontSize}px ${opts.fontFamily}`;
      for (const ch of slice) {
        const chW = measureCtx
          ? measureCharWidthCached(measureCtx, font, ch)
          : estimateCharWidth(ch, seg.bold);
        if (curWidth > 0 && curWidth + chW > maxW + 0.5) {
          lineCount += 1;
          curWidth = 0;
        }
        curWidth += chW;
      }
    }
    lineCount += 1;
  }

  return Math.max(1, lineCount) * opts.lineHeight;
}

type StyledRunChunk = {
  text: string;
  width: number;
  bold: boolean;
  italic: boolean;
  underline: boolean;
  strikethrough: boolean;
};
type VisualRichLine = { chunks: StyledRunChunk[]; width: number };

const CHAR_WIDTH_CACHE_MAX = 4096;
const charWidthCache = new Map<string, number>();

function measureCharWidthCached(
  ctx: CanvasRenderingContext2D,
  font: string,
  ch: string
): number {
  const key = `${font}\0${ch}`;
  const hit = charWidthCache.get(key);
  if (hit !== undefined) return hit;
  if (ctx.font !== font) {
    ctx.font = font;
  }
  const w = ctx.measureText(ch).width;
  if (charWidthCache.size >= CHAR_WIDTH_CACHE_MAX) {
    const oldest = charWidthCache.keys().next().value;
    if (oldest !== undefined) charWidthCache.delete(oldest);
  }
  charWidthCache.set(key, w);
  return w;
}

const RICH_TEXT_LAYOUT_CACHE_MAX = 512;
const richTextLayoutCache = new Map<string, VisualRichLine[]>();

function buildInlineStylesKey(inlineStyles?: readonly BoardTextStyleRun[]): string {
  if (!inlineStyles || inlineStyles.length === 0) return '';
  let out = '';
  for (let i = 0; i < inlineStyles.length; i += 1) {
    const r = inlineStyles[i]!;
    out += `${r.start}:${r.end}:${r.bold === undefined ? '_' : r.bold ? '1' : '0'}${r.italic === undefined ? '_' : r.italic ? '1' : '0'}${r.underline === undefined ? '_' : r.underline ? '1' : '0'}${r.strikethrough === undefined ? '_' : r.strikethrough ? '1' : '0'};`;
  }
  return out;
}

function layoutRichText(
  nativeCtx: CanvasRenderingContext2D,
  fullText: string,
  opts: DrawRichTextOptions
): VisualRichLine[] {
  const roundedW = Math.round(opts.width * 2) / 2;
  const baseKey = `${opts.baseStyle.bold ? 1 : 0}${opts.baseStyle.italic ? 1 : 0}${opts.baseStyle.underline ? 1 : 0}${opts.baseStyle.strikethrough ? 1 : 0}`;
  const cacheKey = `${fullText}\0${roundedW}\0${opts.fontSize}\0${opts.fontFamily}\0${baseKey}\0${buildInlineStylesKey(opts.inlineStyles)}`;
  const cached = richTextLayoutCache.get(cacheKey);
  if (cached) {
    richTextLayoutCache.delete(cacheKey);
    richTextLayoutCache.set(cacheKey, cached);
    return cached;
  }

  const segs = resolveTextStyleSegments(fullText.length, opts.baseStyle, opts.inlineStyles);
  const getFont = (b: boolean, it: boolean) =>
    `${it ? 'italic ' : ''}${b ? 'bold ' : ''}${opts.fontSize}px ${opts.fontFamily}`;

  const visualLines: VisualRichLine[] = [];
  const rawLines = fullText.split('\n');
  let globalOffset = 0;

  for (const rawLine of rawLines) {
    const lineStart = globalOffset;
    const lineEnd = lineStart + rawLine.length;
    globalOffset = lineEnd + 1;

    if (rawLine.length === 0) {
      visualLines.push({ chunks: [], width: 0 });
      continue;
    }

    let curChunks: StyledRunChunk[] = [];
    let curWidth = 0;

    for (const seg of segs) {
      if (seg.end <= lineStart || seg.start >= lineEnd) continue;
      const s = Math.max(seg.start, lineStart);
      const e = Math.min(seg.end, lineEnd);
      const slice = fullText.slice(s, e);
      const font = getFont(seg.bold, seg.italic);
      for (const ch of slice) {
        const chW = measureCharWidthCached(nativeCtx, font, ch);
        if (curWidth > 0 && curWidth + chW > opts.width + 0.5) {
          visualLines.push({ chunks: curChunks, width: curWidth });
          curChunks = [];
          curWidth = 0;
        }
        const last = curChunks[curChunks.length - 1];
        if (
          last &&
          last.bold === seg.bold &&
          last.italic === seg.italic &&
          last.underline === seg.underline &&
          last.strikethrough === seg.strikethrough
        ) {
          last.text += ch;
          last.width += chW;
        } else {
          curChunks.push({
            text: ch,
            width: chW,
            bold: seg.bold,
            italic: seg.italic,
            underline: seg.underline,
            strikethrough: seg.strikethrough,
          });
        }
        curWidth += chW;
      }
    }
    visualLines.push({ chunks: curChunks, width: curWidth });
  }

  if (richTextLayoutCache.size >= RICH_TEXT_LAYOUT_CACHE_MAX) {
    const oldest = richTextLayoutCache.keys().next().value;
    if (oldest !== undefined) richTextLayoutCache.delete(oldest);
  }
  richTextLayoutCache.set(cacheKey, visualLines);
  return visualLines;
}

/** 在 Board 2D 上下文绘制支持局部粗体/斜体/下划线/删除线、文本背景高亮、自动折行与对齐的富文本 */
export function drawRichTextOnCanvas(
  nativeCtx: CanvasRenderingContext2D,
  opts: DrawRichTextOptions
): void {
  nativeCtx.save();
  const fullText = opts.text || '';
  const getFont = (b: boolean, it: boolean) =>
    `${it ? 'italic ' : ''}${b ? 'bold ' : ''}${opts.fontSize}px ${opts.fontFamily}`;

  const visualLines = layoutRichText(nativeCtx, fullText, opts);

  const totalTextH = visualLines.length * opts.lineHeight;
  let startY = opts.y;
  if (opts.verticalAlign === 'middle') {
    startY = opts.y + Math.max(0, (opts.height - totalTextH) / 2);
  } else if (opts.verticalAlign === 'bottom') {
    startY = opts.y + Math.max(0, opts.height - totalTextH);
  }

  // 先画文本背景高亮（如有）
  if (opts.backgroundColor && opts.backgroundColor !== 'transparent') {
    nativeCtx.fillStyle = opts.backgroundColor;
    visualLines.forEach((vl, idx) => {
      if (vl.width <= 0) return;
      const lw = Math.min(opts.width, vl.width);
      const padX = 2;
      const lx =
        opts.align === 'center'
          ? opts.x + (opts.width - lw) / 2 - padX
          : opts.align === 'right'
            ? opts.x + opts.width - lw - padX
            : opts.x - padX;
      const ly = startY + idx * opts.lineHeight + Math.round(opts.fontSize * 0.04);
      const lh = Math.max(opts.fontSize + 2, opts.lineHeight - 1);
      const rw = lw + padX * 2;
      const r = Math.min(3, lh / 4);
      nativeCtx.beginPath();
      nativeCtx.moveTo(lx + r, ly);
      nativeCtx.lineTo(lx + rw - r, ly);
      nativeCtx.quadraticCurveTo(lx + rw, ly, lx + rw, ly + r);
      nativeCtx.lineTo(lx + rw, ly + lh - r);
      nativeCtx.quadraticCurveTo(lx + rw, ly + lh, lx + rw - r, ly + lh);
      nativeCtx.lineTo(lx + r, ly + lh);
      nativeCtx.quadraticCurveTo(lx, ly + lh, lx, ly + lh - r);
      nativeCtx.lineTo(lx, ly + r);
      nativeCtx.quadraticCurveTo(lx, ly, lx + r, ly);
      nativeCtx.closePath();
      nativeCtx.fill();
    });
  }

  // 再逐段绘制文本与下划线/删除线
  nativeCtx.textBaseline = 'middle';
  nativeCtx.fillStyle = opts.color;
  nativeCtx.strokeStyle = opts.color;
  nativeCtx.lineWidth = Math.max(1, opts.fontSize * 0.075);

  visualLines.forEach((vl, idx) => {
    if (vl.chunks.length === 0) return;
    const lw = Math.min(opts.width, vl.width);
    let curX =
      opts.align === 'center'
        ? opts.x + (opts.width - lw) / 2
        : opts.align === 'right'
          ? opts.x + opts.width - lw
          : opts.x;
    const midY =
      startY + idx * opts.lineHeight + opts.lineHeight / 2 + Math.round(opts.fontSize * 0.04);

    for (const chunk of vl.chunks) {
      nativeCtx.font = getFont(chunk.bold, chunk.italic);
      nativeCtx.fillText(chunk.text, curX, midY);
      if (chunk.underline) {
        const uy = midY + opts.fontSize * 0.52;
        nativeCtx.beginPath();
        nativeCtx.moveTo(curX, uy);
        nativeCtx.lineTo(curX + chunk.width, uy);
        nativeCtx.stroke();
      }
      if (chunk.strikethrough) {
        nativeCtx.beginPath();
        nativeCtx.moveTo(curX, midY);
        nativeCtx.lineTo(curX + chunk.width, midY);
        nativeCtx.stroke();
      }
      curX += chunk.width;
    }
  });

  nativeCtx.restore();
}

function escapeRichSvgXml(text: string): string {
  return text
    .replace(/&/g, '&amp;')
    .replace(/</g, '&lt;')
    .replace(/>/g, '&gt;')
    .replace(/"/g, '&quot;')
    .replace(/'/g, '&apos;');
}

export interface RenderRichSvgOptions {
  readonly text: string;
  readonly x: number;
  readonly firstLineY: number;
  readonly fontSize: number;
  readonly lineHeight: number;
  readonly fill: string;
  readonly anchor: 'start' | 'middle' | 'end';
  readonly fontFamily?: string;
  readonly baseStyle: ResolvedInlineStyle;
  readonly inlineStyles?: readonly BoardTextStyleRun[];
}

/** 将带局部行内样式的文本渲染为 SVG <text><tspan>...</tspan></text> 序列 */
export function renderRichSvgTextLines(opts: RenderRichSvgOptions): string {
  const fullText = opts.text || '';
  const segs = resolveTextStyleSegments(fullText.length, opts.baseStyle, opts.inlineStyles);
  const rawLines = fullText.split('\n');
  const family =
    opts.fontFamily ??
    "-apple-system, BlinkMacSystemFont, 'Segoe UI', 'PingFang SC', 'Microsoft YaHei', sans-serif";
  let cursor = 0;
  return rawLines
    .map((line, idx) => {
      const lineStart = cursor;
      const lineEnd = lineStart + line.length;
      cursor = lineEnd + 1;
      const ly = opts.firstLineY + idx * opts.lineHeight;
      const innerSpans: string[] = [];
      for (const seg of segs) {
        if (seg.end <= lineStart || seg.start >= lineEnd) continue;
        const s = Math.max(seg.start, lineStart);
        const e = Math.min(seg.end, lineEnd);
        if (s >= e) continue;
        const piece = escapeRichSvgXml(fullText.slice(s, e));
        const decos: string[] = [];
        if (seg.underline) decos.push('underline');
        if (seg.strikethrough) decos.push('line-through');
        const attrs =
          (seg.bold ? ' font-weight="700"' : ' font-weight="400"') +
          (seg.italic ? ' font-style="italic"' : '') +
          (decos.length > 0 ? ` text-decoration="${decos.join(' ')}"` : '');
        innerSpans.push(`<tspan${attrs}>${piece}</tspan>`);
      }
      return `<text x="${opts.x}" y="${ly}" font-size="${opts.fontSize}" fill="${escapeRichSvgXml(opts.fill)}" text-anchor="${opts.anchor}" font-family="${escapeRichSvgXml(family)}">${innerSpans.join('') || ' '}</text>`;
    })
    .join('');
}
