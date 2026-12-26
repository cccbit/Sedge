import { describe, expect, it } from 'vitest';
import {
  extractRichDocumentSemanticView,
  markdownToRichDocument,
  parseAndMigrateRichDocument,
  richDocumentToMarkdownWithReport,
} from '../index';
import { splitTextWithLatexDelimiters } from '../paste-normalize';
import {
  classifyWordListMarker,
  mapFeishuCountdownColor,
  normalizeCodeLanguage,
  parseMarkdownTaskLine,
  parseTsvToHtmlTable,
} from '../paste-rules';

describe('@sedge/module-document 序列化、向前只读保护与转换器', () => {
  it('遇到高于当前客户端支持的 schemaVersion 时强制进入只读安全保护模式', () => {
    const futureJson = JSON.stringify({
      format: 'sedge-richtext',
      schemaVersion: 99,
      title: '未来版本文档',
      updatedAt: '2027-01-01T00:00:00Z',
      doc: { type: 'doc', content: [{ type: 'paragraph', content: [{ type: 'text', text: '内容' }] }] },
    });

    const outcome = parseAndMigrateRichDocument(futureJson, '回退标题');
    expect(outcome.status).toBe('unsupported-future-version');
    expect(outcome.readOnly).toBe(true);
    if (outcome.status === 'unsupported-future-version') {
      expect(outcome.fileVersion).toBe(99);
      expect(outcome.supportedVersion).toBe(1);
    }
  });

  it('Markdown 导入富文本应准确映射标题、任务列表、Callout、公式、表格与相对图片', () => {
    const md = [
      '# 架构复盘',
      '',
      '> [!TIP]',
      '> 保持本地优先。',
      '',
      '- [x] 完成附件模块',
      '- [ ] 编写测试',
      '',
      '$$',
      'a^2 + b^2 = c^2',
      '$$',
      '',
      '![拓扑图](../.assets/2026-12/topo.png)',
    ].join('\n');

    const rich = markdownToRichDocument(md, '架构复盘');
    expect(rich.schemaVersion).toBe(1);
    const nodeTypes = (rich.doc.content ?? []).map((n) => n.type);
    expect(nodeTypes).toContain('heading');
    expect(nodeTypes).toContain('callout');
    expect(nodeTypes).toContain('taskList');
    expect(nodeTypes).toContain('mathBlock');
    expect(nodeTypes).toContain('sedgeImage');
  });

  it('富文本转 Markdown 必须诚实报告有损降级样式项（颜色、高亮、下划线、折叠块、图片缩放与引用卡）', () => {
    const richPayload = {
      format: 'sedge-richtext' as const,
      schemaVersion: 1 as const,
      title: '测试文档',
      updatedAt: '2026-12-20T00:00:00Z',
      doc: {
        type: 'doc',
        content: [
          {
            type: 'paragraph',
            attrs: { blockId: 'blk_1' },
            content: [
              {
                type: 'text',
                text: '彩色文字',
                marks: [{ type: 'textStyle', attrs: { color: '#3b66f5' } }],
              },
              {
                type: 'text',
                text: '荧光高亮',
                marks: [{ type: 'highlight' }],
              },
              {
                type: 'text',
                text: '下划线',
                marks: [{ type: 'underline' }],
              },
              {
                type: 'docRef',
                attrs: { targetPath: '开始使用/架构.md', label: '架构笔记' },
              },
            ],
          },
          {
            type: 'detailsBlock',
            attrs: { summary: '折叠详情', open: false, blockId: 'blk_2' },
            content: [{ type: 'paragraph', content: [{ type: 'text', text: '细节' }] }],
          },
          {
            type: 'sedgeImage',
            attrs: {
              assetPath: '../.assets/2026-12/pic.png',
              caption: '截图',
              widthPercent: 65,
              blockId: 'blk_3',
            },
          },
        ],
      },
    };

    const report = richDocumentToMarkdownWithReport(richPayload);
    expect(report.isLossy).toBe(true);
    const codes = report.warnings.map((w) => w.code);
    expect(codes).toContain('text-color');
    expect(codes).toContain('highlight');
    expect(codes).toContain('underline');
    expect(codes).toContain('details-state');
    expect(codes).toContain('image-width');
    expect(codes).toContain('doc-ref-card');
    expect(report.markdown).toContain('![截图](../.assets/2026-12/pic.png)');
    expect(report.markdown).toContain('[[开始使用/架构|架构笔记]]');

    const semantic = extractRichDocumentSemanticView('demo.doc.json', JSON.stringify(richPayload));
    expect(semantic.links).toContain('开始使用/架构.md');
  });

  it('行内 $...$ 与双美元 $$...$$ 公式解析应准确识别公式并避免把货币价格误判为公式', () => {
    expect(splitTextWithLatexDelimiters('如$e=1$所示')).toEqual([
      { type: 'text', value: '如' },
      { type: 'math', latex: 'e=1', display: false },
      { type: 'text', value: '所示' },
    ]);

    expect(splitTextWithLatexDelimiters('公式 $$\\frac{1}{2} + x^2$$ 结束')).toEqual([
      { type: 'text', value: '公式 ' },
      { type: 'math', latex: '\\frac{1}{2} + x^2', display: true },
      { type: 'text', value: ' 结束' },
    ]);

    // 美元价格、前后带空格、转义美元符不应被误判为公式
    expect(splitTextWithLatexDelimiters('价格是 $100 和 $200')).toEqual([
      { type: 'text', value: '价格是 $100 和 $200' },
    ]);
    expect(splitTextWithLatexDelimiters('单价 $ 100 $ 优惠')).toEqual([
      { type: 'text', value: '单价 $ 100 $ 优惠' },
    ]);
    expect(splitTextWithLatexDelimiters('转义 \\$e=1\\$ 不转换')).toEqual([
      { type: 'text', value: '转义 \\$e=1\\$ 不转换' },
    ]);
  });

  it('外部粘贴规则应准确归一化代码语言、Word 列表标记与 TSV 表格', () => {
    expect(normalizeCodeLanguage('language-ts')).toBe('typescript');
    expect(normalizeCodeLanguage('data-lark-language-py')).toBe('python');
    expect(normalizeCodeLanguage('highlight-source-shell')).toBe('bash');
    expect(normalizeCodeLanguage('C++')).toBe('cpp');

    expect(classifyWordListMarker('1.')).toBe('ol');
    expect(classifyWordListMarker('a)')).toBe('ol');
    expect(classifyWordListMarker('一、')).toBe('ol');
    expect(classifyWordListMarker('·')).toBe('ul');
    expect(classifyWordListMarker('o')).toBe('ul');

    const tsvHtml = parseTsvToHtmlTable('姓名\t分数\n张三\t98\n李四\t95');
    expect(tsvHtml).toContain('<table>');
    expect(tsvHtml).toContain('<th><p>姓名</p></th>');
    expect(tsvHtml).toContain('<td><p>98</p></td>');
    expect(parseTsvToHtmlTable('普通单行文本')).toBeNull();

    expect(mapFeishuCountdownColor('#FF8800')).toBe('orange');
    expect(mapFeishuCountdownColor('#3370FF')).toBe('blue');
    expect(mapFeishuCountdownColor('#F54A45')).toBe('red');
    expect(mapFeishuCountdownColor('#34C724')).toBe('green');

    expect(parseMarkdownTaskLine('- [ ] 任务1')).toEqual({ checked: false, text: '任务1' });
    expect(parseMarkdownTaskLine('- [x] 已完成任务')).toEqual({ checked: true, text: '已完成任务' });
    expect(parseMarkdownTaskLine('* [X] 大写勾选')).toEqual({ checked: true, text: '大写勾选' });
    expect(parseMarkdownTaskLine('普通文本')).toBeNull();
  });
});
