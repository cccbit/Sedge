export type UiFontPresetId = 'system' | 'pingfang' | 'noto-sans' | 'serif' | 'mono';
export type DocFontPresetId = 'theme' | 'sans' | 'serif' | 'pingfang';
export type CodeFontPresetId = 'theme' | 'jetbrains' | 'cascadia' | 'sfmono';
export type EmojiStyleId = 'fluent' | 'system';
export type UiAccentColorId = 'black' | 'blue' | 'purple' | 'green' | 'orange' | 'rose';
export type DocFontSizePresetId = 'small' | 'standard' | 'large' | 'xlarge' | 'custom';
export type DocLineHeightPresetId = 'compact' | 'standard' | 'relaxed' | 'custom';
export type DocParagraphSpacingPresetId = 'compact' | 'standard' | 'relaxed' | 'custom';
export type DocPageWidthId = 'standard' | 'wide' | 'full';
export type DocTitleStyleId = 'standard' | 'small' | 'hidden';
export type DocOutlinePositionId = 'left' | 'right' | 'off';
export type BoardToolbarPositionId = 'left' | 'bottom';
export type StartupOpenModeId = 'last-doc' | 'folder' | 'new-doc';
export type CloseBehaviorId = 'tray' | 'quit';

export interface UiTypographySettings {
  readonly fontPreset: UiFontPresetId;
  readonly fontFamilyCustom?: string;
  readonly fontSize: number;
  readonly windowTransparency?: boolean;
  readonly showTreeIndentGuides?: boolean;
  readonly accentColor?: UiAccentColorId;
  readonly emojiStyle?: EmojiStyleId;
  readonly docFontPreset?: DocFontPresetId;
  readonly docFontFamilyCustom?: string;
  readonly codeFontPreset?: CodeFontPresetId;
  readonly codeFontFamilyCustom?: string;
  readonly docFontSizePreset?: DocFontSizePresetId;
  readonly docFontSizeCustom?: number;
  readonly docLineHeightPreset?: DocLineHeightPresetId;
  readonly docLineHeightCustom?: number;
  readonly docParagraphSpacingPreset?: DocParagraphSpacingPresetId;
  readonly docParagraphSpacingCustom?: number;
  readonly docPageWidth?: DocPageWidthId;
  readonly docTitleStyle?: DocTitleStyleId;
  readonly showDocInfo?: boolean;
  readonly docInfoShowCreated?: boolean;
  readonly docInfoShowUpdated?: boolean;
  readonly showDocProperties?: boolean;
  readonly showDatabaseHeader?: boolean;
  readonly docOutlinePosition?: DocOutlinePositionId;
  readonly boardToolbarPosition?: BoardToolbarPositionId;
  readonly startupOpenMode?: StartupOpenModeId;
  readonly closeBehavior?: CloseBehaviorId;
  readonly autoLaunch?: boolean;
  readonly startMinimizedToTray?: boolean;
  readonly docHistoryAutoSave?: boolean;
  readonly docHistoryMaxCount?: number;
  readonly docHistoryIntervalMinutes?: number;
  readonly codeBlockWordWrap?: boolean;
  readonly codeBlockIndent?: '4spaces' | '2spaces' | 'tab';
  readonly tableStripedRows?: boolean;
  readonly tableStickyHeader?: boolean;
  readonly enableIdeographicCommaSlash?: boolean;
  readonly typewriterMode?: boolean;
  readonly focusParagraphMode?: boolean;
  readonly smoothCaret?: boolean;
  readonly printTableAllowSplit?: boolean;
  readonly printTableRepeatHeader?: boolean;
  readonly printCodeBlockAllowSplit?: boolean;
}

const UI_TYPOGRAPHY_STORAGE_KEY = 'sedge_ui_typography_v2';

export const UI_FONT_PRESETS: Array<{
  id: UiFontPresetId;
  labelKey: string;
  descKey: string;
  stack: string;
}> = [
  {
    id: 'system',
    labelKey: 'settings:appearance.fonts.uiPresets.system.label',
    descKey: 'settings:appearance.fonts.uiPresets.system.desc',
    stack:
      'system-ui, -apple-system, BlinkMacSystemFont, "Segoe UI", "Microsoft YaHei UI", "PingFang SC", sans-serif',
  },
  {
    id: 'pingfang',
    labelKey: 'settings:appearance.fonts.uiPresets.pingfang.label',
    descKey: 'settings:appearance.fonts.uiPresets.pingfang.desc',
    stack: '"PingFang SC", "Microsoft YaHei UI", "Microsoft YaHei", sans-serif',
  },
  {
    id: 'noto-sans',
    labelKey: 'settings:appearance.fonts.uiPresets.notoSans.label',
    descKey: 'settings:appearance.fonts.uiPresets.notoSans.desc',
    stack: '"Noto Sans SC", "HarmonyOS Sans SC", "Source Han Sans SC", sans-serif',
  },
  {
    id: 'serif',
    labelKey: 'settings:appearance.fonts.uiPresets.serif.label',
    descKey: 'settings:appearance.fonts.uiPresets.serif.desc',
    stack: '"Source Han Serif SC", "Noto Serif SC", "Songti SC", Georgia, serif',
  },
  {
    id: 'mono',
    labelKey: 'settings:appearance.fonts.uiPresets.mono.label',
    descKey: 'settings:appearance.fonts.uiPresets.mono.desc',
    stack: '"JetBrains Mono", "Cascadia Code", "SF Mono", Consolas, monospace',
  },
];

export const DOC_FONT_PRESETS: Array<{ id: DocFontPresetId; labelKey: string; stack: string }> = [
  { id: 'theme', labelKey: 'settings:appearance.fonts.docPresets.theme', stack: '' },
  {
    id: 'sans',
    labelKey: 'settings:appearance.fonts.docPresets.sans',
    stack: '"Inter", "PingFang SC", "Microsoft YaHei UI", "Noto Sans SC", sans-serif',
  },
  {
    id: 'serif',
    labelKey: 'settings:appearance.fonts.docPresets.serif',
    stack: '"Source Han Serif SC", "Noto Serif SC", "Songti SC", Georgia, serif',
  },
  {
    id: 'pingfang',
    labelKey: 'settings:appearance.fonts.docPresets.pingfang',
    stack: '"PingFang SC", "Microsoft YaHei UI", sans-serif',
  },
];

export const CODE_FONT_PRESETS: Array<{ id: CodeFontPresetId; labelKey: string; stack: string }> = [
  { id: 'theme', labelKey: 'settings:appearance.fonts.codePresets.theme', stack: '' },
  {
    id: 'jetbrains',
    labelKey: 'settings:appearance.fonts.codePresets.jetbrains',
    stack: '"JetBrains Mono", "Cascadia Code", Consolas, monospace',
  },
  {
    id: 'cascadia',
    labelKey: 'settings:appearance.fonts.codePresets.cascadia',
    stack: '"Cascadia Code", Consolas, monospace',
  },
  {
    id: 'sfmono',
    labelKey: 'settings:appearance.fonts.codePresets.sfmono',
    stack: '"SF Mono", Menlo, Consolas, monospace',
  },
];

export const UI_SIZE_OPTIONS: Array<{ labelKey: string; value: number }> = [
  { labelKey: 'settings:appearance.uiSize.small', value: 15 },
  { labelKey: 'settings:appearance.uiSize.standard', value: 16 },
  { labelKey: 'settings:appearance.uiSize.large', value: 18 },
];

export const UI_ACCENT_COLOR_PRESETS: Array<{
  id: UiAccentColorId;
  labelKey: string;
  swatchLight: string;
  swatchDark: string;
}> = [
  { id: 'black', labelKey: 'settings:appearance.accentColors.black', swatchLight: '#181a1f', swatchDark: '#eceef2' },
  { id: 'blue', labelKey: 'settings:appearance.accentColors.blue', swatchLight: '#3b66f5', swatchDark: '#6d93ff' },
  { id: 'purple', labelKey: 'settings:appearance.accentColors.purple', swatchLight: '#7c52c9', swatchDark: '#b18ef0' },
  { id: 'green', labelKey: 'settings:appearance.accentColors.green', swatchLight: '#258a66', swatchDark: '#52bd95' },
  { id: 'orange', labelKey: 'settings:appearance.accentColors.orange', swatchLight: '#c47d20', swatchDark: '#e2a44c' },
  { id: 'rose', labelKey: 'settings:appearance.accentColors.rose', swatchLight: '#d1476b', swatchDark: '#f07a98' },
];

const DEFAULT_UI_TYPOGRAPHY_SETTINGS: UiTypographySettings = {
  fontPreset: 'system',
  fontSize: 16,
  windowTransparency: true,
  showTreeIndentGuides: false,
  accentColor: 'black',
  emojiStyle: 'fluent',
  docFontPreset: 'theme',
  codeFontPreset: 'theme',
  docFontSizePreset: 'standard',
  docFontSizeCustom: 16,
  docLineHeightPreset: 'standard',
  docLineHeightCustom: 1.75,
  docParagraphSpacingPreset: 'standard',
  docParagraphSpacingCustom: 6,
  docPageWidth: 'standard',
  docTitleStyle: 'standard',
  showDocInfo: true,
  docInfoShowCreated: false,
  docInfoShowUpdated: true,
  showDocProperties: false,
  showDatabaseHeader: false,
  docOutlinePosition: 'left',
  boardToolbarPosition: 'left',
  startupOpenMode: 'last-doc',
  closeBehavior: 'tray',
  autoLaunch: false,
  startMinimizedToTray: false,
  docHistoryAutoSave: true,
  docHistoryMaxCount: 20,
  docHistoryIntervalMinutes: 3,
  codeBlockWordWrap: false,
  codeBlockIndent: '4spaces',
  tableStripedRows: false,
  tableStickyHeader: true,
  enableIdeographicCommaSlash: true,
  typewriterMode: false,
  focusParagraphMode: false,
  smoothCaret: false,
  printTableAllowSplit: true,
  printTableRepeatHeader: true,
  printCodeBlockAllowSplit: true,
};

export function loadUiTypographySettings(): UiTypographySettings {
  try {
    const raw = window.localStorage.getItem(UI_TYPOGRAPHY_STORAGE_KEY);
    if (!raw) {
      return { ...DEFAULT_UI_TYPOGRAPHY_SETTINGS };
    }
    const parsed = JSON.parse(raw) as Partial<UiTypographySettings>;
    const validPreset = UI_FONT_PRESETS.some((p) => p.id === parsed.fontPreset)
      ? (parsed.fontPreset as UiFontPresetId)
      : 'system';
    const fontSize =
      typeof parsed.fontSize === 'number' && parsed.fontSize >= 14 && parsed.fontSize <= 20
        ? parsed.fontSize
        : 16;
    const accentColor: UiAccentColorId =
      parsed.accentColor && UI_ACCENT_COLOR_PRESETS.some((p) => p.id === parsed.accentColor)
        ? (parsed.accentColor as UiAccentColorId)
        : 'black';
    const emojiStyle: EmojiStyleId = parsed.emojiStyle === 'system' ? 'system' : 'fluent';
    const docFontPreset = DOC_FONT_PRESETS.some((p) => p.id === parsed.docFontPreset)
      ? (parsed.docFontPreset as DocFontPresetId)
      : 'theme';
    const codeFontPreset = CODE_FONT_PRESETS.some((p) => p.id === parsed.codeFontPreset)
      ? (parsed.codeFontPreset as CodeFontPresetId)
      : 'theme';
    const docFontSizePreset: DocFontSizePresetId =
      parsed.docFontSizePreset && ['small', 'standard', 'large', 'xlarge', 'custom'].includes(parsed.docFontSizePreset)
        ? parsed.docFontSizePreset
        : 'standard';
    const docFontSizeCustom =
      typeof parsed.docFontSizeCustom === 'number' && parsed.docFontSizeCustom >= 12 && parsed.docFontSizeCustom <= 28
        ? parsed.docFontSizeCustom
        : 16;
    const docLineHeightPreset: DocLineHeightPresetId =
      parsed.docLineHeightPreset && ['compact', 'standard', 'relaxed', 'custom'].includes(parsed.docLineHeightPreset)
        ? parsed.docLineHeightPreset
        : 'standard';
    const docLineHeightCustom =
      typeof parsed.docLineHeightCustom === 'number' && parsed.docLineHeightCustom >= 1.1 && parsed.docLineHeightCustom <= 2.8
        ? parsed.docLineHeightCustom
        : 1.75;
    const docParagraphSpacingPreset: DocParagraphSpacingPresetId =
      parsed.docParagraphSpacingPreset && ['compact', 'standard', 'relaxed', 'custom'].includes(parsed.docParagraphSpacingPreset)
        ? parsed.docParagraphSpacingPreset
        : 'standard';
    const docParagraphSpacingCustom =
      typeof parsed.docParagraphSpacingCustom === 'number' && parsed.docParagraphSpacingCustom >= 0 && parsed.docParagraphSpacingCustom <= 40
        ? parsed.docParagraphSpacingCustom
        : 6;
    const docPageWidth: DocPageWidthId =
      parsed.docPageWidth && ['standard', 'wide', 'full'].includes(parsed.docPageWidth)
        ? parsed.docPageWidth
        : 'standard';
    const docTitleStyle: DocTitleStyleId =
      parsed.docTitleStyle && ['standard', 'small', 'hidden'].includes(parsed.docTitleStyle)
        ? parsed.docTitleStyle
        : 'standard';
    const docOutlinePosition: DocOutlinePositionId =
      parsed.docOutlinePosition && ['left', 'right', 'off'].includes(parsed.docOutlinePosition)
        ? parsed.docOutlinePosition
        : 'left';
    const boardToolbarPosition: BoardToolbarPositionId =
      parsed.boardToolbarPosition === 'bottom' ? 'bottom' : 'left';
    const startupOpenMode: StartupOpenModeId =
      parsed.startupOpenMode && ['last-doc', 'folder', 'new-doc'].includes(parsed.startupOpenMode)
        ? parsed.startupOpenMode
        : 'last-doc';
    const closeBehavior: CloseBehaviorId =
      parsed.closeBehavior === 'quit' ? 'quit' : 'tray';
    return {
      fontPreset: validPreset,
      fontFamilyCustom: typeof parsed.fontFamilyCustom === 'string' ? parsed.fontFamilyCustom.trim() : '',
      fontSize,
      windowTransparency: parsed.windowTransparency !== false,
      showTreeIndentGuides: parsed.showTreeIndentGuides === true,
      accentColor,
      emojiStyle,
      docFontPreset,
      docFontFamilyCustom: typeof parsed.docFontFamilyCustom === 'string' ? parsed.docFontFamilyCustom.trim() : '',
      codeFontPreset,
      codeFontFamilyCustom: typeof parsed.codeFontFamilyCustom === 'string' ? parsed.codeFontFamilyCustom.trim() : '',
      docFontSizePreset,
      docFontSizeCustom,
      docLineHeightPreset,
      docLineHeightCustom,
      docParagraphSpacingPreset,
      docParagraphSpacingCustom,
      docPageWidth,
      docTitleStyle,
      showDocInfo:
        parsed.docInfoShowCreated === true || parsed.docInfoShowUpdated !== false,
      docInfoShowCreated: parsed.docInfoShowCreated === true,
      docInfoShowUpdated: parsed.docInfoShowUpdated !== false,
      showDocProperties: parsed.showDocProperties === true,
      showDatabaseHeader: parsed.showDatabaseHeader === true,
      docOutlinePosition,
      boardToolbarPosition,
      startupOpenMode,
      closeBehavior,
      autoLaunch: parsed.autoLaunch === true,
      startMinimizedToTray: parsed.startMinimizedToTray === true,
      docHistoryAutoSave: parsed.docHistoryAutoSave !== false,
      docHistoryMaxCount:
        typeof parsed.docHistoryMaxCount === 'number' && Number.isFinite(parsed.docHistoryMaxCount)
          ? Math.max(1, Math.min(30, Math.floor(parsed.docHistoryMaxCount)))
          : 20,
      docHistoryIntervalMinutes:
        typeof parsed.docHistoryIntervalMinutes === 'number' &&
        Number.isFinite(parsed.docHistoryIntervalMinutes)
          ? Math.max(1, Math.min(60, Math.floor(parsed.docHistoryIntervalMinutes)))
          : 3,
      codeBlockWordWrap: parsed.codeBlockWordWrap === true,
      codeBlockIndent:
        parsed.codeBlockIndent === '2spaces' || parsed.codeBlockIndent === 'tab'
          ? parsed.codeBlockIndent
          : '4spaces',
      tableStripedRows: parsed.tableStripedRows === true,
      tableStickyHeader: parsed.tableStickyHeader !== false,
      enableIdeographicCommaSlash: parsed.enableIdeographicCommaSlash !== false,
      typewriterMode: parsed.typewriterMode === true,
      focusParagraphMode: parsed.focusParagraphMode === true,
      smoothCaret: parsed.smoothCaret === true,
      printTableAllowSplit: parsed.printTableAllowSplit !== false,
      printTableRepeatHeader: parsed.printTableRepeatHeader !== false,
      printCodeBlockAllowSplit: parsed.printCodeBlockAllowSplit !== false,
    };
  } catch {
    return { ...DEFAULT_UI_TYPOGRAPHY_SETTINGS };
  }
}

function formatCustomFontStack(fontFamily: string, fallback: string): string {
  const escaped = fontFamily.replace(/"/g, '\\"').trim();
  return `"${escaped}", ${fallback}`;
}

export function applyUiTypographySettings(settings: UiTypographySettings): void {
  const root = document.documentElement;
  const preset = UI_FONT_PRESETS.find((p) => p.id === settings.fontPreset) ?? UI_FONT_PRESETS[0]!;
  const uiCustom = settings.fontFamilyCustom?.trim();
  root.style.setProperty(
    '--font-ui',
    uiCustom ? formatCustomFontStack(uiCustom, preset.stack) : preset.stack,
  );
  root.style.setProperty('--font-size-ui', `${settings.fontSize}px`);

  const accentColor: UiAccentColorId =
    settings.accentColor && UI_ACCENT_COLOR_PRESETS.some((p) => p.id === settings.accentColor)
      ? settings.accentColor
      : 'black';
  if (accentColor === 'black') {
    delete root.dataset.accent;
  } else {
    root.dataset.accent = accentColor;
  }

  const emojiStyle: EmojiStyleId = settings.emojiStyle === 'system' ? 'system' : 'fluent';
  root.dataset.emojiStyle = emojiStyle;
  window.dispatchEvent(new CustomEvent('sedge:emoji-style-changed', { detail: emojiStyle }));

  if (settings.windowTransparency === false) {
    root.dataset.opaqueWindow = 'true';
  } else {
    delete root.dataset.opaqueWindow;
  }

  const showTreeIndentGuides = settings.showTreeIndentGuides === true;
  root.dataset.treeIndentGuides = showTreeIndentGuides ? 'true' : 'false';
  window.dispatchEvent(
    new CustomEvent('sedge:tree-indent-guides-changed', { detail: showTreeIndentGuides }),
  );

  if (settings.tableStripedRows === true) {
    root.dataset.tableStripedRows = 'true';
  } else {
    delete root.dataset.tableStripedRows;
  }

  root.dataset.tableStickyHeader = settings.tableStickyHeader !== false ? 'true' : 'false';

  const enableIdeographicCommaSlash = settings.enableIdeographicCommaSlash !== false;
  root.dataset.ideographicCommaSlash = enableIdeographicCommaSlash ? 'true' : 'false';
  window.dispatchEvent(
    new CustomEvent('sedge:ideographic-comma-slash-changed', {
      detail: enableIdeographicCommaSlash,
    }),
  );

  const typewriterMode = settings.typewriterMode === true;
  const focusParagraphMode = settings.focusParagraphMode === true;
  const smoothCaret = settings.smoothCaret === true;
  root.dataset.typewriterMode = typewriterMode ? 'true' : 'false';
  root.dataset.focusParagraphMode = focusParagraphMode ? 'true' : 'false';
  root.dataset.smoothCaret = smoothCaret ? 'true' : 'false';
  window.dispatchEvent(
    new CustomEvent('sedge:editor-focus-modes-changed', {
      detail: { typewriterMode, focusParagraphMode, smoothCaret },
    }),
  );

  const docCustom = settings.docFontFamilyCustom?.trim();
  const docPreset = DOC_FONT_PRESETS.find((p) => p.id === settings.docFontPreset);
  if (docCustom) {
    root.dataset.docFontOverride = 'true';
    root.style.setProperty(
      '--sedge-doc-font-override',
      formatCustomFontStack(docCustom, 'system-ui, "Microsoft YaHei UI", "PingFang SC", sans-serif'),
    );
  } else if (docPreset && docPreset.stack) {
    root.dataset.docFontOverride = 'true';
    root.style.setProperty('--sedge-doc-font-override', docPreset.stack);
  } else {
    delete root.dataset.docFontOverride;
    root.style.removeProperty('--sedge-doc-font-override');
  }

  const codeCustom = settings.codeFontFamilyCustom?.trim();
  const codePreset = CODE_FONT_PRESETS.find((p) => p.id === settings.codeFontPreset);
  if (codeCustom) {
    root.dataset.codeFontOverride = 'true';
    root.style.setProperty(
      '--sedge-code-font-override',
      formatCustomFontStack(codeCustom, '"JetBrains Mono", "Cascadia Code", Consolas, monospace'),
    );
  } else if (codePreset && codePreset.stack) {
    root.dataset.codeFontOverride = 'true';
    root.style.setProperty('--sedge-code-font-override', codePreset.stack);
  } else {
    delete root.dataset.codeFontOverride;
    root.style.removeProperty('--sedge-code-font-override');
  }

  // 正文字号
  const docFontSizePx =
    settings.docFontSizePreset === 'small'
      ? 14
      : settings.docFontSizePreset === 'large'
      ? 18
      : settings.docFontSizePreset === 'xlarge'
      ? 20
      : settings.docFontSizePreset === 'custom'
      ? Math.max(12, Math.min(28, settings.docFontSizeCustom ?? 16))
      : 16;
  root.dataset.docFontSize = String(docFontSizePx);
  root.style.setProperty('--sedge-doc-font-size', `${docFontSizePx}px`);

  // 行高
  const docLineHeightVal =
    settings.docLineHeightPreset === 'compact'
      ? 1.45
      : settings.docLineHeightPreset === 'relaxed'
      ? 2.05
      : settings.docLineHeightPreset === 'custom'
      ? Math.max(1.1, Math.min(2.8, settings.docLineHeightCustom ?? 1.75))
      : 1.75;
  root.dataset.docLineHeight = String(docLineHeightVal);
  root.style.setProperty('--sedge-doc-line-height', String(docLineHeightVal));

  // 段间距
  const docParaPx =
    settings.docParagraphSpacingPreset === 'compact'
      ? 2
      : settings.docParagraphSpacingPreset === 'relaxed'
      ? 12
      : settings.docParagraphSpacingPreset === 'custom'
      ? Math.max(0, Math.min(40, settings.docParagraphSpacingCustom ?? 6))
      : 6;
  root.dataset.docParagraphSpacing = String(docParaPx);
  root.style.setProperty('--sedge-doc-paragraph-spacing', `${docParaPx}px`);
  root.style.setProperty('--sedge-doc-list-spacing', `${Math.max(2, Math.round(docParaPx * 0.45))}px`);

  // 默认页宽
  const docPageWidth: DocPageWidthId = settings.docPageWidth ?? 'standard';
  root.dataset.docPageWidth = docPageWidth;
  root.style.setProperty(
    '--sedge-doc-max-width',
    docPageWidth === 'full' ? '100%' : docPageWidth === 'wide' ? '960px' : '760px'
  );

  // 标题样式 / 文档信息 / 文档属性 / 文档大纲
  const docTitleStyle: DocTitleStyleId = settings.docTitleStyle ?? 'standard';
  const docInfoShowCreated = settings.docInfoShowCreated === true;
  const docInfoShowUpdated = settings.docInfoShowUpdated !== false;
  const showDocInfo = docInfoShowCreated || docInfoShowUpdated;
  const showDocProperties = settings.showDocProperties === true;
  const showDatabaseHeader = settings.showDatabaseHeader === true;
  const docOutlinePosition: DocOutlinePositionId = settings.docOutlinePosition ?? 'left';
  const boardToolbarPosition: BoardToolbarPositionId = settings.boardToolbarPosition === 'bottom' ? 'bottom' : 'left';

  root.dataset.docTitleStyle = docTitleStyle;
  root.dataset.showDocInfo = showDocInfo ? 'true' : 'false';
  root.dataset.docInfoShowCreated = docInfoShowCreated ? 'true' : 'false';
  root.dataset.docInfoShowUpdated = docInfoShowUpdated ? 'true' : 'false';
  root.dataset.showDocProperties = showDocProperties ? 'true' : 'false';
  root.dataset.showDatabaseHeader = showDatabaseHeader ? 'true' : 'false';
  root.dataset.docOutlinePosition = docOutlinePosition;
  root.dataset.boardToolbarPosition = boardToolbarPosition;

  window.dispatchEvent(
    new CustomEvent('sedge:doc-appearance-changed', {
      detail: {
        docPageWidth,
        docTitleStyle,
        showDocInfo,
        docInfoShowCreated,
        docInfoShowUpdated,
        showDocProperties,
        showDatabaseHeader,
        docOutlinePosition,
        boardToolbarPosition,
      },
    })
  );

  try {
    window.localStorage.setItem(UI_TYPOGRAPHY_STORAGE_KEY, JSON.stringify(settings));
  } catch {
    // ignore storage errors
  }
}
