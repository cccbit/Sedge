import { describe, expect, it } from 'vitest';
import type { MigrationStep, VersionedPayload } from '@sedge/shared-types';
import { runSchemaMigration } from '../migration/runner';

describe('cross-version schema migration regression suite', () => {
  const formats = [
    { format: 'sedge-richtext', label: '.doc.json' },
    { format: 'sedge-canvas', label: '.canvas.json' },
    { format: 'sedge-mindmap', label: '.mindmap.json' },
    { format: 'sedge-database', label: '.table/schema.json' },
    { format: 'sedge-doc-theme', label: '.theme.json' },
  ];

  it('executes chained v1 -> v2 -> v3 migrations cleanly across all five JSON formats', () => {
    for (const { format } of formats) {
      const steps: MigrationStep[] = [
        {
          fromVersion: 1,
          toVersion: 2,
          migrate: (input) => ({
            ...input,
            schemaVersion: 2,
            migratedFromV1: true,
          }),
        },
        {
          fromVersion: 2,
          toVersion: 3,
          migrate: (input) => ({
            ...input,
            schemaVersion: 3,
            migratedFromV2: true,
          }),
        },
      ];

      const v1Payload: VersionedPayload & { title: string } = {
        format,
        schemaVersion: 1,
        title: `测试-${format}`,
      };

      const outcome = runSchemaMigration<
        VersionedPayload & { migratedFromV1?: boolean; migratedFromV2?: boolean }
      >(v1Payload, 3, steps);

      expect(outcome.status).toBe('migrated');
      if (outcome.status === 'migrated') {
        expect(outcome.fromVersion).toBe(1);
        expect(outcome.toVersion).toBe(3);
        expect(outcome.readOnly).toBe(false);
        expect(outcome.payload.schemaVersion).toBe(3);
        expect(outcome.payload.migratedFromV1).toBe(true);
        expect(outcome.payload.migratedFromV2).toBe(true);
      }
    }
  });

  it('enforces read-only forward-compatibility protection for unknown future schemaVersion', () => {
    for (const { format } of formats) {
      const futurePayload: VersionedPayload & { experimentalField: { nested: boolean } } = {
        format,
        schemaVersion: 99,
        experimentalField: { nested: true },
      };

      const outcome = runSchemaMigration(futurePayload, 1, []);
      expect(outcome.status).toBe('unsupported-future-version');
      expect(outcome.readOnly).toBe(true);
      if (outcome.status === 'unsupported-future-version') {
        expect(outcome.fileVersion).toBe(99);
        expect(outcome.supportedVersion).toBe(1);
        expect(outcome.rawPayload).toEqual(futurePayload);
      }
    }
  });

  it('throws a clear error when a migration chain has a missing intermediate step', () => {
    const brokenSteps: MigrationStep[] = [
      {
        fromVersion: 1,
        toVersion: 2,
        migrate: (input) => ({ ...input, schemaVersion: 2 }),
      },
    ];

    expect(() =>
      runSchemaMigration({ format: 'sedge-canvas', schemaVersion: 1 }, 3, brokenSteps)
    ).toThrow(/v2/);
  });
});
