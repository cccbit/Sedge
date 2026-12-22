import {
  Decoration,
  type DecorationSet,
  EditorView,
  ViewPlugin,
  type ViewUpdate,
  WidgetType,
} from '@codemirror/view';
import { syntaxTree } from '@codemirror/language';
import { type EditorState, type Range, StateField } from '@codemirror/state';
import DOMPurify from 'dompurify';
import katex from 'katex';

export interface LivePreviewCallbacks {
  readonly onOpenLink: (target: string) => void;
  readonly resolveAssetUrl: (rawRef: string) => Promise<string | null>;
}

class BulletMarkerWidget extends WidgetType {
  override eq() {
    return true;
  }

  toDOM(): HTMLElement {
    const span = document.createElement('span');
    span.className = 'cm-live-bullet';
    span.setAttribute('aria-hidden', 'true');
    span.textContent = '•';
    return span;
  }
}

class HorizontalRuleWidget extends WidgetType {
  override eq() {
    return true;
  }

  toDOM(): HTMLElement {
    const hr = document.createElement('span');
    hr.className = 'cm-live-hr';
    hr.setAttribute('aria-hidden', 'true');
    return hr;
  }
}

class CheckboxWidget extends WidgetType {
  constructor(
    private readonly checked: boolean,
    private readonly pos: number
  ) {
    super();
  }

  override eq(other: CheckboxWidget) {
    return other.checked === this.checked && other.pos === this.pos;
  }

  toDOM(view: EditorView): HTMLElement {
    const input = document.createElement('input');
    input.type = 'checkbox';
    input.checked = this.checked;
    input.className = 'cm-live-checkbox';
    input.setAttribute('aria-label', this.checked ? '已完成任务' : '未完成任务');
    input.onmousedown = (e) => {
      e.preventDefault();
      const livePos = (() => {
        try {
          return view.posAtDOM(input);
        } catch {
          return this.pos;
        }
      })();
      const currentMark = view.state.doc.sliceString(livePos, livePos + 3);
      const from = /^\[[ xX]\]$/.test(currentMark) ? livePos : this.pos;
      const nextMark = this.checked ? '[ ]' : '[x]';
      view.dispatch({
        changes: { from, to: from + 3, insert: nextMark },
      });
    };
    return input;
  }

  override ignoreEvent() {
    return false;
  }
}

class WikiLinkWidget extends WidgetType {
  constructor(
    private readonly target: string,
    private readonly label: string,
    private readonly onOpen: (target: string) => void
  ) {
    super();
  }

  override eq(other: WikiLinkWidget) {
    return other.target === this.target && other.label === this.label;
  }

  toDOM(): HTMLElement {
    const btn = document.createElement('button');
    btn.type = 'button';
    btn.className = 'cm-live-wikilink doc-wikilink';
    btn.textContent = this.label;
    btn.title = `打开引用：${this.target}`;
    btn.onmousedown = (e) => {
      e.preventDefault();
      this.onOpen(this.target);
    };
    return btn;
  }

  override ignoreEvent() {
    return false;
  }
}

class InlineMathWidget extends WidgetType {
  constructor(private readonly latex: string) {
    super();
  }

  override eq(other: InlineMathWidget) {
    return other.latex === this.latex;
  }

  toDOM(): HTMLElement {
    const span = document.createElement('span');
    span.className = 'cm-live-math';
    try {
      const rendered = katex.renderToString(this.latex, {
        throwOnError: false,
        displayMode: false,
      });
      span.innerHTML = DOMPurify.sanitize(rendered);
    } catch {
      span.textContent = `$${this.latex}$`;
    }
    return span;
  }
}

class BlockMathWidget extends WidgetType {
  constructor(
    private readonly latex: string,
    private readonly sourceFrom: number
  ) {
    super();
  }

  override eq(other: BlockMathWidget) {
    return other.latex === this.latex && other.sourceFrom === this.sourceFrom;
  }

  toDOM(view: EditorView): HTMLElement {
    const wrap = document.createElement('div');
    wrap.className = 'cm-live-math-block';
    wrap.title = '点击编辑公式源码';
    try {
      const rendered = katex.renderToString(this.latex, {
        throwOnError: false,
        displayMode: true,
      });
      wrap.innerHTML = DOMPurify.sanitize(rendered);
    } catch {
      wrap.textContent = `$$\n${this.latex}\n$$`;
    }
    wrap.addEventListener('mousedown', (e) => {
      e.preventDefault();
      e.stopPropagation();
      view.dispatch({
        selection: { anchor: this.sourceFrom },
        scrollIntoView: true,
      });
      view.focus();
    });
    return wrap;
  }

  override ignoreEvent() {
    return false;
  }
}

class ExternalLinkWidget extends WidgetType {
  constructor(
    private readonly label: string,
    private readonly url: string
  ) {
    super();
  }

  override eq(other: ExternalLinkWidget) {
    return other.label === this.label && other.url === this.url;
  }

  toDOM(): HTMLElement {
    const a = document.createElement('a');
    a.className = 'cm-live-link';
    a.textContent = this.label;
    a.title = `${this.url}（点击打开）`;
    const safeHref = /^(?:https?:|mailto:|\/|#)/i.test(this.url.trim())
      ? this.url.trim()
      : '#';
    a.href = safeHref;
    a.target = /^https?:/i.test(safeHref) ? '_blank' : '';
    a.rel = 'noopener noreferrer';
    a.addEventListener('mousedown', (e) => {
      if (e.button === 0 && safeHref !== '#') {
        e.stopPropagation();
      }
    });
    return a;
  }

  override ignoreEvent() {
    return false;
  }
}

function splitMarkdownTableRow(rowText: string): string[] {
  const trimmed = rowText.trim().replace(/^\|/, '').replace(/\|$/, '');
  return trimmed.split('|').map((cell) => cell.trim());
}

function parseTableAlignments(delimiterRow: string): Array<'left' | 'center' | 'right'> {
  return splitMarkdownTableRow(delimiterRow).map((cell) => {
    const c = cell.trim();
    if (c.startsWith(':') && c.endsWith(':')) return 'center';
    if (c.endsWith(':')) return 'right';
    return 'left';
  });
}

class TablePreviewWidget extends WidgetType {
  constructor(
    private readonly rawMarkdown: string,
    private readonly sourceFrom: number
  ) {
    super();
  }

  override eq(other: TablePreviewWidget) {
    return other.rawMarkdown === this.rawMarkdown && other.sourceFrom === this.sourceFrom;
  }

  toDOM(view: EditorView): HTMLElement {
    const wrap = document.createElement('div');
    wrap.className = 'cm-live-table-wrap';
    wrap.title = '点击编辑表格源码';

    const lines = this.rawMarkdown
      .split(/\r?\n/)
      .map((l) => l.trim())
      .filter((l) => l.length > 0);

    if (lines.length < 2) {
      wrap.textContent = this.rawMarkdown;
      return wrap;
    }

    const headers = splitMarkdownTableRow(lines[0]!);
    const aligns = parseTableAlignments(lines[1]!);
    const bodyRows = lines.slice(2).map(splitMarkdownTableRow);

    const table = document.createElement('table');
    table.className = 'cm-live-table';

    const thead = document.createElement('thead');
    const headTr = document.createElement('tr');
    headers.forEach((h, idx) => {
      const th = document.createElement('th');
      th.style.textAlign = aligns[idx] ?? 'left';
      th.textContent = h;
      headTr.appendChild(th);
    });
    thead.appendChild(headTr);
    table.appendChild(thead);

    if (bodyRows.length > 0) {
      const tbody = document.createElement('tbody');
      bodyRows.forEach((cells) => {
        const tr = document.createElement('tr');
        headers.forEach((_, idx) => {
          const td = document.createElement('td');
          td.style.textAlign = aligns[idx] ?? 'left';
          td.textContent = cells[idx] ?? '';
          tr.appendChild(td);
        });
        tbody.appendChild(tr);
      });
      table.appendChild(tbody);
    }

    wrap.appendChild(table);
    wrap.addEventListener('mousedown', (e) => {
      e.preventDefault();
      e.stopPropagation();
      view.dispatch({
        selection: { anchor: this.sourceFrom },
        scrollIntoView: true,
      });
      view.focus();
    });
    return wrap;
  }

  override ignoreEvent() {
    return false;
  }
}

class CalloutBadgeWidget extends WidgetType {
  constructor(
    private readonly kind: string,
    private readonly title: string
  ) {
    super();
  }

  override eq(other: CalloutBadgeWidget) {
    return other.kind === this.kind && other.title === this.title;
  }

  toDOM(): HTMLElement {
    const span = document.createElement('span');
    span.className = `cm-live-callout-badge cm-live-callout-${this.kind}`;
    span.textContent = this.title;
    return span;
  }
}

function parseImageMeta(rawAlt: string): {
  cleanAlt: string;
  widthPercent: number;
  align: 'left' | 'center' | 'right';
} {
  const parts = rawAlt.split('|');
  let widthPercent = 100;
  let align: 'left' | 'center' | 'right' = 'center';
  const kept: string[] = [];
  for (const part of parts) {
    const trimmed = part.trim();
    const pctMatch = /^(\d{1,3})%$/.exec(trimmed);
    if (pctMatch) {
      widthPercent = Math.min(100, Math.max(15, Number(pctMatch[1])));
      continue;
    }
    if (trimmed === 'left' || trimmed === 'center' || trimmed === 'right') {
      align = trimmed;
      continue;
    }
    kept.push(part);
  }
  return { cleanAlt: kept.join('|'), widthPercent, align };
}

function formatImageMarkdown(
  cleanAlt: string,
  rawSrc: string,
  widthPercent: number,
  align: 'left' | 'center' | 'right'
): string {
  const tokens: string[] = [];
  if (cleanAlt) tokens.push(cleanAlt);
  if (widthPercent !== 100 || align !== 'center') {
    tokens.push(`${widthPercent}%`);
    if (align !== 'center') tokens.push(align);
  }
  return `![${tokens.join('|')}](${rawSrc})`;
}

class InlineImagePreviewWidget extends WidgetType {
  private readonly meta: ReturnType<typeof parseImageMeta>;

  constructor(
    private readonly rawSrc: string,
    private readonly rawAlt: string,
    private readonly matchFrom: number,
    private readonly matchTo: number,
    private readonly resolveAssetUrl: (rawRef: string) => Promise<string | null>
  ) {
    super();
    this.meta = parseImageMeta(rawAlt);
  }

  override eq(other: InlineImagePreviewWidget) {
    return (
      other.rawSrc === this.rawSrc &&
      other.rawAlt === this.rawAlt &&
      other.matchFrom === this.matchFrom &&
      other.matchTo === this.matchTo
    );
  }

  override ignoreEvent(): boolean {
    return true;
  }

  toDOM(view: EditorView): HTMLElement {
    const { cleanAlt, widthPercent, align } = this.meta;
    const wrap = document.createElement('div');
    wrap.className = `cm-live-image-wrap is-align-${align}`;

    const box = document.createElement('div');
    box.className = 'cm-live-image-box';
    box.style.width = `${widthPercent}%`;

    const commitUpdate = (
      nextWidth: number,
      nextAlign: 'left' | 'center' | 'right',
      nextAlt: string = cleanAlt
    ) => {
      const nextText = formatImageMarkdown(nextAlt, this.rawSrc, nextWidth, nextAlign);
      view.dispatch({
        changes: { from: this.matchFrom, to: this.matchTo, insert: nextText },
      });
    };

    const deleteImage = () => {
      const line = view.state.doc.lineAt(this.matchFrom);
      const from = line.from;
      const to = line.to < view.state.doc.length ? line.to + 1 : line.to;
      view.dispatch({ changes: { from, to, insert: '' } });
    };

    // 顶部悬浮快捷调节工具条
    const toolbar = document.createElement('div');
    toolbar.className = 'cm-live-image-toolbar';
    toolbar.addEventListener('mousedown', (e) => e.stopPropagation());

    const alignItems: Array<{ value: 'left' | 'center' | 'right'; title: string; svg: string }> = [
      {
        value: 'left',
        title: '左对齐',
        svg: '<svg viewBox="0 0 24 24" width="14" height="14" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round"><line x1="3" y1="6" x2="21" y2="6"/><line x1="3" y1="12" x2="15" y2="12"/><line x1="3" y1="18" x2="18" y2="18"/></svg>',
      },
      {
        value: 'center',
        title: '居中',
        svg: '<svg viewBox="0 0 24 24" width="14" height="14" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round"><line x1="3" y1="6" x2="21" y2="6"/><line x1="6" y1="12" x2="18" y2="12"/><line x1="4" y1="18" x2="20" y2="18"/></svg>',
      },
      {
        value: 'right',
        title: '右对齐',
        svg: '<svg viewBox="0 0 24 24" width="14" height="14" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round"><line x1="3" y1="6" x2="21" y2="6"/><line x1="9" y1="12" x2="21" y2="12"/><line x1="6" y1="18" x2="21" y2="18"/></svg>',
      },
    ];

    for (const item of alignItems) {
      const btn = document.createElement('button');
      btn.type = 'button';
      btn.title = item.title;
      btn.className = `cm-live-image-tool-btn${align === item.value ? ' is-active' : ''}`;
      btn.innerHTML = item.svg;
      btn.addEventListener('click', (e) => {
        e.preventDefault();
        e.stopPropagation();
        commitUpdate(widthPercent, item.value);
      });
      toolbar.appendChild(btn);
    }

    const sep1 = document.createElement('span');
    sep1.className = 'cm-live-image-tool-sep';
    toolbar.appendChild(sep1);

    for (const pct of [25, 50, 75, 100]) {
      const btn = document.createElement('button');
      btn.type = 'button';
      btn.className = `cm-live-image-tool-pct${widthPercent === pct ? ' is-active' : ''}`;
      btn.textContent = `${pct}%`;
      btn.addEventListener('click', (e) => {
        e.preventDefault();
        e.stopPropagation();
        commitUpdate(pct, align);
      });
      toolbar.appendChild(btn);
    }

    const sep2 = document.createElement('span');
    sep2.className = 'cm-live-image-tool-sep';
    toolbar.appendChild(sep2);

    const captionDisplayText = cleanAlt && cleanAlt !== '图片' ? cleanAlt : '';
    const captionSlot = document.createElement('div');
    captionSlot.className = 'cm-live-image-caption-slot';

    const openCaptionInput = () => {
      box.classList.add('is-selected');
      captionSlot.innerHTML = '';
      const input = document.createElement('input');
      input.type = 'text';
      input.className = 'cm-live-image-caption-input';
      input.placeholder = '输入图片描述…';
      input.value = captionDisplayText;
      let committed = false;
      const commit = () => {
        if (committed) return;
        committed = true;
        const next = input.value.trim();
        if (next !== cleanAlt) {
          commitUpdate(widthPercent, align, next);
        } else {
          renderCaptionDisplay();
        }
      };
      input.addEventListener('mousedown', (ev) => ev.stopPropagation());
      input.addEventListener('click', (ev) => ev.stopPropagation());
      input.addEventListener('keydown', (ev) => {
        ev.stopPropagation();
        if (ev.key === 'Enter') {
          ev.preventDefault();
          commit();
        } else if (ev.key === 'Escape') {
          ev.preventDefault();
          committed = true;
          renderCaptionDisplay();
        }
      });
      input.addEventListener('blur', commit);
      captionSlot.appendChild(input);
      window.requestAnimationFrame(() => {
        input.focus();
        input.select();
      });
    };

    const renderCaptionDisplay = () => {
      captionSlot.innerHTML = '';
      if (!captionDisplayText) return;
      const cap = document.createElement('div');
      cap.className = 'cm-live-image-caption';
      cap.title = '点击编辑图片描述';
      cap.textContent = captionDisplayText;
      cap.addEventListener('click', (ev) => {
        ev.preventDefault();
        ev.stopPropagation();
        openCaptionInput();
      });
      captionSlot.appendChild(cap);
    };
    renderCaptionDisplay();

    const descBtn = document.createElement('button');
    descBtn.type = 'button';
    descBtn.title = captionDisplayText ? '编辑图片描述' : '增加图片描述';
    descBtn.className = `cm-live-image-tool-btn${captionDisplayText ? ' is-active' : ''}`;
    descBtn.innerHTML =
      '<svg viewBox="0 0 24 24" width="14" height="14" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round"><path d="M21 15a2 2 0 0 1-2 2H7l-4 4V5a2 2 0 0 1 2-2h14a2 2 0 0 1 2 2z"/><path d="M13 8H7"/><path d="M17 12H7"/></svg>';
    descBtn.addEventListener('click', (e) => {
      e.preventDefault();
      e.stopPropagation();
      openCaptionInput();
    });
    toolbar.appendChild(descBtn);

    const copyBtn = document.createElement('button');
    copyBtn.type = 'button';
    copyBtn.title = '复制图片路径';
    copyBtn.className = 'cm-live-image-tool-btn';
    copyBtn.innerHTML =
      '<svg viewBox="0 0 24 24" width="14" height="14" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round"><rect x="9" y="9" width="13" height="13" rx="2" ry="2"/><path d="M5 15H4a2 2 0 0 1-2-2V4a2 2 0 0 1 2-2h9a2 2 0 0 1 2 2v1"/></svg>';
    copyBtn.addEventListener('click', (e) => {
      e.preventDefault();
      e.stopPropagation();
      void navigator.clipboard?.writeText(this.rawSrc);
    });
    toolbar.appendChild(copyBtn);

    const delBtn = document.createElement('button');
    delBtn.type = 'button';
    delBtn.title = '删除图片';
    delBtn.className = 'cm-live-image-tool-btn is-danger';
    delBtn.innerHTML =
      '<svg viewBox="0 0 24 24" width="14" height="14" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round"><polyline points="3 6 5 6 21 6"/><path d="M19 6l-1 14a2 2 0 0 1-2 2H8a2 2 0 0 1-2-2L5 6"/><path d="M10 11v6"/><path d="M14 11v6"/><path d="M9 6V4a1 1 0 0 1 1-1h4a1 1 0 0 1 1 1v2"/></svg>';
    delBtn.addEventListener('click', (e) => {
      e.preventDefault();
      e.stopPropagation();
      deleteImage();
    });
    toolbar.appendChild(delBtn);

    const frame = document.createElement('div');
    frame.className = 'cm-live-image-frame';

    const img = document.createElement('img');
    img.alt = '';
    img.draggable = false;
    img.className = 'cm-live-image';
    img.loading = 'lazy';

    const badge = document.createElement('div');
    badge.className = 'cm-live-image-badge';
    badge.style.display = 'none';

    frame.appendChild(img);
    frame.appendChild(badge);

    // 四个角缩放手柄
    const corners: Array<'nw' | 'ne' | 'sw' | 'se'> = ['nw', 'ne', 'sw', 'se'];
    for (const corner of corners) {
      const handle = document.createElement('div');
      handle.className = `cm-live-image-handle is-${corner}`;
      handle.addEventListener('mousedown', (e) => {
        e.preventDefault();
        e.stopPropagation();
        box.classList.add('is-selected');
        const containerWidth = wrap.getBoundingClientRect().width || 680;
        const startX = e.clientX;
        const startPct = widthPercent;
        const isLeft = corner === 'nw' || corner === 'sw';
        const multiplier = align === 'center' ? 2 : 1;
        let latestPct = startPct;

        const onMove = (moveEvent: MouseEvent) => {
          const deltaX = moveEvent.clientX - startX;
          const signedDelta = isLeft ? -deltaX : deltaX;
          const deltaPct = ((signedDelta * multiplier) / containerWidth) * 100;
          latestPct = Math.round(Math.min(100, Math.max(15, startPct + deltaPct)));
          box.style.width = `${latestPct}%`;
          badge.textContent = `${latestPct}%`;
          badge.style.display = 'block';
        };

        const onUp = () => {
          window.removeEventListener('mousemove', onMove);
          window.removeEventListener('mouseup', onUp);
          badge.style.display = 'none';
          if (latestPct !== startPct) {
            commitUpdate(latestPct, align);
          }
        };

        window.addEventListener('mousemove', onMove);
        window.addEventListener('mouseup', onUp);
      });
      frame.appendChild(handle);
    }

    box.addEventListener('click', (e) => {
      e.stopPropagation();
      box.classList.add('is-selected');
      const onOutside = (ev: MouseEvent) => {
        if (!box.contains(ev.target as Node)) {
          box.classList.remove('is-selected');
          document.removeEventListener('mousedown', onOutside);
        }
      };
      document.addEventListener('mousedown', onOutside);
    });

    box.appendChild(toolbar);
    box.appendChild(frame);
    box.appendChild(captionSlot);
    wrap.appendChild(box);

    if (/^https?:\/\//i.test(this.rawSrc)) {
      img.src = this.rawSrc;
    } else {
      void this.resolveAssetUrl(this.rawSrc).then((url) => {
        if (url) {
          img.src = url;
        } else {
          const err = document.createElement('div');
          err.className = 'cm-live-image-error';
          err.textContent = '无法加载本地图片';
          frame.replaceChild(err, img);
        }
      });
    }
    return wrap;
  }
}

class EmptyFormatHintWidget extends WidgetType {
  constructor(private readonly label: string) {
    super();
  }

  override eq(other: EmptyFormatHintWidget): boolean {
    return this.label === other.label;
  }

  toDOM(): HTMLElement {
    const span = document.createElement('span');
    span.className = 'cm-live-format-hint';
    span.textContent = this.label;
    return span;
  }

  override ignoreEvent(): boolean {
    return true;
  }
}

const HEADING_HINT_LABELS: Record<number, string> = {
  1: 'H1',
  2: 'H2',
  3: 'H3',
  4: 'H4',
  5: 'H5',
};

const CALLOUT_TITLES: Record<string, string> = {
  note: '说明',
  tip: '提示',
  important: '重要',
  warning: '注意',
  caution: '警告',
};

function buildLiveDecorations(
  view: EditorView,
  callbacks: LivePreviewCallbacks
): DecorationSet {
  const decos: Range<Decoration>[] = [];
  const doc = view.state.doc;

  // 仅对可视区行范围构建装饰，同时轻量追踪可视区之前的代码围栏与 Frontmatter 状态
  const visibleRanges = view.visibleRanges;
  if (visibleRanges.length === 0) {
    return Decoration.none;
  }
  const minVisibleLine = doc.lineAt(visibleRanges[0]!.from).number;
  const maxVisibleLine = doc.lineAt(visibleRanges[visibleRanges.length - 1]!.to).number;

  // 当前光标/选区范围，用于对光标所在语法回显源码（方便键盘编辑、避免退格误删）
  const selectionRanges = view.state.selection.ranges;
  const selectionTouches = (from: number, to: number) =>
    selectionRanges.some((r) => r.from <= to && r.to >= from);

  // 使用 Lezer AST 在可视范围内精确识别 InlineCode / Link / Table，避免误渲染行内代码与重复扫描
  const tree = syntaxTree(view.state);
  const astInlineCodeRanges: Array<[number, number]> = [];
  const astLinkNodes: Array<{ from: number; to: number }> = [];
  const astTableRanges: Array<[number, number]> = [];
  for (const vr of visibleRanges) {
    tree.iterate({
      from: vr.from,
      to: vr.to,
      enter(node) {
        if (node.name === 'InlineCode') {
          astInlineCodeRanges.push([node.from, node.to]);
          return false;
        }
        if (node.name === 'Link') {
          astLinkNodes.push({ from: node.from, to: node.to });
        } else if (node.name === 'Table') {
          astTableRanges.push([node.from, node.to]);
          return false;
        }
      },
    });
  }
  const inTableRange = (pos: number) =>
    astTableRanges.some(([a, b]) => pos >= a && pos <= b);

  let fenceChar: string | null = null;
  let fenceLen = 0;
  let inFrontmatter = false;

  for (let lineNo = 1; lineNo <= maxVisibleLine; lineNo += 1) {
    const line = doc.line(lineNo);
    const trimmed = line.text.trim();

    if (lineNo === 1 && trimmed === '---') {
      inFrontmatter = true;
      continue;
    }
    if (inFrontmatter) {
      if (trimmed === '---') inFrontmatter = false;
      continue;
    }

    const fenceMatch = /^(`{3,}|~{3,})/.exec(trimmed);
    if (fenceMatch) {
      const marker = fenceMatch[1]!;
      if (!fenceChar) {
        fenceChar = marker[0]!;
        fenceLen = marker.length;
      } else if (
        marker[0] === fenceChar &&
        marker.length >= fenceLen &&
        trimmed.length === marker.length
      ) {
        fenceChar = null;
        fenceLen = 0;
      }
      if (lineNo >= minVisibleLine) {
        decos.push(Decoration.line({ class: 'cm-live-code-fence' }).range(line.from));
      }
      continue;
    }

    if (lineNo < minVisibleLine) {
      continue;
    }

    if (fenceChar) {
      decos.push(Decoration.line({ class: 'cm-live-code-line' }).range(line.from));
      continue;
    }

    // 记录当前行已经替换的局部范围，避免重叠
    const occupied: Array<[number, number]> = [];
    const overlaps = (from: number, to: number) =>
      occupied.some(([a, b]) => from < b && to > a);

    // 优先将 Lezer AST 识别出的行内代码加入 occupied，彻底阻止其内部误渲染双链/图片/强调/公式
    for (const [icFrom, icTo] of astInlineCodeRanges) {
      if (icFrom < line.to && icTo > line.from) {
        const start = Math.max(icFrom, line.from);
        const end = Math.min(icTo, line.to);
        if (end - start >= 2 && doc.sliceString(start, start + 1) === '`' && doc.sliceString(end - 1, end) === '`') {
          if (selectionTouches(start, end)) {
            decos.push(Decoration.mark({ class: 'cm-live-marker-muted' }).range(start, start + 1));
            decos.push(Decoration.mark({ class: 'cm-live-inline-code' }).range(start + 1, end - 1));
            decos.push(Decoration.mark({ class: 'cm-live-marker-muted' }).range(end - 1, end));
          } else {
            decos.push(Decoration.replace({}).range(start, start + 1));
            decos.push(Decoration.mark({ class: 'cm-live-inline-code' }).range(start + 1, end - 1));
            decos.push(Decoration.replace({}).range(end - 1, end));
          }
        } else {
          decos.push(Decoration.mark({ class: 'cm-live-inline-code' }).range(start, end));
        }
        occupied.push([start, end]);
      }
    }

    // 如果当前行位于非激活表格内（已由 StateField 渲染为块级表格），跳过行内正则装饰
    if (inTableRange(line.from)) {
      const tableRange = astTableRanges.find(([a, b]) => line.from >= a && line.from <= b);
      if (tableRange && !selectionTouches(tableRange[0], tableRange[1])) {
        continue;
      }
    }

    // 单行块级公式 $$expr$$（失焦时渲染为居中公式）
    const singleBlockMath = /^\s*\$\$(.+?)\$\$\s*$/.exec(line.text);
    if (singleBlockMath && singleBlockMath[1]?.trim()) {
      if (selectionTouches(line.from, line.to)) {
        decos.push(Decoration.mark({ class: 'cm-live-source-reveal' }).range(line.from, line.to));
      } else {
        decos.push(
          Decoration.replace({
            widget: new BlockMathWidget(singleBlockMath[1].trim(), line.from),
          }).range(line.from, line.to)
        );
      }
      continue;
    }

    // 块级对齐标签：<div align="center">内容</div> 或 <p align="right">内容</p>
    const alignMatch = /^<(div|p)\s+align="(left|center|right)">(.*)<\/\1>$/i.exec(line.text);
    if (alignMatch) {
      const align = alignMatch[2]!.toLowerCase();
      decos.push(Decoration.line({ class: `cm-live-align-${align}` }).range(line.from));
      const openTagLen = alignMatch[0].indexOf('>') + 1;
      const closeTagLen = alignMatch[1]!.length + 3;
      const openFrom = line.from;
      const openTo = line.from + openTagLen;
      const closeFrom = line.to - closeTagLen;
      const closeTo = line.to;
      if (selectionTouches(line.from, line.to)) {
        decos.push(Decoration.mark({ class: 'cm-live-marker-muted' }).range(openFrom, openTo));
        decos.push(Decoration.mark({ class: 'cm-live-marker-muted' }).range(closeFrom, closeTo));
      } else {
        decos.push(Decoration.replace({}).range(openFrom, openTo));
        decos.push(Decoration.replace({}).range(closeFrom, closeTo));
      }
      occupied.push([openFrom, openTo]);
      occupied.push([closeFrom, closeTo]);
    }

    // 分割线 --- / *** / ___
    if (/^\s*(?:---+|\*\*\*+|___+)\s*$/.test(line.text)) {
      if (selectionTouches(line.from, line.to)) {
        decos.push(Decoration.mark({ class: 'cm-live-marker-muted' }).range(line.from, line.to));
      } else {
        decos.push(
          Decoration.replace({
            widget: new HorizontalRuleWidget(),
          }).range(line.from, line.to)
        );
      }
      continue;
    }

    // 标题行：始终渲染为标题字号，光标所在行回显弱化的 "# " 前缀
    const headingMatch = /^(#{1,6})\s+/.exec(line.text);
    if (headingMatch) {
      const level = headingMatch[1]!.length;
      const prefixEnd = line.from + headingMatch[0].length;
      decos.push(Decoration.line({ class: `cm-live-h${level}` }).range(line.from));
      if (selectionTouches(line.from, line.to)) {
        decos.push(Decoration.mark({ class: 'cm-live-marker-muted' }).range(line.from, prefixEnd));
      } else {
        decos.push(Decoration.replace({}).range(line.from, prefixEnd));
      }
      occupied.push([line.from, prefixEnd]);
      if (line.text.slice(headingMatch[0].length).length === 0) {
        decos.push(
          Decoration.widget({
            widget: new EmptyFormatHintWidget(HEADING_HINT_LABELS[level] ?? `H${level}`),
            side: 1,
          }).range(line.to)
        );
      }
    }

    // Callout 头部 > [!NOTE]
    const calloutMatch = /^>\s*\[!(NOTE|TIP|IMPORTANT|WARNING|CAUTION)\](?:\s+(.*))?$/i.exec(
      line.text
    );
    if (calloutMatch) {
      if (selectionTouches(line.from, line.to)) {
        decos.push(
          Decoration.mark({ class: 'cm-live-source-reveal' }).range(line.from, line.to)
        );
      } else {
        const kind = calloutMatch[1]!.toLowerCase();
        const title = calloutMatch[2]?.trim() || CALLOUT_TITLES[kind] || kind.toUpperCase();
        decos.push(
          Decoration.replace({
            widget: new CalloutBadgeWidget(kind, title),
          }).range(line.from, line.to)
        );
      }
      continue;
    }

    // 引用行 > ：始终呈现引用样式，光标所在行回显弱化的 "> "
    const quoteMatch = /^>\s?/.exec(line.text);
    if (quoteMatch) {
      const prefixEnd = line.from + quoteMatch[0].length;
      decos.push(Decoration.line({ class: 'cm-live-quote-line' }).range(line.from));
      if (selectionTouches(line.from, line.to)) {
        decos.push(Decoration.mark({ class: 'cm-live-marker-muted' }).range(line.from, prefixEnd));
      } else {
        decos.push(Decoration.replace({}).range(line.from, prefixEnd));
      }
      occupied.push([line.from, prefixEnd]);
      if (line.text.slice(quoteMatch[0].length).length === 0) {
        decos.push(
          Decoration.widget({
            widget: new EmptyFormatHintWidget('引用内容'),
            side: 1,
          }).range(line.to)
        );
      }
    }

    // 任务列表复选框：- [ ] / - [x] 失焦渲染复选框，光标落在前缀内回显源码
    const taskMatch = /^(\s*)([-*+]\s+)(\[[ xX]\])(\s?)/.exec(line.text);
    if (taskMatch) {
      const markerStart = line.from + taskMatch[1]!.length;
      const boxStart = markerStart + taskMatch[2]!.length;
      const boxEnd = boxStart + 3;
      const checked = taskMatch[3]!.toLowerCase() === '[x]';
      if (selectionTouches(markerStart, boxEnd)) {
        decos.push(Decoration.mark({ class: 'cm-live-marker-muted' }).range(markerStart, boxEnd));
      } else {
        decos.push(
          Decoration.replace({
            widget: new CheckboxWidget(checked, boxStart),
          }).range(markerStart, boxEnd)
        );
      }
      occupied.push([markerStart, boxEnd]);
      if (line.text.slice(taskMatch[0].length).length === 0) {
        decos.push(
          Decoration.widget({
            widget: new EmptyFormatHintWidget('待办事项'),
            side: 1,
          }).range(line.to)
        );
      }
    } else {
      // 无序列表：失焦显示圆点，光标落在标记上回显源码
      const bulletMatch = /^(\s*)([-*+])(\s+)/.exec(line.text);
      if (bulletMatch) {
        const markerStart = line.from + bulletMatch[1]!.length;
        const markerEnd = markerStart + bulletMatch[2]!.length;
        if (selectionTouches(markerStart, markerEnd)) {
          decos.push(
            Decoration.mark({ class: 'cm-live-marker-muted' }).range(markerStart, markerEnd)
          );
        } else {
          decos.push(
            Decoration.replace({
              widget: new BulletMarkerWidget(),
            }).range(markerStart, markerEnd)
          );
        }
        occupied.push([markerStart, markerEnd]);
        if (line.text.slice(bulletMatch[0].length).length === 0) {
          decos.push(
            Decoration.widget({
              widget: new EmptyFormatHintWidget('无序列表'),
              side: 1,
            }).range(line.to)
          );
        }
      } else {
        // 有序列表：编号样式与空行格式提示（不额外缩进）
        const orderedMatch = /^(\s*)(\d+\.)(\s+)/.exec(line.text);
        if (orderedMatch) {
          const markerStart = line.from + orderedMatch[1]!.length;
          const markerEnd = markerStart + orderedMatch[2]!.length;
          decos.push(
            Decoration.mark({ class: 'cm-live-ol-marker' }).range(markerStart, markerEnd)
          );
          if (line.text.slice(orderedMatch[0].length).length === 0) {
            decos.push(
              Decoration.widget({
                widget: new EmptyFormatHintWidget('有序列表'),
                side: 1,
              }).range(line.to)
            );
          }
        }
      }
    }

    // 图片行预览：![alt](src)（支持同一行多张图片，失焦渲染图片，光标重叠时回显源码便于修改）
    for (const imgMatch of line.text.matchAll(/!\[([^\]]*)\]\(([^)\s]+)\)/g)) {
      const start = line.from + (imgMatch.index ?? 0);
      const end = start + imgMatch[0].length;
      if (overlaps(start, end)) continue;
      if (selectionTouches(start, end)) {
        decos.push(Decoration.mark({ class: 'cm-live-source-reveal' }).range(start, end));
      } else {
        decos.push(
          Decoration.replace({
            widget: new InlineImagePreviewWidget(
              imgMatch[2]!,
              imgMatch[1]!,
              start,
              end,
              callbacks.resolveAssetUrl
            ),
          }).range(start, end)
        );
      }
      occupied.push([start, end]);
    }

    // 普通 Markdown 链接 [text](url)（基于 Lezer AST Link 节点）
    for (const linkNode of astLinkNodes) {
      if (linkNode.from < line.from || linkNode.to > line.to) continue;
      if (overlaps(linkNode.from, linkNode.to)) continue;
      const rawLink = doc.sliceString(linkNode.from, linkNode.to);
      const parsedLink = /^\[([^\]]+)\]\(([^)\s]+)\)$/.exec(rawLink);
      if (!parsedLink) continue;
      if (selectionTouches(linkNode.from, linkNode.to)) {
        decos.push(
          Decoration.mark({ class: 'cm-live-source-reveal' }).range(linkNode.from, linkNode.to)
        );
      } else {
        decos.push(
          Decoration.replace({
            widget: new ExternalLinkWidget(parsedLink[1]!, parsedLink[2]!),
          }).range(linkNode.from, linkNode.to)
        );
      }
      occupied.push([linkNode.from, linkNode.to]);
    }

    // 双向链接 [[target|alias]]（失焦以链接样式展示，光标重叠时回显源码）
    for (const m of line.text.matchAll(/\[\[([^\]|]+)(?:\|([^\]]+))?\]\]/g)) {
      const start = line.from + (m.index ?? 0);
      const end = start + m[0].length;
      if (overlaps(start, end)) continue;
      if (selectionTouches(start, end)) {
        decos.push(Decoration.mark({ class: 'cm-live-source-reveal' }).range(start, end));
      } else {
        const target = m[1]!.trim();
        const label = m[2]?.trim() || target;
        decos.push(
          Decoration.replace({
            widget: new WikiLinkWidget(target, label, callbacks.onOpenLink),
          }).range(start, end)
        );
      }
      occupied.push([start, end]);
    }

    // 行内代码 `code`
    for (const m of line.text.matchAll(/`([^`]+)`/g)) {
      const start = line.from + (m.index ?? 0);
      const end = start + m[0].length;
      if (overlaps(start, end)) continue;
      if (selectionTouches(start, end)) {
        decos.push(Decoration.mark({ class: 'cm-live-marker-muted' }).range(start, start + 1));
        decos.push(Decoration.mark({ class: 'cm-live-inline-code' }).range(start + 1, end - 1));
        decos.push(Decoration.mark({ class: 'cm-live-marker-muted' }).range(end - 1, end));
      } else {
        decos.push(Decoration.replace({}).range(start, start + 1));
        decos.push(Decoration.mark({ class: 'cm-live-inline-code' }).range(start + 1, end - 1));
        decos.push(Decoration.replace({}).range(end - 1, end));
      }
      occupied.push([start, end]);
    }

    // 粗体 **text**
    for (const m of line.text.matchAll(/\*\*([^*]+)\*\*/g)) {
      const start = line.from + (m.index ?? 0);
      const end = start + m[0].length;
      if (overlaps(start, end)) continue;
      if (selectionTouches(start, end)) {
        decos.push(Decoration.mark({ class: 'cm-live-marker-muted' }).range(start, start + 2));
        decos.push(Decoration.mark({ class: 'cm-live-strong' }).range(start + 2, end - 2));
        decos.push(Decoration.mark({ class: 'cm-live-marker-muted' }).range(end - 2, end));
      } else {
        decos.push(Decoration.replace({}).range(start, start + 2));
        decos.push(Decoration.mark({ class: 'cm-live-strong' }).range(start + 2, end - 2));
        decos.push(Decoration.replace({}).range(end - 2, end));
      }
      occupied.push([start, end]);
    }

    // 斜体 *text*（排除 **）
    for (const m of line.text.matchAll(/(?<!\*)\*(?!\*)([^*\n]+?)(?<!\*)\*(?!\*)/g)) {
      const start = line.from + (m.index ?? 0);
      const end = start + m[0].length;
      if (overlaps(start, end)) continue;
      if (selectionTouches(start, end)) {
        decos.push(Decoration.mark({ class: 'cm-live-marker-muted' }).range(start, start + 1));
        decos.push(Decoration.mark({ class: 'cm-live-italic' }).range(start + 1, end - 1));
        decos.push(Decoration.mark({ class: 'cm-live-marker-muted' }).range(end - 1, end));
      } else {
        decos.push(Decoration.replace({}).range(start, start + 1));
        decos.push(Decoration.mark({ class: 'cm-live-italic' }).range(start + 1, end - 1));
        decos.push(Decoration.replace({}).range(end - 1, end));
      }
      occupied.push([start, end]);
    }

    // 删除线 ~~text~~
    for (const m of line.text.matchAll(/~~([^~]+)~~/g)) {
      const start = line.from + (m.index ?? 0);
      const end = start + m[0].length;
      if (overlaps(start, end)) continue;
      if (selectionTouches(start, end)) {
        decos.push(Decoration.mark({ class: 'cm-live-marker-muted' }).range(start, start + 2));
        decos.push(Decoration.mark({ class: 'cm-live-strike' }).range(start + 2, end - 2));
        decos.push(Decoration.mark({ class: 'cm-live-marker-muted' }).range(end - 2, end));
      } else {
        decos.push(Decoration.replace({}).range(start, start + 2));
        decos.push(Decoration.mark({ class: 'cm-live-strike' }).range(start + 2, end - 2));
        decos.push(Decoration.replace({}).range(end - 2, end));
      }
      occupied.push([start, end]);
    }

    // 行内公式 $...$（失焦渲染公式，光标重叠时回显源码）
    for (const m of line.text.matchAll(/(?<!\$)\$(?!\$)([^$\n]+?)\$(?!\$)/g)) {
      const start = line.from + (m.index ?? 0);
      const end = start + m[0].length;
      if (overlaps(start, end)) continue;
      if (selectionTouches(start, end)) {
        decos.push(Decoration.mark({ class: 'cm-live-source-reveal' }).range(start, end));
      } else {
        decos.push(
          Decoration.replace({
            widget: new InlineMathWidget(m[1]!.trim()),
          }).range(start, end)
        );
      }
      occupied.push([start, end]);
    }
  }

  return Decoration.set(decos, true);
}

export function createMarkdownLivePreviewPlugin(callbacks: LivePreviewCallbacks) {
  return ViewPlugin.fromClass(
    class {
      decorations: DecorationSet;
      constructor(view: EditorView) {
        this.decorations = buildLiveDecorations(view, callbacks);
      }
      update(update: ViewUpdate) {
        if (update.docChanged || update.viewportChanged || update.selectionSet) {
          this.decorations = buildLiveDecorations(update.view, callbacks);
        }
      }
    },
    {
      decorations: (v) => v.decorations,
    }
  );
}

/**
 * 构建跨行块级预览装饰（GFM 表格 & 多行 $$...$$ 块级公式）
 * CodeMirror 6 要求跨行 replace({ block: true }) 必须通过 StateField 提供。
 */
function buildBlockDecorations(state: EditorState): DecorationSet {
  const decos: Range<Decoration>[] = [];
  const doc = state.doc;
  const selectionRanges = state.selection.ranges;
  const selectionTouches = (from: number, to: number) =>
    selectionRanges.some((r) => r.from <= to && r.to >= from);

  const tree = syntaxTree(state);
  const codeBlockRanges: Array<[number, number]> = [];
  const occupied: Array<[number, number]> = [];

  tree.iterate({
    enter(node) {
      if (node.name === 'FencedCode' || node.name === 'CodeBlock') {
        codeBlockRanges.push([node.from, node.to]);
        return false;
      }
      if (node.name === 'Table') {
        const from = node.from;
        const to = node.to;
        if (!selectionTouches(from, to)) {
          const raw = doc.sliceString(from, to);
          decos.push(
            Decoration.replace({
              widget: new TablePreviewWidget(raw, from),
              block: true,
            }).range(from, to)
          );
          occupied.push([from, to]);
        }
        return false;
      }
    },
  });

  const inCodeBlock = (pos: number) =>
    codeBlockRanges.some(([a, b]) => pos >= a && pos <= b);
  const overlapsOccupied = (from: number, to: number) =>
    occupied.some(([a, b]) => from < b && to > a);

  // 扫描多行块级公式 $$\n...\n$$
  let mathStartLine: number | null = null;
  for (let lineNo = 1; lineNo <= doc.lines; lineNo += 1) {
    const line = doc.line(lineNo);
    if (inCodeBlock(line.from)) {
      mathStartLine = null;
      continue;
    }
    if (line.text.trim() === '$$') {
      if (mathStartLine === null) {
        mathStartLine = lineNo;
      } else {
        const startLine = doc.line(mathStartLine);
        const from = startLine.from;
        const to = line.to;
        if (!overlapsOccupied(from, to) && !selectionTouches(from, to) && lineNo > mathStartLine + 1) {
          const bodyFrom = doc.line(mathStartLine + 1).from;
          const bodyTo = doc.line(lineNo - 1).to;
          const expr = doc.sliceString(bodyFrom, bodyTo).trim();
          if (expr) {
            decos.push(
              Decoration.replace({
                widget: new BlockMathWidget(expr, from),
                block: true,
              }).range(from, to)
            );
          }
        }
        mathStartLine = null;
      }
    }
  }

  return Decoration.set(decos, true);
}

export function createMarkdownBlockPreviewField() {
  return StateField.define<DecorationSet>({
    create(state) {
      return buildBlockDecorations(state);
    },
    update(value, tr) {
      if (
        tr.docChanged ||
        tr.selection ||
        syntaxTree(tr.startState) !== syntaxTree(tr.state)
      ) {
        return buildBlockDecorations(tr.state);
      }
      return value;
    },
    provide: (f) => EditorView.decorations.from(f),
  });
}
