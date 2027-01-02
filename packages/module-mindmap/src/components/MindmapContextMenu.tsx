import React, { useEffect, useLayoutEffect, useRef, useState } from 'react';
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
import { useTranslation } from '@sedge/i18n';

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
  const { t } = useTranslation('mindmap');
  useEffect(() => {
    const onKey = (e: KeyboardEvent) => {
      if (e.key === 'Escape') onClose();
    };
    window.addEventListener('keydown', onKey);
    return () => window.removeEventListener('keydown', onKey);
  }, [onClose]);

  const menuRef = useRef<HTMLDivElement | null>(null);
  const [pos, setPos] = useState<{ left: number; top: number }>(() => ({
    left: typeof window !== 'undefined' ? Math.max(8, Math.min(x, window.innerWidth - 220)) : x,
    top: typeof window !== 'undefined' ? Math.max(8, Math.min(y, window.innerHeight - 360)) : y,
  }));

  // 挂载后测量真实菜单宽高进行边界防越界修正，避免窗口下半部触发时底部删除按钮被截断
  useLayoutEffect(() => {
    const el = menuRef.current;
    if (!el || typeof window === 'undefined') return;
    const rect = el.getBoundingClientRect();
    const clampedX = Math.max(8, Math.min(x, window.innerWidth - rect.width - 8));
    const clampedY = Math.max(8, Math.min(y, window.innerHeight - rect.height - 8));
    setPos((prev) =>
      prev.left === clampedX && prev.top === clampedY
        ? prev
        : { left: clampedX, top: clampedY }
    );
  }, [x, y]);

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
      <span className="inline-flex min-w-0 items-center gap-2">
        <span className="shrink-0">{icon}</span>
        <span className="truncate">{label}</span>
      </span>
      {shortcut && <span className="shrink-0 whitespace-nowrap text-[10px] text-[var(--fg-muted)]">{shortcut}</span>}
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
        ref={menuRef}
        style={{ left: `${pos.left}px`, top: `${pos.top}px` }}
        className="fixed z-50 min-w-52 max-w-[280px] rounded-xl border border-[var(--border-subtle)] bg-[var(--bg-elevated)] p-1.5 shadow-[var(--shadow-lg)]"
      >
        {!readOnly && (
          <>
            {item(t('contextMenu.insertChild'), 'Tab', <Plus className="h-3.5 w-3.5" />, onAddChild)}
            {!isRoot && item(t('contextMenu.insertSibling'), 'Enter', <CornerDownRight className="h-3.5 w-3.5" />, onAddSibling)}
            {!isRoot &&
              item(t('contextMenu.insertParent'), '⇧Tab', <GitPullRequestDraft className="h-3.5 w-3.5" />, onInsertParent)}
            <div className="my-1 h-px bg-[var(--border-subtle)]" />
            {item(t('contextMenu.copySubtree'), 'Ctrl+C', <Copy className="h-3.5 w-3.5" />, onCopy)}
            {!isRoot && item(t('contextMenu.cutSubtree'), 'Ctrl+X', <Scissors className="h-3.5 w-3.5" />, onCut)}
            {item(t('contextMenu.pasteAsChild'), 'Ctrl+V', <ClipboardPaste className="h-3.5 w-3.5" />, onPaste, {
              disabled: !hasClipboard,
            })}
            {!isRoot && item(t('contextMenu.duplicate'), 'Ctrl+D', <Copy className="h-3.5 w-3.5" />, onDuplicate)}
            <div className="my-1 h-px bg-[var(--border-subtle)]" />
            {item(
              t('contextMenu.relation'),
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
            {!isRoot && item(t('contextMenu.addSummary'), undefined, <Braces className="h-3.5 w-3.5" />, onAddSummary)}
            {item(t('contextMenu.toggleBoundary'), undefined, <SquareDashed className="h-3.5 w-3.5" />, onToggleBoundary)}
            {item(
              hasTask ? t('contextMenu.removeTask') : t('contextMenu.addTask'),
              undefined,
              <CheckSquare className="h-3.5 w-3.5" />,
              onToggleTask
            )}
            <div className="my-1 h-px bg-[var(--border-subtle)]" />
          </>
        )}
        {hasChildren &&
          item(
            isCollapsed ? t('contextMenu.expandChildren') : t('contextMenu.collapseChildren'),
            'Ctrl+/',
            <CornerDownRight className="h-3.5 w-3.5" />,
            onToggleCollapse
          )}
        {!isRoot && item(t('contextMenu.focusBranch'), undefined, <Focus className="h-3.5 w-3.5" />, onFocusBranch)}
        {!readOnly && !isRoot && (
          <>
            <div className="my-1 h-px bg-[var(--border-subtle)]" />
            {hasChildren &&
              item(t('contextMenu.deleteSingle'), '⌫', <Trash2 className="h-3.5 w-3.5" />, onDeleteSingle)}
            {item(t('contextMenu.deleteSubtree'), 'Del', <Trash2 className="h-3.5 w-3.5" />, onDeleteSubtree, {
              danger: true,
            })}
          </>
        )}
      </div>
    </>
  );
};
