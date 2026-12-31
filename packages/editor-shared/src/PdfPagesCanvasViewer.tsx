import React, { useEffect, useRef, useState } from 'react';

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

/**
 * 多页连续真 PDF 预览组件（用于应用内打印预览弹窗）。
 * 复用项目内置的 pdfjs-dist，按容器宽度自适应清晰渲染每一页。
 */
export const PdfPagesCanvasViewer: React.FC<PdfPagesCanvasViewerProps> = ({
  pdfBytes,
  onTotalPagesChange,
  className,
}) => {
  const containerRef = useRef<HTMLDivElement | null>(null);
  const pagesHostRef = useRef<HTMLDivElement | null>(null);
  const [containerWidth, setContainerWidth] = useState(0);
  const [errorMsg, setErrorMsg] = useState<string | null>(null);

  useEffect(() => {
    const el = containerRef.current;
    if (!el || typeof ResizeObserver === 'undefined') return;
    const updateWidth = () => {
      const w = Math.floor(el.clientWidth);
      if (w > 0) {
        setContainerWidth((prev) => (prev === 0 || Math.abs(prev - w) >= 16 ? w : prev));
      }
    };
    updateWidth();
    const ro = new ResizeObserver(updateWidth);
    ro.observe(el);
    return () => ro.disconnect();
  }, []);

  useEffect(() => {
    if (!pdfBytes || pdfBytes.byteLength === 0) {
      onTotalPagesChange?.(0);
      return;
    }

    let cancelled = false;
    let pdfDoc: PdfDocumentProxy | null = null;
    let loadingTask: ReturnType<PdfJsModule['getDocument']> | null = null;
    const activeRenderTasks: Array<{ cancel: () => void }> = [];

    const renderAllPages = async () => {
      try {
        setErrorMsg(null);
        const pdfjs = await loadPdfJs();
        if (cancelled) return;

        // 传入副本，防止 pdf.js worker 转移底层 ArrayBuffer 导致外部引用失效
        const dataCopy = pdfBytes.slice();
        loadingTask = pdfjs.getDocument({ data: dataCopy });
        pdfDoc = await loadingTask.promise;
        if (cancelled) return;

        const numPages = pdfDoc.numPages;
        onTotalPagesChange?.(numPages);

        const host = pagesHostRef.current;
        if (!host) return;

        const availWidth = Math.max(320, (containerWidth || host.clientWidth || 680) - 48);
        const dpr = Math.min(2, window.devicePixelRatio || 1);

        // 先在离屏 Fragment 中渲染完所有页再一次性替换，避免刷新参数时页面闪白
        const fragment = document.createDocumentFragment();

        for (let pageIndex = 1; pageIndex <= numPages; pageIndex += 1) {
          if (cancelled) return;
          const page = await pdfDoc.getPage(pageIndex);
          if (cancelled) return;

          const baseViewport = page.getViewport({ scale: 1 });
          const fitScale = Math.min(1.4, availWidth / Math.max(1, baseViewport.width));
          const cssViewport = page.getViewport({ scale: fitScale });
          const renderViewport = page.getViewport({ scale: fitScale * dpr });

          const pageWrap = document.createElement('div');
          pageWrap.className =
            'relative mx-auto overflow-hidden rounded-[6px] bg-white shadow-[0_2px_14px_rgba(0,0,0,0.09)] ring-1 ring-black/8';
          pageWrap.style.width = `${Math.round(cssViewport.width)}px`;
          pageWrap.style.height = `${Math.round(cssViewport.height)}px`;

          const canvas = document.createElement('canvas');
          canvas.width = Math.max(1, Math.floor(renderViewport.width));
          canvas.height = Math.max(1, Math.floor(renderViewport.height));
          canvas.style.width = `${Math.round(cssViewport.width)}px`;
          canvas.style.height = `${Math.round(cssViewport.height)}px`;
          canvas.style.display = 'block';

          const ctx = canvas.getContext('2d');
          if (ctx) {
            const renderTask = page.render({
              canvas,
              canvasContext: ctx,
              viewport: renderViewport,
            });
            activeRenderTasks.push(renderTask);
            await renderTask.promise;
          }
          if (cancelled) return;

          pageWrap.appendChild(canvas);
          if (numPages > 1) {
            const badge = document.createElement('div');
            badge.textContent = `${pageIndex} / ${numPages}`;
            badge.className =
              'pointer-events-none absolute bottom-2 right-2.5 rounded bg-black/50 px-1.5 py-0.5 text-[10px] font-medium text-white/90';
            pageWrap.appendChild(badge);
          }

          fragment.appendChild(pageWrap);
        }

        if (!cancelled && pagesHostRef.current) {
          pagesHostRef.current.replaceChildren(fragment);
        }
      } catch (err) {
        if (cancelled) return;
        const msg = err instanceof Error ? err.message : String(err);
        if (msg.toLowerCase().includes('cancel')) return;
        setErrorMsg(`预览渲染失败：${msg}`);
      }
    };

    void renderAllPages();

    return () => {
      cancelled = true;
      for (const task of activeRenderTasks) {
        try {
          task.cancel();
        } catch {
          // ignore
        }
      }
      if (pdfDoc) {
        void pdfDoc.cleanup(false);
      }
      if (loadingTask) {
        void loadingTask.destroy();
      }
    };
  }, [pdfBytes, containerWidth, onTotalPagesChange]);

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
