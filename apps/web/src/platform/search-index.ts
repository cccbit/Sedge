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

interface IndexedWebDoc {
  relativePath: string;
  title: string;
  contentKind: ContentKind;
  plainText: string;
  tokens: Set<string>;
  updatedAtMs: number;
}

export class WebHybridSearchIndex {
  private readonly docs = new Map<string, IndexedWebDoc>();

  upsert(relativePath: string, rawContent: string, updatedAtMs: number): void {
    const kind = inferContentKindFromPath(relativePath);
    if (!kind) return;
    const fileName = relativePath.split('/').pop() ?? relativePath;
    const title = stripContentExtension(fileName);
    const plainText = `${title}\n${rawContent}`;
    this.docs.set(relativePath, {
      relativePath,
      title,
      contentKind: kind,
      plainText,
      tokens: new Set(tokenizeHybridQuery(plainText)),
      updatedAtMs,
    });
  }

  remove(relativePath: string): void {
    this.docs.delete(relativePath);
  }

  clear(): void {
    this.docs.clear();
  }

  getDocumentCount(): number {
    return this.docs.size;
  }

  search(query: SearchQuery): SearchResultItem[] {
    const keyword = query.keyword.trim();
    const limit = query.limit ?? 30;
    const queryTokens = tokenizeHybridQuery(keyword);
    const results: SearchResultItem[] = [];

    for (const doc of this.docs.values()) {
      if (query.contentKinds?.length && !query.contentKinds.includes(doc.contentKind)) {
        continue;
      }

      let score = 0;
      if (!keyword) {
        score = 1;
      } else {
        const lowerTitle = doc.title.toLowerCase();
        const lowerKey = keyword.toLowerCase();
        if (lowerTitle.includes(lowerKey)) score += 100;
        if (doc.plainText.toLowerCase().includes(lowerKey)) score += 40;

        let matchedTokens = 0;
        for (const t of queryTokens) {
          if (doc.tokens.has(t)) matchedTokens += 1;
        }
        if (queryTokens.length > 0 && matchedTokens === queryTokens.length) {
          score += 25 + matchedTokens * 5;
        }
      }

      if (score > 0) {
        const idx = keyword
          ? doc.plainText.toLowerCase().indexOf(keyword.toLowerCase())
          : 0;
        const start = Math.max(0, idx - 24);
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
