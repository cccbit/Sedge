import React, { useEffect, useMemo, useState } from 'react';
import { RotateCcw, Search, Trash2 } from 'lucide-react';
import { useTranslation } from '@sedge/i18n';
import type { TrashItem } from '@sedge/shared-types';
import { Dialog, DialogContent } from '../primitives/Overlay';
import { Button } from '../primitives/Button';
import { EmptyState } from '../primitives/Input';
import { ContentKindIcon, FolderNodeIcon } from './ContentKindIcon';

function formatTrashDisplayPath(relativePath: string): string {
  return relativePath.replace(/\.(doc\.json|board\.json|mindmap\.json|table|md)$/i, '');
}

export function TrashDialog({
  open,
  onOpenChange,
  items,
  onRestore,
  onPermanentDelete,
}: {
  open: boolean;
  onOpenChange: (open: boolean) => void;
  items: TrashItem[];
  onRestore: (trashId: string) => void;
  onPermanentDelete: (trashId: string) => void;
}) {
  const { t } = useTranslation('ui');
  const [confirmingId, setConfirmingId] = useState<string | null>(null);
  const [pendingIds, setPendingIds] = useState<Set<string>>(() => new Set());

  const runTrashAction = async (id: string, fn: () => void | Promise<void>) => {
    if (pendingIds.has(id)) return;
    setPendingIds((prev) => {
      const next = new Set(prev);
      next.add(id);
      return next;
    });
    try {
      await Promise.resolve(fn());
    } finally {
      setPendingIds((prev) => {
        if (!prev.has(id)) return prev;
        const next = new Set(prev);
        next.delete(id);
        return next;
      });
    }
  };
  const [query, setQuery] = useState('');

  const filteredItems = useMemo(() => {
    const trimmed = query.trim().toLowerCase();
    if (!trimmed) return items;
    return items.filter(
      (item) =>
        item.fileName.toLowerCase().includes(trimmed) ||
        item.originalRelativePath.toLowerCase().includes(trimmed)
    );
  }, [items, query]);

  useEffect(() => {
    if (!open) {
      setConfirmingId(null);
      setQuery('');
    }
  }, [open]);

  useEffect(() => {
    if (!confirmingId) return;
    const timer = window.setTimeout(() => setConfirmingId(null), 4000);
    return () => window.clearTimeout(timer);
  }, [confirmingId]);

  return (
    <Dialog open={open} onOpenChange={onOpenChange}>
      <DialogContent
        title={t('trash.title')}
        description={t('trash.description')}
        className="max-w-xl"
      >
        {items.length > 0 && (
          <div className="mb-2.5 flex items-center gap-2 rounded-lg border border-[var(--border-subtle)] bg-[var(--bg-app)] px-2.5 py-1.5">
            <Search className="h-3.5 w-3.5 shrink-0 text-[var(--fg-muted)]" />
            <input
              value={query}
              onChange={(e) => setQuery(e.target.value)}
              placeholder={t('trash.searchPlaceholder')}
              className="w-full bg-transparent text-xs text-[var(--fg-primary)] placeholder:text-[var(--fg-muted)] outline-none"
            />
          </div>
        )}
        {items.length === 0 ? (
          <EmptyState
            icon={<Trash2 className="h-5 w-5" />}
            title={t('trash.emptyTitle')}
            description={t('trash.emptyDescription')}
            className="py-8"
          />
        ) : filteredItems.length === 0 ? (
          <EmptyState
            icon={<Search className="h-5 w-5" />}
            title={t('trash.noMatchTitle')}
            description={t('trash.noMatchDescription')}
            className="py-8"
          />
        ) : (
          <div className="sedge-scroll max-h-[340px] space-y-1.5 overflow-y-auto pr-1">
            {filteredItems.map((item) => {
              const isConfirming = confirmingId === item.trashId;
              const displayName = formatTrashDisplayPath(item.fileName);
              const originalPath = formatTrashDisplayPath(item.originalRelativePath);
              return (
                <div
                  key={item.trashId}
                  className="flex flex-wrap items-center justify-between gap-2 rounded-lg border border-[var(--border-subtle)] bg-[var(--bg-surface)] px-3 py-2"
                >
                  <div className="flex min-w-0 flex-1 items-center gap-2.5">
                    {item.nodeType === 'folder' ? (
                      <FolderNodeIcon expanded={false} className="text-[var(--sidebar-icon)]" />
                    ) : item.icon ? (
                      <span className="inline-flex h-4 w-4 shrink-0 items-center justify-center text-[13px] leading-none">
                        {item.icon}
                      </span>
                    ) : item.contentKind ? (
                      <ContentKindIcon kind={item.contentKind} className="text-[var(--sidebar-icon)]" />
                    ) : null}
                    <div className="min-w-0 flex-1">
                      <div
                        title={displayName}
                        className="truncate text-[13px] font-medium text-[var(--fg-primary)]"
                      >
                        {displayName}
                      </div>
                      <div
                        title={originalPath}
                        className="truncate text-[11px] text-[var(--fg-muted)]"
                      >
                        {t('trash.originalLocation', { path: originalPath })}
                      </div>
                    </div>
                  </div>
                  <div className="flex shrink-0 flex-wrap items-center justify-end gap-1.5">
                    {isConfirming ? (
                      <>
                        <span className="text-[11px] text-[var(--danger)]">
                          {item.nodeType === 'folder'
                            ? t('trash.confirmDeleteFolder')
                            : t('trash.confirmDeleteFile')}
                        </span>
                        <Button
                          variant="danger"
                          size="xs"
                          disabled={pendingIds.has(item.trashId)}
                          loading={pendingIds.has(item.trashId)}
                          onClick={() => {
                            setConfirmingId(null);
                            void runTrashAction(item.trashId, () =>
                              onPermanentDelete(item.trashId)
                            );
                          }}
                        >
                          {t('trash.confirm')}
                        </Button>
                        <Button
                          variant="ghost"
                          size="xs"
                          disabled={pendingIds.has(item.trashId)}
                          onClick={() => setConfirmingId(null)}
                        >
                          {t('trash.cancel')}
                        </Button>
                      </>
                    ) : (
                      <>
                        <Button
                          variant="secondary"
                          size="xs"
                          disabled={pendingIds.has(item.trashId)}
                          loading={pendingIds.has(item.trashId)}
                          onClick={() =>
                            void runTrashAction(item.trashId, () => onRestore(item.trashId))
                          }
                        >
                          <RotateCcw className="h-3 w-3" />
                          {t('trash.restore')}
                        </Button>
                        <Button
                          variant="danger"
                          size="xs"
                          disabled={pendingIds.has(item.trashId)}
                          onClick={() => setConfirmingId(item.trashId)}
                        >
                          {t('trash.permanentDelete')}
                        </Button>
                      </>
                    )}
                  </div>
                </div>
              );
            })}
          </div>
        )}
      </DialogContent>
    </Dialog>
  );
}
