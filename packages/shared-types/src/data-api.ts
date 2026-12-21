import type { ContentKind } from './content';

export interface SemanticOutlineNode {
  readonly level: number;
  readonly text: string;
  readonly anchorId?: string;
}

export interface SemanticRelationTriple {
  readonly fromLabel: string;
  readonly relationLabel?: string;
  readonly toLabel: string;
}

/**
 * 面向未来 AI 与 MCP 的标准化语义内容视图。
 * 屏蔽各模块底层文件格式与渲染细节，提供干净结构化语义数据。
 */
export interface SemanticDocumentView {
  readonly relativePath: string;
  readonly title: string;
  readonly contentKind: ContentKind;
  readonly plainText: string;
  readonly outline: SemanticOutlineNode[];
  readonly tags: string[];
  readonly links: string[];
  readonly relations?: SemanticRelationTriple[];
  readonly metadata: Record<string, unknown>;
}

export interface DataAccessScopePolicy {
  /** 默认关闭，必须经由用户显式开启 */
  readonly enabled: boolean;
  /** 默认严格只读 */
  readonly accessMode: 'read-only';
  /** 允许的目录前缀白名单（空数组表示除黑名单外全部可读） */
  readonly allowedPathPrefixes: string[];
  /** 禁止访问的目录或单文件黑名单（优先级高于白名单） */
  readonly deniedPathPrefixes: string[];
  /** 是否允许发送至外部云端 AI 服务（默认 false，仅限本地） */
  readonly allowExternalCloudTransmission: boolean;
}

export interface DataAccessAuditEntry {
  readonly timestamp: string;
  readonly callerId: string;
  readonly channel: 'local' | 'mcp' | 'cloud-ai';
  readonly action: 'list' | 'read' | 'search';
  readonly targetPaths: string[];
  readonly granted: boolean;
  readonly reason?: string;
}

export interface WorkspaceDataAPI {
  listDocuments(filter?: {
    contentKinds?: ContentKind[];
    pathPrefix?: string;
    caller?: { callerId: string; channel: 'local' | 'mcp' | 'cloud-ai' };
  }): Promise<Array<{ relativePath: string; title: string; contentKind: ContentKind; updatedAtMs: number }>>;
  readSemanticDocument(
    relativePath: string,
    caller: { callerId: string; channel: 'local' | 'mcp' | 'cloud-ai' }
  ): Promise<SemanticDocumentView>;
  searchSemantic(
    keyword: string,
    caller: { callerId: string; channel: 'local' | 'mcp' | 'cloud-ai' },
    options?: { contentKinds?: ContentKind[]; limit?: number }
  ): Promise<Array<{ relativePath: string; title: string; contentKind: ContentKind; snippet: string }>>;
}
