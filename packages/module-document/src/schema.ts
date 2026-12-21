import type { JSONContent } from '@tiptap/core';
import { runSchemaMigration } from '@sedge/core';
import type { MigrationStep, VersionedPayload } from '@sedge/shared-types';

export const RICH_DOCUMENT_LATEST_VERSION = 1;

export interface RichDocumentProperty {
  readonly key: string;
  readonly value: string;
}

export interface RichDocumentPayloadV1 extends VersionedPayload {
  readonly format: 'sedge-richtext' | 'kn-richtext';
  readonly schemaVersion: 1;
  readonly title?: string;
  readonly icon?: string;
  readonly cover?: string;
  readonly createdAt?: string;
  readonly updatedAt: string;
  readonly properties?: readonly RichDocumentProperty[];
  readonly doc: JSONContent;
}

export type ParsedRichDocument =
  | {
      readonly status: 'ready';
      readonly payload: RichDocumentPayloadV1;
      readonly readOnly: false;
      readonly migratedFromVersion?: number;
    }
  | {
      readonly status: 'unsupported-future-version';
      readonly fileVersion: number;
      readonly supportedVersion: number;
      readonly payload: RichDocumentPayloadV1;
      readonly readOnly: true;
    }
  | {
      readonly status: 'corrupted';
      readonly errorMessage: string;
      readonly payload: RichDocumentPayloadV1;
      readonly readOnly: true;
    };

const MIGRATION_STEPS: readonly MigrationStep[] = [];

/**
 * 递归清理 ProseMirror JSON 中非法的空 text 节点（ProseMirror 严禁 { type: "text", text: "" }，
 * 否则会抛出 RangeError: Empty text nodes are not allowed 导致编辑器崩溃）
 */
function sanitizeProseMirrorNode(node: JSONContent): JSONContent | null {
  if (node.type === 'text') {
    if (typeof node.text !== 'string' || node.text.length === 0) {
      return null;
    }
    return node;
  }
  if (!Array.isArray(node.content)) {
    return node;
  }
  const cleaned = node.content
    .map((child) => sanitizeProseMirrorNode(child))
    .filter((child): child is JSONContent => child !== null);
  if (cleaned.length === 0) {
    const { content: _removed, ...rest } = node;
    return rest;
  }
  return { ...node, content: cleaned };
}

export function sanitizeRichDocumentContent(doc: JSONContent, fallbackTitle: string): JSONContent {
  const cleaned = sanitizeProseMirrorNode(doc);
  if (!cleaned || cleaned.type !== 'doc' || !Array.isArray(cleaned.content) || cleaned.content.length === 0) {
    return createEmptyRichDocumentPayload(fallbackTitle).doc;
  }
  return cleaned;
}

export function createEmptyRichDocumentPayload(title: string): RichDocumentPayloadV1 {
  const now = new Date().toISOString();
  return {
    format: 'sedge-richtext',
    schemaVersion: 1,
    title,
    createdAt: now,
    updatedAt: now,
    doc: {
      type: 'doc',
      content: [
        {
          type: 'heading',
          attrs: { level: 1 },
          content: [{ type: 'text', text: title }],
        },
        {
          type: 'paragraph',
        },
      ],
    },
  };
}

export function parseAndMigrateRichDocument(
  rawJson: string,
  fallbackTitle: string
): ParsedRichDocument {
  if (!rawJson.trim()) {
    return {
      status: 'ready',
      payload: createEmptyRichDocumentPayload(fallbackTitle),
      readOnly: false,
    };
  }

  try {
    const parsed = JSON.parse(rawJson) as Record<string, unknown>;
    const format =
      parsed.format === 'kn-richtext' ? 'kn-richtext' : 'sedge-richtext';
    const schemaVersion =
      typeof parsed.schemaVersion === 'number' ? parsed.schemaVersion : 1;

    const normalizedRaw: VersionedPayload = {
      ...parsed,
      format,
      schemaVersion,
    };

    const outcome = runSchemaMigration<RichDocumentPayloadV1>(
      normalizedRaw,
      RICH_DOCUMENT_LATEST_VERSION,
      MIGRATION_STEPS
    );

    if (outcome.status === 'unsupported-future-version') {
      const safeDoc =
        parsed.doc && typeof parsed.doc === 'object'
          ? sanitizeRichDocumentContent(parsed.doc as JSONContent, fallbackTitle)
          : createEmptyRichDocumentPayload(fallbackTitle).doc;
      return {
        status: 'unsupported-future-version',
        fileVersion: outcome.fileVersion,
        supportedVersion: outcome.supportedVersion,
        payload: {
          format,
          schemaVersion: 1,
          title: typeof parsed.title === 'string' ? parsed.title : fallbackTitle,
          updatedAt:
            typeof parsed.updatedAt === 'string'
              ? parsed.updatedAt
              : new Date().toISOString(),
          doc: safeDoc,
        },
        readOnly: true,
      };
    }

    const rawProps = Array.isArray(outcome.payload.properties)
      ? outcome.payload.properties
          .filter(
            (item): item is RichDocumentProperty =>
              Boolean(item) &&
              typeof item === 'object' &&
              typeof (item as RichDocumentProperty).key === 'string' &&
              typeof (item as RichDocumentProperty).value === 'string'
          )
          .map((item) => ({ key: item.key, value: item.value }))
      : undefined;

    const updatedAt =
      typeof outcome.payload.updatedAt === 'string'
        ? outcome.payload.updatedAt
        : new Date().toISOString();

    const payload: RichDocumentPayloadV1 = {
      format,
      schemaVersion: 1,
      title:
        typeof outcome.payload.title === 'string' && outcome.payload.title.trim()
          ? outcome.payload.title
          : fallbackTitle,
      icon:
        typeof outcome.payload.icon === 'string' && outcome.payload.icon.trim()
          ? outcome.payload.icon
          : undefined,
      cover:
        typeof outcome.payload.cover === 'string' && outcome.payload.cover.trim()
          ? outcome.payload.cover
          : undefined,
      createdAt:
        typeof outcome.payload.createdAt === 'string' && outcome.payload.createdAt.trim()
          ? outcome.payload.createdAt
          : updatedAt,
      updatedAt,
      properties: rawProps && rawProps.length > 0 ? rawProps : undefined,
      doc:
        outcome.payload.doc && outcome.payload.doc.type === 'doc'
          ? sanitizeRichDocumentContent(outcome.payload.doc, fallbackTitle)
          : createEmptyRichDocumentPayload(fallbackTitle).doc,
    };

    return {
      status: 'ready',
      payload,
      readOnly: false,
      migratedFromVersion:
        outcome.status === 'migrated' ? outcome.fromVersion : undefined,
    };
  } catch (err) {
    return {
      status: 'corrupted',
      errorMessage: err instanceof Error ? err.message : 'JSON 解析失败',
      payload: {
        format: 'sedge-richtext',
        schemaVersion: 1,
        title: fallbackTitle,
        updatedAt: new Date().toISOString(),
        doc: {
          type: 'doc',
          content: [
            {
              type: 'paragraph',
              content: rawJson ? [{ type: 'text', text: rawJson }] : undefined,
            },
          ],
        },
      },
      readOnly: true,
    };
  }
}

export function serializeRichDocument(
  doc: JSONContent,
  meta: {
    format?: 'sedge-richtext' | 'kn-richtext';
    title?: string;
    icon?: string;
    cover?: string;
    createdAt?: string;
    properties?: readonly RichDocumentProperty[];
  } = {}
): string {
  const now = new Date().toISOString();
  const cleanProps = meta.properties?.filter((p) => p.key.trim() || p.value.trim());
  const payload: RichDocumentPayloadV1 = {
    format: meta.format ?? 'sedge-richtext',
    schemaVersion: 1,
    title: meta.title,
    ...(meta.icon ? { icon: meta.icon } : {}),
    ...(meta.cover ? { cover: meta.cover } : {}),
    createdAt: meta.createdAt ?? now,
    updatedAt: now,
    ...(cleanProps && cleanProps.length > 0 ? { properties: cleanProps } : {}),
    doc,
  };
  return JSON.stringify(payload, null, 2);
}
