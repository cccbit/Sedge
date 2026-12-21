import { DataAccessGuard, WorkspaceDataAPIService, type WorkspaceDataSource } from '@sedge/core';
import type { ContentKind, DataAccessAuditEntry, DataAccessScopePolicy } from '@sedge/shared-types';

export interface JsonRpcRequest {
  readonly jsonrpc: '2.0';
  readonly id?: string | number | null;
  readonly method: string;
  readonly params?: Record<string, unknown>;
}

export interface JsonRpcResponse {
  readonly jsonrpc: '2.0';
  readonly id: string | number | null;
  readonly result?: unknown;
  readonly error?: {
    readonly code: number;
    readonly message: string;
  };
}

export interface SedgeMcpServerOptions {
  readonly source: WorkspaceDataSource;
  readonly policy?: Partial<DataAccessScopePolicy>;
  readonly callerId?: string;
  readonly onAuditEntries?: (entries: readonly DataAccessAuditEntry[]) => Promise<void> | void;
}

/**
 * Sedge 本地受控只读 MCP Server（Model Context Protocol 薄协议转换层）：
 * - 严格经由 WorkspaceDataAPIService 与 DataAccessGuard 路由，绝不绕过网关裸读磁盘；
 * - 默认关闭（enabled: false）、默认只读（readOnly: true），禁止任何写入/修改/删除工具；
 * - 每次请求后同步输出审计日志记录。
 */
export class SedgeReadOnlyMcpServer {
  private readonly guard: DataAccessGuard;
  private readonly api: WorkspaceDataAPIService;
  private readonly callerId: string;
  private readonly onAuditEntries?: (entries: readonly DataAccessAuditEntry[]) => Promise<void> | void;
  private flushedAuditCount = 0;

  constructor(options: SedgeMcpServerOptions) {
    this.guard = new DataAccessGuard({
      enabled: false,
      allowedPathPrefixes: [],
      deniedPathPrefixes: [],
      allowExternalCloudTransmission: false,
      ...options.policy,
      accessMode: 'read-only',
    });
    this.api = new WorkspaceDataAPIService(options.source, this.guard);
    this.callerId = options.callerId ?? 'mcp-local-client';
    this.onAuditEntries = options.onAuditEntries;
  }

  private async flushAudit(): Promise<void> {
    const all = this.api.getAuditLog();
    if (all.length <= this.flushedAuditCount) return;
    const delta = all.slice(this.flushedAuditCount);
    if (this.onAuditEntries) {
      await this.onAuditEntries(delta);
    }
    this.flushedAuditCount = all.length;
  }

  getAuditLog(): readonly DataAccessAuditEntry[] {
    return this.api.getAuditLog();
  }

  handleRequest(req: JsonRpcRequest & { id: string | number | null }): Promise<JsonRpcResponse>;
  handleRequest(req: JsonRpcRequest): Promise<JsonRpcResponse | null>;
  async handleRequest(req: JsonRpcRequest): Promise<JsonRpcResponse | null> {
    const isNotification = !('id' in req) || req.id === undefined;
    if (isNotification) {
      // 按 JSON-RPC 2.0 / MCP 规范，Notification（如 notifications/initialized）不返回响应
      return null;
    }
    const id = req.id ?? null;

    try {
      if (req.method === 'initialize') {
        return {
          jsonrpc: '2.0',
          id,
          result: {
            protocolVersion: '2024-11-05',
            serverInfo: {
              name: 'sedge-mcp-readonly',
              version: '0.1.0',
            },
            capabilities: {
              tools: {},
              resources: {},
            },
          },
        };
      }

      if (req.method === 'tools/list') {
        return {
          jsonrpc: '2.0',
          id,
          result: {
            tools: [
              {
                name: 'list_documents',
                description: '列出当前 Sedge 知识库中已授权可见的文档摘要（严格只读）',
                inputSchema: {
                  type: 'object',
                  properties: {
                    contentKinds: {
                      type: 'array',
                      items: { type: 'string' },
                    },
                    pathPrefix: { type: 'string' },
                  },
                },
              },
              {
                name: 'read_document_semantic',
                description: '按相对路径读取指定文档的标准化语义结构（剥离像素与样式噪音，严格只读）',
                inputSchema: {
                  type: 'object',
                  required: ['relativePath'],
                  properties: {
                    relativePath: { type: 'string' },
                  },
                },
              },
              {
                name: 'search_workspace',
                description: '在已授权范围内按关键词检索 Sedge 知识库（严格只读）',
                inputSchema: {
                  type: 'object',
                  required: ['keyword'],
                  properties: {
                    keyword: { type: 'string' },
                    contentKinds: {
                      type: 'array',
                      items: { type: 'string' },
                    },
                    limit: { type: 'number' },
                  },
                },
              },
            ],
          },
        };
      }

      if (req.method === 'tools/call') {
        const toolName = String(req.params?.name ?? '');
        const args = (req.params?.arguments ?? {}) as Record<string, unknown>;

        if (toolName === 'list_documents') {
          const docs = await this.api.listDocuments({
            ...(Array.isArray(args.contentKinds)
              ? { contentKinds: args.contentKinds as ContentKind[] }
              : {}),
            ...(typeof args.pathPrefix === 'string' ? { pathPrefix: args.pathPrefix } : {}),
            caller: { callerId: this.callerId, channel: 'mcp' },
          });
          await this.flushAudit();
          if (!this.guard.getPolicy().enabled) {
            throw new Error('AI / 外部数据访问开关默认关闭，请先在 Sedge 设置中显式开启');
          }
          return {
            jsonrpc: '2.0',
            id,
            result: {
              content: [{ type: 'text', text: JSON.stringify(docs, null, 2) }],
            },
          };
        }

        if (toolName === 'read_document_semantic') {
          const relativePath = String(args.relativePath ?? '');
          const view = await this.api.readSemanticDocument(relativePath, {
            callerId: this.callerId,
            channel: 'mcp',
          });
          await this.flushAudit();
          return {
            jsonrpc: '2.0',
            id,
            result: {
              content: [{ type: 'text', text: JSON.stringify(view, null, 2) }],
            },
          };
        }

        if (toolName === 'search_workspace') {
          const keyword = String(args.keyword ?? '');
          const hits = await this.api.searchSemantic(
            keyword,
            { callerId: this.callerId, channel: 'mcp' },
            {
              ...(Array.isArray(args.contentKinds)
                ? { contentKinds: args.contentKinds as ContentKind[] }
                : {}),
              ...(typeof args.limit === 'number' ? { limit: args.limit } : {}),
            }
          );
          await this.flushAudit();
          return {
            jsonrpc: '2.0',
            id,
            result: {
              content: [{ type: 'text', text: JSON.stringify(hits, null, 2) }],
            },
          };
        }

        return {
          jsonrpc: '2.0',
          id,
          error: { code: -32601, message: `未知或未授权的只读工具: ${toolName}` },
        };
      }

      if (req.method === 'resources/list') {
        const docs = await this.api.listDocuments({
          caller: { callerId: this.callerId, channel: 'mcp' },
        });
        await this.flushAudit();
        if (!this.guard.getPolicy().enabled) {
          throw new Error('AI / 外部数据访问开关默认关闭，无法枚举工作空间资源');
        }
        return {
          jsonrpc: '2.0',
          id,
          result: {
            resources: docs.map((d) => ({
              uri: `sedge://vault/${encodeURIComponent(d.relativePath)}`,
              name: d.title,
              mimeType: 'application/json',
            })),
          },
        };
      }

      if (req.method === 'resources/read') {
        const uri = String(req.params?.uri ?? '');
        const prefix = 'sedge://vault/';
        if (!uri.startsWith(prefix)) {
          throw new Error(`不支持的资源 URI: ${uri}`);
        }
        const relativePath = decodeURIComponent(uri.slice(prefix.length));
        const view = await this.api.readSemanticDocument(relativePath, {
          callerId: this.callerId,
          channel: 'mcp',
        });
        await this.flushAudit();
        return {
          jsonrpc: '2.0',
          id,
          result: {
            contents: [
              {
                uri,
                mimeType: 'application/json',
                text: JSON.stringify(view, null, 2),
              },
            ],
          },
        };
      }

      return {
        jsonrpc: '2.0',
        id,
        error: { code: -32601, message: `不支持的 MCP 方法: ${req.method}` },
      };
    } catch (err) {
      try {
        await this.flushAudit();
      } catch {
        // 避免审计落盘失败掩盖原始 JSON-RPC 错误
      }
      return {
        jsonrpc: '2.0',
        id,
        error: {
          code: -32000,
          message: err instanceof Error ? err.message : String(err),
        },
      };
    }
  }
}
