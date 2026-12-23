import React, { memo, useEffect, useState } from 'react';
import { RotateCcw } from 'lucide-react';
import type { TrashItem } from '@sedge/shared-types';
import { ContentKindIcon, FolderNodeIcon, Select } from '@sedge/ui';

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
    <div className="divide-y divide-[var(--border-subtle)] rounded-2xl border border-[var(--border-subtle)] bg-[var(--bg-surface)]">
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
    <div className="flex items-center justify-between gap-6 px-5 py-4">
      <div className="min-w-0 flex-1">
        <div className="text-sm font-medium text-[var(--fg-primary)]">{title}</div>
        {description && (
          <div className="mt-1 text-[0.8125rem] leading-relaxed text-[var(--fg-muted)]">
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
  return (
    <div className="inline-flex items-center rounded-lg bg-[var(--bg-muted)]/80 p-0.5 text-[0.8125rem]">
      {options.map((opt) => {
        const active = opt.value === value;
        return (
          <button
            key={String(opt.value)}
            type="button"
            onClick={() => onChange(opt.value)}
            className={`rounded-md px-3 py-1 transition-all cursor-pointer ${
              active
                ? 'bg-[var(--bg-elevated)] font-medium text-[var(--fg-primary)] shadow-[0_1px_2px_rgba(0,0,0,0.08)]'
                : 'text-[var(--fg-secondary)] hover:text-[var(--fg-primary)]'
            }`}
          >
            {opt.label}
          </button>
        );
      })}
    </div>
  );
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
}: {
  checked: boolean;
  onChange: (next: boolean) => void;
  ariaLabel: string;
}) {
  return (
    <button
      type="button"
      role="switch"
      aria-checked={checked}
      aria-label={ariaLabel}
      onClick={() => onChange(!checked)}
      className={`relative inline-flex h-[22px] w-[38px] shrink-0 items-center rounded-full transition-colors cursor-pointer ${
        checked ? 'bg-[var(--accent)]' : 'bg-[var(--border-strong)]'
      }`}
    >
      <span
        className={`inline-block h-[18px] w-[18px] rounded-full shadow-xs transition-transform ${
          checked ? 'translate-x-[18px] bg-[var(--accent-fg)]' : 'translate-x-[2px] bg-white'
        }`}
      />
    </button>
  );
}

export function SettingsActionButton({
  onClick,
  children,
  danger = false,
  disabled = false,
}: {
  onClick: () => void;
  children: React.ReactNode;
  danger?: boolean;
  disabled?: boolean;
}) {
  return (
    <button
      type="button"
      disabled={disabled}
      onClick={onClick}
      className={`inline-flex h-8 items-center gap-1.5 rounded-lg border px-3 text-[0.78125rem] font-medium transition-colors ${
        disabled
          ? 'cursor-not-allowed opacity-50'
          : 'cursor-pointer'
      } ${
        danger
          ? 'border-[var(--danger)]/30 bg-[var(--bg-surface)] text-[var(--danger)] hover:bg-[var(--danger-soft)]'
          : 'border-[var(--border-default)] bg-[var(--bg-surface)] text-[var(--fg-primary)] hover:bg-[var(--bg-hover)]'
      }`}
    >
      {children}
    </button>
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
    <div className="grid grid-cols-[minmax(0,1fr)_120px_72px_156px] items-center gap-3 px-4 py-3 text-sm">
      <div className="flex min-w-0 items-center gap-2">
        {item.nodeType === 'folder' ? (
          <FolderNodeIcon expanded={false} className="shrink-0 text-[var(--sidebar-icon)]" />
        ) : item.icon ? (
          <span className="inline-flex h-4 w-4 shrink-0 items-center justify-center text-[13px] leading-none">
            {item.icon}
          </span>
        ) : item.contentKind ? (
          <ContentKindIcon kind={item.contentKind} className="shrink-0 text-[var(--sidebar-icon)]" />
        ) : null}
        <span className="truncate font-medium text-[var(--fg-primary)]" title={item.fileName}>
          {item.fileName}
        </span>
      </div>
      <div className="truncate text-[0.8125rem] text-[var(--fg-muted)]" title={folder}>
        {folder}
      </div>
      <div className="truncate text-[0.8125rem] tabular-nums text-[var(--fg-muted)]">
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
