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
import type { AppThemeMode, TrashItem } from '@sedge/shared-types';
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
  TRASH_DATE_FORMATTER,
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

interface SettingsSearchEntry {
  readonly id: string;
  readonly section: SettingsSectionId;
  readonly sectionLabel: string;
  readonly label: string;
  readonly matchText: string;
  readonly keywords: string;
}

const SETTINGS_SEARCH_INDEX: readonly SettingsSearchEntry[] = [
  // 通用
  { id: 'general-startup', section: 'general', sectionLabel: '通用', label: '启动时打开', matchText: '启动时打开', keywords: '默认页面 上次文档 文档文件夹 启动' },
  { id: 'general-close', section: 'general', sectionLabel: '通用', label: '关闭行为', matchText: '关闭行为', keywords: '关闭窗口 托盘 退出 最小化' },
  { id: 'general-autolaunch', section: 'general', sectionLabel: '通用', label: '开机自动启动', matchText: '开机自动启动', keywords: '自启 开机 启动' },
  { id: 'general-mintray', section: 'general', sectionLabel: '通用', label: '启动时最小化到托盘', matchText: '启动时最小化到托盘', keywords: '托盘 后台 启动' },
  { id: 'general-workspace', section: 'general', sectionLabel: '通用', label: '知识库目录', matchText: '知识库目录', keywords: '工作空间 切换目录 路径 本地文件夹' },
  { id: 'general-index', section: 'general', sectionLabel: '通用', label: 'SQLite 本地派生索引', matchText: 'SQLite 本地派生索引', keywords: '重建索引 分词 搜索索引 sqlite' },
  { id: 'general-assets', section: 'general', sectionLabel: '通用', label: '附件库与孤立清理', matchText: '附件库与孤立清理', keywords: '附件 图片 资源 清理 孤立' },
  { id: 'general-print-table-split', section: 'general', sectionLabel: '通用', label: '表格允许跨页显示', matchText: '表格允许跨页显示', keywords: '打印 导出 pdf 分页 表格 跨页 留白' },
  { id: 'general-print-table-header', section: 'general', sectionLabel: '通用', label: '跨页表格自动重复表头', matchText: '跨页表格自动重复表头', keywords: '打印 导出 pdf 分页 表格 表头 重复' },
  { id: 'general-print-code-split', section: 'general', sectionLabel: '通用', label: '长代码块允许跨页显示', matchText: '长代码块允许跨页显示', keywords: '打印 导出 pdf 分页 代码块 跨页' },
  // 外观
  { id: 'appearance-theme', section: 'appearance', sectionLabel: '外观', label: '外观', matchText: '外观', keywords: '深色 浅色 暗黑 夜间 跟随系统 主题 theme dark light' },
  { id: 'appearance-accent', section: 'appearance', sectionLabel: '外观', label: '高亮色', matchText: '高亮色', keywords: '主题色 强调色 颜色 accent color' },
  { id: 'appearance-opacity', section: 'appearance', sectionLabel: '外观', label: '窗口透明度', matchText: '窗口透明度', keywords: '透明 毛玻璃 磨砂 云母 背景 opacity glass' },
  { id: 'appearance-emoji', section: 'appearance', sectionLabel: '外观', label: '表情样式', matchText: '表情样式', keywords: 'emoji 图标 表情' },
  { id: 'appearance-uifont', section: 'appearance', sectionLabel: '外观', label: '界面字体', matchText: '界面字体', keywords: '字体 ui font' },
  { id: 'appearance-uisize', section: 'appearance', sectionLabel: '外观', label: '界面字号', matchText: '界面字号', keywords: '字号 字体大小 缩放 界面' },
  { id: 'appearance-tree-guides', section: 'appearance', sectionLabel: '外观', label: '启用树形结构连接线', matchText: '启用树形结构连接线', keywords: '侧边栏 目录树 缩进线 连接线' },
  { id: 'appearance-doc-theme', section: 'appearance', sectionLabel: '外观', label: '文档主题', matchText: '文档主题', keywords: '排版 配色 版心 风格 markdown' },
  { id: 'appearance-doc-font', section: 'appearance', sectionLabel: '外观', label: '文档字体', matchText: '文档字体', keywords: '正文字体 标题字体 字体 font' },
  { id: 'appearance-code-font', section: 'appearance', sectionLabel: '外观', label: '代码字体', matchText: '代码字体', keywords: '等宽字体 代码块 monospace code font' },
  { id: 'appearance-doc-size', section: 'appearance', sectionLabel: '外观', label: '正文字号', matchText: '正文字号', keywords: '文档字号 字体大小 px' },
  { id: 'appearance-line-height', section: 'appearance', sectionLabel: '外观', label: '行高', matchText: '行高', keywords: '行距 排版 line height' },
  { id: 'appearance-para-spacing', section: 'appearance', sectionLabel: '外观', label: '段间距', matchText: '段间距', keywords: '段落间距 排版 spacing' },
  { id: 'appearance-page-width', section: 'appearance', sectionLabel: '外观', label: '默认页宽', matchText: '默认页宽', keywords: '宽屏 窄屏 版心 宽度' },
  { id: 'appearance-doc-title', section: 'appearance', sectionLabel: '外观', label: '标题', matchText: '标题', keywords: '文档标题 样式 居中 左对齐' },
  { id: 'appearance-created', section: 'appearance', sectionLabel: '外观', label: '显示创建时间', matchText: '显示创建时间', keywords: '文档信息 日期 时间' },
  { id: 'appearance-updated', section: 'appearance', sectionLabel: '外观', label: '显示最近修改时间', matchText: '显示最近修改时间', keywords: '文档信息 更新时间 修改时间' },
  { id: 'appearance-props', section: 'appearance', sectionLabel: '外观', label: '文档属性', matchText: '文档属性', keywords: 'frontmatter 属性 面板' },
  { id: 'appearance-outline', section: 'appearance', sectionLabel: '外观', label: '文档大纲', matchText: '文档大纲', keywords: '目录 标题大纲 左侧 右侧 outline toc' },
  { id: 'appearance-board-toolbar', section: 'appearance', sectionLabel: '外观', label: '工具条位置', matchText: '工具条位置', keywords: '白板 画布 工具栏 底部 左侧' },
  // 编辑
  { id: 'editor-link-format', section: 'editor', sectionLabel: '编辑', label: '新建双链写入格式', matchText: '新建双链写入格式', keywords: '双链 wikilink markdown 链接' },
  { id: 'editor-click-bottom', section: 'editor', sectionLabel: '编辑', label: '点击底部空白快速换行', matchText: '点击底部空白快速换行', keywords: '底部 空白 换行 段落' },
  { id: 'editor-table-stripe', section: 'editor', sectionLabel: '编辑', label: '表格中启用条纹行', matchText: '表格中启用条纹行', keywords: '表格 斑马纹 条纹' },
  { id: 'editor-slash-dunhao', section: 'editor', sectionLabel: '编辑', label: '启用顿号快捷插入', matchText: '启用顿号快捷插入', keywords: '斜杠菜单 顿号 快捷命令' },
  { id: 'editor-typewriter', section: 'editor', sectionLabel: '编辑', label: '打字机模式', matchText: '打字机模式', keywords: '居中 专注 写作 typewriter' },
  { id: 'editor-focus', section: 'editor', sectionLabel: '编辑', label: '段落聚焦', matchText: '段落聚焦', keywords: '专注 高亮 当前段 focus' },
  { id: 'editor-smooth-caret', section: 'editor', sectionLabel: '编辑', label: '平滑光标', matchText: '平滑光标', keywords: '光标 动画 caret' },
  { id: 'editor-code-wrap', section: 'editor', sectionLabel: '编辑', label: '代码块自动换行', matchText: '代码块自动换行', keywords: '代码 折行 wrap' },
  { id: 'editor-code-indent', section: 'editor', sectionLabel: '编辑', label: '代码缩进', matchText: '代码缩进', keywords: 'tab 空格 缩进 indent' },
  { id: 'editor-history-auto', section: 'editor', sectionLabel: '编辑', label: '自动保存历史版本', matchText: '自动保存历史版本', keywords: '历史版本 快照 自动保存' },
  { id: 'editor-history-interval', section: 'editor', sectionLabel: '编辑', label: '自动保存间隔', matchText: '自动保存间隔', keywords: '历史版本 频率 分钟' },
  { id: 'editor-history-keep', section: 'editor', sectionLabel: '编辑', label: '保留数量', matchText: '保留数量', keywords: '历史版本 数量 上限' },
  { id: 'editor-history-clear', section: 'editor', sectionLabel: '编辑', label: '清除本机历史版本记录', matchText: '清除本机历史版本记录', keywords: '历史版本 清理 删除' },
  { id: 'editor-db-header', section: 'editor', sectionLabel: '编辑', label: '数据库头部信息', matchText: '数据库头部信息', keywords: '多维表格 数据库 标题 描述' },
  // 同步
  { id: 'sync-cloud', section: 'sync', sectionLabel: '同步', label: '同步与备份', matchText: '同步', keywords: '云同步 webdav s3 快照 zip 备份 冲突合并 sync backup' },
  // 快捷键（动态汇总全部可自定义与内置快捷键）
  ...SHORTCUT_DEFINITIONS.map((def) => ({
    id: `shortcut-${def.id}`,
    section: 'shortcuts' as const,
    sectionLabel: '快捷键',
    label: def.label,
    matchText: def.label,
    keywords: `${def.desc} ${def.group} ${def.defaultCombo} 快捷键 shortcut`,
  })),
  ...BUILTIN_SHORTCUT_ITEMS.map((item, idx) => ({
    id: `shortcut-builtin-${idx}`,
    section: 'shortcuts' as const,
    sectionLabel: '快捷键',
    label: item.label,
    matchText: item.label,
    keywords: `${item.desc} ${item.keys.join(' ')} 内置 快捷键 shortcut`,
  })),
  // 回收站
  { id: 'trash-cleanup', section: 'trash', sectionLabel: '回收站', label: '自动清理已删除文档', matchText: '自动清理已删除文档', keywords: '回收站 过期 清理 还原 彻底删除 trash' },
  // 关于
  { id: 'about-version', section: 'about', sectionLabel: '关于', label: 'Sedge', matchText: 'Sedge', keywords: '版本 关于 协议 开源 gpl 技术栈 about' },
  { id: 'about-storage', section: 'about', sectionLabel: '关于', label: '数据存储', matchText: '数据存储', keywords: '本地优先 文件格式' },
  { id: 'about-license', section: 'about', sectionLabel: '关于', label: '开源协议', matchText: '开源协议', keywords: 'gpl 许可证 license' },
  { id: 'about-stack', section: 'about', sectionLabel: '关于', label: '技术栈', matchText: '技术栈', keywords: 'tauri react typescript sqlite' },
];

const THEME_SEGMENT_OPTIONS: Array<{ value: AppThemeMode; label: string }> = [
  { value: 'system', label: '跟随系统' },
  { value: 'light', label: '浅色' },
  { value: 'dark', label: '深色' },
];

const CUSTOMIZABLE_SHORTCUT_GROUPS = Array.from(
  SHORTCUT_DEFINITIONS.reduce((map, def) => {
    const list = map.get(def.group) ?? [];
    list.push(def);
    map.set(def.group, list);
    return map;
  }, new Map<string, Array<(typeof SHORTCUT_DEFINITIONS)[number]>>()),
).map(([title, items]) => ({ title, items }));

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
      toast.success('已禁用该快捷键');
    },
    [shortcutOverrides, cancelRecording],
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
    toast.success('已替换快捷键');
  }, [shortcutConflict, shortcutOverrides, cancelRecording]);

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
      const items = group.items.filter((def) => {
        const currentCombo = effectiveShortcuts[def.id];
        const parts = formatShortcutParts(currentCombo);
        const haystack = [
          group.title,
          def.label,
          def.desc,
          currentCombo || '未设置 禁用',
          parts.join('+'),
          parts.join(' '),
          def.defaultCombo,
        ]
          .join(' ')
          .toLowerCase();
        return shortcutTokens.every((t) => haystack.includes(t));
      });
      return { ...group, items };
    }).filter((g) => g.items.length > 0);
  }, [shortcutTokens, effectiveShortcuts]);

  const filteredBuiltinShortcuts = useMemo(() => {
    if (shortcutTokens.length === 0) return BUILTIN_SHORTCUT_ITEMS;
    return BUILTIN_SHORTCUT_ITEMS.filter((item) => {
      const haystack = [
        '编辑与排版 内置',
        item.label,
        item.desc,
        item.keys.join('+'),
        item.keys.join(' '),
      ]
        .join(' ')
        .toLowerCase();
      return shortcutTokens.every((t) => haystack.includes(t));
    });
  }, [shortcutTokens]);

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
        toast.success('已禁用该快捷键');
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
        setShortcutError('请配合 Ctrl / Alt / ⌘ 或使用 F1–F12 功能键');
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
          conflictLabel: conflictDef.label,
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
      toast.success('快捷键已更新');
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
  }, [recordingAction, shortcutOverrides, effectiveShortcuts, cancelRecording]);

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
    toast.success('已恢复全部默认快捷键');
  }, [cancelRecording]);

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

  const filteredSettingsItems = useMemo(() => {
    const kw = settingsQuery.trim().toLowerCase();
    if (!kw) return [];
    const tokens = kw.split(/\s+/).filter(Boolean);
    return SETTINGS_SEARCH_INDEX.filter((entry) => {
      const haystack = `${entry.label} ${entry.sectionLabel} ${entry.keywords}`.toLowerCase();
      return tokens.every((t) => haystack.includes(t));
    });
  }, [settingsQuery]);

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
    (entry: SettingsSearchEntry) => {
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
        const folder = parts.length > 1 ? parts[parts.length - 2]! : '根目录';
        const remainingLabel =
          remainingDays !== null
            ? remainingDays === 0
              ? '即将清理'
              : `${remainingDays} 天`
            : '—';
        return { item, folder, remainingLabel };
      });
  }, [activeSection, trashItems, trashAutoCleanupDays, trashQuery]);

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
        aria-label="设置"
        className="sedge-settings-enter sedge-app-shell relative flex h-[min(780px,calc(100vh-48px))] w-[min(1040px,calc(100vw-48px))] min-h-0 overflow-hidden rounded-[var(--radius-xl)] border border-[var(--border-default)] shadow-[var(--shadow-xl)]"
      >
        <button
          type="button"
          onClick={onClose}
          title="关闭 (Esc)"
          aria-label="关闭"
          className="absolute right-3.5 top-3.5 z-10 rounded-[var(--radius-sm)] p-1 text-[var(--fg-muted)] transition-colors duration-[var(--duration-fast)] hover:bg-[var(--bg-hover)] hover:text-[var(--fg-primary)] cursor-pointer"
        >
          <X className="h-4 w-4" strokeWidth={1.75} />
        </button>

        {/* 左侧实色设置导航栏（保持既有 244px 宽度与视觉风格） */}
        <aside className="flex w-[244px] shrink-0 flex-col border-r border-[var(--border-subtle)] bg-[var(--bg-sidebar)] px-3 py-4">
          <div className="mb-3 flex items-center px-2.5">
            <span className="select-none text-[0.9375rem] font-semibold text-[var(--fg-primary)]">
              设置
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
              placeholder="搜索设置…"
              aria-label="搜索设置"
              className="h-8 w-full rounded-lg border border-[var(--border-default)] bg-[var(--bg-surface)] pl-8 pr-7 text-[12.5px] text-[var(--fg-primary)] placeholder:text-[var(--fg-muted)]/75 outline-none transition-colors focus:border-[var(--accent)]"
            />
            {settingsQuery && (
              <button
                type="button"
                onClick={() => setSettingsQuery('')}
                title="清空搜索"
                aria-label="清空搜索"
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
                  未找到相关设置项
                </div>
              )
            ) : (
              SETTINGS_NAV.map((item) => {
                const Icon = item.icon;
                const active = selectedSection === item.id;
                return (
                  <button
                    key={item.id}
                    type="button"
                    onClick={() => handleSelectSection(item.id)}
                    className={`flex w-full items-center gap-2.5 rounded-lg px-2.5 py-2 text-left text-sm transition-colors cursor-pointer ${
                      active
                        ? 'bg-[var(--bg-active)] font-medium text-[var(--fg-primary)]'
                        : 'text-[var(--fg-secondary)] hover:bg-[var(--bg-hover)] hover:text-[var(--fg-primary)]'
                    }`}
                  >
                    <Icon className="h-4 w-4 shrink-0 text-[var(--sidebar-icon)]" />
                    <span className="flex-1">{item.label}</span>
                    {item.id === 'trash' && trashItems.length > 0 && (
                      <span className="rounded-full bg-[var(--bg-active)] px-1.5 py-0.5 text-xs font-medium text-[var(--fg-muted)]">
                        {trashItems.length}
                      </span>
                    )}
                  </button>
                );
              })
            )}
          </nav>
        </aside>

        {/* 右侧大留白卡片式设置详情区（使用 bg-app 底板衬托 surface 卡片层次） */}
        <div className="flex min-w-0 flex-1 flex-col bg-[var(--bg-app)]">
          <div
            ref={contentScrollRef}
            className="sedge-scroll flex-1 overflow-y-auto px-10 pb-8 pt-7"
          >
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

              <h2 className="mb-2.5 mt-7 text-[0.8125rem] font-semibold text-[var(--fg-primary)]">
                打印与导出
              </h2>
              <SettingsCard>
                <SettingsRow
                  title="表格允许跨页显示"
                  description="开启后表格可紧跟正文跨页续排，避免页面底部大面积留白，同时保证单行不被切开。"
                >
                  <SettingsSwitch
                    checked={uiTypo.printTableAllowSplit !== false}
                    onChange={(printTableAllowSplit) => updateUiTypo({ printTableAllowSplit })}
                    ariaLabel="表格允许跨页显示"
                  />
                </SettingsRow>

                <SettingsRow
                  title="跨页表格自动重复表头"
                  description="表格跨到下一页时，在页顶自动重复显示表头行（需开启「表格允许跨页显示」）。"
                >
                  <SettingsSwitch
                    checked={uiTypo.printTableRepeatHeader !== false}
                    disabled={uiTypo.printTableAllowSplit === false}
                    onChange={(printTableRepeatHeader) => updateUiTypo({ printTableRepeatHeader })}
                    ariaLabel="跨页表格自动重复表头"
                  />
                </SettingsRow>

                <SettingsRow
                  title="长代码块允许跨页显示"
                  description="开启后长代码块可跨页自然续排；关闭则尽量保持整块在同一页。"
                >
                  <SettingsSwitch
                    checked={uiTypo.printCodeBlockAllowSplit !== false}
                    onChange={(printCodeBlockAllowSplit) =>
                      updateUiTypo({ printCodeBlockAllowSplit })
                    }
                    ariaLabel="长代码块允许跨页显示"
                  />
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

              <h2 className="mb-2.5 text-[0.8125rem] font-semibold text-[var(--fg-primary)]">
                界面
              </h2>
              <SettingsCard>
                <SettingsRow title="外观">
                  <SegmentedControl
                    value={appThemeMode}
                    options={THEME_SEGMENT_OPTIONS}
                    onChange={(mode) => setAppThemeMode(mode)}
                  />
                </SettingsRow>

                <SettingsRow
                  title="高亮色"
                  description="控制界面中开关、选中状态、按钮等强调元素的高亮颜色。"
                >
                  <div className="flex items-center gap-2" role="radiogroup" aria-label="选择界面高亮色">
                    {UI_ACCENT_COLOR_PRESETS.map((preset) => {
                      const active = (uiTypo.accentColor ?? 'black') === preset.id;
                      const swatch =
                        resolvedAppColorScheme === 'dark' ? preset.swatchDark : preset.swatchLight;
                      return (
                        <button
                          key={preset.id}
                          type="button"
                          role="radio"
                          aria-checked={active}
                          aria-label={preset.label}
                          title={preset.label}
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

                <SettingsRow
                  title="界面字体"
                  description="侧栏、菜单和设置页用这个字体；文档用下面的「文档字体」。"
                >
                  <FontPicker
                    sampleKind="ui"
                    presets={UI_FONT_PRESETS.map((p) => ({
                      id: p.id,
                      label: p.label,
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

                <SettingsRow title="界面字号">
                  <SegmentedControl
                    value={activeSizeBucket}
                    options={UI_SIZE_OPTIONS}
                    onChange={(fontSize) => updateUiTypo({ fontSize })}
                  />
                </SettingsRow>

                <SettingsRow
                  title="启用树形结构连接线"
                  description="在左侧文件树中显示低对比度层级连接引导线，辅助识别文件夹嵌套关系。"
                >
                  <SettingsSwitch
                    checked={uiTypo.showTreeIndentGuides === true}
                    onChange={(showTreeIndentGuides) => updateUiTypo({ showTreeIndentGuides })}
                    ariaLabel="启用树形结构连接线"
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
                  <FontPicker
                    sampleKind="doc"
                    presets={DOC_FONT_PRESETS.map((p) => ({
                      id: p.id,
                      label: p.label,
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
                  title="代码字体"
                  description="代码块与行内代码使用的等宽字体。"
                >
                  <FontPicker
                    sampleKind="code"
                    presets={CODE_FONT_PRESETS.map((p) => ({
                      id: p.id,
                      label: p.label,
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
                  title="显示创建时间"
                  description="在文档标题下方显示创建时间。"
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
                    ariaLabel="显示创建时间"
                  />
                </SettingsRow>

                <SettingsRow
                  title="显示最近修改时间"
                  description="在文档标题下方显示最近修改时间。"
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
                    ariaLabel="显示最近修改时间"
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

                <SettingsRow
                  title="表格标题行吸顶"
                  description="滚动浏览带标题行的表格时，标题行固定在顶部，滑过表格后随表格滚走。"
                >
                  <SettingsSwitch
                    checked={uiTypo.tableStickyHeader !== false}
                    onChange={(tableStickyHeader) => updateUiTypo({ tableStickyHeader })}
                    ariaLabel="表格标题行吸顶"
                  />
                </SettingsRow>
              </SettingsCard>

              <h2 className="mb-2.5 mt-7 text-[0.8125rem] font-semibold text-[var(--fg-primary)]">
                白板
              </h2>
              <SettingsCard>
                <SettingsRow
                  title="工具条位置"
                  description="设置白板画布中主工具栏的停靠位置，可选择左侧纵向悬浮或底部横向悬浮。"
                >
                  <SegmentedControl
                    value={uiTypo.boardToolbarPosition ?? 'left'}
                    options={[
                      { value: 'left' as BoardToolbarPositionId, label: '左侧' },
                      { value: 'bottom' as BoardToolbarPositionId, label: '底部' },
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
                编辑
              </h1>

              <h2 className="mb-2.5 text-[0.8125rem] font-semibold text-[var(--fg-primary)]">
                基本
              </h2>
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
                  title="点击底部空白快速换行"
                  description="点击文档正文下方的空白区域时，自动在末尾新起一行并将光标定位到该处。"
                >
                  <span className="rounded-md bg-[var(--bg-muted)] px-2.5 py-1 text-xs text-[var(--fg-secondary)]">
                    已开启
                  </span>
                </SettingsRow>
              </SettingsCard>

              <h2 className="mb-2.5 mt-7 text-[0.8125rem] font-semibold text-[var(--fg-primary)]">
                文档
              </h2>
              <SettingsCard>
                <SettingsRow
                  title="表格中启用条纹行"
                  description="在文档表格的偶数行显示交替背景色，便于横向阅读。"
                >
                  <SettingsSwitch
                    checked={uiTypo.tableStripedRows === true}
                    ariaLabel="表格中启用条纹行"
                    onChange={(tableStripedRows) => updateUiTypo({ tableStripedRows })}
                  />
                </SettingsRow>
                <SettingsRow
                  title="启用顿号快捷插入"
                  description="输入顿号「、」时，快速唤起内容插入功能。"
                >
                  <SettingsSwitch
                    checked={uiTypo.enableIdeographicCommaSlash !== false}
                    ariaLabel="启用顿号快捷插入"
                    onChange={(enableIdeographicCommaSlash) =>
                      updateUiTypo({ enableIdeographicCommaSlash })
                    }
                  />
                </SettingsRow>
              </SettingsCard>

              <h2 className="mb-2.5 mt-7 text-[0.8125rem] font-semibold text-[var(--fg-primary)]">
                专注写作
              </h2>
              <SettingsCard>
                <SettingsRow
                  title="打字机模式"
                  description="正在输入的一行始终停在页面中间。"
                >
                  <SettingsSwitch
                    checked={uiTypo.typewriterMode === true}
                    ariaLabel="打字机模式"
                    onChange={(typewriterMode) => updateUiTypo({ typewriterMode })}
                  />
                </SettingsRow>
                <SettingsRow
                  title="段落聚焦"
                  description="正在写的段落保持清晰，其余变淡。"
                >
                  <SettingsSwitch
                    checked={uiTypo.focusParagraphMode === true}
                    ariaLabel="段落聚焦"
                    onChange={(focusParagraphMode) => updateUiTypo({ focusParagraphMode })}
                  />
                </SettingsRow>
                <SettingsRow
                  title="平滑光标"
                  description="光标移动时平滑滑到新位置，不直接跳转。"
                >
                  <SettingsSwitch
                    checked={uiTypo.smoothCaret === true}
                    ariaLabel="平滑光标"
                    onChange={(smoothCaret) => updateUiTypo({ smoothCaret })}
                  />
                </SettingsRow>
              </SettingsCard>

              <h2 className="mb-2.5 mt-7 text-[0.8125rem] font-semibold text-[var(--fg-primary)]">
                代码块
              </h2>
              <SettingsCard>
                <SettingsRow
                  title="代码块自动换行"
                  description="长行代码超出容器宽度时自动折行显示（单个代码块仍可单独切换）。"
                >
                  <SettingsSwitch
                    checked={uiTypo.codeBlockWordWrap === true}
                    ariaLabel="代码块自动换行"
                    onChange={(codeBlockWordWrap) => updateUiTypo({ codeBlockWordWrap })}
                  />
                </SettingsRow>
                <SettingsRow
                  title="代码缩进"
                  description="在代码块内按 Tab 键时插入的缩进字符。"
                >
                  <SegmentedControl
                    value={uiTypo.codeBlockIndent ?? '4spaces'}
                    options={[
                      { value: '4spaces', label: '4 个空格' },
                      { value: '2spaces', label: '2 个空格' },
                      { value: 'tab', label: '制表符' },
                    ]}
                    onChange={(codeBlockIndent) => updateUiTypo({ codeBlockIndent })}
                  />
                </SettingsRow>
              </SettingsCard>

              <h2 className="mb-2.5 mt-7 text-[0.8125rem] font-semibold text-[var(--fg-primary)]">
                版本历史
              </h2>
              <SettingsCard>
                <SettingsRow
                  title="自动保存历史版本"
                  description="文档有实际内容改动时，自动留存本地历史快照。"
                >
                  <SettingsSwitch
                    checked={uiTypo.docHistoryAutoSave !== false}
                    ariaLabel="自动保存历史版本"
                    onChange={(docHistoryAutoSave) => updateUiTypo({ docHistoryAutoSave })}
                  />
                </SettingsRow>
                <SettingsRow
                  title="自动保存间隔"
                  description="两次自动快照之间的最小间隔时间（范围 1–60 分钟）。"
                >
                  <div className="flex items-center gap-1.5">
                    <button
                      type="button"
                      aria-label="减少自动保存间隔"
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
                    <span className="text-xs text-[var(--fg-muted)]">分钟</span>
                    <button
                      type="button"
                      aria-label="增加自动保存间隔"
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
                  title="保留数量"
                  description="每篇文档最多保留的历史版本数（范围 1–30）。"
                >
                  <div className="flex items-center gap-1.5">
                    <button
                      type="button"
                      aria-label="减少保留数量"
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
                      aria-label="增加保留数量"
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
                  title="清除本机历史版本记录"
                  description="清空当前知识库在本地缓存的所有文档历史快照，不影响当前正文。"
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
                                  ? `已清除 ${count} 篇文档的历史版本记录`
                                  : '当前没有可清除的历史版本记录'
                              );
                            })
                            .catch((err) => toast.error(`清除失败：${String(err)}`))
                            .finally(() => setClearingHistory(false));
                        }}
                      >
                        {clearingHistory ? '清除中…' : '确认清除'}
                      </SettingsActionButton>
                      <SettingsActionButton
                        disabled={clearingHistory}
                        onClick={() => setConfirmClearHistory(false)}
                      >
                        取消
                      </SettingsActionButton>
                    </div>
                  ) : (
                    <SettingsActionButton
                      danger
                      disabled={!isTauriRuntime() || !rootPath}
                      onClick={() => setConfirmClearHistory(true)}
                    >
                      清除记录
                    </SettingsActionButton>
                  )}
                </SettingsRow>
              </SettingsCard>

              <h2 className="mb-2.5 mt-7 text-[0.8125rem] font-semibold text-[var(--fg-primary)]">
                数据库
              </h2>
              <SettingsCard>
                <SettingsRow
                  title="数据库头部信息"
                  description="在数据库顶部显示图标、名称和简介。"
                >
                  <SettingsSwitch
                    checked={uiTypo.showDatabaseHeader === true}
                    ariaLabel="数据库头部信息"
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
                  快捷键
                </h1>
                {hasCustomShortcuts && (
                  <SettingsActionButton onClick={resetAllShortcuts}>
                    <RotateCcw className="h-3.5 w-3.5" />
                    <span>恢复默认</span>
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
                  placeholder="搜索快捷键名称、说明或按键（如 Ctrl+K）…"
                  aria-label="搜索快捷键"
                  className="h-9 w-full rounded-lg border border-[var(--border-default)] bg-[var(--bg-surface)] pl-9 pr-8 text-[13px] text-[var(--fg-primary)] placeholder:text-[var(--fg-muted)]/75 outline-none transition-colors focus:border-[var(--accent)]"
                />
                {shortcutQuery && (
                  <button
                    type="button"
                    onClick={() => setShortcutQuery('')}
                    title="清空搜索"
                    aria-label="清空搜索"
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
                    未找到匹配的快捷键
                  </p>
                  <p className="mt-1 text-[12px] text-[var(--fg-muted)]">
                    试试搜索功能名称或组合键（例如「打印」「搜索」「Ctrl+K」）
                  </p>
                  <button
                    type="button"
                    onClick={() => setShortcutQuery('')}
                    className="mt-3 rounded-lg border border-[var(--border-default)] bg-[var(--bg-surface)] px-3 py-1 text-[12px] font-medium text-[var(--fg-secondary)] transition-colors hover:bg-[var(--bg-hover)] hover:text-[var(--fg-primary)] cursor-pointer"
                  >
                    清空搜索
                  </button>
                </div>
              ) : (
                <>
                  {filteredShortcutGroups.map((group, idx) => (
                    <div key={group.title} className={idx > 0 ? 'mt-7' : ''}>
                      <h2 className="mb-2.5 text-[0.8125rem] font-semibold text-[var(--fg-primary)]">
                        {group.title}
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
                              <span>与「{rowConflict.conflictLabel}」冲突</span>
                              <button
                                type="button"
                                onClick={resolveShortcutConflict}
                                className="rounded bg-[var(--accent)] px-1.5 py-0.5 text-[11px] font-medium leading-none text-[var(--accent-fg)] transition-opacity hover:opacity-90 cursor-pointer"
                              >
                                替换
                              </button>
                            </span>
                          ) : rowError ? (
                            <span className="text-[var(--warning)]">{rowError}</span>
                          ) : (
                            def.desc
                          );
                          return (
                            <SettingsRow
                              key={def.id}
                              title={def.label}
                              description={rowDescription}
                            >
                              <div
                                ref={isRecording ? recordingContainerRef : undefined}
                                className="flex items-center gap-1.5"
                              >
                                {!isRecording && isModified && (
                                  <button
                                    type="button"
                                    title="恢复默认"
                                    aria-label="恢复默认"
                                    onClick={() => resetOneShortcut(def.id)}
                                    className="flex h-7 w-7 items-center justify-center rounded-md text-[var(--fg-muted)] transition-colors hover:bg-[var(--bg-hover)] hover:text-[var(--fg-primary)] cursor-pointer"
                                  >
                                    <RotateCcw className="h-3.5 w-3.5" />
                                  </button>
                                )}
                                {isRecording && !isDisabled && (
                                  <button
                                    type="button"
                                    title="禁用快捷键 (Backspace)"
                                    aria-label="禁用快捷键"
                                    onClick={() => disableOneShortcut(def.id)}
                                    className="flex h-7 w-7 items-center justify-center rounded-md text-[var(--fg-muted)] transition-colors hover:bg-[var(--bg-hover)] hover:text-[var(--danger)] cursor-pointer"
                                  >
                                    <Trash2 className="h-3.5 w-3.5" />
                                  </button>
                                )}
                                {isRecording && (
                                  <button
                                    type="button"
                                    title="取消录制 (Esc)"
                                    aria-label="取消录制"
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
                                      ? '按下组合键（Esc 取消，Backspace 禁用）'
                                      : '点击修改快捷键'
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
                                  className={`inline-flex h-8 w-[140px] shrink-0 items-center justify-center gap-1 rounded-lg border px-2 whitespace-nowrap transition-colors cursor-pointer ${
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
                                        按下组合键…
                                      </span>
                                    )
                                  ) : isDisabled ? (
                                    <span className="text-[12px] text-[var(--fg-muted)]">
                                      未设置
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
                        编辑与排版（内置）
                      </h2>
                      <SettingsCard>
                        {filteredBuiltinShortcuts.map((item) => (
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
                      ? `文档删除满 ${trashAutoCleanupDays} 天后将自动彻底删除，不可恢复。`
                      : '文档删除后将永久保留，直到手动彻底删除或清空回收站。'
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

              <div className="mb-2.5 mt-7 flex items-center justify-between gap-3">
                <h2 className="text-[0.8125rem] font-semibold text-[var(--fg-primary)]">
                  已删除项目{trashItems.length > 0 ? `（${trashItems.length}）` : ''}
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
                      placeholder="搜索回收站…"
                      className="h-8 w-full rounded-lg border border-[var(--border-default)] bg-[var(--bg-surface)] pl-8 pr-7 text-[12.5px] text-[var(--fg-primary)] placeholder:text-[var(--fg-muted)]/75 outline-none transition-colors focus:border-[var(--accent)]"
                    />
                    {trashQuery && (
                      <button
                        type="button"
                        aria-label="清空搜索"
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
                      回收站为空
                    </div>
                    <div className="mt-1 text-xs text-[var(--fg-muted)]">
                      删除的文档与文件夹会暂存在本地 .sedge/trash/，可随时一键还原。
                    </div>
                  </div>
                ) : formattedTrashItems.length === 0 ? (
                  <div className="flex flex-col items-center justify-center px-6 py-10 text-center text-xs text-[var(--fg-muted)]">
                    未找到匹配「{trashQuery.trim()}」的项目
                  </div>
                ) : (
                  <>
                    <div className="grid grid-cols-[minmax(0,1fr)_120px_72px_156px] items-center gap-3 px-4 py-2.5 text-[11.5px] font-medium text-[var(--fg-muted)]">
                      <span>名称</span>
                      <span>位置</span>
                      <span>剩余</span>
                      <span className="text-right">操作</span>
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
                  description="本地优先的个人知识工作空间，支持 Markdown、Sedge文档、自由画布、思维导图与多维表格。"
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
      </div>
    </div>
  );
}
