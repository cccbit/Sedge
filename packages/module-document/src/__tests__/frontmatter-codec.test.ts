import { describe, expect, it } from 'vitest';
import {
  applyPropertiesToMarkdownFrontmatter,
  applyRawYamlToMarkdownFrontmatter,
  detectRichDocToMarkdownLoss,
  extractFrontmatterSection,
  parseFrontmatterYaml,
  serializePropertiesToYamlBlock,
} from '../markdown-codec';
import { markdownToRichDocument, richDocumentToMarkdownWithReport } from '../converter';
import type { RichDocumentPayloadV1, RichDocumentProperty } from '../schema';

describe('frontmatter-codec: multi-type YAML bidirectional lossless sync', () => {
  it('parses user reference YAML example with quoted numeric strings preserved as text', () => {
    const md = [
      '---',
      '11111:',
      '- 属性',
      '属性2: "2"',
      '数字属性: "222"',
      '---',
      '# 未命名文档',
      '',
    ].join('\n');

    const extracted = extractFrontmatterSection(md);
    expect(extracted.hasFrontmatter).toBe(true);
    expect(extracted.bodyWithoutFrontmatter).toBe('# 未命名文档\n');

    const parsed = parseFrontmatterYaml(extracted.yamlBody);
    expect(parsed.error).toBeUndefined();
    expect(parsed.advancedKeys).toEqual([]);
    expect(parsed.properties).toEqual([
      { key: '11111', type: 'list', value: ['属性'] },
      { key: '属性2', type: 'text', value: '2' },
      { key: '数字属性', type: 'text', value: '222' },
    ]);
  });

  it('round-trips all 6 property types cleanly and keeps quoted text vs unquoted number distinct', () => {
    const props: RichDocumentProperty[] = [
      { key: '11111', type: 'list', value: ['属性', '标签2'] },
      { key: '属性2', type: 'text', value: '2' },
      { key: '数字属性', type: 'number', value: 222 },
      { key: '已完成', type: 'checkbox', value: true },
      { key: '日期', type: 'date', value: '2026-12-27' },
      { key: '日期时间', type: 'datetime', value: '2026-12-27T18:30' },
    ];

    const updated = applyPropertiesToMarkdownFrontmatter('# 正文\n', props);
    expect(updated).toContain('属性2: "2"');
    expect(updated).toContain('数字属性: 222');
    expect(updated).toContain('已完成: true');

    const extracted = extractFrontmatterSection(updated);
    const reparsed = parseFrontmatterYaml(extracted.yamlBody);
    expect(reparsed.properties).toEqual(props);
    expect(extracted.bodyWithoutFrontmatter).toBe('# 正文\n');
  });

  it('preserves YAML comments and nested advanced objects when editing visual properties', () => {
    const md = [
      '---',
      '# top comment',
      'title: Old Title',
      'nested:',
      '  foo: bar',
      '  count: 3',
      '---',
      '',
      'Body text',
      '',
    ].join('\n');

    const extracted = extractFrontmatterSection(md);
    const parsed = parseFrontmatterYaml(extracted.yamlBody);
    expect(parsed.advancedKeys).toEqual(['nested']);
    expect(parsed.properties).toEqual([{ key: 'title', type: 'text', value: 'Old Title' }]);

    const updated = applyPropertiesToMarkdownFrontmatter(md, [
      { key: 'title', type: 'text', value: 'New Title' },
      { key: 'done', type: 'checkbox', value: false },
    ]);

    expect(updated).toContain('# top comment');
    expect(updated).toContain('title: New Title');
    expect(updated).toContain('done: false');
    expect(updated).toContain('nested:\n  foo: bar\n  count: 3');
    expect(updated.endsWith('\n\nBody text\n')).toBe(true);
  });

  it('validates raw YAML source updates and rejects invalid YAML without corrupting markdown', () => {
    const md = '---\ntitle: Ok\n---\n# Body\n';
    const bad = applyRawYamlToMarkdownFrontmatter(md, 'title: [unclosed');
    expect(bad.error).toBeTruthy();
    expect(bad.markdown).toBeUndefined();

    const good = applyRawYamlToMarkdownFrontmatter(md, 'tags:\n  - a\n  - b\n');
    expect(good.error).toBeUndefined();
    expect(good.markdown).toBe('---\ntags:\n  - a\n  - b\n---\n# Body\n');
  });

  it('removes frontmatter cleanly when all properties are deleted while preserving BOM and CRLF', () => {
    const md = '\uFEFF---\r\nauthor: Alice\r\n---\r\n# Hello\r\n';
    const cleared = applyPropertiesToMarkdownFrontmatter(md, []);
    expect(cleared).toBe('\uFEFF# Hello\r\n');
  });

  it('converts rich doc <-> markdown with multi-type properties losslessly and zero loss warning', () => {
    const payload: RichDocumentPayloadV1 = {
      format: 'sedge-richtext',
      schemaVersion: 1,
      title: 'With Props',
      updatedAt: '2026-12-27T00:00:00.000Z',
      properties: [
        { key: 'tags', type: 'list', value: ['研发', 'Markdown'] },
        { key: 'priority', type: 'number', value: 1 },
        { key: 'published', type: 'checkbox', value: true },
      ],
      doc: {
        type: 'doc',
        content: [{ type: 'paragraph', content: [{ type: 'text', text: 'Content' }] }],
      },
    };

    expect(detectRichDocToMarkdownLoss(payload)).toEqual([]);
    const exported = richDocumentToMarkdownWithReport(JSON.stringify(payload));
    expect(exported.markdown).toContain(serializePropertiesToYamlBlock(payload.properties!));

    const imported = markdownToRichDocument(exported.markdown, 'With Props');
    expect(imported.properties).toEqual(payload.properties);
  });
});
