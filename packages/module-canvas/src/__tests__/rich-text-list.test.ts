import { describe, expect, it } from 'vitest';
import {
  applyBackspaceKey,
  applyDeleteKey,
  applyEnterKey,
  deleteLineRange,
  insertTextAtLineRange,
  parseCanvasTextLines,
  serializeCanvasTextLines,
} from '../CanvasRichTextEditor';
import {
  isInlineStyleActiveInRange,
  remapInlineStylesByDiff,
  remapInlineStylesByLines,
  resolveTextStyleSegments,
  toggleInlineStyleInRange,
} from '../rich-text';
import { validateCanvasLinkUrl } from '../editor-utils';
import { exportCanvasToSvg } from '../export';
import { scaleMindmapFontSizes, updateMindmapNodeProps } from '../mindmap';
import {
  createEmptyCanvasDocument,
  createMindmapElement,
  createShapeElement,
  createStickyElement,
  parseCanvasDocument,
  serializeCanvasDocument,
} from '../model';

describe('CanvasRichTextEditor list prefix model', () => {
  it('parses ordered, unordered and plain lines into prefix + content', () => {
    const lines = parseCanvasTextLines('1. 第一项\n2. 第二项\n• 无序一\n  - 缩进项\n普通文本');
    expect(lines).toEqual([
      { kind: 'ordered', indent: '', prefix: '1. ', content: '第一项', orderedNum: 1 },
      { kind: 'ordered', indent: '', prefix: '2. ', content: '第二项', orderedNum: 2 },
      { kind: 'unordered', indent: '', prefix: '• ', content: '无序一', bullet: '•' },
      { kind: 'unordered', indent: '  ', prefix: '  - ', content: '缩进项', bullet: '-' },
      { kind: 'plain', indent: '', prefix: '', content: '普通文本' },
    ]);
    expect(serializeCanvasTextLines(lines)).toBe(
      '1. 第一项\n2. 第二项\n• 无序一\n  - 缩进项\n普通文本'
    );
  });

  it('continues ordered list on Enter and renumbers following items', () => {
    const lines = parseCanvasTextLines('1. 第一项\n2. 第二项');
    const res = applyEnterKey(lines, { line: 0, offset: 3 }, { line: 0, offset: 3 });
    expect(serializeCanvasTextLines(res.lines)).toBe('1. 第一项\n2. \n3. 第二项');
    expect(res.caret).toEqual({ line: 1, offset: 0 });
  });

  it('exits empty list item on Enter and renumbers following ordered items', () => {
    const lines = parseCanvasTextLines('1. 第一项\n2. \n3. 第三项');
    const res = applyEnterKey(lines, { line: 1, offset: 0 }, { line: 1, offset: 0 });
    expect(serializeCanvasTextLines(res.lines)).toBe('1. 第一项\n\n2. 第三项');
    expect(res.caret).toEqual({ line: 1, offset: 0 });

    const unord = parseCanvasTextLines('• 一\n• ');
    const resUnord = applyEnterKey(unord, { line: 1, offset: 0 }, { line: 1, offset: 0 });
    expect(serializeCanvasTextLines(resUnord.lines)).toBe('• 一\n');
  });

  it('removes entire list prefix on Backspace at content start (offset 0) and renumbers', () => {
    const lines = parseCanvasTextLines('1. 第一项\n2. 第二项\n3. 第三项');
    const res = applyBackspaceKey(lines, { line: 1, offset: 0 }, { line: 1, offset: 0 });
    expect(res).not.toBeNull();
    expect(serializeCanvasTextLines(res!.lines)).toBe('1. 第一项\n第二项\n2. 第三项');
    expect(res!.caret).toEqual({ line: 1, offset: 0 });

    const unord = parseCanvasTextLines('• 第一项');
    const resUnord = applyBackspaceKey(unord, { line: 0, offset: 0 }, { line: 0, offset: 0 });
    expect(resUnord).not.toBeNull();
    expect(serializeCanvasTextLines(resUnord!.lines)).toBe('第一项');
  });

  it('deletes multi-line content selection without corrupting prefix and renumbers ordered list', () => {
    const lines = parseCanvasTextLines('1. 甲乙丙\n2. 丁戊\n3. 己庚\n4. 辛壬');
    const res = deleteLineRange(lines, { line: 0, offset: 1 }, { line: 2, offset: 1 });
    expect(serializeCanvasTextLines(res.lines)).toBe('1. 甲庚\n2. 辛壬');
    expect(res.caret).toEqual({ line: 0, offset: 1 });
  });

  it('merges next line on Delete at line end and renumbers ordered list', () => {
    const lines = parseCanvasTextLines('1. 甲\n2. 乙\n3. 丙');
    const res = applyDeleteKey(lines, { line: 0, offset: 1 }, { line: 0, offset: 1 });
    expect(res).not.toBeNull();
    expect(serializeCanvasTextLines(res!.lines)).toBe('1. 甲乙\n2. 丙');
    expect(res!.caret).toEqual({ line: 0, offset: 1 });
  });

  it('inserts multi-line pasted text and parses list prefixes cleanly', () => {
    const lines = parseCanvasTextLines('1. 开头');
    const res = insertTextAtLineRange(
      lines,
      { line: 0, offset: 2 },
      { line: 0, offset: 2 },
      '追加\n• 子项'
    );
    expect(serializeCanvasTextLines(res.lines)).toBe('1. 开头追加\n• 子项');
    expect(res.caret).toEqual({ line: 1, offset: 2 });
  });
});

describe('rich-text partial inline styles', () => {
  const plainBase = { bold: false, italic: false, underline: false, strikethrough: false };

  it('applies and toggles bold/italic/strikethrough only on selected range', () => {
    const text = '你好世界测试';
    // 仅给 "世界" [2, 4) 加粗
    let runs = toggleInlineStyleInRange(text.length, plainBase, undefined, 2, 4, 'bold');
    expect(runs).toEqual([{ start: 2, end: 4, bold: true }]);
    expect(isInlineStyleActiveInRange(text.length, plainBase, runs, 2, 4, 'bold')).toBe(true);
    expect(isInlineStyleActiveInRange(text.length, plainBase, runs, 0, 2, 'bold')).toBe(false);

    // 给 "界测" [3, 5) 添加斜体与删除线
    runs = toggleInlineStyleInRange(text.length, plainBase, runs, 3, 5, 'italic');
    runs = toggleInlineStyleInRange(text.length, plainBase, runs, 3, 5, 'strikethrough');
    const segs = resolveTextStyleSegments(text.length, plainBase, runs);
    expect(segs).toEqual([
      { start: 0, end: 2, bold: false, italic: false, underline: false, strikethrough: false },
      { start: 2, end: 3, bold: true, italic: false, underline: false, strikethrough: false },
      { start: 3, end: 4, bold: true, italic: true, underline: false, strikethrough: true },
      { start: 4, end: 5, bold: false, italic: true, underline: false, strikethrough: true },
      { start: 5, end: 6, bold: false, italic: false, underline: false, strikethrough: false },
    ]);

    // 再次对 [2, 4) 切换加粗，应只取消 [2, 4) 的加粗，保留斜体和删除线
    runs = toggleInlineStyleInRange(text.length, plainBase, runs, 2, 4, 'bold');
    expect(isInlineStyleActiveInRange(text.length, plainBase, runs, 2, 4, 'bold')).toBe(false);
    expect(isInlineStyleActiveInRange(text.length, plainBase, runs, 3, 5, 'strikethrough')).toBe(
      true
    );
  });

  it('remaps inline style ranges when text is edited or toggled to list', () => {
    const baseRuns = [{ start: 2, end: 4, bold: true }];
    // 在头部插入两个字："你好世界" -> "前缀你好世界"
    const afterInsert = remapInlineStylesByDiff('你好世界', '前缀你好世界', baseRuns);
    expect(afterInsert).toEqual([{ start: 4, end: 6, bold: true }]);

    // 工具栏转为有序列表："你好世界\n第二行" -> "1. 你好世界\n2. 第二行"
    const afterList = remapInlineStylesByLines(
      '你好世界\n第二行',
      '1. 你好世界\n2. 第二行',
      baseRuns
    );
    expect(afterList).toEqual([{ start: 5, end: 7, bold: true }]);
  });
});

describe('validateCanvasLinkUrl', () => {
  it('accepts valid http/https, bare domains, localhost, IPv4, mailto and tel links', () => {
    expect(validateCanvasLinkUrl('https://example.com/docs?a=1').valid).toBe(true);
    expect(validateCanvasLinkUrl('http://localhost:3000/test').valid).toBe(true);
    expect(validateCanvasLinkUrl('www.feishu.cn/docx/abc').valid).toBe(true);
    expect(validateCanvasLinkUrl('192.168.1.1:8080').valid).toBe(true);
    expect(validateCanvasLinkUrl('mailto:user@example.com').valid).toBe(true);
    expect(validateCanvasLinkUrl('tel:+8613800138000').valid).toBe(true);
  });

  it('rejects empty, whitespace, plain words, malformed hosts and unsafe schemes', () => {
    expect(validateCanvasLinkUrl('').valid).toBe(false);
    expect(validateCanvasLinkUrl('   ').valid).toBe(false);
    expect(validateCanvasLinkUrl('hello world').valid).toBe(false);
    expect(validateCanvasLinkUrl('随便输入的文字').valid).toBe(false);
    expect(validateCanvasLinkUrl('example').valid).toBe(false);
    expect(validateCanvasLinkUrl('https://bad..domain.com').valid).toBe(false);
    expect(validateCanvasLinkUrl('javascript:alert(1)').valid).toBe(false);
    expect(validateCanvasLinkUrl('data:text/html,<script>').valid).toBe(false);
    expect(validateCanvasLinkUrl('mailto:invalid').valid).toBe(false);
  });
});

describe('rich text support across sticky, shape and mindmap nodes', () => {
  it('persists and parses rich text props on sticky, shape and mindmap nodes', () => {
    const doc = createEmptyCanvasDocument('富文本全元素测试');
    const sticky = {
      ...createStickyElement(20, 20, 1, '1. 便签加粗'),
      align: 'center' as const,
      blockType: 'quote' as const,
      linkUrl: 'https://example.com/sticky',
      inlineStyles: [{ start: 3, end: 5, bold: true, strikethrough: true }],
    };
    const shape = {
      ...createShapeElement(260, 20, 2, 'rounded-rect', '• 形状斜体'),
      align: 'left' as const,
      italic: true,
      underline: true,
      linkUrl: 'https://example.com/shape',
      inlineStyles: [{ start: 2, end: 4, bold: true }],
    };
    const rawMindmap = createMindmapElement({ x: 40, y: 260, zIndex: 3 });
    const mindmap = {
      ...rawMindmap,
      root: updateMindmapNodeProps(rawMindmap.root, rawMindmap.root.id, {
        text: '1. 中心节点',
        fontSize: 18,
        color: '#2563EB',
        blockType: 'quote',
        linkUrl: 'https://example.com/mindmap',
        inlineStyles: [{ start: 3, end: 5, bold: true, underline: true }],
      }),
    };
    doc.elements[sticky.id] = sticky;
    doc.elements[shape.id] = shape;
    doc.elements[mindmap.id] = mindmap;

    const roundtrip = parseCanvasDocument(serializeCanvasDocument(doc)).document;
    const rtSticky = roundtrip.elements[sticky.id];
    const rtShape = roundtrip.elements[shape.id];
    const rtMindmap = roundtrip.elements[mindmap.id];

    expect(rtSticky?.type === 'sticky' && rtSticky.linkUrl).toBe('https://example.com/sticky');
    expect(rtSticky?.type === 'sticky' && rtSticky.inlineStyles).toEqual(sticky.inlineStyles);
    expect(rtShape?.type === 'shape' && rtShape.align).toBe('left');
    expect(rtShape?.type === 'shape' && rtShape.underline).toBe(true);
    expect(rtMindmap?.type === 'mindmap' && rtMindmap.root.fontSize).toBe(18);
    expect(rtMindmap?.type === 'mindmap' && rtMindmap.root.linkUrl).toBe(
      'https://example.com/mindmap'
    );
    expect(rtMindmap?.type === 'mindmap' && rtMindmap.root.inlineStyles).toEqual([
      { start: 3, end: 5, bold: true, underline: true },
    ]);

    const svg = exportCanvasToSvg(roundtrip, { isDark: false });
    expect(svg).toContain('font-weight="700"');
    expect(svg).toContain('text-decoration="line-through"');
    expect(svg).toContain('text-decoration="underline"');
  });

  it('scales mindmap node font sizes proportionally on corner zoom', () => {
    const mm = createMindmapElement({ x: 0, y: 0, zIndex: 1 });
    const scaled = scaleMindmapFontSizes(mm.root, 1.5);
    expect(scaled.fontSize).toBe(23); // 15 * 1.5 = 22.5 -> 23
    expect(scaled.children[0]?.fontSize).toBe(20); // 13.5 * 1.5 = 20.25 -> 20
  });
});
