import React, { useEffect, useMemo, useState } from 'react';
import {
  CopyPlus,
  History,
  Plus,
  RotateCcw,
  Trash2,
} from 'lucide-react';
import { toast } from 'sonner';
import { t as i18nT, useTranslation } from '@sedge/i18n';
import type { ContentKind } from '@sedge/shared-types';
import { Button, Drawer, EmptyState, Spinner } from '@sedge/ui';
import {
  deleteDocVersion,
  listDocVersions,
  readDocVersion,
  saveDocVersion,
  type DocVersionEntry,
} from '../platform/tauri-adapter';
import { computeLineDiff, extractDocMetaForVersion, extractReadableTextForDiff } from './doc-diff';
import { loadUiTypographySettings } from './settings-typography';

export interface VersionHistoryDrawerProps {
  readonly open: boolean;
  readonly onClose: () => void;
  readonly rootPath: string | null;
  readonly relativePath: string;
  readonly title: string;
  readonly contentKind: ContentKind;
  readonly currentContent: string;
  readonly locked: boolean;
  readonly onRestoreVersion: (content: string) => Promise<void>;
  readonly onSaveCopy: (content: string, versionLabel: string) => Promise<void>;
}

function formatVersionTime(ms: number): string {
  const d = new Date(ms);
  const now = new Date();
  const pad = (n: number) => String(n).padStart(2, '0');
  const hhmm = `${pad(d.getHours())}:${pad(d.getMinutes())}`;
  const isSameDay =
    d.getFullYear() === now.getFullYear() &&
    d.getMonth() === now.getMonth() &&
    d.getDate() === now.getDate();
  if (isSameDay) return i18nT('shell:versionHistory.todayTime', { time: hhmm });
  return `${pad(d.getMonth() + 1)}-${pad(d.getDate())} ${hhmm}`;
}

function sourceLabel(source: string): string {
  if (source === 'manual') return i18nT('shell:versionHistory.sourceManual');
  if (source === 'restore') return i18nT('shell:versionHistory.sourceRestore');
  return i18nT('shell:versionHistory.sourceAuto');
}

export function VersionHistoryDrawer({
  open,
  onClose,
  rootPath,
  relativePath,
  title,
  contentKind,
  currentContent,
  locked,
  onRestoreVersion,
  onSaveCopy,
}: VersionHistoryDrawerProps) {
  const { t } = useTranslation(['shell', 'common']);
  const [versions, setVersions] = useState<DocVersionEntry[]>([]);
  const [loading, setLoading] = useState(false);
  const [selectedId, setSelectedId] = useState<string | null>(null);
  const [selectedContent, setSelectedContent] = useState<string>('');
  const [loadingContent, setLoadingContent] = useState(false);
  const [busyAction, setBusyAction] = useState<'create' | 'restore' | 'copy' | 'delete' | null>(null);

  const loadList = async (keepSelected?: string | null) => {
    if (!rootPath) return;
    setLoading(true);
    try {
      const list = await listDocVersions(rootPath, relativePath);
      setVersions(list);
      const nextSelected =
        keepSelected && list.some((v) => v.id === keepSelected)
          ? keepSelected
          : list[0]?.id ?? null;
      setSelectedId(nextSelected);
    } catch (err) {
      toast.error(t('shell:versionHistory.loadListFailed', { error: String(err) }));
    } finally {
      setLoading(false);
    }
  };

  useEffect(() => {
    if (!open || !rootPath) return;
    void loadList();
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [open, rootPath, relativePath]);

  useEffect(() => {
    if (!open || !rootPath || !selectedId) {
      setSelectedContent('');
      return;
    }
    let cancelled = false;
    setLoadingContent(true);
    void readDocVersion(rootPath, relativePath, selectedId)
      .then((text) => {
        if (!cancelled) setSelectedContent(text);
      })
      .catch((err) => {
        if (!cancelled) {
          setSelectedContent('');
          toast.error(t('shell:versionHistory.readVersionFailed', { error: String(err) }));
        }
      })
      .finally(() => {
        if (!cancelled) setLoadingContent(false);
      });
    return () => {
      cancelled = true;
    };
  }, [open, rootPath, relativePath, selectedId]);

  const selectedEntry = useMemo(
    () => versions.find((v) => v.id === selectedId) ?? null,
    [versions, selectedId]
  );

  const selectedVersionMeta = useMemo(() => {
    if (!selectedEntry || loadingContent) return null;
    return extractDocMetaForVersion(selectedContent, contentKind, title);
  }, [selectedEntry, loadingContent, selectedContent, contentKind, title]);

  const diffResult = useMemo(() => {
    if (!selectedEntry || loadingContent) return null;
    const oldText = extractReadableTextForDiff(selectedContent, contentKind);
    const newText = extractReadableTextForDiff(currentContent, contentKind);
    return computeLineDiff(oldText, newText);
  }, [selectedEntry, loadingContent, selectedContent, currentContent, contentKind]);

  const changedLines = useMemo(() => {
    if (!diffResult) return [];
    return diffResult.lines.filter((l) => l.kind !== 'same');
  }, [diffResult]);

  const handleCreateManualSnapshot = async () => {
    if (!rootPath || busyAction) return;
    setBusyAction('create');
    try {
      const latestIdBefore = versions[0]?.id ?? null;
      const entry = await saveDocVersion({
        rootPath,
        relativePath,
        content: currentContent,
        reason: t('shell:versionHistory.manualReason'),
        source: 'manual',
        force: false,
        maxVersions: loadUiTypographySettings().docHistoryMaxCount ?? 20,
      });
      if (entry) {
        if (latestIdBefore && entry.id === latestIdBefore) {
          toast.info(t('shell:versionHistory.sameAsLatest'));
        } else {
          toast.success(t('shell:versionHistory.versionSaved'));
        }
        await loadList(entry.id);
      }
    } catch (err) {
      toast.error(t('shell:versionHistory.saveVersionFailed', { error: String(err) }));
    } finally {
      setBusyAction(null);
    }
  };

  const handleRestore = async () => {
    if (!rootPath || !selectedEntry || locked || busyAction) return;
    setBusyAction('restore');
    try {
      await saveDocVersion({
        rootPath,
        relativePath,
        content: currentContent,
        reason: t('shell:versionHistory.backupBeforeRestore'),
        source: 'restore',
        force: false,
        maxVersions: loadUiTypographySettings().docHistoryMaxCount ?? 20,
      });
      await onRestoreVersion(selectedContent);
      toast.success(t('shell:versionHistory.restoredTo', { time: formatVersionTime(selectedEntry.createdAtMs) }));
      await loadList(selectedEntry.id);
    } catch (err) {
      toast.error(t('shell:versionHistory.restoreFailed', { error: String(err) }));
    } finally {
      setBusyAction(null);
    }
  };

  const handleSaveCopy = async () => {
    if (!selectedEntry || busyAction) return;
    setBusyAction('copy');
    try {
      const label = formatVersionTime(selectedEntry.createdAtMs).replace(/[:\s]+/g, '-');
      await onSaveCopy(selectedContent, label);
    } catch (err) {
      toast.error(t('shell:versionHistory.saveCopyFailed', { error: String(err) }));
    } finally {
      setBusyAction(null);
    }
  };

  const handleDelete = async (entry: DocVersionEntry) => {
    if (!rootPath || busyAction) return;
    setBusyAction('delete');
    try {
      await deleteDocVersion(rootPath, relativePath, entry.id);
      toast.success(t('shell:versionHistory.versionDeleted'));
      await loadList(selectedId === entry.id ? null : selectedId);
    } catch (err) {
      toast.error(t('shell:versionHistory.deleteVersionFailed', { error: String(err) }));
    } finally {
      setBusyAction(null);
    }
  };

  return (
    <Drawer
      open={open}
      onClose={onClose}
      title={t('shell:versionHistory.title')}
      icon={<History className="h-4 w-4" strokeWidth={1.75} />}
    >
      {/* 保存当前版本 */}
      <div className="shrink-0 border-b border-[var(--border-subtle)] p-3">
        <Button
          variant="secondary"
          size="md"
          disabled={!rootPath || busyAction !== null}
          loading={busyAction === 'create'}
          onClick={() => void handleCreateManualSnapshot()}
          className="w-full"
        >
          {busyAction !== 'create' && <Plus className="h-3.5 w-3.5" />}
          <span>{t('shell:versionHistory.saveCurrentVersion')}</span>
        </Button>
      </div>

      {/* 版本时间线 */}
      <div className="sedge-scroll flex-1 overflow-y-auto p-2">
        {loading ? (
          <div className="flex h-full items-center justify-center">
            <Spinner />
          </div>
        ) : versions.length === 0 ? (
          <div className="flex h-full items-center justify-center">
            <EmptyState
              size="sm"
              icon={<History className="h-4 w-4" />}
              title={t('shell:versionHistory.emptyTitle')}
              description={t('shell:versionHistory.emptyDesc')}
            />
          </div>
        ) : (
          <div className="space-y-1">
            {versions.map((entry) => {
              const active = entry.id === selectedId;
              return (
                <div
                  key={entry.id}
                  onClick={() => setSelectedId(entry.id)}
                  className={`rounded-[var(--radius-md)] border px-3 py-2.5 transition-colors cursor-pointer ${
                    active
                      ? 'border-[var(--border-default)] bg-[var(--bg-surface)]'
                      : 'border-transparent hover:bg-[var(--bg-hover)]/75'
                  }`}
                >
                  <div className="flex items-center justify-between gap-2">
                    <span className="truncate text-[length:var(--text-sm)] font-medium tabular-nums text-[var(--fg-primary)]">
                      {formatVersionTime(entry.createdAtMs)}
                    </span>
                    <div className="flex shrink-0 items-center gap-1.5">
                      <span className="text-[length:var(--text-2xs)] text-[var(--fg-muted)]">
                        {sourceLabel(entry.source)}
                      </span>
                      <button
                        type="button"
                        aria-label={t('shell:versionHistory.deleteVersionAria')}
                        title={t('shell:versionHistory.deleteVersionAria')}
                        onClick={(e) => {
                          e.stopPropagation();
                          void handleDelete(entry);
                        }}
                        className={`flex h-5 w-5 cursor-pointer items-center justify-center rounded-[var(--radius-xs)] text-[var(--fg-muted)] transition-opacity hover:bg-[var(--danger-soft)] hover:text-[var(--danger)] ${
                          active ? 'opacity-70 hover:opacity-100' : 'opacity-0'
                        }`}
                      >
                        <Trash2 className="h-3 w-3" />
                      </button>
                    </div>
                  </div>

                  {active && (
                    <div
                      className="mt-2.5 space-y-2.5 border-t border-[var(--border-subtle)] pt-2.5"
                      onClick={(e) => e.stopPropagation()}
                    >
                      {loadingContent ? (
                        <div className="flex items-center justify-center py-2">
                          <Spinner size="xs" />
                        </div>
                      ) : (
                        <>
                          {selectedVersionMeta && (
                            <div
                              className="flex items-center gap-1.5 truncate text-[length:var(--text-xs)] font-medium text-[var(--fg-primary)]"
                              title={selectedVersionMeta.title}
                            >
                              {selectedVersionMeta.icon && (
                                <span className="shrink-0 text-[length:var(--text-sm)] leading-none">
                                  {selectedVersionMeta.icon}
                                </span>
                              )}
                              <span className="truncate">{selectedVersionMeta.title}</span>
                            </div>
                          )}
                          {diffResult?.changed ? (
                            <>
                              <div className="flex items-center gap-2 text-[length:var(--text-2xs)] font-medium tabular-nums">
                                <span className="text-[var(--success)]">
                                  {t('shell:versionHistory.addedLines', { count: diffResult.added })}
                                </span>
                                <span className="text-[var(--danger)]">
                                  {t('shell:versionHistory.removedLines', { count: diffResult.removed })}
                                </span>
                              </div>
                              <div className="sedge-scroll max-h-[140px] space-y-0.5 overflow-y-auto rounded-[var(--radius-sm)] bg-[var(--bg-muted)]/45 p-1.5 font-mono text-[length:var(--text-2xs)] leading-[1.6]">
                                {changedLines.slice(0, 20).map((line, i) => (
                                  <div
                                    key={i}
                                    className={`flex rounded-[var(--radius-xs)] px-1.5 ${
                                      line.kind === 'add'
                                        ? 'bg-[var(--success-soft)] text-[var(--success)]'
                                        : 'bg-[var(--danger-soft)] text-[var(--danger)]'
                                    }`}
                                  >
                                    <span className="w-3.5 shrink-0 select-none font-medium opacity-75">
                                      {line.kind === 'add' ? '+' : '−'}
                                    </span>
                                    <span className="truncate">{line.text || ' '}</span>
                                  </div>
                                ))}
                                {changedLines.length > 20 && (
                                  <div className="px-1.5 pt-0.5 font-sans text-[length:var(--text-2xs)] text-[var(--fg-muted)]">
                                    {t('shell:versionHistory.moreChangedLines', {
                                      count: changedLines.length - 20,
                                    })}
                                  </div>
                                )}
                              </div>
                            </>
                          ) : (
                            <div className="text-[length:var(--text-xs)] text-[var(--fg-muted)]">
                              {versions[0]?.id === entry.id
                                ? t('shell:versionHistory.sameAsCurrentLatest')
                                : t('shell:versionHistory.sameAsCurrent')}
                            </div>
                          )}
                        </>
                      )}

                      <div className="flex items-center gap-1.5">
                        <Button
                          variant="secondary"
                          size="sm"
                          disabled={loadingContent || busyAction !== null}
                          loading={busyAction === 'copy'}
                          onClick={() => void handleSaveCopy()}
                          className="min-w-0 flex-1 text-[length:var(--text-xs)]"
                        >
                          {busyAction !== 'copy' && <CopyPlus className="h-3 w-3 shrink-0" />}
                          <span className="truncate">{t('shell:versionHistory.saveCopy')}</span>
                        </Button>
                        <Button
                          variant="primary"
                          size="sm"
                          disabled={
                            locked ||
                            loadingContent ||
                            busyAction !== null ||
                            (diffResult ? !diffResult.changed : false)
                          }
                          loading={busyAction === 'restore'}
                          title={
                            locked
                              ? t('shell:versionHistory.lockedCannotRestore')
                              : t('shell:versionHistory.restoreTooltip')
                          }
                          onClick={() => void handleRestore()}
                          className="min-w-0 flex-1 text-[length:var(--text-xs)]"
                        >
                          {busyAction !== 'restore' && <RotateCcw className="h-3 w-3 shrink-0" />}
                          <span className="truncate">{t('shell:versionHistory.restoreVersion')}</span>
                        </Button>
                      </div>
                    </div>
                  )}
                </div>
              );
            })}
          </div>
        )}
      </div>
    </Drawer>
  );
}
