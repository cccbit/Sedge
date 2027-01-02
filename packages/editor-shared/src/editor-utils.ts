import { formatDate, t } from '@sedge/i18n';

export const SLASH_GRID_COLS = 6;

/**
 * `/` 快速插入面板二维方向导航：
 * - 上半区「基础」为 6 列图标网格，支持上下按行跳转、左右在行内循环切换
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

export function formatRelativeDocTimestamp(raw?: string | number): string {
  if (raw === undefined || raw === null || raw === '' || raw === 0) return '—';
  const normalized =
    typeof raw === 'string' && /^\d+$/.test(raw.trim()) ? Number(raw.trim()) : raw;
  const d = new Date(normalized);
  if (Number.isNaN(d.getTime())) return '—';
  const now = new Date();
  const startOfToday = new Date(now.getFullYear(), now.getMonth(), now.getDate()).getTime();
  const startOfTarget = new Date(d.getFullYear(), d.getMonth(), d.getDate()).getTime();
  const diffDays = Math.round((startOfToday - startOfTarget) / 86400000);
  if (diffDays === 0) return t('editor:time.today');
  if (diffDays === 1) return t('editor:time.yesterday');
  if (d.getFullYear() === now.getFullYear()) {
    return formatDate(d, { month: 'short', day: 'numeric' });
  }
  return formatDate(d, { year: 'numeric', month: 'short', day: 'numeric' });
}

export interface EditorCodeBlockPrefs {
  readonly wordWrap: boolean;
  readonly indentUnit: string;
}

export function readEditorCodeBlockPrefs(): EditorCodeBlockPrefs {
  if (typeof window === 'undefined') {
    return { wordWrap: false, indentUnit: '    ' };
  }
  try {
    const raw = window.localStorage.getItem('sedge_ui_typography_v2');
    if (!raw) return { wordWrap: false, indentUnit: '    ' };
    const parsed = JSON.parse(raw) as {
      codeBlockWordWrap?: boolean;
      codeBlockIndent?: '4spaces' | '2spaces' | 'tab';
    };
    const indentUnit =
      parsed.codeBlockIndent === '2spaces'
        ? '  '
        : parsed.codeBlockIndent === 'tab'
          ? '\t'
          : '    ';
    return {
      wordWrap: parsed.codeBlockWordWrap === true,
      indentUnit,
    };
  } catch {
    return { wordWrap: false, indentUnit: '    ' };
  }
}
