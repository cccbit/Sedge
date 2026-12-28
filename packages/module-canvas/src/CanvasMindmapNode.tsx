import React, { useMemo, useState } from 'react';
import { Circle, Group, Path, Rect, Text as KonvaText } from 'react-konva';
import {
  computeMindmapLayout,
  getMindmapPalette,
  type MindmapPositionedNode,
} from './mindmap';
import type { CanvasMindmapElement, MindmapLayoutType } from './types';

export interface CanvasMindmapNodeProps {
  readonly element: CanvasMindmapElement;
  readonly isDark: boolean;
  readonly fontFamily: string;
  readonly selectionColor: string;
  readonly isSelected: boolean;
  readonly selectedNodeId: string | null;
  readonly editingNodeId: string | null;
  readonly readOnly: boolean;
  readonly onSelectNode: (nodeId: string, shiftKey: boolean) => void;
  readonly onEditNode: (nodeId: string) => void;
  readonly onAddChild: (nodeId: string) => void;
  readonly onToggleCollapse: (nodeId: string) => void;
}

function getActionDirection(
  node: MindmapPositionedNode,
  layout: MindmapLayoutType
): 'right' | 'left' | 'bottom' {
  if (layout === 'down') return 'bottom';
  if (layout === 'left' || layout === 'tree-left') return 'left';
  if (layout === 'right' || layout === 'tree-right') return 'right';
  if (layout === 'both' || layout === 'tree-both') {
    if (node.side === 'left') return 'left';
    return 'right';
  }
  if (layout === 'timeline-v') {
    if (node.depth === 0) return 'bottom';
    return node.side === 'left' ? 'left' : 'right';
  }
  // timeline-h
  return 'right';
}

export const CanvasMindmapNode: React.FC<CanvasMindmapNodeProps> = ({
  element,
  isDark,
  fontFamily,
  selectionColor,
  isSelected,
  selectedNodeId,
  editingNodeId,
  readOnly,
  onSelectNode,
  onEditNode,
  onAddChild,
  onToggleCollapse,
}) => {
  const [hoveredNodeId, setHoveredNodeId] = useState<string | null>(null);

  const palette = useMemo(() => getMindmapPalette(isDark), [isDark]);
  const computed = useMemo(
    () => computeMindmapLayout(element.root, element.layout, fontFamily, isDark),
    [element.root, element.layout, fontFamily, isDark]
  );

  return (
    <Group>
      {/* 透明底板：便于在思维导图空白处点击或拖拽整体 */}
      <Rect
        x={0}
        y={0}
        width={computed.width}
        height={computed.height}
        fill="transparent"
        stroke={isSelected && !selectedNodeId ? selectionColor : 'transparent'}
        strokeWidth={isSelected && !selectedNodeId ? 1.5 : 0}
        dash={isSelected && !selectedNodeId ? [4, 4] : undefined}
        cornerRadius={10}
      />

      {/* 连线层 */}
      {computed.edges.map((edge, idx) => (
        <Path
          key={idx}
          data={edge.pathD}
          stroke={edge.stroke}
          strokeWidth={edge.strokeWidth}
          lineCap="round"
          lineJoin="round"
          listening={false}
        />
      ))}

      {/* 节点层 */}
      {computed.nodes.map((node) => {
        const isNodeSelected = isSelected && selectedNodeId === node.id;
        const isNodeHovered = hoveredNodeId === node.id;
        const isEditingThis = editingNodeId === node.id;
        const branch =
          palette.branches[Math.max(0, node.branchIndex) % palette.branches.length]!;

        let boxFill = 'transparent';
        let boxStroke = 'transparent';
        let boxStrokeWidth = 0;
        let cornerRadius = 5;
        let textFill = palette.leafText;

        if (node.depth === 0) {
          boxFill = palette.rootFill;
          boxStroke = isNodeSelected ? selectionColor : 'transparent';
          boxStrokeWidth = isNodeSelected ? 2.5 : 0;
          cornerRadius = 8;
          textFill = palette.rootText;
        } else if (node.depth === 1) {
          boxFill = branch.fill;
          boxStroke = isNodeSelected ? selectionColor : branch.stroke;
          boxStrokeWidth = isNodeSelected ? 2 : 1.25;
          cornerRadius = 6;
          textFill = branch.text;
        } else {
          boxFill = isNodeSelected
            ? isDark
              ? 'rgba(59, 130, 246, 0.16)'
              : 'rgba(37, 99, 235, 0.08)'
            : isNodeHovered
              ? isDark
                ? 'rgba(148, 163, 184, 0.14)'
                : 'rgba(15, 23, 42, 0.05)'
              : 'transparent';
          boxStroke = isNodeSelected
            ? selectionColor
            : isNodeHovered
              ? branch.stroke
              : 'transparent';
          boxStrokeWidth = isNodeSelected ? 1.75 : isNodeHovered ? 1 : 0;
          cornerRadius = 5;
          textFill = palette.leafText;
        }

        const actionDir = getActionDirection(node, element.layout);
        const showCollapseBtn =
          node.childCount > 0 && (node.collapsed || isNodeHovered || isNodeSelected);
        const showAddBtn = !readOnly && !node.collapsed && (isNodeSelected || isNodeHovered);

        let collapsePos = { x: node.w + 10, y: node.h / 2 };
        let addPos = { x: node.w + (showCollapseBtn ? 28 : 12), y: node.h / 2 };
        if (actionDir === 'left') {
          collapsePos = { x: -10, y: node.h / 2 };
          addPos = { x: -(showCollapseBtn ? 28 : 12), y: node.h / 2 };
        } else if (actionDir === 'bottom') {
          collapsePos = { x: node.w / 2, y: node.h + 10 };
          addPos = { x: node.w / 2, y: node.h + (showCollapseBtn ? 28 : 12) };
        }

        return (
          <Group
            key={node.id}
            x={node.x}
            y={node.y}
            onMouseEnter={(e) => {
              setHoveredNodeId(node.id);
              const stage = e.target.getStage();
              if (stage) stage.container().style.cursor = 'pointer';
            }}
            onMouseLeave={(e) => {
              setHoveredNodeId((prev) => (prev === node.id ? null : prev));
              const stage = e.target.getStage();
              if (stage) stage.container().style.cursor = 'default';
            }}
            onClick={(e) => {
              e.cancelBubble = true;
              onSelectNode(node.id, e.evt.shiftKey);
            }}
            onDblClick={(e) => {
              e.cancelBubble = true;
              if (!readOnly) onEditNode(node.id);
            }}
          >
            {/* 节点主体 */}
            <Rect
              x={0}
              y={0}
              width={node.w}
              height={node.h}
              fill={boxFill}
              stroke={boxStroke}
              strokeWidth={boxStrokeWidth}
              cornerRadius={cornerRadius}
              shadowColor={node.depth === 0 ? 'rgba(15, 23, 42, 0.14)' : undefined}
              shadowBlur={node.depth === 0 ? 8 : 0}
              shadowOffsetY={node.depth === 0 ? 2 : 0}
            />

            {/* 节点文本 */}
            {!isEditingThis && (
              <KonvaText
                x={0}
                y={0}
                width={node.w}
                height={node.h}
                text={node.text || '主题'}
                fontSize={node.fontSize}
                fontStyle={node.fontWeight === '600' || node.fontWeight === '500' ? 'bold' : 'normal'}
                fontFamily={fontFamily}
                fill={textFill}
                align="center"
                verticalAlign="middle"
                lineHeight={node.lineHeight / node.fontSize}
                listening={false}
              />
            )}

            {/* 折叠 / 展开徽章 */}
            {showCollapseBtn && (
              <Group
                x={collapsePos.x}
                y={collapsePos.y}
                onMouseDown={(e) => {
                  e.cancelBubble = true;
                }}
                onClick={(e) => {
                  e.cancelBubble = true;
                  onToggleCollapse(node.id);
                }}
              >
                <Circle
                  radius={8.5}
                  fill={node.collapsed ? selectionColor : isDark ? '#1E293B' : '#FFFFFF'}
                  stroke={node.collapsed ? selectionColor : branch.stroke}
                  strokeWidth={1.25}
                />
                <KonvaText
                  x={-8.5}
                  y={-8.5}
                  width={17}
                  height={17}
                  text={node.collapsed ? String(node.hiddenCount) : '−'}
                  fontSize={node.collapsed ? 9.5 : 12}
                  fontStyle="bold"
                  fontFamily={fontFamily}
                  fill={node.collapsed ? '#FFFFFF' : isDark ? '#E2E8F0' : '#475569'}
                  align="center"
                  verticalAlign="middle"
                  listening={false}
                />
              </Group>
            )}

            {/* 快捷添加子节点（+）按钮 */}
            {showAddBtn && (
              <Group
                x={addPos.x}
                y={addPos.y}
                onMouseDown={(e) => {
                  e.cancelBubble = true;
                }}
                onClick={(e) => {
                  e.cancelBubble = true;
                  onAddChild(node.id);
                }}
              >
                <Circle
                  radius={8.5}
                  fill={selectionColor}
                  shadowColor="rgba(15, 23, 42, 0.2)"
                  shadowBlur={4}
                  shadowOffsetY={1}
                />
                <KonvaText
                  x={-8.5}
                  y={-8.5}
                  width={17}
                  height={17}
                  text="+"
                  fontSize={13}
                  fontStyle="bold"
                  fontFamily={fontFamily}
                  fill="#FFFFFF"
                  align="center"
                  verticalAlign="middle"
                  listening={false}
                />
              </Group>
            )}
          </Group>
        );
      })}
    </Group>
  );
};
