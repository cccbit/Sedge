import { Extension, type JSONContent } from '@tiptap/core';
import { Plugin, PluginKey, type Transaction } from '@tiptap/pm/state';

function collectGuardChangedRanges(
  transactions: readonly Transaction[],
  docSize: number
): Array<{ from: number; to: number }> {
  const ranges: Array<{ from: number; to: number }> = [];
  for (let t = 0; t < transactions.length; t += 1) {
    const tr = transactions[t]!;
    if (!tr.docChanged) continue;
    const maps = tr.mapping.maps;
    const steps = tr.steps;
    for (let m = 0; m < maps.length; m += 1) {
      let hadMapRange = false;
      maps[m]!.forEach((_oldStart, _oldEnd, newStart, newEnd) => {
        hadMapRange = true;
        let from = newStart;
        let to = newEnd;
        for (let nm = m + 1; nm < maps.length; nm += 1) {
          from = maps[nm]!.map(from, -1);
          to = maps[nm]!.map(to, 1);
        }
        for (let nt = t + 1; nt < transactions.length; nt += 1) {
          const nextMapping = transactions[nt]!.mapping;
          from = nextMapping.map(from, -1);
          to = nextMapping.map(to, 1);
        }
        ranges.push({
          from: Math.max(0, Math.min(from, docSize)),
          to: Math.max(0, Math.min(to, docSize)),
        });
      });

      // AddMarkStep / RemoveMarkStep 等不改变位置的 Step 其 StepMap 为空，需直接取 step.from/to 并向后映射
      if (!hadMapRange) {
        const step = steps[m] as { from?: number; to?: number } | undefined;
        if (typeof step?.from === 'number' && typeof step?.to === 'number') {
          let from = step.from;
          let to = step.to;
          for (let nm = m + 1; nm < maps.length; nm += 1) {
            from = maps[nm]!.map(from, -1);
            to = maps[nm]!.map(to, 1);
          }
          for (let nt = t + 1; nt < transactions.length; nt += 1) {
            const nextMapping = transactions[nt]!.mapping;
            from = nextMapping.map(from, -1);
            to = nextMapping.map(to, 1);
          }
          ranges.push({
            from: Math.max(0, Math.min(from, docSize)),
            to: Math.max(0, Math.min(to, docSize)),
          });
        }
      }
    }
  }
  return ranges;
}

/**
 * 统一文档内核的能力约束策略：
 * Markdown 与富文档共用同一套 ProseMirror Schema 与编辑器内核，
 * 通过声明式能力约束控制可用节点、样式与交互入口，避免维护两套编辑器。
 */
export interface DocumentCapabilities {
  readonly kind: 'rich' | 'markdown';
  /** 允许的 Mark 类型集合 */
  readonly allowedMarks: ReadonlySet<string>;
  /** 允许的斜杠菜单命令 ID 集合（null 表示不限制） */
  readonly allowedSlashIds: ReadonlySet<string> | null;
  /** 允许的块级/行内节点类型集合（null 表示不限制） */
  readonly allowedNodes: ReadonlySet<string> | null;
  /** 是否显示字体颜色与文字背景色选择器 */
  readonly allowTextColorAndHighlight: boolean;
  /** 是否允许下划线 */
  readonly allowUnderline: boolean;
  /** 是否允许分栏排版 */
  readonly allowColumns: boolean;
  /** 是否允许高亮块 */
  readonly allowHighlightBlock: boolean;
  /** 是否允许嵌入文档/数据库、倒计时、日期提醒、按钮、HTML 预览等纯富文档专属块 */
  readonly allowRichInteractiveBlocks: boolean;
  /** 是否在顶部显示富文档专属封面/图标/属性面板 */
  readonly allowRichPageMeta: boolean;
  /** 是否启用 Markdown 无损透传节点（frontmatterBlock / rawMarkdownBlock / rawMarkdownInline） */
  readonly enableMarkdownPassthrough: boolean;
}

const ALL_RICH_MARKS = new Set<string>([
  'bold',
  'italic',
  'underline',
  'strike',
  'code',
  'link',
  'textStyle',
  'highlight',
]);

const MARKDOWN_ALLOWED_MARKS = new Set<string>([
  'bold',
  'italic',
  'strike',
  'code',
  'link',
]);

const MARKDOWN_ALLOWED_NODES = new Set<string>([
  'doc',
  'text',
  'hardBreak',
  'paragraph',
  'heading',
  'bulletList',
  'orderedList',
  'listItem',
  'taskList',
  'taskItem',
  'blockquote',
  'horizontalRule',
  'codeBlock',
  'table',
  'tableRow',
  'tableHeader',
  'tableCell',
  // Sedge 扩展语法（有明确 syntax-spec.ts 契约）
  'callout',
  'detailsBlock',
  'mathBlock',
  'displayMathBlock',
  'sedgeImage',
  'sedgeVideo',
  'sedgeFile',
  'sedgeFileInline',
  'docRef',
  // Markdown 无损透传节点
  'frontmatterBlock',
  'rawMarkdownBlock',
  'rawMarkdownInline',
]);

const MARKDOWN_ALLOWED_SLASH_IDS = new Set<string>([
  'paragraph',
  'h1',
  'h2',
  'h3',
  'h4',
  'h5',
  'ordered',
  'bullet',
  'task',
  'code',
  'quote',
  'callout',
  'hr',
  'link',
  'table',
  'image',
  'file',
  'details',
  'math',
  'displayMath',
]);

export const RICH_DOC_CAPABILITIES: DocumentCapabilities = {
  kind: 'rich',
  allowedMarks: ALL_RICH_MARKS,
  allowedSlashIds: null,
  allowedNodes: null,
  allowTextColorAndHighlight: true,
  allowUnderline: true,
  allowColumns: true,
  allowHighlightBlock: true,
  allowRichInteractiveBlocks: true,
  allowRichPageMeta: true,
  enableMarkdownPassthrough: false,
};

export const MARKDOWN_CAPABILITIES: DocumentCapabilities = {
  kind: 'markdown',
  allowedMarks: MARKDOWN_ALLOWED_MARKS,
  allowedSlashIds: MARKDOWN_ALLOWED_SLASH_IDS,
  allowedNodes: MARKDOWN_ALLOWED_NODES,
  allowTextColorAndHighlight: false,
  allowUnderline: false,
  allowColumns: false,
  allowHighlightBlock: false,
  allowRichInteractiveBlocks: false,
  allowRichPageMeta: false,
  enableMarkdownPassthrough: true,
};

/**
 * 按能力约束递归清洗 JSONContent：
 * - 剥离受限 Mark（如颜色、背景高亮、下划线），完整保留文本；
 * - 含文字的受限块级节点（多栏、高亮块）提取保留文字并降级为标准块；
 * - 无文字映射的纯富文档专属交互块移除。
 */
export function sanitizeDocForCapabilities(
  doc: JSONContent,
  capabilities: DocumentCapabilities
): JSONContent {
  if (capabilities.kind === 'rich' && !capabilities.allowedNodes) {
    return doc;
  }

  const transformNode = (node: JSONContent): JSONContent[] => {
    const nodeType = node.type ?? '';

    if (nodeType === 'text') {
      const nextMarks = Array.isArray(node.marks)
        ? node.marks.filter((m) => capabilities.allowedMarks.has(m.type))
        : undefined;
      return [
        {
          ...node,
          ...(nextMarks && nextMarks.length > 0 ? { marks: nextMarks } : { marks: undefined }),
        },
      ];
    }

    // 多栏布局：按列顺序展平为普通块，保留全部文字内容
    if (nodeType === 'columns' && !capabilities.allowColumns) {
      const flattened: JSONContent[] = [];
      for (const col of node.content ?? []) {
        for (const child of col.content ?? []) {
          flattened.push(...transformNode(child));
        }
      }
      return flattened;
    }

    if (nodeType === 'column' && !capabilities.allowColumns) {
      return (node.content ?? []).flatMap(transformNode);
    }

    // 高亮块：降级为标准 callout（note），保留全部内部文字
    if (nodeType === 'highlightBlock' && !capabilities.allowHighlightBlock) {
      const inner = (node.content ?? []).flatMap(transformNode);
      return [
        {
          type: 'callout',
          attrs: { calloutType: 'note' },
          content: inner.length > 0 ? inner : [{ type: 'paragraph' }],
        },
      ];
    }

    // 日期提醒（行内）：提取日期文字保留为纯文本
    if (nodeType === 'dateReminder' && !capabilities.allowRichInteractiveBlocks) {
      const dateStr = String(node.attrs?.date ?? '').trim();
      const timeStr = String(node.attrs?.time ?? '').trim();
      const label = [dateStr, timeStr].filter(Boolean).join(' ');
      return label ? [{ type: 'text', text: label }] : [];
    }

    // 其余无文字映射的纯富文档交互块：移除
    if (capabilities.allowedNodes && !capabilities.allowedNodes.has(nodeType)) {
      return [];
    }

    // 表格单元格在 Markdown 模式下移除背景色与跨行列合并属性
    let nextAttrs = node.attrs ? { ...node.attrs } : undefined;
    if (
      capabilities.kind === 'markdown' &&
      (nodeType === 'tableCell' || nodeType === 'tableHeader') &&
      nextAttrs
    ) {
      delete nextAttrs.backgroundColor;
      delete nextAttrs.colspan;
      delete nextAttrs.rowspan;
    }

    const nextContent = Array.isArray(node.content)
      ? node.content.flatMap(transformNode)
      : undefined;

    return [
      {
        ...node,
        ...(nextAttrs ? { attrs: nextAttrs } : {}),
        ...(nextContent !== undefined ? { content: nextContent } : {}),
      },
    ];
  };

  const transformedChildren = (doc.content ?? []).flatMap(transformNode);
  return {
    ...doc,
    content: transformedChildren.length > 0 ? transformedChildren : [{ type: 'paragraph' }],
  };
}

/**
 * ProseMirror 事务守卫：在受限模式（如 Markdown 模式）下作为最后一道防线，
 * 自动剥离通过快捷键或跨文档粘贴混入的受限 Mark（如颜色、背景高亮、下划线）。
 */
export function createCapabilitiesGuardExtension(capabilities: DocumentCapabilities) {
  return Extension.create({
    name: 'sedgeCapabilitiesGuard',

    addProseMirrorPlugins() {
      if (capabilities.kind === 'rich') {
        return [];
      }
      return [
        new Plugin({
          key: new PluginKey('sedgeCapabilitiesGuard'),
          appendTransaction(transactions, _oldState, newState) {
            if (!transactions.some((tr) => tr.docChanged)) return null;
            const docSize = newState.doc.content.size;
            const changedRanges = collectGuardChangedRanges(transactions, docSize);
            if (changedRanges.length === 0) return null;

            const tr = newState.tr;
            let modified = false;

            for (const range of changedRanges) {
              if (range.from >= range.to) continue;
              newState.doc.nodesBetween(range.from, range.to, (node, pos) => {
                if (node.isText && node.marks.length > 0) {
                  for (const mark of node.marks) {
                    if (!capabilities.allowedMarks.has(mark.type.name)) {
                      tr.removeMark(pos, pos + node.nodeSize, mark.type);
                      modified = true;
                    }
                  }
                }
              });
            }

            if (!modified) return null;
            tr.setMeta('addToHistory', false);
            return tr;
          },
        }),
      ];
    },
  });
}
