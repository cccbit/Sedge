import React, { useContext, useEffect, useMemo, useRef, useState } from 'react';
import { useTranslation } from '@sedge/i18n';
import {
  NodeViewContent,
  NodeViewWrapper,
  ReactNodeViewRenderer,
  type NodeViewProps,
} from '@tiptap/react';
import CodeBlock from '@tiptap/extension-code-block';
import {
  AlertCircle,
  Check,
  ChevronDown,
  Copy,
  Search,
  WrapText,
} from 'lucide-react';
import { RichDocColorSchemeContext } from './context';
import {
  getCachedDocumentMermaidSvg,
  hasHorizontalMermaidDirection,
  renderDocumentMermaidSvg,
} from './mermaid-renderer';

/* ============================================================================
   SedgeCodeBlockNode：可折叠、可重命名标题、可搜索语言、自动换行、一键复制、带行号
   ============================================================================ */

interface CodeLanguageOption {
  readonly value: string;
  readonly label: string;
  readonly aliases?: readonly string[];
}

const CODE_LANGUAGES: readonly CodeLanguageOption[] = [
  { value: 'plaintext', label: 'Plain Text', aliases: ['text', 'txt', 'plain', '纯文本'] },
  { value: 'typescript', label: 'TypeScript', aliases: ['ts'] },
  { value: 'javascript', label: 'JavaScript', aliases: ['js'] },
  { value: 'tsx', label: 'TSX' },
  { value: 'jsx', label: 'JSX' },
  { value: 'python', label: 'Python', aliases: ['py'] },
  { value: 'rust', label: 'Rust', aliases: ['rs'] },
  { value: 'go', label: 'Go', aliases: ['golang'] },
  { value: 'java', label: 'Java' },
  { value: 'c', label: 'C' },
  { value: 'cpp', label: 'C++', aliases: ['cc', 'cxx'] },
  { value: 'csharp', label: 'C#', aliases: ['cs'] },
  { value: 'sql', label: 'SQL' },
  { value: 'json', label: 'JSON' },
  { value: 'html', label: 'HTML', aliases: ['htm'] },
  { value: 'css', label: 'CSS' },
  { value: 'scss', label: 'SCSS', aliases: ['sass'] },
  { value: 'markdown', label: 'Markdown', aliases: ['md'] },
  { value: 'mermaid', label: 'Mermaid', aliases: ['mmd', '图表', '流程图', '时序图'] },
  { value: 'bash', label: 'Bash', aliases: ['sh', 'shell', 'zsh'] },
  { value: 'powershell', label: 'PowerShell', aliases: ['ps1', 'ps'] },
  { value: 'yaml', label: 'YAML', aliases: ['yml'] },
  { value: 'xml', label: 'XML' },
  { value: 'php', label: 'PHP' },
  { value: 'ruby', label: 'Ruby', aliases: ['rb'] },
  { value: 'swift', label: 'Swift' },
  { value: 'kotlin', label: 'Kotlin', aliases: ['kt'] },
  { value: 'dart', label: 'Dart' },
  { value: 'dockerfile', label: 'Dockerfile', aliases: ['docker'] },
];

type MermaidViewMode = 'diagram' | 'split' | 'code';

function isMermaidLanguage(lang: string): boolean {
  const normalized = lang.trim().toLowerCase();
  return normalized === 'mermaid' || normalized === 'mmd';
}

let cachedCodeBlockPrefs: { wordWrap: boolean; indent: string } | null = null;
let codeBlockPrefsListenerBound = false;

function readCodeBlockPrefs(): { wordWrap: boolean; indent: string } {
  if (typeof window !== 'undefined' && !codeBlockPrefsListenerBound) {
    codeBlockPrefsListenerBound = true;
    const invalidate = () => {
      cachedCodeBlockPrefs = null;
    };
    window.addEventListener('sedge:doc-appearance-changed', invalidate);
    window.addEventListener('storage', invalidate);
  }
  if (cachedCodeBlockPrefs) return cachedCodeBlockPrefs;
  try {
    const raw = window.localStorage.getItem('sedge_ui_typography_v2');
    if (!raw) {
      cachedCodeBlockPrefs = { wordWrap: false, indent: '    ' };
      return cachedCodeBlockPrefs;
    }
    const parsed = JSON.parse(raw) as {
      codeBlockWordWrap?: boolean;
      codeBlockIndent?: '4spaces' | '2spaces' | 'tab';
    };
    const indent =
      parsed.codeBlockIndent === '2spaces'
        ? '  '
        : parsed.codeBlockIndent === 'tab'
          ? '\t'
          : '    ';
    cachedCodeBlockPrefs = {
      wordWrap: parsed.codeBlockWordWrap === true,
      indent,
    };
    return cachedCodeBlockPrefs;
  } catch {
    return { wordWrap: false, indent: '    ' };
  }
}

export interface SedgeCodeBlockOptions {
  colorScheme: 'light' | 'dark';
}

function SedgeCodeBlockView({ node, updateAttributes, editor }: NodeViewProps) {
  const { t } = useTranslation('document');
  const colorScheme = useContext(RichDocColorSchemeContext);
  const isDark = colorScheme === 'dark';
  const language = String(node.attrs.language || 'plaintext');
  const isMermaid = isMermaidLanguage(language);
  const codeText = node.textContent;
  const title = typeof node.attrs.title === 'string' ? node.attrs.title : '';
  const collapsed = Boolean(node.attrs.collapsed);
  const globalWordWrap = readCodeBlockPrefs().wordWrap;
  const wordWrap =
    typeof node.attrs.wordWrap === 'boolean' ? node.attrs.wordWrap : globalWordWrap;

  const [editingTitle, setEditingTitle] = useState(false);
  const [titleDraft, setTitleDraft] = useState(title);
  const [copied, setCopied] = useState(false);
  const [langMenuOpen, setLangMenuOpen] = useState(false);
  const [viewMenuOpen, setViewMenuOpen] = useState(false);
  const [langQuery, setLangQuery] = useState('');
  const [mermaidMode, setMermaidMode] = useState<MermaidViewMode>(() =>
    isMermaid && codeText.trim().length > 0 ? 'diagram' : 'code'
  );
  const [mermaidAdaptVertical, setMermaidAdaptVertical] = useState(true);
  const [mermaidSvg, setMermaidSvg] = useState<string>(() =>
    isMermaid ? getCachedDocumentMermaidSvg(codeText, isDark, true) ?? '' : ''
  );
  const [mermaidError, setMermaidError] = useState<string | null>(null);
  const [mermaidRendering, setMermaidRendering] = useState(false);
  const [mermaidInView, setMermaidInView] = useState(() => typeof IntersectionObserver === 'undefined');
  const hasHorizontalDir = useMemo(
    () => (isMermaid ? hasHorizontalMermaidDirection(codeText) : false),
    [isMermaid, codeText]
  );

  const mermaidPreviewRef = useRef<HTMLDivElement | null>(null);
  const langMenuRef = useRef<HTMLDivElement | null>(null);
  const viewMenuRef = useRef<HTMLDivElement | null>(null);
  const langSearchInputRef = useRef<HTMLInputElement | null>(null);
  const titleInputRef = useRef<HTMLInputElement | null>(null);
  const copyTimerRef = useRef<number | null>(null);
  const prevIsMermaidRef = useRef(isMermaid);

  useEffect(() => {
    if (!editingTitle) setTitleDraft(title);
  }, [title, editingTitle]);

  useEffect(() => {
    if (editingTitle) {
      titleInputRef.current?.focus();
      titleInputRef.current?.select();
    }
  }, [editingTitle]);

  useEffect(() => {
    if (langMenuOpen) {
      setLangQuery('');
      requestAnimationFrame(() => langSearchInputRef.current?.focus());
    }
  }, [langMenuOpen]);

  useEffect(() => {
    return () => {
      if (copyTimerRef.current !== null) window.clearTimeout(copyTimerRef.current);
    };
  }, []);

  useEffect(() => {
    if (!langMenuOpen && !viewMenuOpen) return;
    const onPointerDown = (e: MouseEvent) => {
      const target = e.target as globalThis.Node;
      if (langMenuOpen && langMenuRef.current && !langMenuRef.current.contains(target)) {
        setLangMenuOpen(false);
      }
      if (viewMenuOpen && viewMenuRef.current && !viewMenuRef.current.contains(target)) {
        setViewMenuOpen(false);
      }
    };
    const onKeyDown = (e: KeyboardEvent) => {
      if (e.key === 'Escape') {
        setLangMenuOpen(false);
        setViewMenuOpen(false);
      }
    };
    window.addEventListener('mousedown', onPointerDown);
    window.addEventListener('keydown', onKeyDown);
    return () => {
      window.removeEventListener('mousedown', onPointerDown);
      window.removeEventListener('keydown', onKeyDown);
    };
  }, [langMenuOpen, viewMenuOpen]);

  // 当已有代码块语言切换为 Mermaid 时，自动按是否有内容决定默认视图
  useEffect(() => {
    if (!prevIsMermaidRef.current && isMermaid) {
      setMermaidMode(codeText.trim().length > 0 ? 'diagram' : 'code');
    }
    prevIsMermaidRef.current = isMermaid;
  }, [isMermaid, codeText]);

  const showDiagram = !collapsed && isMermaid && (mermaidMode === 'diagram' || mermaidMode === 'split');
  const showCode = !collapsed && (!isMermaid || mermaidMode === 'code' || mermaidMode === 'split');

  // Mermaid 预览区视口懒渲染：仅当进入视口附近 300px 时触发动态加载与 SVG 渲染
  useEffect(() => {
    if (!showDiagram || mermaidInView) return;
    const el = mermaidPreviewRef.current;
    if (!el || typeof IntersectionObserver === 'undefined') {
      setMermaidInView(true);
      return;
    }
    const observer = new IntersectionObserver(
      (entries) => {
        if (entries[0]?.isIntersecting) {
          setMermaidInView(true);
          observer.disconnect();
        }
      },
      { rootMargin: '300px 0px' }
    );
    observer.observe(el);
    return () => observer.disconnect();
  }, [showDiagram, mermaidInView]);

  // Mermaid 防抖渲染与缓存复用（语法未写完报错时保留上次成功图表，避免闪烁）
  useEffect(() => {
    if (!showDiagram) return;
    const trimmed = codeText.trim();
    if (!trimmed) {
      setMermaidSvg('');
      setMermaidError(null);
      setMermaidRendering(false);
      return;
    }

    const cached = getCachedDocumentMermaidSvg(trimmed, isDark, mermaidAdaptVertical);
    if (cached !== null) {
      setMermaidSvg(cached);
      setMermaidError(null);
      setMermaidRendering(false);
      return;
    }

    if (!mermaidInView) return;

    let cancelled = false;
    setMermaidRendering(true);
    const timer = window.setTimeout(() => {
      void renderDocumentMermaidSvg(trimmed, isDark, mermaidAdaptVertical)
        .then((svg) => {
          if (cancelled) return;
          setMermaidSvg(svg);
          setMermaidError(null);
          setMermaidRendering(false);
        })
        .catch((err) => {
          if (cancelled) return;
          const message =
            err instanceof Error ? err.message.split('\n')[0] : t('codeBlock.mermaidParseError');
          setMermaidError(message || t('codeBlock.mermaidParseError'));
          setMermaidRendering(false);
        });
    }, 220);

    return () => {
      cancelled = true;
      window.clearTimeout(timer);
    };
  }, [showDiagram, mermaidInView, codeText, isDark, mermaidAdaptVertical]);

  const currentLangLabel =
    CODE_LANGUAGES.find(
      (l) =>
        l.value === language ||
        l.aliases?.some((a) => a.toLowerCase() === language.trim().toLowerCase())
    )?.label ?? language;

  const filteredLanguages = useMemo(() => {
    const q = langQuery.trim().toLowerCase();
    if (!q) return CODE_LANGUAGES;
    return CODE_LANGUAGES.filter(
      (l) =>
        l.label.toLowerCase().includes(q) ||
        l.value.toLowerCase().includes(q) ||
        l.aliases?.some((a) => a.toLowerCase().includes(q))
    );
  }, [langQuery]);

  const lineCount = useMemo(() => {
    if (!codeText) return 1;
    let count = 1;
    for (let i = 0; i < codeText.length; i += 1) {
      if (codeText.charCodeAt(i) === 10) count += 1;
    }
    return count;
  }, [codeText]);

  const lineNumberNodes = useMemo(
    () => Array.from({ length: lineCount }, (_, idx) => <span key={idx + 1}>{idx + 1}</span>),
    [lineCount]
  );

  const handleCopyCode = () => {
    void navigator.clipboard?.writeText(codeText).then(() => {
      setCopied(true);
      if (copyTimerRef.current !== null) window.clearTimeout(copyTimerRef.current);
      copyTimerRef.current = window.setTimeout(() => setCopied(false), 1800);
    });
  };

  const commitTitle = () => {
    const next = titleDraft.trim();
    setEditingTitle(false);
    if (next !== title) {
      updateAttributes({ title: next });
    }
  };

  const mermaidModeLabel =
    mermaidMode === 'diagram'
      ? t('codeBlock.diagram')
      : mermaidMode === 'split'
        ? t('codeBlock.split')
        : t('codeBlock.code');

  const forceControlsVisible = langMenuOpen || viewMenuOpen || collapsed;

  return (
    <NodeViewWrapper
      className="sedge-rt-codeblock"
      data-block-id={node.attrs.blockId ?? undefined}
      data-collapsed={collapsed ? 'true' : undefined}
      data-controls-open={forceControlsVisible ? 'true' : undefined}
    >
      <div className="sedge-rt-codeblock-bar" contentEditable={false}>
        {/* 左侧：悬停/折叠时显示折叠三角 + 可点击编辑的代码块标题 */}
        <div className="flex min-w-0 items-center gap-1">
          <button
            type="button"
            onClick={() => updateAttributes({ collapsed: !collapsed })}
            aria-label={collapsed ? t('codeBlock.expand') : t('codeBlock.collapse')}
            title={collapsed ? t('codeBlock.expand') : t('codeBlock.collapse')}
            className="sedge-rt-codeblock-control inline-flex h-5 w-4 shrink-0 items-center justify-center rounded text-[var(--fg-muted)] transition-all duration-150 hover:bg-[var(--bg-hover)] hover:text-[var(--fg-primary)] cursor-pointer"
          >
            <svg
              viewBox="0 0 12 12"
              className={`h-2.5 w-2.5 fill-current transition-transform duration-150 ${
                collapsed ? '-rotate-90' : ''
              }`}
              aria-hidden="true"
            >
              <path d="M2.5 4.25L6 8.25L9.5 4.25H2.5Z" />
            </svg>
          </button>

          {editingTitle && editor.isEditable ? (
            <input
              ref={titleInputRef}
              type="text"
              value={titleDraft}
              placeholder={t('codeBlock.defaultTitle')}
              onChange={(e) => setTitleDraft(e.target.value)}
              onBlur={commitTitle}
              onKeyDown={(e) => {
                if (e.key === 'Enter') {
                  e.preventDefault();
                  commitTitle();
                } else if (e.key === 'Escape') {
                  e.preventDefault();
                  setTitleDraft(title);
                  setEditingTitle(false);
                }
              }}
              className="h-7 min-w-[80px] max-w-[280px] rounded-md bg-[var(--bg-surface)] px-2 text-[12.5px] font-medium text-[var(--fg-primary)] outline-none ring-1 ring-[var(--doc-accent,var(--accent))]"
            />
          ) : (
            <button
              type="button"
              disabled={!editor.isEditable}
              onClick={() => editor.isEditable && setEditingTitle(true)}
              title={editor.isEditable ? t('codeBlock.clickToRename') : undefined}
              className="truncate rounded px-1 py-0.5 text-[12.5px] font-medium leading-none text-[var(--fg-muted)] transition-colors hover:bg-[var(--bg-hover)] hover:text-[var(--fg-primary)] disabled:cursor-default disabled:hover:bg-transparent cursor-text"
            >
              {title || (isMermaid ? t('codeBlock.mermaidTitle') : t('codeBlock.defaultTitle'))}
            </button>
          )}
        </div>

        {/* 右侧：悬停时显示 Mermaid 视图下拉 + 语言选择 | 自动换行 | 复制 */}
        <div className="sedge-rt-codeblock-control flex shrink-0 items-center gap-1 transition-opacity duration-150">
          {isMermaid && !collapsed && (
            <>
              <div ref={viewMenuRef} className="relative flex items-center">
                <button
                  type="button"
                  onClick={() => {
                    setLangMenuOpen(false);
                    setViewMenuOpen((v) => !v);
                  }}
                  title={t('codeBlock.switchView')}
                  className="flex h-6 items-center gap-1 whitespace-nowrap rounded-md px-1.5 text-[12px] leading-none text-[var(--fg-secondary)] transition-colors hover:bg-[var(--bg-hover)] hover:text-[var(--fg-primary)] cursor-pointer"
                >
                  <span>{mermaidModeLabel}</span>
                  <ChevronDown
                    className={`h-3 w-3 text-[var(--fg-muted)] transition-transform duration-150 ${
                      viewMenuOpen ? 'rotate-180 text-[var(--fg-primary)]' : ''
                    }`}
                  />
                </button>

                {viewMenuOpen && (
                  <div className="absolute right-0 top-full z-50 mt-1.5 min-w-36 w-max max-w-[calc(100vw-16px)] overflow-hidden rounded-xl border border-[var(--border-default)] bg-[var(--bg-elevated)] p-1 font-[family-name:var(--font-ui)] text-[var(--fg-primary)] shadow-xl">
                    {(
                      [
                        { id: 'diagram', label: t('codeBlock.diagram') },
                        { id: 'split', label: t('codeBlock.split') },
                        { id: 'code', label: t('codeBlock.code') },
                      ] as const
                    ).map((item) => {
                      const active = mermaidMode === item.id;
                      return (
                        <button
                          key={item.id}
                          type="button"
                          onClick={() => {
                            setMermaidMode(item.id);
                            setViewMenuOpen(false);
                          }}
                          className={`flex w-full min-w-0 items-center justify-between gap-2 rounded-lg px-2.5 py-1.5 text-left text-[13px] leading-5 transition-colors cursor-pointer ${
                            active
                              ? 'bg-[color-mix(in_srgb,var(--doc-accent,var(--accent))_12%,transparent)] font-medium text-[var(--doc-accent,var(--accent))]'
                              : 'text-[var(--fg-primary)] hover:bg-[var(--bg-hover)]'
                          }`}
                        >
                          <span className="truncate">{item.label}</span>
                          {active && (
                            <Check className="h-3.5 w-3.5 shrink-0 text-[var(--doc-accent,var(--accent))]" />
                          )}
                        </button>
                      );
                    })}

                    {hasHorizontalDir && (
                      <>
                        <div className="my-1 h-px bg-[var(--border-subtle)]" />
                        <button
                          type="button"
                          onClick={() => {
                            setMermaidAdaptVertical((v) => !v);
                            setViewMenuOpen(false);
                          }}
                          className="flex w-full min-w-0 items-center justify-between gap-2 rounded-lg px-2.5 py-1.5 text-left text-[13px] leading-5 text-[var(--fg-primary)] transition-colors hover:bg-[var(--bg-hover)] cursor-pointer"
                        >
                          <span className="truncate">{t('codeBlock.autoVertical')}</span>
                          {mermaidAdaptVertical && (
                            <Check className="h-3.5 w-3.5 shrink-0 text-[var(--doc-accent,var(--accent))]" />
                          )}
                        </button>
                      </>
                    )}
                  </div>
                )}
              </div>
              <span className="mx-0.5 h-3.5 w-px bg-[var(--border-subtle)]" />
            </>
          )}
          <div ref={langMenuRef} className="relative flex items-center">
            <button
              type="button"
              disabled={!editor.isEditable}
              onClick={() => {
                if (!editor.isEditable) return;
                setViewMenuOpen(false);
                setLangMenuOpen((v) => !v);
              }}
              className="flex h-6 items-center gap-1 rounded-md px-1.5 text-[12px] leading-none text-[var(--fg-secondary)] transition-colors hover:bg-[var(--bg-hover)] hover:text-[var(--fg-primary)] disabled:cursor-default disabled:opacity-70 cursor-pointer"
            >
              <span>{currentLangLabel}</span>
              <ChevronDown
                className={`h-3 w-3 text-[var(--fg-muted)] transition-transform duration-150 ${
                  langMenuOpen ? 'rotate-180 text-[var(--fg-primary)]' : ''
                }`}
              />
            </button>

            {langMenuOpen && (
              <div className="absolute right-0 top-full z-50 mt-1.5 w-52 overflow-hidden rounded-xl border border-[var(--border-default)] bg-[var(--bg-elevated)] font-[family-name:var(--font-ui)] text-[var(--fg-primary)] shadow-xl">
                <div className="flex items-center gap-2 border-b border-[var(--border-subtle)] px-2.5 py-2">
                  <Search className="h-3.5 w-3.5 shrink-0 text-[var(--fg-muted)]" />
                  <input
                    ref={langSearchInputRef}
                    type="text"
                    value={langQuery}
                    onChange={(e) => setLangQuery(e.target.value)}
                    placeholder={t('codeBlock.searchLanguage')}
                    className="w-full bg-transparent text-[13px] leading-5 text-[var(--fg-primary)] placeholder:text-[var(--fg-muted)] outline-none"
                  />
                </div>
                <div className="sedge-scroll max-h-64 overflow-y-auto p-1">
                  {filteredLanguages.length === 0 ? (
                    <div className="px-2.5 py-3 text-center text-[13px] text-[var(--fg-muted)]">
                      {t('codeBlock.noMatchingLanguage')}
                    </div>
                  ) : (
                    filteredLanguages.map((l) => {
                      const active = l.value === language;
                      return (
                        <button
                          key={l.value}
                          type="button"
                          onClick={() => {
                            updateAttributes({ language: l.value });
                            setLangMenuOpen(false);
                          }}
                          className={`flex w-full items-center justify-between rounded-lg px-2.5 py-1.5 text-left text-[13px] leading-5 transition-colors cursor-pointer ${
                            active
                              ? 'bg-[color-mix(in_srgb,var(--doc-accent,var(--accent))_12%,transparent)] font-medium text-[var(--doc-accent,var(--accent))]'
                              : 'text-[var(--fg-primary)] hover:bg-[var(--bg-hover)]'
                          }`}
                        >
                          <span className="truncate">{l.label}</span>
                          {active && (
                            <Check className="h-3.5 w-3.5 shrink-0 text-[var(--doc-accent,var(--accent))]" />
                          )}
                        </button>
                      );
                    })
                  )}
                </div>
              </div>
            )}
          </div>

            {(!isMermaid || showCode) && (
              <>
                <span className="mx-0.5 h-3.5 w-px bg-[var(--border-subtle)]" />
                <button
                  type="button"
                  onClick={() => updateAttributes({ wordWrap: !wordWrap })}
                  aria-pressed={wordWrap}
                  className={`inline-flex h-6 items-center gap-1 rounded-md px-1.5 text-[12px] transition-colors cursor-pointer ${
                    wordWrap
                      ? 'bg-[color-mix(in_srgb,var(--doc-accent,var(--accent))_12%,transparent)] text-[var(--doc-accent,var(--accent))]'
                      : 'text-[var(--fg-secondary)] hover:bg-[var(--bg-hover)] hover:text-[var(--fg-primary)]'
                  }`}
                >
                  <WrapText className="h-3.5 w-3.5 shrink-0" />
                  <span className="whitespace-nowrap">{t('codeBlock.wordWrap')}</span>
                </button>
              </>
            )}

            <span className="mx-0.5 h-3.5 w-px bg-[var(--border-subtle)]" />

            <button
              type="button"
              onClick={handleCopyCode}
              aria-label={t('codeBlock.copyCode')}
              className="inline-flex h-6 items-center gap-1 whitespace-nowrap rounded-md px-1.5 text-[12px] text-[var(--fg-secondary)] transition-colors hover:bg-[var(--bg-hover)] hover:text-[var(--fg-primary)] cursor-pointer"
            >
              {copied ? (
                <>
                  <Check className="h-3.5 w-3.5 shrink-0 text-emerald-500" />
                  <span>{t('common.copied')}</span>
                </>
              ) : (
                <>
                  <Copy className="h-3.5 w-3.5 shrink-0" />
                  <span>{t('common.copy')}</span>
                </>
              )}
            </button>
        </div>
      </div>

      {/* 代码编辑主体（带行号，支持折叠与自动换行；Mermaid 仅图表态通过 is-hidden 隐藏以保持 ProseMirror contentDOM 稳定） */}
      {!collapsed && (
        <div className={`sedge-rt-codeblock-body${showCode ? '' : ' is-hidden'}`}>
          <div className="sedge-rt-codeblock-lines" contentEditable={false} aria-hidden="true">
            {lineNumberNodes}
          </div>
          <pre
            className={`sedge-rt-codeblock-pre ${wordWrap ? 'is-wrapped' : ''}`}
          >
            <NodeViewContent as="code" />
          </pre>
        </div>
      )}

      {/* Mermaid 图表预览区（默认展示，分栏模式下位于代码区下方，双击可快速切入编辑） */}
      {showDiagram && (
        <div
          ref={mermaidPreviewRef}
          contentEditable={false}
          onDoubleClick={() => {
            if (mermaidMode === 'diagram') {
              setMermaidMode(editor.isEditable ? 'split' : 'code');
            }
          }}
          title={mermaidMode === 'diagram' ? t('codeBlock.doubleClickToEditMermaid') : undefined}
          className={`sedge-rt-mermaid-preview ${showCode ? 'is-split' : ''}`}
        >
          {!codeText.trim() ? (
            <div className="py-6 text-center text-[12.5px] text-[var(--fg-muted)]">
              {t('codeBlock.mermaidEmptyHint')}
            </div>
          ) : mermaidSvg ? (
            <div
              className="sedge-rt-mermaid-svg"
              dangerouslySetInnerHTML={{ __html: mermaidSvg }}
            />
          ) : mermaidRendering ? (
            <div className="py-6 text-center text-[12.5px] text-[var(--fg-muted)]">
              {t('codeBlock.mermaidRendering')}
            </div>
          ) : null}

          {mermaidError && (
            <div className="mt-2 flex items-start gap-1.5 rounded-md border border-amber-500/30 bg-amber-500/10 px-2.5 py-1.5 text-[11.5px] text-[var(--warning)]">
              <AlertCircle className="mt-0.5 h-3.5 w-3.5 shrink-0" />
              <span className="min-w-0 break-words">{mermaidError}</span>
            </div>
          )}
        </div>
      )}
    </NodeViewWrapper>
  );
}

export const SedgeCodeBlockNode = CodeBlock.extend<SedgeCodeBlockOptions>({
  addOptions() {
    return {
      ...this.parent?.(),
      colorScheme: 'light',
    };
  },

  addAttributes() {
    return {
      ...this.parent?.(),
      title: {
        default: '',
        parseHTML: (el) => el.getAttribute('data-title') || '',
        renderHTML: (attrs) => (attrs.title ? { 'data-title': String(attrs.title) } : {}),
      },
      collapsed: {
        default: false,
        parseHTML: (el) => el.getAttribute('data-collapsed') === 'true',
        renderHTML: (attrs) => (attrs.collapsed ? { 'data-collapsed': 'true' } : {}),
      },
      wordWrap: {
        default: null,
        parseHTML: (el) => {
          const val = el.getAttribute('data-word-wrap');
          if (val === 'true') return true;
          if (val === 'false') return false;
          return null;
        },
        renderHTML: (attrs) => {
          if (attrs.wordWrap === true) return { 'data-word-wrap': 'true' };
          if (attrs.wordWrap === false) return { 'data-word-wrap': 'false' };
          return {};
        },
      },
    };
  },

  addKeyboardShortcuts() {
    return {
      ...this.parent?.(),
      Tab: ({ editor }) => {
        const { state, view } = editor;
        const { $from, from, to, empty } = state.selection;
        if ($from.parent.type.name !== this.name) return false;
        const indent = readCodeBlockPrefs().indent;

        if (empty) {
          view.dispatch(state.tr.insertText(indent, from, to));
          return true;
        }

        // 多行选区：为选区覆盖的每一行行首插入缩进
        const blockStart = $from.start();
        const text = $from.parent.textContent;
        const relFrom = Math.max(0, from - blockStart);
        const relTo = Math.max(relFrom, to - blockStart);
        const lineStart = text.lastIndexOf('\n', Math.max(0, relFrom - 1)) + 1;
        const selectedEnd =
          relTo > relFrom && text[relTo - 1] === '\n' ? relTo - 1 : relTo;
        const lineEndIdx = text.indexOf('\n', selectedEnd);
        const lineEnd = lineEndIdx === -1 ? text.length : lineEndIdx;
        const slice = text.slice(lineStart, lineEnd);
        const replaced = slice
          .split('\n')
          .map((line) => `${indent}${line}`)
          .join('\n');

        view.dispatch(
          state.tr.insertText(replaced, blockStart + lineStart, blockStart + lineEnd)
        );
        return true;
      },
      'Shift-Tab': ({ editor }) => {
        const { state, view } = editor;
        const { $from, from, to } = state.selection;
        if ($from.parent.type.name !== this.name) return false;
        const indent = readCodeBlockPrefs().indent;

        const blockStart = $from.start();
        const text = $from.parent.textContent;
        const relFrom = Math.max(0, from - blockStart);
        const relTo = Math.max(relFrom, to - blockStart);
        const lineStart = text.lastIndexOf('\n', Math.max(0, relFrom - 1)) + 1;
        const selectedEnd =
          relTo > relFrom && text[relTo - 1] === '\n' ? relTo - 1 : relTo;
        const lineEndIdx = text.indexOf('\n', selectedEnd);
        const lineEnd = lineEndIdx === -1 ? text.length : lineEndIdx;
        const slice = text.slice(lineStart, lineEnd);
        const replaced = slice
          .split('\n')
          .map((line) => {
            if (line.startsWith(indent)) return line.slice(indent.length);
            if (line.startsWith('\t')) return line.slice(1);
            if (line.startsWith('    ')) return line.slice(4);
            if (line.startsWith('  ')) return line.slice(2);
            if (line.startsWith(' ')) return line.slice(1);
            return line;
          })
          .join('\n');

        if (replaced === slice) return true;
        view.dispatch(
          state.tr.insertText(replaced, blockStart + lineStart, blockStart + lineEnd)
        );
        return true;
      },
    };
  },

  addNodeView() {
    return ReactNodeViewRenderer(SedgeCodeBlockView);
  },
});
