import React, { useEffect, useState } from 'react';
import { toast } from 'sonner';
import { useTranslation } from '@sedge/i18n';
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
  IconButton,
  Tooltip,
} from '@sedge/ui';
import { getPlatformAdapter } from '../platform';
import { isTauriRuntime } from '../platform/tauri-adapter';
import { useWorkspaceStore } from '../store/workspace-store';

export function SaveStatusIndicator() {
  const { t } = useTranslation(['shell', 'common']);
  const savingState = useWorkspaceStore((s) => s.savingState);
  const lastSaveError = useWorkspaceStore((s) => s.lastSaveError);
  const saveDocumentNow = useWorkspaceStore((s) => s.saveDocumentNow);

  return (
    <div className="flex h-7 w-7 shrink-0 items-center justify-center">
      {savingState === 'saving' && (
        <Tooltip content={t('shell:titleBar.saving')}>
          <span className="inline-flex items-center justify-center text-[var(--fg-muted)]">
            <Loader2 className="h-4 w-4 animate-spin" aria-label={t('shell:titleBar.savingAria')} />
          </span>
        </Tooltip>
      )}
      {savingState === 'error' && !lastSaveError?.message.includes('CONFLICT:') && (
        <Tooltip
          content={
            lastSaveError
              ? t('shell:titleBar.saveFailedWithReason', { reason: lastSaveError.message })
              : t('shell:titleBar.saveErrorRetry')
          }
        >
          <button
            type="button"
            aria-label={t('shell:titleBar.saveErrorRetry')}
            onClick={() => {
              const targetPath =
                lastSaveError?.path ?? useWorkspaceStore.getState().activeTabPath;
              if (!targetPath) return;
              void saveDocumentNow(targetPath).then((ok) => {
                if (ok) toast.success(t('shell:titleBar.saved'));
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
  const { t } = useTranslation(['shell', 'common']);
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
    let resizeTimer: number | null = null;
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
          if (resizeTimer !== null) window.clearTimeout(resizeTimer);
          resizeTimer = window.setTimeout(() => {
            resizeTimer = null;
            syncMax();
          }, 120);
        })
        .then((unlisten) => {
          if (disposed) unlisten();
          else unlistenResize = unlisten;
        })
        .catch(() => undefined);
    });
    return () => {
      disposed = true;
      if (resizeTimer !== null) window.clearTimeout(resizeTimer);
      if (unlistenResize) unlistenResize();
    };
  }, [isTauri, isMacOS]);

  return (
    <div
      data-tauri-drag-region
      className={
        embedded
          ? `flex h-10 shrink-0 items-center gap-1 ${isTauri && !isMacOS ? 'pr-0' : 'pr-2'}`
          : `flex h-10 shrink-0 items-center justify-between border-b border-[var(--border-subtle)] bg-[var(--bg-app)] ${
              isTauri && !isMacOS ? 'pr-0' : 'pr-2.5'
            } ${isTauri && isMacOS ? 'pl-[88px]' : 'pl-2.5'}`
      }
    >
      {/* 仅在非嵌入模式或侧栏收起时显示左侧展开按钮 */}
      {!embedded && (
        <div className="flex items-center gap-1.5">
          <IconButton
            label={sidebarOpen ? t('shell:titleBar.collapseSidebar') : t('shell:titleBar.expandSidebar')}
            shortcut="mod+\"
            onClick={toggleSidebar}
            className={sidebarOpen ? 'text-[var(--fg-primary)]' : ''}
          >
            <PanelLeft className="h-4 w-4" strokeWidth={1.75} />
          </IconButton>
        </div>
      )}

      {!embedded && <div data-tauri-drag-region className="h-full min-w-6 flex-1" />}

      {/* 保存状态固定宽度图标槽位（非嵌入或显式开启时显示） */}
      {showSaveStatus && <SaveStatusIndicator />}

      {/* 右侧搜索（仅在侧栏收起时显示）与窗口控件 */}
      <div data-tauri-drag-region className="flex shrink-0 items-center gap-1">
        {showSearch && (
          <IconButton
            label={t('shell:titleBar.quickSearch')}
            shortcut="mod+k / mod+p"
            onClick={onOpenSearch}
          >
            <Search className="h-4 w-4" strokeWidth={1.75} />
          </IconButton>
        )}

        {/* 页面更多设置（...）插槽：保留兼容 */}
        <div id="sedge-page-menu-slot" data-tauri-drag-region className="flex items-center" />

        {isTauri && !isMacOS && (
          <div data-tauri-drag-region className="ml-1 flex h-10 items-center">
            <button
              type="button"
              aria-label={t('shell:titleBar.minimize')}
              onClick={() => void win.minimize()}
              title={t('shell:titleBar.minimize')}
              className="flex h-10 w-[46px] cursor-pointer items-center justify-center text-[var(--sidebar-icon)] transition-colors hover:bg-[var(--bg-hover)] active:bg-[var(--bg-active)]"
            >
              <Minus className="h-4 w-4" strokeWidth={1.6} />
            </button>
            <button
              type="button"
              aria-label={isMaximized ? t('shell:titleBar.restoreWindow') : t('shell:titleBar.maximizeWindow')}
              onClick={() => void win.toggleMaximize()}
              title={isMaximized ? t('shell:titleBar.restore') : t('shell:titleBar.maximize')}
              className="flex h-10 w-[46px] cursor-pointer items-center justify-center text-[var(--sidebar-icon)] transition-colors hover:bg-[var(--bg-hover)] active:bg-[var(--bg-active)]"
            >
              {isMaximized ? (
                <Copy className="h-[13px] w-[13px] -scale-x-100" strokeWidth={1.6} />
              ) : (
                <Square className="h-[13px] w-[13px]" strokeWidth={1.6} />
              )}
            </button>
            <button
              type="button"
              aria-label={t('shell:titleBar.closeWindow')}
              onClick={() => void win.close()}
              title={t('shell:titleBar.closeWindow')}
              className="flex h-10 w-[46px] cursor-pointer items-center justify-center text-[var(--sidebar-icon)] transition-colors hover:bg-[#e81123] hover:text-white active:bg-[#f1707a] active:text-white"
            >
              <X className="h-[17px] w-[17px]" strokeWidth={1.6} />
            </button>
          </div>
        )}
      </div>
    </div>
  );
}
