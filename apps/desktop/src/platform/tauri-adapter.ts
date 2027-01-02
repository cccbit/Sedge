import { convertFileSrc, invoke } from '@tauri-apps/api/core';
import { listen } from '@tauri-apps/api/event';
import { getCurrentWindow } from '@tauri-apps/api/window';
import { open as openDialog, save as saveDialog } from '@tauri-apps/plugin-dialog';
import { t } from '@sedge/i18n';
import type {
  AssetEntry,
  BacklinkItem,
  CreateDocumentRequest,
  DocumentMetadataStore,
  DocumentThemeDefinition,
  ExternalChangeEvent,
  IndexStatus,
  PickedLocalAsset,
  PlatformAdapter,
  RenameOrMoveResult,
  SaveAssetRequest,
  SaveAssetResult,
  SearchQuery,
  SearchResultItem,
  SnapshotEntry,
  TrashItem,
  WorkspaceConfig,
  WorkspaceInfo,
  WorkspaceNode,
  ZipBackupResult,
  ZipRestoreValidation,
} from '@sedge/shared-types';

export function isTauriRuntime(): boolean {
  return typeof window !== 'undefined' && '__TAURI_INTERNALS__' in window;
}

export async function getWindowFullscreen(): Promise<boolean> {
  if (isTauriRuntime()) {
    try {
      return await getCurrentWindow().isFullscreen();
    } catch {
      return false;
    }
  }
  return typeof document !== 'undefined' && Boolean(document.fullscreenElement);
}

export async function setWindowFullscreen(fullscreen: boolean): Promise<void> {
  if (isTauriRuntime()) {
    await getCurrentWindow().setFullscreen(fullscreen);
    return;
  }
  if (typeof document === 'undefined') return;
  if (fullscreen) {
    if (!document.fullscreenElement) {
      await document.documentElement.requestFullscreen?.();
    }
  } else if (document.fullscreenElement) {
    await document.exitFullscreen?.();
  }
}

export interface DocVersionEntry {
  readonly id: string;
  readonly createdAtMs: number;
  readonly reason: string;
  readonly source: string;
  readonly sizeBytes: number;
  readonly contentHash: string;
}

export async function saveDocVersion(params: {
  rootPath: string;
  relativePath: string;
  content: string;
  reason?: string;
  source?: 'auto' | 'manual' | 'restore';
  force?: boolean;
  maxVersions?: number;
}): Promise<DocVersionEntry | null> {
  if (!isTauriRuntime()) return null;
  return invoke<DocVersionEntry>('save_doc_version', {
    rootPath: params.rootPath,
    relativePath: params.relativePath,
    content: params.content,
    reason: params.reason,
    source: params.source,
    force: params.force ?? false,
    maxVersions: params.maxVersions,
  });
}

export async function clearAllDocVersions(rootPath: string): Promise<number> {
  if (!isTauriRuntime()) return 0;
  return invoke<number>('clear_all_doc_versions', { rootPath });
}

export async function listDocVersions(
  rootPath: string,
  relativePath: string
): Promise<DocVersionEntry[]> {
  if (!isTauriRuntime()) return [];
  return invoke<DocVersionEntry[]>('list_doc_versions', { rootPath, relativePath });
}

export async function readDocVersion(
  rootPath: string,
  relativePath: string,
  versionId: string
): Promise<string> {
  return invoke<string>('read_doc_version', { rootPath, relativePath, versionId });
}

export async function deleteDocVersion(
  rootPath: string,
  relativePath: string,
  versionId: string
): Promise<void> {
  await invoke<void>('delete_doc_version', { rootPath, relativePath, versionId });
}

export async function revealNodeInExplorer(rootPath: string, relativePath: string): Promise<void> {
  await invoke<void>('reveal_in_explorer', { rootPath, relativePath });
}

export async function openExportedFile(filePath: string): Promise<void> {
  await invoke<void>('open_exported_file', { filePath });
}

export async function revealExportedFile(filePath: string): Promise<void> {
  await invoke<void>('reveal_exported_file', { filePath });
}

export async function openAssetWithDefaultApp(rootPath: string, relativePath: string): Promise<void> {
  await invoke<void>('open_asset_with_default_app', { rootPath, relativePath });
}

export async function pickSaveZipDialog(defaultFileName: string): Promise<string | null> {
  const selected = await saveDialog({
    title: t('shell:nativeDialog.exportZipTitle'),
    defaultPath: defaultFileName,
    filters: [{ name: t('shell:nativeDialog.filterZip'), extensions: ['zip'] }],
  });
  return typeof selected === 'string' ? selected : null;
}

export async function pickSavePdfDialog(defaultFileName: string): Promise<string | null> {
  const selected = await saveDialog({
    title: t('shell:nativeDialog.exportPdfTitle'),
    defaultPath: defaultFileName,
    filters: [{ name: t('shell:nativeDialog.filterPdf'), extensions: ['pdf'] }],
  });
  return typeof selected === 'string' ? selected : null;
}

export interface SystemPrinterInfo {
  readonly name: string;
  readonly isDefault: boolean;
}

export interface NativePrintOptions {
  readonly orientation?: 'portrait' | 'landscape';
  readonly pageWidth?: number;
  readonly pageHeight?: number;
  readonly scaleFactor?: number;
  readonly marginTop?: number;
  readonly marginBottom?: number;
  readonly marginLeft?: number;
  readonly marginRight?: number;
  readonly pageRanges?: string;
  readonly shouldPrintBackgrounds?: boolean;
  readonly shouldPrintHeaderAndFooter?: boolean;
  readonly printerName?: string;
}

export async function exportCurrentPageToPdf(targetPath: string): Promise<string> {
  return invoke<string>('export_current_page_to_pdf', { targetPath });
}

export async function listSystemPrinters(): Promise<SystemPrinterInfo[]> {
  if (!isTauriRuntime()) return [];
  return invoke<SystemPrinterInfo[]>('list_system_printers');
}

export async function preparePrintWorkerContent(params: {
  title: string;
  css: string;
  bodyHtml: string;
  stylesheetHrefs: string[];
}): Promise<void> {
  if (!isTauriRuntime()) return;
  return invoke<void>('prepare_print_worker_content', params);
}

export async function closePrintWorker(): Promise<void> {
  if (!isTauriRuntime()) return;
  return invoke<void>('close_print_worker');
}

export async function renderPrintPreviewPdf(options: NativePrintOptions): Promise<string> {
  return invoke<string>('render_print_preview_pdf', { options });
}

export async function exportCurrentPageToPdfWithOptions(
  targetPath: string,
  options?: NativePrintOptions
): Promise<string> {
  return invoke<string>('export_current_page_to_pdf_with_options', {
    targetPath,
    options: options ?? null,
  });
}

export async function printCurrentPageToPrinter(options: NativePrintOptions): Promise<void> {
  return invoke<void>('print_current_page_to_printer', { options });
}

export async function showSystemPrintDialog(): Promise<void> {
  return invoke<void>('show_system_print_dialog');
}

export async function writeExportedPdfBytes(
  targetPath: string,
  bytesBase64: string
): Promise<string> {
  return invoke<string>('write_exported_binary_file', {
    targetPath,
    bytesBase64,
  });
}

export async function exportMarkdownWithDialog(
  defaultFileName: string,
  content: string,
  onSaveStarted?: (selectedPath: string) => void
): Promise<string | null> {
  const selected = await saveDialog({
    title: t('shell:nativeDialog.exportMarkdownTitle'),
    defaultPath: defaultFileName,
    filters: [{ name: t('shell:nativeDialog.filterMarkdown'), extensions: ['md'] }],
  });
  if (typeof selected !== 'string' || !selected) return null;
  onSaveStarted?.(selected);
  return invoke<string>('write_exported_text_file', {
    targetPath: selected,
    content,
  });
}

export async function exportMarkdownWithAssetsDialog(
  rootPath: string,
  defaultFileName: string,
  content: string,
  assetSubPaths: string[],
  onSaveStarted?: (selectedPath: string) => void
): Promise<string | null> {
  const selected = await saveDialog({
    title: t('shell:nativeDialog.exportMarkdownTitle'),
    defaultPath: defaultFileName,
    filters: [{ name: t('shell:nativeDialog.filterMarkdown'), extensions: ['md'] }],
  });
  if (typeof selected !== 'string' || !selected) return null;
  onSaveStarted?.(selected);
  return invoke<string>('export_markdown_with_assets', {
    rootPath,
    targetPath: selected,
    content,
    assetSubPaths,
  });
}

export async function exportWordWithDialog(
  defaultFileName: string,
  wordHtmlContent: string,
  onSaveStarted?: (selectedPath: string) => void
): Promise<string | null> {
  const selected = await saveDialog({
    title: t('shell:nativeDialog.exportWordTitle'),
    defaultPath: defaultFileName,
    filters: [{ name: t('shell:nativeDialog.filterWord'), extensions: ['doc'] }],
  });
  if (typeof selected !== 'string' || !selected) return null;
  onSaveStarted?.(selected);
  return invoke<string>('write_exported_text_file', {
    targetPath: selected,
    content: wordHtmlContent,
  });
}

export async function exportCsvWithDialog(
  defaultFileName: string,
  content: string,
  onSaveStarted?: (selectedPath: string) => void
): Promise<string | null> {
  const selected = await saveDialog({
    title: t('shell:nativeDialog.exportCsvTitle'),
    defaultPath: defaultFileName,
    filters: [{ name: t('shell:nativeDialog.filterCsv'), extensions: ['csv'] }],
  });
  if (typeof selected !== 'string' || !selected) return null;
  onSaveStarted?.(selected);
  return invoke<string>('write_exported_text_file', {
    targetPath: selected,
    content,
  });
}

export async function exportMindmapWithDialog(
  defaultFileName: string,
  ext: 'opml' | 'md',
  content: string,
  onSaveStarted?: (selectedPath: string) => void
): Promise<string | null> {
  const selected = await saveDialog({
    title:
      ext === 'opml'
        ? t('shell:nativeDialog.exportOpmlTitle')
        : t('shell:nativeDialog.exportMindmapMdTitle'),
    defaultPath: defaultFileName,
    filters: [
      ext === 'opml'
        ? { name: t('shell:nativeDialog.filterOpml'), extensions: ['opml'] }
        : { name: t('shell:nativeDialog.filterMarkdown'), extensions: ['md'] },
    ],
  });
  if (typeof selected !== 'string' || !selected) return null;
  onSaveStarted?.(selected);
  return invoke<string>('write_exported_text_file', {
    targetPath: selected,
    content,
  });
}

export async function exportBoardSvgWithDialog(
  defaultFileName: string,
  content: string,
  onSaveStarted?: (selectedPath: string) => void
): Promise<string | null> {
  const selected = await saveDialog({
    title: t('shell:nativeDialog.exportBoardSvgTitle'),
    defaultPath: defaultFileName,
    filters: [{ name: t('shell:nativeDialog.filterSvg'), extensions: ['svg'] }],
  });
  if (typeof selected !== 'string' || !selected) return null;
  onSaveStarted?.(selected);
  return invoke<string>('write_exported_text_file', {
    targetPath: selected,
    content,
  });
}

export async function exportBoardBinaryWithDialog(
  defaultFileName: string,
  ext: 'png' | 'pdf',
  bytesBase64: string,
  onSaveStarted?: (selectedPath: string) => void
): Promise<string | null> {
  const selected = await saveDialog({
    title:
      ext === 'pdf'
        ? t('shell:nativeDialog.exportBoardPdfTitle')
        : t('shell:nativeDialog.exportBoardPngTitle'),
    defaultPath: defaultFileName,
    filters: [
      ext === 'pdf'
        ? { name: t('shell:nativeDialog.filterPdf'), extensions: ['pdf'] }
        : { name: t('shell:nativeDialog.filterPng'), extensions: ['png'] },
    ],
  });
  if (typeof selected !== 'string' || !selected) return null;
  onSaveStarted?.(selected);
  return invoke<string>('write_exported_binary_file', {
    targetPath: selected,
    bytesBase64,
  });
}

export async function setAppBehaviorSettings(settings: {
  closeBehavior: 'tray' | 'quit';
  startMinimizedToTray: boolean;
}): Promise<void> {
  await invoke<void>('set_app_behavior_settings', { settings });
}

export async function syncAppLocale(locale: string): Promise<void> {
  if (!isTauriRuntime()) return;
  try {
    await invoke<void>('set_app_locale', { locale });
  } catch {
    // 忽略旧版内核或非桌面宿主下的同步异常，不影响前端语言切换
  }
}

export async function getAutoLaunchEnabled(): Promise<boolean> {
  return invoke<boolean>('get_auto_launch_enabled');
}

export async function setAutoLaunchEnabled(enabled: boolean): Promise<void> {
  await invoke<void>('set_auto_launch_enabled', { enabled });
}

export async function listSystemFonts(): Promise<string[]> {
  if (!isTauriRuntime()) return [];
  try {
    return await invoke<string[]>('list_system_fonts');
  } catch {
    return [];
  }
}

function normalizeVaultCacheKey(rootPath: string): string {
  const normalized = rootPath.trim().replace(/\\/g, '/').replace(/\/+$/, '');
  return normalized.toLowerCase();
}

function normalizeLocalAssetRelPath(assetPath: string): string | null {
  const replaced = assetPath.trim().replace(/\\/g, '/');
  if (!replaced || replaced.includes('\0')) return null;
  const stripped = replaced.startsWith('.assets/')
    ? replaced.slice('.assets/'.length)
    : replaced.startsWith('assets/')
      ? replaced.slice('assets/'.length)
      : replaced;
  if (!stripped || stripped.startsWith('/')) return null;
  const parts: string[] = [];
  for (const seg of stripped.split('/')) {
    const clean = seg.trim();
    if (!clean || clean === '.') continue;
    if (clean === '..') return null;
    parts.push(clean);
  }
  return parts.length > 0 ? parts.join('/') : null;
}

export function createTauriPlatformAdapter(): PlatformAdapter {
  const vaultProtocolIdCache = new Map<string, string>();

  return {
    platformName: 'desktop-tauri',

    getDefaultWorkspacePath: () => invoke<string>('get_default_workspace_path'),

    openOrInitWorkspace: async (rootPath) => {
      const info = await invoke<WorkspaceInfo>('open_or_init_workspace', { rootPath });
      if (info.vaultProtocolId) {
        vaultProtocolIdCache.set(normalizeVaultCacheKey(rootPath), info.vaultProtocolId);
        if (info.rootPath) {
          vaultProtocolIdCache.set(normalizeVaultCacheKey(info.rootPath), info.vaultProtocolId);
        }
      }
      return info;
    },

    pickDirectoryDialog: async (title = t('shell:nativeDialog.pickWorkspaceTitle'), defaultPath) => {
      const selected = await openDialog({
        directory: true,
        multiple: false,
        title,
        ...(defaultPath ? { defaultPath } : {}),
      });
      return typeof selected === 'string' ? selected : null;
    },

    saveWorkspaceConfig: (rootPath, config: WorkspaceConfig) =>
      invoke<void>('save_workspace_config', { rootPath, config }),

    canRenameWorkspaceFolder: (rootPath) =>
      invoke<{ canRename: boolean; reason?: string | null }>('can_rename_workspace_folder', {
        rootPath,
      }),

    renameWorkspaceFolder: async (rootPath, newName) => {
      const nextPath = await invoke<string>('rename_workspace_folder', { rootPath, newName });
      vaultProtocolIdCache.delete(normalizeVaultCacheKey(rootPath));
      return nextPath;
    },

    listWorkspaceTree: (rootPath) =>
      invoke<WorkspaceNode[]>('list_workspace_tree', { rootPath }),

    readDocumentText: (rootPath, relativePath) =>
      invoke<string>('read_document_text', { rootPath, relativePath }),

    writeDocumentText: (rootPath, relativePath, content, expectedHash) =>
      invoke<{ updatedAtMs: number; contentHash?: string }>('write_document_text', {
        rootPath,
        relativePath,
        content,
        expectedHash: expectedHash ?? null,
      }),

    createFolder: (rootPath, parentFolderPath, folderName) =>
      invoke<WorkspaceNode>('create_folder', {
        rootPath,
        parentFolderPath,
        folderName,
      }),

    createDocument: (rootPath, request: CreateDocumentRequest) =>
      invoke<WorkspaceNode>('create_document', { rootPath, request }),

    renameOrMoveNode: (rootPath, oldRelativePath, newRelativePath) =>
      invoke<RenameOrMoveResult>('rename_or_move_node', {
        rootPath,
        oldRelativePath,
        newRelativePath,
      }),

    moveToTrash: (rootPath, relativePath) =>
      invoke<TrashItem>('move_to_trash', { rootPath, relativePath }),

    listTrash: (rootPath) => invoke<TrashItem[]>('list_trash', { rootPath }),

    restoreFromTrash: (rootPath, trashId) =>
      invoke<string>('restore_from_trash', { rootPath, trashId }),

    permanentlyDeleteTrashItem: (rootPath, trashId) =>
      invoke<void>('permanently_delete_trash_item', { rootPath, trashId }),

    readDocumentMetadataStore: (rootPath) =>
      invoke<DocumentMetadataStore>('read_document_metadata_store', { rootPath }),

    saveDocumentMetadataStore: (rootPath, store) =>
      invoke<void>('save_document_metadata_store', { rootPath, store }),

    listCustomDocumentThemes: (rootPath) =>
      invoke<DocumentThemeDefinition[]>('list_custom_document_themes', { rootPath }),

    saveCustomDocumentTheme: (rootPath, theme) =>
      invoke<void>('save_custom_document_theme', { rootPath, theme }),

    deleteCustomDocumentTheme: (rootPath, themeId) =>
      invoke<void>('delete_custom_document_theme', { rootPath, themeId }),

    searchWorkspace: (rootPath, query: SearchQuery) =>
      invoke<SearchResultItem[]>('search_workspace', { rootPath, query }),

    getBacklinks: (rootPath, targetRelativePath) =>
      invoke<BacklinkItem[]>('get_backlinks', { rootPath, targetRelativePath }),

    getIndexStatus: (rootPath) => invoke<IndexStatus>('get_index_status', { rootPath }),

    rebuildSearchIndex: (rootPath) =>
      invoke<IndexStatus>('rebuild_search_index', { rootPath }),

    listDocumentIcons: (rootPath) =>
      invoke<Record<string, string>>('list_document_icons', { rootPath }),

    getDocumentPreviews: (rootPath, relativePaths) =>
      invoke<Record<string, string>>('get_document_previews', { rootPath, relativePaths }),

    listWorkspaceFileHashes: (rootPath) =>
      invoke<Record<string, string>>('list_workspace_file_hashes', { rootPath }),

    subscribeIndexStatus: async (_rootPath, onStatus) => {
      const unlisten = await listen<IndexStatus>('sedge://index-status', (event) => {
        onStatus(event.payload);
      });
      return () => {
        unlisten();
      };
    },

    saveAsset: (rootPath, request: SaveAssetRequest) =>
      invoke<SaveAssetResult>('save_asset', { rootPath, request }),

    readAssetDataUrl: (rootPath, assetPath) =>
      invoke<string>('read_asset_data_url', { rootPath, assetPath }),

    resolveAssetStreamUrl: async (rootPath, assetPath) => {
      const cacheKey = normalizeVaultCacheKey(rootPath);
      const cachedVaultId = vaultProtocolIdCache.get(cacheKey);
      const cleanRel = normalizeLocalAssetRelPath(assetPath);
      if (cachedVaultId && cleanRel) {
        return convertFileSrc(`${cachedVaultId}/${cleanRel}`, 'sedge-asset');
      }
      const token = await invoke<string>('resolve_asset_stream_token', {
        rootPath,
        assetPath,
      });
      if (!cachedVaultId) {
        const slashIdx = token.indexOf('/');
        if (slashIdx > 0) {
          vaultProtocolIdCache.set(cacheKey, token.slice(0, slashIdx));
        }
      }
      return convertFileSrc(token, 'sedge-asset');
    },

    checkAssetExists: (rootPath, assetPath) =>
      invoke<boolean>('check_asset_exists', { rootPath, assetPath }),

    listAssets: (rootPath) => invoke<AssetEntry[]>('list_assets', { rootPath }),

    deleteAssets: (rootPath, assetPaths) =>
      invoke<{ deletedCount: number }>('delete_assets', { rootPath, assetPaths }),

    pickAssetFilesDialog: async () =>
      invoke<PickedLocalAsset[]>('pick_and_read_asset_files'),

    pickAndImportAssetsDialog: (rootPath) =>
      invoke<SaveAssetResult[]>('pick_and_import_local_assets', { rootPath }),

    subscribeExternalChanges: async (_rootPath, onEvent) => {
      const [unlistenBatch, unlistenSingle] = await Promise.all([
        listen<ExternalChangeEvent[]>('sedge://external-changes', (event) => {
          if (Array.isArray(event.payload)) {
            for (const item of event.payload) {
              onEvent(item);
            }
          }
        }),
        listen<ExternalChangeEvent>('sedge://external-change', (event) => {
          onEvent(event.payload);
        }),
      ]);
      return () => {
        unlistenBatch();
        unlistenSingle();
      };
    },

    createSnapshot: (rootPath, reason) =>
      invoke<SnapshotEntry>('create_snapshot', { rootPath, reason }),

    listSnapshots: (rootPath) => invoke<SnapshotEntry[]>('list_snapshots', { rootPath }),

    restoreSnapshot: (rootPath, snapshotId) =>
      invoke<{ restoredFiles: number }>('restore_snapshot', { rootPath, snapshotId }),

    deleteSnapshot: (rootPath, snapshotId) =>
      invoke<void>('delete_snapshot', { rootPath, snapshotId }),

    exportVaultZip: (rootPath, targetZipPath) =>
      invoke<ZipBackupResult>('export_vault_zip', { rootPath, targetZipPath }),

    validateAndRestoreVaultZip: (rootPath, zipPath, dryRun = false) =>
      invoke<ZipRestoreValidation>('validate_and_restore_vault_zip', {
        rootPath,
        zipPath,
        dryRun,
      }),

    windowControls: {
      minimize: async () => {
        await getCurrentWindow().minimize();
      },
      toggleMaximize: async () => {
        await getCurrentWindow().toggleMaximize();
      },
      close: async () => {
        await getCurrentWindow().close();
      },
      isMaximized: async () => {
        return getCurrentWindow().isMaximized();
      },
    },
  };
}
