import React, { useEffect, useState } from 'react';
import { Check, ChevronDown, Columns2, Pin, X } from 'lucide-react';
import {
  AUTO_UNTITLED_CHANGED_EVENT,
  formatAutoUntitledDisplayName,
} from '@sedge/core';
import type { ContentKind } from '@sedge/shared-types';
import { cn } from '../primitives/cn';
import {
  ContextMenu,
  ContextMenuContent,
  ContextMenuItem,
  ContextMenuSeparator,
  ContextMenuTrigger,
  DropdownMenu,
  DropdownMenuContent,
  DropdownMenuItem,
  DropdownMenuTrigger,
} from '../primitives/Overlay';
import { ContentKindIcon } from './ContentKindIcon';

export interface OpenTabItem {
  readonly relativePath: string;
  readonly title: string;
  readonly contentKind: ContentKind;
  readonly isDirty: boolean;
  readonly isPinned?: boolean;
}

export function WorkspaceTabBar({
  tabs,
  activePath,
  documentIcons,
  className,
  onSelectTab,
  onCloseTab,
  onCloseOtherTabs,
  onTogglePinTab,
  onSplitRight,
}: {
  tabs: OpenTabItem[];
  activePath: string | null;
  documentIcons?: Record<string, string>;
  className?: string;
  onSelectTab: (path: string) => void;
  onCloseTab: (path: string) => void;
  onCloseOtherTabs: (path: string) => void;
  onTogglePinTab: (path: string) => void;
  onSplitRight: (path: string) => void;
}) {
  const [, setAutoUntitledTick] = useState(0);

  useEffect(() => {
    const onChange = () => setAutoUntitledTick((v) => v + 1);
    window.addEventListener(AUTO_UNTITLED_CHANGED_EVENT, onChange);
    return () => window.removeEventListener(AUTO_UNTITLED_CHANGED_EVENT, onChange);
  }, []);

  if (tabs.length === 0) return null;

  const isCompact = tabs.length >= 10;

  return (
    <div
      data-tauri-drag-region
      className={cn(
        'flex h-9 min-w-0 flex-1 items-center overflow-hidden border-b border-[var(--border-subtle)] bg-[var(--bg-app)] pl-1.5 pr-28',
        className
      )}
    >
      {/* 浏览器式自适应压缩标签列表：标签越多自动等比缩小，直到仅显示图标，全部标签永远同屏可点 */}
      <div
        data-tauri-drag-region
        role="tablist"
        aria-label="已打开的标签页"
        className="flex h-full min-w-0 flex-1 items-center gap-0.5 overflow-hidden"
      >
        {tabs.map((tab, idx) => {
          const isActive = tab.relativePath === activePath;
          const prevTab = idx > 0 ? tabs[idx - 1] : undefined;
          const showDivider = Boolean(prevTab && !isActive && prevTab.relativePath !== activePath);
          const displayTitle = formatAutoUntitledDisplayName(tab.title, tab.relativePath);
          return (
            <React.Fragment key={tab.relativePath}>
              {showDivider && (
                <span
                  aria-hidden="true"
                  className="h-3.5 w-px shrink-0 bg-[var(--border-default)]/70"
                />
              )}
              <ContextMenu>
              <ContextMenuTrigger asChild>
                <div
                  role="tab"
                  aria-selected={isActive}
                  onClick={() => onSelectTab(tab.relativePath)}
                  onAuxClick={(e) => {
                    if (e.button === 1 && !tab.isPinned) {
                      e.preventDefault();
                      onCloseTab(tab.relativePath);
                    }
                  }}
                  title={displayTitle}
                  className={cn(
                    'group relative flex h-7 min-w-[30px] max-w-[180px] flex-1 basis-0 cursor-pointer items-center justify-center gap-1.5 overflow-hidden rounded-md px-2 text-[0.8125rem] transition-[background-color,color] duration-100',
                    tabs.length === 1
                      ? 'flex-none max-w-[220px] justify-start px-2 text-[var(--fg-primary)] font-medium'
                      : isActive
                        ? 'bg-[var(--bg-active)] text-[var(--fg-primary)] font-medium'
                        : 'text-[var(--fg-secondary)] hover:bg-[var(--bg-hover)] hover:text-[var(--fg-primary)]'
                  )}
                >
                  {documentIcons?.[tab.relativePath] ? (
                    <span className="inline-flex h-4 w-4 shrink-0 items-center justify-center text-[13px] leading-none">
                      {documentIcons[tab.relativePath]}
                    </span>
                  ) : (
                    <ContentKindIcon
                      kind={tab.contentKind}
                      className="h-3.5 w-3.5 shrink-0 text-[var(--sidebar-icon)]"
                    />
                  )}
                  <span
                    className={cn(
                      'min-w-0 flex-1 whitespace-nowrap overflow-hidden empty:hidden',
                      isActive || (!tab.isPinned && (!isCompact || isActive))
                        ? tab.isDirty
                          ? '[mask-image:linear-gradient(to_left,transparent_18px,black_36px)]'
                          : '[mask-image:linear-gradient(to_left,transparent_0px,black_18px)] group-hover:[mask-image:linear-gradient(to_left,transparent_18px,black_36px)]'
                        : '[mask-image:linear-gradient(to_left,transparent_0px,black_14px)]',
                      isActive && !tab.isPinned && '[mask-image:linear-gradient(to_left,transparent_18px,black_36px)]'
                    )}
                  >
                    {displayTitle}
                  </span>
                  {tab.isPinned && !isCompact && (
                    <Pin className="h-3 w-3 shrink-0 text-[var(--accent)]" />
                  )}
                  {tab.isDirty && (
                    <span
                      title="有未保存的修改"
                      className={cn(
                        'pointer-events-none absolute right-2 top-1/2 h-1.5 w-1.5 -translate-y-1/2 rounded-full bg-[var(--accent)] transition-opacity duration-150',
                        !tab.isPinned && 'group-hover:opacity-0',
                        isActive && !tab.isPinned && 'opacity-0',
                        isCompact && 'right-1 top-1.5 translate-y-0'
                      )}
                    />
                  )}
                  {!tab.isPinned && (!isCompact || isActive) && (
                    <button
                      type="button"
                      aria-label="关闭标签"
                      onClick={(e) => {
                        e.stopPropagation();
                        onCloseTab(tab.relativePath);
                      }}
                      className={cn(
                        'absolute right-1 top-1/2 flex h-5 w-5 -translate-y-1/2 items-center justify-center rounded text-[var(--fg-muted)] transition-[opacity,background-color,color] duration-150 hover:bg-[var(--bg-active)] hover:text-[var(--fg-primary)] cursor-pointer',
                        isActive
                          ? 'opacity-80 hover:opacity-100'
                          : 'opacity-0 group-hover:opacity-100'
                      )}
                    >
                      <X className="h-3 w-3" />
                    </button>
                  )}
                </div>
              </ContextMenuTrigger>

              <ContextMenuContent>
                <ContextMenuItem onSelect={() => onSplitRight(tab.relativePath)}>
                  <Columns2 className="h-3.5 w-3.5 text-[var(--sidebar-icon)]" />
                  向右分屏对照打开
                </ContextMenuItem>
                <ContextMenuItem onSelect={() => onTogglePinTab(tab.relativePath)}>
                  <Pin className="h-3.5 w-3.5 text-[var(--sidebar-icon)]" />
                  {tab.isPinned ? '取消固定标签页' : '固定标签页'}
                </ContextMenuItem>
                <ContextMenuSeparator />
                <ContextMenuItem onSelect={() => onCloseOtherTabs(tab.relativePath)}>
                  关闭其他标签页
                </ContextMenuItem>
                {!tab.isPinned && (
                  <ContextMenuItem onSelect={() => onCloseTab(tab.relativePath)}>
                    关闭当前标签页
                  </ContextMenuItem>
                )}
              </ContextMenuContent>
            </ContextMenu>
            </React.Fragment>
          );
        })}

        {/* 仅在标签非常多时紧贴最后一个标签显示「查看全部标签页」下拉按钮 */}
        {isCompact && (
          <DropdownMenu>
            <DropdownMenuTrigger asChild>
              <button
                type="button"
                title={`查看全部标签页 (${tabs.length})`}
                aria-label="查看全部标签页"
                className="ml-0.5 flex h-7 w-7 shrink-0 items-center justify-center rounded-md text-[var(--fg-secondary)] transition-colors hover:bg-[var(--bg-hover)] hover:text-[var(--fg-primary)] cursor-pointer"
              >
                <ChevronDown className="h-3.5 w-3.5" />
              </button>
            </DropdownMenuTrigger>
            <DropdownMenuContent align="start" className="sedge-scroll max-h-80 w-64 overflow-y-auto">
              {tabs.map((tab) => {
                const isActive = tab.relativePath === activePath;
                const displayTitle = formatAutoUntitledDisplayName(tab.title, tab.relativePath);
                return (
                  <DropdownMenuItem
                    key={tab.relativePath}
                    onSelect={() => onSelectTab(tab.relativePath)}
                    className="group/item flex items-center gap-2"
                  >
                    <ContentKindIcon
                      kind={tab.contentKind}
                      className="h-3.5 w-3.5 shrink-0 text-[var(--sidebar-icon)]"
                    />
                    <span
                      className={cn(
                        'min-w-0 flex-1 truncate',
                        isActive && 'font-medium text-[var(--fg-primary)]'
                      )}
                    >
                      {displayTitle}
                    </span>
                    {tab.isDirty && (
                      <span className="h-1.5 w-1.5 shrink-0 rounded-full bg-[var(--accent)]" />
                    )}
                    {isActive && <Check className="h-3.5 w-3.5 shrink-0 text-[var(--accent)]" />}
                    {!tab.isPinned && (
                      <button
                        type="button"
                        aria-label="关闭标签"
                        onClick={(e) => {
                          e.stopPropagation();
                          onCloseTab(tab.relativePath);
                        }}
                        className="rounded p-0.5 text-[var(--fg-muted)] opacity-0 transition-opacity hover:bg-[var(--bg-active)] hover:text-[var(--fg-primary)] group-hover/item:opacity-100 cursor-pointer"
                      >
                        <X className="h-3 w-3" />
                      </button>
                    )}
                  </DropdownMenuItem>
                );
              })}
            </DropdownMenuContent>
          </DropdownMenu>
        )}
      </div>
    </div>
  );
}
