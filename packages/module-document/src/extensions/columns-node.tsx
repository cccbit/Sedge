import React, { useCallback, useEffect, useRef, useState } from 'react';
import { useTranslation } from '@sedge/i18n';
import { Node, mergeAttributes } from '@tiptap/core';
import {
  NodeViewContent,
  NodeViewWrapper,
  ReactNodeViewRenderer,
  type NodeViewProps,
} from '@tiptap/react';
import { AlignJustify, Minus, Plus, Trash2 } from 'lucide-react';

export const MIN_COLUMNS = 2;
export const MAX_COLUMNS = 5;
const MIN_COLUMN_PERCENT = 12;

export function createColumnsContent(count: number) {
  const clamped = Math.max(MIN_COLUMNS, Math.min(MAX_COLUMNS, Math.round(count)));
  return {
    type: 'columns',
    content: Array.from({ length: clamped }, () => ({
      type: 'column',
      attrs: { widthPercent: null },
      content: [{ type: 'paragraph' }],
    })),
  };
}

export interface ColumnPickerPopoverProps {
  readonly onSelect: (columnCount: number) => void;
  readonly className?: string;
}

/**
 * 飞书风格 5 栏选择器（悬停高亮前 N 栏，点击插入 2～5 栏）
 */
export function ColumnPickerPopover({ onSelect, className = '' }: ColumnPickerPopoverProps) {
  const { t } = useTranslation('document');
  const [hovered, setHovered] = useState<number>(2);
  const displayCount = Math.max(MIN_COLUMNS, Math.min(MAX_COLUMNS, hovered));

  return (
    <div
      onMouseDown={(e) => {
        e.preventDefault();
        e.stopPropagation();
      }}
      onClick={(e) => e.stopPropagation()}
      className={`w-[184px] rounded-xl border border-[var(--border-default)] bg-[var(--bg-elevated)] p-2.5 shadow-xl ${className}`}
    >
      <div className="mb-2 flex items-center justify-between gap-2 text-[12px] text-[var(--fg-secondary)]">
        <span className="truncate">{t('columns.selectCount')}</span>
        <span className="shrink-0 font-medium text-[var(--fg-primary)]">
          {t('columns.countUnit', { count: displayCount })}
        </span>
      </div>
      <div
        className="flex items-stretch justify-between gap-1.5 rounded-lg border border-[var(--border-subtle)] bg-[var(--bg-surface)] p-2"
        onMouseLeave={() => setHovered(2)}
      >
        {[1, 2, 3, 4, 5].map((idx) => {
          const active = idx <= displayCount;
          const targetCount = Math.max(MIN_COLUMNS, idx);
          return (
            <button
              key={idx}
              type="button"
              title={t('columns.insertCount', { count: targetCount })}
              aria-label={t('columns.insertCount', { count: targetCount })}
              onMouseEnter={() => setHovered(idx)}
              onClick={() => onSelect(targetCount)}
              className={`h-14 flex-1 rounded-[4px] border transition-colors cursor-pointer ${
                active
                  ? 'border-[#93b4fc] bg-[#e1eaff] dark:border-[#4f7ce8] dark:bg-[#253659]'
                  : 'border-[var(--border-subtle)] bg-[var(--bg-muted)] hover:border-[#93b4fc] hover:bg-[#e1eaff]'
              }`}
            />
          );
        })}
      </div>
    </div>
  );
}

export const ColumnNode = Node.create({
  name: 'column',
  content: 'block+',
  defining: true,
  isolating: true,

  addAttributes() {
    return {
      widthPercent: {
        default: null,
        parseHTML: (element) => {
          const raw = element.getAttribute('data-width-percent');
          if (!raw) return null;
          const n = Number(raw);
          return Number.isFinite(n) && n > 0 ? n : null;
        },
        renderHTML: (attributes) => {
          const w = attributes.widthPercent;
          if (typeof w !== 'number' || !Number.isFinite(w) || w <= 0) {
            return {};
          }
          const rounded = Math.round(w * 100) / 100;
          return {
            'data-width-percent': String(rounded),
            style: `flex: ${rounded} 1 0%; min-width: 0;`,
          };
        },
      },
    };
  },

  parseHTML() {
    return [{ tag: 'div[data-sedge-column]' }];
  },

  renderHTML({ HTMLAttributes }) {
    return [
      'div',
      mergeAttributes(HTMLAttributes, {
        'data-sedge-column': '',
      }),
      0,
    ];
  },
});

function ColumnsNodeView({ node, editor, getPos, deleteNode }: NodeViewProps) {
  const { t } = useTranslation('document');
  const wrapperRef = useRef<HTMLDivElement | null>(null);
  const [dividerLefts, setDividerLefts] = useState<number[]>([]);
  const [colBadges, setColBadges] = useState<Array<{ rightPx: number; percent: number }>>([]);
  const [draggingIdx, setDraggingIdx] = useState<number | null>(null);
  const [hoveredDivider, setHoveredDivider] = useState<number | null>(null);
  const columnCount = node.childCount;

  const getColumnElements = useCallback((): HTMLElement[] => {
    const host = wrapperRef.current;
    if (!host) return [];
    const owner = host.closest('[data-sedge-columns]');
    return Array.from(host.querySelectorAll<HTMLElement>('[data-sedge-column]')).filter(
      (el) => el.closest('[data-sedge-columns]') === owner
    );
  }, []);

  const measureDividers = useCallback(() => {
    const host = wrapperRef.current;
    if (!host) return;
    const cols = getColumnElements();
    if (cols.length < 2) {
      setDividerLefts((prev) => (prev.length === 0 ? prev : []));
      return;
    }
    const hostRect = host.getBoundingClientRect();
    const lefts: number[] = [];
    for (let i = 0; i < cols.length - 1; i += 1) {
      const a = cols[i]!.getBoundingClientRect();
      const b = cols[i + 1]!.getBoundingClientRect();
      lefts.push(Math.round((a.right + b.left) / 2 - hostRect.left));
    }
    setDividerLefts((prev) =>
      prev.length === lefts.length && prev.every((v, i) => v === lefts[i]) ? prev : lefts
    );
  }, [getColumnElements]);

  useEffect(() => {
    const rafId = requestAnimationFrame(measureDividers);
    const host = wrapperRef.current;
    if (!host) return () => cancelAnimationFrame(rafId);
    const ro = typeof ResizeObserver !== 'undefined' ? new ResizeObserver(() => measureDividers()) : null;
    ro?.observe(host);
    const cols = getColumnElements();
    cols.forEach((col) => ro?.observe(col));
    window.addEventListener('resize', measureDividers);
    return () => {
      cancelAnimationFrame(rafId);
      ro?.disconnect();
      window.removeEventListener('resize', measureDividers);
    };
  }, [measureDividers, getColumnElements, columnCount]);

  const applyWidthsToDoc = useCallback(
    (percentages: number[]) => {
      const pos = typeof getPos === 'function' ? getPos() : null;
      if (typeof pos !== 'number') return;
      const tr = editor.state.tr;
      let offset = pos + 1;
      node.forEach((child, _childOffset, idx) => {
        const w = percentages[idx];
        const rounded =
          typeof w === 'number' && Number.isFinite(w) ? Math.round(w * 100) / 100 : null;
        if (child.type.name === 'column' && child.attrs.widthPercent !== rounded) {
          tr.setNodeMarkup(offset, undefined, {
            ...child.attrs,
            widthPercent: rounded,
          });
        }
        offset += child.nodeSize;
      });
      if (tr.docChanged) {
        editor.view.dispatch(tr);
      }
    },
    [editor, getPos, node]
  );

  const handleStartResize = (dividerIdx: number, e: React.PointerEvent<HTMLDivElement>) => {
    if (!editor.isEditable) return;
    e.preventDefault();
    e.stopPropagation();

    const cols = getColumnElements();
    if (cols.length < 2 || dividerIdx >= cols.length - 1) return;

    const host = wrapperRef.current;
    if (!host) return;
    const hostRect = host.getBoundingClientRect();
    const rects = cols.map((el) => el.getBoundingClientRect());
    const totalWidth = rects.reduce((sum, r) => sum + r.width, 0);
    if (totalWidth <= 0) return;

    const gapPx =
      cols.length >= 2
        ? Math.max(0, (hostRect.width - totalWidth) / (cols.length - 1))
        : 0;

    const startPercentages = rects.map((r) => (r.width / totalWidth) * 100);
    const pairTotal = startPercentages[dividerIdx]! + startPercentages[dividerIdx + 1]!;
    const startX = e.clientX;
    let latestPercentages = [...startPercentages];
    let rafId = 0;

    try {
      e.currentTarget.setPointerCapture?.(e.pointerId);
    } catch {
      // ignore if unsupported
    }

    const syncGeometry = (percentages: number[]) => {
      const rounded = percentages.map((p) => Math.round(p));
      const sum = rounded.reduce((s, n) => s + n, 0);
      if (rounded.length > 0 && sum !== 100) {
        rounded[rounded.length - 1] = rounded[rounded.length - 1]! + (100 - sum);
      }
      const nextDividers: number[] = [];
      const nextBadges: Array<{ rightPx: number; percent: number }> = [];
      let cursorX = 0;
      for (let i = 0; i < cols.length; i += 1) {
        const w = (percentages[i]! / 100) * totalWidth;
        const colRight = cursorX + w;
        nextBadges.push({
          rightPx: Math.max(4, Math.round(hostRect.width - colRight + 6)),
          percent: rounded[i] ?? 0,
        });
        if (i < cols.length - 1) {
          nextDividers.push(Math.round(colRight + gapPx / 2));
        }
        cursorX = colRight + gapPx;
      }
      setDividerLefts(nextDividers);
      setColBadges(nextBadges);
    };

    setDraggingIdx(dividerIdx);
    syncGeometry(startPercentages);
    document.body.style.cursor = 'col-resize';
    document.body.style.userSelect = 'none';

    const onMove = (ev: PointerEvent) => {
      const deltaPercent = ((ev.clientX - startX) / totalWidth) * 100;
      const minP = Math.min(MIN_COLUMN_PERCENT, pairTotal / 2);
      const nextLeft = Math.max(
        minP,
        Math.min(pairTotal - minP, startPercentages[dividerIdx]! + deltaPercent)
      );
      const nextRight = pairTotal - nextLeft;
      latestPercentages = [...startPercentages];
      latestPercentages[dividerIdx] = nextLeft;
      latestPercentages[dividerIdx + 1] = nextRight;

      const nextTemplate = latestPercentages
        .map((p) => `minmax(0, ${p.toFixed(3)}fr)`)
        .join(' ');
      host.style.setProperty('--sedge-columns-template', nextTemplate);

      if (rafId) cancelAnimationFrame(rafId);
      rafId = requestAnimationFrame(() => {
        syncGeometry(latestPercentages);
      });
    };

    const onUp = () => {
      if (rafId) cancelAnimationFrame(rafId);
      window.removeEventListener('pointermove', onMove);
      window.removeEventListener('pointerup', onUp);
      window.removeEventListener('pointercancel', onUp);
      document.body.style.cursor = '';
      document.body.style.userSelect = '';
      setDraggingIdx(null);
      setColBadges([]);
      const committedTemplate = latestPercentages
        .map((p) => `minmax(0, ${Math.round(p * 100) / 100}fr)`)
        .join(' ');
      host.style.setProperty('--sedge-columns-template', committedTemplate);
      applyWidthsToDoc(latestPercentages);
    };

    window.addEventListener('pointermove', onMove);
    window.addEventListener('pointerup', onUp);
    window.addEventListener('pointercancel', onUp);
  };

  const handleAddColumn = () => {
    if (columnCount >= MAX_COLUMNS) return;
    const pos = typeof getPos === 'function' ? getPos() : null;
    if (typeof pos !== 'number') return;
    const columnType = editor.state.schema.nodes.column;
    const paragraphType = editor.state.schema.nodes.paragraph;
    if (!columnType || !paragraphType) return;

    const tr = editor.state.tr;
    // 重置为等宽，避免新增一栏后比例失衡
    let offset = pos + 1;
    node.forEach((child) => {
      if (child.type.name === 'column' && child.attrs.widthPercent !== null) {
        tr.setNodeMarkup(offset, undefined, { ...child.attrs, widthPercent: null });
      }
      offset += child.nodeSize;
    });
    const newCol = columnType.create({ widthPercent: null }, [paragraphType.create()]);
    tr.insert(pos + node.nodeSize - 1, newCol);
    editor.view.dispatch(tr);
  };

  const handleRemoveColumn = () => {
    if (columnCount <= MIN_COLUMNS) return;
    const pos = typeof getPos === 'function' ? getPos() : null;
    if (typeof pos !== 'number') return;
    const lastChild = node.lastChild;
    if (!lastChild) return;

    const tr = editor.state.tr;
    const deleteFrom = pos + node.nodeSize - 1 - lastChild.nodeSize;
    const deleteTo = pos + node.nodeSize - 1;
    tr.delete(deleteFrom, deleteTo);

    // 剩余栏恢复等宽
    let offset = pos + 1;
    for (let i = 0; i < columnCount - 1; i += 1) {
      const child = node.child(i);
      if (child.type.name === 'column' && child.attrs.widthPercent !== null) {
        tr.setNodeMarkup(offset, undefined, { ...child.attrs, widthPercent: null });
      }
      offset += child.nodeSize;
    }
    editor.view.dispatch(tr);
  };

  const handleEqualizeWidths = () => {
    const pos = typeof getPos === 'function' ? getPos() : null;
    if (typeof pos !== 'number') return;
    const tr = editor.state.tr;
    let offset = pos + 1;
    node.forEach((child) => {
      if (child.type.name === 'column' && child.attrs.widthPercent !== null) {
        tr.setNodeMarkup(offset, undefined, { ...child.attrs, widthPercent: null });
      }
      offset += child.nodeSize;
    });
    if (tr.docChanged) {
      editor.view.dispatch(tr);
    }
    wrapperRef.current?.style.setProperty(
      '--sedge-columns-template',
      `repeat(${columnCount}, minmax(0, 1fr))`
    );
    requestAnimationFrame(measureDividers);
  };

  const { hasCustomWidths, gridTemplate } = (() => {
    const parts: string[] = [];
    let custom = false;
    node.forEach((child) => {
      const w = child.attrs.widthPercent;
      if (typeof w === 'number' && Number.isFinite(w) && w > 0) {
        custom = true;
        parts.push(`minmax(0, ${Math.round(w * 100) / 100}fr)`);
      } else {
        parts.push('minmax(0, 1fr)');
      }
    });
    const template =
      parts.length === 0
        ? 'repeat(2, minmax(0, 1fr))'
        : custom
          ? parts.join(' ')
          : `repeat(${parts.length}, minmax(0, 1fr))`;
    return { hasCustomWidths: custom, gridTemplate: template };
  })();

  return (
    <NodeViewWrapper
      className={`sedge-columns-wrapper group/columns relative my-3 w-full ${
        draggingIdx !== null ? 'is-resizing' : ''
      }`}
      data-sedge-columns=""
      data-block-id={node.attrs.blockId ?? undefined}
    >
      <div
        ref={wrapperRef}
        className="relative"
        style={{ ['--sedge-columns-template' as string]: gridTemplate }}
      >
        {editor.isEditable && (
          <div
            contentEditable={false}
            onMouseDown={(e) => {
              e.preventDefault();
              e.stopPropagation();
            }}
            className={`absolute -top-7 right-0 z-20 flex items-center gap-0.5 rounded-lg border border-[var(--border-default)] bg-[var(--bg-elevated)] p-0.5 text-[11.5px] text-[var(--fg-secondary)] shadow-md transition-opacity font-[family-name:var(--font-ui)] ${
              draggingIdx !== null
                ? 'opacity-100 pointer-events-auto'
                : 'opacity-0 pointer-events-none group-hover/columns:opacity-100 group-hover/columns:pointer-events-auto'
            }`}
          >
            <button
              type="button"
              disabled={columnCount >= MAX_COLUMNS}
              onClick={handleAddColumn}
              title={t('columns.addColumnTitle')}
              aria-label={t('columns.addColumnLabel')}
              className="flex h-6 w-6 items-center justify-center rounded-md hover:bg-[var(--bg-hover)] hover:text-[var(--fg-primary)] disabled:opacity-35 cursor-pointer"
            >
              <Plus className="h-3.5 w-3.5" />
            </button>
            <button
              type="button"
              disabled={columnCount <= MIN_COLUMNS}
              onClick={handleRemoveColumn}
              title={t('columns.removeColumnTitle')}
              aria-label={t('columns.removeColumnLabel')}
              className="flex h-6 w-6 items-center justify-center rounded-md hover:bg-[var(--bg-hover)] hover:text-[var(--fg-primary)] disabled:opacity-35 cursor-pointer"
            >
              <Minus className="h-3.5 w-3.5" />
            </button>
            {hasCustomWidths && (
              <button
                type="button"
                onClick={handleEqualizeWidths}
                title={t('columns.equalizeTitle')}
                aria-label={t('columns.equalizeTitle')}
                className="flex h-6 items-center gap-1 whitespace-nowrap rounded-md px-1.5 hover:bg-[var(--bg-hover)] hover:text-[var(--fg-primary)] cursor-pointer"
              >
                <AlignJustify className="h-3 w-3 shrink-0 rotate-90" />
                <span>{t('columns.equalize')}</span>
              </button>
            )}
            <span className="mx-0.5 h-3.5 w-px bg-[var(--border-subtle)]" />
            <button
              type="button"
              onClick={() => deleteNode()}
              title={t('columns.deleteColumns')}
              aria-label={t('columns.deleteColumns')}
              className="flex h-6 w-6 items-center justify-center rounded-md hover:bg-red-500/10 hover:text-[var(--danger)] cursor-pointer"
            >
              <Trash2 className="h-3.5 w-3.5" />
            </button>
          </div>
        )}

        <NodeViewContent className="sedge-columns-content" />

        {draggingIdx !== null &&
          colBadges.map((badge, idx) => (
            <div
              key={`badge-${idx}`}
              contentEditable={false}
              style={{ right: `${badge.rightPx}px` }}
              className="pointer-events-none absolute top-1.5 z-20 rounded-[6px] bg-black/45 px-1.5 py-0.5 font-[family-name:var(--font-ui)] text-[11px] font-medium leading-none tabular-nums text-white backdrop-blur-[2px]"
            >
              {badge.percent}%
            </div>
          ))}

        {editor.isEditable &&
          dividerLefts.map((leftPx, idx) => {
            const active = draggingIdx === idx || hoveredDivider === idx;
            return (
              <div
                key={idx}
                contentEditable={false}
                title={t('columns.dragToResize')}
                onMouseEnter={() => setHoveredDivider(idx)}
                onMouseLeave={() => setHoveredDivider((v) => (v === idx ? null : v))}
                onPointerDown={(e) => handleStartResize(idx, e)}
                style={{ left: `${leftPx}px` }}
                className="absolute bottom-1 top-1 z-10 w-3 -translate-x-1/2 cursor-col-resize select-none"
              >
                <div
                  className={`mx-auto h-full rounded-full transition-all duration-150 ${
                    active
                      ? 'w-[3px] bg-[#3b82f6] opacity-100 shadow-[0_0_8px_rgba(59,130,246,0.45)]'
                      : 'w-[2px] bg-[var(--border-strong)] opacity-0 group-hover/columns:opacity-60'
                  }`}
                />
              </div>
            );
          })}
      </div>
    </NodeViewWrapper>
  );
}

export const ColumnsNode = Node.create({
  name: 'columns',
  group: 'block',
  content: 'column+',
  defining: true,
  isolating: true,

  parseHTML() {
    return [{ tag: 'div[data-sedge-columns]' }];
  },

  renderHTML({ HTMLAttributes }) {
    return ['div', mergeAttributes(HTMLAttributes, { 'data-sedge-columns': '' }), 0];
  },

  addNodeView() {
    return ReactNodeViewRenderer(ColumnsNodeView);
  },
});
