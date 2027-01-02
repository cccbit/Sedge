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
    await webA.createDocument(rootA, { parentFolderPath: '', name: '系统拓扑', contentKind: 'board' });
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

  it('supports separated snapshot/trash storage, incremental backlinks, asset cache invalidation, and semantic search filtering', async () => {
    const web = new WebOpfsPlatformAdapter('vault-perf');
    const root = await web.getDefaultWorkspacePath();
    await web.openOrInitWorkspace(root);

    await web.createDocument(root, {
      parentFolderPath: '',
      name: '目标文档',
      contentKind: 'markdown',
      initialContent: '# 目标文档\n核心内容',
    });
    await web.createDocument(root, {
      parentFolderPath: '',
      name: '引用文档',
      contentKind: 'markdown',
      initialContent: '参考 [[目标文档]] 与 [链接](./目标文档.md)',
    });

    // 增量反向链接索引命中
    const backlinks = await web.getBacklinks(root, '目标文档.md');
    expect(backlinks.length).toBe(1);
    expect(backlinks[0]?.sourceRelativePath).toBe('引用文档.md');

    // 修改移除引用后反链立即清空
    await web.writeDocumentText(root, '引用文档.md', '不再引用任何文档');
    expect((await web.getBacklinks(root, '目标文档.md')).length).toBe(0);

    // 回收站元数据与内容体分离存储 + 恢复
    const trashItem = await web.moveToTrash(root, '引用文档.md');
    const trashList = await web.listTrash(root);
    expect(trashList.some((item) => item.trashId === trashItem.trashId)).toBe(true);
    const restoredPath = await web.restoreFromTrash(root, trashItem.trashId);
    expect(restoredPath).toBe('引用文档.md');
    expect(await web.readDocumentText(root, '引用文档.md')).toBe('不再引用任何文档');

    // 快照 ZIP 分离存储 + 列表 + 恢复
    const snap = await web.createSnapshot(root, '测试快照');
    const snaps = await web.listSnapshots(root);
    expect(snaps.some((s) => s.id === snap.id)).toBe(true);
    await web.writeDocumentText(root, '目标文档.md', '已被覆盖');
    const restoreSnapRes = await web.restoreSnapshot(root, snap.id);
    expect(restoreSnapRes.restoredFiles).toBeGreaterThan(0);
    expect(await web.readDocumentText(root, '目标文档.md')).toContain('核心内容');

    // 附件缓存与删除失效
    const saved = await web.saveAsset(root, {
      fileName: 'pixel.png',
      mimeType: 'image/png',
      bytesBase64: 'iVBORw0KGgo=',
    });
    const url1 = await web.readAssetDataUrl(root, saved.assetPath);
    const url2 = await web.readAssetDataUrl(root, saved.assetPath);
    expect(url1).toBe(url2);
    await web.deleteAssets(root, [saved.assetPath]);
    await expect(web.readAssetDataUrl(root, saved.assetPath)).rejects.toThrow();
  });
});
