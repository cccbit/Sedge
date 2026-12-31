import React, { memo, useEffect, useState } from 'react';
import { RotateCcw } from 'lucide-react';
import type { TrashItem } from '@sedge/shared-types';
import {
  Button,
  ContentKindIcon,
  FolderNodeIcon,
  SegmentedControl as UiSegmentedControl,
  Select,
  Switch,
} from '@sedge/ui';

export const TRASH_DATE_FORMATTER = new Intl.DateTimeFormat(undefined, {
  month: '2-digit',
  day: '2-digit',
  hour: '2-digit',
  minute: '2-digit',
});

export const TRASH_INITIAL_BATCH = 30;
export const TRASH_LOAD_STEP = 40;

export interface FormattedTrashItem {
  readonly item: TrashItem;
  readonly folder: string;
  readonly remainingLabel: string;
}

export function SettingsCard({ children }: { children: React.ReactNode }) {
  return (
    <div className="divide-y divide-[var(--border-subtle)] rounded-[var(--radius-2xl)] border border-[var(--border-subtle)] bg-[var(--bg-surface)]">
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
      className="flex items-center justify-between gap-6 border-[var(--border-subtle)] px-5 py-4 transition-[background-color] duration-300"
    >
      <div className="min-w-0 flex-1">
        <div className="text-[length:var(--text-base)] font-medium text-[var(--fg-primary)]">
          {title}
        </div>
        {description && (
          <div className="mt-1 text-[length:var(--text-sm)] leading-relaxed text-[var(--fg-muted)]">
            {description}
          </div>
        )}
      </div>
      <div className="shrink-0">{children}</div>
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
  const { item, folder, remainingLabel } = entry;
  const [confirming, setConfirming] = useState(false);

  useEffect(() => {
    if (!confirming) return;
    const timer = window.setTimeout(() => setConfirming(false), 4000);
    return () => window.clearTimeout(timer);
  }, [confirming]);

  return (
    <div className="grid grid-cols-[minmax(0,1fr)_120px_72px_156px] items-center gap-3 px-4 py-3 text-[length:var(--text-base)]">
      <div className="flex min-w-0 items-center gap-2">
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
      <div className="truncate text-[length:var(--text-sm)] text-[var(--fg-muted)]" title={folder}>
        {folder}
      </div>
      <div className="truncate text-[length:var(--text-sm)] tabular-nums text-[var(--fg-muted)]">
        {remainingLabel}
      </div>
      <div className="flex items-center justify-end gap-1.5">
        {confirming ? (
          <>
            <SettingsActionButton
              danger
              onClick={() => {
                setConfirming(false);
                onPermanentDelete(item.trashId);
              }}
            >
              确认
            </SettingsActionButton>
            <SettingsActionButton onClick={() => setConfirming(false)}>
              取消
            </SettingsActionButton>
          </>
        ) : (
          <>
            <SettingsActionButton onClick={() => onRestore(item.trashId)}>
              <RotateCcw className="h-3.5 w-3.5 text-[var(--sidebar-icon)]" />
              还原
            </SettingsActionButton>
            <SettingsActionButton danger onClick={() => setConfirming(true)}>
              彻底删除
            </SettingsActionButton>
          </>
        )}
      </div>
    </div>
  );
});
