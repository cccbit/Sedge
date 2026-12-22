import React, { useMemo, useState } from 'react';
import {
  Check,
  Clock,
  Copy,
  FileText,
  FolderOpen,
  HardDrive,
  Info,
  Lock,
  LockOpen,
  X,
} from 'lucide-react';
import { toast } from 'sonner';
import { CONTENT_KIND_META, type ContentKind } from '@sedge/shared-types';
import { extractReadableTextForDiff } from './doc-diff';

export interface DocumentInfoDrawerProps {
  readonly open: boolean;
  readonly onClose: () => void;
  readonly title: string;
  readonly relativePath: string;
  readonly rootPath: string | null;
  readonly contentKind: ContentKind;
  readonly content: string;
  readonly locked: boolean;
  readonly createdAtMs?: number;
  readonly updatedAtMs?: number;
  readonly wordCount?: number;
  readonly charCount?: number;
  readonly readingMinutes?: number;
  readonly canRevealInExplorer: boolean;
  readonly onRevealInExplorer: () => void;
}

function formatDateTime(ms?: number): string {
  if (!ms || !Number.isFinite(ms) || ms <= 0) return '—';
  const d = new Date(ms);
  const pad = (n: number) => String(n).padStart(2, '0');
  return `${d.getFullYear()}-${pad(d.getMonth() + 1)}-${pad(d.getDate())} ${pad(d.getHours())}:${pad(d.getMinutes())}`;
}

function formatBytes(bytes: number): string {
  if (!Number.isFinite(bytes) || bytes <= 0) return '0 B';
  if (bytes < 1024) return `${bytes} B`;
  if (bytes < 1024 * 1024) return `${(bytes / 1024).toFixed(1)} KB`;
  return `${(bytes / (1024 * 1024)).toFixed(2)} MB`;
}

export function DocumentInfoDrawer({
  open,
  onClose,
  title,
  relativePath,
  rootPath,
  contentKind,
  content,
  locked,
  createdAtMs,
  updatedAtMs,
  wordCount,
  charCount,
  readingMinutes,
  canRevealInExplorer,
  onRevealInExplorer,
}: DocumentInfoDrawerProps) {
  const [copiedKey, setCopiedKey] = useState<'rel' | 'abs' | null>(null);

  const stats = useMemo(() => {
    const byteSize = new TextEncoder().encode(content).length;
    const readable = extractReadableTextForDiff(content, contentKind);
    const lines = readable.replace(/\r\n/g, '\n').split('\n');
    const paragraphCount = lines.filter((l) => l.trim().length > 0).length;
    const headingCount = lines.filter((l) => /^#{1,6}\s+/.test(l.trim())).length;
    return { byteSize, paragraphCount, headingCount, lineCount: lines.length };
  }, [content, contentKind]);

  if (!open) return null;

  const normalizedRoot = rootPath ? rootPath.replace(/[\\/]+$/, '') : '';
  const sep = normalizedRoot.includes('\\') ? '\\' : '/';
  const fullDiskPath = normalizedRoot
    ? `${normalizedRoot}${sep}notes${sep}${relativePath.replace(/[\\/]+/g, sep)}`
    : `notes/${relativePath}`;

  const copyText = (value: string, key: 'rel' | 'abs', label: string) => {
    void navigator.clipboard?.writeText(value).then(() => {
      setCopiedKey(key);
      toast.success(`已复制${label}`);
      window.setTimeout(() => setCopiedKey((prev) => (prev === key ? null : prev)), 1500);
    });
  };

  const kindLabel = CONTENT_KIND_META[contentKind]?.label ?? contentKind;

  return (
    <div
      className="fixed inset-x-0 bottom-0 top-10 z-50 flex justify-end p-2"
      onMouseDown={(e) => {
        if (e.target === e.currentTarget) onClose();
      }}
    >
      <div
        role="dialog"
        aria-label="文档信息"
        className="flex h-full w-[min(340px,calc(100vw-16px))] flex-col overflow-hidden rounded-xl border border-[var(--border-default)] bg-[var(--bg-elevated)] font-[family-name:var(--font-ui)] text-[var(--fg-primary)] shadow-[var(--shadow-xl)]"
      >
        {/* 顶部标题栏 */}
        <div className="flex h-11 shrink-0 items-center justify-between border-b border-[var(--border-subtle)] px-4">
          <div className="flex items-center gap-2">
            <Info className="h-4 w-4 text-[var(--sidebar-icon)]" />
            <h2 className="text-[13.5px] font-semibold tracking-tight">文档信息</h2>
          </div>
          <button
            type="button"
            aria-label="关闭"
            onClick={onClose}
            className="flex h-7 w-7 cursor-pointer items-center justify-center rounded-md text-[var(--fg-muted)] transition-colors hover:bg-[var(--bg-hover)] hover:text-[var(--fg-primary)]"
          >
            <X className="h-4 w-4" />
          </button>
        </div>

        <div className="sedge-scroll flex-1 space-y-5 overflow-y-auto px-4 py-4">
          {/* 概览 */}
          <section className="space-y-3 border-b border-[var(--border-subtle)] pb-4">
            <div>
              <div className="truncate text-[14.5px] font-semibold text-[var(--fg-primary)]">
                {title || '未命名文档'}
              </div>
              <div className="mt-2 flex flex-wrap items-center gap-1.5 text-[11px]">
                <span className="rounded-md bg-[var(--bg-muted)] px-2 py-0.5 font-medium text-[var(--fg-secondary)]">
                  {kindLabel}
                </span>
                <span
                  className={`inline-flex items-center gap-1 rounded-md px-2 py-0.5 font-medium ${
                    locked
                      ? 'bg-amber-500/12 text-amber-600 dark:text-amber-400'
                      : 'bg-emerald-500/12 text-emerald-600 dark:text-emerald-400'
                  }`}
                >
                  {locked ? (
                    <>
                      <Lock className="h-3 w-3" />
                      已锁定
                    </>
                  ) : (
                    <>
                      <LockOpen className="h-3 w-3" />
                      可编辑
                    </>
                  )}
                </span>
              </div>
            </div>
            <div className="space-y-1.5 text-[12px]">
              <div className="flex items-center justify-between gap-2">
                <span className="inline-flex items-center gap-1.5 text-[var(--fg-muted)]">
                  <Clock className="h-3.5 w-3.5" />
                  创建时间
                </span>
                <span className="tabular-nums text-[var(--fg-secondary)]">
                  {formatDateTime(createdAtMs)}
                </span>
              </div>
              <div className="flex items-center justify-between gap-2">
                <span className="inline-flex items-center gap-1.5 text-[var(--fg-muted)]">
                  <Clock className="h-3.5 w-3.5" />
                  最近修改
                </span>
                <span className="tabular-nums text-[var(--fg-secondary)]">
                  {formatDateTime(updatedAtMs)}
                </span>
              </div>
            </div>
          </section>

          {/* 文档统计 */}
          <section className="border-b border-[var(--border-subtle)] pb-4">
            <div className="mb-2.5 flex items-center gap-1.5 text-[11.5px] font-medium text-[var(--fg-muted)]">
              <FileText className="h-3.5 w-3.5" />
              <span>统计</span>
            </div>
            <div className="grid grid-cols-2 gap-2">
              {typeof wordCount === 'number' && (
                <div className="rounded-lg bg-[var(--bg-surface)] px-3 py-2">
                  <div className="text-[11px] text-[var(--fg-muted)]">字数</div>
                  <div className="mt-0.5 text-[17px] font-semibold tabular-nums leading-tight text-[var(--fg-primary)]">
                    {wordCount.toLocaleString()}
                  </div>
                </div>
              )}
              {typeof charCount === 'number' && (
                <div className="rounded-lg bg-[var(--bg-surface)] px-3 py-2">
                  <div className="text-[11px] text-[var(--fg-muted)]">字符</div>
                  <div className="mt-0.5 text-[17px] font-semibold tabular-nums leading-tight text-[var(--fg-primary)]">
                    {charCount.toLocaleString()}
                  </div>
                </div>
              )}
              <div className="rounded-lg bg-[var(--bg-surface)] px-3 py-2">
                <div className="text-[11px] text-[var(--fg-muted)]">段落</div>
                <div className="mt-0.5 text-[17px] font-semibold tabular-nums leading-tight text-[var(--fg-primary)]">
                  {stats.paragraphCount.toLocaleString()}
                </div>
              </div>
              <div className="rounded-lg bg-[var(--bg-surface)] px-3 py-2">
                <div className="text-[11px] text-[var(--fg-muted)]">标题</div>
                <div className="mt-0.5 text-[17px] font-semibold tabular-nums leading-tight text-[var(--fg-primary)]">
                  {stats.headingCount.toLocaleString()}
                </div>
              </div>
              {typeof readingMinutes === 'number' && (
                <div className="rounded-lg bg-[var(--bg-surface)] px-3 py-2">
                  <div className="text-[11px] text-[var(--fg-muted)]">阅读时长</div>
                  <div className="mt-0.5 text-[15px] font-semibold tabular-nums leading-tight text-[var(--fg-primary)]">
                    约 {readingMinutes} 分钟
                  </div>
                </div>
              )}
              <div className="rounded-lg bg-[var(--bg-surface)] px-3 py-2">
                <div className="text-[11px] text-[var(--fg-muted)]">大小</div>
                <div className="mt-0.5 text-[15px] font-semibold tabular-nums leading-tight text-[var(--fg-primary)]">
                  {formatBytes(stats.byteSize)}
                </div>
              </div>
            </div>
          </section>

          {/* 存储位置 */}
          <section className="space-y-2.5">
            <div className="flex items-center gap-1.5 text-[11.5px] font-medium text-[var(--fg-muted)]">
              <HardDrive className="h-3.5 w-3.5" />
              <span>存储位置</span>
            </div>
            <div className="space-y-2 text-[12px]">
              <div>
                <div className="mb-1 flex items-center justify-between">
                  <span className="text-[11px] text-[var(--fg-muted)]">相对路径</span>
                  <button
                    type="button"
                    onClick={() => copyText(relativePath, 'rel', '相对路径')}
                    className="inline-flex cursor-pointer items-center gap-1 rounded px-1.5 py-0.5 text-[11px] text-[var(--fg-secondary)] transition-colors hover:bg-[var(--bg-hover)] hover:text-[var(--fg-primary)]"
                  >
                    {copiedKey === 'rel' ? (
                      <Check className="h-3 w-3 text-emerald-500" />
                    ) : (
                      <Copy className="h-3 w-3" />
                    )}
                    <span>{copiedKey === 'rel' ? '已复制' : '复制'}</span>
                  </button>
                </div>
                <div className="break-all rounded-lg bg-[var(--bg-muted)]/60 px-2.5 py-1.5 font-mono text-[11.5px] text-[var(--fg-secondary)]">
                  {relativePath}
                </div>
              </div>

              <div>
                <div className="mb-1 flex items-center justify-between">
                  <span className="text-[11px] text-[var(--fg-muted)]">本地路径</span>
                  <button
                    type="button"
                    onClick={() => copyText(fullDiskPath, 'abs', '本地路径')}
                    className="inline-flex cursor-pointer items-center gap-1 rounded px-1.5 py-0.5 text-[11px] text-[var(--fg-secondary)] transition-colors hover:bg-[var(--bg-hover)] hover:text-[var(--fg-primary)]"
                  >
                    {copiedKey === 'abs' ? (
                      <Check className="h-3 w-3 text-emerald-500" />
                    ) : (
                      <Copy className="h-3 w-3" />
                    )}
                    <span>{copiedKey === 'abs' ? '已复制' : '复制'}</span>
                  </button>
                </div>
                <div className="break-all rounded-lg bg-[var(--bg-muted)]/60 px-2.5 py-1.5 font-mono text-[11.5px] text-[var(--fg-secondary)]">
                  {fullDiskPath}
                </div>
              </div>

              {canRevealInExplorer && (
                <button
                  type="button"
                  onClick={onRevealInExplorer}
                  className="mt-1 flex h-8 w-full cursor-pointer items-center justify-center gap-1.5 rounded-lg border border-[var(--border-default)] bg-[var(--bg-surface)] text-[12px] font-medium text-[var(--fg-primary)] transition-colors hover:bg-[var(--bg-hover)]"
                >
                  <FolderOpen className="h-3.5 w-3.5" />
                  <span>在文件管理器中显示</span>
                </button>
              )}
            </div>
          </section>
        </div>
      </div>
    </div>
  );
}
