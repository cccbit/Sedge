import { describe, expect, it } from 'vitest';
import type { SyncManifestV1 } from '@sedge/shared-types';
import {
  IncrementalSyncEngine,
  MemorySyncRemoteProvider,
  type SyncLocalStore,
} from '../sync';

class MemoryLocalDeviceStore implements SyncLocalStore {
  private readonly files = new Map<string, string>();
  private readonly baseSnapshots = new Map<string, string>();
  private baseManifest: SyncManifestV1 | null = null;

  constructor(
    readonly deviceId: string,
    readonly deviceName: string,
    initialFiles: Record<string, string> = {}
  ) {
    for (const [k, v] of Object.entries(initialFiles)) {
      this.files.set(k, v);
    }
  }

  async listSyncablePaths(): Promise<string[]> {
    return Array.from(this.files.keys());
  }

  async readFile(relativePath: string): Promise<string | null> {
    return this.files.get(relativePath) ?? null;
  }

  async writeFile(relativePath: string, content: string): Promise<void> {
    this.files.set(relativePath, content);
  }

  async deleteFile(relativePath: string): Promise<void> {
    this.files.delete(relativePath);
  }

  async readBaseManifest(): Promise<SyncManifestV1 | null> {
    return this.baseManifest
      ? (JSON.parse(JSON.stringify(this.baseManifest)) as SyncManifestV1)
      : null;
  }

  async writeBaseManifest(manifest: SyncManifestV1): Promise<void> {
    this.baseManifest = JSON.parse(JSON.stringify(manifest)) as SyncManifestV1;
  }

  async readBaseSnapshot(relativePath: string): Promise<string | null> {
    return this.baseSnapshots.get(relativePath) ?? null;
  }

  async writeBaseSnapshot(relativePath: string, content: string): Promise<void> {
    this.baseSnapshots.set(relativePath, content);
  }

  allFiles(): Record<string, string> {
    return Object.fromEntries(this.files.entries());
  }
}

describe('Phase 4 multi-device incremental sync & conflict safety', () => {
  it('detects 100% of offline concurrent edits across Markdown, Document, Canvas, Mindmap & Database with zero silent data loss', async () => {
    const remote = new MemorySyncRemoteProvider();

    const baseDb = JSON.stringify({
      schema: {
        format: 'sedge-database',
        schemaVersion: 1,
        title: '需求池',
        columns: [
          { id: 'col_title', name: '标题', type: 'title' },
          { id: 'col_owner', name: '负责人', type: 'text' },
          { id: 'col_status', name: '状态', type: 'text' },
        ],
      },
      records: [
        {
          id: 'rec_01',
          createdAt: 1000,
          updatedAt: 1000,
          values: { col_title: '同步引擎', col_owner: 'Alice', col_status: '进行中' },
        },
        {
          id: 'rec_02',
          createdAt: 1001,
          updatedAt: 1001,
          values: { col_title: '移动端适配', col_owner: 'Bob', col_status: '待开始' },
        },
      ],
    });

    const devA = new MemoryLocalDeviceStore('dev-win', 'WinPC', {
      '设计方案.md': '# 架构\n初始版本',
      '双周复盘.doc.json': JSON.stringify({ format: 'sedge-richtext', schemaVersion: 1, doc: { type: 'doc', content: [{ type: 'paragraph', text: '基线' }] } }),
      '系统拓扑.canvas.json': JSON.stringify({ format: 'sedge-canvas', schemaVersion: 1, elements: { a: { id: 'a', text: '基线节点' } } }),
      '读书大纲.mindmap.json': JSON.stringify({ format: 'sedge-mindmap', schemaVersion: 1, rootId: 'r', nodes: { r: { id: 'r', text: '基线根' } } }),
      '需求池.table': baseDb,
    });
    const devB = new MemoryLocalDeviceStore('dev-mac', 'MacBook');

    const engineA = new IncrementalSyncEngine(devA, remote);
    const engineB = new IncrementalSyncEngine(devB, remote);

    // 1. 设备 A 首次同步上传，设备 B 同步拉取建立共同 baseHash
    const initA = await engineA.syncOnce(new Date('2026-12-20T10:00:00Z'));
    expect(initA.uploaded).toHaveLength(5);
    expect(initA.conflicts).toHaveLength(0);

    const initB = await engineB.syncOnce(new Date('2026-12-20T10:01:00Z'));
    expect(initB.downloaded).toHaveLength(5);
    expect(initB.conflicts).toHaveLength(0);

    // 2. 两台设备同时离线修改全部五类文件
    await devA.writeFile('设计方案.md', '# 架构\nWinPC 离线修改');
    await devB.writeFile('设计方案.md', '# 架构\nMacBook 离线修改');

    await devA.writeFile('双周复盘.doc.json', JSON.stringify({ format: 'sedge-richtext', schemaVersion: 1, doc: { type: 'doc', content: [{ type: 'paragraph', text: 'WinPC 复盘' }] } }));
    await devB.writeFile('双周复盘.doc.json', JSON.stringify({ format: 'sedge-richtext', schemaVersion: 1, doc: { type: 'doc', content: [{ type: 'paragraph', text: 'MacBook 复盘' }] } }));

    await devA.writeFile('系统拓扑.canvas.json', JSON.stringify({ format: 'sedge-canvas', schemaVersion: 1, elements: { a: { id: 'a', text: 'WinPC 拓扑' } } }));
    await devB.writeFile('系统拓扑.canvas.json', JSON.stringify({ format: 'sedge-canvas', schemaVersion: 1, elements: { a: { id: 'a', text: 'MacBook 拓扑' } } }));

    await devA.writeFile('读书大纲.mindmap.json', JSON.stringify({ format: 'sedge-mindmap', schemaVersion: 1, rootId: 'r', nodes: { r: { id: 'r', text: 'WinPC 导图' } } }));
    await devB.writeFile('读书大纲.mindmap.json', JSON.stringify({ format: 'sedge-mindmap', schemaVersion: 1, rootId: 'r', nodes: { r: { id: 'r', text: 'MacBook 导图' } } }));

    // 数据库：rec_01 修改同一单元格 col_status（应产生字段冲突并保留双端值）；
    // rec_02 两端修改不同字段（col_owner vs col_status -> 应自动无损合并！）
    const dbA = JSON.parse(baseDb);
    dbA.records[0].values.col_status = '已完成-WinPC';
    dbA.records[1].values.col_owner = 'Charlie';
    await devA.writeFile('需求池.table', JSON.stringify(dbA));

    const dbB = JSON.parse(baseDb);
    dbB.records[0].values.col_status = '评审中-MacBook';
    dbB.records[1].values.col_status = '进行中';
    await devB.writeFile('需求池.table', JSON.stringify(dbB));

    // 3. 设备 A 先上线推送
    const pushA = await engineA.syncOnce(new Date('2026-12-20T11:00:00Z'));
    expect(pushA.uploaded).toHaveLength(5);
    expect(pushA.conflicts).toHaveLength(0);

    // 4. 设备 B 上线触发三路冲突检测与差异化保护
    const syncB = await engineB.syncOnce(new Date('2026-12-20T11:05:00Z'));
    expect(syncB.errors).toHaveLength(0);
    expect(syncB.conflicts).toHaveLength(5);

    const byPath = new Map(syncB.conflicts.map((c) => [c.path, c]));
    expect(byPath.get('设计方案.md')?.resolutionKind).toBe('markdown-conflict-copy');
    expect(byPath.get('双周复盘.doc.json')?.resolutionKind).toBe('document-conflict-copy');
    expect(byPath.get('系统拓扑.canvas.json')?.resolutionKind).toBe('canvas-conflict-copy');
    expect(byPath.get('读书大纲.mindmap.json')?.resolutionKind).toBe('mindmap-conflict-copy');
    expect(byPath.get('需求池.table')?.resolutionKind).toBe('database-field-conflicts');

    // 验证四类文档均生成独立冲突副本且双方内容完整保留
    for (const p of ['设计方案.md', '双周复盘.doc.json', '系统拓扑.canvas.json', '读书大纲.mindmap.json']) {
      const copyPath = byPath.get(p)!.conflictCopyPath!;
      expect(copyPath).toContain('.conflict-WinPC-');
      expect(await devB.readFile(p)).toContain('MacBook');
      expect(await devB.readFile(copyPath)).toContain('WinPC');
    }

    // 验证数据库：rec_02 不同字段无损合并，rec_01 同格冲突完整保留远端值于 _conflicts
    const mergedDbRaw = await devB.readFile('需求池.table');
    const mergedDb = JSON.parse(mergedDbRaw!) as {
      records: Array<{
        id: string;
        values: Record<string, unknown>;
        _conflicts?: Array<{ fieldId: string; localValue: unknown; remoteValue: unknown; remoteDevice: string }>;
      }>;
    };
    const rec01 = mergedDb.records.find((r) => r.id === 'rec_01')!;
    const rec02 = mergedDb.records.find((r) => r.id === 'rec_02')!;

    expect(rec02.values.col_owner).toBe('Charlie');
    expect(rec02.values.col_status).toBe('进行中');

    expect(rec01.values.col_status).toBe('评审中-MacBook');
    expect(rec01._conflicts).toHaveLength(1);
    expect(rec01._conflicts![0]!.remoteValue).toBe('已完成-WinPC');
    expect(rec01._conflicts![0]!.remoteDevice).toBe('WinPC');
  });

  it('stops auto-merge and creates a full conflict table copy when database schema diverges on both sides', async () => {
    const remote = new MemorySyncRemoteProvider();
    const baseDb = JSON.stringify({
      schema: { format: 'sedge-database', schemaVersion: 1, columns: [{ id: 'c1', name: '名称', type: 'title' }] },
      records: [],
    });

    const devA = new MemoryLocalDeviceStore('a', 'WinPC', { '项目.table': baseDb });
    const devB = new MemoryLocalDeviceStore('b', 'MacBook');
    const engineA = new IncrementalSyncEngine(devA, remote);
    const engineB = new IncrementalSyncEngine(devB, remote);

    await engineA.syncOnce();
    await engineB.syncOnce();

    const dbA = JSON.parse(baseDb);
    dbA.schema.columns.push({ id: 'c2', name: '预算', type: 'number' });
    await devA.writeFile('项目.table', JSON.stringify(dbA));

    const dbB = JSON.parse(baseDb);
    dbB.schema.columns.push({ id: 'c3', name: '优先级', type: 'select' });
    await devB.writeFile('项目.table', JSON.stringify(dbB));

    await engineA.syncOnce();
    const resB = await engineB.syncOnce();

    expect(resB.conflicts).toHaveLength(1);
    expect(resB.conflicts[0]!.resolutionKind).toBe('database-schema-conflict-copy');
    expect(resB.conflicts[0]!.conflictCopyPath).toContain('.conflict-WinPC-');
  });
});
