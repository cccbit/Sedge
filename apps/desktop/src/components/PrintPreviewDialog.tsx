import React, { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import {
  Check,
  ChevronDown,
  CircleHelp,
  FileText,
  Loader2,
  Printer,
  RectangleHorizontal,
  RectangleVertical,
  X,
} from 'lucide-react';
import { toast } from 'sonner';
import { useTranslation } from '@sedge/i18n';
import { PdfPagesCanvasViewer } from '../../../../packages/editor-shared/src/PdfPagesCanvasViewer';
import {
  closePrintWorker,
  exportCurrentPageToPdfWithOptions,
  isTauriRuntime,
  listSystemPrinters,
  pickSavePdfDialog,
  preparePrintWorkerContent,
  printCurrentPageToPrinter,
  renderPrintPreviewPdf,
  showSystemPrintDialog,
  writeExportedPdfBytes,
  type NativePrintOptions,
  type SystemPrinterInfo,
} from '../platform/tauri-adapter';
import { mountPrintDocumentLayer, mountPrintImageLayer } from '../services/document-export';
import { createExportToast } from '../services/export-toast';

export type BoardPrintScope = 'all' | 'selection' | 'viewport';
export type BoardPrintBackground = 'white' | 'dark';

export interface BoardPrintOptionsConfig {
  readonly hasSelection: boolean;
  readonly initialScope: BoardPrintScope;
  readonly initialBackground: BoardPrintBackground;
  readonly initialIncludeGrid: boolean;
  readonly renderImage: (opts: {
    scope: BoardPrintScope;
    background: BoardPrintBackground;
    includeGrid: boolean;
  }) => string | null;
}

export type PrintPreviewSource =
  | {
      readonly kind: 'document' | 'markdown';
      readonly content: string;
      readonly title: string;
      readonly resolveAssetUrl?: (assetSubPath: string) => Promise<string | null>;
    }
  | {
      readonly kind: 'image';
      readonly dataUrl: string;
      readonly title: string;
      readonly boardOptions?: BoardPrintOptionsConfig;
    };

export interface PrintPreviewDialogProps {
  readonly open: boolean;
  readonly source: PrintPreviewSource | null;
  readonly onClose: () => void;
}

type PaperSizeId = 'a4' | 'letter' | 'a3' | 'b5' | 'legal';
type MarginPresetId = 'default' | 'narrow' | 'none' | 'custom';

interface CustomMarginsMm {
  readonly top: number;
  readonly bottom: number;
  readonly left: number;
  readonly right: number;
}

const DEFAULT_CUSTOM_MARGINS_MM: CustomMarginsMm = {
  top: 19,
  bottom: 19,
  left: 19,
  right: 19,
};

const SAVE_AS_PDF_TARGET = '__SEDGE_SAVE_AS_PDF__';

const PAPER_SIZES: ReadonlyArray<{
  id: PaperSizeId;
  label: string;
  widthIn: number;
  heightIn: number;
}> = [
  { id: 'a4', label: 'A4', widthIn: 8.27, heightIn: 11.69 },
  { id: 'letter', label: 'Letter', widthIn: 8.5, heightIn: 11.0 },
  { id: 'a3', label: 'A3', widthIn: 11.69, heightIn: 16.54 },
  { id: 'b5', label: 'B5', widthIn: 6.93, heightIn: 9.84 },
  { id: 'legal', label: 'Legal', widthIn: 8.5, heightIn: 14.0 },
];

const MARGIN_PRESETS: ReadonlyArray<{
  id: MarginPresetId;
  labelKey: 'marginDefault' | 'marginNarrow' | 'marginNone' | 'marginCustom';
  valueIn: number;
}> = [
  { id: 'default', labelKey: 'marginDefault', valueIn: 0.75 },
  { id: 'narrow', labelKey: 'marginNarrow', valueIn: 0.4 },
  { id: 'none', labelKey: 'marginNone', valueIn: 0 },
  { id: 'custom', labelKey: 'marginCustom', valueIn: 0.75 },
];

function mmToInches(mm: number): number {
  const clamped = Math.max(0, Math.min(80, Number.isFinite(mm) ? mm : 0));
  return Number((clamped / 25.4).toFixed(4));
}

function base64ToUint8Array(base64: string): Uint8Array {
  const binary = window.atob(base64);
  const len = binary.length;
  const bytes = new Uint8Array(len);
  for (let i = 0; i < len; i += 1) {
    bytes[i] = binary.charCodeAt(i);
  }
  return bytes;
}

function isValidPageRangeSyntax(input: string): boolean {
  const trimmed = input.trim();
  if (!trimmed) return true;
  return /^\d+(\s*-\s*\d+)?(\s*,\s*\d+(\s*-\s*\d+)?)*$/.test(trimmed);
}

export const PrintPreviewDialog: React.FC<PrintPreviewDialogProps> = ({
  open,
  source,
  onClose,
}) => {
  const { t } = useTranslation(['shell', 'common']);
  const [target, setTarget] = useState<string>(SAVE_AS_PDF_TARGET);
  const [targetMenuOpen, setTargetMenuOpen] = useState(false);
  const [printers, setPrinters] = useState<SystemPrinterInfo[]>([]);
  const [loadingPrinters, setLoadingPrinters] = useState(false);

  const [orientation, setOrientation] = useState<'portrait' | 'landscape'>('portrait');
  const [paperSize, setPaperSize] = useState<PaperSizeId>('a4');
  const [scalePercent, setScalePercent] = useState<number>(100);
  const [marginPreset, setMarginPreset] = useState<MarginPresetId>('default');
  const [customMarginsMm, setCustomMarginsMm] = useState<CustomMarginsMm>(DEFAULT_CUSTOM_MARGINS_MM);
  const [pageRanges, setPageRanges] = useState<string>('');

  const [boardScope, setBoardScope] = useState<BoardPrintScope>('all');
  const [boardBackground, setBoardBackground] = useState<BoardPrintBackground>('white');
  const [boardIncludeGrid, setBoardIncludeGrid] = useState<boolean>(false);
  const [activeImageDataUrl, setActiveImageDataUrl] = useState<string | null>(null);
  const [contentVersion, setContentVersion] = useState<number>(0);

  const [layerReady, setLayerReady] = useState(false);
  const [previewPdfBase64, setPreviewPdfBase64] = useState<string | null>(null);
  const [previewBytes, setPreviewBytes] = useState<Uint8Array | null>(null);
  const [previewLoading, setPreviewLoading] = useState(false);
  const [previewError, setPreviewError] = useState<string | null>(null);
  const [previewUnsupported, setPreviewUnsupported] = useState(false);

  const [submitting, setSubmitting] = useState(false);

  const backdropMouseDownRef = useRef(false);
  const targetMenuRef = useRef<HTMLDivElement | null>(null);
  const renderSeqRef = useRef(0);
  const previewOptionsKeyRef = useRef<string>('');

  // 当打开新内容时，重置基础状态（白板默认按横向更友好，文档默认纵向）
  useEffect(() => {
    if (!open || !source) return;
    setTarget(SAVE_AS_PDF_TARGET);
    setTargetMenuOpen(false);
    setOrientation(source.kind === 'image' ? 'landscape' : 'portrait');
    setPaperSize('a4');
    setScalePercent(100);
    setMarginPreset(source.kind === 'image' ? 'narrow' : 'default');
    setCustomMarginsMm(DEFAULT_CUSTOM_MARGINS_MM);
    setPageRanges('');
    if (source.kind === 'image') {
      setBoardScope(source.boardOptions?.initialScope ?? 'all');
      setBoardBackground(source.boardOptions?.initialBackground ?? 'white');
      setBoardIncludeGrid(source.boardOptions?.initialIncludeGrid ?? false);
      setActiveImageDataUrl(source.dataUrl);
    } else {
      setActiveImageDataUrl(null);
    }
    setPreviewPdfBase64(null);
    setPreviewBytes(null);
    setPreviewError(null);
    setPreviewUnsupported(false);
    previewOptionsKeyRef.current = '';
  }, [open, source]);

  // 白板范围/背景/网格参数变化时重新生成待打印位图
  const handleBoardOptionChange = useCallback(
    (patch: {
      scope?: BoardPrintScope;
      background?: BoardPrintBackground;
      includeGrid?: boolean;
    }) => {
      if (!source || source.kind !== 'image' || !source.boardOptions) return;
      const nextScope = patch.scope ?? boardScope;
      const nextBackground = patch.background ?? boardBackground;
      const nextIncludeGrid = patch.includeGrid ?? boardIncludeGrid;
      const nextDataUrl = source.boardOptions.renderImage({
        scope: nextScope,
        background: nextBackground,
        includeGrid: nextIncludeGrid,
      });
      if (!nextDataUrl) {
        toast.error(
          nextScope === 'selection'
            ? t('shell:printPreview.noBoardSelection')
            : t('shell:printPreview.boardPreviewFailed')
        );
        return;
      }
      setBoardScope(nextScope);
      setBoardBackground(nextBackground);
      setBoardIncludeGrid(nextIncludeGrid);
      setActiveImageDataUrl(nextDataUrl);
      previewOptionsKeyRef.current = '';
    },
    [source, boardScope, boardBackground, boardIncludeGrid]
  );

  // 枚举系统打印机列表
  useEffect(() => {
    if (!open || !isTauriRuntime()) {
      setPrinters([]);
      return;
    }
    let cancelled = false;
    setLoadingPrinters(true);
    void listSystemPrinters()
      .then((list) => {
        if (!cancelled) setPrinters(list);
      })
      .catch(() => {
        if (!cancelled) setPrinters([]);
      })
      .finally(() => {
        if (!cancelled) setLoadingPrinters(false);
      });
    return () => {
      cancelled = true;
    };
  }, [open]);

  // 挂载 @media print 隔离层（供系统打印对话框使用）并同步到隐藏离屏打印窗口（供 PrintToPdf 零闪屏预览与直打使用）
  useEffect(() => {
    if (!open || !source) {
      setLayerReady(false);
      return;
    }
    const currentImageUrl =
      source.kind === 'image' ? activeImageDataUrl ?? source.dataUrl : null;
    if (source.kind === 'image' && !currentImageUrl) {
      return;
    }
    let cancelled = false;
    let cleanupFn: (() => void) | null = null;

    const mount = async () => {
      try {
        const res =
          source.kind === 'image'
            ? await mountPrintImageLayer({
                dataUrl: currentImageUrl!,
                title: source.title,
              })
            : await mountPrintDocumentLayer({
                contentKind: source.kind,
                content: source.content,
                title: source.title,
                resolveAssetUrl: source.resolveAssetUrl,
              });
        if (cancelled) {
          res.cleanup();
          return;
        }
        cleanupFn = res.cleanup;

        if (isTauriRuntime()) {
          const printStyleEl = document.getElementById('sedge-print-style');
          const printRootEl = document.getElementById('sedge-print-root');
          const stylesheetHrefs = Array.from(
            document.querySelectorAll('link[rel="stylesheet"]')
          )
            .map((link) => (link as HTMLLinkElement).href)
            .filter(Boolean);
          // 开发态下 Vite 会将 KaTeX 等 CSS 注入 <style>，一并带上保证公式正常排版
          const extraKatexCss = Array.from(document.querySelectorAll('style'))
            .filter((el) => el.id !== 'sedge-print-style' && el.textContent?.includes('.katex'))
            .map((el) => el.textContent ?? '')
            .join('\n');
          const workerCss = [
            extraKatexCss,
            printStyleEl?.textContent ?? '',
            '#sedge-print-root { display: block !important; }',
          ].join('\n');

          await preparePrintWorkerContent({
            title: source.title || t('common:untitled.document'),
            css: workerCss,
            bodyHtml: printRootEl?.innerHTML ?? '',
            stylesheetHrefs,
          });
          if (cancelled) {
            res.cleanup();
            return;
          }
        }

        setLayerReady(true);
        setContentVersion((v) => v + 1);
      } catch (err) {
        if (!cancelled) {
          setPreviewError(err instanceof Error ? err.message : String(err));
        }
      }
    };

    void mount();

    return () => {
      cancelled = true;
      cleanupFn?.();
    };
  }, [open, source, activeImageDataUrl]);

  // 仅在弹窗关闭或组件卸载时销毁离屏打印窗口，避免切换白板范围/背景时反复创建销毁
  useEffect(() => {
    if (!open) return;
    return () => {
      if (isTauriRuntime()) {
        void closePrintWorker();
      }
    };
  }, [open]);

  const pageRangeValid = useMemo(() => isValidPageRangeSyntax(pageRanges), [pageRanges]);

  const nativePrintOptions = useMemo<NativePrintOptions>(() => {
    const paper = PAPER_SIZES.find((p) => p.id === paperSize) ?? PAPER_SIZES[0]!;
    const margin = MARGIN_PRESETS.find((m) => m.id === marginPreset) ?? MARGIN_PRESETS[0]!;
    const isCustom = marginPreset === 'custom';
    const trimmedRange = pageRanges.trim();
    return {
      orientation,
      pageWidth: paper.widthIn,
      pageHeight: paper.heightIn,
      scaleFactor: Number((scalePercent / 100).toFixed(2)),
      marginTop: isCustom ? mmToInches(customMarginsMm.top) : margin.valueIn,
      marginBottom: isCustom ? mmToInches(customMarginsMm.bottom) : margin.valueIn,
      marginLeft: isCustom ? mmToInches(customMarginsMm.left) : margin.valueIn,
      marginRight: isCustom ? mmToInches(customMarginsMm.right) : margin.valueIn,
      pageRanges: trimmedRange && pageRangeValid ? trimmedRange : undefined,
      shouldPrintBackgrounds: true,
      shouldPrintHeaderAndFooter: false,
    };
  }, [
    orientation,
    paperSize,
    scalePercent,
    marginPreset,
    customMarginsMm,
    pageRanges,
    pageRangeValid,
  ]);

  const optionsKey = useMemo(
    () => `${contentVersion}:${JSON.stringify(nativePrintOptions)}`,
    [contentVersion, nativePrintOptions]
  );

  // 参数变化时防抖生成真实 PDF 预览
  useEffect(() => {
    if (!open || !layerReady) return;
    if (!pageRangeValid) return;

    if (!isTauriRuntime()) {
      setPreviewUnsupported(true);
      return;
    }

    const seq = ++renderSeqRef.current;
    const timer = window.setTimeout(() => {
      setPreviewLoading(true);
      setPreviewError(null);
      void renderPrintPreviewPdf(nativePrintOptions)
        .then((base64) => {
          if (seq !== renderSeqRef.current) return;
          setPreviewUnsupported(false);
          setPreviewPdfBase64(base64);
          setPreviewBytes(base64ToUint8Array(base64));
          previewOptionsKeyRef.current = optionsKey;
        })
        .catch((err) => {
          if (seq !== renderSeqRef.current) return;
          const msg = err instanceof Error ? err.message : String(err);
          if (msg.includes('UNSUPPORTED_PLATFORM_PDF')) {
            setPreviewUnsupported(true);
          } else {
            setPreviewError(msg);
          }
        })
        .finally(() => {
          if (seq === renderSeqRef.current) {
            setPreviewLoading(false);
          }
        });
    }, 220);

    return () => {
      window.clearTimeout(timer);
    };
  }, [open, layerReady, nativePrintOptions, optionsKey, pageRangeValid]);

  // Esc 关闭弹窗（若下拉菜单打开则先关菜单）
  useEffect(() => {
    if (!open) return;
    const onKeyDown = (e: KeyboardEvent) => {
      if (e.key !== 'Escape' || e.defaultPrevented) return;
      if (targetMenuOpen) {
        setTargetMenuOpen(false);
        return;
      }
      if (!submitting) {
        onClose();
      }
    };
    window.addEventListener('keydown', onKeyDown);
    return () => window.removeEventListener('keydown', onKeyDown);
  }, [open, targetMenuOpen, submitting, onClose]);

  // 点击目标下拉菜单外部关闭
  useEffect(() => {
    if (!targetMenuOpen) return;
    const onMouseDown = (e: MouseEvent) => {
      if (targetMenuRef.current && !targetMenuRef.current.contains(e.target as Node)) {
        setTargetMenuOpen(false);
      }
    };
    window.addEventListener('mousedown', onMouseDown);
    return () => window.removeEventListener('mousedown', onMouseDown);
  }, [targetMenuOpen]);

  const handlePrimaryAction = useCallback(async () => {
    if (!source || submitting) return;
    if (!pageRangeValid) {
      toast.error(t('shell:printPreview.invalidPageRange'));
      return;
    }

    const isPdfTarget = target === SAVE_AS_PDF_TARGET;
    const baseTitle = source.title || t('common:untitled.document');

    if (isPdfTarget) {
      const fileName = `${baseTitle}.pdf`;
      const exportToast = createExportToast(fileName);
      setSubmitting(true);
      try {
        if (!isTauriRuntime()) {
          window.print();
          exportToast.success({ fileName, allowOpen: false });
          return;
        }

        const targetPath = await pickSavePdfDialog(fileName);
        if (!targetPath) {
          exportToast.cancel();
          return;
        }
        exportToast.start();

        // 若当前预览 PDF 与最新参数完全一致，直接把内存 PDF 落盘，无需重复排版
        if (previewPdfBase64 && previewOptionsKeyRef.current === optionsKey) {
          const savedPath = await writeExportedPdfBytes(targetPath, previewPdfBase64);
          exportToast.success({ savedPath });
          onClose();
          return;
        }

        const savedPath = await exportCurrentPageToPdfWithOptions(targetPath, nativePrintOptions);
        exportToast.success({ savedPath });
        onClose();
      } catch (err) {
        const msg = err instanceof Error ? err.message : String(err);
        if (msg.includes('UNSUPPORTED_PLATFORM_PDF')) {
          window.print();
          exportToast.success({ fileName, allowOpen: false });
        } else {
          exportToast.error(err);
        }
      } finally {
        setSubmitting(false);
      }
      return;
    }

    // 直接发送到所选系统打印机
    setSubmitting(true);
    try {
      await printCurrentPageToPrinter({
        ...nativePrintOptions,
        printerName: target,
      });
      toast.success(t('shell:printPreview.sentToPrinter', { printer: target }));
      onClose();
    } catch (err) {
      toast.error(err instanceof Error ? err.message : String(err));
    } finally {
      setSubmitting(false);
    }
  }, [
    source,
    submitting,
    pageRangeValid,
    target,
    previewPdfBase64,
    optionsKey,
    nativePrintOptions,
    onClose,
  ]);

  const handleOpenSystemDialog = useCallback(async () => {
    if (submitting) return;
    try {
      if (isTauriRuntime()) {
        await showSystemPrintDialog();
      } else {
        window.print();
      }
    } catch (err) {
      toast.error(err instanceof Error ? err.message : String(err));
    }
  }, [submitting]);

  if (!open || !source) return null;

  const isPdfTarget = target === SAVE_AS_PDF_TARGET;
  const targetDisplayName = isPdfTarget ? t('shell:printPreview.saveAsPdf') : target;

  return (
    <div
      className="fixed inset-0 z-[var(--z-modal)] flex items-center justify-center bg-[var(--backdrop-overlay)] p-6"
      onMouseDown={(e) => {
        backdropMouseDownRef.current = e.target === e.currentTarget;
      }}
      onClick={(e) => {
        if (backdropMouseDownRef.current && e.target === e.currentTarget && !submitting) {
          onClose();
        }
        backdropMouseDownRef.current = false;
      }}
    >
      <div
        role="dialog"
        aria-modal="true"
        aria-label={t('shell:printPreview.title')}
        className="sedge-settings-enter relative flex h-[min(680px,calc(100vh-72px))] w-[min(940px,calc(100vw-72px))] min-h-0 overflow-hidden rounded-[var(--radius-xl)] border border-[var(--border-default)] bg-[var(--bg-app)] text-[var(--fg-primary)] shadow-[var(--shadow-xl)]"
      >
        {/* 左侧参数控制面板 */}
        <aside className="flex w-[260px] shrink-0 flex-col border-r border-[var(--border-subtle)] bg-[var(--bg-sidebar)]">
          <div className="flex h-12 shrink-0 items-center justify-center border-b border-[var(--border-subtle)] px-4">
            <span className="truncate select-none text-[14px] font-semibold text-[var(--fg-primary)]" title={t('shell:printPreview.title')}>
              {t('shell:printPreview.title')}
            </span>
          </div>

          <div className="sedge-scroll flex-1 space-y-5 overflow-y-auto px-4 py-4">
            {/* 目标：保存为 PDF / 系统打印机 */}
            <div ref={targetMenuRef} className="relative space-y-2">
              <div className="text-[12.5px] font-medium text-[var(--fg-secondary)]">{t('shell:printPreview.destination')}</div>
              <button
                type="button"
                onClick={() => setTargetMenuOpen((v) => !v)}
                title={targetDisplayName}
                className="flex h-9 w-full items-center justify-between gap-2 rounded-lg border border-[var(--border-default)] bg-[var(--bg-surface)] px-3 text-left text-[13px] text-[var(--fg-primary)] transition-colors hover:border-[var(--border-strong)] cursor-pointer"
              >
                <span className="flex min-w-0 items-center gap-2">
                  {isPdfTarget ? (
                    <FileText className="h-4 w-4 shrink-0 text-[var(--fg-secondary)]" />
                  ) : (
                    <Printer className="h-4 w-4 shrink-0 text-[var(--fg-secondary)]" />
                  )}
                  <span className="truncate">{targetDisplayName}</span>
                </span>
                <ChevronDown className="h-3.5 w-3.5 shrink-0 text-[var(--fg-muted)]" />
              </button>

              {targetMenuOpen && (
                <div className="sedge-scroll absolute left-0 right-0 top-[calc(100%+4px)] z-20 max-h-[280px] overflow-y-auto rounded-[var(--radius-lg)] border border-[var(--border-default)] bg-[var(--bg-elevated)] p-1 shadow-[var(--shadow-lg)]">
                  <button
                    type="button"
                    onClick={() => {
                      setTarget(SAVE_AS_PDF_TARGET);
                      setTargetMenuOpen(false);
                    }}
                    className={`flex w-full items-center justify-between gap-2 rounded-[var(--radius-sm)] px-2.5 py-2 text-left text-[13px] transition-colors cursor-pointer ${
                      isPdfTarget
                        ? 'bg-[var(--bg-active)] font-medium text-[var(--fg-primary)]'
                        : 'text-[var(--fg-primary)] hover:bg-[var(--bg-hover)]'
                    }`}
                  >
                    <span className="flex min-w-0 items-center gap-2">
                      <FileText className="h-4 w-4 shrink-0 text-[var(--fg-secondary)]" />
                      <span className="truncate">{t('shell:printPreview.saveAsPdf')}</span>
                    </span>
                    {isPdfTarget && <Check className="h-3.5 w-3.5 shrink-0 text-[var(--accent)]" />}
                  </button>

                  {(loadingPrinters || printers.length > 0) && (
                    <>
                      <div className="my-1 border-t border-[var(--border-subtle)]" />
                      <div className="px-2.5 py-1 text-[11px] font-medium text-[var(--fg-muted)]">
                        {t('shell:printPreview.printers')}
                      </div>
                      {loadingPrinters && printers.length === 0 ? (
                        <div className="flex items-center gap-2 px-2.5 py-2 text-xs text-[var(--fg-muted)]">
                          <Loader2 className="h-3.5 w-3.5 animate-spin" />
                          <span>{t('shell:printPreview.loadingPrinters')}</span>
                        </div>
                      ) : (
                        printers.map((p) => {
                          const selected = target === p.name;
                          return (
                            <button
                              key={p.name}
                              type="button"
                              onClick={() => {
                                setTarget(p.name);
                                setTargetMenuOpen(false);
                              }}
                              className={`flex w-full items-center justify-between gap-2 rounded-[var(--radius-sm)] px-2.5 py-2 text-left text-[13px] transition-colors cursor-pointer ${
                                selected
                                  ? 'bg-[var(--bg-active)] font-medium text-[var(--fg-primary)]'
                                  : 'text-[var(--fg-primary)] hover:bg-[var(--bg-hover)]'
                              }`}
                            >
                              <span className="flex min-w-0 items-center gap-2">
                                <Printer className="h-4 w-4 shrink-0 text-[var(--fg-secondary)]" />
                                <span className="truncate">{p.name}</span>
                              </span>
                              {selected ? (
                                <Check className="h-3.5 w-3.5 shrink-0 text-[var(--accent)]" />
                              ) : p.isDefault ? (
                                <span className="shrink-0 rounded bg-[var(--bg-active)] px-1.5 py-0.5 text-[10px] text-[var(--fg-muted)]">
                                  {t('shell:printPreview.defaultBadge')}
                                </span>
                              ) : null}
                            </button>
                          );
                        })
                      )}
                    </>
                  )}
                </div>
              )}
            </div>

            <div className="border-t border-[var(--border-subtle)]" />

            {/* 方向 */}
            <div className="space-y-2">
              <div className="text-[12.5px] font-medium text-[var(--fg-secondary)]">{t('shell:printPreview.orientation')}</div>
              <div className="grid grid-cols-2 gap-1 rounded-lg bg-[var(--bg-active)] p-1">
                <button
                  type="button"
                  onClick={() => setOrientation('portrait')}
                  className={`flex h-8 min-w-0 items-center justify-center gap-1.5 rounded-md px-1 text-[12.5px] transition-colors cursor-pointer ${
                    orientation === 'portrait'
                      ? 'bg-[var(--bg-elevated)] font-medium text-[var(--fg-primary)] shadow-xs'
                      : 'text-[var(--fg-secondary)] hover:text-[var(--fg-primary)]'
                  }`}
                >
                  <RectangleVertical className="h-3.5 w-3.5 shrink-0" />
                  <span className="truncate">{t('shell:printPreview.portrait')}</span>
                </button>
                <button
                  type="button"
                  onClick={() => setOrientation('landscape')}
                  className={`flex h-8 min-w-0 items-center justify-center gap-1.5 rounded-md px-1 text-[12.5px] transition-colors cursor-pointer ${
                    orientation === 'landscape'
                      ? 'bg-[var(--bg-elevated)] font-medium text-[var(--fg-primary)] shadow-xs'
                      : 'text-[var(--fg-secondary)] hover:text-[var(--fg-primary)]'
                  }`}
                >
                  <RectangleHorizontal className="h-3.5 w-3.5 shrink-0" />
                  <span className="truncate">{t('shell:printPreview.landscape')}</span>
                </button>
              </div>
            </div>

            <div className="border-t border-[var(--border-subtle)]" />

            {/* 纸张大小 */}
            <div className="flex items-center justify-between gap-3">
              <label
                htmlFor="sedge-print-paper-size"
                className="min-w-0 truncate text-[12.5px] font-medium text-[var(--fg-secondary)]"
              >
                {t('shell:printPreview.paperSize')}
              </label>
              <select
                id="sedge-print-paper-size"
                value={paperSize}
                onChange={(e) => setPaperSize(e.target.value as PaperSizeId)}
                className="h-8 w-[124px] shrink-0 rounded-lg border border-[var(--border-default)] bg-[var(--bg-surface)] px-2.5 text-[12.5px] text-[var(--fg-primary)] outline-none transition-colors focus:border-[var(--accent)] cursor-pointer"
              >
                {PAPER_SIZES.map((p) => (
                  <option key={p.id} value={p.id}>
                    {p.label}
                  </option>
                ))}
              </select>
            </div>

            <div className="border-t border-[var(--border-subtle)]" />

            {/* 缩放 */}
            <div className="space-y-2">
              <div className="flex items-center justify-between">
                <label
                  htmlFor="sedge-print-scale"
                  className="text-[12.5px] font-medium text-[var(--fg-secondary)]"
                >
                  {t('shell:printPreview.scale')}
                </label>
                <span className="font-mono text-[12px] text-[var(--fg-muted)]">
                  {scalePercent}%
                </span>
              </div>
              <input
                id="sedge-print-scale"
                type="range"
                min={50}
                max={200}
                step={5}
                value={scalePercent}
                onChange={(e) => setScalePercent(Number(e.target.value))}
                className="h-1.5 w-full cursor-pointer accent-[var(--accent)]"
              />
            </div>

            <div className="border-t border-[var(--border-subtle)]" />

            {/* 页边距 */}
            <div className="space-y-2.5">
              <div className="flex items-center justify-between gap-3">
                <label
                  htmlFor="sedge-print-margin"
                  className="min-w-0 truncate text-[12.5px] font-medium text-[var(--fg-secondary)]"
                >
                  {t('shell:printPreview.margins')}
                </label>
                <select
                  id="sedge-print-margin"
                  value={marginPreset}
                  onChange={(e) => setMarginPreset(e.target.value as MarginPresetId)}
                  className="h-8 w-[124px] shrink-0 rounded-lg border border-[var(--border-default)] bg-[var(--bg-surface)] px-2.5 text-[12.5px] text-[var(--fg-primary)] outline-none transition-colors focus:border-[var(--accent)] cursor-pointer"
                >
                  {MARGIN_PRESETS.map((m) => (
                    <option key={m.id} value={m.id}>
                      {t(`shell:printPreview.${m.labelKey}`)}
                    </option>
                  ))}
                </select>
              </div>

              {marginPreset === 'custom' && (
                <div className="grid grid-cols-2 gap-2 pt-0.5">
                  {(
                    [
                      ['top', 'marginTop'],
                      ['bottom', 'marginBottom'],
                      ['left', 'marginLeft'],
                      ['right', 'marginRight'],
                    ] as const
                  ).map(([side, labelKey]) => (
                    <label
                      key={side}
                      className="flex items-center justify-between gap-1.5 rounded-lg border border-[var(--border-default)] bg-[var(--bg-surface)] px-2 py-1 text-[12px] text-[var(--fg-secondary)] focus-within:border-[var(--accent)]"
                    >
                      <span className="shrink-0">{t(`shell:printPreview.${labelKey}`)}</span>
                      <div className="flex items-center gap-1">
                        <input
                          type="number"
                          min={0}
                          max={80}
                          step={1}
                          value={customMarginsMm[side]}
                          onChange={(e) => {
                            const next = Number(e.target.value);
                            setCustomMarginsMm((prev) => ({
                              ...prev,
                              [side]: Number.isFinite(next) ? Math.max(0, Math.min(80, next)) : 0,
                            }));
                          }}
                          className="w-11 bg-transparent text-right font-mono text-[12px] text-[var(--fg-primary)] outline-none"
                        />
                        <span className="text-[11px] text-[var(--fg-muted)]">mm</span>
                      </div>
                    </label>
                  ))}
                </div>
              )}
            </div>

            {source.kind === 'image' && source.boardOptions ? (
              <>
                <div className="border-t border-[var(--border-subtle)]" />

                {/* 白板专属：打印范围 */}
                <div className="space-y-2">
                  <div className="text-[12.5px] font-medium text-[var(--fg-secondary)]">{t('shell:printPreview.scope')}</div>
                  <div className="grid grid-cols-3 gap-1 rounded-lg bg-[var(--bg-active)] p-1">
                    {(
                      [
                        { id: 'all', label: t('shell:printPreview.scopeAll'), disabled: false },
                        {
                          id: 'selection',
                          label: t('shell:printPreview.scopeSelection'),
                          disabled: !source.boardOptions.hasSelection,
                        },
                        { id: 'viewport', label: t('shell:printPreview.scopeViewport'), disabled: false },
                      ] as const
                    ).map((opt) => (
                      <button
                        key={opt.id}
                        type="button"
                        disabled={opt.disabled}
                        onClick={() => handleBoardOptionChange({ scope: opt.id })}
                        title={opt.disabled ? t('shell:printPreview.selectBoardElementsFirst') : opt.label}
                        className={`flex h-7 min-w-0 items-center justify-center rounded-md px-1 text-[12px] transition-colors ${
                          opt.disabled
                            ? 'cursor-not-allowed text-[var(--fg-muted)]/50'
                            : boardScope === opt.id
                              ? 'bg-[var(--bg-elevated)] font-medium text-[var(--fg-primary)] shadow-xs cursor-pointer'
                              : 'text-[var(--fg-secondary)] hover:text-[var(--fg-primary)] cursor-pointer'
                        }`}
                      >
                        <span className="truncate">{opt.label}</span>
                      </button>
                    ))}
                  </div>
                </div>

                {/* 白板专属：背景与网格 */}
                <div className="flex items-center justify-between gap-3">
                  <span className="min-w-0 truncate text-[12.5px] font-medium text-[var(--fg-secondary)]">
                    {t('shell:printPreview.background')}
                  </span>
                  <div className="grid w-[124px] shrink-0 grid-cols-2 gap-1 rounded-lg bg-[var(--bg-active)] p-0.5">
                    {(
                      [
                        { id: 'white', label: t('shell:printPreview.bgWhite') },
                        { id: 'dark', label: t('shell:printPreview.bgDark') },
                      ] as const
                    ).map((opt) => (
                      <button
                        key={opt.id}
                        type="button"
                        onClick={() => handleBoardOptionChange({ background: opt.id })}
                        className={`flex h-7 min-w-0 items-center justify-center rounded-md px-1 text-[12px] transition-colors cursor-pointer ${
                          boardBackground === opt.id
                            ? 'bg-[var(--bg-elevated)] font-medium text-[var(--fg-primary)] shadow-xs'
                            : 'text-[var(--fg-secondary)] hover:text-[var(--fg-primary)]'
                        }`}
                      >
                        <span className="truncate">{opt.label}</span>
                      </button>
                    ))}
                  </div>
                </div>

                <label className="flex items-center justify-between gap-3 cursor-pointer">
                  <span className="text-[12.5px] font-medium text-[var(--fg-secondary)]">
                    {t('shell:printPreview.includeGrid')}
                  </span>
                  <input
                    type="checkbox"
                    checked={boardIncludeGrid}
                    onChange={(e) => handleBoardOptionChange({ includeGrid: e.target.checked })}
                    className="h-4 w-4 accent-[var(--accent)] cursor-pointer"
                  />
                </label>
              </>
            ) : source.kind !== 'image' ? (
              <>
                <div className="border-t border-[var(--border-subtle)]" />

                {/* 页码范围 */}
                <div className="space-y-2">
                  <div className="flex items-center gap-1.5">
                    <label
                      htmlFor="sedge-print-page-ranges"
                      className="text-[12.5px] font-medium text-[var(--fg-secondary)]"
                    >
                      {t('shell:printPreview.pageRanges')}
                    </label>
                    <span className="group relative inline-flex items-center">
                      <CircleHelp
                        className="h-3.5 w-3.5 cursor-help text-[var(--fg-muted)] transition-colors group-hover:text-[var(--fg-primary)]"
                        aria-label={t('shell:printPreview.pageRangesHint')}
                      />
                      <span
                        role="tooltip"
                        className="pointer-events-none absolute bottom-full left-1/2 z-30 mb-1.5 -translate-x-1/2 whitespace-nowrap rounded-md border border-[var(--border-default)] bg-[var(--bg-elevated)] px-2 py-1 text-[11px] text-[var(--fg-primary)] opacity-0 shadow-[var(--shadow-md)] transition-opacity duration-150 group-hover:opacity-100"
                      >
                        {t('shell:printPreview.pageRangesHint')}
                      </span>
                    </span>
                  </div>
                  <input
                    id="sedge-print-page-ranges"
                    type="text"
                    value={pageRanges}
                    onChange={(e) => setPageRanges(e.target.value)}
                    placeholder={t('shell:printPreview.pageRangesPlaceholder')}
                    className={`h-8 w-full rounded-lg border bg-[var(--bg-surface)] px-2.5 text-[12.5px] text-[var(--fg-primary)] placeholder:text-[var(--fg-muted)]/70 outline-none transition-colors ${
                      pageRangeValid
                        ? 'border-[var(--border-default)] focus:border-[var(--accent)]'
                        : 'border-red-500/70 focus:border-red-500'
                    }`}
                  />
                  {!pageRangeValid && (
                    <p className="text-[11px] text-red-500">{t('shell:printPreview.pageRangesExample')}</p>
                  )}
                </div>
              </>
            ) : null}
          </div>

          {/* 左侧栏底部：系统打印对话框入口 */}
          <div className="shrink-0 border-t border-[var(--border-subtle)] px-4 py-3">
            <button
              type="button"
              onClick={() => void handleOpenSystemDialog()}
              disabled={submitting}
              title={t('shell:printPreview.systemPrintDialog')}
              className="flex h-8 w-full items-center justify-center rounded-lg border border-[var(--border-default)] bg-[var(--bg-surface)] px-3 text-[12.5px] font-medium text-[var(--fg-primary)] transition-colors hover:bg-[var(--bg-hover)] disabled:cursor-not-allowed disabled:opacity-50 cursor-pointer"
            >
              <span className="truncate">{t('shell:printPreview.systemPrintDialog')}</span>
            </button>
          </div>
        </aside>

        {/* 右侧真 PDF 预览与底部操作栏 */}
        <div className="relative flex min-w-0 flex-1 flex-col bg-[var(--bg-app)]">
          <button
            type="button"
            onClick={() => {
              if (!submitting) onClose();
            }}
            title={t('shell:printPreview.closeWithEsc')}
            aria-label={t('common:actions.close')}
            className="absolute right-3.5 top-3.5 z-10 rounded-[var(--radius-sm)] p-1 text-[var(--fg-muted)] transition-colors duration-[var(--duration-fast)] hover:bg-[var(--bg-hover)] hover:text-[var(--fg-primary)] cursor-pointer"
          >
            <X className="h-4 w-4" strokeWidth={1.75} />
          </button>

          {/* 实时刷新中的轻量浮标（保留旧预览画面，不闪烁） */}
          {previewLoading && previewBytes && (
            <div className="pointer-events-none absolute left-1/2 top-3.5 z-10 flex -translate-x-1/2 items-center gap-1.5 rounded-full border border-[var(--border-default)] bg-[var(--bg-elevated)]/95 px-3 py-1 text-[11.5px] text-[var(--fg-secondary)] shadow-[var(--shadow-sm)] backdrop-blur-sm">
              <Loader2 className="h-3 w-3 animate-spin text-[var(--accent)]" />
              <span>{t('shell:printPreview.updatingPreview')}</span>
            </div>
          )}

          {/* 预览主画布 */}
          <div
            className="sedge-scroll relative flex-1 overflow-y-auto px-6"
            style={{ scrollbarGutter: 'stable' }}
          >
            {previewUnsupported ? (
              <div className="flex h-full flex-col items-center justify-center gap-2 text-center">
                <p className="text-sm font-medium text-[var(--fg-primary)]">
                  {t('shell:printPreview.previewUnsupportedTitle')}
                </p>
                <p className="text-xs text-[var(--fg-muted)]">
                  {t('shell:printPreview.previewUnsupportedDesc')}
                </p>
              </div>
            ) : previewError ? (
              <div className="flex h-full flex-col items-center justify-center gap-2 px-6 text-center">
                <p className="text-sm font-medium text-[var(--fg-primary)]">{t('shell:printPreview.previewFailedTitle')}</p>
                <p className="max-w-md text-xs text-[var(--fg-muted)]">{previewError}</p>
              </div>
            ) : !previewBytes ? (
              <div className="flex h-full items-center justify-center gap-2 text-xs text-[var(--fg-muted)]">
                <Loader2 className="h-4 w-4 animate-spin text-[var(--accent)]" />
                <span>{t('shell:printPreview.generatingPreview')}</span>
              </div>
            ) : (
              <PdfPagesCanvasViewer pdfBytes={previewBytes} className="w-full pb-14" />
            )}
          </div>

          {/* 右下角悬浮主题色主操作按钮（无底栏背景） */}
          <div className="pointer-events-none absolute bottom-5 right-5 z-10">
            <button
              type="button"
              onClick={() => void handlePrimaryAction()}
              disabled={submitting || !pageRangeValid || (!layerReady && isTauriRuntime())}
              className="pointer-events-auto inline-flex h-9 items-center gap-1.5 rounded-lg bg-[var(--accent)] px-4 text-[13px] font-medium text-[var(--accent-fg)] shadow-[var(--shadow-md)] transition-opacity hover:opacity-90 disabled:cursor-not-allowed disabled:opacity-50 cursor-pointer"
            >
              {submitting ? (
                <Loader2 className="h-3.5 w-3.5 animate-spin" />
              ) : isPdfTarget ? (
                <FileText className="h-3.5 w-3.5" />
              ) : (
                <Printer className="h-3.5 w-3.5" />
              )}
              <span>{isPdfTarget ? t('shell:printPreview.exportAsPdf') : t('shell:printPreview.printBtn')}</span>
            </button>
          </div>
        </div>
      </div>
    </div>
  );
};
