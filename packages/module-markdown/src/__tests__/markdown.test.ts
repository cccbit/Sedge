import { describe, expect, it } from 'vitest';
import {
  extractMarkdownSemanticView,
  parseMarkdownFrontmatter,
  renderMarkdownToHtml,
} from '../index';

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

  it('语义提取器应准确抽取标题行号锚点、标签与双向链接', () => {
    const view = extractMarkdownSemanticView(
      'notes/demo.md',
      '# 标题一\n\n## 标题二\n\n关联 [[目标笔记]] #知识管理'
    );
    expect(view.title).toBe('标题一');
    expect(view.outline).toHaveLength(2);
    expect(view.outline[1]?.anchorId).toBe('line-3');
    expect(view.links).toContain('目标笔记');
    expect(view.tags).toContain('知识管理');
  });
});
