import React, { useEffect, useLayoutEffect, useMemo, useRef, useState } from 'react';
import { createPortal } from 'react-dom';
import { Check, ChevronDown } from 'lucide-react';
import { useTranslation } from '@sedge/i18n';
import { cn } from './cn';
import { isComposingEvent } from './Kbd';

export interface SelectOption<T extends string = string> {
  readonly value: T;
  readonly label: string;
  readonly description?: string;
  readonly icon?: React.ReactNode;
  readonly group?: string;
  readonly disabled?: boolean;
}

export interface SelectProps<T extends string = string> {
  readonly value: T;
  readonly options: readonly SelectOption<T>[];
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
 * 全局统一自定义下拉选择器（Portal 渲染防裁剪、视口防溢出翻转、支持分组/图标/禁用项与键盘上下键选择）
 * 彻底替代原生 <select> 以及模块重复造轮子的下拉框。
 */
export function Select<T extends string = string>({
  value,
  options,
  onChange,
  placeholder,
  disabled = false,
  size = 'md',
  variant = 'default',
  align = 'left',
  className,
  menuClassName,
  ariaLabel,
}: SelectProps<T>) {
  const { t } = useTranslation('ui');
  const resolvedPlaceholder = placeholder ?? t('select.placeholder');
  const [open, setOpen] = useState(false);
  const [highlightIdx, setHighlightIdx] = useState<number>(-1);
  const triggerRef = useRef<HTMLButtonElement | null>(null);
  const menuRef = useRef<HTMLDivElement | null>(null);
  const [pos, setPos] = useState<{
    top: number;
    left: number;
    minWidth: number;
    ready: boolean;
  }>({
    top: 0,
    left: 0,
    minWidth: 0,
    ready: false,
  });

  const selectedOption = useMemo(
    () => options.find((opt) => opt.value === value) ?? null,
    [options, value]
  );

  useEffect(() => {
    if (!open) return;
    const currentIdx = options.findIndex((opt) => opt.value === value && !opt.disabled);
    const firstEnabled = options.findIndex((opt) => !opt.disabled);
    setHighlightIdx(currentIdx >= 0 ? currentIdx : firstEnabled);
  }, [open, options, value]);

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

    const moveHighlight = (step: 1 | -1) => {
      if (options.length === 0) return;
      setHighlightIdx((prev) => {
        let next = prev;
        for (let i = 0; i < options.length; i++) {
          next = (next + step + options.length) % options.length;
          if (!options[next]?.disabled) return next;
        }
        return prev;
      });
    };

    const onPointerDown = (e: MouseEvent) => {
      const target = e.target as Node | null;
      if (!target) return;
      if (triggerRef.current?.contains(target)) return;
      if (menuRef.current?.contains(target)) return;
      setOpen(false);
    };

    const onKeyDown = (e: KeyboardEvent) => {
      if (isComposingEvent(e)) return;
      if (e.key === 'Escape') {
        e.preventDefault();
        e.stopPropagation();
        setOpen(false);
        triggerRef.current?.focus({ preventScroll: true });
      } else if (e.key === 'ArrowDown') {
        e.preventDefault();
        moveHighlight(1);
      } else if (e.key === 'ArrowUp') {
        e.preventDefault();
        moveHighlight(-1);
      } else if (e.key === 'Enter' || e.key === ' ') {
        const opt = options[highlightIdx];
        if (opt && !opt.disabled) {
          e.preventDefault();
          e.stopPropagation();
          onChange(opt.value);
          setOpen(false);
          triggerRef.current?.focus({ preventScroll: true });
        }
      }
    };

    document.addEventListener('mousedown', onPointerDown, true);
    document.addEventListener('keydown', onKeyDown, true);
    return () => {
      document.removeEventListener('mousedown', onPointerDown, true);
      document.removeEventListener('keydown', onKeyDown, true);
    };
  }, [open, options, highlightIdx, onChange]);

  useEffect(() => {
    if (!open || !menuRef.current) return;
    const target =
      menuRef.current.querySelector<HTMLElement>('[data-highlighted="true"]') ??
      menuRef.current.querySelector<HTMLElement>('[data-selected="true"]');
    target?.scrollIntoView({ block: 'nearest' });
  }, [open, highlightIdx]);

  return (
    <div className={cn('relative inline-flex', className)}>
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
        onKeyDown={(e) => {
          if (disabled || isComposingEvent(e)) return;
          if (!open && (e.key === 'ArrowDown' || e.key === 'ArrowUp')) {
            e.preventDefault();
            setOpen(true);
          }
        }}
        className={cn(
          'inline-flex w-full items-center justify-between gap-2 whitespace-nowrap font-normal transition-colors duration-[var(--duration-fast)] cursor-pointer select-none',
          'focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[var(--accent-soft)]',
          'disabled:cursor-not-allowed disabled:opacity-50',
          size === 'sm'
            ? variant === 'ghost'
              ? 'h-6 rounded-[var(--radius-sm)] px-1.5 text-[length:var(--text-xs)]'
              : 'h-7 rounded-[var(--radius-sm)] px-2 text-[length:var(--text-xs)]'
            : 'h-8 rounded-[var(--radius-md)] px-3 text-[length:var(--text-sm)]',
          variant === 'default'
            ? cn(
                'border bg-[var(--bg-surface)] text-[var(--fg-primary)]',
                open
                  ? 'border-[var(--accent)] bg-[var(--bg-elevated)] shadow-[var(--shadow-xs)]'
                  : 'border-[var(--border-default)] hover:bg-[var(--bg-hover)]'
              )
            : cn(
                'border border-transparent bg-transparent text-[var(--fg-primary)]',
                open ? 'bg-[var(--bg-hover)]' : 'hover:bg-[var(--bg-hover)]'
              )
        )}
      >
        <span
          className={cn(
            'inline-flex min-w-0 items-center gap-2 truncate',
            !selectedOption && 'text-[var(--fg-muted)]'
          )}
        >
          {selectedOption?.icon && <span className="shrink-0">{selectedOption.icon}</span>}
          <span className="truncate">
            {selectedOption ? selectedOption.label : resolvedPlaceholder}
          </span>
        </span>
        <ChevronDown
          className={cn(
            'shrink-0 text-[var(--fg-muted)] transition-transform duration-[var(--duration-normal)]',
            size === 'sm' ? 'h-3 w-3' : 'h-3.5 w-3.5',
            open && 'rotate-180 text-[var(--fg-primary)]'
          )}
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
            className={cn(
              'sedge-scroll z-[var(--z-popover)] max-h-[260px] max-w-[calc(100vw-16px)] overflow-y-auto rounded-[var(--radius-lg)] border border-[var(--border-default)] bg-[var(--bg-elevated)] p-1 font-[family-name:var(--font-ui)] text-[var(--fg-primary)] shadow-[var(--shadow-lg)]',
              menuClassName
            )}
          >
            {options.map((opt, idx) => {
              const isSelected = opt.value === value;
              const isHighlighted = idx === highlightIdx;
              const prevGroup = idx > 0 ? options[idx - 1]?.group : undefined;
              const showGroupHeader = Boolean(opt.group && opt.group !== prevGroup);
              return (
                <React.Fragment key={opt.value}>
                  {showGroupHeader && (
                    <div
                      className={cn(
                        'px-2.5 pb-1 text-[length:var(--text-2xs)] font-medium text-[var(--fg-muted)]',
                        idx > 0 ? 'mt-1 border-t border-[var(--border-subtle)] pt-1.5' : 'pt-1'
                      )}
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
                    data-highlighted={isHighlighted ? 'true' : 'false'}
                    onMouseEnter={() => {
                      if (!opt.disabled) setHighlightIdx(idx);
                    }}
                    onClick={() => {
                      if (opt.disabled) return;
                      onChange(opt.value);
                      setOpen(false);
                      triggerRef.current?.focus({ preventScroll: true });
                    }}
                    className={cn(
                      'flex w-full items-center justify-between gap-3 rounded-[var(--radius-sm)] px-2.5 text-left transition-colors duration-[var(--duration-fast)]',
                      size === 'sm'
                        ? 'py-1 text-[length:var(--text-xs)]'
                        : 'py-1.5 text-[length:var(--text-sm)]',
                      opt.disabled
                        ? 'cursor-not-allowed text-[var(--fg-muted)] opacity-45'
                        : isSelected
                          ? 'cursor-pointer bg-[var(--accent-soft)] font-medium text-[var(--accent)]'
                          : isHighlighted
                            ? 'cursor-pointer bg-[var(--bg-hover)] text-[var(--fg-primary)]'
                            : 'cursor-pointer text-[var(--fg-primary)] hover:bg-[var(--bg-hover)]'
                    )}
                  >
                    <div className="flex min-w-0 flex-1 items-center gap-2">
                      {opt.icon && <span className="shrink-0">{opt.icon}</span>}
                      <div className="min-w-0 flex-1">
                        <div className="truncate">{opt.label}</div>
                        {opt.description && (
                          <div className="truncate text-[length:var(--text-2xs)] font-normal text-[var(--fg-muted)]">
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
    </div>
  );
}
