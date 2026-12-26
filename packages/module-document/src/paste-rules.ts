/**
 * 多来源外部剪贴板 HTML 识别与规范化规则库：
 * - Word 多级列表（mso-list）
 * - 飞书代码块语言 / 列表内标题 / ~x~ 下划线 / 表格 TSV
 * - Notion / Google Docs / Medium（<figure> + <figcaption>、inline div、等宽 span、零宽空格）
 * - DeepSeek / ChatGPT / Kimi（code_box 清洗、等宽 <pre>、拆表合并）
 * - VS Code / Cursor（white-space: pre + 等宽 div 代码块）
 * - 通用网页（公众号 / 知乎 / 博客 8 属性懒加载图片 + srcset）
 * - GitHub / Obsidian（.markdown-alert / [!NOTE] / ?? 提示块 + 图片 alt|width）
 * - 通用代码块语言映射与无语言普通 <pre> 降级
 */

export type CalloutColorKey = 'amber' | 'blue' | 'green' | 'red' | 'purple' | 'gray';

const CODE_LANG_ALIAS_MAP: Record<string, string> = {
  plaintext: 'plaintext',
  text: 'plaintext',
  txt: 'plaintext',
  plain: 'plaintext',
  '纯文本': 'plaintext',
  typescript: 'typescript',
  ts: 'typescript',
  javascript: 'javascript',
  js: 'javascript',
  mjs: 'javascript',
  cjs: 'javascript',
  tsx: 'tsx',
  jsx: 'jsx',
  python: 'python',
  py: 'python',
  python3: 'python',
  rust: 'rust',
  rs: 'rust',
  go: 'go',
  golang: 'go',
  java: 'java',
  c: 'c',
  cpp: 'cpp',
  'c++': 'cpp',
  cc: 'cpp',
  cxx: 'cpp',
  csharp: 'csharp',
  'c#': 'csharp',
  cs: 'csharp',
  sql: 'sql',
  mysql: 'sql',
  postgresql: 'sql',
  postgres: 'sql',
  sqlite: 'sql',
  json: 'json',
  jsonc: 'json',
  json5: 'json',
  html: 'html',
  htm: 'html',
  css: 'css',
  scss: 'scss',
  sass: 'scss',
  less: 'css',
  markdown: 'markdown',
  md: 'markdown',
  bash: 'bash',
  sh: 'bash',
  shell: 'bash',
  zsh: 'bash',
  console: 'bash',
  terminal: 'bash',
  powershell: 'powershell',
  ps1: 'powershell',
  ps: 'powershell',
  pwsh: 'powershell',
  yaml: 'yaml',
  yml: 'yaml',
  xml: 'xml',
  svg: 'xml',
  php: 'php',
  ruby: 'ruby',
  rb: 'ruby',
  swift: 'swift',
  kotlin: 'kotlin',
  kt: 'kotlin',
  dart: 'dart',
  dockerfile: 'dockerfile',
  docker: 'dockerfile',
};

/** 将各平台语言标识（含大小写、别名、前缀）归一化为 Sedge 代码块标准语言 ID */
export function normalizeCodeLanguage(raw: string | null | undefined): string {
  if (!raw) return '';
  const cleaned = raw
    .trim()
    .toLowerCase()
    .replace(/^(?:language-|lang-|highlight-source-|data-lark-language-|brush:)/, '')
    .trim();
  if (!cleaned) return '';
  return CODE_LANG_ALIAS_MAP[cleaned] ?? '';
}

const MONOSPACE_FONT_RE =
  /\b(?:monospace|ui-monospace|consolas|menlo|monaco|courier(?:\s+new)?|fira\s*code|jetbrains\s*mono|cascadia(?:\s+(?:code|mono))?|sf\s*mono|source\s*code\s*pro|ubuntu\s*mono|roboto\s*mono|dejavu\s*sans\s*mono|hack|inconsolata)\b/i;

function hasMonospaceStyle(el: Element): boolean {
  const style = el.getAttribute('style') ?? '';
  return MONOSPACE_FONT_RE.test(style);
}

function extractLanguageFromElement(el: Element | null): string {
  if (!el) return '';
  const directAttrs = [
    el.getAttribute('data-lark-language'),
    el.getAttribute('data-language'),
    el.getAttribute('data-lang'),
    el.getAttribute('lang'),
  ];
  for (const attr of directAttrs) {
    const lang = normalizeCodeLanguage(attr);
    if (lang) return lang;
  }
  const classList = (el.getAttribute('class') ?? '').split(/\s+/);
  for (const cls of classList) {
    if (
      cls.startsWith('language-') ||
      cls.startsWith('lang-') ||
      cls.startsWith('highlight-source-') ||
      cls.startsWith('data-lark-language-')
    ) {
      const lang = normalizeCodeLanguage(cls);
      if (lang) return lang;
    }
  }
  return '';
}

const AI_CODE_BUTTON_NOISE_RE =
  /^(?:复制|复制代码|已复制|运行|运行代码|执行|展开|收起|下载|换行|自动换行|编辑|copy|copy\s*code|copied|run|run\s*code|execute|download|wrap|edit|expand|collapse|preview|预览)$/i;

/**
 * 1. VS Code / Cursor：`white-space: pre` + 等宽字体的 `<div>` 代码框（每行一个 `<div>`）
 */
export function normalizeVsCodeEditorCode(doc: Document): void {
  const candidates = Array.from(doc.body.querySelectorAll('div[style]'));
  const outerBoxes = candidates.filter((el) => {
    const style = (el.getAttribute('style') ?? '').toLowerCase();
    if (!/white-space\s*:\s*pre(?:-wrap)?/i.test(style)) return false;
    if (!MONOSPACE_FONT_RE.test(style)) return false;
    if (el.closest('pre, code')) return false;
    return true;
  });

  const topBoxes = outerBoxes.filter(
    (el) => !outerBoxes.some((other) => other !== el && other.contains(el))
  );

  for (const box of topBoxes) {
    if (!box.parentElement) continue;
    const directDivs = Array.from(box.children).filter((c) => c.tagName === 'DIV');
    let codeText = '';
    if (directDivs.length > 0 && directDivs.length === box.children.length) {
      codeText = directDivs
        .map((lineDiv) => (lineDiv.textContent ?? '').replace(/\u00A0/g, ' ').replace(/\r?\n$/, ''))
        .join('\n');
    } else {
      codeText = (box.textContent ?? '').replace(/\u00A0/g, ' ');
    }
    if (!codeText.trim()) continue;
    const pre = doc.createElement('pre');
    const code = doc.createElement('code');
    const lang = extractLanguageFromElement(box);
    if (lang) code.className = `language-${lang}`;
    code.textContent = codeText;
    pre.appendChild(code);
    box.replaceWith(pre);
  }
}

/**
 * 2. DeepSeek / ChatGPT / Kimi `code_box()`：
 * - 识别「一个 `<pre>` + 旁边或内部少量语言标签与复制/运行按钮（≤ 40 字）」的整块，剥离按钮文字并提取语言名；
 * - 识别 DeepSeek 带等宽字体的 `<pre>` 为代码块。
 */
export function normalizeAiChatCodeBoxes(doc: Document): void {
  const pres = Array.from(doc.body.querySelectorAll('pre'));
  for (const pre of pres) {
    if (!pre.parentElement) continue;

    // 2a. ChatGPT 等将头部语言栏与复制按钮放在 <pre> 内部的情况
    const innerCode = pre.querySelector('code');
    if (innerCode && pre.children.length > 1) {
      let detectedLang = extractLanguageFromElement(innerCode) || extractLanguageFromElement(pre);
      const nonCodeEls = Array.from(pre.children).filter(
        (child) => child !== innerCode && !child.contains(innerCode)
      );
      const noiseText = nonCodeEls.map((el) => (el.textContent ?? '').trim()).join(' ').trim();
      if (nonCodeEls.length > 0 && noiseText.length <= 40) {
        if (!detectedLang) {
          for (const token of noiseText.split(/[\s|/·]+/)) {
            const lang = normalizeCodeLanguage(token);
            if (lang) {
              detectedLang = lang;
              break;
            }
          }
        }
        const cleanPre = doc.createElement('pre');
        const cleanCode = doc.createElement('code');
        if (detectedLang) cleanCode.className = `language-${detectedLang}`;
        cleanCode.textContent = innerCode.textContent ?? '';
        cleanPre.appendChild(cleanCode);
        pre.replaceWith(cleanPre);
        continue;
      }
    }

    // 2b. DeepSeek / Kimi / 博客将语言栏和复制按钮放在 <pre> 外层父容器的情况
    const parent = pre.parentElement;
    if (
      parent &&
      parent !== doc.body &&
      parent.tagName === 'DIV' &&
      parent.querySelectorAll('pre').length === 1
    ) {
      const siblingEls = Array.from(parent.children).filter(
        (child) => child !== pre && !child.contains(pre)
      );
      if (siblingEls.length > 0 && siblingEls.length <= 3) {
        const siblingText = siblingEls
          .map((el) => (el.textContent ?? '').trim())
          .join(' ')
          .trim();
        if (siblingText.length > 0 && siblingText.length <= 40) {
          const tokens = siblingText.split(/[\s|/·]+/).filter(Boolean);
          let detectedLang =
            extractLanguageFromElement(pre.querySelector('code')) ||
            extractLanguageFromElement(pre) ||
            extractLanguageFromElement(parent);
          let looksLikeCodeHeader = false;

          for (const tok of tokens) {
            if (AI_CODE_BUTTON_NOISE_RE.test(tok)) {
              looksLikeCodeHeader = true;
              continue;
            }
            const lang = normalizeCodeLanguage(tok);
            if (lang) {
              if (!detectedLang) detectedLang = lang;
              looksLikeCodeHeader = true;
            }
          }

          if (looksLikeCodeHeader) {
            const codeEl = pre.querySelector('code');
            const cleanPre = doc.createElement('pre');
            const cleanCode = doc.createElement('code');
            if (detectedLang) cleanCode.className = `language-${detectedLang}`;
            cleanCode.textContent = (codeEl ?? pre).textContent ?? '';
            cleanPre.appendChild(cleanCode);
            parent.replaceWith(cleanPre);
            continue;
          }
        }
      }
    }

    // 2c. DeepSeek `<pre style="font:13px Menlo...">` 等宽字体 <pre> 自动判为代码块
    if (!pre.querySelector('code') && hasMonospaceStyle(pre)) {
      const code = doc.createElement('code');
      const lang = extractLanguageFromElement(pre);
      if (lang) code.className = `language-${lang}`;
      code.textContent = pre.textContent ?? '';
      pre.textContent = '';
      pre.appendChild(code);
    }
  }
}

/**
 * 3. 通用代码块语言提取与普通 `<pre>` 降级：
 * - 统一把 `data-lark-language` / `language-*` / `lang-*` / `highlight-source-*` / `lang` 规整到 `<code class="language-xxx">`；
 * - 若 `<pre>` 既无明确语言标记、也不是全文包裹在 `<code>` 内、也不是等宽字体，则按保留换行的普通段落处理。
 */
export function normalizeGenericPreAndCodeLanguages(doc: Document): void {
  const pres = Array.from(doc.body.querySelectorAll('pre'));
  for (const pre of pres) {
    if (!pre.parentElement) continue;
    const codeEl = pre.querySelector('code');
    const lang =
      extractLanguageFromElement(codeEl) ||
      extractLanguageFromElement(pre) ||
      extractLanguageFromElement(pre.parentElement);

    const isWrappedInCode =
      Boolean(codeEl) &&
      (codeEl!.textContent ?? '').trim().length > 0 &&
      (codeEl!.textContent ?? '').trim() === (pre.textContent ?? '').trim();

    if (lang || isWrappedInCode || hasMonospaceStyle(pre)) {
      const targetCode = codeEl ?? doc.createElement('code');
      if (!codeEl) {
        targetCode.textContent = pre.textContent ?? '';
        pre.textContent = '';
        pre.appendChild(targetCode);
      }
      if (lang) {
        targetCode.className = `language-${lang}`;
      }
      continue;
    }

    // 普通预格式化文本：按保留换行的段落拆开，不误判为代码块
    const rawLines = (pre.textContent ?? '').replace(/\r\n?/g, '\n').split('\n');
    const frag = doc.createDocumentFragment();
    for (const line of rawLines) {
      const p = doc.createElement('p');
      p.textContent = line;
      frag.appendChild(p);
    }
    pre.replaceWith(frag);
  }
}

/**
 * 4. 通用网页懒加载图片修复（公众号 / 知乎 / 博客）与 `<figure>` + `<figcaption>` 转换
 */
const LAZY_IMAGE_ATTRS = [
  'data-src',
  'data-original',
  'data-actualsrc',
  'data-lazy-src',
  'data-echo',
  'data-lazyload',
  'data-url',
  'data-original-src',
] as const;

function isPlaceholderImageSrc(src: string): boolean {
  const s = src.trim().toLowerCase();
  if (!s) return true;
  if (s.startsWith('data:image/svg+xml') || s.startsWith('data:image/gif')) return true;
  if (s.startsWith('about:') || s === '#') return true;
  if (/(?:^|[/._-])(?:placeholder|blank|spacer|transparent|loading|pixel|1x1)(?:[._-]|$)/i.test(s)) {
    return true;
  }
  return false;
}

function pickLargestFromSrcset(srcset: string): string {
  const candidates = srcset
    .split(',')
    .map((part) => part.trim())
    .filter(Boolean)
    .map((entry) => {
      const pieces = entry.split(/\s+/);
      const url = pieces[0] ?? '';
      const descriptor = pieces[1] ?? '';
      let score = 1;
      const wMatch = /^(\d+(?:\.\d+)?)w$/i.exec(descriptor);
      const xMatch = /^(\d+(?:\.\d+)?)x$/i.exec(descriptor);
      if (wMatch) score = Number(wMatch[1]);
      else if (xMatch) score = Number(xMatch[1]) * 1000;
      return { url, score };
    })
    .filter((item) => item.url && !isPlaceholderImageSrc(item.url));

  if (candidates.length === 0) return '';
  candidates.sort((a, b) => b.score - a.score);
  return candidates[0]!.url;
}

export function pickBestImageSrc(img: Element): string {
  const rawSrc = (img.getAttribute('src') ?? '').trim();
  const srcIsPlaceholder = isPlaceholderImageSrc(rawSrc);

  for (const attr of LAZY_IMAGE_ATTRS) {
    const val = (img.getAttribute(attr) ?? '').trim();
    if (val && !isPlaceholderImageSrc(val)) {
      return val;
    }
  }

  const srcset = (img.getAttribute('srcset') ?? img.getAttribute('data-srcset') ?? '').trim();
  if (srcset) {
    const best = pickLargestFromSrcset(srcset);
    if (best) return best;
  }

  return srcIsPlaceholder ? '' : rawSrc;
}

function parseObsidianAltAndWidth(rawAlt: string): { caption: string; widthPercent: number | null } {
  const trimmed = rawAlt.trim();
  // Obsidian 语法：![说明|300](...) 或 ![300](...)
  const pipeMatch = /^(.*?)\|(\d{2,4})(?:x\d{2,4})?$/.exec(trimmed);
  if (pipeMatch) {
    const caption = (pipeMatch[1] ?? '').trim();
    const px = Number(pipeMatch[2]);
    const pct = Math.min(100, Math.max(20, Math.round((px / 760) * 100)));
    return { caption, widthPercent: pct };
  }
  return { caption: trimmed, widthPercent: null };
}

function buildSedgeImageFigure(
  doc: Document,
  assetUrl: string,
  caption: string,
  widthPercent: number | null
): HTMLElement {
  const figure = doc.createElement('figure');
  figure.setAttribute('data-sedge-image', '');
  figure.setAttribute('data-asset-path', assetUrl);
  if (caption) figure.setAttribute('data-caption', caption);
  if (widthPercent !== null) figure.setAttribute('data-width-percent', String(widthPercent));
  return figure;
}

export function normalizeLazyImagesAndFigures(doc: Document): void {
  // 先处理包含单张图片的 <figure> + <figcaption>
  const figures = Array.from(doc.body.querySelectorAll('figure:not([data-sedge-image])'));
  for (const fig of figures) {
    if (!fig.parentElement) continue;
    const imgs = Array.from(fig.querySelectorAll('img'));
    if (imgs.length !== 1) continue;
    const img = imgs[0]!;
    const bestSrc = pickBestImageSrc(img);
    if (!bestSrc) continue;
    const figcaptionText = (fig.querySelector('figcaption')?.textContent ?? '')
      .replace(/[\u200B\uFEFF]/g, '')
      .trim();
    const altParsed = parseObsidianAltAndWidth(img.getAttribute('alt') ?? '');
    const caption = figcaptionText || altParsed.caption;
    if (/^https?:\/\//i.test(bestSrc)) {
      fig.replaceWith(buildSedgeImageFigure(doc, bestSrc, caption, altParsed.widthPercent));
    } else {
      img.setAttribute('src', bestSrc);
    }
  }

  // 再处理剩余独立 <img>
  const imgs = Array.from(doc.body.querySelectorAll('img'));
  for (const img of imgs) {
    if (!img.parentElement || img.closest('[data-sedge-image]')) continue;
    const bestSrc = pickBestImageSrc(img);
    if (!bestSrc) continue;
    img.setAttribute('src', bestSrc);
    const altParsed = parseObsidianAltAndWidth(img.getAttribute('alt') ?? '');
    if (/^https?:\/\//i.test(bestSrc)) {
      // 若 img 独占一个段落或直接位于顶层块，转为 Sedge 图片块
      const parent = img.parentElement;
      const isSoleInBlock =
        parent &&
        (parent.tagName === 'P' || parent.tagName === 'DIV') &&
        parent !== doc.body &&
        (parent.textContent ?? '').replace(/[\u200B\uFEFF\s]/g, '').length === 0 &&
        parent.querySelectorAll('img').length === 1;
      const fig = buildSedgeImageFigure(doc, bestSrc, altParsed.caption, altParsed.widthPercent);
      if (isSoleInBlock) {
        parent.replaceWith(fig);
      } else {
        img.replaceWith(fig);
      }
    }
  }
}

/**
 * 5. GitHub `.markdown-alert` 与 Obsidian `[!NOTE]` / `??` 提示块识别
 */
function mapAlertKind(rawKind: string): { color: CalloutColorKey; emoji: string; defaultTitle: string } {
  switch (rawKind.trim().toUpperCase()) {
    case 'TIP':
    case 'HINT':
    case 'SUCCESS':
    case 'CHECK':
      return { color: 'green', emoji: '💡', defaultTitle: 'Tip' };
    case 'NOTE':
    case 'INFO':
    case 'ABSTRACT':
    case 'SUMMARY':
      return { color: 'blue', emoji: '📝', defaultTitle: 'Note' };
    case 'IMPORTANT':
    case 'EXAMPLE':
    case 'QUOTE':
      return { color: 'purple', emoji: '❗', defaultTitle: 'Important' };
    case 'WARNING':
    case 'ATTENTION':
    case 'QUESTION':
    case 'FAQ':
      return { color: 'amber', emoji: '⚠️', defaultTitle: 'Warning' };
    case 'CAUTION':
    case 'DANGER':
    case 'FAILURE':
    case 'BUG':
      return { color: 'red', emoji: '🚨', defaultTitle: 'Caution' };
    default:
      return { color: 'blue', emoji: '💡', defaultTitle: '' };
  }
}

export function normalizeMarkdownAlertsAndObsidianCallouts(doc: Document): void {
  // 5a. GitHub .markdown-alert
  const alerts = Array.from(doc.body.querySelectorAll('.markdown-alert'));
  for (const alert of alerts) {
    if (!alert.parentElement) continue;
    const cls = alert.className ?? '';
    const kindMatch = /markdown-alert-([a-z]+)/i.exec(cls);
    const mapped = mapAlertKind(kindMatch?.[1] ?? 'NOTE');

    const wrapper = doc.createElement('div');
    wrapper.setAttribute('data-sedge-highlight-block', '');
    wrapper.setAttribute('data-emoji', mapped.emoji);
    wrapper.setAttribute('data-color', mapped.color);

    for (const child of Array.from(alert.children)) {
      if (child.classList.contains('markdown-alert-title')) {
        const titleText = (child.textContent ?? '').trim();
        if (titleText) {
          const p = doc.createElement('p');
          const strong = doc.createElement('strong');
          strong.textContent = titleText;
          p.appendChild(strong);
          wrapper.appendChild(p);
        }
        continue;
      }
      wrapper.appendChild(child.cloneNode(true));
    }

    if (wrapper.children.length === 0) {
      const p = doc.createElement('p');
      p.textContent = (alert.textContent ?? '').trim();
      wrapper.appendChild(p);
    }
    alert.replaceWith(wrapper);
  }

  // 5b. Obsidian / GFM <blockquote> 首行 `[!NOTE] Title` 或 `[!TIP]+` / `[!WARNING]-` 或 `?? text`
  const quotes = Array.from(doc.body.querySelectorAll('blockquote:not([data-type="callout"])'));
  for (const quote of quotes) {
    if (!quote.parentElement) continue;
    const firstP = quote.querySelector(':scope > p');
    if (!firstP) continue;
    const firstText = (firstP.textContent ?? '').replace(/[\u200B\uFEFF]/g, '').trim();

    const obsidianMatch = /^\[!([A-Za-z]+)\]([+-])?(?:\s+(.*))?$/.exec(firstText);
    const questionMatch = !obsidianMatch ? /^\?\?\s+(.+)$/.exec(firstText) : null;
    if (!obsidianMatch && !questionMatch) continue;

    const mapped = obsidianMatch
      ? mapAlertKind(obsidianMatch[1] ?? 'NOTE')
      : mapAlertKind('QUESTION');

    const wrapper = doc.createElement('div');
    wrapper.setAttribute('data-sedge-highlight-block', '');
    wrapper.setAttribute('data-emoji', mapped.emoji);
    wrapper.setAttribute('data-color', mapped.color);

    const customTitle = obsidianMatch
      ? (obsidianMatch[3] ?? '').trim() || mapped.defaultTitle
      : (questionMatch?.[1] ?? '').trim();
    if (customTitle) {
      const titleP = doc.createElement('p');
      const strong = doc.createElement('strong');
      strong.textContent = customTitle;
      titleP.appendChild(strong);
      wrapper.appendChild(titleP);
    }

    const restChildren = Array.from(quote.children).slice(1);
    for (const child of restChildren) {
      wrapper.appendChild(child.cloneNode(true));
    }

    if (wrapper.children.length === 0) {
      const p = doc.createElement('p');
      p.textContent = customTitle;
      wrapper.appendChild(p);
    }
    quote.replaceWith(wrapper);
  }
}

/**
 * 6. Word 多级列表还原（`mso-list: l0 level2 lfo1` + `mso-list: Ignore`）
 */
export function classifyWordListMarker(markerRaw: string): 'ol' | 'ul' {
  const m = markerRaw.replace(/[\s\u00A0\u200B\uFEFF]+/g, '').trim();
  if (!m) return 'ul';
  // 有序列表特征：1. / 1) / (1) / a. / a) / A. / i. / IV. / 一、 / （一）
  if (
    /^(?:\(?\d+[.)、]?|\(?[a-zA-Z][.)]|(?=[ivxlcdmIVXLCDM]+)[ivxlcdmIVXLCDM]+[.)]|(?:\(|（)?[一二三四五六七八九十百千万]+[、.)）]?)$/.test(
      m
    )
  ) {
    // 单个字母 "o" 在 Word Symbol 字体中常代表空心圆点无序列表
    if (m === 'o') return 'ul';
    return 'ol';
  }
  return 'ul';
}

interface WordListEntry {
  readonly el: Element;
  readonly listId: string;
  readonly level: number;
  readonly kind: 'ol' | 'ul';
  readonly cleanedHtml: string;
}

function parseWordListParagraph(el: Element): WordListEntry | null {
  if (el.tagName !== 'P' && el.tagName !== 'DIV') return null;
  const style = el.getAttribute('style') ?? '';
  const msoMatch = /mso-list\s*:\s*l(\d+)\s+level(\d+)/i.exec(style);
  if (!msoMatch) return null;

  const listId = msoMatch[1]!;
  const level = Math.max(1, Number(msoMatch[2]) || 1);

  const clone = el.cloneNode(true) as HTMLElement;
  let markerText = '';
  const ignoreNodes = Array.from(clone.querySelectorAll('[style]')).filter((n) =>
    /mso-list\s*:\s*ignore/i.test(n.getAttribute('style') ?? '')
  );
  for (const ig of ignoreNodes) {
    markerText += ig.textContent ?? '';
    ig.remove();
  }

  const kind = classifyWordListMarker(markerText);
  return {
    el,
    listId,
    level,
    kind,
    cleanedHtml: clone.innerHTML.replace(/^[\u00A0\s]+/, ''),
  };
}

export function normalizeWordLists(doc: Document): void {
  const children = Array.from(doc.body.children);
  let i = 0;

  while (i < children.length) {
    const first = parseWordListParagraph(children[i]!);
    if (!first) {
      i += 1;
      continue;
    }

    const group: WordListEntry[] = [first];
    let j = i + 1;
    while (j < children.length) {
      const next = parseWordListParagraph(children[j]!);
      if (!next) break;
      group.push(next);
      j += 1;
    }

    // 将连续的 Word 列表段落按 level 栈组装为多级嵌套 <ol>/<ul>
    const rootFragment = doc.createDocumentFragment();
    const stack: Array<{ level: number; listEl: HTMLElement; kind: 'ol' | 'ul' }> = [];

    for (const item of group) {
      while (stack.length > 0 && stack[stack.length - 1]!.level > item.level) {
        stack.pop();
      }

      if (
        stack.length === 0 ||
        stack[stack.length - 1]!.level < item.level ||
        (stack[stack.length - 1]!.level === item.level && stack[stack.length - 1]!.kind !== item.kind)
      ) {
        if (
          stack.length > 0 &&
          stack[stack.length - 1]!.level === item.level &&
          stack[stack.length - 1]!.kind !== item.kind
        ) {
          stack.pop();
        }
        const newList = doc.createElement(item.kind);
        if (stack.length === 0) {
          rootFragment.appendChild(newList);
        } else {
          const parentList = stack[stack.length - 1]!.listEl;
          const lastLi = parentList.lastElementChild;
          if (lastLi && lastLi.tagName === 'LI') {
            lastLi.appendChild(newList);
          } else {
            parentList.appendChild(newList);
          }
        }
        stack.push({ level: item.level, listEl: newList, kind: item.kind });
      }

      const li = doc.createElement('li');
      const p = doc.createElement('p');
      p.innerHTML = item.cleanedHtml;
      li.appendChild(p);
      stack[stack.length - 1]!.listEl.appendChild(li);
    }

    first.el.before(rootFragment);
    for (const item of group) {
      item.el.remove();
    }
    i = j;
  }
}

/**
 * 7. Kimi 拆分表格自动拼回（`join_split_tables()`）
 */
function countTableColumns(table: Element): number {
  const firstRow = table.querySelector('tr');
  if (!firstRow) return 0;
  let cols = 0;
  for (const cell of Array.from(firstRow.children)) {
    if (cell.tagName === 'TH' || cell.tagName === 'TD') {
      cols += Math.max(1, Number(cell.getAttribute('colspan') ?? 1) || 1);
    }
  }
  return cols;
}

export function normalizeKimiSplitTables(doc: Document): void {
  const tables = Array.from(doc.body.querySelectorAll('table'));
  for (const table of tables) {
    if (!table.parentElement) continue;
    const rows = Array.from(table.querySelectorAll('tr'));
    if (rows.length !== 1) continue;

    // 寻找紧随其后的下一张表（跳过空白文本节点与空 div/p）
    let nextNode: globalThis.Node | null = table.nextSibling;
    while (nextNode) {
      if (nextNode.nodeType === 3 && !(nextNode.textContent ?? '').trim()) {
        nextNode = nextNode.nextSibling;
        continue;
      }
      if (
        nextNode.nodeType === 1 &&
        ((nextNode as Element).tagName === 'BR' ||
          ((nextNode as Element).tagName === 'DIV' && !(nextNode.textContent ?? '').trim()))
      ) {
        nextNode = nextNode.nextSibling;
        continue;
      }
      break;
    }

    if (!nextNode || nextNode.nodeType !== 1) continue;
    const nextEl = nextNode as Element;
    const nextTable =
      nextEl.tagName === 'TABLE'
        ? nextEl
        : nextEl.children.length === 1 && nextEl.firstElementChild?.tagName === 'TABLE'
          ? nextEl.firstElementChild
          : null;
    if (!nextTable) continue;

    const colsA = countTableColumns(table);
    const colsB = countTableColumns(nextTable);
    if (colsA <= 0 || colsA !== colsB) continue;

    // 将前表作为表头，合并后表数据行
    const tbody = table.querySelector('tbody') ?? doc.createElement('tbody');
    if (!tbody.parentElement) table.appendChild(tbody);
    const nextRows = Array.from(nextTable.querySelectorAll('tr'));
    for (const r of nextRows) {
      tbody.appendChild(r);
    }
    if (nextEl === nextTable) {
      nextTable.remove();
    } else {
      nextEl.remove();
    }
  }
}

/**
 * 8. Notion / Google Docs / Medium / 飞书行内与结构细节清理：
 * - 飞书列表项里的标题 `<li><h3>…</h3></li>` → 加粗首段 `<p><strong>…</strong></p>`
 * - `<div style="display:inline">` / `inline-block` → `<span>` 不打断行内流
 * - 等宽 `<span>`（非代码块内、单行短文本）→ 行内 `<code>`
 * - 飞书 `lark-doc` 上下文中的 `~x~` → `<u>x</u>` 下划线
 * - 全局清理零宽空格（`\u200B`, `\u200C`）与 BOM（`\uFEFF`）
 */
export function normalizeNotionAndFeishuDetails(doc: Document, isLarkDoc: boolean): void {
  // 8a. 飞书列表项里的标题 <li><h3>...</h3></li>
  const headingsInLi = Array.from(doc.body.querySelectorAll('li > h1, li > h2, li > h3, li > h4, li > h5, li > h6'));
  for (const h of headingsInLi) {
    if (!h.parentElement) continue;
    const p = doc.createElement('p');
    const strong = doc.createElement('strong');
    strong.innerHTML = h.innerHTML;
    p.appendChild(strong);
    h.replaceWith(p);
  }

  // 8b. <div style="display: inline"> 不打断行内流
  const inlineDivs = Array.from(doc.body.querySelectorAll('div[style]'));
  for (const div of inlineDivs) {
    if (!div.parentElement || div.closest('pre, code')) continue;
    const style = div.getAttribute('style') ?? '';
    if (!/display\s*:\s*inline(?:-block)?\b/i.test(style)) continue;
    const span = doc.createElement('span');
    span.innerHTML = div.innerHTML;
    div.replaceWith(span);
  }

  // 8c. 等宽 <span> → 行内 <code>（跳过代码块与长文本块）
  const spans = Array.from(doc.body.querySelectorAll('span[style]'));
  for (const span of spans) {
    if (!span.parentElement || span.closest('pre, code, [data-sedge-math]')) continue;
    if (!hasMonospaceStyle(span)) continue;
    const text = span.textContent ?? '';
    if (!text.trim() || text.includes('\n') || text.length > 160) continue;
    const code = doc.createElement('code');
    code.textContent = text;
    span.replaceWith(code);
  }

  // 8d. 清理零宽空格 / BOM，以及在飞书 lark-doc 上下文中将 ~x~ 转为 <u>x</u>
  const walker = doc.createTreeWalker(doc.body, 4 /* NodeFilter.SHOW_TEXT */);
  const textNodes: Text[] = [];
  let cur = walker.nextNode();
  while (cur) {
    textNodes.push(cur as Text);
    cur = walker.nextNode();
  }

  for (const textNode of textNodes) {
    const parentEl = textNode.parentElement;
    if (!parentEl || parentEl.closest('pre, code, script, style, [data-sedge-math]')) continue;
    const raw = textNode.nodeValue ?? '';
    const cleaned = raw.replace(/[\u200B\u200C\uFEFF]/g, '');

    if (isLarkDoc && /(?<!~)~([^~\n]+?)~(?!~)/.test(cleaned)) {
      const frag = doc.createDocumentFragment();
      let lastIdx = 0;
      const re = /(?<!~)~([^~\n]+?)~(?!~)/g;
      let m: RegExpExecArray | null = re.exec(cleaned);
      while (m) {
        if (m.index > lastIdx) {
          frag.appendChild(doc.createTextNode(cleaned.slice(lastIdx, m.index)));
        }
        const u = doc.createElement('u');
        u.textContent = m[1] ?? '';
        frag.appendChild(u);
        lastIdx = m.index + m[0].length;
        m = re.exec(cleaned);
      }
      if (lastIdx < cleaned.length) {
        frag.appendChild(doc.createTextNode(cleaned.slice(lastIdx)));
      }
      textNode.parentNode?.replaceChild(frag, textNode);
    } else if (cleaned !== raw) {
      textNode.nodeValue = cleaned;
    }
  }
}

/**
 * 将 TSV（制表符分隔的多行纯文本，如飞书/Excel 复制表格的纯文本）转为标准 HTML 表格。
 * 若不符合多行多列 TSV 特征则返回 null。
 */
export function parseTsvToHtmlTable(rawText: string): string | null {
  const normalized = rawText.replace(/\r\n?/g, '\n').trim();
  if (!normalized.includes('\t') || !normalized.includes('\n')) return null;
  const lines = normalized.split('\n').filter((line) => line.length > 0);
  if (lines.length < 2) return null;
  const rows = lines.map((line) => line.split('\t'));
  const colCount = rows[0]!.length;
  if (colCount < 2) return null;
  // 至少一半以上的行包含制表符
  const tabbedRows = rows.filter((r) => r.length >= 2).length;
  if (tabbedRows < Math.ceil(rows.length * 0.6)) return null;

  const escapeHtml = (s: string) =>
    s
      .replace(/&/g, '&amp;')
      .replace(/</g, '&lt;')
      .replace(/>/g, '&gt;')
      .replace(/"/g, '&quot;');

  const maxCols = Math.max(...rows.map((r) => r.length));
  const trs = rows.map((cells, rowIdx) => {
    const tag = rowIdx === 0 ? 'th' : 'td';
    const padded = Array.from({ length: maxCols }, (_, idx) => cells[idx] ?? '');
    return `<tr>${padded.map((c) => `<${tag}><p>${escapeHtml(c.trim())}</p></${tag}>`).join('')}</tr>`;
  });
  return `<table><tbody>${trs.join('')}</tbody></table>`;
}

/* ============================================================================
   9. 飞书高级功能块解析（任务 / 分栏 / 按钮 / 倒计时 / 文件降级）
   ============================================================================ */

interface FeishuRecordSnapshot {
  readonly type?: string;
  readonly done?: boolean;
  readonly children?: readonly string[];
  readonly width_ratio?: number;
  readonly block_type_id?: string;
  readonly text?: {
    readonly apool?: {
      readonly numToAttrib?: Record<string, readonly [string, string]>;
    };
  };
  readonly data?: {
    readonly color?: string;
    readonly duration?: number;
    readonly isNotify?: boolean;
    readonly settingData?: { readonly date?: string; readonly time?: string };
    readonly startTime?: number;
    readonly timingType?: number;
  };
}

interface FeishuRecordData {
  readonly recordMap?: Record<string, { readonly id?: string; readonly snapshot?: FeishuRecordSnapshot }>;
}

const FEISHU_COUNTDOWN_BLOCK_TYPE_ID = 'blk_6358a421bca0001c1ce10709';

export function mapFeishuCountdownColor(hex: string | undefined): string {
  const s = (hex ?? '').trim().toUpperCase();
  if (!s) return 'blue';
  if (s.includes('FF88') || s.includes('FF7D') || s.includes('F582') || s.includes('FA8C')) return 'orange';
  if (s.includes('F54A') || s.includes('F062') || s.includes('FF4D') || s.includes('E539')) return 'red';
  if (s.includes('FFC6') || s.includes('F2B8') || s.includes('FAAD') || s.includes('FADB')) return 'yellow';
  if (s.includes('34C7') || s.includes('47C1') || s.includes('52C4') || s.includes('00B4')) return 'green';
  if (s.includes('7F3B') || s.includes('9B5C') || s.includes('722E') || s.includes('8E44')) return 'purple';
  if (s.includes('8F95') || s.includes('9CA3') || s.includes('8C8C') || s.includes('646A')) return 'gray';
  if (s.includes('3370') || s.includes('3B82') || s.includes('1677') || s.includes('2563')) return 'blue';
  return 'blue';
}

function mapFeishuButtonColor(bg: string | undefined): string {
  const s = (bg ?? '').toLowerCase();
  if (!s) return 'blue-soft';
  if (s.includes('225,234,255') || s.includes('240,244,255') || s.includes('blue') || s.includes('#e1eaff')) {
    return 'blue-soft';
  }
  if (s.includes('224,247,225') || s.includes('green')) return 'green-soft';
  if (s.includes('255,243,224') || s.includes('orange') || s.includes('yellow')) return 'amber-soft';
  if (s.includes('255,235,235') || s.includes('red')) return 'red-soft';
  if (s.includes('243,232,255') || s.includes('purple')) return 'purple-soft';
  if (s.includes('240,241,245') || s.includes('gray') || s.includes('grey')) return 'gray-soft';
  return 'blue-soft';
}

function formatBytesShort(bytes: number): string {
  if (!Number.isFinite(bytes) || bytes <= 0) return '';
  if (bytes < 1024) return `${bytes} B`;
  if (bytes < 1024 * 1024) return `${(bytes / 1024).toFixed(1)} KB`;
  return `${(bytes / (1024 * 1024)).toFixed(1)} MB`;
}

function parseFeishuRecordMap(doc: Document): Record<string, { readonly id?: string; readonly snapshot?: FeishuRecordSnapshot }> {
  const clipEl = doc.body.querySelector('[data-lark-record-data]');
  if (!clipEl) return {};
  const raw = clipEl.getAttribute('data-lark-record-data');
  if (!raw) return {};
  try {
    const parsed = JSON.parse(raw) as FeishuRecordData;
    return parsed?.recordMap ?? {};
  } catch {
    return {};
  }
}

function extractRecordIdFromClass(el: Element): string {
  const cls = el.getAttribute('class') ?? '';
  const m = /\bold-record-id-([A-Za-z0-9_-]+)\b/.exec(cls);
  return m?.[1] ?? '';
}

/**
 * 在移除 `.lark-record-clipboard` 之前调用：
 * 还原飞书任务列表、分栏（含列宽比例）、按钮（含 URL/配色）、倒计时（含时间/配色/提醒），
 * 并将飞书云盘文件块优雅降级为简洁可读的文件提示行。
 */
export function normalizeFeishuRecordBlocks(doc: Document): void {
  const recordMap = parseFeishuRecordMap(doc);

  // 1. 任务列表（ul.list-check1 / li[data-list="check"] → Tiptap taskList / taskItem）
  const checkLists = Array.from(doc.body.querySelectorAll('ul.list-check1, ul:has(> li[data-list="check"])'));
  for (const ul of checkLists) {
    if (!ul.parentElement) continue;
    ul.setAttribute('data-type', 'taskList');
    const items = Array.from(ul.children).filter((c) => c.tagName === 'LI');
    for (const li of items) {
      const recId = extractRecordIdFromClass(li);
      const recDone = recId ? recordMap[recId]?.snapshot?.done === true : false;
      const attrDone = li.getAttribute('data-checked') === 'true' || li.classList.contains('checked');
      li.setAttribute('data-type', 'taskItem');
      li.setAttribute('data-checked', recDone || attrDone ? 'true' : 'false');
      // 把飞书 <li><div>111</div></li> 转为标准 <li><p>111</p></li>
      const directDivs = Array.from(li.children).filter((c) => c.tagName === 'DIV');
      for (const div of directDivs) {
        const p = doc.createElement('p');
        p.innerHTML = div.innerHTML;
        div.replaceWith(p);
      }
    }
  }

  // 2. 分栏（grid + grid_column → Sedge columns / column）
  const gridMarkers = Array.from(doc.body.querySelectorAll('div[data-type="grid"]'));
  for (const marker of gridMarkers) {
    if (!marker.parentElement) continue;
    const gridId = extractRecordIdFromClass(marker);
    const gridSnap = gridId ? recordMap[gridId]?.snapshot : undefined;
    const colIds = gridSnap?.children ?? [];
    if (colIds.length < 2) continue;

    const columnsEl = doc.createElement('div');
    columnsEl.setAttribute('data-sedge-columns', '');

    let validColCount = 0;
    for (const colId of colIds) {
      const colSnap = recordMap[colId]?.snapshot;
      if (!colSnap || colSnap.type !== 'grid_column') continue;
      const colEl = doc.createElement('div');
      colEl.setAttribute('data-sedge-column', '');
      if (typeof colSnap.width_ratio === 'number' && colSnap.width_ratio > 0) {
        colEl.setAttribute('data-width-percent', String(Math.round(colSnap.width_ratio * 10000) / 100));
      }
      for (const childId of colSnap.children ?? []) {
        const childDom = doc.body.querySelector(`.old-record-id-${childId}`);
        if (childDom && childDom !== marker && !columnsEl.contains(childDom)) {
          colEl.appendChild(childDom);
        }
      }
      if (colEl.children.length === 0) {
        colEl.appendChild(doc.createElement('p'));
      }
      columnsEl.appendChild(colEl);
      validColCount += 1;
    }

    if (validColCount >= 2) {
      marker.replaceWith(columnsEl);
    }
  }

  // 3. 按钮（inline-component type="button" → Sedge actionButton）
  for (const [recId, entry] of Object.entries(recordMap)) {
    const numToAttrib = entry?.snapshot?.text?.apool?.numToAttrib;
    if (!numToAttrib) continue;
    for (const pair of Object.values(numToAttrib)) {
      if (!Array.isArray(pair) || pair[0] !== 'inline-component' || typeof pair[1] !== 'string') {
        continue;
      }
      try {
        const comp = JSON.parse(pair[1]) as {
          type?: string;
          data?: {
            text?: string;
            backgroundColor?: string;
            actions?: Array<{ type?: string; value?: string }>;
          };
        };
        if (comp?.type !== 'button' || !comp.data) continue;
        const targetDom = doc.body.querySelector(`.old-record-id-${recId}`);
        if (!targetDom || !targetDom.parentElement) continue;
        const openLinkAction = comp.data.actions?.find(
          (a) => a.type === 'OpenLink' && typeof a.value === 'string' && a.value.trim()
        );
        const btnEl = doc.createElement('div');
        btnEl.setAttribute('data-sedge-action-button', '');
        btnEl.setAttribute('data-button-type', 'link');
        btnEl.setAttribute('data-label', (comp.data.text ?? '').trim() || '打开超链接');
        btnEl.setAttribute('data-color', mapFeishuButtonColor(comp.data.backgroundColor));
        btnEl.setAttribute('data-url', openLinkAction?.value?.trim() ?? '');
        targetDom.replaceWith(btnEl);
      } catch {
        // 忽略无法解析的 inline-component
      }
    }
  }

  // 4. 倒计时（isv / FEISHU_COUNTDOWN_BLOCK_TYPE_ID → Sedge countdownBlock）
  for (const [recId, entry] of Object.entries(recordMap)) {
    const snap = entry?.snapshot;
    if (!snap || snap.type !== 'isv') continue;
    const isCountdown =
      snap.block_type_id === FEISHU_COUNTDOWN_BLOCK_TYPE_ID ||
      (snap.data && typeof snap.data.timingType === 'number');
    if (!isCountdown || !snap.data) continue;

    const targetDom =
      doc.body.querySelector(`.block-id-${recId}`) ??
      doc.body.querySelector(`.old-record-id-${recId}`);
    if (!targetDom || !targetDom.parentElement) continue;

    const d = snap.data;
    const mode = d.timingType === 1 ? 'date' : 'duration';
    const durationMs =
      typeof d.duration === 'number' && Number.isFinite(d.duration) && d.duration > 0
        ? Math.round(d.duration * 1000)
        : 0;

    let targetAt: number | null = null;
    if (mode === 'date' && d.settingData?.date) {
      const timeStr = d.settingData.time || '00:00';
      const parsedTs = new Date(`${d.settingData.date}T${timeStr}`).getTime();
      if (Number.isFinite(parsedTs)) {
        targetAt = parsedTs;
      }
    } else if (typeof d.startTime === 'number' && Number.isFinite(d.startTime) && durationMs > 0) {
      targetAt = d.startTime + durationMs;
    }

    const countdownEl = doc.createElement('div');
    countdownEl.setAttribute('data-countdown-block', 'true');
    countdownEl.setAttribute('data-mode', mode);
    if (targetAt !== null) countdownEl.setAttribute('data-target-at', String(targetAt));
    countdownEl.setAttribute('data-duration-ms', String(durationMs));
    countdownEl.setAttribute('data-color', mapFeishuCountdownColor(d.color));
    countdownEl.setAttribute('data-notify-on-end', d.isNotify === false ? 'false' : 'true');
    countdownEl.setAttribute('data-system-notify-on-end', 'false');
    targetDom.replaceWith(countdownEl);
  }

  // 5. 飞书云盘文件块（FILE_CARD_BLOCK）优雅降级为简洁可读提示，消除默认垃圾占位文案
  const fileBlocks = Array.from(doc.body.querySelectorAll('div[data-type="file"][data-meta-block-props]'));
  for (const el of fileBlocks) {
    if (!el.parentElement) continue;
    const rawProps = el.getAttribute('data-meta-block-props');
    if (!rawProps) continue;
    try {
      const parsed = JSON.parse(rawProps) as {
        blockType?: string;
        props?: { data?: { fileInfo?: { name?: string; size?: number } } };
      };
      const fileInfo = parsed?.props?.data?.fileInfo;
      const name = fileInfo?.name?.trim();
      if (!name) continue;
      const sizeStr = typeof fileInfo?.size === 'number' ? formatBytesShort(fileInfo.size) : '';
      const p = doc.createElement('p');
      p.textContent = sizeStr
        ? `📎 ${name}（${sizeStr}，来自飞书云文档）`
        : `📎 ${name}（来自飞书云文档）`;
      el.replaceWith(p);
    } catch {
      // ignore
    }
  }
}

/* ============================================================================
   10. Markdown / 思源任务列表识别（`- [ ] 任务` / `<li>[ ] 任务</li>` / `<input type="checkbox">`）
   ============================================================================ */

export const MARKDOWN_TASK_LINE_RE = /^\s*[-*+]\s+\[([ xX])\]\s+(.*)$/;
const LI_TASK_PREFIX_RE = /^\s*\[([ xX])\]\s+(.*)$/;

export function parseMarkdownTaskLine(line: string): { checked: boolean; text: string } | null {
  const m = MARKDOWN_TASK_LINE_RE.exec(line);
  if (!m) return null;
  return {
    checked: m[1]!.toLowerCase() === 'x',
    text: m[2] ?? '',
  };
}

/**
 * 识别外部粘贴 HTML 中的 Markdown / 思源任务列表：
 * 1. `<ul>` 内带 `<input type="checkbox">` 的列表项
 * 2. `<ul>` 内以 `[ ] ` / `[x] ` 开头的列表项
 * 3. 连续以 `- [ ] ` / `- [x] ` 开头的 `<p>` / `<div>` 段落
 */
export function normalizeMarkdownTaskLists(doc: Document): void {
  // 1 & 2. 处理 <ul> 中的 checkbox 或 [ ] / [x] 列表项
  const uls = Array.from(doc.body.querySelectorAll('ul:not([data-type="taskList"])'));
  for (const ul of uls) {
    if (!ul.parentElement) continue;
    const lis = Array.from(ul.children).filter((c) => c.tagName === 'LI');
    if (lis.length === 0) continue;

    let matchedCount = 0;
    const parsedItems: Array<{ li: Element; checked: boolean; stripCheckbox?: Element; stripPrefix?: boolean }> = [];

    for (const li of lis) {
      const checkbox = li.querySelector(':scope > input[type="checkbox"], :scope > p > input[type="checkbox"], :scope > label > input[type="checkbox"]');
      if (checkbox) {
        const checked =
          checkbox.hasAttribute('checked') ||
          (checkbox as HTMLInputElement).checked === true;
        parsedItems.push({ li, checked, stripCheckbox: checkbox });
        matchedCount += 1;
        continue;
      }
      const rawText = (li.textContent ?? '').replace(/[\u200B\uFEFF]/g, '');
      const m = LI_TASK_PREFIX_RE.exec(rawText);
      if (m) {
        parsedItems.push({ li, checked: m[1]!.toLowerCase() === 'x', stripPrefix: true });
        matchedCount += 1;
      }
    }

    if (matchedCount === 0 || matchedCount !== lis.length) continue;

    ul.setAttribute('data-type', 'taskList');
    for (const item of parsedItems) {
      item.li.setAttribute('data-type', 'taskItem');
      item.li.setAttribute('data-checked', item.checked ? 'true' : 'false');
      if (item.stripCheckbox) {
        item.stripCheckbox.remove();
      } else if (item.stripPrefix) {
        // 移除首段文本节点中的 "[ ] " / "[x] " 前缀，保留后续行内格式
        const walker = doc.createTreeWalker(item.li, 4 /* NodeFilter.SHOW_TEXT */);
        let tn = walker.nextNode() as Text | null;
        while (tn) {
          const val = tn.nodeValue ?? '';
          if (val.trim()) {
            tn.nodeValue = val.replace(/^\s*\[[ xX]\]\s+/, '');
            break;
          }
          tn = walker.nextNode() as Text | null;
        }
      }
    }
  }

  // 3. 处理连续以 "- [ ] " / "- [x] " 开头的 <p> 或 <div>（如思源直接复制的任务文本）
  const containers = [doc.body, ...Array.from(doc.body.querySelectorAll('div:not([data-sedge-columns]):not([data-sedge-action-button]):not([data-countdown-block])'))];
  for (const container of containers) {
    if (!container.isConnected && container !== doc.body) continue;
    const children = Array.from(container.children);
    let i = 0;
    while (i < children.length) {
      const el = children[i]!;
      if (el.tagName !== 'P' && el.tagName !== 'DIV') {
        i += 1;
        continue;
      }
      if (el.closest('pre, code, ul, ol') || el.querySelector('ul, ol, table, pre, div')) {
        i += 1;
        continue;
      }
      const firstParsed = parseMarkdownTaskLine((el.textContent ?? '').replace(/[\u200B\uFEFF]/g, ''));
      if (!firstParsed) {
        i += 1;
        continue;
      }

      const group: Array<{ el: Element; checked: boolean }> = [{ el, checked: firstParsed.checked }];
      let j = i + 1;
      while (j < children.length) {
        const nextEl = children[j]!;
        if (
          (nextEl.tagName !== 'P' && nextEl.tagName !== 'DIV') ||
          nextEl.querySelector('ul, ol, table, pre, div')
        ) {
          break;
        }
        const nextParsed = parseMarkdownTaskLine((nextEl.textContent ?? '').replace(/[\u200B\uFEFF]/g, ''));
        if (!nextParsed) break;
        group.push({ el: nextEl, checked: nextParsed.checked });
        j += 1;
      }

      const ul = doc.createElement('ul');
      ul.setAttribute('data-type', 'taskList');
      for (const item of group) {
        const li = doc.createElement('li');
        li.setAttribute('data-type', 'taskItem');
        li.setAttribute('data-checked', item.checked ? 'true' : 'false');
        const p = doc.createElement('p');
        p.innerHTML = item.el.innerHTML;
        const walker = doc.createTreeWalker(p, 4 /* NodeFilter.SHOW_TEXT */);
        let tn = walker.nextNode() as Text | null;
        while (tn) {
          const val = tn.nodeValue ?? '';
          if (val.trim()) {
            tn.nodeValue = val.replace(/^\s*[-*+]\s+\[[ xX]\]\s+/, '');
            break;
          }
          tn = walker.nextNode() as Text | null;
        }
        li.appendChild(p);
        ul.appendChild(li);
      }

      group[0]!.el.before(ul);
      for (const item of group) {
        item.el.remove();
      }
      i = j;
    }
  }
}


