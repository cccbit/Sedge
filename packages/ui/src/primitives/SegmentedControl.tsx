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
        'inline-flex items-center gap-0.5 rounded-[var(--radius-md)] bg-[var(--bg-muted)]/80 p-0.5 select-none',
        className
      )}
    >
      {options.map((opt) => {
        const active = opt.value === value;
        return (
          <button
            key={String(opt.value)}
            type="button"
            role="tab"
            aria-selected={active}
            disabled={opt.disabled}
            onClick={() => {
              if (!opt.disabled) onChange(opt.value);
            }}
            className={cn(
              'inline-flex items-center justify-center gap-1 rounded-[var(--radius-sm)] transition-colors duration-[var(--duration-fast)]',
              'focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[var(--accent)]',
              opt.disabled ? 'cursor-not-allowed opacity-45' : 'cursor-pointer',
              size === 'xs' && 'h-5 px-2 text-[length:var(--text-2xs)]',
              size === 'sm' && 'h-6 px-2.5 text-[length:var(--text-xs)]',
              size === 'md' && 'h-7 px-3 text-[length:var(--text-sm)]',
              active
                ? 'bg-[var(--bg-elevated)] font-medium text-[var(--fg-primary)] shadow-[var(--shadow-xs)]'
                : 'text-[var(--fg-secondary)] hover:text-[var(--fg-primary)]'
            )}
          >
            {opt.icon && <span className="shrink-0">{opt.icon}</span>}
            <span>{opt.label}</span>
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
