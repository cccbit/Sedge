import { extractSemanticDocumentView } from '@sedge/core';
import type { SemanticDocumentView } from '@sedge/shared-types';

export interface ParsedFrontmatter {
  readonly properties: Array<{ key: string; value: string }>;
  readonly body: string;
  readonly frontmatterLineCount: number;
}

/**
 * 解析 Markdown 顶部的标准 YAML Frontmatter（仅做只读展示与索引，不改写原始文件）
 */
export function parseMarkdownFrontmatter(rawContent: string): ParsedFrontmatter {
  const lines = rawContent.split(/\r?\n/);
  if (lines[0]?.trim() !== '---') {
    return { properties: [], body: rawContent, frontmatterLineCount: 0 };
  }

  let endIdx = -1;
  for (let i = 1; i < lines.length; i += 1) {
    if (lines[i]?.trim() === '---') {
      endIdx = i;
      break;
    }
  }
  if (endIdx <= 0) {
    return { properties: [], body: rawContent, frontmatterLineCount: 0 };
  }

  const properties: Array<{ key: string; value: string }> = [];
  for (let i = 1; i < endIdx; i += 1) {
    const line = lines[i]!.trim();
    const match = /^([a-zA-Z0-9_\u4e00-\u9fa5-]+)\s*:\s*(.*)$/.exec(line);
    if (match) {
      properties.push({
        key: match[1]!,
        value: match[2]!.trim().replace(/^['"]|['"]$/g, ''),
      });
    }
  }

  return {
    properties,
    body: lines.slice(endIdx + 1).join('\n'),
    frontmatterLineCount: endIdx + 1,
  };
}

export function extractMarkdownSemanticView(
  relativePath: string,
  rawContent: string
): SemanticDocumentView {
  return extractSemanticDocumentView(relativePath, 'markdown', rawContent);
}
