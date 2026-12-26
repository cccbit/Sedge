import React, { Suspense, lazy, useCallback, useEffect, useMemo, useRef, useState } from 'react';
import { Download, HardDrive, Plus, Search, Upload } from 'lucide-react';
import { Toaster, toast } from 'sonner';
import { inferContentKindFromPath } from '@sedge/core';
import {
  CONTENT_KIND_META,
  type ContentKind,
  type LinkSuggestionItem,
  type WorkspaceNode,
} from '@sedge/shared-types';
import { Button, ContentKindIcon, EditorErrorBoundary, Input } from '@sedge/ui';
import { WebOpfsPlatformAdapter, type WebStorageQuotaStatus } from './platform/opfs-adapter';
import { base64ToUint8Array, uint8ArrayToBase64 } from './platform/zip-io';

const LazyMarkdownEditor = lazy(() =>
  import('@sedge/module-markdown').then((m) => ({ default: m.MarkdownEditor }))
);
const LazyRichDocumentEditor = lazy(() =>
  import('@sedge/module-document').then((m) => ({ default: m.RichDocumentEditor }))
);
const LazyCanvasEditor = lazy(() =>
  import('@sedge/module-canvas').then((m) => ({ default: m.CanvasEditor }))
);
const LazyMindmapEditor = lazy(() =>
  import('@sedge/module-mindmap').then((m) => ({ default: m.MindmapEditor }))
);
const LazyDatabaseEditor = lazy(() =>
  import('@sedge/module-database').then((m) => ({ default: m.DatabaseEditor }))
);

const ALL_KINDS: ContentKind[] = ['document', 'markdown', 'canvas', 'mindmap', 'database'];

function flattenDocs(nodes: readonly WorkspaceNode[], out: WorkspaceNode[] = []): WorkspaceNode[] {
  for (const n of nodes) {
    if (n.nodeType === 'document') out.push(n);
    if (n.children?.length) flattenDocs(n.children, out);
  }
  return out;
}

export function App() {
  const adapterRef = useRef<WebOpfsPlatformAdapter | null>(null);
  if (!adapterRef.current) {
    adapterRef.current = new WebOpfsPlatformAdapter('sedge-web-vault');
  }
  const adapter = adapterRef.current;

  const [rootPath, setRootPath] = useState('');
  const [tree, setTree] = useState<WorkspaceNode[]>([]);
  const [activePath, setActivePath] = useState<string | null>(null);
  const [activeContent, setActiveContent] = useState('');
  const [contentRevision, setContentRevision] = useState(0);
  const [searchKeyword, setSearchKeyword] = useState('');
  const [quota, setQuota] = useState<WebStorageQuotaStatus | null>(null);
  const fileInputRef = useRef<HTMLInputElement | null>(null);
  const openSeqRef = useRef(0);
  const saveTimerRef = useRef<ReturnType<typeof setTimeout> | null>(null);
  const pendingSaveRef = useRef<{ rootPath: string; relativePath: string; content: string } | null>(
    null
  );

  const flushPendingSave = useCallback(async () => {
    if (saveTimerRef.current) {
      clearTimeout(saveTimerRef.current);
      saveTimerRef.current = null;
    }
    const pending = pendingSaveRef.current;
    if (!pending) return;
    pendingSaveRef.current = null;
    try {
      await adapter.writeDocumentText(pending.rootPath, pending.relativePath, pending.content);
    } catch (err) {
      toast.error(`保存失败：${err instanceof Error ? err.message : String(err)}`);
    }
  }, [adapter]);

  useEffect(() => {
    return () => {
      if (saveTimerRef.current) {
        clearTimeout(saveTimerRef.current);
        saveTimerRef.current = null;
      }
      const pending = pendingSaveRef.current;
      if (pending) {
        pendingSaveRef.current = null;
        void adapter.writeDocumentText(pending.rootPath, pending.relativePath, pending.content);
      }
    };
  }, [adapter]);

  const docs = useMemo(() => flattenDocs(tree), [tree]);
  const linkSuggestions = useMemo<LinkSuggestionItem[]>(
    () =>
      docs.map((d) => ({
        relativePath: d.relativePath,
        title: d.name,
        contentKind: d.contentKind ?? 'markdown',
        folder: d.relativePath.includes('/')
          ? d.relativePath.slice(0, d.relativePath.lastIndexOf('/'))
          : '',
      })),
    [docs]
  );
  const uploadAsset = useCallback(
    async (file: { fileName: string; mimeType: string; bytesBase64: string }) => {
      const saved = await adapter.saveAsset(rootPath, file);
      return saved.assetPath;
    },
    [adapter, rootPath]
  );
  const resolveAssetUrl = useCallback(
    async (assetSubPath: string) => {
      try {
        return await adapter.readAssetDataUrl(rootPath, assetSubPath);
      } catch {
        return null;
      }
    },
    [adapter, rootPath]
  );
  const filteredDocs = useMemo(() => {
    const q = searchKeyword.trim().toLowerCase();
    if (!q) return docs;
    return docs.filter(
      (d) => d.name.toLowerCase().includes(q) || d.relativePath.toLowerCase().includes(q)
    );
  }, [docs, searchKeyword]);

  const loadWorkspace = useCallback(async () => {
    try {
      const defPath = await adapter.getDefaultWorkspacePath();
      await adapter.openOrInitWorkspace(defPath);
      const nextTree = await adapter.listWorkspaceTree(defPath);
      const q = await adapter.getQuotaStatus();
      setRootPath(defPath);
      setTree(nextTree);
      setQuota(q);

      const flat = flattenDocs(nextTree);
      if (flat[0]) {
        const seq = ++openSeqRef.current;
        const content = await adapter.readDocumentText(defPath, flat[0].relativePath);
        if (seq !== openSeqRef.current) return;
        setActivePath(flat[0].relativePath);
        setActiveContent(content);
        setContentRevision((r) => r + 1);
      } else {
        setActivePath(null);
        setActiveContent('');
      }
    } catch (err) {
      toast.error(`加载工作空间失败：${err instanceof Error ? err.message : String(err)}`);
    }
  }, [adapter]);

  useEffect(() => {
    void loadWorkspace();
  }, [loadWorkspace]);

  useEffect(() => {
    const onCountdownFinished = (e: Event) => {
      const detail = (e as CustomEvent<{ id?: string; title?: string; message?: string }>).detail;
      if (!detail?.title) return;
      toast.info(detail.title, {
        toasterId: 'sedge-countdown',
        id: `countdown:${detail.id ?? Date.now()}`,
        description: detail.message,
        duration: Infinity,
        closeButton: true,
      });
    };
    window.addEventListener('sedge:countdown-finished', onCountdownFinished);
    return () => window.removeEventListener('sedge:countdown-finished', onCountdownFinished);
  }, []);

  const handleOpenDoc = async (relPath: string) => {
    if (!rootPath) return;
    await flushPendingSave();
    const seq = ++openSeqRef.current;
    try {
      const text = await adapter.readDocumentText(rootPath, relPath);
      if (seq !== openSeqRef.current) return;
      setActivePath(relPath);
      setActiveContent(text);
      setContentRevision((r) => r + 1);
    } catch (err) {
      toast.error(`打开文档失败：${err instanceof Error ? err.message : String(err)}`);
    }
  };

  const handleCreateDoc = async (kind: ContentKind) => {
    if (!rootPath) return;
    try {
      await flushPendingSave();
      const meta = CONTENT_KIND_META[kind];
      const node = await adapter.createDocument(rootPath, {
        parentFolderPath: '',
        name: `新建${meta.label}_${Date.now().toString().slice(-4)}`,
        contentKind: kind,
      });
      const nextTree = await adapter.listWorkspaceTree(rootPath);
      setTree(nextTree);
      await handleOpenDoc(node.relativePath);
      toast.success(`已创建 ${meta.label}`);
    } catch (err) {
      toast.error(`创建文档失败：${err instanceof Error ? err.message : String(err)}`);
    }
  };

  const handleSaveDraft = (nextText: string) => {
    setActiveContent(nextText);
    if (rootPath && activePath) {
      pendingSaveRef.current = { rootPath, relativePath: activePath, content: nextText };
      if (saveTimerRef.current) clearTimeout(saveTimerRef.current);
      saveTimerRef.current = setTimeout(() => {
        void flushPendingSave();
      }, 350);
    }
  };

  const handleExportZip = async () => {
    if (!rootPath) return;
    try {
      await flushPendingSave();
      const res = await adapter.exportVaultZip(rootPath);
      const bytes = base64ToUint8Array(res.outputPath);
      const copy = new Uint8Array(bytes.byteLength);
      copy.set(bytes);
      const blob = new Blob([copy.buffer], { type: 'application/zip' });
      const url = URL.createObjectURL(blob);
      const a = document.createElement('a');
      a.href = url;
      const fileName = `sedge-web-vault-${Date.now()}.zip`;
      a.download = fileName;
      a.click();
      setTimeout(() => URL.revokeObjectURL(url), 1000);
      toast.success(fileName, { duration: 6000 });
    } catch (err) {
      toast.error(`导出失败：${err instanceof Error ? err.message : String(err)}`, { duration: 7000 });
    }
  };

  const handleImportZipFile = async (e: React.ChangeEvent<HTMLInputElement>) => {
    const file = e.target.files?.[0];
    if (!file || !rootPath) return;
    try {
      await flushPendingSave();
      const bytes = new Uint8Array(await file.arrayBuffer());
      const b64 = uint8ArrayToBase64(bytes);
      const dry = await adapter.validateAndRestoreVaultZip(rootPath, b64, true);
      if (!dry.valid) {
        toast.error(`ZIP 校验失败：${dry.errors.join('；')}`);
        return;
      }
      const applied = await adapter.validateAndRestoreVaultZip(rootPath, b64, false);
      if (applied.valid) {
        await loadWorkspace();
        toast.success(`已成功恢复 ${applied.restoredFiles ?? 0} 个文件`);
      } else {
        toast.error(`ZIP 恢复失败：${applied.errors.join('；')}`);
      }
    } catch (err) {
      toast.error(`导入 ZIP 失败：${err instanceof Error ? err.message : String(err)}`);
    } finally {
      e.target.value = '';
    }
  };

  const activeKind: ContentKind = activePath
    ? (inferContentKindFromPath(activePath) ?? 'markdown')
    : 'markdown';

  return (
    <div className="flex h-screen w-screen overflow-hidden bg-[var(--bg-app)] text-[var(--fg-primary)]">
      <Toaster
        position="bottom-right"
        duration={3000}
        visibleToasts={3}
        closeButton={false}
        toastOptions={{
          style: { fontFamily: 'var(--font-ui)' },
        }}
      />
      <Toaster
        id="sedge-countdown"
        position="top-right"
        visibleToasts={5}
        expand
        closeButton
        toastOptions={{
          style: { fontFamily: 'var(--font-ui)' },
        }}
      />
      <aside className="flex w-64 shrink-0 flex-col border-r border-[var(--border-subtle)] bg-[var(--bg-sidebar)]">
        <div className="border-b border-[var(--border-subtle)] px-3.5 py-3">
          <div className="text-sm font-semibold">Sedge Web</div>
          <div className="mt-0.5 text-[11px] text-[var(--fg-muted)]">
            OPFS 浏览器本地优先工作空间
          </div>
          <div className="mt-2.5 flex items-center gap-1.5">
            <Search className="h-3.5 w-3.5 text-[var(--fg-muted)]" />
            <Input
              value={searchKeyword}
              onChange={(e) => setSearchKeyword(e.target.value)}
              placeholder="快速筛选文档…"
              className="h-7 text-xs"
            />
          </div>
        </div>

        <div className="flex flex-wrap gap-1 border-b border-[var(--border-subtle)] p-2">
          {ALL_KINDS.map((kind) => (
            <Button
              key={kind}
              size="xs"
              variant="secondary"
              onClick={() => void handleCreateDoc(kind)}
            >
              <Plus className="h-3 w-3" />
              {CONTENT_KIND_META[kind].label}
            </Button>
          ))}
        </div>

        <div className="flex-1 overflow-y-auto p-2 space-y-0.5">
          {filteredDocs.map((doc) => (
            <button
              key={doc.relativePath}
              type="button"
              onClick={() => void handleOpenDoc(doc.relativePath)}
              className={`flex w-full items-center gap-2 rounded-md px-2.5 py-1.5 text-left text-xs cursor-pointer ${
                activePath === doc.relativePath
                  ? 'bg-[var(--accent)]/15 font-medium text-[var(--accent)]'
                  : 'hover:bg-[var(--bg-muted)] text-[var(--fg-primary)]'
              }`}
            >
              <ContentKindIcon kind={doc.contentKind ?? 'markdown'} className="h-3.5 w-3.5 shrink-0" />
              <span className="truncate">{doc.name}</span>
            </button>
          ))}
        </div>

        <div className="border-t border-[var(--border-subtle)] p-2.5 text-[11px] space-y-2">
          <div className="flex items-center gap-1.5 text-[var(--fg-muted)]">
            <HardDrive className="h-3.5 w-3.5 shrink-0" />
            <span>
              存储：{quota?.backend === 'opfs' ? 'OPFS 持久化' : '内存回退'}
              {quota?.persisted ? '（已锁定配额）' : ''}
            </span>
          </div>
          <div className="flex gap-1.5">
            <Button size="xs" variant="secondary" className="flex-1" onClick={() => void handleExportZip()}>
              <Download className="h-3 w-3" />
              导出 ZIP
            </Button>
            <Button
              size="xs"
              variant="secondary"
              className="flex-1"
              onClick={() => fileInputRef.current?.click()}
            >
              <Upload className="h-3 w-3" />
              恢复 ZIP
            </Button>
            <input
              ref={fileInputRef}
              type="file"
              accept=".zip"
              className="hidden"
              onChange={(e) => void handleImportZipFile(e)}
            />
          </div>
        </div>
      </aside>

      <main className="flex min-w-0 flex-1 flex-col bg-[var(--bg-surface)]">
        {activePath ? (
          <EditorErrorBoundary
            resetKey={`${activePath}::${contentRevision}`}
            title="当前编辑器视图渲染异常"
          >
          <Suspense
            fallback={
              <div className="flex flex-1 items-center justify-center text-xs text-[var(--fg-muted)]">
                正在按需加载编辑器模块…
              </div>
            }
          >
            {activeKind === 'markdown' ? (
              <LazyMarkdownEditor
                relativePath={activePath}
                content={activeContent}
                contentRevision={contentRevision}
                colorScheme="light"
                preferredLinkFormat="relative-markdown"
                linkSuggestions={linkSuggestions}
                onChange={handleSaveDraft}
                onOpenLink={(p) => void handleOpenDoc(p)}
                onUploadAsset={uploadAsset}
                resolveAssetUrl={resolveAssetUrl}
              />
            ) : activeKind === 'document' ? (
              <LazyRichDocumentEditor
                relativePath={activePath}
                rawContent={activeContent}
                contentRevision={contentRevision}
                colorScheme="light"
                linkSuggestions={linkSuggestions}
                onChange={handleSaveDraft}
                onOpenLink={(p) => void handleOpenDoc(p)}
                onUploadAsset={uploadAsset}
                resolveAssetUrl={resolveAssetUrl}
              />
            ) : activeKind === 'canvas' ? (
              <LazyCanvasEditor
                relativePath={activePath}
                rawContent={activeContent}
                contentRevision={contentRevision}
                colorScheme="light"
                linkSuggestions={linkSuggestions}
                onChange={handleSaveDraft}
                onOpenLink={(p) => void handleOpenDoc(p)}
                onUploadAsset={uploadAsset}
                resolveAssetUrl={resolveAssetUrl}
              />
            ) : activeKind === 'mindmap' ? (
              <LazyMindmapEditor
                relativePath={activePath}
                rawContent={activeContent}
                contentRevision={contentRevision}
                colorScheme="light"
                linkSuggestions={linkSuggestions}
                onChange={handleSaveDraft}
                onOpenLink={(p) => void handleOpenDoc(p)}
              />
            ) : (
              <LazyDatabaseEditor
                relativePath={activePath}
                rawContent={activeContent}
                contentRevision={contentRevision}
                colorScheme="light"
                linkSuggestions={linkSuggestions}
                onChange={handleSaveDraft}
                onOpenLink={(p) => void handleOpenDoc(p)}
                resolveAssetUrl={resolveAssetUrl}
              />
            )}
          </Suspense>
          </EditorErrorBoundary>
        ) : (
          <div className="flex flex-1 items-center justify-center text-xs text-[var(--fg-muted)]">
            请在左侧选择或新建一篇文档
          </div>
        )}
      </main>
    </div>
  );
}
