import React, { useEffect, useState } from 'react';
import { Columns2, Pin, X } from 'lucide-react';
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
  onSelectTab,
  onCloseTab,
  onCloseOtherTabs,
  onTogglePinTab,
  onSplitRight,
}: {
  tabs: OpenTabItem[];
  activePath: string | null;
  documentIcons?: Record<string, string>;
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

  return (
    <div className="flex h-9 shrink-0 items-center gap-0.5 overflow-hidden border-b border-[var(--border-subtle)] bg-[var(--bg-app)] px-1.5">
      {tabs.map((tab) => {
        const isActive = tab.relativePath === activePath;
        const displayTitle = formatAutoUntitledDisplayName(tab.title, tab.relativePath);
        return (
          <ContextMenu key={tab.relativePath}>
            <ContextMenuTrigger asChild>
              <div
                onClick={() => onSelectTab(tab.relativePath)}
                title={displayTitle}
                className={cn(
                  'group flex h-7 min-w-[44px] max-w-[190px] flex-1 basis-0 cursor-pointer items-center gap-1.5 overflow-hidden rounded-md px-2 text-[0.8125rem] transition-[background-color,color,border-color] duration-100',
                  isActive
                    ? 'bg-[var(--bg-surface)] text-[var(--fg-primary)] font-medium shadow-[var(--shadow-xs)] border border-[var(--border-subtle)]'
                    : 'text-[var(--fg-secondary)] hover:bg-[var(--bg-hover)] hover:text-[var(--fg-primary)] border border-transparent'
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
                <span className="min-w-0 flex-1 truncate">{displayTitle}</span>
                {tab.isPinned && (
                  <Pin className="h-3 w-3 shrink-0 text-[var(--accent)]" />
                )}
                {tab.isDirty && (
                  <span
                    title="尚未落盘保存"
                    className="h-1.5 w-1.5 shrink-0 rounded-full bg-[var(--accent)]"
                  />
                )}
                {!tab.isPinned && (
                  <button
                    type="button"
                    aria-label="关闭标签"
                    onClick={(e) => {
                      e.stopPropagation();
                      onCloseTab(tab.relativePath);
                    }}
                    className={cn(
                      'shrink-0 rounded p-0.5 text-[var(--fg-muted)] hover:bg-[var(--bg-active)] hover:text-[var(--fg-primary)] cursor-pointer',
                      isActive ? 'opacity-75 hover:opacity-100' : 'opacity-0 group-hover:opacity-100'
                    )}
                  >
                    <X className="h-3 w-3" />
                  </button>
                )}
              </div>
            </ContextMenuTrigger>

            <ContextMenuContent>
              <ContextMenuItem onSelect={() => onSplitRight(tab.relativePath)}>
                <Columns2 className="h-3.5 w-3.5 text-[var(--fg-muted)]" />
                向右分屏对照打开
              </ContextMenuItem>
              <ContextMenuItem onSelect={() => onTogglePinTab(tab.relativePath)}>
                <Pin className="h-3.5 w-3.5 text-[var(--fg-muted)]" />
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
        );
      })}
    </div>
  );
}
