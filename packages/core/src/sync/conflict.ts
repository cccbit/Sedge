import type {
  ContentKind,
  DatabaseFieldConflict,
  SyncConflictResolutionKind,
} from '@sedge/shared-types';
import { inferContentKindFromPath } from '../workspace/paths';
import { sha256HexSync } from './hash';

export type ThreeWayAction =
  | 'noop'
  | 'upload'
  | 'download'
  | 'delete-remote'
  | 'delete-local'
  | 'conflict';

/**
 * 三路基准状态判定（严格依据 baseHash / localHash / remoteHash，不信任物理时钟或 HLC 自动覆盖）：
 * - 仅本地变动 => upload / delete-remote
 * - 仅远端变动 => download / delete-local
 * - 两端均相对 baseHash 发生不同修改 => conflict（100% 保留双方数据）
 */
export function detectThreeWayAction(
  baseHash: string | undefined,
  localHash: string | undefined,
  remoteHash: string | undefined
): ThreeWayAction {
  if (localHash === remoteHash) {
    return 'noop';
  }

  const localChanged = localHash !== baseHash;
  const remoteChanged = remoteHash !== baseHash;

  if (!localChanged && remoteChanged) {
    return remoteHash ? 'download' : 'delete-local';
  }
  if (localChanged && !remoteChanged) {
    return localHash ? 'upload' : 'delete-remote';
  }

  // 两端均相对基准变动，且结果不同 -> 严格判定并发冲突
  return 'conflict';
}

function formatConflictStamp(date: Date): string {
  const pad = (n: number) => String(n).padStart(2, '0');
  return `${date.getFullYear()}${pad(date.getMonth() + 1)}${pad(date.getDate())}-${pad(
    date.getHours()
  )}${pad(date.getMinutes())}`;
}

function sanitizeDeviceLabel(deviceName: string): string {
  return (
    deviceName
      .trim()
      .replace(/[^a-zA-Z0-9\u4e00-\u9fff_-]/g, '-')
      .replace(/-+/g, '-')
      .replace(/^-+|-+$/g, '')
      .slice(0, 24) || 'RemoteDevice'
  );
}

/**
 * 按五类内容扩展名生成规范的显式冲突副本路径：
 * 例：notes/设计方案.md -> notes/设计方案.conflict-WinPC-20261220-1600.md
 *     notes/拓扑图.canvas.json -> notes/拓扑图.conflict-WinPC-20261220-1600.canvas.json
 *     notes/需求.table -> notes/需求.conflict-WinPC-20261220-1600.table
 */
export function buildConflictCopyPath(
  relativePath: string,
  remoteDeviceName: string,
  now: Date = new Date()
): string {
  const normalized = relativePath.replace(/\\/g, '/');
  const slashIdx = normalized.lastIndexOf('/');
  const dir = slashIdx >= 0 ? normalized.slice(0, slashIdx + 1) : '';
  const fileName = slashIdx >= 0 ? normalized.slice(slashIdx + 1) : normalized;

  const tag = `.conflict-${sanitizeDeviceLabel(remoteDeviceName)}-${formatConflictStamp(now)}`;

  const multiExts = ['.doc.json', '.canvas.json', '.mindmap.json', '.theme.json', '.table'];
  for (const ext of multiExts) {
    if (fileName.toLowerCase().endsWith(ext)) {
      const stem = fileName.slice(0, -ext.length);
      return `${dir}${stem}${tag}${ext}`;
    }
  }

  const dotIdx = fileName.lastIndexOf('.');
  if (dotIdx > 0) {
    return `${dir}${fileName.slice(0, dotIdx)}${tag}${fileName.slice(dotIdx)}`;
  }
  return `${dir}${fileName}${tag}`;
}

export function resolveConflictKindForPath(relativePath: string): {
  contentKind?: ContentKind;
  resolutionKind: SyncConflictResolutionKind;
} {
  const kind = inferContentKindFromPath(relativePath);
  if (kind === 'markdown') {
    return { contentKind: kind, resolutionKind: 'markdown-conflict-copy' };
  }
  if (kind === 'document') {
    return { contentKind: kind, resolutionKind: 'document-conflict-copy' };
  }
  if (kind === 'canvas') {
    return { contentKind: kind, resolutionKind: 'canvas-conflict-copy' };
  }
  if (kind === 'mindmap') {
    return { contentKind: kind, resolutionKind: 'mindmap-conflict-copy' };
  }
  if (kind === 'database') {
    return { contentKind: kind, resolutionKind: 'database-field-conflicts' };
  }
  return { resolutionKind: 'generic-conflict-copy' };
}

export interface DatabaseBundleSnapshot {
  schema: Record<string, unknown>;
  records: Array<{
    id: string;
    createdAt?: number;
    updatedAt?: number;
    values: Record<string, unknown>;
    _conflicts?: DatabaseFieldConflict[];
    [key: string]: unknown;
  }>;
}

export interface DatabaseThreeWayMergeResult {
  readonly schemaConflict: boolean;
  readonly mergedBundle?: DatabaseBundleSnapshot;
  readonly fieldConflicts: DatabaseFieldConflict[];
}

function stableJson(value: unknown): string {
  if (value === undefined) return '__SEDGE_UNDEFINED__';
  if (value === null || typeof value !== 'object') {
    return JSON.stringify(value);
  }
  if (Array.isArray(value)) {
    return `[${value.map((v) => (v === undefined ? 'null' : stableJson(v))).join(',')}]`;
  }
  const obj = value as Record<string, unknown>;
  const keys = Object.keys(obj)
    .filter((k) => obj[k] !== undefined)
    .sort();
  return `{${keys.map((k) => `${JSON.stringify(k)}:${stableJson(obj[k])}`).join(',')}}`;
}

/**
 * 数据库三路合并器：
 * 1. 若两端同时修改 schema.json（与 base 不同且彼此不同），立即中止自动合并，交由调用方生成整表冲突副本；
 * 2. 若 schema 一致（或仅单端升级），按 recordId + fieldId 执行字段级三路对比：
 *    - 修改不同行或同一行不同字段 -> 无损自动合并；
 *    - 同一行同一字段在两端均相对基准值发生不同修改 -> 保留本地值，并将远端值连同设备名与时间戳
 *      完整挂载到该记录的 `_conflicts` 待确认列表，绝不静默丢弃任意一方数据。
 */
export function mergeDatabaseThreeWay(
  base: DatabaseBundleSnapshot | null,
  local: DatabaseBundleSnapshot,
  remote: DatabaseBundleSnapshot,
  remoteDeviceName: string,
  nowIso: string = new Date().toISOString()
): DatabaseThreeWayMergeResult {
  const baseSchemaHash = base ? sha256HexSync(stableJson(base.schema)) : undefined;
  const localSchemaHash = sha256HexSync(stableJson(local.schema));
  const remoteSchemaHash = sha256HexSync(stableJson(remote.schema));

  const schemaAction = detectThreeWayAction(baseSchemaHash, localSchemaHash, remoteSchemaHash);
  if (schemaAction === 'conflict') {
    return {
      schemaConflict: true,
      fieldConflicts: [],
    };
  }

  const winningSchema = schemaAction === 'download' ? remote.schema : local.schema;

  const baseMap = new Map((base?.records ?? []).map((r) => [r.id, r]));
  const localMap = new Map(local.records.map((r) => [r.id, r]));
  const remoteMap = new Map(remote.records.map((r) => [r.id, r]));

  const allIds = new Set<string>([...localMap.keys(), ...remoteMap.keys()]);
  const mergedRecords: DatabaseBundleSnapshot['records'] = [];
  const allFieldConflicts: DatabaseFieldConflict[] = [];

  for (const recordId of allIds) {
    const bRec = baseMap.get(recordId);
    const lRec = localMap.get(recordId);
    const rRec = remoteMap.get(recordId);

    if (lRec && !rRec) {
      // 仅本地存在：若 base 也有，说明远端删除了该记录；若本地同时改了它，保守保留本地记录避免丢数据
      if (!bRec || stableJson(lRec.values) !== stableJson(bRec.values)) {
        mergedRecords.push(lRec);
      }
      continue;
    }

    if (!lRec && rRec) {
      if (!bRec || stableJson(rRec.values) !== stableJson(bRec.values)) {
        mergedRecords.push(rRec);
      }
      continue;
    }

    if (!lRec || !rRec) continue;

    const fieldIds = new Set<string>([
      ...Object.keys(bRec?.values ?? {}),
      ...Object.keys(lRec.values ?? {}),
      ...Object.keys(rRec.values ?? {}),
    ]);

    const mergedValues: Record<string, unknown> = {};
    const recordConflicts: DatabaseFieldConflict[] = [];
    const seenConflictKeys = new Set<string>();
    for (const existing of [...(lRec._conflicts ?? []), ...(rRec._conflicts ?? [])]) {
      const ck = `${existing.recordId}::${existing.fieldId}::${existing.remoteDevice}::${stableJson(existing.remoteValue)}`;
      if (!seenConflictKeys.has(ck)) {
        seenConflictKeys.add(ck);
        recordConflicts.push(existing);
      }
    }

    for (const fieldId of fieldIds) {
      const bVal = bRec?.values?.[fieldId];
      const lVal = lRec.values?.[fieldId];
      const rVal = rRec.values?.[fieldId];

      const bStr = stableJson(bVal);
      const lStr = stableJson(lVal);
      const rStr = stableJson(rVal);

      if (lStr === rStr) {
        if (lVal !== undefined) mergedValues[fieldId] = lVal;
      } else if (lStr === bStr) {
        if (rVal !== undefined) mergedValues[fieldId] = rVal;
      } else if (rStr === bStr) {
        if (lVal !== undefined) mergedValues[fieldId] = lVal;
      } else {
        // 同一行同一字段并发修改 -> 保留本地值，完整保留远端值至待确认冲突队列
        if (lVal !== undefined) mergedValues[fieldId] = lVal;
        const conflict: DatabaseFieldConflict = {
          recordId,
          fieldId,
          baseValue: bVal ?? null,
          localValue: lVal ?? null,
          remoteValue: rVal ?? null,
          remoteDevice: remoteDeviceName,
          detectedAt: nowIso,
        };
        recordConflicts.push(conflict);
        allFieldConflicts.push(conflict);
      }
    }

    const nowMs = Number.isFinite(Date.parse(nowIso)) ? Date.parse(nowIso) : Date.now();
    mergedRecords.push({
      ...rRec,
      ...lRec,
      updatedAt: Math.max(lRec.updatedAt ?? 0, rRec.updatedAt ?? 0, nowMs),
      values: mergedValues,
      ...(recordConflicts.length > 0 ? { _conflicts: recordConflicts } : {}),
    });
  }

  return {
    schemaConflict: false,
    mergedBundle: {
      schema: winningSchema,
      records: mergedRecords,
    },
    fieldConflicts: allFieldConflicts,
  };
}
