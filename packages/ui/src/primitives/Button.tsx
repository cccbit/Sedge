import React from 'react';
import { Loader2 } from 'lucide-react';
import { cn } from './cn';
import { formatShortcutDisplay } from './Kbd';

export interface ButtonProps extends React.ButtonHTMLAttributes<HTMLButtonElement> {
  variant?: 'primary' | 'secondary' | 'ghost' | 'danger' | 'danger-outline';
  size?: 'xs' | 'sm' | 'md' | 'icon';
  /** 异步加载防重入态：自动禁用并显示内置转圈指示器 */
  loading?: boolean;
  /** 工具栏开关类按钮的当前激活态 */
  active?: boolean;
}

export const Button = React.forwardRef<HTMLButtonElement, ButtonProps>(
  (
    {
      className,
      variant = 'secondary',
      size = 'sm',
      type = 'button',
      loading = false,
      active = false,
      disabled,
      children,
      ...props
    },
    ref
  ) => {
    const isDisabled = Boolean(disabled || loading);
    return (
      <button
        ref={ref}
        type={type}
        disabled={isDisabled}
        aria-busy={loading || undefined}
        aria-pressed={active ? true : undefined}
        className={cn(
          'inline-flex items-center justify-center gap-1.5 font-medium transition-colors duration-[var(--duration-fast)]',
          'focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[var(--accent)] focus-visible:ring-offset-1 focus-visible:ring-offset-[var(--bg-surface)]',
          'disabled:pointer-events-none disabled:opacity-45 cursor-pointer select-none',
          variant === 'primary' &&
            'bg-[var(--accent)] text-[var(--accent-fg)] hover:bg-[var(--accent-hover)] active:opacity-90 shadow-[var(--shadow-xs)]',
          variant === 'secondary' &&
            cn(
              'border border-[var(--border-default)] bg-[var(--bg-surface)] text-[var(--fg-primary)] hover:bg-[var(--bg-hover)] active:bg-[var(--bg-active)] shadow-[var(--shadow-xs)]',
              active && 'border-[var(--accent)] bg-[var(--accent-soft)] text-[var(--accent)]'
            ),
          variant === 'ghost' &&
            cn(
              'bg-transparent text-[var(--fg-secondary)] hover:bg-[var(--bg-hover)] hover:text-[var(--fg-primary)] active:bg-[var(--bg-active)]',
              active && 'bg-[var(--bg-active)] text-[var(--fg-primary)]'
            ),
          variant === 'danger' &&
            'bg-[var(--danger-soft)] text-[var(--danger)] hover:bg-[var(--danger)] hover:text-white active:opacity-90',
          variant === 'danger-outline' &&
            'border border-[var(--danger-border)] bg-[var(--bg-surface)] text-[var(--danger)] hover:bg-[var(--danger-soft)] active:opacity-90',
          size === 'xs' && 'min-h-6 rounded-[var(--radius-sm)] px-2 py-0.5 text-[length:var(--text-xs)] whitespace-nowrap',
          size === 'sm' && 'min-h-7 rounded-[var(--radius-sm)] px-2.5 py-1 text-[length:var(--text-sm)] whitespace-nowrap',
          size === 'md' && 'min-h-8 rounded-[var(--radius-md)] px-3.5 py-1 text-[length:var(--text-sm)] whitespace-nowrap',
          size === 'icon' && 'h-7 w-7 shrink-0 rounded-[var(--radius-sm)] p-0',
          className
        )}
        {...props}
      >
        {loading && <Loader2 className="h-3.5 w-3.5 shrink-0 animate-spin" />}
        {children}
      </button>
    );
  }
);
Button.displayName = 'Button';

export interface IconButtonProps
  extends Omit<React.ButtonHTMLAttributes<HTMLButtonElement>, 'aria-label'> {
  /** 必填动作名称：自动同步给 aria-label 与悬停 Tooltip，彻底杜绝无标签图标按钮 */
  readonly label: string;
  /** 可选快捷键（如 "mod+z"），自动按操作系统格式化并展示在 Tooltip 次级提示中 */
  readonly shortcut?: string;
  readonly hideTooltip?: boolean;
  readonly variant?: 'ghost' | 'secondary' | 'danger';
  readonly size?: 'xs' | 'sm' | 'md';
  readonly active?: boolean;
  readonly loading?: boolean;
}

/**
 * 统一纯图标按钮：强制绑定无障碍标签与悬停提示（含快捷键自动解析）
 */
export const IconButton = React.forwardRef<HTMLButtonElement, IconButtonProps>(
  (
    {
      label,
      shortcut,
      hideTooltip = false,
      variant = 'ghost',
      size = 'sm',
      active = false,
      loading = false,
      disabled,
      title,
      className,
      type = 'button',
      children,
      ...props
    },
    ref
  ) => {
    const isDisabled = Boolean(disabled || loading);
    const computedTooltip =
      title ??
      (hideTooltip
        ? undefined
        : shortcut
          ? `${label} (${formatShortcutDisplay(shortcut)})`
          : label);

    return (
      <button
        ref={ref}
        type={type}
        disabled={isDisabled}
        aria-label={label}
        aria-busy={loading || undefined}
        aria-pressed={active ? true : undefined}
        title={computedTooltip}
        className={cn(
          'inline-flex shrink-0 items-center justify-center transition-colors duration-[var(--duration-fast)]',
          'focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[var(--accent)]',
          'disabled:pointer-events-none disabled:opacity-40 cursor-pointer select-none',
          size === 'xs' && 'h-6 w-6 rounded-[var(--radius-sm)]',
          size === 'sm' && 'h-7 w-7 rounded-[var(--radius-sm)]',
          size === 'md' && 'h-8 w-8 rounded-[var(--radius-md)]',
          variant === 'ghost' &&
            cn(
              'text-[var(--fg-secondary)] hover:bg-[var(--bg-hover)] hover:text-[var(--fg-primary)] active:bg-[var(--bg-active)]',
              active && 'bg-[var(--bg-active)] text-[var(--fg-primary)]'
            ),
          variant === 'secondary' &&
            cn(
              'border border-[var(--border-default)] bg-[var(--bg-surface)] text-[var(--fg-primary)] hover:bg-[var(--bg-hover)] active:bg-[var(--bg-active)] shadow-[var(--shadow-xs)]',
              active && 'border-[var(--accent)] bg-[var(--accent-soft)] text-[var(--accent)]'
            ),
          variant === 'danger' &&
            'text-[var(--danger)] hover:bg-[var(--danger-soft)] active:opacity-90',
          className
        )}
        {...props}
      >
        {loading ? <Loader2 className="h-3.5 w-3.5 animate-spin" /> : children}
      </button>
    );
  }
);
IconButton.displayName = 'IconButton';
