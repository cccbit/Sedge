import React, { useEffect, useMemo, useRef, useState } from 'react';
import { Circle, Group, Line, Rect, Shape as KonvaShape, Text as KonvaText } from 'react-konva';
import type Konva from 'konva';
import { useTranslation } from '@sedge/i18n';
import { openBoardLinkUrl } from './editor-utils';
import { isAdaptiveDefaultColor, resolveAdaptiveBoardColor } from './model';
import { drawRichTextOnCanvas } from './rich-text';
import {
  MIN_TABLE_COL_WIDTH,
  MIN_TABLE_ROW_HEIGHT,
  expandTableRangeForMerges,
  hitTestTableCell,
  resolveTableMasterCell,
  type TableCellRange,
} from './table';
import type { BoardTableElement } from './types';

export interface TableCellCoord {
  readonly row: number;
  readonly col: number;
}

export interface BoardTableNodeProps {
  readonly element: BoardTableElement;
  readonly isDark: boolean;
  readonly fontFamily: string;
  readonly selectionColor: string;
  readonly isSelected: boolean;
  readonly selectedRange: TableCellRange | null;
  readonly editingCell: TableCellCoord | null;
  readonly readOnly: boolean;
  readonly onSelectTableOnly: (shiftKey: boolean) => void;
  readonly onSelectRange: (range: TableCellRange, shiftKey: boolean) => void;
  readonly onEditCell: (row: number, col: number) => void;
  readonly onBodyTransformEnd?: (e: Konva.KonvaEventObject<Event>) => void;
  readonly onInsertRow: (atIndex: number) => void;
  readonly onInsertCol: (atIndex: number) => void;
  readonly onResizeCol: (colIndex: number, nextWidth: number) => void;
  readonly onResizeRow: (rowIndex: number, nextHeight: number) => void;
  readonly onMoveCol: (fromCol: number, toCol: number) => void;
  readonly onMoveRow: (fromRow: number, toRow: number) => void;
  /** 外部注入的实时行高预览（例如单元格输入换行时实时撑高该行，不写入文档历史） */
  readonly externalLiveRowResize?: { readonly rowIndex: number; readonly height: number } | null;
}

export const BoardTableNode: React.FC<BoardTableNodeProps> = React.memo(({
  element,
  isDark,
  fontFamily,
  selectionColor,
  isSelected,
  selectedRange,
  editingCell,
  readOnly,
  onSelectTableOnly,
  onSelectRange,
  onEditCell,
  onBodyTransformEnd,
  onInsertRow,
  onInsertCol,
  onResizeCol,
  onResizeRow,
  onMoveCol,
  onMoveRow,
  externalLiveRowResize = null,
}) => {
  const { t } = useTranslation('board');
  const groupRef = useRef<Konva.Group | null>(null);
  const [hoveredCell, setHoveredCell] = useState<TableCellCoord | null>(null);
  const [hoveredColHeader, setHoveredColHeader] = useState<number | null>(null);
  const [hoveredRowHeader, setHoveredRowHeader] = useState<number | null>(null);
  const [hoveredInsertCol, setHoveredInsertCol] = useState<number | null>(null);
  const [hoveredInsertRow, setHoveredInsertRow] = useState<number | null>(null);
  const [hoveredResizeCol, setHoveredResizeCol] = useState<number | null>(null);
  const [hoveredResizeRow, setHoveredResizeRow] = useState<number | null>(null);
  const [isTableHovered, setIsTableHovered] = useState(false);

  // 直接在表格上拖选多格时的实时预览范围
  const [marqueeRange, setMarqueeRange] = useState<TableCellRange | null>(null);
  // 拖拽列头 / 行头重排时的实时幽灵位置与目标插入指示
  const [colReorderState, setColReorderState] = useState<{
    fromCol: number;
    targetCol: number;
    ghostX: number;
    colW: number;
  } | null>(null);
  const [rowReorderState, setRowReorderState] = useState<{
    fromRow: number;
    targetRow: number;
    ghostY: number;
    rowH: number;
  } | null>(null);
  // 拖动列宽 / 行高时的实时尺寸（60fps 实时更新，松手后原子提交）
  const [liveColResize, setLiveColResize] = useState<{ colIndex: number; width: number } | null>(
    null
  );
  const [liveRowResize, setLiveRowResize] = useState<{ rowIndex: number; height: number } | null>(
    null
  );

  const dragCleanupRef = useRef<(() => void) | null>(null);
  useEffect(() => {
    return () => {
      dragCleanupRef.current?.();
      dragCleanupRef.current = null;
    };
  }, []);

  const effectiveColWidths = useMemo(() => {
    if (!liveColResize) return element.colWidths;
    return element.colWidths.map((w, idx) =>
      idx === liveColResize.colIndex ? liveColResize.width : w
    );
  }, [element.colWidths, liveColResize]);

  const activeLiveRowResize = liveRowResize ?? externalLiveRowResize ?? null;
  const effectiveRowHeights = useMemo(() => {
    if (!activeLiveRowResize) return element.rowHeights;
    return element.rowHeights.map((h, idx) =>
      idx === activeLiveRowResize.rowIndex ? activeLiveRowResize.height : h
    );
  }, [element.rowHeights, activeLiveRowResize]);

  const colOffsets = useMemo(() => {
    const arr: number[] = [0];
    let acc = 0;
    for (const w of effectiveColWidths) {
      acc += w;
      arr.push(acc);
    }
    return arr;
  }, [effectiveColWidths]);

  const rowOffsets = useMemo(() => {
    const arr: number[] = [0];
    let acc = 0;
    for (const h of effectiveRowHeights) {
      acc += h;
      arr.push(acc);
    }
    return arr;
  }, [effectiveRowHeights]);

  const rowCount = effectiveRowHeights.length;
  const colCount = effectiveColWidths.length;
  const totalW = colOffsets[colOffsets.length - 1] ?? element.width;
  const totalH = rowOffsets[rowOffsets.length - 1] ?? element.height;
  const baseBg = element.fill ?? (isDark ? '#1E293B' : '#FFFFFF');
  const gridStroke = element.borderColor ?? (isDark ? '#334155' : '#E2E8F0');
  const gridStrokeWidth = element.borderWidth ?? 1;
  const hasGridBorder = gridStrokeWidth > 0;
  const gridDash = element.borderDash;
  const headerBarFill = isDark ? 'rgba(148, 163, 184, 0.16)' : '#ECEEF2';
  const headerBarHoverFill = isDark ? 'rgba(148, 163, 184, 0.32)' : '#DCE1E8';
  const dotFill = isDark ? '#64748B' : '#94A3B8';
  const gripFill = isDark ? '#94A3B8' : '#64748B';
  const placeholderFill = isDark ? '#64748B' : '#94A3B8';
  const ghostFill = isDark ? 'rgba(148, 163, 184, 0.22)' : 'rgba(15, 23, 42, 0.08)';

  const isInteracting = Boolean(
    marqueeRange || colReorderState || rowReorderState || liveColResize || liveRowResize
  );
  const showChrome = !readOnly && (isSelected || isTableHovered || isInteracting);

  const activeRange = useMemo(() => {
    if (marqueeRange) return expandTableRangeForMerges(element, marqueeRange);
    if (isSelected && selectedRange) return expandTableRangeForMerges(element, selectedRange);
    return null;
  }, [element, isSelected, marqueeRange, selectedRange]);

  const setCursor = (cursor: string) => {
    const stage = groupRef.current?.getStage();
    if (stage) stage.container().style.cursor = cursor;
  };

  /** 将浏览器 clientX/clientY 转换为当前表格 Group 内的局部坐标 */
  const clientToLocal = (clientX: number, clientY: number): { x: number; y: number } | null => {
    const grp = groupRef.current;
    const stage = grp?.getStage();
    if (!grp || !stage) return null;
    const rect = stage.container().getBoundingClientRect();
    const stagePt = { x: clientX - rect.left, y: clientY - rect.top };
    const inv = grp.getAbsoluteTransform().copy().invert();
    return inv.point(stagePt);
  };

  const isCellMode = isSelected && selectedRange !== null;
  const isTableObjectMode = isSelected && selectedRange === null;

  /** 未选中态或单元格操作态：在单元格上按下并拖动，直接框选多个单元格 */
  const startCellMarquee = (
    startRow: number,
    startCol: number,
    startClientX: number,
    startClientY: number,
    shiftKey: boolean,
    wasUnselected: boolean
  ) => {
    dragCleanupRef.current?.();
    let moved = false;
    let latestRange: TableCellRange = {
      startRow,
      startCol,
      endRow: startRow,
      endCol: startCol,
    };

    const onMove = (ev: MouseEvent) => {
      if (!moved && Math.hypot(ev.clientX - startClientX, ev.clientY - startClientY) > 4) {
        moved = true;
      }
      if (!moved) return;
      const local = clientToLocal(ev.clientX, ev.clientY);
      if (!local) return;
      const clampedX = Math.max(0, Math.min(totalW - 1, local.x));
      const clampedY = Math.max(0, Math.min(totalH - 1, local.y));
      const hit = hitTestTableCell(element, clampedX, clampedY);
      if (!hit) return;
      latestRange = {
        startRow,
        startCol,
        endRow: hit.row,
        endCol: hit.col,
      };
      setMarqueeRange(latestRange);
    };

    const cleanup = () => {
      window.removeEventListener('mousemove', onMove);
      window.removeEventListener('mouseup', onUp);
      if (dragCleanupRef.current === cleanup) dragCleanupRef.current = null;
    };

    const onUp = () => {
      cleanup();
      setMarqueeRange(null);
      if (moved) {
        onSelectRange(expandTableRangeForMerges(element, latestRange), false);
      } else if (wasUnselected) {
        // 未选中态单击表格 -> 进入「表格对象态」（再次拖拽即移动表格）
        onSelectTableOnly(shiftKey);
      } else if (shiftKey && selectedRange) {
        onSelectRange(
          expandTableRangeForMerges(element, {
            startRow: selectedRange.startRow,
            startCol: selectedRange.startCol,
            endRow: startRow,
            endCol: startCol,
          }),
          false
        );
      } else {
        onSelectRange(
          expandTableRangeForMerges(element, {
            startRow,
            startCol,
            endRow: startRow,
            endCol: startCol,
          }),
          false
        );
      }
    };

    dragCleanupRef.current = cleanup;
    window.addEventListener('mousemove', onMove);
    window.addEventListener('mouseup', onUp);
  };

  /** 顶部列头按下：单击选中整列，拖动左右平滑移动幽灵列并重排 */
  const startColHeaderInteraction = (fromCol: number, startClientX: number) => {
    dragCleanupRef.current?.();
    const originX = colOffsets[fromCol] ?? 0;
    const colW = effectiveColWidths[fromCol] ?? 180;
    const startLocal = clientToLocal(startClientX, 0);
    const grabOffsetX = startLocal ? startLocal.x - originX : colW / 2;

    let moved = false;
    let targetCol = fromCol;
    let targetGhostX = originX;
    let smoothGhostX = originX;
    let rafId: number | null = null;

    const tick = () => {
      const diff = targetGhostX - smoothGhostX;
      if (Math.abs(diff) > 0.4) {
        smoothGhostX += diff * 0.35;
        setColReorderState({ fromCol, targetCol, ghostX: smoothGhostX, colW });
        rafId = window.requestAnimationFrame(tick);
      } else {
        smoothGhostX = targetGhostX;
        setColReorderState({ fromCol, targetCol, ghostX: smoothGhostX, colW });
        rafId = null;
      }
    };

    const onMove = (ev: MouseEvent) => {
      if (!moved && Math.abs(ev.clientX - startClientX) > 4) {
        moved = true;
        setCursor('grabbing');
        onSelectRange(
          { startRow: 0, startCol: fromCol, endRow: rowCount - 1, endCol: fromCol },
          false
        );
      }
      if (!moved) return;
      const local = clientToLocal(ev.clientX, ev.clientY);
      if (!local) return;
      targetGhostX = Math.max(0, Math.min(totalW - colW, local.x - grabOffsetX));
      let nextTarget = colCount - 1;
      for (let c = 0; c < colCount; c += 1) {
        const midX = (colOffsets[c]! + colOffsets[c + 1]!) / 2;
        if (local.x < midX) {
          nextTarget = c;
          break;
        }
      }
      targetCol = nextTarget;
      if (rafId === null) {
        rafId = window.requestAnimationFrame(tick);
      }
    };

    const cleanup = () => {
      window.removeEventListener('mousemove', onMove);
      window.removeEventListener('mouseup', onUp);
      if (rafId !== null) window.cancelAnimationFrame(rafId);
      setCursor('');
      if (dragCleanupRef.current === cleanup) dragCleanupRef.current = null;
    };

    const onUp = () => {
      cleanup();
      setColReorderState(null);
      if (moved && targetCol !== fromCol) {
        onMoveCol(fromCol, targetCol);
      } else {
        onSelectRange(
          { startRow: 0, startCol: fromCol, endRow: rowCount - 1, endCol: fromCol },
          false
        );
      }
    };

    dragCleanupRef.current = cleanup;
    window.addEventListener('mousemove', onMove);
    window.addEventListener('mouseup', onUp);
  };

  /** 左侧行头按下：单击选中整行，拖动上下平滑移动幽灵行并重排 */
  const startRowHeaderInteraction = (fromRow: number, startClientY: number) => {
    dragCleanupRef.current?.();
    const originY = rowOffsets[fromRow] ?? 0;
    const rowH = effectiveRowHeights[fromRow] ?? 56;
    const startLocal = clientToLocal(0, startClientY);
    const grabOffsetY = startLocal ? startLocal.y - originY : rowH / 2;

    let moved = false;
    let targetRow = fromRow;
    let targetGhostY = originY;
    let smoothGhostY = originY;
    let rafId: number | null = null;

    const tick = () => {
      const diff = targetGhostY - smoothGhostY;
      if (Math.abs(diff) > 0.4) {
        smoothGhostY += diff * 0.35;
        setRowReorderState({ fromRow, targetRow, ghostY: smoothGhostY, rowH });
        rafId = window.requestAnimationFrame(tick);
      } else {
        smoothGhostY = targetGhostY;
        setRowReorderState({ fromRow, targetRow, ghostY: smoothGhostY, rowH });
        rafId = null;
      }
    };

    const onMove = (ev: MouseEvent) => {
      if (!moved && Math.abs(ev.clientY - startClientY) > 4) {
        moved = true;
        setCursor('grabbing');
        onSelectRange(
          { startRow: fromRow, startCol: 0, endRow: fromRow, endCol: colCount - 1 },
          false
        );
      }
      if (!moved) return;
      const local = clientToLocal(ev.clientX, ev.clientY);
      if (!local) return;
      targetGhostY = Math.max(0, Math.min(totalH - rowH, local.y - grabOffsetY));
      let nextTarget = rowCount - 1;
      for (let r = 0; r < rowCount; r += 1) {
        const midY = (rowOffsets[r]! + rowOffsets[r + 1]!) / 2;
        if (local.y < midY) {
          nextTarget = r;
          break;
        }
      }
      targetRow = nextTarget;
      if (rafId === null) {
        rafId = window.requestAnimationFrame(tick);
      }
    };

    const cleanup = () => {
      window.removeEventListener('mousemove', onMove);
      window.removeEventListener('mouseup', onUp);
      if (rafId !== null) window.cancelAnimationFrame(rafId);
      setCursor('');
      if (dragCleanupRef.current === cleanup) dragCleanupRef.current = null;
    };

    const onUp = () => {
      cleanup();
      setRowReorderState(null);
      if (moved && targetRow !== fromRow) {
        onMoveRow(fromRow, targetRow);
      } else {
        onSelectRange(
          { startRow: fromRow, startCol: 0, endRow: fromRow, endCol: colCount - 1 },
          false
        );
      }
    };

    dragCleanupRef.current = cleanup;
    window.addEventListener('mousemove', onMove);
    window.addEventListener('mouseup', onUp);
  };

  /** 拖动列分隔线实时调整列宽（带阻尼插值平滑跟手） */
  const startColResizeDrag = (colIndex: number) => {
    dragCleanupRef.current?.();
    const colStartX = colOffsets[colIndex] ?? 0;
    const origW = element.colWidths[colIndex] ?? 180;
    let targetW = origW;
    let smoothW = origW;
    let rafId: number | null = null;
    setCursor('col-resize');
    setLiveColResize({ colIndex, width: origW });

    const tick = () => {
      const diff = targetW - smoothW;
      if (Math.abs(diff) > 0.5) {
        smoothW += diff * 0.45;
        setLiveColResize({ colIndex, width: Math.round(smoothW) });
        rafId = window.requestAnimationFrame(tick);
      } else {
        smoothW = targetW;
        setLiveColResize({ colIndex, width: Math.round(smoothW) });
        rafId = null;
      }
    };

    const onMove = (ev: MouseEvent) => {
      const local = clientToLocal(ev.clientX, ev.clientY);
      if (!local) return;
      targetW = Math.max(MIN_TABLE_COL_WIDTH, Math.round(local.x - colStartX));
      if (rafId === null) {
        rafId = window.requestAnimationFrame(tick);
      }
    };

    const cleanup = () => {
      window.removeEventListener('mousemove', onMove);
      window.removeEventListener('mouseup', onUp);
      if (rafId !== null) window.cancelAnimationFrame(rafId);
      setCursor('');
      if (dragCleanupRef.current === cleanup) dragCleanupRef.current = null;
    };

    const onUp = () => {
      cleanup();
      setLiveColResize(null);
      if (targetW !== origW) {
        onResizeCol(colIndex, targetW);
      }
    };

    dragCleanupRef.current = cleanup;
    window.addEventListener('mousemove', onMove);
    window.addEventListener('mouseup', onUp);
  };

  /** 拖动行分隔线实时调整行高（带阻尼插值平滑跟手） */
  const startRowResizeDrag = (rowIndex: number) => {
    dragCleanupRef.current?.();
    const rowStartY = rowOffsets[rowIndex] ?? 0;
    const origH = element.rowHeights[rowIndex] ?? 56;
    let targetH = origH;
    let smoothH = origH;
    let rafId: number | null = null;
    setCursor('row-resize');
    setLiveRowResize({ rowIndex, height: origH });

    const tick = () => {
      const diff = targetH - smoothH;
      if (Math.abs(diff) > 0.5) {
        smoothH += diff * 0.45;
        setLiveRowResize({ rowIndex, height: Math.round(smoothH) });
        rafId = window.requestAnimationFrame(tick);
      } else {
        smoothH = targetH;
        setLiveRowResize({ rowIndex, height: Math.round(smoothH) });
        rafId = null;
      }
    };

    const onMove = (ev: MouseEvent) => {
      const local = clientToLocal(ev.clientX, ev.clientY);
      if (!local) return;
      targetH = Math.max(MIN_TABLE_ROW_HEIGHT, Math.round(local.y - rowStartY));
      if (rafId === null) {
        rafId = window.requestAnimationFrame(tick);
      }
    };

    const cleanup = () => {
      window.removeEventListener('mousemove', onMove);
      window.removeEventListener('mouseup', onUp);
      if (rafId !== null) window.cancelAnimationFrame(rafId);
      setCursor('');
      if (dragCleanupRef.current === cleanup) dragCleanupRef.current = null;
    };

    const onUp = () => {
      cleanup();
      setLiveRowResize(null);
      if (targetH !== origH) {
        onResizeRow(rowIndex, targetH);
      }
    };

    dragCleanupRef.current = cleanup;
    window.addEventListener('mousemove', onMove);
    window.addEventListener('mouseup', onUp);
  };

  const isWholeColSelected = (c: number) =>
    Boolean(
      activeRange &&
        activeRange.startRow === 0 &&
        activeRange.endRow === rowCount - 1 &&
        c >= activeRange.startCol &&
        c <= activeRange.endCol
    );

  const isWholeRowSelected = (r: number) =>
    Boolean(
      activeRange &&
        activeRange.startCol === 0 &&
        activeRange.endCol === colCount - 1 &&
        r >= activeRange.startRow &&
        r <= activeRange.endRow
    );

  return (
    <Group
      ref={groupRef}
      onMouseEnter={() => setIsTableHovered(true)}
      onMouseLeave={() => {
        if (!isInteracting) {
          setIsTableHovered(false);
          setHoveredCell(null);
          setHoveredColHeader(null);
          setHoveredRowHeader(null);
          setHoveredInsertCol(null);
          setHoveredInsertRow(null);
          setHoveredResizeCol(null);
          setHoveredResizeRow(null);
          setCursor('');
        }
      }}
    >
      {/* 透明悬停感应热区：无缝桥接表格主体、顶部列头、左侧行头、插入点与拖拽把手 */}
      {showChrome && (
        <Rect
          x={-26}
          y={-30}
          width={totalW + 40}
          height={totalH + 42}
          fill="transparent"
        />
      )}

      {/* 顶部列头操作条与左侧行头操作条（选中或悬停时显示） */}
      {showChrome && (
        <>
          {/* 顶部按列切分的列头交互条（选中时主色蓝 + 白色6点图标，拖动平滑移动整列） */}
          {effectiveColWidths.map((colW, cIdx) => {
            const cx = colOffsets[cIdx]!;
            const isActive = isWholeColSelected(cIdx) || colReorderState?.fromCol === cIdx;
            const isHovered = hoveredColHeader === cIdx;
            const cornerRadius: number[] = [
              cIdx === 0 ? 4 : 0,
              cIdx === colCount - 1 ? 4 : 0,
              0,
              0,
            ];
            return (
              <Group key={`col-hdr-${cIdx}`} x={cx} y={-13}>
                <Rect
                  x={0}
                  y={0}
                  width={colW}
                  height={13}
                  fill={
                    isActive
                      ? selectionColor
                      : isHovered
                        ? headerBarHoverFill
                        : headerBarFill
                  }
                  stroke={isActive ? selectionColor : gridStroke}
                  strokeWidth={0.5}
                  cornerRadius={cornerRadius}
                  onMouseEnter={(e) => {
                    e.cancelBubble = true;
                    setHoveredColHeader(cIdx);
                    setCursor('grab');
                  }}
                  onMouseLeave={(e) => {
                    e.cancelBubble = true;
                    setHoveredColHeader((prev) => (prev === cIdx ? null : prev));
                    if (!colReorderState) setCursor('');
                  }}
                  onMouseDown={(e) => {
                    if (e.evt.button !== 0) return;
                    e.cancelBubble = true;
                    startColHeaderInteraction(cIdx, e.evt.clientX);
                  }}
                  onClick={(e) => {
                    e.cancelBubble = true;
                  }}
                />
                {/* 选中或悬停列头时显示居中 6 点抓手（对齐参考图） */}
                {(isActive || isHovered) && (
                  <Group x={colW / 2 - 6} y={3.5} listening={false}>
                    {[0, 1].map((r) =>
                      [0, 1, 2].map((c) => (
                        <Rect
                          key={`ch-dot-${r}-${c}`}
                          x={c * 4.5}
                          y={r * 4}
                          width={2.2}
                          height={2.2}
                          cornerRadius={0.6}
                          fill={isActive ? '#FFFFFF' : gripFill}
                        />
                      ))
                    )}
                  </Group>
                )}
              </Group>
            );
          })}

          {/* 左侧按行切分的行头交互条（选中时主色蓝 + 白色6点图标，拖动平滑移动整行） */}
          {effectiveRowHeights.map((rowH, rIdx) => {
            const ry = rowOffsets[rIdx]!;
            const isActive = isWholeRowSelected(rIdx) || rowReorderState?.fromRow === rIdx;
            const isHovered = hoveredRowHeader === rIdx;
            const cornerRadius: number[] = [
              rIdx === 0 ? 4 : 0,
              0,
              0,
              rIdx === rowCount - 1 ? 4 : 0,
            ];
            return (
              <Group key={`row-hdr-${rIdx}`} x={-13} y={ry}>
                <Rect
                  x={0}
                  y={0}
                  width={13}
                  height={rowH}
                  fill={
                    isActive
                      ? selectionColor
                      : isHovered
                        ? headerBarHoverFill
                        : headerBarFill
                  }
                  stroke={isActive ? selectionColor : gridStroke}
                  strokeWidth={0.5}
                  cornerRadius={cornerRadius}
                  onMouseEnter={(e) => {
                    e.cancelBubble = true;
                    setHoveredRowHeader(rIdx);
                    setCursor('grab');
                  }}
                  onMouseLeave={(e) => {
                    e.cancelBubble = true;
                    setHoveredRowHeader((prev) => (prev === rIdx ? null : prev));
                    if (!rowReorderState) setCursor('');
                  }}
                  onMouseDown={(e) => {
                    if (e.evt.button !== 0) return;
                    e.cancelBubble = true;
                    startRowHeaderInteraction(rIdx, e.evt.clientY);
                  }}
                  onClick={(e) => {
                    e.cancelBubble = true;
                  }}
                />
                {(isActive || isHovered) && (
                  <Group x={3.5} y={rowH / 2 - 6} listening={false}>
                    {[0, 1, 2].map((r) =>
                      [0, 1].map((c) => (
                        <Rect
                          key={`rh-dot-${r}-${c}`}
                          x={c * 4}
                          y={r * 4.5}
                          width={2.2}
                          height={2.2}
                          cornerRadius={0.6}
                          fill={isActive ? '#FFFFFF' : gripFill}
                        />
                      ))
                    )}
                  </Group>
                )}
              </Group>
            );
          })}

          {/* 顶部列分隔插入点（悬停放大成 + 按钮，点击在该位置插入一列） */}
          {colOffsets.slice(1).map((cx, idx) => {
            const insertIdx = idx + 1;
            const isHovered = hoveredInsertCol === insertIdx;
            return (
              <Group
                key={`col-ins-${insertIdx}`}
                x={cx}
                y={-21}
                onMouseEnter={(e) => {
                  e.cancelBubble = true;
                  setHoveredInsertCol(insertIdx);
                  setCursor('pointer');
                }}
                onMouseLeave={(e) => {
                  e.cancelBubble = true;
                  setHoveredInsertCol(null);
                  setCursor('');
                }}
                onMouseDown={(e) => {
                  e.cancelBubble = true;
                }}
                onClick={(e) => {
                  e.cancelBubble = true;
                  onInsertCol(insertIdx);
                }}
              >
                <Circle radius={9} fill="transparent" />
                <Circle
                  radius={isHovered ? 7.5 : 2}
                  fill={isHovered ? selectionColor : dotFill}
                  listening={false}
                />
                {isHovered && (
                  <KonvaText
                    x={-6}
                    y={-6.5}
                    width={12}
                    height={13}
                    text="+"
                    fontSize={12}
                    fontStyle="bold"
                    fontFamily={fontFamily}
                    fill="#FFFFFF"
                    align="center"
                    verticalAlign="middle"
                    listening={false}
                  />
                )}
              </Group>
            );
          })}

          {/* 左侧行分隔插入点（悬停放大成 + 按钮，点击在该位置插入一行） */}
          {rowOffsets.map((ry, idx) => {
            const isHovered = hoveredInsertRow === idx;
            return (
              <Group
                key={`row-ins-${idx}`}
                x={-21}
                y={ry}
                onMouseEnter={(e) => {
                  e.cancelBubble = true;
                  setHoveredInsertRow(idx);
                  setCursor('pointer');
                }}
                onMouseLeave={(e) => {
                  e.cancelBubble = true;
                  setHoveredInsertRow(null);
                  setCursor('');
                }}
                onMouseDown={(e) => {
                  e.cancelBubble = true;
                }}
                onClick={(e) => {
                  e.cancelBubble = true;
                  onInsertRow(idx);
                }}
              >
                <Circle radius={9} fill="transparent" />
                <Circle
                  radius={isHovered ? 7.5 : 2}
                  fill={isHovered ? selectionColor : dotFill}
                  listening={false}
                />
                {isHovered && (
                  <KonvaText
                    x={-6}
                    y={-6.5}
                    width={12}
                    height={13}
                    text="+"
                    fontSize={12}
                    fontStyle="bold"
                    fontFamily={fontFamily}
                    fill="#FFFFFF"
                    align="center"
                    verticalAlign="middle"
                    listening={false}
                  />
                )}
              </Group>
            );
          })}
        </>
      )}

      {/* 表格单元格主体容器（Transformer 精准绑定此节点，确保蓝线与角点紧贴单元格最外边线） */}
      <Group
        id={`table-body-${element.id}`}
        x={0}
        y={0}
        width={totalW}
        height={totalH}
        onTransformEnd={onBodyTransformEnd}
      >
      {/* 表格底板 */}
      <Rect
        x={0}
        y={0}
        width={totalW}
        height={totalH}
        fill={baseBg}
        stroke={hasGridBorder ? gridStroke : 'transparent'}
        strokeWidth={hasGridBorder ? gridStrokeWidth : 0}
        dash={hasGridBorder ? gridDash : undefined}
      />

      {/* 逐单元格渲染背景、富文本、占位提示与点击/框选热区（支持 rowSpan / colSpan 合并大格） */}
      {element.cells.map((rowCells, rIdx) => {
        const cellY = rowOffsets[rIdx] ?? 0;
        return rowCells.map((cell, cIdx) => {
          if (cell.mergedInto) return null;
          const cellX = colOffsets[cIdx] ?? 0;
          const rSpan = Math.max(1, Math.min(rowCount - rIdx, cell.rowSpan ?? 1));
          const cSpan = Math.max(1, Math.min(colCount - cIdx, cell.colSpan ?? 1));
          const cellW = (colOffsets[cIdx + cSpan] ?? totalW) - cellX;
          const cellH = (rowOffsets[rIdx + rSpan] ?? totalH) - cellY;
          const isSingleSelectedCell =
            Boolean(activeRange) &&
            activeRange!.startRow === rIdx &&
            activeRange!.startCol === cIdx &&
            activeRange!.endRow === rIdx + rSpan - 1 &&
            activeRange!.endCol === cIdx + cSpan - 1;
          const isCellEditing = editingCell?.row === rIdx && editingCell?.col === cIdx;
          const isCellHovered = hoveredCell?.row === rIdx && hoveredCell?.col === cIdx;
          const isInSelectedWholeCol = isWholeColSelected(cIdx);
          const isInSelectedWholeRow = isWholeRowSelected(rIdx);
          const cellFontSize = cell.fontSize ?? element.fontSize;
          const rawColor = cell.color ?? element.color;
          const isQuote = cell.blockType === 'quote';
          const quoteIndent = isQuote ? 10 : 0;
          const textColor =
            cell.linkUrl && isAdaptiveDefaultColor(rawColor)
              ? isDark
                ? '#60A5FA'
                : '#3B63D1'
              : resolveAdaptiveBoardColor(rawColor, isDark);
          const padX = 10;
          const padY = 8;

          return (
            <Group
              key={`cell-${rIdx}-${cIdx}`}
              x={cellX}
              y={cellY}
              onMouseEnter={(e) => {
                setHoveredCell({ row: rIdx, col: cIdx });
                if (cell.linkUrl && (e.evt.ctrlKey || e.evt.metaKey)) {
                  setCursor('pointer');
                }
              }}
              onMouseDown={(e) => {
                if (e.evt.button !== 0 || readOnly) return;
                // 未选中态 或 单元格操作态：按下拖拽 = 框选多单元格；表格对象态则交由外层 Group 直接拖动整个表格
                if (!isTableObjectMode) {
                  e.cancelBubble = true;
                  startCellMarquee(
                    rIdx,
                    cIdx,
                    e.evt.clientX,
                    e.evt.clientY,
                    e.evt.shiftKey,
                    !isSelected
                  );
                }
              }}
              onClick={(e) => {
                if (e.evt.button !== 0) return;
                e.cancelBubble = true;
                if (cell.linkUrl && (e.evt.ctrlKey || e.evt.metaKey)) {
                  openBoardLinkUrl(cell.linkUrl);
                  return;
                }
                // 表格对象态下第 2 次单击某格 -> 钻入单元格操作态
                if (isTableObjectMode) {
                  onSelectRange(
                    expandTableRangeForMerges(element, {
                      startRow: rIdx,
                      startCol: cIdx,
                      endRow: rIdx,
                      endCol: cIdx,
                    }),
                    false
                  );
                }
              }}
              onDblClick={(e) => {
                e.cancelBubble = true;
                if (!readOnly) onEditCell(rIdx, cIdx);
              }}
            >
              <Rect
                x={0}
                y={0}
                width={cellW}
                height={cellH}
                fill={cell.fill ?? 'transparent'}
                stroke={
                  isInSelectedWholeCol || isInSelectedWholeRow ? selectionColor : 'transparent'
                }
                strokeWidth={isInSelectedWholeCol || isInSelectedWholeRow ? 0.8 : 0}
              />

              {isQuote && (
                <Rect
                  x={padX}
                  y={padY}
                  width={2.5}
                  height={Math.max(12, cellH - padY * 2)}
                  fill={isDark ? '#64748B' : '#8E96A4'}
                  cornerRadius={1.25}
                  listening={false}
                />
              )}

              {!isCellEditing && cell.text.length > 0 && (
                <KonvaShape
                  listening={false}
                  sceneFunc={(ctx) => {
                    const nativeCtx = ctx._context;
                    const clipPad = 1;
                    nativeCtx.save();
                    nativeCtx.beginPath();
                    nativeCtx.rect(
                      clipPad,
                      clipPad,
                      Math.max(0, cellW - clipPad * 2),
                      Math.max(0, cellH - clipPad * 2)
                    );
                    nativeCtx.clip();
                    drawRichTextOnCanvas(nativeCtx, {
                      text: cell.text,
                      x: padX + quoteIndent,
                      y: padY,
                      width: Math.max(12, cellW - padX * 2 - quoteIndent),
                      height: Math.max(12, cellH - padY * 2),
                      fontSize: cellFontSize,
                      lineHeight: cellFontSize * 1.4,
                      fontFamily,
                      color: textColor,
                      align: cell.align ?? 'center',
                      verticalAlign: 'middle',
                      baseStyle: {
                        bold: cell.fontWeight === 'bold',
                        italic: Boolean(cell.italic),
                        underline: Boolean(cell.underline),
                        strikethrough: Boolean(cell.strikethrough),
                      },
                      inlineStyles: cell.inlineStyles,
                      backgroundColor: cell.backgroundColor,
                    });
                    nativeCtx.restore();
                  }}
                />
              )}

              {/* 单选空单元格时的占位提示 */}
              {!isCellEditing && cell.text.length === 0 && isSingleSelectedCell && (
                <KonvaText
                  x={padX + quoteIndent}
                  y={0}
                  width={Math.max(12, cellW - padX * 2 - quoteIndent)}
                  height={cellH}
                  text={t('placeholders.enterText')}
                  fontSize={cellFontSize}
                  fontFamily={fontFamily}
                  fill={placeholderFill}
                  align={cell.align ?? 'center'}
                  verticalAlign="middle"
                  listening={false}
                />
              )}

              {/* 悬停淡蓝边框（仅在单元格操作态或未选中态提示） */}
              {isCellHovered &&
                !isSingleSelectedCell &&
                !readOnly &&
                !isInteracting &&
                (isCellMode || !isSelected) && (
                <Rect
                  x={0.75}
                  y={0.75}
                  width={Math.max(2, cellW - 1.5)}
                  height={Math.max(2, cellH - 1.5)}
                  fill="transparent"
                  stroke={isDark ? 'rgba(96, 165, 250, 0.5)' : 'rgba(59, 130, 246, 0.45)'}
                  strokeWidth={1}
                  listening={false}
                />
              )}
            </Group>
          );
        });
      })}

      {/* 统一单次绘制所有内部网格线（避免相邻单元格双向重绘导致虚线/点线互相填满变成实线） */}
      {hasGridBorder && (
        <KonvaShape
          listening={false}
          sceneFunc={(ctx) => {
            const nativeCtx = ctx._context;
            nativeCtx.save();
            nativeCtx.strokeStyle = gridStroke;
            nativeCtx.lineWidth = Math.max(0.75, gridStrokeWidth);
            nativeCtx.setLineDash(gridDash && gridDash.length > 0 ? gridDash : []);

            // 内部水平格线（跳过同一合并单元格内部）
            for (let r = 1; r < rowCount; r += 1) {
              const y = rowOffsets[r]!;
              let segStartX: number | null = null;
              for (let c = 0; c < colCount; c += 1) {
                const topM = resolveTableMasterCell(element, r - 1, c);
                const botM = resolveTableMasterCell(element, r, c);
                const sameMerge = topM.row === botM.row && topM.col === botM.col;
                if (!sameMerge) {
                  if (segStartX === null) segStartX = colOffsets[c]!;
                } else if (segStartX !== null) {
                  nativeCtx.beginPath();
                  nativeCtx.moveTo(segStartX, y);
                  nativeCtx.lineTo(colOffsets[c]!, y);
                  nativeCtx.stroke();
                  segStartX = null;
                }
              }
              if (segStartX !== null) {
                nativeCtx.beginPath();
                nativeCtx.moveTo(segStartX, y);
                nativeCtx.lineTo(totalW, y);
                nativeCtx.stroke();
              }
            }

            // 内部垂直格线（跳过同一合并单元格内部）
            for (let c = 1; c < colCount; c += 1) {
              const x = colOffsets[c]!;
              let segStartY: number | null = null;
              for (let r = 0; r < rowCount; r += 1) {
                const leftM = resolveTableMasterCell(element, r, c - 1);
                const rightM = resolveTableMasterCell(element, r, c);
                const sameMerge = leftM.row === rightM.row && leftM.col === rightM.col;
                if (!sameMerge) {
                  if (segStartY === null) segStartY = rowOffsets[r]!;
                } else if (segStartY !== null) {
                  nativeCtx.beginPath();
                  nativeCtx.moveTo(x, segStartY);
                  nativeCtx.lineTo(x, rowOffsets[r]!);
                  nativeCtx.stroke();
                  segStartY = null;
                }
              }
              if (segStartY !== null) {
                nativeCtx.beginPath();
                nativeCtx.moveTo(x, segStartY);
                nativeCtx.lineTo(x, totalH);
                nativeCtx.stroke();
              }
            }

            nativeCtx.restore();
          }}
        />
      )}

      {/* 统一选区高亮框（支持单格 / 多格框选 / 整行 / 整列） */}
      {activeRange && (() => {
        const rx = colOffsets[activeRange.startCol] ?? 0;
        const ry = rowOffsets[activeRange.startRow] ?? 0;
        const rw = (colOffsets[activeRange.endCol + 1] ?? totalW) - rx;
        const rh = (rowOffsets[activeRange.endRow + 1] ?? totalH) - ry;
        const isMultiCell =
          activeRange.endRow > activeRange.startRow || activeRange.endCol > activeRange.startCol;
        const isWholeColOrRow =
          (activeRange.startRow === 0 && activeRange.endRow === rowCount - 1) ||
          (activeRange.startCol === 0 && activeRange.endCol === colCount - 1);
        return (
          <Rect
            x={rx + 0.75}
            y={ry + 0.75}
            width={Math.max(2, rw - 1.5)}
            height={Math.max(2, rh - 1.5)}
            fill={
              isMultiCell && !isWholeColOrRow
                ? isDark
                  ? 'rgba(96, 165, 250, 0.14)'
                  : 'rgba(59, 130, 246, 0.08)'
                : 'transparent'
            }
            stroke={selectionColor}
            strokeWidth={1.25}
            listening={false}
          />
        );
      })()}
      </Group>

      {/* 拖拽列头重排时的半透明幽灵影子 + 粗蓝色目标插入竖线（对齐参考图第 2 帧） */}
      {colReorderState && (() => {
        const { fromCol, targetCol, ghostX, colW } = colReorderState;
        const lineX =
          targetCol > fromCol
            ? (colOffsets[targetCol + 1] ?? totalW)
            : (colOffsets[targetCol] ?? 0);
        return (
          <>
            <Rect
              x={ghostX}
              y={0}
              width={colW}
              height={totalH}
              fill={ghostFill}
              listening={false}
            />
            <Line
              points={[lineX, -13, lineX, totalH]}
              stroke={selectionColor}
              strokeWidth={2.5}
              lineCap="round"
              listening={false}
            />
          </>
        );
      })()}

      {/* 拖拽行头重排时的半透明幽灵影子 + 粗蓝色目标插入横线 */}
      {rowReorderState && (() => {
        const { fromRow, targetRow, ghostY, rowH } = rowReorderState;
        const lineY =
          targetRow > fromRow
            ? (rowOffsets[targetRow + 1] ?? totalH)
            : (rowOffsets[targetRow] ?? 0);
        return (
          <>
            <Rect
              x={0}
              y={ghostY}
              width={totalW}
              height={rowH}
              fill={ghostFill}
              listening={false}
            />
            <Line
              points={[-13, lineY, totalW, lineY]}
              stroke={selectionColor}
              strokeWidth={2.5}
              lineCap="round"
              listening={false}
            />
          </>
        );
      })()}

      {/* 内部列分隔线拖拽手柄（60fps 实时调整列宽 + 高亮引导线） */}
      {showChrome &&
        colOffsets.slice(1).map((cx, idx) => {
          const colIdx = idx;
          const isActiveLine =
            liveColResize?.colIndex === colIdx || hoveredResizeCol === colIdx;
          return (
            <Group key={`col-resize-${colIdx}`}>
              {isActiveLine && (
                <Line
                  points={[cx, 0, cx, totalH]}
                  stroke={selectionColor}
                  strokeWidth={1.5}
                  listening={false}
                />
              )}
              <Line
                points={[cx, 0, cx, totalH]}
                stroke="transparent"
                strokeWidth={8}
                onMouseEnter={(e) => {
                  e.cancelBubble = true;
                  setHoveredResizeCol(colIdx);
                  setCursor('col-resize');
                }}
                onMouseLeave={(e) => {
                  e.cancelBubble = true;
                  setHoveredResizeCol((prev) => (prev === colIdx ? null : prev));
                  if (!liveColResize) setCursor('');
                }}
                onMouseDown={(e) => {
                  if (e.evt.button !== 0) return;
                  e.cancelBubble = true;
                  startColResizeDrag(colIdx);
                }}
              />
            </Group>
          );
        })}

      {/* 内部行分隔线拖拽手柄（60fps 实时调整行高 + 高亮引导线） */}
      {showChrome &&
        rowOffsets.slice(1).map((ry, idx) => {
          const rowIdx = idx;
          const isActiveLine =
            liveRowResize?.rowIndex === rowIdx || hoveredResizeRow === rowIdx;
          return (
            <Group key={`row-resize-${rowIdx}`}>
              {isActiveLine && (
                <Line
                  points={[0, ry, totalW, ry]}
                  stroke={selectionColor}
                  strokeWidth={1.5}
                  listening={false}
                />
              )}
              <Line
                points={[0, ry, totalW, ry]}
                stroke="transparent"
                strokeWidth={8}
                onMouseEnter={(e) => {
                  e.cancelBubble = true;
                  setHoveredResizeRow(rowIdx);
                  setCursor('row-resize');
                }}
                onMouseLeave={(e) => {
                  e.cancelBubble = true;
                  setHoveredResizeRow((prev) => (prev === rowIdx ? null : prev));
                  if (!liveRowResize) setCursor('');
                }}
                onMouseDown={(e) => {
                  if (e.evt.button !== 0) return;
                  e.cancelBubble = true;
                  startRowResizeDrag(rowIdx);
                }}
              />
            </Group>
          );
        })}
    </Group>
  );
});
BoardTableNode.displayName = 'BoardTableNode';
