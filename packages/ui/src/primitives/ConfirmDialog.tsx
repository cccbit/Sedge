import React, { useState } from 'react';
import { AlertTriangle } from 'lucide-react';
import { useTranslation } from '@sedge/i18n';
import { Button } from './Button';
import { Dialog, DialogContent } from './Overlay';

export interface ConfirmDialogProps {
  readonly open: boolean;
  readonly onOpenChange: (open: boolean) => void;
  readonly title: string;
  readonly description?: string;
  readonly children?: React.ReactNode;
  readonly confirmLabel?: string;
  readonly cancelLabel?: string;
  readonly tone?: 'default' | 'danger';
  readonly loading?: boolean;
  readonly onConfirm: () => void | Promise<void>;
  readonly onCancel?: () => void;
}

/**
 * 统一分级确认对话框（彻底替代浏览器原生阻塞式 window.confirm）
 * 仅用于高危、大范围或不可逆操作；普通可撤销操作应优先采用「直接执行 + Toast 撤销」。
 */
export function ConfirmDialog({
  open,
  onOpenChange,
  title,
  description,
  children,
  confirmLabel,
  cancelLabel,
  tone = 'default',
  loading: externalLoading,
  onConfirm,
  onCancel,
}: ConfirmDialogProps) {
  const { t } = useTranslation('ui');
  const resolvedConfirmLabel = confirmLabel ?? t('confirmDialog.confirm');
  const resolvedCancelLabel = cancelLabel ?? t('confirmDialog.cancel');
  const [internalLoading, setInternalLoading] = useState(false);
  const busy = Boolean(externalLoading || internalLoading);

  const handleCancel = () => {
    if (busy) return;
    onCancel?.();
    onOpenChange(false);
  };

  const handleConfirm = async () => {
    if (busy) return;
    try {
      const result = onConfirm();
      if (result && typeof (result as Promise<void>).then === 'function') {
        setInternalLoading(true);
        await result;
      }
      onOpenChange(false);
    } finally {
      setInternalLoading(false);
    }
  };

  return (
    <Dialog
      open={open}
      onOpenChange={(next) => {
        if (!next && busy) return;
        if (!next) onCancel?.();
        onOpenChange(next);
      }}
    >
      <DialogContent className="max-w-md" hideClose={busy} srTitle={title}>
        <div className="flex items-start gap-3 pr-5">
          {tone === 'danger' && (
            <div className="mt-0.5 flex h-8 w-8 shrink-0 items-center justify-center rounded-full bg-[var(--danger-soft)] text-[var(--danger)]">
              <AlertTriangle className="h-4 w-4" strokeWidth={1.75} />
            </div>
          )}
          <div className="min-w-0 flex-1">
            <h3 className="text-[length:var(--text-md)] font-semibold tracking-tight text-[var(--fg-primary)]">
              {title}
            </h3>
            {description && (
              <p className="mt-1.5 whitespace-pre-line text-[length:var(--text-xs)] leading-relaxed text-[var(--fg-secondary)]">
                {description}
              </p>
            )}
            {children && <div className="mt-3">{children}</div>}
          </div>
        </div>

        <div className="mt-5 flex flex-wrap items-center justify-end gap-2">
          <Button
            variant="secondary"
            size="sm"
            autoFocus={tone === 'danger'}
            disabled={busy}
            onClick={handleCancel}
          >
            {resolvedCancelLabel}
          </Button>
          <Button
            variant={tone === 'danger' ? 'danger' : 'primary'}
            size="sm"
            loading={busy}
            onClick={() => void handleConfirm()}
          >
            {resolvedConfirmLabel}
          </Button>
        </div>
      </DialogContent>
    </Dialog>
  );
}
