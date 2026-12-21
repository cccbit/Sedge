import type {
  MigrationOutcome,
  MigrationStep,
  VersionedPayload,
} from '@sedge/shared-types';

/**
 * 统一的版本化数据迁移执行器：
 * - 文件版本 == 当前最新版本 -> 直接返回
 * - 文件版本 < 当前最新版本 -> 按版本阶梯顺序迁移
 * - 文件版本 > 当前最新版本 -> 进入只读向前兼容保护模式，防止旧客户端写坏高版本数据
 */
export function runSchemaMigration<TPayload extends VersionedPayload>(
  rawPayload: VersionedPayload,
  latestVersion: number,
  steps: readonly MigrationStep[]
): MigrationOutcome<TPayload> {
  if (!Number.isInteger(rawPayload.schemaVersion) || rawPayload.schemaVersion < 1) {
    throw new Error(
      `格式 "${rawPayload.format}" 含有无效的 schemaVersion: ${String(rawPayload.schemaVersion)}`
    );
  }

  if (rawPayload.schemaVersion === latestVersion) {
    return {
      status: 'current',
      payload: rawPayload as TPayload,
      readOnly: false,
    };
  }

  if (rawPayload.schemaVersion > latestVersion) {
    return {
      status: 'unsupported-future-version',
      fileVersion: rawPayload.schemaVersion,
      supportedVersion: latestVersion,
      rawPayload,
      readOnly: true,
    };
  }

  let current: VersionedPayload = rawPayload;
  const startVersion = rawPayload.schemaVersion;

  while (current.schemaVersion < latestVersion) {
    const prevVersion = current.schemaVersion;
    const step = steps.find((s) => s.fromVersion === prevVersion);
    if (!step) {
      throw new Error(
        `缺少格式 "${rawPayload.format}" 从 v${prevVersion} 升级的迁移器`
      );
    }
    const next = step.migrate(current);
    if (
      !Number.isInteger(next.schemaVersion) ||
      next.schemaVersion <= prevVersion ||
      next.schemaVersion !== step.toVersion ||
      next.schemaVersion > latestVersion
    ) {
      throw new Error(
        `格式 "${rawPayload.format}" 迁移器 v${prevVersion} -> v${step.toVersion} 返回了非法版本号 v${String(next.schemaVersion)}`
      );
    }
    current = next;
  }

  return {
    status: 'migrated',
    fromVersion: startVersion,
    toVersion: current.schemaVersion,
    payload: current as TPayload,
    readOnly: false,
  };
}
