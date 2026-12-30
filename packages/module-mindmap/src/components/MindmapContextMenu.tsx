import React, { useEffect } from 'react';
import {
  Braces,
  CheckSquare,
  ClipboardPaste,
  Copy,
  CornerDownRight,
  Focus,
  GitPullRequestDraft,
  Plus,
  Scissors,
  SquareDashed,
  Trash2,
} from 'lucide-react';

export interface MindmapContextMenuProps {
  readonly x: number;
  readonly y: number;
  readonly isRoot: boolean;
  readonly hasChildren: boolean;
  readonly isCollapsed: boolean;
  readonly hasTask: boolean;
  readonly hasClipboard: boolean;
  readonly readOnly: boolean;
  readonly onClose: () => void;
  readonly onAddChild: () => void;
  readonly onAddSibling: () => void;
  readonly onInsertParent: () => void;
  readonly onCopy: () => void;
  readonly onCut: () => void;
  readonly onPaste: () => void;
  readonly onDuplicate: () => void;
  readonly onStartRelation: () => void;
  readonly onAddSummary: () => void;
  readonly onToggleBoundary: () => void;
  readonly onToggleTask: () => void;
  readonly onToggleCollapse: () => void;
  readonly onFocusBranch: () => void;
  readonly onDeleteSingle: () => void;
  readonly onDeleteSubtree: () => void;
}

export const MindmapContextMenu: React.FC<MindmapContextMenuProps> = ({
  x,
  y,
  isRoot,
  hasChildren,
  isCollapsed,
  hasTask,
  hasClipboard,
  readOnly,
  onClose,
  onAddChild,
  onAddSibling,
  onInsertParent,
  onCopy,
  onCut,
  onPaste,
  onDuplicate,
  onStartRelation,
  onAddSummary,
  onToggleBoundary,
  onToggleTask,
  onToggleCollapse,
  onFocusBranch,
  onDeleteSingle,
  onDeleteSubtree,
}) => {
  useEffect(() => {
    const onKey = (e: KeyboardEvent) => {
      if (e.key === 'Escape') onClose();
    };
    window.addEventListener('keydown', onKey);
    return () => window.removeEventListener('keydown', onKey);
  }, [onClose]);

  // 防止菜单超出视口边界
  const safeX = typeof window !== 'undefined' ? Math.min(x, window.innerWidth - 220) : x;
  const safeY = typeof window !== 'undefined' ? Math.min(y, window.innerHeight - 360) : y;

  const item = (
    label: string,
    shortcut: string | undefined,
    icon: React.ReactNode,
    onClick: () => void,
    options?: { danger?: boolean; disabled?: boolean }
  ) => (
    <button
      type="button"
      disabled={options?.disabled}
      onClick={() => {
        onClick();
        onClose();
      }}
      className={`flex w-full items-center justify-between gap-3 rounded-lg px-2.5 py-1.5 text-left text-xs transition-colors disabled:opacity-40 ${
        options?.danger
          ? 'text-[var(--danger)] hover:bg-[var(--danger-soft)]'
          : 'text-[var(--fg-primary)] hover:bg-[var(--bg-muted)]'
      }`}
    >
      <span className="inline-flex items-center gap-2">
        {icon}
        <span>{label}</span>
      </span>
      {shortcut && <span className="text-[10px] text-[var(--fg-muted)]">{shortcut}</span>}
    </button>
  );

  return (
    <>
      <div
        className="fixed inset-0 z-40"
        onClick={onClose}
        onContextMenu={(e) => {
          e.preventDefault();
          onClose();
        }}
      />
      <div
        style={{ left: `${Math.max(8, safeX)}px`, top: `${Math.max(8, safeY)}px` }}
        className="fixed z-50 w-52 rounded-xl border border-[var(--border-subtle)] bg-[var(--bg-elevated)] p-1.5 shadow-[var(--shadow-lg)]"
      >
        {!readOnly && (
          <>
            {item('插入子节点', 'Tab', <Plus className="h-3.5 w-3.5" />, onAddChild)}
            {!isRoot && item('插入同级节点', 'Enter', <CornerDownRight className="h-3.5 w-3.5" />, onAddSibling)}
            {!isRoot &&
              item('插入父节点', '⇧Tab', <GitPullRequestDraft className="h-3.5 w-3.5" />, onInsertParent)}
            <div className="my-1 h-px bg-[var(--border-subtle)]" />
            {item('复制子树', 'Ctrl+C', <Copy className="h-3.5 w-3.5" />, onCopy)}
            {!isRoot && item('剪切子树', 'Ctrl+X', <Scissors className="h-3.5 w-3.5" />, onCut)}
            {item('粘贴为子节点', 'Ctrl+V', <ClipboardPaste className="h-3.5 w-3.5" />, onPaste, {
              disabled: !hasClipboard,
            })}
            {!isRoot && item('创建副本', 'Ctrl+D', <Copy className="h-3.5 w-3.5" />, onDuplicate)}
            <div className="my-1 h-px bg-[var(--border-subtle)]" />
            {item(
              '连接',
              undefined,
              <svg
                width="14"
                height="14"
                viewBox="0 0 18 18"
                fill="none"
                stroke="currentColor"
                strokeWidth="1.75"
                strokeLinecap="round"
                strokeLinejoin="round"
              >
                <circle cx="4" cy="13.5" r="2" />
                <path d="M6 13.5H11.2C12.8 13.5 13.8 12.5 13.8 11.2C13.8 9.9 12.8 9 11.2 9H6.8C5.2 9 4.2 8.1 4.2 6.8C4.2 5.5 5.2 4.5 6.8 4.5H14" />
                <path d="M11.8 2.6L14.6 4.5L11.8 6.4" fill="currentColor" stroke="none" />
              </svg>,
              onStartRelation
            )}
            {!isRoot && item('添加概要', undefined, <Braces className="h-3.5 w-3.5" />, onAddSummary)}
            {item('切换外框', undefined, <SquareDashed className="h-3.5 w-3.5" />, onToggleBoundary)}
            {item(
              hasTask ? '删除待办' : '添加待办',
              undefined,
              <CheckSquare className="h-3.5 w-3.5" />,
              onToggleTask
            )}
            <div className="my-1 h-px bg-[var(--border-subtle)]" />
          </>
        )}
        {hasChildren &&
          item(
            isCollapsed ? '展开子节点' : '折叠子节点',
            'Ctrl+/',
            <CornerDownRight className="h-3.5 w-3.5" />,
            onToggleCollapse
          )}
        {!isRoot && item('聚焦此分支', undefined, <Focus className="h-3.5 w-3.5" />, onFocusBranch)}
        {!readOnly && !isRoot && (
          <>
            <div className="my-1 h-px bg-[var(--border-subtle)]" />
            {hasChildren &&
              item('仅删当前节点', '⌫', <Trash2 className="h-3.5 w-3.5" />, onDeleteSingle)}
            {item('删除整棵子树', 'Del', <Trash2 className="h-3.5 w-3.5" />, onDeleteSubtree, {
              danger: true,
            })}
          </>
        )}
      </div>
    </>
  );
};
