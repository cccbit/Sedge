import { t } from '@sedge/i18n';
import { getElementAnchorPoint, pickBestAnchorSide } from './connector';
import { createBoardId, getNextZIndex } from './model';
import type {
  AnchorSide,
  BoardConnectorElement,
  BoardElement,
  BoardGroup,
  BoardPoint,
  BoardSectionElement,
  BoardShapeElement,
  BoardShapeVariant,
  BoardTextElement,
  ConnectorArrowHead,
  ConnectorRouting,
} from './types';

export interface DrawioImportStats {
  pages: number;
  shapes: number;
  texts: number;
  sections: number;
  connectors: number;
  skipped: number;
}

export interface DrawioImportResult {
  elements: Record<string, BoardElement>;
  groups: Record<string, BoardGroup>;
  elementIds: string[];
  stats: DrawioImportStats;
  warnings: string[];
}

export interface DrawioImportOptions {
  /** 当前画板已有元素；非空时将导入内容自动偏移到现有内容右侧，避免重叠 */
  existingElements?: Record<string, BoardElement>;
  /** 当前画布是否为深色模式，用于 default 颜色适配 */
  isDark?: boolean;
}

interface XmlNode {
  tag: string;
  attrs: Record<string, string>;
  children: XmlNode[];
  text: string;
}

function decodeXmlEntities(input: string): string {
  return input.replace(/&(#x[0-9a-fA-F]+|#\d+|amp|lt|gt|quot|apos|nbsp);/g, (match, ent: string) => {
    switch (ent) {
      case 'amp':
        return '&';
      case 'lt':
        return '<';
      case 'gt':
        return '>';
      case 'quot':
        return '"';
      case 'apos':
        return "'";
      case 'nbsp':
        return ' ';
      default:
        if (ent.startsWith('#x') || ent.startsWith('#X')) {
          const code = Number.parseInt(ent.slice(2), 16);
          return Number.isFinite(code) && code >= 0 && code <= 0x10ffff
            ? String.fromCodePoint(code)
            : match;
        }
        if (ent.startsWith('#')) {
          const code = Number.parseInt(ent.slice(1), 10);
          return Number.isFinite(code) && code >= 0 && code <= 0x10ffff
            ? String.fromCodePoint(code)
            : match;
        }
        return match;
    }
  });
}

function parseXmlAttrs(raw: string): Record<string, string> {
  const attrs: Record<string, string> = {};
  const re = /([A-Za-z_][\w:.-]*)\s*=\s*(?:"([^"]*)"|'([^']*)')/g;
  let m: RegExpExecArray | null;
  while ((m = re.exec(raw)) !== null) {
    const key = m[1]!;
    const val = m[2] ?? m[3] ?? '';
    attrs[key] = decodeXmlEntities(val);
  }
  return attrs;
}

/**
 * 轻量零依赖 XML 解析器，兼容浏览器、Tauri WebView 与 Node 测试环境。
 */
function parseXmlDocument(xml: string): XmlNode | null {
  const root: XmlNode = { tag: '__root__', attrs: {}, children: [], text: '' };
  const stack: XmlNode[] = [root];
  let pos = 0;
  const len = xml.length;

  while (pos < len) {
    const lt = xml.indexOf('<', pos);
    if (lt === -1) {
      const tail = xml.slice(pos);
      if (tail) {
        stack[stack.length - 1]!.text += decodeXmlEntities(tail);
      }
      break;
    }

    if (lt > pos) {
      const textChunk = xml.slice(pos, lt);
      if (textChunk) {
        stack[stack.length - 1]!.text += decodeXmlEntities(textChunk);
      }
    }

    // XML 注释 <!-- ... -->
    if (xml.startsWith('<!--', lt)) {
      const end = xml.indexOf('-->', lt + 4);
      if (end === -1) break;
      pos = end + 3;
      continue;
    }

    // CDATA <![CDATA[ ... ]]>
    if (xml.startsWith('<![CDATA[', lt)) {
      const end = xml.indexOf(']]>', lt + 9);
      if (end === -1) break;
      stack[stack.length - 1]!.text += xml.slice(lt + 9, end);
      pos = end + 3;
      continue;
    }

    // XML 声明 <?...?> 或 DOCTYPE <!...>
    if (xml.startsWith('<?', lt)) {
      const end = xml.indexOf('?>', lt + 2);
      if (end === -1) break;
      pos = end + 2;
      continue;
    }
    if (xml.startsWith('<!', lt)) {
      const end = xml.indexOf('>', lt + 2);
      if (end === -1) break;
      pos = end + 1;
      continue;
    }

    // 查找标签结束符 '>'（跳过引号内的 '>'）
    let gt = lt + 1;
    let inQuote: string | null = null;
    while (gt < len) {
      const ch = xml[gt]!;
      if (inQuote) {
        if (ch === inQuote) inQuote = null;
      } else if (ch === '"' || ch === "'") {
        inQuote = ch;
      } else if (ch === '>') {
        break;
      }
      gt += 1;
    }
    if (gt >= len) break;

    const rawTag = xml.slice(lt + 1, gt).trim();
    pos = gt + 1;
    if (!rawTag) continue;

    // 闭合标签 </tag>
    if (rawTag.startsWith('/')) {
      const closeName = rawTag.slice(1).trim();
      for (let i = stack.length - 1; i >= 1; i -= 1) {
        if (stack[i]!.tag === closeName) {
          stack.length = i;
          break;
        }
      }
      continue;
    }

    const selfClosing = rawTag.endsWith('/');
    const inner = selfClosing ? rawTag.slice(0, -1).trim() : rawTag;
    const spaceIdx = inner.search(/\s/);
    const tag = spaceIdx === -1 ? inner : inner.slice(0, spaceIdx);
    const attrRaw = spaceIdx === -1 ? '' : inner.slice(spaceIdx + 1);
    if (!tag) continue;

    const node: XmlNode = {
      tag,
      attrs: attrRaw ? parseXmlAttrs(attrRaw) : {},
      children: [],
      text: '',
    };
    stack[stack.length - 1]!.children.push(node);
    if (!selfClosing) {
      stack.push(node);
    }
  }

  return root.children.length > 0 ? root : null;
}

function findFirstChild(node: XmlNode, tag: string): XmlNode | undefined {
  return node.children.find((c) => c.tag === tag);
}

function findDescendants(node: XmlNode, tag: string, out: XmlNode[] = []): XmlNode[] {
  for (const child of node.children) {
    if (child.tag === tag) {
      out.push(child);
    }
    findDescendants(child, tag, out);
  }
  return out;
}

function base64ToBytes(b64: string): Uint8Array {
  const cleaned = b64.replace(/\s+/g, '');
  if (typeof atob === 'function') {
    const binary = atob(cleaned);
    const bytes = new Uint8Array(binary.length);
    for (let i = 0; i < binary.length; i += 1) {
      bytes[i] = binary.charCodeAt(i);
    }
    return bytes;
  }
  // 极简 Node 兜底
  const buf = (globalThis as { Buffer?: { from: (s: string, enc: string) => Uint8Array } }).Buffer;
  if (buf) {
    return new Uint8Array(buf.from(cleaned, 'base64'));
  }
  throw new Error(t('board:importDrawio.noBase64'));
}

const MAX_INFLATED_BYTES = 20 * 1024 * 1024;

async function inflateRawBytes(bytes: Uint8Array): Promise<string> {
  if (typeof DecompressionStream === 'undefined') {
    throw new Error(t('board:importDrawio.noDecompress'));
  }
  const stream = new DecompressionStream('deflate-raw');
  const writer = stream.writable.getWriter();
  const reader = stream.readable.getReader();
  const copy = new Uint8Array(bytes.byteLength);
  copy.set(bytes);

  const chunks: Uint8Array[] = [];
  let total = 0;

  // 并发读写，避免大体积压缩流在写入阶段因未消费 readable 缓冲区而发生背压死锁
  const writePromise = (async () => {
    try {
      await writer.write(copy);
      await writer.close();
    } catch {
      // 若读取端因超限主动取消流，忽略写入端取消异常，由读取端抛出明确错误
    }
  })();

  const readPromise = (async () => {
    while (true) {
      const { value, done } = await reader.read();
      if (done) break;
      if (value) {
        total += value.byteLength;
        if (total > MAX_INFLATED_BYTES) {
          await reader.cancel('inflated size limit exceeded');
          throw new Error(t('board:importDrawio.exceedsLimit'));
        }
        chunks.push(value);
      }
    }
  })();

  await Promise.all([readPromise, writePromise]);

  const merged = new Uint8Array(total);
  let offset = 0;
  for (const chunk of chunks) {
    merged.set(chunk, offset);
    offset += chunk.byteLength;
  }
  return new TextDecoder('utf-8').decode(merged);
}

async function decodeDiagramXml(diagramNode: XmlNode): Promise<XmlNode | null> {
  const directModel = findFirstChild(diagramNode, 'mxGraphModel');
  if (directModel) return directModel;

  const rawText = diagramNode.text.trim();
  if (!rawText) return null;

  if (rawText.startsWith('<')) {
    const parsed = parseXmlDocument(rawText);
    if (!parsed) return null;
    return findFirstChild(parsed, 'mxGraphModel') ?? findDescendants(parsed, 'mxGraphModel')[0] ?? null;
  }

  // Draw.io 默认压缩格式：Base64 -> deflate-raw -> URI 编码 XML
  const bytes = base64ToBytes(rawText);
  const inflated = await inflateRawBytes(bytes);
  let xmlText = inflated;
  try {
    xmlText = decodeURIComponent(inflated);
  } catch {
    // 某些变体未做 URI 编码，直接使用解压文本
  }
  const parsed = parseXmlDocument(xmlText);
  if (!parsed) return null;
  return findFirstChild(parsed, 'mxGraphModel') ?? findDescendants(parsed, 'mxGraphModel')[0] ?? null;
}

/**
 * 将 Draw.io 常见的 HTML 标签文本转换为简洁的多行纯文本。
 */
export function stripDrawioHtml(raw: string): string {
  if (!raw) return '';
  let text = raw;
  // 替换块级与换行标签
  text = text.replace(/<\s*br\s*\/?\s*>/gi, '\n');
  text = text.replace(/<\s*(div|p|tr|h[1-6])(?:\s[^>]*)?>/gi, '\n');
  text = text.replace(/<\s*\/\s*(div|p|li|tr|h[1-6])\s*>/gi, '\n');
  text = text.replace(/<\s*li[^>]*>/gi, '• ');
  // 去除所有 HTML 标签
  text = text.replace(/<[^>]+>/g, '');
  // 解码 HTML 实体
  text = decodeXmlEntities(text);
  // 清理每行首尾多余空白，并折叠过多空行
  text = text
    .replace(/\r\n?/g, '\n')
    .split('\n')
    .map((line) => line.replace(/[ \t\u00a0]+/g, ' ').trim())
    .join('\n')
    .replace(/\n{3,}/g, '\n\n')
    .trim();
  return text;
}

function parseStyleString(style: string): Map<string, string> {
  const map = new Map<string, string>();
  if (!style) return map;
  for (const part of style.split(';')) {
    const trimmed = part.trim();
    if (!trimmed) continue;
    const eq = trimmed.indexOf('=');
    if (eq === -1) {
      map.set(trimmed, '1');
    } else {
      const k = trimmed.slice(0, eq).trim();
      const v = trimmed.slice(eq + 1).trim();
      map.set(k, v);
    }
  }
  return map;
}

function parseNum(value: string | undefined, fallback: number): number {
  if (value === undefined || value === '') return fallback;
  const n = Number(value);
  return Number.isFinite(n) ? n : fallback;
}

function normalizeColor(raw: string | undefined, fallback: string): string {
  if (!raw) return fallback;
  const trimmed = raw.trim();
  const lower = trimmed.toLowerCase();
  if (!trimmed || lower === 'default') return fallback;
  if (lower === 'none') return 'transparent';
  return trimmed;
}

function isLightOrNoneColor(color: string): boolean {
  const lower = color.toLowerCase();
  return lower === 'none' || lower === 'transparent';
}

interface RawCell {
  id: string;
  parent: string;
  value: string;
  style: Map<string, string>;
  vertex: boolean;
  edge: boolean;
  source?: string;
  target?: string;
  x: number;
  y: number;
  width: number;
  height: number;
  relative: boolean;
  sourcePoint?: BoardPoint;
  targetPoint?: BoardPoint;
  hasGeometry: boolean;
}

function extractCellsFromModel(modelNode: XmlNode): RawCell[] {
  const rootNode = findFirstChild(modelNode, 'root') ?? modelNode;
  const cells: RawCell[] = [];

  const handleCellNode = (cellNode: XmlNode, overrideId?: string, overrideValue?: string) => {
    const id = overrideId || cellNode.attrs.id;
    if (!id) return;
    const style = parseStyleString(cellNode.attrs.style ?? '');
    const geom = findFirstChild(cellNode, 'mxGeometry');
    let sourcePoint: BoardPoint | undefined;
    let targetPoint: BoardPoint | undefined;

    if (geom) {
      for (const child of geom.children) {
        if (child.tag !== 'mxPoint') continue;
        const asAttr = child.attrs.as;
        const pt = {
          x: parseNum(child.attrs.x, 0),
          y: parseNum(child.attrs.y, 0),
        };
        if (asAttr === 'sourcePoint') sourcePoint = pt;
        if (asAttr === 'targetPoint') targetPoint = pt;
      }
    }

    cells.push({
      id,
      parent: cellNode.attrs.parent ?? '1',
      value: overrideValue ?? cellNode.attrs.value ?? '',
      style,
      vertex: cellNode.attrs.vertex === '1',
      edge: cellNode.attrs.edge === '1',
      source: cellNode.attrs.source || undefined,
      target: cellNode.attrs.target || undefined,
      x: parseNum(geom?.attrs.x, 0),
      y: parseNum(geom?.attrs.y, 0),
      width: parseNum(geom?.attrs.width, 0),
      height: parseNum(geom?.attrs.height, 0),
      relative: geom?.attrs.relative === '1',
      sourcePoint,
      targetPoint,
      hasGeometry: Boolean(geom),
    });
  };

  for (const child of rootNode.children) {
    if (child.tag === 'mxCell') {
      handleCellNode(child);
    } else if (child.tag === 'object' || child.tag === 'UserObject') {
      const innerCell = findFirstChild(child, 'mxCell');
      if (innerCell) {
        handleCellNode(innerCell, child.attrs.id, child.attrs.label ?? child.attrs.value);
      }
    }
  }

  return cells;
}

/**
 * Draw.io 的旋转以元素中心为原点，而 Sedge/Konva 以左上角 (x, y) 为旋转原点。
 * 将中心旋转后的元素换算为等效的左上角坐标，保证旋转后视觉位置与四个顶点完全一致。
 */
export function convertCenterRotationToTopLeft(
  x: number,
  y: number,
  width: number,
  height: number,
  rotationDeg: number
): { x: number; y: number } {
  if (!rotationDeg) return { x, y };
  const rad = (rotationDeg * Math.PI) / 180;
  const cos = Math.cos(rad);
  const sin = Math.sin(rad);
  const cx = x + width / 2;
  const cy = y + height / 2;
  const dx = -width / 2;
  const dy = -height / 2;
  return {
    x: cx + dx * cos - dy * sin,
    y: cy + dx * sin + dy * cos,
  };
}

function mapAnchorFromNormalized(xStr: string | undefined, yStr: string | undefined): AnchorSide {
  if (xStr === undefined || yStr === undefined) return 'auto';
  const x = Number(xStr);
  const y = Number(yStr);
  if (!Number.isFinite(x) || !Number.isFinite(y)) return 'auto';

  const dLeft = Math.abs(x);
  const dRight = Math.abs(1 - x);
  const dTop = Math.abs(y);
  const dBottom = Math.abs(1 - y);
  const min = Math.min(dLeft, dRight, dTop, dBottom);
  if (min > 0.25) return 'auto';
  if (min === dTop) return 'top';
  if (min === dBottom) return 'bottom';
  if (min === dLeft) return 'left';
  return 'right';
}

function detectShapeVariant(cell: RawCell): BoardShapeVariant {
  const s = cell.style;
  const shape = (s.get('shape') ?? '').toLowerCase();

  // 基础几何
  if (
    s.has('rhombus') ||
    shape === 'rhombus' ||
    shape.includes('flowchart.decision') ||
    shape.includes('decision')
  ) {
    return 'diamond';
  }
  if (shape.includes('manual_operation')) {
    return 'trapezoid-inv';
  }
  if (shape === 'trapezoid' || shape.includes('trapezoid')) {
    return 'trapezoid';
  }
  if (shape === 'hexagon' || shape.includes('hexagon') || shape.includes('preparation')) {
    return 'hexagon';
  }
  if (shape.includes('octagon')) {
    return 'octagon';
  }
  if (shape.includes('pentagon')) {
    return 'pentagon';
  }
  if (shape === 'triangle' || s.has('triangle') || shape.includes('triangle')) {
    return 'triangle';
  }
  if (shape === 'parallelogram' || shape.includes('flowchart.data')) {
    return 'parallelogram';
  }
  if (shape === 'step' || shape.includes('chevron')) {
    return 'chevron';
  }
  if (shape === 'cube' || shape.includes('isocube')) {
    return 'cube';
  }
  if (shape.includes('folder') || shape === 'umlpackage') {
    return 'uml-package';
  }
  if (shape.includes('umlframe')) {
    return 'uml-frame';
  }
  if (shape.includes('component')) {
    return 'uml-component';
  }
  if (shape.includes('umlboundary')) {
    return 'seq-boundary';
  }
  if (shape.includes('umlcontrol')) {
    return 'seq-control';
  }
  if (shape.includes('umlentity')) {
    return 'seq-entity';
  }
  if (shape.includes('umllifeline')) {
    return 'seq-object';
  }
  if (shape === 'offpageconnector' || shape.includes('off_page_reference')) {
    return 'off-page';
  }
  if (shape.includes('sequential_data')) {
    return 'sequential-data';
  }
  if (shape.includes('burst') || shape.includes('explosion')) {
    return 'burst';
  }

  // 流程图专用
  if (
    shape.includes('cylinder') ||
    shape.includes('flowchart.database') ||
    shape.includes('flowchart.stored_data') ||
    shape.includes('flowchart.direct_data') ||
    shape.includes('datastore')
  ) {
    return 'cylinder';
  }
  if (shape.includes('multi-document') || shape.includes('multi_document')) {
    return 'multi-document';
  }
  if (shape === 'document' || shape.includes('flowchart.document')) {
    return 'document';
  }
  if (
    shape === 'process' ||
    shape.includes('predefined_process') ||
    shape.includes('subprocess')
  ) {
    return 'subprocess';
  }
  if (shape.includes('manual_input') || shape.includes('manual-input')) {
    return 'manual-input';
  }
  if (shape === 'card' || shape.includes('flowchart.card')) {
    return 'card';
  }
  if (shape.includes('flowchart.delay') || shape === 'delay') {
    return 'delay';
  }
  if (
    shape.includes('flowchart.terminator') ||
    shape.includes('flowchart.start_1') ||
    shape.includes('stadium')
  ) {
    return 'pill';
  }

  // 架构与标注
  if (shape === 'cloud' || shape.includes('cloud')) {
    return 'cloud';
  }
  if (shape === 'note' || shape.includes('basic.note') || shape.includes('flowchart.annotation')) {
    return 'note';
  }
  if (shape.includes('umlactor') || shape === 'actor' || shape.includes('basic.person')) {
    return 'actor';
  }
  if (shape.includes('internalstorage') || shape.includes('internal_storage')) {
    return 'internal-storage';
  }
  if (shape.includes('callout')) {
    return 'callout';
  }

  // 箭头与装饰
  if (shape.includes('doublearrow') || shape.includes('double_arrow')) {
    return 'arrow-both';
  }
  if (shape.includes('singlearrow') || shape.includes('flexarrow')) {
    const dir = (s.get('direction') ?? '').toLowerCase();
    return dir === 'west' ? 'arrow-left' : 'arrow-right';
  }
  if (shape.includes('star')) {
    return 'star';
  }
  if (shape === 'cross' || shape.includes('basic.plus') || shape.includes('crossbar')) {
    return 'plus';
  }

  // 椭圆
  if (
    s.has('ellipse') ||
    shape === 'ellipse' ||
    shape.includes('circle') ||
    shape.includes('flowchart.start_2')
  ) {
    return 'ellipse';
  }

  const rounded = s.get('rounded') === '1';
  if (rounded) {
    const arcSize = parseNum(s.get('arcSize'), 15);
    if (arcSize >= 40) return 'pill';
    return 'rounded-rect';
  }

  return 'rect';
}

function isEdgeLabelCell(cell: RawCell, cellMap: Map<string, RawCell>): boolean {
  const parentCell = cellMap.get(cell.parent);
  if (!parentCell || !parentCell.edge) return false;
  if (cell.style.has('edgeLabel')) return true;
  if (cell.relative && cell.style.get('connectable') === '0') return true;
  return false;
}

function isPureTextCell(cell: RawCell): boolean {
  if (cell.style.has('text')) return true;
  const fill = (cell.style.get('fillColor') ?? '').toLowerCase();
  const stroke = (cell.style.get('strokeColor') ?? '').toLowerCase();
  return fill === 'none' && stroke === 'none' && !cell.style.has('shape') && !cell.style.has('ellipse') && !cell.style.has('rhombus');
}

function isGroupContainerCell(cell: RawCell): boolean {
  if (cell.style.has('group')) return true;
  const fill = (cell.style.get('fillColor') ?? '').toLowerCase();
  const stroke = (cell.style.get('strokeColor') ?? '').toLowerCase();
  const hasVisibleBox =
    (fill && fill !== 'none' && fill !== 'transparent') ||
    (stroke && stroke !== 'none' && stroke !== 'transparent');
  return cell.style.get('container') === '1' && !cell.style.has('swimlane') && !hasVisibleBox;
}

function isSectionContainerCell(cell: RawCell, hasChildren: boolean): boolean {
  if (cell.style.has('swimlane')) return true;
  if (cell.style.get('container') === '1' && hasChildren) return true;
  return false;
}

function mapConnectorRouting(style: Map<string, string>): ConnectorRouting {
  if (style.get('curved') === '1') return 'curve';
  const edgeStyle = (style.get('edgeStyle') ?? '').toLowerCase();
  if (
    edgeStyle.includes('orthogonal') ||
    edgeStyle.includes('elbow') ||
    edgeStyle.includes('entityrelation') ||
    edgeStyle.includes('segment')
  ) {
    return 'orthogonal';
  }
  return 'straight';
}

function mapArrowHead(raw: string | undefined, defaultHead: ConnectorArrowHead): ConnectorArrowHead {
  if (!raw) return defaultHead;
  return raw.toLowerCase() === 'none' ? 'none' : 'arrow';
}

function normalizeDrawioFontSize(raw: string | undefined, fallback: number): number {
  const n = parseNum(raw, fallback);
  return Math.max(10, Math.min(48, Math.round(n)));
}

function withAlphaIfSolid(color: string, alpha: number): string {
  if (color === 'transparent') return 'rgba(241, 245, 249, 0.45)';
  const hex = color.match(/^#([0-9a-fA-F]{6})$/);
  if (hex) {
    const raw = hex[1]!;
    const r = Number.parseInt(raw.slice(0, 2), 16);
    const g = Number.parseInt(raw.slice(2, 4), 16);
    const b = Number.parseInt(raw.slice(4, 6), 16);
    return `rgba(${r}, ${g}, ${b}, ${alpha})`;
  }
  const shortHex = color.match(/^#([0-9a-fA-F]{3})$/);
  if (shortHex) {
    const raw = shortHex[1]!;
    const r = Number.parseInt(raw[0]! + raw[0]!, 16);
    const g = Number.parseInt(raw[1]! + raw[1]!, 16);
    const b = Number.parseInt(raw[2]! + raw[2]!, 16);
    return `rgba(${r}, ${g}, ${b}, ${alpha})`;
  }
  return color;
}

function convertSinglePage(
  modelNode: XmlNode,
  startZ: number,
  isDark: boolean,
  warnings: string[]
): {
  elements: BoardElement[];
  groups: BoardGroup[];
  stats: Omit<DrawioImportStats, 'pages'>;
  bounds: { minX: number; minY: number; maxX: number; maxY: number } | null;
} {
  const rawCells = extractCellsFromModel(modelNode);
  const cellMap = new Map<string, RawCell>();
  const childrenMap = new Map<string, RawCell[]>();
  const edgeLabelMap = new Map<string, string[]>();

  for (const cell of rawCells) {
    cellMap.set(cell.id, cell);
    const list = childrenMap.get(cell.parent) ?? [];
    list.push(cell);
    childrenMap.set(cell.parent, list);
  }

  for (const cell of rawCells) {
    if (isEdgeLabelCell(cell, cellMap)) {
      const label = stripDrawioHtml(cell.value);
      if (label) {
        const list = edgeLabelMap.get(cell.parent) ?? [];
        list.push(label);
        edgeLabelMap.set(cell.parent, list);
      }
    }
  }

  // 递归解析节点绝对坐标（相对于根节点 0 / 1）
  const absPosCache = new Map<string, BoardPoint>();
  const getAbsolutePos = (cell: RawCell, visited = new Set<string>()): BoardPoint => {
    const cached = absPosCache.get(cell.id);
    if (cached) return cached;
    if (visited.has(cell.id)) return { x: cell.x, y: cell.y };
    visited.add(cell.id);

    const parent = cellMap.get(cell.parent);
    if (!parent || cell.parent === '0' || cell.parent === '1' || cell.relative) {
      const pt = { x: cell.x, y: cell.y };
      absPosCache.set(cell.id, pt);
      return pt;
    }
    const parentPos = getAbsolutePos(parent, visited);
    const pt = { x: parentPos.x + cell.x, y: parentPos.y + cell.y };
    absPosCache.set(cell.id, pt);
    return pt;
  };

  const defaultStroke = isDark ? '#94A3B8' : '#475569';
  const defaultFill = isDark ? '#1E293B' : '#FFFFFF';
  const defaultText = isDark ? '#F1F5F9' : '#1E293B';

  const idRemap = new Map<string, string>();
  const sectionElements: BoardSectionElement[] = [];
  const nodeElements: Array<BoardShapeElement | BoardTextElement> = [];
  const createdByNewId = new Map<string, BoardElement>();
  const groupContainerChildren = new Map<string, string[]>();

  let nextZ = startZ;
  let skipped = 0;

  // 第一遍：创建分区、形状和文本节点
  for (const cell of rawCells) {
    if (cell.id === '0' || cell.id === '1') continue;
    if (cell.edge) continue;
    if (isEdgeLabelCell(cell, cellMap)) continue;
    if (!cell.vertex) continue;
    if (!cell.hasGeometry) {
      skipped += 1;
      continue;
    }

    const children = (childrenMap.get(cell.id) ?? []).filter(
      (c) => c.vertex && !isEdgeLabelCell(c, cellMap)
    );

    if (isGroupContainerCell(cell)) {
      groupContainerChildren.set(cell.id, []);
      continue;
    }

    const abs = getAbsolutePos(cell);
    const width = Math.max(24, Math.round(cell.width || 120));
    const height = Math.max(20, Math.round(cell.height || 60));
    const text = stripDrawioHtml(cell.value);
    const rotation = parseNum(cell.style.get('rotation'), 0);
    const fontSize = normalizeDrawioFontSize(cell.style.get('fontSize'), 14);
    const fontColor = normalizeColor(cell.style.get('fontColor'), defaultText);
    const dashed = cell.style.get('dashed') === '1';
    const dash = dashed ? [6, 4] : undefined;
    const strokeWidth = Math.max(0, parseNum(cell.style.get('strokeWidth'), 1.5));

    if (isSectionContainerCell(cell, children.length > 0)) {
      const fillRaw = normalizeColor(cell.style.get('fillColor'), isDark ? 'rgba(30, 41, 59, 0.45)' : 'rgba(241, 245, 249, 0.55)');
      const stroke = normalizeColor(cell.style.get('strokeColor'), isDark ? '#475569' : '#CBD5E1');
      const sec: BoardSectionElement = {
        id: createBoardId('sec'),
        type: 'section',
        x: Math.round(abs.x),
        y: Math.round(abs.y),
        width: Math.max(160, width),
        height: Math.max(120, height),
        zIndex: nextZ,
        title: text || t('board:common.section'),
        fill: withAlphaIfSolid(fillRaw, 0.35),
        stroke,
        strokeWidth: stroke === 'transparent' ? 0 : strokeWidth,
        ...(dash ? { dash } : {}),
      };
      nextZ += 1;
      sectionElements.push(sec);
      idRemap.set(cell.id, sec.id);
      createdByNewId.set(sec.id, sec);
      continue;
    }

    if (isPureTextCell(cell)) {
      if (!text) {
        skipped += 1;
        continue;
      }
      const textWidth = Math.max(40, width);
      const textHeight = Math.max(24, height);
      const pos = convertCenterRotationToTopLeft(abs.x, abs.y, textWidth, textHeight, rotation);
      const fontStyle = parseNum(cell.style.get('fontStyle'), 0);
      const alignRaw = (cell.style.get('align') ?? '').toLowerCase();
      const align = alignRaw === 'center' || alignRaw === 'right' ? alignRaw : 'left';
      const el: BoardTextElement = {
        id: createBoardId('txt'),
        type: 'text',
        x: Math.round(pos.x),
        y: Math.round(pos.y),
        width: textWidth,
        height: textHeight,
        rotation: rotation || undefined,
        zIndex: nextZ,
        text,
        fontSize,
        fontWeight: (fontStyle & 1) === 1 ? 'bold' : 'normal',
        color: fontColor,
        align,
        fixedWidth: true,
      };
      nextZ += 1;
      nodeElements.push(el);
      idRemap.set(cell.id, el.id);
      createdByNewId.set(el.id, el);
      if (groupContainerChildren.has(cell.parent)) {
        groupContainerChildren.get(cell.parent)!.push(el.id);
      }
      continue;
    }

    // 图片节点：按当前白板规范不内联 Base64，降级为带标注的矩形占位框
    let shapeText = text;
    if (cell.style.get('shape') === 'image' || cell.style.has('image')) {
      warnings.push(t('board:importDrawio.imagePlaceholderWarning'));
      if (!shapeText) shapeText = t('board:importDrawio.imagePlaceholderText');
    }

    const shape = detectShapeVariant(cell);
    const fill = normalizeColor(cell.style.get('fillColor'), defaultFill);
    const stroke = normalizeColor(cell.style.get('strokeColor'), defaultStroke);
    const pos = convertCenterRotationToTopLeft(abs.x, abs.y, width, height, rotation);
    const el: BoardShapeElement = {
      id: createBoardId('shp'),
      type: 'shape',
      shape,
      x: Math.round(pos.x),
      y: Math.round(pos.y),
      width,
      height,
      rotation: rotation || undefined,
      zIndex: nextZ,
      text: shapeText,
      fill,
      stroke,
      strokeWidth: isLightOrNoneColor(stroke) ? 0 : strokeWidth,
      ...(dash ? { dash } : {}),
      color: fontColor,
      fontSize,
    };
    nextZ += 1;
    nodeElements.push(el);
    idRemap.set(cell.id, el.id);
    createdByNewId.set(el.id, el);
    if (groupContainerChildren.has(cell.parent)) {
      groupContainerChildren.get(cell.parent)!.push(el.id);
    }
  }

  // 分区统一放在节点底层，避免遮挡子图形
  const sectionZBase = startZ;
  sectionElements.forEach((sec, idx) => {
    sec.zIndex = sectionZBase + idx;
  });
  let afterSectionZ = sectionZBase + sectionElements.length;
  for (const el of nodeElements) {
    el.zIndex = afterSectionZ;
    afterSectionZ += 1;
  }

  // 第二遍：创建连线
  const connectorElements: BoardConnectorElement[] = [];
  for (const cell of rawCells) {
    if (!cell.edge) continue;

    const startNewId = cell.source ? idRemap.get(cell.source) : undefined;
    const endNewId = cell.target ? idRemap.get(cell.target) : undefined;
    const startTarget = startNewId ? createdByNewId.get(startNewId) : undefined;
    const endTarget = endNewId ? createdByNewId.get(endNewId) : undefined;

    const parentOffset =
      cell.parent !== '0' && cell.parent !== '1' && cellMap.has(cell.parent)
        ? getAbsolutePos(cellMap.get(cell.parent)!)
        : { x: 0, y: 0 };

    const rawStartPt = cell.sourcePoint
      ? { x: parentOffset.x + cell.sourcePoint.x, y: parentOffset.y + cell.sourcePoint.y }
      : undefined;
    const rawEndPt = cell.targetPoint
      ? { x: parentOffset.x + cell.targetPoint.x, y: parentOffset.y + cell.targetPoint.y }
      : undefined;

    const startAnchorPref = mapAnchorFromNormalized(
      cell.style.get('exitX'),
      cell.style.get('exitY')
    );
    const endAnchorPref = mapAnchorFromNormalized(
      cell.style.get('entryX'),
      cell.style.get('entryY')
    );

    const fallbackStart =
      rawStartPt ??
      (startTarget
        ? { x: startTarget.x + startTarget.width / 2, y: startTarget.y + startTarget.height / 2 }
        : { x: 0, y: 0 });
    const fallbackEnd =
      rawEndPt ??
      (endTarget
        ? { x: endTarget.x + endTarget.width / 2, y: endTarget.y + endTarget.height / 2 }
        : { x: fallbackStart.x + 120, y: fallbackStart.y });

    if (!startTarget && !endTarget && !rawStartPt && !rawEndPt) {
      skipped += 1;
      continue;
    }

    const startPoint = startTarget
      ? getElementAnchorPoint(
          startTarget,
          startAnchorPref === 'auto'
            ? pickBestAnchorSide(startTarget, fallbackEnd)
            : startAnchorPref
        )
      : fallbackStart;
    const endPoint = endTarget
      ? getElementAnchorPoint(
          endTarget,
          endAnchorPref === 'auto' ? pickBestAnchorSide(endTarget, startPoint) : endAnchorPref
        )
      : fallbackEnd;

    const ownLabel = stripDrawioHtml(cell.value);
    const childLabels = edgeLabelMap.get(cell.id) ?? [];
    const label = [ownLabel, ...childLabels].filter(Boolean).join('\n') || undefined;

    const dashed = cell.style.get('dashed') === '1';
    const minX = Math.min(startPoint.x, endPoint.x);
    const minY = Math.min(startPoint.y, endPoint.y);
    const maxX = Math.max(startPoint.x, endPoint.x);
    const maxY = Math.max(startPoint.y, endPoint.y);

    const conn: BoardConnectorElement = {
      id: createBoardId('con'),
      type: 'connector',
      x: Math.round(minX),
      y: Math.round(minY),
      width: Math.max(1, Math.round(maxX - minX)),
      height: Math.max(1, Math.round(maxY - minY)),
      zIndex: afterSectionZ,
      ...(label ? { label } : {}),
      routing: mapConnectorRouting(cell.style),
      stroke: normalizeColor(cell.style.get('strokeColor'), defaultStroke),
      strokeWidth: Math.max(1, parseNum(cell.style.get('strokeWidth'), 1.75)),
      ...(dashed ? { dash: [6, 4] } : {}),
      startArrow: mapArrowHead(cell.style.get('startArrow'), 'none'),
      endArrow: mapArrowHead(cell.style.get('endArrow'), 'arrow'),
      startPoint: { x: Math.round(startPoint.x), y: Math.round(startPoint.y) },
      endPoint: { x: Math.round(endPoint.x), y: Math.round(endPoint.y) },
      ...(startTarget ? { startBinding: { elementId: startTarget.id, anchor: startAnchorPref } } : {}),
      ...(endTarget ? { endBinding: { elementId: endTarget.id, anchor: endAnchorPref } } : {}),
    };
    afterSectionZ += 1;
    connectorElements.push(conn);
  }

  // 第三遍：组装原生 group（仅包含 ≥ 2 个直接子元素的 Draw.io group 容器）
  const groups: BoardGroup[] = [];
  for (const [, memberIds] of groupContainerChildren.entries()) {
    if (memberIds.length < 2) continue;
    const gid = createBoardId('grp');
    groups.push({ id: gid, memberIds });
    for (const mid of memberIds) {
      const el = createdByNewId.get(mid);
      if (el) el.groupId = gid;
    }
  }

  const allElements: BoardElement[] = [
    ...sectionElements,
    ...nodeElements,
    ...connectorElements,
  ];

  let bounds: { minX: number; minY: number; maxX: number; maxY: number } | null = null;
  for (const el of allElements) {
    if (el.type === 'connector') {
      const x1 = Math.min(el.startPoint.x, el.endPoint.x);
      const y1 = Math.min(el.startPoint.y, el.endPoint.y);
      const x2 = Math.max(el.startPoint.x, el.endPoint.x);
      const y2 = Math.max(el.startPoint.y, el.endPoint.y);
      if (!bounds) bounds = { minX: x1, minY: y1, maxX: x2, maxY: y2 };
      else {
        bounds.minX = Math.min(bounds.minX, x1);
        bounds.minY = Math.min(bounds.minY, y1);
        bounds.maxX = Math.max(bounds.maxX, x2);
        bounds.maxY = Math.max(bounds.maxY, y2);
      }
      continue;
    }
    const x1 = el.x;
    const y1 = el.y;
    const x2 = el.x + el.width;
    const y2 = el.y + el.height;
    if (!bounds) bounds = { minX: x1, minY: y1, maxX: x2, maxY: y2 };
    else {
      bounds.minX = Math.min(bounds.minX, x1);
      bounds.minY = Math.min(bounds.minY, y1);
      bounds.maxX = Math.max(bounds.maxX, x2);
      bounds.maxY = Math.max(bounds.maxY, y2);
    }
  }

  const shapesCount = nodeElements.filter((el) => el.type === 'shape').length;
  const textsCount = nodeElements.filter((el) => el.type === 'text').length;

  return {
    elements: allElements,
    groups,
    stats: {
      shapes: shapesCount,
      texts: textsCount,
      sections: sectionElements.length,
      connectors: connectorElements.length,
      skipped,
    },
    bounds,
  };
}

function shiftElements(elements: BoardElement[], dx: number, dy: number): void {
  if (!dx && !dy) return;
  for (const el of elements) {
    el.x = Math.round(el.x + dx);
    el.y = Math.round(el.y + dy);
    if (el.type === 'connector') {
      el.startPoint = {
        x: Math.round(el.startPoint.x + dx),
        y: Math.round(el.startPoint.y + dy),
      };
      el.endPoint = {
        x: Math.round(el.endPoint.x + dx),
        y: Math.round(el.endPoint.y + dy),
      };
    }
  }
}

/**
 * 解析 Draw.io（`.drawio` / `.xml` / `.drawio.svg`）文本内容为白板元素与分组。
 */
export async function parseDrawioToBoardElements(
  rawContent: string,
  options: DrawioImportOptions = {}
): Promise<DrawioImportResult> {
  const trimmed = rawContent.trim();
  if (!trimmed) {
    throw new Error(t('board:importDrawio.emptyFile'));
  }

  const rootDoc = parseXmlDocument(trimmed);
  if (!rootDoc) {
    throw new Error(t('board:importDrawio.invalidXml'));
  }

  // 支持 .drawio.svg（从根 <svg content="..."> 提取内嵌 mxfile）
  let sourceDoc = rootDoc;
  const svgNode = findFirstChild(rootDoc, 'svg');
  if (svgNode?.attrs.content) {
    const embedded = parseXmlDocument(svgNode.attrs.content);
    if (embedded) {
      sourceDoc = embedded;
    }
  }

  const warningsSet = new Set<string>();
  const pages: Array<{ name: string; model: XmlNode }> = [];

  const mxfileNode =
    findFirstChild(sourceDoc, 'mxfile') ?? findDescendants(sourceDoc, 'mxfile')[0];
  if (mxfileNode) {
    const diagrams = mxfileNode.children.filter((c) => c.tag === 'diagram');
    for (let i = 0; i < diagrams.length; i += 1) {
      const diag = diagrams[i]!;
      let model: XmlNode | null = null;
      try {
        model = await decodeDiagramXml(diag);
      } catch (err) {
        const reason = err instanceof Error ? err.message : t('board:importDrawio.decompressOrParseError');
        warningsSet.add(t('board:importDrawio.pageParseFailed', { page: i + 1, reason }));
        continue;
      }
      if (!model) {
        warningsSet.add(t('board:importDrawio.pageEmptySkipped', { page: i + 1 }));
        continue;
      }
      pages.push({ name: diag.attrs.name?.trim() || t('board:importDrawio.pageName', { page: i + 1 }), model });
    }
  } else {
    const directModel =
      findFirstChild(sourceDoc, 'mxGraphModel') ??
      findDescendants(sourceDoc, 'mxGraphModel')[0];
    if (directModel) {
      pages.push({ name: t('board:importDrawio.importedContent'), model: directModel });
    }
  }

  if (pages.length === 0) {
    throw new Error(t('board:importDrawio.noGraphData'));
  }

  const isDark = options.isDark ?? false;
  const existing = options.existingElements ?? {};
  let nextZ = getNextZIndex(existing);

  const allElements: BoardElement[] = [];
  const allGroups: Record<string, BoardGroup> = {};
  const stats: DrawioImportStats = {
    pages: pages.length,
    shapes: 0,
    texts: 0,
    sections: 0,
    connectors: 0,
    skipped: 0,
  };

  const pageWarnings: string[] = [];
  const isMultiPage = pages.length > 1;
  let cursorX = 0;

  for (const page of pages) {
    const res = convertSinglePage(page.model, nextZ, isDark, pageWarnings);
    stats.shapes += res.stats.shapes;
    stats.texts += res.stats.texts;
    stats.sections += res.stats.sections;
    stats.connectors += res.stats.connectors;
    stats.skipped += res.stats.skipped;

    if (res.elements.length === 0 || !res.bounds) {
      continue;
    }

    if (isMultiPage) {
      const pad = 48;
      const dx = cursorX + pad - res.bounds.minX;
      const dy = pad - res.bounds.minY;
      shiftElements(res.elements, dx, dy);

      const pageW = Math.max(240, res.bounds.maxX - res.bounds.minX + pad * 2);
      const pageH = Math.max(180, res.bounds.maxY - res.bounds.minY + pad * 2);
      const pageSec: BoardSectionElement = {
        id: createBoardId('sec'),
        type: 'section',
        x: Math.round(cursorX),
        y: 0,
        width: Math.round(pageW),
        height: Math.round(pageH),
        zIndex: nextZ,
        title: page.name,
        fill: isDark ? 'rgba(30, 41, 59, 0.35)' : 'rgba(241, 245, 249, 0.5)',
        stroke: isDark ? '#475569' : '#CBD5E1',
        strokeWidth: 1.25,
      };
      for (const el of res.elements) {
        el.zIndex += 1;
      }
      allElements.push(pageSec, ...res.elements);
      stats.sections += 1;
      nextZ += res.elements.length + 1;
      cursorX += pageW + 120;
    } else {
      allElements.push(...res.elements);
      nextZ += res.elements.length;
    }

    for (const g of res.groups) {
      allGroups[g.id] = g;
    }
  }

  for (const w of pageWarnings) {
    warningsSet.add(w);
  }

  if (allElements.length === 0) {
    throw new Error(t('board:importDrawio.noElements'));
  }

  // 计算导入内容总边界
  let impMinX = Infinity;
  let impMinY = Infinity;
  for (const el of allElements) {
    if (el.type === 'connector') {
      impMinX = Math.min(impMinX, el.startPoint.x, el.endPoint.x);
      impMinY = Math.min(impMinY, el.startPoint.y, el.endPoint.y);
    } else {
      impMinX = Math.min(impMinX, el.x);
      impMinY = Math.min(impMinY, el.y);
    }
  }

  // 如果当前白板已有元素，自动偏移到现有内容右侧，避免重叠
  const existingValues = Object.values(existing);
  if (existingValues.length > 0 && Number.isFinite(impMinX) && Number.isFinite(impMinY)) {
    let exMaxX = -Infinity;
    let exMinY = Infinity;
    for (const el of existingValues) {
      if (el.type === 'connector') continue;
      exMaxX = Math.max(exMaxX, el.x + el.width);
      exMinY = Math.min(exMinY, el.y);
    }
    if (Number.isFinite(exMaxX) && Number.isFinite(exMinY)) {
      shiftElements(allElements, exMaxX + 120 - impMinX, exMinY - impMinY);
    }
  }

  const elementsRecord: Record<string, BoardElement> = {};
  const elementIds: string[] = [];
  for (const el of allElements) {
    elementsRecord[el.id] = el;
    elementIds.push(el.id);
  }

  return {
    elements: elementsRecord,
    groups: allGroups,
    elementIds,
    stats,
    warnings: Array.from(warningsSet),
  };
}
