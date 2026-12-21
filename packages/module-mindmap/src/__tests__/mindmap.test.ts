import { describe, expect, it } from 'vitest';
import { MindmapHistoryStack } from '../history';
import {
  markdownOutlineToMindmap,
  mindmapToMarkdownOutline,
  mindmapToOpml,
  opmlToMindmap,
} from '../io';
import { computeMindmapLayout, findDirectionalNeighbor } from '../layout';
import {
  addChildNode,
  addSiblingNode,
  countHiddenDescendants,
  createEmptyMindmapDocument,
  deleteSubtree,
  parseMindmapDocument,
  reparentNode,
  serializeMindmapDocument,
  toggleCollapse,
  updateNode,
} from '../model';
import { extractMindmapSemanticView } from '../semantic';

describe('module-mindmap domain engine', () => {
  it('handles tree mutations, cycle prevention on reparent, and undo/redo', () => {
    let doc = createEmptyMindmapDocument('知识体系');
    const history = new MindmapHistoryStack();

    history.recordBeforeChange(doc);
    const added = addChildNode(doc, 'n1', '子分支 A');
    doc = added.doc;
    expect(doc.nodes.n1?.childrenIds).toContain(added.newNodeId);

    history.recordBeforeChange(doc);
    const sibling = addSiblingNode(doc, added.newNodeId, '同级分支 B');
    doc = sibling.doc;
    expect(doc.nodes.n1?.childrenIds).toEqual([added.newNodeId, sibling.newNodeId]);

    // 环路防护：禁止将 n1 挂载到其自身后代子分支 A 下
    const illegalReparent = reparentNode(doc, 'n1', added.newNodeId);
    expect(illegalReparent.nodes[added.newNodeId]?.childrenIds).not.toContain('n1');

    // 合法重挂载：将同级分支 B 移动到 n2 下
    const legalReparent = reparentNode(doc, sibling.newNodeId, 'n2');
    expect(legalReparent.nodes.n2?.childrenIds).toContain(sibling.newNodeId);
    expect(legalReparent.nodes.n1?.childrenIds).not.toContain(sibling.newNodeId);

    // 折叠计数
    const collapsed = toggleCollapse(doc, 'n1');
    expect(collapsed.nodes.n1?.collapsed).toBe(true);
    expect(countHiddenDescendants(collapsed, 'n1')).toBe(2);

    // 撤销恢复
    const undone = history.undo(doc)!;
    expect(undone.nodes.n1?.childrenIds).toEqual([added.newNodeId]);

    // 删除子树
    const deleted = deleteSubtree(undone, added.newNodeId);
    expect(deleted.doc.nodes[added.newNodeId]).toBeUndefined();
    expect(deleted.nextFocusId).toBe('n1');
  });

  it('computes d3-flextree layouts for logic-right, balanced, and org-down modes', () => {
    const base = createEmptyMindmapDocument('核心架构');
    const rightLayout = computeMindmapLayout({ ...base, layout: 'logic-right' });
    expect(rightLayout.nodes).toHaveLength(3);
    expect(rightLayout.nodeMap.get('n1')!.x).toBeGreaterThan(rightLayout.nodeMap.get('root')!.x);

    const balancedLayout = computeMindmapLayout({ ...base, layout: 'balanced' });
    expect(balancedLayout.nodeMap.get('n1')!.side).toBe('right');
    expect(balancedLayout.nodeMap.get('n2')!.side).toBe('left');
    expect(balancedLayout.nodeMap.get('n2')!.x).toBeLessThan(balancedLayout.nodeMap.get('root')!.x);

    const orgLayout = computeMindmapLayout({ ...base, layout: 'org-down' });
    expect(orgLayout.nodeMap.get('n1')!.y).toBeGreaterThan(orgLayout.nodeMap.get('root')!.y);

    // 方向键空间导航
    const rightNeighbor = findDirectionalNeighbor(rightLayout, 'root', 'ArrowRight');
    expect(rightNeighbor).toBeTruthy();
  });

  it('round-trips OPML 2.0 and Markdown outlines accurately', () => {
    let doc = createEmptyMindmapDocument('产品路线图');
    const c1 = addChildNode(doc, 'n1', '第一阶段：底座');
    doc = updateNode(c1.doc, c1.newNodeId, { note: '含中文 FTS5 索引' });

    const opml = mindmapToOpml(doc);
    expect(opml).toContain('<opml version="2.0">');
    expect(opml).toContain('_note="含中文 FTS5 索引"');

    const importedOpml = opmlToMindmap(opml);
    expect(importedOpml.nodes[importedOpml.rootId]?.text).toBe('产品路线图');
    expect(Object.keys(importedOpml.nodes)).toHaveLength(4);

    const md = mindmapToMarkdownOutline(doc);
    expect(md).toContain('# 产品路线图');
    expect(md).toContain('  - 第一阶段：底座');

    const importedMd = markdownOutlineToMindmap(md);
    expect(importedMd.nodes[importedMd.rootId]?.text).toBe('产品路线图');
    expect(Object.keys(importedMd.nodes)).toHaveLength(4);
  });

  it('extracts semantic outline, notes, docLink, and enforces forward-compat read-only', () => {
    let doc = createEmptyMindmapDocument('知识网络');
    doc = updateNode(doc, 'n1', {
      text: '存储设计 #架构',
      note: '本地优先',
      docLink: '架构/存储规范.md',
    });

    const semantic = extractMindmapSemanticView('导图/知识网络.mindmap.json', serializeMindmapDocument(doc));
    expect(semantic.outline).toHaveLength(3);
    expect(semantic.links).toContain('架构/存储规范.md');
    expect(semantic.tags).toContain('架构');
    expect(semantic.plainText).toContain('本地优先');

    const future = parseMindmapDocument(JSON.stringify({ schemaVersion: 5, rootId: 'root', nodes: { root: { id: 'root', text: 'v5', childrenIds: [] } } }));
    expect(future.readOnly).toBe(true);
  });

  it('safely breaks cycles in malformed mindmap JSON without stack overflow and protects corrupted JSON as read-only', () => {
    const cyclicJson = JSON.stringify({
      format: 'sedge-mindmap',
      schemaVersion: 1,
      title: '环路导图',
      rootId: 'root',
      nodes: {
        root: { id: 'root', text: '根', childrenIds: ['a'], collapsed: false },
        a: { id: 'a', text: 'A', childrenIds: ['b'], collapsed: false },
        b: { id: 'b', text: 'B', childrenIds: ['a', 'root'], collapsed: false },
      },
      relations: [],
    });

    const parsed = parseMindmapDocument(cyclicJson);
    expect(parsed.document.nodes.b?.childrenIds).toEqual([]);
    const layout = computeMindmapLayout(parsed.document);
    expect(layout.nodes).toHaveLength(3);

    const corrupted = parseMindmapDocument('{not valid json');
    expect(corrupted.readOnly).toBe(true);
  });
});
