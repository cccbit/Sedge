import React from 'react';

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
    if (file.size <= 0) {
      rejected.push(`「${file.name || '未命名文件'}」为空文件（0 字节）`);
    } else if (file.size > MAX_EDITOR_UPLOAD_BYTES) {
      rejected.push(`「${file.name || '未命名文件'}」超过 200MB 上限`);
    } else {
      validFiles.push(file);
    }
  }
  return {
    validFiles,
    errorMessage: rejected.length > 0 ? rejected.join('；') : null,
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
      <span className="truncate">
        {error
          ? error
          : progress
            ? `正在上传附件 (${progress.current}/${progress.total})：${progress.fileName}`
            : '正在上传附件…'}
      </span>
      {error && (
        <button
          type="button"
          onClick={onDismissError}
          className="shrink-0 rounded px-1.5 py-0.5 text-[11px] hover:bg-black/5 dark:hover:bg-white/10 cursor-pointer"
        >
          关闭
        </button>
      )}
    </div>
  );
};
