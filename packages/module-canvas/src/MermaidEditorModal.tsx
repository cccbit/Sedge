import React, { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import { createPortal } from 'react-dom';
import {
  AlertCircle,
  Check,
  ChevronDown,
  Info,
  Minus,
  Plus,
  Workflow,
  X,
} from 'lucide-react';
import type { CanvasMermaidStyleMode } from './types';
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
  readonly initialStyleMode?: CanvasMermaidStyleMode;
  readonly isDark: boolean;
  readonly fontFamily: string;
  readonly onClose: () => void;
  readonly onConfirm: (payload: {
    code: string;
    styleMode: CanvasMermaidStyleMode;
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
  const defaultCode = initialCode && initialCode.trim() ? initialCode : MERMAID_TEMPLATES[0]!.code;
  const [code, setCode] = useState<string>(defaultCode);
  const [styleMode, setStyleMode] = useState<CanvasMermaidStyleMode>(initialStyleMode);
  const [templateMenuOpen, setTemplateMenuOpen] = useState(false);
  const [pendingTemplate, setPendingTemplate] = useState<MermaidTemplateItem | null>(null);
  const [helpOpen, setHelpOpen] = useState(false);

  const [preview, setPreview] = useState<MermaidRenderResult | null>(null);
  const [errorMsg, setErrorMsg] = useState<string | null>(null);
  const [rendering, setRendering] = useState(false);

  const [previewZoom, setPreviewZoom] = useState<number>(1);
  const [previewPan, setPreviewPan] = useState<{ x: number; y: number }>({ x: 0, y: 0 });
  const [isPanning, setIsPanning] = useState(false);
  const panStartRef = useRef<{ mx: number; my: number; px: number; py: number } | null>(null);

  const [activeLine, setActiveLine] = useState<number>(1);
  const textareaRef = useRef<HTMLTextAreaElement | null>(null);
  const highlightRef = useRef<HTMLDivElement | null>(null);
  const gutterRef = useRef<HTMLDivElement | null>(null);
  const previewWrapRef = useRef<HTMLDivElement | null>(null);
  const templateMenuRef = useRef<HTMLDivElement | null>(null);

  // 打开弹窗时重置状态
  useEffect(() => {
    if (!open) return;
    const nextCode =
      initialCode && initialCode.trim() ? initialCode : MERMAID_TEMPLATES[0]!.code;
    setCode(nextCode);
    setStyleMode(initialStyleMode);
    setTemplateMenuOpen(false);
    setPendingTemplate(null);
    setHelpOpen(false);
    setPreviewZoom(1);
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
          const rawMsg = err instanceof Error ? err.message : 'Mermaid 语法解析失败';
          setErrorMsg(rawMsg.split('\n')[0] || 'Mermaid 语法解析失败');
          setRendering(false);
        });
    }, 180);

    return () => {
      cancelled = true;
      window.clearTimeout(timer);
    };
  }, [open, code, styleMode, isDark, fontFamily]);

  // ESC 关闭
  useEffect(() => {
    if (!open) return;
    const onKeyDown = (e: KeyboardEvent) => {
      if (e.key === 'Escape') {
        if (helpOpen) {
          setHelpOpen(false);
        } else if (templateMenuOpen) {
          setTemplateMenuOpen(false);
        } else {
          onClose();
        }
      }
    };
    window.addEventListener('keydown', onKeyDown);
    return () => window.removeEventListener('keydown', onKeyDown);
  }, [open, helpOpen, templateMenuOpen, onClose]);

  const activeTemplateId = useMemo(() => detectTemplateId(code), [code]);
  const activeTemplateLabel = useMemo(
    () => MERMAID_TEMPLATES.find((t) => t.id === activeTemplateId)?.label ?? '流程图',
    [activeTemplateId]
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
      setCode(tpl.code);
      setPreviewZoom(1);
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

  const fitPreviewToBox = useCallback(() => {
    const wrap = previewWrapRef.current;
    if (!wrap || !preview) {
      setPreviewZoom(1);
      setPreviewPan({ x: 0, y: 0 });
      return;
    }
    const availW = Math.max(120, wrap.clientWidth - 48);
    const availH = Math.max(120, wrap.clientHeight - 96);
    const fitScale = Math.min(1, availW / preview.naturalWidth, availH / preview.naturalHeight);
    setPreviewZoom(Math.max(0.25, Math.min(2, Math.round(fitScale * 100) / 100)));
    setPreviewPan({ x: 0, y: 0 });
  }, [preview]);

  const handlePreviewWheel = (e: React.WheelEvent<HTMLDivElement>) => {
    e.preventDefault();
    const factor = e.deltaY < 0 ? 1.1 : 1 / 1.1;
    setPreviewZoom((z) => Math.max(0.25, Math.min(3, Math.round(z * factor * 100) / 100)));
  };

  const handlePreviewMouseDown = (e: React.MouseEvent<HTMLDivElement>) => {
    if (e.button !== 0) return;
    setIsPanning(true);
    panStartRef.current = { mx: e.clientX, my: e.clientY, px: previewPan.x, py: previewPan.y };
    const onMove = (ev: MouseEvent) => {
      const st = panStartRef.current;
      if (!st) return;
      setPreviewPan({
        x: st.px + (ev.clientX - st.mx),
        y: st.py + (ev.clientY - st.my),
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
        if (e.target === e.currentTarget) onClose();
      }}
      className="fixed inset-0 z-[130] flex items-center justify-center bg-black/40 p-4 font-[family-name:var(--font-ui)] backdrop-blur-[2px]"
    >
      <div
        onMouseDown={(e) => e.stopPropagation()}
        className="flex h-[min(80vh,680px)] w-[min(92vw,940px)] flex-col overflow-hidden rounded-2xl border border-[var(--border-default)] bg-[var(--bg-elevated)] text-[var(--fg-primary)] shadow-2xl"
      >
        {/* 主体：左预览 + 右代码（对标飞书画板 Mermaid 弹窗） */}
        <div className="flex min-h-0 flex-1 overflow-hidden">
          {/* 左侧：实时预览区 */}
          <div className="relative flex min-w-0 flex-[1.15] flex-col border-r border-[var(--border-subtle)] bg-[var(--bg-app)]">
            {/* 预览区顶栏：左上角模板下拉 + 右上角画板/经典样式切换 */}
            <div className="relative z-20 flex items-center justify-between gap-2 px-3.5 py-2.5">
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
                  <div className="absolute top-full left-0 z-30 mt-1.5 w-40 rounded-xl border border-[var(--border-default)] bg-[var(--bg-elevated)] p-1 shadow-[var(--shadow-lg)]">
                    {MERMAID_TEMPLATES.map((tpl) => {
                      const isCurrent = tpl.id === activeTemplateId;
                      return (
                        <button
                          key={tpl.id}
                          type="button"
                          onClick={() => handleSelectTemplate(tpl)}
                          className={`flex w-full items-center justify-between rounded-lg px-2.5 py-1.5 text-left text-[13px] transition-colors cursor-pointer ${
                            isCurrent
                              ? 'bg-[var(--bg-hover)] font-medium text-[var(--fg-primary)]'
                              : 'text-[var(--fg-secondary)] hover:bg-[var(--bg-hover)] hover:text-[var(--fg-primary)]'
                          }`}
                        >
                          <span>{tpl.label}</span>
                          {isCurrent && <Check className="h-3.5 w-3.5 text-[var(--accent)]" />}
                        </button>
                      );
                    })}
                  </div>
                )}
              </div>

              {/* 画板样式 / 经典样式切换 */}
              <div className="flex items-center rounded-lg border border-[var(--border-subtle)] bg-[var(--bg-elevated)] p-0.5 text-[12px]">
                <button
                  type="button"
                  onClick={() => setStyleMode('board')}
                  className={`rounded-md px-2.5 py-1 font-medium transition-colors cursor-pointer ${
                    styleMode === 'board'
                      ? 'bg-[var(--accent-soft)] text-[var(--accent)]'
                      : 'text-[var(--fg-secondary)] hover:text-[var(--fg-primary)]'
                  }`}
                >
                  画板样式
                </button>
                <button
                  type="button"
                  onClick={() => setStyleMode('classic')}
                  className={`rounded-md px-2.5 py-1 font-medium transition-colors cursor-pointer ${
                    styleMode === 'classic'
                      ? 'bg-[var(--accent-soft)] text-[var(--accent)]'
                      : 'text-[var(--fg-secondary)] hover:text-[var(--fg-primary)]'
                  }`}
                >
                  经典样式
                </button>
              </div>
            </div>

            {/* 防误覆盖提示条 */}
            {pendingTemplate && (
              <div className="mx-3.5 mb-2 flex items-center justify-between gap-2 rounded-lg border border-amber-500/30 bg-amber-500/10 px-3 py-1.5 text-[12px] text-[var(--fg-primary)]">
                <span>替换为「{pendingTemplate.label}」模板将覆盖当前代码？</span>
                <div className="flex shrink-0 items-center gap-1.5">
                  <button
                    type="button"
                    onClick={() => setPendingTemplate(null)}
                    className="rounded px-2 py-0.5 text-[var(--fg-secondary)] hover:bg-[var(--bg-hover)] cursor-pointer"
                  >
                    取消
                  </button>
                  <button
                    type="button"
                    onClick={() => {
                      setCode(pendingTemplate.code);
                      setPreviewZoom(1);
                      setPreviewPan({ x: 0, y: 0 });
                      setPendingTemplate(null);
                    }}
                    className="rounded bg-[var(--accent)] px-2 py-0.5 font-medium text-white hover:opacity-90 cursor-pointer"
                  >
                    确认替换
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
                    alt="Mermaid 预览"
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
                <div className="text-[13px] text-[var(--fg-muted)]">
                  {rendering ? '正在渲染预览…' : '在右侧输入 Mermaid 代码即可预览'}
                </div>
              )}

              {/* 语法错误温和提示（不清空上一帧正常图） */}
              {errorMsg && (
                <div className="pointer-events-none absolute right-3 bottom-14 left-3 flex items-center gap-2 rounded-lg border border-red-500/30 bg-[var(--bg-elevated)]/95 px-3 py-2 text-[12px] text-red-500 shadow-md">
                  <AlertCircle className="h-4 w-4 shrink-0" />
                  <span className="truncate">{errorMsg}</span>
                </div>
              )}

              {/* 预览区右下角悬浮缩放胶囊 */}
              <div
                onMouseDown={(e) => e.stopPropagation()}
                className="absolute right-3.5 bottom-3.5 z-20 flex items-center gap-0.5 rounded-lg border border-[var(--border-default)] bg-[var(--bg-elevated)] px-1 py-0.5 text-[var(--fg-secondary)] shadow-[var(--shadow-md)]"
              >
                <button
                  type="button"
                  title="缩小预览"
                  onClick={() =>
                    setPreviewZoom((z) => Math.max(0.25, Math.round((z / 1.15) * 100) / 100))
                  }
                  className="flex h-6 w-6 items-center justify-center rounded-md hover:bg-[var(--bg-hover)] hover:text-[var(--fg-primary)] cursor-pointer"
                >
                  <Minus className="h-3.5 w-3.5" />
                </button>
                <button
                  type="button"
                  title="点击自适应居中"
                  onClick={fitPreviewToBox}
                  className="flex h-6 min-w-11 items-center justify-center rounded-md px-1 font-mono text-[11px] font-medium tabular-nums text-[var(--fg-primary)] hover:bg-[var(--bg-hover)] cursor-pointer"
                >
                  {Math.round(previewZoom * 100)}%
                </button>
                <button
                  type="button"
                  title="放大预览"
                  onClick={() =>
                    setPreviewZoom((z) => Math.min(3, Math.round(z * 1.15 * 100) / 100))
                  }
                  className="flex h-6 w-6 items-center justify-center rounded-md hover:bg-[var(--bg-hover)] hover:text-[var(--fg-primary)] cursor-pointer"
                >
                  <Plus className="h-3.5 w-3.5" />
                </button>
              </div>
            </div>
          </div>

          {/* 右侧：带行号与轻量语法着色的代码编辑区 */}
          <div className="relative flex min-w-0 flex-1 overflow-hidden bg-[var(--bg-elevated)]">
            {/* 左侧行号栏 */}
            <div
              ref={gutterRef}
              aria-hidden="true"
              className="w-10 shrink-0 overflow-hidden border-r border-[var(--border-subtle)] bg-[var(--bg-subtle)]/40 py-3 pr-2 text-right font-mono text-[13px] leading-[22px] text-[var(--fg-muted)] select-none"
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
                className="pointer-events-none absolute inset-0 overflow-hidden py-3 pr-4 pl-3 font-mono text-[13px] leading-[22px] whitespace-pre"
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
                placeholder="在此输入 Mermaid 代码，例如：&#10;flowchart TD&#10;  A(开始) --> B(结束)"
                style={{ tabSize: 2 }}
                className="sedge-scroll relative z-10 h-full w-full resize-none overflow-auto bg-transparent py-3 pr-4 pl-3 font-mono text-[13px] leading-[22px] whitespace-pre text-transparent caret-[var(--fg-primary)] outline-none selection:bg-[var(--accent-soft)]"
              />
            </div>
          </div>
        </div>

        {/* 底部操作栏 */}
        <div className="relative flex shrink-0 items-center justify-between border-t border-[var(--border-subtle)] bg-[var(--bg-elevated)] px-4 py-2.5">
          {/* 左侧：如何使用 Mermaid 绘图 */}
          <div className="relative">
            <button
              type="button"
              onClick={() => setHelpOpen((v) => !v)}
              className="flex items-center gap-1.5 rounded-lg px-2 py-1 text-[13px] text-[var(--accent)] transition-colors hover:bg-[var(--accent-soft)] cursor-pointer"
            >
              <Info className="h-4 w-4" />
              <span>如何使用 Mermaid 绘图</span>
            </button>
            {helpOpen && (
              <div className="absolute bottom-full left-0 z-40 mb-2 w-80 rounded-xl border border-[var(--border-default)] bg-[var(--bg-elevated)] p-3.5 text-[12px] leading-relaxed text-[var(--fg-secondary)] shadow-xl">
                <div className="mb-2 flex items-center justify-between">
                  <span className="font-semibold text-[var(--fg-primary)]">Mermaid 常用语法速查</span>
                  <button
                    type="button"
                    onClick={() => setHelpOpen(false)}
                    className="rounded p-0.5 text-[var(--fg-muted)] hover:bg-[var(--bg-hover)] hover:text-[var(--fg-primary)] cursor-pointer"
                  >
                    <X className="h-3.5 w-3.5" />
                  </button>
                </div>
                <div className="space-y-1.5 font-mono text-[11px]">
                  <div><span className="text-[var(--fg-primary)]">flowchart TD / LR</span> — 纵向 / 横向流程图</div>
                  <div><span className="text-[var(--fg-primary)]">A(圆角)  B[矩形]  C&#123;菱形&#125;</span> — 节点形状</div>
                  <div><span className="text-[var(--fg-primary)]">A --&gt;|条件| B</span> — 带标签箭头连线</div>
                  <div><span className="text-[var(--fg-primary)]">sequenceDiagram</span> — 时序图（A-&gt;&gt;B: 消息）</div>
                  <div><span className="text-[var(--fg-primary)]">mindmap / gantt / erDiagram</span> — 脑图、甘特图、ER 图</div>
                </div>
                <div className="mt-2 border-t border-[var(--border-subtle)] pt-2 text-[11px] text-[var(--fg-muted)]">
                  快捷键：Tab / Shift+Tab 缩进，Ctrl+Enter 快速{mode === 'edit' ? '更新' : '插入'}
                </div>
              </div>
            )}
          </div>

          {/* 右侧：取消 / 插入 */}
          <div className="flex items-center gap-2">
            <button
              type="button"
              onClick={onClose}
              className="h-8 rounded-lg border border-[var(--border-default)] bg-[var(--bg-elevated)] px-4 text-[13px] font-medium text-[var(--fg-primary)] transition-colors hover:bg-[var(--bg-hover)] cursor-pointer"
            >
              取消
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
              className="h-8 rounded-lg bg-[var(--accent)] px-4 text-[13px] font-medium text-white transition-opacity hover:opacity-90 disabled:cursor-not-allowed disabled:opacity-45 cursor-pointer"
            >
              {mode === 'edit' ? '更新' : '插入'}
            </button>
          </div>
        </div>
      </div>
    </div>,
    document.body
  );
};
