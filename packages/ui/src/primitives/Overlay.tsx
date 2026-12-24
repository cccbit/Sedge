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
import { cn } from './cn';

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
}: {
  className?: string;
  overlayClassName?: string;
  style?: React.CSSProperties;
  children: React.ReactNode;
  title?: string;
  description?: string;
  srTitle?: string;
  hideClose?: boolean;
}) {
  return (
    <DialogPrimitive.Portal>
      <DialogPrimitive.Overlay
        className={cn(
          'fixed inset-0 z-50 bg-black/35 motion-safe:transition-opacity motion-safe:duration-150',
          overlayClassName
        )}
      />
      <DialogPrimitive.Content
        style={style}
        className={cn(
          'fixed left-1/2 top-1/2 z-50 w-full max-w-lg -translate-x-1/2 -translate-y-1/2',
          'rounded-xl border border-[var(--border-default)] bg-[var(--bg-elevated)] p-5 text-[var(--fg-primary)] shadow-[var(--shadow-xl)]',
          'motion-safe:transition-all motion-safe:duration-150 focus:outline-none',
          className
        )}
      >
        {!title && (
          <DialogPrimitive.Title className="sr-only">
            {srTitle ?? '对话框'}
          </DialogPrimitive.Title>
        )}
        {!description && (
          <DialogPrimitive.Description className="sr-only">
            {srTitle ?? title ?? 'Sedge 对话框内容'}
          </DialogPrimitive.Description>
        )}
        {(title || description) && (
          <div className="mb-3.5 pr-6">
            {title && (
              <DialogPrimitive.Title className="text-[0.9375rem] font-semibold tracking-tight text-[var(--fg-primary)]">
                {title}
              </DialogPrimitive.Title>
            )}
            {description && (
              <DialogPrimitive.Description className="mt-1 text-xs text-[var(--fg-muted)]">
                {description}
              </DialogPrimitive.Description>
            )}
          </div>
        )}
        {children}
        {!hideClose && (
          <DialogPrimitive.Close
            aria-label="关闭"
            className="absolute right-3.5 top-3.5 rounded-md p-1 text-[var(--fg-muted)] hover:bg-[var(--bg-hover)] hover:text-[var(--fg-primary)] cursor-pointer"
          >
            <X className="h-4 w-4" />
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

export function DropdownMenuSubTrigger({
  className,
  ...props
}: React.ComponentPropsWithoutRef<typeof DropdownMenuPrimitive.SubTrigger>) {
  return (
    <DropdownMenuPrimitive.SubTrigger
      className={cn(
        'flex cursor-pointer items-center gap-2 whitespace-nowrap rounded-md px-2.5 py-1.5 text-sm text-[var(--fg-primary)] outline-none transition-colors data-[highlighted]:bg-[var(--bg-hover)] data-[state=open]:bg-[var(--bg-hover)]',
        className
      )}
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
        className={cn(
          'z-50 min-w-[184px] rounded-lg border border-[var(--border-default)] bg-[var(--bg-elevated)] p-1 text-sm text-[var(--fg-primary)] shadow-[var(--shadow-md)]',
          className
        )}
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
          'z-50 min-w-[184px] rounded-lg border border-[var(--border-default)] bg-[var(--bg-elevated)] p-1 text-sm text-[var(--fg-primary)] shadow-[var(--shadow-md)] motion-safe:transition-opacity motion-safe:duration-120',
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
  ...props
}: React.ComponentPropsWithoutRef<typeof DropdownMenuPrimitive.Item> & {
  danger?: boolean;
}) {
  return (
    <DropdownMenuPrimitive.Item
      className={cn(
        'flex cursor-pointer items-center gap-2 whitespace-nowrap rounded-md px-2.5 py-1.5 text-sm outline-none transition-colors',
        danger
          ? 'text-[var(--danger)] data-[highlighted]:bg-[var(--danger-soft)]'
          : 'text-[var(--fg-primary)] data-[highlighted]:bg-[var(--bg-hover)]',
        'data-[disabled]:pointer-events-none data-[disabled]:opacity-40',
        className
      )}
      {...props}
    />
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
      className={cn(
        'flex cursor-pointer items-center gap-2 whitespace-nowrap rounded-md px-2.5 py-1.5 text-sm text-[var(--fg-primary)] outline-none transition-colors data-[highlighted]:bg-[var(--bg-hover)] data-[state=open]:bg-[var(--bg-hover)]',
        className
      )}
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
        className={cn(
          'z-50 min-w-[168px] rounded-lg border border-[var(--border-default)] bg-[var(--bg-elevated)] p-1 text-sm text-[var(--fg-primary)] shadow-[var(--shadow-md)]',
          className
        )}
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
        className={cn(
          'z-50 min-w-[196px] rounded-lg border border-[var(--border-default)] bg-[var(--bg-elevated)] p-1 text-sm text-[var(--fg-primary)] shadow-[var(--shadow-md)]',
          className
        )}
        {...props}
      />
    </ContextMenuPrimitive.Portal>
  );
}

export function ContextMenuItem({
  className,
  danger,
  ...props
}: React.ComponentPropsWithoutRef<typeof ContextMenuPrimitive.Item> & {
  danger?: boolean;
}) {
  return (
    <ContextMenuPrimitive.Item
      className={cn(
        'flex cursor-pointer items-center gap-2 whitespace-nowrap rounded-md px-2.5 py-1.5 text-sm outline-none transition-colors',
        danger
          ? 'text-[var(--danger)] data-[highlighted]:bg-[var(--danger-soft)]'
          : 'text-[var(--fg-primary)] data-[highlighted]:bg-[var(--bg-hover)]',
        className
      )}
      {...props}
    />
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
          'z-50 rounded-lg border border-[var(--border-default)] bg-[var(--bg-elevated)] p-3 text-[var(--fg-primary)] shadow-[var(--shadow-md)] outline-none',
          className
        )}
        {...props}
      />
    </PopoverPrimitive.Portal>
  );
}

// ---- Tooltip ----
const TOOLTIP_SHORTCUT_RE =
  /(?:Ctrl|Shift|Alt|Meta|Cmd|⌘|⌥|⇧|Win|Super)(?:\s*\+\s*[^\s）)]+)+|(?:\b(?:Ctrl|Shift|Alt|Meta|Cmd|Enter|Esc|Escape|Tab|Backspace|Delete|Del|Space|F(?:1[0-2]|[1-9]))\b)/i;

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
      return { label: first, shortcut: rest, wrap: true };
    }
    return { label: normalized, shortcut: null, wrap: false };
  }

  // 2) 括号内快捷键：如「收起侧边栏 (Ctrl+\)」「撤销（Ctrl+Z）」
  const parenMatch = /^(.+?)\s*[(（]\s*([^()（）]+)\s*[)）]$/.exec(normalized);
  if (parenMatch) {
    const label = parenMatch[1]!.trim();
    const candidate = parenMatch[2]!.trim();
    if (label && TOOLTIP_SHORTCUT_RE.test(candidate)) {
      const wrap = label.length + candidate.length > 14 || candidate.includes('/') || candidate.length > 8;
      return { label, shortcut: candidate, wrap };
    }
  }

  // 3) 空格分隔的末尾快捷键：如「拷贝链接 Ctrl+Alt+L」
  const trailingMatch = /^(.+?)\s+((?:Ctrl|Shift|Alt|Meta|Cmd|⌘|⌥|⇧)\s*\+[^\s]+(?:\s*\/\s*(?:Ctrl|Shift|Alt|Meta|Cmd|⌘|⌥|⇧)\s*\+[^\s]+)*)$/i.exec(
    normalized
  );
  if (trailingMatch) {
    const label = trailingMatch[1]!.trim();
    const shortcut = trailingMatch[2]!.trim();
    if (label) {
      const wrap = label.length + shortcut.length > 14 || shortcut.includes('/') || shortcut.length > 8;
      return { label, shortcut, wrap };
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
        <span className="text-[11px] font-normal text-[#a1a1aa]">{parsed.shortcut}</span>
      </div>
    );
  }
  return (
    <div className="flex items-center gap-1.5 leading-snug">
      <span>{parsed.label}</span>
      <span className="text-[11px] font-normal text-[#a1a1aa]">{parsed.shortcut}</span>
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
        el.setAttribute('title', orig);
        savedTitlesRef.current.delete(el);
      }
    };

    const hide = () => {
      clearTimer();
      restoreTarget(currentTargetRef.current);
      currentTargetRef.current = null;
      setActive(null);
      setCoords(null);
    };

    const onPointerOver = (e: PointerEvent) => {
      const target = e.target as Element | null;
      const el = target?.closest?.('[title]') ?? null;
      if (!el) {
        // 如果鼠标仍在当前已剥离 title 的元素内，不要误隐藏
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
      // 立即暂存并移除原生 title，彻底阻止系统原生 tooltip 弹出
      savedTitlesRef.current.set(el, text);
      el.removeAttribute('title');
      currentTargetRef.current = el;

      timerRef.current = window.setTimeout(() => {
        if (currentTargetRef.current !== el || !el.isConnected) return;
        const rect = el.getBoundingClientRect();
        if (rect.width === 0 && rect.height === 0) return;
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
    window.addEventListener('scroll', hide, true);
    window.addEventListener('keydown', hide, true);
    window.addEventListener('blur', hide);

    return () => {
      hide();
      document.removeEventListener('pointerover', onPointerOver, true);
      document.removeEventListener('pointerout', onPointerOut, true);
      window.removeEventListener('pointerdown', hide, true);
      window.removeEventListener('scroll', hide, true);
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

    // 顶部栏按钮优先向下弹出；其余优先向上弹出（空间不足时向下）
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
      className="pointer-events-none z-[9999] max-w-[260px] rounded-lg border border-white/10 bg-[#1a1b1e] px-2.5 py-1.5 font-[family-name:var(--font-ui)] text-[12px] font-medium text-[#f4f4f5] shadow-[0_6px_18px_-4px_rgba(0,0,0,0.45)] transition-opacity duration-100"
    >
      <TooltipBody content={active.text} />
      {coords && (
        <span
          aria-hidden="true"
          style={{ left: `${coords.arrowLeft}px` }}
          className={cn(
            'absolute h-2 w-2 -translate-x-1/2 rotate-45 bg-[#1a1b1e]',
            coords.placement === 'bottom'
              ? '-top-[4px] border-l border-t border-white/10'
              : '-bottom-[4px] border-b border-r border-white/10'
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
          className="z-[9999] max-w-[260px] rounded-lg border border-white/10 bg-[#1a1b1e] px-2.5 py-1.5 font-[family-name:var(--font-ui)] text-[12px] font-medium text-[#f4f4f5] shadow-[0_6px_18px_-4px_rgba(0,0,0,0.45)]"
        >
          <TooltipBody content={content} />
          <TooltipPrimitive.Arrow width={10} height={5} className="fill-[#1a1b1e]" />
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
}: {
  checked: boolean;
  onCheckedChange: (checked: boolean) => void;
  disabled?: boolean;
}) {
  return (
    <SwitchPrimitive.Root
      checked={checked}
      onCheckedChange={onCheckedChange}
      disabled={disabled}
      className={cn(
        'inline-flex h-5 w-9 shrink-0 cursor-pointer items-center rounded-full border border-transparent transition-colors',
        checked ? 'bg-[var(--accent)]' : 'bg-[var(--bg-muted)]',
        'disabled:opacity-50'
      )}
    >
      <SwitchPrimitive.Thumb
        className={cn(
          'block h-3.5 w-3.5 rounded-full shadow transition-transform',
          checked ? 'translate-x-[18px] bg-[var(--accent-fg)]' : 'translate-x-[2px] bg-white'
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
        'inline-flex items-center gap-0.5 rounded-lg bg-[var(--bg-muted)] p-0.5',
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
        'inline-flex items-center justify-center rounded-md px-2.5 py-1 text-xs font-medium text-[var(--fg-secondary)] transition-all cursor-pointer',
        'data-[state=active]:bg-[var(--bg-surface)] data-[state=active]:text-[var(--fg-primary)] data-[state=active]:shadow-[var(--shadow-xs)]',
        className
      )}
      {...props}
    />
  );
}
