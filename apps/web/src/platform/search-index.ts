import type { ContentKind, SearchQuery, SearchResultItem } from '@sedge/shared-types';
import { inferContentKindFromPath, stripContentExtension } from '@sedge/core';

/**
 * Web 端混合中文检索预分词器（与桌面端 Rust jieba+Bigram 保持一致的 1~2 字中文与驼峰代码召回体验）
 */
export function tokenizeHybridQuery(text: string): string[] {
  const tokens = new Set<string>();
  const normalized = text.trim();
  if (!normalized) return [];

  // 1. 英文/数字及驼峰拆分
  const asciiMatches = normalized.match(/[A-Za-z0-9_]+/g) ?? [];
  for (const word of asciiMatches) {
    tokens.add(word.toLowerCase());
    const camelParts = word
      .replace(/([a-z0-9])([A-Z])/g, '$1 $2')
      .split(/[\s_]+/)
      .filter(Boolean);
    for (const part of camelParts) {
      tokens.add(part.toLowerCase());
    }
  }

  // 2. CJK 单字 + 双字滑窗保底
  const cjkRuns = normalized.match(/[\u4e00-\u9fff]+/g) ?? [];
  for (const run of cjkRuns) {
    for (let i = 0; i < run.length; i += 1) {
      tokens.add(run[i]!);
      if (i + 1 < run.length) {
        tokens.add(run.slice(i, i + 2));
      }
    }
  }

  return Array.from(tokens);
}

const BASE64_DATA_URI_RE = /data:[a-zA-Z0-9/+.-]+;base64,[A-Za-z0-9+/=]{64,}/g;
const MAX_SEMANTIC_TEXT_LENGTH = 200_000;

function pushString(out: string[], value: unknown, budget: { remaining: number }): void {
  if (typeof value !== 'string' || budget.remaining <= 0) return;
  const trimmed = value.trim();
  if (!trimmed) return;
  if (trimmed.startsWith('data:') && trimmed.includes(';base64,')) return;
  const clipped = trimmed.length > budget.remaining ? trimmed.slice(0, budget.remaining) : trimmed;
  out.push(clipped);
  budget.remaining -= clipped.length + 1;
}

function collectProseMirrorText(node: unknown, out: string[], budget: { remaining: number }): void {
  if (!node || typeof node !== 'object' || budget.remaining <= 0) return;
  if (Array.isArray(node)) {
    for (let i = 0; i < node.length && budget.remaining > 0; i += 1) {
      collectProseMirrorText(node[i], out, budget);
    }
    return;
  }
  const rec = node as Record<string, unknown>;
  if (typeof rec.text === 'string') {
    pushString(out, rec.text, budget);
  }
  if (rec.attrs && typeof rec.attrs === 'object') {
    const attrs = rec.attrs as Record<string, unknown>;
    pushString(out, attrs.title, budget);
    pushString(out, attrs.alt, budget);
    pushString(out, attrs.caption, budget);
    pushString(out, attrs.label, budget);
    pushString(out, attrs.latex, budget);
    pushString(out, attrs.code, budget);
  }
  if (Array.isArray(rec.content)) {
    collectProseMirrorText(rec.content, out, budget);
  }
}

function collectBoardText(parsed: Record<string, unknown>, out: string[], budget: { remaining: number }): void {
  pushString(out, parsed.title, budget);
  const elements = Array.isArray(parsed.elements) ? parsed.elements : [];
  for (let i = 0; i < elements.length && budget.remaining > 0; i += 1) {
    const el = elements[i];
    if (!el || typeof el !== 'object') continue;
    const rec = el as Record<string, unknown>;
    pushString(out, rec.text, budget);
    pushString(out, rec.label, budget);
    pushString(out, rec.title, budget);
    pushString(out, rec.mermaidCode, budget);
    // 富文本段落
    if (rec.richText && typeof rec.richText === 'object') {
      const rt = rec.richText as Record<string, unknown>;
      const paragraphs = Array.isArray(rt.paragraphs) ? rt.paragraphs : [];
      for (const p of paragraphs) {
        if (!p || typeof p !== 'object') continue;
        const runs = Array.isArray((p as Record<string, unknown>).runs)
          ? ((p as Record<string, unknown>).runs as unknown[])
          : [];
        for (const run of runs) {
          if (run && typeof run === 'object') {
            pushString(out, (run as Record<string, unknown>).text, budget);
          }
        }
      }
    }
    // 表格单元格
    if (rec.table && typeof rec.table === 'object') {
      const tbl = rec.table as Record<string, unknown>;
      const cells = Array.isArray(tbl.cells) ? tbl.cells : [];
      for (const row of cells) {
        if (Array.isArray(row)) {
          for (const cell of row) {
            if (typeof cell === 'string') {
              pushString(out, cell, budget);
            } else if (cell && typeof cell === 'object') {
              pushString(out, (cell as Record<string, unknown>).text, budget);
            }
          }
        } else if (row && typeof row === 'object') {
          pushString(out, (row as Record<string, unknown>).text, budget);
        }
      }
    }
    // 内嵌思维导图节点
    if (rec.mindmap && typeof rec.mindmap === 'object') {
      collectMindmapText(rec.mindmap as Record<string, unknown>, out, budget);
    }
  }
}

function collectMindmapText(parsed: Record<string, unknown>, out: string[], budget: { remaining: number }): void {
  pushString(out, parsed.title, budget);
  const nodes = parsed.nodes;
  if (nodes && typeof nodes === 'object') {
    const list = Array.isArray(nodes) ? nodes : Object.values(nodes as Record<string, unknown>);
    for (let i = 0; i < list.length && budget.remaining > 0; i += 1) {
      const node = list[i];
      if (!node || typeof node !== 'object') continue;
      const rec = node as Record<string, unknown>;
      pushString(out, rec.text, budget);
      pushString(out, rec.label, budget);
      pushString(out, rec.note, budget);
      pushString(out, rec.summary, budget);
      if (Array.isArray(rec.tags)) {
        for (const tag of rec.tags) pushString(out, tag, budget);
      }
    }
  }
  if (Array.isArray(parsed.relations)) {
    for (const rel of parsed.relations) {
      if (rel && typeof rel === 'object') {
        pushString(out, (rel as Record<string, unknown>).label, budget);
      }
    }
  }
  if (Array.isArray(parsed.summaries)) {
    for (const s of parsed.summaries) {
      if (s && typeof s === 'object') {
        pushString(out, (s as Record<string, unknown>).text, budget);
        pushString(out, (s as Record<string, unknown>).label, budget);
      }
    }
  }
}

function collectDatabaseText(parsed: Record<string, unknown>, out: string[], budget: { remaining: number }): void {
  pushString(out, parsed.name, budget);
  pushString(out, parsed.title, budget);
  pushString(out, parsed.description, budget);
  const schema = (parsed.schema && typeof parsed.schema === 'object'
    ? parsed.schema
    : parsed) as Record<string, unknown>;
  pushString(out, schema.name, budget);
  pushString(out, schema.description, budget);
  const columns = Array.isArray(schema.columns) ? schema.columns : [];
  for (const col of columns) {
    if (!col || typeof col !== 'object') continue;
    const c = col as Record<string, unknown>;
    pushString(out, c.name, budget);
    if (Array.isArray(c.options)) {
      for (const opt of c.options) {
        if (opt && typeof opt === 'object') {
          pushString(out, (opt as Record<string, unknown>).label, budget);
        }
      }
    }
  }
  const records = Array.isArray(parsed.records) ? parsed.records : [];
  for (let i = 0; i < records.length && budget.remaining > 0; i += 1) {
    const rec = records[i];
    if (!rec || typeof rec !== 'object') continue;
    const cells = (rec as Record<string, unknown>).cells;
    if (cells && typeof cells === 'object') {
      for (const val of Object.values(cells as Record<string, unknown>)) {
        if (typeof val === 'string') {
          pushString(out, val, budget);
        } else if (typeof val === 'number') {
          pushString(out, String(val), budget);
        } else if (Array.isArray(val)) {
          for (const item of val) {
            if (typeof item === 'string') pushString(out, item, budget);
          }
        }
      }
    }
  }
}

/**
 * 按内容类型提取纯语义文本，剔除画板/导图/富文档/数据库 JSON 中的坐标、颜色、UUID 等结构噪声
 */
export function extractSemanticTextForIndex(kind: ContentKind, rawContent: string): string {
  if (!rawContent) return '';
  if (kind === 'markdown') {
    const stripped = rawContent.includes(';base64,')
      ? rawContent.replace(BASE64_DATA_URI_RE, '')
      : rawContent;
    return stripped.length > MAX_SEMANTIC_TEXT_LENGTH
      ? stripped.slice(0, MAX_SEMANTIC_TEXT_LENGTH)
      : stripped;
  }

  try {
    const parsed = JSON.parse(rawContent) as unknown;
    if (!parsed || typeof parsed !== 'object') {
      return rawContent.slice(0, MAX_SEMANTIC_TEXT_LENGTH);
    }
    const out: string[] = [];
    const budget = { remaining: MAX_SEMANTIC_TEXT_LENGTH };
    const obj = parsed as Record<string, unknown>;
    if (kind === 'document') {
      pushString(out, obj.title, budget);
      collectProseMirrorText(obj.doc ?? obj.content ?? obj, out, budget);
    } else if (kind === 'board') {
      collectBoardText(obj, out, budget);
    } else if (kind === 'mindmap') {
      collectMindmapText(obj, out, budget);
    } else if (kind === 'database') {
      collectDatabaseText(obj, out, budget);
    }
    return out.join(' ');
  } catch {
    const stripped = rawContent.includes(';base64,')
      ? rawContent.replace(BASE64_DATA_URI_RE, '')
      : rawContent;
    return stripped.length > MAX_SEMANTIC_TEXT_LENGTH
      ? stripped.slice(0, MAX_SEMANTIC_TEXT_LENGTH)
      : stripped;
  }
}

interface IndexedWebDoc {
  relativePath: string;
  title: string;
  lowerTitle: string;
  contentKind: ContentKind;
  plainText: string;
  lowerPlainText: string;
  tokens: Set<string>;
  updatedAtMs: number;
}

const ASCII_TOKEN_RE = /^[a-z0-9_]+$/;

export class WebHybridSearchIndex {
  private readonly docs = new Map<string, IndexedWebDoc>();
  private readonly invertedIndex = new Map<string, Set<string>>();

  upsert(relativePath: string, rawContent: string, updatedAtMs: number): void {
    const kind = inferContentKindFromPath(relativePath);
    if (!kind) return;

    // 先移除旧的倒排条目
    this.removeFromInvertedIndex(relativePath);

    const fileName = relativePath.split('/').pop() ?? relativePath;
    const title = stripContentExtension(fileName);
    const semanticBody = extractSemanticTextForIndex(kind, rawContent);
    const plainText = semanticBody ? `${title}\n${semanticBody}` : title;
    const tokens = new Set(tokenizeHybridQuery(plainText));

    const entry: IndexedWebDoc = {
      relativePath,
      title,
      lowerTitle: title.toLowerCase(),
      contentKind: kind,
      plainText,
      lowerPlainText: plainText.toLowerCase(),
      tokens,
      updatedAtMs,
    };
    this.docs.set(relativePath, entry);

    for (const token of tokens) {
      let bucket = this.invertedIndex.get(token);
      if (!bucket) {
        bucket = new Set<string>();
        this.invertedIndex.set(token, bucket);
      }
      bucket.add(relativePath);
    }
  }

  remove(relativePath: string): void {
    this.removeFromInvertedIndex(relativePath);
    this.docs.delete(relativePath);
  }

  clear(): void {
    this.docs.clear();
    this.invertedIndex.clear();
  }

  getDocumentCount(): number {
    return this.docs.size;
  }

  private removeFromInvertedIndex(relativePath: string): void {
    const prev = this.docs.get(relativePath);
    if (!prev) return;
    for (const token of prev.tokens) {
      const bucket = this.invertedIndex.get(token);
      if (bucket) {
        bucket.delete(relativePath);
        if (bucket.size === 0) {
          this.invertedIndex.delete(token);
        }
      }
    }
  }

  private collectCandidatePaths(keyword: string, queryTokens: string[]): Iterable<string> {
    if (!keyword) {
      return this.docs.keys();
    }

    const candidates = new Set<string>();
    const asciiSubTokens: string[] = [];

    for (const token of queryTokens) {
      const exactBucket = this.invertedIndex.get(token);
      if (exactBucket) {
        for (const path of exactBucket) candidates.add(path);
      }
      if (ASCII_TOKEN_RE.test(token)) {
        asciiSubTokens.push(token);
      }
    }

    // 兼容英文/数字前缀或子串搜索（扫描倒排词表而非全库文档全文）
    if (asciiSubTokens.length > 0) {
      for (const [indexedToken, bucket] of this.invertedIndex.entries()) {
        if (!ASCII_TOKEN_RE.test(indexedToken)) continue;
        for (let i = 0; i < asciiSubTokens.length; i += 1) {
          if (indexedToken.includes(asciiSubTokens[i]!)) {
            for (const path of bucket) candidates.add(path);
            break;
          }
        }
      }
    }

    // 若关键词全是标点或特殊符号（未产生任何 token），回退到全部文档以支持精确符号搜索
    if (queryTokens.length === 0) {
      return this.docs.keys();
    }

    return candidates;
  }

  search(query: SearchQuery): SearchResultItem[] {
    const keyword = query.keyword.trim();
    const limit = query.limit ?? 30;
    const queryTokens = tokenizeHybridQuery(keyword);
    const lowerKey = keyword.toLowerCase();
    const results: SearchResultItem[] = [];
    const kindSet = query.contentKinds?.length ? new Set(query.contentKinds) : null;

    const candidatePaths = this.collectCandidatePaths(keyword, queryTokens);

    for (const path of candidatePaths) {
      const doc = this.docs.get(path);
      if (!doc) continue;
      if (kindSet && !kindSet.has(doc.contentKind)) {
        continue;
      }

      let score = 0;
      let matchIdx = 0;
      if (!keyword) {
        score = 1;
      } else {
        if (doc.lowerTitle.includes(lowerKey)) score += 100;
        const bodyIdx = doc.lowerPlainText.indexOf(lowerKey);
        if (bodyIdx !== -1) {
          score += 40;
          matchIdx = bodyIdx;
        }

        let matchedTokens = 0;
        for (let i = 0; i < queryTokens.length; i += 1) {
          if (doc.tokens.has(queryTokens[i]!)) matchedTokens += 1;
        }
        if (queryTokens.length > 0 && matchedTokens === queryTokens.length) {
          score += 25 + matchedTokens * 5;
        }
      }

      if (score > 0) {
        const start = Math.max(0, matchIdx - 24);
        const snippet = doc.plainText.slice(start, start + 120).replace(/\s+/g, ' ');
        results.push({
          relativePath: doc.relativePath,
          title: doc.title,
          contentKind: doc.contentKind,
          snippet,
          tags: [],
          score,
          updatedAtMs: doc.updatedAtMs,
        });
      }
    }

    return results.sort((a, b) => b.score - a.score).slice(0, limit);
  }
}
