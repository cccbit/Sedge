import React, { useEffect, useRef, useState } from 'react';
import { Check, ChevronDown, Columns2, Folder, Pin, Plus, X } from 'lucide-react';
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
  onNewTab,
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
  onNewTab?: () => void;
}) {
  const [, setAutoUntitledTick] = useState(0);
  const [dragState, setDragState] = useState<{
    readonly sourcePath: string;
    readonly sourceIdx: number;
    readonly targetIdx: number;
    readonly offsetX: number;
    readonly shiftStep: number;
    readonly slotLeft: number;
    readonly slotWidth: number;
  } | null>(null);
  const tabListRef = useRef<HTMLDivElement | null>(null);
  const suppressNextClickRef = useRef(false);
  const pressRef = useRef<{
    sourcePath: string;
    startX: number;
    activated: boolean;
    isPreview: boolean;
    containerLeft: number;
    containerRight: number;
    sourceIdx: number;
    targetIdx: number;
    shiftStep: number;
    rects: Array<{ path: string; left: number; right: number; width: number; midX: number }>;
  } | null>(null);
  const callbacksRef = useRef({
    tabs,
    activePath,
    onSelectTab,
    onReorderTabs,
    onPromotePreviewTab,
  });
  callbacksRef.current = {
    tabs,
    activePath,
    onSelectTab,
    onReorderTabs,
    onPromotePreviewTab,
  };

  useEffect(() => {
    const onChange = () => setAutoUntitledTick((v) => v + 1);
    window.addEventListener(AUTO_UNTITLED_CHANGED_EVENT, onChange);
    return () => window.removeEventListener(AUTO_UNTITLED_CHANGED_EVENT, onChange);
  }, []);

  useEffect(() => {
    const onPointerMove = (e: PointerEvent) => {
      const s = pressRef.current;
      if (!s) return;

      const rawDx = e.clientX - s.startX;

      if (!s.activated) {
        if (Math.abs(rawDx) < 5) return;
        const container = tabListRef.current;
        if (!container) return;
        const containerRect = container.getBoundingClientRect();
        const tabEls = Array.from(
          container.querySelectorAll<HTMLElement>('[data-tab-path]')
        );
        const rects = tabEls.map((el) => {
          const r = el.getBoundingClientRect();
          return {
            path: el.dataset.tabPath ?? '',
            left: r.left,
            right: r.right,
            width: r.width,
            midX: r.left + r.width / 2,
          };
        });
        const sourceIdx = rects.findIndex((r) => r.path === s.sourcePath);
        if (sourceIdx === -1) return;

        s.activated = true;
        s.containerLeft = containerRect.left;
        s.containerRight = containerRect.right;
        s.rects = rects;
        s.sourceIdx = sourceIdx;
        s.targetIdx = sourceIdx;
        // 计算邻居标签的平滑让位距离（含间距）
        const sourceRect = rects[sourceIdx]!;
        const gap =
          rects.length >= 2
            ? Math.max(0, rects[1]!.left - rects[0]!.right)
            : 2;
        s.shiftStep = sourceRect.width + gap;

        document.body.style.userSelect = 'none';
        document.body.style.cursor = 'grabbing';
        if (s.isPreview) {
          s.isPreview = false;
          callbacksRef.current.onPromotePreviewTab?.(s.sourcePath);
        }
        // 拖动非当前标签时立即将其设为当前激活标签，避免旧位置继续保持激活高亮
        if (callbacksRef.current.activePath !== s.sourcePath) {
          callbacksRef.current.onSelectTab(s.sourcePath);
        }
      }

      const sourceRect = s.rects[s.sourceIdx];
      if (!sourceRect) return;
      const minOffsetX = s.containerLeft - sourceRect.left;
      const maxOffsetX = s.containerRight - sourceRect.right;
      const offsetX = Math.max(minOffsetX, Math.min(maxOffsetX, rawDx));
      const draggedCenterX = sourceRect.midX + offsetX;

      let targetIdx = s.sourceIdx;
      for (let i = s.sourceIdx + 1; i < s.rects.length; i++) {
        if (draggedCenterX >= s.rects[i]!.midX) {
          targetIdx = i;
        } else {
          break;
        }
      }
      if (targetIdx === s.sourceIdx) {
        for (let i = s.sourceIdx - 1; i >= 0; i--) {
          if (draggedCenterX <= s.rects[i]!.midX) {
            targetIdx = i;
          } else {
            break;
          }
        }
      }
      s.targetIdx = targetIdx;

      let slotLeft = sourceRect.left - s.containerLeft;
      if (targetIdx > s.sourceIdx) {
        slotLeft = s.rects[targetIdx]!.right - s.containerLeft - sourceRect.width;
      } else if (targetIdx < s.sourceIdx) {
        slotLeft = s.rects[targetIdx]!.left - s.containerLeft;
      }

      setDragState({
        sourcePath: s.sourcePath,
        sourceIdx: s.sourceIdx,
        targetIdx,
        offsetX,
        shiftStep: s.shiftStep,
        slotLeft,
        slotWidth: sourceRect.width,
      });
    };

    const finishDrag = () => {
      const s = pressRef.current;
      if (!s) return;
      const wasActivated = s.activated;
      const sourcePath = s.sourcePath;
      const targetRect = s.rects[s.targetIdx];
      const shouldReorder = wasActivated && s.targetIdx !== s.sourceIdx && Boolean(targetRect?.path);
      pressRef.current = null;
      if (wasActivated) {
        document.body.style.userSelect = '';
        document.body.style.cursor = '';
        setDragState(null);
        if (shouldReorder && targetRect) {
          callbacksRef.current.onReorderTabs?.(sourcePath, targetRect.path);
        }
        suppressNextClickRef.current = true;
        window.setTimeout(() => {
          suppressNextClickRef.current = false;
        }, 80);
      }
    };

    window.addEventListener('pointermove', onPointerMove);
    window.addEventListener('pointerup', finishDrag);
    window.addEventListener('pointercancel', finishDrag);
    return () => {
      window.removeEventListener('pointermove', onPointerMove);
      window.removeEventListener('pointerup', finishDrag);
      window.removeEventListener('pointercancel', finishDrag);
    };
  }, []);

  if (tabs.length === 0 && !onNewTab) return null;

  const isCompact = tabs.length >= 10;

  return (
    <div
      data-tauri-drag-region
      className={cn(
        'flex h-10 min-w-0 flex-1 items-end bg-transparent pl-5 pr-6',
        className
      )}
    >
      {/* 浏览器式一体化自适应压缩标签列表：激活标签带连续同色边线与外翻凹角，零闪烁切换 */}
      <div
        ref={tabListRef}
        data-tauri-drag-region
        role="tablist"
        aria-label="已打开的标签页"
        className="relative flex h-full min-w-0 flex-1 items-end gap-0.5 pt-[3px]"
      >
        {/* 跟随目标落位的柔和凹槽占位指示 */}
        {dragState && (
          <span
            aria-hidden="true"
            style={{
              width: `${dragState.slotWidth}px`,
              transform: `translateX(${dragState.slotLeft}px)`,
            }}
            className="pointer-events-none absolute bottom-[3px] left-0 z-10 h-[34px] rounded-[8px] border border-dashed border-[var(--border-strong)] bg-[var(--accent-soft)]/45 transition-transform duration-180 ease-[cubic-bezier(0.22,1,0.36,1)]"
          />
        )}

        {tabs.map((tab, idx) => {
          const isActive = tab.relativePath === activePath;
          const prevTab = idx > 0 ? tabs[idx - 1] : undefined;
          const showDivider = Boolean(
            !dragState && prevTab && !isActive && prevTab.relativePath !== activePath
          );
          const displayTitle = tab.isFolder
            ? tab.title
            : formatAutoUntitledDisplayName(tab.title, tab.relativePath);
          const isDragging = dragState?.sourcePath === tab.relativePath;

          let siblingShiftX = 0;
          if (dragState && !isDragging) {
            if (
              dragState.targetIdx > dragState.sourceIdx &&
              idx > dragState.sourceIdx &&
              idx <= dragState.targetIdx
            ) {
              siblingShiftX = -dragState.shiftStep;
            } else if (
              dragState.targetIdx < dragState.sourceIdx &&
              idx >= dragState.targetIdx &&
              idx < dragState.sourceIdx
            ) {
              siblingShiftX = dragState.shiftStep;
            }
          }

          return (
            <React.Fragment key={tab.relativePath}>
              {showDivider && (
                <span
                  aria-hidden="true"
                  className="mb-[13px] h-3.5 w-px shrink-0 bg-[var(--border-default)]/75"
                />
              )}
              <ContextMenu>
                <ContextMenuTrigger asChild>
                  <div
                    role="tab"
                    data-tab-path={tab.relativePath}
                    aria-selected={isActive}
                    style={
                      isDragging
                        ? {
                            transform: `translateX(${dragState.offsetX}px) scale(1.015)`,
                            zIndex: 40,
                          }
                        : dragState
                          ? {
                              transform: `translateX(${siblingShiftX}px)`,
                              transition: 'transform 180ms cubic-bezier(0.22, 1, 0.36, 1)',
                            }
                          : undefined
                    }
                    onPointerDown={(e) => {
                      if (e.button !== 0) return;
                      if ((e.target as HTMLElement).closest('button')) return;
                      pressRef.current = {
                        sourcePath: tab.relativePath,
                        startX: e.clientX,
                        activated: false,
                        isPreview: Boolean(tab.isPreview),
                        containerLeft: 0,
                        containerRight: 0,
                        sourceIdx: idx,
                        targetIdx: idx,
                        shiftStep: 0,
                        rects: [],
                      };
                    }}
                    onClick={() => {
                      if (suppressNextClickRef.current) return;
                      onSelectTab(tab.relativePath);
                    }}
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
                      isActive && !isDragging
                        ? 'z-30 -mb-px h-[38px] rounded-t-[10px] border-x border-t border-[var(--border-default)] bg-[var(--bg-surface)] pb-[3px] font-medium text-[var(--fg-primary)]'
                        : isDragging
                          ? 'z-40 mb-[3px] h-[34px] cursor-grabbing rounded-[8px] border border-[var(--border-default)] bg-[var(--bg-elevated)] font-medium text-[var(--fg-primary)] shadow-[var(--shadow-md)]'
                          : 'h-[37px] rounded-t-[10px] border-x border-t border-transparent bg-transparent pb-[2px] text-[var(--fg-muted)] hover:bg-[var(--bg-hover)] hover:text-[var(--fg-primary)]'
                    )}
                  >
                    {/* 浏览器激活标签页左下 / 右下外翻凹圆角（含与主画布完全同色的 1px 连续描边，拖动浮起时隐藏避免分离） */}
                    {isActive && !isDragging && (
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
                          'pointer-events-none absolute right-2.5 top-[calc(50%-1.5px)] h-1.5 w-1.5 -translate-y-1/2 rounded-full bg-[var(--accent)]',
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
                          'absolute right-1.5 top-[calc(50%-1.5px)] flex h-5 w-5 -translate-y-1/2 items-center justify-center rounded-md text-[var(--fg-muted)] hover:bg-[var(--bg-active)] hover:text-[var(--fg-primary)] cursor-pointer',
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

        {/* 紧贴标签右侧的新建标签页按钮 */}
        {onNewTab && (
          <button
            type="button"
            title="新建标签页 (Ctrl+N)"
            aria-label="新建标签页"
            onClick={onNewTab}
            className={cn(
              'mb-[6px] flex h-7 w-7 shrink-0 items-center justify-center rounded-md text-[var(--fg-secondary)] outline-none transition-colors hover:bg-[var(--bg-hover)] hover:text-[var(--fg-primary)] focus-visible:ring-1 focus-visible:ring-[var(--accent)] cursor-pointer',
              tabs.length > 0 && 'ml-1.5'
            )}
          >
            <Plus className="h-4 w-4" strokeWidth={1.75} />
          </button>
        )}

        {/* 仅在标签非常多时紧贴最后一个标签显示「查看全部标签页」下拉按钮 */}
        {isCompact && (
          <DropdownMenu>
            <DropdownMenuTrigger asChild>
              <button
                type="button"
                title={`查看全部标签页 (${tabs.length})`}
                aria-label="查看全部标签页"
                className="mb-[6px] ml-1 flex h-7 w-7 shrink-0 items-center justify-center rounded-md text-[var(--fg-secondary)] outline-none transition-colors hover:bg-[var(--bg-hover)] hover:text-[var(--fg-primary)] focus-visible:ring-1 focus-visible:ring-[var(--accent)] cursor-pointer"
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
