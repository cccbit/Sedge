import React, { useEffect, useState } from 'react';
import {
  EdgeLabelRenderer,
  useReactFlow,
  type Edge,
  type EdgeProps,
  type Node,
  type NodeProps,
} from '@xyflow/react';
import { Trash2 } from 'lucide-react';
import type { LayoutedBoundary, LayoutedSummary } from '../layout';
import type {
  MindmapEdgeStyle,
  MindmapLineDash,
  MindmapLineMarker,
  MindmapRelation,
  MindmapRelationMarker,
  MindmapRelationPointOffset,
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
          className="pointer-events-auto absolute -top-3 left-3 inline-flex items-center gap-1 rounded-full px-2 py-0.5 text-[11px] font-medium text-white shadow-xs"
        >
          <span>{boundary.label || '外框'}</span>
          {!readOnly && (
            <button
              type="button"
              onClick={(e) => {
                e.stopPropagation();
                onDeleteBoundary(boundary.id);
              }}
              title="移除外框"
              className="ml-0.5 rounded-full p-0.5 opacity-80 hover:bg-black/20 hover:opacity-100"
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
  isDark: boolean;
  readOnly: boolean;
  onUpdateSummary: (summaryId: string, text: string) => void;
  onDeleteSummary: (summaryId: string) => void;
}

export const MindmapSummaryNode: React.FC<NodeProps<Node<SummaryNodeData>>> = React.memo(
  ({ data }) => {
    const { summary, isDark, readOnly, onUpdateSummary, onDeleteSummary } = data;
    const [editing, setEditing] = useState(false);
    const [draft, setDraft] = useState(summary.text);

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
          <path
            d={pathD}
            fill="none"
            stroke={summary.branchColor}
            strokeWidth={2}
            strokeLinecap="round"
          />
        </svg>

        <div
          style={{
            ...labelOffsetStyle,
            borderColor: summary.branchColor,
            backgroundColor: isDark ? '#1E293B' : '#FFFFFF',
          }}
          onDoubleClick={(e) => {
            e.stopPropagation();
            if (!readOnly) {
              setDraft(summary.text);
              setEditing(true);
            }
          }}
          className="nodrag group pointer-events-auto absolute flex min-w-[72px] max-w-[180px] items-center gap-1 rounded-lg border px-2.5 py-1 text-xs font-medium text-[var(--fg-primary)] shadow-sm"
        >
          {editing ? (
            <input
              autoFocus
              value={draft}
              onChange={(e) => setDraft(e.target.value)}
              onBlur={() => {
                setEditing(false);
                if (draft.trim() && draft.trim() !== summary.text) {
                  onUpdateSummary(summary.id, draft.trim());
                }
              }}
              onKeyDown={(e) => {
                e.stopPropagation();
                if (e.key === 'Enter') {
                  setEditing(false);
                  if (draft.trim() && draft.trim() !== summary.text) {
                    onUpdateSummary(summary.id, draft.trim());
                  }
                } else if (e.key === 'Escape') {
                  setEditing(false);
                }
              }}
              className="selectable-text w-24 bg-transparent text-xs outline-none"
            />
          ) : (
            <span className="truncate">{summary.text}</span>
          )}
          {!readOnly && !editing && (
            <button
              type="button"
              onClick={(e) => {
                e.stopPropagation();
                onDeleteSummary(summary.id);
              }}
              title="删除概要"
              className="rounded p-0.5 text-[var(--fg-muted)] opacity-0 hover:bg-[var(--danger-soft)] hover:text-[var(--danger)] group-hover:opacity-100"
            >
              <Trash2 className="h-3 w-3" />
            </button>
          )}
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
export const MindmapBranchEdge: React.FC<EdgeProps<Edge<BranchEdgeData>>> = ({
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
    const r = Math.min(18, Math.abs(dx) / 2.2, Math.abs(dy) / 2);
    if (r < 1) {
      d = isDown
        ? `M ${sourceX} ${sourceY} L ${sourceX} ${midY} L ${targetX} ${midY} L ${targetX} ${targetY}`
        : `M ${sourceX} ${sourceY} L ${midX} ${sourceY} L ${midX} ${targetY} L ${targetX} ${targetY}`;
    } else if (isDown) {
      const dirX = dx >= 0 ? 1 : -1;
      const dirY = dy >= 0 ? 1 : -1;
      d = `M ${sourceX} ${sourceY} L ${sourceX} ${midY - dirY * r} Q ${sourceX} ${midY} ${sourceX + dirX * r} ${midY} L ${targetX - dirX * r} ${midY} Q ${targetX} ${midY} ${targetX} ${midY + dirY * r} L ${targetX} ${targetY}`;
    } else {
      const dirX = dx >= 0 ? 1 : -1;
      const dirY = dy >= 0 ? 1 : -1;
      d = `M ${sourceX} ${sourceY} L ${midX - dirX * r} ${sourceY} Q ${midX} ${sourceY} ${midX} ${sourceY + dirY * r} L ${midX} ${targetY - dirY * r} Q ${midX} ${targetY} ${midX + dirX * r} ${targetY} L ${targetX} ${targetY}`;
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
};

/**
 * 目录树专用 L 型连线：从父节点左下锚点垂直向下，再圆角/直角折向右方进入子节点左侧
 */
export const MindmapTreeEdge: React.FC<EdgeProps<Edge<TreeEdgeData>>> = ({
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
};

/**
 * 可编辑连接线（支持选中高亮、双贝塞尔控制柄实时拖拽塑形、起终点箭头/圆点、双击编辑标签与删除）
 */
export interface RelationEdgeData extends Record<string, unknown> {
  relationId: string;
  label?: string;
  color?: string;
  dashed?: boolean;
  strokeWidth?: number;
  startMarker?: MindmapRelationMarker;
  endMarker?: MindmapRelationMarker;
  control1?: MindmapRelationPointOffset;
  control2?: MindmapRelationPointOffset;
  isSelected?: boolean;
  readOnly: boolean;
  onSelectRelation: (relationId: string) => void;
  onUpdateRelation: (
    relationId: string,
    patch: Partial<Omit<MindmapRelation, 'id' | 'fromNodeId' | 'toNodeId'>>
  ) => void;
  onDeleteRelation: (relationId: string) => void;
}

export const MindmapRelationEdge: React.FC<EdgeProps<Edge<RelationEdgeData>>> = ({
  sourceX,
  sourceY,
  targetX,
  targetY,
  data,
}) => {
  const { getViewport } = useReactFlow();
  const [editing, setEditing] = useState(false);
  const [draft, setDraft] = useState(data?.label ?? '');
  const [dragControl, setDragControl] = useState<{
    which: 'c1' | 'c2';
    dx: number;
    dy: number;
  } | null>(null);

  useEffect(() => {
    setDraft(data?.label ?? '');
  }, [data?.label]);

  const dist = Math.hypot(targetX - sourceX, targetY - sourceY);
  const defaultArch = Math.max(72, Math.min(220, dist * 0.45));
  const defaultC1: MindmapRelationPointOffset = { dx: 0, dy: -defaultArch };
  const defaultC2: MindmapRelationPointOffset = { dx: 0, dy: -defaultArch };

  const activeC1 =
    dragControl?.which === 'c1'
      ? { dx: dragControl.dx, dy: dragControl.dy }
      : (data?.control1 ?? defaultC1);
  const activeC2 =
    dragControl?.which === 'c2'
      ? { dx: dragControl.dx, dy: dragControl.dy }
      : (data?.control2 ?? defaultC2);

  const c1x = sourceX + activeC1.dx;
  const c1y = sourceY + activeC1.dy;
  const c2x = targetX + activeC2.dx;
  const c2y = targetY + activeC2.dy;

  const edgePath = `M ${sourceX} ${sourceY} C ${c1x} ${c1y}, ${c2x} ${c2y}, ${targetX} ${targetY}`;
  // 三次贝塞尔曲线 t=0.5 中点坐标
  const labelX = 0.125 * sourceX + 0.375 * c1x + 0.375 * c2x + 0.125 * targetX;
  const labelY = 0.125 * sourceY + 0.375 * c1y + 0.375 * c2y + 0.125 * targetY;

  const strokeColor = data?.color || '#94A3B8';
  const strokeWidth = data?.strokeWidth ?? 2;
  const isDashed = data?.dashed !== false;
  const startMarker: MindmapRelationMarker = data?.startMarker ?? 'none';
  const endMarker: MindmapRelationMarker = data?.endMarker ?? 'arrow';
  const isSelected = Boolean(data?.isSelected);
  const relId = data?.relationId ?? 'rel';

  const startMarkerId = `mm-rel-start-${relId}`;
  const endMarkerId = `mm-rel-end-${relId}`;

  const startDragHandle = (which: 'c1' | 'c2', e: React.MouseEvent) => {
    if (!data || data.readOnly) return;
    e.stopPropagation();
    e.preventDefault();
    const startClientX = e.clientX;
    const startClientY = e.clientY;
    const base = which === 'c1' ? activeC1 : activeC2;
    let latest = { dx: base.dx, dy: base.dy };

    const onMove = (ev: MouseEvent) => {
      const zoom = getViewport().zoom || 1;
      latest = {
        dx: Math.round(base.dx + (ev.clientX - startClientX) / zoom),
        dy: Math.round(base.dy + (ev.clientY - startClientY) / zoom),
      };
      setDragControl({ which, dx: latest.dx, dy: latest.dy });
    };

    const onUp = () => {
      window.removeEventListener('mousemove', onMove);
      window.removeEventListener('mouseup', onUp);
      setDragControl(null);
      data.onUpdateRelation(
        data.relationId,
        which === 'c1' ? { control1: latest } : { control2: latest }
      );
    };

    window.addEventListener('mousemove', onMove);
    window.addEventListener('mouseup', onUp);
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
      </defs>

      {/* 宽命中热区，方便点击选中连接线 */}
      <path
        d={edgePath}
        fill="none"
        stroke="transparent"
        strokeWidth={18}
        className="cursor-pointer"
        onClick={(e) => {
          e.stopPropagation();
          data?.onSelectRelation(relId);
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
        className="pointer-events-none transition-[stroke,stroke-width] duration-150"
      />

      {/* 选中态贝塞尔双控制杆与可拖拽手柄 */}
      {isSelected && !data?.readOnly && (
        <g className="nodrag nopan">
          <line
            x1={sourceX}
            y1={sourceY}
            x2={c1x}
            y2={c1y}
            stroke="#4F46E5"
            strokeWidth={1.25}
            className="pointer-events-none"
          />
          <line
            x1={targetX}
            y1={targetY}
            x2={c2x}
            y2={c2y}
            stroke="#4F46E5"
            strokeWidth={1.25}
            className="pointer-events-none"
          />
          <circle
            cx={sourceX}
            cy={sourceY}
            r={3.5}
            fill="#FFFFFF"
            stroke="#4F46E5"
            strokeWidth={1.5}
            className="pointer-events-none"
          />
          <circle
            cx={targetX}
            cy={targetY}
            r={3.5}
            fill="#FFFFFF"
            stroke="#4F46E5"
            strokeWidth={1.5}
            className="pointer-events-none"
          />
          <rect
            x={c1x - 4.5}
            y={c1y - 4.5}
            width={9}
            height={9}
            rx={1.5}
            fill="#FFFFFF"
            stroke="#4F46E5"
            strokeWidth={1.5}
            onMouseDown={(e) => startDragHandle('c1', e)}
            className="cursor-grab active:cursor-grabbing"
          />
          <rect
            x={c2x - 4.5}
            y={c2y - 4.5}
            width={9}
            height={9}
            rx={1.5}
            fill="#FFFFFF"
            stroke="#4F46E5"
            strokeWidth={1.5}
            onMouseDown={(e) => startDragHandle('c2', e)}
            className="cursor-grab active:cursor-grabbing"
          />
        </g>
      )}

      {data && (
        <EdgeLabelRenderer>
          <div
            style={{
              position: 'absolute',
              transform: `translate(-50%, -50%) translate(${labelX}px,${labelY}px)`,
              pointerEvents: 'all',
            }}
            onClick={(e) => {
              e.stopPropagation();
              data.onSelectRelation(data.relationId);
            }}
            className={`nodrag nopan group flex items-center gap-1 rounded-full px-2 py-0.5 text-[11px] transition-colors cursor-pointer ${
              isSelected
                ? 'border border-indigo-400/70 bg-[var(--bg-elevated)]/95 text-[var(--fg-primary)] shadow-sm'
                : 'bg-[var(--bg-elevated)]/85 text-[var(--fg-muted)] hover:text-[var(--fg-primary)]'
            }`}
            onDoubleClick={(e) => {
              e.stopPropagation();
              if (!data.readOnly) {
                setDraft(data.label ?? '');
                setEditing(true);
              }
            }}
          >
            {editing ? (
              <input
                autoFocus
                value={draft}
                placeholder="连接"
                onChange={(e) => setDraft(e.target.value)}
                onBlur={() => {
                  setEditing(false);
                  data.onUpdateRelation(data.relationId, { label: draft.trim() || undefined });
                }}
                onKeyDown={(e) => {
                  e.stopPropagation();
                  if (e.key === 'Enter') {
                    setEditing(false);
                    data.onUpdateRelation(data.relationId, { label: draft.trim() || undefined });
                  } else if (e.key === 'Escape') {
                    setEditing(false);
                  }
                }}
                className="selectable-text w-20 bg-transparent text-[11px] text-[var(--fg-primary)] outline-none"
              />
            ) : (
              <span className="max-w-[120px] truncate">{data.label || '连接'}</span>
            )}
            {!data.readOnly && !editing && (
              <button
                type="button"
                onClick={(e) => {
                  e.stopPropagation();
                  data.onDeleteRelation(data.relationId);
                }}
                title="删除连接"
                className="rounded-full p-0.5 text-[var(--fg-muted)] opacity-0 hover:bg-[var(--danger-soft)] hover:text-[var(--danger)] group-hover:opacity-100 cursor-pointer"
              >
                <Trash2 className="h-2.5 w-2.5" />
              </button>
            )}
          </div>
        </EdgeLabelRenderer>
      )}
    </>
  );
};
