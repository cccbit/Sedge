import React from 'react';
import { t as i18nT, useTranslation } from '@sedge/i18n';

export interface UploadProgressState {
  readonly current: number;
  readonly total: number;
  readonly fileName: string;
}

export interface EditorUploadBannerProps {
  readonly uploading: boolean;
  readonly progress: UploadProgressState | null;
  readonly error: string | null;
  readonly onDismissError: () => void;
}

export const MAX_EDITOR_UPLOAD_BYTES = 200 * 1024 * 1024;

export function validateUploadFiles(files: readonly File[]): {
  readonly validFiles: File[];
  readonly errorMessage: string | null;
} {
  const rejected: string[] = [];
  const validFiles: File[] = [];
  for (const file of files) {
    const fileName = file.name || i18nT('editor:upload.unnamedFile');
    if (file.size <= 0) {
      rejected.push(i18nT('editor:upload.emptyFileError', { name: fileName }));
    } else if (file.size > MAX_EDITOR_UPLOAD_BYTES) {
      rejected.push(i18nT('editor:upload.fileTooLargeError', { name: fileName }));
    } else {
      validFiles.push(file);
    }
  }
  return {
    validFiles,
    errorMessage:
      rejected.length > 0 ? rejected.join(i18nT('editor:upload.errorSeparator')) : null,
  };
}

export async function fileToBase64(file: File): Promise<string> {
  return new Promise((resolve, reject) => {
    const reader = new FileReader();
    reader.onload = () => {
      const raw = String(reader.result ?? '');
      const idx = raw.indexOf(',');
      resolve(idx >= 0 ? raw.slice(idx + 1) : raw);
    };
    reader.onerror = () => reject(reader.error);
    reader.readAsDataURL(file);
  });
}

export const EditorUploadBanner: React.FC<EditorUploadBannerProps> = ({
  uploading,
  progress,
  error,
  onDismissError,
}) => {
  const { t } = useTranslation('editor');
  if (!uploading && !error) return null;

  return (
    <div
      className={`flex shrink-0 items-center justify-between gap-2 border-b px-4 py-1.5 text-[12px] ${
        error
          ? 'border-[var(--danger)]/30 bg-[var(--danger)]/10 text-[var(--danger)]'
          : 'border-[var(--border-subtle)] bg-[var(--bg-surface)] text-[var(--fg-secondary)]'
      }`}
      role={error ? 'alert' : 'status'}
    >
      <span className="min-w-0 flex-1 truncate">
        {error
          ? error
          : progress
            ? t('upload.uploadingWithProgress', {
                current: progress.current,
                total: progress.total,
                fileName: progress.fileName,
              })
            : t('upload.uploading')}
      </span>
      {error && (
        <button
          type="button"
          onClick={onDismissError}
          className="shrink-0 whitespace-nowrap rounded px-1.5 py-0.5 text-[11px] hover:bg-black/5 dark:hover:bg-white/10 cursor-pointer"
        >
          {t('upload.dismiss')}
        </button>
      )}
    </div>
  );
};
