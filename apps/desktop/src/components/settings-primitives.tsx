import React, { memo, useEffect, useState } from 'react';
import { RotateCcw } from 'lucide-react';
import { formatDate, useTranslation } from '@sedge/i18n';
import type { TrashItem } from '@sedge/shared-types';
import {
  Button,
  ContentKindIcon,
  FolderNodeIcon,
  SegmentedControl as UiSegmentedControl,
  Select,
  Switch,
} from '@sedge/ui';

export function formatTrashDate(value: Date | number | string): string {
  return formatDate(value, {
    month: '2-digit',
    day: '2-digit',
    hour: '2-digit',
    minute: '2-digit',
  });
}

export const TRASH_INITIAL_BATCH = 30;
export const TRASH_LOAD_STEP = 40;

export interface FormattedTrashItem {
  readonly item: TrashItem;
  readonly folder: string;
  readonly remainingLabel: string;
}

export function SettingsCard({ children }: { children: React.ReactNode }) {
  return (
    <div className="divide-y divide-[var(--border-subtle)] rounded-[var(--radius-2xl)] border border-[var(--border-settings-card)] bg-[var(--bg-settings-card)] shadow-[var(--shadow-xs)]">
      {children}
    </div>
  );
}

export function SettingsRow({
  title,
  description,
  children,
}: {
  title: React.ReactNode;
  description?: React.ReactNode;
  children: React.ReactNode;
}) {
  return (
    <div
      data-settings-row=""
      className="flex flex-wrap items-center justify-between gap-x-6 gap-y-3 border-[var(--border-subtle)] px-5 py-4 transition-[background-color] duration-300"
    >
      <div className="min-w-[12rem] flex-1">
        <div className="text-[length:var(--text-base)] font-medium text-[var(--fg-primary)] [overflow-wrap:anywhere]">
          {title}
        </div>
        {description && (
          <div className="mt-1 text-[length:var(--text-sm)] leading-relaxed text-[var(--fg-muted)] [overflow-wrap:anywhere]">
            {description}
          </div>
        )}
      </div>
      <div className="max-w-full shrink-0">{children}</div>
    </div>
  );
}

export function SegmentedControl<T extends string | number>({
  value,
  options,
  onChange,
}: {
  value: T;
  options: Array<{ value: T; label: string }>;
  onChange: (next: T) => void;
}) {
  return <UiSegmentedControl value={value} options={options} onChange={onChange} size="md" />;
}

export function SettingsSelect<T extends string>({
  value,
  options,
  onChange,
}: {
  value: T;
  options: Array<{ value: T; label: string }>;
  onChange: (next: T) => void;
}) {
  return <Select value={value} options={options} onChange={onChange} align="right" />;
}

export function SettingsSwitch({
  checked,
  onChange,
  ariaLabel,
  disabled,
}: {
  checked: boolean;
  onChange: (next: boolean) => void;
  ariaLabel: string;
  disabled?: boolean;
}) {
  return (
    <Switch
      checked={checked}
      onCheckedChange={onChange}
      ariaLabel={ariaLabel}
      disabled={disabled}
      size="md"
    />
  );
}

export function SettingsActionButton({
  onClick,
  children,
  danger = false,
  disabled = false,
  loading = false,
}: {
  onClick: () => void;
  children: React.ReactNode;
  danger?: boolean;
  disabled?: boolean;
  loading?: boolean;
}) {
  return (
    <Button
      variant={danger ? 'danger-outline' : 'secondary'}
      size="md"
      disabled={disabled}
      loading={loading}
      onClick={onClick}
      className="px-3 text-[length:var(--text-xs)]"
    >
      {children}
    </Button>
  );
}

export const TrashItemRow = memo(function TrashItemRow({
  entry,
  onRestore,
  onPermanentDelete,
}: {
  entry: FormattedTrashItem;
  onRestore: (trashId: string) => void;
  onPermanentDelete: (trashId: string) => void;
}) {
  const { t } = useTranslation(['settings', 'common']);
  const { item, folder, remainingLabel } = entry;
  const [confirming, setConfirming] = useState(false);

  useEffect(() => {
    if (!confirming) return;
    const timer = window.setTimeout(() => setConfirming(false), 4000);
    return () => window.clearTimeout(timer);
  }, [confirming]);

  return (
    <div className="flex flex-wrap items-center justify-between gap-x-3 gap-y-2 px-4 py-3 text-[length:var(--text-base)] lg:grid lg:grid-cols-[minmax(0,1fr)_110px_84px_auto] lg:items-center">
      <div className="flex min-w-[140px] flex-1 items-center gap-2 lg:min-w-0">
        {item.nodeType === 'folder' ? (
          <FolderNodeIcon expanded={false} className="shrink-0 text-[var(--sidebar-icon)]" />
        ) : item.icon ? (
          <span className="inline-flex h-4 w-4 shrink-0 items-center justify-center text-[length:var(--text-sm)] leading-none">
            {item.icon}
          </span>
        ) : item.contentKind ? (
          <ContentKindIcon kind={item.contentKind} className="shrink-0 text-[var(--sidebar-icon)]" />
        ) : null}
        <span className="truncate font-medium text-[var(--fg-primary)]" title={item.fileName}>
          {item.fileName}
        </span>
      </div>
      <div className="max-w-[140px] truncate text-[length:var(--text-sm)] text-[var(--fg-muted)] lg:max-w-none" title={folder}>
        {folder}
      </div>
      <div className="shrink-0 truncate text-[length:var(--text-sm)] tabular-nums text-[var(--fg-muted)]">
        {remainingLabel}
      </div>
      <div className="flex shrink-0 flex-wrap items-center justify-end gap-1.5">
        {confirming ? (
          <>
            <SettingsActionButton
              danger
              onClick={() => {
                setConfirming(false);
                onPermanentDelete(item.trashId);
              }}
            >
              {t('common:actions.confirm')}
            </SettingsActionButton>
            <SettingsActionButton onClick={() => setConfirming(false)}>
              {t('common:actions.cancel')}
            </SettingsActionButton>
          </>
        ) : (
          <>
            <SettingsActionButton onClick={() => onRestore(item.trashId)}>
              <RotateCcw className="h-3.5 w-3.5 text-[var(--sidebar-icon)]" />
              {t('settings:trash.restore')}
            </SettingsActionButton>
            <SettingsActionButton danger onClick={() => setConfirming(true)}>
              {t('settings:trash.deletePermanently')}
            </SettingsActionButton>
          </>
        )}
      </div>
    </div>
  );
});
