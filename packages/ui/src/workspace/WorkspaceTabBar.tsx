import React, { useEffect, useState } from 'react';
import { Check, ChevronDown, Columns2, Folder, Pin, X } from 'lucide-react';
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
  readonly contentKind?: ContentKind;
  /** 标识该标签页为文件夹浏览标签 */
  readonly isFolder?: boolean;
  readonly isDirty: boolean;
  readonly isPinned?: boolean;
  /** VS Code 风格预览标签（单击侧边栏打开，斜体展示，全局最多 1 个，再次单击会被原位替换） */
  readonly isPreview?: boolean;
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
  onPromotePreviewTab,
  onReorderTabs,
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
  onPromotePreviewTab?: (path: string) => void;
  onReorderTabs?: (sourcePath: string, targetPath: string) => void;
  onSplitRight: (path: string) => void;
}) {
  const [, setAutoUntitledTick] = useState(0);
  const [draggingPath, setDraggingPath] = useState<string | null>(null);
  const [dragOverPath, setDragOverPath] = useState<string | null>(null);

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
        'flex h-10 min-w-0 flex-1 items-end bg-transparent pl-7 pr-20',
        className
      )}
    >
      {/* 浏览器式一体化自适应压缩标签列表：激活标签带连续同色边线与外翻凹角，零闪烁切换 */}
      <div
        data-tauri-drag-region
        role="tablist"
        aria-label="已打开的标签页"
        className="flex h-full min-w-0 flex-1 items-end gap-0.5 pt-1.5"
      >
        {tabs.map((tab, idx) => {
          const isActive = tab.relativePath === activePath;
          const prevTab = idx > 0 ? tabs[idx - 1] : undefined;
          const showDivider = Boolean(prevTab && !isActive && prevTab.relativePath !== activePath);
          const displayTitle = tab.isFolder
            ? tab.title
            : formatAutoUntitledDisplayName(tab.title, tab.relativePath);
          const isDragging = draggingPath === tab.relativePath;
          const isDragOver = dragOverPath === tab.relativePath && draggingPath !== tab.relativePath;

          return (
            <React.Fragment key={tab.relativePath}>
              {showDivider && (
                <span
                  aria-hidden="true"
                  className="mb-2.5 h-3.5 w-px shrink-0 bg-[var(--border-default)]/75"
                />
              )}
              <ContextMenu>
                <ContextMenuTrigger asChild>
                  <div
                    role="tab"
                    aria-selected={isActive}
                    draggable
                    onDragStart={(e) => {
                      setDraggingPath(tab.relativePath);
                      e.dataTransfer.effectAllowed = 'move';
                      e.dataTransfer.setData('text/plain', tab.relativePath);
                      // 拖动标签时立即将预览标签转为固定标签
                      if (tab.isPreview) {
                        onPromotePreviewTab?.(tab.relativePath);
                      }
                    }}
                    onDragOver={(e) => {
                      if (!draggingPath || draggingPath === tab.relativePath) return;
                      e.preventDefault();
                      e.dataTransfer.dropEffect = 'move';
                      if (dragOverPath !== tab.relativePath) {
                        setDragOverPath(tab.relativePath);
                      }
                    }}
                    onDragLeave={() => {
                      if (dragOverPath === tab.relativePath) {
                        setDragOverPath(null);
                      }
                    }}
                    onDrop={(e) => {
                      e.preventDefault();
                      const source = draggingPath || e.dataTransfer.getData('text/plain');
                      if (source && source !== tab.relativePath) {
                        onReorderTabs?.(source, tab.relativePath);
                      }
                      setDraggingPath(null);
                      setDragOverPath(null);
                    }}
                    onDragEnd={() => {
                      setDraggingPath(null);
                      setDragOverPath(null);
                    }}
                    onClick={() => onSelectTab(tab.relativePath)}
                    onDoubleClick={() => {
                      if (tab.isPreview) {
                        onPromotePreviewTab?.(tab.relativePath);
                      }
                    }}
                    onMouseDown={(e) => {
                      if (e.button === 1) e.preventDefault();
                    }}
                    onAuxClick={(e) => {
                      if (e.button === 1 && !tab.isPinned) {
                        e.preventDefault();
                        onCloseTab(tab.relativePath);
                      }
                    }}
                    title={
                      tab.isPreview
                        ? tab.isFolder
                          ? `${displayTitle}（预览标签，双击可固定）`
                          : `${displayTitle}（预览标签，双击或编辑可固定）`
                        : displayTitle
                    }
                    className={cn(
                      'group relative flex min-w-[34px] max-w-[200px] flex-1 basis-0 cursor-pointer items-center gap-1.5 px-3 text-[0.8125rem] select-none',
                      tabs.length === 1 && 'flex-none min-w-[140px] max-w-[220px]',
                      isActive
                        ? 'z-30 -mb-px h-[35px] rounded-t-[10px] border-x border-t border-[var(--border-default)] bg-[var(--bg-surface)] pb-px font-medium text-[var(--fg-primary)]'
                        : 'h-[34px] rounded-t-[10px] border-x border-t border-transparent bg-transparent text-[var(--fg-muted)] hover:bg-[var(--bg-hover)] hover:text-[var(--fg-primary)]',
                      isDragging && 'opacity-50',
                      isDragOver && 'ring-1 ring-[var(--accent)]'
                    )}
                  >
                    {/* 浏览器激活标签页左下 / 右下外翻凹圆角（含与主画布完全同色的 1px 连续描边） */}
                    {isActive && (
                      <>
                        <svg
                          aria-hidden="true"
                          viewBox="0 0 10 11"
                          className="pointer-events-none absolute bottom-0 -left-[10px] h-[11px] w-[10px] shrink-0"
                        >
                          <path
                            d="M10 0 L10 11 L0 11 L0 10.5 A9.5 9.5 0 0 0 9.5 1 L9.5 0 Z"
                            fill="var(--bg-surface)"
                          />
                          <path
                            d="M9.5 0 L9.5 1 A9.5 9.5 0 0 1 0 10.5"
                            fill="none"
                            stroke="var(--border-default)"
                            strokeWidth="1"
                          />
                        </svg>
                        <svg
                          aria-hidden="true"
                          viewBox="0 0 10 11"
                          className="pointer-events-none absolute bottom-0 -right-[10px] h-[11px] w-[10px] shrink-0"
                        >
                          <path
                            d="M0 0 L0 11 L10 11 L10 10.5 A9.5 9.5 0 0 1 0.5 1 L0.5 0 Z"
                            fill="var(--bg-surface)"
                          />
                          <path
                            d="M0.5 0 L0.5 1 A9.5 9.5 0 0 0 10 10.5"
                            fill="none"
                            stroke="var(--border-default)"
                            strokeWidth="1"
                          />
                        </svg>
                      </>
                    )}

                    <div className="flex min-w-0 flex-1 items-center gap-1.5 overflow-hidden">
                      {tab.isFolder ? (
                        <Folder
                          className={cn(
                            'h-3.5 w-3.5 shrink-0 text-[var(--sidebar-icon)]',
                            !isActive && 'opacity-70 group-hover:opacity-100'
                          )}
                          strokeWidth={1.75}
                        />
                      ) : documentIcons?.[tab.relativePath] ? (
                        <span
                          className={cn(
                            'inline-flex h-4 w-4 shrink-0 items-center justify-center text-[13px] leading-none',
                            !isActive && 'opacity-75 group-hover:opacity-100'
                          )}
                        >
                          {documentIcons[tab.relativePath]}
                        </span>
                      ) : tab.contentKind ? (
                        <ContentKindIcon
                          kind={tab.contentKind}
                          className={cn(
                            'h-3.5 w-3.5 shrink-0 text-[var(--sidebar-icon)]',
                            !isActive && 'opacity-70 group-hover:opacity-100'
                          )}
                        />
                      ) : null}
                      <span
                        className={cn(
                          'min-w-0 flex-1 whitespace-nowrap overflow-hidden empty:hidden',
                          tab.isPreview && 'italic',
                          isActive || (!tab.isPinned && (!isCompact || isActive))
                            ? tab.isDirty
                              ? '[mask-image:linear-gradient(to_left,transparent_18px,black_36px)]'
                              : '[mask-image:linear-gradient(to_left,transparent_0px,black_18px)] group-hover:[mask-image:linear-gradient(to_left,transparent_18px,black_36px)]'
                            : '[mask-image:linear-gradient(to_left,transparent_0px,black_14px)]',
                          isActive &&
                            !tab.isPinned &&
                            '[mask-image:linear-gradient(to_left,transparent_18px,black_36px)]'
                        )}
                      >
                        {displayTitle}
                      </span>
                    </div>

                    {tab.isPinned && !isCompact && (
                      <Pin className="h-3 w-3 shrink-0 text-[var(--accent)]" />
                    )}
                    {tab.isDirty && (
                      <span
                        title="有未保存的修改"
                        className={cn(
                          'pointer-events-none absolute right-2.5 top-1/2 h-1.5 w-1.5 -translate-y-1/2 rounded-full bg-[var(--accent)]',
                          !tab.isPinned && 'group-hover:opacity-0',
                          isActive && !tab.isPinned && 'opacity-0',
                          isCompact && 'right-1.5 top-1.5 translate-y-0'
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
                          'absolute right-1.5 top-1/2 flex h-5 w-5 -translate-y-1/2 items-center justify-center rounded-md text-[var(--fg-muted)] hover:bg-[var(--bg-active)] hover:text-[var(--fg-primary)] cursor-pointer',
                          isActive
                            ? 'opacity-75 hover:opacity-100'
                            : 'opacity-0 group-hover:opacity-100'
                        )}
                      >
                        <X className="h-3 w-3" />
                      </button>
                    )}
                  </div>
                </ContextMenuTrigger>

                <ContextMenuContent>
                  {tab.isPreview && (
                    <ContextMenuItem onSelect={() => onPromotePreviewTab?.(tab.relativePath)}>
                      <Pin className="h-3.5 w-3.5 text-[var(--sidebar-icon)]" />
                      转为常驻标签页
                    </ContextMenuItem>
                  )}
                  {!tab.isFolder && (
                    <ContextMenuItem onSelect={() => onSplitRight(tab.relativePath)}>
                      <Columns2 className="h-3.5 w-3.5 text-[var(--sidebar-icon)]" />
                      向右分屏对照打开
                    </ContextMenuItem>
                  )}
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
                className="mb-[3px] ml-1 flex h-7 w-7 shrink-0 items-center justify-center rounded-md text-[var(--fg-secondary)] outline-none transition-colors hover:bg-[var(--bg-hover)] hover:text-[var(--fg-primary)] focus-visible:ring-1 focus-visible:ring-[var(--accent)] cursor-pointer"
              >
                <ChevronDown className="h-3.5 w-3.5" />
              </button>
            </DropdownMenuTrigger>
            <DropdownMenuContent
              align="start"
              onCloseAutoFocus={(e) => e.preventDefault()}
              className="sedge-scroll max-h-80 w-64 overflow-y-auto"
            >
              {tabs.map((tab) => {
                const isActive = tab.relativePath === activePath;
                const displayTitle = tab.isFolder
                  ? tab.title
                  : formatAutoUntitledDisplayName(tab.title, tab.relativePath);
                return (
                  <DropdownMenuItem
                    key={tab.relativePath}
                    onSelect={() => onSelectTab(tab.relativePath)}
                    className="group/item flex items-center gap-2"
                  >
                    {tab.isFolder ? (
                      <Folder
                        className="h-3.5 w-3.5 shrink-0 text-[var(--sidebar-icon)]"
                        strokeWidth={1.75}
                      />
                    ) : tab.contentKind ? (
                      <ContentKindIcon
                        kind={tab.contentKind}
                        className="h-3.5 w-3.5 shrink-0 text-[var(--sidebar-icon)]"
                      />
                    ) : null}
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
