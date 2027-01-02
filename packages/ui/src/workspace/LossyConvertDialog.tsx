import React from 'react';
import { AlertTriangle, FileOutput, ShieldCheck } from 'lucide-react';
import { useTranslation } from '@sedge/i18n';
import { Button } from '../primitives/Button';
import { Badge, InlineAlert } from '../primitives/Input';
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
  const { t } = useTranslation('ui');
  return (
    <Dialog open={open} onOpenChange={onOpenChange}>
      <DialogContent
        title={t('lossyConvert.title')}
        description={t('lossyConvert.description', { path: sourcePath })}
        className="max-w-2xl"
      >
        <div className="space-y-3">
          {warnings.length > 0 ? (
            <div className="rounded-[var(--radius-md)] border border-[var(--warning-border)] bg-[var(--warning-soft)] p-3 text-[length:var(--text-xs)]">
              <div className="mb-2 flex items-center gap-1.5 font-medium text-[var(--fg-primary)]">
                <AlertTriangle className="h-4 w-4 shrink-0 text-[var(--warning)]" />
                <span>{t('lossyConvert.warningHeading')}</span>
              </div>
              <ul className="space-y-1.5">
                {warnings.map((w) => (
                  <li
                    key={w.code}
                    className="flex items-start justify-between gap-2 rounded-[var(--radius-xs)] bg-[var(--bg-surface)]/80 px-2.5 py-1.5"
                  >
                    <div className="min-w-0 flex-1">
                      <div className="font-medium text-[var(--fg-primary)]">{w.label}</div>
                      <div className="text-[length:var(--text-2xs)] text-[var(--fg-muted)]">{w.detail}</div>
                    </div>
                    <Badge tone="accent" className="shrink-0">
                      {t('lossyConvert.countBadge', { count: w.count })}
                    </Badge>
                  </li>
                ))}
              </ul>
            </div>
          ) : (
            <InlineAlert tone="success" icon={<ShieldCheck className="h-4 w-4" />}>
              {t('lossyConvert.losslessNotice')}
            </InlineAlert>
          )}

          <div>
            <div className="mb-1 text-[11px] font-medium text-[var(--fg-muted)]">
              {t('lossyConvert.previewLabel')}
            </div>
            <pre className="sedge-scroll max-h-52 overflow-auto rounded-lg border border-[var(--border-subtle)] bg-[var(--bg-app)] p-3 font-[var(--font-mono)] text-[12px] text-[var(--fg-secondary)]">
              <code>{markdownPreview}</code>
            </pre>
          </div>

          <div className="flex flex-wrap justify-end gap-2 pt-1">
            <Button variant="ghost" size="sm" onClick={() => onOpenChange(false)}>
              {t('lossyConvert.cancel')}
            </Button>
            <Button variant="primary" size="sm" onClick={onConfirmSaveAsMarkdown}>
              <FileOutput className="h-3.5 w-3.5" />
              {t('lossyConvert.confirmSave')}
            </Button>
          </div>
        </div>
      </DialogContent>
    </Dialog>
  );
}
