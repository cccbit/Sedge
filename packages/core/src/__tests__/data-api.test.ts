import { describe, expect, it } from 'vitest';
import type { WorkspaceNode } from '@sedge/shared-types';
import {
  DEFAULT_DATA_ACCESS_POLICY,
  DataAccessGuard,
  WorkspaceDataAPIService,
  type WorkspaceDataSource,
} from '../index';

const MOCK_FILES: Record<string, string> = {
  '架构/设计原则.md': '# 架构设计原则\n本地优先 #架构\n参考 [[架构/拓扑图]]',
  '架构/拓扑图.canvas.json': JSON.stringify({
    format: 'sedge-canvas',
    schemaVersion: 1,
    title: '拓扑图',
    elements: {
      a: { id: 'a', type: 'shape', text: '前端编辑器' },
      b: { id: 'b', type: 'shape', text: 'Rust 索引库' },
      c: {
        id: 'c',
        type: 'connector',
        label: 'IPC调用',
        startBinding: { elementId: 'a', anchor: 'right' },
        endBinding: { elementId: 'b', anchor: 'left' },
      },
      r: { id: 'r', type: 'doc-ref', targetPath: '架构/设计原则.md', title: '设计原则' },
    },
  }),
  '架构/知识导图.mindmap.json': JSON.stringify({
    format: 'sedge-mindmap',
    schemaVersion: 1,
    title: '知识导图',
    rootId: 'root',
    nodes: {
      root: { id: 'root', text: 'Sedge', childrenIds: ['n1'], collapsed: false },
      n1: {
        id: 'n1',
        text: '数据库引擎',
        note: '支持多视图切换',
        docLink: '架构/设计原则.md',
        childrenIds: [],
        collapsed: false,
      },
    },
    relations: [],
  }),
  '私人日记/2026-12.md': '# 私人记录\n绝不应暴露给 AI',
};

const MOCK_TREE: WorkspaceNode[] = [
  {
    relativePath: '架构',
    name: '架构',
    fileName: '架构',
    nodeType: 'folder',
    sizeBytes: 0,
    updatedAtMs: 1,
    createdAtMs: 1,
    children: [
      {
        relativePath: '架构/设计原则.md',
        name: '设计原则',
        fileName: '设计原则.md',
        nodeType: 'document',
        contentKind: 'markdown',
        sizeBytes: 100,
        updatedAtMs: 1,
        createdAtMs: 1,
      },
      {
        relativePath: '架构/拓扑图.canvas.json',
        name: '拓扑图',
        fileName: '拓扑图.canvas.json',
        nodeType: 'document',
        contentKind: 'canvas',
        sizeBytes: 200,
        updatedAtMs: 1,
        createdAtMs: 1,
      },
      {
        relativePath: '架构/知识导图.mindmap.json',
        name: '知识导图',
        fileName: '知识导图.mindmap.json',
        nodeType: 'document',
        contentKind: 'mindmap',
        sizeBytes: 200,
        updatedAtMs: 1,
        createdAtMs: 1,
      },
    ],
  },
  {
    relativePath: '私人日记/2026-12.md',
    name: '2026-12',
    fileName: '2026-12.md',
    nodeType: 'document',
    contentKind: 'markdown',
    sizeBytes: 50,
    updatedAtMs: 1,
    createdAtMs: 1,
  },
];

const mockSource: WorkspaceDataSource = {
  async listTree() {
    return MOCK_TREE;
  },
  async readRawDocument(path) {
    const content = MOCK_FILES[path];
    if (!content) throw new Error('not found');
    return content;
  },
  async searchRaw() {
    return [
      { relativePath: '架构/设计原则.md', title: '设计原则', contentKind: 'markdown', snippet: '本地优先' },
      { relativePath: '私人日记/2026-12.md', title: '2026-12', contentKind: 'markdown', snippet: '私人记录' },
    ];
  },
};

describe('WorkspaceDataAPIService & DataAccessGuard', () => {
  it('blocks all access by default when disabled and blocks cloud-ai without explicit opt-in', async () => {
    const guard = new DataAccessGuard(DEFAULT_DATA_ACCESS_POLICY);
    const api = new WorkspaceDataAPIService(mockSource, guard);

    await expect(
      api.readSemanticDocument('架构/设计原则.md', { callerId: 'mcp-1', channel: 'mcp' })
    ).rejects.toThrow('尚未开启');

    guard.updatePolicy({
      enabled: true,
      accessMode: 'read-only',
      allowedPathPrefixes: [],
      deniedPathPrefixes: ['私人日记'],
      allowExternalCloudTransmission: false,
    });

    await expect(
      api.readSemanticDocument('架构/设计原则.md', { callerId: 'cloud-1', channel: 'cloud-ai' })
    ).rejects.toThrow('外部云端 AI');
  });

  it('enforces deniedPathPrefixes across list, read, and search while serving canvas & mindmap semantics', async () => {
    const guard = new DataAccessGuard({
      enabled: true,
      accessMode: 'read-only',
      allowedPathPrefixes: [],
      deniedPathPrefixes: ['私人日记'],
      allowExternalCloudTransmission: false,
    });
    const api = new WorkspaceDataAPIService(mockSource, guard);

    const docs = await api.listDocuments();
    expect(docs.some((d) => d.relativePath.startsWith('私人日记'))).toBe(false);
    expect(docs).toHaveLength(3);

    const searchHits = await api.searchSemantic('记录', { callerId: 'mcp-1', channel: 'mcp' });
    expect(searchHits.map((h) => h.relativePath)).toEqual(['架构/设计原则.md']);

    await expect(
      api.readSemanticDocument('私人日记/2026-12.md', { callerId: 'mcp-1', channel: 'mcp' })
    ).rejects.toThrow('禁止访问范围');

    const canvasView = await api.readSemanticDocument('架构/拓扑图.canvas.json', {
      callerId: 'mcp-1',
      channel: 'mcp',
    });
    expect(canvasView.relations).toEqual([
      { fromLabel: '前端编辑器', relationLabel: 'IPC调用', toLabel: 'Rust 索引库' },
    ]);
    expect(canvasView.links).toContain('架构/设计原则.md');

    const mindmapView = await api.readSemanticDocument('架构/知识导图.mindmap.json', {
      callerId: 'mcp-1',
      channel: 'mcp',
    });
    expect(mindmapView.links).toContain('架构/设计原则.md');
    expect(mindmapView.plainText).toContain('支持多视图切换');
    expect(api.getAuditLog().length).toBeGreaterThanOrEqual(4);
  });

  it('prevents case-insensitive blacklist bypass and empty-array policy bypass', () => {
    const guard = new DataAccessGuard({
      enabled: true,
      accessMode: 'read-only',
      allowedPathPrefixes: [],
      deniedPathPrefixes: ['Secrets'],
      allowExternalCloudTransmission: false,
    });

    expect(() =>
      guard.assertReadAccess({
        relativePaths: ['SECRETS/keys.md'],
        callerId: 'mcp-1',
        channel: 'mcp',
        action: 'read',
      })
    ).toThrow('禁止访问范围');

    expect(() =>
      guard.assertReadAccess({
        relativePaths: [],
        callerId: 'cloud-1',
        channel: 'cloud-ai',
        action: 'list',
      })
    ).toThrow('外部云端 AI');
  });
});
