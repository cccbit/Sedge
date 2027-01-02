import React, { useMemo, useRef, useState } from 'react';
import { CornerDownLeft } from 'lucide-react';
import { useTranslation } from '@sedge/i18n';
import { isComposingEvent } from '@sedge/ui';

export const TABLE_GRID_PREVIEW_ROWS = 10;
export const TABLE_GRID_PREVIEW_COLS = 10;
export const TABLE_PICKER_MIN_ROWS = 1;
export const TABLE_PICKER_MAX_ROWS = 20;
export const TABLE_PICKER_MIN_COLS = 1;
export const TABLE_PICKER_MAX_COLS = 20;

const CELL_SIZE = 20;

export interface TableGridPickerProps {
  readonly defaultRows?: number;
  readonly defaultCols?: number;
  readonly onSelect: (rows: number, cols: number) => void;
  readonly className?: string;
}

function parseClampedDimension(raw: string, min: number, max: number): number | null {
  const trimmed = raw.trim();
  if (!trimmed) return null;
  const parsed = Number.parseInt(trimmed, 10);
  if (!Number.isFinite(parsed)) return null;
  return Math.max(min, Math.min(max, parsed));
}

/**
 * 白板主工具坞「插入表格」二级面板：
 * 支持 10×10 网格快速悬停框选与点击创建，底部支持手动输入 1-20 行列并回车/点击确认插入。
 */
export const TableGridPicker: React.FC<TableGridPickerProps> = ({
  defaultRows = 3,
  defaultCols = 3,
  onSelect,
  className = '',
}) => {
  const { t } = useTranslation('board');
  const [hoverSize, setHoverSize] = useState<{ rows: number; cols: number } | null>(null);
  const [rowInput, setRowInput] = useState('');
  const [colInput, setColInput] = useState('');
  const rowInputRef = useRef<HTMLInputElement | null>(null);
  const colInputRef = useRef<HTMLInputElement | null>(null);

  const parsedRows = parseClampedDimension(rowInput, TABLE_PICKER_MIN_ROWS, TABLE_PICKER_MAX_ROWS);
  const parsedCols = parseClampedDimension(colInput, TABLE_PICKER_MIN_COLS, TABLE_PICKER_MAX_COLS);

  const hasCustomInput = rowInput.trim().length > 0 || colInput.trim().length > 0;
  const customRows = parsedRows ?? defaultRows;
  const customCols = parsedCols ?? defaultCols;

  // 优先展示鼠标悬停尺寸；未悬停时若已输入自定义行列则预览自定义尺寸
  const activeSize = hoverSize ?? (hasCustomInput ? { rows: customRows, cols: customCols } : null);
  const highlightRows = activeSize
    ? Math.min(TABLE_GRID_PREVIEW_ROWS, activeSize.rows)
    : 0;
  const highlightCols = activeSize
    ? Math.min(TABLE_GRID_PREVIEW_COLS, activeSize.cols)
    : 0;

  const gridCells = useMemo(() => {
    const list: Array<{ row: number; col: number }> = [];
    for (let r = 1; r <= TABLE_GRID_PREVIEW_ROWS; r += 1) {
      for (let c = 1; c <= TABLE_GRID_PREVIEW_COLS; c += 1) {
        list.push({ row: r, col: c });
      }
    }
    return list;
  }, []);

  const gridWidth = TABLE_GRID_PREVIEW_COLS * CELL_SIZE;
  const gridHeight = TABLE_GRID_PREVIEW_ROWS * CELL_SIZE;

  const commitCustomSize = () => {
    if (!hasCustomInput) return;
    onSelect(customRows, customCols);
  };

  const handleInputKeyDown = (e: React.KeyboardEvent<HTMLInputElement>) => {
    if (isComposingEvent(e)) return;
    e.stopPropagation();
    if (e.key === 'Enter') {
      e.preventDefault();
      if (hasCustomInput) {
        commitCustomSize();
      } else {
        onSelect(defaultRows, defaultCols);
      }
    }
  };

  const sanitizeNumericInput = (value: string) => value.replace(/[^\d]/g, '').slice(0, 2);

  return (
    <div
      className={`w-[228px] rounded-xl border border-[var(--border-default)] bg-[var(--bg-elevated)] p-3 font-[family-name:var(--font-ui)] text-[var(--fg-primary)] shadow-[var(--shadow-lg)] ${className}`}
      onMouseDown={(e) => e.stopPropagation()}
      onClick={(e) => e.stopPropagation()}
    >
      {/* 标题与实时行列尺寸显示 */}
      <div className="mb-2.5 flex items-center justify-between gap-2 min-w-0">
        <span className="truncate text-[length:var(--text-sm)] font-medium text-[var(--fg-primary)]">
          {t('tablePicker.title')}
        </span>
        <span
          className={`shrink-0 whitespace-nowrap text-[length:var(--text-sm)] font-medium tabular-nums transition-colors ${
            activeSize ? 'text-[var(--selection-accent)]' : 'text-[var(--fg-muted)]'
          }`}
        >
          {activeSize ? `${activeSize.rows} × ${activeSize.cols}` : `${defaultRows} × ${defaultCols}`}
        </span>
      </div>

      {/* 10 × 10 网格快速框选区（双层叠加：底层交互格 + 顶层高亮框线） */}
      <div
        className="relative mx-auto select-none border-t border-l border-[var(--border-default)]"
        style={{ width: gridWidth + 1, height: gridHeight + 1 }}
        onMouseLeave={() => setHoverSize(null)}
        role="grid"
        aria-label={t('tablePicker.gridAria')}
      >
        <div
          className="grid"
          style={{
            gridTemplateColumns: `repeat(${TABLE_GRID_PREVIEW_COLS}, ${CELL_SIZE}px)`,
            gridTemplateRows: `repeat(${TABLE_GRID_PREVIEW_ROWS}, ${CELL_SIZE}px)`,
          }}
        >
          {gridCells.map(({ row, col }) => (
            <button
              key={`${row}-${col}`}
              type="button"
              role="gridcell"
              aria-label={t('tablePicker.insertCellAria', { rows: row, cols: col })}
              title={`${row} × ${col}`}
              onMouseEnter={() => setHoverSize({ rows: row, cols: col })}
              onFocus={() => setHoverSize({ rows: row, cols: col })}
              onClick={() => onSelect(row, col)}
              className="m-0 border-r border-b border-[var(--border-default)] bg-transparent p-0 outline-none focus-visible:bg-[var(--selection-accent-soft)] cursor-pointer"
              style={{ width: CELL_SIZE, height: CELL_SIZE }}
            />
          ))}
        </div>

        {/* 高亮框选覆盖层：干净统一的选框线与内部网格线，无边框粗细重叠 */}
        {highlightRows > 0 && highlightCols > 0 && (
          <div
            aria-hidden="true"
            className="pointer-events-none absolute -top-px -left-px border-t border-l border-[var(--selection-accent)] bg-[var(--selection-accent-soft)]"
            style={{
              width: highlightCols * CELL_SIZE + 1,
              height: highlightRows * CELL_SIZE + 1,
              backgroundImage:
                'linear-gradient(to right, var(--selection-accent) 1px, transparent 1px), linear-gradient(to bottom, var(--selection-accent) 1px, transparent 1px)',
              backgroundSize: `${CELL_SIZE}px ${CELL_SIZE}px`,
              backgroundPosition: '-1px -1px',
              borderRight: '1px solid var(--selection-accent)',
              borderBottom: '1px solid var(--selection-accent)',
            }}
          />
        )}
      </div>

      {/* 底部手动输入行列 */}
      <div className="mt-3 flex items-center gap-1.5">
        <label className="flex flex-1 items-center gap-1.5 min-w-0">
          <span className="shrink-0 whitespace-nowrap text-[length:var(--text-xs)] text-[var(--fg-secondary)]">
            {t('tablePicker.rows')}
          </span>
          <input
            ref={rowInputRef}
            type="text"
            inputMode="numeric"
            aria-label={t('tablePicker.rowsAria')}
            placeholder={`${TABLE_PICKER_MIN_ROWS}-${TABLE_PICKER_MAX_ROWS}`}
            value={rowInput}
            onChange={(e) => setRowInput(sanitizeNumericInput(e.target.value))}
            onKeyDown={handleInputKeyDown}
            className="h-7 w-full min-w-0 rounded-md border border-transparent bg-[var(--bg-muted)] px-2 text-[length:var(--text-xs)] tabular-nums text-[var(--fg-primary)] placeholder:text-[var(--fg-muted)] outline-none transition-colors focus:border-[var(--selection-accent)] focus:bg-[var(--bg-surface)]"
          />
        </label>
        <label className="flex flex-1 items-center gap-1.5 min-w-0">
          <span className="shrink-0 whitespace-nowrap text-[length:var(--text-xs)] text-[var(--fg-secondary)]">
            {t('tablePicker.cols')}
          </span>
          <input
            ref={colInputRef}
            type="text"
            inputMode="numeric"
            aria-label={t('tablePicker.colsAria')}
            placeholder={`${TABLE_PICKER_MIN_ROWS}-${TABLE_PICKER_MAX_COLS}`}
            value={colInput}
            onChange={(e) => setColInput(sanitizeNumericInput(e.target.value))}
            onKeyDown={handleInputKeyDown}
            className="h-7 w-full min-w-0 rounded-md border border-transparent bg-[var(--bg-muted)] px-2 text-[length:var(--text-xs)] tabular-nums text-[var(--fg-primary)] placeholder:text-[var(--fg-muted)] outline-none transition-colors focus:border-[var(--selection-accent)] focus:bg-[var(--bg-surface)]"
          />
        </label>
        {hasCustomInput && (
          <button
            type="button"
            title={t('tablePicker.insertTitle', { rows: customRows, cols: customCols })}
            aria-label={t('tablePicker.insertAria', { rows: customRows, cols: customCols })}
            onClick={commitCustomSize}
            className="flex h-7 w-7 shrink-0 items-center justify-center rounded-md bg-[var(--selection-accent)] text-white transition-opacity hover:opacity-90 cursor-pointer"
          >
            <CornerDownLeft className="h-3.5 w-3.5" strokeWidth={2} />
          </button>
        )}
      </div>
    </div>
  );
};
