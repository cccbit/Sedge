import React from 'react';
import { cn } from './cn';

export interface ButtonProps extends React.ButtonHTMLAttributes<HTMLButtonElement> {
  variant?: 'primary' | 'secondary' | 'ghost' | 'danger';
  size?: 'xs' | 'sm' | 'md' | 'icon';
}

export const Button = React.forwardRef<HTMLButtonElement, ButtonProps>(
  ({ className, variant = 'secondary', size = 'sm', type = 'button', ...props }, ref) => {
    return (
      <button
        ref={ref}
        type={type}
        className={cn(
          'inline-flex items-center justify-center gap-1.5 rounded-md font-medium transition-colors duration-100',
          'focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[var(--accent)] focus-visible:ring-offset-1 focus-visible:ring-offset-[var(--bg-surface)]',
          'disabled:pointer-events-none disabled:opacity-45 cursor-pointer select-none',
          variant === 'primary' &&
            'bg-[var(--accent)] text-[var(--accent-fg)] hover:bg-[var(--accent-hover)] shadow-[var(--shadow-xs)]',
          variant === 'secondary' &&
            'bg-[var(--bg-surface)] text-[var(--fg-primary)] border border-[var(--border-default)] hover:bg-[var(--bg-hover)] shadow-[var(--shadow-xs)]',
          variant === 'ghost' &&
            'bg-transparent text-[var(--fg-secondary)] hover:bg-[var(--bg-hover)] hover:text-[var(--fg-primary)]',
          variant === 'danger' &&
            'bg-[var(--danger-soft)] text-[var(--danger)] hover:bg-[var(--danger)] hover:text-white',
          size === 'xs' && 'h-6 px-2 text-xs',
          size === 'sm' && 'h-7 px-2.5 text-[0.8125rem]',
          size === 'md' && 'h-8 px-3.5 text-[0.8125rem]',
          size === 'icon' && 'h-7 w-7 p-0',
          className
        )}
        {...props}
      />
    );
  }
);
Button.displayName = 'Button';
