import type {
  SyncConflictRecord,
  SyncManifestEntry,
  SyncManifestV1,
  SyncRunReport,
} from '@sedge/shared-types';
import { inferContentKindFromPath, normalizeRelativePath } from '../workspace/paths';
import {
  buildConflictCopyPath,
  detectThreeWayAction,
  mergeDatabaseThreeWay,
  resolveConflictKindForPath,
  type DatabaseBundleSnapshot,
} from './conflict';
import { sha256HexSync } from './hash';
import type { SyncRemoteProvider } from './providers';

export interface SyncLocalStore {
  readonly deviceId: string;
  readonly deviceName: string;
  listSyncablePaths(): Promise<string[]>;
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
      throw new Error('已有正在进行的同步任务，请等待当前同步完成后重试');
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

    const localPaths = await this.local.listSyncablePaths();
    const localContents = new Map<string, string>();
    const localHashes = new Map<string, string>();

    for (const relPath of localPaths) {
      const content = await this.local.readFile(relPath);
      if (content !== null) {
        localContents.set(relPath, content);
        localHashes.set(relPath, sha256HexSync(content));
      }
    }

    const allPaths = new Set<string>([
      ...Object.keys(baseManifest.entries),
      ...Object.keys(remoteManifest.entries),
      ...localContents.keys(),
    ]);

    const nextEntries: Record<string, SyncManifestEntry> = {};
    let hasMutation = remoteManifestRaw === null;

    for (const rawPath of Array.from(allPaths).sort()) {
      let relPath: string;
      try {
        relPath = normalizeRelativePath(rawPath);
        if (!relPath || relPath !== rawPath.replace(/\\/g, '/')) {
          throw new Error(`远端或本地包含非规范路径: ${rawPath}`);
        }
      } catch (err) {
        errors.push({ path: rawPath, message: `拒绝同步不安全路径: ${String(err)}` });
        continue;
      }

      try {
        const baseEntry = baseManifest.entries[relPath];
        const remoteEntry = remoteManifest.entries[relPath];
        const baseHash = baseEntry && !baseEntry.deleted ? baseEntry.hash : undefined;
        const remoteHash = remoteEntry && !remoteEntry.deleted ? remoteEntry.hash : undefined;
        const localHash = localHashes.get(relPath);

        const action = detectThreeWayAction(baseHash, localHash, remoteHash);
        const contentKind = inferContentKindFromPath(relPath) ?? undefined;

        if (action === 'noop') {
          if (localHash) {
            nextEntries[relPath] = {
              path: relPath,
              hash: localHash,
              size: utf8ByteLength(localContents.get(relPath) ?? ''),
              updatedAtMs: remoteEntry?.updatedAtMs ?? baseEntry?.updatedAtMs ?? startedAtMs,
              ...(contentKind ? { contentKind } : {}),
            };
          }
          continue;
        }

        hasMutation = true;

        if (action === 'upload') {
          const content = localContents.get(relPath)!;
          await this.remote.putFile(relPath, content);
          await this.local.writeBaseSnapshot?.(relPath, content);
          uploaded.push(relPath);
          nextEntries[relPath] = {
            path: relPath,
            hash: localHash!,
            size: utf8ByteLength(content),
            updatedAtMs: startedAtMs,
            ...(contentKind ? { contentKind } : {}),
          };
          continue;
        }

        if (action === 'download') {
          const remoteContent = await this.remote.getFile(relPath);
          if (remoteContent === null) {
            errors.push({ path: relPath, message: '远端清单声明该文件存在，但实际下载返回 404，已中止该条目以防误删' });
            if (remoteEntry) nextEntries[relPath] = remoteEntry;
            continue;
          }
          await this.local.writeFile(relPath, remoteContent);
          await this.local.writeBaseSnapshot?.(relPath, remoteContent);
          downloaded.push(relPath);
          nextEntries[relPath] = {
            path: relPath,
            hash: sha256HexSync(remoteContent),
            size: utf8ByteLength(remoteContent),
            updatedAtMs: startedAtMs,
            ...(contentKind ? { contentKind } : {}),
          };
          continue;
        }

        if (action === 'delete-remote') {
          await this.remote.deleteFile(relPath);
          deletedRemote.push(relPath);
          continue;
        }

        if (action === 'delete-local') {
          await this.local.deleteFile(relPath);
          deletedLocal.push(relPath);
          continue;
        }

        // === 并发冲突分支：按五类内容模块执行差异化 100% 数据保留策略 ===
        const localContent = localContents.get(relPath) ?? null;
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
            hash: sha256HexSync(remoteContent),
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
          await this.remote.putFile(relPath, localContent);
          await this.local.writeBaseSnapshot?.(relPath, localContent);
          uploaded.push(relPath);
          nextEntries[relPath] = {
            path: relPath,
            hash: localHash!,
            size: localContent.length,
            updatedAtMs: startedAtMs,
            ...(contentKind ? { contentKind } : {}),
          };
          conflicts.push({
            path: relPath,
            ...(contentKind ? { contentKind } : {}),
            resolutionKind,
            ...(baseHash ? { baseHash } : {}),
            localHash: localHash!,
            remoteHash: 'DELETED',
            detectedAt: now.toISOString(),
          });
          continue;
        }

        if (localContent === null || remoteContent === null) {
          continue;
        }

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
                hash: localHash!,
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
                localHash: localHash!,
                remoteHash: remoteHash!,
                detectedAt: now.toISOString(),
              });
              continue;
            }

            if (merged.mergedBundle) {
              const mergedJson = JSON.stringify(merged.mergedBundle, null, 2);
              const mergedHash = sha256HexSync(mergedJson);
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
                  localHash: localHash!,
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
          hash: localHash!,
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
          localHash: localHash!,
          remoteHash: remoteHash!,
          detectedAt: now.toISOString(),
        });
      } catch (err) {
        errors.push({ path: relPath, message: String(err) });
      }
    }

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
