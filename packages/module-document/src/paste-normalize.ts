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
      const rawEmoji = (emojiContainer?.textContent ?? block.getAttribute('data-emoji') ?? '')
        .replace(/\u200B|\uFEFF/g, '')
        .trim();
      const emoji = rawEmoji || '🐵';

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
  'img, video, audio, table, hr, svg, canvas, iframe, input, figure, pre, code, [data-sedge-image], [data-sedge-video], [data-sedge-file], [data-sedge-highlight-block], [data-sedge-callout], [data-sedge-math], [data-sedge-doc-ref]';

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

/**
 * 清理从 AI 聊天页面（ChatGPT / Claude / DeepSeek / Gemini / 豆包等）复制 HTML 时
 * 夹带的空段落、空容器、块间多余 `<br>` 与连续 `<br>`，避免粘贴后出现大量多余空行。
 * `<pre>` / `<code>` 内部格式保持原样不动。
 */
export function normalizePastedHtml(rawHtml: string): string {
  const html = normalizeFeishuPastedHtml(rawHtml);
  if (!html) return html;
  try {
    const parser = new DOMParser();
    const doc = parser.parseFromString(html, 'text/html');
    const body = doc.body;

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
