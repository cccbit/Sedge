import React, { useEffect, useRef } from 'react';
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
  ArrowLeftRight,
  ArrowRight,
  ArrowUp,
  ArrowDown,
  Bold,
  BringToFront,
  Circle,
  Clipboard,
  Copy,
  CopyPlus,
  Database,
  Diamond,
  FilePlus2,
  Grid3x3,
  Group as GroupIcon,
  Lock,
  Maximize2,
  Minus,
  Pill,
  RectangleHorizontal,
  SendToBack,
  Square,
  Trash2,
  Triangle,
  Ungroup,
  Unlock,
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
} from './model';
import type {
  CanvasConnectorElement,
  CanvasElement,
  CanvasPathElement,
  CanvasShapeElement,
  CanvasShapeVariant,
  CanvasStickyElement,
  CanvasTextElement,
  ConnectorRouting,
} from './types';

export interface CanvasSelectionBarProps {
  readonly selectedElements: CanvasElement[];
  readonly onUpdateElements: (patch: Partial<CanvasElement>) => void;
  readonly onAlign: (dir: AlignDirection) => void;
  readonly onDistribute: (axis: DistributeAxis) => void;
  readonly onReorderZ: (dir: 'front' | 'back' | 'forward' | 'backward') => void;
  readonly onToggleLock: () => void;
  readonly onDuplicate: () => void;
  readonly onGroup: () => void;
  readonly onUngroup: () => void;
  readonly onDelete: () => void;
  readonly onConvertToDoc?: () => void;
}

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

const iconBtnCls =
  'flex h-7 w-7 items-center justify-center rounded-lg text-[var(--fg-secondary)] transition-colors hover:bg-[var(--bg-hover)] hover:text-[var(--fg-primary)] cursor-pointer';
const activeIconBtnCls =
  'flex h-7 w-7 items-center justify-center rounded-lg bg-[var(--accent-soft)] text-[var(--accent)] transition-colors cursor-pointer';
const selectCls =
  'h-7 rounded-lg border border-[var(--border-subtle)] bg-[var(--bg-surface)] px-1.5 text-[length:var(--text-xs)] text-[var(--fg-primary)] outline-none cursor-pointer';

export const CanvasSelectionBar: React.FC<CanvasSelectionBarProps> = ({
  selectedElements,
  onUpdateElements,
  onAlign,
  onDistribute,
  onReorderZ,
  onToggleLock,
  onDuplicate,
  onGroup,
  onUngroup,
  onDelete,
  onConvertToDoc,
}) => {
  if (selectedElements.length === 0) return null;

  const isMulti = selectedElements.length >= 2;
  const single = selectedElements.length === 1 ? selectedElements[0]! : null;
  const allLocked = selectedElements.every((el) => Boolean(el.locked));
  const hasGroup = selectedElements.some((el) => Boolean(el.groupId));
  const movableCount = selectedElements.filter(
    (el) => !el.locked && el.type !== 'connector'
  ).length;

  return (
    <div
      onMouseDown={(e) => e.stopPropagation()}
      className="absolute top-3 left-1/2 z-20 flex max-w-[calc(100%-160px)] -translate-x-1/2 flex-wrap items-center gap-1 rounded-xl border border-[var(--border-default)] bg-[var(--bg-elevated)] p-1.5 font-[family-name:var(--font-ui)] text-[length:var(--text-xs)] text-[var(--fg-primary)] shadow-[var(--shadow-lg)]"
    >
      {/* 锁定态只显示解锁按钮，防止误编辑 */}
      {allLocked ? (
        <button
          type="button"
          onClick={onToggleLock}
          title="解锁元素"
          className="flex h-7 items-center gap-1.5 rounded-lg px-2 text-[length:var(--text-xs)] font-medium text-[var(--fg-primary)] hover:bg-[var(--bg-hover)] cursor-pointer"
        >
          <Unlock className="h-4 w-4 text-[var(--sidebar-icon)]" />
          <span>已锁定 · 点击解锁</span>
        </button>
      ) : (
        <>
          {/* 单选专属样式区 */}
          {single?.type === 'text' && (() => {
            const el = single as CanvasTextElement;
            return (
              <>
                <div className="flex items-center gap-1">
                  {TEXT_COLOR_PRESETS.map((p) => (
                    <button
                      key={p.color}
                      type="button"
                      title={p.name}
                      onClick={() => onUpdateElements({ color: p.color })}
                      className={`h-4 w-4 rounded-full border transition-transform hover:scale-110 cursor-pointer ${
                        el.color === p.color
                          ? 'ring-2 ring-[var(--selection-accent)] ring-offset-1 ring-offset-[var(--bg-elevated)]'
                          : 'border-black/15'
                      }`}
                      style={{ backgroundColor: p.color }}
                    />
                  ))}
                </div>
                <div className="mx-1 h-4 w-px bg-[var(--border-subtle)]" />
                <select
                  aria-label="字号"
                  title="字号"
                  value={el.fontSize}
                  onChange={(e) => onUpdateElements({ fontSize: Number(e.target.value) })}
                  className={selectCls}
                >
                  {FONT_SIZE_PRESETS.map((sz) => (
                    <option key={sz} value={sz}>
                      {sz}px
                    </option>
                  ))}
                </select>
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
                {(
                  [
                    { id: 'left', icon: AlignLeft, label: '左对齐' },
                    { id: 'center', icon: AlignCenter, label: '居中对齐' },
                    { id: 'right', icon: AlignRight, label: '右对齐' },
                  ] as const
                ).map((a) => {
                  const Icon = a.icon;
                  return (
                    <button
                      key={a.id}
                      type="button"
                      title={a.label}
                      onClick={() => onUpdateElements({ align: a.id })}
                      className={el.align === a.id ? activeIconBtnCls : iconBtnCls}
                    >
                      <Icon className="h-4 w-4" />
                    </button>
                  );
                })}
              </>
            );
          })()}

          {single?.type === 'sticky' && (() => {
            const el = single as CanvasStickyElement;
            return (
              <>
                <div className="flex items-center gap-1">
                  {STICKY_PRESETS.map((p) => (
                    <button
                      key={p.fill}
                      type="button"
                      title={p.name}
                      onClick={() => onUpdateElements({ fill: p.fill, color: p.color })}
                      className={`h-4 w-4 rounded-full border transition-transform hover:scale-110 cursor-pointer ${
                        el.fill === p.fill
                          ? 'ring-2 ring-[var(--selection-accent)] ring-offset-1 ring-offset-[var(--bg-elevated)]'
                          : 'border-black/15'
                      }`}
                      style={{ backgroundColor: p.fill }}
                    />
                  ))}
                </div>
                <div className="mx-1 h-4 w-px bg-[var(--border-subtle)]" />
                <select
                  aria-label="字号"
                  title="字号"
                  value={el.fontSize}
                  onChange={(e) => onUpdateElements({ fontSize: Number(e.target.value) })}
                  className={selectCls}
                >
                  {FONT_SIZE_PRESETS.map((sz) => (
                    <option key={sz} value={sz}>
                      {sz}px
                    </option>
                  ))}
                </select>
              </>
            );
          })()}

          {single?.type === 'shape' && (() => {
            const el = single as CanvasShapeElement;
            const isDashed = Array.isArray(el.dash) && el.dash.length > 0;
            return (
              <>
                <div className="flex items-center gap-0.5">
                  {SHAPE_VARIANT_ITEMS.map((v) => {
                    const Icon = v.icon;
                    return (
                      <button
                        key={v.id}
                        type="button"
                        title={v.label}
                        onClick={() => onUpdateElements({ shape: v.id })}
                        className={el.shape === v.id ? activeIconBtnCls : iconBtnCls}
                      >
                        <Icon
                          className={`h-4 w-4 ${v.id === 'parallelogram' ? '-skew-x-12' : ''}`}
                        />
                      </button>
                    );
                  })}
                </div>
                <div className="mx-1 h-4 w-px bg-[var(--border-subtle)]" />
                <div className="flex items-center gap-1">
                  {SHAPE_PRESETS.map((p) => (
                    <button
                      key={p.name}
                      type="button"
                      title={p.name}
                      onClick={() => onUpdateElements({ fill: p.fill, stroke: p.stroke })}
                      className={`h-4 w-4 rounded-[4px] border transition-transform hover:scale-110 cursor-pointer ${
                        el.fill === p.fill
                          ? 'ring-2 ring-[var(--selection-accent)] ring-offset-1 ring-offset-[var(--bg-elevated)]'
                          : ''
                      }`}
                      style={{
                        backgroundColor: p.fill === 'transparent' ? 'transparent' : p.fill,
                        borderColor: p.stroke,
                        backgroundImage:
                          p.fill === 'transparent'
                            ? 'linear-gradient(135deg, transparent 45%, #ef4444 45%, #ef4444 55%, transparent 55%)'
                            : undefined,
                      }}
                    />
                  ))}
                </div>
                <div className="mx-1 h-4 w-px bg-[var(--border-subtle)]" />
                <select
                  aria-label="边框粗细"
                  title="边框粗细"
                  value={el.strokeWidth}
                  onChange={(e) => onUpdateElements({ strokeWidth: Number(e.target.value) })}
                  className={selectCls}
                >
                  {[1, 1.5, 2.5, 4].map((w) => (
                    <option key={w} value={w}>
                      {w}px
                    </option>
                  ))}
                </select>
                <button
                  type="button"
                  title={isDashed ? '切换为实线边框' : '切换为虚线边框'}
                  onClick={() => onUpdateElements({ dash: isDashed ? undefined : [6, 4] })}
                  className={isDashed ? activeIconBtnCls : iconBtnCls}
                >
                  <Minus className="h-4 w-4 stroke-dashed" />
                </button>
                <select
                  aria-label="字号"
                  title="字号"
                  value={el.fontSize}
                  onChange={(e) => onUpdateElements({ fontSize: Number(e.target.value) })}
                  className={selectCls}
                >
                  {FONT_SIZE_PRESETS.map((sz) => (
                    <option key={sz} value={sz}>
                      {sz}px
                    </option>
                  ))}
                </select>
              </>
            );
          })()}

          {single?.type === 'connector' && (() => {
            const el = single as CanvasConnectorElement;
            const isDashed = Array.isArray(el.dash) && el.dash.length > 0;
            const arrowMode =
              el.startArrow === 'arrow' && el.endArrow === 'arrow'
                ? 'both'
                : el.endArrow === 'arrow'
                  ? 'end'
                  : 'none';
            return (
              <>
                <div className="flex items-center gap-0.5">
                  {(['orthogonal', 'curve', 'straight'] as ConnectorRouting[]).map((r) => (
                    <button
                      key={r}
                      type="button"
                      onClick={() => onUpdateElements({ routing: r })}
                      className={`h-7 rounded-lg px-2 text-[length:var(--text-xs)] transition-colors cursor-pointer ${
                        el.routing === r
                          ? 'bg-[var(--accent-soft)] text-[var(--accent)] font-medium'
                          : 'text-[var(--fg-secondary)] hover:bg-[var(--bg-hover)] hover:text-[var(--fg-primary)]'
                      }`}
                    >
                      {r === 'orthogonal' ? '折线' : r === 'curve' ? '曲线' : '直线'}
                    </button>
                  ))}
                </div>
                <div className="mx-1 h-4 w-px bg-[var(--border-subtle)]" />
                <div className="flex items-center gap-1">
                  {CONNECTOR_STROKE_PRESETS.map((p) => (
                    <button
                      key={p.stroke}
                      type="button"
                      title={p.name}
                      onClick={() => onUpdateElements({ stroke: p.stroke })}
                      className={`h-4 w-4 rounded-full border border-black/15 transition-transform hover:scale-110 cursor-pointer ${
                        el.stroke === p.stroke
                          ? 'ring-2 ring-[var(--selection-accent)] ring-offset-1 ring-offset-[var(--bg-elevated)]'
                          : ''
                      }`}
                      style={{ backgroundColor: p.stroke }}
                    />
                  ))}
                </div>
                <div className="mx-1 h-4 w-px bg-[var(--border-subtle)]" />
                <select
                  aria-label="线宽"
                  title="线宽"
                  value={el.strokeWidth}
                  onChange={(e) => onUpdateElements({ strokeWidth: Number(e.target.value) })}
                  className={selectCls}
                >
                  {[1.5, 2, 3, 4].map((w) => (
                    <option key={w} value={w}>
                      {w}px
                    </option>
                  ))}
                </select>
                <button
                  type="button"
                  title={isDashed ? '切换为实线' : '切换为虚线'}
                  onClick={() => onUpdateElements({ dash: isDashed ? undefined : [6, 4] })}
                  className={isDashed ? activeIconBtnCls : iconBtnCls}
                >
                  <Minus className="h-4 w-4" />
                </button>
                <div className="flex items-center gap-0.5">
                  <button
                    type="button"
                    title="无箭头"
                    onClick={() => onUpdateElements({ startArrow: 'none', endArrow: 'none' })}
                    className={arrowMode === 'none' ? activeIconBtnCls : iconBtnCls}
                  >
                    <Minus className="h-4 w-4" />
                  </button>
                  <button
                    type="button"
                    title="单向箭头"
                    onClick={() => onUpdateElements({ startArrow: 'none', endArrow: 'arrow' })}
                    className={arrowMode === 'end' ? activeIconBtnCls : iconBtnCls}
                  >
                    <ArrowRight className="h-4 w-4" />
                  </button>
                  <button
                    type="button"
                    title="双向箭头"
                    onClick={() => onUpdateElements({ startArrow: 'arrow', endArrow: 'arrow' })}
                    className={arrowMode === 'both' ? activeIconBtnCls : iconBtnCls}
                  >
                    <ArrowLeftRight className="h-4 w-4" />
                  </button>
                </div>
              </>
            );
          })()}

          {single?.type === 'section' && (
            <div className="flex items-center gap-1">
              {SECTION_PRESETS.map((p) => (
                <button
                  key={p.name}
                  type="button"
                  title={p.name}
                  onClick={() => onUpdateElements({ fill: p.fill, stroke: p.stroke })}
                  className={`h-4 w-4 rounded-[4px] border transition-transform hover:scale-110 cursor-pointer ${
                    single.fill === p.fill
                      ? 'ring-2 ring-[var(--selection-accent)] ring-offset-1 ring-offset-[var(--bg-elevated)]'
                      : ''
                  }`}
                  style={{ backgroundColor: p.fill, borderColor: p.stroke }}
                />
              ))}
            </div>
          )}

          {single?.type === 'path' && (() => {
            const el = single as CanvasPathElement;
            const palette = el.mode === 'highlighter' ? HIGHLIGHTER_COLOR_PRESETS : PEN_COLOR_PRESETS;
            return (
              <>
                <div className="flex items-center gap-1">
                  {palette.map((p) => (
                    <button
                      key={p.stroke}
                      type="button"
                      title={p.name}
                      onClick={() => onUpdateElements({ stroke: p.stroke })}
                      className={`h-4 w-4 rounded-full border border-black/15 transition-transform hover:scale-110 cursor-pointer ${
                        el.stroke === p.stroke
                          ? 'ring-2 ring-[var(--selection-accent)] ring-offset-1 ring-offset-[var(--bg-elevated)]'
                          : ''
                      }`}
                      style={{ backgroundColor: p.stroke, opacity: el.mode === 'highlighter' ? 0.7 : 1 }}
                    />
                  ))}
                </div>
                <div className="mx-1 h-4 w-px bg-[var(--border-subtle)]" />
                <select
                  aria-label="笔触粗细"
                  title="笔触粗细"
                  value={el.strokeWidth}
                  onChange={(e) => onUpdateElements({ strokeWidth: Number(e.target.value) })}
                  className={selectCls}
                >
                  {PEN_WIDTH_PRESETS.map((w) => (
                    <option key={w} value={w}>
                      {w}px
                    </option>
                  ))}
                </select>
              </>
            );
          })()}

          {/* 多选对齐与分布区 */}
          {isMulti && movableCount >= 2 && (
            <>
              <span className="px-1.5 text-[length:var(--text-xs)] font-medium text-[var(--fg-muted)]">
                已选 {selectedElements.length} 项
              </span>
              <div className="mx-0.5 h-4 w-px bg-[var(--border-subtle)]" />
              <div className="flex items-center gap-0.5">
                <button type="button" title="左对齐" onClick={() => onAlign('left')} className={iconBtnCls}>
                  <AlignStartVertical className="h-4 w-4" />
                </button>
                <button type="button" title="水平居中对齐" onClick={() => onAlign('center-x')} className={iconBtnCls}>
                  <AlignCenterVertical className="h-4 w-4" />
                </button>
                <button type="button" title="右对齐" onClick={() => onAlign('right')} className={iconBtnCls}>
                  <AlignEndVertical className="h-4 w-4" />
                </button>
                <button type="button" title="顶对齐" onClick={() => onAlign('top')} className={iconBtnCls}>
                  <AlignStartHorizontal className="h-4 w-4" />
                </button>
                <button type="button" title="垂直居中对齐" onClick={() => onAlign('center-y')} className={iconBtnCls}>
                  <AlignCenterHorizontal className="h-4 w-4" />
                </button>
                <button type="button" title="底对齐" onClick={() => onAlign('bottom')} className={iconBtnCls}>
                  <AlignEndHorizontal className="h-4 w-4" />
                </button>
              </div>
              {movableCount >= 3 && (
                <>
                  <div className="mx-0.5 h-4 w-px bg-[var(--border-subtle)]" />
                  <button
                    type="button"
                    title="水平等距分布"
                    onClick={() => onDistribute('horizontal')}
                    className={iconBtnCls}
                  >
                    <AlignHorizontalDistributeCenter className="h-4 w-4" />
                  </button>
                  <button
                    type="button"
                    title="垂直等距分布"
                    onClick={() => onDistribute('vertical')}
                    className={iconBtnCls}
                  >
                    <AlignVerticalDistributeCenter className="h-4 w-4" />
                  </button>
                </>
              )}
            </>
          )}

          {/* 通用操作区 */}
          <div className="mx-1 h-4 w-px bg-[var(--border-subtle)]" />
          {onConvertToDoc && single && (single.type === 'sticky' || single.type === 'text') && (
            <button
              type="button"
              onClick={onConvertToDoc}
              title="转为工作空间文档并关联"
              className={iconBtnCls}
            >
              <FilePlus2 className="h-4 w-4" />
            </button>
          )}
          {isMulti && (
            <button type="button" onClick={onGroup} title="成组" className={iconBtnCls}>
              <GroupIcon className="h-4 w-4" />
            </button>
          )}
          {hasGroup && (
            <button type="button" onClick={onUngroup} title="解组" className={iconBtnCls}>
              <Ungroup className="h-4 w-4" />
            </button>
          )}
          <button type="button" onClick={onDuplicate} title="创建副本 (Ctrl+D)" className={iconBtnCls}>
            <CopyPlus className="h-4 w-4" />
          </button>
          <button type="button" onClick={() => onReorderZ('front')} title="置于顶层" className={iconBtnCls}>
            <BringToFront className="h-4 w-4" />
          </button>
          <button type="button" onClick={() => onReorderZ('back')} title="置于底层" className={iconBtnCls}>
            <SendToBack className="h-4 w-4" />
          </button>
          <button type="button" onClick={onToggleLock} title="锁定" className={iconBtnCls}>
            <Lock className="h-4 w-4" />
          </button>
          <button
            type="button"
            onClick={onDelete}
            title="删除 (Delete)"
            aria-label="删除"
            className="flex h-7 w-7 items-center justify-center rounded-lg text-[var(--danger)] transition-colors hover:bg-[var(--danger-soft)] cursor-pointer"
          >
            <Trash2 className="h-4 w-4" />
          </button>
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
