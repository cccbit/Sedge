import { describe, expect, it } from 'vitest';
import { buildPresentationSlides } from '../components/MindmapPresentationModal';
import { buildMindmapSvg } from '../export-media';
import { MindmapHistoryStack } from '../history';
import {
  clipboardTreesToPlainText,
  extractTextFromZip,
  freemindToMindmap,
  markdownOutlineToMindmap,
  mindmapToMarkdownOutline,
  mindmapToOpml,
  opmlToMindmap,
  parsePlainTextToClipboardTrees,
  xmindJsonToMindmap,
} from '../io';
import { computeMindmapLayout, findDirectionalNeighbor } from '../layout';
import { toggleMarkerInList } from '../markers';
import {
  addChildNode,
  addRelation,
  addSiblingNode,
  addSummary,
  buildParentMap,
  countHiddenDescendants,
  createEmptyMindmapDocument,
  deleteNodes,
  deleteRelation,
  deleteSingleNode,
  deleteSubtree,
  duplicateNodeSubtree,
  expandToLevel,
  findParentId,
  getSubtreeTaskProgress,
  insertClipboardTrees,
  insertParentNode,
  parseMindmapDocument,
  reparentNode,
  reorderSibling,
  serializeMindmapDocument,
  serializeSubtreeToClipboard,
  toggleBoundary,
  toggleCollapse,
  toggleNodeTask,
  updateNode,
  updateRelation,
  updateSummary,
  validateExternalUrl,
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

  it('supports deleteSingleNode, insertParentNode, reorderSibling, duplicate, clipboard, and batch delete', () => {
    let doc = createEmptyMindmapDocument('总纲');
    const c1 = addChildNode(doc, 'n1', '子项 1');
    doc = c1.doc;
    const c2 = addChildNode(doc, 'n1', '子项 2');
    doc = c2.doc;

    // Backspace 单节点删除：保留子节点并提升至原父节点原位置
    const singleDel = deleteSingleNode(doc, 'n1');
    expect(singleDel.doc.nodes.n1).toBeUndefined();
    expect(singleDel.doc.nodes.root?.childrenIds).toEqual([c1.newNodeId, c2.newNodeId, 'n2']);
    expect(singleDel.nextFocusId).toBe(c1.newNodeId);

    // Shift+Tab 插入父节点
    const insertedParent = insertParentNode(singleDel.doc, c1.newNodeId, '新父级');
    const newParentId = insertedParent.newNodeId;
    expect(insertedParent.doc.nodes[newParentId]?.childrenIds).toEqual([c1.newNodeId]);
    expect(insertedParent.doc.nodes.root?.childrenIds[0]).toBe(newParentId);

    // Alt+ArrowDown / ArrowUp 同级排序
    const movedDown = reorderSibling(insertedParent.doc, newParentId, 'down');
    expect(movedDown.nodes.root?.childrenIds[1]).toBe(newParentId);
    const movedUp = reorderSibling(movedDown, newParentId, 'up');
    expect(movedUp.nodes.root?.childrenIds[0]).toBe(newParentId);

    // 复制副本与剪贴板克隆
    const dup = duplicateNodeSubtree(movedUp, newParentId);
    expect(dup.doc.nodes.root?.childrenIds).toHaveLength(4);
    const clip = serializeSubtreeToClipboard(dup.doc, newParentId)!;
    const pasted = insertClipboardTrees(dup.doc, 'n2', [clip]);
    expect(pasted.insertedRootIds).toHaveLength(1);
    expect(pasted.doc.nodes.n2?.childrenIds).toContain(pasted.insertedRootIds[0]);

    // 批量删除（同时选中父与子不报错且去重）
    const batchDel = deleteNodes(pasted.doc, [newParentId, c1.newNodeId, 'n2']);
    expect(batchDel.doc.nodes[newParentId]).toBeUndefined();
    expect(batchDel.doc.nodes[c1.newNodeId]).toBeUndefined();
    expect(batchDel.doc.nodes.n2).toBeUndefined();

    // 父索引查询 O(1)
    const pMap = buildParentMap(batchDel.doc);
    expect(findParentId(batchDel.doc, c2.newNodeId, pMap)).toBe('root');
  });

  it('supports relations, summaries, boundaries, tasks, markers, expandToLevel, and history selection restore', () => {
    let doc = createEmptyMindmapDocument('项目规划');
    const c1 = addChildNode(doc, 'n1', '任务 A');
    doc = toggleNodeTask(c1.doc, c1.newNodeId);
    doc = toggleNodeTask(doc, c1.newNodeId); // checked = true
    const c2 = addChildNode(doc, 'n1', '任务 B');
    doc = toggleNodeTask(c2.doc, c2.newNodeId); // checked = false

    expect(getSubtreeTaskProgress(doc, 'n1')).toEqual({ done: 1, total: 2 });

    // 关联线 CRUD
    const relRes = addRelation(doc, 'n1', 'n2', '依赖');
    doc = relRes.doc;
    expect(doc.relations).toHaveLength(1);
    doc = updateRelation(doc, relRes.relationId, { label: '强依赖' });
    expect(doc.relations[0]?.label).toBe('强依赖');

    // 概要与外框 CRUD
    const sumRes = addSummary(doc, 'n1', 0, 1, '阶段一汇总');
    doc = sumRes.doc;
    doc = updateSummary(doc, sumRes.summaryId, { text: 'M1 汇总' });
    doc = toggleBoundary(doc, 'n1', '核心模块');
    expect(doc.summaries?.[0]?.text).toBe('M1 汇总');
    expect(doc.boundaries?.[0]?.nodeId).toBe('n1');

    // 布局输出外框与概要几何信息
    const layout = computeMindmapLayout(doc, { n1: { width: 180, height: 48 } });
    expect(layout.nodeMap.get('n1')?.width).toBe(180);
    expect(layout.boundaries).toHaveLength(1);
    expect(layout.summaries).toHaveLength(1);

    // SVG 导出
    const svg = buildMindmapSvg(doc, layout, false);
    expect(svg).toContain('<svg');
    expect(svg).toContain('项目规划');

    // 展开/折叠到指定层级
    const lvl1 = expandToLevel(doc, 1);
    expect(lvl1.nodes.n1?.collapsed).toBe(true);
    const allOpen = expandToLevel(lvl1, Infinity);
    expect(allOpen.nodes.n1?.collapsed).toBe(false);

    // 删除关联节点自动清理关联线、概要与外框
    doc = deleteRelation(doc, relRes.relationId);
    expect(doc.relations).toHaveLength(0);
    const afterDel = deleteSubtree(doc, 'n1').doc;
    expect(afterDel.boundaries).toBeUndefined();
    expect(afterDel.summaries).toBeUndefined();

    // 标记单选互斥切换（单节点仅保留 1 个图标，再次点击取消）
    let markers = toggleMarkerInList([], 'priority-1');
    markers = toggleMarkerInList(markers, 'priority-2');
    expect(markers).toEqual(['priority-2']);
    markers = toggleMarkerInList(markers, 'sym-star');
    expect(markers).toEqual(['sym-star']);
    markers = toggleMarkerInList(markers, 'sym-star');
    expect(markers).toEqual([]);

    // 历史栈恢复选中节点
    const history = new MindmapHistoryStack();
    history.recordBeforeChange(doc, c1.newNodeId);
    const nextDoc = updateNode(doc, c1.newNodeId, { text: '已改名' });
    const snap = history.undoWithState(nextDoc, 'n2');
    expect(snap?.selectedId).toBe(c1.newNodeId);
    expect(snap?.doc.nodes[c1.newNodeId]?.text).toBe('任务 A');
  });

  it('supports new layouts (logic-left, tree-right), balanced side preservation, tree-aware keyboard navigation, and task markdown round-trip', () => {
    let doc = createEmptyMindmapDocument('架构总览');
    const c1 = addChildNode(doc, 'n1', '子模块 1');
    doc = c1.doc;
    const c2 = addChildNode(doc, 'n1', '子模块 2');
    doc = c2.doc;

    // logic-left 与 tree-right 布局
    const leftLayout = computeMindmapLayout({ ...doc, layout: 'logic-left' });
    expect(leftLayout.nodeMap.get('n1')!.x).toBeLessThan(leftLayout.nodeMap.get('root')!.x);

    const treeLayout = computeMindmapLayout({ ...doc, layout: 'tree-right' });
    expect(treeLayout.nodeMap.get('n1')!.y).toBeGreaterThan(treeLayout.nodeMap.get('root')!.y);
    expect(treeLayout.nodeMap.get('n1')!.x).toBeGreaterThan(treeLayout.nodeMap.get('root')!.x);

    // balanced 显式 side 固定
    const fixedSideDoc = updateNode({ ...doc, layout: 'balanced' }, 'n1', { side: 'left' });
    const balLayout = computeMindmapLayout(fixedSideDoc);
    expect(balLayout.nodeMap.get('n1')!.side).toBe('left');

    // 树语义导航：ArrowRight 进第一个子节点，ArrowDown 切兄弟，ArrowLeft 回父节点
    const rightLayout = computeMindmapLayout({ ...doc, layout: 'logic-right' });
    expect(findDirectionalNeighbor(rightLayout, 'n1', 'ArrowRight')).toBe(c1.newNodeId);
    expect(findDirectionalNeighbor(rightLayout, c1.newNodeId, 'ArrowDown')).toBe(c2.newNodeId);
    expect(findDirectionalNeighbor(rightLayout, c2.newNodeId, 'ArrowUp')).toBe(c1.newNodeId);
    expect(findDirectionalNeighbor(rightLayout, c1.newNodeId, 'ArrowLeft')).toBe('n1');

    // 聚焦子分支布局仅渲染该子树
    const focusedLayout = computeMindmapLayout(doc, undefined, 'n1');
    expect(focusedLayout.nodes.map((n) => n.id)).toEqual(['n1', c1.newNodeId, c2.newNodeId]);

    // Markdown 有序列表与任务勾选往返
    const mdDoc = markdownOutlineToMindmap('# 清单\n1. [x] 已完成项\n2. [ ] 待办项\n');
    const rootChildren = mdDoc.nodes[mdDoc.rootId]!.childrenIds;
    expect(mdDoc.nodes[rootChildren[0]!]?.task?.checked).toBe(true);
    expect(mdDoc.nodes[rootChildren[1]!]?.task?.checked).toBe(false);
    const exportedMd = mindmapToMarkdownOutline(mdDoc);
    expect(exportedMd).toContain('- [x] 已完成项');
    expect(exportedMd).toContain('- [ ] 待办项');
  });

  it('imports FreeMind (.mm), XMind content.json, ZIP store entry, and builds presentation slides & full SVG', async () => {
    // 1. FreeMind (.mm) 导入
    const mmXml = `
      <map version="1.0.1">
        <node TEXT="技术架构" LINK="https://example.com">
          <node TEXT="前端层" FOLDED="true">
            <node TEXT="ReactFlow 画布" />
          </node>
          <node TEXT="存储层" />
        </node>
      </map>
    `;
    const mmDoc = freemindToMindmap(mmXml);
    expect(mmDoc.title).toBe('技术架构');
    expect(mmDoc.nodes[mmDoc.rootId]?.externalUrl).toBe('https://example.com');
    expect(Object.keys(mmDoc.nodes)).toHaveLength(4);
    const firstChild = mmDoc.nodes[mmDoc.nodes[mmDoc.rootId]!.childrenIds[0]!]!;
    expect(firstChild.collapsed).toBe(true);

    // 2. XMind content.json 导入
    const xmindJson = JSON.stringify([
      {
        id: 'sheet-1',
        rootTopic: {
          title: 'XMind 根主题',
          notes: { plain: { content: '总备注' } },
          labels: ['核心'],
          children: {
            attached: [
              { title: '分支 A', href: 'https://xmind.app' },
              { title: '分支 B', branch: 'folded' },
            ],
          },
        },
      },
    ]);
    const xmindDoc = xmindJsonToMindmap(xmindJson);
    expect(xmindDoc.title).toBe('XMind 根主题');
    expect(xmindDoc.nodes[xmindDoc.rootId]?.note).toBe('总备注');
    expect(xmindDoc.nodes[xmindDoc.rootId]?.tags).toEqual(['核心']);
    expect(Object.keys(xmindDoc.nodes)).toHaveLength(3);

    // 3. 构造最小合法 ZIP (stored, method=0) 验证 extractTextFromZip
    const nameBytes = new TextEncoder().encode('content.json');
    const dataBytes = new TextEncoder().encode(xmindJson);
    const localHeader = new Uint8Array(30 + nameBytes.length + dataBytes.length);
    const lv = new DataView(localHeader.buffer);
    lv.setUint32(0, 0x04034b50, true);
    lv.setUint16(8, 0, true); // store
    lv.setUint32(18, dataBytes.length, true);
    lv.setUint32(22, dataBytes.length, true);
    lv.setUint16(26, nameBytes.length, true);
    localHeader.set(nameBytes, 30);
    localHeader.set(dataBytes, 30 + nameBytes.length);

    const cdHeader = new Uint8Array(46 + nameBytes.length);
    const cv = new DataView(cdHeader.buffer);
    cv.setUint32(0, 0x02014b50, true);
    cv.setUint16(10, 0, true);
    cv.setUint32(20, dataBytes.length, true);
    cv.setUint32(24, dataBytes.length, true);
    cv.setUint16(28, nameBytes.length, true);
    cv.setUint32(42, 0, true); // localHeaderOffset
    cdHeader.set(nameBytes, 46);

    const eocd = new Uint8Array(22);
    const ev = new DataView(eocd.buffer);
    ev.setUint32(0, 0x06054b50, true);
    ev.setUint16(8, 1, true);
    ev.setUint16(10, 1, true);
    ev.setUint32(12, cdHeader.length, true);
    ev.setUint32(16, localHeader.length, true);

    const zipBuf = new Uint8Array(localHeader.length + cdHeader.length + eocd.length);
    zipBuf.set(localHeader, 0);
    zipBuf.set(cdHeader, localHeader.length);
    zipBuf.set(eocd, localHeader.length + cdHeader.length);

    const extracted = await extractTextFromZip(zipBuf.buffer, 'content.json');
    expect(extracted).toBe(xmindJson);

    // 4. 演示模式幻灯片序列生成
    const slides = buildPresentationSlides(xmindDoc);
    expect(slides.length).toBeGreaterThanOrEqual(3);
    expect(slides[0]?.isCover).toBe(true);
    expect(slides[1]?.breadcrumb).toEqual(['XMind 根主题']);

    // 5. 完整 SVG 包含外框、概要、关联线
    let fullDoc = addRelation(xmindDoc, xmindDoc.nodes[xmindDoc.rootId]!.childrenIds[0]!, xmindDoc.nodes[xmindDoc.rootId]!.childrenIds[1]!, '关联关系').doc;
    fullDoc = toggleBoundary(fullDoc, xmindDoc.nodes[xmindDoc.rootId]!.childrenIds[0]!, '模块框');
    fullDoc = addSummary(fullDoc, fullDoc.rootId, 0, 1, '全局汇总').doc;
    const fullLayout = computeMindmapLayout(fullDoc);
    const fullSvg = buildMindmapSvg(fullDoc, fullLayout, false);
    expect(fullSvg).toContain('模块框');
    expect(fullSvg).toContain('全局汇总');
    expect(fullSvg).toContain('关联关系');
  });

  it('validates external web URLs strictly and rejects invalid values', () => {
    expect(validateExternalUrl('')).toEqual({ valid: true, normalized: undefined });
    expect(validateExternalUrl('   ')).toEqual({ valid: true, normalized: undefined });
    expect(validateExternalUrl('https://example.com/path?a=1').valid).toBe(true);
    expect(validateExternalUrl('http://localhost:3000/test').valid).toBe(true);
    expect(validateExternalUrl('http://127.0.0.1:8080').valid).toBe(true);

    expect(validateExternalUrl('example.com').valid).toBe(false);
    expect(validateExternalUrl('javascript:alert(1)').valid).toBe(false);
    expect(validateExternalUrl('ftp://example.com').valid).toBe(false);
    expect(validateExternalUrl('https://not a url').valid).toBe(false);
    expect(validateExternalUrl('https://invalidhost').valid).toBe(false);
  });

  it('parses Feishu-style vertical-bar description lines into node note on paste', () => {
    // 1. 单节点 + 全角竖线描述
    const single = parsePlainTextToClipboardTrees('节点文字\n｜ 这里是描述文字');
    expect(single).toHaveLength(1);
    expect(single[0]?.text).toBe('节点文字');
    expect(single[0]?.note).toBe('这里是描述文字');

    // 2. 嵌套多级 + 多行描述（兼容全角 ｜ 与半角 |）
    const nested = parsePlainTextToClipboardTrees(
      [
        '主节点',
        '｜ 主描述第一行',
        '| 主描述第二行',
        '  子节点A',
        '  ｜ 子描述A',
        '  子节点B',
      ].join('\n')
    );
    expect(nested).toHaveLength(1);
    expect(nested[0]?.text).toBe('主节点');
    expect(nested[0]?.note).toBe('主描述第一行\n主描述第二行');
    expect(nested[0]?.children).toHaveLength(2);
    expect(nested[0]?.children[0]?.text).toBe('子节点A');
    expect(nested[0]?.children[0]?.note).toBe('子描述A');
    expect(nested[0]?.children[1]?.text).toBe('子节点B');

    // 3. 反向序列化为纯文本后再解析应无损保留描述
    const roundTrip = parsePlainTextToClipboardTrees(clipboardTreesToPlainText(nested));
    expect(roundTrip[0]?.text).toBe('主节点');
    expect(roundTrip[0]?.note).toBe('主描述第一行\n主描述第二行');
    expect(roundTrip[0]?.children[0]?.note).toBe('子描述A');

    // 4. 首行就是竖线时（无前序节点）安全降级为普通节点不丢内容
    const leadingBar = parsePlainTextToClipboardTrees('｜ 单独一行');
    expect(leadingBar).toHaveLength(1);
    expect(leadingBar[0]?.text).toBe('｜ 单独一行');
  });
});
