import React, { useEffect, useMemo, useState } from 'react';
import { RotateCcw, Search, Trash2 } from 'lucide-react';
import type { TrashItem } from '@sedge/shared-types';
import { Dialog, DialogContent } from '../primitives/Overlay';
import { Button } from '../primitives/Button';
import { EmptyState } from '../primitives/Input';
import { ContentKindIcon, FolderNodeIcon } from './ContentKindIcon';

function formatTrashDisplayPath(relativePath: string): string {
  return relativePath.replace(/\.(doc\.json|canvas\.json|mindmap\.json|table|md)$/i, '');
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
  const [confirmingId, setConfirmingId] = useState<string | null>(null);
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
        title="回收站"
        description="已删除的文档与文件夹会暂存在这里，可随时一键还原到原位置。"
        className="max-w-xl"
      >
        {items.length > 0 && (
          <div className="mb-2.5 flex items-center gap-2 rounded-lg border border-[var(--border-subtle)] bg-[var(--bg-app)] px-2.5 py-1.5">
            <Search className="h-3.5 w-3.5 shrink-0 text-[var(--fg-muted)]" />
            <input
              value={query}
              onChange={(e) => setQuery(e.target.value)}
              placeholder="搜索已删除的文档或文件夹…"
              className="w-full bg-transparent text-xs text-[var(--fg-primary)] placeholder:text-[var(--fg-muted)] outline-none"
            />
          </div>
        )}
        {items.length === 0 ? (
          <EmptyState
            icon={<Trash2 className="h-5 w-5" />}
            title="回收站为空"
            description="删除文档或文件夹时将默认先移入此处，保障本地数据安全。"
            className="py-8"
          />
        ) : filteredItems.length === 0 ? (
          <EmptyState
            icon={<Search className="h-5 w-5" />}
            title="未找到匹配的项"
            description="尝试更换关键词查看其他已删除内容。"
            className="py-8"
          />
        ) : (
          <div className="sedge-scroll max-h-[340px] space-y-1.5 overflow-y-auto pr-1">
            {filteredItems.map((item) => {
              const isConfirming = confirmingId === item.trashId;
              return (
                <div
                  key={item.trashId}
                  className="flex items-center justify-between gap-3 rounded-lg border border-[var(--border-subtle)] bg-[var(--bg-surface)] px-3 py-2"
                >
                  <div className="flex min-w-0 items-center gap-2.5">
                    {item.nodeType === 'folder' ? (
                      <FolderNodeIcon expanded={false} className="text-[var(--sidebar-icon)]" />
                    ) : item.icon ? (
                      <span className="inline-flex h-4 w-4 shrink-0 items-center justify-center text-[13px] leading-none">
                        {item.icon}
                      </span>
                    ) : item.contentKind ? (
                      <ContentKindIcon kind={item.contentKind} className="text-[var(--sidebar-icon)]" />
                    ) : null}
                    <div className="min-w-0">
                      <div className="truncate text-[13px] font-medium text-[var(--fg-primary)]">
                        {formatTrashDisplayPath(item.fileName)}
                      </div>
                      <div className="truncate text-[11px] text-[var(--fg-muted)]">
                        原位置：{formatTrashDisplayPath(item.originalRelativePath)}
                      </div>
                    </div>
                  </div>
                  <div className="flex shrink-0 items-center gap-1.5">
                    {isConfirming ? (
                      <>
                        <span className="text-[11px] text-[var(--danger)]">
                          {item.nodeType === 'folder' ? '含子文档，确认永久删除？' : '确认永久删除？'}
                        </span>
                        <Button
                          variant="danger"
                          size="xs"
                          onClick={() => {
                            setConfirmingId(null);
                            onPermanentDelete(item.trashId);
                          }}
                        >
                          确认
                        </Button>
                        <Button
                          variant="ghost"
                          size="xs"
                          onClick={() => setConfirmingId(null)}
                        >
                          取消
                        </Button>
                      </>
                    ) : (
                      <>
                        <Button
                          variant="secondary"
                          size="xs"
                          onClick={() => onRestore(item.trashId)}
                        >
                          <RotateCcw className="h-3 w-3" />
                          还原
                        </Button>
                        <Button
                          variant="danger"
                          size="xs"
                          onClick={() => setConfirmingId(item.trashId)}
                        >
                          彻底删除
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
