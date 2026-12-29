import { describe, expect, it } from 'vitest';
import { exportCanvasToSvg } from '../export';
import {
  MINDMAP_LAYOUT_GROUPS,
  addMindmapChildNode,
  addMindmapSiblingNode,
  collectMindmapText,
  computeMindmapLayout,
  createDefaultMindmapRoot,
  deleteMindmapNodeById,
  toggleMindmapNodeCollapse,
  updateMindmapNodeText,
} from '../mindmap';
import {
  createEmptyCanvasDocument,
  createMindmapElement,
  parseCanvasDocument,
  serializeCanvasDocument,
} from '../model';
import { extractCanvasSemanticView } from '../semantic';
import type { MindmapLayoutType } from '../types';

describe('module-canvas mindmap engine', () => {
  const allLayouts: MindmapLayoutType[] = MINDMAP_LAYOUT_GROUPS.flatMap((g) =>
    g.items.map((item) => item.id)
  );

  it('supports all 9 Feishu-style mindmap layouts with valid geometry and edges', () => {
    expect(allLayouts).toHaveLength(9);
    const root = createDefaultMindmapRoot();
    for (const layout of allLayouts) {
      const computed = computeMindmapLayout(root, layout, 'sans-serif', false);
      expect(computed.width).toBeGreaterThanOrEqual(120);
      expect(computed.height).toBeGreaterThanOrEqual(80);
      expect(computed.nodes).toHaveLength(4);
      expect(computed.edges.length).toBeGreaterThanOrEqual(3);
      for (const n of computed.nodes) {
        expect(Number.isFinite(n.x)).toBe(true);
        expect(Number.isFinite(n.y)).toBe(true);
        expect(n.w).toBeGreaterThan(0);
        expect(n.h).toBeGreaterThan(0);
      }
    }
  });

  it('supports node CRUD, sibling insertion, and branch collapse/expand', () => {
    const initial = createDefaultMindmapRoot();
    const firstChildId = initial.children[0]!.id;

    // 添加子节点
    const { root: withChild, createdId: subId } = addMindmapChildNode(initial, firstChildId, '细分要点');
    expect(collectMindmapText(withChild)).toContain('细分要点');

    // 添加同级节点
    const { root: withSibling, createdId: sibId } = addMindmapSiblingNode(withChild, subId, '同级要点');
    expect(collectMindmapText(withSibling)).toContain('同级要点');

    // 修改节点文本
    const renamed = updateMindmapNodeText(withSibling, sibId, '更新后的同级要点');
    expect(collectMindmapText(renamed)).toContain('更新后的同级要点');

    // 折叠分支后隐藏子孙节点并统计 hiddenCount
    const collapsed = toggleMindmapNodeCollapse(renamed, firstChildId);
    const collapsedLayout = computeMindmapLayout(collapsed, 'right', 'sans-serif', false);
    const collapsedNode = collapsedLayout.nodes.find((n) => n.id === firstChildId);
    expect(collapsedNode?.collapsed).toBe(true);
    expect(collapsedNode?.hiddenCount).toBe(2);
    expect(collapsedLayout.nodes).toHaveLength(4);

    // 删除子节点
    const { root: afterDel, fallbackSelectedId } = deleteMindmapNodeById(renamed, sibId);
    expect(fallbackSelectedId).toBe(firstChildId);
    expect(collectMindmapText(afterDel)).not.toContain('更新后的同级要点');
  });

  it('round-trips mindmap elements through serialization, semantic extraction, and SVG export', () => {
    const doc = createEmptyCanvasDocument('头脑风暴白板');
    const mm = createMindmapElement({
      x: 120,
      y: 80,
      zIndex: 1,
      layout: 'both',
    });
    doc.elements[mm.id] = mm;

    const raw = serializeCanvasDocument(doc);
    const parsed = parseCanvasDocument(raw);
    expect(parsed.readOnly).toBe(false);
    const restored = parsed.document.elements[mm.id];
    expect(restored?.type).toBe('mindmap');
    if (restored?.type === 'mindmap') {
      expect(restored.layout).toBe('both');
      expect(restored.root.text).toBe('中心主题');
      expect(restored.root.children).toHaveLength(3);
    }

    const semantic = extractCanvasSemanticView('brainstorm.board.json', raw);
    expect(semantic.outline.some((o) => o.text === '中心主题')).toBe(true);
    expect(semantic.plainText).toContain('分支主题 1');

    const svg = exportCanvasToSvg(doc);
    expect(svg).toContain('<svg');
    expect(svg).toContain('中心主题');
    expect(svg).toContain('<path');
  });

  it('prevents multi-level children from overlapping in timeline-h and timeline-v layouts', () => {
    const root = {
      id: 'r',
      text: '里程碑',
      children: [
        {
          id: 'b1',
          text: '阶段 1',
          children: [
            { id: 'b1_1', text: '任务 1A', children: [] },
            { id: 'b1_2', text: '任务 1B', children: [] },
            { id: 'b1_3', text: '任务 1C', children: [] },
            { id: 'b1_4', text: '任务 1D', children: [] },
          ],
        },
        {
          id: 'b2',
          text: '阶段 2',
          children: [
            { id: 'b2_1', text: '任务 2A', children: [] },
            { id: 'b2_2', text: '任务 2B', children: [] },
            { id: 'b2_3', text: '任务 2C', children: [] },
          ],
        },
      ],
    };

    // timeline-h: b1 在主轴上方，其全部子节点下边界不应越过主轴；b2 在主轴下方，其上边界不应越过主轴
    const hLayout = computeMindmapLayout(root, 'timeline-h', 'sans-serif', false);
    const hRoot = hLayout.nodes.find((n) => n.id === 'r')!;
    const hAxisY = hRoot.y + hRoot.h / 2;
    for (const id of ['b1_1', 'b1_2', 'b1_3', 'b1_4']) {
      const n = hLayout.nodes.find((x) => x.id === id)!;
      expect(n.y + n.h).toBeLessThan(hAxisY);
    }
    for (const id of ['b2_1', 'b2_2', 'b2_3']) {
      const n = hLayout.nodes.find((x) => x.id === id)!;
      expect(n.y).toBeGreaterThan(hAxisY);
    }

    // timeline-v: b1 子树最底端必须位于 b2 子树最顶端之上，无垂直重叠
    const vLayout = computeMindmapLayout(root, 'timeline-v', 'sans-serif', false);
    const b1Bottom = Math.max(
      ...['b1', 'b1_1', 'b1_2', 'b1_3', 'b1_4'].map((id) => {
        const n = vLayout.nodes.find((x) => x.id === id)!;
        return n.y + n.h;
      })
    );
    const b2Top = Math.min(
      ...['b2', 'b2_1', 'b2_2', 'b2_3'].map((id) => {
        const n = vLayout.nodes.find((x) => x.id === id)!;
        return n.y;
      })
    );
    expect(b1Bottom).toBeLessThan(b2Top);
  });
});
