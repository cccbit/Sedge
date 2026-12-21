import React, { useMemo } from 'react';
import { AlertTriangle, Check, CopyPlus, RotateCcw } from 'lucide-react';
import { computeLineDiff } from '@sedge/core';
import { Button } from '../primitives/Button';
import { Dialog, DialogContent } from '../primitives/Overlay';

export interface ExternalConflictDiffDialogProps {
  readonly open: boolean;
  readonly relativePath: string;
  readonly localContent: string;
  readonly externalContent: string;
  readonly onOpenChange: (open: boolean) => void;
  readonly onAdoptExternal: () => void;
  readonly onSaveLocalAsCopy: () => void;
  readonly onKeepLocal: () => void;
}

export function ExternalConflictDiffDialog({
  open,
  relativePath,
  localContent,
  externalContent,
  onOpenChange,
  onAdoptExternal,
  onSaveLocalAsCopy,
  onKeepLocal,
}: ExternalConflictDiffDialogProps) {
  const diffLines = useMemo(
    () => (open ? computeLineDiff(localContent, externalContent) : []),
    [open, localContent, externalContent]
  );

  const stats = useMemo(() => {
    let added = 0;
    let removed = 0;
    for (const d of diffLines) {
      if (d.type === 'added') added += 1;
      if (d.type === 'removed') removed += 1;
    }
    return { added, removed };
  }, [diffLines]);

  return (
    <Dialog open={open} onOpenChange={onOpenChange}>
      <DialogContent
        title="外部修改并发差异对比"
        description={`文件 notes/${relativePath} 已被外部程序修改，同时当前标签存在未落盘更改。请选择处理方式，绝不静默丢弃任何一方修改。`}
        className="max-w-4xl"
      >
        <div className="space-y-3">
          <div className="flex flex-wrap items-center justify-between gap-2 rounded-lg border border-amber-500/30 bg-amber-500/10 px-3 py-2 text-xs">
            <div className="flex items-center gap-2 text-[var(--fg-primary)]">
              <AlertTriangle className="h-4 w-4 text-[var(--warning)]" />
              <span>
                对比基准：<span className="text-[var(--danger)]">红色（-）= 当前内存编辑</span> ·{' '}
                <span className="text-[var(--success)]">绿色（+）= 外部磁盘最新版本</span>
              </span>
            </div>
            <span className="text-[11px] text-[var(--fg-muted)]">
              +{stats.added} 行 / -{stats.removed} 行
            </span>
          </div>

          <div className="sedge-scroll max-h-[380px] overflow-auto rounded-lg border border-[var(--border-subtle)] bg-[var(--bg-app)] font-[var(--font-mono)] text-[12px] leading-relaxed">
            {diffLines.map((item, idx) => (
              <div
                key={idx}
                className={`flex px-2 py-0.5 whitespace-pre-wrap break-all ${
                  item.type === 'added'
                    ? 'bg-emerald-500/14 text-[var(--fg-primary)]'
                    : item.type === 'removed'
                      ? 'bg-rose-500/14 text-[var(--fg-primary)]'
                      : 'text-[var(--fg-secondary)]'
                }`}
              >
                <span className="w-8 shrink-0 select-none text-right pr-2 opacity-45">
                  {item.leftLineNo ?? ''}
                </span>
                <span className="w-8 shrink-0 select-none text-right pr-2 opacity-45">
                  {item.rightLineNo ?? ''}
                </span>
                <span className="w-4 shrink-0 select-none font-semibold">
                  {item.type === 'added' ? '+' : item.type === 'removed' ? '-' : ' '}
                </span>
                <span className="min-w-0 flex-1">{item.text || ' '}</span>
              </div>
            ))}
          </div>

          <div className="flex flex-wrap items-center justify-end gap-2 pt-1">
            <Button variant="ghost" size="sm" onClick={onKeepLocal}>
              <Check className="h-3.5 w-3.5" />
              保留当前编辑
            </Button>
            <Button variant="secondary" size="sm" onClick={onSaveLocalAsCopy}>
              <CopyPlus className="h-3.5 w-3.5" />
              另存当前修改为副本并载入外部版
            </Button>
            <Button variant="primary" size="sm" onClick={onAdoptExternal}>
              <RotateCcw className="h-3.5 w-3.5" />
              采纳外部磁盘版本
            </Button>
          </div>
        </div>
      </DialogContent>
    </Dialog>
  );
}
