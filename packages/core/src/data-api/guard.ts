import type {
  ContentKind,
  DataAccessAuditEntry,
  DataAccessScopePolicy,
  SemanticDocumentView,
  SemanticOutlineNode,
  SemanticRelationTriple,
} from '@sedge/shared-types';
import { t } from '@sedge/i18n';
import { normalizeRelativePath, stripContentExtension } from '../workspace/paths';
import { resolveRelativeDocLink } from '../workspace/links';

export const DEFAULT_DATA_ACCESS_POLICY: DataAccessScopePolicy = {
  enabled: false,
  accessMode: 'read-only',
  allowedPathPrefixes: [],
  deniedPathPrefixes: [],
  allowExternalCloudTransmission: false,
};

/**
 * 受控数据访问安全网关（面向未来 AI 助手与 MCP 适配层）：
 * - 默认关闭，必须用户显式开启；
 * - 默认严格只读；
 * - 黑名单（deniedPathPrefixes）绝对优先于白名单；
 * - 严格隔离本地调用与外部云端传输边界，并记录访问审计日志。
 */
interface CompiledDeniedPrefix {
  readonly raw: string;
  readonly clean: string;
  readonly folded: string;
  readonly slashPrefix: string;
}

interface CompiledAllowedPrefix {
  readonly clean: string;
  readonly folded: string;
  readonly slashPrefix: string;
}

export class DataAccessGuard {
  private compiledDenied: CompiledDeniedPrefix[] = [];
  private compiledAllowed: CompiledAllowedPrefix[] = [];

  constructor(
    private policy: DataAccessScopePolicy = DEFAULT_DATA_ACCESS_POLICY,
    private readonly onAudit?: (entry: DataAccessAuditEntry) => void
  ) {
    this.compilePrefixes(policy);
  }

  private compilePrefixes(policy: DataAccessScopePolicy): void {
    const denied: CompiledDeniedPrefix[] = [];
    for (const raw of policy.deniedPathPrefixes) {
      if (!raw.trim()) continue;
      const clean = normalizeRelativePath(raw).normalize('NFC');
      const folded = clean.toLowerCase();
      denied.push({
        raw,
        clean,
        folded,
        slashPrefix: folded ? `${folded}/` : '',
      });
    }
    this.compiledDenied = denied;

    const allowed: CompiledAllowedPrefix[] = [];
    for (const raw of policy.allowedPathPrefixes) {
      const trimmed = raw.trim();
      if (!trimmed) continue;
      const clean = normalizeRelativePath(trimmed).normalize('NFC');
      const folded = clean.toLowerCase();
      allowed.push({
        clean,
        folded,
        slashPrefix: folded ? `${folded}/` : '',
      });
    }
    this.compiledAllowed = allowed;
  }

  updatePolicy(next: DataAccessScopePolicy): void {
    this.policy = next;
    this.compilePrefixes(next);
  }

  getPolicy(): DataAccessScopePolicy {
    return this.policy;
  }

  canAccessPath(
    relativePath: string,
    channel: 'local' | 'mcp' | 'cloud-ai'
  ): { allowed: boolean; reason?: string } {
    if (!this.policy.enabled) {
      return { allowed: false, reason: t('core:dataApi.errors.disabled') };
    }
    if (channel === 'cloud-ai' && !this.policy.allowExternalCloudTransmission) {
      return { allowed: false, reason: t('core:dataApi.errors.cloudNotAllowed') };
    }

    let normalized: string;
    try {
      normalized = normalizeRelativePath(relativePath).normalize('NFC');
    } catch {
      return { allowed: false, reason: t('core:dataApi.errors.invalidPath', { path: relativePath }) };
    }
    const normalizedFolded = normalized.toLowerCase();

    for (const denied of this.compiledDenied) {
      if (!denied.clean) {
        return { allowed: false, reason: t('core:dataApi.errors.pathDenied', { prefix: denied.raw }) };
      }
      if (normalizedFolded === denied.folded || normalizedFolded.startsWith(denied.slashPrefix)) {
        return { allowed: false, reason: t('core:dataApi.errors.pathDenied', { prefix: denied.clean }) };
      }
    }

    if (this.compiledAllowed.length > 0) {
      const matched = this.compiledAllowed.some((allowed) => {
        if (!allowed.clean) return true;
        return (
          normalizedFolded === allowed.folded || normalizedFolded.startsWith(allowed.slashPrefix)
        );
      });
      if (!matched) {
        return { allowed: false, reason: t('core:dataApi.errors.notInAllowlist') };
      }
    }

    return { allowed: true };
  }

  assertReadAccess(params: {
    relativePaths: string[];
    callerId: string;
    channel: 'local' | 'mcp' | 'cloud-ai';
    action: 'list' | 'read' | 'search';
  }): void {
    const deny = (reason: string): never => {
      this.onAudit?.({
        timestamp: new Date().toISOString(),
        callerId: params.callerId,
        channel: params.channel,
        action: params.action,
        targetPaths: params.relativePaths,
        granted: false,
        reason,
      });
      throw new Error(t('core:dataApi.errors.accessDenied', { reason }));
    };

    if (!this.policy.enabled) {
      deny(t('core:dataApi.errors.disabled'));
    }
    if (params.channel === 'cloud-ai' && !this.policy.allowExternalCloudTransmission) {
      deny(t('core:dataApi.errors.cloudNotAllowed'));
    }

    for (const p of params.relativePaths) {
      const verdict = this.canAccessPath(p, params.channel);
      if (!verdict.allowed) {
        deny(verdict.reason ?? t('core:dataApi.errors.policyDeniedFallback'));
      }
    }

    this.onAudit?.({
      timestamp: new Date().toISOString(),
      callerId: params.callerId,
      channel: params.channel,
      action: params.action,
      targetPaths: params.relativePaths,
      granted: true,
    });
  }
}

/**
 * 将 Markdown 原文剥离 Frontmatter、语法标记、资产路径与 HTML 包装标签，产出干净可读的纯文本。
 * 统一用于字数/字符数/阅读时长统计及 AI 语义读取，避免路径与语法噪声污染统计口径。
 */
export function stripMarkdownToPlainText(rawContent: string): string {
  const lines = rawContent.split(/\r?\n/);
  let startLine = 0;
  if (lines[0]?.trim() === '---') {
    for (let i = 1; i < lines.length; i += 1) {
      if (lines[i]?.trim() === '---') {
        startLine = i + 1;
        break;
      }
    }
  }

  const out: string[] = [];
  let fenceChar: string | null = null;
  let fenceLen = 0;

  for (let i = startLine; i < lines.length; i += 1) {
    const line = lines[i]!;
    const trimmed = line.trim();
    const fenceMatch = /^(`{3,}|~{3,})/.exec(trimmed);
    if (fenceMatch) {
      const marker = fenceMatch[1]!;
      if (!fenceChar) {
        fenceChar = marker[0]!;
        fenceLen = marker.length;
      } else if (
        marker[0] === fenceChar &&
        marker.length >= fenceLen &&
        trimmed.length === marker.length
      ) {
        fenceChar = null;
        fenceLen = 0;
      }
      continue;
    }

    if (fenceChar) {
      if (trimmed) out.push(line);
      continue;
    }

    if (!trimmed) continue;
    // 跳过纯分割线、表格分隔行、块级公式定界符
    if (/^(?:---+|\*\*\*+|___+)$/.test(trimmed)) continue;
    if (/^\|?[\s:|-]+\|?$/.test(trimmed) && trimmed.includes('-')) continue;
    if (trimmed === '$$') continue;

    let clean = line;
    // 剥离单行对齐标签，保留正文
    clean = clean.replace(
      /^<(div|p)\s+align="(?:left|center|right|justify)">(.*)<\/\1>$/i,
      '$2'
    );
    // 剥离 <video> / <img> 标签（保留视频标题）
    clean = clean.replace(/<video\b[^>]*title="([^"]*)"[^>]*>\s*<\/video>/gi, '$1');
    clean = clean.replace(/<video\b[^>]*>\s*<\/video>/gi, '');
    clean = clean.replace(/<img\b[^>]*>/gi, '');
    // 剥离 Callout 头标记
    clean = clean.replace(/^>\s*\[!(?:NOTE|TIP|IMPORTANT|WARNING|CAUTION)\]\s*/i, '');
    // 剥离块级行首标记
    clean = clean
      .replace(/^\s*#{1,6}\s+/, '')
      .replace(/^\s*>\s?/, '')
      .replace(/^\s*[-*+]\s+\[[ xX]\]\s+/, '')
      .replace(/^\s*[-*+]\s+/, '')
      .replace(/^\s*\d+\.\s+/, '');
    // 图片 ![alt|50%|left](url) -> 仅保留可读描述
    clean = clean.replace(/!\[([^\]]*)\]\([^)\s]+\)/g, (_full, rawAlt: string) => {
      const kept = rawAlt
        .split('|')
        .map((s) => s.trim())
        .filter((s) => s && !/^\d{1,3}%$/.test(s) && s !== 'left' && s !== 'center' && s !== 'right');
      return kept.join(' ');
    });
    // 双链与嵌入 ![[target|alias]] / [[target|alias]] -> alias 或 target
    clean = clean.replace(/!?\[\[([^\]|]+)(?:\|([^\]]+))?\]\]/g, (_f, target: string, alias?: string) =>
      (alias ?? target).trim()
    );
    // 普通链接 [label](url) -> label
    clean = clean.replace(/\[([^\]]+)\]\([^)\s]+\)/g, '$1');
    // 表格单元格分隔符 -> 空格
    if (/^\s*\|.*\|\s*$/.test(clean)) {
      clean = clean.replace(/^\s*\||\|\s*$/g, '').replace(/\|/g, ' ');
    }
    // 行内强调/代码/公式定界符
    clean = clean
      .replace(/`([^`]+)`/g, '$1')
      .replace(/\*\*([^*]+)\*\*/g, '$1')
      .replace(/~~([^~]+)~~/g, '$1')
      .replace(/(?<!\*)\*(?!\*)([^*\n]+?)(?<!\*)\*(?!\*)/g, '$1')
      .replace(/\$\$(.+?)\$\$/g, '$1')
      .replace(/(?<!\$)\$(?!\$)([^$\n]+?)\$(?!\$)/g, '$1')
      .replace(/<\/?[a-zA-Z][^>]*>/g, '')
      .trim();

    if (clean) {
      out.push(clean);
    }
  }

  return out.join('\n');
}

/**
 * 标准化五类内容语义提取器（脱离编辑器 UI，为全文检索索引与未来 AI/MCP 上下文组装提供统一视图）
 */
export function extractSemanticDocumentView(
  relativePath: string,
  contentKind: ContentKind,
  rawContent: string
): SemanticDocumentView {
  const cleanRel = relativePath.replace(/\\/g, '/');
  const fileName = cleanRel.split('/').pop() ?? cleanRel;
  const fallbackTitle = stripContentExtension(fileName);

  if (contentKind === 'markdown') {
    const outline: SemanticOutlineNode[] = [];
    const tags = new Set<string>();
    const links = new Set<string>();
    const frontmatter: Record<string, unknown> = {};

    const lines = rawContent.split(/\r?\n/);
    let startLine = 0;
    if (lines[0]?.trim() === '---') {
      let endIdx = -1;
      for (let i = 1; i < lines.length; i += 1) {
        if (lines[i]?.trim() === '---') {
          endIdx = i;
          break;
        }
      }
      if (endIdx > 0) {
        let activeListKey: string | null = null;
        for (let i = 1; i < endIdx; i += 1) {
          const rawLine = lines[i]!;
          const trimmedLine = rawLine.trim();
          const listItemMatch = /^-\s+(.+)$/.exec(trimmedLine);
          if (listItemMatch && activeListKey) {
            const itemVal = listItemMatch[1]!.trim().replace(/^['"]|['"]$/g, '');
            if (itemVal) {
              const prev = Array.isArray(frontmatter[activeListKey])
                ? (frontmatter[activeListKey] as string[])
                : [];
              prev.push(itemVal);
              frontmatter[activeListKey] = prev;
              if (activeListKey === 'tags') tags.add(itemVal);
            }
            continue;
          }
          const kv = /^([a-zA-Z0-9_-]+)\s*:\s*(.*)$/.exec(trimmedLine);
          if (kv) {
            const key = kv[1]!;
            const val = kv[2]!.trim();
            if (val.startsWith('[') && val.endsWith(']')) {
              const items = val
                .slice(1, -1)
                .split(',')
                .map((s) => s.trim().replace(/^['"]|['"]$/g, ''))
                .filter(Boolean);
              frontmatter[key] = items;
              if (key === 'tags') items.forEach((t) => tags.add(t));
              activeListKey = null;
            } else if (val) {
              frontmatter[key] = val.replace(/^['"]|['"]$/g, '');
              if (key === 'tags') tags.add(String(frontmatter[key]));
              activeListKey = null;
            } else {
              activeListKey = key;
            }
          } else {
            activeListKey = null;
          }
        }
        startLine = endIdx + 1;
      }
    }

    let fenceChar: string | null = null;
    let fenceLen = 0;
    for (let i = startLine; i < lines.length; i += 1) {
      const line = lines[i]!;
      const fenceMatch = /^(`{3,}|~{3,})/.exec(line.trim());
      if (fenceMatch) {
        const marker = fenceMatch[1]!;
        if (!fenceChar) {
          fenceChar = marker[0]!;
          fenceLen = marker.length;
        } else if (marker[0] === fenceChar && marker.length >= fenceLen && line.trim().length === marker.length) {
          fenceChar = null;
          fenceLen = 0;
        }
        continue;
      }
      if (fenceChar) continue;

      const headingMatch = /^(#{1,6})\s+(.+?)\s*$/.exec(line);
      if (headingMatch) {
        outline.push({
          level: headingMatch[1]!.length,
          text: headingMatch[2]!,
          anchorId: `line-${i + 1}`,
        });
      }
      for (const tagMatch of line.matchAll(/(?:^|\s)#([\p{L}\p{N}_/-]+)/gu)) {
        if (tagMatch[1]) tags.add(tagMatch[1]);
      }
      for (const wikiMatch of line.matchAll(/\[\[([^\]|]+)(?:\|[^\]]+)?\]\]/g)) {
        if (wikiMatch[1]) links.add(wikiMatch[1].trim());
      }
      for (const mdLinkMatch of line.matchAll(/(?<!!)\[[^\]]+\]\(([^)\s]+)\)/g)) {
        const href = mdLinkMatch[1];
        if (!href) continue;
        const resolved = resolveRelativeDocLink(relativePath, href);
        if (resolved) links.add(resolved);
      }
    }

    return {
      relativePath,
      title: outline[0]?.level === 1 ? outline[0].text : fallbackTitle,
      contentKind,
      plainText: stripMarkdownToPlainText(rawContent),
      outline,
      tags: Array.from(tags),
      links: Array.from(links),
      metadata: Object.keys(frontmatter).length > 0 ? { frontmatter } : {},
    };
  }

  try {
    const parsed = JSON.parse(rawContent) as Record<string, unknown>;
    const title = typeof parsed.title === 'string' && parsed.title.trim() ? parsed.title : fallbackTitle;

    if (contentKind === 'board') {
      const elements = (parsed.elements ?? {}) as Record<string, Record<string, unknown>>;
      const textParts: string[] = [];
      const outline: SemanticOutlineNode[] = [];
      const links = new Set<string>();
      const relations: SemanticRelationTriple[] = [];

      const getElText = (el: Record<string, unknown> | undefined): string => {
        if (!el) return '';
        if (typeof el.text === 'string' && el.text.trim()) return el.text.trim();
        if (typeof el.title === 'string' && el.title.trim()) return el.title.trim();
        return '';
      };

      for (const el of Object.values(elements)) {
        if (el.type === 'section' && typeof el.title === 'string' && el.title.trim()) {
          outline.push({ level: 1, text: el.title.trim(), anchorId: String(el.id ?? '') });
          textParts.push(t('core:dataApi.semantic.sectionPrefix', { title: el.title.trim() }));
        } else if (el.type === 'doc-ref') {
          if (typeof el.targetPath === 'string' && el.targetPath.trim()) {
            links.add(el.targetPath.trim());
          }
          if (typeof el.title === 'string' && el.title.trim()) {
            textParts.push(t('core:dataApi.semantic.docRefPrefix', { title: el.title.trim() }));
          }
        } else if (el.type === 'connector') {
          const startId = (el.startBinding as Record<string, unknown> | undefined)?.elementId as string | undefined;
          const endId = (el.endBinding as Record<string, unknown> | undefined)?.elementId as string | undefined;
          const fromText = startId ? getElText(elements[startId]) : '';
          const toText = endId ? getElText(elements[endId]) : '';
          if (fromText && toText) {
            relations.push({
              fromLabel: fromText,
              relationLabel: typeof el.label === 'string' ? el.label : undefined,
              toLabel: toText,
            });
          }
          if (typeof el.label === 'string' && el.label.trim()) {
            textParts.push(el.label.trim());
          }
        } else if (typeof el.text === 'string' && el.text.trim()) {
          textParts.push(el.text.trim());
        }
      }

      return {
        relativePath,
        title,
        contentKind,
        plainText: textParts.join('\n'),
        outline,
        tags: [],
        links: Array.from(links),
        relations,
        metadata: { elementCount: Object.keys(elements).length },
      };
    }

    if (contentKind === 'mindmap') {
      const nodes = (parsed.nodes ?? {}) as Record<string, Record<string, unknown>>;
      const rootId = typeof parsed.rootId === 'string' ? parsed.rootId : '';
      const outline: SemanticOutlineNode[] = [];
      const textParts: string[] = [];
      const links = new Set<string>();

      const walk = (id: string, level: number, visited: Set<string>) => {
        if (!id || visited.has(id)) return;
        visited.add(id);
        const node = nodes[id];
        if (!node) return;
        const text = typeof node.text === 'string' ? node.text.trim() : '';
        if (text) {
          outline.push({ level, text, anchorId: id });
          textParts.push(`${'  '.repeat(Math.max(0, level - 1))}- ${text}`);
        }
        if (typeof node.note === 'string' && node.note.trim()) {
          textParts.push(
            `${'  '.repeat(level)}${t('core:dataApi.semantic.notePrefix', { note: node.note.trim() })}`
          );
        }
        if (typeof node.docLink === 'string' && node.docLink.trim()) {
          links.add(node.docLink.trim());
        }
        const children = Array.isArray(node.childrenIds) ? (node.childrenIds as string[]) : [];
        for (const childId of children) {
          walk(childId, level + 1, visited);
        }
      };
      walk(rootId, 1, new Set());

      const rawRelations = Array.isArray(parsed.relations) ? parsed.relations : [];
      const relations: SemanticRelationTriple[] = [];
      for (const r of rawRelations) {
        if (!r || typeof r !== 'object') continue;
        const rec = r as Record<string, unknown>;
        const fromText = typeof nodes[String(rec.fromNodeId)]?.text === 'string' ? String(nodes[String(rec.fromNodeId)]?.text) : '';
        const toText = typeof nodes[String(rec.toNodeId)]?.text === 'string' ? String(nodes[String(rec.toNodeId)]?.text) : '';
        if (fromText && toText) {
          relations.push({
            fromLabel: fromText,
            relationLabel: typeof rec.label === 'string' ? rec.label : undefined,
            toLabel: toText,
          });
        }
      }

      return {
        relativePath,
        title,
        contentKind,
        plainText: textParts.join('\n'),
        outline,
        tags: [],
        links: Array.from(links),
        relations: relations.length > 0 ? relations : undefined,
        metadata: { nodeCount: Object.keys(nodes).length },
      };
    }

    if (contentKind === 'database') {
      const schemaObj =
        parsed.schema && typeof parsed.schema === 'object' && !Array.isArray(parsed.schema)
          ? (parsed.schema as Record<string, unknown>)
          : parsed;
      const dbTitle =
        typeof schemaObj.title === 'string' && schemaObj.title.trim()
          ? schemaObj.title.trim()
          : title;
      const columns = Array.isArray(schemaObj.columns)
        ? (schemaObj.columns as Array<Record<string, unknown>>)
        : [];
      const colNameById = new Map<string, string>();
      const optionLabelByCol = new Map<string, Map<string, string>>();
      for (const col of columns) {
        if (typeof col?.id === 'string') {
          colNameById.set(col.id, typeof col.name === 'string' ? col.name : col.id);
          if (Array.isArray(col.options)) {
            const optMap = new Map<string, string>();
            for (const opt of col.options as Array<Record<string, unknown>>) {
              if (typeof opt?.id === 'string' && typeof opt?.label === 'string') {
                optMap.set(opt.id, opt.label);
              }
            }
            optionLabelByCol.set(col.id, optMap);
          }
        }
      }

      const records = Array.isArray(parsed.records)
        ? (parsed.records as Array<Record<string, unknown>>)
        : [];
      const textParts: string[] = [];
      const links = new Set<string>();
      const tags = new Set<string>();
      const outline: SemanticOutlineNode[] = columns
        .filter((c) => typeof c?.name === 'string' && c.name.trim())
        .map((c) => ({ level: 2, text: String(c.name).trim(), anchorId: String(c.id ?? '') }));

      for (const rec of records) {
        if (!rec || typeof rec !== 'object') continue;
        const values = rec.values;
        if (!values || typeof values !== 'object' || Array.isArray(values)) continue;
        const pairs: string[] = [];
        for (const [colId, val] of Object.entries(values as Record<string, unknown>)) {
          if (val === null || val === undefined || val === '') continue;
          const colLabel = colNameById.get(colId) ?? colId;
          const optMap = optionLabelByCol.get(colId);
          if (Array.isArray(val)) {
            const rendered = val
              .map((item) => {
                const s = String(item).trim();
                if (/\.(?:md|doc\.json|board\.json|mindmap\.json|table)$/i.test(s)) {
                  links.add(s);
                }
                return optMap?.get(s) ?? s;
              })
              .filter(Boolean)
              .join(', ');
            if (rendered) pairs.push(`${colLabel}: ${rendered}`);
          } else {
            const strVal = optMap?.get(String(val)) ?? String(val).trim();
            if (strVal) {
              pairs.push(`${colLabel}: ${strVal}`);
              for (const tagMatch of strVal.matchAll(/(?:^|\s)#([\p{L}\p{N}_/-]+)/gu)) {
                if (tagMatch[1]) tags.add(tagMatch[1]);
              }
            }
          }
        }
        if (pairs.length > 0) {
          textParts.push(pairs.join(' | '));
        }
      }

      return {
        relativePath,
        title: dbTitle,
        contentKind,
        plainText: textParts.join('\n'),
        outline,
        tags: Array.from(tags),
        links: Array.from(links),
        metadata: {
          schemaVersion: schemaObj.schemaVersion ?? parsed.schemaVersion,
          columnCount: columns.length,
          recordCount: records.length,
        },
      };
    }

    // document JSON 通用纯文本递归抽取（带递归深度上限保护）
    const collectedTexts: string[] = [];
    const outline: SemanticOutlineNode[] = [];
    const links = new Set<string>();
    const tags = new Set<string>();
    const collect = (node: unknown, depth: number) => {
      if (!node || typeof node !== 'object' || depth > 32) return;
      if (Array.isArray(node)) {
        for (const item of node) collect(item, depth + 1);
        return;
      }
      const record = node as Record<string, unknown>;
      const attrs = (record.attrs ?? undefined) as Record<string, unknown> | undefined;
      if (record.type === 'heading' && Array.isArray(record.content)) {
        const headingText = record.content
          .map((c) => (typeof (c as Record<string, unknown>).text === 'string' ? (c as Record<string, unknown>).text : ''))
          .join('');
        const level = Number(attrs?.level ?? 1);
        const blockId = typeof attrs?.blockId === 'string' ? attrs.blockId : undefined;
        if (headingText.trim()) {
          outline.push({ level, text: headingText.trim(), anchorId: blockId });
        }
      }
      if (record.type === 'docRef' && attrs) {
        const targetPath = typeof attrs.targetPath === 'string' ? attrs.targetPath.trim() : '';
        const label = typeof attrs.label === 'string' ? attrs.label.trim() : '';
        if (targetPath) links.add(targetPath);
        if (label) collectedTexts.push(label);
      }
      if (
        (record.type === 'mathBlock' || record.type === 'displayMathBlock') &&
        attrs &&
        typeof attrs.latex === 'string' &&
        attrs.latex.trim()
      ) {
        collectedTexts.push(attrs.latex.trim());
      }
      if (record.type === 'sedgeImage' && attrs && typeof attrs.caption === 'string' && attrs.caption.trim()) {
        collectedTexts.push(attrs.caption.trim());
      }
      if (typeof record.text === 'string' && record.text.trim()) {
        const txt = record.text.trim();
        collectedTexts.push(txt);
        for (const tagMatch of txt.matchAll(/(?:^|\s)#([\p{L}\p{N}_/-]+)/gu)) {
          if (tagMatch[1]) tags.add(tagMatch[1]);
        }
      }
      for (const value of Object.values(record)) {
        if (typeof value === 'object' && value !== null) collect(value, depth + 1);
      }
    };
    collect(parsed, 0);

    return {
      relativePath,
      title,
      contentKind,
      plainText: collectedTexts.join('\n'),
      outline,
      tags: Array.from(tags),
      links: Array.from(links),
      metadata: { schemaVersion: parsed.schemaVersion },
    };
  } catch {
    return {
      relativePath,
      title: fallbackTitle,
      contentKind,
      plainText: rawContent,
      outline: [],
      tags: [],
      links: [],
      metadata: {},
    };
  }
}
