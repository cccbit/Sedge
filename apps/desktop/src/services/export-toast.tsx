import React from 'react';
import { toast } from 'sonner';
import { AlertCircle, CheckCircle2, ExternalLink, FolderOpen, Loader2, X } from 'lucide-react';
import { formatBackendError, parseBackendErrorCode, t, useTranslation } from '@sedge/i18n';
import { isTauriRuntime, openExportedFile, revealExportedFile } from '../platform/tauri-adapter';

let exportToastSeq = 0;

/** 文件名过长时中间截断，始终保留完整扩展名 */
export function truncateMiddleFileName(fileName: string, maxLen = 28): string {
  if (fileName.length <= maxLen) return fileName;
  const dotIdx = fileName.lastIndexOf('.');
  const hasExt = dotIdx > 0 && dotIdx < fileName.length - 1 && fileName.length - dotIdx <= 10;
  const ext = hasExt ? fileName.slice(dotIdx) : '';
  const base = hasExt ? fileName.slice(0, dotIdx) : fileName;
  const budget = Math.max(8, maxLen - ext.length - 1);
  const head = Math.ceil(budget * 0.6);
  const tail = Math.max(2, budget - head);
  return `${base.slice(0, head)}…${base.slice(base.length - tail)}${ext}`;
}

export function extractBaseFileName(pathOrName: string): string {
  const parts = pathOrName.split(/[/\\]/);
  return parts[parts.length - 1] || pathOrName;
}

/** 将常见底层错误转化为简洁、可理解的本地化原因（优先基于后端结构化错误码） */
export function formatExportErrorMessage(err: unknown): string {
  const unknown = t('shell:exportToast.unknownError');
  const raw = err instanceof Error ? err.message : String(err ?? '');
  const parsed = parseBackendErrorCode(raw);
  if (parsed) {
    if (parsed.code === 'PERMISSION_DENIED') return t('shell:exportToast.errorPermission');
    if (parsed.code === 'DISK_FULL') return t('shell:exportToast.errorNoSpace');
    if (parsed.code === 'FILE_BUSY') return t('shell:exportToast.errorFileBusy');
    if (parsed.code === 'NOT_FOUND') return t('shell:exportToast.errorNotFound');
    return formatBackendError(err, 'shell:exportToast.unknownError');
  }
  const lower = raw.toLowerCase();
  if (
    lower.includes('permission') ||
    lower.includes('access is denied') ||
    lower.includes('eacces')
  ) {
    return t('shell:exportToast.errorPermission');
  }
  if (lower.includes('no space') || lower.includes('disk full') || lower.includes('enospc')) {
    return t('shell:exportToast.errorNoSpace');
  }
  if (lower.includes('being used') || lower.includes('busy') || lower.includes('ebusy')) {
    return t('shell:exportToast.errorFileBusy');
  }
  if (lower.includes('not found') || lower.includes('enoent')) {
    return t('shell:exportToast.errorNotFound');
  }
  const cleaned = raw.replace(/^Error:\s*/i, '').trim();
  return cleaned.length > 60 ? `${cleaned.slice(0, 60)}…` : cleaned || unknown;
}

export interface ExportSuccessOptions {
  /** 桌面端实际保存路径（用于打开/定位与悬停 title，不直接铺在文案中） */
  readonly savedPath?: string;
  /** 可选覆盖显示的文件名（不传则从 savedPath 提取） */
  readonly fileName?: string;
  /** 是否显示桌面端打开/定位按钮，默认按 isTauriRuntime() && Boolean(savedPath) */
  readonly allowOpen?: boolean;
}

interface ExportToastCardProps {
  readonly id: string;
  readonly state: 'loading' | 'success' | 'error';
  readonly fileName: string;
  readonly fullPath?: string;
  readonly errorMessage?: string;
  readonly allowOpen?: boolean;
  readonly onRetry?: () => void;
}

const ExportToastCard: React.FC<ExportToastCardProps> = ({
  id,
  state,
  fileName,
  fullPath,
  errorMessage,
  allowOpen,
  onRetry,
}) => {
  const { t: tr } = useTranslation(['shell', 'common']);
  const displayFileName = truncateMiddleFileName(fileName);
  const canOpenLocal = state === 'success' && allowOpen && Boolean(fullPath);

  const handleOpenFile = () => {
    if (!fullPath) return;
    void openExportedFile(fullPath).catch((err) => {
      toast.error(tr('shell:exportToast.openFileFailed', { reason: formatExportErrorMessage(err) }));
    });
  };

  const handleRevealFile = () => {
    if (!fullPath) return;
    void revealExportedFile(fullPath).catch((err) => {
      toast.error(tr('shell:exportToast.revealFileFailed', { reason: formatExportErrorMessage(err) }));
    });
  };

  const statusTitle =
    state === 'loading'
      ? tr('shell:exportToast.exporting')
      : state === 'success'
      ? tr('shell:exportToast.exportSuccess')
      : tr('shell:exportToast.exportFailed');

  return (
    <div
      role={state === 'error' ? 'alert' : 'status'}
      className="sedge-export-toast w-[308px] max-w-[calc(100vw-32px)] rounded-xl border border-[var(--border-default)] bg-[var(--bg-elevated)] px-3 py-2.5 text-[var(--fg-primary)] shadow-[var(--shadow-md)]"
    >
      <div className="flex items-start gap-2">
        <span className="mt-0.5 shrink-0">
          {state === 'loading' && (
            <Loader2 className="h-4 w-4 animate-spin text-[var(--info)]" />
          )}
          {state === 'success' && (
            <CheckCircle2 className="h-4 w-4 text-[var(--success)]" />
          )}
          {state === 'error' && (
            <AlertCircle className="h-4 w-4 text-[var(--danger)]" />
          )}
        </span>

        <div className="min-w-0 flex-1">
          <div className="text-[13px] font-semibold leading-5 text-[var(--fg-primary)]">
            {statusTitle}
          </div>

          {state === 'error' ? (
            errorMessage && (
              <div className="mt-1 break-words text-[12px] leading-snug text-[var(--fg-secondary)]">
                {errorMessage}
              </div>
            )
          ) : (
            <div
              className="mt-1 truncate text-[12px] font-medium leading-snug text-[var(--fg-primary)]/80"
              title={fullPath || fileName}
            >
              {displayFileName}
            </div>
          )}
        </div>

        <button
          type="button"
          aria-label={tr('shell:exportToast.dismissAria')}
          onClick={() => toast.dismiss(id)}
          className="-mr-0.5 -mt-0.5 flex h-5 w-5 shrink-0 items-center justify-center rounded-md text-[var(--fg-muted)] transition-colors hover:bg-[var(--bg-hover)] hover:text-[var(--fg-primary)] cursor-pointer"
        >
          <X className="h-3.5 w-3.5" />
        </button>
      </div>

      {canOpenLocal && (
        <div className="mt-2.5 flex flex-wrap items-center justify-end gap-1.5 pl-6">
          <button
            type="button"
            onClick={handleRevealFile}
            className="inline-flex h-[26px] items-center gap-1 rounded-md border border-[var(--border-default)] bg-[var(--bg-surface)] px-2 text-[11.5px] font-medium text-[var(--fg-primary)]/85 transition-colors hover:bg-[var(--bg-hover)] hover:text-[var(--fg-primary)] cursor-pointer"
          >
            <FolderOpen className="h-3 w-3 shrink-0" />
            {tr('shell:exportToast.revealInFolder')}
          </button>
          <button
            type="button"
            onClick={handleOpenFile}
            className="inline-flex h-[26px] items-center gap-1 rounded-md bg-[var(--accent)] px-2 text-[11.5px] font-medium text-[var(--accent-fg)] transition-opacity hover:opacity-90 cursor-pointer"
          >
            <ExternalLink className="h-3 w-3 shrink-0" />
            {tr('shell:exportToast.openFile')}
          </button>
        </div>
      )}

      {state === 'error' && onRetry && (
        <div className="mt-2 flex items-center justify-end pl-6">
          <button
            type="button"
            onClick={() => {
              toast.dismiss(id);
              onRetry();
            }}
            className="inline-flex h-[26px] items-center rounded-md bg-[var(--accent)] px-2.5 text-[11.5px] font-medium text-[var(--accent-fg)] transition-opacity hover:opacity-90 cursor-pointer"
          >
            {tr('common:actions.retry')}
          </button>
        </div>
      )}
    </div>
  );
};

export interface ExportToastController {
  readonly id: string;
  /** 启动延迟（约 1 秒后才显示「正在导出」，避免快速导出闪烁） */
  start(): void;
  /** 原地更新为导出成功卡片（停留 7 秒，悬停暂停） */
  success(opts: ExportSuccessOptions): void;
  /** 原地更新为导出失败卡片（提供可理解原因和可选「重试」） */
  error(err: unknown, onRetry?: () => void): void;
  /** 用户取消保存时静默销毁，不弹提示 */
  cancel(): void;
}

export function createExportToast(initialFileName: string): ExportToastController {
  exportToastSeq += 1;
  const id = `sedge-export-${Date.now()}-${exportToastSeq}`;
  let loadingTimer: number | null = null;
  let shownLoading = false;

  const clearTimer = () => {
    if (loadingTimer !== null) {
      window.clearTimeout(loadingTimer);
      loadingTimer = null;
    }
  };

  return {
    id,
    start() {
      clearTimer();
      loadingTimer = window.setTimeout(() => {
        shownLoading = true;
        toast.custom(
          () => (
            <ExportToastCard
              id={id}
              state="loading"
              fileName={initialFileName}
            />
          ),
          { id, duration: Infinity }
        );
      }, 1000);
    },
    success(opts) {
      clearTimer();
      const fileName =
        opts.fileName || (opts.savedPath ? extractBaseFileName(opts.savedPath) : initialFileName);
      const allowOpen = opts.allowOpen ?? (isTauriRuntime() && Boolean(opts.savedPath));
      toast.custom(
        () => (
          <ExportToastCard
            id={id}
            state="success"
            fileName={fileName}
            fullPath={opts.savedPath}
            allowOpen={allowOpen}
          />
        ),
        { id, duration: 7000 }
      );
    },
    error(err, onRetry) {
      clearTimer();
      toast.custom(
        () => (
          <ExportToastCard
            id={id}
            state="error"
            fileName={initialFileName}
            errorMessage={formatExportErrorMessage(err)}
            onRetry={onRetry}
          />
        ),
        { id, duration: 8000 }
      );
    },
    cancel() {
      clearTimer();
      if (shownLoading) {
        toast.dismiss(id);
      }
    },
  };
}
