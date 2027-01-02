import { t } from '@sedge/i18n';
import {
  CURRENT_BOARD_SCHEMA_VERSION,
  type BoardConnectorElement,
  type BoardDocRefElement,
  type BoardDocumentV1,
  type BoardElement,
  type BoardImageElement,
  type BoardMermaidElement,
  type BoardMermaidStyleMode,
  type BoardMindmapElement,
  type BoardPathElement,
  type BoardRichTextProps,
  type BoardSectionElement,
  type BoardShapeElement,
  type BoardShapeVariant,
  type BoardStickyElement,
  type BoardTableCell,
  type BoardTableElement,
  type BoardTextElement,
  type MindmapLayoutType,
  type MindmapNodeData,
  type ParsedBoardResult,
} from './types';
import { resolveConnectorGeometry } from './connector';
import {
  DEFAULT_TABLE_COL_WIDTH,
  DEFAULT_TABLE_ROW_HEIGHT,
  MIN_TABLE_COL_WIDTH,
  MIN_TABLE_ROW_HEIGHT,
  createEmptyTableCell,
  sumNumbers,
} from './table';
import {
  computeMindmapLayout,
  createDefaultMindmapRoot,
  createMindmapNodeId,
  isMindmapLayoutType,
} from './mindmap';
import { getShapeDefinition, isValidShapeVariant } from './shapes';

let idCounter = 0;

export function createBoardId(prefix = 'el'): string {
  idCounter += 1;
  const rand = Math.random().toString(36).slice(2, 7);
  return `${prefix}_${Date.now().toString(36)}_${idCounter}_${rand}`;
}

export const STICKY_PRESETS = [
  { get name() { return t('board:presets.warmYellow'); }, fill: '#FEF3C7', color: '#78350F' },
  { get name() { return t('board:presets.mintGreen'); }, fill: '#DCFCE7', color: '#14532D' },
  { get name() { return t('board:presets.skyBlue'); }, fill: '#DBEAFE', color: '#1E3A8A' },
  { get name() { return t('board:presets.lilacPurple'); }, fill: '#EDE9FE', color: '#4C1D95' },
  { get name() { return t('board:presets.coralPink'); }, fill: '#FCE7F3', color: '#831843' },
  { get name() { return t('board:presets.cloudGrayWhite'); }, fill: '#F3F4F6', color: '#1F2937' },
] as const;

export const SHAPE_PRESETS = [
  { get name() { return t('board:presets.lightBlue'); }, fill: '#EFF6FF', stroke: '#3B82F6' },
  { get name() { return t('board:presets.lightGreen'); }, fill: '#F0FDF4', stroke: '#10B981' },
  { get name() { return t('board:presets.lightPurple'); }, fill: '#F5F3FF', stroke: '#8B5CF6' },
  { get name() { return t('board:presets.lightOrange'); }, fill: '#FFF7ED', stroke: '#F97316' },
  { get name() { return t('board:presets.lightGray'); }, fill: '#F8FAFC', stroke: '#64748B' },
  { get name() { return t('board:presets.pureWhite'); }, fill: '#FFFFFF', stroke: '#94A3B8' },
  { get name() { return t('board:presets.transparent'); }, fill: 'transparent', stroke: '#64748B' },
] as const;

export const SECTION_PRESETS = [
  { get name() { return t('board:presets.defaultGray'); }, fill: 'rgba(241, 245, 249, 0.55)', stroke: '#CBD5E1' },
  { get name() { return t('board:presets.paleBlue'); }, fill: 'rgba(219, 234, 254, 0.45)', stroke: '#93C5FD' },
  { get name() { return t('board:presets.paleGreen'); }, fill: 'rgba(220, 252, 231, 0.45)', stroke: '#86EFAC' },
  { get name() { return t('board:presets.paleYellow'); }, fill: 'rgba(254, 243, 199, 0.45)', stroke: '#FCD34D' },
  { get name() { return t('board:presets.palePurple'); }, fill: 'rgba(237, 233, 254, 0.45)', stroke: '#C4B5FD' },
  { get name() { return t('board:presets.palePink'); }, fill: 'rgba(252, 231, 243, 0.45)', stroke: '#F9A8D4' },
] as const;

export const TEXT_COLOR_PRESETS = [
  { get name() { return t('board:presets.black'); }, color: '#1E293B' },
  { get name() { return t('board:presets.gray'); }, color: '#64748B' },
  { get name() { return t('board:presets.white'); }, color: '#FFFFFF' },
  { get name() { return t('board:presets.purple'); }, color: '#9333EA' },
  { get name() { return t('board:presets.blue'); }, color: '#2563EB' },
  { get name() { return t('board:presets.green'); }, color: '#16A34A' },
  { get name() { return t('board:presets.yellow'); }, color: '#EAB308' },
  { get name() { return t('board:presets.orange'); }, color: '#EA580C' },
  { get name() { return t('board:presets.red'); }, color: '#DC2626' },
] as const;

export const TEXT_BG_LIGHT_PRESETS = [
  { get name() { return t('board:presets.noBg'); }, color: 'transparent' },
  { get name() { return t('board:presets.pureWhite'); }, color: '#FFFFFF' },
  { get name() { return t('board:presets.lightGray'); }, color: '#F1F5F9' },
  { get name() { return t('board:presets.lightPurple'); }, color: '#F3E8FF' },
  { get name() { return t('board:presets.lightBlue'); }, color: '#DBEAFE' },
  { get name() { return t('board:presets.lightGreen'); }, color: '#BBF7D0' },
  { get name() { return t('board:presets.lightYellow'); }, color: '#FEF08A' },
  { get name() { return t('board:presets.lightOrange'); }, color: '#FED7AA' },
  { get name() { return t('board:presets.lightRed'); }, color: '#FEE2E2' },
] as const;

export const TEXT_BG_DARK_PRESETS = [
  { get name() { return t('board:presets.black'); }, color: '#0F172A' },
  { get name() { return t('board:presets.gray'); }, color: '#94A3B8' },
  { get name() { return t('board:presets.cloudGray'); }, color: '#CBD5E1' },
  { get name() { return t('board:presets.purple'); }, color: '#9333EA' },
  { get name() { return t('board:presets.blue'); }, color: '#2563EB' },
  { get name() { return t('board:presets.green'); }, color: '#15803D' },
  { get name() { return t('board:presets.yellow'); }, color: '#FACC15' },
  { get name() { return t('board:presets.orange'); }, color: '#C2410C' },
  { get name() { return t('board:presets.red'); }, color: '#DC2626' },
] as const;

export const CONNECTOR_STROKE_PRESETS = [
  { get name() { return t('board:presets.slateGray'); }, stroke: '#64748B' },
  { get name() { return t('board:presets.deepBlue'); }, stroke: '#2563EB' },
  { get name() { return t('board:presets.emeraldGreen'); }, stroke: '#10B981' },
  { get name() { return t('board:presets.amberOrange'); }, stroke: '#F59E0B' },
  { get name() { return t('board:presets.vermilionRed'); }, stroke: '#EF4444' },
  { get name() { return t('board:presets.violet'); }, stroke: '#8B5CF6' },
] as const;

export const FONT_SIZE_PRESETS = [12, 14, 18, 24, 36, 48, 72, 96] as const;

export const PEN_COLOR_PRESETS = [
  { get name() { return t('board:presets.inkBlack'); }, stroke: '#1E293B' },
  { get name() { return t('board:presets.deepBlue'); }, stroke: '#2563EB' },
  { get name() { return t('board:presets.emeraldGreen'); }, stroke: '#059669' },
  { get name() { return t('board:presets.amberOrange'); }, stroke: '#D97706' },
  { get name() { return t('board:presets.vermilionRed'); }, stroke: '#DC2626' },
  { get name() { return t('board:presets.violet'); }, stroke: '#7C3AED' },
] as const;

/**
 * 判断颜色是否为画布语义默认前景色（浅色墨黑 / 深色亮白）。
 */
export function isAdaptiveDefaultColor(color: string): boolean {
  const upper = color.toUpperCase();
  return upper === '#1E293B' || upper === '#F1F5F9';
}

/**
 * 按目标画布明暗自动映射语义默认前景色（深色显亮白、浅色显墨黑），其余彩色原样返回。
 */
export function resolveAdaptiveBoardColor(color: string, isDark: boolean): string {
  const upper = color.toUpperCase();
  if (isDark && upper === '#1E293B') return '#F1F5F9';
  if (!isDark && upper === '#F1F5F9') return '#1E293B';
  return color;
}

export const HIGHLIGHTER_COLOR_PRESETS = [
  { get name() { return t('board:presets.neonYellow'); }, stroke: '#FACC15' },
  { get name() { return t('board:presets.neonGreen'); }, stroke: '#4ADE80' },
  { get name() { return t('board:presets.neonBlue'); }, stroke: '#38BDF8' },
  { get name() { return t('board:presets.neonPink'); }, stroke: '#F472B6' },
  { get name() { return t('board:presets.neonOrange'); }, stroke: '#FB923C' },
] as const;

export const PEN_WIDTH_PRESETS = [2, 3, 5, 8, 16] as const;

export function createEmptyBoardDocument(title = t('board:common.untitledBoard')): BoardDocumentV1 {
  return {
    format: 'sedge-board',
    schemaVersion: CURRENT_BOARD_SCHEMA_VERSION,
    title,
    updatedAt: new Date().toISOString(),
    viewport: { x: 0, y: 0, zoom: 1, gridMode: 'dots' },
    elements: {},
    groups: {},
  };
}

export function getNextZIndex(elements: Record<string, BoardElement>): number {
  let maxZ = 0;
  for (const el of Object.values(elements)) {
    if (typeof el.zIndex === 'number' && el.zIndex > maxZ) {
      maxZ = el.zIndex;
    }
  }
  return maxZ + 1;
}

export function getMinZIndex(elements: Record<string, BoardElement>): number {
  let minZ = 1;
  let initialized = false;
  for (const el of Object.values(elements)) {
    if (!initialized || el.zIndex < minZ) {
      minZ = el.zIndex;
      initialized = true;
    }
  }
  return minZ - 1;
}

export function createTextElement(
  x: number,
  y: number,
  zIndex: number,
  text = t('board:placeholders.doubleClickText')
): BoardTextElement {
  const fontSize = 15;
  const lines = (text || ' ').split('\n');
  let maxLineW = 0;
  for (const line of lines) {
    let w = 0;
    for (const ch of line) {
      w += ch.charCodeAt(0) > 255 ? fontSize : fontSize * 0.56;
    }
    if (w > maxLineW) maxLineW = w;
  }
  const width = Math.max(fontSize * 2 + 8, Math.ceil(maxLineW) + 10);
  const height = Math.ceil(lines.length * fontSize * 1.4 + 6);
  return {
    id: createBoardId('txt'),
    type: 'text',
    x,
    y,
    width,
    height,
    zIndex,
    text,
    fontSize,
    fontWeight: 'normal',
    color: '#1E293B',
    align: 'left',
  };
}

export function createStickyElement(
  x: number,
  y: number,
  zIndex: number,
  text = t('board:placeholders.stickyNote'),
  presetIndex = 0
): BoardStickyElement {
  const preset = STICKY_PRESETS[presetIndex % STICKY_PRESETS.length]!;
  return {
    id: createBoardId('stk'),
    type: 'sticky',
    x,
    y,
    width: 200,
    height: 150,
    zIndex,
    text,
    fill: preset.fill,
    color: preset.color,
    fontSize: 14,
  };
}

export function createShapeElement(
  x: number,
  y: number,
  zIndex: number,
  shape: BoardShapeVariant = 'rounded-rect',
  text = t('board:placeholders.node')
): BoardShapeElement {
  const def = getShapeDefinition(shape);
  return {
    id: createBoardId('shp'),
    type: 'shape',
    shape,
    x,
    y,
    width: def.defaultWidth,
    height: def.defaultHeight,
    zIndex,
    text,
    fill: '#EFF6FF',
    stroke: '#3B82F6',
    strokeWidth: 1.5,
    color: '#0F172A',
    fontSize: 14,
  };
}

export function createSectionElement(
  x: number,
  y: number,
  zIndex: number,
  title = t('board:placeholders.sectionTitle')
): BoardSectionElement {
  return {
    id: createBoardId('sec'),
    type: 'section',
    x,
    y,
    width: 440,
    height: 300,
    zIndex,
    title,
    fill: 'rgba(241, 245, 249, 0.55)',
    stroke: '#CBD5E1',
  };
}

export const DEFAULT_IMAGE_WIDTH = 280;
export const DEFAULT_IMAGE_HEIGHT = 190;

/**
 * 按图片真实像素宽高计算画板初始等比尺寸：
 * - 严格保持 naturalWidth / naturalHeight 原始宽高比；
 * - 小图不放大；超大图等比缩放至长边不超过 maxSide（默认 480px）；
 * - 极端细长图允许长边适度放宽至 maxLongSide，避免短边过细难以点选。
 */
export function fitInitialImageSize(
  naturalWidth: number,
  naturalHeight: number,
  maxSide = 480,
  minShortSide = 48,
  maxLongSide = 720
): { width: number; height: number } {
  const nw = Math.max(1, naturalWidth);
  const nh = Math.max(1, naturalHeight);
  const longest = Math.max(nw, nh);
  let scale = longest > maxSide ? maxSide / longest : 1;
  let w = nw * scale;
  let h = nh * scale;

  const shortest = Math.min(w, h);
  if (shortest < minShortSide && Math.min(nw, nh) >= minShortSide) {
    const boost = minShortSide / Math.max(1, shortest);
    const maxScale = maxLongSide / longest;
    scale = Math.min(scale * boost, maxScale, 1);
    w = nw * scale;
    h = nh * scale;
  }

  return {
    width: Math.max(24, Math.round(w)),
    height: Math.max(24, Math.round(h)),
  };
}

export function createImageElement(
  x: number,
  y: number,
  zIndex: number,
  assetPath: string,
  fileName?: string,
  size?: {
    width?: number;
    height?: number;
    naturalWidth?: number;
    naturalHeight?: number;
  }
): BoardImageElement {
  const hasNatural =
    typeof size?.naturalWidth === 'number' &&
    size.naturalWidth > 0 &&
    typeof size?.naturalHeight === 'number' &&
    size.naturalHeight > 0;
  const fitted = hasNatural
    ? fitInitialImageSize(size!.naturalWidth!, size!.naturalHeight!)
    : null;
  const width = size?.width ?? fitted?.width ?? DEFAULT_IMAGE_WIDTH;
  const height = size?.height ?? fitted?.height ?? DEFAULT_IMAGE_HEIGHT;

  return {
    id: createBoardId('img'),
    type: 'image',
    x,
    y,
    width,
    height,
    zIndex,
    assetPath,
    fileName,
    ...(hasNatural
      ? {
          naturalWidth: Math.round(size!.naturalWidth!),
          naturalHeight: Math.round(size!.naturalHeight!),
        }
      : {}),
  };
}

export function createDocRefElement(
  x: number,
  y: number,
  zIndex: number,
  targetPath: string,
  title: string,
  contentKind?: string
): BoardDocRefElement {
  return {
    id: createBoardId('ref'),
    type: 'doc-ref',
    x,
    y,
    width: 230,
    height: 82,
    zIndex,
    targetPath,
    title,
    contentKind,
  };
}

const VALID_CONNECTOR_ARROW_HEADS = new Set<string>([
  'none',
  'arrow',
  'open',
  'triangle-open',
  'diamond',
  'diamond-open',
  'circle',
  'circle-open',
  'bar',
]);

function sanitizeArrowHead(
  raw: unknown,
  fallback: BoardConnectorElement['endArrow']
): BoardConnectorElement['endArrow'] {
  return typeof raw === 'string' && VALID_CONNECTOR_ARROW_HEADS.has(raw)
    ? (raw as BoardConnectorElement['endArrow'])
    : fallback;
}

export function createConnectorElement(
  params: {
    zIndex: number;
    startPoint: { x: number; y: number };
    endPoint: { x: number; y: number };
    startBinding?: BoardConnectorElement['startBinding'];
    endBinding?: BoardConnectorElement['endBinding'];
    label?: string;
    routing?: BoardConnectorElement['routing'];
    startArrow?: BoardConnectorElement['startArrow'];
    endArrow?: BoardConnectorElement['endArrow'];
  }
): BoardConnectorElement {
  const minX = Math.min(params.startPoint.x, params.endPoint.x);
  const minY = Math.min(params.startPoint.y, params.endPoint.y);
  const maxX = Math.max(params.startPoint.x, params.endPoint.x);
  const maxY = Math.max(params.startPoint.y, params.endPoint.y);
  return {
    id: createBoardId('con'),
    type: 'connector',
    x: minX,
    y: minY,
    width: Math.max(1, maxX - minX),
    height: Math.max(1, maxY - minY),
    zIndex: params.zIndex,
    label: params.label,
    routing: params.routing ?? 'orthogonal',
    stroke: '#64748B',
    strokeWidth: 1.75,
    startArrow: params.startArrow ?? 'none',
    endArrow: params.endArrow ?? 'arrow',
    startPoint: params.startPoint,
    endPoint: params.endPoint,
    startBinding: params.startBinding,
    endBinding: params.endBinding,
  };
}

export function createPathElement(params: {
  x: number;
  y: number;
  width: number;
  height: number;
  points: number[];
  zIndex: number;
  mode: 'pen' | 'highlighter';
  stroke?: string;
  strokeWidth?: number;
  opacity?: number;
}): BoardPathElement {
  const isHi = params.mode === 'highlighter';
  return {
    id: createBoardId('path'),
    type: 'path',
    x: params.x,
    y: params.y,
    width: params.width,
    height: params.height,
    zIndex: params.zIndex,
    points: params.points,
    mode: params.mode,
    stroke: params.stroke ?? (isHi ? '#FACC15' : '#1E293B'),
    strokeWidth: params.strokeWidth ?? (isHi ? 16 : 3),
    opacity: params.opacity ?? (isHi ? 0.42 : 1),
  };
}

export function createMermaidElement(params: {
  x: number;
  y: number;
  width: number;
  height: number;
  zIndex: number;
  code: string;
  styleMode?: BoardMermaidStyleMode;
  naturalWidth?: number;
  naturalHeight?: number;
}): BoardMermaidElement {
  return {
    id: createBoardId('mermaid'),
    type: 'mermaid',
    x: params.x,
    y: params.y,
    width: Math.max(80, Math.round(params.width)),
    height: Math.max(60, Math.round(params.height)),
    zIndex: params.zIndex,
    rotation: 0,
    code: params.code,
    styleMode: params.styleMode ?? 'board',
    naturalWidth: params.naturalWidth,
    naturalHeight: params.naturalHeight,
  };
}

export function createMindmapElement(params: {
  x: number;
  y: number;
  zIndex: number;
  layout?: MindmapLayoutType;
  root?: MindmapNodeData;
  fontFamily?: string;
  isDark?: boolean;
}): BoardMindmapElement {
  const layout: MindmapLayoutType = params.layout ?? 'right';
  const root = params.root ?? createDefaultMindmapRoot();
  const computed = computeMindmapLayout(
    root,
    layout,
    params.fontFamily ?? 'system-ui, -apple-system, sans-serif',
    params.isDark ?? false
  );
  return {
    id: createBoardId('mm'),
    type: 'mindmap',
    x: Math.round(params.x),
    y: Math.round(params.y),
    width: computed.width,
    height: computed.height,
    zIndex: params.zIndex,
    rotation: 0,
    layout,
    root,
  };
}

export function createTableElement(
  x: number,
  y: number,
  zIndex: number,
  rows = 3,
  cols = 3
): BoardTableElement {
  const safeRows = Math.max(1, Math.min(20, Math.floor(rows)));
  const safeCols = Math.max(1, Math.min(20, Math.floor(cols)));
  const colWidths = Array.from({ length: safeCols }, () => DEFAULT_TABLE_COL_WIDTH);
  const rowHeights = Array.from({ length: safeRows }, () => DEFAULT_TABLE_ROW_HEIGHT);
  const cells: BoardTableCell[][] = Array.from({ length: safeRows }, () =>
    Array.from({ length: safeCols }, () => createEmptyTableCell())
  );
  return {
    id: createBoardId('tbl'),
    type: 'table',
    x: Math.round(x),
    y: Math.round(y),
    width: sumNumbers(colWidths),
    height: sumNumbers(rowHeights),
    zIndex,
    rotation: 0,
    colWidths,
    rowHeights,
    cells,
    color: '#1E293B',
    fontSize: 14,
  };
}

function sanitizeRichTextProps(raw: Record<string, unknown>): BoardRichTextProps {
  const out: BoardRichTextProps = {};
  if (
    raw.fontWeight === 'normal' ||
    raw.fontWeight === 'medium' ||
    raw.fontWeight === 'semibold' ||
    raw.fontWeight === 'bold'
  ) {
    out.fontWeight = raw.fontWeight;
  }
  if (typeof raw.backgroundColor === 'string' && raw.backgroundColor) {
    out.backgroundColor = raw.backgroundColor;
  }
  if (raw.italic === true) out.italic = true;
  if (raw.underline === true) out.underline = true;
  if (raw.strikethrough === true) out.strikethrough = true;
  if (Array.isArray(raw.inlineStyles)) {
    const validRuns = raw.inlineStyles
      .filter(
        (r: unknown): r is Record<string, unknown> =>
          Boolean(r && typeof r === 'object') &&
          typeof (r as Record<string, unknown>).start === 'number' &&
          typeof (r as Record<string, unknown>).end === 'number' &&
          ((r as Record<string, unknown>).end as number) >
            ((r as Record<string, unknown>).start as number)
      )
      .map((r: Record<string, unknown>) => ({
        start: Math.max(0, Math.floor(r.start as number)),
        end: Math.max(0, Math.floor(r.end as number)),
        ...(typeof r.bold === 'boolean' ? { bold: r.bold } : {}),
        ...(typeof r.italic === 'boolean' ? { italic: r.italic } : {}),
        ...(typeof r.underline === 'boolean' ? { underline: r.underline } : {}),
        ...(typeof r.strikethrough === 'boolean' ? { strikethrough: r.strikethrough } : {}),
      }));
    if (validRuns.length > 0) out.inlineStyles = validRuns;
  }
  if (raw.blockType === 'quote') out.blockType = 'quote';
  if (typeof raw.linkUrl === 'string' && raw.linkUrl.trim()) {
    out.linkUrl = raw.linkUrl.trim();
  }
  if (raw.align === 'left' || raw.align === 'center' || raw.align === 'right') {
    out.align = raw.align;
  }
  return out;
}

function normalizeMindmapNode(raw: unknown): MindmapNodeData | null {
  if (!raw || typeof raw !== 'object') return null;
  const obj = raw as Record<string, unknown>;
  const id = typeof obj.id === 'string' && obj.id ? obj.id : createMindmapNodeId();
  const text = typeof obj.text === 'string' ? obj.text : '';
  const rawChildren = Array.isArray(obj.children) ? obj.children : [];
  const children: MindmapNodeData[] = [];
  for (const child of rawChildren) {
    const normalized = normalizeMindmapNode(child);
    if (normalized) children.push(normalized);
  }
  return {
    id,
    text,
    children,
    ...(obj.collapsed === true ? { collapsed: true } : {}),
    ...(typeof obj.color === 'string' && obj.color ? { color: obj.color } : {}),
    ...(typeof obj.fontSize === 'number' && Number.isFinite(obj.fontSize) && obj.fontSize > 0
      ? { fontSize: obj.fontSize }
      : {}),
    ...sanitizeRichTextProps(obj),
  };
}

const VALID_ANCHOR_SIDES = new Set(['auto', 'top', 'right', 'bottom', 'left']);

function sanitizeDash(raw: unknown): number[] | undefined {
  if (!Array.isArray(raw)) return undefined;
  const cleaned = raw.filter(
    (n): n is number => typeof n === 'number' && Number.isFinite(n) && n > 0
  );
  return cleaned.length > 0 ? cleaned : undefined;
}

function sanitizeConnectorBinding(
  raw: unknown
): BoardConnectorElement['startBinding'] {
  if (!raw || typeof raw !== 'object') return undefined;
  const obj = raw as Record<string, unknown>;
  if (typeof obj.elementId !== 'string' || !obj.elementId.trim()) return undefined;
  const anchor =
    typeof obj.anchor === 'string' && VALID_ANCHOR_SIDES.has(obj.anchor)
      ? (obj.anchor as NonNullable<BoardConnectorElement['startBinding']>['anchor'])
      : 'auto';
  return { elementId: obj.elementId, anchor };
}

function normalizeElement(raw: Record<string, unknown>, fallbackZ: number): BoardElement | null {
  const id = typeof raw.id === 'string' && raw.id ? raw.id : createBoardId();
  const type = typeof raw.type === 'string' ? raw.type : 'shape';
  const x = typeof raw.x === 'number' && Number.isFinite(raw.x) ? raw.x : 0;
  const y = typeof raw.y === 'number' && Number.isFinite(raw.y) ? raw.y : 0;
  const width = typeof raw.width === 'number' && raw.width > 0 ? raw.width : 180;
  const height = typeof raw.height === 'number' && raw.height > 0 ? raw.height : 72;
  const zIndex = typeof raw.zIndex === 'number' && Number.isFinite(raw.zIndex) ? raw.zIndex : fallbackZ;
  const rotation = typeof raw.rotation === 'number' ? raw.rotation : 0;
  const groupId = typeof raw.groupId === 'string' ? raw.groupId : undefined;
  const locked = Boolean(raw.locked);

  switch (type) {
    case 'text': {
      const rt = sanitizeRichTextProps(raw);
      return {
        id,
        type: 'text',
        x,
        y,
        width,
        height,
        zIndex,
        rotation,
        groupId,
        locked,
        text: typeof raw.text === 'string' ? raw.text : '',
        fontSize: typeof raw.fontSize === 'number' ? raw.fontSize : 15,
        color: typeof raw.color === 'string' ? raw.color : '#1E293B',
        ...rt,
        fontWeight: rt.fontWeight ?? 'normal',
        align: rt.align ?? 'left',
        fixedWidth: raw.fixedWidth === true ? true : undefined,
      };
    }
    case 'sticky':
      return {
        id,
        type: 'sticky',
        x,
        y,
        width,
        height,
        zIndex,
        rotation,
        groupId,
        locked,
        text: typeof raw.text === 'string' ? raw.text : '',
        fill: typeof raw.fill === 'string' ? raw.fill : '#FEF3C7',
        color: typeof raw.color === 'string' ? raw.color : '#78350F',
        fontSize: typeof raw.fontSize === 'number' ? raw.fontSize : 14,
        ...sanitizeRichTextProps(raw),
      };
    case 'connector': {
      const startPointRaw = (raw.startPoint ?? { x: 0, y: 0 }) as Record<string, unknown>;
      const endPointRaw = (raw.endPoint ?? { x: 120, y: 0 }) as Record<string, unknown>;
      const connWidth =
        typeof raw.width === 'number' && Number.isFinite(raw.width) && raw.width >= 0
          ? Math.max(1, raw.width)
          : width;
      const connHeight =
        typeof raw.height === 'number' && Number.isFinite(raw.height) && raw.height >= 0
          ? Math.max(1, raw.height)
          : height;
      return {
        id,
        type: 'connector',
        x,
        y,
        width: connWidth,
        height: connHeight,
        zIndex,
        rotation: 0,
        groupId,
        locked,
        label: typeof raw.label === 'string' ? raw.label : undefined,
        routing:
          raw.routing === 'straight' ||
          raw.routing === 'curve' ||
          raw.routing === 'orthogonal' ||
          raw.routing === 'orthogonal-sharp'
            ? raw.routing
            : 'orthogonal',
        stroke: typeof raw.stroke === 'string' ? raw.stroke : '#64748B',
        strokeWidth: typeof raw.strokeWidth === 'number' ? raw.strokeWidth : 1.75,
        dash: sanitizeDash(raw.dash),
        startArrow: sanitizeArrowHead(raw.startArrow, 'none'),
        endArrow: sanitizeArrowHead(raw.endArrow, 'arrow'),
        startPoint: {
          x: typeof startPointRaw.x === 'number' ? startPointRaw.x : x,
          y: typeof startPointRaw.y === 'number' ? startPointRaw.y : y,
        },
        endPoint: {
          x: typeof endPointRaw.x === 'number' ? endPointRaw.x : x + connWidth,
          y: typeof endPointRaw.y === 'number' ? endPointRaw.y : y + connHeight,
        },
        startBinding: sanitizeConnectorBinding(raw.startBinding),
        endBinding: sanitizeConnectorBinding(raw.endBinding),
        elbowOffset:
          typeof raw.elbowOffset === 'number' && Number.isFinite(raw.elbowOffset)
            ? raw.elbowOffset
            : undefined,
        curveMidOffset:
          raw.curveMidOffset &&
          typeof (raw.curveMidOffset as Record<string, unknown>).x === 'number' &&
          typeof (raw.curveMidOffset as Record<string, unknown>).y === 'number'
            ? {
                x: (raw.curveMidOffset as { x: number; y: number }).x,
                y: (raw.curveMidOffset as { x: number; y: number }).y,
              }
            : undefined,
        labelFontSize:
          typeof raw.labelFontSize === 'number' && Number.isFinite(raw.labelFontSize)
            ? raw.labelFontSize
            : undefined,
        labelColor: typeof raw.labelColor === 'string' ? raw.labelColor : undefined,
        labelBackgroundColor:
          typeof raw.labelBackgroundColor === 'string' ? raw.labelBackgroundColor : undefined,
        labelFontWeight:
          raw.labelFontWeight === 'normal' ||
          raw.labelFontWeight === 'medium' ||
          raw.labelFontWeight === 'semibold' ||
          raw.labelFontWeight === 'bold'
            ? raw.labelFontWeight
            : undefined,
        labelItalic: raw.labelItalic === true ? true : undefined,
        labelUnderline: raw.labelUnderline === true ? true : undefined,
        labelStrikethrough: raw.labelStrikethrough === true ? true : undefined,
        labelBlockType: raw.labelBlockType === 'quote' ? 'quote' : undefined,
        labelLinkUrl: typeof raw.labelLinkUrl === 'string' ? raw.labelLinkUrl : undefined,
        labelAlign:
          raw.labelAlign === 'left' || raw.labelAlign === 'center' || raw.labelAlign === 'right'
            ? raw.labelAlign
            : undefined,
        labelOrientation: raw.labelOrientation === 'aligned' ? 'aligned' : undefined,
      };
    }
    case 'image':
      return {
        id,
        type: 'image',
        x,
        y,
        width,
        height,
        zIndex,
        rotation,
        groupId,
        locked,
        assetPath: typeof raw.assetPath === 'string' ? raw.assetPath : '',
        fileName: typeof raw.fileName === 'string' ? raw.fileName : undefined,
        caption: typeof raw.caption === 'string' ? raw.caption : undefined,
      };
    case 'section':
      return {
        id,
        type: 'section',
        x,
        y,
        width: Math.max(160, width),
        height: Math.max(120, height),
        zIndex,
        rotation: 0,
        groupId,
        locked,
        title: typeof raw.title === 'string' ? raw.title : t('board:common.section'),
        fill: typeof raw.fill === 'string' ? raw.fill : 'rgba(241, 245, 249, 0.55)',
        stroke: typeof raw.stroke === 'string' ? raw.stroke : '#CBD5E1',
        strokeWidth: typeof raw.strokeWidth === 'number' ? raw.strokeWidth : undefined,
        dash: sanitizeDash(raw.dash),
      };
    case 'doc-ref':
      return {
        id,
        type: 'doc-ref',
        x,
        y,
        width,
        height,
        zIndex,
        rotation: 0,
        groupId,
        locked,
        targetPath: typeof raw.targetPath === 'string' ? raw.targetPath : '',
        title: typeof raw.title === 'string' ? raw.title : t('board:placeholders.docRef'),
        contentKind: typeof raw.contentKind === 'string' ? raw.contentKind : undefined,
        summary: typeof raw.summary === 'string' ? raw.summary : undefined,
      };
    case 'path': {
      const mode = raw.mode === 'highlighter' ? 'highlighter' : 'pen';
      const pts = Array.isArray(raw.points)
        ? (raw.points.filter((n) => typeof n === 'number' && Number.isFinite(n)) as number[])
        : [];
      return {
        id,
        type: 'path',
        x,
        y,
        width: Math.max(8, width),
        height: Math.max(8, height),
        zIndex,
        rotation,
        groupId,
        locked,
        points: pts,
        mode,
        stroke: typeof raw.stroke === 'string' ? raw.stroke : mode === 'highlighter' ? '#FACC15' : '#1E293B',
        strokeWidth: typeof raw.strokeWidth === 'number' ? raw.strokeWidth : mode === 'highlighter' ? 16 : 3,
        opacity: typeof raw.opacity === 'number' ? raw.opacity : mode === 'highlighter' ? 0.42 : 1,
      };
    }
    case 'mermaid':
      return {
        id,
        type: 'mermaid',
        x,
        y,
        width: Math.max(80, width),
        height: Math.max(60, height),
        zIndex,
        rotation,
        groupId,
        locked,
        code: typeof raw.code === 'string' ? raw.code : '',
        styleMode: raw.styleMode === 'classic' ? 'classic' : 'board',
        naturalWidth:
          typeof raw.naturalWidth === 'number' && raw.naturalWidth > 0 ? raw.naturalWidth : undefined,
        naturalHeight:
          typeof raw.naturalHeight === 'number' && raw.naturalHeight > 0 ? raw.naturalHeight : undefined,
      };
    case 'mindmap': {
      const layout: MindmapLayoutType = isMindmapLayoutType(raw.layout) ? raw.layout : 'right';
      const root = normalizeMindmapNode(raw.root) ?? createDefaultMindmapRoot();
      return {
        id,
        type: 'mindmap',
        x,
        y,
        width: Math.max(120, width),
        height: Math.max(80, height),
        zIndex,
        rotation: 0,
        groupId,
        locked,
        layout,
        root,
      };
    }
    case 'table': {
      const rawCols = Array.isArray(raw.colWidths)
        ? raw.colWidths
            .filter((n): n is number => typeof n === 'number' && Number.isFinite(n) && n > 0)
            .map((n) => Math.max(MIN_TABLE_COL_WIDTH, Math.round(n)))
        : [];
      const rawRows = Array.isArray(raw.rowHeights)
        ? raw.rowHeights
            .filter((n): n is number => typeof n === 'number' && Number.isFinite(n) && n > 0)
            .map((n) => Math.max(MIN_TABLE_ROW_HEIGHT, Math.round(n)))
        : [];
      const colWidths =
        rawCols.length > 0
          ? rawCols
          : [DEFAULT_TABLE_COL_WIDTH, DEFAULT_TABLE_COL_WIDTH, DEFAULT_TABLE_COL_WIDTH];
      const rowHeights =
        rawRows.length > 0
          ? rawRows
          : [DEFAULT_TABLE_ROW_HEIGHT, DEFAULT_TABLE_ROW_HEIGHT, DEFAULT_TABLE_ROW_HEIGHT];
      const rawCellsMatrix = Array.isArray(raw.cells) ? raw.cells : [];
      const cells: BoardTableCell[][] = rowHeights.map((_, rIdx) => {
        const rawRow = Array.isArray(rawCellsMatrix[rIdx])
          ? (rawCellsMatrix[rIdx] as unknown[])
          : [];
        return colWidths.map((__, cIdx) => {
          const rc = rawRow[cIdx];
          if (!rc || typeof rc !== 'object') return createEmptyTableCell();
          const obj = rc as Record<string, unknown>;
          return {
            text: typeof obj.text === 'string' ? obj.text : '',
            ...(typeof obj.fill === 'string' && obj.fill ? { fill: obj.fill } : {}),
            ...(typeof obj.color === 'string' && obj.color ? { color: obj.color } : {}),
            ...(typeof obj.fontSize === 'number' &&
            Number.isFinite(obj.fontSize) &&
            obj.fontSize > 0
              ? { fontSize: obj.fontSize }
              : {}),
            ...(typeof obj.rowSpan === 'number' && obj.rowSpan > 1
              ? { rowSpan: Math.floor(obj.rowSpan) }
              : {}),
            ...(typeof obj.colSpan === 'number' && obj.colSpan > 1
              ? { colSpan: Math.floor(obj.colSpan) }
              : {}),
            ...(obj.mergedInto &&
            typeof obj.mergedInto === 'object' &&
            typeof (obj.mergedInto as { row?: unknown }).row === 'number' &&
            typeof (obj.mergedInto as { col?: unknown }).col === 'number'
              ? {
                  mergedInto: {
                    row: Math.max(0, Math.floor((obj.mergedInto as { row: number }).row)),
                    col: Math.max(0, Math.floor((obj.mergedInto as { col: number }).col)),
                  },
                }
              : {}),
            ...sanitizeRichTextProps(obj),
          };
        });
      });
      return {
        id,
        type: 'table',
        x,
        y,
        width: sumNumbers(colWidths),
        height: sumNumbers(rowHeights),
        zIndex,
        rotation: 0,
        groupId,
        locked,
        colWidths,
        rowHeights,
        cells,
        ...(raw.showTitle === true ? { showTitle: true } : {}),
        ...(typeof raw.title === 'string' ? { title: raw.title } : {}),
        ...(typeof raw.borderColor === 'string' && raw.borderColor
          ? { borderColor: raw.borderColor }
          : {}),
        ...(typeof raw.borderWidth === 'number' &&
        Number.isFinite(raw.borderWidth) &&
        raw.borderWidth >= 0
          ? { borderWidth: raw.borderWidth }
          : {}),
        ...(sanitizeDash(raw.borderDash) ? { borderDash: sanitizeDash(raw.borderDash) } : {}),
        ...(typeof raw.fill === 'string' && raw.fill ? { fill: raw.fill } : {}),
        color: typeof raw.color === 'string' ? raw.color : '#1E293B',
        fontSize: typeof raw.fontSize === 'number' && raw.fontSize > 0 ? raw.fontSize : 14,
      };
    }
    case 'shape':
    default: {
      const shapeVal = raw.shape;
      const shape: BoardShapeVariant = isValidShapeVariant(shapeVal)
        ? shapeVal
        : 'rounded-rect';
      return {
        id,
        type: 'shape',
        shape,
        x,
        y,
        width,
        height,
        zIndex,
        rotation,
        groupId,
        locked,
        text: typeof raw.text === 'string' ? raw.text : '',
        fill: typeof raw.fill === 'string' ? raw.fill : '#EFF6FF',
        stroke: typeof raw.stroke === 'string' ? raw.stroke : '#3B82F6',
        strokeWidth: typeof raw.strokeWidth === 'number' ? raw.strokeWidth : 1.5,
        dash: sanitizeDash(raw.dash),
        color: typeof raw.color === 'string' ? raw.color : '#0F172A',
        fontSize: typeof raw.fontSize === 'number' ? raw.fontSize : 14,
        ...sanitizeRichTextProps(raw),
        ...(raw.tailTip &&
        typeof raw.tailTip === 'object' &&
        typeof (raw.tailTip as { x?: unknown }).x === 'number' &&
        typeof (raw.tailTip as { y?: unknown }).y === 'number'
          ? {
              tailTip: {
                x: (raw.tailTip as { x: number }).x,
                y: (raw.tailTip as { y: number }).y,
              },
            }
          : {}),
        ...(typeof raw.ringInnerRatio === 'number' &&
        Number.isFinite(raw.ringInnerRatio)
          ? {
              ringInnerRatio: Math.max(0.15, Math.min(0.9, raw.ringInnerRatio)),
            }
          : {}),
      };
    }
  }
}

export function parseBoardDocument(
  rawContent: string,
  fallbackTitle = t('board:common.untitledBoard')
): ParsedBoardResult {
  if (!rawContent || !rawContent.trim()) {
    return { document: createEmptyBoardDocument(fallbackTitle), readOnly: false };
  }

  try {
    const parsed = JSON.parse(rawContent) as Record<string, unknown>;
    const schemaVersion =
      typeof parsed.schemaVersion === 'number' ? parsed.schemaVersion : CURRENT_BOARD_SCHEMA_VERSION;
    const readOnly = schemaVersion > CURRENT_BOARD_SCHEMA_VERSION;
    const readOnlyReason = readOnly
      ? t('board:readOnly.schemaVersionHigher', {
          version: schemaVersion,
          currentVersion: CURRENT_BOARD_SCHEMA_VERSION,
        })
      : undefined;

    const rawViewport = (parsed.viewport ?? {}) as Record<string, unknown>;
    const viewport = {
      x: typeof rawViewport.x === 'number' ? rawViewport.x : 0,
      y: typeof rawViewport.y === 'number' ? rawViewport.y : 0,
      zoom:
        typeof rawViewport.zoom === 'number' && rawViewport.zoom >= 0.1 && rawViewport.zoom <= 5
          ? rawViewport.zoom
          : 1,
      gridMode:
        rawViewport.gridMode === 'lines' || rawViewport.gridMode === 'none'
          ? (rawViewport.gridMode as 'lines' | 'none')
          : ('dots' as const),
    };

    const rawElements = (parsed.elements ?? {}) as Record<string, Record<string, unknown>>;
    const elements: Record<string, BoardElement> = {};
    let idx = 1;
    for (const [key, item] of Object.entries(rawElements)) {
      if (!item || typeof item !== 'object') continue;
      const normalized = normalizeElement({ ...item, id: item.id ?? key }, idx);
      if (normalized) {
        elements[normalized.id] = normalized;
        idx += 1;
      }
    }

    const rawGroups = (parsed.groups ?? {}) as Record<string, { id?: string; memberIds?: string[] }>;
    const groups: BoardDocumentV1['groups'] = {};
    const assignedGroupByEl = new Map<string, string>();
    for (const [gid, g] of Object.entries(rawGroups)) {
      if (!g || !Array.isArray(g.memberIds)) continue;
      const groupId = typeof g.id === 'string' && g.id ? g.id : gid;
      const seen = new Set<string>();
      const validMembers: string[] = [];
      for (const id of g.memberIds) {
        if (typeof id !== 'string' || seen.has(id) || !elements[id] || assignedGroupByEl.has(id)) {
          continue;
        }
        seen.add(id);
        validMembers.push(id);
      }
      if (validMembers.length >= 2) {
        groups[groupId] = { id: groupId, memberIds: validMembers };
        for (const id of validMembers) {
          assignedGroupByEl.set(id, groupId);
        }
      }
    }
    // 双向同步：确保 element.groupId 与有效 groups 完全一致
    for (const el of Object.values(elements)) {
      const expectedGroupId = assignedGroupByEl.get(el.id);
      if (el.groupId !== expectedGroupId) {
        elements[el.id] = { ...el, groupId: expectedGroupId };
      }
    }

    return {
      document: {
        format: 'sedge-board',
        schemaVersion,
        title: typeof parsed.title === 'string' && parsed.title.trim() ? parsed.title : fallbackTitle,
        ...(typeof parsed.icon === 'string' && parsed.icon.trim()
          ? { icon: parsed.icon.trim() }
          : {}),
        updatedAt: typeof parsed.updatedAt === 'string' ? parsed.updatedAt : new Date().toISOString(),
        viewport,
        elements,
        groups,
      },
      readOnly,
      readOnlyReason,
    };
  } catch {
    return {
      document: createEmptyBoardDocument(fallbackTitle),
      readOnly: true,
      readOnlyReason: t('board:readOnly.corruptedJson'),
    };
  }
}

export function serializeBoardDocument(doc: BoardDocumentV1): string {
  const payload: BoardDocumentV1 = {
    ...doc,
    format: 'sedge-board',
    updatedAt: new Date().toISOString(),
  };
  return JSON.stringify(payload, null, 2);
}

/**
 * 计算位于指定分区（Section）包含范围内的全部子元素 ID
 */
export function findElementsInsideSection(
  section: BoardSectionElement,
  elements: Record<string, BoardElement>
): string[] {
  const inside: string[] = [];
  const sx1 = section.x;
  const sy1 = section.y;
  const sx2 = section.x + section.width;
  const sy2 = section.y + section.height;

  for (const el of Object.values(elements)) {
    if (el.id === section.id || el.type === 'section' || el.type === 'connector') continue;
    const deg = el.rotation ?? 0;
    const lx = el.width / 2;
    const ly = el.height / 2;
    let cx = el.x + lx;
    let cy = el.y + ly;
    if (deg) {
      const rad = (deg * Math.PI) / 180;
      const cos = Math.cos(rad);
      const sin = Math.sin(rad);
      cx = el.x + lx * cos - ly * sin;
      cy = el.y + lx * sin + ly * cos;
    }
    if (cx >= sx1 && cx <= sx2 && cy >= sy1 && cy <= sy2) {
      inside.push(el.id);
    }
  }
  return inside;
}

/**
 * 删除指定元素集合，同时安全解绑指向这些元素的连线并同步清理分组（成员 <= 1 自动解散）。
 */
export function deleteBoardElements(
  doc: BoardDocumentV1,
  idsToDelete: ReadonlySet<string>
): BoardDocumentV1 {
  if (idsToDelete.size === 0) return doc;
  const nextElements: Record<string, BoardElement> = { ...doc.elements };
  let removedAny = false;
  for (const id of idsToDelete) {
    if (nextElements[id]) {
      delete nextElements[id];
      removedAny = true;
    }
  }
  if (!removedAny) return doc;

  // 解绑指向已删除元素的连线，保留其当前视觉端点
  for (const el of Object.values(nextElements)) {
    if (el.type !== 'connector') continue;
    let changed = false;
    const copy: BoardConnectorElement = { ...el };
    if (copy.startBinding && idsToDelete.has(copy.startBinding.elementId)) {
      const geom = resolveConnectorGeometry(el, doc.elements);
      copy.startBinding = undefined;
      copy.startPoint = geom.start;
      changed = true;
    }
    if (copy.endBinding && idsToDelete.has(copy.endBinding.elementId)) {
      const geom = resolveConnectorGeometry(el, doc.elements);
      copy.endBinding = undefined;
      copy.endPoint = geom.end;
      changed = true;
    }
    if (changed) {
      nextElements[el.id] = copy;
    }
  }

  const nextGroups: BoardDocumentV1['groups'] = { ...doc.groups };
  for (const [groupId, group] of Object.entries(doc.groups)) {
    const remaining = group.memberIds.filter((id) => !idsToDelete.has(id) && Boolean(nextElements[id]));
    if (remaining.length <= 1) {
      delete nextGroups[groupId];
      for (const remId of remaining) {
        const remEl = nextElements[remId];
        if (remEl && remEl.groupId === groupId) {
          nextElements[remId] = { ...remEl, groupId: undefined };
        }
      }
    } else if (remaining.length !== group.memberIds.length) {
      nextGroups[groupId] = { ...group, memberIds: remaining };
    }
  }

  return { ...doc, elements: nextElements, groups: nextGroups };
}

/**
 * 将选中元素编为新组：先从各自旧组剥离（旧组剩余 <= 1 个成员则自动解散），再写入新组，保证双向一致。
 */
export function groupBoardElements(
  doc: BoardDocumentV1,
  memberIds: readonly string[],
  newGroupId = createBoardId('grp')
): BoardDocumentV1 {
  const validIds: string[] = [];
  const seen = new Set<string>();
  for (const id of memberIds) {
    if (!seen.has(id) && doc.elements[id]) {
      seen.add(id);
      validIds.push(id);
    }
  }
  if (validIds.length < 2) return doc;

  const nextElements: Record<string, BoardElement> = { ...doc.elements };
  const nextGroups: BoardDocumentV1['groups'] = { ...doc.groups };

  // 先从旧组剥离将被重编组的成员
  for (const [oldGid, group] of Object.entries(doc.groups)) {
    if (!group.memberIds.some((id) => seen.has(id))) continue;
    const remaining = group.memberIds.filter((id) => !seen.has(id) && Boolean(nextElements[id]));
    if (remaining.length <= 1) {
      delete nextGroups[oldGid];
      for (const remId of remaining) {
        const remEl = nextElements[remId];
        if (remEl && remEl.groupId === oldGid) {
          nextElements[remId] = { ...remEl, groupId: undefined };
        }
      }
    } else {
      nextGroups[oldGid] = { ...group, memberIds: remaining };
    }
  }

  for (const id of validIds) {
    const cur = nextElements[id];
    if (cur) {
      nextElements[id] = { ...cur, groupId: newGroupId };
    }
  }
  nextGroups[newGroupId] = { id: newGroupId, memberIds: validIds };

  return { ...doc, elements: nextElements, groups: nextGroups };
}

/**
 * 解散选中元素所属的全部分组，并清除组内所有成员（含未选中成员）的 groupId。
 */
export function ungroupBoardElements(
  doc: BoardDocumentV1,
  selectedIds: readonly string[]
): BoardDocumentV1 {
  if (selectedIds.length === 0) return doc;
  const groupsToDissolve = new Set<string>();
  for (const id of selectedIds) {
    const gid = doc.elements[id]?.groupId;
    if (gid) groupsToDissolve.add(gid);
  }
  if (groupsToDissolve.size === 0) return doc;

  const nextElements: Record<string, BoardElement> = { ...doc.elements };
  const nextGroups: BoardDocumentV1['groups'] = { ...doc.groups };

  for (const gid of groupsToDissolve) {
    const group = nextGroups[gid];
    if (group) {
      for (const memberId of group.memberIds) {
        const cur = nextElements[memberId];
        if (cur && cur.groupId === gid) {
          nextElements[memberId] = { ...cur, groupId: undefined };
        }
      }
      delete nextGroups[gid];
    }
  }
  // 兜底清除可能存在悬空 groupId 的选中元素
  for (const id of selectedIds) {
    const cur = nextElements[id];
    if (cur?.groupId && groupsToDissolve.has(cur.groupId)) {
      nextElements[id] = { ...cur, groupId: undefined };
    }
  }

  return { ...doc, elements: nextElements, groups: nextGroups };
}
