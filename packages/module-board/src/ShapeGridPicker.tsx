import React, { useState } from 'react';
import { ChevronDown, ChevronRight } from 'lucide-react';
import { useTranslation } from '@sedge/i18n';
import {
  SHAPE_CATEGORIES,
  SHAPE_DEFINITIONS,
  getShapeDefinition,
  type ShapeCategoryId,
} from './shapes';
import type { BoardShapeVariant } from './types';

export interface ShapeGlyphProps {
  readonly variant: BoardShapeVariant;
  readonly className?: string;
  readonly strokeWidth?: number;
}

/**
 * 基于统一图形注册表渲染精确的微型 SVG 轮廓图标，避免 lucide-react 缺少流程图/架构/UML 图标。
 */
export const ShapeGlyph: React.FC<ShapeGlyphProps> = ({
  variant,
  className = 'h-4 w-4',
  strokeWidth = 1.75,
}) => {
  const def = getShapeDefinition(variant);
  const w = def.iconWidth;
  const h = def.iconHeight;
  const geom = def.buildGeometry(w, h);
  const box = 22;
  const ox = (box - w) / 2;
  const oy = (box - h) / 2;

  return (
    <svg
      viewBox={`0 0 ${box} ${box}`}
      fill="none"
      stroke="currentColor"
      strokeWidth={strokeWidth}
      strokeLinecap="round"
      strokeLinejoin="round"
      className={className}
      aria-hidden="true"
    >
      <g transform={`translate(${ox}, ${oy})`}>
        {geom.fillPaths.map((d, idx) => (
          <path key={`f-${idx}`} d={d} fill="none" />
        ))}
        {geom.strokePaths?.map((d, idx) => (
          <path key={`s-${idx}`} d={d} fill="none" />
        ))}
        {geom.dashedStrokePaths?.map((d, idx) => (
          <path key={`d-${idx}`} d={d} fill="none" strokeDasharray="2.5 2.5" />
        ))}
        {geom.solidPaths?.map((d, idx) => (
          <path key={`solid-${idx}`} d={d} fill="currentColor" stroke="none" />
        ))}
      </g>
    </svg>
  );
};

export interface ShapeGridPickerProps {
  readonly activeVariant: BoardShapeVariant;
  readonly onSelect: (variant: BoardShapeVariant) => void;
  readonly onItemPointerDown?: (
    variant: BoardShapeVariant,
    e: React.PointerEvent<HTMLButtonElement>
  ) => void;
  readonly columns?: 4 | 5;
  readonly className?: string;
}

/**
 * 分组图形选择网格：支持纵向滚动与分类折叠/展开，在工具坞和选中浮条中复用。
 */
export const ShapeGridPicker: React.FC<ShapeGridPickerProps> = ({
  activeVariant,
  onSelect,
  onItemPointerDown,
  columns = 5,
  className = '',
}) => {
  useTranslation('board');
  const [collapsed, setCollapsed] = useState<Partial<Record<ShapeCategoryId, boolean>>>({});
  const gridColsCls = columns === 4 ? 'grid-cols-4' : 'grid-cols-5';

  const toggleCategory = (id: ShapeCategoryId) => {
    setCollapsed((prev) => ({ ...prev, [id]: !prev[id] }));
  };

  return (
    <div
      className={`sedge-scroll w-[256px] max-h-[380px] space-y-2 overflow-y-auto overscroll-contain py-2 pl-2.5 pr-1.5 [&::-webkit-scrollbar]:w-[5px] [&::-webkit-scrollbar-button]:hidden [&::-webkit-scrollbar-track]:bg-transparent [&::-webkit-scrollbar-thumb]:rounded-full [&::-webkit-scrollbar-thumb]:bg-transparent hover:[&::-webkit-scrollbar-thumb]:bg-[color-mix(in_srgb,var(--scrollbar-thumb)_60%,transparent)] [&::-webkit-scrollbar-thumb:hover]:bg-[var(--scrollbar-thumb)] ${className}`}
    >
      {SHAPE_CATEGORIES.map((cat) => {
        const items = SHAPE_DEFINITIONS.filter((def) => def.category === cat.id);
        if (items.length === 0) return null;
        const isCollapsed = Boolean(collapsed[cat.id]);
        return (
          <div key={cat.id}>
            <button
              type="button"
              onClick={() => toggleCategory(cat.id)}
              className="mb-1 flex w-full items-center gap-1 rounded px-1 py-0.5 text-left text-[11px] font-medium text-[var(--fg-secondary)] transition-colors hover:bg-[var(--bg-hover)] hover:text-[var(--fg-primary)] cursor-pointer"
            >
              {isCollapsed ? (
                <ChevronRight className="h-3 w-3 shrink-0" />
              ) : (
                <ChevronDown className="h-3 w-3 shrink-0" />
              )}
              <span>{cat.label}</span>
              <span className="ml-auto text-[10px] text-[var(--fg-muted)]">{items.length}</span>
            </button>
            {!isCollapsed && (
              <div className={`grid ${gridColsCls} gap-1`}>
                {items.map((item) => {
                  const isActive = activeVariant === item.id;
                  return (
                    <button
                      key={item.id}
                      type="button"
                      title={item.label}
                      aria-label={item.label}
                      onPointerDown={(e) => onItemPointerDown?.(item.id, e)}
                      onClick={() => onSelect(item.id)}
                      className={`flex h-9 w-full items-center justify-center rounded-lg transition-colors cursor-pointer ${
                        isActive
                          ? 'bg-[var(--accent-soft)] text-[var(--accent)] ring-1 ring-inset ring-[var(--accent)]/40'
                          : 'text-[var(--fg-primary)] hover:bg-[var(--bg-hover)]'
                      }`}
                    >
                      <ShapeGlyph
                        variant={item.id}
                        className="h-5 w-5"
                        strokeWidth={1.75}
                      />
                    </button>
                  );
                })}
              </div>
            )}
          </div>
        );
      })}
    </div>
  );
};
