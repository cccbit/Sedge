export const CURRENT_CANVAS_SCHEMA_VERSION = 1;

export type CanvasGridMode = 'dots' | 'lines' | 'none';

export interface CanvasViewport {
  x: number;
  y: number;
  zoom: number;
  gridMode: CanvasGridMode;
}

export type CanvasShapeVariant =
  | 'rect'
  | 'rounded-rect'
  | 'ellipse'
  | 'diamond'
  | 'parallelogram'
  | 'triangle'
  | 'pill'
  | 'cylinder';

export type AnchorSide = 'auto' | 'top' | 'right' | 'bottom' | 'left';
export type ConnectorRouting = 'straight' | 'orthogonal' | 'curve';
export type ConnectorArrowHead = 'none' | 'arrow';

export interface ConnectorBinding {
  elementId: string;
  anchor: AnchorSide;
}

export interface CanvasPoint {
  x: number;
  y: number;
}

export interface CanvasElementBase {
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

export interface CanvasTextElement extends CanvasElementBase {
  type: 'text';
  text: string;
  fontSize: number;
  fontWeight: 'normal' | 'medium' | 'semibold' | 'bold';
  color: string;
  align: 'left' | 'center' | 'right';
  /** 是否由用户手动设定了固定宽度（false/未设置时随内容自动伸缩宽度，无多余空白） */
  fixedWidth?: boolean;
}

export interface CanvasStickyElement extends CanvasElementBase {
  type: 'sticky';
  text: string;
  fill: string;
  color: string;
  fontSize: number;
}

export interface CanvasShapeElement extends CanvasElementBase {
  type: 'shape';
  shape: CanvasShapeVariant;
  text: string;
  fill: string;
  stroke: string;
  strokeWidth: number;
  dash?: number[];
  color: string;
  fontSize: number;
}

export interface CanvasConnectorElement extends CanvasElementBase {
  type: 'connector';
  label?: string;
  routing: ConnectorRouting;
  stroke: string;
  strokeWidth: number;
  dash?: number[];
  startArrow: ConnectorArrowHead;
  endArrow: ConnectorArrowHead;
  startPoint: CanvasPoint;
  endPoint: CanvasPoint;
  startBinding?: ConnectorBinding;
  endBinding?: ConnectorBinding;
}

export interface CanvasImageElement extends CanvasElementBase {
  type: 'image';
  /** 仅保存相对于文档的 assets/ 相对路径，绝不内联 Base64 */
  assetPath: string;
  fileName?: string;
  caption?: string;
}

export interface CanvasSectionElement extends CanvasElementBase {
  type: 'section';
  title: string;
  fill: string;
  stroke: string;
  /** 边框粗细（0 表示无边框，默认 1.25） */
  strokeWidth?: number;
  /** 虚线/点线样式，未设置表示实线 */
  dash?: number[];
}

export interface CanvasDocRefElement extends CanvasElementBase {
  type: 'doc-ref';
  targetPath: string;
  title: string;
  contentKind?: string;
  summary?: string;
}

export interface CanvasPathElement extends CanvasElementBase {
  type: 'path';
  /** 相对于 (x, y) 的扁平坐标数组 [x1, y1, x2, y2, ...] */
  points: number[];
  stroke: string;
  strokeWidth: number;
  opacity: number;
  mode: 'pen' | 'highlighter';
}

export type CanvasMermaidStyleMode = 'board' | 'classic';

export interface CanvasMermaidElement extends CanvasElementBase {
  type: 'mermaid';
  code: string;
  /** board = 画板样式（默认），classic = 经典样式 */
  styleMode: CanvasMermaidStyleMode;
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

export interface MindmapNodeData {
  id: string;
  text: string;
  children: MindmapNodeData[];
  collapsed?: boolean;
}

export interface CanvasMindmapElement extends CanvasElementBase {
  type: 'mindmap';
  layout: MindmapLayoutType;
  root: MindmapNodeData;
}

export type CanvasElement =
  | CanvasTextElement
  | CanvasStickyElement
  | CanvasShapeElement
  | CanvasConnectorElement
  | CanvasImageElement
  | CanvasSectionElement
  | CanvasDocRefElement
  | CanvasPathElement
  | CanvasMermaidElement
  | CanvasMindmapElement;

export interface CanvasGroup {
  id: string;
  memberIds: string[];
}

export interface CanvasDocumentV1 {
  format: 'sedge-canvas';
  schemaVersion: number;
  title: string;
  icon?: string;
  updatedAt: string;
  viewport: CanvasViewport;
  elements: Record<string, CanvasElement>;
  groups: Record<string, CanvasGroup>;
}

export interface ParsedCanvasResult {
  document: CanvasDocumentV1;
  readOnly: boolean;
  readOnlyReason?: string;
}

export type CanvasToolMode =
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

export interface CanvasElementPatch {
  elementId: string;
  before: CanvasElement | null;
  after: CanvasElement | null;
}

export interface CanvasHistoryEntry {
  label: string;
  patches: CanvasElementPatch[];
  groupsBefore?: Record<string, CanvasGroup>;
  groupsAfter?: Record<string, CanvasGroup>;
}
