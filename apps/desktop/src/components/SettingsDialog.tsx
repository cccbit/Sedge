import React, { useMemo } from 'react';
import {
  Check,
  Database,
  FolderOpen,
  HardDrive,
  Images,
  Link2,
  Monitor,
  Moon,
  Palette,
  RefreshCw,
  Settings2,
  Sun,
  Trash2,
} from 'lucide-react';
import { getAllDocumentThemes } from '@sedge/core';
import type { AppThemeMode } from '@sedge/shared-types';
import { Badge, Button, Dialog, DialogContent } from '@sedge/ui';
import { isTauriRuntime } from '../platform/tauri-adapter';
import { useWorkspaceStore } from '../store/workspace-store';

export interface SettingsDialogProps {
  readonly open: boolean;
  readonly onOpenChange: (open: boolean) => void;
  readonly onOpenAssets: () => void;
  readonly onOpenSyncBackup: () => void;
  readonly onOpenTrash: () => void;
  readonly onRebuildIndex: () => void;
  readonly onPreferredLinkFormatChanged?: (format: 'relative-markdown' | 'wikilink') => void;
  readonly onDocumentThemeChanged?: (themeName: string) => void;
}

const THEME_OPTIONS: Array<{
  mode: AppThemeMode;
  label: string;
  desc: string;
  icon: React.ComponentType<{ className?: string }>;
}> = [
  { mode: 'light', label: '浅色', desc: '清透云母白', icon: Sun },
  { mode: 'dark', label: '深色', desc: '深邃石墨灰', icon: Moon },
  { mode: 'system', label: '跟随系统', desc: '自动适配外观', icon: Monitor },
];

export function SettingsDialog({
  open,
  onOpenChange,
  onOpenAssets,
  onOpenSyncBackup,
  onOpenTrash,
  onRebuildIndex,
  onPreferredLinkFormatChanged,
  onDocumentThemeChanged,
}: SettingsDialogProps) {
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
  const pickAndOpenWorkspace = useWorkspaceStore((s) => s.pickAndOpenWorkspace);
  const setPreferredLinkFormat = useWorkspaceStore((s) => s.setPreferredLinkFormat);

  const linkFormat = config?.preferredLinkFormat ?? 'relative-markdown';
  const allDocumentThemes = useMemo(() => getAllDocumentThemes(customThemes), [customThemes]);
  const activeDocThemeId = config?.defaultDocumentThemeId ?? globalDefaultDocumentThemeId;

  return (
    <Dialog open={open} onOpenChange={onOpenChange}>
      <DialogContent
        title="软件设置"
        description="配置 Sedge 外观主题、统一文档排版主题、本地知识库目录与数据维护。"
        className="max-w-xl"
      >
        <div className="sedge-scroll max-h-[72vh] space-y-5 overflow-y-auto pr-1 text-xs">
          {/* 外观主题 */}
          <section className="space-y-2">
            <div className="flex items-center gap-1.5 font-medium text-[var(--fg-primary)]">
              <Settings2 className="h-3.5 w-3.5 text-[var(--fg-muted)]" />
              <span>外观主题</span>
            </div>
            <div className="grid grid-cols-3 gap-2">
              {THEME_OPTIONS.map((opt) => {
                const Icon = opt.icon;
                const active = appThemeMode === opt.mode;
                return (
                  <button
                    key={opt.mode}
                    type="button"
                    onClick={() => setAppThemeMode(opt.mode)}
                    className={`flex flex-col items-start gap-1 rounded-lg border px-3 py-2.5 text-left transition-colors cursor-pointer ${
                      active
                        ? 'border-[var(--accent)] bg-[var(--accent-soft)] text-[var(--fg-primary)]'
                        : 'border-[var(--border-subtle)] bg-[var(--bg-surface)] text-[var(--fg-secondary)] hover:border-[var(--border-default)]'
                    }`}
                  >
                    <div className="flex w-full items-center justify-between">
                      <Icon className="h-4 w-4" />
                      {active && <Check className="h-3.5 w-3.5 text-[var(--accent)]" />}
                    </div>
                    <div className="font-medium text-[var(--fg-primary)]">{opt.label}</div>
                    <div className="text-[11px] text-[var(--fg-muted)]">{opt.desc}</div>
                  </button>
                );
              })}
            </div>
          </section>

          {/* 统一文档排版主题 */}
          <section className="space-y-2">
            <div className="flex items-center justify-between">
              <div className="flex items-center gap-1.5 font-medium text-[var(--fg-primary)]">
                <Palette className="h-3.5 w-3.5 text-[var(--fg-muted)]" />
                <span>文档排版主题</span>
              </div>
              <span className="text-[11px] text-[var(--fg-muted)]">统一应用于所有文档</span>
            </div>
            <div className="grid grid-cols-2 gap-2 sm:grid-cols-3">
              {allDocumentThemes.map((theme) => {
                const active = activeDocThemeId === theme.id;
                const palette =
                  resolvedAppColorScheme === 'dark' ? theme.dark : theme.light;
                return (
                  <button
                    key={theme.id}
                    type="button"
                    onClick={() => {
                      void setWorkspaceDefaultDocumentTheme(theme.id).then(() => {
                        onDocumentThemeChanged?.(theme.name);
                      });
                    }}
                    className={`flex flex-col items-start gap-1.5 rounded-lg border px-3 py-2.5 text-left transition-colors cursor-pointer ${
                      active
                        ? 'border-[var(--accent)] bg-[var(--accent-soft)]'
                        : 'border-[var(--border-subtle)] bg-[var(--bg-surface)] hover:border-[var(--border-default)]'
                    }`}
                  >
                    <div className="flex w-full items-center justify-between gap-2">
                      <div className="flex items-center gap-1">
                        <span
                          className="h-3.5 w-3.5 rounded-full border border-black/15"
                          style={{ backgroundColor: palette.background }}
                        />
                        <span
                          className="h-3.5 w-3.5 rounded-full border border-black/15"
                          style={{ backgroundColor: palette.textPrimary }}
                        />
                        <span
                          className="h-3.5 w-3.5 rounded-full border border-black/15"
                          style={{ backgroundColor: palette.accentColor }}
                        />
                      </div>
                      {active && <Check className="h-3.5 w-3.5 shrink-0 text-[var(--accent)]" />}
                    </div>
                    <div className="w-full truncate font-medium text-[var(--fg-primary)]">
                      {theme.name}
                    </div>
                    {theme.description && (
                      <div className="w-full truncate text-[10.5px] text-[var(--fg-muted)]">
                        {theme.description}
                      </div>
                    )}
                  </button>
                );
              })}
            </div>
          </section>

          {/* 工作空间目录 */}
          <section className="space-y-2">
            <div className="flex items-center gap-1.5 font-medium text-[var(--fg-primary)]">
              <FolderOpen className="h-3.5 w-3.5 text-[var(--fg-muted)]" />
              <span>知识库目录 (Vault)</span>
            </div>
            <div className="flex items-center justify-between gap-3 rounded-lg border border-[var(--border-subtle)] bg-[var(--bg-surface)] px-3 py-2.5">
              <div className="min-w-0 flex-1">
                <div className="truncate font-medium text-[var(--fg-primary)]">
                  {config?.name ?? 'Sedge 知识库'}
                </div>
                <div className="mt-0.5 truncate text-[11px] text-[var(--fg-muted)]">
                  {isTauriRuntime() ? rootPath : '当前为浏览器本地预览模式'}
                </div>
              </div>
              {isTauriRuntime() && (
                <Button
                  variant="secondary"
                  size="sm"
                  onClick={() => {
                    onOpenChange(false);
                    void pickAndOpenWorkspace();
                  }}
                >
                  切换目录…
                </Button>
              )}
            </div>
          </section>

          {/* 双向链接默认格式 */}
          <section className="space-y-2">
            <div className="flex items-center gap-1.5 font-medium text-[var(--fg-primary)]">
              <Link2 className="h-3.5 w-3.5 text-[var(--fg-muted)]" />
              <span>新建双链写入格式</span>
            </div>
            <div className="grid grid-cols-2 gap-2">
              <button
                type="button"
                onClick={() => {
                  void setPreferredLinkFormat('relative-markdown').then(() => {
                    onPreferredLinkFormatChanged?.('relative-markdown');
                  });
                }}
                className={`flex flex-col items-start gap-1 rounded-lg border px-3 py-2.5 text-left transition-colors cursor-pointer ${
                  linkFormat === 'relative-markdown'
                    ? 'border-[var(--accent)] bg-[var(--accent-soft)]'
                    : 'border-[var(--border-subtle)] bg-[var(--bg-surface)] hover:border-[var(--border-default)]'
                }`}
              >
                <div className="flex w-full items-center justify-between font-medium text-[var(--fg-primary)]">
                  <span>标准相对 Markdown</span>
                  {linkFormat === 'relative-markdown' && (
                    <Check className="h-3.5 w-3.5 text-[var(--accent)]" />
                  )}
                </div>
                <div className="text-[11px] text-[var(--fg-muted)]">[标题](./相对路径.md)</div>
              </button>

              <button
                type="button"
                onClick={() => {
                  void setPreferredLinkFormat('wikilink').then(() => {
                    onPreferredLinkFormatChanged?.('wikilink');
                  });
                }}
                className={`flex flex-col items-start gap-1 rounded-lg border px-3 py-2.5 text-left transition-colors cursor-pointer ${
                  linkFormat === 'wikilink'
                    ? 'border-[var(--accent)] bg-[var(--accent-soft)]'
                    : 'border-[var(--border-subtle)] bg-[var(--bg-surface)] hover:border-[var(--border-default)]'
                }`}
              >
                <div className="flex w-full items-center justify-between font-medium text-[var(--fg-primary)]">
                  <span>WikiLink 双链</span>
                  {linkFormat === 'wikilink' && (
                    <Check className="h-3.5 w-3.5 text-[var(--accent)]" />
                  )}
                </div>
                <div className="text-[11px] text-[var(--fg-muted)]">[[文档路径]]</div>
              </button>
            </div>
          </section>

          {/* 索引、同步与存储维护 */}
          <section className="space-y-2">
            <div className="flex items-center gap-1.5 font-medium text-[var(--fg-primary)]">
              <Database className="h-3.5 w-3.5 text-[var(--fg-muted)]" />
              <span>数据、索引与备份</span>
            </div>
            <div className="divide-y divide-[var(--border-subtle)] rounded-lg border border-[var(--border-subtle)] bg-[var(--bg-surface)]">
              <div className="flex items-center justify-between gap-3 px-3 py-2.5">
                <div>
                  <div className="font-medium text-[var(--fg-primary)]">SQLite 本地派生索引</div>
                  <div className="mt-0.5 text-[11px] text-[var(--fg-muted)]">
                    分词器：{indexStatus?.tokenizerName ?? '初始化中'} · 已索引{' '}
                    {indexStatus?.indexedDocumentCount ?? 0} 篇文档
                  </div>
                </div>
                <Button variant="secondary" size="xs" onClick={onRebuildIndex}>
                  <RefreshCw className="h-3 w-3" />
                  重建索引
                </Button>
              </div>

              <div className="flex items-center justify-between gap-3 px-3 py-2.5">
                <div className="flex items-center gap-2">
                  <HardDrive className="h-3.5 w-3.5 text-[var(--fg-muted)]" />
                  <div>
                    <div className="font-medium text-[var(--fg-primary)]">同步、快照与整库备份</div>
                    <div className="mt-0.5 text-[11px] text-[var(--fg-muted)]">
                      管理本地快照、ZIP 导出与增量同步
                    </div>
                  </div>
                </div>
                <Button
                  variant="secondary"
                  size="xs"
                  onClick={() => {
                    onOpenChange(false);
                    onOpenSyncBackup();
                  }}
                >
                  打开管理
                </Button>
              </div>

              <div className="flex items-center justify-between gap-3 px-3 py-2.5">
                <div className="flex items-center gap-2">
                  <Images className="h-3.5 w-3.5 text-[var(--fg-muted)]" />
                  <div>
                    <div className="flex items-center gap-1.5 font-medium text-[var(--fg-primary)]">
                      <span>附件库与孤立清理</span>
                      <Badge>{assets.length}</Badge>
                    </div>
                    <div className="mt-0.5 text-[11px] text-[var(--fg-muted)]">
                      浏览所有本地图片/附件并清理未引用文件
                    </div>
                  </div>
                </div>
                <Button
                  variant="secondary"
                  size="xs"
                  onClick={() => {
                    onOpenChange(false);
                    onOpenAssets();
                  }}
                >
                  管理附件
                </Button>
              </div>

              <div className="flex items-center justify-between gap-3 px-3 py-2.5">
                <div className="flex items-center gap-2">
                  <Trash2 className="h-3.5 w-3.5 text-[var(--fg-muted)]" />
                  <div>
                    <div className="flex items-center gap-1.5 font-medium text-[var(--fg-primary)]">
                      <span>回收站</span>
                      <Badge>{trashItems.length}</Badge>
                    </div>
                    <div className="mt-0.5 text-[11px] text-[var(--fg-muted)]">
                      恢复误删笔记或彻底释放磁盘空间
                    </div>
                  </div>
                </div>
                <Button
                  variant="secondary"
                  size="xs"
                  onClick={() => {
                    onOpenChange(false);
                    onOpenTrash();
                  }}
                >
                  查看回收站
                </Button>
              </div>
            </div>
          </section>
        </div>
      </DialogContent>
    </Dialog>
  );
}
