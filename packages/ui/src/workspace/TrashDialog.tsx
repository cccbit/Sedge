import React from 'react';
import { RotateCcw, Trash2 } from 'lucide-react';
import type { TrashItem } from '@sedge/shared-types';
import { Dialog, DialogContent } from '../primitives/Overlay';
import { Button } from '../primitives/Button';
import { EmptyState } from '../primitives/Input';
import { ContentKindIcon, FolderNodeIcon } from './ContentKindIcon';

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
  return (
    <Dialog open={open} onOpenChange={onOpenChange}>
      <DialogContent
        title="工作空间回收站"
        description="软删除的文档与文件夹暂存在 .sedge/trash/，可随时一键还原至原路径。"
        className="max-w-xl"
      >
        {items.length === 0 ? (
          <EmptyState
            icon={<Trash2 className="h-5 w-5" />}
            title="回收站为空"
            description="删除文档或文件夹时将默认先移入此处，保障本地数据安全。"
            className="py-8"
          />
        ) : (
          <div className="sedge-scroll max-h-[340px] space-y-1.5 overflow-y-auto pr-1">
            {items.map((item) => (
              <div
                key={item.trashId}
                className="flex items-center justify-between gap-3 rounded-lg border border-[var(--border-subtle)] bg-[var(--bg-surface)] px-3 py-2"
              >
                <div className="flex min-w-0 items-center gap-2.5">
                  {item.nodeType === 'folder' ? (
                    <FolderNodeIcon expanded={false} />
                  ) : item.contentKind ? (
                    <ContentKindIcon kind={item.contentKind} />
                  ) : null}
                  <div className="min-w-0">
                    <div className="truncate text-[13px] font-medium text-[var(--fg-primary)]">
                      {item.fileName}
                    </div>
                    <div className="truncate text-[11px] text-[var(--fg-muted)]">
                      原路径：notes/{item.originalRelativePath}
                    </div>
                  </div>
                </div>
                <div className="flex shrink-0 items-center gap-1.5">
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
                    onClick={() => onPermanentDelete(item.trashId)}
                  >
                    彻底删除
                  </Button>
                </div>
              </div>
            ))}
          </div>
        )}
      </DialogContent>
    </Dialog>
  );
}
