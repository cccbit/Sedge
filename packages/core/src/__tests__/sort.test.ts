import { describe, expect, it } from 'vitest';
import type { WorkspaceNode, WorkspaceTreeSortConfig } from '@sedge/shared-types';
import {
  appendFileNameToManualOrder,
  insertFileNameIntoManualOrder,
  mergePairedDocumentEntries,
  migrateSortConfigOnPathChange,
  parseLegacyTreeSortMode,
  removePathFromSortConfig,
  reorderSiblingInSortConfig,
  resolveFolderSortPolicy,
  setDefaultTreeSortPolicy,
  setFolderTreeSortOverride,
  sortPairedWorkspaceEntries,
} from '../workspace/sort';

function makeFolder(name: string, parent = '', updatedAtMs = 1000, createdAtMs = 1000): WorkspaceNode {
  const relativePath = parent ? `${parent}/${name}` : name;
  return {
    relativePath,
    name,
    fileName: name,
    nodeType: 'folder',
    sizeBytes: 0,
    updatedAtMs,
    createdAtMs,
    children: [],
  };
}

function makeDoc(
  name: string,
  kind: 'document' | 'markdown' | 'database' | 'canvas' | 'mindmap' = 'document',
  parent = '',
  updatedAtMs = 1000,
  createdAtMs = 1000
): WorkspaceNode {
  const extMap = {
    document: '.doc.json',
    markdown: '.md',
    database: '.table',
    canvas: '.canvas.json',
    mindmap: '.mindmap.json',
  };
  const fileName = `${name}${extMap[kind]}`;
  const relativePath = parent ? `${parent}/${fileName}` : fileName;
  return {
    relativePath,
    name,
    fileName,
    nodeType: 'document',
    contentKind: kind,
    sizeBytes: 128,
    updatedAtMs,
    createdAtMs,
  };
}

describe('workspace tree sort engine', () => {
  it('supports natural numeric and Chinese name sorting with foldersFirst', () => {
    const nodes: WorkspaceNode[] = [
      makeDoc('第10章 总结', 'document'),
      makeDoc('第2章 架构', 'document'),
      makeDoc('第1章 简介', 'document'),
      makeFolder('资料库'),
      makeFolder('项目'),
    ];
    const entries = mergePairedDocumentEntries(nodes);
    const sorted = sortPairedWorkspaceEntries(entries, '');
    expect(sorted.map((e) => e.node.name)).toEqual([
      '项目',
      '资料库',
      '第1章 简介',
      '第2章 架构',
      '第10章 总结',
    ]);
  });

  it('merges paired parent document + folder and classifies parent doc as document', () => {
    const nodes: WorkspaceNode[] = [
      makeFolder('纯文件夹'),
      makeDoc('产品规划', 'document'),
      makeFolder('产品规划'),
      makeDoc('普通文档', 'markdown'),
    ];
    const entries = mergePairedDocumentEntries(nodes);
    expect(entries).toHaveLength(3);
    const paired = entries.find((e) => e.node.name === '产品规划');
    expect(paired?.pairedFolder?.relativePath).toBe('产品规划');

    // foldersFirst = true 时：纯文件夹在前，母文档归类为文档与普通文档按名称排
    const sorted = sortPairedWorkspaceEntries(entries, '', {
      defaultPolicy: { mode: 'name', direction: 'asc', foldersFirst: true },
    });
    expect(sorted.map((e) => e.node.name)).toEqual(['纯文件夹', '产品规划', '普通文档']);

    // foldersFirst = false 时：纯文件夹与文档自由混排
    const mixed = sortPairedWorkspaceEntries(entries, '', {
      defaultPolicy: { mode: 'name', direction: 'asc', foldersFirst: false },
    });
    expect(mixed.map((e) => e.node.name)).toEqual(['产品规划', '纯文件夹', '普通文档']);
  });

  it('supports per-folder sort overrides and resetting back to global', () => {
    const diaryDocs = [
      makeDoc('2026-01-01', 'markdown', '日记', 100, 100),
      makeDoc('2026-01-03', 'markdown', '日记', 300, 300),
      makeDoc('2026-01-02', 'markdown', '日记', 200, 200),
    ];

    let cfg: WorkspaceTreeSortConfig = setDefaultTreeSortPolicy(undefined, {
      mode: 'name',
      direction: 'asc',
      foldersFirst: true,
    });
    cfg = setFolderTreeSortOverride(cfg, '日记', {
      mode: 'created',
      direction: 'desc',
      foldersFirst: true,
    });

    expect(resolveFolderSortPolicy(cfg, '日记').isOverridden).toBe(true);
    expect(resolveFolderSortPolicy(cfg, '其他').isOverridden).toBe(false);

    const sortedDiary = sortPairedWorkspaceEntries(
      mergePairedDocumentEntries(diaryDocs),
      '日记',
      cfg
    );
    expect(sortedDiary.map((e) => e.node.name)).toEqual([
      '2026-01-03',
      '2026-01-02',
      '2026-01-01',
    ]);

    // 恢复跟随全局
    const resetCfg = setFolderTreeSortOverride(cfg, '日记', null);
    expect(resolveFolderSortPolicy(resetCfg, '日记').isOverridden).toBe(false);
    const resetSorted = sortPairedWorkspaceEntries(
      mergePairedDocumentEntries(diaryDocs),
      '日记',
      resetCfg
    );
    expect(resetSorted.map((e) => e.node.name)).toEqual([
      '2026-01-01',
      '2026-01-02',
      '2026-01-03',
    ]);
  });

  it('auto-switches to manual sort on sibling reorder and preserves mixed folder/doc order', () => {
    const nodes = [
      makeFolder('项目'),
      makeDoc('概览', 'document'),
      makeDoc('待办', 'database'),
    ];
    const initialOrder = ['项目', '概览.doc.json', '待办.table'];

    // 根目录自动排序下拖拽「待办」到「项目」上方 -> 全局自动切为 manual
    const res = reorderSiblingInSortConfig(
      undefined,
      '',
      initialOrder,
      '待办.table',
      '项目',
      'before'
    );
    expect(res.autoSwitchedToManualScope).toBe('global');
    expect(res.nextConfig.defaultPolicy.mode).toBe('manual');

    const sorted = sortPairedWorkspaceEntries(
      mergePairedDocumentEntries(nodes),
      '',
      res.nextConfig
    );
    expect(sorted.map((e) => e.node.fileName)).toEqual([
      '待办.table',
      '项目',
      '概览.doc.json',
    ]);

    // 子目录在全局自动排序下拖拽 -> 仅对子目录设置 manual 覆盖，不打乱全局
    const subRes = reorderSiblingInSortConfig(
      undefined,
      '项目',
      ['A.md', 'B.md'],
      'B.md',
      'A.md',
      'before'
    );
    expect(subRes.autoSwitchedToManualScope).toBe('folder');
    expect(subRes.nextConfig.defaultPolicy.mode).toBe('name');
    expect(subRes.nextConfig.folderOverrides?.['项目']?.mode).toBe('manual');
  });

  it('appends new nodes to end in manual mode and migrates paths on rename/move/trash', () => {
    let cfg: WorkspaceTreeSortConfig = {
      defaultPolicy: { mode: 'manual', direction: 'asc', foldersFirst: false },
      folderOverrides: {
        '产品规划': { mode: 'created', direction: 'desc', foldersFirst: true },
        '产品规划/子目录': { mode: 'updated', direction: 'desc', foldersFirst: true },
      },
      manualOrder: {
        '': ['产品规划.doc.json', '随手记.md'],
        '产品规划': ['子文档1.md', '子目录'],
      },
    };

    // 新建文档追加到末尾（决策 4-A）
    cfg = appendFileNameToManualOrder(cfg, '', '新建笔记.md');
    expect(cfg.manualOrder?.['']).toEqual(['产品规划.doc.json', '随手记.md', '新建笔记.md']);

    // 重命名带伴生文件夹的母文档：原地替换且同步迁移伴生目录 key
    cfg = migrateSortConfigOnPathChange(cfg, '产品规划.doc.json', '路线图.doc.json', {
      isFolder: false,
      oldPairedFolderPath: '产品规划',
      newPairedFolderPath: '路线图',
    });
    expect(cfg.manualOrder?.['']).toEqual(['路线图.doc.json', '随手记.md', '新建笔记.md']);
    expect(cfg.manualOrder?.['路线图']).toEqual(['子文档1.md', '子目录']);
    expect(cfg.folderOverrides?.['路线图']?.mode).toBe('created');
    expect(cfg.folderOverrides?.['路线图/子目录']?.mode).toBe('updated');

    // 跨目录插入到指定锚点前
    const inserted = insertFileNameIntoManualOrder(
      cfg,
      '路线图',
      ['子文档1.md', '子目录'],
      '随手记.md',
      '子文档1.md',
      'before'
    );
    expect(inserted.nextConfig.manualOrder?.['路线图']).toEqual([
      '随手记.md',
      '子文档1.md',
      '子目录',
    ]);

    // 移入回收站清理条目与子树
    const cleaned = removePathFromSortConfig(inserted.nextConfig, '路线图.doc.json', {
      isFolder: false,
      pairedFolderPath: '路线图',
    });
    expect(cleaned.manualOrder?.['']).toEqual(['随手记.md', '新建笔记.md']);
    expect(cleaned.manualOrder?.['路线图']).toBeUndefined();
    expect(cleaned.folderOverrides?.['路线图']).toBeUndefined();
    expect(cleaned.folderOverrides?.['路线图/子目录']).toBeUndefined();
  });

  it('migrates legacy localStorage sort modes', () => {
    expect(parseLegacyTreeSortMode('name-desc')).toEqual({
      mode: 'name',
      direction: 'desc',
      foldersFirst: true,
    });
    expect(parseLegacyTreeSortMode('updated-desc')).toEqual({
      mode: 'updated',
      direction: 'desc',
      foldersFirst: true,
    });
    expect(parseLegacyTreeSortMode('unknown')).toBeNull();
  });
});
