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
  eventToShortcutCombo,
  formatShortcutParts,
  getEffectiveShortcuts,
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
  type CanvasToolbarPositionId,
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
  type CanvasToolbarPositionId,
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
  const [shortcutError, setShortcutError] = useState<string | null>(null);
  const [confirmClearHistory, setConfirmClearHistory] = useState(false);
  const [clearingHistory, setClearingHistory] = useState(false);

  const effectiveShortcuts = useMemo(
    () => getEffectiveShortcuts(shortcutOverrides),
    [shortcutOverrides],
  );
  const hasCustomShortcuts = Object.keys(shortcutOverrides).length > 0;

  useEffect(() => {
    const win = window as unknown as { __sedgeRecordingShortcut?: boolean };
    win.__sedgeRecordingShortcut = recordingAction !== null;
    if (!recordingAction) return;

    const onKeyDown = (e: KeyboardEvent) => {
      e.preventDefault();
      e.stopPropagation();
      if (e.key === 'Escape') {
        setRecordingAction(null);
        setShortcutError(null);
        return;
      }
      const combo = eventToShortcutCombo(e);
      if (!combo) {
        setShortcutError('请配合 Ctrl / Alt / ⌘ 或使用 F1–F12 功能键');
        return;
      }
      // 冲突检测
      const conflictDef = SHORTCUT_DEFINITIONS.find(
        (d) => d.id !== recordingAction && effectiveShortcuts[d.id] === combo,
      );
      if (conflictDef) {
        setShortcutError(`与「${conflictDef.label}」冲突，请换一个组合键`);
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
      setRecordingAction(null);
      setShortcutError(null);
      toast.success('快捷键已更新');
    };

    window.addEventListener('keydown', onKeyDown, true);
    return () => {
      win.__sedgeRecordingShortcut = false;
      window.removeEventListener('keydown', onKeyDown, true);
    };
  }, [recordingAction, shortcutOverrides, effectiveShortcuts]);

  const resetOneShortcut = useCallback(
    (id: ShortcutActionId) => {
      const next: ShortcutOverrides = { ...shortcutOverrides };
      delete next[id];
      setShortcutOverrides(next);
      saveShortcutOverrides(next);
      setShortcutError(null);
      if (recordingAction === id) setRecordingAction(null);
    },
    [recordingAction, shortcutOverrides],
  );

  const resetAllShortcuts = useCallback(() => {
    setShortcutOverrides({});
    saveShortcutOverrides({});
    setRecordingAction(null);
    setShortcutError(null);
    toast.success('已恢复全部默认快捷键');
  }, []);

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
    <div className="sedge-settings-enter sedge-app-shell absolute inset-0 z-30 flex min-h-0 overflow-hidden">
      {/* 左侧毛玻璃设置导航栏（与主侧栏统一默认宽度 244px，切换无跳动） */}
      <aside className="sedge-sidebar-glass flex w-[244px] shrink-0 flex-col border-r border-[var(--border-subtle)] px-3 py-3">
        <div
          data-tauri-drag-region
          className="mb-3 flex items-center gap-1.5 px-1"
        >
          <button
            type="button"
            onClick={onClose}
            title="返回工作空间"
            aria-label="返回工作空间"
            className="flex h-7 w-7 items-center justify-center rounded-lg text-[var(--sidebar-icon)] transition-colors hover:bg-[var(--bg-hover)] cursor-pointer"
          >
            <ArrowLeft className="h-4 w-4" />
          </button>
          <span
            data-tauri-drag-region
            className="select-none text-[0.9375rem] font-semibold text-[var(--fg-primary)]"
          >
            设置
          </span>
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
          })}
        </nav>
      </aside>

      {/* 右侧大留白卡片式设置详情区（顶部保留可拖动区域，使用 bg-app 底板衬托 surface 卡片层次） */}
      <div className="flex min-w-0 flex-1 flex-col bg-[var(--bg-app)]">
        <div data-tauri-drag-region className="h-10 shrink-0" />
        <div className="sedge-scroll flex-1 overflow-y-auto px-10 pb-8 pt-2">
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
                    value={uiTypo.canvasToolbarPosition ?? 'bottom'}
                    options={[
                      { value: 'left' as CanvasToolbarPositionId, label: '左侧' },
                      { value: 'bottom' as CanvasToolbarPositionId, label: '底部' },
                    ]}
                    onChange={(canvasToolbarPosition) => updateUiTypo({ canvasToolbarPosition })}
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
              <div className="mb-6 flex items-center justify-between gap-4">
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

              {shortcutError && (
                <div className="mb-4 rounded-lg border border-amber-500/30 bg-amber-500/10 px-3 py-2 text-[12.5px] text-[var(--warning)]">
                  {shortcutError}
                </div>
              )}

              {CUSTOMIZABLE_SHORTCUT_GROUPS.map((group, idx) => (
                <div key={group.title} className={idx > 0 ? 'mt-7' : ''}>
                  <h2 className="mb-2.5 text-[0.8125rem] font-semibold text-[var(--fg-primary)]">
                    {group.title}
                  </h2>
                  <SettingsCard>
                    {group.items.map((def) => {
                      const isRecording = recordingAction === def.id;
                      const currentCombo = effectiveShortcuts[def.id];
                      const isModified = currentCombo !== def.defaultCombo;
                      const parts = formatShortcutParts(currentCombo);
                      return (
                        <SettingsRow key={def.id} title={def.label} description={def.desc}>
                          <div className="flex items-center gap-1.5">
                            {isModified && !isRecording && (
                              <button
                                type="button"
                                title="恢复默认"
                                onClick={() => resetOneShortcut(def.id)}
                                className="flex h-7 w-7 items-center justify-center rounded-md text-[var(--fg-muted)] transition-colors hover:bg-[var(--bg-hover)] hover:text-[var(--fg-primary)] cursor-pointer"
                              >
                                <RotateCcw className="h-3.5 w-3.5" />
                              </button>
                            )}
                            <button
                              type="button"
                              onClick={() => {
                                setShortcutError(null);
                                setRecordingAction(isRecording ? null : def.id);
                              }}
                              className={`inline-flex h-8 min-w-[96px] items-center justify-center gap-1 rounded-lg border px-2.5 transition-colors cursor-pointer ${
                                isRecording
                                  ? 'border-[var(--accent)] bg-[var(--accent-soft)] text-[var(--accent)]'
                                  : isModified
                                  ? 'border-[var(--accent)]/40 bg-[var(--bg-surface)] hover:bg-[var(--bg-hover)]'
                                  : 'border-[var(--border-default)] bg-[var(--bg-surface)] hover:border-[var(--border-strong)] hover:bg-[var(--bg-hover)]'
                              }`}
                            >
                              {isRecording ? (
                                <span className="text-[12px] font-medium whitespace-nowrap">
                                  请按下快捷键…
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

              <div className="mt-7">
                <h2 className="mb-2.5 text-[0.8125rem] font-semibold text-[var(--fg-primary)]">
                  编辑与排版（内置）
                </h2>
                <SettingsCard>
                  {BUILTIN_SHORTCUT_ITEMS.map((item) => (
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
  );
}
