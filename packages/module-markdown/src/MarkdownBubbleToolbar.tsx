import React from 'react';
import { Bold, Code, Italic, Sigma, Strikethrough } from 'lucide-react';
import { LinkMenuIcon } from '@sedge/editor-shared';

export interface MarkdownBubbleState {
  readonly top: number;
  readonly left: number;
  readonly bold: boolean;
  readonly italic: boolean;
  readonly strike: boolean;
  readonly code: boolean;
  readonly math: boolean;
}

export interface MarkdownBubbleToolbarProps {
  readonly state: MarkdownBubbleState | null;
  readonly onToggleBold: () => void;
  readonly onToggleItalic: () => void;
  readonly onToggleStrike: () => void;
  readonly onToggleCode: () => void;
  readonly onToggleMath: () => void;
  readonly onOpenLinkDialog: () => void;
}

/**
 * Markdown 专属精简选区浮动格式化工具栏：
 * 严格限定为标准 CommonMark / GFM / Math 行内语法，不引入文字颜色/底色/下划线等非标准样式。
 */
export const MarkdownBubbleToolbar: React.FC<MarkdownBubbleToolbarProps> = ({
  state,
  onToggleBold,
  onToggleItalic,
  onToggleStrike,
  onToggleCode,
  onToggleMath,
  onOpenLinkDialog,
}) => {
  if (!state) return null;

  const btnCls = (active: boolean) =>
    `flex h-7 w-7 items-center justify-center rounded-md transition-colors cursor-pointer ${
      active
        ? 'bg-[var(--accent-soft)] text-[var(--accent)]'
        : 'text-[var(--fg-primary)] hover:bg-[var(--bg-hover)]'
    }`;

  return (
    <div
      style={{ top: `${state.top}px`, left: `${state.left}px` }}
      onMouseDown={(e) => e.preventDefault()}
      className="absolute z-30 flex items-center gap-0.5 rounded-xl border border-[var(--border-default)] bg-[var(--bg-elevated)] p-1 font-[family-name:var(--font-ui)] text-[var(--fg-primary)] shadow-[var(--shadow-lg)] select-none"
    >
      <button type="button" title="粗体 (Ctrl+B)" onClick={onToggleBold} className={btnCls(state.bold)}>
        <Bold className="h-4 w-4" />
      </button>
      <button type="button" title="斜体 (Ctrl+I)" onClick={onToggleItalic} className={btnCls(state.italic)}>
        <Italic className="h-4 w-4" />
      </button>
      <button
        type="button"
        title="删除线 (Ctrl+Shift+X)"
        onClick={onToggleStrike}
        className={btnCls(state.strike)}
      >
        <Strikethrough className="h-4 w-4" />
      </button>
      <button type="button" title="行内代码 (Ctrl+E)" onClick={onToggleCode} className={btnCls(state.code)}>
        <Code className="h-4 w-4" />
      </button>
      <button type="button" title="行内公式" onClick={onToggleMath} className={btnCls(state.math)}>
        <Sigma className="h-4 w-4" />
      </button>
      <span className="mx-0.5 h-4 w-px bg-[var(--border-subtle)]" />
      <button
        type="button"
        title="插入超链接 (Ctrl+K)"
        onClick={onOpenLinkDialog}
        className={btnCls(false)}
      >
        <LinkMenuIcon className="h-4 w-4" strokeWidth={1.9} />
      </button>
    </div>
  );
};
