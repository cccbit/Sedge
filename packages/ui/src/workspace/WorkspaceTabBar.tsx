import React, { useCallback, useEffect, useRef, useState } from 'react';
import { ArrowLeftRight, Check, ChevronDown, Columns2, Folder, Pin, Plus, X } from 'lucide-react';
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
  /** 标签页稳定标识：重命名文档时保持组件实例不卸载、焦点不丢失 */
  readonly tabId?: string;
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
  isSplitMode = false,
  splitPath = null,
  splitAnchorPath = null,
  activePane = 'left',
  onSelectPane,
  onSwapSplit,
  onCloseSplit,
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
  isSplitMode?: boolean;
  splitPath?: string | null;
  splitAnchorPath?: string | null;
  activePane?: 'left' | 'right';
  onSelectPane?: (pane: 'left' | 'right') => void;
  onSwapSplit?: () => void;
  onCloseSplit?: () => void;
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
  const barRef = useRef<HTMLDivElement | null>(null);
  const tabListRef = useRef<HTMLDivElement | null>(null);
  const [barWidth, setBarWidth] = useState(0);
  const [scrollState, setScrollState] = useState({
    hasOverflow: false,
    canScrollLeft: false,
    canScrollRight: false,
  });
  const suppressNextClickRef = useRef(false);
  const pressRef = useRef<{
    sourcePath: string;
    startX: number;
    activated: boolean;
    isPreview: boolean;
    containerLeft: number;
    containerRight: number;
    scrollLeft: number;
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

  const syncScrollState = useCallback(() => {
    const el = tabListRef.current;
    if (!el) return;
    const maxScroll = el.scrollWidth - el.clientWidth;
    const hasOverflow = maxScroll > 2;
    const canScrollLeft = hasOverflow && el.scrollLeft > 2;
    const canScrollRight = hasOverflow && el.scrollLeft < maxScroll - 2;
    setScrollState((prev) =>
      prev.hasOverflow === hasOverflow &&
      prev.canScrollLeft === canScrollLeft &&
      prev.canScrollRight === canScrollRight
        ? prev
        : { hasOverflow, canScrollLeft, canScrollRight }
    );
  }, []);

  useEffect(() => {
    const barEl = barRef.current;
    if (!barEl) return;
    const syncBarWidth = () => {
      const nextWidth = barEl.clientWidth;
      setBarWidth((prev) => (prev === nextWidth ? prev : nextWidth));
    };
    syncBarWidth();
    const ro =
      typeof ResizeObserver !== 'undefined'
        ? new ResizeObserver(() => {
            syncBarWidth();
            syncScrollState();
          })
        : null;
    ro?.observe(barEl);
    return () => ro?.disconnect();
  }, [syncScrollState]);

  useEffect(() => {
    const el = tabListRef.current;
    if (!el) return;
    syncScrollState();
    const onScroll = () => syncScrollState();
    el.addEventListener('scroll', onScroll, { passive: true });
    const ro =
      typeof ResizeObserver !== 'undefined'
        ? new ResizeObserver(() => syncScrollState())
        : null;
    ro?.observe(el);
    return () => {
      el.removeEventListener('scroll', onScroll);
      ro?.disconnect();
    };
  }, [syncScrollState, barWidth, tabs.length, isSplitMode, splitPath]);

  useEffect(() => {
    const container = tabListRef.current;
    if (!container || !activePath) return;
    const rafId = window.requestAnimationFrame(() => {
      const activeEl = Array.from(
        container.querySelectorAll<HTMLElement>('[data-tab-path]')
      ).find((el) => el.dataset.tabPath === activePath);
      if (activeEl && container.scrollWidth > container.clientWidth + 1) {
        const cornerMargin = 10;
        const elLeft = activeEl.offsetLeft - cornerMargin;
        const elRight = activeEl.offsetLeft + activeEl.offsetWidth + cornerMargin;
        const viewLeft = container.scrollLeft;
        const viewRight = viewLeft + container.clientWidth;
        if (elRight > viewRight) {
          container.scrollTo({ left: elRight - container.clientWidth, behavior: 'smooth' });
        } else if (elLeft < viewLeft) {
          container.scrollTo({ left: Math.max(0, elLeft), behavior: 'smooth' });
        }
      }
      syncScrollState();
    });
    return () => window.cancelAnimationFrame(rafId);
  }, [activePath, tabs.length, barWidth, syncScrollState]);

  const handleTabListWheel = useCallback((e: React.WheelEvent<HTMLDivElement>) => {
    const el = tabListRef.current;
    if (!el || el.scrollWidth <= el.clientWidth) return;
    if (Math.abs(e.deltaY) >= Math.abs(e.deltaX) && e.deltaY !== 0) {
      el.scrollLeft += e.deltaY;
    }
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
        s.scrollLeft = container.scrollLeft;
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

      let slotLeft = sourceRect.left - s.containerLeft + s.scrollLeft;
      if (targetIdx > s.sourceIdx) {
        slotLeft = s.rects[targetIdx]!.right - s.containerLeft + s.scrollLeft - sourceRect.width;
      } else if (targetIdx < s.sourceIdx) {
        slotLeft = s.rects[targetIdx]!.left - s.containerLeft + s.scrollLeft;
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

  const showAllTabsMenu = scrollState.hasOverflow || tabs.length >= 6;

  // 基于外层标签栏实际可用宽度推导轨道宽度与密度，避免收缩至纯图标态后再拉宽窗口时被内容固有宽度锁死
  const effectiveAnchorForLayout = splitAnchorPath ?? (isSplitMode ? activePath : null);
  const hasSplitGroupForLayout = Boolean(splitPath && effectiveAnchorForLayout);
  let visibleSlotCount = 0;
  let sumIdealWidths = 0;
  for (const tab of tabs) {
    const isAnchor = hasSplitGroupForLayout && tab.relativePath === effectiveAnchorForLayout;
    if (hasSplitGroupForLayout && !isAnchor && tab.relativePath === splitPath) continue;
    visibleSlotCount += 1;
    if (isAnchor) {
      sumIdealWidths += 320;
    } else if (tab.isPinned) {
      sumIdealWidths += 140;
    } else {
      sumIdealWidths += 200;
    }
  }
  const baseActionButtonsWidth =
    (onNewTab ? 28 : 0) +
    (showAllTabsMenu ? 28 : 0) +
    (onNewTab && showAllTabsMenu ? 2 : 0) +
    (onNewTab || showAllTabsMenu ? 4 : 0);
  const baseAvailableTrackWidth = Math.max(0, barWidth - 8 - baseActionButtonsWidth - 8);
  const baseGapsAndPadding = 20 + Math.max(0, visibleSlotCount - 1) * 3;
  const baseUsableWidth =
    barWidth > 0
      ? Math.max(0, Math.min(sumIdealWidths + baseGapsAndPadding, baseAvailableTrackWidth) - baseGapsAndPadding)
      : sumIdealWidths;
  const baseCompressionRatio = sumIdealWidths > 0 ? Math.min(1, baseUsableWidth / sumIdealWidths) : 1;
  const estimatedRegularWidth = Math.max(26, 200 * baseCompressionRatio);
  const tabDensity: 'normal' | 'compact' | 'tight' | 'icon' =
    estimatedRegularWidth < 34
      ? 'icon'
      : estimatedRegularWidth < 56
        ? 'tight'
        : estimatedRegularWidth < 112
          ? 'compact'
          : 'normal';
  const isActiveCloseOnly = estimatedRegularWidth < 46;

  const isIconDensity = tabDensity === 'icon' || tabDensity === 'tight';
  const btnSize = isIconDensity ? 24 : 28;
  const actionButtonsWidth =
    (onNewTab ? btnSize : 0) +
    (showAllTabsMenu ? btnSize : 0) +
    (onNewTab && showAllTabsMenu ? 2 : 0) +
    (onNewTab || showAllTabsMenu ? (isIconDensity ? 2 : 4) : 0);
  const perDividerSpace = tabDensity === 'normal' ? 3 : 1;
  const gapsAndTrackPadding = 20 + Math.max(0, visibleSlotCount - 1) * perDividerSpace;
  const idealTrackWidth = sumIdealWidths + gapsAndTrackPadding;
  const availableTrackWidth = Math.max(0, barWidth - 8 - actionButtonsWidth - 8);
  const trackWidth = barWidth > 0 ? Math.min(idealTrackWidth, availableTrackWidth) : undefined;

  return (
    <div
      ref={barRef}
      data-tauri-drag-region
      className={cn(
        'flex h-10 min-w-0 flex-1 items-end overflow-x-clip overflow-y-visible bg-transparent pl-1 pr-1',
        className
      )}
    >
      {/* Chrome / Obsidian 风格标签轨道：按外层可用宽度实时弹性伸缩，触及 26px 图标下限后无缝转入横向滚动；外翻凹角通过 -mb-px 延伸无缝衔接画布 */}
      <div
        style={trackWidth != null ? { width: `${trackWidth}px` } : undefined}
        className="relative flex h-full min-w-0 shrink-0 items-end"
      >
        {scrollState.canScrollLeft && (
          <span
            aria-hidden="true"
            className="pointer-events-none absolute top-0 bottom-0 left-0 z-20 w-4 bg-gradient-to-r from-[var(--bg-app)] to-transparent"
          />
        )}
        {scrollState.canScrollRight && (
          <span
            aria-hidden="true"
            className="pointer-events-none absolute top-0 bottom-0 right-0 z-20 w-4 bg-gradient-to-l from-[var(--bg-app)] to-transparent"
          />
        )}
        <div
          ref={tabListRef}
          data-tauri-drag-region
          role="tablist"
          aria-label="已打开的标签页"
          onWheel={handleTabListWheel}
          className={cn(
            'relative -mb-px flex h-[calc(100%+1px)] w-full min-w-0 items-end overflow-x-auto overflow-y-hidden px-2.5 pt-[3px] [scrollbar-width:none] [&::-webkit-scrollbar]:hidden',
            tabDensity === 'normal' ? 'gap-0.5' : 'gap-0'
          )}
        >
          {/* 跟随目标落位的柔和凹槽占位指示 */}
          {dragState && (
            <span
              aria-hidden="true"
              style={{
                width: `${dragState.slotWidth}px`,
                transform: `translateX(${dragState.slotLeft}px)`,
              }}
              className="pointer-events-none absolute bottom-[4px] left-0 z-10 h-[34px] rounded-[8px] border border-dashed border-[var(--border-strong)] bg-[var(--accent-soft)]/45 transition-transform duration-180 ease-[cubic-bezier(0.22,1,0.36,1)]"
            />
          )}

        {tabs.map((tab, idx) => {
          const isActive = tab.relativePath === activePath;
          const effectiveAnchor = splitAnchorPath ?? (isSplitMode ? activePath : null);
          const hasSplitGroup = Boolean(splitPath && effectiveAnchor);
          const isGroupAnchor = hasSplitGroup && tab.relativePath === effectiveAnchor;
          const isViewingThisGroup = Boolean(isGroupAnchor && isActive);

          // 分屏组中的右侧文档合并进主锚点标签的「双联胶囊」，跳过其独立占位避免重复显示
          if (hasSplitGroup && !isGroupAnchor && tab.relativePath === splitPath) {
            return null;
          }

          if (isGroupAnchor) {
            const leftTab = tab;
            const rightTab =
              splitPath === effectiveAnchor
                ? tab
                : tabs.find((t) => t.relativePath === splitPath) ?? tab;
            const leftTitle = leftTab.isFolder
              ? leftTab.title
              : formatAutoUntitledDisplayName(leftTab.title, leftTab.relativePath);
            const rightTitle = rightTab.isFolder
              ? rightTab.title
              : formatAutoUntitledDisplayName(rightTab.title, rightTab.relativePath);
            const leftFocused = isViewingThisGroup && activePane === 'left';
            const rightFocused = isViewingThisGroup && activePane === 'right';
            const leftCustomIcon = documentIcons?.[leftTab.relativePath];
            const rightCustomIcon = documentIcons?.[rightTab.relativePath];

            return (
              <div
                key={`split-group::${leftTab.relativePath}::${rightTab.relativePath}`}
                role="tablist"
                aria-label="分屏标签组"
                className={cn(
                  'group/split z-30 mb-[5px] flex h-[32px] min-w-[200px] max-w-[360px] flex-[1.6_1_320px] items-center gap-[2px] rounded-[8px] border p-[2px] select-none transition-colors',
                  isViewingThisGroup
                    ? 'border-[var(--border-default)] bg-[var(--bg-surface)] shadow-[var(--shadow-xs)]'
                    : 'border-[var(--border-subtle)] bg-[var(--bg-surface)]/55 hover:border-[var(--border-default)] hover:bg-[var(--bg-surface)]/85'
                )}
              >
                {/* 左半标签 */}
                <button
                  type="button"
                  role="tab"
                  aria-selected={leftFocused}
                  title={leftTitle}
                  onClick={() => onSelectPane?.('left')}
                  className={cn(
                    'group flex h-full min-w-0 flex-1 items-center gap-1.5 rounded-[6px] px-2 text-[0.78125rem] transition-colors cursor-pointer',
                    leftFocused
                      ? 'bg-[var(--bg-muted)] font-medium text-[var(--fg-primary)]'
                      : 'text-[var(--fg-muted)] hover:bg-[var(--bg-hover)] hover:text-[var(--fg-primary)]'
                  )}
                >
                  <span className="flex shrink-0 items-center">
                    {leftCustomIcon ? (
                      <span className="text-[13px] leading-none">{leftCustomIcon}</span>
                    ) : (
                      <ContentKindIcon kind={leftTab.contentKind ?? 'markdown'} className="h-3.5 w-3.5" />
                    )}
                  </span>
                  <span className="min-w-0 flex-1 truncate text-left">{leftTitle}</span>
                  <span
                    role="button"
                    tabIndex={-1}
                    aria-label={`关闭 ${leftTitle}`}
                    onClick={(e) => {
                      e.stopPropagation();
                      if (splitPath === effectiveAnchor) {
                        onCloseSplit?.();
                      } else {
                        const targetRight = splitPath!;
                        onCloseSplit?.();
                        onCloseTab(leftTab.relativePath);
                        onSelectTab(targetRight);
                      }
                    }}
                    className="flex h-4 w-4 shrink-0 items-center justify-center rounded text-[var(--fg-muted)] opacity-60 transition-colors hover:bg-[var(--bg-active)] hover:text-[var(--fg-primary)] hover:opacity-100"
                  >
                    <X className="h-3 w-3" />
                  </span>
                </button>

                {splitPath !== effectiveAnchor && onSwapSplit ? (
                  <button
                    type="button"
                    title="左右互换"
                    aria-label="左右互换"
                    onClick={(e) => {
                      e.stopPropagation();
                      onSwapSplit();
                    }}
                    className="relative flex h-5 w-4 shrink-0 items-center justify-center rounded text-[var(--fg-muted)] transition-colors hover:bg-[var(--bg-hover)] hover:text-[var(--fg-primary)] cursor-pointer"
                  >
                    <span
                      className="h-3.5 w-px bg-[var(--border-default)] transition-opacity group-hover/split:opacity-0"
                      aria-hidden="true"
                    />
                    <ArrowLeftRight
                      className="absolute h-3 w-3 opacity-0 transition-opacity group-hover/split:opacity-100"
                      strokeWidth={2}
                    />
                  </button>
                ) : (
                  <span className="h-3.5 w-px shrink-0 bg-[var(--border-default)]" aria-hidden="true" />
                )}

                {/* 右半标签 */}
                <button
                  type="button"
                  role="tab"
                  aria-selected={rightFocused}
                  title={splitPath === effectiveAnchor ? `${rightTitle}（对照只读）` : rightTitle}
                  onClick={() => onSelectPane?.('right')}
                  className={cn(
                    'group flex h-full min-w-0 flex-1 items-center gap-1.5 rounded-[6px] px-2 text-[0.78125rem] transition-colors cursor-pointer',
                    rightFocused
                      ? 'bg-[var(--bg-muted)] font-medium text-[var(--fg-primary)]'
                      : 'text-[var(--fg-muted)] hover:bg-[var(--bg-hover)] hover:text-[var(--fg-primary)]'
                  )}
                >
                  <span className="flex shrink-0 items-center">
                    {rightCustomIcon ? (
                      <span className="text-[13px] leading-none">{rightCustomIcon}</span>
                    ) : (
                      <ContentKindIcon kind={rightTab.contentKind ?? 'markdown'} className="h-3.5 w-3.5" />
                    )}
                  </span>
                  <span className="min-w-0 flex-1 truncate text-left">{rightTitle}</span>
                  <span
                    role="button"
                    tabIndex={-1}
                    aria-label="关闭分屏"
                    onClick={(e) => {
                      e.stopPropagation();
                      onCloseSplit?.();
                    }}
                    className="flex h-4 w-4 shrink-0 items-center justify-center rounded text-[var(--fg-muted)] opacity-60 transition-colors hover:bg-[var(--bg-active)] hover:text-[var(--fg-primary)] hover:opacity-100"
                  >
                    <X className="h-3 w-3" />
                  </span>
                </button>
              </div>
            );
          }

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
                  className="mb-[14px] h-3.5 w-px shrink-0 bg-[var(--border-default)]/75"
                />
              )}
              <ContextMenu>
                <ContextMenuTrigger asChild>
                  <div
                    role="tab"
                    data-tab-path={tab.relativePath}
                    data-tab-pinned={tab.isPinned ? 'true' : undefined}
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
                        scrollLeft: 0,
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
                      'group relative flex cursor-pointer items-center text-[0.8125rem] select-none',
                      tabDensity === 'icon' || (isActiveCloseOnly && isActive && !tab.isPinned)
                        ? 'justify-center px-0.5'
                        : tabDensity === 'tight'
                          ? 'gap-1 px-1.5'
                          : tabDensity === 'compact'
                            ? 'gap-1.5 px-2'
                            : 'gap-1.5 px-2.5',
                      tab.isPinned
                        ? 'min-w-[26px] max-w-[140px] flex-[1_1_140px]'
                        : tabs.length === 1
                          ? 'min-w-[140px] max-w-[220px] flex-[1_1_200px]'
                          : isActive
                            ? 'min-w-[34px] max-w-[200px] flex-[1_1_200px]'
                            : 'min-w-[26px] max-w-[200px] flex-[1_1_200px]',
                      isSplitMode
                        ? isDragging
                          ? 'z-40 mb-[5px] h-[31px] cursor-grabbing rounded-[8px] border border-[var(--border-default)] bg-[var(--bg-elevated)] font-medium text-[var(--fg-primary)] shadow-[var(--shadow-md)]'
                          : isActive
                            ? 'z-30 mb-[5px] h-[31px] rounded-[8px] border border-[var(--border-default)] bg-[var(--bg-surface)] font-medium text-[var(--fg-primary)] shadow-[var(--shadow-xs)]'
                            : 'mb-[5px] h-[31px] rounded-[8px] border border-transparent bg-transparent text-[var(--fg-muted)] hover:bg-[var(--bg-hover)] hover:text-[var(--fg-primary)]'
                        : isActive && !isDragging
                          ? 'z-30 h-[38px] rounded-t-[10px] border-x border-t border-[var(--border-default)] bg-[var(--bg-surface)] pb-[3px] font-medium text-[var(--fg-primary)]'
                          : isDragging
                            ? 'z-40 mb-[4px] h-[34px] cursor-grabbing rounded-[8px] border border-[var(--border-default)] bg-[var(--bg-elevated)] font-medium text-[var(--fg-primary)] shadow-[var(--shadow-md)]'
                            : 'mb-px h-[37px] rounded-t-[10px] border-x border-t border-transparent bg-transparent pb-[2px] text-[var(--fg-muted)] hover:bg-[var(--bg-hover)] hover:text-[var(--fg-primary)]'
                    )}
                  >
                    {/* 浏览器激活标签页左下 / 右下外翻凹圆角（分屏独立卡片模式或拖动浮起时隐藏避免与下方卡片接缝错位） */}
                    {isActive && !isDragging && !isSplitMode && (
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

                    {/* 极窄激活态：当图标+标题+关闭按钮已无空间时，激活标签平滑切换为居中关闭按钮（对齐 Chrome） */}
                    {isActiveCloseOnly && isActive && !tab.isPinned ? (
                      <>
                        {tab.isDirty && (
                          <span
                            title="有未保存的修改"
                            className="pointer-events-none absolute top-1.5 right-1.5 h-1.5 w-1.5 rounded-full bg-[var(--accent)]"
                          />
                        )}
                        <button
                          type="button"
                          aria-label="关闭标签"
                          onClick={(e) => {
                            e.stopPropagation();
                            onCloseTab(tab.relativePath);
                          }}
                          className="flex h-5 w-5 shrink-0 items-center justify-center rounded-md text-[var(--fg-muted)] transition-colors hover:bg-[var(--bg-active)] hover:text-[var(--fg-primary)] cursor-pointer"
                        >
                          <X className="h-3.5 w-3.5" />
                        </button>
                      </>
                    ) : (
                      <>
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

                        {tabDensity !== 'icon' && (
                          <span
                            style={
                              tabDensity === 'tight'
                                ? undefined
                                : {
                                    maskImage:
                                      'linear-gradient(to right, black max(65%, calc(100% - 14px)), transparent)',
                                    WebkitMaskImage:
                                      'linear-gradient(to right, black max(65%, calc(100% - 14px)), transparent)',
                                  }
                            }
                            className={cn(
                              'min-w-0 flex-1 overflow-hidden whitespace-nowrap text-left',
                              tab.isPreview && 'italic'
                            )}
                          >
                            {displayTitle}
                          </span>
                        )}

                        {tabDensity === 'icon' ? (
                          tab.isDirty && (
                            <span
                              title="有未保存的修改"
                              className="pointer-events-none absolute top-1.5 right-1.5 h-1.5 w-1.5 rounded-full bg-[var(--accent)]"
                            />
                          )
                        ) : tab.isPinned ? (
                          <span className="flex shrink-0 items-center gap-1">
                            {tab.isDirty && (
                              <span
                                title="有未保存的修改"
                                className="h-1.5 w-1.5 rounded-full bg-[var(--accent)]"
                              />
                            )}
                            <Pin className="h-3 w-3 text-[var(--accent)]" />
                          </span>
                        ) : isActive ? (
                          <span className="relative flex h-5 w-5 shrink-0 items-center justify-center">
                            {tab.isDirty && (
                              <span
                                title="有未保存的修改"
                                className="pointer-events-none h-1.5 w-1.5 rounded-full bg-[var(--accent)] transition-opacity group-hover:opacity-0"
                              />
                            )}
                            <button
                              type="button"
                              aria-label="关闭标签"
                              onClick={(e) => {
                                e.stopPropagation();
                                onCloseTab(tab.relativePath);
                              }}
                              className={cn(
                                'absolute inset-0 flex items-center justify-center rounded-md text-[var(--fg-muted)] transition-opacity hover:bg-[var(--bg-active)] hover:text-[var(--fg-primary)] cursor-pointer',
                                tab.isDirty
                                  ? 'opacity-0 group-hover:opacity-100'
                                  : 'opacity-75 hover:opacity-100'
                              )}
                            >
                              <X className="h-3 w-3" />
                            </button>
                          </span>
                        ) : tabDensity === 'normal' ? (
                          <>
                            {tab.isDirty && (
                              <span
                                title="有未保存的修改"
                                className="pointer-events-none h-1.5 w-1.5 shrink-0 rounded-full bg-[var(--accent)] transition-opacity group-hover:opacity-0"
                              />
                            )}
                            <button
                              type="button"
                              aria-label="关闭标签"
                              onClick={(e) => {
                                e.stopPropagation();
                                onCloseTab(tab.relativePath);
                              }}
                              className="absolute top-1/2 right-1.5 flex h-5 w-5 -translate-y-1/2 items-center justify-center rounded-md bg-[var(--bg-hover)] text-[var(--fg-muted)] opacity-0 shadow-[-6px_0_8px_var(--bg-hover)] transition-opacity hover:bg-[var(--bg-active)] hover:text-[var(--fg-primary)] group-hover:opacity-100 cursor-pointer"
                            >
                              <X className="h-3 w-3" />
                            </button>
                          </>
                        ) : (
                          tab.isDirty && (
                            <span
                              title="有未保存的修改"
                              className="pointer-events-none absolute top-1.5 right-1.5 h-1.5 w-1.5 rounded-full bg-[var(--accent)]"
                            />
                          )
                        )}
                      </>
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
                      分屏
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

        </div>
      </div>

      {/* 固定在标签轨道右侧的操作区：新建标签 + 查看全部标签下拉，始终不越界不覆盖窗口按钮 */}
      {(onNewTab || showAllTabsMenu) && (
        <div className={cn('flex h-full shrink-0 items-end gap-0.5', isIconDensity ? 'pl-0.5' : 'pl-1')}>
          {onNewTab && (
            <button
              type="button"
              title="新建标签页 (Ctrl+N)"
              aria-label="新建标签页"
              onClick={onNewTab}
              className={cn(
                'mb-[6px] flex h-7 shrink-0 items-center justify-center rounded-md text-[var(--fg-secondary)] outline-none transition-colors hover:bg-[var(--bg-hover)] hover:text-[var(--fg-primary)] focus-visible:ring-1 focus-visible:ring-[var(--accent)] cursor-pointer',
                isIconDensity ? 'w-6' : 'w-7'
              )}
            >
              <Plus className="h-4 w-4" strokeWidth={1.75} />
            </button>
          )}

          {showAllTabsMenu && (
            <DropdownMenu>
              <DropdownMenuTrigger asChild>
                <button
                  type="button"
                  title={`查看全部标签页 (${tabs.length})`}
                  aria-label="查看全部标签页"
                  className={cn(
                    'mb-[6px] flex h-7 shrink-0 items-center justify-center rounded-md text-[var(--fg-secondary)] outline-none transition-colors hover:bg-[var(--bg-hover)] hover:text-[var(--fg-primary)] focus-visible:ring-1 focus-visible:ring-[var(--accent)] cursor-pointer',
                    isIconDensity ? 'w-6' : 'w-7'
                  )}
                >
                  <ChevronDown className="h-3.5 w-3.5" />
                </button>
              </DropdownMenuTrigger>
              <DropdownMenuContent
                align="end"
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
                      ) : documentIcons?.[tab.relativePath] ? (
                        <span className="inline-flex h-4 w-4 shrink-0 items-center justify-center text-[13px] leading-none">
                          {documentIcons[tab.relativePath]}
                        </span>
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
      )}

      {/* 始终保留窗口拖拽留白区，与右上角窗口控制按钮物理隔离 */}
      <div data-tauri-drag-region className="h-full min-w-[8px] flex-1" />
    </div>
  );
}
