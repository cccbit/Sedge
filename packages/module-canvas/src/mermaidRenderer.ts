import type { CanvasElement, CanvasMermaidStyleMode } from './types';

export interface MermaidTemplateItem {
  readonly id: string;
  readonly label: string;
  readonly code: string;
}

/** 内置 9 套常用 Mermaid 图表模板（对标飞书画板） */
export const MERMAID_TEMPLATES: readonly MermaidTemplateItem[] = [
  {
    id: 'flowchart',
    label: '流程图',
    code: `flowchart TD
  A(入学) --> B(基础课程学习)
  B --> C{课程考核}
  C -->|通过| D(专业课程学习)
  C -->|不通过| E(重修基础课程)
  D --> F(实践项目)
  F --> G(毕业)`,
  },
  {
    id: 'sequence',
    label: '时序图',
    code: `sequenceDiagram
  participant U as 用户
  participant F as 客户端
  participant S as 服务端
  U->>F: 发起登录请求
  F->>S: 校验账号与凭证
  S-->>F: 返回访问令牌
  F-->>U: 进入工作台`,
  },
  {
    id: 'mindmap',
    label: '思维导图',
    code: `mindmap
  root((产品规划))
    核心目标
      提升效率
      降低门槛
    关键模块
      文档编辑
      自由白板
      多维表格
    发布节奏
      内测验证
      正式上线`,
  },
  {
    id: 'pie',
    label: '饼图',
    code: `pie showData
  title 季度时间分配
  "核心研发" : 45
  "产品设计" : 25
  "用户访谈" : 15
  "运维与支持" : 15`,
  },
  {
    id: 'timeline',
    label: '时间线图',
    code: `timeline
  title 版本演进路线
  Q1 : 核心编辑器上线 : 本地离线存储
  Q2 : 多维表格 : 自由白板
  Q3 : Mermaid 绘图 : 多端同步`,
  },
  {
    id: 'class',
    label: '类图',
    code: `classDiagram
  class Workspace {
    +String name
    +openDocument()
    +saveAll()
  }
  class Document {
    +String title
    +String path
    +exportPdf()
  }
  Workspace "1" --> "*" Document : 包含`,
  },
  {
    id: 'er',
    label: 'ER 图',
    code: `erDiagram
  USER ||--o{ ORDER : 下单
  ORDER ||--|{ LINE_ITEM : 包含
  PRODUCT ||--o{ LINE_ITEM : 关联
  USER {
    string id
    string name
  }
  ORDER {
    string id
    date createdAt
  }`,
  },
  {
    id: 'state',
    label: '状态图',
    code: `stateDiagram-v2
  [*] --> 草稿
  草稿 --> 评审中 : 提交评审
  评审中 --> 已发布 : 通过
  评审中 --> 草稿 : 打回修改
  已发布 --> [*]`,
  },
  {
    id: 'gantt',
    label: '甘特图',
    code: `gantt
  title 项目排期计划
  dateFormat YYYY-MM-DD
  section 设计阶段
    需求梳理 :a1, 2026-01-01, 5d
    原型评审 :after a1, 4d
  section 研发阶段
    核心开发 :b1, 2026-01-10, 10d
    联调测试 :after b1, 5d`,
  },
];

export interface MermaidRenderResult {
  readonly svg: string;
  readonly naturalWidth: number;
  readonly naturalHeight: number;
  readonly image: HTMLImageElement;
}

const DEFAULT_UI_FONT =
  '"PingFang SC", "Microsoft YaHei", "Segoe UI", system-ui, -apple-system, sans-serif';

const SVG_PADDING = 8;

const MAX_RENDER_CACHE_SIZE = 64;

/** (code + styleMode + isDark + font) -> 已完成渲染的 LRU 缓存 */
const renderCache = new Map<string, MermaidRenderResult>();
/** 进行中的渲染去重表 */
const inflightMap = new Map<string, Promise<MermaidRenderResult>>();
/** 串行渲染队列，防止 mermaid.initialize() 全局单例并发串色 */
let serialQueue: Promise<unknown> = Promise.resolve();
let renderSeq = 1;
let sharedMeasureCtx: CanvasRenderingContext2D | null | undefined;

function getSharedMeasureCtx(): CanvasRenderingContext2D | null {
  if (sharedMeasureCtx !== undefined) return sharedMeasureCtx;
  if (typeof document === 'undefined') {
    sharedMeasureCtx = null;
    return null;
  }
  sharedMeasureCtx = document.createElement('canvas').getContext('2d');
  return sharedMeasureCtx;
}

function getFromRenderCache(key: string): MermaidRenderResult | null {
  const hit = renderCache.get(key);
  if (!hit) return null;
  // LRU：命中后刷新为最新条目
  renderCache.delete(key);
  renderCache.set(key, hit);
  return hit;
}

function setInRenderCache(key: string, value: MermaidRenderResult): void {
  if (renderCache.has(key)) {
    renderCache.delete(key);
  } else if (renderCache.size >= MAX_RENDER_CACHE_SIZE) {
    const oldestKey = renderCache.keys().next().value;
    if (oldestKey !== undefined) {
      renderCache.delete(oldestKey);
    }
  }
  renderCache.set(key, value);
}

export function clearMermaidRenderCache(): void {
  renderCache.clear();
}

function getCacheKey(
  code: string,
  styleMode: CanvasMermaidStyleMode,
  isDark: boolean,
  fontFamily: string
): string {
  return `${styleMode}|${isDark ? '1' : '0'}|${fontFamily}|${code}`;
}

export function resolveMermaidFontFamily(): string {
  if (typeof window === 'undefined' || typeof document === 'undefined') {
    return DEFAULT_UI_FONT;
  }
  const computed = getComputedStyle(document.documentElement)
    .getPropertyValue('--font-ui')
    .trim();
  return computed || DEFAULT_UI_FONT;
}

export function getCachedMermaidRender(
  code: string,
  styleMode: CanvasMermaidStyleMode,
  isDark: boolean,
  fontFamily = resolveMermaidFontFamily()
): MermaidRenderResult | null {
  return getFromRenderCache(getCacheKey(code, styleMode, isDark, fontFamily));
}

function buildMermaidConfig(
  styleMode: CanvasMermaidStyleMode,
  isDark: boolean,
  fontFamily: string
): Record<string, unknown> {
  const baseCommon = {
    startOnLoad: false,
    securityLevel: 'strict' as const,
    fontFamily,
    htmlLabels: false,
    flowchart: {
      htmlLabels: false,
      curve: 'basis',
      padding: 14,
      nodeSpacing: 46,
      rankSpacing: 52,
    },
    sequence: {
      actorFontFamily: fontFamily,
      noteFontFamily: fontFamily,
      messageFontFamily: fontFamily,
    },
    gantt: {
      fontFamily,
    },
  };

  if (styleMode === 'classic') {
    return {
      ...baseCommon,
      theme: isDark ? 'dark' : 'default',
      themeVariables: {
        fontFamily,
        fontSize: '14px',
      },
    };
  }

  // 画板样式（对标飞书画板：淡蓝底蓝边圆角节点 + 淡橙底橙边菱形 + 柔和灰曲线箭头）
  const boardVars = isDark
    ? {
        fontFamily,
        fontSize: '14px',
        background: 'transparent',
        primaryColor: '#1E3A5F',
        primaryBorderColor: '#60A5FA',
        primaryTextColor: '#F1F5F9',
        secondaryColor: '#451A03',
        secondaryBorderColor: '#FBBF24',
        secondaryTextColor: '#FEF3C7',
        tertiaryColor: '#1E293B',
        tertiaryBorderColor: '#64748B',
        tertiaryTextColor: '#E2E8F0',
        lineColor: '#94A3B8',
        textColor: '#E2E8F0',
        mainBkg: '#1E3A5F',
        nodeBorder: '#60A5FA',
        clusterBkg: 'rgba(30, 41, 59, 0.55)',
        clusterBorder: '#475569',
        edgeLabelBackground: '#0F172A',
        actorBkg: '#1E3A5F',
        actorBorder: '#60A5FA',
        actorTextColor: '#F1F5F9',
        signalColor: '#94A3B8',
        signalTextColor: '#E2E8F0',
        labelBoxBkgColor: '#1E293B',
        labelBoxBorderColor: '#475569',
        labelTextColor: '#E2E8F0',
        pie1: '#3B82F6',
        pie2: '#F59E0B',
        pie3: '#10B981',
        pie4: '#8B5CF6',
        pie5: '#EC4899',
        pieStrokeColor: '#0F172A',
        pieTitleTextColor: '#F1F5F9',
        pieLegendTextColor: '#E2E8F0',
      }
    : {
        fontFamily,
        fontSize: '14px',
        background: 'transparent',
        primaryColor: '#EBF3FF',
        primaryBorderColor: '#4C84FF',
        primaryTextColor: '#1F2937',
        secondaryColor: '#FFF3E0',
        secondaryBorderColor: '#FFA940',
        secondaryTextColor: '#1F2937',
        tertiaryColor: '#F3F6FB',
        tertiaryBorderColor: '#94A3B8',
        tertiaryTextColor: '#1F2937',
        lineColor: '#B8C0CC',
        textColor: '#374151',
        mainBkg: '#EBF3FF',
        nodeBorder: '#4C84FF',
        clusterBkg: 'rgba(241, 245, 249, 0.72)',
        clusterBorder: '#CBD5E1',
        edgeLabelBackground: '#FFFFFF',
        actorBkg: '#EBF3FF',
        actorBorder: '#4C84FF',
        actorTextColor: '#1F2937',
        signalColor: '#9CA3AF',
        signalTextColor: '#374151',
        labelBoxBkgColor: '#F8FAFC',
        labelBoxBorderColor: '#CBD5E1',
        labelTextColor: '#374151',
        pie1: '#60A5FA',
        pie2: '#FBBF24',
        pie3: '#34D399',
        pie4: '#A78BFA',
        pie5: '#F472B6',
        pieStrokeColor: '#FFFFFF',
        pieTitleTextColor: '#1F2937',
        pieLegendTextColor: '#374151',
      };

  const diamondFill = isDark ? '#451A03' : '#FFEAD1';
  const diamondStroke = isDark ? '#FBBF24' : '#FFA940';
  const rectFill = isDark ? '#1E3A5F' : '#E5F0FF';
  const rectStroke = isDark ? '#60A5FA' : '#4C84FF';
  const edgeColor = isDark ? '#94A3B8' : '#B8C0CC';

  const themeCSS = `
    .node:not(.mindmap-node) > rect.label-container,
    .node:not(.mindmap-node) > circle.label-container,
    .node:not(.mindmap-node) > ellipse.label-container,
    .node:not(.mindmap-node) > .basic.label-container {
      fill: ${rectFill} !important;
      stroke: ${rectStroke} !important;
      stroke-width: 1.5px !important;
      rx: 8px;
      ry: 8px;
    }
    .node:not(.mindmap-node) > polygon.label-container,
    .node.rhombus polygon {
      fill: ${diamondFill} !important;
      stroke: ${diamondStroke} !important;
      stroke-width: 1.5px !important;
    }
    .flowchart-link, .edgePath .path {
      stroke: ${edgeColor} !important;
      stroke-width: 1.75px !important;
    }
    .arrowheadPath, marker path {
      fill: ${edgeColor} !important;
      stroke: ${edgeColor} !important;
    }
    .edgeLabel rect {
      fill: ${isDark ? '#0F172A' : '#FFFFFF'} !important;
      opacity: 0.92;
    }
  `;

  return {
    ...baseCommon,
    theme: 'base',
    themeVariables: boardVars,
    themeCSS,
  };
}

function normalizeAndPadSvg(
  rawSvg: string,
  fontFamily: string
): {
  exportSvg: string;
  rasterSvg: string;
  naturalWidth: number;
  naturalHeight: number;
} {
  if (typeof DOMParser === 'undefined') {
    return {
      exportSvg: rawSvg,
      rasterSvg: rawSvg,
      naturalWidth: 420,
      naturalHeight: 300,
    };
  }

  const parser = new DOMParser();
  const doc = parser.parseFromString(rawSvg, 'image/svg+xml');
  const svgEl = doc.documentElement;
  if (!svgEl || svgEl.tagName.toLowerCase() !== 'svg') {
    return {
      exportSvg: rawSvg,
      rasterSvg: rawSvg,
      naturalWidth: 420,
      naturalHeight: 300,
    };
  }

  svgEl.setAttribute('xmlns', 'http://www.w3.org/2000/svg');
  svgEl.setAttribute('xmlns:xlink', 'http://www.w3.org/1999/xlink');

  // 解析原始 viewBox 或宽高并追加 8px 安全边距防止中文与箭头贴边裁切
  let vbX = 0;
  let vbY = 0;
  let vbW = 0;
  let vbH = 0;
  const viewBoxAttr = svgEl.getAttribute('viewBox');
  if (viewBoxAttr) {
    const parts = viewBoxAttr
      .trim()
      .split(/[\s,]+/)
      .map((v) => Number(v));
    if (parts.length === 4 && parts.every((n) => Number.isFinite(n))) {
      vbX = parts[0]!;
      vbY = parts[1]!;
      vbW = parts[2]!;
      vbH = parts[3]!;
    }
  }
  if (vbW <= 0 || vbH <= 0) {
    const wAttr = Number.parseFloat(svgEl.getAttribute('width') ?? '');
    const hAttr = Number.parseFloat(svgEl.getAttribute('height') ?? '');
    vbW = Number.isFinite(wAttr) && wAttr > 0 ? wAttr : 420;
    vbH = Number.isFinite(hAttr) && hAttr > 0 ? hAttr : 300;
  }

  const paddedX = vbX - SVG_PADDING;
  const paddedY = vbY - SVG_PADDING;
  const naturalWidth = Math.max(80, Math.ceil(vbW + SVG_PADDING * 2));
  const naturalHeight = Math.max(60, Math.ceil(vbH + SVG_PADDING * 2));

  svgEl.setAttribute('viewBox', `${paddedX} ${paddedY} ${naturalWidth} ${naturalHeight}`);
  svgEl.removeAttribute('style');

  // 修复 Mermaid v11 在 htmlLabels=false 下，circle / mindmapCircle 等节点 label 停留在 translate(0, -h/2)
  // 却未设置 text-anchor="middle" 导致文字从圆心向右偏移的问题
  const labelGroups = svgEl.querySelectorAll('g.node > g.label');
  for (const labelGroup of Array.from(labelGroups)) {
    const tf = (labelGroup.getAttribute('transform') ?? '').replace(/\s+/g, '');
    if (/^translate\(0(?:\.0+)?,/.test(tf)) {
      const texts = labelGroup.querySelectorAll('text, tspan.text-outer-tspan');
      for (const node of Array.from(texts)) {
        if (!node.getAttribute('text-anchor')) {
          node.setAttribute('text-anchor', 'middle');
        }
      }
    }
  }

  // 注入统一字体栈，保证离线 SVG 与 Canvas 光栅化字体一致
  const styleEl = doc.createElementNS('http://www.w3.org/2000/svg', 'style');
  styleEl.textContent = `svg, text, tspan { font-family: ${fontFamily}; }`;
  svgEl.insertBefore(styleEl, svgEl.firstChild);

  const serializer = new XMLSerializer();

  // 导出用矢量 SVG（保持自然尺寸）
  svgEl.setAttribute('width', String(naturalWidth));
  svgEl.setAttribute('height', String(naturalHeight));
  const exportSvg = serializer.serializeToString(svgEl);

  // Konva 光栅化用高清 SVG（2x~3x 像素尺寸，避免画板放大或高倍导出发虚）
  const dpr = typeof window !== 'undefined' ? window.devicePixelRatio || 1 : 2;
  const pixelScale = Math.min(3, Math.max(2, Math.ceil(dpr)));
  svgEl.setAttribute('width', String(Math.round(naturalWidth * pixelScale)));
  svgEl.setAttribute('height', String(Math.round(naturalHeight * pixelScale)));
  const rasterSvg = serializer.serializeToString(svgEl);

  return { exportSvg, rasterSvg, naturalWidth, naturalHeight };
}

function loadSvgToImage(svgText: string): Promise<HTMLImageElement> {
  return new Promise((resolve, reject) => {
    const img = new window.Image();
    img.decoding = 'async';
    img.onload = () => resolve(img);
    img.onerror = () => reject(new Error('Mermaid SVG 图像解码失败'));
    img.src = `data:image/svg+xml;charset=utf-8,${encodeURIComponent(svgText)}`;
  });
}

interface MindmapTreeNode {
  labelLines: string[];
  children: MindmapTreeNode[];
  depth: number;
  branchIndex: number;
  // 布局输出字段
  boxW: number;
  boxH: number;
  subtreeH: number;
  x: number;
  y: number;
}

interface MindmapPaletteEntry {
  fill: string;
  stroke: string;
  line: string;
  text: string;
}

function escapeSvgXml(text: string): string {
  return text
    .replace(/&/g, '&amp;')
    .replace(/</g, '&lt;')
    .replace(/>/g, '&gt;')
    .replace(/"/g, '&quot;')
    .replace(/'/g, '&apos;');
}

function isMindmapSource(code: string): boolean {
  const lines = code.split(/\r?\n/);
  for (const raw of lines) {
    const trimmed = raw.trim();
    if (!trimmed || trimmed.startsWith('%%')) continue;
    return /^mindmap\b/i.test(trimmed);
  }
  return false;
}

function stripMindmapNodeSyntax(raw: string): string {
  let s = raw.trim();
  // 去掉行尾样式类标注 :::foo
  s = s.replace(/\s*:::[\w-]+/g, '').trim();
  // 去掉常见的 Mermaid 思维导图节点形状包裹（如 root((mindmap))、(abc)、[abc]、{{abc}}、)abc(）
  const patterns = [
    /^[\w-]*\(\((.*)\)\)$/,
    /^[\w-]*\)\)(.*)\(\($/,
    /^[\w-]*\{\{(.*)\}\}$/,
    /^[\w-]*\[(.*)\]$/,
    /^[\w-]*\((.*)\)$/,
    /^[\w-]*\)(.*)\($/,
  ];
  for (const re of patterns) {
    const m = s.match(re);
    if (m && m[1] !== undefined) {
      s = m[1].trim();
      break;
    }
  }
  // 去掉首尾引号
  if ((s.startsWith('"') && s.endsWith('"')) || (s.startsWith("'") && s.endsWith("'"))) {
    s = s.slice(1, -1).trim();
  }
  return s;
}

function parseMindmapTree(code: string): MindmapTreeNode | null {
  const rawLines = code.split(/\r?\n/);
  let started = false;
  const stack: Array<{ indent: number; node: MindmapTreeNode }> = [];
  let root: MindmapTreeNode | null = null;

  for (const line of rawLines) {
    const trimmed = line.trim();
    if (!trimmed || trimmed.startsWith('%%')) continue;
    if (!started) {
      if (/^mindmap\b/i.test(trimmed)) {
        started = true;
        continue;
      }
      return null;
    }
    // 忽略 ::icon(...) 等指令行
    if (/^::\w+/.test(trimmed)) continue;

    // 计算缩进宽度（制表符按 2 空格折算）
    let indent = 0;
    for (let i = 0; i < line.length; i++) {
      const ch = line[i];
      if (ch === ' ') indent += 1;
      else if (ch === '\t') indent += 2;
      else break;
    }

    const cleaned = stripMindmapNodeSyntax(trimmed);
    if (!cleaned) continue;
    const labelLines = cleaned
      .split(/<br\s*\/?>|\\n/gi)
      .map((part) => part.trim())
      .filter((part, idx, arr) => part.length > 0 || arr.length === 1);

    const node: MindmapTreeNode = {
      labelLines: labelLines.length > 0 ? labelLines : [cleaned],
      children: [],
      depth: 0,
      branchIndex: -1,
      boxW: 0,
      boxH: 0,
      subtreeH: 0,
      x: 0,
      y: 0,
    };

    if (!root) {
      root = node;
      stack.push({ indent, node });
      continue;
    }

    while (stack.length > 1 && stack[stack.length - 1]!.indent >= indent) {
      stack.pop();
    }
    const parent = stack[stack.length - 1]!.node;
    node.depth = parent.depth + 1;
    parent.children.push(node);
    stack.push({ indent, node });
  }

  if (!root) return null;

  // 为每个一级分支及其后代分配统一配色索引
  const assignBranch = (node: MindmapTreeNode, branchIdx: number) => {
    node.branchIndex = branchIdx;
    for (const child of node.children) {
      assignBranch(child, branchIdx);
    }
  };
  root.children.forEach((child, idx) => assignBranch(child, idx));

  return root;
}

function measureTextWidth(text: string, fontSize: number, fontWeight: string, fontFamily: string): number {
  const ctx = getSharedMeasureCtx();
  if (ctx) {
    ctx.font = `${fontWeight} ${fontSize}px ${fontFamily}`;
    return ctx.measureText(text).width;
  }
  // 兜底估算：中文字符按 1em，其余按 0.58em
  let width = 0;
  for (const ch of text) {
    width += ch.charCodeAt(0) > 255 ? fontSize : fontSize * 0.58;
  }
  return width;
}

function buildRoundedElbowPath(x1: number, y1: number, x2: number, y2: number, midX: number): string {
  if (Math.abs(y2 - y1) < 0.5) {
    return `M ${x1.toFixed(1)} ${y1.toFixed(1)} L ${x2.toFixed(1)} ${y2.toFixed(1)}`;
  }
  const dy = y2 - y1;
  const signY = dy > 0 ? 1 : -1;
  const r = Math.min(8, Math.abs(midX - x1), Math.abs(x2 - midX), Math.abs(dy) / 2);
  return [
    `M ${x1.toFixed(1)} ${y1.toFixed(1)}`,
    `L ${(midX - r).toFixed(1)} ${y1.toFixed(1)}`,
    `Q ${midX.toFixed(1)} ${y1.toFixed(1)} ${midX.toFixed(1)} ${(y1 + signY * r).toFixed(1)}`,
    `L ${midX.toFixed(1)} ${(y2 - signY * r).toFixed(1)}`,
    `Q ${midX.toFixed(1)} ${y2.toFixed(1)} ${(midX + r).toFixed(1)} ${y2.toFixed(1)}`,
    `L ${x2.toFixed(1)} ${y2.toFixed(1)}`,
  ].join(' ');
}

function buildBoardMindmapSvg(
  root: MindmapTreeNode,
  isDark: boolean,
  fontFamily: string
): { exportSvg: string; rasterSvg: string; naturalWidth: number; naturalHeight: number } {
  const palette: MindmapPaletteEntry[] = isDark
    ? [
        { fill: '#1E3A5F', stroke: '#60A5FA', line: '#60A5FA', text: '#E2E8F0' },
        { fill: '#2E2356', stroke: '#A78BFA', line: '#A78BFA', text: '#EDE9FE' },
        { fill: '#13423C', stroke: '#2DD4BF', line: '#2DD4BF', text: '#CCFBF1' },
        { fill: '#452C0D', stroke: '#FBBF24', line: '#FBBF24', text: '#FEF3C7' },
        { fill: '#4A1D2D', stroke: '#FB7185', line: '#FB7185', text: '#FFE4E6' },
        { fill: '#1E2A5E', stroke: '#818CF8', line: '#818CF8', text: '#E0E7FF' },
      ]
    : [
        { fill: '#DCEBFF', stroke: '#7EB3F5', line: '#70B0FA', text: '#1F2937' },
        { fill: '#E8E2FF', stroke: '#B09AF7', line: '#9E8AF5', text: '#1F2937' },
        { fill: '#DDF4F0', stroke: '#72C9BC', line: '#5EC4B6', text: '#1F2937' },
        { fill: '#FEF0DC', stroke: '#F0B865', line: '#EAA94A', text: '#1F2937' },
        { fill: '#FDE4EC', stroke: '#EB97B2', line: '#E57FA0', text: '#1F2937' },
        { fill: '#E0EAFF', stroke: '#8CA8F5', line: '#7596F2', text: '#1F2937' },
      ];

  const rootFill = isDark ? '#F1F5F9' : '#111827';
  const rootText = isDark ? '#0F172A' : '#FFFFFF';
  const leafTextColor = isDark ? '#E2E8F0' : '#1F2937';
  const rootEdgeColor = isDark ? '#64748B' : '#94A3B8';

  const hGapRoot = 46;
  const hGap = 36;
  const vGapLeaf = 14;
  const vGapBranch = 24;
  const padX = 24;
  const padY = 24;

  const getNodeStyle = (depth: number) => {
    if (depth === 0) {
      return { fontSize: 15, fontWeight: '600', px: 18, py: 10, lineH: 21 };
    }
    if (depth === 1) {
      return { fontSize: 13.5, fontWeight: '500', px: 12, py: 6, lineH: 19 };
    }
    return { fontSize: 13, fontWeight: '400', px: 6, py: 3, lineH: 18 };
  };

  // 第一遍：测量节点尺寸与子树高度
  const measureSubtree = (node: MindmapTreeNode): number => {
    const st = getNodeStyle(node.depth);
    let maxLineW = 0;
    for (const line of node.labelLines) {
      maxLineW = Math.max(maxLineW, measureTextWidth(line, st.fontSize, st.fontWeight, fontFamily));
    }
    node.boxW = Math.ceil(maxLineW + st.px * 2);
    node.boxH = Math.ceil(node.labelLines.length * st.lineH + st.py * 2);

    if (node.children.length === 0) {
      node.subtreeH = node.boxH;
      return node.subtreeH;
    }

    const gap = node.depth === 0 ? vGapBranch : vGapLeaf;
    let total = 0;
    for (let i = 0; i < node.children.length; i++) {
      total += measureSubtree(node.children[i]!);
      if (i > 0) total += gap;
    }
    node.subtreeH = Math.max(node.boxH, total);
    return node.subtreeH;
  };

  measureSubtree(root);

  // 第二遍：自左向右分配坐标（x 为节点左侧，y 为节点垂直中心）
  let maxRight = 0;
  let maxBottom = 0;

  const layoutSubtree = (node: MindmapTreeNode, leftX: number, topY: number) => {
    node.x = leftX;
    node.y = topY + node.subtreeH / 2;
    maxRight = Math.max(maxRight, node.x + node.boxW);
    maxBottom = Math.max(maxBottom, topY + node.subtreeH);

    if (node.children.length === 0) return;
    const gapH = node.depth === 0 ? hGapRoot : hGap;
    const gapV = node.depth === 0 ? vGapBranch : vGapLeaf;
    const childLeftX = node.x + node.boxW + gapH;

    let totalChildrenH = 0;
    for (let i = 0; i < node.children.length; i++) {
      totalChildrenH += node.children[i]!.subtreeH;
      if (i > 0) totalChildrenH += gapV;
    }
    let cursorY = node.y - totalChildrenH / 2;
    for (const child of node.children) {
      layoutSubtree(child, childLeftX, cursorY);
      cursorY += child.subtreeH + gapV;
    }
  };

  layoutSubtree(root, padX, padY);

  const naturalWidth = Math.max(120, Math.ceil(maxRight + padX));
  const naturalHeight = Math.max(80, Math.ceil(maxBottom + padY));

  const edgePaths: string[] = [];
  const nodeShapes: string[] = [];

  const renderNode = (node: MindmapTreeNode) => {
    const st = getNodeStyle(node.depth);
    const branchColor =
      node.branchIndex >= 0 ? palette[node.branchIndex % palette.length]! : palette[0]!;

    // 先绘制到子节点的圆角折线
    if (node.children.length > 0) {
      const gapH = node.depth === 0 ? hGapRoot : hGap;
      const startX = node.x + node.boxW;
      const startY = node.y;
      const midX = startX + Math.round(gapH * 0.45);
      const strokeColor = node.depth === 0 ? rootEdgeColor : branchColor.line;
      for (const child of node.children) {
        const d = buildRoundedElbowPath(startX, startY, child.x, child.y, midX);
        edgePaths.push(
          `<path d="${d}" fill="none" stroke="${strokeColor}" stroke-width="1.5" stroke-linecap="round" stroke-linejoin="round" />`
        );
      }
    }

    const topY = node.y - node.boxH / 2;
    const textFill =
      node.depth === 0 ? rootText : node.depth === 1 ? branchColor.text : leafTextColor;
    const firstLineBaseline =
      node.y - ((node.labelLines.length - 1) * st.lineH) / 2;

    if (node.depth === 0) {
      nodeShapes.push(
        `<rect x="${node.x}" y="${topY}" width="${node.boxW}" height="${node.boxH}" rx="7" ry="7" fill="${rootFill}" />`
      );
    } else if (node.depth === 1) {
      nodeShapes.push(
        `<rect x="${node.x}" y="${topY}" width="${node.boxW}" height="${node.boxH}" rx="6" ry="6" fill="${branchColor.fill}" stroke="${branchColor.stroke}" stroke-width="1.25" />`
      );
    }

    const anchorX = node.x + node.boxW / 2;
    const tspans = node.labelLines
      .map(
        (line, idx) =>
          `<tspan x="${anchorX}" dy="${idx === 0 ? 0 : st.lineH}">${escapeSvgXml(line)}</tspan>`
      )
      .join('');
    nodeShapes.push(
      `<text x="${anchorX}" y="${firstLineBaseline}" font-size="${st.fontSize}" font-weight="${st.fontWeight}" fill="${textFill}" text-anchor="middle" dominant-baseline="central">${tspans}</text>`
    );

    for (const child of node.children) {
      renderNode(child);
    }
  };

  renderNode(root);

  const buildSvg = (w: number, h: number) =>
    `<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 ${naturalWidth} ${naturalHeight}" width="${w}" height="${h}">` +
    `<style>svg, text, tspan { font-family: ${escapeSvgXml(fontFamily)}; }</style>` +
    `<g class="sedge-mindmap-edges">${edgePaths.join('')}</g>` +
    `<g class="sedge-mindmap-nodes">${nodeShapes.join('')}</g>` +
    `</svg>`;

  const exportSvg = buildSvg(naturalWidth, naturalHeight);
  const dpr = typeof window !== 'undefined' ? window.devicePixelRatio || 1 : 2;
  const pixelScale = Math.min(3, Math.max(2, Math.ceil(dpr)));
  const rasterSvg = buildSvg(
    Math.round(naturalWidth * pixelScale),
    Math.round(naturalHeight * pixelScale)
  );

  return { exportSvg, rasterSvg, naturalWidth, naturalHeight };
}

async function renderMermaidInternal(
  code: string,
  styleMode: CanvasMermaidStyleMode,
  isDark: boolean,
  fontFamily: string
): Promise<MermaidRenderResult> {
  const trimmed = code.trim();
  if (!trimmed) {
    throw new Error('请输入 Mermaid 代码');
  }

  // 画板样式下的思维导图走专用横版树形 SVG 渲染（左→右、深色根节点、淡彩胶囊一级分支、细折线）
  // 经典样式保持 Mermaid 原生渲染不变
  if (styleMode === 'board' && isMindmapSource(trimmed)) {
    const tree = parseMindmapTree(trimmed);
    if (tree) {
      const { exportSvg, rasterSvg, naturalWidth, naturalHeight } = buildBoardMindmapSvg(
        tree,
        isDark,
        fontFamily
      );
      const image = await loadSvgToImage(rasterSvg);
      return {
        svg: exportSvg,
        naturalWidth,
        naturalHeight,
        image,
      };
    }
  }

  const mermaidMod = await import('mermaid');
  const mermaid = mermaidMod.default;
  const config = buildMermaidConfig(styleMode, isDark, fontFamily);
  mermaid.initialize(config as Parameters<typeof mermaid.initialize>[0]);

  const uniqueId = `sedge-mmd-${renderSeq++}`;
  // 使用隐藏临时容器避免 mermaid 在 body 残留节点
  let tempContainer: HTMLDivElement | null = null;
  if (typeof document !== 'undefined') {
    tempContainer = document.createElement('div');
    tempContainer.style.position = 'fixed';
    tempContainer.style.left = '-99999px';
    tempContainer.style.top = '-99999px';
    tempContainer.style.visibility = 'hidden';
    tempContainer.style.pointerEvents = 'none';
    document.body.appendChild(tempContainer);
  }

  try {
    const rendered = await mermaid.render(uniqueId, trimmed, tempContainer ?? undefined);
    const { exportSvg, rasterSvg, naturalWidth, naturalHeight } = normalizeAndPadSvg(
      rendered.svg,
      fontFamily
    );
    const image = await loadSvgToImage(rasterSvg);
    return {
      svg: exportSvg,
      naturalWidth,
      naturalHeight,
      image,
    };
  } finally {
    if (tempContainer && tempContainer.parentNode) {
      tempContainer.parentNode.removeChild(tempContainer);
    }
    if (typeof document !== 'undefined') {
      const leftover = document.getElementById(`d${uniqueId}`);
      if (leftover && leftover.parentNode) {
        leftover.parentNode.removeChild(leftover);
      }
    }
  }
}

/** 渲染并缓存 Mermaid 图表（内部通过串行队列隔离全局主题配置，杜绝多块并发串色） */
export function renderMermaidDiagram(
  code: string,
  styleMode: CanvasMermaidStyleMode,
  isDark: boolean,
  fontFamily = resolveMermaidFontFamily()
): Promise<MermaidRenderResult> {
  const key = getCacheKey(code, styleMode, isDark, fontFamily);
  const cached = getFromRenderCache(key);
  if (cached) return Promise.resolve(cached);

  const inflight = inflightMap.get(key);
  if (inflight) return inflight;

  const task = serialQueue
    .catch(() => undefined)
    .then(async () => {
      const result = await renderMermaidInternal(code, styleMode, isDark, fontFamily);
      setInRenderCache(key, result);
      return result;
    });

  serialQueue = task;
  inflightMap.set(key, task);
  void task.finally(() => {
    inflightMap.delete(key);
  });

  return task;
}

/** 导出前预热白板中所有 Mermaid 图元的缓存（确保 SVG/PNG/PDF 导出不漏图） */
export async function prewarmMermaidElements(
  elements: Record<string, CanvasElement>,
  isDark: boolean,
  fontFamily = resolveMermaidFontFamily()
): Promise<void> {
  const mermaidEls = Object.values(elements).filter((el) => el.type === 'mermaid');
  for (const el of mermaidEls) {
    if (el.type !== 'mermaid' || !el.code.trim()) continue;
    try {
      await renderMermaidDiagram(el.code, el.styleMode, isDark, fontFamily);
    } catch {
      // 忽略语法损坏的图元，避免阻断整张画板导出
    }
  }
}
