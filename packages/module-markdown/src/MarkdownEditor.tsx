import React, { useEffect, useMemo, useRef, useState } from 'react';
import { Compartment, EditorState, Prec, StateEffect, StateField } from '@codemirror/state';
import {
  Decoration,
  type DecorationSet,
  EditorView,
  ViewPlugin,
  type ViewUpdate,
  keymap,
  drawSelection,
  lineNumbers,
  placeholder as cmPlaceholder,
} from '@codemirror/view';
import { defaultKeymap, history, historyKeymap, indentWithTab } from '@codemirror/commands';
import { markdown, markdownLanguage } from '@codemirror/lang-markdown';
import type { LanguageDescription } from '@codemirror/language';

let cachedCodeMirrorLanguagesPromise: Promise<readonly LanguageDescription[]> | null = null;
function loadCodeMirrorLanguages(): Promise<readonly LanguageDescription[]> {
  if (!cachedCodeMirrorLanguagesPromise) {
    cachedCodeMirrorLanguagesPromise = import('@codemirror/language-data')
      .then((m) => m.languages)
      .catch(() => []);
  }
  return cachedCodeMirrorLanguagesPromise;
}
import {
  HighlightStyle,
  bracketMatching,
  indentUnit,
  syntaxHighlighting,
} from '@codemirror/language';
import { tags } from '@lezer/highlight';
import { autocompletion } from '@codemirror/autocomplete';
import { searchKeymap } from '@codemirror/search';
import {
  AlignCenter,
  AlignJustify,
  AlignLeft,
  AlignRight,
  ArrowDown,
  ArrowUp,
  Check,
  CheckSquare,
  ChevronRight,
  ClipboardPaste,
  Clock,
  Code2,
  Copy,
  FileVideo,
  Heading1,
  Heading2,
  Heading3,
  Heading4,
  Heading5,
  ImagePlus,
  Info,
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
  Sigma,
  SlidersHorizontal,
  SmilePlus,
  Table as TableIcon,
  TextSelect,
  X,
} from 'lucide-react';
import {
  AttachmentFullscreenModal,
  EditorFindReplaceBar,
  EditorUploadBanner,
  LinkEditPanel,
  fileToBase64,
  formatAlignBlock,
  formatVideoTag,
  normalizeLinkHref,
  parseAlignBlock,
  validateUploadFiles,
} from '@sedge/editor-shared';
import {
  AUTO_UNTITLED_CHANGED_EVENT,
  computeAssetRelativePath,
  extractAssetSubPathFromRef,
  formatAutoUntitledDisplayName,
  isAutoUntitledPath,
  readClipboardText,
} from '@sedge/core';
import { useLocale, useTranslation } from '@sedge/i18n';
import type { LinkSuggestionItem } from '@sedge/shared-types';
import {
  DocEmojiView,
  DocumentPropertiesPanel,
  EmojiPickerPopover,
  applyIconToMarkdownFrontmatter,
  applyPropertiesToMarkdownFrontmatter,
  applyRawYamlToMarkdownFrontmatter,
  extractFrontmatterSection,
  parseFrontmatterYaml,
  type RichDocumentProperty,
} from '@sedge/module-document';
import { createWikiLinkCompletionSource } from './wikilink-completion';
import {
  MarkdownBubbleToolbar,
  type MarkdownBubbleState,
} from './MarkdownBubbleToolbar';
import {
  UnifiedMarkdownPreviewEditor,
  type MarkdownWysiwygHandle,
  type UnifiedMarkdownPreviewHandle,
} from './preview/UnifiedMarkdownPreviewEditor';
import { MarkdownDocumentSession } from './session/MarkdownDocumentSession';
import './markdown-editor.css';

export type MarkdownEditorMode = 'live' | 'source';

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
  readonly onOpenAsset?: (assetSubPath: string) => void;
  readonly onOpenAssetPicker?: (onSelectAsset: (assetSubPath: string, fileName: string) => void) => void;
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
  /** 外部请求执行撤销或重做（供宿主顶部工具栏按钮调用） */
  readonly historyActionRequest?: { type: 'undo' | 'redo'; token: number } | null;
  /** 撤销/重做可用状态变更回调 */
  readonly onHistoryStateChange?: (state: { canUndo: boolean; canRedo: boolean }) => void;
  /** 是否作为内嵌文档渲染（隐藏标题/日期/属性并收紧间距） */
  readonly embedded?: boolean;
  /** 可选受控编辑模式：live（实时预览）或 source（纯源码） */
  readonly editorMode?: MarkdownEditorMode;
  readonly onEditorModeChange?: (mode: MarkdownEditorMode) => void;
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
  readonly placement: 'bottom' | 'top';
  readonly maxHeight: number;
}


import {
  normalizeMarkdownPastedText,
  navigateSlashMenuIndex,
  toggleWrapSelection,
  isSelectionWrappedWith,
  toggleHeadingLevel,
  handleSmartListEnter,
  stripLineBlockWrapper,
  formatMdTimestamp,
  readMarkdownCodeBlockPrefs,
  getSemanticBlockLineRange,
  moveSemanticBlock,
} from './markdown-editor-helpers';

const lightMarkdownHighlightStyle = HighlightStyle.define([
  { tag: tags.keyword, color: '#cf222e' },
  { tag: [tags.name, tags.deleted, tags.character, tags.macroName], color: '#24292f' },
  { tag: [tags.propertyName], color: '#0550ae' },
  { tag: [tags.function(tags.variableName), tags.labelName], color: '#8250df' },
  { tag: [tags.color, tags.constant(tags.name), tags.standard(tags.name)], color: '#0550ae' },
  { tag: [tags.definition(tags.name), tags.separator], color: '#24292f' },
  { tag: [tags.typeName, tags.className, tags.number, tags.changed, tags.annotation, tags.modifier, tags.self, tags.namespace], color: '#953800' },
  { tag: [tags.operator, tags.operatorKeyword, tags.url, tags.escape, tags.regexp, tags.link, tags.special(tags.string)], color: '#0550ae' },
  { tag: [tags.meta, tags.comment], color: '#6e7781', fontStyle: 'italic' },
  { tag: tags.strong, fontWeight: '650' },
  { tag: tags.emphasis, fontStyle: 'italic' },
  { tag: tags.strikethrough, textDecoration: 'line-through' },
  { tag: [tags.atom, tags.bool, tags.special(tags.variableName)], color: '#0550ae' },
  { tag: [tags.processingInstruction, tags.string, tags.inserted], color: '#0a3069' },
  { tag: tags.invalid, color: '#cf222e' },
]);

const darkMarkdownHighlightStyle = HighlightStyle.define([
  { tag: tags.keyword, color: '#ff7b72' },
  { tag: [tags.name, tags.deleted, tags.character, tags.macroName], color: '#e6edf3' },
  { tag: [tags.propertyName], color: '#79c0ff' },
  { tag: [tags.function(tags.variableName), tags.labelName], color: '#d2a8ff' },
  { tag: [tags.color, tags.constant(tags.name), tags.standard(tags.name)], color: '#79c0ff' },
  { tag: [tags.definition(tags.name), tags.separator], color: '#e6edf3' },
  { tag: [tags.typeName, tags.className, tags.number, tags.changed, tags.annotation, tags.modifier, tags.self, tags.namespace], color: '#ffa657' },
  { tag: [tags.operator, tags.operatorKeyword, tags.url, tags.escape, tags.regexp, tags.link, tags.special(tags.string)], color: '#79c0ff' },
  { tag: [tags.meta, tags.comment], color: '#8b949e', fontStyle: 'italic' },
  { tag: tags.strong, fontWeight: '650' },
  { tag: tags.emphasis, fontStyle: 'italic' },
  { tag: tags.strikethrough, textDecoration: 'line-through' },
  { tag: [tags.atom, tags.bool, tags.special(tags.variableName)], color: '#79c0ff' },
  { tag: [tags.processingInstruction, tags.string, tags.inserted], color: '#a5d6ff' },
  { tag: tags.invalid, color: '#ffa198' },
]);

interface MarkdownSlashCommand {
  readonly id: string;
  readonly group: 'basic' | 'common';
  readonly title: string;
  readonly keywords: string[];
  readonly icon: React.ComponentType<{ className?: string; strokeWidth?: number }>;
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

export function clearMarkdownStateCache(
  relativePath?: string,
  includeChildren = false
): void {
  if (!relativePath) {
    markdownEditorStateCache.clear();
    return;
  }
  markdownEditorStateCache.delete(relativePath);
  if (includeChildren) {
    const prefix = `${relativePath}/`;
    for (const key of Array.from(markdownEditorStateCache.keys())) {
      if (key.startsWith(prefix)) {
        markdownEditorStateCache.delete(key);
      }
    }
  }
}

interface MdFindHighlightPayload {
  readonly matches: ReadonlyArray<{ readonly from: number; readonly to: number }>;
  readonly activeIndex: number;
}

const setFindHighlightEffect = StateEffect.define<MdFindHighlightPayload>();

const findHighlightField = StateField.define<DecorationSet>({
  create: () => Decoration.none,
  update(value, tr) {
    let next = tr.docChanged ? value.map(tr.changes) : value;
    for (const effect of tr.effects) {
      if (effect.is(setFindHighlightEffect)) {
        const { matches, activeIndex } = effect.value;
        if (matches.length === 0) {
          next = Decoration.none;
        } else {
          const docLen = tr.state.doc.length;
          const ranges = [];
          for (let i = 0; i < matches.length; i += 1) {
            const m = matches[i]!;
            if (m.from < 0 || m.to > docLen || m.from >= m.to) continue;
            ranges.push(
              Decoration.mark({
                class:
                  i === activeIndex
                    ? 'sedge-find-match sedge-find-match-active'
                    : 'sedge-find-match',
              }).range(m.from, m.to)
            );
          }
          next = Decoration.set(ranges, true);
        }
      }
    }
    return next;
  },
  provide: (f) => EditorView.decorations.from(f),
});

function buildCodeMirrorPhrases(t: (key: string) => string): Record<string, string> {
  return {
    'Control character': t('codemirror.controlCharacter'),
    'Selection deleted': t('codemirror.selectionDeleted'),
    'Folded lines': t('codemirror.foldedLines'),
    'Unfolded lines': t('codemirror.unfoldedLines'),
    to: t('codemirror.to'),
    'folded code': t('codemirror.foldedCode'),
    unfold: t('codemirror.unfold'),
    Completions: t('codemirror.completions'),
    Diagnostics: t('codemirror.diagnostics'),
    'No diagnostics': t('codemirror.noDiagnostics'),
    Find: t('codemirror.find'),
    Replace: t('codemirror.replace'),
    next: t('codemirror.next'),
    previous: t('codemirror.previous'),
    all: t('codemirror.all'),
    'match case': t('codemirror.matchCase'),
    'by word': t('codemirror.byWord'),
    regexp: t('codemirror.regexp'),
    replace: t('codemirror.replace'),
    'replace all': t('codemirror.replaceAll'),
    close: t('codemirror.close'),
    'current match': t('codemirror.currentMatch'),
    'replaced $ matches': t('codemirror.replacedMatches'),
    'replaced match on line $': t('codemirror.replacedMatchOnLine'),
    'on line': t('codemirror.onLine'),
    'Go to line': t('codemirror.goToLine'),
    go: t('codemirror.go'),
  };
}

export function MarkdownEditor({
  relativePath,
  documentTitle,
  onRenameTitle,
  content,
  contentRevision = 0,
  colorScheme,
  preferredLinkFormat,
  linkSuggestions,
  scrollToLine,
  onChange,
  onOpenLink,
  onUploadAsset,
  resolveAssetUrl,
  onOpenAsset,
  onOpenAssetPicker,
  onOutlineAnchorChange,
  createdAtMs,
  updatedAtMs,
  locked = false,
  pageWidthOverride,
  titleStyleOverride,
  findReplaceRequest,
  formatActionRequest,
  onFormatActionResult,
  insertMediaRequest,
  historyActionRequest,
  onHistoryStateChange,
  embedded = false,
  editorMode: controlledMode,
  onEditorModeChange,
}: MarkdownEditorProps) {
  const { t } = useTranslation('markdown');
  const { resolvedLocale } = useLocale();
  const tRef = useRef(t);
  tRef.current = t;
  const onHistoryStateChangeRef = useRef(onHistoryStateChange);
  onHistoryStateChangeRef.current = onHistoryStateChange;
  const lastHistoryActionTokenRef = useRef<number>(0);
  const lastHistoryStateRef = useRef<{ canUndo: boolean; canRedo: boolean }>({
    canUndo: false,
    canRedo: false,
  });
  const [internalMode, setInternalMode] = useState<MarkdownEditorMode>('live');
  const activeMode: MarkdownEditorMode = controlledMode ?? internalMode;
  const activeModeRef = useRef<MarkdownEditorMode>(activeMode);
  activeModeRef.current = activeMode;
  const toggleEditorModeRef = useRef<() => void>(() => {});
  toggleEditorModeRef.current = () => {
    const next: MarkdownEditorMode = activeModeRef.current === 'live' ? 'source' : 'live';
    if (controlledMode === undefined) {
      setInternalMode(next);
    }
    onEditorModeChange?.(next);
  };
  const [uploading, setUploading] = useState(false);
  const [uploadProgress, setUploadProgress] = useState<{ current: number; total: number; fileName: string } | null>(null);
  const [uploadError, setUploadError] = useState<string | null>(null);
  const [docTitleStyle, setDocTitleStyle] = useState<'standard' | 'small' | 'hidden'>(() => {
    const raw = document.documentElement.dataset.docTitleStyle;
    return raw === 'small' || raw === 'hidden' ? raw : 'standard';
  });
  const effectiveTitleStyle = titleStyleOverride ?? docTitleStyle;
  const lockedRef = useRef(locked);
  lockedRef.current = locked;
  const readOnlyCompartmentRef = useRef(new Compartment());
  const highlightCompartmentRef = useRef(new Compartment());
  const indentCompartmentRef = useRef(new Compartment());
  const modeCompartmentRef = useRef(new Compartment());
  const markdownLangCompartmentRef = useRef(new Compartment());
  const placeholderCompartmentRef = useRef(new Compartment());
  const phrasesCompartmentRef = useRef(new Compartment());
  const [sourceEngineMounted, setSourceEngineMounted] = useState<boolean>(
    () => activeMode === 'source'
  );
  const pendingSourceSwitchRef = useRef<{
    markdown: string;
    cursorOffset: number;
    scrollRatio: number;
  } | null>(null);
  const sourceChangeTimerRef = useRef<number | null>(null);
  const flushPendingSourceChangeRef = useRef<() => void>(() => {});
  const [bubbleState, setBubbleState] = useState<MarkdownBubbleState | null>(null);
  const [linkDialog, setLinkDialog] = useState<{
    from: number;
    to: number;
    initialText: string;
    top: number;
    left: number;
    placement: 'top' | 'bottom';
    onCustomConfirm?: (href: string, text: string) => void;
  } | null>(null);
  const linkDialogRef = useRef<HTMLDivElement | null>(null);
  const [lightboxImage, setLightboxImage] = useState<{ src: string; title: string } | null>(null);
  const ideographicCommaSlashEnabledRef = useRef<boolean>(
    typeof document !== 'undefined'
      ? document.documentElement.dataset.ideographicCommaSlash !== 'false'
      : true
  );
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
    () => document.documentElement.dataset.docInfoShowCreated === 'true'
  );
  const [docInfoShowUpdated, setDocInfoShowUpdated] = useState<boolean>(
    () => document.documentElement.dataset.docInfoShowUpdated !== 'false'
  );
  const [docInfoMenuOpen, setDocInfoMenuOpen] = useState(false);
  const docInfoMenuRef = useRef<HTMLDivElement | null>(null);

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

  const [showDocProperties, setShowDocProperties] = useState<boolean>(
    () => document.documentElement.dataset.showDocProperties === 'true'
  );

  useEffect(() => {
    const onAppearanceChanged = (e: Event) => {
      const detail = (
        e as CustomEvent<{
          docTitleStyle?: 'standard' | 'small' | 'hidden';
          showDocInfo?: boolean;
          showDocProperties?: boolean;
          docInfoShowCreated?: boolean;
          docInfoShowUpdated?: boolean;
        }>
      ).detail;
      if (detail?.docTitleStyle) setDocTitleStyle(detail.docTitleStyle);
      if (typeof detail?.showDocInfo === 'boolean') setShowDocInfo(detail.showDocInfo);
      if (typeof detail?.showDocProperties === 'boolean') setShowDocProperties(detail.showDocProperties);
      if (typeof detail?.docInfoShowCreated === 'boolean') setDocInfoShowCreated(detail.docInfoShowCreated);
      if (typeof detail?.docInfoShowUpdated === 'boolean') setDocInfoShowUpdated(detail.docInfoShowUpdated);
      // 同步全局代码缩进偏好（4spaces / 2spaces / tab）
      const view = viewRef.current;
      if (view) {
        const prefs = readMarkdownCodeBlockPrefs();
        view.dispatch({
          effects: indentCompartmentRef.current.reconfigure(indentUnit.of(prefs.indentUnit)),
        });
      }
    };
    const onIdeographicCommaSlashChanged = (e: Event) => {
      const detail = (e as CustomEvent<boolean>).detail;
      ideographicCommaSlashEnabledRef.current = detail !== false;
    };
    window.addEventListener('sedge:doc-appearance-changed', onAppearanceChanged);
    window.addEventListener('sedge:ideographic-comma-slash-changed', onIdeographicCommaSlashChanged);
    return () => {
      window.removeEventListener('sedge:doc-appearance-changed', onAppearanceChanged);
      window.removeEventListener('sedge:ideographic-comma-slash-changed', onIdeographicCommaSlashChanged);
    };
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
  }, [onOutlineAnchorChange, relativePath, effectiveTitleStyle, showDocInfo]);
  const [autoUntitledTick, setAutoUntitledTick] = useState(0);
  useEffect(() => {
    const onAutoUntitledChange = () => setAutoUntitledTick((v) => v + 1);
    window.addEventListener(AUTO_UNTITLED_CHANGED_EVENT, onAutoUntitledChange);
    return () => window.removeEventListener(AUTO_UNTITLED_CHANGED_EVENT, onAutoUntitledChange);
  }, []);

  const [titleDraft, setTitleDraft] = useState(() =>
    isAutoUntitledPath(relativePath)
      ? ''
      : formatAutoUntitledDisplayName(documentTitle ?? '', relativePath)
  );
  const [ctxMenu, setCtxMenu] = useState<ContextMenuState | null>(null);
  const [activeSubmenu, setActiveSubmenu] = useState<SubmenuKey>(null);
  const [slashPopup, setSlashPopup] = useState<SlashPopupState | null>(null);
  const [slashIndex, setSlashIndex] = useState(0);

  const titleInputRef = useRef<HTMLInputElement | null>(null);
  const editorAreaRef = useRef<HTMLDivElement | null>(null);
  const editorHostRef = useRef<HTMLDivElement | null>(null);
  const viewRef = useRef<EditorView | null>(null);
  const wysiwygRef = useRef<MarkdownWysiwygHandle | null>(null);
  const unifiedPreviewRef = useRef<UnifiedMarkdownPreviewHandle | null>(null);
  const prevModeRef = useRef<MarkdownEditorMode>(activeMode);
  const applyingSessionHistoryRef = useRef(false);
  const session = useMemo(
    () => new MarkdownDocumentSession(content, { initialMode: activeModeRef.current }),
    // eslint-disable-next-line react-hooks/exhaustive-deps
    [relativePath, contentRevision]
  );
  const sessionRef = useRef(session);
  sessionRef.current = session;

  const emitHistoryState = () => {
    const canUndo = sessionRef.current.canUndo();
    const canRedo = sessionRef.current.canRedo();
    if (
      lastHistoryStateRef.current.canUndo !== canUndo ||
      lastHistoryStateRef.current.canRedo !== canRedo
    ) {
      lastHistoryStateRef.current = { canUndo, canRedo };
      onHistoryStateChangeRef.current?.({ canUndo, canRedo });
    }
  };

  useEffect(() => {
    const canUndo = session.canUndo();
    const canRedo = session.canRedo();
    lastHistoryStateRef.current = { canUndo, canRedo };
    onHistoryStateChangeRef.current?.({ canUndo, canRedo });
  }, [session]);

  const getViewportScrollRatio = () => {
    const vp = scrollViewportRef.current;
    if (!vp) return 0;
    const maxScroll = vp.scrollHeight - vp.clientHeight;
    return maxScroll > 0 ? Math.max(0, Math.min(1, vp.scrollTop / maxScroll)) : 0;
  };
  const restoreViewportScrollRatio = (ratio: number) => {
    const vp = scrollViewportRef.current;
    if (!vp || !Number.isFinite(ratio)) return;
    const maxScroll = vp.scrollHeight - vp.clientHeight;
    if (maxScroll > 0) {
      vp.scrollTop = Math.round(Math.max(0, Math.min(1, ratio)) * maxScroll);
    }
  };

  const applySessionRestore = (direction: 'undo' | 'redo'): boolean => {
    if (lockedRef.current) return false;
    flushPendingSourceChangeRef.current();
    const restored = direction === 'undo' ? sessionRef.current.undo() : sessionRef.current.redo();
    if (!restored) return true;
    const nextMd = restored.entry.markdown;
    applyingSessionHistoryRef.current = true;
    try {
      const entry = markdownEditorStateCache.get(callbacksRef.current.relativePath);
      if (entry) entry.lastSyncedText = nextMd;

      const view = viewRef.current;
      if (view) {
        const curCm = view.state.doc.toString();
        if (curCm !== nextMd) {
          view.dispatch({
            changes: { from: 0, to: curCm.length, insert: nextMd },
          });
        }
        if (activeModeRef.current === 'source') {
          const safePos = Math.max(0, Math.min(restored.entry.cursorOffset, view.state.doc.length));
          view.dispatch({
            selection: { anchor: safePos },
            effects: EditorView.scrollIntoView(safePos, { y: 'center' }),
          });
        }
      }

      if (activeModeRef.current === 'live') {
        unifiedPreviewRef.current?.applyDocJson(restored.doc, {
          focusAnchor: restored.cursorAnchor,
          scrollIntoView: true,
        });
      } else {
        unifiedPreviewRef.current?.applyDocJson(restored.doc, { scrollIntoView: false });
      }

      requestAnimationFrame(() => restoreViewportScrollRatio(restored.entry.scrollRatio));
      callbacksRef.current.onChange(nextMd);
      emitHistoryState();
    } finally {
      applyingSessionHistoryRef.current = false;
    }
    return true;
  };
  const handleSessionUndoRef = useRef<() => boolean>(() => false);
  handleSessionUndoRef.current = () => applySessionRestore('undo');
  const handleSessionRedoRef = useRef<() => boolean>(() => false);
  handleSessionRedoRef.current = () => applySessionRestore('redo');

  // 外部触发撤销/重做（供宿主顶部工具栏按钮调用）
  useEffect(() => {
    if (!historyActionRequest || locked) return;
    if (historyActionRequest.token === lastHistoryActionTokenRef.current) return;
    lastHistoryActionTokenRef.current = historyActionRequest.token;
    if (historyActionRequest.type === 'undo') {
      applySessionRestore('undo');
    } else {
      applySessionRestore('redo');
    }
    if (activeModeRef.current === 'source') {
      viewRef.current?.focus();
    }
  }, [historyActionRequest, locked]);

  const [iconPickerOpen, setIconPickerOpen] = useState(false);
  const headerPickerRef = useRef<HTMLDivElement | null>(null);

  const frontmatterState = useMemo(() => {
    const extracted = extractFrontmatterSection(content);
    const parsed = extracted.hasFrontmatter
      ? parseFrontmatterYaml(extracted.yamlBody)
      : { icon: undefined, properties: [] as RichDocumentProperty[], advancedKeys: [] as string[] };
    return {
      hasFrontmatter: extracted.hasFrontmatter,
      yamlBody: extracted.yamlBody,
      icon: parsed.icon ?? '',
      properties: parsed.properties,
      advancedKeys: parsed.advancedKeys,
    };
  }, [content]);

  const applyFrontmatterMarkdown = (nextMd: string) => {
    const updated = sessionRef.current.updateFrontmatterMarkdown(nextMd);
    applyingSessionHistoryRef.current = true;
    try {
      const entry = markdownEditorStateCache.get(callbacksRef.current.relativePath);
      if (entry) entry.lastSyncedText = updated.markdown;
      const view = viewRef.current;
      if (view) {
        const curCm = view.state.doc.toString();
        if (curCm !== updated.markdown) {
          view.dispatch({
            changes: { from: 0, to: curCm.length, insert: updated.markdown },
          });
        }
      }
      unifiedPreviewRef.current?.applyDocJson(updated.doc, { scrollIntoView: false });
      callbacksRef.current.onChange(updated.markdown);
    } finally {
      applyingSessionHistoryRef.current = false;
    }
  };

  const handleFrontmatterPropertiesChange = (nextProps: RichDocumentProperty[]) => {
    const currentMd = sessionRef.current.getMarkdown();
    const nextMd = applyPropertiesToMarkdownFrontmatter(currentMd, nextProps);
    applyFrontmatterMarkdown(nextMd);
  };

  const handleFrontmatterIconChange = (nextIcon: string) => {
    const trimmed = nextIcon.trim();
    const currentMd = sessionRef.current.getMarkdown();
    const nextMd = applyIconToMarkdownFrontmatter(currentMd, trimmed);
    applyFrontmatterMarkdown(nextMd);
    if (typeof window !== 'undefined' && callbacksRef.current.relativePath) {
      window.dispatchEvent(
        new CustomEvent('sedge:doc-icon-changed', {
          detail: { relativePath: callbacksRef.current.relativePath, icon: trimmed, source: 'editor' },
        })
      );
    }
  };

  const handleFrontmatterIconChangeRef = useRef(handleFrontmatterIconChange);
  handleFrontmatterIconChangeRef.current = handleFrontmatterIconChange;

  // 打开或修改 Markdown Front Matter icon 时同步至左侧文件树与标签页
  useEffect(() => {
    if (!relativePath || typeof window === 'undefined') return;
    window.dispatchEvent(
      new CustomEvent('sedge:doc-icon-changed', {
        detail: { relativePath, icon: frontmatterState.icon, source: 'editor' },
      })
    );
  }, [relativePath, frontmatterState.icon]);

  // 监听来自左侧栏的图标修改，实时写回当前打开的 Markdown Front Matter
  useEffect(() => {
    if (typeof window === 'undefined') return;
    const onSidebarIconChanged = (e: Event) => {
      const detail = (
        e as CustomEvent<{ relativePath?: string; icon?: string; source?: string }>
      ).detail;
      if (detail?.source !== 'sidebar') return;
      if (!detail.relativePath || detail.relativePath !== callbacksRef.current.relativePath) {
        return;
      }
      const nextIcon = detail.icon?.trim() ?? '';
      const currentMd = sessionRef.current.getMarkdown();
      const nextMd = applyIconToMarkdownFrontmatter(currentMd, nextIcon);
      if (nextMd !== currentMd) {
        applyFrontmatterMarkdown(nextMd);
      }
    };
    window.addEventListener('sedge:doc-icon-changed', onSidebarIconChanged);
    return () => {
      window.removeEventListener('sedge:doc-icon-changed', onSidebarIconChanged);
    };
  }, []);

  // 点击外部关闭标题区图标选择器
  useEffect(() => {
    if (!iconPickerOpen) return;
    const onPointerDown = (e: MouseEvent) => {
      if (headerPickerRef.current && !headerPickerRef.current.contains(e.target as Node)) {
        setIconPickerOpen(false);
      }
    };
    window.addEventListener('mousedown', onPointerDown);
    return () => window.removeEventListener('mousedown', onPointerDown);
  }, [iconPickerOpen]);

  useEffect(() => {
    setIconPickerOpen(false);
  }, [relativePath]);

  const handleApplyFrontmatterYamlSource = (nextYaml: string): string | null => {
    const currentMd = sessionRef.current.getMarkdown();
    const result = applyRawYamlToMarkdownFrontmatter(currentMd, nextYaml);
    if (result.error) return result.error;
    if (typeof result.markdown === 'string') {
      applyFrontmatterMarkdown(result.markdown);
    }
    return null;
  };
  const pendingBodyFocusRef = useRef(false);
  const restoreSelectionPosRef = useRef<number | null>(null);
  const lastCommittedTitleRef = useRef<string | null>(null);
  const slashPopupRef = useRef<SlashPopupState | null>(null);
  slashPopupRef.current = slashPopup;
  const slashIndexRef = useRef(0);
  slashIndexRef.current = slashIndex;

  useEffect(() => {
    lastCommittedTitleRef.current = null;
    setTitleDraft(
      isAutoUntitledPath(relativePath)
        ? ''
        : formatAutoUntitledDisplayName(documentTitle ?? '', relativePath)
    );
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
    if (!trimmed) return;
    if (lastCommittedTitleRef.current === trimmed) return;
    if (trimmed !== documentTitle || isAutoUntitledPath(relativePath)) {
      lastCommittedTitleRef.current = trimmed;
      onRenameTitle?.(trimmed);
    }
  };

  const focusBodyFromTitle = () => {
    pendingBodyFocusRef.current = true;
    restoreSelectionPosRef.current = 0;
    if (activeModeRef.current === 'live') {
      wysiwygRef.current?.focus('start');
      return;
    }
    const view = viewRef.current;
    if (view) {
      view.dispatch({ selection: { anchor: 0 } });
      view.focus();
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
    onOpenAsset,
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
    onOpenAsset,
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
      title: t('slash.h1'),
      keywords: ['h1', 'heading', 'heading 1', '标题', '一级'],
      icon: Heading1,
      run: (v, f, tPos) => applySlashSnippet(v, f, tPos, '# '),
    },
    {
      id: 'h2',
      group: 'basic',
      title: t('slash.h2'),
      keywords: ['h2', 'heading', 'heading 2', '标题', '二级'],
      icon: Heading2,
      run: (v, f, tPos) => applySlashSnippet(v, f, tPos, '## '),
    },
    {
      id: 'h3',
      group: 'basic',
      title: t('slash.h3'),
      keywords: ['h3', 'heading', 'heading 3', '标题', '三级'],
      icon: Heading3,
      run: (v, f, tPos) => applySlashSnippet(v, f, tPos, '### '),
    },
    {
      id: 'h4',
      group: 'basic',
      title: t('slash.h4'),
      keywords: ['h4', 'heading', 'heading 4', '标题', '四级'],
      icon: Heading4,
      run: (v, f, tPos) => applySlashSnippet(v, f, tPos, '#### '),
    },
    {
      id: 'h5',
      group: 'basic',
      title: t('slash.h5'),
      keywords: ['h5', 'heading', 'heading 5', '标题', '五级'],
      icon: Heading5,
      run: (v, f, tPos) => applySlashSnippet(v, f, tPos, '##### '),
    },
    {
      id: 'bullet',
      group: 'basic',
      title: t('slash.bulletList'),
      keywords: ['ul', 'bullet', 'list', '列表', '无序'],
      icon: List,
      run: (v, f, tPos) => applySlashSnippet(v, f, tPos, '- '),
    },
    {
      id: 'ordered',
      group: 'basic',
      title: t('slash.orderedList'),
      keywords: ['ol', 'ordered', 'numbered', 'list', '有序', '编号'],
      icon: ListOrdered,
      run: (v, f, tPos) => applySlashSnippet(v, f, tPos, '1. '),
    },
    {
      id: 'task',
      group: 'basic',
      title: t('slash.taskList'),
      keywords: ['todo', 'task', 'checkbox', '待办', '任务', '清单'],
      icon: CheckSquare,
      run: (v, f, tPos) => applySlashSnippet(v, f, tPos, '- [ ] '),
    },
    {
      id: 'quote',
      group: 'basic',
      title: t('slash.blockquote'),
      keywords: ['quote', 'blockquote', '引用'],
      icon: Quote,
      run: (v, f, tPos) => applySlashSnippet(v, f, tPos, '> '),
    },
    {
      id: 'divider',
      group: 'basic',
      title: t('slash.divider'),
      keywords: ['hr', 'divider', '分割线'],
      icon: Minus,
      run: (v, f, tPos) => applySlashSnippet(v, f, tPos, '---\n'),
    },
    {
      id: 'link',
      group: 'basic',
      title: t('slash.link'),
      keywords: ['link', 'url', 'href', '链接', '超链接'],
      icon: Link2,
      run: (v, f, tPos) => {
        v.dispatch({ changes: { from: f, to: tPos, insert: '' }, selection: { anchor: f } });
        setSlashPopup(null);
        openLinkDialogForRange(v, f, f);
      },
    },
    // 常用（图标 + 文字）
    {
      id: 'code',
      group: 'common',
      title: t('slash.codeBlock'),
      keywords: ['code', 'codeblock', '代码', '代码块'],
      icon: Code2,
      run: (v, f, tPos) => applySlashSnippet(v, f, tPos, '```\n\n```', 4),
    },
    {
      id: 'table',
      group: 'common',
      title: t('slash.table'),
      keywords: ['table', '表格'],
      icon: TableIcon,
      run: (v, f, tPos) =>
        applySlashSnippet(v, f, tPos, tRef.current('snippets.tableTemplate')),
    },
    ...(onOpenAssetPicker
      ? [
          {
            id: 'image',
            group: 'common' as const,
            title: t('slash.image'),
            keywords: ['image', 'img', 'pic', '图片', '插图'],
            icon: ImagePlus,
            run: (v: EditorView, f: number, tPos: number) => {
              v.dispatch({ changes: { from: f, to: tPos, insert: '' }, selection: { anchor: f } });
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
      title: t('slash.video'),
      keywords: ['video', 'mp4', 'movie', 'media', '视频'],
      icon: FileVideo,
      run: (v, f, tPos) => {
        v.dispatch({ changes: { from: f, to: tPos, insert: '' }, selection: { anchor: f } });
        setSlashPopup(null);
        videoInputRef.current?.click();
      },
    },
    {
      id: 'file',
      group: 'common',
      title: t('slash.file'),
      keywords: ['file', 'attachment', 'pdf', 'zip', '文件', '附件'],
      icon: Paperclip,
      run: (v, f, tPos) => {
        v.dispatch({ changes: { from: f, to: tPos, insert: '' }, selection: { anchor: f } });
        setSlashPopup(null);
        fileInputRef.current?.click();
      },
    },
    {
      id: 'callout',
      group: 'common',
      title: t('slash.callout'),
      keywords: ['callout', 'note', 'info', '提示', '提示框'],
      icon: Info,
      run: (v, f, tPos) => applySlashSnippet(v, f, tPos, '> [!NOTE]\n> '),
    },
    {
      id: 'math',
      group: 'common',
      title: t('slash.math'),
      keywords: ['math', 'latex', 'formula', '数学', '公式'],
      icon: Sigma,
      run: (v, f, tPos) => applySlashSnippet(v, f, tPos, '$$\nE = mc^2\n$$', 3),
    },
    {
      id: 'wikilink',
      group: 'common',
      title: t('slash.wikilink'),
      keywords: ['link', 'wikilink', '双链', '链接', '引用'],
      icon: Link2,
      run: (v, f, tPos) => applySlashSnippet(v, f, tPos, '[['),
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

  const insertImageMarkdownAtCursor = (assetSubPath: string, altName: string) => {
    const relImgPath = computeAssetRelativePath(callbacksRef.current.relativePath, assetSubPath);
    if (activeModeRef.current === 'live') {
      wysiwygRef.current?.insertImage(relImgPath, altName || '');
      return;
    }
    const view = viewRef.current;
    if (!view) return;
    const safeAlt = (altName || '').replace(/[\[\]\r\n]/g, '');
    const snippet = `![${safeAlt}](${relImgPath})`;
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

  const openLinkDialogForRange = (view: EditorView, from: number, to: number) => {
    if (lockedRef.current) return;
    const hostEl = editorAreaRef.current;
    if (!hostEl) return;
    const hostRect = hostEl.getBoundingClientRect();
    let coords = view.coordsAtPos(from);
    if (!coords) {
      coords = { left: hostRect.left + 32, right: hostRect.left + 32, top: hostRect.top + 80, bottom: hostRect.top + 100 };
    }
    const vpRect = scrollViewportRef.current?.getBoundingClientRect() ?? hostRect;
    const spaceBelow = vpRect.bottom - coords.bottom - 12;
    const placement: 'top' | 'bottom' = spaceBelow < 140 ? 'top' : 'bottom';
    const top =
      placement === 'top'
        ? Math.max(8, coords.top - hostRect.top - 6)
        : Math.max(8, coords.bottom - hostRect.top + 6);
    const left = Math.max(12, Math.min(coords.left - hostRect.left, Math.max(12, hostRect.width - 392)));
    const initialText = from !== to ? view.state.doc.sliceString(from, to) : '';
    setBubbleState(null);
    setLinkDialog({ from, to, initialText, top, left, placement });
  };

  useEffect(() => {
    if (!linkDialog) return;
    const onOutside = (e: MouseEvent) => {
      if (linkDialogRef.current?.contains(e.target as Node)) return;
      setLinkDialog(null);
    };
    window.addEventListener('mousedown', onOutside);
    return () => window.removeEventListener('mousedown', onOutside);
  }, [linkDialog]);

  const updateBubbleToolbar = (view: EditorView) => {
    if (lockedRef.current || activeModeRef.current !== 'source' || !view.hasFocus) {
      setBubbleState(null);
      return;
    }
    const sel = view.state.selection.main;
    if (sel.empty || sel.from === sel.to) {
      setBubbleState(null);
      return;
    }
    const selectedText = view.state.doc.sliceString(sel.from, sel.to);
    if (!selectedText.trim() || selectedText.includes('\n')) {
      setBubbleState(null);
      return;
    }
    const hostEl = editorAreaRef.current;
    if (!hostEl) return;
    try {
      const start = view.coordsAtPos(sel.from);
      const end = view.coordsAtPos(sel.to);
      if (!start || !end) {
        setBubbleState(null);
        return;
      }
      const hostRect = hostEl.getBoundingClientRect();
      const centerX = (start.left + end.right) / 2 - hostRect.left;
      const topY = Math.min(start.top, end.top) - hostRect.top - 46;
      const top = Math.max(8, Math.round(topY));
      const left = Math.max(12, Math.min(Math.round(centerX - 110), Math.max(12, hostRect.width - 232)));
      setBubbleState({
        top,
        left,
        bold: isSelectionWrappedWith(view.state, '**'),
        italic: isSelectionWrappedWith(view.state, '*') && !isSelectionWrappedWith(view.state, '**'),
        strike: isSelectionWrappedWith(view.state, '~~'),
        code: isSelectionWrappedWith(view.state, '`'),
        math: isSelectionWrappedWith(view.state, '$'),
      });
    } catch {
      setBubbleState(null);
    }
  };

  const handleUploadFiles = async (files: File[], preferredKind?: 'image' | 'video' | 'file') => {
    if (lockedRef.current) return;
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
          insertImageMarkdownAtCursor(assetSubPath, file.name || tRef.current('media.defaultImageName'));
        } else if (kind === 'video') {
          const relPath = computeAssetRelativePath(originPath, assetSubPath);
          const videoTitle = file.name || tRef.current('media.defaultVideoName');
          if (activeModeRef.current === 'live') {
            wysiwygRef.current?.insertVideo(relPath, videoTitle);
          } else {
            const view = viewRef.current;
            if (view) {
              const snippet = `\n${formatVideoTag(relPath, videoTitle)}\n`;
              const { from, to } = view.state.selection.main;
              view.dispatch({
                changes: { from, to, insert: snippet },
                selection: { anchor: from + snippet.length },
              });
              view.focus();
            }
          }
        } else {
          const relPath = computeAssetRelativePath(originPath, assetSubPath);
          const cleanName = (file.name || tRef.current('media.defaultAttachmentName')).replace(/[\[\]]/g, '');
          if (activeModeRef.current === 'live') {
            wysiwygRef.current?.insertLink(relPath, `📎 ${cleanName}`);
          } else {
            const view = viewRef.current;
            if (view) {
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
      }
    } catch (err) {
      setUploadError(
        tRef.current('upload.failed', {
          message: err instanceof Error ? err.message : String(err),
        })
      );
    } finally {
      setUploading(false);
      setUploadProgress(null);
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

  // 动态响应深色 / 浅色文档主题语法高亮切换
  useEffect(() => {
    const view = viewRef.current;
    if (!view) return;
    view.dispatch({
      effects: highlightCompartmentRef.current.reconfigure(
        syntaxHighlighting(
          colorScheme === 'dark' ? darkMarkdownHighlightStyle : lightMarkdownHighlightStyle,
          { fallback: true }
        )
      ),
    });
  }, [colorScheme]);

  // 动态响应界面语言切换（同步 CodeMirror 占位符与内置短语）
  useEffect(() => {
    const view = viewRef.current;
    if (!view) return;
    view.dispatch({
      effects: [
        placeholderCompartmentRef.current.reconfigure(cmPlaceholder(t('editor.placeholder'))),
        phrasesCompartmentRef.current.reconfigure(
          EditorState.phrases.of(buildCodeMirrorPhrases(t))
        ),
      ],
    });
  }, [resolvedLocale, t]);

  // 预览模式（WYSIWYG）与源码模式（CodeMirror 6）双向同步 + 跨模式统一历史 + 光标/滚动映射
  useEffect(() => {
    const prevMode = prevModeRef.current;
    if (prevMode === activeMode) return;
    prevModeRef.current = activeMode;
    setBubbleState(null);
    setSlashPopup(null);

    const view = viewRef.current;
    const currentScrollRatio = getViewportScrollRatio();
    if (activeMode === 'source') {
      if (!sourceEngineMounted) {
        setSourceEngineMounted(true);
      }
      const previewHandle = unifiedPreviewRef.current;
      // 取消挂起的 180ms 预览防抖序列化，避免切入源码模式后滞后定时器覆盖新编辑
      previewHandle?.cancelPendingSerialize();
      const switched = sessionRef.current.switchMode('source', {
        doc: previewHandle?.getDocJson() ?? undefined,
        cursorAnchor: previewHandle?.getCursorAnchor(),
        scrollRatio: currentScrollRatio,
      });
      if (view) {
        const currentCm = view.state.doc.toString();
        if (currentCm !== switched.markdown) {
          const entry = markdownEditorStateCache.get(relativePath);
          if (entry) entry.lastSyncedText = switched.markdown;
          applyingSessionHistoryRef.current = true;
          try {
            view.dispatch({
              changes: { from: 0, to: currentCm.length, insert: switched.markdown },
            });
          } finally {
            applyingSessionHistoryRef.current = false;
          }
        }
        const safeOffset = Math.max(0, Math.min(switched.cursorOffset, view.state.doc.length));
        requestAnimationFrame(() => {
          view.dispatch({
            selection: { anchor: safeOffset },
            effects: EditorView.scrollIntoView(safeOffset, { y: 'center' }),
          });
          restoreViewportScrollRatio(switched.scrollRatio);
          view.focus();
        });
      } else {
        pendingSourceSwitchRef.current = {
          markdown: switched.markdown,
          cursorOffset: switched.cursorOffset,
          scrollRatio: switched.scrollRatio,
        };
      }
    } else {
      flushPendingSourceChangeRef.current();
      const latestMd = view ? view.state.doc.toString() : content;
      const cursorOffset = view ? view.state.selection.main.head : 0;
      const switched = sessionRef.current.switchMode('live', {
        markdown: latestMd,
        cursorOffset,
        scrollRatio: currentScrollRatio,
      });
      requestAnimationFrame(() => {
        unifiedPreviewRef.current?.applyDocJson(switched.doc, {
          focusAnchor: switched.cursorAnchor,
          scrollIntoView: true,
        });
        restoreViewportScrollRatio(switched.scrollRatio);
      });
    }
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [activeMode]);

  // 外部触发打开查找/替换栏（预览模式由统一富文档内核接管，源码模式由 CodeMirror 接管）
  useEffect(() => {
    if (!findReplaceRequest) return;
    if (activeModeRef.current !== 'source') {
      setFindBarOpen(false);
      return;
    }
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
  const smoothCaretUpdateFnRef = useRef<((forceHide?: boolean) => void) | null>(null);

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
    };
    window.addEventListener('sedge:editor-focus-modes-changed', onFocusModesChanged);
    return () =>
      window.removeEventListener('sedge:editor-focus-modes-changed', onFocusModesChanged);
  }, []);

  // 平滑光标：在光标移动时使用硬件加速 translate3d 平滑过渡（通过 CM6 requestMeasure 读写分离）
  useEffect(() => {
    if (!smoothCaret || embedded || locked) {
      smoothCaretUpdateFnRef.current = null;
      return;
    }
    let disposed = false;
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

    const updateCaret = (forceHide = false) => {
      if (disposed) return;
      if (forceHide) {
        hideCaret();
        return;
      }
      const view = viewRef.current;
      if (!view) return;
      view.requestMeasure({
        key: 'sedge-smooth-caret',
        read(v) {
          const host = editorHostRef.current;
          if (!host || !v.hasFocus || !v.state.selection.main.empty) {
            return { kind: 'hide' as const };
          }
          try {
            const coords = v.coordsAtPos(v.state.selection.main.head);
            if (!coords) return { kind: 'skip' as const };
            const hostRect = host.getBoundingClientRect();
            return {
              kind: 'show' as const,
              x: snap(coords.left - hostRect.left),
              y: snap(coords.top - hostRect.top),
              h: snap(Math.max(14, coords.bottom - coords.top)),
            };
          } catch {
            // coordsAtPos 偶发异常时保留上一帧位置，避免闪烁与重置 hasShown
            return { kind: 'skip' as const };
          }
        },
        write(result) {
          if (disposed) return;
          if (result.kind === 'skip') return;
          if (result.kind === 'hide') {
            hideCaret();
            return;
          }
          const el = smoothCaretRef.current;
          if (!el) return;
          if (!hasShown) {
            el.classList.add('is-no-transition');
            el.style.transform = `translate3d(${result.x}px, ${result.y}px, 0)`;
            el.style.height = `${result.h}px`;
            el.style.opacity = '1';
            void el.offsetWidth;
            el.classList.remove('is-no-transition');
            hasShown = true;
          } else {
            el.style.transform = `translate3d(${result.x}px, ${result.y}px, 0)`;
            el.style.height = `${result.h}px`;
            el.style.opacity = '1';
          }
          el.classList.remove('is-idle');
          window.clearTimeout(idleTimer);
          idleTimer = window.setTimeout(() => {
            if (!disposed) {
              el.classList.add('is-idle');
            }
          }, 550);
        },
      });
    };

    smoothCaretUpdateFnRef.current = updateCaret;
    const onResize = () => updateCaret();
    window.addEventListener('resize', onResize);
    updateCaret();

    return () => {
      disposed = true;
      smoothCaretUpdateFnRef.current = null;
      window.clearTimeout(idleTimer);
      window.removeEventListener('resize', onResize);
      hideCaret();
    };
  }, [smoothCaret, embedded, locked]);

  // 外部触发全文格式化（首行缩进 / 英文段落首字母大写）：仅源码模式在此处理，预览模式交由 UnifiedMarkdownPreviewEditor 处理
  const lastFormatActionTokenRef = useRef<number>(0);
  useEffect(() => {
    if (!formatActionRequest || locked) return;
    if (activeModeRef.current !== 'source') return;
    if (formatActionRequest.token === lastFormatActionTokenRef.current) return;
    lastFormatActionTokenRef.current = formatActionRequest.token;
    const view = viewRef.current;
    if (!view) return;

    const doc = view.state.doc;
    const changes: Array<{ from: number; to: number; insert: string }> = [];
    let inCodeFence = false;
    let inFrontmatter = doc.lines > 0 && doc.line(1).text.trim() === '---';

    for (let i = 1; i <= doc.lines; i += 1) {
      const line = doc.line(i);
      const text = line.text;
      const trimmed = text.trim();

      if (inFrontmatter) {
        if (i > 1 && trimmed === '---') {
          inFrontmatter = false;
        }
        continue;
      }

      if (/^```/.test(trimmed) || /^~~~/.test(trimmed)) {
        inCodeFence = !inCodeFence;
        continue;
      }
      if (inCodeFence || !trimmed) continue;

      const isNonBody =
        /^#{1,6}\s/.test(trimmed) ||
        /^>/.test(trimmed) ||
        /^[-*+]\s/.test(trimmed) ||
        /^\d+\.\s/.test(trimmed) ||
        /^\|/.test(trimmed) ||
        /^(-{3,}|\*{3,}|_{3,})$/.test(trimmed);
      if (isNonBody) continue;

      if (formatActionRequest.type === 'first-line-indent') {
        if (!text.startsWith('\u3000\u3000')) {
          const leadingHalf = text.match(/^[ \t]+/)?.[0].length ?? 0;
          changes.push({
            from: line.from,
            to: line.from + leadingHalf,
            insert: '\u3000\u3000',
          });
        }
      } else if (formatActionRequest.type === 'capitalize-first-letter') {
        const match = text.match(/^[\s\u3000]*([a-z])/);
        if (match && match[1]) {
          const offset = match[0].length - 1;
          changes.push({
            from: line.from + offset,
            to: line.from + offset + 1,
            insert: match[1].toUpperCase(),
          });
        }
      }
    }

    if (changes.length > 0) {
      view.dispatch({ changes });
    }
    onFormatActionResult?.({ type: formatActionRequest.type, count: changes.length });
  }, [formatActionRequest, locked, onFormatActionResult]);

  // 外部触发插入视频或文件
  useEffect(() => {
    if (!insertMediaRequest || locked) return;
    if (insertMediaRequest.kind === 'video') {
      videoInputRef.current?.click();
    } else {
      fileInputRef.current?.click();
    }
  }, [insertMediaRequest, locked]);

  // 快捷键 Ctrl/Cmd+F 查找、Ctrl/Cmd+H 查找替换（仅源码模式；预览模式由统一富文档内核接管）
  useEffect(() => {
    const onKeyDown = (e: KeyboardEvent) => {
      if (activeModeRef.current !== 'source') return;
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
    const effects = view.state.field(findHighlightField, false)
      ? [setFindHighlightEffect.of({ matches: hits, activeIndex: safeIdx })]
      : [];
    view.dispatch({
      selection: { anchor: target.from, head: target.to },
      effects,
    });
    window.requestAnimationFrame(() => {
      const host = editorHostRef.current;
      const activeEl = host?.querySelector('.sedge-find-match-active') as HTMLElement | null;
      if (activeEl) {
        activeEl.scrollIntoView({ behavior: 'smooth', block: 'center' });
        return;
      }
      const viewport = scrollViewportRef.current;
      if (!viewport) return;
      try {
        const coords = view.coordsAtPos(target.from);
        if (!coords) return;
        const vpRect = viewport.getBoundingClientRect();
        const nextTop = viewport.scrollTop + (coords.top - vpRect.top) - vpRect.height / 2;
        viewport.scrollTo({ top: Math.max(0, nextTop), behavior: 'smooth' });
      } catch {
        // ignore invalid pos
      }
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

  // 将查找匹配项同步到 CodeMirror 装饰层，高亮所有匹配项与当前激活项
  useEffect(() => {
    const view = viewRef.current;
    if (!view || !view.state.field(findHighlightField, false)) return;
    view.dispatch({
      effects: setFindHighlightEffect.of({
        matches: findBarOpen ? findMatches : [],
        activeIndex: findMatchIndex,
      }),
    });
  }, [findBarOpen, findMatches, findMatchIndex]);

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

  // 构建 / 切换每个标签页独立的 CodeMirror 6 源码实例（默认预览态惰性跳过，首次切入源码态再挂载）
  useEffect(() => {
    if (!sourceEngineMounted) return;
    const host = editorHostRef.current;
    if (!host) return;
    let disposed = false;

    const cached = markdownEditorStateCache.get(relativePath);

    const createFreshState = (initialDoc: string) =>
      EditorState.create({
        doc: initialDoc,
        extensions: [
          readOnlyCompartmentRef.current.of([
            EditorState.readOnly.of(lockedRef.current),
            EditorView.editable.of(!lockedRef.current),
          ]),
          ViewPlugin.fromClass(
            class {
              decorations: DecorationSet;
              constructor(view: EditorView) {
                this.decorations = this.buildDecorations(view);
              }
              update(update: ViewUpdate) {
                if (update.docChanged || update.selectionSet || update.focusChanged) {
                  this.decorations = this.buildDecorations(update.view);
                  smoothCaretUpdateFnRef.current?.();
                }
                if (
                  document.documentElement.dataset.typewriterMode === 'true' &&
                  update.view.hasFocus &&
                  (update.selectionSet || update.docChanged)
                ) {
                  requestAnimationFrame(() => {
                    const scroller = update.view.dom.closest(
                      '.overflow-y-auto, .overflow-auto'
                    ) as HTMLElement | null;
                    if (!scroller) return;
                    const coords = update.view.coordsAtPos(update.view.state.selection.main.head);
                    if (!coords) return;
                    const rect = scroller.getBoundingClientRect();
                    const targetY = rect.top + rect.height / 2;
                    const delta = coords.top - targetY;
                    if (Math.abs(delta) > 4) {
                      scroller.scrollTop += delta;
                    }
                  });
                }
              }
              buildDecorations(view: EditorView): DecorationSet {
                if (document.documentElement.dataset.focusParagraphMode !== 'true') {
                  return Decoration.none;
                }
                const { doc, selection } = view.state;
                const activeLineNo = doc.lineAt(selection.main.head).number;
                let startLine = activeLineNo;
                let endLine = activeLineNo;
                while (startLine > 1 && doc.line(startLine - 1).text.trim() !== '') {
                  startLine -= 1;
                }
                while (endLine < doc.lines && doc.line(endLine + 1).text.trim() !== '') {
                  endLine += 1;
                }
                const decos = [];
                for (let n = startLine; n <= endLine; n += 1) {
                  decos.push(
                    Decoration.line({ class: 'cm-focused-paragraph-line' }).range(
                      doc.line(n).from
                    )
                  );
                }
                return Decoration.set(decos);
              }
            },
            { decorations: (v) => v.decorations }
          ),
          history(),
          drawSelection(),
          bracketMatching(),
          EditorView.lineWrapping,
          placeholderCompartmentRef.current.of(cmPlaceholder(tRef.current('editor.placeholder'))),
          phrasesCompartmentRef.current.of(
            EditorState.phrases.of(buildCodeMirrorPhrases(tRef.current))
          ),
          markdownLangCompartmentRef.current.of(markdown({ base: markdownLanguage })),
          highlightCompartmentRef.current.of(
            syntaxHighlighting(
              colorScheme === 'dark' ? darkMarkdownHighlightStyle : lightMarkdownHighlightStyle,
              { fallback: true }
            )
          ),
          indentCompartmentRef.current.of(
            indentUnit.of(readMarkdownCodeBlockPrefs().indentUnit)
          ),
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
            if (view.composing) return false;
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
          modeCompartmentRef.current.of([lineNumbers()]),
          findHighlightField,
          // 最高优先级拦截快速插入菜单的回车、上下方向键与 Esc，避免被默认换行吞掉
          Prec.highest(
            keymap.of([
              {
                key: 'Enter',
                run: (view) => {
                  if (view.composing) return false;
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
                run: (view) => {
                  if (view.composing) return false;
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
                run: (view) => {
                  if (view.composing) return false;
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
                run: (view) => {
                  if (view.composing) return false;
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
                run: (view) => {
                  if (view.composing) return false;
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
                run: (view) => {
                  if (view.composing) return false;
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
              key: 'Mod-Shift-m',
              run: () => {
                toggleEditorModeRef.current();
                return true;
              },
            },
            {
              key: 'Mod-b',
              run: (v) => {
                toggleWrapSelection(v, '**', '**', tRef.current('snippets.boldText'));
                return true;
              },
            },
            {
              key: 'Mod-i',
              run: (v) => {
                toggleWrapSelection(v, '*', '*', tRef.current('snippets.italicText'));
                return true;
              },
            },
            {
              key: 'Mod-Shift-x',
              run: (v) => {
                toggleWrapSelection(v, '~~', '~~', tRef.current('snippets.strikeText'));
                return true;
              },
            },
            {
              key: 'Mod-e',
              run: (v) => {
                toggleWrapSelection(v, '`', '`', tRef.current('snippets.inlineCode'));
                return true;
              },
            },
            {
              key: 'Mod-k',
              run: (v) => {
                if (lockedRef.current) return false;
                const { from, to } = v.state.selection.main;
                openLinkDialogForRange(v, from, to);
                return true;
              },
            },
            { key: 'Mod-z', run: () => handleSessionUndoRef.current() },
            { key: 'Mod-Shift-z', run: () => handleSessionRedoRef.current() },
            { key: 'Mod-y', run: () => handleSessionRedoRef.current() },
            { key: 'Mod-1', run: (v) => toggleHeadingLevel(v, 1) },
            { key: 'Mod-2', run: (v) => toggleHeadingLevel(v, 2) },
            { key: 'Mod-3', run: (v) => toggleHeadingLevel(v, 3) },
            { key: 'Mod-4', run: (v) => toggleHeadingLevel(v, 4) },
            { key: 'Mod-5', run: (v) => toggleHeadingLevel(v, 5) },
            ...defaultKeymap,
            ...historyKeymap,
            ...searchKeymap,
            indentWithTab,
          ]),
          EditorView.domEventHandlers({
            blur() {
              window.setTimeout(() => {
                setSlashPopup(null);
                setBubbleState(null);
              }, 150);
              return false;
            },
            mousedown(event, view) {
              if (event.button !== 0 || lockedRef.current) return false;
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
              if (lockedRef.current) return false;
              const items = Array.from(event.clipboardData?.files ?? []);
              const imageFiles = items.filter((f) => f.type.startsWith('image/'));
              if (imageFiles.length > 0) {
                event.preventDefault();
                void handleUploadFiles(imageFiles);
                return true;
              }
              const plain = event.clipboardData?.getData('text/plain');
              // 选中文本直接粘贴有效 URL 时，自动生成标准 Markdown 超链接 [选中文本](url)
              if (plain && !/\s/.test(plain.trim())) {
                const validUrl = normalizeLinkHref(plain);
                const sel = view.state.selection.main;
                if (validUrl && /^(?:https?:\/\/|mailto:)/i.test(validUrl) && !sel.empty) {
                  const selectedText = view.state.doc.sliceString(sel.from, sel.to);
                  if (selectedText && !selectedText.includes('\n')) {
                    event.preventDefault();
                    const inserted = `[${selectedText}](${validUrl})`;
                    view.dispatch({
                      changes: { from: sel.from, to: sel.to, insert: inserted },
                      selection: { anchor: sel.from + inserted.length },
                    });
                    return true;
                  }
                }
              }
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
              if (lockedRef.current) return false;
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
              const entry = markdownEditorStateCache.get(callbacksRef.current.relativePath);
              if (entry) {
                entry.state = update.state;
              }
              if (!applyingSessionHistoryRef.current) {
                if (sourceChangeTimerRef.current !== null) {
                  window.clearTimeout(sourceChangeTimerRef.current);
                }
                sourceChangeTimerRef.current = window.setTimeout(() => {
                  sourceChangeTimerRef.current = null;
                  const activeView = viewRef.current;
                  if (!activeView || applyingSessionHistoryRef.current) return;
                  const nextDoc = activeView.state.doc.toString();
                  const curEntry = markdownEditorStateCache.get(callbacksRef.current.relativePath);
                  if (curEntry) {
                    curEntry.state = activeView.state;
                    curEntry.lastSyncedText = nextDoc;
                  }
                  sessionRef.current.commitFromSource(nextDoc, {
                    cursorOffset: activeView.state.selection.main.head,
                    scrollRatio: getViewportScrollRatio(),
                  });
                  emitHistoryState();
                  callbacksRef.current.onChange(nextDoc);
                }, 150);
              }
            } else {
              const entry = markdownEditorStateCache.get(callbacksRef.current.relativePath);
              if (entry) {
                entry.state = update.state;
              }
            }

            if (update.docChanged || update.selectionSet || update.focusChanged) {
              updateBubbleToolbar(update.view);
            }

            if (update.docChanged || update.selectionSet) {
              if (lockedRef.current || activeModeRef.current !== 'source') {
                setSlashPopup(null);
                return;
              }
              const sel = update.state.selection.main;
              if (!sel.empty) {
                setSlashPopup(null);
                return;
              }
              // 仅在文档内容变更或菜单已处于打开态时更新，防止光标移到已有 "/" 后误弹出
              if (!update.docChanged && !slashPopupRef.current) {
                return;
              }
              const line = update.state.doc.lineAt(sel.from);
              const textBefore = line.text.slice(0, sel.from - line.from);
              // 根据全局设置决定是否兼容中文顿号 "、" 触发快速插入菜单
              const slashPattern = ideographicCommaSlashEnabledRef.current
                ? /(?:^|\s)[/、]([^\s/、]*)$/
                : /(?:^|\s)\/([^\s/]*)$/;
              const slashMatch = slashPattern.exec(textBefore);
              if (update.view.composing && !(slashMatch && slashMatch[1] === '')) {
                return;
              }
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
              const vpRect = scrollViewportRef.current?.getBoundingClientRect() ?? hostRect;
              const tokenLen = /^\s/.test(slashMatch[0]) ? slashMatch[0].length - 1 : slashMatch[0].length;
              const spaceBelow = vpRect.bottom - coords.bottom - 12;
              const spaceAbove = coords.top - vpRect.top - 12;
              const placement: 'bottom' | 'top' =
                spaceBelow < 292 && spaceAbove > spaceBelow ? 'top' : 'bottom';
              const maxHeight = Math.max(
                120,
                Math.min(288, Math.floor(placement === 'top' ? spaceAbove : spaceBelow))
              );
              const top =
                placement === 'top'
                  ? coords.top - hostRect.top - 6
                  : coords.bottom - hostRect.top + 6;
              const left = Math.max(12, Math.min(coords.left - hostRect.left, Math.max(12, hostRect.width - 292)));
              setSlashPopup({
                from: sel.from - tokenLen,
                to: sel.from,
                query: slashMatch[1]!.trim().toLowerCase(),
                top,
                left,
                placement,
                maxHeight,
              });
              setSlashIndex(0);
            }
          }),
        ],
      });

    const pendingSwitch = pendingSourceSwitchRef.current;
    pendingSourceSwitchRef.current = null;
    const targetInitialContent = pendingSwitch?.markdown ?? sessionRef.current.getMarkdown() ?? content;

    let initialState: EditorState;
    if (cached && cached.lastSyncedText === targetInitialContent) {
      initialState = cached.state;
      setMarkdownStateCache(relativePath, cached);
    } else {
      initialState = createFreshState(targetInitialContent);
      setMarkdownStateCache(relativePath, {
        state: initialState,
        lastSyncedText: targetInitialContent,
      });
    }

    const view = new EditorView({
      state: initialState,
      parent: host,
    });
    viewRef.current = view;

    flushPendingSourceChangeRef.current = () => {
      if (sourceChangeTimerRef.current === null) return;
      window.clearTimeout(sourceChangeTimerRef.current);
      sourceChangeTimerRef.current = null;
      const activeView = viewRef.current;
      if (!activeView || applyingSessionHistoryRef.current) return;
      const nextDoc = activeView.state.doc.toString();
      const curEntry = markdownEditorStateCache.get(callbacksRef.current.relativePath);
      if (curEntry) {
        curEntry.state = activeView.state;
        curEntry.lastSyncedText = nextDoc;
      }
      sessionRef.current.commitFromSource(nextDoc, {
        cursorOffset: activeView.state.selection.main.head,
        scrollRatio: getViewportScrollRatio(),
      });
      emitHistoryState();
      callbacksRef.current.onChange(nextDoc);
    };

    void loadCodeMirrorLanguages().then((codeLanguages) => {
      if (disposed || viewRef.current !== view || codeLanguages.length === 0) return;
      view.dispatch({
        effects: markdownLangCompartmentRef.current.reconfigure(
          markdown({ base: markdownLanguage, codeLanguages })
        ),
      });
    });

    if (pendingSwitch) {
      const safeOffset = Math.max(0, Math.min(pendingSwitch.cursorOffset, view.state.doc.length));
      requestAnimationFrame(() => {
        if (disposed || viewRef.current !== view) return;
        view.dispatch({
          selection: { anchor: safeOffset },
          effects: EditorView.scrollIntoView(safeOffset, { y: 'center' }),
        });
        restoreViewportScrollRatio(pendingSwitch.scrollRatio);
        view.focus();
      });
    }

    if (pendingBodyFocusRef.current) {
      pendingBodyFocusRef.current = false;
      if (activeModeRef.current === 'live') {
        restoreSelectionPosRef.current = null;
        requestAnimationFrame(() => {
          wysiwygRef.current?.focus('start');
        });
      } else {
        const targetPos = Math.min(
          Math.max(0, restoreSelectionPosRef.current ?? 0),
          view.state.doc.length
        );
        restoreSelectionPosRef.current = null;
        view.dispatch({ selection: { anchor: targetPos } });
        view.focus();
        requestAnimationFrame(() => {
          if (viewRef.current === view && !view.hasFocus) {
            view.focus();
          }
        });
      }
    }

    return () => {
      disposed = true;
      flushPendingSourceChangeRef.current();
      flushPendingSourceChangeRef.current = () => {};
      if (view.hasFocus || wysiwygRef.current?.hasFocus()) {
        pendingBodyFocusRef.current = true;
        restoreSelectionPosRef.current = view.state.selection.main.head;
      }
      const entry = markdownEditorStateCache.get(relativePath);
      if (entry) {
        entry.state = view.state;
      }
      view.destroy();
      viewRef.current = null;
    };
  }, [relativePath, contentRevision, sourceEngineMounted]);

  // 响应外部异步 content 同步（同时同步源码内核与预览内核）
  useEffect(() => {
    const view = viewRef.current;
    const entry = markdownEditorStateCache.get(relativePath);
    if (view && entry && content !== entry.lastSyncedText) {
      const currentText = view.state.doc.toString();
      entry.lastSyncedText = content;
      if (currentText !== content) {
        applyingSessionHistoryRef.current = true;
        try {
          view.dispatch({
            changes: { from: 0, to: currentText.length, insert: content },
          });
        } finally {
          applyingSessionHistoryRef.current = false;
        }
      }
    }
    if (content !== sessionRef.current.getMarkdown()) {
      const reset = sessionRef.current.resetExternal(content);
      emitHistoryState();
      if (activeModeRef.current === 'live') {
        unifiedPreviewRef.current?.applyDocJson(reset.doc, { scrollIntoView: false });
      }
    }
  }, [content, relativePath, contentRevision]);

  // 响应右侧大纲点击跳转指定行号
  useEffect(() => {
    if (!scrollToLine) return;
    if (activeModeRef.current === 'live') {
      wysiwygRef.current?.scrollToLine(content, scrollToLine.line);
      return;
    }
    if (!viewRef.current) return;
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

  // 自定义编辑区右键菜单（仅源码模式由 CodeMirror 接管；预览模式由统一富文档内核自身处理）
  const handleContextMenu = (e: React.MouseEvent<HTMLDivElement>) => {
    if (activeModeRef.current !== 'source') return;
    e.preventDefault();
    const view = viewRef.current;
    if (!view) return;

    const sel = view.state.selection.main;
    const hasSelection = !sel.empty;
    const blockRange = getSemanticBlockLineRange(view.state, sel.from);
    const totalLines = view.state.doc.lines;

    const menuWidth = 200;
    const menuHeight = lockedRef.current ? 120 : 320;
    const x = Math.min(e.clientX, Math.max(8, window.innerWidth - menuWidth - 12));
    const y = Math.min(e.clientY, Math.max(8, window.innerHeight - menuHeight - 12));

    setActiveSubmenu(null);
    setCtxMenu({
      x,
      y,
      hasSelection,
      canPaste: !lockedRef.current,
      canMoveUp: !lockedRef.current && blockRange.startLine > 1,
      canMoveDown: !lockedRef.current && blockRange.endLine < totalLines,
    });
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
    if (!view || lockedRef.current) return;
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
    if (!view || lockedRef.current) return;
    try {
      const rawText = await readClipboardText();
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
    if (!view || lockedRef.current) return;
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
    if (!view || lockedRef.current) return;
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

  const alignCurrentBlock = (align: 'left' | 'center' | 'right' | 'justify') => {
    const view = viewRef.current;
    closeCtxMenu();
    if (!view || lockedRef.current) return;
    const sel = view.state.selection.main;
    const startLine = view.state.doc.lineAt(sel.from).number;
    const endLine = view.state.doc.lineAt(sel.to).number;
    const changes: Array<{ from: number; to: number; insert: string }> = [];
    for (let l = startLine; l <= endLine; l += 1) {
      const line = view.state.doc.line(l);
      const parsed = parseAlignBlock(line.text);
      const raw = parsed ? parsed.inner : line.text;
      const next = formatAlignBlock(raw, align);
      changes.push({ from: line.from, to: line.to, insert: next });
    }
    view.dispatch({ changes });
    view.focus();
  };

  const moveCurrentLine = (direction: -1 | 1) => {
    const view = viewRef.current;
    closeCtxMenu();
    if (!view || lockedRef.current) return;
    moveSemanticBlock(view, direction);
    view.focus();
  };

  const handleBottomBlankClick = () => {
    if (lockedRef.current) return;
    if (activeModeRef.current === 'live') {
      wysiwygRef.current?.focus('end');
      return;
    }
    const view = viewRef.current;
    if (!view) return;
    const docLen = view.state.doc.length;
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
      <EditorUploadBanner
        uploading={uploading}
        progress={uploadProgress}
        error={uploadError}
        onDismissError={() => setUploadError(null)}
      />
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
        <EditorFindReplaceBar
          open={findBarOpen}
          embedded={embedded}
          readOnly={locked}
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
          onPrevMatch={() => selectMdMatch(findMatches, findMatchIndex - 1)}
          onNextMatch={() => selectMdMatch(findMatches, findMatchIndex + 1)}
          onReplaceCurrent={handleMdReplaceCurrent}
          onReplaceAll={handleMdReplaceAll}
          onClose={() => setFindBarOpen(false)}
          inputRef={findInputRef}
        />

        <div
          ref={scrollViewportRef}
          className="sedge-scroll flex min-h-0 flex-1 flex-col overflow-y-auto overflow-x-hidden"
        >
          {!embedded && (
          <div
            className="doc-theme-article sedge-rt-editor group/doc-header relative w-full shrink-0 !pb-0"
            style={
              pageWidthOverride
                ? {
                    maxWidth:
                      pageWidthOverride === 'full'
                        ? '100%'
                        : pageWidthOverride === 'wide'
                        ? '960px'
                        : '760px',
                  }
                : undefined
            }
          >
            <div ref={headerPickerRef} className="relative">
              {activeMode === 'live' && !locked && (!frontmatterState.icon || showDocProperties) && (
                <div
                  className={`mb-1.5 flex flex-wrap items-center gap-2 font-[family-name:var(--font-ui)] text-[13px] text-[var(--fg-muted)] transition-opacity duration-150 ${
                    iconPickerOpen
                      ? 'opacity-100'
                      : 'opacity-0 group-hover/doc-header:opacity-100 focus-within:opacity-100'
                  }`}
                >
                  {!frontmatterState.icon && (
                    <button
                      type="button"
                      onClick={() => setIconPickerOpen((v) => !v)}
                      className="inline-flex min-w-0 items-center gap-1.5 whitespace-nowrap rounded-md px-1.5 py-1 transition-colors hover:bg-[var(--bg-hover)] hover:text-[var(--fg-primary)] cursor-pointer"
                    >
                      <SmilePlus className="h-4 w-4 shrink-0" />
                      <span className="truncate">{t('header.addIcon')}</span>
                    </button>
                  )}
                  {showDocProperties &&
                    (frontmatterState.properties.length > 0 || frontmatterState.advancedKeys.length > 0 ? (
                      <button
                        type="button"
                        onClick={() => {
                          handleFrontmatterPropertiesChange([]);
                        }}
                        className="inline-flex min-w-0 items-center gap-1.5 whitespace-nowrap rounded-md px-1.5 py-1 transition-colors hover:bg-[var(--bg-hover)] hover:text-[var(--danger)] cursor-pointer"
                      >
                        <SlidersHorizontal className="h-4 w-4 shrink-0" />
                        <span className="truncate">{t('header.removeProperties')}</span>
                      </button>
                    ) : (
                      <button
                        type="button"
                        onClick={() => {
                          handleFrontmatterPropertiesChange([
                            { key: t('header.defaultPropertyKey'), type: 'text', value: '' },
                          ]);
                        }}
                        className="inline-flex min-w-0 items-center gap-1.5 whitespace-nowrap rounded-md px-1.5 py-1 transition-colors hover:bg-[var(--bg-hover)] hover:text-[var(--fg-primary)] cursor-pointer"
                      >
                        <SlidersHorizontal className="h-4 w-4 shrink-0" />
                        <span className="truncate">{t('header.addProperties')}</span>
                      </button>
                    ))}
                </div>
              )}
              {iconPickerOpen && !locked && (
                <EmojiPickerPopover
                  selectedEmoji={frontmatterState.icon}
                  onSelect={(emoji) => {
                    handleFrontmatterIconChange(emoji);
                    setIconPickerOpen(false);
                  }}
                  onRemove={() => {
                    handleFrontmatterIconChange('');
                    setIconPickerOpen(false);
                  }}
                />
              )}
              <div
                ref={titleRowRef}
                className={`flex w-full items-center gap-2.5 ${
                  effectiveTitleStyle === 'hidden'
                    ? 'max-h-2 overflow-hidden opacity-0 transition-all duration-150 hover:max-h-16 hover:opacity-100 focus-within:max-h-16 focus-within:opacity-100'
                    : ''
                }`}
              >
                {frontmatterState.icon && (
                  <button
                    type="button"
                    disabled={locked}
                    onClick={() => {
                      if (locked) return;
                      setIconPickerOpen((v) => !v);
                    }}
                    title={t('header.iconButtonTitle')}
                    style={{ border: 'none', boxShadow: 'none' }}
                    className={`inline-flex shrink-0 appearance-none items-center justify-center rounded-lg border-none bg-transparent p-0 shadow-none ring-0 outline-none focus:outline-none focus-visible:outline-none transition-colors hover:bg-[var(--bg-hover)] cursor-pointer ${
                      effectiveTitleStyle === 'small' ? 'h-8 w-8' : 'h-10 w-10'
                    }`}
                  >
                    <DocEmojiView
                      emoji={frontmatterState.icon}
                      size={effectiveTitleStyle === 'small' ? 24 : 30}
                    />
                  </button>
                )}
                <input
                  ref={titleInputRef}
                  type="text"
                  value={titleDraft}
                  disabled={locked}
                  onChange={(e) => setTitleDraft(e.target.value)}
                  onBlur={commitTitleRename}
                  onKeyDown={(e) => {
                    if (e.nativeEvent.isComposing || e.keyCode === 229) return;
                    if (
                      e.key === 'Enter' ||
                      (e.key === 'Tab' && !e.shiftKey && !e.ctrlKey && !e.metaKey && !e.altKey)
                    ) {
                      e.preventDefault();
                      commitTitleRename();
                      focusBodyFromTitle();
                    }
                  }}
                  placeholder={t('header.titlePlaceholder')}
                  data-title-style={effectiveTitleStyle === 'small' ? 'small' : 'default'}
                  className="sedge-doc-title-input min-w-0 flex-1 bg-transparent font-bold tracking-tight text-[var(--doc-heading-color,var(--fg-primary))] placeholder:text-[var(--fg-muted)]/60 outline-none"
                />
              </div>
            </div>
            {showDocInfo && (
              <div className="w-full font-[family-name:var(--font-ui)]">
                <div ref={docInfoMenuRef} className="relative mt-2 inline-flex max-w-full flex-col items-start">
                  <button
                    type="button"
                    onClick={() => setDocInfoMenuOpen((v) => !v)}
                    title={t('docInfo.configureTitle')}
                    className="inline-flex max-w-full flex-wrap items-center gap-x-4 gap-y-1 rounded-md px-1.5 py-0.5 -ml-1.5 text-[12px] text-[var(--fg-muted)] transition-colors hover:bg-[var(--bg-hover)] hover:text-[var(--fg-secondary)] cursor-pointer"
                  >
                    {docInfoShowCreated && (
                      <span className="inline-flex items-center gap-1 whitespace-nowrap">
                        <Clock className="h-3 w-3 shrink-0" />
                        {t('docInfo.createdAt', { time: formatMdTimestamp(createdAtMs || updatedAtMs) })}
                      </span>
                    )}
                    {docInfoShowUpdated && (
                      <span className="whitespace-nowrap">
                        {t('docInfo.updatedAt', { time: formatMdTimestamp(updatedAtMs) })}
                      </span>
                    )}
                    {!docInfoShowCreated && !docInfoShowUpdated && (
                      <span className="inline-flex min-w-0 items-center gap-1">
                        <Clock className="h-3 w-3 shrink-0" />
                        <span className="truncate">{t('docInfo.emptyHint')}</span>
                      </span>
                    )}
                  </button>
                  {docInfoMenuOpen && (
                    <div className="absolute left-0 top-full z-40 mt-1.5 min-w-[12rem] max-w-[16rem] rounded-xl border border-[var(--border-default)] bg-[var(--bg-elevated)] p-1.5 font-[family-name:var(--font-ui)] text-[12.5px] text-[var(--fg-primary)] shadow-[var(--shadow-xl)]">
                      <div className="truncate px-2 py-1 text-[11px] font-medium text-[var(--fg-muted)]">
                        {t('docInfo.menuTitle')}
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
                        className="flex w-full items-center justify-between gap-2 rounded-md px-2 py-1.5 text-left transition-colors hover:bg-[var(--bg-hover)] cursor-pointer"
                      >
                        <span className="min-w-0 flex-1 truncate">{t('docInfo.showCreated')}</span>
                        {docInfoShowCreated && <Check className="h-3.5 w-3.5 shrink-0 text-[var(--accent)]" />}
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
                        className="flex w-full items-center justify-between gap-2 rounded-md px-2 py-1.5 text-left transition-colors hover:bg-[var(--bg-hover)] cursor-pointer"
                      >
                        <span className="min-w-0 flex-1 truncate">{t('docInfo.showUpdated')}</span>
                        {docInfoShowUpdated && <Check className="h-3.5 w-3.5 shrink-0 text-[var(--accent)]" />}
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
                        className="flex w-full items-center gap-1.5 rounded-md px-2 py-1.5 text-left text-[var(--danger)] transition-colors hover:bg-[var(--danger-soft)] cursor-pointer"
                      >
                        <X className="h-3.5 w-3.5 shrink-0" />
                        <span className="min-w-0 flex-1 truncate">{t('docInfo.hideDocInfo')}</span>
                      </button>
                    </div>
                  )}
                </div>
              </div>
            )}
            {activeMode === 'live' &&
              showDocProperties &&
              (frontmatterState.properties.length > 0 || frontmatterState.advancedKeys.length > 0) && (
                <DocumentPropertiesPanel
                  properties={frontmatterState.properties}
                  editable={!locked}
                  onChange={handleFrontmatterPropertiesChange}
                  allowYamlSource={true}
                  yamlSourceText={frontmatterState.yamlBody}
                  onApplyYamlSource={handleApplyFrontmatterYamlSource}
                  advancedYamlFieldCount={frontmatterState.advancedKeys.length}
                />
              )}
          </div>
          )}
          {/* 预览模式（默认）：复用统一富文档编辑内核 + MARKDOWN_CAPABILITIES */}
          <div className={activeMode === 'live' ? 'flex flex-1 min-w-0 flex-col' : 'hidden'}>
            <UnifiedMarkdownPreviewEditor
              ref={(handle) => {
                unifiedPreviewRef.current = handle;
                wysiwygRef.current = handle;
              }}
              relativePath={relativePath}
              documentTitle={documentTitle}
              colorScheme={colorScheme}
              linkSuggestions={linkSuggestions}
              contentRevision={contentRevision}
              locked={locked}
              embedded={embedded}
              isActive={activeMode === 'live'}
              pageWidthOverride={pageWidthOverride}
              findReplaceRequest={activeMode === 'live' ? findReplaceRequest : null}
              findBarContainerRef={editorAreaRef}
              formatActionRequest={activeMode === 'live' ? formatActionRequest : null}
              onFormatActionResult={activeMode === 'live' ? onFormatActionResult : undefined}
              session={session}
              onChange={(nextMd) => {
                const entry = markdownEditorStateCache.get(callbacksRef.current.relativePath);
                if (entry) entry.lastSyncedText = nextMd;
                callbacksRef.current.onChange(nextMd);
                emitHistoryState();
              }}
              onOpenLink={(target) => callbacksRef.current.onOpenLink(target)}
              onUploadAsset={onUploadAsset}
              resolveAssetUrl={resolveAssetUrl}
              onOpenAsset={(subPath) => callbacksRef.current.onOpenAsset?.(subPath)}
              onOpenAssetPicker={onOpenAssetPicker}
              onSwitchToSource={() => toggleEditorModeRef.current()}
              onSessionUndo={() => handleSessionUndoRef.current()}
              onSessionRedo={() => handleSessionRedoRef.current()}
            />
          </div>

          {/* 源码模式：纯净 CodeMirror 6 源码编辑器（带行号与语法高亮） */}
          <div
            ref={editorHostRef}
            className={`${
              activeMode === 'source' ? '' : 'hidden '
            }sedge-cm-host is-source-mode relative flex-1 min-w-0${embedded ? ' is-embedded' : ''}${
              !embedded && focusParagraphMode ? ' is-focus-paragraph-mode' : ''
            }${!embedded && typewriterMode ? ' is-typewriter-mode' : ''}${
              !embedded && smoothCaret && !locked ? ' is-smooth-caret' : ''
            }`}
          >
            {!embedded && smoothCaret && !locked && (
              <span ref={smoothCaretRef} aria-hidden="true" className="sedge-smooth-caret" />
            )}
          </div>
          {!embedded && !locked && (
            <div
              onMouseDown={(e) => {
                if (e.button !== 0) return;
                e.preventDefault();
                handleBottomBlankClick();
              }}
              className="min-h-[35vh] shrink-0 cursor-text"
              aria-hidden="true"
            />
          )}
        </div>

        {/* 源码模式选区浮动格式化工具栏（预览模式由统一富文档编辑内核内置渲染） */}
        <MarkdownBubbleToolbar
          state={!locked && activeMode === 'source' ? bubbleState : null}
          onToggleBold={() => {
            const view = viewRef.current;
            if (view) toggleWrapSelection(view, '**', '**', t('snippets.boldText'));
          }}
          onToggleItalic={() => {
            const view = viewRef.current;
            if (view) toggleWrapSelection(view, '*', '*', t('snippets.italicText'));
          }}
          onToggleStrike={() => {
            const view = viewRef.current;
            if (view) toggleWrapSelection(view, '~~', '~~', t('snippets.strikeText'));
          }}
          onToggleCode={() => {
            const view = viewRef.current;
            if (view) toggleWrapSelection(view, '`', '`', t('snippets.inlineCode'));
          }}
          onToggleMath={() => {
            const view = viewRef.current;
            if (view) toggleWrapSelection(view, '$', '$', 'E = mc^2');
          }}
          onOpenLinkDialog={() => {
            const view = viewRef.current;
            if (!view) return;
            const { from, to } = view.state.selection.main;
            openLinkDialogForRange(view, from, to);
          }}
        />

        {/* 超链接插入/编辑浮层（"/" 超链接 / 选区链接按钮 / Ctrl+K 共用） */}
        {linkDialog && (
          <div
            ref={linkDialogRef}
            onMouseDown={(e) => e.stopPropagation()}
            style={{
              top: `${linkDialog.top}px`,
              left: `${linkDialog.left}px`,
              ...(linkDialog.placement === 'top' ? { transform: 'translateY(-100%)' } : {}),
            }}
            className="absolute z-40 select-none"
          >
            <LinkEditPanel
              initialText={linkDialog.initialText}
              autoFocusField={linkDialog.initialText ? 'url' : 'text'}
              onConfirm={({ text, url }) => {
                if (linkDialog.onCustomConfirm) {
                  linkDialog.onCustomConfirm(url, text);
                  setLinkDialog(null);
                  return;
                }
                const view = viewRef.current;
                if (view && !lockedRef.current) {
                  const docLen = view.state.doc.length;
                  const safeFrom = Math.max(0, Math.min(linkDialog.from, docLen));
                  const safeTo = Math.max(safeFrom, Math.min(linkDialog.to, docLen));
                  const snippet = `[${text}](${url})`;
                  view.dispatch({
                    changes: { from: safeFrom, to: safeTo, insert: snippet },
                    selection: { anchor: safeFrom + snippet.length },
                  });
                  view.focus();
                }
                setLinkDialog(null);
              }}
              onCancel={() => {
                setLinkDialog(null);
                if (activeModeRef.current === 'live') {
                  wysiwygRef.current?.focus();
                } else {
                  viewRef.current?.focus();
                }
              }}
            />
          </div>
        )}

        {/* 图片全屏灯箱预览（复用 @sedge/editor-shared 的 AttachmentFullscreenModal） */}
        <AttachmentFullscreenModal
          open={Boolean(lightboxImage)}
          kind="image"
          srcUrl={lightboxImage?.src ?? null}
          fileName={lightboxImage?.title || t('media.imagePreviewTitle')}
          onClose={() => setLightboxImage(null)}
        />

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
              style={{
                top: `${slashPopup.top}px`,
                left: `${slashPopup.left}px`,
                ...(slashPopup.placement === 'top' ? { transform: 'translateY(-100%)' } : {}),
              }}
              onMouseDown={(e) => e.preventDefault()}
              className="absolute z-30 w-[280px] max-w-[calc(100%-24px)] overflow-hidden rounded-xl border border-[var(--border-default)] bg-[var(--bg-elevated)] p-1.5 font-[family-name:var(--font-ui)] text-xs text-[var(--fg-primary)] shadow-[var(--shadow-xl)]"
            >
              <div
                style={{ maxHeight: `${slashPopup.maxHeight}px` }}
                className="sedge-scroll overflow-y-auto"
              >
                {filtered.length === 0 ? (
                  <div className="px-2 py-3 text-center text-[var(--fg-muted)]">{t('slash.noMatches')}</div>
                ) : (
                  <>
                    {basicItems.length > 0 && (
                      <div>
                        <div className="truncate px-1.5 pb-1 pt-0.5 text-[11px] font-medium text-[var(--fg-muted)]">
                          {t('slash.groupBasic')}
                        </div>
                        <div className="grid grid-cols-6 gap-1">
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
                                className={`flex h-9 w-full items-center justify-center rounded-lg transition-colors cursor-pointer ${
                                  flatIdx === activeIdx
                                    ? 'bg-[var(--accent-soft)] text-[var(--accent)]'
                                    : 'text-[var(--fg-secondary)] hover:bg-[var(--bg-hover)] hover:text-[var(--fg-primary)]'
                                }`}
                              >
                                <Icon className="h-[19px] w-[19px]" strokeWidth={2.2} />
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
                        <div className="truncate px-1.5 pb-1 pt-0.5 text-[11px] font-medium text-[var(--fg-muted)]">
                          {t('slash.groupCommon')}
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
                                className={`flex w-full min-w-0 items-center gap-2 rounded-md px-2 py-1.5 text-left transition-colors cursor-pointer ${
                                  flatIdx === activeIdx
                                    ? 'bg-[var(--accent-soft)] text-[var(--fg-primary)]'
                                    : 'text-[var(--fg-primary)] hover:bg-[var(--bg-hover)]'
                                }`}
                              >
                                <Icon className="h-4 w-4 shrink-0 text-[var(--fg-secondary)]" />
                                <span className="min-w-0 flex-1 truncate text-[13px]">{cmd.title}</span>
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

        {/* 软件自定义右键快捷菜单（含视口底部/右侧防溢出修正） */}
        {ctxMenu && (
          <div
            style={{
              top: `${typeof window !== 'undefined' ? Math.max(8, Math.min(ctxMenu.y, window.innerHeight - 260)) : ctxMenu.y}px`,
              left: `${typeof window !== 'undefined' ? Math.max(8, Math.min(ctxMenu.x, window.innerWidth - 220)) : ctxMenu.x}px`,
            }}
            onMouseDown={(e) => e.stopPropagation()}
            onContextMenu={(e) => e.preventDefault()}
            className="fixed z-[var(--z-context-menu)] min-w-[12rem] max-w-[15rem] rounded-[var(--radius-lg)] border border-[var(--border-default)] bg-[var(--bg-elevated)] p-1 font-[family-name:var(--font-ui)] text-[length:var(--text-sm)] leading-normal text-[var(--fg-primary)] shadow-[var(--shadow-lg)] select-none"
          >
            {ctxMenu.hasSelection && (
              <>
                <button
                  type="button"
                  onClick={handleCopy}
                  className="flex w-full min-w-0 items-center gap-2 rounded-md px-2.5 py-1.5 text-left hover:bg-[var(--bg-hover)] cursor-pointer"
                >
                  <Copy className="h-3.5 w-3.5 shrink-0 text-[var(--sidebar-icon)]" />
                  <span className="min-w-0 flex-1 truncate">{t('contextMenu.copy')}</span>
                  <span className="shrink-0 whitespace-nowrap text-[0.8125em] text-[var(--fg-muted)]">Ctrl+C</span>
                </button>
                {!locked && (
                  <button
                    type="button"
                    onClick={handleCut}
                    className="flex w-full min-w-0 items-center gap-2 rounded-md px-2.5 py-1.5 text-left hover:bg-[var(--bg-hover)] cursor-pointer"
                  >
                    <Scissors className="h-3.5 w-3.5 shrink-0 text-[var(--sidebar-icon)]" />
                    <span className="min-w-0 flex-1 truncate">{t('contextMenu.cut')}</span>
                    <span className="shrink-0 whitespace-nowrap text-[0.8125em] text-[var(--fg-muted)]">Ctrl+X</span>
                  </button>
                )}
              </>
            )}

            {!locked && ctxMenu.canPaste && (
              <button
                type="button"
                onClick={() => void handlePaste()}
                className="flex w-full min-w-0 items-center gap-2 rounded-md px-2.5 py-1.5 text-left hover:bg-[var(--bg-hover)] cursor-pointer"
              >
                <ClipboardPaste className="h-3.5 w-3.5 shrink-0 text-[var(--sidebar-icon)]" />
                <span className="min-w-0 flex-1 truncate">{t('contextMenu.paste')}</span>
                <span className="shrink-0 whitespace-nowrap text-[0.8125em] text-[var(--fg-muted)]">Ctrl+V</span>
              </button>
            )}

            <button
              type="button"
              onClick={handleSelectAll}
              className="flex w-full min-w-0 items-center gap-2 rounded-md px-2.5 py-1.5 text-left hover:bg-[var(--bg-hover)] cursor-pointer"
            >
              <TextSelect className="h-3.5 w-3.5 shrink-0 text-[var(--sidebar-icon)]" />
              <span className="min-w-0 flex-1 truncate">{t('contextMenu.selectAll')}</span>
              <span className="shrink-0 whitespace-nowrap text-[0.8125em] text-[var(--fg-muted)]">Ctrl+A</span>
            </button>

            {!locked && (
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
                className="flex w-full min-w-0 items-center gap-2 rounded-md px-2.5 py-1.5 text-left hover:bg-[var(--bg-hover)] cursor-pointer"
              >
                <PlusSquare className="h-3.5 w-3.5 shrink-0 text-[var(--sidebar-icon)]" />
                <span className="min-w-0 flex-1 truncate">{t('contextMenu.insert')}</span>
                <ChevronRight className="h-3.5 w-3.5 shrink-0 text-[var(--fg-muted)]" />
              </button>
              {activeSubmenu === 'insert' && (
                <div
                  className={`absolute top-0 z-50 min-w-[11rem] max-w-[14rem] rounded-lg border border-[var(--border-default)] bg-[var(--bg-elevated)] p-1 shadow-[var(--shadow-xl)] ${submenuLeftClass}`}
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
                      className="flex w-full min-w-0 items-center gap-2 rounded-md px-2.5 py-1.5 text-left hover:bg-[var(--bg-hover)] cursor-pointer"
                    >
                      <ImagePlus className="h-3.5 w-3.5 shrink-0 text-[var(--sidebar-icon)]" />
                      <span className="min-w-0 flex-1 truncate">{t('slash.image')}</span>
                    </button>
                  )}
                  <button
                    type="button"
                    onClick={() => {
                      closeCtxMenu();
                      videoInputRef.current?.click();
                    }}
                    className="flex w-full min-w-0 items-center gap-2 rounded-md px-2.5 py-1.5 text-left hover:bg-[var(--bg-hover)] cursor-pointer"
                  >
                    <FileVideo className="h-3.5 w-3.5 shrink-0 text-[var(--sidebar-icon)]" />
                    <span className="min-w-0 flex-1 truncate">{t('slash.video')}</span>
                  </button>
                  <button
                    type="button"
                    onClick={() => {
                      closeCtxMenu();
                      fileInputRef.current?.click();
                    }}
                    className="flex w-full min-w-0 items-center gap-2 rounded-md px-2.5 py-1.5 text-left hover:bg-[var(--bg-hover)] cursor-pointer"
                  >
                    <Paperclip className="h-3.5 w-3.5 shrink-0 text-[var(--sidebar-icon)]" />
                    <span className="min-w-0 flex-1 truncate">{t('slash.file')}</span>
                  </button>
                  <button
                    type="button"
                    onClick={() => insertSnippet('[[', 2)}
                    className="flex w-full min-w-0 items-center gap-2 rounded-md px-2.5 py-1.5 text-left hover:bg-[var(--bg-hover)] cursor-pointer"
                  >
                    <Link2 className="h-3.5 w-3.5 shrink-0 text-[var(--sidebar-icon)]" />
                    <span className="min-w-0 flex-1 truncate">{t('slash.wikilink')}</span>
                  </button>
                  <button
                    type="button"
                    onClick={() => insertSnippet(`\n${t('snippets.tableTemplate')}`)}
                    className="flex w-full min-w-0 items-center gap-2 rounded-md px-2.5 py-1.5 text-left hover:bg-[var(--bg-hover)] cursor-pointer"
                  >
                    <TableIcon className="h-3.5 w-3.5 shrink-0 text-[var(--sidebar-icon)]" />
                    <span className="min-w-0 flex-1 truncate">{t('slash.table')}</span>
                  </button>
                  <button
                    type="button"
                    onClick={() => insertSnippet('\n```\n\n```\n', 5)}
                    className="flex w-full min-w-0 items-center gap-2 rounded-md px-2.5 py-1.5 text-left hover:bg-[var(--bg-hover)] cursor-pointer"
                  >
                    <Code2 className="h-3.5 w-3.5 shrink-0 text-[var(--sidebar-icon)]" />
                    <span className="min-w-0 flex-1 truncate">{t('slash.codeBlock')}</span>
                  </button>
                  <button
                    type="button"
                    onClick={() => insertSnippet('\n---\n')}
                    className="flex w-full min-w-0 items-center gap-2 rounded-md px-2.5 py-1.5 text-left hover:bg-[var(--bg-hover)] cursor-pointer"
                  >
                    <Minus className="h-3.5 w-3.5 shrink-0 text-[var(--sidebar-icon)]" />
                    <span className="min-w-0 flex-1 truncate">{t('slash.divider')}</span>
                  </button>
                  <button
                    type="button"
                    onClick={() => insertSnippet('$E = mc^2$', 9)}
                    className="flex w-full min-w-0 items-center gap-2 rounded-md px-2.5 py-1.5 text-left hover:bg-[var(--bg-hover)] cursor-pointer"
                  >
                    <Sigma className="h-3.5 w-3.5 shrink-0 text-[var(--sidebar-icon)]" />
                    <span className="min-w-0 flex-1 truncate">{t('slash.math')}</span>
                  </button>
                  <button
                    type="button"
                    onClick={() =>
                      insertSnippet(
                        `\n> [!NOTE] ${t('snippets.calloutTitle')}\n> ${t('snippets.calloutBody')}\n`
                      )
                    }
                    className="flex w-full min-w-0 items-center gap-2 rounded-md px-2.5 py-1.5 text-left hover:bg-[var(--bg-hover)] cursor-pointer"
                  >
                    <Info className="h-3.5 w-3.5 shrink-0 text-[var(--sidebar-icon)]" />
                    <span className="min-w-0 flex-1 truncate">{t('contextMenu.callout')}</span>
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
                className="flex w-full min-w-0 items-center gap-2 rounded-md px-2.5 py-1.5 text-left hover:bg-[var(--bg-hover)] cursor-pointer"
              >
                <Repeat2 className="h-3.5 w-3.5 shrink-0 text-[var(--sidebar-icon)]" />
                <span className="min-w-0 flex-1 truncate">{t('contextMenu.convertTo')}</span>
                <ChevronRight className="h-3.5 w-3.5 shrink-0 text-[var(--fg-muted)]" />
              </button>
              {activeSubmenu === 'convert' && (
                <div
                  className={`absolute top-0 z-50 min-w-[11rem] max-w-[14rem] rounded-lg border border-[var(--border-default)] bg-[var(--bg-elevated)] p-1 shadow-[var(--shadow-xl)] ${submenuLeftClass}`}
                >
                  <button
                    type="button"
                    onClick={() => convertCurrentBlock('paragraph')}
                    className="flex w-full min-w-0 items-center gap-2 rounded-md px-2.5 py-1.5 text-left hover:bg-[var(--bg-hover)] cursor-pointer"
                  >
                    <Pilcrow className="h-3.5 w-3.5 shrink-0 text-[var(--sidebar-icon)]" />
                    <span className="min-w-0 flex-1 truncate">{t('contextMenu.paragraph')}</span>
                  </button>
                  <button
                    type="button"
                    onClick={() => convertCurrentBlock('h1')}
                    className="flex w-full min-w-0 items-center gap-2 rounded-md px-2.5 py-1.5 text-left hover:bg-[var(--bg-hover)] cursor-pointer"
                  >
                    <Heading1 className="h-3.5 w-3.5 shrink-0 text-[var(--sidebar-icon)]" />
                    <span className="min-w-0 flex-1 truncate">{t('slash.h1')}</span>
                  </button>
                  <button
                    type="button"
                    onClick={() => convertCurrentBlock('h2')}
                    className="flex w-full min-w-0 items-center gap-2 rounded-md px-2.5 py-1.5 text-left hover:bg-[var(--bg-hover)] cursor-pointer"
                  >
                    <Heading2 className="h-3.5 w-3.5 shrink-0 text-[var(--sidebar-icon)]" />
                    <span className="min-w-0 flex-1 truncate">{t('slash.h2')}</span>
                  </button>
                  <button
                    type="button"
                    onClick={() => convertCurrentBlock('h3')}
                    className="flex w-full min-w-0 items-center gap-2 rounded-md px-2.5 py-1.5 text-left hover:bg-[var(--bg-hover)] cursor-pointer"
                  >
                    <Heading3 className="h-3.5 w-3.5 shrink-0 text-[var(--sidebar-icon)]" />
                    <span className="min-w-0 flex-1 truncate">{t('slash.h3')}</span>
                  </button>
                  <div className="my-1 h-px bg-[var(--border-subtle)]" />
                  <button
                    type="button"
                    onClick={() => convertCurrentBlock('bullet')}
                    className="flex w-full min-w-0 items-center gap-2 rounded-md px-2.5 py-1.5 text-left hover:bg-[var(--bg-hover)] cursor-pointer"
                  >
                    <List className="h-3.5 w-3.5 shrink-0 text-[var(--sidebar-icon)]" />
                    <span className="min-w-0 flex-1 truncate">{t('slash.bulletList')}</span>
                  </button>
                  <button
                    type="button"
                    onClick={() => convertCurrentBlock('ordered')}
                    className="flex w-full min-w-0 items-center gap-2 rounded-md px-2.5 py-1.5 text-left hover:bg-[var(--bg-hover)] cursor-pointer"
                  >
                    <ListOrdered className="h-3.5 w-3.5 shrink-0 text-[var(--sidebar-icon)]" />
                    <span className="min-w-0 flex-1 truncate">{t('slash.orderedList')}</span>
                  </button>
                  <button
                    type="button"
                    onClick={() => convertCurrentBlock('task')}
                    className="flex w-full min-w-0 items-center gap-2 rounded-md px-2.5 py-1.5 text-left hover:bg-[var(--bg-hover)] cursor-pointer"
                  >
                    <CheckSquare className="h-3.5 w-3.5 shrink-0 text-[var(--sidebar-icon)]" />
                    <span className="min-w-0 flex-1 truncate">{t('slash.taskList')}</span>
                  </button>
                  <button
                    type="button"
                    onClick={() => convertCurrentBlock('quote')}
                    className="flex w-full min-w-0 items-center gap-2 rounded-md px-2.5 py-1.5 text-left hover:bg-[var(--bg-hover)] cursor-pointer"
                  >
                    <Quote className="h-3.5 w-3.5 shrink-0 text-[var(--sidebar-icon)]" />
                    <span className="min-w-0 flex-1 truncate">{t('slash.blockquote')}</span>
                  </button>
                  <button
                    type="button"
                    onClick={() => convertCurrentBlock('code')}
                    className="flex w-full min-w-0 items-center gap-2 rounded-md px-2.5 py-1.5 text-left hover:bg-[var(--bg-hover)] cursor-pointer"
                  >
                    <Code2 className="h-3.5 w-3.5 shrink-0 text-[var(--sidebar-icon)]" />
                    <span className="min-w-0 flex-1 truncate">{t('slash.codeBlock')}</span>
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
                className="flex w-full min-w-0 items-center gap-2 rounded-md px-2.5 py-1.5 text-left hover:bg-[var(--bg-hover)] cursor-pointer"
              >
                <AlignLeft className="h-3.5 w-3.5 shrink-0 text-[var(--sidebar-icon)]" />
                <span className="min-w-0 flex-1 truncate">{t('contextMenu.align')}</span>
                <ChevronRight className="h-3.5 w-3.5 shrink-0 text-[var(--fg-muted)]" />
              </button>
              {activeSubmenu === 'align' && (
                <div
                  className={`absolute top-0 z-50 min-w-[9.5rem] max-w-[13rem] rounded-lg border border-[var(--border-default)] bg-[var(--bg-elevated)] p-1 shadow-[var(--shadow-xl)] ${submenuLeftClass}`}
                >
                  <button
                    type="button"
                    onClick={() => alignCurrentBlock('left')}
                    className="flex w-full min-w-0 items-center gap-2 rounded-md px-2.5 py-1.5 text-left hover:bg-[var(--bg-hover)] cursor-pointer"
                  >
                    <AlignLeft className="h-3.5 w-3.5 shrink-0 text-[var(--sidebar-icon)]" />
                    <span className="min-w-0 flex-1 truncate">{t('contextMenu.alignLeft')}</span>
                  </button>
                  <button
                    type="button"
                    onClick={() => alignCurrentBlock('center')}
                    className="flex w-full min-w-0 items-center gap-2 rounded-md px-2.5 py-1.5 text-left hover:bg-[var(--bg-hover)] cursor-pointer"
                  >
                    <AlignCenter className="h-3.5 w-3.5 shrink-0 text-[var(--sidebar-icon)]" />
                    <span className="min-w-0 flex-1 truncate">{t('contextMenu.alignCenter')}</span>
                  </button>
                  <button
                    type="button"
                    onClick={() => alignCurrentBlock('right')}
                    className="flex w-full min-w-0 items-center gap-2 rounded-md px-2.5 py-1.5 text-left hover:bg-[var(--bg-hover)] cursor-pointer"
                  >
                    <AlignRight className="h-3.5 w-3.5 shrink-0 text-[var(--sidebar-icon)]" />
                    <span className="min-w-0 flex-1 truncate">{t('contextMenu.alignRight')}</span>
                  </button>
                  <button
                    type="button"
                    onClick={() => alignCurrentBlock('justify')}
                    className="flex w-full min-w-0 items-center gap-2 rounded-md px-2.5 py-1.5 text-left hover:bg-[var(--bg-hover)] cursor-pointer"
                  >
                    <AlignJustify className="h-3.5 w-3.5 shrink-0 text-[var(--sidebar-icon)]" />
                    <span className="min-w-0 flex-1 truncate">{t('contextMenu.alignJustify')}</span>
                  </button>
                </div>
              )}
            </div>

            <div className="my-1 h-px bg-[var(--border-subtle)]" />

            <button
              type="button"
              disabled={!ctxMenu.canMoveUp}
              onClick={() => moveCurrentLine(-1)}
              className="flex w-full min-w-0 items-center gap-2 rounded-md px-2.5 py-1.5 text-left hover:bg-[var(--bg-hover)] disabled:opacity-40 cursor-pointer"
            >
              <ArrowUp className="h-3.5 w-3.5 shrink-0 text-[var(--sidebar-icon)]" />
              <span className="min-w-0 flex-1 truncate">{t('contextMenu.moveBlockUp')}</span>
            </button>
            <button
              type="button"
              disabled={!ctxMenu.canMoveDown}
              onClick={() => moveCurrentLine(1)}
              className="flex w-full min-w-0 items-center gap-2 rounded-md px-2.5 py-1.5 text-left hover:bg-[var(--bg-hover)] disabled:opacity-40 cursor-pointer"
            >
              <ArrowDown className="h-3.5 w-3.5 shrink-0 text-[var(--sidebar-icon)]" />
              <span className="min-w-0 flex-1 truncate">{t('contextMenu.moveBlockDown')}</span>
            </button>
              </>
            )}
          </div>
        )}
      </div>
    </div>
  );
}
