export interface ParsedRgbaColor {
  readonly r: number;
  readonly g: number;
  readonly b: number;
  readonly a: number;
}

export const DEFAULT_MAX_CUSTOM_COLORS = 14;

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

/** 读取本地持久化的自定义颜色列表 */
export function loadCustomColors(
  storageKey: string,
  options: { legacyStorageKey?: string; maxCount?: number } = {}
): string[] {
  if (typeof window === 'undefined') return [];
  const maxCount = options.maxCount ?? DEFAULT_MAX_CUSTOM_COLORS;
  try {
    let raw = window.localStorage.getItem(storageKey);
    if (!raw && options.legacyStorageKey) {
      const legacy = window.localStorage.getItem(options.legacyStorageKey);
      if (legacy) {
        raw = legacy;
        window.localStorage.setItem(storageKey, legacy);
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
        if (result.length >= maxCount) break;
      }
    }
    return result;
  } catch {
    return [];
  }
}

/** 持久化自定义颜色列表 */
export function saveCustomColors(storageKey: string, colors: readonly string[]): void {
  if (typeof window === 'undefined') return;
  try {
    window.localStorage.setItem(storageKey, JSON.stringify(colors));
  } catch {
    // 忽略 localStorage 不可用或配额异常
  }
}

/** 向自定义颜色列表追加一个颜色（自动去重并限制上限） */
export function addCustomColor(
  colors: readonly string[],
  rawColor: string,
  maxCount = DEFAULT_MAX_CUSTOM_COLORS
): string[] {
  const normalized = normalizeCustomHexColor(rawColor);
  if (!normalized) return [...colors];
  const filtered = colors.filter((c) => c.toUpperCase() !== normalized);
  const next = [...filtered, normalized];
  if (next.length > maxCount) {
    return next.slice(next.length - maxCount);
  }
  return next;
}

/** 从自定义颜色列表中删除指定颜色 */
export function removeCustomColor(colors: readonly string[], targetColor: string): string[] {
  const target = targetColor.trim().toUpperCase();
  return colors.filter((c) => c.toUpperCase() !== target);
}

/** 解析 #RGB / #RRGGBB / #RRGGBBAA / rgb() / rgba() 颜色为 RGBA；transparent 或非法返回 null */
export function parseCssColor(color?: string | null): ParsedRgbaColor | null {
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
export function formatCssColor(r: number, g: number, b: number, a = 1): string {
  const cr = Math.min(255, Math.max(0, Math.round(r)));
  const cg = Math.min(255, Math.max(0, Math.round(g)));
  const cb = Math.min(255, Math.max(0, Math.round(b)));
  const ca = Math.min(1, Math.max(0, Math.round(a * 100) / 100));
  if (ca >= 1) return rgbToHex(cr, cg, cb);
  return `rgba(${cr}, ${cg}, ${cb}, ${ca})`;
}

/** 为已有颜色应用不透明度（0..1）；若原色为 transparent 则保持 transparent */
export function applyAlphaToCssColor(color: string, alpha: number): string {
  const parsed = parseCssColor(color);
  if (!parsed) return 'transparent';
  return formatCssColor(parsed.r, parsed.g, parsed.b, alpha);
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
