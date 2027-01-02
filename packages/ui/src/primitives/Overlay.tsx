import React, { useEffect, useLayoutEffect, useRef, useState } from 'react';
import { createPortal } from 'react-dom';
import * as DialogPrimitive from '@radix-ui/react-dialog';
import * as DropdownMenuPrimitive from '@radix-ui/react-dropdown-menu';
import * as ContextMenuPrimitive from '@radix-ui/react-context-menu';
import * as PopoverPrimitive from '@radix-ui/react-popover';
import * as TooltipPrimitive from '@radix-ui/react-tooltip';
import * as SwitchPrimitive from '@radix-ui/react-switch';
import * as TabsPrimitive from '@radix-ui/react-tabs';
import { X } from 'lucide-react';
import { useTranslation } from '@sedge/i18n';
import { cn } from './cn';
import { formatShortcutDisplay } from './Kbd';

// ---- Dialog ----
export const Dialog = DialogPrimitive.Root;
export const DialogTrigger = DialogPrimitive.Trigger;
export const DialogClose = DialogPrimitive.Close;

export function DialogContent({
  className,
  overlayClassName,
  style,
  children,
  title,
  description,
  srTitle,
  hideClose,
  onKeyDown,
}: {
  className?: string;
  overlayClassName?: string;
  style?: React.CSSProperties;
  children: React.ReactNode;
  title?: string;
  description?: string;
  srTitle?: string;
  hideClose?: boolean;
  onKeyDown?: React.KeyboardEventHandler<HTMLDivElement>;
}) {
  const { t } = useTranslation('ui');
  return (
    <DialogPrimitive.Portal>
      <DialogPrimitive.Overlay
        className={cn(
          'fixed inset-0 z-[var(--z-modal)] bg-[var(--backdrop-overlay)] motion-safe:transition-opacity motion-safe:duration-[var(--duration-normal)]',
          overlayClassName
        )}
      />
      <DialogPrimitive.Content
        data-radix-dialog-content=""
        onKeyDown={onKeyDown}
        style={style}
        className={cn(
          'fixed left-1/2 top-1/2 z-[var(--z-modal)] w-full max-w-lg -translate-x-1/2 -translate-y-1/2',
          'rounded-[var(--radius-xl)] border border-[var(--border-default)] bg-[var(--bg-elevated)] p-5 text-[var(--fg-primary)] shadow-[var(--shadow-xl)]',
          'motion-safe:transition-opacity motion-safe:duration-[var(--duration-normal)] focus:outline-none',
          className
        )}
      >
        {!title && (
          <DialogPrimitive.Title className="sr-only">
            {srTitle ?? t('dialog.defaultTitle')}
          </DialogPrimitive.Title>
        )}
        {!description && (
          <DialogPrimitive.Description className="sr-only">
            {srTitle ?? title ?? t('dialog.defaultDescription')}
          </DialogPrimitive.Description>
        )}
        {(title || description) && (
          <div className="mb-3.5 pr-6">
            {title && (
              <DialogPrimitive.Title className="text-[length:var(--text-md)] font-semibold tracking-tight text-[var(--fg-primary)]">
                {title}
              </DialogPrimitive.Title>
            )}
            {description && (
              <DialogPrimitive.Description className="mt-1 text-[length:var(--text-xs)] leading-relaxed text-[var(--fg-muted)]">
                {description}
              </DialogPrimitive.Description>
            )}
          </div>
        )}
        {children}
        {!hideClose && (
          <DialogPrimitive.Close
            aria-label={t('dialog.close')}
            title={t('dialog.closeWithShortcut')}
            className="absolute right-3.5 top-3.5 rounded-[var(--radius-sm)] p-1 text-[var(--fg-muted)] transition-colors duration-[var(--duration-fast)] hover:bg-[var(--bg-hover)] hover:text-[var(--fg-primary)] cursor-pointer"
          >
            <X className="h-4 w-4" strokeWidth={1.75} />
          </DialogPrimitive.Close>
        )}
      </DialogPrimitive.Content>
    </DialogPrimitive.Portal>
  );
}

// ---- Dropdown Menu ----
export const DropdownMenu = DropdownMenuPrimitive.Root;
export const DropdownMenuTrigger = DropdownMenuPrimitive.Trigger;
export const DropdownMenuSub = DropdownMenuPrimitive.Sub;

const MENU_PANEL_CLASS =
  'z-[var(--z-context-menu)] min-w-[184px] rounded-[var(--radius-lg)] border border-[var(--border-default)] bg-[var(--bg-elevated)] p-1 font-[family-name:var(--font-ui)] text-[length:var(--text-sm)] text-[var(--fg-primary)] shadow-[var(--shadow-lg)]';

const SUBMENU_PANEL_CLASS =
  'z-[var(--z-context-menu)] min-w-[168px] rounded-[var(--radius-lg)] border border-[var(--border-default)] bg-[var(--bg-elevated)] p-1 font-[family-name:var(--font-ui)] text-[length:var(--text-sm)] text-[var(--fg-primary)] shadow-[var(--shadow-lg)]';

const MENU_SUBTRIGGER_CLASS =
  'flex cursor-pointer items-center gap-2 whitespace-nowrap rounded-[var(--radius-sm)] px-2.5 py-1.5 text-[length:var(--text-sm)] text-[var(--fg-primary)] outline-none transition-colors duration-[var(--duration-fast)] data-[highlighted]:bg-[var(--bg-hover)] data-[state=open]:bg-[var(--bg-hover)] data-[disabled]:pointer-events-none data-[disabled]:opacity-40';

export function DropdownMenuSubTrigger({
  className,
  ...props
}: React.ComponentPropsWithoutRef<typeof DropdownMenuPrimitive.SubTrigger>) {
  return (
    <DropdownMenuPrimitive.SubTrigger
      className={cn(MENU_SUBTRIGGER_CLASS, className)}
      {...props}
    />
  );
}

export function DropdownMenuSubContent({
  className,
  sideOffset = 6,
  ...props
}: React.ComponentPropsWithoutRef<typeof DropdownMenuPrimitive.SubContent>) {
  return (
    <DropdownMenuPrimitive.Portal>
      <DropdownMenuPrimitive.SubContent
        sideOffset={sideOffset}
        className={cn(SUBMENU_PANEL_CLASS, className)}
        {...props}
      />
    </DropdownMenuPrimitive.Portal>
  );
}

export const DropdownMenuSeparator = ({ className }: { className?: string }) => (
  <DropdownMenuPrimitive.Separator
    className={cn('my-1 h-px bg-[var(--border-subtle)]', className)}
  />
);

export function DropdownMenuContent({
  className,
  sideOffset = 6,
  ...props
}: React.ComponentPropsWithoutRef<typeof DropdownMenuPrimitive.Content>) {
  return (
    <DropdownMenuPrimitive.Portal>
      <DropdownMenuPrimitive.Content
        sideOffset={sideOffset}
        className={cn(
          MENU_PANEL_CLASS,
          'motion-safe:transition-opacity motion-safe:duration-[var(--duration-normal)]',
          className
        )}
        {...props}
      />
    </DropdownMenuPrimitive.Portal>
  );
}

export function DropdownMenuItem({
  className,
  danger,
  shortcut,
  children,
  ...props
}: React.ComponentPropsWithoutRef<typeof DropdownMenuPrimitive.Item> & {
  danger?: boolean;
  shortcut?: string;
}) {
  return (
    <DropdownMenuPrimitive.Item
      className={cn(
        'flex cursor-pointer items-center gap-2 whitespace-nowrap rounded-[var(--radius-sm)] px-2.5 py-1.5 text-[length:var(--text-sm)] outline-none transition-colors duration-[var(--duration-fast)]',
        danger
          ? 'text-[var(--danger)] data-[highlighted]:bg-[var(--danger-soft)]'
          : 'text-[var(--fg-primary)] data-[highlighted]:bg-[var(--bg-hover)]',
        'data-[disabled]:pointer-events-none data-[disabled]:opacity-40',
        className
      )}
      {...props}
    >
      {children}
      {shortcut && (
        <span className="ml-auto pl-4 text-[length:var(--text-2xs)] font-normal tracking-wide text-[var(--fg-muted)]">
          {formatShortcutDisplay(shortcut)}
        </span>
      )}
    </DropdownMenuPrimitive.Item>
  );
}

// ---- Context Menu ----
export const ContextMenu = ContextMenuPrimitive.Root;
export const ContextMenuTrigger = ContextMenuPrimitive.Trigger;
export const ContextMenuSub = ContextMenuPrimitive.Sub;

export function ContextMenuSubTrigger({
  className,
  ...props
}: React.ComponentPropsWithoutRef<typeof ContextMenuPrimitive.SubTrigger>) {
  return (
    <ContextMenuPrimitive.SubTrigger
      className={cn(MENU_SUBTRIGGER_CLASS, className)}
      {...props}
    />
  );
}

export function ContextMenuSubContent({
  className,
  ...props
}: React.ComponentPropsWithoutRef<typeof ContextMenuPrimitive.SubContent>) {
  return (
    <ContextMenuPrimitive.Portal>
      <ContextMenuPrimitive.SubContent
        className={cn(SUBMENU_PANEL_CLASS, className)}
        {...props}
      />
    </ContextMenuPrimitive.Portal>
  );
}

export const ContextMenuSeparator = ({ className }: { className?: string }) => (
  <ContextMenuPrimitive.Separator
    className={cn('my-1 h-px bg-[var(--border-subtle)]', className)}
  />
);

export function ContextMenuContent({
  className,
  ...props
}: React.ComponentPropsWithoutRef<typeof ContextMenuPrimitive.Content>) {
  return (
    <ContextMenuPrimitive.Portal>
      <ContextMenuPrimitive.Content
        className={cn(MENU_PANEL_CLASS, className)}
        {...props}
      />
    </ContextMenuPrimitive.Portal>
  );
}

export function ContextMenuItem({
  className,
  danger,
  shortcut,
  children,
  ...props
}: React.ComponentPropsWithoutRef<typeof ContextMenuPrimitive.Item> & {
  danger?: boolean;
  shortcut?: string;
}) {
  return (
    <ContextMenuPrimitive.Item
      className={cn(
        'flex cursor-pointer items-center gap-2 whitespace-nowrap rounded-[var(--radius-sm)] px-2.5 py-1.5 text-[length:var(--text-sm)] outline-none transition-colors duration-[var(--duration-fast)]',
        danger
          ? 'text-[var(--danger)] data-[highlighted]:bg-[var(--danger-soft)]'
          : 'text-[var(--fg-primary)] data-[highlighted]:bg-[var(--bg-hover)]',
        'data-[disabled]:pointer-events-none data-[disabled]:opacity-40',
        className
      )}
      {...props}
    >
      {children}
      {shortcut && (
        <span className="ml-auto pl-4 text-[length:var(--text-2xs)] font-normal tracking-wide text-[var(--fg-muted)]">
          {formatShortcutDisplay(shortcut)}
        </span>
      )}
    </ContextMenuPrimitive.Item>
  );
}

// ---- Popover ----
export const Popover = PopoverPrimitive.Root;
export const PopoverTrigger = PopoverPrimitive.Trigger;
export function PopoverContent({
  className,
  sideOffset = 6,
  ...props
}: React.ComponentPropsWithoutRef<typeof PopoverPrimitive.Content>) {
  return (
    <PopoverPrimitive.Portal>
      <PopoverPrimitive.Content
        sideOffset={sideOffset}
        className={cn(
          'z-[var(--z-popover)] rounded-[var(--radius-lg)] border border-[var(--border-default)] bg-[var(--bg-elevated)] p-3 text-[var(--fg-primary)] shadow-[var(--shadow-lg)] outline-none',
          className
        )}
        {...props}
      />
    </PopoverPrimitive.Portal>
  );
}

// ---- Tooltip ----
const TOOLTIP_SHORTCUT_RE =
  /(?:Mod|Ctrl|Shift|Alt|Meta|Cmd|⌘|⌥|⇧|Win|Super)(?:\s*\+\s*[^\s）)]+)+|(?:\b(?:Mod|Ctrl|Shift|Alt|Meta|Cmd|Enter|Esc|Escape|Tab|Backspace|Delete|Del|Space|F(?:1[0-2]|[1-9]))\b)/i;

interface ParsedTooltip {
  readonly label: string;
  readonly shortcut: string | null;
  readonly wrap: boolean;
}

function parseTooltipContent(raw: string): ParsedTooltip {
  const normalized = raw.replace(/\r\n/g, '\n').trim();
  if (!normalized) return { label: '', shortcut: null, wrap: false };

  // 1) 显式换行：第一行文案，第二行快捷键
  const nlIdx = normalized.indexOf('\n');
  if (nlIdx > 0) {
    const first = normalized.slice(0, nlIdx).trim();
    const rest = normalized.slice(nlIdx + 1).trim();
    if (TOOLTIP_SHORTCUT_RE.test(rest)) {
      return { label: first, shortcut: formatShortcutDisplay(rest), wrap: true };
    }
    return { label: normalized, shortcut: null, wrap: false };
  }

  // 2) 括号内快捷键：如「收起侧边栏 (Ctrl+\)」「撤销（Mod+Z）」
  const parenMatch = /^(.+?)\s*[(（]\s*([^()（）]+)\s*[)）]$/.exec(normalized);
  if (parenMatch) {
    const label = parenMatch[1]!.trim();
    const candidate = parenMatch[2]!.trim();
    if (label && TOOLTIP_SHORTCUT_RE.test(candidate)) {
      const formatted = formatShortcutDisplay(candidate);
      const wrap =
        label.length + formatted.length > 14 ||
        formatted.includes('/') ||
        formatted.length > 8;
      return { label, shortcut: formatted, wrap };
    }
  }

  // 3) 空格分隔的末尾快捷键：如「拷贝链接 Ctrl+Alt+L」
  const trailingMatch =
    /^(.+?)\s+((?:Mod|Ctrl|Shift|Alt|Meta|Cmd|⌘|⌥|⇧)\s*\+[^\s]+(?:\s*\/\s*(?:Mod|Ctrl|Shift|Alt|Meta|Cmd|⌘|⌥|⇧)\s*\+[^\s]+)*)$/i.exec(
      normalized
    );
  if (trailingMatch) {
    const label = trailingMatch[1]!.trim();
    const formatted = formatShortcutDisplay(trailingMatch[2]!.trim());
    if (label) {
      const wrap =
        label.length + formatted.length > 14 ||
        formatted.includes('/') ||
        formatted.length > 8;
      return { label, shortcut: formatted, wrap };
    }
  }

  return { label: normalized, shortcut: null, wrap: false };
}

function TooltipBody({ content }: { content: string }) {
  const parsed = parseTooltipContent(content);
  if (!parsed.shortcut) {
    return <span className="whitespace-pre-line">{parsed.label}</span>;
  }
  if (parsed.wrap) {
    return (
      <div className="flex flex-col items-start gap-0.5 leading-snug">
        <span>{parsed.label}</span>
        <span className="text-[length:var(--text-2xs)] font-normal text-[var(--tooltip-muted)]">
          {parsed.shortcut}
        </span>
      </div>
    );
  }
  return (
    <div className="flex items-center gap-1.5 leading-snug">
      <span>{parsed.label}</span>
      <span className="text-[length:var(--text-2xs)] font-normal text-[var(--tooltip-muted)]">
        {parsed.shortcut}
      </span>
    </div>
  );
}

interface ActiveNativeTooltip {
  readonly text: string;
  readonly rect: DOMRect;
}

function GlobalNativeTooltipHost() {
  const [active, setActive] = useState<ActiveNativeTooltip | null>(null);
  const [coords, setCoords] = useState<{
    top: number;
    left: number;
    arrowLeft: number;
    placement: 'top' | 'bottom';
  } | null>(null);
  const bubbleRef = useRef<HTMLDivElement | null>(null);
  const savedTitlesRef = useRef(new WeakMap<Element, string>());
  const currentTargetRef = useRef<Element | null>(null);
  const timerRef = useRef<number | null>(null);
  const isActiveRef = useRef(false);

  useEffect(() => {
    const clearTimer = () => {
      if (timerRef.current !== null) {
        window.clearTimeout(timerRef.current);
        timerRef.current = null;
      }
    };

    const restoreTarget = (el: Element | null) => {
      if (!el) return;
      const orig = savedTitlesRef.current.get(el);
      if (orig !== undefined) {
        // 仅当悬停期间 React 未动态设置新 title 时才回写旧值，避免覆盖最新属性
        if (!el.getAttribute('title')) {
          el.setAttribute('title', orig);
        }
        savedTitlesRef.current.delete(el);
      }
    };

    const hide = () => {
      if (
        timerRef.current === null &&
        currentTargetRef.current === null &&
        !isActiveRef.current
      ) {
        return;
      }
      clearTimer();
      restoreTarget(currentTargetRef.current);
      currentTargetRef.current = null;
      if (isActiveRef.current) {
        isActiveRef.current = false;
        setActive(null);
        setCoords(null);
      }
    };

    const onPointerOver = (e: PointerEvent) => {
      const target = e.target as Element | null;
      const el = target?.closest?.('[title]') ?? null;
      if (!el) {
        if (currentTargetRef.current && target && currentTargetRef.current.contains(target)) {
          return;
        }
        hide();
        return;
      }
      if (el === currentTargetRef.current) return;

      const text = (el.getAttribute('title') ?? '').trim();
      if (!text) return;

      hide();
      savedTitlesRef.current.set(el, text);
      el.removeAttribute('title');
      currentTargetRef.current = el;

      timerRef.current = window.setTimeout(() => {
        timerRef.current = null;
        if (currentTargetRef.current !== el || !el.isConnected) return;
        const rect = el.getBoundingClientRect();
        if (rect.width === 0 && rect.height === 0) return;
        isActiveRef.current = true;
        setActive({ text, rect });
      }, 320);
    };

    const onPointerOut = (e: PointerEvent) => {
      const cur = currentTargetRef.current;
      if (!cur) return;
      const related = e.relatedTarget as Node | null;
      if (related && cur.contains(related)) return;
      hide();
    };

    document.addEventListener('pointerover', onPointerOver, true);
    document.addEventListener('pointerout', onPointerOut, true);
    window.addEventListener('pointerdown', hide, true);
    window.addEventListener('scroll', hide, { capture: true, passive: true });
    window.addEventListener('keydown', hide, true);
    window.addEventListener('blur', hide);

    return () => {
      hide();
      document.removeEventListener('pointerover', onPointerOver, true);
      document.removeEventListener('pointerout', onPointerOut, true);
      window.removeEventListener('pointerdown', hide, true);
      window.removeEventListener('scroll', hide, { capture: true });
      window.removeEventListener('keydown', hide, true);
      window.removeEventListener('blur', hide);
    };
  }, []);

  useLayoutEffect(() => {
    if (!active || !bubbleRef.current) {
      setCoords(null);
      return;
    }
    const bubbleRect = bubbleRef.current.getBoundingClientRect();
    const gap = 8;
    const vw = window.innerWidth;
    const vh = window.innerHeight;
    const triggerCenterX = active.rect.left + active.rect.width / 2;

    const preferBottom = active.rect.top < 56 || active.rect.top - bubbleRect.height - gap < 8;
    const placement: 'top' | 'bottom' =
      preferBottom && active.rect.bottom + bubbleRect.height + gap <= vh - 8 ? 'bottom' : 'top';

    const top =
      placement === 'bottom'
        ? Math.min(vh - bubbleRect.height - 8, active.rect.bottom + gap)
        : Math.max(8, active.rect.top - bubbleRect.height - gap);

    const rawLeft = triggerCenterX - bubbleRect.width / 2;
    const left = Math.max(8, Math.min(rawLeft, vw - bubbleRect.width - 8));
    const arrowLeft = Math.max(12, Math.min(triggerCenterX - left, bubbleRect.width - 12));

    setCoords({ top, left, arrowLeft, placement });
  }, [active]);

  if (!active || typeof document === 'undefined') return null;

  return createPortal(
    <div
      ref={bubbleRef}
      role="tooltip"
      style={{
        position: 'fixed',
        top: coords ? `${coords.top}px` : '-9999px',
        left: coords ? `${coords.left}px` : '-9999px',
        opacity: coords ? 1 : 0,
      }}
      className="pointer-events-none z-[var(--z-tooltip)] max-w-[260px] rounded-[var(--radius-md)] border border-[var(--tooltip-border)] bg-[var(--tooltip-bg)] px-2.5 py-1.5 font-[family-name:var(--font-ui)] text-[length:var(--text-xs)] font-medium text-[var(--tooltip-fg)] shadow-[var(--shadow-lg)] transition-opacity duration-[var(--duration-fast)]"
    >
      <TooltipBody content={active.text} />
      {coords && (
        <span
          aria-hidden="true"
          style={{ left: `${coords.arrowLeft}px` }}
          className={cn(
            'absolute h-2 w-2 -translate-x-1/2 rotate-45 bg-[var(--tooltip-bg)]',
            coords.placement === 'bottom'
              ? '-top-[4px] border-l border-t border-[var(--tooltip-border)]'
              : '-bottom-[4px] border-b border-r border-[var(--tooltip-border)]'
          )}
        />
      )}
    </div>,
    document.body
  );
}

export function TooltipProvider({
  children,
  ...props
}: React.ComponentPropsWithoutRef<typeof TooltipPrimitive.Provider>) {
  return (
    <TooltipPrimitive.Provider {...props}>
      {children}
      <GlobalNativeTooltipHost />
    </TooltipPrimitive.Provider>
  );
}

export function Tooltip({
  content,
  children,
  side = 'bottom',
}: {
  content: string;
  children: React.ReactNode;
  side?: 'top' | 'right' | 'bottom' | 'left';
}) {
  return (
    <TooltipPrimitive.Root delayDuration={320}>
      <TooltipPrimitive.Trigger asChild>{children}</TooltipPrimitive.Trigger>
      <TooltipPrimitive.Portal>
        <TooltipPrimitive.Content
          side={side}
          sideOffset={6}
          className="z-[var(--z-tooltip)] max-w-[260px] rounded-[var(--radius-md)] border border-[var(--tooltip-border)] bg-[var(--tooltip-bg)] px-2.5 py-1.5 font-[family-name:var(--font-ui)] text-[length:var(--text-xs)] font-medium text-[var(--tooltip-fg)] shadow-[var(--shadow-lg)]"
        >
          <TooltipBody content={content} />
          <TooltipPrimitive.Arrow width={10} height={5} className="fill-[var(--tooltip-bg)]" />
        </TooltipPrimitive.Content>
      </TooltipPrimitive.Portal>
    </TooltipPrimitive.Root>
  );
}

// ---- Switch ----
export function Switch({
  checked,
  onCheckedChange,
  disabled,
  size = 'md',
  ariaLabel,
  className,
}: {
  checked: boolean;
  onCheckedChange: (checked: boolean) => void;
  disabled?: boolean;
  size?: 'sm' | 'md';
  ariaLabel?: string;
  className?: string;
}) {
  return (
    <SwitchPrimitive.Root
      checked={checked}
      onCheckedChange={onCheckedChange}
      disabled={disabled}
      aria-label={ariaLabel}
      className={cn(
        'relative inline-flex shrink-0 cursor-pointer items-center rounded-full border border-transparent transition-colors duration-[var(--duration-fast)]',
        'focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[var(--accent)] focus-visible:ring-offset-1 focus-visible:ring-offset-[var(--bg-surface)]',
        size === 'sm' ? 'h-[18px] w-[32px]' : 'h-[22px] w-[38px]',
        checked ? 'bg-[var(--accent)]' : 'bg-[var(--border-strong)]',
        'disabled:cursor-not-allowed disabled:opacity-50',
        className
      )}
    >
      <SwitchPrimitive.Thumb
        className={cn(
          'block rounded-full shadow-[var(--shadow-xs)] transition-transform duration-[var(--duration-fast)]',
          size === 'sm' ? 'h-[14px] w-[14px]' : 'h-[18px] w-[18px]',
          checked
            ? size === 'sm'
              ? 'translate-x-[15px] bg-[var(--accent-fg)]'
              : 'translate-x-[17px] bg-[var(--accent-fg)]'
            : 'translate-x-[1px] bg-white'
        )}
      />
    </SwitchPrimitive.Root>
  );
}

// ---- Tabs ----
export const Tabs = TabsPrimitive.Root;
export const TabsContent = TabsPrimitive.Content;
export function TabsList({
  className,
  ...props
}: React.ComponentPropsWithoutRef<typeof TabsPrimitive.List>) {
  return (
    <TabsPrimitive.List
      className={cn(
        'inline-flex items-center gap-0.5 rounded-[var(--radius-md)] bg-[var(--bg-muted)]/80 p-0.5',
        className
      )}
      {...props}
    />
  );
}
export function TabsTrigger({
  className,
  ...props
}: React.ComponentPropsWithoutRef<typeof TabsPrimitive.Trigger>) {
  return (
    <TabsPrimitive.Trigger
      className={cn(
        'inline-flex items-center justify-center rounded-[var(--radius-sm)] px-2.5 py-1 text-[length:var(--text-xs)] font-medium text-[var(--fg-secondary)] transition-colors duration-[var(--duration-fast)] cursor-pointer',
        'data-[state=active]:bg-[var(--bg-elevated)] data-[state=active]:text-[var(--fg-primary)] data-[state=active]:shadow-[var(--shadow-xs)]',
        className
      )}
      {...props}
    />
  );
}
