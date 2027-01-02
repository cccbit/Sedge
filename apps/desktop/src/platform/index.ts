import type { PlatformAdapter } from '@sedge/shared-types';
import { createTauriPlatformAdapter, isTauriRuntime } from './tauri-adapter';

let cachedAdapter: PlatformAdapter | null = null;
let webPreviewAdapterPromise: Promise<PlatformAdapter> | null = null;

function loadWebPreviewAdapter(): Promise<PlatformAdapter> {
  if (!webPreviewAdapterPromise) {
    webPreviewAdapterPromise = import('./web-preview-adapter').then((m) =>
      m.createWebPreviewPlatformAdapter()
    );
  }
  return webPreviewAdapterPromise;
}

function createLazyWebPreviewAdapter(): PlatformAdapter {
  return {
    platformName: 'web-preview',
    openOrInitWorkspace: async (...args) =>
      (await loadWebPreviewAdapter()).openOrInitWorkspace(...args),
    getDefaultWorkspacePath: async (...args) =>
      (await loadWebPreviewAdapter()).getDefaultWorkspacePath(...args),
    pickDirectoryDialog: async (...args) =>
      (await loadWebPreviewAdapter()).pickDirectoryDialog(...args),
    saveWorkspaceConfig: async (...args) =>
      (await loadWebPreviewAdapter()).saveWorkspaceConfig(...args),
    listWorkspaceTree: async (...args) =>
      (await loadWebPreviewAdapter()).listWorkspaceTree(...args),
    readDocumentText: async (...args) =>
      (await loadWebPreviewAdapter()).readDocumentText(...args),
    writeDocumentText: async (...args) =>
      (await loadWebPreviewAdapter()).writeDocumentText(...args),
    createFolder: async (...args) =>
      (await loadWebPreviewAdapter()).createFolder(...args),
    createDocument: async (...args) =>
      (await loadWebPreviewAdapter()).createDocument(...args),
    renameOrMoveNode: async (...args) =>
      (await loadWebPreviewAdapter()).renameOrMoveNode(...args),
    moveToTrash: async (...args) =>
      (await loadWebPreviewAdapter()).moveToTrash(...args),
    listTrash: async (...args) =>
      (await loadWebPreviewAdapter()).listTrash(...args),
    restoreFromTrash: async (...args) =>
      (await loadWebPreviewAdapter()).restoreFromTrash(...args),
    permanentlyDeleteTrashItem: async (...args) =>
      (await loadWebPreviewAdapter()).permanentlyDeleteTrashItem(...args),
    readDocumentMetadataStore: async (...args) =>
      (await loadWebPreviewAdapter()).readDocumentMetadataStore(...args),
    saveDocumentMetadataStore: async (...args) =>
      (await loadWebPreviewAdapter()).saveDocumentMetadataStore(...args),
    listCustomDocumentThemes: async (...args) =>
      (await loadWebPreviewAdapter()).listCustomDocumentThemes(...args),
    saveCustomDocumentTheme: async (...args) =>
      (await loadWebPreviewAdapter()).saveCustomDocumentTheme(...args),
    deleteCustomDocumentTheme: async (...args) =>
      (await loadWebPreviewAdapter()).deleteCustomDocumentTheme(...args),
    searchWorkspace: async (...args) =>
      (await loadWebPreviewAdapter()).searchWorkspace(...args),
    getBacklinks: async (...args) =>
      (await loadWebPreviewAdapter()).getBacklinks(...args),
    getIndexStatus: async (...args) =>
      (await loadWebPreviewAdapter()).getIndexStatus(...args),
    rebuildSearchIndex: async (...args) =>
      (await loadWebPreviewAdapter()).rebuildSearchIndex(...args),
    listDocumentIcons: async (...args) => {
      const adapter = await loadWebPreviewAdapter();
      return adapter.listDocumentIcons ? adapter.listDocumentIcons(...args) : {};
    },
    saveAsset: async (...args) =>
      (await loadWebPreviewAdapter()).saveAsset(...args),
    readAssetDataUrl: async (...args) =>
      (await loadWebPreviewAdapter()).readAssetDataUrl(...args),
    listAssets: async (...args) =>
      (await loadWebPreviewAdapter()).listAssets(...args),
    deleteAssets: async (...args) =>
      (await loadWebPreviewAdapter()).deleteAssets(...args),
    pickAssetFilesDialog: async (...args) =>
      (await loadWebPreviewAdapter()).pickAssetFilesDialog(...args),
    subscribeExternalChanges: async (...args) =>
      (await loadWebPreviewAdapter()).subscribeExternalChanges(...args),
    windowControls: {
      minimize: async () => {},
      toggleMaximize: async () => {},
      close: async () => {},
      isMaximized: async () => false,
    },
  };
}

export function getPlatformAdapter(): PlatformAdapter {
  if (!cachedAdapter) {
    cachedAdapter = isTauriRuntime()
      ? createTauriPlatformAdapter()
      : createLazyWebPreviewAdapter();
  }
  return cachedAdapter;
}
