export type AppThemeMode = 'light' | 'dark' | 'system';

/**
 * 文档主题色彩模式：
 * - follow-app: 跟随应用浅色/深色模式自动切换文档明暗变体
 * - light: 锁定浅色纸张视觉（例如深色应用外壳下保留米白纸笺阅读区）
 * - dark: 锁定深色阅读视觉
 */
export type DocumentThemeColorMode = 'follow-app' | 'light' | 'dark';

export interface DocumentThemePalette {
  readonly background: string;
  readonly textPrimary: string;
  readonly textSecondary: string;
  readonly textMuted: string;
  readonly headingColor: string;
  readonly accentColor: string;
  readonly quoteBackground: string;
  readonly quoteBorder: string;
  readonly quoteText: string;
  readonly codeBackground: string;
  readonly codeText: string;
  readonly codeBorder: string;
  readonly tableBorder: string;
  readonly tableHeaderBackground: string;
  readonly tableStripeBackground: string;
  readonly dividerColor: string;
  readonly videoIconColor?: string;
  readonly videoIconFoldColor?: string;
  readonly codeIconColor?: string;
  readonly codeIconFoldColor?: string;
}

export interface DocumentThemeTypographyAndLayout {
  readonly fontBody: string;
  readonly fontHeading: string;
  readonly fontMono: string;
  readonly baseFontSizePx: number;
  readonly bodyFontWeight: number;
  readonly headingFontWeight: number;
  readonly lineHeight: number;
  readonly paragraphSpacingEm: number;
  readonly headingMarginTopEm: number;
  readonly headingMarginBottomEm: number;
  readonly contentMaxWidthPx: number;
  readonly pagePaddingXRem: number;
  readonly pagePaddingYRem: number;
  readonly listItemSpacingEm: number;
  readonly codeBlockRadiusPx: number;
  readonly quoteStyle: 'bar' | 'card' | 'minimal';
  readonly listMarkerStyle: 'disc' | 'dash' | 'square';
}

export interface DocumentThemeDefinition {
  readonly schemaVersion: 1;
  readonly id: string;
  readonly name: string;
  readonly description: string;
  readonly isBuiltin: boolean;
  readonly baseThemeId?: string;
  readonly colorMode: DocumentThemeColorMode;
  readonly layout: DocumentThemeTypographyAndLayout;
  readonly light: DocumentThemePalette;
  readonly dark: DocumentThemePalette;
}

export interface ResolvedDocumentTheme {
  readonly theme: DocumentThemeDefinition;
  readonly source: 'document' | 'workspace' | 'global';
  readonly effectiveColorScheme: 'light' | 'dark';
  readonly activePalette: DocumentThemePalette;
}
