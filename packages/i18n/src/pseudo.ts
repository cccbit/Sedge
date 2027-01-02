/**
 * 分档伪本地化（Pseudo-localization）引擎（仅开发调试使用）
 *
 * 规则：
 * 1. 保留 `{{variable}}` 插值占位符原样不变，避免破坏 i18next 变量替换；
 * 2. 将英文字母映射为带重音的西文字符（同时保留空格以测试真实断词/折行）；
 * 3. 按文本长度分档拉长，模拟德语/俄语/法语等长语言排版压力：
 *    - 短词（<= 12 字符）：拉长至 2.0x ~ 2.5x（目标约 2.25x）
 *    - 中等短语（13 ~ 30 字符）：平滑过渡 2.0x -> 1.6x
 *    - 长句（> 30 字符）：拉长至约 1.5x
 * 4. 首尾包裹 `[` 与 `]` 边界标记，一旦发生裁切或溢出立即可见。
 */

const ACCENT_MAP: Record<string, string> = {
  a: 'å',
  b: 'ƀ',
  c: 'ç',
  d: 'ð',
  e: 'é',
  f: 'ƒ',
  g: 'ĝ',
  h: 'ĥ',
  i: 'î',
  j: 'ĵ',
  k: 'ķ',
  l: 'ļ',
  m: 'ɱ',
  n: 'ñ',
  o: 'ø',
  p: 'þ',
  q: 'ǫ',
  r: 'ŕ',
  s: 'š',
  t: 'ţ',
  u: 'û',
  v: 'ṽ',
  w: 'ŵ',
  x: 'ẋ',
  y: 'ý',
  z: 'ž',
  A: 'Å',
  B: 'Ɓ',
  C: 'Ç',
  D: 'Ð',
  E: 'É',
  F: 'Ƒ',
  G: 'Ĝ',
  H: 'Ĥ',
  I: 'Î',
  J: 'Ĵ',
  K: 'Ķ',
  L: 'Ļ',
  M: 'Ɱ',
  N: 'Ñ',
  O: 'Ø',
  P: 'Þ',
  Q: 'Ǫ',
  R: 'Ŕ',
  S: 'Š',
  T: 'Ţ',
  U: 'Û',
  V: 'Ṽ',
  W: 'Ŵ',
  X: 'Ẋ',
  Y: 'Ý',
  Z: 'Ž',
};

const PLACEHOLDER_RE = /(\{\{[^}]+\}\})/g;
const PAD_SYLLABLES = ['éẋţ', 'ļøñĝ', 'ţéšţ', 'ŵøŕð', 'þšéû'];

function accentizeSegment(segment: string): string {
  let out = '';
  for (let i = 0; i < segment.length; i += 1) {
    const ch = segment.charAt(i);
    out += ACCENT_MAP[ch] ?? ch;
  }
  return out;
}

/**
 * 计算分档膨胀倍率：
 * - 短词（<= 12 字符）：2.0x ~ 2.5x（越短越接近 2.5x）
 * - 中等短语（13 ~ 30 字符）：2.0x -> 1.6x 线性过渡
 * - 长句（> 30 字符）：约 1.5x
 */
export function getPseudoExpansionFactor(baseLength: number): number {
  if (baseLength <= 0) return 1;
  if (baseLength <= 4) return 2.5;
  if (baseLength <= 12) {
    // 4 -> 2.5x, 12 -> 2.0x
    return 2.5 - ((baseLength - 4) / 8) * 0.5;
  }
  if (baseLength <= 30) {
    // 12 -> 2.0x, 30 -> 1.55x
    return 2.0 - ((baseLength - 12) / 18) * 0.45;
  }
  return 1.5;
}

function buildPadding(extraChars: number): string {
  if (extraChars <= 0) return '';
  const parts: string[] = [];
  let len = 0;
  let idx = 0;
  while (len < extraChars) {
    const syl = PAD_SYLLABLES[idx % PAD_SYLLABLES.length] ?? 'éẋţ';
    const remaining = extraChars - len;
    if (remaining <= 2) {
      parts.push('·'.repeat(remaining));
      len += remaining;
    } else if (len > 0 && remaining <= syl.length + 1) {
      parts.push(' ' + syl.slice(0, Math.max(1, remaining - 1)));
      len = extraChars;
    } else if (len === 0) {
      const piece = syl.slice(0, remaining);
      parts.push(piece);
      len += piece.length;
    } else {
      parts.push(' ' + syl);
      len += syl.length + 1;
    }
    idx += 1;
  }
  return parts.join('');
}

export function toPseudoText(input: string): string {
  if (!input) return input;
  const trimmed = input.trim();
  if (!trimmed) return input;

  // 统计不含占位符的纯文本基准长度
  const stripped = input.replace(PLACEHOLDER_RE, '');
  const baseLength = Math.max(stripped.length, 1);
  const factor = getPseudoExpansionFactor(baseLength);
  const targetBodyLength = Math.ceil(baseLength * factor);
  // 扣除首尾 '[' ']' 2 个字符与空格 1 个字符后计算需补足长度
  const extraNeeded = Math.max(2, targetBodyLength - baseLength - 2);

  const segments = input.split(PLACEHOLDER_RE);
  const transformed = segments
    .map((seg) => (seg.startsWith('{{') && seg.endsWith('}}') ? seg : accentizeSegment(seg)))
    .join('');

  const padding = buildPadding(extraNeeded);
  return `[${transformed} ${padding}]`;
}

type ResourceTree = { [key: string]: string | ResourceTree };

export function buildPseudoResourceTree<T extends ResourceTree>(tree: T): T {
  const result: ResourceTree = {};
  for (const [key, value] of Object.entries(tree)) {
    if (typeof value === 'string') {
      result[key] = toPseudoText(value);
    } else if (value && typeof value === 'object') {
      result[key] = buildPseudoResourceTree(value);
    }
  }
  return result as T;
}
