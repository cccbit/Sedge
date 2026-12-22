import React, { useEffect, useLayoutEffect, useRef, useState } from 'react';
import { createPortal } from 'react-dom';
import {
  AlignLeft,
  Calendar,
  CheckSquare,
  CircleDot,
  Clock,
  Globe,
  Hash,
  Link2,
  ListChecks,
  Mail,
  Paperclip,
  Phone,
  Star,
  Tag,
  Type,
} from 'lucide-react';
import type { DatabaseColumnType } from './types';

export const ColumnTypeIcon: React.FC<{
  type: DatabaseColumnType;
  className?: string;
}> = ({ type, className = 'h-3.5 w-3.5 shrink-0 text-[var(--sidebar-icon)]' }) => {
  switch (type) {
    case 'title':
      return <Type className={className} />;
    case 'text':
      return <AlignLeft className={className} />;
    case 'number':
      return <Hash className={className} />;
    case 'select':
      return <Tag className={className} />;
    case 'multi_select':
      return <ListChecks className={className} />;
    case 'status':
      return <CircleDot className={className} />;
    case 'date':
      return <Calendar className={className} />;
    case 'checkbox':
      return <CheckSquare className={className} />;
    case 'url':
      return <Globe className={className} />;
    case 'email':
      return <Mail className={className} />;
    case 'phone':
      return <Phone className={className} />;
    case 'rating':
      return <Star className={className} />;
    case 'created_time':
    case 'updated_time':
      return <Clock className={className} />;
    case 'attachment':
      return <Paperclip className={className} />;
    case 'relation':
      return <Link2 className={className} />;
  }
};

export interface AnchorRectLike {
  top: number;
  left: number;
  bottom: number;
  right: number;
  width: number;
  height: number;
}

export interface AnchoredPopoverProps {
  open: boolean;
  anchorEl: HTMLElement | null;
  anchorRect?: AnchorRectLike | null;
  onClose: () => void;
  align?: 'start' | 'end';
  minWidth?: number;
  className?: string;
  children: React.ReactNode;
}

/**
 * 通用锚定浮层（Portal 到 body，智能防溢出翻转，点击外部或 Esc 关闭）
 */
export const AnchoredPopover: React.FC<AnchoredPopoverProps> = ({
  open,
  anchorEl,
  anchorRect,
  onClose,
  align = 'start',
  minWidth = 220,
  className = '',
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
          : anchorRect && (anchorRect.width > 0 || anchorRect.height > 0)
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
      let top = rect.bottom + 4;
      if (spaceBelow < popH && spaceAbove > spaceBelow) {
        top = Math.max(margin, rect.top - popH - 4);
      } else if (top + popH > window.innerHeight - margin) {
        top = Math.max(margin, window.innerHeight - popH - margin);
      }

      setPos({ top, left, ready: true });
    };

    compute();
    const raf = requestAnimationFrame(compute);
    window.addEventListener('resize', compute);
    window.addEventListener('scroll', compute, true);
    return () => {
      cancelAnimationFrame(raf);
      window.removeEventListener('resize', compute);
      window.removeEventListener('scroll', compute, true);
    };
  }, [open, anchorEl, anchorRect, align, minWidth]);

  useEffect(() => {
    if (!open) return;
    const onPointerDown = (e: MouseEvent) => {
      const target = e.target as Node | null;
      if (!target) return;
      if (popRef.current?.contains(target)) return;
      if (anchorEl?.contains(target)) return;
      onClose();
    };
    const onKeyDown = (e: KeyboardEvent) => {
      if (e.key === 'Escape') {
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
      style={{
        position: 'fixed',
        top: pos.top,
        left: pos.left,
        minWidth,
        visibility: pos.ready ? 'visible' : 'hidden',
      }}
      onClick={(e) => e.stopPropagation()}
      onMouseDown={(e) => e.stopPropagation()}
      className={`z-[80] rounded-xl border border-[var(--border-default)] bg-[var(--bg-elevated)] shadow-xl ${className}`}
    >
      {children}
    </div>,
    document.body
  );
};
