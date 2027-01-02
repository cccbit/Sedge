import React, { useEffect } from 'react';
import { createPortal } from 'react-dom';
import { Check, Copy, HelpCircle, Loader2, X } from 'lucide-react';
import { useTranslation } from '@sedge/i18n';
import type {
  BoardExportBackground,
  BoardExportImageFormat,
  BoardExportScope,
  BoardPdfPageSize,
} from './export';

export type BoardExportModalKind = 'image' | 'pdf';

export interface BoardImageExportPrefs {
  format: BoardExportImageFormat;
  scope: BoardExportScope;
  background: BoardExportBackground;
  includeGrid: boolean;
  embedSceneData: boolean;
  scale: 1 | 2 | 3 | 4;
  padding: 0 | 16 | 32 | 64;
}

export interface BoardPdfExportPrefs {
  scope: BoardExportScope;
  pageSize: BoardPdfPageSize;
  background: 'white' | 'dark';
  includeGrid: boolean;
  scale: 1 | 2 | 3;
  padding: 0 | 16 | 32 | 64;
}

export interface BoardExportDialogProps {
  readonly open: boolean;
  readonly kind: BoardExportModalKind;
  readonly hasSelection: boolean;
  readonly imagePrefs: BoardImageExportPrefs;
  readonly pdfPrefs: BoardPdfExportPrefs;
  readonly previewUrl: string | null;
  readonly previewMeta: string;
  readonly previewIsTransparent: boolean;
  readonly previewLoading: boolean;
  readonly busy: boolean;
  readonly copied: boolean;
  readonly oversizedWarning?: boolean;
  readonly onChangeImagePrefs: (patch: Partial<BoardImageExportPrefs>) => void;
  readonly onChangePdfPrefs: (patch: Partial<BoardPdfExportPrefs>) => void;
  readonly onClose: () => void;
  readonly onCopy: () => void;
  readonly onConfirmExport: () => void;
}

function RadioOption({
  active,
  disabled,
  label,
  onClick,
}: {
  active: boolean;
  disabled?: boolean;
  label: string;
  onClick: () => void;
}) {
  return (
    <button
      type="button"
      role="radio"
      aria-checked={active}
      disabled={disabled}
      onClick={onClick}
      className="flex items-center gap-2 text-[13.5px] text-[var(--fg-primary)] disabled:cursor-not-allowed disabled:opacity-40 cursor-pointer"
    >
      <span
        className={`flex h-4 w-4 shrink-0 items-center justify-center rounded-full transition-colors ${
          active
            ? 'border-[5px] border-[var(--accent)] bg-[var(--bg-elevated)]'
            : 'border border-[var(--border-strong)] bg-transparent'
        }`}
      />
      <span>{label}</span>
    </button>
  );
}

function PillOption({
  active,
  disabled,
  label,
  onClick,
}: {
  active: boolean;
  disabled?: boolean;
  label: string;
  onClick: () => void;
}) {
  return (
    <button
      type="button"
      disabled={disabled}
      onClick={onClick}
      className={`h-7 rounded-lg border px-2.5 text-[12.5px] font-medium transition-colors disabled:cursor-not-allowed disabled:opacity-40 cursor-pointer ${
        active
          ? 'border-[var(--accent)] bg-[var(--accent)]/10 text-[var(--accent)]'
          : 'border-[var(--border-default)] bg-[var(--bg-surface)] text-[var(--fg-primary)] hover:bg-[var(--bg-hover)]'
      }`}
    >
      {label}
    </button>
  );
}

const CHECKERBOARD_STYLE: React.CSSProperties = {
  backgroundImage:
    'linear-gradient(45deg, rgba(148,163,184,0.18) 25%, transparent 25%), ' +
    'linear-gradient(-45deg, rgba(148,163,184,0.18) 25%, transparent 25%), ' +
    'linear-gradient(45deg, transparent 75%, rgba(148,163,184,0.18) 75%), ' +
    'linear-gradient(-45deg, transparent 75%, rgba(148,163,184,0.18) 75%)',
  backgroundSize: '14px 14px',
  backgroundPosition: '0 0, 0 7px, 7px -7px, -7px 0',
};

export function BoardExportDialog({
  open,
  kind,
  hasSelection,
  imagePrefs,
  pdfPrefs,
  previewUrl,
  previewMeta,
  previewIsTransparent,
  previewLoading,
  busy,
  copied,
  oversizedWarning,
  onChangeImagePrefs,
  onChangePdfPrefs,
  onClose,
  onCopy,
  onConfirmExport,
}: BoardExportDialogProps) {
  const { t } = useTranslation('board');
  useEffect(() => {
    if (!open) return;
    const onKeyDown = (e: KeyboardEvent) => {
      if (e.key === 'Escape') {
        e.preventDefault();
        onClose();
      } else if (e.key === 'Enter' && !busy) {
        const tag = (e.target as HTMLElement | null)?.tagName;
        if (tag !== 'BUTTON' && tag !== 'TEXTAREA' && tag !== 'INPUT') {
          e.preventDefault();
          onConfirmExport();
        }
      }
    };
    window.addEventListener('keydown', onKeyDown);
    return () => window.removeEventListener('keydown', onKeyDown);
  }, [busy, onClose, onConfirmExport, open]);

  if (!open || typeof document === 'undefined') return null;

  const isPdf = kind === 'pdf';
  const scope = isPdf ? pdfPrefs.scope : imagePrefs.scope;
  const includeGrid = isPdf ? pdfPrefs.includeGrid : imagePrefs.includeGrid;
  const showGridToggle = isPdf || (imagePrefs.format === 'png' && imagePrefs.background !== 'transparent');

  return createPortal(
    <div
      className="fixed inset-0 z-[130] flex items-center justify-center bg-black/35 p-4 font-[family-name:var(--font-ui)]"
      onMouseDown={(e) => {
        if (e.target === e.currentTarget) onClose();
      }}
    >
      <div
        role="dialog"
        aria-modal="true"
        aria-label={isPdf ? t('exportDialog.titlePdf') : t('exportDialog.titleImage')}
        className="w-full max-w-[700px] rounded-2xl border border-[var(--border-default)] bg-[var(--bg-elevated)] px-6 py-5 text-[var(--fg-primary)] shadow-2xl"
      >
        {/* 标题栏（与导出 Markdown 设置弹窗一致） */}
        <div className="mb-5 flex items-center justify-between gap-2 min-w-0">
          <h3 className="truncate text-[15px] font-semibold text-[var(--fg-primary)]">
            {isPdf ? t('exportDialog.titlePdf') : t('exportDialog.titleImage')}
          </h3>
          <button
            type="button"
            aria-label={t('common.close')}
            onClick={onClose}
            className="flex h-7 w-7 shrink-0 items-center justify-center rounded-lg text-[var(--fg-muted)] transition-colors hover:bg-[var(--bg-hover)] hover:text-[var(--fg-primary)] cursor-pointer"
          >
            <X className="h-4 w-4" />
          </button>
        </div>

        {/* 主体：左缩略预览 + 右配置项 */}
        <div className="grid grid-cols-1 gap-6 sm:grid-cols-[220px_minmax(0,1fr)]">
          {/* 左侧预览 */}
          <div className="flex flex-col gap-2 min-w-0">
            <div
              className="relative flex h-[200px] w-full items-center justify-center overflow-hidden rounded-xl border border-[var(--border-default)] bg-[var(--bg-surface)] p-3"
              style={previewIsTransparent ? CHECKERBOARD_STYLE : undefined}
            >
              {previewLoading ? (
                <Loader2 className="h-5 w-5 animate-spin text-[var(--fg-muted)]" />
              ) : previewUrl ? (
                isPdf && (pdfPrefs.pageSize === 'a4-landscape' || pdfPrefs.pageSize === 'a4-portrait') ? (
                  <div
                    style={{
                      backgroundColor: pdfPrefs.background === 'dark' ? '#0F172A' : '#FFFFFF',
                    }}
                    className={`flex items-center justify-center overflow-hidden rounded-[3px] border border-black/15 p-[5px] shadow-md transition-all duration-150 ${
                      pdfPrefs.pageSize === 'a4-landscape'
                        ? 'h-[130px] w-[184px]'
                        : 'h-[172px] w-[122px]'
                    }`}
                  >
                    <img
                      src={previewUrl}
                      alt={t('exportDialog.pdfPreviewAlt')}
                      className="max-h-full max-w-full object-contain"
                    />
                  </div>
                ) : (
                  <img
                    src={previewUrl}
                    alt={t('exportDialog.exportPreviewAlt')}
                    className="max-h-full max-w-full rounded-sm object-contain shadow-sm"
                  />
                )
              ) : (
                <span className="text-[12.5px] text-[var(--fg-muted)]">{t('exportDialog.noPreview')}</span>
              )}
            </div>
            <div className="flex items-center justify-between gap-2 text-[12px] text-[var(--fg-muted)] min-w-0">
              <span className="truncate">{previewMeta}</span>
              {oversizedWarning && (
                <span className="shrink-0 whitespace-nowrap text-amber-500">
                  {t('exportDialog.largeSize')}
                </span>
              )}
            </div>
          </div>

          {/* 右侧选项 */}
          <div className="space-y-4 min-w-0">
            {!isPdf && (
              <div className="flex flex-wrap items-center gap-x-4 gap-y-2">
                <span className="w-[88px] shrink-0 text-[13.5px] text-[var(--fg-muted)]">
                  {t('exportDialog.format')}
                </span>
                <div className="flex flex-wrap items-center gap-4">
                  <RadioOption
                    active={imagePrefs.format === 'png'}
                    label="PNG"
                    onClick={() => onChangeImagePrefs({ format: 'png' })}
                  />
                  <RadioOption
                    active={imagePrefs.format === 'svg'}
                    label={t('exportDialog.svgVector')}
                    onClick={() => onChangeImagePrefs({ format: 'svg' })}
                  />
                </div>
              </div>
            )}

            <div className="flex flex-wrap items-center gap-x-4 gap-y-2">
              <span className="w-[88px] shrink-0 text-[13.5px] text-[var(--fg-muted)]">
                {t('exportDialog.scope')}
              </span>
              <div className="flex flex-wrap items-center gap-4">
                <RadioOption
                  active={scope === 'all'}
                  label={t('exportDialog.scopeAll')}
                  onClick={() =>
                    isPdf ? onChangePdfPrefs({ scope: 'all' }) : onChangeImagePrefs({ scope: 'all' })
                  }
                />
                <RadioOption
                  active={scope === 'selection'}
                  disabled={!hasSelection}
                  label={t('exportDialog.scopeSelection')}
                  onClick={() =>
                    isPdf
                      ? onChangePdfPrefs({ scope: 'selection' })
                      : onChangeImagePrefs({ scope: 'selection' })
                  }
                />
                <RadioOption
                  active={scope === 'viewport'}
                  label={t('exportDialog.scopeViewport')}
                  onClick={() =>
                    isPdf
                      ? onChangePdfPrefs({ scope: 'viewport' })
                      : onChangeImagePrefs({ scope: 'viewport' })
                  }
                />
              </div>
            </div>

            {isPdf && (
              <div className="flex flex-wrap items-center gap-x-4 gap-y-2">
                <span className="w-[88px] shrink-0 text-[13.5px] text-[var(--fg-muted)]">
                  {t('exportDialog.pageSize')}
                </span>
                <div className="flex flex-wrap items-center gap-2">
                  {(
                    [
                      { id: 'fit', label: t('exportDialog.fitCanvas') },
                      { id: 'a4-landscape', label: t('exportDialog.a4Landscape') },
                      { id: 'a4-portrait', label: t('exportDialog.a4Portrait') },
                    ] as const
                  ).map((item) => (
                    <PillOption
                      key={item.id}
                      active={pdfPrefs.pageSize === item.id}
                      label={item.label}
                      onClick={() => onChangePdfPrefs({ pageSize: item.id })}
                    />
                  ))}
                </div>
              </div>
            )}

            <div className="flex flex-wrap items-center gap-x-4 gap-y-2">
              <span className="w-[88px] shrink-0 text-[13.5px] text-[var(--fg-muted)]">
                {t('exportDialog.background')}
              </span>
              <div className="flex flex-wrap items-center gap-4">
                {!isPdf && (
                  <RadioOption
                    active={imagePrefs.background === 'transparent'}
                    label={t('exportDialog.transparentBg')}
                    onClick={() => onChangeImagePrefs({ background: 'transparent' })}
                  />
                )}
                <RadioOption
                  active={(isPdf ? pdfPrefs.background : imagePrefs.background) === 'white'}
                  label={t('exportDialog.pureWhite')}
                  onClick={() =>
                    isPdf
                      ? onChangePdfPrefs({ background: 'white' })
                      : onChangeImagePrefs({ background: 'white' })
                  }
                />
                <RadioOption
                  active={(isPdf ? pdfPrefs.background : imagePrefs.background) === 'dark'}
                  label={t('exportDialog.dark')}
                  onClick={() =>
                    isPdf
                      ? onChangePdfPrefs({ background: 'dark' })
                      : onChangeImagePrefs({ background: 'dark' })
                  }
                />
              </div>
            </div>

            {showGridToggle && (
              <div className="flex flex-wrap items-center gap-x-4 gap-y-2">
                <span className="w-[88px] shrink-0 text-[13.5px] text-[var(--fg-muted)]">
                  {t('exportDialog.grid')}
                </span>
                <button
                  type="button"
                  role="switch"
                  aria-checked={includeGrid}
                  onClick={() =>
                    isPdf
                      ? onChangePdfPrefs({ includeGrid: !pdfPrefs.includeGrid })
                      : onChangeImagePrefs({ includeGrid: !imagePrefs.includeGrid })
                  }
                  className="flex items-center gap-2.5 text-[13.5px] text-[var(--fg-primary)] cursor-pointer"
                >
                  <span
                    aria-hidden="true"
                    className={`relative inline-flex h-[18px] w-[32px] shrink-0 items-center rounded-full transition-colors ${
                      includeGrid ? 'bg-[var(--accent)]' : 'bg-[var(--border-strong,var(--bg-muted))]'
                    }`}
                  >
                    <span
                      className={`inline-block h-[14px] w-[14px] transform rounded-full bg-white shadow-xs transition-transform ${
                        includeGrid ? 'translate-x-[16px]' : 'translate-x-[2px]'
                      }`}
                    />
                  </span>
                  <span>{t('exportDialog.keepGridBg')}</span>
                </button>
              </div>
            )}

            {(isPdf || imagePrefs.format === 'png') && (
              <div className="flex flex-wrap items-center gap-x-4 gap-y-2">
                <span className="w-[88px] shrink-0 text-[13.5px] text-[var(--fg-muted)]">
                  {t('exportDialog.resolution')}
                </span>
                <div className="flex flex-wrap items-center gap-2">
                  {(isPdf ? ([1, 2, 3] as const) : ([1, 2, 3, 4] as const)).map((s) => (
                    <PillOption
                      key={s}
                      active={(isPdf ? pdfPrefs.scale : imagePrefs.scale) === s}
                      label={`${s}x`}
                      onClick={() =>
                        isPdf
                          ? onChangePdfPrefs({ scale: s as 1 | 2 | 3 })
                          : onChangeImagePrefs({ scale: s })
                      }
                    />
                  ))}
                </div>
              </div>
            )}

            {scope !== 'viewport' && (
              <div className="flex flex-wrap items-center gap-x-4 gap-y-2">
                <span className="w-[88px] shrink-0 text-[13.5px] text-[var(--fg-muted)]">
                  {t('exportDialog.padding')}
                </span>
                <div className="flex flex-wrap items-center gap-2">
                  {(
                    [
                      { value: 0, label: t('exportDialog.paddingNone') },
                      { value: 16, label: t('exportDialog.paddingCompact') },
                      { value: 32, label: t('exportDialog.paddingMedium') },
                      { value: 64, label: t('exportDialog.paddingLoose') },
                    ] as const
                  ).map((item) => (
                    <PillOption
                      key={item.value}
                      active={(isPdf ? pdfPrefs.padding : imagePrefs.padding) === item.value}
                      label={item.label}
                      onClick={() =>
                        isPdf
                          ? onChangePdfPrefs({ padding: item.value })
                          : onChangeImagePrefs({ padding: item.value })
                      }
                    />
                  ))}
                </div>
              </div>
            )}

            {!isPdf && (
              <div className="flex flex-wrap items-center gap-x-4 gap-y-2">
                <span className="w-[88px] shrink-0 text-[13.5px] text-[var(--fg-muted)]">
                  {t('exportDialog.boardData')}
                </span>
                <div className="flex items-center gap-1.5">
                  <button
                    type="button"
                    role="switch"
                    aria-checked={imagePrefs.embedSceneData}
                    onClick={() =>
                      onChangeImagePrefs({ embedSceneData: !imagePrefs.embedSceneData })
                    }
                    className="flex items-center gap-2.5 text-[13.5px] text-[var(--fg-primary)] cursor-pointer"
                  >
                    <span
                      aria-hidden="true"
                      className={`relative inline-flex h-[18px] w-[32px] shrink-0 items-center rounded-full transition-colors ${
                        imagePrefs.embedSceneData
                          ? 'bg-[var(--accent)]'
                          : 'bg-[var(--border-strong,var(--bg-muted))]'
                      }`}
                    >
                      <span
                        className={`inline-block h-[14px] w-[14px] transform rounded-full bg-white shadow-xs transition-transform ${
                          imagePrefs.embedSceneData ? 'translate-x-[16px]' : 'translate-x-[2px]'
                        }`}
                      />
                    </span>
                    <span>{t('exportDialog.includeBoardData')}</span>
                  </button>
                  <span className="group relative inline-flex items-center">
                    <HelpCircle
                      aria-label={t('exportDialog.includeBoardDataHint')}
                      className="h-3.5 w-3.5 text-[var(--fg-muted)] transition-colors group-hover:text-[var(--fg-primary)]"
                    />
                    <span
                      role="tooltip"
                      className="pointer-events-none invisible absolute bottom-full left-1/2 z-50 mb-2 w-60 -translate-x-1/2 rounded-lg border border-[var(--border-default)] bg-[var(--bg-elevated)] px-2.5 py-2 text-[12px] leading-relaxed text-[var(--fg-secondary)] opacity-0 shadow-lg transition-opacity group-hover:visible group-hover:opacity-100"
                    >
                      {t('exportDialog.includeBoardDataHint')}
                    </span>
                  </span>
                </div>
              </div>
            )}
          </div>
        </div>

        {/* 底部按钮栏（与导出 Markdown 设置弹窗一致） */}
        <div className="mt-7 flex flex-wrap items-center justify-end gap-2.5">
          {!isPdf && (
            <button
              type="button"
              disabled={busy}
              onClick={onCopy}
              className="mr-auto inline-flex h-8 items-center gap-1.5 whitespace-nowrap rounded-lg border border-[var(--border-default)] bg-[var(--bg-surface)] px-3.5 text-[13px] font-medium text-[var(--fg-primary)] transition-colors hover:bg-[var(--bg-hover)] disabled:opacity-50 cursor-pointer"
            >
              {copied ? (
                <>
                  <Check className="h-3.5 w-3.5 text-emerald-500" />
                  <span>{t('common.copied')}</span>
                </>
              ) : (
                <>
                  <Copy className="h-3.5 w-3.5" />
                  <span>
                    {imagePrefs.format === 'svg'
                      ? t('exportDialog.copySvgCode')
                      : t('exportDialog.copyToClipboard')}
                  </span>
                </>
              )}
            </button>
          )}
          <button
            type="button"
            onClick={onClose}
            className="h-8 whitespace-nowrap rounded-lg border border-[var(--border-default)] bg-[var(--bg-surface)] px-4 text-[13px] font-medium text-[var(--fg-primary)] transition-colors hover:bg-[var(--bg-hover)] cursor-pointer"
          >
            {t('common.cancel')}
          </button>
          <button
            type="button"
            disabled={busy}
            onClick={onConfirmExport}
            className="inline-flex h-8 items-center gap-1.5 whitespace-nowrap rounded-lg bg-[var(--accent)] px-4 text-[13px] font-medium text-[var(--accent-fg)] transition-opacity hover:opacity-90 disabled:opacity-50 cursor-pointer"
          >
            {busy && <Loader2 className="h-3.5 w-3.5 animate-spin" />}
            <span>{isPdf ? t('exportDialog.exportPdf') : t('exportDialog.export')}</span>
          </button>
        </div>
      </div>
    </div>,
    document.body
  );
}
