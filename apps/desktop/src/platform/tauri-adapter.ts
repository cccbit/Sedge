import { invoke } from '@tauri-apps/api/core';
import { listen } from '@tauri-apps/api/event';
import { getCurrentWindow } from '@tauri-apps/api/window';
import { open as openDialog, save as saveDialog } from '@tauri-apps/plugin-dialog';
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

export async function revealNodeInExplorer(rootPath: string, relativePath: string): Promise<void> {
  await invoke<void>('reveal_in_explorer', { rootPath, relativePath });
}

export async function pickSaveZipDialog(defaultFileName: string): Promise<string | null> {
  const selected = await saveDialog({
    title: '导出为压缩包',
    defaultPath: defaultFileName,
    filters: [{ name: 'ZIP 压缩包', extensions: ['zip'] }],
  });
  return typeof selected === 'string' ? selected : null;
}

export async function setAppBehaviorSettings(settings: {
  closeBehavior: 'tray' | 'quit';
  startMinimizedToTray: boolean;
}): Promise<void> {
  await invoke<void>('set_app_behavior_settings', { settings });
}

export async function getAutoLaunchEnabled(): Promise<boolean> {
  return invoke<boolean>('get_auto_launch_enabled');
}

export async function setAutoLaunchEnabled(enabled: boolean): Promise<void> {
  await invoke<void>('set_auto_launch_enabled', { enabled });
}

export function createTauriPlatformAdapter(): PlatformAdapter {
  return {
    platformName: 'desktop-tauri',

    getDefaultWorkspacePath: () => invoke<string>('get_default_workspace_path'),

    openOrInitWorkspace: (rootPath) =>
      invoke<WorkspaceInfo>('open_or_init_workspace', { rootPath }),

    pickDirectoryDialog: async (title = '选择 Sedge 知识库文件夹') => {
      const selected = await openDialog({
        directory: true,
        multiple: false,
        title,
      });
      return typeof selected === 'string' ? selected : null;
    },

    saveWorkspaceConfig: (rootPath, config: WorkspaceConfig) =>
      invoke<void>('save_workspace_config', { rootPath, config }),

    listWorkspaceTree: (rootPath) =>
      invoke<WorkspaceNode[]>('list_workspace_tree', { rootPath }),

    readDocumentText: (rootPath, relativePath) =>
      invoke<string>('read_document_text', { rootPath, relativePath }),

    writeDocumentText: (rootPath, relativePath, content) =>
      invoke<{ updatedAtMs: number }>('write_document_text', {
        rootPath,
        relativePath,
        content,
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

    saveAsset: (rootPath, request: SaveAssetRequest) =>
      invoke<SaveAssetResult>('save_asset', { rootPath, request }),

    readAssetDataUrl: (rootPath, assetPath) =>
      invoke<string>('read_asset_data_url', { rootPath, assetPath }),

    listAssets: (rootPath) => invoke<AssetEntry[]>('list_assets', { rootPath }),

    deleteAssets: (rootPath, assetPaths) =>
      invoke<{ deletedCount: number }>('delete_assets', { rootPath, assetPaths }),

    pickAssetFilesDialog: async () => {
      const selected = await openDialog({
        multiple: true,
        directory: false,
        title: '选择要导入工作空间的图片、视频或文件',
        filters: [
          {
            name: '所有文件',
            extensions: ['*'],
          },
          {
            name: '图片',
            extensions: ['png', 'jpg', 'jpeg', 'gif', 'webp', 'svg', 'avif', 'bmp'],
          },
          {
            name: '视频',
            extensions: ['mp4', 'webm', 'mov', 'mkv', 'm4v', 'ogv', 'avi'],
          },
          {
            name: '文档与压缩包',
            extensions: ['pdf', 'doc', 'docx', 'xls', 'xlsx', 'ppt', 'pptx', 'txt', 'md', 'csv', 'zip', '7z', 'rar'],
          },
        ],
      });
      if (!selected) return [];
      const paths = Array.isArray(selected) ? selected : [selected];
      const results: PickedLocalAsset[] = [];
      for (const filePath of paths) {
        if (typeof filePath === 'string') {
          results.push(await invoke<PickedLocalAsset>('read_local_file_as_asset', { filePath }));
        }
      }
      return results;
    },

    subscribeExternalChanges: async (_rootPath, onEvent) => {
      const unlisten = await listen<ExternalChangeEvent>(
        'sedge://external-change',
        (event) => {
          onEvent(event.payload);
        }
      );
      return () => {
        unlisten();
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
