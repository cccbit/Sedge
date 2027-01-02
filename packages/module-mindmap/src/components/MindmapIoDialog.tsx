import React, { useMemo, useRef, useState } from 'react';
import { Printer } from 'lucide-react';
import { useTranslation } from '@sedge/i18n';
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
  const { t } = useTranslation('mindmap');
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
        setBusyMsg(t('ioDialog.generatingPng'));
        const blob = await svgToPngBlob(svgPreview, 2);
        const url = URL.createObjectURL(blob);
        const a = document.createElement('a');
        a.href = url;
        a.download = `${safeTitle}.png`;
        a.click();
        URL.revokeObjectURL(url);
      } catch (err) {
        setErrorMsg(err instanceof Error ? err.message : t('ioDialog.pngExportFailed'));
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
        setBusyMsg(t('ioDialog.copyingImage'));
        await copySvgAsPngToClipboard(svgPreview, 2);
        setCopied(true);
        window.setTimeout(() => setCopied(false), 2000);
      } catch (err) {
        setErrorMsg(err instanceof Error ? err.message : t('ioDialog.copyImageFailed'));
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
        setBusyMsg(t('ioDialog.parsingXmind'));
        const buf = await file.arrayBuffer();
        const parsed = await importXmindFileBuffer(buf, file.name.replace(/\.xmind$/i, ''));
        setPendingXmindDoc(parsed);
        onTextChange(mindmapToMarkdownOutline(parsed));
      } catch (err) {
        setErrorMsg(err instanceof Error ? err.message : t('ioDialog.parseXmindFailed'));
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
        title={mode === 'import' ? t('ioDialog.importTitle') : t('ioDialog.exportTitle')}
        description={mode === 'import' ? t('ioDialog.importDesc') : t('ioDialog.exportDesc')}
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
                  { value: 'export-opml', label: t('ioDialog.formatOpml') },
                  { value: 'export-md', label: t('ioDialog.formatMarkdown') },
                  { value: 'export-svg', label: t('ioDialog.formatSvg') },
                  { value: 'export-png', label: t('ioDialog.formatPng') },
                ]}
              />
              <Button
                variant="secondary"
                size="xs"
                className="shrink-0 whitespace-nowrap"
                onClick={() => {
                  printMindmapSvgAsPdf(buildMindmapSvg(doc, layout, false), doc.title);
                  onOpenChange(false);
                }}
              >
                <Printer className="mr-1 h-3.5 w-3.5" />
                {t('ioDialog.printPdf')}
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
            <div className="flex flex-wrap items-center justify-between gap-2">
              <span className="min-w-0 flex-1 text-[length:var(--text-xs)] text-[var(--fg-muted)]">
                {pendingXmindDoc
                  ? t('ioDialog.xmindParsedHint', {
                      count: Object.keys(pendingXmindDoc.nodes).length,
                    })
                  : t('ioDialog.importHint')}
              </span>
              <Button
                variant="secondary"
                size="xs"
                className="shrink-0 whitespace-nowrap"
                onClick={() => fileInputRef.current?.click()}
              >
                {t('ioDialog.chooseLocalFile')}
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
                alt={t('ioDialog.previewAlt')}
                src={`data:image/svg+xml;charset=utf-8,${encodeURIComponent(svgPreview)}`}
                className="max-h-72 max-w-full rounded-lg object-contain shadow-sm"
              />
            </div>
          ) : (
            <Textarea
              rows={12}
              value={text}
              readOnly={mode !== 'import'}
              placeholder={t('ioDialog.importPlaceholder')}
              onChange={(e) => {
                setConfirmOverwrite(false);
                setPendingXmindDoc(null);
                onTextChange(e.target.value);
              }}
              className="sedge-scroll selectable-text bg-[var(--bg-app)] font-[var(--font-mono)] text-[length:var(--text-xs)]"
            />
          )}

          <div className="flex flex-wrap items-center justify-end gap-2 pt-1">
            {busyMsg && (
              <span className="mr-auto min-w-0 truncate text-xs text-[var(--fg-muted)]">
                {busyMsg}
              </span>
            )}
            {mode === 'import' ? (
              confirmOverwrite ? (
                <>
                  <span className="text-[length:var(--text-xs)] text-[var(--danger)]">
                    {t('ioDialog.confirmOverwritePrompt')}
                  </span>
                  <Button
                    variant="danger"
                    size="sm"
                    className="whitespace-nowrap"
                    onClick={() => onImportSubmit('replace', pendingXmindDoc ?? undefined)}
                  >
                    {t('ioDialog.confirmOverwrite')}
                  </Button>
                  <Button
                    variant="secondary"
                    size="sm"
                    className="whitespace-nowrap"
                    onClick={() => setConfirmOverwrite(false)}
                  >
                    {t('ioDialog.cancel')}
                  </Button>
                </>
              ) : (
                <>
                  <Button
                    variant="secondary"
                    size="sm"
                    className="whitespace-nowrap"
                    disabled={!text.trim() && !pendingXmindDoc}
                    onClick={() => onImportSubmit('append', pendingXmindDoc ?? undefined)}
                  >
                    {t('ioDialog.appendAsBranch')}
                  </Button>
                  <Button
                    variant="primary"
                    size="sm"
                    className="whitespace-nowrap"
                    disabled={!text.trim() && !pendingXmindDoc}
                    onClick={() => setConfirmOverwrite(true)}
                  >
                    {t('ioDialog.importOverwrite')}
                  </Button>
                </>
              )
            ) : (
              <>
                <Button
                  variant="secondary"
                  size="sm"
                  className="whitespace-nowrap"
                  disabled={Boolean(busyMsg)}
                  onClick={() => void handleDownload()}
                >
                  {mode === 'export-png' ? t('ioDialog.downloadPng') : t('ioDialog.downloadFile')}
                </Button>
                <Button
                  variant="primary"
                  size="sm"
                  className="whitespace-nowrap"
                  disabled={Boolean(busyMsg)}
                  onClick={() => void handleCopyAction()}
                >
                  {copied
                    ? t('ioDialog.copied')
                    : mode === 'export-png'
                      ? t('ioDialog.copyAsImage')
                      : t('ioDialog.copyAllContent')}
                </Button>
              </>
            )}
          </div>
        </div>
      </DialogContent>
    </Dialog>
  );
};
