import React, { useEffect, useLayoutEffect, useRef, useState } from 'react';
import { Pipette, Plus, X } from 'lucide-react';
import {
  applyAlphaToCanvasColor,
  formatCanvasColor,
  hsvToRgb,
  normalizeCustomHexColor,
  parseCanvasColor,
  rgbToHex,
  rgbToHsv,
} from './editor-utils';

export interface CustomColorSectionProps {
  readonly customColors: readonly string[];
  readonly activeColor?: string;
  readonly columns?: number;
  readonly swatchSize?: 'sm' | 'md';
  readonly swatchShape?: 'circle' | 'rounded';
  readonly showOpacity?: boolean;
  readonly openUpward?: boolean;
  readonly isPickerOpen: boolean;
  readonly onPickerOpenChange: (open: boolean) => void;
  readonly onDraggingChange?: (dragging: boolean) => void;
  /** 实时应用颜色（选色/拖动/调不透明度均触发，不关闭菜单） */
  readonly onApplyColor: (color: string, closeMenu?: boolean) => void;
  /** 将最终确认的颜色写入自定义色板并持久化 */
  readonly onCommitCustomColor: (hex: string) => void;
  readonly onDeleteColor: (hex: string) => void;
}

interface EyeDropperResult {
  sRGBHex: string;
}

interface EyeDropperInstance {
  open: () => Promise<EyeDropperResult>;
}

type EyeDropperConstructor = new () => EyeDropperInstance;

function getEyeDropperCtor(): EyeDropperConstructor | null {
  if (typeof window === 'undefined') return null;
  const ctor = (window as unknown as { EyeDropper?: EyeDropperConstructor }).EyeDropper;
  return typeof ctor === 'function' ? ctor : null;
}

const DEFAULT_RGB = { r: 76, g: 130, b: 219 }; // #4C82DB

/**
 * 统一的自定义颜色区块：
 * 1. 自定义色块列表（悬浮右上角出现小巧圆形 × 删除按钮，不遮挡色块且点击删除不触发选色）+ `+` 按钮
 * 2. 悬停或点击 `+` 时，在主面板旁浮出完整取色面板（SV 色板 + 吸管 + 色相条 + HEX/R/G/B），实时生效无需点确定
 * 3. 底部提供「不透明度」实时调节条（参考飞书白板交互）
 */
export const CustomColorSection: React.FC<CustomColorSectionProps> = ({
  customColors,
  activeColor,
  columns = 7,
  swatchSize = 'sm',
  swatchShape = 'circle',
  showOpacity = true,
  openUpward = true,
  isPickerOpen,
  onPickerOpenChange,
  onDraggingChange,
  onApplyColor,
  onCommitCustomColor,
  onDeleteColor,
}) => {
  const sectionRef = useRef<HTMLDivElement | null>(null);
  const svBoxRef = useRef<HTMLDivElement | null>(null);
  const hueBarRef = useRef<HTMLDivElement | null>(null);
  const opacityTrackRef = useRef<HTMLDivElement | null>(null);
  const closePickerTimerRef = useRef<number | null>(null);
  const draggingKindRef = useRef<'sv' | 'hue' | 'opacity' | null>(null);
  const inputFocusedRef = useRef(false);
  const latestHexRef = useRef<string>(rgbToHex(DEFAULT_RGB.r, DEFAULT_RGB.g, DEFAULT_RGB.b));

  const parsedActive = parseCanvasColor(activeColor);
  const hasActiveFill = Boolean(parsedActive);
  const currentAlpha = parsedActive ? parsedActive.a : 1;
  const activeHex = parsedActive ? rgbToHex(parsedActive.r, parsedActive.g, parsedActive.b) : null;

  const [sidePlacement, setSidePlacement] = useState<'left' | 'right'>('left');
  const [hsv, setHsv] = useState<{ h: number; s: number; v: number }>(() => {
    const seed = parsedActive ?? DEFAULT_RGB;
    return rgbToHsv(seed.r, seed.g, seed.b);
  });
  const [hexDraft, setHexDraft] = useState<string>(() =>
    activeHex ?? rgbToHex(DEFAULT_RGB.r, DEFAULT_RGB.g, DEFAULT_RGB.b)
  );
  const [rgbDraft, setRgbDraft] = useState<{ r: string; g: string; b: string }>(() => {
    const seed = parsedActive ?? DEFAULT_RGB;
    return { r: String(seed.r), g: String(seed.g), b: String(seed.b) };
  });
  const [pickingEyeDropper, setPickingEyeDropper] = useState(false);

  const canEyeDrop = Boolean(getEyeDropperCtor());

  const cancelClosePicker = () => {
    if (closePickerTimerRef.current !== null) {
      window.clearTimeout(closePickerTimerRef.current);
      closePickerTimerRef.current = null;
    }
  };

  const scheduleClosePicker = () => {
    if (draggingKindRef.current || inputFocusedRef.current || pickingEyeDropper) return;
    cancelClosePicker();
    closePickerTimerRef.current = window.setTimeout(() => {
      if (draggingKindRef.current || inputFocusedRef.current || pickingEyeDropper) return;
      onPickerOpenChange(false);
      closePickerTimerRef.current = null;
    }, 180);
  };

  useEffect(() => () => cancelClosePicker(), []);

  // 打开侧边取色面板时同步当前颜色并计算左/右弹出方向，避免超出视口
  useLayoutEffect(() => {
    if (!isPickerOpen) return;
    const seed = parseCanvasColor(activeColor) ?? DEFAULT_RGB;
    const nextHsv = rgbToHsv(seed.r, seed.g, seed.b);
    const nextHex = rgbToHex(seed.r, seed.g, seed.b);
    setHsv(nextHsv);
    setHexDraft(nextHex);
    setRgbDraft({ r: String(seed.r), g: String(seed.g), b: String(seed.b) });
    latestHexRef.current = nextHex;

    const el = sectionRef.current;
    if (el) {
      const rect = el.getBoundingClientRect();
      // 优先向左弹出（参考图布局），若左侧空间不足则自动向右弹出
      setSidePlacement(rect.left >= 252 ? 'left' : 'right');
    }
  }, [isPickerOpen]);

  const applyFromRgb = (r: number, g: number, b: number, commit: boolean) => {
    const hex = rgbToHex(r, g, b);
    latestHexRef.current = hex;
    setHexDraft(hex);
    setRgbDraft({ r: String(r), g: String(g), b: String(b) });
    const formatted = formatCanvasColor(r, g, b, hasActiveFill ? currentAlpha : 1);
    onApplyColor(formatted, false);
    if (commit) {
      onCommitCustomColor(hex);
    }
  };

  // --- SV 二维色板交互 ---
  const updateSvFromClientPoint = (clientX: number, clientY: number) => {
    const box = svBoxRef.current;
    if (!box) return;
    const rect = box.getBoundingClientRect();
    if (rect.width <= 0 || rect.height <= 0) return;
    const s = Math.min(100, Math.max(0, ((clientX - rect.left) / rect.width) * 100));
    const v = Math.min(100, Math.max(0, (1 - (clientY - rect.top) / rect.height) * 100));
    setHsv((prev) => {
      const next = { h: prev.h, s, v };
      const { r, g, b } = hsvToRgb(next.h, next.s, next.v);
      applyFromRgb(r, g, b, false);
      return next;
    });
  };

  const handleSvPointerDown = (e: React.PointerEvent<HTMLDivElement>) => {
    e.preventDefault();
    e.stopPropagation();
    cancelClosePicker();
    draggingKindRef.current = 'sv';
    onDraggingChange?.(true);
    e.currentTarget.setPointerCapture(e.pointerId);
    updateSvFromClientPoint(e.clientX, e.clientY);
  };

  const handleSvPointerMove = (e: React.PointerEvent<HTMLDivElement>) => {
    if (draggingKindRef.current !== 'sv') return;
    e.preventDefault();
    updateSvFromClientPoint(e.clientX, e.clientY);
  };

  const handleSvPointerUp = (e: React.PointerEvent<HTMLDivElement>) => {
    if (draggingKindRef.current !== 'sv') return;
    if (e.currentTarget.hasPointerCapture(e.pointerId)) {
      e.currentTarget.releasePointerCapture(e.pointerId);
    }
    draggingKindRef.current = null;
    onDraggingChange?.(false);
    onCommitCustomColor(latestHexRef.current);
  };

  // --- 色相条交互 ---
  const updateHueFromClientX = (clientX: number) => {
    const bar = hueBarRef.current;
    if (!bar) return;
    const rect = bar.getBoundingClientRect();
    if (rect.width <= 0) return;
    const h = Math.min(360, Math.max(0, ((clientX - rect.left) / rect.width) * 360));
    setHsv((prev) => {
      const next = { h, s: prev.s, v: prev.v };
      const { r, g, b } = hsvToRgb(next.h, next.s, next.v);
      applyFromRgb(r, g, b, false);
      return next;
    });
  };

  const handleHuePointerDown = (e: React.PointerEvent<HTMLDivElement>) => {
    e.preventDefault();
    e.stopPropagation();
    cancelClosePicker();
    draggingKindRef.current = 'hue';
    onDraggingChange?.(true);
    e.currentTarget.setPointerCapture(e.pointerId);
    updateHueFromClientX(e.clientX);
  };

  const handleHuePointerMove = (e: React.PointerEvent<HTMLDivElement>) => {
    if (draggingKindRef.current !== 'hue') return;
    e.preventDefault();
    updateHueFromClientX(e.clientX);
  };

  const handleHuePointerUp = (e: React.PointerEvent<HTMLDivElement>) => {
    if (draggingKindRef.current !== 'hue') return;
    if (e.currentTarget.hasPointerCapture(e.pointerId)) {
      e.currentTarget.releasePointerCapture(e.pointerId);
    }
    draggingKindRef.current = null;
    onDraggingChange?.(false);
    onCommitCustomColor(latestHexRef.current);
  };

  // --- 不透明度滑块交互 ---
  const updateOpacityFromClientX = (clientX: number) => {
    const track = opacityTrackRef.current;
    if (!track || !activeColor || !hasActiveFill) return;
    const rect = track.getBoundingClientRect();
    if (rect.width <= 0) return;
    const ratio = Math.min(1, Math.max(0, (clientX - rect.left) / rect.width));
    const stepped = Math.round(ratio * 100) / 100;
    const nextColor = applyAlphaToCanvasColor(activeColor, stepped);
    onApplyColor(nextColor, false);
  };

  const handleOpacityPointerDown = (e: React.PointerEvent<HTMLDivElement>) => {
    if (!hasActiveFill) return;
    e.preventDefault();
    e.stopPropagation();
    draggingKindRef.current = 'opacity';
    onDraggingChange?.(true);
    e.currentTarget.setPointerCapture(e.pointerId);
    updateOpacityFromClientX(e.clientX);
  };

  const handleOpacityPointerMove = (e: React.PointerEvent<HTMLDivElement>) => {
    if (draggingKindRef.current !== 'opacity') return;
    e.preventDefault();
    updateOpacityFromClientX(e.clientX);
  };

  const handleOpacityPointerUp = (e: React.PointerEvent<HTMLDivElement>) => {
    if (draggingKindRef.current !== 'opacity') return;
    if (e.currentTarget.hasPointerCapture(e.pointerId)) {
      e.currentTarget.releasePointerCapture(e.pointerId);
    }
    draggingKindRef.current = null;
    onDraggingChange?.(false);
  };

  // --- 吸管取色 ---
  const handleEyeDrop = async () => {
    const EyeDropperCtor = getEyeDropperCtor();
    if (!EyeDropperCtor || pickingEyeDropper) return;
    cancelClosePicker();
    setPickingEyeDropper(true);
    onDraggingChange?.(true);
    try {
      const eyeDropper = new EyeDropperCtor();
      const result = await eyeDropper.open();
      const parsed = parseCanvasColor(result.sRGBHex);
      if (parsed) {
        setHsv(rgbToHsv(parsed.r, parsed.g, parsed.b));
        applyFromRgb(parsed.r, parsed.g, parsed.b, true);
      }
    } catch {
      // 用户取消取色，静默忽略
    } finally {
      setPickingEyeDropper(false);
      onDraggingChange?.(false);
    }
  };

  // --- HEX / RGB 输入实时应用 ---
  const handleHexInputChange = (val: string) => {
    setHexDraft(val);
    const normalized = normalizeCustomHexColor(val);
    if (!normalized) return;
    const parsed = parseCanvasColor(normalized);
    if (!parsed) return;
    setHsv(rgbToHsv(parsed.r, parsed.g, parsed.b));
    setRgbDraft({ r: String(parsed.r), g: String(parsed.g), b: String(parsed.b) });
    latestHexRef.current = normalized;
    onApplyColor(formatCanvasColor(parsed.r, parsed.g, parsed.b, hasActiveFill ? currentAlpha : 1), false);
    onCommitCustomColor(normalized);
  };

  const handleRgbInputChange = (channel: 'r' | 'g' | 'b', raw: string) => {
    const digitsOnly = raw.replace(/[^\d]/g, '').slice(0, 3);
    const nextDraft = { ...rgbDraft, [channel]: digitsOnly };
    setRgbDraft(nextDraft);
    if (digitsOnly === '') return;
    const r = Math.min(255, Math.max(0, Number(nextDraft.r || '0')));
    const g = Math.min(255, Math.max(0, Number(nextDraft.g || '0')));
    const b = Math.min(255, Math.max(0, Number(nextDraft.b || '0')));
    if (!Number.isFinite(r) || !Number.isFinite(g) || !Number.isFinite(b)) return;
    setHsv(rgbToHsv(r, g, b));
    const hex = rgbToHex(r, g, b);
    latestHexRef.current = hex;
    setHexDraft(hex);
    onApplyColor(formatCanvasColor(r, g, b, hasActiveFill ? currentAlpha : 1), false);
    onCommitCustomColor(hex);
  };

  const sizeCls = swatchSize === 'md' ? 'h-6 w-6' : 'h-5 w-5';
  const radiusCls = swatchShape === 'rounded' ? 'rounded-[5px]' : 'rounded-full';
  const opacityPercent = hasActiveFill ? Math.round(currentAlpha * 100) : 0;
  const currentThumbRgb = hsvToRgb(hsv.h, hsv.s, hsv.v);
  const currentThumbColor = rgbToHex(currentThumbRgb.r, currentThumbRgb.g, currentThumbRgb.b);

  return (
    <div ref={sectionRef} className="relative">
      {/* 1. 自定义颜色色块区 */}
      <div className="mt-2.5 border-t border-[var(--border-subtle)] pt-2">
        <div className="mb-1.5 flex items-center gap-1.5 px-0.5">
          <span className="text-[11px] font-medium text-[var(--fg-secondary)]">自定义颜色</span>
          {customColors.length > 0 && (
            <span className="text-[10px] text-[var(--fg-muted)]">可删除</span>
          )}
        </div>

        <div
          className="grid gap-1.5"
          style={{ gridTemplateColumns: `repeat(${columns}, minmax(0, 1fr))` }}
        >
          {customColors.map((hex) => {
            const isActive = activeHex === hex;
            return (
              <div key={hex} className="group/swatch relative flex items-center justify-center">
                <button
                  type="button"
                  title={hex}
                  onClick={() => {
                    const nextColor = applyAlphaToCanvasColor(
                      hex,
                      hasActiveFill ? currentAlpha : 1
                    );
                    onApplyColor(nextColor, true);
                  }}
                  className={`${sizeCls} ${radiusCls} border transition-transform group-hover/swatch:scale-105 cursor-pointer ${
                    isActive
                      ? 'border-[var(--accent)] ring-2 ring-[var(--accent)]/45'
                      : 'border-black/15 dark:border-white/20'
                  }`}
                  style={{ backgroundColor: hex }}
                />
                {/* 悬停右上角小巧圆形删除按钮：外扩偏移不遮挡色块中心，严格阻止冒泡 */}
                <button
                  type="button"
                  title={`删除 ${hex}`}
                  aria-label={`删除自定义颜色 ${hex}`}
                  onMouseDown={(e) => {
                    e.preventDefault();
                    e.stopPropagation();
                  }}
                  onClick={(e) => {
                    e.preventDefault();
                    e.stopPropagation();
                    onDeleteColor(hex);
                  }}
                  className="pointer-events-none absolute -top-1.5 -right-1.5 z-10 flex h-3.5 w-3.5 items-center justify-center rounded-full border border-[var(--border-subtle)] bg-[var(--bg-elevated)] text-[var(--fg-secondary)] opacity-0 shadow-sm transition-all duration-100 hover:border-red-400/60 hover:bg-red-50 hover:text-red-500 group-hover/swatch:pointer-events-auto group-hover/swatch:opacity-100 focus-visible:pointer-events-auto focus-visible:opacity-100 cursor-pointer dark:hover:bg-red-950/60"
                >
                  <X className="h-2.5 w-2.5 stroke-[2.5]" />
                </button>
              </div>
            );
          })}

          {/* 添加自定义颜色按钮：悬停或点击即可在旁边浮出实时取色面板 */}
          <div className="flex items-center justify-center">
            <button
              type="button"
              title="自定义颜色"
              aria-label="自定义颜色"
              onMouseEnter={() => {
                cancelClosePicker();
                onPickerOpenChange(true);
              }}
              onMouseLeave={scheduleClosePicker}
              onClick={(e) => {
                e.stopPropagation();
                cancelClosePicker();
                onPickerOpenChange(!isPickerOpen);
              }}
              className={`${sizeCls} ${radiusCls} flex items-center justify-center border transition-colors cursor-pointer ${
                isPickerOpen
                  ? 'border-[var(--accent)] bg-[var(--accent-soft)] text-[var(--accent)]'
                  : 'border-dashed border-[var(--border-strong)] bg-transparent text-[var(--fg-secondary)] hover:border-[var(--accent)] hover:bg-[var(--accent-soft)]/60 hover:text-[var(--accent)]'
              }`}
            >
              <Plus className="h-3 w-3" />
            </button>
          </div>
        </div>
      </div>

      {/* 2. 不透明度调节条（位于自定义颜色下方，参考图） */}
      {showOpacity && (
        <div
          className={`mt-2.5 pt-0.5 ${!hasActiveFill ? 'opacity-45' : ''}`}
          title={hasActiveFill ? '拖动调节填充不透明度' : '请先选择填充颜色'}
          onMouseDown={(e) => e.stopPropagation()}
        >
          <div className="mb-1.5 flex items-center justify-between px-0.5">
            <span className="text-[11px] font-medium text-[var(--fg-secondary)]">不透明度</span>
            <span className="text-[11px] tabular-nums text-[var(--fg-secondary)]">
              {opacityPercent}%
            </span>
          </div>
          <div
            ref={opacityTrackRef}
            onPointerDown={handleOpacityPointerDown}
            onPointerMove={handleOpacityPointerMove}
            onPointerUp={handleOpacityPointerUp}
            onPointerCancel={handleOpacityPointerUp}
            className={`relative flex h-4 w-full items-center select-none touch-none ${
              hasActiveFill ? 'cursor-pointer' : 'cursor-not-allowed'
            }`}
          >
            <div className="h-1.5 w-full overflow-hidden rounded-full bg-[var(--border-subtle)]">
              <div
                className="h-full rounded-full bg-[var(--fg-muted)]/60 transition-[width] duration-75"
                style={{ width: `${opacityPercent}%` }}
              />
            </div>
            <div
              className="pointer-events-none absolute top-1/2 h-3.5 w-3.5 -translate-x-1/2 -translate-y-1/2 rounded-full border border-black/15 bg-white shadow-sm dark:border-white/30"
              style={{ left: `${opacityPercent}%` }}
            />
          </div>
        </div>
      )}

      {/* 3. 侧边悬浮实时取色面板（悬停/点击 + 后在主面板旁弹出，无需点击确定） */}
      {isPickerOpen && (
        <div
          onMouseEnter={cancelClosePicker}
          onMouseLeave={scheduleClosePicker}
          onMouseDown={(e) => e.stopPropagation()}
          onClick={(e) => e.stopPropagation()}
          className={`absolute ${openUpward ? 'bottom-0' : 'top-0'} z-50 w-[232px] rounded-xl border border-[var(--border-subtle)] bg-[var(--bg-elevated)] p-2.5 shadow-xl ${
            sidePlacement === 'left' ? 'right-full mr-3.5' : 'left-full ml-3.5'
          }`}
        >
          {/* 透明悬停桥接区，防止鼠标从主面板滑向侧边取色面板时断触 */}
          <div
            aria-hidden="true"
            className={`absolute top-0 bottom-0 w-4 ${
              sidePlacement === 'left' ? '-right-4' : '-left-4'
            }`}
          />

          {/* 饱和度/明度二维色板 */}
          <div
            ref={svBoxRef}
            onPointerDown={handleSvPointerDown}
            onPointerMove={handleSvPointerMove}
            onPointerUp={handleSvPointerUp}
            onPointerCancel={handleSvPointerUp}
            className="relative h-[132px] w-full cursor-crosshair overflow-hidden rounded-lg border border-black/10 select-none touch-none"
            style={{
              backgroundColor: `hsl(${hsv.h}, 100%, 50%)`,
            }}
          >
            <div
              aria-hidden="true"
              className="pointer-events-none absolute inset-0"
              style={{
                background: 'linear-gradient(to right, #ffffff, rgba(255,255,255,0))',
              }}
            />
            <div
              aria-hidden="true"
              className="pointer-events-none absolute inset-0"
              style={{
                background: 'linear-gradient(to top, #000000, rgba(0,0,0,0))',
              }}
            />
            <div
              aria-hidden="true"
              className="pointer-events-none absolute h-3.5 w-3.5 -translate-x-1/2 -translate-y-1/2 rounded-full border-2 border-white shadow-[0_0_0_1px_rgba(0,0,0,0.25),0_1px_3px_rgba(0,0,0,0.35)]"
              style={{
                left: `${hsv.s}%`,
                top: `${100 - hsv.v}%`,
                backgroundColor: currentThumbColor,
              }}
            />
          </div>

          {/* 吸管 + 彩虹色相滑块 */}
          <div className="mt-2.5 flex items-center gap-2">
            {canEyeDrop && (
              <button
                type="button"
                title="屏幕吸管取色"
                disabled={pickingEyeDropper}
                onClick={() => void handleEyeDrop()}
                className="flex h-6 w-6 shrink-0 items-center justify-center rounded-md text-[var(--fg-secondary)] transition-colors hover:bg-[var(--bg-hover)] hover:text-[var(--fg-primary)] cursor-pointer disabled:opacity-50"
              >
                <Pipette className="h-3.5 w-3.5" />
              </button>
            )}
            <div
              ref={hueBarRef}
              onPointerDown={handleHuePointerDown}
              onPointerMove={handleHuePointerMove}
              onPointerUp={handleHuePointerUp}
              onPointerCancel={handleHuePointerUp}
              className="relative flex h-4 flex-1 cursor-pointer items-center select-none touch-none"
            >
              <div
                className="h-2.5 w-full rounded-sm"
                style={{
                  background:
                    'linear-gradient(to right, #FF0000 0%, #FFFF00 17%, #00FF00 33%, #00FFFF 50%, #0000FF 67%, #FF00FF 83%, #FF0000 100%)',
                }}
              />
              <div
                aria-hidden="true"
                className="pointer-events-none absolute top-1/2 h-3.5 w-2.5 -translate-x-1/2 -translate-y-1/2 rounded-[3px] border border-black/20 bg-white shadow-sm"
                style={{ left: `${(hsv.h / 360) * 100}%` }}
              />
            </div>
          </div>

          {/* HEX + R G B 输入行 */}
          <div className="mt-2.5 grid grid-cols-[1.75fr_1fr_1fr_1fr] gap-1.5">
            <div>
              <div className="mb-1 text-center text-[10px] font-medium text-[var(--fg-secondary)]">
                HEX
              </div>
              <input
                type="text"
                value={hexDraft}
                maxLength={7}
                spellCheck={false}
                onFocus={() => {
                  inputFocusedRef.current = true;
                  cancelClosePicker();
                }}
                onBlur={() => {
                  inputFocusedRef.current = false;
                }}
                onChange={(e) => handleHexInputChange(e.target.value)}
                className="h-7 w-full rounded-md border border-[var(--border-subtle)] bg-[var(--bg-surface)] px-1 text-center font-mono text-[11px] uppercase text-[var(--fg-primary)] outline-none transition-colors focus:border-[var(--accent)]"
              />
            </div>
            {(['r', 'g', 'b'] as const).map((ch) => (
              <div key={ch}>
                <div className="mb-1 text-center text-[10px] font-medium uppercase text-[var(--fg-secondary)]">
                  {ch}
                </div>
                <input
                  type="text"
                  inputMode="numeric"
                  value={rgbDraft[ch]}
                  maxLength={3}
                  onFocus={() => {
                    inputFocusedRef.current = true;
                    cancelClosePicker();
                  }}
                  onBlur={() => {
                    inputFocusedRef.current = false;
                  }}
                  onChange={(e) => handleRgbInputChange(ch, e.target.value)}
                  className="h-7 w-full rounded-md border border-[var(--border-subtle)] bg-[var(--bg-surface)] px-0.5 text-center font-mono text-[11px] text-[var(--fg-primary)] outline-none transition-colors focus:border-[var(--accent)]"
                />
              </div>
            ))}
          </div>
        </div>
      )}
    </div>
  );
};
