import React, { useCallback, useEffect, useRef, useState } from 'react';
import type { Editor } from '@tiptap/core';
import { TextSelection } from '@tiptap/pm/state';
import { Check, PencilLine } from 'lucide-react';

export const LINK_RULE_HINT = '请输入以 https://、http://、mailto:、/ 或 # 开头的地址';

export const LinkMenuIcon: React.FC<{ className?: string; strokeWidth?: number }> = ({
  className,
  strokeWidth = 2.1,
}) => (
  <svg
    viewBox="0 0 24 24"
    fill="none"
    stroke="currentColor"
    strokeWidth={strokeWidth}
    strokeLinecap="round"
    strokeLinejoin="round"
    className={className}
    aria-hidden="true"
  >
    <g transform="translate(12 12) rotate(-45)">
      <path d="M-1.8 3.1H-4.6a3.1 3.1 0 0 1 0-6.2h2.8" />
      <path d="M1.8-3.1h2.8a3.1 3.1 0 0 1 0 6.2H1.8" />
      <line x1="-3.4" y1="0" x2="3.4" y2="0" />
    </g>
  </svg>
);

const UnlinkSlashIcon: React.FC<{ className?: string }> = ({ className }) => (
  <svg
    viewBox="0 0 24 24"
    fill="none"
    stroke="currentColor"
    strokeWidth="1.9"
    strokeLinecap="round"
    strokeLinejoin="round"
    className={className}
    aria-hidden="true"
  >
    <path d="M4.5 4.5l15 15" />
    <path d="M13.5 8.5l1.3-1.3a3.6 3.6 0 0 1 5.1 5.1l-1.3 1.3" />
    <path d="M10.5 15.5l-1.3 1.3a3.6 3.6 0 0 1-5.1-5.1l1.3-1.3" />
  </svg>
);

const CopyLinkIcon: React.FC<{ className?: string }> = ({ className }) => (
  <svg
    viewBox="0 0 24 24"
    fill="none"
    stroke="currentColor"
    strokeWidth="1.8"
    strokeLinecap="round"
    strokeLinejoin="round"
    className={className}
    aria-hidden="true"
  >
    <path d="M15.5 6.5V5.5a2 2 0 0 0-2-2h-8a2 2 0 0 0-2 2v8a2 2 0 0 0 2 2h1" />
    <g transform="translate(14.5 14.5) rotate(-45)">
      <path d="M-1.4 2.7H-4a2.7 2.7 0 0 1 0-5.4h2.6" />
      <path d="M1.4-2.7H4a2.7 2.7 0 0 1 0 5.4H1.4" />
    </g>
  </svg>
);

interface LinkHoverState {
  readonly anchorEl: HTMLAnchorElement;
  readonly href: string;
  readonly text: string;
  readonly top: number;
  readonly left: number;
  readonly placeBelow: boolean;
}

interface LinkHoverToolbarProps {
  readonly editor: Editor;
  readonly containerRef: React.RefObject<HTMLDivElement | null>;
}

export interface LinkEditPanelProps {
  readonly initialText?: string;
  readonly initialUrl?: string;
  readonly autoFocusField?: 'text' | 'url';
  readonly onConfirm: (payload: { text: string; url: string }) => void;
  readonly onCancel: () => void;
}

export function normalizeLinkHref(raw: string): string | null {
  const trimmed = raw.trim();
  if (!trimmed) return null;
  if (/^(https?:\/\/|mailto:|\/|#)/i.test(trimmed)) return trimmed;
  return null;
}

export function openExternalUrl(url: string): void {
  const clean = url.trim();
  if (!clean) return;
  if (/^(https?:\/\/|mailto:)/i.test(clean)) {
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
  }
  window.open(clean, '_blank', 'noopener,noreferrer');
}

function selectLinkRange(editor: Editor, anchorEl: HTMLAnchorElement): boolean {
  try {
    const pos = editor.view.posAtDOM(anchorEl, 0);
    const maxPos = editor.state.doc.content.size;
    const resolved = editor.state.doc.resolve(Math.min(Math.max(0, pos), maxPos));
    const tr = editor.state.tr.setSelection(TextSelection.near(resolved));
    editor.view.dispatch(tr);
    return true;
  } catch {
    return false;
  }
}

export const LinkEditPanel: React.FC<LinkEditPanelProps> = ({
  initialText = '',
  initialUrl = '',
  autoFocusField = 'url',
  onConfirm,
  onCancel,
}) => {
  const [draftText, setDraftText] = useState(initialText);
  const [draftUrl, setDraftUrl] = useState(initialUrl);
  const [urlError, setUrlError] = useState<string | null>(null);
  const [showConfirmHint, setShowConfirmHint] = useState(false);

  const textInputRef = useRef<HTMLInputElement | null>(null);
  const urlInputRef = useRef<HTMLInputElement | null>(null);

  useEffect(() => {
    requestAnimationFrame(() => {
      const target = autoFocusField === 'text' ? textInputRef.current : urlInputRef.current;
      target?.focus();
      target?.select();
    });
  }, [autoFocusField]);

  const normalizedUrl = normalizeLinkHref(draftUrl);
  const canSubmit = normalizedUrl !== null;

  const handleSubmit = () => {
    if (!normalizedUrl) {
      if (draftUrl.trim()) {
        setUrlError(LINK_RULE_HINT);
      }
      return;
    }
    const finalText = draftText.trim() || normalizedUrl;
    onConfirm({ text: finalText, url: normalizedUrl });
  };

  const handleKeyDown = (e: React.KeyboardEvent<HTMLInputElement>) => {
    if (e.key === 'Enter' && !e.nativeEvent.isComposing) {
      e.preventDefault();
      handleSubmit();
    } else if (e.key === 'Escape') {
      e.preventDefault();
      onCancel();
    }
  };

  return (
    <div className="w-[380px] rounded-xl border border-[var(--border-default)] bg-[var(--bg-elevated)] p-3 font-[family-name:var(--font-ui)] text-[var(--fg-primary)] shadow-[var(--shadow-lg)]">
      <div className="grid grid-cols-[auto_1fr_auto] items-center gap-x-2.5 gap-y-2.5">
        <label className="text-[13px] text-[var(--fg-primary)] whitespace-nowrap select-none">
          文本
        </label>
        <input
          ref={textInputRef}
          type="text"
          value={draftText}
          onChange={(e) => setDraftText(e.target.value)}
          onKeyDown={handleKeyDown}
          placeholder="输入文本"
          className="h-8 w-full min-w-0 rounded-lg border border-[var(--border-default)] bg-[var(--bg-surface)] px-2.5 text-[13px] text-[var(--fg-primary)] outline-none placeholder:text-[var(--fg-muted)] focus:border-[var(--doc-accent,var(--accent))]"
        />
        <span aria-hidden="true" />

        <label className="text-[13px] text-[var(--fg-primary)] whitespace-nowrap select-none">
          链接
        </label>
        <input
          ref={urlInputRef}
          type="text"
          value={draftUrl}
          onChange={(e) => {
            setDraftUrl(e.target.value);
            if (urlError) setUrlError(null);
          }}
          onKeyDown={handleKeyDown}
          placeholder="粘贴或输入链接"
          className="h-8 w-full min-w-0 rounded-lg border border-[var(--border-default)] bg-[var(--bg-surface)] px-2.5 text-[13px] text-[var(--fg-primary)] outline-none placeholder:text-[var(--fg-muted)] focus:border-[var(--doc-accent,var(--accent))]"
        />
        <span
          className="relative inline-flex"
          onMouseEnter={() => {
            if (!canSubmit) setShowConfirmHint(true);
          }}
          onMouseLeave={() => setShowConfirmHint(false)}
        >
          <button
            type="button"
            onClick={handleSubmit}
            disabled={!canSubmit}
            className={`h-8 shrink-0 rounded-lg px-4 text-[13px] font-medium transition-colors ${
              canSubmit
                ? 'bg-[var(--doc-accent,var(--accent))] text-white hover:opacity-90 cursor-pointer'
                : 'bg-[var(--fg-muted)]/35 text-white/90 cursor-not-allowed'
            }`}
          >
            确认
          </button>
          {!canSubmit && showConfirmHint && (
            <div
              role="tooltip"
              className="pointer-events-none absolute bottom-full right-0 z-50 mb-1.5 whitespace-nowrap rounded-lg border border-[var(--border-default)] bg-[var(--bg-elevated)] px-2.5 py-1.5 text-[12px] text-[var(--fg-secondary)] shadow-[var(--shadow-lg)]"
            >
              {LINK_RULE_HINT}
            </div>
          )}
        </span>
      </div>
      {urlError && (
        <p className="mt-2 pl-[36px] text-[11px] text-red-500">{urlError}</p>
      )}
    </div>
  );
};

export const LinkHoverToolbar: React.FC<LinkHoverToolbarProps> = ({
  editor,
  containerRef,
}) => {
  const [hoverState, setHoverState] = useState<LinkHoverState | null>(null);
  const [isEditing, setIsEditing] = useState(false);
  const [copied, setCopied] = useState(false);

  const toolbarRef = useRef<HTMLDivElement | null>(null);
  const hideTimerRef = useRef<number | null>(null);
  const copyTimerRef = useRef<number | null>(null);
  const isEditingRef = useRef(false);
  isEditingRef.current = isEditing;

  const clearHideTimer = useCallback(() => {
    if (hideTimerRef.current !== null) {
      window.clearTimeout(hideTimerRef.current);
      hideTimerRef.current = null;
    }
  }, []);

  const scheduleHide = useCallback(() => {
    if (isEditingRef.current) return;
    clearHideTimer();
    hideTimerRef.current = window.setTimeout(() => {
      setHoverState(null);
      setCopied(false);
      hideTimerRef.current = null;
    }, 220);
  }, [clearHideTimer]);

  const computePosition = useCallback(
    (anchorEl: HTMLAnchorElement, estimatedWidth = 280): LinkHoverState | null => {
      const hostEl = containerRef.current;
      if (!hostEl || !anchorEl.isConnected) return null;
      const href = anchorEl.getAttribute('href') ?? '';
      if (!href) return null;
      const text = anchorEl.textContent ?? '';

      const hostRect = hostEl.getBoundingClientRect();
      const linkRect = anchorEl.getBoundingClientRect();
      const toolbarHeight = 46;
      const placeBelow = linkRect.top < toolbarHeight + 16;

      const top = placeBelow
        ? Math.round(linkRect.bottom - hostRect.top + 6)
        : Math.round(linkRect.top - hostRect.top - 6);
      const maxLeft = Math.max(0, hostRect.width - estimatedWidth);
      const left = Math.round(Math.min(Math.max(0, linkRect.left - hostRect.left), maxLeft));

      return { anchorEl, href, text, top, left, placeBelow };
    },
    [containerRef]
  );

  useEffect(() => {
    const hostEl = containerRef.current;
    if (!hostEl) return;

    const onMouseOver = (e: MouseEvent) => {
      if (isEditingRef.current) return;
      const target = e.target as HTMLElement | null;
      const anchor = target?.closest('a[href]') as HTMLAnchorElement | null;
      if (!anchor || !hostEl.contains(anchor)) return;
      // 忽略浮动工具条自身内部的 <a>
      if (toolbarRef.current?.contains(anchor)) {
        clearHideTimer();
        return;
      }
      // 忽略文档内部引用芯片
      if (anchor.hasAttribute('data-doc-ref') || anchor.closest('[data-doc-ref]')) return;
      clearHideTimer();
      const next = computePosition(anchor);
      if (next) {
        setHoverState(next);
        setCopied(false);
      }
    };

    const onMouseOut = (e: MouseEvent) => {
      if (isEditingRef.current) return;
      const target = e.target as HTMLElement | null;
      const related = e.relatedTarget as HTMLElement | null;
      const fromAnchor = target?.closest('a[href]');
      if (!fromAnchor) return;
      if (related && (toolbarRef.current?.contains(related) || fromAnchor.contains(related))) {
        return;
      }
      scheduleHide();
    };

    const onPointerDownOutside = (e: MouseEvent) => {
      const target = e.target as globalThis.Node;
      if (toolbarRef.current?.contains(target)) return;
      setIsEditing(false);
      setHoverState(null);
    };

    const onKeyDown = (e: KeyboardEvent) => {
      if (e.key === 'Escape' && (isEditingRef.current || hoverState)) {
        setIsEditing(false);
        setHoverState(null);
      }
    };

    hostEl.addEventListener('mouseover', onMouseOver);
    hostEl.addEventListener('mouseout', onMouseOut);
    window.addEventListener('mousedown', onPointerDownOutside);
    window.addEventListener('keydown', onKeyDown);

    return () => {
      clearHideTimer();
      if (copyTimerRef.current !== null) window.clearTimeout(copyTimerRef.current);
      hostEl.removeEventListener('mouseover', onMouseOver);
      hostEl.removeEventListener('mouseout', onMouseOut);
      window.removeEventListener('mousedown', onPointerDownOutside);
      window.removeEventListener('keydown', onKeyDown);
    };
  }, [containerRef, clearHideTimer, scheduleHide, computePosition, hoverState]);

  if (!hoverState) return null;

  const handleStartEdit = () => {
    clearHideTimer();
    const next = computePosition(hoverState.anchorEl, 388);
    if (next) setHoverState(next);
    setIsEditing(true);
  };

  const handleConfirmEdit = ({ text, url }: { text: string; url: string }) => {
    if (selectLinkRange(editor, hoverState.anchorEl)) {
      if (text !== hoverState.text) {
        editor.chain().focus().extendMarkRange('link').run();
        const { from, to } = editor.state.selection;
        editor
          .chain()
          .focus()
          .insertContentAt(
            { from, to },
            {
              type: 'text',
              text,
              marks: [{ type: 'link', attrs: { href: url } }],
            }
          )
          .run();
      } else {
        editor.chain().focus().extendMarkRange('link').setLink({ href: url }).run();
      }
    }
    setIsEditing(false);
    setHoverState(null);
  };

  const handleCancelEdit = () => {
    setIsEditing(false);
    setHoverState(null);
  };

  const handleUnlink = () => {
    if (selectLinkRange(editor, hoverState.anchorEl)) {
      editor.chain().focus().extendMarkRange('link').unsetLink().run();
    }
    setIsEditing(false);
    setHoverState(null);
  };

  const handleCopyUrl = () => {
    const text = hoverState.href;
    const markCopied = () => {
      setCopied(true);
      if (copyTimerRef.current !== null) window.clearTimeout(copyTimerRef.current);
      copyTimerRef.current = window.setTimeout(() => setCopied(false), 1500);
    };
    if (navigator.clipboard && typeof navigator.clipboard.writeText === 'function') {
      void navigator.clipboard
        .writeText(text)
        .then(markCopied)
        .catch(() => {
          try {
            const ta = document.createElement('textarea');
            ta.value = text;
            ta.style.position = 'fixed';
            ta.style.opacity = '0';
            document.body.appendChild(ta);
            ta.select();
            document.execCommand('copy');
            document.body.removeChild(ta);
            markCopied();
          } catch {
            // ignore
          }
        });
    }
  };

  return (
    <div
      ref={toolbarRef}
      contentEditable={false}
      onMouseEnter={clearHideTimer}
      onMouseLeave={scheduleHide}
      onMouseDown={(e) => e.stopPropagation()}
      style={{
        top: hoverState.top,
        left: hoverState.left,
        transform: hoverState.placeBelow ? undefined : 'translateY(-100%)',
      }}
      className={
        isEditing
          ? 'absolute z-40 select-none'
          : 'absolute z-40 rounded-xl border border-[var(--border-default)] bg-[var(--bg-elevated)] font-[family-name:var(--font-ui)] text-[var(--fg-primary)] shadow-[var(--shadow-lg)] select-none'
      }
    >
      {isEditing ? (
        <LinkEditPanel
          initialText={hoverState.text}
          initialUrl={hoverState.href}
          autoFocusField="url"
          onConfirm={handleConfirmEdit}
          onCancel={handleCancelEdit}
        />
      ) : (
        <div className="flex items-center gap-1 p-1.5">
          <a
            href={hoverState.href}
            target="_blank"
            rel="noopener noreferrer"
            title={hoverState.href}
            onClick={(e) => {
              e.preventDefault();
              openExternalUrl(hoverState.href);
            }}
            style={{ borderBottom: 'none', textDecoration: 'none' }}
            className="flex h-8 min-w-0 max-w-[160px] items-center rounded-lg !border-0 px-2 text-[13px] leading-none !text-[var(--fg-secondary)] hover:!text-[var(--fg-primary)]"
          >
            <span className="truncate">{hoverState.href}</span>
          </a>

          {editor.isEditable && (
            <>
              <span className="mx-1 h-5 w-px shrink-0 bg-[var(--border-subtle)]" />
              <button
                type="button"
                title="编辑链接"
                aria-label="编辑链接"
                onClick={handleStartEdit}
                className="flex h-8 w-8 shrink-0 items-center justify-center rounded-lg text-[var(--fg-primary)] transition-colors hover:bg-[var(--bg-hover)] cursor-pointer"
              >
                <PencilLine className="h-[18px] w-[18px]" />
              </button>
              <button
                type="button"
                title="移除链接"
                aria-label="移除链接"
                onClick={handleUnlink}
                className="flex h-8 w-8 shrink-0 items-center justify-center rounded-lg text-[var(--fg-primary)] transition-colors hover:bg-[var(--bg-hover)] cursor-pointer"
              >
                <UnlinkSlashIcon className="h-[18px] w-[18px]" />
              </button>
            </>
          )}

          <button
            type="button"
            title={copied ? '已复制原始网页链接' : '复制原始网页链接'}
            aria-label="复制原始网页链接"
            onClick={handleCopyUrl}
            className="flex h-8 w-8 shrink-0 items-center justify-center rounded-lg text-[var(--fg-primary)] transition-colors hover:bg-[var(--bg-hover)] cursor-pointer"
          >
            {copied ? (
              <Check className="h-[18px] w-[18px] text-[var(--doc-accent,var(--accent))]" />
            ) : (
              <CopyLinkIcon className="h-[18px] w-[18px]" />
            )}
          </button>
        </div>
      )}
    </div>
  );
};
