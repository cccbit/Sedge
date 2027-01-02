import React, { useEffect, useRef, useState } from 'react';
import { t as i18nT, useTranslation } from '@sedge/i18n';

export function getLinkRuleHint(): string {
  return i18nT('editor:linkPanel.ruleHint');
}

export const LINK_RULE_HINT = i18nT('editor:linkPanel.ruleHint');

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

export const UnlinkSlashIcon: React.FC<{ className?: string }> = ({ className }) => (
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

export const CopyLinkIcon: React.FC<{ className?: string }> = ({ className }) => (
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

export function normalizeLinkHref(raw: string): string | null {
  const trimmed = raw.trim();
  if (!trimmed) return null;
  if (/^(https?:\/\/|mailto:|\/|#)/i.test(trimmed)) return trimmed;
  return null;
}

export function openExternalUrl(url: string): void {
  const clean = url.trim();
  if (!clean) return;
  if (typeof window === 'undefined') return;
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

export interface LinkEditPanelProps {
  readonly initialText?: string;
  readonly initialUrl?: string;
  readonly autoFocusField?: 'text' | 'url';
  readonly onConfirm: (payload: { text: string; url: string }) => void;
  readonly onCancel: () => void;
}

export const LinkEditPanel: React.FC<LinkEditPanelProps> = ({
  initialText = '',
  initialUrl = '',
  autoFocusField = 'url',
  onConfirm,
  onCancel,
}) => {
  const { t } = useTranslation('editor');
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
        setUrlError(t('linkPanel.ruleHint'));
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
    <div className="w-[380px] max-w-[calc(100vw-2rem)] rounded-xl border border-[var(--border-default)] bg-[var(--bg-elevated)] p-3 font-[family-name:var(--font-ui)] text-[var(--fg-primary)] shadow-[var(--shadow-lg)]">
      <div className="grid grid-cols-[auto_1fr_auto] items-center gap-x-2.5 gap-y-2.5">
        <label className="text-[13px] text-[var(--fg-primary)] whitespace-nowrap select-none">
          {t('linkPanel.textLabel')}
        </label>
        <input
          ref={textInputRef}
          type="text"
          value={draftText}
          onChange={(e) => setDraftText(e.target.value)}
          onKeyDown={handleKeyDown}
          placeholder={t('linkPanel.textPlaceholder')}
          className="h-8 w-full min-w-0 rounded-lg border border-[var(--border-default)] bg-[var(--bg-surface)] px-2.5 text-[13px] text-[var(--fg-primary)] outline-none placeholder:text-[var(--fg-muted)] focus:border-[var(--doc-accent,var(--accent))]"
        />
        <span aria-hidden="true" />

        <label className="text-[13px] text-[var(--fg-primary)] whitespace-nowrap select-none">
          {t('linkPanel.urlLabel')}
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
          placeholder={t('linkPanel.urlPlaceholder')}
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
            className={`h-8 shrink-0 whitespace-nowrap rounded-lg px-4 text-[13px] font-medium transition-colors ${
              canSubmit
                ? 'bg-[var(--doc-accent,var(--accent))] text-white hover:opacity-90 cursor-pointer'
                : 'bg-[var(--fg-muted)]/35 text-white/90 cursor-not-allowed'
            }`}
          >
            {t('linkPanel.confirm')}
          </button>
          {!canSubmit && showConfirmHint && (
            <div
              role="tooltip"
              className="pointer-events-none absolute bottom-full right-0 z-50 mb-1.5 w-max max-w-[340px] rounded-lg border border-[var(--border-default)] bg-[var(--bg-elevated)] px-2.5 py-1.5 text-[12px] text-[var(--fg-secondary)] shadow-[var(--shadow-lg)]"
            >
              {t('linkPanel.ruleHint')}
            </div>
          )}
        </span>
      </div>
      {urlError && (
        <p className="mt-2 pl-[36px] text-[11px] text-[var(--danger)]">{urlError}</p>
      )}
    </div>
  );
};
