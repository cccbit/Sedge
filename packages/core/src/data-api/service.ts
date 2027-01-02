import type {
  ContentKind,
  DataAccessAuditEntry,
  SemanticDocumentView,
  WorkspaceDataAPI,
  WorkspaceNode,
} from '@sedge/shared-types';
import { t } from '@sedge/i18n';
import { inferContentKindFromPath, normalizeRelativePath } from '../workspace/paths';
import { DataAccessGuard, extractSemanticDocumentView } from './guard';

export interface WorkspaceDataSource {
  listTree(): Promise<WorkspaceNode[]>;
  readRawDocument(relativePath: string): Promise<string>;
  searchRaw(
    keyword: string,
    options?: { contentKinds?: ContentKind[]; limit?: number }
  ): Promise<
    Array<{
      relativePath: string;
      title: string;
      contentKind: ContentKind;
      snippet: string;
    }>
  >;
}

function flattenDocumentNodes(
  nodes: readonly WorkspaceNode[],
  out: Array<{
    relativePath: string;
    title: string;
    contentKind: ContentKind;
    updatedAtMs: number;
  }> = []
) {
  for (const node of nodes) {
    if (node.nodeType === 'document') {
      const kind = node.contentKind ?? inferContentKindFromPath(node.relativePath);
      if (kind) {
        out.push({
          relativePath: node.relativePath,
          title: node.name,
          contentKind: kind,
          updatedAtMs: node.updatedAtMs,
        });
      }
    }
    if (node.children?.length) {
      flattenDocumentNodes(node.children, out);
    }
  }
  return out;
}

/**
 * 统一受控只读 WorkspaceDataAPI 实现：
 * 所有枚举、语义读取与全文检索调用均强制经过 DataAccessGuard 权限范围过滤与审计记录，
 * 确保禁止目录在列表、读取与搜索结果中彻底不可见，为未来内置 AI 与独立 MCP Server 提供统一安全契约。
 */
const MAX_AUDIT_LOG_ENTRIES = 2000;

export class WorkspaceDataAPIService implements WorkspaceDataAPI {
  private readonly auditLog: DataAccessAuditEntry[] = [];

  constructor(
    private readonly source: WorkspaceDataSource,
    private readonly guard: DataAccessGuard
  ) {}

  private recordAudit(entry: DataAccessAuditEntry): void {
    this.auditLog.push(entry);
    if (this.auditLog.length > MAX_AUDIT_LOG_ENTRIES) {
      this.auditLog.splice(0, this.auditLog.length - MAX_AUDIT_LOG_ENTRIES);
    }
  }

  getAuditLog(): readonly DataAccessAuditEntry[] {
    return this.auditLog;
  }

  async listDocuments(filter?: {
    contentKinds?: ContentKind[];
    pathPrefix?: string;
    caller?: { callerId: string; channel: 'local' | 'mcp' | 'cloud-ai' };
  }): Promise<
    Array<{
      relativePath: string;
      title: string;
      contentKind: ContentKind;
      updatedAtMs: number;
    }>
  > {
    const channel = filter?.caller?.channel ?? 'local';
    const callerId = filter?.caller?.callerId ?? 'workspace-client';
    const policy = this.guard.getPolicy();

    if (!policy.enabled) {
      this.recordAudit({
        timestamp: new Date().toISOString(),
        callerId,
        channel,
        action: 'list',
        targetPaths: [],
        granted: false,
        reason: t('core:dataApi.errors.disabled'),
      });
      return [];
    }
    if (channel === 'cloud-ai' && !policy.allowExternalCloudTransmission) {
      this.recordAudit({
        timestamp: new Date().toISOString(),
        callerId,
        channel,
        action: 'list',
        targetPaths: [],
        granted: false,
        reason: t('core:dataApi.errors.cloudNotAllowed'),
      });
      return [];
    }

    const cleanPrefix = filter?.pathPrefix ? normalizeRelativePath(filter.pathPrefix).toLowerCase() : '';
    const tree = await this.source.listTree();
    const allDocs = flattenDocumentNodes(tree);

    const allowedDocs = allDocs.filter((doc) => {
      if (filter?.contentKinds?.length && !filter.contentKinds.includes(doc.contentKind)) {
        return false;
      }
      if (cleanPrefix) {
        const docNorm = normalizeRelativePath(doc.relativePath).toLowerCase();
        if (docNorm !== cleanPrefix && !docNorm.startsWith(`${cleanPrefix}/`)) {
          return false;
        }
      }
      return this.guard.canAccessPath(doc.relativePath, channel).allowed;
    });

    this.recordAudit({
      timestamp: new Date().toISOString(),
      callerId,
      channel,
      action: 'list',
      targetPaths: allowedDocs.map((d) => d.relativePath),
      granted: true,
    });

    return allowedDocs;
  }

  async readSemanticDocument(
    relativePath: string,
    caller: { callerId: string; channel: 'local' | 'mcp' | 'cloud-ai' }
  ): Promise<SemanticDocumentView> {
    let cleanPath: string;
    try {
      cleanPath = normalizeRelativePath(relativePath);
    } catch (err) {
      const reason = err instanceof Error ? err.message : String(err);
      this.recordAudit({
        timestamp: new Date().toISOString(),
        callerId: caller.callerId,
        channel: caller.channel,
        action: 'read',
        targetPaths: [relativePath],
        granted: false,
        reason,
      });
      throw new Error(t('core:dataApi.errors.accessDenied', { reason }));
    }

    try {
      this.guard.assertReadAccess({
        relativePaths: [cleanPath],
        callerId: caller.callerId,
        channel: caller.channel,
        action: 'read',
      });
    } catch (err) {
      this.recordAudit({
        timestamp: new Date().toISOString(),
        callerId: caller.callerId,
        channel: caller.channel,
        action: 'read',
        targetPaths: [cleanPath],
        granted: false,
        reason: err instanceof Error ? err.message : String(err),
      });
      throw err;
    }

    const contentKind = inferContentKindFromPath(cleanPath);
    if (!contentKind) {
      throw new Error(t('core:dataApi.errors.unknownContentKind', { path: cleanPath }));
    }
    const raw = await this.source.readRawDocument(cleanPath);
    const view = extractSemanticDocumentView(cleanPath, contentKind, raw);

    this.recordAudit({
      timestamp: new Date().toISOString(),
      callerId: caller.callerId,
      channel: caller.channel,
      action: 'read',
      targetPaths: [cleanPath],
      granted: true,
    });

    return view;
  }

  async searchSemantic(
    keyword: string,
    caller: { callerId: string; channel: 'local' | 'mcp' | 'cloud-ai' },
    options?: { contentKinds?: ContentKind[]; limit?: number }
  ): Promise<
    Array<{
      relativePath: string;
      title: string;
      contentKind: ContentKind;
      snippet: string;
    }>
  > {
    if (!this.guard.getPolicy().enabled) {
      const reason = t('core:dataApi.errors.disabled');
      this.recordAudit({
        timestamp: new Date().toISOString(),
        callerId: caller.callerId,
        channel: caller.channel,
        action: 'search',
        targetPaths: [],
        granted: false,
        reason,
      });
      throw new Error(t('core:dataApi.errors.accessDenied', { reason }));
    }
    if (
      caller.channel === 'cloud-ai' &&
      !this.guard.getPolicy().allowExternalCloudTransmission
    ) {
      const reason = t('core:dataApi.errors.cloudNotAllowed');
      this.recordAudit({
        timestamp: new Date().toISOString(),
        callerId: caller.callerId,
        channel: caller.channel,
        action: 'search',
        targetPaths: [],
        granted: false,
        reason,
      });
      throw new Error(t('core:dataApi.errors.accessDenied', { reason }));
    }

    const requestedLimit = options?.limit;
    if (requestedLimit !== undefined && requestedLimit <= 0) {
      return [];
    }

    // 拉取更宽候选集后再应用黑名单/白名单过滤并截断，避免黑名单结果挤占合法结果配额
    const fetchLimit = requestedLimit !== undefined ? Math.max(requestedLimit * 4, 80) : undefined;
    const rawHits = await this.source.searchRaw(keyword, {
      ...(options?.contentKinds ? { contentKinds: options.contentKinds } : {}),
      ...(fetchLimit !== undefined ? { limit: fetchLimit } : {}),
    });
    const filteredHits = rawHits.filter(
      (hit) => this.guard.canAccessPath(hit.relativePath, caller.channel).allowed
    );
    const safeHits =
      requestedLimit !== undefined ? filteredHits.slice(0, requestedLimit) : filteredHits;

    this.recordAudit({
      timestamp: new Date().toISOString(),
      callerId: caller.callerId,
      channel: caller.channel,
      action: 'search',
      targetPaths: safeHits.map((h) => h.relativePath),
      granted: true,
    });

    return safeHits;
  }
}
