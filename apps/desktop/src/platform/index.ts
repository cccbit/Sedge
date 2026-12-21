import type { PlatformAdapter } from '@sedge/shared-types';
import { createTauriPlatformAdapter, isTauriRuntime } from './tauri-adapter';
import { createWebPreviewPlatformAdapter } from './web-preview-adapter';

let cachedAdapter: PlatformAdapter | null = null;

export function getPlatformAdapter(): PlatformAdapter {
  if (!cachedAdapter) {
    cachedAdapter = isTauriRuntime()
      ? createTauriPlatformAdapter()
      : createWebPreviewPlatformAdapter();
  }
  return cachedAdapter;
}
