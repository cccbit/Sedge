import React, { useEffect, useMemo, useRef } from 'react';
import type { BoardElement, BoardViewport } from './types';

export interface BoardMinimapProps {
  readonly elements: Record<string, BoardElement>;
  readonly viewport: BoardViewport;
  readonly stageWidth: number;
  readonly stageHeight: number;
  readonly isDark: boolean;
  readonly onPanTo: (nextViewportX: number, nextViewportY: number) => void;
}

const MAP_W = 184;
const MAP_H = 124;
const MAP_PAD = 10;

export const BoardMinimap: React.FC<BoardMinimapProps> = React.memo(({
  elements,
  viewport,
  stageWidth,
  stageHeight,
  isDark,
  onPanTo,
}) => {
  const draggingRef = useRef(false);
  const canvasRef = useRef<HTMLCanvasElement | null>(null);

  const vpWorldX = -viewport.x / viewport.zoom;
  const vpWorldY = -viewport.y / viewport.zoom;
  const vpWorldW = stageWidth / viewport.zoom;
  const vpWorldH = stageHeight / viewport.zoom;

  // 元素过滤与元素总包围盒仅在 elements 变化时重算，平移/缩放时保持 O(1)
  const { items, elMinX, elMinY, elMaxX, elMaxY } = useMemo(() => {
    const filtered: BoardElement[] = [];
    let minXVal = Infinity;
    let minYVal = Infinity;
    let maxXVal = -Infinity;
    let maxYVal = -Infinity;
    for (const el of Object.values(elements)) {
      if (el.type === 'connector') continue;
      filtered.push(el);
      if (el.x < minXVal) minXVal = el.x;
      if (el.y < minYVal) minYVal = el.y;
      if (el.x + el.width > maxXVal) maxXVal = el.x + el.width;
      if (el.y + el.height > maxYVal) maxYVal = el.y + el.height;
    }
    return {
      items: filtered,
      elMinX: minXVal,
      elMinY: minYVal,
      elMaxX: maxXVal,
      elMaxY: maxYVal,
    };
  }, [elements]);

  const { minX, minY, scale } = useMemo(() => {
    const bMinX = Math.min(vpWorldX, elMinX);
    const bMinY = Math.min(vpWorldY, elMinY);
    const bMaxX = Math.max(vpWorldX + vpWorldW, elMaxX);
    const bMaxY = Math.max(vpWorldY + vpWorldH, elMaxY);

    const spanX = Math.max(200, bMaxX - bMinX);
    const spanY = Math.max(150, bMaxY - bMinY);
    const s = Math.min((MAP_W - MAP_PAD * 2) / spanX, (MAP_H - MAP_PAD * 2) / spanY);
    const padX = (MAP_W - spanX * s) / 2;
    const padY = (MAP_H - spanY * s) / 2;

    return {
      minX: bMinX - padX / s,
      minY: bMinY - padY / s,
      scale: s,
    };
  }, [elMinX, elMinY, elMaxX, elMaxY, vpWorldX, vpWorldY, vpWorldW, vpWorldH]);

  // 底层上千图元改用单层 HiDPI Canvas 绘制，DOM 节点数从 1000+ SVG <rect> 骤降至 1 个 <canvas>
  useEffect(() => {
    const canvas = canvasRef.current;
    if (!canvas) return;
    const dpr = typeof window !== 'undefined' && window.devicePixelRatio > 0 ? window.devicePixelRatio : 1;
    const targetW = Math.round(MAP_W * dpr);
    const targetH = Math.round(MAP_H * dpr);
    if (canvas.width !== targetW || canvas.height !== targetH) {
      canvas.width = targetW;
      canvas.height = targetH;
    }
    const ctx = canvas.getContext('2d');
    if (!ctx) return;
    ctx.setTransform(dpr, 0, 0, dpr, 0, 0);
    ctx.clearRect(0, 0, MAP_W, MAP_H);

    for (let i = 0; i < items.length; i += 1) {
      const el = items[i]!;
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
      ctx.globalAlpha = el.type === 'path' ? 0.65 : 0.9;
      ctx.fillStyle = fill || (isDark ? '#475569' : '#94A3B8');
      ctx.fillRect(rx, ry, rw, rh);
    }

    // 绘制当前视口指示框
    ctx.globalAlpha = 1;
    const vx = (vpWorldX - minX) * scale;
    const vy = (vpWorldY - minY) * scale;
    const vw = Math.max(10, vpWorldW * scale);
    const vh = Math.max(8, vpWorldH * scale);
    const accent =
      (typeof document !== 'undefined'
        ? getComputedStyle(document.documentElement).getPropertyValue('--selection-accent').trim()
        : '') || '#3B82F6';
    ctx.fillStyle = 'rgba(59, 130, 246, 0.1)';
    ctx.fillRect(vx, vy, vw, vh);
    ctx.strokeStyle = accent;
    ctx.lineWidth = 1.25;
    ctx.strokeRect(vx, vy, vw, vh);
  }, [items, minX, minY, scale, isDark, vpWorldX, vpWorldY, vpWorldW, vpWorldH]);

  const panFromClient = (clientX: number, clientY: number) => {
    const rect = canvasRef.current?.getBoundingClientRect();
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
      <canvas
        ref={canvasRef}
        style={{ width: `${MAP_W}px`, height: `${MAP_H}px` }}
        className="block cursor-pointer"
        onPointerDown={(e) => {
          draggingRef.current = true;
          e.currentTarget.setPointerCapture?.(e.pointerId);
          panFromClient(e.clientX, e.clientY);
        }}
        onPointerMove={(e) => {
          if (draggingRef.current) panFromClient(e.clientX, e.clientY);
        }}
        onPointerUp={(e) => {
          draggingRef.current = false;
          if (e.currentTarget.hasPointerCapture?.(e.pointerId)) {
            e.currentTarget.releasePointerCapture(e.pointerId);
          }
        }}
        onPointerCancel={() => {
          draggingRef.current = false;
        }}
      />
    </div>
  );
});
BoardMinimap.displayName = 'BoardMinimap';
