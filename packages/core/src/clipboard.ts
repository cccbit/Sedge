export interface ClipboardRichContent {
  readonly text?: string;
  readonly html?: string;
  readonly imageFiles?: File[];
  /** 桌面端从系统文件管理器复制的本地文件路径列表 */
  readonly filePaths?: string[];
}

export interface NativeClipboardAdapter {
  readonly readText: () => Promise<string>;
  readonly readRich?: () => Promise<ClipboardRichContent>;
  readonly writeText?: (text: string) => Promise<void>;
}

let nativeClipboardAdapter: NativeClipboardAdapter | null = null;

/**
 * 注册桌面端原生系统剪贴板适配器（由 Tauri 宿主启动时注入）。
 * 注册后，所有编辑器模块优先走系统剪贴板，避免触发 WebView2 剪贴板权限弹窗。
 */
export function registerNativeClipboardAdapter(adapter: NativeClipboardAdapter | null): void {
  nativeClipboardAdapter = adapter;
}

/**
 * 是否已注册桌面端原生剪贴板适配器。
 */
export function hasNativeClipboardAdapter(): boolean {
  return nativeClipboardAdapter !== null;
}

interface BrowserClipboardItem {
  readonly types: readonly string[];
  getType(type: string): Promise<Blob>;
}

interface BrowserClipboard {
  readText?: () => Promise<string>;
  read?: () => Promise<readonly BrowserClipboardItem[]>;
  writeText?: (text: string) => Promise<void>;
}

function getBrowserClipboard(): BrowserClipboard | undefined {
  if (typeof navigator === 'undefined') return undefined;
  return (navigator as unknown as { clipboard?: BrowserClipboard }).clipboard;
}

/**
 * 统一读取纯文本剪贴板：桌面端走原生系统剪贴板，Web/移动端回退 navigator.clipboard。
 */
export async function readClipboardText(): Promise<string> {
  if (nativeClipboardAdapter) {
    return nativeClipboardAdapter.readText();
  }
  const clipboard = getBrowserClipboard();
  if (clipboard?.readText) {
    return clipboard.readText();
  }
  return '';
}

/**
 * 统一读取富文本/图片/本地文件/纯文本剪贴板：桌面端走原生系统剪贴板，Web/移动端回退 navigator.clipboard。
 */
export async function readClipboardRich(): Promise<ClipboardRichContent> {
  if (nativeClipboardAdapter?.readRich) {
    return nativeClipboardAdapter.readRich();
  }

  const imageFiles: File[] = [];
  let html = '';
  let text = '';

  const clipboard = getBrowserClipboard();
  if (clipboard) {
    if (typeof clipboard.read === 'function') {
      const items = await clipboard.read();
      for (const item of items) {
        const imageType = item.types.find((t: string) => t.startsWith('image/'));
        if (imageType) {
          const blob = await item.getType(imageType);
          const ext = imageType.split('/')[1]?.split(';')[0] || 'png';
          imageFiles.push(new File([blob], `pasted-${Date.now()}.${ext}`, { type: imageType }));
          continue;
        }
        if (!html && item.types.includes('text/html')) {
          const blob = await item.getType('text/html');
          html = await blob.text();
        }
        if (!text && item.types.includes('text/plain')) {
          const blob = await item.getType('text/plain');
          text = await blob.text();
        }
      }
      return {
        text: text || undefined,
        html: html || undefined,
        imageFiles: imageFiles.length > 0 ? imageFiles : undefined,
      };
    }

    if (typeof clipboard.readText === 'function') {
      text = await clipboard.readText();
      return { text: text || undefined };
    }
  }

  return {};
}

/**
 * 统一写入纯文本剪贴板：桌面端优先走原生系统剪贴板，Web/移动端回退 navigator.clipboard。
 */
export async function writeClipboardText(text: string): Promise<void> {
  if (nativeClipboardAdapter?.writeText) {
    await nativeClipboardAdapter.writeText(text);
    return;
  }
  const clipboard = getBrowserClipboard();
  if (clipboard?.writeText) {
    await clipboard.writeText(text);
  }
}
