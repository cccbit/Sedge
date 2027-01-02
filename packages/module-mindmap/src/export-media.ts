import { getIntlLocale, t } from '@sedge/i18n';
import {
  computeDefaultRelationControls,
  intersectRayWithRect,
} from './components/MindmapOverlays';
import type { MindmapLayoutResult } from './layout';
import { MINDMAP_MARKER_MAP } from './markers';
import { getMindmapColorPreset } from './model';
import type { MindmapDocumentV1 } from './types';

function escapeXml(value: string): string {
  return value
    .replace(/&/g, '&amp;')
    .replace(/</g, '&lt;')
    .replace(/>/g, '&gt;')
    .replace(/"/g, '&quot;');
}

/**
 * 将当前思维导图完整导出为独立可缩放的 SVG 矢量图：
 * 包含外框、树连线（曲线/折线/直线）、跨分支关联线、概要大括号、节点样式、待办框与标记。
 */
export function buildMindmapSvg(
  doc: MindmapDocumentV1,
  layout: MindmapLayoutResult,
  isDark: boolean
): string {
  if (layout.nodes.length === 0) {
    return '<svg xmlns="http://www.w3.org/2000/svg" width="200" height="80"></svg>';
  }

  const preset = getMindmapColorPreset(doc.colorPresetId);
  let minX = Infinity;
  let minY = Infinity;
  let maxX = -Infinity;
  let maxY = -Infinity;

  for (const n of layout.nodes) {
    minX = Math.min(minX, n.x);
    minY = Math.min(minY, n.y);
    maxX = Math.max(maxX, n.x + n.width);
    maxY = Math.max(maxY, n.y + n.height);
  }
  for (const b of layout.boundaries) {
    minX = Math.min(minX, b.x);
    minY = Math.min(minY, b.y - 14);
    maxX = Math.max(maxX, b.x + b.width);
    maxY = Math.max(maxY, b.y + b.height);
  }
  for (const s of layout.summaries) {
    minX = Math.min(minX, s.braceX, s.labelX);
    minY = Math.min(minY, s.braceY, s.labelY);
    maxX = Math.max(maxX, s.braceX + s.braceWidth, s.labelX + 120);
    maxY = Math.max(maxY, s.braceY + s.braceHeight, s.labelY + 34);
  }

  // 预计算跨分支关联线（世界坐标）并将其贝塞尔曲线极值与标签纳入画布包围盒，防止导出/打印裁切
  const computedRelations = doc.relations
    .map((r, idx) => {
      const s = layout.nodeMap.get(r.fromNodeId);
      const t = layout.nodeMap.get(r.toNodeId);
      if (!s || !t) return null;
      const fromRect = { x: s.x, y: s.y, width: s.width, height: s.height };
      const toRect = { x: t.x, y: t.y, width: t.width, height: t.height };
      const defaults = computeDefaultRelationControls(fromRect, toRect);
      const c1 = r.control1 ?? defaults.c1;
      const c2 = r.control2 ?? defaults.c2;
      const c1x = fromRect.x + fromRect.width / 2 + c1.dx;
      const c1y = fromRect.y + fromRect.height / 2 + c1.dy;
      const c2x = toRect.x + toRect.width / 2 + c2.dx;
      const c2y = toRect.y + toRect.height / 2 + c2.dy;
      const startPt = intersectRayWithRect(fromRect, c1x, c1y, 2);
      const endPt = intersectRayWithRect(toRect, c2x, c2y, 2);
      const sw = r.strokeWidth ?? 2;
      const margin = sw + 8;

      for (let step = 0; step <= 24; step += 1) {
        const u = step / 24;
        const mu = 1 - u;
        const bx =
          mu * mu * mu * startPt.x +
          3 * mu * mu * u * c1x +
          3 * mu * u * u * c2x +
          u * u * u * endPt.x;
        const by =
          mu * mu * mu * startPt.y +
          3 * mu * mu * u * c1y +
          3 * mu * u * u * c2y +
          u * u * u * endPt.y;
        minX = Math.min(minX, bx - margin);
        minY = Math.min(minY, by - margin);
        maxX = Math.max(maxX, bx + margin);
        maxY = Math.max(maxY, by + margin);
      }

      const lx = Math.round(0.125 * startPt.x + 0.375 * c1x + 0.375 * c2x + 0.125 * endPt.x);
      const ly = Math.round(0.125 * startPt.y + 0.375 * c1y + 0.375 * c2y + 0.125 * endPt.y);
      if (r.label) {
        const halfLabelW = Math.max(24, r.label.length * 7);
        minX = Math.min(minX, lx - halfLabelW);
        maxX = Math.max(maxX, lx + halfLabelW);
        minY = Math.min(minY, ly - 22);
        maxY = Math.max(maxY, ly + 12);
      }

      return {
        idx,
        relation: r,
        startPt,
        endPt,
        c1x,
        c1y,
        c2x,
        c2y,
        lx,
        ly,
        color: r.color || '#94A3B8',
        sw,
      };
    })
    .filter((item): item is NonNullable<typeof item> => item !== null);

  const pad = 48;
  const width = Math.ceil(maxX - minX + pad * 2);
  const height = Math.ceil(maxY - minY + pad * 2);
  const ox = -minX + pad;
  const oy = -minY + pad;
  const bg = doc.canvasBg ?? (isDark ? '#0F172A' : preset.canvasBg ?? '#FFFFFF');

  // 1. 外框层
  const boundariesSvg = layout.boundaries
    .map((b) => {
      const x = b.x + ox;
      const y = b.y + oy;
      const labelText = escapeXml(b.label || t('mindmap:defaults.boundaryLabel'));
      return [
        `  <g>`,
        `    <rect x="${x}" y="${y}" width="${b.width}" height="${b.height}" rx="16" fill="${escapeXml(b.color)}" fill-opacity="0.08" stroke="${escapeXml(b.color)}" stroke-width="2" stroke-dasharray="6 4" />`,
        `    <rect x="${x + 12}" y="${y - 11}" width="${Math.max(44, labelText.length * 12 + 16)}" height="20" rx="10" fill="${escapeXml(b.color)}" />`,
        `    <text x="${x + 20}" y="${y + 3}" font-family="system-ui, -apple-system, sans-serif" font-size="11" font-weight="600" fill="#FFFFFF">${labelText}</text>`,
        `  </g>`,
      ].join('\n');
    })
    .join('\n');

  // 2. 树连线层
  const edgeStyle = doc.edgeStyle ?? 'step';
  const edgesSvg = layout.edges
    .map((e) => {
      const s = layout.nodeMap.get(e.source);
      const t = layout.nodeMap.get(e.target);
      if (!s || !t) return '';
      const isTree = doc.layout === 'tree-right';
      const sx = isTree
        ? s.x + 18 + ox
        : e.side === 'down'
          ? s.x + s.width / 2 + ox
          : e.side === 'left'
            ? s.x + ox
            : s.x + s.width + ox;
      const sy = isTree || e.side === 'down' ? s.y + s.height + oy : s.y + s.height / 2 + oy;
      const tx =
        e.side === 'down'
          ? t.x + t.width / 2 + ox
          : e.side === 'left'
            ? t.x + t.width + ox
            : t.x + ox;
      const ty = e.side === 'down' ? t.y + oy : t.y + t.height / 2 + oy;
      const midX = (sx + tx) / 2;
      const midY = (sy + ty) / 2;
      const targetBranchLine = t.node.style?.branchLine;
      const sourceBranchLine = e.source === doc.rootId ? s.node.style?.branchLine : undefined;
      const nodeBranchLine = targetBranchLine ?? sourceBranchLine;
      const globalBranchLine = doc.branchLineStyle;
      const resolvedEdgeStyle = nodeBranchLine?.edgeStyle ?? edgeStyle;
      const resolvedDash = nodeBranchLine?.lineDash ?? globalBranchLine?.lineDash ?? 'solid';
      const resolvedWidthKey = nodeBranchLine?.lineWidth ?? globalBranchLine?.lineWidth ?? 'medium';
      const resolvedColor = nodeBranchLine?.color ?? e.branchColor;
      const sw =
        resolvedWidthKey === 'thin'
          ? 1.5
          : resolvedWidthKey === 'thick'
            ? 3.25
            : 2.25;
      const dashAttr =
        resolvedDash === 'dashed'
          ? ' stroke-dasharray="6 5"'
          : resolvedDash === 'dotted'
            ? ' stroke-dasharray="2 4"'
            : '';

      let d: string;
      if (isTree) {
        const r =
          resolvedEdgeStyle === 'sharp-step'
            ? 0
            : Math.min(12, Math.abs(tx - sx) * 0.5, Math.abs(ty - sy) * 0.5);
        d =
          r > 0.5
            ? `M ${sx} ${sy} L ${sx} ${ty - r} Q ${sx} ${ty} ${sx + r} ${ty} L ${tx} ${ty}`
            : `M ${sx} ${sy} L ${sx} ${ty} L ${tx} ${ty}`;
      } else if (resolvedEdgeStyle === 'straight') {
        d = `M ${sx} ${sy} L ${tx} ${ty}`;
      } else if (resolvedEdgeStyle === 'sharp-step') {
        d =
          e.side === 'down'
            ? `M ${sx} ${sy} L ${sx} ${midY} L ${tx} ${midY} L ${tx} ${ty}`
            : `M ${sx} ${sy} L ${midX} ${sy} L ${midX} ${ty} L ${tx} ${ty}`;
      } else if (resolvedEdgeStyle === 'bevel-step') {
        d =
          e.side === 'down'
            ? `M ${sx} ${sy} L ${sx} ${sy + (ty - sy) * 0.35} L ${tx} ${sy + (ty - sy) * 0.7} L ${tx} ${ty}`
            : `M ${sx} ${sy} L ${sx + (tx - sx) * 0.35} ${sy} L ${sx + (tx - sx) * 0.68} ${ty} L ${tx} ${ty}`;
      } else if (resolvedEdgeStyle === 'arc') {
        d =
          e.side === 'down'
            ? `M ${sx} ${sy} Q ${sx} ${ty} ${tx} ${ty}`
            : `M ${sx} ${sy} Q ${sx + (tx - sx) * 0.15} ${ty} ${tx} ${ty}`;
      } else if (resolvedEdgeStyle === 'step') {
        const r =
          e.side === 'down'
            ? Math.min(18, Math.abs(ty - sy) / 2.2, Math.abs(tx - sx))
            : Math.min(18, Math.abs(tx - sx) / 2.2, Math.abs(ty - sy));
        if (r < 1) {
          d =
            e.side === 'down'
              ? `M ${sx} ${sy} L ${sx} ${midY} L ${tx} ${midY} L ${tx} ${ty}`
              : `M ${sx} ${sy} L ${midX} ${sy} L ${midX} ${ty} L ${tx} ${ty}`;
        } else if (e.side === 'down') {
          const dirX = tx >= sx ? 1 : -1;
          const dirY = ty >= sy ? 1 : -1;
          d = `M ${sx} ${sy} L ${sx} ${midY} L ${tx - dirX * r} ${midY} Q ${tx} ${midY} ${tx} ${midY + dirY * r} L ${tx} ${ty}`;
        } else {
          const dirX = tx >= sx ? 1 : -1;
          const dirY = ty >= sy ? 1 : -1;
          d = `M ${sx} ${sy} L ${midX} ${sy} L ${midX} ${ty - dirY * r} Q ${midX} ${ty} ${midX + dirX * r} ${ty} L ${tx} ${ty}`;
        }
      } else {
        d =
          e.side === 'down'
            ? `M ${sx} ${sy} C ${sx} ${midY}, ${tx} ${midY}, ${tx} ${ty}`
            : `M ${sx} ${sy} C ${midX} ${sy}, ${midX} ${ty}, ${tx} ${ty}`;
      }
      return `  <path d="${d}" fill="none" stroke="${escapeXml(resolvedColor)}" stroke-width="${sw}"${dashAttr} stroke-linecap="round" stroke-linejoin="round" />`;
    })
    .join('\n');

  // 3. 跨分支关联线层（与画布一致：360° 沿节点外框动态交点 + 三次贝塞尔曲线）
  const relationMarkersSvg = computedRelations
    .map(
      ({ idx, color }) =>
        `    <marker id="rel-arrow-${idx}" viewBox="0 0 10 10" refX="8" refY="5" markerWidth="6" markerHeight="6" orient="auto-start-reverse">\n` +
        `      <path d="M 0 1 L 10 5 L 0 9 z" fill="${escapeXml(color)}" />\n` +
        `    </marker>`
    )
    .join('\n');

  const relationsSvg = computedRelations
    .map(({ idx, relation: r, startPt, endPt, c1x, c1y, c2x, c2y, lx, ly, color, sw }) => {
      const sx = startPt.x + ox;
      const sy = startPt.y + oy;
      const ex = endPt.x + ox;
      const ey = endPt.y + oy;
      const p1x = c1x + ox;
      const p1y = c1y + oy;
      const p2x = c2x + ox;
      const p2y = c2y + oy;
      const labelX = lx + ox;
      const labelY = ly + oy;
      const dash = r.dashed === false ? '' : ' stroke-dasharray="6 5"';
      let rotateAttr = '';
      if (r.labelOrientation === 'aligned') {
        const tanX = ex - sx + (p2x - p1x);
        const tanY = ey - sy + (p2y - p1y);
        if (Math.hypot(tanX, tanY) > 0.01) {
          let deg = (Math.atan2(tanY, tanX) * 180) / Math.PI;
          if (deg > 90) deg -= 180;
          else if (deg < -90) deg += 180;
          rotateAttr = ` transform="rotate(${Math.round(deg * 10) / 10} ${labelX} ${labelY - 6})"`;
        }
      }
      const labelXml = r.label
        ? `    <text x="${labelX}" y="${labelY - 6}"${rotateAttr} text-anchor="middle" font-family="system-ui, sans-serif" font-size="11" fill="${escapeXml(color)}">${escapeXml(r.label)}</text>`
        : '';
      return [
        `  <g>`,
        `    <path d="M ${sx} ${sy} C ${p1x} ${p1y}, ${p2x} ${p2y}, ${ex} ${ey}" fill="none" stroke="${escapeXml(color)}" stroke-width="${sw}"${dash} marker-end="url(#rel-arrow-${idx})" />`,
        labelXml,
        `  </g>`,
      ]
        .filter(Boolean)
        .join('\n');
    })
    .join('\n');

  // 4. 概要层
  const summariesSvg = layout.summaries
    .map((s) => {
      const bx = s.braceX + ox;
      const by = s.braceY + oy;
      const w = s.braceWidth;
      const h = s.braceHeight;
      let pathD = '';
      if (s.side === 'right') {
        const midY = h / 2;
        pathD = `M ${bx} ${by + 2} C ${bx + w * 0.7} ${by + 2}, ${bx + w * 0.35} ${by + midY}, ${bx + w} ${by + midY} C ${bx + w * 0.35} ${by + midY}, ${bx + w * 0.7} ${by + h - 2}, ${bx} ${by + h - 2}`;
      } else if (s.side === 'left') {
        const midY = h / 2;
        pathD = `M ${bx + w} ${by + 2} C ${bx + w * 0.3} ${by + 2}, ${bx + w * 0.65} ${by + midY}, ${bx} ${by + midY} C ${bx + w * 0.65} ${by + midY}, ${bx + w * 0.3} ${by + h - 2}, ${bx + w} ${by + h - 2}`;
      } else {
        const midX = w / 2;
        pathD = `M ${bx + 2} ${by} C ${bx + 2} ${by + h * 0.7}, ${bx + midX} ${by + h * 0.35}, ${bx + midX} ${by + h} C ${bx + midX} ${by + h * 0.35}, ${bx + w - 2} ${by + h * 0.7}, ${bx + w - 2} ${by}`;
      }
      const lx = s.labelX + ox;
      const ly = s.labelY + oy;
      const labelBg = isDark ? '#1E293B' : '#FFFFFF';
      const labelFg = isDark ? '#F1F5F9' : '#0F172A';
      return [
        `  <g>`,
        `    <path d="${pathD}" fill="none" stroke="${escapeXml(s.branchColor)}" stroke-width="2" stroke-linecap="round" />`,
        `    <rect x="${lx}" y="${ly}" width="104" height="28" rx="8" fill="${labelBg}" stroke="${escapeXml(s.branchColor)}" stroke-width="1.5" />`,
        `    <text x="${lx + 52}" y="${ly + 18}" text-anchor="middle" font-family="system-ui, sans-serif" font-size="12" font-weight="500" fill="${labelFg}">${escapeXml(s.text)}</text>`,
        `  </g>`,
      ].join('\n');
    })
    .join('\n');

  // 5. 节点层
  const nodesSvg = layout.nodes
    .map((n) => {
      const isRoot = n.id === doc.rootId;
      const x = n.x + ox;
      const y = n.y + oy;
      const style = n.node.style;
      const hasExplicitBox = Boolean(style?.fillColor || style?.borderColor || style?.shape);
      const isPlainTextNode = !isRoot && n.depth >= 2 && !hasExplicitBox;
      const shape = style?.shape ?? 'rounded';
      const isUnderline = !isRoot && !isPlainTextNode && shape === 'underline';

      const isSolidPrimary = !isRoot && n.depth === 1 && Boolean(preset.fillPrimaryBranch) && !isUnderline;
      const fill =
        style?.fillColor ??
        (isRoot
          ? preset.rootBg
          : isUnderline || isPlainTextNode
            ? 'none'
            : isSolidPrimary
              ? n.branchColor
              : preset.nodeBg ?? (isDark ? '#1E293B' : '#FFFFFF'));
      const fg =
        style?.textColor ??
        (isRoot
          ? preset.rootFg
          : isSolidPrimary && !style?.fillColor
            ? '#FFFFFF'
            : preset.nodeFg ?? (isDark ? '#F1F5F9' : '#0F172A'));
      const stroke =
        style?.borderColor ??
        (isRoot ? (preset.rootBorder ?? preset.rootBg) : (preset.nodeBorder ?? n.branchColor));
      const rx = shape === 'pill' ? n.height / 2 : shape === 'rectangle' ? 0 : 6;
      const fontSize = style?.fontSize ?? (isRoot ? 15 : n.depth === 1 ? 13.5 : 13);
      const fontWeight = style?.bold ? 600 : 400;

      const prefixParts: string[] = [];
      if (n.node.task) prefixParts.push(n.node.task.checked ? '☑' : '☐');
      if (n.node.markers) {
        for (const mid of n.node.markers) {
          const def = MINDMAP_MARKER_MAP.get(mid);
          if (def) prefixParts.push(`[${def.short}]`);
        }
      }
      const prefix = prefixParts.length > 0 ? `${prefixParts.join(' ')} ` : '';
      const rawLines = `${prefix}${n.node.text || t('mindmap:defaults.emptyNode')}`.split('\n');
      const lineHeight = Math.ceil(fontSize * 1.38);
      const startY = y + n.height / 2 - ((rawLines.length - 1) * lineHeight) / 2 + fontSize * 0.35;

      const shapeXml = isPlainTextNode
        ? ''
        : isUnderline
          ? `    <line x1="${x}" y1="${y + n.height}" x2="${x + n.width}" y2="${y + n.height}" stroke="${escapeXml(stroke)}" stroke-width="2" />`
          : `    <rect x="${x}" y="${y}" width="${n.width}" height="${n.height}" rx="${rx}" fill="${escapeXml(fill)}" stroke="${escapeXml(stroke)}" stroke-width="1.5" />`;

      const textLinesXml = rawLines
        .map(
          (line, idx) =>
            `    <text x="${x + n.width / 2}" y="${Math.round(startY + idx * lineHeight)}" text-anchor="middle" font-family="system-ui, -apple-system, sans-serif" font-size="${fontSize}" font-weight="${fontWeight}" fill="${escapeXml(fg)}">${escapeXml(line)}</text>`
        )
        .join('\n');

      return [`  <g>`, shapeXml, textLinesXml, `  </g>`].join('\n');
    })
    .join('\n');

  return [
    `<svg xmlns="http://www.w3.org/2000/svg" width="${width}" height="${height}" viewBox="0 0 ${width} ${height}">`,
    relationMarkersSvg ? `  <defs>\n${relationMarkersSvg}\n  </defs>` : '',
    `  <rect width="100%" height="100%" fill="${bg}" />`,
    boundariesSvg,
    edgesSvg,
    relationsSvg,
    summariesSvg,
    nodesSvg,
    `</svg>`,
  ]
    .filter(Boolean)
    .join('\n');
}

/**
 * 将 SVG 矢量字符串光栅化为高清 PNG Blob（默认 2x 倍率）
 */
export async function svgToPngBlob(svgString: string, scale = 2): Promise<Blob> {
  const widthMatch = /\bwidth="(\d+)"/.exec(svgString);
  const heightMatch = /\bheight="(\d+)"/.exec(svgString);
  const width = widthMatch ? Number(widthMatch[1]) : 1200;
  const height = heightMatch ? Number(heightMatch[1]) : 800;

  const svgBlob = new Blob([svgString], { type: 'image/svg+xml;charset=utf-8' });
  const url = URL.createObjectURL(svgBlob);

  try {
    const img = await new Promise<HTMLImageElement>((resolve, reject) => {
      const el = new Image();
      el.onload = () => resolve(el);
      el.onerror = () => reject(new Error(t('mindmap:exportMedia.svgRenderFailed')));
      el.src = url;
    });

    // 限制单边最大 16000px 且总像素不超过 1 亿，避免超大型思维导图超出 Chromium Canvas 上限导致导出静默失败
    const MAX_DIM = 16000;
    const MAX_AREA = 100_000_000;
    let effectiveScale = scale;
    if (width * effectiveScale > MAX_DIM) {
      effectiveScale = Math.min(effectiveScale, MAX_DIM / Math.max(1, width));
    }
    if (height * effectiveScale > MAX_DIM) {
      effectiveScale = Math.min(effectiveScale, MAX_DIM / Math.max(1, height));
    }
    if (width * height * effectiveScale * effectiveScale > MAX_AREA) {
      effectiveScale = Math.min(
        effectiveScale,
        Math.sqrt(MAX_AREA / Math.max(1, width * height))
      );
    }
    effectiveScale = Math.max(0.25, effectiveScale);

    const canvas = document.createElement('canvas');
    canvas.width = Math.max(1, Math.round(width * effectiveScale));
    canvas.height = Math.max(1, Math.round(height * effectiveScale));
    const ctx = canvas.getContext('2d');
    if (!ctx) throw new Error(t('mindmap:exportMedia.canvasContextFailed'));
    ctx.scale(effectiveScale, effectiveScale);
    ctx.drawImage(img, 0, 0, width, height);

    const pngBlob = await new Promise<Blob | null>((resolve) =>
      canvas.toBlob((b) => resolve(b), 'image/png')
    );
    if (!pngBlob) throw new Error(t('mindmap:exportMedia.pngGenerateFailed'));
    return pngBlob;
  } finally {
    URL.revokeObjectURL(url);
  }
}

/**
 * 将导图复制为 PNG 图片到系统剪贴板
 */
export async function copySvgAsPngToClipboard(svgString: string, scale = 2): Promise<void> {
  const blob = await svgToPngBlob(svgString, scale);
  if (typeof ClipboardItem === 'undefined' || !navigator.clipboard?.write) {
    throw new Error(t('mindmap:exportMedia.clipboardImageUnsupported'));
  }
  await navigator.clipboard.write([new ClipboardItem({ 'image/png': blob })]);
}

/**
 * 打开打印预览（桌面端优先唤起统一 PrintPreviewDialog，浏览器环境回退到新窗口打印）
 */
export function printMindmapSvgAsPdf(svgString: string, title: string): void {
  const safeTitle = title?.trim() || t('mindmap:defaults.mindmapTitle');
  if (typeof window !== 'undefined') {
    const dataUrl = `data:image/svg+xml;charset=utf-8,${encodeURIComponent(svgString)}`;
    const previewEvent = new CustomEvent('sedge:open-print-preview', {
      cancelable: true,
      detail: {
        kind: 'image',
        dataUrl,
        title: safeTitle,
      },
    });
    if (!window.dispatchEvent(previewEvent)) {
      return;
    }
  }

  const win = window.open('', '_blank', 'width=1024,height=768');
  if (!win) return;
  const escapedTitle = escapeXml(safeTitle);
  win.document.open();
  win.document.write(`<!DOCTYPE html>
<html lang="${getIntlLocale()}">
<head>
  <meta charset="utf-8" />
  <title>${escapedTitle}</title>
  <style>
    @page { size: landscape; margin: 12mm; }
    html, body { margin: 0; padding: 0; width: 100%; height: 100%; display: flex; align-items: center; justify-content: center; background: #fff; }
    svg { max-width: 100%; max-height: 100vh; height: auto; }
  </style>
</head>
<body>${svgString}</body>
</html>`);
  win.document.close();
  win.focus();
  setTimeout(() => win.print(), 250);
}
