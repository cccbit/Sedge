import React, { useEffect, useLayoutEffect, useRef, useState } from 'react';
import { Pipette, Plus, X } from 'lucide-react';
import { useTranslation } from '@sedge/i18n';

const CUSTOM_COLORS_STORAGE_KEY = 'sedge:mindmap:custom-colors:v1';
const MAX_CUSTOM_COLORS = 14;
const DEFAULT_RGB = { r: 76, g: 130, b: 219 };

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

export function normalizeHexColor(input: string): string | null {
  const trimmed = input.trim();
  if (!trimmed) return null;
  const raw = trimmed.startsWith('#') ? trimmed.slice(1) : trimmed;
  if (/^[0-9a-fA-F]{3}$/.test(raw)) {
    const expanded = raw
      .split('')
      .map((ch) => ch + ch)
      .join('');
    return `#${expanded.toUpperCase()}`;
  }
  if (/^[0-9a-fA-F]{6}$/.test(raw)) {
    return `#${raw.toUpperCase()}`;
  }
  return null;
}

function parseHexRgb(color?: string | null): { r: number; g: number; b: number } | null {
  const norm = color ? normalizeHexColor(color) : null;
  if (!norm) return null;
  return {
    r: parseInt(norm.slice(1, 3), 16),
    g: parseInt(norm.slice(3, 5), 16),
    b: parseInt(norm.slice(5, 7), 16),
  };
}

function rgbToHex(r: number, g: number, b: number): string {
  const clamp = (n: number) => Math.min(255, Math.max(0, Math.round(n)));
  const toHex = (n: number) => clamp(n).toString(16).padStart(2, '0').toUpperCase();
  return `#${toHex(r)}${toHex(g)}${toHex(b)}`;
}

function rgbToHsv(r: number, g: number, b: number): { h: number; s: number; v: number } {
  const rn = Math.min(255, Math.max(0, r)) / 255;
  const gn = Math.min(255, Math.max(0, g)) / 255;
  const bn = Math.min(255, Math.max(0, b)) / 255;
  const max = Math.max(rn, gn, bn);
  const min = Math.min(rn, gn, bn);
  const d = max - min;

  let h = 0;
  if (d !== 0) {
    if (max === rn) h = ((gn - bn) / d) % 6;
    else if (max === gn) h = (bn - rn) / d + 2;
    else h = (rn - gn) / d + 4;
    h *= 60;
    if (h < 0) h += 360;
  }
  const s = max === 0 ? 0 : (d / max) * 100;
  const v = max * 100;
  return { h, s, v };
}

function hsvToRgb(h: number, s: number, v: number): { r: number; g: number; b: number } {
  const hn = ((h % 360) + 360) % 360;
  const sn = Math.min(100, Math.max(0, s)) / 100;
  const vn = Math.min(100, Math.max(0, v)) / 100;
  const c = vn * sn;
  const x = c * (1 - Math.abs(((hn / 60) % 2) - 1));
  const m = vn - c;

  let r1 = 0;
  let g1 = 0;
  let b1 = 0;
  if (hn < 60) [r1, g1, b1] = [c, x, 0];
  else if (hn < 120) [r1, g1, b1] = [x, c, 0];
  else if (hn < 180) [r1, g1, b1] = [0, c, x];
  else if (hn < 240) [r1, g1, b1] = [0, x, c];
  else if (hn < 300) [r1, g1, b1] = [x, 0, c];
  else [r1, g1, b1] = [c, 0, x];

  return {
    r: Math.round((r1 + m) * 255),
    g: Math.round((g1 + m) * 255),
    b: Math.round((b1 + m) * 255),
  };
}

export function loadMindmapCustomColors(): string[] {
  try {
    if (typeof localStorage === 'undefined') return [];
    const raw = localStorage.getItem(CUSTOM_COLORS_STORAGE_KEY);
    if (!raw) return [];
    const parsed = JSON.parse(raw);
    if (!Array.isArray(parsed)) return [];
    const seen = new Set<string>();
    const out: string[] = [];
    for (const item of parsed) {
      if (typeof item !== 'string') continue;
      const norm = normalizeHexColor(item);
      if (!norm || seen.has(norm)) continue;
      seen.add(norm);
      out.push(norm);
      if (out.length >= MAX_CUSTOM_COLORS) break;
    }
    return out;
  } catch {
    return [];
  }
}

export function saveMindmapCustomColors(colors: readonly string[]): void {
  try {
    if (typeof localStorage === 'undefined') return;
    localStorage.setItem(CUSTOM_COLORS_STORAGE_KEY, JSON.stringify(colors.slice(0, MAX_CUSTOM_COLORS)));
  } catch {
    // 忽略受限存储环境异常
  }
}

export interface MindmapCustomColorSectionProps {
  readonly customColors: readonly string[];
  readonly activeColor?: string;
  readonly columns?: number;
  readonly swatchShape?: 'circle' | 'rounded';
  readonly isPickerOpen: boolean;
  readonly onPickerOpenChange: (open: boolean) => void;
  readonly onDraggingChange?: (dragging: boolean) => void;
  readonly onApplyColor: (hex: string) => void;
  readonly onCommitCustomColor: (hex: string) => void;
  readonly onDeleteColor: (hex: string) => void;
}

/**
 * 套用白板自定义颜色区块做法：
 * - 自定义色块列表 + 右侧「编辑 / 完成」切换删除
 * - 点击 `+` 在旁侧浮出实时取色器（SV 二维色板 + 屏幕吸管 + 彩虹色相条 + HEX/R/G/B 输入）
 */
export const MindmapCustomColorSection: React.FC<MindmapCustomColorSectionProps> = ({
  customColors,
  activeColor,
  columns = 4,
  swatchShape = 'rounded',
  isPickerOpen,
  onPickerOpenChange,
  onDraggingChange,
  onApplyColor,
  onCommitCustomColor,
  onDeleteColor,
}) => {
  const { t } = useTranslation('mindmap');
  const sectionRef = useRef<HTMLDivElement | null>(null);
  const pickerPanelRef = useRef<HTMLDivElement | null>(null);
  const addBtnRef = useRef<HTMLButtonElement | null>(null);
  const svBoxRef = useRef<HTMLDivElement | null>(null);
  const hueBarRef = useRef<HTMLDivElement | null>(null);
  const draggingKindRef = useRef<'sv' | 'hue' | null>(null);
  const latestHexRef = useRef<string>(rgbToHex(DEFAULT_RGB.r, DEFAULT_RGB.g, DEFAULT_RGB.b));
  const hasPickedColorRef = useRef(false);
  const prevPickerOpenRef = useRef(isPickerOpen);
  const onCommitCustomColorRef = useRef(onCommitCustomColor);
  onCommitCustomColorRef.current = onCommitCustomColor;

  const commitPendingPickedColor = () => {
    if (!hasPickedColorRef.current) return;
    hasPickedColorRef.current = false;
    onCommitCustomColorRef.current(latestHexRef.current);
  };

  const closePickerAndCommit = () => {
    commitPendingPickedColor();
    setPreviewPickedHex(null);
    onPickerOpenChange(false);
  };

  const parsedActive = parseHexRgb(activeColor);
  const activeHex = parsedActive ? rgbToHex(parsedActive.r, parsedActive.g, parsedActive.b) : null;

  const [sidePlacement, setSidePlacement] = useState<'left' | 'right'>('left');
  const [isEditingColors, setIsEditingColors] = useState(false);
  const [previewPickedHex, setPreviewPickedHex] = useState<string | null>(null);
  const [pickingEyeDropper, setPickingEyeDropper] = useState(false);

  const [hsv, setHsv] = useState<{ h: number; s: number; v: number }>(() => {
    const seed = parsedActive ?? DEFAULT_RGB;
    return rgbToHsv(seed.r, seed.g, seed.b);
  });
  const hsvRef = useRef(hsv);
  hsvRef.current = hsv;

  const [hexDraft, setHexDraft] = useState<string>(
    () => activeHex ?? rgbToHex(DEFAULT_RGB.r, DEFAULT_RGB.g, DEFAULT_RGB.b)
  );
  const [rgbDraft, setRgbDraft] = useState<{ r: string; g: string; b: string }>(() => {
    const seed = parsedActive ?? DEFAULT_RGB;
    return { r: String(seed.r), g: String(seed.g), b: String(seed.b) };
  });

  const canEyeDrop = Boolean(getEyeDropperCtor());

  useEffect(() => {
    if (customColors.length === 0 && isEditingColors) {
      setIsEditingColors(false);
    }
  }, [customColors.length, isEditingColors]);

  useEffect(
    () => () => {
      commitPendingPickedColor();
    },
    []
  );

  useEffect(() => {
    if (!isPickerOpen) return;
    const onOutsideMouseDown = (e: MouseEvent) => {
      if (draggingKindRef.current || pickingEyeDropper) return;
      const target = e.target as Node | null;
      if (!target) return;
      if (pickerPanelRef.current?.contains(target) || addBtnRef.current?.contains(target)) {
        return;
      }
      closePickerAndCommit();
    };
    const onKeyDown = (e: KeyboardEvent) => {
      if (e.key === 'Escape') {
        e.stopPropagation();
        closePickerAndCommit();
      }
    };
    window.addEventListener('mousedown', onOutsideMouseDown, true);
    window.addEventListener('keydown', onKeyDown, true);
    return () => {
      window.removeEventListener('mousedown', onOutsideMouseDown, true);
      window.removeEventListener('keydown', onKeyDown, true);
    };
  }, [isPickerOpen, pickingEyeDropper]);

  useEffect(() => {
    if (prevPickerOpenRef.current && !isPickerOpen) {
      commitPendingPickedColor();
      setPreviewPickedHex(null);
    }
    prevPickerOpenRef.current = isPickerOpen;
  }, [isPickerOpen]);

  useLayoutEffect(() => {
    if (!isPickerOpen) return;
    hasPickedColorRef.current = false;
    setPreviewPickedHex(null);
    const seed = parseHexRgb(activeColor) ?? DEFAULT_RGB;
    const nextHsv = rgbToHsv(seed.r, seed.g, seed.b);
    const nextHex = rgbToHex(seed.r, seed.g, seed.b);
    hsvRef.current = nextHsv;
    setHsv(nextHsv);
    setHexDraft(nextHex);
    setRgbDraft({ r: String(seed.r), g: String(seed.g), b: String(seed.b) });
    latestHexRef.current = nextHex;

    const el = sectionRef.current;
    if (el) {
      const rect = el.getBoundingClientRect();
      setSidePlacement(rect.left >= 252 ? 'left' : 'right');
    }
  }, [isPickerOpen]);

  const applyFromRgb = (r: number, g: number, b: number) => {
    const hex = rgbToHex(r, g, b);
    latestHexRef.current = hex;
    hasPickedColorRef.current = true;
    setPreviewPickedHex(hex);
    setHexDraft(hex);
    setRgbDraft({ r: String(r), g: String(g), b: String(b) });
    onApplyColor(hex);
  };

  const updateSvFromClientPoint = (clientX: number, clientY: number) => {
    const box = svBoxRef.current;
    if (!box) return;
    const rect = box.getBoundingClientRect();
    if (rect.width <= 0 || rect.height <= 0) return;
    const s = Math.min(100, Math.max(0, ((clientX - rect.left) / rect.width) * 100));
    const v = Math.min(100, Math.max(0, (1 - (clientY - rect.top) / rect.height) * 100));
    const next = { h: hsvRef.current.h, s, v };
    hsvRef.current = next;
    setHsv(next);
    const { r, g, b } = hsvToRgb(next.h, next.s, next.v);
    applyFromRgb(r, g, b);
  };

  const handleSvPointerDown = (e: React.PointerEvent<HTMLDivElement>) => {
    e.preventDefault();
    e.stopPropagation();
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
  };

  const updateHueFromClientX = (clientX: number) => {
    const bar = hueBarRef.current;
    if (!bar) return;
    const rect = bar.getBoundingClientRect();
    if (rect.width <= 0) return;
    const h = Math.min(360, Math.max(0, ((clientX - rect.left) / rect.width) * 360));
    const next = { h, s: hsvRef.current.s, v: hsvRef.current.v };
    hsvRef.current = next;
    setHsv(next);
    const { r, g, b } = hsvToRgb(next.h, next.s, next.v);
    applyFromRgb(r, g, b);
  };

  const handleHuePointerDown = (e: React.PointerEvent<HTMLDivElement>) => {
    e.preventDefault();
    e.stopPropagation();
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
  };

  const handleEyeDrop = async () => {
    const EyeDropperCtor = getEyeDropperCtor();
    if (!EyeDropperCtor || pickingEyeDropper) return;
    setPickingEyeDropper(true);
    onDraggingChange?.(true);
    try {
      const eyeDropper = new EyeDropperCtor();
      const result = await eyeDropper.open();
      const parsed = parseHexRgb(result.sRGBHex);
      if (parsed) {
        const nextHsv = rgbToHsv(parsed.r, parsed.g, parsed.b);
        hsvRef.current = nextHsv;
        setHsv(nextHsv);
        applyFromRgb(parsed.r, parsed.g, parsed.b);
      }
    } catch {
      // 用户取消取色
    } finally {
      setPickingEyeDropper(false);
      onDraggingChange?.(false);
    }
  };

  const handleHexInputChange = (val: string) => {
    setHexDraft(val);
    const normalized = normalizeHexColor(val);
    if (!normalized) return;
    const parsed = parseHexRgb(normalized);
    if (!parsed) return;
    const nextHsv = rgbToHsv(parsed.r, parsed.g, parsed.b);
    hsvRef.current = nextHsv;
    setHsv(nextHsv);
    setRgbDraft({ r: String(parsed.r), g: String(parsed.g), b: String(parsed.b) });
    latestHexRef.current = normalized;
    hasPickedColorRef.current = true;
    setPreviewPickedHex(normalized);
    onApplyColor(normalized);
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
    const nextHsv = rgbToHsv(r, g, b);
    hsvRef.current = nextHsv;
    setHsv(nextHsv);
    const hex = rgbToHex(r, g, b);
    latestHexRef.current = hex;
    hasPickedColorRef.current = true;
    setPreviewPickedHex(hex);
    setHexDraft(hex);
    onApplyColor(hex);
  };

  const radiusCls = swatchShape === 'rounded' ? 'rounded-md' : 'rounded-full';
  const currentThumbRgb = hsvToRgb(hsv.h, hsv.s, hsv.v);
  const currentThumbColor = rgbToHex(currentThumbRgb.r, currentThumbRgb.g, currentThumbRgb.b);

  return (
    <div ref={sectionRef} className="relative">
      <div className="mt-2 border-t border-[var(--border-subtle)] pt-2">
        <div className="mb-1.5 flex items-center justify-between gap-1.5 px-0.5">
          <span className="min-w-0 truncate text-[11px] font-medium text-[var(--fg-secondary)]">
            {t('customColor.title')}
          </span>
          <button
            type="button"
            disabled={customColors.length === 0}
            onMouseDown={(e) => {
              e.preventDefault();
              e.stopPropagation();
            }}
            onClick={(e) => {
              e.stopPropagation();
              if (customColors.length === 0) return;
              setIsEditingColors((v) => !v);
            }}
            className={`shrink-0 whitespace-nowrap rounded px-1 py-0.5 text-[11px] font-medium transition-colors disabled:cursor-not-allowed disabled:opacity-40 cursor-pointer ${
              isEditingColors
                ? 'text-[var(--accent)] hover:bg-[var(--accent-soft)]'
                : 'text-[var(--fg-muted)] hover:bg-[var(--bg-hover)] hover:text-[var(--fg-primary)]'
            }`}
          >
            {isEditingColors ? t('customColor.done') : t('customColor.edit')}
          </button>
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
                  onClick={() => onApplyColor(hex)}
                  className={`h-6 w-full ${radiusCls} border transition-transform group-hover/swatch:scale-105 cursor-pointer ${
                    isActive
                      ? 'border-[var(--accent)] ring-2 ring-[var(--accent)]/45'
                      : 'border-black/15 dark:border-white/20'
                  }`}
                  style={{ backgroundColor: hex }}
                />
                {isEditingColors && (
                  <button
                    type="button"
                    title={t('customColor.deleteColor', { hex })}
                    aria-label={t('customColor.deleteColorAria', { hex })}
                    onMouseDown={(e) => {
                      e.preventDefault();
                      e.stopPropagation();
                    }}
                    onClick={(e) => {
                      e.preventDefault();
                      e.stopPropagation();
                      onDeleteColor(hex);
                    }}
                    className="pointer-events-none absolute -top-1.5 -right-1.5 z-10 flex h-3.5 w-3.5 items-center justify-center rounded-full border border-[var(--border-subtle)] bg-[var(--bg-elevated)] text-[var(--fg-secondary)] opacity-0 shadow-sm transition-all duration-100 hover:border-red-400/60 hover:bg-red-50 hover:text-red-500 group-hover/swatch:pointer-events-auto group-hover/swatch:opacity-100 cursor-pointer dark:hover:bg-red-950/60"
                  >
                    <X className="h-2.5 w-2.5 stroke-[2.5]" />
                  </button>
                )}
              </div>
            );
          })}

          {isPickerOpen &&
            previewPickedHex &&
            !customColors.some((c) => c.toUpperCase() === previewPickedHex.toUpperCase()) && (
              <div className="relative flex items-center justify-center">
                <div
                  title={t('customColor.currentPicked', { hex: previewPickedHex })}
                  className={`h-6 w-full ${radiusCls} border border-[var(--accent)] ring-2 ring-[var(--accent)]/45`}
                  style={{ backgroundColor: previewPickedHex }}
                />
              </div>
            )}

          <div className="flex items-center justify-center">
            <button
              ref={addBtnRef}
              type="button"
              title={isPickerOpen ? t('customColor.finishPicking') : t('customColor.addColor')}
              aria-label={isPickerOpen ? t('customColor.finishPicking') : t('customColor.addColor')}
              onMouseDown={(e) => {
                e.preventDefault();
                e.stopPropagation();
              }}
              onClick={(e) => {
                e.stopPropagation();
                if (isPickerOpen) {
                  closePickerAndCommit();
                } else {
                  onPickerOpenChange(true);
                }
              }}
              className={`h-6 w-full ${radiusCls} flex items-center justify-center border transition-colors cursor-pointer ${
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

      {/* 侧边悬浮实时取色面板 */}
      {isPickerOpen && (
        <div
          ref={pickerPanelRef}
          onMouseDown={(e) => e.stopPropagation()}
          onClick={(e) => e.stopPropagation()}
          className={`absolute top-0 z-50 w-[232px] rounded-xl border border-[var(--border-default)] bg-[var(--bg-elevated)] p-2.5 shadow-[var(--shadow-md)] ${
            sidePlacement === 'left' ? 'right-full mr-3.5' : 'left-full ml-3.5'
          }`}
        >
          {/* SV 二维色板 */}
          <div
            ref={svBoxRef}
            onPointerDown={handleSvPointerDown}
            onPointerMove={handleSvPointerMove}
            onPointerUp={handleSvPointerUp}
            onPointerCancel={handleSvPointerUp}
            className="relative h-[132px] w-full cursor-crosshair overflow-hidden rounded-lg border border-black/10 select-none touch-none"
            style={{ backgroundColor: `hsl(${hsv.h}, 100%, 50%)` }}
          >
            <div
              aria-hidden="true"
              className="pointer-events-none absolute inset-0"
              style={{ background: 'linear-gradient(to right, #ffffff, rgba(255,255,255,0))' }}
            />
            <div
              aria-hidden="true"
              className="pointer-events-none absolute inset-0"
              style={{ background: 'linear-gradient(to top, #000000, rgba(0,0,0,0))' }}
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

          {/* 吸管 + 色相条 */}
          <div className="mt-2.5 flex items-center gap-2">
            {canEyeDrop && (
              <button
                type="button"
                title={t('customColor.eyedropper')}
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
                onChange={(e) => handleHexInputChange(e.target.value)}
                className="selectable-text h-7 w-full rounded-md border border-[var(--border-subtle)] bg-[var(--bg-app)] px-1 text-center font-mono text-[11px] uppercase text-[var(--fg-primary)] outline-none transition-colors focus:border-[var(--accent)]"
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
                  onChange={(e) => handleRgbInputChange(ch, e.target.value)}
                  className="selectable-text h-7 w-full rounded-md border border-[var(--border-subtle)] bg-[var(--bg-app)] px-0.5 text-center font-mono text-[11px] text-[var(--fg-primary)] outline-none transition-colors focus:border-[var(--accent)]"
                />
              </div>
            ))}
          </div>
        </div>
      )}
    </div>
  );
};
