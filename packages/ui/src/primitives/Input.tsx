import React, { useEffect, useState } from 'react';
import {
  AlertCircle,
  AlertTriangle,
  CheckCircle2,
  Info,
  Loader2,
  X,
} from 'lucide-react';
import { useTranslation } from '@sedge/i18n';
import { cn } from './cn';

export interface InputProps extends React.InputHTMLAttributes<HTMLInputElement> {
  readonly uiSize?: 'sm' | 'md';
}

export const Input = React.forwardRef<HTMLInputElement, InputProps>(
  ({ className, uiSize = 'md', ...props }, ref) => (
    <input
      ref={ref}
      className={cn(
        'w-full rounded-[var(--radius-md)] border border-[var(--border-default)] bg-[var(--bg-surface)] px-2.5 text-[length:var(--text-sm)] text-[var(--fg-primary)]',
        'placeholder:text-[var(--fg-muted)] transition-colors duration-[var(--duration-fast)]',
        'focus-visible:outline-none focus-visible:border-[var(--accent)] focus-visible:ring-2 focus-visible:ring-[var(--accent-soft)]',
        'disabled:cursor-not-allowed disabled:opacity-50',
        uiSize === 'sm' ? 'h-7 text-[length:var(--text-xs)]' : 'h-8',
        className
      )}
      {...props}
    />
  )
);
Input.displayName = 'Input';

export const Textarea = React.forwardRef<
  HTMLTextAreaElement,
  React.TextareaHTMLAttributes<HTMLTextAreaElement>
>(({ className, ...props }, ref) => (
  <textarea
    ref={ref}
    className={cn(
      'w-full rounded-[var(--radius-md)] border border-[var(--border-default)] bg-[var(--bg-surface)] p-2.5 text-[length:var(--text-sm)] text-[var(--fg-primary)]',
      'placeholder:text-[var(--fg-muted)] transition-colors duration-[var(--duration-fast)]',
      'focus-visible:outline-none focus-visible:border-[var(--accent)] focus-visible:ring-2 focus-visible:ring-[var(--accent-soft)]',
      'disabled:cursor-not-allowed disabled:opacity-50',
      className
    )}
    {...props}
  />
));
Textarea.displayName = 'Textarea';

export type BadgeTone = 'neutral' | 'accent' | 'success' | 'warning' | 'danger' | 'info';

export function Badge({
  className,
  children,
  tone = 'neutral',
}: {
  readonly className?: string;
  readonly children: React.ReactNode;
  readonly tone?: BadgeTone;
}) {
  return (
    <span
      className={cn(
        'inline-flex items-center gap-1 rounded-[var(--radius-xs)] px-1.5 py-0.5 text-[length:var(--text-2xs)] font-medium leading-none select-none',
        tone === 'neutral' && 'bg-[var(--bg-muted)] text-[var(--fg-secondary)]',
        tone === 'accent' && 'bg-[var(--accent-soft)] text-[var(--accent)]',
        tone === 'success' && 'bg-[var(--success-soft)] text-[var(--success)]',
        tone === 'warning' && 'bg-[var(--warning-soft)] text-[var(--warning)]',
        tone === 'danger' && 'bg-[var(--danger-soft)] text-[var(--danger)]',
        tone === 'info' && 'bg-[var(--info-soft)] text-[var(--info)]',
        className
      )}
    >
      {children}
    </span>
  );
}

export function Skeleton({ className }: { readonly className?: string }) {
  return (
    <div
      className={cn(
        'animate-pulse rounded-[var(--radius-md)] bg-[var(--bg-muted)]',
        className
      )}
    />
  );
}

export function EmptyState({
  icon,
  title,
  description,
  action,
  size = 'md',
  className,
}: {
  readonly icon?: React.ReactNode;
  readonly title: string;
  readonly description?: string;
  readonly action?: React.ReactNode;
  readonly size?: 'sm' | 'md';
  readonly className?: string;
}) {
  return (
    <div
      className={cn(
        'flex flex-col items-center justify-center text-center',
        size === 'sm' ? 'gap-1.5 px-4 py-6' : 'gap-2.5 px-6 py-12',
        className
      )}
    >
      {icon && (
        <div
          className={cn(
            'flex items-center justify-center border border-[var(--border-subtle)] bg-[var(--bg-muted)] text-[var(--fg-muted)]',
            size === 'sm'
              ? 'h-9 w-9 rounded-[var(--radius-md)]'
              : 'h-11 w-11 rounded-[var(--radius-lg)]'
          )}
        >
          {icon}
        </div>
      )}
      <div
        className={cn(
          'font-medium text-[var(--fg-primary)]',
          size === 'sm' ? 'text-[length:var(--text-sm)]' : 'text-[length:var(--text-base)]'
        )}
      >
        {title}
      </div>
      {description && (
        <p className="max-w-sm text-[length:var(--text-xs)] leading-relaxed text-[var(--fg-muted)]">
          {description}
        </p>
      )}
      {action && <div className={size === 'sm' ? 'mt-1' : 'mt-2'}>{action}</div>}
    </div>
  );
}

/**
 * 防闪烁加载指示器：默认延迟 150ms 后才显现，避免本地极速异步操作产生视觉闪烁
 */
export function Spinner({
  size = 'sm',
  delayMs = 150,
  label,
  className,
}: {
  readonly size?: 'xs' | 'sm' | 'md';
  readonly delayMs?: number;
  readonly label?: string;
  readonly className?: string;
}) {
  const { t } = useTranslation('ui');
  const [visible, setVisible] = useState(delayMs <= 0);

  useEffect(() => {
    if (delayMs <= 0) {
      setVisible(true);
      return;
    }
    const timer = window.setTimeout(() => setVisible(true), delayMs);
    return () => window.clearTimeout(timer);
  }, [delayMs]);

  if (!visible) return null;

  return (
    <span
      role="status"
      aria-label={label ?? t('spinner.loading')}
      className={cn('inline-flex items-center gap-1.5 text-[var(--fg-muted)]', className)}
    >
      <Loader2
        className={cn(
          'shrink-0 animate-spin',
          size === 'xs' && 'h-3 w-3',
          size === 'sm' && 'h-4 w-4',
          size === 'md' && 'h-5 w-5'
        )}
      />
      {label && <span className="text-[length:var(--text-xs)]">{label}</span>}
    </span>
  );
}

export type InlineAlertTone = 'info' | 'warning' | 'danger' | 'success';

const DEFAULT_ALERT_ICON: Record<InlineAlertTone, React.ComponentType<{ className?: string }>> = {
  info: Info,
  warning: AlertTriangle,
  danger: AlertCircle,
  success: CheckCircle2,
};

/**
 * 统一页内语义提示横幅（替代散落的硬编码 amber-500 / red-500 / emerald-500 提示框）
 */
export function InlineAlert({
  tone = 'info',
  icon,
  title,
  children,
  action,
  onDismiss,
  className,
}: {
  readonly tone?: InlineAlertTone;
  readonly icon?: React.ReactNode;
  readonly title?: React.ReactNode;
  readonly children?: React.ReactNode;
  readonly action?: React.ReactNode;
  readonly onDismiss?: () => void;
  readonly className?: string;
}) {
  const { t } = useTranslation('ui');
  const DefaultIcon = DEFAULT_ALERT_ICON[tone];
  return (
    <div
      role={tone === 'danger' ? 'alert' : 'status'}
      className={cn(
        'flex items-start justify-between gap-2.5 rounded-[var(--radius-md)] border px-3 py-2 text-[length:var(--text-xs)] text-[var(--fg-primary)]',
        tone === 'info' && 'border-[var(--info-border)] bg-[var(--info-soft)]',
        tone === 'warning' && 'border-[var(--warning-border)] bg-[var(--warning-soft)]',
        tone === 'danger' && 'border-[var(--danger-border)] bg-[var(--danger-soft)]',
        tone === 'success' && 'border-[var(--success-border)] bg-[var(--success-soft)]',
        className
      )}
    >
      <div className="flex min-w-0 flex-1 items-start gap-2">
        <span
          className={cn(
            'mt-0.5 shrink-0',
            tone === 'info' && 'text-[var(--info)]',
            tone === 'warning' && 'text-[var(--warning)]',
            tone === 'danger' && 'text-[var(--danger)]',
            tone === 'success' && 'text-[var(--success)]'
          )}
        >
          {icon ?? <DefaultIcon className="h-4 w-4" />}
        </span>
        <div className="min-w-0 flex-1 leading-relaxed">
          {title && <div className="font-medium text-[var(--fg-primary)]">{title}</div>}
          {children && (
            <div className={cn(title ? 'mt-0.5 text-[var(--fg-secondary)]' : '')}>
              {children}
            </div>
          )}
        </div>
      </div>

      {(action || onDismiss) && (
        <div className="flex shrink-0 items-center gap-1.5">
          {action}
          {onDismiss && (
            <button
              type="button"
              aria-label={t('inlineAlert.dismiss')}
              onClick={onDismiss}
              className="flex h-5 w-5 cursor-pointer items-center justify-center rounded-[var(--radius-xs)] text-[var(--fg-muted)] transition-colors hover:bg-[var(--bg-hover)] hover:text-[var(--fg-primary)]"
            >
              <X className="h-3.5 w-3.5" />
            </button>
          )}
        </div>
      )}
    </div>
  );
}
