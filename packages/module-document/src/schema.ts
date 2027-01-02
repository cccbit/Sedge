import type { JSONContent } from '@tiptap/core';
import { runSchemaMigration } from '@sedge/core';
import { t } from '@sedge/i18n';
import type { MigrationStep, VersionedPayload } from '@sedge/shared-types';

export const RICH_DOCUMENT_LATEST_VERSION = 1;

export type DocumentPropertyType =
  | 'text'
  | 'list'
  | 'number'
  | 'checkbox'
  | 'date'
  | 'datetime';

export type DocumentPropertyValue = string | number | boolean | readonly string[];

export interface RichDocumentProperty {
  readonly key: string;
  /** 缺省时兼容旧 .doc.json，自动视为 'text' */
  readonly type?: DocumentPropertyType;
  readonly value: DocumentPropertyValue;
}

const VALID_PROPERTY_TYPES = new Set<DocumentPropertyType>([
  'text',
  'list',
  'number',
  'checkbox',
  'date',
  'datetime',
]);

export function getDefaultPropertyValue(type: DocumentPropertyType): DocumentPropertyValue {
  switch (type) {
    case 'list':
      return [];
    case 'checkbox':
      return false;
    case 'number':
    case 'date':
    case 'datetime':
    case 'text':
    default:
      return '';
  }
}

export function inferPropertyTypeFromValue(value: unknown): DocumentPropertyType {
  if (Array.isArray(value)) return 'list';
  if (typeof value === 'boolean') return 'checkbox';
  if (typeof value === 'number' && Number.isFinite(value)) return 'number';
  if (typeof value === 'string') {
    const trimmed = value.trim();
    if (/^\d{4}-\d{2}-\d{2}$/.test(trimmed)) return 'date';
    if (/^\d{4}-\d{2}-\d{2}[T ]\d{2}:\d{2}(?::\d{2})?$/.test(trimmed)) return 'datetime';
  }
  return 'text';
}

export function normalizeDocumentProperty(raw: unknown): RichDocumentProperty | null {
  if (!raw || typeof raw !== 'object') return null;
  const record = raw as Record<string, unknown>;
  if (typeof record.key !== 'string') return null;

  const explicitType = VALID_PROPERTY_TYPES.has(record.type as DocumentPropertyType)
    ? (record.type as DocumentPropertyType)
    : undefined;
  const rawVal = record.value;
  const resolvedType: DocumentPropertyType =
    explicitType ?? (typeof rawVal === 'string' ? 'text' : inferPropertyTypeFromValue(rawVal));

  switch (resolvedType) {
    case 'list': {
      if (Array.isArray(rawVal)) {
        const items = rawVal
          .map((v) => String(v ?? '').trim())
          .filter((v) => v.length > 0);
        return { key: record.key, type: 'list', value: items };
      }
      if (typeof rawVal === 'string' && rawVal.trim()) {
        const items = rawVal
          .split(/[,，\n]+/)
          .map((s) => s.trim())
          .filter(Boolean);
        return { key: record.key, type: 'list', value: items };
      }
      return { key: record.key, type: 'list', value: [] };
    }
    case 'checkbox': {
      if (typeof rawVal === 'boolean') {
        return { key: record.key, type: 'checkbox', value: rawVal };
      }
      const s = String(rawVal ?? '').trim().toLowerCase();
      return { key: record.key, type: 'checkbox', value: s === 'true' || s === '1' || s === 'yes' };
    }
    case 'number': {
      if (typeof rawVal === 'number' && Number.isFinite(rawVal)) {
        return { key: record.key, type: 'number', value: rawVal };
      }
      const s = String(rawVal ?? '').trim();
      if (!s) return { key: record.key, type: 'number', value: '' };
      const parsed = Number(s);
      return { key: record.key, type: 'number', value: Number.isFinite(parsed) ? parsed : '' };
    }
    case 'date': {
      const s = String(rawVal ?? '').trim();
      const m = /^(\d{4}-\d{2}-\d{2})/.exec(s);
      return { key: record.key, type: 'date', value: m ? m[1]! : '' };
    }
    case 'datetime': {
      const s = String(rawVal ?? '').trim();
      const m = /^(\d{4}-\d{2}-\d{2})[T ](\d{2}:\d{2})/.exec(s);
      if (m) return { key: record.key, type: 'datetime', value: `${m[1]}T${m[2]}` };
      const d = /^(\d{4}-\d{2}-\d{2})$/.exec(s);
      return { key: record.key, type: 'datetime', value: d ? `${d[1]}T00:00` : '' };
    }
    case 'text':
    default: {
      if (Array.isArray(rawVal)) {
        return { key: record.key, type: 'text', value: rawVal.map((v) => String(v ?? '')).join(', ') };
      }
      if (rawVal === null || rawVal === undefined) {
        return { key: record.key, type: 'text', value: '' };
      }
      return { key: record.key, type: 'text', value: String(rawVal) };
    }
  }
}

export function convertDocumentPropertyType(
  prop: RichDocumentProperty,
  nextType: DocumentPropertyType
): RichDocumentProperty {
  return (
    normalizeDocumentProperty({
      key: prop.key,
      type: nextType,
      value: prop.value,
    }) ?? {
      key: prop.key,
      type: nextType,
      value: getDefaultPropertyValue(nextType),
    }
  );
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
          .map((item) => normalizeDocumentProperty(item))
          .filter((item): item is RichDocumentProperty => item !== null)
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
      errorMessage: err instanceof Error ? err.message : t('document:schema.jsonParseFailed'),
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
  const hasPropertyValue = (val: DocumentPropertyValue): boolean => {
    if (typeof val === 'string') return val.trim().length > 0;
    if (typeof val === 'number') return Number.isFinite(val);
    if (typeof val === 'boolean') return true;
    return Array.isArray(val) && val.length > 0;
  };
  const cleanProps = meta.properties?.filter(
    (p) => p.key.trim().length > 0 || hasPropertyValue(p.value)
  );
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
  return JSON.stringify(payload);
}
