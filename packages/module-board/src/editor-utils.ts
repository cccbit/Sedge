import { t } from '@sedge/i18n';
import type { BoardImageExportPrefs, BoardPdfExportPrefs } from './BoardExportDialog';
import { HIGHLIGHTER_COLOR_PRESETS, PEN_COLOR_PRESETS } from './model';
import { VALID_SHAPE_VARIANT_SET } from './shapes';
import type { BoardShapeVariant, ConnectorRouting } from './types';

export type BrushToolId = 'pen' | 'highlighter' | 'eraser';

export interface PersistedBoardToolDefaults {
  shapeVariant: BoardShapeVariant;
  connectorRouting: ConnectorRouting;
  connectorPlainLine?: boolean;
  brushTool: BrushToolId;
  penColor: string;
  highlighterColor: string;
  penWidth: number;
}

export const BOARD_TOOL_DEFAULTS_STORAGE_KEY = 'sedge:board:tool-defaults:v1';
export const BOARD_IMAGE_EXPORT_PREFS_KEY = 'sedge:board:export-image-prefs:v1';
export const BOARD_PDF_EXPORT_PREFS_KEY = 'sedge:board:export-pdf-prefs:v1';
export const BOARD_QUICK_CREATE_STORAGE_KEY = 'sedge:board:quick-create-open:v1';
export const BOARD_CUSTOM_COLORS_STORAGE_KEY = 'sedge:board:custom-colors:v1';
export const MAX_BOARD_CUSTOM_COLORS = 14;

const VALID_CONNECTOR_ROUTINGS = new Set<ConnectorRouting>([
  'orthogonal',
  'orthogonal-sharp',
  'curve',
  'straight',
]);
const VALID_BRUSH_TOOLS = new Set<BrushToolId>(['pen', 'highlighter', 'eraser']);

export function loadBoardToolDefaults(): PersistedBoardToolDefaults {
  const fallback: PersistedBoardToolDefaults = {
    shapeVariant: 'rounded-rect',
    connectorRouting: 'orthogonal',
    brushTool: 'pen',
    penColor: PEN_COLOR_PRESETS[0]!.stroke,
    highlighterColor: HIGHLIGHTER_COLOR_PRESETS[0]!.stroke,
    penWidth: 3,
  };
  if (typeof window === 'undefined') return fallback;
  try {
    const raw = window.localStorage.getItem(BOARD_TOOL_DEFAULTS_STORAGE_KEY);
    if (!raw) return fallback;
    const parsed = JSON.parse(raw) as Partial<PersistedBoardToolDefaults>;
    return {
      shapeVariant:
        parsed.shapeVariant && VALID_SHAPE_VARIANT_SET.has(parsed.shapeVariant)
          ? parsed.shapeVariant
          : fallback.shapeVariant,
      connectorRouting:
        parsed.connectorRouting && VALID_CONNECTOR_ROUTINGS.has(parsed.connectorRouting)
          ? parsed.connectorRouting
          : fallback.connectorRouting,
      connectorPlainLine: Boolean(parsed.connectorPlainLine),
      brushTool:
        parsed.brushTool && VALID_BRUSH_TOOLS.has(parsed.brushTool)
          ? parsed.brushTool
          : fallback.brushTool,
      penColor:
        typeof parsed.penColor === 'string' && parsed.penColor ? parsed.penColor : fallback.penColor,
      highlighterColor:
        typeof parsed.highlighterColor === 'string' && parsed.highlighterColor
          ? parsed.highlighterColor
          : fallback.highlighterColor,
      penWidth:
        typeof parsed.penWidth === 'number' && Number.isFinite(parsed.penWidth) && parsed.penWidth > 0
          ? parsed.penWidth
          : fallback.penWidth,
    };
  } catch {
    return fallback;
  }
}

export function loadBoardQuickCreateOpen(): boolean {
  try {
    const raw = localStorage.getItem(BOARD_QUICK_CREATE_STORAGE_KEY);
    if (raw === '0' || raw === 'false') return false;
    return true;
  } catch {
    return true;
  }
}

export function loadBoardImageExportPrefs(): BoardImageExportPrefs {
  const fallback: BoardImageExportPrefs = {
    format: 'png',
    scope: 'all',
    background: 'white',
    includeGrid: false,
    embedSceneData: false,
    scale: 2,
    padding: 32,
  };
  try {
    const raw = localStorage.getItem(BOARD_IMAGE_EXPORT_PREFS_KEY);
    if (!raw) return fallback;
    const p = JSON.parse(raw) as Partial<BoardImageExportPrefs>;
    const rawBg = p.background as string | undefined;
    return {
      format: p.format === 'svg' ? 'svg' : 'png',
      scope: p.scope === 'selection' || p.scope === 'viewport' ? p.scope : 'all',
      background:
        rawBg === 'transparent'
          ? 'transparent'
          : rawBg === 'dark' || rawBg === 'theme'
            ? 'dark'
            : 'white',
      includeGrid: Boolean(p.includeGrid),
      embedSceneData: Boolean(p.embedSceneData),
      scale: p.scale === 1 || p.scale === 3 || p.scale === 4 ? p.scale : 2,
      padding: p.padding === 0 || p.padding === 16 || p.padding === 64 ? p.padding : 32,
    };
  } catch {
    return fallback;
  }
}

export function loadBoardPdfExportPrefs(): BoardPdfExportPrefs {
  const fallback: BoardPdfExportPrefs = {
    scope: 'all',
    pageSize: 'fit',
    background: 'white',
    includeGrid: false,
    scale: 2,
    padding: 32,
  };
  try {
    const raw = localStorage.getItem(BOARD_PDF_EXPORT_PREFS_KEY);
    if (!raw) return fallback;
    const p = JSON.parse(raw) as Partial<BoardPdfExportPrefs>;
    const rawBg = p.background as string | undefined;
    return {
      scope: p.scope === 'selection' || p.scope === 'viewport' ? p.scope : 'all',
      pageSize:
        p.pageSize === 'a4-landscape' || p.pageSize === 'a4-portrait' ? p.pageSize : 'fit',
      background: rawBg === 'dark' || rawBg === 'theme' ? 'dark' : 'white',
      includeGrid: Boolean(p.includeGrid),
      scale: p.scale === 1 || p.scale === 3 ? p.scale : 2,
      padding: p.padding === 0 || p.padding === 16 || p.padding === 64 ? p.padding : 32,
    };
  } catch {
    return fallback;
  }
}

export function normalizeAngleDeg(deg: number): number {
  return ((deg % 360) + 360) % 360;
}

export function getElementVisualCenter(el: {
  x: number;
  y: number;
  width: number;
  height: number;
  rotation?: number;
}): { x: number; y: number } {
  const rad = ((el.rotation ?? 0) * Math.PI) / 180;
  const cos = Math.cos(rad);
  const sin = Math.sin(rad);
  const hw = el.width / 2;
  const hh = el.height / 2;
  return {
    x: el.x + hw * cos - hh * sin,
    y: el.y + hw * sin + hh * cos,
  };
}

export function getElementRotatedCorners(el: {
  x: number;
  y: number;
  width: number;
  height: number;
  rotation?: number;
}): Array<{ x: number; y: number }> {
  const rad = ((el.rotation ?? 0) * Math.PI) / 180;
  const cos = Math.cos(rad);
  const sin = Math.sin(rad);
  const w = el.width;
  const h = el.height;
  return [
    { x: el.x, y: el.y },
    { x: el.x + w * cos, y: el.y + w * sin },
    { x: el.x + w * cos - h * sin, y: el.y + w * sin + h * cos },
    { x: el.x - h * sin, y: el.y + h * cos },
  ];
}

export function positionFromCenterAndRotation(
  cx: number,
  cy: number,
  width: number,
  height: number,
  rotationDeg: number
): { x: number; y: number } {
  const rad = (rotationDeg * Math.PI) / 180;
  const cos = Math.cos(rad);
  const sin = Math.sin(rad);
  const hw = width / 2;
  const hh = height / 2;
  return {
    x: cx - hw * cos + hh * sin,
    y: cy - hw * sin - hh * cos,
  };
}

export function getRotateCursorCss(angleDeg: number): string {
  const rot = Math.round(angleDeg);
  const svg = `<svg xmlns="http://www.w3.org/2000/svg" width="24" height="24" viewBox="0 0 24 24"><g transform="rotate(${rot} 12 12)"><path d="M6.5 11.5 A6.5 6.5 0 0 1 13 5" fill="none" stroke="#ffffff" stroke-width="4" stroke-linecap="round"/><path d="M4.2 10.2 L6.5 13.8 L9.1 10.6 M12.2 2.7 L15.6 5.1 L12.4 7.7" fill="none" stroke="#ffffff" stroke-width="3.6" stroke-linecap="round" stroke-linejoin="round"/><path d="M6.5 11.5 A6.5 6.5 0 0 1 13 5" fill="none" stroke="#1e293b" stroke-width="2" stroke-linecap="round"/><path d="M4.2 10.2 L6.5 13.8 L9.1 10.6 M12.2 2.7 L15.6 5.1 L12.4 7.7" fill="none" stroke="#1e293b" stroke-width="1.8" stroke-linecap="round" stroke-linejoin="round"/></g></svg>`;
  return `url("data:image/svg+xml,${encodeURIComponent(svg)}") 12 12, grab`;
}

export interface BoardLinkValidationResult {
  readonly valid: boolean;
  readonly normalizedUrl?: string;
  readonly error?: string;
}

function isValidHostname(hostname: string): boolean {
  if (!hostname) return false;
  if (hostname === 'localhost') return true;
  // IPv6 bracketed
  if (hostname.startsWith('[') && hostname.endsWith(']')) return hostname.length > 2;
  // IPv4
  if (/^\d{1,3}(\.\d{1,3}){3}$/.test(hostname)) {
    return hostname.split('.').every((seg) => {
      const n = Number(seg);
      return Number.isInteger(n) && n >= 0 && n <= 255;
    });
  }
  // 常规域名：至少包含一个点、不含连续点、标签合法、TLD 至少 2 位字母或 xn--
  if (!hostname.includes('.') || hostname.startsWith('.') || hostname.endsWith('.') || hostname.includes('..')) {
    return false;
  }
  const labels = hostname.split('.');
  const tld = labels[labels.length - 1] ?? '';
  if (!/^(?:[a-zA-Z]{2,}|xn--[a-zA-Z0-9-]{2,})$/.test(tld)) {
    return false;
  }
  return labels.every(
    (label) => label.length > 0 && label.length <= 63 && /^[a-zA-Z0-9](?:[a-zA-Z0-9-]*[a-zA-Z0-9])?$/.test(label)
  );
}

/** 校验白板文本超链接规则（支持 http/https/mailto/tel 与省略协议的合法域名，拒绝危险协议与非法格式） */
export function validateBoardLinkUrl(raw: string): BoardLinkValidationResult {
  const trimmed = raw.trim();
  if (!trimmed) {
    return { valid: false, error: t('board:validation.enterUrl') };
  }
  if (/\s/.test(trimmed)) {
    return { valid: false, error: t('board:validation.noSpaces') };
  }

  const schemeMatch = trimmed.match(/^([a-zA-Z][a-zA-Z0-9+.-]*):/);
  if (schemeMatch) {
    const scheme = schemeMatch[1]!.toLowerCase();
    if (scheme === 'mailto') {
      const addr = trimmed.slice('mailto:'.length);
      if (/^[^\s@]+@[^\s@]+\.[^\s@]{2,}$/.test(addr)) {
        return { valid: true, normalizedUrl: trimmed };
      }
      return { valid: false, error: t('board:validation.invalidMailto') };
    }
    if (scheme === 'tel') {
      const num = trimmed.slice('tel:'.length);
      if (/^[+\d()\-]{3,}$/.test(num)) {
        return { valid: true, normalizedUrl: trimmed };
      }
      return { valid: false, error: t('board:validation.invalidTel') };
    }
    if (scheme !== 'http' && scheme !== 'https') {
      return { valid: false, error: t('board:validation.unsupportedProtocol') };
    }
    if (!/^https?:\/\//i.test(trimmed)) {
      return { valid: false, error: t('board:validation.invalidUrl') };
    }
    try {
      const parsed = new URL(trimmed);
      if (!isValidHostname(parsed.hostname)) {
        return { valid: false, error: t('board:validation.invalidDomainOrIp') };
      }
      return { valid: true, normalizedUrl: trimmed };
    } catch {
      return { valid: false, error: t('board:validation.invalidFormat') };
    }
  }

  // 无协议时按 https:// 校验合法域名/主机
  if (trimmed.startsWith('//') || trimmed.includes('://')) {
    return { valid: false, error: t('board:validation.invalidFormat') };
  }
  try {
    const parsed = new URL(`https://${trimmed}`);
    if (!isValidHostname(parsed.hostname)) {
      return { valid: false, error: t('board:validation.invalidUrl') };
    }
    return { valid: true, normalizedUrl: trimmed };
  } catch {
    return { valid: false, error: t('board:validation.invalidFormat') };
  }
}

/** 规范化并打开白板超链接（桌面端通过 Tauri open_external_url 调起系统浏览器，Web 端回退 window.open） */
export function openBoardLinkUrl(raw: string): boolean {
  const checked = validateBoardLinkUrl(raw);
  if (!checked.valid || !checked.normalizedUrl) return false;
  const url = /^[a-zA-Z][a-zA-Z0-9+.-]*:/.test(checked.normalizedUrl)
    ? checked.normalizedUrl
    : `https://${checked.normalizedUrl}`;

  if (typeof window !== 'undefined') {
    const tauriInternals = (
      window as unknown as {
        __TAURI_INTERNALS__?: {
          invoke?: (cmd: string, args?: Record<string, unknown>) => Promise<unknown>;
        };
      }
    ).__TAURI_INTERNALS__;

    if (typeof tauriInternals?.invoke === 'function') {
      void tauriInternals.invoke('open_external_url', { url }).catch(() => {
        window.open(url, '_blank', 'noopener,noreferrer');
      });
      return true;
    }

    window.open(url, '_blank', 'noopener,noreferrer');
  }
  return true;
}

/** 规范化自定义十六进制颜色（支持 #RGB / #RRGGBB / RGB / RRGGBB），非法返回 null */
export function normalizeCustomHexColor(input: string): string | null {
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

/** 读取本地持久化的白板自定义颜色列表 */
export function loadBoardCustomColors(): string[] {
  if (typeof window === 'undefined') return [];
  try {
    let raw = window.localStorage.getItem(BOARD_CUSTOM_COLORS_STORAGE_KEY);
    if (!raw) {
      // 兼容旧存储键自动迁移，防止已保存的自定义颜色丢失
      const legacy = window.localStorage.getItem('sedge:canvas:custom-colors:v1');
      if (legacy) {
        raw = legacy;
        window.localStorage.setItem(BOARD_CUSTOM_COLORS_STORAGE_KEY, legacy);
      }
    }
    if (!raw) return [];
    const parsed = JSON.parse(raw);
    if (!Array.isArray(parsed)) return [];
    const result: string[] = [];
    const seen = new Set<string>();
    for (const item of parsed) {
      if (typeof item !== 'string') continue;
      const normalized = normalizeCustomHexColor(item);
      if (normalized && !seen.has(normalized)) {
        seen.add(normalized);
        result.push(normalized);
        if (result.length >= MAX_BOARD_CUSTOM_COLORS) break;
      }
    }
    return result;
  } catch {
    return [];
  }
}

/** 持久化白板自定义颜色列表 */
export function saveBoardCustomColors(colors: readonly string[]): void {
  if (typeof window === 'undefined') return;
  try {
    window.localStorage.setItem(BOARD_CUSTOM_COLORS_STORAGE_KEY, JSON.stringify(colors));
  } catch {
    // 忽略 localStorage 不可用或配额异常
  }
}

/** 向自定义颜色列表追加一个颜色（自动去重并限制上限） */
export function addBoardCustomColor(colors: readonly string[], rawColor: string): string[] {
  const normalized = normalizeCustomHexColor(rawColor);
  if (!normalized) return [...colors];
  const filtered = colors.filter((c) => c.toUpperCase() !== normalized);
  const next = [...filtered, normalized];
  if (next.length > MAX_BOARD_CUSTOM_COLORS) {
    return next.slice(next.length - MAX_BOARD_CUSTOM_COLORS);
  }
  return next;
}

/** 从自定义颜色列表中删除指定颜色 */
export function removeBoardCustomColor(colors: readonly string[], targetColor: string): string[] {
  const target = targetColor.trim().toUpperCase();
  return colors.filter((c) => c.toUpperCase() !== target);
}

export interface ParsedBoardRgba {
  readonly r: number;
  readonly g: number;
  readonly b: number;
  readonly a: number;
}

/** 解析 #RGB / #RRGGBB / #RRGGBBAA / rgb() / rgba() 颜色为 RGBA；transparent 或非法返回 null */
export function parseBoardColor(color?: string | null): ParsedBoardRgba | null {
  if (!color) return null;
  const trimmed = color.trim();
  if (!trimmed || trimmed.toLowerCase() === 'transparent') return null;

  if (trimmed.startsWith('#')) {
    const raw = trimmed.slice(1);
    if (/^[0-9a-fA-F]{3}$/.test(raw)) {
      return {
        r: parseInt(raw[0]! + raw[0]!, 16),
        g: parseInt(raw[1]! + raw[1]!, 16),
        b: parseInt(raw[2]! + raw[2]!, 16),
        a: 1,
      };
    }
    if (/^[0-9a-fA-F]{6}$/.test(raw)) {
      return {
        r: parseInt(raw.slice(0, 2), 16),
        g: parseInt(raw.slice(2, 4), 16),
        b: parseInt(raw.slice(4, 6), 16),
        a: 1,
      };
    }
    if (/^[0-9a-fA-F]{8}$/.test(raw)) {
      return {
        r: parseInt(raw.slice(0, 2), 16),
        g: parseInt(raw.slice(2, 4), 16),
        b: parseInt(raw.slice(4, 6), 16),
        a: Math.round((parseInt(raw.slice(6, 8), 16) / 255) * 100) / 100,
      };
    }
    return null;
  }

  const rgbaMatch = trimmed.match(
    /^rgba?\(\s*(\d+(?:\.\d+)?)\s*,\s*(\d+(?:\.\d+)?)\s*,\s*(\d+(?:\.\d+)?)(?:\s*,\s*(\d*(?:\.\d+)?))?\s*\)$/i
  );
  if (rgbaMatch) {
    const r = Math.min(255, Math.max(0, Math.round(Number(rgbaMatch[1]))));
    const g = Math.min(255, Math.max(0, Math.round(Number(rgbaMatch[2]))));
    const b = Math.min(255, Math.max(0, Math.round(Number(rgbaMatch[3]))));
    const rawA = rgbaMatch[4] !== undefined ? Number(rgbaMatch[4]) : 1;
    const a = Number.isFinite(rawA) ? Math.min(1, Math.max(0, Math.round(rawA * 100) / 100)) : 1;
    return { r, g, b, a };
  }

  return null;
}

/** 将 RGB (0-255) 格式化为大写 #RRGGBB */
export function rgbToHex(r: number, g: number, b: number): string {
  const clamp = (n: number) => Math.min(255, Math.max(0, Math.round(n)));
  const toHex = (n: number) => clamp(n).toString(16).padStart(2, '0').toUpperCase();
  return `#${toHex(r)}${toHex(g)}${toHex(b)}`;
}

/** 将 RGBA 格式化为颜色字符串：不透明度为 1 时输出 #RRGGBB，否则输出 rgba(r, g, b, a) */
export function formatBoardColor(r: number, g: number, b: number, a = 1): string {
  const cr = Math.min(255, Math.max(0, Math.round(r)));
  const cg = Math.min(255, Math.max(0, Math.round(g)));
  const cb = Math.min(255, Math.max(0, Math.round(b)));
  const ca = Math.min(1, Math.max(0, Math.round(a * 100) / 100));
  if (ca >= 1) return rgbToHex(cr, cg, cb);
  return `rgba(${cr}, ${cg}, ${cb}, ${ca})`;
}

/** 为已有颜色应用不透明度（0..1）；若原色为 transparent 则保持 transparent */
export function applyAlphaToBoardColor(color: string, alpha: number): string {
  const parsed = parseBoardColor(color);
  if (!parsed) return 'transparent';
  return formatBoardColor(parsed.r, parsed.g, parsed.b, alpha);
}

/** RGB (0-255) 转 HSV (h: 0-360, s: 0-100, v: 0-100) */
export function rgbToHsv(r: number, g: number, b: number): { h: number; s: number; v: number } {
  const rn = Math.min(255, Math.max(0, r)) / 255;
  const gn = Math.min(255, Math.max(0, g)) / 255;
  const bn = Math.min(255, Math.max(0, b)) / 255;
  const max = Math.max(rn, gn, bn);
  const min = Math.min(rn, gn, bn);
  const d = max - min;

  let h = 0;
  if (d !== 0) {
    if (max === rn) {
      h = ((gn - bn) / d) % 6;
    } else if (max === gn) {
      h = (bn - rn) / d + 2;
    } else {
      h = (rn - gn) / d + 4;
    }
    h *= 60;
    if (h < 0) h += 360;
  }

  const s = max === 0 ? 0 : (d / max) * 100;
  const v = max * 100;
  return { h, s, v };
}

/** HSV (h: 0-360, s: 0-100, v: 0-100) 转 RGB (0-255) */
export function hsvToRgb(h: number, s: number, v: number): { r: number; g: number; b: number } {
  const hn = ((h % 360) + 360) % 360;
  const sn = Math.min(100, Math.max(0, s)) / 100;
  const vn = Math.min(100, Math.max(0, v)) / 100;
  const c = vn * sn;
  const x = c * (1 - Math.abs(((hn / 60) % 2) - 1));
  const m = vn - c;

  let r1 = 0;
  let g1 = 0;
  let b1 = 0;
  if (hn < 60) {
    r1 = c;
    g1 = x;
  } else if (hn < 120) {
    r1 = x;
    g1 = c;
  } else if (hn < 180) {
    g1 = c;
    b1 = x;
  } else if (hn < 240) {
    g1 = x;
    b1 = c;
  } else if (hn < 300) {
    r1 = x;
    b1 = c;
  } else {
    r1 = c;
    b1 = x;
  }

  return {
    r: Math.round((r1 + m) * 255),
    g: Math.round((g1 + m) * 255),
    b: Math.round((b1 + m) * 255),
  };
}
