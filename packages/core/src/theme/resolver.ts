import type {
  DocumentThemeDefinition,
  DocumentThemePalette,
  DocumentThemeTypographyAndLayout,
  ResolvedDocumentTheme,
} from '@sedge/shared-types';
import { t } from '@sedge/i18n';
import {
  BUILTIN_DOCUMENT_THEMES,
  GLOBAL_DEFAULT_DOCUMENT_THEME_ID,
} from './builtin-themes';

export interface ResolveDocumentThemeInput {
  readonly documentThemeId?: string | 'inherit';
  readonly workspaceDefaultThemeId?: string;
  readonly globalDefaultThemeId?: string;
  readonly customThemes: readonly DocumentThemeDefinition[];
  readonly resolvedAppColorScheme: 'light' | 'dark';
}

export function getAllDocumentThemes(
  customThemes: readonly DocumentThemeDefinition[] = []
): DocumentThemeDefinition[] {
  const byId = new Map<string, DocumentThemeDefinition>();
  for (const theme of BUILTIN_DOCUMENT_THEMES) {
    byId.set(theme.id, {
      ...theme,
      name: theme.name,
      description: theme.description,
    });
  }
  for (const theme of customThemes) {
    if (!theme.isBuiltin && !byId.has(theme.id)) {
      byId.set(theme.id, theme);
    }
  }
  return Array.from(byId.values());
}

/**
 * 文档主题三级继承解析器：
 * 单篇文档独立主题 > 工作空间默认文档主题 > 应用全局默认文档主题 > 内置兜底主题
 */
export function resolveDocumentTheme(input: ResolveDocumentThemeInput): ResolvedDocumentTheme {
  const allThemes = getAllDocumentThemes(input.customThemes);
  const findById = (id?: string) => (id ? allThemes.find((t) => t.id === id) : undefined);

  let chosenTheme: DocumentThemeDefinition | undefined;
  let source: 'document' | 'workspace' | 'global' = 'global';

  if (input.documentThemeId && input.documentThemeId !== 'inherit') {
    const docTheme = findById(input.documentThemeId);
    if (docTheme) {
      chosenTheme = docTheme;
      source = 'document';
    }
  }

  if (!chosenTheme && input.workspaceDefaultThemeId) {
    const wsTheme = findById(input.workspaceDefaultThemeId);
    if (wsTheme) {
      chosenTheme = wsTheme;
      source = 'workspace';
    }
  }

  if (!chosenTheme && input.globalDefaultThemeId) {
    const globalTheme = findById(input.globalDefaultThemeId);
    if (globalTheme) {
      chosenTheme = globalTheme;
      source = 'global';
    }
  }

  const fallback =
    findById(GLOBAL_DEFAULT_DOCUMENT_THEME_ID) ?? BUILTIN_DOCUMENT_THEMES[0]!;
  const finalTheme = chosenTheme ?? fallback;

  const effectiveColorScheme: 'light' | 'dark' =
    finalTheme.colorMode === 'follow-app'
      ? input.resolvedAppColorScheme
      : finalTheme.colorMode;

  const activePalette: DocumentThemePalette =
    effectiveColorScheme === 'dark' ? finalTheme.dark : finalTheme.light;

  return {
    theme: finalTheme,
    source,
    effectiveColorScheme,
    activePalette,
  };
}

/**
 * 将解析后的文档主题映射为局部 CSS Custom Properties（仅挂载在 .doc-theme-scope 上，不影响软件外壳 UI）
 */
export function documentThemeToCssVariables(
  resolved: ResolvedDocumentTheme
): Record<string, string> {
  const { layout } = resolved.theme;
  const p = resolved.activePalette;

  return {
    '--doc-color-scheme': resolved.effectiveColorScheme,
    '--doc-bg': p.background,
    '--doc-fg': p.textPrimary,
    '--doc-fg-secondary': p.textSecondary,
    '--doc-fg-muted': p.textMuted,
    '--doc-heading-color': p.headingColor,
    '--doc-accent': p.accentColor,
    '--doc-quote-bg': p.quoteBackground,
    '--doc-quote-border': p.quoteBorder,
    '--doc-quote-fg': p.quoteText,
    '--doc-code-bg': p.codeBackground,
    '--doc-code-fg': p.codeText,
    '--doc-code-border': p.codeBorder,
    '--doc-table-border': p.tableBorder,
    '--doc-table-header-bg': p.tableHeaderBackground,
    '--doc-table-stripe-bg': p.tableStripeBackground,
    '--doc-divider': p.dividerColor,
    '--doc-video-icon': p.videoIconColor ?? '#8e51ff',
    '--doc-video-icon-fold': p.videoIconFoldColor ?? '#c19fff',
    '--doc-code-icon': p.codeIconColor ?? '#2962ff',
    '--doc-code-icon-fold': p.codeIconFoldColor ?? '#1947c2',
    '--doc-font-body': layout.fontBody,
    '--doc-font-heading': layout.fontHeading,
    '--doc-font-mono': layout.fontMono,
    '--doc-font-size': `${layout.baseFontSizePx}px`,
    '--doc-font-weight-body': String(layout.bodyFontWeight),
    '--doc-font-weight-heading': String(layout.headingFontWeight),
    '--doc-line-height': String(layout.lineHeight),
    '--doc-paragraph-spacing': `${layout.paragraphSpacingEm}em`,
    '--doc-heading-mt': `${layout.headingMarginTopEm}em`,
    '--doc-heading-mb': `${layout.headingMarginBottomEm}em`,
    '--doc-max-width': `${layout.contentMaxWidthPx}px`,
    '--doc-padding-x': `${layout.pagePaddingXRem}rem`,
    '--doc-padding-y': `${layout.pagePaddingYRem}rem`,
    '--doc-list-spacing': `${layout.listItemSpacingEm}em`,
    '--doc-code-radius': `${layout.codeBlockRadiusPx}px`,
  };
}

export function createCustomDocumentTheme(params: {
  id: string;
  name: string;
  description?: string;
  baseTheme: DocumentThemeDefinition;
  colorMode?: DocumentThemeDefinition['colorMode'];
  layoutPatch?: Partial<DocumentThemeTypographyAndLayout>;
  lightPatch?: Partial<DocumentThemePalette>;
  darkPatch?: Partial<DocumentThemePalette>;
}): DocumentThemeDefinition {
  return {
    schemaVersion: 1,
    id: params.id,
    name: params.name.trim() || t('core:themes.customDefaultName'),
    description:
      params.description ??
      t('core:themes.customDefaultDescription', { baseName: params.baseTheme.name }),
    isBuiltin: false,
    baseThemeId: params.baseTheme.id,
    colorMode: params.colorMode ?? params.baseTheme.colorMode,
    layout: {
      ...params.baseTheme.layout,
      ...(params.layoutPatch ?? {}),
    },
    light: {
      ...params.baseTheme.light,
      ...(params.lightPatch ?? {}),
    },
    dark: {
      ...params.baseTheme.dark,
      ...(params.darkPatch ?? {}),
    },
  };
}
