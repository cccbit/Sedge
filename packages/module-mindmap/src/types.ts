export const CURRENT_MINDMAP_SCHEMA_VERSION = 1;

export type MindmapLayoutType = 'logic-right' | 'balanced' | 'org-down';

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
}

export interface MindmapRelation {
  id: string;
  fromNodeId: string;
  toNodeId: string;
  label?: string;
}

export interface MindmapDocumentV1 {
  format: 'sedge-mindmap';
  schemaVersion: number;
  title: string;
  icon?: string;
  updatedAt: string;
  layout: MindmapLayoutType;
  colorPresetId: string;
  rootId: string;
  nodes: Record<string, MindmapNode>;
  relations: MindmapRelation[];
}

export interface ParsedMindmapResult {
  document: MindmapDocumentV1;
  readOnly: boolean;
  readOnlyReason?: string;
}

export interface MindmapColorPreset {
  readonly id: string;
  readonly name: string;
  readonly rootBg: string;
  readonly rootFg: string;
  readonly branches: readonly string[];
}
