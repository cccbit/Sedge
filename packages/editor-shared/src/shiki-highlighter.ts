import type { HighlighterCore, LanguageRegistration } from 'shiki/core';

type LangLoader = () => Promise<{ default: LanguageRegistration[] }>;

const LANG_LOADERS: Record<string, LangLoader> = {
  typescript: () => import('shiki/langs/typescript.mjs'),
  javascript: () => import('shiki/langs/javascript.mjs'),
  tsx: () => import('shiki/langs/tsx.mjs'),
  jsx: () => import('shiki/langs/jsx.mjs'),
  rust: () => import('shiki/langs/rust.mjs'),
  python: () => import('shiki/langs/python.mjs'),
  json: () => import('shiki/langs/json.mjs'),
  bash: () => import('shiki/langs/bash.mjs'),
  powershell: () => import('shiki/langs/powershell.mjs'),
  sql: () => import('shiki/langs/sql.mjs'),
  css: () => import('shiki/langs/css.mjs'),
  html: () => import('shiki/langs/html.mjs'),
  markdown: () => import('shiki/langs/markdown.mjs'),
  yaml: () => import('shiki/langs/yaml.mjs'),
  go: () => import('shiki/langs/go.mjs'),
  java: () => import('shiki/langs/java.mjs'),
  c: () => import('shiki/langs/c.mjs'),
  cpp: () => import('shiki/langs/cpp.mjs'),
  diff: () => import('shiki/langs/diff.mjs'),
  toml: () => import('shiki/langs/toml.mjs'),
};

const LANG_ALIAS: Record<string, string> = {
  ts: 'typescript',
  js: 'javascript',
  rs: 'rust',
  py: 'python',
  sh: 'bash',
  shell: 'bash',
  zsh: 'bash',
  ps1: 'powershell',
  ps: 'powershell',
  md: 'markdown',
  yml: 'yaml',
  htm: 'html',
  cc: 'cpp',
  cxx: 'cpp',
  'c++': 'cpp',
  golang: 'go',
};

let highlighterPromise: Promise<HighlighterCore> | null = null;
const loadedLangs = new Set<string>();
const pendingLangLoads = new Map<string, Promise<void>>();

const HIGHLIGHT_CACHE_MAX = 200;
const HIGHLIGHT_CACHE_MAX_CODE_LEN = 20 * 1024;
const highlightLruCache = new Map<string, string>();

function getCachedHighlight(key: string): string | undefined {
  const hit = highlightLruCache.get(key);
  if (hit !== undefined) {
    highlightLruCache.delete(key);
    highlightLruCache.set(key, hit);
  }
  return hit;
}

function setCachedHighlight(key: string, html: string): void {
  if (highlightLruCache.has(key)) {
    highlightLruCache.delete(key);
  } else if (highlightLruCache.size >= HIGHLIGHT_CACHE_MAX) {
    const oldestKey = highlightLruCache.keys().next().value;
    if (oldestKey !== undefined) {
      highlightLruCache.delete(oldestKey);
    }
  }
  highlightLruCache.set(key, html);
}

async function getHighlighterInstance(): Promise<HighlighterCore> {
  if (!highlighterPromise) {
    highlighterPromise = Promise.all([
      import('shiki/core'),
      import('shiki/engine/javascript'),
      import('shiki/themes/github-light.mjs'),
      import('shiki/themes/github-dark.mjs'),
    ])
      .then(([{ createHighlighterCore }, { createJavaScriptRegexEngine }, githubLight, githubDark]) =>
        createHighlighterCore({
          themes: [githubLight.default, githubDark.default],
          langs: [],
          engine: createJavaScriptRegexEngine(),
        })
      )
      .catch((err) => {
        highlighterPromise = null;
        throw err;
      });
  }
  return highlighterPromise;
}

async function ensureLanguageLoaded(highlighter: HighlighterCore, lang: string): Promise<void> {
  if (loadedLangs.has(lang)) return;
  let inflight = pendingLangLoads.get(lang);
  if (!inflight) {
    const loader = LANG_LOADERS[lang];
    if (!loader) return;
    inflight = loader()
      .then((mod) => highlighter.loadLanguage(mod.default))
      .then(() => {
        loadedLangs.add(lang);
      })
      .finally(() => {
        pendingLangLoads.delete(lang);
      });
    pendingLangLoads.set(lang, inflight);
  }
  await inflight;
}

/**
 * 全仓唯一 Shiki 代码高亮单例服务（按需动态加载语言包，供富文档、Markdown 预览与导出复用）
 */
export async function highlightCodeWithShiki(
  code: string,
  rawLang: string,
  colorScheme: 'light' | 'dark'
): Promise<string | null> {
  const normalized = rawLang.trim().toLowerCase();
  if (!normalized) return null;
  const lang = LANG_ALIAS[normalized] ?? normalized;
  if (!(lang in LANG_LOADERS)) return null;

  const canCache = code.length <= HIGHLIGHT_CACHE_MAX_CODE_LEN;
  const cacheKey = canCache ? `${colorScheme}\0${lang}\0${code}` : '';
  if (canCache) {
    const cached = getCachedHighlight(cacheKey);
    if (cached !== undefined) return cached;
  }

  try {
    const highlighter = await getHighlighterInstance();
    await ensureLanguageLoaded(highlighter, lang);
    const html = highlighter.codeToHtml(code, {
      lang,
      theme: colorScheme === 'dark' ? 'github-dark' : 'github-light',
    });
    if (canCache) {
      setCachedHighlight(cacheKey, html);
    }
    return html;
  } catch {
    return null;
  }
}
