import type { CompletionContext, CompletionResult } from '@codemirror/autocomplete';
import { formatMarkdownDocLink } from '@sedge/core';
import type { LinkSuggestionItem } from '@sedge/shared-types';

const KIND_BADGE: Record<LinkSuggestionItem['contentKind'], string> = {
  markdown: 'Markdown',
  document: 'Sedge文档',
  database: '数据库',
  canvas: '画板',
  mindmap: '导图',
};

export function createWikiLinkCompletionSource(options: {
  readonly getSourcePath: () => string;
  readonly getLinkSuggestions: () => LinkSuggestionItem[];
  readonly getPreferredLinkFormat: () => 'relative-markdown' | 'wikilink';
}) {
  return (context: CompletionContext): CompletionResult | null => {
    const match = context.matchBefore(/\[\[[^\]\n]*$/);
    if (!match) return null;

    const query = match.text.slice(2).trim().toLowerCase();
    const sourcePath = options.getSourcePath();
    const preferredFormat = options.getPreferredLinkFormat();
    const items = options.getLinkSuggestions().filter((item) => {
      if (item.relativePath === sourcePath) return false;
      if (!query) return true;
      return (
        item.title.toLowerCase().includes(query) ||
        item.relativePath.toLowerCase().includes(query)
      );
    });

    if (items.length === 0) return null;

    return {
      from: match.from,
      options: items.slice(0, 20).map((item) => ({
        label: item.title,
        detail: `${KIND_BADGE[item.contentKind]}${item.folder ? ` · ${item.folder}` : ''}`,
        apply: (view, _completion, from, to) => {
          const inserted = formatMarkdownDocLink({
            sourceDocPath: sourcePath,
            targetDocPath: item.relativePath,
            targetTitle: item.title,
            preferredFormat,
          });
          // 如果光标后已有自动闭合的 "]]"，同时替换掉避免多出括号
          const after = view.state.doc.sliceString(to, Math.min(view.state.doc.length, to + 2));
          const replaceTo = after === ']]' ? to + 2 : to;
          view.dispatch({
            changes: { from, to: replaceTo, insert: inserted },
            selection: { anchor: from + inserted.length },
          });
        },
      })),
    };
  };
}
