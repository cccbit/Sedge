import { describe, expect, it } from 'vitest';
import { findBoundConnectorIds, resolveConnectorGeometry } from '../connector';
import { computeSmartGuides } from '../guides';
import { CanvasHistoryStack, buildPatchesFromDiff } from '../history';
import {
  createConnectorElement,
  createDocRefElement,
  createEmptyCanvasDocument,
  createSectionElement,
  createShapeElement,
  createStickyElement,
  findElementsInsideSection,
  parseCanvasDocument,
  serializeCanvasDocument,
} from '../model';
import { extractCanvasSemanticView } from '../semantic';
import { CanvasSpatialIndex } from '../spatial-index';

describe('module-canvas domain engine', () => {
  it('parses Phase 1 seed canvas JSON cleanly and enforces forward-compat read-only mode', () => {
    const seed = JSON.stringify({
      format: 'sedge-canvas',
      schemaVersion: 1,
      title: '系统模块拓扑图',
      viewport: { x: 0, y: 0, zoom: 1, gridMode: 'dots' },
      elements: {
        el_1: { id: 'el_1', type: 'shape', shape: 'rounded-rect', x: 80, y: 100, width: 200, height: 76, text: 'Vault 开放文件仓', fill: '#EFF6FF' },
        el_2: { id: 'el_2', type: 'shape', shape: 'rounded-rect', x: 380, y: 100, width: 220, height: 76, text: 'SQLite 中文派生索引', fill: '#F0FDF4' },
        el_3: { id: 'el_3', type: 'connector', label: '增量同步', startBinding: { elementId: 'el_1', anchor: 'right' }, endBinding: { elementId: 'el_2', anchor: 'left' } },
      },
      groups: {},
    });

    const parsed = parseCanvasDocument(seed);
    expect(parsed.readOnly).toBe(false);
    expect(Object.keys(parsed.document.elements)).toHaveLength(3);

    const future = parseCanvasDocument(JSON.stringify({ format: 'sedge-canvas', schemaVersion: 99, title: '未来版本', elements: {} }));
    expect(future.readOnly).toBe(true);
    expect(future.readOnlyReason).toContain('v99');
  });

  it('recomputes bound connector endpoints dynamically when target elements move', () => {
    const a = createShapeElement(100, 100, 1, 'rounded-rect', '提交订单');
    const b = createShapeElement(420, 100, 2, 'rounded-rect', '触发补货预警');
    const conn = createConnectorElement({
      zIndex: 3,
      startPoint: { x: 290, y: 138 },
      endPoint: { x: 420, y: 138 },
      startBinding: { elementId: a.id, anchor: 'right' },
      endBinding: { elementId: b.id, anchor: 'left' },
      label: '库存不足',
    });

    const elements = { [a.id]: a, [b.id]: b, [conn.id]: conn };
    const geom1 = resolveConnectorGeometry(conn, elements);
    expect(geom1.start).toEqual({ x: a.x + a.width, y: a.y + a.height / 2 });
    expect(geom1.end).toEqual({ x: b.x, y: b.y + b.height / 2 });

    // 移动元素 B 后，连线终点必须自动跟随更新
    const movedB = { ...b, x: 600, y: 260 };
    const movedElements = { ...elements, [b.id]: movedB };
    const geom2 = resolveConnectorGeometry(conn, movedElements);
    expect(geom2.end).toEqual({ x: 600, y: 260 + movedB.height / 2 });
    expect(findBoundConnectorIds(new Set([b.id]), movedElements)).toEqual([conn.id]);
  });

  it('supports patch-based undo/redo without full-document deep copies', () => {
    let doc = createEmptyCanvasDocument('测试画板');
    const sticky = createStickyElement(50, 50, 1, '初始便签');
    const history = new CanvasHistoryStack();

    const beforeAdd = { ...doc.elements };
    const afterAdd = { ...doc.elements, [sticky.id]: sticky };
    history.push({
      label: '新增便签',
      patches: buildPatchesFromDiff(beforeAdd, afterAdd, [sticky.id]),
    });
    doc = { ...doc, elements: afterAdd };
    expect(Object.keys(doc.elements)).toHaveLength(1);

    const movedSticky = { ...sticky, x: 300, y: 220 };
    const afterMove = { ...doc.elements, [sticky.id]: movedSticky };
    history.push({
      label: '移动便签',
      patches: buildPatchesFromDiff(doc.elements, afterMove, [sticky.id]),
    });
    doc = { ...doc, elements: afterMove };
    expect(doc.elements[sticky.id]?.x).toBe(300);

    doc = history.undo(doc)!;
    expect(doc.elements[sticky.id]?.x).toBe(50);

    doc = history.undo(doc)!;
    expect(Object.keys(doc.elements)).toHaveLength(0);

    doc = history.redo(doc)!;
    expect(doc.elements[sticky.id]?.x).toBe(50);
  });

  it('culls off-screen elements via rbush spatial index and computes smart alignment guides', () => {
    const elements: Record<string, ReturnType<typeof createStickyElement>> = {};
    for (let i = 0; i < 600; i += 1) {
      const el = createStickyElement((i % 30) * 320, Math.floor(i / 30) * 240, i + 1, `便签 ${i}`);
      elements[el.id] = el;
    }

    const spatial = new CanvasSpatialIndex();
    spatial.rebuild(elements);
    const visible = spatial.queryViewport({ minX: 0, minY: 0, maxX: 900, maxY: 600 }, 50);
    expect(visible.size).toBeGreaterThan(0);
    expect(visible.size).toBeLessThan(40);

    const elA = createShapeElement(100, 100, 1, 'rect', 'A');
    const snap = computeSmartGuides(
      { x: 103, y: 260, width: 190, height: 76 },
      new Set(['moving']),
      [elA]
    );
    expect(snap.x).toBe(100);
    expect(snap.guides.some((g) => g.orientation === 'vertical' && g.position === 100)).toBe(true);
  });

  it('extracts structured semantic relation triples, section memberships, and doc-ref links', () => {
    const doc = createEmptyCanvasDocument('订单流程画板');
    const sec = createSectionElement(40, 40, 1, '核心交易域');
    const a = createShapeElement(80, 100, 2, 'rounded-rect', '提交订单');
    const b = createShapeElement(320, 100, 3, 'rounded-rect', '触发补货预警');
    const conn = createConnectorElement({
      zIndex: 4,
      startPoint: { x: 270, y: 138 },
      endPoint: { x: 320, y: 138 },
      startBinding: { elementId: a.id, anchor: 'right' },
      endBinding: { elementId: b.id, anchor: 'left' },
      label: '库存不足',
    });
    const ref = createDocRefElement(80, 220, 5, '架构/库存规范.md', '库存规范');
    doc.elements = { [sec.id]: sec, [a.id]: a, [b.id]: b, [conn.id]: conn, [ref.id]: ref };

    expect(findElementsInsideSection(sec, doc.elements)).toContain(a.id);

    const semantic = extractCanvasSemanticView(
      '流程/订单.canvas.json',
      serializeCanvasDocument(doc)
    );
    expect(semantic.relations).toEqual([
      { fromLabel: '提交订单', relationLabel: '库存不足', toLabel: '触发补货预警' },
    ]);
    expect(semantic.links).toContain('架构/库存规范.md');
    expect(semantic.outline[0]?.text).toBe('核心交易域');
  });
});
