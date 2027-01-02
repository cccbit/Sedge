import { t } from '@sedge/i18n';

export type DesktopOsFamily = 'windows' | 'macos' | 'linux';

/**
 * 检测当前运行环境的桌面操作系统类型。
 */
export function detectDesktopOs(): DesktopOsFamily {
  if (typeof navigator === 'undefined') return 'linux';
  const nav = navigator as Navigator & { userAgentData?: { platform?: string } };
  const raw = `${nav.userAgentData?.platform ?? ''} ${nav.platform ?? ''} ${nav.userAgent ?? ''}`.toLowerCase();
  if (raw.includes('mac') || raw.includes('darwin')) {
    return 'macos';
  }
  if (raw.includes('win')) {
    return 'windows';
  }
  return 'linux';
}

/**
 * 获取当前操作系统对应的「在系统文件管理器中显示」统一文案：
 * - Windows：在文件资源管理器中显示
 * - macOS：在访达中显示
 * - Linux：在文件管理器中显示
 */
export function getRevealInFileManagerLabel(os: DesktopOsFamily = detectDesktopOs()): string {
  if (os === 'windows') return t('core:platform.revealInFileManager.windows');
  if (os === 'macos') return t('core:platform.revealInFileManager.macos');
  return t('core:platform.revealInFileManager.linux');
}
