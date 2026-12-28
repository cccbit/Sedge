import React, { useEffect, useLayoutEffect, useRef, useState } from 'react';
import {
  AlignCenter,
  AlignCenterHorizontal,
  AlignCenterVertical,
  AlignEndHorizontal,
  AlignEndVertical,
  AlignHorizontalDistributeCenter,
  AlignLeft,
  AlignRight,
  AlignStartHorizontal,
  AlignStartVertical,
  AlignVerticalDistributeCenter,
  ArrowDown,
  ArrowLeftRight,
  ArrowRight,
  ArrowUp,
  Bold,
  BringToFront,
  Check,
  ChevronDown,
  ChevronUp,
  Circle,
  Clipboard,
  Code2,
  Copy,
  CopyPlus,
  CornerDownRight,
  Database,
  Diamond,
  FilePlus2,
  GitBranch,
  Grid3x3,
  Group as GroupIcon,
  Lock,
  Maximize2,
  Minus,
  MoreHorizontal,
  Pill,
  Plus,
  RectangleHorizontal,
  RotateCw,
  SendToBack,
  Square,
  Trash2,
  Triangle,
  Ungroup,
  Unlock,
  X,
} from 'lucide-react';
import type { AlignDirection, DistributeAxis } from './layout';
import {
  CONNECTOR_STROKE_PRESETS,
  FONT_SIZE_PRESETS,
  HIGHLIGHTER_COLOR_PRESETS,
  PEN_COLOR_PRESETS,
  PEN_WIDTH_PRESETS,
  SECTION_PRESETS,
  SHAPE_PRESETS,
  STICKY_PRESETS,
  TEXT_COLOR_PRESETS,
  isAdaptiveDefaultColor,
  resolveAdaptiveCanvasColor,
} from './model';
import { getMindmapLayoutLabel } from './mindmap';
import { MindmapLayoutPicker } from './MindmapLayoutPicker';
import type {
  CanvasConnectorElement,
  CanvasElement,
  CanvasPathElement,
  CanvasShapeElement,
  CanvasShapeVariant,
  CanvasStickyElement,
  CanvasTextElement,
  ConnectorRouting,
  MindmapLayoutType,
} from './types';

export interface SelectionAnchorRect {
  readonly left: number;
  readonly top: number;
  readonly right: number;
  readonly bottom: number;
}

export interface CanvasSelectionBarProps {
  readonly selectedElements: CanvasElement[];
  readonly anchorRect: SelectionAnchorRect | null;
  readonly containerWidth: number;
  readonly containerHeight: number;
  readonly isDark: boolean;
  readonly onUpdateElements: (patch: Partial<CanvasElement>) => void;
  readonly onAlign: (dir: AlignDirection) => void;
  readonly onDistribute: (axis: DistributeAxis) => void;
  readonly onReorderZ: (dir: 'front' | 'back' | 'forward' | 'backward') => void;
  readonly onToggleLock: () => void;
  readonly onDuplicate: () => void;
  readonly onGroup: () => void;
  readonly onUngroup: () => void;
  readonly onDelete: () => void;
  readonly onRotate90?: () => void;
  readonly onEditMermaid?: () => void;
  readonly onConvertToDoc?: () => void;
  readonly selectedMindmapNodeId?: string | null;
  readonly onChangeMindmapLayout?: (layout: MindmapLayoutType) => void;
  readonly onAddMindmapChild?: () => void;
  readonly onAddMindmapSibling?: () => void;
  readonly onDeleteMindmapNode?: () => void;
}

type SelectionBarMenuId =
  | 'shape'
  | 'fill'
  | 'stroke'
  | 'strokeWidth'
  | 'textColor'
  | 'fontSize'
  | 'textAlign'
  | 'routing'
  | 'arrow'
  | 'mindmapLayout'
  | 'multiAlign'
  | 'more';

const SHAPE_VARIANT_ITEMS: ReadonlyArray<{
  id: CanvasShapeVariant;
  label: string;
  icon: React.ComponentType<{ className?: string }>;
}> = [
  { id: 'rounded-rect', label: '圆角矩形', icon: RectangleHorizontal },
  { id: 'rect', label: '直角矩形', icon: Square },
  { id: 'ellipse', label: '椭圆', icon: Circle },
  { id: 'diamond', label: '菱形判断', icon: Diamond },
  { id: 'parallelogram', label: '平行四边形', icon: RectangleHorizontal },
  { id: 'triangle', label: '三角形', icon: Triangle },
  { id: 'pill', label: '胶囊起止符', icon: Pill },
  { id: 'cylinder', label: '圆柱数据库', icon: Database },
];

const SHAPE_STROKE_PRESETS: ReadonlyArray<{ name: string; stroke: string }> = [
  { name: '深蓝', stroke: '#3B82F6' },
  { name: '翠绿', stroke: '#10B981' },
  { name: '紫罗兰', stroke: '#8B5CF6' },
  { name: '琥珀橙', stroke: '#F97316' },
  { name: '朱红', stroke: '#EF4444' },
  { name: '石板灰', stroke: '#64748B' },
  { name: '浅灰', stroke: '#94A3B8' },
  { name: '墨黑', stroke: '#1E293B' },
];

const iconBtnCls =
  'flex h-8 w-8 items-center justify-center rounded-lg text-[var(--fg-secondary)] transition-colors hover:bg-[var(--bg-hover)] hover:text-[var(--fg-primary)] cursor-pointer';
const activeIconBtnCls =
  'flex h-8 w-8 items-center justify-center rounded-lg bg-[var(--accent-soft)] text-[var(--accent)] transition-colors cursor-pointer';
const dividerCls = 'mx-0.5 h-4 w-px shrink-0 bg-[var(--border-subtle)]';
const selectionMenuItemCls =
  'flex w-full items-center gap-2 rounded-lg px-2.5 py-1.5 text-left text-[length:var(--text-sm)] text-[var(--fg-primary)] transition-colors hover:bg-[var(--bg-hover)] cursor-pointer whitespace-nowrap';

function getTriggerBtnCls(isOpen: boolean): string {
  return `flex h-8 items-center gap-1 rounded-lg border px-1.5 transition-colors cursor-pointer ${
    isOpen
      ? 'border-[var(--border-strong)] bg-[var(--bg-hover)] text-[var(--fg-primary)]'
      : 'border-transparent text-[var(--fg-secondary)] hover:bg-[var(--bg-hover)] hover:text-[var(--fg-primary)]'
  }`;
}

export const CanvasSelectionBar: React.FC<CanvasSelectionBarProps> = ({
  selectedElements,
  anchorRect,
  containerWidth,
  containerHeight,
  isDark,
  onUpdateElements,
  onAlign,
  onDistribute,
  onReorderZ,
  onToggleLock,
  onDuplicate,
  onGroup,
  onUngroup,
  onDelete,
  onRotate90,
  onEditMermaid,
  onConvertToDoc,
  selectedMindmapNodeId,
  onChangeMindmapLayout,
  onAddMindmapChild,
  onAddMindmapSibling,
  onDeleteMindmapNode,
}) => {
  const barRef = useRef<HTMLDivElement | null>(null);
  const closeTimerRef = useRef<number | null>(null);
  const isDraggingSliderRef = useRef(false);
  const [openMenu, setOpenMenu] = useState<SelectionBarMenuId | null>(null);
  const [barSize, setBarSize] = useState<{ width: number; height: number }>({
    width: 240,
    height: 44,
  });

  const selectionKey = selectedElements.map((el) => el.id).join(',');

  const cancelCloseMenu = () => {
    if (closeTimerRef.current !== null) {
      window.clearTimeout(closeTimerRef.current);
      closeTimerRef.current = null;
    }
  };

  const openMenuByHover = (id: SelectionBarMenuId) => {
    cancelCloseMenu();
    setOpenMenu(id);
  };

  const scheduleCloseMenu = () => {
    if (isDraggingSliderRef.current) return;
    cancelCloseMenu();
    closeTimerRef.current = window.setTimeout(() => {
      if (isDraggingSliderRef.current) return;
      setOpenMenu(null);
      closeTimerRef.current = null;
    }, 150);
  };

  useEffect(() => () => cancelCloseMenu(), []);

  // 切换选中对象时自动收起二级菜单
  useEffect(() => {
    cancelCloseMenu();
    setOpenMenu(null);
  }, [selectionKey]);

  // 点击工具条外部或按 Escape 时收起二级菜单
  useEffect(() => {
    if (!openMenu) return;
    const handlePointerDown = (e: MouseEvent) => {
      if (barRef.current && !barRef.current.contains(e.target as Node)) {
        setOpenMenu(null);
      }
    };
    const handleKeyDown = (e: KeyboardEvent) => {
      if (e.key === 'Escape') {
        setOpenMenu(null);
      }
    };
    window.addEventListener('mousedown', handlePointerDown);
    window.addEventListener('keydown', handleKeyDown);
    return () => {
      window.removeEventListener('mousedown', handlePointerDown);
      window.removeEventListener('keydown', handleKeyDown);
    };
  }, [openMenu]);

  // 测量浮条实际尺寸以便精准居中与边界防溢出
  useLayoutEffect(() => {
    const node = barRef.current;
    if (!node) return;
    const updateSize = () => {
      const rect = node.getBoundingClientRect();
      if (rect.width > 0 && rect.height > 0) {
        setBarSize((prev) =>
          Math.abs(prev.width - rect.width) > 1 || Math.abs(prev.height - rect.height) > 1
            ? { width: rect.width, height: rect.height }
            : prev
        );
      }
    };
    updateSize();
    if (typeof ResizeObserver === 'undefined') return;
    const ro = new ResizeObserver(updateSize);
    ro.observe(node);
    return () => ro.disconnect();
  }, [selectionKey, selectedElements.length]);

  if (selectedElements.length === 0 || !anchorRect) return null;

  // 若选中区域完全滚出可视区，隐藏浮条避免悬空
  if (
    containerWidth > 0 &&
    containerHeight > 0 &&
    (anchorRect.right < -40 ||
      anchorRect.left > containerWidth + 40 ||
      anchorRect.bottom < -40 ||
      anchorRect.top > containerHeight + 40)
  ) {
    return null;
  }

  const isMulti = selectedElements.length >= 2;
  const single = selectedElements.length === 1 ? selectedElements[0]! : null;
  const allLocked = selectedElements.every((el) => Boolean(el.locked));
  const hasGroup = selectedElements.some((el) => Boolean(el.groupId));
  const movableCount = selectedElements.filter(
    (el) => !el.locked && el.type !== 'connector'
  ).length;

  // 计算浮条相对画布容器的定位：默认居中于元素正上方，预留锚点间距；顶部空间不足时自动翻转至元素下方
  const GAP = 22;
  const EDGE_MARGIN = 12;
  const centerX = (anchorRect.left + anchorRect.right) / 2;
  const rawLeft = centerX - barSize.width / 2;
  const maxLeft = Math.max(EDGE_MARGIN, containerWidth - barSize.width - EDGE_MARGIN);
  const posLeft = Math.round(Math.max(EDGE_MARGIN, Math.min(rawLeft, maxLeft)));

  const aboveTop = anchorRect.top - barSize.height - GAP;
  const belowTop = anchorRect.bottom + GAP;
  let rawTop = aboveTop;
  if (aboveTop < EDGE_MARGIN) {
    rawTop =
      belowTop + barSize.height <= containerHeight - EDGE_MARGIN
        ? belowTop
        : Math.max(EDGE_MARGIN, Math.min(aboveTop, containerHeight - barSize.height - EDGE_MARGIN));
  }
  const posTop = Math.round(
    Math.max(EDGE_MARGIN, Math.min(rawTop, Math.max(EDGE_MARGIN, containerHeight - barSize.height - EDGE_MARGIN)))
  );

  // 浮条靠近底部时，二级下拉菜单向上展开避免被画布底边裁切
  const openUpward = containerHeight > 0 && posTop > containerHeight - 250;
  const popoverPositionCls = openUpward ? 'bottom-full mb-2' : 'top-full mt-2';
  const popoverBaseCls = `absolute ${popoverPositionCls} z-40 rounded-xl border border-[var(--border-default)] bg-[var(--bg-elevated)] p-1.5 font-[family-name:var(--font-ui)] text-[length:var(--text-sm)] text-[var(--fg-primary)] shadow-[var(--shadow-lg)]`;

  const toggleMenu = (id: SelectionBarMenuId) => {
    cancelCloseMenu();
    setOpenMenu((prev) => (prev === id ? null : id));
  };

  const renderChevron = (isOpen: boolean) =>
    isOpen ? (
      <ChevronUp className="h-3.5 w-3.5 shrink-0 text-[var(--fg-muted)]" />
    ) : (
      <ChevronDown className="h-3.5 w-3.5 shrink-0 text-[var(--fg-muted)]" />
    );

  // 通用字号下拉触发器与菜单（与文档浮条视觉一致）
  const renderFontSizeDropdown = (fontSize: number) => {
    const isOpen = openMenu === 'fontSize';
    return (
      <div
        className="relative"
        onMouseEnter={() => openMenuByHover('fontSize')}
        onMouseLeave={scheduleCloseMenu}
      >
        <button
          type="button"
          title="字号"
          onClick={() => toggleMenu('fontSize')}
          className={`${getTriggerBtnCls(isOpen)} min-w-[54px] justify-between px-2 text-[length:var(--text-sm)] font-medium text-[var(--fg-primary)]`}
        >
          <span>{fontSize}</span>
          {renderChevron(isOpen)}
        </button>
        {isOpen && (
          <div className={`${popoverBaseCls} left-0 min-w-[92px]`}>
            {FONT_SIZE_PRESETS.map((sz) => (
              <button
                key={sz}
                type="button"
                onClick={() => {
                  onUpdateElements({ fontSize: sz });
                  setOpenMenu(null);
                }}
                className={`${selectionMenuItemCls} justify-between`}
              >
                <span>{sz} px</span>
                {fontSize === sz && <Check className="h-3.5 w-3.5 text-[var(--accent)]" />}
              </button>
            ))}
          </div>
        )}
      </div>
    );
  };

  // 通用文字颜色下拉触发器与菜单（A 徽章 + 箭头）
  const renderTextColorDropdown = (currentColor: string) => {
    const isOpen = openMenu === 'textColor';
    return (
      <div
        className="relative"
        onMouseEnter={() => openMenuByHover('textColor')}
        onMouseLeave={scheduleCloseMenu}
      >
        <button
          type="button"
          title="文字颜色"
          onClick={() => toggleMenu('textColor')}
          className={getTriggerBtnCls(isOpen)}
        >
          <span
            className="flex h-5 w-5 items-center justify-center rounded-[5px] border border-[var(--border-subtle)] bg-[var(--bg-surface)] text-[13px] font-semibold leading-none"
            style={{ color: resolveAdaptiveCanvasColor(currentColor, isDark) }}
          >
            A
          </span>
          {renderChevron(isOpen)}
        </button>
        {isOpen && (
          <div className={`${popoverBaseCls} left-0 w-[184px] p-2`}>
            <div className="mb-1.5 px-1 text-[11px] font-medium text-[var(--fg-muted)]">
              文字颜色
            </div>
            <div className="grid grid-cols-7 gap-1.5">
              {TEXT_COLOR_PRESETS.map((p) => {
                const isDefaultPreset = p.color === '#1E293B';
                const displayColor = resolveAdaptiveCanvasColor(p.color, isDark);
                const isActive =
                  currentColor === p.color ||
                  (isDefaultPreset && isAdaptiveDefaultColor(currentColor));
                return (
                  <button
                    key={p.color}
                    type="button"
                    title={
                      isDefaultPreset
                        ? isDark
                          ? '亮白'
                          : '墨黑'
                        : p.name
                    }
                    onClick={() => {
                      onUpdateElements({ color: p.color });
                      setOpenMenu(null);
                    }}
                    className={`h-5 w-5 rounded-full border transition-transform hover:scale-110 cursor-pointer ${
                      isActive
                        ? 'ring-2 ring-[var(--selection-accent)] ring-offset-1 ring-offset-[var(--bg-elevated)] border-transparent'
                        : isDark && displayColor === '#F1F5F9'
                          ? 'border-white/30'
                          : 'border-black/15'
                    }`}
                    style={{ backgroundColor: displayColor }}
                  />
                );
              })}
            </div>
          </div>
        )}
      </div>
    );
  };

  // 通用“更多操作”二级菜单（层级、成组/解组、转文档、复制、锁定、删除）
  const renderMoreMenu = () => {
    const isOpen = openMenu === 'more';
    const canConvertToDoc =
      Boolean(onConvertToDoc) &&
      Boolean(single) &&
      (single?.type === 'sticky' || single?.type === 'text');
    const canRotate =
      Boolean(onRotate90) &&
      selectedElements.some(
        (el) =>
          !el.locked &&
          el.type !== 'connector' &&
          el.type !== 'section' &&
          el.type !== 'mindmap'
      );
    const rotateHintSideCls = posLeft < 240 ? 'left-full ml-2' : 'right-full mr-2';

    return (
      <div
        className="relative"
        onMouseEnter={() => openMenuByHover('more')}
        onMouseLeave={scheduleCloseMenu}
      >
        <button
          type="button"
          title="更多操作"
          aria-label="更多操作"
          onClick={() => toggleMenu('more')}
          className={getTriggerBtnCls(isOpen)}
        >
          <MoreHorizontal className="h-4 w-4" />
        </button>
        {isOpen && (
          <div className={`${popoverBaseCls} right-0 min-w-[168px]`}>
            {canConvertToDoc && (
              <>
                <button
                  type="button"
                  onClick={() => {
                    setOpenMenu(null);
                    onConvertToDoc?.();
                  }}
                  className={selectionMenuItemCls}
                >
                  <FilePlus2 className="h-4 w-4 text-[var(--fg-muted)]" />
                  <span>转为关联文档</span>
                </button>
                <div className="my-1 h-px bg-[var(--border-subtle)]" />
              </>
            )}

            {canRotate && (
              <>
                <div className="group/rotate relative">
                  <button
                    type="button"
                    onClick={() => {
                      onRotate90?.();
                      setOpenMenu(null);
                    }}
                    className={selectionMenuItemCls}
                  >
                    <RotateCw className="h-4 w-4 text-[var(--fg-muted)]" />
                    <span>旋转</span>
                    <span className="ml-auto text-[11px] text-[var(--fg-muted)]">90°</span>
                  </button>
                  <div
                    className={`pointer-events-none invisible absolute ${rotateHintSideCls} top-1/2 z-50 w-[204px] -translate-y-1/2 rounded-lg border border-[var(--border-default)] bg-[var(--bg-elevated)] px-2.5 py-2 text-[11px] leading-[1.45] text-[var(--fg-secondary)] opacity-0 shadow-[var(--shadow-lg)] transition-opacity duration-150 group-hover/rotate:visible group-hover/rotate:opacity-100`}
                  >
                    顺时针旋转 90°，或拖拽元素角落外侧调整你想要的角度
                  </div>
                </div>
                <div className="my-1 h-px bg-[var(--border-subtle)]" />
              </>
            )}

            <button
              type="button"
              onClick={() => {
                onReorderZ('front');
                setOpenMenu(null);
              }}
              className={selectionMenuItemCls}
            >
              <BringToFront className="h-4 w-4 text-[var(--fg-muted)]" />
              <span>置于顶层</span>
            </button>
            <button
              type="button"
              onClick={() => {
                onReorderZ('forward');
                setOpenMenu(null);
              }}
              className={selectionMenuItemCls}
            >
              <ArrowUp className="h-4 w-4 text-[var(--fg-muted)]" />
              <span>上移一层</span>
            </button>
            <button
              type="button"
              onClick={() => {
                onReorderZ('backward');
                setOpenMenu(null);
              }}
              className={selectionMenuItemCls}
            >
              <ArrowDown className="h-4 w-4 text-[var(--fg-muted)]" />
              <span>下移一层</span>
            </button>
            <button
              type="button"
              onClick={() => {
                onReorderZ('back');
                setOpenMenu(null);
              }}
              className={selectionMenuItemCls}
            >
              <SendToBack className="h-4 w-4 text-[var(--fg-muted)]" />
              <span>置于底层</span>
            </button>

            <div className="my-1 h-px bg-[var(--border-subtle)]" />

            {isMulti && (
              <button
                type="button"
                onClick={() => {
                  onGroup();
                  setOpenMenu(null);
                }}
                className={selectionMenuItemCls}
              >
                <GroupIcon className="h-4 w-4 text-[var(--fg-muted)]" />
                <span>成组</span>
              </button>
            )}
            {hasGroup && (
              <button
                type="button"
                onClick={() => {
                  onUngroup();
                  setOpenMenu(null);
                }}
                className={selectionMenuItemCls}
              >
                <Ungroup className="h-4 w-4 text-[var(--fg-muted)]" />
                <span>解组</span>
              </button>
            )}
            <button
              type="button"
              onClick={() => {
                onDuplicate();
                setOpenMenu(null);
              }}
              className={selectionMenuItemCls}
            >
              <CopyPlus className="h-4 w-4 text-[var(--fg-muted)]" />
              <span className="flex-1">创建副本</span>
              <span className="text-[11px] text-[var(--fg-muted)]">Ctrl+D</span>
            </button>
            <button
              type="button"
              onClick={() => {
                onToggleLock();
                setOpenMenu(null);
              }}
              className={selectionMenuItemCls}
            >
              <Lock className="h-4 w-4 text-[var(--fg-muted)]" />
              <span>锁定</span>
            </button>

            <div className="my-1 h-px bg-[var(--border-subtle)]" />

            <button
              type="button"
              onClick={() => {
                setOpenMenu(null);
                onDelete();
              }}
              className="flex w-full items-center gap-2 rounded-lg px-2.5 py-1.5 text-left text-[length:var(--text-sm)] text-[var(--danger)] transition-colors hover:bg-[var(--danger-soft)] cursor-pointer whitespace-nowrap"
            >
              <Trash2 className="h-4 w-4" />
              <span className="flex-1">删除</span>
              <span className="text-[11px] opacity-75">Del</span>
            </button>
          </div>
        )}
      </div>
    );
  };

  return (
    <div
      ref={barRef}
      onMouseDown={(e) => {
        e.preventDefault();
        e.stopPropagation();
      }}
      onContextMenu={(e) => e.stopPropagation()}
      style={{ left: posLeft, top: posTop }}
      className="absolute z-30 flex items-center gap-1 rounded-xl border border-[var(--border-default)] bg-[var(--bg-elevated)] p-1.5 font-[family-name:var(--font-ui)] text-[var(--fg-primary)] shadow-[var(--shadow-lg)]"
    >
      {/* 锁定态只显示解锁按钮，防止误编辑 */}
      {allLocked ? (
        <button
          type="button"
          onClick={onToggleLock}
          title="解锁元素"
          className="flex h-8 items-center gap-1.5 rounded-lg px-2.5 text-[length:var(--text-sm)] font-medium text-[var(--fg-primary)] transition-colors hover:bg-[var(--bg-hover)] cursor-pointer whitespace-nowrap"
        >
          <Unlock className="h-4 w-4 text-[var(--fg-secondary)]" />
          <span>已锁定 · 点击解锁</span>
        </button>
      ) : (
        <>
          {/* 文本元素：文字颜色 / 字号 / 加粗 / 对齐 */}
          {single?.type === 'text' && (() => {
            const el = single as CanvasTextElement;
            const alignOpen = openMenu === 'textAlign';
            const CurrentAlignIcon =
              el.align === 'center'
                ? AlignCenter
                : el.align === 'right'
                  ? AlignRight
                  : AlignLeft;

            return (
              <>
                {renderTextColorDropdown(el.color)}
                {renderFontSizeDropdown(el.fontSize)}
                <div className={dividerCls} />
                <button
                  type="button"
                  title="加粗"
                  onClick={() =>
                    onUpdateElements({
                      fontWeight: el.fontWeight === 'bold' ? 'normal' : 'bold',
                    })
                  }
                  className={el.fontWeight === 'bold' ? activeIconBtnCls : iconBtnCls}
                >
                  <Bold className="h-4 w-4" />
                </button>
                <div
                  className="relative"
                  onMouseEnter={() => openMenuByHover('textAlign')}
                  onMouseLeave={scheduleCloseMenu}
                >
                  <button
                    type="button"
                    title="对齐方式"
                    onClick={() => toggleMenu('textAlign')}
                    className={getTriggerBtnCls(alignOpen)}
                  >
                    <CurrentAlignIcon className="h-4 w-4" />
                    {renderChevron(alignOpen)}
                  </button>
                  {alignOpen && (
                    <div className={`${popoverBaseCls} left-0 min-w-[120px]`}>
                      {(
                        [
                          { id: 'left', icon: AlignLeft, label: '左对齐' },
                          { id: 'center', icon: AlignCenter, label: '居中对齐' },
                          { id: 'right', icon: AlignRight, label: '右对齐' },
                        ] as const
                      ).map((item) => {
                        const Icon = item.icon;
                        return (
                          <button
                            key={item.id}
                            type="button"
                            onClick={() => {
                              onUpdateElements({ align: item.id });
                              setOpenMenu(null);
                            }}
                            className={`${selectionMenuItemCls} justify-between`}
                          >
                            <span className="flex items-center gap-2">
                              <Icon className="h-4 w-4 text-[var(--fg-muted)]" />
                              <span>{item.label}</span>
                            </span>
                            {el.align === item.id && (
                              <Check className="h-3.5 w-3.5 text-[var(--accent)]" />
                            )}
                          </button>
                        );
                      })}
                    </div>
                  )}
                </div>
                <div className={dividerCls} />
              </>
            );
          })()}

          {/* 便签元素：背景色 / 文字颜色 / 字号 */}
          {single?.type === 'sticky' && (() => {
            const el = single as CanvasStickyElement;
            const fillOpen = openMenu === 'fill';
            return (
              <>
                <div
                  className="relative"
                  onMouseEnter={() => openMenuByHover('fill')}
                  onMouseLeave={scheduleCloseMenu}
                >
                  <button
                    type="button"
                    title="便签背景色"
                    onClick={() => toggleMenu('fill')}
                    className={getTriggerBtnCls(fillOpen)}
                  >
                    <span
                      className="h-4 w-4 rounded-full border border-black/15"
                      style={{ backgroundColor: el.fill }}
                    />
                    {renderChevron(fillOpen)}
                  </button>
                  {fillOpen && (
                    <div className={`${popoverBaseCls} left-0 w-[168px] p-2`}>
                      <div className="mb-1.5 px-1 text-[11px] font-medium text-[var(--fg-muted)]">
                        便签颜色
                      </div>
                      <div className="grid grid-cols-6 gap-1.5">
                        {STICKY_PRESETS.map((p) => (
                          <button
                            key={p.fill}
                            type="button"
                            title={p.name}
                            onClick={() => {
                              onUpdateElements({ fill: p.fill, color: p.color });
                              setOpenMenu(null);
                            }}
                            className={`h-5 w-5 rounded-full border transition-transform hover:scale-110 cursor-pointer ${
                              el.fill === p.fill
                                ? 'ring-2 ring-[var(--selection-accent)] ring-offset-1 ring-offset-[var(--bg-elevated)] border-transparent'
                                : 'border-black/15'
                            }`}
                            style={{ backgroundColor: p.fill }}
                          />
                        ))}
                      </div>
                    </div>
                  )}
                </div>
                <div className={dividerCls} />
                {renderTextColorDropdown(el.color)}
                {renderFontSizeDropdown(el.fontSize)}
                <div className={dividerCls} />
              </>
            );
          })()}

          {/* 形状元素：形状切换 | 填充色 边框样式 | 文字颜色 字号 */}
          {single?.type === 'shape' && (() => {
            const el = single as CanvasShapeElement;
            const isDashed = Array.isArray(el.dash) && el.dash.length > 0;
            const shapeOpen = openMenu === 'shape';
            const fillOpen = openMenu === 'fill';
            const strokeOpen = openMenu === 'stroke';
            const activeShapeItem =
              SHAPE_VARIANT_ITEMS.find((v) => v.id === el.shape) ?? SHAPE_VARIANT_ITEMS[0]!;
            const ActiveShapeIcon = activeShapeItem.icon;

            return (
              <>
                {/* 形状切换二级菜单 */}
                <div
                  className="relative"
                  onMouseEnter={() => openMenuByHover('shape')}
                  onMouseLeave={scheduleCloseMenu}
                >
                  <button
                    type="button"
                    title={`形状：${activeShapeItem.label}`}
                    onClick={() => toggleMenu('shape')}
                    className={getTriggerBtnCls(shapeOpen)}
                  >
                    <ActiveShapeIcon
                      className={`h-4 w-4 text-[var(--fg-primary)] ${
                        activeShapeItem.id === 'parallelogram' ? '-skew-x-12' : ''
                      }`}
                    />
                    {renderChevron(shapeOpen)}
                  </button>
                  {shapeOpen && (
                    <div className={`${popoverBaseCls} left-0 w-[164px] p-2`}>
                      <div className="mb-1.5 px-1 text-[11px] font-medium text-[var(--fg-muted)]">
                        切换形状
                      </div>
                      <div className="grid grid-cols-4 gap-1">
                        {SHAPE_VARIANT_ITEMS.map((v) => {
                          const Icon = v.icon;
                          const isActive = el.shape === v.id;
                          return (
                            <button
                              key={v.id}
                              type="button"
                              title={v.label}
                              onClick={() => {
                                onUpdateElements({ shape: v.id });
                                setOpenMenu(null);
                              }}
                              className={isActive ? activeIconBtnCls : iconBtnCls}
                            >
                              <Icon
                                className={`h-4 w-4 ${v.id === 'parallelogram' ? '-skew-x-12' : ''}`}
                              />
                            </button>
                          );
                        })}
                      </div>
                    </div>
                  )}
                </div>

                <div className={dividerCls} />

                {/* 填充色二级菜单 */}
                <div
                  className="relative"
                  onMouseEnter={() => openMenuByHover('fill')}
                  onMouseLeave={scheduleCloseMenu}
                >
                  <button
                    type="button"
                    title="填充颜色"
                    onClick={() => toggleMenu('fill')}
                    className={getTriggerBtnCls(fillOpen)}
                  >
                    <span
                      className="h-4 w-4 rounded-full border border-black/15"
                      style={{
                        backgroundColor: el.fill === 'transparent' ? 'transparent' : el.fill,
                        backgroundImage:
                          el.fill === 'transparent'
                            ? 'linear-gradient(135deg, transparent 43%, #ef4444 43%, #ef4444 57%, transparent 57%)'
                            : undefined,
                      }}
                    />
                    {renderChevron(fillOpen)}
                  </button>
                  {fillOpen && (
                    <div className={`${popoverBaseCls} left-0 w-[184px] p-2`}>
                      <div className="mb-1.5 px-1 text-[11px] font-medium text-[var(--fg-muted)]">
                        填充颜色
                      </div>
                      <div className="grid grid-cols-7 gap-1.5">
                        {SHAPE_PRESETS.map((p) => (
                          <button
                            key={p.name}
                            type="button"
                            title={p.name}
                            onClick={() => {
                              onUpdateElements({ fill: p.fill, stroke: p.stroke });
                              setOpenMenu(null);
                            }}
                            className={`h-5 w-5 rounded-full border transition-transform hover:scale-110 cursor-pointer ${
                              el.fill === p.fill
                                ? 'ring-2 ring-[var(--selection-accent)] ring-offset-1 ring-offset-[var(--bg-elevated)]'
                                : ''
                            }`}
                            style={{
                              backgroundColor: p.fill === 'transparent' ? 'transparent' : p.fill,
                              borderColor: p.stroke,
                              backgroundImage:
                                p.fill === 'transparent'
                                  ? 'linear-gradient(135deg, transparent 43%, #ef4444 43%, #ef4444 57%, transparent 57%)'
                                  : undefined,
                            }}
                          />
                        ))}
                      </div>
                    </div>
                  )}
                </div>

                {/* 边框颜色 / 粗细 / 线型二级菜单 */}
                <div
                  className="relative"
                  onMouseEnter={() => openMenuByHover('stroke')}
                  onMouseLeave={scheduleCloseMenu}
                >
                  <button
                    type="button"
                    title="边框样式"
                    onClick={() => toggleMenu('stroke')}
                    className={getTriggerBtnCls(strokeOpen)}
                  >
                    <span
                      className="h-4 w-4 rounded-full border-[3px] bg-transparent"
                      style={{ borderColor: el.stroke }}
                    />
                    {renderChevron(strokeOpen)}
                  </button>
                  {strokeOpen && (
                    <div className={`${popoverBaseCls} left-0 w-[212px] p-2.5`}>
                      <div className="mb-1.5 text-[11px] font-medium text-[var(--fg-muted)]">
                        边框颜色
                      </div>
                      <div className="grid grid-cols-8 gap-1.5">
                        {SHAPE_STROKE_PRESETS.map((p) => (
                          <button
                            key={p.stroke}
                            type="button"
                            title={p.name}
                            onClick={() => onUpdateElements({ stroke: p.stroke })}
                            className={`h-5 w-5 rounded-full border transition-transform hover:scale-110 cursor-pointer ${
                              el.stroke === p.stroke
                                ? 'ring-2 ring-[var(--selection-accent)] ring-offset-1 ring-offset-[var(--bg-elevated)] border-transparent'
                                : 'border-black/15'
                            }`}
                            style={{ backgroundColor: p.stroke }}
                          />
                        ))}
                      </div>
                      <div className="my-2 h-px bg-[var(--border-subtle)]" />
                      <div className="mb-1.5 text-[11px] font-medium text-[var(--fg-muted)]">
                        边框粗细
                      </div>
                      <div className="grid grid-cols-4 gap-1">
                        {[1, 1.5, 2.5, 4].map((w) => (
                          <button
                            key={w}
                            type="button"
                            onClick={() => onUpdateElements({ strokeWidth: w })}
                            className={`h-7 rounded-lg text-[length:var(--text-xs)] font-medium transition-colors cursor-pointer ${
                              el.strokeWidth === w
                                ? 'bg-[var(--accent-soft)] text-[var(--accent)]'
                                : 'text-[var(--fg-secondary)] hover:bg-[var(--bg-hover)] hover:text-[var(--fg-primary)]'
                            }`}
                          >
                            {w}px
                          </button>
                        ))}
                      </div>
                      <div className="mt-2 grid grid-cols-2 gap-1">
                        <button
                          type="button"
                          onClick={() => onUpdateElements({ dash: undefined })}
                          className={`h-7 rounded-lg text-[length:var(--text-xs)] font-medium transition-colors cursor-pointer ${
                            !isDashed
                              ? 'bg-[var(--accent-soft)] text-[var(--accent)]'
                              : 'text-[var(--fg-secondary)] hover:bg-[var(--bg-hover)] hover:text-[var(--fg-primary)]'
                          }`}
                        >
                          实线
                        </button>
                        <button
                          type="button"
                          onClick={() => onUpdateElements({ dash: [6, 4] })}
                          className={`h-7 rounded-lg text-[length:var(--text-xs)] font-medium transition-colors cursor-pointer ${
                            isDashed
                              ? 'bg-[var(--accent-soft)] text-[var(--accent)]'
                              : 'text-[var(--fg-secondary)] hover:bg-[var(--bg-hover)] hover:text-[var(--fg-primary)]'
                          }`}
                        >
                          虚线
                        </button>
                      </div>
                    </div>
                  )}
                </div>

                <div className={dividerCls} />

                {/* 文字颜色与字号 */}
                {renderTextColorDropdown(el.color)}
                {renderFontSizeDropdown(el.fontSize)}
                <div className={dividerCls} />
              </>
            );
          })()}

          {/* 连线元素：路由类型 | 线条样式 | 箭头类型 */}
          {single?.type === 'connector' && (() => {
            const el = single as CanvasConnectorElement;
            const isDashed = Array.isArray(el.dash) && el.dash.length > 0;
            const arrowMode =
              el.startArrow === 'arrow' && el.endArrow === 'arrow'
                ? 'both'
                : el.endArrow === 'arrow'
                  ? 'end'
                  : 'none';
            const routingOpen = openMenu === 'routing';
            const strokeOpen = openMenu === 'stroke';
            const arrowOpen = openMenu === 'arrow';
            const routingLabel =
              el.routing === 'orthogonal' ? '折线' : el.routing === 'curve' ? '曲线' : '直线';

            return (
              <>
                <div
                  className="relative"
                  onMouseEnter={() => openMenuByHover('routing')}
                  onMouseLeave={scheduleCloseMenu}
                >
                  <button
                    type="button"
                    title="连线类型"
                    onClick={() => toggleMenu('routing')}
                    className={`${getTriggerBtnCls(routingOpen)} px-2 text-[length:var(--text-sm)] font-medium text-[var(--fg-primary)]`}
                  >
                    <span>{routingLabel}</span>
                    {renderChevron(routingOpen)}
                  </button>
                  {routingOpen && (
                    <div className={`${popoverBaseCls} left-0 min-w-[104px]`}>
                      {(['orthogonal', 'curve', 'straight'] as ConnectorRouting[]).map((r) => (
                        <button
                          key={r}
                          type="button"
                          onClick={() => {
                            onUpdateElements({ routing: r });
                            setOpenMenu(null);
                          }}
                          className={`${selectionMenuItemCls} justify-between`}
                        >
                          <span>{r === 'orthogonal' ? '折线' : r === 'curve' ? '曲线' : '直线'}</span>
                          {el.routing === r && <Check className="h-3.5 w-3.5 text-[var(--accent)]" />}
                        </button>
                      ))}
                    </div>
                  )}
                </div>

                <div
                  className="relative"
                  onMouseEnter={() => openMenuByHover('stroke')}
                  onMouseLeave={scheduleCloseMenu}
                >
                  <button
                    type="button"
                    title="线条样式"
                    onClick={() => toggleMenu('stroke')}
                    className={getTriggerBtnCls(strokeOpen)}
                  >
                    <span
                      className="h-4 w-4 rounded-full border-[3px] bg-transparent"
                      style={{ borderColor: el.stroke }}
                    />
                    {renderChevron(strokeOpen)}
                  </button>
                  {strokeOpen && (
                    <div className={`${popoverBaseCls} left-0 w-[196px] p-2.5`}>
                      <div className="mb-1.5 text-[11px] font-medium text-[var(--fg-muted)]">
                        线条颜色
                      </div>
                      <div className="grid grid-cols-6 gap-1.5">
                        {CONNECTOR_STROKE_PRESETS.map((p) => (
                          <button
                            key={p.stroke}
                            type="button"
                            title={p.name}
                            onClick={() => onUpdateElements({ stroke: p.stroke })}
                            className={`h-5 w-5 rounded-full border transition-transform hover:scale-110 cursor-pointer ${
                              el.stroke === p.stroke
                                ? 'ring-2 ring-[var(--selection-accent)] ring-offset-1 ring-offset-[var(--bg-elevated)] border-transparent'
                                : 'border-black/15'
                            }`}
                            style={{ backgroundColor: p.stroke }}
                          />
                        ))}
                      </div>
                      <div className="my-2 h-px bg-[var(--border-subtle)]" />
                      <div className="mb-1.5 text-[11px] font-medium text-[var(--fg-muted)]">
                        线条粗细
                      </div>
                      <div className="grid grid-cols-4 gap-1">
                        {[1.5, 2, 3, 4].map((w) => (
                          <button
                            key={w}
                            type="button"
                            onClick={() => onUpdateElements({ strokeWidth: w })}
                            className={`h-7 rounded-lg text-[length:var(--text-xs)] font-medium transition-colors cursor-pointer ${
                              el.strokeWidth === w
                                ? 'bg-[var(--accent-soft)] text-[var(--accent)]'
                                : 'text-[var(--fg-secondary)] hover:bg-[var(--bg-hover)] hover:text-[var(--fg-primary)]'
                            }`}
                          >
                            {w}px
                          </button>
                        ))}
                      </div>
                      <div className="mt-2 grid grid-cols-2 gap-1">
                        <button
                          type="button"
                          onClick={() => onUpdateElements({ dash: undefined })}
                          className={`h-7 rounded-lg text-[length:var(--text-xs)] font-medium transition-colors cursor-pointer ${
                            !isDashed
                              ? 'bg-[var(--accent-soft)] text-[var(--accent)]'
                              : 'text-[var(--fg-secondary)] hover:bg-[var(--bg-hover)] hover:text-[var(--fg-primary)]'
                          }`}
                        >
                          实线
                        </button>
                        <button
                          type="button"
                          onClick={() => onUpdateElements({ dash: [6, 4] })}
                          className={`h-7 rounded-lg text-[length:var(--text-xs)] font-medium transition-colors cursor-pointer ${
                            isDashed
                              ? 'bg-[var(--accent-soft)] text-[var(--accent)]'
                              : 'text-[var(--fg-secondary)] hover:bg-[var(--bg-hover)] hover:text-[var(--fg-primary)]'
                          }`}
                        >
                          虚线
                        </button>
                      </div>
                    </div>
                  )}
                </div>

                <div
                  className="relative"
                  onMouseEnter={() => openMenuByHover('arrow')}
                  onMouseLeave={scheduleCloseMenu}
                >
                  <button
                    type="button"
                    title="箭头样式"
                    onClick={() => toggleMenu('arrow')}
                    className={getTriggerBtnCls(arrowOpen)}
                  >
                    {arrowMode === 'both' ? (
                      <ArrowLeftRight className="h-4 w-4" />
                    ) : arrowMode === 'end' ? (
                      <ArrowRight className="h-4 w-4" />
                    ) : (
                      <Minus className="h-4 w-4" />
                    )}
                    {renderChevron(arrowOpen)}
                  </button>
                  {arrowOpen && (
                    <div className={`${popoverBaseCls} left-0 min-w-[128px]`}>
                      <button
                        type="button"
                        onClick={() => {
                          onUpdateElements({ startArrow: 'none', endArrow: 'none' });
                          setOpenMenu(null);
                        }}
                        className={`${selectionMenuItemCls} justify-between`}
                      >
                        <span className="flex items-center gap-2">
                          <Minus className="h-4 w-4 text-[var(--fg-muted)]" />
                          <span>无箭头</span>
                        </span>
                        {arrowMode === 'none' && <Check className="h-3.5 w-3.5 text-[var(--accent)]" />}
                      </button>
                      <button
                        type="button"
                        onClick={() => {
                          onUpdateElements({ startArrow: 'none', endArrow: 'arrow' });
                          setOpenMenu(null);
                        }}
                        className={`${selectionMenuItemCls} justify-between`}
                      >
                        <span className="flex items-center gap-2">
                          <ArrowRight className="h-4 w-4 text-[var(--fg-muted)]" />
                          <span>单向箭头</span>
                        </span>
                        {arrowMode === 'end' && <Check className="h-3.5 w-3.5 text-[var(--accent)]" />}
                      </button>
                      <button
                        type="button"
                        onClick={() => {
                          onUpdateElements({ startArrow: 'arrow', endArrow: 'arrow' });
                          setOpenMenu(null);
                        }}
                        className={`${selectionMenuItemCls} justify-between`}
                      >
                        <span className="flex items-center gap-2">
                          <ArrowLeftRight className="h-4 w-4 text-[var(--fg-muted)]" />
                          <span>双向箭头</span>
                        </span>
                        {arrowMode === 'both' && <Check className="h-3.5 w-3.5 text-[var(--accent)]" />}
                      </button>
                    </div>
                  )}
                </div>

                <div className={dividerCls} />
              </>
            );
          })()}

          {/* 分区元素：背景色 + 边框样式二级菜单 */}
          {single?.type === 'section' && (() => {
            const fillOpen = openMenu === 'fill';
            const strokeOpen = openMenu === 'stroke';
            const currentStrokeWidth = single.strokeWidth ?? 1.25;
            const isNoBorder = currentStrokeWidth <= 0;
            const currentDashKey: 'none' | 'solid' | 'dashed' | 'dotted' = isNoBorder
              ? 'none'
              : !single.dash || single.dash.length === 0
                ? 'solid'
                : (single.dash[0] ?? 0) <= 3
                  ? 'dotted'
                  : 'dashed';
            const SECTION_STROKE_WIDTHS = [
              { width: 1.25, dotPx: 6, label: '细' },
              { width: 2, dotPx: 8, label: '常规' },
              { width: 3, dotPx: 10, label: '粗' },
              { width: 4, dotPx: 12, label: '特粗' },
            ] as const;

            return (
              <>
                {/* 分区背景色 */}
                <div
                  className="relative"
                  onMouseEnter={() => openMenuByHover('fill')}
                  onMouseLeave={scheduleCloseMenu}
                >
                  <button
                    type="button"
                    title="分区背景色"
                    onClick={() => toggleMenu('fill')}
                    className={getTriggerBtnCls(fillOpen)}
                  >
                    <span
                      className="h-4 w-4 rounded-full border"
                      style={{ backgroundColor: single.fill, borderColor: single.stroke }}
                    />
                    {renderChevron(fillOpen)}
                  </button>
                  {fillOpen && (
                    <div className={`${popoverBaseCls} left-0 w-[168px] p-2`}>
                      <div className="mb-1.5 px-1 text-[11px] font-medium text-[var(--fg-muted)]">
                        分区配色
                      </div>
                      <div className="grid grid-cols-6 gap-1.5">
                        {SECTION_PRESETS.map((p) => (
                          <button
                            key={p.name}
                            type="button"
                            title={p.name}
                            onClick={() => {
                              onUpdateElements({ fill: p.fill, stroke: p.stroke });
                              setOpenMenu(null);
                            }}
                            className={`h-5 w-5 rounded-full border transition-transform hover:scale-110 cursor-pointer ${
                              single.fill === p.fill
                                ? 'ring-2 ring-[var(--selection-accent)] ring-offset-1 ring-offset-[var(--bg-elevated)]'
                                : ''
                            }`}
                            style={{ backgroundColor: p.fill, borderColor: p.stroke }}
                          />
                        ))}
                      </div>
                    </div>
                  )}
                </div>

                {/* 分区边框样式 */}
                <div
                  className="relative"
                  onMouseEnter={() => openMenuByHover('stroke')}
                  onMouseLeave={scheduleCloseMenu}
                >
                  <button
                    type="button"
                    title="边框样式"
                    onClick={() => toggleMenu('stroke')}
                    className={getTriggerBtnCls(strokeOpen)}
                  >
                    {isNoBorder ? (
                      <svg
                        width="16"
                        height="16"
                        viewBox="0 0 18 18"
                        fill="none"
                        className="text-[var(--fg-secondary)]"
                        aria-hidden="true"
                      >
                        <circle cx="9" cy="9" r="6.5" stroke="currentColor" strokeWidth="1.6" />
                        <line x1="4.4" y1="4.4" x2="13.6" y2="13.6" stroke="currentColor" strokeWidth="1.6" />
                      </svg>
                    ) : (
                      <span
                        className="h-4 w-4 rounded-full border-[3px] bg-transparent"
                        style={{ borderColor: single.stroke }}
                      />
                    )}
                    {renderChevron(strokeOpen)}
                  </button>
                  {strokeOpen && (
                    <div className={`${popoverBaseCls} left-0 w-[196px] p-2.5`}>
                      <div className="mb-2 px-0.5 text-[12px] font-medium text-[var(--fg-primary)]">
                        边框样式
                      </div>
                      {/* 第一行：无边框 / 实线 / 虚线 / 点线 */}
                      <div className="grid grid-cols-4 gap-1 rounded-lg bg-[var(--bg-subtle)] p-1">
                        <button
                          type="button"
                          title="无边框"
                          onClick={() => onUpdateElements({ strokeWidth: 0, dash: undefined })}
                          className={`flex h-8 items-center justify-center rounded-md transition-colors cursor-pointer ${
                            currentDashKey === 'none'
                              ? 'bg-[var(--accent-soft)] text-[var(--accent)]'
                              : 'text-[var(--fg-primary)] hover:bg-[var(--bg-hover)]'
                          }`}
                        >
                          <svg width="18" height="18" viewBox="0 0 18 18" fill="none" aria-hidden="true">
                            <circle cx="9" cy="9" r="6.25" stroke="currentColor" strokeWidth="1.6" />
                            <line x1="4.6" y1="4.6" x2="13.4" y2="13.4" stroke="currentColor" strokeWidth="1.6" />
                          </svg>
                        </button>
                        <button
                          type="button"
                          title="实线"
                          onClick={() =>
                            onUpdateElements({
                              dash: undefined,
                              strokeWidth: currentStrokeWidth > 0 ? currentStrokeWidth : 1.25,
                            })
                          }
                          className={`flex h-8 items-center justify-center rounded-md transition-colors cursor-pointer ${
                            currentDashKey === 'solid'
                              ? 'bg-[var(--accent-soft)] text-[var(--accent)]'
                              : 'text-[var(--fg-primary)] hover:bg-[var(--bg-hover)]'
                          }`}
                        >
                          <svg width="20" height="18" viewBox="0 0 20 18" fill="none" aria-hidden="true">
                            <line
                              x1="2"
                              y1="9"
                              x2="18"
                              y2="9"
                              stroke="currentColor"
                              strokeWidth="2"
                              strokeLinecap="round"
                            />
                          </svg>
                        </button>
                        <button
                          type="button"
                          title="虚线"
                          onClick={() =>
                            onUpdateElements({
                              dash: [6, 4],
                              strokeWidth: currentStrokeWidth > 0 ? currentStrokeWidth : 1.25,
                            })
                          }
                          className={`flex h-8 items-center justify-center rounded-md transition-colors cursor-pointer ${
                            currentDashKey === 'dashed'
                              ? 'bg-[var(--accent-soft)] text-[var(--accent)]'
                              : 'text-[var(--fg-primary)] hover:bg-[var(--bg-hover)]'
                          }`}
                        >
                          <svg width="20" height="18" viewBox="0 0 20 18" fill="none" aria-hidden="true">
                            <line
                              x1="2"
                              y1="9"
                              x2="18"
                              y2="9"
                              stroke="currentColor"
                              strokeWidth="2"
                              strokeLinecap="round"
                              strokeDasharray="3.2 3.4"
                            />
                          </svg>
                        </button>
                        <button
                          type="button"
                          title="点线"
                          onClick={() =>
                            onUpdateElements({
                              dash: [2, 3],
                              strokeWidth: currentStrokeWidth > 0 ? currentStrokeWidth : 1.25,
                            })
                          }
                          className={`flex h-8 items-center justify-center rounded-md transition-colors cursor-pointer ${
                            currentDashKey === 'dotted'
                              ? 'bg-[var(--accent-soft)] text-[var(--accent)]'
                              : 'text-[var(--fg-primary)] hover:bg-[var(--bg-hover)]'
                          }`}
                        >
                          <svg width="20" height="18" viewBox="0 0 20 18" fill="none" aria-hidden="true">
                            <line
                              x1="2.5"
                              y1="9"
                              x2="18.5"
                              y2="9"
                              stroke="currentColor"
                              strokeWidth="2.2"
                              strokeLinecap="round"
                              strokeDasharray="0.2 3.8"
                            />
                          </svg>
                        </button>
                      </div>
                      {/* 第二行：4 档边框粗细圆点 */}
                      <div className="mt-2 grid grid-cols-4 gap-1 rounded-lg bg-[var(--bg-subtle)] p-1">
                        {SECTION_STROKE_WIDTHS.map((item) => {
                          const isActive =
                            !isNoBorder && Math.abs(currentStrokeWidth - item.width) < 0.1;
                          return (
                            <button
                              key={item.width}
                              type="button"
                              title={`粗细：${item.label}`}
                              onClick={() => onUpdateElements({ strokeWidth: item.width })}
                              className={`flex h-8 items-center justify-center rounded-md transition-colors cursor-pointer ${
                                isActive
                                  ? 'bg-[var(--accent-soft)] text-[var(--accent)]'
                                  : 'text-[var(--fg-primary)] hover:bg-[var(--bg-hover)]'
                              }`}
                            >
                              <span
                                className="rounded-full bg-current"
                                style={{ width: item.dotPx, height: item.dotPx }}
                              />
                            </button>
                          );
                        })}
                      </div>
                    </div>
                  )}
                </div>

                <div className={dividerCls} />
              </>
            );
          })()}

          {/* 手绘路径元素：与底部画笔坞一致（笔触粗细滑块 + 笔触颜色圆点） */}
          {single?.type === 'path' && (() => {
            const el = single as CanvasPathElement;
            const palette = el.mode === 'highlighter' ? HIGHLIGHTER_COLOR_PRESETS : PEN_COLOR_PRESETS;
            const widthOpen = openMenu === 'strokeWidth';
            const colorOpen = openMenu === 'stroke';
            const displayCurrentColor =
              el.mode === 'pen' ? resolveAdaptiveCanvasColor(el.stroke, isDark) : el.stroke;
            const MIN_WIDTH = 1;
            const MAX_WIDTH = 24;
            const clampedWidth = Math.max(MIN_WIDTH, Math.min(MAX_WIDTH, Math.round(el.strokeWidth)));
            const ratio = (clampedWidth - MIN_WIDTH) / (MAX_WIDTH - MIN_WIDTH);
            const percent = `${(ratio * 100).toFixed(2)}%`;
            return (
              <>
                {/* 笔触粗细（堆叠横线图标 + 连续滑块） */}
                <div
                  className="relative"
                  onMouseEnter={() => openMenuByHover('strokeWidth')}
                  onMouseLeave={scheduleCloseMenu}
                >
                  <button
                    type="button"
                    title={`笔触粗细 (${clampedWidth}px)`}
                    onClick={() => toggleMenu('strokeWidth')}
                    className={getTriggerBtnCls(widthOpen)}
                  >
                    <svg width="18" height="18" viewBox="0 0 18 18" fill="none" className="text-[var(--fg-primary)]">
                      <rect x="2" y="3" width="14" height="1.6" rx="0.8" fill="currentColor" />
                      <rect x="2" y="7.2" width="14" height="2.8" rx="1.2" fill="currentColor" />
                      <rect x="2" y="12" width="14" height="4" rx="1.4" fill="currentColor" />
                    </svg>
                    {renderChevron(widthOpen)}
                  </button>
                  {widthOpen && (
                    <div className={`${popoverBaseCls} left-1/2 w-[216px] -translate-x-1/2 px-4 py-3.5`}>
                      <div className="mb-3 flex items-center justify-between text-[length:var(--text-sm)]">
                        <span className="text-[var(--fg-secondary)]">粗细</span>
                        <span className="font-medium tabular-nums text-[var(--fg-primary)]">
                          {clampedWidth}px
                        </span>
                      </div>
                      <div className="relative flex h-5 items-center">
                        <div className="h-1 w-full overflow-hidden rounded-full bg-[var(--border-subtle)]">
                          <div
                            className="h-full rounded-full bg-[var(--accent)]"
                            style={{ width: percent }}
                          />
                        </div>
                        <span
                          className="pointer-events-none absolute top-1/2 h-4 w-4 -translate-x-1/2 -translate-y-1/2 rounded-full border border-[var(--border-default)] bg-white shadow-sm"
                          style={{ left: percent }}
                        />
                        <input
                          type="range"
                          aria-label="笔触粗细"
                          min={MIN_WIDTH}
                          max={MAX_WIDTH}
                          step={1}
                          value={clampedWidth}
                          onPointerDown={() => {
                            isDraggingSliderRef.current = true;
                            cancelCloseMenu();
                          }}
                          onPointerUp={() => {
                            isDraggingSliderRef.current = false;
                          }}
                          onPointerCancel={() => {
                            isDraggingSliderRef.current = false;
                          }}
                          onChange={(e) => onUpdateElements({ strokeWidth: Number(e.target.value) })}
                          className="absolute inset-0 h-full w-full cursor-pointer opacity-0"
                        />
                      </div>
                    </div>
                  )}
                </div>

                {/* 笔触颜色（实心圆点 + 横排色板） */}
                <div
                  className="relative"
                  onMouseEnter={() => openMenuByHover('stroke')}
                  onMouseLeave={scheduleCloseMenu}
                >
                  <button
                    type="button"
                    title="笔触颜色"
                    onClick={() => toggleMenu('stroke')}
                    className={getTriggerBtnCls(colorOpen)}
                  >
                    <span
                      className={`h-5 w-5 rounded-full border ${
                        isDark && displayCurrentColor === '#F1F5F9'
                          ? 'border-white/30'
                          : 'border-black/15'
                      }`}
                      style={{
                        backgroundColor: displayCurrentColor,
                        opacity: el.mode === 'highlighter' ? 0.75 : 1,
                      }}
                    />
                    {renderChevron(colorOpen)}
                  </button>
                  {colorOpen && (
                    <div className={`${popoverBaseCls} left-1/2 -translate-x-1/2 p-2`}>
                      <div className="flex items-center gap-2">
                        {palette.map((p) => {
                          const isDefaultPreset = el.mode === 'pen' && p.stroke === '#1E293B';
                          const displayStroke =
                            el.mode === 'pen'
                              ? resolveAdaptiveCanvasColor(p.stroke, isDark)
                              : p.stroke;
                          const isActive =
                            el.stroke === p.stroke ||
                            (isDefaultPreset && isAdaptiveDefaultColor(el.stroke));
                          return (
                            <button
                              key={p.stroke}
                              type="button"
                              title={isDefaultPreset ? (isDark ? '亮白' : '墨黑') : p.name}
                              onClick={() => {
                                onUpdateElements({ stroke: p.stroke });
                                setOpenMenu(null);
                              }}
                              className={`h-6 w-6 rounded-full border transition-transform hover:scale-110 cursor-pointer ${
                                isActive
                                  ? 'ring-2 ring-[var(--selection-accent)] ring-offset-1 ring-offset-[var(--bg-elevated)] border-transparent'
                                  : isDark && displayStroke === '#F1F5F9'
                                    ? 'border-white/30'
                                    : 'border-black/15'
                              }`}
                              style={{
                                backgroundColor: displayStroke,
                                opacity: el.mode === 'highlighter' ? 0.75 : 1,
                              }}
                            />
                          );
                        })}
                      </div>
                    </div>
                  )}
                </div>
                <div className={dividerCls} />
              </>
            );
          })()}

          {/* Mermaid 图表块：编辑代码 + 画板样式/经典样式快捷切换 */}
          {single?.type === 'mermaid' && (
            <>
              <button
                type="button"
                onClick={() => onEditMermaid?.()}
                title="编辑 Mermaid 代码（双击图表也可编辑）"
                className="flex h-8 items-center gap-1.5 rounded-lg px-2.5 text-[length:var(--text-xs)] font-medium text-[var(--fg-primary)] transition-colors hover:bg-[var(--bg-hover)] cursor-pointer"
              >
                <Code2 className="h-3.5 w-3.5 text-[var(--accent)]" />
                <span>编辑代码</span>
              </button>
              <div className={dividerCls} />
              <div className="flex items-center rounded-lg bg-[var(--bg-subtle)] p-0.5 text-[11px]">
                <button
                  type="button"
                  onClick={() => onUpdateElements({ styleMode: 'board' })}
                  className={`rounded-md px-2 py-1 font-medium transition-colors cursor-pointer ${
                    single.styleMode === 'board'
                      ? 'bg-[var(--accent-soft)] text-[var(--accent)]'
                      : 'text-[var(--fg-secondary)] hover:text-[var(--fg-primary)]'
                  }`}
                >
                  画板样式
                </button>
                <button
                  type="button"
                  onClick={() => onUpdateElements({ styleMode: 'classic' })}
                  className={`rounded-md px-2 py-1 font-medium transition-colors cursor-pointer ${
                    single.styleMode === 'classic'
                      ? 'bg-[var(--accent-soft)] text-[var(--accent)]'
                      : 'text-[var(--fg-secondary)] hover:text-[var(--fg-primary)]'
                  }`}
                >
                  经典样式
                </button>
              </div>
              <div className={dividerCls} />
            </>
          )}

          {/* 思维导图：布局结构切换 + 子节点/同级节点快捷操作 */}
          {single?.type === 'mindmap' && (() => {
            const layoutOpen = openMenu === 'mindmapLayout';
            const activeNodeId = selectedMindmapNodeId ?? single.root.id;
            const isRootNode = activeNodeId === single.root.id;
            return (
              <>
                <div
                  className="relative"
                  onMouseEnter={() => openMenuByHover('mindmapLayout')}
                  onMouseLeave={scheduleCloseMenu}
                >
                  <button
                    type="button"
                    title="切换思维导图布局"
                    onClick={() => toggleMenu('mindmapLayout')}
                    className={`${getTriggerBtnCls(layoutOpen)} px-2 text-[length:var(--text-xs)] font-medium text-[var(--fg-primary)]`}
                  >
                    <GitBranch className="h-3.5 w-3.5 text-[var(--accent)]" />
                    <span>{getMindmapLayoutLabel(single.layout)}</span>
                    {renderChevron(layoutOpen)}
                  </button>
                  {layoutOpen && (
                    <div className={`absolute ${popoverPositionCls} left-0 z-40`}>
                      <MindmapLayoutPicker
                        value={single.layout}
                        onSelect={(nextLayout) => {
                          onChangeMindmapLayout?.(nextLayout);
                          setOpenMenu(null);
                        }}
                      />
                    </div>
                  )}
                </div>
                <div className={dividerCls} />
                <button
                  type="button"
                  onClick={() => onAddMindmapChild?.()}
                  title="添加子节点 (Tab)"
                  className="flex h-8 items-center gap-1 rounded-lg px-2 text-[length:var(--text-xs)] font-medium text-[var(--fg-primary)] transition-colors hover:bg-[var(--bg-hover)] cursor-pointer whitespace-nowrap"
                >
                  <Plus className="h-3.5 w-3.5 text-[var(--fg-secondary)]" />
                  <span>子节点</span>
                </button>
                {!isRootNode && (
                  <>
                    <button
                      type="button"
                      onClick={() => onAddMindmapSibling?.()}
                      title="添加同级节点 (Enter)"
                      className="flex h-8 items-center gap-1 rounded-lg px-2 text-[length:var(--text-xs)] font-medium text-[var(--fg-primary)] transition-colors hover:bg-[var(--bg-hover)] cursor-pointer whitespace-nowrap"
                    >
                      <CornerDownRight className="h-3.5 w-3.5 text-[var(--fg-secondary)]" />
                      <span>同级</span>
                    </button>
                    <button
                      type="button"
                      onClick={() => onDeleteMindmapNode?.()}
                      title="删除选中节点 (Delete)"
                      className="flex h-8 w-8 items-center justify-center rounded-lg text-[var(--fg-secondary)] transition-colors hover:bg-[var(--danger-soft)] hover:text-[var(--danger)] cursor-pointer"
                    >
                      <Trash2 className="h-4 w-4" />
                    </button>
                  </>
                )}
                <div className={dividerCls} />
              </>
            );
          })()}

          {/* 图片 / 关联文档卡片：快捷复制与锁定 */}
          {single && (single.type === 'image' || single.type === 'doc-ref') && (
            <>
              <button
                type="button"
                onClick={onDuplicate}
                title="创建副本 (Ctrl+D)"
                className={iconBtnCls}
              >
                <CopyPlus className="h-4 w-4" />
              </button>
              <button type="button" onClick={onToggleLock} title="锁定" className={iconBtnCls}>
                <Lock className="h-4 w-4" />
              </button>
              <div className={dividerCls} />
            </>
          )}

          {/* 多选态：已选计数 + 对齐与分布二级菜单 + 成组/解组 */}
          {isMulti && (
            <>
              <span className="px-2 text-[length:var(--text-xs)] font-medium text-[var(--fg-muted)] whitespace-nowrap">
                已选 {selectedElements.length} 项
              </span>
              {movableCount >= 2 && (() => {
                const multiAlignOpen = openMenu === 'multiAlign';
                return (
                  <>
                    <div className={dividerCls} />
                    <div
                      className="relative"
                      onMouseEnter={() => openMenuByHover('multiAlign')}
                      onMouseLeave={scheduleCloseMenu}
                    >
                      <button
                        type="button"
                        title="对齐与分布"
                        onClick={() => toggleMenu('multiAlign')}
                        className={getTriggerBtnCls(multiAlignOpen)}
                      >
                        <AlignStartVertical className="h-4 w-4" />
                        {renderChevron(multiAlignOpen)}
                      </button>
                      {multiAlignOpen && (
                        <div className={`${popoverBaseCls} left-0 w-[184px] p-2`}>
                          <div className="mb-1.5 px-1 text-[11px] font-medium text-[var(--fg-muted)]">
                            对齐方式
                          </div>
                          <div className="grid grid-cols-3 gap-1">
                            <button
                              type="button"
                              title="左对齐"
                              onClick={() => {
                                onAlign('left');
                                setOpenMenu(null);
                              }}
                              className={iconBtnCls}
                            >
                              <AlignStartVertical className="h-4 w-4" />
                            </button>
                            <button
                              type="button"
                              title="水平居中对齐"
                              onClick={() => {
                                onAlign('center-x');
                                setOpenMenu(null);
                              }}
                              className={iconBtnCls}
                            >
                              <AlignCenterVertical className="h-4 w-4" />
                            </button>
                            <button
                              type="button"
                              title="右对齐"
                              onClick={() => {
                                onAlign('right');
                                setOpenMenu(null);
                              }}
                              className={iconBtnCls}
                            >
                              <AlignEndVertical className="h-4 w-4" />
                            </button>
                            <button
                              type="button"
                              title="顶对齐"
                              onClick={() => {
                                onAlign('top');
                                setOpenMenu(null);
                              }}
                              className={iconBtnCls}
                            >
                              <AlignStartHorizontal className="h-4 w-4" />
                            </button>
                            <button
                              type="button"
                              title="垂直居中对齐"
                              onClick={() => {
                                onAlign('center-y');
                                setOpenMenu(null);
                              }}
                              className={iconBtnCls}
                            >
                              <AlignCenterHorizontal className="h-4 w-4" />
                            </button>
                            <button
                              type="button"
                              title="底对齐"
                              onClick={() => {
                                onAlign('bottom');
                                setOpenMenu(null);
                              }}
                              className={iconBtnCls}
                            >
                              <AlignEndHorizontal className="h-4 w-4" />
                            </button>
                          </div>
                          {movableCount >= 3 && (
                            <>
                              <div className="my-2 h-px bg-[var(--border-subtle)]" />
                              <div className="mb-1.5 px-1 text-[11px] font-medium text-[var(--fg-muted)]">
                                等距分布
                              </div>
                              <div className="grid grid-cols-2 gap-1">
                                <button
                                  type="button"
                                  title="水平等距分布"
                                  onClick={() => {
                                    onDistribute('horizontal');
                                    setOpenMenu(null);
                                  }}
                                  className="flex h-8 items-center justify-center gap-1 rounded-lg text-[length:var(--text-xs)] text-[var(--fg-secondary)] transition-colors hover:bg-[var(--bg-hover)] hover:text-[var(--fg-primary)] cursor-pointer"
                                >
                                  <AlignHorizontalDistributeCenter className="h-4 w-4" />
                                  <span>水平</span>
                                </button>
                                <button
                                  type="button"
                                  title="垂直等距分布"
                                  onClick={() => {
                                    onDistribute('vertical');
                                    setOpenMenu(null);
                                  }}
                                  className="flex h-8 items-center justify-center gap-1 rounded-lg text-[length:var(--text-xs)] text-[var(--fg-secondary)] transition-colors hover:bg-[var(--bg-hover)] hover:text-[var(--fg-primary)] cursor-pointer"
                                >
                                  <AlignVerticalDistributeCenter className="h-4 w-4" />
                                  <span>垂直</span>
                                </button>
                              </div>
                            </>
                          )}
                        </div>
                      )}
                    </div>
                  </>
                );
              })()}
              <div className={dividerCls} />
              <button type="button" onClick={onGroup} title="成组" className={iconBtnCls}>
                <GroupIcon className="h-4 w-4" />
              </button>
              {hasGroup && (
                <button type="button" onClick={onUngroup} title="解组" className={iconBtnCls}>
                  <Ungroup className="h-4 w-4" />
                </button>
              )}
              <div className={dividerCls} />
            </>
          )}

          {/* 末尾统一更多操作菜单（···） */}
          {renderMoreMenu()}
        </>
      )}
    </div>
  );
};


export interface CanvasContextMenuState {
  readonly x: number;
  readonly y: number;
  readonly hasSelection: boolean;
}

export interface CanvasContextMenuProps {
  readonly menu: CanvasContextMenuState | null;
  readonly containerWidth: number;
  readonly containerHeight: number;
  readonly selectedCount: number;
  readonly allLocked: boolean;
  readonly hasGroup: boolean;
  readonly canPaste: boolean;
  readonly onClose: () => void;
  readonly onCopy: () => void;
  readonly onPaste: () => void;
  readonly onDuplicate: () => void;
  readonly onSelectAll: () => void;
  readonly onReorderZ: (dir: 'front' | 'back' | 'forward' | 'backward') => void;
  readonly onGroup: () => void;
  readonly onUngroup: () => void;
  readonly onToggleLock: () => void;
  readonly onDelete: () => void;
  readonly onFitView: () => void;
  readonly onCycleGrid: () => void;
}

const menuItemCls =
  'flex w-full items-center justify-between gap-4 rounded-md px-2.5 py-1.5 text-left text-[length:var(--text-sm)] text-[var(--fg-primary)] transition-colors hover:bg-[var(--bg-hover)] cursor-pointer disabled:opacity-40 disabled:pointer-events-none';

export const CanvasContextMenu: React.FC<CanvasContextMenuProps> = ({
  menu,
  containerWidth,
  containerHeight,
  selectedCount,
  allLocked,
  hasGroup,
  canPaste,
  onClose,
  onCopy,
  onPaste,
  onDuplicate,
  onSelectAll,
  onReorderZ,
  onGroup,
  onUngroup,
  onToggleLock,
  onDelete,
  onFitView,
  onCycleGrid,
}) => {
  const ref = useRef<HTMLDivElement | null>(null);

  useEffect(() => {
    if (!menu) return;
    const onPointerDown = (e: MouseEvent) => {
      if (ref.current && !ref.current.contains(e.target as Node)) {
        onClose();
      }
    };
    const onKeyDown = (e: KeyboardEvent) => {
      if (e.key === 'Escape') onClose();
    };
    window.addEventListener('mousedown', onPointerDown);
    window.addEventListener('keydown', onKeyDown);
    return () => {
      window.removeEventListener('mousedown', onPointerDown);
      window.removeEventListener('keydown', onKeyDown);
    };
  }, [menu, onClose]);

  if (!menu) return null;

  const menuW = 216;
  const menuH = menu.hasSelection ? 356 : 180;
  const left = Math.max(8, Math.min(menu.x, containerWidth - menuW - 8));
  const top = Math.max(8, Math.min(menu.y, containerHeight - menuH - 8));

  const run = (fn: () => void) => {
    fn();
    onClose();
  };

  return (
    <div
      ref={ref}
      onContextMenu={(e) => e.preventDefault()}
      style={{ left: `${left}px`, top: `${top}px`, width: `${menuW}px` }}
      className="absolute z-40 rounded-xl border border-[var(--border-default)] bg-[var(--bg-elevated)] p-1.5 font-[family-name:var(--font-ui)] text-[length:var(--text-sm)] leading-normal text-[var(--fg-primary)] shadow-[var(--shadow-lg)] select-none"
    >
      {menu.hasSelection ? (
        <>
          <button type="button" onClick={() => run(onCopy)} className={menuItemCls}>
            <span className="flex items-center gap-2">
              <Copy className="h-4 w-4 shrink-0 text-[var(--sidebar-icon)]" />
              复制
            </span>
            <span className="text-[length:var(--text-2xs)] text-[var(--fg-muted)]">Ctrl+C</span>
          </button>
          <button type="button" disabled={!canPaste} onClick={() => run(onPaste)} className={menuItemCls}>
            <span className="flex items-center gap-2">
              <Clipboard className="h-4 w-4 shrink-0 text-[var(--sidebar-icon)]" />
              粘贴
            </span>
            <span className="text-[length:var(--text-2xs)] text-[var(--fg-muted)]">Ctrl+V</span>
          </button>
          <button type="button" disabled={allLocked} onClick={() => run(onDuplicate)} className={menuItemCls}>
            <span className="flex items-center gap-2">
              <CopyPlus className="h-4 w-4 shrink-0 text-[var(--sidebar-icon)]" />
              创建副本
            </span>
            <span className="text-[length:var(--text-2xs)] text-[var(--fg-muted)]">Ctrl+D</span>
          </button>
          <div className="my-1 h-px bg-[var(--border-subtle)]" />
          <button type="button" disabled={allLocked} onClick={() => run(() => onReorderZ('forward'))} className={menuItemCls}>
            <span className="flex items-center gap-2">
              <ArrowUp className="h-4 w-4 shrink-0 text-[var(--sidebar-icon)]" />
              上移一层
            </span>
          </button>
          <button type="button" disabled={allLocked} onClick={() => run(() => onReorderZ('backward'))} className={menuItemCls}>
            <span className="flex items-center gap-2">
              <ArrowDown className="h-4 w-4 shrink-0 text-[var(--sidebar-icon)]" />
              下移一层
            </span>
          </button>
          <button type="button" disabled={allLocked} onClick={() => run(() => onReorderZ('front'))} className={menuItemCls}>
            <span className="flex items-center gap-2">
              <BringToFront className="h-4 w-4 shrink-0 text-[var(--sidebar-icon)]" />
              置于顶层
            </span>
          </button>
          <button type="button" disabled={allLocked} onClick={() => run(() => onReorderZ('back'))} className={menuItemCls}>
            <span className="flex items-center gap-2">
              <SendToBack className="h-4 w-4 shrink-0 text-[var(--sidebar-icon)]" />
              置于底层
            </span>
          </button>
          {(selectedCount >= 2 || hasGroup) && (
            <>
              <div className="my-1 h-px bg-[var(--border-subtle)]" />
              {selectedCount >= 2 && (
                <button type="button" onClick={() => run(onGroup)} className={menuItemCls}>
                  <span className="flex items-center gap-2">
                    <GroupIcon className="h-4 w-4 shrink-0 text-[var(--sidebar-icon)]" />
                    成组
                  </span>
                </button>
              )}
              {hasGroup && (
                <button type="button" onClick={() => run(onUngroup)} className={menuItemCls}>
                  <span className="flex items-center gap-2">
                    <Ungroup className="h-4 w-4 shrink-0 text-[var(--sidebar-icon)]" />
                    解组
                  </span>
                </button>
              )}
            </>
          )}
          <div className="my-1 h-px bg-[var(--border-subtle)]" />
          <button type="button" onClick={() => run(onToggleLock)} className={menuItemCls}>
            <span className="flex items-center gap-2">
              {allLocked ? (
                <Unlock className="h-4 w-4 shrink-0 text-[var(--sidebar-icon)]" />
              ) : (
                <Lock className="h-4 w-4 shrink-0 text-[var(--sidebar-icon)]" />
              )}
              {allLocked ? '解锁' : '锁定'}
            </span>
          </button>
          <button
            type="button"
            disabled={allLocked}
            onClick={() => run(onDelete)}
            className="flex w-full items-center justify-between gap-4 rounded-md px-2.5 py-1.5 text-left text-[length:var(--text-sm)] text-[var(--danger)] transition-colors hover:bg-[var(--danger-soft)] cursor-pointer disabled:opacity-40 disabled:pointer-events-none"
          >
            <span className="flex items-center gap-2">
              <Trash2 className="h-4 w-4 shrink-0" />
              删除
            </span>
            <span className="text-[length:var(--text-2xs)] opacity-75">Del</span>
          </button>
        </>
      ) : (
        <>
          <button type="button" disabled={!canPaste} onClick={() => run(onPaste)} className={menuItemCls}>
            <span className="flex items-center gap-2">
              <Clipboard className="h-4 w-4 shrink-0 text-[var(--sidebar-icon)]" />
              粘贴
            </span>
            <span className="text-[length:var(--text-2xs)] text-[var(--fg-muted)]">Ctrl+V</span>
          </button>
          <button type="button" onClick={() => run(onSelectAll)} className={menuItemCls}>
            <span className="flex items-center gap-2">
              <Square className="h-4 w-4 shrink-0 text-[var(--sidebar-icon)]" />
              全选
            </span>
            <span className="text-[length:var(--text-2xs)] text-[var(--fg-muted)]">Ctrl+A</span>
          </button>
          <div className="my-1 h-px bg-[var(--border-subtle)]" />
          <button type="button" onClick={() => run(onFitView)} className={menuItemCls}>
            <span className="flex items-center gap-2">
              <Maximize2 className="h-4 w-4 shrink-0 text-[var(--sidebar-icon)]" />
              适应内容
            </span>
          </button>
          <button type="button" onClick={() => run(onCycleGrid)} className={menuItemCls}>
            <span className="flex items-center gap-2">
              <Grid3x3 className="h-4 w-4 shrink-0 text-[var(--sidebar-icon)]" />
              切换背景网格
            </span>
          </button>
        </>
      )}
    </div>
  );
};

export interface CanvasBrushDockProps {
  readonly activeTool: 'pen' | 'highlighter' | 'eraser';
  readonly penColor: string;
  readonly highlighterColor: string;
  readonly penWidth: number;
  readonly toolbarPosition: 'bottom' | 'left';
  readonly isDark: boolean;
  readonly onSelectTool: (tool: 'pen' | 'highlighter' | 'eraser') => void;
  readonly onChangeColor: (color: string) => void;
  readonly onChangeWidth: (width: number) => void;
  readonly onClose: () => void;
}

type BrushDockMenuId = 'width' | 'color';

export const CanvasBrushDock: React.FC<CanvasBrushDockProps> = ({
  activeTool,
  penColor,
  highlighterColor,
  penWidth,
  toolbarPosition,
  isDark,
  onSelectTool,
  onChangeColor,
  onChangeWidth,
  onClose,
}) => {
  const dockRef = useRef<HTMLDivElement | null>(null);
  const closeTimerRef = useRef<number | null>(null);
  const isDraggingSliderRef = useRef(false);
  const [openMenu, setOpenMenu] = useState<BrushDockMenuId | null>(null);

  const cancelClose = () => {
    if (closeTimerRef.current !== null) {
      window.clearTimeout(closeTimerRef.current);
      closeTimerRef.current = null;
    }
  };

  const openMenuByHover = (id: BrushDockMenuId) => {
    cancelClose();
    setOpenMenu(id);
  };

  const scheduleClose = () => {
    if (isDraggingSliderRef.current) return;
    cancelClose();
    closeTimerRef.current = window.setTimeout(() => {
      setOpenMenu(null);
      closeTimerRef.current = null;
    }, 150);
  };

  useEffect(() => {
    const handlePointerUp = () => {
      isDraggingSliderRef.current = false;
    };
    window.addEventListener('pointerup', handlePointerUp);
    window.addEventListener('pointercancel', handlePointerUp);
    return () => {
      cancelClose();
      window.removeEventListener('pointerup', handlePointerUp);
      window.removeEventListener('pointercancel', handlePointerUp);
    };
  }, []);

  useEffect(() => {
    if (!openMenu) return;
    const onDown = (e: MouseEvent) => {
      if (dockRef.current && !dockRef.current.contains(e.target as Node)) {
        setOpenMenu(null);
      }
    };
    const onKey = (e: KeyboardEvent) => {
      if (e.key === 'Escape') setOpenMenu(null);
    };
    window.addEventListener('mousedown', onDown);
    window.addEventListener('keydown', onKey);
    return () => {
      window.removeEventListener('mousedown', onDown);
      window.removeEventListener('keydown', onKey);
    };
  }, [openMenu]);

  // 切换到橡皮擦时收起颜色/粗细浮层
  useEffect(() => {
    if (activeTool === 'eraser') {
      setOpenMenu(null);
    }
  }, [activeTool]);

  const isEraser = activeTool === 'eraser';
  const displayPenColor = resolveAdaptiveCanvasColor(penColor, isDark);
  const currentColor = activeTool === 'highlighter' ? highlighterColor : penColor;
  const displayCurrentColor =
    activeTool === 'highlighter' ? highlighterColor : displayPenColor;
  const colorPresets = activeTool === 'highlighter' ? HIGHLIGHTER_COLOR_PRESETS : PEN_COLOR_PRESETS;

  const renderChevron = (isOpen: boolean) =>
    isOpen ? (
      <ChevronUp className="h-3.5 w-3.5 shrink-0 text-[var(--fg-muted)]" />
    ) : (
      <ChevronDown className="h-3.5 w-3.5 shrink-0 text-[var(--fg-muted)]" />
    );

  return (
    <div
      ref={dockRef}
      onMouseDown={(e) => e.stopPropagation()}
      className={`absolute left-1/2 z-20 flex h-[54px] -translate-x-1/2 items-center gap-2 rounded-full border border-[var(--border-default)] bg-[var(--bg-elevated)] pl-6 pr-4 font-[family-name:var(--font-ui)] text-[var(--fg-primary)] shadow-[var(--shadow-lg)] ${
        toolbarPosition === 'left' ? 'bottom-5' : 'bottom-16'
      }`}
    >
      {/* 左侧三支实体感画笔槽位：顶部可弹出胶囊外，底部齐平胶囊内底边 */}
      <div className="flex h-full items-end gap-2.5">
        {/* 自由画笔 */}
        <button
          type="button"
          title="自由画笔 (P)"
          aria-label="自由画笔"
          onClick={() => onSelectTool('pen')}
          style={{ clipPath: 'inset(-32px 0px 0px 0px)' }}
          className="group relative flex h-[52px] w-9 cursor-pointer items-end justify-center focus:outline-none"
        >
          <svg
            width="26"
            height="72"
            viewBox="0 0 26 72"
            fill="none"
            className={`transition-transform duration-200 ease-out ${
              activeTool === 'pen'
                ? 'translate-y-[2px]'
                : 'translate-y-[20px] group-hover:translate-y-[14px]'
            }`}
          >
            <defs>
              <linearGradient id="sedge-pen-body" x1="0" y1="0" x2="26" y2="0" gradientUnits="userSpaceOnUse">
                <stop offset="0%" stopColor="#E2E8F0" />
                <stop offset="30%" stopColor="#FFFFFF" />
                <stop offset="68%" stopColor="#F8FAFC" />
                <stop offset="100%" stopColor="#CBD5E1" />
              </linearGradient>
            </defs>
            {/* 笔身与笔锥 */}
            <path
              d="M13 2.5C13.6 2.5 14.1 2.9 14.3 3.5L22.2 29C22.4 29.8 22.5 30.6 22.5 31.4V72H3.5V31.4C3.5 30.6 3.6 29.8 3.8 29L11.7 3.5C11.9 2.9 12.4 2.5 13 2.5Z"
              fill="url(#sedge-pen-body)"
              stroke="#CBD5E1"
              strokeWidth="0.8"
            />
            {/* 笔尖着色 */}
            <path
              d="M13 2.5C13.6 2.5 14.1 2.9 14.3 3.5L16.8 11.8H9.2L11.7 3.5C11.9 2.9 12.4 2.5 13 2.5Z"
              fill={displayPenColor}
              stroke={displayPenColor === '#F1F5F9' ? '#94A3B8' : undefined}
              strokeWidth={displayPenColor === '#F1F5F9' ? 0.6 : undefined}
            />
            {/* 笔身色环 */}
            <rect
              x="3.5"
              y="42"
              width="19"
              height="3.5"
              fill={displayPenColor}
              stroke={displayPenColor === '#F1F5F9' ? '#94A3B8' : undefined}
              strokeWidth={displayPenColor === '#F1F5F9' ? 0.5 : undefined}
            />
          </svg>
        </button>

        {/* 荧光笔 */}
        <button
          type="button"
          title="荧光笔 (M)"
          aria-label="荧光笔"
          onClick={() => onSelectTool('highlighter')}
          style={{ clipPath: 'inset(-32px 0px 0px 0px)' }}
          className="group relative flex h-[52px] w-9 cursor-pointer items-end justify-center focus:outline-none"
        >
          <svg
            width="28"
            height="72"
            viewBox="0 0 28 72"
            fill="none"
            className={`transition-transform duration-200 ease-out ${
              activeTool === 'highlighter'
                ? 'translate-y-[2px]'
                : 'translate-y-[20px] group-hover:translate-y-[14px]'
            }`}
          >
            <defs>
              <linearGradient id="sedge-hl-body" x1="0" y1="0" x2="28" y2="0" gradientUnits="userSpaceOnUse">
                <stop offset="0%" stopColor="#E2E8F0" />
                <stop offset="32%" stopColor="#FFFFFF" />
                <stop offset="70%" stopColor="#F8FAFC" />
                <stop offset="100%" stopColor="#CBD5E1" />
              </linearGradient>
            </defs>
            {/* 斜切荧光笔头 */}
            <path
              d="M10 13.5L18.5 7.5C19.1 7.1 19.8 7.5 19.8 8.2V19H9.2V14.8C9.2 14.3 9.5 13.8 10 13.5Z"
              fill={highlighterColor}
            />
            {/* 笔颈与笔身 */}
            <path
              d="M8.5 19H19.5V27.5C19.5 29.5 23.5 32.5 23.5 36.5V72H4.5V36.5C4.5 32.5 8.5 29.5 8.5 27.5V19Z"
              fill="url(#sedge-hl-body)"
              stroke="#CBD5E1"
              strokeWidth="0.8"
            />
            {/* 荧光色带 */}
            <rect x="4.5" y="42" width="19" height="10" fill={highlighterColor} />
          </svg>
        </button>

        {/* 橡皮擦 */}
        <button
          type="button"
          title="局部橡皮擦 (E)"
          aria-label="局部橡皮擦"
          onClick={() => onSelectTool('eraser')}
          style={{ clipPath: 'inset(-32px 0px 0px 0px)' }}
          className="group relative flex h-[52px] w-9 cursor-pointer items-end justify-center focus:outline-none"
        >
          <svg
            width="26"
            height="72"
            viewBox="0 0 26 72"
            fill="none"
            className={`transition-transform duration-200 ease-out ${
              activeTool === 'eraser'
                ? 'translate-y-[2px]'
                : 'translate-y-[20px] group-hover:translate-y-[14px]'
            }`}
          >
            <defs>
              <linearGradient id="sedge-eraser-top" x1="3" y1="0" x2="23" y2="0" gradientUnits="userSpaceOnUse">
                <stop offset="0%" stopColor="#D98982" />
                <stop offset="32%" stopColor="#F2B5AF" />
                <stop offset="68%" stopColor="#E8A19B" />
                <stop offset="100%" stopColor="#CF7E77" />
              </linearGradient>
              <linearGradient id="sedge-eraser-sleeve" x1="3" y1="0" x2="23" y2="0" gradientUnits="userSpaceOnUse">
                <stop offset="0%" stopColor="#E2E8F0" />
                <stop offset="30%" stopColor="#FFFFFF" />
                <stop offset="70%" stopColor="#F1F5F9" />
                <stop offset="100%" stopColor="#CBD5E1" />
              </linearGradient>
            </defs>
            {/* 粉色橡皮头 */}
            <path
              d="M4 17C4 14.2 6.2 12 9 12H17C19.8 12 22 14.2 22 17V32H4V17Z"
              fill="url(#sedge-eraser-top)"
            />
            {/* 白色套筒 */}
            <rect
              x="4"
              y="32"
              width="18"
              height="40"
              fill="url(#sedge-eraser-sleeve)"
              stroke="#CBD5E1"
              strokeWidth="0.8"
            />
            {/* 套筒压线 */}
            <line x1="4" y1="48" x2="22" y2="48" stroke="#CBD5E1" strokeWidth="0.9" />
          </svg>
        </button>
      </div>

      {/* 竖向分割线 */}
      <div className="mx-1 h-6 w-px shrink-0 bg-[var(--border-subtle)]" />

      {/* 笔触粗细二级菜单（悬浮或点击向上展开） */}
      <div
        className={`relative ${isEraser ? 'pointer-events-none opacity-40' : ''}`}
        onMouseEnter={() => !isEraser && openMenuByHover('width')}
        onMouseLeave={scheduleClose}
      >
        <button
          type="button"
          title={`笔触粗细 (${penWidth}px)`}
          disabled={isEraser}
          onClick={() => {
            cancelClose();
            setOpenMenu((prev) => (prev === 'width' ? null : 'width'));
          }}
          className={getTriggerBtnCls(openMenu === 'width')}
        >
          <svg width="18" height="18" viewBox="0 0 18 18" fill="none" className="text-[var(--fg-primary)]">
            <rect x="2" y="3" width="14" height="1.6" rx="0.8" fill="currentColor" />
            <rect x="2" y="7.2" width="14" height="2.8" rx="1.2" fill="currentColor" />
            <rect x="2" y="12" width="14" height="4" rx="1.4" fill="currentColor" />
          </svg>
          {renderChevron(openMenu === 'width')}
        </button>
        {openMenu === 'width' && (() => {
          const MIN_WIDTH = 1;
          const MAX_WIDTH = 24;
          const clampedWidth = Math.max(MIN_WIDTH, Math.min(MAX_WIDTH, Math.round(penWidth)));
          const ratio = (clampedWidth - MIN_WIDTH) / (MAX_WIDTH - MIN_WIDTH);
          const percent = `${(ratio * 100).toFixed(2)}%`;
          return (
            <div className="absolute bottom-full left-1/2 z-40 mb-3 w-[216px] -translate-x-1/2 rounded-xl border border-[var(--border-default)] bg-[var(--bg-elevated)] px-4 py-3.5 shadow-[var(--shadow-lg)]">
              <div className="mb-3 flex items-center justify-between text-[length:var(--text-sm)]">
                <span className="text-[var(--fg-secondary)]">粗细</span>
                <span className="font-medium tabular-nums text-[var(--fg-primary)]">
                  {clampedWidth}px
                </span>
              </div>
              <div className="relative flex h-5 items-center">
                {/* 轨道底条 */}
                <div className="h-1 w-full overflow-hidden rounded-full bg-[var(--border-subtle)]">
                  <div
                    className="h-full rounded-full bg-[var(--accent)]"
                    style={{ width: percent }}
                  />
                </div>
                {/* 白色圆形滑块手柄 */}
                <span
                  className="pointer-events-none absolute top-1/2 h-4 w-4 -translate-x-1/2 -translate-y-1/2 rounded-full border border-[var(--border-default)] bg-white shadow-sm"
                  style={{ left: percent }}
                />
                {/* 透明原生范围输入，支持平滑拖拽与键盘微调 */}
                <input
                  type="range"
                  aria-label="笔触粗细"
                  min={MIN_WIDTH}
                  max={MAX_WIDTH}
                  step={1}
                  value={clampedWidth}
                  onPointerDown={() => {
                    isDraggingSliderRef.current = true;
                    cancelClose();
                  }}
                  onChange={(e) => onChangeWidth(Number(e.target.value))}
                  className="absolute inset-0 h-full w-full cursor-pointer opacity-0"
                />
              </div>
            </div>
          );
        })()}
      </div>

      {/* 笔触颜色二级菜单（悬浮或点击向上展开） */}
      <div
        className={`relative ${isEraser ? 'pointer-events-none opacity-40' : ''}`}
        onMouseEnter={() => !isEraser && openMenuByHover('color')}
        onMouseLeave={scheduleClose}
      >
        <button
          type="button"
          title="笔触颜色"
          disabled={isEraser}
          onClick={() => {
            cancelClose();
            setOpenMenu((prev) => (prev === 'color' ? null : 'color'));
          }}
          className={getTriggerBtnCls(openMenu === 'color')}
        >
          <span
            className={`h-5 w-5 rounded-full border ${
              isDark && displayCurrentColor === '#F1F5F9' ? 'border-white/30' : 'border-black/15'
            }`}
            style={{ backgroundColor: displayCurrentColor }}
          />
          {renderChevron(openMenu === 'color')}
        </button>
        {openMenu === 'color' && (
          <div className="absolute bottom-full left-1/2 z-40 mb-3 -translate-x-1/2 rounded-xl border border-[var(--border-default)] bg-[var(--bg-elevated)] p-2 shadow-[var(--shadow-lg)]">
            <div className="flex items-center gap-2">
              {colorPresets.map((preset) => {
                const isDefaultPreset =
                  activeTool !== 'highlighter' && preset.stroke === '#1E293B';
                const swatchColor =
                  activeTool === 'highlighter'
                    ? preset.stroke
                    : resolveAdaptiveCanvasColor(preset.stroke, isDark);
                const isActive =
                  currentColor === preset.stroke ||
                  (isDefaultPreset && isAdaptiveDefaultColor(currentColor));
                return (
                  <button
                    key={preset.stroke}
                    type="button"
                    title={
                      isDefaultPreset
                        ? isDark
                          ? '亮白'
                          : '墨黑'
                        : preset.name
                    }
                    onClick={() => {
                      onChangeColor(preset.stroke);
                      setOpenMenu(null);
                    }}
                    className={`h-6 w-6 rounded-full border transition-transform hover:scale-110 cursor-pointer ${
                      isActive
                        ? 'ring-2 ring-[var(--selection-accent)] ring-offset-1 ring-offset-[var(--bg-elevated)] border-transparent'
                        : isDark && swatchColor === '#F1F5F9'
                          ? 'border-white/30'
                          : 'border-black/15'
                    }`}
                    style={{ backgroundColor: swatchColor }}
                  />
                );
              })}
            </div>
          </div>
        )}
      </div>

      {/* 关闭退出画笔模式 */}
      <button
        type="button"
        title="退出画笔模式 (V / Esc)"
        aria-label="退出画笔模式"
        onClick={onClose}
        className="ml-0.5 flex h-8 w-8 items-center justify-center rounded-full text-[var(--fg-secondary)] transition-colors hover:bg-[var(--bg-hover)] hover:text-[var(--fg-primary)] cursor-pointer"
      >
        <X className="h-4 w-4" />
      </button>
    </div>
  );
};
