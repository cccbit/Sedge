export const CURRENT_BOARD_SCHEMA_VERSION = 1;

export type BoardGridMode = 'dots' | 'lines' | 'none';

export interface BoardViewport {
  x: number;
  y: number;
  zoom: number;
  gridMode: BoardGridMode;
}

export type BoardShapeVariant =
  // 基础图形（20）
  | 'rect'
  | 'rounded-rect'
  | 'ellipse'
  | 'circle'
  | 'diamond'
  | 'triangle'
  | 'right-triangle'
  | 'parallelogram'
  | 'trapezoid'
  | 'pentagon'
  | 'pentagon-arrow'
  | 'chevron'
  | 'hexagon'
  | 'octagon'
  | 'callout-oval'
  | 'callout'
  | 'brace-left'
  | 'brace-right'
  | 'moon'
  | 'pie-three-quarter'
  | 'cube'
  // 流程图（12）
  | 'pill'
  | 'cylinder'
  | 'cylinder-h'
  | 'subprocess'
  | 'document'
  | 'multi-document'
  | 'manual-input'
  | 'trapezoid-inv'
  | 'card'
  | 'delay'
  | 'off-page'
  | 'sequential-data'
  // 架构与标注（5）
  | 'cloud'
  | 'note'
  | 'actor'
  | 'internal-storage'
  // 箭头与装饰（8）
  | 'arrow-right'
  | 'arrow-left'
  | 'arrow-both'
  | 'star'
  | 'star-4'
  | 'star-6'
  | 'burst'
  | 'plus'
  // 类图（3）
  | 'uml-class'
  | 'uml-class-2'
  | 'uml-package'
  // 时序图（10）
  | 'seq-actor'
  | 'seq-object'
  | 'seq-db'
  | 'seq-storage'
  | 'seq-boundary'
  | 'seq-control'
  | 'seq-entity'
  | 'seq-multi-object'
  | 'activation-bar'
  | 'uml-frame'
  // 数据流图（4）
  | 'dfd-process'
  | 'dfd-store-open'
  | 'dfd-store-left'
  | 'dfd-store-u'
  // 实体关系图（4）
  | 'er-table'
  | 'er-table-2'
  | 'er-table-split'
  | 'er-table-3'
  // 组件图（5）
  | 'uml-component'
  | 'uml-component-alt'
  | 'uml-provided-interface'
  | 'uml-interface-pair'
  | 'uml-required-interface'
  // 状态图（3）
  | 'state-start'
  | 'state-end'
  | 'state-fork';

export type AnchorSide = 'auto' | 'top' | 'right' | 'bottom' | 'left';
export type ConnectorRouting = 'straight' | 'orthogonal' | 'orthogonal-sharp' | 'curve';
export type ConnectorArrowHead =
  | 'none'
  | 'arrow'
  | 'open'
  | 'triangle-open'
  | 'diamond'
  | 'diamond-open'
  | 'circle'
  | 'circle-open'
  | 'bar';

export interface ConnectorBinding {
  elementId: string;
  anchor: AnchorSide;
}

export interface BoardPoint {
  x: number;
  y: number;
}

export interface BoardElementBase {
  id: string;
  x: number;
  y: number;
  width: number;
  height: number;
  rotation?: number;
  /** 分数索引层级，数值越大越靠前 */
  zIndex: number;
  groupId?: string;
  locked?: boolean;
}

export interface BoardTextStyleRun {
  /** 样式区间起点（含，基于 text 的字符索引） */
  start: number;
  /** 样式区间终点（不含，基于 text 的字符索引） */
  end: number;
  bold?: boolean;
  italic?: boolean;
  underline?: boolean;
  strikethrough?: boolean;
}

export interface BoardRichTextProps {
  fontWeight?: 'normal' | 'medium' | 'semibold' | 'bold';
  /** 可选文本背景色（未设置或 'transparent' 表示无背景） */
  backgroundColor?: string;
  italic?: boolean;
  underline?: boolean;
  strikethrough?: boolean;
  /** 可选局部行内样式区间（基于 text 字符索引） */
  inlineStyles?: BoardTextStyleRun[];
  blockType?: 'plain' | 'quote';
  linkUrl?: string;
  align?: 'left' | 'center' | 'right';
}

export interface BoardTextElement extends BoardElementBase, BoardRichTextProps {
  type: 'text';
  text: string;
  fontSize: number;
  fontWeight: 'normal' | 'medium' | 'semibold' | 'bold';
  color: string;
  align: 'left' | 'center' | 'right';
  /** 是否由用户手动设定了固定宽度（false/未设置时随内容自动伸缩宽度，无多余空白） */
  fixedWidth?: boolean;
}

export interface BoardStickyElement extends BoardElementBase, BoardRichTextProps {
  type: 'sticky';
  text: string;
  fill: string;
  color: string;
  fontSize: number;
}

export interface BoardShapeElement extends BoardElementBase, BoardRichTextProps {
  type: 'shape';
  shape: BoardShapeVariant;
  text: string;
  fill: string;
  stroke: string;
  strokeWidth: number;
  dash?: number[];
  color: string;
  fontSize: number;
  /** 对话气泡（callout / callout-oval）尖角尖端相对元素左上角的局部坐标 */
  tailTip?: BoardPoint;
  /** 圆环弧（moon）内半径与外半径的比值，范围 0.15 ~ 0.9 */
  ringInnerRatio?: number;
}

export interface BoardConnectorElement extends BoardElementBase {
  type: 'connector';
  label?: string;
  routing: ConnectorRouting;
  stroke: string;
  strokeWidth: number;
  dash?: number[];
  startArrow: ConnectorArrowHead;
  endArrow: ConnectorArrowHead;
  startPoint: BoardPoint;
  endPoint: BoardPoint;
  startBinding?: ConnectorBinding;
  endBinding?: ConnectorBinding;
  /** 折线中段手动偏移量（沿垂直于中段的方向，像素） */
  elbowOffset?: number;
  /** 曲线中点手动偏移量（相对于起止中点的世界坐标偏移，用于调节曲度） */
  curveMidOffset?: BoardPoint;
  /** 标签文字样式（可选） */
  labelFontSize?: number;
  labelColor?: string;
  labelBackgroundColor?: string;
  labelFontWeight?: 'normal' | 'medium' | 'semibold' | 'bold';
  labelItalic?: boolean;
  labelUnderline?: boolean;
  labelStrikethrough?: boolean;
  labelInlineStyles?: BoardTextStyleRun[];
  labelBlockType?: 'plain' | 'quote';
  labelLinkUrl?: string;
  labelAlign?: 'left' | 'center' | 'right';
  /** 标签文字方向：默认 horizontal（水平），aligned 表示跟随线条方向旋转 */
  labelOrientation?: 'horizontal' | 'aligned';
}

export interface BoardImageElement extends BoardElementBase {
  type: 'image';
  /** 仅保存相对于文档的 assets/ 相对路径，绝不内联 Base64 */
  assetPath: string;
  fileName?: string;
  caption?: string;
  /** 图片原始像素宽度（用于保持原始比例与一键还原比例） */
  naturalWidth?: number;
  /** 图片原始像素高度（用于保持原始比例与一键还原比例） */
  naturalHeight?: number;
}

export interface BoardSectionElement extends BoardElementBase {
  type: 'section';
  title: string;
  fill: string;
  stroke: string;
  /** 边框粗细（0 表示无边框，默认 1.25） */
  strokeWidth?: number;
  /** 虚线/点线样式，未设置表示实线 */
  dash?: number[];
}

export interface BoardDocRefElement extends BoardElementBase {
  type: 'doc-ref';
  targetPath: string;
  title: string;
  contentKind?: string;
  summary?: string;
}

export interface BoardPathElement extends BoardElementBase {
  type: 'path';
  /** 相对于 (x, y) 的扁平坐标数组 [x1, y1, x2, y2, ...] */
  points: number[];
  stroke: string;
  strokeWidth: number;
  opacity: number;
  mode: 'pen' | 'highlighter';
}

export type BoardMermaidStyleMode = 'board' | 'classic';

export interface BoardMermaidElement extends BoardElementBase {
  type: 'mermaid';
  code: string;
  /** board = 画板样式（默认），classic = 经典样式 */
  styleMode: BoardMermaidStyleMode;
  /** 最近一次渲染的自然宽高，用于二次编辑代码后保持用户的缩放倍率 */
  naturalWidth?: number;
  naturalHeight?: number;
}

export type MindmapLayoutType =
  | 'right'
  | 'left'
  | 'down'
  | 'both'
  | 'tree-right'
  | 'tree-left'
  | 'tree-both'
  | 'timeline-h'
  | 'timeline-v';

export interface MindmapNodeData extends BoardRichTextProps {
  id: string;
  text: string;
  children: MindmapNodeData[];
  collapsed?: boolean;
  /** 可选节点自定义文字颜色（缺省按层级/主题自动配色） */
  color?: string;
  /** 可选节点自定义字号（缺省按层级自动计算） */
  fontSize?: number;
}

export interface BoardMindmapElement extends BoardElementBase {
  type: 'mindmap';
  layout: MindmapLayoutType;
  root: MindmapNodeData;
}

export interface BoardTableCell extends BoardRichTextProps {
  text: string;
  /** 可选单元格背景填充色 */
  fill?: string;
  /** 可选单元格文字颜色 */
  color?: string;
  /** 可选单元格字号 */
  fontSize?: number;
  /** 合并单元格跨行数（主单元格 > 1） */
  rowSpan?: number;
  /** 合并单元格跨列数（主单元格 > 1） */
  colSpan?: number;
  /** 若该格被合并，指向主单元格坐标 */
  mergedInto?: { row: number; col: number };
}

export interface BoardTableElement extends BoardElementBase {
  type: 'table';
  /** 各列宽度（世界坐标），长度即列数 */
  colWidths: number[];
  /** 各行高度（世界坐标），长度即行数 */
  rowHeights: number[];
  /** 二维单元格矩阵 cells[row][col] */
  cells: BoardTableCell[][];
  /** 是否显示表格顶部标题胶囊（样式同分区） */
  showTitle?: boolean;
  /** 表格标题文字 */
  title?: string;
  /** 可选网格线颜色 */
  borderColor?: string;
  /** 边框粗细（0 表示无边框，默认 1） */
  borderWidth?: number;
  /** 虚线/点线样式，未设置表示实线 */
  borderDash?: number[];
  /** 可选默认单元格背景色 */
  fill?: string;
  /** 默认文字颜色 */
  color: string;
  /** 默认字号 */
  fontSize: number;
}

export type BoardElement =
  | BoardTextElement
  | BoardStickyElement
  | BoardShapeElement
  | BoardConnectorElement
  | BoardImageElement
  | BoardSectionElement
  | BoardDocRefElement
  | BoardPathElement
  | BoardMermaidElement
  | BoardMindmapElement
  | BoardTableElement;

export interface BoardGroup {
  id: string;
  memberIds: string[];
}

export interface BoardDocumentV1 {
  format: 'sedge-board';
  schemaVersion: number;
  title: string;
  icon?: string;
  updatedAt: string;
  viewport: BoardViewport;
  elements: Record<string, BoardElement>;
  groups: Record<string, BoardGroup>;
}

export interface ParsedBoardResult {
  document: BoardDocumentV1;
  readOnly: boolean;
  readOnlyReason?: string;
}

export type BoardToolMode =
  | 'select'
  | 'pan'
  | 'text'
  | 'sticky'
  | 'shape-rect'
  | 'shape-ellipse'
  | 'shape-diamond'
  | 'connector'
  | 'section'
  | 'pen'
  | 'highlighter'
  | 'eraser';

export interface BoardElementPatch {
  elementId: string;
  before: BoardElement | null;
  after: BoardElement | null;
}

export interface BoardHistoryEntry {
  label: string;
  patches: BoardElementPatch[];
  groupsBefore?: Record<string, BoardGroup>;
  groupsAfter?: Record<string, BoardGroup>;
}
