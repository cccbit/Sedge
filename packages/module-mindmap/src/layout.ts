/// <reference path="./d3-flextree.d.ts" />
import { t } from '@sedge/i18n';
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
  depth: number;
}

export interface LayoutedBoundary {
  id: string;
  nodeId: string;
  label?: string;
  color: string;
  x: number;
  y: number;
  width: number;
  height: number;
}

export interface LayoutedSummary {
  id: string;
  parentId: string;
  text: string;
  side: 'right' | 'left' | 'down';
  branchColor: string;
  /** 大括号包围区间与概要标签卡片位置 */
  braceX: number;
  braceY: number;
  braceWidth: number;
  braceHeight: number;
  labelX: number;
  labelY: number;
}

export interface MindmapLayoutResult {
  nodes: LayoutedMindmapNode[];
  edges: LayoutedMindmapEdge[];
  nodeMap: Map<string, LayoutedMindmapNode>;
  boundaries: LayoutedBoundary[];
  summaries: LayoutedSummary[];
}

/**
 * 根据多行中英文文本、待办框、标记、标签与徽标估算节点盒模型尺寸。
 * 当 DOM 真实测量尺寸可用时优先采用 DOM 真实尺寸，杜绝节点重叠。
 */
export function estimateNodeSize(
  node: MindmapNode,
  depth: number,
  measured?: MeasuredSize
): MeasuredSize {
  if (measured && measured.width > 24 && measured.height > 20) {
    return {
      width: Math.ceil(measured.width),
      height: Math.ceil(measured.height),
    };
  }
  const fontSize = node.style?.fontSize ?? (depth === 0 ? 15 : depth === 1 ? 13.5 : 13);
  const scale = fontSize / 13.5;
  const maxTextWidth = 240;
  const lines = (node.text || t('mindmap:node.inputPlaceholder')).split('\n');
  let maxVisualWidth = 0;
  let totalLines = 0;

  for (const line of lines) {
    let w = 0;
    for (const ch of line) {
      w += (/[\u4e00-\u9fff\u3000-\u303f\uff00-\uffef]/.test(ch) ? 14.5 : 8.2) * scale;
    }
    const wrappedLines = Math.max(1, Math.ceil(w / maxTextWidth));
    totalLines += wrappedLines;
    maxVisualWidth = Math.max(maxVisualWidth, Math.min(maxTextWidth, w));
  }

  const hasExplicitBox = Boolean(
    node.style?.fillColor || node.style?.borderColor || node.style?.shape
  );
  const isPlainTextNode = depth >= 2 && !hasExplicitBox;
  const paddingX = depth === 0 ? 40 : depth === 1 ? 28 : isPlainTextNode ? 18 : 28;
  const paddingY = depth === 0 ? 22 : depth === 1 ? 18 : isPlainTextNode ? 10 : 18;
  const lineH = Math.ceil(fontSize * 1.375);

  const inlinePrefixWidth =
    (node.task ? 22 : 0) + (node.markers && node.markers.length > 0 ? node.markers.length * 20 + 4 : 0);

  const hasBottomMeta = Boolean(
    node.docLink || node.externalUrl || (node.tags && node.tags.length > 0)
  );
  const metaHeight = hasBottomMeta ? 22 : 0;
  let noteHeight = 0;
  let noteWidth = 0;
  if (node.note?.trim()) {
    const noteLines = node.note.trim().split('\n');
    let totalNoteLines = 0;
    for (const line of noteLines) {
      let w = 0;
      for (const ch of line) {
        w += /[\u4e00-\u9fff\u3000-\u303f\uff00-\uffef]/.test(ch) ? 12 : 6.8;
      }
      totalNoteLines += Math.max(1, Math.ceil(w / maxTextWidth));
      noteWidth = Math.max(noteWidth, Math.min(maxTextWidth, w) + 12);
    }
    noteHeight = 6 + totalNoteLines * 17;
  }
  const metaMinWidth =
    (node.docLink ? 46 : 0) +
    (node.externalUrl ? 46 : 0) +
    (node.tags ? node.tags.reduce((acc, t) => acc + Math.min(80, t.length * 10 + 18), 0) : 0);

  return {
    width: Math.max(
      depth === 0 ? 64 : 40,
      Math.min(
        320,
        Math.ceil(Math.max(maxVisualWidth + inlinePrefixWidth, noteWidth, metaMinWidth) + paddingX)
      )
    ),
    height: Math.max(
      depth === 0 ? 44 : depth === 1 ? 36 : isPlainTextNode ? 28 : 36,
      totalLines * lineH + paddingY + noteHeight + metaHeight
    ),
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

function countVisibleSubtreeNodes(
  doc: MindmapDocumentV1,
  nodeId: string,
  visited = new Set<string>()
): number {
  if (visited.has(nodeId)) return 0;
  const node = doc.nodes[nodeId];
  if (!node) return 0;
  visited.add(nodeId);
  if (node.collapsed) return 1;
  let total = 1;
  for (const cid of node.childrenIds) {
    total += countVisibleSubtreeNodes(doc, cid, visited);
  }
  return total;
}

const RAINBOW_BRANCH_COLORS = [
  '#EF4444',
  '#F97316',
  '#EAB308',
  '#22C55E',
  '#3B82F6',
  '#8B5CF6',
  '#EC4899',
];

function buildSubtreeDatum(
  doc: MindmapDocumentV1,
  nodeId: string,
  depth: number,
  branchColor: string,
  preset: ReturnType<typeof getMindmapColorPreset>,
  measuredSizes?: Record<string, MeasuredSize>,
  allowedRootChildren?: Set<string>,
  visited: Set<string> = new Set()
): TreeDatum | null {
  if (visited.has(nodeId)) return null;
  const node = doc.nodes[nodeId];
  if (!node) return null;
  visited.add(nodeId);
  const size = estimateNodeSize(node, depth, measuredSizes?.[nodeId]);
  const resolvedColor = node.branchColor || branchColor;

  const children: TreeDatum[] = [];
  if (!node.collapsed) {
    node.childrenIds.forEach((cid, idx) => {
      if (depth === 0 && allowedRootChildren && !allowedRootChildren.has(cid)) return;
      const childColor =
        depth === 0
          ? doc.rainbowLines
            ? RAINBOW_BRANCH_COLORS[idx % RAINBOW_BRANCH_COLORS.length]!
            : doc.branchLineColor ||
              doc.nodes[cid]?.branchColor ||
              preset.branches[idx % preset.branches.length]!
          : resolvedColor;
      const sub = buildSubtreeDatum(
        doc,
        cid,
        depth + 1,
        childColor,
        preset,
        measuredSizes,
        undefined,
        visited
      );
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
 * 收集某节点及其所有可见后代的布局包围盒
 */
function computeSubtreeBounds(
  doc: MindmapDocumentV1,
  nodeIds: readonly string[],
  nodeMap: Map<string, LayoutedMindmapNode>
): { minX: number; minY: number; maxX: number; maxY: number } | null {
  let minX = Infinity;
  let minY = Infinity;
  let maxX = -Infinity;
  let maxY = -Infinity;
  const visited = new Set<string>();
  const stack = [...nodeIds];

  while (stack.length > 0) {
    const id = stack.pop()!;
    if (visited.has(id)) continue;
    visited.add(id);
    const ln = nodeMap.get(id);
    if (!ln) continue;
    minX = Math.min(minX, ln.x);
    minY = Math.min(minY, ln.y);
    maxX = Math.max(maxX, ln.x + ln.width);
    maxY = Math.max(maxY, ln.y + ln.height);
    const node = doc.nodes[id];
    if (node && !node.collapsed) {
      for (const cid of node.childrenIds) {
        stack.push(cid);
      }
    }
  }

  if (!Number.isFinite(minX)) return null;
  return { minX, minY, maxX, maxY };
}

/**
 * 基于 d3-flextree 的思维导图自动布局管线：
 * 支持 logic-right（向右逻辑图）、logic-left（向左逻辑图）、balanced（左右平衡图）、
 * org-down（向下组织架构图）、tree-right（向右目录树图）。
 */
export function computeMindmapLayout(
  doc: MindmapDocumentV1,
  measuredSizes?: Record<string, MeasuredSize>,
  focusRootId?: string
): MindmapLayoutResult {
  const effectiveRootId =
    focusRootId && doc.nodes[focusRootId] ? focusRootId : doc.rootId;
  const root = doc.nodes[effectiveRootId];
  if (!root) {
    return { nodes: [], edges: [], nodeMap: new Map(), boundaries: [], summaries: [] };
  }

  const preset = getMindmapColorPreset(doc.colorPresetId);
  const outNodes: LayoutedMindmapNode[] = [];
  const outEdges: LayoutedMindmapEdge[] = [];
  const nodeMap = new Map<string, LayoutedMindmapNode>();

  const densityScale =
    doc.layoutDensity === 'compact' ? 0.68 : doc.layoutDensity === 'relaxed' ? 1.4 : 1;
  const H_GAP = Math.round(58 * densityScale);
  const V_GAP = Math.round(16 * densityScale);

  if (doc.layout === 'org-down') {
    const datum = buildSubtreeDatum(doc, effectiveRootId, 0, preset.rootBg, preset, measuredSizes);
    if (datum) {
      const orgPadX = Math.round(26 * densityScale);
      const orgPadY = Math.round(56 * densityScale);
      const orgSpacing = Math.round(16 * densityScale);
      const layoutEngine = flextree<TreeDatum>({
        nodeSize: (n) => [n.data.width + orgPadX, n.data.height + orgPadY],
        spacing: () => orgSpacing,
      });
      const hierarchyRoot = layoutEngine.hierarchy(datum);
      layoutEngine(hierarchyRoot);

      hierarchyRoot.each((item) => {
        const d = item.data;
        const entry: LayoutedMindmapNode = {
          id: d.id,
          node: doc.nodes[d.id]!,
          x: Math.round(item.x - d.width / 2),
          y: Math.round(item.y),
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
            depth: d.depth,
          });
        }
      });
    }
  } else if (doc.layout === 'tree-right') {
    // 目录树布局：父节点在上方，子节点向右缩进垂直排列，左侧留出 L 型树干通道
    const INDENT_X = Math.round(44 * Math.max(0.82, densityScale));
    const ROW_GAP = Math.round(14 * densityScale);
    let cursorY = 0;

    const walkTree = (
      nodeId: string,
      depth: number,
      branchColor: string,
      parentId: string | null,
      visited: Set<string>
    ) => {
      if (visited.has(nodeId)) return;
      const node = doc.nodes[nodeId];
      if (!node) return;
      visited.add(nodeId);

      const resolvedColor = node.branchColor || branchColor;
      const size = estimateNodeSize(node, depth, measuredSizes?.[nodeId]);
      const x = depth * INDENT_X;
      const y = cursorY;
      cursorY += size.height + ROW_GAP;

      const entry: LayoutedMindmapNode = {
        id: nodeId,
        node,
        x: Math.round(x),
        y: Math.round(y),
        width: size.width,
        height: size.height,
        depth,
        side: depth === 0 ? 'root' : 'right',
        branchColor: resolvedColor,
      };
      outNodes.push(entry);
      nodeMap.set(nodeId, entry);

      if (parentId) {
        outEdges.push({
          id: `${parentId}->${nodeId}`,
          source: parentId,
          target: nodeId,
          branchColor: resolvedColor,
          side: 'right',
          depth,
        });
      }

      if (!node.collapsed) {
        node.childrenIds.forEach((cid, idx) => {
          const childColor =
            depth === 0
              ? doc.rainbowLines
                ? RAINBOW_BRANCH_COLORS[idx % RAINBOW_BRANCH_COLORS.length]!
                : doc.branchLineColor ||
                  doc.nodes[cid]?.branchColor ||
                  preset.branches[idx % preset.branches.length]!
              : resolvedColor;
          walkTree(cid, depth + 1, childColor, nodeId, visited);
        });
      }
    };

    walkTree(effectiveRootId, 0, preset.rootBg, null, new Set());
  } else {
    // 横向布局辅助函数（向右侧或向左侧展开）
    const runHorizontalHalf = (
      direction: 'right' | 'left',
      allowedRootChildren?: Set<string>,
      includeRoot = true
    ) => {
      const datum = buildSubtreeDatum(
        doc,
        effectiveRootId,
        0,
        preset.rootBg,
        preset,
        measuredSizes,
        allowedRootChildren
      );
      if (!datum) return;

      const hSpacing = Math.round(10 * densityScale);
      const layoutEngine = flextree<TreeDatum>({
        nodeSize: (n) => [n.data.height + V_GAP, n.data.width + H_GAP],
        spacing: () => hSpacing,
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
            depth: d.depth,
          });
        }
      });
    };

    if (doc.layout === 'logic-right') {
      runHorizontalHalf('right', undefined, true);
    } else if (doc.layout === 'logic-left') {
      runHorizontalHalf('left', undefined, true);
    } else {
      // balanced 左右平衡分布：
      // 1) 优先尊重节点显式指定的 side 属性（避免拖拽重排时意外跳边）
      // 2) 未指定 side 的节点按子树体量贪心分配至较轻一侧（同权重优先放右侧，保证 2 分支时 n1 右、n2 左）
      const rightSet = new Set<string>();
      const leftSet = new Set<string>();
      let rightWeight = 0;
      let leftWeight = 0;

      for (const cid of root.childrenIds) {
        const child = doc.nodes[cid];
        if (!child) continue;
        const weight = countVisibleSubtreeNodes(doc, cid);
        if (child.side === 'right') {
          rightSet.add(cid);
          rightWeight += weight;
        } else if (child.side === 'left') {
          leftSet.add(cid);
          leftWeight += weight;
        }
      }

      for (const cid of root.childrenIds) {
        const child = doc.nodes[cid];
        if (!child || child.side) continue;
        const weight = countVisibleSubtreeNodes(doc, cid);
        if (rightWeight <= leftWeight) {
          rightSet.add(cid);
          rightWeight += weight;
        } else {
          leftSet.add(cid);
          leftWeight += weight;
        }
      }

      runHorizontalHalf('right', rightSet, true);
      if (leftSet.size > 0) {
        runHorizontalHalf('left', leftSet, false);
      }
    }
  }

  // 计算外框包围盒
  const boundaries: LayoutedBoundary[] = [];
  for (const b of doc.boundaries ?? []) {
    const ln = nodeMap.get(b.nodeId);
    if (!ln) continue;
    const bounds = computeSubtreeBounds(doc, [b.nodeId], nodeMap);
    if (!bounds) continue;
    const padX = 16;
    const padTop = b.label ? 28 : 14;
    const padBottom = 14;
    boundaries.push({
      id: b.id,
      nodeId: b.nodeId,
      label: b.label,
      color: b.color || ln.branchColor,
      x: Math.round(bounds.minX - padX),
      y: Math.round(bounds.minY - padTop),
      width: Math.round(bounds.maxX - bounds.minX + padX * 2),
      height: Math.round(bounds.maxY - bounds.minY + padTop + padBottom),
    });
  }

  // 计算概要大括号与概要标签坐标
  const summaries: LayoutedSummary[] = [];
  for (const s of doc.summaries ?? []) {
    const parent = doc.nodes[s.parentId];
    const parentLn = nodeMap.get(s.parentId);
    if (!parent || !parentLn || parent.collapsed) continue;
    const slice = parent.childrenIds.slice(s.startIndex, s.endIndex + 1);
    if (slice.length === 0) continue;
    const firstLn = nodeMap.get(slice[0]!);
    if (!firstLn) continue;
    const bounds = computeSubtreeBounds(doc, slice, nodeMap);
    if (!bounds) continue;

    const side: 'right' | 'left' | 'down' =
      firstLn.side === 'left' ? 'left' : firstLn.side === 'down' ? 'down' : 'right';

    if (side === 'down') {
      const braceY = Math.round(bounds.maxY + 14);
      summaries.push({
        id: s.id,
        parentId: s.parentId,
        text: s.text,
        side,
        branchColor: firstLn.branchColor,
        braceX: Math.round(bounds.minX),
        braceY,
        braceWidth: Math.max(24, Math.round(bounds.maxX - bounds.minX)),
        braceHeight: 16,
        labelX: Math.round((bounds.minX + bounds.maxX) / 2 - 48),
        labelY: braceY + 22,
      });
    } else if (side === 'left') {
      const braceX = Math.round(bounds.minX - 24);
      summaries.push({
        id: s.id,
        parentId: s.parentId,
        text: s.text,
        side,
        branchColor: firstLn.branchColor,
        braceX,
        braceY: Math.round(bounds.minY),
        braceWidth: 16,
        braceHeight: Math.max(24, Math.round(bounds.maxY - bounds.minY)),
        labelX: braceX - 116,
        labelY: Math.round((bounds.minY + bounds.maxY) / 2 - 16),
      });
    } else {
      const braceX = Math.round(bounds.maxX + 12);
      summaries.push({
        id: s.id,
        parentId: s.parentId,
        text: s.text,
        side,
        branchColor: firstLn.branchColor,
        braceX,
        braceY: Math.round(bounds.minY),
        braceWidth: 16,
        braceHeight: Math.max(24, Math.round(bounds.maxY - bounds.minY)),
        labelX: braceX + 24,
        labelY: Math.round((bounds.minY + bounds.maxY) / 2 - 16),
      });
    }
  }

  return { nodes: outNodes, edges: outEdges, nodeMap, boundaries, summaries };
}

/**
 * 纯几何近邻回退查找（用于跨分支边界时平滑跳转）
 */
function findSpatialFallback(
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

/**
 * 树语义优先的方向键导航（对齐 XMind / 飞书直觉）：
 * - 向展开方向按方向键进入第一个可见子节点
 * - 向父级方向按方向键回到父节点
 * - 正交方向在同级兄弟间上下/左右切换，到达兄弟边界时回退到几何近邻实现跨分支漫游
 */
export function findDirectionalNeighbor(
  layout: MindmapLayoutResult,
  currentId: string,
  direction: 'ArrowUp' | 'ArrowDown' | 'ArrowLeft' | 'ArrowRight'
): string | null {
  const cur = layout.nodeMap.get(currentId);
  if (!cur) return null;

  // 从布局边建立父子映射（仅包含当前可见节点）
  const parentOf = new Map<string, string>();
  const childrenOf = new Map<string, string[]>();
  for (const e of layout.edges) {
    parentOf.set(e.target, e.source);
    const list = childrenOf.get(e.source);
    if (list) list.push(e.target);
    else childrenOf.set(e.source, [e.target]);
  }

  const parentId = parentOf.get(currentId) ?? null;
  const visibleChildren = childrenOf.get(currentId) ?? [];

  // 向下组织架构图：Down 进子节点，Up 回父节点，Left/Right 切兄弟
  const isOrgDown =
    cur.side === 'down' ||
    (cur.side === 'root' && visibleChildren.some((cid) => layout.nodeMap.get(cid)?.side === 'down'));

  if (isOrgDown) {
    if (direction === 'ArrowDown') {
      return visibleChildren[0] ?? null;
    }
    if (direction === 'ArrowUp') {
      return parentId;
    }
    if (parentId) {
      const siblings = childrenOf.get(parentId) ?? [];
      const idx = siblings.indexOf(currentId);
      if (direction === 'ArrowLeft' && idx > 0) return siblings[idx - 1]!;
      if (direction === 'ArrowRight' && idx >= 0 && idx < siblings.length - 1) {
        return siblings[idx + 1]!;
      }
    }
    return findSpatialFallback(layout, currentId, direction);
  }

  // 根节点（横向布局 / 左右平衡图）
  if (cur.side === 'root') {
    if (direction === 'ArrowRight') {
      const rightChildren = visibleChildren.filter(
        (cid) => layout.nodeMap.get(cid)?.side === 'right'
      );
      return rightChildren[0] ?? null;
    }
    if (direction === 'ArrowLeft') {
      const leftChildren = visibleChildren.filter(
        (cid) => layout.nodeMap.get(cid)?.side === 'left'
      );
      return leftChildren[0] ?? null;
    }
    return findSpatialFallback(layout, currentId, direction);
  }

  // 右侧或左侧分支
  const isLeft = cur.side === 'left';
  if ((!isLeft && direction === 'ArrowRight') || (isLeft && direction === 'ArrowLeft')) {
    return visibleChildren[0] ?? null;
  }
  if ((!isLeft && direction === 'ArrowLeft') || (isLeft && direction === 'ArrowRight')) {
    return parentId;
  }

  // ArrowUp / ArrowDown：在同侧同父兄弟之间切换
  if (parentId && (direction === 'ArrowUp' || direction === 'ArrowDown')) {
    const siblings = (childrenOf.get(parentId) ?? []).filter(
      (cid) => layout.nodeMap.get(cid)?.side === cur.side
    );
    const idx = siblings.indexOf(currentId);
    if (direction === 'ArrowUp' && idx > 0) return siblings[idx - 1]!;
    if (direction === 'ArrowDown' && idx >= 0 && idx < siblings.length - 1) {
      return siblings[idx + 1]!;
    }
  }

  return findSpatialFallback(layout, currentId, direction);
}
