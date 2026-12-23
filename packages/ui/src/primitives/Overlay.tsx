import React from 'react';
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
          'fixed inset-0 z-50 bg-black/35 backdrop-blur-[2px] motion-safe:transition-opacity motion-safe:duration-150',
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
export const TooltipProvider = TooltipPrimitive.Provider;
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
    <TooltipPrimitive.Root delayDuration={380}>
      <TooltipPrimitive.Trigger asChild>{children}</TooltipPrimitive.Trigger>
      <TooltipPrimitive.Portal>
        <TooltipPrimitive.Content
          side={side}
          sideOffset={6}
          className="z-50 rounded-md border border-[var(--border-subtle)] bg-[var(--bg-elevated)] px-2 py-1 text-[0.6875rem] font-medium text-[var(--fg-primary)] shadow-[var(--shadow-md)]"
        >
          {content}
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
