import React, { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import { createPortal } from 'react-dom';
import { t as i18nT, useTranslation } from '@sedge/i18n';
import { Node, mergeAttributes } from '@tiptap/core';
import { NodeViewWrapper, ReactNodeViewRenderer, type NodeViewProps } from '@tiptap/react';
import {
  AppWindow,
  Check,
  Code2,
  Copy,
  CreditCard,
  Eye,
  Maximize2,
  MousePointerClick,
  RotateCw,
  Trash2,
  Upload,
  X,
} from 'lucide-react';
import { extractAssetSubPathFromRef } from '@sedge/core';
import { CodeFileBadgeIcon, TextViewIcon } from './media-nodes';

const MIN_HTML_HEIGHT = 160;
const MAX_HTML_HEIGHT = 960;
const DEFAULT_HTML_HEIGHT = 360;
const MIN_HTML_WIDTH_PERCENT = 35;
const MAX_HTML_WIDTH_PERCENT = 100;
const DEFAULT_HTML_WIDTH_PERCENT = 100;
export const MAX_HTML_PREVIEW_FILE_BYTES = 10 * 1024 * 1024; // 10MB
const MAX_SOURCE_DISPLAY_CHARS = 200_000; // 源码视图最多直接渲染 200KB，避免超大文件卡顿 DOM

export interface HtmlPreviewNodeOptions {
  resolveAssetUrl?: (assetSubPath: string) => Promise<string | null>;
  onUploadHtmlFile?: (
    file: File
  ) => Promise<{ assetPath: string; title: string; sizeBytes: number } | null>;
}

function clampHeight(val: unknown): number {
  const n = typeof val === 'number' ? val : Number(val);
  if (!Number.isFinite(n)) return DEFAULT_HTML_HEIGHT;
  return Math.min(MAX_HTML_HEIGHT, Math.max(MIN_HTML_HEIGHT, Math.round(n)));
}

function clampWidthPercent(val: unknown): number {
  const n = typeof val === 'number' ? val : Number(val);
  if (!Number.isFinite(n)) return DEFAULT_HTML_WIDTH_PERCENT;
  return Math.min(MAX_HTML_WIDTH_PERCENT, Math.max(MIN_HTML_WIDTH_PERCENT, Math.round(n)));
}

function formatBytesReadable(bytes: number): string {
  if (!Number.isFinite(bytes) || bytes <= 0) return '';
  if (bytes < 1024) return `${bytes} B`;
  if (bytes < 1024 * 1024) return `${(bytes / 1024).toFixed(1)} KB`;
  return `${(bytes / (1024 * 1024)).toFixed(2)} MB`;
}

/**
 * 将 `resolveAssetUrl` 返回的 data URL（或 blob/http URL）高效解码为 UTF-8 文本。
 */
async function decodeAssetUrlToText(url: string): Promise<string> {
  if (url.startsWith('data:')) {
    const commaIdx = url.indexOf(',');
    if (commaIdx !== -1) {
      const header = url.slice(0, commaIdx);
      const payload = url.slice(commaIdx + 1);
      if (/;base64/i.test(header)) {
        const binary = window.atob(payload);
        const bytes = new Uint8Array(binary.length);
        for (let i = 0; i < binary.length; i += 1) {
          bytes[i] = binary.charCodeAt(i);
        }
        return new TextDecoder('utf-8').decode(bytes);
      }
      return decodeURIComponent(payload);
    }
  }
  const res = await fetch(url);
  if (!res.ok) throw new Error(`HTTP ${res.status}`);
  return res.text();
}

/**
 * 为纯 HTML 片段补齐基础文档外壳，确保在沙箱 iframe 内拥有正常默认字体与边距。
 * 若用户上传的是完整 HTML 文档（含 `<html` / `<!doctype` / `<body`），则原样保留。
 */
function buildSandboxSrcDoc(rawHtml: string): string {
  const trimmed = rawHtml.trim();
  if (!trimmed) return '';
  if (/<!doctype\s+html|<html[\s>]|<body[\s>]/i.test(trimmed)) {
    return trimmed;
  }
  return `<!DOCTYPE html>
<html lang="zh-CN">
<head>
<meta charset="UTF-8" />
<meta name="viewport" content="width=device-width, initial-scale=1.0" />
<style>
  html, body {
    margin: 0;
    padding: 16px;
    font-family: -apple-system, BlinkMacSystemFont, "Segoe UI", "PingFang SC", "Microsoft YaHei", sans-serif;
    color: #181a1f;
    background: #ffffff;
    box-sizing: border-box;
  }
  *, *::before, *::after { box-sizing: inherit; }
</style>
</head>
<body>
${trimmed}
</body>
</html>`;
}

const HtmlPreviewNodeView: React.FC<NodeViewProps> = ({
  node,
  editor,
  extension,
  selected,
  updateAttributes,
  deleteNode,
}) => {
  const { t } = useTranslation('document');
  const assetPath = typeof node.attrs.assetPath === 'string' ? node.attrs.assetPath : '';
  const inlineHtml = typeof node.attrs.html === 'string' ? node.attrs.html : '';
  const title = typeof node.attrs.title === 'string' ? node.attrs.title : '';
  const sizeBytes = typeof node.attrs.sizeBytes === 'number' ? node.attrs.sizeBytes : 0;
  const savedHeight = clampHeight(node.attrs.height);
  const savedWidthPercent = clampWidthPercent(node.attrs.widthPercent);
  const viewMode: 'preview' | 'code' | 'card' | 'text' =
    node.attrs.viewMode === 'code' ||
    node.attrs.viewMode === 'card' ||
    node.attrs.viewMode === 'text'
      ? node.attrs.viewMode
      : 'preview';
  const setViewMode = useCallback(
    (nextMode: 'preview' | 'code' | 'card' | 'text') => {
      updateAttributes({ viewMode: nextMode });
    },
    [updateAttributes]
  );

  const options = extension.options as HtmlPreviewNodeOptions;

  const [hovered, setHovered] = useState(false);
  const [active, setActive] = useState(false);
  const [interactive, setInteractive] = useState(false);
  const [fullscreen, setFullscreen] = useState(false);
  const [reloadNonce, setReloadNonce] = useState(0);
  const [copied, setCopied] = useState(false);
  const [inViewport, setInViewport] = useState(true);
  const [resizingHeight, setResizingHeight] = useState<number | null>(null);
  const [resizingWidthPercent, setResizingWidthPercent] = useState<number | null>(null);
  const [fileDragOver, setFileDragOver] = useState(false);
  const [fileError, setFileError] = useState<string | null>(null);
  const [uploadingFile, setUploadingFile] = useState(false);

  const [resolvedAssetHtml, setResolvedAssetHtml] = useState<string | null>(null);
  const [loadingAsset, setLoadingAsset] = useState(false);
  const [loadFailed, setLoadFailed] = useState(false);

  const wrapperRef = useRef<HTMLDivElement | null>(null);
  const rootRef = useRef<HTMLDivElement | null>(null);
  const fileInputRef = useRef<HTMLInputElement | null>(null);

  // 视口懒加载：仅当块位于视口上下 300px 范围内时加载文件与挂载 iframe
  useEffect(() => {
    const el = rootRef.current;
    if (!el || typeof IntersectionObserver === 'undefined') return;
    const observer = new IntersectionObserver(
      (entries) => {
        const entry = entries[0];
        if (entry) {
          setInViewport(entry.isIntersecting);
          if (!entry.isIntersecting) {
            setInteractive(false);
          }
        }
      },
      { rootMargin: '300px 0px' }
    );
    observer.observe(el);
    return () => observer.disconnect();
  }, []);

  // 从 .assets/ 按需读取 HTML 文件内容（进入视口或切换源码/全屏时触发）
  useEffect(() => {
    if (!assetPath) {
      setResolvedAssetHtml(null);
      setLoadingAsset(false);
      setLoadFailed(false);
      return;
    }
    if (!inViewport && !fullscreen && viewMode !== 'code') return;

    let cancelled = false;
    setLoadingAsset(true);
    setLoadFailed(false);

    const subPath = extractAssetSubPathFromRef(assetPath);
    if (!subPath || !options.resolveAssetUrl) {
      setLoadingAsset(false);
      setLoadFailed(true);
      return;
    }

    void options
      .resolveAssetUrl(subPath)
      .then((url) => {
        if (!url) throw new Error('附件不存在');
        return decodeAssetUrlToText(url);
      })
      .then((text) => {
        if (!cancelled) {
          setResolvedAssetHtml(text);
          setLoadingAsset(false);
        }
      })
      .catch(() => {
        if (!cancelled) {
          setResolvedAssetHtml(null);
          setLoadingAsset(false);
          setLoadFailed(true);
        }
      });

    return () => {
      cancelled = true;
    };
  }, [assetPath, inViewport, fullscreen, viewMode, reloadNonce, options.resolveAssetUrl]);

  // 点击卡片外部或按 Esc 退出互动与激活态
  useEffect(() => {
    if (!interactive && !active) return;
    const onDocDown = (e: MouseEvent) => {
      if (rootRef.current && !rootRef.current.contains(e.target as globalThis.Node)) {
        setInteractive(false);
        setActive(false);
      }
    };
    const onKey = (e: KeyboardEvent) => {
      if (e.key === 'Escape') {
        setInteractive(false);
        setActive(false);
      }
    };
    document.addEventListener('mousedown', onDocDown, true);
    window.addEventListener('keydown', onKey);
    return () => {
      document.removeEventListener('mousedown', onDocDown, true);
      window.removeEventListener('keydown', onKey);
    };
  }, [interactive, active]);

  // 全屏模态框 Esc 关闭
  useEffect(() => {
    if (!fullscreen) return;
    const onKey = (e: KeyboardEvent) => {
      if (e.key === 'Escape') {
        e.preventDefault();
        setFullscreen(false);
      }
    };
    window.addEventListener('keydown', onKey);
    return () => window.removeEventListener('keydown', onKey);
  }, [fullscreen]);

    const loadHtmlFile = useCallback(
    async (file: File) => {
      if (!editor.isEditable) return;
      if (!/\.html?$/i.test(file.name) && file.type !== 'text/html') {
        setFileError(t('htmlPreview.errors.invalidType'));
        return;
      }
      if (file.size <= 0) {
        setFileError(t('htmlPreview.errors.emptyFile'));
        return;
      }
      if (file.size > MAX_HTML_PREVIEW_FILE_BYTES) {
        setFileError(t('htmlPreview.errors.tooLarge'));
        return;
      }
      setUploadingFile(true);
      setFileError(null);
      try {
        if (options.onUploadHtmlFile) {
          const uploaded = await options.onUploadHtmlFile(file);
          if (!uploaded) {
            setFileError(t('htmlPreview.errors.saveFailed'));
            return;
          }
          // 优先落盘 .assets/，文档仅存轻量的相对路径 assetPath，清空内嵌 html
          const previewText = await file.text();
          setResolvedAssetHtml(previewText);
          setLoadFailed(false);
          updateAttributes({
            assetPath: uploaded.assetPath,
            html: '',
            title: uploaded.title || file.name || t('htmlPreview.defaultTitle'),
            sizeBytes: uploaded.sizeBytes,
          });
        } else {
          // 兜底：无附件回调时回退为内嵌存储
          const text = await file.text();
          updateAttributes({
            assetPath: '',
            html: text,
            title: file.name || t('htmlPreview.defaultTitle'),
            sizeBytes: file.size,
          });
        }
        setViewMode('preview');
        setInteractive(false);
        setReloadNonce((n) => n + 1);
      } catch {
        setFileError(t('htmlPreview.errors.readOrSaveFailed'));
      } finally {
        setUploadingFile(false);
      }
    },
    [editor.isEditable, options, updateAttributes, setViewMode, t]
  );

  const handleImportHtmlFile = async (e: React.ChangeEvent<HTMLInputElement>) => {
    const file = e.target.files?.[0];
    e.target.value = '';
    if (!file) return;
    await loadHtmlFile(file);
  };

  const handleDragOver = (e: React.DragEvent<HTMLDivElement>) => {
    if (!editor.isEditable) return;
    if (!e.dataTransfer.types.includes('Files')) return;
    e.preventDefault();
    e.stopPropagation();
    e.dataTransfer.dropEffect = 'copy';
    if (!fileDragOver) setFileDragOver(true);
  };

  const handleDragLeave = (e: React.DragEvent<HTMLDivElement>) => {
    if (rootRef.current && rootRef.current.contains(e.relatedTarget as globalThis.Node)) {
      return;
    }
    setFileDragOver(false);
  };

  const handleDrop = (e: React.DragEvent<HTMLDivElement>) => {
    if (!editor.isEditable) return;
    const files = Array.from(e.dataTransfer.files ?? []);
    if (files.length === 0) return;
    e.preventDefault();
    e.stopPropagation();
    setFileDragOver(false);
    const htmlFile =
      files.find((f) => /\.html?$/i.test(f.name) || f.type === 'text/html') ?? files[0]!;
    void loadHtmlFile(htmlFile);
  };

  const effectiveHtml = assetPath ? (resolvedAssetHtml ?? '') : inlineHtml;
  const hasSourceRef = Boolean(assetPath || inlineHtml.trim());

  const handleCopySource = () => {
    if (!effectiveHtml) return;
    void navigator.clipboard?.writeText(effectiveHtml).then(() => {
      setCopied(true);
      window.setTimeout(() => setCopied(false), 1600);
    });
  };

  const startResizeHeight = (e: React.PointerEvent<HTMLDivElement>) => {
    if (!editor.isEditable || e.button !== 0) return;
    e.preventDefault();
    e.stopPropagation();
    const startY = e.clientY;
    const startH = savedHeight;
    let latestH = startH;
    setResizingHeight(startH);
    document.body.style.cursor = 'ns-resize';
    document.body.style.userSelect = 'none';

    const onMove = (ev: PointerEvent) => {
      latestH = clampHeight(startH + (ev.clientY - startY));
      setResizingHeight(latestH);
    };
    const onUp = () => {
      window.removeEventListener('pointermove', onMove);
      window.removeEventListener('pointerup', onUp);
      window.removeEventListener('pointercancel', onUp);
      document.body.style.cursor = '';
      document.body.style.userSelect = '';
      setResizingHeight(null);
      if (latestH !== savedHeight) {
        updateAttributes({ height: latestH });
      }
    };
    window.addEventListener('pointermove', onMove);
    window.addEventListener('pointerup', onUp);
    window.addEventListener('pointercancel', onUp);
  };

  const startResizeWidth = (side: 'left' | 'right', e: React.PointerEvent<HTMLDivElement>) => {
    if (!editor.isEditable || e.button !== 0) return;
    e.preventDefault();
    e.stopPropagation();
    const containerWidth = wrapperRef.current?.getBoundingClientRect().width ?? 0;
    if (containerWidth <= 0) return;

    const startX = e.clientX;
    const startW = savedWidthPercent;
    let latestW = startW;
    setResizingWidthPercent(startW);
    document.body.style.cursor = 'ew-resize';
    document.body.style.userSelect = 'none';

    const onMove = (ev: PointerEvent) => {
      const dx = ev.clientX - startX;
      // 卡片居中显示，单侧拖动时对称增减宽度（乘以 2 让边缘紧跟光标）
      const signedDelta = side === 'right' ? dx : -dx;
      const deltaPct = ((signedDelta * 2) / containerWidth) * 100;
      latestW = clampWidthPercent(startW + deltaPct);
      setResizingWidthPercent(latestW);
    };
    const onUp = () => {
      window.removeEventListener('pointermove', onMove);
      window.removeEventListener('pointerup', onUp);
      window.removeEventListener('pointercancel', onUp);
      document.body.style.cursor = '';
      document.body.style.userSelect = '';
      setResizingWidthPercent(null);
      if (latestW !== savedWidthPercent) {
        updateAttributes({ widthPercent: latestW });
      }
    };
    window.addEventListener('pointermove', onMove);
    window.addEventListener('pointerup', onUp);
    window.addEventListener('pointercancel', onUp);
  };

  const srcDoc = useMemo(() => buildSandboxSrcDoc(effectiveHtml), [effectiveHtml]);
  const displayHeight = resizingHeight ?? savedHeight;
  const displayWidthPercent = resizingWidthPercent ?? savedWidthPercent;
  const isResizing = resizingHeight !== null || resizingWidthPercent !== null;
  const isSourceTruncated = effectiveHtml.length > MAX_SOURCE_DISPLAY_CHARS;
  const displayedSource = isSourceTruncated
    ? effectiveHtml.slice(0, MAX_SOURCE_DISPLAY_CHARS)
    : effectiveHtml;

  const showFloatingToolbar = hasSourceRef && (hovered || active || selected || interactive);

  return (
    <NodeViewWrapper
      as="div"
      data-html-preview-block="true"
      className="my-3 font-[family-name:var(--font-ui)]"
    >
      <div ref={wrapperRef} className="w-full">
        <div
          ref={rootRef}
          onMouseEnter={() => setHovered(true)}
          onMouseLeave={() => setHovered(false)}
          onClick={() => setActive(true)}
          onDragOver={handleDragOver}
          onDragLeave={handleDragLeave}
          onDrop={handleDrop}
          style={
            hasSourceRef && viewMode !== 'card' && viewMode !== 'text'
              ? { width: `${displayWidthPercent}%` }
              : undefined
          }
          className={`group relative ${
            viewMode === 'card' || viewMode === 'text' ? 'inline-flex max-w-full' : 'mx-auto'
          }`}
        >
          <input
            ref={fileInputRef}
            type="file"
            accept=".html,.htm,text/html"
            className="hidden"
            onChange={(e) => void handleImportHtmlFile(e)}
          />

          {/* 顶部悬浮操作工具条（与图片/附件块风格完全统一：浮于卡片正上方，悬停/选中/互动时稳定显示） */}
          {hasSourceRef && (
            <div
              data-no-block-drag="true"
              data-drag-ghost-omit="true"
              onMouseDown={(e) => e.stopPropagation()}
              className={`absolute bottom-full z-30 pb-2.5 transition-opacity ${
                viewMode === 'text' ? 'left-0' : 'left-1/2 -translate-x-1/2'
              } ${
                showFloatingToolbar
                  ? 'opacity-100 pointer-events-auto'
                  : 'opacity-0 pointer-events-none'
              }`}
            >
              <div className="flex items-center gap-1 whitespace-nowrap rounded-xl border border-[var(--border-default)] bg-[var(--bg-elevated)] px-2 py-1.5 text-[12.5px] text-[var(--fg-primary)] shadow-[var(--shadow-lg)]">
                {interactive && (
                  <>
                    <button
                      type="button"
                      onClick={() => setInteractive(false)}
                      className="flex h-8 items-center gap-1 rounded-lg bg-[var(--accent)] px-2.5 text-[12px] font-medium text-[var(--accent-fg)] transition-opacity hover:opacity-90 cursor-pointer"
                    >
                      <span>{t('htmlPreview.exitInteractive')}</span>
                    </button>
                    <span className="mx-1 h-5 w-px bg-[var(--border-subtle)]" />
                  </>
                )}

                <button
                  type="button"
                  title={t('htmlPreview.viewPreview')}
                  aria-label={t('htmlPreview.viewPreview')}
                  onClick={() => {
                    setViewMode('preview');
                    setInteractive(false);
                  }}
                  className={`flex h-8 w-8 items-center justify-center rounded-lg transition-colors cursor-pointer ${
                    viewMode === 'preview'
                      ? 'bg-[var(--bg-hover)] text-[var(--fg-primary)]'
                      : 'text-[var(--sidebar-icon)] hover:bg-[var(--bg-hover)]'
                  }`}
                >
                  <AppWindow className="h-[18px] w-[18px]" />
                </button>

                <button
                  type="button"
                  title={t('htmlPreview.viewCode')}
                  aria-label={t('htmlPreview.viewCode')}
                  onClick={() => {
                    setViewMode('code');
                    setInteractive(false);
                  }}
                  className={`flex h-8 w-8 items-center justify-center rounded-lg transition-colors cursor-pointer ${
                    viewMode === 'code'
                      ? 'bg-[var(--bg-hover)] text-[var(--fg-primary)]'
                      : 'text-[var(--sidebar-icon)] hover:bg-[var(--bg-hover)]'
                  }`}
                >
                  <Code2 className="h-[18px] w-[18px]" />
                </button>

                <button
                  type="button"
                  title={t('htmlPreview.viewCard')}
                  aria-label={t('htmlPreview.viewCard')}
                  onClick={() => {
                    setViewMode('card');
                    setInteractive(false);
                  }}
                  className={`flex h-8 w-8 items-center justify-center rounded-lg transition-colors cursor-pointer ${
                    viewMode === 'card'
                      ? 'bg-[var(--bg-hover)] text-[var(--fg-primary)]'
                      : 'text-[var(--sidebar-icon)] hover:bg-[var(--bg-hover)]'
                  }`}
                >
                  <CreditCard className="h-[18px] w-[18px]" />
                </button>

                <button
                  type="button"
                  title={t('htmlPreview.viewText')}
                  aria-label={t('htmlPreview.viewText')}
                  onClick={() => {
                    setViewMode('text');
                    setInteractive(false);
                  }}
                  className={`flex h-8 w-8 items-center justify-center rounded-lg transition-colors cursor-pointer ${
                    viewMode === 'text'
                      ? 'bg-[var(--bg-hover)] text-[var(--fg-primary)]'
                      : 'text-[var(--sidebar-icon)] hover:bg-[var(--bg-hover)]'
                  }`}
                >
                  <TextViewIcon className="h-[18px] w-[18px]" strokeWidth={1.85} />
                </button>

                <span className="mx-1 h-5 w-px bg-[var(--border-subtle)]" />

                {editor.isEditable && (
                  <button
                    type="button"
                    title={t('htmlPreview.replaceFile')}
                    aria-label={t('htmlPreview.replaceFile')}
                    onClick={() => fileInputRef.current?.click()}
                    className="flex h-8 w-8 items-center justify-center rounded-lg text-[var(--fg-secondary)] transition-colors hover:bg-[var(--bg-hover)] hover:text-[var(--fg-primary)] cursor-pointer"
                  >
                    <Upload className="h-[17px] w-[17px]" />
                  </button>
                )}

                {viewMode === 'preview' && (
                  <button
                    type="button"
                    title={t('htmlPreview.reloadPreview')}
                    aria-label={t('htmlPreview.reloadPreview')}
                    onClick={() => setReloadNonce((n) => n + 1)}
                    className="flex h-8 w-8 items-center justify-center rounded-lg text-[var(--fg-secondary)] transition-colors hover:bg-[var(--bg-hover)] hover:text-[var(--fg-primary)] cursor-pointer"
                  >
                    <RotateCw className="h-[17px] w-[17px]" />
                  </button>
                )}

                <button
                  type="button"
                  title={copied ? t('htmlPreview.copiedSource') : t('htmlPreview.copySource')}
                  aria-label={t('htmlPreview.copySource')}
                  onClick={handleCopySource}
                  className="flex h-8 w-8 items-center justify-center rounded-lg text-[var(--fg-secondary)] transition-colors hover:bg-[var(--bg-hover)] hover:text-[var(--fg-primary)] cursor-pointer"
                >
                  {copied ? (
                    <Check className="h-[17px] w-[17px] text-emerald-500" />
                  ) : (
                    <Copy className="h-[17px] w-[17px]" />
                  )}
                </button>

                <button
                  type="button"
                  title={t('htmlPreview.fullscreenPreview')}
                  aria-label={t('htmlPreview.fullscreenPreview')}
                  onClick={() => {
                    setInteractive(false);
                    setFullscreen(true);
                  }}
                  className="flex h-8 w-8 items-center justify-center rounded-lg text-[var(--fg-secondary)] transition-colors hover:bg-[var(--bg-hover)] hover:text-[var(--fg-primary)] cursor-pointer"
                >
                  <Maximize2 className="h-[17px] w-[17px]" />
                </button>

                {editor.isEditable && (
                  <button
                    type="button"
                    title={t('htmlPreview.deleteBlock')}
                    aria-label={t('htmlPreview.deleteBlock')}
                    onClick={() => deleteNode()}
                    className="flex h-8 w-8 items-center justify-center rounded-lg text-[var(--fg-secondary)] transition-colors hover:bg-red-500/10 hover:text-red-500 cursor-pointer"
                  >
                    <Trash2 className="h-[17px] w-[17px]" />
                  </button>
                )}
              </div>
            </div>
          )}

          {/* 文本视图与卡片视图直接复用文件附件同款样式（无多余外层大卡片），预览/源码视图使用圆角容器 */}
          {hasSourceRef && viewMode === 'text' ? (
            <div
              onDoubleClick={(e) => {
                e.stopPropagation();
                setViewMode('preview');
              }}
              title={`${title || t('htmlPreview.defaultTitle')}${sizeBytes > 0 ? ` (${formatBytesReadable(sizeBytes)})` : ''} · ${t('htmlPreview.doubleClickToPreview')}`}
              className={`inline-flex max-w-full cursor-pointer items-center gap-2 rounded-md px-1.5 py-0.5 transition-colors hover:bg-[var(--bg-hover)] ${
                selected || active ? 'ring-[1.5px] ring-[#2563eb]' : ''
              }`}
            >
              <CodeFileBadgeIcon className="h-4 w-3.5 shrink-0" />
              <span className="truncate text-[14px] font-normal text-[#3b6ff5] hover:underline dark:text-[#60a5fa]">
                {title || t('htmlPreview.defaultTitle')}
              </span>
            </div>
          ) : hasSourceRef && viewMode === 'card' ? (
            /* 卡片视图：与 SedgeFileNodeView 文件卡片样式 100% 统一 */
            <div
              onDoubleClick={(e) => {
                e.stopPropagation();
                setViewMode('preview');
              }}
              className={`flex w-fit min-w-[260px] max-w-[min(420px,100%)] items-center justify-between gap-4 rounded-xl border border-[var(--border-default)] bg-[var(--bg-surface)] px-3.5 py-2.5 transition-all hover:border-[var(--border-strong)] ${
                selected || active ? 'ring-[1.5px] ring-[#2563eb]' : ''
              }`}
            >
              <div className="flex min-w-0 items-center gap-3">
                <CodeFileBadgeIcon className="h-9 w-8 shrink-0" />
                <div className="min-w-0">
                  <div
                    className="truncate text-[13.5px] font-medium leading-snug text-[var(--fg-primary)]"
                    title={title || t('htmlPreview.defaultPageTitle')}
                  >
                    {title || t('htmlPreview.defaultPageTitle')}
                  </div>
                  <div className="mt-0.5 flex items-center gap-2 text-[12px] leading-none text-[var(--fg-muted)]">
                    {loadFailed ? (
                      <span className="text-[var(--danger)]">{t('htmlPreview.fileNotFound')}</span>
                    ) : (
                      sizeBytes > 0 && <span>{formatBytesReadable(sizeBytes)}</span>
                    )}
                  </div>
                </div>
              </div>

              <button
                type="button"
                data-no-block-drag="true"
                title={t('htmlPreview.expandPreview')}
                aria-label={t('htmlPreview.expandPreview')}
                onClick={(e) => {
                  e.stopPropagation();
                  setViewMode('preview');
                }}
                className="flex h-8 w-8 shrink-0 items-center justify-center rounded-lg text-[var(--sidebar-icon)] transition-colors hover:bg-[var(--bg-hover)] cursor-pointer"
              >
                <Eye className="h-4 w-4" />
              </button>
            </div>
          ) : (
          <div
            className={`relative w-full overflow-hidden rounded-2xl border bg-[var(--bg-surface)] transition-all ${
              fileDragOver
                ? 'border-[var(--accent)] ring-2 ring-[var(--accent)]/25'
                : interactive
                  ? 'border-[var(--accent)] ring-2 ring-[var(--accent)]/20'
                  : selected || active
                    ? 'border-[var(--accent)] ring-1 ring-[var(--accent)]/20'
                    : 'border-[var(--border-default)] hover:border-[var(--border-strong)]'
            }`}
          >
            {/* 空状态：直接上传或拖入 HTML 文件 */}
            {!hasSourceRef ? (
              <div
                onClick={() => {
                  if (editor.isEditable && !uploadingFile) fileInputRef.current?.click();
                }}
                className={`relative flex flex-col items-center justify-center gap-2.5 px-6 py-10 text-center transition-colors ${
                  editor.isEditable ? 'cursor-pointer hover:bg-[var(--bg-hover)]/45' : ''
                } ${fileDragOver ? 'bg-[var(--accent)]/6' : ''}`}
              >
                {editor.isEditable && (
                  <button
                    type="button"
                    data-no-block-drag="true"
                    data-drag-ghost-omit="true"
                    title={t('htmlPreview.deleteBlock')}
                    aria-label={t('htmlPreview.deleteBlock')}
                    onClick={(e) => {
                      e.stopPropagation();
                      deleteNode();
                    }}
                    className="absolute right-3 top-3 flex h-7 w-7 items-center justify-center rounded-lg text-[var(--fg-muted)] opacity-0 transition-all group-hover:opacity-100 hover:bg-red-500/10 hover:text-red-500 cursor-pointer"
                  >
                    <Trash2 className="h-3.5 w-3.5" />
                  </button>
                )}

                <div className="flex h-11 w-11 items-center justify-center rounded-xl border border-[var(--border-default)] bg-[var(--bg-elevated)] text-[var(--fg-secondary)] shadow-xs">
                  <Upload className="h-5 w-5" />
                </div>

                <div className="space-y-1">
                  <div className="text-[13.5px] font-medium text-[var(--fg-primary)]">
                    {uploadingFile
                      ? t('htmlPreview.uploading')
                      : fileDragOver
                        ? t('htmlPreview.dropToImport')
                        : t('htmlPreview.clickOrDropToUpload')}
                  </div>
                  <div className="text-xs text-[var(--fg-muted)]">
                    {t('htmlPreview.uploadHint')}
                  </div>
                </div>

                {fileError && (
                  <div className="mt-1 rounded-md bg-red-500/10 px-2.5 py-1 text-xs text-red-500">
                    {fileError}
                  </div>
                )}
              </div>
            ) : viewMode === 'preview' ? (
              /* 渲染预览视图（默认） */
              <div className="relative w-full bg-white" style={{ height: `${displayHeight}px` }}>

            {loadFailed ? (
              <div className="flex h-full w-full flex-col items-center justify-center gap-2 bg-[var(--bg-surface)] text-xs text-[var(--fg-muted)]">
                <CodeFileBadgeIcon className="h-8 w-7 opacity-70" />
                <span>{t('htmlPreview.loadFailed')}</span>
                {editor.isEditable && (
                  <button
                    type="button"
                    data-no-block-drag="true"
                    onClick={() => fileInputRef.current?.click()}
                    className="mt-1 rounded-lg border border-[var(--border-default)] bg-[var(--bg-elevated)] px-3 py-1 text-xs font-medium text-[var(--fg-primary)] hover:bg-[var(--bg-hover)] cursor-pointer"
                  >
                    {t('htmlPreview.reupload')}
                  </button>
                )}
              </div>
            ) : loadingAsset || !inViewport ? (
              <div className="flex h-full w-full items-center justify-center bg-[var(--bg-surface)] text-xs text-[var(--fg-muted)]">
                {loadingAsset ? t('htmlPreview.loadingLocalFile') : t('htmlPreview.lazyLoadPlaceholder')}
              </div>
            ) : srcDoc ? (
              <iframe
                key={reloadNonce}
                title={title || t('htmlPreview.sandboxTitle')}
                srcDoc={srcDoc}
                sandbox="allow-scripts allow-forms allow-popups"
                className="block h-full w-full border-0 bg-white"
              />
            ) : (
              <div className="flex h-full w-full items-center justify-center bg-[var(--bg-surface)] text-xs text-[var(--fg-muted)]">
                {t('htmlPreview.emptyContent')}
              </div>
            )}

            {/* 拖入新 HTML 文件时的覆盖提示 */}
            {fileDragOver && (
              <div className="pointer-events-none absolute inset-0 z-20 flex items-center justify-center bg-black/45 text-sm font-medium text-white backdrop-blur-[2px]">
                {t('htmlPreview.dropToReplace')}
              </div>
            )}

            {/* 非互动模式或拖拽调尺寸时的透明遮罩：防 iframe 吞事件，悬停居中显示「互动」按钮 */}
            {srcDoc && !loadFailed && !loadingAsset && (!interactive || isResizing) && !fileDragOver && (
              <div
                className={`absolute inset-0 z-10 flex items-center justify-center transition-colors ${
                  resizingHeight !== null
                    ? 'cursor-ns-resize bg-transparent'
                    : resizingWidthPercent !== null
                      ? 'cursor-ew-resize bg-transparent'
                      : 'cursor-grab active:cursor-grabbing bg-transparent'
                }`}
              >
                {!isResizing && (
                  <button
                    type="button"
                    data-no-block-drag="true"
                    data-drag-ghost-omit="true"
                    onMouseDown={(e) => e.stopPropagation()}
                    onClick={(e) => {
                      e.stopPropagation();
                      setInteractive(true);
                    }}
                    className="flex items-center gap-1.5 rounded-full bg-black/78 px-4 py-2 text-[13px] font-medium text-white shadow-lg backdrop-blur-sm opacity-0 transition-all duration-150 group-hover:opacity-100 hover:bg-black/88 hover:scale-[1.03] cursor-pointer"
                  >
                    <MousePointerClick className="h-4 w-4" />
                    <span>{t('htmlPreview.interactive')}</span>
                  </button>
                )}
              </div>
            )}

            {/* 拖拽宽高实时尺寸提示 */}
            {isResizing && (
              <div className="pointer-events-none absolute right-3 bottom-4 z-20 rounded-md bg-black/70 px-2 py-0.5 text-[11px] font-medium tabular-nums text-white">
                {displayWidthPercent}% × {displayHeight}px
              </div>
            )}

            {/* 左右边缘拖拽宽度手柄（双击恢复 100% 全宽） */}
            {editor.isEditable && (
              <>
                <div
                  data-no-block-drag="true"
                  data-drag-ghost-omit="true"
                  onPointerDown={(e) => startResizeWidth('left', e)}
                  onDoubleClick={(e) => {
                    e.stopPropagation();
                    updateAttributes({ widthPercent: DEFAULT_HTML_WIDTH_PERCENT });
                  }}
                  title={t('htmlPreview.resizeWidthTitle')}
                  className="absolute inset-y-0 left-0 z-20 flex w-3.5 items-center justify-center cursor-ew-resize"
                >
                  <span className="h-12 w-1.5 rounded-full border border-white/40 bg-black/45 opacity-0 shadow-xs transition-all group-hover:opacity-100 hover:h-16 hover:bg-black/65" />
                </div>
                <div
                  data-no-block-drag="true"
                  data-drag-ghost-omit="true"
                  onPointerDown={(e) => startResizeWidth('right', e)}
                  onDoubleClick={(e) => {
                    e.stopPropagation();
                    updateAttributes({ widthPercent: DEFAULT_HTML_WIDTH_PERCENT });
                  }}
                  title={t('htmlPreview.resizeWidthTitle')}
                  className="absolute inset-y-0 right-0 z-20 flex w-3.5 items-center justify-center cursor-ew-resize"
                >
                  <span className="h-12 w-1.5 rounded-full border border-white/40 bg-black/45 opacity-0 shadow-xs transition-all group-hover:opacity-100 hover:h-16 hover:bg-black/65" />
                </div>
              </>
            )}

            {/* 底部居中拖拽高度手柄 */}
            {editor.isEditable && (
              <div
                data-no-block-drag="true"
                data-drag-ghost-omit="true"
                onPointerDown={startResizeHeight}
                title={t('htmlPreview.resizeHeightTitle')}
                className="absolute inset-x-0 bottom-0 z-20 flex h-4 items-center justify-center cursor-ns-resize"
              >
                <span className="h-1.5 w-12 rounded-full border border-white/40 bg-black/45 shadow-xs transition-all group-hover:w-16 group-hover:bg-black/65" />
              </div>
            )}
          </div>
        ) : (
          /* 源码查看视图（只读） */
          <div data-no-block-drag="true" className="flex flex-col bg-[var(--bg-surface)]">
            <div className="flex items-center justify-between gap-2 border-b border-[var(--border-subtle)] bg-[var(--bg-elevated)]/70 px-3.5 py-2">
              <div className="flex min-w-0 items-center gap-2 text-xs font-medium text-[var(--fg-secondary)]">
                <CodeFileBadgeIcon className="h-4 w-3.5 shrink-0" />
                <span className="truncate">{title || t('htmlPreview.defaultSourceTitle')}</span>
              </div>

              <div className="flex shrink-0 items-center gap-1">
                {editor.isEditable && (
                  <button
                    type="button"
                    onClick={() => fileInputRef.current?.click()}
                    className="flex h-7 items-center gap-1 whitespace-nowrap rounded-lg px-2 text-xs text-[var(--fg-secondary)] transition-colors hover:bg-[var(--bg-hover)] hover:text-[var(--fg-primary)] cursor-pointer"
                  >
                    <Upload className="h-3.5 w-3.5 shrink-0" />
                    <span>{t('htmlPreview.replaceFileShort')}</span>
                  </button>
                )}

                <button
                  type="button"
                  title={copied ? t('htmlPreview.copiedSource') : t('htmlPreview.copyFullSource')}
                  onClick={handleCopySource}
                  className="flex h-7 w-7 items-center justify-center rounded-lg text-[var(--fg-secondary)] transition-colors hover:bg-[var(--bg-hover)] hover:text-[var(--fg-primary)] cursor-pointer"
                >
                  {copied ? <Check className="h-3.5 w-3.5 text-emerald-500" /> : <Copy className="h-3.5 w-3.5" />}
                </button>

                <button
                  type="button"
                  onClick={() => {
                    setViewMode('preview');
                    setInteractive(false);
                  }}
                  className="flex h-7 items-center gap-1.5 whitespace-nowrap rounded-lg bg-[var(--accent)] px-2.5 text-xs font-medium text-[var(--accent-fg)] transition-opacity hover:opacity-90 cursor-pointer"
                >
                  <Eye className="h-3.5 w-3.5 shrink-0" />
                  <span>{t('htmlPreview.preview')}</span>
                </button>

                {editor.isEditable && (
                  <button
                    type="button"
                    title={t('htmlPreview.deleteBlock')}
                    aria-label={t('htmlPreview.deleteBlock')}
                    onClick={() => deleteNode()}
                    className="flex h-7 w-7 items-center justify-center rounded-lg text-[var(--fg-secondary)] transition-colors hover:bg-red-500/10 hover:text-red-500 cursor-pointer"
                  >
                    <Trash2 className="h-3.5 w-3.5" />
                  </button>
                )}
              </div>
            </div>

            {loadingAsset ? (
              <div className="flex h-40 items-center justify-center text-xs text-[var(--fg-muted)]">
                {t('htmlPreview.loadingSource')}
              </div>
            ) : (
              <>
                <pre
                  style={{ maxHeight: `${Math.min(520, Math.max(220, displayHeight))}px` }}
                  className="m-0 overflow-auto p-3.5 font-[family-name:var(--font-mono)] text-[12.5px] leading-relaxed text-[var(--fg-primary)] select-text"
                >
                  <code>{displayedSource}</code>
                </pre>
                {isSourceTruncated && (
                  <div className="border-t border-[var(--border-subtle)] bg-[var(--bg-elevated)]/60 px-3.5 py-1.5 text-[11.5px] text-[var(--fg-muted)]">
                    {t('htmlPreview.sourceTruncatedNotice')}
                  </div>
                )}
              </>
            )}
          </div>
        )}
        </div>
          )}
      </div>
      </div>

      {/* 全屏沙箱互动模态框 */}
      {fullscreen &&
        typeof document !== 'undefined' &&
        createPortal(
          <div
            data-no-block-drag="true"
            className="fixed inset-0 z-[140] flex items-center justify-center bg-black/50 p-4 backdrop-blur-xs font-[family-name:var(--font-ui)]"
            onMouseDown={(e) => {
              if (e.target === e.currentTarget) setFullscreen(false);
            }}
          >
            <div className="flex h-[88vh] w-[92vw] max-w-6xl flex-col overflow-hidden rounded-2xl border border-[var(--border-default)] bg-[var(--bg-elevated)] shadow-2xl">
              <div className="flex items-center justify-between border-b border-[var(--border-subtle)] px-4 py-2.5">
                <div className="flex min-w-0 items-center gap-2 text-sm font-medium text-[var(--fg-primary)]">
                  <CodeFileBadgeIcon className="h-4 w-3.5 shrink-0" />
                  <span className="truncate">{title || t('htmlPreview.sandboxTitle')}</span>
                </div>
                <div className="flex shrink-0 items-center gap-1.5">
                  <button
                    type="button"
                    title={t('htmlPreview.reload')}
                    onClick={() => setReloadNonce((n) => n + 1)}
                    className="flex h-7 w-7 items-center justify-center rounded-lg text-[var(--fg-secondary)] hover:bg-[var(--bg-hover)] hover:text-[var(--fg-primary)] cursor-pointer"
                  >
                    <RotateCw className="h-3.5 w-3.5" />
                  </button>
                  <button
                    type="button"
                    aria-label={t('htmlPreview.exitFullscreen')}
                    onClick={() => setFullscreen(false)}
                    className="flex h-7 w-7 items-center justify-center rounded-lg text-[var(--fg-muted)] hover:bg-[var(--bg-hover)] hover:text-[var(--fg-primary)] cursor-pointer"
                  >
                    <X className="h-4 w-4" />
                  </button>
                </div>
              </div>
              <div className="flex-1 bg-white">
                {srcDoc && (
                  <iframe
                    key={`fs-${reloadNonce}`}
                    title={title || t('htmlPreview.fullscreenSandboxTitle')}
                    srcDoc={srcDoc}
                    sandbox="allow-scripts allow-forms allow-popups"
                    className="block h-full w-full border-0 bg-white"
                  />
                )}
              </div>
            </div>
          </div>,
          document.body
        )}
    </NodeViewWrapper>
  );
};

export const HtmlPreviewNode = Node.create<HtmlPreviewNodeOptions>({
  name: 'htmlPreviewBlock',
  group: 'block',
  atom: true,
  selectable: true,
  draggable: false,

  addOptions() {
    return {
      resolveAssetUrl: undefined,
      onUploadHtmlFile: undefined,
    };
  },

  addAttributes() {
    return {
      assetPath: {
        default: '',
        parseHTML: (el) => el.getAttribute('data-asset-path') || '',
        renderHTML: (attrs) => (attrs.assetPath ? { 'data-asset-path': String(attrs.assetPath) } : {}),
      },
      html: {
        default: '',
        parseHTML: (el) => el.getAttribute('data-html') || '',
        renderHTML: (attrs) => (attrs.html ? { 'data-html': String(attrs.html) } : {}),
      },
      title: {
        default: '',
        parseHTML: (el) => el.getAttribute('data-title') || '',
        renderHTML: (attrs) => (attrs.title ? { 'data-title': String(attrs.title) } : {}),
      },
      sizeBytes: {
        default: 0,
        parseHTML: (el) => {
          const n = Number(el.getAttribute('data-size-bytes') ?? '0');
          return Number.isFinite(n) && n >= 0 ? n : 0;
        },
        renderHTML: (attrs) => (attrs.sizeBytes ? { 'data-size-bytes': String(attrs.sizeBytes) } : {}),
      },
      height: {
        default: DEFAULT_HTML_HEIGHT,
        parseHTML: (el) => clampHeight(el.getAttribute('data-height')),
        renderHTML: (attrs) => ({ 'data-height': String(clampHeight(attrs.height)) }),
      },
      widthPercent: {
        default: DEFAULT_HTML_WIDTH_PERCENT,
        parseHTML: (el) => clampWidthPercent(el.getAttribute('data-width-percent')),
        renderHTML: (attrs) => ({
          'data-width-percent': String(clampWidthPercent(attrs.widthPercent)),
        }),
      },
      viewMode: {
        default: 'preview',
        parseHTML: (el) => {
          const raw = el.getAttribute('data-view-mode');
          return raw === 'code' || raw === 'card' || raw === 'text' ? raw : 'preview';
        },
        renderHTML: (attrs) => ({
          'data-view-mode': String(attrs.viewMode || 'preview'),
        }),
      },
    };
  },

  parseHTML() {
    return [{ tag: 'div[data-html-preview-block]' }];
  },

  renderHTML({ HTMLAttributes }) {
    return [
      'div',
      mergeAttributes(HTMLAttributes, { 'data-html-preview-block': 'true' }),
      i18nT('document:htmlPreview.defaultTitle'),
    ];
  },

  addNodeView() {
    return ReactNodeViewRenderer(HtmlPreviewNodeView);
  },
});
