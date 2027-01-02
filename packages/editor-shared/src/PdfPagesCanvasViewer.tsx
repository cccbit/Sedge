import React, { useEffect, useRef, useState } from 'react';
import { useTranslation } from '@sedge/i18n';

type PdfJsModule = typeof import('pdfjs-dist');
type PdfDocumentProxy = Awaited<ReturnType<PdfJsModule['getDocument']>['promise']>;

let pdfJsPromise: Promise<PdfJsModule> | null = null;

async function loadPdfJs(): Promise<PdfJsModule> {
  if (!pdfJsPromise) {
    pdfJsPromise = (async () => {
      const mod = await import('pdfjs-dist');
      if (typeof window !== 'undefined' && mod.GlobalWorkerOptions) {
        mod.GlobalWorkerOptions.workerSrc = new URL(
          'pdfjs-dist/build/pdf.worker.min.mjs',
          import.meta.url
        ).toString();
      }
      return mod;
    })();
  }
  return pdfJsPromise;
}

export interface PdfPagesCanvasViewerProps {
  /** PDF 二进制字节流 */
  readonly pdfBytes: Uint8Array | null;
  /** 页数加载完成回调 */
  readonly onTotalPagesChange?: (count: number) => void;
  /** 自定义类名 */
  readonly className?: string;
}

interface PageBaseMetric {
  readonly width: number;
  readonly height: number;
}

const VISIBLE_PAGE_OVERSCAN = 2;
const RESIZE_DEBOUNCE_MS = 150;

/**
 * 多页连续真 PDF 预览组件（用于应用内打印预览弹窗）。
 * 复用项目内置的 pdfjs-dist，分离解析与光栅化，仅渲染可见页 ±2 页并在滚远后回收 Canvas 显存。
 */
export const PdfPagesCanvasViewer: React.FC<PdfPagesCanvasViewerProps> = ({
  pdfBytes,
  onTotalPagesChange,
  className,
}) => {
  const { t } = useTranslation('editor');
  const containerRef = useRef<HTMLDivElement | null>(null);
  const pagesHostRef = useRef<HTMLDivElement | null>(null);
  const [containerWidth, setContainerWidth] = useState(0);
  const [errorMsg, setErrorMsg] = useState<string | null>(null);
  const [docVersion, setDocVersion] = useState(0);

  const onTotalPagesChangeRef = useRef(onTotalPagesChange);
  onTotalPagesChangeRef.current = onTotalPagesChange;

  const pdfDocRef = useRef<PdfDocumentProxy | null>(null);
  const loadingTaskRef = useRef<ReturnType<PdfJsModule['getDocument']> | null>(null);
  const pageMetricsRef = useRef<PageBaseMetric[]>([]);
  const pageWrapsRef = useRef<Map<number, HTMLDivElement>>(new Map());
  const visiblePagesRef = useRef<Set<number>>(new Set());
  const renderedMetaRef = useRef<Map<number, { availWidth: number; dpr: number }>>(new Map());
  const activeRenderTasksRef = useRef<Map<number, { cancel: () => void }>>(new Map());
  const renderGenerationRef = useRef(0);
  const availWidthRef = useRef(632);

  // 容器宽度监听（首帧立即可用，后续变化防抖 150ms）
  useEffect(() => {
    const el = containerRef.current;
    if (!el || typeof ResizeObserver === 'undefined') return;
    let timer: number | null = null;
    const applyWidth = () => {
      const w = Math.floor(el.clientWidth);
      if (w > 0) {
        setContainerWidth((prev) => (prev === 0 || Math.abs(prev - w) >= 16 ? w : prev));
      }
    };
    applyWidth();
    const ro = new ResizeObserver(() => {
      if (timer !== null) window.clearTimeout(timer);
      timer = window.setTimeout(() => {
        timer = null;
        applyWidth();
      }, RESIZE_DEBOUNCE_MS);
    });
    ro.observe(el);
    return () => {
      if (timer !== null) window.clearTimeout(timer);
      ro.disconnect();
    };
  }, []);

  const cancelAllPageRenders = () => {
    renderGenerationRef.current += 1;
    for (const task of activeRenderTasksRef.current.values()) {
      try {
        task.cancel();
      } catch {
        // ignore
      }
    }
    activeRenderTasksRef.current.clear();
  };

  const recyclePageCanvas = (pageIndex: number) => {
    const existingTask = activeRenderTasksRef.current.get(pageIndex);
    if (existingTask) {
      try {
        existingTask.cancel();
      } catch {
        // ignore
      }
      activeRenderTasksRef.current.delete(pageIndex);
    }
    const wrap = pageWrapsRef.current.get(pageIndex);
    if (wrap) {
      const oldCanvas = wrap.querySelector('canvas');
      if (oldCanvas) {
        oldCanvas.width = 0;
        oldCanvas.height = 0;
        oldCanvas.remove();
      }
    }
    renderedMetaRef.current.delete(pageIndex);
  };

  const syncVisiblePages = () => {
    const pdfDoc = pdfDocRef.current;
    const metrics = pageMetricsRef.current;
    const numPages = metrics.length;
    if (!pdfDoc || numPages === 0) return;

    const availWidth = availWidthRef.current;
    const dpr = Math.min(2, window.devicePixelRatio || 1);
    const generation = renderGenerationRef.current;

    const targetPages = new Set<number>();
    if (visiblePagesRef.current.size === 0) {
      const initialEnd = Math.min(numPages, 1 + VISIBLE_PAGE_OVERSCAN);
      for (let p = 1; p <= initialEnd; p += 1) {
        targetPages.add(p);
      }
    } else {
      for (const p of visiblePagesRef.current) {
        const start = Math.max(1, p - VISIBLE_PAGE_OVERSCAN);
        const end = Math.min(numPages, p + VISIBLE_PAGE_OVERSCAN);
        for (let q = start; q <= end; q += 1) {
          targetPages.add(q);
        }
      }
    }

    // 回收远离视口页面的 Canvas 显存
    for (const renderedPage of Array.from(renderedMetaRef.current.keys())) {
      if (!targetPages.has(renderedPage)) {
        recyclePageCanvas(renderedPage);
      }
    }
    for (const runningPage of Array.from(activeRenderTasksRef.current.keys())) {
      if (!targetPages.has(runningPage)) {
        recyclePageCanvas(runningPage);
      }
    }

    // 按页码顺序光栅化目标窗口内尚未就绪或宽度变更的页面
    const pagesToRender = Array.from(targetPages)
      .filter((p) => {
        const meta = renderedMetaRef.current.get(p);
        return !meta || meta.availWidth !== availWidth || meta.dpr !== dpr;
      })
      .sort((a, b) => a - b);

    for (const pageIndex of pagesToRender) {
      const wrap = pageWrapsRef.current.get(pageIndex);
      if (!wrap) continue;

      const prevTask = activeRenderTasksRef.current.get(pageIndex);
      if (prevTask) {
        try {
          prevTask.cancel();
        } catch {
          // ignore
        }
        activeRenderTasksRef.current.delete(pageIndex);
      }

      void (async () => {
        try {
          const page = await pdfDoc.getPage(pageIndex);
          if (renderGenerationRef.current !== generation || pdfDocRef.current !== pdfDoc) return;

          const baseViewport = page.getViewport({ scale: 1 });
          const fitScale = Math.min(1.4, availWidth / Math.max(1, baseViewport.width));
          const cssViewport = page.getViewport({ scale: fitScale });
          const renderViewport = page.getViewport({ scale: fitScale * dpr });

          const canvas = document.createElement('canvas');
          canvas.width = Math.max(1, Math.floor(renderViewport.width));
          canvas.height = Math.max(1, Math.floor(renderViewport.height));
          canvas.style.width = `${Math.round(cssViewport.width)}px`;
          canvas.style.height = `${Math.round(cssViewport.height)}px`;
          canvas.style.display = 'block';

          const ctx = canvas.getContext('2d', { alpha: false });
          if (!ctx) return;

          const renderTask = page.render({
            canvas,
            canvasContext: ctx,
            viewport: renderViewport,
          });
          activeRenderTasksRef.current.set(pageIndex, renderTask);
          await renderTask.promise;

          if (activeRenderTasksRef.current.get(pageIndex) === renderTask) {
            activeRenderTasksRef.current.delete(pageIndex);
          }

          if (renderGenerationRef.current !== generation || pdfDocRef.current !== pdfDoc) {
            canvas.width = 0;
            canvas.height = 0;
            return;
          }

          // 若该页仍在渲染窗口外，直接回收新画布
          const stillNear =
            visiblePagesRef.current.size === 0
              ? pageIndex <= 1 + VISIBLE_PAGE_OVERSCAN
              : Array.from(visiblePagesRef.current).some(
                  (vp) => Math.abs(vp - pageIndex) <= VISIBLE_PAGE_OVERSCAN
                );
          if (!stillNear) {
            canvas.width = 0;
            canvas.height = 0;
            return;
          }

          const oldCanvas = wrap.querySelector('canvas');
          if (oldCanvas) {
            oldCanvas.width = 0;
            oldCanvas.height = 0;
            oldCanvas.replaceWith(canvas);
          } else {
            wrap.prepend(canvas);
          }
          renderedMetaRef.current.set(pageIndex, { availWidth, dpr });
        } catch (err) {
          const msg = err instanceof Error ? err.message : String(err);
          const name = (err as { name?: string } | null)?.name;
          if (name === 'RenderingCancelledException' || msg.toLowerCase().includes('cancel')) {
            return;
          }
          if (renderGenerationRef.current === generation && pdfDocRef.current === pdfDoc) {
            setErrorMsg(t('pdfViewer.renderFailed', { message: msg }));
          }
        }
      })();
    }
  };

  // 仅在 pdfBytes 变更时解析 PDF 文档并读取各页基础尺寸
  useEffect(() => {
    cancelAllPageRenders();
    renderedMetaRef.current.clear();
    visiblePagesRef.current.clear();
    pageMetricsRef.current = [];
    pageWrapsRef.current.clear();
    if (pagesHostRef.current) {
      pagesHostRef.current.replaceChildren();
    }

    if (!pdfBytes || pdfBytes.byteLength === 0) {
      if (pdfDocRef.current) {
        void pdfDocRef.current.cleanup(false);
        pdfDocRef.current = null;
      }
      if (loadingTaskRef.current) {
        void loadingTaskRef.current.destroy();
        loadingTaskRef.current = null;
      }
      onTotalPagesChangeRef.current?.(0);
      setDocVersion((v) => v + 1);
      return;
    }

    let cancelled = false;
    let localDoc: PdfDocumentProxy | null = null;
    let localTask: ReturnType<PdfJsModule['getDocument']> | null = null;

    const loadDocument = async () => {
      try {
        setErrorMsg(null);
        const pdfjs = await loadPdfJs();
        if (cancelled) return;

        // 传入副本，防止 pdf.js worker 转移底层 ArrayBuffer 导致外部引用失效
        const dataCopy = pdfBytes.slice();
        localTask = pdfjs.getDocument({ data: dataCopy });
        localDoc = await localTask.promise;
        if (cancelled) {
          void localDoc.cleanup(false);
          void localTask.destroy();
          return;
        }

        const numPages = localDoc.numPages;
        onTotalPagesChangeRef.current?.(numPages);

        // 批量读取各页精确基础宽高（仅读页面元数据，不光栅化），用于精准骨架占位
        const metrics: PageBaseMetric[] = new Array(numPages);
        const BATCH_SIZE = 16;
        for (let start = 1; start <= numPages; start += BATCH_SIZE) {
          if (cancelled) return;
          const end = Math.min(numPages, start + BATCH_SIZE - 1);
          const batch: Promise<void>[] = [];
          for (let p = start; p <= end; p += 1) {
            batch.push(
              localDoc.getPage(p).then((page) => {
                const vp = page.getViewport({ scale: 1 });
                metrics[p - 1] = { width: Math.max(1, vp.width), height: Math.max(1, vp.height) };
              })
            );
          }
          await Promise.all(batch);
        }
        if (cancelled) return;

        if (pdfDocRef.current && pdfDocRef.current !== localDoc) {
          void pdfDocRef.current.cleanup(false);
        }
        if (loadingTaskRef.current && loadingTaskRef.current !== localTask) {
          void loadingTaskRef.current.destroy();
        }
        pdfDocRef.current = localDoc;
        loadingTaskRef.current = localTask;
        pageMetricsRef.current = metrics;
        setDocVersion((v) => v + 1);
      } catch (err) {
        if (cancelled) return;
        const msg = err instanceof Error ? err.message : String(err);
        if (msg.toLowerCase().includes('cancel')) return;
        setErrorMsg(t('pdfViewer.renderFailed', { message: msg }));
      }
    };

    void loadDocument();

    return () => {
      cancelled = true;
      cancelAllPageRenders();
      if (localDoc) {
        void localDoc.cleanup(false);
        if (pdfDocRef.current === localDoc) {
          pdfDocRef.current = null;
        }
      }
      if (localTask) {
        void localTask.destroy();
        if (loadingTaskRef.current === localTask) {
          loadingTaskRef.current = null;
        }
      }
    };
  }, [pdfBytes]);

  // 文档就绪后一次性构建各页精确宽高占位骨架并接入 IntersectionObserver 视口按需光栅化
  useEffect(() => {
    const host = pagesHostRef.current;
    const metrics = pageMetricsRef.current;
    if (!host || metrics.length === 0) return;

    const numPages = metrics.length;
    const initialAvailWidth = Math.max(
      320,
      (containerWidth || containerRef.current?.clientWidth || host.clientWidth || 680) - 48
    );
    availWidthRef.current = initialAvailWidth;

    const fragment = document.createDocumentFragment();
    const wraps = new Map<number, HTMLDivElement>();

    for (let i = 0; i < numPages; i += 1) {
      const pageIndex = i + 1;
      const metric = metrics[i]!;
      const fitScale = Math.min(1.4, initialAvailWidth / metric.width);

      const pageWrap = document.createElement('div');
      pageWrap.dataset.pdfPage = String(pageIndex);
      pageWrap.className =
        'relative mx-auto overflow-hidden rounded-[6px] bg-white shadow-[0_2px_14px_rgba(0,0,0,0.09)] ring-1 ring-black/8';
      pageWrap.style.width = `${Math.round(metric.width * fitScale)}px`;
      pageWrap.style.height = `${Math.round(metric.height * fitScale)}px`;

      if (numPages > 1) {
        const badge = document.createElement('div');
        badge.textContent = `${pageIndex} / ${numPages}`;
        badge.className =
          'pointer-events-none absolute bottom-2 right-2.5 rounded bg-black/50 px-1.5 py-0.5 text-[10px] font-medium text-white/90';
        pageWrap.appendChild(badge);
      }

      wraps.set(pageIndex, pageWrap);
      fragment.appendChild(pageWrap);
    }

    pageWrapsRef.current = wraps;
    renderedMetaRef.current.clear();
    visiblePagesRef.current.clear();
    host.replaceChildren(fragment);

    if (typeof IntersectionObserver === 'undefined') {
      for (let p = 1; p <= numPages; p += 1) {
        visiblePagesRef.current.add(p);
      }
      syncVisiblePages();
      return () => {
        cancelAllPageRenders();
      };
    }

    const observer = new IntersectionObserver(
      (entries) => {
        let changed = false;
        for (const entry of entries) {
          const idx = Number((entry.target as HTMLElement).dataset.pdfPage);
          if (!Number.isFinite(idx) || idx < 1) continue;
          if (entry.isIntersecting) {
            if (!visiblePagesRef.current.has(idx)) {
              visiblePagesRef.current.add(idx);
              changed = true;
            }
          } else if (visiblePagesRef.current.delete(idx)) {
            changed = true;
          }
        }
        if (changed) {
          syncVisiblePages();
        }
      },
      { rootMargin: '600px 0px' }
    );

    for (const wrap of wraps.values()) {
      observer.observe(wrap);
    }

    // 立即预渲染首屏附近页，避免等待首次 IO 回调
    syncVisiblePages();

    return () => {
      observer.disconnect();
      cancelAllPageRenders();
    };
  }, [docVersion]);

  // 仅容器宽度变化时更新骨架尺寸并重绘当前可见页，不重新解析 PDF
  useEffect(() => {
    const host = pagesHostRef.current;
    const metrics = pageMetricsRef.current;
    if (!host || metrics.length === 0 || containerWidth <= 0) return;

    const nextAvailWidth = Math.max(320, containerWidth - 48);
    if (Math.abs(nextAvailWidth - availWidthRef.current) < 2) return;
    availWidthRef.current = nextAvailWidth;

    for (let i = 0; i < metrics.length; i += 1) {
      const wrap = pageWrapsRef.current.get(i + 1);
      if (!wrap) continue;
      const metric = metrics[i]!;
      const fitScale = Math.min(1.4, nextAvailWidth / metric.width);
      wrap.style.width = `${Math.round(metric.width * fitScale)}px`;
      wrap.style.height = `${Math.round(metric.height * fitScale)}px`;
    }

    renderGenerationRef.current += 1;
    syncVisiblePages();
  }, [containerWidth]);

  return (
    <div ref={containerRef} className={className}>
      {errorMsg ? (
        <div className="flex h-full min-h-[240px] items-center justify-center px-6 text-center text-xs text-[var(--fg-muted)]">
          {errorMsg}
        </div>
      ) : (
        <div ref={pagesHostRef} className="flex flex-col items-center gap-5 py-6" />
      )}
    </div>
  );
};
