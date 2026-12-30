export const CURRENT_MINDMAP_SCHEMA_VERSION = 1;

export type MindmapLayoutType =
  | 'logic-right'
  | 'logic-left'
  | 'balanced'
  | 'org-down'
  | 'tree-right';

export type MindmapEdgeStyle =
  | 'bezier'
  | 'step'
  | 'sharp-step'
  | 'bevel-step'
  | 'arc'
  | 'straight';

export type MindmapLineDash = 'solid' | 'dashed' | 'dotted';

export type MindmapLineMarker = 'none' | 'dot' | 'arrow';

export type MindmapLineWidth = 'thin' | 'medium' | 'thick';

export interface MindmapBranchLineConfig {
  edgeStyle?: MindmapEdgeStyle;
  lineDash?: MindmapLineDash;
  startMarker?: MindmapLineMarker;
  endMarker?: MindmapLineMarker;
  lineWidth?: MindmapLineWidth;
  color?: string;
}

export type MindmapLayoutDensity = 'compact' | 'default' | 'relaxed';

export type MindmapNodeShape = 'rounded' | 'pill' | 'underline' | 'rectangle';

export interface MindmapNodeStyle {
  fillColor?: string;
  /** 文字高亮背景色（仅高亮文字本身，不填充整个节点块） */
  highlightColor?: string;
  textColor?: string;
  borderColor?: string;
  shape?: MindmapNodeShape;
  fontSize?: number;
  bold?: boolean;
  italic?: boolean;
  underline?: boolean;
  strikethrough?: boolean;
  /** 选中节点自身的分支线局部样式覆盖 */
  branchLine?: MindmapBranchLineConfig;
}

export interface MindmapNodeTask {
  checked: boolean;
}

export interface MindmapNode {
  id: string;
  text: string;
  childrenIds: string[];
  collapsed: boolean;
  note?: string;
  /** 指向工作空间内其他文档的相对路径（如 "架构/设计.md"） */
  docLink?: string;
  externalUrl?: string;
  /** 分支局部样式覆盖色 */
  branchColor?: string;
  /** 平衡图下固定一级分支的朝向，避免拖拽重排时跳边 */
  side?: 'left' | 'right';
  /** 节点标签胶囊 */
  tags?: string[];
  /** 图标标记（如 priority-1, progress-50, flag-red 等） */
  markers?: string[];
  /** 待办任务勾选状态 */
  task?: MindmapNodeTask;
  /** 节点局部样式覆盖 */
  style?: MindmapNodeStyle;
}

export type MindmapRelationMarker = 'none' | 'dot' | 'arrow';
export type MindmapRelationLabelOrientation = 'horizontal' | 'aligned';

export interface MindmapRelationPointOffset {
  dx: number;
  dy: number;
}

export interface MindmapRelation {
  id: string;
  fromNodeId: string;
  toNodeId: string;
  label?: string;
  /** 连接文字方向：horizontal 水平（默认），aligned 跟随线条切线角度 */
  labelOrientation?: MindmapRelationLabelOrientation;
  color?: string;
  dashed?: boolean;
  strokeWidth?: number;
  startMarker?: MindmapRelationMarker;
  endMarker?: MindmapRelationMarker;
  /** 贝塞尔曲线控制点 1 相对于起点的偏移量 */
  control1?: MindmapRelationPointOffset;
  /** 贝塞尔曲线控制点 2 相对于终点的偏移量 */
  control2?: MindmapRelationPointOffset;
}

export type MindmapSummaryBorderStyle = 'none' | 'solid' | 'dashed';

export interface MindmapSummaryStyle {
  shape?: MindmapNodeShape;
  borderStyle?: MindmapSummaryBorderStyle;
  borderColor?: string;
  /** 概要背景色，'transparent' 表示无背景 */
  fillColor?: string;
  textColor?: string;
  highlightColor?: string;
  bold?: boolean;
  italic?: boolean;
  underline?: boolean;
  strikethrough?: boolean;
  /** 括号线条虚实 */
  bracketDash?: MindmapLineDash;
  /** 括号两端形状 */
  bracketMarker?: MindmapLineMarker;
  /** 括号线条颜色 */
  bracketColor?: string;
}

export interface MindmapSummary {
  id: string;
  parentId: string;
  startIndex: number;
  endIndex: number;
  text: string;
  style?: MindmapSummaryStyle;
}

export interface MindmapBoundary {
  id: string;
  nodeId: string;
  label?: string;
  color?: string;
}

export interface MindmapDocumentV1 {
  format: 'sedge-mindmap';
  schemaVersion: number;
  title: string;
  icon?: string;
  updatedAt: string;
  layout: MindmapLayoutType;
  layoutDensity?: MindmapLayoutDensity;
  colorPresetId: string;
  canvasBg?: string;
  edgeStyle?: MindmapEdgeStyle;
  /** 全局统一分支线颜色（未设置时跟随配色方案） */
  branchLineColor?: string;
  /** 全局分支线样式（虚实、起终点形状、粗细） */
  branchLineStyle?: MindmapBranchLineConfig;
  /** 全局彩虹线条开关 */
  rainbowLines?: boolean;
  rootId: string;
  nodes: Record<string, MindmapNode>;
  relations: MindmapRelation[];
  summaries?: MindmapSummary[];
  boundaries?: MindmapBoundary[];
}

export interface ParsedMindmapResult {
  document: MindmapDocumentV1;
  readOnly: boolean;
  readOnlyReason?: string;
}

export type MindmapColorPresetCategory = 'minimal' | 'rainbow' | 'light' | 'dark';

export interface MindmapColorPreset {
  readonly id: string;
  readonly name: string;
  readonly category: MindmapColorPresetCategory;
  readonly rootBg: string;
  readonly rootFg: string;
  readonly rootBorder?: string;
  readonly canvasBg?: string;
  readonly nodeBg?: string;
  readonly nodeFg?: string;
  readonly nodeBorder?: string;
  readonly isDarkSurface?: boolean;
  /** 一级分支节点是否直接以各自分支色做实心填充（如彩虹色系主题） */
  readonly fillPrimaryBranch?: boolean;
  readonly branches: readonly string[];
}
