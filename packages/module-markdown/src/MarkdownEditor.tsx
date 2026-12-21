import React, { useEffect, useRef, useState } from 'react';
import { Compartment, EditorState, Prec } from '@codemirror/state';
import {
  EditorView,
  keymap,
  drawSelection,
  placeholder as cmPlaceholder,
} from '@codemirror/view';
import { defaultKeymap, history, historyKeymap, indentWithTab } from '@codemirror/commands';
import { markdown, markdownLanguage } from '@codemirror/lang-markdown';
import { languages } from '@codemirror/language-data';
import { syntaxHighlighting, defaultHighlightStyle, bracketMatching } from '@codemirror/language';
import { autocompletion } from '@codemirror/autocomplete';
import { searchKeymap } from '@codemirror/search';
import {
  AlignCenter,
  AlignLeft,
  AlignRight,
  ArrowDown,
  ArrowUp,
  Bold,
  CaseSensitive,
  Check,
  CheckSquare,
  ChevronDown,
  ChevronRight,
  ChevronUp,
  ClipboardPaste,
  Clock,
  Code,
  Code2,
  Copy,
  FileOutput,
  FileVideo,
  Heading1,
  Heading2,
  Heading3,
  ImagePlus,
  Info,
  Italic,
  Link2,
  List,
  ListOrdered,
  Minus,
  Paperclip,
  Pilcrow,
  PlusSquare,
  Quote,
  Repeat2,
  Scissors,
  Search,
  Sigma,
  Table as TableIcon,
  TextSelect,
  X,
} from 'lucide-react';
import {
  AUTO_UNTITLED_CHANGED_EVENT,
  computeAssetRelativePath,
  extractAssetSubPathFromRef,
  isAutoUntitledPath,
} from '@sedge/core';
import type { LinkSuggestionItem } from '@sedge/shared-types';
import { createMarkdownLivePreviewPlugin } from './live-preview-plugin';
import { createWikiLinkCompletionSource } from './wikilink-completion';
import './markdown-editor.css';

export type MarkdownEditorMode = 'live';

export interface MarkdownEditorProps {
  /** 文档相对路径（相对于 notes/），用作独立 Undo/Redo 历史栈缓存键 */
  readonly relativePath: string;
  readonly documentTitle?: string;
  readonly onRenameTitle?: (nextTitle: string) => void;
  readonly content: string;
  /** 外部磁盘重载或重置时递增该版本号，强制刷新 CodeMirror 状态 */
  readonly contentRevision?: number;
  readonly colorScheme: 'light' | 'dark';
  readonly preferredLinkFormat: 'relative-markdown' | 'wikilink';
  readonly linkSuggestions: LinkSuggestionItem[];
  readonly scrollToLine?: { line: number; token: number } | null;
  readonly onChange: (nextContent: string) => void;
  readonly onOpenLink: (rawTarget: string) => void;
  readonly onUploadAsset: (file: {
    fileName: string;
    mimeType: string;
    bytesBase64: string;
  }) => Promise<string>;
  readonly resolveAssetUrl: (assetSubPath: string) => Promise<string | null>;
  readonly onOpenAssetPicker?: (onSelectAsset: (assetSubPath: string, fileName: string) => void) => void;
  readonly onConvertToRichDoc?: () => void;
  /** 上报标题行中心相对编辑区顶部的垂直位置，用于对齐大纲展开/收起按钮 */
  readonly onOutlineAnchorChange?: (topPx: number) => void;
  readonly createdAtMs?: number;
  readonly updatedAtMs?: number;
  /** 锁定页面为只读模式 */
  readonly locked?: boolean;
  /** 单页页宽覆盖（未传则继承全局默认） */
  readonly pageWidthOverride?: 'standard' | 'wide' | 'full';
  /** 单页标题样式覆盖（未传则继承全局默认） */
  readonly titleStyleOverride?: 'standard' | 'small' | 'hidden';
  /** 外部请求打开页内查找/替换栏 */
  readonly findReplaceRequest?: { mode: 'find' | 'replace'; token: number } | null;
  /** 外部请求插入本地视频或文件 */
  readonly insertMediaRequest?: { kind: 'video' | 'file'; token: number } | null;
}

interface ContextMenuState {
  readonly x: number;
  readonly y: number;
  readonly hasSelection: boolean;
  readonly canPaste: boolean;
  readonly canMoveUp: boolean;
  readonly canMoveDown: boolean;
}

type SubmenuKey = 'insert' | 'convert' | 'align' | null;

interface SlashPopupState {
  readonly from: number;
  readonly to: number;
  readonly query: string;
  readonly top: number;
  readonly left: number;
}

const SLASH_GRID_COLS = 4;

/**
 * 清理从 AI 回复复制进 Markdown 编辑器的多余空行：
 * - 完整保留围栏代码块（``` / ~~~）内部内容；
 * - 代码块外移除纯空白/零宽字符行，合并连续多余空行，并去掉列表项之间的多余空行。
 */
function normalizeMarkdownPastedText(rawText: string): string {
  if (!rawText) return rawText;
  const lines = rawText.replace(/\r\n?/g, '\n').split('\n');
  const out: string[] = [];
  let inFence = false;
  let fenceChar = '';
  let fenceLen = 0;
  let prevWasBlank = true;

  const isListLine = (s: string) => /^\s*(?:[-*+]\s+|\d+\.\s+)/.test(s);

  for (let i = 0; i < lines.length; i += 1) {
    const line = lines[i]!;
    const trimmed = line.replace(/[\u00A0\u200B\uFEFF]/g, '').trim();
    const fenceMatch = /^(`{3,}|~{3,})/.exec(trimmed);
    if (!inFence && fenceMatch) {
      inFence = true;
      fenceChar = fenceMatch[1]![0] ?? '`';
      fenceLen = fenceMatch[1]!.length;
      out.push(line);
      prevWasBlank = false;
      continue;
    }
    if (inFence) {
      out.push(line);
      if (
        trimmed.length >= fenceLen &&
        trimmed.startsWith(fenceChar.repeat(fenceLen)) &&
        /^[`~]+$/.test(trimmed)
      ) {
        inFence = false;
      }
      continue;
    }
    if (trimmed.length === 0) {
      // 跳过连续空行、首部空行，以及相邻列表项之间的空行
      if (prevWasBlank) continue;
      const prevLine = out[out.length - 1] ?? '';
      let nextIdx = i + 1;
      while (
        nextIdx < lines.length &&
        lines[nextIdx]!.replace(/[\u00A0\u200B\uFEFF]/g, '').trim().length === 0
      ) {
        nextIdx += 1;
      }
      const nextLine = nextIdx < lines.length ? lines[nextIdx]! : '';
      if (!nextLine) continue;
      if (isListLine(prevLine) && isListLine(nextLine)) continue;
      out.push('');
      prevWasBlank = true;
      continue;
    }
    out.push(line.replace(/[\u200B\uFEFF]/g, ''));
    prevWasBlank = false;
  }

  while (out.length > 0 && out[out.length - 1] === '') {
    out.pop();
  }
  return out.join('\n');
}

/**
 * `/` 快速插入面板二维方向导航：
 * - 上半区「基础」为 4 列图标网格，支持上下按行跳转、左右在行内循环切换
 * - 下半区「常用」为单列列表，上下逐项切换，并在边界与网格首尾自然衔接
 */
function navigateSlashMenuIndex(
  currentIndex: number,
  key: 'ArrowUp' | 'ArrowDown' | 'ArrowLeft' | 'ArrowRight',
  basicCount: number,
  commonCount: number,
  cols = SLASH_GRID_COLS
): number {
  const total = basicCount + commonCount;
  if (total <= 0) return 0;
  const idx = ((currentIndex % total) + total) % total;
  const basicRows = basicCount > 0 ? Math.ceil(basicCount / cols) : 0;

  if (key === 'ArrowRight') {
    if (idx < basicCount) {
      const rowStart = Math.floor(idx / cols) * cols;
      const rowEnd = Math.min(rowStart + cols - 1, basicCount - 1);
      return idx < rowEnd ? idx + 1 : rowStart;
    }
    return idx;
  }

  if (key === 'ArrowLeft') {
    if (idx < basicCount) {
      const rowStart = Math.floor(idx / cols) * cols;
      const rowEnd = Math.min(rowStart + cols - 1, basicCount - 1);
      return idx > rowStart ? idx - 1 : rowEnd;
    }
    return idx;
  }

  if (key === 'ArrowDown') {
    if (idx < basicCount) {
      const row = Math.floor(idx / cols);
      if (idx + cols < basicCount) return idx + cols;
      if (row + 1 < basicRows) return basicCount - 1;
      if (commonCount > 0) return basicCount;
      const col = idx % cols;
      return col < basicCount ? col : 0;
    }
    return idx + 1 < total ? idx + 1 : basicCount > 0 ? 0 : basicCount;
  }

  // ArrowUp
  if (idx < basicCount) {
    if (idx - cols >= 0) return idx - cols;
    if (commonCount > 0) return total - 1;
    const col = idx % cols;
    const target = (basicRows - 1) * cols + col;
    return target < basicCount ? target : basicCount - 1;
  }
  if (idx > basicCount) return idx - 1;
  return basicCount > 0 ? (basicRows - 1) * cols : total - 1;
}

interface MarkdownSlashCommand {
  readonly id: string;
  readonly group: 'basic' | 'common';
  readonly title: string;
  readonly keywords: string[];
  readonly icon: React.ComponentType<{ className?: string }>;
  readonly run: (view: EditorView, from: number, to: number) => void;
}

/**
 * 标签页独立 CodeMirror 状态缓存：
 * 保证每个打开的 Markdown 标签页拥有完全独立的 Undo/Redo 历史栈与选区，切换标签不串台、不丢失撤销记录。
 */
const MAX_CACHED_MARKDOWN_STATES = 24;
const markdownEditorStateCache = new Map<
  string,
  { state: EditorState; lastSyncedText: string }
>();

function setMarkdownStateCache(
  key: string,
  entry: { state: EditorState; lastSyncedText: string }
): void {
  if (markdownEditorStateCache.has(key)) {
    markdownEditorStateCache.delete(key);
  } else if (markdownEditorStateCache.size >= MAX_CACHED_MARKDOWN_STATES) {
    const oldestKey = markdownEditorStateCache.keys().next().value;
    if (oldestKey !== undefined) {
      markdownEditorStateCache.delete(oldestKey);
    }
  }
  markdownEditorStateCache.set(key, entry);
}

export function clearMarkdownStateCache(relativePath?: string): void {
  if (relativePath) {
    markdownEditorStateCache.delete(relativePath);
  } else {
    markdownEditorStateCache.clear();
  }
}

async function fileToBase64(file: File): Promise<string> {
  return new Promise((resolve, reject) => {
    const reader = new FileReader();
    reader.onload = () => {
      const raw = String(reader.result ?? '');
      const idx = raw.indexOf(',');
      resolve(idx >= 0 ? raw.slice(idx + 1) : raw);
    };
    reader.onerror = () => reject(reader.error);
    reader.readAsDataURL(file);
  });
}

function wrapSelection(view: EditorView, before: string, after = before, fallback = '文本') {
  const { from, to } = view.state.selection.main;
  const selected = view.state.doc.sliceString(from, to) || fallback;
  const insert = `${before}${selected}${after}`;
  view.dispatch({
    changes: { from, to, insert },
    selection: { anchor: from + before.length, head: from + before.length + selected.length },
  });
  view.focus();
}

/** 列表回车自动续行，空列表项按回车自动退出列表 */
function handleSmartListEnter(view: EditorView): boolean {
  const sel = view.state.selection.main;
  if (!sel.empty) return false;
  const line = view.state.doc.lineAt(sel.from);
  if (sel.from !== line.to) return false;

  const taskMatch = /^(\s*)([-*+]\s+\[[ xX]\]\s+)(.*)$/.exec(line.text);
  if (taskMatch) {
    if (!taskMatch[3]!.trim()) {
      view.dispatch({
        changes: { from: line.from, to: line.to, insert: '' },
        selection: { anchor: line.from },
      });
    } else {
      const insert = `\n${taskMatch[1]}- [ ] `;
      view.dispatch({
        changes: { from: sel.from, insert },
        selection: { anchor: sel.from + insert.length },
      });
    }
    return true;
  }

  const bulletMatch = /^(\s*)([-*+]\s+)(.*)$/.exec(line.text);
  if (bulletMatch) {
    if (!bulletMatch[3]!.trim()) {
      view.dispatch({
        changes: { from: line.from, to: line.to, insert: '' },
        selection: { anchor: line.from },
      });
    } else {
      const insert = `\n${bulletMatch[1]}- `;
      view.dispatch({
        changes: { from: sel.from, insert },
        selection: { anchor: sel.from + insert.length },
      });
    }
    return true;
  }

  const orderedMatch = /^(\s*)(\d+)\.\s+(.*)$/.exec(line.text);
  if (orderedMatch) {
    if (!orderedMatch[3]!.trim()) {
      view.dispatch({
        changes: { from: line.from, to: line.to, insert: '' },
        selection: { anchor: line.from },
      });
    } else {
      const nextNum = Number(orderedMatch[2]) + 1;
      const insert = `\n${orderedMatch[1]}${nextNum}. `;
      view.dispatch({
        changes: { from: sel.from, insert },
        selection: { anchor: sel.from + insert.length },
      });
    }
    return true;
  }

  return false;
}

/** 剥离行首块级前缀（标题、列表、任务、引用）及对齐标签，返回纯正文 */
function stripLineBlockWrapper(raw: string): {
  text: string;
  align: 'left' | 'center' | 'right' | null;
} {
  let text = raw;
  let align: 'left' | 'center' | 'right' | null = null;
  const alignMatch = /^<(div|p)\s+align="(left|center|right)">(.*)<\/\1>$/i.exec(text);
  if (alignMatch) {
    align = alignMatch[2]!.toLowerCase() as 'left' | 'center' | 'right';
    text = alignMatch[3]!;
  }
  text = text
    .replace(/^\s*#{1,6}\s+/, '')
    .replace(/^\s*[-*+]\s+\[[ xX]\]\s+/, '')
    .replace(/^\s*[-*+]\s+/, '')
    .replace(/^\s*\d+\.\s+/, '')
    .replace(/^\s*>\s?/, '');
  return { text, align };
}

function formatMdTimestamp(ms?: number | string): string {
  if (ms === undefined || ms === null || ms === '' || ms === 0) return '—';
  const normalized =
    typeof ms === 'string' && /^\d+$/.test(ms.trim()) ? Number(ms.trim()) : ms;
  const d = new Date(normalized);
  if (Number.isNaN(d.getTime())) return '—';
  const now = new Date();
  const startOfToday = new Date(now.getFullYear(), now.getMonth(), now.getDate()).getTime();
  const startOfTarget = new Date(d.getFullYear(), d.getMonth(), d.getDate()).getTime();
  const diffDays = Math.round((startOfToday - startOfTarget) / 86400000);
  if (diffDays === 0) return '今天';
  if (diffDays === 1) return '昨天';
  if (d.getFullYear() === now.getFullYear()) {
    return `${d.getMonth() + 1}月${d.getDate()}日`;
  }
  return `${d.getFullYear()}年${d.getMonth() + 1}月${d.getDate()}日`;
}

/** 轻量解析 Markdown 顶部 YAML Frontmatter 键值对供「文档属性」区展示 */
function parseMarkdownFrontmatter(raw: string): Array<{ key: string; value: string }> {
  const m = /^---\r?\n([\s\S]*?)\r?\n---(?:\r?\n|$)/.exec(raw);
  if (!m || !m[1]) return [];
  const items: Array<{ key: string; value: string }> = [];
  for (const line of m[1].split(/\r?\n/)) {
    const kv = /^([A-Za-z0-9_\-\u4e00-\u9fff]+)\s*:\s*(.*)$/.exec(line.trim());
    if (kv && kv[1]) {
      items.push({ key: kv[1], value: (kv[2] ?? '').trim().replace(/^["']|["']$/g, '') });
    }
  }
  return items;
}

export function MarkdownEditor({
  relativePath,
  documentTitle,
  onRenameTitle,
  content,
  contentRevision = 0,
  preferredLinkFormat,
  linkSuggestions,
  scrollToLine,
  onChange,
  onOpenLink,
  onUploadAsset,
  resolveAssetUrl,
  onOpenAssetPicker,
  onConvertToRichDoc,
  onOutlineAnchorChange,
  createdAtMs,
  updatedAtMs,
  locked = false,
  pageWidthOverride,
  titleStyleOverride,
  findReplaceRequest,
  insertMediaRequest,
}: MarkdownEditorProps) {
  const [uploading, setUploading] = useState(false);
  const [docTitleStyle, setDocTitleStyle] = useState<'standard' | 'small' | 'hidden'>(() => {
    const raw = document.documentElement.dataset.docTitleStyle;
    return raw === 'small' || raw === 'hidden' ? raw : 'standard';
  });
  const effectiveTitleStyle = titleStyleOverride ?? docTitleStyle;
  const lockedRef = useRef(locked);
  lockedRef.current = locked;
  const readOnlyCompartmentRef = useRef(new Compartment());
  const videoInputRef = useRef<HTMLInputElement | null>(null);
  const fileInputRef = useRef<HTMLInputElement | null>(null);
  const [findBarOpen, setFindBarOpen] = useState(false);
  const [showReplaceRow, setShowReplaceRow] = useState(false);
  const [findQuery, setFindQuery] = useState('');
  const [replaceQuery, setReplaceQuery] = useState('');
  const [findCaseSensitive, setFindCaseSensitive] = useState(false);
  const [findMatchIndex, setFindMatchIndex] = useState(0);
  const [findMatches, setFindMatches] = useState<Array<{ from: number; to: number }>>([]);
  const findInputRef = useRef<HTMLInputElement | null>(null);
  const [showDocInfo, setShowDocInfo] = useState<boolean>(
    () => document.documentElement.dataset.showDocInfo === 'true'
  );
  const [docInfoShowCreated, setDocInfoShowCreated] = useState<boolean>(
    () => document.documentElement.dataset.docInfoShowCreated !== 'false'
  );
  const [docInfoShowUpdated, setDocInfoShowUpdated] = useState<boolean>(
    () => document.documentElement.dataset.docInfoShowUpdated !== 'false'
  );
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

  useEffect(() => {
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
    window.addEventListener('sedge:doc-appearance-changed', onAppearanceChanged);
    return () => window.removeEventListener('sedge:doc-appearance-changed', onAppearanceChanged);
  }, []);

  useEffect(() => {
    if (!docInfoMenuOpen) return;
    const onMouseDown = (e: MouseEvent) => {
      if (docInfoMenuRef.current && !docInfoMenuRef.current.contains(e.target as Node)) {
        setDocInfoMenuOpen(false);
      }
    };
    document.addEventListener('mousedown', onMouseDown);
    return () => document.removeEventListener('mousedown', onMouseDown);
  }, [docInfoMenuOpen]);

  const frontmatterProps = showDocProperties ? parseMarkdownFrontmatter(content) : [];
  const scrollViewportRef = useRef<HTMLDivElement | null>(null);
  const titleRowRef = useRef<HTMLDivElement | null>(null);
  const lastReportedOutlineAnchorRef = useRef<number | null>(null);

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
  }, [onOutlineAnchorChange, relativePath]);
  const [autoUntitledTick, setAutoUntitledTick] = useState(0);
  useEffect(() => {
    const onAutoUntitledChange = () => setAutoUntitledTick((v) => v + 1);
    window.addEventListener(AUTO_UNTITLED_CHANGED_EVENT, onAutoUntitledChange);
    return () => window.removeEventListener(AUTO_UNTITLED_CHANGED_EVENT, onAutoUntitledChange);
  }, []);

  const [titleDraft, setTitleDraft] = useState(() =>
    isAutoUntitledPath(relativePath) ? '' : (documentTitle ?? '')
  );
  const [ctxMenu, setCtxMenu] = useState<ContextMenuState | null>(null);
  const [activeSubmenu, setActiveSubmenu] = useState<SubmenuKey>(null);
  const [slashPopup, setSlashPopup] = useState<SlashPopupState | null>(null);
  const [slashIndex, setSlashIndex] = useState(0);

  const titleInputRef = useRef<HTMLInputElement | null>(null);
  const editorAreaRef = useRef<HTMLDivElement | null>(null);
  const editorHostRef = useRef<HTMLDivElement | null>(null);
  const viewRef = useRef<EditorView | null>(null);
  const slashPopupRef = useRef<SlashPopupState | null>(null);
  slashPopupRef.current = slashPopup;
  const slashIndexRef = useRef(0);
  slashIndexRef.current = slashIndex;

  useEffect(() => {
    setTitleDraft(isAutoUntitledPath(relativePath) ? '' : (documentTitle ?? ''));
  }, [relativePath, documentTitle, autoUntitledTick]);

  // 新建未命名文档时自动聚焦到标题输入框
  useEffect(() => {
    if (isAutoUntitledPath(relativePath)) {
      requestAnimationFrame(() => {
        titleInputRef.current?.focus();
      });
    }
  }, [relativePath]);

  const commitTitleRename = () => {
    const trimmed = titleDraft.trim();
    if (trimmed && (trimmed !== documentTitle || isAutoUntitledPath(relativePath))) {
      onRenameTitle?.(trimmed);
    }
  };

  // 用 ref 保存回调，避免因为父组件重渲染重建 CodeMirror EditorView 导致撤销栈丢失
  const callbacksRef = useRef({
    relativePath,
    preferredLinkFormat,
    linkSuggestions,
    onChange,
    onOpenLink,
    onUploadAsset,
    resolveAssetUrl,
    onOpenAssetPicker,
  });
  callbacksRef.current = {
    relativePath,
    preferredLinkFormat,
    linkSuggestions,
    onChange,
    onOpenLink,
    onUploadAsset,
    resolveAssetUrl,
    onOpenAssetPicker,
  };

  const applySlashSnippet = (view: EditorView, from: number, to: number, snippet: string, cursorOffset?: number) => {
    const nextPos = from + (cursorOffset ?? snippet.length);
    view.dispatch({
      changes: { from, to, insert: snippet },
      selection: { anchor: nextPos },
    });
    setSlashPopup(null);
    view.focus();
  };

  const slashCommands: MarkdownSlashCommand[] = [
    // 基础（图标网格）
    {
      id: 'h1',
      group: 'basic',
      title: '一级标题',
      keywords: ['h1', 'heading', '标题', '一级'],
      icon: Heading1,
      run: (v, f, t) => applySlashSnippet(v, f, t, '# '),
    },
    {
      id: 'h2',
      group: 'basic',
      title: '二级标题',
      keywords: ['h2', 'heading', '标题', '二级'],
      icon: Heading2,
      run: (v, f, t) => applySlashSnippet(v, f, t, '## '),
    },
    {
      id: 'h3',
      group: 'basic',
      title: '三级标题',
      keywords: ['h3', 'heading', '标题', '三级'],
      icon: Heading3,
      run: (v, f, t) => applySlashSnippet(v, f, t, '### '),
    },
    {
      id: 'bullet',
      group: 'basic',
      title: '无序列表',
      keywords: ['ul', 'bullet', 'list', '列表', '无序'],
      icon: List,
      run: (v, f, t) => applySlashSnippet(v, f, t, '- '),
    },
    {
      id: 'ordered',
      group: 'basic',
      title: '有序列表',
      keywords: ['ol', 'ordered', 'list', '有序', '编号'],
      icon: ListOrdered,
      run: (v, f, t) => applySlashSnippet(v, f, t, '1. '),
    },
    {
      id: 'task',
      group: 'basic',
      title: '待办清单',
      keywords: ['todo', 'task', 'checkbox', '待办', '任务', '清单'],
      icon: CheckSquare,
      run: (v, f, t) => applySlashSnippet(v, f, t, '- [ ] '),
    },
    {
      id: 'quote',
      group: 'basic',
      title: '引用块',
      keywords: ['quote', 'blockquote', '引用'],
      icon: Quote,
      run: (v, f, t) => applySlashSnippet(v, f, t, '> '),
    },
    {
      id: 'divider',
      group: 'basic',
      title: '分割线',
      keywords: ['hr', 'divider', '分割线'],
      icon: Minus,
      run: (v, f, t) => applySlashSnippet(v, f, t, '---\n'),
    },
    // 常用（图标 + 文字）
    {
      id: 'code',
      group: 'common',
      title: '代码块',
      keywords: ['code', 'codeblock', '代码', '代码块'],
      icon: Code2,
      run: (v, f, t) => applySlashSnippet(v, f, t, '```\n\n```', 4),
    },
    {
      id: 'table',
      group: 'common',
      title: '表格',
      keywords: ['table', '表格'],
      icon: TableIcon,
      run: (v, f, t) =>
        applySlashSnippet(
          v,
          f,
          t,
          '| 列 1 | 列 2 | 列 3 |\n| --- | --- | --- |\n| 内容 | 内容 | 内容 |\n'
        ),
    },
    ...(onOpenAssetPicker
      ? [
          {
            id: 'image',
            group: 'common' as const,
            title: '图片',
            keywords: ['image', 'img', 'pic', '图片', '插图'],
            icon: ImagePlus,
            run: (v: EditorView, f: number, t: number) => {
              v.dispatch({ changes: { from: f, to: t, insert: '' }, selection: { anchor: f } });
              setSlashPopup(null);
              callbacksRef.current.onOpenAssetPicker?.((assetSubPath, fileName) => {
                insertImageMarkdownAtCursor(assetSubPath, fileName);
              });
            },
          },
        ]
      : []),
    {
      id: 'video',
      group: 'common',
      title: '视频',
      keywords: ['video', 'mp4', 'movie', 'media', '视频'],
      icon: FileVideo,
      run: (v, f, t) => {
        v.dispatch({ changes: { from: f, to: t, insert: '' }, selection: { anchor: f } });
        setSlashPopup(null);
        videoInputRef.current?.click();
      },
    },
    {
      id: 'file',
      group: 'common',
      title: '文件',
      keywords: ['file', 'attachment', 'pdf', 'zip', '文件', '附件'],
      icon: Paperclip,
      run: (v, f, t) => {
        v.dispatch({ changes: { from: f, to: t, insert: '' }, selection: { anchor: f } });
        setSlashPopup(null);
        fileInputRef.current?.click();
      },
    },
    {
      id: 'callout',
      group: 'common',
      title: '提示块',
      keywords: ['callout', 'note', 'info', '提示', '提示框'],
      icon: Info,
      run: (v, f, t) => applySlashSnippet(v, f, t, '> [!NOTE]\n> '),
    },
    {
      id: 'math',
      group: 'common',
      title: '数学公式',
      keywords: ['math', 'latex', 'formula', '数学', '公式'],
      icon: Sigma,
      run: (v, f, t) => applySlashSnippet(v, f, t, '$$\nE = mc^2\n$$', 3),
    },
    {
      id: 'wikilink',
      group: 'common',
      title: '双向链接',
      keywords: ['link', 'wikilink', '双链', '链接', '引用'],
      icon: Link2,
      run: (v, f, t) => applySlashSnippet(v, f, t, '[['),
    },
  ];

  const getFilteredSlashCommands = (query: string) => {
    if (!query) return slashCommands;
    return slashCommands.filter(
      (cmd) =>
        cmd.title.toLowerCase().includes(query) ||
        cmd.keywords.some((k) => k.toLowerCase().includes(query))
    );
  };

  const slashCommandsRef = useRef(getFilteredSlashCommands);
  slashCommandsRef.current = getFilteredSlashCommands;

  const resolveRawImageRef = async (rawRef: string): Promise<string | null> => {
    const subPath = extractAssetSubPathFromRef(rawRef);
    if (!subPath) return null;
    return callbacksRef.current.resolveAssetUrl(subPath);
  };

  const insertImageMarkdownAtCursor = (assetSubPath: string, _altName: string) => {
    const view = viewRef.current;
    if (!view) return;
    const relImgPath = computeAssetRelativePath(callbacksRef.current.relativePath, assetSubPath);
    const snippet = `![](${relImgPath})`;
    const { from, to } = view.state.selection.main;
    view.dispatch({
      changes: { from, to, insert: snippet },
      selection: { anchor: from + snippet.length },
    });
    view.focus();
  };

  const isVideoFile = (file: File): boolean => {
    if (file.type.startsWith('video/')) return true;
    return /\.(mp4|webm|mov|mkv|m4v|ogv|avi)$/i.test(file.name);
  };

  const handleUploadFiles = async (files: File[], preferredKind?: 'image' | 'video' | 'file') => {
    if (lockedRef.current) return;
    const MAX_UPLOAD_BYTES = 200 * 1024 * 1024;
    const validFiles = files.filter((f) => f.size > 0 && f.size <= MAX_UPLOAD_BYTES);
    if (validFiles.length === 0) return;
    const originPath = callbacksRef.current.relativePath;
    setUploading(true);
    try {
      for (const file of validFiles) {
        const bytesBase64 = await fileToBase64(file);
        const assetSubPath = await callbacksRef.current.onUploadAsset({
          fileName: file.name || `file_${Date.now()}`,
          mimeType: file.type || 'application/octet-stream',
          bytesBase64,
        });
        if (callbacksRef.current.relativePath !== originPath) {
          continue;
        }
        const kind =
          preferredKind ??
          (file.type.startsWith('image/')
            ? 'image'
            : isVideoFile(file)
            ? 'video'
            : 'file');
        if (kind === 'image') {
          insertImageMarkdownAtCursor(assetSubPath, file.name || '图片');
        } else if (kind === 'video') {
          const view = viewRef.current;
          if (view) {
            const relPath = computeAssetRelativePath(originPath, assetSubPath);
            const cleanTitle = (file.name || '视频').replace(/"/g, '');
            const snippet = `\n<video src="${relPath}" controls width="100%" title="${cleanTitle}"></video>\n`;
            const { from, to } = view.state.selection.main;
            view.dispatch({
              changes: { from, to, insert: snippet },
              selection: { anchor: from + snippet.length },
            });
            view.focus();
          }
        } else {
          const view = viewRef.current;
          if (view) {
            const relPath = computeAssetRelativePath(originPath, assetSubPath);
            const cleanName = (file.name || '附件').replace(/[\[\]]/g, '');
            const snippet = `[📎 ${cleanName}](${relPath})`;
            const { from, to } = view.state.selection.main;
            view.dispatch({
              changes: { from, to, insert: snippet },
              selection: { anchor: from + snippet.length },
            });
            view.focus();
          }
        }
      }
    } catch {
      // ignore failed upload without leaving uploading stuck
    } finally {
      setUploading(false);
    }
  };

  // 动态响应锁定状态切换
  useEffect(() => {
    const view = viewRef.current;
    if (!view) return;
    view.dispatch({
      effects: readOnlyCompartmentRef.current.reconfigure([
        EditorState.readOnly.of(locked),
        EditorView.editable.of(!locked),
      ]),
    });
  }, [locked]);

  // 外部触发打开查找/替换栏
  useEffect(() => {
    if (!findReplaceRequest) return;
    setFindBarOpen(true);
    setShowReplaceRow(findReplaceRequest.mode === 'replace');
    window.setTimeout(() => findInputRef.current?.focus(), 20);
  }, [findReplaceRequest]);

  // 外部触发插入视频或文件
  useEffect(() => {
    if (!insertMediaRequest || locked) return;
    if (insertMediaRequest.kind === 'video') {
      videoInputRef.current?.click();
    } else {
      fileInputRef.current?.click();
    }
  }, [insertMediaRequest, locked]);

  // 快捷键 Ctrl/Cmd+F 查找、Ctrl/Cmd+H 查找替换
  useEffect(() => {
    const onKeyDown = (e: KeyboardEvent) => {
      if (!(e.ctrlKey || e.metaKey)) return;
      const key = e.key.toLowerCase();
      if (key === 'f' || key === 'h') {
        const area = editorAreaRef.current;
        if (!area || !area.offsetParent) return;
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
    return () => window.removeEventListener('keydown', onKeyDown);
  }, []);

  const computeMdMatches = (query: string, caseSensitive: boolean): Array<{ from: number; to: number }> => {
    const view = viewRef.current;
    if (!view || !query) return [];
    const raw = view.state.doc.toString();
    const hay = caseSensitive ? raw : raw.toLowerCase();
    const needle = caseSensitive ? query : query.toLowerCase();
    const hits: Array<{ from: number; to: number }> = [];
    let start = 0;
    while (start <= hay.length - needle.length) {
      const idx = hay.indexOf(needle, start);
      if (idx === -1) break;
      hits.push({ from: idx, to: idx + needle.length });
      start = idx + Math.max(1, needle.length);
    }
    return hits;
  };

  const selectMdMatch = (hits: Array<{ from: number; to: number }>, idx: number) => {
    const view = viewRef.current;
    if (!view || hits.length === 0) return;
    const safeIdx = ((idx % hits.length) + hits.length) % hits.length;
    const target = hits[safeIdx]!;
    setFindMatchIndex(safeIdx);
    view.dispatch({
      selection: { anchor: target.from, head: target.to },
      effects: EditorView.scrollIntoView(target.from, { y: 'center' }),
    });
  };

  useEffect(() => {
    if (!findBarOpen) {
      setFindMatches([]);
      setFindMatchIndex(0);
      return;
    }
    const hits = computeMdMatches(findQuery, findCaseSensitive);
    setFindMatches(hits);
    setFindMatchIndex((prev) => (hits.length === 0 ? 0 : Math.min(prev, hits.length - 1)));
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [findBarOpen, findQuery, findCaseSensitive, content]);

  const handleMdReplaceCurrent = () => {
    const view = viewRef.current;
    if (!view || locked || findMatches.length === 0) return;
    const target = findMatches[findMatchIndex] ?? findMatches[0];
    if (!target) return;
    view.dispatch({
      changes: { from: target.from, to: target.to, insert: replaceQuery },
      selection: { anchor: target.from + replaceQuery.length },
    });
    window.setTimeout(() => {
      const nextHits = computeMdMatches(findQuery, findCaseSensitive);
      setFindMatches(nextHits);
      if (nextHits.length > 0) {
        selectMdMatch(nextHits, Math.min(findMatchIndex, nextHits.length - 1));
      }
    }, 10);
  };

  const handleMdReplaceAll = () => {
    const view = viewRef.current;
    if (!view || locked || findMatches.length === 0) return;
    const hits = computeMdMatches(findQuery, findCaseSensitive);
    if (hits.length === 0) return;
    view.dispatch({
      changes: hits.map((h) => ({ from: h.from, to: h.to, insert: replaceQuery })),
    });
    setFindMatches([]);
    setFindMatchIndex(0);
  };

  // 构建 / 切换每个标签页独立的 CodeMirror 6 边输边显实例
  useEffect(() => {
    const host = editorHostRef.current;
    if (!host) return;

    const cached = markdownEditorStateCache.get(relativePath);

    const createFreshState = (initialDoc: string) =>
      EditorState.create({
        doc: initialDoc,
        extensions: [
          readOnlyCompartmentRef.current.of([
            EditorState.readOnly.of(lockedRef.current),
            EditorView.editable.of(!lockedRef.current),
          ]),
          history(),
          drawSelection(),
          bracketMatching(),
          EditorView.lineWrapping,
          cmPlaceholder('输入“/”快速插入内容'),
          markdown({ base: markdownLanguage, codeLanguages: languages }),
          syntaxHighlighting(defaultHighlightStyle, { fallback: true }),
          autocompletion({
            override: [
              createWikiLinkCompletionSource({
                getSourcePath: () => callbacksRef.current.relativePath,
                getLinkSuggestions: () => callbacksRef.current.linkSuggestions,
                getPreferredLinkFormat: () => callbacksRef.current.preferredLinkFormat,
              }),
            ],
          }),
          // 输入「·」+ 空格 或 「•」+ 空格，立即自动转为无序列表 "- " 并实时渲染圆点
          EditorView.inputHandler.of((view, from, to, text) => {
            if (from !== to) return false;
            const line = view.state.doc.lineAt(from);
            const before = line.text.slice(0, from - line.from);
            if (text === ' ') {
              const dotMatch = /^(\s*)[·•]$/.exec(before);
              if (dotMatch) {
                const replacement = `${dotMatch[1]}- `;
                view.dispatch({
                  changes: { from: line.from, to: from, insert: replacement },
                  selection: { anchor: line.from + replacement.length },
                });
                return true;
              }
            } else if ((text === '· ' || text === '• ') && /^\s*$/.test(before)) {
              const replacement = '- ';
              view.dispatch({
                changes: { from, to, insert: replacement },
                selection: { anchor: from + replacement.length },
              });
              return true;
            }
            return false;
          }),
          createMarkdownLivePreviewPlugin({
            onOpenLink: (target) => callbacksRef.current.onOpenLink(target),
            resolveAssetUrl: resolveRawImageRef,
          }),
          // 最高优先级拦截快速插入菜单的回车、上下方向键与 Esc，避免被默认换行吞掉
          Prec.highest(
            keymap.of([
              {
                key: 'Enter',
                run: (view) => {
                  const popup = slashPopupRef.current;
                  if (!popup) return false;
                  const items = slashCommandsRef.current(popup.query);
                  if (items.length === 0) return false;
                  const chosen = items[slashIndexRef.current % items.length];
                  if (!chosen) return false;
                  chosen.run(view, popup.from, popup.to);
                  return true;
                },
              },
              {
                key: 'ArrowDown',
                run: () => {
                  const popup = slashPopupRef.current;
                  if (!popup) return false;
                  const items = slashCommandsRef.current(popup.query);
                  if (items.length === 0) return false;
                  const basicCount = items.filter((item) => item.group === 'basic').length;
                  const commonCount = items.length - basicCount;
                  setSlashIndex((i) =>
                    navigateSlashMenuIndex(i, 'ArrowDown', basicCount, commonCount)
                  );
                  return true;
                },
              },
              {
                key: 'ArrowUp',
                run: () => {
                  const popup = slashPopupRef.current;
                  if (!popup) return false;
                  const items = slashCommandsRef.current(popup.query);
                  if (items.length === 0) return false;
                  const basicCount = items.filter((item) => item.group === 'basic').length;
                  const commonCount = items.length - basicCount;
                  setSlashIndex((i) =>
                    navigateSlashMenuIndex(i, 'ArrowUp', basicCount, commonCount)
                  );
                  return true;
                },
              },
              {
                key: 'ArrowLeft',
                run: () => {
                  const popup = slashPopupRef.current;
                  if (!popup) return false;
                  const items = slashCommandsRef.current(popup.query);
                  if (items.length === 0) return false;
                  const basicCount = items.filter((item) => item.group === 'basic').length;
                  const commonCount = items.length - basicCount;
                  setSlashIndex((i) =>
                    navigateSlashMenuIndex(i, 'ArrowLeft', basicCount, commonCount)
                  );
                  return true;
                },
              },
              {
                key: 'ArrowRight',
                run: () => {
                  const popup = slashPopupRef.current;
                  if (!popup) return false;
                  const items = slashCommandsRef.current(popup.query);
                  if (items.length === 0) return false;
                  const basicCount = items.filter((item) => item.group === 'basic').length;
                  const commonCount = items.length - basicCount;
                  setSlashIndex((i) =>
                    navigateSlashMenuIndex(i, 'ArrowRight', basicCount, commonCount)
                  );
                  return true;
                },
              },
              {
                key: 'Escape',
                run: () => {
                  if (!slashPopupRef.current) return false;
                  setSlashPopup(null);
                  return true;
                },
              },
            ])
          ),
          keymap.of([
            {
              key: 'Enter',
              run: handleSmartListEnter,
            },
            {
              key: 'Mod-b',
              run: (v) => {
                wrapSelection(v, '**', '**', '加粗文本');
                return true;
              },
            },
            {
              key: 'Mod-i',
              run: (v) => {
                wrapSelection(v, '*', '*', '斜体文本');
                return true;
              },
            },
            {
              key: 'Mod-e',
              run: (v) => {
                wrapSelection(v, '`', '`', 'code');
                return true;
              },
            },
            ...defaultKeymap,
            ...historyKeymap,
            ...searchKeymap,
            indentWithTab,
          ]),
          EditorView.domEventHandlers({
            blur() {
              window.setTimeout(() => setSlashPopup(null), 150);
              return false;
            },
            mousedown(event, view) {
              if (event.button !== 0) return false;
              const docLen = view.state.doc.length;
              const lastCoords = view.coordsAtPos(docLen);
              if (lastCoords && event.clientY > lastCoords.bottom + 8) {
                event.preventDefault();
                const lastLine = view.state.doc.line(view.state.doc.lines);
                if (lastLine.text.trim().length > 0) {
                  view.dispatch({
                    changes: { from: docLen, insert: '\n' },
                    selection: { anchor: docLen + 1 },
                  });
                } else {
                  view.dispatch({
                    selection: { anchor: docLen },
                  });
                }
                view.focus();
                return true;
              }
              return false;
            },
            paste(event, view) {
              const items = Array.from(event.clipboardData?.files ?? []);
              const imageFiles = items.filter((f) => f.type.startsWith('image/'));
              if (imageFiles.length > 0) {
                event.preventDefault();
                void handleUploadFiles(imageFiles);
                return true;
              }
              const plain = event.clipboardData?.getData('text/plain');
              if (plain && /\r?\n/.test(plain)) {
                const cleaned = normalizeMarkdownPastedText(plain);
                if (cleaned !== plain) {
                  event.preventDefault();
                  const { from, to } = view.state.selection.main;
                  view.dispatch({
                    changes: { from, to, insert: cleaned },
                    selection: { anchor: from + cleaned.length },
                  });
                  return true;
                }
              }
              return false;
            },
            drop(event) {
              const files = Array.from(event.dataTransfer?.files ?? []);
              if (files.length > 0) {
                event.preventDefault();
                void handleUploadFiles(files);
                return true;
              }
              return false;
            },
          }),
          EditorView.updateListener.of((update) => {
            if (update.docChanged) {
              const nextDoc = update.state.doc.toString();
              const entry = markdownEditorStateCache.get(callbacksRef.current.relativePath);
              if (entry) {
                entry.state = update.state;
                entry.lastSyncedText = nextDoc;
              }
              callbacksRef.current.onChange(nextDoc);
            } else {
              const entry = markdownEditorStateCache.get(callbacksRef.current.relativePath);
              if (entry) {
                entry.state = update.state;
              }
            }

            if (update.docChanged || update.selectionSet) {
              const sel = update.state.selection.main;
              if (!sel.empty) {
                setSlashPopup(null);
                return;
              }
              const line = update.state.doc.lineAt(sel.from);
              const textBefore = line.text.slice(0, sel.from - line.from);
              // 支持英文 / 和中文顿号 、 触发快速插入菜单
              const slashMatch = /(?:^|\s)[/、]([^\s/、]*)$/.exec(textBefore);
              if (!slashMatch) {
                setSlashPopup(null);
                return;
              }
              const hostEl = editorAreaRef.current;
              const coords = update.view.coordsAtPos(sel.from);
              if (!hostEl || !coords) {
                setSlashPopup(null);
                return;
              }
              const hostRect = hostEl.getBoundingClientRect();
              const tokenLen = /^\s/.test(slashMatch[0]) ? slashMatch[0].length - 1 : slashMatch[0].length;
              const rawTop = coords.bottom - hostRect.top + 6;
              const popupHeight = 296;
              const top =
                rawTop + popupHeight > hostRect.height
                  ? Math.max(8, coords.top - hostRect.top - popupHeight - 6)
                  : rawTop;
              const left = Math.max(12, Math.min(coords.left - hostRect.left, Math.max(12, hostRect.width - 272)));
              setSlashPopup({
                from: sel.from - tokenLen,
                to: sel.from,
                query: slashMatch[1]!.trim().toLowerCase(),
                top,
                left,
              });
              setSlashIndex(0);
            }
          }),
        ],
      });

    let initialState: EditorState;
    if (cached && cached.lastSyncedText === content) {
      initialState = cached.state;
      setMarkdownStateCache(relativePath, cached);
    } else {
      initialState = createFreshState(content);
      setMarkdownStateCache(relativePath, {
        state: initialState,
        lastSyncedText: content,
      });
    }

    const view = new EditorView({
      state: initialState,
      parent: host,
    });
    viewRef.current = view;

    return () => {
      const entry = markdownEditorStateCache.get(relativePath);
      if (entry) {
        entry.state = view.state;
      }
      view.destroy();
      viewRef.current = null;
    };
  }, [relativePath, contentRevision]);

  // 响应外部异步 content 同步
  useEffect(() => {
    const view = viewRef.current;
    const entry = markdownEditorStateCache.get(relativePath);
    if (!view || !entry) return;
    if (content === entry.lastSyncedText) return;
    const currentText = view.state.doc.toString();
    if (currentText === content) {
      entry.lastSyncedText = content;
      return;
    }
    entry.lastSyncedText = content;
    view.dispatch({
      changes: { from: 0, to: currentText.length, insert: content },
    });
  }, [content, relativePath]);

  // 响应右侧大纲点击跳转指定行号
  useEffect(() => {
    if (!scrollToLine || !viewRef.current) return;
    const view = viewRef.current;
    const safeLine = Math.min(Math.max(1, scrollToLine.line), view.state.doc.lines);
    const lineInfo = view.state.doc.line(safeLine);
    view.dispatch({
      selection: { anchor: lineInfo.from },
      effects: EditorView.scrollIntoView(lineInfo.from, { y: 'start', yMargin: 40 }),
    });
    view.focus();
  }, [scrollToLine]);

  // 关闭右键菜单的全局监听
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

  // 自定义编辑区右键菜单
  const handleContextMenu = (e: React.MouseEvent<HTMLDivElement>) => {
    e.preventDefault();
    const view = viewRef.current;
    if (!view) return;

    const sel = view.state.selection.main;
    const hasSelection = !sel.empty;
    const currentLine = view.state.doc.lineAt(sel.from).number;
    const totalLines = view.state.doc.lines;

    const menuWidth = 200;
    const menuHeight = 320;
    const x = Math.min(e.clientX, Math.max(8, window.innerWidth - menuWidth - 12));
    const y = Math.min(e.clientY, Math.max(8, window.innerHeight - menuHeight - 12));

    setActiveSubmenu(null);
    setCtxMenu({
      x,
      y,
      hasSelection,
      canPaste: true,
      canMoveUp: currentLine > 1,
      canMoveDown: currentLine < totalLines,
    });

    // 动态检测剪贴板是否有内容：若明确为空则隐藏粘贴项
    if (navigator.clipboard && typeof navigator.clipboard.readText === 'function') {
      void navigator.clipboard
        .readText()
        .then((clip) => {
          if (!clip) {
            setCtxMenu((prev) => (prev ? { ...prev, canPaste: false } : null));
          }
        })
        .catch(() => {
          // 权限受限时保持粘贴可见
        });
    }
  };

  // 右键常用操作实现
  const handleCopy = () => {
    const view = viewRef.current;
    if (!view) return;
    const { from, to } = view.state.selection.main;
    const text = view.state.doc.sliceString(from, to);
    if (text) {
      void navigator.clipboard?.writeText(text).catch(() => {
        document.execCommand('copy');
      });
    }
    closeCtxMenu();
    view.focus();
  };

  const handleCut = () => {
    const view = viewRef.current;
    if (!view) return;
    const { from, to } = view.state.selection.main;
    const text = view.state.doc.sliceString(from, to);
    if (text) {
      void navigator.clipboard?.writeText(text).catch(() => {
        document.execCommand('copy');
      });
      view.dispatch({
        changes: { from, to, insert: '' },
        selection: { anchor: from },
      });
    }
    closeCtxMenu();
    view.focus();
  };

  const handlePaste = async () => {
    const view = viewRef.current;
    closeCtxMenu();
    if (!view) return;
    try {
      const rawText = await navigator.clipboard.readText();
      const text = rawText ? normalizeMarkdownPastedText(rawText) : '';
      if (text) {
        const { from, to } = view.state.selection.main;
        view.dispatch({
          changes: { from, to, insert: text },
          selection: { anchor: from + text.length },
        });
      }
    } catch {
      document.execCommand('paste');
    }
    view.focus();
  };

  const handleSelectAll = () => {
    const view = viewRef.current;
    closeCtxMenu();
    if (!view) return;
    view.dispatch({
      selection: { anchor: 0, head: view.state.doc.length },
    });
    view.focus();
  };

  const insertSnippet = (snippet: string, cursorOffset?: number) => {
    const view = viewRef.current;
    closeCtxMenu();
    if (!view) return;
    const { from, to } = view.state.selection.main;
    const pos = from + (cursorOffset ?? snippet.length);
    view.dispatch({
      changes: { from, to, insert: snippet },
      selection: { anchor: pos },
    });
    view.focus();
  };

  const convertCurrentBlock = (
    target: 'paragraph' | 'h1' | 'h2' | 'h3' | 'bullet' | 'ordered' | 'task' | 'quote' | 'code'
  ) => {
    const view = viewRef.current;
    closeCtxMenu();
    if (!view) return;
    const sel = view.state.selection.main;
    const startLine = view.state.doc.lineAt(sel.from).number;
    const endLine = view.state.doc.lineAt(sel.to).number;

    if (target === 'code') {
      const firstLine = view.state.doc.line(startLine);
      const lastLine = view.state.doc.line(endLine);
      const body = view.state.doc.sliceString(firstLine.from, lastLine.to);
      const wrapped = `\`\`\`\n${body}\n\`\`\``;
      view.dispatch({
        changes: { from: firstLine.from, to: lastLine.to, insert: wrapped },
        selection: { anchor: firstLine.from + 4 + body.length },
      });
      view.focus();
      return;
    }

    const changes: Array<{ from: number; to: number; insert: string }> = [];
    for (let l = startLine; l <= endLine; l += 1) {
      const line = view.state.doc.line(l);
      const { text } = stripLineBlockWrapper(line.text);
      let next = text;
      switch (target) {
        case 'paragraph':
          next = text;
          break;
        case 'h1':
          next = `# ${text}`;
          break;
        case 'h2':
          next = `## ${text}`;
          break;
        case 'h3':
          next = `### ${text}`;
          break;
        case 'bullet':
          next = `- ${text}`;
          break;
        case 'ordered':
          next = `${l - startLine + 1}. ${text}`;
          break;
        case 'task':
          next = `- [ ] ${text}`;
          break;
        case 'quote':
          next = `> ${text}`;
          break;
      }
      changes.push({ from: line.from, to: line.to, insert: next });
    }
    view.dispatch({ changes });
    view.focus();
  };

  const alignCurrentBlock = (align: 'left' | 'center' | 'right') => {
    const view = viewRef.current;
    closeCtxMenu();
    if (!view) return;
    const sel = view.state.selection.main;
    const startLine = view.state.doc.lineAt(sel.from).number;
    const endLine = view.state.doc.lineAt(sel.to).number;
    const changes: Array<{ from: number; to: number; insert: string }> = [];
    for (let l = startLine; l <= endLine; l += 1) {
      const line = view.state.doc.line(l);
      const raw = line.text.replace(/^<(div|p)\s+align="(?:left|center|right)">(.*)<\/\1>$/i, '$2');
      const next = align === 'left' ? raw : `<div align="${align}">${raw}</div>`;
      changes.push({ from: line.from, to: line.to, insert: next });
    }
    view.dispatch({ changes });
    view.focus();
  };

  const moveCurrentLine = (direction: -1 | 1) => {
    const view = viewRef.current;
    closeCtxMenu();
    if (!view) return;
    const sel = view.state.selection.main;
    const line = view.state.doc.lineAt(sel.from);
    const targetNo = line.number + direction;
    if (targetNo < 1 || targetNo > view.state.doc.lines) return;
    const targetLine = view.state.doc.line(targetNo);
    const offsetInLine = sel.from - line.from;

    if (direction === -1) {
      const insert = `${line.text}\n${targetLine.text}`;
      view.dispatch({
        changes: { from: targetLine.from, to: line.to, insert },
        selection: { anchor: targetLine.from + offsetInLine },
      });
    } else {
      const insert = `${targetLine.text}\n${line.text}`;
      view.dispatch({
        changes: { from: line.from, to: targetLine.to, insert },
        selection: { anchor: line.from + targetLine.text.length + 1 + offsetInLine },
      });
    }
    view.focus();
  };

  const submenuLeftClass =
    ctxMenu && ctxMenu.x + 390 > window.innerWidth ? 'right-full mr-1' : 'left-full ml-1';

  const pageMaxWidthStyle = pageWidthOverride
    ? ({
        '--doc-max-width':
          pageWidthOverride === 'full' ? '100%' : pageWidthOverride === 'wide' ? '960px' : '760px',
        '--sedge-doc-max-width':
          pageWidthOverride === 'full' ? '100%' : pageWidthOverride === 'wide' ? '960px' : '760px',
      } as React.CSSProperties)
    : undefined;

  return (
    <div style={pageMaxWidthStyle} className="flex min-h-0 flex-1 flex-col overflow-hidden">
      {/* 隐藏的视频与通用文件选择器 */}
      <input
        ref={videoInputRef}
        type="file"
        accept="video/*,.mp4,.webm,.mov,.mkv,.m4v,.ogv,.avi"
        multiple
        className="hidden"
        onChange={(e) => {
          const picked = Array.from(e.target.files ?? []);
          e.target.value = '';
          if (picked.length > 0) void handleUploadFiles(picked, 'video');
        }}
      />
      <input
        ref={fileInputRef}
        type="file"
        multiple
        className="hidden"
        onChange={(e) => {
          const picked = Array.from(e.target.files ?? []);
          e.target.value = '';
          if (picked.length > 0) void handleUploadFiles(picked, 'file');
        }}
      />

      {/* 编辑器主区域（标题与正文统一整页滚动） */}
      <div
        ref={editorAreaRef}
        className="relative flex min-h-0 flex-1 flex-col overflow-hidden"
        onContextMenu={handleContextMenu}
      >
        {/* 页内查找与替换浮层 */}
        {findBarOpen && (
          <div
            onKeyDown={(e) => {
              if (e.key === 'Escape') {
                e.stopPropagation();
                setFindBarOpen(false);
              }
            }}
            className="absolute right-12 top-2.5 z-40 w-[340px] rounded-xl border border-[var(--border-default)] bg-[var(--bg-elevated)] p-2 font-[family-name:var(--font-ui)] text-[12.5px] shadow-[var(--shadow-xl)]"
          >
            <div className="flex items-center gap-1.5">
              <button
                type="button"
                title={showReplaceRow ? '收起替换' : '展开替换'}
                onClick={() => setShowReplaceRow((v) => !v)}
                className="flex h-6 w-6 shrink-0 items-center justify-center rounded-md text-[var(--fg-muted)] hover:bg-[var(--bg-hover)] hover:text-[var(--fg-primary)] cursor-pointer"
              >
                {showReplaceRow ? <ChevronDown className="h-3.5 w-3.5" /> : <ChevronRight className="h-3.5 w-3.5" />}
              </button>
              <div className="relative flex min-w-0 flex-1 items-center">
                <Search className="pointer-events-none absolute left-2 h-3.5 w-3.5 text-[var(--fg-muted)]" />
                <input
                  ref={findInputRef}
                  type="text"
                  value={findQuery}
                  onChange={(e) => setFindQuery(e.target.value)}
                  onKeyDown={(e) => {
                    if (e.key === 'Enter') {
                      e.preventDefault();
                      selectMdMatch(findMatches, e.shiftKey ? findMatchIndex - 1 : findMatchIndex + 1);
                    }
                  }}
                  placeholder="查找当前页面…"
                  className="h-7 w-full rounded-md border border-[var(--border-default)] bg-[var(--bg-surface)] pl-7 pr-14 text-[12.5px] text-[var(--fg-primary)] outline-none focus:border-[var(--accent)]"
                />
                <span className="pointer-events-none absolute right-2 text-[11px] text-[var(--fg-muted)]">
                  {findQuery ? (findMatches.length > 0 ? `${findMatchIndex + 1}/${findMatches.length}` : '0/0') : ''}
                </span>
              </div>
              <button
                type="button"
                title="区分大小写"
                onClick={() => setFindCaseSensitive((v) => !v)}
                className={`flex h-6 w-6 shrink-0 items-center justify-center rounded-md cursor-pointer ${
                  findCaseSensitive
                    ? 'bg-[var(--accent-soft)] text-[var(--accent)]'
                    : 'text-[var(--fg-muted)] hover:bg-[var(--bg-hover)] hover:text-[var(--fg-primary)]'
                }`}
              >
                <CaseSensitive className="h-3.5 w-3.5" />
              </button>
              <button
                type="button"
                title="上一处 (Shift+Enter)"
                disabled={findMatches.length === 0}
                onClick={() => selectMdMatch(findMatches, findMatchIndex - 1)}
                className="flex h-6 w-6 shrink-0 items-center justify-center rounded-md text-[var(--fg-muted)] hover:bg-[var(--bg-hover)] hover:text-[var(--fg-primary)] disabled:opacity-40 cursor-pointer"
              >
                <ChevronUp className="h-3.5 w-3.5" />
              </button>
              <button
                type="button"
                title="下一处 (Enter)"
                disabled={findMatches.length === 0}
                onClick={() => selectMdMatch(findMatches, findMatchIndex + 1)}
                className="flex h-6 w-6 shrink-0 items-center justify-center rounded-md text-[var(--fg-muted)] hover:bg-[var(--bg-hover)] hover:text-[var(--fg-primary)] disabled:opacity-40 cursor-pointer"
              >
                <ChevronDown className="h-3.5 w-3.5" />
              </button>
              <button
                type="button"
                title="关闭 (Esc)"
                onClick={() => setFindBarOpen(false)}
                className="flex h-6 w-6 shrink-0 items-center justify-center rounded-md text-[var(--fg-muted)] hover:bg-[var(--bg-hover)] hover:text-[var(--fg-primary)] cursor-pointer"
              >
                <X className="h-3.5 w-3.5" />
              </button>
            </div>
            {showReplaceRow && (
              <div className="mt-1.5 flex items-center gap-1.5 pl-7">
                <input
                  type="text"
                  value={replaceQuery}
                  disabled={locked}
                  onChange={(e) => setReplaceQuery(e.target.value)}
                  onKeyDown={(e) => {
                    if (e.key === 'Enter') {
                      e.preventDefault();
                      handleMdReplaceCurrent();
                    }
                  }}
                  placeholder={locked ? '页面已锁定，无法替换' : '替换为…'}
                  className="h-7 min-w-0 flex-1 rounded-md border border-[var(--border-default)] bg-[var(--bg-surface)] px-2 text-[12.5px] text-[var(--fg-primary)] outline-none focus:border-[var(--accent)] disabled:opacity-50"
                />
                <button
                  type="button"
                  disabled={locked || findMatches.length === 0}
                  onClick={handleMdReplaceCurrent}
                  className="h-7 shrink-0 rounded-md border border-[var(--border-default)] bg-[var(--bg-surface)] px-2 text-[11.5px] text-[var(--fg-primary)] hover:bg-[var(--bg-hover)] disabled:opacity-40 cursor-pointer"
                >
                  替换
                </button>
                <button
                  type="button"
                  disabled={locked || findMatches.length === 0}
                  onClick={handleMdReplaceAll}
                  className="h-7 shrink-0 rounded-md border border-[var(--border-default)] bg-[var(--bg-surface)] px-2 text-[11.5px] text-[var(--fg-primary)] hover:bg-[var(--bg-hover)] disabled:opacity-40 cursor-pointer"
                >
                  全部
                </button>
              </div>
            )}
          </div>
        )}

        <div
          ref={scrollViewportRef}
          className="sedge-scroll flex min-h-0 flex-1 flex-col overflow-y-auto overflow-x-hidden"
        >
          <div className="shrink-0 px-[var(--doc-padding-x,2.5rem)] pt-6">
            <div
              ref={titleRowRef}
              className={`mx-auto flex w-full max-w-[var(--doc-max-width,760px)] items-center ${
                effectiveTitleStyle === 'hidden'
                  ? 'max-h-2 overflow-hidden opacity-0 transition-all duration-150 hover:max-h-16 hover:opacity-100 focus-within:max-h-16 focus-within:opacity-100'
                  : ''
              }`}
            >
              <input
                ref={titleInputRef}
                type="text"
                value={titleDraft}
                disabled={locked}
                onChange={(e) => setTitleDraft(e.target.value)}
                onBlur={commitTitleRename}
                onKeyDown={(e) => {
                  if (e.key === 'Enter') {
                    e.preventDefault();
                    commitTitleRename();
                    viewRef.current?.focus();
                  }
                }}
                placeholder="请输入标题"
                data-title-style={effectiveTitleStyle === 'small' ? 'small' : 'default'}
                className="sedge-doc-title-input min-w-0 flex-1 bg-transparent font-bold tracking-tight text-[var(--doc-heading-color,var(--fg-primary))] placeholder:text-[var(--fg-muted)]/60 outline-none"
              />
            </div>
            {(showDocInfo || showDocProperties) && (
              <div className="mx-auto w-full max-w-[var(--doc-max-width,760px)] font-[family-name:var(--font-ui)]">
                {showDocInfo && (
                  <div ref={docInfoMenuRef} className="relative mt-2 inline-flex flex-col items-start">
                    <button
                      type="button"
                      onClick={() => setDocInfoMenuOpen((v) => !v)}
                      title="点击设置显示的文档信息"
                      className="inline-flex flex-wrap items-center gap-4 rounded-md px-1.5 py-0.5 -ml-1.5 text-[12px] text-[var(--fg-muted)] transition-colors hover:bg-[var(--bg-hover)] hover:text-[var(--fg-secondary)] cursor-pointer"
                    >
                      {docInfoShowCreated && (
                        <span className="inline-flex items-center gap-1">
                          <Clock className="h-3 w-3" />
                          {formatMdTimestamp(createdAtMs || updatedAtMs)}创建
                        </span>
                      )}
                      {docInfoShowUpdated && (
                        <span>{formatMdTimestamp(updatedAtMs)}修改</span>
                      )}
                      {!docInfoShowCreated && !docInfoShowUpdated && (
                        <span className="inline-flex items-center gap-1">
                          <Clock className="h-3 w-3" />
                          文档信息（点击选择显示项）
                        </span>
                      )}
                    </button>
                    {docInfoMenuOpen && (
                      <div className="absolute left-0 top-full z-40 mt-1.5 w-48 rounded-xl border border-[var(--border-default)] bg-[var(--bg-elevated)] p-1.5 font-[family-name:var(--font-ui)] text-[12.5px] text-[var(--fg-primary)] shadow-[var(--shadow-xl)]">
                        <div className="px-2 py-1 text-[11px] font-medium text-[var(--fg-muted)]">
                          显示文档信息
                        </div>
                        <button
                          type="button"
                          onClick={() =>
                            persistDocInfoSettings({ docInfoShowCreated: !docInfoShowCreated })
                          }
                          className="flex w-full items-center justify-between rounded-md px-2 py-1.5 text-left transition-colors hover:bg-[var(--bg-hover)] cursor-pointer"
                        >
                          <span>创建时间</span>
                          {docInfoShowCreated && <Check className="h-3.5 w-3.5 text-[var(--accent)]" />}
                        </button>
                        <button
                          type="button"
                          onClick={() =>
                            persistDocInfoSettings({ docInfoShowUpdated: !docInfoShowUpdated })
                          }
                          className="flex w-full items-center justify-between rounded-md px-2 py-1.5 text-left transition-colors hover:bg-[var(--bg-hover)] cursor-pointer"
                        >
                          <span>最近修改时间</span>
                          {docInfoShowUpdated && <Check className="h-3.5 w-3.5 text-[var(--accent)]" />}
                        </button>
                        <div className="my-1 h-px bg-[var(--border-subtle)]" />
                        <button
                          type="button"
                          onClick={() => {
                            setDocInfoMenuOpen(false);
                            persistDocInfoSettings({ showDocInfo: false });
                          }}
                          className="flex w-full items-center gap-1.5 rounded-md px-2 py-1.5 text-left text-[var(--danger)] transition-colors hover:bg-[var(--danger-soft)] cursor-pointer"
                        >
                          <X className="h-3.5 w-3.5" />
                          <span>关闭文档信息</span>
                        </button>
                      </div>
                    )}
                  </div>
                )}
                {showDocProperties && (
                  <div className="mt-2.5 space-y-1 rounded-xl border border-[var(--border-subtle)] bg-[var(--bg-muted)]/35 px-3 py-2 text-[12.5px]">
                    {frontmatterProps.length > 0 ? (
                      frontmatterProps.map((prop, idx) => (
                        <div key={idx} className="flex items-center gap-2">
                          <span className="w-24 shrink-0 truncate font-medium text-[var(--fg-secondary)]">
                            {prop.key}
                          </span>
                          <span className="min-w-0 flex-1 truncate text-[var(--fg-primary)]">
                            {prop.value || '（空）'}
                          </span>
                        </div>
                      ))
                    ) : (
                      <div className="text-[12px] text-[var(--fg-muted)]">
                        暂无文档属性（可在文档顶部使用 <code className="font-[family-name:var(--font-mono)]">---</code> YAML Frontmatter 定义）
                      </div>
                    )}
                  </div>
                )}
              </div>
            )}
          </div>
          <div
            ref={editorHostRef}
            className="sedge-cm-host is-live-mode flex-1 min-w-0"
          />
        </div>

        {/* "/" 或中文 "、" 快捷插入菜单浮层 */}
        {slashPopup && (() => {
          const filtered = getFilteredSlashCommands(slashPopup.query);
          const activeIdx = filtered.length > 0 ? slashIndex % filtered.length : -1;
          const basicItems = filtered
            .map((cmd, flatIdx) => ({ cmd, flatIdx }))
            .filter((entry) => entry.cmd.group === 'basic');
          const commonItems = filtered
            .map((cmd, flatIdx) => ({ cmd, flatIdx }))
            .filter((entry) => entry.cmd.group === 'common');
          return (
            <div
              style={{ top: `${slashPopup.top}px`, left: `${slashPopup.left}px` }}
              onMouseDown={(e) => e.preventDefault()}
              className="absolute z-30 w-56 overflow-hidden rounded-xl border border-[var(--border-default)] bg-[var(--bg-elevated)] p-1.5 font-[family-name:var(--font-ui)] text-xs text-[var(--fg-primary)] shadow-[var(--shadow-xl)]"
            >
              <div className="sedge-scroll max-h-72 overflow-y-auto">
                {filtered.length === 0 ? (
                  <div className="px-2 py-3 text-center text-[var(--fg-muted)]">无匹配的块命令</div>
                ) : (
                  <>
                    {basicItems.length > 0 && (
                      <div>
                        <div className="px-1.5 pb-1 pt-0.5 text-[11px] font-medium text-[var(--fg-muted)]">
                          基础
                        </div>
                        <div className="grid grid-cols-4 gap-1">
                          {basicItems.map(({ cmd, flatIdx }) => {
                            const Icon = cmd.icon;
                            return (
                              <button
                                key={cmd.id}
                                type="button"
                                title={cmd.title}
                                data-slash-active={flatIdx === activeIdx ? 'true' : undefined}
                                ref={
                                  flatIdx === activeIdx
                                    ? (el) => el?.scrollIntoView({ block: 'nearest' })
                                    : undefined
                                }
                                onMouseEnter={() => setSlashIndex(flatIdx)}
                                onMouseDown={(e) => {
                                  e.preventDefault();
                                  const view = viewRef.current;
                                  if (view) cmd.run(view, slashPopup.from, slashPopup.to);
                                }}
                                className={`flex h-8 w-full items-center justify-center rounded-md transition-colors cursor-pointer ${
                                  flatIdx === activeIdx
                                    ? 'bg-[var(--accent-soft)] text-[var(--accent)]'
                                    : 'text-[var(--fg-secondary)] hover:bg-[var(--bg-hover)] hover:text-[var(--fg-primary)]'
                                }`}
                              >
                                <Icon className="h-4 w-4" />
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
                        <div className="px-1.5 pb-1 pt-0.5 text-[11px] font-medium text-[var(--fg-muted)]">
                          常用
                        </div>
                        <div className="space-y-0.5">
                          {commonItems.map(({ cmd, flatIdx }) => {
                            const Icon = cmd.icon;
                            return (
                              <button
                                key={cmd.id}
                                type="button"
                                data-slash-active={flatIdx === activeIdx ? 'true' : undefined}
                                ref={
                                  flatIdx === activeIdx
                                    ? (el) => el?.scrollIntoView({ block: 'nearest' })
                                    : undefined
                                }
                                onMouseEnter={() => setSlashIndex(flatIdx)}
                                onMouseDown={(e) => {
                                  e.preventDefault();
                                  const view = viewRef.current;
                                  if (view) cmd.run(view, slashPopup.from, slashPopup.to);
                                }}
                                className={`flex w-full items-center gap-2 rounded-md px-2 py-1.5 text-left transition-colors cursor-pointer ${
                                  flatIdx === activeIdx
                                    ? 'bg-[var(--accent-soft)] text-[var(--fg-primary)]'
                                    : 'text-[var(--fg-primary)] hover:bg-[var(--bg-hover)]'
                                }`}
                              >
                                <Icon className="h-4 w-4 shrink-0 text-[var(--fg-secondary)]" />
                                <span className="truncate text-[13px]">{cmd.title}</span>
                              </button>
                            );
                          })}
                        </div>
                      </div>
                    )}
                  </>
                )}
              </div>
            </div>
          );
        })()}

        {/* 软件自定义右键快捷菜单 */}
        {ctxMenu && (
          <div
            style={{ top: `${ctxMenu.y}px`, left: `${ctxMenu.x}px` }}
            onMouseDown={(e) => e.stopPropagation()}
            onContextMenu={(e) => e.preventDefault()}
            className="fixed z-50 w-48 rounded-lg border border-[var(--border-default)] bg-[var(--bg-elevated)] p-1 font-[family-name:var(--font-ui)] text-[13px] leading-normal text-[var(--fg-primary)] shadow-[var(--shadow-xl)] select-none"
          >
            {ctxMenu.hasSelection && (
              <>
                <button
                  type="button"
                  onClick={handleCopy}
                  className="flex w-full items-center gap-2 rounded-md px-2.5 py-1.5 text-left hover:bg-[var(--bg-hover)] cursor-pointer"
                >
                  <Copy className="h-3.5 w-3.5 text-[var(--fg-muted)]" />
                  <span className="flex-1">复制</span>
                  <span className="text-[10.5px] text-[var(--fg-muted)]">Ctrl+C</span>
                </button>
                <button
                  type="button"
                  onClick={handleCut}
                  className="flex w-full items-center gap-2 rounded-md px-2.5 py-1.5 text-left hover:bg-[var(--bg-hover)] cursor-pointer"
                >
                  <Scissors className="h-3.5 w-3.5 text-[var(--fg-muted)]" />
                  <span className="flex-1">剪切</span>
                  <span className="text-[10.5px] text-[var(--fg-muted)]">Ctrl+X</span>
                </button>
              </>
            )}

            {ctxMenu.canPaste && (
              <button
                type="button"
                onClick={() => void handlePaste()}
                className="flex w-full items-center gap-2 rounded-md px-2.5 py-1.5 text-left hover:bg-[var(--bg-hover)] cursor-pointer"
              >
                <ClipboardPaste className="h-3.5 w-3.5 text-[var(--fg-muted)]" />
                <span className="flex-1">粘贴</span>
                <span className="text-[10.5px] text-[var(--fg-muted)]">Ctrl+V</span>
              </button>
            )}

            <button
              type="button"
              onClick={handleSelectAll}
              className="flex w-full items-center gap-2 rounded-md px-2.5 py-1.5 text-left hover:bg-[var(--bg-hover)] cursor-pointer"
            >
              <TextSelect className="h-3.5 w-3.5 text-[var(--fg-muted)]" />
              <span className="flex-1">全选</span>
              <span className="text-[10.5px] text-[var(--fg-muted)]">Ctrl+A</span>
            </button>

            <div className="my-1 h-px bg-[var(--border-subtle)]" />

            {/* 插入子菜单 */}
            <div
              className="relative"
              onMouseEnter={() => setActiveSubmenu('insert')}
            >
              <button
                type="button"
                onClick={() => setActiveSubmenu((v) => (v === 'insert' ? null : 'insert'))}
                className="flex w-full items-center gap-2 rounded-md px-2.5 py-1.5 text-left hover:bg-[var(--bg-hover)] cursor-pointer"
              >
                <PlusSquare className="h-3.5 w-3.5 text-[var(--fg-muted)]" />
                <span className="flex-1">插入</span>
                <ChevronRight className="h-3.5 w-3.5 text-[var(--fg-muted)]" />
              </button>
              {activeSubmenu === 'insert' && (
                <div
                  className={`absolute top-0 z-50 w-44 rounded-lg border border-[var(--border-default)] bg-[var(--bg-elevated)] p-1 shadow-[var(--shadow-xl)] ${submenuLeftClass}`}
                >
                  {onOpenAssetPicker && (
                    <button
                      type="button"
                      onClick={() => {
                        closeCtxMenu();
                        onOpenAssetPicker((assetSubPath, fileName) =>
                          insertImageMarkdownAtCursor(assetSubPath, fileName)
                        );
                      }}
                      className="flex w-full items-center gap-2 rounded-md px-2.5 py-1.5 text-left hover:bg-[var(--bg-hover)] cursor-pointer"
                    >
                      <ImagePlus className="h-3.5 w-3.5 text-[var(--fg-muted)]" />
                      图片
                    </button>
                  )}
                  <button
                    type="button"
                    onClick={() => {
                      closeCtxMenu();
                      videoInputRef.current?.click();
                    }}
                    className="flex w-full items-center gap-2 rounded-md px-2.5 py-1.5 text-left hover:bg-[var(--bg-hover)] cursor-pointer"
                  >
                    <FileVideo className="h-3.5 w-3.5 text-[var(--fg-muted)]" />
                    视频
                  </button>
                  <button
                    type="button"
                    onClick={() => {
                      closeCtxMenu();
                      fileInputRef.current?.click();
                    }}
                    className="flex w-full items-center gap-2 rounded-md px-2.5 py-1.5 text-left hover:bg-[var(--bg-hover)] cursor-pointer"
                  >
                    <Paperclip className="h-3.5 w-3.5 text-[var(--fg-muted)]" />
                    文件
                  </button>
                  <button
                    type="button"
                    onClick={() => insertSnippet('[[', 2)}
                    className="flex w-full items-center gap-2 rounded-md px-2.5 py-1.5 text-left hover:bg-[var(--bg-hover)] cursor-pointer"
                  >
                    <Link2 className="h-3.5 w-3.5 text-[var(--fg-muted)]" />
                    双向链接
                  </button>
                  <button
                    type="button"
                    onClick={() =>
                      insertSnippet(
                        '\n| 列 1 | 列 2 | 列 3 |\n| --- | --- | --- |\n| 内容 | 内容 | 内容 |\n'
                      )
                    }
                    className="flex w-full items-center gap-2 rounded-md px-2.5 py-1.5 text-left hover:bg-[var(--bg-hover)] cursor-pointer"
                  >
                    <TableIcon className="h-3.5 w-3.5 text-[var(--fg-muted)]" />
                    表格
                  </button>
                  <button
                    type="button"
                    onClick={() => insertSnippet('\n```\n\n```\n', 5)}
                    className="flex w-full items-center gap-2 rounded-md px-2.5 py-1.5 text-left hover:bg-[var(--bg-hover)] cursor-pointer"
                  >
                    <Code2 className="h-3.5 w-3.5 text-[var(--fg-muted)]" />
                    代码块
                  </button>
                  <button
                    type="button"
                    onClick={() => insertSnippet('\n---\n')}
                    className="flex w-full items-center gap-2 rounded-md px-2.5 py-1.5 text-left hover:bg-[var(--bg-hover)] cursor-pointer"
                  >
                    <Minus className="h-3.5 w-3.5 text-[var(--fg-muted)]" />
                    分割线
                  </button>
                  <button
                    type="button"
                    onClick={() => insertSnippet('$E = mc^2$', 9)}
                    className="flex w-full items-center gap-2 rounded-md px-2.5 py-1.5 text-left hover:bg-[var(--bg-hover)] cursor-pointer"
                  >
                    <Sigma className="h-3.5 w-3.5 text-[var(--fg-muted)]" />
                    数学公式
                  </button>
                  <button
                    type="button"
                    onClick={() => insertSnippet('\n> [!NOTE] 提示\n> 在此输入提示内容\n')}
                    className="flex w-full items-center gap-2 rounded-md px-2.5 py-1.5 text-left hover:bg-[var(--bg-hover)] cursor-pointer"
                  >
                    <Info className="h-3.5 w-3.5 text-[var(--fg-muted)]" />
                    提示框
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
                className="flex w-full items-center gap-2 rounded-md px-2.5 py-1.5 text-left hover:bg-[var(--bg-hover)] cursor-pointer"
              >
                <Repeat2 className="h-3.5 w-3.5 text-[var(--fg-muted)]" />
                <span className="flex-1">转换为</span>
                <ChevronRight className="h-3.5 w-3.5 text-[var(--fg-muted)]" />
              </button>
              {activeSubmenu === 'convert' && (
                <div
                  className={`absolute top-0 z-50 w-44 rounded-lg border border-[var(--border-default)] bg-[var(--bg-elevated)] p-1 shadow-[var(--shadow-xl)] ${submenuLeftClass}`}
                >
                  <button
                    type="button"
                    onClick={() => convertCurrentBlock('paragraph')}
                    className="flex w-full items-center gap-2 rounded-md px-2.5 py-1.5 text-left hover:bg-[var(--bg-hover)] cursor-pointer"
                  >
                    <Pilcrow className="h-3.5 w-3.5 text-[var(--fg-muted)]" />
                    正文段落
                  </button>
                  <button
                    type="button"
                    onClick={() => convertCurrentBlock('h1')}
                    className="flex w-full items-center gap-2 rounded-md px-2.5 py-1.5 text-left hover:bg-[var(--bg-hover)] cursor-pointer"
                  >
                    <Heading1 className="h-3.5 w-3.5 text-[var(--fg-muted)]" />
                    一级标题
                  </button>
                  <button
                    type="button"
                    onClick={() => convertCurrentBlock('h2')}
                    className="flex w-full items-center gap-2 rounded-md px-2.5 py-1.5 text-left hover:bg-[var(--bg-hover)] cursor-pointer"
                  >
                    <Heading2 className="h-3.5 w-3.5 text-[var(--fg-muted)]" />
                    二级标题
                  </button>
                  <button
                    type="button"
                    onClick={() => convertCurrentBlock('h3')}
                    className="flex w-full items-center gap-2 rounded-md px-2.5 py-1.5 text-left hover:bg-[var(--bg-hover)] cursor-pointer"
                  >
                    <Heading3 className="h-3.5 w-3.5 text-[var(--fg-muted)]" />
                    三级标题
                  </button>
                  <div className="my-1 h-px bg-[var(--border-subtle)]" />
                  <button
                    type="button"
                    onClick={() => convertCurrentBlock('bullet')}
                    className="flex w-full items-center gap-2 rounded-md px-2.5 py-1.5 text-left hover:bg-[var(--bg-hover)] cursor-pointer"
                  >
                    <List className="h-3.5 w-3.5 text-[var(--fg-muted)]" />
                    无序列表
                  </button>
                  <button
                    type="button"
                    onClick={() => convertCurrentBlock('ordered')}
                    className="flex w-full items-center gap-2 rounded-md px-2.5 py-1.5 text-left hover:bg-[var(--bg-hover)] cursor-pointer"
                  >
                    <ListOrdered className="h-3.5 w-3.5 text-[var(--fg-muted)]" />
                    有序列表
                  </button>
                  <button
                    type="button"
                    onClick={() => convertCurrentBlock('task')}
                    className="flex w-full items-center gap-2 rounded-md px-2.5 py-1.5 text-left hover:bg-[var(--bg-hover)] cursor-pointer"
                  >
                    <CheckSquare className="h-3.5 w-3.5 text-[var(--fg-muted)]" />
                    待办清单
                  </button>
                  <button
                    type="button"
                    onClick={() => convertCurrentBlock('quote')}
                    className="flex w-full items-center gap-2 rounded-md px-2.5 py-1.5 text-left hover:bg-[var(--bg-hover)] cursor-pointer"
                  >
                    <Quote className="h-3.5 w-3.5 text-[var(--fg-muted)]" />
                    引用块
                  </button>
                  <button
                    type="button"
                    onClick={() => convertCurrentBlock('code')}
                    className="flex w-full items-center gap-2 rounded-md px-2.5 py-1.5 text-left hover:bg-[var(--bg-hover)] cursor-pointer"
                  >
                    <Code2 className="h-3.5 w-3.5 text-[var(--fg-muted)]" />
                    代码块
                  </button>
                </div>
              )}
            </div>

            {/* 对齐子菜单 */}
            <div
              className="relative"
              onMouseEnter={() => setActiveSubmenu('align')}
            >
              <button
                type="button"
                onClick={() => setActiveSubmenu((v) => (v === 'align' ? null : 'align'))}
                className="flex w-full items-center gap-2 rounded-md px-2.5 py-1.5 text-left hover:bg-[var(--bg-hover)] cursor-pointer"
              >
                <AlignLeft className="h-3.5 w-3.5 text-[var(--fg-muted)]" />
                <span className="flex-1">对齐</span>
                <ChevronRight className="h-3.5 w-3.5 text-[var(--fg-muted)]" />
              </button>
              {activeSubmenu === 'align' && (
                <div
                  className={`absolute top-0 z-50 w-36 rounded-lg border border-[var(--border-default)] bg-[var(--bg-elevated)] p-1 shadow-[var(--shadow-xl)] ${submenuLeftClass}`}
                >
                  <button
                    type="button"
                    onClick={() => alignCurrentBlock('left')}
                    className="flex w-full items-center gap-2 rounded-md px-2.5 py-1.5 text-left hover:bg-[var(--bg-hover)] cursor-pointer"
                  >
                    <AlignLeft className="h-3.5 w-3.5 text-[var(--fg-muted)]" />
                    左对齐
                  </button>
                  <button
                    type="button"
                    onClick={() => alignCurrentBlock('center')}
                    className="flex w-full items-center gap-2 rounded-md px-2.5 py-1.5 text-left hover:bg-[var(--bg-hover)] cursor-pointer"
                  >
                    <AlignCenter className="h-3.5 w-3.5 text-[var(--fg-muted)]" />
                    居中对齐
                  </button>
                  <button
                    type="button"
                    onClick={() => alignCurrentBlock('right')}
                    className="flex w-full items-center gap-2 rounded-md px-2.5 py-1.5 text-left hover:bg-[var(--bg-hover)] cursor-pointer"
                  >
                    <AlignRight className="h-3.5 w-3.5 text-[var(--fg-muted)]" />
                    右对齐
                  </button>
                </div>
              )}
            </div>

            <div className="my-1 h-px bg-[var(--border-subtle)]" />

            <button
              type="button"
              disabled={!ctxMenu.canMoveUp}
              onClick={() => moveCurrentLine(-1)}
              className="flex w-full items-center gap-2 rounded-md px-2.5 py-1.5 text-left hover:bg-[var(--bg-hover)] disabled:opacity-40 cursor-pointer"
            >
              <ArrowUp className="h-3.5 w-3.5 text-[var(--fg-muted)]" />
              上移块
            </button>
            <button
              type="button"
              disabled={!ctxMenu.canMoveDown}
              onClick={() => moveCurrentLine(1)}
              className="flex w-full items-center gap-2 rounded-md px-2.5 py-1.5 text-left hover:bg-[var(--bg-hover)] disabled:opacity-40 cursor-pointer"
            >
              <ArrowDown className="h-3.5 w-3.5 text-[var(--fg-muted)]" />
              下移块
            </button>
          </div>
        )}
      </div>
    </div>
  );
}
