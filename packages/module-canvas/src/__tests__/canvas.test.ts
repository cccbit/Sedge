import { describe, expect, it } from 'vitest';
import { findBoundConnectorIds, pickBestAnchorSide, resolveConnectorGeometry } from '../connector';
import { computeSmartGuides } from '../guides';
import { CanvasHistoryStack, buildPatchesFromDiff } from '../history';
import {
  createConnectorElement,
  createDocRefElement,
  createEmptyCanvasDocument,
  createSectionElement,
  createShapeElement,
  createStickyElement,
  deleteCanvasElements,
  findElementsInsideSection,
  groupCanvasElements,
  parseCanvasDocument,
  serializeCanvasDocument,
  ungroupCanvasElements,
} from '../model';
import { extractCanvasSemanticView } from '../semantic';
import { CanvasSpatialIndex, getElementBounds } from '../spatial-index';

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

  it('coalesces rapid consecutive micro-edits on the same element within window', () => {
    let doc = createEmptyCanvasDocument('合并测试');
    const s = createShapeElement(100, 100, 1, 'rect', 'Box');
    doc.elements[s.id] = s;
    const history = new CanvasHistoryStack(150, 400);

    const step1 = { ...s, x: 101 };
    history.push(
      { label: '微调元素位置', patches: buildPatchesFromDiff(doc.elements, { [s.id]: step1 }, [s.id]) },
      1000
    );
    doc = { ...doc, elements: { [s.id]: step1 } };

    const step2 = { ...s, x: 102 };
    history.push(
      { label: '微调元素位置', patches: buildPatchesFromDiff(doc.elements, { [s.id]: step2 }, [s.id]) },
      1150
    );
    doc = { ...doc, elements: { [s.id]: step2 } };

    const step3 = { ...s, x: 103 };
    history.push(
      { label: '微调元素位置', patches: buildPatchesFromDiff(doc.elements, { [s.id]: step3 }, [s.id]) },
      1300
    );
    doc = { ...doc, elements: { [s.id]: step3 } };

    // 400ms 窗口内 3 次连续微调应合并为 1 条历史记录
    expect(history.depth.undo).toBe(1);

    // 超过时间窗口的微调独立入栈
    const step4 = { ...s, x: 104 };
    history.push(
      { label: '微调元素位置', patches: buildPatchesFromDiff(doc.elements, { [s.id]: step4 }, [s.id]) },
      2000
    );
    doc = { ...doc, elements: { [s.id]: step4 } };
    expect(history.depth.undo).toBe(2);

    // 第一次撤销回到 103，第二次撤销直接回到 100
    doc = history.undo(doc)!;
    expect(doc.elements[s.id]?.x).toBe(103);
    doc = history.undo(doc)!;
    expect(doc.elements[s.id]?.x).toBe(100);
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
      '流程/订单.board.json',
      serializeCanvasDocument(doc)
    );
    expect(semantic.relations).toEqual([
      { fromLabel: '提交订单', relationLabel: '库存不足', toLabel: '触发补货预警' },
    ]);
    expect(semantic.links).toContain('架构/库存规范.md');
    expect(semantic.outline[0]?.text).toBe('核心交易域');
  });

  it('keeps groups and connector bindings consistent on delete, regroup, ungroup, and parse', () => {
    let doc = createEmptyCanvasDocument('分组一致性测试');
    const a = createShapeElement(0, 0, 1, 'rect', 'A');
    const b = createShapeElement(200, 0, 2, 'rect', 'B');
    const c = createShapeElement(400, 0, 3, 'rect', 'C');
    const conn = createConnectorElement({
      zIndex: 4,
      startPoint: { x: 190, y: 38 },
      endPoint: { x: 200, y: 38 },
      startBinding: { elementId: a.id, anchor: 'right' },
      endBinding: { elementId: b.id, anchor: 'left' },
    });
    doc.elements = { [a.id]: a, [b.id]: b, [c.id]: c, [conn.id]: conn };

    // A + B 成组 g1
    doc = groupCanvasElements(doc, [a.id, b.id], 'g1');
    expect(doc.groups.g1?.memberIds).toEqual([a.id, b.id]);
    expect(doc.elements[a.id]?.groupId).toBe('g1');
    expect(doc.elements[b.id]?.groupId).toBe('g1');

    // 将 B + C 重编为 g2：g1 仅剩 A 应自动解散并清除 A.groupId
    doc = groupCanvasElements(doc, [b.id, c.id], 'g2');
    expect(doc.groups.g1).toBeUndefined();
    expect(doc.elements[a.id]?.groupId).toBeUndefined();
    expect(doc.groups.g2?.memberIds).toEqual([b.id, c.id]);
    expect(doc.elements[b.id]?.groupId).toBe('g2');
    expect(doc.elements[c.id]?.groupId).toBe('g2');

    // 仅选中 B 执行解组：C 也必须同步清除 groupId
    doc = ungroupCanvasElements(doc, [b.id]);
    expect(doc.groups.g2).toBeUndefined();
    expect(doc.elements[b.id]?.groupId).toBeUndefined();
    expect(doc.elements[c.id]?.groupId).toBeUndefined();

    // 重新成组 A + B 后删除 A：应解绑 conn 且自动解散分组
    doc = groupCanvasElements(doc, [a.id, b.id], 'g3');
    doc = deleteCanvasElements(doc, new Set([a.id]));
    expect(doc.elements[a.id]).toBeUndefined();
    expect(doc.groups.g3).toBeUndefined();
    expect(doc.elements[b.id]?.groupId).toBeUndefined();
    const updatedConn = doc.elements[conn.id];
    expect(updatedConn?.type === 'connector' && updatedConn.startBinding).toBeUndefined();
    expect(updatedConn?.type === 'connector' && updatedConn.endBinding?.elementId).toBe(b.id);

    // 解析脏数据：悬空 groupId 与单成员组均应被清理
    const dirtyJson = JSON.stringify({
      format: 'sedge-canvas',
      schemaVersion: 1,
      title: '脏分组测试',
      elements: {
        e1: { id: 'e1', type: 'shape', x: 0, y: 0, width: 100, height: 50, groupId: 'missing_grp' },
        e2: { id: 'e2', type: 'shape', x: 120, y: 0, width: 100, height: 50, groupId: 'solo_grp' },
      },
      groups: {
        solo_grp: { id: 'solo_grp', memberIds: ['e2', 'not_exist'] },
      },
    });
    const parsed = parseCanvasDocument(dirtyJson);
    expect(parsed.document.groups).toEqual({});
    expect(parsed.document.elements.e1?.groupId).toBeUndefined();
    expect(parsed.document.elements.e2?.groupId).toBeUndefined();
  });

  it('handles rotated auto-anchor, callout tailTip bounds, sanitized dash/bindings, and duplicate section titles', () => {
    // 1. 旋转 90° 后原 right 边朝下，目标点在正下方时应选 right 边
    const rotEl = { ...createShapeElement(100, 100, 1, 'rect', 'Rot'), width: 100, height: 60, rotation: 90 };
    expect(pickBestAnchorSide(rotEl, { x: 70, y: 400 })).toBe('right');

    // 2. 气泡 tailTip 外伸应纳入包围盒
    const callout = {
      ...createShapeElement(50, 50, 2, 'callout', 'Tip'),
      width: 120,
      height: 60,
      tailTip: { x: 180, y: 140 },
    };
    const bounds = getElementBounds(callout, { [callout.id]: callout });
    expect(bounds.maxX).toBe(230);
    expect(bounds.maxY).toBe(190);

    // 3. 反序列化清洗非法 dash 与非法 connector binding
    const badJson = JSON.stringify({
      format: 'sedge-canvas',
      schemaVersion: 1,
      elements: {
        c1: {
          id: 'c1',
          type: 'connector',
          x: 0,
          y: 0,
          width: 0,
          height: 100,
          dash: ['bad', -2, 0, 6, 4],
          startBinding: { elementId: '', anchor: 'left' },
          endBinding: { elementId: 'target_1', anchor: 'invalid_side' },
        },
      },
      groups: {},
    });
    const parsed = parseCanvasDocument(badJson);
    const conn = parsed.document.elements.c1;
    expect(conn?.type).toBe('connector');
    if (conn?.type === 'connector') {
      expect(conn.width).toBe(1);
      expect(conn.dash).toEqual([6, 4]);
      expect(conn.startBinding).toBeUndefined();
      expect(conn.endBinding).toEqual({ elementId: 'target_1', anchor: 'auto' });
    }

    // 4. 同名分区语义提取自动去重不覆盖
    const doc = createEmptyCanvasDocument('同名分区');
    const sec1 = createSectionElement(0, 0, 1, '默认分区');
    const sec2 = createSectionElement(500, 0, 2, '默认分区');
    const s1 = createShapeElement(40, 40, 3, 'rect', '节点一');
    const s2 = createShapeElement(540, 40, 4, 'rect', '节点二');
    doc.elements = { [sec1.id]: sec1, [sec2.id]: sec2, [s1.id]: s1, [s2.id]: s2 };
    const sem = extractCanvasSemanticView('dup.board.json', serializeCanvasDocument(doc));
    const memberships = sem.metadata?.sectionMemberships as Record<string, string[]>;
    expect(memberships['默认分区']).toEqual(['节点一']);
    expect(memberships['默认分区 (2)']).toEqual(['节点二']);
  });
});
