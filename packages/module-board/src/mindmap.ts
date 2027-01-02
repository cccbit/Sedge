import { t } from '@sedge/i18n';
import { renderRichSvgTextLines } from './rich-text';
import type {
  BoardMindmapElement,
  BoardRichTextProps,
  BoardTextStyleRun,
  MindmapLayoutType,
  MindmapNodeData,
} from './types';

export interface MindmapLayoutOption {
  readonly id: MindmapLayoutType;
  readonly label: string;
}

export interface MindmapLayoutGroup {
  readonly id: 'mindmap' | 'tree' | 'timeline';
  readonly title: string;
  readonly items: readonly MindmapLayoutOption[];
}

export const MINDMAP_LAYOUT_GROUPS: readonly MindmapLayoutGroup[] = [
  {
    id: 'mindmap',
    get title() {
      return t('board:mindmap.groups.mindmap');
    },
    items: [
      { id: 'right', get label() { return t('board:mindmap.layouts.right'); } },
      { id: 'left', get label() { return t('board:mindmap.layouts.left'); } },
      { id: 'down', get label() { return t('board:mindmap.layouts.down'); } },
      { id: 'both', get label() { return t('board:mindmap.layouts.both'); } },
    ],
  },
  {
    id: 'tree',
    get title() {
      return t('board:mindmap.groups.tree');
    },
    items: [
      { id: 'tree-right', get label() { return t('board:mindmap.layouts.treeRight'); } },
      { id: 'tree-left', get label() { return t('board:mindmap.layouts.treeLeft'); } },
      { id: 'tree-both', get label() { return t('board:mindmap.layouts.treeBoth'); } },
    ],
  },
  {
    id: 'timeline',
    get title() {
      return t('board:mindmap.groups.timeline');
    },
    items: [
      { id: 'timeline-h', get label() { return t('board:mindmap.layouts.timelineH'); } },
      { id: 'timeline-v', get label() { return t('board:mindmap.layouts.timelineV'); } },
    ],
  },
];

export function getMindmapLayoutLabel(layout: MindmapLayoutType): string {
  for (const group of MINDMAP_LAYOUT_GROUPS) {
    const found = group.items.find((it) => it.id === layout);
    if (found) return found.label;
  }
  return t('board:mindmap.layouts.right');
}

export function isMindmapLayoutType(value: unknown): value is MindmapLayoutType {
  return (
    value === 'right' ||
    value === 'left' ||
    value === 'down' ||
    value === 'both' ||
    value === 'tree-right' ||
    value === 'tree-left' ||
    value === 'tree-both' ||
    value === 'timeline-h' ||
    value === 'timeline-v'
  );
}

let nodeSeq = 1;
export function createMindmapNodeId(): string {
  return `mm_${Date.now().toString(36)}_${(nodeSeq++).toString(36)}_${Math.random().toString(36).slice(2, 6)}`;
}

export function createDefaultMindmapRoot(): MindmapNodeData {
  return {
    id: createMindmapNodeId(),
    text: t('board:placeholders.centerTopic'),
    children: [
      { id: createMindmapNodeId(), text: t('board:placeholders.branchTopicNumbered', { index: 1 }), children: [] },
      { id: createMindmapNodeId(), text: t('board:placeholders.branchTopicNumbered', { index: 2 }), children: [] },
      { id: createMindmapNodeId(), text: t('board:placeholders.branchTopicNumbered', { index: 3 }), children: [] },
    ],
  };
}

export function collectMindmapText(node: MindmapNodeData): string[] {
  const out: string[] = [];
  const walk = (n: MindmapNodeData) => {
    const t = n.text.trim();
    if (t) out.push(t);
    for (const c of n.children) walk(c);
  };
  walk(node);
  return out;
}

export function countMindmapDescendants(node: MindmapNodeData): number {
  let total = 0;
  for (const child of node.children) {
    total += 1 + countMindmapDescendants(child);
  }
  return total;
}

export function findMindmapNode(root: MindmapNodeData, targetId: string): MindmapNodeData | null {
  if (root.id === targetId) return root;
  for (const child of root.children) {
    const found = findMindmapNode(child, targetId);
    if (found) return found;
  }
  return null;
}

export function findMindmapParent(
  root: MindmapNodeData,
  targetId: string
): { parent: MindmapNodeData; index: number } | null {
  for (let i = 0; i < root.children.length; i++) {
    const child = root.children[i]!;
    if (child.id === targetId) return { parent: root, index: i };
    const deeper = findMindmapParent(child, targetId);
    if (deeper) return deeper;
  }
  return null;
}

export function updateMindmapNodeText(
  root: MindmapNodeData,
  targetId: string,
  text: string
): MindmapNodeData {
  if (root.id === targetId) return { ...root, text };
  return {
    ...root,
    children: root.children.map((c) => updateMindmapNodeText(c, targetId, text)),
  };
}

export type MindmapNodeStylePatch = Partial<
  BoardRichTextProps & {
    text: string;
    color?: string;
    fontSize?: number;
  }
>;

export function updateMindmapNodeProps(
  root: MindmapNodeData,
  targetId: string,
  patch: MindmapNodeStylePatch
): MindmapNodeData {
  if (root.id === targetId) return { ...root, ...patch };
  return {
    ...root,
    children: root.children.map((c) => updateMindmapNodeProps(c, targetId, patch)),
  };
}

/** 按比例等比缩放思维导图整棵树的节点字号（用于角点放大/缩小） */
export function scaleMindmapFontSizes(
  root: MindmapNodeData,
  scale: number,
  depth = 0
): MindmapNodeData {
  const defaultSize = depth === 0 ? 15 : depth === 1 ? 13.5 : 13;
  const curSize = root.fontSize ?? defaultSize;
  const nextSize = Math.max(8, Math.min(200, Math.round(curSize * scale)));
  return {
    ...root,
    fontSize: nextSize,
    children: root.children.map((c) => scaleMindmapFontSizes(c, scale, depth + 1)),
  };
}

export function toggleMindmapNodeCollapse(
  root: MindmapNodeData,
  targetId: string
): MindmapNodeData {
  if (root.id === targetId) {
    return { ...root, collapsed: !root.collapsed };
  }
  return {
    ...root,
    children: root.children.map((c) => toggleMindmapNodeCollapse(c, targetId)),
  };
}

export function addMindmapChildNode(
  root: MindmapNodeData,
  parentId: string,
  text = t('board:placeholders.subTopic')
): { root: MindmapNodeData; createdId: string } {
  const createdId = createMindmapNodeId();
  const nextChild: MindmapNodeData = { id: createdId, text, children: [] };
  const walk = (node: MindmapNodeData): MindmapNodeData => {
    if (node.id === parentId) {
      return {
        ...node,
        collapsed: false,
        children: [...node.children, nextChild],
      };
    }
    return { ...node, children: node.children.map(walk) };
  };
  return { root: walk(root), createdId };
}

export function addMindmapSiblingNode(
  root: MindmapNodeData,
  targetId: string,
  text = t('board:placeholders.branchTopic')
): { root: MindmapNodeData; createdId: string } {
  if (root.id === targetId) {
    return addMindmapChildNode(root, root.id, text);
  }
  const createdId = createMindmapNodeId();
  const nextSibling: MindmapNodeData = { id: createdId, text, children: [] };
  const walk = (node: MindmapNodeData): MindmapNodeData => {
    const idx = node.children.findIndex((c) => c.id === targetId);
    if (idx !== -1) {
      const next = [...node.children];
      next.splice(idx + 1, 0, nextSibling);
      return { ...node, children: next };
    }
    return { ...node, children: node.children.map(walk) };
  };
  return { root: walk(root), createdId };
}

export function deleteMindmapNodeById(
  root: MindmapNodeData,
  targetId: string
): { root: MindmapNodeData; fallbackSelectedId: string } {
  if (root.id === targetId) {
    return { root, fallbackSelectedId: root.id };
  }
  const parentInfo = findMindmapParent(root, targetId);
  const fallbackSelectedId = parentInfo ? parentInfo.parent.id : root.id;
  const walk = (node: MindmapNodeData): MindmapNodeData => ({
    ...node,
    children: node.children.filter((c) => c.id !== targetId).map(walk),
  });
  return { root: walk(root), fallbackSelectedId };
}

export interface MindmapPaletteEntry {
  readonly fill: string;
  readonly stroke: string;
  readonly line: string;
  readonly text: string;
}

export function getMindmapPalette(isDark: boolean): {
  rootFill: string;
  rootText: string;
  leafText: string;
  rootLine: string;
  branches: readonly MindmapPaletteEntry[];
} {
  return isDark
    ? {
        rootFill: '#F1F5F9',
        rootText: '#0F172A',
        leafText: '#E2E8F0',
        rootLine: '#64748B',
        branches: [
          { fill: '#1E3A5F', stroke: '#60A5FA', line: '#60A5FA', text: '#E2E8F0' },
          { fill: '#2E2356', stroke: '#A78BFA', line: '#A78BFA', text: '#EDE9FE' },
          { fill: '#13423C', stroke: '#2DD4BF', line: '#2DD4BF', text: '#CCFBF1' },
          { fill: '#452C0D', stroke: '#FBBF24', line: '#FBBF24', text: '#FEF3C7' },
          { fill: '#4A1D2D', stroke: '#FB7185', line: '#FB7185', text: '#FFE4E6' },
          { fill: '#1E2A5E', stroke: '#818CF8', line: '#818CF8', text: '#E0E7FF' },
        ],
      }
    : {
        rootFill: '#111827',
        rootText: '#FFFFFF',
        leafText: '#1F2937',
        rootLine: '#94A3B8',
        branches: [
          { fill: '#DCEBFF', stroke: '#7EB3F5', line: '#70B0FA', text: '#1F2937' },
          { fill: '#E8E2FF', stroke: '#B09AF7', line: '#9E8AF5', text: '#1F2937' },
          { fill: '#DDF4F0', stroke: '#72C9BC', line: '#5EC4B6', text: '#1F2937' },
          { fill: '#FEF0DC', stroke: '#F0B865', line: '#EAA94A', text: '#1F2937' },
          { fill: '#FDE4EC', stroke: '#EB97B2', line: '#E57FA0', text: '#1F2937' },
          { fill: '#E0EAFF', stroke: '#8CA8F5', line: '#7596F2', text: '#1F2937' },
        ],
      };
}

export interface MindmapPositionedNode {
  readonly id: string;
  readonly text: string;
  readonly lines: string[];
  readonly depth: number;
  readonly branchIndex: number;
  readonly x: number;
  readonly y: number;
  readonly w: number;
  readonly h: number;
  readonly fontSize: number;
  readonly fontWeight: string;
  readonly lineHeight: number;
  readonly px: number;
  readonly py: number;
  readonly color?: string;
  readonly backgroundColor?: string;
  readonly italic?: boolean;
  readonly underline?: boolean;
  readonly strikethrough?: boolean;
  readonly inlineStyles?: BoardTextStyleRun[];
  readonly blockType?: 'plain' | 'quote';
  readonly linkUrl?: string;
  readonly align: 'left' | 'center' | 'right';
  readonly side: 'left' | 'right' | 'center' | 'top' | 'bottom';
  readonly collapsed: boolean;
  readonly childCount: number;
  readonly hiddenCount: number;
}

export interface MindmapEdge {
  readonly pathD: string;
  readonly stroke: string;
  readonly strokeWidth: number;
}

export interface MindmapComputedLayout {
  readonly width: number;
  readonly height: number;
  readonly nodes: MindmapPositionedNode[];
  readonly edges: MindmapEdge[];
}

let sharedMindmapMeasureCtx: CanvasRenderingContext2D | null | undefined;

function getSharedMindmapMeasureCtx(): CanvasRenderingContext2D | null {
  if (sharedMindmapMeasureCtx !== undefined) return sharedMindmapMeasureCtx;
  if (typeof document === 'undefined') {
    sharedMindmapMeasureCtx = null;
    return null;
  }
  sharedMindmapMeasureCtx = document.createElement('canvas').getContext('2d');
  return sharedMindmapMeasureCtx;
}

function measureTextLine(text: string, fontSize: number, fontWeight: string, fontFamily: string): number {
  const sample = text || t('board:placeholders.topic');
  const ctx = getSharedMindmapMeasureCtx();
  if (ctx) {
    ctx.font = `${fontWeight} ${fontSize}px ${fontFamily}`;
    return ctx.measureText(sample).width;
  }
  let width = 0;
  for (const ch of sample) {
    width += ch.charCodeAt(0) > 255 ? fontSize : fontSize * 0.58;
  }
  return width;
}

function getNodeVisualStyle(depth: number) {
  if (depth === 0) {
    return { fontSize: 15, fontWeight: '600', px: 20, py: 10, lineHeight: 22 };
  }
  if (depth === 1) {
    return { fontSize: 13.5, fontWeight: '500', px: 14, py: 7, lineHeight: 20 };
  }
  return { fontSize: 13, fontWeight: '400', px: 10, py: 4, lineHeight: 18 };
}

function elbowH(x1: number, y1: number, x2: number, y2: number, midX: number): string {
  if (Math.abs(y2 - y1) < 0.5) {
    return `M ${x1.toFixed(1)} ${y1.toFixed(1)} L ${x2.toFixed(1)} ${y2.toFixed(1)}`;
  }
  const dy = y2 - y1;
  const dirX = x2 >= x1 ? 1 : -1;
  const signY = dy > 0 ? 1 : -1;
  const r = Math.min(8, Math.abs(midX - x1), Math.abs(x2 - midX), Math.abs(dy) / 2);
  return [
    `M ${x1.toFixed(1)} ${y1.toFixed(1)}`,
    `L ${(midX - dirX * r).toFixed(1)} ${y1.toFixed(1)}`,
    `Q ${midX.toFixed(1)} ${y1.toFixed(1)} ${midX.toFixed(1)} ${(y1 + signY * r).toFixed(1)}`,
    `L ${midX.toFixed(1)} ${(y2 - signY * r).toFixed(1)}`,
    `Q ${midX.toFixed(1)} ${y2.toFixed(1)} ${(midX + dirX * r).toFixed(1)} ${y2.toFixed(1)}`,
    `L ${x2.toFixed(1)} ${y2.toFixed(1)}`,
  ].join(' ');
}

function elbowV(x1: number, y1: number, x2: number, y2: number, midY: number): string {
  if (Math.abs(x2 - x1) < 0.5) {
    return `M ${x1.toFixed(1)} ${y1.toFixed(1)} L ${x2.toFixed(1)} ${y2.toFixed(1)}`;
  }
  const dx = x2 - x1;
  const signX = dx > 0 ? 1 : -1;
  const r = Math.min(8, Math.abs(midY - y1), Math.abs(y2 - midY), Math.abs(dx) / 2);
  return [
    `M ${x1.toFixed(1)} ${y1.toFixed(1)}`,
    `L ${x1.toFixed(1)} ${(midY - r).toFixed(1)}`,
    `Q ${x1.toFixed(1)} ${midY.toFixed(1)} ${(x1 + signX * r).toFixed(1)} ${midY.toFixed(1)}`,
    `L ${(x2 - signX * r).toFixed(1)} ${midY.toFixed(1)}`,
    `Q ${x2.toFixed(1)} ${midY.toFixed(1)} ${x2.toFixed(1)} ${(midY + r).toFixed(1)}`,
    `L ${x2.toFixed(1)} ${y2.toFixed(1)}`,
  ].join(' ');
}

function lShapeFromVertical(x1: number, y1: number, x2: number, y2: number): string {
  if (Math.abs(x2 - x1) < 0.5) {
    return `M ${x1.toFixed(1)} ${y1.toFixed(1)} L ${x2.toFixed(1)} ${y2.toFixed(1)}`;
  }
  const signX = x2 > x1 ? 1 : -1;
  const signY = y2 >= y1 ? 1 : -1;
  const r = Math.min(8, Math.abs(x2 - x1) / 2, Math.abs(y2 - y1));
  return [
    `M ${x1.toFixed(1)} ${y1.toFixed(1)}`,
    `L ${x1.toFixed(1)} ${(y2 - signY * r).toFixed(1)}`,
    `Q ${x1.toFixed(1)} ${y2.toFixed(1)} ${(x1 + signX * r).toFixed(1)} ${y2.toFixed(1)}`,
    `L ${x2.toFixed(1)} ${y2.toFixed(1)}`,
  ].join(' ');
}

interface InternalNode {
  data: MindmapNodeData;
  depth: number;
  branchIndex: number;
  lines: string[];
  w: number;
  h: number;
  subtreeW: number;
  subtreeH: number;
  x: number;
  y: number;
  side: 'left' | 'right' | 'center' | 'top' | 'bottom';
  children: InternalNode[];
  hiddenCount: number;
}

export function computeMindmapLayout(
  rootData: MindmapNodeData,
  layout: MindmapLayoutType,
  fontFamily: string,
  isDark = false
): MindmapComputedLayout {
  const palette = getMindmapPalette(isDark);
  const PAD = 22;
  const H_GAP_ROOT = 48;
  const H_GAP = 36;
  const V_GAP_BRANCH = 22;
  const V_GAP_LEAF = 14;
  const H_GAP_ORG = 24;
  const V_GAP_ORG = 40;

  const buildInternal = (data: MindmapNodeData, depth: number, branchIndex: number): InternalNode => {
    const baseSt = getNodeVisualStyle(depth);
    const fontSize = data.fontSize ?? baseSt.fontSize;
    const fontWeight =
      data.fontWeight === 'bold'
        ? '700'
        : data.fontWeight === 'semibold'
          ? '600'
          : data.fontWeight === 'medium'
            ? '500'
            : data.fontWeight === 'normal'
              ? '400'
              : baseSt.fontWeight;
    const lineHeight = data.fontSize ? Math.round(fontSize * 1.4) : baseSt.lineHeight;
    const quoteIndent = data.blockType === 'quote' ? 10 : 0;
    const rawLines = (data.text || '').split(/\r?\n/);
    const lines = rawLines.length > 0 ? rawLines : [''];
    let maxW = 0;
    for (const line of lines) {
      maxW = Math.max(maxW, measureTextLine(line, fontSize, fontWeight, fontFamily));
    }
    const w = Math.max(
      depth === 0 ? 84 : depth === 1 ? 64 : 40,
      Math.ceil(maxW + baseSt.px * 2 + quoteIndent)
    );
    const h = Math.ceil(lines.length * lineHeight + baseSt.py * 2);
    const isCollapsed = Boolean(data.collapsed);
    const visibleChildren = isCollapsed ? [] : data.children;
    const children = visibleChildren.map((child, idx) =>
      buildInternal(child, depth + 1, depth === 0 ? idx : branchIndex)
    );
    return {
      data,
      depth,
      branchIndex,
      lines,
      w,
      h,
      subtreeW: w,
      subtreeH: h,
      x: 0,
      y: 0,
      side: 'center',
      children,
      hiddenCount: isCollapsed ? countMindmapDescendants(data) : 0,
    };
  };

  const root = buildInternal(rootData, 0, -1);
  const rawNodes: InternalNode[] = [];
  const rawEdges: Array<{ pathD: string; stroke: string; strokeWidth: number }> = [];

  const getEdgeColor = (parent: InternalNode, child: InternalNode) => {
    if (parent.depth === 0) return palette.rootLine;
    return palette.branches[Math.max(0, child.branchIndex) % palette.branches.length]!.line;
  };

  const collectNodes = (n: InternalNode) => {
    rawNodes.push(n);
    for (const c of n.children) collectNodes(c);
  };

  // 横向子树测量与布局（dir: 1 = 向右，-1 = 向左）
  const measureH = (node: InternalNode): number => {
    if (node.children.length === 0) {
      node.subtreeH = node.h;
      return node.subtreeH;
    }
    const vGap = node.depth === 0 ? V_GAP_BRANCH : V_GAP_LEAF;
    let total = 0;
    node.children.forEach((c, idx) => {
      total += measureH(c);
      if (idx > 0) total += vGap;
    });
    node.subtreeH = Math.max(node.h, total);
    return node.subtreeH;
  };

  const layoutChildrenH = (parent: InternalNode, dir: 1 | -1, children: InternalNode[]) => {
    if (children.length === 0) return;
    const hGap = parent.depth === 0 ? H_GAP_ROOT : H_GAP;
    const vGap = parent.depth === 0 ? V_GAP_BRANCH : V_GAP_LEAF;
    let totalH = 0;
    children.forEach((c, idx) => {
      totalH += c.subtreeH;
      if (idx > 0) totalH += vGap;
    });
    const parentCY = parent.y + parent.h / 2;
    let cursorY = parentCY - totalH / 2;
    const startX = dir === 1 ? parent.x + parent.w : parent.x;
    const midX = startX + dir * Math.round(hGap * 0.45);
    for (const child of children) {
      child.side = dir === 1 ? 'right' : 'left';
      child.x = dir === 1 ? parent.x + parent.w + hGap : parent.x - hGap - child.w;
      child.y = cursorY + child.subtreeH / 2 - child.h / 2;
      const endX = dir === 1 ? child.x : child.x + child.w;
      rawEdges.push({
        pathD: elbowH(startX, parentCY, endX, child.y + child.h / 2, midX),
        stroke: getEdgeColor(parent, child),
        strokeWidth: 1.5,
      });
      layoutChildrenH(child, dir, child.children);
      cursorY += child.subtreeH + vGap;
    }
  };

  if (layout === 'right' || layout === 'left') {
    const dir: 1 | -1 = layout === 'right' ? 1 : -1;
    measureH(root);
    root.x = 0;
    root.y = 0;
    root.side = 'center';
    layoutChildrenH(root, dir, root.children);
    collectNodes(root);
  } else if (layout === 'both') {
    const rightChildren: InternalNode[] = [];
    const leftChildren: InternalNode[] = [];
    root.children.forEach((c, idx) => {
      measureH(c);
      if (idx % 2 === 0) rightChildren.push(c);
      else leftChildren.push(c);
    });
    root.x = 0;
    root.y = 0;
    root.side = 'center';
    layoutChildrenH(root, 1, rightChildren);
    layoutChildrenH(root, -1, leftChildren);
    collectNodes(root);
  } else if (layout === 'down') {
    const measureW = (node: InternalNode): number => {
      if (node.children.length === 0) {
        node.subtreeW = node.w;
        return node.subtreeW;
      }
      let total = 0;
      node.children.forEach((c, idx) => {
        total += measureW(c);
        if (idx > 0) total += H_GAP_ORG;
      });
      node.subtreeW = Math.max(node.w, total);
      return node.subtreeW;
    };
    const layoutDown = (parent: InternalNode) => {
      if (parent.children.length === 0) return;
      let totalW = 0;
      parent.children.forEach((c, idx) => {
        totalW += c.subtreeW;
        if (idx > 0) totalW += H_GAP_ORG;
      });
      const parentCX = parent.x + parent.w / 2;
      const startY = parent.y + parent.h;
      const midY = startY + Math.round(V_GAP_ORG * 0.45);
      let cursorX = parentCX - totalW / 2;
      for (const child of parent.children) {
        child.side = 'bottom';
        child.x = cursorX + child.subtreeW / 2 - child.w / 2;
        child.y = startY + V_GAP_ORG;
        rawEdges.push({
          pathD: elbowV(parentCX, startY, child.x + child.w / 2, child.y, midY),
          stroke: getEdgeColor(parent, child),
          strokeWidth: 1.5,
        });
        layoutDown(child);
        cursorX += child.subtreeW + H_GAP_ORG;
      }
    };
    measureW(root);
    root.x = 0;
    root.y = 0;
    root.side = 'center';
    layoutDown(root);
    collectNodes(root);
  } else if (layout === 'tree-right' || layout === 'tree-left' || layout === 'tree-both') {
    // 树状图：根节点在顶部，主干垂直向下，子节点挂在左/右/两侧交替
    const treeGapY = 18;
    const indentX = 28;
    const branchGapX = 26;

    const layoutSubTreeList = (
      parent: InternalNode,
      trunkX: number,
      dir: 1 | -1,
      children: InternalNode[],
      startY: number
    ): number => {
      let curY = startY;
      for (const child of children) {
        child.side = dir === 1 ? 'right' : 'left';
        child.x = dir === 1 ? trunkX + branchGapX : trunkX - branchGapX - child.w;
        child.y = curY;
        const childCY = child.y + child.h / 2;
        rawEdges.push({
          pathD: lShapeFromVertical(
            trunkX,
            parent.y + parent.h,
            dir === 1 ? child.x : child.x + child.w,
            childCY
          ),
          stroke: getEdgeColor(parent, child),
          strokeWidth: 1.5,
        });
        curY += child.h + treeGapY;
        if (child.children.length > 0) {
          const childTrunkX = dir === 1 ? child.x + indentX : child.x + child.w - indentX;
          curY = layoutSubTreeList(child, childTrunkX, dir, child.children, curY);
        }
      }
      return curY;
    };

    root.x = 0;
    root.y = 0;
    root.side = 'center';
    if (layout === 'tree-right') {
      const trunkX = root.x + root.w / 2;
      layoutSubTreeList(root, trunkX, 1, root.children, root.y + root.h + 24);
    } else if (layout === 'tree-left') {
      const trunkX = root.x + root.w / 2;
      layoutSubTreeList(root, trunkX, -1, root.children, root.y + root.h + 24);
    } else {
      const trunkX = root.x + root.w / 2;
      let curY = root.y + root.h + 24;
      root.children.forEach((child, idx) => {
        const dir: 1 | -1 = idx % 2 === 0 ? -1 : 1;
        curY = layoutSubTreeList(root, trunkX, dir, [child], curY);
      });
    }
    collectNodes(root);
  } else if (layout === 'timeline-h') {
    // 横向时间线：根节点在左，主轴向右，一级分支上下交替分布
    const getSubtreeMaxX = (n: InternalNode): number => {
      let m = n.x + n.w;
      for (const c of n.children) m = Math.max(m, getSubtreeMaxX(c));
      return m;
    };
    root.x = 0;
    root.y = 0;
    root.side = 'center';
    const axisY = root.y + root.h / 2;
    let cursorX = root.x + root.w + 40;
    const armY = 34;
    let maxAxisEnd = cursorX + 40;

    root.children.forEach((child, idx) => {
      const isUp = idx % 2 === 0;
      const stemX = cursorX;
      child.side = isUp ? 'top' : 'bottom';
      child.x = stemX + 20;
      const branchSubH = measureH(child);
      child.y = isUp
        ? axisY - armY - branchSubH / 2 - child.h / 2
        : axisY + armY + branchSubH / 2 - child.h / 2;
      const targetY = child.y + child.h / 2;
      rawEdges.push({
        pathD: lShapeFromVertical(stemX, axisY, child.x, targetY),
        stroke: getEdgeColor(root, child),
        strokeWidth: 1.5,
      });
      // 如果时间线节点还有子节点，向右展开
      if (child.children.length > 0) {
        layoutChildrenH(child, 1, child.children);
      }
      const subRight = getSubtreeMaxX(child);
      cursorX = Math.max(cursorX + 84, subRight + 28);
      maxAxisEnd = Math.max(maxAxisEnd, stemX + 48);
    });

    rawEdges.unshift({
      pathD: `M ${(root.x + root.w).toFixed(1)} ${axisY.toFixed(1)} L ${maxAxisEnd.toFixed(1)} ${axisY.toFixed(1)}`,
      stroke: palette.rootLine,
      strokeWidth: 1.75,
    });
    collectNodes(root);
  } else {
    // 纵向时间线：根节点在顶，主轴向下，一级分支左右交替分布
    const getSubtreeMaxY = (n: InternalNode): number => {
      let m = n.y + n.h;
      for (const c of n.children) m = Math.max(m, getSubtreeMaxY(c));
      return m;
    };
    root.x = 0;
    root.y = 0;
    root.side = 'center';
    const axisX = root.x + root.w / 2;
    let cursorY = root.y + root.h + 32;
    const armX = 34;
    let maxAxisEnd = cursorY + 32;

    root.children.forEach((child, idx) => {
      const isLeft = idx % 2 === 0;
      child.side = isLeft ? 'left' : 'right';
      child.x = isLeft ? axisX - armX - child.w : axisX + armX;
      const branchSubH = measureH(child);
      child.y = cursorY + Math.max(0, (branchSubH - child.h) / 2);
      const childCY = child.y + child.h / 2;
      rawEdges.push({
        pathD: lShapeFromVertical(
          axisX,
          Math.max(root.y + root.h, childCY - 16),
          isLeft ? child.x + child.w : child.x,
          childCY
        ),
        stroke: getEdgeColor(root, child),
        strokeWidth: 1.5,
      });
      if (child.children.length > 0) {
        layoutChildrenH(child, isLeft ? -1 : 1, child.children);
      }
      const subBottom = getSubtreeMaxY(child);
      cursorY = Math.max(cursorY + 52, subBottom + 22);
      maxAxisEnd = Math.max(maxAxisEnd, childCY + 24);
    });

    rawEdges.unshift({
      pathD: `M ${axisX.toFixed(1)} ${(root.y + root.h).toFixed(1)} L ${axisX.toFixed(1)} ${maxAxisEnd.toFixed(1)}`,
      stroke: palette.rootLine,
      strokeWidth: 1.75,
    });
    collectNodes(root);
  }

  // 归一化坐标，让左上角从 (PAD, PAD) 开始
  let minX = Infinity;
  let minY = Infinity;
  let maxX = -Infinity;
  let maxY = -Infinity;
  for (const n of rawNodes) {
    minX = Math.min(minX, n.x);
    minY = Math.min(minY, n.y);
    maxX = Math.max(maxX, n.x + n.w);
    maxY = Math.max(maxY, n.y + n.h);
  }
  const offsetX = PAD - (Number.isFinite(minX) ? minX : 0);
  const offsetY = PAD - (Number.isFinite(minY) ? minY : 0);

  const shiftPath = (d: string) =>
    d.replace(/([MLQ])\s+([^MLQ]+)/g, (_m, cmd: string, nums: string) => {
      const parts = nums.trim().split(/\s+/).map(Number);
      const out: string[] = [];
      for (let i = 0; i + 1 < parts.length; i += 2) {
        out.push(`${(parts[i]! + offsetX).toFixed(1)} ${(parts[i + 1]! + offsetY).toFixed(1)}`);
      }
      return `${cmd} ${out.join(' ')}`;
    });

  const nodes: MindmapPositionedNode[] = rawNodes.map((n) => {
    const st = getNodeVisualStyle(n.depth);
    const fontSize = n.data.fontSize ?? st.fontSize;
    const fontWeight =
      n.data.fontWeight === 'bold'
        ? '700'
        : n.data.fontWeight === 'semibold'
          ? '600'
          : n.data.fontWeight === 'medium'
            ? '500'
            : n.data.fontWeight === 'normal'
              ? '400'
              : st.fontWeight;
    const lineHeight = n.data.fontSize ? Math.round(fontSize * 1.4) : st.lineHeight;
    return {
      id: n.data.id,
      text: n.data.text,
      lines: n.lines,
      depth: n.depth,
      branchIndex: n.branchIndex,
      x: n.x + offsetX,
      y: n.y + offsetY,
      w: n.w,
      h: n.h,
      fontSize,
      fontWeight,
      lineHeight,
      px: st.px,
      py: st.py,
      color: n.data.color,
      backgroundColor: n.data.backgroundColor,
      italic: n.data.italic,
      underline: n.data.underline,
      strikethrough: n.data.strikethrough,
      inlineStyles: n.data.inlineStyles,
      blockType: n.data.blockType,
      linkUrl: n.data.linkUrl,
      align: n.data.align ?? 'center',
      side: n.side,
      collapsed: Boolean(n.data.collapsed),
      childCount: n.data.children.length,
      hiddenCount: n.hiddenCount,
    };
  });

  const edges: MindmapEdge[] = rawEdges.map((e) => ({
    pathD: shiftPath(e.pathD),
    stroke: e.stroke,
    strokeWidth: e.strokeWidth,
  }));

  return {
    width: Math.max(120, Math.ceil((maxX - minX) + PAD * 2)),
    height: Math.max(80, Math.ceil((maxY - minY) + PAD * 2)),
    nodes,
    edges,
  };
}

function escapeXml(text: string): string {
  return text
    .replace(/&/g, '&amp;')
    .replace(/</g, '&lt;')
    .replace(/>/g, '&gt;')
    .replace(/"/g, '&quot;')
    .replace(/'/g, '&apos;');
}

/** 导出 SVG 矢量片段 */
export function renderMindmapToSvgGroup(
  el: BoardMindmapElement,
  isDark: boolean,
  fontFamily = 'system-ui, -apple-system, sans-serif'
): string {
  const palette = getMindmapPalette(isDark);
  const layout = computeMindmapLayout(el.root, el.layout, fontFamily, isDark);
  const edgeSvg = layout.edges
    .map(
      (e) =>
        `<path d="${e.pathD}" fill="none" stroke="${escapeXml(e.stroke)}" stroke-width="${e.strokeWidth}" stroke-linecap="round" stroke-linejoin="round"/>`
    )
    .join('');

  const nodeSvg = layout.nodes
    .map((n) => {
      const branch = palette.branches[Math.max(0, n.branchIndex) % palette.branches.length]!;
      let box = '';
      let textFill = palette.leafText;
      if (n.depth === 0) {
        box = `<rect x="${n.x}" y="${n.y}" width="${n.w}" height="${n.h}" rx="7" fill="${palette.rootFill}"/>`;
        textFill = palette.rootText;
      } else if (n.depth === 1) {
        box = `<rect x="${n.x}" y="${n.y}" width="${n.w}" height="${n.h}" rx="6" fill="${branch.fill}" stroke="${branch.stroke}" stroke-width="1.25"/>`;
        textFill = branch.text;
      }
      if (n.color) {
        textFill = n.color;
      }
      const quoteIndent = n.blockType === 'quote' ? 10 : 0;
      const quoteBar =
        n.blockType === 'quote'
          ? `<rect x="${n.x + Math.max(4, n.px - 6)}" y="${n.y + Math.max(3, n.py)}" width="2.5" height="${Math.max(12, n.h - Math.max(3, n.py) * 2)}" rx="1.25" fill="${isDark ? '#64748B' : '#8E96A4'}"/>`
          : '';
      const anchor = n.align === 'left' ? 'start' : n.align === 'right' ? 'end' : 'middle';
      const tx =
        n.align === 'left'
          ? n.x + n.px + quoteIndent
          : n.align === 'right'
            ? n.x + n.w - n.px
            : n.x + quoteIndent / 2 + n.w / 2;
      const totalH = n.lines.length * n.lineHeight;
      const firstLineY = n.y + (n.h - totalH) / 2 + n.fontSize * 0.85;
      const isBold =
        n.fontWeight === '700' ||
        n.fontWeight === '600' ||
        n.fontWeight === '500' ||
        n.fontWeight === 'bold';
      const textSvg = renderRichSvgTextLines({
        text: n.text || t('board:placeholders.topic'),
        x: tx,
        firstLineY,
        fontSize: n.fontSize,
        lineHeight: n.lineHeight,
        fill: textFill,
        anchor,
        fontFamily,
        baseStyle: {
          bold: isBold,
          italic: Boolean(n.italic),
          underline: Boolean(n.underline),
          strikethrough: Boolean(n.strikethrough),
        },
        inlineStyles: n.inlineStyles,
      });
      return `${box}${quoteBar}${textSvg}`;
    })
    .join('');

  return `<g transform="translate(${el.x}, ${el.y})">${edgeSvg}${nodeSvg}</g>`;
}
