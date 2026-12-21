import React from 'react';
import { AlertTriangle, FileOutput, ShieldCheck } from 'lucide-react';
import { Button } from '../primitives/Button';
import { Badge } from '../primitives/Input';
import { Dialog, DialogContent } from '../primitives/Overlay';

export interface LossyWarningItem {
  readonly code: string;
  readonly label: string;
  readonly count: number;
  readonly detail: string;
}

export interface LossyConvertDialogProps {
  readonly open: boolean;
  readonly sourcePath: string;
  readonly warnings: LossyWarningItem[];
  readonly markdownPreview: string;
  readonly onOpenChange: (open: boolean) => void;
  readonly onConfirmSaveAsMarkdown: () => void;
}

export function LossyConvertDialog({
  open,
  sourcePath,
  warnings,
  markdownPreview,
  onOpenChange,
  onConfirmSaveAsMarkdown,
}: LossyConvertDialogProps) {
  return (
    <Dialog open={open} onOpenChange={onOpenChange}>
      <DialogContent
        title="富文本转换为 Markdown 笔记（有损降级确认）"
        description={`将 notes/${sourcePath} 转换为标准 .md 笔记。为确保数据安全，系统将另存为新的 .md 文件并完整保留原 .doc.json 文档。`}
        className="max-w-2xl"
      >
        <div className="space-y-3">
          {warnings.length > 0 ? (
            <div className="rounded-lg border border-amber-500/30 bg-amber-500/10 p-3 text-xs">
              <div className="mb-2 flex items-center gap-1.5 font-medium text-[var(--fg-primary)]">
                <AlertTriangle className="h-4 w-4 text-[var(--warning)]" />
                <span>以下富文本专属特性将在转换为 Markdown 时按规则降级：</span>
              </div>
              <ul className="space-y-1.5">
                {warnings.map((w) => (
                  <li
                    key={w.code}
                    className="flex items-start justify-between gap-2 rounded bg-[var(--bg-surface)]/80 px-2.5 py-1.5"
                  >
                    <div>
                      <div className="font-medium text-[var(--fg-primary)]">{w.label}</div>
                      <div className="text-[11px] text-[var(--fg-muted)]">{w.detail}</div>
                    </div>
                    <Badge tone="accent">{w.count} 处</Badge>
                  </li>
                ))}
              </ul>
            </div>
          ) : (
            <div className="flex items-center gap-2 rounded-lg border border-emerald-500/30 bg-emerald-500/10 px-3 py-2 text-xs text-[var(--fg-primary)]">
              <ShieldCheck className="h-4 w-4 text-[var(--success)]" />
              <span>当前文档内容全部为标准通用块与行内格式，本次转换无样式降级。</span>
            </div>
          )}

          <div>
            <div className="mb-1 text-[11px] font-medium text-[var(--fg-muted)]">
              目标 Markdown 输出预览
            </div>
            <pre className="sedge-scroll max-h-52 overflow-auto rounded-lg border border-[var(--border-subtle)] bg-[var(--bg-app)] p-3 font-[var(--font-mono)] text-[12px] text-[var(--fg-secondary)]">
              <code>{markdownPreview}</code>
            </pre>
          </div>

          <div className="flex justify-end gap-2 pt-1">
            <Button variant="ghost" size="sm" onClick={() => onOpenChange(false)}>
              取消
            </Button>
            <Button variant="primary" size="sm" onClick={onConfirmSaveAsMarkdown}>
              <FileOutput className="h-3.5 w-3.5" />
              另存为 Markdown 笔记（保留原件）
            </Button>
          </div>
        </div>
      </DialogContent>
    </Dialog>
  );
}
