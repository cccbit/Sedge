import React from 'react';
import { cn } from './cn';

export const Input = React.forwardRef<
  HTMLInputElement,
  React.InputHTMLAttributes<HTMLInputElement>
>(({ className, ...props }, ref) => (
  <input
    ref={ref}
    className={cn(
      'h-8 w-full rounded-md border border-[var(--border-default)] bg-[var(--bg-surface)] px-2.5 text-[0.8125rem] text-[var(--fg-primary)]',
      'placeholder:text-[var(--fg-muted)] transition-colors duration-100',
      'focus-visible:outline-none focus-visible:border-[var(--accent)] focus-visible:ring-2 focus-visible:ring-[var(--accent-soft)]',
      'disabled:opacity-50',
      className
    )}
    {...props}
  />
));
Input.displayName = 'Input';

export const Textarea = React.forwardRef<
  HTMLTextAreaElement,
  React.TextareaHTMLAttributes<HTMLTextAreaElement>
>(({ className, ...props }, ref) => (
  <textarea
    ref={ref}
    className={cn(
      'w-full rounded-md border border-[var(--border-default)] bg-[var(--bg-surface)] p-2.5 text-[0.8125rem] text-[var(--fg-primary)]',
      'placeholder:text-[var(--fg-muted)] transition-colors duration-100',
      'focus-visible:outline-none focus-visible:border-[var(--accent)] focus-visible:ring-2 focus-visible:ring-[var(--accent-soft)]',
      className
    )}
    {...props}
  />
));
Textarea.displayName = 'Textarea';

export function Badge({
  className,
  children,
  tone = 'neutral',
}: {
  className?: string;
  children: React.ReactNode;
  tone?: 'neutral' | 'accent' | 'success' | 'warning';
}) {
  return (
    <span
      className={cn(
        'inline-flex items-center gap-1 rounded px-1.5 py-0.5 text-[0.6875rem] font-medium leading-none',
        tone === 'neutral' && 'bg-[var(--bg-muted)] text-[var(--fg-secondary)]',
        tone === 'accent' && 'bg-[var(--accent-soft)] text-[var(--accent)]',
        tone === 'success' && 'bg-emerald-500/12 text-[var(--success)]',
        tone === 'warning' && 'bg-amber-500/12 text-[var(--warning)]',
        className
      )}
    >
      {children}
    </span>
  );
}

export function Skeleton({ className }: { className?: string }) {
  return (
    <div
      className={cn(
        'animate-pulse rounded-md bg-[var(--bg-muted)]',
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
  className,
}: {
  icon?: React.ReactNode;
  title: string;
  description?: string;
  action?: React.ReactNode;
  className?: string;
}) {
  return (
    <div
      className={cn(
        'flex flex-col items-center justify-center gap-2.5 px-6 py-12 text-center',
        className
      )}
    >
      {icon && (
        <div className="flex h-11 w-11 items-center justify-center rounded-xl border border-[var(--border-subtle)] bg-[var(--bg-muted)] text-[var(--fg-muted)]">
          {icon}
        </div>
      )}
      <div className="text-sm font-medium text-[var(--fg-primary)]">{title}</div>
      {description && (
        <p className="max-w-sm text-xs leading-relaxed text-[var(--fg-muted)]">
          {description}
        </p>
      )}
      {action && <div className="mt-2">{action}</div>}
    </div>
  );
}
