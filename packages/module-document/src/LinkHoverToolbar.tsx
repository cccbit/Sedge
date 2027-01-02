import React, { useCallback, useEffect, useRef, useState } from 'react';
import { useTranslation } from '@sedge/i18n';
import type { Editor } from '@tiptap/core';
import { TextSelection } from '@tiptap/pm/state';
import { Check, PencilLine } from 'lucide-react';
import {
  CopyLinkIcon,
  LINK_RULE_HINT,
  LinkEditPanel,
  LinkMenuIcon,
  UnlinkSlashIcon,
  normalizeLinkHref,
  openExternalUrl,
  type LinkEditPanelProps,
} from '@sedge/editor-shared';

export { LINK_RULE_HINT, LinkEditPanel, LinkMenuIcon, normalizeLinkHref, openExternalUrl };
export type { LinkEditPanelProps };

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

export const LinkHoverToolbar: React.FC<LinkHoverToolbarProps> = ({
  editor,
  containerRef,
}) => {
  const { t } = useTranslation('document');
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
      if (toolbarRef.current?.contains(anchor)) {
        clearHideTimer();
        return;
      }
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
          ? 'absolute z-[var(--z-floating)] select-none'
          : 'absolute z-[var(--z-floating)] rounded-[var(--radius-lg)] border border-[var(--border-default)] bg-[var(--bg-elevated)] font-[family-name:var(--font-ui)] text-[var(--fg-primary)] shadow-[var(--shadow-lg)] select-none'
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
            className="flex h-8 min-w-0 max-w-[160px] items-center rounded-[var(--radius-md)] !border-0 px-2 text-[length:var(--text-sm)] leading-none !text-[var(--fg-secondary)] hover:!text-[var(--fg-primary)]"
          >
            <span className="truncate">{hoverState.href}</span>
          </a>

          {editor.isEditable && (
            <>
              <span className="mx-1 h-5 w-px shrink-0 bg-[var(--border-subtle)]" />
              <button
                type="button"
                title={t('linkToolbar.editLink')}
                aria-label={t('linkToolbar.editLink')}
                onClick={handleStartEdit}
                className="flex h-8 w-8 shrink-0 items-center justify-center rounded-[var(--radius-md)] text-[var(--fg-primary)] transition-colors hover:bg-[var(--bg-hover)] cursor-pointer"
              >
                <PencilLine className="h-4 w-4" strokeWidth={1.75} />
              </button>
              <button
                type="button"
                title={t('linkToolbar.removeLink')}
                aria-label={t('linkToolbar.removeLink')}
                onClick={handleUnlink}
                className="flex h-8 w-8 shrink-0 items-center justify-center rounded-[var(--radius-md)] text-[var(--fg-primary)] transition-colors hover:bg-[var(--bg-hover)] cursor-pointer"
              >
                <UnlinkSlashIcon className="h-4 w-4" />
              </button>
            </>
          )}

          <button
            type="button"
            title={copied ? t('linkToolbar.copiedOriginalUrl') : t('linkToolbar.copyOriginalUrl')}
            aria-label={t('linkToolbar.copyOriginalUrl')}
            onClick={handleCopyUrl}
            className="flex h-8 w-8 shrink-0 items-center justify-center rounded-[var(--radius-md)] text-[var(--fg-primary)] transition-colors hover:bg-[var(--bg-hover)] cursor-pointer"
          >
            {copied ? (
              <Check className="h-4 w-4 text-[var(--doc-accent,var(--accent))]" />
            ) : (
              <CopyLinkIcon className="h-4 w-4" />
            )}
          </button>
        </div>
      )}
    </div>
  );
};
