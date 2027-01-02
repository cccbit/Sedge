import { extractAssetSubPathFromRef } from '@sedge/core';
import { t } from '@sedge/i18n';
import { loadUiTypographySettings } from '../components/settings-typography';

export type MarkdownExportScope = 'text-only' | 'all';

interface RichDocJsonNode {
  readonly type?: string;
  readonly text?: string;
  readonly attrs?: Record<string, unknown>;
  readonly marks?: ReadonlyArray<{ readonly type?: string; readonly attrs?: Record<string, unknown> }>;
  readonly content?: readonly RichDocJsonNode[];
}

function escapeHtml(raw: string): string {
  return raw
    .replace(/&/g, '&amp;')
    .replace(/</g, '&lt;')
    .replace(/>/g, '&gt;')
    .replace(/"/g, '&quot;');
}

/**
 * 将 Markdown 中的图片语法与附件链接剥离，仅保留纯文本/结构内容（供「仅文本（不含图片和附件）」使用）。
 */
export function stripMarkdownMediaAndAttachments(markdown: string): string {
  let out = markdown;
  // 1. 移除 Markdown 图片 ![alt](url)
  out = out.replace(/!\[[^\]]*\]\([^)]+\)/g, '');
  // 2. 移除指向本地 .assets/ 的链接或带 📎 / 🌐 标记的附件链接
  out = out.replace(/\[(?:📎|🌐)[^\]]*\]\([^)]+\)/g, '');
  out = out.replace(/\[[^\]]*\]\((?:\.\.?\/)*\.assets\/[^)]+\)/g, '');
  // 3. 清理 HTML <img> 与 <video> 标签
  out = out.replace(/<img\b[^>]*>/gi, '');
  out = out.replace(/<video\b[^>]*>\s*<\/video>/gi, '');
  // 4. 折叠因删除图片/附件行产生的多余连续空行
  out = out.replace(/\n{3,}/g, '\n\n').trim();
  return out ? `${out}\n` : '';
}

/**
 * 收集 Markdown 中引用的本地 `.assets/...` 子路径，并将路径统一重写为 `./assets/<文件名>`，
 * 以便导出「所有内容」时随 `.md` 同级生成 `assets/` 目录保证图片与附件不裂图。
 */
export function rewriteMarkdownAssetsForBundle(markdown: string): {
  markdown: string;
  assetSubPaths: string[];
} {
  const seen = new Set<string>();
  const assetSubPaths: string[] = [];

  const collectAndRewrite = (rawUrl: string): string | null => {
    const trimmed = rawUrl.trim();
    const subPath = extractAssetSubPathFromRef(trimmed);
    if (!subPath) return null;
    if (!seen.has(subPath)) {
      seen.add(subPath);
      assetSubPaths.push(subPath);
    }
    const fileName = subPath.split('/').pop() || subPath;
    return `./assets/${fileName}`;
  };

  let rewritten = markdown.replace(
    /(!?\[[^\]]*\]\()([^)]+)(\))/g,
    (full, prefix: string, rawUrl: string, suffix: string) => {
      const nextUrl = collectAndRewrite(rawUrl);
      if (!nextUrl) return full;
      return `${prefix}${nextUrl}${suffix}`;
    }
  );

  // 同步收集并重写 HTML <video src="..."> 本地视频路径
  rewritten = rewritten.replace(
    /(<video\b[^>]*?\bsrc\s*=\s*)(["'])([^"']+)(\2[^>]*>\s*<\/video>)/gi,
    (full, prefix: string, quote: string, rawUrl: string, suffix: string) => {
      const nextUrl = collectAndRewrite(rawUrl);
      if (!nextUrl) return full;
      return `${prefix}${quote}${nextUrl}${suffix}`;
    }
  );

  return { markdown: rewritten, assetSubPaths };
}

async function resolveImageSrcForExport(
  rawPath: string,
  resolveAssetUrl?: (assetSubPath: string) => Promise<string | null>
): Promise<string | null> {
  const trimmed = rawPath.trim();
  if (!trimmed) return null;
  if (/^(?:https?:|data:|blob:)/i.test(trimmed)) return trimmed;
  const sub = extractAssetSubPathFromRef(trimmed);
  if (!sub || !resolveAssetUrl) return null;
  try {
    return await resolveAssetUrl(sub);
  } catch {
    return null;
  }
}

/** 读取图片自然像素尺寸，用于在导出 Word 时写入精确 width/height 像素属性（Word 不支持 max-width:100%） */
function measureImageNaturalSize(src: string): Promise<{ w: number; h: number } | null> {
  return new Promise((resolve) => {
    const img = new Image();
    img.onload = () => {
      if (img.naturalWidth > 0 && img.naturalHeight > 0) {
        resolve({ w: img.naturalWidth, h: img.naturalHeight });
      } else {
        resolve(null);
      }
    };
    img.onerror = () => resolve(null);
    img.src = src;
  });
}

async function renderInlineNodesToHtml(
  nodes: readonly RichDocJsonNode[] | undefined,
  resolveAssetUrl?: (assetSubPath: string) => Promise<string | null>
): Promise<string> {
  if (!nodes || nodes.length === 0) return '';
  const parts: string[] = [];

  for (const node of nodes) {
    if (node.type === 'hardBreak') {
      parts.push('<br />');
      continue;
    }
    if (node.type === 'mathBlock') {
      const latex = String(node.attrs?.latex ?? '').trim();
      if (latex) {
        parts.push(`<code class="export-math">${escapeHtml(latex)}</code>`);
      }
      continue;
    }
    if (node.type === 'docRef') {
      const label = String(node.attrs?.label ?? node.attrs?.targetPath ?? t('common:contentKinds.document'));
      parts.push(`<span class="export-doc-ref">${escapeHtml(label)}</span>`);
      continue;
    }
    if (node.type === 'sedgeFileInline') {
      const name = String(node.attrs?.fileName ?? t('shell:exportService.attachmentDefault'));
      parts.push(`<span class="export-file-inline">📎 ${escapeHtml(name)}</span>`);
      continue;
    }
    if (node.type === 'dateReminder') {
      const dateStr = String(node.attrs?.date ?? '');
      const timeStr = String(node.attrs?.time ?? '');
      parts.push(`<span class="export-badge">⏰ ${escapeHtml([dateStr, timeStr].filter(Boolean).join(' '))}</span>`);
      continue;
    }
    if (node.type === 'text') {
      let html = escapeHtml(node.text ?? '');
      for (const mark of node.marks ?? []) {
        switch (mark.type) {
          case 'bold':
            html = `<strong>${html}</strong>`;
            break;
          case 'italic':
            html = `<em>${html}</em>`;
            break;
          case 'underline':
            html = `<u>${html}</u>`;
            break;
          case 'strike':
            html = `<s>${html}</s>`;
            break;
          case 'code':
            html = `<code class="export-inline-code">${html}</code>`;
            break;
          case 'highlight': {
            const bg = typeof mark.attrs?.color === 'string' && mark.attrs.color ? mark.attrs.color : '#fef08a';
            html = `<mark style="background:${escapeHtml(bg)};padding:1px 3px;border-radius:3px;">${html}</mark>`;
            break;
          }
          case 'textStyle': {
            const color = typeof mark.attrs?.color === 'string' ? mark.attrs.color : '';
            if (color) {
              html = `<span style="color:${escapeHtml(color)};">${html}</span>`;
            }
            break;
          }
          case 'link': {
            const href = typeof mark.attrs?.href === 'string' ? mark.attrs.href : '#';
            html = `<a href="${escapeHtml(href)}">${html}</a>`;
            break;
          }
          default:
            break;
        }
      }
      parts.push(html);
      continue;
    }
    if (node.content) {
      parts.push(await renderInlineNodesToHtml(node.content, resolveAssetUrl));
    }
  }

  return parts.join('');
}

async function renderBlockNodesToHtml(
  nodes: readonly RichDocJsonNode[] | undefined,
  resolveAssetUrl?: (assetSubPath: string) => Promise<string | null>
): Promise<string> {
  if (!nodes || nodes.length === 0) return '';
  const blocks: string[] = [];

  for (const node of nodes) {
    const align = typeof node.attrs?.textAlign === 'string' ? node.attrs.textAlign : '';
    const indent = typeof node.attrs?.indent === 'number' && node.attrs.indent > 0 ? node.attrs.indent : 0;
    const styleParts: string[] = [];
    if (align && align !== 'left') styleParts.push(`text-align:${align}`);
    if (indent > 0) styleParts.push(`padding-left:${Math.min(8, indent) * 24}px`);
    const styleAttr = styleParts.length > 0 ? ` style="${styleParts.join(';')}"` : '';

    switch (node.type) {
      case 'paragraph': {
        const inner = await renderInlineNodesToHtml(node.content, resolveAssetUrl);
        blocks.push(`<p${styleAttr}>${inner || '&nbsp;'}</p>`);
        break;
      }
      case 'heading': {
        const lvl = Math.min(6, Math.max(1, Number(node.attrs?.level ?? 1) || 1));
        const inner = await renderInlineNodesToHtml(node.content, resolveAssetUrl);
        blocks.push(`<h${lvl}${styleAttr}>${inner}</h${lvl}>`);
        break;
      }
      case 'bulletList': {
        const items = await renderBlockNodesToHtml(node.content, resolveAssetUrl);
        blocks.push(`<ul>${items}</ul>`);
        break;
      }
      case 'orderedList': {
        const items = await renderBlockNodesToHtml(node.content, resolveAssetUrl);
        blocks.push(`<ol>${items}</ol>`);
        break;
      }
      case 'listItem': {
        const inner = await renderBlockNodesToHtml(node.content, resolveAssetUrl);
        blocks.push(`<li>${inner}</li>`);
        break;
      }
      case 'taskList': {
        const items = await renderBlockNodesToHtml(node.content, resolveAssetUrl);
        blocks.push(`<ul class="export-task-list">${items}</ul>`);
        break;
      }
      case 'taskItem': {
        const checked = node.attrs?.checked === true;
        const inner = await renderBlockNodesToHtml(node.content, resolveAssetUrl);
        blocks.push(
          `<li class="export-task-item"><span class="export-checkbox">${checked ? '☑' : '☐'}</span><div>${inner}</div></li>`
        );
        break;
      }
      case 'blockquote': {
        const inner = await renderBlockNodesToHtml(node.content, resolveAssetUrl);
        blocks.push(`<blockquote>${inner}</blockquote>`);
        break;
      }
      case 'callout':
      case 'highlightBlock': {
        const emoji = String(node.attrs?.emoji ?? '💡');
        const inner = await renderBlockNodesToHtml(node.content, resolveAssetUrl);
        blocks.push(
          `<div class="export-callout"><span class="export-callout-emoji">${escapeHtml(emoji)}</span><div class="export-callout-body">${inner}</div></div>`
        );
        break;
      }
      case 'detailsBlock': {
        const summary = String(node.attrs?.summary ?? t('shell:exportService.detailsDefault'));
        const inner = await renderBlockNodesToHtml(node.content, resolveAssetUrl);
        blocks.push(
          `<div class="export-details"><div class="export-details-title">▸ ${escapeHtml(summary)}</div><div class="export-details-body">${inner}</div></div>`
        );
        break;
      }
      case 'codeBlock': {
        const code = (node.content ?? []).map((c) => c.text ?? '').join('');
        blocks.push(`<pre class="export-code-block"><code>${escapeHtml(code)}</code></pre>`);
        break;
      }
      case 'mathBlock':
      case 'displayMathBlock': {
        const latex = String(node.attrs?.latex ?? '').trim();
        if (latex) {
          blocks.push(`<p class="export-math-block"><code class="export-math">${escapeHtml(latex)}</code></p>`);
        }
        break;
      }
      case 'horizontalRule': {
        blocks.push('<hr />');
        break;
      }
      case 'sedgeImage': {
        const assetPath = String(node.attrs?.assetPath ?? '');
        const caption = String(node.attrs?.caption ?? '');
        const rawPct = Number(node.attrs?.widthPercent ?? 100);
        const widthPercent = Number.isFinite(rawPct) ? Math.min(100, Math.max(10, rawPct)) : 100;
        const resolved = await resolveImageSrcForExport(assetPath, resolveAssetUrl);
        if (resolved) {
          // A4 纸张（21cm 减去左右各 2cm 页边距）有效正文宽约 580px
          const MAX_DOC_CONTENT_PX = 580;
          const targetBoxW = Math.round((MAX_DOC_CONTENT_PX * widthPercent) / 100);
          const natural = await measureImageNaturalSize(resolved);
          let sizeAttrs = `width="${targetBoxW}"`;
          let sizeStyle = `width:${targetBoxW}px;max-width:100%;height:auto;`;
          if (natural && natural.w > 0 && natural.h > 0) {
            const displayW =
              widthPercent === 100 ? Math.min(natural.w, targetBoxW) : targetBoxW;
            const displayH = Math.max(1, Math.round((displayW * natural.h) / natural.w));
            sizeAttrs = `width="${displayW}" height="${displayH}"`;
            sizeStyle = `width:${displayW}px;height:${displayH}px;max-width:100%;`;
          }
          blocks.push(
            `<figure class="export-figure"><img src="${escapeHtml(resolved)}" alt="${escapeHtml(caption)}" ${sizeAttrs} style="${sizeStyle}border-radius:8px;" />${caption ? `<figcaption>${escapeHtml(caption)}</figcaption>` : ''}</figure>`
          );
        }
        break;
      }
      case 'sedgeFile':
      case 'sedgeVideo': {
        const fileName = String(node.attrs?.fileName ?? t('shell:exportService.attachmentDefault'));
        blocks.push(`<p class="export-attachment">📎 ${escapeHtml(fileName)}</p>`);
        break;
      }
      case 'htmlPreviewBlock': {
        const title = String(node.attrs?.title ?? '').trim() || t('shell:exportService.htmlPreviewDefault');
        blocks.push(`<p class="export-attachment">🌐 ${escapeHtml(title)}</p>`);
        break;
      }
      case 'countdownBlock': {
        const targetAt =
          typeof node.attrs?.targetAt === 'number' && Number.isFinite(node.attrs.targetAt)
            ? new Date(node.attrs.targetAt)
            : null;
        if (targetAt) {
          const pad = (n: number) => String(n).padStart(2, '0');
          const str = `${targetAt.getFullYear()}-${pad(targetAt.getMonth() + 1)}-${pad(targetAt.getDate())} ${pad(targetAt.getHours())}:${pad(targetAt.getMinutes())}`;
          blocks.push(
            `<p class="export-attachment">⏱ ${escapeHtml(t('shell:exportService.countdownWithTarget', { time: str }))}</p>`
          );
        } else {
          blocks.push(`<p class="export-attachment">⏱ ${escapeHtml(t('shell:exportService.countdownDefault'))}</p>`);
        }
        break;
      }
      case 'actionButton': {
        const label = String(node.attrs?.label ?? t('shell:exportService.buttonDefault'));
        const url = String(node.attrs?.url ?? '');
        blocks.push(
          url
            ? `<p><a class="export-button" href="${escapeHtml(url)}">${escapeHtml(label)}</a></p>`
            : `<p><span class="export-button">${escapeHtml(label)}</span></p>`
        );
        break;
      }
      case 'columns': {
        const cols = node.content ?? [];
        const renderedCols = await Promise.all(
          cols.map(async (col) => `<td>${await renderBlockNodesToHtml(col.content, resolveAssetUrl)}</td>`)
        );
        blocks.push(`<table class="export-columns"><tr>${renderedCols.join('')}</tr></table>`);
        break;
      }
      case 'table': {
        const rows = node.content ?? [];
        const renderedRows = await Promise.all(
          rows.map(async (row) => {
            const cells = await Promise.all(
              (row.content ?? []).map(async (cell) => {
                const tag = cell.type === 'tableHeader' ? 'th' : 'td';
                const inner = await renderBlockNodesToHtml(cell.content, resolveAssetUrl);
                return `<${tag}>${inner}</${tag}>`;
              })
            );
            return `<tr>${cells.join('')}</tr>`;
          })
        );
        blocks.push(`<table class="export-table"><tbody>${renderedRows.join('')}</tbody></table>`);
        break;
      }
      default: {
        if (node.content) {
          blocks.push(await renderBlockNodesToHtml(node.content, resolveAssetUrl));
        }
        break;
      }
    }
  }

  return blocks.join('\n');
}

const SHARED_EXPORT_CSS = `
  body {
    font-family: -apple-system, BlinkMacSystemFont, "Segoe UI", "PingFang SC", "Microsoft YaHei", sans-serif;
    font-size: 15px;
    line-height: 1.7;
    color: #181a1f;
    background: #ffffff;
    margin: 0;
    padding: 0;
  }
  .export-page {
    max-width: 760px;
    margin: 0 auto;
    padding: 32px 28px;
  }
  .export-doc-title {
    font-size: 28px;
    font-weight: 700;
    line-height: 1.35;
    margin: 0 0 20px 0;
    color: #111827;
  }
  h1 { font-size: 24px; font-weight: 600; line-height: 1.35; margin: 24px 0 10px; }
  h2 { font-size: 20px; font-weight: 600; line-height: 1.4; margin: 20px 0 8px; }
  h3 { font-size: 18px; font-weight: 600; line-height: 1.4; margin: 18px 0 8px; }
  h4 { font-size: 16px; font-weight: 600; line-height: 1.45; margin: 16px 0 6px; }
  h5 { font-size: 15px; font-weight: 600; line-height: 1.5; margin: 14px 0 6px; }
  p { margin: 0 0 10px; }
  ul, ol { margin: 0 0 12px; padding-left: 24px; }
  li { margin: 4px 0; }
  .export-task-list { list-style: none; padding-left: 4px; }
  .export-task-item { display: flex; align-items: flex-start; gap: 8px; }
  .export-checkbox { font-size: 15px; line-height: 1.6; }
  blockquote {
    margin: 12px 0;
    padding: 8px 14px;
    border-left: 3px solid #3b66f5;
    background: #f7f8fa;
    color: #434a54;
    border-radius: 4px;
  }
  .export-callout {
    display: flex;
    align-items: flex-start;
    gap: 10px;
    margin: 12px 0;
    padding: 12px 14px;
    background: #fff8eb;
    border: 1px solid #fde3b4;
    border-radius: 8px;
  }
  .export-callout-emoji { font-size: 18px; line-height: 1.4; }
  .export-callout-body { flex: 1; }
  .export-callout-body p:last-child { margin-bottom: 0; }
  .export-details {
    margin: 10px 0;
    padding: 10px 14px;
    border: 1px solid #e5e7eb;
    border-radius: 8px;
  }
  .export-details-title { font-weight: 600; margin-bottom: 6px; }
  .export-code-block {
    margin: 12px 0;
    padding: 12px 14px;
    background: #f5f6f8;
    border: 1px solid #e6e8ec;
    border-radius: 8px;
    font-family: "Cascadia Code", Consolas, Menlo, monospace;
    font-size: 13px;
    line-height: 1.55;
    white-space: pre-wrap;
    word-break: break-word;
  }
  .export-inline-code, .export-math {
    font-family: "Cascadia Code", Consolas, Menlo, monospace;
    font-size: 0.9em;
    background: #f3f4f6;
    padding: 1px 5px;
    border-radius: 4px;
  }
  .export-math-block {
    margin: 12px 0;
    padding: 10px 14px;
    background: #f7f8fa;
    border: 1px solid #e5e7eb;
    border-radius: 8px;
    text-align: center;
    font-family: "Cascadia Code", Consolas, Menlo, monospace;
    font-size: 13.5px;
  }
  .sedge-callout {
    margin: 12px 0;
    padding: 10px 14px;
    border-radius: 8px;
    border: 1px solid #e5e7eb;
    border-left: 3px solid #3b82f6;
    background: #f7f8fa;
  }
  .sedge-callout-title {
    font-weight: 600;
    font-size: 13.5px;
    margin-bottom: 4px;
  }
  .sedge-callout-note { border-left-color: #3b82f6; }
  .sedge-callout-tip { border-left-color: #10b981; }
  .sedge-callout-important { border-left-color: #8b5cf6; }
  .sedge-callout-warning { border-left-color: #f59e0b; }
  .sedge-callout-caution { border-left-color: #ef4444; }
  .sedge-callout p:last-child { margin-bottom: 0; }
  .export-page table:not(.export-print-shell):not(.export-columns) {
    width: 100%;
    border-collapse: collapse;
    margin: 14px 0;
    font-size: 14px;
  }
  .export-page table:not(.export-print-shell):not(.export-columns) th,
  .export-page table:not(.export-print-shell):not(.export-columns) td {
    border: 1px solid #d1d5db;
    padding: 7px 10px;
    vertical-align: top;
  }
  .export-page table:not(.export-print-shell):not(.export-columns) th {
    background: #f7f8fa;
    font-weight: 600;
  }
  .export-page pre {
    margin: 12px 0;
    padding: 12px 14px;
    background: #f5f6f8;
    border: 1px solid #e6e8ec;
    border-radius: 8px;
    font-family: "Cascadia Code", Consolas, Menlo, monospace;
    font-size: 13px;
    line-height: 1.55;
    white-space: pre-wrap;
    word-break: break-word;
  }
  .export-page code:not(pre code) {
    font-family: "Cascadia Code", Consolas, Menlo, monospace;
    font-size: 0.9em;
    background: #f3f4f6;
    padding: 1px 5px;
    border-radius: 4px;
  }
  .export-page img {
    display: block;
    max-width: 100%;
    height: auto;
    border-radius: 8px;
    margin: 10px auto;
  }
  .export-page img[data-align="left"] {
    margin-left: 0;
    margin-right: auto;
  }
  .export-page img[data-align="right"] {
    margin-left: auto;
    margin-right: 0;
  }
  .doc-wikilink {
    color: #2563eb;
    text-decoration: none;
    border-bottom: 1px solid rgba(37, 99, 235, 0.4);
  }
  .export-table {
    width: 100%;
    border-collapse: collapse;
    margin: 14px 0;
    font-size: 14px;
  }
  .export-table th, .export-table td {
    border: 1px solid #d1d5db;
    padding: 7px 10px;
    text-align: left;
    vertical-align: top;
  }
  .export-table th {
    background: #f7f8fa;
    font-weight: 600;
  }
  .export-table p { margin: 0; }
  .export-columns { width: 100%; border-collapse: collapse; margin: 12px 0; }
  .export-columns td { vertical-align: top; padding: 0 8px; border: none; }
  .export-figure { margin: 14px 0; text-align: center; }
  .export-figure figcaption { margin-top: 6px; font-size: 12.5px; color: #6b7280; }
  .export-attachment {
    display: inline-block;
    margin: 8px 0;
    padding: 6px 12px;
    border: 1px solid #e5e7eb;
    border-radius: 8px;
    background: #f9fafb;
    font-size: 13px;
    color: #374151;
  }
  .export-button {
    display: inline-block;
    padding: 6px 14px;
    border-radius: 8px;
    background: #e1eaff;
    color: #2563eb;
    text-decoration: none;
    font-weight: 500;
    font-size: 13.5px;
  }
  hr { border: none; border-top: 1px solid #e5e7eb; margin: 18px 0; }
  a { color: #2563eb; text-decoration: underline; }
  @media print {
    html, body {
      margin: 0;
      padding: 0;
      background: #ffffff;
    }
    .export-page {
      max-width: none;
      padding: 0;
    }
    .export-print-shell {
      width: 100%;
      border-collapse: collapse;
      border: none;
    }
    .export-print-shell > thead > tr > td,
    .export-print-shell > tfoot > tr > td,
    .export-print-shell > tbody > tr > td {
      border: none;
      padding: 0;
    }
    .export-print-header-space {
      height: 16mm;
    }
    .export-print-footer-space {
      height: 18mm;
    }
    .export-print-footer {
      position: fixed;
      left: 16mm;
      right: 16mm;
      bottom: 8mm;
      display: flex;
      align-items: center;
      justify-content: space-between;
      font-size: 11px;
      color: #8c93a0;
      letter-spacing: 0.02em;
    }
    blockquote, .export-callout, .sedge-callout, figure {
      break-inside: avoid;
      page-break-inside: avoid;
    }
    h1, h2, h3, h4, h5, h6 {
      break-after: avoid;
      page-break-after: avoid;
    }
    p, li {
      orphans: 3;
      widows: 3;
    }
  }
`;

/**
 * 将当前文档（富文本 JSON 或 Markdown）渲染为自包含的 HTML 正文片段。
 * Markdown 文档直接走统一的 Unified/Remark/KaTeX 安全渲染管线，避免绕道富文档转换导致语法与公式丢失。
 */
export async function buildExportBodyHtml(params: {
  readonly contentKind: 'document' | 'markdown';
  readonly content: string;
  readonly title: string;
  readonly targetFormat?: 'print' | 'word';
  readonly resolveAssetUrl?: (assetSubPath: string) => Promise<string | null>;
}): Promise<string> {
  const { contentKind, content, title, targetFormat = 'print', resolveAssetUrl } = params;

  if (contentKind === 'markdown') {
    const { renderMarkdownToSafeHtml } = await import('@sedge/module-markdown');
    return renderMarkdownToSafeHtml(content, {
      mode: targetFormat,
      resolveAssetUrl,
      measureImageSize: targetFormat === 'word' ? measureImageNaturalSize : undefined,
    });
  }

  const { parseAndMigrateRichDocument } = await import('@sedge/module-document');
  const parsed = parseAndMigrateRichDocument(content, title);
  const rootDoc = (parsed.payload.doc ?? { type: 'doc', content: [] }) as RichDocJsonNode;
  return renderBlockNodesToHtml(rootDoc.content, resolveAssetUrl);
}

/**
 * 构建 Word (.doc) 兼容的完整文档 HTML（含 Office XML 命名空间与 A4 页面设置，Microsoft Word 与 WPS 均原生打开）。
 */
export async function buildWordDocumentHtml(params: {
  readonly contentKind: 'document' | 'markdown';
  readonly content: string;
  readonly title: string;
  readonly resolveAssetUrl?: (assetSubPath: string) => Promise<string | null>;
}): Promise<string> {
  const bodyHtml = await buildExportBodyHtml({ ...params, targetFormat: 'word' });
  const safeTitle = escapeHtml(params.title || t('common:untitled.document'));
  return `<html xmlns:o="urn:schemas-microsoft-com:office:office"
xmlns:w="urn:schemas-microsoft-com:office:word"
xmlns="http://www.w3.org/TR/REC-html40">
<head>
<meta charset="utf-8" />
<title>${safeTitle}</title>
<!--[if gte mso 9]>
<xml>
  <w:WordDocument>
    <w:View>Print</w:View>
    <w:Zoom>100</w:Zoom>
    <w:DoNotOptimizeForBrowser/>
  </w:WordDocument>
</xml>
<![endif]-->
<style>
  @page WordSection1 { size: 21cm 29.7cm; margin: 2.2cm 2.0cm; }
  div.WordSection1 { page: WordSection1; }
  ${SHARED_EXPORT_CSS}
</style>
</head>
<body>
  <div class="WordSection1 export-page">
    <h1 class="export-doc-title">${safeTitle}</h1>
    ${bodyHtml}
  </div>
</body>
</html>`;
}

/** 用于防止异步挂载并发（如 React StrictMode 双挂载）时旧 cleanup 误删新挂载的 data-sedge-printing 属性 */
let activePrintLayerToken = 0;

/**
 * 挂载 `@media print` 专属打印隔离层并等待图片解码完成。
 * 返回 `cleanup()` 供原生 `PrintToPdf` 或 `window.print()` 结束后恢复主界面。
 */
export async function mountPrintDocumentLayer(params: {
  readonly contentKind: 'document' | 'markdown';
  readonly content: string;
  readonly title: string;
  readonly resolveAssetUrl?: (assetSubPath: string) => Promise<string | null>;
}): Promise<{ cleanup: () => void }> {
  const token = ++activePrintLayerToken;
  const bodyHtml = await buildExportBodyHtml(params);
  if (token !== activePrintLayerToken) {
    return { cleanup: () => {} };
  }
  const safeTitle = escapeHtml(params.title || t('common:untitled.document'));

  // 清理可能残留的旧打印节点
  document.getElementById('sedge-print-root')?.remove();
  document.getElementById('sedge-print-style')?.remove();

  const printSettings = loadUiTypographySettings();
  const allowTableSplit = printSettings.printTableAllowSplit !== false;
  const repeatTableHeader = allowTableSplit && printSettings.printTableRepeatHeader !== false;
  const allowCodeSplit = printSettings.printCodeBlockAllowSplit !== false;

  const dynamicPaginationCss = `
    @media print {
      table:not(.export-print-shell) {
        break-inside: ${allowTableSplit ? 'auto' : 'avoid'};
        page-break-inside: ${allowTableSplit ? 'auto' : 'avoid'};
      }
      table:not(.export-print-shell) tr {
        break-inside: avoid;
        page-break-inside: avoid;
      }
      table:not(.export-print-shell) thead {
        display: ${repeatTableHeader ? 'table-header-group' : 'table-row-group'};
      }
      pre {
        break-inside: ${allowCodeSplit ? 'auto' : 'avoid'};
        page-break-inside: ${allowCodeSplit ? 'auto' : 'avoid'};
      }
    }
  `;

  const styleEl = document.createElement('style');
  styleEl.id = 'sedge-print-style';
  styleEl.textContent = `
    #sedge-print-root { display: none; }
    @media print {
      html[data-sedge-printing="true"] body > :not(#sedge-print-root) {
        display: none !important;
      }
      html[data-sedge-printing="true"],
      html[data-sedge-printing="true"] body {
        height: auto !important;
        overflow: visible !important;
        background: #ffffff !important;
      }
      html[data-sedge-printing="true"] #sedge-print-root {
        display: block !important;
      }
    }
    #sedge-print-root {
      font-family: -apple-system, BlinkMacSystemFont, "Segoe UI", "PingFang SC", "Microsoft YaHei", sans-serif;
      font-size: 15px;
      line-height: 1.7;
      color: #181a1f;
      background: #ffffff;
    }
    ${SHARED_EXPORT_CSS}
    ${dynamicPaginationCss}
  `;

  const printRoot = document.createElement('div');
  printRoot.id = 'sedge-print-root';
  printRoot.innerHTML = `
    <article class="export-page">
      <h1 class="export-doc-title">${safeTitle}</h1>
      ${bodyHtml}
    </article>
  `;

  document.head.appendChild(styleEl);
  document.body.appendChild(printRoot);
  document.documentElement.setAttribute('data-sedge-printing', 'true');

  const prevDocTitle = document.title;
  document.title = params.title || t('common:untitled.document');

  let cleaned = false;
  const cleanup = () => {
    if (cleaned) return;
    cleaned = true;
    printRoot.remove();
    styleEl.remove();
    // 仅当当前仍是最新活跃挂载时，才移除全局标记并恢复标题
    if (token === activePrintLayerToken) {
      document.title = prevDocTitle;
      document.documentElement.removeAttribute('data-sedge-printing');
      window.focus();
    }
  };

  try {
    // 等待内嵌图片解码完成
    const imgs = Array.from(printRoot.querySelectorAll('img'));
    await Promise.all(
      imgs.map((img) =>
        img.complete
          ? Promise.resolve()
          : new Promise<void>((r) => {
              img.onload = () => r();
              img.onerror = () => r();
            })
      )
    );
    if (token !== activePrintLayerToken) {
      cleanup();
      return { cleanup: () => {} };
    }
    return { cleanup };
  } catch (err) {
    cleanup();
    throw err;
  }
}

/**
 * 在主窗口挂载 `@media print` 专属打印隔离层并调用 `window.print()`。
 * 相比隐藏 `iframe.contentWindow.print()`，可彻底避免 Windows WebView2 打印关闭后主窗口焦点/点击锁死问题。
 */
export async function printDocumentToPdf(params: {
  readonly contentKind: 'document' | 'markdown';
  readonly content: string;
  readonly title: string;
  readonly resolveAssetUrl?: (assetSubPath: string) => Promise<string | null>;
}): Promise<void> {
  const { cleanup } = await mountPrintDocumentLayer(params);
  try {
    await new Promise<void>((resolve) => {
      const onAfterPrint = () => {
        cleanup();
        resolve();
      };
      window.addEventListener('afterprint', onAfterPrint, { once: true });
      window.print();
      // 兜底：同步 print() 返回后若未派发 afterprint，立即恢复主界面
      window.setTimeout(() => {
        window.removeEventListener('afterprint', onAfterPrint);
        cleanup();
        resolve();
      }, 200);
    });
  } catch (err) {
    cleanup();
    throw err;
  }
}

/**
 * 挂载白板/图片类单页 `@media print` 专属打印隔离层并等待图片解码完成。
 * 与 `mountPrintDocumentLayer` 共用 `#sedge-print-root` 与 `data-sedge-printing="true"` 机制，
 * 可直接接入统一的 `PrintPreviewDialog`。
 */
export async function mountPrintImageLayer(params: {
  readonly dataUrl: string;
  readonly title: string;
}): Promise<{ cleanup: () => void }> {
  const token = ++activePrintLayerToken;
  document.getElementById('sedge-print-root')?.remove();
  document.getElementById('sedge-print-style')?.remove();

  const styleEl = document.createElement('style');
  styleEl.id = 'sedge-print-style';
  styleEl.textContent = `
    #sedge-print-root { display: none; }
    @media print {
      html[data-sedge-printing="true"] body > :not(#sedge-print-root) {
        display: none !important;
      }
      html[data-sedge-printing="true"],
      html[data-sedge-printing="true"] body {
        margin: 0 !important;
        padding: 0 !important;
        width: 100% !important;
        height: 100% !important;
        overflow: visible !important;
        background: #ffffff !important;
      }
      html[data-sedge-printing="true"] #sedge-print-root {
        display: flex !important;
        align-items: center;
        justify-content: center;
        width: 100%;
        height: 100%;
        background: #ffffff;
      }
      html[data-sedge-printing="true"] #sedge-print-root img {
        display: block;
        max-width: 100%;
        max-height: 100vh;
        width: auto;
        height: auto;
        object-fit: contain;
      }
    }
  `;

  const printRoot = document.createElement('div');
  printRoot.id = 'sedge-print-root';
  const img = document.createElement('img');
  img.src = params.dataUrl;
  img.alt = params.title || t('common:contentKinds.board');
  printRoot.appendChild(img);

  document.head.appendChild(styleEl);
  document.body.appendChild(printRoot);
  document.documentElement.setAttribute('data-sedge-printing', 'true');

  const prevDocTitle = document.title;
  document.title = params.title || t('common:untitled.board');

  let cleaned = false;
  const cleanup = () => {
    if (cleaned) return;
    cleaned = true;
    printRoot.remove();
    styleEl.remove();
    if (token === activePrintLayerToken) {
      document.title = prevDocTitle;
      document.documentElement.removeAttribute('data-sedge-printing');
      window.focus();
    }
  };

  try {
    if (!img.complete) {
      await new Promise<void>((resolve) => {
        img.onload = () => resolve();
        img.onerror = () => resolve();
      });
    }
    if (token !== activePrintLayerToken) {
      cleanup();
      return { cleanup: () => {} };
    }
    return { cleanup };
  } catch (err) {
    cleanup();
    throw err;
  }
}
