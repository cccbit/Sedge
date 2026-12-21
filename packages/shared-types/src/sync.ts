import type { ContentKind } from './content';

export interface SnapshotEntry {
  readonly id: string;
  readonly createdAtMs: number;
  readonly reason: string;
  readonly fileCount: number;
  readonly totalBytes: number;
}

export interface ZipBackupResult {
  readonly outputPath: string;
  readonly fileCount: number;
  readonly totalBytes: number;
  readonly createdAtMs: number;
}

export interface ZipRestoreValidation {
  readonly valid: boolean;
  readonly dryRun: boolean;
  readonly noteFileCount: number;
  readonly assetFileCount: number;
  readonly configFileCount: number;
  readonly warnings: string[];
  readonly errors: string[];
  readonly restoredFiles?: number;
}

export type SyncProviderType = 'webdav' | 's3';

export interface WebDavSyncConfig {
  readonly provider: 'webdav';
  readonly endpointUrl: string;
  readonly username: string;
  readonly password: string;
  readonly remoteBasePath?: string;
  readonly concurrency?: number;
}

export interface S3SyncConfig {
  readonly provider: 's3';
  readonly endpointUrl: string;
  readonly region: string;
  readonly bucket: string;
  readonly accessKeyId: string;
  readonly secretAccessKey: string;
  readonly keyPrefix?: string;
  readonly forcePathStyle?: boolean;
}

export type SyncRemoteConfig = WebDavSyncConfig | S3SyncConfig;

export interface SyncManifestEntry {
  readonly path: string;
  readonly hash: string;
  readonly size: number;
  readonly updatedAtMs: number;
  readonly contentKind?: ContentKind;
  readonly deleted?: boolean;
}

export interface SyncManifestV1 {
  readonly schemaVersion: 1;
  readonly deviceId: string;
  readonly deviceName: string;
  readonly revision: number;
  readonly updatedAtMs: number;
  readonly entries: Record<string, SyncManifestEntry>;
}

export interface DatabaseFieldConflict {
  readonly recordId: string;
  readonly fieldId: string;
  readonly baseValue: unknown;
  readonly localValue: unknown;
  readonly remoteValue: unknown;
  readonly remoteDevice: string;
  readonly detectedAt: string;
}

export type SyncConflictResolutionKind =
  | 'markdown-conflict-copy'
  | 'document-conflict-copy'
  | 'canvas-conflict-copy'
  | 'mindmap-conflict-copy'
  | 'database-schema-conflict-copy'
  | 'database-field-conflicts'
  | 'generic-conflict-copy';

export interface SyncConflictRecord {
  readonly path: string;
  readonly contentKind?: ContentKind;
  readonly resolutionKind: SyncConflictResolutionKind;
  readonly conflictCopyPath?: string;
  readonly fieldConflicts?: DatabaseFieldConflict[];
  readonly baseHash?: string;
  readonly localHash: string;
  readonly remoteHash: string;
  readonly detectedAt: string;
}

export interface SyncRunReport {
  readonly startedAtMs: number;
  readonly finishedAtMs: number;
  readonly uploaded: string[];
  readonly downloaded: string[];
  readonly deletedLocal: string[];
  readonly deletedRemote: string[];
  readonly mergedCleanly: string[];
  readonly conflicts: SyncConflictRecord[];
  readonly errors: Array<{ path: string; message: string }>;
}
