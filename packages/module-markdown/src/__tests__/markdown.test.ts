import { describe, expect, it } from 'vitest';
import { EditorState } from '@codemirror/state';
import { markdown, markdownLanguage } from '@codemirror/lang-markdown';
import {
  classifyMarkdownLink,
  extractMarkdownSemanticView,
  formatAlignBlock,
  formatImageMarkdown,
  formatVideoTag,
  parseAlignBlock,
  parseImageMeta,
  parseMarkdownFrontmatter,
  parseVideoTag,
  renderMarkdownToHtml,
  renderMarkdownToSafeHtml,
} from '../index';
import {
  getSemanticBlockLineRange,
  isSelectionWrappedWith,
  stripLineBlockWrapper,
} from '../markdown-editor-helpers';

describe('@sedge/module-markdown 渲染与语义解析', () => {
  it('应解析 YAML Frontmatter 而不污染正文', () => {
    const md = `---\ntags: [设计, 笔记]\nauthor: Sedge\n---\n# 正文标题\n\n正文段落。`;
    const parsed = parseMarkdownFrontmatter(md);
    expect(parsed.properties).toEqual([
      { key: 'tags', value: '[设计, 笔记]' },
      { key: 'author', value: 'Sedge' },
    ]);
    expect(parsed.body.trim().startsWith('# 正文标题')).toBe(true);
  });

  it('Unified 管线应准确渲染 GFM 表格、Callout、KaTeX 公式与 WikiLink', async () => {
    const md = [
      '# 架构验证',
      '',
      '> [!WARNING] 迁移注意',
      '> 变更前请备份。',
      '',
      '行内公式 $E = mc^2$ 与双链 [[开始使用/产品研发规划|研发规划]]。',
      '',
      '| 列1 | 列2 |',
      '| --- | --- |',
      '| A | B |',
    ].join('\n');

    const html = await renderMarkdownToHtml(md);
    expect(html).toContain('sedge-callout-warning');
    expect(html).toContain('迁移注意');
    expect(html).toContain('katex');
    expect(html).toContain('data-wikilink-target="开始使用/产品研发规划"');
    expect(html).toContain('<table>');
  });

  it('语义提取器应准确抽取标题行号锚点、标签与双向链接，并剥离语法噪音', () => {
    const view = extractMarkdownSemanticView(
      'notes/demo.md',
      [
        '---',
        'author: Sedge',
        '---',
        '# 标题一',
        '',
        '## 标题二',
        '',
        '关联 [[目标笔记]] #知识管理 ![图注|50%|left](.assets/2026-12/pic.png)',
      ].join('\n')
    );
    expect(view.title).toBe('标题一');
    expect(view.outline).toHaveLength(2);
    expect(view.outline[1]?.anchorId).toBe('line-6');
    expect(view.links).toContain('目标笔记');
    expect(view.tags).toContain('知识管理');
    expect(view.plainText).not.toContain('author: Sedge');
    expect(view.plainText).not.toContain('.assets/2026-12/pic.png');
    expect(view.plainText).toContain('图注');
  });
});

describe('@sedge/module-markdown syntax-spec 统一语法契约', () => {
  it('正确解析并格式化图片排版元数据、对齐块（含 justify）与视频标签', () => {
    expect(parseImageMeta('架构图|60%|left')).toEqual({
      cleanAlt: '架构图',
      widthPercent: 60,
      align: 'left',
    });
    expect(formatImageMarkdown('架构图', '.assets/a.png', 60, 'left')).toBe(
      '![架构图|60%|left](.assets/a.png)'
    );

    const aligned = formatAlignBlock('正文内容', 'justify');
    expect(aligned).toBe('<div align="justify">正文内容</div>');
    expect(parseAlignBlock(aligned)?.align).toBe('justify');
    expect(stripLineBlockWrapper(aligned)).toEqual({ text: '正文内容', align: 'justify' });

    const videoTag = formatVideoTag('.assets/2026-12/demo.mp4', '演示视频');
    expect(parseVideoTag(videoTag)).toEqual({
      src: '.assets/2026-12/demo.mp4',
      title: '演示视频',
      width: '100%',
    });
  });

  it('正确分类本地附件、相对文档、外部链接并拦截危险协议', () => {
    expect(classifyMarkdownLink('../.assets/2026-12/spec.pdf')).toEqual({
      kind: 'asset',
      assetSubPath: '2026-12/spec.pdf',
      rawUrl: '../.assets/2026-12/spec.pdf',
    });
    expect(classifyMarkdownLink('./子文档.md')).toEqual({
      kind: 'doc',
      target: './子文档.md',
    });
    expect(classifyMarkdownLink('https://example.com')).toEqual({
      kind: 'external',
      href: 'https://example.com',
    });
    expect(classifyMarkdownLink('javascript:alert(1)')).toBeNull();
  });

  it('统一渲染管线支持 print/word 导出模式下的公式、对齐、视频降级与本地资产解析', async () => {
    const md = [
      '##### 五级标题',
      '',
      '###### 六级标题',
      '',
      '<div align="justify">两端对齐段落</div>',
      '',
      '![示意图|50%|left](.assets/2026-12/a.png)',
      '',
      '<video src=".assets/2026-12/demo.mp4" controls width="100%" title="演示视频"></video>',
      '',
      '$$',
      'E = mc^2',
      '$$',
    ].join('\n');

    const resolveAssetUrl = async (sub: string) => `data:image/png;base64,${sub}`;

    const printHtml = await renderMarkdownToSafeHtml(md, { mode: 'print', resolveAssetUrl });
    expect(printHtml).toContain('<h5>五级标题</h5>');
    expect(printHtml).toContain('<h6>六级标题</h6>');
    expect(printHtml).toContain('text-align:justify');
    expect(printHtml).toContain('src="data:image/png;base64,2026-12/a.png"');
    expect(printHtml).toContain('🎬 演示视频');
    expect(printHtml).toContain('katex');

    const wordHtml = await renderMarkdownToSafeHtml(md, { mode: 'word', resolveAssetUrl });
    expect(wordHtml).toContain('export-math-block');
    expect(wordHtml).toContain('E = mc^2');
    expect(wordHtml).toContain('width="290"');
  });

  it('语义块边界识别可完整框住多行代码块与多行块级公式', () => {
    const docText = [
      '# 标题',
      '',
      '```ts',
      'const a = 1;',
      'const b = 2;',
      '```',
      '',
      '$$',
      'x^2 + y^2 = z^2',
      '$$',
    ].join('\n');

    const state = EditorState.create({
      doc: docText,
      extensions: [markdown({ base: markdownLanguage })],
    });

    const codeLinePos = state.doc.line(4).from;
    expect(getSemanticBlockLineRange(state, codeLinePos)).toEqual({
      startLine: 3,
      endLine: 6,
    });

    const mathLinePos = state.doc.line(9).from;
    expect(getSemanticBlockLineRange(state, mathLinePos)).toEqual({
      startLine: 8,
      endLine: 10,
    });
  });

  it('isSelectionWrappedWith 可准确识别内外层包裹状态', () => {
    const stateOuter = EditorState.create({
      doc: 'hello **world**!',
      selection: { anchor: 6, head: 15 },
    });
    expect(isSelectionWrappedWith(stateOuter, '**')).toBe(true);

    const stateInner = EditorState.create({
      doc: 'hello **world**!',
      selection: { anchor: 8, head: 13 },
    });
    expect(isSelectionWrappedWith(stateInner, '**')).toBe(true);
    expect(isSelectionWrappedWith(stateInner, '~~')).toBe(false);
  });
});
