import React, { useEffect, useMemo, useState } from 'react';
import {
  CheckSquare,
  FileImage,
  FolderOpen,
  Search,
  Sparkles,
  Trash2,
  Upload,
} from 'lucide-react';
import type { AssetEntry } from '@sedge/shared-types';
import { Button } from '../primitives/Button';
import { Badge, EmptyState, Input } from '../primitives/Input';
import { Dialog, DialogContent } from '../primitives/Overlay';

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

function formatBytes(bytes: number): string {
  if (bytes < 1024) return `${bytes} B`;
  if (bytes < 1024 * 1024) return `${(bytes / 1024).toFixed(1)} KB`;
  return `${(bytes / (1024 * 1024)).toFixed(2)} MB`;
}

function AssetThumbnail({
  asset,
  resolveAssetUrl,
}: {
  asset: AssetEntry;
  resolveAssetUrl: (assetPath: string) => Promise<string | null>;
}) {
  const [url, setUrl] = useState<string | null>(null);
  const isImage = asset.mimeType.startsWith('image/');

  useEffect(() => {
    if (!isImage) return;
    let cancelled = false;
    void resolveAssetUrl(asset.assetPath).then((res) => {
      if (!cancelled && res) setUrl(res);
    });
    return () => {
      cancelled = true;
    };
  }, [asset.assetPath, isImage, resolveAssetUrl]);

  if (!isImage || !url) {
    return (
      <div className="flex h-24 w-full items-center justify-center rounded-md bg-[var(--bg-muted)]/60 text-[var(--fg-muted)]">
        <FileImage className="h-7 w-7 opacity-60" />
      </div>
    );
  }

  return (
    <img
      src={url}
      alt={asset.fileName}
      className="h-24 w-full rounded-md border border-[var(--border-subtle)] bg-[var(--bg-app)] object-cover"
      loading="lazy"
    />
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
  const [search, setSearch] = useState('');
  const [onlyOrphans, setOnlyOrphans] = useState(mode === 'manager');
  const [selectedOrphans, setSelectedOrphans] = useState<Set<string>>(new Set());
  const [importing, setImporting] = useState(false);
  const [deleting, setDeleting] = useState(false);

  useEffect(() => {
    if (open) {
      setOnlyOrphans(false);
      setSelectedOrphans(new Set());
      void onRefresh();
    }
  }, [open, onRefresh]);

  const orphanCount = useMemo(() => assets.filter((a) => a.isOrphan).length, [assets]);

  const filteredAssets = useMemo(() => {
    const kw = search.trim().toLowerCase();
    return assets.filter((a) => {
      if (onlyOrphans && !a.isOrphan) return false;
      if (!kw) return true;
      return (
        a.fileName.toLowerCase().includes(kw) ||
        a.assetPath.toLowerCase().includes(kw) ||
        a.referencedBy.some((r) => r.toLowerCase().includes(kw))
      );
    });
  }, [assets, onlyOrphans, search]);

  const toggleSelect = (assetPath: string) => {
    setSelectedOrphans((prev) => {
      const next = new Set(prev);
      if (next.has(assetPath)) next.delete(assetPath);
      else next.add(assetPath);
      return next;
    });
  };

  const selectAllOrphans = () => {
    setSelectedOrphans(new Set(assets.filter((a) => a.isOrphan).map((a) => a.assetPath)));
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

  const handleConfirmDelete = async () => {
    if (selectedOrphans.size === 0) return;
    setDeleting(true);
    try {
      await onDeleteAssets(Array.from(selectedOrphans));
      setSelectedOrphans(new Set());
    } finally {
      setDeleting(false);
    }
  };

  return (
    <Dialog open={open} onOpenChange={onOpenChange}>
      <DialogContent
        title={mode === 'picker' ? '工作空间附件库（选择或导入图片）' : '附件管理与孤立资源清理'}
        description="所有图片与附件统一存放在工作空间 assets/ 目录，正文仅保存相对路径（绝不内联 Base64）。"
        className="max-w-3xl"
      >
        <div className="space-y-3">
          {/* 顶部检索与操作栏 */}
          <div className="flex flex-wrap items-center justify-between gap-2">
            <div className="relative min-w-[200px] flex-1">
              <Search className="pointer-events-none absolute left-2.5 top-2 h-3.5 w-3.5 text-[var(--fg-muted)]" />
              <Input
                value={search}
                onChange={(e) => setSearch(e.target.value)}
                placeholder="搜索附件文件名或引用文档…"
                className="pl-8"
              />
            </div>

            <div className="flex items-center gap-1.5">
              <Button
                variant={onlyOrphans ? 'primary' : 'secondary'}
                size="sm"
                onClick={() => setOnlyOrphans((v) => !v)}
              >
                <Sparkles className="h-3.5 w-3.5" />
                仅看未引用孤立附件 ({orphanCount})
              </Button>
              <Button
                variant="secondary"
                size="sm"
                disabled={importing}
                onClick={() => void handleImport()}
              >
                <Upload className="h-3.5 w-3.5" />
                {importing ? '导入中…' : '导入本地图片'}
              </Button>
            </div>
          </div>

          {/* 孤立附件批量清理操作条 */}
          {orphanCount > 0 && (
            <div className="flex items-center justify-between rounded-lg border border-[var(--border-subtle)] bg-[var(--bg-muted)]/45 px-3 py-2 text-xs">
              <div className="text-[var(--fg-secondary)]">
                检测到 <strong>{orphanCount}</strong> 个未被任何笔记引用的孤立附件（单次删除正文不会自动销毁附件，以保障撤销安全）。
              </div>
              <div className="flex shrink-0 items-center gap-1.5">
                <Button variant="ghost" size="xs" onClick={selectAllOrphans}>
                  <CheckSquare className="h-3 w-3" />
                  全选孤立项
                </Button>
                <Button
                  variant="danger"
                  size="xs"
                  disabled={selectedOrphans.size === 0 || deleting}
                  onClick={() => void handleConfirmDelete()}
                >
                  <Trash2 className="h-3 w-3" />
                  {deleting ? '清理中…' : `确认清理 (${selectedOrphans.size})`}
                </Button>
              </div>
            </div>
          )}

          {/* 附件网格列表 */}
          <div className="sedge-scroll max-h-[380px] overflow-y-auto pr-1">
            {loading ? (
              <div className="py-12 text-center text-xs text-[var(--fg-muted)]">
                正在扫描工作空间 assets/ 目录…
              </div>
            ) : filteredAssets.length === 0 ? (
              <EmptyState
                className="py-10"
                icon={<FolderOpen className="h-8 w-8 text-[var(--fg-muted)]" />}
                title={onlyOrphans ? '当前没有未引用的孤立附件' : '附件库为空'}
                description={
                  onlyOrphans
                    ? '所有本地附件均被至少一篇工作空间文档有效引用。'
                    : '点击右上角「导入本地图片」，或在编辑器中直接粘贴截图、拖入图片文件。'
                }
              />
            ) : (
              <div className="grid grid-cols-2 gap-3 sm:grid-cols-3">
                {filteredAssets.map((asset) => {
                  const isChecked = selectedOrphans.has(asset.assetPath);
                  return (
                    <div
                      key={asset.assetPath}
                      className={`group flex flex-col rounded-lg border p-2 transition-colors ${
                        isChecked
                          ? 'border-[var(--danger)] bg-[var(--danger-soft)]/30'
                          : 'border-[var(--border-subtle)] bg-[var(--bg-surface)] hover:border-[var(--border-default)]'
                      }`}
                    >
                      <AssetThumbnail asset={asset} resolveAssetUrl={resolveAssetUrl} />
                      <div className="mt-2 min-w-0">
                        <div
                          className="truncate text-xs font-medium text-[var(--fg-primary)]"
                          title={asset.fileName}
                        >
                          {asset.fileName}
                        </div>
                        <div className="mt-0.5 flex items-center justify-between text-[10.5px] text-[var(--fg-muted)]">
                          <span>{formatBytes(asset.sizeBytes)}</span>
                          {asset.isOrphan ? (
                            <Badge tone="warning">未引用</Badge>
                          ) : (
                            <Badge tone="success">引用 {asset.referencedBy.length} 处</Badge>
                          )}
                        </div>
                      </div>

                      <div className="mt-2 flex items-center justify-between gap-1 pt-1 border-t border-[var(--border-subtle)]">
                        {mode === 'picker' && onSelectAsset ? (
                          <Button
                            variant="primary"
                            size="xs"
                            className="flex-1"
                            onClick={() => {
                              onSelectAsset(asset);
                              onOpenChange(false);
                            }}
                          >
                            插入文档
                          </Button>
                        ) : (
                          <span
                            className="truncate text-[10.5px] text-[var(--fg-muted)]"
                            title={asset.referencedBy.join(', ')}
                          >
                            {asset.referencedBy[0] ?? '无引用文档'}
                          </span>
                        )}

                        {asset.isOrphan && (
                          <label className="inline-flex items-center gap-1 text-[11px] text-[var(--fg-secondary)] cursor-pointer">
                            <input
                              type="checkbox"
                              checked={isChecked}
                              onChange={() => toggleSelect(asset.assetPath)}
                            />
                            清理
                          </label>
                        )}
                      </div>
                    </div>
                  );
                })}
              </div>
            )}
          </div>
        </div>
      </DialogContent>
    </Dialog>
  );
}
