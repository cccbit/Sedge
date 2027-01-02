import type {
  SyncConflictRecord,
  SyncManifestEntry,
  SyncManifestV1,
  SyncRunReport,
} from '@sedge/shared-types';
import { t } from '@sedge/i18n';
import { inferContentKindFromPath, normalizeRelativePath } from '../workspace/paths';
import {
  buildConflictCopyPath,
  detectThreeWayAction,
  mergeDatabaseThreeWay,
  resolveConflictKindForPath,
  type DatabaseBundleSnapshot,
} from './conflict';
import { sha256Hex } from './hash';
import type { SyncRemoteProvider } from './providers';

const SYNC_CONCURRENCY = 6;

async function runWithConcurrency<T>(
  items: readonly T[],
  concurrency: number,
  worker: (item: T) => Promise<void>
): Promise<void> {
  if (items.length === 0) return;
  let cursor = 0;
  const count = Math.min(Math.max(1, concurrency), items.length);
  await Promise.all(
    Array.from({ length: count }, async () => {
      while (cursor < items.length) {
        const item = items[cursor++]!;
        await worker(item);
      }
    })
  );
}

export interface SyncLocalStore {
  readonly deviceId: string;
  readonly deviceName: string;
  listSyncablePaths(): Promise<string[]>;
  /** 可选：一次性获取全库路径与内容 SHA-256 哈希，避免无变更文件全量读盘 */
  listLocalHashes?(): Promise<Record<string, string>>;
  readFile(relativePath: string): Promise<string | null>;
  writeFile(relativePath: string, content: string): Promise<void>;
  deleteFile(relativePath: string): Promise<void>;
  readBaseManifest(): Promise<SyncManifestV1 | null>;
  writeBaseManifest(manifest: SyncManifestV1): Promise<void>;
  /** 可选：读取上次同步成功的基准内容（供数据库字段级三路合并使用） */
  readBaseSnapshot?(relativePath: string): Promise<string | null>;
  writeBaseSnapshot?(relativePath: string, content: string): Promise<void>;
}

export function createEmptySyncManifest(deviceId: string, deviceName: string): SyncManifestV1 {
  return {
    schemaVersion: 1,
    deviceId,
    deviceName,
    revision: 0,
    updatedAtMs: Date.now(),
    entries: {},
  };
}

function tryParseDatabaseBundle(raw: string | null): DatabaseBundleSnapshot | null {
  if (!raw) return null;
  try {
    const parsed = JSON.parse(raw) as Partial<DatabaseBundleSnapshot>;
    if (parsed && typeof parsed.schema === 'object' && Array.isArray(parsed.records)) {
      return parsed as DatabaseBundleSnapshot;
    }
    return null;
  } catch {
    return null;
  }
}

/**
 * 多端异步增量同步引擎：
 * 基于三路基准 manifest（base / local / remote）与五类内容差异化冲突保护策略，
 * 确保离线并发修改 100% 识别冲突且双方数据零静默丢失。
 */
const UTF8_ENCODER = new TextEncoder();
function utf8ByteLength(text: string): number {
  return UTF8_ENCODER.encode(text).byteLength;
}

export class IncrementalSyncEngine {
  private syncing = false;

  constructor(
    private readonly local: SyncLocalStore,
    private readonly remote: SyncRemoteProvider
  ) {}

  async syncOnce(now: Date = new Date()): Promise<SyncRunReport> {
    if (this.syncing) {
      throw new Error(t('core:sync.errors.syncInProgress'));
    }
    this.syncing = true;
    try {
      return await this.runSyncOnce(now);
    } finally {
      this.syncing = false;
    }
  }

  private async runSyncOnce(now: Date): Promise<SyncRunReport> {
    const startedAtMs = now.getTime();
    const uploaded: string[] = [];
    const downloaded: string[] = [];
    const deletedLocal: string[] = [];
    const deletedRemote: string[] = [];
    const mergedCleanly: string[] = [];
    const conflicts: SyncConflictRecord[] = [];
    const errors: Array<{ path: string; message: string }> = [];

    const baseManifest =
      (await this.local.readBaseManifest()) ??
      createEmptySyncManifest(this.local.deviceId, this.local.deviceName);
    const { manifest: remoteManifestRaw, etag: remoteEtag } =
      await this.remote.getRemoteManifest();
    const remoteManifest =
      remoteManifestRaw ?? createEmptySyncManifest('remote-init', 'Remote');

    const localContents = new Map<string, string>();
    const localHashes = new Map<string, string>();

    if (this.local.listLocalHashes) {
      const fastHashes = await this.local.listLocalHashes();
      for (const [relPath, hash] of Object.entries(fastHashes)) {
        if (hash) {
          localHashes.set(relPath, hash);
        }
      }
    } else {
      const localPaths = await this.local.listSyncablePaths();
      await runWithConcurrency(localPaths, SYNC_CONCURRENCY, async (relPath) => {
        const content = await this.local.readFile(relPath);
        if (content !== null) {
          localContents.set(relPath, content);
          localHashes.set(relPath, await sha256Hex(content));
        }
      });
    }

    const readLocalContentLazy = async (relPath: string): Promise<string | null> => {
      if (localContents.has(relPath)) return localContents.get(relPath)!;
      if (!localHashes.has(relPath)) return null;
      const content = await this.local.readFile(relPath);
      if (content !== null) {
        localContents.set(relPath, content);
      }
      return content;
    };

    const allPaths = new Set<string>([
      ...Object.keys(baseManifest.entries),
      ...Object.keys(remoteManifest.entries),
      ...localHashes.keys(),
    ]);

    const nextEntries: Record<string, SyncManifestEntry> = {};
    let hasMutation = remoteManifestRaw === null;

    interface PlannedSyncItem {
      readonly relPath: string;
      readonly action: ReturnType<typeof detectThreeWayAction>;
      readonly baseHash: string | undefined;
      readonly localHash: string | undefined;
      readonly remoteHash: string | undefined;
      readonly remoteEntry: SyncManifestEntry | undefined;
      readonly contentKind: ReturnType<typeof inferContentKindFromPath> | undefined;
    }

    const independentTasks: PlannedSyncItem[] = [];
    const conflictTasks: PlannedSyncItem[] = [];

    for (const rawPath of Array.from(allPaths).sort()) {
      let relPath: string;
      try {
        relPath = normalizeRelativePath(rawPath);
        if (!relPath || relPath !== rawPath.replace(/\\/g, '/')) {
          throw new Error(t('core:sync.errors.nonCanonicalPath', { path: rawPath }));
        }
      } catch (err) {
        errors.push({
          path: rawPath,
          message: t('core:sync.errors.unsafePathRejected', { error: String(err) }),
        });
        continue;
      }

      const baseEntry = baseManifest.entries[relPath];
      const remoteEntry = remoteManifest.entries[relPath];
      const baseHash = baseEntry && !baseEntry.deleted ? baseEntry.hash : undefined;
      const remoteHash = remoteEntry && !remoteEntry.deleted ? remoteEntry.hash : undefined;
      const localHash = localHashes.get(relPath);

      const action = detectThreeWayAction(baseHash, localHash, remoteHash);
      const contentKind = inferContentKindFromPath(relPath) ?? undefined;

      if (action === 'noop') {
        if (localHash) {
          const loaded = localContents.get(relPath);
          nextEntries[relPath] = {
            path: relPath,
            hash: localHash,
            size:
              loaded !== undefined
                ? utf8ByteLength(loaded)
                : (remoteEntry?.size ?? baseEntry?.size ?? 0),
            updatedAtMs: remoteEntry?.updatedAtMs ?? baseEntry?.updatedAtMs ?? startedAtMs,
            ...(contentKind ? { contentKind } : {}),
          };
        }
        continue;
      }

      hasMutation = true;
      const planned: PlannedSyncItem = {
        relPath,
        action,
        baseHash,
        localHash,
        remoteHash,
        remoteEntry,
        contentKind,
      };
      if (action === 'conflict') {
        conflictTasks.push(planned);
      } else {
        independentTasks.push(planned);
      }
    }

    // 独立上传 / 下载 / 删除任务使用并发度 6 的有界并发池执行
    await runWithConcurrency(independentTasks, SYNC_CONCURRENCY, async (task) => {
      const { relPath, action, localHash, remoteEntry, contentKind } = task;
      try {
        if (action === 'upload') {
          const content = await readLocalContentLazy(relPath);
          if (content === null) {
            return;
          }
          const actualHash = await sha256Hex(content);
          await this.remote.putFile(relPath, content);
          await this.local.writeBaseSnapshot?.(relPath, content);
          uploaded.push(relPath);
          nextEntries[relPath] = {
            path: relPath,
            hash: actualHash || localHash!,
            size: utf8ByteLength(content),
            updatedAtMs: startedAtMs,
            ...(contentKind ? { contentKind } : {}),
          };
          return;
        }

        if (action === 'download') {
          const remoteContent = await this.remote.getFile(relPath);
          if (remoteContent === null) {
            errors.push({
              path: relPath,
              message: t('core:sync.errors.remoteMissing404'),
            });
            if (remoteEntry) nextEntries[relPath] = remoteEntry;
            return;
          }
          await this.local.writeFile(relPath, remoteContent);
          await this.local.writeBaseSnapshot?.(relPath, remoteContent);
          downloaded.push(relPath);
          nextEntries[relPath] = {
            path: relPath,
            hash: await sha256Hex(remoteContent),
            size: utf8ByteLength(remoteContent),
            updatedAtMs: startedAtMs,
            ...(contentKind ? { contentKind } : {}),
          };
          return;
        }

        if (action === 'delete-remote') {
          await this.remote.deleteFile(relPath);
          deletedRemote.push(relPath);
          return;
        }

        if (action === 'delete-local') {
          await this.local.deleteFile(relPath);
          deletedLocal.push(relPath);
        }
      } catch (err) {
        errors.push({ path: relPath, message: String(err) });
      }
    });

    // === 并发冲突分支：按五类内容模块执行差异化 100% 数据保留策略 ===
    for (const task of conflictTasks) {
      const { relPath, baseHash, localHash, remoteHash, contentKind } = task;
      try {
        const localContent = await readLocalContentLazy(relPath);
        const remoteContent = remoteHash ? await this.remote.getFile(relPath) : null;
        const remoteDeviceName = remoteManifest.deviceName || 'Remote';
        const { resolutionKind } = resolveConflictKindForPath(relPath);

        // 场景 A：一端删除、另一端修改 -> 保留存活版本，绝不丢数据
        if (localContent === null && remoteContent !== null) {
          await this.local.writeFile(relPath, remoteContent);
          await this.local.writeBaseSnapshot?.(relPath, remoteContent);
          downloaded.push(relPath);
          nextEntries[relPath] = {
            path: relPath,
            hash: await sha256Hex(remoteContent),
            size: remoteContent.length,
            updatedAtMs: startedAtMs,
            ...(contentKind ? { contentKind } : {}),
          };
          conflicts.push({
            path: relPath,
            ...(contentKind ? { contentKind } : {}),
            resolutionKind,
            ...(baseHash ? { baseHash } : {}),
            localHash: 'DELETED',
            remoteHash: remoteHash ?? 'UNKNOWN',
            detectedAt: now.toISOString(),
          });
          continue;
        }

        if (localContent !== null && remoteContent === null) {
          const actualLocalHash = await sha256Hex(localContent);
          await this.remote.putFile(relPath, localContent);
          await this.local.writeBaseSnapshot?.(relPath, localContent);
          uploaded.push(relPath);
          nextEntries[relPath] = {
            path: relPath,
            hash: actualLocalHash || localHash!,
            size: localContent.length,
            updatedAtMs: startedAtMs,
            ...(contentKind ? { contentKind } : {}),
          };
          conflicts.push({
            path: relPath,
            ...(contentKind ? { contentKind } : {}),
            resolutionKind,
            ...(baseHash ? { baseHash } : {}),
            localHash: actualLocalHash || localHash!,
            remoteHash: 'DELETED',
            detectedAt: now.toISOString(),
          });
          continue;
        }

        if (localContent === null || remoteContent === null) {
          continue;
        }

        const effectiveLocalHash = (await sha256Hex(localContent)) || localHash!;

        // 场景 B：数据库模块 -> 字段级三路合并 + Schema 冲突整表副本
        if (contentKind === 'database') {
          const baseRaw = (await this.local.readBaseSnapshot?.(relPath)) ?? null;
          const baseBundle = tryParseDatabaseBundle(baseRaw);
          const localBundle = tryParseDatabaseBundle(localContent);
          const remoteBundle = tryParseDatabaseBundle(remoteContent);

          if (localBundle && remoteBundle) {
            const merged = mergeDatabaseThreeWay(
              baseBundle,
              localBundle,
              remoteBundle,
              remoteDeviceName,
              now.toISOString()
            );

            if (merged.schemaConflict) {
              const conflictCopyPath = buildConflictCopyPath(relPath, remoteDeviceName, now);
              await this.local.writeFile(conflictCopyPath, remoteContent);
              await this.remote.putFile(conflictCopyPath, remoteContent);
              await this.remote.putFile(relPath, localContent);
              await this.local.writeBaseSnapshot?.(relPath, localContent);

              nextEntries[relPath] = {
                path: relPath,
                hash: effectiveLocalHash,
                size: localContent.length,
                updatedAtMs: startedAtMs,
                contentKind: 'database',
              };
              nextEntries[conflictCopyPath] = {
                path: conflictCopyPath,
                hash: remoteHash!,
                size: remoteContent.length,
                updatedAtMs: startedAtMs,
                contentKind: 'database',
              };

              conflicts.push({
                path: relPath,
                contentKind: 'database',
                resolutionKind: 'database-schema-conflict-copy',
                conflictCopyPath,
                ...(baseHash ? { baseHash } : {}),
                localHash: effectiveLocalHash,
                remoteHash: remoteHash!,
                detectedAt: now.toISOString(),
              });
              continue;
            }

            if (merged.mergedBundle) {
              const mergedJson = JSON.stringify(merged.mergedBundle, null, 2);
              const mergedHash = await sha256Hex(mergedJson);
              await this.local.writeFile(relPath, mergedJson);
              await this.remote.putFile(relPath, mergedJson);
              await this.local.writeBaseSnapshot?.(relPath, mergedJson);

              nextEntries[relPath] = {
                path: relPath,
                hash: mergedHash,
                size: mergedJson.length,
                updatedAtMs: startedAtMs,
                contentKind: 'database',
              };

              if (merged.fieldConflicts.length === 0) {
                mergedCleanly.push(relPath);
              } else {
                conflicts.push({
                  path: relPath,
                  contentKind: 'database',
                  resolutionKind: 'database-field-conflicts',
                  fieldConflicts: merged.fieldConflicts,
                  ...(baseHash ? { baseHash } : {}),
                  localHash: effectiveLocalHash,
                  remoteHash: remoteHash!,
                  detectedAt: now.toISOString(),
                });
              }
              continue;
            }
          }
        }

        // 场景 C：Markdown / 富文本 / 画板 / 思维导图 / 通用文件 -> 保留本地主文件，将远端完整写入显式冲突副本
        const conflictCopyPath = buildConflictCopyPath(relPath, remoteDeviceName, now);
        await this.local.writeFile(conflictCopyPath, remoteContent);
        await this.remote.putFile(conflictCopyPath, remoteContent);
        await this.remote.putFile(relPath, localContent);
        await this.local.writeBaseSnapshot?.(relPath, localContent);

        nextEntries[relPath] = {
          path: relPath,
          hash: effectiveLocalHash,
          size: localContent.length,
          updatedAtMs: startedAtMs,
          ...(contentKind ? { contentKind } : {}),
        };
        nextEntries[conflictCopyPath] = {
          path: conflictCopyPath,
          hash: remoteHash!,
          size: remoteContent.length,
          updatedAtMs: startedAtMs,
          ...(contentKind ? { contentKind } : {}),
        };

        conflicts.push({
          path: relPath,
          ...(contentKind ? { contentKind } : {}),
          resolutionKind,
          conflictCopyPath,
          ...(baseHash ? { baseHash } : {}),
          localHash: effectiveLocalHash,
          remoteHash: remoteHash!,
          detectedAt: now.toISOString(),
        });
      } catch (err) {
        errors.push({ path: relPath, message: String(err) });
      }
    }

    uploaded.sort();
    downloaded.sort();
    deletedLocal.sort();
    deletedRemote.sort();

    if (errors.length === 0) {
      if (hasMutation) {
        const nextManifest: SyncManifestV1 = {
          schemaVersion: 1,
          deviceId: this.local.deviceId,
          deviceName: this.local.deviceName,
          revision: Math.max(baseManifest.revision, remoteManifest.revision) + 1,
          updatedAtMs: Date.now(),
          entries: nextEntries,
        };
        await this.remote.putRemoteManifest(nextManifest, remoteEtag);
        await this.local.writeBaseManifest(nextManifest);
      } else if (baseManifest.revision !== remoteManifest.revision) {
        await this.local.writeBaseManifest(remoteManifest);
      }
    }

    return {
      startedAtMs,
      finishedAtMs: Date.now(),
      uploaded,
      downloaded,
      deletedLocal,
      deletedRemote,
      mergedCleanly,
      conflicts,
      errors,
    };
  }
}
