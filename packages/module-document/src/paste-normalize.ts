import { mathmlElementToTex } from './mathml-to-tex';
import {
  normalizeAiChatCodeBoxes,
  normalizeFeishuRecordBlocks,
  normalizeGenericPreAndCodeLanguages,
  normalizeKimiSplitTables,
  normalizeLazyImagesAndFigures,
  normalizeMarkdownAlertsAndObsidianCallouts,
  normalizeMarkdownTaskLists,
  normalizeNotionAndFeishuDetails,
  normalizeVsCodeEditorCode,
  normalizeWordLists,
} from './paste-rules';

type HighlightPasteColor = 'amber' | 'blue' | 'green' | 'red' | 'purple' | 'gray';

/** 将飞书高亮块 CSS 变量、hex 或 rgb 颜色映射到 Sedge 高亮块配色键 */
function mapFeishuCalloutColor(styleText: string): HighlightPasteColor {
  const s = styleText.toLowerCase();
  if (!s) return 'amber';
  if (
    s.includes('blue') ||
    s.includes('#f0f4ff') ||
    s.includes('#bacefd') ||
    s.includes('240, 244, 255') ||
    s.includes('186, 206, 253')
  ) {
    return 'blue';
  }
  if (
    s.includes('green') ||
    s.includes('#f0fbef') ||
    s.includes('#b7edb1') ||
    s.includes('240, 251, 239') ||
    s.includes('183, 237, 177')
  ) {
    return 'green';
  }
  if (
    s.includes('purple') ||
    s.includes('#f6f1fe') ||
    s.includes('#cdb2fa') ||
    s.includes('246, 241, 254') ||
    s.includes('205, 178, 250')
  ) {
    return 'purple';
  }
  if (
    s.includes('red') ||
    s.includes('#fef1f1') ||
    s.includes('#fbbfbc') ||
    s.includes('254, 241, 241') ||
    s.includes('251, 191, 188')
  ) {
    return 'red';
  }
  if (
    s.includes('gray') ||
    s.includes('grey') ||
    s.includes('neutral') ||
    s.includes('#f5f6f7') ||
    s.includes('#bbbfc4') ||
    s.includes('245, 246, 247') ||
    s.includes('187, 191, 196')
  ) {
    return 'gray';
  }
  if (
    s.includes('orange') ||
    s.includes('yellow') ||
    s.includes('sunflower') ||
    s.includes('#fff5eb') ||
    s.includes('#fed4a4') ||
    s.includes('#fefff0') ||
    s.includes('#fffca3') ||
    s.includes('255, 245, 235') ||
    s.includes('254, 212, 164')
  ) {
    return 'amber';
  }
  return 'amber';
}

/** 清理飞书剪贴板 HTML 里的零宽占位与回车占位 span，保留纯文本与内联格式 */
function extractFeishuCalloutParagraphs(doc: Document, childrenHost: Element): HTMLElement[] {
  const aceLines = Array.from(childrenHost.querySelectorAll('.ace-line'));
  const result: HTMLElement[] = [];

  if (aceLines.length > 0) {
    for (const line of aceLines) {
      const clone = line.cloneNode(true) as HTMLElement;
      clone.querySelectorAll('[data-zero-space], [data-enter]').forEach((el) => el.remove());
      const p = doc.createElement('p');
      p.innerHTML = clone.innerHTML.replace(/\u200B|\uFEFF/g, '');
      result.push(p);
    }
    return result;
  }

  const blockEls = Array.from(childrenHost.children).filter(
    (el) => !el.classList.contains('callout-emoji-container') && !el.hasAttribute('data-zero-space')
  );
  if (blockEls.length > 0) {
    for (const el of blockEls) {
      const tag = el.tagName.toLowerCase();
      if (tag === 'p' || tag === 'ul' || tag === 'ol' || tag === 'blockquote' || tag === 'pre') {
        const clone = el.cloneNode(true) as HTMLElement;
        clone.querySelectorAll('[data-zero-space], [data-enter]').forEach((n) => n.remove());
        result.push(clone);
      } else {
        const clone = el.cloneNode(true) as HTMLElement;
        clone.querySelectorAll('[data-zero-space], [data-enter]').forEach((n) => n.remove());
        const text = (clone.textContent ?? '').replace(/\u200B|\uFEFF/g, '').trim();
        if (text) {
          const p = doc.createElement('p');
          p.textContent = text;
          result.push(p);
        }
      }
    }
  }

  if (result.length === 0) {
    const p = doc.createElement('p');
    p.textContent = (childrenHost.textContent ?? '').replace(/\u200B|\uFEFF/g, '').trim();
    result.push(p);
  }
  return result;
}

/**
 * 识别并转换飞书云文档复制过来的高亮块（Callout）HTML 为 Sedge 的 highlightBlock 节点结构。
 * 支持外层 `.docx-callout-block` / `[data-block-type="callout"]` 以及直接复制的内层 `.callout-block`。
 */
function normalizeFeishuPastedHtml(html: string): string {
  if (
    !html ||
    (!html.includes('callout-block') && !html.includes('data-block-type="callout"'))
  ) {
    return html;
  }
  try {
    const parser = new DOMParser();
    const doc = parser.parseFromString(html, 'text/html');
    const candidates = Array.from(
      doc.body.querySelectorAll('[data-block-type="callout"], .docx-callout-block, .callout-block')
    );
    // 仅处理最外层高亮块容器，避免同一高亮块的外/内层被重复替换
    const outerBlocks = candidates.filter(
      (el) => !candidates.some((other) => other !== el && other.contains(el))
    );
    if (outerBlocks.length === 0) return html;

    let changed = false;
    for (const block of outerBlocks) {
      const cardEl = block.classList.contains('callout-block')
        ? block
        : (block.querySelector('.callout-block') ?? block);

      const emojiContainer =
        cardEl.querySelector('.callout-emoji-container, .callout-block-emoji, .emoji-mart-emoji') ??
        block.querySelector('.callout-emoji-container, .callout-block-emoji, .emoji-mart-emoji');
      const emojiIdHost =
        block.querySelector('[data-emoji-id]') ??
        (block.hasAttribute('data-emoji-id') ? block : null) ??
        (cardEl.parentElement?.hasAttribute('data-emoji-id') ? cardEl.parentElement : null);
      const emojiId = (emojiIdHost?.getAttribute('data-emoji-id') ?? '').trim().toLowerCase();
      const feishuEmojiIdMap: Record<string, string> = {
        unicorn_face: '🦄',
        bulb: '💡',
        fire: '🔥',
        star: '⭐',
        sparkles: '✨',
        pushpin: '📌',
        memo: '📝',
        rocket: '🚀',
        warning: '⚠️',
        exclamation: '❗',
        red_circle: '🔴',
        check_mark: '✅',
        white_check_mark: '✅',
        heart: '❤️',
        tada: '🎉',
      };
      const rawEmoji = (emojiContainer?.textContent ?? block.getAttribute('data-emoji') ?? '')
        .replace(/\u200B|\uFEFF/g, '')
        .trim();
      const emoji = rawEmoji || feishuEmojiIdMap[emojiId] || '💡';

      const styleText = [
        cardEl.getAttribute('style') ?? '',
        block.getAttribute('style') ?? '',
        cardEl.className ?? '',
        block.className ?? '',
      ].join(' ');
      const color = mapFeishuCalloutColor(styleText);

      const childrenHost =
        cardEl.querySelector('.callout-block-children') ??
        block.querySelector('.callout-block-children') ??
        cardEl;

      const wrapper = doc.createElement('div');
      wrapper.setAttribute('data-sedge-highlight-block', '');
      wrapper.setAttribute('data-emoji', emoji);
      wrapper.setAttribute('data-color', color);

      const paragraphs = extractFeishuCalloutParagraphs(doc, childrenHost);
      for (const p of paragraphs) {
        wrapper.appendChild(p);
      }

      block.replaceWith(wrapper);
      changed = true;
    }

    return changed ? doc.body.innerHTML : html;
  } catch {
    return html;
  }
}

const PASTE_PRESERVED_MEDIA_SELECTOR =
  'img, video, audio, table, hr, svg, canvas, iframe, input, figure, pre, code, [data-sedge-image], [data-sedge-video], [data-sedge-file], [data-sedge-highlight-block], [data-sedge-callout], [data-sedge-math], [data-sedge-doc-ref], [data-sedge-columns], [data-sedge-column], [data-sedge-action-button], [data-countdown-block], [data-html-preview-block]';

const PASTE_BLOCK_TAGS = new Set([
  'ADDRESS',
  'ARTICLE',
  'ASIDE',
  'BLOCKQUOTE',
  'DD',
  'DETAILS',
  'DIV',
  'DL',
  'DT',
  'FIGCAPTION',
  'FIGURE',
  'FOOTER',
  'H1',
  'H2',
  'H3',
  'H4',
  'H5',
  'H6',
  'HEADER',
  'HR',
  'LI',
  'MAIN',
  'NAV',
  'OL',
  'P',
  'PRE',
  'SECTION',
  'TABLE',
  'UL',
]);

function isMeaninglessPasteText(raw: string | null | undefined): boolean {
  if (!raw) return true;
  return raw.replace(/[\s\u00A0\u200B\uFEFF]+/g, '').length === 0;
}

function isEmptyPasteBlockElement(el: Element): boolean {
  if (el.matches(PASTE_PRESERVED_MEDIA_SELECTOR)) return false;
  if (el.querySelector(PASTE_PRESERVED_MEDIA_SELECTOR)) return false;
  return isMeaninglessPasteText(el.textContent);
}

export type LatexTextSegment =
  | { readonly type: 'text'; readonly value: string }
  | { readonly type: 'math'; readonly latex: string; readonly display: boolean };

/**
 * 将包含 `$$...$$` 或 `$...$` 的文本拆分为普通文本与公式片段。
 * 严格避免把 `$100 和 $200` 这类美元价格或转义 `\$` 误判为公式。
 */
export function splitTextWithLatexDelimiters(input: string): LatexTextSegment[] {
  if (!input || !input.includes('$')) {
    return input ? [{ type: 'text', value: input }] : [];
  }

  const segments: LatexTextSegment[] = [];
  let textBuf = '';
  let i = 0;

  const flushText = () => {
    if (textBuf) {
      segments.push({ type: 'text', value: textBuf });
      textBuf = '';
    }
  };

  while (i < input.length) {
    // 跳过转义的 \$
    if (input[i] === '\\' && input[i + 1] === '$') {
      textBuf += '\\$';
      i += 2;
      continue;
    }

    // 1. 优先匹配双美元 $$...$$
    if (input[i] === '$' && input[i + 1] === '$') {
      let closeIdx = -1;
      for (let j = i + 2; j < input.length - 1; j += 1) {
        if (input[j] === '\\' && input[j + 1] === '$') {
          j += 1;
          continue;
        }
        if (input[j] === '$' && input[j + 1] === '$') {
          closeIdx = j;
          break;
        }
      }
      if (closeIdx !== -1) {
        const latex = input.slice(i + 2, closeIdx).trim();
        if (latex) {
          flushText();
          segments.push({ type: 'math', latex, display: true });
          i = closeIdx + 2;
          continue;
        }
      }
      textBuf += '$$';
      i += 2;
      continue;
    }

    // 2. 匹配单美元 $...$（不跨行，开头后/结尾前不能有空白，结尾后不能紧跟数字，且过滤货币价格）
    if (input[i] === '$') {
      const nextChar = input[i + 1];
      if (nextChar && !/[\s$]/.test(nextChar)) {
        let closeIdx = -1;
        for (let j = i + 1; j < input.length; j += 1) {
          const ch = input[j];
          if (ch === '\n' || ch === '\r') break;
          if (ch === '\\' && input[j + 1] === '$') {
            j += 1;
            continue;
          }
          if (ch === '$') {
            const prevChar = input[j - 1];
            const afterChar = input[j + 1];
            if (prevChar && !/\s/.test(prevChar) && (!afterChar || !/\d/.test(afterChar))) {
              closeIdx = j;
            }
            break;
          }
        }
        if (closeIdx !== -1) {
          const inner = input.slice(i + 1, closeIdx);
          // 拦截类似 "$100 和 $200" 中夹在两个美元符号之间的 "100 和"
          const looksLikeCurrencyPhrase = /^\d+(?:[.,]\d+)?\s+[^+\-*/=^_<>\\|()[\]{}]/.test(inner);
          if (inner.trim() && !looksLikeCurrencyPhrase) {
            flushText();
            segments.push({ type: 'math', latex: inner.trim(), display: false });
            i = closeIdx + 1;
            continue;
          }
        }
      }
    }

    textBuf += input[i];
    i += 1;
  }

  flushText();
  return segments;
}

/** 清理飞书剪贴板中隐藏的元数据节点，避免残留干扰 */
function removeClipboardNoiseNodes(doc: Document): void {
  doc.body
    .querySelectorAll('.lark-record-clipboard, [data-lark-record-data]')
    .forEach((el) => el.remove());
}

function createSedgeMathNode(doc: Document, latex: string, asBlockParagraph: boolean): HTMLElement {
  const mathSpan = doc.createElement('span');
  mathSpan.setAttribute('data-sedge-math', '');
  mathSpan.setAttribute('latex', latex);
  if (!asBlockParagraph) return mathSpan;
  const p = doc.createElement('p');
  p.appendChild(mathSpan);
  return p;
}

/**
 * 识别并转换外部软件的公式 HTML 为 Sedge 的 `mathBlock`（`<span data-sedge-math latex="...">`）：
 * 1. 飞书云文档：`[data-meta-block-props]`（`blockType === "EQUATION_BLOCK"`）
 * 2. 思源笔记：`[data-subtype="math"][data-content]`、`[data-type~="inline-math"][data-content]`、`[data-type="NodeMathBlock"][data-content]`
 * 3. 通用 KaTeX / MathML（Notion、ChatGPT、DeepSeek、GitHub 等）：`.katex-display` / `.katex` 内 `annotation[encoding="application/x-tex"]`
 */
function normalizeExternalMathNodes(doc: Document): void {
  // 1. 飞书云文档公式块（剪贴板 HTML）
  const feishuMetaNodes = Array.from(doc.body.querySelectorAll('[data-meta-block-props]'));
  for (const el of feishuMetaNodes) {
    if (!el.parentElement) continue;
    const rawProps = el.getAttribute('data-meta-block-props');
    if (!rawProps) continue;
    let equation = '';
    try {
      const parsed = JSON.parse(rawProps) as {
        blockType?: string;
        props?: { data?: { equation?: string } };
      };
      if (parsed?.blockType !== 'EQUATION_BLOCK') continue;
      equation = typeof parsed?.props?.data?.equation === 'string' ? parsed.props.data.equation.trim() : '';
    } catch {
      continue;
    }
    if (!equation) {
      const placeholder = el.querySelector('.block-paste-placeholder')?.textContent?.trim() ?? '';
      equation = placeholder.replace(/^\$\$|\$\$$/g, '').replace(/^\$|\$$/g, '').trim();
    }
    if (!equation) continue;
    const target = el.closest('.j-block-container') ?? el;
    target.replaceWith(createSedgeMathNode(doc, equation, false));
  }

  // 2. 通用 [data-math] / [data-latex] 与 MathJax 2 <script type="math/tex">
  const dataMathNodes = Array.from(
    doc.body.querySelectorAll('[data-math]:not([data-sedge-math]), [data-latex]:not([data-sedge-math])')
  );
  for (const el of dataMathNodes) {
    if (!el.parentElement) continue;
    const latex = (el.getAttribute('data-math') ?? el.getAttribute('data-latex') ?? '').trim();
    if (!latex) continue;
    const isBlock = el.tagName === 'DIV';
    el.replaceWith(createSedgeMathNode(doc, latex, isBlock));
  }

  const mathJaxScripts = Array.from(doc.body.querySelectorAll('script[type^="math/tex"]'));
  for (const script of mathJaxScripts) {
    if (!script.parentElement) continue;
    const latex = (script.textContent ?? '').trim();
    if (!latex) {
      script.remove();
      continue;
    }
    const isDisplay = /mode\s*=\s*display/i.test(script.getAttribute('type') ?? '');
    // 同时移除 MathJax 2 紧邻的前置渲染占位 span/div
    const prev = script.previousElementSibling;
    if (prev && (prev.classList.contains('MathJax') || prev.classList.contains('MathJax_Display') || prev.classList.contains('MathJax_Preview'))) {
      prev.remove();
    }
    script.replaceWith(createSedgeMathNode(doc, latex, isDisplay));
  }

  // 4. 通用 KaTeX（保留最外层 .katex-display / .katex，避免重复替换）
  const katexCandidates = Array.from(doc.body.querySelectorAll('.katex-display, .katex'));
  const outerKatex = katexCandidates.filter(
    (el) => !katexCandidates.some((other) => other !== el && other.contains(el))
  );
  for (const el of outerKatex) {
    if (!el.parentElement) continue;
    const ann = el.querySelector('annotation[encoding="application/x-tex"]');
    let latex = (ann?.textContent ?? '').trim();
    if (!latex) {
      const mathEl = el.querySelector('math');
      if (mathEl) latex = mathmlElementToTex(mathEl);
    }
    if (!latex) continue;
    const isBlock = el.classList.contains('katex-display') || el.tagName === 'DIV';
    el.replaceWith(createSedgeMathNode(doc, latex, isBlock));
  }

  // 5. 纯 MathML <math>（如不含 annotation 的 DeepSeek / 浏览器 MathML 渲染）
  const mathElements = Array.from(doc.body.querySelectorAll('math'));
  for (const mathEl of mathElements) {
    if (!mathEl.parentElement) continue;
    const ann = mathEl.querySelector('annotation[encoding="application/x-tex"]');
    const latex = (ann?.textContent ?? '').trim() || mathmlElementToTex(mathEl);
    if (!latex) continue;
    const isDisplay = mathEl.getAttribute('display') === 'block';
    const mjxContainer = mathEl.closest('mjx-container');
    (mjxContainer ?? mathEl).replaceWith(createSedgeMathNode(doc, latex, isDisplay));
  }

  // 6. 扫描普通文本节点中的 $$...$$ 与 $...$（跳过代码、链接与已转换公式节点）
  const walker = doc.createTreeWalker(doc.body, 4 /* NodeFilter.SHOW_TEXT */);
  const textNodes: Text[] = [];
  let current = walker.nextNode();
  while (current) {
    const parentEl = current.parentElement;
    if (
      parentEl &&
      current.nodeValue &&
      current.nodeValue.includes('$') &&
      !parentEl.closest('pre, code, a, script, style, [data-sedge-math]')
    ) {
      textNodes.push(current as Text);
    }
    current = walker.nextNode();
  }
  for (const textNode of textNodes) {
    const raw = textNode.nodeValue ?? '';
    const segments = splitTextWithLatexDelimiters(raw);
    if (!segments.some((seg) => seg.type === 'math')) continue;
    const frag = doc.createDocumentFragment();
    for (const seg of segments) {
      if (seg.type === 'text') {
        frag.appendChild(doc.createTextNode(seg.value));
      } else {
        frag.appendChild(createSedgeMathNode(doc, seg.latex, false));
      }
    }
    textNode.parentNode?.replaceChild(frag, textNode);
  }
}

function mapSiYuanCalloutSubtype(subtype: string): { color: HighlightPasteColor; emoji: string } {
  switch (subtype.trim().toUpperCase()) {
    case 'TIP':
      return { color: 'green', emoji: '💡' };
    case 'NOTE':
    case 'INFO':
      return { color: 'blue', emoji: '📝' };
    case 'IMPORTANT':
      return { color: 'purple', emoji: '❗' };
    case 'WARNING':
      return { color: 'amber', emoji: '⚠️' };
    case 'CAUTION':
    case 'DANGER':
      return { color: 'red', emoji: '🚨' };
    default:
      return { color: 'amber', emoji: '💡' };
  }
}

/** 识别并转换思源笔记提示块（`blockquote[data-type="callout"]` / `[data-type="NodeCallout"]`）为 Sedge 高亮块 */
function normalizeSiYuanCallouts(doc: Document): void {
  const candidates = Array.from(
    doc.body.querySelectorAll('blockquote[data-type="callout"], [data-type="NodeCallout"]')
  );
  const outerBlocks = candidates.filter(
    (el) => !candidates.some((other) => other !== el && other.contains(el))
  );
  if (outerBlocks.length === 0) return;

  for (const block of outerBlocks) {
    if (!block.parentElement) continue;
    const subtype = block.getAttribute('data-subtype') ?? '';
    const mapped = mapSiYuanCalloutSubtype(subtype);
    let emoji = mapped.emoji;

    const wrapper = doc.createElement('div');
    wrapper.setAttribute('data-sedge-highlight-block', '');
    wrapper.setAttribute('data-color', mapped.color);

    const children = Array.from(block.children);
    let handledFirstEmoji = false;

    for (const child of children) {
      // 跳过思源编辑器内可能附带的图标/标题装饰容器
      if (child.classList.contains('callout-info')) {
        const iconText = child.querySelector('.callout-icon')?.textContent?.replace(/[\u200B\uFEFF\u200D]/g, '').trim();
        if (iconText) emoji = iconText;
        const titleText = child.querySelector('.callout-title')?.textContent?.replace(/[\u200B\uFEFF]/g, '').trim();
        if (titleText) {
          const p = doc.createElement('p');
          const strong = doc.createElement('strong');
          strong.textContent = titleText;
          p.appendChild(strong);
          wrapper.appendChild(p);
        }
        handledFirstEmoji = true;
        continue;
      }

      const clone = child.cloneNode(true) as HTMLElement;
      if (!handledFirstEmoji && clone.tagName === 'P') {
        handledFirstEmoji = true;
        const rawText = (clone.textContent ?? '').replace(/[\u200B\uFEFF]/g, '').trim();
        // 匹配首段开头的 Emoji（如 "💡 Tip"）
        const emojiMatch = /^(\p{Extended_Pictographic}(?:\uFE0F|\u200D\p{Extended_Pictographic})*)\s*(.*)$/u.exec(
          rawText
        );
        if (emojiMatch) {
          emoji = emojiMatch[1] || emoji;
          const rest = (emojiMatch[2] ?? '').trim();
          if (!rest) continue;
          clone.textContent = rest;
        }
      }
      wrapper.appendChild(clone);
    }

    if (wrapper.children.length === 0) {
      const p = doc.createElement('p');
      p.textContent = (block.textContent ?? '').replace(/[\u200B\uFEFF]/g, '').trim();
      wrapper.appendChild(p);
    }

    wrapper.setAttribute('data-emoji', emoji);
    block.replaceWith(wrapper);
  }
}

/**
 * 清理从外部编辑器/AI 聊天页面复制 HTML 时的公式、提示块、空段落与多余 `<br>`：
 * 1. 先转换飞书/思源/KaTeX 公式与飞书/思源提示块，避免被误判为空块清理掉；
 * 2. 再清理空容器、块间多余 `<br>` 与连续 `<br>`，`<pre>` / `<code>` 内部保持原样。
 */
export function normalizePastedHtml(rawHtml: string): string {
  const html = normalizeFeishuPastedHtml(rawHtml);
  if (!html) return html;
  try {
    const parser = new DOMParser();
    const doc = parser.parseFromString(html, 'text/html');
    const body = doc.body;

    const isLarkDoc =
      rawHtml.includes('lark-doc') ||
      rawHtml.includes('data-lark-html-role') ||
      Boolean(body.querySelector('.lark-doc, [data-lark-html-role]'));

    // 0. 多来源剪贴板识别与结构转换（必须在空块清理前执行；飞书 recordMap 需在移除噪声前解析）
    normalizeFeishuRecordBlocks(doc);
    removeClipboardNoiseNodes(doc);
    normalizeVsCodeEditorCode(doc);
    normalizeAiChatCodeBoxes(doc);
    normalizeGenericPreAndCodeLanguages(doc);
    normalizeExternalMathNodes(doc);
    normalizeSiYuanCallouts(doc);
    normalizeMarkdownAlertsAndObsidianCallouts(doc);
    normalizeLazyImagesAndFigures(doc);
    normalizeWordLists(doc);
    normalizeMarkdownTaskLists(doc);
    normalizeKimiSplitTables(doc);
    normalizeNotionAndFeishuDetails(doc, isLarkDoc);

    // 1. 清除块容器间或块元素首尾的多余 <br>，并折叠同一段落内的连续 <br>
    const allBrs = Array.from(body.querySelectorAll('br'));
    for (const br of allBrs) {
      if (!br.parentElement || br.closest('pre, code')) continue;
      const parent = br.parentElement;

      // 直接位于列表、引用或外层布局容器中且相邻有块级兄弟节点的孤立 <br>
      const prevEl = br.previousElementSibling;
      const nextEl = br.nextElementSibling;
      const isBetweenBlocks =
        (prevEl && PASTE_BLOCK_TAGS.has(prevEl.tagName)) ||
        (nextEl && PASTE_BLOCK_TAGS.has(nextEl.tagName));
      if (isBetweenBlocks || parent.tagName === 'UL' || parent.tagName === 'OL') {
        br.remove();
        continue;
      }

      // 折叠同一块内连续的 <br>（中间仅隔空白文本节点也视为连续）
      let cursor: globalThis.Node | null = br.previousSibling;
      while (cursor && cursor.nodeType === 3 && isMeaninglessPasteText(cursor.textContent)) {
        cursor = cursor.previousSibling;
      }
      if (cursor && cursor.nodeType === 1 && (cursor as Element).tagName === 'BR') {
        br.remove();
      }
    }

    // 2. 自底向上移除无实质内容的空块（如 <p><br></p>、<p>&nbsp;</p>、空 <div>、空 <li>）
    const emptyCandidates = Array.from(
      body.querySelectorAll('p, div, section, article, header, footer, li')
    ).reverse();
    for (const el of emptyCandidates) {
      if (!el.parentElement || el.closest('pre, code')) continue;
      if (isEmptyPasteBlockElement(el)) {
        el.remove();
      }
    }

    // 3. 剥离段落、标题、列表项首尾残留的 <br>
    const textBlocks = Array.from(body.querySelectorAll('p, h1, h2, h3, h4, h5, h6, li, blockquote, div'));
    for (const block of textBlocks) {
      if (block.closest('pre, code')) continue;
      while (block.firstChild) {
        const first = block.firstChild;
        if (first.nodeType === 3 && isMeaninglessPasteText(first.textContent)) {
          first.remove();
          continue;
        }
        if (first.nodeType === 1 && (first as Element).tagName === 'BR') {
          first.remove();
          continue;
        }
        break;
      }
      while (block.lastChild) {
        const last = block.lastChild;
        if (last.nodeType === 3 && isMeaninglessPasteText(last.textContent)) {
          last.remove();
          continue;
        }
        if (last.nodeType === 1 && (last as Element).tagName === 'BR') {
          last.remove();
          continue;
        }
        break;
      }
    }

    return body.innerHTML;
  } catch {
    return html;
  }
}

/**
 * 清理纯文本粘贴（如 AI 回复点击“复制”得到的 Markdown 文本）中的多余空行：
 * 保留围栏代码块（``` / ~~~）内部原样，代码块外过滤仅含空白的行并合并连续空行，
 * 避免 ProseMirror 按行拆分为大量空段落。
 */
export function normalizePastedText(rawText: string): string {
  if (!rawText) return rawText;
  const normalized = rawText.replace(/\r\n?/g, '\n');
  const lines = normalized.split('\n');
  const out: string[] = [];
  let inFence = false;
  let fenceChar = '';
  let fenceLen = 0;

  for (const line of lines) {
    const trimmed = line.replace(/[\u00A0\u200B\uFEFF]/g, '').trim();
    const fenceMatch = /^(`{3,}|~{3,})/.exec(trimmed);
    if (!inFence && fenceMatch) {
      inFence = true;
      fenceChar = fenceMatch[1]![0] ?? '`';
      fenceLen = fenceMatch[1]!.length;
      out.push(line);
      continue;
    }
    if (inFence) {
      out.push(line);
      if (
        trimmed.length >= fenceLen &&
        trimmed.startsWith(fenceChar.repeat(fenceLen)) &&
        /^[`~]+$/.test(trimmed)
      ) {
        inFence = false;
      }
      continue;
    }
    // 代码块外跳过纯空白行（包括仅含空格、Tab、NBSP、零宽空格的行）
    if (trimmed.length === 0) {
      continue;
    }
    out.push(line.replace(/[\u200B\uFEFF]/g, ''));
  }

  return out.join('\n');
}
