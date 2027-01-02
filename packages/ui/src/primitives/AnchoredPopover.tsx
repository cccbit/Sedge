import React, { useEffect, useLayoutEffect, useRef, useState } from 'react';
import { createPortal } from 'react-dom';
import { cn } from './cn';
import { isComposingEvent } from './Kbd';

export interface AnchorRectLike {
  readonly top: number;
  readonly left: number;
  readonly bottom: number;
  readonly right: number;
  readonly width: number;
  readonly height: number;
}

export interface AnchoredPopoverProps {
  readonly open: boolean;
  readonly anchorEl?: HTMLElement | null;
  readonly anchorRect?: AnchorRectLike | null;
  readonly onClose: () => void;
  readonly align?: 'start' | 'end';
  readonly minWidth?: number;
  readonly offset?: number;
  readonly className?: string;
  readonly children: React.ReactNode;
}

/**
 * 通用坐标/元素锚定浮层（Portal 到 body，视口边缘防溢出自动翻转，点击外部或 Esc 逐层关闭）
 * 适用于表格单元格编辑器、自定义坐标右键菜单、非按钮触发的选区浮层等场景。
 */
export const AnchoredPopover: React.FC<AnchoredPopoverProps> = ({
  open,
  anchorEl = null,
  anchorRect = null,
  onClose,
  align = 'start',
  minWidth = 220,
  offset = 4,
  className,
  children,
}) => {
  const popRef = useRef<HTMLDivElement | null>(null);
  const [pos, setPos] = useState<{ top: number; left: number; ready: boolean }>({
    top: 0,
    left: 0,
    ready: false,
  });

  useLayoutEffect(() => {
    if (!open || (!anchorEl && !anchorRect)) {
      setPos((p) => (p.ready ? { ...p, ready: false } : p));
      return;
    }

    const compute = () => {
      const liveRect =
        anchorEl && anchorEl.isConnected ? anchorEl.getBoundingClientRect() : null;
      const rect =
        liveRect && (liveRect.width > 0 || liveRect.height > 0)
          ? liveRect
          : anchorRect
            ? anchorRect
            : null;
      if (!rect) return;

      const pop = popRef.current;
      const popW = pop?.offsetWidth ?? minWidth;
      const popH = pop?.offsetHeight ?? 240;
      const margin = 8;

      let left = align === 'end' ? rect.right - popW : rect.left;
      if (left + popW > window.innerWidth - margin) {
        left = Math.max(margin, window.innerWidth - popW - margin);
      }
      if (left < margin) left = margin;

      const spaceBelow = window.innerHeight - rect.bottom - margin;
      const spaceAbove = rect.top - margin;
      let top = rect.bottom + offset;
      if (spaceBelow < popH && spaceAbove > spaceBelow) {
        top = Math.max(margin, rect.top - popH - offset);
      } else if (top + popH > window.innerHeight - margin) {
        top = Math.max(margin, window.innerHeight - popH - margin);
      }

      setPos((prev) =>
        prev.ready && prev.top === top && prev.left === left ? prev : { top, left, ready: true }
      );
    };

    let scrollRaf: number | null = null;
    const scheduleCompute = () => {
      if (scrollRaf !== null) return;
      scrollRaf = requestAnimationFrame(() => {
        scrollRaf = null;
        compute();
      });
    };

    compute();
    const raf = requestAnimationFrame(compute);
    window.addEventListener('resize', scheduleCompute);
    window.addEventListener('scroll', scheduleCompute, true);
    return () => {
      cancelAnimationFrame(raf);
      if (scrollRaf !== null) cancelAnimationFrame(scrollRaf);
      window.removeEventListener('resize', scheduleCompute);
      window.removeEventListener('scroll', scheduleCompute, true);
    };
  }, [open, anchorEl, anchorRect, align, minWidth, offset]);

  useEffect(() => {
    if (!open) return;
    const onPointerDown = (e: MouseEvent) => {
      const target = e.target as Node | null;
      if (!target) return;
      if (popRef.current?.contains(target)) return;
      if (anchorEl?.contains(target)) return;
      if (target instanceof Element && target.closest('[data-sedge-select-menu]')) return;
      onClose();
    };
    const onKeyDown = (e: KeyboardEvent) => {
      if (e.key === 'Escape' && !isComposingEvent(e)) {
        if (document.querySelector('[data-sedge-select-menu]')) return;
        // 若存在嵌套的多个 AnchoredPopover，仅关闭 DOM 中最后一个（最顶层）
        const allPops = document.querySelectorAll('[data-sedge-anchored-popover]');
        if (allPops.length > 0 && allPops[allPops.length - 1] !== popRef.current) {
          return;
        }
        e.stopPropagation();
        onClose();
      }
    };
    document.addEventListener('mousedown', onPointerDown, true);
    document.addEventListener('keydown', onKeyDown, true);
    return () => {
      document.removeEventListener('mousedown', onPointerDown, true);
      document.removeEventListener('keydown', onKeyDown, true);
    };
  }, [open, anchorEl, onClose]);

  if (!open || (!anchorEl && !anchorRect) || typeof document === 'undefined') return null;

  return createPortal(
    <div
      ref={popRef}
      data-sedge-anchored-popover="true"
      style={{
        position: 'fixed',
        top: pos.top,
        left: pos.left,
        minWidth,
        visibility: pos.ready ? 'visible' : 'hidden',
      }}
      onClick={(e) => e.stopPropagation()}
      onMouseDown={(e) => e.stopPropagation()}
      className={cn(
        'z-[var(--z-popover)] rounded-[var(--radius-lg)] border border-[var(--border-default)] bg-[var(--bg-elevated)] text-[var(--fg-primary)] shadow-[var(--shadow-xl)]',
        className
      )}
    >
      {children}
    </div>,
    document.body
  );
};
