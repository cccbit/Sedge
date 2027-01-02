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
} from 'lucide-react';
import { toast } from 'sonner';
import { extractSemanticDocumentView, getRevealInFileManagerLabel } from '@sedge/core';
import { formatNumber, useTranslation } from '@sedge/i18n';
import { CONTENT_KIND_META, type ContentKind } from '@sedge/shared-types';
import { Badge, Button, Drawer } from '@sedge/ui';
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
  const { t } = useTranslation(['shell', 'common']);
  const [copiedKey, setCopiedKey] = useState<'rel' | 'abs' | null>(null);

  const stats = useMemo(() => {
    const byteSize = new TextEncoder().encode(content).length;
    if (contentKind === 'markdown') {
      const semantic = extractSemanticDocumentView(relativePath, 'markdown', content);
      const plainLines = semantic.plainText
        .replace(/\r\n/g, '\n')
        .split('\n')
        .filter((l) => l.trim().length > 0);
      return {
        byteSize,
        paragraphCount: plainLines.length,
        headingCount: semantic.outline.length,
        lineCount: content.replace(/\r\n/g, '\n').split('\n').length,
      };
    }
    const readable = extractReadableTextForDiff(content, contentKind);
    const lines = readable.replace(/\r\n/g, '\n').split('\n');
    const paragraphCount = lines.filter((l) => l.trim().length > 0).length;
    const headingCount = lines.filter((l) => /^#{1,6}\s+/.test(l.trim())).length;
    return { byteSize, paragraphCount, headingCount, lineCount: lines.length };
  }, [content, contentKind, relativePath]);

  const normalizedRoot = rootPath ? rootPath.replace(/[\\/]+$/, '') : '';
  const sep = normalizedRoot.includes('\\') ? '\\' : '/';
  const fullDiskPath = normalizedRoot
    ? `${normalizedRoot}${sep}${relativePath.replace(/[\\/]+/g, sep)}`
    : relativePath;

  const copyText = (value: string, key: 'rel' | 'abs', label: string) => {
    void navigator.clipboard?.writeText(value).then(() => {
      setCopiedKey(key);
      toast.success(t('shell:docInfo.copiedToast', { label }));
      window.setTimeout(() => setCopiedKey((prev) => (prev === key ? null : prev)), 1500);
    });
  };

  const kindLabel = t(`common:contentKinds.${contentKind}`, {
    defaultValue: CONTENT_KIND_META[contentKind]?.label ?? contentKind,
  });

  return (
    <Drawer
      open={open}
      onClose={onClose}
      title={t('shell:docInfo.title')}
      icon={<Info className="h-4 w-4" strokeWidth={1.75} />}
      bodyClassName="sedge-scroll space-y-5 overflow-y-auto px-4 py-4"
    >
      {/* 概览 */}
      <section className="space-y-3 border-b border-[var(--border-subtle)] pb-4">
        <div>
          <div
            className="truncate text-[length:var(--text-md)] font-semibold text-[var(--fg-primary)]"
            title={title || t('common:untitled.document')}
          >
            {title || t('common:untitled.document')}
          </div>
          <div className="mt-2 flex flex-wrap items-center gap-1.5">
            <Badge tone="neutral">{kindLabel}</Badge>
            <Badge tone={locked ? 'warning' : 'success'}>
              {locked ? (
                <>
                  <Lock className="h-3 w-3" />
                  {t('shell:docInfo.locked')}
                </>
              ) : (
                <>
                  <LockOpen className="h-3 w-3" />
                  {t('shell:docInfo.editable')}
                </>
              )}
            </Badge>
          </div>
        </div>
        <div className="space-y-1.5 text-[length:var(--text-xs)]">
          <div className="flex items-center justify-between gap-2">
            <span className="inline-flex items-center gap-1.5 text-[var(--fg-muted)]">
              <Clock className="h-3.5 w-3.5" />
              {t('shell:docInfo.createdAt')}
            </span>
            <span className="tabular-nums text-[var(--fg-secondary)]">
              {formatDateTime(createdAtMs)}
            </span>
          </div>
          <div className="flex items-center justify-between gap-2">
            <span className="inline-flex items-center gap-1.5 text-[var(--fg-muted)]">
              <Clock className="h-3.5 w-3.5" />
              {t('shell:docInfo.updatedAt')}
            </span>
            <span className="tabular-nums text-[var(--fg-secondary)]">
              {formatDateTime(updatedAtMs)}
            </span>
          </div>
        </div>
      </section>

      {/* 文档统计 */}
      <section className="border-b border-[var(--border-subtle)] pb-4">
        <div className="mb-2.5 flex items-center gap-1.5 text-[length:var(--text-xs)] font-medium text-[var(--fg-muted)]">
          <FileText className="h-3.5 w-3.5" />
          <span>{t('shell:docInfo.stats')}</span>
        </div>
        <div className="grid grid-cols-2 gap-2">
          {typeof wordCount === 'number' && (
            <div className="rounded-[var(--radius-md)] bg-[var(--bg-surface)] px-3 py-2">
              <div className="text-[length:var(--text-2xs)] text-[var(--fg-muted)]">{t('shell:docInfo.words')}</div>
              <div className="mt-0.5 text-[length:var(--text-lg)] font-semibold tabular-nums leading-tight text-[var(--fg-primary)]">
                {formatNumber(wordCount)}
              </div>
            </div>
          )}
          {typeof charCount === 'number' && (
            <div className="rounded-[var(--radius-md)] bg-[var(--bg-surface)] px-3 py-2">
              <div className="text-[length:var(--text-2xs)] text-[var(--fg-muted)]">{t('shell:docInfo.chars')}</div>
              <div className="mt-0.5 text-[length:var(--text-lg)] font-semibold tabular-nums leading-tight text-[var(--fg-primary)]">
                {formatNumber(charCount)}
              </div>
            </div>
          )}
          <div className="rounded-[var(--radius-md)] bg-[var(--bg-surface)] px-3 py-2">
            <div className="text-[length:var(--text-2xs)] text-[var(--fg-muted)]">{t('shell:docInfo.paragraphs')}</div>
            <div className="mt-0.5 text-[length:var(--text-lg)] font-semibold tabular-nums leading-tight text-[var(--fg-primary)]">
              {formatNumber(stats.paragraphCount)}
            </div>
          </div>
          <div className="rounded-[var(--radius-md)] bg-[var(--bg-surface)] px-3 py-2">
            <div className="text-[length:var(--text-2xs)] text-[var(--fg-muted)]">{t('shell:docInfo.headings')}</div>
            <div className="mt-0.5 text-[length:var(--text-lg)] font-semibold tabular-nums leading-tight text-[var(--fg-primary)]">
              {formatNumber(stats.headingCount)}
            </div>
          </div>
          {typeof readingMinutes === 'number' && (
            <div className="rounded-[var(--radius-md)] bg-[var(--bg-surface)] px-3 py-2">
              <div className="text-[length:var(--text-2xs)] text-[var(--fg-muted)]">{t('shell:docInfo.readingTime')}</div>
              <div className="mt-0.5 text-[length:var(--text-md)] font-semibold tabular-nums leading-tight text-[var(--fg-primary)]">
                {t('shell:docInfo.readingMinutes', { count: readingMinutes })}
              </div>
            </div>
          )}
          <div className="rounded-[var(--radius-md)] bg-[var(--bg-surface)] px-3 py-2">
            <div className="text-[length:var(--text-2xs)] text-[var(--fg-muted)]">{t('shell:docInfo.size')}</div>
            <div className="mt-0.5 text-[length:var(--text-md)] font-semibold tabular-nums leading-tight text-[var(--fg-primary)]">
              {formatBytes(stats.byteSize)}
            </div>
          </div>
        </div>
      </section>

      {/* 存储位置 */}
      <section className="space-y-2.5">
        <div className="flex items-center gap-1.5 text-[length:var(--text-xs)] font-medium text-[var(--fg-muted)]">
          <HardDrive className="h-3.5 w-3.5" />
          <span>{t('shell:docInfo.storageLocation')}</span>
        </div>
        <div className="space-y-2 text-[length:var(--text-xs)]">
          <div>
            <div className="mb-1 flex items-center justify-between">
              <span className="text-[length:var(--text-2xs)] text-[var(--fg-muted)]">{t('shell:docInfo.relativePath')}</span>
              <button
                type="button"
                onClick={() => copyText(relativePath, 'rel', t('shell:docInfo.relativePath'))}
                className="inline-flex cursor-pointer items-center gap-1 rounded-[var(--radius-xs)] px-1.5 py-0.5 text-[length:var(--text-2xs)] text-[var(--fg-secondary)] transition-colors hover:bg-[var(--bg-hover)] hover:text-[var(--fg-primary)]"
              >
                {copiedKey === 'rel' ? (
                  <Check className="h-3 w-3 text-[var(--success)]" />
                ) : (
                  <Copy className="h-3 w-3" />
                )}
                <span>{copiedKey === 'rel' ? t('common:actions.copied') : t('common:actions.copy')}</span>
              </button>
            </div>
            <div className="break-all rounded-[var(--radius-md)] bg-[var(--bg-muted)]/60 px-2.5 py-1.5 font-mono text-[length:var(--text-2xs)] text-[var(--fg-secondary)]">
              {relativePath}
            </div>
          </div>

          <div>
            <div className="mb-1 flex items-center justify-between">
              <span className="text-[length:var(--text-2xs)] text-[var(--fg-muted)]">{t('shell:docInfo.localPath')}</span>
              <button
                type="button"
                onClick={() => copyText(fullDiskPath, 'abs', t('shell:docInfo.localPath'))}
                className="inline-flex cursor-pointer items-center gap-1 rounded-[var(--radius-xs)] px-1.5 py-0.5 text-[length:var(--text-2xs)] text-[var(--fg-secondary)] transition-colors hover:bg-[var(--bg-hover)] hover:text-[var(--fg-primary)]"
              >
                {copiedKey === 'abs' ? (
                  <Check className="h-3 w-3 text-[var(--success)]" />
                ) : (
                  <Copy className="h-3 w-3" />
                )}
                <span>{copiedKey === 'abs' ? t('common:actions.copied') : t('common:actions.copy')}</span>
              </button>
            </div>
            <div className="break-all rounded-[var(--radius-md)] bg-[var(--bg-muted)]/60 px-2.5 py-1.5 font-mono text-[length:var(--text-2xs)] text-[var(--fg-secondary)]">
              {fullDiskPath}
            </div>
          </div>

          {canRevealInExplorer && (
            <Button
              variant="secondary"
              size="md"
              onClick={onRevealInExplorer}
              className="mt-1 w-full text-[length:var(--text-xs)]"
            >
              <FolderOpen className="h-3.5 w-3.5" />
              <span>{getRevealInFileManagerLabel()}</span>
            </Button>
          )}
        </div>
      </section>
    </Drawer>
  );
}
