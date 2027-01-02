import { t } from '@sedge/i18n';
import type { SemanticDocumentView, SemanticOutlineNode } from '@sedge/shared-types';
import {
  formatCellToString,
  getColumnTypeLabel,
  parseDatabaseBundle,
} from './repository';

export interface DatabaseSemanticSliceOptions {
  offset?: number;
  limit?: number;
}

/**
 * 数据库标准化语义内容提取器：
 * 输出完整字段结构说明（字段名、数据类型、选项枚举）、分页记录键值摘要及 Relation 关联文档列表。
 */
export function extractDatabaseSemanticView(
  relativePath: string,
  rawContent: string,
  fallbackTitle = t('database:defaults.untitledDatabase'),
  options?: DatabaseSemanticSliceOptions
): SemanticDocumentView {
  const { bundle } = parseDatabaseBundle(rawContent, fallbackTitle);
  const { schema, records } = bundle;
  const links = new Set<string>();
  const tags = new Set<string>();
  const outline: SemanticOutlineNode[] = schema.columns.map((c) => ({
    level: 1,
    text: `${c.name} (${getColumnTypeLabel(c.type) ?? c.type})`,
    anchorId: c.id,
  }));

  const offset = Math.max(0, options?.offset ?? 0);
  const limit = options?.limit ?? records.length;
  const slicedRecords = records.slice(offset, offset + limit);

  const lines: string[] = [];
  lines.push(`# ${schema.title}`);
  lines.push(
    `${t('database:semantic.schemaPrefix')}: ${schema.columns
      .map((c) => {
        const opts = c.options?.length ? `[${c.options.map((o) => o.label).join('/')}]` : '';
        return `${c.name}:${c.type}${opts}`;
      })
      .join(' | ')}`
  );

  for (const rec of slicedRecords) {
    const parts: string[] = [];
    for (const col of schema.columns) {
      const val = rec.values[col.id];
      const formatted = formatCellToString(col, val);
      if (formatted) {
        parts.push(`${col.name}=${formatted}`);
      }
      if (col.type === 'relation') {
        const refs = Array.isArray(val) ? val : typeof val === 'string' && val ? [val] : [];
        for (const r of refs) {
          if (r.trim()) links.add(r.trim());
        }
      }
      if (col.type === 'select' || col.type === 'multi_select') {
        if (formatted) {
          formatted
            .split(',')
            .map((s) => s.trim())
            .filter(Boolean)
            .forEach((t) => tags.add(t));
        }
      }
    }
    if (parts.length > 0) {
      lines.push(`- [${rec.id}] ${parts.join(' ; ')}`);
    }
  }

  return {
    relativePath,
    title: schema.title,
    contentKind: 'database',
    plainText: lines.join('\n'),
    outline,
    tags: Array.from(tags),
    links: Array.from(links),
    metadata: {
      schemaVersion: schema.schemaVersion,
      totalRecords: records.length,
      returnedRecords: slicedRecords.length,
      offset,
      columnCount: schema.columns.length,
      viewCount: schema.views.length,
    },
  };
}
