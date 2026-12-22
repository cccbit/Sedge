import React, { useContext, useEffect, useRef, useState } from 'react';
import {
  NodeViewContent,
  NodeViewWrapper,
  ReactNodeViewRenderer,
  type NodeViewProps,
} from '@tiptap/react';
import CodeBlock from '@tiptap/extension-code-block';
import { Check, ChevronDown, Code2, Copy, Eye } from 'lucide-react';
import DOMPurify from 'dompurify';
import { highlightRichCodeBlock } from '../shiki-highlighter';
import { RichDocColorSchemeContext } from './context';
/* ============================================================================
   6. SedgeCodeBlockNode 支持语言切换与按需 Shiki 语法高亮预览
   ============================================================================ */
const CODE_LANGUAGES = [
  { value: 'typescript', label: 'TypeScript' },
  { value: 'javascript', label: 'JavaScript' },
  { value: 'rust', label: 'Rust' },
  { value: 'python', label: 'Python' },
  { value: 'json', label: 'JSON' },
  { value: 'bash', label: 'Bash' },
  { value: 'sql', label: 'SQL' },
  { value: 'css', label: 'CSS' },
  { value: 'html', label: 'HTML' },
  { value: 'markdown', label: 'Markdown' },
  { value: 'plaintext', label: '纯文本' },
];

export interface SedgeCodeBlockOptions {
  colorScheme: 'light' | 'dark';
}

function SedgeCodeBlockView({ node, updateAttributes, editor }: NodeViewProps) {
  const language = String(node.attrs.language || 'typescript');
  const [previewShiki, setPreviewShiki] = useState(false);
  const [shikiHtml, setShikiHtml] = useState<string | null>(null);
  const [copied, setCopied] = useState(false);
  const [langMenuOpen, setLangMenuOpen] = useState(false);
  const langMenuRef = useRef<HTMLDivElement | null>(null);
  const copyTimerRef = useRef<number | null>(null);
  const colorScheme = useContext(RichDocColorSchemeContext);

  useEffect(() => {
    return () => {
      if (copyTimerRef.current !== null) window.clearTimeout(copyTimerRef.current);
    };
  }, []);

  const handleCopyCode = () => {
    const text = node.textContent;
    void navigator.clipboard?.writeText(text).then(() => {
      setCopied(true);
      if (copyTimerRef.current !== null) window.clearTimeout(copyTimerRef.current);
      copyTimerRef.current = window.setTimeout(() => setCopied(false), 1800);
    });
  };

  const currentLangLabel =
    CODE_LANGUAGES.find((l) => l.value === language)?.label ?? language;

  useEffect(() => {
    if (!langMenuOpen) return;
    const onPointerDown = (e: MouseEvent) => {
      if (langMenuRef.current && !langMenuRef.current.contains(e.target as globalThis.Node)) {
        setLangMenuOpen(false);
      }
    };
    const onKeyDown = (e: KeyboardEvent) => {
      if (e.key === 'Escape') setLangMenuOpen(false);
    };
    window.addEventListener('mousedown', onPointerDown);
    window.addEventListener('keydown', onKeyDown);
    return () => {
      window.removeEventListener('mousedown', onPointerDown);
      window.removeEventListener('keydown', onKeyDown);
    };
  }, [langMenuOpen]);

  useEffect(() => {
    if (!previewShiki) return;
    let cancelled = false;
    const raw = node.textContent;
    if (language === 'plaintext') {
      setShikiHtml(null);
      return;
    }
    void highlightRichCodeBlock(raw, language, colorScheme)
      .then((html) => {
        if (!cancelled) setShikiHtml(html);
      })
      .catch(() => {
        if (!cancelled) setShikiHtml(null);
      });
    return () => {
      cancelled = true;
    };
  }, [previewShiki, node.textContent, language, colorScheme]);

  return (
    <NodeViewWrapper
      className="sedge-rt-codeblock"
      data-block-id={node.attrs.blockId ?? undefined}
    >
      <div className="sedge-rt-codeblock-bar" contentEditable={false}>
        <div className="flex items-center gap-1.5">
          <Code2 className="h-3.5 w-3.5 opacity-65" />
          <div ref={langMenuRef} className="relative">
            <button
              type="button"
              disabled={!editor.isEditable}
              onClick={() => editor.isEditable && setLangMenuOpen((v) => !v)}
              className="inline-flex h-6 items-center gap-1 rounded-md px-1.5 text-[11.5px] font-medium text-[var(--fg-primary)] transition-colors hover:bg-[var(--bg-hover)] disabled:cursor-default disabled:opacity-70 cursor-pointer"
            >
              <span>{currentLangLabel}</span>
              <ChevronDown
                className={`h-3 w-3 text-[var(--fg-muted)] transition-transform duration-150 ${
                  langMenuOpen ? 'rotate-180 text-[var(--fg-primary)]' : ''
                }`}
              />
            </button>
            {langMenuOpen && (
              <div className="sedge-scroll absolute left-0 top-full z-50 mt-1 max-h-56 w-36 overflow-y-auto rounded-xl border border-[var(--border-default)] bg-[var(--bg-elevated)] p-1 text-[var(--fg-primary)] shadow-xl">
                {CODE_LANGUAGES.map((l) => {
                  const active = l.value === language;
                  return (
                    <button
                      key={l.value}
                      type="button"
                      onClick={() => {
                        updateAttributes({ language: l.value });
                        setLangMenuOpen(false);
                      }}
                      className={`flex w-full items-center justify-between rounded-lg px-2 py-1 text-left text-xs transition-colors cursor-pointer ${
                        active
                          ? 'bg-[var(--accent-soft)] font-medium text-[var(--accent)]'
                          : 'hover:bg-[var(--bg-hover)]'
                      }`}
                    >
                      <span className="truncate">{l.label}</span>
                      {active && <Check className="h-3 w-3 shrink-0 text-[var(--accent)]" />}
                    </button>
                  );
                })}
              </div>
            )}
          </div>
        </div>
        <div className="flex items-center gap-1">
          <button
            type="button"
            onClick={handleCopyCode}
            aria-label="复制代码"
            className="inline-flex items-center gap-1 rounded px-1.5 py-0.5 text-[11px] hover:bg-[var(--bg-hover)] cursor-pointer"
          >
            {copied ? (
              <>
                <Check className="h-3 w-3 text-emerald-500" />
                <span>已复制</span>
              </>
            ) : (
              <>
                <Copy className="h-3 w-3" />
                <span>复制</span>
              </>
            )}
          </button>
          <button
            type="button"
            onClick={() => setPreviewShiki((v) => !v)}
            aria-label={previewShiki ? '编辑代码' : '语法高亮预览'}
            className="inline-flex items-center gap-1 rounded px-1.5 py-0.5 text-[11px] hover:bg-[var(--bg-hover)] cursor-pointer"
          >
            <Eye className="h-3 w-3" />
            {previewShiki ? '编辑代码' : '语法高亮'}
          </button>
        </div>
      </div>
      {previewShiki && shikiHtml && (
        <div
          contentEditable={false}
          onClick={() => editor.isEditable && setPreviewShiki(false)}
          className="sedge-rt-codeblock-shiki cursor-pointer"
          dangerouslySetInnerHTML={{ __html: DOMPurify.sanitize(shikiHtml) }}
        />
      )}
      <pre className={previewShiki && shikiHtml ? 'hidden' : '!my-0 !border-0 !rounded-none'}>
        <NodeViewContent as="code" />
      </pre>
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

  addNodeView() {
    return ReactNodeViewRenderer(SedgeCodeBlockView);
  },
});
