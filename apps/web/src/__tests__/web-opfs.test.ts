import { describe, expect, it } from 'vitest';
import { WebOpfsPlatformAdapter } from '../platform/opfs-adapter';

describe('Web OPFS PlatformAdapter, hybrid Chinese search & ZIP roundtrip', () => {
  it('persists all 5 content kinds, supports 1-2 char Chinese hybrid search, and exports/restores valid ZIP archives', async () => {
    const webA = new WebOpfsPlatformAdapter('vault-a');
    const rootA = await webA.getDefaultWorkspacePath();
    await webA.openOrInitWorkspace(rootA);

    await webA.createDocument(rootA, {
      parentFolderPath: '',
      name: '架构思考',
      contentKind: 'markdown',
      initialContent: '# 架构\n本地优先知识库与画板协作',
    });
    await webA.createDocument(rootA, { parentFolderPath: '', name: '会议纪要', contentKind: 'document' });
    await webA.createDocument(rootA, { parentFolderPath: '', name: '系统拓扑', contentKind: 'canvas' });
    await webA.createDocument(rootA, { parentFolderPath: '', name: '知识树', contentKind: 'mindmap' });
    await webA.createDocument(rootA, { parentFolderPath: '', name: '任务库', contentKind: 'database' });

    const treeA = await webA.listWorkspaceTree(rootA);
    expect(treeA.length).toBeGreaterThanOrEqual(6);

    // 中文双字词（画板）与单字（树）混合检索验证
    const twoCharHits = await webA.searchWorkspace(rootA, { keyword: '画板' });
    expect(twoCharHits.some((h) => h.relativePath === '架构思考.md')).toBe(true);

    const oneCharHits = await webA.searchWorkspace(rootA, { keyword: '树' });
    expect(oneCharHits.some((h) => h.relativePath === '知识树.mindmap.json')).toBe(true);

    // 整库 ZIP 导出 -> 另一个全新 Web 实例 dry-run 校验 -> 安全恢复
    const exported = await webA.exportVaultZip(rootA);
    expect(exported.fileCount).toBeGreaterThanOrEqual(6);

    const webB = new WebOpfsPlatformAdapter('vault-b');
    const rootB = await webB.getDefaultWorkspacePath();

    const dry = await webB.validateAndRestoreVaultZip(rootB, exported.outputPath, true);
    expect(dry.valid).toBe(true);
    expect(dry.noteFileCount).toBeGreaterThanOrEqual(6);
    expect(dry.restoredFiles).toBeUndefined();

    const restored = await webB.validateAndRestoreVaultZip(rootB, exported.outputPath, false);
    expect(restored.valid).toBe(true);
    expect(restored.restoredFiles).toBeGreaterThanOrEqual(6);

    const readBack = await webB.readDocumentText(rootB, '架构思考.md');
    expect(readBack).toContain('本地优先知识库与画板协作');
  });
});
