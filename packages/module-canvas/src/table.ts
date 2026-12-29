import type { CanvasTableCell, CanvasTableElement } from './types';

export const DEFAULT_TABLE_COL_WIDTH = 180;
export const DEFAULT_TABLE_ROW_HEIGHT = 56;
export const MIN_TABLE_COL_WIDTH = 36;
export const MIN_TABLE_ROW_HEIGHT = 24;

export function createEmptyTableCell(): CanvasTableCell {
  return { text: '' };
}

export function sumNumbers(nums: readonly number[]): number {
  let acc = 0;
  for (const n of nums) acc += n;
  return acc;
}

export function recomputeTableDimensions(el: CanvasTableElement): CanvasTableElement {
  const width = Math.max(MIN_TABLE_COL_WIDTH, Math.round(sumNumbers(el.colWidths)));
  const height = Math.max(MIN_TABLE_ROW_HEIGHT, Math.round(sumNumbers(el.rowHeights)));
  return { ...el, width, height };
}

export function getTableCellRect(
  el: CanvasTableElement,
  row: number,
  col: number
): { x: number; y: number; width: number; height: number } {
  const safeRow = Math.max(0, Math.min(el.rowHeights.length - 1, row));
  const safeCol = Math.max(0, Math.min(el.colWidths.length - 1, col));
  let x = 0;
  for (let c = 0; c < safeCol; c += 1) x += el.colWidths[c]!;
  let y = 0;
  for (let r = 0; r < safeRow; r += 1) y += el.rowHeights[r]!;
  return {
    x,
    y,
    width: el.colWidths[safeCol] ?? DEFAULT_TABLE_COL_WIDTH,
    height: el.rowHeights[safeRow] ?? DEFAULT_TABLE_ROW_HEIGHT,
  };
}

export function hitTestTableCell(
  el: CanvasTableElement,
  localX: number,
  localY: number
): { row: number; col: number } | null {
  if (localX < 0 || localY < 0 || localX > el.width || localY > el.height) return null;
  let col = 0;
  let accX = 0;
  for (let c = 0; c < el.colWidths.length; c += 1) {
    accX += el.colWidths[c]!;
    if (localX <= accX || c === el.colWidths.length - 1) {
      col = c;
      break;
    }
  }
  let row = 0;
  let accY = 0;
  for (let r = 0; r < el.rowHeights.length; r += 1) {
    accY += el.rowHeights[r]!;
    if (localY <= accY || r === el.rowHeights.length - 1) {
      row = r;
      break;
    }
  }
  return { row, col };
}

export function updateTableCell(
  el: CanvasTableElement,
  row: number,
  col: number,
  patch: Partial<CanvasTableCell>
): CanvasTableElement {
  if (row < 0 || row >= el.cells.length) return el;
  const targetRow = el.cells[row]!;
  if (col < 0 || col >= targetRow.length) return el;
  const nextCells = el.cells.map((rCells, rIdx) =>
    rIdx === row
      ? rCells.map((cell, cIdx) => (cIdx === col ? { ...cell, ...patch } : cell))
      : rCells
  );
  return { ...el, cells: nextCells };
}

export function updateTableRowCells(
  el: CanvasTableElement,
  row: number,
  patch: Partial<CanvasTableCell>
): CanvasTableElement {
  if (row < 0 || row >= el.cells.length) return el;
  const nextCells = el.cells.map((rCells, rIdx) =>
    rIdx === row ? rCells.map((cell) => ({ ...cell, ...patch })) : rCells
  );
  return { ...el, cells: nextCells };
}

export function updateTableColCells(
  el: CanvasTableElement,
  col: number,
  patch: Partial<CanvasTableCell>
): CanvasTableElement {
  if (col < 0 || col >= el.colWidths.length) return el;
  const nextCells = el.cells.map((rCells) =>
    rCells.map((cell, cIdx) => (cIdx === col ? { ...cell, ...patch } : cell))
  );
  return { ...el, cells: nextCells };
}

export interface TableCellRange {
  readonly startRow: number;
  readonly startCol: number;
  readonly endRow: number;
  readonly endCol: number;
}

export function normalizeTableCellRange(
  el: CanvasTableElement,
  range: TableCellRange
): TableCellRange {
  const maxR = Math.max(0, el.rowHeights.length - 1);
  const maxC = Math.max(0, el.colWidths.length - 1);
  const r1 = Math.max(0, Math.min(maxR, Math.min(range.startRow, range.endRow)));
  const r2 = Math.max(0, Math.min(maxR, Math.max(range.startRow, range.endRow)));
  const c1 = Math.max(0, Math.min(maxC, Math.min(range.startCol, range.endCol)));
  const c2 = Math.max(0, Math.min(maxC, Math.max(range.startCol, range.endCol)));
  return { startRow: r1, startCol: c1, endRow: r2, endCol: c2 };
}

export function updateTableCellRange(
  el: CanvasTableElement,
  range: TableCellRange,
  patch: Partial<CanvasTableCell>
): CanvasTableElement {
  const norm = normalizeTableCellRange(el, range);
  const nextCells = el.cells.map((rCells, rIdx) => {
    if (rIdx < norm.startRow || rIdx > norm.endRow) return rCells;
    return rCells.map((cell, cIdx) =>
      cIdx >= norm.startCol && cIdx <= norm.endCol ? { ...cell, ...patch } : cell
    );
  });
  return { ...el, cells: nextCells };
}

export function moveTableCol(
  el: CanvasTableElement,
  fromCol: number,
  toCol: number
): CanvasTableElement {
  const count = el.colWidths.length;
  if (fromCol < 0 || fromCol >= count || toCol < 0 || toCol >= count || fromCol === toCol) {
    return el;
  }
  const nextColWidths = el.colWidths.slice();
  const [movedW] = nextColWidths.splice(fromCol, 1);
  nextColWidths.splice(toCol, 0, movedW!);

  const nextCells = el.cells.map((row) => {
    const copy = row.slice();
    const [movedCell] = copy.splice(fromCol, 1);
    copy.splice(toCol, 0, movedCell!);
    return copy;
  });
  return { ...el, colWidths: nextColWidths, cells: nextCells };
}

export function moveTableRow(
  el: CanvasTableElement,
  fromRow: number,
  toRow: number
): CanvasTableElement {
  const count = el.rowHeights.length;
  if (fromRow < 0 || fromRow >= count || toRow < 0 || toRow >= count || fromRow === toRow) {
    return el;
  }
  const nextRowHeights = el.rowHeights.slice();
  const [movedH] = nextRowHeights.splice(fromRow, 1);
  nextRowHeights.splice(toRow, 0, movedH!);

  const nextCells = el.cells.slice();
  const [movedRow] = nextCells.splice(fromRow, 1);
  nextCells.splice(toRow, 0, movedRow!);
  return { ...el, rowHeights: nextRowHeights, cells: nextCells };
}

export function insertTableRow(
  el: CanvasTableElement,
  atIndex: number,
  rowHeight = DEFAULT_TABLE_ROW_HEIGHT
): CanvasTableElement {
  const idx = Math.max(0, Math.min(el.rowHeights.length, atIndex));
  const cols = el.colWidths.length;
  const newRow: CanvasTableCell[] = Array.from({ length: cols }, () => createEmptyTableCell());
  const nextRowHeights = [
    ...el.rowHeights.slice(0, idx),
    Math.max(MIN_TABLE_ROW_HEIGHT, Math.round(rowHeight)),
    ...el.rowHeights.slice(idx),
  ];
  const nextCells = [...el.cells.slice(0, idx), newRow, ...el.cells.slice(idx)];
  return recomputeTableDimensions({
    ...el,
    rowHeights: nextRowHeights,
    cells: nextCells,
  });
}

export function deleteTableRow(el: CanvasTableElement, rowIndex: number): CanvasTableElement {
  if (el.rowHeights.length <= 1) return el;
  if (rowIndex < 0 || rowIndex >= el.rowHeights.length) return el;
  const nextRowHeights = el.rowHeights.filter((_, idx) => idx !== rowIndex);
  const nextCells = el.cells.filter((_, idx) => idx !== rowIndex);
  return recomputeTableDimensions({
    ...el,
    rowHeights: nextRowHeights,
    cells: nextCells,
  });
}

export function insertTableCol(
  el: CanvasTableElement,
  atIndex: number,
  colWidth = DEFAULT_TABLE_COL_WIDTH
): CanvasTableElement {
  const idx = Math.max(0, Math.min(el.colWidths.length, atIndex));
  const nextColWidths = [
    ...el.colWidths.slice(0, idx),
    Math.max(MIN_TABLE_COL_WIDTH, Math.round(colWidth)),
    ...el.colWidths.slice(idx),
  ];
  const nextCells = el.cells.map((rCells) => [
    ...rCells.slice(0, idx),
    createEmptyTableCell(),
    ...rCells.slice(idx),
  ]);
  return recomputeTableDimensions({
    ...el,
    colWidths: nextColWidths,
    cells: nextCells,
  });
}

export function deleteTableCol(el: CanvasTableElement, colIndex: number): CanvasTableElement {
  if (el.colWidths.length <= 1) return el;
  if (colIndex < 0 || colIndex >= el.colWidths.length) return el;
  const nextColWidths = el.colWidths.filter((_, idx) => idx !== colIndex);
  const nextCells = el.cells.map((rCells) => rCells.filter((_, idx) => idx !== colIndex));
  return recomputeTableDimensions({
    ...el,
    colWidths: nextColWidths,
    cells: nextCells,
  });
}

export function resizeTableCol(
  el: CanvasTableElement,
  colIndex: number,
  nextWidth: number
): CanvasTableElement {
  if (colIndex < 0 || colIndex >= el.colWidths.length) return el;
  const clamped = Math.max(MIN_TABLE_COL_WIDTH, Math.round(nextWidth));
  const nextColWidths = el.colWidths.map((w, idx) => (idx === colIndex ? clamped : w));
  return recomputeTableDimensions({ ...el, colWidths: nextColWidths });
}

export function resizeTableRow(
  el: CanvasTableElement,
  rowIndex: number,
  nextHeight: number
): CanvasTableElement {
  if (rowIndex < 0 || rowIndex >= el.rowHeights.length) return el;
  const clamped = Math.max(MIN_TABLE_ROW_HEIGHT, Math.round(nextHeight));
  const nextRowHeights = el.rowHeights.map((h, idx) => (idx === rowIndex ? clamped : h));
  return recomputeTableDimensions({ ...el, rowHeights: nextRowHeights });
}

/** 等比缩放整个表格（列宽、行高、默认字号及单元格自定义字号同步缩放） */
export function scaleTableElement(
  el: CanvasTableElement,
  scaleX: number,
  scaleY: number,
  scaleFont: boolean
): CanvasTableElement {
  const nextColWidths = el.colWidths.map((w) =>
    Math.max(MIN_TABLE_COL_WIDTH, Math.round(w * scaleX))
  );
  const nextRowHeights = el.rowHeights.map((h) =>
    Math.max(MIN_TABLE_ROW_HEIGHT, Math.round(h * scaleY))
  );
  const avgScale = Math.max(0.05, (Math.abs(scaleX) + Math.abs(scaleY)) / 2);
  const nextFontSize = scaleFont
    ? Math.max(8, Math.min(200, Math.round(el.fontSize * avgScale)))
    : el.fontSize;
  const nextCells = scaleFont
    ? el.cells.map((rCells) =>
        rCells.map((cell) =>
          cell.fontSize !== undefined
            ? { ...cell, fontSize: Math.max(8, Math.min(200, Math.round(cell.fontSize * avgScale))) }
            : cell
        )
      )
    : el.cells;
  return recomputeTableDimensions({
    ...el,
    colWidths: nextColWidths,
    rowHeights: nextRowHeights,
    fontSize: nextFontSize,
    cells: nextCells,
  });
}

export function collectTableText(el: CanvasTableElement): string[] {
  const out: string[] = [];
  if (el.showTitle && el.title?.trim()) {
    out.push(el.title.trim());
  }
  for (const row of el.cells) {
    const rowParts = row
      .filter((c) => !c.mergedInto)
      .map((c) => c.text.trim())
      .filter(Boolean);
    if (rowParts.length > 0) {
      out.push(rowParts.join(' | '));
    }
  }
  return out;
}

/** 追溯单元格对应的主单元格坐标（若本身未被合并则返回自身） */
export function resolveTableMasterCell(
  el: CanvasTableElement,
  row: number,
  col: number
): { row: number; col: number } {
  const r = Math.max(0, Math.min(el.cells.length - 1, row));
  const c = Math.max(0, Math.min(el.colWidths.length - 1, col));
  const cell = el.cells[r]?.[c];
  if (cell?.mergedInto) {
    return {
      row: Math.max(0, Math.min(el.cells.length - 1, cell.mergedInto.row)),
      col: Math.max(0, Math.min(el.colWidths.length - 1, cell.mergedInto.col)),
    };
  }
  return { row: r, col: c };
}

/** 获取单元格（含合并跨度 rowSpan / colSpan）的实际局部矩形 */
export function getTableCellSpanRect(
  el: CanvasTableElement,
  row: number,
  col: number
): { row: number; col: number; x: number; y: number; width: number; height: number } {
  const master = resolveTableMasterCell(el, row, col);
  const cell = el.cells[master.row]?.[master.col];
  const rowSpan = Math.max(1, Math.min(el.rowHeights.length - master.row, cell?.rowSpan ?? 1));
  const colSpan = Math.max(1, Math.min(el.colWidths.length - master.col, cell?.colSpan ?? 1));
  let x = 0;
  for (let c = 0; c < master.col; c += 1) x += el.colWidths[c]!;
  let y = 0;
  for (let r = 0; r < master.row; r += 1) y += el.rowHeights[r]!;
  let width = 0;
  for (let c = master.col; c < master.col + colSpan; c += 1) {
    width += el.colWidths[c] ?? DEFAULT_TABLE_COL_WIDTH;
  }
  let height = 0;
  for (let r = master.row; r < master.row + rowSpan; r += 1) {
    height += el.rowHeights[r] ?? DEFAULT_TABLE_ROW_HEIGHT;
  }
  return { row: master.row, col: master.col, x, y, width, height };
}

/** 将选区扩展至完整覆盖其中涉及的所有合并单元格 */
export function expandTableRangeForMerges(
  el: CanvasTableElement,
  range: TableCellRange
): TableCellRange {
  let { startRow, startCol, endRow, endCol } = normalizeTableCellRange(el, range);
  let changed = true;
  while (changed) {
    changed = false;
    for (let r = startRow; r <= endRow; r += 1) {
      for (let c = startCol; c <= endCol; c += 1) {
        const master = resolveTableMasterCell(el, r, c);
        const mCell = el.cells[master.row]?.[master.col];
        const rSpan = Math.max(1, mCell?.rowSpan ?? 1);
        const cSpan = Math.max(1, mCell?.colSpan ?? 1);
        const mEndR = Math.min(el.rowHeights.length - 1, master.row + rSpan - 1);
        const mEndC = Math.min(el.colWidths.length - 1, master.col + cSpan - 1);
        if (master.row < startRow) {
          startRow = master.row;
          changed = true;
        }
        if (master.col < startCol) {
          startCol = master.col;
          changed = true;
        }
        if (mEndR > endRow) {
          endRow = mEndR;
          changed = true;
        }
        if (mEndC > endCol) {
          endCol = mEndC;
          changed = true;
        }
      }
    }
  }
  return { startRow, startCol, endRow, endCol };
}

export function canMergeTableRange(el: CanvasTableElement, range: TableCellRange): boolean {
  const exp = expandTableRangeForMerges(el, range);
  const totalCells = (exp.endRow - exp.startRow + 1) * (exp.endCol - exp.startCol + 1);
  if (totalCells <= 1) return false;
  const topLeft = el.cells[exp.startRow]?.[exp.startCol];
  const alreadySingleMerged =
    (topLeft?.rowSpan ?? 1) === exp.endRow - exp.startRow + 1 &&
    (topLeft?.colSpan ?? 1) === exp.endCol - exp.startCol + 1;
  return !alreadySingleMerged;
}

export function canSplitTableRange(el: CanvasTableElement, range: TableCellRange): boolean {
  const exp = expandTableRangeForMerges(el, range);
  for (let r = exp.startRow; r <= exp.endRow; r += 1) {
    for (let c = exp.startCol; c <= exp.endCol; c += 1) {
      const cell = el.cells[r]?.[c];
      if (!cell) continue;
      if ((cell.rowSpan ?? 1) > 1 || (cell.colSpan ?? 1) > 1 || cell.mergedInto) {
        return true;
      }
    }
  }
  return false;
}

/** 合并选区内的单元格为一个大单元格（自动拼接非空文本并保留左上角单元格样式） */
export function mergeTableCells(
  el: CanvasTableElement,
  range: TableCellRange
): { table: CanvasTableElement; mergedRange: TableCellRange } {
  const exp = expandTableRangeForMerges(el, range);
  if (!canMergeTableRange(el, exp)) return { table: el, mergedRange: exp };

  const texts: string[] = [];
  for (let r = exp.startRow; r <= exp.endRow; r += 1) {
    for (let c = exp.startCol; c <= exp.endCol; c += 1) {
      const cell = el.cells[r]?.[c];
      if (cell && !cell.mergedInto && cell.text.trim()) {
        texts.push(cell.text);
      }
    }
  }

  const rowSpan = exp.endRow - exp.startRow + 1;
  const colSpan = exp.endCol - exp.startCol + 1;
  const anchor = el.cells[exp.startRow]?.[exp.startCol] ?? createEmptyTableCell();
  const nextCells = el.cells.map((rCells, rIdx) => {
    if (rIdx < exp.startRow || rIdx > exp.endRow) return rCells;
    return rCells.map((cell, cIdx) => {
      if (cIdx < exp.startCol || cIdx > exp.endCol) return cell;
      if (rIdx === exp.startRow && cIdx === exp.startCol) {
        const nextAnchor: CanvasTableCell = {
          ...anchor,
          text: texts.join('\n'),
          rowSpan,
          colSpan,
        };
        delete nextAnchor.mergedInto;
        return nextAnchor;
      }
      return {
        text: '',
        mergedInto: { row: exp.startRow, col: exp.startCol },
      };
    });
  });

  return {
    table: { ...el, cells: nextCells },
    mergedRange: exp,
  };
}

/** 拆分选区内所有已合并的单元格 */
export function splitTableCells(
  el: CanvasTableElement,
  range: TableCellRange
): { table: CanvasTableElement; splitRange: TableCellRange } {
  const exp = expandTableRangeForMerges(el, range);
  if (!canSplitTableRange(el, exp)) return { table: el, splitRange: exp };

  const nextCells = el.cells.map((rCells, rIdx) => {
    if (rIdx < exp.startRow || rIdx > exp.endRow) return rCells;
    return rCells.map((cell, cIdx) => {
      if (cIdx < exp.startCol || cIdx > exp.endCol) return cell;
      const copy: CanvasTableCell = { ...cell };
      delete copy.rowSpan;
      delete copy.colSpan;
      delete copy.mergedInto;
      return copy;
    });
  });

  return {
    table: { ...el, cells: nextCells },
    splitRange: exp,
  };
}
