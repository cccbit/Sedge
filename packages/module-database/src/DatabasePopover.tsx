import React, { useEffect, useLayoutEffect, useMemo, useRef, useState } from 'react';
import { createPortal } from 'react-dom';
import {
  Calendar,
  Check,
  CheckSquare,
  ChevronDown,
  CircleChevronDown,
  CircleDot,
  Clock,
  Coins,
  Gauge,
  Globe,
  Hash,
  Link2,
  ListChecks,
  ListOrdered,
  Mail,
  MapPin,
  Paperclip,
  Phone,
  QrCode,
  Sigma,
  Star,
} from 'lucide-react';
import type { DatabaseColumnType } from './types';

const TextTypeIcon: React.FC<{ className?: string }> = ({ className }) => (
  <svg
    viewBox='0 0 24 24'
    fill='none'
    stroke='currentColor'
    strokeWidth='2'
    strokeLinecap='round'
    strokeLinejoin='round'
    className={className}
    aria-hidden='true'
  >
    <path d='M3.5 18 7.5 6l4 12' />
    <path d='M4.9 14h5.2' />
    <path d='M14.5 7.5h6' />
    <path d='M15.5 12h5' />
    <path d='M17 16.5h3.5' />
  </svg>
);

export const ColumnTypeIcon: React.FC<{
  type: DatabaseColumnType;
  className?: string;
}> = ({ type, className = 'h-3.5 w-3.5 shrink-0 text-[var(--sidebar-icon)]' }) => {
  switch (type) {
    case 'title':
    case 'text':
      return <TextTypeIcon className={className} />;
    case 'number':
      return <Hash className={className} />;
    case 'select':
      return <CircleChevronDown className={className} />;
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
    case 'formula':
      return <Sigma className={className} />;
    case 'auto_number':
      return <ListOrdered className={className} />;
    case 'location':
      return <MapPin className={className} />;
    case 'barcode':
      return <QrCode className={className} />;
    case 'progress':
      return <Gauge className={className} />;
    case 'currency':
      return <Coins className={className} />;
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
      if (target instanceof Element && target.closest('[data-sedge-select-menu]')) return;
      onClose();
    };
    const onKeyDown = (e: KeyboardEvent) => {
      if (e.key === 'Escape') {
        if (document.querySelector('[data-sedge-select-menu]')) return;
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

export interface DatabaseSelectOption<T extends string = string> {
  readonly value: T;
  readonly label: string;
  readonly description?: string;
  readonly icon?: React.ReactNode;
  readonly group?: string;
  readonly disabled?: boolean;
}

export interface DatabaseSelectProps<T extends string = string> {
  readonly value: T;
  readonly options: readonly DatabaseSelectOption<T>[];
  readonly onChange: (value: T) => void;
  readonly placeholder?: string;
  readonly disabled?: boolean;
  readonly size?: 'sm' | 'md';
  readonly variant?: 'default' | 'ghost';
  readonly align?: 'left' | 'right';
  readonly className?: string;
  readonly menuClassName?: string;
  readonly ariaLabel?: string;
}

/**
 * 与软件统一 Select 组件样式一致的自定义下拉选择器（Portal 渲染，支持在浮层内嵌套使用）
 */
export function DatabaseSelect<T extends string = string>({
  value,
  options,
  onChange,
  placeholder = '请选择',
  disabled = false,
  size = 'md',
  variant = 'default',
  align = 'left',
  className = '',
  menuClassName = '',
  ariaLabel,
}: DatabaseSelectProps<T>) {
  const [open, setOpen] = useState(false);
  const triggerRef = useRef<HTMLButtonElement | null>(null);
  const menuRef = useRef<HTMLDivElement | null>(null);
  const [pos, setPos] = useState<{ top: number; left: number; minWidth: number; ready: boolean }>({
    top: 0,
    left: 0,
    minWidth: 0,
    ready: false,
  });

  const selectedOption = useMemo(
    () => options.find((opt) => opt.value === value) ?? null,
    [options, value]
  );

  useLayoutEffect(() => {
    if (!open || !triggerRef.current) {
      setPos((p) => (p.ready ? { ...p, ready: false } : p));
      return;
    }

    const compute = () => {
      const trigger = triggerRef.current;
      if (!trigger || !trigger.isConnected) return;
      const rect = trigger.getBoundingClientRect();
      const menu = menuRef.current;
      const minW = Math.max(rect.width, 120);
      const menuW = Math.max(menu?.offsetWidth ?? 0, minW);
      const menuH = menu?.offsetHeight ?? Math.min(options.length * 34 + 10, 260);
      const margin = 8;

      let left = align === 'right' ? rect.right - menuW : rect.left;
      if (left + menuW > window.innerWidth - margin) {
        left = Math.max(margin, window.innerWidth - menuW - margin);
      }
      if (left < margin) left = margin;

      const spaceBelow = window.innerHeight - rect.bottom - margin;
      const spaceAbove = rect.top - margin;
      let top = rect.bottom + 4;
      if (spaceBelow < menuH && spaceAbove > spaceBelow) {
        top = Math.max(margin, rect.top - menuH - 4);
      } else if (top + menuH > window.innerHeight - margin) {
        top = Math.max(margin, window.innerHeight - menuH - margin);
      }

      setPos({ top, left, minWidth: minW, ready: true });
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
  }, [open, align, options.length]);

  useEffect(() => {
    if (!open) return;
    const onPointerDown = (e: MouseEvent) => {
      const target = e.target as Node | null;
      if (!target) return;
      if (triggerRef.current?.contains(target)) return;
      if (menuRef.current?.contains(target)) return;
      setOpen(false);
    };
    const onKeyDown = (e: KeyboardEvent) => {
      if (e.key === 'Escape') {
        e.stopPropagation();
        setOpen(false);
      }
    };
    document.addEventListener('mousedown', onPointerDown, true);
    document.addEventListener('keydown', onKeyDown, true);
    return () => {
      document.removeEventListener('mousedown', onPointerDown, true);
      document.removeEventListener('keydown', onKeyDown, true);
    };
  }, [open]);

  useEffect(() => {
    if (!open || !menuRef.current) return;
    const activeBtn = menuRef.current.querySelector<HTMLElement>('[data-selected="true"]');
    activeBtn?.scrollIntoView({ block: 'nearest' });
  }, [open]);

  const triggerSizeClass =
    size === 'sm'
      ? variant === 'ghost'
        ? 'h-6 rounded-md px-1.5 text-[0.875em]'
        : 'h-7 rounded-lg px-2 text-sm'
      : 'h-8 rounded-lg px-2.5 text-sm';

  const triggerVariantClass =
    variant === 'default'
      ? open
        ? 'border border-[var(--accent)] bg-[var(--bg-elevated)] text-[var(--fg-primary)] shadow-xs'
        : 'border border-[var(--border-default)] bg-[var(--bg-surface)] text-[var(--fg-primary)] hover:bg-[var(--bg-hover)]'
      : 'border border-transparent bg-transparent text-[var(--fg-primary)] hover:bg-[var(--bg-hover)]';

  return (
    <>
      <button
        ref={triggerRef}
        type="button"
        disabled={disabled}
        aria-haspopup="listbox"
        aria-expanded={open}
        aria-label={ariaLabel}
        onClick={(e) => {
          e.stopPropagation();
          if (!disabled) setOpen((v) => !v);
        }}
        className={`inline-flex items-center justify-between gap-1.5 whitespace-nowrap font-normal transition-colors cursor-pointer select-none focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[var(--accent-soft)] disabled:cursor-not-allowed disabled:opacity-50 ${triggerSizeClass} ${triggerVariantClass} ${className}`}
      >
        <span className={`inline-flex min-w-0 items-center gap-2 truncate ${!selectedOption ? 'text-[var(--fg-muted)]' : ''}`}>
          {selectedOption?.icon && <span className="shrink-0">{selectedOption.icon}</span>}
          <span className="truncate">{selectedOption ? selectedOption.label : placeholder}</span>
        </span>
        <ChevronDown
          className={`shrink-0 text-[var(--fg-muted)] transition-transform duration-150 ${
            size === 'sm' ? 'h-3 w-3' : 'h-3.5 w-3.5'
          } ${open ? 'rotate-180 text-[var(--fg-primary)]' : ''}`}
        />
      </button>

      {open &&
        typeof document !== 'undefined' &&
        createPortal(
          <div
            ref={menuRef}
            role="listbox"
            data-sedge-select-menu="true"
            style={{
              position: 'fixed',
              top: pos.top,
              left: pos.left,
              minWidth: pos.minWidth,
              visibility: pos.ready ? 'visible' : 'hidden',
            }}
            onClick={(e) => e.stopPropagation()}
            onMouseDown={(e) => e.stopPropagation()}
            className={`sedge-scroll z-[100] max-h-[260px] overflow-y-auto rounded-xl border border-[var(--border-default)] bg-[var(--bg-elevated)] p-1 text-[var(--fg-primary)] shadow-xl ${menuClassName}`}
          >
            {options.map((opt, idx) => {
              const isSelected = opt.value === value;
              const prevGroup = idx > 0 ? options[idx - 1]?.group : undefined;
              const showGroupHeader = Boolean(opt.group && opt.group !== prevGroup);
              return (
                <React.Fragment key={opt.value}>
                  {showGroupHeader && (
                    <div
                      className={`px-2.5 pb-1 text-[11px] font-medium text-[var(--fg-muted)] ${
                        idx > 0 ? 'mt-1.5 border-t border-[var(--border-subtle)] pt-2' : 'pt-1'
                      }`}
                    >
                      {opt.group}
                    </div>
                  )}
                  <button
                    type="button"
                    role="option"
                    disabled={opt.disabled}
                    aria-selected={isSelected}
                    aria-disabled={opt.disabled || undefined}
                    data-selected={isSelected ? 'true' : 'false'}
                    onClick={() => {
                      if (opt.disabled) return;
                      onChange(opt.value);
                      setOpen(false);
                    }}
                    className={`flex w-full items-center justify-between gap-3 rounded-lg px-2.5 py-1.5 text-left text-sm transition-colors ${
                      opt.disabled
                        ? 'cursor-not-allowed text-[var(--fg-muted)] opacity-45'
                        : isSelected
                          ? 'cursor-pointer bg-[var(--accent-soft)] font-medium text-[var(--accent)]'
                          : 'cursor-pointer text-[var(--fg-primary)] hover:bg-[var(--bg-hover)]'
                    }`}
                  >
                    <div className="flex min-w-0 flex-1 items-center gap-2">
                      {opt.icon && <span className="shrink-0">{opt.icon}</span>}
                      <div className="min-w-0 flex-1">
                        <div className="truncate">{opt.label}</div>
                        {opt.description && (
                          <div className="truncate text-[0.8125em] font-normal text-[var(--fg-muted)]">
                            {opt.description}
                          </div>
                        )}
                      </div>
                    </div>
                    {isSelected && <Check className="h-3.5 w-3.5 shrink-0 text-[var(--accent)]" />}
                  </button>
                </React.Fragment>
              );
            })}
          </div>,
          document.body
        )}
    </>
  );
}
