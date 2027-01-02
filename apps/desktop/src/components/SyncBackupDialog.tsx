import React, { useCallback, useEffect, useMemo, useState } from 'react';
import {
  Archive,
  CheckCircle2,
  Cloud,
  GitCompare,
  History,
  RefreshCw,
  RotateCcw,
  ShieldAlert,
  Trash2,
} from 'lucide-react';
import { toast } from 'sonner';
import { formatDate, useTranslation } from '@sedge/i18n';
import {
  IncrementalSyncEngine,
  createSyncRemoteProvider,
  type SyncLocalStore,
} from '@sedge/core';
import type {
  SnapshotEntry,
  SyncManifestV1,
  SyncRemoteConfig,
  SyncRunReport,
  WorkspaceNode,
  ZipRestoreValidation,
} from '@sedge/shared-types';
import { Button, Dialog, DialogContent, Input } from '@sedge/ui';
import { getPlatformAdapter } from '../platform';
import { isTauriRuntime, pickSaveZipDialog } from '../platform/tauri-adapter';
import { createExportToast } from '../services/export-toast';
import { useWorkspaceStore } from '../store/workspace-store';

export interface SyncBackupDialogProps {
  readonly open: boolean;
  readonly onOpenChange: (open: boolean) => void;
}

function collectAllDocPaths(nodes: readonly WorkspaceNode[], out: string[] = []): string[] {
  for (const node of nodes) {
    if (node.nodeType === 'document') {
      out.push(node.relativePath);
    }
    if (node.children?.length) {
      collectAllDocPaths(node.children, out);
    }
  }
  return out;
}

function deriveOriginalPathFromConflict(conflictPath: string): string {
  return conflictPath.replace(/\.conflict-[^./]+-\d{8}-\d{4}/, '');
}

function stripSensitiveSyncConfig(cfg: SyncRemoteConfig): Partial<SyncRemoteConfig> {
  if (cfg.provider === 'webdav') {
    const { password: _ignored, ...rest } = cfg;
    return rest;
  }
  const { secretAccessKey: _ignored, ...rest } = cfg;
  return rest;
}

const SYNC_MANIFEST_KEY_PREFIX = 'sedge_sync_manifest_v1:';
const SYNC_SNAPSHOT_KEY_PREFIX = 'sedge_sync_snapshot_v1:';
const SYNC_DEVICE_ID_KEY = 'sedge_sync_device_id_v1';
const SYNC_CONFIG_KEY = 'sedge_sync_remote_config_v1';

function getOrCreateSyncDeviceIdentity(): { deviceId: string; deviceName: string } {
  try {
    let deviceId = localStorage.getItem(SYNC_DEVICE_ID_KEY);
    if (!deviceId) {
      const rand =
        typeof crypto !== 'undefined' && typeof crypto.randomUUID === 'function'
          ? crypto.randomUUID().slice(0, 8)
          : Math.random().toString(36).slice(2, 10);
      deviceId = `desktop-${rand}`;
      localStorage.setItem(SYNC_DEVICE_ID_KEY, deviceId);
    }
    const platform =
      typeof navigator !== 'undefined' ? navigator.platform || 'Desktop' : 'Desktop';
    const shortId = deviceId.split('-').pop() ?? 'local';
    return { deviceId, deviceName: `${platform}-${shortId}` };
  } catch {
    return { deviceId: 'desktop-local', deviceName: 'Desktop-local' };
  }
}

export interface SyncBackupPanelProps {
  readonly active?: boolean;
  readonly defaultTab?: 'sync' | 'backup' | 'conflicts';
  readonly compact?: boolean;
}

export const SyncBackupPanel: React.FC<SyncBackupPanelProps> = ({
  active = true,
  defaultTab = 'sync',
  compact = false,
}) => {
  const { t } = useTranslation(['shell', 'common']);
  const adapter = useMemo(() => getPlatformAdapter(), []);
  const rootPath = useWorkspaceStore((s) => s.rootPath);
  const tree = useWorkspaceStore((s) => s.tree);
  const refreshTree = useWorkspaceStore((s) => s.refreshTreeAndStatus);
  const reloadAllOpenTabs = useWorkspaceStore((s) => s.reloadAllOpenTabs);
  const flushAllDirtyDocuments = useWorkspaceStore((s) => s.flushAllDirtyDocuments);

  const [activeTab, setActiveTab] = useState<'backup' | 'sync' | 'conflicts'>(defaultTab);
  const [snapshots, setSnapshots] = useState<SnapshotEntry[]>([]);
  const [busy, setBusy] = useState(false);
  const [zipInputPath, setZipInputPath] = useState('');
  const [zipValidation, setZipValidation] = useState<ZipRestoreValidation | null>(null);

  // Sync config state
  const [providerType, setProviderType] = useState<'webdav' | 's3'>('webdav');
  const [endpointUrl, setEndpointUrl] = useState('');
  const [username, setUsername] = useState('');
  const [password, setPassword] = useState('');
  const [remoteBasePath, setRemoteBasePath] = useState('/sedge-vault');
  const [s3Region, setS3Region] = useState('auto');
  const [s3Bucket, setS3Bucket] = useState('');
  const [s3AccessKey, setS3AccessKey] = useState('');
  const [s3SecretKey, setS3SecretKey] = useState('');
  const [syncReport, setSyncReport] = useState<SyncRunReport | null>(null);

  // Conflict diff state
  const [selectedConflictPath, setSelectedConflictPath] = useState<string | null>(null);
  const [diffPrimaryText, setDiffPrimaryText] = useState('');
  const [diffConflictText, setDiffConflictText] = useState('');
  const conflictLoadSeqRef = React.useRef(0);

  const conflictPaths = useMemo(
    () => collectAllDocPaths(tree).filter((p) => /\.conflict-[^./]+-\d{8}-\d{4}/.test(p)),
    [tree]
  );

  const loadSnapshots = useCallback(async () => {
    if (!rootPath || !adapter.listSnapshots) return;
    try {
      const list = await adapter.listSnapshots(rootPath);
      setSnapshots(list);
    } catch {
      // ignore if unsupported
    }
  }, [adapter, rootPath]);

  useEffect(() => {
    if (!active) return;
    void loadSnapshots();
    try {
      const saved = localStorage.getItem(SYNC_CONFIG_KEY);
      if (saved) {
        const parsed = JSON.parse(saved) as Partial<SyncRemoteConfig>;
        if (parsed.provider === 'webdav') {
          setProviderType('webdav');
          setEndpointUrl(parsed.endpointUrl ?? '');
          setUsername(parsed.username ?? '');
          setRemoteBasePath(parsed.remoteBasePath ?? '/sedge-vault');
        } else if (parsed.provider === 's3') {
          setProviderType('s3');
          setEndpointUrl(parsed.endpointUrl ?? '');
          setS3Region(parsed.region ?? 'auto');
          setS3Bucket(parsed.bucket ?? '');
          setS3AccessKey(parsed.accessKeyId ?? '');
        }
      }
    } catch {
      // ignore
    }
  }, [active, loadSnapshots]);

  const buildRemoteConfig = (): SyncRemoteConfig => {
    if (providerType === 'webdav') {
      return {
        provider: 'webdav',
        endpointUrl: endpointUrl.trim(),
        username: username.trim(),
        password,
        remoteBasePath: remoteBasePath.trim(),
      };
    }
    return {
      provider: 's3',
      endpointUrl: endpointUrl.trim(),
      region: s3Region.trim() || 'auto',
      bucket: s3Bucket.trim(),
      accessKeyId: s3AccessKey.trim(),
      secretAccessKey: s3SecretKey,
      forcePathStyle: true,
    };
  };

  const handleCreateSnapshot = async () => {
    if (!rootPath || !adapter.createSnapshot) {
      toast.error(t('shell:syncBackup.snapshotUnsupported'));
      return;
    }
    setBusy(true);
    try {
      await flushAllDirtyDocuments();
      const snap = await adapter.createSnapshot(rootPath, t('shell:syncBackup.manualSnapshotReason'));
      toast.success(
        t('shell:syncBackup.snapshotCreated', { id: snap.id, count: snap.fileCount })
      );
      await loadSnapshots();
    } catch (err) {
      toast.error(t('shell:syncBackup.snapshotCreateFailed', { error: String(err) }));
    } finally {
      setBusy(false);
    }
  };

  const handleRestoreSnapshot = async (snapshotId: string) => {
    if (!rootPath || !adapter.restoreSnapshot) return;
    setBusy(true);
    try {
      const res = await adapter.restoreSnapshot(rootPath, snapshotId);
      await refreshTree();
      await reloadAllOpenTabs();
      toast.success(t('shell:syncBackup.snapshotRestored', { count: res.restoredFiles }));
    } catch (err) {
      toast.error(t('shell:syncBackup.snapshotRestoreFailed', { error: String(err) }));
    } finally {
      setBusy(false);
    }
  };

  const handleDeleteSnapshot = async (snapshotId: string) => {
    if (!rootPath || !adapter.deleteSnapshot) return;
    setBusy(true);
    try {
      await adapter.deleteSnapshot(rootPath, snapshotId);
      await loadSnapshots();
      toast.success(t('shell:syncBackup.snapshotDeleted'));
    } catch (err) {
      toast.error(t('shell:syncBackup.snapshotDeleteFailed', { error: String(err) }));
    } finally {
      setBusy(false);
    }
  };

  const handleExportZip = async () => {
    if (!rootPath || !adapter.exportVaultZip) {
      toast.error(t('shell:syncBackup.zipExportUnsupported'));
      return;
    }
    setBusy(true);
    let exportToast: ReturnType<typeof createExportToast> | null = null;
    try {
      const stamp = new Date().toISOString().slice(0, 10);
      const defaultName = `sedge-backup-${stamp}.zip`;
      let targetZipPath: string | undefined;
      if (isTauriRuntime()) {
        const picked = await pickSaveZipDialog(defaultName);
        if (!picked) return;
        targetZipPath = picked;
      }
      exportToast = createExportToast(defaultName);
      exportToast.start();
      await flushAllDirtyDocuments();
      const res = await adapter.exportVaultZip(rootPath, targetZipPath);
      setZipInputPath(res.outputPath);
      exportToast.success({ savedPath: res.outputPath });
    } catch (err) {
      if (exportToast) {
        exportToast.error(err, () => {
          void handleExportZip();
        });
      } else {
        toast.error(t('shell:syncBackup.zipExportFailed', { error: String(err) }));
      }
    } finally {
      setBusy(false);
    }
  };

  const handleValidateZip = async (dryRun: boolean) => {
    if (!rootPath || !adapter.validateAndRestoreVaultZip || !zipInputPath.trim()) {
      toast.error(t('shell:syncBackup.zipPathRequired'));
      return;
    }
    setBusy(true);
    try {
      const result = await adapter.validateAndRestoreVaultZip(
        rootPath,
        zipInputPath.trim(),
        dryRun
      );
      setZipValidation(result);
      if (dryRun) {
        if (result.valid) {
          toast.success(
            t('shell:syncBackup.zipValidSuccess', {
              notes: result.noteFileCount,
              assets: result.assetFileCount,
            })
          );
        } else {
          toast.error(
            t('shell:syncBackup.zipValidFailed', { errors: result.errors.join('；') })
          );
        }
      } else if (result.valid) {
        await refreshTree();
        await reloadAllOpenTabs();
        toast.success(t('shell:syncBackup.zipRestored', { count: result.restoredFiles ?? 0 }));
      }
    } catch (err) {
      toast.error(t('shell:syncBackup.zipValidateRestoreFailed', { error: String(err) }));
    } finally {
      setBusy(false);
    }
  };

  const handleTestRemote = async () => {
    const cfg = buildRemoteConfig();
    if (!cfg.endpointUrl) {
      toast.error(t('shell:syncBackup.remoteEndpointRequired'));
      return;
    }
    localStorage.setItem(SYNC_CONFIG_KEY, JSON.stringify(stripSensitiveSyncConfig(cfg)));
    setBusy(true);
    try {
      const provider = createSyncRemoteProvider(cfg);
      const res = await provider.testConnection();
      if (res.ok) toast.success(res.message);
      else toast.error(res.message);
    } finally {
      setBusy(false);
    }
  };

  const handleRunSync = async () => {
    if (!rootPath) return;
    const cfg = buildRemoteConfig();
    if (!cfg.endpointUrl) {
      toast.error(t('shell:syncBackup.remoteConfigRequired'));
      return;
    }
    localStorage.setItem(SYNC_CONFIG_KEY, JSON.stringify(stripSensitiveSyncConfig(cfg)));
    setBusy(true);
    try {
      const manifestKey = `${SYNC_MANIFEST_KEY_PREFIX}${rootPath}`;
      const snapshotPrefix = `${SYNC_SNAPSHOT_KEY_PREFIX}${rootPath}:`;
      const { deviceId, deviceName } = getOrCreateSyncDeviceIdentity();
      const localStore: SyncLocalStore = {
        deviceId,
        deviceName,
        listSyncablePaths: async () => collectAllDocPaths(await adapter.listWorkspaceTree(rootPath)),
        ...(adapter.listWorkspaceFileHashes
          ? {
              listLocalHashes: () => adapter.listWorkspaceFileHashes!(rootPath),
            }
          : {}),
        readFile: async (relPath) => {
          try {
            return await adapter.readDocumentText(rootPath, relPath);
          } catch {
            return null;
          }
        },
        writeFile: async (relPath, content) => {
          await adapter.writeDocumentText(rootPath, relPath, content);
        },
        deleteFile: async (relPath) => {
          await adapter.moveToTrash(rootPath, relPath);
        },
        readBaseManifest: async () => {
          const raw = localStorage.getItem(manifestKey);
          return raw ? (JSON.parse(raw) as SyncManifestV1) : null;
        },
        writeBaseManifest: async (manifest) => {
          localStorage.setItem(manifestKey, JSON.stringify(manifest));
        },
        readBaseSnapshot: async (relPath) => {
          try {
            return localStorage.getItem(`${snapshotPrefix}${relPath}`);
          } catch {
            return null;
          }
        },
        writeBaseSnapshot: async (relPath, content) => {
          try {
            if (content === null) {
              localStorage.removeItem(`${snapshotPrefix}${relPath}`);
            } else {
              localStorage.setItem(`${snapshotPrefix}${relPath}`, content);
            }
          } catch {
            // 忽略 localStorage 配额超限，不影响主同步流程
          }
        },
      };

      await flushAllDirtyDocuments();
      const engine = new IncrementalSyncEngine(localStore, createSyncRemoteProvider(cfg));
      const report = await engine.syncOnce();
      setSyncReport(report);
      await refreshTree();
      await reloadAllOpenTabs();

      if (report.conflicts.length > 0) {
        toast.warning(t('shell:syncBackup.syncDoneConflicts', { count: report.conflicts.length }));
        setActiveTab('conflicts');
      } else if (report.errors.length > 0) {
        toast.error(t('shell:syncBackup.syncDoneErrors', { count: report.errors.length }));
      } else {
        toast.success(
          t('shell:syncBackup.syncSuccess', {
            uploaded: report.uploaded.length,
            downloaded: report.downloaded.length,
            merged: report.mergedCleanly.length,
          })
        );
      }
    } catch (err) {
      toast.error(t('shell:syncBackup.syncFailed', { error: String(err) }));
    } finally {
      setBusy(false);
    }
  };

  const handleSelectConflict = async (conflictPath: string) => {
    if (!rootPath) return;
    const seq = ++conflictLoadSeqRef.current;
    setSelectedConflictPath(conflictPath);
    const primaryPath = deriveOriginalPathFromConflict(conflictPath);
    try {
      const [primary, conflict] = await Promise.all([
        adapter
          .readDocumentText(rootPath, primaryPath)
          .catch(() => t('shell:syncBackup.primaryMissing')),
        adapter
          .readDocumentText(rootPath, conflictPath)
          .catch(() => t('shell:syncBackup.conflictUnreadable')),
      ]);
      if (seq !== conflictLoadSeqRef.current) return;
      setDiffPrimaryText(primary);
      setDiffConflictText(conflict);
    } catch {
      // ignore
    }
  };

  const handleResolveConflict = async (mode: 'keep-local' | 'adopt-conflict') => {
    if (!rootPath || !selectedConflictPath) return;
    const primaryPath = deriveOriginalPathFromConflict(selectedConflictPath);
    setBusy(true);
    try {
      if (mode === 'adopt-conflict') {
        await adapter.writeDocumentText(rootPath, primaryPath, diffConflictText);
      }
      await adapter.moveToTrash(rootPath, selectedConflictPath);
      setSelectedConflictPath(null);
      setDiffPrimaryText('');
      setDiffConflictText('');
      await refreshTree();
      await reloadAllOpenTabs();
      toast.success(
        mode === 'adopt-conflict'
          ? t('shell:syncBackup.conflictAdopted')
          : t('shell:syncBackup.conflictKeptLocal')
      );
    } catch (err) {
      toast.error(t('shell:syncBackup.conflictResolveFailed', { error: String(err) }));
    } finally {
      setBusy(false);
    }
  };

  return (
    <div className="flex flex-col">
      <div
        className={
          compact
            ? 'flex flex-wrap items-center justify-between gap-2 border-b border-[var(--border-subtle)] px-5 py-3.5'
            : 'mb-5 flex flex-wrap items-center justify-between gap-2'
        }
      >
        {compact && (
          <div className="flex min-w-0 items-center gap-2 text-sm font-semibold text-[var(--fg-primary)]">
            <Cloud className="h-4 w-4 shrink-0 text-[var(--accent)]" />
            <span className="truncate" title={t('shell:syncBackup.title')}>
              {t('shell:syncBackup.title')}
            </span>
          </div>
        )}
        <div className="inline-flex flex-wrap items-center gap-0.5 rounded-lg bg-[var(--bg-muted)] p-0.5 text-[0.8125rem]">
          <button
            type="button"
            onClick={() => setActiveTab('sync')}
            className={`rounded-md px-3 py-1 transition-all cursor-pointer ${
              activeTab === 'sync'
                ? 'bg-[var(--bg-surface)] font-medium text-[var(--fg-primary)] shadow-xs'
                : 'text-[var(--fg-secondary)] hover:text-[var(--fg-primary)]'
            }`}
          >
            {t('shell:syncBackup.tabSync')}
          </button>
          <button
            type="button"
            onClick={() => setActiveTab('conflicts')}
            className={`rounded-md px-3 py-1 transition-all cursor-pointer ${
              activeTab === 'conflicts'
                ? 'bg-[var(--bg-surface)] font-medium text-[var(--fg-primary)] shadow-xs'
                : 'text-[var(--fg-secondary)] hover:text-[var(--fg-primary)]'
            }`}
          >
            {t('shell:syncBackup.tabConflicts', { count: conflictPaths.length })}
          </button>
          <button
            type="button"
            onClick={() => setActiveTab('backup')}
            className={`rounded-md px-3 py-1 transition-all cursor-pointer ${
              activeTab === 'backup'
                ? 'bg-[var(--bg-surface)] font-medium text-[var(--fg-primary)] shadow-xs'
                : 'text-[var(--fg-secondary)] hover:text-[var(--fg-primary)]'
            }`}
          >
            {t('shell:syncBackup.tabBackup')}
          </button>
        </div>
      </div>

      <div className={compact ? 'max-h-[70vh] overflow-y-auto p-5 text-[0.8125rem]' : 'text-[0.8125rem]'}>
          {activeTab === 'backup' && (
            <div className="space-y-4">
              <div className="divide-y divide-[var(--border-subtle)] rounded-2xl border border-[var(--border-subtle)] bg-[var(--bg-surface)]">
                <div className="flex flex-wrap items-center justify-between gap-4 px-5 py-4">
                  <div className="min-w-0 flex-1">
                    <div className="flex items-center gap-2 text-[0.875rem] font-medium text-[var(--fg-primary)]">
                      <Archive className="h-4 w-4 shrink-0 text-[var(--accent)]" />
                      <span className="truncate">{t('shell:syncBackup.zipSectionTitle')}</span>
                    </div>
                    <p className="mt-0.5 text-[0.75rem] text-[var(--fg-muted)]">
                      {t('shell:syncBackup.zipSectionDesc')}
                    </p>
                  </div>
                  <Button
                    size="sm"
                    variant="secondary"
                    disabled={busy}
                    onClick={() => void handleExportZip()}
                    className="shrink-0"
                  >
                    {t('shell:syncBackup.exportZipBtn')}
                  </Button>
                </div>

                <div className="space-y-3 px-5 py-4">
                  <div className="flex flex-wrap items-center gap-2">
                    <Input
                      value={zipInputPath}
                      onChange={(e) => setZipInputPath(e.target.value)}
                      placeholder={t('shell:syncBackup.zipInputPlaceholder')}
                      className="h-9 min-w-[200px] flex-1 rounded-lg text-[0.8125rem]"
                    />
                    <Button
                      size="sm"
                      variant="secondary"
                      disabled={busy}
                      onClick={() => void handleValidateZip(true)}
                      className="shrink-0"
                    >
                      {t('shell:syncBackup.validateArchive')}
                    </Button>
                    <Button
                      size="sm"
                      disabled={busy}
                      onClick={() => void handleValidateZip(false)}
                      className="shrink-0"
                    >
                      {t('shell:syncBackup.safeRestore')}
                    </Button>
                  </div>
                  {zipValidation && (
                    <div className="rounded-xl border border-[var(--border-subtle)] bg-[var(--bg-muted)]/45 px-3.5 py-2.5 text-[0.75rem]">
                      <div className="flex items-center gap-1.5 font-medium text-[var(--fg-primary)]">
                        {zipValidation.valid ? (
                          <CheckCircle2 className="h-3.5 w-3.5 text-emerald-500" />
                        ) : (
                          <ShieldAlert className="h-3.5 w-3.5 text-amber-500" />
                        )}
                        {zipValidation.valid
                          ? t('shell:syncBackup.archiveValid')
                          : t('shell:syncBackup.archiveInvalid')}
                      </div>
                      <div className="mt-1 text-[var(--fg-muted)]">
                        {t('shell:syncBackup.archiveStats', {
                          notes: zipValidation.noteFileCount,
                          assets: zipValidation.assetFileCount,
                          configs: zipValidation.configFileCount,
                        })}
                      </div>
                      {zipValidation.errors.length > 0 && (
                        <div className="mt-1 text-[var(--danger)]">{zipValidation.errors.join('；')}</div>
                      )}
                    </div>
                  )}
                </div>
              </div>

              <div className="divide-y divide-[var(--border-subtle)] rounded-2xl border border-[var(--border-subtle)] bg-[var(--bg-surface)]">
                <div className="flex flex-wrap items-center justify-between gap-4 px-5 py-4">
                  <div className="min-w-0 flex-1">
                    <div className="flex items-center gap-2 text-[0.875rem] font-medium text-[var(--fg-primary)]">
                      <History className="h-4 w-4 shrink-0 text-[var(--accent)]" />
                      <span className="truncate">{t('shell:syncBackup.snapshotsSectionTitle')}</span>
                    </div>
                    <p className="mt-0.5 text-[0.75rem] text-[var(--fg-muted)]">
                      {t('shell:syncBackup.snapshotsSectionDesc')}
                    </p>
                  </div>
                  <Button
                    size="sm"
                    variant="secondary"
                    disabled={busy}
                    onClick={() => void handleCreateSnapshot()}
                    className="shrink-0"
                  >
                    {t('shell:syncBackup.createSnapshot')}
                  </Button>
                </div>

                {snapshots.length === 0 ? (
                  <div className="px-5 py-8 text-center text-[0.8125rem] text-[var(--fg-muted)]">
                    {t('shell:syncBackup.noSnapshots')}
                  </div>
                ) : (
                  snapshots.map((snap) => (
                    <div
                      key={snap.id}
                      className="flex items-center justify-between gap-3 px-5 py-3.5"
                    >
                      <div className="min-w-0">
                        <div className="truncate text-[0.8125rem] font-medium text-[var(--fg-primary)]">
                          {snap.reason}
                        </div>
                        <div className="mt-0.5 text-[0.75rem] text-[var(--fg-muted)]">
                          {t('shell:syncBackup.snapshotMeta', {
                            time: formatDate(snap.createdAtMs, {
                              dateStyle: 'medium',
                              timeStyle: 'short',
                            }),
                            count: snap.fileCount,
                            sizeKb: (snap.totalBytes / 1024).toFixed(1),
                          })}
                        </div>
                      </div>
                      <div className="flex shrink-0 items-center gap-1.5">
                        <Button
                          size="xs"
                          variant="secondary"
                          disabled={busy}
                          onClick={() => void handleRestoreSnapshot(snap.id)}
                        >
                          <RotateCcw className="h-3 w-3" />
                          {t('shell:syncBackup.restore')}
                        </Button>
                        <Button
                          size="xs"
                          variant="ghost"
                          disabled={busy}
                          onClick={() => void handleDeleteSnapshot(snap.id)}
                        >
                          <Trash2 className="h-3 w-3" />
                        </Button>
                      </div>
                    </div>
                  ))
                )}
              </div>
            </div>
          )}

          {activeTab === 'sync' && (
            <div className="space-y-4">
              <div className="divide-y divide-[var(--border-subtle)] rounded-2xl border border-[var(--border-subtle)] bg-[var(--bg-surface)]">
                <div className="flex flex-wrap items-center justify-between gap-4 px-5 py-4">
                  <div className="min-w-0 flex-1">
                    <div className="text-[0.875rem] font-medium text-[var(--fg-primary)]">
                      {t('shell:syncBackup.protocolTitle')}
                    </div>
                    <p className="mt-0.5 text-[0.75rem] text-[var(--fg-muted)]">
                      {t('shell:syncBackup.protocolDesc')}
                    </p>
                  </div>
                  <div className="inline-flex shrink-0 items-center gap-0.5 rounded-lg bg-[var(--bg-muted)] p-0.5 text-[0.8125rem]">
                    <button
                      type="button"
                      onClick={() => setProviderType('webdav')}
                      className={`rounded-md px-3 py-1 transition-all cursor-pointer ${
                        providerType === 'webdav'
                          ? 'bg-[var(--bg-surface)] font-medium text-[var(--fg-primary)] shadow-xs'
                          : 'text-[var(--fg-secondary)] hover:text-[var(--fg-primary)]'
                      }`}
                    >
                      WebDAV
                    </button>
                    <button
                      type="button"
                      onClick={() => setProviderType('s3')}
                      className={`rounded-md px-3 py-1 transition-all cursor-pointer ${
                        providerType === 's3'
                          ? 'bg-[var(--bg-surface)] font-medium text-[var(--fg-primary)] shadow-xs'
                          : 'text-[var(--fg-secondary)] hover:text-[var(--fg-primary)]'
                      }`}
                    >
                      {t('shell:syncBackup.s3Compatible')}
                    </button>
                  </div>
                </div>

                <div className="flex items-center justify-between gap-6 px-5 py-3.5">
                  <label className="w-32 shrink-0 truncate text-[0.875rem] text-[var(--fg-primary)]">
                    {t('shell:syncBackup.endpointLabel')}
                  </label>
                  <Input
                    value={endpointUrl}
                    onChange={(e) => setEndpointUrl(e.target.value)}
                    placeholder={
                      providerType === 'webdav'
                        ? 'https://dav.example.com/dav'
                        : 'https://<account>.r2.cloudflarestorage.com'
                    }
                    className="h-9 flex-1 rounded-lg text-[0.8125rem]"
                  />
                </div>

                {providerType === 'webdav' ? (
                  <>
                    <div className="flex items-center justify-between gap-6 px-5 py-3.5">
                      <label className="w-32 shrink-0 truncate text-[0.875rem] text-[var(--fg-primary)]">
                        {t('shell:syncBackup.usernameLabel')}
                      </label>
                      <Input
                        value={username}
                        onChange={(e) => setUsername(e.target.value)}
                        placeholder={t('shell:syncBackup.usernamePlaceholder')}
                        className="h-9 flex-1 rounded-lg text-[0.8125rem]"
                      />
                    </div>
                    <div className="flex items-center justify-between gap-6 px-5 py-3.5">
                      <label className="w-32 shrink-0 truncate text-[0.875rem] text-[var(--fg-primary)]">
                        {t('shell:syncBackup.passwordLabel')}
                      </label>
                      <Input
                        type="password"
                        value={password}
                        onChange={(e) => setPassword(e.target.value)}
                        placeholder={t('shell:syncBackup.passwordPlaceholder')}
                        className="h-9 flex-1 rounded-lg text-[0.8125rem]"
                      />
                    </div>
                    <div className="flex items-center justify-between gap-6 px-5 py-3.5">
                      <label className="w-32 shrink-0 truncate text-[0.875rem] text-[var(--fg-primary)]">
                        {t('shell:syncBackup.remotePathLabel')}
                      </label>
                      <Input
                        value={remoteBasePath}
                        onChange={(e) => setRemoteBasePath(e.target.value)}
                        placeholder="/sedge-vault"
                        className="h-9 flex-1 rounded-lg text-[0.8125rem]"
                      />
                    </div>
                  </>
                ) : (
                  <>
                    <div className="flex items-center justify-between gap-6 px-5 py-3.5">
                      <label className="w-32 shrink-0 text-[0.875rem] text-[var(--fg-primary)]">
                        Bucket
                      </label>
                      <Input
                        value={s3Bucket}
                        onChange={(e) => setS3Bucket(e.target.value)}
                        placeholder={t('shell:syncBackup.bucketPlaceholder')}
                        className="h-9 flex-1 rounded-lg text-[0.8125rem]"
                      />
                    </div>
                    <div className="flex items-center justify-between gap-6 px-5 py-3.5">
                      <label className="w-32 shrink-0 text-[0.875rem] text-[var(--fg-primary)]">
                        Region
                      </label>
                      <Input
                        value={s3Region}
                        onChange={(e) => setS3Region(e.target.value)}
                        placeholder="auto"
                        className="h-9 flex-1 rounded-lg text-[0.8125rem]"
                      />
                    </div>
                    <div className="flex items-center justify-between gap-6 px-5 py-3.5">
                      <label className="w-32 shrink-0 text-[0.875rem] text-[var(--fg-primary)]">
                        Access Key ID
                      </label>
                      <Input
                        value={s3AccessKey}
                        onChange={(e) => setS3AccessKey(e.target.value)}
                        className="h-9 flex-1 rounded-lg text-[0.8125rem]"
                      />
                    </div>
                    <div className="flex items-center justify-between gap-6 px-5 py-3.5">
                      <label className="w-32 shrink-0 text-[0.875rem] text-[var(--fg-primary)]">
                        Secret Key
                      </label>
                      <Input
                        type="password"
                        value={s3SecretKey}
                        onChange={(e) => setS3SecretKey(e.target.value)}
                        className="h-9 flex-1 rounded-lg text-[0.8125rem]"
                      />
                    </div>
                  </>
                )}

                <div className="flex flex-wrap items-center justify-between gap-3 px-5 py-4">
                  <div className="min-w-0 flex-1 text-[0.75rem] text-[var(--fg-muted)]">
                    {syncReport
                      ? t('shell:syncBackup.lastSyncSummary', {
                          uploaded: syncReport.uploaded.length,
                          downloaded: syncReport.downloaded.length,
                          merged: syncReport.mergedCleanly.length,
                          conflicts: syncReport.conflicts.length,
                        })
                      : t('shell:syncBackup.syncConfigHint')}
                  </div>
                  <div className="flex shrink-0 items-center gap-2">
                    <Button
                      size="sm"
                      variant="secondary"
                      disabled={busy}
                      onClick={() => void handleTestRemote()}
                    >
                      {t('shell:syncBackup.testConnection')}
                    </Button>
                    <Button size="sm" disabled={busy} onClick={() => void handleRunSync()}>
                      <RefreshCw className="h-3.5 w-3.5" />
                      {t('shell:syncBackup.syncNow')}
                    </Button>
                  </div>
                </div>
              </div>
            </div>
          )}

          {activeTab === 'conflicts' && (
            <div className="rounded-2xl border border-[var(--border-subtle)] bg-[var(--bg-surface)]">
              {conflictPaths.length === 0 ? (
                <div className="px-5 py-12 text-center text-[0.8125rem] text-[var(--fg-muted)]">
                  {t('shell:syncBackup.noConflicts')}
                </div>
              ) : (
                <div className="grid grid-cols-3 divide-x divide-[var(--border-subtle)]">
                  <div className="space-y-1 p-3">
                    <div className="px-2 pb-1 text-[0.75rem] font-medium text-[var(--fg-muted)]">
                      {t('shell:syncBackup.pendingConflicts')}
                    </div>
                    {conflictPaths.map((p) => (
                      <button
                        key={p}
                        type="button"
                        title={p}
                        onClick={() => void handleSelectConflict(p)}
                        className={`block w-full truncate rounded-lg px-2.5 py-1.5 text-left text-[0.8125rem] cursor-pointer ${
                          selectedConflictPath === p
                            ? 'bg-[var(--accent-soft)] font-medium text-[var(--accent)]'
                            : 'text-[var(--fg-primary)] hover:bg-[var(--bg-hover)]'
                        }`}
                      >
                        {p}
                      </button>
                    ))}
                  </div>

                  <div className="col-span-2 space-y-3 p-4">
                    {selectedConflictPath ? (
                      <>
                        <div className="flex flex-wrap items-center justify-between gap-2">
                          <div
                            className="flex min-w-0 items-center gap-1.5 text-[0.8125rem] font-medium text-[var(--fg-primary)]"
                            title={deriveOriginalPathFromConflict(selectedConflictPath)}
                          >
                            <GitCompare className="h-4 w-4 shrink-0 text-[var(--accent)]" />
                            <span className="truncate">
                              {t('shell:syncBackup.compareTitle', {
                                path: deriveOriginalPathFromConflict(selectedConflictPath),
                              })}
                            </span>
                          </div>
                          <div className="flex shrink-0 items-center gap-2">
                            <Button
                              size="sm"
                              variant="secondary"
                              disabled={busy}
                              onClick={() => void handleResolveConflict('keep-local')}
                            >
                              {t('shell:syncBackup.keepLocalBtn')}
                            </Button>
                            <Button
                              size="sm"
                              disabled={busy}
                              onClick={() => void handleResolveConflict('adopt-conflict')}
                            >
                              {t('shell:syncBackup.adoptConflictBtn')}
                            </Button>
                          </div>
                        </div>
                        <div className="grid grid-cols-2 gap-3">
                          <div>
                            <div className="mb-1.5 text-[0.75rem] font-medium text-[var(--fg-muted)]">
                              {t('shell:syncBackup.localPrimaryFile')}
                            </div>
                            <pre className="h-64 overflow-auto rounded-xl border border-[var(--border-subtle)] bg-[var(--bg-muted)]/30 p-3 text-[0.75rem] whitespace-pre-wrap">
                              {diffPrimaryText}
                            </pre>
                          </div>
                          <div>
                            <div className="mb-1.5 text-[0.75rem] font-medium text-[var(--warning)]">
                              {t('shell:syncBackup.remoteConflictCopy')}
                            </div>
                            <pre className="h-64 overflow-auto rounded-xl border border-amber-500/30 bg-amber-500/5 p-3 text-[0.75rem] whitespace-pre-wrap">
                              {diffConflictText}
                            </pre>
                          </div>
                        </div>
                      </>
                    ) : (
                      <div className="flex h-64 items-center justify-center rounded-xl border border-dashed border-[var(--border-subtle)] text-[0.8125rem] text-[var(--fg-muted)]">
                        {t('shell:syncBackup.selectConflictPrompt')}
                      </div>
                    )}
                  </div>
                </div>
              )}
            </div>
          )}
      </div>
    </div>
  );
};

export const SyncBackupDialog: React.FC<SyncBackupDialogProps> = ({ open, onOpenChange }) => {
  return (
    <Dialog open={open} onOpenChange={onOpenChange}>
      <DialogContent className="max-w-3xl p-0 overflow-hidden">
        <SyncBackupPanel active={open} defaultTab="sync" compact />
      </DialogContent>
    </Dialog>
  );
};
