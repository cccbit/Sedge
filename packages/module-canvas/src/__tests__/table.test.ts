import { describe, expect, it } from 'vitest';
import { exportCanvasToSvg } from '../export';
import {
  createEmptyCanvasDocument,
  createTableElement,
  parseCanvasDocument,
  serializeCanvasDocument,
} from '../model';
import { extractCanvasSemanticView } from '../semantic';
import {
  canMergeTableRange,
  canSplitTableRange,
  deleteTableCol,
  deleteTableRow,
  getTableCellRect,
  getTableCellSpanRect,
  hitTestTableCell,
  insertTableCol,
  insertTableRow,
  mergeTableCells,
  moveTableCol,
  moveTableRow,
  resizeTableCol,
  resizeTableRow,
  scaleTableElement,
  splitTableCells,
  updateTableCell,
  updateTableCellRange,
} from '../table';

describe('CanvasTableElement domain & rendering pipeline', () => {
  it('creates a 3x3 table and supports row/col insert, delete, resize and hit testing', () => {
    let tbl = createTableElement(100, 80, 1);
    expect(tbl.rowHeights).toHaveLength(3);
    expect(tbl.colWidths).toHaveLength(3);
    expect(tbl.width).toBe(540);
    expect(tbl.height).toBe(168);

    // 命中测试
    expect(hitTestTableCell(tbl, 10, 10)).toEqual({ row: 0, col: 0 });
    expect(hitTestTableCell(tbl, 190, 70)).toEqual({ row: 1, col: 1 });
    expect(getTableCellRect(tbl, 1, 2)).toEqual({ x: 360, y: 56, width: 180, height: 56 });

    // 插入/删除行列
    tbl = insertTableRow(tbl, 1);
    expect(tbl.rowHeights).toHaveLength(4);
    expect(tbl.height).toBe(224);

    tbl = insertTableCol(tbl, 3);
    expect(tbl.colWidths).toHaveLength(4);
    expect(tbl.width).toBe(720);

    tbl = resizeTableCol(tbl, 0, 240);
    tbl = resizeTableRow(tbl, 0, 80);
    expect(tbl.colWidths[0]).toBe(240);
    expect(tbl.rowHeights[0]).toBe(80);

    tbl = deleteTableRow(tbl, 1);
    tbl = deleteTableCol(tbl, 3);
    expect(tbl.rowHeights).toHaveLength(3);
    expect(tbl.colWidths).toHaveLength(3);

    // 仅剩 1 行 1 列时不可再删除
    let minimal = createTableElement(0, 0, 1, 1, 1);
    minimal = deleteTableRow(minimal, 0);
    minimal = deleteTableCol(minimal, 0);
    expect(minimal.rowHeights).toHaveLength(1);
    expect(minimal.colWidths).toHaveLength(1);
  });

  it('scales table proportionally with font sizes on corner resize', () => {
    let tbl = createTableElement(0, 0, 1, 2, 2);
    tbl = updateTableCell(tbl, 0, 0, { text: '标题', fontSize: 16 });
    const scaled = scaleTableElement(tbl, 1.5, 1.5, true);
    expect(scaled.fontSize).toBe(21);
    expect(scaled.cells[0]?.[0]?.fontSize).toBe(24);
    expect(scaled.colWidths[0]).toBe(270);
    expect(scaled.rowHeights[0]).toBe(84);
  });

  it('persists rich cell styles, extracts semantic text and exports SVG cleanly', () => {
    const doc = createEmptyCanvasDocument('表格测试');
    let tbl = createTableElement(40, 40, 1, 2, 2);
    tbl = updateTableCell(tbl, 0, 0, {
      text: '1. 项目名称',
      fill: '#EFF6FF',
      blockType: 'quote',
      linkUrl: 'https://example.com/table',
      inlineStyles: [{ start: 3, end: 5, bold: true, underline: true }],
    });
    tbl = updateTableCell(tbl, 0, 1, { text: '负责人' });
    tbl = updateTableCell(tbl, 1, 0, { text: 'Sedge 白板' });
    doc.elements[tbl.id] = tbl;

    const json = serializeCanvasDocument(doc);
    const parsed = parseCanvasDocument(json).document;
    const rt = parsed.elements[tbl.id];
    expect(rt?.type).toBe('table');
    if (rt?.type === 'table') {
      expect(rt.cells[0]?.[0]?.fill).toBe('#EFF6FF');
      expect(rt.cells[0]?.[0]?.linkUrl).toBe('https://example.com/table');
      expect(rt.cells[0]?.[0]?.inlineStyles).toEqual([
        { start: 3, end: 5, bold: true, underline: true },
      ]);
    }

    const semantic = extractCanvasSemanticView('test.canvas', json);
    expect(semantic.plainText).toContain('项目名称');
    expect(semantic.plainText).toContain('Sedge 白板');

    const svg = exportCanvasToSvg(parsed, { isDark: false });
    expect(svg).toContain('#EFF6FF');
    expect(svg).toContain('font-weight="700"');
    expect(svg).toContain('text-decoration="underline"');
  });

  it('supports multi-cell batch update and moving whole columns/rows', () => {
    let tbl = createTableElement(0, 0, 1, 3, 3);
    tbl = updateTableCell(tbl, 0, 0, { text: 'A1' });
    tbl = updateTableCell(tbl, 0, 1, { text: 'B1' });
    tbl = updateTableCell(tbl, 0, 2, { text: 'C1' });
    tbl = updateTableCell(tbl, 1, 0, { text: 'A2' });
    tbl = resizeTableCol(tbl, 0, 120);
    tbl = resizeTableRow(tbl, 1, 90);

    // 多格批量填色
    tbl = updateTableCellRange(
      tbl,
      { startRow: 0, startCol: 0, endRow: 1, endCol: 1 },
      { fill: '#FEF3C7' }
    );
    expect(tbl.cells[0]?.[0]?.fill).toBe('#FEF3C7');
    expect(tbl.cells[1]?.[1]?.fill).toBe('#FEF3C7');
    expect(tbl.cells[2]?.[2]?.fill).toBeUndefined();

    // 整列移动：第 0 列移到第 2 列（列宽同步跟随）
    tbl = moveTableCol(tbl, 0, 2);
    expect(tbl.cells[0]?.map((c) => c.text)).toEqual(['B1', 'C1', 'A1']);
    expect(tbl.colWidths[2]).toBe(120);

    // 整行移动：第 1 行移到第 0 行（行高同步跟随）
    tbl = moveTableRow(tbl, 1, 0);
    expect(tbl.cells[0]?.[2]?.text).toBe('A2');
    expect(tbl.rowHeights[0]).toBe(90);
  });

  it('supports merging and splitting cells as well as table title and border styles', () => {
    let tbl = createTableElement(0, 0, 1, 3, 3);
    tbl = {
      ...tbl,
      showTitle: true,
      title: '季度排期表',
      borderColor: '#3B82F6',
      borderWidth: 2,
      borderDash: [6, 4],
    };
    tbl = updateTableCell(tbl, 0, 0, { text: '甲' });
    tbl = updateTableCell(tbl, 0, 1, { text: '乙' });

    const range = { startRow: 0, startCol: 0, endRow: 1, endCol: 1 };
    expect(canMergeTableRange(tbl, range)).toBe(true);
    expect(canSplitTableRange(tbl, range)).toBe(false);

    const merged = mergeTableCells(tbl, range);
    tbl = merged.table;
    expect(tbl.cells[0]?.[0]?.rowSpan).toBe(2);
    expect(tbl.cells[0]?.[0]?.colSpan).toBe(2);
    expect(tbl.cells[0]?.[0]?.text).toBe('甲\n乙');
    expect(tbl.cells[1]?.[1]?.mergedInto).toEqual({ row: 0, col: 0 });
    expect(getTableCellSpanRect(tbl, 1, 1)).toEqual({
      row: 0,
      col: 0,
      x: 0,
      y: 0,
      width: 360,
      height: 112,
    });
    expect(canMergeTableRange(tbl, range)).toBe(false);
    expect(canSplitTableRange(tbl, range)).toBe(true);

    // 序列化往返 + SVG 导出
    const doc = createEmptyCanvasDocument('合并测试');
    doc.elements[tbl.id] = tbl;
    const roundtrip = parseCanvasDocument(serializeCanvasDocument(doc)).document;
    const rt = roundtrip.elements[tbl.id];
    expect(rt?.type === 'table' && rt.showTitle).toBe(true);
    expect(rt?.type === 'table' && rt.title).toBe('季度排期表');
    expect(rt?.type === 'table' && rt.borderDash).toEqual([6, 4]);
    const svg = exportCanvasToSvg(roundtrip, { isDark: false });
    expect(svg).toContain('季度排期表');
    expect(svg).toContain('stroke-dasharray="6 4"');

    // 拆分恢复
    const split = splitTableCells(tbl, range);
    expect(split.table.cells[0]?.[0]?.rowSpan).toBeUndefined();
    expect(split.table.cells[1]?.[1]?.mergedInto).toBeUndefined();
  });
});
