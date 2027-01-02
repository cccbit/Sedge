import React, { useEffect, useLayoutEffect, useRef, useState } from 'react';
import {
  EdgeLabelRenderer,
  useReactFlow,
  type Edge,
  type EdgeProps,
  type Node,
  type NodeProps,
} from '@xyflow/react';
import { Trash2 } from 'lucide-react';
import { useTranslation } from '@sedge/i18n';
import type { LayoutedBoundary, LayoutedSummary } from '../layout';
import type {
  MindmapEdgeStyle,
  MindmapLineDash,
  MindmapLineMarker,
  MindmapRelation,
  MindmapRelationLabelOrientation,
  MindmapRelationMarker,
  MindmapRelationPointOffset,
  MindmapSummaryStyle,
} from '../types';

/**
 * 外框（Boundary）背景层节点
 */
export interface BoundaryNodeData extends Record<string, unknown> {
  boundary: LayoutedBoundary;
  readOnly: boolean;
  onDeleteBoundary: (boundaryId: string) => void;
}

export const MindmapBoundaryNode: React.FC<NodeProps<Node<BoundaryNodeData>>> = React.memo(
  ({ data }) => {
    const { t } = useTranslation('mindmap');
    const { boundary, readOnly, onDeleteBoundary } = data;
    return (
      <div
        style={{
          width: `${boundary.width}px`,
          height: `${boundary.height}px`,
          borderColor: boundary.color,
          backgroundColor: `${boundary.color}12`,
        }}
        className="group pointer-events-none relative rounded-2xl border-2 border-dashed"
      >
        <div
          style={{ backgroundColor: boundary.color }}
          className="pointer-events-auto absolute -top-3 left-3 inline-flex max-w-[200px] items-center gap-1 rounded-full px-2 py-0.5 text-[11px] font-medium text-white"
        >
          <span className="truncate">{boundary.label || t('defaults.boundaryLabel')}</span>
          {!readOnly && (
            <button
              type="button"
              onClick={(e) => {
                e.stopPropagation();
                onDeleteBoundary(boundary.id);
              }}
              title={t('overlays.removeBoundary')}
              className="ml-0.5 shrink-0 rounded-full p-0.5 opacity-80 hover:bg-black/20 hover:opacity-100"
            >
              <Trash2 className="h-2.5 w-2.5" />
            </button>
          )}
        </div>
      </div>
    );
  }
);
MindmapBoundaryNode.displayName = 'MindmapBoundaryNode';

/**
 * 概要（Summary）大括号与可编辑文本节点
 */
export interface SummaryNodeData extends Record<string, unknown> {
  summary: LayoutedSummary;
  summaryStyle?: MindmapSummaryStyle;
  isSelected?: boolean;
  isEditing?: boolean;
  editingDraft?: string;
  isDark: boolean;
  readOnly: boolean;
  onSelectSummary: (summaryId: string) => void;
  onStartEdit: (summaryId: string) => void;
  onUpdateSummary: (summaryId: string, text: string) => void;
  onDeleteSummary: (summaryId: string) => void;
}

export const MindmapSummaryNode: React.FC<NodeProps<Node<SummaryNodeData>>> = React.memo(
  ({ data }) => {
    const { t } = useTranslation('mindmap');
    const {
      summary,
      summaryStyle,
      isSelected = false,
      isEditing = false,
      editingDraft,
      isDark,
      readOnly,
      onSelectSummary,
      onStartEdit,
    } = data;

    const w = summary.braceWidth;
    const h = summary.braceHeight;

    let pathD = '';
    if (summary.side === 'right') {
      const midY = h / 2;
      pathD = `M 0 2 C ${w * 0.7} 2, ${w * 0.35} ${midY}, ${w} ${midY} C ${w * 0.35} ${midY}, ${w * 0.7} ${h - 2}, 0 ${h - 2}`;
    } else if (summary.side === 'left') {
      const midY = h / 2;
      pathD = `M ${w} 2 C ${w * 0.3} 2, ${w * 0.65} ${midY}, 0 ${midY} C ${w * 0.65} ${midY}, ${w * 0.3} ${h - 2}, ${w} ${h - 2}`;
    } else {
      const midX = w / 2;
      pathD = `M 2 0 C 2 ${h * 0.7}, ${midX} ${h * 0.35}, ${midX} ${h} C ${midX} ${h * 0.35}, ${w - 2} ${h * 0.7}, ${w - 2} 0`;
    }

    const bracketColor = summaryStyle?.bracketColor ?? summary.branchColor;
    const bracketDash = getDashArray(summaryStyle?.bracketDash);
    const bracketMarker = summaryStyle?.bracketMarker ?? 'none';
    const bracketMarkerId = `mm-sum-marker-${summary.id}`;

    const shape = summaryStyle?.shape ?? 'rounded';
    const borderStyle = summaryStyle?.borderStyle ?? 'solid';
    const isUnderline = shape === 'underline';
    const resolvedBorderColor = summaryStyle?.borderColor ?? summary.branchColor;
    const resolvedFill =
      summaryStyle?.fillColor === 'transparent'
        ? 'transparent'
        : (summaryStyle?.fillColor ?? (isUnderline ? 'transparent' : isDark ? '#1E293B' : '#FFFFFF'));
    const resolvedTextColor = summaryStyle?.textColor ?? undefined;

    const shapeRadiusClass =
      shape === 'pill'
        ? 'rounded-full'
        : shape === 'rectangle' || isUnderline
          ? 'rounded-none'
          : 'rounded-lg';

    const labelOffsetStyle: React.CSSProperties =
      summary.side === 'right'
        ? { left: `${w + 8}px`, top: `${Math.max(0, h / 2 - 15)}px` }
        : summary.side === 'left'
          ? { right: `${w + 8}px`, top: `${Math.max(0, h / 2 - 15)}px` }
          : { left: `${Math.max(0, w / 2 - 48)}px`, top: `${h + 6}px` };

    return (
      <div
        style={{ width: `${w}px`, height: `${h}px` }}
        className="pointer-events-none relative"
      >
        <svg width={w} height={h} className="overflow-visible">
          {bracketMarker !== 'none' && (
            <defs>
              <marker
                id={bracketMarkerId}
                markerWidth="8"
                markerHeight="8"
                refX="4"
                refY="4"
                orient="auto-start-reverse"
                markerUnits="strokeWidth"
              >
                {bracketMarker === 'arrow' ? (
                  <path d="M 1 1.5 L 7 4 L 1 6.5 L 2.5 4 Z" fill={bracketColor} />
                ) : (
                  <circle cx="4" cy="4" r="2.2" fill={bracketColor} />
                )}
              </marker>
            </defs>
          )}
          {/* 括号宽热区：点击括号本身也可直接选中概要 */}
          <path
            d={pathD}
            fill="none"
            stroke="transparent"
            strokeWidth={14}
            className="nodrag nopan pointer-events-auto cursor-pointer"
            onClick={(e) => {
              e.stopPropagation();
              onSelectSummary(summary.id);
            }}
          />
          {isSelected && (
            <path
              d={pathD}
              fill="none"
              stroke="#6366F1"
              strokeOpacity={0.28}
              strokeWidth={6}
              strokeLinecap="round"
              className="pointer-events-none"
            />
          )}
          <path
            d={pathD}
            fill="none"
            stroke={bracketColor}
            strokeWidth={2}
            strokeDasharray={bracketDash}
            strokeLinecap="round"
            markerStart={bracketMarker !== 'none' ? `url(#${bracketMarkerId})` : undefined}
            markerEnd={bracketMarker !== 'none' ? `url(#${bracketMarkerId})` : undefined}
            className="pointer-events-none"
          />
        </svg>

        <div
          style={{
            ...labelOffsetStyle,
            borderColor: borderStyle === 'none' && !isUnderline ? 'transparent' : resolvedBorderColor,
            borderStyle: isUnderline
              ? 'solid'
              : borderStyle === 'none'
                ? 'solid'
                : borderStyle,
            backgroundColor: resolvedFill,
            color: resolvedTextColor,
            ...(isUnderline
              ? {
                  borderTopWidth: 0,
                  borderLeftWidth: 0,
                  borderRightWidth: 0,
                  borderBottomWidth: 2,
                }
              : {}),
          }}
          onClick={(e) => {
            e.stopPropagation();
            onSelectSummary(summary.id);
          }}
          onDoubleClick={(e) => {
            e.stopPropagation();
            if (!readOnly) {
              onStartEdit(summary.id);
            }
          }}
          className={`nodrag nopan group pointer-events-auto absolute flex w-max min-w-[48px] max-w-[240px] items-center justify-center ${shapeRadiusClass} ${
            isUnderline ? 'border-b-2 px-2 py-1' : 'border px-2.5 py-1'
          } text-xs font-medium text-[var(--fg-primary)] cursor-pointer transition-[box-shadow,background-color] ${
            isSelected ? 'ring-2 ring-blue-500/45' : ''
          }`}
        >
          <div className="min-w-0 text-center" data-summary-text-box={summary.id}>
            {isEditing ? (
              <div
                aria-hidden="true"
                className={`invisible whitespace-pre-wrap break-words leading-snug ${
                  summaryStyle?.bold ? 'font-bold' : 'font-medium'
                } ${summaryStyle?.italic ? 'italic' : ''}`}
              >
                {editingDraft ? `${editingDraft}\u200b` : t('node.inputPlaceholder')}
              </div>
            ) : !summary.text ? (
              <span className="block text-center font-normal leading-snug text-[var(--fg-muted)]/60">
                {t('node.inputPlaceholder')}
              </span>
            ) : (
              <span
                style={
                  summaryStyle?.highlightColor
                    ? { backgroundColor: summaryStyle.highlightColor }
                    : undefined
                }
                className={`block truncate text-center leading-snug ${
                  summaryStyle?.highlightColor ? 'rounded px-1' : ''
                } ${summaryStyle?.bold ? 'font-bold' : 'font-medium'} ${
                  summaryStyle?.italic ? 'italic' : ''
                } ${summaryStyle?.underline ? 'underline' : ''} ${
                  summaryStyle?.strikethrough ? 'line-through' : ''
                }`}
              >
                {summary.text}
              </span>
            )}
          </div>
        </div>
      </div>
    );
  }
);
MindmapSummaryNode.displayName = 'MindmapSummaryNode';

export interface TreeEdgeData extends Record<string, unknown> {
  sharp?: boolean;
  lineDash?: MindmapLineDash;
  startMarker?: MindmapLineMarker;
  endMarker?: MindmapLineMarker;
}

export interface BranchEdgeData extends Record<string, unknown> {
  edgeStyle: MindmapEdgeStyle;
  side: 'right' | 'left' | 'down';
  lineDash?: MindmapLineDash;
  startMarker?: MindmapLineMarker;
  endMarker?: MindmapLineMarker;
}

function getDashArray(dash?: MindmapLineDash): string | undefined {
  if (dash === 'dashed') return '6 5';
  if (dash === 'dotted') return '2 4';
  return undefined;
}

function renderBranchMarkers(
  id: string,
  color: string,
  startMarker?: MindmapLineMarker,
  endMarker?: MindmapLineMarker
) {
  const startId = startMarker && startMarker !== 'none' ? `mm-br-s-${id}` : undefined;
  const endId = endMarker && endMarker !== 'none' ? `mm-br-e-${id}` : undefined;
  if (!startId && !endId) return { defs: null, markerStart: undefined, markerEnd: undefined };
  return {
    markerStart: startId ? `url(#${startId})` : undefined,
    markerEnd: endId ? `url(#${endId})` : undefined,
    defs: (
      <defs>
        {startId && (
          <marker
            id={startId}
            markerWidth="9"
            markerHeight="9"
            refX="4.5"
            refY="4.5"
            orient="auto-start-reverse"
            markerUnits="strokeWidth"
          >
            {startMarker === 'arrow' ? (
              <path d="M 1 1.5 L 8 4.5 L 1 7.5 L 2.5 4.5 Z" fill={color} />
            ) : (
              <circle cx="4.5" cy="4.5" r="2.2" fill={color} />
            )}
          </marker>
        )}
        {endId && (
          <marker
            id={endId}
            markerWidth="9"
            markerHeight="9"
            refX="7"
            refY="4.5"
            orient="auto"
            markerUnits="strokeWidth"
          >
            {endMarker === 'arrow' ? (
              <path d="M 1 1.5 L 8 4.5 L 1 7.5 L 2.5 4.5 Z" fill={color} />
            ) : (
              <circle cx="4.5" cy="4.5" r="2.2" fill={color} />
            )}
          </marker>
        )}
      </defs>
    ),
  };
}

/**
 * 通用分支连线：支持 6 种形状（直角折线 / 圆角折线 / 斜角折线 / S形曲线 / 弧线 / 直线）、虚实、粗细与起终点标记
 */
export const MindmapBranchEdge: React.FC<EdgeProps<Edge<BranchEdgeData>>> = React.memo(({
  id,
  sourceX,
  sourceY,
  targetX,
  targetY,
  style,
  data,
}) => {
  const edgeStyle: MindmapEdgeStyle = data?.edgeStyle ?? 'bezier';
  const side = data?.side ?? 'right';
  const isDown = side === 'down';
  const stroke = (style?.stroke as string) || '#64748B';
  const strokeWidth = (style?.strokeWidth as number) || 2;
  const dashArray = getDashArray(data?.lineDash);
  const midX = (sourceX + targetX) / 2;
  const midY = (sourceY + targetY) / 2;
  const dx = targetX - sourceX;
  const dy = targetY - sourceY;

  let d: string;
  if (!isDown && Math.abs(dy) <= 3) {
    d = `M ${sourceX} ${midY} L ${targetX} ${midY}`;
  } else if (isDown && Math.abs(dx) <= 3) {
    d = `M ${midX} ${sourceY} L ${midX} ${targetY}`;
  } else if (edgeStyle === 'straight') {
    d = `M ${sourceX} ${sourceY} L ${targetX} ${targetY}`;
  } else if (edgeStyle === 'sharp-step') {
    d = isDown
      ? `M ${sourceX} ${sourceY} L ${sourceX} ${midY} L ${targetX} ${midY} L ${targetX} ${targetY}`
      : `M ${sourceX} ${sourceY} L ${midX} ${sourceY} L ${midX} ${targetY} L ${targetX} ${targetY}`;
  } else if (edgeStyle === 'step') {
    const r = isDown
      ? Math.min(18, Math.abs(dy) / 2.2, Math.abs(dx))
      : Math.min(18, Math.abs(dx) / 2.2, Math.abs(dy));
    if (r < 1) {
      d = isDown
        ? `M ${sourceX} ${sourceY} L ${sourceX} ${midY} L ${targetX} ${midY} L ${targetX} ${targetY}`
        : `M ${sourceX} ${sourceY} L ${midX} ${sourceY} L ${midX} ${targetY} L ${targetX} ${targetY}`;
    } else if (isDown) {
      const dirX = dx >= 0 ? 1 : -1;
      const dirY = dy >= 0 ? 1 : -1;
      d = `M ${sourceX} ${sourceY} L ${sourceX} ${midY} L ${targetX - dirX * r} ${midY} Q ${targetX} ${midY} ${targetX} ${midY + dirY * r} L ${targetX} ${targetY}`;
    } else {
      const dirX = dx >= 0 ? 1 : -1;
      const dirY = dy >= 0 ? 1 : -1;
      d = `M ${sourceX} ${sourceY} L ${midX} ${sourceY} L ${midX} ${targetY - dirY * r} Q ${midX} ${targetY} ${midX + dirX * r} ${targetY} L ${targetX} ${targetY}`;
    }
  } else if (edgeStyle === 'bevel-step') {
    if (isDown) {
      const y1 = sourceY + dy * 0.35;
      const y2 = sourceY + dy * 0.7;
      d = `M ${sourceX} ${sourceY} L ${sourceX} ${y1} L ${targetX} ${y2} L ${targetX} ${targetY}`;
    } else {
      const x1 = sourceX + dx * 0.35;
      const x2 = sourceX + dx * 0.68;
      d = `M ${sourceX} ${sourceY} L ${x1} ${sourceY} L ${x2} ${targetY} L ${targetX} ${targetY}`;
    }
  } else if (edgeStyle === 'arc') {
    d = isDown
      ? `M ${sourceX} ${sourceY} Q ${sourceX} ${targetY} ${targetX} ${targetY}`
      : `M ${sourceX} ${sourceY} Q ${sourceX + dx * 0.15} ${targetY} ${targetX} ${targetY}`;
  } else {
    // bezier（经典 S 形曲线）
    d = isDown
      ? `M ${sourceX} ${sourceY} C ${sourceX} ${midY}, ${targetX} ${midY}, ${targetX} ${targetY}`
      : `M ${sourceX} ${sourceY} C ${midX} ${sourceY}, ${midX} ${targetY}, ${targetX} ${targetY}`;
  }

  const safeId = id.replace(/[^a-zA-Z0-9_-]/g, '_');
  const { defs, markerStart, markerEnd } = renderBranchMarkers(
    safeId,
    stroke,
    data?.startMarker,
    data?.endMarker
  );

  return (
    <>
      {defs}
      <path
        d={d}
        fill="none"
        stroke={stroke}
        strokeWidth={strokeWidth}
        strokeDasharray={dashArray}
        strokeLinecap="round"
        strokeLinejoin="round"
        markerStart={markerStart}
        markerEnd={markerEnd}
      />
    </>
  );
}, (prev, next) =>
  prev.id === next.id &&
  prev.sourceX === next.sourceX &&
  prev.sourceY === next.sourceY &&
  prev.targetX === next.targetX &&
  prev.targetY === next.targetY &&
  prev.style?.stroke === next.style?.stroke &&
  prev.style?.strokeWidth === next.style?.strokeWidth &&
  prev.data?.edgeStyle === next.data?.edgeStyle &&
  prev.data?.side === next.data?.side &&
  prev.data?.lineDash === next.data?.lineDash &&
  prev.data?.startMarker === next.data?.startMarker &&
  prev.data?.endMarker === next.data?.endMarker
);
MindmapBranchEdge.displayName = 'MindmapBranchEdge';

/**
 * 目录树专用 L 型连线：从父节点左下锚点垂直向下，再圆角/直角折向右方进入子节点左侧
 */
export const MindmapTreeEdge: React.FC<EdgeProps<Edge<TreeEdgeData>>> = React.memo(({
  id,
  sourceX,
  sourceY,
  targetX,
  targetY,
  style,
  data,
}) => {
  const dx = targetX - sourceX;
  const dy = targetY - sourceY;
  const r = data?.sharp ? 0 : Math.min(12, Math.abs(dx) * 0.5, Math.abs(dy) * 0.5);
  const dirX = dx >= 0 ? 1 : -1;
  const dirY = dy >= 0 ? 1 : -1;
  const stroke = (style?.stroke as string) || '#64748B';
  const strokeWidth = (style?.strokeWidth as number) || 2;
  const dashArray = getDashArray(data?.lineDash);

  const d =
    r > 0.5
      ? `M ${sourceX} ${sourceY} L ${sourceX} ${targetY - dirY * r} Q ${sourceX} ${targetY} ${sourceX + dirX * r} ${targetY} L ${targetX} ${targetY}`
      : `M ${sourceX} ${sourceY} L ${sourceX} ${targetY} L ${targetX} ${targetY}`;

  const safeId = id.replace(/[^a-zA-Z0-9_-]/g, '_');
  const { defs, markerStart, markerEnd } = renderBranchMarkers(
    safeId,
    stroke,
    data?.startMarker,
    data?.endMarker
  );

  return (
    <>
      {defs}
      <path
        d={d}
        fill="none"
        stroke={stroke}
        strokeWidth={strokeWidth}
        strokeDasharray={dashArray}
        strokeLinecap="round"
        strokeLinejoin="round"
        markerStart={markerStart}
        markerEnd={markerEnd}
      />
    </>
  );
}, (prev, next) =>
  prev.id === next.id &&
  prev.sourceX === next.sourceX &&
  prev.sourceY === next.sourceY &&
  prev.targetX === next.targetX &&
  prev.targetY === next.targetY &&
  prev.style?.stroke === next.style?.stroke &&
  prev.style?.strokeWidth === next.style?.strokeWidth &&
  prev.data?.sharp === next.data?.sharp &&
  prev.data?.lineDash === next.data?.lineDash &&
  prev.data?.startMarker === next.data?.startMarker &&
  prev.data?.endMarker === next.data?.endMarker
);
MindmapTreeEdge.displayName = 'MindmapTreeEdge';

/**
 * 可编辑连接线（支持选中高亮、双贝塞尔控制柄实时拖拽塑形、起终点箭头/圆点、双击编辑标签与删除）
 */
export interface RectBox {
  x: number;
  y: number;
  width: number;
  height: number;
}

/**
 * 求从矩形中心指向目标点 (targetX, targetY) 的射线与外扩 pad 后的矩形边框的交点。
 * 用于连接线起止点随控制点 360° 沿节点外框平滑滑动，避免穿透节点文字。
 */
export function intersectRayWithRect(
  rect: RectBox,
  targetX: number,
  targetY: number,
  pad = 2
): { x: number; y: number } {
  const cx = rect.x + rect.width / 2;
  const cy = rect.y + rect.height / 2;
  const hw = Math.max(1, rect.width / 2 + pad);
  const hh = Math.max(1, rect.height / 2 + pad);
  const dx = targetX - cx;
  const dy = targetY - cy;
  if (Math.abs(dx) < 0.001 && Math.abs(dy) < 0.001) {
    return { x: cx, y: cy - hh };
  }
  const scale = 1 / Math.max(Math.abs(dx) / hw, Math.abs(dy) / hh);
  return {
    x: cx + dx * scale,
    y: cy + dy * scale,
  };
}

/**
 * 根据起止节点矩形相对方位，生成自然的默认贝塞尔控制点（相对于各自节点中心偏移）
 */
export function computeDefaultRelationControls(
  fromRect: RectBox,
  toRect: RectBox
): { c1: MindmapRelationPointOffset; c2: MindmapRelationPointOffset } {
  const fcx = fromRect.x + fromRect.width / 2;
  const fcy = fromRect.y + fromRect.height / 2;
  const tcx = toRect.x + toRect.width / 2;
  const tcy = toRect.y + toRect.height / 2;
  const dx = tcx - fcx;
  const dy = tcy - fcy;
  const dist = Math.hypot(dx, dy);
  const arch = Math.max(64, Math.min(200, dist * 0.42));
  // 主要呈上下排列时向右外侧自然起弧，主要呈左右排列时向上自然起弧
  if (Math.abs(dy) > Math.abs(dx) * 1.35) {
    return {
      c1: { dx: arch, dy: 0 },
      c2: { dx: arch, dy: 0 },
    };
  }
  return {
    c1: { dx: 0, dy: -arch },
    c2: { dx: 0, dy: -arch },
  };
}

export interface RelationEdgeCallbacks {
  onSelectRelation: (relationId: string) => void;
  onUpdateRelation: (
    relationId: string,
    patch: Partial<Omit<MindmapRelation, 'id' | 'fromNodeId' | 'toNodeId'>>
  ) => void;
  onDeleteRelation: (relationId: string) => void;
}

export interface RelationEdgeData extends Record<string, unknown> {
  relationId: string;
  label?: string;
  labelOrientation?: MindmapRelationLabelOrientation;
  color?: string;
  dashed?: boolean;
  strokeWidth?: number;
  startMarker?: MindmapRelationMarker;
  endMarker?: MindmapRelationMarker;
  control1?: MindmapRelationPointOffset;
  control2?: MindmapRelationPointOffset;
  fromRect?: RectBox;
  toRect?: RectBox;
  isSelected?: boolean;
  readOnly: boolean;
  callbacksRef?: React.RefObject<RelationEdgeCallbacks>;
  onSelectRelation?: (relationId: string) => void;
  onUpdateRelation?: (
    relationId: string,
    patch: Partial<Omit<MindmapRelation, 'id' | 'fromNodeId' | 'toNodeId'>>
  ) => void;
  onDeleteRelation?: (relationId: string) => void;
}

function areRectEqual(a?: RectBox, b?: RectBox): boolean {
  if (a === b) return true;
  if (!a || !b) return false;
  return a.x === b.x && a.y === b.y && a.width === b.width && a.height === b.height;
}

function areOffsetEqual(a?: MindmapRelationPointOffset, b?: MindmapRelationPointOffset): boolean {
  if (a === b) return true;
  if (!a || !b) return false;
  return a.dx === b.dx && a.dy === b.dy;
}

export const MindmapRelationEdge: React.FC<EdgeProps<Edge<RelationEdgeData>>> = React.memo(({
  sourceX,
  sourceY,
  targetX,
  targetY,
  data,
}) => {
  const { t } = useTranslation('mindmap');
  const { getViewport } = useReactFlow();
  const [editing, setEditing] = useState(false);
  const [draft, setDraft] = useState(data?.label ?? '');
  const [isHovered, setIsHovered] = useState(false);
  const labelRef = useRef<HTMLDivElement | null>(null);
  const [labelBox, setLabelBox] = useState<{ w: number; h: number }>({ w: 0, h: 0 });
  const [dragControl, setDragControl] = useState<{
    which: 'c1' | 'c2';
    dx: number;
    dy: number;
  } | null>(null);

  useEffect(() => {
    setDraft(data?.label ?? '');
  }, [data?.label]);

  const trimmedLabel = (data?.label ?? '').trim();
  const hasLabel = trimmedLabel.length > 0;
  const displayLabel = editing ? draft : trimmedLabel;

  useLayoutEffect(() => {
    const el = labelRef.current;
    if (!el || !hasLabel) {
      setLabelBox((prev) => (prev.w === 0 && prev.h === 0 ? prev : { w: 0, h: 0 }));
      return;
    }
    const w = el.offsetWidth;
    const h = el.offsetHeight;
    setLabelBox((prev) => (prev.w === w && prev.h === h ? prev : { w, h }));
  }, [displayLabel, hasLabel, editing, data?.isSelected, isHovered]);

  const fromRect = data?.fromRect;
  const toRect = data?.toRect;
  const fromCenterX = fromRect ? fromRect.x + fromRect.width / 2 : sourceX;
  const fromCenterY = fromRect ? fromRect.y + fromRect.height / 2 : sourceY;
  const toCenterX = toRect ? toRect.x + toRect.width / 2 : targetX;
  const toCenterY = toRect ? toRect.y + toRect.height / 2 : targetY;

  const fallbackDist = Math.hypot(toCenterX - fromCenterX, toCenterY - fromCenterY);
  const fallbackArch = Math.max(72, Math.min(220, fallbackDist * 0.45));
  const defaults =
    fromRect && toRect
      ? computeDefaultRelationControls(fromRect, toRect)
      : {
          c1: { dx: 0, dy: -fallbackArch },
          c2: { dx: 0, dy: -fallbackArch },
        };

  const activeC1 =
    dragControl?.which === 'c1'
      ? { dx: dragControl.dx, dy: dragControl.dy }
      : (data?.control1 ?? defaults.c1);
  const activeC2 =
    dragControl?.which === 'c2'
      ? { dx: dragControl.dx, dy: dragControl.dy }
      : (data?.control2 ?? defaults.c2);

  const c1x = fromCenterX + activeC1.dx;
  const c1y = fromCenterY + activeC1.dy;
  const c2x = toCenterX + activeC2.dx;
  const c2y = toCenterY + activeC2.dy;

  // 起止点沿节点外边框 360° 动态滑动，始终指向各自控制点，绝不穿透节点文字
  const startPt = fromRect
    ? intersectRayWithRect(fromRect, c1x, c1y, 2)
    : { x: sourceX, y: sourceY };
  const endPt = toRect
    ? intersectRayWithRect(toRect, c2x, c2y, 2)
    : { x: targetX, y: targetY };

  const edgePath = `M ${startPt.x} ${startPt.y} C ${c1x} ${c1y}, ${c2x} ${c2y}, ${endPt.x} ${endPt.y}`;
  // 三次贝塞尔曲线 t=0.5 中点坐标与切线角度（自动翻转避免文字倒立）
  const labelX = 0.125 * startPt.x + 0.375 * c1x + 0.375 * c2x + 0.125 * endPt.x;
  const labelY = 0.125 * startPt.y + 0.375 * c1y + 0.375 * c2y + 0.125 * endPt.y;
  const labelOrientation: MindmapRelationLabelOrientation =
    data?.labelOrientation ?? 'horizontal';
  let labelAngleDeg = 0;
  if (labelOrientation === 'aligned') {
    const tanX = endPt.x - startPt.x + (c2x - c1x);
    const tanY = endPt.y - startPt.y + (c2y - c1y);
    if (Math.hypot(tanX, tanY) > 0.01) {
      let deg = (Math.atan2(tanY, tanX) * 180) / Math.PI;
      if (deg > 90) deg -= 180;
      else if (deg < -90) deg += 180;
      labelAngleDeg = Math.round(deg * 10) / 10;
    }
  }
  const appliedLabelAngle = editing ? 0 : labelAngleDeg;

  const strokeColor = data?.color || '#94A3B8';
  const strokeWidth = data?.strokeWidth ?? 2;
  const isDashed = data?.dashed !== false;
  const startMarker: MindmapRelationMarker = data?.startMarker ?? 'none';
  const endMarker: MindmapRelationMarker = data?.endMarker ?? 'arrow';
  const isSelected = Boolean(data?.isSelected);
  const relId = data?.relationId ?? 'rel';

  const startMarkerId = `mm-rel-start-${relId}`;
  const endMarkerId = `mm-rel-end-${relId}`;
  const labelMaskId = `mm-rel-mask-${relId}`;

  // 常态下有文字时在文字区域镂空隔开连线，鼠标悬停或无文字时显示完整连线（与白板连线一致）
  const shouldKnockoutLine = hasLabel && !isHovered && !editing;
  const fallbackLabelW = Math.max(24, Math.min(180, displayLabel.length * 12 + 10));
  const holeW = (labelBox.w > 0 ? labelBox.w : fallbackLabelW) + 8;
  const holeH = (labelBox.h > 0 ? labelBox.h : 20) + 2;
  const maskMinX = Math.min(startPt.x, endPt.x, c1x, c2x, labelX) - 120;
  const maskMinY = Math.min(startPt.y, endPt.y, c1y, c2y, labelY) - 120;
  const maskW = Math.max(startPt.x, endPt.x, c1x, c2x, labelX) + 120 - maskMinX;
  const maskH = Math.max(startPt.y, endPt.y, c1y, c2y, labelY) + 120 - maskMinY;

  const startDragHandle = (which: 'c1' | 'c2', e: React.PointerEvent) => {
    if (!data || data.readOnly) return;
    e.stopPropagation();
    e.preventDefault();
    const startClientX = e.clientX;
    const startClientY = e.clientY;
    const base = which === 'c1' ? activeC1 : activeC2;
    let latest = { dx: base.dx, dy: base.dy };

    const onMove = (ev: PointerEvent) => {
      ev.stopPropagation();
      const zoom = getViewport().zoom || 1;
      latest = {
        dx: Math.round(base.dx + (ev.clientX - startClientX) / zoom),
        dy: Math.round(base.dy + (ev.clientY - startClientY) / zoom),
      };
      setDragControl({ which, dx: latest.dx, dy: latest.dy });
    };

    const onUp = () => {
      window.removeEventListener('pointermove', onMove, true);
      window.removeEventListener('pointerup', onUp, true);
      window.removeEventListener('pointercancel', onUp, true);
      setDragControl(null);
      const updateFn = data.callbacksRef?.current?.onUpdateRelation ?? data.onUpdateRelation;
      updateFn?.(
        data.relationId,
        which === 'c1' ? { control1: latest } : { control2: latest }
      );
    };

    window.addEventListener('pointermove', onMove, true);
    window.addEventListener('pointerup', onUp, true);
    window.addEventListener('pointercancel', onUp, true);
  };

  return (
    <>
      <defs>
        {startMarker !== 'none' && (
          <marker
            id={startMarkerId}
            markerWidth="10"
            markerHeight="10"
            refX="5"
            refY="5"
            orient="auto-start-reverse"
            markerUnits="strokeWidth"
          >
            {startMarker === 'arrow' ? (
              <path d="M 1 1.5 L 8.5 5 L 1 8.5 L 2.8 5 Z" fill={strokeColor} />
            ) : (
              <circle cx="5" cy="5" r="2.6" fill={strokeColor} />
            )}
          </marker>
        )}
        {endMarker !== 'none' && (
          <marker
            id={endMarkerId}
            markerWidth="10"
            markerHeight="10"
            refX="7.5"
            refY="5"
            orient="auto"
            markerUnits="strokeWidth"
          >
            {endMarker === 'arrow' ? (
              <path d="M 1 1.5 L 8.5 5 L 1 8.5 L 2.8 5 Z" fill={strokeColor} />
            ) : (
              <circle cx="5" cy="5" r="2.6" fill={strokeColor} />
            )}
          </marker>
        )}
        {shouldKnockoutLine && (
          <mask
            id={labelMaskId}
            maskUnits="userSpaceOnUse"
            x={maskMinX}
            y={maskMinY}
            width={maskW}
            height={maskH}
          >
            <rect x={maskMinX} y={maskMinY} width={maskW} height={maskH} fill="white" />
            <rect
              x={labelX - holeW / 2}
              y={labelY - holeH / 2}
              width={holeW}
              height={holeH}
              rx={holeH / 2}
              fill="black"
              transform={
                appliedLabelAngle !== 0
                  ? `rotate(${appliedLabelAngle} ${labelX} ${labelY})`
                  : undefined
              }
            />
          </mask>
        )}
      </defs>

      {/* 宽命中热区，方便点击选中、悬停显示完整连线与双击直接输入文字 */}
      <path
        d={edgePath}
        fill="none"
        stroke="transparent"
        strokeWidth={18}
        className="cursor-pointer"
        onMouseEnter={() => setIsHovered(true)}
        onMouseLeave={() => setIsHovered(false)}
        onClick={(e) => {
          e.stopPropagation();
          const selectFn = data?.callbacksRef?.current?.onSelectRelation ?? data?.onSelectRelation;
          selectFn?.(relId);
        }}
        onDoubleClick={(e) => {
          e.stopPropagation();
          if (data && !data.readOnly) {
            const selectFn = data.callbacksRef?.current?.onSelectRelation ?? data.onSelectRelation;
            selectFn?.(relId);
            setDraft(data.label ?? '');
            setEditing(true);
          }
        }}
      />

      {/* 选中柔光外晕（参考图效果） */}
      {isSelected && (
        <path
          d={edgePath}
          fill="none"
          stroke="#6366F1"
          strokeOpacity={0.28}
          strokeWidth={strokeWidth + 6}
          strokeLinecap="round"
          mask={shouldKnockoutLine ? `url(#${labelMaskId})` : undefined}
          className="pointer-events-none"
        />
      )}

      {/* 主曲线 */}
      <path
        d={edgePath}
        fill="none"
        stroke={strokeColor}
        strokeWidth={strokeWidth}
        strokeDasharray={isDashed ? '6 5' : undefined}
        strokeLinecap="round"
        markerStart={startMarker !== 'none' ? `url(#${startMarkerId})` : undefined}
        markerEnd={endMarker !== 'none' ? `url(#${endMarkerId})` : undefined}
        mask={shouldKnockoutLine ? `url(#${labelMaskId})` : undefined}
        className="pointer-events-none transition-[stroke,stroke-width] duration-150"
      />

      {/* 选中态贝塞尔双控制杆（可拖拽手柄提升至 EdgeLabelRenderer 顶层 DOM，避免被节点遮挡或误触拖节点） */}
      {isSelected && !data?.readOnly && (
        <g className="pointer-events-none">
          <line
            x1={startPt.x}
            y1={startPt.y}
            x2={c1x}
            y2={c1y}
            stroke="#4F46E5"
            strokeWidth={1.25}
          />
          <line
            x1={endPt.x}
            y1={endPt.y}
            x2={c2x}
            y2={c2y}
            stroke="#4F46E5"
            strokeWidth={1.25}
          />
          <circle
            cx={startPt.x}
            cy={startPt.y}
            r={3.5}
            fill="#FFFFFF"
            stroke="#4F46E5"
            strokeWidth={1.5}
          />
          <circle
            cx={endPt.x}
            cy={endPt.y}
            r={3.5}
            fill="#FFFFFF"
            stroke="#4F46E5"
            strokeWidth={1.5}
          />
        </g>
      )}

      {data && (
        <EdgeLabelRenderer>
          {isSelected && !data.readOnly && (
            <>
              {(
                [
                  { which: 'c1' as const, x: c1x, y: c1y },
                  { which: 'c2' as const, x: c2x, y: c2y },
                ] as const
              ).map(({ which, x, y }) => (
                <div
                  key={which}
                  style={{
                    position: 'absolute',
                    transform: `translate(-50%, -50%) translate(${x}px,${y}px)`,
                    pointerEvents: 'all',
                    zIndex: 1000,
                  }}
                  onPointerDown={(e) => startDragHandle(which, e)}
                  onMouseDown={(e) => {
                    e.stopPropagation();
                    e.preventDefault();
                  }}
                  onClick={(e) => e.stopPropagation()}
                  className="nodrag nopan group/ctrl flex h-7 w-7 items-center justify-center cursor-grab active:cursor-grabbing"
                  title={t('overlays.dragCurveHandle')}
                >
                  <span
                    className={`block h-2.5 w-2.5 rounded-[2px] border-[1.75px] border-indigo-600 transition-transform ${
                      dragControl?.which === which
                        ? 'scale-125 bg-indigo-100'
                        : 'bg-white group-hover/ctrl:scale-125 group-hover/ctrl:bg-indigo-50'
                    }`}
                  />
                </div>
              ))}
            </>
          )}
          {(hasLabel || editing) && (
            <div
              ref={labelRef}
              style={{
                position: 'absolute',
                transform: `translate(-50%, -50%) translate(${labelX}px,${labelY}px)${
                  appliedLabelAngle !== 0 ? ` rotate(${appliedLabelAngle}deg)` : ''
                }`,
                pointerEvents: 'all',
                zIndex: editing ? 1001 : isSelected ? 999 : undefined,
              }}
              onMouseEnter={() => setIsHovered(true)}
              onMouseLeave={() => setIsHovered(false)}
              onPointerDown={(e) => {
                if (editing) e.stopPropagation();
              }}
              onMouseDown={(e) => {
                if (editing) e.stopPropagation();
              }}
              onClick={(e) => {
                e.stopPropagation();
                const selectFn = data.callbacksRef?.current?.onSelectRelation ?? data.onSelectRelation;
                selectFn?.(data.relationId);
              }}
              onDoubleClick={(e) => {
                e.stopPropagation();
                if (!data.readOnly) {
                  setDraft(data.label ?? '');
                  setEditing(true);
                }
              }}
              className={`nodrag nopan flex items-center justify-center text-center transition-colors ${
                editing
                  ? 'rounded-[2px] border-[1.5px] border-[#2563EB] bg-[var(--bg-elevated)] px-2 py-0.5 text-[12px] leading-snug text-[var(--fg-primary)]'
                  : 'cursor-pointer rounded px-1.5 py-0.5 text-[12px] leading-snug text-[var(--fg-primary)] bg-transparent'
              }`}
            >
              {editing ? (
                <div className="relative inline-block min-w-[36px] max-w-[200px] text-center">
                  <span
                    aria-hidden="true"
                    className="invisible block whitespace-pre text-center"
                  >
                    {draft || t('overlays.inputText')}
                  </span>
                  <input
                    autoFocus
                    value={draft}
                    placeholder={t('overlays.inputText')}
                    onChange={(e) => setDraft(e.target.value)}
                    onBlur={() => {
                      setEditing(false);
                      const updateFn =
                        data.callbacksRef?.current?.onUpdateRelation ?? data.onUpdateRelation;
                      updateFn?.(data.relationId, { label: draft.trim() || undefined });
                    }}
                    onKeyDown={(e) => {
                      e.stopPropagation();
                      if (e.key === 'Enter') {
                        e.preventDefault();
                        setEditing(false);
                        const updateFn =
                          data.callbacksRef?.current?.onUpdateRelation ?? data.onUpdateRelation;
                        updateFn?.(data.relationId, { label: draft.trim() || undefined });
                      } else if (e.key === 'Escape') {
                        e.preventDefault();
                        setEditing(false);
                      }
                    }}
                    className="selectable-text absolute inset-0 h-full w-full bg-transparent text-center text-[12px] leading-snug text-[var(--fg-primary)] placeholder:text-[var(--fg-muted)]/60 outline-none"
                  />
                </div>
              ) : (
                <span className="max-w-[200px] truncate text-center">{trimmedLabel}</span>
              )}
            </div>
          )}
        </EdgeLabelRenderer>
      )}
    </>
  );
}, (prev, next) => {
  if (
    prev.sourceX !== next.sourceX ||
    prev.sourceY !== next.sourceY ||
    prev.targetX !== next.targetX ||
    prev.targetY !== next.targetY
  ) {
    return false;
  }
  const a = prev.data;
  const b = next.data;
  if (a === b) return true;
  if (!a || !b) return false;
  return (
    a.relationId === b.relationId &&
    a.label === b.label &&
    a.labelOrientation === b.labelOrientation &&
    a.color === b.color &&
    a.dashed === b.dashed &&
    a.strokeWidth === b.strokeWidth &&
    a.startMarker === b.startMarker &&
    a.endMarker === b.endMarker &&
    a.isSelected === b.isSelected &&
    a.readOnly === b.readOnly &&
    areOffsetEqual(a.control1, b.control1) &&
    areOffsetEqual(a.control2, b.control2) &&
    areRectEqual(a.fromRect, b.fromRect) &&
    areRectEqual(a.toRect, b.toRect) &&
    a.callbacksRef === b.callbacksRef
  );
});
MindmapRelationEdge.displayName = 'MindmapRelationEdge';
