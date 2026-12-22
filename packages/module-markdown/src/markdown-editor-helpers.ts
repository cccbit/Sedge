import type { EditorView } from '@codemirror/view';

export const SLASH_GRID_COLS = 6;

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
      // 跳过连续空行、首部空行，以及相邻列表项之间的空行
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
 * `/` 快速插入面板二维方向导航：
 * - 上半区「基础」为 4 列图标网格，支持上下按行跳转、左右在行内循环切换
 * - 下半区「常用」为单列列表，上下逐项切换，并在边界与网格首尾自然衔接
 */
export function navigateSlashMenuIndex(
  currentIndex: number,
  key: 'ArrowUp' | 'ArrowDown' | 'ArrowLeft' | 'ArrowRight',
  basicCount: number,
  commonCount: number,
  cols = SLASH_GRID_COLS
): number {
  const total = basicCount + commonCount;
  if (total <= 0) return 0;
  const idx = ((currentIndex % total) + total) % total;
  const basicRows = basicCount > 0 ? Math.ceil(basicCount / cols) : 0;

  if (key === 'ArrowRight') {
    if (idx < basicCount) {
      const rowStart = Math.floor(idx / cols) * cols;
      const rowEnd = Math.min(rowStart + cols - 1, basicCount - 1);
      return idx < rowEnd ? idx + 1 : rowStart;
    }
    return idx;
  }

  if (key === 'ArrowLeft') {
    if (idx < basicCount) {
      const rowStart = Math.floor(idx / cols) * cols;
      const rowEnd = Math.min(rowStart + cols - 1, basicCount - 1);
      return idx > rowStart ? idx - 1 : rowEnd;
    }
    return idx;
  }

  if (key === 'ArrowDown') {
    if (idx < basicCount) {
      const row = Math.floor(idx / cols);
      if (idx + cols < basicCount) return idx + cols;
      if (row + 1 < basicRows) return basicCount - 1;
      if (commonCount > 0) return basicCount;
      const col = idx % cols;
      return col < basicCount ? col : 0;
    }
    return idx + 1 < total ? idx + 1 : basicCount > 0 ? 0 : basicCount;
  }

  // ArrowUp
  if (idx < basicCount) {
    if (idx - cols >= 0) return idx - cols;
    if (commonCount > 0) return total - 1;
    const col = idx % cols;
    const target = (basicRows - 1) * cols + col;
    return target < basicCount ? target : basicCount - 1;
  }
  if (idx > basicCount) return idx - 1;
  return basicCount > 0 ? (basicRows - 1) * cols : total - 1;
}


export function wrapSelection(view: EditorView, before: string, after = before, fallback = '文本') {
  const { from, to } = view.state.selection.main;
  const selected = view.state.doc.sliceString(from, to) || fallback;
  const insert = `${before}${selected}${after}`;
  view.dispatch({
    changes: { from, to, insert },
    selection: { anchor: from + before.length, head: from + before.length + selected.length },
  });
  view.focus();
}

/** 列表回车自动续行，空列表项按回车自动退出列表 */
export function handleSmartListEnter(view: EditorView): boolean {
  if (view.composing) return false;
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
  align: 'left' | 'center' | 'right' | null;
} {
  let text = raw;
  let align: 'left' | 'center' | 'right' | null = null;
  const alignMatch = /^<(div|p)\s+align="(left|center|right)">(.*)<\/\1>$/i.exec(text);
  if (alignMatch) {
    align = alignMatch[2]!.toLowerCase() as 'left' | 'center' | 'right';
    text = alignMatch[3]!;
  }
  text = text
    .replace(/^\s*#{1,6}\s+/, '')
    .replace(/^\s*[-*+]\s+\[[ xX]\]\s+/, '')
    .replace(/^\s*[-*+]\s+/, '')
    .replace(/^\s*\d+\.\s+/, '')
    .replace(/^\s*>\s?/, '');
  return { text, align };
}

export function formatMdTimestamp(ms?: number | string): string {
  if (ms === undefined || ms === null || ms === '' || ms === 0) return '—';
  const normalized =
    typeof ms === 'string' && /^\d+$/.test(ms.trim()) ? Number(ms.trim()) : ms;
  const d = new Date(normalized);
  if (Number.isNaN(d.getTime())) return '—';
  const now = new Date();
  const startOfToday = new Date(now.getFullYear(), now.getMonth(), now.getDate()).getTime();
  const startOfTarget = new Date(d.getFullYear(), d.getMonth(), d.getDate()).getTime();
  const diffDays = Math.round((startOfToday - startOfTarget) / 86400000);
  if (diffDays === 0) return '今天';
  if (diffDays === 1) return '昨天';
  if (d.getFullYear() === now.getFullYear()) {
    return `${d.getMonth() + 1}月${d.getDate()}日`;
  }
  return `${d.getFullYear()}年${d.getMonth() + 1}月${d.getDate()}日`;
}

/** 轻量解析 Markdown 顶部 YAML Frontmatter 键值对供「文档属性」区展示 */
export function parseMarkdownFrontmatter(raw: string): Array<{ key: string; value: string }> {
  const m = /^---\r?\n([\s\S]*?)\r?\n---(?:\r?\n|$)/.exec(raw);
  if (!m || !m[1]) return [];
  const items: Array<{ key: string; value: string }> = [];
  for (const line of m[1].split(/\r?\n/)) {
    const kv = /^([A-Za-z0-9_\-\u4e00-\u9fff]+)\s*:\s*(.*)$/.exec(line.trim());
    if (kv && kv[1]) {
      items.push({ key: kv[1], value: (kv[2] ?? '').trim().replace(/^["']|["']$/g, '') });
    }
  }
  return items;
}
