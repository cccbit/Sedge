import React, { forwardRef, useCallback, useImperativeHandle, useMemo, useRef } from 'react';
import type { Editor, JSONContent } from '@tiptap/core';
import { TextSelection } from '@tiptap/pm/state';
import type { LinkSuggestionItem } from '@sedge/shared-types';
import { t } from '@sedge/i18n';
import {
  MARKDOWN_CAPABILITIES,
  RichDocumentEditor,
  mapMarkdownOffsetToBlockAnchor,
  type CursorBlockAnchor,
} from '@sedge/module-document';
import type { MarkdownDocumentSession } from '../session/MarkdownDocumentSession';

export interface MarkdownWysiwygHandle {
  /** 立即刷出最新 Markdown（若用户未在预览态做过任何修改，原样返回初始 Markdown 实现零改动） */
  flush: () => string;
  /** 从源码模式或外部磁盘同步最新 Markdown 到预览内核 */
  applyMarkdown: (
    nextMarkdown: string,
    options?: { pushHistory?: boolean; focusBlockIndex?: number }
  ) => void;
  /** 获取当前光标所在的顶层块索引（0-based） */
  getCurrentBlockIndex: () => number;
  /** 聚焦到指定位置或块 */
  focus: (pos?: 'start' | 'end') => void;
  focusBlockIndex: (blockIndex: number) => void;
  hasFocus: () => boolean;
  /** 插入图片 / 视频 / 超链接 */
  insertImage: (src: string, alt: string) => void;
  insertVideo: (src: string, title?: string) => void;
  insertLink: (href: string, label: string) => void;
  /** 根据大纲行号滚动到对应块 */
  scrollToLine: (markdown: string, lineNumber: number) => void;
}

export interface UnifiedMarkdownPreviewHandle extends MarkdownWysiwygHandle {
  /** 获取当前 ProseMirror JSON 文档 */
  getDocJson: () => JSONContent | null;
  /** 获取当前光标在顶层块中的精确锚点（块索引 + 块内可见文本偏移） */
  getCursorAnchor: () => CursorBlockAnchor;
  /** 直接应用会话计算好的 ProseMirror JSON 文档（跳过二次解析） */
  applyDocJson: (
    nextDoc: JSONContent,
    options?: { focusAnchor?: CursorBlockAnchor; scrollIntoView?: boolean }
  ) => void;
  /** 聚焦到指定块与块内文本偏移 */
  focusBlockAnchor: (anchor: CursorBlockAnchor, scrollIntoView?: boolean) => void;
  /** 取消挂起的 180ms 防抖序列化，防止切到源码模式后滞后回调覆盖新内容 */
  cancelPendingSerialize: () => void;
}

export interface UnifiedMarkdownPreviewEditorProps {
  readonly relativePath: string;
  readonly documentTitle?: string;
  readonly colorScheme: 'light' | 'dark';
  readonly linkSuggestions: LinkSuggestionItem[];
  readonly contentRevision?: number;
  readonly locked: boolean;
  readonly embedded?: boolean;
  readonly isActive?: boolean;
  readonly pageWidthOverride?: 'standard' | 'wide' | 'full';
  readonly findReplaceRequest?: { mode: 'find' | 'replace'; token: number } | null;
  readonly findBarContainerRef?: React.RefObject<HTMLElement | null>;
  readonly formatActionRequest?: {
    type: 'first-line-indent' | 'capitalize-first-letter';
    token: number;
  } | null;
  readonly onFormatActionResult?: (result: {
    type: 'first-line-indent' | 'capitalize-first-letter';
    count: number;
  }) => void;
  readonly session: MarkdownDocumentSession;
  readonly onChange: (nextMarkdown: string) => void;
  readonly onOpenLink: (target: string) => void;
  readonly onUploadAsset: (file: {
    fileName: string;
    mimeType: string;
    bytesBase64: string;
  }) => Promise<string>;
  readonly resolveAssetUrl: (assetSubPath: string) => Promise<string | null>;
  readonly onOpenAsset?: (assetSubPath: string) => void;
  readonly onOpenAssetPicker?: (onSelectAsset: (assetSubPath: string, fileName: string) => void) => void;
  readonly onSwitchToSource?: () => void;
  readonly onSessionUndo?: () => boolean;
  readonly onSessionRedo?: () => boolean;
}

function getEditorCursorAnchor(editor: Editor | null): CursorBlockAnchor {
  if (!editor || editor.isDestroyed) return { blockIndex: 0, textOffset: 0 };
  const { doc, selection } = editor.state;
  const $from = selection.$from;
  if ($from.depth < 1) {
    return { blockIndex: 0, textOffset: 0 };
  }
  const blockIndex = $from.index(0);
  let blockStart = 0;
  try {
    blockStart = $from.start(1);
  } catch {
    blockStart = 0;
  }
  const textOffset = doc.textBetween(blockStart, selection.from, '\n', ' ').length;
  return { blockIndex, textOffset };
}

function resolvePosForBlockAnchor(editor: Editor, anchor: CursorBlockAnchor): number {
  const { doc } = editor.state;
  if (doc.childCount === 0) return 1;
  const safeIdx = Math.max(0, Math.min(anchor.blockIndex, doc.childCount - 1));
  let blockPos = 0;
  for (let i = 0; i < safeIdx; i += 1) {
    blockPos += doc.child(i).nodeSize;
  }
  const targetNode = doc.child(safeIdx);
  const contentStart = blockPos + 1;
  const contentEnd = Math.max(contentStart, blockPos + targetNode.nodeSize - 1);

  if (anchor.textOffset <= 0 || targetNode.isAtom) {
    return Math.min(contentStart, doc.content.size);
  }

  let acc = 0;
  let resolved = contentEnd;
  targetNode.descendants((node, pos) => {
    if (acc >= anchor.textOffset) return false;
    if (node.isText && node.text) {
      const remaining = anchor.textOffset - acc;
      if (node.text.length >= remaining) {
        resolved = contentStart + pos + remaining;
        acc = anchor.textOffset;
        return false;
      }
      acc += node.text.length;
    } else if (node.isAtom) {
      acc += 1;
      if (acc >= anchor.textOffset) {
        resolved = contentStart + pos + node.nodeSize;
        return false;
      }
    }
    return true;
  });

  return Math.max(contentStart, Math.min(resolved, doc.content.size));
}

function focusAndScrollBlockAnchor(
  editor: Editor | null,
  anchor: CursorBlockAnchor,
  scrollIntoView = true
): void {
  if (!editor || editor.isDestroyed) return;
  const targetPos = resolvePosForBlockAnchor(editor, anchor);
  try {
    const tr = editor.state.tr.setSelection(TextSelection.near(editor.state.doc.resolve(targetPos)));
    if (scrollIntoView) {
      tr.scrollIntoView();
    }
    editor.view.dispatch(tr);
    editor.view.focus();
  } catch {
    editor.commands.focus('start');
  }
}

function lineNumberToOffset(markdown: string, lineNumber: number): number {
  const lines = markdown.replace(/\r\n/g, '\n').split('\n');
  const clampedLine = Math.max(1, Math.min(lineNumber, lines.length));
  let offset = 0;
  for (let i = 0; i < clampedLine - 1; i += 1) {
    offset += (lines[i]?.length ?? 0) + 1;
  }
  return offset;
}

export const UnifiedMarkdownPreviewEditor = forwardRef<
  UnifiedMarkdownPreviewHandle,
  UnifiedMarkdownPreviewEditorProps
>(function UnifiedMarkdownPreviewEditor(
  {
    relativePath,
    documentTitle,
    colorScheme,
    linkSuggestions,
    contentRevision = 0,
    locked,
    embedded = false,
    isActive = true,
    pageWidthOverride,
    findReplaceRequest,
    findBarContainerRef,
    formatActionRequest,
    onFormatActionResult,
    session,
    onChange,
    onOpenLink,
    onUploadAsset,
    resolveAssetUrl,
    onOpenAsset,
    onOpenAssetPicker,
    onSwitchToSource,
    onSessionUndo,
    onSessionRedo,
  },
  ref
) {
  const editorRef = useRef<Editor | null>(null);
  const pendingSerializeControlRef = useRef<{ flush: () => void; cancel: () => void } | null>(
    null
  );
  const isActiveRef = useRef(isActive);
  isActiveRef.current = isActive;
  const sessionRef = useRef(session);
  sessionRef.current = session;
  const onChangeRef = useRef(onChange);
  onChangeRef.current = onChange;

  const initialDocJson = useMemo(() => session.getDoc(), [session, relativePath, contentRevision]);

  const applyDocToEditor = useCallback(
    (
      nextDoc: JSONContent,
      options?: { focusAnchor?: CursorBlockAnchor; scrollIntoView?: boolean }
    ) => {
      const editor = editorRef.current;
      if (!editor || editor.isDestroyed) return;
      try {
        const nextNode = editor.schema.nodeFromJSON(nextDoc);
        const tr = editor.state.tr
          .replaceWith(0, editor.state.doc.content.size, nextNode.content)
          .setMeta('addToHistory', false)
          .setMeta('preventUpdate', true)
          .setMeta('sedgeInternal', true);
        editor.view.dispatch(tr);
      } catch {
        editor.commands.setContent(nextDoc, false);
      }
      if (options?.focusAnchor) {
        const anchor = options.focusAnchor;
        const shouldScroll = options.scrollIntoView ?? true;
        requestAnimationFrame(() => {
          focusAndScrollBlockAnchor(editorRef.current, anchor, shouldScroll);
        });
      }
    },
    []
  );

  const handleDocJsonChange = useCallback((nextDoc: JSONContent) => {
    if (!isActiveRef.current) return;
    const anchor = getEditorCursorAnchor(editorRef.current);
    const result = sessionRef.current.commitFromPreview(nextDoc, { cursorAnchor: anchor });
    onChangeRef.current(result.markdown);
  }, []);

  useImperativeHandle(
    ref,
    () => ({
      cancelPendingSerialize() {
        pendingSerializeControlRef.current?.cancel();
      },
      flush() {
        pendingSerializeControlRef.current?.cancel();
        const editor = editorRef.current;
        if (!editor || editor.isDestroyed) {
          return sessionRef.current.getMarkdown();
        }
        const doc = editor.getJSON();
        const anchor = getEditorCursorAnchor(editor);
        const res = sessionRef.current.commitFromPreview(doc, {
          cursorAnchor: anchor,
          forceCheckpoint: true,
        });
        return res.markdown;
      },
      applyMarkdown(nextMarkdown, options) {
        const switched = sessionRef.current.resetExternal(nextMarkdown);
        const focusAnchor =
          typeof options?.focusBlockIndex === 'number'
            ? { blockIndex: options.focusBlockIndex, textOffset: 0 }
            : undefined;
        applyDocToEditor(switched.doc, { focusAnchor, scrollIntoView: Boolean(focusAnchor) });
      },
      applyDocJson(nextDoc, options) {
        applyDocToEditor(nextDoc, options);
      },
      getDocJson() {
        const editor = editorRef.current;
        return editor && !editor.isDestroyed ? editor.getJSON() : null;
      },
      getCurrentBlockIndex() {
        return getEditorCursorAnchor(editorRef.current).blockIndex;
      },
      getCursorAnchor() {
        return getEditorCursorAnchor(editorRef.current);
      },
      focus(pos) {
        const editor = editorRef.current;
        if (!editor || editor.isDestroyed) return;
        if (pos) {
          editor.commands.focus(pos);
        } else {
          editor.commands.focus();
        }
      },
      focusBlockIndex(blockIndex) {
        focusAndScrollBlockAnchor(editorRef.current, { blockIndex, textOffset: 0 }, true);
      },
      focusBlockAnchor(anchor, scrollIntoView = true) {
        focusAndScrollBlockAnchor(editorRef.current, anchor, scrollIntoView);
      },
      hasFocus() {
        return Boolean(editorRef.current && !editorRef.current.isDestroyed && editorRef.current.isFocused);
      },
      insertImage(src, alt) {
        const editor = editorRef.current;
        if (!editor || editor.isDestroyed) return;
        editor
          .chain()
          .focus()
          .insertContent({
            type: 'sedgeImage',
            attrs: { assetPath: src, caption: alt, widthPercent: 100, align: 'center' },
          })
          .run();
      },
      insertVideo(src, title) {
        const editor = editorRef.current;
        if (!editor || editor.isDestroyed) return;
        editor
          .chain()
          .focus()
          .insertContent({
            type: 'sedgeVideo',
            attrs: { assetPath: src, fileName: title ?? t('markdown:media.defaultVideoName') },
          })
          .run();
      },
      insertLink(href, label) {
        const editor = editorRef.current;
        if (!editor || editor.isDestroyed) return;
        editor
          .chain()
          .focus()
          .insertContent({
            type: 'text',
            text: label || href,
            marks: [{ type: 'link', attrs: { href } }],
          })
          .run();
      },
      scrollToLine(markdown, lineNumber) {
        const offset = lineNumberToOffset(markdown, lineNumber);
        const anchor = mapMarkdownOffsetToBlockAnchor(markdown, offset);
        focusAndScrollBlockAnchor(editorRef.current, anchor, true);
      },
    }),
    [applyDocToEditor]
  );

  return (
    <RichDocumentEditor
      relativePath={relativePath}
      documentTitle={documentTitle}
      rawContent=""
      contentRevision={contentRevision}
      colorScheme={colorScheme}
      linkSuggestions={linkSuggestions}
      onChange={() => {
        // Markdown 模式下通过 onDocJsonChange 走无损序列化管线，不写入 .doc.json
      }}
      onOpenLink={onOpenLink}
      onUploadAsset={onUploadAsset}
      resolveAssetUrl={resolveAssetUrl}
      onOpenAsset={onOpenAsset}
      onOpenAssetPicker={onOpenAssetPicker}
      locked={locked}
      embedded={embedded}
      pageWidthOverride={pageWidthOverride}
      findReplaceRequest={findReplaceRequest}
      findBarContainerRef={findBarContainerRef}
      formatActionRequest={formatActionRequest}
      onFormatActionResult={onFormatActionResult}
      headless={true}
      capabilities={MARKDOWN_CAPABILITIES}
      initialDocJson={initialDocJson}
      onDocJsonChange={handleDocJsonChange}
      pendingSerializeControlRef={pendingSerializeControlRef}
      onEditorReady={(ed) => {
        editorRef.current = ed;
      }}
      onSwitchToSource={onSwitchToSource}
      onUndoOverride={onSessionUndo}
      onRedoOverride={onSessionRedo}
    />
  );
});
