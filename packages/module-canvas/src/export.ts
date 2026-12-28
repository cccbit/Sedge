import { resolveConnectorGeometry } from './connector';
import { estimateCanvasLabelWidth } from './layout';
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

/**
 * 将白板全部元素或指定选中集合导出为独立可缩放的 SVG 矢量文档。
 */
export function exportCanvasToSvg(
  doc: CanvasDocumentV1,
  selectedIds?: readonly string[],
  isDark = false
): string {
  const all = Object.values(doc.elements);
  const targets: CanvasElement[] =
    selectedIds && selectedIds.length > 0
      ? selectedIds
          .map((id) => doc.elements[id])
          .filter((el): el is CanvasElement => Boolean(el))
      : all;

  if (targets.length === 0) {
    return `<svg xmlns="http://www.w3.org/2000/svg" width="320" height="180" viewBox="0 0 320 180"><rect width="320" height="180" fill="${isDark ? '#0F172A' : '#FFFFFF'}"/></svg>`;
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

  const pad = 32;
  const vbX = Math.floor(minX - pad);
  const vbY = Math.floor(minY - pad);
  const vbW = Math.max(120, Math.ceil(maxX - minX + pad * 2));
  const vbH = Math.max(80, Math.ceil(maxY - minY + pad * 2));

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
      const titleText = el.title || '分区';
      const labelW = Math.max(54, estimateCanvasLabelWidth(titleText, 13) + 14);
      const labelFill = isDark ? '#1E293B' : '#F3F4F6';
      const labelStroke = isDark ? '#475569' : '#CBD5E1';
      body.push(
        `<g${rotTransform}>` +
          `<rect x="${el.x}" y="${el.y}" width="${el.width}" height="${el.height}" rx="10" fill="${escapeXml(fill)}" stroke="${escapeXml(stroke)}" stroke-width="1.25"/>` +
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
      const fill = isDark && el.color === '#1E293B' ? '#F1F5F9' : el.color;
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
      body.push(
        `<path d="${cmds.join(' ')}" fill="none" stroke="${escapeXml(el.stroke)}" stroke-width="${el.strokeWidth}" stroke-opacity="${el.opacity}" stroke-linecap="round" stroke-linejoin="round"${rotTransform}/>`
      );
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

  return (
    `<svg xmlns="http://www.w3.org/2000/svg" width="${vbW}" height="${vbH}" viewBox="${vbX} ${vbY} ${vbW} ${vbH}">` +
    (defs.length > 0 ? `<defs>${defs.join('')}</defs>` : '') +
    `<rect x="${vbX}" y="${vbY}" width="${vbW}" height="${vbH}" fill="${isDark ? '#0F172A' : '#FFFFFF'}"/>` +
    body.join('') +
    `</svg>`
  );
}
