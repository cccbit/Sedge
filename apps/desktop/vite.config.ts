import { defineConfig } from 'vite';
import react from '@vitejs/plugin-react';
import tailwindcss from '@tailwindcss/vite';

function manualChunks(id: string): string | undefined {
  const normalized = id.replace(/\\/g, '/');
  if (!normalized.includes('/node_modules/')) return undefined;
  if (
    normalized.includes('/node_modules/react/') ||
    normalized.includes('/node_modules/react-dom/') ||
    normalized.includes('/node_modules/scheduler/')
  ) {
    return 'vendor-react';
  }
  if (
    normalized.includes('/node_modules/w3c-keyname/') ||
    normalized.includes('/node_modules/crelt/') ||
    normalized.includes('/node_modules/style-mod/') ||
    normalized.includes('/node_modules/orderedmap/') ||
    normalized.includes('/node_modules/rope-sequence/')
  ) {
    return 'vendor-editor-shared';
  }
  if (
    normalized.includes('/node_modules/@codemirror/state/') ||
    normalized.includes('/node_modules/@codemirror/view/') ||
    normalized.includes('/node_modules/@codemirror/language/') ||
    normalized.includes('/node_modules/@codemirror/commands/') ||
    normalized.includes('/node_modules/@codemirror/autocomplete/') ||
    normalized.includes('/node_modules/@codemirror/search/') ||
    normalized.includes('/node_modules/@codemirror/lang-markdown/') ||
    normalized.includes('/node_modules/@lezer/common/') ||
    normalized.includes('/node_modules/@lezer/highlight/') ||
    normalized.includes('/node_modules/@lezer/markdown/') ||
    normalized.includes('/node_modules/@lezer/lr/')
  ) {
    return 'vendor-codemirror';
  }
  if (
    normalized.includes('/node_modules/@tiptap/') ||
    normalized.includes('/node_modules/prosemirror-')
  ) {
    return 'vendor-tiptap';
  }
  if (
    normalized.includes('/node_modules/konva/') ||
    normalized.includes('/node_modules/react-konva/')
  ) {
    return 'vendor-konva';
  }
  if (
    normalized.includes('/node_modules/@xyflow/') ||
    normalized.includes('/node_modules/d3-')
  ) {
    return 'vendor-xyflow';
  }
  if (normalized.includes('/node_modules/katex/')) {
    return 'vendor-katex';
  }
  if (normalized.includes('/node_modules/lucide-react/')) {
    return 'vendor-icons';
  }
  return undefined;
}

export default defineConfig({
  plugins: [react(), tailwindcss()],
  clearScreen: false,
  envPrefix: ['VITE_', 'TAURI_ENV_*'],
  server: {
    port: 1420,
    strictPort: true,
    watch: {
      ignored: ['**/src-tauri/**'],
    },
  },
  build: {
    target: 'es2022',
    rollupOptions: {
      output: {
        manualChunks,
      },
    },
  },
});
