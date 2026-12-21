/// <reference path="./d3-flextree.d.ts" />
import { flextree } from 'd3-flextree';
import { getMindmapColorPreset } from './model';
import type { MindmapDocumentV1, MindmapNode } from './types';

export interface MeasuredSize {
  width: number;
  height: number;
}

export interface LayoutedMindmapNode {
  id: string;
  node: MindmapNode;
  x: number;
  y: number;
  width: number;
  height: number;
  depth: number;
  side: 'root' | 'right' | 'left' | 'down';
  branchColor: string;
}

export interface LayoutedMindmapEdge {
  id: string;
  source: string;
  target: string;
  branchColor: string;
  side: 'right' | 'left' | 'down';
}

export interface MindmapLayoutResult {
  nodes: LayoutedMindmapNode[];
  edges: LayoutedMindmapEdge[];
  nodeMap: Map<string, LayoutedMindmapNode>;
}

/**
 * 根据多行中英文文本估算节点盒模型尺寸（当 DOM 真实测量尺寸可用时优先采用 DOM 尺寸）
 */
export function estimateNodeSize(
  node: MindmapNode,
  depth: number,
  measured?: MeasuredSize
): MeasuredSize {
  if (measured && measured.width > 40 && measured.height > 24) {
    return measured;
  }
  const lines = (node.text || '节点').split('\n');
  let maxVisualWidth = 0;
  let totalLines = 0;

  for (const line of lines) {
    let w = 0;
    for (const ch of line) {
      w += /[\u4e00-\u9fff\u3000-\u303f\uff00-\uffef]/.test(ch) ? 14.5 : 8.2;
    }
    const wrappedLines = Math.max(1, Math.ceil(w / 220));
    totalLines += wrappedLines;
    maxVisualWidth = Math.max(maxVisualWidth, Math.min(220, w));
  }

  const paddingX = depth === 0 ? 40 : 28;
  const paddingY = depth === 0 ? 22 : 16;
  const lineH = depth === 0 ? 24 : 20;
  const extraBadges = (node.note ? 18 : 0) + (node.docLink ? 22 : 0);

  return {
    width: Math.max(depth === 0 ? 140 : 96, Math.min(280, Math.ceil(maxVisualWidth + paddingX + extraBadges))),
    height: Math.max(depth === 0 ? 46 : 36, totalLines * lineH + paddingY),
  };
}

interface TreeDatum {
  id: string;
  width: number;
  height: number;
  depth: number;
  branchColor: string;
  children?: TreeDatum[];
}

function buildSubtreeDatum(
  doc: MindmapDocumentV1,
  nodeId: string,
  depth: number,
  branchColor: string,
  measuredSizes?: Record<string, MeasuredSize>,
  allowedRootChildren?: Set<string>,
  visited: Set<string> = new Set()
): TreeDatum | null {
  if (visited.has(nodeId)) return null;
  const node = doc.nodes[nodeId];
  if (!node) return null;
  visited.add(nodeId);
  const size = estimateNodeSize(node, depth, measuredSizes?.[nodeId]);
  const preset = getMindmapColorPreset(doc.colorPresetId);
  const resolvedColor = node.branchColor || branchColor;

  const children: TreeDatum[] = [];
  if (!node.collapsed) {
    node.childrenIds.forEach((cid, idx) => {
      if (depth === 0 && allowedRootChildren && !allowedRootChildren.has(cid)) return;
      const childColor =
        depth === 0
          ? doc.nodes[cid]?.branchColor || preset.branches[idx % preset.branches.length]!
          : resolvedColor;
      const sub = buildSubtreeDatum(doc, cid, depth + 1, childColor, measuredSizes, undefined, visited);
      if (sub) children.push(sub);
    });
  }

  return {
    id: nodeId,
    width: size.width,
    height: size.height,
    depth,
    branchColor: resolvedColor,
    children: children.length > 0 ? children : undefined,
  };
}

/**
 * 基于 d3-flextree 的思维导图自动布局管线：
 * 支持 logic-right（逻辑向右图）、balanced（左右平衡分布图）、org-down（向下组织架构图）。
 */
export function computeMindmapLayout(
  doc: MindmapDocumentV1,
  measuredSizes?: Record<string, MeasuredSize>
): MindmapLayoutResult {
  const root = doc.nodes[doc.rootId];
  if (!root) {
    return { nodes: [], edges: [], nodeMap: new Map() };
  }

  const preset = getMindmapColorPreset(doc.colorPresetId);
  const outNodes: LayoutedMindmapNode[] = [];
  const outEdges: LayoutedMindmapEdge[] = [];
  const nodeMap = new Map<string, LayoutedMindmapNode>();

  const H_GAP = 56;
  const V_GAP = 16;

  if (doc.layout === 'org-down') {
    const datum = buildSubtreeDatum(doc, doc.rootId, 0, preset.rootBg, measuredSizes);
    if (!datum) return { nodes: [], edges: [], nodeMap };

    const layoutEngine = flextree<TreeDatum>({
      nodeSize: (n) => [n.data.width + 24, n.data.height + 54],
      spacing: () => 16,
    });
    const hierarchyRoot = layoutEngine.hierarchy(datum);
    layoutEngine(hierarchyRoot);

    hierarchyRoot.each((item) => {
      const d = item.data;
      const x = item.x - d.width / 2;
      const y = item.y;
      const entry: LayoutedMindmapNode = {
        id: d.id,
        node: doc.nodes[d.id]!,
        x,
        y,
        width: d.width,
        height: d.height,
        depth: d.depth,
        side: d.depth === 0 ? 'root' : 'down',
        branchColor: d.branchColor,
      };
      outNodes.push(entry);
      nodeMap.set(d.id, entry);
      if (item.parent) {
        outEdges.push({
          id: `${item.parent.data.id}->${d.id}`,
          source: item.parent.data.id,
          target: d.id,
          branchColor: d.branchColor,
          side: 'down',
        });
      }
    });

    return { nodes: outNodes, edges: outEdges, nodeMap };
  }

  // 横向布局辅助函数（向右侧或向左侧展开）
  const runHorizontalHalf = (
    direction: 'right' | 'left',
    allowedRootChildren?: Set<string>,
    includeRoot = true
  ) => {
    const datum = buildSubtreeDatum(
      doc,
      doc.rootId,
      0,
      preset.rootBg,
      measuredSizes,
      allowedRootChildren
    );
    if (!datum) return;

    // d3-flextree 纵向为 y、横向为 x；转置后以 height 作为节点主跨度、width 作为深度跨度
    const layoutEngine = flextree<TreeDatum>({
      nodeSize: (n) => [n.data.height + V_GAP, n.data.width + H_GAP],
      spacing: () => 10,
    });
    const hierarchyRoot = layoutEngine.hierarchy(datum);
    layoutEngine(hierarchyRoot);

    const rootTreeY = hierarchyRoot.x;

    hierarchyRoot.each((item) => {
      const d = item.data;
      if (d.depth === 0 && !includeRoot) return;

      const worldY = item.x - rootTreeY - d.height / 2;
      const worldX =
        d.depth === 0
          ? -d.width / 2
          : direction === 'right'
            ? item.y - datum.width / 2
            : -(item.y - datum.width / 2) - d.width;

      const entry: LayoutedMindmapNode = {
        id: d.id,
        node: doc.nodes[d.id]!,
        x: Math.round(worldX),
        y: Math.round(worldY),
        width: d.width,
        height: d.height,
        depth: d.depth,
        side: d.depth === 0 ? 'root' : direction,
        branchColor: d.branchColor,
      };
      outNodes.push(entry);
      nodeMap.set(d.id, entry);

      if (item.parent) {
        outEdges.push({
          id: `${item.parent.data.id}->${d.id}`,
          source: item.parent.data.id,
          target: d.id,
          branchColor: d.branchColor,
          side: direction,
        });
      }
    });
  };

  if (doc.layout === 'logic-right') {
    runHorizontalHalf('right', undefined, true);
  } else {
    // balanced 左右平衡分布：偶数位一级分支向右，奇数位一级分支向左
    const rightSet = new Set<string>();
    const leftSet = new Set<string>();
    root.childrenIds.forEach((cid, idx) => {
      if (idx % 2 === 0) rightSet.add(cid);
      else leftSet.add(cid);
    });
    runHorizontalHalf('right', rightSet, true);
    if (leftSet.size > 0) {
      runHorizontalHalf('left', leftSet, false);
    }
  }

  return { nodes: outNodes, edges: outEdges, nodeMap };
}

/**
 * 方向键空间焦点导航：依据节点当前几何位置查找最近的上下左右邻接节点
 */
export function findDirectionalNeighbor(
  layout: MindmapLayoutResult,
  currentId: string,
  direction: 'ArrowUp' | 'ArrowDown' | 'ArrowLeft' | 'ArrowRight'
): string | null {
  const cur = layout.nodeMap.get(currentId);
  if (!cur) return null;

  const cx = cur.x + cur.width / 2;
  const cy = cur.y + cur.height / 2;

  let bestId: string | null = null;
  let bestScore = Infinity;

  for (const candidate of layout.nodes) {
    if (candidate.id === currentId) continue;
    const tx = candidate.x + candidate.width / 2;
    const ty = candidate.y + candidate.height / 2;
    const dx = tx - cx;
    const dy = ty - cy;

    if (direction === 'ArrowRight' && dx <= 12) continue;
    if (direction === 'ArrowLeft' && dx >= -12) continue;
    if (direction === 'ArrowDown' && dy <= 10) continue;
    if (direction === 'ArrowUp' && dy >= -10) continue;

    // 对正交偏离施加更高权重，使上下导航优先留在同列/同深度
    const primary =
      direction === 'ArrowLeft' || direction === 'ArrowRight' ? Math.abs(dx) : Math.abs(dy);
    const secondary =
      direction === 'ArrowLeft' || direction === 'ArrowRight' ? Math.abs(dy) : Math.abs(dx);
    const score = primary + secondary * 2.4;

    if (score < bestScore) {
      bestScore = score;
      bestId = candidate.id;
    }
  }

  return bestId;
}
