import React from 'react';
import {
  Maximize2,
  Minus,
  Monitor,
  Moon,
  PanelLeft,
  Search,
  Square,
  Sun,
  X,
} from 'lucide-react';
import type { AppThemeMode } from '@sedge/shared-types';
import {
  Button,
  DropdownMenu,
  DropdownMenuContent,
  DropdownMenuItem,
  DropdownMenuTrigger,
  Tooltip,
} from '@sedge/ui';
import { getPlatformAdapter } from '../platform';
import { isTauriRuntime } from '../platform/tauri-adapter';
import { useWorkspaceStore } from '../store/workspace-store';

export function TitleBar({ onOpenSearch }: { onOpenSearch: () => void }) {
  const sidebarOpen = useWorkspaceStore((s) => s.sidebarOpen);
  const focusMode = useWorkspaceStore((s) => s.focusMode);
  const appThemeMode = useWorkspaceStore((s) => s.appThemeMode);
  const savingState = useWorkspaceStore((s) => s.savingState);
  const toggleSidebar = useWorkspaceStore((s) => s.toggleSidebar);
  const toggleFocusMode = useWorkspaceStore((s) => s.toggleFocusMode);
  const setAppThemeMode = useWorkspaceStore((s) => s.setAppThemeMode);

  const isTauri = isTauriRuntime();
  const isMacOS =
    typeof navigator !== 'undefined' &&
    /mac/i.test(navigator.platform || navigator.userAgent);
  const win = getPlatformAdapter().windowControls;

  const ThemeIcon =
    appThemeMode === 'dark' ? Moon : appThemeMode === 'light' ? Sun : Monitor;

  const themeOptions: Array<{ mode: AppThemeMode; label: string; icon: React.ReactNode }> = [
    { mode: 'light', label: '浅色应用外壳', icon: <Sun className="h-3.5 w-3.5" /> },
    { mode: 'dark', label: '深色应用外壳', icon: <Moon className="h-3.5 w-3.5" /> },
    { mode: 'system', label: '跟随系统外观', icon: <Monitor className="h-3.5 w-3.5" /> },
  ];

  return (
    <header
      data-tauri-drag-region
      className={`flex h-10 shrink-0 items-center justify-between border-b border-[var(--border-subtle)] bg-[var(--bg-app)] pr-2.5 ${
        isTauri && isMacOS ? 'pl-[88px]' : 'pl-2.5'
      }`}
    >
      {/* 左侧品牌与侧栏控制 */}
      <div className="flex items-center gap-1.5">
        <div
          data-tauri-drag-region
          className="flex items-center gap-2 pr-1.5 text-[13px] font-semibold tracking-tight text-[var(--fg-primary)]"
        >
          <span className="flex h-5 w-5 items-center justify-center rounded-md bg-[var(--accent)] text-[11px] font-bold text-white shadow-xs">
            S
          </span>
          <span>Sedge</span>
        </div>

        <Tooltip content={sidebarOpen ? '收起侧边栏 (Ctrl+\\)' : '展开侧边栏 (Ctrl+\\)'}>
          <Button
            variant="ghost"
            size="icon"
            onClick={toggleSidebar}
            className={sidebarOpen ? 'text-[var(--fg-primary)]' : ''}
          >
            <PanelLeft className="h-4 w-4" strokeWidth={1.75} />
          </Button>
        </Tooltip>

        {savingState === 'saving' && (
          <span className="ml-1 text-[11px] text-[var(--fg-muted)]">正在保存…</span>
        )}
        {savingState === 'error' && (
          <span className="ml-1 text-[11px] text-[var(--danger)]">保存异常</span>
        )}
      </div>

      {/* 右侧搜索、专注模式、应用主题与窗口控件 */}
      <div className="flex items-center gap-1">
        <Tooltip content="搜索知识库 (Ctrl+K)">
          <Button
            variant="ghost"
            size="icon"
            onClick={onOpenSearch}
            aria-label="搜索知识库"
          >
            <Search className="h-4 w-4" strokeWidth={1.75} />
          </Button>
        </Tooltip>

        <Tooltip content={focusMode ? '退出专注模式' : '沉浸专注模式'}>
          <Button
            variant="ghost"
            size="icon"
            onClick={toggleFocusMode}
            className={focusMode ? 'bg-[var(--accent-soft)] text-[var(--accent)]' : ''}
          >
            <Maximize2 className="h-3.5 w-3.5" strokeWidth={1.75} />
          </Button>
        </Tooltip>

        <DropdownMenu>
          <DropdownMenuTrigger asChild>
            <Button variant="ghost" size="icon" title="切换应用外壳主题">
              <ThemeIcon className="h-4 w-4" strokeWidth={1.75} />
            </Button>
          </DropdownMenuTrigger>
          <DropdownMenuContent align="end">
            {themeOptions.map((opt) => (
              <DropdownMenuItem
                key={opt.mode}
                onSelect={() => setAppThemeMode(opt.mode)}
              >
                <span className="text-[var(--fg-muted)]">{opt.icon}</span>
                <span className="flex-1">{opt.label}</span>
                {appThemeMode === opt.mode && (
                  <span className="h-1.5 w-1.5 rounded-full bg-[var(--accent)]" />
                )}
              </DropdownMenuItem>
            ))}
          </DropdownMenuContent>
        </DropdownMenu>


        {isTauri && !isMacOS && (
          <div className="ml-1 flex items-center border-l border-[var(--border-subtle)] pl-1">
            <Button variant="ghost" size="icon" onClick={() => void win.minimize()} title="最小化">
              <Minus className="h-3.5 w-3.5" />
            </Button>
            <Button
              variant="ghost"
              size="icon"
              onClick={() => void win.toggleMaximize()}
              title="最大化 / 还原"
            >
              <Square className="h-3 w-3" />
            </Button>
            <Button
              variant="ghost"
              size="icon"
              onClick={() => void win.close()}
              title="关闭窗口"
              className="hover:bg-[var(--danger)] hover:text-white"
            >
              <X className="h-3.5 w-3.5" />
            </Button>
          </div>
        )}
      </div>
    </header>
  );
}
