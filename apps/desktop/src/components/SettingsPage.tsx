import React, { memo, useCallback, useEffect, useMemo, useRef, useState, useTransition } from 'react';
import {
  Cloud,
  Info,
  Keyboard,
  Palette,
  Pencil,
  RefreshCw,
  RotateCcw,
  Search,
  SlidersHorizontal,
  Trash2,
  X,
} from 'lucide-react';
import { toast } from 'sonner';
import { getAllDocumentThemes } from '@sedge/core';
import { i18n, useLocale, useTranslation, type LocalePreference } from '@sedge/i18n';
import type { AppThemeMode } from '@sedge/shared-types';
import { ContentKindIcon, FolderNodeIcon, Select } from '@sedge/ui';
import {
  clearAllDocVersions,
  getAutoLaunchEnabled,
  isTauriRuntime,
  setAppBehaviorSettings,
  setAutoLaunchEnabled,
} from '../platform/tauri-adapter';
import { useWorkspaceStore } from '../store/workspace-store';
import { SyncBackupPanel } from './SyncBackupDialog';
import { FontPicker } from './FontPicker';
import {
  BUILTIN_SHORTCUT_ITEMS,
  SHORTCUT_DEFINITIONS,
  eventToModifierParts,
  eventToShortcutCombo,
  formatShortcutParts,
  getEffectiveShortcuts,
  isModifierOnlyKey,
  loadShortcutOverrides,
  saveShortcutOverrides,
  type ShortcutActionId,
  type ShortcutOverrides,
} from './shortcuts';

import {
  loadUiTypographySettings,
  applyUiTypographySettings,
  UI_FONT_PRESETS,
  DOC_FONT_PRESETS,
  CODE_FONT_PRESETS,
  UI_SIZE_OPTIONS,
  UI_ACCENT_COLOR_PRESETS,
  type UiFontPresetId,
  type DocFontPresetId,
  type CodeFontPresetId,
  type EmojiStyleId,
  type DocFontSizePresetId,
  type DocLineHeightPresetId,
  type DocParagraphSpacingPresetId,
  type DocPageWidthId,
  type DocTitleStyleId,
  type DocOutlinePositionId,
  type BoardToolbarPositionId,
  type StartupOpenModeId,
  type CloseBehaviorId,
  type UiTypographySettings,
} from './settings-typography';
export {
  loadUiTypographySettings,
  applyUiTypographySettings,
  UI_FONT_PRESETS,
  type UiFontPresetId,
  type DocFontPresetId,
  type CodeFontPresetId,
  type EmojiStyleId,
  type DocFontSizePresetId,
  type DocLineHeightPresetId,
  type DocParagraphSpacingPresetId,
  type DocPageWidthId,
  type DocTitleStyleId,
  type DocOutlinePositionId,
  type BoardToolbarPositionId,
  type StartupOpenModeId,
  type CloseBehaviorId,
  type UiTypographySettings,
};
import {
  SettingsCard,
  SettingsRow,
  SegmentedControl,
  SettingsSelect,
  SettingsSwitch,
  SettingsActionButton,
  TrashItemRow,
  TRASH_INITIAL_BATCH,
  TRASH_LOAD_STEP,
  type FormattedTrashItem,
} from './settings-primitives';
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
  icon: React.ComponentType<{ className?: string }>;
}> = [
  { id: 'general', icon: SlidersHorizontal },
  { id: 'appearance', icon: Palette },
  { id: 'editor', icon: Pencil },
  { id: 'sync', icon: Cloud },
  { id: 'shortcuts', icon: Keyboard },
  { id: 'trash', icon: Trash2 },
  { id: 'about', icon: Info },
];

interface SettingsSearchEntry {
  readonly id: string;
  readonly section: SettingsSectionId;
  readonly labelKey?: string;
  readonly staticLabel?: string;
  readonly descKey?: string;
  readonly keywords: string;
}

interface ResolvedSettingsSearchEntry {
  readonly id: string;
  readonly section: SettingsSectionId;
  readonly sectionLabel: string;
  readonly label: string;
  readonly matchText: string;
}

const SETTINGS_SEARCH_INDEX: readonly SettingsSearchEntry[] = [
  // 通用
  { id: 'general-startup', section: 'general', labelKey: 'settings:general.startupOpen.title', keywords: '默认页面 上次文档 文档文件夹 启动 startup launch open default page' },
  { id: 'general-close', section: 'general', labelKey: 'settings:general.closeBehavior.title', keywords: '关闭窗口 托盘 退出 最小化 close window tray quit minimize' },
  { id: 'general-autolaunch', section: 'general', labelKey: 'settings:general.autoLaunch.title', keywords: '自启 开机 启动 autostart auto launch login boot' },
  { id: 'general-mintray', section: 'general', labelKey: 'settings:general.startMinimizedToTray.title', keywords: '托盘 后台 启动 minimize tray background startup' },
  { id: 'general-workspace', section: 'general', labelKey: 'settings:general.workspaceDir.title', keywords: '工作空间 切换目录 路径 本地文件夹 workspace folder directory path vault' },
  { id: 'general-index', section: 'general', labelKey: 'settings:general.sqliteIndex.title', keywords: '重建索引 分词 搜索索引 sqlite index rebuild tokenizer fts' },
  { id: 'general-assets', section: 'general', labelKey: 'settings:general.assets.title', keywords: '附件 图片 资源 清理 孤立 attachments assets images cleanup orphan' },
  { id: 'general-print-table-split', section: 'general', labelKey: 'settings:general.printTableAllowSplit.title', keywords: '打印 导出 pdf 分页 表格 跨页 留白 print export pdf table split page break' },
  { id: 'general-print-table-header', section: 'general', labelKey: 'settings:general.printTableRepeatHeader.title', keywords: '打印 导出 pdf 分页 表格 表头 重复 print export pdf table repeat header' },
  { id: 'general-print-code-split', section: 'general', labelKey: 'settings:general.printCodeBlockAllowSplit.title', keywords: '打印 导出 pdf 分页 代码块 跨页 print export pdf code block split' },
  // 外观
  { id: 'appearance-language', section: 'appearance', labelKey: 'settings:language.title', keywords: '语言 界面语言 中文 英文 language locale i18n english chinese' },
  { id: 'appearance-theme', section: 'appearance', labelKey: 'settings:appearance.theme.title', keywords: '深色 浅色 暗黑 夜间 跟随系统 主题 theme dark light mode system' },
  { id: 'appearance-accent', section: 'appearance', labelKey: 'settings:appearance.accentColor.title', keywords: '主题色 强调色 颜色 accent color highlight' },
  { id: 'appearance-opacity', section: 'appearance', labelKey: 'settings:appearance.windowTransparency.title', keywords: '透明 毛玻璃 磨砂 云母 背景 opacity glass transparency translucent' },
  { id: 'appearance-emoji', section: 'appearance', labelKey: 'settings:appearance.emojiStyle.title', keywords: 'emoji 图标 表情 fluent system' },
  { id: 'appearance-uifont', section: 'appearance', labelKey: 'settings:appearance.uiFont.title', keywords: '字体 ui interface font family' },
  { id: 'appearance-uisize', section: 'appearance', labelKey: 'settings:appearance.uiSize.title', keywords: '字号 字体大小 缩放 界面 interface font size scale' },
  { id: 'appearance-tree-guides', section: 'appearance', labelKey: 'settings:appearance.treeIndentGuides.title', keywords: '侧边栏 目录树 缩进线 连接线 sidebar file tree indent guides' },
  { id: 'appearance-doc-theme', section: 'appearance', labelKey: 'settings:appearance.docTheme.title', keywords: '排版 配色 版心 风格 markdown document theme style' },
  { id: 'appearance-doc-font', section: 'appearance', labelKey: 'settings:appearance.docFont.title', keywords: '正文字体 标题字体 字体 document body font' },
  { id: 'appearance-code-font', section: 'appearance', labelKey: 'settings:appearance.codeFont.title', keywords: '等宽字体 代码块 monospace code font' },
  { id: 'appearance-doc-size', section: 'appearance', labelKey: 'settings:appearance.docFontSize.title', keywords: '文档字号 字体大小 px body font size' },
  { id: 'appearance-line-height', section: 'appearance', labelKey: 'settings:appearance.docLineHeight.title', keywords: '行距 排版 line height spacing' },
  { id: 'appearance-para-spacing', section: 'appearance', labelKey: 'settings:appearance.docParagraphSpacing.title', keywords: '段落间距 排版 paragraph spacing' },
  { id: 'appearance-page-width', section: 'appearance', labelKey: 'settings:appearance.docPageWidth.title', keywords: '宽屏 窄屏 版心 宽度 page width wide full' },
  { id: 'appearance-doc-title', section: 'appearance', labelKey: 'settings:appearance.docTitleStyle.title', keywords: '文档标题 样式 居中 左对齐 document title heading' },
  { id: 'appearance-created', section: 'appearance', labelKey: 'settings:appearance.docInfoCreated.title', keywords: '文档信息 日期 时间 created time date' },
  { id: 'appearance-updated', section: 'appearance', labelKey: 'settings:appearance.docInfoUpdated.title', keywords: '文档信息 更新时间 修改时间 updated modified time' },
  { id: 'appearance-props', section: 'appearance', labelKey: 'settings:appearance.docProperties.title', keywords: 'frontmatter 属性 面板 properties metadata' },
  { id: 'appearance-outline', section: 'appearance', labelKey: 'settings:appearance.docOutline.title', keywords: '目录 标题大纲 左侧 右侧 outline toc table of contents' },
  { id: 'appearance-table-sticky', section: 'appearance', labelKey: 'settings:appearance.tableStickyHeader.title', keywords: '表格 标题行 吸顶 sticky table header' },
  { id: 'appearance-board-toolbar', section: 'appearance', labelKey: 'settings:appearance.boardToolbar.title', keywords: '白板 画布 工具栏 底部 左侧 board canvas toolbar position' },
  // 编辑
  { id: 'editor-link-format', section: 'editor', labelKey: 'settings:editor.linkFormat.title', keywords: '双链 wikilink markdown 链接 internal link format' },
  { id: 'editor-click-bottom', section: 'editor', labelKey: 'settings:editor.clickBottomNewline.title', keywords: '底部 空白 换行 段落 click bottom newline' },
  { id: 'editor-table-stripe', section: 'editor', labelKey: 'settings:editor.tableStripedRows.title', keywords: '表格 斑马纹 条纹 table striped rows zebra' },
  { id: 'editor-slash-dunhao', section: 'editor', labelKey: 'settings:editor.ideographicCommaSlash.title', keywords: '斜杠菜单 顿号 快捷命令 slash menu comma quick insert' },
  { id: 'editor-typewriter', section: 'editor', labelKey: 'settings:editor.typewriterMode.title', keywords: '居中 专注 写作 typewriter focus' },
  { id: 'editor-focus', section: 'editor', labelKey: 'settings:editor.focusParagraphMode.title', keywords: '专注 高亮 当前段 focus paragraph highlight' },
  { id: 'editor-smooth-caret', section: 'editor', labelKey: 'settings:editor.smoothCaret.title', keywords: '光标 动画 caret cursor smooth' },
  { id: 'editor-code-wrap', section: 'editor', labelKey: 'settings:editor.codeBlockWordWrap.title', keywords: '代码 折行 wrap code block word wrap' },
  { id: 'editor-code-indent', section: 'editor', labelKey: 'settings:editor.codeBlockIndent.title', keywords: 'tab 空格 缩进 indent spaces' },
  { id: 'editor-history-auto', section: 'editor', labelKey: 'settings:editor.historyAutoSave.title', keywords: '历史版本 快照 自动保存 version history snapshot auto save' },
  { id: 'editor-history-interval', section: 'editor', labelKey: 'settings:editor.historyInterval.title', keywords: '历史版本 频率 分钟 interval minutes snapshot' },
  { id: 'editor-history-keep', section: 'editor', labelKey: 'settings:editor.historyMaxCount.title', keywords: '历史版本 数量 上限 retain count limit history' },
  { id: 'editor-history-clear', section: 'editor', labelKey: 'settings:editor.historyClear.title', keywords: '历史版本 清理 删除 clear history snapshots' },
  { id: 'editor-db-header', section: 'editor', labelKey: 'settings:editor.databaseHeader.title', keywords: '多维表格 数据库 标题 描述 database header title' },
  // 同步
  { id: 'sync-cloud', section: 'sync', labelKey: 'settings:search.syncCloudLabel', keywords: '云同步 webdav s3 快照 zip 备份 冲突合并 sync backup cloud' },
  // 快捷键（动态汇总全部可自定义与内置快捷键）
  ...SHORTCUT_DEFINITIONS.map((def) => ({
    id: `shortcut-${def.id}`,
    section: 'shortcuts' as const,
    labelKey: def.labelKey,
    descKey: def.descKey,
    keywords: `${def.defaultCombo} 快捷键 shortcut keybinding`,
  })),
  ...BUILTIN_SHORTCUT_ITEMS.map((item) => ({
    id: `shortcut-builtin-${item.id}`,
    section: 'shortcuts' as const,
    labelKey: item.labelKey,
    descKey: item.descKey,
    keywords: `${item.keys.join(' ')} 内置 快捷键 builtin shortcut`,
  })),
  // 回收站
  { id: 'trash-cleanup', section: 'trash', labelKey: 'settings:trash.autoCleanup.title', keywords: '回收站 过期 清理 还原 彻底删除 trash auto clean restore delete' },
  // 关于
  { id: 'about-version', section: 'about', staticLabel: 'Sedge', descKey: 'settings:about.appDesc', keywords: '版本 关于 协议 开源 gpl 技术栈 version about license' },
  { id: 'about-storage', section: 'about', labelKey: 'settings:about.storage.title', keywords: '本地优先 文件格式 local-first storage data' },
  { id: 'about-license', section: 'about', labelKey: 'settings:about.license.title', keywords: 'gpl 许可证 license open source' },
  { id: 'about-stack', section: 'about', labelKey: 'settings:about.stack.title', keywords: 'tauri react typescript sqlite stack' },
];

const CUSTOMIZABLE_SHORTCUT_GROUPS = Array.from(
  SHORTCUT_DEFINITIONS.reduce((map, def) => {
    const existing = map.get(def.groupId);
    if (existing) {
      existing.items.push(def);
    } else {
      map.set(def.groupId, { groupId: def.groupId, groupKey: def.groupKey, items: [def] });
    }
    return map;
  }, new Map<string, { groupId: string; groupKey: string; items: Array<(typeof SHORTCUT_DEFINITIONS)[number]> }>()),
).map(([, group]) => group);

/* ———— 统一卡片式设置原语 ———— */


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
  const { t } = useTranslation(['settings', 'common']);
  const [activeSection, setActiveSection] = useState<SettingsSectionId>('general');
  const [selectedSection, setSelectedSection] = useState<SettingsSectionId>('general');
  const [, startSectionTransition] = useTransition();
  const [uiTypo, setUiTypo] = useState<UiTypographySettings>(() => loadUiTypographySettings());
  const [shortcutOverrides, setShortcutOverrides] = useState<ShortcutOverrides>(() =>
    loadShortcutOverrides(),
  );
  const [recordingAction, setRecordingAction] = useState<ShortcutActionId | null>(null);
  const [recordingModifiers, setRecordingModifiers] = useState<string[]>([]);
  const [shortcutError, setShortcutError] = useState<string | null>(null);
  const [shortcutConflict, setShortcutConflict] = useState<{
    actionId: ShortcutActionId;
    conflictId: ShortcutActionId;
    conflictLabel: string;
    combo: string;
  } | null>(null);
  const [shortcutQuery, setShortcutQuery] = useState('');
  const [confirmClearHistory, setConfirmClearHistory] = useState(false);
  const [clearingHistory, setClearingHistory] = useState(false);
  const recordingContainerRef = useRef<HTMLDivElement | null>(null);

  const effectiveShortcuts = useMemo(
    () => getEffectiveShortcuts(shortcutOverrides),
    [shortcutOverrides],
  );
  const hasCustomShortcuts = Object.keys(shortcutOverrides).length > 0;

  const cancelRecording = useCallback(() => {
    setRecordingAction(null);
    setRecordingModifiers([]);
    setShortcutError(null);
    setShortcutConflict(null);
  }, []);

  const disableOneShortcut = useCallback(
    (id: ShortcutActionId) => {
      const next: ShortcutOverrides = { ...shortcutOverrides, [id]: '' };
      setShortcutOverrides(next);
      saveShortcutOverrides(next);
      cancelRecording();
      toast.success(t('settings:shortcuts.disabledToast'));
    },
    [shortcutOverrides, cancelRecording, t],
  );

  const resolveShortcutConflict = useCallback(() => {
    if (!shortcutConflict) return;
    const { actionId, conflictId, combo } = shortcutConflict;
    const targetDef = SHORTCUT_DEFINITIONS.find((d) => d.id === actionId);
    const next: ShortcutOverrides = { ...shortcutOverrides };
    if (targetDef && combo === targetDef.defaultCombo) {
      delete next[actionId];
    } else {
      next[actionId] = combo;
    }
    // 将原冲突项设为禁用，避免重复绑定
    next[conflictId] = '';
    setShortcutOverrides(next);
    saveShortcutOverrides(next);
    cancelRecording();
    toast.success(t('settings:shortcuts.replacedToast'));
  }, [shortcutConflict, shortcutOverrides, cancelRecording, t]);

  const shortcutTokens = useMemo(
    () =>
      shortcutQuery
        .trim()
        .toLowerCase()
        .split(/\s+/)
        .filter(Boolean),
    [shortcutQuery],
  );

  const filteredShortcutGroups = useMemo(() => {
    if (shortcutTokens.length === 0) return CUSTOMIZABLE_SHORTCUT_GROUPS;
    return CUSTOMIZABLE_SHORTCUT_GROUPS.map((group) => {
      const groupTitle = t(group.groupKey);
      const groupZh = i18n.t(group.groupKey, { lng: 'zh-CN' });
      const groupEn = i18n.t(group.groupKey, { lng: 'en-US' });
      const items = group.items.filter((def) => {
        const currentCombo = effectiveShortcuts[def.id];
        const parts = formatShortcutParts(currentCombo);
        const haystack = [
          groupTitle,
          groupZh,
          groupEn,
          t(def.labelKey),
          t(def.descKey),
          i18n.t(def.labelKey, { lng: 'zh-CN' }),
          i18n.t(def.descKey, { lng: 'zh-CN' }),
          i18n.t(def.labelKey, { lng: 'en-US' }),
          i18n.t(def.descKey, { lng: 'en-US' }),
          currentCombo || `${t('settings:shortcuts.unset')} 未设置 禁用 unset disabled`,
          parts.join('+'),
          parts.join(' '),
          def.defaultCombo,
        ]
          .join(' ')
          .toLowerCase();
        return shortcutTokens.every((token) => haystack.includes(token));
      });
      return { ...group, items };
    }).filter((g) => g.items.length > 0);
  }, [shortcutTokens, effectiveShortcuts, t]);

  const filteredBuiltinShortcuts = useMemo(() => {
    if (shortcutTokens.length === 0) return BUILTIN_SHORTCUT_ITEMS;
    return BUILTIN_SHORTCUT_ITEMS.filter((item) => {
      const haystack = [
        t('settings:shortcuts.builtinGroupTitle'),
        '编辑与排版 内置 editing formatting builtin',
        t(item.labelKey),
        t(item.descKey),
        i18n.t(item.labelKey, { lng: 'zh-CN' }),
        i18n.t(item.descKey, { lng: 'zh-CN' }),
        i18n.t(item.labelKey, { lng: 'en-US' }),
        i18n.t(item.descKey, { lng: 'en-US' }),
        item.keys.join('+'),
        item.keys.join(' '),
      ]
        .join(' ')
        .toLowerCase();
      return shortcutTokens.every((token) => haystack.includes(token));
    });
  }, [shortcutTokens, t]);

  useEffect(() => {
    const win = window as unknown as { __sedgeRecordingShortcut?: boolean };
    win.__sedgeRecordingShortcut = recordingAction !== null;
    if (!recordingAction) return;

    const onKeyDown = (e: KeyboardEvent) => {
      e.preventDefault();
      e.stopPropagation();
      if (e.key === 'Escape') {
        cancelRecording();
        return;
      }
      // 无修饰键按下 Backspace / Delete 直接禁用当前快捷键
      if (
        (e.key === 'Backspace' || e.key === 'Delete') &&
        !e.ctrlKey &&
        !e.metaKey &&
        !e.altKey &&
        !e.shiftKey
      ) {
        const next: ShortcutOverrides = { ...shortcutOverrides, [recordingAction]: '' };
        setShortcutOverrides(next);
        saveShortcutOverrides(next);
        cancelRecording();
        toast.success(t('settings:shortcuts.disabledToast'));
        return;
      }
      // 纯修饰键按下不报错，实时回显当前按住的修饰键
      if (isModifierOnlyKey(e.key)) {
        setShortcutError(null);
        setShortcutConflict(null);
        setRecordingModifiers(eventToModifierParts(e));
        return;
      }
      const combo = eventToShortcutCombo(e);
      if (!combo) {
        setRecordingModifiers([]);
        setShortcutConflict(null);
        setShortcutError(t('settings:shortcuts.invalidComboError'));
        return;
      }
      // 冲突检测：提供行内一键替换入口
      const conflictDef = SHORTCUT_DEFINITIONS.find(
        (d) => d.id !== recordingAction && effectiveShortcuts[d.id] === combo,
      );
      if (conflictDef) {
        setRecordingModifiers([]);
        setShortcutError(null);
        setShortcutConflict({
          actionId: recordingAction,
          conflictId: conflictDef.id,
          conflictLabel: t(conflictDef.labelKey),
          combo,
        });
        return;
      }
      const targetDef = SHORTCUT_DEFINITIONS.find((d) => d.id === recordingAction);
      const next: ShortcutOverrides = { ...shortcutOverrides };
      if (targetDef && combo === targetDef.defaultCombo) {
        delete next[recordingAction];
      } else {
        next[recordingAction] = combo;
      }
      setShortcutOverrides(next);
      saveShortcutOverrides(next);
      cancelRecording();
      toast.success(t('settings:shortcuts.updatedToast'));
    };

    const onKeyUp = (e: KeyboardEvent) => {
      setRecordingModifiers(eventToModifierParts(e));
    };

    const onBlur = () => {
      setRecordingModifiers([]);
    };

    const onMouseDown = (e: MouseEvent) => {
      const container = recordingContainerRef.current;
      if (container && e.target instanceof Node && container.contains(e.target)) {
        return;
      }
      if (
        e.target instanceof Element &&
        e.target.closest('[data-shortcut-conflict-action="true"]')
      ) {
        return;
      }
      cancelRecording();
    };

    window.addEventListener('keydown', onKeyDown, true);
    window.addEventListener('keyup', onKeyUp, true);
    window.addEventListener('blur', onBlur);
    window.addEventListener('mousedown', onMouseDown, true);
    return () => {
      win.__sedgeRecordingShortcut = false;
      window.removeEventListener('keydown', onKeyDown, true);
      window.removeEventListener('keyup', onKeyUp, true);
      window.removeEventListener('blur', onBlur);
      window.removeEventListener('mousedown', onMouseDown, true);
    };
  }, [recordingAction, shortcutOverrides, effectiveShortcuts, cancelRecording, t]);

  const resetOneShortcut = useCallback(
    (id: ShortcutActionId) => {
      const next: ShortcutOverrides = { ...shortcutOverrides };
      delete next[id];
      setShortcutOverrides(next);
      saveShortcutOverrides(next);
      if (recordingAction === id) cancelRecording();
    },
    [recordingAction, shortcutOverrides, cancelRecording],
  );

  const resetAllShortcuts = useCallback(() => {
    setShortcutOverrides({});
    saveShortcutOverrides({});
    cancelRecording();
    toast.success(t('settings:shortcuts.resetAllToast'));
  }, [cancelRecording, t]);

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
  const [trashQuery, setTrashQuery] = useState('');
  const [settingsQuery, setSettingsQuery] = useState('');
  const contentScrollRef = useRef<HTMLDivElement | null>(null);
  const pendingScrollMatchRef = useRef<string | null>(null);
  const highlightTimerRef = useRef<number | null>(null);

  const filteredSettingsItems = useMemo<ResolvedSettingsSearchEntry[]>(() => {
    const kw = settingsQuery.trim().toLowerCase();
    if (!kw) return [];
    const tokens = kw.split(/\s+/).filter(Boolean);
    const results: ResolvedSettingsSearchEntry[] = [];
    for (const entry of SETTINGS_SEARCH_INDEX) {
      const label = entry.labelKey ? t(entry.labelKey) : (entry.staticLabel ?? '');
      const sectionKey = `settings:nav.${entry.section}`;
      const sectionLabel = t(sectionKey);
      const haystackParts = [
        label,
        sectionLabel,
        i18n.t(sectionKey, { lng: 'zh-CN' }),
        i18n.t(sectionKey, { lng: 'en-US' }),
        entry.keywords,
      ];
      if (entry.labelKey) {
        haystackParts.push(
          i18n.t(entry.labelKey, { lng: 'zh-CN' }),
          i18n.t(entry.labelKey, { lng: 'en-US' }),
        );
      }
      if (entry.descKey) {
        haystackParts.push(
          i18n.t(entry.descKey, { lng: 'zh-CN' }),
          i18n.t(entry.descKey, { lng: 'en-US' }),
        );
      }
      const haystack = haystackParts.join(' ').toLowerCase();
      if (tokens.every((token) => haystack.includes(token))) {
        results.push({
          id: entry.id,
          section: entry.section,
          sectionLabel,
          label,
          matchText: label,
        });
      }
    }
    return results;
  }, [settingsQuery, t]);

  const scrollAndHighlightSetting = useCallback((matchText: string) => {
    const container = contentScrollRef.current;
    if (!container) return;
    const rows = Array.from(container.querySelectorAll<HTMLElement>('[data-settings-row]'));
    const target = rows.find((row) => row.textContent?.includes(matchText));
    if (!target) {
      container.scrollTo({ top: 0, behavior: 'smooth' });
      return;
    }
    target.scrollIntoView({ behavior: 'smooth', block: 'center' });
    if (highlightTimerRef.current !== null) {
      window.clearTimeout(highlightTimerRef.current);
    }
    rows.forEach((r) => r.classList.remove('bg-[var(--accent-soft)]'));
    target.classList.add('bg-[var(--accent-soft)]');
    highlightTimerRef.current = window.setTimeout(() => {
      target.classList.remove('bg-[var(--accent-soft)]');
      highlightTimerRef.current = null;
    }, 1400);
  }, []);

  const handleSelectSection = useCallback((sectionId: SettingsSectionId) => {
    setSelectedSection(sectionId);
    if (sectionId === 'trash') {
      setVisibleTrashCount(TRASH_INITIAL_BATCH);
    }
    startSectionTransition(() => {
      setActiveSection(sectionId);
    });
  }, []);

  const handleSelectSearchEntry = useCallback(
    (entry: ResolvedSettingsSearchEntry) => {
      if (activeSection === entry.section) {
        pendingScrollMatchRef.current = null;
        scrollAndHighlightSetting(entry.matchText);
      } else {
        pendingScrollMatchRef.current = entry.matchText;
        handleSelectSection(entry.section);
      }
    },
    [activeSection, handleSelectSection, scrollAndHighlightSetting]
  );

  useEffect(() => {
    const pending = pendingScrollMatchRef.current;
    if (!pending) return;
    pendingScrollMatchRef.current = null;
    const rafId = window.requestAnimationFrame(() => {
      scrollAndHighlightSetting(pending);
    });
    return () => window.cancelAnimationFrame(rafId);
  }, [activeSection, scrollAndHighlightSetting]);

  useEffect(() => {
    if (!open) {
      setSettingsQuery('');
      pendingScrollMatchRef.current = null;
      if (highlightTimerRef.current !== null) {
        window.clearTimeout(highlightTimerRef.current);
        highlightTimerRef.current = null;
      }
    }
  }, [open]);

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

  const formattedTrashItems = useMemo<FormattedTrashItem[]>(() => {
    if (activeSection !== 'trash' || trashItems.length === 0) return [];
    const nowMs = Date.now();
    const cleanupWindowMs = trashAutoCleanupDays * 24 * 60 * 60 * 1000;
    const keyword = trashQuery.trim().toLowerCase();
    return trashItems
      .filter((item) => {
        if (!keyword) return true;
        return (
          item.fileName.toLowerCase().includes(keyword) ||
          item.originalRelativePath.toLowerCase().includes(keyword)
        );
      })
      .map((item) => {
        const remainingDays =
          trashAutoCleanupDays > 0 && item.deletedAtMs
            ? Math.max(
                0,
                Math.ceil((item.deletedAtMs + cleanupWindowMs - nowMs) / (24 * 60 * 60 * 1000))
              )
            : null;
        const normalized = item.originalRelativePath.replace(/\\/g, '/');
        const parts = normalized.split('/');
        const folder = parts.length > 1 ? parts[parts.length - 2]! : t('settings:trash.rootFolder');
        const remainingLabel =
          remainingDays !== null
            ? remainingDays === 0
              ? t('settings:trash.expiringSoon')
              : t('settings:trash.daysRemaining', { days: remainingDays })
            : '—';
        return { item, folder, remainingLabel };
      });
  }, [activeSection, trashItems, trashAutoCleanupDays, trashQuery, t]);

  // 回收站列表分批渐进加载：滚动接近底部时自动追加，避免一次性挂载大量 DOM
  useEffect(() => {
    if (!open || activeSection !== 'trash') return;
    if (visibleTrashCount >= formattedTrashItems.length) return;
    const sentinel = trashSentinelRef.current;
    if (!sentinel || typeof IntersectionObserver === 'undefined') return;
    const observer = new IntersectionObserver(
      (entries) => {
        if (entries.some((entry) => entry.isIntersecting)) {
          setVisibleTrashCount((prev) =>
            Math.min(formattedTrashItems.length, prev + TRASH_LOAD_STEP)
          );
        }
      },
      { rootMargin: '200px' }
    );
    observer.observe(sentinel);
    return () => observer.disconnect();
  }, [open, activeSection, visibleTrashCount, formattedTrashItems.length]);

  const handleRestoreTrash = useCallback(
    (trashId: string) => {
      void restoreTrashItem(trashId).then(() => {
        toast.success(t('settings:trash.restoredToast'));
      });
    },
    [restoreTrashItem, t]
  );

  const handleDeleteTrash = useCallback(
    (trashId: string) => {
      void permanentlyDeleteTrashItem(trashId).then(() => {
        toast.success(t('settings:trash.deletedToast'));
      });
    },
    [permanentlyDeleteTrashItem, t]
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

  const backdropMouseDownRef = useRef(false);

  useEffect(() => {
    if (!open) return;
    const onKeyDown = (e: KeyboardEvent) => {
      if (e.key !== 'Escape' || e.defaultPrevented) return;
      if (document.querySelector('[data-radix-dialog-content]')) return;
      if (settingsQuery.trim()) {
        setSettingsQuery('');
        return;
      }
      onClose();
    };
    window.addEventListener('keydown', onKeyDown);
    return () => window.removeEventListener('keydown', onKeyDown);
  }, [open, onClose, settingsQuery]);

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
    const onFocusModesChanged = (e: Event) => {
      const detail = (
        e as CustomEvent<{
          typewriterMode?: boolean;
          focusParagraphMode?: boolean;
          smoothCaret?: boolean;
        }>
      ).detail;
      if (
        typeof detail?.typewriterMode !== 'boolean' &&
        typeof detail?.focusParagraphMode !== 'boolean' &&
        typeof detail?.smoothCaret !== 'boolean'
      ) {
        return;
      }
      setUiTypo((prev) => ({
        ...prev,
        ...(typeof detail.typewriterMode === 'boolean'
          ? { typewriterMode: detail.typewriterMode }
          : {}),
        ...(typeof detail.focusParagraphMode === 'boolean'
          ? { focusParagraphMode: detail.focusParagraphMode }
          : {}),
        ...(typeof detail.smoothCaret === 'boolean'
          ? { smoothCaret: detail.smoothCaret }
          : {}),
      }));
    };
    window.addEventListener('sedge:editor-focus-modes-changed', onFocusModesChanged);
    return () => {
      window.removeEventListener('sedge:doc-appearance-changed', onAppearanceChanged);
      window.removeEventListener('sedge:editor-focus-modes-changed', onFocusModesChanged);
    };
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

  const {
    preference: localePreference,
    setLocalePreference,
    pseudoAvailable,
  } = useLocale();

  const themeSegmentOptions = useMemo<Array<{ value: AppThemeMode; label: string }>>(
    () => [
      { value: 'system', label: t('settings:appearance.theme.system') },
      { value: 'light', label: t('settings:appearance.theme.light') },
      { value: 'dark', label: t('settings:appearance.theme.dark') },
    ],
    [t],
  );

  const uiSizeOptions = useMemo(
    () => UI_SIZE_OPTIONS.map((opt) => ({ value: opt.value, label: t(opt.labelKey) })),
    [t],
  );

  const languageOptions = useMemo(() => {
    const opts: Array<{ value: LocalePreference; label: string }> = [
      { value: 'system', label: t('settings:language.system') },
      { value: 'zh-CN', label: t('settings:language.zhCN') },
      { value: 'en-US', label: t('settings:language.enUS') },
    ];
    if (pseudoAvailable) {
      opts.push({ value: 'pseudo', label: t('settings:language.pseudo') });
    }
    return opts;
  }, [pseudoAvailable, t]);

  if (!open) return null;

  const updateUiTypo = (patch: Partial<UiTypographySettings>) => {
    const next = { ...uiTypo, ...patch };
    setUiTypo(next);
    applyUiTypographySettings(next);
  };

  // 将当前字号映射到「小 / 标准 / 大」三档展示
  const activeSizeBucket = uiTypo.fontSize <= 15 ? 15 : uiTypo.fontSize >= 18 ? 18 : 16;

  return (
    <div
      className="fixed inset-0 z-[var(--z-modal)] flex items-center justify-center bg-[var(--backdrop-overlay)] p-6"
      onMouseDown={(e) => {
        backdropMouseDownRef.current = e.target === e.currentTarget;
      }}
      onClick={(e) => {
        if (backdropMouseDownRef.current && e.target === e.currentTarget) {
          onClose();
        }
        backdropMouseDownRef.current = false;
      }}
    >
      <div
        role="dialog"
        aria-modal="true"
        aria-label={t('settings:title')}
        className="sedge-settings-enter sedge-app-shell relative flex h-[min(780px,calc(100vh-48px))] w-[min(1040px,calc(100vw-48px))] min-h-0 overflow-hidden rounded-[var(--radius-xl)] border border-[var(--border-default)] shadow-[var(--shadow-xl)]"
      >
        <button
          type="button"
          onClick={onClose}
          title={t('settings:closeWithEsc')}
          aria-label={t('common:actions.close')}
          className="absolute right-3.5 top-3.5 z-10 rounded-[var(--radius-sm)] p-1 text-[var(--fg-muted)] transition-colors duration-[var(--duration-fast)] hover:bg-[var(--bg-hover)] hover:text-[var(--fg-primary)] cursor-pointer"
        >
          <X className="h-4 w-4" strokeWidth={1.75} />
        </button>

        {/* 左侧实色设置导航栏（保持既有 244px 宽度与视觉风格） */}
        <aside className="flex w-[244px] shrink-0 flex-col border-r border-[var(--border-subtle)] bg-[var(--bg-sidebar)] px-3 py-4">
          <div className="mb-3 flex items-center px-2.5">
            <span className="select-none text-[0.9375rem] font-semibold text-[var(--fg-primary)]">
              {t('settings:title')}
            </span>
          </div>

          <div className="relative mb-3 flex items-center">
            <Search className="pointer-events-none absolute left-2.5 h-3.5 w-3.5 text-[var(--fg-muted)]" />
            <input
              type="text"
              value={settingsQuery}
              onChange={(e) => setSettingsQuery(e.target.value)}
              onKeyDown={(e) => {
                if (e.key === 'Enter' && filteredSettingsItems.length > 0) {
                  e.preventDefault();
                  handleSelectSearchEntry(filteredSettingsItems[0]!);
                }
              }}
              placeholder={t('settings:search.placeholder')}
              aria-label={t('settings:search.ariaLabel')}
              className="h-8 w-full rounded-lg border border-[var(--border-default)] bg-[var(--bg-surface)] pl-8 pr-7 text-[12.5px] text-[var(--fg-primary)] placeholder:text-[var(--fg-muted)]/75 outline-none transition-colors focus:border-[var(--accent)]"
            />
            {settingsQuery && (
              <button
                type="button"
                onClick={() => setSettingsQuery('')}
                title={t('settings:search.clear')}
                aria-label={t('settings:search.clear')}
                className="absolute right-1.5 flex h-5 w-5 items-center justify-center rounded text-[var(--fg-muted)] transition-colors hover:bg-[var(--bg-hover)] hover:text-[var(--fg-primary)] cursor-pointer"
              >
                <X className="h-3 w-3" />
              </button>
            )}
          </div>

          <nav className="sedge-scroll flex-1 space-y-0.5 overflow-y-auto">
            {settingsQuery.trim() ? (
              filteredSettingsItems.length > 0 ? (
                filteredSettingsItems.map((entry) => (
                  <button
                    key={entry.id}
                    type="button"
                    onClick={() => handleSelectSearchEntry(entry)}
                    className="flex w-full items-center justify-between gap-2 rounded-lg px-2.5 py-2 text-left text-sm text-[var(--fg-secondary)] transition-colors hover:bg-[var(--bg-hover)] hover:text-[var(--fg-primary)] cursor-pointer"
                  >
                    <span className="min-w-0 truncate text-[13px] font-medium text-[var(--fg-primary)]">
                      {entry.label}
                    </span>
                    <span className="shrink-0 rounded bg-[var(--bg-active)] px-1.5 py-0.5 text-[11px] text-[var(--fg-muted)]">
                      {entry.sectionLabel}
                    </span>
                  </button>
                ))
              ) : (
                <div className="px-2.5 py-6 text-center text-xs text-[var(--fg-muted)]">
                  {t('settings:search.empty')}
                </div>
              )
            ) : (
              SETTINGS_NAV.map((item) => {
                const Icon = item.icon;
                const active = selectedSection === item.id;
                const navLabel = t(`settings:nav.${item.id}`);
                return (
                  <button
                    key={item.id}
                    type="button"
                    title={navLabel}
                    onClick={() => handleSelectSection(item.id)}
                    className={`flex w-full min-w-0 items-center gap-2.5 rounded-lg px-2.5 py-2 text-left text-sm transition-colors cursor-pointer ${
                      active
                        ? 'bg-[var(--bg-active)] font-medium text-[var(--fg-primary)]'
                        : 'text-[var(--fg-secondary)] hover:bg-[var(--bg-hover)] hover:text-[var(--fg-primary)]'
                    }`}
                  >
                    <Icon className="h-4 w-4 shrink-0 text-[var(--sidebar-icon)]" />
                    <span className="min-w-0 flex-1 truncate">{navLabel}</span>
                    {item.id === 'trash' && trashItems.length > 0 && (
                      <span className="shrink-0 rounded-full bg-[var(--bg-active)] px-1.5 py-0.5 text-xs font-medium tabular-nums text-[var(--fg-muted)]">
                        {trashItems.length}
                      </span>
                    )}
                  </button>
                );
              })
            )}
          </nav>
        </aside>

        {/* 右侧大留白卡片式设置详情区（纯净 surface 主底板 + 柔和微灰分组卡片，与左侧导航拉开层级） */}
        <div className="flex min-w-0 flex-1 flex-col bg-[var(--bg-surface)]">
          <div
            ref={contentScrollRef}
            className="sedge-scroll flex-1 overflow-y-auto px-6 pb-8 pt-7 lg:px-10"
          >
          <div className="mx-auto max-w-[680px]">
          {/* 1. 通用 */}
          {activeSection === 'general' && (
            <>
              <h1 className="mb-6 text-[1.375rem] font-bold tracking-tight text-[var(--fg-primary)]">
                {t('settings:nav.general')}
              </h1>

              <h2 className="mb-2.5 text-[0.8125rem] font-semibold text-[var(--fg-primary)]">
                {t('settings:general.sections.basic')}
              </h2>
              <SettingsCard>
                <SettingsRow
                  title={t('settings:general.startupOpen.title')}
                  description={t('settings:general.startupOpen.description')}
                >
                  <SettingsSelect<StartupOpenModeId>
                    value={uiTypo.startupOpenMode ?? 'last-doc'}
                    options={[
                      { value: 'last-doc', label: t('settings:general.startupOpen.lastDoc') },
                      { value: 'folder', label: t('settings:general.startupOpen.folder') },
                      { value: 'new-doc', label: t('settings:general.startupOpen.newDoc') },
                    ]}
                    onChange={(startupOpenMode) => updateUiTypo({ startupOpenMode })}
                  />
                </SettingsRow>

                <SettingsRow
                  title={t('settings:general.closeBehavior.title')}
                  description={t('settings:general.closeBehavior.description')}
                >
                  <SegmentedControl
                    value={uiTypo.closeBehavior ?? 'tray'}
                    options={[
                      { value: 'tray' as CloseBehaviorId, label: t('settings:general.closeBehavior.tray') },
                      { value: 'quit' as CloseBehaviorId, label: t('settings:general.closeBehavior.quit') },
                    ]}
                    onChange={(closeBehavior) => {
                      updateUiTypo({ closeBehavior });
                      if (isTauriRuntime()) {
                        void setAppBehaviorSettings({
                          closeBehavior,
                          startMinimizedToTray: uiTypo.startMinimizedToTray === true,
                        }).catch((e) =>
                          toast.error(t('settings:general.closeBehavior.saveFailed', { error: String(e) }))
                        );
                      }
                    }}
                  />
                </SettingsRow>

                <SettingsRow
                  title={t('settings:general.autoLaunch.title')}
                  description={t('settings:general.autoLaunch.description')}
                >
                  <SettingsSwitch
                    checked={uiTypo.autoLaunch === true}
                    onChange={(autoLaunch) => {
                      updateUiTypo({ autoLaunch });
                      if (isTauriRuntime()) {
                        void setAutoLaunchEnabled(autoLaunch)
                          .then(() =>
                            toast.success(
                              autoLaunch
                                ? t('settings:general.autoLaunch.enabledToast')
                                : t('settings:general.autoLaunch.disabledToast')
                            )
                          )
                          .catch((e) => {
                            updateUiTypo({ autoLaunch: !autoLaunch });
                            toast.error(
                              t('settings:general.autoLaunch.saveFailed', { error: String(e) })
                            );
                          });
                      }
                    }}
                    ariaLabel={t('settings:general.autoLaunch.title')}
                  />
                </SettingsRow>

                <SettingsRow
                  title={t('settings:general.startMinimizedToTray.title')}
                  description={t('settings:general.startMinimizedToTray.description')}
                >
                  <SettingsSwitch
                    checked={uiTypo.startMinimizedToTray === true}
                    onChange={(startMinimizedToTray) => {
                      updateUiTypo({ startMinimizedToTray });
                      if (isTauriRuntime()) {
                        void setAppBehaviorSettings({
                          closeBehavior: uiTypo.closeBehavior ?? 'tray',
                          startMinimizedToTray,
                        }).catch((e) =>
                          toast.error(
                            t('settings:general.startMinimizedToTray.saveFailed', { error: String(e) })
                          )
                        );
                      }
                    }}
                    ariaLabel={t('settings:general.startMinimizedToTray.title')}
                  />
                </SettingsRow>
              </SettingsCard>

              <h2 className="mb-2.5 mt-7 text-[0.8125rem] font-semibold text-[var(--fg-primary)]">
                {t('settings:general.sections.workspace')}
              </h2>
              <SettingsCard>
                <SettingsRow
                  title={t('settings:general.workspaceDir.title')}
                  description={
                    isTauriRuntime()
                      ? `${config?.name ?? t('settings:general.workspaceDir.defaultName')} · ${rootPath}`
                      : t('settings:general.workspaceDir.browserPreviewDesc')
                  }
                >
                  {isTauriRuntime() ? (
                    <SettingsActionButton
                      onClick={() => {
                        onClose();
                        void pickAndOpenWorkspace();
                      }}
                    >
                      {t('settings:general.workspaceDir.switchButton')}
                    </SettingsActionButton>
                  ) : (
                    <span className="text-xs text-[var(--fg-muted)]">
                      {t('settings:general.workspaceDir.previewBadge')}
                    </span>
                  )}
                </SettingsRow>

                <SettingsRow
                  title={t('settings:general.sqliteIndex.title')}
                  description={t('settings:general.sqliteIndex.description', {
                    tokenizer: indexStatus?.tokenizerName ?? t('settings:general.sqliteIndex.initializing'),
                    count: indexStatus?.indexedDocumentCount ?? 0,
                  })}
                >
                  <SettingsActionButton onClick={onRebuildIndex}>
                    <RefreshCw className="h-3.5 w-3.5 text-[var(--fg-muted)]" />
                    {t('settings:general.sqliteIndex.rebuildButton')}
                  </SettingsActionButton>
                </SettingsRow>
              </SettingsCard>

              <h2 className="mb-2.5 mt-7 text-[0.8125rem] font-semibold text-[var(--fg-primary)]">
                {t('settings:general.sections.data')}
              </h2>
              <SettingsCard>
                <SettingsRow
                  title={t('settings:general.assets.title')}
                  description={t('settings:general.assets.description', { count: assets.length })}
                >
                  <SettingsActionButton onClick={onOpenAssets}>
                    {t('settings:general.assets.manageButton')}
                  </SettingsActionButton>
                </SettingsRow>
              </SettingsCard>

              <h2 className="mb-2.5 mt-7 text-[0.8125rem] font-semibold text-[var(--fg-primary)]">
                {t('settings:general.sections.printExport')}
              </h2>
              <SettingsCard>
                <SettingsRow
                  title={t('settings:general.printTableAllowSplit.title')}
                  description={t('settings:general.printTableAllowSplit.description')}
                >
                  <SettingsSwitch
                    checked={uiTypo.printTableAllowSplit !== false}
                    onChange={(printTableAllowSplit) => updateUiTypo({ printTableAllowSplit })}
                    ariaLabel={t('settings:general.printTableAllowSplit.title')}
                  />
                </SettingsRow>

                <SettingsRow
                  title={t('settings:general.printTableRepeatHeader.title')}
                  description={t('settings:general.printTableRepeatHeader.description')}
                >
                  <SettingsSwitch
                    checked={uiTypo.printTableRepeatHeader !== false}
                    disabled={uiTypo.printTableAllowSplit === false}
                    onChange={(printTableRepeatHeader) => updateUiTypo({ printTableRepeatHeader })}
                    ariaLabel={t('settings:general.printTableRepeatHeader.title')}
                  />
                </SettingsRow>

                <SettingsRow
                  title={t('settings:general.printCodeBlockAllowSplit.title')}
                  description={t('settings:general.printCodeBlockAllowSplit.description')}
                >
                  <SettingsSwitch
                    checked={uiTypo.printCodeBlockAllowSplit !== false}
                    onChange={(printCodeBlockAllowSplit) =>
                      updateUiTypo({ printCodeBlockAllowSplit })
                    }
                    ariaLabel={t('settings:general.printCodeBlockAllowSplit.title')}
                  />
                </SettingsRow>
              </SettingsCard>
            </>
          )}

          {/* 同步 */}
          {activeSection === 'sync' && (
            <>
              <h1 className="mb-6 text-[1.375rem] font-bold tracking-tight text-[var(--fg-primary)]">
                {t('settings:nav.sync')}
              </h1>
              <SyncBackupPanel active defaultTab="sync" />
            </>
          )}

          {/* 2. 外观 */}
          {activeSection === 'appearance' && (
            <>
              <h1 className="mb-6 text-[1.375rem] font-bold tracking-tight text-[var(--fg-primary)]">
                {t('settings:nav.appearance')}
              </h1>

              <h2 className="mb-2.5 text-[0.8125rem] font-semibold text-[var(--fg-primary)]">
                {t('settings:appearance.sections.interface')}
              </h2>
              <SettingsCard>
                <SettingsRow
                  title={t('settings:language.title')}
                  description={t('settings:language.description')}
                >
                  <SettingsSelect<LocalePreference>
                    value={localePreference}
                    options={languageOptions}
                    onChange={(nextLocale) => {
                      setLocalePreference(nextLocale);
                      const matched = languageOptions.find((o) => o.value === nextLocale);
                      toast.success(
                        t('settings:language.changedToast', {
                          language: matched?.label ?? nextLocale,
                        })
                      );
                    }}
                  />
                </SettingsRow>

                <SettingsRow title={t('settings:appearance.theme.title')}>
                  <SegmentedControl
                    value={appThemeMode}
                    options={themeSegmentOptions}
                    onChange={(mode) => setAppThemeMode(mode)}
                  />
                </SettingsRow>

                <SettingsRow
                  title={t('settings:appearance.accentColor.title')}
                  description={t('settings:appearance.accentColor.description')}
                >
                  <div
                    className="flex items-center gap-2"
                    role="radiogroup"
                    aria-label={t('settings:appearance.accentColor.ariaLabel')}
                  >
                    {UI_ACCENT_COLOR_PRESETS.map((preset) => {
                      const active = (uiTypo.accentColor ?? 'black') === preset.id;
                      const swatch =
                        resolvedAppColorScheme === 'dark' ? preset.swatchDark : preset.swatchLight;
                      const presetLabel = t(preset.labelKey);
                      return (
                        <button
                          key={preset.id}
                          type="button"
                          role="radio"
                          aria-checked={active}
                          aria-label={presetLabel}
                          title={presetLabel}
                          onClick={() => updateUiTypo({ accentColor: preset.id })}
                          className={`flex h-6 w-6 cursor-pointer items-center justify-center rounded-full border transition-all ${
                            active
                              ? 'border-[var(--fg-primary)] scale-110 shadow-xs'
                              : 'border-transparent hover:scale-105'
                          }`}
                        >
                          <span
                            className="h-4 w-4 rounded-full border border-black/10 dark:border-white/15"
                            style={{ backgroundColor: swatch }}
                          />
                        </button>
                      );
                    })}
                  </div>
                </SettingsRow>

                <SettingsRow
                  title={t('settings:appearance.windowTransparency.title')}
                  description={t('settings:appearance.windowTransparency.description')}
                >
                  <SettingsSwitch
                    checked={uiTypo.windowTransparency !== false}
                    onChange={(checked) => updateUiTypo({ windowTransparency: checked })}
                    ariaLabel={t('settings:appearance.windowTransparency.ariaLabel')}
                  />
                </SettingsRow>

                <SettingsRow
                  title={t('settings:appearance.emojiStyle.title')}
                  description={t('settings:appearance.emojiStyle.description')}
                >
                  <SegmentedControl
                    value={uiTypo.emojiStyle ?? 'fluent'}
                    options={[
                      { value: 'fluent' as EmojiStyleId, label: t('settings:appearance.emojiStyle.fluent') },
                      { value: 'system' as EmojiStyleId, label: t('settings:appearance.emojiStyle.system') },
                    ]}
                    onChange={(emojiStyle) => updateUiTypo({ emojiStyle })}
                  />
                </SettingsRow>

                <SettingsRow
                  title={t('settings:appearance.uiFont.title')}
                  description={t('settings:appearance.uiFont.description')}
                >
                  <FontPicker
                    sampleKind="ui"
                    presets={UI_FONT_PRESETS.map((p) => ({
                      id: p.id,
                      label: t(p.labelKey),
                      stack: p.stack,
                    }))}
                    value={{
                      presetId: uiTypo.fontPreset,
                      customFamily: uiTypo.fontFamilyCustom,
                    }}
                    onChange={(next) =>
                      updateUiTypo({
                        fontPreset: next.presetId as UiFontPresetId,
                        fontFamilyCustom: next.customFamily ?? '',
                      })
                    }
                  />
                </SettingsRow>

                <SettingsRow title={t('settings:appearance.uiSize.title')}>
                  <SegmentedControl
                    value={activeSizeBucket}
                    options={uiSizeOptions}
                    onChange={(fontSize) => updateUiTypo({ fontSize })}
                  />
                </SettingsRow>

                <SettingsRow
                  title={t('settings:appearance.treeIndentGuides.title')}
                  description={t('settings:appearance.treeIndentGuides.description')}
                >
                  <SettingsSwitch
                    checked={uiTypo.showTreeIndentGuides === true}
                    onChange={(showTreeIndentGuides) => updateUiTypo({ showTreeIndentGuides })}
                    ariaLabel={t('settings:appearance.treeIndentGuides.title')}
                  />
                </SettingsRow>
              </SettingsCard>

              <h2 className="mb-2.5 mt-7 text-[0.8125rem] font-semibold text-[var(--fg-primary)]">
                {t('settings:appearance.sections.document')}
              </h2>
              <SettingsCard>
                <SettingsRow
                  title={
                    <span className="inline-flex items-center gap-2">
                      <span>{t('settings:appearance.docTheme.title')}</span>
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
                  description={t('settings:appearance.docTheme.description')}
                >
                  <SettingsSelect
                    value={activeDocThemeId}
                    options={allDocumentThemes.map((theme) => ({ value: theme.id, label: theme.name }))}
                    onChange={(themeId) => {
                      const picked = allDocumentThemes.find((theme) => theme.id === themeId);
                      void setWorkspaceDefaultDocumentTheme(themeId).then(() => {
                        if (picked) onDocumentThemeChanged?.(picked.name);
                      });
                    }}
                  />
                </SettingsRow>

                <SettingsRow
                  title={t('settings:appearance.docFont.title')}
                  description={t('settings:appearance.docFont.description')}
                >
                  <FontPicker
                    sampleKind="doc"
                    presets={DOC_FONT_PRESETS.map((p) => ({
                      id: p.id,
                      label: t(p.labelKey),
                      stack: p.stack,
                    }))}
                    value={{
                      presetId: uiTypo.docFontPreset ?? 'theme',
                      customFamily: uiTypo.docFontFamilyCustom,
                    }}
                    onChange={(next) =>
                      updateUiTypo({
                        docFontPreset: next.presetId as DocFontPresetId,
                        docFontFamilyCustom: next.customFamily ?? '',
                      })
                    }
                  />
                </SettingsRow>

                <SettingsRow
                  title={t('settings:appearance.codeFont.title')}
                  description={t('settings:appearance.codeFont.description')}
                >
                  <FontPicker
                    sampleKind="code"
                    presets={CODE_FONT_PRESETS.map((p) => ({
                      id: p.id,
                      label: t(p.labelKey),
                      stack: p.stack,
                    }))}
                    value={{
                      presetId: uiTypo.codeFontPreset ?? 'theme',
                      customFamily: uiTypo.codeFontFamilyCustom,
                    }}
                    onChange={(next) =>
                      updateUiTypo({
                        codeFontPreset: next.presetId as CodeFontPresetId,
                        codeFontFamilyCustom: next.customFamily ?? '',
                      })
                    }
                  />
                </SettingsRow>

                <SettingsRow title={t('settings:appearance.docFontSize.title')}>
                  <div className="flex flex-wrap items-center gap-2">
                    <SettingsSelect<DocFontSizePresetId>
                      value={uiTypo.docFontSizePreset ?? 'standard'}
                      options={[
                        { value: 'small', label: t('settings:appearance.docFontSize.small') },
                        { value: 'standard', label: t('settings:appearance.docFontSize.standard') },
                        { value: 'large', label: t('settings:appearance.docFontSize.large') },
                        { value: 'xlarge', label: t('settings:appearance.docFontSize.xlarge') },
                        { value: 'custom', label: t('settings:appearance.docFontSize.custom') },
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
                  title={t('settings:appearance.docLineHeight.title')}
                  description={t('settings:appearance.docLineHeight.description')}
                >
                  <div className="flex flex-wrap items-center gap-2">
                    <SettingsSelect<DocLineHeightPresetId>
                      value={uiTypo.docLineHeightPreset ?? 'standard'}
                      options={[
                        { value: 'compact', label: t('settings:appearance.docLineHeight.compact') },
                        { value: 'standard', label: t('settings:appearance.docLineHeight.standard') },
                        { value: 'relaxed', label: t('settings:appearance.docLineHeight.relaxed') },
                        { value: 'custom', label: t('settings:appearance.docLineHeight.custom') },
                      ]}
                      onChange={(docLineHeightPreset) => updateUiTypo({ docLineHeightPreset })}
                    />
                    {(uiTypo.docLineHeightPreset ?? 'standard') === 'custom' && (
                      <input
                        type="number"
                        min={1.1}
                        max={2.8}
                        step={0.05}
                        value={uiTypo.docLineHeightCustom ?? 1.75}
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
                  title={t('settings:appearance.docParagraphSpacing.title')}
                  description={t('settings:appearance.docParagraphSpacing.description')}
                >
                  <div className="flex flex-wrap items-center gap-2">
                    <SettingsSelect<DocParagraphSpacingPresetId>
                      value={uiTypo.docParagraphSpacingPreset ?? 'standard'}
                      options={[
                        { value: 'compact', label: t('settings:appearance.docParagraphSpacing.compact') },
                        { value: 'standard', label: t('settings:appearance.docParagraphSpacing.standard') },
                        { value: 'relaxed', label: t('settings:appearance.docParagraphSpacing.relaxed') },
                        { value: 'custom', label: t('settings:appearance.docParagraphSpacing.custom') },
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
                  title={t('settings:appearance.docPageWidth.title')}
                  description={t('settings:appearance.docPageWidth.description')}
                >
                  <SegmentedControl
                    value={uiTypo.docPageWidth ?? 'standard'}
                    options={[
                      { value: 'standard' as DocPageWidthId, label: t('settings:appearance.docPageWidth.standard') },
                      { value: 'wide' as DocPageWidthId, label: t('settings:appearance.docPageWidth.wide') },
                      { value: 'full' as DocPageWidthId, label: t('settings:appearance.docPageWidth.full') },
                    ]}
                    onChange={(docPageWidth) => updateUiTypo({ docPageWidth })}
                  />
                </SettingsRow>

                <SettingsRow
                  title={t('settings:appearance.docTitleStyle.title')}
                  description={t('settings:appearance.docTitleStyle.description')}
                >
                  <SegmentedControl
                    value={uiTypo.docTitleStyle ?? 'standard'}
                    options={[
                      { value: 'standard' as DocTitleStyleId, label: t('settings:appearance.docTitleStyle.standard') },
                      { value: 'small' as DocTitleStyleId, label: t('settings:appearance.docTitleStyle.small') },
                      { value: 'hidden' as DocTitleStyleId, label: t('settings:appearance.docTitleStyle.hidden') },
                    ]}
                    onChange={(docTitleStyle) => updateUiTypo({ docTitleStyle })}
                  />
                </SettingsRow>

                <SettingsRow
                  title={t('settings:appearance.docInfoCreated.title')}
                  description={t('settings:appearance.docInfoCreated.description')}
                >
                  <SettingsSwitch
                    checked={uiTypo.docInfoShowCreated === true}
                    onChange={(docInfoShowCreated) =>
                      updateUiTypo({
                        docInfoShowCreated,
                        showDocInfo:
                          docInfoShowCreated || uiTypo.docInfoShowUpdated !== false,
                      })
                    }
                    ariaLabel={t('settings:appearance.docInfoCreated.title')}
                  />
                </SettingsRow>

                <SettingsRow
                  title={t('settings:appearance.docInfoUpdated.title')}
                  description={t('settings:appearance.docInfoUpdated.description')}
                >
                  <SettingsSwitch
                    checked={uiTypo.docInfoShowUpdated !== false}
                    onChange={(docInfoShowUpdated) =>
                      updateUiTypo({
                        docInfoShowUpdated,
                        showDocInfo:
                          uiTypo.docInfoShowCreated === true || docInfoShowUpdated,
                      })
                    }
                    ariaLabel={t('settings:appearance.docInfoUpdated.title')}
                  />
                </SettingsRow>

                <SettingsRow
                  title={t('settings:appearance.docProperties.title')}
                  description={t('settings:appearance.docProperties.description')}
                >
                  <SettingsSwitch
                    checked={uiTypo.showDocProperties === true}
                    onChange={(showDocProperties) => updateUiTypo({ showDocProperties })}
                    ariaLabel={t('settings:appearance.docProperties.ariaLabel')}
                  />
                </SettingsRow>

                <SettingsRow
                  title={t('settings:appearance.docOutline.title')}
                  description={t('settings:appearance.docOutline.description')}
                >
                  <SegmentedControl
                    value={uiTypo.docOutlinePosition ?? 'left'}
                    options={[
                      { value: 'left' as DocOutlinePositionId, label: t('settings:appearance.docOutline.left') },
                      { value: 'right' as DocOutlinePositionId, label: t('settings:appearance.docOutline.right') },
                      { value: 'off' as DocOutlinePositionId, label: t('settings:appearance.docOutline.off') },
                    ]}
                    onChange={(docOutlinePosition) => updateUiTypo({ docOutlinePosition })}
                  />
                </SettingsRow>

                <SettingsRow
                  title={t('settings:appearance.tableStickyHeader.title')}
                  description={t('settings:appearance.tableStickyHeader.description')}
                >
                  <SettingsSwitch
                    checked={uiTypo.tableStickyHeader !== false}
                    onChange={(tableStickyHeader) => updateUiTypo({ tableStickyHeader })}
                    ariaLabel={t('settings:appearance.tableStickyHeader.title')}
                  />
                </SettingsRow>
              </SettingsCard>

              <h2 className="mb-2.5 mt-7 text-[0.8125rem] font-semibold text-[var(--fg-primary)]">
                {t('settings:appearance.sections.board')}
              </h2>
              <SettingsCard>
                <SettingsRow
                  title={t('settings:appearance.boardToolbar.title')}
                  description={t('settings:appearance.boardToolbar.description')}
                >
                  <SegmentedControl
                    value={uiTypo.boardToolbarPosition ?? 'left'}
                    options={[
                      { value: 'left' as BoardToolbarPositionId, label: t('settings:appearance.boardToolbar.left') },
                      { value: 'bottom' as BoardToolbarPositionId, label: t('settings:appearance.boardToolbar.bottom') },
                    ]}
                    onChange={(boardToolbarPosition) => updateUiTypo({ boardToolbarPosition })}
                  />
                </SettingsRow>
              </SettingsCard>
            </>
          )}

          {/* 3. 编辑 */}
          {activeSection === 'editor' && (
            <>
              <h1 className="mb-6 text-[1.375rem] font-bold tracking-tight text-[var(--fg-primary)]">
                {t('settings:nav.editor')}
              </h1>

              <h2 className="mb-2.5 text-[0.8125rem] font-semibold text-[var(--fg-primary)]">
                {t('settings:editor.sections.basic')}
              </h2>
              <SettingsCard>
                <SettingsRow
                  title={t('settings:editor.linkFormat.title')}
                  description={t('settings:editor.linkFormat.description')}
                >
                  <SegmentedControl
                    value={linkFormat}
                    options={[
                      { value: 'relative-markdown', label: t('settings:editor.linkFormat.relativeMarkdown') },
                      { value: 'wikilink', label: t('settings:editor.linkFormat.wikilink') },
                    ]}
                    onChange={(next) => {
                      void setPreferredLinkFormat(next).then(() => {
                        onPreferredLinkFormatChanged?.(next);
                      });
                    }}
                  />
                </SettingsRow>

                <SettingsRow
                  title={t('settings:editor.clickBottomNewline.title')}
                  description={t('settings:editor.clickBottomNewline.description')}
                >
                  <span className="rounded-md bg-[var(--bg-muted)] px-2.5 py-1 text-xs text-[var(--fg-secondary)]">
                    {t('settings:editor.clickBottomNewline.enabledBadge')}
                  </span>
                </SettingsRow>
              </SettingsCard>

              <h2 className="mb-2.5 mt-7 text-[0.8125rem] font-semibold text-[var(--fg-primary)]">
                {t('settings:editor.sections.document')}
              </h2>
              <SettingsCard>
                <SettingsRow
                  title={t('settings:editor.tableStripedRows.title')}
                  description={t('settings:editor.tableStripedRows.description')}
                >
                  <SettingsSwitch
                    checked={uiTypo.tableStripedRows === true}
                    ariaLabel={t('settings:editor.tableStripedRows.title')}
                    onChange={(tableStripedRows) => updateUiTypo({ tableStripedRows })}
                  />
                </SettingsRow>
                <SettingsRow
                  title={t('settings:editor.ideographicCommaSlash.title')}
                  description={t('settings:editor.ideographicCommaSlash.description')}
                >
                  <SettingsSwitch
                    checked={uiTypo.enableIdeographicCommaSlash !== false}
                    ariaLabel={t('settings:editor.ideographicCommaSlash.title')}
                    onChange={(enableIdeographicCommaSlash) =>
                      updateUiTypo({ enableIdeographicCommaSlash })
                    }
                  />
                </SettingsRow>
              </SettingsCard>

              <h2 className="mb-2.5 mt-7 text-[0.8125rem] font-semibold text-[var(--fg-primary)]">
                {t('settings:editor.sections.focus')}
              </h2>
              <SettingsCard>
                <SettingsRow
                  title={t('settings:editor.typewriterMode.title')}
                  description={t('settings:editor.typewriterMode.description')}
                >
                  <SettingsSwitch
                    checked={uiTypo.typewriterMode === true}
                    ariaLabel={t('settings:editor.typewriterMode.title')}
                    onChange={(typewriterMode) => updateUiTypo({ typewriterMode })}
                  />
                </SettingsRow>
                <SettingsRow
                  title={t('settings:editor.focusParagraphMode.title')}
                  description={t('settings:editor.focusParagraphMode.description')}
                >
                  <SettingsSwitch
                    checked={uiTypo.focusParagraphMode === true}
                    ariaLabel={t('settings:editor.focusParagraphMode.title')}
                    onChange={(focusParagraphMode) => updateUiTypo({ focusParagraphMode })}
                  />
                </SettingsRow>
                <SettingsRow
                  title={t('settings:editor.smoothCaret.title')}
                  description={t('settings:editor.smoothCaret.description')}
                >
                  <SettingsSwitch
                    checked={uiTypo.smoothCaret === true}
                    ariaLabel={t('settings:editor.smoothCaret.title')}
                    onChange={(smoothCaret) => updateUiTypo({ smoothCaret })}
                  />
                </SettingsRow>
              </SettingsCard>

              <h2 className="mb-2.5 mt-7 text-[0.8125rem] font-semibold text-[var(--fg-primary)]">
                {t('settings:editor.sections.codeBlock')}
              </h2>
              <SettingsCard>
                <SettingsRow
                  title={t('settings:editor.codeBlockWordWrap.title')}
                  description={t('settings:editor.codeBlockWordWrap.description')}
                >
                  <SettingsSwitch
                    checked={uiTypo.codeBlockWordWrap === true}
                    ariaLabel={t('settings:editor.codeBlockWordWrap.title')}
                    onChange={(codeBlockWordWrap) => updateUiTypo({ codeBlockWordWrap })}
                  />
                </SettingsRow>
                <SettingsRow
                  title={t('settings:editor.codeBlockIndent.title')}
                  description={t('settings:editor.codeBlockIndent.description')}
                >
                  <SegmentedControl
                    value={uiTypo.codeBlockIndent ?? '4spaces'}
                    options={[
                      { value: '4spaces', label: t('settings:editor.codeBlockIndent.spaces4') },
                      { value: '2spaces', label: t('settings:editor.codeBlockIndent.spaces2') },
                      { value: 'tab', label: t('settings:editor.codeBlockIndent.tab') },
                    ]}
                    onChange={(codeBlockIndent) => updateUiTypo({ codeBlockIndent })}
                  />
                </SettingsRow>
              </SettingsCard>

              <h2 className="mb-2.5 mt-7 text-[0.8125rem] font-semibold text-[var(--fg-primary)]">
                {t('settings:editor.sections.history')}
              </h2>
              <SettingsCard>
                <SettingsRow
                  title={t('settings:editor.historyAutoSave.title')}
                  description={t('settings:editor.historyAutoSave.description')}
                >
                  <SettingsSwitch
                    checked={uiTypo.docHistoryAutoSave !== false}
                    ariaLabel={t('settings:editor.historyAutoSave.title')}
                    onChange={(docHistoryAutoSave) => updateUiTypo({ docHistoryAutoSave })}
                  />
                </SettingsRow>
                <SettingsRow
                  title={t('settings:editor.historyInterval.title')}
                  description={t('settings:editor.historyInterval.description')}
                >
                  <div className="flex items-center gap-1.5">
                    <button
                      type="button"
                      aria-label={t('settings:editor.historyInterval.decreaseAria')}
                      disabled={(uiTypo.docHistoryIntervalMinutes ?? 3) <= 1}
                      onClick={() =>
                        updateUiTypo({
                          docHistoryIntervalMinutes: Math.max(
                            1,
                            (uiTypo.docHistoryIntervalMinutes ?? 3) - 1
                          ),
                        })
                      }
                      className="flex h-7 w-7 cursor-pointer items-center justify-center rounded-md border border-[var(--border-default)] bg-[var(--bg-surface)] text-sm text-[var(--fg-primary)] transition-colors hover:bg-[var(--bg-hover)] disabled:cursor-not-allowed disabled:opacity-40"
                    >
                      −
                    </button>
                    <input
                      type="number"
                      min={1}
                      max={60}
                      value={uiTypo.docHistoryIntervalMinutes ?? 3}
                      onChange={(e) => {
                        const raw = Number(e.target.value);
                        if (!Number.isNaN(raw)) {
                          updateUiTypo({
                            docHistoryIntervalMinutes: Math.max(1, Math.min(60, Math.floor(raw))),
                          });
                        }
                      }}
                      className="h-7 w-12 rounded-md border border-[var(--border-default)] bg-[var(--bg-surface)] text-center text-[0.8125rem] tabular-nums text-[var(--fg-primary)] outline-none focus:border-[var(--accent)]"
                    />
                    <span className="text-xs text-[var(--fg-muted)]">
                      {t('settings:editor.historyInterval.unitMinutes')}
                    </span>
                    <button
                      type="button"
                      aria-label={t('settings:editor.historyInterval.increaseAria')}
                      disabled={(uiTypo.docHistoryIntervalMinutes ?? 3) >= 60}
                      onClick={() =>
                        updateUiTypo({
                          docHistoryIntervalMinutes: Math.min(
                            60,
                            (uiTypo.docHistoryIntervalMinutes ?? 3) + 1
                          ),
                        })
                      }
                      className="flex h-7 w-7 cursor-pointer items-center justify-center rounded-md border border-[var(--border-default)] bg-[var(--bg-surface)] text-sm text-[var(--fg-primary)] transition-colors hover:bg-[var(--bg-hover)] disabled:cursor-not-allowed disabled:opacity-40"
                    >
                      +
                    </button>
                  </div>
                </SettingsRow>
                <SettingsRow
                  title={t('settings:editor.historyMaxCount.title')}
                  description={t('settings:editor.historyMaxCount.description')}
                >
                  <div className="flex items-center gap-1.5">
                    <button
                      type="button"
                      aria-label={t('settings:editor.historyMaxCount.decreaseAria')}
                      disabled={(uiTypo.docHistoryMaxCount ?? 20) <= 1}
                      onClick={() =>
                        updateUiTypo({
                          docHistoryMaxCount: Math.max(1, (uiTypo.docHistoryMaxCount ?? 20) - 1),
                        })
                      }
                      className="flex h-7 w-7 cursor-pointer items-center justify-center rounded-md border border-[var(--border-default)] bg-[var(--bg-surface)] text-sm text-[var(--fg-primary)] transition-colors hover:bg-[var(--bg-hover)] disabled:cursor-not-allowed disabled:opacity-40"
                    >
                      −
                    </button>
                    <input
                      type="number"
                      min={1}
                      max={30}
                      value={uiTypo.docHistoryMaxCount ?? 20}
                      onChange={(e) => {
                        const raw = Number(e.target.value);
                        if (!Number.isNaN(raw)) {
                          updateUiTypo({
                            docHistoryMaxCount: Math.max(1, Math.min(30, Math.floor(raw))),
                          });
                        }
                      }}
                      className="h-7 w-12 rounded-md border border-[var(--border-default)] bg-[var(--bg-surface)] text-center text-[0.8125rem] tabular-nums text-[var(--fg-primary)] outline-none focus:border-[var(--accent)]"
                    />
                    <button
                      type="button"
                      aria-label={t('settings:editor.historyMaxCount.increaseAria')}
                      disabled={(uiTypo.docHistoryMaxCount ?? 20) >= 30}
                      onClick={() =>
                        updateUiTypo({
                          docHistoryMaxCount: Math.min(30, (uiTypo.docHistoryMaxCount ?? 20) + 1),
                        })
                      }
                      className="flex h-7 w-7 cursor-pointer items-center justify-center rounded-md border border-[var(--border-default)] bg-[var(--bg-surface)] text-sm text-[var(--fg-primary)] transition-colors hover:bg-[var(--bg-hover)] disabled:cursor-not-allowed disabled:opacity-40"
                    >
                      +
                    </button>
                  </div>
                </SettingsRow>
                <SettingsRow
                  title={t('settings:editor.historyClear.title')}
                  description={t('settings:editor.historyClear.description')}
                >
                  {confirmClearHistory ? (
                    <div className="flex items-center gap-1.5">
                      <SettingsActionButton
                        danger
                        disabled={clearingHistory || !rootPath}
                        onClick={() => {
                          if (!rootPath) return;
                          setClearingHistory(true);
                          void clearAllDocVersions(rootPath)
                            .then((count) => {
                              setConfirmClearHistory(false);
                              toast.success(
                                count > 0
                                  ? t('settings:editor.historyClear.clearedToast', { count })
                                  : t('settings:editor.historyClear.nothingToClearToast')
                              );
                            })
                            .catch((err) =>
                              toast.error(
                                t('settings:editor.historyClear.clearFailedToast', {
                                  error: String(err),
                                })
                              )
                            )
                            .finally(() => setClearingHistory(false));
                        }}
                      >
                        {clearingHistory
                          ? t('settings:editor.historyClear.clearing')
                          : t('settings:editor.historyClear.confirmButton')}
                      </SettingsActionButton>
                      <SettingsActionButton
                        disabled={clearingHistory}
                        onClick={() => setConfirmClearHistory(false)}
                      >
                        {t('common:actions.cancel')}
                      </SettingsActionButton>
                    </div>
                  ) : (
                    <SettingsActionButton
                      danger
                      disabled={!isTauriRuntime() || !rootPath}
                      onClick={() => setConfirmClearHistory(true)}
                    >
                      {t('settings:editor.historyClear.button')}
                    </SettingsActionButton>
                  )}
                </SettingsRow>
              </SettingsCard>

              <h2 className="mb-2.5 mt-7 text-[0.8125rem] font-semibold text-[var(--fg-primary)]">
                {t('settings:editor.sections.database')}
              </h2>
              <SettingsCard>
                <SettingsRow
                  title={t('settings:editor.databaseHeader.title')}
                  description={t('settings:editor.databaseHeader.description')}
                >
                  <SettingsSwitch
                    checked={uiTypo.showDatabaseHeader === true}
                    ariaLabel={t('settings:editor.databaseHeader.title')}
                    onChange={(showDatabaseHeader) => updateUiTypo({ showDatabaseHeader })}
                  />
                </SettingsRow>
              </SettingsCard>
            </>
          )}

          {/* 4. 快捷键 */}
          {activeSection === 'shortcuts' && (
            <>
              <div className="mb-4 flex items-center justify-between gap-4">
                <h1 className="text-[1.375rem] font-bold tracking-tight text-[var(--fg-primary)]">
                  {t('settings:nav.shortcuts')}
                </h1>
                {hasCustomShortcuts && (
                  <SettingsActionButton onClick={resetAllShortcuts}>
                    <RotateCcw className="h-3.5 w-3.5" />
                    <span>{t('common:actions.reset')}</span>
                  </SettingsActionButton>
                )}
              </div>

              <div className="relative mb-5 flex items-center">
                <Search className="pointer-events-none absolute left-3 h-3.5 w-3.5 text-[var(--fg-muted)]" />
                <input
                  type="text"
                  value={shortcutQuery}
                  onChange={(e) => setShortcutQuery(e.target.value)}
                  onKeyDown={(e) => {
                    if (e.key === 'Escape' && shortcutQuery) {
                      e.preventDefault();
                      e.stopPropagation();
                      setShortcutQuery('');
                    }
                  }}
                  placeholder={t('settings:shortcuts.searchPlaceholder')}
                  aria-label={t('settings:shortcuts.searchAriaLabel')}
                  className="h-9 w-full rounded-lg border border-[var(--border-default)] bg-[var(--bg-surface)] pl-9 pr-8 text-[13px] text-[var(--fg-primary)] placeholder:text-[var(--fg-muted)]/75 outline-none transition-colors focus:border-[var(--accent)]"
                />
                {shortcutQuery && (
                  <button
                    type="button"
                    onClick={() => setShortcutQuery('')}
                    title={t('settings:search.clear')}
                    aria-label={t('settings:search.clear')}
                    className="absolute right-2 flex h-5 w-5 items-center justify-center rounded text-[var(--fg-muted)] transition-colors hover:bg-[var(--bg-hover)] hover:text-[var(--fg-primary)] cursor-pointer"
                  >
                    <X className="h-3.5 w-3.5" />
                  </button>
                )}
              </div>

              {filteredShortcutGroups.length === 0 && filteredBuiltinShortcuts.length === 0 ? (
                <div className="flex flex-col items-center justify-center rounded-xl border border-dashed border-[var(--border-default)] bg-[var(--bg-surface)]/50 px-4 py-12 text-center">
                  <Search className="mb-2.5 h-5 w-5 text-[var(--fg-muted)]/70" />
                  <p className="text-[13px] font-medium text-[var(--fg-primary)]">
                    {t('settings:shortcuts.emptyTitle')}
                  </p>
                  <p className="mt-1 text-[12px] text-[var(--fg-muted)]">
                    {t('settings:shortcuts.emptyHint')}
                  </p>
                  <button
                    type="button"
                    onClick={() => setShortcutQuery('')}
                    className="mt-3 rounded-lg border border-[var(--border-default)] bg-[var(--bg-surface)] px-3 py-1 text-[12px] font-medium text-[var(--fg-secondary)] transition-colors hover:bg-[var(--bg-hover)] hover:text-[var(--fg-primary)] cursor-pointer"
                  >
                    {t('settings:shortcuts.clearSearch')}
                  </button>
                </div>
              ) : (
                <>
                  {filteredShortcutGroups.map((group, idx) => (
                    <div key={group.groupId} className={idx > 0 ? 'mt-7' : ''}>
                      <h2 className="mb-2.5 text-[0.8125rem] font-semibold text-[var(--fg-primary)]">
                        {t(group.groupKey)}
                      </h2>
                      <SettingsCard>
                        {group.items.map((def) => {
                          const isRecording = recordingAction === def.id;
                          const currentCombo = effectiveShortcuts[def.id];
                          const isDisabled = currentCombo.length === 0;
                          const isModified = currentCombo !== def.defaultCombo;
                          const parts = formatShortcutParts(currentCombo);
                          const rowConflict =
                            isRecording && shortcutConflict?.actionId === def.id
                              ? shortcutConflict
                              : null;
                          const rowError = isRecording ? shortcutError : null;
                          const rowDescription = rowConflict ? (
                            <span
                              data-shortcut-conflict-action="true"
                              className="inline-flex items-center gap-2 text-[var(--warning)]"
                            >
                              <span>
                                {t('settings:shortcuts.conflictMessage', {
                                  label: rowConflict.conflictLabel,
                                })}
                              </span>
                              <button
                                type="button"
                                onClick={resolveShortcutConflict}
                                className="rounded bg-[var(--accent)] px-1.5 py-0.5 text-[11px] font-medium leading-none text-[var(--accent-fg)] transition-opacity hover:opacity-90 cursor-pointer"
                              >
                                {t('settings:shortcuts.replaceButton')}
                              </button>
                            </span>
                          ) : rowError ? (
                            <span className="text-[var(--warning)]">{rowError}</span>
                          ) : (
                            t(def.descKey)
                          );
                          return (
                            <SettingsRow
                              key={def.id}
                              title={t(def.labelKey)}
                              description={rowDescription}
                            >
                              <div
                                ref={isRecording ? recordingContainerRef : undefined}
                                className="flex items-center gap-1.5"
                              >
                                {!isRecording && isModified && (
                                  <button
                                    type="button"
                                    title={t('common:actions.reset')}
                                    aria-label={t('common:actions.reset')}
                                    onClick={() => resetOneShortcut(def.id)}
                                    className="flex h-7 w-7 items-center justify-center rounded-md text-[var(--fg-muted)] transition-colors hover:bg-[var(--bg-hover)] hover:text-[var(--fg-primary)] cursor-pointer"
                                  >
                                    <RotateCcw className="h-3.5 w-3.5" />
                                  </button>
                                )}
                                {isRecording && !isDisabled && (
                                  <button
                                    type="button"
                                    title={t('settings:shortcuts.disableTitle')}
                                    aria-label={t('settings:shortcuts.disableAria')}
                                    onClick={() => disableOneShortcut(def.id)}
                                    className="flex h-7 w-7 items-center justify-center rounded-md text-[var(--fg-muted)] transition-colors hover:bg-[var(--bg-hover)] hover:text-[var(--danger)] cursor-pointer"
                                  >
                                    <Trash2 className="h-3.5 w-3.5" />
                                  </button>
                                )}
                                {isRecording && (
                                  <button
                                    type="button"
                                    title={t('settings:shortcuts.cancelRecordTitle')}
                                    aria-label={t('settings:shortcuts.cancelRecordAria')}
                                    onClick={cancelRecording}
                                    className="flex h-7 w-7 items-center justify-center rounded-md text-[var(--fg-muted)] transition-colors hover:bg-[var(--bg-hover)] hover:text-[var(--fg-primary)] cursor-pointer"
                                  >
                                    <X className="h-3.5 w-3.5" />
                                  </button>
                                )}
                                <button
                                  type="button"
                                  title={
                                    isRecording
                                      ? t('settings:shortcuts.recordingTitle')
                                      : t('settings:shortcuts.clickToEditTitle')
                                  }
                                  onClick={() => {
                                    if (isRecording) {
                                      cancelRecording();
                                    } else {
                                      setShortcutError(null);
                                      setShortcutConflict(null);
                                      setRecordingModifiers([]);
                                      setRecordingAction(def.id);
                                    }
                                  }}
                                  className={`inline-flex h-8 min-w-[140px] max-w-full shrink-0 items-center justify-center gap-1 rounded-lg border px-2.5 whitespace-nowrap transition-colors cursor-pointer ${
                                    isRecording
                                      ? rowError || rowConflict
                                        ? 'border-amber-500/70 bg-amber-500/10 text-[var(--warning)]'
                                        : 'border-[var(--accent)] bg-[var(--accent-soft)] text-[var(--accent)] ring-2 ring-[var(--accent)]/15'
                                      : isModified
                                      ? 'border-[var(--accent)]/40 bg-[var(--bg-surface)] hover:bg-[var(--bg-hover)]'
                                      : 'border-[var(--border-default)] bg-[var(--bg-surface)] hover:border-[var(--border-strong)] hover:bg-[var(--bg-hover)]'
                                  }`}
                                >
                                  {isRecording ? (
                                    recordingModifiers.length > 0 ? (
                                      <span className="inline-flex items-center gap-1">
                                        {recordingModifiers.map((m) => (
                                          <kbd
                                            key={m}
                                            className="inline-flex min-w-[22px] items-center justify-center rounded border border-[var(--accent)]/35 bg-[var(--bg-surface)] px-1.5 py-0.5 font-mono text-[11.5px] font-medium text-[var(--accent)]"
                                          >
                                            {m}
                                          </kbd>
                                        ))}
                                        <span className="animate-pulse font-mono text-[11.5px] opacity-80">
                                          + …
                                        </span>
                                      </span>
                                    ) : (
                                      <span className="inline-flex items-center gap-1.5 text-[12px] font-medium whitespace-nowrap">
                                        <span className="h-1.5 w-1.5 animate-pulse rounded-full bg-current" />
                                        {t('settings:shortcuts.pressKeysPlaceholder')}
                                      </span>
                                    )
                                  ) : isDisabled ? (
                                    <span className="text-[12px] text-[var(--fg-muted)]">
                                      {t('settings:shortcuts.unset')}
                                    </span>
                                  ) : (
                                    parts.map((k, kIdx) => (
                                      <kbd
                                        key={`${def.id}-${k}-${kIdx}`}
                                        className="inline-flex min-w-[22px] items-center justify-center rounded border border-[var(--border-subtle)] bg-[var(--bg-muted)]/75 px-1.5 py-0.5 font-mono text-[11.5px] font-medium text-[var(--fg-primary)]"
                                      >
                                        {k}
                                      </kbd>
                                    ))
                                  )}
                                </button>
                              </div>
                            </SettingsRow>
                          );
                        })}
                      </SettingsCard>
                    </div>
                  ))}

                  {filteredBuiltinShortcuts.length > 0 && (
                    <div className={filteredShortcutGroups.length > 0 ? 'mt-7' : ''}>
                      <h2 className="mb-2.5 text-[0.8125rem] font-semibold text-[var(--fg-primary)]">
                        {t('settings:shortcuts.builtinGroupTitle')}
                      </h2>
                      <SettingsCard>
                        {filteredBuiltinShortcuts.map((item) => (
                          <SettingsRow
                            key={item.id}
                            title={t(item.labelKey)}
                            description={t(item.descKey)}
                          >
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
                  )}
                </>
              )}
            </>
          )}

          {/* 5. 回收站 */}
          {activeSection === 'trash' && (
            <>
              <div className="mb-6 flex items-center justify-between gap-4">
                <h1 className="text-[1.375rem] font-bold tracking-tight text-[var(--fg-primary)]">
                  {t('settings:nav.trash')}
                </h1>
                {trashItems.length > 0 && (
                  <div className="flex items-center gap-2">
                    {confirmingEmptyTrash ? (
                      <>
                        <SettingsActionButton
                          disabled={emptyingTrash}
                          onClick={() => setConfirmingEmptyTrash(false)}
                        >
                          {t('common:actions.cancel')}
                        </SettingsActionButton>
                        <SettingsActionButton
                          danger
                          disabled={emptyingTrash}
                          onClick={() => {
                            setEmptyingTrash(true);
                            void emptyTrash()
                              .then((count) => {
                                setConfirmingEmptyTrash(false);
                                toast.success(t('settings:trash.emptiedToast', { count }));
                              })
                              .finally(() => setEmptyingTrash(false));
                          }}
                        >
                          <Trash2 className="h-3.5 w-3.5" />
                          {emptyingTrash
                            ? t('settings:trash.emptying')
                            : t('settings:trash.confirmEmpty', { count: trashItems.length })}
                        </SettingsActionButton>
                      </>
                    ) : (
                      <SettingsActionButton
                        danger
                        onClick={() => setConfirmingEmptyTrash(true)}
                      >
                        <Trash2 className="h-3.5 w-3.5" />
                        {t('settings:trash.emptyButton')}
                      </SettingsActionButton>
                    )}
                  </div>
                )}
              </div>

              <SettingsCard>
                <SettingsRow
                  title={t('settings:trash.autoCleanup.title')}
                  description={
                    trashAutoCleanupDays > 0
                      ? t('settings:trash.autoCleanup.enabledDesc', { days: trashAutoCleanupDays })
                      : t('settings:trash.autoCleanup.disabledDesc')
                  }
                >
                  <div className="flex flex-wrap items-center gap-2">
                    <SettingsSelect
                      value={
                        customCleanupMode || isCustomCleanupDays
                          ? 'custom'
                          : String(trashAutoCleanupDays)
                      }
                      options={[
                        { value: '0', label: t('settings:trash.autoCleanup.never') },
                        { value: '7', label: t('settings:trash.autoCleanup.afterDays', { days: 7 }) },
                        { value: '15', label: t('settings:trash.autoCleanup.afterDays', { days: 15 }) },
                        { value: '30', label: t('settings:trash.autoCleanup.afterDays', { days: 30 }) },
                        { value: '60', label: t('settings:trash.autoCleanup.afterDays', { days: 60 }) },
                        { value: '90', label: t('settings:trash.autoCleanup.afterDays', { days: 90 }) },
                        { value: 'custom', label: t('settings:trash.autoCleanup.custom') },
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
                            toast.success(t('settings:trash.autoCleanup.disabledToast'));
                          } else if (purged > 0) {
                            toast.success(
                              t('settings:trash.autoCleanup.updatedAndPurgedToast', {
                                days,
                                purged,
                              })
                            );
                          } else {
                            toast.success(
                              t('settings:trash.autoCleanup.updatedToast', { days })
                            );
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
                                    ? t('settings:trash.autoCleanup.updatedAndPurgedToast', {
                                        days: parsed,
                                        purged,
                                      })
                                    : t('settings:trash.autoCleanup.updatedToast', { days: parsed })
                                );
                              });
                            }
                          }}
                          className="h-8 w-16 rounded-lg border border-[var(--border-default)] bg-[var(--bg-surface)] px-2 text-center text-[0.8125rem] text-[var(--fg-primary)] outline-none focus:border-[var(--accent)]"
                        />
                        <span className="text-xs text-[var(--fg-muted)]">
                          {t('settings:trash.autoCleanup.unitDays')}
                        </span>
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
                                  ? t('settings:trash.autoCleanup.updatedAndPurgedToast', {
                                      days: parsed,
                                      purged,
                                    })
                                  : t('settings:trash.autoCleanup.updatedToast', { days: parsed })
                              );
                            });
                          }}
                        >
                          {t('settings:trash.autoCleanup.applyButton')}
                        </SettingsActionButton>
                      </div>
                    )}
                  </div>
                </SettingsRow>
              </SettingsCard>

              <div className="mb-2.5 mt-7 flex items-center justify-between gap-3">
                <h2 className="text-[0.8125rem] font-semibold text-[var(--fg-primary)]">
                  {trashItems.length > 0
                    ? t('settings:trash.deletedItemsTitleWithCount', { count: trashItems.length })
                    : t('settings:trash.deletedItemsTitle')}
                </h2>
                {trashItems.length > 0 && (
                  <div className="relative flex w-56 items-center">
                    <Search className="pointer-events-none absolute left-2.5 h-3.5 w-3.5 text-[var(--fg-muted)]" />
                    <input
                      type="text"
                      value={trashQuery}
                      onChange={(e) => {
                        setTrashQuery(e.target.value);
                        setVisibleTrashCount(TRASH_INITIAL_BATCH);
                      }}
                      placeholder={t('settings:trash.searchPlaceholder')}
                      className="h-8 w-full rounded-lg border border-[var(--border-default)] bg-[var(--bg-surface)] pl-8 pr-7 text-[12.5px] text-[var(--fg-primary)] placeholder:text-[var(--fg-muted)]/75 outline-none transition-colors focus:border-[var(--accent)]"
                    />
                    {trashQuery && (
                      <button
                        type="button"
                        aria-label={t('settings:search.clear')}
                        onClick={() => {
                          setTrashQuery('');
                          setVisibleTrashCount(TRASH_INITIAL_BATCH);
                        }}
                        className="absolute right-1.5 flex h-5 w-5 cursor-pointer items-center justify-center rounded text-[var(--fg-muted)] hover:bg-[var(--bg-hover)] hover:text-[var(--fg-primary)]"
                      >
                        <X className="h-3 w-3" />
                      </button>
                    )}
                  </div>
                )}
              </div>
              <SettingsCard>
                {trashItems.length === 0 ? (
                  <div className="flex flex-col items-center justify-center px-6 py-12 text-center">
                    <Trash2 className="mb-2.5 h-6 w-6 text-[var(--fg-muted)]" />
                    <div className="text-[0.84375rem] font-medium text-[var(--fg-primary)]">
                      {t('settings:trash.emptyTitle')}
                    </div>
                    <div className="mt-1 text-xs text-[var(--fg-muted)]">
                      {t('settings:trash.emptyDesc')}
                    </div>
                  </div>
                ) : formattedTrashItems.length === 0 ? (
                  <div className="flex flex-col items-center justify-center px-6 py-10 text-center text-xs text-[var(--fg-muted)]">
                    {t('settings:trash.noMatch', { query: trashQuery.trim() })}
                  </div>
                ) : (
                  <>
                    <div className="hidden lg:grid lg:grid-cols-[minmax(0,1fr)_110px_84px_auto] items-center gap-3 px-4 py-2.5 text-[11.5px] font-medium text-[var(--fg-muted)]">
                      <span>{t('settings:trash.columns.name')}</span>
                      <span>{t('settings:trash.columns.location')}</span>
                      <span>{t('settings:trash.columns.remaining')}</span>
                      <span className="text-right">{t('settings:trash.columns.actions')}</span>
                    </div>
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
                          {t('settings:trash.loadMore', {
                            count: formattedTrashItems.length - visibleTrashCount,
                          })}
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
                {t('settings:nav.about')}
              </h1>

              <SettingsCard>
                <SettingsRow
                  title="Sedge"
                  description={t('settings:about.appDesc')}
                >
                  <span className="rounded-md bg-[var(--bg-muted)] px-2.5 py-1 font-mono text-xs font-medium text-[var(--fg-secondary)]">
                    v0.1.0
                  </span>
                </SettingsRow>

                <SettingsRow
                  title={t('settings:about.storage.title')}
                  description={t('settings:about.storage.description')}
                >
                  <span className="text-xs text-[var(--fg-muted)]">
                    {t('settings:about.storage.badge')}
                  </span>
                </SettingsRow>

                <SettingsRow
                  title={t('settings:about.license.title')}
                  description={t('settings:about.license.description')}
                >
                  <span className="rounded-md bg-[var(--bg-muted)] px-2.5 py-1 font-mono text-xs font-medium text-[var(--fg-secondary)]">
                    GPL-3.0
                  </span>
                </SettingsRow>

                <SettingsRow
                  title={t('settings:about.stack.title')}
                  description={t('settings:about.stack.description')}
                >
                  <span className="text-xs text-[var(--fg-muted)]">
                    {t('settings:about.stack.badge')}
                  </span>
                </SettingsRow>
              </SettingsCard>
            </>
          )}
          </div>
        </div>
        </div>
      </div>
    </div>
  );
}
