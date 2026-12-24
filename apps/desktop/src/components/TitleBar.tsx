import React, { useEffect, useState } from 'react';
import { toast } from 'sonner';
import {
  AlertCircle,
  Copy,
  Loader2,
  Minus,
  PanelLeft,
  Search,
  Square,
  X,
} from 'lucide-react';
import {
  Button,
  Tooltip,
} from '@sedge/ui';
import { getPlatformAdapter } from '../platform';
import { isTauriRuntime } from '../platform/tauri-adapter';
import { useWorkspaceStore } from '../store/workspace-store';

export function SaveStatusIndicator() {
  const savingState = useWorkspaceStore((s) => s.savingState);
  const lastSaveError = useWorkspaceStore((s) => s.lastSaveError);
  const saveDocumentNow = useWorkspaceStore((s) => s.saveDocumentNow);

  return (
    <div className="flex h-7 w-7 shrink-0 items-center justify-center">
      {savingState === 'saving' && (
        <Tooltip content="正在保存…">
          <span className="inline-flex items-center justify-center text-[var(--fg-muted)]">
            <Loader2 className="h-4 w-4 animate-spin" aria-label="正在保存" />
          </span>
        </Tooltip>
      )}
      {savingState === 'error' && !lastSaveError?.message.includes('CONFLICT:') && (
        <Tooltip
          content={
            lastSaveError
              ? `保存失败：${lastSaveError.message}（点击重试）`
              : '保存异常，点击重试'
          }
        >
          <button
            type="button"
            aria-label="保存异常，点击重试"
            onClick={() => {
              const targetPath =
                lastSaveError?.path ?? useWorkspaceStore.getState().activeTabPath;
              if (!targetPath) return;
              void saveDocumentNow(targetPath).then((ok) => {
                if (ok) toast.success('已保存');
              });
            }}
            className="flex h-7 w-7 cursor-pointer items-center justify-center rounded-md text-[var(--danger)] transition-colors hover:bg-[var(--danger)]/10"
          >
            <AlertCircle className="h-4 w-4" />
          </button>
        </Tooltip>
      )}
    </div>
  );
}

export function TitleBar({
  onOpenSearch,
  embedded = false,
  showSearch = true,
  showSaveStatus = !embedded,
}: {
  onOpenSearch: () => void;
  embedded?: boolean;
  showSearch?: boolean;
  showSaveStatus?: boolean;
}) {
  const sidebarOpen = useWorkspaceStore((s) => s.sidebarOpen);
  const toggleSidebar = useWorkspaceStore((s) => s.toggleSidebar);

  const isTauri = isTauriRuntime();
  const isMacOS =
    typeof navigator !== 'undefined' &&
    /mac/i.test(navigator.platform || navigator.userAgent);
  const win = getPlatformAdapter().windowControls;
  const [isMaximized, setIsMaximized] = useState(false);

  useEffect(() => {
    if (!isTauri || isMacOS) return;
    let disposed = false;
    let unlistenResize: (() => void) | undefined;
    void import('@tauri-apps/api/window').then(({ getCurrentWindow }) => {
      if (disposed) return;
      const appWin = getCurrentWindow();
      const syncMax = () => {
        void appWin.isMaximized().then((max) => {
          if (!disposed) setIsMaximized(max);
        }).catch(() => undefined);
      };
      syncMax();
      void appWin
        .onResized(() => {
          syncMax();
        })
        .then((unlisten) => {
          if (disposed) unlisten();
          else unlistenResize = unlisten;
        })
        .catch(() => undefined);
    });
    return () => {
      disposed = true;
      if (unlistenResize) unlistenResize();
    };
  }, [isTauri, isMacOS]);

  return (
    <div
      data-tauri-drag-region
      className={
        embedded
          ? 'flex h-10 shrink-0 items-center gap-1 pr-2'
          : `flex h-10 shrink-0 items-center justify-between border-b border-[var(--border-subtle)] bg-[var(--bg-app)] pr-2.5 ${
              isTauri && isMacOS ? 'pl-[88px]' : 'pl-2.5'
            }`
      }
    >
      {/* 仅在非嵌入模式或侧栏收起时显示左侧展开按钮 */}
      {!embedded && (
        <div className="flex items-center gap-1.5">
          <Tooltip content={sidebarOpen ? '收起侧边栏 (Ctrl+\\)' : '展开侧边栏 (Ctrl+\\)'}>
            <Button
              variant="ghost"
              size="icon"
              aria-label={sidebarOpen ? '收起侧边栏' : '展开侧边栏'}
              onClick={toggleSidebar}
              className={sidebarOpen ? 'text-[var(--fg-primary)]' : ''}
            >
              <PanelLeft className="h-4 w-4" strokeWidth={1.75} />
            </Button>
          </Tooltip>
        </div>
      )}

      {!embedded && <div data-tauri-drag-region className="h-full min-w-6 flex-1" />}

      {/* 保存状态固定宽度图标槽位（非嵌入或显式开启时显示） */}
      {showSaveStatus && <SaveStatusIndicator />}

      {/* 右侧搜索（仅在侧栏收起时显示）与窗口控件 */}
      <div className="flex shrink-0 items-center gap-1">
        {showSearch && (
          <Tooltip content="快速搜索与跳转 (Ctrl+K / Ctrl+P)">
            <Button
              variant="ghost"
              size="icon"
              onClick={onOpenSearch}
              aria-label="搜索知识库"
            >
              <Search className="h-4 w-4" strokeWidth={1.75} />
            </Button>
          </Tooltip>
        )}

        {/* 页面更多设置（...）插槽：保留兼容 */}
        <div id="sedge-page-menu-slot" className="flex items-center" />

        {isTauri && !isMacOS && (
          <div className="ml-1 flex items-center border-l border-[var(--border-subtle)] pl-1">
            <Button
              variant="ghost"
              size="icon"
              aria-label="最小化"
              onClick={() => void win.minimize()}
              title="最小化"
              className="text-[var(--sidebar-icon)] hover:text-[var(--sidebar-icon)]"
            >
              <Minus className="h-4 w-4" strokeWidth={1.75} />
            </Button>
            <Button
              variant="ghost"
              size="icon"
              aria-label={isMaximized ? '还原窗口' : '最大化窗口'}
              onClick={() => void win.toggleMaximize()}
              title={isMaximized ? '还原' : '最大化'}
              className="text-[var(--sidebar-icon)] hover:text-[var(--sidebar-icon)]"
            >
              {isMaximized ? (
                <Copy className="h-3.5 w-3.5 -scale-x-100" strokeWidth={1.75} />
              ) : (
                <Square className="h-3.5 w-3.5" strokeWidth={1.75} />
              )}
            </Button>
            <Button
              variant="ghost"
              size="icon"
              aria-label="关闭窗口"
              onClick={() => void win.close()}
              title="关闭窗口"
              className="text-[var(--sidebar-icon)] hover:bg-[var(--danger)] hover:text-white"
            >
              <X className="h-4 w-4" strokeWidth={1.75} />
            </Button>
          </div>
        )}
      </div>
    </div>
  );
}
