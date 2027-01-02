import { extractAssetSubPathFromRef } from '@sedge/core';
import { t } from '@sedge/i18n';

export type MarkdownAlign = 'left' | 'center' | 'right' | 'justify';
export type MarkdownImageAlign = 'left' | 'center' | 'right';
export type MarkdownCalloutKind = 'note' | 'tip' | 'important' | 'warning' | 'caution';

export function getCalloutTitle(kind: MarkdownCalloutKind): string {
  return t(`editor:callout.${kind}`);
}

export const CALLOUT_TITLES: Record<MarkdownCalloutKind, string> = {
  get note() {
    return t('editor:callout.note');
  },
  get tip() {
    return t('editor:callout.tip');
  },
  get important() {
    return t('editor:callout.important');
  },
  get warning() {
    return t('editor:callout.warning');
  },
  get caution() {
    return t('editor:callout.caution');
  },
};

export interface ParsedImageMeta {
  readonly cleanAlt: string;
  readonly widthPercent: number;
  readonly align: MarkdownImageAlign;
}

export interface ParsedAlignBlock {
  readonly tag: 'div' | 'p';
  readonly align: MarkdownAlign;
  readonly inner: string;
  readonly openTagLen: number;
  readonly closeTagLen: number;
}

export interface ParsedVideoTag {
  readonly src: string;
  readonly title: string;
  readonly width: string;
}

export interface ParsedCalloutHeader {
  readonly kind: MarkdownCalloutKind;
  readonly title: string;
  readonly customTitle: string;
}

/**
 * 解析图片 alt 中的排版元数据，例如：`架构图|60%|left`
 * 统一供 Live Preview、导出渲染与双向转换复用，避免各处解析口径不一致。
 */
export function parseImageMeta(rawAlt: string): ParsedImageMeta {
  const parts = rawAlt.split('|');
  let widthPercent = 100;
  let align: MarkdownImageAlign = 'center';
  const kept: string[] = [];
  for (const part of parts) {
    const trimmed = part.trim();
    const pctMatch = /^(\d{1,3})%$/.exec(trimmed);
    if (pctMatch) {
      widthPercent = Math.min(100, Math.max(15, Number(pctMatch[1])));
      continue;
    }
    if (trimmed === 'left' || trimmed === 'center' || trimmed === 'right') {
      align = trimmed;
      continue;
    }
    kept.push(part);
  }
  return { cleanAlt: kept.join('|'), widthPercent, align };
}

export function formatImageMarkdown(
  cleanAlt: string,
  rawSrc: string,
  widthPercent: number,
  align: MarkdownImageAlign
): string {
  const tokens: string[] = [];
  if (cleanAlt) tokens.push(cleanAlt);
  if (widthPercent !== 100 || align !== 'center') {
    tokens.push(`${widthPercent}%`);
    if (align !== 'center') tokens.push(align);
  }
  return `![${tokens.join('|')}](${rawSrc})`;
}

/**
 * 解析单行块级对齐标签：`<div align="center|left|right|justify">...</div>` 或 `<p align="...">...</p>`
 */
export function parseAlignBlock(lineText: string): ParsedAlignBlock | null {
  const match = /^<(div|p)\s+align="(left|center|right|justify)">(.*)<\/\1>$/i.exec(lineText);
  if (!match) return null;
  const tag = match[1]!.toLowerCase() as 'div' | 'p';
  const align = match[2]!.toLowerCase() as MarkdownAlign;
  const inner = match[3] ?? '';
  const openTagLen = match[0].indexOf('>') + 1;
  const closeTagLen = tag.length + 3;
  return { tag, align, inner, openTagLen, closeTagLen };
}

export function formatAlignBlock(inner: string, align: MarkdownAlign): string {
  if (align === 'left') return inner;
  return `<div align="${align}">${inner}</div>`;
}

/**
 * 解析单行 `<video ...></video>` 标签，支持属性任意顺序与单/双引号。
 */
export function parseVideoTag(lineText: string): ParsedVideoTag | null {
  const trimmed = lineText.trim();
  const match = /^<video\b([^>]*)>\s*<\/video>$/i.exec(trimmed);
  if (!match) return null;
  const attrs = match[1] ?? '';
  const readAttr = (name: string): string => {
    const re = new RegExp(`\\b${name}\\s*=\\s*(?:"([^"]*)"|'([^']*)')`, 'i');
    const m = re.exec(attrs);
    return (m?.[1] ?? m?.[2] ?? '').trim();
  };
  const src = readAttr('src');
  if (!src) return null;
  const title = readAttr('title');
  const width = readAttr('width') || '100%';
  return { src, title, width };
}

export function formatVideoTag(src: string, title?: string): string {
  const cleanTitle = (title || t('editor:syntax.defaultVideoTitle')).replace(/"/g, '');
  return `<video src="${src}" controls width="100%" title="${cleanTitle}"></video>`;
}

/**
 * 匹配文本中所有 `<video ... src="...">...</video>` 标签，供资源打包与仅文本剥离复用。
 */
export const VIDEO_TAG_GLOBAL_RE =
  /<video\b([^>]*?)\bsrc\s*=\s*(?:"([^"]+)"|'([^']+)')([^>]*)>\s*<\/video>/gi;

/**
 * 解析 Callout 头部 `> [!NOTE] 可选标题`
 */
export function parseCalloutHeader(lineText: string): ParsedCalloutHeader | null {
  const match = /^>\s*\[!(NOTE|TIP|IMPORTANT|WARNING|CAUTION)\](?:\s+(.*))?$/i.exec(lineText);
  if (!match) return null;
  const kind = match[1]!.toLowerCase() as MarkdownCalloutKind;
  const customTitle = (match[2] ?? '').trim();
  const title = customTitle || CALLOUT_TITLES[kind] || kind.toUpperCase();
  return { kind, title, customTitle };
}

/**
 * 分类 Markdown 链接目标，统一 Live Preview 与渲染输出点击行为：
 * - `asset`: 本地 `.assets/` 附件
 * - `external`: http/https/mailto 外部链接
 * - `anchor`: 页内 `#` 锚点
 * - `doc`: 工作空间内相对文档链接
 */
export type MarkdownLinkTarget =
  | { readonly kind: 'asset'; readonly assetSubPath: string; readonly rawUrl: string }
  | { readonly kind: 'external'; readonly href: string }
  | { readonly kind: 'anchor'; readonly href: string }
  | { readonly kind: 'doc'; readonly target: string };

export function classifyMarkdownLink(rawUrl: string): MarkdownLinkTarget | null {
  const trimmed = rawUrl.trim();
  if (!trimmed) return null;

  const assetSubPath = extractAssetSubPathFromRef(trimmed);
  if (assetSubPath) {
    return { kind: 'asset', assetSubPath, rawUrl: trimmed };
  }

  if (/^(?:https?:\/\/|mailto:)/i.test(trimmed)) {
    return { kind: 'external', href: trimmed };
  }

  if (trimmed.startsWith('#')) {
    return { kind: 'anchor', href: trimmed };
  }

  // 拦截危险协议（javascript:, data:, vbscript: 等）
  if (/^[a-zA-Z][a-zA-Z0-9+.-]*:/.test(trimmed)) {
    return null;
  }

  return { kind: 'doc', target: trimmed };
}

/**
 * 跨平台安全打开外部链接（Tauri 桌面端调用 `open_external_url`，Web 端回退 `window.open`）
 */
export function openMarkdownExternalUrl(url: string): void {
  const clean = url.trim();
  if (!clean || !/^(?:https?:\/\/|mailto:)/i.test(clean)) return;
  if (typeof window === 'undefined') return;
  const tauriInvoke = (
    window as unknown as {
      __TAURI_INTERNALS__?: {
        invoke?: (cmd: string, args?: Record<string, unknown>) => Promise<unknown>;
      };
    }
  ).__TAURI_INTERNALS__?.invoke;
  if (typeof tauriInvoke === 'function') {
    void tauriInvoke('open_external_url', { url: clean }).catch(() => {
      window.open(clean, '_blank', 'noopener,noreferrer');
    });
    return;
  }
  window.open(clean, '_blank', 'noopener,noreferrer');
}
