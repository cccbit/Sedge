import React from 'react';
import { cn } from './cn';

export function isMacPlatform(): boolean {
  return (
    typeof navigator !== 'undefined' &&
    /mac/i.test(navigator.platform || navigator.userAgent)
  );
}

/**
 * 判断键盘事件是否处于中文/日韩输入法（IME）拼音组合选词态。
 * 所有监听 Enter 提交、Esc 关闭、单键快捷键的输入框必须优先检查此函数。
 */
export function isComposingEvent(e: {
  readonly isComposing?: boolean;
  readonly keyCode?: number;
  readonly nativeEvent?: { readonly isComposing?: boolean; readonly keyCode?: number };
}): boolean {
  return Boolean(
    e.isComposing ||
      e.nativeEvent?.isComposing ||
      e.keyCode === 229 ||
      e.nativeEvent?.keyCode === 229
  );
}

/**
 * 将规范化快捷键（如 "mod+k" / "Ctrl+Shift+P"）拆分为适配当前操作系统的按键数组。
 */
export function formatShortcutParts(combo: string): string[] {
  const isMac = isMacPlatform();
  return combo
    .trim()
    .split(/\s*\+\s*/)
    .filter(Boolean)
    .map((raw) => {
      const part = raw.toLowerCase();
      if (part === 'mod' || part === 'cmd' || part === 'meta') {
        return isMac ? '⌘' : 'Ctrl';
      }
      if (part === 'ctrl' || part === 'control') {
        return isMac ? '⌘' : 'Ctrl';
      }
      if (part === 'alt' || part === 'option' || part === 'opt') {
        return isMac ? '⌥' : 'Alt';
      }
      if (part === 'shift') return isMac ? '⇧' : 'Shift';
      if (part === 'esc' || part === 'escape') return 'Esc';
      if (part === 'enter' || part === 'return') return '↵';
      if (part === 'tab') return 'Tab';
      if (part === 'space') return 'Space';
      if (part === 'backspace') return '⌫';
      if (part === 'delete' || part === 'del') return 'Del';
      if (part === 'up' || part === 'arrowup') return '↑';
      if (part === 'down' || part === 'arrowdown') return '↓';
      if (part === 'left' || part === 'arrowleft') return '←';
      if (part === 'right' || part === 'arrowright') return '→';
      if (part.length === 1) return part.toUpperCase();
      if (/^f\d+$/.test(part)) return part.toUpperCase();
      return raw;
    });
}

/**
 * 将快捷键格式化为紧凑单行文本（macOS 如 "⌘K"，Windows/Linux 如 "Ctrl+K"）。
 */
export function formatShortcutDisplay(combo: string): string {
  if (!combo.trim()) return '';
  if (combo.includes('/')) {
    return combo
      .split('/')
      .map((seg) => formatShortcutDisplay(seg.trim()))
      .join(' / ');
  }
  const parts = formatShortcutParts(combo);
  const isMac = isMacPlatform();
  if (isMac && parts.every((p) => ['⌘', '⌥', '⇧'].includes(p) || p.length === 1)) {
    return parts.join('');
  }
  return parts.join('+');
}

export interface KbdProps extends React.HTMLAttributes<HTMLElement> {
  /** 传入组合键字符串（如 "mod+k"）自动拆分为多个按键徽章；也可直接通过 children 渲染单个按键 */
  readonly shortcut?: string;
}

/**
 * 全局统一快捷键按键徽章（替代各处手写 <kbd> 样式）
 */
export function Kbd({ shortcut, children, className, ...props }: KbdProps) {
  if (shortcut) {
    const parts = formatShortcutParts(shortcut);
    return (
      <span className={cn('inline-flex items-center gap-0.5', className)}>
        {parts.map((part, idx) => (
          <kbd
            key={`${part}-${idx}`}
            className="inline-flex h-[18px] min-w-[18px] items-center justify-center rounded-[var(--radius-xs)] border border-[var(--border-default)] bg-[var(--bg-muted)]/75 px-1 font-[family-name:var(--font-ui)] text-[length:var(--text-2xs)] font-medium leading-none tracking-wide text-[var(--fg-muted)] select-none"
            {...props}
          >
            {part}
          </kbd>
        ))}
      </span>
    );
  }

  return (
    <kbd
      className={cn(
        'inline-flex h-[18px] min-w-[18px] items-center justify-center rounded-[var(--radius-xs)] border border-[var(--border-default)] bg-[var(--bg-muted)]/75 px-1.5 font-[family-name:var(--font-ui)] text-[length:var(--text-2xs)] font-medium leading-none tracking-wide text-[var(--fg-muted)] select-none',
        className
      )}
      {...props}
    >
      {children}
    </kbd>
  );
}
