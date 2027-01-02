import { t } from '@sedge/i18n';
import { buildRoundedPolylineSvgPath, resolveConnectorGeometry } from './connector';
import { estimateBoardLabelWidth } from './layout';
import { getCachedMermaidRender } from './mermaidRenderer';
import { renderMindmapToSvgGroup } from './mindmap';
import { resolveAdaptiveBoardColor } from './model';
import { renderRichSvgTextLines } from './rich-text';
import { getShapeDefinition, isCalloutShape } from './shapes';
import { getElementBounds } from './spatial-index';
import { resolveTableMasterCell } from './table';
import type { BoardDocumentV1, BoardElement } from './types';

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

export type BoardExportScope = 'all' | 'selection' | 'viewport';
export type BoardExportBackground = 'transparent' | 'white' | 'dark';
export type BoardExportImageFormat = 'png' | 'svg';
export type BoardPdfPageSize = 'fit' | 'a4-landscape' | 'a4-portrait';

export interface BoardExportBounds {
  readonly minX: number;
  readonly minY: number;
  readonly width: number;
  readonly height: number;
}

export interface BoardSvgExportOptions {
  readonly scope?: BoardExportScope;
  readonly selectedIds?: readonly string[];
  readonly background?: BoardExportBackground;
  readonly padding?: number;
  readonly isDark?: boolean;
  readonly viewportSize?: { readonly width: number; readonly height: number };
  readonly embedSceneJson?: string;
  /** 预解析的图片资源映射（key 为 element.assetPath，value 为可直接嵌入 SVG 的 data URL 或 URL） */
  readonly imageDataUrls?: Readonly<Record<string, string>>;
}

/**
 * 按导出背景推导有效明暗主题，保证 Mermaid 预热与 SVG 导出查缓存口径一致。
 */
export function resolveExportEffectiveIsDark(
  background: BoardExportBackground | undefined,
  fallbackIsDark = false
): boolean {
  if (background === 'dark') return true;
  if (background === 'white') return false;
  return fallbackIsDark;
}

/**
 * 计算指定导出范围与留白下的画布世界坐标包围盒。
 */
export function computeBoardExportBounds(
  doc: BoardDocumentV1,
  scope: BoardExportScope,
  selectedIds: readonly string[] = [],
  padding = 32,
  viewportSize?: { readonly width: number; readonly height: number }
): BoardExportBounds {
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

  const targets: BoardElement[] =
    scope === 'selection' && selectedIds.length > 0
      ? selectedIds
          .map((id) => doc.elements[id])
          .filter((el): el is BoardElement => Boolean(el))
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
export function exportBoardToSvg(
  doc: BoardDocumentV1,
  selectedIdsOrOptions?: readonly string[] | BoardSvgExportOptions,
  isDarkArg = false
): string {
  const opts: BoardSvgExportOptions = Array.isArray(selectedIdsOrOptions)
    ? {
        scope: selectedIdsOrOptions.length > 0 ? 'selection' : 'all',
        selectedIds: selectedIdsOrOptions,
        isDark: isDarkArg,
        background: isDarkArg ? 'dark' : 'white',
        padding: 32,
      }
    : ((selectedIdsOrOptions as BoardSvgExportOptions | undefined) ?? {
        scope: 'all',
        isDark: isDarkArg,
        background: isDarkArg ? 'dark' : 'white',
        padding: 32,
      });

  const scope = opts.scope ?? (opts.selectedIds && opts.selectedIds.length > 0 ? 'selection' : 'all');
  const background = opts.background ?? (isDarkArg ? 'dark' : 'white');
  const isDark = resolveExportEffectiveIsDark(background, opts.isDark ?? isDarkArg);
  const pad = opts.padding ?? 32;
  const bgFill =
    background === 'transparent' ? null : background === 'dark' ? '#0F172A' : '#FFFFFF';

  const targets: BoardElement[] =
    scope === 'selection' && opts.selectedIds && opts.selectedIds.length > 0
      ? opts.selectedIds
          .map((id) => doc.elements[id])
          .filter((el): el is BoardElement => Boolean(el))
      : Object.values(doc.elements);

  if (targets.length === 0) {
    const bgRect = bgFill ? `<rect width="320" height="180" fill="${bgFill}"/>` : '';
    return `<svg xmlns="http://www.w3.org/2000/svg" width="320" height="180" viewBox="0 0 320 180">${bgRect}</svg>`;
  }

  const bounds = computeBoardExportBounds(doc, scope, opts.selectedIds, pad, opts.viewportSize);
  const vbX = bounds.minX;
  const vbY = bounds.minY;
  const vbW = bounds.width;
  const vbH = bounds.height;

  const sorted = [...targets].sort((a, b) => {
    const rank = (el: BoardElement) => (el.type === 'section' ? 0 : 1);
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
      const titleText = el.title || t('board:common.section');
      const labelW = Math.max(54, estimateBoardLabelWidth(titleText, 13) + 14);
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
      const isQuote = el.blockType === 'quote';
      const quoteIndent = isQuote ? 12 : 0;
      const quoteBar = isQuote
        ? `<rect x="${el.x + 14}" y="${el.y + 14}" width="3" height="${Math.max(14, el.height - 28)}" rx="1.5" fill="rgba(120, 53, 15, 0.45)"/>`
        : '';
      const stickyAlign = el.align ?? 'left';
      const anchor = stickyAlign === 'center' ? 'middle' : stickyAlign === 'right' ? 'end' : 'start';
      const textStartX = el.x + 14 + quoteIndent;
      const availW = Math.max(12, el.width - 28 - quoteIndent);
      const tx =
        stickyAlign === 'center'
          ? textStartX + availW / 2
          : stickyAlign === 'right'
            ? textStartX + availW
            : textStartX;
      const textSvg = renderRichSvgTextLines({
        text: el.text,
        x: tx,
        firstLineY: el.y + 28,
        fontSize: el.fontSize,
        lineHeight: el.fontSize * 1.45,
        fill: el.color,
        anchor,
        baseStyle: {
          bold: el.fontWeight === 'bold',
          italic: Boolean(el.italic),
          underline: Boolean(el.underline),
          strikethrough: Boolean(el.strikethrough),
        },
        inlineStyles: el.inlineStyles,
      });
      body.push(
        `<g${rotTransform}>` +
          `<rect x="${el.x}" y="${el.y}" width="${el.width}" height="${el.height}" rx="10" fill="${escapeXml(el.fill)}" stroke="rgba(0,0,0,0.08)" stroke-width="1"/>` +
          quoteBar +
          textSvg +
          `</g>`
      );
      continue;
    }

    if (el.type === 'text') {
      const fill = resolveAdaptiveBoardColor(el.color, isDark);
      const isQuote = el.blockType === 'quote';
      const quoteIndent = isQuote ? 12 : 0;
      const textStartX = el.x + 4 + quoteIndent;
      const availW = Math.max(12, el.width - 8 - quoteIndent);
      const anchor = el.align === 'center' ? 'middle' : el.align === 'right' ? 'end' : 'start';
      const tx =
        el.align === 'center'
          ? textStartX + availW / 2
          : el.align === 'right'
            ? textStartX + availW
            : textStartX;
      const quoteBar = isQuote
        ? `<rect x="${el.x + 2}" y="${el.y + 3}" width="3" height="${Math.max(14, el.height - 6)}" rx="1.5" fill="${isDark ? '#64748B' : '#8E96A4'}"/>`
        : '';
      let bgRects = '';
      if (el.backgroundColor && el.backgroundColor !== 'transparent') {
        const lineH = el.fontSize * 1.4;
        const rawLines = (el.text || '').split('\n');
        bgRects = rawLines
          .map((line, idx) => {
            if (!line) return '';
            const lw = Math.min(availW, estimateBoardLabelWidth(line, el.fontSize));
            if (lw <= 0) return '';
            const padX = 2;
            const lx =
              el.align === 'center'
                ? textStartX + (availW - lw) / 2 - padX
                : el.align === 'right'
                  ? textStartX + availW - lw - padX
                  : textStartX - padX;
            const ly = el.y + 3 + idx * lineH + 1;
            const lh = Math.max(el.fontSize + 2, lineH - 2);
            return `<rect x="${lx.toFixed(1)}" y="${ly.toFixed(1)}" width="${(lw + padX * 2).toFixed(1)}" height="${lh.toFixed(1)}" rx="3" fill="${escapeXml(el.backgroundColor!)}"/>`;
          })
          .join('');
      }
      const decos: string[] = [];
      if (el.underline) decos.push('underline');
      if (el.strikethrough) decos.push('line-through');
      const styleAttrs =
        (el.italic ? ' font-style="italic"' : '') +
        (decos.length > 0 ? ` text-decoration="${decos.join(' ')}"` : '');
      const textFill =
        isQuote && el.color.toUpperCase() === '#1E293B'
          ? isDark
            ? '#CBD5E1'
            : '#475569'
          : fill;
      const textSvg =
        el.inlineStyles && el.inlineStyles.length > 0
          ? renderRichSvgTextLines({
              text: el.text,
              x: tx,
              firstLineY: el.y + el.fontSize + 4,
              fontSize: el.fontSize,
              lineHeight: el.fontSize * 1.4,
              fill: textFill,
              anchor,
              baseStyle: {
                bold: el.fontWeight === 'bold',
                italic: Boolean(el.italic),
                underline: Boolean(el.underline),
                strikethrough: Boolean(el.strikethrough),
              },
              inlineStyles: el.inlineStyles,
            })
          : (() => {
              const rawSvg = renderMultilineSvgText(
                el.text,
                tx,
                el.y + el.fontSize + 4,
                el.fontSize,
                textFill,
                anchor,
                el.fontWeight
              );
              return styleAttrs ? rawSvg.replace('<text ', `<text${styleAttrs} `) : rawSvg;
            })();
      body.push(`<g${rotTransform}>` + quoteBar + bgRects + textSvg + `</g>`);
      continue;
    }

    if (el.type === 'shape') {
      const dashAttr = el.dash?.length ? ` stroke-dasharray="${el.dash.join(' ')}"` : '';
      const def = getShapeDefinition(el.shape);
      const geom = def.buildGeometry(el.width, el.height, {
        tailTip: el.tailTip,
        ringInnerRatio: el.ringInnerRatio,
      });
      const fillPathsSvg = geom.fillPaths
        .map(
          (d) =>
            `<path d="${d}" fill="${escapeXml(el.fill)}" stroke="${escapeXml(el.stroke)}" stroke-width="${el.strokeWidth}" stroke-linejoin="round"${dashAttr}/>`
        )
        .join('');
      const strokePathsSvg = (geom.strokePaths ?? [])
        .map(
          (d) =>
            `<path d="${d}" fill="none" stroke="${escapeXml(el.stroke)}" stroke-width="${el.strokeWidth}" stroke-linecap="round" stroke-linejoin="round"${dashAttr}/>`
        )
        .join('');
      const dashedStrokePathsSvg = (geom.dashedStrokePaths ?? [])
        .map(
          (d) =>
            `<path d="${d}" fill="none" stroke="${escapeXml(el.stroke)}" stroke-width="${el.strokeWidth}" stroke-linecap="round" stroke-dasharray="5 5"/>`
        )
        .join('');
      const solidPathsSvg = (geom.solidPaths ?? [])
        .map((d) => `<path d="${d}" fill="${escapeXml(el.stroke)}"/>`)
        .join('');
      const shapeSvg = `<g transform="translate(${el.x},${el.y})">${fillPathsSvg}${strokePathsSvg}${dashedStrokePathsSvg}${solidPathsSvg}</g>`;
      const pad = el.tailTip && isCalloutShape(el.shape)
        ? { top: 8, right: 12, bottom: 8, left: 12 }
        : def.getTextPadding(el.width, el.height);
      const isQuote = el.blockType === 'quote';
      const quoteIndent = isQuote ? 12 : 0;
      const shapeAlign = el.align ?? 'center';
      const anchor = shapeAlign === 'left' ? 'start' : shapeAlign === 'right' ? 'end' : 'middle';
      const textStartX = el.x + pad.left + quoteIndent;
      const availW = Math.max(12, el.width - pad.left - pad.right - quoteIndent);
      const textX =
        shapeAlign === 'left'
          ? textStartX
          : shapeAlign === 'right'
            ? textStartX + availW
            : textStartX + availW / 2;
      const rawLinesCount = Math.max(1, (el.text || '').split('\n').length);
      const lineH = el.fontSize * 1.35;
      const textY = geom.externalBottomLabel
        ? geom.externalLabelY !== undefined
          ? el.y + geom.externalLabelY + el.fontSize
          : el.y + el.height + el.fontSize + 4
        : el.y +
          pad.top +
          (Math.max(16, el.height - pad.top - pad.bottom) - rawLinesCount * lineH) / 2 +
          el.fontSize * 0.9;
      const quoteBar =
        isQuote && !def.disableText && !geom.externalBottomLabel
          ? `<rect x="${el.x + pad.left}" y="${el.y + pad.top}" width="3" height="${Math.max(14, el.height - pad.top - pad.bottom)}" rx="1.5" fill="${isDark ? '#64748B' : '#8E96A4'}"/>`
          : '';
      const labelSvg = def.disableText
        ? ''
        : renderRichSvgTextLines({
            text: el.text,
            x: textX,
            firstLineY: textY,
            fontSize: el.fontSize,
            lineHeight: lineH,
            fill: el.color,
            anchor,
            baseStyle: {
              bold: el.fontWeight === 'bold',
              italic: Boolean(el.italic),
              underline: Boolean(el.underline),
              strikethrough: Boolean(el.strikethrough),
            },
            inlineStyles: el.inlineStyles,
          });
      body.push(
        `<g${rotTransform}>` +
          shapeSvg +
          quoteBar +
          labelSvg +
          `</g>`
      );
      continue;
    }

    if (el.type === 'image') {
      const href = opts.imageDataUrls?.[el.assetPath];
      if (href) {
        body.push(
          `<g${rotTransform}>` +
            `<image x="${el.x}" y="${el.y}" width="${el.width}" height="${el.height}" href="${escapeXml(href)}" preserveAspectRatio="xMidYMid meet"/>` +
            `</g>`
        );
      } else {
        const label =
          el.caption?.trim() ||
          el.fileName?.trim() ||
          el.assetPath ||
          t('board:export.imageAttachment');
        body.push(
          `<g${rotTransform}>` +
            `<rect x="${el.x}" y="${el.y}" width="${el.width}" height="${el.height}" rx="8" fill="${isDark ? '#1E293B' : '#F8FAFC'}" stroke="${isDark ? '#475569' : '#CBD5E1'}" stroke-width="1.25" stroke-dasharray="6 4"/>` +
            renderMultilineSvgText(label, el.x + el.width / 2, el.y + el.height / 2 + 4, 12, isDark ? '#94A3B8' : '#64748B', 'middle') +
            `</g>`
        );
      }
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
        el.mode === 'pen' ? resolveAdaptiveBoardColor(el.stroke, isDark) : el.stroke;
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
            renderMultilineSvgText(t('board:export.mermaidDiagram'), el.x + el.width / 2, el.y + el.height / 2 + 4, 13, isDark ? '#94A3B8' : '#64748B', 'middle') +
            `</g>`
        );
      }
      continue;
    }

    if (el.type === 'mindmap') {
      const mindmapSvg = renderMindmapToSvgGroup(el, isDark);
      body.push(rotTransform ? `<g${rotTransform}>${mindmapSvg}</g>` : mindmapSvg);
      continue;
    }

    if (el.type === 'table') {
      const baseBg = el.fill ?? (isDark ? '#1E293B' : '#FFFFFF');
      const gridStroke = el.borderColor ?? (isDark ? '#334155' : '#E2E8F0');
      const gridStrokeW = el.borderWidth ?? 1;
      const hasBorder = gridStrokeW > 0;
      const dashAttr =
        hasBorder && el.borderDash?.length ? ` stroke-dasharray="${el.borderDash.join(' ')}"` : '';
      const borderAttrs = hasBorder
        ? `stroke="${escapeXml(gridStroke)}" stroke-width="${gridStrokeW}"${dashAttr}`
        : 'stroke="none"';
      const cellBorderAttrs = 'stroke="none"';

      const parts: string[] = [];
      if (el.showTitle) {
        const titleText = el.title || t('board:common.table');
        const labelW = Math.max(46, estimateBoardLabelWidth(titleText, 12) + 16);
        const labelFill = isDark ? '#1E293B' : '#F3F4F6';
        const labelStroke = isDark ? '#475569' : '#CBD5E1';
        parts.push(
          `<rect x="${el.x}" y="${el.y - 40}" width="${labelW}" height="24" rx="6" fill="${labelFill}" stroke="${labelStroke}" stroke-width="1"/>` +
            renderMultilineSvgText(
              titleText,
              el.x + 8,
              el.y - 24,
              12,
              isDark ? '#E2E8F0' : '#475569',
              'start',
              '500'
            )
        );
      }
      parts.push(
        `<rect x="${el.x}" y="${el.y}" width="${el.width}" height="${el.height}" fill="${escapeXml(baseBg)}" ${borderAttrs}/>`
      );
      const colOffsets: number[] = [0];
      let accX = 0;
      for (const w of el.colWidths) {
        accX += w;
        colOffsets.push(accX);
      }
      const rowOffsets: number[] = [0];
      let accY = 0;
      for (const h of el.rowHeights) {
        accY += h;
        rowOffsets.push(accY);
      }
      for (let r = 0; r < el.cells.length; r += 1) {
        const rowCells = el.cells[r]!;
        const cellY = el.y + (rowOffsets[r] ?? 0);
        for (let c = 0; c < rowCells.length; c += 1) {
          const cell = rowCells[c]!;
          if (cell.mergedInto) continue;
          const rSpan = Math.max(1, Math.min(el.rowHeights.length - r, cell.rowSpan ?? 1));
          const cSpan = Math.max(1, Math.min(el.colWidths.length - c, cell.colSpan ?? 1));
          const cellX = el.x + (colOffsets[c] ?? 0);
          const colW = (colOffsets[c + cSpan] ?? el.width) - (colOffsets[c] ?? 0);
          const rowH = (rowOffsets[r + rSpan] ?? el.height) - (rowOffsets[r] ?? 0);
          parts.push(
            `<rect x="${cellX}" y="${cellY}" width="${colW}" height="${rowH}" fill="${escapeXml(cell.fill ?? 'none')}" ${cellBorderAttrs}/>`
          );
          if (cell.blockType === 'quote') {
            parts.push(
              `<rect x="${cellX + 10}" y="${cellY + 8}" width="2.5" height="${Math.max(12, rowH - 16)}" rx="1.25" fill="${isDark ? '#64748B' : '#8E96A4'}"/>`
            );
          }
          if (cell.text) {
            const cellFontSize = cell.fontSize ?? el.fontSize;
            const quoteIndent = cell.blockType === 'quote' ? 10 : 0;
            const align = cell.align ?? 'center';
            const anchor = align === 'center' ? 'middle' : align === 'right' ? 'end' : 'start';
            const availW = Math.max(12, colW - 20 - quoteIndent);
            const tx =
              align === 'center'
                ? cellX + 10 + quoteIndent + availW / 2
                : align === 'right'
                  ? cellX + 10 + quoteIndent + availW
                  : cellX + 10 + quoteIndent;
            const lineHeight = cellFontSize * 1.4;
            const lineCount = Math.max(1, cell.text.split('\n').length);
            const textBlockH = lineCount * lineHeight;
            const startY = cellY + Math.max(8, (rowH - textBlockH) / 2);
            const firstLineY = startY + cellFontSize * 0.85;
            const fill = resolveAdaptiveBoardColor(cell.color ?? el.color, isDark);
            const clipId = `tbl-clip-${el.id}-${r}-${c}`;
            defs.push(
              `<clipPath id="${escapeXml(clipId)}"><rect x="${cellX + 1}" y="${cellY + 1}" width="${Math.max(0, colW - 2)}" height="${Math.max(0, rowH - 2)}"/></clipPath>`
            );
            parts.push(
              `<g clip-path="url(#${escapeXml(clipId)})">${renderRichSvgTextLines({
                text: cell.text,
                x: tx,
                firstLineY,
                fontSize: cellFontSize,
                lineHeight,
                fill,
                anchor,
                baseStyle: {
                  bold: cell.fontWeight === 'bold',
                  italic: Boolean(cell.italic),
                  underline: Boolean(cell.underline),
                  strikethrough: Boolean(cell.strikethrough),
                },
                inlineStyles: cell.inlineStyles,
              })}</g>`
            );
          }
        }
      }
      if (hasBorder) {
        const lineAttrs = `stroke="${escapeXml(gridStroke)}" stroke-width="${Math.max(0.75, gridStrokeW)}"${dashAttr}`;
        for (let r = 1; r < el.rowHeights.length; r += 1) {
          const y = el.y + (rowOffsets[r] ?? 0);
          let segStart: number | null = null;
          for (let c = 0; c < el.colWidths.length; c += 1) {
            const topM = resolveTableMasterCell(el, r - 1, c);
            const botM = resolveTableMasterCell(el, r, c);
            const sameMerge = topM.row === botM.row && topM.col === botM.col;
            if (!sameMerge) {
              if (segStart === null) segStart = el.x + (colOffsets[c] ?? 0);
            } else if (segStart !== null) {
              parts.push(`<line x1="${segStart}" y1="${y}" x2="${el.x + (colOffsets[c] ?? 0)}" y2="${y}" ${lineAttrs}/>`);
              segStart = null;
            }
          }
          if (segStart !== null) {
            parts.push(`<line x1="${segStart}" y1="${y}" x2="${el.x + el.width}" y2="${y}" ${lineAttrs}/>`);
          }
        }
        for (let c = 1; c < el.colWidths.length; c += 1) {
          const x = el.x + (colOffsets[c] ?? 0);
          let segStart: number | null = null;
          for (let r = 0; r < el.rowHeights.length; r += 1) {
            const leftM = resolveTableMasterCell(el, r, c - 1);
            const rightM = resolveTableMasterCell(el, r, c);
            const sameMerge = leftM.row === rightM.row && leftM.col === rightM.col;
            if (!sameMerge) {
              if (segStart === null) segStart = el.y + (rowOffsets[r] ?? 0);
            } else if (segStart !== null) {
              parts.push(`<line x1="${x}" y1="${segStart}" x2="${x}" y2="${el.y + (rowOffsets[r] ?? 0)}" ${lineAttrs}/>`);
              segStart = null;
            }
          }
          if (segStart !== null) {
            parts.push(`<line x1="${x}" y1="${segStart}" x2="${x}" y2="${el.y + el.height}" ${lineAttrs}/>`);
          }
        }
      }
      body.push(`<g${rotTransform}>${parts.join('')}</g>`);
      continue;
    }

    if (el.type === 'connector') {
      const geom = resolveConnectorGeometry(el, doc.elements);
      const buildMarker = (kind: typeof el.endArrow, suffix: string) => {
        if (kind === 'none') return '';
        const markerId = `arrow_${el.id.replace(/[^a-zA-Z0-9_-]/g, '')}_${suffix}`;
        const strokeEsc = escapeXml(el.stroke);
        const hollowFill = isDark ? '#0F172A' : '#FFFFFF';
        let inner = `<path d="M 0 1 L 10 5 L 0 9 z" fill="${strokeEsc}"/>`;
        if (kind === 'open') {
          inner = `<path d="M 1 1.5 L 9 5 L 1 8.5" fill="none" stroke="${strokeEsc}" stroke-width="1.8" stroke-linecap="round" stroke-linejoin="round"/>`;
        } else if (kind === 'triangle-open') {
          inner = `<path d="M 1 1.5 L 9 5 L 1 8.5 z" fill="${hollowFill}" stroke="${strokeEsc}" stroke-width="1.5" stroke-linejoin="round"/>`;
        } else if (kind === 'diamond') {
          inner = `<path d="M 0.5 5 L 5 1.2 L 9.5 5 L 5 8.8 z" fill="${strokeEsc}"/>`;
        } else if (kind === 'diamond-open') {
          inner = `<path d="M 1 5 L 5 1.5 L 9 5 L 5 8.5 z" fill="${hollowFill}" stroke="${strokeEsc}" stroke-width="1.5" stroke-linejoin="round"/>`;
        } else if (kind === 'circle') {
          inner = `<circle cx="5" cy="5" r="3.4" fill="${strokeEsc}"/>`;
        } else if (kind === 'circle-open') {
          inner = `<circle cx="5" cy="5" r="3.2" fill="${hollowFill}" stroke="${strokeEsc}" stroke-width="1.5"/>`;
        } else if (kind === 'bar') {
          inner = `<line x1="7.5" y1="1" x2="7.5" y2="9" stroke="${strokeEsc}" stroke-width="2" stroke-linecap="round"/>`;
        }
        const refX = kind === 'circle' || kind === 'circle-open' ? '5' : kind === 'bar' ? '7.5' : '9';
        defs.push(
          `<marker id="${markerId}" viewBox="0 0 10 10" refX="${refX}" refY="5" markerWidth="7" markerHeight="7" orient="auto-start-reverse">${inner}</marker>`
        );
        return markerId;
      };
      const startMarkerId = buildMarker(el.startArrow, 's');
      const endMarkerId = buildMarker(el.endArrow, 'e');
      const dashAttr = el.dash?.length ? ` stroke-dasharray="${el.dash.join(' ')}"` : '';
      const startAttr = startMarkerId ? ` marker-start="url(#${startMarkerId})"` : '';
      const endAttr = endMarkerId ? ` marker-end="url(#${endMarkerId})"` : '';
      let lineMaskAttr = '';
      if (el.label?.trim()) {
        const labelFontSize = el.labelFontSize ?? 12;
        const maskW = estimateBoardLabelWidth(el.label, labelFontSize) + 10;
        const maskH = Math.max(24, Math.ceil(labelFontSize * 1.6) + 6) + 2;
        const maskId = `lbl_mask_${el.id.replace(/[^a-zA-Z0-9_-]/g, '')}`;
        const rotAttr =
          el.labelOrientation === 'aligned' && Math.abs(geom.labelAngle) > 0.1
            ? ` transform="rotate(${geom.labelAngle} ${geom.labelPosition.x} ${geom.labelPosition.y})"`
            : '';
        defs.push(
          `<mask id="${maskId}" maskUnits="userSpaceOnUse" x="${vbX}" y="${vbY}" width="${vbW}" height="${vbH}"><rect x="${vbX}" y="${vbY}" width="${vbW}" height="${vbH}" fill="white"/><rect x="${geom.labelPosition.x - maskW / 2}" y="${geom.labelPosition.y - maskH / 2}" width="${maskW}" height="${maskH}" fill="black"${rotAttr}/></mask>`
        );
        lineMaskAttr = ` mask="url(#${maskId})"`;
      }
      let lineSvg: string;
      if (el.routing === 'curve' && geom.points.length === 8) {
        const [x0, y0, cx1, cy1, cx2, cy2, x1, y1] = geom.points;
        lineSvg = `<path d="M ${x0} ${y0} C ${cx1} ${cy1}, ${cx2} ${cy2}, ${x1} ${y1}" fill="none" stroke="${escapeXml(el.stroke)}" stroke-width="${el.strokeWidth}"${dashAttr}${startAttr}${endAttr}${lineMaskAttr}/>`;
      } else if ((geom.cornerRadius ?? 0) > 0 && geom.points.length >= 6) {
        const d = buildRoundedPolylineSvgPath(geom.points, geom.cornerRadius!);
        lineSvg = `<path d="${d}" fill="none" stroke="${escapeXml(el.stroke)}" stroke-width="${el.strokeWidth}" stroke-linecap="round" stroke-linejoin="round"${dashAttr}${startAttr}${endAttr}${lineMaskAttr}/>`;
      } else {
        const pts: string[] = [];
        for (let i = 0; i + 1 < geom.points.length; i += 2) {
          pts.push(`${geom.points[i]},${geom.points[i + 1]}`);
        }
        lineSvg = `<polyline points="${pts.join(' ')}" fill="none" stroke="${escapeXml(el.stroke)}" stroke-width="${el.strokeWidth}"${dashAttr}${startAttr}${endAttr}${lineMaskAttr}/>`;
      }
      let labelSvg = '';
      if (el.label) {
        const labelFontSize = el.labelFontSize ?? 12;
        const labelW = estimateBoardLabelWidth(el.label, labelFontSize);
        const labelH = Math.max(24, Math.ceil(labelFontSize * 1.6) + 6);
        const hasCustomLabelBg = Boolean(
          el.labelBackgroundColor && el.labelBackgroundColor !== 'transparent'
        );
        const labelColor = el.labelColor
          ? resolveAdaptiveBoardColor(el.labelColor, isDark)
          : isDark
            ? '#E2E8F0'
            : '#334155';
        const labelBgRect = hasCustomLabelBg
          ? `<rect x="${geom.labelPosition.x - labelW / 2}" y="${geom.labelPosition.y - labelH / 2}" width="${labelW}" height="${labelH}" rx="4" fill="${escapeXml(el.labelBackgroundColor!)}"/>`
          : '';
        const labelInner =
          labelBgRect +
          renderMultilineSvgText(
            el.label,
            geom.labelPosition.x,
            geom.labelPosition.y + labelFontSize * 0.35,
            labelFontSize,
            labelColor,
            'middle'
          );
        labelSvg =
          el.labelOrientation === 'aligned' && Math.abs(geom.labelAngle) > 0.1
            ? `<g transform="rotate(${geom.labelAngle} ${geom.labelPosition.x} ${geom.labelPosition.y})">${labelInner}</g>`
            : labelInner;
      }
      body.push(`<g>${lineSvg}${labelSvg}</g>`);
    }
  }

  const metadataTag = opts.embedSceneJson
    ? `<metadata id="sedge-board" data-encoding="base64">${utf8ToBase64(opts.embedSceneJson)}</metadata>`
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
  pageSize: BoardPdfPageSize = 'fit',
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
 * 将序列化的画布 JSON 以标准 PNG `tEXt` chunk（关键词 `sedge-board`）写入 IEND 之前。
 * 数据以 UTF-8 -> base64 编码存储，确保符合 PNG Latin-1 规范且兼容所有图片查看器。
 */
export function embedBoardDataInPngBase64(pngBase64: string, sceneJson: string): string {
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
  const keywordBytes = encoder.encode('sedge-board');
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
