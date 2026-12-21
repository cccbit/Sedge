import React, { useEffect, useMemo, useRef, useState } from 'react';
import { Check, ChevronDown } from 'lucide-react';
import { cn } from './cn';

export interface SelectOption<T extends string = string> {
  readonly value: T;
  readonly label: string;
  readonly description?: string;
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
 * 统一设计风格的自定义下拉选择器（替代原生 select/option 弹出层）
 */
export function Select<T extends string = string>({
  value,
  options,
  onChange,
  placeholder = '请选择',
  disabled = false,
  size = 'md',
  variant = 'default',
  align = 'right',
  className,
  menuClassName,
  ariaLabel,
}: SelectProps<T>) {
  const [open, setOpen] = useState(false);
  const [openUp, setOpenUp] = useState(false);
  const rootRef = useRef<HTMLDivElement | null>(null);
  const menuRef = useRef<HTMLDivElement | null>(null);

  const selectedOption = useMemo(
    () => options.find((opt) => opt.value === value) ?? null,
    [options, value]
  );

  useEffect(() => {
    if (!open) return;

    const el = rootRef.current;
    if (el) {
      const rect = el.getBoundingClientRect();
      const estimatedMenuHeight = Math.min(options.length * 32 + 12, 260);
      setOpenUp(window.innerHeight - rect.bottom < estimatedMenuHeight && rect.top > estimatedMenuHeight);
    }

    const onPointerDown = (e: MouseEvent) => {
      if (rootRef.current && !rootRef.current.contains(e.target as Node)) {
        setOpen(false);
      }
    };
    const onKeyDown = (e: KeyboardEvent) => {
      if (e.key === 'Escape') {
        setOpen(false);
      }
    };
    window.addEventListener('mousedown', onPointerDown);
    window.addEventListener('keydown', onKeyDown);
    return () => {
      window.removeEventListener('mousedown', onPointerDown);
      window.removeEventListener('keydown', onKeyDown);
    };
  }, [open, options.length]);

  useEffect(() => {
    if (!open || !menuRef.current) return;
    const activeBtn = menuRef.current.querySelector<HTMLElement>('[data-selected="true"]');
    activeBtn?.scrollIntoView({ block: 'nearest' });
  }, [open]);

  return (
    <div ref={rootRef} className={cn('relative inline-flex', className)}>
      <button
        type="button"
        disabled={disabled}
        aria-haspopup="listbox"
        aria-expanded={open}
        aria-label={ariaLabel}
        onClick={() => {
          if (!disabled) setOpen((v) => !v);
        }}
        className={cn(
          'inline-flex w-full items-center justify-between gap-2 whitespace-nowrap font-normal transition-colors cursor-pointer select-none',
          'focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[var(--accent-soft)]',
          'disabled:cursor-not-allowed disabled:opacity-50',
          size === 'sm' ? 'h-6 rounded-md px-2 text-[11.5px]' : 'h-8 rounded-lg px-3 text-[0.8125rem]',
          variant === 'default'
            ? cn(
                'border bg-[var(--bg-surface)] text-[var(--fg-primary)]',
                open
                  ? 'border-[var(--accent)] bg-[var(--bg-elevated)] shadow-xs'
                  : 'border-[var(--border-default)] hover:bg-[var(--bg-hover)]'
              )
            : cn(
                'border border-transparent bg-transparent text-[var(--fg-primary)]',
                open ? 'bg-[var(--bg-hover)]' : 'hover:bg-[var(--bg-hover)]'
              )
        )}
      >
        <span className={cn('truncate', !selectedOption && 'text-[var(--fg-muted)]')}>
          {selectedOption ? selectedOption.label : placeholder}
        </span>
        <ChevronDown
          className={cn(
            'shrink-0 text-[var(--fg-muted)] transition-transform duration-150',
            size === 'sm' ? 'h-3 w-3' : 'h-3.5 w-3.5',
            open && 'rotate-180 text-[var(--fg-primary)]'
          )}
        />
      </button>

      {open && (
        <div
          ref={menuRef}
          role="listbox"
          className={cn(
            'sedge-scroll absolute z-50 max-h-[260px] min-w-full overflow-y-auto rounded-xl border border-[var(--border-default)] bg-[var(--bg-elevated)] p-1 text-[var(--fg-primary)] shadow-xl',
            openUp ? 'bottom-full mb-1.5' : 'top-full mt-1.5',
            align === 'right' ? 'right-0' : 'left-0',
            menuClassName
          )}
        >
          {options.map((opt) => {
            const isSelected = opt.value === value;
            return (
              <button
                key={opt.value}
                type="button"
                role="option"
                aria-selected={isSelected}
                data-selected={isSelected ? 'true' : 'false'}
                onClick={() => {
                  onChange(opt.value);
                  setOpen(false);
                }}
                className={cn(
                  'flex w-full items-center justify-between gap-3 rounded-lg px-2.5 text-left transition-colors cursor-pointer',
                  size === 'sm' ? 'py-1 text-xs' : 'py-1.5 text-[0.8125rem]',
                  isSelected
                    ? 'bg-[var(--accent-soft)] font-medium text-[var(--accent)]'
                    : 'text-[var(--fg-primary)] hover:bg-[var(--bg-hover)]'
                )}
              >
                <div className="min-w-0 flex-1">
                  <div className="truncate">{opt.label}</div>
                  {opt.description && (
                    <div className="truncate text-[11px] font-normal text-[var(--fg-muted)]">
                      {opt.description}
                    </div>
                  )}
                </div>
                {isSelected && <Check className="h-3.5 w-3.5 shrink-0 text-[var(--accent)]" />}
              </button>
            );
          })}
        </div>
      )}
    </div>
  );
}
