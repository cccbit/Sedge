export interface VersionedPayload {
  readonly format: string;
  readonly schemaVersion: number;
}

export type MigrationStep<TFrom extends VersionedPayload = VersionedPayload, TTo extends VersionedPayload = VersionedPayload> = {
  readonly fromVersion: number;
  readonly toVersion: number;
  readonly migrate: (payload: TFrom) => TTo;
};

export type MigrationOutcome<TPayload extends VersionedPayload> =
  | {
      readonly status: 'current';
      readonly payload: TPayload;
      readonly readOnly: false;
    }
  | {
      readonly status: 'migrated';
      readonly fromVersion: number;
      readonly toVersion: number;
      readonly payload: TPayload;
      readonly readOnly: false;
    }
  | {
      /** 遇到高于当前客户端已知版本的文件，强制进入只读保护模式防止写坏高版本字段 */
      readonly status: 'unsupported-future-version';
      readonly fileVersion: number;
      readonly supportedVersion: number;
      readonly rawPayload: VersionedPayload;
      readonly readOnly: true;
    };
