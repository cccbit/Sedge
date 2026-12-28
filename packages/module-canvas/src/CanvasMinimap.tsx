import React, { useMemo, useRef } from 'react';
import type { CanvasElement, CanvasViewport } from './types';

export interface CanvasMinimapProps {
  readonly elements: Record<string, CanvasElement>;
  readonly viewport: CanvasViewport;
  readonly stageWidth: number;
  readonly stageHeight: number;
  readonly isDark: boolean;
  readonly onPanTo: (nextViewportX: number, nextViewportY: number) => void;
}

const MAP_W = 184;
const MAP_H = 124;
const MAP_PAD = 10;

export const CanvasMinimap: React.FC<CanvasMinimapProps> = ({
  elements,
  viewport,
  stageWidth,
  stageHeight,
  isDark,
  onPanTo,
}) => {
  const draggingRef = useRef(false);
  const svgRef = useRef<SVGSVGElement | null>(null);

  const vpWorldX = -viewport.x / viewport.zoom;
  const vpWorldY = -viewport.y / viewport.zoom;
  const vpWorldW = stageWidth / viewport.zoom;
  const vpWorldH = stageHeight / viewport.zoom;

  const { minX, minY, scale, items } = useMemo(() => {
    const list = Object.values(elements);
    let bMinX = vpWorldX;
    let bMinY = vpWorldY;
    let bMaxX = vpWorldX + vpWorldW;
    let bMaxY = vpWorldY + vpWorldH;

    for (const el of list) {
      if (el.type === 'connector') continue;
      if (el.x < bMinX) bMinX = el.x;
      if (el.y < bMinY) bMinY = el.y;
      if (el.x + el.width > bMaxX) bMaxX = el.x + el.width;
      if (el.y + el.height > bMaxY) bMaxY = el.y + el.height;
    }

    const spanX = Math.max(200, bMaxX - bMinX);
    const spanY = Math.max(150, bMaxY - bMinY);
    const s = Math.min((MAP_W - MAP_PAD * 2) / spanX, (MAP_H - MAP_PAD * 2) / spanY);
    const padX = (MAP_W - spanX * s) / 2;
    const padY = (MAP_H - spanY * s) / 2;

    return {
      minX: bMinX - padX / s,
      minY: bMinY - padY / s,
      scale: s,
      items: list.filter((el) => el.type !== 'connector'),
    };
  }, [elements, vpWorldX, vpWorldY, vpWorldW, vpWorldH]);

  const panFromClient = (clientX: number, clientY: number) => {
    const rect = svgRef.current?.getBoundingClientRect();
    if (!rect) return;
    const mx = clientX - rect.left;
    const my = clientY - rect.top;
    const targetWorldX = minX + mx / scale;
    const targetWorldY = minY + my / scale;
    const nextX = stageWidth / 2 - targetWorldX * viewport.zoom;
    const nextY = stageHeight / 2 - targetWorldY * viewport.zoom;
    onPanTo(nextX, nextY);
  };

  return (
    <div
      onMouseDown={(e) => e.stopPropagation()}
      className="absolute right-4 bottom-[72px] z-20 overflow-hidden rounded-xl border border-[var(--border-default)] bg-[var(--bg-elevated)] shadow-[var(--shadow-lg)]"
      style={{ width: `${MAP_W}px`, height: `${MAP_H}px` }}
    >
      <svg
        ref={svgRef}
        width={MAP_W}
        height={MAP_H}
        className="block cursor-pointer"
        onMouseDown={(e) => {
          draggingRef.current = true;
          panFromClient(e.clientX, e.clientY);
        }}
        onMouseMove={(e) => {
          if (draggingRef.current) panFromClient(e.clientX, e.clientY);
        }}
        onMouseUp={() => {
          draggingRef.current = false;
        }}
        onMouseLeave={() => {
          draggingRef.current = false;
        }}
      >
        {items.map((el) => {
          const rx = (el.x - minX) * scale;
          const ry = (el.y - minY) * scale;
          const rw = Math.max(2.5, el.width * scale);
          const rh = Math.max(2.5, el.height * scale);
          const fill =
            el.type === 'sticky'
              ? el.fill
              : el.type === 'shape'
                ? el.fill === 'transparent'
                  ? el.stroke
                  : el.fill
                : el.type === 'section'
                  ? isDark
                    ? 'rgba(71, 85, 105, 0.35)'
                    : 'rgba(203, 213, 225, 0.45)'
                  : el.type === 'path'
                    ? el.stroke
                    : isDark
                      ? '#475569'
                      : '#94A3B8';
          return (
            <rect
              key={el.id}
              x={rx}
              y={ry}
              width={rw}
              height={rh}
              rx={1.5}
              fill={fill}
              opacity={el.type === 'path' ? 0.65 : 0.9}
            />
          );
        })}

        {/* 当前视口指示框 */}
        <rect
          x={(vpWorldX - minX) * scale}
          y={(vpWorldY - minY) * scale}
          width={Math.max(10, vpWorldW * scale)}
          height={Math.max(8, vpWorldH * scale)}
          rx={2}
          fill="var(--selection-accent)"
          fillOpacity={0.1}
          stroke="var(--selection-accent)"
          strokeWidth={1.25}
        />
      </svg>
    </div>
  );
};
