import React, { useEffect, useMemo, useRef, useState } from 'react';
import {
  Check,
  FileArchive,
  FileAudio,
  FileSpreadsheet,
  FileText,
  FileVideo,
  FolderOpen,
  Paperclip,
  Play,
  Search,
  Trash2,
  Upload,
} from 'lucide-react';
import { useTranslation } from '@sedge/i18n';
import type { AssetEntry } from '@sedge/shared-types';
import { Button } from '../primitives/Button';
import { ConfirmDialog } from '../primitives/ConfirmDialog';
import { EmptyState, Input, Spinner } from '../primitives/Input';
import { Dialog, DialogContent } from '../primitives/Overlay';
import { SegmentedControl } from '../primitives/SegmentedControl';

export interface AssetManagerDialogProps {
  readonly open: boolean;
  readonly mode: 'picker' | 'manager';
  readonly assets: AssetEntry[];
  readonly loading?: boolean;
  readonly onOpenChange: (open: boolean) => void;
  readonly resolveAssetUrl: (assetPath: string) => Promise<string | null>;
  readonly onImportLocalAssets: () => Promise<AssetEntry[]>;
  readonly onSelectAsset?: (asset: AssetEntry) => void;
  readonly onDeleteAssets: (assetPaths: string[]) => Promise<void>;
  readonly onRefresh: () => Promise<void>;
}

type AssetFilterTab = 'all' | 'image' | 'video' | 'file' | 'orphan';
type AssetCategory = 'image' | 'video' | 'file';

const VIDEO_EXTS = new Set(['mp4', 'webm', 'mov', 'mkv', 'm4v', 'avi', 'wmv']);
const IMAGE_EXTS = new Set(['png', 'jpg', 'jpeg', 'gif', 'webp', 'svg', 'bmp', 'avif']);
const AUDIO_EXTS = new Set(['mp3', 'wav', 'ogg', 'm4a', 'flac', 'aac']);
const ARCHIVE_EXTS = new Set(['zip', '7z', 'rar', 'tar', 'gz']);
const SHEET_EXTS = new Set(['xls', 'xlsx', 'csv', 'ods']);
const DOC_EXTS = new Set(['pdf', 'doc', 'docx', 'txt', 'md', 'ppt', 'pptx']);

function getFileExtension(fileName: string): string {
  const parts = fileName.split('.');
  return parts.length > 1 ? parts.pop()!.toLowerCase() : '';
}

function getAssetCategory(asset: AssetEntry): AssetCategory {
  const ext = getFileExtension(asset.fileName);
  if (asset.mimeType.startsWith('image/') || IMAGE_EXTS.has(ext)) return 'image';
  if (asset.mimeType.startsWith('video/') || VIDEO_EXTS.has(ext)) return 'video';
  return 'file';
}

function formatDisplayFileName(fileName: string): string {
  return fileName.replace(/^ast_[a-z0-9]{6,12}_/i, '');
}

function formatDocTitle(relativePath: string): string {
  const base = relativePath.split('/').pop() ?? relativePath;
  return base.replace(/\.(doc\.json|board\.json|mindmap\.json|table|md)$/i, '');
}

function formatBytes(bytes: number): string {
  if (bytes < 1024) return `${bytes} B`;
  if (bytes < 1024 * 1024) return `${(bytes / 1024).toFixed(1)} KB`;
  return `${(bytes / (1024 * 1024)).toFixed(2)} MB`;
}

function pickFileIcon(asset: AssetEntry) {
  const ext = getFileExtension(asset.fileName);
  if (asset.mimeType.startsWith('audio/') || AUDIO_EXTS.has(ext)) return FileAudio;
  if (ARCHIVE_EXTS.has(ext)) return FileArchive;
  if (SHEET_EXTS.has(ext)) return FileSpreadsheet;
  if (DOC_EXTS.has(ext)) return FileText;
  return Paperclip;
}

function AssetThumbnail({
  asset,
  category,
  resolveAssetUrl,
  registerObserve,
}: {
  asset: AssetEntry;
  category: AssetCategory;
  resolveAssetUrl: (assetPath: string) => Promise<string | null>;
  registerObserve: (el: Element, onVisible: () => void) => () => void;
}) {
  const [url, setUrl] = useState<string | null>(null);
  const [inView, setInView] = useState(typeof IntersectionObserver === 'undefined');
  const holderRef = useRef<HTMLDivElement | null>(null);
  const extLabel = getFileExtension(asset.fileName).toUpperCase() || 'FILE';

  // 复用到父级共享单个 IntersectionObserver，仅当卡片进入视口附近时才触发 IPC 解析 URL
  useEffect(() => {
    if (category !== 'image' || inView) return;
    const el = holderRef.current;
    if (!el || typeof IntersectionObserver === 'undefined') {
      setInView(true);
      return;
    }
    return registerObserve(el, () => setInView(true));
  }, [category, inView, registerObserve]);

  useEffect(() => {
    if (category !== 'image' || !inView) return;
    let cancelled = false;
    void resolveAssetUrl(asset.assetPath).then((res) => {
      if (!cancelled && res) setUrl(res);
    });
    return () => {
      cancelled = true;
    };
  }, [asset.assetPath, category, inView, resolveAssetUrl]);

  if (category === 'image') {
    return (
      <div
        ref={holderRef}
        className="flex h-28 w-full items-center justify-center overflow-hidden rounded-lg bg-[var(--bg-muted)]/60"
      >
        {url ? (
          <img
            src={url}
            alt={formatDisplayFileName(asset.fileName)}
            className="h-full w-full object-cover"
            loading="lazy"
          />
        ) : (
          <span className="font-mono text-[10px] text-[var(--fg-muted)]">{extLabel}</span>
        )}
      </div>
    );
  }

  if (category === 'video') {
    return (
      <div className="relative flex h-28 w-full flex-col items-center justify-center rounded-lg bg-[var(--bg-muted)]/80 text-[var(--fg-secondary)]">
        <div className="flex h-10 w-10 items-center justify-center rounded-full bg-[var(--bg-surface)]/90 shadow-xs">
          <Play className="ml-0.5 h-4 w-4 fill-current text-[var(--fg-primary)]" />
        </div>
        <span className="mt-2 inline-flex items-center gap-1 rounded bg-[var(--bg-surface)]/80 px-1.5 py-0.5 font-mono text-[10px] font-medium text-[var(--fg-muted)]">
          <FileVideo className="h-3 w-3" />
          {extLabel}
        </span>
      </div>
    );
  }

  const FileIcon = pickFileIcon(asset);
  return (
    <div className="flex h-28 w-full flex-col items-center justify-center rounded-lg bg-[var(--bg-muted)]/55 text-[var(--fg-secondary)]">
      <div className="flex h-10 w-10 items-center justify-center rounded-xl border border-[var(--border-subtle)] bg-[var(--bg-surface)] shadow-xs">
        <FileIcon className="h-5 w-5 text-[var(--sidebar-icon)]" />
      </div>
      <span className="mt-2 rounded bg-[var(--bg-surface)]/80 px-1.5 py-0.5 font-mono text-[10px] font-medium text-[var(--fg-muted)]">
        {extLabel}
      </span>
    </div>
  );
}

export function AssetManagerDialog({
  open,
  mode,
  assets,
  loading,
  onOpenChange,
  resolveAssetUrl,
  onImportLocalAssets,
  onSelectAsset,
  onDeleteAssets,
  onRefresh,
}: AssetManagerDialogProps) {
  const { t } = useTranslation('ui');
  const [search, setSearch] = useState('');
  const [activeTab, setActiveTab] = useState<AssetFilterTab>(mode === 'picker' ? 'image' : 'all');
  const [selectedOrphans, setSelectedOrphans] = useState<Set<string>>(new Set());
  const [importing, setImporting] = useState(false);
  const [deleting, setDeleting] = useState(false);
  const scrollContainerRef = useRef<HTMLDivElement | null>(null);
  const sharedObserverRef = useRef<IntersectionObserver | null>(null);
  const observerCallbacksRef = useRef(new WeakMap<Element, () => void>());

  useEffect(() => {
    if (!open) {
      sharedObserverRef.current?.disconnect();
      sharedObserverRef.current = null;
      return;
    }
    if (typeof IntersectionObserver === 'undefined') return;
    const observer = new IntersectionObserver(
      (entries) => {
        for (const entry of entries) {
          if (entry.isIntersecting) {
            const cb = observerCallbacksRef.current.get(entry.target);
            if (cb) {
              observerCallbacksRef.current.delete(entry.target);
              observer.unobserve(entry.target);
              cb();
            }
          }
        }
      },
      { root: scrollContainerRef.current, rootMargin: '120px' }
    );
    sharedObserverRef.current = observer;
    return () => {
      observer.disconnect();
      if (sharedObserverRef.current === observer) {
        sharedObserverRef.current = null;
      }
    };
  }, [open]);

  const registerThumbnailObserve = React.useCallback((el: Element, onVisible: () => void) => {
    const observer = sharedObserverRef.current;
    if (!observer) {
      onVisible();
      return () => undefined;
    }
    observerCallbacksRef.current.set(el, onVisible);
    observer.observe(el);
    return () => {
      observerCallbacksRef.current.delete(el);
      observer.unobserve(el);
    };
  }, []);

  useEffect(() => {
    if (open) {
      setActiveTab(mode === 'picker' ? 'image' : 'all');
      setSelectedOrphans(new Set());
      setSearch('');
      void onRefresh();
    }
  }, [open, mode, onRefresh]);

  const counts = useMemo(() => {
    let image = 0;
    let video = 0;
    let file = 0;
    let orphan = 0;
    let totalBytes = 0;
    for (const a of assets) {
      totalBytes += a.sizeBytes;
      if (a.isOrphan) orphan += 1;
      const cat = getAssetCategory(a);
      if (cat === 'image') image += 1;
      else if (cat === 'video') video += 1;
      else file += 1;
    }
    return { all: assets.length, image, video, file, orphan, totalBytes };
  }, [assets]);

  const selectedBytes = useMemo(() => {
    let bytes = 0;
    for (const a of assets) {
      if (selectedOrphans.has(a.assetPath)) bytes += a.sizeBytes;
    }
    return bytes;
  }, [assets, selectedOrphans]);

  const filteredAssets = useMemo(() => {
    const kw = search.trim().toLowerCase();
    return assets.filter((a) => {
      const cat = getAssetCategory(a);
      if (activeTab === 'orphan' && !a.isOrphan) return false;
      if (activeTab === 'image' && cat !== 'image') return false;
      if (activeTab === 'video' && cat !== 'video') return false;
      if (activeTab === 'file' && cat !== 'file') return false;
      if (!kw) return true;
      return (
        a.fileName.toLowerCase().includes(kw) ||
        formatDisplayFileName(a.fileName).toLowerCase().includes(kw) ||
        a.referencedBy.some((r) => r.toLowerCase().includes(kw))
      );
    });
  }, [assets, activeTab, search]);

  const toggleSelect = (assetPath: string) => {
    setSelectedOrphans((prev) => {
      const next = new Set(prev);
      if (next.has(assetPath)) next.delete(assetPath);
      else next.add(assetPath);
      return next;
    });
  };

  const selectAllVisibleOrphans = () => {
    const targetOrphans = filteredAssets.filter((a) => a.isOrphan).map((a) => a.assetPath);
    if (targetOrphans.length > 0 && targetOrphans.every((p) => selectedOrphans.has(p))) {
      setSelectedOrphans(new Set());
    } else {
      setSelectedOrphans(new Set(targetOrphans));
    }
  };

  const handleImport = async () => {
    setImporting(true);
    try {
      const created = await onImportLocalAssets();
      if (mode === 'picker' && created.length === 1 && onSelectAsset) {
        onSelectAsset(created[0]!);
        onOpenChange(false);
      }
    } finally {
      setImporting(false);
    }
  };

  const [deleteConfirmOpen, setDeleteConfirmOpen] = useState(false);

  const handleConfirmDelete = async () => {
    if (selectedOrphans.size === 0) return;
    setDeleting(true);
    try {
      await onDeleteAssets(Array.from(selectedOrphans));
      setSelectedOrphans(new Set());
      setDeleteConfirmOpen(false);
    } finally {
      setDeleting(false);
    }
  };

  const tabs: Array<{ id: AssetFilterTab; label: string; count: number }> = [
    { id: 'all', label: t('assetManager.tabs.all'), count: counts.all },
    { id: 'image', label: t('assetManager.tabs.image'), count: counts.image },
    { id: 'video', label: t('assetManager.tabs.video'), count: counts.video },
    { id: 'file', label: t('assetManager.tabs.file'), count: counts.file },
    ...(counts.orphan > 0 || activeTab === 'orphan'
      ? [{ id: 'orphan' as const, label: t('assetManager.tabs.orphan'), count: counts.orphan }]
      : []),
  ];

  const descriptionText =
    counts.all > 0
      ? counts.orphan > 0
        ? t('assetManager.summaryWithOrphan', {
            count: counts.all,
            size: formatBytes(counts.totalBytes),
            orphanCount: counts.orphan,
          })
        : t('assetManager.summary', {
            count: counts.all,
            size: formatBytes(counts.totalBytes),
          })
      : t('assetManager.emptySummary');

  return (
    <Dialog open={open} onOpenChange={onOpenChange}>
      <DialogContent
        title={mode === 'picker' ? t('assetManager.titlePicker') : t('assetManager.titleManager')}
        description={descriptionText}
        className="max-w-3xl"
      >
        <div className="space-y-3.5">
          {/* 顶部：分类分段标签 + 搜索 + 导入 */}
          <div className="flex flex-wrap items-center justify-between gap-2">
            <SegmentedControl
              size="sm"
              value={activeTab}
              options={tabs.map((tabItem) => ({
                value: tabItem.id,
                label: tabItem.label,
                count: tabItem.count,
              }))}
              onChange={(next) => {
                setActiveTab(next);
                setSelectedOrphans(new Set());
              }}
            />

            <div className="flex flex-wrap items-center gap-2">
              <div className="relative w-48 sm:w-56">
                <Search className="pointer-events-none absolute left-2.5 top-2 h-3.5 w-3.5 text-[var(--fg-muted)]" />
                <Input
                  value={search}
                  onChange={(e) => setSearch(e.target.value)}
                  placeholder={t('assetManager.searchPlaceholder')}
                  className="h-8 pl-8 text-xs"
                />
              </div>
              <Button
                variant="secondary"
                size="sm"
                loading={importing}
                onClick={() => void handleImport()}
              >
                {!importing && <Upload className="h-3.5 w-3.5" />}
                {importing ? t('assetManager.importing') : t('assetManager.importFiles')}
              </Button>
            </div>
          </div>

          {/* 未引用清理工具栏（仅在“未引用”标签下或已勾选项目时清爽显示） */}
          {mode === 'manager' && (activeTab === 'orphan' || selectedOrphans.size > 0) && counts.orphan > 0 && (
            <div className="flex flex-wrap items-center justify-between gap-2 rounded-lg border border-[var(--border-subtle)] bg-[var(--bg-app)] px-3 py-2 text-xs">
              <span className="min-w-0 flex-1 text-[var(--fg-secondary)]">
                {selectedOrphans.size > 0 ? (
                  <>
                    {t('assetManager.selectedPrefix')}{' '}
                    <strong className="text-[var(--fg-primary)]">{selectedOrphans.size}</strong>{' '}
                    {t('assetManager.selectedSuffix', { size: formatBytes(selectedBytes) })}
                  </>
                ) : (
                  <>{t('assetManager.orphanHint')}</>
                )}
              </span>
              <div className="flex shrink-0 flex-wrap items-center gap-1.5">
                <Button variant="ghost" size="xs" onClick={selectAllVisibleOrphans}>
                  {filteredAssets.filter((a) => a.isOrphan).length > 0 &&
                  filteredAssets
                    .filter((a) => a.isOrphan)
                    .every((a) => selectedOrphans.has(a.assetPath))
                    ? t('assetManager.deselectAll')
                    : t('assetManager.selectAllOrphans')}
                </Button>
                <Button
                  variant="danger"
                  size="xs"
                  disabled={selectedOrphans.size === 0 || deleting}
                  onClick={() => setDeleteConfirmOpen(true)}
                >
                  <Trash2 className="h-3 w-3" />
                  {deleting
                    ? t('assetManager.deleting')
                    : t('assetManager.deleteWithCount', { count: selectedOrphans.size })}
                </Button>
              </div>
            </div>
          )}

          {/* 资源网格 */}
          <div ref={scrollContainerRef} className="sedge-scroll max-h-[400px] overflow-y-auto pr-1">
            {loading ? (
              <div className="flex justify-center py-14">
                <Spinner label={t('assetManager.loading')} />
              </div>
            ) : filteredAssets.length === 0 ? (
              <EmptyState
                className="py-12"
                icon={<FolderOpen className="h-8 w-8 text-[var(--fg-muted)]" />}
                title={
                  search.trim()
                    ? t('assetManager.empty.noSearchMatch')
                    : activeTab === 'orphan'
                      ? t('assetManager.empty.noOrphans')
                      : activeTab === 'video'
                        ? t('assetManager.empty.noVideos')
                        : activeTab === 'file'
                          ? t('assetManager.empty.noFiles')
                          : activeTab === 'image'
                            ? t('assetManager.empty.noImages')
                            : t('assetManager.empty.emptyLibrary')
                }
                description={
                  search.trim()
                    ? t('assetManager.empty.searchDesc')
                    : t('assetManager.empty.defaultDesc')
                }
              />
            ) : (
              <div className="grid grid-cols-2 gap-3 sm:grid-cols-3">
                {filteredAssets.map((asset) => {
                  const category = getAssetCategory(asset);
                  const displayName = formatDisplayFileName(asset.fileName);
                  const isChecked = selectedOrphans.has(asset.assetPath);
                  const firstRef = asset.referencedBy[0]
                    ? formatDocTitle(asset.referencedBy[0])
                    : null;

                  return (
                    <div
                      key={asset.assetPath}
                      style={{ contentVisibility: 'auto', containIntrinsicSize: 'auto 180px' }}
                      onClick={() => {
                        if (mode === 'picker' && onSelectAsset) {
                          onSelectAsset(asset);
                          onOpenChange(false);
                        } else if (asset.isOrphan) {
                          toggleSelect(asset.assetPath);
                        }
                      }}
                      className={`group relative flex flex-col rounded-xl border p-2 transition-[border-color,background-color,box-shadow] ${
                        mode === 'picker' || asset.isOrphan ? 'cursor-pointer' : ''
                      } ${
                        isChecked
                          ? 'border-[var(--accent)] bg-[var(--accent-soft)]/35 ring-1 ring-[var(--accent)]/25'
                          : 'border-[var(--border-subtle)] bg-[var(--bg-surface)] hover:border-[var(--border-default)]'
                      }`}
                    >
                      {/* 未引用项右上角极简圆形勾选按钮 */}
                      {mode === 'manager' && asset.isOrphan && (
                        <button
                          type="button"
                          aria-label={
                            isChecked
                              ? t('assetManager.unselectItem')
                              : t('assetManager.selectForCleanup')
                          }
                          onClick={(e) => {
                            e.stopPropagation();
                            toggleSelect(asset.assetPath);
                          }}
                          className={`absolute right-3.5 top-3.5 z-10 flex h-5 w-5 items-center justify-center rounded-full border transition-[opacity,background-color,border-color] cursor-pointer ${
                            isChecked
                              ? 'border-[var(--accent)] bg-[var(--accent)] text-[var(--accent-fg)] shadow-xs'
                              : 'border-white/80 bg-black/30 text-transparent opacity-0 group-hover:opacity-100'
                          }`}
                        >
                          <Check className="h-3 w-3" strokeWidth={2.5} />
                        </button>
                      )}

                      <AssetThumbnail
                        asset={asset}
                        category={category}
                        resolveAssetUrl={resolveAssetUrl}
                        registerObserve={registerThumbnailObserve}
                      />

                      <div className="mt-2 min-w-0 px-0.5">
                        <div
                          className="truncate text-[12.5px] font-medium text-[var(--fg-primary)]"
                          title={displayName}
                        >
                          {displayName}
                        </div>
                        <div className="mt-0.5 flex items-center justify-between gap-2 text-[11px] text-[var(--fg-muted)]">
                          <span className="shrink-0">{formatBytes(asset.sizeBytes)}</span>
                          {asset.isOrphan ? (
                            <span className="truncate text-[var(--warning)]">
                              {t('assetManager.orphanTag')}
                            </span>
                          ) : (
                            <span
                              className="truncate"
                              title={asset.referencedBy
                                .map(formatDocTitle)
                                .join(t('assetManager.listSeparator'))}
                            >
                              {asset.referencedBy.length > 1
                                ? t('assetManager.referencedByMore', {
                                    first: firstRef ?? '',
                                    count: asset.referencedBy.length,
                                  })
                                : firstRef}
                            </span>
                          )}
                        </div>
                      </div>
                    </div>
                  );
                })}
              </div>
            )}
          </div>
        </div>
      </DialogContent>
      <ConfirmDialog
        open={deleteConfirmOpen}
        onOpenChange={setDeleteConfirmOpen}
        tone="danger"
        title={t('assetManager.deleteConfirmTitle', { count: selectedOrphans.size })}
        description={t('assetManager.deleteConfirmDesc', {
          count: selectedOrphans.size,
          size: formatBytes(selectedBytes),
        })}
        confirmLabel={
          deleting ? t('assetManager.deleting') : t('assetManager.confirmPermanentDelete')
        }
        cancelLabel={t('confirmDialog.cancel')}
        onConfirm={() => {
          void handleConfirmDelete();
        }}
      />
    </Dialog>
  );
}
