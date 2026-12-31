import React, { useMemo, useRef, useState } from 'react';
import { Printer } from 'lucide-react';
import { Button, Dialog, DialogContent, SegmentedControl, Textarea } from '@sedge/ui';
import {
  buildMindmapSvg,
  copySvgAsPngToClipboard,
  printMindmapSvgAsPdf,
  svgToPngBlob,
} from '../export-media';
import { importXmindFileBuffer, mindmapToMarkdownOutline, mindmapToOpml } from '../io';
import type { MindmapLayoutResult } from '../layout';
import type { MindmapDocumentV1 } from '../types';

export type IoModalMode = 'export-opml' | 'export-md' | 'export-svg' | 'export-png' | 'import';

export interface MindmapIoDialogProps {
  readonly open: boolean;
  readonly mode: IoModalMode;
  readonly text: string;
  readonly doc: MindmapDocumentV1;
  readonly layout: MindmapLayoutResult;
  readonly isDark: boolean;
  readonly onOpenChange: (open: boolean) => void;
  readonly onModeAndTextChange: (mode: IoModalMode, text: string) => void;
  readonly onTextChange: (text: string) => void;
  readonly onImportSubmit: (strategy: 'replace' | 'append', directDoc?: MindmapDocumentV1) => void;
  readonly onSaveExport?: (payload: {
    readonly fileName: string;
    readonly ext: 'opml' | 'md';
    readonly content: string;
  }) => Promise<void> | void;
}

export const MindmapIoDialog: React.FC<MindmapIoDialogProps> = ({
  open,
  mode,
  text,
  doc,
  layout,
  isDark,
  onOpenChange,
  onModeAndTextChange,
  onTextChange,
  onImportSubmit,
  onSaveExport,
}) => {
  const [confirmOverwrite, setConfirmOverwrite] = useState(false);
  const [copied, setCopied] = useState(false);
  const [busyMsg, setBusyMsg] = useState<string | null>(null);
  const [errorMsg, setErrorMsg] = useState<string | null>(null);
  const [pendingXmindDoc, setPendingXmindDoc] = useState<MindmapDocumentV1 | null>(null);
  const fileInputRef = useRef<HTMLInputElement | null>(null);

  const svgPreview = useMemo(() => {
    if (mode !== 'export-png' && mode !== 'export-svg') return '';
    return mode === 'export-svg' && text ? text : buildMindmapSvg(doc, layout, isDark);
  }, [mode, text, doc, layout, isDark]);

  const safeTitle = (doc.title || 'mindmap').replace(/[\\/:*?"<>|]/g, '_');

  const handleDownload = async () => {
    setErrorMsg(null);
    if (mode === 'export-png') {
      try {
        setBusyMsg('正在生成高清 PNG…');
        const blob = await svgToPngBlob(svgPreview, 2);
        const url = URL.createObjectURL(blob);
        const a = document.createElement('a');
        a.href = url;
        a.download = `${safeTitle}.png`;
        a.click();
        URL.revokeObjectURL(url);
      } catch (err) {
        setErrorMsg(err instanceof Error ? err.message : 'PNG 导出失败');
      } finally {
        setBusyMsg(null);
      }
      return;
    }

    if (mode === 'export-svg') {
      const blob = new Blob([text], { type: 'image/svg+xml;charset=utf-8' });
      const url = URL.createObjectURL(blob);
      const a = document.createElement('a');
      a.href = url;
      a.download = `${safeTitle}.svg`;
      a.click();
      URL.revokeObjectURL(url);
      return;
    }

    const ext = mode === 'export-opml' ? 'opml' : 'md';
    const fileName = `${safeTitle}.${ext}`;
    if (onSaveExport) {
      void onSaveExport({ fileName, ext, content: text });
      return;
    }
    const mime =
      mode === 'export-opml' ? 'text/xml;charset=utf-8' : 'text/markdown;charset=utf-8';
    const blob = new Blob([text], { type: mime });
    const url = URL.createObjectURL(blob);
    const a = document.createElement('a');
    a.href = url;
    a.download = fileName;
    a.click();
    URL.revokeObjectURL(url);
  };

  const handleCopyAction = async () => {
    setErrorMsg(null);
    if (mode === 'export-png') {
      try {
        setBusyMsg('正在复制图片…');
        await copySvgAsPngToClipboard(svgPreview, 2);
        setCopied(true);
        window.setTimeout(() => setCopied(false), 2000);
      } catch (err) {
        setErrorMsg(err instanceof Error ? err.message : '复制图片失败');
      } finally {
        setBusyMsg(null);
      }
      return;
    }
    await navigator.clipboard?.writeText(text);
    setCopied(true);
    window.setTimeout(() => setCopied(false), 2000);
  };

  const handleLocalFileChange = async (file: File) => {
    setErrorMsg(null);
    setConfirmOverwrite(false);
    setPendingXmindDoc(null);

    if (file.name.toLowerCase().endsWith('.xmind')) {
      try {
        setBusyMsg('正在解析 .xmind 文件…');
        const buf = await file.arrayBuffer();
        const parsed = await importXmindFileBuffer(buf, file.name.replace(/\.xmind$/i, ''));
        setPendingXmindDoc(parsed);
        onTextChange(mindmapToMarkdownOutline(parsed));
      } catch (err) {
        setErrorMsg(err instanceof Error ? err.message : '解析 .xmind 文件失败');
      } finally {
        setBusyMsg(null);
      }
      return;
    }

    const content = await file.text();
    onTextChange(content);
  };

  return (
    <Dialog
      open={open}
      onOpenChange={(next) => {
        if (!next) {
          setConfirmOverwrite(false);
          setErrorMsg(null);
          setPendingXmindDoc(null);
        }
        onOpenChange(next);
      }}
    >
      <DialogContent
        title={
          mode === 'import'
            ? '导入思维导图（XMind / FreeMind / OPML / Markdown）'
            : '导出思维导图（OPML / Markdown / SVG / PNG / PDF）'
        }
        description={
          mode === 'import'
            ? '支持粘贴大纲或直接选择本地 .xmind、.mm（FreeMind）、.opml、.md 文件导入。'
            : 'OPML 与 Markdown 保留大纲文本、任务与备注；SVG 与高清 PNG 保留完整布局、外框、概要与关联线。'
        }
        className="max-w-2xl"
      >
        <div className="space-y-3">
          {mode !== 'import' && (
            <div className="flex flex-wrap items-center justify-between gap-2">
              <SegmentedControl
                size="sm"
                value={mode}
                onChange={(nextMode) => {
                  setErrorMsg(null);
                  const content =
                    nextMode === 'export-opml'
                      ? mindmapToOpml(doc)
                      : nextMode === 'export-md'
                        ? mindmapToMarkdownOutline(doc)
                        : buildMindmapSvg(doc, layout, isDark);
                  onModeAndTextChange(nextMode, content);
                }}
                options={[
                  { value: 'export-opml', label: 'OPML 2.0' },
                  { value: 'export-md', label: 'Markdown' },
                  { value: 'export-svg', label: 'SVG 矢量' },
                  { value: 'export-png', label: 'PNG 图片' },
                ]}
              />
              <Button
                variant="secondary"
                size="xs"
                onClick={() => {
                  printMindmapSvgAsPdf(buildMindmapSvg(doc, layout, false), doc.title);
                  onOpenChange(false);
                }}
              >
                <Printer className="mr-1 h-3.5 w-3.5" />
                打印 / PDF
              </Button>
            </div>
          )}

          <input
            ref={fileInputRef}
            type="file"
            accept=".xmind,.mm,.opml,.xml,.md,.markdown,.txt"
            className="hidden"
            onChange={(e) => {
              const file = e.target.files?.[0];
              e.target.value = '';
              if (file) void handleLocalFileChange(file);
            }}
          />

          {mode === 'import' && (
            <div className="flex items-center justify-between gap-2">
              <span className="text-[length:var(--text-xs)] text-[var(--fg-muted)]">
                {pendingXmindDoc
                  ? `已解析 XMind 文件（${Object.keys(pendingXmindDoc.nodes).length} 个节点），下方为大纲预览：`
                  : '可粘贴文本，或选择 .xmind / .mm / .opml / .md 文件导入'}
              </span>
              <Button variant="secondary" size="xs" onClick={() => fileInputRef.current?.click()}>
                选择本地文件…
              </Button>
            </div>
          )}

          {errorMsg && (
            <div className="rounded-lg border border-[var(--danger)]/30 bg-[var(--danger-soft)] px-3 py-2 text-xs text-[var(--danger)]">
              {errorMsg}
            </div>
          )}

          {mode === 'export-png' ? (
            <div className="sedge-scroll flex max-h-80 items-center justify-center overflow-auto rounded-xl border border-[var(--border-subtle)] bg-[var(--bg-app)] p-4">
              <img
                alt="思维导图导出预览"
                src={`data:image/svg+xml;charset=utf-8,${encodeURIComponent(svgPreview)}`}
                className="max-h-72 max-w-full rounded-lg object-contain shadow-sm"
              />
            </div>
          ) : (
            <Textarea
              rows={12}
              value={text}
              readOnly={mode !== 'import'}
              placeholder="粘贴 OPML 2.0 / FreeMind (.mm) XML、XMind content.json 或 Markdown 缩进大纲…"
              onChange={(e) => {
                setConfirmOverwrite(false);
                setPendingXmindDoc(null);
                onTextChange(e.target.value);
              }}
              className="sedge-scroll selectable-text bg-[var(--bg-app)] font-[var(--font-mono)] text-[length:var(--text-xs)]"
            />
          )}

          <div className="flex items-center justify-end gap-2 pt-1">
            {busyMsg && <span className="mr-auto text-xs text-[var(--fg-muted)]">{busyMsg}</span>}
            {mode === 'import' ? (
              confirmOverwrite ? (
                <>
                  <span className="text-[length:var(--text-xs)] text-[var(--danger)]">
                    将覆盖当前整张导图？
                  </span>
                  <Button
                    variant="danger"
                    size="sm"
                    onClick={() => onImportSubmit('replace', pendingXmindDoc ?? undefined)}
                  >
                    确认覆盖
                  </Button>
                  <Button variant="secondary" size="sm" onClick={() => setConfirmOverwrite(false)}>
                    取消
                  </Button>
                </>
              ) : (
                <>
                  <Button
                    variant="secondary"
                    size="sm"
                    disabled={!text.trim() && !pendingXmindDoc}
                    onClick={() => onImportSubmit('append', pendingXmindDoc ?? undefined)}
                  >
                    作为新分支追加
                  </Button>
                  <Button
                    variant="primary"
                    size="sm"
                    disabled={!text.trim() && !pendingXmindDoc}
                    onClick={() => setConfirmOverwrite(true)}
                  >
                    导入覆盖…
                  </Button>
                </>
              )
            ) : (
              <>
                <Button variant="secondary" size="sm" disabled={Boolean(busyMsg)} onClick={() => void handleDownload()}>
                  {mode === 'export-png' ? '下载高清 PNG (2x)' : '下载文件'}
                </Button>
                <Button variant="primary" size="sm" disabled={Boolean(busyMsg)} onClick={() => void handleCopyAction()}>
                  {copied ? '已复制' : mode === 'export-png' ? '复制为图片' : '复制全部内容'}
                </Button>
              </>
            )}
          </div>
        </div>
      </DialogContent>
    </Dialog>
  );
};
