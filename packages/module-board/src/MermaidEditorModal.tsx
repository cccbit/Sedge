import React, { useCallback, useEffect, useLayoutEffect, useMemo, useRef, useState } from 'react';
import { createPortal } from 'react-dom';
import {
  AlertCircle,
  Check,
  ChevronDown,
  Info,
  Maximize2,
  Minimize2,
  Minus,
  Plus,
  Workflow,
} from 'lucide-react';
import { useTranslation } from '@sedge/i18n';
import type { BoardMermaidStyleMode } from './types';
import {
  MERMAID_TEMPLATES,
  renderMermaidDiagram,
  type MermaidRenderResult,
  type MermaidTemplateItem,
} from './mermaidRenderer';

export interface MermaidEditorModalProps {
  readonly open: boolean;
  readonly mode: 'create' | 'edit';
  readonly initialCode?: string;
  readonly initialStyleMode?: BoardMermaidStyleMode;
  readonly isDark: boolean;
  readonly fontFamily: string;
  readonly onClose: () => void;
  readonly onConfirm: (payload: {
    code: string;
    styleMode: BoardMermaidStyleMode;
    naturalWidth: number;
    naturalHeight: number;
  }) => void;
}

const MERMAID_KEYWORDS = new Set([
  'flowchart',
  'graph',
  'sequenceDiagram',
  'classDiagram',
  'stateDiagram',
  'stateDiagram-v2',
  'erDiagram',
  'gantt',
  'pie',
  'mindmap',
  'timeline',
  'subgraph',
  'end',
  'participant',
  'actor',
  'section',
  'title',
  'dateFormat',
  'showData',
  'class',
  'TD',
  'TB',
  'LR',
  'RL',
  'BT',
]);

function detectTemplateId(code: string): string {
  const first = code.trim().split(/\r?\n/)[0]?.trim() ?? '';
  if (/^(flowchart|graph)\b/i.test(first)) return 'flowchart';
  if (/^sequenceDiagram\b/i.test(first)) return 'sequence';
  if (/^mindmap\b/i.test(first)) return 'mindmap';
  if (/^pie\b/i.test(first)) return 'pie';
  if (/^timeline\b/i.test(first)) return 'timeline';
  if (/^classDiagram\b/i.test(first)) return 'class';
  if (/^erDiagram\b/i.test(first)) return 'er';
  if (/^stateDiagram/i.test(first)) return 'state';
  if (/^gantt\b/i.test(first)) return 'gantt';
  return 'flowchart';
}

function isBuiltInTemplateCode(code: string): boolean {
  const trimmed = code.trim();
  if (!trimmed) return true;
  return MERMAID_TEMPLATES.some((t) => t.code.trim() === trimmed);
}

/** 轻量 Mermaid 语法着色（与 textarea 严格共享单行不换行字体度量，中文零错位） */
function renderHighlightedLine(line: string, isDark: boolean): React.ReactNode {
  if (!line) return '\u200B';
  const trimmed = line.trimStart();
  if (trimmed.startsWith('%%')) {
    return (
      <span className={isDark ? 'text-slate-500' : 'text-slate-400'}>{line}</span>
    );
  }

  const tokens = line.split(
    /(-->|-\.->|==>|---|-->>|->>|->|\|\|--o\{|\|\|--\|\{|\}o--\|\||\|[^|\n]*\||"[^"\n]*"|\b(?:flowchart|graph|sequenceDiagram|classDiagram|stateDiagram-v2|stateDiagram|erDiagram|gantt|pie|mindmap|timeline|subgraph|end|participant|actor|section|title|dateFormat|showData|class|TD|TB|LR|RL|BT)\b)/g
  );

  return tokens.map((tok, i) => {
    if (!tok) return null;
    if (MERMAID_KEYWORDS.has(tok)) {
      return (
        <span
          key={i}
          className={isDark ? 'font-medium text-violet-400' : 'font-medium text-violet-600'}
        >
          {tok}
        </span>
      );
    }
    if (/^(-->|-\.->|==>|---|-->>|->>|->|\|\|--o\{|\|\|--\|\{|\}o--\|\|)$/.test(tok)) {
      return (
        <span key={i} className={isDark ? 'text-amber-400' : 'text-amber-600'}>
          {tok}
        </span>
      );
    }
    if ((tok.startsWith('|') && tok.endsWith('|')) || (tok.startsWith('"') && tok.endsWith('"'))) {
      return (
        <span key={i} className={isDark ? 'text-emerald-400' : 'text-emerald-600'}>
          {tok}
        </span>
      );
    }
    return <React.Fragment key={i}>{tok}</React.Fragment>;
  });
}

const MIN_PREVIEW_ZOOM = 0.1;
const MAX_PREVIEW_ZOOM = 3;
const PREVIEW_FIT_PADDING_X = 48;
const PREVIEW_FIT_PADDING_Y = 96;
const DEFAULT_SPLIT_RATIO = 0.535;
const MIN_SPLIT_RATIO = 0.25;
const MAX_SPLIT_RATIO = 0.75;

export function clampSplitRatio(ratio: number): number {
  if (!Number.isFinite(ratio)) return DEFAULT_SPLIT_RATIO;
  return Math.max(MIN_SPLIT_RATIO, Math.min(MAX_SPLIT_RATIO, Math.round(ratio * 1000) / 1000));
}

export function computeFitPreviewZoom(
  containerWidth: number,
  containerHeight: number,
  contentWidth: number,
  contentHeight: number
): number {
  if (
    containerWidth <= 0 ||
    containerHeight <= 0 ||
    contentWidth <= 0 ||
    contentHeight <= 0
  ) {
    return 1;
  }
  const availW = Math.max(80, containerWidth - PREVIEW_FIT_PADDING_X);
  const availH = Math.max(80, containerHeight - PREVIEW_FIT_PADDING_Y);
  const fitScale = Math.min(1, availW / contentWidth, availH / contentHeight);
  return Math.max(MIN_PREVIEW_ZOOM, Math.min(1, Math.floor(fitScale * 100) / 100));
}

export const MermaidEditorModal: React.FC<MermaidEditorModalProps> = ({
  open,
  mode,
  initialCode,
  initialStyleMode = 'board',
  isDark,
  fontFamily,
  onClose,
  onConfirm,
}) => {
  const { t, i18n } = useTranslation('board');
  const defaultCode = initialCode && initialCode.trim() ? initialCode : MERMAID_TEMPLATES[0]!.code;
  const [code, setCode] = useState<string>(defaultCode);
  const [styleMode, setStyleMode] = useState<BoardMermaidStyleMode>(initialStyleMode);
  const [templateMenuOpen, setTemplateMenuOpen] = useState(false);
  const [pendingTemplate, setPendingTemplate] = useState<MermaidTemplateItem | null>(null);
  const [helpOpen, setHelpOpen] = useState(false);
  const [isFullscreen, setIsFullscreen] = useState(false);
  const [splitRatio, setSplitRatio] = useState<number>(DEFAULT_SPLIT_RATIO);
  const [isResizingSplit, setIsResizingSplit] = useState(false);

  const [preview, setPreview] = useState<MermaidRenderResult | null>(null);
  const [errorMsg, setErrorMsg] = useState<string | null>(null);
  const [rendering, setRendering] = useState(false);

  const [previewZoom, setPreviewZoom] = useState<number>(1);
  const [previewPan, setPreviewPan] = useState<{ x: number; y: number }>({ x: 0, y: 0 });
  const [isPanning, setIsPanning] = useState(false);
  const panStartRef = useRef<{ mx: number; my: number; px: number; py: number } | null>(null);
  const autoFitRef = useRef<boolean>(true);
  const prevOpenRef = useRef<boolean>(false);
  if (open && !prevOpenRef.current) {
    autoFitRef.current = true;
  }
  prevOpenRef.current = open;
  const previewRef = useRef<MermaidRenderResult | null>(null);
  previewRef.current = preview;

  const [activeLine, setActiveLine] = useState<number>(1);
  const textareaRef = useRef<HTMLTextAreaElement | null>(null);
  const highlightRef = useRef<HTMLDivElement | null>(null);
  const gutterRef = useRef<HTMLDivElement | null>(null);
  const bodyRef = useRef<HTMLDivElement | null>(null);
  const previewWrapRef = useRef<HTMLDivElement | null>(null);
  const templateMenuRef = useRef<HTMLDivElement | null>(null);

  // 打开弹窗时重置状态
  useEffect(() => {
    if (!open) return;
    const nextCode =
      initialCode && initialCode.trim() ? initialCode : MERMAID_TEMPLATES[0]!.code;
    autoFitRef.current = true;
    setCode(nextCode);
    setStyleMode(initialStyleMode);
    setTemplateMenuOpen(false);
    setPendingTemplate(null);
    setHelpOpen(false);
    setIsFullscreen(false);
    setSplitRatio(DEFAULT_SPLIT_RATIO);
    setIsResizingSplit(false);
    setPreviewPan({ x: 0, y: 0 });
    setActiveLine(1);
    setErrorMsg(null);
  }, [open, initialCode, initialStyleMode]);

  // 点击外部关闭模板菜单
  useEffect(() => {
    if (!templateMenuOpen) return;
    const onDown = (e: MouseEvent) => {
      if (templateMenuRef.current && !templateMenuRef.current.contains(e.target as Node)) {
        setTemplateMenuOpen(false);
      }
    };
    window.addEventListener('mousedown', onDown);
    return () => window.removeEventListener('mousedown', onDown);
  }, [templateMenuOpen]);

  // 防抖实时渲染预览（语法报错时保留上一帧正常 SVG，温和提示错误）
  useEffect(() => {
    if (!open) return;
    let cancelled = false;
    const timer = window.setTimeout(() => {
      setRendering(true);
      void renderMermaidDiagram(code, styleMode, isDark, fontFamily)
        .then((res) => {
          if (cancelled) return;
          setPreview(res);
          setErrorMsg(null);
          setRendering(false);
        })
        .catch((err) => {
          if (cancelled) return;
          const rawMsg = err instanceof Error ? err.message : t('mermaid.parseFailed');
          setErrorMsg(rawMsg.split('\n')[0] || t('mermaid.parseFailed'));
          setRendering(false);
        });
    }, 180);

    return () => {
      cancelled = true;
      window.clearTimeout(timer);
    };
  }, [open, code, styleMode, isDark, fontFamily]);

  // ESC 逐层退出：帮助浮层 -> 模板菜单 -> 全屏 -> 关闭弹窗
  useEffect(() => {
    if (!open) return;
    const onKeyDown = (e: KeyboardEvent) => {
      if (e.key === 'Escape') {
        if (helpOpen) {
          setHelpOpen(false);
        } else if (templateMenuOpen) {
          setTemplateMenuOpen(false);
        } else if (isFullscreen) {
          setIsFullscreen(false);
        } else {
          onClose();
        }
      }
    };
    window.addEventListener('keydown', onKeyDown);
    return () => window.removeEventListener('keydown', onKeyDown);
  }, [open, helpOpen, templateMenuOpen, isFullscreen, onClose]);

  const toggleFullscreen = useCallback(() => {
    setIsFullscreen((v) => !v);
    window.requestAnimationFrame(() => {
      textareaRef.current?.focus();
    });
  }, []);

  const handleFullscreenHeaderMouseDown = useCallback(
    (e: React.MouseEvent<HTMLDivElement>) => {
      if (!isFullscreen || e.button !== 0 || (e.detail !== 1 && e.detail !== 2)) return;
      const target = e.target as HTMLElement | null;
      if (target?.closest('button, a, input, select, textarea, [role="button"]')) return;

      const tauriInternals = (
        window as unknown as {
          __TAURI_INTERNALS__?: {
            invoke?: (cmd: string, args?: Record<string, unknown>) => Promise<unknown>;
          };
        }
      ).__TAURI_INTERNALS__;
      if (typeof tauriInternals?.invoke !== 'function') return;

      e.preventDefault();
      e.stopPropagation();
      e.nativeEvent.stopImmediatePropagation();
      const cmd = e.detail === 2 ? 'internal_toggle_maximize' : 'start_dragging';
      void tauriInternals.invoke(`plugin:window|${cmd}`).catch(() => undefined);
    },
    [isFullscreen]
  );

  const handleSplitMouseDown = useCallback((e: React.MouseEvent<HTMLDivElement>) => {
    if (e.button !== 0) return;
    e.preventDefault();
    const bodyEl = bodyRef.current;
    if (!bodyEl) return;

    setIsResizingSplit(true);
    const prevUserSelect = document.body.style.userSelect;
    const prevCursor = document.body.style.cursor;
    document.body.style.userSelect = 'none';
    document.body.style.cursor = 'col-resize';

    const updateFromClientX = (clientX: number) => {
      const rect = bodyEl.getBoundingClientRect();
      if (rect.width <= 0) return;
      setSplitRatio(clampSplitRatio((clientX - rect.left) / rect.width));
    };

    const onMove = (ev: MouseEvent) => {
      updateFromClientX(ev.clientX);
    };
    const onUp = () => {
      window.removeEventListener('mousemove', onMove);
      window.removeEventListener('mouseup', onUp);
      document.body.style.userSelect = prevUserSelect;
      document.body.style.cursor = prevCursor;
      setIsResizingSplit(false);
    };

    window.addEventListener('mousemove', onMove);
    window.addEventListener('mouseup', onUp);
  }, []);

  const activeTemplateId = useMemo(() => detectTemplateId(code), [code]);
  const activeTemplateLabel = useMemo(
    () => MERMAID_TEMPLATES.find((item) => item.id === activeTemplateId)?.label ?? t('mermaid.templates.flowchart.label'),
    [activeTemplateId, t, i18n.language]
  );

  const lines = useMemo(() => code.split('\n'), [code]);

  const syncEditorScroll = useCallback(() => {
    const ta = textareaRef.current;
    if (!ta) return;
    if (highlightRef.current) {
      highlightRef.current.scrollTop = ta.scrollTop;
      highlightRef.current.scrollLeft = ta.scrollLeft;
    }
    if (gutterRef.current) {
      gutterRef.current.scrollTop = ta.scrollTop;
    }
  }, []);

  const updateActiveLineFromCursor = useCallback(() => {
    const ta = textareaRef.current;
    if (!ta) return;
    const pos = ta.selectionStart ?? 0;
    const lineNum = ta.value.slice(0, pos).split('\n').length;
    setActiveLine(lineNum);
  }, []);

  const handleSelectTemplate = (tpl: MermaidTemplateItem) => {
    setTemplateMenuOpen(false);
    if (code.trim() === tpl.code.trim()) return;
    if (isBuiltInTemplateCode(code)) {
      autoFitRef.current = true;
      setCode(tpl.code);
      setPreviewPan({ x: 0, y: 0 });
      setPendingTemplate(null);
    } else {
      setPendingTemplate(tpl);
    }
  };

  const handleCodeKeyDown = (e: React.KeyboardEvent<HTMLTextAreaElement>) => {
    if ((e.ctrlKey || e.metaKey) && e.key === 'Enter') {
      e.preventDefault();
      if (preview && !errorMsg) {
        onConfirm({
          code: code.trim(),
          styleMode,
          naturalWidth: preview.naturalWidth,
          naturalHeight: preview.naturalHeight,
        });
      }
      return;
    }

    if (e.key === 'Tab') {
      e.preventDefault();
      const ta = e.currentTarget;
      const start = ta.selectionStart;
      const end = ta.selectionEnd;
      if (e.shiftKey) {
        const lineStart = code.lastIndexOf('\n', start - 1) + 1;
        const selected = code.slice(lineStart, end);
        const outdented = selected.replace(/^ {1,2}/gm, '');
        const delta = selected.length - outdented.length;
        const nextCode = code.slice(0, lineStart) + outdented + code.slice(end);
        setCode(nextCode);
        window.requestAnimationFrame(() => {
          ta.setSelectionRange(Math.max(lineStart, start - (code.slice(lineStart, start).startsWith('  ') ? 2 : code.slice(lineStart, start).startsWith(' ') ? 1 : 0)), Math.max(lineStart, end - delta));
        });
      } else {
        const nextCode = code.slice(0, start) + '  ' + code.slice(end);
        setCode(nextCode);
        window.requestAnimationFrame(() => {
          ta.setSelectionRange(start + 2, start + 2);
        });
      }
    }
  };

  const applyFitPreview = useCallback((targetPreview: MermaidRenderResult | null) => {
    const wrap = previewWrapRef.current;
    if (!wrap || !targetPreview) {
      setPreviewZoom(1);
      setPreviewPan({ x: 0, y: 0 });
      return;
    }
    const nextZoom = computeFitPreviewZoom(
      wrap.clientWidth,
      wrap.clientHeight,
      targetPreview.naturalWidth,
      targetPreview.naturalHeight
    );
    setPreviewZoom(nextZoom);
    setPreviewPan({ x: 0, y: 0 });
  }, []);

  const fitPreviewToBox = useCallback(() => {
    autoFitRef.current = true;
    applyFitPreview(previewRef.current);
  }, [applyFitPreview]);

  // 弹窗打开或预览图表尺寸变化时，若处于自动适配模式则立即按窗口大小调节比例
  useLayoutEffect(() => {
    if (!open || !preview || !autoFitRef.current) return;
    applyFitPreview(preview);
  }, [open, preview?.naturalWidth, preview?.naturalHeight, applyFitPreview]);

  // 监听预览容器尺寸变化（窗口缩放、提示条显隐等），自动适配模式下同步重算缩放比例
  useEffect(() => {
    if (!open) return;
    const wrap = previewWrapRef.current;
    if (!wrap || typeof ResizeObserver === 'undefined') return;
    const observer = new ResizeObserver(() => {
      if (!autoFitRef.current || !previewRef.current) return;
      applyFitPreview(previewRef.current);
    });
    observer.observe(wrap);
    return () => observer.disconnect();
  }, [open, applyFitPreview]);

  const handlePreviewWheel = (e: React.WheelEvent<HTMLDivElement>) => {
    e.preventDefault();
    autoFitRef.current = false;
    const factor = e.deltaY < 0 ? 1.1 : 1 / 1.1;
    setPreviewZoom((z) =>
      Math.max(MIN_PREVIEW_ZOOM, Math.min(MAX_PREVIEW_ZOOM, Math.round(z * factor * 100) / 100))
    );
  };

  const handlePreviewMouseDown = (e: React.MouseEvent<HTMLDivElement>) => {
    if (e.button !== 0) return;
    setIsPanning(true);
    panStartRef.current = { mx: e.clientX, my: e.clientY, px: previewPan.x, py: previewPan.y };
    const onMove = (ev: MouseEvent) => {
      const st = panStartRef.current;
      if (!st) return;
      const dx = ev.clientX - st.mx;
      const dy = ev.clientY - st.my;
      if (Math.abs(dx) > 2 || Math.abs(dy) > 2) {
        autoFitRef.current = false;
      }
      setPreviewPan({
        x: st.px + dx,
        y: st.py + dy,
      });
    };
    const onUp = () => {
      window.removeEventListener('mousemove', onMove);
      window.removeEventListener('mouseup', onUp);
      panStartRef.current = null;
      setIsPanning(false);
    };
    window.addEventListener('mousemove', onMove);
    window.addEventListener('mouseup', onUp);
  };

  if (!open || typeof document === 'undefined') return null;

  const canSubmit = Boolean(preview && code.trim() && !errorMsg && !rendering);

  return createPortal(
    <div
      onMouseDown={(e) => {
        e.stopPropagation();
        if (!isFullscreen && e.target === e.currentTarget) onClose();
      }}
      className={`fixed inset-0 z-[130] flex items-center justify-center font-[family-name:var(--font-ui)] ${
        isFullscreen ? 'bg-[var(--bg-elevated)] p-0' : 'bg-black/40 p-4 backdrop-blur-[2px]'
      }`}
    >
      <div
        onMouseDown={(e) => e.stopPropagation()}
        className={`flex flex-col overflow-hidden bg-[var(--bg-elevated)] text-[var(--fg-primary)] ${
          isFullscreen
            ? 'h-full w-full rounded-none border-0'
            : 'h-[min(80vh,680px)] w-[min(92vw,940px)] rounded-2xl border border-[var(--border-default)] shadow-2xl'
        }`}
      >
        {/* 主体：左预览 + 可拖拽分割线 + 右代码（对标飞书画板 Mermaid 弹窗） */}
        <div ref={bodyRef} className="flex min-h-0 flex-1 overflow-hidden">
          {/* 左侧：实时预览区 */}
          <div
            style={{ width: `${splitRatio * 100}%` }}
            className="relative flex min-w-0 shrink-0 flex-col bg-[var(--bg-app)]"
          >
            {/* 预览区顶栏：左上角模板下拉 + 右上角画板/经典样式切换（全屏时空白处支持拖拽窗口） */}
            <div
              data-tauri-drag-region={isFullscreen ? 'deep' : undefined}
              onMouseDown={handleFullscreenHeaderMouseDown}
              className="relative z-20 flex items-center justify-between gap-2 px-3.5 py-2.5 select-none"
            >
              {/* 模板下拉菜单 */}
              <div ref={templateMenuRef} className="relative">
                <button
                  type="button"
                  onClick={() => setTemplateMenuOpen((v) => !v)}
                  className="flex h-8 items-center gap-1.5 rounded-lg border border-[var(--border-subtle)] bg-[var(--bg-elevated)] px-2.5 text-[13px] font-medium text-[var(--fg-primary)] transition-colors hover:bg-[var(--bg-hover)] cursor-pointer"
                >
                  <Workflow className="h-3.5 w-3.5 text-[var(--fg-secondary)]" />
                  <span>{activeTemplateLabel}</span>
                  <ChevronDown className="h-3.5 w-3.5 text-[var(--fg-muted)]" />
                </button>
                {templateMenuOpen && (
                  <div className="absolute top-full left-0 z-30 mt-1.5 min-w-40 w-max max-w-[calc(100vw-16px)] rounded-xl border border-[var(--border-default)] bg-[var(--bg-elevated)] p-1 shadow-[var(--shadow-lg)]">
                    {MERMAID_TEMPLATES.map((tpl) => {
                      const isCurrent = tpl.id === activeTemplateId;
                      return (
                        <button
                          key={tpl.id}
                          type="button"
                          onClick={() => handleSelectTemplate(tpl)}
                          className={`flex w-full items-center justify-between gap-2 rounded-lg px-2.5 py-1.5 text-left text-[13px] transition-colors cursor-pointer ${
                            isCurrent
                              ? 'bg-[var(--bg-hover)] font-medium text-[var(--fg-primary)]'
                              : 'text-[var(--fg-secondary)] hover:bg-[var(--bg-hover)] hover:text-[var(--fg-primary)]'
                          }`}
                        >
                          <span className="whitespace-nowrap">{tpl.label}</span>
                          {isCurrent && <Check className="h-3.5 w-3.5 shrink-0 text-[var(--accent)]" />}
                        </button>
                      );
                    })}
                  </div>
                )}
              </div>

              {isFullscreen && <div data-tauri-drag-region className="h-8 min-w-4 flex-1" />}

              {/* 画板样式 / 经典样式切换 */}
              <div className="flex shrink-0 items-center rounded-lg border border-[var(--border-subtle)] bg-[var(--bg-elevated)] p-0.5 text-[12px]">
                <button
                  type="button"
                  onClick={() => setStyleMode('board')}
                  className={`whitespace-nowrap rounded-md px-2.5 py-1 font-medium transition-colors cursor-pointer ${
                    styleMode === 'board'
                      ? 'bg-[var(--accent-soft)] text-[var(--accent)]'
                      : 'text-[var(--fg-secondary)] hover:text-[var(--fg-primary)]'
                  }`}
                >
                  {t('mermaid.boardStyle')}
                </button>
                <button
                  type="button"
                  onClick={() => setStyleMode('classic')}
                  className={`whitespace-nowrap rounded-md px-2.5 py-1 font-medium transition-colors cursor-pointer ${
                    styleMode === 'classic'
                      ? 'bg-[var(--accent-soft)] text-[var(--accent)]'
                      : 'text-[var(--fg-secondary)] hover:text-[var(--fg-primary)]'
                  }`}
                >
                  {t('mermaid.classicStyle')}
                </button>
              </div>
            </div>

            {/* 防误覆盖提示条 */}
            {pendingTemplate && (
              <div className="mx-3.5 mb-2 flex items-center justify-between gap-2 rounded-lg border border-amber-500/30 bg-amber-500/10 px-3 py-1.5 text-[12px] text-[var(--fg-primary)] min-w-0">
                <span className="truncate">
                  {t('mermaid.replaceConfirm', { label: pendingTemplate.label })}
                </span>
                <div className="flex shrink-0 items-center gap-1.5">
                  <button
                    type="button"
                    onClick={() => setPendingTemplate(null)}
                    className="whitespace-nowrap rounded px-2 py-0.5 text-[var(--fg-secondary)] hover:bg-[var(--bg-hover)] cursor-pointer"
                  >
                    {t('common.cancel')}
                  </button>
                  <button
                    type="button"
                    onClick={() => {
                      autoFitRef.current = true;
                      setCode(pendingTemplate.code);
                      setPreviewPan({ x: 0, y: 0 });
                      setPendingTemplate(null);
                    }}
                    className="whitespace-nowrap rounded bg-[var(--accent)] px-2 py-0.5 font-medium text-white hover:opacity-90 cursor-pointer"
                  >
                    {t('mermaid.confirmReplace')}
                  </button>
                </div>
              </div>
            )}

            {/* 预览画布区（支持滚轮缩放与拖拽平移） */}
            <div
              ref={previewWrapRef}
              onWheel={handlePreviewWheel}
              onMouseDown={handlePreviewMouseDown}
              className={`relative flex min-h-0 flex-1 items-center justify-center overflow-hidden ${
                isPanning ? 'cursor-grabbing' : 'cursor-grab'
              }`}
            >
              {preview ? (
                <div
                  style={{
                    transform: `translate(${previewPan.x}px, ${previewPan.y}px) scale(${previewZoom})`,
                    transformOrigin: 'center center',
                  }}
                  className="pointer-events-none select-none transition-transform duration-75"
                >
                  <img
                    src={preview.image.src}
                    alt={t('mermaid.previewAlt')}
                    width={preview.naturalWidth}
                    height={preview.naturalHeight}
                    draggable={false}
                    style={{
                      width: `${preview.naturalWidth}px`,
                      height: `${preview.naturalHeight}px`,
                      maxWidth: 'none',
                    }}
                  />
                </div>
              ) : (
                <div className="px-4 text-center text-[13px] text-[var(--fg-muted)]">
                  {rendering ? t('mermaid.renderingPreview') : t('mermaid.emptyPreviewHint')}
                </div>
              )}

              {/* 语法错误温和提示（不清空上一帧正常图） */}
              {errorMsg && (
                <div className="pointer-events-none absolute right-3 bottom-14 left-3 flex items-center gap-2 rounded-lg border border-red-500/30 bg-[var(--bg-elevated)]/95 px-3 py-2 text-[12px] text-red-500 shadow-md">
                  <AlertCircle className="h-4 w-4 shrink-0" />
                  <span className="truncate">{errorMsg}</span>
                </div>
              )}

              {/* 预览区右下角：使用帮助图标（悬停显示）+ 悬浮缩放胶囊 */}
              <div
                onMouseDown={(e) => e.stopPropagation()}
                className="absolute right-3.5 bottom-3.5 z-20 flex items-center gap-1.5"
              >
                {/* 使用帮助图标（悬停展示语法速查） */}
                <div
                  className="relative"
                  onMouseEnter={() => setHelpOpen(true)}
                  onMouseLeave={() => setHelpOpen(false)}
                >
                  <button
                    type="button"
                    aria-label={t('mermaid.howToUseAria')}
                    onFocus={() => setHelpOpen(true)}
                    onBlur={() => setHelpOpen(false)}
                    className="flex h-[30px] w-[30px] items-center justify-center rounded-lg border border-[var(--border-default)] bg-[var(--bg-elevated)] text-[var(--fg-secondary)] shadow-[var(--shadow-md)] transition-colors hover:bg-[var(--bg-hover)] hover:text-[var(--fg-primary)] cursor-pointer"
                  >
                    <Info className="h-3.5 w-3.5" />
                  </button>
                  {helpOpen && (
                    <div className="absolute right-0 bottom-full z-40 pb-2">
                      <div className="w-[320px] rounded-xl border border-[var(--border-default)] bg-[var(--bg-elevated)] p-3.5 text-[12px] leading-relaxed text-[var(--fg-secondary)] shadow-xl">
                        <div className="mb-2 font-semibold text-[var(--fg-primary)]">
                          {t('mermaid.cheatsheetTitle')}
                        </div>
                        <div className="space-y-1.5 font-mono text-[11px]">
                          <div><span className="text-[var(--fg-primary)]">flowchart TD / LR</span> — {t('mermaid.cheatFlowchartDesc')}</div>
                          <div><span className="text-[var(--fg-primary)]">{t('mermaid.cheatShapesSample')}</span> — {t('mermaid.cheatShapesDesc')}</div>
                          <div><span className="text-[var(--fg-primary)]">{t('mermaid.cheatEdgeSample')}</span> — {t('mermaid.cheatEdgeDesc')}</div>
                          <div><span className="text-[var(--fg-primary)]">sequenceDiagram</span> — {t('mermaid.cheatSequenceDesc')}</div>
                          <div><span className="text-[var(--fg-primary)]">mindmap / gantt / erDiagram</span> — {t('mermaid.cheatOthersDesc')}</div>
                        </div>
                        <div className="mt-2 border-t border-[var(--border-subtle)] pt-2 text-[11px] text-[var(--fg-muted)]">
                          {mode === 'edit' ? t('mermaid.shortcutHintUpdate') : t('mermaid.shortcutHintInsert')}
                        </div>
                      </div>
                    </div>
                  )}
                </div>

                {/* 缩放胶囊 */}
                <div className="flex items-center gap-0.5 rounded-lg border border-[var(--border-default)] bg-[var(--bg-elevated)] px-1 py-0.5 text-[var(--fg-secondary)] shadow-[var(--shadow-md)]">
                  <button
                    type="button"
                    title={t('mermaid.zoomOutPreview')}
                    onClick={() => {
                      autoFitRef.current = false;
                      setPreviewZoom((z) =>
                        Math.max(MIN_PREVIEW_ZOOM, Math.round((z / 1.15) * 100) / 100)
                      );
                    }}
                    className="flex h-6 w-6 items-center justify-center rounded-md hover:bg-[var(--bg-hover)] hover:text-[var(--fg-primary)] cursor-pointer"
                  >
                    <Minus className="h-3.5 w-3.5" />
                  </button>
                  <button
                    type="button"
                    title={t('mermaid.fitPreview')}
                    onClick={fitPreviewToBox}
                    className="flex h-6 min-w-11 items-center justify-center rounded-md px-1 font-mono text-[11px] font-medium tabular-nums text-[var(--fg-primary)] hover:bg-[var(--bg-hover)] cursor-pointer"
                  >
                    {Math.round(previewZoom * 100)}%
                  </button>
                  <button
                    type="button"
                    title={t('mermaid.zoomInPreview')}
                    onClick={() => {
                      autoFitRef.current = false;
                      setPreviewZoom((z) =>
                        Math.min(MAX_PREVIEW_ZOOM, Math.round(z * 1.15 * 100) / 100)
                      );
                    }}
                    className="flex h-6 w-6 items-center justify-center rounded-md hover:bg-[var(--bg-hover)] hover:text-[var(--fg-primary)] cursor-pointer"
                  >
                    <Plus className="h-3.5 w-3.5" />
                  </button>
                </div>
              </div>
            </div>
          </div>

          {/* 中间可拖拽分割线（双击恢复默认比例） */}
          <div
            role="separator"
            aria-orientation="vertical"
            aria-label={t('mermaid.resizeDividerAria')}
            title={t('mermaid.resizeDividerTitle')}
            onMouseDown={handleSplitMouseDown}
            onDoubleClick={() => setSplitRatio(DEFAULT_SPLIT_RATIO)}
            className="group relative z-20 flex w-2 -mx-1 shrink-0 cursor-col-resize items-stretch justify-center select-none"
          >
            <div
              className={`h-full transition-colors ${
                isResizingSplit
                  ? 'w-[2px] bg-[var(--accent)]'
                  : 'w-[1px] bg-[var(--border-subtle)] group-hover:w-[2px] group-hover:bg-[var(--accent)]/70'
              }`}
            />
          </div>

          {/* 右侧：带顶栏、行号与轻量语法着色的代码编辑区 */}
          <div className="relative flex min-w-0 flex-1 flex-col overflow-hidden bg-[var(--bg-elevated)]">
            {/* 代码区顶栏（与左侧顶栏等高对齐，全屏时支持拖拽软件窗口） */}
            <div
              data-tauri-drag-region={isFullscreen ? 'deep' : undefined}
              onMouseDown={handleFullscreenHeaderMouseDown}
              className="flex shrink-0 items-center justify-between gap-2 border-b border-[var(--border-subtle)] px-3.5 py-2.5 select-none min-w-0"
            >
              <span
                data-tauri-drag-region={isFullscreen ? true : undefined}
                className="truncate text-[12px] font-medium text-[var(--fg-secondary)] select-none"
              >
                {t('mermaid.codeTitle')}
              </span>
              {isFullscreen && <div data-tauri-drag-region className="h-8 min-w-4 flex-1" />}
              <button
                type="button"
                title={isFullscreen ? t('mermaid.exitFullscreen') : t('mermaid.enterFullscreen')}
                aria-label={isFullscreen ? t('mermaid.exitFullscreen') : t('mermaid.enterFullscreen')}
                onClick={toggleFullscreen}
                className="flex h-8 w-8 shrink-0 items-center justify-center rounded-lg border border-[var(--border-subtle)] bg-[var(--bg-elevated)] text-[var(--fg-secondary)] transition-colors hover:bg-[var(--bg-hover)] hover:text-[var(--fg-primary)] cursor-pointer"
              >
                {isFullscreen ? (
                  <Minimize2 className="h-3.5 w-3.5" />
                ) : (
                  <Maximize2 className="h-3.5 w-3.5" />
                )}
              </button>
            </div>

            <div className="relative flex min-h-0 flex-1 overflow-hidden">
              {/* 左侧行号栏 */}
              <div
                ref={gutterRef}
                aria-hidden="true"
                className="w-10 shrink-0 overflow-hidden border-r border-[var(--border-subtle)] bg-[var(--bg-subtle)]/40 pt-3 pr-2 pb-14 text-right font-mono text-[13px] leading-[22px] text-[var(--fg-muted)] select-none"
              >
                {lines.map((_, idx) => (
                  <div
                    key={idx}
                    className={
                      idx + 1 === activeLine ? 'font-medium text-[var(--fg-primary)]' : undefined
                    }
                  >
                    {idx + 1}
                  </div>
                ))}
              </div>

              {/* 代码编辑与同步高亮层（禁止软换行，与行号 1:1 对齐，中文光标零错位） */}
              <div className="relative min-w-0 flex-1 overflow-hidden">
                {/* 高亮渲染层 */}
                <div
                  ref={highlightRef}
                  aria-hidden="true"
                  className="pointer-events-none absolute inset-0 overflow-hidden pt-3 pr-4 pb-14 pl-3 font-mono text-[13px] leading-[22px] whitespace-pre"
                  style={{ tabSize: 2 }}
                >
                  {lines.map((line, idx) => (
                    <div
                      key={idx}
                      className={
                        idx + 1 === activeLine
                          ? '-mx-3 bg-[var(--accent-soft)]/55 px-3'
                          : undefined
                      }
                    >
                      {renderHighlightedLine(line, isDark)}
                    </div>
                  ))}
                </div>

                {/* 透明输入层 */}
                <textarea
                  ref={textareaRef}
                  value={code}
                  onChange={(e) => {
                    setCode(e.target.value);
                    updateActiveLineFromCursor();
                  }}
                  onScroll={syncEditorScroll}
                  onKeyDown={handleCodeKeyDown}
                  onKeyUp={updateActiveLineFromCursor}
                  onClick={updateActiveLineFromCursor}
                  spellCheck={false}
                  wrap="off"
                  autoFocus
                  placeholder={t('mermaid.codePlaceholder')}
                  style={{ tabSize: 2 }}
                  className="sedge-scroll relative z-10 h-full w-full resize-none overflow-auto bg-transparent pt-3 pr-4 pb-14 pl-3 font-mono text-[13px] leading-[22px] whitespace-pre text-transparent caret-[var(--fg-primary)] outline-none selection:bg-[var(--accent-soft)]"
                />
              </div>

              {/* 右下角悬浮操作按钮：取消 / 插入（与左侧右下角缩放胶囊对齐） */}
              <div className="absolute right-3.5 bottom-3.5 z-20 flex items-center gap-2">
                <button
                  type="button"
                  onClick={onClose}
                  className="h-8 whitespace-nowrap rounded-lg border border-[var(--border-default)] bg-[var(--bg-elevated)] px-4 text-[13px] font-medium text-[var(--fg-primary)] shadow-[var(--shadow-md)] transition-colors hover:bg-[var(--bg-hover)] cursor-pointer"
                >
                  {t('common.cancel')}
                </button>
                <button
                  type="button"
                  disabled={!canSubmit}
                  onClick={() => {
                    if (!preview) return;
                    onConfirm({
                      code: code.trim(),
                      styleMode,
                      naturalWidth: preview.naturalWidth,
                      naturalHeight: preview.naturalHeight,
                    });
                  }}
                  className="h-8 whitespace-nowrap rounded-lg bg-[var(--accent)] px-4 text-[13px] font-medium text-white shadow-[var(--shadow-md)] transition-opacity hover:opacity-90 disabled:cursor-not-allowed disabled:opacity-45 cursor-pointer"
                >
                  {mode === 'edit' ? t('mermaid.update') : t('mermaid.insert')}
                </button>
              </div>
            </div>
          </div>
        </div>
      </div>
    </div>,
    document.body
  );
};
