import type { HighlighterCore, LanguageRegistration } from 'shiki/core';

type LangLoader = () => Promise<{ default: LanguageRegistration[] }>;

const LANG_LOADERS: Record<string, LangLoader> = {
  typescript: () => import('shiki/langs/typescript.mjs'),
  javascript: () => import('shiki/langs/javascript.mjs'),
  rust: () => import('shiki/langs/rust.mjs'),
  python: () => import('shiki/langs/python.mjs'),
  json: () => import('shiki/langs/json.mjs'),
  bash: () => import('shiki/langs/bash.mjs'),
  sql: () => import('shiki/langs/sql.mjs'),
  css: () => import('shiki/langs/css.mjs'),
  html: () => import('shiki/langs/html.mjs'),
  markdown: () => import('shiki/langs/markdown.mjs'),
};

let highlighterPromise: Promise<HighlighterCore> | null = null;
const loadedLangs = new Set<string>();
const pendingLangLoads = new Map<string, Promise<void>>();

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

export async function highlightRichCodeBlock(
  code: string,
  language: string,
  colorScheme: 'light' | 'dark'
): Promise<string | null> {
  const lang = language.trim().toLowerCase();
  if (!lang || !(lang in LANG_LOADERS)) return null;

  try {
    const highlighter = await getHighlighterInstance();
    if (!loadedLangs.has(lang)) {
      let inflight = pendingLangLoads.get(lang);
      if (!inflight) {
        inflight = LANG_LOADERS[lang]!()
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
    return highlighter.codeToHtml(code, {
      lang,
      theme: colorScheme === 'dark' ? 'github-dark' : 'github-light',
    });
  } catch {
    return null;
  }
}
