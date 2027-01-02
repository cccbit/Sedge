import React, { useEffect, useMemo, useRef, useState } from 'react';
import { createPortal } from 'react-dom';
import { t as i18nT, useTranslation } from '@sedge/i18n';
import { Extension, type Editor, type JSONContent } from '@tiptap/core';
import { Fragment, type Node as PMNode } from '@tiptap/pm/model';
import { Plugin, PluginKey, TextSelection, type Transaction } from '@tiptap/pm/state';
import { undoDepth, redoDepth } from '@tiptap/pm/history';
import { Decoration, DecorationSet } from '@tiptap/pm/view';
import { EditorContent, useEditor } from '@tiptap/react';
import StarterKit from '@tiptap/starter-kit';
import Placeholder from '@tiptap/extension-placeholder';
import TaskList from '@tiptap/extension-task-list';
import TaskItem from '@tiptap/extension-task-item';
import Table from '@tiptap/extension-table';
import TableRow from '@tiptap/extension-table-row';
import TableCell from '@tiptap/extension-table-cell';
import TableHeader from '@tiptap/extension-table-header';
import Link from '@tiptap/extension-link';
import Underline from '@tiptap/extension-underline';
import Highlight from '@tiptap/extension-highlight';
import TextStyle from '@tiptap/extension-text-style';
import Color from '@tiptap/extension-color';
import {
  AlarmClock,
  AlertTriangle,
  AlignCenter,
  AlignJustify,
  AlignLeft,
  AlignRight,
  ArrowDown,
  ArrowLeft,
  ArrowRight,
  ArrowUp,
  Bold,
  CaseSensitive,
  Check,
  CheckSquare,
  ChevronDown,
  ChevronRight,
  ChevronUp,
  ClipboardPaste,
  ClipboardType,
  Clock,
  Code,
  Columns2,
  Copy,
  Eraser,
  ExternalLink,
  FileCode2,
  FileOutput,
  GripVertical,
  Heading1,
  Heading2,
  Heading3,
  Heading4,
  Heading5,
  Image as ImageIcon,
  ImagePlus,
  IndentDecrease,
  IndentIncrease,
  Italic,
  Layers,
  List,
  ListOrdered,
  MoreHorizontal,
  MousePointerClick,
  Paintbrush,
  Palette,
  PanelLeft,
  PanelTop,
  Paperclip,
  Pilcrow,
  Plus,
  PlusSquare,
  Redo2,
  Repeat2,
  Scissors,
  Search,
  ShieldAlert,
  SlidersHorizontal,
  SmilePlus,
  Strikethrough,
  Table as TableIcon,
  TableCellsMerge,
  TableCellsSplit,
  TextSelect,
  Timer,
  Trash2,
  Underline as UnderlineIcon,
  Undo2,
  WrapText,
  X,
} from 'lucide-react';
import {
  EditorFindReplaceBar,
  EditorUploadBanner,
  fileToBase64,
  formatRelativeDocTimestamp as formatDocTimestamp,
  navigateSlashMenuIndex,
  validateUploadFiles,
} from '@sedge/editor-shared';
import {
  AUTO_UNTITLED_CHANGED_EVENT,
  computeAssetRelativePath,
  formatAutoUntitledDisplayName,
  inferContentKindFromPath,
  isAutoUntitledPath,
  readClipboardRich,
  readClipboardText,
  stripContentExtension,
} from '@sedge/core';
import { CONTENT_KIND_META, type ContentKind, type LinkSuggestionItem } from '@sedge/shared-types';
import {
  ACTION_BUTTON_COLORS,
  ActionButtonNode,
  CalloutNode,
  type ActionButtonColorId,
  type ActionButtonKind,
  ColumnNode,
  ColumnPickerPopover,
  ColumnsNode,
  CountdownNode,
  DetailsBlockNode,
  DisplayMathBlockNode,
  DocRefNode,
  DocumentEmbedNode,
  EmbedKindIcon,
  HighlightBlockNode,
  MathBlockNode,
  RichDocColorSchemeContext,
  SedgeCodeBlockNode,
  SedgeFileInlineNode,
  SedgeFileNode,
  SedgeImageNode,
  SedgeVideoNode,
  UniqueBlockId,
  createColumnsContent,
  type EmbeddedDocumentRenderParams,
} from './extensions/custom-nodes';
import {
  FrontmatterBlockNode,
  RawMarkdownBlockNode,
  RawMarkdownInlineNode,
} from './extensions/markdown-passthrough-nodes';
import {
  RICH_DOC_CAPABILITIES,
  createCapabilitiesGuardExtension,
  type DocumentCapabilities,
} from './capabilities';
import { HtmlPreviewNode, MAX_HTML_PREVIEW_FILE_BYTES } from './extensions/html-preview-node';
import { DateReminderNode, getTomorrowIsoDate } from './extensions/date-reminder-node';
import { DocEmojiView, EmojiPickerPopover } from './EmojiPickerPopover';
import { TableOverlayControls } from './TableOverlayControls';
import {
  LinkEditPanel,
  LinkHoverToolbar,
  LinkMenuIcon,
  normalizeLinkHref,
  openExternalUrl,
} from './LinkHoverToolbar';
import { DocumentPropertiesPanel } from './DocumentPropertiesPanel';
import {
  parseAndMigrateRichDocument,
  serializeRichDocument,
  type RichDocumentProperty,
} from './schema';
import './document-editor.css';

const HighlightBlockIcon: React.FC<{ className?: string }> = ({ className }) => (
  <svg
    viewBox="0 0 24 24"
    fill="none"
    stroke="currentColor"
    strokeWidth="2"
    strokeLinecap="round"
    strokeLinejoin="round"
    className={className}
    aria-hidden="true"
  >
    <rect x="4" y="4.5" width="16" height="6.5" rx="1.8" />
    <line x1="4" y1="15" x2="18.5" y2="15" />
    <line x1="4" y1="19.5" x2="11.5" y2="19.5" />
  </svg>
);

const CodeBlockMenuIcon: React.FC<{ className?: string }> = ({ className }) => (
  <svg
    viewBox="0 0 24 24"
    fill="none"
    stroke="currentColor"
    strokeWidth="2.1"
    strokeLinecap="round"
    strokeLinejoin="round"
    className={className}
    aria-hidden="true"
  >
    <path d="M9 5H8a2 2 0 0 0-2 2v3a2 2 0 0 1-2 2 2 2 0 0 1 2 2v3a2 2 0 0 0 2 2h1" />
    <path d="M15 5h1a2 2 0 0 1 2 2v3a2 2 0 0 0 2 2 2 2 0 0 0-2 2v3a2 2 0 0 1-2 2h-1" />
  </svg>
);

const QuoteMenuIcon: React.FC<{ className?: string }> = ({ className }) => (
  <svg
    viewBox="0 0 24 24"
    fill="currentColor"
    className={className}
    aria-hidden="true"
  >
    <path d="M9.6 6.2c-2.6 1.5-4.3 4-4.3 7 0 2.5 1.5 4.3 3.7 4.3 1.9 0 3.3-1.4 3.3-3.2 0-1.8-1.3-3.1-3-3.1-.4 0-.8.1-1.1.2.4-1.5 1.3-2.9 2.7-3.8l-1.3-1.4zm8.2 0c-2.6 1.5-4.3 4-4.3 7 0 2.5 1.5 4.3 3.7 4.3 1.9 0 3.3-1.4 3.3-3.2 0-1.8-1.3-3.1-3-3.1-.4 0-.8.1-1.1.2.4-1.5 1.3-2.9 2.7-3.8l-1.3-1.4z" />
  </svg>
);

const DividerMenuIcon: React.FC<{ className?: string }> = ({ className }) => (
  <svg
    viewBox="0 0 24 24"
    fill="none"
    stroke="currentColor"
    strokeWidth="2.1"
    strokeLinecap="round"
    className={className}
    aria-hidden="true"
  >
    <line x1="4" y1="6.5" x2="7.2" y2="6.5" />
    <line x1="10.4" y1="6.5" x2="13.6" y2="6.5" />
    <line x1="16.8" y1="6.5" x2="20" y2="6.5" />
    <line x1="4" y1="12" x2="20" y2="12" />
    <line x1="4" y1="17.5" x2="7.2" y2="17.5" />
    <line x1="10.4" y1="17.5" x2="13.6" y2="17.5" />
    <line x1="16.8" y1="17.5" x2="20" y2="17.5" />
  </svg>
);

const HIGHLIGHT_BLOCK_EMOJIS = [
  '💡', '📌', '🔥', '⭐', '✨', '🎯', '🚀', '📝', '🎉', '❤️',
  '🐵', '🐱', '🐶', '🦊', '🐼', '🍀', '🌈', '☀️', '⚡', '💎',
];

function pickRandomHighlightEmoji(): string {
  return HIGHLIGHT_BLOCK_EMOJIS[Math.floor(Math.random() * HIGHLIGHT_BLOCK_EMOJIS.length)] ?? '💡';
}

export interface RichDocumentEditorProps {
  readonly relativePath: string;
  readonly documentTitle?: string;
  readonly onRenameTitle?: (nextTitle: string) => void;
  readonly rawContent: string;
  /** 外部磁盘重载时递增，以重置编辑器内容 */
  readonly contentRevision?: number;
  readonly colorScheme: 'light' | 'dark';
  readonly linkSuggestions: LinkSuggestionItem[];
  readonly scrollToBlockId?: { blockId: string; token: number } | null;
  readonly onChange: (nextJson: string) => void;
  readonly onOpenLink: (targetPath: string) => void;
  readonly onUploadAsset: (file: {
    fileName: string;
    mimeType: string;
    bytesBase64: string;
  }) => Promise<string>;
  readonly resolveAssetUrl: (assetSubPath: string) => Promise<string | null>;
  readonly checkAssetExists?: (assetSubPath: string) => Promise<boolean>;
  readonly onRevealAsset?: (assetSubPath: string) => void;
  readonly onOpenAsset?: (assetSubPath: string) => void;
  readonly onDeleteAsset?: (assetSubPath: string) => void;
  readonly onOpenAssetPicker?: (onSelectAsset: (assetSubPath: string, fileName: string) => void) => void;
  readonly onRequestConvertToMarkdown?: (currentJson: string) => void;
  /** 上报标题行中心相对编辑区顶部的垂直位置，用于对齐大纲展开/收起按钮 */
  readonly onOutlineAnchorChange?: (topPx: number) => void;
  readonly createdAtMs?: number;
  readonly updatedAtMs?: number;
  /** 锁定页面为只读模式 */
  readonly locked?: boolean;
  /** 单页页宽覆盖（未传则继承全局/本地默认） */
  readonly pageWidthOverride?: 'standard' | 'wide' | 'full';
  /** 单页标题样式覆盖（未传则继承全局默认） */
  readonly titleStyleOverride?: 'standard' | 'small' | 'hidden';
  /** 外部请求打开页内查找/替换栏 */
  readonly findReplaceRequest?: { mode: 'find' | 'replace'; token: number } | null;
  /** 可选将页内查找替换浮层 Portal 到宿主容器（供 Markdown 预览模式钉在视口右上角） */
  readonly findBarContainerRef?: React.RefObject<HTMLElement | null>;
  /** 外部请求执行全文格式化操作 */
  readonly formatActionRequest?: {
    type: 'first-line-indent' | 'capitalize-first-letter';
    token: number;
  } | null;
  /** 全文格式化操作完成后的结果回调（返回实际处理的段落数量） */
  readonly onFormatActionResult?: (result: {
    type: 'first-line-indent' | 'capitalize-first-letter';
    count: number;
  }) => void;
  /** 外部请求插入本地视频或文件 */
  readonly insertMediaRequest?: { kind: 'video' | 'file'; token: number } | null;
  /** 是否作为内嵌文档渲染（隐藏底部大留白等） */
  readonly embedded?: boolean;
  /** 渲染嵌入在正文中的任意类型文档（文档/Markdown/数据库/画板/导图） */
  readonly renderEmbeddedDocument?: (params: EmbeddedDocumentRenderParams) => React.ReactNode;
  /** 点击文档内「创建副本」按钮时的回调 */
  readonly onDuplicateDocument?: () => void;
  /** 文档能力约束策略（默认 RICH_DOC_CAPABILITIES；Markdown 预览态传入 MARKDOWN_CAPABILITIES） */
  readonly capabilities?: DocumentCapabilities;
  /** Markdown 模式下透传块触发切回源码模式的回调 */
  readonly onSwitchToSource?: () => void;
  /** 无页头/无独立滚动容器模式（供 MarkdownEditor 复用同一套富文档编辑内核时嵌入使用） */
  readonly headless?: boolean;
  /** 可选直接传入初始 ProseMirror JSON 文档（跳过 .doc.json 解析） */
  readonly initialDocJson?: JSONContent;
  /** 可选直接监听 ProseMirror JSON 变更（用于 Markdown 无损序列化管线） */
  readonly onDocJsonChange?: (doc: JSONContent) => void;
  /** 暴露底层 TipTap Editor 实例供宿主会话协调光标、选区与同步 */
  readonly onEditorReady?: (editor: Editor | null) => void;
  /** 可选覆盖 Mod+Z 撤销（供 Markdown 双模式统一历史栈接管） */
  readonly onUndoOverride?: () => boolean;
  /** 可选覆盖 Mod+Shift+Z / Mod+Y 重做（供 Markdown 双模式统一历史栈接管） */
  readonly onRedoOverride?: () => boolean;
  /** 外部请求执行撤销或重做（供宿主顶部工具栏按钮调用） */
  readonly historyActionRequest?: { type: 'undo' | 'redo'; token: number } | null;
  /** 撤销/重做可用状态变更回调 */
  readonly onHistoryStateChange?: (state: { canUndo: boolean; canRedo: boolean }) => void;
  /** 暴露挂起防抖序列化的 flush / cancel 控制句柄（供双模式切换消除竞态） */
  readonly pendingSerializeControlRef?: React.MutableRefObject<{
    flush: () => void;
    cancel: () => void;
  } | null>;
}

interface SlashCommandItem {
  readonly id: string;
  readonly group: 'basic' | 'common' | 'collab';
  readonly title: string;
  readonly description?: string;
  readonly keywords: string[];
  readonly icon: React.ComponentType<{ className?: string; strokeWidth?: number }>;
  readonly run: () => void;
}

function FormulaFxIcon({
  className,
  strokeWidth = 2,
}: {
  className?: string;
  strokeWidth?: number;
}) {
  return (
    <svg
      viewBox="0 0 24 24"
      fill="none"
      stroke="currentColor"
      strokeWidth={strokeWidth}
      strokeLinecap="round"
      strokeLinejoin="round"
      aria-hidden="true"
      className={className}
    >
      {/* 斜体 f */}
      <path d="M14.2 3.8c-1.05-1.2-2.95-1.05-3.85.5-.55.95-.95 2.7-1.35 5.2L7 19c-.4 1.8-1.7 2.8-3.3 2.35-.4-.12-.7-.3-.95-.55" />
      <path d="M4.6 10.2h8.1" />
      {/* 下标斜体 x */}
      <path d="M12.6 13.9l6.3 7" />
      <path d="M19 13.9l-6.4 7" />
    </svg>
  );
}

function ToggleListIcon({
  className,
  strokeWidth = 2,
}: {
  className?: string;
  strokeWidth?: number;
}) {
  return (
    <svg
      viewBox="0 0 24 24"
      fill="none"
      stroke="currentColor"
      strokeWidth={strokeWidth}
      strokeLinecap="round"
      strokeLinejoin="round"
      aria-hidden="true"
      className={className}
    >
      <path d="M4.5 5.2L9.2 8L4.5 10.8Z" fill="currentColor" stroke="none" />
      <line x1="12" y1="8" x2="20" y2="8" />
      <path d="M4.5 13.2L9.2 16L4.5 18.8Z" fill="currentColor" stroke="none" />
      <line x1="12" y1="16" x2="20" y2="16" />
    </svg>
  );
}

interface TriggerPopupState {
  readonly kind: 'slash' | 'wikilink';
  readonly from: number;
  readonly to: number;
  readonly query: string;
  readonly top: number;
  readonly left: number;
  readonly placement: 'bottom' | 'top';
  readonly maxHeight: number;
}

const LIST_BLOCK_TYPES = new Set(['orderedList', 'bulletList', 'taskList']);

interface HoveredBlockState {
  readonly index: number;
  /** 悬停在有序/无序/待办列表的某一项时，记录该顶层列表内的直接子项索引（0-based） */
  readonly listItemIndex?: number;
  readonly pos: number;
  readonly top: number;
  readonly left: number;
}

/** 将旧文档中合并在一起的顶层多条待办列表规范化为逐条独立的待办块 */
function normalizeStandaloneTaskListsDoc(doc: JSONContent): JSONContent {
  if (!doc || doc.type !== 'doc' || !Array.isArray(doc.content)) return doc;
  let changed = false;
  const nextContent: JSONContent[] = [];
  for (const node of doc.content) {
    if (
      node &&
      node.type === 'taskList' &&
      Array.isArray(node.content) &&
      node.content.length > 1
    ) {
      changed = true;
      node.content.forEach((item, idx) => {
        const baseAttrs = node.attrs ? { ...node.attrs } : undefined;
        if (baseAttrs && idx > 0) {
          delete baseAttrs.blockId;
        }
        nextContent.push({
          type: 'taskList',
          ...(baseAttrs ? { attrs: baseAttrs } : {}),
          content: [item],
        });
      });
    } else {
      nextContent.push(node);
    }
  }
  return changed ? { ...doc, content: nextContent } : doc;
}

/**
 * 从一组 ProseMirror 事务的 StepMap 中提取新文档坐标系下的变更区间，
 * 供 appendTransaction 插件增量扫描受影响块，避免普通打字时 O(N) 全树遍历。
 */
function collectTransactionChangedRanges(
  transactions: readonly Transaction[],
  docSize: number
): Array<{ from: number; to: number }> {
  const ranges: Array<{ from: number; to: number }> = [];
  for (let t = 0; t < transactions.length; t += 1) {
    const tr = transactions[t]!;
    if (!tr.docChanged) continue;
    const maps = tr.mapping.maps;
    for (let m = 0; m < maps.length; m += 1) {
      maps[m]!.forEach((_oldStart, _oldEnd, newStart, newEnd) => {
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
    }
  }
  return ranges;
}

/**
 * 判断一组事务是否全为纯文本块内的行内编辑（不跨块边界、不插入块级节点），
 * 用于让结构守卫插件在普通打字时 O(1) 跳过。
 */
function areTransactionsPureInlineEdits(
  transactions: readonly Transaction[],
  oldDoc: PMNode
): boolean {
  let docForStep = oldDoc;
  for (let t = 0; t < transactions.length; t += 1) {
    const tr = transactions[t]!;
    if (!tr.docChanged) continue;
    const docs = tr.docs;
    for (let s = 0; s < tr.steps.length; s += 1) {
      const step = tr.steps[s] as {
        from?: number;
        to?: number;
        slice?: { openStart: number; openEnd: number; content: Fragment };
        gapFrom?: number;
      };
      // ReplaceAroundStep 或无 slice 的结构性 Step
      if (!step.slice || typeof step.gapFrom === 'number') return false;
      if (step.slice.openStart !== 0 || step.slice.openEnd !== 0) return false;
      let hasBlockInSlice = false;
      step.slice.content.forEach((n) => {
        if (n.isBlock) hasBlockInSlice = true;
      });
      if (hasBlockInSlice) return false;
      const baseDoc = docs[s] ?? docForStep;
      const from = typeof step.from === 'number' ? step.from : -1;
      const to = typeof step.to === 'number' ? step.to : -1;
      if (from < 0 || to < 0 || to > baseDoc.content.size) return false;
      const $from = baseDoc.resolve(from);
      const $to = baseDoc.resolve(to);
      if (!$from.sameParent($to) || !$from.parent.isTextblock) return false;
    }
    docForStep = tr.doc;
  }
  return true;
}

/**
 * 独立块待办列表：自动将顶层包含多个 taskItem 的 taskList 拆分为各自独立的顶层待办块，
 * 使每条待办都拥有独立的悬停高亮、拖拽句柄与块操作菜单，不会被合并成一大块。
 */
const StandaloneTaskList = TaskList.extend({
  addProseMirrorPlugins() {
    const parentPlugins = this.parent?.() ?? [];
    const splitKey = new PluginKey('sedgeStandaloneTaskList');
    return [
      ...parentPlugins,
      new Plugin({
        key: splitKey,
        appendTransaction(transactions, oldState, newState) {
          if (!transactions.some((tr) => tr.docChanged)) return null;
          if (areTransactionsPureInlineEdits(transactions, oldState.doc)) return null;

          const docSize = newState.doc.content.size;
          const changedRanges = collectTransactionChangedRanges(transactions, docSize);
          if (changedRanges.length === 0) return null;

          const isInternal = transactions.every(
            (tr) => Boolean(tr.getMeta('preventUpdate') || tr.getMeta('sedgeInternal'))
          );
          const visitedTopPos = new Set<number>();
          const splitTargets: Array<{ pos: number; node: PMNode }> = [];

          for (const range of changedRanges) {
            const scanFrom = Math.max(0, range.from);
            const scanTo = Math.min(docSize, Math.max(range.to, scanFrom));
            newState.doc.nodesBetween(scanFrom, scanTo, (child, pos, parent) => {
              if (parent !== newState.doc) return false;
              if (visitedTopPos.has(pos)) return false;
              visitedTopPos.add(pos);
              if (child.type.name === 'taskList' && child.childCount > 1) {
                let itemOffset = pos + 1;
                for (let j = 0; j < child.childCount; j += 1) {
                  if (j > 0) {
                    splitTargets.push({ pos: itemOffset, node: child });
                  }
                  itemOffset += child.child(j).nodeSize;
                }
              }
              return false;
            });
          }

          if (splitTargets.length === 0) return null;
          splitTargets.sort((a, b) => a.pos - b.pos);
          const tr = newState.tr;
          for (let k = splitTargets.length - 1; k >= 0; k -= 1) {
            const target = splitTargets[k]!;
            tr.split(target.pos, 1, [
              {
                type: target.node.type,
                attrs: { ...target.node.attrs, blockId: null },
              },
            ]);
          }
          if (isInternal) {
            tr.setMeta('addToHistory', false)
              .setMeta('preventUpdate', true)
              .setMeta('sedgeInternal', true);
          }
          return tr;
        },
      }),
    ];
  },
});

const TABLE_UNWRAP_CONTAINERS = new Set([
  'bulletList',
  'orderedList',
  'taskList',
  'blockquote',
]);

function stripNestedTablesFromNode(node: PMNode, extracted: PMNode[]): PMNode | null {
  if (node.type.name === 'table') {
    extracted.push(node);
    return null;
  }
  if (node.isLeaf || node.isText || node.isAtom) {
    return node;
  }
  const kept: PMNode[] = [];
  let changed = false;
  for (let i = 0; i < node.childCount; i += 1) {
    const child = node.child(i);
    const nextChild = stripNestedTablesFromNode(child, extracted);
    if (nextChild !== child) changed = true;
    if (nextChild) kept.push(nextChild);
  }
  if (!changed) return node;
  if (kept.length === 0) return null;
  const frag = Fragment.from(kept);
  if (node.type.validContent(frag)) {
    return node.copy(frag);
  }
  return node.type.createAndFill(node.attrs, frag) ?? null;
}

/**
 * 独立表格块：防止表格嵌套进无序/有序/待办列表或引用块中导致无法单独选中或拖拽。
 * 无论通过斜杠命令、右键菜单还是粘贴产生嵌套表格，都会自动提升为独立顶层块。
 */
const StandaloneTable = Table.extend({
  addProseMirrorPlugins() {
    const parentPlugins = this.parent?.() ?? [];
    const unwrapKey = new PluginKey('sedgeStandaloneTable');
    return [
      ...parentPlugins,
      new Plugin({
        key: unwrapKey,
        appendTransaction(transactions, oldState, newState) {
          if (!transactions.some((tr) => tr.docChanged)) return null;
          if (areTransactionsPureInlineEdits(transactions, oldState.doc)) return null;

          const docSize = newState.doc.content.size;
          const changedRanges = collectTransactionChangedRanges(transactions, docSize);
          if (changedRanges.length === 0) return null;

          const isInternal = transactions.every(
            (tr) => Boolean(tr.getMeta('preventUpdate') || tr.getMeta('sedgeInternal'))
          );

          const visitedTopPos = new Set<number>();
          const topRanges: Array<{ start: number; end: number; node: PMNode }> = [];

          for (const range of changedRanges) {
            const scanFrom = Math.max(0, range.from);
            const scanTo = Math.min(docSize, Math.max(range.to, scanFrom));
            newState.doc.nodesBetween(scanFrom, scanTo, (child, pos, parent) => {
              if (parent !== newState.doc) return false;
              if (visitedTopPos.has(pos)) return false;
              visitedTopPos.add(pos);
              if (TABLE_UNWRAP_CONTAINERS.has(child.type.name)) {
                let hasTable = false;
                child.descendants((desc) => {
                  if (desc.type.name === 'table') {
                    hasTable = true;
                    return false;
                  }
                  return undefined;
                });
                if (hasTable) {
                  topRanges.push({ start: pos, end: pos + child.nodeSize, node: child });
                }
              }
              return false;
            });
          }

          if (topRanges.length === 0) return null;
          topRanges.sort((a, b) => a.start - b.start);

          const tr = newState.tr;
          const selFrom = newState.selection.from;
          let nextTableFocusPos: number | null = null;

          for (let idx = topRanges.length - 1; idx >= 0; idx -= 1) {
            const { start, end, node } = topRanges[idx]!;
            const extracted: PMNode[] = [];
            const cleaned = stripNestedTablesFromNode(node, extracted);
            if (extracted.length === 0) continue;
            const replacement: PMNode[] = cleaned ? [cleaned, ...extracted] : [...extracted];
            const cursorWasInside = selFrom >= start && selFrom <= end;
            tr.replaceWith(start, end, replacement);
            if (cursorWasInside && nextTableFocusPos === null) {
              const firstTableOffset = start + (cleaned ? cleaned.nodeSize : 0);
              nextTableFocusPos = firstTableOffset + 1;
            }
          }

          if (!tr.docChanged) return null;
          if (nextTableFocusPos !== null) {
            const safePos = Math.min(Math.max(1, nextTableFocusPos), tr.doc.content.size);
            tr.setSelection(TextSelection.near(tr.doc.resolve(safePos)));
          }
          if (isInternal) {
            tr.setMeta('addToHistory', false)
              .setMeta('preventUpdate', true)
              .setMeta('sedgeInternal', true);
          }
          return tr;
        },
      }),
    ];
  },
});

/**
 * 在当前光标位置安全插入独立表格块：
 * 若光标位于列表、引用、高亮块、折叠块或已有表格内部，则自动跳出容器在下方插入独立表格，
 * 若当前恰好位于空列表项末尾，会顺手清理空列表项避免残留空圆点。
 */
function insertStandaloneTable(editor: Editor, rows = 3, cols = 3): void {
  const { state } = editor;
  const { $from } = state.selection;

  // 已在顶层段落中，直接插入
  if ($from.depth <= 1) {
    editor.chain().focus().insertTable({ rows, cols, withHeaderRow: false }).run();
    return;
  }

  // 若在分栏（columnList > column）内的直接段落，也保持在当前分栏内直接插入
  if (
    $from.node(1).type.name === 'columnList' &&
    $from.depth === 3 &&
    $from.node(2).type.name === 'column' &&
    $from.parent.type.name === 'paragraph'
  ) {
    editor.chain().focus().insertTable({ rows, cols, withHeaderRow: false }).run();
    return;
  }

  const topNode = $from.node(1);
  const topStart = $from.before(1);
  const topEnd = $from.after(1);

  // 容器本身完全为空（例如新建空列表项后立即输入 /表格）：直接替换为表格
  if (topNode.textContent.trim().length === 0) {
    editor
      .chain()
      .focus()
      .deleteRange({ from: topStart, to: topEnd })
      .insertContentAt(topStart, { type: 'paragraph' })
      .setTextSelection(topStart + 1)
      .insertTable({ rows, cols, withHeaderRow: false })
      .run();
    return;
  }

  // 光标在列表的最后一个空列表项中（如回车新起空圆点后输入 /表格）：删除该空列表项并在列表下方插入表格
  const isListContainer =
    topNode.type.name === 'bulletList' ||
    topNode.type.name === 'orderedList' ||
    topNode.type.name === 'taskList';
  if (
    isListContainer &&
    $from.depth >= 2 &&
    topNode.childCount > 1 &&
    $from.index(1) === topNode.childCount - 1 &&
    $from.node(2).textContent.trim().length === 0
  ) {
    const itemStart = $from.before(2);
    const itemEnd = $from.after(2);
    const itemSize = itemEnd - itemStart;
    const nextInsertPos = topEnd - itemSize;
    editor
      .chain()
      .focus()
      .deleteRange({ from: itemStart, to: itemEnd })
      .insertContentAt(nextInsertPos, { type: 'paragraph' })
      .setTextSelection(nextInsertPos + 1)
      .insertTable({ rows, cols, withHeaderRow: false })
      .run();
    return;
  }

  // 其他情况（如在有文字的列表项、引用块、高亮块或已有表格中）：在当前顶层块之后独立插入表格
  editor
    .chain()
    .focus()
    .insertContentAt(topEnd, { type: 'paragraph' })
    .setTextSelection(topEnd + 1)
    .insertTable({ rows, cols, withHeaderRow: false })
    .run();
}

interface BubbleToolbarPos {
  readonly top: number;
  readonly left: number;
}

interface RichContextMenuState {
  readonly x: number;
  readonly y: number;
  readonly hasSelection: boolean;
  readonly canPaste: boolean;
  readonly blockIndex: number;
  readonly blockCount: number;
  readonly isInTable: boolean;
}

type RichSubmenuKey = 'insert' | 'convert' | 'align' | 'table' | null;

type DocPageWidthOverride = 'inherit' | 'standard' | 'wide' | 'full';

/** 轻量块级对齐扩展（支持段落与标题左/中/右对齐，无需额外依赖） */
interface FindHighlightMeta {
  readonly matches: ReadonlyArray<{ readonly from: number; readonly to: number }>;
  readonly activeIndex: number;
}

const findHighlightPluginKey = new PluginKey<DecorationSet>('sedgeFindHighlight');

const FIND_DECORATION_RADIUS = 150;

const FindHighlightExtension = Extension.create({
  name: 'sedgeFindHighlight',
  addProseMirrorPlugins() {
    return [
      new Plugin<DecorationSet>({
        key: findHighlightPluginKey,
        state: {
          init: () => DecorationSet.empty,
          apply(tr, old) {
            const meta = tr.getMeta(findHighlightPluginKey) as FindHighlightMeta | undefined;
            if (!meta) {
              return tr.docChanged ? old.map(tr.mapping, tr.doc) : old;
            }
            if (meta.matches.length === 0) {
              return DecorationSet.empty;
            }
            const docSize = tr.doc.content.size;
            const total = meta.matches.length;
            const safeActive = Math.max(0, Math.min(meta.activeIndex, total - 1));
            const startIdx = Math.max(0, safeActive - FIND_DECORATION_RADIUS);
            const endIdx = Math.min(total - 1, safeActive + FIND_DECORATION_RADIUS);
            const decorations: Decoration[] = [];
            for (let i = startIdx; i <= endIdx; i += 1) {
              const m = meta.matches[i]!;
              if (m.from < 0 || m.to > docSize || m.from >= m.to) continue;
              decorations.push(
                Decoration.inline(m.from, m.to, {
                  class:
                    i === safeActive
                      ? 'sedge-find-match sedge-find-match-active'
                      : 'sedge-find-match',
                })
              );
            }
            return DecorationSet.create(tr.doc, decorations);
          },
        },
        props: {
          decorations(state) {
            return findHighlightPluginKey.getState(state) ?? DecorationSet.empty;
          },
        },
      }),
    ];
  },
});

const FocusParagraphExtension = Extension.create({
  name: 'focusParagraph',
  addProseMirrorPlugins() {
    return [
      new Plugin({
        key: new PluginKey('focusParagraph'),
        props: {
          decorations(state) {
            if (document.documentElement.dataset.focusParagraphMode !== 'true') {
              return DecorationSet.empty;
            }
            const { $head } = state.selection;
            if ($head.depth < 1) return DecorationSet.empty;
            const blockPos = $head.before(1);
            const blockNode = state.doc.nodeAt(blockPos);
            if (!blockNode) return DecorationSet.empty;
            return DecorationSet.create(state.doc, [
              Decoration.node(blockPos, blockPos + blockNode.nodeSize, {
                class: 'sedge-focused-block',
              }),
            ]);
          },
        },
      }),
    ];
  },
});

const BlockTextAlign = Extension.create({
  name: 'blockTextAlign',
  priority: 120,
  addGlobalAttributes() {
    return [
      {
        types: ['paragraph'],
        attributes: {
          firstLineIndent: {
            default: false,
            parseHTML: (element: HTMLElement) => {
              const raw = element.style.textIndent || '';
              const val = Number.parseFloat(raw);
              return Number.isFinite(val) && val > 0;
            },
            renderHTML: (attributes: Record<string, unknown>) => {
              if (!attributes.firstLineIndent) return {};
              return { style: 'text-indent: 2em' };
            },
          },
        },
      },
      {
        types: ['paragraph', 'heading'],
        attributes: {
          textAlign: {
            default: null,
            parseHTML: (element: HTMLElement) => element.style.textAlign || null,
            renderHTML: (attributes: Record<string, unknown>) => {
              const align = attributes.textAlign;
              if (!align || align === 'left') return {};
              return { style: `text-align: ${String(align)}` };
            },
          },
          indent: {
            default: 0,
            parseHTML: (element: HTMLElement) => {
              const raw = element.style.paddingLeft || element.style.marginLeft || '';
              const px = Number.parseFloat(raw);
              if (Number.isFinite(px) && px > 0) {
                return Math.min(8, Math.round(px / 24));
              }
              return 0;
            },
            renderHTML: (attributes: Record<string, unknown>) => {
              const level = Number(attributes.indent ?? 0);
              if (!Number.isFinite(level) || level <= 0) return {};
              return { style: `padding-left: ${Math.min(8, Math.round(level)) * 24}px` };
            },
          },
        },
      },
      {
        types: ['tableCell', 'tableHeader'],
        attributes: {
          wrapText: {
            default: true,
            parseHTML: (element: HTMLElement) => element.style.whiteSpace !== 'nowrap',
            renderHTML: (attributes: Record<string, unknown>) => {
              if (attributes.wrapText === false) {
                return { style: 'white-space: nowrap' };
              }
              return {};
            },
          },
        },
      },
    ];
  },
  addKeyboardShortcuts() {
    const outdentCurrentBlock = (requireLineStart: boolean) => {
      const { selection } = this.editor.state;
      if (!selection.empty) return false;
      const { $from } = selection;
      if (requireLineStart && $from.parentOffset !== 0) return false;
      const nodeTypeName = $from.parent.type.name;
      if (nodeTypeName !== 'paragraph' && nodeTypeName !== 'heading') return false;
      const currentIndent = Number($from.parent.attrs.indent ?? 0) || 0;
      if (currentIndent <= 0) return false;
      return this.editor.commands.updateAttributes(nodeTypeName, {
        indent: Math.max(0, currentIndent - 1),
      });
    };

    return {
      Backspace: () => outdentCurrentBlock(true),
      Tab: () => {
        if (
          this.editor.isActive('listItem') ||
          this.editor.isActive('taskItem') ||
          this.editor.isActive('table') ||
          this.editor.isActive('codeBlock')
        ) {
          return false;
        }
        const { selection } = this.editor.state;
        const { $from } = selection;
        const nodeTypeName = $from.parent.type.name;
        if (nodeTypeName === 'paragraph' || nodeTypeName === 'heading') {
          const currentIndent = Number($from.parent.attrs.indent ?? 0) || 0;
          if (currentIndent < 8) {
            return this.editor.commands.updateAttributes(nodeTypeName, {
              indent: currentIndent + 1,
            });
          }
          return true;
        }
        return true;
      },
      'Shift-Tab': () => {
        if (this.editor.isActive('listItem') || this.editor.isActive('taskItem') || this.editor.isActive('table')) {
          return false;
        }
        return outdentCurrentBlock(false);
      },
    };
  },
});

import {
  TextColorPickerPanel,
  DOC_COVER_PRESETS,
} from './color-picker-panel';
import {
  normalizePastedHtml,
  normalizePastedText,
  splitTextWithLatexDelimiters,
} from './paste-normalize';
import { parseMarkdownTaskLine, parseTsvToHtmlTable } from './paste-rules';
export { normalizePastedHtml, normalizePastedText };
export function RichDocumentEditor({
  relativePath,
  documentTitle,
  onRenameTitle,
  rawContent,
  contentRevision = 0,
  colorScheme,
  linkSuggestions,
  scrollToBlockId,
  onChange,
  onOpenLink,
  onUploadAsset,
  resolveAssetUrl,
  checkAssetExists,
  onRevealAsset,
  onOpenAsset,
  onDeleteAsset,
  onOpenAssetPicker,
  onRequestConvertToMarkdown,
  onOutlineAnchorChange,
  createdAtMs,
  updatedAtMs,
  locked = false,
  pageWidthOverride,
  titleStyleOverride,
  findReplaceRequest,
  findBarContainerRef,
  formatActionRequest,
  onFormatActionResult,
  insertMediaRequest,
  embedded = false,
  renderEmbeddedDocument,
  onDuplicateDocument,
  capabilities = RICH_DOC_CAPABILITIES,
  onSwitchToSource,
  headless = false,
  initialDocJson,
  onDocJsonChange,
  onEditorReady,
  onUndoOverride,
  onRedoOverride,
  historyActionRequest,
  onHistoryStateChange,
  pendingSerializeControlRef,
}: RichDocumentEditorProps) {
  const { t } = useTranslation('document');
  const getContentKindLabel = (kind: ContentKind): string =>
    t(`contentKind.${kind}`, {
      defaultValue: CONTENT_KIND_META[kind]?.shortLabel ?? t('contentKind.document'),
    });
  const onDuplicateDocumentRef = useRef(onDuplicateDocument);
  onDuplicateDocumentRef.current = onDuplicateDocument;
  const onSwitchToSourceRef = useRef(onSwitchToSource);
  onSwitchToSourceRef.current = onSwitchToSource;
  const onDocJsonChangeRef = useRef(onDocJsonChange);
  onDocJsonChangeRef.current = onDocJsonChange;
  const onEditorReadyRef = useRef(onEditorReady);
  onEditorReadyRef.current = onEditorReady;
  const onUndoOverrideRef = useRef(onUndoOverride);
  onUndoOverrideRef.current = onUndoOverride;
  const onRedoOverrideRef = useRef(onRedoOverride);
  onRedoOverrideRef.current = onRedoOverride;
  const onHistoryStateChangeRef = useRef(onHistoryStateChange);
  onHistoryStateChangeRef.current = onHistoryStateChange;
  const lastHistoryActionTokenRef = useRef<number>(0);
  const lastHistoryStateRef = useRef<{ canUndo: boolean; canRedo: boolean }>({
    canUndo: false,
    canRedo: false,
  });
  const title = useMemo(
    () => documentTitle ?? stripContentExtension(relativePath.split('/').pop() ?? relativePath),
    [documentTitle, relativePath]
  );
  const [autoUntitledTick, setAutoUntitledTick] = useState(0);
  useEffect(() => {
    const onAutoUntitledChange = () => setAutoUntitledTick((v) => v + 1);
    window.addEventListener(AUTO_UNTITLED_CHANGED_EVENT, onAutoUntitledChange);
    return () => window.removeEventListener(AUTO_UNTITLED_CHANGED_EVENT, onAutoUntitledChange);
  }, []);

  const [titleDraft, setTitleDraft] = useState(() =>
    isAutoUntitledPath(relativePath) ? '' : formatAutoUntitledDisplayName(title, relativePath)
  );
  const lastCommittedTitleRef = useRef<string | null>(null);
  const pendingBodyFocusRef = useRef(false);
  useEffect(() => {
    lastCommittedTitleRef.current = null;
    setTitleDraft(
      isAutoUntitledPath(relativePath) ? '' : formatAutoUntitledDisplayName(title, relativePath)
    );
  }, [relativePath, title, autoUntitledTick]);

  const commitTitleRename = () => {
    const trimmed = titleDraft.trim();
    if (!trimmed) return;
    if (lastCommittedTitleRef.current === trimmed) return;
    if (trimmed !== title || isAutoUntitledPath(relativePath)) {
      lastCommittedTitleRef.current = trimmed;
      onRenameTitle?.(trimmed);
    }
  };

  const parsedInitial = useMemo(
    () => parseAndMigrateRichDocument(rawContent, title),
    // 仅在文档路径变更或外部磁盘强制重载版本递增时重新解析初始文档
    // eslint-disable-next-line react-hooks/exhaustive-deps
    [relativePath, contentRevision]
  );

  const [triggerPopup, setTriggerPopup] = useState<TriggerPopupState | null>(null);
  const [slashColumnPicker, setSlashColumnPicker] = useState<{ top: number; left: number } | null>(null);
  const [slashButtonMenu, setSlashButtonMenu] = useState<{ top: number; left: number } | null>(null);
  const [buttonDialog, setButtonDialog] = useState<{
    range: { from: number; to: number } | null;
    buttonType: ActionButtonKind;
    label: string;
    color: ActionButtonColorId;
    url: string;
    urlError: string | null;
    top: number;
    left: number;
    placement: 'top' | 'bottom';
  } | null>(null);
  const [buttonTypeMenuOpen, setButtonTypeMenuOpen] = useState(false);
  const buttonDialogRef = useRef<HTMLDivElement | null>(null);
  const buttonLabelInputRef = useRef<HTMLInputElement | null>(null);
  const buttonUrlInputRef = useRef<HTMLInputElement | null>(null);
  const openButtonDialog = (
    buttonType: ActionButtonKind,
    range: { from: number; to: number } | null
  ) => {
    const top = triggerPopup?.top ?? 80;
    const left = triggerPopup?.left ?? 24;
    const placement = triggerPopup?.placement ?? 'bottom';
    setSlashButtonMenu(null);
    setSlashColumnPicker(null);
    setTriggerPopup(null);
    setButtonTypeMenuOpen(false);
    setButtonDialog({
      range,
      buttonType,
      label: buttonType === 'duplicate' ? t('actionButton.createCopy') : t('actionButton.openLink'),
      color: 'blue-soft',
      url: '',
      urlError: null,
      top,
      left,
      placement,
    });
    requestAnimationFrame(() => buttonLabelInputRef.current?.focus());
  };
  useEffect(() => {
    if (!buttonDialog) {
      setButtonTypeMenuOpen(false);
      return;
    }
    const onDown = (e: MouseEvent) => {
      if (buttonDialogRef.current && !buttonDialogRef.current.contains(e.target as globalThis.Node)) {
        setButtonDialog(null);
      }
    };
    const onKey = (e: KeyboardEvent) => {
      if (e.key === 'Escape') setButtonDialog(null);
    };
    const timer = window.setTimeout(() => {
      window.addEventListener('mousedown', onDown);
    }, 0);
    window.addEventListener('keydown', onKey);
    return () => {
      window.clearTimeout(timer);
      window.removeEventListener('mousedown', onDown);
      window.removeEventListener('keydown', onKey);
    };
  }, [buttonDialog]);
  const [ctxColumnPickerOpen, setCtxColumnPickerOpen] = useState(false);
  const [bubblePos, setBubblePos] = useState<BubbleToolbarPos | null>(null);
  const [bubbleBlockTypeOpen, setBubbleBlockTypeOpen] = useState(false);
  const [bubbleColorOpen, setBubbleColorOpen] = useState(false);
  const [bubbleAlignOpen, setBubbleAlignOpen] = useState(false);
  const bubbleToolbarRef = useRef<HTMLDivElement | null>(null);
  const bubbleColorOpenRef = useRef(false);
  useEffect(() => {
    bubbleColorOpenRef.current = bubbleColorOpen;
  }, [bubbleColorOpen]);
  const [formatPainterStyle, setFormatPainterStyle] = useState<{
    bold: boolean;
    italic: boolean;
    underline: boolean;
    strike: boolean;
    code: boolean;
    color: string | null;
    highlight: string | null;
    textAlign: 'left' | 'center' | 'right' | 'justify' | null;
  } | null>(null);
  const formatPainterRef = useRef<typeof formatPainterStyle>(null);
  formatPainterRef.current = formatPainterStyle;
  const [linkPopoverOpen, setLinkPopoverOpen] = useState(false);
  const [linkDraft, setLinkDraft] = useState('');
  const [linkError, setLinkError] = useState<string | null>(null);
  const linkPopoverOpenRef = useRef(false);
  useEffect(() => {
    linkPopoverOpenRef.current = linkPopoverOpen;
  }, [linkPopoverOpen]);
  const [slashLinkDialog, setSlashLinkDialog] = useState<{
    from: number;
    top: number;
    left: number;
    placement: 'top' | 'bottom';
  } | null>(null);
  const slashLinkRef = useRef<HTMLDivElement | null>(null);
  useEffect(() => {
    if (!slashLinkDialog) return;
    const onOutside = (e: MouseEvent) => {
      if (slashLinkRef.current?.contains(e.target as globalThis.Node)) return;
      setSlashLinkDialog(null);
    };
    window.addEventListener('mousedown', onOutside);
    return () => window.removeEventListener('mousedown', onOutside);
  }, [slashLinkDialog]);
  const [selectedIndex, setSelectedIndex] = useState(0);
  const slashNavByKeyboardRef = useRef(false);
  useEffect(() => {
    if (!slashNavByKeyboardRef.current) return;
    slashNavByKeyboardRef.current = false;
    const activeEl = containerRef.current?.querySelector(
      '[data-trigger-popup="true"] [data-slash-active="true"]'
    ) as HTMLElement | null;
    activeEl?.scrollIntoView({ block: 'nearest' });
  }, [selectedIndex]);
  const [embedPickerOpen, setEmbedPickerOpen] = useState(false);
  const [embedPickerQuery, setEmbedPickerQuery] = useState('');
  const [embedPickerPos, setEmbedPickerPos] = useState<{
    top: number;
    left: number;
    placement: 'top' | 'bottom';
  } | null>(null);
  const [hoveredBlock, setHoveredBlock] = useState<HoveredBlockState | null>(null);
  const [blockMenuOpen, setBlockMenuOpen] = useState(false);
  const [blockHandleHovered, setBlockHandleHovered] = useState(false);
  const [activeBlockHighlightRect, setActiveBlockHighlightRect] = useState<{
    top: number;
    left: number;
    width: number;
    height: number;
  } | null>(null);
  const [blockSubmenu, setBlockSubmenu] = useState<'align' | 'color' | 'insertBelow' | null>(null);
  const [draggingBlockIdx, setDraggingBlockIdx] = useState<number | null>(null);
  const draggingBlockIdxRef = useRef<number | null>(null);
  const dropIndicatorRef = useRef<{
    top: number;
    left: number;
    width: number;
    insertBeforeIdx: number;
  } | null>(null);
  const [dropIndicator, setDropIndicator] = useState<{
    top: number;
    left: number;
    width: number;
    insertBeforeIdx: number;
  } | null>(null);
  const [draggingSourceRect, setDraggingSourceRect] = useState<{
    top: number;
    left: number;
    width: number;
    height: number;
  } | null>(null);
  const [uploading, setUploading] = useState(false);
  const [uploadProgress, setUploadProgress] = useState<{ current: number; total: number; fileName: string } | null>(null);
  const [uploadError, setUploadError] = useState<string | null>(null);
  const [ctxMenu, setCtxMenu] = useState<RichContextMenuState | null>(null);
  const [activeSubmenu, setActiveSubmenu] = useState<RichSubmenuKey>(null);

  const [docIcon, setDocIcon] = useState<string>(() => parsedInitial.payload.icon ?? '');
  const [docCover, setDocCover] = useState<string>(() => parsedInitial.payload.cover ?? '');
  const [docProperties, setDocProperties] = useState<RichDocumentProperty[]>(() =>
    parsedInitial.payload.properties ? [...parsedInitial.payload.properties] : []
  );
  const [propCtxMenu, setPropCtxMenu] = useState<{ x: number; y: number; index: number } | null>(null);
  const [docCreatedAt, setDocCreatedAt] = useState<string | undefined>(() => parsedInitial.payload.createdAt);
  const [docUpdatedAt, setDocUpdatedAt] = useState<string | undefined>(() => parsedInitial.payload.updatedAt);
  const [resolvedCoverUrl, setResolvedCoverUrl] = useState<string | null>(null);
  const [iconPickerOpen, setIconPickerOpen] = useState(false);
  const [coverPickerOpen, setCoverPickerOpen] = useState(false);
  const [moreMenuOpen, setMoreMenuOpen] = useState(false);
  const [emojiStyle, setEmojiStyle] = useState<'fluent' | 'system'>(() =>
    document.documentElement.dataset.emojiStyle === 'system' ? 'system' : 'fluent'
  );
  const [docTitleStyle, setDocTitleStyle] = useState<'standard' | 'small' | 'hidden'>(() => {
    const raw = document.documentElement.dataset.docTitleStyle;
    return raw === 'small' || raw === 'hidden' ? raw : 'standard';
  });
  const [showDocInfo, setShowDocInfo] = useState<boolean>(
    () => document.documentElement.dataset.showDocInfo === 'true'
  );
  const [docInfoShowCreated, setDocInfoShowCreated] = useState<boolean>(
    () => document.documentElement.dataset.docInfoShowCreated === 'true'
  );
  const [docInfoShowUpdated, setDocInfoShowUpdated] = useState<boolean>(
    () => document.documentElement.dataset.docInfoShowUpdated !== 'false'
  );
  const showDocInfoRef = useRef(showDocInfo);
  showDocInfoRef.current = showDocInfo;
  const docInfoShowUpdatedRef = useRef(docInfoShowUpdated);
  docInfoShowUpdatedRef.current = docInfoShowUpdated;
  const [docInfoMenuOpen, setDocInfoMenuOpen] = useState(false);
  const docInfoMenuRef = useRef<HTMLDivElement | null>(null);
  const [showDocProperties, setShowDocProperties] = useState<boolean>(
    () => document.documentElement.dataset.showDocProperties === 'true'
  );

  const persistDocInfoSettings = (patch: {
    showDocInfo?: boolean;
    docInfoShowCreated?: boolean;
    docInfoShowUpdated?: boolean;
  }) => {
    const root = document.documentElement;
    if (typeof patch.showDocInfo === 'boolean') {
      root.dataset.showDocInfo = patch.showDocInfo ? 'true' : 'false';
      setShowDocInfo(patch.showDocInfo);
    }
    if (typeof patch.docInfoShowCreated === 'boolean') {
      root.dataset.docInfoShowCreated = patch.docInfoShowCreated ? 'true' : 'false';
      setDocInfoShowCreated(patch.docInfoShowCreated);
    }
    if (typeof patch.docInfoShowUpdated === 'boolean') {
      root.dataset.docInfoShowUpdated = patch.docInfoShowUpdated ? 'true' : 'false';
      setDocInfoShowUpdated(patch.docInfoShowUpdated);
    }
    try {
      const raw = window.localStorage.getItem('sedge_ui_typography_v2');
      const parsed = raw ? (JSON.parse(raw) as Record<string, unknown>) : {};
      window.localStorage.setItem('sedge_ui_typography_v2', JSON.stringify({ ...parsed, ...patch }));
    } catch {
      // ignore storage errors
    }
    window.dispatchEvent(new CustomEvent('sedge:doc-appearance-changed', { detail: patch }));
  };
  const [docWidthOverride, setDocWidthOverride] = useState<DocPageWidthOverride>(() => {
    try {
      const saved = window.localStorage.getItem(`sedge_doc_width_v1:${relativePath}`);
      return saved === 'standard' || saved === 'wide' || saved === 'full' ? saved : 'inherit';
    } catch {
      return 'inherit';
    }
  });

  const containerRef = useRef<HTMLDivElement | null>(null);
  const scrollViewportRef = useRef<HTMLDivElement | null>(null);
  const titleRowRef = useRef<HTMLDivElement | null>(null);
  const lastReportedOutlineAnchorRef = useRef<number | null>(null);
  const titleInputRef = useRef<HTMLInputElement | null>(null);
  const headerPickerRef = useRef<HTMLDivElement | null>(null);
  const moreMenuRef = useRef<HTMLDivElement | null>(null);
  const blockMenuRef = useRef<HTMLDivElement | null>(null);
  const editorRef = useRef<ReturnType<typeof useEditor>>(null);
  const lastSerializedRef = useRef<string>(rawContent);
  const serializeTimerRef = useRef<number | null>(null);
  const pendingSerializeRef = useRef<boolean>(false);
  const flushSerializeRef = useRef<() => void>(() => {});
  useEffect(() => {
    if (!pendingSerializeControlRef) return;
    pendingSerializeControlRef.current = {
      flush: () => {
        if (serializeTimerRef.current !== null) {
          window.clearTimeout(serializeTimerRef.current);
          serializeTimerRef.current = null;
        }
        if (pendingSerializeRef.current) {
          flushSerializeRef.current();
        }
      },
      cancel: () => {
        if (serializeTimerRef.current !== null) {
          window.clearTimeout(serializeTimerRef.current);
          serializeTimerRef.current = null;
        }
        pendingSerializeRef.current = false;
      },
    };
    return () => {
      pendingSerializeControlRef.current = null;
    };
  }, [pendingSerializeControlRef]);
  const readOnlyRef = useRef<boolean>(parsedInitial.readOnly);
  readOnlyRef.current = parsedInitial.readOnly;
  const callbacksRef = useRef({
    relativePath,
    title,
    icon: docIcon,
    cover: docCover,
    createdAt: docCreatedAt,
    properties: docProperties,
    format: parsedInitial.payload.format,
    onChange,
    onOpenLink,
    onUploadAsset,
    resolveAssetUrl,
    checkAssetExists,
    onRevealAsset,
    onOpenAsset,
    onDeleteAsset,
    onOpenAssetPicker,
    renderEmbeddedDocument,
  });
  callbacksRef.current = {
    relativePath,
    title,
    icon: docIcon,
    cover: docCover,
    createdAt: docCreatedAt,
    properties: docProperties,
    format: parsedInitial.payload.format,
    onChange,
    onOpenLink,
    onUploadAsset,
    resolveAssetUrl,
    checkAssetExists,
    onRevealAsset,
    onOpenAsset,
    onDeleteAsset,
    onOpenAssetPicker,
    renderEmbeddedDocument,
  };

  // 上报标题行中心相对编辑区顶部的垂直位置，使展开/收起大纲图标始终重合在同一位置
  useEffect(() => {
    if (!onOutlineAnchorChange) return;
    const update = () => {
      const vp = scrollViewportRef.current;
      const row = titleRowRef.current;
      if (!vp || !row) return;
      const vpRect = vp.getBoundingClientRect();
      const rowRect = row.getBoundingClientRect();
      const nextTop = Math.max(24, Math.round(rowRect.top - vpRect.top + rowRect.height / 2));
      if (lastReportedOutlineAnchorRef.current !== nextTop) {
        lastReportedOutlineAnchorRef.current = nextTop;
        onOutlineAnchorChange(nextTop);
      }
    };
    update();
    const rafId = window.requestAnimationFrame(update);
    const vp = scrollViewportRef.current;
    vp?.addEventListener('scroll', update, { passive: true });
    const ro = new ResizeObserver(update);
    if (vp) ro.observe(vp);
    if (titleRowRef.current) ro.observe(titleRowRef.current);
    return () => {
      window.cancelAnimationFrame(rafId);
      vp?.removeEventListener('scroll', update);
      ro.disconnect();
    };
  }, [
    onOutlineAnchorChange,
    relativePath,
    docCover,
    docIcon,
    docTitleStyle,
    docWidthOverride,
    parsedInitial.readOnly,
  ]);

  const ideographicCommaSlashEnabledRef = useRef<boolean>(
    typeof document !== 'undefined'
      ? document.documentElement.dataset.ideographicCommaSlash !== 'false'
      : true
  );

  // 同步设置-外观中的 Fluent / 系统 表情样式、文档外观选项与编辑开关
  useEffect(() => {
    const onStyleChanged = (e: Event) => {
      const detail = (e as CustomEvent<'fluent' | 'system'>).detail;
      setEmojiStyle(detail === 'system' ? 'system' : 'fluent');
    };
    const onAppearanceChanged = (e: Event) => {
      const detail = (
        e as CustomEvent<{
          docTitleStyle?: 'standard' | 'small' | 'hidden';
          showDocInfo?: boolean;
          docInfoShowCreated?: boolean;
          docInfoShowUpdated?: boolean;
          showDocProperties?: boolean;
        }>
      ).detail;
      if (detail?.docTitleStyle) setDocTitleStyle(detail.docTitleStyle);
      if (typeof detail?.showDocInfo === 'boolean') setShowDocInfo(detail.showDocInfo);
      if (typeof detail?.docInfoShowCreated === 'boolean') setDocInfoShowCreated(detail.docInfoShowCreated);
      if (typeof detail?.docInfoShowUpdated === 'boolean') setDocInfoShowUpdated(detail.docInfoShowUpdated);
      if (typeof detail?.showDocProperties === 'boolean') setShowDocProperties(detail.showDocProperties);
    };
    const onIdeographicCommaSlashChanged = (e: Event) => {
      const detail = (e as CustomEvent<boolean>).detail;
      ideographicCommaSlashEnabledRef.current = detail !== false;
    };
    window.addEventListener('sedge:emoji-style-changed', onStyleChanged);
    window.addEventListener('sedge:doc-appearance-changed', onAppearanceChanged);
    window.addEventListener('sedge:ideographic-comma-slash-changed', onIdeographicCommaSlashChanged);
    return () => {
      window.removeEventListener('sedge:emoji-style-changed', onStyleChanged);
      window.removeEventListener('sedge:doc-appearance-changed', onAppearanceChanged);
      window.removeEventListener('sedge:ideographic-comma-slash-changed', onIdeographicCommaSlashChanged);
    };
  }, []);

  useEffect(() => {
    if (!docInfoMenuOpen) return;
    const onMouseDown = (e: MouseEvent) => {
      if (docInfoMenuRef.current && !docInfoMenuRef.current.contains(e.target as globalThis.Node)) {
        setDocInfoMenuOpen(false);
      }
    };
    document.addEventListener('mousedown', onMouseDown);
    return () => document.removeEventListener('mousedown', onMouseDown);
  }, [docInfoMenuOpen]);

  // 切换文档时重置图标/封面/属性/单篇页宽并同步到侧栏与标签页，并在新建未命名文档时自动聚焦标题框
  useEffect(() => {
    const initialIcon = parsedInitial.payload.icon ?? '';
    setDocIcon(initialIcon);
    setDocCover(parsedInitial.payload.cover ?? '');
    setDocProperties(parsedInitial.payload.properties ? [...parsedInitial.payload.properties] : []);
    setDocCreatedAt(parsedInitial.payload.createdAt);
    setDocUpdatedAt(parsedInitial.payload.updatedAt);
    setIconPickerOpen(false);
    setCoverPickerOpen(false);
    setMoreMenuOpen(false);
    try {
      const saved = window.localStorage.getItem(`sedge_doc_width_v1:${relativePath}`);
      setDocWidthOverride(saved === 'standard' || saved === 'wide' || saved === 'full' ? saved : 'inherit');
    } catch {
      setDocWidthOverride('inherit');
    }
    if (relativePath && initialIcon) {
      window.dispatchEvent(
        new CustomEvent('sedge:doc-icon-changed', {
          detail: { relativePath, icon: initialIcon, source: 'editor' },
        })
      );
    }
    if (!parsedInitial.readOnly && isAutoUntitledPath(relativePath)) {
      requestAnimationFrame(() => {
        titleInputRef.current?.focus();
      });
    }
  }, [relativePath, contentRevision]);

  // 监听来自左侧栏的图标修改，实时同步并持久化到当前文档
  useEffect(() => {
    const onSidebarIconChanged = (e: Event) => {
      const detail = (
        e as CustomEvent<{ relativePath?: string; icon?: string; source?: string }>
      ).detail;
      if (detail?.source !== 'sidebar') return;
      if (!detail.relativePath || detail.relativePath !== callbacksRef.current.relativePath) {
        return;
      }
      const nextIcon = detail.icon?.trim() ?? '';
      setDocIcon(nextIcon);
      callbacksRef.current.icon = nextIcon;
      persistDocMeta(nextIcon, callbacksRef.current.cover, callbacksRef.current.properties);
    };
    window.addEventListener('sedge:doc-icon-changed', onSidebarIconChanged);
    return () => {
      window.removeEventListener('sedge:doc-icon-changed', onSidebarIconChanged);
    };
  }, []);

  // 解析本地图片封面路径
  useEffect(() => {
    if (!docCover.startsWith('asset:')) {
      setResolvedCoverUrl(null);
      return;
    }
    const subPath = docCover.slice('asset:'.length);
    let cancelled = false;
    void callbacksRef.current.resolveAssetUrl(subPath).then((url) => {
      if (!cancelled) setResolvedCoverUrl(url);
    });
    return () => {
      cancelled = true;
    };
  }, [docCover]);

  // 点击外部关闭图标/封面/更多菜单浮层
  useEffect(() => {
    if (!iconPickerOpen && !coverPickerOpen && !moreMenuOpen) return;
    const onMouseDown = (e: MouseEvent) => {
      const target = e.target as Node;
      if (headerPickerRef.current?.contains(target)) return;
      if (moreMenuRef.current?.contains(target)) return;
      setIconPickerOpen(false);
      setCoverPickerOpen(false);
      setMoreMenuOpen(false);
    };
    window.addEventListener('mousedown', onMouseDown, true);
    return () => window.removeEventListener('mousedown', onMouseDown, true);
  }, [iconPickerOpen, coverPickerOpen, moreMenuOpen]);

  // 点击外部或按 Esc 关闭属性右键菜单
  useEffect(() => {
    if (!propCtxMenu) return;
    const close = () => setPropCtxMenu(null);
    const onKeyDown = (e: KeyboardEvent) => {
      if (e.key === 'Escape') close();
    };
    window.addEventListener('mousedown', close);
    window.addEventListener('keydown', onKeyDown);
    window.addEventListener('scroll', close, true);
    return () => {
      window.removeEventListener('mousedown', close);
      window.removeEventListener('keydown', onKeyDown);
      window.removeEventListener('scroll', close, true);
    };
  }, [propCtxMenu]);

  const updateDocPageWidthOverride = (next: DocPageWidthOverride) => {
    setDocWidthOverride(next);
    setMoreMenuOpen(false);
    try {
      if (next === 'inherit') {
        window.localStorage.removeItem(`sedge_doc_width_v1:${relativePath}`);
      } else {
        window.localStorage.setItem(`sedge_doc_width_v1:${relativePath}`, next);
      }
    } catch {
      // ignore storage errors
    }
  };

  const persistDocMeta = (
    nextIcon: string,
    nextCover: string,
    nextProps: RichDocumentProperty[]
  ) => {
    const ed = editorRef.current;
    if (!ed || readOnlyRef.current) return;
    const now = new Date().toISOString();
    setDocUpdatedAt(now);
    const json = serializeRichDocument(ed.getJSON(), {
      format: callbacksRef.current.format,
      title: callbacksRef.current.title,
      icon: nextIcon || undefined,
      cover: nextCover || undefined,
      createdAt: callbacksRef.current.createdAt ?? now,
      properties: nextProps,
    });
    lastSerializedRef.current = json;
    callbacksRef.current.onChange(json);
  };

  const updateDocHeaderMeta = (nextIcon: string, nextCover: string) => {
    setDocIcon(nextIcon);
    setDocCover(nextCover);
    callbacksRef.current.icon = nextIcon;
    callbacksRef.current.cover = nextCover;
    if (callbacksRef.current.relativePath) {
      window.dispatchEvent(
        new CustomEvent('sedge:doc-icon-changed', {
          detail: {
            relativePath: callbacksRef.current.relativePath,
            icon: nextIcon,
            source: 'editor',
          },
        })
      );
    }
    persistDocMeta(nextIcon, nextCover, callbacksRef.current.properties);
  };

  const updateDocProperties = (nextProps: RichDocumentProperty[]) => {
    setDocProperties(nextProps);
    callbacksRef.current.properties = nextProps;
    persistDocMeta(callbacksRef.current.icon, callbacksRef.current.cover, nextProps);
  };

  const effectiveReadOnly = parsedInitial.readOnly || locked;
  readOnlyRef.current = effectiveReadOnly;
  const effectiveTitleStyle = titleStyleOverride ?? docTitleStyle;
  const effectivePageWidth = pageWidthOverride ?? docWidthOverride;

  const fileInputRef = useRef<HTMLInputElement | null>(null);
  const [findBarOpen, setFindBarOpen] = useState(false);
  const [showReplaceRow, setShowReplaceRow] = useState(false);
  const [findQuery, setFindQuery] = useState('');
  const [replaceQuery, setReplaceQuery] = useState('');
  const [findCaseSensitive, setFindCaseSensitive] = useState(false);
  const [findMatchIndex, setFindMatchIndex] = useState(0);
  const [findMatches, setFindMatches] = useState<Array<{ from: number; to: number }>>([]);
  const findInputRef = useRef<HTMLInputElement | null>(null);

  const insertImageBlock = (assetSubPath: string, _fileName: string) => {
    const ed = editorRef.current;
    if (!ed || ed.isDestroyed) return;
    const relPath = computeAssetRelativePath(callbacksRef.current.relativePath, assetSubPath);
    ed.chain()
      .focus()
      .insertContent({
        type: 'sedgeImage',
        attrs: { assetPath: relPath, caption: '', widthPercent: 100 },
      })
      .run();
  };


  const insertFileBlock = (assetSubPath: string, fileName: string, mimeType = '', sizeBytes = 0) => {
    const ed = editorRef.current;
    if (!ed || ed.isDestroyed) return;
    const relPath = computeAssetRelativePath(callbacksRef.current.relativePath, assetSubPath);
    ed.chain()
      .focus()
      .insertContent({
        type: 'sedgeFile',
        attrs: { assetPath: relPath, fileName, mimeType, sizeBytes },
      })
      .run();
  };

  const insertHtmlPreviewBlock = (assetSubPath: string, fileName = '', sizeBytes = 0) => {
    const ed = editorRef.current;
    if (!ed || ed.isDestroyed) return;
    const relPath = computeAssetRelativePath(callbacksRef.current.relativePath, assetSubPath);
    ed.chain()
      .focus()
      .insertContent([
        {
          type: 'htmlPreviewBlock',
          attrs: { assetPath: relPath, html: '', title: fileName, sizeBytes, height: 360 },
        },
        { type: 'paragraph' },
      ])
      .run();
  };

  const uploadHtmlFileToAssets = async (
    file: File
  ): Promise<{ assetPath: string; title: string; sizeBytes: number } | null> => {
    const originPath = callbacksRef.current.relativePath;
    const bytesBase64 = await fileToBase64(file);
    const assetSubPath = await callbacksRef.current.onUploadAsset({
      fileName: file.name || `page_${Date.now()}.html`,
      mimeType: 'text/html',
      bytesBase64,
    });
    if (callbacksRef.current.relativePath !== originPath) return null;
    const relPath = computeAssetRelativePath(originPath, assetSubPath);
    return {
      assetPath: relPath,
      title: file.name || t('htmlPreview.defaultTitle'),
      sizeBytes: file.size,
    };
  };
  const uploadHtmlFileRef = useRef(uploadHtmlFileToAssets);
  uploadHtmlFileRef.current = uploadHtmlFileToAssets;

  const handleUploadAndInsertMedia = async (
    files: File[],
    preferredKind?: 'image' | 'video' | 'file'
  ) => {
    const ed = editorRef.current;
    if (!ed || ed.isDestroyed || readOnlyRef.current) return;
    const { validFiles, errorMessage } = validateUploadFiles(files);
    setUploadError(errorMessage);
    if (validFiles.length === 0) return;

    const originPath = callbacksRef.current.relativePath;
    setUploading(true);
    try {
      for (let i = 0; i < validFiles.length; i += 1) {
        const file = validFiles[i]!;
        setUploadProgress({
          current: i + 1,
          total: validFiles.length,
          fileName: file.name || `file_${Date.now()}`,
        });
        const bytesBase64 = await fileToBase64(file);
        const assetSubPath = await callbacksRef.current.onUploadAsset({
          fileName: file.name || `file_${Date.now()}`,
          mimeType: file.type || 'application/octet-stream',
          bytesBase64,
        });
        if (callbacksRef.current.relativePath !== originPath) continue;
        // 插入 .html / .htm 文件（≤ 10MB）时，仅在支持富交互块的富文档模式转为 HTML 沙箱预览块；Markdown 模式降级为普通文件链接避免序列化丢失
        const isHtmlFile =
          capabilities.allowRichInteractiveBlocks &&
          preferredKind !== 'image' &&
          file.size <= MAX_HTML_PREVIEW_FILE_BYTES &&
          (/\.html?$/i.test(file.name) || file.type === 'text/html');
        if (isHtmlFile) {
          insertHtmlPreviewBlock(assetSubPath, file.name || t('htmlPreview.defaultTitle'), file.size);
          continue;
        }
        const kind =
          preferredKind === 'image' || (!preferredKind && file.type.startsWith('image/'))
            ? 'image'
            : 'file';
        if (kind === 'image') {
          insertImageBlock(assetSubPath, file.name || t('converter.defaultImage'));
        } else {
          insertFileBlock(assetSubPath, file.name || t('media.defaultAttachment'), file.type || '', file.size);
        }
      }
    } catch (err) {
      setUploadError(
        t('editor.uploadFailed', {
          message: err instanceof Error ? err.message : String(err),
        })
      );
    } finally {
      setUploading(false);
      setUploadProgress(null);
    }
  };
  const uploadHandlerRef = useRef(handleUploadAndInsertMedia);
  uploadHandlerRef.current = handleUploadAndInsertMedia;

  const editor = useEditor(
    {
      editable: !effectiveReadOnly,
      content:
        initialDocJson ??
        (capabilities.kind === 'markdown'
          ? parsedInitial.payload.doc
          : normalizeStandaloneTaskListsDoc(parsedInitial.payload.doc)),
      extensions: [
        StarterKit.configure({
          codeBlock: false,
          heading: { levels: [1, 2, 3, 4, 5, 6] },
          history: onUndoOverride ? false : { depth: 120, newGroupDelay: 350 },
        }),
        Placeholder.configure({
          includeChildren: true,
          showOnlyCurrent: true,
          placeholder: ({ editor: ed, node, pos }) => {
            if (node.type.name === 'heading') {
              const level = Number(node.attrs?.level ?? 1);
              return `H${level}`;
            }
            if (node.type.name === 'paragraph') {
              try {
                const parentName = ed.state.doc.resolve(pos).parent.type.name;
                if (parentName === 'blockquote') return i18nT('document:editor.placeholders.blockquote');
                if (parentName === 'taskItem') return i18nT('document:editor.placeholders.taskItem');
                if (parentName === 'listItem') return i18nT('document:editor.placeholders.listItem');
                if (parentName === 'callout') return i18nT('document:editor.placeholders.callout');
                if (parentName === 'highlightBlock') return i18nT('document:editor.placeholders.highlightBlock');
                if (parentName === 'tableCell' || parentName === 'tableHeader') return '';
              } catch {
                // ignore resolve errors
              }
              return i18nT('document:editor.placeholders.default');
            }
            return '';
          },
        }),
        UniqueBlockId,
        BlockTextAlign,
        FocusParagraphExtension,
        Underline,
        TextStyle,
        Color,
        Highlight.configure({ multicolor: true }),
        Link.extend({
          addAttributes() {
            return {
              ...this.parent?.(),
              refId: { default: null },
              refType: { default: null },
            };
          },
        }).configure({ openOnClick: false, autolink: true }),
        capabilities.kind === 'markdown' ? TaskList : StandaloneTaskList,
        TaskItem.configure({ nested: true }),
        StandaloneTable.configure({ resizable: true }),
        TableRow,
        TableHeader,
        TableCell,
        SedgeCodeBlockNode,
        CalloutNode,
        ...(capabilities.allowHighlightBlock ? [HighlightBlockNode] : []),
        DetailsBlockNode,
        MathBlockNode,
        DisplayMathBlockNode,
        FrontmatterBlockNode.configure({
          onSwitchToSource: () => onSwitchToSourceRef.current?.(),
          hiddenInPreview: headless && capabilities.kind === 'markdown',
        }),
        RawMarkdownBlockNode.configure({
          onSwitchToSource: () => onSwitchToSourceRef.current?.(),
        }),
        RawMarkdownInlineNode,
        createCapabilitiesGuardExtension(capabilities),
        ...(capabilities.allowRichInteractiveBlocks
          ? [
              DateReminderNode,
              CountdownNode,
              HtmlPreviewNode.configure({
                resolveAssetUrl: (subPath) => callbacksRef.current.resolveAssetUrl(subPath),
                onUploadHtmlFile: (file) => uploadHtmlFileRef.current(file),
              }),
              ActionButtonNode.configure({
                onDuplicateDocument: onDuplicateDocument
                  ? () => onDuplicateDocumentRef.current?.()
                  : undefined,
              }),
            ]
          : []),
        SedgeImageNode.configure({
          resolveAssetUrl: (subPath) => callbacksRef.current.resolveAssetUrl(subPath),
        }),
        SedgeVideoNode.configure({
          resolveAssetUrl: (subPath) => callbacksRef.current.resolveAssetUrl(subPath),
          checkAssetExists: (subPath) =>
            callbacksRef.current.checkAssetExists
              ? callbacksRef.current.checkAssetExists(subPath)
              : callbacksRef.current.resolveAssetUrl(subPath).then((u) => u !== null),
          onRevealAsset: (subPath) => callbacksRef.current.onRevealAsset?.(subPath),
          onOpenAsset: (subPath) => callbacksRef.current.onOpenAsset?.(subPath),
          onDeleteAsset: (subPath) => callbacksRef.current.onDeleteAsset?.(subPath),
        }),
        SedgeFileNode.configure({
          resolveAssetUrl: (subPath) => callbacksRef.current.resolveAssetUrl(subPath),
          checkAssetExists: (subPath) =>
            callbacksRef.current.checkAssetExists
              ? callbacksRef.current.checkAssetExists(subPath)
              : callbacksRef.current.resolveAssetUrl(subPath).then((u) => u !== null),
          onRevealAsset: (subPath) => callbacksRef.current.onRevealAsset?.(subPath),
          onOpenAsset: (subPath) => callbacksRef.current.onOpenAsset?.(subPath),
          onDeleteAsset: (subPath) => callbacksRef.current.onDeleteAsset?.(subPath),
        }),
        SedgeFileInlineNode.configure({
          resolveAssetUrl: (subPath) => callbacksRef.current.resolveAssetUrl(subPath),
          onRevealAsset: (subPath) => callbacksRef.current.onRevealAsset?.(subPath),
          onOpenAsset: (subPath) => callbacksRef.current.onOpenAsset?.(subPath),
          onDeleteAsset: (subPath) => callbacksRef.current.onDeleteAsset?.(subPath),
        }),
        ...(capabilities.allowColumns ? [ColumnsNode, ColumnNode] : []),
        DocRefNode.configure({
          onOpenLink: (target) => callbacksRef.current.onOpenLink(target),
        }),
        ...(capabilities.allowRichInteractiveBlocks
          ? [
              DocumentEmbedNode.configure({
                onOpenLink: (target) => callbacksRef.current.onOpenLink(target),
                renderEmbeddedDocument: (params) =>
                  callbacksRef.current.renderEmbeddedDocument?.(params),
              }),
            ]
          : []),
        FindHighlightExtension,
      ],
      editorProps: {
        handleKeyDown(_view, event) {
          const isMod = event.metaKey || event.ctrlKey;
          if (!isMod || event.altKey) return false;
          const key = event.key.toLowerCase();
          if (key === 'z' && !event.shiftKey && onUndoOverrideRef.current) {
            event.preventDefault();
            onUndoOverrideRef.current();
            return true;
          }
          if (((key === 'z' && event.shiftKey) || key === 'y') && onRedoOverrideRef.current) {
            event.preventDefault();
            onRedoOverrideRef.current();
            return true;
          }
          return false;
        },
        transformPastedHTML(html) {
          return normalizePastedHtml(html);
        },
        transformPastedText(text) {
          return normalizePastedText(text);
        },
        handleClick(_view, _pos, event) {
          const target = event.target as HTMLElement | null;
          const anchor = target?.closest('a[href]') as HTMLAnchorElement | null;
          if (!anchor) return false;
          if (anchor.hasAttribute('data-doc-ref') || anchor.closest('[data-doc-ref]')) return false;
          const href = anchor.getAttribute('href') ?? '';
          if (!href) return false;
          event.preventDefault();
          openExternalUrl(href);
          return true;
        },
        handlePaste(view, event) {
          if (readOnlyRef.current) return false;
          const files = Array.from(event.clipboardData?.files ?? []);
          const html = event.clipboardData?.getData('text/html') ?? '';
          const plain = event.clipboardData?.getData('text/plain') ?? '';

          // 飞书表格 / Excel 复制时剪贴板常同时附带表格位图截图 + 表格 TSV/HTML：
          // 优先识别为表格粘贴，不把表格误当图片上传
          const tsvTableHtml = plain ? parseTsvToHtmlTable(plain) : null;
          const hasHtmlTable = /<table\b/i.test(html);
          if (files.length > 0 && (hasHtmlTable || tsvTableHtml)) {
            if (tsvTableHtml && (!hasHtmlTable || html.includes('data-lark-html-role') || html.includes('lark-doc'))) {
              event.preventDefault();
              editorRef.current?.chain().focus().insertContent(tsvTableHtml).run();
              return true;
            }
            // 有标准 HTML 表格时放行给 Tiptap 的 transformPastedHTML 处理
            return false;
          }

          if (files.length > 0) {
            event.preventDefault();
            void uploadHandlerRef.current(files);
            return true;
          }

          // 纯文本 TSV（无 HTML）直接识别为表格
          if (!html.trim() && tsvTableHtml && !view.state.selection.$from.parent.type.spec.code) {
            event.preventDefault();
            editorRef.current?.chain().focus().insertContent(tsvTableHtml).run();
            return true;
          }

          // 纯文本粘贴（剪贴板无 HTML）：支持 `- [ ] 任务` 与 `$...$` / `$$...$$` 公式自动识别
          if (!html.trim() && plain && !view.state.selection.$from.parent.type.spec.code) {
            const cleaned = normalizePastedText(plain);
            const lines = cleaned.split('\n');
            const hasTask = lines.some((l) => parseMarkdownTaskLine(l) !== null);
            const hasMath =
              plain.includes('$') &&
              splitTextWithLatexDelimiters(cleaned).some((seg) => seg.type === 'math');
            if (hasTask || hasMath) {
              event.preventDefault();
              const buildInlineNodes = (line: string) =>
                splitTextWithLatexDelimiters(line).map((seg) =>
                  seg.type === 'math'
                    ? { type: 'mathBlock', attrs: { latex: seg.latex } }
                    : { type: 'text', text: seg.value }
                );
              if (!hasTask && lines.length === 1) {
                editorRef.current?.chain().focus().insertContent(buildInlineNodes(lines[0]!)).run();
              } else {
                const blocks: Array<Record<string, unknown>> = [];
                let taskBuf: Array<Record<string, unknown>> = [];
                const flushTasks = () => {
                  if (taskBuf.length > 0) {
                    blocks.push({ type: 'taskList', content: taskBuf });
                    taskBuf = [];
                  }
                };
                for (const line of lines) {
                  const task = parseMarkdownTaskLine(line);
                  if (task) {
                    taskBuf.push({
                      type: 'taskItem',
                      attrs: { checked: task.checked },
                      content: [{ type: 'paragraph', content: task.text ? buildInlineNodes(task.text) : [] }],
                    });
                  } else {
                    flushTasks();
                    blocks.push({
                      type: 'paragraph',
                      content: line ? buildInlineNodes(line) : [],
                    });
                  }
                }
                flushTasks();
                editorRef.current?.chain().focus().insertContent(blocks).run();
              }
              return true;
            }
          }
          return false;
        },
        handleDrop(_view, event) {
          // 块拖拽排序时彻底拦截 ProseMirror 原生拖放，防止把拖拽数据当文本插入导致多出数字或空行
          if (
            draggingBlockIdxRef.current !== null ||
            event.dataTransfer?.types.includes('application/x-sedge-block-idx')
          ) {
            event.preventDefault();
            return true;
          }
          if (readOnlyRef.current) return false;
          const files = Array.from(event.dataTransfer?.files ?? []);
          if (files.length === 0) return false;
          event.preventDefault();
          void uploadHandlerRef.current(files);
          return true;
        },
      },
      onUpdate({ editor: ed, transaction }) {
        if (
          readOnlyRef.current ||
          !transaction?.docChanged ||
          transaction.getMeta('preventUpdate') ||
          transaction.getMeta('sedgeInternal')
        ) {
          return;
        }
        pendingSerializeRef.current = true;
        if (serializeTimerRef.current !== null) {
          window.clearTimeout(serializeTimerRef.current);
        }
        const runSerialize = () => {
          serializeTimerRef.current = null;
          if (!pendingSerializeRef.current || ed.isDestroyed || readOnlyRef.current) return;
          pendingSerializeRef.current = false;
          if (onDocJsonChangeRef.current) {
            onDocJsonChangeRef.current(ed.getJSON());
            return;
          }
          const now = new Date().toISOString();
          if (showDocInfoRef.current && docInfoShowUpdatedRef.current) {
            const nextLabel = formatDocTimestamp(now);
            setDocUpdatedAt((prev) =>
              formatDocTimestamp(prev) === nextLabel ? prev : now
            );
          }
          const json = serializeRichDocument(ed.getJSON(), {
            format: callbacksRef.current.format,
            title: callbacksRef.current.title,
            icon: callbacksRef.current.icon || undefined,
            cover: callbacksRef.current.cover || undefined,
            createdAt: callbacksRef.current.createdAt ?? now,
            properties: callbacksRef.current.properties,
          });
          lastSerializedRef.current = json;
          callbacksRef.current.onChange(json);
        };
        flushSerializeRef.current = runSerialize;
        serializeTimerRef.current = window.setTimeout(runSerialize, onDocJsonChangeRef.current ? 180 : 350);
      },
    },
    [relativePath, contentRevision]
  );
  editorRef.current = editor;

  useEffect(() => {
    onEditorReadyRef.current?.(editor ?? null);
    return () => {
      onEditorReadyRef.current?.(null);
    };
  }, [editor]);

  // 处理外部切换、页面锁定或高版本只读锁（第二个参数 false 防止挂载/切只读时假触发 onUpdate）
  useEffect(() => {
    if (!editor) return;
    editor.setEditable(!effectiveReadOnly, false);
  }, [editor, effectiveReadOnly]);

  // 标题重命名导致编辑器实例重建时，自动保持正文编辑焦点不丢失
  useEffect(() => {
    if (!editor) return;
    if (pendingBodyFocusRef.current && !effectiveReadOnly) {
      pendingBodyFocusRef.current = false;
      requestAnimationFrame(() => {
        if (!editor.isDestroyed) {
          editor.commands.focus('start');
        }
      });
    }
    return () => {
      if (editor.isFocused) {
        pendingBodyFocusRef.current = true;
      }
    };
  }, [editor, effectiveReadOnly]);

  // 外部触发打开查找/替换栏
  useEffect(() => {
    if (!findReplaceRequest) return;
    setFindBarOpen(true);
    setShowReplaceRow(findReplaceRequest.mode === 'replace');
    window.setTimeout(() => findInputRef.current?.focus(), 20);
  }, [findReplaceRequest]);

  const [typewriterMode, setTypewriterMode] = useState<boolean>(
    () => document.documentElement.dataset.typewriterMode === 'true'
  );
  const [focusParagraphMode, setFocusParagraphMode] = useState<boolean>(
    () => document.documentElement.dataset.focusParagraphMode === 'true'
  );
  const [smoothCaret, setSmoothCaret] = useState<boolean>(
    () => document.documentElement.dataset.smoothCaret === 'true'
  );
  const smoothCaretRef = useRef<HTMLSpanElement | null>(null);

  useEffect(() => {
    const onFocusModesChanged = (e: Event) => {
      const detail = (
        e as CustomEvent<{
          typewriterMode?: boolean;
          focusParagraphMode?: boolean;
          smoothCaret?: boolean;
        }>
      ).detail;
      if (typeof detail?.typewriterMode === 'boolean') {
        setTypewriterMode(detail.typewriterMode);
      }
      if (typeof detail?.focusParagraphMode === 'boolean') {
        setFocusParagraphMode(detail.focusParagraphMode);
      }
      if (typeof detail?.smoothCaret === 'boolean') {
        setSmoothCaret(detail.smoothCaret);
      }
      if (editor && !editor.isDestroyed) {
        editor.view.dispatch(editor.state.tr.setMeta('focusParagraphRefresh', true));
      }
    };
    window.addEventListener('sedge:editor-focus-modes-changed', onFocusModesChanged);
    return () =>
      window.removeEventListener('sedge:editor-focus-modes-changed', onFocusModesChanged);
  }, [editor]);

  // 平滑光标：在光标移动时使用硬件加速 translate3d 平滑过渡
  useEffect(() => {
    if (!editor || !smoothCaret || embedded || effectiveReadOnly) return;
    let disposed = false;
    let microtaskQueued = false;
    let idleTimer = 0;
    let hasShown = false;

    const snap = (val: number) => {
      const dpr = window.devicePixelRatio || 1;
      return Math.round(val * dpr) / dpr;
    };

    const hideCaret = () => {
      const el = smoothCaretRef.current;
      if (!el) return;
      el.style.opacity = '0';
      el.classList.remove('is-idle');
      window.clearTimeout(idleTimer);
      hasShown = false;
    };

    const updateCaret = () => {
      if (disposed) return;
      const el = smoothCaretRef.current;
      if (!el || editor.isDestroyed) return;
      const parent = el.offsetParent as HTMLElement | null;
      if (!parent || !editor.isFocused || !editor.state.selection.empty) {
        hideCaret();
        return;
      }
      try {
        const coords = editor.view.coordsAtPos(editor.state.selection.head);
        const parentRect = parent.getBoundingClientRect();
        const x = snap(coords.left - parentRect.left);
        const y = snap(coords.top - parentRect.top);
        const h = snap(Math.max(14, coords.bottom - coords.top));
        if (!hasShown) {
          el.classList.add('is-no-transition');
          el.style.transform = `translate3d(${x}px, ${y}px, 0)`;
          el.style.height = `${h}px`;
          el.style.opacity = '1';
          // 强制重排以让首次显现不带位移过渡
          void el.offsetWidth;
          el.classList.remove('is-no-transition');
          hasShown = true;
        } else {
          el.style.transform = `translate3d(${x}px, ${y}px, 0)`;
          el.style.height = `${h}px`;
          el.style.opacity = '1';
        }
        el.classList.remove('is-idle');
        window.clearTimeout(idleTimer);
        idleTimer = window.setTimeout(() => {
          if (!disposed) {
            el.classList.add('is-idle');
          }
        }, 550);
      } catch {
        // coordsAtPos 偶发异常时保留上一帧位置，避免闪烁与重置 hasShown
      }
    };

    // 使用 queueMicrotask 合并同一 tick 内的 selectionUpdate / update，避免额外等待一帧 rAF
    const scheduleUpdate = () => {
      if (microtaskQueued || disposed) return;
      microtaskQueued = true;
      queueMicrotask(() => {
        microtaskQueued = false;
        updateCaret();
      });
    };

    editor.on('selectionUpdate', scheduleUpdate);
    editor.on('update', scheduleUpdate);
    editor.on('focus', scheduleUpdate);
    editor.on('blur', hideCaret);
    window.addEventListener('resize', scheduleUpdate);
    scheduleUpdate();

    return () => {
      disposed = true;
      window.clearTimeout(idleTimer);
      editor.off('selectionUpdate', scheduleUpdate);
      editor.off('update', scheduleUpdate);
      editor.off('focus', scheduleUpdate);
      editor.off('blur', hideCaret);
      window.removeEventListener('resize', scheduleUpdate);
      hideCaret();
    };
  }, [editor, smoothCaret, embedded, effectiveReadOnly]);

  // 打字机模式：始终将正在输入的行滚动至视口垂直居中
  useEffect(() => {
    if (!editor || !typewriterMode || embedded) return;
    let rafId = 0;
    const centerCaret = () => {
      if (editor.isDestroyed || !editor.isFocused) return;
      const viewport = scrollViewportRef.current;
      if (!viewport) return;
      try {
        const coords = editor.view.coordsAtPos(editor.state.selection.head);
        const rect = viewport.getBoundingClientRect();
        const targetY = rect.top + rect.height / 2;
        const delta = coords.top - targetY;
        if (Math.abs(delta) > 4) {
          viewport.scrollTop += delta;
        }
      } catch {
        // ignore invalid coords during rapid updates
      }
    };
    const scheduleCenter = () => {
      if (rafId) cancelAnimationFrame(rafId);
      rafId = requestAnimationFrame(centerCaret);
    };
    editor.on('selectionUpdate', scheduleCenter);
    editor.on('update', scheduleCenter);
    scheduleCenter();
    return () => {
      if (rafId) cancelAnimationFrame(rafId);
      editor.off('selectionUpdate', scheduleCenter);
      editor.off('update', scheduleCenter);
    };
  }, [editor, typewriterMode, embedded]);

  // 外部触发全文格式化（首行缩进 / 英文段落首字母大写）
  const lastFormatActionTokenRef = useRef<number>(0);
  useEffect(() => {
    if (!formatActionRequest || !editor || effectiveReadOnly) return;
    if (formatActionRequest.token === lastFormatActionTokenRef.current) return;
    lastFormatActionTokenRef.current = formatActionRequest.token;

    const { doc, schema } = editor.state;
    const tr = editor.state.tr;
    let affectedCount = 0;

    if (formatActionRequest.type === 'first-line-indent') {
      doc.descendants((node, pos, parent) => {
        if (node.type.name === 'paragraph' && parent?.type.name === 'doc') {
          if (!node.attrs.firstLineIndent) {
            tr.setNodeMarkup(pos, undefined, { ...node.attrs, firstLineIndent: true });
            affectedCount += 1;
          }
          return false;
        }
        return true;
      });
    } else if (formatActionRequest.type === 'capitalize-first-letter') {
      const replacements: Array<{ pos: number; char: string; marks: typeof doc.marks }> = [];
      doc.descendants((node, pos, parent) => {
        if (node.type.name === 'paragraph' && parent?.type.name === 'doc') {
          let found = false;
          node.forEach((child, offset) => {
            if (found || !child.isText || !child.text) return;
            const match = child.text.match(/^[\s\u3000]*([a-z])/);
            if (match && match[1]) {
              const charOffsetInText = match[0].length - 1;
              replacements.push({
                pos: pos + 1 + offset + charOffsetInText,
                char: match[1].toUpperCase(),
                marks: child.marks,
              });
              found = true;
            } else if (/[^\s\u3000]/.test(child.text)) {
              found = true;
            }
          });
          return false;
        }
        return true;
      });
      affectedCount = replacements.length;
      for (let i = replacements.length - 1; i >= 0; i -= 1) {
        const rep = replacements[i]!;
        tr.replaceWith(rep.pos, rep.pos + 1, schema.text(rep.char, rep.marks));
      }
    }

    if (tr.docChanged) {
      editor.view.dispatch(tr);
    }
    onFormatActionResult?.({ type: formatActionRequest.type, count: affectedCount });
  }, [formatActionRequest, editor, effectiveReadOnly, onFormatActionResult]);

  // 外部触发撤销/重做（供宿主顶部工具栏调用）
  useEffect(() => {
    if (!historyActionRequest || !editor || effectiveReadOnly) return;
    if (historyActionRequest.token === lastHistoryActionTokenRef.current) return;
    lastHistoryActionTokenRef.current = historyActionRequest.token;
    if (historyActionRequest.type === 'undo') {
      if (onUndoOverrideRef.current?.()) return;
      editor.chain().focus().undo().run();
    } else {
      if (onRedoOverrideRef.current?.()) return;
      editor.chain().focus().redo().run();
    }
  }, [historyActionRequest, editor, effectiveReadOnly]);

  // 实时同步撤销/重做可用状态至宿主工具栏（使用 O(1) undoDepth/redoDepth 替代干跑整条命令）
  useEffect(() => {
    if (!editor) {
      if (lastHistoryStateRef.current.canUndo || lastHistoryStateRef.current.canRedo) {
        lastHistoryStateRef.current = { canUndo: false, canRedo: false };
        onHistoryStateChangeRef.current?.({ canUndo: false, canRedo: false });
      }
      return;
    }
    if (onUndoOverrideRef.current) return;
    const syncHistory = () => {
      if (editor.isDestroyed) return;
      const canUndo = undoDepth(editor.state) > 0;
      const canRedo = redoDepth(editor.state) > 0;
      if (
        lastHistoryStateRef.current.canUndo !== canUndo ||
        lastHistoryStateRef.current.canRedo !== canRedo
      ) {
        lastHistoryStateRef.current = { canUndo, canRedo };
        onHistoryStateChangeRef.current?.({ canUndo, canRedo });
      }
    };
    syncHistory();
    editor.on('transaction', syncHistory);
    return () => {
      editor.off('transaction', syncHistory);
    };
  }, [editor]);

  // 外部触发插入视频或文件（统一按附件处理）
  useEffect(() => {
    if (!insertMediaRequest || effectiveReadOnly) return;
    fileInputRef.current?.click();
  }, [insertMediaRequest, effectiveReadOnly]);

  // 快捷键 Ctrl/Cmd+F 查找、Ctrl/Cmd+H 查找替换、Ctrl/Cmd+S 立即刷新序列化
  useEffect(() => {
    const onKeyDown = (e: KeyboardEvent) => {
      if (!(e.ctrlKey || e.metaKey)) return;
      const key = e.key.toLowerCase();
      if (key === 's') {
        flushSerializeRef.current();
        return;
      }
      if (key === 'f' || key === 'h') {
        const viewport = scrollViewportRef.current;
        if (!viewport || !viewport.offsetParent) return;
        e.preventDefault();
        setFindBarOpen(true);
        if (key === 'h') setShowReplaceRow(true);
        window.setTimeout(() => {
          findInputRef.current?.focus();
          findInputRef.current?.select();
        }, 20);
      }
    };
    window.addEventListener('keydown', onKeyDown);
    return () => {
      window.removeEventListener('keydown', onKeyDown);
      flushSerializeRef.current();
    };
  }, []);

  const computeRichMatches = (query: string, caseSensitive: boolean): Array<{ from: number; to: number }> => {
    if (!editor || !query) return [];
    const needle = caseSensitive ? query : query.toLowerCase();
    const hits: Array<{ from: number; to: number }> = [];
    editor.state.doc.descendants((node, pos) => {
      if (!node.isText || !node.text) return;
      const hay = caseSensitive ? node.text : node.text.toLowerCase();
      let start = 0;
      while (start <= hay.length - needle.length) {
        const idx = hay.indexOf(needle, start);
        if (idx === -1) break;
        hits.push({ from: pos + idx, to: pos + idx + needle.length });
        start = idx + Math.max(1, needle.length);
      }
    });
    return hits;
  };

  const selectRichMatch = (hits: Array<{ from: number; to: number }>, idx: number) => {
    if (!editor || hits.length === 0) return;
    const safeIdx = ((idx % hits.length) + hits.length) % hits.length;
    const target = hits[safeIdx]!;
    setFindMatchIndex(safeIdx);
    const meta: FindHighlightMeta = { matches: hits, activeIndex: safeIdx };
    const tr = editor.state.tr
      .setMeta(findHighlightPluginKey, meta)
      .setMeta('addToHistory', false)
      .setMeta('preventUpdate', true);
    editor.view.dispatch(tr);
    editor.chain().setTextSelection({ from: target.from, to: target.to }).run();
    window.requestAnimationFrame(() => {
      if (editor.isDestroyed) return;
      const activeEl = containerRef.current?.querySelector(
        '.sedge-find-match-active'
      ) as HTMLElement | null;
      if (activeEl) {
        activeEl.scrollIntoView({ behavior: 'smooth', block: 'center' });
        return;
      }
      const viewport = scrollViewportRef.current;
      if (!viewport) return;
      try {
        const coords = editor.view.coordsAtPos(target.from);
        const vpRect = viewport.getBoundingClientRect();
        const nextTop = viewport.scrollTop + (coords.top - vpRect.top) - vpRect.height / 2;
        viewport.scrollTo({ top: Math.max(0, nextTop), behavior: 'smooth' });
      } catch {
        // ignore invalid pos
      }
    });
  };

  useEffect(() => {
    if (!findBarOpen || !editor || editor.isDestroyed) {
      setFindMatches([]);
      setFindMatchIndex(0);
      return;
    }
    let timerId: number | null = null;
    const runSearch = () => {
      timerId = null;
      if (editor.isDestroyed) return;
      const hits = computeRichMatches(findQuery, findCaseSensitive);
      setFindMatches(hits);
      setFindMatchIndex((prev) => (hits.length === 0 ? 0 : Math.min(prev, hits.length - 1)));
    };
    const scheduleSearch = () => {
      if (timerId !== null) window.clearTimeout(timerId);
      timerId = window.setTimeout(runSearch, 120);
    };
    scheduleSearch();
    editor.on('update', scheduleSearch);
    return () => {
      if (timerId !== null) window.clearTimeout(timerId);
      editor.off('update', scheduleSearch);
    };
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [findBarOpen, findQuery, findCaseSensitive, editor]);

  // 将查找匹配项同步到 ProseMirror 装饰层，高亮所有匹配项与当前激活项
  useEffect(() => {
    if (!editor || editor.isDestroyed) return;
    const meta: FindHighlightMeta = {
      matches: findBarOpen ? findMatches : [],
      activeIndex: findMatchIndex,
    };
    const tr = editor.state.tr
      .setMeta(findHighlightPluginKey, meta)
      .setMeta('addToHistory', false)
      .setMeta('preventUpdate', true);
    editor.view.dispatch(tr);
  }, [editor, findBarOpen, findMatches, findMatchIndex]);

  const handleReplaceCurrent = () => {
    if (!editor || effectiveReadOnly || findMatches.length === 0) return;
    const target = findMatches[findMatchIndex] ?? findMatches[0];
    if (!target) return;
    editor
      .chain()
      .focus()
      .insertContentAt({ from: target.from, to: target.to }, replaceQuery)
      .run();
    window.setTimeout(() => {
      const nextHits = computeRichMatches(findQuery, findCaseSensitive);
      setFindMatches(nextHits);
      if (nextHits.length > 0) {
        selectRichMatch(nextHits, Math.min(findMatchIndex, nextHits.length - 1));
      }
    }, 10);
  };

  const handleReplaceAll = () => {
    if (!editor || effectiveReadOnly || findMatches.length === 0) return;
    const hits = computeRichMatches(findQuery, findCaseSensitive);
    if (hits.length === 0) return;
    const tr = editor.state.tr;
    for (let i = hits.length - 1; i >= 0; i -= 1) {
      const h = hits[i]!;
      tr.insertText(replaceQuery, h.from, h.to);
    }
    editor.view.dispatch(tr);
    setFindMatches([]);
    setFindMatchIndex(0);
  };

  // 响应外部异步加载 rawContent（例如首次切入文档时首帧为空随后异步读取完成），避免未递增 revision 时内容空白
  useEffect(() => {
    if (!editor || editor.isDestroyed || initialDocJson !== undefined) return;
    if (rawContent === lastSerializedRef.current) return;
    const nextParsed = parseAndMigrateRichDocument(rawContent, title);
    lastSerializedRef.current = rawContent;
    const nextReadOnly = nextParsed.readOnly || locked;
    readOnlyRef.current = nextReadOnly;
    setDocIcon(nextParsed.payload.icon ?? '');
    setDocCover(nextParsed.payload.cover ?? '');
    editor.setEditable(!nextReadOnly, false);
    const normalizedDoc = normalizeStandaloneTaskListsDoc(nextParsed.payload.doc);
    try {
      const nextNode = editor.schema.nodeFromJSON(normalizedDoc);
      const tr = editor.state.tr
        .replaceWith(0, editor.state.doc.content.size, nextNode.content)
        .setMeta('addToHistory', false)
        .setMeta('preventUpdate', true)
        .setMeta('sedgeInternal', true);
      editor.view.dispatch(tr);
    } catch {
      editor.commands.setContent(normalizedDoc, false);
    }
  }, [editor, rawContent, title, locked]);

  // 检测段内 "/" 斜杠命令或 "[[" 文档双链联想触发器
  const detectTriggerPopup = (
    ed: NonNullable<typeof editor>,
    ignoreComposing = false,
    allowOpen = true
  ) => {
    if (ed.isDestroyed || !ed.isEditable || (!ignoreComposing && ed.view.composing)) {
      if (ed.isDestroyed || !ed.isEditable) {
        setTriggerPopup((prev) => (prev === null ? prev : null));
      }
      return;
    }
    const { state } = ed;
    const { from, empty, $from } = state.selection;
    // 在代码块内部不触发 "/" 斜杠命令或 "[[" 双链联想，防止输入路径/注释/数组下标时误弹窗
    if (!empty || $from.parent.type.spec.code) {
      setTriggerPopup((prev) => (prev === null ? prev : null));
      return;
    }
    const textBefore = $from.parent.textBetween(0, $from.parentOffset, undefined, '\ufffc');

    const wikiMatch = /\[\[([^\]\n]*)$/.exec(textBefore);
    // 根据设置开关决定是否同时兼容中文顿号 "、"
    const slashPattern = ideographicCommaSlashEnabledRef.current
      ? /(?:^|\s)[/、]([a-zA-Z0-9\u4e00-\u9fa5_-]*)$/
      : /(?:^|\s)\/([a-zA-Z0-9\u4e00-\u9fa5_-]*)$/;
    const slashMatch = slashPattern.exec(textBefore);

    if (!wikiMatch && !slashMatch) {
      setTriggerPopup((prev) => (prev === null ? prev : null));
      return;
    }

    const hostRect = containerRef.current?.getBoundingClientRect();
    if (!hostRect) return;

    let coords: { left: number; top: number; bottom: number };
    try {
      coords = ed.view.coordsAtPos(from);
    } catch {
      return;
    }

    const vpRect = scrollViewportRef.current?.getBoundingClientRect() ?? hostRect;
    const spaceBelow = vpRect.bottom - coords.bottom - 12;
    const spaceAbove = coords.top - vpRect.top - 12;
    const placement: 'bottom' | 'top' =
      spaceBelow < 292 && spaceAbove > spaceBelow ? 'top' : 'bottom';
    const maxHeight = Math.max(
      120,
      Math.min(288, Math.floor(placement === 'top' ? spaceAbove : spaceBelow))
    );
    const popupTop =
      placement === 'top'
        ? coords.top - hostRect.top - 6
        : coords.bottom - hostRect.top + 6;
    const popupLeft = Math.max(
      12,
      Math.min(coords.left - hostRect.left, Math.max(12, hostRect.width - 292))
    );

    if (wikiMatch) {
      const triggerLen = wikiMatch[0].length;
      setTriggerPopup({
        kind: 'wikilink',
        from: from - triggerLen,
        to: from,
        query: wikiMatch[1]!.trim().toLowerCase(),
        top: popupTop,
        left: popupLeft,
        placement,
        maxHeight,
      });
      setSelectedIndex(0);
      return;
    }

    if (slashMatch) {
      const slashOffset = /^\s/.test(slashMatch[0]) ? slashMatch[0].length - 1 : slashMatch[0].length;
      const nextState: TriggerPopupState = {
        kind: 'slash',
        from: from - slashOffset,
        to: from,
        query: slashMatch[1]!.trim().toLowerCase(),
        top: popupTop,
        left: popupLeft,
        placement,
        maxHeight,
      };
      if (!allowOpen) {
        // 仅在文档内容实际变更（如输入 /）或浮层已处于打开状态时更新；
        // 光标点击/移动到已有单个 "/" 的行时不主动唤出快速插入面板。
        setTriggerPopup((prev) => (prev && prev.kind === 'slash' ? nextState : prev === null ? prev : null));
        return;
      }
      setTriggerPopup(nextState);
      setSelectedIndex(0);
    }
  };

  // 纯 React 计算选中文本或选中 2 个及以上表格单元格时的浮动格式化工具栏位置
  const updateBubbleToolbar = (ed: NonNullable<typeof editor>) => {
    if (ed.isDestroyed || !ed.isEditable || draggingBlockIdxRef.current !== null) {
      setBubblePos((prev) => (prev === null ? prev : null));
      return;
    }
    const sel = ed.state.selection as typeof ed.state.selection & {
      $anchorCell?: { pos: number };
      $headCell?: { pos: number };
    };
    const isMultiCellSelection = Boolean(
      sel.$anchorCell &&
        sel.$headCell &&
        (sel.$anchorCell.pos !== sel.$headCell.pos || sel.ranges.length >= 2)
    );
    const { from, to, empty } = sel;
    const hasTextSelection = !empty && from !== to && ed.state.doc.textBetween(from, to).length > 0;

    if (!isMultiCellSelection && !hasTextSelection) {
      setBubblePos((prev) => (prev === null ? prev : null));
      return;
    }
    const hostEl = containerRef.current;
    if (!hostEl) return;
    const hostRect = hostEl.getBoundingClientRect();
    try {
      let centerX: number;
      let topY: number;
      if (isMultiCellSelection) {
        const selectedCells = Array.from(ed.view.dom.querySelectorAll('.selectedCell'));
        if (selectedCells.length >= 2) {
          let minLeft = Infinity;
          let maxRight = -Infinity;
          let minTop = Infinity;
          for (const cell of selectedCells) {
            const r = cell.getBoundingClientRect();
            if (r.left < minLeft) minLeft = r.left;
            if (r.right > maxRight) maxRight = r.right;
            if (r.top < minTop) minTop = r.top;
          }
          centerX = (minLeft + maxRight) / 2 - hostRect.left;
          topY = minTop - hostRect.top - 56;
        } else {
          const start = ed.view.coordsAtPos(from);
          const end = ed.view.coordsAtPos(to);
          centerX = (start.left + end.right) / 2 - hostRect.left;
          topY = Math.min(start.top, end.top) - hostRect.top - 54;
        }
      } else {
        const start = ed.view.coordsAtPos(from);
        const end = ed.view.coordsAtPos(to);
        centerX = (start.left + end.right) / 2 - hostRect.left;
        topY = Math.min(start.top, end.top) - hostRect.top - 54;
      }
      const nextTop = Math.max(8, Math.round(topY));
      const nextLeft = Math.max(12, Math.min(Math.round(centerX - 216), Math.max(12, hostRect.width - 444)));
      setBubblePos((prev) =>
        prev && prev.top === nextTop && prev.left === nextLeft
          ? prev
          : { top: nextTop, left: nextLeft }
      );
    } catch {
      setBubblePos(null);
      setBubbleColorOpen(false);
      setBubbleAlignOpen(false);
    }
  };

  // 工具条隐藏时自动收起其子面板，避免下次重新出现时残留展开态
  useEffect(() => {
    if (!bubblePos) {
      setBubbleBlockTypeOpen(false);
      setBubbleColorOpen(false);
      setBubbleAlignOpen(false);
    }
  }, [bubblePos]);

  // 颜色面板打开时，点击浮动工具栏外部自动收起颜色面板（配合 handleBlur 豁免，支持取色器 HEX/RGB 输入框正常聚焦）
  useEffect(() => {
    if (!bubbleColorOpen) return;
    const onOutsideMouseDown = (e: MouseEvent) => {
      const target = e.target as globalThis.Node | null;
      if (!target) return;
      if (bubbleToolbarRef.current?.contains(target)) return;
      setBubbleColorOpen(false);
    };
    window.addEventListener('mousedown', onOutsideMouseDown, true);
    return () => window.removeEventListener('mousedown', onOutsideMouseDown, true);
  }, [bubbleColorOpen]);

  // 合并 transaction 与选区变更监听，消除每次击键/点击触发双次 detectTriggerPopup + updateBubbleToolbar
  useEffect(() => {
    if (!editor) return;
    const handleTx = ({
      transaction,
    }: {
      transaction: { docChanged: boolean; selectionSet: boolean };
    }) => {
      if (!transaction.docChanged && !transaction.selectionSet) return;
      detectTriggerPopup(editor, false, transaction.docChanged);
      updateBubbleToolbar(editor);
    };
    const handleCompositionEnd = () => {
      requestAnimationFrame(() => {
        if (!editor.isDestroyed) {
          detectTriggerPopup(editor, true, true);
        }
      });
    };
    const handleBlur = () => {
      flushSerializeRef.current();
      if (linkPopoverOpenRef.current || bubbleColorOpenRef.current) return;
      setBubblePos(null);
      setBubbleColorOpen(false);
      setBubbleAlignOpen(false);
    };
    const dom = editor.view.dom;
    editor.on('transaction', handleTx);
    editor.on('blur', handleBlur);
    dom.addEventListener('compositionend', handleCompositionEnd);
    return () => {
      editor.off('transaction', handleTx);
      editor.off('blur', handleBlur);
      dom.removeEventListener('compositionend', handleCompositionEnd);
    };
  }, [editor]);

  // 大纲点击定位至目标 blockId
  useEffect(() => {
    if (!scrollToBlockId || !containerRef.current) return;
    const el = containerRef.current.querySelector(
      `[data-block-id="${CSS.escape(scrollToBlockId.blockId)}"]`
    ) as HTMLElement | null;
    if (el) {
      el.scrollIntoView({ behavior: 'smooth', block: 'start' });
      el.classList.remove('sedge-block-highlight');
      void el.offsetWidth;
      el.classList.add('sedge-block-highlight');
    }
  }, [scrollToBlockId]);

  useEffect(() => {
    if (!hoveredBlock) {
      setBlockHandleHovered(false);
    }
  }, [hoveredBlock]);

  useEffect(() => {
    if (!editor || !hoveredBlock || (!blockHandleHovered && !blockMenuOpen)) {
      setActiveBlockHighlightRect(null);
      return;
    }
    const resolveTargetEls = () => {
      const root = editor.view.dom as HTMLElement;
      const topEl = root.children[hoveredBlock.index] as HTMLElement | undefined;
      if (!topEl) return { topEl: undefined, target: undefined };
      if (
        hoveredBlock.listItemIndex !== undefined &&
        (topEl.tagName === 'OL' || topEl.tagName === 'UL')
      ) {
        const listItems = Array.from(topEl.children).filter(
          (el): el is HTMLElement => el.tagName === 'LI'
        );
        return { topEl, target: listItems[hoveredBlock.listItemIndex] ?? topEl };
      }
      return { topEl, target: topEl };
    };
    const update = () => {
      const host = containerRef.current;
      const { topEl, target } = resolveTargetEls();
      if (!host || !topEl || !target) {
        setActiveBlockHighlightRect(null);
        return;
      }
      const hostRect = host.getBoundingClientRect();
      const topRect = topEl.getBoundingClientRect();
      const rect = target.getBoundingClientRect();
      const effectiveLeft = hoveredBlock.listItemIndex !== undefined ? Math.min(rect.left, topRect.left) : rect.left;
      const effectiveRight = Math.max(rect.right, topRect.right);
      const next = {
        top: Math.round(rect.top - hostRect.top - 2),
        left: Math.round(effectiveLeft - hostRect.left - 6),
        width: Math.round(effectiveRight - effectiveLeft + 12),
        height: Math.round(rect.height + 4),
      };
      setActiveBlockHighlightRect((prev) =>
        prev &&
        prev.top === next.top &&
        prev.left === next.left &&
        prev.width === next.width &&
        prev.height === next.height
          ? prev
          : next
      );
    };
    update();
    const rafId = window.requestAnimationFrame(update);
    editor.on('transaction', update);
    const ro = new ResizeObserver(update);
    if (containerRef.current) ro.observe(containerRef.current);
    const { target: targetEl } = resolveTargetEls();
    if (targetEl) ro.observe(targetEl);
    return () => {
      window.cancelAnimationFrame(rafId);
      editor.off('transaction', update);
      ro.disconnect();
    };
  }, [editor, hoveredBlock, blockHandleHovered, blockMenuOpen]);

  const slashCommands: SlashCommandItem[] = useMemo(() => {
    if (!editor) return [];
    const clearTrigger = () => {
      if (!triggerPopup) return;
      editor.chain().focus().deleteRange({ from: triggerPopup.from, to: triggerPopup.to }).run();
      setTriggerPopup(null);
    };
    return [
      // 基础（图标网格）
      {
        id: 'h1',
        group: 'basic',
        title: t('editor.slash.commands.h1'),
        keywords: ['h1', 'heading', 'heading 1', 'title', '标题', '一级', '一级标题'],
        icon: Heading1,
        run: () => {
          clearTrigger();
          editor.chain().focus().toggleHeading({ level: 1 }).run();
        },
      },
      {
        id: 'h2',
        group: 'basic',
        title: t('editor.slash.commands.h2'),
        keywords: ['h2', 'heading', 'heading 2', 'subtitle', '标题', '二级', '二级标题'],
        icon: Heading2,
        run: () => {
          clearTrigger();
          editor.chain().focus().toggleHeading({ level: 2 }).run();
        },
      },
      {
        id: 'h3',
        group: 'basic',
        title: t('editor.slash.commands.h3'),
        keywords: ['h3', 'heading', 'heading 3', '标题', '三级', '三级标题'],
        icon: Heading3,
        run: () => {
          clearTrigger();
          editor.chain().focus().toggleHeading({ level: 3 }).run();
        },
      },
      {
        id: 'h4',
        group: 'basic',
        title: t('editor.slash.commands.h4'),
        keywords: ['h4', 'heading', 'heading 4', '标题', '四级', '四级标题'],
        icon: Heading4,
        run: () => {
          clearTrigger();
          editor.chain().focus().toggleHeading({ level: 4 }).run();
        },
      },
      {
        id: 'h5',
        group: 'basic',
        title: t('editor.slash.commands.h5'),
        keywords: ['h5', 'heading', 'heading 5', '标题', '五级', '五级标题'],
        icon: Heading5,
        run: () => {
          clearTrigger();
          editor.chain().focus().toggleHeading({ level: 5 }).run();
        },
      },
      {
        id: 'ordered',
        group: 'basic',
        title: t('editor.slash.commands.ordered'),
        keywords: ['ol', 'ordered', 'ordered list', 'number', 'numbered', 'list', '列表', '有序', '有序列表'],
        icon: ListOrdered,
        run: () => {
          if (triggerPopup) {
            editor
              .chain()
              .focus()
              .deleteRange({ from: triggerPopup.from, to: triggerPopup.to })
              .toggleOrderedList()
              .run();
            setTriggerPopup(null);
            return;
          }
          editor.chain().focus().toggleOrderedList().run();
        },
      },
      {
        id: 'bullet',
        group: 'basic',
        title: t('editor.slash.commands.bullet'),
        keywords: ['ul', 'bullet', 'bullet list', 'unordered', 'list', '列表', '无序', '无序列表'],
        icon: List,
        run: () => {
          if (triggerPopup) {
            editor
              .chain()
              .focus()
              .deleteRange({ from: triggerPopup.from, to: triggerPopup.to })
              .toggleBulletList()
              .run();
            setTriggerPopup(null);
            return;
          }
          editor.chain().focus().toggleBulletList().run();
        },
      },
      {
        id: 'task',
        group: 'basic',
        title: t('editor.slash.commands.task'),
        keywords: ['todo', 'to-do', 'task', 'checklist', 'check', '任务', '待办', '待办列表'],
        icon: CheckSquare,
        run: () => {
          clearTrigger();
          editor.chain().focus().toggleTaskList().run();
        },
      },
      {
        id: 'code',
        group: 'basic',
        title: t('editor.slash.commands.code'),
        keywords: ['code', 'codeblock', 'code block', 'snippet', '代码', '代码块'],
        icon: CodeBlockMenuIcon,
        run: () => {
          clearTrigger();
          editor.chain().focus().toggleCodeBlock().run();
        },
      },
      {
        id: 'quote',
        group: 'basic',
        title: t('editor.slash.commands.quote'),
        keywords: ['quote', 'blockquote', '引用', '引用块'],
        icon: QuoteMenuIcon,
        run: () => {
          clearTrigger();
          editor.chain().focus().toggleBlockquote().run();
        },
      },
      {
        id: 'highlightBlock',
        group: 'basic',
        title: t('editor.slash.commands.highlightBlock'),
        keywords: ['highlight', 'callout', 'banner', 'emoji', '高亮', '高亮块', '卡片'],
        icon: HighlightBlockIcon,
        run: () => {
          clearTrigger();
          editor
            .chain()
            .focus()
            .insertContent({
              type: 'highlightBlock',
              attrs: { emoji: pickRandomHighlightEmoji(), color: 'amber' },
              content: [{ type: 'paragraph' }],
            })
            .run();
        },
      },
      {
        id: 'hr',
        group: 'basic',
        title: t('editor.slash.commands.hr'),
        keywords: ['hr', 'divider', 'line', 'separator', '分割线', '分隔线'],
        icon: DividerMenuIcon,
        run: () => {
          clearTrigger();
          editor.chain().focus().setHorizontalRule().run();
        },
      },
      {
        id: 'link',
        group: 'basic',
        title: t('editor.slash.commands.link'),
        keywords: ['link', 'hyperlink', 'url', 'href', '链接', '超链接'],
        icon: LinkMenuIcon,
        run: () => {
          const fromPos = triggerPopup ? triggerPopup.from : editor.state.selection.from;
          let top = triggerPopup ? triggerPopup.top : 0;
          let left = triggerPopup ? triggerPopup.left : 0;
          const placement: 'top' | 'bottom' = triggerPopup ? triggerPopup.placement : 'bottom';
          if (!triggerPopup && containerRef.current) {
            const hostRect = containerRef.current.getBoundingClientRect();
            const coords = editor.view.coordsAtPos(fromPos);
            top = Math.round(coords.bottom - hostRect.top + 6);
            left = Math.round(Math.max(0, coords.left - hostRect.left));
          }
          const maxLeft = containerRef.current
            ? Math.max(0, containerRef.current.getBoundingClientRect().width - 388)
            : left;
          clearTrigger();
          setSlashLinkDialog({
            from: fromPos,
            top,
            left: Math.round(Math.min(Math.max(0, left), maxLeft)),
            placement,
          });
        },
      },
      // 常用（图标 + 文字）
      {
        id: 'table',
        group: 'common',
        title: t('editor.slash.commands.table'),
        keywords: ['table', 'grid', 'spreadsheet', '表格'],
        icon: TableIcon,
        run: () => {
          clearTrigger();
          insertStandaloneTable(editor, 3, 3);
        },
      },
      {
        id: 'image',
        group: 'common',
        title: t('editor.slash.commands.image'),
        keywords: ['image', 'img', 'picture', 'photo', 'asset', '图片'],
        icon: ImagePlus,
        run: () => {
          clearTrigger();
          callbacksRef.current.onOpenAssetPicker?.((assetSubPath, fileName) => {
            insertImageBlock(assetSubPath, fileName);
          });
        },
      },
      {
        id: 'file',
        group: 'common',
        title: t('editor.slash.commands.file'),
        keywords: ['file', 'attachment', 'video', 'mp4', 'movie', 'media', 'pdf', 'zip', '视频', '文件', '附件', '视频及文件'],
        icon: Paperclip,
        run: () => {
          clearTrigger();
          fileInputRef.current?.click();
        },
      },
      {
        id: 'documentEmbed',
        group: 'common',
        title: t('editor.slash.commands.documentEmbed'),
        keywords: [
          'embed',
          'embed document',
          'document',
          'doc',
          'markdown',
          'md',
          'database',
          'db',
          'table',
          'board',
          'whiteboard',
          'mindmap',
          'mind map',
          'flowchart',
          '嵌入',
          '嵌入文档',
          '文档',
          '数据库',
          '多维表',
          '画板',
          '导图',
          '思维导图',
          '流程图',
        ],
        icon: Layers,
        run: () => {
          const anchor = triggerPopup
            ? {
                top: triggerPopup.top,
                left: triggerPopup.left,
                placement: triggerPopup.placement,
              }
            : null;
          clearTrigger();
          setEmbedPickerQuery('');
          setEmbedPickerPos(anchor);
          setEmbedPickerOpen(true);
        },
      },
      {
        id: 'columns',
        group: 'common',
        title: t('editor.slash.commands.columns'),
        keywords: ['columns', 'column', 'layout', 'grid', '分栏', '多栏', '两栏', '三栏'],
        icon: Columns2,
        run: () => {
          clearTrigger();
          setSlashColumnPicker(null);
          editor.chain().focus().insertContent(createColumnsContent(2)).run();
        },
      },
      {
        id: 'details',
        group: 'common',
        title: t('editor.slash.commands.details'),
        keywords: ['details', 'toggle', 'toggle list', 'collapse', 'accordion', '折叠', '折叠列表', '详情'],
        icon: ToggleListIcon,
        run: () => {
          clearTrigger();
          editor
            .chain()
            .focus()
            .insertContent({
              type: 'detailsBlock',
              attrs: { summary: t('details.defaultSummary'), open: true },
              content: [{ type: 'paragraph' }],
            })
            .run();
        },
      },
      {
        id: 'math',
        group: 'common',
        title: t('editor.slash.commands.math'),
        keywords: ['math', 'inline math', 'formula', 'equation', 'fx', 'latex', 'katex', 'inline', '公式', '行内公式', '数学公式'],
        icon: FormulaFxIcon,
        run: () => {
          clearTrigger();
          editor
            .chain()
            .focus()
            .insertContent({ type: 'mathBlock', attrs: { latex: '' } })
            .run();
        },
      },
      {
        id: 'displayMath',
        group: 'common',
        title: t('editor.slash.commands.displayMath'),
        keywords: ['math', 'block math', 'display', 'block', 'formula', 'equation', 'latex', 'katex', '块级公式', '公式块'],
        icon: FormulaFxIcon,
        run: () => {
          clearTrigger();
          editor
            .chain()
            .focus()
            .insertContent({ type: 'displayMathBlock', attrs: { latex: '' } })
            .run();
        },
      },
      {
        id: 'button',
        group: 'common',
        title: t('editor.slash.commands.button'),
        keywords: ['button', 'action', 'link', 'duplicate', 'copy', '按钮', '超链接', '打开超链接', '创建副本'],
        icon: MousePointerClick,
        run: () => {
          const range = triggerPopup ? { from: triggerPopup.from, to: triggerPopup.to } : null;
          openButtonDialog('link', range);
        },
      },
      {
        id: 'countdown',
        group: 'common',
        title: t('editor.slash.commands.countdown'),
        keywords: ['countdown', 'timer', 'clock', 'djs', '倒计时', '计时器', '计时'],
        icon: Timer,
        run: () => {
          clearTrigger();
          editor
            .chain()
            .focus()
            .insertContent({
              type: 'countdownBlock',
              attrs: {
                mode: 'duration',
                targetAt: null,
                durationMs: 0,
                pausedRemainingMs: null,
                color: 'blue',
                notifyOnEnd: true,
                systemNotifyOnEnd: false,
              },
            })
            .run();
        },
      },
      {
        id: 'htmlPreview',
        group: 'common',
        title: t('editor.slash.commands.htmlPreview'),
        keywords: ['html', 'htm', 'preview', 'sandbox', 'embed', 'widget', 'webpage', '网页', '预览', '沙箱', '互动'],
        icon: FileCode2,
        run: () => {
          clearTrigger();
          editor
            .chain()
            .focus()
            .insertContent([
              {
                type: 'htmlPreviewBlock',
                attrs: {
                  assetPath: '',
                  html: '',
                  title: '',
                  sizeBytes: 0,
                  height: 360,
                },
              },
              { type: 'paragraph' },
            ])
            .run();
        },
      },
      // 团队协作
      {
        id: 'dateReminder',
        group: 'collab',
        title: t('editor.slash.commands.dateReminder'),
        keywords: ['date', 'date reminder', 'reminder', 'alarm', 'clock', 'schedule', 'tx', 'rq', '日期', '提醒', '日期提醒', '闹钟', '日程'],
        icon: AlarmClock,
        run: () => {
          clearTrigger();
          editor
            .chain()
            .focus()
            .insertContent({
              type: 'dateReminder',
              attrs: {
                date: getTomorrowIsoDate(),
                hasTime: true,
                time: '09:00',
                remind: true,
                remindOffsetMinutes: 0,
                notified: false,
                autoOpen: true,
              },
            })
            .run();
        },
      },
    ];
  }, [editor, triggerPopup, t]);

  const allowedSlashCommands = useMemo(() => {
    if (!capabilities.allowedSlashIds) return slashCommands;
    return slashCommands.filter((cmd) => capabilities.allowedSlashIds!.has(cmd.id));
  }, [slashCommands, capabilities]);

  const filteredSlashItems = useMemo(() => {
    if (!triggerPopup || triggerPopup.kind !== 'slash') return [];
    const q = triggerPopup.query.trim().toLowerCase();
    if (!q) return allowedSlashCommands;
    return allowedSlashCommands.filter(
      (cmd) =>
        cmd.title.toLowerCase().includes(q) ||
        (cmd.description?.toLowerCase().includes(q) ?? false) ||
        cmd.keywords.some((k) => k.toLowerCase().includes(q))
    );
  }, [allowedSlashCommands, triggerPopup]);

  const filteredWikiItems = useMemo(() => {
    if (!triggerPopup || triggerPopup.kind !== 'wikilink') return [];
    const q = triggerPopup.query;
    return linkSuggestions
      .filter((item) => {
        if (item.relativePath === relativePath) return false;
        if (!q) return true;
        return (
          item.title.toLowerCase().includes(q) ||
          item.relativePath.toLowerCase().includes(q)
        );
      })
      .slice(0, 12);
  }, [linkSuggestions, relativePath, triggerPopup]);

  const insertDocRefItem = (item: LinkSuggestionItem) => {
    if (!editor || !triggerPopup) return;
    editor
      .chain()
      .focus()
      .deleteRange({ from: triggerPopup.from, to: triggerPopup.to })
      .insertContent([
        {
          type: 'docRef',
          attrs: {
            targetPath: item.relativePath,
            label: item.title,
            contentKind: item.contentKind,
          },
        },
        { type: 'text', text: ' ' },
      ])
      .run();
    setTriggerPopup(null);
  };

  // 处理浮层键盘上下左右/回车/Esc导航
  useEffect(() => {
    if (!triggerPopup) return;
    const activeLen =
      triggerPopup.kind === 'slash' ? filteredSlashItems.length : filteredWikiItems.length;

    const onKeyDown = (e: KeyboardEvent) => {
      if (e.isComposing || e.keyCode === 229) return;
      if (e.key === 'Escape') {
        e.preventDefault();
        setTriggerPopup(null);
        return;
      }
      if (activeLen === 0) return;
      if (triggerPopup.kind === 'slash') {
        if (
          e.key === 'ArrowDown' ||
          e.key === 'ArrowUp' ||
          e.key === 'ArrowLeft' ||
          e.key === 'ArrowRight'
        ) {
          e.preventDefault();
          const basicCount = filteredSlashItems.filter((item) => item.group === 'basic').length;
          const commonCount = filteredSlashItems.length - basicCount;
          const dir = e.key;
          slashNavByKeyboardRef.current = true;
          setSelectedIndex((i) => navigateSlashMenuIndex(i, dir, basicCount, commonCount));
          return;
        }
      } else {
        if (e.key === 'ArrowDown') {
          e.preventDefault();
          setSelectedIndex((i) => (i + 1) % activeLen);
          return;
        }
        if (e.key === 'ArrowUp') {
          e.preventDefault();
          setSelectedIndex((i) => (i - 1 + activeLen) % activeLen);
          return;
        }
      }
      if (e.key === 'Enter') {
        e.preventDefault();
        if (triggerPopup.kind === 'slash') {
          filteredSlashItems[selectedIndex]?.run();
        } else {
          const picked = filteredWikiItems[selectedIndex];
          if (picked) insertDocRefItem(picked);
        }
      }
    };
    window.addEventListener('keydown', onKeyDown, true);
    return () => window.removeEventListener('keydown', onKeyDown, true);
  }, [triggerPopup, filteredSlashItems, filteredWikiItems, selectedIndex]);

  // 顶层块级重排事务辅助函数（全部通过 ProseMirror Transaction 原子执行，完美支持 Ctrl+Z）
  const moveTopLevelBlock = (fromIdx: number, toIdx: number) => {
    if (!editor || fromIdx === toIdx || fromIdx < 0) return;
    const doc = editor.state.doc;
    const total = doc.childCount;
    if (fromIdx >= total || toIdx < 0 || toIdx >= total) return;

    const nodes: typeof doc.firstChild[] = [];
    for (let i = 0; i < total; i += 1) {
      nodes.push(doc.child(i));
    }
    const [moved] = nodes.splice(fromIdx, 1);
    if (!moved) return;
    nodes.splice(toIdx, 0, moved);

    const tr = editor.state.tr.replaceWith(
      0,
      doc.content.size,
      nodes.filter((n): n is NonNullable<typeof n> => n !== null)
    );
    editor.view.dispatch(tr);
    setHoveredBlock(null);
    setBlockMenuOpen(false);
  };

  // 单个列表项重排事务：支持在原列表内重排，或拖出为独立顶层列表块（原子支持 Ctrl+Z）
  const moveListItem = (
    listIdx: number,
    itemIdx: number,
    destination:
      | { readonly kind: 'within-list'; readonly insertBeforeItemIdx: number }
      | { readonly kind: 'top-level'; readonly insertBeforeTopIdx: number }
  ) => {
    if (!editor) return;
    const doc = editor.state.doc;
    if (listIdx < 0 || listIdx >= doc.childCount) return;
    const listNode = doc.child(listIdx);
    if (!LIST_BLOCK_TYPES.has(listNode.type.name) || itemIdx < 0 || itemIdx >= listNode.childCount) {
      return;
    }

    if (destination.kind === 'within-list') {
      const { insertBeforeItemIdx } = destination;
      if (insertBeforeItemIdx === itemIdx || insertBeforeItemIdx === itemIdx + 1) return;
      const items: PMNode[] = [];
      for (let j = 0; j < listNode.childCount; j += 1) {
        items.push(listNode.child(j));
      }
      const [moved] = items.splice(itemIdx, 1);
      if (!moved) return;
      const toItemIdx = insertBeforeItemIdx > itemIdx ? insertBeforeItemIdx - 1 : insertBeforeItemIdx;
      items.splice(Math.max(0, Math.min(toItemIdx, items.length)), 0, moved);
      let listStart = 0;
      for (let i = 0; i < listIdx; i += 1) { listStart += doc.child(i).nodeSize; }
      const tr = editor.state.tr.replaceWith(
        listStart,
        listStart + listNode.nodeSize,
        listNode.copy(Fragment.from(items))
      );
      editor.view.dispatch(tr);
      setHoveredBlock(null);
      setBlockMenuOpen(false);
      return;
    }

    if (listNode.childCount <= 1) {
      const toIdx =
        destination.insertBeforeTopIdx > listIdx
          ? destination.insertBeforeTopIdx - 1
          : destination.insertBeforeTopIdx;
      moveTopLevelBlock(listIdx, toIdx);
      return;
    }

    const remainingItems: PMNode[] = [];
    for (let j = 0; j < listNode.childCount; j += 1) {
      if (j !== itemIdx) remainingItems.push(listNode.child(j));
    }
    const movedItem = listNode.child(itemIdx);
    const remainingList = listNode.copy(Fragment.from(remainingItems));
    const movedList = listNode.type.create({ ...listNode.attrs, blockId: null }, [movedItem]);
    const nodes: PMNode[] = [];
    for (let i = 0; i < doc.childCount; i += 1) {
      nodes.push(i === listIdx ? remainingList : doc.child(i));
    }
    const safeInsertIdx = Math.max(0, Math.min(destination.insertBeforeTopIdx, nodes.length));
    nodes.splice(safeInsertIdx, 0, movedList);
    const tr = editor.state.tr.replaceWith(0, doc.content.size, nodes);
    editor.view.dispatch(tr);
    setHoveredBlock(null);
    setBlockMenuOpen(false);
  };

  const getTopLevelBlockRange = (idx: number) => {
    if (!editor) return null;
    const doc = editor.state.doc;
    if (idx < 0 || idx >= doc.childCount) return null;
    let start = 0;
    for (let i = 0; i < idx; i += 1) {
      start += doc.child(i).nodeSize;
    }
    const node = doc.child(idx);
    return { start, end: start + node.nodeSize, node };
  };

  const getBlockTargetRange = (idx: number, listItemIdx?: number) => {
    const top = getTopLevelBlockRange(idx);
    if (!top) return null;
    if (
      listItemIdx !== undefined &&
      LIST_BLOCK_TYPES.has(top.node.type.name) &&
      listItemIdx >= 0 &&
      listItemIdx < top.node.childCount
    ) {
      let itemStart = top.start + 1;
      for (let j = 0; j < listItemIdx; j += 1) {
        itemStart += top.node.child(j).nodeSize;
      }
      const itemNode = top.node.child(listItemIdx);
      return {
        start: itemStart,
        end: itemStart + itemNode.nodeSize,
        node: itemNode,
        isListItem: true as const,
        listNode: top.node,
        listStart: top.start,
        listEnd: top.end,
        listItemIndex: listItemIdx,
        listItemCount: top.node.childCount,
      };
    }
    return {
      start: top.start,
      end: top.end,
      node: top.node,
      isListItem: false as const,
      listNode: null,
      listStart: top.start,
      listEnd: top.end,
      listItemIndex: undefined,
      listItemCount: 0,
    };
  };

  const duplicateTopLevelBlock = (idx: number, listItemIdx?: number) => {
    if (!editor) return;
    const target = getBlockTargetRange(idx, listItemIdx);
    if (!target) return;
    const cloned = target.node.toJSON() as Record<string, unknown>;
    if (cloned.attrs && typeof cloned.attrs === 'object') {
      cloned.attrs = { ...(cloned.attrs as Record<string, unknown>), blockId: null };
    }
    editor.chain().focus().insertContentAt(target.end, cloned).run();
    setBlockMenuOpen(false);
  };

  const closeBlockMenu = () => {
    setBlockMenuOpen(false);
    setBlockSubmenu(null);
  };

  const getBlockStyleMeta = (idx: number): { id: string; badge: React.ReactNode; label: string } => {
    const info = getTopLevelBlockRange(idx);
    if (!info) return { id: 'paragraph', badge: 'T', label: t('editor.blockTypes.paragraph') };
    const { node } = info;
    const iconCls = 'h-3.5 w-3.5 shrink-0';
    switch (node.type.name) {
      case 'heading': {
        const lvl = Number(node.attrs.level ?? 1);
        return { id: `h${lvl}`, badge: `H${lvl}`, label: t('editor.blockTypes.headingLevel', { level: lvl }) };
      }
      case 'orderedList':
        return { id: 'orderedList', badge: <ListOrdered className={iconCls} strokeWidth={2} />, label: t('editor.blockTypes.orderedList') };
      case 'bulletList':
        return { id: 'bulletList', badge: <List className={iconCls} strokeWidth={2} />, label: t('editor.blockTypes.bulletList') };
      case 'taskList':
        return { id: 'taskList', badge: <CheckSquare className={iconCls} strokeWidth={2} />, label: t('editor.blockTypes.taskList') };
      case 'codeBlock':
        return { id: 'codeBlock', badge: <CodeBlockMenuIcon className={iconCls} />, label: t('editor.blockTypes.codeBlock') };
      case 'blockquote':
        return { id: 'blockquote', badge: <QuoteMenuIcon className={iconCls} />, label: t('editor.blockTypes.blockquote') };
      case 'callout':
        return { id: 'callout', badge: <HighlightBlockIcon className={iconCls} />, label: t('editor.blockTypes.callout') };
      case 'highlightBlock':
        return { id: 'highlightBlock', badge: <HighlightBlockIcon className={iconCls} />, label: t('editor.blockTypes.highlightBlock') };
      case 'table':
        return { id: 'table', badge: <TableIcon className={iconCls} strokeWidth={2} />, label: t('editor.blockTypes.table') };
      case 'sedgeImage':
        return { id: 'sedgeImage', badge: <ImageIcon className={iconCls} strokeWidth={2} />, label: t('editor.blockTypes.image') };
      case 'sedgeVideo':
        return { id: 'sedgeVideo', badge: <Paperclip className={iconCls} strokeWidth={2} />, label: t('editor.blockTypes.video') };
      case 'sedgeFile':
        return { id: 'sedgeFile', badge: <Paperclip className={iconCls} strokeWidth={2} />, label: t('editor.blockTypes.file') };
      case 'columns':
        return { id: 'columns', badge: <Columns2 className={iconCls} strokeWidth={2} />, label: t('editor.blockTypes.columns') };
      case 'detailsBlock':
        return { id: 'detailsBlock', badge: <ToggleListIcon className={iconCls} strokeWidth={2} />, label: t('editor.blockTypes.detailsBlock') };
      case 'mathBlock':
      case 'displayMathBlock':
        return { id: 'mathBlock', badge: <FormulaFxIcon className={iconCls} strokeWidth={2} />, label: t('editor.blockTypes.math') };
      case 'frontmatterBlock':
        return { id: 'frontmatterBlock', badge: 'Y', label: t('editor.blockTypes.frontmatter') };
      case 'rawMarkdownBlock':
        return { id: 'rawMarkdownBlock', badge: '<>', label: t('editor.blockTypes.rawMarkdown') };
      case 'actionButton':
        return { id: 'actionButton', badge: <MousePointerClick className={iconCls} strokeWidth={2} />, label: t('editor.blockTypes.actionButton') };
      case 'countdownBlock':
        return { id: 'countdownBlock', badge: <Timer className={iconCls} strokeWidth={2} />, label: t('editor.blockTypes.countdown') };
      case 'htmlPreviewBlock':
        return { id: 'htmlPreviewBlock', badge: <FileCode2 className={iconCls} strokeWidth={2} />, label: t('editor.blockTypes.html') };
      case 'documentEmbed': {
        const rawKind = node.attrs.contentKind;
        const targetPath = String(node.attrs.targetPath ?? '');
        const kind: ContentKind =
          rawKind === 'document' ||
          rawKind === 'markdown' ||
          rawKind === 'database' ||
          rawKind === 'board' ||
          rawKind === 'mindmap'
            ? rawKind
            : (targetPath ? inferContentKindFromPath(targetPath) : null) ?? 'document';
        return {
          id: 'documentEmbed',
          badge: <EmbedKindIcon kind={kind} className={iconCls} />,
          label: t('editor.blockTypes.embedKind', { kind: getContentKindLabel(kind) }),
        };
      }
      case 'horizontalRule':
        return { id: 'hr', badge: <DividerMenuIcon className={iconCls} />, label: t('editor.blockTypes.hr') };
      default:
        return { id: 'paragraph', badge: 'T', label: t('editor.blockTypes.paragraph') };
    }
  };

  const focusTopLevelBlock = (idx: number, listItemIdx?: number): boolean => {
    if (!editor) return false;
    const target = getBlockTargetRange(idx, listItemIdx);
    if (!target) return false;
    const anchorPos = Math.min(target.start + 1, editor.state.doc.content.size);
    if (target.isListItem) {
      const resolved = TextSelection.near(editor.state.doc.resolve(anchorPos));
      editor.chain().setTextSelection(resolved.from).focus().run();
      return true;
    }
    editor.chain().setTextSelection(anchorPos).focus().run();
    return true;
  };

  const openQuickInsertForBlock = (idx: number, anchorEl?: HTMLElement | null): void => {
    if (!editor || !containerRef.current) return;
    const info = getTopLevelBlockRange(idx);
    if (!info) return;
    const innerPos = Math.min(info.start + 1, editor.state.doc.content.size);
    editor.chain().setTextSelection(innerPos).focus().run();
    setBlockMenuOpen(false);
    setBlockSubmenu(null);
    const hostEl = containerRef.current;
    const hostRect = hostEl.getBoundingClientRect();
    let anchorRect: { left: number; right: number; top: number; bottom: number };
    if (anchorEl) {
      anchorRect = anchorEl.getBoundingClientRect();
    } else {
      try {
        const c = editor.view.coordsAtPos(innerPos);
        anchorRect = { left: c.left, right: c.left, top: c.top, bottom: c.bottom };
      } catch {
        return;
      }
    }
    const vpRect = scrollViewportRef.current?.getBoundingClientRect() ?? hostRect;
    const spaceBelow = vpRect.bottom - anchorRect.top - 12;
    const spaceAbove = anchorRect.bottom - vpRect.top - 12;
    const placement: 'top' | 'bottom' =
      spaceBelow < 288 && spaceAbove > spaceBelow ? 'top' : 'bottom';
    const maxHeight = Math.max(
      120,
      Math.min(288, Math.floor(placement === 'top' ? spaceAbove : spaceBelow))
    );
    const popupTop = anchorEl
      ? placement === 'top'
        ? anchorRect.bottom - hostRect.top
        : anchorRect.top - hostRect.top
      : placement === 'top'
        ? anchorRect.top - hostRect.top - 4
        : anchorRect.bottom - hostRect.top + 4;
    const preferredLeft = anchorEl
      ? anchorRect.right - hostRect.left + 6
      : anchorRect.left - hostRect.left;
    const popupLeft = Math.max(
      8,
      Math.min(preferredLeft, Math.max(8, hostRect.width - 288))
    );
    setTriggerPopup({
      kind: 'slash',
      from: innerPos,
      to: innerPos,
      query: '',
      top: popupTop,
      left: popupLeft,
      placement,
      maxHeight,
    });
    setSelectedIndex(0);
  };

  const convertHoveredBlockTo = (
    idx: number,
    target:
      | 'paragraph'
      | 'h1'
      | 'h2'
      | 'h3'
      | 'h4'
      | 'h5'
      | 'orderedList'
      | 'bulletList'
      | 'taskList'
      | 'codeBlock'
      | 'blockquote'
      | 'highlightBlock',
    listItemIdx?: number
  ) => {
    if (!editor || !editor.isEditable) return;
    const info = getBlockTargetRange(idx, listItemIdx);
    if (!info) return;
    focusTopLevelBlock(idx, listItemIdx);

    if (info.isListItem) {
      const itemTypeName = info.listNode.type.name === 'taskList' ? 'taskItem' : 'listItem';
      const currentListType = info.listNode.type.name;
      const chain = editor.chain().focus();
      switch (target) {
        case 'paragraph':
          chain.liftListItem(itemTypeName).setParagraph().run();
          break;
        case 'h1':
          chain.liftListItem(itemTypeName).setHeading({ level: 1 }).run();
          break;
        case 'h2':
          chain.liftListItem(itemTypeName).setHeading({ level: 2 }).run();
          break;
        case 'h3':
          chain.liftListItem(itemTypeName).setHeading({ level: 3 }).run();
          break;
        case 'h4':
          chain.liftListItem(itemTypeName).setHeading({ level: 4 }).run();
          break;
        case 'h5':
          chain.liftListItem(itemTypeName).setHeading({ level: 5 }).run();
          break;
        case 'orderedList':
          if (currentListType === 'orderedList') {
            chain.liftListItem(itemTypeName).run();
          } else {
            chain.liftListItem(itemTypeName).toggleOrderedList().run();
          }
          break;
        case 'bulletList':
          if (currentListType === 'bulletList') {
            chain.liftListItem(itemTypeName).run();
          } else {
            chain.liftListItem(itemTypeName).toggleBulletList().run();
          }
          break;
        case 'taskList':
          if (currentListType === 'taskList') {
            chain.liftListItem(itemTypeName).run();
          } else {
            chain.liftListItem(itemTypeName).toggleTaskList().run();
          }
          break;
        case 'codeBlock':
          chain.liftListItem(itemTypeName).toggleCodeBlock().run();
          break;
        case 'blockquote':
          chain.liftListItem(itemTypeName).toggleBlockquote().run();
          break;
        case 'highlightBlock': {
          const text = info.node.textContent;
          const innerParagraph = text
            ? { type: 'paragraph', content: [{ type: 'text', text }] }
            : { type: 'paragraph' };
          editor.chain().focus().liftListItem(itemTypeName).run();
          const { $from } = editor.state.selection;
          if ($from.depth >= 1) {
            const from = $from.before(1);
            const to = $from.after(1);
            editor
              .chain()
              .focus()
              .insertContentAt(
                { from, to },
                {
                  type: 'highlightBlock',
                  attrs: { emoji: pickRandomHighlightEmoji(), color: 'amber' },
                  content: [innerParagraph],
                }
              )
              .setTextSelection(Math.min(from + 2, editor.state.doc.content.size))
              .run();
          }
          break;
        }
      }
      setHoveredBlock(null);
      closeBlockMenu();
      return;
    }

    const chain = editor.chain().focus();
    switch (target) {
      case 'paragraph':
        chain.setParagraph().run();
        break;
      case 'h1':
        chain.setHeading({ level: 1 }).run();
        break;
      case 'h2':
        chain.setHeading({ level: 2 }).run();
        break;
      case 'h3':
        chain.setHeading({ level: 3 }).run();
        break;
      case 'h4':
        chain.setHeading({ level: 4 }).run();
        break;
      case 'h5':
        chain.setHeading({ level: 5 }).run();
        break;
      case 'orderedList':
        chain.toggleOrderedList().run();
        break;
      case 'bulletList':
        chain.toggleBulletList().run();
        break;
      case 'taskList':
        chain.toggleTaskList().run();
        break;
      case 'codeBlock':
        chain.toggleCodeBlock().run();
        break;
      case 'blockquote':
        chain.toggleBlockquote().run();
        break;
      case 'highlightBlock': {
        if (info.node.type.name === 'highlightBlock') {
          const innerContent = info.node.content.toJSON();
          editor
            .chain()
            .focus()
            .insertContentAt(
              { from: info.start, to: info.end },
              Array.isArray(innerContent) && innerContent.length > 0
                ? innerContent
                : [{ type: 'paragraph' }]
            )
            .run();
        } else {
          const text = info.node.textContent;
          const innerParagraph = text
            ? { type: 'paragraph', content: [{ type: 'text', text }] }
            : { type: 'paragraph' };
          editor
            .chain()
            .focus()
            .insertContentAt(
              { from: info.start, to: info.end },
              {
                type: 'highlightBlock',
                attrs: { emoji: pickRandomHighlightEmoji(), color: 'amber' },
                content: [innerParagraph],
              }
            )
            .setTextSelection(Math.min(info.start + 2, editor.state.doc.content.size))
            .run();
        }
        break;
      }
    }
    closeBlockMenu();
  };

  const isTypingInColorPickerInput = (): boolean => {
    if (typeof document === 'undefined') return false;
    const active = document.activeElement;
    return (
      active instanceof HTMLInputElement &&
      Boolean(active.closest('[data-color-picker-panel="true"]'))
    );
  };

  const applyHoveredBlockColor = (
    idx: number,
    colorValue: string,
    closeMenu = true,
    listItemIdx?: number
  ) => {
    if (!editor || !editor.isEditable) return;
    const info = getBlockTargetRange(idx, listItemIdx);
    if (!info) return;
    const from = Math.min(info.start + 1, editor.state.doc.content.size);
    const to = Math.max(from, info.end - 1);
    const chain = isTypingInColorPickerInput()
      ? editor.chain().setTextSelection({ from, to })
      : editor.chain().focus().setTextSelection({ from, to });
    if (colorValue) {
      chain.setColor(colorValue).run();
    } else {
      chain.unsetColor().run();
    }
    if (closeMenu) closeBlockMenu();
  };

  const applyHoveredBlockBgColor = (
    idx: number,
    bgValue: string,
    closeMenu = true,
    listItemIdx?: number
  ) => {
    if (!editor || !editor.isEditable) return;
    const info = getBlockTargetRange(idx, listItemIdx);
    if (!info) return;
    const from = Math.min(info.start + 1, editor.state.doc.content.size);
    const to = Math.max(from, info.end - 1);
    const chain = isTypingInColorPickerInput()
      ? editor.chain().setTextSelection({ from, to })
      : editor.chain().focus().setTextSelection({ from, to });
    if (bgValue) {
      chain.setHighlight({ color: bgValue }).run();
    } else {
      chain.unsetHighlight().run();
    }
    if (closeMenu) closeBlockMenu();
  };

  const resetHoveredBlockColors = (idx: number, listItemIdx?: number) => {
    if (!editor || !editor.isEditable) return;
    const info = getBlockTargetRange(idx, listItemIdx);
    if (!info) return;
    const from = Math.min(info.start + 1, editor.state.doc.content.size);
    const to = Math.max(from, info.end - 1);
    editor.chain().focus().setTextSelection({ from, to }).unsetColor().unsetHighlight().run();
    closeBlockMenu();
  };

  const copyHoveredBlock = (idx: number, listItemIdx?: number) => {
    const info = getBlockTargetRange(idx, listItemIdx);
    if (!info) return;
    const text = info.node.textContent;
    if (text) {
      void navigator.clipboard?.writeText(text).catch(() => {
        document.execCommand('copy');
      });
    }
    closeBlockMenu();
  };

  const cutHoveredBlock = (idx: number, listItemIdx?: number) => {
    if (!editor || !editor.isEditable) return;
    const info = getBlockTargetRange(idx, listItemIdx);
    if (!info) return;
    const text = info.node.textContent;
    if (text) {
      void navigator.clipboard?.writeText(text).catch(() => {
        document.execCommand('copy');
      });
    }
    if (info.isListItem && info.listItemCount > 1) {
      editor.chain().focus().deleteRange({ from: info.start, to: info.end }).run();
    } else if (editor.state.doc.childCount <= 1) {
      editor.chain().focus().clearContent().run();
    } else {
      editor.chain().focus().deleteRange({ from: info.listStart, to: info.listEnd }).run();
    }
    setHoveredBlock(null);
    closeBlockMenu();
  };

  const insertBlockBelow = (
    idx: number,
    kind:
      | 'paragraph'
      | 'h2'
      | 'bulletList'
      | 'taskList'
      | 'codeBlock'
      | 'table'
      | 'hr'
      | 'highlightBlock',
    listItemIdx?: number
  ) => {
    if (!editor || !editor.isEditable) return;
    const info = getBlockTargetRange(idx, listItemIdx);
    if (!info) return;
    let insertPos = info.listEnd;
    if (info.isListItem && info.listItemIndex < info.listItemCount - 1) {
      // 在列表中间某一项下方插入顶层块时，先在该项后拆开列表再插入
      const splitTr = editor.state.tr.split(info.end, 1);
      editor.view.dispatch(splitTr);
      insertPos = info.end + 1;
    }
    if (kind === 'table') {
      editor
        .chain()
        .focus()
        .insertContentAt(insertPos, { type: 'paragraph' })
        .setTextSelection(insertPos + 1)
        .insertTable({ rows: 3, cols: 3, withHeaderRow: false })
        .run();
      closeBlockMenu();
      return;
    }
    let content: Record<string, unknown>;
    switch (kind) {
      case 'h2':
        content = { type: 'heading', attrs: { level: 2 } };
        break;
      case 'bulletList':
        content = {
          type: 'bulletList',
          content: [{ type: 'listItem', content: [{ type: 'paragraph' }] }],
        };
        break;
      case 'taskList':
        content = {
          type: 'taskList',
          content: [{ type: 'taskItem', attrs: { checked: false }, content: [{ type: 'paragraph' }] }],
        };
        break;
      case 'codeBlock':
        content = { type: 'codeBlock', attrs: { language: 'typescript' } };
        break;
      case 'hr':
        content = { type: 'horizontalRule' };
        break;
      case 'highlightBlock':
        content = {
          type: 'highlightBlock',
          attrs: { emoji: pickRandomHighlightEmoji(), color: 'amber' },
          content: [{ type: 'paragraph' }],
        };
        break;
      default:
        content = { type: 'paragraph' };
        break;
    }
    editor
      .chain()
      .insertContentAt(insertPos, content)
      .setTextSelection(Math.min(insertPos + 1, editor.state.doc.content.size))
      .focus()
      .run();
    closeBlockMenu();
  };

  const handleBlankAreaClick = () => {
    if (!editor || !editor.isEditable) return;
    const lastChild = editor.state.doc.lastChild;
    if (lastChild && lastChild.type.name === 'paragraph' && lastChild.content.size === 0) {
      editor.chain().focus('end').run();
      return;
    }
    const endPos = editor.state.doc.content.size;
    editor
      .chain()
      .insertContentAt(endPos, { type: 'paragraph' })
      .setTextSelection(endPos + 1)
      .focus()
      .run();
  };

  const deleteTopLevelBlock = (idx: number, listItemIdx?: number) => {
    if (!editor) return;
    const info = getBlockTargetRange(idx, listItemIdx);
    if (!info) return;
    if (info.isListItem && info.listItemCount > 1) {
      editor.chain().focus().deleteRange({ from: info.start, to: info.end }).run();
      setHoveredBlock(null);
      closeBlockMenu();
      return;
    }
    const doc = editor.state.doc;
    if (doc.childCount <= 1) {
      editor.chain().focus().clearContent().run();
      setHoveredBlock(null);
      closeBlockMenu();
      return;
    }
    editor.chain().focus().deleteRange({ from: info.listStart, to: info.listEnd }).run();
    setHoveredBlock(null);
    closeBlockMenu();
  };

  // 点击面板外部或按 Esc 时关闭左侧块操作面板
  useEffect(() => {
    if (!blockMenuOpen) return;
    const handleMouseDown = (e: MouseEvent) => {
      if (blockMenuRef.current && blockMenuRef.current.contains(e.target as Node)) {
        return;
      }
      setBlockMenuOpen(false);
      setBlockSubmenu(null);
    };
    const handleKeyDown = (e: KeyboardEvent) => {
      if (e.key === 'Escape') {
        setBlockMenuOpen(false);
        setBlockSubmenu(null);
      }
    };
    window.addEventListener('mousedown', handleMouseDown, true);
    window.addEventListener('keydown', handleKeyDown);
    return () => {
      window.removeEventListener('mousedown', handleMouseDown, true);
      window.removeEventListener('keydown', handleKeyDown);
    };
  }, [blockMenuOpen]);

  // 关闭编辑区自定义右键菜单
  useEffect(() => {
    if (!ctxMenu) return;
    const close = () => {
      setCtxMenu(null);
      setActiveSubmenu(null);
    };
    const onKeyDown = (e: KeyboardEvent) => {
      if (e.key === 'Escape') close();
    };
    window.addEventListener('mousedown', close);
    window.addEventListener('keydown', onKeyDown);
    window.addEventListener('scroll', close, true);
    return () => {
      window.removeEventListener('mousedown', close);
      window.removeEventListener('keydown', onKeyDown);
      window.removeEventListener('scroll', close, true);
    };
  }, [ctxMenu]);

  const closeCtxMenu = () => {
    setCtxMenu(null);
    setActiveSubmenu(null);
  };

  const getCurrentTopLevelBlockIndex = (): number => {
    if (!editor) return -1;
    const { $from } = editor.state.selection;
    if ($from.depth >= 1) {
      return $from.index(0);
    }
    return Math.min(Math.max(0, $from.index(0)), Math.max(0, editor.state.doc.childCount - 1));
  };

  const handleEditorContextMenu = (e: React.MouseEvent<HTMLDivElement>) => {
    if (!editor || editor.isDestroyed) return;
    e.preventDefault();
    e.stopPropagation();
    const targetEl = e.target as HTMLElement | null;
    // 在左侧块操作手柄或已展开的块操作面板内右键时，不叠加弹出编辑器右键菜单
    if (targetEl?.closest('[data-block-menu-root="true"]')) {
      e.stopPropagation();
      return;
    }
    // 打开右键菜单前先关闭左侧块操作面板与斜杠弹层，避免两个面板重叠
    setBlockMenuOpen(false);
    setBlockSubmenu(null);
    setTriggerPopup(null);
    const clickedCell = targetEl?.closest('td, th');
    const sel = editor.state.selection as typeof editor.state.selection & {
      $anchorCell?: { pos: number };
      $headCell?: { pos: number };
    };
    const isMultiCell = Boolean(
      sel.$anchorCell && sel.$headCell && sel.$anchorCell.pos !== sel.$headCell.pos
    );
    // 右键直接点击单元格且当前无多单元格或文本选区时，自动定位光标到该单元格以便行/列操作准确生效
    if (clickedCell && !isMultiCell && editor.state.selection.empty && editor.isEditable) {
      const posInfo = editor.view.posAtCoords({ left: e.clientX, top: e.clientY });
      if (posInfo && typeof posInfo.pos === 'number') {
        try {
          editor.commands.setTextSelection(posInfo.pos);
        } catch {
          // ignore non-text pos
        }
      }
    }
    const { from, to, empty } = editor.state.selection;
    const domSelectedText = window.getSelection()?.toString() ?? '';
    const hasSelection =
      !empty ||
      editor.state.doc.textBetween(from, to).length > 0 ||
      domSelectedText.length > 0;
    const blockIndex = getCurrentTopLevelBlockIndex();
    const blockCount = editor.state.doc.childCount;
    const inTable = Boolean(clickedCell) || editor.isActive('table');

    const menuWidth = 232;
    const menuHeight = inTable ? (hasSelection ? 500 : 450) : 400;
    const x = Math.min(e.clientX, Math.max(8, window.innerWidth - menuWidth - 12));
    const y = Math.min(e.clientY, Math.max(8, window.innerHeight - menuHeight - 12));

    setActiveSubmenu(null);
    setCtxMenu({
      x,
      y,
      hasSelection,
      canPaste: editor.isEditable,
      blockIndex,
      blockCount,
      isInTable: inTable,
    });
  };

  const handleCtxCopy = () => {
    if (!editor) return;
    const { from, to } = editor.state.selection;
    const text =
      editor.state.doc.textBetween(from, to, '\n') ||
      window.getSelection()?.toString() ||
      '';
    editor.commands.focus();
    const copied = typeof document.execCommand === 'function' && document.execCommand('copy');
    if (!copied && text) {
      void navigator.clipboard?.writeText(text);
    }
    closeCtxMenu();
  };

  const handleCtxCut = () => {
    if (!editor || !editor.isEditable) return;
    const { from, to, empty } = editor.state.selection;
    const text =
      editor.state.doc.textBetween(from, to, '\n') ||
      window.getSelection()?.toString() ||
      '';
    editor.commands.focus();
    const copied = typeof document.execCommand === 'function' && document.execCommand('copy');
    if (!copied && text) {
      void navigator.clipboard?.writeText(text);
    }
    if (!empty) {
      editor.chain().focus().deleteSelection().run();
    }
    closeCtxMenu();
  };

  const handleCtxDelete = () => {
    if (!editor || !editor.isEditable || !ctxMenu) return;
    const { empty } = editor.state.selection;
    const targetBlockIdx = ctxMenu.blockIndex;
    closeCtxMenu();
    if (!empty) {
      editor.chain().focus().deleteSelection().run();
    } else if (targetBlockIdx >= 0) {
      deleteTopLevelBlock(targetBlockIdx);
    }
  };

  const insertPlainTextLines = (rawText: string, parseRich = false) => {
    if (!editor || !editor.isEditable) return;
    const cleaned = normalizePastedText(rawText);
    if (!cleaned) return;
    const lines = cleaned.split('\n');
    const buildLineNodes = (line: string) => {
      if (!parseRich || !line.includes('$')) {
        return line ? [{ type: 'text', text: line }] : [];
      }
      return splitTextWithLatexDelimiters(line).map((seg) =>
        seg.type === 'math'
          ? { type: 'mathBlock', attrs: { latex: seg.latex } }
          : { type: 'text', text: seg.value }
      );
    };
    const hasTask = parseRich && lines.some((l) => parseMarkdownTaskLine(l) !== null);
    if (!hasTask && lines.length === 1) {
      const nodes = buildLineNodes(lines[0]!);
      if (nodes.length > 0) {
        editor.chain().focus().insertContent(nodes).run();
      }
      return;
    }
    const blocks: Array<Record<string, unknown>> = [];
    let taskBuf: Array<Record<string, unknown>> = [];
    const flushTasks = () => {
      if (taskBuf.length > 0) {
        blocks.push({ type: 'taskList', content: taskBuf });
        taskBuf = [];
      }
    };
    for (const line of lines) {
      const task = parseRich ? parseMarkdownTaskLine(line) : null;
      if (task) {
        taskBuf.push({
          type: 'taskItem',
          attrs: { checked: task.checked },
          content: [{ type: 'paragraph', content: buildLineNodes(task.text) }],
        });
      } else {
        flushTasks();
        blocks.push({
          type: 'paragraph',
          content: buildLineNodes(line),
        });
      }
    }
    flushTasks();
    editor.chain().focus().insertContent(blocks).run();
  };

  const handleCtxPaste = async () => {
    closeCtxMenu();
    if (!editor || !editor.isEditable) return;
    try {
      const rich = await readClipboardRich();
      const imageFiles = rich.imageFiles ?? [];
      const htmlContent = rich.html ?? '';
      const plainContent = rich.text ?? '';

      const tsvTableHtml = plainContent ? parseTsvToHtmlTable(plainContent) : null;
      if (
        imageFiles.length > 0 &&
        (tsvTableHtml || /<table\b/i.test(htmlContent))
      ) {
        if (tsvTableHtml && (!/<table\b/i.test(htmlContent) || htmlContent.includes('data-lark-html-role') || htmlContent.includes('lark-doc'))) {
          editor.chain().focus().insertContent(tsvTableHtml).run();
          return;
        }
      } else if (imageFiles.length > 0) {
        void uploadHandlerRef.current(imageFiles);
        return;
      }
      if (htmlContent.trim()) {
        const cleanedHtml = normalizePastedHtml(htmlContent);
        if (cleanedHtml.trim()) {
          editor.chain().focus().insertContent(cleanedHtml).run();
          return;
        }
      }
      if (tsvTableHtml) {
        editor.chain().focus().insertContent(tsvTableHtml).run();
        return;
      }
      if (plainContent) {
        insertPlainTextLines(plainContent, true);
        return;
      }
      const text = await readClipboardText();
      insertPlainTextLines(text, true);
    } catch {
      try {
        const text = await readClipboardText();
        insertPlainTextLines(text, true);
      } catch {
        editor.commands.focus();
        document.execCommand('paste');
      }
    }
  };

  const handleCtxPastePlainText = async () => {
    closeCtxMenu();
    if (!editor || !editor.isEditable) return;
    try {
      const text = await readClipboardText();
      insertPlainTextLines(text);
    } catch {
      editor.commands.focus();
      document.execCommand('paste');
    }
  };

  const handleCtxSelectAll = () => {
    closeCtxMenu();
    editor?.chain().focus().selectAll().run();
  };

  // 格式刷：采集当前格式、在目标选区鼠标抬起时一键套用，Esc 取消
  const captureCurrentFormat = () => {
    if (!editor || !editor.isEditable) return;
    if (formatPainterRef.current) {
      setFormatPainterStyle(null);
      return;
    }
    const rawColor = editor.getAttributes('textStyle').color;
    const rawHighlight = editor.getAttributes('highlight').color;
    const rawAlign = editor.isActive('heading')
      ? editor.getAttributes('heading').textAlign
      : editor.getAttributes('paragraph').textAlign;
    const textAlign: 'left' | 'center' | 'right' | 'justify' | null =
      rawAlign === 'center' || rawAlign === 'right' || rawAlign === 'justify' ? rawAlign : null;
    setFormatPainterStyle({
      bold: editor.isActive('bold'),
      italic: editor.isActive('italic'),
      underline: editor.isActive('underline'),
      strike: editor.isActive('strike'),
      code: editor.isActive('code'),
      color: typeof rawColor === 'string' && rawColor ? rawColor : null,
      highlight: typeof rawHighlight === 'string' && rawHighlight ? rawHighlight : null,
      textAlign,
    });
  };

  useEffect(() => {
    if (!editor || !formatPainterStyle) return;
    const dom = editor.view.dom;
    const prevCursor = dom.style.cursor;
    dom.style.cursor = 'copy';

    const onMouseUp = () => {
      const style = formatPainterRef.current;
      if (!style || editor.isDestroyed || !editor.isEditable) return;
      const { from, to, empty } = editor.state.selection;
      if (empty || from === to) return;
      window.requestAnimationFrame(() => {
        if (editor.isDestroyed) return;
        const chain = editor.chain().focus();
        chain.unsetBold().unsetItalic().unsetUnderline().unsetStrike().unsetCode().unsetColor().unsetHighlight();
        if (style.bold) chain.setBold();
        if (style.italic) chain.setItalic();
        if (style.underline) chain.setUnderline();
        if (style.strike) chain.setStrike();
        if (style.code) chain.setCode();
        if (style.color) chain.setColor(style.color);
        if (style.highlight) chain.setHighlight({ color: style.highlight });
        if (editor.isActive('heading')) {
          chain.updateAttributes('heading', { textAlign: style.textAlign });
        } else {
          chain.updateAttributes('paragraph', { textAlign: style.textAlign });
        }
        chain.run();
        setFormatPainterStyle(null);
      });
    };

    const onKeyDown = (e: KeyboardEvent) => {
      if (e.key === 'Escape') {
        setFormatPainterStyle(null);
      }
    };

    dom.addEventListener('mouseup', onMouseUp);
    window.addEventListener('keydown', onKeyDown);
    return () => {
      dom.style.cursor = prevCursor;
      dom.removeEventListener('mouseup', onMouseUp);
      window.removeEventListener('keydown', onKeyDown);
    };
  }, [editor, formatPainterStyle]);

  const setBlockAlignment = (align: 'left' | 'center' | 'right' | 'justify') => {
    closeCtxMenu();
    if (!editor || !editor.isEditable) return;
    const attrValue = align === 'left' ? null : align;
    if (editor.isActive('heading')) {
      editor.chain().focus().updateAttributes('heading', { textAlign: attrValue }).run();
    } else {
      editor.chain().focus().updateAttributes('paragraph', { textAlign: attrValue }).run();
    }
  };

  const adjustBlockIndent = (delta: 1 | -1) => {
    closeCtxMenu();
    if (!editor || !editor.isEditable) return;
    if (editor.isActive('taskItem')) {
      if (delta > 0) {
        editor.chain().focus().sinkListItem('taskItem').run();
      } else {
        editor.chain().focus().liftListItem('taskItem').run();
      }
      return;
    }
    if (editor.isActive('listItem')) {
      if (delta > 0) {
        editor.chain().focus().sinkListItem('listItem').run();
      } else {
        editor.chain().focus().liftListItem('listItem').run();
      }
      return;
    }
    const nodeType = editor.isActive('heading') ? 'heading' : 'paragraph';
    const current = Number(editor.getAttributes(nodeType).indent ?? 0) || 0;
    const next = Math.max(0, Math.min(8, current + delta));
    editor.chain().focus().updateAttributes(nodeType, { indent: next }).run();
  };

  // 跟踪鼠标悬停的顶层块（或有序/无序/待办列表内的单个列表项）以定位左侧拖拽句柄
  // 优化：rAF 合帧节流 + e.target O(depth) 直达顶层块 + 留白区 O(log N) 二分查找 + posAtDOM O(1) 取位 + 同块短路跳过 getComputedStyle
  const hoverMoveRafRef = useRef<number>(0);
  const pendingHoverMoveRef = useRef<{
    clientY: number;
    target: EventTarget | null;
  } | null>(null);
  const lastHoveredTargetRef = useRef<{
    el: HTMLElement;
    liEl: HTMLElement | null;
    doc: PMNode;
    lineHeight: number;
  } | null>(null);

  useEffect(() => {
    return () => {
      if (hoverMoveRafRef.current) {
        window.cancelAnimationFrame(hoverMoveRafRef.current);
        hoverMoveRafRef.current = 0;
      }
    };
  }, []);

  const handleArticleMouseMove = (e: React.MouseEvent<HTMLDivElement>) => {
    if (
      !editor ||
      !editor.isEditable ||
      blockMenuOpen ||
      triggerPopup !== null ||
      embedPickerOpen ||
      ctxMenu !== null ||
      draggingBlockIdxRef.current !== null
    ) {
      return;
    }
    pendingHoverMoveRef.current = { clientY: e.clientY, target: e.target };
    if (hoverMoveRafRef.current !== 0) return;

    hoverMoveRafRef.current = window.requestAnimationFrame(() => {
      hoverMoveRafRef.current = 0;
      const pending = pendingHoverMoveRef.current;
      pendingHoverMoveRef.current = null;
      if (
        !pending ||
        !editor ||
        editor.isDestroyed ||
        !editor.isEditable ||
        blockMenuOpen ||
        triggerPopup !== null ||
        embedPickerOpen ||
        ctxMenu !== null ||
        draggingBlockIdxRef.current !== null
      ) {
        return;
      }

      const proseDom = editor.view.dom;
      const hostEl = containerRef.current;
      if (!hostEl) return;
      const children = proseDom.children;
      const childCount = children.length;
      if (childCount === 0) return;

      const { clientY, target } = pending;
      let matchedChild: HTMLElement | null = null;
      let matchedIndex = -1;
      let directLiEl: HTMLElement | null = null;

      // 1. 优先从 e.target 向上 O(depth) 直达顶层块，避免扫描所有块
      if (target instanceof HTMLElement && proseDom.contains(target) && target !== proseDom) {
        let cur: HTMLElement | null = target;
        while (cur && cur.parentElement !== proseDom) {
          if (
            cur.tagName === 'LI' &&
            cur.parentElement &&
            (cur.parentElement.tagName === 'OL' || cur.parentElement.tagName === 'UL') &&
            cur.parentElement.parentElement === proseDom
          ) {
            directLiEl = cur;
          }
          cur = cur.parentElement;
        }
        if (cur && cur.parentElement === proseDom) {
          matchedChild = cur;
        }
      }

      // 2. 留白区命中：对 proseDom.children 做 O(log N) 二分查找
      if (!matchedChild) {
        let lo = 0;
        let hi = childCount - 1;
        while (lo <= hi) {
          const mid = (lo + hi) >>> 1;
          const el = children[mid] as HTMLElement;
          const r = el.getBoundingClientRect();
          if (clientY < r.top - 4) {
            hi = mid - 1;
          } else if (clientY > r.bottom + 4) {
            lo = mid + 1;
          } else {
            matchedChild = el;
            matchedIndex = mid;
            break;
          }
        }
      }

      if (!matchedChild) return;

      const doc = editor.state.doc;
      const isListTag = matchedChild.tagName === 'OL' || matchedChild.tagName === 'UL';

      // 同块短路：同一非列表顶层块且文档未变时，跳过 getComputedStyle 与位置重算
      const lastHit = lastHoveredTargetRef.current;
      if (
        !isListTag &&
        lastHit &&
        lastHit.el === matchedChild &&
        lastHit.doc === doc &&
        hoveredBlock !== null
      ) {
        return;
      }

      // 通过 posAtDOM O(1) 获取顶层块索引与文档偏移
      let topPos = -1;
      let blockIdx = matchedIndex;
      try {
        const domPos = editor.view.posAtDOM(matchedChild, 0);
        const safeDomPos = Math.max(0, Math.min(domPos, doc.content.size));
        const $p = doc.resolve(safeDomPos);
        if ($p.depth >= 1) {
          topPos = $p.before(1);
          blockIdx = $p.index(0);
        } else {
          topPos = safeDomPos;
          blockIdx = $p.index(0);
          // 若 posAtDOM 落到块后方则回退至索引位置
          if (blockIdx >= doc.childCount && matchedIndex >= 0 && matchedIndex < doc.childCount) {
            blockIdx = matchedIndex;
            topPos = -1;
          }
        }
      } catch {
        topPos = -1;
      }

      if (blockIdx < 0 || blockIdx >= doc.childCount) {
        blockIdx = Array.prototype.indexOf.call(children, matchedChild);
      }
      if (blockIdx < 0 || blockIdx >= doc.childCount) return;

      if (topPos < 0) {
        topPos = 0;
        for (let k = 0; k < blockIdx; k += 1) {
          topPos += doc.child(k).nodeSize;
        }
      }

      const hostRect = hostEl.getBoundingClientRect();
      const rect = matchedChild.getBoundingClientRect();
      const handleHeight = 24;
      const topNode = doc.child(blockIdx);

      // 有序/无序/待办列表：定位到具体 <li>，使每个列表项都可独立操作与拖拽
      if (LIST_BLOCK_TYPES.has(topNode.type.name) && isListTag) {
        const listItems: HTMLElement[] = [];
        for (let j = 0; j < matchedChild.children.length; j += 1) {
          const c = matchedChild.children[j] as HTMLElement;
          if (c.tagName === 'LI') listItems.push(c);
        }
        if (listItems.length > 0) {
          let itemIdx = directLiEl ? listItems.indexOf(directLiEl) : -1;
          if (itemIdx < 0) {
            // 对列表项也采用 O(log M) 二分查找
            let lo = 0;
            let hi = listItems.length - 1;
            while (lo <= hi) {
              const mid = (lo + hi) >>> 1;
              const liR = listItems[mid]!.getBoundingClientRect();
              if (clientY < liR.top - 2) {
                hi = mid - 1;
              } else if (clientY > liR.bottom + 2) {
                lo = mid + 1;
              } else {
                itemIdx = mid;
                break;
              }
            }
            if (itemIdx < 0) {
              itemIdx = Math.max(0, Math.min(lo, listItems.length - 1));
            }
          }
          if (itemIdx < topNode.childCount) {
            const liEl = listItems[itemIdx]!;
            if (
              lastHit &&
              lastHit.el === matchedChild &&
              lastHit.liEl === liEl &&
              lastHit.doc === doc &&
              hoveredBlock !== null
            ) {
              return;
            }
            let itemPos = topPos + 1;
            for (let j = 0; j < itemIdx; j += 1) {
              itemPos += topNode.child(j).nodeSize;
            }
            const firstLineEl = (liEl.firstElementChild as HTMLElement | null) ?? liEl;
            const firstLineRect = firstLineEl.getBoundingClientRect();
            const computedLineHeight = parseFloat(window.getComputedStyle(firstLineEl).lineHeight);
            lastHoveredTargetRef.current = {
              el: matchedChild,
              liEl,
              doc,
              lineHeight: computedLineHeight,
            };
            const centerY =
              !Number.isFinite(computedLineHeight) || computedLineHeight <= 0
                ? firstLineRect.top + Math.min(firstLineRect.height, 24) / 2
                : firstLineRect.top + Math.min(firstLineRect.height, computedLineHeight) / 2;
            const nextTop = Math.round(centerY - hostRect.top - handleHeight / 2);
            const nextLeft = Math.round(rect.left - hostRect.left - 12);
            setHoveredBlock((prev) =>
              prev &&
              prev.index === blockIdx &&
              prev.listItemIndex === itemIdx &&
              prev.pos === itemPos &&
              prev.top === nextTop &&
              prev.left === nextLeft
                ? prev
                : {
                    index: blockIdx,
                    listItemIndex: itemIdx,
                    pos: itemPos,
                    top: nextTop,
                    left: nextLeft,
                  }
            );
            return;
          }
        }
      }

      const computedLineHeight =
        lastHit && lastHit.el === matchedChild
          ? lastHit.lineHeight
          : parseFloat(window.getComputedStyle(matchedChild).lineHeight);
      lastHoveredTargetRef.current = {
        el: matchedChild,
        liEl: null,
        doc,
        lineHeight: computedLineHeight,
      };
      const centerY =
        matchedChild.tagName === 'HR' ||
        !Number.isFinite(computedLineHeight) ||
        computedLineHeight <= 0
          ? rect.top + rect.height / 2
          : rect.top + Math.min(rect.height, computedLineHeight) / 2;
      const nextTop = Math.round(centerY - hostRect.top - handleHeight / 2);
      const nextLeft = Math.round(rect.left - hostRect.left - 12);
      setHoveredBlock((prev) =>
        prev &&
        prev.index === blockIdx &&
        prev.listItemIndex === undefined &&
        prev.pos === topPos &&
        prev.top === nextTop &&
        prev.left === nextLeft
          ? prev
          : { index: blockIdx, pos: topPos, top: nextTop, left: nextLeft }
      );
    });
  };

  // 使用 Pointer Events 实现块（含单个列表项）流畅拖拽排序（左侧块按钮 + 图片/分割线/附件等原子块本体直拖）
  const startBlockHandlePointerDrag = (
    blockIndex: number,
    e: React.PointerEvent<HTMLElement>,
    options?: {
      readonly openMenuOnClick?: boolean;
      readonly dragThresholdPx?: number;
      readonly listItemIndex?: number;
    }
  ) => {
    if (!editor || !editor.isEditable || e.button !== 0) return;
    const openMenuOnClick = options?.openMenuOnClick ?? true;
    const dragThresholdPx = options?.dragThresholdPx ?? 4;
    const listItemIndex = options?.listItemIndex;
    if (openMenuOnClick) {
      e.preventDefault();
      e.stopPropagation();
    }

    type DragSlot =
      | { readonly kind: 'top'; readonly topIdx: number; readonly el: HTMLElement }
      | { readonly kind: 'list-item'; readonly topIdx: number; readonly itemIdx: number; readonly el: HTMLElement };

    const startX = e.clientX;
    const startY = e.clientY;
    let startedDrag = false;
    let settling = false;
    let rafId = 0;
    let ghostEl: HTMLDivElement | null = null;
    let ghostInnerEl: HTMLDivElement | null = null;
    let ghostScale = 0.92;
    let blocks: HTMLElement[] = [];
    let dragSlots: DragSlot[] = [];
    let sourceSlotIdx = blockIndex;
    let listFirstSlotIdx = -1;
    let listSlotCount = 0;
    let isDraggingSingleListItem = false;
    let draggedRect: DOMRect | null = null;
    let grabOffsetX = 0;
    let grabOffsetY = 0;
    let latestClientX = startX;
    let latestClientY = startY;
    let originalStyles: Array<{
      opacity: string;
      transition: string;
    }> = [];

    const EASE = 'cubic-bezier(0.22, 1, 0.36, 1)';
    const preventSelectStart = (ev: Event) => {
      ev.preventDefault();
    };
    const preventMouseDownSelection = (ev: MouseEvent) => {
      ev.preventDefault();
    };
    const prevBodyUserSelect = document.body.style.userSelect;
    document.body.style.userSelect = 'none';
    window.addEventListener('selectstart', preventSelectStart, true);
    if (!openMenuOnClick) {
      // 在捕获阶段阻止紧随 pointerdown 的 mousedown 默认行为（不 stopPropagation）：
      // 1. document 捕获阶段的外部关闭逻辑仍正常收到事件
      // 2. 在到达 ProseMirror 自身 mousedown 处理器前即标记 defaultPrevented，彻底阻止 ProseMirror 与浏览器启动文本拖选
      // 3. click 事件仍正常派发，单击选中图片不受影响
      window.addEventListener('mousedown', preventMouseDownSelection, { capture: true, once: true });
    }

    const cleanupDom = () => {
      if (rafId) {
        cancelAnimationFrame(rafId);
        rafId = 0;
      }
      if (ghostEl) {
        ghostEl.remove();
        ghostEl = null;
        ghostInnerEl = null;
      }
      blocks.forEach((el, i) => {
        const prev = originalStyles[i];
        if (!prev) return;
        el.style.opacity = prev.opacity;
        el.style.transition = prev.transition;
      });
      document.body.style.cursor = '';
      document.body.style.userSelect = prevBodyUserSelect;
      delete editor.view.dom.dataset.blockDragging;
      if (containerRef.current) delete containerRef.current.dataset.blockDragging;
      window.removeEventListener('selectstart', preventSelectStart, true);
      window.removeEventListener('mousedown', preventMouseDownSelection, true);
    };

    const updateIndicator = (clientY: number) => {
      const host = containerRef.current;
      if (!host || blocks.length === 0) return;
      const hostRect = host.getBoundingClientRect();
      // 实时读取每个可落位块的当前视口坐标，确保拖拽期间滚动或任意块高下 100% 精准对齐缝隙
      const liveRects = blocks.map((el) => el.getBoundingClientRect());

      let insertBeforeIdx = liveRects.length;
      for (let i = 0; i < liveRects.length; i += 1) {
        const rect = liveRects[i]!;
        if (clientY <= rect.top + rect.height / 2) {
          insertBeforeIdx = i;
          break;
        }
      }

      // 还在原位（松手不会产生移动）时隐藏指示线，避免误导
      if (insertBeforeIdx === sourceSlotIdx || insertBeforeIdx === sourceSlotIdx + 1) {
        dropIndicatorRef.current = {
          top: 0,
          left: 0,
          width: 0,
          insertBeforeIdx,
        };
        setDropIndicator((prev) => (prev === null ? prev : null));
        return;
      }

      let lineTop: number;
      let refRect: DOMRect;
      if (insertBeforeIdx === 0) {
        refRect = liveRects[0]!;
        lineTop = Math.round(refRect.top - hostRect.top - 4);
      } else if (insertBeforeIdx >= liveRects.length) {
        refRect = liveRects[liveRects.length - 1]!;
        lineTop = Math.round(refRect.bottom - hostRect.top + 4);
      } else {
        const prevRect = liveRects[insertBeforeIdx - 1]!;
        const nextRect = liveRects[insertBeforeIdx]!;
        refRect = nextRect;
        // 精确画在相邻两个块的缝隙正中间，绝不压到正文文字
        lineTop = Math.round((prevRect.bottom + nextRect.top) / 2 - hostRect.top);
      }

      const lineLeft = Math.round(refRect.left - hostRect.left);
      const lineWidth = Math.round(refRect.width);

      const next = {
        top: lineTop,
        left: lineLeft,
        width: lineWidth,
        insertBeforeIdx,
      };
      dropIndicatorRef.current = next;
      setDropIndicator((prev) =>
        prev &&
        prev.insertBeforeIdx === next.insertBeforeIdx &&
        prev.top === next.top &&
        prev.left === next.left &&
        prev.width === next.width
          ? prev
          : next
      );
    };

    const computeGhostSizing = (docNodeType: string, rect: DOMRect) => {
      const h = Math.max(rect.height, 1);
      if (docNodeType === 'sedgeImage') {
        const maxClipHeight = h > 420 ? 420 : null;
        const effectiveH = maxClipHeight ?? h;
        const scale =
          h <= 140 ? 0.62 : Math.min(0.48, Math.max(0.28, 115 / effectiveH));
        return { scale, maxClipHeight, opacity: 0.8 };
      }
      if (h > 240) {
        return { scale: 0.46, maxClipHeight: 320, opacity: 0.76 };
      }
      if (h > 120) {
        const scale = Math.min(0.78, Math.max(0.54, 120 / h));
        return { scale, maxClipHeight: null, opacity: 0.74 };
      }
      return { scale: 0.92, maxClipHeight: null, opacity: 0.7 };
    };

    const createGhostClone = (
      targetEl: HTMLElement,
      rect: DOMRect,
      host: HTMLElement,
      docNodeType: string,
      pointerX: number,
      pointerY: number
    ) => {
      const cs = window.getComputedStyle(targetEl);
      const hostBg = window.getComputedStyle(host).backgroundColor;
      const { scale, maxClipHeight, opacity } = computeGhostSizing(docNodeType, rect);
      ghostScale = scale;

      const fullWidth = Math.round(rect.width + 16);
      const fullHeight = Math.round((maxClipHeight ?? rect.height) + 8);

      // 外层只负责无延迟的 translate3d 跟手定位，避免拖拽时发飘
      const wrapper = document.createElement('div');
      wrapper.setAttribute('aria-hidden', 'true');
      wrapper.style.position = 'fixed';
      wrapper.style.left = '0px';
      wrapper.style.top = '0px';
      wrapper.style.width = `${fullWidth}px`;
      wrapper.style.pointerEvents = 'none';
      wrapper.style.zIndex = '9999';
      wrapper.style.willChange = 'transform, opacity';
      wrapper.style.boxSizing = 'border-box';
      wrapper.style.opacity = String(opacity);
      wrapper.style.transition = `opacity 140ms ease`;

      // 内层负责平滑缩小动画与圆角阴影，以左上角为缩放原点保证光标精准贴合
      const inner = document.createElement('div');
      inner.style.width = `${fullWidth}px`;
      inner.style.margin = '0';
      inner.style.padding = '4px 8px';
      inner.style.borderRadius = '10px';
      inner.style.boxSizing = 'border-box';
      inner.style.transformOrigin = '0 0';
      inner.style.willChange = 'transform';
      inner.style.backgroundColor =
        hostBg && hostBg !== 'rgba(0, 0, 0, 0)' && hostBg !== 'transparent'
          ? hostBg
          : colorScheme === 'dark'
            ? '#1e1f24'
            : '#ffffff';
      inner.style.boxShadow =
        colorScheme === 'dark'
          ? '0 14px 36px rgba(0, 0, 0, 0.45), 0 0 0 1px rgba(255, 255, 255, 0.1)'
          : '0 12px 30px rgba(15, 23, 42, 0.14), 0 0 0 1px rgba(15, 23, 42, 0.08)';
      inner.style.fontFamily = cs.fontFamily;
      inner.style.fontSize = cs.fontSize;
      inner.style.fontWeight = cs.fontWeight;
      inner.style.lineHeight = cs.lineHeight;
      inner.style.color = cs.color;
      inner.style.letterSpacing = cs.letterSpacing;
      inner.style.transition = `transform 150ms ${EASE}`;

      if (maxClipHeight !== null) {
        inner.style.maxHeight = `${maxClipHeight + 8}px`;
        inner.style.overflow = 'hidden';
        inner.style.maskImage = 'linear-gradient(to bottom, #000 76%, transparent 100%)';
        inner.style.webkitMaskImage = 'linear-gradient(to bottom, #000 76%, transparent 100%)';
      }

      const clone = targetEl.cloneNode(true) as HTMLElement;
      clone.removeAttribute('id');
      clone.removeAttribute('contenteditable');
      clone.style.margin = '0';
      clone.style.opacity = '1';
      clone.style.transform = 'none';
      clone.querySelectorAll('[id]').forEach((n) => n.removeAttribute('id'));
      clone.querySelectorAll('[contenteditable]').forEach((n) => n.removeAttribute('contenteditable'));
      clone.querySelectorAll('[data-drag-ghost-omit="true"]').forEach((n) => n.remove());
      inner.appendChild(clone);
      wrapper.appendChild(inner);

      // 计算缩放后光标在预览块内的锚点偏移：
      // - 从左侧六点手柄拖起时，让缩小预览贴在光标右侧偏下，避免遮挡目标区
      // - 从块本体（如图片）直接按住拖起时，保持鼠标按下位置与缩略图对应位置重合
      const startedFromLeftHandle = pointerX < rect.left;
      const scaledWidth = fullWidth * scale;
      const scaledHeight = fullHeight * scale;
      if (startedFromLeftHandle) {
        grabOffsetX = -10;
        grabOffsetY = Math.min(24, Math.round(scaledHeight * 0.35));
      } else {
        const relX = Math.min(1, Math.max(0, (pointerX - (rect.left - 8)) / Math.max(fullWidth, 1)));
        const relY = Math.min(1, Math.max(0, (pointerY - (rect.top - 4)) / Math.max(fullHeight, 1)));
        grabOffsetX = relX * scaledWidth;
        grabOffsetY = relY * scaledHeight;
      }

      const initX = pointerX - grabOffsetX;
      const initY = pointerY - grabOffsetY;
      wrapper.style.transform = `translate3d(${initX}px, ${initY}px, 0)`;

      // 先以略大于目标的比例入场，下一帧平滑收到目标 scale
      const entryScale = Math.min(1, scale + Math.min(0.18, (1 - scale) * 0.45));
      inner.style.transform = `scale(${entryScale})`;
      document.body.appendChild(wrapper);
      requestAnimationFrame(() => {
        if (ghostInnerEl === inner) {
          inner.style.transform = `scale(${scale})`;
        }
      });

      ghostInnerEl = inner;
      return wrapper;
    };

    const onMove = (ev: PointerEvent) => {
      if (settling) return;
      latestClientX = ev.clientX;
      latestClientY = ev.clientY;

      if (!startedDrag) {
        if (Math.hypot(ev.clientX - startX, ev.clientY - startY) < dragThresholdPx) return;
        const host = containerRef.current;
        if (!host) return;
        const topBlocks = Array.from(editor.view.dom.children) as HTMLElement[];
        const docNode =
          blockIndex >= 0 && blockIndex < editor.state.doc.childCount
            ? editor.state.doc.child(blockIndex)
            : null;
        const canDragListItem =
          listItemIndex !== undefined &&
          Boolean(docNode) &&
          LIST_BLOCK_TYPES.has(docNode!.type.name) &&
          docNode!.childCount > 1;

        dragSlots = [];
        sourceSlotIdx = blockIndex;
        listFirstSlotIdx = -1;
        listSlotCount = 0;
        isDraggingSingleListItem = false;

        if (canDragListItem) {
          for (let i = 0; i < topBlocks.length; i += 1) {
            const topEl = topBlocks[i]!;
            if (i === blockIndex && (topEl.tagName === 'OL' || topEl.tagName === 'UL')) {
              const lis = Array.from(topEl.children).filter(
                (el): el is HTMLElement => el.tagName === 'LI'
              );
              listFirstSlotIdx = dragSlots.length;
              listSlotCount = lis.length;
              for (let j = 0; j < lis.length; j += 1) {
                if (j === listItemIndex) { sourceSlotIdx = dragSlots.length; }
                dragSlots.push({ kind: 'list-item', topIdx: i, itemIdx: j, el: lis[j]! });
              }
              isDraggingSingleListItem = lis.length > 1 && listItemIndex! < lis.length;
            } else {
              dragSlots.push({ kind: 'top', topIdx: i, el: topEl });
            }
          }
          blocks = dragSlots.map((s) => s.el);
        } else {
          blocks = topBlocks;
          dragSlots = topBlocks.map((el, i) => ({ kind: 'top', topIdx: i, el }));
          sourceSlotIdx = blockIndex;
        }

        const targetEl = blocks[sourceSlotIdx];
        if (!targetEl) return;

        startedDrag = true;
        draggingBlockIdxRef.current = blockIndex;
        setDraggingBlockIdx(blockIndex);
        setBubblePos(null);
        setBubbleColorOpen(false);
        setBubbleAlignOpen(false);
        setBlockMenuOpen(false);
        setBlockSubmenu(null);
        window.getSelection()?.removeAllRanges();
        document.body.style.cursor = 'grabbing';
        document.body.style.userSelect = 'none';
        editor.view.dom.dataset.blockDragging = 'true';
        host.dataset.blockDragging = 'true';

        draggedRect = targetEl.getBoundingClientRect();
        const docNodeType = isDraggingSingleListItem ? 'listItem' : (docNode?.type.name ?? 'paragraph');

        originalStyles = blocks.map((el) => ({
          opacity: el.style.opacity,
          transition: el.style.transition,
        }));

        targetEl.style.transition = `opacity 140ms ease`;
        targetEl.style.opacity = '0.32';

        const hostRect = host.getBoundingClientRect();
        setDraggingSourceRect({
          top: Math.round(draggedRect.top - hostRect.top - 2),
          left: Math.round(draggedRect.left - hostRect.left - 6),
          width: Math.round(draggedRect.width + 12),
          height: Math.round(draggedRect.height + 4),
        });

        ghostEl = createGhostClone(
          targetEl,
          draggedRect,
          host,
          docNodeType,
          latestClientX,
          latestClientY
        );
      }

      if (rafId) cancelAnimationFrame(rafId);
      ev.preventDefault();
      if (window.getSelection()?.rangeCount) {
        window.getSelection()?.removeAllRanges();
      }
      rafId = requestAnimationFrame(() => {
        if (ghostEl) {
          const x = latestClientX - grabOffsetX;
          const y = latestClientY - grabOffsetY;
          ghostEl.style.transform = `translate3d(${x}px, ${y}px, 0)`;
        }
        updateIndicator(latestClientY);
      });
    };

    const onUp = () => {
      if (settling) return;
      window.removeEventListener('pointermove', onMove);
      window.removeEventListener('pointerup', onUp);
      window.removeEventListener('pointercancel', onUp);

      if (!startedDrag) {
        document.body.style.userSelect = prevBodyUserSelect;
        window.removeEventListener('selectstart', preventSelectStart, true);
        window.removeEventListener('mousedown', preventMouseDownSelection, true);
        if (openMenuOnClick) {
          focusTopLevelBlock(blockIndex, listItemIndex);
          setCtxMenu(null);
          setActiveSubmenu(null);
          setTriggerPopup(null);
          setBlockSubmenu(null);
          setBlockMenuOpen((v) => !v);
        }
        return;
      }

      if (!openMenuOnClick) {
        // 吞掉直拖松手后紧随的一次残留 click，避免触发图片选中切换或附件预览
        const suppressClick = (clickEvent: MouseEvent) => {
          clickEvent.preventDefault();
          clickEvent.stopPropagation();
        };
        window.addEventListener('click', suppressClick, true);
        window.setTimeout(() => {
          window.removeEventListener('click', suppressClick, true);
        }, 120);
      }

      settling = true;
      const indicator = dropIndicatorRef.current;
      const insertBeforeIdx = indicator?.insertBeforeIdx ?? sourceSlotIdx;
      const shouldMove = insertBeforeIdx !== sourceSlotIdx && insertBeforeIdx !== sourceSlotIdx + 1;
      const toIdx = shouldMove
        ? insertBeforeIdx > sourceSlotIdx
          ? insertBeforeIdx - 1
          : insertBeforeIdx
        : sourceSlotIdx;

      if (ghostEl && draggedRect) {
        const liveRects = blocks.map((el) => el.getBoundingClientRect());
        let targetViewportY = draggedRect.top - 4;
        if (shouldMove && liveRects.length > 0) {
          if (insertBeforeIdx < liveRects.length) {
            targetViewportY = liveRects[insertBeforeIdx]!.top - 4;
          } else {
            targetViewportY = liveRects[liveRects.length - 1]!.bottom - 4;
          }
        }
        const targetViewportX = draggedRect.left - 8;
        ghostEl.style.transition = `transform 140ms ${EASE}, opacity 140ms ease`;
        ghostEl.style.transform = `translate3d(${targetViewportX}px, ${targetViewportY}px, 0)`;
        ghostEl.style.opacity = '0';
        if (ghostInnerEl) {
          ghostInnerEl.style.transition = `transform 140ms ${EASE}`;
          ghostInnerEl.style.transform = `scale(${Math.min(1, ghostScale * 1.06)})`;
        }
      }

      setDropIndicator(null);
      setDraggingSourceRect(null);

      window.setTimeout(() => {
        cleanupDom();
        if (shouldMove) {
          if (isDraggingSingleListItem && listItemIndex !== undefined) {
            if (
              insertBeforeIdx >= listFirstSlotIdx &&
              insertBeforeIdx <= listFirstSlotIdx + listSlotCount
            ) {
              moveListItem(blockIndex, listItemIndex, {
                kind: 'within-list',
                insertBeforeItemIdx: insertBeforeIdx - listFirstSlotIdx,
              });
            } else {
              const insertBeforeTopIdx =
                insertBeforeIdx >= dragSlots.length
                  ? editor.state.doc.childCount
                  : dragSlots[insertBeforeIdx]!.topIdx;
              moveListItem(blockIndex, listItemIndex, {
                kind: 'top-level',
                insertBeforeTopIdx,
              });
            }
          } else {
            moveTopLevelBlock(blockIndex, toIdx);
          }
        }
        draggingBlockIdxRef.current = null;
        dropIndicatorRef.current = null;
        setDraggingBlockIdx(null);
      }, 140);
    };

    window.addEventListener('pointermove', onMove);
    window.addEventListener('pointerup', onUp);
    window.addEventListener('pointercancel', onUp);
  };

  // 允许在图片、分割线、附件卡片等非文本输入型原子块上直接按住鼠标拖动移动位置
  const DIRECT_DRAGGABLE_BLOCK_TYPES = new Set([
    'sedgeImage',
    'horizontalRule',
    'sedgeFile',
    'sedgeVideo',
    'bookmark',
    'documentEmbed',
    'countdownBlock',
    'htmlPreviewBlock',
  ]);

  const handleDirectAtomBlockPointerDown = (e: React.PointerEvent<HTMLDivElement>) => {
    if (!editor || !editor.isEditable || e.button !== 0 || draggingBlockIdxRef.current !== null) {
      return;
    }
    const target = e.target as HTMLElement | null;
    if (!target) return;
    if (
      target.closest(
        'button, input, textarea, select, a, figcaption, video, audio, [data-no-block-drag]'
      )
    ) {
      return;
    }

    const editorDom = editor.view.dom;
    if (!editorDom.contains(target) || target === editorDom) return;

    // 定位到 editorDom 的直接子节点（顶层块）
    let topBlockEl: HTMLElement | null = target;
    while (topBlockEl && topBlockEl.parentElement !== editorDom) {
      topBlockEl = topBlockEl.parentElement;
    }
    if (!topBlockEl) return;

    const children = Array.from(editorDom.children);
    const blockIndex = children.indexOf(topBlockEl);
    if (blockIndex < 0 || blockIndex >= editor.state.doc.childCount) return;

    const docNode = editor.state.doc.child(blockIndex);
    if (!DIRECT_DRAGGABLE_BLOCK_TYPES.has(docNode.type.name)) return;

    startBlockHandlePointerDrag(blockIndex, e, {
      openMenuOnClick: false,
      dragThresholdPx: 6,
    });
  };

  if (!editor) return null;

  return (
    <RichDocColorSchemeContext.Provider value={colorScheme}>
    <div
      className={
        headless
          ? 'relative flex min-h-0 flex-1 flex-col overflow-visible'
          : 'relative flex min-h-0 flex-1 flex-col overflow-hidden'
      }
    >
      <EditorUploadBanner
        uploading={uploading}
        progress={uploadProgress}
        error={uploadError}
        onDismissError={() => setUploadError(null)}
      />
      {/* 高版本或损坏文件只读保护警告横幅 */}
      {parsedInitial.readOnly && (
        <div className="flex items-center gap-2 border-b border-amber-500/30 bg-amber-500/12 px-4 py-2 text-xs text-[var(--fg-primary)]">
          <ShieldAlert className="h-4 w-4 shrink-0 text-[var(--warning)]" />
          <span>
            {parsedInitial.status === 'corrupted' ? (
              <>
                {t('editor.readOnlyBanner.corruptedPrefix', { error: parsedInitial.errorMessage })}
                <strong>{t('editor.readOnlyBanner.corruptedMode')}</strong>
                {t('editor.readOnlyBanner.corruptedSuffix')}
              </>
            ) : (
              <>
                {t('editor.readOnlyBanner.futureVersionPrefix', {
                  fileVersion: parsedInitial.fileVersion,
                  supportedVersion: parsedInitial.supportedVersion,
                })}
                <strong>{t('editor.readOnlyBanner.futureVersionMode')}</strong>
                {t('editor.readOnlyBanner.futureVersionSuffix')}
              </>
            )}
          </span>
        </div>
      )}

      {/* 隐藏的视频及通用文件选择器 */}
      <input
        ref={fileInputRef}
        type="file"
        multiple
        className="hidden"
        onChange={(e) => {
          const picked = Array.from(e.target.files ?? []);
          e.target.value = '';
          if (picked.length > 0) void handleUploadAndInsertMedia(picked, 'file');
        }}
      />

      {/* 页内查找与替换浮层（传入 findBarContainerRef 时挂载到宿主视口右上角） */}
      {(() => {
        const findBarEl = (
          <EditorFindReplaceBar
            open={findBarOpen}
            embedded={embedded}
            readOnly={effectiveReadOnly}
            showReplaceRow={showReplaceRow}
            onToggleReplaceRow={() => setShowReplaceRow((v) => !v)}
            findQuery={findQuery}
            onFindQueryChange={setFindQuery}
            replaceQuery={replaceQuery}
            onReplaceQueryChange={setReplaceQuery}
            caseSensitive={findCaseSensitive}
            onToggleCaseSensitive={() => setFindCaseSensitive((v) => !v)}
            matchCount={findMatches.length}
            activeMatchIndex={findMatchIndex}
            onPrevMatch={() => selectRichMatch(findMatches, findMatchIndex - 1)}
            onNextMatch={() => selectRichMatch(findMatches, findMatchIndex + 1)}
            onReplaceCurrent={handleReplaceCurrent}
            onReplaceAll={handleReplaceAll}
            onClose={() => setFindBarOpen(false)}
            inputRef={findInputRef}
          />
        );
        const hostEl = findBarContainerRef?.current;
        return hostEl ? createPortal(findBarEl, hostEl) : findBarEl;
      })()}

      {/* 富文本版心滚动视口 */}
      <div
        ref={scrollViewportRef}
        className={headless ? 'relative flex min-h-0 flex-1 flex-col overflow-visible' : 'sedge-scroll relative flex min-h-0 flex-1 flex-col overflow-y-auto'}
        onMouseLeave={() => {
          if (
            !blockMenuOpen &&
            triggerPopup === null &&
            !embedPickerOpen &&
            ctxMenu === null &&
            draggingBlockIdxRef.current === null
          ) {
            setHoveredBlock(null);
          }
        }}
      >
        {/* 文档封面横幅：紧接页面顶部工具栏下方完整展示，滚动时自然穿过顶部模糊淡出区 */}
        {!headless && docCover && (
          <div className="group/cover relative mt-11 h-52 w-full shrink-0 overflow-hidden">
            {docCover.startsWith('asset:') ? (
              resolvedCoverUrl ? (
                <img
                  src={resolvedCoverUrl}
                  alt={t('editor.cover.alt')}
                  className="h-full w-full object-cover"
                />
              ) : (
                <div className="flex h-full w-full items-center justify-center bg-[var(--bg-muted)] text-xs text-[var(--fg-muted)]">
                  {t('editor.cover.loading')}
                </div>
              )
            ) : (
              <div className="h-full w-full" style={{ background: docCover }} />
            )}
            {editor.isEditable && (
              <div className="absolute bottom-3 right-4 flex items-center gap-1.5 opacity-0 transition-opacity group-hover/cover:opacity-100">
                <button
                  type="button"
                  onClick={() => {
                    setIconPickerOpen(false);
                    setCoverPickerOpen((v) => !v);
                  }}
                  className="rounded-md bg-black/60 px-2.5 py-1 text-xs font-medium text-white backdrop-blur-sm hover:bg-black/75 cursor-pointer"
                >
                  {t('editor.cover.change')}
                </button>
                <button
                  type="button"
                  onClick={() => {
                    setCoverPickerOpen(false);
                    updateDocHeaderMeta(docIcon, '');
                  }}
                  className="rounded-md bg-black/60 px-2.5 py-1 text-xs font-medium text-white backdrop-blur-sm hover:bg-black/75 cursor-pointer"
                >
                  {t('editor.cover.remove')}
                </button>
              </div>
            )}
          </div>
        )}

        <div
          ref={containerRef}
          onContextMenu={handleEditorContextMenu}
          onMouseMove={handleArticleMouseMove}
          onMouseDownCapture={(e) => {
            if (e.button !== 2 || !editor || editor.isDestroyed) return;
            const sel = editor.state.selection as typeof editor.state.selection & {
              $anchorCell?: { pos: number };
              $headCell?: { pos: number };
            };
            const isMultiCell = Boolean(
              sel.$anchorCell && sel.$headCell && sel.$anchorCell.pos !== sel.$headCell.pos
            );
            const hasDomSelection = Boolean(window.getSelection()?.toString());
            // 有任意选区（多单元格 / 文本 / 节点选区）下右键时，阻止浏览器/ProseMirror 清空选区高亮
            if (isMultiCell || !editor.state.selection.empty || hasDomSelection) {
              e.preventDefault();
              e.stopPropagation();
            }
          }}
          onMouseDown={(e) => {
            if (e.button !== 0 || !editor || !editor.isEditable || blockMenuOpen) return;
            const target = e.target as HTMLElement | null;
            if (
              target?.closest(
                '[data-block-menu-root="true"], [data-trigger-popup="true"], [data-bubble-toolbar-root="true"]'
              )
            ) {
              return;
            }
            const children = Array.from(editor.view.dom.children) as HTMLElement[];
            const lastChild = children[children.length - 1];
            if (lastChild && e.clientY > lastChild.getBoundingClientRect().bottom + 6) {
              e.preventDefault();
              handleBlankAreaClick();
            }
          }}
          onClick={() => {
            if (!editor || editor.isDestroyed || !editor.isEditable) return;
            // 等待 ProseMirror 处理完本次点击，若落入块间 gapcursor（如表格与分割线之间），立即插入真实空段落并定位光标
            window.setTimeout(() => {
              if (!editor || editor.isDestroyed || !editor.isEditable) return;
              const { state, view } = editor;
              const selJson = state.selection.toJSON() as { type?: string };
              if (selJson.type !== 'gapcursor') return;
              const paragraphType = state.schema.nodes.paragraph;
              if (!paragraphType) return;
              const pos = state.selection.from;
              const tr = state.tr.insert(pos, paragraphType.create());
              tr.setSelection(TextSelection.near(tr.doc.resolve(Math.min(pos + 1, tr.doc.content.size))));
              view.dispatch(tr);
              view.focus();
            }, 0);
          }}
          onDragOver={(e) => {
            const activeDragIdx = draggingBlockIdxRef.current;
            if (activeDragIdx === null || !editor || !containerRef.current) return;
            e.preventDefault();
            e.dataTransfer.dropEffect = 'move';
            const hostRect = containerRef.current.getBoundingClientRect();
            const children = Array.from(editor.view.dom.children) as HTMLElement[];
            if (children.length === 0) return;
            for (let i = 0; i < children.length; i += 1) {
              const rect = children[i]!.getBoundingClientRect();
              if (e.clientY <= rect.top + rect.height / 2) {
                setDropIndicator({
                  top: Math.round(rect.top - hostRect.top - 1),
                  left: Math.round(rect.left - hostRect.left),
                  width: Math.round(rect.width),
                  insertBeforeIdx: i,
                });
                return;
              }
            }
            const lastRect = children[children.length - 1]!.getBoundingClientRect();
            setDropIndicator({
              top: Math.round(lastRect.bottom - hostRect.top + 1),
              left: Math.round(lastRect.left - hostRect.left),
              width: Math.round(lastRect.width),
              insertBeforeIdx: children.length,
            });
          }}
          onDrop={(e) => {
            const fromIdx = draggingBlockIdxRef.current;
            if (fromIdx !== null) {
              e.preventDefault();
              e.stopPropagation();
              if (dropIndicator) {
                const { insertBeforeIdx } = dropIndicator;
                if (insertBeforeIdx !== fromIdx && insertBeforeIdx !== fromIdx + 1) {
                  const toIdx = insertBeforeIdx > fromIdx ? insertBeforeIdx - 1 : insertBeforeIdx;
                  moveTopLevelBlock(fromIdx, toIdx);
                }
              }
            }
            draggingBlockIdxRef.current = null;
            setDraggingBlockIdx(null);
            setDropIndicator(null);
            setDraggingSourceRect(null);
          }}
          style={
            effectivePageWidth !== 'inherit'
              ? {
                  maxWidth:
                    effectivePageWidth === 'full'
                      ? '100%'
                      : effectivePageWidth === 'wide'
                      ? '960px'
                      : '760px',
                }
              : undefined
          }
          data-embedded={embedded ? 'true' : undefined}
          data-headless={headless ? 'true' : undefined}
          data-has-cover={docCover ? 'true' : undefined}
          className={`doc-theme-article sedge-rt-editor relative w-full${
            !embedded && focusParagraphMode ? ' is-focus-paragraph-mode' : ''
          }${!embedded && typewriterMode ? ' is-typewriter-mode' : ''}${
            !embedded && smoothCaret && !effectiveReadOnly ? ' is-smooth-caret' : ''
          }`}
        >
          {!embedded && smoothCaret && !effectiveReadOnly && (
            <span ref={smoothCaretRef} aria-hidden="true" className="sedge-smooth-caret" />
          )}
          {/* 点击或悬停左侧块图标时，对应右侧整块显示淡蓝色高亮遮罩（拖拽期间隐藏保持视野干净） */}
          {activeBlockHighlightRect && draggingBlockIdx === null && editor.isEditable && (
            <div
              aria-hidden="true"
              style={{
                top: `${activeBlockHighlightRect.top}px`,
                left: `${activeBlockHighlightRect.left}px`,
                width: `${activeBlockHighlightRect.width}px`,
                height: `${activeBlockHighlightRect.height}px`,
              }}
              className={`pointer-events-none absolute z-10 rounded-[6px] transition-all duration-100 ${
                blockMenuOpen
                  ? colorScheme === 'dark'
                    ? 'bg-[color-mix(in_srgb,var(--doc-accent,var(--accent))_22%,transparent)] ring-1 ring-[color-mix(in_srgb,var(--doc-accent,var(--accent))_35%,transparent)]'
                    : 'bg-[color-mix(in_srgb,var(--doc-accent,var(--accent))_14%,transparent)] ring-1 ring-[color-mix(in_srgb,var(--doc-accent,var(--accent))_22%,transparent)]'
                  : colorScheme === 'dark'
                    ? 'bg-[color-mix(in_srgb,var(--doc-accent,var(--accent))_12%,transparent)]'
                    : 'bg-[color-mix(in_srgb,var(--doc-accent,var(--accent))_8%,transparent)]'
              }`}
            />
          )}

          {/* 拖拽中的源块虚线占位框 */}
          {draggingBlockIdx !== null && draggingSourceRect && editor.isEditable && (
            <div
              aria-hidden="true"
              style={{
                top: `${draggingSourceRect.top}px`,
                left: `${draggingSourceRect.left}px`,
                width: `${draggingSourceRect.width}px`,
                height: `${draggingSourceRect.height}px`,
              }}
              className={`pointer-events-none absolute z-10 rounded-[6px] border border-dashed transition-all duration-100 ${
                colorScheme === 'dark'
                  ? 'border-[color-mix(in_srgb,var(--doc-accent,var(--accent))_60%,transparent)] bg-[color-mix(in_srgb,var(--doc-accent,var(--accent))_12%,transparent)]'
                  : 'border-[color-mix(in_srgb,var(--doc-accent,var(--accent))_55%,transparent)] bg-[color-mix(in_srgb,var(--doc-accent,var(--accent))_8%,transparent)]'
              }`}
            />
          )}

          {/* 拖拽目标落点蓝色水平指示线 */}
          {draggingBlockIdx !== null && dropIndicator && editor.isEditable && (
            <div
              aria-hidden="true"
              style={{
                top: `${dropIndicator.top}px`,
                left: `${dropIndicator.left}px`,
                width: `${dropIndicator.width}px`,
              }}
              className="pointer-events-none absolute z-30 -translate-y-1/2 flex items-center transition-all duration-150 ease-[cubic-bezier(0.22,1,0.36,1)]"
            >
              <span className="-ml-1.5 h-2.5 w-2.5 shrink-0 rounded-full border-2 border-[var(--doc-accent,var(--accent))] bg-[var(--doc-bg,var(--bg-surface))]" />
              <span className="h-[2.5px] flex-1 rounded-full bg-[var(--doc-accent,var(--accent))] shadow-[0_0_6px_color-mix(in_srgb,var(--doc-accent,var(--accent))_45%,transparent)]" />
            </div>
          )}

          {/* 左侧块级排序句柄与飞书风格块样式/快捷操作面板 */}
          {hoveredBlock && editor.isEditable && (() => {
            const currentMeta = getBlockStyleMeta(hoveredBlock.index);
            const topNode =
              hoveredBlock.index >= 0 && hoveredBlock.index < editor.state.doc.childCount
                ? editor.state.doc.child(hoveredBlock.index)
                : null;
            const isEmptyParagraph =
              Boolean(topNode) &&
              topNode!.type.name === 'paragraph' &&
              topNode!.textContent.length === 0 &&
              topNode!.childCount === 0;
            const blockCount = editor.state.doc.childCount;
            const row1Items: Array<{ id: 'paragraph' | 'h1' | 'h2' | 'h3' | 'h4' | 'h5'; label: string; title: string }> = [
              { id: 'paragraph', label: 'T', title: t('editor.blockTypes.paragraph') },
              { id: 'h1', label: 'H1', title: t('editor.blockTypes.h1') },
              { id: 'h2', label: 'H2', title: t('editor.blockTypes.h2') },
              { id: 'h3', label: 'H3', title: t('editor.blockTypes.h3') },
              { id: 'h4', label: 'H4', title: t('editor.blockTypes.h4') },
              { id: 'h5', label: 'H5', title: t('editor.blockTypes.h5') },
            ];
            const row2Items: Array<{
              id: 'orderedList' | 'bulletList' | 'taskList' | 'codeBlock' | 'blockquote' | 'highlightBlock';
              title: string;
              icon: React.ComponentType<{ className?: string; strokeWidth?: number }>;
            }> = [
              { id: 'orderedList', title: t('editor.blockTypes.orderedList'), icon: ListOrdered },
              { id: 'bulletList', title: t('editor.blockTypes.bulletList'), icon: List },
              { id: 'taskList', title: t('editor.blockTypes.task'), icon: CheckSquare },
              { id: 'codeBlock', title: t('editor.blockTypes.codeBlock'), icon: CodeBlockMenuIcon },
              { id: 'blockquote', title: t('editor.blockTypes.blockquote'), icon: QuoteMenuIcon },
              ...(capabilities.allowHighlightBlock
                ? [{ id: 'highlightBlock' as const, title: t('editor.blockTypes.highlightBlock'), icon: HighlightBlockIcon }]
                : []),
            ];

            return (
              <div
                ref={blockMenuRef}
                data-block-menu-root="true"
                onContextMenu={(e) => {
                  e.preventDefault();
                  e.stopPropagation();
                }}
                style={{ top: `${hoveredBlock.top}px`, left: 0 }}
                className={`pointer-events-none absolute flex flex-col items-start select-none ${
                  blockMenuOpen ? 'z-40' : 'z-20'
                }`}
              >
                <div
                  style={{ width: `${Math.max(40, hoveredBlock.left)}px` }}
                  className="flex justify-end"
                >
                {isEmptyParagraph ? (
                  <button
                    type="button"
                    onMouseEnter={(e) => {
                      setBlockHandleHovered(true);
                      openQuickInsertForBlock(hoveredBlock.index, e.currentTarget);
                    }}
                    onMouseLeave={() => setBlockHandleHovered(false)}
                    onMouseDown={(e) => e.preventDefault()}
                    onClick={(e) => openQuickInsertForBlock(hoveredBlock.index, e.currentTarget)}
                    title={t('editor.blockMenu.quickInsert')}
                    aria-label={t('editor.blockMenu.quickInsert')}
                    className="pointer-events-auto flex h-6 w-6 items-center justify-center rounded-md border border-[var(--border-default)] bg-[var(--bg-elevated)] text-[var(--fg-secondary)] transition-colors hover:border-[var(--border-strong)] hover:bg-[var(--bg-hover)] hover:text-[var(--fg-primary)] cursor-pointer"
                  >
                    <Plus className="h-3.5 w-3.5" />
                  </button>
                ) : (
                <button
                  type="button"
                  onMouseEnter={() => setBlockHandleHovered(true)}
                  onMouseLeave={() => setBlockHandleHovered(false)}
                  onPointerDown={(e) =>
                    startBlockHandlePointerDrag(hoveredBlock.index, e, {
                      listItemIndex: hoveredBlock.listItemIndex,
                    })
                  }
                  title={t('editor.blockMenu.handleTitle', { label: currentMeta.label })}
                  className={`pointer-events-auto flex h-6 items-center gap-0.5 rounded-md border px-1 transition-colors cursor-grab active:cursor-grabbing ${
                    blockMenuOpen
                      ? 'border-[var(--border-default)] bg-[var(--bg-elevated)] text-[var(--fg-primary)] shadow-[var(--shadow-xs)]'
                      : 'border-transparent text-[var(--fg-muted)] hover:border-[var(--border-subtle)] hover:bg-[var(--bg-elevated)] hover:text-[var(--fg-primary)]'
                  }`}
                >
                  <span className="flex h-3.5 min-w-[14px] items-center justify-center text-center text-[11px] font-semibold leading-none text-[var(--doc-accent,var(--accent))]">
                    {currentMeta.badge}
                  </span>
                  <GripVertical className="h-3.5 w-3.5 text-[var(--sidebar-icon)]" />
                </button>
                )}
                </div>

                {blockMenuOpen && (() => {
                  const showQuickConvert = [
                    'paragraph',
                    'h1',
                    'h2',
                    'h3',
                    'h4',
                    'h5',
                    'orderedList',
                    'bulletList',
                    'taskList',
                    'codeBlock',
                    'blockquote',
                    'highlightBlock',
                  ].includes(currentMeta.id);
                  const showTextColorMenu =
                    capabilities.allowTextColorAndHighlight &&
                    [
                      'paragraph',
                      'h1',
                      'h2',
                      'h3',
                      'h4',
                      'h5',
                      'orderedList',
                      'bulletList',
                      'taskList',
                      'blockquote',
                      'highlightBlock',
                      'callout',
                    ].includes(currentMeta.id);
                  return (
                  <div
                    className={`pointer-events-auto ml-1.5 mt-1.5 w-[236px] rounded-xl border border-[var(--border-default)] bg-[var(--bg-elevated)] px-1.5 pb-1.5 ${
                      showQuickConvert ? 'pt-2.5' : 'pt-1.5'
                    } font-[family-name:var(--font-ui)] text-sm leading-normal text-[var(--fg-primary)] shadow-xl`}
                  >
                    {showQuickConvert && (
                      <>
                        {/* 第一行：正文 + H1-H5 快速切换 */}
                        <div className="grid grid-cols-6 gap-0.5">
                          {row1Items.map((item) => {
                            const active = currentMeta.id === item.id;
                            return (
                              <button
                                key={item.id}
                                type="button"
                                title={item.title}
                                onClick={() =>
                                  convertHoveredBlockTo(
                                    hoveredBlock.index,
                                    item.id,
                                    hoveredBlock.listItemIndex
                                  )
                                }
                                className={`mx-auto flex h-6 w-7 items-center justify-center rounded-md text-[12px] font-medium [-webkit-text-stroke:0.25px_currentColor] transition-colors cursor-pointer ${
                                  active
                                    ? 'bg-[color-mix(in_srgb,var(--doc-accent,var(--accent))_12%,transparent)] text-[var(--doc-accent,var(--accent))]'
                                    : 'text-[var(--fg-primary)] hover:bg-[color-mix(in_srgb,var(--doc-accent,var(--accent))_10%,transparent)] hover:text-[var(--doc-accent,var(--accent))]'
                                }`}
                              >
                                {item.label}
                              </button>
                            );
                          })}
                        </div>

                        {/* 第二行：列表、待办、代码、引用、高亮块快速切换 */}
                        <div className="mt-1 grid grid-cols-6 gap-0.5">
                          {row2Items.map((item) => {
                            const Icon = item.icon;
                            const active = currentMeta.id === item.id;
                            return (
                              <button
                                key={item.id}
                                type="button"
                                title={item.title}
                                onClick={() =>
                                  convertHoveredBlockTo(
                                    hoveredBlock.index,
                                    item.id,
                                    hoveredBlock.listItemIndex
                                  )
                                }
                                className={`mx-auto flex h-6 w-7 items-center justify-center rounded-md transition-colors cursor-pointer ${
                                  active
                                    ? 'bg-[color-mix(in_srgb,var(--doc-accent,var(--accent))_12%,transparent)] text-[var(--doc-accent,var(--accent))]'
                                    : 'text-[var(--sidebar-icon)] hover:bg-[color-mix(in_srgb,var(--doc-accent,var(--accent))_10%,transparent)] hover:text-[var(--doc-accent,var(--accent))]'
                                }`}
                              >
                                <Icon className="h-4 w-4" strokeWidth={2.2} />
                              </button>
                            );
                          })}
                        </div>

                        <div className="my-1.5 h-px bg-[var(--border-subtle)]" />
                      </>
                    )}

                    {/* 缩进和对齐子菜单 */}
                    <div
                      className="relative"
                      onMouseEnter={() => setBlockSubmenu('align')}
                    >
                      <button
                        type="button"
                        onClick={() => setBlockSubmenu((v) => (v === 'align' ? null : 'align'))}
                        className="flex w-full items-center gap-2 rounded-lg px-2.5 py-1.5 text-left hover:bg-[var(--bg-hover)] cursor-pointer"
                      >
                        <AlignLeft className="h-4 w-4 text-[var(--sidebar-icon)]" />
                        <span className="flex-1 truncate">{t('editor.blockMenu.alignAndIndent')}</span>
                        <ChevronRight className="h-3.5 w-3.5 text-[var(--fg-muted)]" />
                      </button>
                      {blockSubmenu === 'align' && (
                        <div className="absolute left-full top-0 z-50 ml-1.5 min-w-[144px] w-max rounded-xl border border-[var(--border-default)] bg-[var(--bg-elevated)] p-1.5 shadow-xl">
                          <button
                            type="button"
                            onClick={() => {
                              focusTopLevelBlock(hoveredBlock.index, hoveredBlock.listItemIndex);
                              setBlockAlignment('left');
                              closeBlockMenu();
                            }}
                            className="flex w-full items-center gap-2 whitespace-nowrap rounded-lg px-2.5 py-1.5 text-left hover:bg-[var(--bg-hover)] cursor-pointer"
                          >
                            <AlignLeft className="h-4 w-4 shrink-0 text-[var(--sidebar-icon)]" />
                            {t('editor.blockMenu.alignLeft')}
                          </button>
                          <button
                            type="button"
                            onClick={() => {
                              focusTopLevelBlock(hoveredBlock.index, hoveredBlock.listItemIndex);
                              setBlockAlignment('center');
                              closeBlockMenu();
                            }}
                            className="flex w-full items-center gap-2 whitespace-nowrap rounded-lg px-2.5 py-1.5 text-left hover:bg-[var(--bg-hover)] cursor-pointer"
                          >
                            <AlignCenter className="h-4 w-4 shrink-0 text-[var(--sidebar-icon)]" />
                            {t('editor.blockMenu.alignCenter')}
                          </button>
                          <button
                            type="button"
                            onClick={() => {
                              focusTopLevelBlock(hoveredBlock.index, hoveredBlock.listItemIndex);
                              setBlockAlignment('right');
                              closeBlockMenu();
                            }}
                            className="flex w-full items-center gap-2 whitespace-nowrap rounded-lg px-2.5 py-1.5 text-left hover:bg-[var(--bg-hover)] cursor-pointer"
                          >
                            <AlignRight className="h-4 w-4 shrink-0 text-[var(--sidebar-icon)]" />
                            {t('editor.blockMenu.alignRight')}
                          </button>
                          <button
                            type="button"
                            onClick={() => {
                              focusTopLevelBlock(hoveredBlock.index, hoveredBlock.listItemIndex);
                              setBlockAlignment('justify');
                              closeBlockMenu();
                            }}
                            className="flex w-full items-center gap-2 whitespace-nowrap rounded-lg px-2.5 py-1.5 text-left hover:bg-[var(--bg-hover)] cursor-pointer"
                          >
                            <AlignJustify className="h-4 w-4 shrink-0 text-[var(--sidebar-icon)]" />
                            {t('editor.blockMenu.alignJustify')}
                          </button>
                          <div className="my-1 h-px bg-[var(--border-subtle)]" />
                          <button
                            type="button"
                            onClick={() => {
                              focusTopLevelBlock(hoveredBlock.index, hoveredBlock.listItemIndex);
                              adjustBlockIndent(1);
                              closeBlockMenu();
                            }}
                            className="flex w-full items-center gap-2 whitespace-nowrap rounded-lg px-2.5 py-1.5 text-left hover:bg-[var(--bg-hover)] cursor-pointer"
                          >
                            <IndentIncrease className="h-4 w-4 shrink-0 text-[var(--sidebar-icon)]" />
                            {t('editor.blockMenu.indentIncrease')}
                          </button>
                          <button
                            type="button"
                            onClick={() => {
                              focusTopLevelBlock(hoveredBlock.index, hoveredBlock.listItemIndex);
                              adjustBlockIndent(-1);
                              closeBlockMenu();
                            }}
                            className="flex w-full items-center gap-2 whitespace-nowrap rounded-lg px-2.5 py-1.5 text-left hover:bg-[var(--bg-hover)] cursor-pointer"
                          >
                            <IndentDecrease className="h-4 w-4 shrink-0 text-[var(--sidebar-icon)]" />
                            {t('editor.blockMenu.indentDecrease')}
                          </button>
                        </div>
                      )}
                    </div>

                    {/* 颜色子菜单（仅文字相关块显示） */}
                    {showTextColorMenu && (
                      <div
                        className="relative"
                        onMouseEnter={() => setBlockSubmenu('color')}
                      >
                        <button
                          type="button"
                          onClick={() => setBlockSubmenu((v) => (v === 'color' ? null : 'color'))}
                          className="flex w-full items-center gap-2 rounded-lg px-2.5 py-1.5 text-left hover:bg-[var(--bg-hover)] cursor-pointer"
                        >
                          <Palette className="h-4 w-4 text-[var(--sidebar-icon)]" />
                          <span className="flex-1 truncate">{t('common.color')}</span>
                          <ChevronRight className="h-3.5 w-3.5 text-[var(--fg-muted)]" />
                        </button>
                        {blockSubmenu === 'color' && (
                          <div className="absolute left-full top-0 z-50 ml-1.5">
                            <TextColorPickerPanel
                              activeTextColor={String(editor.getAttributes('textStyle').color ?? '')}
                              activeBgColor={String(editor.getAttributes('highlight').color ?? '')}
                              onPickTextColor={(val, opts) =>
                                applyHoveredBlockColor(
                                  hoveredBlock.index,
                                  val,
                                  opts?.closeMenu ?? true,
                                  hoveredBlock.listItemIndex
                                )
                              }
                              onPickBgColor={(val, opts) =>
                                applyHoveredBlockBgColor(
                                  hoveredBlock.index,
                                  val,
                                  opts?.closeMenu ?? true,
                                  hoveredBlock.listItemIndex
                                )
                              }
                              onReset={() =>
                                resetHoveredBlockColors(hoveredBlock.index, hoveredBlock.listItemIndex)
                              }
                            />
                          </div>
                        )}
                      </div>
                    )}

                    <div className="my-1.5 h-px bg-[var(--border-subtle)]" />

                    {/* 常用操作：剪切 / 复制 / 创建副本 / 删除 */}
                    <button
                      type="button"
                      onMouseEnter={() => setBlockSubmenu(null)}
                      onClick={() => cutHoveredBlock(hoveredBlock.index, hoveredBlock.listItemIndex)}
                      className="flex w-full items-center gap-2 rounded-lg px-2.5 py-1.5 text-left hover:bg-[var(--bg-hover)] cursor-pointer"
                    >
                      <Scissors className="h-4 w-4 text-[var(--sidebar-icon)]" />
                      {t('common.cut')}
                    </button>
                    <button
                      type="button"
                      onMouseEnter={() => setBlockSubmenu(null)}
                      onClick={() => copyHoveredBlock(hoveredBlock.index, hoveredBlock.listItemIndex)}
                      className="flex w-full items-center gap-2 rounded-lg px-2.5 py-1.5 text-left hover:bg-[var(--bg-hover)] cursor-pointer"
                    >
                      <Copy className="h-4 w-4 text-[var(--sidebar-icon)]" />
                      {t('common.copy')}
                    </button>
                    <button
                      type="button"
                      onMouseEnter={() => setBlockSubmenu(null)}
                      onClick={() =>
                        duplicateTopLevelBlock(hoveredBlock.index, hoveredBlock.listItemIndex)
                      }
                      className="flex w-full items-center gap-2 rounded-lg px-2.5 py-1.5 text-left hover:bg-[var(--bg-hover)] cursor-pointer"
                    >
                      <Repeat2 className="h-4 w-4 text-[var(--sidebar-icon)]" />
                      {t('actionButton.createCopy')}
                    </button>
                    <button
                      type="button"
                      onMouseEnter={() => setBlockSubmenu(null)}
                      onClick={() =>
                        deleteTopLevelBlock(hoveredBlock.index, hoveredBlock.listItemIndex)
                      }
                      className="flex w-full items-center gap-2 rounded-lg px-2.5 py-1.5 text-left text-red-500 hover:bg-red-500/10 cursor-pointer"
                    >
                      <Trash2 className="h-4 w-4" />
                      {t('common.delete')}
                    </button>

                    <div className="my-1.5 h-px bg-[var(--border-subtle)]" />

                    {/* 在下方添加子菜单 */}
                    <div
                      className="relative"
                      onMouseEnter={() => setBlockSubmenu('insertBelow')}
                    >
                      <button
                        type="button"
                        onClick={() =>
                          setBlockSubmenu((v) => (v === 'insertBelow' ? null : 'insertBelow'))
                        }
                        className="flex w-full items-center gap-2 rounded-lg px-2.5 py-1.5 text-left hover:bg-[var(--bg-hover)] cursor-pointer"
                      >
                        <PlusSquare className="h-4 w-4 text-[var(--sidebar-icon)]" />
                        <span className="flex-1 truncate">{t('editor.blockMenu.insertBelow')}</span>
                        <ChevronRight className="h-3.5 w-3.5 text-[var(--fg-muted)]" />
                      </button>
                      {blockSubmenu === 'insertBelow' && (
                        <div className="absolute bottom-0 left-full z-50 ml-1.5 min-w-[160px] w-max rounded-xl border border-[var(--border-default)] bg-[var(--bg-elevated)] p-1.5 shadow-xl">
                          <button
                            type="button"
                            onClick={() =>
                              insertBlockBelow(hoveredBlock.index, 'paragraph', hoveredBlock.listItemIndex)
                            }
                            className="flex w-full items-center gap-2 whitespace-nowrap rounded-lg px-2.5 py-1.5 text-left hover:bg-[var(--bg-hover)] cursor-pointer"
                          >
                            <Pilcrow className="h-4 w-4 shrink-0 text-[var(--sidebar-icon)]" />
                            {t('editor.blockTypes.paragraphFull')}
                          </button>
                          <button
                            type="button"
                            onClick={() =>
                              insertBlockBelow(hoveredBlock.index, 'h2', hoveredBlock.listItemIndex)
                            }
                            className="flex w-full items-center gap-2 whitespace-nowrap rounded-lg px-2.5 py-1.5 text-left hover:bg-[var(--bg-hover)] cursor-pointer"
                          >
                            <Heading2 className="h-4 w-4 shrink-0 text-[var(--sidebar-icon)]" />
                            {t('editor.blockTypes.h2')}
                          </button>
                          <button
                            type="button"
                            onClick={() =>
                              insertBlockBelow(hoveredBlock.index, 'bulletList', hoveredBlock.listItemIndex)
                            }
                            className="flex w-full items-center gap-2 whitespace-nowrap rounded-lg px-2.5 py-1.5 text-left hover:bg-[var(--bg-hover)] cursor-pointer"
                          >
                            <List className="h-4 w-4 shrink-0 text-[var(--sidebar-icon)]" />
                            {t('editor.blockTypes.bulletList')}
                          </button>
                          <button
                            type="button"
                            onClick={() =>
                              insertBlockBelow(hoveredBlock.index, 'taskList', hoveredBlock.listItemIndex)
                            }
                            className="flex w-full items-center gap-2 whitespace-nowrap rounded-lg px-2.5 py-1.5 text-left hover:bg-[var(--bg-hover)] cursor-pointer"
                          >
                            <CheckSquare className="h-4 w-4 shrink-0 text-[var(--sidebar-icon)]" />
                            {t('editor.blockTypes.task')}
                          </button>
                          <button
                            type="button"
                            onClick={() =>
                              insertBlockBelow(hoveredBlock.index, 'codeBlock', hoveredBlock.listItemIndex)
                            }
                            className="flex w-full items-center gap-2 whitespace-nowrap rounded-lg px-2.5 py-1.5 text-left hover:bg-[var(--bg-hover)] cursor-pointer"
                          >
                            <CodeBlockMenuIcon className="h-4 w-4 shrink-0 text-[var(--sidebar-icon)]" />
                            {t('editor.blockTypes.codeBlock')}
                          </button>
                          <button
                            type="button"
                            onClick={() =>
                              insertBlockBelow(hoveredBlock.index, 'table', hoveredBlock.listItemIndex)
                            }
                            className="flex w-full items-center gap-2 whitespace-nowrap rounded-lg px-2.5 py-1.5 text-left hover:bg-[var(--bg-hover)] cursor-pointer"
                          >
                            <TableIcon className="h-4 w-4 shrink-0 text-[var(--sidebar-icon)]" />
                            {t('editor.blockTypes.table')}
                          </button>
                          {capabilities.allowHighlightBlock && (
                            <button
                              type="button"
                              onClick={() =>
                                insertBlockBelow(
                                  hoveredBlock.index,
                                  'highlightBlock',
                                  hoveredBlock.listItemIndex
                                )
                              }
                              className="flex w-full items-center gap-2 whitespace-nowrap rounded-lg px-2.5 py-1.5 text-left hover:bg-[var(--bg-hover)] cursor-pointer"
                            >
                              <HighlightBlockIcon className="h-4 w-4 shrink-0 text-[var(--sidebar-icon)]" />
                              {t('editor.blockTypes.highlightBlock')}
                            </button>
                          )}
                          <button
                            type="button"
                            onClick={() =>
                              insertBlockBelow(hoveredBlock.index, 'hr', hoveredBlock.listItemIndex)
                            }
                            className="flex w-full items-center gap-2 whitespace-nowrap rounded-lg px-2.5 py-1.5 text-left hover:bg-[var(--bg-hover)] cursor-pointer"
                          >
                            <DividerMenuIcon className="h-4 w-4 shrink-0 text-[var(--sidebar-icon)]" />
                            {t('editor.blockTypes.hr')}
                          </button>
                        </div>
                      )}
                    </div>
                  </div>
                  );
                })()}
              </div>
            );
          })()}

          {/* 选中文本浮动格式化工具栏（纯 React 定位渲染，彻底规避 Tippy DOM 剥离冲突） */}
          {editor.isEditable && bubblePos && (
            <div
              ref={bubbleToolbarRef}
              data-bubble-toolbar-root="true"
              style={{ top: `${bubblePos.top}px`, left: `${bubblePos.left}px` }}
              onMouseDown={(e) => {
                e.stopPropagation();
                if (!(e.target instanceof HTMLInputElement)) {
                  e.preventDefault();
                }
              }}
              className="absolute z-30 flex items-center gap-1 rounded-xl border border-[var(--border-default)] bg-[var(--bg-elevated)] p-1.5 text-[var(--fg-primary)] shadow-[var(--shadow-lg)]"
            >
              {(() => {
                const { $from } = editor.state.selection;
                const topIdx = $from.depth > 0 ? $from.index(0) : -1;
                const blockMeta = getBlockStyleMeta(topIdx);
                const allowedIds = [
                  'paragraph',
                  'h1',
                  'h2',
                  'h3',
                  'h4',
                  'h5',
                  'orderedList',
                  'bulletList',
                  'taskList',
                  'codeBlock',
                  'blockquote',
                  'highlightBlock',
                ] as const;
                if (topIdx < 0 || !allowedIds.includes(blockMeta.id as (typeof allowedIds)[number])) {
                  return null;
                }
                const menuItems: Array<{
                  id: (typeof allowedIds)[number];
                  label: string;
                  icon: React.ReactNode;
                  dividerBefore?: boolean;
                }> = [
                  { id: 'paragraph', label: t('editor.blockTypes.paragraph'), icon: <span className="text-[13px] font-semibold leading-none">T</span> },
                  { id: 'h1', label: t('editor.blockTypes.h1'), icon: <span className="text-[12px] font-semibold leading-none">H1</span> },
                  { id: 'h2', label: t('editor.blockTypes.h2'), icon: <span className="text-[12px] font-semibold leading-none">H2</span> },
                  { id: 'h3', label: t('editor.blockTypes.h3'), icon: <span className="text-[12px] font-semibold leading-none">H3</span> },
                  { id: 'h4', label: t('editor.blockTypes.h4'), icon: <span className="text-[12px] font-semibold leading-none">H4</span> },
                  { id: 'h5', label: t('editor.blockTypes.h5'), icon: <span className="text-[12px] font-semibold leading-none">H5</span> },
                  { id: 'orderedList', label: t('editor.blockTypes.orderedList'), icon: <ListOrdered className="h-4 w-4" strokeWidth={2} /> },
                  { id: 'bulletList', label: t('editor.blockTypes.bulletList'), icon: <List className="h-4 w-4" strokeWidth={2} /> },
                  { id: 'taskList', label: t('editor.blockTypes.task'), icon: <CheckSquare className="h-4 w-4" strokeWidth={2} /> },
                  { id: 'codeBlock', label: t('editor.blockTypes.codeBlock'), icon: <CodeBlockMenuIcon className="h-4 w-4" /> },
                  { id: 'blockquote', label: t('editor.blockTypes.blockquote'), icon: <QuoteMenuIcon className="h-4 w-4" />, dividerBefore: true },
                  ...(capabilities.allowHighlightBlock
                    ? [{ id: 'highlightBlock' as const, label: t('editor.blockTypes.highlightBlock'), icon: <HighlightBlockIcon className="h-4 w-4" /> }]
                    : []),
                ];
                return (
                  <>
                    <div className="relative">
                      <button
                        type="button"
                        onClick={() => {
                          setBubbleColorOpen(false);
                          setBubbleAlignOpen(false);
                          setLinkPopoverOpen(false);
                          setBubbleBlockTypeOpen((v) => !v);
                        }}
                        title={t('editor.bubble.switchBlockType', { label: blockMeta.label })}
                        className={`flex h-8 items-center gap-0.5 rounded-lg border px-1.5 transition-colors cursor-pointer ${
                          bubbleBlockTypeOpen
                            ? 'border-[var(--border-strong)] bg-[var(--bg-hover)]'
                            : 'border-transparent hover:bg-[var(--bg-hover)]'
                        }`}
                      >
                        <span className="flex h-5 min-w-[18px] items-center justify-center text-[13px] font-semibold leading-none text-[var(--fg-primary)]">
                          {blockMeta.badge}
                        </span>
                        <span className="flex items-center justify-center text-[var(--fg-muted)]">
                          {bubbleBlockTypeOpen ? (
                            <ChevronUp className="h-3.5 w-3.5" />
                          ) : (
                            <ChevronDown className="h-3.5 w-3.5" />
                          )}
                        </span>
                      </button>
                      {bubbleBlockTypeOpen && (
                        <div className="sedge-scroll absolute left-0 top-full z-40 mt-2 max-h-[360px] w-[168px] overflow-y-auto rounded-xl border border-[var(--border-default)] bg-[var(--bg-elevated)] p-1.5 font-[family-name:var(--font-ui)] shadow-xl">
                          {menuItems.map((item) => {
                            const active = blockMeta.id === item.id;
                            return (
                              <React.Fragment key={item.id}>
                                {item.dividerBefore && (
                                  <div className="my-1 h-px bg-[var(--border-subtle)]" />
                                )}
                                <button
                                  type="button"
                                  onClick={() => {
                                    convertHoveredBlockTo(topIdx, item.id);
                                    setBubbleBlockTypeOpen(false);
                                  }}
                                  className={`flex w-full items-center gap-2.5 rounded-lg px-2 py-1.5 text-left text-[13px] transition-colors cursor-pointer ${
                                    active
                                      ? 'bg-[color-mix(in_srgb,var(--doc-accent,var(--accent))_10%,transparent)] font-medium text-[var(--doc-accent,var(--accent))]'
                                      : 'text-[var(--fg-primary)] hover:bg-[var(--bg-hover)]'
                                  }`}
                                >
                                  <span
                                    className={`flex h-4 w-5 shrink-0 items-center justify-center ${
                                      active ? 'text-[var(--doc-accent,var(--accent))]' : 'text-[var(--sidebar-icon)]'
                                    }`}
                                  >
                                    {item.icon}
                                  </span>
                                  <span className="flex-1 truncate">{item.label}</span>
                                  {active && <Check className="h-3.5 w-3.5 shrink-0" />}
                                </button>
                              </React.Fragment>
                            );
                          })}
                        </div>
                      )}
                    </div>
                    <span className="mx-0.5 h-4 w-px bg-[var(--border-default)]" aria-hidden="true" />
                  </>
                );
              })()}
              <button
                type="button"
                onClick={() => editor.chain().focus().toggleBold().run()}
                className={`flex h-8 w-8 items-center justify-center rounded-lg transition-colors cursor-pointer ${
                  editor.isActive('bold') ? 'bg-[var(--accent-soft)] text-[var(--accent)]' : 'hover:bg-[var(--bg-hover)]'
                }`}
                title={t('editor.bubble.bold')}
              >
                <Bold className="h-[18px] w-[18px]" />
              </button>
              <button
                type="button"
                onClick={() => editor.chain().focus().toggleItalic().run()}
                className={`flex h-8 w-8 items-center justify-center rounded-lg transition-colors cursor-pointer ${
                  editor.isActive('italic') ? 'bg-[var(--accent-soft)] text-[var(--accent)]' : 'hover:bg-[var(--bg-hover)]'
                }`}
                title={t('editor.bubble.italic')}
              >
                <Italic className="h-[18px] w-[18px]" />
              </button>
              {capabilities.allowUnderline && (
                <button
                  type="button"
                  onClick={() => editor.chain().focus().toggleUnderline().run()}
                  className={`flex h-8 w-8 items-center justify-center rounded-lg transition-colors cursor-pointer ${
                    editor.isActive('underline') ? 'bg-[var(--accent-soft)] text-[var(--accent)]' : 'hover:bg-[var(--bg-hover)]'
                  }`}
                  title={t('editor.bubble.underline')}
                >
                  <UnderlineIcon className="h-[18px] w-[18px]" />
                </button>
              )}
              <button
                type="button"
                onClick={() => editor.chain().focus().toggleStrike().run()}
                className={`flex h-8 w-8 items-center justify-center rounded-lg transition-colors cursor-pointer ${
                  editor.isActive('strike') ? 'bg-[var(--accent-soft)] text-[var(--accent)]' : 'hover:bg-[var(--bg-hover)]'
                }`}
                title={t('editor.bubble.strike')}
              >
                <Strikethrough className="h-[18px] w-[18px]" />
              </button>
              <button
                type="button"
                onClick={() => editor.chain().focus().toggleCode().run()}
                className={`flex h-8 w-8 items-center justify-center rounded-lg transition-colors cursor-pointer ${
                  editor.isActive('code') ? 'bg-[var(--accent-soft)] text-[var(--accent)]' : 'hover:bg-[var(--bg-hover)]'
                }`}
                title={t('editor.bubble.inlineCode')}
              >
                <Code className="h-[18px] w-[18px]" />
              </button>
              {capabilities.allowTextColorAndHighlight && (() => {
                const activeTextColor = String(editor.getAttributes('textStyle').color ?? '');
                const activeBgColor = String(editor.getAttributes('highlight').color ?? '');
                return (
                  <div className="relative">
                    <button
                      type="button"
                      onClick={() => {
                        setBubbleBlockTypeOpen(false);
                        setBubbleAlignOpen(false);
                        setBubbleColorOpen((v) => !v);
                      }}
                      title={t('editor.bubble.textAndBgColor')}
                      className={`flex h-8 items-center overflow-hidden rounded-lg border transition-colors cursor-pointer ${
                        bubbleColorOpen
                          ? 'border-[var(--border-strong)] bg-[var(--bg-hover)]'
                          : 'border-transparent hover:bg-[var(--bg-hover)]'
                      }`}
                    >
                      <span
                        className="flex h-full w-8 items-center justify-center text-[15px] font-semibold leading-none"
                        style={{
                          color: activeTextColor || 'var(--fg-primary)',
                          backgroundColor: activeBgColor || 'transparent',
                        }}
                      >
                        A
                      </span>
                      <span className="flex h-full w-5 items-center justify-center text-[var(--fg-muted)]">
                        {bubbleColorOpen ? (
                          <ChevronUp className="h-3.5 w-3.5" />
                        ) : (
                          <ChevronDown className="h-3.5 w-3.5" />
                        )}
                      </span>
                    </button>
                    {bubbleColorOpen && (
                      <div className="absolute left-1/2 top-full z-40 mt-2 -translate-x-1/2">
                        <TextColorPickerPanel
                          activeTextColor={activeTextColor}
                          activeBgColor={activeBgColor}
                          onPickTextColor={(val) => {
                            const chain = isTypingInColorPickerInput()
                              ? editor.chain()
                              : editor.chain().focus();
                            if (val) {
                              chain.setColor(val).run();
                            } else {
                              chain.unsetColor().run();
                            }
                          }}
                          onPickBgColor={(val) => {
                            const chain = isTypingInColorPickerInput()
                              ? editor.chain()
                              : editor.chain().focus();
                            if (val) {
                              chain.setHighlight({ color: val }).run();
                            } else {
                              chain.unsetHighlight().run();
                            }
                          }}
                          onReset={() => {
                            editor.chain().focus().unsetColor().unsetHighlight().run();
                          }}
                        />
                      </div>
                    )}
                  </div>
                );
              })()}
              <span className="mx-1 h-5 w-px bg-[var(--border-subtle)]" />
              {(() => {
                const rawAlign = String(
                  (editor.isActive('heading')
                    ? editor.getAttributes('heading').textAlign
                    : editor.getAttributes('paragraph').textAlign) ?? 'left'
                );
                const currentAlign: 'left' | 'center' | 'right' | 'justify' =
                  rawAlign === 'center' || rawAlign === 'right' || rawAlign === 'justify'
                    ? rawAlign
                    : 'left';
                const CurrentAlignIcon =
                  currentAlign === 'center'
                    ? AlignCenter
                    : currentAlign === 'right'
                      ? AlignRight
                      : currentAlign === 'justify'
                        ? AlignJustify
                        : AlignLeft;
                return (
                  <div className="relative">
                    <button
                      type="button"
                      onClick={() => {
                        setBubbleBlockTypeOpen(false);
                        setBubbleColorOpen(false);
                        setLinkPopoverOpen(false);
                        setBubbleAlignOpen((v) => !v);
                      }}
                      title={t('editor.bubble.alignAndIndent')}
                      className={`flex h-8 items-center gap-0.5 rounded-lg border px-1.5 transition-colors cursor-pointer ${
                        bubbleAlignOpen
                          ? 'border-[var(--border-strong)] bg-[var(--bg-hover)]'
                          : 'border-transparent hover:bg-[var(--bg-hover)]'
                      }`}
                    >
                      <CurrentAlignIcon className="h-[18px] w-[18px]" />
                      <ChevronDown className="h-3 w-3 text-[var(--fg-muted)]" />
                    </button>
                    {bubbleAlignOpen && (
                      <div className="absolute left-1/2 top-full z-40 mt-2 flex -translate-x-1/2 items-center gap-0.5 rounded-xl border border-[var(--border-default)] bg-[var(--bg-elevated)] p-1 shadow-[var(--shadow-lg)]">
                        {(
                          [
                            { id: 'left', label: t('editor.blockMenu.alignLeft'), Icon: AlignLeft },
                            { id: 'center', label: t('editor.blockMenu.alignCenter'), Icon: AlignCenter },
                            { id: 'right', label: t('editor.blockMenu.alignRight'), Icon: AlignRight },
                            { id: 'justify', label: t('editor.blockMenu.alignJustify'), Icon: AlignJustify },
                          ] as const
                        ).map(({ id, label, Icon }) => (
                          <button
                            key={id}
                            type="button"
                            title={label}
                            onClick={() => {
                              setBlockAlignment(id);
                              setBubbleAlignOpen(false);
                            }}
                            className={`flex h-8 w-8 items-center justify-center rounded-lg transition-colors cursor-pointer ${
                              currentAlign === id
                                ? 'bg-[var(--accent-soft)] text-[var(--accent)]'
                                : 'text-[var(--sidebar-icon)] hover:bg-[var(--bg-hover)]'
                            }`}
                          >
                            <Icon className="h-[18px] w-[18px]" />
                          </button>
                        ))}
                        <span className="mx-0.5 h-5 w-px bg-[var(--border-subtle)]" />
                        <button
                          type="button"
                          title={t('editor.blockMenu.indentIncrease')}
                          onClick={() => adjustBlockIndent(1)}
                          className="flex h-8 w-8 items-center justify-center rounded-lg text-[var(--sidebar-icon)] transition-colors hover:bg-[var(--bg-hover)] cursor-pointer"
                        >
                          <IndentIncrease className="h-[18px] w-[18px]" />
                        </button>
                        <button
                          type="button"
                          title={t('editor.blockMenu.indentDecrease')}
                          onClick={() => adjustBlockIndent(-1)}
                          className="flex h-8 w-8 items-center justify-center rounded-lg text-[var(--sidebar-icon)] transition-colors hover:bg-[var(--bg-hover)] cursor-pointer"
                        >
                          <IndentDecrease className="h-[18px] w-[18px]" />
                        </button>
                      </div>
                    )}
                  </div>
                );
              })()}
              <span className="mx-1 h-5 w-px bg-[var(--border-subtle)]" />
              <button
                type="button"
                onClick={captureCurrentFormat}
                aria-label={formatPainterStyle ? t('editor.bubble.cancelFormatPainter') : t('editor.bubble.formatPainter')}
                aria-pressed={Boolean(formatPainterStyle)}
                title={formatPainterStyle ? t('editor.bubble.formatPainterActiveTitle') : t('editor.bubble.formatPainterTitle')}
                className={`flex h-8 w-8 items-center justify-center rounded-lg transition-colors cursor-pointer ${
                  formatPainterStyle
                    ? 'bg-[var(--accent-soft)] text-[var(--accent)]'
                    : 'hover:bg-[var(--bg-hover)]'
                }`}
              >
                <Paintbrush className="h-[18px] w-[18px]" />
              </button>
              <span className="mx-1 h-5 w-px bg-[var(--border-subtle)]" />
              <div className="relative">
                <button
                  type="button"
                  onMouseDown={(e) => e.preventDefault()}
                  onClick={() => {
                    if (linkPopoverOpen) {
                      setLinkPopoverOpen(false);
                      setLinkError(null);
                      return;
                    }
                    const prev = editor.getAttributes('link').href as string | undefined;
                    setBubbleColorOpen(false);
                    setBubbleAlignOpen(false);
                    setLinkDraft(prev ?? 'https://');
                    setLinkError(null);
                    setLinkPopoverOpen(true);
                  }}
                  aria-label={t('editor.bubble.insertOrEditLink')}
                  className={`flex h-8 w-8 items-center justify-center rounded-lg transition-colors cursor-pointer ${
                    editor.isActive('link') || linkPopoverOpen
                      ? 'bg-[var(--accent-soft)] text-[var(--accent)]'
                      : 'hover:bg-[var(--bg-hover)]'
                  }`}
                  title={t('editor.bubble.insertOrEditLink')}
                >
                  <LinkMenuIcon className="h-[18px] w-[18px]" strokeWidth={1.9} />
                </button>
                {linkPopoverOpen && (
                  <div
                    onMouseDown={(e) => e.stopPropagation()}
                    className="absolute right-0 top-full z-50 mt-2 w-72 rounded-xl border border-[var(--border-default)] bg-[var(--bg-elevated)] p-2.5 shadow-xl"
                  >
                    <input
                      type="text"
                      autoFocus
                      value={linkDraft}
                      onChange={(e) => {
                        setLinkDraft(e.target.value);
                        if (linkError) setLinkError(null);
                      }}
                      onKeyDown={(e) => {
                        if (e.key === 'Escape') {
                          e.preventDefault();
                          setLinkPopoverOpen(false);
                          setLinkError(null);
                          editor.chain().focus().run();
                        } else if (e.key === 'Enter' && !e.nativeEvent.isComposing) {
                          e.preventDefault();
                          const cleanedUrl = linkDraft.trim();
                          if (!cleanedUrl) {
                            editor.chain().focus().unsetLink().run();
                            setLinkPopoverOpen(false);
                            setLinkError(null);
                          } else if (/^(?:https?:|mailto:|\/|#)/i.test(cleanedUrl)) {
                            editor.chain().focus().setLink({ href: cleanedUrl }).run();
                            setLinkPopoverOpen(false);
                            setLinkError(null);
                          } else {
                            setLinkError(t('linkToolbar.invalidUrlHint'));
                          }
                        }
                      }}
                      placeholder="https://example.com"
                      className="selectable-text w-full rounded-lg border border-[var(--border-subtle)] bg-[var(--bg-app)] px-2.5 py-1.5 text-xs text-[var(--fg-primary)] outline-none focus:border-[var(--accent)]"
                    />
                    {linkError && (
                      <div className="mt-1 text-[11px] text-[var(--danger)]">{linkError}</div>
                    )}
                    <div className="mt-2 flex items-center justify-between gap-2">
                      {editor.isActive('link') ? (
                        <button
                          type="button"
                          onClick={() => {
                            editor.chain().focus().unsetLink().run();
                            setLinkPopoverOpen(false);
                            setLinkError(null);
                          }}
                          className="whitespace-nowrap rounded px-2 py-1 text-[11px] text-[var(--danger)] hover:bg-[var(--danger)]/10 cursor-pointer"
                        >
                          {t('linkToolbar.removeLink')}
                        </button>
                      ) : (
                        <span className="text-[11px] text-[var(--fg-muted)]">{t('linkToolbar.enterToConfirmEscToCancel')}</span>
                      )}
                      <div className="flex items-center gap-1.5">
                        <button
                          type="button"
                          onClick={() => {
                            setLinkPopoverOpen(false);
                            setLinkError(null);
                            editor.chain().focus().run();
                          }}
                          className="whitespace-nowrap rounded-lg border border-[var(--border-subtle)] px-2.5 py-1 text-[11px] text-[var(--fg-secondary)] hover:bg-[var(--bg-muted)] cursor-pointer"
                        >
                          {t('common.cancel')}
                        </button>
                        <button
                          type="button"
                          onClick={() => {
                            const cleanedUrl = linkDraft.trim();
                            if (!cleanedUrl) {
                              editor.chain().focus().unsetLink().run();
                              setLinkPopoverOpen(false);
                              setLinkError(null);
                            } else if (/^(?:https?:|mailto:|\/|#)/i.test(cleanedUrl)) {
                              editor.chain().focus().setLink({ href: cleanedUrl }).run();
                              setLinkPopoverOpen(false);
                              setLinkError(null);
                            } else {
                              setLinkError(t('linkToolbar.invalidUrlHint'));
                            }
                          }}
                          className="whitespace-nowrap rounded-lg bg-[var(--accent)] px-2.5 py-1 text-[11px] font-medium text-[var(--accent-fg)] hover:opacity-90 cursor-pointer"
                        >
                          {t('linkToolbar.apply')}
                        </button>
                      </div>
                    </div>
                  </div>
                )}
              </div>
            </div>
          )}




          {/* 添加图标 / 添加封面操作栏与标题输入区 */}
          {!embedded && !headless && (
          <div ref={headerPickerRef} className="group/doc-header relative mb-3">

            {/* 标题上方快捷操作栏：添加图标 / 添加封面 / 文档属性（悬停标题区淡入，保持阅读画面纯净） */}
            {editor.isEditable && (!docIcon || !docCover || showDocProperties) && (
              <div
                className={`mb-1.5 flex items-center gap-2 text-[13px] text-[var(--fg-muted)] transition-opacity duration-150 ${
                  iconPickerOpen || coverPickerOpen
                    ? 'opacity-100'
                    : 'opacity-0 group-hover/doc-header:opacity-100 focus-within:opacity-100'
                }`}
              >
                {!docIcon && (
                  <button
                    type="button"
                    onClick={() => {
                      setCoverPickerOpen(false);
                      setIconPickerOpen((v) => !v);
                    }}
                    className="inline-flex items-center gap-1.5 rounded-md px-1.5 py-1 transition-colors hover:bg-[var(--bg-hover)] hover:text-[var(--fg-primary)] cursor-pointer"
                  >
                    <SmilePlus className="h-4 w-4" />
                    <span>{t('editor.header.addIcon')}</span>
                  </button>
                )}
                {!docCover && (
                  <button
                    type="button"
                    onClick={() => {
                      setIconPickerOpen(false);
                      setCoverPickerOpen((v) => !v);
                    }}
                    className="inline-flex items-center gap-1.5 rounded-md px-1.5 py-1 transition-colors hover:bg-[var(--bg-hover)] hover:text-[var(--fg-primary)] cursor-pointer"
                  >
                    <ImageIcon className="h-4 w-4" />
                    <span>{t('editor.header.addCover')}</span>
                  </button>
                )}
                {showDocProperties &&
                  (docProperties.length > 0 ? (
                    <button
                      type="button"
                      onClick={() => {
                        setPropCtxMenu(null);
                        updateDocProperties([]);
                      }}
                      className="inline-flex items-center gap-1.5 rounded-md px-1.5 py-1 transition-colors hover:bg-[var(--bg-hover)] hover:text-[var(--danger)] cursor-pointer"
                    >
                      <SlidersHorizontal className="h-4 w-4" />
                      <span>{t('editor.header.removeProperties')}</span>
                    </button>
                  ) : (
                    <button
                      type="button"
                      onClick={() => {
                        updateDocProperties([
                          { key: t('properties.defaultPropertyName'), type: 'text', value: '' },
                        ]);
                      }}
                      className="inline-flex items-center gap-1.5 rounded-md px-1.5 py-1 transition-colors hover:bg-[var(--bg-hover)] hover:text-[var(--fg-primary)] cursor-pointer"
                    >
                      <SlidersHorizontal className="h-4 w-4" />
                      <span>{t('editor.header.addProperties')}</span>
                    </button>
                  ))}
              </div>
            )}

            {/* 全量表情图标选择面板（支持搜索、随机、最近与分类跳转，遵循 Fluent / 系统 样式） */}
            {iconPickerOpen && editor.isEditable && (
              <EmojiPickerPopover
                selectedEmoji={docIcon}
                styleMode={emojiStyle}
                onSelect={(emoji) => {
                  updateDocHeaderMeta(emoji, docCover);
                  setIconPickerOpen(false);
                }}
                onRemove={() => {
                  updateDocHeaderMeta('', docCover);
                  setIconPickerOpen(false);
                }}
              />
            )}

            {/* 封面选择面板（预设色板 + 本地图片上传） */}
            {coverPickerOpen && editor.isEditable && (
              <div className="absolute left-0 top-full z-40 mt-1 w-80 rounded-xl border border-[var(--border-default)] bg-[var(--bg-elevated)] p-3 shadow-[var(--shadow-xl)]">
                <div className="mb-2 flex items-center justify-between text-xs text-[var(--fg-muted)]">
                  <span>{t('editor.cover.chooseCover')}</span>
                  {docCover && (
                    <button
                      type="button"
                      onClick={() => {
                        updateDocHeaderMeta(docIcon, '');
                        setCoverPickerOpen(false);
                      }}
                      className="rounded px-1.5 py-0.5 text-[11px] text-[var(--danger)] hover:bg-[var(--danger-soft)] cursor-pointer"
                    >
                      {t('editor.cover.removeCover')}
                    </button>
                  )}
                </div>
                <div className="grid grid-cols-4 gap-2">
                  {DOC_COVER_PRESETS.map((preset) => (
                    <button
                      key={preset.key}
                      type="button"
                      title={t(preset.labelKey)}
                      onClick={() => {
                        updateDocHeaderMeta(docIcon, preset.value);
                        setCoverPickerOpen(false);
                      }}
                      className="h-10 w-full rounded-lg border border-black/10 transition-transform hover:scale-[1.03] cursor-pointer"
                      style={{ background: preset.value }}
                    />
                  ))}
                </div>
                {onOpenAssetPicker && (
                  <button
                    type="button"
                    onClick={() => {
                      setCoverPickerOpen(false);
                      onOpenAssetPicker((assetSubPath) => {
                        updateDocHeaderMeta(docIcon, `asset:${assetSubPath}`);
                      });
                    }}
                    className="mt-2.5 flex w-full items-center justify-center gap-1.5 rounded-lg border border-[var(--border-default)] bg-[var(--bg-surface)] py-1.5 text-xs font-medium text-[var(--fg-primary)] hover:bg-[var(--bg-hover)] cursor-pointer"
                  >
                    <ImagePlus className="h-3.5 w-3.5" />
                    {t('editor.cover.pickLocalImage')}
                  </button>
                )}
              </div>
            )}

            {/* 文档标题输入区：大纲图标始终锚定在标题左侧，文档图标紧贴标题左侧同行显示 */}
            <div ref={titleRowRef} className="relative flex items-center">
              <div
                className={`flex min-w-0 flex-1 items-center gap-2.5 ${
                  effectiveTitleStyle === 'hidden'
                    ? 'max-h-2 overflow-hidden opacity-0 transition-all duration-150 hover:max-h-16 hover:opacity-100 focus-within:max-h-16 focus-within:opacity-100'
                    : ''
                }`}
              >
                {docIcon && (
                  <button
                    type="button"
                    disabled={!editor.isEditable}
                    onClick={() => {
                      if (!editor.isEditable) return;
                      setCoverPickerOpen(false);
                      setIconPickerOpen((v) => !v);
                    }}
                    title={t('editor.header.changeOrRemoveIcon')}
                    style={{ border: 'none', boxShadow: 'none' }}
                    className={`inline-flex shrink-0 appearance-none items-center justify-center rounded-lg border-none bg-transparent p-0 shadow-none ring-0 outline-none focus:outline-none focus-visible:outline-none transition-colors hover:bg-[var(--bg-hover)] cursor-pointer ${
                      effectiveTitleStyle === 'small' ? 'h-8 w-8' : 'h-10 w-10'
                    }`}
                  >
                    <DocEmojiView
                      emoji={docIcon}
                      styleMode={emojiStyle}
                      size={effectiveTitleStyle === 'small' ? 24 : 30}
                    />
                  </button>
                )}
                <input
                  ref={titleInputRef}
                  type="text"
                  value={titleDraft}
                  disabled={effectiveReadOnly}
                  onChange={(e) => setTitleDraft(e.target.value)}
                  onBlur={commitTitleRename}
                  onKeyDown={(e) => {
                    if (e.nativeEvent.isComposing || e.keyCode === 229) return;
                    if (
                      e.key === 'Enter' ||
                      (e.key === 'Tab' && !e.shiftKey && !e.ctrlKey && !e.metaKey && !e.altKey)
                    ) {
                      e.preventDefault();
                      pendingBodyFocusRef.current = true;
                      commitTitleRename();
                      editor.commands.focus('start');
                    }
                  }}
                  placeholder={t('editor.placeholders.title')}
                  data-title-style={effectiveTitleStyle === 'small' ? 'small' : 'default'}
                  className="sedge-doc-title-input min-w-0 flex-1 bg-transparent font-bold tracking-tight text-[var(--doc-heading-color,var(--fg-primary))] placeholder:text-[var(--fg-muted)]/60 outline-none"
                />
              </div>
            </div>

            {/* 文档信息（点击可选择显示创建时间/最近修改时间或快捷关闭） */}
            {showDocInfo && (
              <div ref={docInfoMenuRef} className="relative mt-2 inline-flex flex-col items-start">
                <button
                  type="button"
                  onClick={() => setDocInfoMenuOpen((v) => !v)}
                  title={t('editor.header.docInfoTitle')}
                  className="inline-flex flex-wrap items-center gap-4 rounded-md px-1.5 py-0.5 -ml-1.5 text-[12px] text-[var(--fg-muted)] transition-colors hover:bg-[var(--bg-hover)] hover:text-[var(--fg-secondary)] cursor-pointer"
                >
                  {docInfoShowCreated && (
                    <span className="inline-flex items-center gap-1">
                      <Clock className="h-3 w-3" />
                      {t('editor.header.createdAt', {
                        time: formatDocTimestamp(
                          docCreatedAt ||
                            (createdAtMs && Number.isFinite(createdAtMs)
                              ? new Date(createdAtMs).toISOString()
                              : undefined) ||
                            docUpdatedAt ||
                            (updatedAtMs && Number.isFinite(updatedAtMs)
                              ? new Date(updatedAtMs).toISOString()
                              : undefined)
                        ),
                      })}
                    </span>
                  )}
                  {docInfoShowUpdated && (
                    <span>
                      {t('editor.header.updatedAt', {
                        time: formatDocTimestamp(
                          docUpdatedAt ||
                            (updatedAtMs && Number.isFinite(updatedAtMs)
                              ? new Date(updatedAtMs).toISOString()
                              : undefined)
                        ),
                      })}
                    </span>
                  )}
                  {!docInfoShowCreated && !docInfoShowUpdated && (
                    <span className="inline-flex items-center gap-1">
                      <Clock className="h-3 w-3" />
                      {t('editor.header.docInfoEmpty')}
                    </span>
                  )}
                </button>
                {docInfoMenuOpen && (
                  <div className="absolute left-0 top-full z-40 mt-1.5 min-w-48 w-max rounded-xl border border-[var(--border-default)] bg-[var(--bg-elevated)] p-1.5 font-[family-name:var(--font-ui)] text-sm text-[var(--fg-primary)] shadow-xl">
                    <div className="px-2 py-1 text-xs font-medium text-[var(--fg-muted)]">
                      {t('editor.header.showDocInfo')}
                    </div>
                    <button
                      type="button"
                      onClick={() => {
                        const next = !docInfoShowCreated;
                        persistDocInfoSettings({
                          docInfoShowCreated: next,
                          showDocInfo: next || docInfoShowUpdated,
                        });
                      }}
                      className="flex w-full items-center justify-between gap-2 rounded-md px-2 py-1.5 text-left whitespace-nowrap transition-colors hover:bg-[var(--bg-hover)] cursor-pointer"
                    >
                      <span>{t('editor.header.createdTime')}</span>
                      {docInfoShowCreated && <Check className="h-3.5 w-3.5 text-[var(--accent)]" />}
                    </button>
                    <button
                      type="button"
                      onClick={() => {
                        const next = !docInfoShowUpdated;
                        persistDocInfoSettings({
                          docInfoShowUpdated: next,
                          showDocInfo: docInfoShowCreated || next,
                        });
                      }}
                      className="flex w-full items-center justify-between gap-2 rounded-md px-2 py-1.5 text-left whitespace-nowrap transition-colors hover:bg-[var(--bg-hover)] cursor-pointer"
                    >
                      <span>{t('editor.header.lastModifiedTime')}</span>
                      {docInfoShowUpdated && <Check className="h-3.5 w-3.5 text-[var(--accent)]" />}
                    </button>
                    <div className="my-1 h-px bg-[var(--border-subtle)]" />
                    <button
                      type="button"
                      onClick={() => {
                        setDocInfoMenuOpen(false);
                        persistDocInfoSettings({
                          showDocInfo: false,
                          docInfoShowCreated: false,
                          docInfoShowUpdated: false,
                        });
                      }}
                      className="flex w-full items-center gap-1.5 rounded-lg px-2.5 py-1.5 text-left whitespace-nowrap text-red-500 transition-colors hover:bg-red-500/10 cursor-pointer"
                    >
                      <X className="h-3.5 w-3.5" />
                      <span>{t('editor.header.closeDocInfo')}</span>
                    </button>
                  </div>
                )}
              </div>
            )}

            {/* 文档属性（仅在存在属性时展示；无属性时通过标题上方「添加属性」创建） */}
            {showDocProperties && docProperties.length > 0 && (
              <DocumentPropertiesPanel
                properties={docProperties}
                editable={editor.isEditable}
                onChange={updateDocProperties}
              />
            )}
          </div>
          )}

          {/* 编辑器正文内容 */}
          <div onPointerDown={handleDirectAtomBlockPointerDown}>
            <EditorContent editor={editor} />
          </div>

          {/* 表格增强操作浮层（行列边界中线点插入 + 导轨快捷菜单） */}
          <TableOverlayControls editor={editor} containerRef={containerRef} />

          {/* 超链接悬停浮动工具条 */}
          <LinkHoverToolbar editor={editor} containerRef={containerRef} />

          {/* "/" 快捷面板插入超链接编辑框 */}
          {slashLinkDialog && (
            <div
              ref={slashLinkRef}
              contentEditable={false}
              onMouseDown={(e) => e.stopPropagation()}
              style={{
                top: `${slashLinkDialog.top}px`,
                left: `${slashLinkDialog.left}px`,
                ...(slashLinkDialog.placement === 'top' ? { transform: 'translateY(-100%)' } : {}),
              }}
              className="absolute z-40 select-none"
            >
              <LinkEditPanel
                autoFocusField="text"
                onConfirm={({ text, url }) => {
                  const insertPos = Math.min(
                    Math.max(0, slashLinkDialog.from),
                    editor.state.doc.content.size
                  );
                  setSlashLinkDialog(null);
                  editor
                    .chain()
                    .focus()
                    .insertContentAt(insertPos, {
                      type: 'text',
                      text,
                      marks: [{ type: 'link', attrs: { href: url } }],
                    })
                    .run();
                }}
                onCancel={() => {
                  setSlashLinkDialog(null);
                  editor.chain().focus().run();
                }}
              />
            </div>
          )}

          {/* "/" 斜杠命令菜单 与 "[[" 文档引用联想浮层 */}
          {triggerPopup && (
            <div
              data-trigger-popup="true"
              style={{
                top: `${triggerPopup.top}px`,
                left: `${triggerPopup.left}px`,
                ...(triggerPopup.placement === 'top' ? { transform: 'translateY(-100%)' } : {}),
              }}
              onMouseDown={(e) => {
                e.preventDefault();
                e.stopPropagation();
              }}
              className="absolute z-30 w-[280px] overflow-hidden rounded-xl border border-[var(--border-default)] bg-[var(--bg-elevated)] font-[family-name:var(--font-ui)] text-sm text-[var(--fg-primary)] shadow-xl"
            >
              {triggerPopup.kind === 'slash' ? (() => {
                const basicItems = filteredSlashItems
                  .map((cmd, flatIdx) => ({ cmd, flatIdx }))
                  .filter((entry) => entry.cmd.group === 'basic');
                const commonItems = filteredSlashItems
                  .map((cmd, flatIdx) => ({ cmd, flatIdx }))
                  .filter((entry) => entry.cmd.group === 'common');
                const collabItems = filteredSlashItems
                  .map((cmd, flatIdx) => ({ cmd, flatIdx }))
                  .filter((entry) => entry.cmd.group === 'collab');

                return (
                  <div
                    style={{ maxHeight: `${triggerPopup.maxHeight}px` }}
                    className="sedge-scroll overflow-y-auto px-1.5 pb-1.5 pt-2"
                  >
                    {filteredSlashItems.length === 0 ? (
                      <div className="px-2 py-3 text-center text-[var(--fg-muted)]">
                        {t('editor.slash.noMatch')}
                      </div>
                    ) : (
                      <>
                        {basicItems.length > 0 && (
                          <div>
                            <div className="px-1.5 pb-1 pt-0.5 text-xs font-medium text-[var(--fg-muted)]">
                              {t('editor.slash.groups.basic')}
                            </div>
                            <div className="grid grid-cols-6 gap-1">
                              {basicItems.map(({ cmd, flatIdx }) => {
                                const Icon = cmd.icon;
                                const headingMatch = /^h([1-5])$/.exec(cmd.id);
                                const isActive = flatIdx === selectedIndex;
                                return (
                                  <button
                                    key={cmd.id}
                                    type="button"
                                    title={cmd.title}
                                    data-slash-active={isActive ? 'true' : undefined}
                                    onMouseEnter={() => setSelectedIndex(flatIdx)}
                                    onMouseDown={(e) => {
                                      e.preventDefault();
                                      cmd.run();
                                    }}
                                    className={`mx-auto flex h-7 w-8 items-center justify-center rounded-lg font-medium [-webkit-text-stroke:0.25px_currentColor] transition-colors cursor-pointer ${
                                      isActive
                                        ? 'bg-[color-mix(in_srgb,var(--doc-accent,var(--accent))_12%,transparent)] text-[var(--doc-accent,var(--accent))]'
                                        : 'text-[var(--sidebar-icon)] hover:bg-[color-mix(in_srgb,var(--doc-accent,var(--accent))_10%,transparent)] hover:text-[var(--doc-accent,var(--accent))]'
                                    }`}
                                  >
                                    {headingMatch ? (
                                      <span className="text-[12px] leading-none">
                                        H{headingMatch[1]}
                                      </span>
                                    ) : (
                                      <Icon className="h-4 w-4" strokeWidth={2.2} />
                                    )}
                                  </button>
                                );
                              })}
                            </div>
                          </div>
                        )}

                        {basicItems.length > 0 && commonItems.length > 0 && (
                          <div className="my-1.5 h-px bg-[var(--border-subtle)]" />
                        )}

                        {commonItems.length > 0 && (
                          <div>
                            <div className="px-1.5 pb-1 pt-0.5 text-xs font-medium text-[var(--fg-muted)]">
                              {t('editor.slash.groups.common')}
                            </div>
                            <div className="space-y-0.5">
                              {commonItems.map(({ cmd, flatIdx }) => {
                                const Icon = cmd.icon;
                                const isColumns = cmd.id === 'columns';
                                const isButton = cmd.id === 'button';
                                return (
                                  <button
                                    key={cmd.id}
                                    type="button"
                                    data-slash-active={flatIdx === selectedIndex ? 'true' : undefined}
                                    onMouseEnter={(e) => {
                                      setSelectedIndex(flatIdx);
                                      if (isColumns) {
                                        const r = e.currentTarget.getBoundingClientRect();
                                        const popupEl = e.currentTarget.closest('[data-trigger-popup]');
                                        const pr = popupEl ? popupEl.getBoundingClientRect() : r;
                                        const fitsRight = pr.right + 196 <= window.innerWidth;
                                        setSlashButtonMenu(null);
                                        setSlashColumnPicker({
                                          top: Math.max(8, Math.min(r.top - 10, window.innerHeight - 130)),
                                          left: fitsRight ? pr.right + 6 : Math.max(8, pr.left - 190),
                                        });
                                      } else if (isButton) {
                                        const r = e.currentTarget.getBoundingClientRect();
                                        const popupEl = e.currentTarget.closest('[data-trigger-popup]');
                                        const pr = popupEl ? popupEl.getBoundingClientRect() : r;
                                        const fitsRight = pr.right + 172 <= window.innerWidth;
                                        setSlashColumnPicker(null);
                                        setSlashButtonMenu({
                                          top: Math.max(8, Math.min(r.top - 6, window.innerHeight - 110)),
                                          left: fitsRight ? pr.right + 6 : Math.max(8, pr.left - 166),
                                        });
                                      } else {
                                        setSlashColumnPicker(null);
                                        setSlashButtonMenu(null);
                                      }
                                    }}
                                    onMouseDown={(e) => {
                                      e.preventDefault();
                                      cmd.run();
                                    }}
                                    className={`flex w-full items-center gap-2 rounded-md px-2 py-1.5 text-left transition-colors cursor-pointer ${
                                      flatIdx === selectedIndex
                                        ? 'bg-[var(--accent-soft)] text-[var(--fg-primary)]'
                                        : 'text-[var(--fg-primary)] hover:bg-[var(--bg-hover)]'
                                    }`}
                                  >
                                    <Icon className="h-4 w-4 shrink-0 text-[var(--sidebar-icon)]" strokeWidth={2.2} />
                                    <span className="flex-1 truncate">{cmd.title}</span>
                                    {(isColumns || isButton) && (
                                      <ChevronRight className="h-3.5 w-3.5 shrink-0 text-[var(--fg-muted)]" />
                                    )}
                                  </button>
                                );
                              })}
                            </div>
                          </div>
                        )}

                        {(basicItems.length > 0 || commonItems.length > 0) && collabItems.length > 0 && (
                          <div className="my-1.5 h-px bg-[var(--border-subtle)]" />
                        )}

                        {collabItems.length > 0 && (
                          <div>
                            <div className="px-1.5 pb-1 pt-0.5 text-xs font-medium text-[var(--fg-muted)]">
                              {t('editor.slash.groups.collab')}
                            </div>
                            <div className="space-y-0.5">
                              {collabItems.map(({ cmd, flatIdx }) => {
                                const Icon = cmd.icon;
                                return (
                                  <button
                                    key={cmd.id}
                                    type="button"
                                    data-slash-active={flatIdx === selectedIndex ? 'true' : undefined}
                                    onMouseEnter={() => {
                                      setSelectedIndex(flatIdx);
                                      setSlashColumnPicker(null);
                                      setSlashButtonMenu(null);
                                    }}
                                    onMouseDown={(e) => {
                                      e.preventDefault();
                                      cmd.run();
                                    }}
                                    className={`flex w-full items-center gap-2 rounded-md px-2 py-1.5 text-left transition-colors cursor-pointer ${
                                      flatIdx === selectedIndex
                                        ? 'bg-[var(--accent-soft)] text-[var(--fg-primary)]'
                                        : 'text-[var(--fg-primary)] hover:bg-[var(--bg-hover)]'
                                    }`}
                                  >
                                    <Icon className="h-4 w-4 shrink-0 text-[var(--sidebar-icon)]" strokeWidth={2.2} />
                                    <span className="flex-1 truncate">{cmd.title}</span>
                                  </button>
                                );
                              })}
                            </div>
                          </div>
                        )}
                      </>
                    )}
                  </div>
                );
              })() : (
                <>
                  <div className="px-3.5 pb-1 pt-2.5 text-xs font-medium text-[var(--fg-muted)]">
                    {t('editor.wikiLink.title')}
                  </div>
                  <div className="sedge-scroll max-h-60 overflow-y-auto px-1.5 pb-1.5">
                    {filteredWikiItems.length === 0 ? (
                      <div className="px-2 py-3 text-center text-[var(--fg-muted)]">
                        {t('editor.wikiLink.noMatch')}
                      </div>
                    ) : (
                      filteredWikiItems.map((item, idx) => (
                        <button
                          key={item.relativePath}
                          type="button"
                          onMouseDown={(e) => {
                            e.preventDefault();
                            insertDocRefItem(item);
                          }}
                          className={`flex w-full items-center justify-between gap-2 rounded-md px-2 py-1.5 text-left cursor-pointer ${
                            idx === selectedIndex
                              ? 'bg-[var(--accent-soft)] text-[var(--fg-primary)]'
                              : 'hover:bg-[var(--bg-hover)]'
                          }`}
                        >
                          <div className="min-w-0 flex-1">
                            <div className="truncate font-medium">{item.title}</div>
                            <div className="truncate text-[10.5px] text-[var(--fg-muted)]">
                              {item.folder ? `notes/${item.folder}` : 'notes/'}
                            </div>
                          </div>
                          <span className="shrink-0 rounded bg-[var(--bg-muted)] px-1.5 py-0.5 text-[10px] text-[var(--fg-muted)]">
                            {item.contentKind}
                          </span>
                        </button>
                      ))
                    )}
                  </div>
                </>
              )}
            </div>
          )}

          {triggerPopup && triggerPopup.kind === 'slash' && slashColumnPicker && (
            <div
              data-trigger-popup="true"
              style={{
                position: 'fixed',
                top: `${slashColumnPicker.top}px`,
                left: `${slashColumnPicker.left}px`,
                zIndex: 60,
              }}
              onMouseLeave={() => setSlashColumnPicker(null)}
            >
              <ColumnPickerPopover
                onSelect={(cols) => {
                  const range = { from: triggerPopup.from, to: triggerPopup.to };
                  setSlashColumnPicker(null);
                  setTriggerPopup(null);
                  editor
                    .chain()
                    .focus()
                    .deleteRange(range)
                    .insertContent(createColumnsContent(cols))
                    .run();
                }}
              />
            </div>
          )}

          {triggerPopup && triggerPopup.kind === 'slash' && slashButtonMenu && (
            <div
              data-trigger-popup="true"
              style={{
                position: 'fixed',
                top: `${slashButtonMenu.top}px`,
                left: `${slashButtonMenu.left}px`,
                zIndex: 60,
              }}
              onMouseDown={(e) => {
                e.preventDefault();
                e.stopPropagation();
              }}
              onMouseLeave={() => setSlashButtonMenu(null)}
              className="min-w-40 w-max rounded-xl border border-[var(--border-default)] bg-[var(--bg-elevated)] p-1.5 font-[family-name:var(--font-ui)] text-sm text-[var(--fg-primary)] shadow-xl select-none"
            >
              <button
                type="button"
                onMouseDown={(e) => {
                  e.preventDefault();
                  e.stopPropagation();
                  const range = { from: triggerPopup.from, to: triggerPopup.to };
                  openButtonDialog('link', range);
                }}
                className="flex w-full items-center gap-2 rounded-md px-2.5 py-1.5 text-left whitespace-nowrap transition-colors hover:bg-[var(--bg-hover)] cursor-pointer"
              >
                <ExternalLink className="h-4 w-4 shrink-0 text-[var(--sidebar-icon)]" />
                {t('actionButton.openLink')}
              </button>
              <button
                type="button"
                onMouseDown={(e) => {
                  e.preventDefault();
                  e.stopPropagation();
                  const range = { from: triggerPopup.from, to: triggerPopup.to };
                  openButtonDialog('duplicate', range);
                }}
                className="flex w-full items-center gap-2 rounded-md px-2.5 py-1.5 text-left whitespace-nowrap transition-colors hover:bg-[var(--bg-hover)] cursor-pointer"
              >
                <Copy className="h-4 w-4 shrink-0 text-[var(--sidebar-icon)]" />
                {t('actionButton.createCopy')}
              </button>
            </div>
          )}

          {/* 富文本编辑区自定义右键快捷菜单 */}
          {ctxMenu && (
            <div
              style={{ top: `${ctxMenu.y}px`, left: `${ctxMenu.x}px` }}
              onMouseDown={(e) => e.stopPropagation()}
              onContextMenu={(e) => e.preventDefault()}
              className="fixed z-50 min-w-56 w-max rounded-xl border border-[var(--border-default)] bg-[var(--bg-elevated)] p-1.5 font-[family-name:var(--font-ui)] text-sm leading-normal text-[var(--fg-primary)] shadow-xl select-none"
            >
              {ctxMenu.isInTable && editor.isEditable ? (
                (() => {
                  const isCellWrapped =
                    editor.getAttributes('tableCell').wrapText !== false &&
                    editor.getAttributes('tableHeader').wrapText !== false;
                  let isHeaderRow = false;
                  let isHeaderCol = false;
                  {
                    const { $from } = editor.state.selection;
                    for (let d = $from.depth; d > 0; d -= 1) {
                      const node = $from.node(d);
                      if (node.type.name === 'table' && node.childCount > 0) {
                        const firstRow = node.child(0);
                        if (firstRow.childCount > 0) {
                          isHeaderRow = true;
                          firstRow.forEach((cell) => {
                            if (cell.type.name !== 'tableHeader') isHeaderRow = false;
                          });
                        }
                        const startRowIdx = node.childCount > 1 && isHeaderRow ? 1 : 0;
                        isHeaderCol = true;
                        for (let r = startRowIdx; r < node.childCount; r += 1) {
                          const row = node.child(r);
                          if (row.childCount === 0 || row.child(0).type.name !== 'tableHeader') {
                            isHeaderCol = false;
                            break;
                          }
                        }
                        break;
                      }
                    }
                  }
                  const clearSelectedCellsContent = () => {
                    const { state, view } = editor;
                    const { selection } = state;
                    const selWithCells = selection as typeof selection & {
                      forEachCell?: (fn: (node: { content: { size: number } }, pos: number) => void) => void;
                    };
                    const paragraphType = state.schema.nodes.paragraph;
                    if (!paragraphType) return;
                    let tr = state.tr;
                    if (typeof selWithCells.forEachCell === 'function') {
                      const cells: Array<{ pos: number; size: number }> = [];
                      selWithCells.forEachCell((cellNode, pos) => {
                        cells.push({ pos, size: cellNode.content.size });
                      });
                      // 从后往前替换，避免位置偏移
                      cells.sort((a, b) => b.pos - a.pos);
                      for (const c of cells) {
                        tr = tr.replaceWith(c.pos + 1, c.pos + 1 + c.size, paragraphType.create());
                      }
                    } else {
                      const { $from } = selection;
                      for (let d = $from.depth; d > 0; d -= 1) {
                        const node = $from.node(d);
                        if (node.type.name === 'tableCell' || node.type.name === 'tableHeader') {
                          const start = $from.start(d);
                          const end = $from.end(d);
                          tr = tr.replaceWith(start, end, paragraphType.create());
                          break;
                        }
                      }
                    }
                    view.dispatch(tr);
                    view.focus();
                  };
                  return (
                    <>
                      {ctxMenu.hasSelection && (
                        <>
                          <button
                            type="button"
                            onClick={handleCtxCopy}
                            className="flex w-full items-center gap-2 rounded-md px-2.5 py-1.5 text-left whitespace-nowrap hover:bg-[var(--bg-hover)] cursor-pointer"
                          >
                            <Copy className="h-4 w-4 shrink-0 text-[var(--sidebar-icon)]" />
                            <span className="flex-1">{t('common.copy')}</span>
                            <span className="text-[11px] text-[var(--fg-muted)]">Ctrl+C</span>
                          </button>
                          <button
                            type="button"
                            onClick={handleCtxCut}
                            className="flex w-full items-center gap-2 rounded-md px-2.5 py-1.5 text-left whitespace-nowrap hover:bg-[var(--bg-hover)] cursor-pointer"
                          >
                            <Scissors className="h-4 w-4 shrink-0 text-[var(--sidebar-icon)]" />
                            <span className="flex-1">{t('common.cut')}</span>
                            <span className="text-[11px] text-[var(--fg-muted)]">Ctrl+X</span>
                          </button>
                        </>
                      )}
                      {ctxMenu.canPaste && (
                        <button
                          type="button"
                          onClick={() => void handleCtxPaste()}
                          className="flex w-full items-center gap-2 rounded-md px-2.5 py-1.5 text-left whitespace-nowrap hover:bg-[var(--bg-hover)] cursor-pointer"
                        >
                          <ClipboardPaste className="h-4 w-4 shrink-0 text-[var(--sidebar-icon)]" />
                          <span className="flex-1">{t('common.paste')}</span>
                          <span className="text-[11px] text-[var(--fg-muted)]">Ctrl+V</span>
                        </button>
                      )}
                      {(ctxMenu.hasSelection || ctxMenu.canPaste) && (
                        <div className="my-1 h-px bg-[var(--border-subtle)]" />
                      )}
                      <button
                        type="button"
                        onClick={() => {
                          closeCtxMenu();
                          editor.chain().focus().addRowBefore().run();
                        }}
                        className="flex w-full items-center gap-2 rounded-md px-2.5 py-1.5 text-left whitespace-nowrap hover:bg-[var(--bg-hover)] cursor-pointer"
                      >
                        <ArrowUp className="h-4 w-4 shrink-0 text-[var(--sidebar-icon)]" />
                        <span>{t('table.insertRowAbove')}</span>
                      </button>
                      <button
                        type="button"
                        onClick={() => {
                          closeCtxMenu();
                          editor.chain().focus().addRowAfter().run();
                        }}
                        className="flex w-full items-center gap-2 rounded-md px-2.5 py-1.5 text-left whitespace-nowrap hover:bg-[var(--bg-hover)] cursor-pointer"
                      >
                        <ArrowDown className="h-4 w-4 shrink-0 text-[var(--sidebar-icon)]" />
                        <span>{t('table.insertRowBelow')}</span>
                      </button>
                      <button
                        type="button"
                        onClick={() => {
                          closeCtxMenu();
                          editor.chain().focus().addColumnBefore().run();
                        }}
                        className="flex w-full items-center gap-2 rounded-md px-2.5 py-1.5 text-left whitespace-nowrap hover:bg-[var(--bg-hover)] cursor-pointer"
                      >
                        <ArrowLeft className="h-4 w-4 shrink-0 text-[var(--sidebar-icon)]" />
                        <span>{t('table.insertColLeft')}</span>
                      </button>
                      <button
                        type="button"
                        onClick={() => {
                          closeCtxMenu();
                          editor.chain().focus().addColumnAfter().run();
                        }}
                        className="flex w-full items-center gap-2 rounded-md px-2.5 py-1.5 text-left whitespace-nowrap hover:bg-[var(--bg-hover)] cursor-pointer"
                      >
                        <ArrowRight className="h-4 w-4 shrink-0 text-[var(--sidebar-icon)]" />
                        <span>{t('table.insertColRight')}</span>
                      </button>
                      <div className="my-1 h-px bg-[var(--border-subtle)]" />
                      {editor.can().mergeCells() && (
                        <button
                          type="button"
                          onClick={() => {
                            closeCtxMenu();
                            editor.chain().focus().mergeCells().run();
                          }}
                          className="flex w-full items-center gap-2 rounded-md px-2.5 py-1.5 text-left whitespace-nowrap hover:bg-[var(--bg-hover)] cursor-pointer"
                        >
                          <TableCellsMerge className="h-4 w-4 shrink-0 text-[var(--sidebar-icon)]" />
                          <span>{t('table.mergeCells')}</span>
                        </button>
                      )}
                      {editor.can().splitCell() && (
                        <button
                          type="button"
                          onClick={() => {
                            closeCtxMenu();
                            editor.chain().focus().splitCell().run();
                          }}
                          className="flex w-full items-center gap-2 rounded-md px-2.5 py-1.5 text-left whitespace-nowrap hover:bg-[var(--bg-hover)] cursor-pointer"
                        >
                          <TableCellsSplit className="h-4 w-4 shrink-0 text-[var(--sidebar-icon)]" />
                          <span>{t('table.splitCell')}</span>
                        </button>
                      )}
                      <button
                        type="button"
                        role="switch"
                        aria-checked={isHeaderRow}
                        onClick={() => {
                          closeCtxMenu();
                          editor.chain().focus().toggleHeaderRow().run();
                        }}
                        className="flex w-full items-center gap-2 rounded-md px-2.5 py-1.5 text-left whitespace-nowrap hover:bg-[var(--bg-hover)] cursor-pointer"
                      >
                        <PanelTop className="h-4 w-4 shrink-0 text-[var(--sidebar-icon)]" />
                        <span className="flex-1">{t('table.headerRow')}</span>
                        <span
                          aria-hidden="true"
                          className={`relative inline-flex h-[18px] w-[32px] shrink-0 items-center rounded-full p-[2px] transition-colors ${
                            isHeaderRow
                              ? 'bg-[var(--fg-primary)]'
                              : 'bg-[var(--border-strong,var(--border-default))]'
                          }`}
                        >
                          <span
                            className={`block h-[14px] w-[14px] rounded-full bg-[var(--bg-elevated)] shadow-sm transition-transform ${
                              isHeaderRow ? 'translate-x-[14px]' : 'translate-x-0'
                            }`}
                          />
                        </span>
                      </button>
                      <button
                        type="button"
                        role="switch"
                        aria-checked={isHeaderCol}
                        onClick={() => {
                          closeCtxMenu();
                          editor.chain().focus().toggleHeaderColumn().run();
                        }}
                        className="flex w-full items-center gap-2 rounded-md px-2.5 py-1.5 text-left whitespace-nowrap hover:bg-[var(--bg-hover)] cursor-pointer"
                      >
                        <PanelLeft className="h-4 w-4 shrink-0 text-[var(--sidebar-icon)]" />
                        <span className="flex-1">{t('table.headerCol')}</span>
                        <span
                          aria-hidden="true"
                          className={`relative inline-flex h-[18px] w-[32px] shrink-0 items-center rounded-full p-[2px] transition-colors ${
                            isHeaderCol
                              ? 'bg-[var(--fg-primary)]'
                              : 'bg-[var(--border-strong,var(--border-default))]'
                          }`}
                        >
                          <span
                            className={`block h-[14px] w-[14px] rounded-full bg-[var(--bg-elevated)] shadow-sm transition-transform ${
                              isHeaderCol ? 'translate-x-[14px]' : 'translate-x-0'
                            }`}
                          />
                        </span>
                      </button>
                      <button
                        type="button"
                        role="switch"
                        aria-checked={isCellWrapped}
                        onClick={() => {
                          closeCtxMenu();
                          editor.chain().focus().setCellAttribute('wrapText', !isCellWrapped).run();
                        }}
                        className="flex w-full items-center gap-2 rounded-md px-2.5 py-1.5 text-left whitespace-nowrap hover:bg-[var(--bg-hover)] cursor-pointer"
                      >
                        <WrapText className="h-4 w-4 shrink-0 text-[var(--sidebar-icon)]" />
                        <span className="flex-1">{t('table.wrapText')}</span>
                        <span
                          aria-hidden="true"
                          className={`relative inline-flex h-[18px] w-[32px] shrink-0 items-center rounded-full p-[2px] transition-colors ${
                            isCellWrapped
                              ? 'bg-[var(--fg-primary)]'
                              : 'bg-[var(--border-strong,var(--border-default))]'
                          }`}
                        >
                          <span
                            className={`block h-[14px] w-[14px] rounded-full bg-[var(--bg-elevated)] shadow-sm transition-transform ${
                              isCellWrapped ? 'translate-x-[14px]' : 'translate-x-0'
                            }`}
                          />
                        </span>
                      </button>
                      <button
                        type="button"
                        onClick={() => {
                          closeCtxMenu();
                          clearSelectedCellsContent();
                        }}
                        className="flex w-full items-center gap-2 rounded-md px-2.5 py-1.5 text-left whitespace-nowrap hover:bg-[var(--bg-hover)] cursor-pointer"
                      >
                        <Eraser className="h-4 w-4 shrink-0 text-[var(--sidebar-icon)]" />
                        <span>{t('table.clearContent')}</span>
                      </button>
                      <div className="my-1 h-px bg-[var(--border-subtle)]" />
                      <button
                        type="button"
                        onClick={() => {
                          closeCtxMenu();
                          editor.chain().focus().deleteRow().run();
                        }}
                        className="flex w-full items-center gap-2 rounded-md px-2.5 py-1.5 text-left whitespace-nowrap text-red-500 hover:bg-red-500/10 cursor-pointer"
                      >
                        <Trash2 className="h-4 w-4 shrink-0" />
                        <span>{t('table.deleteRow')}</span>
                      </button>
                      <button
                        type="button"
                        onClick={() => {
                          closeCtxMenu();
                          editor.chain().focus().deleteColumn().run();
                        }}
                        className="flex w-full items-center gap-2 rounded-md px-2.5 py-1.5 text-left whitespace-nowrap text-red-500 hover:bg-red-500/10 cursor-pointer"
                      >
                        <Trash2 className="h-4 w-4 shrink-0" />
                        <span>{t('table.deleteCol')}</span>
                      </button>
                      <button
                        type="button"
                        onClick={() => {
                          closeCtxMenu();
                          editor.chain().focus().deleteTable().run();
                        }}
                        className="flex w-full items-center gap-2 rounded-md px-2.5 py-1.5 text-left whitespace-nowrap text-red-500 hover:bg-red-500/10 cursor-pointer"
                      >
                        <Trash2 className="h-4 w-4 shrink-0" />
                        <span>{t('table.deleteTable')}</span>
                      </button>
                    </>
                  );
                })()
              ) : (
                <>
                  {ctxMenu.hasSelection && (
                    <>
                      <button
                        type="button"
                        onClick={handleCtxCopy}
                        className="flex w-full items-center gap-2 rounded-md px-2.5 py-1.5 text-left whitespace-nowrap hover:bg-[var(--bg-hover)] cursor-pointer"
                      >
                        <Copy className="h-4 w-4 text-[var(--sidebar-icon)]" />
                        <span className="flex-1">{t('common.copy')}</span>
                        <span className="text-[11px] text-[var(--fg-muted)]">Ctrl+C</span>
                      </button>
                      {editor.isEditable && (
                        <button
                          type="button"
                          onClick={handleCtxCut}
                          className="flex w-full items-center gap-2 rounded-md px-2.5 py-1.5 text-left whitespace-nowrap hover:bg-[var(--bg-hover)] cursor-pointer"
                        >
                          <Scissors className="h-4 w-4 text-[var(--sidebar-icon)]" />
                          <span className="flex-1">{t('common.cut')}</span>
                          <span className="text-[11px] text-[var(--fg-muted)]">Ctrl+X</span>
                        </button>
                      )}
                    </>
                  )}

                  {ctxMenu.canPaste && editor.isEditable && (
                    <>
                      <button
                        type="button"
                        onClick={() => void handleCtxPaste()}
                        className="flex w-full items-center gap-2 rounded-md px-2.5 py-1.5 text-left whitespace-nowrap hover:bg-[var(--bg-hover)] cursor-pointer"
                      >
                        <ClipboardPaste className="h-4 w-4 shrink-0 text-[var(--sidebar-icon)]" />
                        <span className="flex-1">{t('common.paste')}</span>
                        <span className="text-[11px] text-[var(--fg-muted)]">Ctrl+V</span>
                      </button>
                      <button
                        type="button"
                        onClick={() => void handleCtxPastePlainText()}
                        className="flex w-full items-center gap-2 rounded-md px-2.5 py-1.5 text-left whitespace-nowrap hover:bg-[var(--bg-hover)] cursor-pointer"
                      >
                        <ClipboardType className="h-4 w-4 shrink-0 text-[var(--sidebar-icon)]" />
                        <span className="flex-1">{t('common.pastePlainText')}</span>
                        <span className="text-[11px] text-[var(--fg-muted)]">Ctrl+Shift+V</span>
                      </button>
                    </>
                  )}

                  <button
                    type="button"
                    onClick={handleCtxSelectAll}
                    className="flex w-full items-center gap-2 rounded-md px-2.5 py-1.5 text-left whitespace-nowrap hover:bg-[var(--bg-hover)] cursor-pointer"
                  >
                    <TextSelect className="h-4 w-4 text-[var(--sidebar-icon)]" />
                    <span className="flex-1">{t('common.selectAll')}</span>
                    <span className="text-[11px] text-[var(--fg-muted)]">Ctrl+A</span>
                  </button>

                  {editor.isEditable && (
                    <>
                      <div className="my-1 h-px bg-[var(--border-subtle)]" />

                      {/* 插入子菜单 */}
                      <div
                        className="relative"
                        onMouseEnter={() => setActiveSubmenu('insert')}
                  >
                    <button
                      type="button"
                      onClick={() => setActiveSubmenu((v) => (v === 'insert' ? null : 'insert'))}
                      className="flex w-full items-center gap-2 rounded-md px-2.5 py-1.5 text-left whitespace-nowrap hover:bg-[var(--bg-hover)] cursor-pointer"
                    >
                      <PlusSquare className="h-4 w-4 text-[var(--sidebar-icon)]" />
                      <span className="flex-1">{t('editor.blockMenu.insert')}</span>
                      <ChevronRight className="h-3.5 w-3.5 text-[var(--fg-muted)]" />
                    </button>
                    {activeSubmenu === 'insert' && (
                      <div
                        className={`absolute z-50 min-w-44 w-max rounded-xl border border-[var(--border-default)] bg-[var(--bg-elevated)] p-1.5 shadow-xl ${
                          ctxMenu.x + 390 > window.innerWidth ? 'right-full mr-1' : 'left-full ml-1'
                        } ${
                          ctxMenu.y + 520 > window.innerHeight ? 'bottom-0' : 'top-0'
                        }`}
                      >
                        {onOpenAssetPicker && (
                          <button
                            type="button"
                            onClick={() => {
                              closeCtxMenu();
                              onOpenAssetPicker((assetSubPath, fileName) =>
                                insertImageBlock(assetSubPath, fileName)
                              );
                            }}
                            className="flex w-full items-center gap-2 rounded-md px-2.5 py-1.5 text-left whitespace-nowrap hover:bg-[var(--bg-hover)] cursor-pointer"
                          >
                            <ImagePlus className="h-4 w-4 text-[var(--sidebar-icon)]" />
                            {t('editor.blockTypes.image')}
                          </button>
                        )}
                        <button
                          type="button"
                          onClick={() => {
                            closeCtxMenu();
                            fileInputRef.current?.click();
                          }}
                          className="flex w-full items-center gap-2 rounded-md px-2.5 py-1.5 text-left whitespace-nowrap hover:bg-[var(--bg-hover)] cursor-pointer"
                        >
                          <Paperclip className="h-4 w-4 text-[var(--sidebar-icon)]" />
                          {t('editor.slash.commands.file')}
                        </button>
                        <button
                          type="button"
                          onClick={() => {
                            closeCtxMenu();
                            editor.chain().focus().insertContent('[[').run();
                          }}
                          className="flex w-full items-center gap-2 rounded-md px-2.5 py-1.5 text-left whitespace-nowrap hover:bg-[var(--bg-hover)] cursor-pointer"
                        >
                          <LinkMenuIcon className="h-4 w-4 text-[var(--sidebar-icon)]" />
                          {t('editor.blockMenu.biLink')}
                        </button>
                        <button
                          type="button"
                          onClick={() => {
                            closeCtxMenu();
                            insertStandaloneTable(editor, 3, 3);
                          }}
                          className="flex w-full items-center gap-2 rounded-md px-2.5 py-1.5 text-left whitespace-nowrap hover:bg-[var(--bg-hover)] cursor-pointer"
                        >
                          <TableIcon className="h-4 w-4 text-[var(--sidebar-icon)]" />
                          {t('editor.blockTypes.table')}
                        </button>
                        {capabilities.allowColumns && (
                          <div
                            className="relative"
                            onMouseEnter={() => setCtxColumnPickerOpen(true)}
                            onMouseLeave={() => setCtxColumnPickerOpen(false)}
                          >
                            <button
                              type="button"
                              onClick={() => {
                                closeCtxMenu();
                                setCtxColumnPickerOpen(false);
                                editor.chain().focus().insertContent(createColumnsContent(2)).run();
                              }}
                              className="flex w-full items-center gap-2 rounded-md px-2.5 py-1.5 text-left whitespace-nowrap hover:bg-[var(--bg-hover)] cursor-pointer"
                            >
                              <Columns2 className="h-4 w-4 text-[var(--sidebar-icon)]" />
                              <span className="flex-1">{t('editor.blockTypes.columns')}</span>
                              <ChevronRight className="h-3.5 w-3.5 text-[var(--fg-muted)]" />
                            </button>
                            {ctxColumnPickerOpen && (
                              <ColumnPickerPopover
                                className={`absolute z-50 ${
                                  ctxMenu.x + 620 > window.innerWidth ? 'right-full mr-1' : 'left-full ml-1'
                                } ${
                                  ctxMenu.y + 380 > window.innerHeight ? 'bottom-0' : 'top-0'
                                }`}
                                onSelect={(cols) => {
                                  closeCtxMenu();
                                  setCtxColumnPickerOpen(false);
                                  editor.chain().focus().insertContent(createColumnsContent(cols)).run();
                                }}
                              />
                            )}
                          </div>
                        )}
                        <button
                          type="button"
                          onClick={() => {
                            closeCtxMenu();
                            editor.chain().focus().toggleCodeBlock().run();
                          }}
                          className="flex w-full items-center gap-2 rounded-md px-2.5 py-1.5 text-left whitespace-nowrap hover:bg-[var(--bg-hover)] cursor-pointer"
                        >
                          <CodeBlockMenuIcon className="h-4 w-4 text-[var(--sidebar-icon)]" />
                          {t('editor.blockTypes.codeBlock')}
                        </button>
                        <button
                          type="button"
                          onClick={() => {
                            closeCtxMenu();
                            editor.chain().focus().setHorizontalRule().run();
                          }}
                          className="flex w-full items-center gap-2 rounded-md px-2.5 py-1.5 text-left whitespace-nowrap hover:bg-[var(--bg-hover)] cursor-pointer"
                        >
                          <DividerMenuIcon className="h-4 w-4 text-[var(--sidebar-icon)]" />
                          {t('editor.blockTypes.hr')}
                        </button>
                        <button
                          type="button"
                          onClick={() => {
                            closeCtxMenu();
                            editor
                              .chain()
                              .focus()
                              .insertContent({ type: 'mathBlock', attrs: { latex: '' } })
                              .run();
                          }}
                          className="flex w-full items-center gap-2 rounded-md px-2.5 py-1.5 text-left whitespace-nowrap hover:bg-[var(--bg-hover)] cursor-pointer"
                        >
                          <FormulaFxIcon className="h-4 w-4 text-[var(--sidebar-icon)]" />
                          {t('editor.blockTypes.math')}
                        </button>
                        <button
                          type="button"
                          onClick={() => {
                            closeCtxMenu();
                            editor.chain().focus().insertContent({
                              type: 'detailsBlock',
                              attrs: { summary: t('details.defaultSummary'), open: true },
                              content: [{ type: 'paragraph' }],
                            }).run();
                          }}
                          className="flex w-full items-center gap-2 rounded-md px-2.5 py-1.5 text-left whitespace-nowrap hover:bg-[var(--bg-hover)] cursor-pointer"
                        >
                          <ToggleListIcon className="h-4 w-4 text-[var(--sidebar-icon)]" />
                          {t('editor.blockTypes.detailsBlock')}
                        </button>
                      </div>
                    )}
                  </div>

                  {/* 转换为子菜单 */}
                  <div
                    className="relative"
                    onMouseEnter={() => setActiveSubmenu('convert')}
                  >
                    <button
                      type="button"
                      onClick={() => setActiveSubmenu((v) => (v === 'convert' ? null : 'convert'))}
                      className="flex w-full items-center gap-2 rounded-md px-2.5 py-1.5 text-left whitespace-nowrap hover:bg-[var(--bg-hover)] cursor-pointer"
                    >
                      <Repeat2 className="h-4 w-4 text-[var(--sidebar-icon)]" />
                      <span className="flex-1">{t('editor.blockMenu.convertTo')}</span>
                      <ChevronRight className="h-3.5 w-3.5 text-[var(--fg-muted)]" />
                    </button>
                    {activeSubmenu === 'convert' && (
                      <div
                        className={`absolute z-50 min-w-44 w-max rounded-xl border border-[var(--border-default)] bg-[var(--bg-elevated)] p-1.5 shadow-xl ${
                          ctxMenu.x + 390 > window.innerWidth ? 'right-full mr-1' : 'left-full ml-1'
                        } ${
                          ctxMenu.y + 520 > window.innerHeight ? 'bottom-0' : 'top-0'
                        }`}
                      >
                        <button
                          type="button"
                          onClick={() => {
                            closeCtxMenu();
                            editor.chain().focus().setParagraph().run();
                          }}
                          className="flex w-full items-center gap-2 rounded-md px-2.5 py-1.5 text-left whitespace-nowrap hover:bg-[var(--bg-hover)] cursor-pointer"
                        >
                          <Pilcrow className="h-4 w-4 text-[var(--sidebar-icon)]" />
                          {t('editor.blockTypes.paragraphFull')}
                        </button>
                        <button
                          type="button"
                          onClick={() => {
                            closeCtxMenu();
                            editor.chain().focus().setHeading({ level: 1 }).run();
                          }}
                          className="flex w-full items-center gap-2 rounded-md px-2.5 py-1.5 text-left whitespace-nowrap hover:bg-[var(--bg-hover)] cursor-pointer"
                        >
                          <Heading1 className="h-4 w-4 text-[var(--sidebar-icon)]" />
                          {t('editor.blockTypes.h1')}
                        </button>
                        <button
                          type="button"
                          onClick={() => {
                            closeCtxMenu();
                            editor.chain().focus().setHeading({ level: 2 }).run();
                          }}
                          className="flex w-full items-center gap-2 rounded-md px-2.5 py-1.5 text-left whitespace-nowrap hover:bg-[var(--bg-hover)] cursor-pointer"
                        >
                          <Heading2 className="h-4 w-4 text-[var(--sidebar-icon)]" />
                          {t('editor.blockTypes.h2')}
                        </button>
                        <button
                          type="button"
                          onClick={() => {
                            closeCtxMenu();
                            editor.chain().focus().setHeading({ level: 3 }).run();
                          }}
                          className="flex w-full items-center gap-2 rounded-md px-2.5 py-1.5 text-left whitespace-nowrap hover:bg-[var(--bg-hover)] cursor-pointer"
                        >
                          <Heading3 className="h-4 w-4 text-[var(--sidebar-icon)]" />
                          {t('editor.blockTypes.h3')}
                        </button>
                        <div className="my-1 h-px bg-[var(--border-subtle)]" />
                        <button
                          type="button"
                          onClick={() => {
                            closeCtxMenu();
                            editor.chain().focus().toggleBulletList().run();
                          }}
                          className="flex w-full items-center gap-2 rounded-md px-2.5 py-1.5 text-left whitespace-nowrap hover:bg-[var(--bg-hover)] cursor-pointer"
                        >
                          <List className="h-4 w-4 text-[var(--sidebar-icon)]" />
                          {t('editor.blockTypes.bulletList')}
                        </button>
                        <button
                          type="button"
                          onClick={() => {
                            closeCtxMenu();
                            editor.chain().focus().toggleOrderedList().run();
                          }}
                          className="flex w-full items-center gap-2 rounded-md px-2.5 py-1.5 text-left whitespace-nowrap hover:bg-[var(--bg-hover)] cursor-pointer"
                        >
                          <ListOrdered className="h-4 w-4 text-[var(--sidebar-icon)]" />
                          {t('editor.blockTypes.orderedList')}
                        </button>
                        <button
                          type="button"
                          onClick={() => {
                            closeCtxMenu();
                            editor.chain().focus().toggleTaskList().run();
                          }}
                          className="flex w-full items-center gap-2 rounded-md px-2.5 py-1.5 text-left whitespace-nowrap hover:bg-[var(--bg-hover)] cursor-pointer"
                        >
                          <CheckSquare className="h-4 w-4 text-[var(--sidebar-icon)]" />
                          {t('editor.blockTypes.task')}
                        </button>
                        <button
                          type="button"
                          onClick={() => {
                            closeCtxMenu();
                            editor.chain().focus().toggleBlockquote().run();
                          }}
                          className="flex w-full items-center gap-2 rounded-md px-2.5 py-1.5 text-left whitespace-nowrap hover:bg-[var(--bg-hover)] cursor-pointer"
                        >
                          <QuoteMenuIcon className="h-4 w-4 text-[var(--sidebar-icon)]" />
                          {t('editor.blockTypes.quoteBlock')}
                        </button>
                        <button
                          type="button"
                          onClick={() => {
                            closeCtxMenu();
                            editor.chain().focus().toggleCodeBlock().run();
                          }}
                          className="flex w-full items-center gap-2 rounded-md px-2.5 py-1.5 text-left whitespace-nowrap hover:bg-[var(--bg-hover)] cursor-pointer"
                        >
                          <CodeBlockMenuIcon className="h-4 w-4 text-[var(--sidebar-icon)]" />
                          {t('editor.blockTypes.codeBlock')}
                        </button>
                      </div>
                    )}
                  </div>

                  {/* 缩进和对齐子菜单 */}
                  <div
                    className="relative"
                    onMouseEnter={() => setActiveSubmenu('align')}
                  >
                    <button
                      type="button"
                      onClick={() => setActiveSubmenu((v) => (v === 'align' ? null : 'align'))}
                      className="flex w-full items-center gap-2 rounded-md px-2.5 py-1.5 text-left whitespace-nowrap hover:bg-[var(--bg-hover)] cursor-pointer"
                    >
                      <AlignLeft className="h-4 w-4 text-[var(--sidebar-icon)]" />
                      <span className="flex-1">{t('editor.blockMenu.alignAndIndent')}</span>
                      <ChevronRight className="h-3.5 w-3.5 text-[var(--fg-muted)]" />
                    </button>
                    {activeSubmenu === 'align' && (
                      <div
                        className={`absolute z-50 min-w-36 w-max rounded-xl border border-[var(--border-default)] bg-[var(--bg-elevated)] p-1.5 shadow-xl ${
                          ctxMenu.x + 390 > window.innerWidth ? 'right-full mr-1' : 'left-full ml-1'
                        } ${
                          ctxMenu.y + 390 > window.innerHeight ? 'bottom-0' : 'top-0'
                        }`}
                      >
                        <button
                          type="button"
                          onClick={() => setBlockAlignment('left')}
                          className="flex w-full items-center gap-2 rounded-md px-2.5 py-1.5 text-left whitespace-nowrap hover:bg-[var(--bg-hover)] cursor-pointer"
                        >
                          <AlignLeft className="h-4 w-4 text-[var(--sidebar-icon)]" />
                          {t('editor.blockMenu.alignLeft')}
                        </button>
                        <button
                          type="button"
                          onClick={() => setBlockAlignment('center')}
                          className="flex w-full items-center gap-2 rounded-md px-2.5 py-1.5 text-left whitespace-nowrap hover:bg-[var(--bg-hover)] cursor-pointer"
                        >
                          <AlignCenter className="h-4 w-4 text-[var(--sidebar-icon)]" />
                          {t('editor.blockMenu.alignCenter')}
                        </button>
                        <button
                          type="button"
                          onClick={() => setBlockAlignment('right')}
                          className="flex w-full items-center gap-2 rounded-md px-2.5 py-1.5 text-left whitespace-nowrap hover:bg-[var(--bg-hover)] cursor-pointer"
                        >
                          <AlignRight className="h-4 w-4 text-[var(--sidebar-icon)]" />
                          {t('editor.blockMenu.alignRight')}
                        </button>
                        <button
                          type="button"
                          onClick={() => setBlockAlignment('justify')}
                          className="flex w-full items-center gap-2 rounded-md px-2.5 py-1.5 text-left whitespace-nowrap hover:bg-[var(--bg-hover)] cursor-pointer"
                        >
                          <AlignJustify className="h-4 w-4 text-[var(--sidebar-icon)]" />
                          {t('editor.blockMenu.alignJustify')}
                        </button>
                        <div className="my-1 h-px bg-[var(--border-subtle)]" />
                        <button
                          type="button"
                          onClick={() => {
                            adjustBlockIndent(1);
                            closeCtxMenu();
                          }}
                          className="flex w-full items-center gap-2 rounded-md px-2.5 py-1.5 text-left whitespace-nowrap hover:bg-[var(--bg-hover)] cursor-pointer"
                        >
                          <IndentIncrease className="h-4 w-4 text-[var(--sidebar-icon)]" />
                          {t('editor.blockMenu.indentIncrease')}
                        </button>
                        <button
                          type="button"
                          onClick={() => {
                            adjustBlockIndent(-1);
                            closeCtxMenu();
                          }}
                          className="flex w-full items-center gap-2 rounded-md px-2.5 py-1.5 text-left whitespace-nowrap hover:bg-[var(--bg-hover)] cursor-pointer"
                        >
                          <IndentDecrease className="h-4 w-4 text-[var(--sidebar-icon)]" />
                          {t('editor.blockMenu.indentDecrease')}
                        </button>
                      </div>
                    )}
                  </div>

                  <div className="my-1 h-px bg-[var(--border-subtle)]" />

                  <button
                    type="button"
                    disabled={ctxMenu.blockIndex <= 0}
                    onClick={() => {
                      const idx = ctxMenu.blockIndex;
                      closeCtxMenu();
                      moveTopLevelBlock(idx, idx - 1);
                    }}
                    className="flex w-full items-center gap-2 rounded-md px-2.5 py-1.5 text-left whitespace-nowrap hover:bg-[var(--bg-hover)] disabled:opacity-40 cursor-pointer"
                  >
                    <ArrowUp className="h-4 w-4 text-[var(--sidebar-icon)]" />
                    {t('editor.blockMenu.moveUp')}
                  </button>
                  <button
                    type="button"
                    disabled={ctxMenu.blockIndex < 0 || ctxMenu.blockIndex >= ctxMenu.blockCount - 1}
                    onClick={() => {
                      const idx = ctxMenu.blockIndex;
                      closeCtxMenu();
                      moveTopLevelBlock(idx, idx + 1);
                    }}
                    className="flex w-full items-center gap-2 rounded-md px-2.5 py-1.5 text-left whitespace-nowrap hover:bg-[var(--bg-hover)] disabled:opacity-40 cursor-pointer"
                  >
                    <ArrowDown className="h-4 w-4 text-[var(--sidebar-icon)]" />
                    {t('editor.blockMenu.moveDown')}
                  </button>

                  <div className="my-1 h-px bg-[var(--border-subtle)]" />

                  <button
                    type="button"
                    onClick={handleCtxDelete}
                    className="flex w-full items-center gap-2 rounded-md px-2.5 py-1.5 text-left whitespace-nowrap text-red-500 hover:bg-red-500/10 cursor-pointer"
                  >
                    <Trash2 className="h-4 w-4 shrink-0" />
                    <span className="flex-1">{t('common.delete')}</span>
                    <span className="text-[11px] text-red-400/80">Del</span>
                  </button>
                    </>
                  )}
                </>
              )}
            </div>
          )}

          {/* 创建按钮浮层面板（参照截图样式，与斜杠菜单同一相对定位容器 containerRef） */}
          {buttonDialog && (() => {
            const submitButtonDialog = () => {
              let nextUrl = '';
              if (buttonDialog.buttonType === 'link') {
                const normalized = normalizeLinkHref(buttonDialog.url);
                if (!normalized) {
                  setButtonDialog((prev) =>
                    prev
                      ? {
                          ...prev,
                          urlError: prev.url.trim()
                            ? t('linkToolbar.invalidUrlHint')
                            : t('actionButton.enterLinkUrl'),
                        }
                      : prev
                  );
                  requestAnimationFrame(() => buttonUrlInputRef.current?.focus());
                  return;
                }
                nextUrl = normalized;
              }
              const nextLabel =
                buttonDialog.label.trim() ||
                (buttonDialog.buttonType === 'duplicate'
                  ? t('actionButton.createCopy')
                  : t('actionButton.openLink'));
              const chain = editor.chain().focus();
              if (buttonDialog.range) {
                chain.deleteRange(buttonDialog.range);
              }
              chain
                .insertContent({
                  type: 'actionButton',
                  attrs: {
                    buttonType: buttonDialog.buttonType,
                    label: nextLabel,
                    color: buttonDialog.color,
                    url: nextUrl,
                  },
                })
                .run();
              setButtonDialog(null);
            };
            const canSubmitButton =
              buttonDialog.buttonType !== 'link' || normalizeLinkHref(buttonDialog.url) !== null;
            const openLinkLabel = t('actionButton.openLink');
            const createCopyLabel = t('actionButton.createCopy');
            return (
              <div
                ref={buttonDialogRef}
                data-trigger-popup="true"
                onMouseDown={(e) => e.stopPropagation()}
                style={{
                  top: `${buttonDialog.top}px`,
                  left: `${buttonDialog.left}px`,
                  ...(buttonDialog.placement === 'top' ? { transform: 'translateY(-100%)' } : {}),
                }}
                className="absolute z-[60] w-[272px] rounded-xl border border-[var(--border-default)] bg-[var(--bg-elevated)] p-3 font-[family-name:var(--font-ui)] text-[var(--fg-primary)] shadow-[var(--shadow-lg)]"
              >
                <div className="space-y-2.5">
                  <label className="block space-y-1">
                    <span className="block text-xs font-medium text-[var(--fg-secondary)]">
                      {t('actionButton.buttonText')}
                    </span>
                    <input
                      ref={buttonLabelInputRef}
                      type="text"
                      value={buttonDialog.label}
                      onChange={(e) =>
                        setButtonDialog((prev) => (prev ? { ...prev, label: e.target.value } : prev))
                      }
                      onKeyDown={(e) => {
                        if (e.nativeEvent.isComposing || e.keyCode === 229) return;
                        if (e.key === 'Escape') {
                          e.preventDefault();
                          setButtonDialog(null);
                        } else if (e.key === 'Enter') {
                          e.preventDefault();
                          submitButtonDialog();
                        }
                      }}
                      placeholder={
                        buttonDialog.buttonType === 'duplicate' ? createCopyLabel : openLinkLabel
                      }
                      className="h-8 w-full rounded-lg border border-[var(--border-default)] bg-[var(--bg-surface)] px-2.5 text-[12.5px] text-[var(--fg-primary)] outline-none placeholder:text-[var(--fg-muted)] focus:border-[var(--accent)]"
                    />
                  </label>

                  <div className="space-y-1">
                    <span className="block text-xs font-medium text-[var(--fg-secondary)]">
                      {t('actionButton.buttonColor')}
                    </span>
                    <div className="grid grid-cols-8 gap-1.5">
                      {ACTION_BUTTON_COLORS.map((preset) => {
                        const active = buttonDialog.color === preset.id;
                        const colorLabel = t(preset.labelKey);
                        return (
                          <button
                            key={preset.id}
                            type="button"
                            onClick={() =>
                              setButtonDialog((prev) =>
                                prev ? { ...prev, color: preset.id } : prev
                              )
                            }
                            title={colorLabel}
                            aria-label={colorLabel}
                            style={{
                              backgroundColor: preset.swatch,
                              borderColor: active ? preset.activeRing : preset.swatchBorder,
                            }}
                            className={`h-6 w-6 rounded-md transition-transform cursor-pointer ${
                              active ? 'border-2' : 'border hover:scale-105'
                            }`}
                          />
                        );
                      })}
                    </div>
                  </div>

                  <div className="space-y-1">
                    <span className="block text-xs font-medium text-[var(--fg-secondary)]">
                      {t('actionButton.action')}
                    </span>
                    <div className="relative">
                      <button
                        type="button"
                        onClick={() => setButtonTypeMenuOpen((v) => !v)}
                        className={`flex h-8 w-full items-center justify-between rounded-lg border bg-[var(--bg-surface)] px-2.5 text-[12.5px] text-[var(--fg-primary)] transition-colors hover:bg-[var(--bg-hover)] cursor-pointer ${
                          buttonTypeMenuOpen ? 'border-[var(--accent)]' : 'border-[var(--border-default)]'
                        }`}
                      >
                        <span>
                          {buttonDialog.buttonType === 'duplicate'
                            ? createCopyLabel
                            : openLinkLabel}
                        </span>
                        <ChevronDown
                          className={`h-3.5 w-3.5 text-[var(--fg-muted)] transition-transform ${
                            buttonTypeMenuOpen ? 'rotate-180' : ''
                          }`}
                        />
                      </button>
                      {buttonTypeMenuOpen && (
                        <div className="absolute left-0 right-0 top-full z-50 mt-1 rounded-xl border border-[var(--border-default)] bg-[var(--bg-elevated)] p-1 shadow-[var(--shadow-lg)]">
                          {(
                            [
                              { value: 'link', label: openLinkLabel },
                              { value: 'duplicate', label: createCopyLabel },
                            ] as const
                          ).map((opt) => {
                            const selected = buttonDialog.buttonType === opt.value;
                            return (
                              <button
                                key={opt.value}
                                type="button"
                                onClick={() => {
                                  setButtonDialog((prev) => {
                                    if (!prev) return prev;
                                    const nextLabel =
                                      prev.label === openLinkLabel ||
                                      prev.label === createCopyLabel ||
                                      !prev.label.trim()
                                        ? opt.label
                                        : prev.label;
                                    return { ...prev, buttonType: opt.value, label: nextLabel, urlError: null };
                                  });
                                  setButtonTypeMenuOpen(false);
                                }}
                                className={`flex w-full items-center justify-between rounded-lg px-2.5 py-1.5 text-left text-[12.5px] transition-colors cursor-pointer ${
                                  selected
                                    ? 'bg-[var(--accent-soft)] font-medium text-[var(--fg-primary)]'
                                    : 'text-[var(--fg-primary)] hover:bg-[var(--bg-hover)]'
                                }`}
                              >
                                <span>{opt.label}</span>
                                {selected && <Check className="h-3.5 w-3.5 text-[var(--accent)]" />}
                              </button>
                            );
                          })}
                        </div>
                      )}
                    </div>
                  </div>

                  {buttonDialog.buttonType === 'link' && (
                    <label className="block space-y-1">
                      <span className="block text-xs font-medium text-[var(--fg-secondary)]">
                        {t('actionButton.linkUrl')}
                      </span>
                      <input
                        ref={buttonUrlInputRef}
                        type="text"
                        value={buttonDialog.url}
                        onChange={(e) =>
                          setButtonDialog((prev) =>
                            prev ? { ...prev, url: e.target.value, urlError: null } : prev
                          )
                        }
                        onKeyDown={(e) => {
                          if (e.nativeEvent.isComposing || e.keyCode === 229) return;
                          if (e.key === 'Escape') {
                            e.preventDefault();
                            setButtonDialog(null);
                          } else if (e.key === 'Enter') {
                            e.preventDefault();
                            submitButtonDialog();
                          }
                        }}
                        placeholder={t('actionButton.linkUrlPlaceholder')}
                        className={`h-8 w-full rounded-lg border bg-[var(--bg-surface)] px-2.5 text-[12.5px] text-[var(--fg-primary)] outline-none placeholder:text-[var(--fg-muted)] ${
                          buttonDialog.urlError
                            ? 'border-[var(--danger)] focus:border-[var(--danger)]'
                            : 'border-[var(--border-default)] focus:border-[var(--accent)]'
                        }`}
                      />
                      {buttonDialog.urlError && (
                        <span className="block text-[11px] leading-snug text-[var(--danger)]">
                          {buttonDialog.urlError}
                        </span>
                      )}
                    </label>
                  )}
                </div>

                <div className="mt-3 flex items-center justify-end gap-1.5">
                  <button
                    type="button"
                    onClick={() => setButtonDialog(null)}
                    className="h-7 rounded-lg border border-[var(--border-default)] bg-[var(--bg-surface)] px-3 text-xs font-medium text-[var(--fg-primary)] hover:bg-[var(--bg-hover)] cursor-pointer"
                  >
                    {t('common.cancel')}
                  </button>
                  <button
                    type="button"
                    onClick={submitButtonDialog}
                    className={`h-7 rounded-lg bg-[var(--accent)] px-3 text-xs font-medium text-[var(--accent-fg)] transition-opacity cursor-pointer ${
                      canSubmitButton ? 'hover:opacity-90' : 'opacity-45 hover:opacity-60'
                    }`}
                  >
                    {t('common.confirm')}
                  </button>
                </div>
              </div>
            );
          })()}

          {/* 嵌入文档选择面板（与斜杠菜单同一相对定位容器 containerRef） */}
          {embedPickerOpen && (() => {
            const kw = embedPickerQuery.trim().toLowerCase();
            const allEmbeddable = linkSuggestions
              .filter((s) => s.relativePath !== relativePath)
              .slice()
              .sort((a, b) => (b.updatedAtMs ?? 0) - (a.updatedAtMs ?? 0));
            const matched = allEmbeddable.filter((s) => {
              if (!kw) return true;
              const kind: ContentKind = s.contentKind ?? inferContentKindFromPath(s.relativePath) ?? 'document';
              const meta = CONTENT_KIND_META[kind];
              return (
                s.title.toLowerCase().includes(kw) ||
                s.relativePath.toLowerCase().includes(kw) ||
                (meta?.label.toLowerCase().includes(kw) ?? false) ||
                (meta?.shortLabel.toLowerCase().includes(kw) ?? false) ||
                getContentKindLabel(kind).toLowerCase().includes(kw)
              );
            });
            const filtered = kw ? matched : matched.slice(0, 10);
            const insertEmbedItem = (item: LinkSuggestionItem) => {
              const kind: ContentKind = item.contentKind ?? inferContentKindFromPath(item.relativePath) ?? 'document';
              editor
                ?.chain()
                .focus()
                .insertContent({
                  type: 'documentEmbed',
                  attrs: {
                    targetPath: item.relativePath,
                    label: item.title,
                    contentKind: kind,
                    height: kind === 'board' || kind === 'mindmap' ? 420 : 380,
                  },
                })
                .run();
              setEmbedPickerOpen(false);
            };
            const getParentFolder = (relPath: string): string => {
              const normalized = relPath.replace(/\\/g, '/');
              const idx = normalized.lastIndexOf('/');
              return idx > 0 ? normalized.slice(0, idx) : '';
            };
            return (
              <>
                <div
                  className="fixed inset-0 z-[119]"
                  onMouseDown={() => setEmbedPickerOpen(false)}
                />
                <div
                  className="absolute z-[120] w-[300px] max-w-[calc(100%-24px)] overflow-hidden rounded-xl border border-[var(--border-default)] bg-[var(--bg-elevated)] font-[family-name:var(--font-ui)] shadow-[var(--shadow-lg)]"
                  style={
                    embedPickerPos
                      ? {
                          top: `${embedPickerPos.top}px`,
                          left: `${embedPickerPos.left}px`,
                          ...(embedPickerPos.placement === 'top'
                            ? { transform: 'translateY(-100%)' }
                            : {}),
                        }
                      : { top: '80px', left: '24px' }
                  }
                >
                  <div className="flex items-center gap-2 border-b border-[var(--border-subtle)] px-3 py-2">
                    <Search className="h-3.5 w-3.5 shrink-0 text-[var(--sidebar-icon)]" />
                    <input
                      type="text"
                      autoFocus
                      value={embedPickerQuery}
                      onChange={(e) => setEmbedPickerQuery(e.target.value)}
                      onKeyDown={(e) => {
                        if (e.key === 'Escape') {
                          setEmbedPickerOpen(false);
                        } else if (e.key === 'Enter' && filtered[0]) {
                          e.preventDefault();
                          insertEmbedItem(filtered[0]);
                        }
                      }}
                      placeholder={t('editor.embedPicker.searchPlaceholder')}
                      className="selectable-text min-w-0 flex-1 bg-transparent text-xs text-[var(--fg-primary)] outline-none placeholder:text-[var(--fg-muted)]"
                    />
                  </div>
                  <div className="sedge-scroll max-h-64 space-y-0.5 overflow-y-auto p-1.5">
                    {filtered.length === 0 ? (
                      <div className="py-5 text-center text-xs text-[var(--fg-muted)]">
                        {allEmbeddable.length > 0
                          ? t('editor.embedPicker.noMatch')
                          : t('editor.embedPicker.emptyWorkspace')}
                      </div>
                    ) : (
                      filtered.map((item) => {
                        const kind: ContentKind = item.contentKind ?? inferContentKindFromPath(item.relativePath) ?? 'document';
                        const folderPath = getParentFolder(item.relativePath);
                        return (
                          <button
                            key={item.relativePath}
                            type="button"
                            onClick={() => insertEmbedItem(item)}
                            className="flex w-full items-center gap-2.5 rounded-lg px-2.5 py-1.5 text-left transition-colors hover:bg-[var(--bg-hover)] cursor-pointer"
                          >
                            <EmbedKindIcon
                              kind={kind}
                              className="h-4 w-4 shrink-0 text-[var(--sidebar-icon)]"
                            />
                            <div className="min-w-0 flex-1">
                              <div className="truncate text-xs font-medium text-[var(--fg-primary)]">
                                {item.title}
                              </div>
                              {folderPath ? (
                                <div className="truncate text-[10.5px] text-[var(--fg-muted)]">
                                  {folderPath}
                                </div>
                              ) : null}
                            </div>
                            <span className="shrink-0 rounded bg-[var(--bg-hover)] px-1.5 py-0.5 text-[10px] text-[var(--fg-muted)]">
                              {getContentKindLabel(kind)}
                            </span>
                          </button>
                        );
                      })
                    )}
                  </div>
                </div>
              </>
            );
          })()}
        </div>

        {/* 文档底部空白区域：点击即可快速在末尾新起一行并定位光标 */}
        {editor.isEditable && !embedded && !headless && (
          <div
            onMouseDown={(e) => {
              if (e.button !== 0) return;
              e.preventDefault();
              handleBlankAreaClick();
            }}
            className="min-h-[220px] w-full flex-1 cursor-text"
          />
        )}
      </div>
    </div>
    </RichDocColorSchemeContext.Provider>
  );
}
