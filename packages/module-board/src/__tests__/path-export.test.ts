import { describe, expect, it } from 'vitest';
import {
  encodeJpegToSinglePagePdfBase64,
  exportBoardToSvg,
  resolveExportEffectiveIsDark,
} from '../export';
import {
  createBoardId,
  createConnectorElement,
  createEmptyBoardDocument,
  createImageElement,
  createMindmapElement,
  createPathElement,
  createShapeElement,
} from '../model';
import {
  eraseStrokeWithCircle,
  normalizeStrokePoints,
  simplifyPolyline,
} from '../path';

describe('module-board path utilities', () => {
  it('simplifies collinear points while retaining sharp corners', () => {
    const pts = [
      { x: 0, y: 0 },
      { x: 25, y: 0.2 },
      { x: 50, y: 0 },
      { x: 100, y: 0 },
      { x: 100, y: 100 },
    ];
    const simplified = simplifyPolyline(pts, 1.5);
    expect(simplified).toHaveLength(3);
    expect(simplified[0]).toEqual({ x: 0, y: 0 });
    expect(simplified[1]).toEqual({ x: 100, y: 0 });
    expect(simplified[2]).toEqual({ x: 100, y: 100 });
  });

  it('normalizes world points into local coordinates with padding', () => {
    const norm = normalizeStrokePoints(
      [
        { x: 100, y: 200 },
        { x: 160, y: 240 },
      ],
      4
    );
    expect(norm).not.toBeNull();
    expect(norm!.x).toBe(96);
    expect(norm!.y).toBe(196);
    expect(norm!.width).toBe(68);
    expect(norm!.height).toBe(48);
    expect(norm!.points).toEqual([4, 4, 64, 44]);
  });

  it('keeps untouched strokes unchanged and respects locked state', () => {
    const stroke = createPathElement({
      x: 0,
      y: 0,
      width: 200,
      height: 20,
      points: [0, 10, 50, 10, 100, 10, 150, 10, 200, 10],
      zIndex: 1,
      mode: 'pen',
    });

    const far = eraseStrokeWithCircle(stroke, 100, 200, 12, createBoardId);
    expect(far.changed).toBe(false);
    expect(far.replacements).toHaveLength(1);
    expect(far.replacements[0]!.id).toBe(stroke.id);

    const locked = eraseStrokeWithCircle({ ...stroke, locked: true }, 100, 10, 20, createBoardId);
    expect(locked.changed).toBe(false);
    expect(locked.replacements).toHaveLength(1);
  });

  it('splits a stroke into two normalized pieces when erasing the middle', () => {
    const pts: number[] = [];
    for (let x = 0; x <= 200; x += 10) {
      pts.push(x, 20);
    }
    const stroke = createPathElement({
      x: 10,
      y: 10,
      width: 200,
      height: 40,
      points: pts,
      zIndex: 3,
      mode: 'pen',
      stroke: '#2563EB',
      strokeWidth: 4,
    });
    stroke.groupId = 'grp_demo';

    // Erase around world (110, 30) which is the middle of [10..210]
    const res = eraseStrokeWithCircle(stroke, 110, 30, 18, createBoardId);
    expect(res.changed).toBe(true);
    expect(res.replacements).toHaveLength(2);
    expect(res.replacements[0]!.id).toBe(stroke.id);
    expect(res.replacements[0]!.groupId).toBe('grp_demo');
    expect(res.replacements[1]!.id).not.toBe(stroke.id);
    expect(res.replacements[1]!.groupId).toBeUndefined();
    expect(res.replacements[0]!.stroke).toBe('#2563EB');
    expect(res.replacements[1]!.strokeWidth).toBe(4);
    expect(res.replacements[0]!.x).toBeLessThan(res.replacements[1]!.x);
  });

  it('removes a short stroke completely when fully covered by eraser', () => {
    const stroke = createPathElement({
      x: 50,
      y: 50,
      width: 20,
      height: 20,
      points: [2, 2, 10, 10],
      zIndex: 1,
      mode: 'pen',
    });

    const res = eraseStrokeWithCircle(stroke, 56, 56, 30, createBoardId);
    expect(res.changed).toBe(true);
    expect(res.replacements).toHaveLength(0);
  });
});

describe('module-board SVG export', () => {
  it('exports shapes, connectors, and paths with XML escaping', () => {
    const doc = createEmptyBoardDocument('Test Board');
    const s1 = createShapeElement(20, 20, 1, 'rounded-rect', 'A & B <1>');
    const s2 = createShapeElement(320, 20, 2, 'ellipse', 'End');
    const s3 = createShapeElement(20, 260, 5, 'triangle', 'Merge');
    const s4 = createShapeElement(220, 260, 6, 'pill', 'Start');
    const s5 = createShapeElement(420, 260, 7, 'cylinder', 'DB');
    const conn = createConnectorElement({
      zIndex: 3,
      startPoint: { x: 210, y: 58 },
      endPoint: { x: 320, y: 58 },
      startBinding: { elementId: s1.id, anchor: 'right' },
      endBinding: { elementId: s2.id, anchor: 'left' },
      label: 'flow > 0',
    });
    const path = createPathElement({
      x: 40,
      y: 160,
      width: 120,
      height: 40,
      points: [4, 4, 60, 30, 116, 12],
      zIndex: 4,
      mode: 'highlighter',
    });

    doc.elements[s1.id] = s1;
    doc.elements[s2.id] = s2;
    doc.elements[s3.id] = s3;
    doc.elements[s4.id] = s4;
    doc.elements[s5.id] = s5;
    doc.elements[conn.id] = conn;
    doc.elements[path.id] = path;

    const svg = exportBoardToSvg(doc, undefined, false);
    expect(svg).toContain('<svg xmlns="http://www.w3.org/2000/svg"');
    expect(svg).toContain('A &amp; B &lt;1&gt;');
    expect(svg).toContain('flow &gt; 0');
    expect(svg).toContain('<g transform="translate(320,20)"><path d=');
    expect(svg).toContain('<g transform="translate(20,260)"><path d=');
    expect(svg).toContain('Merge');
    expect(svg).toContain('Start');
    expect(svg).toContain('DB');
    // 默认 orthogonal 圆角折线导出为带圆角 Q 段的 <path>
    expect(svg).toContain('marker-end="url(#arrow_');
    expect(svg).toContain(' Q ');

    // 直角折线（orthogonal-sharp）导出为 <polyline>
    doc.elements[conn.id] = { ...conn, routing: 'orthogonal-sharp' };
    const sharpSvg = exportBoardToSvg(doc, undefined, false);
    expect(sharpSvg).toContain('<polyline');

    // Selection-only export excludes unselected elements
    const partialSvg = exportBoardToSvg(doc, [s2.id], true);
    expect(partialSvg).toContain('End');
    expect(partialSvg).not.toContain('A &amp; B');
    expect(partialSvg).toContain('#0F172A');
  });

  it('returns a valid empty SVG canvas when document has no elements', () => {
    const doc = createEmptyBoardDocument('Empty');
    const svg = exportBoardToSvg(doc);
    expect(svg).toContain('<svg xmlns="http://www.w3.org/2000/svg"');
    expect(svg).toContain('viewBox="0 0 320 180"');
  });

  it('exports image elements (embedded & fallback), curved connectors, rotated mindmaps, and resolves export theme', () => {
    expect(resolveExportEffectiveIsDark('dark', false)).toBe(true);
    expect(resolveExportEffectiveIsDark('white', true)).toBe(false);
    expect(resolveExportEffectiveIsDark('transparent', true)).toBe(true);

    const doc = createEmptyBoardDocument('Rich Export');
    const imgWithUrl = createImageElement(20, 20, 1, 'assets/logo.png', 'logo.png');
    const imgFallback = createImageElement(340, 20, 2, 'assets/missing.png', 'missing.png');
    const curveConn = createConnectorElement({
      zIndex: 3,
      startPoint: { x: 20, y: 240 },
      endPoint: { x: 300, y: 300 },
      routing: 'curve',
    });
    const mm = createMindmapElement({ x: 20, y: 360, zIndex: 4 });
    mm.rotation = 15;

    doc.elements[imgWithUrl.id] = imgWithUrl;
    doc.elements[imgFallback.id] = imgFallback;
    doc.elements[curveConn.id] = curveConn;
    doc.elements[mm.id] = mm;

    const svg = exportBoardToSvg(doc, {
      background: 'white',
      imageDataUrls: {
        'assets/logo.png': 'data:image/png;base64,AAAA',
      },
    });
    expect(svg).toContain('<image x="20" y="20" width="280" height="190" href="data:image/png;base64,AAAA"');
    expect(svg).toContain('missing.png');
    expect(svg).toContain('<path d="M 20 240 C ');
    expect(svg).toContain(`transform="rotate(15 ${mm.x} ${mm.y})"`);
  });

  it('encodes distinct MediaBox dimensions for A4 landscape vs A4 portrait PDFs', () => {
    const dummyJpeg = 'data:image/jpeg;base64,/9j/4AAQSkZJRg==';
    const landscapePdf = atob(
      encodeJpegToSinglePagePdfBase64(dummyJpeg, 800, 600, 'a4-landscape', '#FFFFFF')
    );
    const portraitPdf = atob(
      encodeJpegToSinglePagePdfBase64(dummyJpeg, 800, 600, 'a4-portrait', '#FFFFFF')
    );
    expect(landscapePdf).toContain('/MediaBox [0 0 841.89 595.28]');
    expect(portraitPdf).toContain('/MediaBox [0 0 595.28 841.89]');
  });
});
