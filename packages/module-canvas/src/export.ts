import { resolveConnectorGeometry } from './connector';
import { estimateCanvasLabelWidth } from './layout';
import { getCachedMermaidRender } from './mermaidRenderer';
import { renderMindmapToSvgGroup } from './mindmap';
import { resolveAdaptiveCanvasColor } from './model';
import { getElementBounds } from './spatial-index';
import type { CanvasDocumentV1, CanvasElement } from './types';

function escapeXml(text: string): string {
  return text
    .replace(/&/g, '&amp;')
    .replace(/</g, '&lt;')
    .replace(/>/g, '&gt;')
    .replace(/"/g, '&quot;')
    .replace(/'/g, '&apos;');
}

function renderMultilineSvgText(
  text: string,
  x: number,
  y: number,
  fontSize: number,
  fill: string,
  anchor: 'start' | 'middle' | 'end' = 'start',
  fontWeight = 'normal'
): string {
  const lines = text.split('\n');
  const lineH = Math.round(fontSize * 1.4);
  const tspans = lines
    .map(
      (line, idx) =>
        `<tspan x="${x}" dy="${idx === 0 ? 0 : lineH}">${escapeXml(line || ' ')}</tspan>`
    )
    .join('');
  return `<text x="${x}" y="${y}" font-family="system-ui, -apple-system, sans-serif" font-size="${fontSize}" font-weight="${fontWeight}" fill="${escapeXml(fill)}" text-anchor="${anchor}">${tspans}</text>`;
}

export type CanvasExportScope = 'all' | 'selection' | 'viewport';
export type CanvasExportBackground = 'transparent' | 'white' | 'dark';
export type CanvasExportImageFormat = 'png' | 'svg';
export type CanvasPdfPageSize = 'fit' | 'a4-landscape' | 'a4-portrait';

export interface CanvasExportBounds {
  readonly minX: number;
  readonly minY: number;
  readonly width: number;
  readonly height: number;
}

export interface CanvasSvgExportOptions {
  readonly scope?: CanvasExportScope;
  readonly selectedIds?: readonly string[];
  readonly background?: CanvasExportBackground;
  readonly padding?: number;
  readonly isDark?: boolean;
  readonly viewportSize?: { readonly width: number; readonly height: number };
  readonly embedSceneJson?: string;
}

/**
 * 计算指定导出范围与留白下的画布世界坐标包围盒。
 */
export function computeCanvasExportBounds(
  doc: CanvasDocumentV1,
  scope: CanvasExportScope,
  selectedIds: readonly string[] = [],
  padding = 32,
  viewportSize?: { readonly width: number; readonly height: number }
): CanvasExportBounds {
  if (scope === 'viewport' && viewportSize && viewportSize.width > 0 && viewportSize.height > 0) {
    const zoom = Math.max(0.05, doc.viewport.zoom || 1);
    const minX = -doc.viewport.x / zoom;
    const minY = -doc.viewport.y / zoom;
    return {
      minX,
      minY,
      width: Math.max(64, Math.ceil(viewportSize.width / zoom)),
      height: Math.max(64, Math.ceil(viewportSize.height / zoom)),
    };
  }

  const targets: CanvasElement[] =
    scope === 'selection' && selectedIds.length > 0
      ? selectedIds
          .map((id) => doc.elements[id])
          .filter((el): el is CanvasElement => Boolean(el))
      : Object.values(doc.elements);

  if (targets.length === 0) {
    return { minX: 0, minY: 0, width: 320, height: 180 };
  }

  let minX = Infinity;
  let minY = Infinity;
  let maxX = -Infinity;
  let maxY = -Infinity;
  for (const el of targets) {
    const b = getElementBounds(el, doc.elements);
    const topPad = el.type === 'section' ? 38 : 0;
    if (b.minX < minX) minX = b.minX;
    if (b.minY - topPad < minY) minY = b.minY - topPad;
    if (b.maxX > maxX) maxX = b.maxX;
    if (b.maxY > maxY) maxY = b.maxY;
  }

  const pad = Math.max(0, padding);
  return {
    minX: Math.floor(minX - pad),
    minY: Math.floor(minY - pad),
    width: Math.max(64, Math.ceil(maxX - minX + pad * 2)),
    height: Math.max(64, Math.ceil(maxY - minY + pad * 2)),
  };
}

/**
 * 将白板全部元素、选中集合或当前视口导出为独立可缩放的 SVG 矢量文档。
 */
export function exportCanvasToSvg(
  doc: CanvasDocumentV1,
  selectedIdsOrOptions?: readonly string[] | CanvasSvgExportOptions,
  isDarkArg = false
): string {
  const opts: CanvasSvgExportOptions = Array.isArray(selectedIdsOrOptions)
    ? {
        scope: selectedIdsOrOptions.length > 0 ? 'selection' : 'all',
        selectedIds: selectedIdsOrOptions,
        isDark: isDarkArg,
        background: isDarkArg ? 'dark' : 'white',
        padding: 32,
      }
    : ((selectedIdsOrOptions as CanvasSvgExportOptions | undefined) ?? {
        scope: 'all',
        isDark: isDarkArg,
        background: isDarkArg ? 'dark' : 'white',
        padding: 32,
      });

  const scope = opts.scope ?? (opts.selectedIds && opts.selectedIds.length > 0 ? 'selection' : 'all');
  const background = opts.background ?? (isDarkArg ? 'dark' : 'white');
  const isDark =
    background === 'dark' ? true : background === 'white' ? false : (opts.isDark ?? isDarkArg);
  const pad = opts.padding ?? 32;
  const bgFill =
    background === 'transparent' ? null : background === 'dark' ? '#0F172A' : '#FFFFFF';

  const targets: CanvasElement[] =
    scope === 'selection' && opts.selectedIds && opts.selectedIds.length > 0
      ? opts.selectedIds
          .map((id) => doc.elements[id])
          .filter((el): el is CanvasElement => Boolean(el))
      : Object.values(doc.elements);

  if (targets.length === 0) {
    const bgRect = bgFill ? `<rect width="320" height="180" fill="${bgFill}"/>` : '';
    return `<svg xmlns="http://www.w3.org/2000/svg" width="320" height="180" viewBox="0 0 320 180">${bgRect}</svg>`;
  }

  const bounds = computeCanvasExportBounds(doc, scope, opts.selectedIds, pad, opts.viewportSize);
  const vbX = bounds.minX;
  const vbY = bounds.minY;
  const vbW = bounds.width;
  const vbH = bounds.height;

  const sorted = [...targets].sort((a, b) => {
    const rank = (el: CanvasElement) => (el.type === 'section' ? 0 : el.type === 'connector' ? 2 : 1);
    const rDiff = rank(a) - rank(b);
    return rDiff !== 0 ? rDiff : a.zIndex - b.zIndex;
  });

  const defs: string[] = [];
  const body: string[] = [];

  for (const el of sorted) {
    const rotTransform = el.rotation ? ` transform="rotate(${el.rotation} ${el.x} ${el.y})"` : '';

    if (el.type === 'section') {
      const fill = isDark ? 'rgba(30, 41, 59, 0.42)' : el.fill;
      const stroke = isDark ? '#475569' : el.stroke;
      const sw = el.strokeWidth ?? 1.25;
      const strokeAttr =
        sw <= 0
          ? 'stroke="none"'
          : `stroke="${escapeXml(stroke)}" stroke-width="${sw}"${
              el.dash?.length ? ` stroke-dasharray="${el.dash.join(' ')}"` : ''
            }`;
      const titleText = el.title || '分区';
      const labelW = Math.max(54, estimateCanvasLabelWidth(titleText, 13) + 14);
      const labelFill = isDark ? '#1E293B' : '#F3F4F6';
      const labelStroke = isDark ? '#475569' : '#CBD5E1';
      body.push(
        `<g${rotTransform}>` +
          `<rect x="${el.x}" y="${el.y}" width="${el.width}" height="${el.height}" rx="10" fill="${escapeXml(fill)}" ${strokeAttr}/>` +
          `<rect x="${el.x}" y="${el.y - 36}" width="${labelW}" height="28" rx="6" fill="${labelFill}" stroke="${labelStroke}" stroke-width="1"/>` +
          renderMultilineSvgText(titleText, el.x + 10, el.y - 18, 13, isDark ? '#E2E8F0' : '#475569', 'start', '500') +
          `</g>`
      );
      continue;
    }

    if (el.type === 'sticky') {
      body.push(
        `<g${rotTransform}>` +
          `<rect x="${el.x}" y="${el.y}" width="${el.width}" height="${el.height}" rx="10" fill="${escapeXml(el.fill)}" stroke="rgba(0,0,0,0.08)" stroke-width="1"/>` +
          renderMultilineSvgText(el.text, el.x + 14, el.y + 28, el.fontSize, el.color) +
          `</g>`
      );
      continue;
    }

    if (el.type === 'text') {
      const fill = resolveAdaptiveCanvasColor(el.color, isDark);
      const anchor = el.align === 'center' ? 'middle' : el.align === 'right' ? 'end' : 'start';
      const tx =
        el.align === 'center'
          ? el.x + el.width / 2
          : el.align === 'right'
            ? el.x + el.width - 4
            : el.x + 4;
      body.push(
        `<g${rotTransform}>` +
          renderMultilineSvgText(el.text, tx, el.y + el.fontSize + 4, el.fontSize, fill, anchor, el.fontWeight) +
          `</g>`
      );
      continue;
    }

    if (el.type === 'shape') {
      const dashAttr = el.dash?.length ? ` stroke-dasharray="${el.dash.join(' ')}"` : '';
      let shapeSvg = '';
      if (el.shape === 'ellipse') {
        shapeSvg = `<ellipse cx="${el.x + el.width / 2}" cy="${el.y + el.height / 2}" rx="${el.width / 2}" ry="${el.height / 2}" fill="${escapeXml(el.fill)}" stroke="${escapeXml(el.stroke)}" stroke-width="${el.strokeWidth}"${dashAttr}/>`;
      } else if (el.shape === 'diamond') {
        const pts = `${el.x + el.width / 2},${el.y} ${el.x + el.width},${el.y + el.height / 2} ${el.x + el.width / 2},${el.y + el.height} ${el.x},${el.y + el.height / 2}`;
        shapeSvg = `<polygon points="${pts}" fill="${escapeXml(el.fill)}" stroke="${escapeXml(el.stroke)}" stroke-width="${el.strokeWidth}"${dashAttr}/>`;
      } else if (el.shape === 'parallelogram') {
        const pts = `${el.x + 20},${el.y} ${el.x + el.width},${el.y} ${el.x + el.width - 20},${el.y + el.height} ${el.x},${el.y + el.height}`;
        shapeSvg = `<polygon points="${pts}" fill="${escapeXml(el.fill)}" stroke="${escapeXml(el.stroke)}" stroke-width="${el.strokeWidth}"${dashAttr}/>`;
      } else if (el.shape === 'triangle') {
        const pts = `${el.x + el.width / 2},${el.y} ${el.x + el.width},${el.y + el.height} ${el.x},${el.y + el.height}`;
        shapeSvg = `<polygon points="${pts}" fill="${escapeXml(el.fill)}" stroke="${escapeXml(el.stroke)}" stroke-width="${el.strokeWidth}"${dashAttr}/>`;
      } else if (el.shape === 'pill') {
        const rx = Math.round(Math.min(el.width, el.height) / 2);
        shapeSvg = `<rect x="${el.x}" y="${el.y}" width="${el.width}" height="${el.height}" rx="${rx}" fill="${escapeXml(el.fill)}" stroke="${escapeXml(el.stroke)}" stroke-width="${el.strokeWidth}"${dashAttr}/>`;
      } else if (el.shape === 'cylinder') {
        const ry = Math.min(14, el.height * 0.18);
        const rx = el.width / 2;
        const bodyPath = `M ${el.x},${el.y + ry} L ${el.x},${el.y + el.height - ry} A ${rx},${ry} 0 0,0 ${el.x + el.width},${el.y + el.height - ry} L ${el.x + el.width},${el.y + ry} Z`;
        shapeSvg =
          `<path d="${bodyPath}" fill="${escapeXml(el.fill)}" stroke="${escapeXml(el.stroke)}" stroke-width="${el.strokeWidth}"${dashAttr}/>` +
          `<ellipse cx="${el.x + rx}" cy="${el.y + ry}" rx="${rx}" ry="${ry}" fill="${escapeXml(el.fill)}" stroke="${escapeXml(el.stroke)}" stroke-width="${el.strokeWidth}"${dashAttr}/>`;
      } else {
        const rx = el.shape === 'rounded-rect' ? 10 : 2;
        shapeSvg = `<rect x="${el.x}" y="${el.y}" width="${el.width}" height="${el.height}" rx="${rx}" fill="${escapeXml(el.fill)}" stroke="${escapeXml(el.stroke)}" stroke-width="${el.strokeWidth}"${dashAttr}/>`;
      }
      body.push(
        `<g${rotTransform}>` +
          shapeSvg +
          renderMultilineSvgText(
            el.text,
            el.x + el.width / 2,
            el.y + el.height / 2 + el.fontSize * 0.35,
            el.fontSize,
            el.color,
            'middle'
          ) +
          `</g>`
      );
      continue;
    }

    if (el.type === 'doc-ref') {
      body.push(
        `<g${rotTransform}>` +
          `<rect x="${el.x}" y="${el.y}" width="${el.width}" height="${el.height}" rx="10" fill="${isDark ? '#1E293B' : '#FFFFFF'}" stroke="${isDark ? '#334155' : '#E2E8F0'}" stroke-width="1.25"/>` +
          `<rect x="${el.x + 12}" y="${el.y + 12}" width="28" height="28" rx="6" fill="#DBEAFE"/>` +
          renderMultilineSvgText(el.title, el.x + 48, el.y + 26, 13.5, isDark ? '#F1F5F9' : '#0F172A', 'start', '600') +
          renderMultilineSvgText(el.targetPath, el.x + 48, el.y + 44, 11, isDark ? '#94A3B8' : '#64748B') +
          `</g>`
      );
      continue;
    }

    if (el.type === 'path') {
      if (el.points.length < 4) continue;
      const cmds: string[] = [];
      for (let i = 0; i + 1 < el.points.length; i += 2) {
        const px = el.x + el.points[i]!;
        const py = el.y + el.points[i + 1]!;
        cmds.push(`${i === 0 ? 'M' : 'L'} ${px} ${py}`);
      }
      const strokeColor =
        el.mode === 'pen' ? resolveAdaptiveCanvasColor(el.stroke, isDark) : el.stroke;
      body.push(
        `<path d="${cmds.join(' ')}" fill="none" stroke="${escapeXml(strokeColor)}" stroke-width="${el.strokeWidth}" stroke-opacity="${el.opacity}" stroke-linecap="round" stroke-linejoin="round"${rotTransform}/>`
      );
      continue;
    }

    if (el.type === 'mermaid') {
      const cached = getCachedMermaidRender(el.code, el.styleMode, isDark);
      if (cached) {
        const dataUri = `data:image/svg+xml;charset=utf-8,${encodeURIComponent(cached.svg)}`;
        body.push(
          `<g${rotTransform}><image x="${el.x}" y="${el.y}" width="${el.width}" height="${el.height}" href="${escapeXml(dataUri)}" preserveAspectRatio="xMidYMid meet"/></g>`
        );
      } else {
        body.push(
          `<g${rotTransform}>` +
            `<rect x="${el.x}" y="${el.y}" width="${el.width}" height="${el.height}" rx="8" fill="${isDark ? '#1E293B' : '#F8FAFC'}" stroke="${isDark ? '#475569' : '#CBD5E1'}" stroke-width="1.25"/>` +
            renderMultilineSvgText('Mermaid 图表', el.x + el.width / 2, el.y + el.height / 2 + 4, 13, isDark ? '#94A3B8' : '#64748B', 'middle') +
            `</g>`
        );
      }
      continue;
    }

    if (el.type === 'mindmap') {
      body.push(renderMindmapToSvgGroup(el, isDark));
      continue;
    }

    if (el.type === 'connector') {
      const geom = resolveConnectorGeometry(el, doc.elements);
      const markerId = `arrow_${el.id.replace(/[^a-zA-Z0-9_-]/g, '')}`;
      if (el.startArrow === 'arrow' || el.endArrow === 'arrow') {
        defs.push(
          `<marker id="${markerId}" viewBox="0 0 10 10" refX="8" refY="5" markerWidth="6" markerHeight="6" orient="auto-start-reverse"><path d="M 0 1 L 10 5 L 0 9 z" fill="${escapeXml(el.stroke)}"/></marker>`
        );
      }
      const pts: string[] = [];
      for (let i = 0; i + 1 < geom.points.length; i += 2) {
        pts.push(`${geom.points[i]},${geom.points[i + 1]}`);
      }
      const dashAttr = el.dash?.length ? ` stroke-dasharray="${el.dash.join(' ')}"` : '';
      const startAttr = el.startArrow === 'arrow' ? ` marker-start="url(#${markerId})"` : '';
      const endAttr = el.endArrow === 'arrow' ? ` marker-end="url(#${markerId})"` : '';
      let labelSvg = '';
      if (el.label) {
        const labelW = estimateCanvasLabelWidth(el.label, 11.5);
        labelSvg =
          `<rect x="${geom.labelPosition.x - labelW / 2}" y="${geom.labelPosition.y - 12}" width="${labelW}" height="24" rx="6" fill="${isDark ? '#0F172A' : '#FFFFFF'}" stroke="${isDark ? '#334155' : '#E2E8F0'}" stroke-width="1"/>` +
          renderMultilineSvgText(el.label, geom.labelPosition.x, geom.labelPosition.y + 4, 11.5, isDark ? '#E2E8F0' : '#334155', 'middle');
      }
      body.push(
        `<g><polyline points="${pts.join(' ')}" fill="none" stroke="${escapeXml(el.stroke)}" stroke-width="${el.strokeWidth}"${dashAttr}${startAttr}${endAttr}/>${labelSvg}</g>`
      );
    }
  }

  const metadataTag = opts.embedSceneJson
    ? `<metadata id="sedge-canvas" data-encoding="base64">${utf8ToBase64(opts.embedSceneJson)}</metadata>`
    : '';

  return (
    `<svg xmlns="http://www.w3.org/2000/svg" width="${vbW}" height="${vbH}" viewBox="${vbX} ${vbY} ${vbW} ${vbH}">` +
    metadataTag +
    (defs.length > 0 ? `<defs>${defs.join('')}</defs>` : '') +
    (bgFill ? `<rect x="${vbX}" y="${vbY}" width="${vbW}" height="${vbH}" fill="${bgFill}"/>` : '') +
    body.join('') +
    `</svg>`
  );
}

/**
 * 将 data URL 转换为纯 base64 字符串（去除 `data:...;base64,` 前缀）。
 */
export function dataUrlToBase64(dataUrl: string): string {
  const idx = dataUrl.indexOf(',');
  return idx >= 0 ? dataUrl.slice(idx + 1) : dataUrl;
}

/**
 * 将 base64 解码为 Uint8Array。
 */
function base64ToUint8Array(base64: string): Uint8Array {
  const clean = dataUrlToBase64(base64).trim();
  const binary = atob(clean);
  const bytes = new Uint8Array(binary.length);
  for (let i = 0; i < binary.length; i++) {
    bytes[i] = binary.charCodeAt(i);
  }
  return bytes;
}

/**
 * 将 Uint8Array 编码为 base64 字符串。
 */
export function uint8ArrayToBase64(bytes: Uint8Array): string {
  const chunkSize = 0x8000;
  let binary = '';
  for (let i = 0; i < bytes.length; i += chunkSize) {
    const chunk = bytes.subarray(i, i + chunkSize);
    binary += String.fromCharCode(...chunk);
  }
  return btoa(binary);
}

/**
 * 零依赖轻量 PDF 1.4 编码器：将单张 JPEG 图像流封装为标准单页 PDF。
 */
export function encodeJpegToSinglePagePdfBase64(
  jpegDataUrlOrBase64: string,
  imageWidthPx: number,
  imageHeightPx: number,
  pageSize: CanvasPdfPageSize = 'fit',
  backgroundHex: string = '#FFFFFF'
): string {
  const jpegBytes = base64ToUint8Array(jpegDataUrlOrBase64);
  const safeW = Math.max(1, Math.round(imageWidthPx));
  const safeH = Math.max(1, Math.round(imageHeightPx));

  // PDF 页面单位为 pt (1 pt = 1/72 in)
  let pageW: number;
  let pageH: number;
  let drawX = 0;
  let drawY = 0;
  let drawW: number;
  let drawH: number;

  if (pageSize === 'a4-landscape' || pageSize === 'a4-portrait') {
    pageW = pageSize === 'a4-landscape' ? 841.89 : 595.28;
    pageH = pageSize === 'a4-landscape' ? 595.28 : 841.89;
    const margin = 24;
    const availW = pageW - margin * 2;
    const availH = pageH - margin * 2;
    const scale = Math.min(availW / safeW, availH / safeH);
    drawW = safeW * scale;
    drawH = safeH * scale;
    drawX = (pageW - drawW) / 2;
    drawY = (pageH - drawH) / 2;
  } else {
    // 自适应画布：按 96dpi -> 72pt 换算，保证显示比例舒适
    const ptPerPx = 72 / 96;
    pageW = Math.max(72, Number((safeW * ptPerPx).toFixed(2)));
    pageH = Math.max(72, Number((safeH * ptPerPx).toFixed(2)));
    drawX = 0;
    drawY = 0;
    drawW = pageW;
    drawH = pageH;
  }

  const hex = backgroundHex.replace('#', '');
  const bgR =
    hex.length === 6 ? (parseInt(hex.slice(0, 2), 16) / 255).toFixed(3) : '1.000';
  const bgG =
    hex.length === 6 ? (parseInt(hex.slice(2, 4), 16) / 255).toFixed(3) : '1.000';
  const bgB =
    hex.length === 6 ? (parseInt(hex.slice(4, 6), 16) / 255).toFixed(3) : '1.000';

  const encoder = new TextEncoder();
  const contentStreamStr =
    `${bgR} ${bgG} ${bgB} rg\n` +
    `0 0 ${pageW.toFixed(2)} ${pageH.toFixed(2)} re f\n` +
    `q\n` +
    `${drawW.toFixed(2)} 0 0 ${drawH.toFixed(2)} ${drawX.toFixed(2)} ${drawY.toFixed(2)} cm\n` +
    `/Im0 Do\n` +
    `Q\n`;
  const contentStreamBytes = encoder.encode(contentStreamStr);

  const chunks: Uint8Array[] = [];
  let offset = 0;
  const pushBytes = (b: Uint8Array) => {
    chunks.push(b);
    offset += b.length;
  };
  const pushStr = (s: string) => pushBytes(encoder.encode(s));

  pushStr('%PDF-1.4\n%\xE2\xE3\xCF\xD3\n');

  const offsets: number[] = [0];

  // Object 1: Catalog
  offsets.push(offset);
  pushStr('1 0 obj\n<< /Type /Catalog /Pages 2 0 R >>\nendobj\n');

  // Object 2: Pages
  offsets.push(offset);
  pushStr('2 0 obj\n<< /Type /Pages /Kids [3 0 R] /Count 1 >>\nendobj\n');

  // Object 3: Page
  offsets.push(offset);
  pushStr(
    `3 0 obj\n<< /Type /Page /Parent 2 0 R /MediaBox [0 0 ${pageW.toFixed(2)} ${pageH.toFixed(2)}] ` +
      `/Resources << /XObject << /Im0 4 0 R >> >> /Contents 5 0 R >>\nendobj\n`
  );

  // Object 4: Image XObject (JPEG DCTDecode)
  offsets.push(offset);
  pushStr(
    `4 0 obj\n<< /Type /XObject /Subtype /Image /Width ${safeW} /Height ${safeH} ` +
      `/ColorSpace /DeviceRGB /BitsPerComponent 8 /Filter /DCTDecode /Length ${jpegBytes.length} >>\nstream\n`
  );
  pushBytes(jpegBytes);
  pushStr('\nendstream\nendobj\n');

  // Object 5: Content stream
  offsets.push(offset);
  pushStr(`5 0 obj\n<< /Length ${contentStreamBytes.length} >>\nstream\n`);
  pushBytes(contentStreamBytes);
  pushStr('\nendstream\nendobj\n');

  // xref
  const xrefOffset = offset;
  pushStr(`xref\n0 ${offsets.length}\n`);
  pushStr('0000000000 65535 f \n');
  for (let i = 1; i < offsets.length; i++) {
    pushStr(`${String(offsets[i]!).padStart(10, '0')} 00000 n \n`);
  }

  pushStr(
    `trailer\n<< /Size ${offsets.length} /Root 1 0 R >>\nstartxref\n${xrefOffset}\n%%EOF\n`
  );

  const total = new Uint8Array(offset);
  let pos = 0;
  for (const c of chunks) {
    total.set(c, pos);
    pos += c.length;
  }
  return uint8ArrayToBase64(total);
}

/**
 * 将 base64 二进制数据转换为 Blob（用于剪贴板或浏览器下载兜底）。
 */
export function base64ToBlob(base64: string, mimeType: string): Blob {
  const bytes = base64ToUint8Array(base64);
  return new Blob([bytes.buffer as ArrayBuffer], { type: mimeType });
}

const PNG_CRC32_TABLE = (() => {
  const table = new Uint32Array(256);
  for (let n = 0; n < 256; n++) {
    let c = n;
    for (let k = 0; k < 8; k++) {
      c = (c & 1) !== 0 ? 0xedb88320 ^ (c >>> 1) : c >>> 1;
    }
    table[n] = c >>> 0;
  }
  return table;
})();

function crc32(bytes: Uint8Array): number {
  let c = 0xffffffff;
  for (let i = 0; i < bytes.length; i++) {
    c = PNG_CRC32_TABLE[(c ^ bytes[i]!) & 0xff]! ^ (c >>> 8);
  }
  return (c ^ 0xffffffff) >>> 0;
}

function writeUint32BE(target: Uint8Array, offset: number, value: number): void {
  target[offset] = (value >>> 24) & 0xff;
  target[offset + 1] = (value >>> 16) & 0xff;
  target[offset + 2] = (value >>> 8) & 0xff;
  target[offset + 3] = value & 0xff;
}

/**
 * 将 UTF-8 字符串编码为 ASCII base64（供 PNG tEXt / SVG metadata 安全内嵌画布数据）。
 */
export function utf8ToBase64(text: string): string {
  return uint8ArrayToBase64(new TextEncoder().encode(text));
}

/**
 * 将序列化的画布 JSON 以标准 PNG `tEXt` chunk（关键词 `sedge-canvas`）写入 IEND 之前。
 * 数据以 UTF-8 -> base64 编码存储，确保符合 PNG Latin-1 规范且兼容所有图片查看器。
 */
export function embedCanvasDataInPngBase64(pngBase64: string, sceneJson: string): string {
  const pngBytes = base64ToUint8Array(pngBase64);
  if (pngBytes.length < 20) return pngBase64;
  // 验证 PNG 魔数 89 50 4E 47 0D 0A 1A 0A
  if (
    pngBytes[0] !== 0x89 ||
    pngBytes[1] !== 0x50 ||
    pngBytes[2] !== 0x4e ||
    pngBytes[3] !== 0x47
  ) {
    return pngBase64;
  }

  // 查找 IEND chunk 起始偏移
  let iendOffset = -1;
  let pos = 8;
  while (pos + 12 <= pngBytes.length) {
    const length =
      ((pngBytes[pos]! << 24) |
        (pngBytes[pos + 1]! << 16) |
        (pngBytes[pos + 2]! << 8) |
        pngBytes[pos + 3]!) >>>
      0;
    const type =
      String.fromCharCode(pngBytes[pos + 4]!) +
      String.fromCharCode(pngBytes[pos + 5]!) +
      String.fromCharCode(pngBytes[pos + 6]!) +
      String.fromCharCode(pngBytes[pos + 7]!);
    if (type === 'IEND') {
      iendOffset = pos;
      break;
    }
    const nextPos = pos + 12 + length;
    if (nextPos <= pos || nextPos > pngBytes.length) break;
    pos = nextPos;
  }
  if (iendOffset < 0) return pngBase64;

  const encoder = new TextEncoder();
  const keywordBytes = encoder.encode('sedge-canvas');
  const dataBytes = encoder.encode(utf8ToBase64(sceneJson));
  const chunkDataLen = keywordBytes.length + 1 + dataBytes.length;

  const typeAndData = new Uint8Array(4 + chunkDataLen);
  typeAndData[0] = 0x74; // t
  typeAndData[1] = 0x45; // E
  typeAndData[2] = 0x58; // X
  typeAndData[3] = 0x74; // t
  typeAndData.set(keywordBytes, 4);
  typeAndData[4 + keywordBytes.length] = 0; // null separator
  typeAndData.set(dataBytes, 4 + keywordBytes.length + 1);

  const chunk = new Uint8Array(12 + chunkDataLen);
  writeUint32BE(chunk, 0, chunkDataLen);
  chunk.set(typeAndData, 4);
  writeUint32BE(chunk, 4 + typeAndData.length, crc32(typeAndData));

  const out = new Uint8Array(pngBytes.length + chunk.length);
  out.set(pngBytes.subarray(0, iendOffset), 0);
  out.set(chunk, iendOffset);
  out.set(pngBytes.subarray(iendOffset), iendOffset + chunk.length);
  return uint8ArrayToBase64(out);
}
