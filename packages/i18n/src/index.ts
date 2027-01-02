import React, { useSyncExternalStore } from 'react';
import i18next, { type i18n as I18nInstance } from 'i18next';
import { I18nextProvider, initReactI18next, useTranslation } from 'react-i18next';
import { zhCNResources } from './locales/zh-CN';
import { enUSResources } from './locales/en-US';
import { buildPseudoResourceTree, getPseudoExpansionFactor, toPseudoText } from './pseudo';

export { toPseudoText, getPseudoExpansionFactor };

/**
 * 内部持久化存储键名（永不本地化）
 */
export const LOCALE_STORAGE_KEY = 'sedge:locale-preference';

export type LocalePreference = 'system' | 'zh-CN' | 'en-US' | 'pseudo';
export type ResolvedLocale = 'zh-CN' | 'en-US' | 'pseudo';

export type I18nNamespace = keyof typeof zhCNResources;

export const I18N_NAMESPACES: readonly I18nNamespace[] = [
  'common',
  'core',
  'shell',
  'settings',
  'ui',
  'editor',
  'document',
  'markdown',
  'database',
  'board',
  'mindmap',
  'errors',
] as const;

export function isPseudoLocaleAvailable(): boolean {
  try {
    const metaEnv = (import.meta as unknown as { env?: { DEV?: boolean; MODE?: string } })?.env;
    if (metaEnv && typeof metaEnv.DEV === 'boolean') {
      return metaEnv.DEV || metaEnv.MODE === 'test';
    }
  } catch {
    // ignore
  }
  const proc = (globalThis as { process?: { env?: Record<string, string | undefined> } }).process;
  if (proc?.env) {
    return proc.env.NODE_ENV !== 'production';
  }
  return false;
}

export function detectSystemLocale(): 'zh-CN' | 'en-US' {
  if (typeof navigator !== 'undefined') {
    const candidates = [
      ...(Array.isArray(navigator.languages) ? navigator.languages : []),
      navigator.language,
    ].filter((v): v is string => typeof v === 'string' && v.length > 0);
    for (const raw of candidates) {
      const lower = raw.toLowerCase();
      if (lower.startsWith('zh')) return 'zh-CN';
      if (lower.startsWith('en')) return 'en-US';
    }
  }
  return 'zh-CN';
}

export function resolveLocale(preference: LocalePreference): ResolvedLocale {
  if (preference === 'system') {
    return detectSystemLocale();
  }
  if (preference === 'pseudo') {
    return isPseudoLocaleAvailable() ? 'pseudo' : detectSystemLocale();
  }
  if (preference === 'en-US' || preference === 'zh-CN') {
    return preference;
  }
  return detectSystemLocale();
}

export function loadLocalePreference(): LocalePreference {
  if (typeof window === 'undefined') return 'system';
  try {
    const raw = window.localStorage.getItem(LOCALE_STORAGE_KEY);
    if (raw === 'system' || raw === 'zh-CN' || raw === 'en-US') {
      return raw;
    }
    if (raw === 'pseudo' && isPseudoLocaleAvailable()) {
      return 'pseudo';
    }
  } catch {
    // ignore storage errors
  }
  return 'system';
}

function saveLocalePreference(pref: LocalePreference): void {
  if (typeof window === 'undefined') return;
  try {
    window.localStorage.setItem(LOCALE_STORAGE_KEY, pref);
  } catch {
    // ignore storage errors
  }
}

function applyDocumentLocale(resolved: ResolvedLocale): void {
  if (typeof document === 'undefined') return;
  const root = document.documentElement;
  // pseudo 映射到 BCP 47 私有扩展 en-XA，便于 CSS 按非 CJK 西文规则渲染
  root.lang = resolved === 'pseudo' ? 'en-XA' : resolved;
  root.dataset.locale = resolved;
}

const pseudoResources = buildPseudoResourceTree(enUSResources as unknown as Record<string, Record<string, string>>);

let currentPreference: LocalePreference = loadLocalePreference();
let currentResolvedLocale: ResolvedLocale = resolveLocale(currentPreference);
const listeners = new Set<() => void>();

function notifyListeners(): void {
  for (const listener of listeners) {
    listener();
  }
}

export const i18n: I18nInstance = i18next.createInstance();

void i18n.use(initReactI18next).init({
  lng: currentResolvedLocale,
  fallbackLng: {
    pseudo: ['en-US', 'zh-CN'],
    'en-US': ['zh-CN'],
    default: ['zh-CN'],
  },
  ns: [...I18N_NAMESPACES],
  defaultNS: 'common',
  resources: {
    'zh-CN': zhCNResources,
    'en-US': enUSResources,
    pseudo: pseudoResources,
  },
  interpolation: {
    escapeValue: false,
  },
  initImmediate: false,
  returnNull: false,
  returnEmptyString: false,
});

applyDocumentLocale(currentResolvedLocale);

export function getLocalePreference(): LocalePreference {
  return currentPreference;
}

export function getResolvedLocale(): ResolvedLocale {
  return currentResolvedLocale;
}

export function setLocalePreference(nextPreference: LocalePreference): ResolvedLocale {
  const normalized: LocalePreference =
    nextPreference === 'pseudo' && !isPseudoLocaleAvailable() ? 'system' : nextPreference;
  const nextResolved = resolveLocale(normalized);
  currentPreference = normalized;
  currentResolvedLocale = nextResolved;
  saveLocalePreference(normalized);
  applyDocumentLocale(nextResolved);
  if (i18n.language !== nextResolved) {
    void i18n.changeLanguage(nextResolved);
  }
  notifyListeners();
  return nextResolved;
}

function subscribeLocale(listener: () => void): () => void {
  listeners.add(listener);
  return () => {
    listeners.delete(listener);
  };
}

export function useLocale(): {
  preference: LocalePreference;
  resolvedLocale: ResolvedLocale;
  setLocalePreference: (next: LocalePreference) => ResolvedLocale;
  pseudoAvailable: boolean;
} {
  const preference = useSyncExternalStore(
    subscribeLocale,
    getLocalePreference,
    getLocalePreference
  );
  const resolvedLocale = useSyncExternalStore(
    subscribeLocale,
    getResolvedLocale,
    getResolvedLocale
  );
  return {
    preference,
    resolvedLocale,
    setLocalePreference,
    pseudoAvailable: isPseudoLocaleAvailable(),
  };
}

export function I18nProvider({ children }: { children: React.ReactNode }) {
  return React.createElement(I18nextProvider, { i18n }, children);
}

export { useTranslation };

export const t = i18n.t.bind(i18n);

/**
 * 获取供 Intl API 使用的安全 BCP 47 locale（pseudo 回退为 en-US）
 */
export function getIntlLocale(locale: ResolvedLocale = currentResolvedLocale): string {
  return locale === 'pseudo' ? 'en-US' : locale;
}

export function formatDate(
  value: Date | number | string,
  options?: Intl.DateTimeFormatOptions,
  locale?: ResolvedLocale
): string {
  const date = value instanceof Date ? value : new Date(value);
  if (Number.isNaN(date.getTime())) return '';
  return new Intl.DateTimeFormat(getIntlLocale(locale), options).format(date);
}

export function formatNumber(
  value: number,
  options?: Intl.NumberFormatOptions,
  locale?: ResolvedLocale
): string {
  return new Intl.NumberFormat(getIntlLocale(locale), options).format(value);
}

const BACKEND_ERROR_CODE_RE = /^\[SEDGE_ERR:([A-Z0-9_]+)\](?:\s*(.*))?$/s;

const BACKEND_ERROR_KEY_MAP: Readonly<Record<string, string>> = {
  PERMISSION_DENIED: 'errors:permissionDenied',
  DISK_FULL: 'errors:diskFull',
  FILE_BUSY: 'errors:fileBusy',
  NOT_FOUND: 'errors:notFound',
  ASSET_NOT_FOUND: 'errors:assetNotFound',
  ASSET_TOO_LARGE: 'errors:assetTooLarge',
  ASSET_INVALID_FILE: 'errors:assetInvalidFile',
  ASSET_READ_FAILED: 'errors:assetReadFailed',
  ASSET_COPY_FAILED: 'errors:assetCopyFailed',
  ASSET_DELETE_FAILED: 'errors:assetDeleteFailed',
  ASSET_DECODE_FAILED: 'errors:assetDecodeFailed',
  EXPORT_OPEN_NOT_ALLOWED: 'errors:exportOpenNotAllowed',
  INVALID_EXTERNAL_URL: 'errors:invalidExternalUrl',
  OPEN_FILE_FAILED: 'errors:openFileFailed',
  REVEAL_FILE_FAILED: 'errors:revealFileFailed',
  OPEN_EXTERNAL_FAILED: 'errors:openExternalFailed',
  CLIPBOARD_INIT_FAILED: 'errors:clipboardFailed',
  CLIPBOARD_READ_FAILED: 'errors:clipboardFailed',
  CLIPBOARD_WRITE_FAILED: 'errors:clipboardFailed',
  CONFIG_WRITE_FAILED: 'errors:configWriteFailed',
  WATCHER_INIT_FAILED: 'errors:watcherInitFailed',
  CONFLICT_DETECTED: 'errors:conflictDetected',
};

export interface ParsedBackendError {
  readonly code: string;
  readonly detail: string;
}

/**
 * 解析 Rust 后端返回的结构化错误码 `[SEDGE_ERR:CODE] detail`
 */
export function parseBackendErrorCode(raw: string): ParsedBackendError | null {
  const cleaned = raw.replace(/^Error:\s*/i, '').trim();
  const match = BACKEND_ERROR_CODE_RE.exec(cleaned);
  const code = match?.[1];
  if (!code) return null;
  return {
    code,
    detail: (match[2] ?? '').trim(),
  };
}

/**
 * 将后端结构化错误码或常见系统 I/O 错误转化为当前语言的友好文案
 */
export function formatBackendError(err: unknown, fallbackKey = 'errors:unknown'): string {
  const fallback = i18n.t(fallbackKey);
  const raw = err instanceof Error ? err.message : String(err ?? '');
  const trimmed = raw.replace(/^Error:\s*/i, '').trim();
  if (!trimmed) return fallback;

  const parsed = parseBackendErrorCode(trimmed);
  if (parsed) {
    const key = BACKEND_ERROR_KEY_MAP[parsed.code];
    if (key) {
      if (parsed.code === 'ASSET_NOT_FOUND') {
        return i18n.t(key, { target: parsed.detail || 'unknown' });
      }
      return i18n.t(key);
    }
  }

  const lower = trimmed.toLowerCase();
  if (
    lower.includes('permission') ||
    lower.includes('access is denied') ||
    lower.includes('eacces') ||
    lower.includes('eperm')
  ) {
    return i18n.t('errors:permissionDenied');
  }
  if (lower.includes('no space') || lower.includes('disk full') || lower.includes('enospc')) {
    return i18n.t('errors:diskFull');
  }
  if (lower.includes('being used') || lower.includes('busy') || lower.includes('ebusy')) {
    return i18n.t('errors:fileBusy');
  }
  if (lower.includes('not found') || lower.includes('enoent')) {
    return i18n.t('errors:notFound');
  }

  return trimmed;
}

export { zhCNResources, enUSResources };
