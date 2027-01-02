import { t } from '@sedge/i18n';
import {
  CURRENT_MINDMAP_SCHEMA_VERSION,
  type MindmapBoundary,
  type MindmapBranchLineConfig,
  type MindmapColorPreset,
  type MindmapDocumentV1,
  type MindmapEdgeStyle,
  type MindmapLayoutDensity,
  type MindmapLayoutType,
  type MindmapLineDash,
  type MindmapLineMarker,
  type MindmapLineWidth,
  type MindmapNode,
  type MindmapNodeShape,
  type MindmapNodeStyle,
  type MindmapRelation,
  type MindmapSummary,
  type MindmapSummaryBorderStyle,
  type MindmapSummaryStyle,
  type ParsedMindmapResult,
} from './types';

let seq = 0;

export function createMindmapId(prefix = 'mm'): string {
  seq += 1;
  return `${prefix}_${Date.now().toString(36)}_${seq}_${Math.random().toString(36).slice(2, 6)}`;
}

export const DEFAULT_MINDMAP_COLOR_PRESET_ID = 'minimal-blue-gray';

export const MINDMAP_COLOR_PRESETS: readonly MindmapColorPreset[] = [
  // ── 简约 ────────────────────────────────────────────
  {
    id: 'minimal-line',
    name: '极简素线',
    category: 'minimal',
    rootBg: '#FFFFFF',
    rootFg: '#0F172A',
    rootBorder: '#CBD5E1',
    canvasBg: '#FFFFFF',
    nodeBg: '#FFFFFF',
    nodeFg: '#1E293B',
    branches: ['#64748B', '#64748B', '#64748B', '#64748B', '#64748B', '#64748B'],
  },
  {
    id: 'minimal-graphite',
    name: '极简石墨',
    category: 'minimal',
    rootBg: '#1E293B',
    rootFg: '#F8FAFC',
    canvasBg: '#FAFAFA',
    nodeBg: '#FFFFFF',
    nodeFg: '#0F172A',
    branches: ['#475569', '#64748B', '#334155', '#52525B', '#475569', '#64748B'],
  },
  {
    id: 'minimal-blue-gray',
    name: '简约蓝灰',
    category: 'minimal',
    rootBg: '#2563EB',
    rootFg: '#FFFFFF',
    canvasBg: '#FFFFFF',
    nodeBg: '#EFF1F4',
    nodeFg: '#1F2329',
    nodeBorder: 'transparent',
    branches: ['#4C84FF', '#4C84FF', '#4C84FF', '#4C84FF', '#4C84FF', '#4C84FF'],
  },

  // ── 彩虹色 ──────────────────────────────────────────
  {
    id: 'modern-indigo',
    name: '现代靛蓝',
    category: 'rainbow',
    rootBg: '#2563EB',
    rootFg: '#FFFFFF',
    canvasBg: '#FFFFFF',
    fillPrimaryBranch: true,
    branches: ['#3B82F6', '#8B5CF6', '#10B981', '#F59E0B', '#EC4899', '#06B6D4'],
  },
  {
    id: 'rainbow-vivid',
    name: '活力彩虹',
    category: 'rainbow',
    rootBg: '#18181B',
    rootFg: '#FFFFFF',
    canvasBg: '#FFFFFF',
    fillPrimaryBranch: true,
    branches: ['#EF4444', '#22C55E', '#3B82F6', '#F97316', '#A855F7', '#06B6D4'],
  },
  {
    id: 'rainbow-pastel',
    name: '马卡龙彩',
    category: 'rainbow',
    rootBg: '#1E293B',
    rootFg: '#FFFFFF',
    canvasBg: '#FFFDF9',
    fillPrimaryBranch: true,
    branches: ['#A78BFA', '#38BDF8', '#FB7185', '#FBBF24', '#34D399', '#F472B6'],
  },
  {
    id: 'rainbow-retro',
    name: '复古暖彩',
    category: 'rainbow',
    rootBg: '#1C1917',
    rootFg: '#FAF5EC',
    canvasBg: '#FAF5EC',
    nodeFg: '#1C1917',
    fillPrimaryBranch: true,
    branches: ['#2B4C7E', '#C28A29', '#A8382B', '#2F6F62', '#7A4988', '#B85D3B'],
  },
  {
    id: 'rainbow-morandi',
    name: '莫兰迪灰',
    category: 'rainbow',
    rootBg: '#262626',
    rootFg: '#F5F5F5',
    canvasBg: '#F8F8F9',
    nodeFg: '#262626',
    fillPrimaryBranch: true,
    branches: ['#7C6F64', '#5B6D82', '#6B5B7B', '#6E8077', '#9B7E7E', '#7D8B74'],
  },
  {
    id: 'rainbow-botanical',
    name: '森系淡彩',
    category: 'rainbow',
    rootBg: '#1F2937',
    rootFg: '#FFFFFF',
    canvasBg: '#F6F8F6',
    nodeFg: '#1F2937',
    fillPrimaryBranch: true,
    branches: ['#6B9E9B', '#B8A674', '#B5838D', '#7E9F7E', '#6D88A8', '#C09878'],
  },

  // ── 浅色 ────────────────────────────────────────────
  {
    id: 'light-emerald',
    name: '清新薄荷',
    category: 'light',
    rootBg: '#16A34A',
    rootFg: '#FFFFFF',
    canvasBg: '#F4FBF6',
    nodeBg: '#ECFDF5',
    nodeFg: '#14532D',
    branches: ['#22C55E', '#16A34A', '#10B981', '#4ADE80', '#15803D', '#34D399'],
  },
  {
    id: 'warm-terracotta',
    name: '暖阳蜜桃',
    category: 'light',
    rootBg: '#EA580C',
    rootFg: '#FFFFFF',
    canvasBg: '#FFF9F5',
    nodeBg: '#FFF1E6',
    nodeFg: '#7C2D12',
    branches: ['#F97316', '#EA580C', '#FB923C', '#D97706', '#C2410C', '#F59E0B'],
  },
  {
    id: 'nordic-breeze',
    name: '北欧晴空',
    category: 'light',
    rootBg: '#0284C7',
    rootFg: '#FFFFFF',
    canvasBg: '#F3F9FF',
    nodeBg: '#E8F4FD',
    nodeFg: '#0C4A6E',
    branches: ['#0EA5E9', '#38BDF8', '#0284C7', '#2563EB', '#06B6D4', '#60A5FA'],
  },
  {
    id: 'forest-sage',
    name: '翡翠自然',
    category: 'light',
    rootBg: '#0F766E',
    rootFg: '#FFFFFF',
    canvasBg: '#F3F9F8',
    nodeBg: '#E6F4F1',
    nodeFg: '#134E4A',
    branches: ['#0D9488', '#14B8A6', '#0F766E', '#059669', '#2DD4BF', '#047857'],
  },
  {
    id: 'sakura-dusk',
    name: '暮色樱紫',
    category: 'light',
    rootBg: '#6D28D9',
    rootFg: '#FFFFFF',
    canvasBg: '#FAF6FF',
    nodeBg: '#F3E8FF',
    nodeFg: '#3B0764',
    branches: ['#7C3AED', '#8B5CF6', '#9333EA', '#A855F7', '#6D28D9', '#C084FC'],
  },
  {
    id: 'light-navy',
    name: '商务靛青',
    category: 'light',
    rootBg: '#1E3A5F',
    rootFg: '#FFFFFF',
    canvasBg: '#F5F8FC',
    nodeBg: '#EBF1F8',
    nodeFg: '#1E293B',
    branches: ['#2B547E', '#3B6998', '#1E40AF', '#4A7AB5', '#334155', '#64748B'],
  },

  // ── 深色 ────────────────────────────────────────────
  {
    id: 'dark-obsidian',
    name: '极夜曜石',
    category: 'dark',
    rootBg: '#E2E8F0',
    rootFg: '#0F172A',
    canvasBg: '#121316',
    nodeBg: '#1E2025',
    nodeFg: '#E2E8F0',
    isDarkSurface: true,
    branches: ['#64748B', '#94A3B8', '#475569', '#64748B', '#94A3B8', '#475569'],
  },
  {
    id: 'dark-midnight',
    name: '午夜深蓝',
    category: 'dark',
    rootBg: '#93C5FD',
    rootFg: '#0F172A',
    canvasBg: '#0B1120',
    nodeBg: '#172033',
    nodeFg: '#E2E8F0',
    isDarkSurface: true,
    branches: ['#3B82F6', '#60A5FA', '#38BDF8', '#818CF8', '#2563EB', '#0EA5E9'],
  },
  {
    id: 'dark-amethyst',
    name: '暗夜紫晶',
    category: 'dark',
    rootBg: '#C4B5FD',
    rootFg: '#1E1B4B',
    canvasBg: '#140E1F',
    nodeBg: '#231A33',
    nodeFg: '#EDE9FE',
    isDarkSurface: true,
    branches: ['#8B5CF6', '#A78BFA', '#C084FC', '#818CF8', '#7C3AED', '#E879F9'],
  },
  {
    id: 'dark-olive',
    name: '暗林苔绿',
    category: 'dark',
    rootBg: '#84CC16',
    rootFg: '#1A2E05',
    canvasBg: '#11160E',
    nodeBg: '#1D2518',
    nodeFg: '#ECFCCB',
    isDarkSurface: true,
    branches: ['#65A30D', '#84CC16', '#4D7C0F', '#A3E635', '#22C55E', '#16A34A'],
  },
  {
    id: 'dark-amber',
    name: '黑金琥珀',
    category: 'dark',
    rootBg: '#F59E0B',
    rootFg: '#1C1917',
    canvasBg: '#17120D',
    nodeBg: '#261E16',
    nodeFg: '#FEF3C7',
    isDarkSurface: true,
    branches: ['#D97706', '#F59E0B', '#B45309', '#FBBF24', '#EA580C', '#F97316'],
  },
  {
    id: 'dark-rose',
    name: '暗夜玫瑰',
    category: 'dark',
    rootBg: '#FB7185',
    rootFg: '#1F0A10',
    canvasBg: '#190F14',
    nodeBg: '#2B1821',
    nodeFg: '#FFE4E6',
    isDarkSurface: true,
    branches: ['#F43F5E', '#FB7185', '#E11D48', '#EC4899', '#F472B6', '#BE123C'],
  },
];

const VALID_LAYOUTS = new Set<MindmapLayoutType>([
  'logic-right',
  'logic-left',
  'balanced',
  'org-down',
  'tree-right',
]);

const VALID_EDGE_STYLES = new Set<MindmapEdgeStyle>([
  'bezier',
  'step',
  'sharp-step',
  'bevel-step',
  'arc',
  'straight',
]);

const VALID_LINE_DASHES = new Set<MindmapLineDash>(['solid', 'dashed', 'dotted']);
const VALID_LINE_MARKERS = new Set<MindmapLineMarker>(['none', 'dot', 'arrow']);
const VALID_LINE_WIDTHS = new Set<MindmapLineWidth>(['thin', 'medium', 'thick']);

const VALID_LAYOUT_DENSITIES = new Set<MindmapLayoutDensity>(['compact', 'default', 'relaxed']);

function parseBranchLineConfig(raw: unknown): MindmapBranchLineConfig | undefined {
  if (!raw || typeof raw !== 'object') return undefined;
  const r = raw as Record<string, unknown>;
  const cfg: MindmapBranchLineConfig = {};
  if (VALID_EDGE_STYLES.has(r.edgeStyle as MindmapEdgeStyle)) {
    cfg.edgeStyle = r.edgeStyle as MindmapEdgeStyle;
  }
  if (VALID_LINE_DASHES.has(r.lineDash as MindmapLineDash)) {
    cfg.lineDash = r.lineDash as MindmapLineDash;
  }
  if (VALID_LINE_MARKERS.has(r.startMarker as MindmapLineMarker)) {
    cfg.startMarker = r.startMarker as MindmapLineMarker;
  }
  if (VALID_LINE_MARKERS.has(r.endMarker as MindmapLineMarker)) {
    cfg.endMarker = r.endMarker as MindmapLineMarker;
  }
  if (VALID_LINE_WIDTHS.has(r.lineWidth as MindmapLineWidth)) {
    cfg.lineWidth = r.lineWidth as MindmapLineWidth;
  }
  if (typeof r.color === 'string' && r.color.trim()) {
    cfg.color = r.color.trim();
  }
  return Object.keys(cfg).length > 0 ? cfg : undefined;
}

function parseSummaryStyle(raw: unknown): MindmapSummaryStyle | undefined {
  if (!raw || typeof raw !== 'object') return undefined;
  const r = raw as Record<string, unknown>;
  const style: MindmapSummaryStyle = {};
  if (
    r.shape === 'rounded' ||
    r.shape === 'pill' ||
    r.shape === 'underline' ||
    r.shape === 'rectangle'
  ) {
    style.shape = r.shape as MindmapNodeShape;
  }
  if (r.borderStyle === 'none' || r.borderStyle === 'solid' || r.borderStyle === 'dashed') {
    style.borderStyle = r.borderStyle as MindmapSummaryBorderStyle;
  }
  if (typeof r.borderColor === 'string' && r.borderColor.trim()) {
    style.borderColor = r.borderColor.trim();
  }
  if (typeof r.fillColor === 'string' && r.fillColor.trim()) {
    style.fillColor = r.fillColor.trim();
  }
  if (typeof r.textColor === 'string' && r.textColor.trim()) {
    style.textColor = r.textColor.trim();
  }
  if (typeof r.highlightColor === 'string' && r.highlightColor.trim()) {
    style.highlightColor = r.highlightColor.trim();
  }
  if (typeof r.bold === 'boolean') style.bold = r.bold;
  if (typeof r.italic === 'boolean') style.italic = r.italic;
  if (typeof r.underline === 'boolean') style.underline = r.underline;
  if (typeof r.strikethrough === 'boolean') style.strikethrough = r.strikethrough;
  if (VALID_LINE_DASHES.has(r.bracketDash as MindmapLineDash)) {
    style.bracketDash = r.bracketDash as MindmapLineDash;
  }
  if (VALID_LINE_MARKERS.has(r.bracketMarker as MindmapLineMarker)) {
    style.bracketMarker = r.bracketMarker as MindmapLineMarker;
  }
  if (typeof r.bracketColor === 'string' && r.bracketColor.trim()) {
    style.bracketColor = r.bracketColor.trim();
  }
  return Object.keys(style).length > 0 ? style : undefined;
}

function parseNodeStyle(raw: unknown): MindmapNodeStyle | undefined {
  if (!raw || typeof raw !== 'object') return undefined;
  const r = raw as Record<string, unknown>;
  const style: MindmapNodeStyle = {};
  if (typeof r.fillColor === 'string' && r.fillColor) style.fillColor = r.fillColor;
  if (typeof r.highlightColor === 'string' && r.highlightColor) {
    style.highlightColor = r.highlightColor;
  }
  if (typeof r.textColor === 'string' && r.textColor) style.textColor = r.textColor;
  if (typeof r.borderColor === 'string' && r.borderColor) style.borderColor = r.borderColor;
  if (
    r.shape === 'rounded' ||
    r.shape === 'pill' ||
    r.shape === 'underline' ||
    r.shape === 'rectangle'
  ) {
    style.shape = r.shape;
  }
  if (typeof r.fontSize === 'number' && Number.isFinite(r.fontSize)) {
    style.fontSize = Math.max(10, Math.min(32, Math.round(r.fontSize)));
  }
  if (typeof r.bold === 'boolean') style.bold = r.bold;
  if (typeof r.italic === 'boolean') style.italic = r.italic;
  if (typeof r.underline === 'boolean') style.underline = r.underline;
  if (typeof r.strikethrough === 'boolean') style.strikethrough = r.strikethrough;
  const parsedBranchLine = parseBranchLineConfig(r.branchLine);
  if (parsedBranchLine) style.branchLine = parsedBranchLine;
  return Object.keys(style).length > 0 ? style : undefined;
}

export function getMindmapColorPreset(presetId?: string): MindmapColorPreset {
  return (
    MINDMAP_COLOR_PRESETS.find((p) => p.id === presetId) ??
    MINDMAP_COLOR_PRESETS.find((p) => p.id === DEFAULT_MINDMAP_COLOR_PRESET_ID) ??
    MINDMAP_COLOR_PRESETS[0]!
  );
}

export const MINDMAP_DEFAULT_STYLE_STORAGE_KEY = 'sedge:mindmap:default-style:v1';

export interface MindmapDefaultStyle {
  readonly layout: MindmapLayoutType;
  readonly layoutDensity?: MindmapLayoutDensity;
  readonly colorPresetId: string;
  readonly canvasBg?: string;
  readonly edgeStyle: MindmapEdgeStyle;
  readonly branchLineColor?: string;
  readonly branchLineStyle?: MindmapBranchLineConfig;
  readonly rainbowLines?: boolean;
}

export function loadMindmapDefaultStyle(): MindmapDefaultStyle | null {
  try {
    if (typeof localStorage === 'undefined') return null;
    const raw = localStorage.getItem(MINDMAP_DEFAULT_STYLE_STORAGE_KEY);
    if (!raw) return null;
    const parsed = JSON.parse(raw) as Record<string, unknown>;
    const layout = VALID_LAYOUTS.has(parsed.layout as MindmapLayoutType)
      ? (parsed.layout as MindmapLayoutType)
      : 'logic-right';
    const layoutDensity = VALID_LAYOUT_DENSITIES.has(parsed.layoutDensity as MindmapLayoutDensity)
      ? (parsed.layoutDensity as MindmapLayoutDensity)
      : undefined;
    const colorPresetId =
      typeof parsed.colorPresetId === 'string' &&
      MINDMAP_COLOR_PRESETS.some((p) => p.id === parsed.colorPresetId)
        ? parsed.colorPresetId
        : DEFAULT_MINDMAP_COLOR_PRESET_ID;
    const canvasBg =
      typeof parsed.canvasBg === 'string' && parsed.canvasBg.trim()
        ? parsed.canvasBg.trim()
        : undefined;
    const edgeStyle = VALID_EDGE_STYLES.has(parsed.edgeStyle as MindmapEdgeStyle)
      ? (parsed.edgeStyle as MindmapEdgeStyle)
      : 'step';
    const branchLineColor =
      typeof parsed.branchLineColor === 'string' && parsed.branchLineColor.trim()
        ? parsed.branchLineColor.trim()
        : undefined;
    const branchLineStyle = parseBranchLineConfig(parsed.branchLineStyle);
    const rainbowLines = typeof parsed.rainbowLines === 'boolean' ? parsed.rainbowLines : undefined;
    return {
      layout,
      ...(layoutDensity ? { layoutDensity } : {}),
      colorPresetId,
      ...(canvasBg ? { canvasBg } : {}),
      edgeStyle,
      ...(branchLineColor ? { branchLineColor } : {}),
      ...(branchLineStyle ? { branchLineStyle } : {}),
      ...(rainbowLines !== undefined ? { rainbowLines } : {}),
    };
  } catch {
    return null;
  }
}

export function saveMindmapDefaultStyle(style: MindmapDefaultStyle): void {
  try {
    if (typeof localStorage === 'undefined') return;
    localStorage.setItem(MINDMAP_DEFAULT_STYLE_STORAGE_KEY, JSON.stringify(style));
  } catch {
    // 忽略受限存储环境异常
  }
}

export function createEmptyMindmapDocument(
  title = t('mindmap:defaults.centralTopic')
): MindmapDocumentV1 {
  const saved = loadMindmapDefaultStyle();
  return {
    format: 'sedge-mindmap',
    schemaVersion: CURRENT_MINDMAP_SCHEMA_VERSION,
    title,
    updatedAt: new Date().toISOString(),
    layout: saved?.layout ?? 'logic-right',
    ...(saved?.layoutDensity ? { layoutDensity: saved.layoutDensity } : {}),
    colorPresetId: saved?.colorPresetId ?? DEFAULT_MINDMAP_COLOR_PRESET_ID,
    ...(saved?.canvasBg ? { canvasBg: saved.canvasBg } : {}),
    edgeStyle: saved?.edgeStyle ?? 'step',
    ...(saved?.branchLineColor ? { branchLineColor: saved.branchLineColor } : {}),
    ...(saved?.branchLineStyle ? { branchLineStyle: saved.branchLineStyle } : {}),
    ...(saved?.rainbowLines !== undefined ? { rainbowLines: saved.rainbowLines } : {}),
    rootId: 'root',
    nodes: {
      root: {
        id: 'root',
        text: title,
        childrenIds: ['n1', 'n2'],
        collapsed: false,
      },
      n1: { id: 'n1', text: t('mindmap:defaults.branchTopic', { index: 1 }), childrenIds: [], collapsed: false },
      n2: { id: 'n2', text: t('mindmap:defaults.branchTopic', { index: 2 }), childrenIds: [], collapsed: false },
    },
    relations: [],
  };
}

export function parseMindmapDocument(
  rawContent: string,
  fallbackTitle = t('mindmap:defaults.centralTopic')
): ParsedMindmapResult {
  if (!rawContent || !rawContent.trim()) {
    return { document: createEmptyMindmapDocument(fallbackTitle), readOnly: false };
  }
  try {
    const parsed = JSON.parse(rawContent) as Record<string, unknown>;
    const schemaVersion =
      typeof parsed.schemaVersion === 'number'
        ? parsed.schemaVersion
        : CURRENT_MINDMAP_SCHEMA_VERSION;
    const readOnly = schemaVersion > CURRENT_MINDMAP_SCHEMA_VERSION;
    const readOnlyReason = readOnly
      ? t('mindmap:readOnly.newerVersion', {
          version: schemaVersion,
          current: CURRENT_MINDMAP_SCHEMA_VERSION,
        })
      : undefined;

    const layout: MindmapLayoutType = VALID_LAYOUTS.has(parsed.layout as MindmapLayoutType)
      ? (parsed.layout as MindmapLayoutType)
      : 'logic-right';
    const layoutDensity: MindmapLayoutDensity | undefined = VALID_LAYOUT_DENSITIES.has(
      parsed.layoutDensity as MindmapLayoutDensity
    )
      ? (parsed.layoutDensity as MindmapLayoutDensity)
      : undefined;
    const edgeStyle: MindmapEdgeStyle | undefined = VALID_EDGE_STYLES.has(
      parsed.edgeStyle as MindmapEdgeStyle
    )
      ? (parsed.edgeStyle as MindmapEdgeStyle)
      : undefined;
    const canvasBg =
      typeof parsed.canvasBg === 'string' && parsed.canvasBg.trim()
        ? parsed.canvasBg.trim()
        : undefined;
    const branchLineColor =
      typeof parsed.branchLineColor === 'string' && parsed.branchLineColor.trim()
        ? parsed.branchLineColor.trim()
        : undefined;
    const branchLineStyle = parseBranchLineConfig(parsed.branchLineStyle);
    const rainbowLines = typeof parsed.rainbowLines === 'boolean' ? parsed.rainbowLines : undefined;
    const rootId = typeof parsed.rootId === 'string' && parsed.rootId ? parsed.rootId : 'root';
    const rawNodes = (parsed.nodes ?? {}) as Record<string, Record<string, unknown>>;
    const nodes: Record<string, MindmapNode> = {};

    for (const [id, raw] of Object.entries(rawNodes)) {
      if (!raw || typeof raw !== 'object') continue;
      const nodeId = typeof raw.id === 'string' && raw.id ? raw.id : id;
      const parsedStyle = parseNodeStyle(raw.style);
      const tags = Array.isArray(raw.tags)
        ? (raw.tags as unknown[]).filter((t): t is string => typeof t === 'string' && t.trim().length > 0)
        : undefined;
      const markers = Array.isArray(raw.markers)
        ? (raw.markers as unknown[]).filter((m): m is string => typeof m === 'string' && m.trim().length > 0)
        : undefined;
      const rawTask = raw.task && typeof raw.task === 'object' ? (raw.task as Record<string, unknown>) : null;

      nodes[nodeId] = {
        id: nodeId,
        text: typeof raw.text === 'string' ? raw.text : '',
        childrenIds: Array.isArray(raw.childrenIds)
          ? (raw.childrenIds as unknown[]).filter((c): c is string => typeof c === 'string')
          : [],
        collapsed: Boolean(raw.collapsed),
        ...(typeof raw.note === 'string' ? { note: raw.note } : {}),
        ...(typeof raw.docLink === 'string' ? { docLink: raw.docLink } : {}),
        ...(typeof raw.externalUrl === 'string' ? { externalUrl: raw.externalUrl } : {}),
        ...(typeof raw.branchColor === 'string' ? { branchColor: raw.branchColor } : {}),
        ...(raw.side === 'left' || raw.side === 'right' ? { side: raw.side } : {}),
        ...(tags && tags.length > 0 ? { tags } : {}),
        ...(markers && markers.length > 0 ? { markers } : {}),
        ...(rawTask ? { task: { checked: Boolean(rawTask.checked) } } : {}),
        ...(parsedStyle ? { style: parsedStyle } : {}),
      };
    }

    if (!nodes[rootId]) {
      return {
        document: createEmptyMindmapDocument(fallbackTitle),
        readOnly: true,
        readOnlyReason: t('mindmap:readOnly.missingRoot'),
      };
    }

    // 清理不存在的子节点引用并从 rootId 做 DFS 去环与去重父，彻底杜绝布局栈溢出
    const visited = new Set<string>();
    const pruneTree = (id: string) => {
      visited.add(id);
      const cur = nodes[id];
      if (!cur) return;
      const validChildren: string[] = [];
      for (const cid of cur.childrenIds) {
        if (!nodes[cid] || cid === id || visited.has(cid)) continue;
        validChildren.push(cid);
        pruneTree(cid);
      }
      cur.childrenIds = validChildren;
    };
    pruneTree(rootId);

    const rawRelations = Array.isArray(parsed.relations) ? parsed.relations : [];
    const relations: MindmapRelation[] = [];
    for (const r of rawRelations) {
      if (!r || typeof r !== 'object') continue;
      const rec = r as Record<string, unknown>;
      const fromNodeId = typeof rec.fromNodeId === 'string' ? rec.fromNodeId : '';
      const toNodeId = typeof rec.toNodeId === 'string' ? rec.toNodeId : '';
      if (nodes[fromNodeId] && nodes[toNodeId] && fromNodeId !== toNodeId) {
        const parseOffset = (val: unknown) => {
          if (!val || typeof val !== 'object') return undefined;
          const o = val as Record<string, unknown>;
          if (typeof o.dx === 'number' && Number.isFinite(o.dx) && typeof o.dy === 'number' && Number.isFinite(o.dy)) {
            return { dx: o.dx, dy: o.dy };
          }
          return undefined;
        };
        const parseMarker = (val: unknown): 'none' | 'dot' | 'arrow' | undefined =>
          val === 'none' || val === 'dot' || val === 'arrow' ? val : undefined;
        const c1 = parseOffset(rec.control1);
        const c2 = parseOffset(rec.control2);
        const startMarker = parseMarker(rec.startMarker);
        const endMarker = parseMarker(rec.endMarker);
        const labelOrientation =
          rec.labelOrientation === 'horizontal' || rec.labelOrientation === 'aligned'
            ? rec.labelOrientation
            : undefined;
        relations.push({
          id: typeof rec.id === 'string' ? rec.id : createMindmapId('rel'),
          fromNodeId,
          toNodeId,
          ...(typeof rec.label === 'string' ? { label: rec.label } : {}),
          ...(labelOrientation ? { labelOrientation } : {}),
          ...(typeof rec.color === 'string' ? { color: rec.color } : {}),
          ...(typeof rec.dashed === 'boolean' ? { dashed: rec.dashed } : {}),
          ...(typeof rec.strokeWidth === 'number' && Number.isFinite(rec.strokeWidth)
            ? { strokeWidth: Math.max(1, Math.min(6, rec.strokeWidth)) }
            : {}),
          ...(startMarker ? { startMarker } : {}),
          ...(endMarker ? { endMarker } : {}),
          ...(c1 ? { control1: c1 } : {}),
          ...(c2 ? { control2: c2 } : {}),
        });
      }
    }

    const rawSummaries = Array.isArray(parsed.summaries) ? parsed.summaries : [];
    const summaries: MindmapSummary[] = [];
    for (const s of rawSummaries) {
      if (!s || typeof s !== 'object') continue;
      const rec = s as Record<string, unknown>;
      const parentId = typeof rec.parentId === 'string' ? rec.parentId : '';
      const parent = nodes[parentId];
      const startIndex = typeof rec.startIndex === 'number' ? Math.floor(rec.startIndex) : -1;
      const endIndex = typeof rec.endIndex === 'number' ? Math.floor(rec.endIndex) : -1;
      if (
        parent &&
        startIndex >= 0 &&
        endIndex >= startIndex &&
        endIndex < parent.childrenIds.length
      ) {
        const parsedSummaryStyle = parseSummaryStyle(rec.style);
        summaries.push({
          id: typeof rec.id === 'string' ? rec.id : createMindmapId('sum'),
          parentId,
          startIndex,
          endIndex,
          text: typeof rec.text === 'string' ? rec.text : '',
          ...(parsedSummaryStyle ? { style: parsedSummaryStyle } : {}),
        });
      }
    }

    const rawBoundaries = Array.isArray(parsed.boundaries) ? parsed.boundaries : [];
    const boundaries: MindmapBoundary[] = [];
    for (const b of rawBoundaries) {
      if (!b || typeof b !== 'object') continue;
      const rec = b as Record<string, unknown>;
      const nodeId = typeof rec.nodeId === 'string' ? rec.nodeId : '';
      if (nodes[nodeId]) {
        boundaries.push({
          id: typeof rec.id === 'string' ? rec.id : createMindmapId('bnd'),
          nodeId,
          ...(typeof rec.label === 'string' ? { label: rec.label } : {}),
          ...(typeof rec.color === 'string' ? { color: rec.color } : {}),
        });
      }
    }

    return {
      document: {
        format: 'sedge-mindmap',
        schemaVersion,
        title:
          typeof parsed.title === 'string' && parsed.title.trim()
            ? parsed.title
            : nodes[rootId]!.text || fallbackTitle,
        ...(typeof parsed.icon === 'string' && parsed.icon.trim()
          ? { icon: parsed.icon.trim() }
          : {}),
        updatedAt: typeof parsed.updatedAt === 'string' ? parsed.updatedAt : new Date().toISOString(),
        layout,
        ...(layoutDensity ? { layoutDensity } : {}),
        colorPresetId:
          typeof parsed.colorPresetId === 'string'
            ? parsed.colorPresetId
            : DEFAULT_MINDMAP_COLOR_PRESET_ID,
        ...(canvasBg ? { canvasBg } : {}),
        ...(edgeStyle ? { edgeStyle } : {}),
        ...(branchLineColor ? { branchLineColor } : {}),
        ...(branchLineStyle ? { branchLineStyle } : {}),
        ...(rainbowLines !== undefined ? { rainbowLines } : {}),
        rootId,
        nodes,
        relations,
        ...(summaries.length > 0 ? { summaries } : {}),
        ...(boundaries.length > 0 ? { boundaries } : {}),
      },
      readOnly,
      readOnlyReason,
    };
  } catch {
    return {
      document: createEmptyMindmapDocument(fallbackTitle),
      readOnly: true,
      readOnlyReason: t('mindmap:readOnly.corruptedJson'),
    };
  }
}

export function serializeMindmapDocument(doc: MindmapDocumentV1): string {
  return JSON.stringify(
    {
      ...doc,
      format: 'sedge-mindmap',
      updatedAt: new Date().toISOString(),
    },
    null,
    2
  );
}

/**
 * 构建 O(1) 父节点查找表
 */
export function buildParentMap(doc: MindmapDocumentV1): Map<string, string> {
  const map = new Map<string, string>();
  for (const node of Object.values(doc.nodes)) {
    for (const cid of node.childrenIds) {
      map.set(cid, node.id);
    }
  }
  return map;
}

export function findParentId(
  doc: MindmapDocumentV1,
  targetId: string,
  parentMap?: Map<string, string>
): string | null {
  if (targetId === doc.rootId) return null;
  if (parentMap) return parentMap.get(targetId) ?? null;
  for (const node of Object.values(doc.nodes)) {
    if (node.childrenIds.includes(targetId)) {
      return node.id;
    }
  }
  return null;
}

export function isDescendantOf(
  doc: MindmapDocumentV1,
  candidateId: string,
  ancestorId: string
): boolean {
  if (candidateId === ancestorId) return true;
  const ancestor = doc.nodes[ancestorId];
  if (!ancestor) return false;
  const visited = new Set<string>();
  const stack = [...ancestor.childrenIds];
  while (stack.length > 0) {
    const cur = stack.pop()!;
    if (cur === candidateId) return true;
    if (visited.has(cur)) continue;
    visited.add(cur);
    const n = doc.nodes[cur];
    if (n) stack.push(...n.childrenIds);
  }
  return false;
}

export function countHiddenDescendants(doc: MindmapDocumentV1, nodeId: string): number {
  const start = doc.nodes[nodeId];
  if (!start) return 0;
  let count = 0;
  const visited = new Set<string>([nodeId]);
  const stack = [...start.childrenIds];
  while (stack.length > 0) {
    const id = stack.pop()!;
    if (visited.has(id)) continue;
    visited.add(id);
    const n = doc.nodes[id];
    if (!n) continue;
    count += 1;
    stack.push(...n.childrenIds);
  }
  return count;
}

export function addChildNode(
  doc: MindmapDocumentV1,
  parentId: string,
  text = t('mindmap:defaults.newNode')
): { doc: MindmapDocumentV1; newNodeId: string } {
  const parent = doc.nodes[parentId];
  if (!parent) return { doc, newNodeId: parentId };
  const newNodeId = createMindmapId('n');
  const nextNodes: Record<string, MindmapNode> = {
    ...doc.nodes,
    [parentId]: {
      ...parent,
      collapsed: false,
      childrenIds: [...parent.childrenIds, newNodeId],
    },
    [newNodeId]: {
      id: newNodeId,
      text,
      childrenIds: [],
      collapsed: false,
    },
  };
  return { doc: { ...doc, nodes: nextNodes }, newNodeId };
}

export function addSiblingNode(
  doc: MindmapDocumentV1,
  nodeId: string,
  text = t('mindmap:defaults.siblingNode')
): { doc: MindmapDocumentV1; newNodeId: string } {
  if (nodeId === doc.rootId) {
    return addChildNode(doc, doc.rootId, text);
  }
  const parentId = findParentId(doc, nodeId);
  if (!parentId) return { doc, newNodeId: nodeId };
  const parent = doc.nodes[parentId]!;
  const idx = parent.childrenIds.indexOf(nodeId);
  const newNodeId = createMindmapId('n');
  const nextChildren = [...parent.childrenIds];
  nextChildren.splice(idx + 1, 0, newNodeId);

  return {
    doc: {
      ...doc,
      nodes: {
        ...doc.nodes,
        [parentId]: { ...parent, childrenIds: nextChildren },
        [newNodeId]: { id: newNodeId, text, childrenIds: [], collapsed: false },
      },
    },
    newNodeId,
  };
}

export function updateNode(
  doc: MindmapDocumentV1,
  nodeId: string,
  patch: Partial<Omit<MindmapNode, 'id' | 'childrenIds'>>
): MindmapDocumentV1 {
  const cur = doc.nodes[nodeId];
  if (!cur) return doc;
  const nextNode = { ...cur, ...patch };
  return {
    ...doc,
    title: nodeId === doc.rootId && typeof patch.text === 'string' && patch.text.trim()
      ? patch.text.trim()
      : doc.title,
    nodes: { ...doc.nodes, [nodeId]: nextNode },
  };
}

export function toggleCollapse(doc: MindmapDocumentV1, nodeId: string): MindmapDocumentV1 {
  const cur = doc.nodes[nodeId];
  if (!cur || cur.childrenIds.length === 0) return doc;
  return updateNode(doc, nodeId, { collapsed: !cur.collapsed });
}

export function deleteSubtree(
  doc: MindmapDocumentV1,
  nodeId: string
): { doc: MindmapDocumentV1; nextFocusId: string } {
  if (nodeId === doc.rootId) {
    return { doc, nextFocusId: doc.rootId };
  }
  const parentId = findParentId(doc, nodeId);
  if (!parentId) return { doc, nextFocusId: doc.rootId };

  const parent = doc.nodes[parentId]!;
  const oldIdx = parent.childrenIds.indexOf(nodeId);
  const toRemove = new Set<string>();
  const stack = [nodeId];
  while (stack.length > 0) {
    const id = stack.pop()!;
    if (toRemove.has(id)) continue;
    toRemove.add(id);
    const n = doc.nodes[id];
    if (n) stack.push(...n.childrenIds);
  }

  const nextNodes: Record<string, MindmapNode> = {};
  for (const [id, n] of Object.entries(doc.nodes)) {
    if (!toRemove.has(id)) {
      nextNodes[id] =
        id === parentId
          ? { ...n, childrenIds: n.childrenIds.filter((c) => c !== nodeId) }
          : n;
    }
  }

  const remainingSiblings = nextNodes[parentId]!.childrenIds;
  const nextFocusId =
    remainingSiblings[Math.max(0, Math.min(oldIdx, remainingSiblings.length - 1))] ?? parentId;

  return {
    doc: {
      ...doc,
      nodes: nextNodes,
      ...pruneAnnotations(doc, nextNodes),
    },
    nextFocusId,
  };
}

/**
 * 清理失效的关联线、概要与外框
 */
function pruneAnnotations(
  doc: MindmapDocumentV1,
  nextNodes: Record<string, MindmapNode>
): Pick<MindmapDocumentV1, 'relations' | 'summaries' | 'boundaries'> {
  const relations = doc.relations.filter(
    (r) => Boolean(nextNodes[r.fromNodeId]) && Boolean(nextNodes[r.toNodeId]) && r.fromNodeId !== r.toNodeId
  );
  const summaries = (doc.summaries ?? []).filter((s) => {
    const parent = nextNodes[s.parentId];
    return Boolean(
      parent && s.startIndex >= 0 && s.endIndex >= s.startIndex && s.endIndex < parent.childrenIds.length
    );
  });
  const boundaries = (doc.boundaries ?? []).filter((b) => Boolean(nextNodes[b.nodeId]));
  return {
    relations,
    ...(summaries.length > 0 ? { summaries } : { summaries: undefined }),
    ...(boundaries.length > 0 ? { boundaries } : { boundaries: undefined }),
  };
}

/**
 * 仅删除单个节点，将其子节点提升至原父节点的原位置（对应 Backspace 语义，防误删整棵子树）
 */
export function deleteSingleNode(
  doc: MindmapDocumentV1,
  nodeId: string
): { doc: MindmapDocumentV1; nextFocusId: string } {
  if (nodeId === doc.rootId) {
    return { doc, nextFocusId: doc.rootId };
  }
  const parentId = findParentId(doc, nodeId);
  if (!parentId) return { doc, nextFocusId: doc.rootId };

  const target = doc.nodes[nodeId];
  const parent = doc.nodes[parentId];
  if (!target || !parent) return { doc, nextFocusId: doc.rootId };

  const oldIdx = parent.childrenIds.indexOf(nodeId);
  const nextChildren = [...parent.childrenIds];
  nextChildren.splice(oldIdx, 1, ...target.childrenIds);

  const nextNodes: Record<string, MindmapNode> = {};
  for (const [id, n] of Object.entries(doc.nodes)) {
    if (id === nodeId) continue;
    nextNodes[id] = id === parentId ? { ...n, childrenIds: nextChildren } : n;
  }

  const nextFocusId =
    target.childrenIds[0] ??
    nextChildren[Math.max(0, Math.min(oldIdx, nextChildren.length - 1))] ??
    parentId;

  return {
    doc: {
      ...doc,
      nodes: nextNodes,
      ...pruneAnnotations(doc, nextNodes),
    },
    nextFocusId,
  };
}

/**
 * 批量删除多个选中的节点及其子树（自动跳过根节点以及祖先已被选中的冗余后代）
 */
export function deleteNodes(
  doc: MindmapDocumentV1,
  nodeIds: readonly string[]
): { doc: MindmapDocumentV1; nextFocusId: string } {
  const uniqueIds = Array.from(new Set(nodeIds)).filter(
    (id) => id !== doc.rootId && Boolean(doc.nodes[id])
  );
  if (uniqueIds.length === 0) {
    return { doc, nextFocusId: doc.rootId };
  }
  // 过滤掉祖先已经在待删除集合里的节点
  const topIds = uniqueIds.filter(
    (id) => !uniqueIds.some((other) => other !== id && isDescendantOf(doc, id, other))
  );

  let curDoc = doc;
  let lastFocus = doc.rootId;
  for (const id of topIds) {
    if (!curDoc.nodes[id]) continue;
    const res = deleteSubtree(curDoc, id);
    curDoc = res.doc;
    lastFocus = res.nextFocusId;
  }
  return {
    doc: {
      ...curDoc,
      ...pruneAnnotations(curDoc, curDoc.nodes),
    },
    nextFocusId: curDoc.nodes[lastFocus] ? lastFocus : curDoc.rootId,
  };
}

/**
 * 在选中节点与原父节点之间插入一个新父节点（对应 Shift+Tab）
 */
export function insertParentNode(
  doc: MindmapDocumentV1,
  nodeId: string,
  text = t('mindmap:defaults.parentTopic')
): { doc: MindmapDocumentV1; newNodeId: string } {
  if (nodeId === doc.rootId) return { doc, newNodeId: nodeId };
  const parentId = findParentId(doc, nodeId);
  if (!parentId) return { doc, newNodeId: nodeId };
  const parent = doc.nodes[parentId]!;
  const target = doc.nodes[nodeId]!;
  const idx = parent.childrenIds.indexOf(nodeId);
  if (idx === -1) return { doc, newNodeId: nodeId };

  const newNodeId = createMindmapId('n');
  const nextParentChildren = [...parent.childrenIds];
  nextParentChildren[idx] = newNodeId;

  const nextNodes: Record<string, MindmapNode> = {
    ...doc.nodes,
    [parentId]: { ...parent, childrenIds: nextParentChildren },
    [newNodeId]: {
      id: newNodeId,
      text,
      childrenIds: [nodeId],
      collapsed: false,
      ...(parentId === doc.rootId && target.side ? { side: target.side } : {}),
      ...(target.branchColor ? { branchColor: target.branchColor } : {}),
    },
  };

  return { doc: { ...doc, nodes: nextNodes }, newNodeId };
}

/**
 * 同级节点上移 / 下移排序（对应 Alt+ArrowUp / Alt+ArrowDown）
 */
export function reorderSibling(
  doc: MindmapDocumentV1,
  nodeId: string,
  direction: 'up' | 'down'
): MindmapDocumentV1 {
  if (nodeId === doc.rootId) return doc;
  const parentId = findParentId(doc, nodeId);
  if (!parentId) return doc;
  const parent = doc.nodes[parentId]!;
  const idx = parent.childrenIds.indexOf(nodeId);
  if (idx === -1) return doc;
  const targetIdx = direction === 'up' ? idx - 1 : idx + 1;
  if (targetIdx < 0 || targetIdx >= parent.childrenIds.length) return doc;

  const nextChildren = [...parent.childrenIds];
  const [moved] = nextChildren.splice(idx, 1);
  nextChildren.splice(targetIdx, 0, moved!);

  return {
    ...doc,
    nodes: {
      ...doc.nodes,
      [parentId]: { ...parent, childrenIds: nextChildren },
    },
  };
}

/**
 * 克隆子树到目标父节点下（用于 Ctrl+D 复制节点、剪贴板粘贴）
 */
export interface MindmapClipboardTree {
  text: string;
  note?: string;
  docLink?: string;
  externalUrl?: string;
  branchColor?: string;
  tags?: string[];
  markers?: string[];
  task?: { checked: boolean };
  style?: MindmapNodeStyle;
  children: MindmapClipboardTree[];
}

export function serializeSubtreeToClipboard(
  doc: MindmapDocumentV1,
  nodeId: string,
  visited = new Set<string>()
): MindmapClipboardTree | null {
  if (visited.has(nodeId)) return null;
  const node = doc.nodes[nodeId];
  if (!node) return null;
  visited.add(nodeId);
  return {
    text: node.text,
    ...(node.note ? { note: node.note } : {}),
    ...(node.docLink ? { docLink: node.docLink } : {}),
    ...(node.externalUrl ? { externalUrl: node.externalUrl } : {}),
    ...(node.branchColor ? { branchColor: node.branchColor } : {}),
    ...(node.tags && node.tags.length > 0 ? { tags: [...node.tags] } : {}),
    ...(node.markers && node.markers.length > 0 ? { markers: [...node.markers] } : {}),
    ...(node.task ? { task: { ...node.task } } : {}),
    ...(node.style ? { style: { ...node.style } } : {}),
    children: node.childrenIds
      .map((cid) => serializeSubtreeToClipboard(doc, cid, visited))
      .filter((c): c is MindmapClipboardTree => c !== null),
  };
}

export function insertClipboardTrees(
  doc: MindmapDocumentV1,
  parentId: string,
  trees: readonly MindmapClipboardTree[],
  insertIndex?: number
): { doc: MindmapDocumentV1; insertedRootIds: string[] } {
  const parent = doc.nodes[parentId];
  if (!parent || trees.length === 0) return { doc, insertedRootIds: [] };

  const nextNodes: Record<string, MindmapNode> = { ...doc.nodes };
  const insertedRootIds: string[] = [];

  const materialize = (tree: MindmapClipboardTree): string => {
    const id = createMindmapId('n');
    const childrenIds = tree.children.map(materialize);
    nextNodes[id] = {
      id,
      text: tree.text,
      childrenIds,
      collapsed: false,
      ...(tree.note ? { note: tree.note } : {}),
      ...(tree.docLink ? { docLink: tree.docLink } : {}),
      ...(tree.externalUrl ? { externalUrl: tree.externalUrl } : {}),
      ...(tree.branchColor ? { branchColor: tree.branchColor } : {}),
      ...(tree.tags ? { tags: [...tree.tags] } : {}),
      ...(tree.markers ? { markers: [...tree.markers] } : {}),
      ...(tree.task ? { task: { ...tree.task } } : {}),
      ...(tree.style ? { style: { ...tree.style } } : {}),
    };
    return id;
  };

  for (const t of trees) {
    insertedRootIds.push(materialize(t));
  }

  const nextChildren = [...parent.childrenIds];
  if (typeof insertIndex === 'number' && insertIndex >= 0 && insertIndex <= nextChildren.length) {
    nextChildren.splice(insertIndex, 0, ...insertedRootIds);
  } else {
    nextChildren.push(...insertedRootIds);
  }

  nextNodes[parentId] = {
    ...parent,
    collapsed: false,
    childrenIds: nextChildren,
  };

  return { doc: { ...doc, nodes: nextNodes }, insertedRootIds };
}

export function duplicateNodeSubtree(
  doc: MindmapDocumentV1,
  nodeId: string
): { doc: MindmapDocumentV1; newNodeId: string } {
  if (nodeId === doc.rootId) return { doc, newNodeId: nodeId };
  const parentId = findParentId(doc, nodeId);
  if (!parentId) return { doc, newNodeId: nodeId };
  const tree = serializeSubtreeToClipboard(doc, nodeId);
  if (!tree) return { doc, newNodeId: nodeId };
  const parent = doc.nodes[parentId]!;
  const idx = parent.childrenIds.indexOf(nodeId);
  const res = insertClipboardTrees(doc, parentId, [tree], idx + 1);
  return { doc: res.doc, newNodeId: res.insertedRootIds[0] ?? nodeId };
}

/**
 * 展开/折叠到指定层级（maxDepth=Infinity 表示全部展开，maxDepth=1 表示只显示一级分支）
 */
export function expandToLevel(doc: MindmapDocumentV1, maxDepth: number): MindmapDocumentV1 {
  const nextNodes: Record<string, MindmapNode> = { ...doc.nodes };
  const walk = (id: string, depth: number, visited: Set<string>) => {
    if (visited.has(id)) return;
    visited.add(id);
    const node = nextNodes[id];
    if (!node) return;
    if (node.childrenIds.length > 0) {
      const shouldCollapse = depth >= maxDepth;
      if (node.collapsed !== shouldCollapse) {
        nextNodes[id] = { ...node, collapsed: shouldCollapse };
      }
      for (const cid of node.childrenIds) {
        walk(cid, depth + 1, visited);
      }
    }
  };
  walk(doc.rootId, 0, new Set());
  return { ...doc, nodes: nextNodes };
}

/**
 * 切换/更新节点待办勾选完成状态，并计算子树任务完成度
 */
export function toggleNodeTask(doc: MindmapDocumentV1, nodeId: string): MindmapDocumentV1 {
  const node = doc.nodes[nodeId];
  if (!node) return doc;
  const nextTask = node.task ? { checked: !node.task.checked } : { checked: false };
  return updateNode(doc, nodeId, { task: nextTask });
}

/**
 * 为节点添加或删除待办任务（无待办则添加，已有待办则移除）
 */
export function toggleNodeTaskEnabled(
  doc: MindmapDocumentV1,
  nodeId: string,
  forceEnabled?: boolean
): MindmapDocumentV1 {
  const node = doc.nodes[nodeId];
  if (!node) return doc;
  const shouldEnable = forceEnabled !== undefined ? forceEnabled : !node.task;
  return updateNode(doc, nodeId, { task: shouldEnable ? node.task ?? { checked: false } : undefined });
}

export function getSubtreeTaskProgress(
  doc: MindmapDocumentV1,
  nodeId: string
): { done: number; total: number } {
  let done = 0;
  let total = 0;
  const visited = new Set<string>();
  const stack = [...(doc.nodes[nodeId]?.childrenIds ?? [])];
  while (stack.length > 0) {
    const id = stack.pop()!;
    if (visited.has(id)) continue;
    visited.add(id);
    const n = doc.nodes[id];
    if (!n) continue;
    if (n.task) {
      total += 1;
      if (n.task.checked) done += 1;
    }
    stack.push(...n.childrenIds);
  }
  return { done, total };
}

/**
 * 关联线 CRUD
 */
export function addRelation(
  doc: MindmapDocumentV1,
  fromNodeId: string,
  toNodeId: string,
  label?: string
): { doc: MindmapDocumentV1; relationId: string } {
  if (fromNodeId === toNodeId || !doc.nodes[fromNodeId] || !doc.nodes[toNodeId]) {
    return { doc, relationId: '' };
  }
  const existing = doc.relations.find(
    (r) =>
      (r.fromNodeId === fromNodeId && r.toNodeId === toNodeId) ||
      (r.fromNodeId === toNodeId && r.toNodeId === fromNodeId)
  );
  if (existing) return { doc, relationId: existing.id };
  const relationId = createMindmapId('rel');
  const nextRel: MindmapRelation = {
    id: relationId,
    fromNodeId,
    toNodeId,
    label: label ?? t('mindmap:defaults.relationLabel'),
    color: '#94A3B8',
    dashed: true,
    strokeWidth: 2,
    startMarker: 'none',
    endMarker: 'arrow',
  };
  return {
    doc: { ...doc, relations: [...doc.relations, nextRel] },
    relationId,
  };
}

export function updateRelation(
  doc: MindmapDocumentV1,
  relationId: string,
  patch: Partial<Omit<MindmapRelation, 'id' | 'fromNodeId' | 'toNodeId'>>
): MindmapDocumentV1 {
  return {
    ...doc,
    relations: doc.relations.map((r) => (r.id === relationId ? { ...r, ...patch } : r)),
  };
}

export function deleteRelation(doc: MindmapDocumentV1, relationId: string): MindmapDocumentV1 {
  return {
    ...doc,
    relations: doc.relations.filter((r) => r.id !== relationId),
  };
}

/**
 * 概要 CRUD
 */
export function addSummary(
  doc: MindmapDocumentV1,
  parentId: string,
  startIndex: number,
  endIndex: number,
  text = t('mindmap:defaults.summaryText')
): { doc: MindmapDocumentV1; summaryId: string } {
  const parent = doc.nodes[parentId];
  if (!parent || startIndex < 0 || endIndex < startIndex || endIndex >= parent.childrenIds.length) {
    return { doc, summaryId: '' };
  }
  const summaryId = createMindmapId('sum');
  const next: MindmapSummary = { id: summaryId, parentId, startIndex, endIndex, text };
  return {
    doc: { ...doc, summaries: [...(doc.summaries ?? []), next] },
    summaryId,
  };
}

export function updateSummary(
  doc: MindmapDocumentV1,
  summaryId: string,
  patch: Partial<Pick<MindmapSummary, 'text' | 'startIndex' | 'endIndex' | 'style'>>
): MindmapDocumentV1 {
  const list = (doc.summaries ?? []).map((s) => (s.id === summaryId ? { ...s, ...patch } : s));
  return { ...doc, summaries: list.length > 0 ? list : undefined };
}

export function updateSummaryStyle(
  doc: MindmapDocumentV1,
  summaryId: string,
  stylePatch: Partial<MindmapSummaryStyle>
): MindmapDocumentV1 {
  const list = (doc.summaries ?? []).map((s) => {
    if (s.id !== summaryId) return s;
    const merged: MindmapSummaryStyle = { ...(s.style ?? {}), ...stylePatch };
    (Object.keys(merged) as Array<keyof MindmapSummaryStyle>).forEach((k) => {
      if (merged[k] === undefined) delete merged[k];
    });
    return { ...s, style: Object.keys(merged).length > 0 ? merged : undefined };
  });
  return { ...doc, summaries: list.length > 0 ? list : undefined };
}

export function deleteSummary(doc: MindmapDocumentV1, summaryId: string): MindmapDocumentV1 {
  const list = (doc.summaries ?? []).filter((s) => s.id !== summaryId);
  return { ...doc, summaries: list.length > 0 ? list : undefined };
}

/**
 * 外框 CRUD
 */
export function toggleBoundary(
  doc: MindmapDocumentV1,
  nodeId: string,
  label?: string
): MindmapDocumentV1 {
  if (!doc.nodes[nodeId]) return doc;
  const existing = (doc.boundaries ?? []).find((b) => b.nodeId === nodeId);
  if (existing) {
    const rest = (doc.boundaries ?? []).filter((b) => b.nodeId !== nodeId);
    return { ...doc, boundaries: rest.length > 0 ? rest : undefined };
  }
  const next: MindmapBoundary = {
    id: createMindmapId('bnd'),
    nodeId,
    ...(label ? { label } : {}),
  };
  return { ...doc, boundaries: [...(doc.boundaries ?? []), next] };
}

export function updateBoundary(
  doc: MindmapDocumentV1,
  boundaryId: string,
  patch: Partial<Pick<MindmapBoundary, 'label' | 'color'>>
): MindmapDocumentV1 {
  const list = (doc.boundaries ?? []).map((b) => (b.id === boundaryId ? { ...b, ...patch } : b));
  return { ...doc, boundaries: list.length > 0 ? list : undefined };
}

/**
 * 拖拽重挂载子树至新父节点（内置环路防护，禁止挂载到自身或后代节点）
 */
export function reparentNode(
  doc: MindmapDocumentV1,
  nodeId: string,
  newParentId: string,
  insertIndex?: number,
  targetSide?: 'left' | 'right'
): MindmapDocumentV1 {
  if (nodeId === doc.rootId || nodeId === newParentId) return doc;
  if (!doc.nodes[nodeId] || !doc.nodes[newParentId]) return doc;
  if (isDescendantOf(doc, newParentId, nodeId)) return doc;

  const oldParentId = findParentId(doc, nodeId);
  if (!oldParentId) return doc;

  const nextNodes = { ...doc.nodes };
  const oldParent = nextNodes[oldParentId]!;
  const filteredOldChildren = oldParent.childrenIds.filter((id) => id !== nodeId);
  nextNodes[oldParentId] = { ...oldParent, childrenIds: filteredOldChildren };

  const targetParent = nextNodes[newParentId]!;
  const nextTargetChildren = [...targetParent.childrenIds];
  if (typeof insertIndex === 'number' && insertIndex >= 0 && insertIndex <= nextTargetChildren.length) {
    nextTargetChildren.splice(insertIndex, 0, nodeId);
  } else {
    nextTargetChildren.push(nodeId);
  }
  nextNodes[newParentId] = {
    ...targetParent,
    collapsed: false,
    childrenIds: nextTargetChildren,
  };

  if (newParentId === doc.rootId && targetSide) {
    nextNodes[nodeId] = { ...nextNodes[nodeId]!, side: targetSide };
  } else if (newParentId !== doc.rootId && nextNodes[nodeId]!.side) {
    const { side: _removed, ...restNode } = nextNodes[nodeId]!;
    nextNodes[nodeId] = restNode;
  }

  return {
    ...doc,
    nodes: nextNodes,
    ...pruneAnnotations(doc, nextNodes),
  };
}

export interface ExternalUrlValidationResult {
  readonly valid: boolean;
  readonly normalized?: string;
  readonly error?: string;
}

/**
 * 校验节点外部网页链接：
 * - 空字符串视为清除链接（valid: true, normalized: undefined）
 * - 必须以 http:// 或 https:// 开头，不允许包含空白字符
 * - 主机名须为合法域名、localhost 或 IPv4/IPv6 地址
 */
export function validateExternalUrl(raw: string): ExternalUrlValidationResult {
  const trimmed = raw.trim();
  if (!trimmed) {
    return { valid: true, normalized: undefined };
  }
  if (/\s/.test(trimmed)) {
    return { valid: false, error: t('mindmap:urlValidation.noSpaces') };
  }
  if (!/^https?:\/\//i.test(trimmed)) {
    return { valid: false, error: t('mindmap:urlValidation.requireProtocol') };
  }
  try {
    const parsed = new URL(trimmed);
    if (parsed.protocol !== 'http:' && parsed.protocol !== 'https:') {
      return { valid: false, error: t('mindmap:urlValidation.httpOnly') };
    }
    const host = parsed.hostname;
    const isLocalhost = host === 'localhost';
    const isIpv4 =
      /^(?:\d{1,3}\.){3}\d{1,3}$/.test(host) &&
      host.split('.').every((seg) => Number(seg) <= 255);
    const isIpv6 = host.startsWith('[') && host.endsWith(']');
    const isDomain =
      host.includes('.') &&
      !host.startsWith('.') &&
      !host.endsWith('.') &&
      !host.includes('..') &&
      /^[a-zA-Z0-9\u00a1-\uffff-]+(?:\.[a-zA-Z0-9\u00a1-\uffff-]+)+$/.test(host) &&
      /[a-zA-Z\u00a1-\uffff]{2,}$/.test(host.split('.').pop() ?? '');
    if (!isLocalhost && !isIpv4 && !isIpv6 && !isDomain) {
      return { valid: false, error: t('mindmap:urlValidation.invalidUrl') };
    }
    return { valid: true, normalized: parsed.href };
  } catch {
    return { valid: false, error: t('mindmap:urlValidation.invalidUrl') };
  }
}
