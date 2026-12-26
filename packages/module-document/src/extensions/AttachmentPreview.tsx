import React, { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import { createPortal } from 'react-dom';
import {
  Check,
  ChevronLeft,
  ChevronRight,
  Copy,
  Download,
  Loader2,
  Maximize2,
  Minimize2,
  Minus,
  Plus,
  RotateCw,
  Scan,
  WrapText,
  X,
  ZoomIn,
  ZoomOut,
} from 'lucide-react';

type PdfJsModule = typeof import('pdfjs-dist');
type PdfDocumentProxy = Awaited<ReturnType<PdfJsModule['getDocument']>['promise']>;

let pdfJsPromise: Promise<PdfJsModule> | null = null;

async function loadPdfJs(): Promise<PdfJsModule> {
  if (!pdfJsPromise) {
    pdfJsPromise = (async () => {
      const mod = await import('pdfjs-dist');
      if (!mod.GlobalWorkerOptions.workerSrc) {
        mod.GlobalWorkerOptions.workerSrc = new URL(
          'pdfjs-dist/build/pdf.worker.min.mjs',
          import.meta.url
        ).href;
      }
      return mod;
    })();
  }
  return pdfJsPromise;
}

export interface PdfAttachmentPreviewProps {
  readonly srcUrl: string | null;
  readonly missing?: boolean;
  readonly height?: number;
  readonly onOpenFullscreen?: () => void;
}

/**
 * 低能耗 PDF 预览组件（pdfjs-dist 动态懒加载 + 视口感知 Canvas 回收 + 逐页按需渲染）
 */
export const PdfAttachmentPreview: React.FC<PdfAttachmentPreviewProps> = ({
  srcUrl,
  missing = false,
  height,
  onOpenFullscreen,
}) => {
  const hostRef = useRef<HTMLDivElement | null>(null);
  const viewportRef = useRef<HTMLDivElement | null>(null);
  const canvasRef = useRef<HTMLCanvasElement | null>(null);

  const [isVisible, setIsVisible] = useState(false);
  const [loading, setLoading] = useState(false);
  const [errorMsg, setErrorMsg] = useState<string | null>(null);
  const [numPages, setNumPages] = useState(0);
  const [pageNumber, setPageNumber] = useState(1);
  const [pageInput, setPageInput] = useState('1');
  const [zoom, setZoom] = useState(1);
  const [containerWidth, setContainerWidth] = useState(0);

  const pdfDocRef = useRef<PdfDocumentProxy | null>(null);
  const loadingTaskRef = useRef<ReturnType<PdfJsModule['getDocument']> | null>(null);
  const [docVersion, setDocVersion] = useState(0);

  const releaseCurrentPdf = useCallback(() => {
    if (pdfDocRef.current) {
      void pdfDocRef.current.cleanup(false);
      pdfDocRef.current = null;
    }
    if (loadingTaskRef.current) {
      void loadingTaskRef.current.destroy();
      loadingTaskRef.current = null;
    }
  }, []);

  // 视口感知：仅在可见附近加载，滚出视口后释放 Canvas 位图内存
  useEffect(() => {
    const el = hostRef.current;
    if (!el || typeof IntersectionObserver === 'undefined') {
      setIsVisible(true);
      return;
    }
    const observer = new IntersectionObserver(
      (entries) => {
        const entry = entries[0];
        if (!entry) return;
        setIsVisible(entry.isIntersecting);
      },
      { rootMargin: '240px 0px' }
    );
    observer.observe(el);
    return () => observer.disconnect();
  }, []);

  // 监听预览区宽度变化，确保 PDF 页面自适应容器宽度
  useEffect(() => {
    const el = viewportRef.current;
    if (!el) return;
    const updateWidth = () => {
      const nextW = Math.max(0, Math.floor(el.clientWidth - 24));
      setContainerWidth((prev) => (Math.abs(prev - nextW) >= 2 ? nextW : prev));
    };
    updateWidth();
    if (typeof ResizeObserver === 'undefined') return;
    const ro = new ResizeObserver(updateWidth);
    ro.observe(el);
    return () => ro.disconnect();
  }, []);

  // 按需加载 PDF 文档并在卸载/切换源时销毁 Worker 内存
  useEffect(() => {
    if (missing || !srcUrl) {
      releaseCurrentPdf();
      setNumPages(0);
      setErrorMsg(missing ? '文件不存在' : null);
      setLoading(false);
      return;
    }
    if (!isVisible && !pdfDocRef.current) return;

    let cancelled = false;
    setLoading(true);
    setErrorMsg(null);

    let localTask: ReturnType<PdfJsModule['getDocument']> | null = null;

    void (async () => {
      try {
        const pdfjs = await loadPdfJs();
        if (cancelled) return;
        localTask = pdfjs.getDocument({
          url: srcUrl,
          useSystemFonts: true,
        });
        const doc = await localTask.promise;
        if (cancelled) {
          void doc.cleanup(false);
          void localTask.destroy();
          return;
        }
        releaseCurrentPdf();
        loadingTaskRef.current = localTask;
        pdfDocRef.current = doc;
        setNumPages(doc.numPages);
        setPageNumber((prev) => Math.min(Math.max(1, prev), doc.numPages));
        setDocVersion((v) => v + 1);
      } catch (err) {
        if (!cancelled) {
          setErrorMsg(err instanceof Error ? err.message : 'PDF 加载失败');
        }
      } finally {
        if (!cancelled) {
          setLoading(false);
        }
      }
    })();

    return () => {
      cancelled = true;
      if (localTask && localTask !== loadingTaskRef.current) {
        void localTask.destroy();
      }
    };
  }, [srcUrl, missing, isVisible, releaseCurrentPdf]);

  // 组件卸载时彻底释放 PDF 文档
  useEffect(() => {
    return () => {
      releaseCurrentPdf();
    };
  }, [releaseCurrentPdf]);

  useEffect(() => {
    setPageInput(String(pageNumber));
  }, [pageNumber]);

  // 逐页按需渲染 Canvas；滚出视口时释放位图内存
  useEffect(() => {
    const canvas = canvasRef.current;
    if (!canvas) return;
    if (!isVisible) {
      if (canvas.width > 0 || canvas.height > 0) {
        canvas.width = 0;
        canvas.height = 0;
      }
      return;
    }

    const doc = pdfDocRef.current;
    if (!doc || containerWidth <= 0 || pageNumber < 1 || pageNumber > doc.numPages) return;

    let cancelled = false;
    let renderTask: { promise: Promise<void>; cancel: () => void } | null = null;

    void (async () => {
      try {
        const page = await doc.getPage(pageNumber);
        if (cancelled) return;
        const baseViewport = page.getViewport({ scale: 1 });
        const fitScale = containerWidth / Math.max(1, baseViewport.width);
        const cssScale = Math.max(0.25, Math.min(4, fitScale * zoom));
        const dpr = Math.min(window.devicePixelRatio || 1, 2);

        const cssViewport = page.getViewport({ scale: cssScale });
        const renderViewport = page.getViewport({ scale: cssScale * dpr });

        canvas.width = Math.max(1, Math.floor(renderViewport.width));
        canvas.height = Math.max(1, Math.floor(renderViewport.height));
        canvas.style.width = `${Math.floor(cssViewport.width)}px`;
        canvas.style.height = `${Math.floor(cssViewport.height)}px`;

        const ctx = canvas.getContext('2d', { alpha: false });
        if (!ctx) return;

        renderTask = page.render({
          canvasContext: ctx,
          canvas,
          viewport: renderViewport,
        }) as { promise: Promise<void>; cancel: () => void };

        await renderTask.promise;
      } catch (err) {
        if (!cancelled) {
          const name = (err as { name?: string } | null)?.name;
          if (name !== 'RenderingCancelledException') {
            setErrorMsg('页面渲染失败');
          }
        }
      }
    })();

    return () => {
      cancelled = true;
      try {
        renderTask?.cancel();
      } catch {
        // ignore cancel error
      }
    };
  }, [docVersion, pageNumber, zoom, containerWidth, isVisible]);

  const commitPageInput = useCallback(() => {
    const parsed = Number.parseInt(pageInput.trim(), 10);
    if (Number.isFinite(parsed) && numPages > 0) {
      const clamped = Math.min(numPages, Math.max(1, parsed));
      setPageNumber(clamped);
      setPageInput(String(clamped));
    } else {
      setPageInput(String(pageNumber));
    }
  }, [pageInput, numPages, pageNumber]);

  return (
    <div
      ref={hostRef}
      data-no-block-drag="true"
      onMouseDown={(e) => e.stopPropagation()}
      onClick={(e) => e.stopPropagation()}
      className={`flex flex-col bg-[var(--bg-app)] ${height ? '' : 'min-h-0 flex-1'}`}
      style={height ? { height: `${height}px` } : undefined}
    >
      {/* 顶部翻页与缩放栏 */}
      <div className="flex shrink-0 items-center justify-between gap-2 border-b border-[var(--border-subtle)] bg-[var(--bg-surface)] px-3 py-1 text-xs text-[var(--fg-secondary)]">
        <div className="flex items-center gap-1">
          <button
            type="button"
            title="上一页"
            aria-label="上一页"
            disabled={pageNumber <= 1 || numPages === 0}
            onClick={() => setPageNumber((p) => Math.max(1, p - 1))}
            className="flex h-6 w-6 items-center justify-center rounded-md transition-colors hover:bg-[var(--bg-hover)] hover:text-[var(--fg-primary)] disabled:pointer-events-none disabled:opacity-35 cursor-pointer"
          >
            <ChevronLeft className="h-3.5 w-3.5" />
          </button>
          <div className="flex items-center gap-1 tabular-nums">
            <input
              type="text"
              inputMode="numeric"
              value={pageInput}
              disabled={numPages === 0}
              onChange={(e) => setPageInput(e.target.value.replace(/[^\d]/g, ''))}
              onBlur={commitPageInput}
              onKeyDown={(e) => {
                e.stopPropagation();
                if (e.key === 'Enter') {
                  e.preventDefault();
                  commitPageInput();
                  e.currentTarget.blur();
                }
              }}
              aria-label="当前页码"
              className="h-5 w-9 rounded border border-[var(--border-default)] bg-[var(--bg-elevated)] px-1 text-center text-[11.5px] text-[var(--fg-primary)] outline-none focus:border-[var(--accent)] disabled:opacity-50"
            />
            <span className="text-[var(--fg-muted)]">/ {numPages || '—'}</span>
          </div>
          <button
            type="button"
            title="下一页"
            aria-label="下一页"
            disabled={pageNumber >= numPages || numPages === 0}
            onClick={() => setPageNumber((p) => Math.min(numPages, p + 1))}
            className="flex h-6 w-6 items-center justify-center rounded-md transition-colors hover:bg-[var(--bg-hover)] hover:text-[var(--fg-primary)] disabled:pointer-events-none disabled:opacity-35 cursor-pointer"
          >
            <ChevronRight className="h-3.5 w-3.5" />
          </button>
        </div>

        <div className="flex items-center gap-1">
          <button
            type="button"
            title="缩小"
            aria-label="缩小"
            disabled={zoom <= 0.5 || numPages === 0}
            onClick={() => setZoom((z) => Math.max(0.5, Math.round((z - 0.15) * 100) / 100))}
            className="flex h-6 w-6 items-center justify-center rounded-md transition-colors hover:bg-[var(--bg-hover)] hover:text-[var(--fg-primary)] disabled:pointer-events-none disabled:opacity-35 cursor-pointer"
          >
            <Minus className="h-3.5 w-3.5" />
          </button>
          <button
            type="button"
            title="重置为适应宽度"
            disabled={numPages === 0}
            onClick={() => setZoom(1)}
            className="h-6 min-w-[44px] rounded-md px-1.5 text-center text-[11.5px] tabular-nums transition-colors hover:bg-[var(--bg-hover)] hover:text-[var(--fg-primary)] disabled:pointer-events-none disabled:opacity-50 cursor-pointer"
          >
            {Math.round(zoom * 100)}%
          </button>
          <button
            type="button"
            title="放大"
            aria-label="放大"
            disabled={zoom >= 2.5 || numPages === 0}
            onClick={() => setZoom((z) => Math.min(2.5, Math.round((z + 0.15) * 100) / 100))}
            className="flex h-6 w-6 items-center justify-center rounded-md transition-colors hover:bg-[var(--bg-hover)] hover:text-[var(--fg-primary)] disabled:pointer-events-none disabled:opacity-35 cursor-pointer"
          >
            <Plus className="h-3.5 w-3.5" />
          </button>
          {onOpenFullscreen && (
            <>
              <span className="mx-0.5 h-3.5 w-px bg-[var(--border-subtle)]" aria-hidden="true" />
              <button
                type="button"
                title="全屏查看"
                aria-label="全屏查看"
                onClick={onOpenFullscreen}
                className="flex h-6 w-6 items-center justify-center rounded-md transition-colors hover:bg-[var(--bg-hover)] hover:text-[var(--fg-primary)] cursor-pointer"
              >
                <ZoomIn className="h-3.5 w-3.5" />
              </button>
            </>
          )}
        </div>
      </div>

      {/* PDF 画布视口 */}
      <div
        ref={viewportRef}
        className="sedge-scroll relative flex min-h-0 flex-1 items-start justify-center overflow-auto p-3"
      >
        {loading && (
          <div className="flex h-full w-full items-center justify-center gap-2 text-xs text-[var(--fg-muted)]">
            <Loader2 className="h-4 w-4 animate-spin" />
            <span>正在加载 PDF…</span>
          </div>
        )}
        {!loading && errorMsg && (
          <div className="flex h-full w-full items-center justify-center text-xs text-[var(--danger)]">
            {errorMsg}
          </div>
        )}
        <canvas
          ref={canvasRef}
          className={`rounded-md bg-white shadow-sm ${loading || errorMsg ? 'hidden' : 'block'}`}
        />
      </div>
    </div>
  );
};

export interface ImageAttachmentPreviewProps {
  readonly srcUrl: string | null;
  readonly fileName: string;
  readonly missing?: boolean;
  readonly height?: number;
  readonly onOpenFullscreen?: () => void;
}

/**
 * 图片附件预览组件（支持放大、缩小、旋转、适应大小/原始尺寸切换）
 */
export const ImageAttachmentPreview: React.FC<ImageAttachmentPreviewProps> = ({
  srcUrl,
  fileName,
  missing = false,
  height,
  onOpenFullscreen,
}) => {
  const [sizeMode, setSizeMode] = useState<'fit' | 'actual'>('fit');
  const [zoom, setZoom] = useState(1);
  const [rotation, setRotation] = useState(0);
  const [naturalSize, setNaturalSize] = useState<{ w: number; h: number } | null>(null);
  const [loadFailed, setLoadFailed] = useState(false);

  useEffect(() => {
    setLoadFailed(false);
    setNaturalSize(null);
    setSizeMode('fit');
    setZoom(1);
    setRotation(0);
  }, [srcUrl]);

  const handleZoomOut = () => {
    setZoom((z) => Math.max(0.25, Math.round((z - 0.25) * 100) / 100));
  };

  const handleZoomIn = () => {
    setZoom((z) => Math.min(4, Math.round((z + 0.25) * 100) / 100));
  };

  const handleRotate = () => {
    setRotation((r) => (r + 90) % 360);
  };

  const handleToggleSizeMode = () => {
    setSizeMode((prev) => {
      const next = prev === 'fit' ? 'actual' : 'fit';
      setZoom(1);
      return next;
    });
  };

  const isRotatedQuarter = rotation % 180 !== 0;

  return (
    <div
      data-no-block-drag="true"
      onMouseDown={(e) => e.stopPropagation()}
      onClick={(e) => e.stopPropagation()}
      className={`flex flex-col bg-[var(--bg-app)] ${height ? '' : 'min-h-0 flex-1'}`}
      style={height ? { height: `${height}px` } : undefined}
    >
      {/* 图片工具条：放大、缩小、旋转、适应大小/原始尺寸切换 */}
      <div className="flex shrink-0 items-center justify-between gap-2 border-b border-[var(--border-subtle)] bg-[var(--bg-surface)] px-3 py-1 text-xs text-[var(--fg-secondary)]">
        <div className="flex items-center gap-2 text-[11.5px] tabular-nums text-[var(--fg-muted)]">
          {naturalSize ? (
            <span>
              {naturalSize.w} × {naturalSize.h}
            </span>
          ) : (
            <span>图片预览</span>
          )}
          <span className="rounded bg-[var(--bg-muted)] px-1.5 py-0.5 text-[10.5px] text-[var(--fg-secondary)]">
            {sizeMode === 'fit' ? '适应大小' : '原始尺寸'}
          </span>
        </div>

        <div className="flex items-center gap-1">
          <button
            type="button"
            title="缩小"
            aria-label="缩小"
            disabled={zoom <= 0.25 || !srcUrl || loadFailed}
            onClick={handleZoomOut}
            className="flex h-6 w-6 items-center justify-center rounded-md transition-colors hover:bg-[var(--bg-hover)] hover:text-[var(--fg-primary)] disabled:pointer-events-none disabled:opacity-35 cursor-pointer"
          >
            <ZoomOut className="h-3.5 w-3.5" />
          </button>
          <button
            type="button"
            title="重置缩放"
            disabled={!srcUrl || loadFailed}
            onClick={() => setZoom(1)}
            className="h-6 min-w-[44px] rounded-md px-1.5 text-center text-[11.5px] tabular-nums transition-colors hover:bg-[var(--bg-hover)] hover:text-[var(--fg-primary)] disabled:pointer-events-none disabled:opacity-50 cursor-pointer"
          >
            {Math.round(zoom * 100)}%
          </button>
          <button
            type="button"
            title="放大"
            aria-label="放大"
            disabled={zoom >= 4 || !srcUrl || loadFailed}
            onClick={handleZoomIn}
            className="flex h-6 w-6 items-center justify-center rounded-md transition-colors hover:bg-[var(--bg-hover)] hover:text-[var(--fg-primary)] disabled:pointer-events-none disabled:opacity-35 cursor-pointer"
          >
            <ZoomIn className="h-3.5 w-3.5" />
          </button>

          <span className="mx-0.5 h-3.5 w-px bg-[var(--border-subtle)]" aria-hidden="true" />

          <button
            type="button"
            title="顺时针旋转 90°"
            aria-label="旋转"
            disabled={!srcUrl || loadFailed}
            onClick={handleRotate}
            className="flex h-6 w-6 items-center justify-center rounded-md transition-colors hover:bg-[var(--bg-hover)] hover:text-[var(--fg-primary)] disabled:pointer-events-none disabled:opacity-35 cursor-pointer"
          >
            <RotateCw className="h-3.5 w-3.5" />
          </button>
          <button
            type="button"
            title={sizeMode === 'fit' ? '切换为原始尺寸 (1:1)' : '切换为适应窗口大小'}
            aria-label={sizeMode === 'fit' ? '原始尺寸' : '适应大小'}
            disabled={!srcUrl || loadFailed}
            onClick={handleToggleSizeMode}
            className={`flex h-6 w-6 items-center justify-center rounded-md transition-colors disabled:pointer-events-none disabled:opacity-35 cursor-pointer ${
              sizeMode === 'actual'
                ? 'bg-[var(--bg-active)] text-[var(--fg-primary)]'
                : 'hover:bg-[var(--bg-hover)] hover:text-[var(--fg-primary)]'
            }`}
          >
            {sizeMode === 'fit' ? (
              <Scan className="h-3.5 w-3.5" />
            ) : (
              <Minimize2 className="h-3.5 w-3.5" />
            )}
          </button>

          {onOpenFullscreen && (
            <>
              <span className="mx-0.5 h-3.5 w-px bg-[var(--border-subtle)]" aria-hidden="true" />
              <button
                type="button"
                title="全屏查看"
                aria-label="全屏查看"
                onClick={onOpenFullscreen}
                className="flex h-6 w-6 items-center justify-center rounded-md transition-colors hover:bg-[var(--bg-hover)] hover:text-[var(--fg-primary)] cursor-pointer"
              >
                <Maximize2 className="h-3.5 w-3.5" />
              </button>
            </>
          )}
        </div>
      </div>

      {/* 图片展示视口 */}
      <div className="sedge-scroll relative flex min-h-0 flex-1 items-center justify-center overflow-auto p-3">
        {missing || loadFailed ? (
          <div className="text-xs text-[var(--danger)]">
            {missing ? '文件不存在' : '图片加载失败'}
          </div>
        ) : !srcUrl ? (
          <div className="flex items-center gap-2 text-xs text-[var(--fg-muted)]">
            <Loader2 className="h-4 w-4 animate-spin" />
            <span>正在加载图片…</span>
          </div>
        ) : (
          <img
            src={srcUrl}
            alt={fileName}
            draggable={false}
            onLoad={(e) => {
              const img = e.currentTarget;
              if (img.naturalWidth > 0 && img.naturalHeight > 0) {
                setNaturalSize({ w: img.naturalWidth, h: img.naturalHeight });
              }
            }}
            onError={() => setLoadFailed(true)}
            style={{
              transform: `scale(${zoom}) rotate(${rotation}deg)`,
              transformOrigin: 'center center',
              ...(sizeMode === 'actual' && naturalSize
                ? {
                    width: `${naturalSize.w}px`,
                    height: `${naturalSize.h}px`,
                    maxWidth: 'none',
                    maxHeight: 'none',
                  }
                : {
                    maxWidth: isRotatedQuarter ? '75%' : '100%',
                    maxHeight: isRotatedQuarter ? '75%' : '100%',
                  }),
            }}
            className="block rounded-md object-contain shadow-xs transition-transform duration-150"
          />
        )}
      </div>
    </div>
  );
};

const MAX_TEXT_PREVIEW_BYTES = 512 * 1024; // 512 KB 安全上限，防止超大日志文件卡顿

export interface TextAttachmentPreviewProps {
  readonly srcUrl: string | null;
  readonly fileName: string;
  readonly missing?: boolean;
  readonly height?: number;
}

/**
 * 文本类附件预览组件（支持 txt / md / json / yaml / csv / 代码文件等，带行号、自动换行、一键复制与大文件截断保护）
 */
export const TextAttachmentPreview: React.FC<TextAttachmentPreviewProps> = ({
  srcUrl,
  fileName,
  missing = false,
  height,
}) => {
  const hostRef = useRef<HTMLDivElement | null>(null);
  const [isVisible, setIsVisible] = useState(false);
  const [loading, setLoading] = useState(false);
  const [errorMsg, setErrorMsg] = useState<string | null>(null);
  const [content, setContent] = useState<string | null>(null);
  const [truncated, setTruncated] = useState(false);
  const [wrapLines, setWrapLines] = useState(true);
  const [copied, setCopied] = useState(false);

  const extLabel = useMemo(() => {
    const ext = fileName.split('.').pop()?.trim().toUpperCase();
    return ext && ext.length <= 10 ? ext : 'TEXT';
  }, [fileName]);

  useEffect(() => {
    const el = hostRef.current;
    if (!el || typeof IntersectionObserver === 'undefined') {
      setIsVisible(true);
      return;
    }
    const observer = new IntersectionObserver(
      (entries) => {
        if (entries[0]?.isIntersecting) {
          setIsVisible(true);
          observer.disconnect();
        }
      },
      { rootMargin: '200px 0px' }
    );
    observer.observe(el);
    return () => observer.disconnect();
  }, []);

  useEffect(() => {
    if (missing || !srcUrl) {
      setContent(null);
      setTruncated(false);
      setErrorMsg(missing ? '文件不存在' : null);
      setLoading(false);
      return;
    }
    if (!isVisible) return;

    const controller = new AbortController();
    setLoading(true);
    setErrorMsg(null);

    void (async () => {
      try {
        const resp = await fetch(srcUrl, { signal: controller.signal });
        if (!resp.ok) {
          throw new Error(`读取失败 (${resp.status})`);
        }
        const buf = await resp.arrayBuffer();
        if (controller.signal.aborted) return;
        const isTruncated = buf.byteLength > MAX_TEXT_PREVIEW_BYTES;
        const slice = isTruncated ? buf.slice(0, MAX_TEXT_PREVIEW_BYTES) : buf;
        const decoded = new TextDecoder('utf-8', { fatal: false }).decode(slice);
        setContent(decoded);
        setTruncated(isTruncated);
      } catch (err) {
        if (!controller.signal.aborted) {
          setErrorMsg(err instanceof Error ? err.message : '文本预览加载失败');
        }
      } finally {
        if (!controller.signal.aborted) {
          setLoading(false);
        }
      }
    })();

    return () => controller.abort();
  }, [srcUrl, missing, isVisible]);

  const lines = useMemo(() => {
    if (content === null) return [] as string[];
    return content.replace(/\r\n/g, '\n').split('\n');
  }, [content]);

  const handleCopy = () => {
    if (!content) return;
    void navigator.clipboard?.writeText(content).then(() => {
      setCopied(true);
      window.setTimeout(() => setCopied(false), 1600);
    });
  };

  return (
    <div
      ref={hostRef}
      data-no-block-drag="true"
      onMouseDown={(e) => e.stopPropagation()}
      onClick={(e) => e.stopPropagation()}
      className={`flex flex-col bg-[var(--bg-app)] ${height ? '' : 'min-h-0 flex-1'}`}
      style={height ? { height: `${height}px` } : undefined}
    >
      {/* 顶部信息与操作栏 */}
      <div className="flex shrink-0 items-center justify-between gap-2 border-b border-[var(--border-subtle)] bg-[var(--bg-surface)] px-3 py-1 text-xs text-[var(--fg-secondary)]">
        <div className="flex min-w-0 items-center gap-2">
          <span className="rounded bg-[var(--bg-muted)] px-1.5 py-0.5 font-[family-name:var(--font-mono)] text-[10.5px] font-medium text-[var(--fg-secondary)]">
            {extLabel}
          </span>
          {content !== null && (
            <span className="tabular-nums text-[11.5px] text-[var(--fg-muted)]">
              {lines.length} 行
            </span>
          )}
          {truncated && (
            <span className="truncate text-[11px] text-amber-600 dark:text-amber-400">
              文件较大，仅预览前 512 KB
            </span>
          )}
        </div>

        <div className="flex shrink-0 items-center gap-1">
          <button
            type="button"
            title={wrapLines ? '关闭自动换行' : '开启自动换行'}
            aria-label={wrapLines ? '关闭自动换行' : '开启自动换行'}
            onClick={() => setWrapLines((v) => !v)}
            className={`flex h-6 w-6 items-center justify-center rounded-md transition-colors cursor-pointer ${
              wrapLines
                ? 'bg-[var(--bg-active)] text-[var(--fg-primary)]'
                : 'text-[var(--fg-secondary)] hover:bg-[var(--bg-hover)] hover:text-[var(--fg-primary)]'
            }`}
          >
            <WrapText className="h-3.5 w-3.5" />
          </button>
          <button
            type="button"
            title="复制文本内容"
            aria-label="复制文本内容"
            disabled={!content}
            onClick={handleCopy}
            className="flex h-6 items-center gap-1 rounded-md px-1.5 text-[11.5px] text-[var(--fg-secondary)] transition-colors hover:bg-[var(--bg-hover)] hover:text-[var(--fg-primary)] disabled:pointer-events-none disabled:opacity-40 cursor-pointer"
          >
            {copied ? (
              <>
                <Check className="h-3.5 w-3.5 text-emerald-500" />
                <span>已复制</span>
              </>
            ) : (
              <>
                <Copy className="h-3.5 w-3.5" />
                <span>复制</span>
              </>
            )}
          </button>
        </div>
      </div>

      {/* 文本内容视口 */}
      <div className="sedge-scroll min-h-0 flex-1 overflow-auto bg-[var(--bg-surface)] px-3 py-2.5">
        {loading && (
          <div className="flex h-full w-full items-center justify-center gap-2 text-xs text-[var(--fg-muted)]">
            <Loader2 className="h-4 w-4 animate-spin" />
            <span>正在加载文本内容…</span>
          </div>
        )}
        {!loading && errorMsg && (
          <div className="flex h-full w-full items-center justify-center text-xs text-[var(--danger)]">
            {errorMsg}
          </div>
        )}
        {!loading && !errorMsg && content !== null && (
          <pre
            className={`select-text font-[family-name:var(--font-mono)] text-[12.5px] leading-relaxed text-[var(--fg-primary)] selection:bg-blue-500/25 ${
              wrapLines ? 'whitespace-pre-wrap break-words' : 'whitespace-pre'
            }`}
          >
            {lines.map((line, idx) => (
              <div key={idx} className="flex gap-3">
                <span
                  aria-hidden="true"
                  className="w-8 shrink-0 select-none text-right tabular-nums text-[var(--fg-muted)]/55"
                >
                  {idx + 1}
                </span>
                <span className="min-w-0 flex-1">{line || '\u00A0'}</span>
              </div>
            ))}
          </pre>
        )}
      </div>
    </div>
  );
};

export interface AttachmentFullscreenModalProps {
  readonly open: boolean;
  readonly kind: 'pdf' | 'image' | 'text';
  readonly srcUrl: string | null;
  readonly fileName: string;
  readonly sizeLabel?: string;
  readonly icon?: React.ReactNode;
  readonly missing?: boolean;
  readonly onDownload?: () => void;
  readonly onClose: () => void;
}

/**
 * 附件全屏查看弹窗（支持 PDF / 图片 / 文本）
 */
export const AttachmentFullscreenModal: React.FC<AttachmentFullscreenModalProps> = ({
  open,
  kind,
  srcUrl,
  fileName,
  sizeLabel,
  icon,
  missing = false,
  onDownload,
  onClose,
}) => {
  useEffect(() => {
    if (!open) return;
    const onKeyDown = (e: KeyboardEvent) => {
      if (e.key === 'Escape') {
        e.preventDefault();
        e.stopPropagation();
        onClose();
      }
    };
    window.addEventListener('keydown', onKeyDown, true);
    return () => window.removeEventListener('keydown', onKeyDown, true);
  }, [open, onClose]);

  if (!open || typeof document === 'undefined') return null;

  return createPortal(
    <div
      data-no-block-drag="true"
      onMouseDown={(e) => {
        if (e.target === e.currentTarget) onClose();
      }}
      className="fixed inset-0 z-[130] flex items-center justify-center bg-black/60 p-4 font-[family-name:var(--font-ui)] backdrop-blur-[2px]"
    >
      <div
        role="dialog"
        aria-modal="true"
        aria-label={fileName}
        onMouseDown={(e) => e.stopPropagation()}
        onClick={(e) => e.stopPropagation()}
        className="flex h-[90vh] w-[92vw] max-w-[1240px] flex-col overflow-hidden rounded-2xl border border-[var(--border-default)] bg-[var(--bg-elevated)] text-[var(--fg-primary)] shadow-2xl"
      >
        {/* 顶部标题栏 */}
        <div className="flex shrink-0 items-center justify-between gap-3 border-b border-[var(--border-subtle)] bg-[var(--bg-elevated)] px-4 py-2.5">
          <div className="flex min-w-0 items-center gap-2.5">
            {icon}
            <span className="truncate text-sm font-medium text-[var(--fg-primary)]" title={fileName}>
              {fileName}
            </span>
            {sizeLabel && (
              <span className="shrink-0 text-xs tabular-nums text-[var(--fg-muted)]">
                {sizeLabel}
              </span>
            )}
          </div>
          <div className="flex shrink-0 items-center gap-1">
            {onDownload && (
              <button
                type="button"
                title="下载附件"
                aria-label="下载附件"
                onClick={onDownload}
                className="flex h-7 w-7 items-center justify-center rounded-lg text-[var(--fg-secondary)] transition-colors hover:bg-[var(--bg-hover)] hover:text-[var(--fg-primary)] cursor-pointer"
              >
                <Download className="h-4 w-4" />
              </button>
            )}
            <button
              type="button"
              title="关闭全屏 (Esc)"
              aria-label="关闭全屏"
              onClick={onClose}
              className="flex h-7 w-7 items-center justify-center rounded-lg text-[var(--fg-secondary)] transition-colors hover:bg-[var(--bg-hover)] hover:text-[var(--fg-primary)] cursor-pointer"
            >
              <X className="h-4 w-4" />
            </button>
          </div>
        </div>

        {/* 全屏内容区 */}
        {kind === 'pdf' ? (
          <PdfAttachmentPreview srcUrl={srcUrl} missing={missing} />
        ) : kind === 'image' ? (
          <ImageAttachmentPreview srcUrl={srcUrl} fileName={fileName} missing={missing} />
        ) : (
          <TextAttachmentPreview srcUrl={srcUrl} fileName={fileName} missing={missing} />
        )}
      </div>
    </div>,
    document.body
  );
};
