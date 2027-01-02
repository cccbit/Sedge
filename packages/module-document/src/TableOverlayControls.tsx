import React, { useCallback, useEffect, useRef, useState } from 'react';
import { useTranslation } from '@sedge/i18n';
import type { Editor } from '@tiptap/core';
import type { Node as PMNode } from '@tiptap/pm/model';
import { TextSelection } from '@tiptap/pm/state';
import { Plus, Trash2, Columns, Rows, Table as TableIcon } from 'lucide-react';

interface TableMetrics {
  readonly tableEl: HTMLTableElement;
  readonly top: number;
  readonly left: number;
  readonly width: number;
  readonly height: number;
  /** 每列左边界相对 table.left 的 x 坐标（长度 = colCount + 1） */
  readonly colEdges: readonly number[];
  /** 每行上边界相对 table.top 的 y 坐标（长度 = rowCount + 1） */
  readonly rowEdges: readonly number[];
  /** 每列首行单元格（用于定位 TipTap 选区） */
  readonly colCells: readonly (HTMLTableCellElement | null)[];
  /** 每行首列单元格（用于定位 TipTap 选区） */
  readonly rowCells: readonly (HTMLTableCellElement | null)[];
}

interface AxisRef {
  readonly kind: 'col' | 'row';
  readonly index: number;
}

interface AxisMenuState extends AxisRef {
  readonly x: number;
  readonly y: number;
}

interface DragState {
  readonly kind: 'col' | 'row';
  readonly fromIndex: number;
  readonly dropIndex: number;
  readonly pointerX: number;
  readonly pointerY: number;
  readonly isDragging: boolean;
}

interface TableOverlayControlsProps {
  readonly editor: Editor;
  readonly containerRef: React.RefObject<HTMLDivElement | null>;
}

function areNumberArraysEqual(a: readonly number[], b: readonly number[]): boolean {
  if (a.length !== b.length) return false;
  for (let i = 0; i < a.length; i += 1) {
    if (a[i] !== b[i]) return false;
  }
  return true;
}

function areTableMetricsEqual(a: TableMetrics | null, b: TableMetrics | null): boolean {
  if (a === b) return true;
  if (!a || !b) return false;
  return (
    a.tableEl === b.tableEl &&
    a.top === b.top &&
    a.left === b.left &&
    a.width === b.width &&
    a.height === b.height &&
    areNumberArraysEqual(a.colEdges, b.colEdges) &&
    areNumberArraysEqual(a.rowEdges, b.rowEdges)
  );
}

function measureTable(
  tableEl: HTMLTableElement,
  hostEl: HTMLElement
): TableMetrics | null {
  const hostRect = hostEl.getBoundingClientRect();
  const tableRect = tableEl.getBoundingClientRect();
  if (tableRect.width < 10 || tableRect.height < 10) return null;

  const rows = Array.from(tableEl.rows);
  if (rows.length === 0) return null;

  // 计算列边界：取第一行（或单元格数最多的一行）
  let sampleRow = rows[0]!;
  for (const r of rows) {
    if (r.cells.length > sampleRow.cells.length) sampleRow = r;
  }
  const colEdges: number[] = [];
  const colCells: (HTMLTableCellElement | null)[] = [];
  const cells = Array.from(sampleRow.cells);
  if (cells.length === 0) return null;

  for (let i = 0; i < cells.length; i += 1) {
    const cRect = cells[i]!.getBoundingClientRect();
    if (i === 0) {
      colEdges.push(Math.round(cRect.left - tableRect.left));
    }
    colEdges.push(Math.round(cRect.right - tableRect.left));
    colCells.push(cells[i]!);
  }

  // 计算行边界
  const rowEdges: number[] = [];
  const rowCells: (HTMLTableCellElement | null)[] = [];
  for (let i = 0; i < rows.length; i += 1) {
    const r = rows[i]!;
    const rRect = r.getBoundingClientRect();
    if (i === 0) {
      rowEdges.push(Math.round(rRect.top - tableRect.top));
    }
    rowEdges.push(Math.round(rRect.bottom - tableRect.top));
    rowCells.push(r.cells[0] ?? null);
  }

  return {
    tableEl,
    top: Math.round(tableRect.top - hostRect.top),
    left: Math.round(tableRect.left - hostRect.left),
    width: Math.round(tableRect.width),
    height: Math.round(tableRect.height),
    colEdges,
    rowEdges,
    colCells,
    rowCells,
  };
}

function focusCell(editor: Editor, cell: HTMLTableCellElement | null): boolean {
  if (!cell) return false;
  try {
    const pos = editor.view.posAtDOM(cell, 0);
    const resolved = editor.state.doc.resolve(Math.min(pos + 1, editor.state.doc.content.size));
    const tr = editor.state.tr.setSelection(TextSelection.near(resolved));
    editor.view.dispatch(tr);
    editor.view.focus();
    return true;
  } catch {
    return false;
  }
}

function findTableNodeInfo(
  editor: Editor,
  tableEl: HTMLTableElement
): { tablePos: number; tableNode: PMNode } | null {
  const firstCell = tableEl.rows[0]?.cells[0];
  if (!firstCell) return null;
  try {
    const cellPos = editor.view.posAtDOM(firstCell, 0);
    const $pos = editor.state.doc.resolve(Math.min(cellPos, editor.state.doc.content.size));
    for (let d = $pos.depth; d > 0; d -= 1) {
      const node = $pos.node(d);
      if (node.type.name === 'table') {
        return { tablePos: $pos.before(d), tableNode: node };
      }
    }
  } catch {
    return null;
  }
  return null;
}

function findNearestEdgeIndex(edges: readonly number[], coord: number): number {
  let bestIdx = 0;
  let bestDist = Infinity;
  for (let i = 0; i < edges.length; i += 1) {
    const dist = Math.abs(coord - (edges[i] ?? 0));
    if (dist < bestDist) {
      bestDist = dist;
      bestIdx = i;
    }
  }
  return bestIdx;
}

function moveTableAxis(
  editor: Editor,
  tableEl: HTMLTableElement,
  kind: 'col' | 'row',
  fromIndex: number,
  dropIndex: number
): number {
  const info = findTableNodeInfo(editor, tableEl);
  if (!info) return fromIndex;
  const { tablePos, tableNode } = info;

  const rows: PMNode[] = [];
  tableNode.forEach((row) => rows.push(row));
  if (rows.length === 0) return fromIndex;

  if (kind === 'row') {
    if (fromIndex < 0 || fromIndex >= rows.length || dropIndex < 0 || dropIndex > rows.length) {
      return fromIndex;
    }
    // 合并行暂不重排，避免破坏 rowspan 结构
    for (const r of rows) {
      let hasRowSpan = false;
      r.forEach((cell) => {
        if ((cell.attrs.rowspan ?? 1) > 1) hasRowSpan = true;
      });
      if (hasRowSpan) return fromIndex;
    }
    const targetIndex = dropIndex > fromIndex ? dropIndex - 1 : dropIndex;
    if (targetIndex === fromIndex) return fromIndex;

    const nextRows = rows.slice();
    const [moved] = nextRows.splice(fromIndex, 1);
    if (!moved) return fromIndex;
    nextRows.splice(targetIndex, 0, moved);

    const newTable = tableNode.type.create(tableNode.attrs, nextRows);
    const tr = editor.state.tr.replaceWith(tablePos, tablePos + tableNode.nodeSize, newTable);
    editor.view.dispatch(tr);
    return targetIndex;
  }

  // kind === 'col'
  const colCount = rows[0]!.childCount;
  if (fromIndex < 0 || fromIndex >= colCount || dropIndex < 0 || dropIndex > colCount) {
    return fromIndex;
  }
  // 合并列暂不重排，避免破坏 colspan 结构
  for (const r of rows) {
    if (r.childCount !== colCount) return fromIndex;
    let hasColSpan = false;
    r.forEach((cell) => {
      if ((cell.attrs.colspan ?? 1) > 1) hasColSpan = true;
    });
    if (hasColSpan) return fromIndex;
  }
  const targetIndex = dropIndex > fromIndex ? dropIndex - 1 : dropIndex;
  if (targetIndex === fromIndex) return fromIndex;

  const nextRows = rows.map((row) => {
    const cells: PMNode[] = [];
    row.forEach((cell) => cells.push(cell));
    const [moved] = cells.splice(fromIndex, 1);
    if (moved) {
      cells.splice(targetIndex, 0, moved);
    }
    return row.type.create(row.attrs, cells);
  });

  const newTable = tableNode.type.create(tableNode.attrs, nextRows);
  const tr = editor.state.tr.replaceWith(tablePos, tablePos + tableNode.nodeSize, newTable);
  editor.view.dispatch(tr);
  return targetIndex;
}

/**
 * 富文本表格增强操作浮层（对标飞书 / Notion）：
 * - 顶部列轨与左侧行轨中线圆点，悬停浮现主题色 `+` 按钮与贯穿参考线，点击即刻插入列/行
 * - 点击顶部/左侧导轨段选中整列/整行，并支持拖拽排序
 * - 右键导轨段弹出快捷菜单（前/后插入、切换表头、删除行/列）
 */
export const TableOverlayControls: React.FC<TableOverlayControlsProps> = ({
  editor,
  containerRef,
}) => {
  const { t } = useTranslation('document');
  const [metrics, setMetrics] = useState<TableMetrics | null>(null);
  const [hoveredColDivider, setHoveredColDivider] = useState<number | null>(null);
  const [hoveredRowDivider, setHoveredRowDivider] = useState<number | null>(null);
  const [hoveredColIdx, setHoveredColIdx] = useState<number | null>(null);
  const [hoveredRowIdx, setHoveredRowIdx] = useState<number | null>(null);
  const [selectedAxis, setSelectedAxis] = useState<AxisRef | null>(null);
  const [dragState, setDragState] = useState<DragState | null>(null);
  const [axisMenu, setAxisMenu] = useState<AxisMenuState | null>(null);

  const activeTableRef = useRef<HTMLTableElement | null>(null);
  const overlayRef = useRef<HTMLDivElement | null>(null);
  const menuRef = useRef<HTMLDivElement | null>(null);
  const hideTimerRef = useRef<number | null>(null);
  const dragCleanupRef = useRef<(() => void) | null>(null);
  const metricsRef = useRef<TableMetrics | null>(null);
  const axisMenuRef = useRef<AxisMenuState | null>(null);
  const dragStateRef = useRef<DragState | null>(null);
  const selectedAxisRef = useRef<AxisRef | null>(null);

  metricsRef.current = metrics;
  axisMenuRef.current = axisMenu;
  dragStateRef.current = dragState;
  selectedAxisRef.current = selectedAxis;

  const setMetricsIfChanged = useCallback((next: TableMetrics | null) => {
    setMetrics((prev) => (areTableMetricsEqual(prev, next) ? prev : next));
  }, []);

  const clearHideTimer = () => {
    if (hideTimerRef.current !== null) {
      window.clearTimeout(hideTimerRef.current);
      hideTimerRef.current = null;
    }
  };

  const remeasure = useCallback(() => {
    const tableEl = activeTableRef.current;
    const hostEl = containerRef.current;
    if (!tableEl || !hostEl || !tableEl.isConnected) {
      setMetricsIfChanged(null);
      setSelectedAxis(null);
      return;
    }
    setMetricsIfChanged(measureTable(tableEl, hostEl));
  }, [containerRef, setMetricsIfChanged]);

  useEffect(() => {
    return () => {
      dragCleanupRef.current?.();
    };
  }, []);

  useEffect(() => {
    if (!editor.isEditable) {
      setMetricsIfChanged(null);
      setSelectedAxis(null);
      setDragState(null);
      return;
    }

    const hostEl = containerRef.current;
    if (!hostEl) return;

    let moveRafId = 0;
    let pendingTarget: HTMLElement | null = null;
    let txRafId = 0;

    const resolveTableFromTarget = (target: HTMLElement | null): HTMLTableElement | null => {
      if (!target) return null;
      const inTable = target.closest('table');
      if (inTable && hostEl.contains(inTable)) {
        return inTable as HTMLTableElement;
      }
      if (overlayRef.current?.contains(target) || menuRef.current?.contains(target)) {
        return activeTableRef.current;
      }
      return null;
    };

    const flushMouseMove = () => {
      moveRafId = 0;
      if (axisMenuRef.current || dragStateRef.current) return;
      const found = resolveTableFromTarget(pendingTarget);
      if (found) {
        clearHideTimer();
        const switchedTable = activeTableRef.current !== found;
        if (switchedTable) {
          activeTableRef.current = found;
          setHoveredColDivider(null);
          setHoveredRowDivider(null);
          setHoveredColIdx(null);
          setHoveredRowIdx(null);
          setSelectedAxis(null);
        }
        // 同一表格尺寸及行列数未变时跳过全表单元格重测
        const prev = metricsRef.current;
        if (!switchedTable && prev && prev.tableEl === found) {
          const hostRect = hostEl.getBoundingClientRect();
          const tableRect = found.getBoundingClientRect();
          const nextTop = Math.round(tableRect.top - hostRect.top);
          const nextLeft = Math.round(tableRect.left - hostRect.left);
          const nextWidth = Math.round(tableRect.width);
          const nextHeight = Math.round(tableRect.height);
          const firstRowCells = found.rows[0]?.cells.length ?? 0;
          if (
            prev.top === nextTop &&
            prev.left === nextLeft &&
            prev.width === nextWidth &&
            prev.height === nextHeight &&
            prev.rowCells.length === found.rows.length &&
            prev.colCells.length === firstRowCells
          ) {
            return;
          }
        }
        const next = measureTable(found, hostEl);
        if (next) setMetricsIfChanged(next);
      } else if (activeTableRef.current) {
        if (editor.isActive('table') || selectedAxisRef.current) return;
        if (hideTimerRef.current === null) {
          hideTimerRef.current = window.setTimeout(() => {
            activeTableRef.current = null;
            setMetricsIfChanged(null);
            setHoveredColDivider(null);
            setHoveredRowDivider(null);
            setHoveredColIdx(null);
            setHoveredRowIdx(null);
            setSelectedAxis(null);
            hideTimerRef.current = null;
          }, 260);
        }
      }
    };

    const onMouseMove = (e: MouseEvent) => {
      if (axisMenuRef.current || dragStateRef.current) return;
      pendingTarget = e.target instanceof HTMLElement ? e.target : null;
      if (moveRafId === 0) {
        moveRafId = window.requestAnimationFrame(flushMouseMove);
      }
    };

    const onSelectionUpdate = () => {
      if (!editor.isActive('table')) return;
      try {
        const { from } = editor.state.selection;
        const dom = editor.view.domAtPos(from).node as HTMLElement | null;
        const el = dom?.nodeType === 1 ? dom : dom?.parentElement;
        const tableEl = el?.closest('table') as HTMLTableElement | null;
        if (tableEl && hostEl.contains(tableEl)) {
          activeTableRef.current = tableEl;
          setMetricsIfChanged(measureTable(tableEl, hostEl));
        }
      } catch {
        // ignore
      }
    };

    const onPointerDownOutside = (e: MouseEvent) => {
      const target = e.target as globalThis.Node;
      if (menuRef.current && menuRef.current.contains(target)) return;
      setAxisMenu(null);
      if (overlayRef.current && overlayRef.current.contains(target)) return;
      if (e.button === 2 && activeTableRef.current?.contains(target)) return;
      setSelectedAxis(null);
    };

    const onKeyDown = (e: KeyboardEvent) => {
      if (e.key === 'Escape') {
        setAxisMenu(null);
        setSelectedAxis(null);
      }
    };

    const scheduleRemeasure = () => {
      if (!activeTableRef.current) return;
      if (txRafId !== 0) return;
      txRafId = window.requestAnimationFrame(() => {
        txRafId = 0;
        remeasure();
      });
    };

    const onTransaction = ({ transaction }: { transaction: { docChanged: boolean } }) => {
      if (!activeTableRef.current || !transaction.docChanged) return;
      scheduleRemeasure();
    };

    const ro =
      typeof ResizeObserver !== 'undefined' ? new ResizeObserver(scheduleRemeasure) : null;
    ro?.observe(hostEl);

    hostEl.addEventListener('mousemove', onMouseMove);
    editor.on('transaction', onTransaction);
    editor.on('selectionUpdate', onSelectionUpdate);
    window.addEventListener('resize', scheduleRemeasure);
    window.addEventListener('mousedown', onPointerDownOutside);
    window.addEventListener('keydown', onKeyDown);

    return () => {
      clearHideTimer();
      if (moveRafId !== 0) window.cancelAnimationFrame(moveRafId);
      if (txRafId !== 0) window.cancelAnimationFrame(txRafId);
      ro?.disconnect();
      hostEl.removeEventListener('mousemove', onMouseMove);
      editor.off('transaction', onTransaction);
      editor.off('selectionUpdate', onSelectionUpdate);
      window.removeEventListener('resize', scheduleRemeasure);
      window.removeEventListener('mousedown', onPointerDownOutside);
      window.removeEventListener('keydown', onKeyDown);
    };
  }, [editor, containerRef, remeasure, setMetricsIfChanged]);

  if (!metrics || !editor.isEditable) return null;

  const { tableEl, top, left, width, height, colEdges, rowEdges, colCells, rowCells } = metrics;
  const colCount = colCells.length;
  const rowCount = rowCells.length;

  const handleInsertColAt = (dividerIdx: number) => {
    setAxisMenu(null);
    setHoveredColDivider(null);
    if (dividerIdx >= colCount) {
      if (focusCell(editor, colCells[colCount - 1] ?? null)) {
        editor.chain().focus().addColumnAfter().run();
      }
    } else if (focusCell(editor, colCells[dividerIdx] ?? null)) {
      editor.chain().focus().addColumnBefore().run();
    }
    requestAnimationFrame(remeasure);
  };

  const handleInsertRowAt = (dividerIdx: number) => {
    setAxisMenu(null);
    setHoveredRowDivider(null);
    if (dividerIdx >= rowCount) {
      if (focusCell(editor, rowCells[rowCount - 1] ?? null)) {
        editor.chain().focus().addRowAfter().run();
      }
    } else if (focusCell(editor, rowCells[dividerIdx] ?? null)) {
      editor.chain().focus().addRowBefore().run();
    }
    requestAnimationFrame(remeasure);
  };

  const startAxisDrag = (
    e: React.MouseEvent,
    kind: 'col' | 'row',
    index: number
  ) => {
    if (e.button !== 0) return;
    e.preventDefault();
    e.stopPropagation();

    const hostEl = containerRef.current;
    if (!hostEl) return;

    setAxisMenu(null);
    setHoveredColDivider(null);
    setHoveredRowDivider(null);
    setSelectedAxis({ kind, index });

    const startClientX = e.clientX;
    const startClientY = e.clientY;
    let moved = false;
    let latestDropIndex = index;

    dragCleanupRef.current?.();

    const onMove = (ev: MouseEvent) => {
      const hostRect = hostEl.getBoundingClientRect();
      const pointerX = ev.clientX - hostRect.left - left;
      const pointerY = ev.clientY - hostRect.top - top;

      if (!moved && Math.hypot(ev.clientX - startClientX, ev.clientY - startClientY) > 4) {
        moved = true;
      }
      if (!moved) return;

      const edges = kind === 'col' ? colEdges : rowEdges;
      const coord = kind === 'col' ? pointerX : pointerY;
      latestDropIndex = findNearestEdgeIndex(edges, coord);

      setDragState({
        kind,
        fromIndex: index,
        dropIndex: latestDropIndex,
        pointerX,
        pointerY,
        isDragging: true,
      });
    };

    const cleanup = () => {
      window.removeEventListener('mousemove', onMove);
      window.removeEventListener('mouseup', onUp);
      dragCleanupRef.current = null;
    };

    const onUp = () => {
      cleanup();
      if (moved) {
        const newIndex = moveTableAxis(editor, tableEl, kind, index, latestDropIndex);
        setSelectedAxis({ kind, index: newIndex });
        requestAnimationFrame(remeasure);
      }
      setDragState(null);
    };

    dragCleanupRef.current = cleanup;
    window.addEventListener('mousemove', onMove);
    window.addEventListener('mouseup', onUp);
  };

  const openAxisMenu = (
    e: React.MouseEvent,
    kind: 'col' | 'row',
    index: number
  ) => {
    e.preventDefault();
    e.stopPropagation();
    const rect = e.currentTarget.getBoundingClientRect();
    const hostRect = containerRef.current?.getBoundingClientRect();
    if (!hostRect) return;
    setSelectedAxis({ kind, index });
    setAxisMenu({
      kind,
      index,
      x:
        kind === 'col'
          ? Math.round(rect.left + rect.width / 2 - left - hostRect.left)
          : Math.round(rect.right - left - hostRect.left + 6),
      y:
        kind === 'col'
          ? Math.round(rect.bottom - top - hostRect.top + 6)
          : Math.round(rect.top + rect.height / 2 - top - hostRect.top),
    });
  };

  const selectedColWidth =
    selectedAxis?.kind === 'col'
      ? Math.max(8, (colEdges[selectedAxis.index + 1] ?? 0) - (colEdges[selectedAxis.index] ?? 0))
      : 0;
  const selectedRowHeight =
    selectedAxis?.kind === 'row'
      ? Math.max(8, (rowEdges[selectedAxis.index + 1] ?? 0) - (rowEdges[selectedAxis.index] ?? 0))
      : 0;

  return (
    <div
      ref={overlayRef}
      contentEditable={false}
      onMouseEnter={clearHideTimer}
      className="pointer-events-none absolute z-20 select-none"
      style={{ top, left, width, height }}
    >
      {/* 整列选中高亮遮罩（图1） */}
      {selectedAxis?.kind === 'col' && selectedAxis.index < colCount && (
        <div
          aria-hidden="true"
          className="pointer-events-none absolute top-0 z-10"
          style={{
            left: colEdges[selectedAxis.index] ?? 0,
            width: selectedColWidth,
            height,
            backgroundColor: 'color-mix(in srgb, var(--doc-accent, var(--accent)) 14%, transparent)',
          }}
        />
      )}

      {/* 整行选中高亮遮罩（图1） */}
      {selectedAxis?.kind === 'row' && selectedAxis.index < rowCount && (
        <div
          aria-hidden="true"
          className="pointer-events-none absolute left-0 z-10"
          style={{
            top: rowEdges[selectedAxis.index] ?? 0,
            width,
            height: selectedRowHeight,
            backgroundColor: 'color-mix(in srgb, var(--doc-accent, var(--accent)) 14%, transparent)',
          }}
        />
      )}

      {/* 顶部列操作导轨 */}
      <div
        className="pointer-events-auto absolute -top-[14px] left-0 flex h-[11px] items-center rounded-t-[4px] bg-[var(--bg-muted)]/85 transition-colors"
        style={{ width }}
        onMouseLeave={() => {
          setHoveredColIdx(null);
          setHoveredColDivider(null);
        }}
      >
        {colCells.map((_, idx) => {
          const x0 = colEdges[idx] ?? 0;
          const x1 = colEdges[idx + 1] ?? x0;
          const isAxisSelected =
            (selectedAxis?.kind === 'col' && selectedAxis.index === idx) ||
            (axisMenu?.kind === 'col' && axisMenu.index === idx);
          const isHovered = hoveredColIdx === idx;
          return (
            <button
              key={`col-seg-${idx}`}
              type="button"
              title={t('table.colHandleTitle')}
              onMouseEnter={() => setHoveredColIdx(idx)}
              onMouseDown={(e) => startAxisDrag(e, 'col', idx)}
              onContextMenu={(e) => openAxisMenu(e, 'col', idx)}
              style={{
                left: x0,
                width: Math.max(8, x1 - x0),
                backgroundColor: isAxisSelected
                  ? 'var(--doc-accent, var(--accent))'
                  : isHovered
                    ? 'color-mix(in srgb, var(--doc-accent, var(--accent)) 22%, transparent)'
                    : undefined,
              }}
              className={`absolute top-0 h-full rounded-t-[3px] transition-colors ${
                dragState?.isDragging && dragState.kind === 'col'
                  ? 'cursor-grabbing'
                  : 'cursor-pointer'
              }`}
            />
          );
        })}

        {/* 列边界中线点 + 悬停展开主题色 `+` 按钮 */}
        {!dragState?.isDragging &&
          colEdges.map((x, dividerIdx) => {
            const isActive = hoveredColDivider === dividerIdx;
            return (
              <div
                key={`col-div-${dividerIdx}`}
                className="absolute -top-[10px] z-30 flex -translate-x-1/2 flex-col items-center"
                style={{ left: x }}
                onMouseEnter={() => {
                  setHoveredColDivider(dividerIdx);
                  setHoveredColIdx(null);
                }}
                onMouseLeave={() => setHoveredColDivider(null)}
              >
                <button
                  type="button"
                  aria-label={t('table.insertColHere')}
                  title={t('table.insertColTitle')}
                  onMouseDown={(e) => e.stopPropagation()}
                  onClick={(e) => {
                    e.stopPropagation();
                    handleInsertColAt(dividerIdx);
                  }}
                  className={`flex items-center justify-center rounded-full transition-all duration-120 cursor-pointer ${
                    isActive
                      ? 'h-[20px] w-[20px] bg-[var(--doc-accent,var(--accent))] text-white shadow-md scale-100'
                      : 'h-[16px] w-[16px] bg-transparent hover:scale-110'
                  }`}
                >
                  {isActive ? (
                    <Plus className="h-3.5 w-3.5" strokeWidth={2.5} />
                  ) : (
                    <span className="h-[4px] w-[4px] rounded-full bg-[var(--fg-muted)]/60" />
                  )}
                </button>
              </div>
            );
          })}
      </div>

      {/* 悬停列边界时贯穿整张表的主题色竖线 */}
      {hoveredColDivider !== null && !dragState?.isDragging && (
        <div
          aria-hidden="true"
          className="pointer-events-none absolute top-0 z-20 w-[2px] -translate-x-1/2 bg-[var(--doc-accent,var(--accent))]"
          style={{ left: colEdges[hoveredColDivider] ?? 0, height }}
        />
      )}

      {/* 左侧行操作导轨 */}
      <div
        className="pointer-events-auto absolute -left-[14px] top-0 flex w-[11px] flex-col rounded-l-[4px] bg-[var(--bg-muted)]/85 transition-colors"
        style={{ height }}
        onMouseLeave={() => {
          setHoveredRowIdx(null);
          setHoveredRowDivider(null);
        }}
      >
        {rowCells.map((_, idx) => {
          const y0 = rowEdges[idx] ?? 0;
          const y1 = rowEdges[idx + 1] ?? y0;
          const isAxisSelected =
            (selectedAxis?.kind === 'row' && selectedAxis.index === idx) ||
            (axisMenu?.kind === 'row' && axisMenu.index === idx);
          const isHovered = hoveredRowIdx === idx;
          return (
            <button
              key={`row-seg-${idx}`}
              type="button"
              title={t('table.rowHandleTitle')}
              onMouseEnter={() => setHoveredRowIdx(idx)}
              onMouseDown={(e) => startAxisDrag(e, 'row', idx)}
              onContextMenu={(e) => openAxisMenu(e, 'row', idx)}
              style={{
                top: y0,
                height: Math.max(8, y1 - y0),
                backgroundColor: isAxisSelected
                  ? 'var(--doc-accent, var(--accent))'
                  : isHovered
                    ? 'color-mix(in srgb, var(--doc-accent, var(--accent)) 22%, transparent)'
                    : undefined,
              }}
              className={`absolute left-0 w-full rounded-l-[3px] transition-colors ${
                dragState?.isDragging && dragState.kind === 'row'
                  ? 'cursor-grabbing'
                  : 'cursor-pointer'
              }`}
            />
          );
        })}

        {/* 行边界中线点 + 悬停展开主题色 `+` 按钮 */}
        {!dragState?.isDragging &&
          rowEdges.map((y, dividerIdx) => {
            const isActive = hoveredRowDivider === dividerIdx;
            return (
              <div
                key={`row-div-${dividerIdx}`}
                className="absolute -left-[10px] z-30 flex -translate-y-1/2 items-center"
                style={{ top: y }}
                onMouseEnter={() => {
                  setHoveredRowDivider(dividerIdx);
                  setHoveredRowIdx(null);
                }}
                onMouseLeave={() => setHoveredRowDivider(null)}
              >
                <button
                  type="button"
                  aria-label={t('table.insertRowHere')}
                  title={t('table.insertRowTitle')}
                  onMouseDown={(e) => e.stopPropagation()}
                  onClick={(e) => {
                    e.stopPropagation();
                    handleInsertRowAt(dividerIdx);
                  }}
                  className={`flex items-center justify-center rounded-full transition-all duration-120 cursor-pointer ${
                    isActive
                      ? 'h-[20px] w-[20px] bg-[var(--doc-accent,var(--accent))] text-white shadow-md scale-100'
                      : 'h-[16px] w-[16px] bg-transparent hover:scale-110'
                  }`}
                >
                  {isActive ? (
                    <Plus className="h-3.5 w-3.5" strokeWidth={2.5} />
                  ) : (
                    <span className="h-[4px] w-[4px] rounded-full bg-[var(--fg-muted)]/60" />
                  )}
                </button>
              </div>
            );
          })}
      </div>

      {/* 悬停行边界时贯穿整张表的主题色横线 */}
      {hoveredRowDivider !== null && !dragState?.isDragging && (
        <div
          aria-hidden="true"
          className="pointer-events-none absolute left-0 z-20 h-[2px] -translate-y-1/2 bg-[var(--doc-accent,var(--accent))]"
          style={{ top: rowEdges[hoveredRowDivider] ?? 0, width }}
        />
      )}

      {/* 拖动时的目标插入线与预览卡片（图2） */}
      {dragState?.isDragging && dragState.kind === 'col' && (
        <>
          <div
            aria-hidden="true"
            className="pointer-events-none absolute top-0 z-30 w-[3px] -translate-x-1/2 bg-[var(--doc-accent,var(--accent))]"
            style={{ left: colEdges[dragState.dropIndex] ?? 0, height }}
          />
          <div
            aria-hidden="true"
            className="pointer-events-none absolute z-40 flex flex-col overflow-hidden rounded-[5px] border border-[var(--doc-accent,var(--accent))] shadow-md"
            style={{
              left: dragState.pointerX + 6,
              top: Math.max(8, Math.min(height - 110, dragState.pointerY + 6)),
              width: Math.min(116, Math.max(84, selectedColWidth || 96)),
              height: Math.min(180, Math.max(110, Math.round(height * 0.72))),
              backgroundColor: 'color-mix(in srgb, var(--doc-accent, var(--accent)) 8%, var(--bg-elevated))',
            }}
          >
            <div className="h-[11px] w-full shrink-0 bg-[var(--doc-accent,var(--accent))]" />
            <div className="flex flex-1 items-center justify-center px-1 text-[13px] font-medium text-[var(--fg-secondary)]">
              <span className="truncate">{t('table.dragColBadge')}</span>
            </div>
          </div>
        </>
      )}

      {dragState?.isDragging && dragState.kind === 'row' && (
        <>
          <div
            aria-hidden="true"
            className="pointer-events-none absolute left-0 z-30 h-[3px] -translate-y-1/2 bg-[var(--doc-accent,var(--accent))]"
            style={{ top: rowEdges[dragState.dropIndex] ?? 0, width }}
          />
          <div
            aria-hidden="true"
            className="pointer-events-none absolute z-40 flex overflow-hidden rounded-[5px] border border-[var(--doc-accent,var(--accent))] shadow-md"
            style={{
              left: Math.max(8, Math.min(width - 140, dragState.pointerX + 10)),
              top: dragState.pointerY + 8,
              width: Math.min(180, Math.max(120, Math.round(width * 0.42))),
              height: Math.min(54, Math.max(40, selectedRowHeight || 44)),
              backgroundColor: 'color-mix(in srgb, var(--doc-accent, var(--accent)) 8%, var(--bg-elevated))',
            }}
          >
            <div className="h-full w-[11px] shrink-0 bg-[var(--doc-accent,var(--accent))]" />
            <div className="flex flex-1 items-center justify-center px-1 text-[13px] font-medium text-[var(--fg-secondary)]">
              <span className="truncate">{t('table.dragRowBadge')}</span>
            </div>
          </div>
        </>
      )}

      {/* 行 / 列快捷操作菜单（右键打开） */}
      {axisMenu && (
        <div
          ref={menuRef}
          className="pointer-events-auto absolute z-50 min-w-[144px] max-w-[220px] rounded-xl border border-[var(--border-default)] bg-[var(--bg-elevated)] p-1 font-[family-name:var(--font-ui)] text-[13px] text-[var(--fg-primary)] shadow-xl"
          style={{
            left: axisMenu.x,
            top: axisMenu.y,
            transform: axisMenu.kind === 'col' ? 'translateX(-50%)' : 'translateY(-50%)',
          }}
        >
          {axisMenu.kind === 'col' ? (
            <>
              <button
                type="button"
                onClick={() => handleInsertColAt(axisMenu.index)}
                className="flex w-full min-w-0 items-center gap-2 whitespace-nowrap rounded-lg px-2.5 py-1.5 text-left hover:bg-[var(--bg-hover)] cursor-pointer"
              >
                <Columns className="h-4 w-4 shrink-0 text-[var(--sidebar-icon)]" />
                <span className="min-w-0 truncate">{t('table.insertColLeft')}</span>
              </button>
              <button
                type="button"
                onClick={() => handleInsertColAt(axisMenu.index + 1)}
                className="flex w-full min-w-0 items-center gap-2 whitespace-nowrap rounded-lg px-2.5 py-1.5 text-left hover:bg-[var(--bg-hover)] cursor-pointer"
              >
                <Columns className="h-4 w-4 shrink-0 text-[var(--sidebar-icon)]" />
                <span className="min-w-0 truncate">{t('table.insertColRight')}</span>
              </button>
              <div className="my-1 h-px bg-[var(--border-subtle)]" />
              <button
                type="button"
                onClick={() => {
                  if (focusCell(editor, colCells[axisMenu.index] ?? null)) {
                    editor.chain().focus().deleteColumn().run();
                  }
                  setAxisMenu(null);
                  setSelectedAxis(null);
                  requestAnimationFrame(remeasure);
                }}
                className="flex w-full min-w-0 items-center gap-2 whitespace-nowrap rounded-lg px-2.5 py-1.5 text-left text-red-500 hover:bg-red-500/10 cursor-pointer"
              >
                <Trash2 className="h-4 w-4 shrink-0" />
                <span className="min-w-0 truncate">{t('table.deleteCol')}</span>
              </button>
            </>
          ) : (
            <>
              <button
                type="button"
                onClick={() => handleInsertRowAt(axisMenu.index)}
                className="flex w-full min-w-0 items-center gap-2 whitespace-nowrap rounded-lg px-2.5 py-1.5 text-left hover:bg-[var(--bg-hover)] cursor-pointer"
              >
                <Rows className="h-4 w-4 shrink-0 text-[var(--sidebar-icon)]" />
                <span className="min-w-0 truncate">{t('table.insertRowAbove')}</span>
              </button>
              <button
                type="button"
                onClick={() => handleInsertRowAt(axisMenu.index + 1)}
                className="flex w-full min-w-0 items-center gap-2 whitespace-nowrap rounded-lg px-2.5 py-1.5 text-left hover:bg-[var(--bg-hover)] cursor-pointer"
              >
                <Rows className="h-4 w-4 shrink-0 text-[var(--sidebar-icon)]" />
                <span className="min-w-0 truncate">{t('table.insertRowBelow')}</span>
              </button>
              <button
                type="button"
                onClick={() => {
                  if (focusCell(editor, rowCells[axisMenu.index] ?? null)) {
                    editor.chain().focus().toggleHeaderRow().run();
                  }
                  setAxisMenu(null);
                  requestAnimationFrame(remeasure);
                }}
                className="flex w-full min-w-0 items-center gap-2 whitespace-nowrap rounded-lg px-2.5 py-1.5 text-left hover:bg-[var(--bg-hover)] cursor-pointer"
              >
                <TableIcon className="h-4 w-4 shrink-0 text-[var(--sidebar-icon)]" />
                <span className="min-w-0 truncate">{t('table.toggleHeaderRow')}</span>
              </button>
              <div className="my-1 h-px bg-[var(--border-subtle)]" />
              <button
                type="button"
                onClick={() => {
                  if (focusCell(editor, rowCells[axisMenu.index] ?? null)) {
                    editor.chain().focus().deleteRow().run();
                  }
                  setAxisMenu(null);
                  setSelectedAxis(null);
                  requestAnimationFrame(remeasure);
                }}
                className="flex w-full min-w-0 items-center gap-2 whitespace-nowrap rounded-lg px-2.5 py-1.5 text-left text-red-500 hover:bg-red-500/10 cursor-pointer"
              >
                <Trash2 className="h-4 w-4 shrink-0" />
                <span className="min-w-0 truncate">{t('table.deleteRow')}</span>
              </button>
            </>
          )}
        </div>
      )}
    </div>
  );
};
