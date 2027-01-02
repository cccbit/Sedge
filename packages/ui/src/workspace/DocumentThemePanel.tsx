import React, { useState } from 'react';
import { Check, Palette, Plus, Trash2 } from 'lucide-react';
import type {
  DocumentThemeColorMode,
  DocumentThemeDefinition,
  ResolvedDocumentTheme,
} from '@sedge/shared-types';
import { createCustomDocumentTheme } from '@sedge/core';
import { useTranslation } from '@sedge/i18n';
import { cn } from '../primitives/cn';
import { Button } from '../primitives/Button';
import { Badge, Input } from '../primitives/Input';

export interface DocumentThemePanelProps {
  readonly allThemes: DocumentThemeDefinition[];
  readonly resolved: ResolvedDocumentTheme;
  readonly documentThemeOverrideId: string | 'inherit';
  readonly workspaceDefaultThemeId: string;
  readonly supportsDocumentTheme: boolean;
  readonly onSetDocumentTheme: (themeId: string | 'inherit') => void;
  readonly onSetWorkspaceDefaultTheme: (themeId: string) => void;
  readonly onSaveCustomTheme: (theme: DocumentThemeDefinition) => void;
  readonly onDeleteCustomTheme: (themeId: string) => void;
}

export function DocumentThemePanel({
  allThemes,
  resolved,
  documentThemeOverrideId,
  workspaceDefaultThemeId,
  supportsDocumentTheme,
  onSetDocumentTheme,
  onSetWorkspaceDefaultTheme,
  onSaveCustomTheme,
  onDeleteCustomTheme,
}: DocumentThemePanelProps) {
  const { t } = useTranslation('ui');
  const [creating, setCreating] = useState(false);
  const [customName, setCustomName] = useState(() => t('documentTheme.defaultCustomName'));
  const [fontSize, setFontSize] = useState(resolved.theme.layout.baseFontSizePx);
  const [lineHeight, setLineHeight] = useState(resolved.theme.layout.lineHeight);
  const [maxWidth, setMaxWidth] = useState(resolved.theme.layout.contentMaxWidthPx);
  const [colorMode, setColorMode] = useState<DocumentThemeColorMode>(resolved.theme.colorMode);
  const [quoteStyle, setQuoteStyle] = useState<'bar' | 'card' | 'minimal'>(
    resolved.theme.layout.quoteStyle
  );
  const [paperBg, setPaperBg] = useState(resolved.theme.light.background);
  const [paperText, setPaperText] = useState(resolved.theme.light.textPrimary);
  const [confirmDeleteThemeId, setConfirmDeleteThemeId] = useState<string | null>(null);

  if (!supportsDocumentTheme) {
    return (
      <div className="rounded-lg border border-[var(--border-subtle)] bg-[var(--bg-app)] p-3 text-xs leading-relaxed text-[var(--fg-secondary)]">
        <div className="mb-1 font-medium text-[var(--fg-primary)]">
          {t('documentTheme.unsupportedTitle')}
        </div>
        {t('documentTheme.unsupportedDesc')}
      </div>
    );
  }

  const sourceLabel =
    resolved.source === 'document'
      ? t('documentTheme.sourceDocument')
      : resolved.source === 'workspace'
        ? t('documentTheme.sourceWorkspace')
        : t('documentTheme.sourceGlobal');

  const handleSaveCustom = () => {
    const id = `custom-${Date.now().toString(36)}`;
    const next = createCustomDocumentTheme({
      id,
      name: customName,
      baseTheme: resolved.theme,
      colorMode,
      layoutPatch: {
        baseFontSizePx: fontSize,
        lineHeight,
        contentMaxWidthPx: maxWidth,
        quoteStyle,
      },
      lightPatch: {
        background: paperBg,
        textPrimary: paperText,
      },
    });
    onSaveCustomTheme(next);
    onSetDocumentTheme(next.id);
    setCreating(false);
  };

  return (
    <div className="space-y-4 text-xs">
      {/* 继承状态说明 */}
      <div className="rounded-lg border border-[var(--border-subtle)] bg-[var(--bg-app)] p-2.5">
        <div className="flex flex-wrap items-center justify-between gap-2">
          <span className="min-w-0 truncate font-medium text-[var(--fg-primary)]">
            {t('documentTheme.currentTypography')}
          </span>
          <Badge tone="accent" className="shrink-0">
            {sourceLabel}
          </Badge>
        </div>
        <p className="mt-1.5 text-[11px] leading-relaxed text-[var(--fg-muted)]">
          {t('documentTheme.metaNotePrefix')}
          <code className="rounded bg-[var(--bg-muted)] px-1">.sedge/config/doc-meta.json</code>
          {t('documentTheme.metaNoteSuffix')}
        </p>
      </div>

      {/* 继承选项 */}
      <div className="flex flex-wrap items-center justify-between gap-2">
        <span className="min-w-0 truncate font-medium text-[var(--fg-secondary)]">
          {t('documentTheme.overrideSectionTitle')}
        </span>
        {documentThemeOverrideId !== 'inherit' && (
          <button
            type="button"
            onClick={() => onSetDocumentTheme('inherit')}
            className="shrink-0 text-[11px] text-[var(--accent)] hover:underline cursor-pointer"
          >
            {t('documentTheme.resetInherit')}
          </button>
        )}
      </div>

      {/* 主题卡片列表 */}
      <div className="space-y-1.5">
        {allThemes.map((theme) => {
          const isCurrent = resolved.theme.id === theme.id;
          const isWorkspaceDefault = workspaceDefaultThemeId === theme.id;
          return (
            <div
              key={theme.id}
              onClick={() => onSetDocumentTheme(theme.id)}
              className={cn(
                'group cursor-pointer rounded-lg border p-2.5 transition-all',
                isCurrent
                  ? 'border-[var(--accent)] bg-[var(--accent-soft)]/45'
                  : 'border-[var(--border-subtle)] bg-[var(--bg-surface)] hover:border-[var(--border-default)]'
              )}
            >
              <div className="flex items-center justify-between gap-2">
                <div className="flex min-w-0 flex-1 items-center gap-2">
                  {/* 纸张微缩色块预览 */}
                  <span
                    className="flex h-5 w-5 shrink-0 items-center justify-center rounded border border-black/10 text-[10px] font-bold shadow-xs"
                    style={{
                      backgroundColor: theme.light.background,
                      color: theme.light.textPrimary,
                      fontFamily: theme.layout.fontHeading,
                    }}
                  >
                    {t('documentTheme.previewGlyph')}
                  </span>
                  <span
                    title={theme.name}
                    className="min-w-0 truncate font-medium text-[var(--fg-primary)]"
                  >
                    {theme.name}
                  </span>
                  {isWorkspaceDefault && (
                    <Badge className="shrink-0">{t('documentTheme.workspaceDefaultBadge')}</Badge>
                  )}
                </div>

                <div className="flex shrink-0 items-center gap-1">
                  {!theme.isBuiltin &&
                    (confirmDeleteThemeId === theme.id ? (
                      <div
                        className="flex items-center gap-1"
                        onClick={(e) => e.stopPropagation()}
                      >
                        <button
                          type="button"
                          onClick={() => {
                            setConfirmDeleteThemeId(null);
                            onDeleteCustomTheme(theme.id);
                          }}
                          className="rounded bg-[var(--danger)] px-1.5 py-0.5 text-[10.5px] font-medium text-white hover:opacity-90 cursor-pointer"
                        >
                          {t('documentTheme.confirmDelete')}
                        </button>
                        <button
                          type="button"
                          onClick={() => setConfirmDeleteThemeId(null)}
                          className="rounded px-1.5 py-0.5 text-[10.5px] text-[var(--fg-muted)] hover:bg-[var(--bg-hover)] cursor-pointer"
                        >
                          {t('documentTheme.cancel')}
                        </button>
                      </div>
                    ) : (
                      <button
                        type="button"
                        title={t('documentTheme.deleteCustomTheme')}
                        aria-label={t('documentTheme.deleteCustomTheme')}
                        onClick={(e) => {
                          e.stopPropagation();
                          setConfirmDeleteThemeId(theme.id);
                        }}
                        className="rounded p-1 text-[var(--fg-muted)] hover:bg-[var(--danger-soft)] hover:text-[var(--danger)] cursor-pointer"
                      >
                        <Trash2 className="h-3 w-3" />
                      </button>
                    ))}
                  {isCurrent && <Check className="h-3.5 w-3.5 text-[var(--accent)]" />}
                </div>
              </div>

              <p className="mt-1 line-clamp-2 text-[11px] leading-relaxed text-[var(--fg-muted)]">
                {theme.description}
              </p>

              <div className="mt-2 flex flex-wrap items-center justify-between gap-1 text-[10.5px] text-[var(--fg-muted)]">
                <span className="min-w-0 truncate">
                  {t('documentTheme.layoutMeta', {
                    fontSize: theme.layout.baseFontSizePx,
                    lineHeight: theme.layout.lineHeight,
                    maxWidth: theme.layout.contentMaxWidthPx,
                  })}
                </span>
                {!isWorkspaceDefault && (
                  <button
                    type="button"
                    onClick={(e) => {
                      e.stopPropagation();
                      onSetWorkspaceDefaultTheme(theme.id);
                    }}
                    className="shrink-0 opacity-0 text-[var(--accent)] hover:underline group-hover:opacity-100 cursor-pointer"
                  >
                    {t('documentTheme.setAsWorkspaceDefault')}
                  </button>
                )}
              </div>
            </div>
          );
        })}
      </div>

      {/* 自定义文档主题创建器 */}
      {!creating ? (
        <Button
          variant="secondary"
          size="sm"
          className="w-full"
          onClick={() => {
            setCustomName(t('documentTheme.defaultCustomName'));
            setFontSize(resolved.theme.layout.baseFontSizePx);
            setLineHeight(resolved.theme.layout.lineHeight);
            setMaxWidth(resolved.theme.layout.contentMaxWidthPx);
            setColorMode(resolved.theme.colorMode);
            setQuoteStyle(resolved.theme.layout.quoteStyle);
            setPaperBg(resolved.theme.light.background);
            setPaperText(resolved.theme.light.textPrimary);
            setCreating(true);
          }}
        >
          <Plus className="h-3.5 w-3.5 shrink-0" />
          <span className="truncate">{t('documentTheme.createCustomButton')}</span>
        </Button>
      ) : (
        <div className="space-y-3 rounded-lg border border-[var(--border-default)] bg-[var(--bg-surface)] p-3">
          <div className="flex items-center gap-1.5 font-medium text-[var(--fg-primary)]">
            <Palette className="h-3.5 w-3.5 shrink-0 text-[var(--accent)]" />
            <span className="min-w-0 truncate" title={t('documentTheme.customFormTitle')}>
              {t('documentTheme.customFormTitle')}
            </span>
          </div>

          <div className="space-y-1">
            <label className="text-[11px] text-[var(--fg-secondary)]">
              {t('documentTheme.themeNameLabel')}
            </label>
            <Input
              value={customName}
              onChange={(e) => setCustomName(e.target.value)}
              placeholder={t('documentTheme.themeNamePlaceholder')}
            />
          </div>

          <div className="grid grid-cols-2 gap-2">
            <div className="space-y-1">
              <label className="block truncate text-[11px] text-[var(--fg-secondary)]">
                {t('documentTheme.baseFontSize', { size: fontSize })}
              </label>
              <input
                type="range"
                min={13}
                max={20}
                step={0.5}
                value={fontSize}
                onChange={(e) => setFontSize(Number(e.target.value))}
                className="w-full"
              />
            </div>
            <div className="space-y-1">
              <label className="block truncate text-[11px] text-[var(--fg-secondary)]">
                {t('documentTheme.lineHeight', { value: lineHeight })}
              </label>
              <input
                type="range"
                min={1.4}
                max={2.1}
                step={0.05}
                value={lineHeight}
                onChange={(e) => setLineHeight(Number(e.target.value))}
                className="w-full"
              />
            </div>
          </div>

          <div className="space-y-1">
            <label className="block truncate text-[11px] text-[var(--fg-secondary)]">
              {t('documentTheme.contentMaxWidth', { width: maxWidth })}
            </label>
            <input
              type="range"
              min={600}
              max={1080}
              step={20}
              value={maxWidth}
              onChange={(e) => setMaxWidth(Number(e.target.value))}
              className="w-full"
            />
          </div>

          <div className="space-y-1">
            <label className="text-[11px] text-[var(--fg-secondary)]">
              {t('documentTheme.colorModeLabel')}
            </label>
            <div className="grid grid-cols-3 gap-1">
              {(
                [
                  ['follow-app', t('documentTheme.colorModes.followApp')],
                  ['light', t('documentTheme.colorModes.light')],
                  ['dark', t('documentTheme.colorModes.dark')],
                ] as const
              ).map(([mode, label]) => (
                <button
                  key={mode}
                  type="button"
                  title={label}
                  onClick={() => setColorMode(mode)}
                  className={cn(
                    'truncate rounded-md border px-1.5 py-1 text-[11px] cursor-pointer',
                    colorMode === mode
                      ? 'border-[var(--accent)] bg-[var(--accent-soft)] text-[var(--accent)] font-medium'
                      : 'border-[var(--border-subtle)] text-[var(--fg-secondary)]'
                  )}
                >
                  {label}
                </button>
              ))}
            </div>
          </div>

          <div className="space-y-1">
            <label className="text-[11px] text-[var(--fg-secondary)]">
              {t('documentTheme.quoteStyleLabel')}
            </label>
            <div className="grid grid-cols-3 gap-1">
              {(
                [
                  ['bar', t('documentTheme.quoteStyles.bar')],
                  ['card', t('documentTheme.quoteStyles.card')],
                  ['minimal', t('documentTheme.quoteStyles.minimal')],
                ] as const
              ).map(([style, label]) => (
                <button
                  key={style}
                  type="button"
                  title={label}
                  onClick={() => setQuoteStyle(style)}
                  className={cn(
                    'truncate rounded-md border px-1.5 py-1 text-[11px] cursor-pointer',
                    quoteStyle === style
                      ? 'border-[var(--accent)] bg-[var(--accent-soft)] text-[var(--accent)] font-medium'
                      : 'border-[var(--border-subtle)] text-[var(--fg-secondary)]'
                  )}
                >
                  {label}
                </button>
              ))}
            </div>
          </div>

          <div className="grid grid-cols-2 gap-2">
            <label className="flex min-w-0 items-center justify-between gap-1 rounded border border-[var(--border-subtle)] px-2 py-1">
              <span className="truncate text-[11px] text-[var(--fg-secondary)]">
                {t('documentTheme.paperBg')}
              </span>
              <input
                type="color"
                value={paperBg}
                onChange={(e) => setPaperBg(e.target.value)}
                className="h-5 w-6 shrink-0 cursor-pointer border-0 bg-transparent"
              />
            </label>
            <label className="flex min-w-0 items-center justify-between gap-1 rounded border border-[var(--border-subtle)] px-2 py-1">
              <span className="truncate text-[11px] text-[var(--fg-secondary)]">
                {t('documentTheme.paperText')}
              </span>
              <input
                type="color"
                value={paperText}
                onChange={(e) => setPaperText(e.target.value)}
                className="h-5 w-6 shrink-0 cursor-pointer border-0 bg-transparent"
              />
            </label>
          </div>

          <div className="flex flex-wrap justify-end gap-1.5 pt-1">
            <Button variant="ghost" size="xs" onClick={() => setCreating(false)}>
              {t('documentTheme.cancel')}
            </Button>
            <Button variant="primary" size="xs" onClick={handleSaveCustom}>
              {t('documentTheme.saveAndApply')}
            </Button>
          </div>
        </div>
      )}
    </div>
  );
}
