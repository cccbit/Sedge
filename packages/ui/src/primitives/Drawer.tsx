import React, { useEffect, useRef } from 'react';
import { X } from 'lucide-react';
import { useTranslation } from '@sedge/i18n';
import { cn } from './cn';
import { isComposingEvent } from './Kbd';

export interface DrawerProps {
  readonly open: boolean;
  readonly onClose: () => void;
  readonly title: React.ReactNode;
  readonly icon?: React.ReactNode;
  readonly headerExtra?: React.ReactNode;
  readonly side?: 'right' | 'left';
  readonly widthClassName?: string;
  readonly className?: string;
  readonly bodyClassName?: string;
  readonly ariaLabel?: string;
  readonly children: React.ReactNode;
}

/**
 * 全局统一侧边悬浮抽屉（用于文档信息、版本历史等辅助检视面板）
 * 内置：点击外部关闭、Esc 逐层剥离关闭（不误关顶层打开的下拉菜单/浮层）、焦点回归。
 */
export function Drawer({
  open,
  onClose,
  title,
  icon,
  headerExtra,
  side = 'right',
  widthClassName = 'w-[min(340px,calc(100vw-16px))]',
  className,
  bodyClassName,
  ariaLabel,
  children,
}: DrawerProps) {
  const { t } = useTranslation('ui');
  const previousFocusRef = useRef<HTMLElement | null>(null);

  useEffect(() => {
    if (!open) return;
    previousFocusRef.current =
      document.activeElement instanceof HTMLElement ? document.activeElement : null;

    const onKeyDown = (e: KeyboardEvent) => {
      if (e.key !== 'Escape' || isComposingEvent(e)) return;
      // 若顶层存在已打开的 Select / Popover / Dialog / Menu，优先由顶层浮层消费 Esc
      if (
        document.querySelector(
          '[data-sedge-select-menu], [data-sedge-anchored-popover], [data-radix-popper-content-wrapper], [data-radix-dialog-content]'
        )
      ) {
        return;
      }
      e.stopPropagation();
      onClose();
    };

    document.addEventListener('keydown', onKeyDown, true);
    return () => {
      document.removeEventListener('keydown', onKeyDown, true);
      if (previousFocusRef.current && previousFocusRef.current.isConnected) {
        previousFocusRef.current.focus({ preventScroll: true });
      }
    };
  }, [open, onClose]);

  if (!open) return null;

  return (
    <div
      className={cn(
        'fixed inset-x-0 bottom-0 top-10 z-[var(--z-drawer)] flex p-2',
        side === 'right' ? 'justify-end' : 'justify-start'
      )}
      onMouseDown={(e) => {
        if (e.target === e.currentTarget) onClose();
      }}
    >
      <div
        role="dialog"
        aria-modal="true"
        tabIndex={-1}
        ref={(el) => {
          if (el && !el.contains(document.activeElement)) {
            el.focus({ preventScroll: true });
          }
        }}
        aria-label={
          ariaLabel ?? (typeof title === 'string' ? title : t('drawer.defaultAriaLabel'))
        }
        className={cn(
          'flex h-full flex-col overflow-hidden rounded-[var(--radius-xl)] border border-[var(--border-default)] bg-[var(--bg-elevated)] font-[family-name:var(--font-ui)] text-[var(--fg-primary)] shadow-[var(--shadow-xl)] outline-none',
          widthClassName,
          className
        )}
      >
        <div className="flex h-11 shrink-0 items-center justify-between border-b border-[var(--border-subtle)] px-4">
          <div className="flex min-w-0 items-center gap-2">
            {icon && <span className="shrink-0 text-[var(--sidebar-icon)]">{icon}</span>}
            <h2 className="truncate text-[length:var(--text-base)] font-semibold tracking-tight">
              {title}
            </h2>
          </div>
          <div className="flex shrink-0 items-center gap-1">
            {headerExtra}
            <button
              type="button"
              aria-label={t('drawer.close')}
              title={t('drawer.closeWithShortcut')}
              onClick={onClose}
              className="flex h-7 w-7 cursor-pointer items-center justify-center rounded-[var(--radius-sm)] text-[var(--fg-muted)] transition-colors duration-[var(--duration-fast)] hover:bg-[var(--bg-hover)] hover:text-[var(--fg-primary)]"
            >
              <X className="h-4 w-4" strokeWidth={1.75} />
            </button>
          </div>
        </div>

        <div className={cn('flex min-h-0 flex-1 flex-col', bodyClassName)}>{children}</div>
      </div>
    </div>
  );
}
