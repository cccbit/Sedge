import React, { memo, useCallback, useEffect, useMemo, useRef, useState, useTransition } from 'react';
import {
  ArrowLeft,
  Cloud,
  Info,
  Keyboard,
  Palette,
  Pencil,
  RefreshCw,
  RotateCcw,
  SlidersHorizontal,
  Trash2,
} from 'lucide-react';
import { toast } from 'sonner';
import { getAllDocumentThemes } from '@sedge/core';
import type { AppThemeMode, TrashItem } from '@sedge/shared-types';
import { ContentKindIcon, FolderNodeIcon, Select } from '@sedge/ui';
import {
  getAutoLaunchEnabled,
  isTauriRuntime,
  setAppBehaviorSettings,
  setAutoLaunchEnabled,
} from '../platform/tauri-adapter';
import { useWorkspaceStore } from '../store/workspace-store';
import { SyncBackupPanel } from './SyncBackupDialog';

export type UiFontPresetId = 'system' | 'pingfang' | 'noto-sans' | 'serif' | 'mono';
export type DocFontPresetId = 'theme' | 'sans' | 'serif' | 'pingfang';
export type CodeFontPresetId = 'theme' | 'jetbrains' | 'cascadia' | 'sfmono';
export type EmojiStyleId = 'fluent' | 'system';
export type DocFontSizePresetId = 'small' | 'standard' | 'large' | 'xlarge' | 'custom';
export type DocLineHeightPresetId = 'compact' | 'standard' | 'relaxed' | 'custom';
export type DocParagraphSpacingPresetId = 'compact' | 'standard' | 'relaxed' | 'custom';
export type DocPageWidthId = 'standard' | 'wide' | 'full';
export type DocTitleStyleId = 'standard' | 'small' | 'hidden';
export type DocOutlinePositionId = 'left' | 'right' | 'off';
export type StartupOpenModeId = 'last-doc' | 'folder' | 'new-doc';
export type CloseBehaviorId = 'tray' | 'quit';

export interface UiTypographySettings {
  readonly fontPreset: UiFontPresetId;
  readonly fontSize: number;
  readonly windowTransparency?: boolean;
  readonly emojiStyle?: EmojiStyleId;
  readonly docFontPreset?: DocFontPresetId;
  readonly codeFontPreset?: CodeFontPresetId;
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
  readonly docOutlinePosition?: DocOutlinePositionId;
  readonly startupOpenMode?: StartupOpenModeId;
  readonly closeBehavior?: CloseBehaviorId;
  readonly autoLaunch?: boolean;
  readonly startMinimizedToTray?: boolean;
}

const UI_TYPOGRAPHY_STORAGE_KEY = 'sedge_ui_typography_v2';

export const UI_FONT_PRESETS: Array<{
  id: UiFontPresetId;
  label: string;
  desc: string;
  stack: string;
}> = [
  {
    id: 'system',
    label: '跟随系统字体',
    desc: '清晰现代无衬线',
    stack:
      '"Inter", -apple-system, BlinkMacSystemFont, "PingFang SC", "HarmonyOS Sans SC", "Microsoft YaHei UI", "Noto Sans SC", sans-serif',
  },
  {
    id: 'pingfang',
    label: '苹方 / 微软雅黑',
    desc: '经典中文桌面观感',
    stack: '"PingFang SC", "Microsoft YaHei UI", "Microsoft YaHei", sans-serif',
  },
  {
    id: 'noto-sans',
    label: '思源黑体 / 鸿蒙黑体',
    desc: '柔和易读无衬线',
    stack: '"Noto Sans SC", "HarmonyOS Sans SC", "Source Han Sans SC", sans-serif',
  },
  {
    id: 'serif',
    label: '优雅衬线',
    desc: '偏纸感阅读气质',
    stack: '"Source Han Serif SC", "Noto Serif SC", "Songti SC", Georgia, serif',
  },
  {
    id: 'mono',
    label: '等宽极客',
    desc: '工整技术风格',
    stack: '"JetBrains Mono", "Cascadia Code", "SF Mono", Consolas, monospace',
  },
];

const DOC_FONT_PRESETS: Array<{ id: DocFontPresetId; label: string; stack: string }> = [
  { id: 'theme', label: '跟随主题', stack: '' },
  {
    id: 'sans',
    label: '清晰无衬线',
    stack: '"Inter", "PingFang SC", "Microsoft YaHei UI", "Noto Sans SC", sans-serif',
  },
  {
    id: 'serif',
    label: '人文衬线',
    stack: '"Source Han Serif SC", "Noto Serif SC", "Songti SC", Georgia, serif',
  },
  {
    id: 'pingfang',
    label: '苹方 / 微软雅黑',
    stack: '"PingFang SC", "Microsoft YaHei UI", sans-serif',
  },
];

const CODE_FONT_PRESETS: Array<{ id: CodeFontPresetId; label: string; stack: string }> = [
  { id: 'theme', label: '跟随主题', stack: '' },
  {
    id: 'jetbrains',
    label: 'JetBrains Mono',
    stack: '"JetBrains Mono", "Cascadia Code", Consolas, monospace',
  },
  {
    id: 'cascadia',
    label: 'Cascadia Code',
    stack: '"Cascadia Code", Consolas, monospace',
  },
  {
    id: 'sfmono',
    label: 'SF Mono / Consolas',
    stack: '"SF Mono", Menlo, Consolas, monospace',
  },
];

const UI_SIZE_OPTIONS: Array<{ label: string; value: number }> = [
  { label: '小', value: 15 },
  { label: '标准', value: 16 },
  { label: '大', value: 18 },
];

const DEFAULT_UI_TYPOGRAPHY_SETTINGS: UiTypographySettings = {
  fontPreset: 'system',
  fontSize: 16,
  windowTransparency: true,
  emojiStyle: 'fluent',
  docFontPreset: 'theme',
  codeFontPreset: 'theme',
  docFontSizePreset: 'standard',
  docFontSizeCustom: 16,
  docLineHeightPreset: 'standard',
  docLineHeightCustom: 1.45,
  docParagraphSpacingPreset: 'standard',
  docParagraphSpacingCustom: 6,
  docPageWidth: 'standard',
  docTitleStyle: 'standard',
  showDocInfo: false,
  docInfoShowCreated: true,
  docInfoShowUpdated: true,
  showDocProperties: false,
  docOutlinePosition: 'left',
  startupOpenMode: 'last-doc',
  closeBehavior: 'tray',
  autoLaunch: false,
  startMinimizedToTray: false,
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
        : 1.45;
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
    const startupOpenMode: StartupOpenModeId =
      parsed.startupOpenMode && ['last-doc', 'folder', 'new-doc'].includes(parsed.startupOpenMode)
        ? parsed.startupOpenMode
        : 'last-doc';
    const closeBehavior: CloseBehaviorId =
      parsed.closeBehavior === 'quit' ? 'quit' : 'tray';
    return {
      fontPreset: validPreset,
      fontSize,
      windowTransparency: parsed.windowTransparency !== false,
      emojiStyle,
      docFontPreset,
      codeFontPreset,
      docFontSizePreset,
      docFontSizeCustom,
      docLineHeightPreset,
      docLineHeightCustom,
      docParagraphSpacingPreset,
      docParagraphSpacingCustom,
      docPageWidth,
      docTitleStyle,
      showDocInfo: parsed.showDocInfo === true,
      docInfoShowCreated: parsed.docInfoShowCreated !== false,
      docInfoShowUpdated: parsed.docInfoShowUpdated !== false,
      showDocProperties: parsed.showDocProperties === true,
      docOutlinePosition,
      startupOpenMode,
      closeBehavior,
      autoLaunch: parsed.autoLaunch === true,
      startMinimizedToTray: parsed.startMinimizedToTray === true,
    };
  } catch {
    return { ...DEFAULT_UI_TYPOGRAPHY_SETTINGS };
  }
}

export function applyUiTypographySettings(settings: UiTypographySettings): void {
  const root = document.documentElement;
  const preset = UI_FONT_PRESETS.find((p) => p.id === settings.fontPreset) ?? UI_FONT_PRESETS[0]!;
  root.style.setProperty('--font-ui', preset.stack);
  root.style.setProperty('--font-size-ui', `${settings.fontSize}px`);

  const emojiStyle: EmojiStyleId = settings.emojiStyle === 'system' ? 'system' : 'fluent';
  root.dataset.emojiStyle = emojiStyle;
  window.dispatchEvent(new CustomEvent('sedge:emoji-style-changed', { detail: emojiStyle }));

  if (settings.windowTransparency === false) {
    root.dataset.opaqueWindow = 'true';
  } else {
    delete root.dataset.opaqueWindow;
  }

  const docPreset = DOC_FONT_PRESETS.find((p) => p.id === settings.docFontPreset);
  if (docPreset && docPreset.stack) {
    root.dataset.docFontOverride = 'true';
    root.style.setProperty('--sedge-doc-font-override', docPreset.stack);
  } else {
    delete root.dataset.docFontOverride;
    root.style.removeProperty('--sedge-doc-font-override');
  }

  const codePreset = CODE_FONT_PRESETS.find((p) => p.id === settings.codeFontPreset);
  if (codePreset && codePreset.stack) {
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
      ? 1.25
      : settings.docLineHeightPreset === 'relaxed'
      ? 1.75
      : settings.docLineHeightPreset === 'custom'
      ? Math.max(1.1, Math.min(2.8, settings.docLineHeightCustom ?? 1.45))
      : 1.45;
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
  const showDocInfo = settings.showDocInfo === true;
  const docInfoShowCreated = settings.docInfoShowCreated !== false;
  const docInfoShowUpdated = settings.docInfoShowUpdated !== false;
  const showDocProperties = settings.showDocProperties === true;
  const docOutlinePosition: DocOutlinePositionId = settings.docOutlinePosition ?? 'left';

  root.dataset.docTitleStyle = docTitleStyle;
  root.dataset.showDocInfo = showDocInfo ? 'true' : 'false';
  root.dataset.docInfoShowCreated = docInfoShowCreated ? 'true' : 'false';
  root.dataset.docInfoShowUpdated = docInfoShowUpdated ? 'true' : 'false';
  root.dataset.showDocProperties = showDocProperties ? 'true' : 'false';
  root.dataset.docOutlinePosition = docOutlinePosition;

  window.dispatchEvent(
    new CustomEvent('sedge:doc-appearance-changed', {
      detail: {
        docPageWidth,
        docTitleStyle,
        showDocInfo,
        docInfoShowCreated,
        docInfoShowUpdated,
        showDocProperties,
        docOutlinePosition,
      },
    })
  );

  try {
    window.localStorage.setItem(UI_TYPOGRAPHY_STORAGE_KEY, JSON.stringify(settings));
  } catch {
    // ignore storage errors
  }
}

type SettingsSectionId =
  | 'general'
  | 'appearance'
  | 'editor'
  | 'sync'
  | 'shortcuts'
  | 'trash'
  | 'about';

const SETTINGS_NAV: Array<{
  id: SettingsSectionId;
  label: string;
  icon: React.ComponentType<{ className?: string }>;
}> = [
  { id: 'general', label: '通用', icon: SlidersHorizontal },
  { id: 'appearance', label: '外观', icon: Palette },
  { id: 'editor', label: '编辑', icon: Pencil },
  { id: 'sync', label: '同步', icon: Cloud },
  { id: 'shortcuts', label: '快捷键', icon: Keyboard },
  { id: 'trash', label: '回收站', icon: Trash2 },
  { id: 'about', label: '关于', icon: Info },
];

const THEME_SEGMENT_OPTIONS: Array<{ value: AppThemeMode; label: string }> = [
  { value: 'system', label: '跟随系统' },
  { value: 'light', label: '浅色' },
  { value: 'dark', label: '深色' },
];

const SHORTCUT_GROUPS: Array<{
  title: string;
  items: Array<{ label: string; desc: string; keys: string[] }>;
}> = [
  {
    title: '通用与导航',
    items: [
      { label: '全局搜索 / 命令面板', desc: '快速检索标题、全文与跳转文档', keys: ['Ctrl', 'K'] },
      { label: '关闭当前弹窗 / 退出设置', desc: '返回工作空间编辑视图', keys: ['Esc'] },
    ],
  },
  {
    title: '编辑与排版',
    items: [
      { label: '加粗文本', desc: '切换选中文字加粗样式', keys: ['Ctrl', 'B'] },
      { label: '斜体文本', desc: '切换选中文字斜体样式', keys: ['Ctrl', 'I'] },
      { label: '行内代码', desc: '将选中文本转为等宽代码片段', keys: ['Ctrl', 'E'] },
      { label: '撤销 / 重做', desc: '按操作步骤回退或重做编辑内容', keys: ['Ctrl', 'Z'] },
      { label: '斜杠快捷插入', desc: '在文档中插入标题、列表、表格等块', keys: ['/'] },
      { label: '插入双向链接', desc: '联想并关联工作空间内的任意文档', keys: ['[['] },
    ],
  },
];

/* ———— 统一卡片式设置原语 ———— */

function SettingsCard({ children }: { children: React.ReactNode }) {
  return (
    <div className="divide-y divide-[var(--border-subtle)] rounded-2xl border border-[var(--border-subtle)] bg-[var(--bg-surface)]">
      {children}
    </div>
  );
}

function SettingsRow({
  title,
  description,
  children,
}: {
  title: React.ReactNode;
  description?: React.ReactNode;
  children: React.ReactNode;
}) {
  return (
    <div className="flex items-center justify-between gap-6 px-5 py-4">
      <div className="min-w-0 flex-1">
        <div className="text-sm font-medium text-[var(--fg-primary)]">{title}</div>
        {description && (
          <div className="mt-1 text-[0.8125rem] leading-relaxed text-[var(--fg-muted)]">
            {description}
          </div>
        )}
      </div>
      <div className="shrink-0">{children}</div>
    </div>
  );
}

function SegmentedControl<T extends string | number>({
  value,
  options,
  onChange,
}: {
  value: T;
  options: Array<{ value: T; label: string }>;
  onChange: (next: T) => void;
}) {
  return (
    <div className="inline-flex items-center rounded-lg bg-[var(--bg-muted)]/80 p-0.5 text-[0.8125rem]">
      {options.map((opt) => {
        const active = opt.value === value;
        return (
          <button
            key={String(opt.value)}
            type="button"
            onClick={() => onChange(opt.value)}
            className={`rounded-md px-3 py-1 transition-all cursor-pointer ${
              active
                ? 'bg-[var(--bg-elevated)] font-medium text-[var(--fg-primary)] shadow-[0_1px_2px_rgba(0,0,0,0.08)]'
                : 'text-[var(--fg-secondary)] hover:text-[var(--fg-primary)]'
            }`}
          >
            {opt.label}
          </button>
        );
      })}
    </div>
  );
}

function SettingsSelect<T extends string>({
  value,
  options,
  onChange,
}: {
  value: T;
  options: Array<{ value: T; label: string }>;
  onChange: (next: T) => void;
}) {
  return <Select value={value} options={options} onChange={onChange} align="right" />;
}

function SettingsSwitch({
  checked,
  onChange,
  ariaLabel,
}: {
  checked: boolean;
  onChange: (next: boolean) => void;
  ariaLabel: string;
}) {
  return (
    <button
      type="button"
      role="switch"
      aria-checked={checked}
      aria-label={ariaLabel}
      onClick={() => onChange(!checked)}
      className={`relative inline-flex h-[22px] w-[38px] shrink-0 items-center rounded-full transition-colors cursor-pointer ${
        checked ? 'bg-[var(--accent)]' : 'bg-black/15 dark:bg-white/20'
      }`}
    >
      <span
        className={`inline-block h-[18px] w-[18px] rounded-full bg-white shadow-xs transition-transform ${
          checked ? 'translate-x-[18px]' : 'translate-x-[2px]'
        }`}
      />
    </button>
  );
}

function SettingsActionButton({
  onClick,
  children,
  danger = false,
  disabled = false,
}: {
  onClick: () => void;
  children: React.ReactNode;
  danger?: boolean;
  disabled?: boolean;
}) {
  return (
    <button
      type="button"
      disabled={disabled}
      onClick={onClick}
      className={`inline-flex h-8 items-center gap-1.5 rounded-lg border px-3 text-[0.78125rem] font-medium transition-colors ${
        disabled
          ? 'cursor-not-allowed opacity-50'
          : 'cursor-pointer'
      } ${
        danger
          ? 'border-[var(--danger)]/30 bg-[var(--bg-surface)] text-[var(--danger)] hover:bg-[var(--danger-soft)]'
          : 'border-[var(--border-default)] bg-[var(--bg-surface)] text-[var(--fg-primary)] hover:bg-[var(--bg-hover)]'
      }`}
    >
      {children}
    </button>
  );
}

const TRASH_DATE_FORMATTER = new Intl.DateTimeFormat(undefined, {
  year: 'numeric',
  month: '2-digit',
  day: '2-digit',
});
const TRASH_INITIAL_BATCH = 30;
const TRASH_LOAD_STEP = 40;

interface FormattedTrashItem {
  readonly item: TrashItem;
  readonly description: string;
}

const TrashItemRow = memo(function TrashItemRow({
  entry,
  onRestore,
  onPermanentDelete,
}: {
  entry: FormattedTrashItem;
  onRestore: (trashId: string) => void;
  onPermanentDelete: (trashId: string) => void;
}) {
  const { item, description } = entry;
  return (
    <SettingsRow
      title={
        <span className="inline-flex items-center gap-2">
          {item.nodeType === 'folder' ? (
            <FolderNodeIcon expanded={false} />
          ) : item.contentKind ? (
            <ContentKindIcon kind={item.contentKind} />
          ) : null}
          <span className="truncate">{item.fileName}</span>
        </span>
      }
      description={description}
    >
      <div className="flex items-center gap-2">
        <SettingsActionButton onClick={() => onRestore(item.trashId)}>
          <RotateCcw className="h-3.5 w-3.5 text-[var(--fg-muted)]" />
          还原
        </SettingsActionButton>
        <SettingsActionButton danger onClick={() => onPermanentDelete(item.trashId)}>
          彻底删除
        </SettingsActionButton>
      </div>
    </SettingsRow>
  );
});

export interface SettingsPageProps {
  readonly open: boolean;
  readonly onClose: () => void;
  readonly onOpenAssets: () => void;
  readonly onOpenSyncBackup?: () => void;
  readonly onOpenTrash?: () => void;
  readonly onRebuildIndex: () => void;
  readonly onPreferredLinkFormatChanged?: (format: 'relative-markdown' | 'wikilink') => void;
  readonly onDocumentThemeChanged?: (themeName: string) => void;
}

export function SettingsPage({
  open,
  onClose,
  onOpenAssets,
  onRebuildIndex,
  onPreferredLinkFormatChanged,
  onDocumentThemeChanged,
}: SettingsPageProps) {
  const [activeSection, setActiveSection] = useState<SettingsSectionId>('appearance');
  const [selectedSection, setSelectedSection] = useState<SettingsSectionId>('appearance');
  const [, startSectionTransition] = useTransition();
  const [uiTypo, setUiTypo] = useState<UiTypographySettings>(() => loadUiTypographySettings());

  const appThemeMode = useWorkspaceStore((s) => s.appThemeMode);
  const setAppThemeMode = useWorkspaceStore((s) => s.setAppThemeMode);
  const resolvedAppColorScheme = useWorkspaceStore((s) => s.resolvedAppColorScheme);
  const rootPath = useWorkspaceStore((s) => s.rootPath);
  const config = useWorkspaceStore((s) => s.config);
  const customThemes = useWorkspaceStore((s) => s.customThemes);
  const globalDefaultDocumentThemeId = useWorkspaceStore((s) => s.globalDefaultDocumentThemeId);
  const setWorkspaceDefaultDocumentTheme = useWorkspaceStore(
    (s) => s.setWorkspaceDefaultDocumentTheme
  );
  const indexStatus = useWorkspaceStore((s) => s.indexStatus);
  const assets = useWorkspaceStore((s) => s.assets);
  const trashItems = useWorkspaceStore((s) => s.trashItems);
  const refreshTrash = useWorkspaceStore((s) => s.refreshTrash);
  const trashAutoCleanupDays = useWorkspaceStore((s) => s.trashAutoCleanupDays);
  const restoreTrashItem = useWorkspaceStore((s) => s.restoreTrashItem);
  const permanentlyDeleteTrashItem = useWorkspaceStore((s) => s.permanentlyDeleteTrashItem);
  const emptyTrash = useWorkspaceStore((s) => s.emptyTrash);
  const setTrashAutoCleanupDays = useWorkspaceStore((s) => s.setTrashAutoCleanupDays);
  const [confirmingEmptyTrash, setConfirmingEmptyTrash] = useState(false);
  const [emptyingTrash, setEmptyingTrash] = useState(false);
  const [visibleTrashCount, setVisibleTrashCount] = useState(TRASH_INITIAL_BATCH);
  const trashSentinelRef = useRef<HTMLDivElement | null>(null);
  const lastSilentTrashScanRef = useRef<number>(0);
  const TRASH_CLEANUP_PRESETS = [0, 7, 15, 30, 60, 90];
  const isCustomCleanupDays =
    trashAutoCleanupDays > 0 && !TRASH_CLEANUP_PRESETS.includes(trashAutoCleanupDays);
  const [customCleanupMode, setCustomCleanupMode] = useState(isCustomCleanupDays);
  const [customCleanupDraft, setCustomCleanupDraft] = useState(
    trashAutoCleanupDays > 0 ? String(trashAutoCleanupDays) : '30'
  );

  const handleSelectSection = useCallback((sectionId: SettingsSectionId) => {
    setSelectedSection(sectionId);
    if (sectionId === 'trash') {
      setVisibleTrashCount(TRASH_INITIAL_BATCH);
    }
    startSectionTransition(() => {
      setActiveSection(sectionId);
    });
  }, []);

  // 打开设置页时在空闲期后台静默扫描回收站，避免切换回收站 Tab 时同步阻塞卡顿
  useEffect(() => {
    if (!open || !rootPath) return;
    const now = Date.now();
    if (now - lastSilentTrashScanRef.current < 15_000) return;
    let cancelled = false;
    const runSilentScan = () => {
      if (cancelled) return;
      lastSilentTrashScanRef.current = Date.now();
      void refreshTrash().catch(() => {
        // 静默扫描失败不打断用户当前设置操作
      });
    };
    const win = window as Window & {
      requestIdleCallback?: (cb: () => void, opts?: { timeout: number }) => number;
      cancelIdleCallback?: (id: number) => void;
    };
    if (typeof win.requestIdleCallback === 'function') {
      const idleId = win.requestIdleCallback(runSilentScan, { timeout: 600 });
      return () => {
        cancelled = true;
        win.cancelIdleCallback?.(idleId);
      };
    }
    const timer = window.setTimeout(runSilentScan, 150);
    return () => {
      cancelled = true;
      window.clearTimeout(timer);
    };
  }, [open, rootPath, refreshTrash]);

  useEffect(() => {
    if (trashItems.length === 0 || activeSection !== 'trash') {
      setConfirmingEmptyTrash(false);
    }
  }, [trashItems.length, activeSection]);

  // 回收站列表分批渐进加载：滚动接近底部时自动追加，避免一次性挂载大量 DOM
  useEffect(() => {
    if (!open || activeSection !== 'trash') return;
    if (visibleTrashCount >= trashItems.length) return;
    const sentinel = trashSentinelRef.current;
    if (!sentinel || typeof IntersectionObserver === 'undefined') return;
    const observer = new IntersectionObserver(
      (entries) => {
        if (entries.some((entry) => entry.isIntersecting)) {
          setVisibleTrashCount((prev) => Math.min(trashItems.length, prev + TRASH_LOAD_STEP));
        }
      },
      { rootMargin: '200px' }
    );
    observer.observe(sentinel);
    return () => observer.disconnect();
  }, [open, activeSection, visibleTrashCount, trashItems.length]);

  const formattedTrashItems = useMemo<FormattedTrashItem[]>(() => {
    if (activeSection !== 'trash' || trashItems.length === 0) return [];
    const nowMs = Date.now();
    const cleanupWindowMs = trashAutoCleanupDays * 24 * 60 * 60 * 1000;
    return trashItems.map((item) => {
      const deletedDate = item.deletedAtMs ? TRASH_DATE_FORMATTER.format(item.deletedAtMs) : '';
      const remainingDays =
        trashAutoCleanupDays > 0 && item.deletedAtMs
          ? Math.max(0, Math.ceil((item.deletedAtMs + cleanupWindowMs - nowMs) / (24 * 60 * 60 * 1000)))
          : null;
      const descParts = [`原路径：notes/${item.originalRelativePath}`];
      if (deletedDate) descParts.push(`删除于 ${deletedDate}`);
      if (remainingDays !== null) {
        descParts.push(remainingDays === 0 ? '即将自动清理' : `剩余 ${remainingDays} 天自动清理`);
      }
      return { item, description: descParts.join(' · ') };
    });
  }, [activeSection, trashItems, trashAutoCleanupDays]);

  const handleRestoreTrash = useCallback(
    (trashId: string) => {
      void restoreTrashItem(trashId).then(() => {
        toast.success('已从回收站还原');
      });
    },
    [restoreTrashItem]
  );

  const handleDeleteTrash = useCallback(
    (trashId: string) => {
      void permanentlyDeleteTrashItem(trashId).then(() => {
        toast.success('已彻底删除');
      });
    },
    [permanentlyDeleteTrashItem]
  );
  const pickAndOpenWorkspace = useWorkspaceStore((s) => s.pickAndOpenWorkspace);
  const setPreferredLinkFormat = useWorkspaceStore((s) => s.setPreferredLinkFormat);

  const linkFormat = config?.preferredLinkFormat ?? 'relative-markdown';
  const allDocumentThemes = useMemo(() => getAllDocumentThemes(customThemes), [customThemes]);
  const activeDocThemeId = config?.defaultDocumentThemeId ?? globalDefaultDocumentThemeId;
  const activeDocTheme = useMemo(
    () => allDocumentThemes.find((t) => t.id === activeDocThemeId) ?? allDocumentThemes[0],
    [allDocumentThemes, activeDocThemeId]
  );

  useEffect(() => {
    if (!open) return;
    const onKeyDown = (e: KeyboardEvent) => {
      if (e.key === 'Escape') onClose();
    };
    window.addEventListener('keydown', onKeyDown);
    return () => window.removeEventListener('keydown', onKeyDown);
  }, [open, onClose]);

  useEffect(() => {
    const onAppearanceChanged = (e: Event) => {
      const detail = (
        e as CustomEvent<{
          showDocInfo?: boolean;
          docInfoShowCreated?: boolean;
          docInfoShowUpdated?: boolean;
        }>
      ).detail;
      if (
        typeof detail?.showDocInfo !== 'boolean' &&
        typeof detail?.docInfoShowCreated !== 'boolean' &&
        typeof detail?.docInfoShowUpdated !== 'boolean'
      ) {
        return;
      }
      setUiTypo((prev) => ({
        ...prev,
        ...(typeof detail.showDocInfo === 'boolean' ? { showDocInfo: detail.showDocInfo } : {}),
        ...(typeof detail.docInfoShowCreated === 'boolean'
          ? { docInfoShowCreated: detail.docInfoShowCreated }
          : {}),
        ...(typeof detail.docInfoShowUpdated === 'boolean'
          ? { docInfoShowUpdated: detail.docInfoShowUpdated }
          : {}),
      }));
    };
    window.addEventListener('sedge:doc-appearance-changed', onAppearanceChanged);
    return () => window.removeEventListener('sedge:doc-appearance-changed', onAppearanceChanged);
  }, []);

  useEffect(() => {
    if (!open || !isTauriRuntime()) return;
    void getAutoLaunchEnabled()
      .then((enabled) => {
        setUiTypo((prev) => (prev.autoLaunch === enabled ? prev : { ...prev, autoLaunch: enabled }));
      })
      .catch(() => {
        // ignore if unsupported
      });
  }, [open]);

  if (!open) return null;

  const updateUiTypo = (patch: Partial<UiTypographySettings>) => {
    const next = { ...uiTypo, ...patch };
    setUiTypo(next);
    applyUiTypographySettings(next);
  };

  // 将当前字号映射到「小 / 标准 / 大」三档展示
  const activeSizeBucket = uiTypo.fontSize <= 15 ? 15 : uiTypo.fontSize >= 18 ? 18 : 16;

  return (
    <div className="sedge-settings-enter sedge-app-shell absolute inset-0 z-30 flex min-h-0 overflow-hidden">
      {/* 左侧毛玻璃设置导航栏 */}
      <aside className="sedge-sidebar-glass flex w-[228px] shrink-0 flex-col border-r border-[var(--border-subtle)] px-3 py-3">
        <div className="mb-3 flex items-center gap-1.5 px-1">
          <button
            type="button"
            onClick={onClose}
            title="返回工作空间"
            className="flex h-7 w-7 items-center justify-center rounded-lg text-[var(--sidebar-icon)] transition-colors hover:bg-black/[0.06] dark:hover:bg-white/[0.08] cursor-pointer"
          >
            <ArrowLeft className="h-4 w-4" />
          </button>
          <span className="text-[0.9375rem] font-semibold text-[var(--fg-primary)]">设置</span>
        </div>

        <nav className="space-y-0.5">
          {SETTINGS_NAV.map((item) => {
            const Icon = item.icon;
            const active = selectedSection === item.id;
            return (
              <button
                key={item.id}
                type="button"
                onClick={() => handleSelectSection(item.id)}
                className={`flex w-full items-center gap-2.5 rounded-lg px-2.5 py-2 text-left text-sm transition-colors cursor-pointer ${
                  active
                    ? 'bg-black/[0.07] font-medium text-[var(--fg-primary)] dark:bg-white/[0.1]'
                    : 'text-[var(--fg-secondary)] hover:bg-black/[0.04] hover:text-[var(--fg-primary)] dark:hover:bg-white/[0.05]'
                }`}
              >
                <Icon className="h-4 w-4 shrink-0 text-[var(--sidebar-icon)]" />
                <span className="flex-1">{item.label}</span>
                {item.id === 'trash' && trashItems.length > 0 && (
                  <span className="rounded-full bg-black/[0.06] px-1.5 py-0.5 text-xs font-medium text-[var(--fg-muted)] dark:bg-white/[0.1]">
                    {trashItems.length}
                  </span>
                )}
              </button>
            );
          })}
        </nav>
      </aside>

      {/* 右侧大留白卡片式设置详情区 */}
      <div className="sedge-scroll flex-1 overflow-y-auto bg-[var(--bg-surface)] px-10 py-8">
        <div className="mx-auto max-w-[680px]">
          {/* 1. 通用 */}
          {activeSection === 'general' && (
            <>
              <h1 className="mb-6 text-[1.375rem] font-bold tracking-tight text-[var(--fg-primary)]">
                通用
              </h1>

              <h2 className="mb-2.5 text-[0.8125rem] font-semibold text-[var(--fg-primary)]">
                基本
              </h2>
              <SettingsCard>
                <SettingsRow
                  title="启动时打开"
                  description="设置打开软件或切换知识库后的默认页面。"
                >
                  <SegmentedControl
                    value={uiTypo.startupOpenMode ?? 'last-doc'}
                    options={[
                      { value: 'last-doc' as StartupOpenModeId, label: '上次文档' },
                      { value: 'folder' as StartupOpenModeId, label: '文档文件夹' },
                      { value: 'new-doc' as StartupOpenModeId, label: '新建文档' },
                    ]}
                    onChange={(startupOpenMode) => updateUiTypo({ startupOpenMode })}
                  />
                </SettingsRow>

                <SettingsRow
                  title="关闭行为"
                  description="点击主窗口关闭按钮时的动作。"
                >
                  <SegmentedControl
                    value={uiTypo.closeBehavior ?? 'tray'}
                    options={[
                      { value: 'tray' as CloseBehaviorId, label: '最小化到托盘' },
                      { value: 'quit' as CloseBehaviorId, label: '彻底退出' },
                    ]}
                    onChange={(closeBehavior) => {
                      updateUiTypo({ closeBehavior });
                      if (isTauriRuntime()) {
                        void setAppBehaviorSettings({
                          closeBehavior,
                          startMinimizedToTray: uiTypo.startMinimizedToTray === true,
                        }).catch((e) => toast.error(`保存关闭行为失败：${String(e)}`));
                      }
                    }}
                  />
                </SettingsRow>

                <SettingsRow
                  title="开机自动启动"
                  description="登录系统后自动启动 Sedge。"
                >
                  <SettingsSwitch
                    checked={uiTypo.autoLaunch === true}
                    onChange={(autoLaunch) => {
                      updateUiTypo({ autoLaunch });
                      if (isTauriRuntime()) {
                        void setAutoLaunchEnabled(autoLaunch)
                          .then(() =>
                            toast.success(autoLaunch ? '已开启开机自动启动' : '已关闭开机自动启动')
                          )
                          .catch((e) => {
                            updateUiTypo({ autoLaunch: !autoLaunch });
                            toast.error(`设置开机自启失败：${String(e)}`);
                          });
                      }
                    }}
                    ariaLabel="开机自动启动"
                  />
                </SettingsRow>

                <SettingsRow
                  title="启动时最小化到托盘"
                  description="启动后隐藏主窗口，在系统托盘中运行。"
                >
                  <SettingsSwitch
                    checked={uiTypo.startMinimizedToTray === true}
                    onChange={(startMinimizedToTray) => {
                      updateUiTypo({ startMinimizedToTray });
                      if (isTauriRuntime()) {
                        void setAppBehaviorSettings({
                          closeBehavior: uiTypo.closeBehavior ?? 'tray',
                          startMinimizedToTray,
                        }).catch((e) => toast.error(`保存托盘启动设置失败：${String(e)}`));
                      }
                    }}
                    ariaLabel="启动时最小化到托盘"
                  />
                </SettingsRow>
              </SettingsCard>

              <h2 className="mb-2.5 mt-7 text-[0.8125rem] font-semibold text-[var(--fg-primary)]">
                工作空间
              </h2>
              <SettingsCard>
                <SettingsRow
                  title="知识库目录"
                  description={
                    isTauriRuntime()
                      ? `${config?.name ?? 'Sedge 知识库'} · ${rootPath}`
                      : '当前为浏览器本地预览模式'
                  }
                >
                  {isTauriRuntime() ? (
                    <SettingsActionButton
                      onClick={() => {
                        onClose();
                        void pickAndOpenWorkspace();
                      }}
                    >
                      切换目录…
                    </SettingsActionButton>
                  ) : (
                    <span className="text-xs text-[var(--fg-muted)]">预览模式</span>
                  )}
                </SettingsRow>

                <SettingsRow
                  title="SQLite 本地派生索引"
                  description={`分词器：${indexStatus?.tokenizerName ?? '初始化中'} · 已索引 ${indexStatus?.indexedDocumentCount ?? 0} 篇文档`}
                >
                  <SettingsActionButton onClick={onRebuildIndex}>
                    <RefreshCw className="h-3.5 w-3.5 text-[var(--fg-muted)]" />
                    重建索引
                  </SettingsActionButton>
                </SettingsRow>
              </SettingsCard>

              <h2 className="mb-2.5 mt-7 text-[0.8125rem] font-semibold text-[var(--fg-primary)]">
                数据与资源
              </h2>
              <SettingsCard>
                <SettingsRow
                  title="附件库与孤立清理"
                  description={`当前知识库共包含 ${assets.length} 个本地图片与附件，可清理未引用文件。`}
                >
                  <SettingsActionButton onClick={onOpenAssets}>管理附件</SettingsActionButton>
                </SettingsRow>
              </SettingsCard>
            </>
          )}

          {/* 同步 */}
          {activeSection === 'sync' && (
            <>
              <h1 className="mb-6 text-[1.375rem] font-bold tracking-tight text-[var(--fg-primary)]">
                同步
              </h1>
              <SyncBackupPanel active defaultTab="sync" />
            </>
          )}

          {/* 2. 外观 */}
          {activeSection === 'appearance' && (
            <>
              <h1 className="mb-6 text-[1.375rem] font-bold tracking-tight text-[var(--fg-primary)]">
                外观
              </h1>

              <SettingsCard>
                <SettingsRow title="外观">
                  <SegmentedControl
                    value={appThemeMode}
                    options={THEME_SEGMENT_OPTIONS}
                    onChange={(mode) => setAppThemeMode(mode)}
                  />
                </SettingsRow>

                <SettingsRow
                  title="窗口透明度"
                  description="默认开启，左侧栏呈现半透明毛玻璃效果；关闭后切换为纯色不透明背景。"
                >
                  <SettingsSwitch
                    checked={uiTypo.windowTransparency !== false}
                    onChange={(checked) => updateUiTypo({ windowTransparency: checked })}
                    ariaLabel="切换窗口透明度与毛玻璃效果"
                  />
                </SettingsRow>

                <SettingsRow
                  title="表情样式"
                  description="Fluent：常用文档图标呈现统一的微软 Fluent 立体风格，其余仍使用系统原生表情。"
                >
                  <SegmentedControl
                    value={uiTypo.emojiStyle ?? 'fluent'}
                    options={[
                      { value: 'fluent' as EmojiStyleId, label: 'Fluent' },
                      { value: 'system' as EmojiStyleId, label: '系统' },
                    ]}
                    onChange={(emojiStyle) => updateUiTypo({ emojiStyle })}
                  />
                </SettingsRow>
              </SettingsCard>

              <h2 className="mb-2.5 mt-7 text-[0.8125rem] font-semibold text-[var(--fg-primary)]">
                界面
              </h2>
              <SettingsCard>
                <SettingsRow
                  title="界面字体"
                  description="侧栏、菜单和设置页用这个字体；文档用下面的「文档字体」。"
                >
                  <SettingsSelect
                    value={uiTypo.fontPreset}
                    options={UI_FONT_PRESETS.map((p) => ({ value: p.id, label: p.label }))}
                    onChange={(fontPreset) => updateUiTypo({ fontPreset })}
                  />
                </SettingsRow>

                <SettingsRow title="界面字号">
                  <SegmentedControl
                    value={activeSizeBucket}
                    options={UI_SIZE_OPTIONS}
                    onChange={(fontSize) => updateUiTypo({ fontSize })}
                  />
                </SettingsRow>
              </SettingsCard>

              <h2 className="mb-2.5 mt-7 text-[0.8125rem] font-semibold text-[var(--fg-primary)]">
                文档
              </h2>
              <SettingsCard>
                <SettingsRow
                  title={
                    <span className="inline-flex items-center gap-2">
                      <span>文档主题</span>
                      {activeDocTheme && (
                        <span className="inline-flex items-center gap-1">
                          <span
                            className="h-3 w-3 rounded-full border border-black/15"
                            style={{
                              backgroundColor: (
                                resolvedAppColorScheme === 'dark'
                                  ? activeDocTheme.dark
                                  : activeDocTheme.light
                              ).background,
                            }}
                          />
                          <span
                            className="h-3 w-3 rounded-full border border-black/15"
                            style={{
                              backgroundColor: (
                                resolvedAppColorScheme === 'dark'
                                  ? activeDocTheme.dark
                                  : activeDocTheme.light
                              ).accentColor,
                            }}
                          />
                        </span>
                      )}
                    </span>
                  }
                  description="统一应用于所有 Markdown 与文档的配色和版心风格。"
                >
                  <SettingsSelect
                    value={activeDocThemeId}
                    options={allDocumentThemes.map((t) => ({ value: t.id, label: t.name }))}
                    onChange={(themeId) => {
                      const picked = allDocumentThemes.find((t) => t.id === themeId);
                      void setWorkspaceDefaultDocumentTheme(themeId).then(() => {
                        if (picked) onDocumentThemeChanged?.(picked.name);
                      });
                    }}
                  />
                </SettingsRow>

                <SettingsRow
                  title="文档字体"
                  description="正文和标题用这个字体；代码用下面的「代码字体」。"
                >
                  <SettingsSelect
                    value={uiTypo.docFontPreset ?? 'theme'}
                    options={DOC_FONT_PRESETS.map((p) => ({ value: p.id, label: p.label }))}
                    onChange={(docFontPreset) => updateUiTypo({ docFontPreset })}
                  />
                </SettingsRow>

                <SettingsRow
                  title="代码字体"
                  description="代码块与行内代码使用的等宽字体。"
                >
                  <SettingsSelect
                    value={uiTypo.codeFontPreset ?? 'theme'}
                    options={CODE_FONT_PRESETS.map((p) => ({ value: p.id, label: p.label }))}
                    onChange={(codeFontPreset) => updateUiTypo({ codeFontPreset })}
                  />
                </SettingsRow>

                <SettingsRow title="正文字号">
                  <div className="flex items-center gap-2">
                    <SegmentedControl
                      value={uiTypo.docFontSizePreset ?? 'standard'}
                      options={[
                        { value: 'small' as DocFontSizePresetId, label: '小' },
                        { value: 'standard' as DocFontSizePresetId, label: '标准' },
                        { value: 'large' as DocFontSizePresetId, label: '大' },
                        { value: 'xlarge' as DocFontSizePresetId, label: '特大' },
                        { value: 'custom' as DocFontSizePresetId, label: '自定义' },
                      ]}
                      onChange={(docFontSizePreset) => updateUiTypo({ docFontSizePreset })}
                    />
                    {(uiTypo.docFontSizePreset ?? 'standard') === 'custom' && (
                      <div className="inline-flex items-center gap-1">
                        <input
                          type="number"
                          min={12}
                          max={28}
                          step={1}
                          value={uiTypo.docFontSizeCustom ?? 16}
                          onChange={(e) => {
                            const v = Number(e.target.value);
                            if (!Number.isNaN(v)) updateUiTypo({ docFontSizeCustom: v });
                          }}
                          className="h-7 w-14 rounded-md border border-[var(--border-default)] bg-[var(--bg-surface)] px-2 text-center text-xs text-[var(--fg-primary)] outline-none focus:border-[var(--accent)]"
                        />
                        <span className="text-xs text-[var(--fg-muted)]">px</span>
                      </div>
                    )}
                  </div>
                </SettingsRow>

                <SettingsRow
                  title="行高"
                  description="正文行与行之间的距离，所有文档统一生效。"
                >
                  <div className="flex items-center gap-2">
                    <SegmentedControl
                      value={uiTypo.docLineHeightPreset ?? 'standard'}
                      options={[
                        { value: 'compact' as DocLineHeightPresetId, label: '紧凑' },
                        { value: 'standard' as DocLineHeightPresetId, label: '标准' },
                        { value: 'relaxed' as DocLineHeightPresetId, label: '宽松' },
                        { value: 'custom' as DocLineHeightPresetId, label: '自定义' },
                      ]}
                      onChange={(docLineHeightPreset) => updateUiTypo({ docLineHeightPreset })}
                    />
                    {(uiTypo.docLineHeightPreset ?? 'standard') === 'custom' && (
                      <input
                        type="number"
                        min={1.1}
                        max={2.8}
                        step={0.05}
                        value={uiTypo.docLineHeightCustom ?? 1.45}
                        onChange={(e) => {
                          const v = Number(e.target.value);
                          if (!Number.isNaN(v)) updateUiTypo({ docLineHeightCustom: v });
                        }}
                        className="h-7 w-16 rounded-md border border-[var(--border-default)] bg-[var(--bg-surface)] px-2 text-center text-xs text-[var(--fg-primary)] outline-none focus:border-[var(--accent)]"
                      />
                    )}
                  </div>
                </SettingsRow>

                <SettingsRow
                  title="段间距"
                  description="段落、列表项之间的距离，所有文档统一生效。"
                >
                  <div className="flex items-center gap-2">
                    <SegmentedControl
                      value={uiTypo.docParagraphSpacingPreset ?? 'standard'}
                      options={[
                        { value: 'compact' as DocParagraphSpacingPresetId, label: '紧凑' },
                        { value: 'standard' as DocParagraphSpacingPresetId, label: '标准' },
                        { value: 'relaxed' as DocParagraphSpacingPresetId, label: '宽松' },
                        { value: 'custom' as DocParagraphSpacingPresetId, label: '自定义' },
                      ]}
                      onChange={(docParagraphSpacingPreset) => updateUiTypo({ docParagraphSpacingPreset })}
                    />
                    {(uiTypo.docParagraphSpacingPreset ?? 'standard') === 'custom' && (
                      <div className="inline-flex items-center gap-1">
                        <input
                          type="number"
                          min={0}
                          max={40}
                          step={1}
                          value={uiTypo.docParagraphSpacingCustom ?? 6}
                          onChange={(e) => {
                            const v = Number(e.target.value);
                            if (!Number.isNaN(v)) updateUiTypo({ docParagraphSpacingCustom: v });
                          }}
                          className="h-7 w-14 rounded-md border border-[var(--border-default)] bg-[var(--bg-surface)] px-2 text-center text-xs text-[var(--fg-primary)] outline-none focus:border-[var(--accent)]"
                        />
                        <span className="text-xs text-[var(--fg-muted)]">px</span>
                      </div>
                    )}
                  </div>
                </SettingsRow>

                <SettingsRow
                  title="默认页宽"
                  description="文档的正文宽度。在单篇文档的「...」菜单里选过页宽的，按它自己的。"
                >
                  <SegmentedControl
                    value={uiTypo.docPageWidth ?? 'standard'}
                    options={[
                      { value: 'standard' as DocPageWidthId, label: '标准' },
                      { value: 'wide' as DocPageWidthId, label: '较宽' },
                      { value: 'full' as DocPageWidthId, label: '全宽' },
                    ]}
                    onChange={(docPageWidth) => updateUiTypo({ docPageWidth })}
                  />
                </SettingsRow>

                <SettingsRow
                  title="标题"
                  description="文档顶部的大标题。隐藏后只在光标移到标题时显示，标题和文件名不受影响。"
                >
                  <SegmentedControl
                    value={uiTypo.docTitleStyle ?? 'standard'}
                    options={[
                      { value: 'standard' as DocTitleStyleId, label: '标准' },
                      { value: 'small' as DocTitleStyleId, label: '小' },
                      { value: 'hidden' as DocTitleStyleId, label: '隐藏' },
                    ]}
                    onChange={(docTitleStyle) => updateUiTypo({ docTitleStyle })}
                  />
                </SettingsRow>

                <SettingsRow
                  title="文档信息"
                  description="在标题下方显示创建时间和最近修改时间。"
                >
                  <SettingsSwitch
                    checked={uiTypo.showDocInfo === true}
                    onChange={(showDocInfo) => updateUiTypo({ showDocInfo })}
                    ariaLabel="显示文档创建和修改时间"
                  />
                </SettingsRow>

                <SettingsRow
                  title="文档属性"
                  description="在标题下方显示文档的属性，可以从标题的「添加属性」添加。关闭后属性仍保留在文件里。"
                >
                  <SettingsSwitch
                    checked={uiTypo.showDocProperties === true}
                    onChange={(showDocProperties) => updateUiTypo({ showDocProperties })}
                    ariaLabel="显示文档属性"
                  />
                </SettingsRow>

                <SettingsRow
                  title="文档大纲"
                  description="在正文旁显示标题目录。"
                >
                  <SegmentedControl
                    value={uiTypo.docOutlinePosition ?? 'left'}
                    options={[
                      { value: 'left' as DocOutlinePositionId, label: '左侧' },
                      { value: 'right' as DocOutlinePositionId, label: '右侧' },
                      { value: 'off' as DocOutlinePositionId, label: '关闭' },
                    ]}
                    onChange={(docOutlinePosition) => updateUiTypo({ docOutlinePosition })}
                  />
                </SettingsRow>
              </SettingsCard>
            </>
          )}

          {/* 3. 编辑 */}
          {activeSection === 'editor' && (
            <>
              <h1 className="mb-6 text-[1.375rem] font-bold tracking-tight text-[var(--fg-primary)]">
                编辑
              </h1>

              <SettingsCard>
                <SettingsRow
                  title="新建双链写入格式"
                  description="在文档中插入内部链接时默认写入的语法格式。"
                >
                  <SegmentedControl
                    value={linkFormat}
                    options={[
                      { value: 'relative-markdown', label: '相对 Markdown' },
                      { value: 'wikilink', label: 'WikiLink' },
                    ]}
                    onChange={(next) => {
                      void setPreferredLinkFormat(next).then(() => {
                        onPreferredLinkFormatChanged?.(next);
                      });
                    }}
                  />
                </SettingsRow>

                <SettingsRow
                  title="Markdown 边输边显"
                  description="输入标题、列表（如输入 · + 空格）和引用时即时渲染，无需切换预览模式。"
                >
                  <span className="rounded-md bg-[var(--bg-muted)] px-2.5 py-1 text-xs text-[var(--fg-secondary)]">
                    始终开启
                  </span>
                </SettingsRow>

                <SettingsRow
                  title="点击底部空白快速换行"
                  description="点击文档正文下方的空白区域时，自动在末尾新起一行并将光标定位到该处。"
                >
                  <span className="rounded-md bg-[var(--bg-muted)] px-2.5 py-1 text-xs text-[var(--fg-secondary)]">
                    已开启
                  </span>
                </SettingsRow>
              </SettingsCard>
            </>
          )}

          {/* 4. 快捷键 */}
          {activeSection === 'shortcuts' && (
            <>
              <h1 className="mb-6 text-[1.375rem] font-bold tracking-tight text-[var(--fg-primary)]">
                快捷键
              </h1>

              {SHORTCUT_GROUPS.map((group, idx) => (
                <div key={group.title} className={idx > 0 ? 'mt-7' : ''}>
                  <h2 className="mb-2.5 text-[0.8125rem] font-semibold text-[var(--fg-primary)]">
                    {group.title}
                  </h2>
                  <SettingsCard>
                    {group.items.map((item) => (
                      <SettingsRow key={item.label} title={item.label} description={item.desc}>
                        <div className="flex items-center gap-1">
                          {item.keys.map((k) => (
                            <kbd
                              key={k}
                              className="inline-flex min-w-[26px] items-center justify-center rounded-md border border-[var(--border-default)] bg-[var(--bg-muted)]/70 px-2 py-0.5 font-mono text-[11.5px] font-medium text-[var(--fg-primary)]"
                            >
                              {k}
                            </kbd>
                          ))}
                        </div>
                      </SettingsRow>
                    ))}
                  </SettingsCard>
                </div>
              ))}
            </>
          )}

          {/* 5. 回收站 */}
          {activeSection === 'trash' && (
            <>
              <div className="mb-6 flex items-center justify-between gap-4">
                <h1 className="text-[1.375rem] font-bold tracking-tight text-[var(--fg-primary)]">
                  回收站
                </h1>
                {trashItems.length > 0 && (
                  <div className="flex items-center gap-2">
                    {confirmingEmptyTrash ? (
                      <>
                        <SettingsActionButton
                          disabled={emptyingTrash}
                          onClick={() => setConfirmingEmptyTrash(false)}
                        >
                          取消
                        </SettingsActionButton>
                        <SettingsActionButton
                          danger
                          disabled={emptyingTrash}
                          onClick={() => {
                            setEmptyingTrash(true);
                            void emptyTrash()
                              .then((count) => {
                                setConfirmingEmptyTrash(false);
                                toast.success(`已清空回收站（共彻底删除 ${count} 项）`);
                              })
                              .finally(() => setEmptyingTrash(false));
                          }}
                        >
                          <Trash2 className="h-3.5 w-3.5" />
                          {emptyingTrash ? '正在清空…' : `确认清空 (${trashItems.length})`}
                        </SettingsActionButton>
                      </>
                    ) : (
                      <SettingsActionButton
                        danger
                        onClick={() => setConfirmingEmptyTrash(true)}
                      >
                        <Trash2 className="h-3.5 w-3.5" />
                        清空回收站
                      </SettingsActionButton>
                    )}
                  </div>
                )}
              </div>

              <SettingsCard>
                <SettingsRow
                  title="自动清理已删除文档"
                  description={
                    trashAutoCleanupDays > 0
                      ? `文档移入回收站满 ${trashAutoCleanupDays} 天后将自动彻底删除，不可恢复。`
                      : '文档移入回收站后将永久保留，直到手动彻底删除或清空回收站。'
                  }
                >
                  <div className="flex items-center gap-2">
                    <SettingsSelect
                      value={
                        customCleanupMode || isCustomCleanupDays
                          ? 'custom'
                          : String(trashAutoCleanupDays)
                      }
                      options={[
                        { value: '0', label: '不自动清理' },
                        { value: '7', label: '7 天后' },
                        { value: '15', label: '15 天后' },
                        { value: '30', label: '30 天后' },
                        { value: '60', label: '60 天后' },
                        { value: '90', label: '90 天后' },
                        { value: 'custom', label: '自定义天数' },
                      ]}
                      onChange={(val) => {
                        if (val === 'custom') {
                          setCustomCleanupMode(true);
                          setCustomCleanupDraft(
                            trashAutoCleanupDays > 0 ? String(trashAutoCleanupDays) : '30'
                          );
                          return;
                        }
                        setCustomCleanupMode(false);
                        const days = Number(val);
                        void setTrashAutoCleanupDays(days).then((purged) => {
                          if (days === 0) {
                            toast.success('已关闭回收站自动清理');
                          } else if (purged > 0) {
                            toast.success(
                              `已设为 ${days} 天后自动清理，并立即清理了 ${purged} 个过期项目`
                            );
                          } else {
                            toast.success(`已设为 ${days} 天后自动清理`);
                          }
                        });
                      }}
                    />
                    {(customCleanupMode || isCustomCleanupDays) && (
                      <div className="flex items-center gap-1.5">
                        <input
                          type="number"
                          min={1}
                          max={3650}
                          value={customCleanupDraft}
                          onChange={(e) => setCustomCleanupDraft(e.target.value)}
                          onKeyDown={(e) => {
                            if (e.key === 'Enter') {
                              const parsed = Math.max(1, Math.min(3650, Math.floor(Number(customCleanupDraft) || 30)));
                              setCustomCleanupDraft(String(parsed));
                              void setTrashAutoCleanupDays(parsed).then((purged) => {
                                toast.success(
                                  purged > 0
                                    ? `已设为 ${parsed} 天后自动清理，并立即清理了 ${purged} 个过期项目`
                                    : `已设为 ${parsed} 天后自动清理`
                                );
                              });
                            }
                          }}
                          className="h-8 w-16 rounded-lg border border-[var(--border-default)] bg-[var(--bg-surface)] px-2 text-center text-[0.8125rem] text-[var(--fg-primary)] outline-none focus:border-[var(--accent)]"
                        />
                        <span className="text-xs text-[var(--fg-muted)]">天</span>
                        <SettingsActionButton
                          onClick={() => {
                            const parsed = Math.max(
                              1,
                              Math.min(3650, Math.floor(Number(customCleanupDraft) || 30))
                            );
                            setCustomCleanupDraft(String(parsed));
                            void setTrashAutoCleanupDays(parsed).then((purged) => {
                              toast.success(
                                purged > 0
                                  ? `已设为 ${parsed} 天后自动清理，并立即清理了 ${purged} 个过期项目`
                                  : `已设为 ${parsed} 天后自动清理`
                              );
                            });
                          }}
                        >
                          应用
                        </SettingsActionButton>
                      </div>
                    )}
                  </div>
                </SettingsRow>
              </SettingsCard>

              <h2 className="mb-2.5 mt-7 text-[0.8125rem] font-semibold text-[var(--fg-primary)]">
                已删除项目{trashItems.length > 0 ? `（${trashItems.length}）` : ''}
              </h2>
              <SettingsCard>
                {trashItems.length === 0 ? (
                  <div className="flex flex-col items-center justify-center px-6 py-12 text-center">
                    <Trash2 className="mb-2.5 h-6 w-6 text-[var(--fg-muted)]" />
                    <div className="text-[0.84375rem] font-medium text-[var(--fg-primary)]">
                      回收站为空
                    </div>
                    <div className="mt-1 text-xs text-[var(--fg-muted)]">
                      删除的文档与文件夹会暂存在本地 .sedge/trash/，可随时一键还原。
                    </div>
                  </div>
                ) : (
                  <>
                    {formattedTrashItems.slice(0, visibleTrashCount).map((entry) => (
                      <TrashItemRow
                        key={entry.item.trashId}
                        entry={entry}
                        onRestore={handleRestoreTrash}
                        onPermanentDelete={handleDeleteTrash}
                      />
                    ))}
                    {visibleTrashCount < formattedTrashItems.length && (
                      <div
                        ref={trashSentinelRef}
                        className="flex items-center justify-center px-5 py-3"
                      >
                        <SettingsActionButton
                          onClick={() =>
                            setVisibleTrashCount((prev) =>
                              Math.min(formattedTrashItems.length, prev + TRASH_LOAD_STEP)
                            )
                          }
                        >
                          加载更多（剩余 {formattedTrashItems.length - visibleTrashCount} 项）
                        </SettingsActionButton>
                      </div>
                    )}
                  </>
                )}
              </SettingsCard>
            </>
          )}

          {/* 6. 关于 */}
          {activeSection === 'about' && (
            <>
              <h1 className="mb-6 text-[1.375rem] font-bold tracking-tight text-[var(--fg-primary)]">
                关于
              </h1>

              <SettingsCard>
                <SettingsRow
                  title="Sedge"
                  description="本地优先的个人知识工作空间，支持 Markdown、富文本文档、自由画布、思维导图与多维表格。"
                >
                  <span className="rounded-md bg-[var(--bg-muted)] px-2.5 py-1 font-mono text-xs font-medium text-[var(--fg-secondary)]">
                    v0.1.0
                  </span>
                </SettingsRow>

                <SettingsRow
                  title="数据存储"
                  description="所有笔记与附件均以开放文件格式保存在你的本地知识库目录中，不依赖云端锁死。"
                >
                  <span className="text-xs text-[var(--fg-muted)]">本地优先</span>
                </SettingsRow>

                <SettingsRow
                  title="开源协议"
                  description="本项目采用 GNU General Public License v3.0 (GPL-3.0) 开源协议发布。"
                >
                  <span className="rounded-md bg-[var(--bg-muted)] px-2.5 py-1 font-mono text-xs font-medium text-[var(--fg-secondary)]">
                    GPL-3.0
                  </span>
                </SettingsRow>

                <SettingsRow
                  title="技术栈"
                  description="基于 Tauri v2、React 19、TypeScript 与 SQLite 全文索引构建。"
                >
                  <span className="text-xs text-[var(--fg-muted)]">开放源码</span>
                </SettingsRow>
              </SettingsCard>
            </>
          )}
        </div>
      </div>
    </div>
  );
}
