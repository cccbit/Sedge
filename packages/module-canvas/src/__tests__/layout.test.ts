import { describe, expect, it } from 'vitest';
import {
  alignCanvasElements,
  cloneClipboardPayload,
  collectClipboardPayload,
  distributeCanvasElements,
  estimateCanvasLabelWidth,
} from '../layout';
import {
  createConnectorElement,
  createMindmapElement,
  createShapeElement,
} from '../model';
import type { CanvasElement } from '../types';

function makeShapes(): Record<string, CanvasElement> {
  const a = { ...createShapeElement(10, 20, 1, 'rounded-rect', 'A'), id: 'a', width: 100, height: 60 };
  const b = { ...createShapeElement(160, 80, 2, 'rounded-rect', 'B'), id: 'b', width: 80, height: 40 };
  const c = { ...createShapeElement(410, 200, 3, 'rounded-rect', 'C'), id: 'c', width: 100, height: 80 };
  return { a, b, c };
}

describe('module-canvas layout helpers', () => {
  it('aligns movable elements in all 6 directions', () => {
    const els = makeShapes();

    const left = alignCanvasElements(els, ['a', 'b', 'c'], 'left');
    expect(left.a!.x).toBe(10);
    expect(left.b!.x).toBe(10);
    expect(left.c!.x).toBe(10);

    const right = alignCanvasElements(els, ['a', 'b', 'c'], 'right');
    // maxX = 410 + 100 = 510
    expect(right.a!.x).toBe(410);
    expect(right.b!.x).toBe(430);
    expect(right.c!.x).toBe(410);

    const centerX = alignCanvasElements(els, ['a', 'b', 'c'], 'center-x');
    // minX=10, maxX=510 => centerX=260
    expect(centerX.a!.x).toBe(210);
    expect(centerX.b!.x).toBe(220);
    expect(centerX.c!.x).toBe(210);

    const top = alignCanvasElements(els, ['a', 'b', 'c'], 'top');
    expect(top.a!.y).toBe(20);
    expect(top.b!.y).toBe(20);
    expect(top.c!.y).toBe(20);

    const bottom = alignCanvasElements(els, ['a', 'b', 'c'], 'bottom');
    // maxY = 200 + 80 = 280
    expect(bottom.a!.y).toBe(220);
    expect(bottom.b!.y).toBe(240);
    expect(bottom.c!.y).toBe(200);

    const centerY = alignCanvasElements(els, ['a', 'b', 'c'], 'center-y');
    // minY=20, maxY=280 => centerY=150
    expect(centerY.a!.y).toBe(120);
    expect(centerY.b!.y).toBe(130);
    expect(centerY.c!.y).toBe(110);
  });

  it('skips locked elements and connectors during alignment', () => {
    const els = makeShapes();
    els.b = { ...els.b!, locked: true };
    const conn = {
      ...createConnectorElement({
        zIndex: 4,
        startPoint: { x: 0, y: 0 },
        endPoint: { x: 100, y: 100 },
      }),
      id: 'conn',
    };
    els.conn = conn;

    const aligned = alignCanvasElements(els, ['a', 'b', 'c', 'conn'], 'left');
    expect(aligned.a!.x).toBe(10);
    expect(aligned.b!.x).toBe(160); // locked, untouched
    expect(aligned.c!.x).toBe(10);
    expect(aligned.conn).toBe(conn);
  });

  it('distributes 3+ movable elements evenly along horizontal and vertical axes', () => {
    const els = makeShapes();
    // Horizontal: first.x=10 (w=100), last.x=410 (w=100) => totalSpan=500, sumW=280, gap=110
    // b should move to 10 + 100 + 110 = 220
    const horiz = distributeCanvasElements(els, ['a', 'b', 'c'], 'horizontal');
    expect(horiz.a!.x).toBe(10);
    expect(horiz.b!.x).toBe(220);
    expect(horiz.c!.x).toBe(410);

    // Vertical: first.y=20 (h=60), last.y=200 (h=80) => totalSpan=260, sumH=180, gap=40
    // b should move to 20 + 60 + 40 = 120
    const vert = distributeCanvasElements(els, ['a', 'b', 'c'], 'vertical');
    expect(vert.a!.y).toBe(20);
    expect(vert.b!.y).toBe(120);
    expect(vert.c!.y).toBe(200);
  });

  it('returns original object when fewer than required movable elements are selected', () => {
    const els = makeShapes();
    expect(alignCanvasElements(els, ['a'], 'left')).toBe(els);
    expect(distributeCanvasElements(els, ['a', 'b'], 'horizontal')).toBe(els);
  });

  it('estimates adaptive connector label width for CJK and ASCII text', () => {
    expect(estimateCanvasLabelWidth('ok')).toBe(64);
    expect(estimateCanvasLabelWidth('异步事件队列同步分发流程')).toBeGreaterThan(140);
    expect(estimateCanvasLabelWidth('这是一段非常非常长的连线说明文字用于验证最大宽度上限限制')).toBe(260);
  });

  it('collects and clones internal connectors with remapped bindings while ignoring external ones', () => {
    const els = makeShapes();
    const internalConn = {
      ...createConnectorElement({
        zIndex: 4,
        startPoint: { x: 110, y: 50 },
        endPoint: { x: 160, y: 100 },
        startBinding: { elementId: 'a', anchor: 'right' },
        endBinding: { elementId: 'b', anchor: 'left' },
      }),
      id: 'conn_ab',
    };
    const externalConn = {
      ...createConnectorElement({
        zIndex: 5,
        startPoint: { x: 240, y: 100 },
        endPoint: { x: 410, y: 240 },
        startBinding: { elementId: 'b', anchor: 'right' },
        endBinding: { elementId: 'c', anchor: 'left' },
      }),
      id: 'conn_bc',
    };
    const freeConn = {
      ...createConnectorElement({
        zIndex: 6,
        startPoint: { x: 10, y: 300 },
        endPoint: { x: 120, y: 300 },
      }),
      id: 'conn_free',
    };
    els.conn_ab = internalConn;
    els.conn_bc = externalConn;
    els.conn_free = freeConn;

    const payload = collectClipboardPayload(['a', 'b', 'conn_free'], els);
    expect(payload.nodes.map((n) => n.id)).toEqual(['a', 'b']);
    expect(payload.connectors.map((c) => c.id)).toEqual(['conn_free', 'conn_ab']);

    let seq = 1;
    const cloned = cloneClipboardPayload(payload, 10, (prefix) => `${prefix}_new_${seq++}`, 24);
    expect(cloned.elements).toHaveLength(4);
    const clonedA = cloned.elements.find((e) => e.id === 'el_new_1')!;
    const clonedB = cloned.elements.find((e) => e.id === 'el_new_2')!;
    const clonedFree = cloned.elements.find((e) => e.id === 'conn_new_3')!;
    const clonedInternal = cloned.elements.find((e) => e.id === 'conn_new_4')!;

    expect(clonedA.x).toBe(34);
    expect(clonedB.x).toBe(184);
    expect(clonedFree.type).toBe('connector');
    if (clonedFree.type === 'connector') {
      expect(clonedFree.startPoint).toEqual({ x: 34, y: 324 });
      expect(clonedFree.endPoint).toEqual({ x: 144, y: 324 });
    }
    expect(clonedInternal.type).toBe('connector');
    if (clonedInternal.type === 'connector') {
      expect(clonedInternal.startBinding).toEqual({ elementId: 'el_new_1', anchor: 'right' });
      expect(clonedInternal.endBinding).toEqual({ elementId: 'el_new_2', anchor: 'left' });
    }
  });

  it('preserves group membership and regenerates mindmap node IDs on clipboard clone', () => {
    const a = { ...createShapeElement(0, 0, 1, 'rect', 'A'), id: 'a', groupId: 'g_orig' };
    const b = { ...createShapeElement(120, 0, 2, 'rect', 'B'), id: 'b', groupId: 'g_orig' };
    const mm = { ...createMindmapElement({ x: 300, y: 0, zIndex: 3 }), id: 'mm1' };
    const origRootId = mm.root.id;
    const origFirstChildId = mm.root.children[0]?.id;

    const payload = collectClipboardPayload(['a', 'b', 'mm1'], { a, b, mm1: mm });
    let seq = 1;
    const cloned = cloneClipboardPayload(payload, 10, (p) => `${p}_${seq++}`, 20);

    const newGroupIds = Object.keys(cloned.newGroups);
    expect(newGroupIds).toHaveLength(1);
    const newGid = newGroupIds[0]!;
    const clonedA = cloned.elements[0]!;
    const clonedB = cloned.elements[1]!;
    expect(clonedA.groupId).toBe(newGid);
    expect(clonedB.groupId).toBe(newGid);
    expect(cloned.newGroups[newGid]!.memberIds).toEqual([clonedA.id, clonedB.id]);

    const clonedMm = cloned.elements[2]!;
    expect(clonedMm.type).toBe('mindmap');
    if (clonedMm.type === 'mindmap') {
      expect(clonedMm.root.id).not.toBe(origRootId);
      if (origFirstChildId) {
        expect(clonedMm.root.children[0]?.id).not.toBe(origFirstChildId);
      }
    }
  });
});
