import React from 'react';
import { cn } from './cn';

export interface SegmentedOption<T extends string | number = string> {
  readonly value: T;
  readonly label: React.ReactNode;
  readonly icon?: React.ReactNode;
  readonly count?: number;
  readonly disabled?: boolean;
}

export interface SegmentedControlProps<T extends string | number = string> {
  readonly value: T;
  readonly options: readonly SegmentedOption<T>[];
  readonly onChange: (next: T) => void;
  readonly size?: 'xs' | 'sm' | 'md';
  readonly className?: string;
  readonly ariaLabel?: string;
}

/**
 * 全局统一分段控制器（胶囊切换器）
 * 用于设置页选项切换、视图模式切换、资源分类过滤、源码/正文对比切换等场景。
 */
export function SegmentedControl<T extends string | number = string>({
  value,
  options,
  onChange,
  size = 'md',
  className,
  ariaLabel,
}: SegmentedControlProps<T>) {
  return (
    <div
      role="tablist"
      aria-label={ariaLabel}
      className={cn(
        'inline-flex max-w-full flex-wrap items-center gap-0.5 rounded-[var(--radius-md)] bg-[var(--bg-muted)]/80 p-0.5 select-none',
        className
      )}
    >
      {options.map((opt) => {
        const active = opt.value === value;
        const labelText = typeof opt.label === 'string' ? opt.label : undefined;
        return (
          <button
            key={String(opt.value)}
            type="button"
            role="tab"
            aria-selected={active}
            disabled={opt.disabled}
            title={labelText}
            onClick={() => {
              if (!opt.disabled) onChange(opt.value);
            }}
            className={cn(
              'inline-flex max-w-full items-center justify-center gap-1 rounded-[var(--radius-sm)] whitespace-nowrap transition-colors duration-[var(--duration-fast)]',
              'focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[var(--accent)]',
              opt.disabled ? 'cursor-not-allowed opacity-45' : 'cursor-pointer',
              size === 'xs' && 'min-h-5 px-2 py-0.5 text-[length:var(--text-2xs)]',
              size === 'sm' && 'min-h-6 px-2.5 py-0.5 text-[length:var(--text-xs)]',
              size === 'md' && 'min-h-7 px-3 py-0.5 text-[length:var(--text-sm)]',
              active
                ? 'bg-[var(--bg-elevated)] font-medium text-[var(--fg-primary)] shadow-[var(--shadow-xs)]'
                : 'text-[var(--fg-secondary)] hover:text-[var(--fg-primary)]'
            )}
          >
            {opt.icon && <span className="shrink-0">{opt.icon}</span>}
            <span className="truncate">{opt.label}</span>
            {typeof opt.count === 'number' && (
              <span className="text-[length:var(--text-2xs)] tabular-nums text-[var(--fg-muted)]">
                {opt.count}
              </span>
            )}
          </button>
        );
      })}
    </div>
  );
}
