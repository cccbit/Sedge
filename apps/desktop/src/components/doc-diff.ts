import { t } from '@sedge/i18n';

export type DiffLineKind = 'same' | 'add' | 'remove';

export interface DiffLine {
  readonly kind: DiffLineKind;
  readonly text: string;
  readonly oldLine?: number;
  readonly newLine?: number;
}

export interface DiffSummary {
  readonly lines: DiffLine[];
  readonly added: number;
  readonly removed: number;
  readonly changed: boolean;
}

/**
 * 将富文本 JSON 文档转换为适合可读对比的纯文本行；Markdown 及其他文本直接返回原文。
 */
export function extractReadableTextForDiff(rawContent: string, contentKind: string): string {
  if (contentKind !== 'document') {
    return rawContent;
  }
  try {
    const parsed = JSON.parse(rawContent) as {
      doc?: { content?: unknown[] };
      content?: unknown[];
    };
    const rootNodes = Array.isArray(parsed.doc?.content)
      ? parsed.doc!.content!
      : Array.isArray(parsed.content)
        ? parsed.content!
        : null;
    if (!rootNodes) return rawContent;

    const lines: string[] = [];
    const readInline = (node: Record<string, unknown>): string => {
      if (typeof node.text === 'string') return node.text;
      if (node.type === 'hardBreak') return '\n';
      const children = Array.isArray(node.content) ? node.content : [];
      return children.map((c) => readInline(c as Record<string, unknown>)).join('');
    };

    const visit = (nodeRaw: unknown, depth = 0) => {
      if (!nodeRaw || typeof nodeRaw !== 'object') return;
      const node = nodeRaw as Record<string, unknown>;
      const type = String(node.type ?? '');
      const attrs = (node.attrs ?? {}) as Record<string, unknown>;
      const children = Array.isArray(node.content) ? node.content : [];
      const indent = depth > 0 ? '  '.repeat(depth) : '';

      switch (type) {
        case 'heading': {
          const level = Math.max(1, Math.min(6, Number(attrs.level ?? 1)));
          lines.push(`${'#'.repeat(level)} ${readInline(node)}`);
          break;
        }
        case 'paragraph': {
          const text = readInline(node);
          lines.push(indent + text);
          break;
        }
        case 'codeBlock': {
          const lang = String(attrs.language ?? '');
          lines.push(`\`\`\`${lang}`);
          lines.push(readInline(node));
          lines.push('```');
          break;
        }
        case 'blockquote':
        case 'callout':
        case 'highlightBlock': {
          for (const child of children) {
            visit(child, depth + 1);
          }
          break;
        }
        case 'bulletList':
        case 'orderedList':
        case 'taskList': {
          children.forEach((item, idx) => {
            if (!item || typeof item !== 'object') return;
            const itemNode = item as Record<string, unknown>;
            const itemAttrs = (itemNode.attrs ?? {}) as Record<string, unknown>;
            const prefix =
              type === 'orderedList'
                ? `${idx + 1}. `
                : type === 'taskList'
                  ? itemAttrs.checked
                    ? '[x] '
                    : '[ ] '
                  : '- ';
            const itemChildren = Array.isArray(itemNode.content) ? itemNode.content : [];
            if (itemChildren.length > 0 && (itemChildren[0] as Record<string, unknown>)?.type === 'paragraph') {
              lines.push(`${indent}${prefix}${readInline(itemChildren[0] as Record<string, unknown>)}`);
              for (let k = 1; k < itemChildren.length; k += 1) {
                visit(itemChildren[k], depth + 1);
              }
            } else {
              for (const c of itemChildren) visit(c, depth + 1);
            }
          });
          break;
        }
        case 'horizontalRule': {
          lines.push('---');
          break;
        }
        case 'sedgeImage': {
          const cap = String(attrs.caption ?? '');
          lines.push(
            cap
              ? t('shell:docDiff.imagePlaceholderWithCaption', { caption: cap })
              : t('shell:docDiff.imagePlaceholder')
          );
          break;
        }
        case 'sedgeVideo': {
          const name = String(attrs.fileName ?? attrs.caption ?? t('shell:docDiff.videoDefaultName'));
          lines.push(t('shell:docDiff.videoPlaceholder', { name }));
          break;
        }
        case 'sedgeFile': {
          const name = String(attrs.fileName ?? t('shell:docDiff.fileDefaultName'));
          lines.push(t('shell:docDiff.filePlaceholder', { name }));
          break;
        }
        case 'table': {
          for (const row of children) {
            if (!row || typeof row !== 'object') continue;
            const cells = Array.isArray((row as Record<string, unknown>).content)
              ? ((row as Record<string, unknown>).content as unknown[])
              : [];
            lines.push(`| ${cells.map((c) => readInline(c as Record<string, unknown>).replace(/\n/g, ' ')).join(' | ')} |`);
          }
          break;
        }
        default: {
          if (children.length > 0) {
            for (const child of children) visit(child, depth);
          } else {
            const t = readInline(node);
            if (t) lines.push(indent + t);
          }
        }
      }
    };

    for (const node of rootNodes) {
      visit(node, 0);
    }
    return lines.join('\n');
  } catch {
    return rawContent;
  }
}

export function extractDocMetaForVersion(
  rawContent: string,
  contentKind: string,
  fallbackTitle: string
): { title: string; icon: string } {
  const defaultTitle = fallbackTitle || t('common:untitled.document');
  if (contentKind === 'document') {
    try {
      const parsed = JSON.parse(rawContent) as { title?: unknown; icon?: unknown };
      const title =
        typeof parsed.title === 'string' && parsed.title.trim()
          ? parsed.title.trim()
          : defaultTitle;
      const icon = typeof parsed.icon === 'string' ? parsed.icon.trim() : '';
      return { title, icon };
    } catch {
      return { title: defaultTitle, icon: '' };
    }
  }
  return { title: defaultTitle, icon: '' };
}

/**
 * 轻量级 LCS 行级 Diff 计算器；超大文档自动退化为前后公共区间对比，避免卡顿。
 */
export function computeLineDiff(oldText: string, newText: string): DiffSummary {
  const a = oldText.replace(/\r\n/g, '\n').split('\n');
  const b = newText.replace(/\r\n/g, '\n').split('\n');

  if (oldText === newText) {
    return {
      lines: a.map((text, idx) => ({ kind: 'same', text, oldLine: idx + 1, newLine: idx + 1 })),
      added: 0,
      removed: 0,
      changed: false,
    };
  }

  let prefix = 0;
  while (prefix < a.length && prefix < b.length && a[prefix] === b[prefix]) {
    prefix += 1;
  }

  let suffix = 0;
  while (
    suffix < a.length - prefix &&
    suffix < b.length - prefix &&
    a[a.length - 1 - suffix] === b[b.length - 1 - suffix]
  ) {
    suffix += 1;
  }

  const aMid = a.slice(prefix, a.length - suffix);
  const bMid = b.slice(prefix, b.length - suffix);
  const lines: DiffLine[] = [];
  let added = 0;
  let removed = 0;

  for (let i = 0; i < prefix; i += 1) {
    lines.push({ kind: 'same', text: a[i]!, oldLine: i + 1, newLine: i + 1 });
  }

  const maxMatrix = 220000;
  if (aMid.length * bMid.length <= maxMatrix && aMid.length > 0 && bMid.length > 0) {
    const m = aMid.length;
    const n = bMid.length;
    const dp = new Int32Array((m + 1) * (n + 1));
    const stride = n + 1;

    for (let i = m - 1; i >= 0; i -= 1) {
      for (let j = n - 1; j >= 0; j -= 1) {
        if (aMid[i] === bMid[j]) {
          dp[i * stride + j] = dp[(i + 1) * stride + j + 1]! + 1;
        } else {
          const down = dp[(i + 1) * stride + j]!;
          const right = dp[i * stride + j + 1]!;
          dp[i * stride + j] = down >= right ? down : right;
        }
      }
    }

    let i = 0;
    let j = 0;
    while (i < m && j < n) {
      if (aMid[i] === bMid[j]) {
        lines.push({
          kind: 'same',
          text: aMid[i]!,
          oldLine: prefix + i + 1,
          newLine: prefix + j + 1,
        });
        i += 1;
        j += 1;
      } else if (dp[(i + 1) * stride + j]! >= dp[i * stride + j + 1]!) {
        lines.push({ kind: 'remove', text: aMid[i]!, oldLine: prefix + i + 1 });
        removed += 1;
        i += 1;
      } else {
        lines.push({ kind: 'add', text: bMid[j]!, newLine: prefix + j + 1 });
        added += 1;
        j += 1;
      }
    }
    while (i < m) {
      lines.push({ kind: 'remove', text: aMid[i]!, oldLine: prefix + i + 1 });
      removed += 1;
      i += 1;
    }
    while (j < n) {
      lines.push({ kind: 'add', text: bMid[j]!, newLine: prefix + j + 1 });
      added += 1;
      j += 1;
    }
  } else {
    for (let i = 0; i < aMid.length; i += 1) {
      lines.push({ kind: 'remove', text: aMid[i]!, oldLine: prefix + i + 1 });
      removed += 1;
    }
    for (let j = 0; j < bMid.length; j += 1) {
      lines.push({ kind: 'add', text: bMid[j]!, newLine: prefix + j + 1 });
      added += 1;
    }
  }

  for (let i = 0; i < suffix; i += 1) {
    const aIdx = a.length - suffix + i;
    const bIdx = b.length - suffix + i;
    lines.push({ kind: 'same', text: a[aIdx]!, oldLine: aIdx + 1, newLine: bIdx + 1 });
  }

  return { lines, added, removed, changed: added > 0 || removed > 0 };
}
