import React from 'react';
import ReactDOM from 'react-dom/client';
import { invoke } from '@tauri-apps/api/core';
import { registerNativeClipboardAdapter } from '@sedge/core';
import { I18nProvider } from '@sedge/i18n';
import { isTauriRuntime } from './platform/tauri-adapter';
import './index.css';
import { App } from './App';

if (isTauriRuntime()) {
  registerNativeClipboardAdapter({
    readText: () => invoke<string>('clipboard_read_text'),
    readRich: async () => {
      const payload = await invoke<{
        text?: string | null;
        html?: string | null;
        imagePngBase64?: string | null;
        filePaths?: string[] | null;
      }>('clipboard_read_rich');
      const imageFiles: File[] = [];
      if (payload.imagePngBase64) {
        const binary = atob(payload.imagePngBase64);
        const bytes = new Uint8Array(binary.length);
        for (let i = 0; i < binary.length; i += 1) {
          bytes[i] = binary.charCodeAt(i);
        }
        imageFiles.push(new File([bytes], `pasted-${Date.now()}.png`, { type: 'image/png' }));
      }
      const filePaths =
        payload.filePaths && payload.filePaths.length > 0 ? payload.filePaths : undefined;
      return {
        text: payload.text ?? undefined,
        html: payload.html ?? undefined,
        imageFiles: imageFiles.length > 0 ? imageFiles : undefined,
        filePaths,
      };
    },
    writeText: (text: string) => invoke<void>('clipboard_write_text', { text }),
  });
}

ReactDOM.createRoot(document.getElementById('root')!).render(
  <React.StrictMode>
    <I18nProvider>
      <App />
    </I18nProvider>
  </React.StrictMode>
);
