import { describe, expect, it } from 'vitest';
import {
  convertDocumentPropertyType,
  normalizeDocumentProperty,
  parseAndMigrateRichDocument,
  serializeRichDocument,
  type RichDocumentProperty,
} from '../schema';

describe('Document Properties: schema & multi-type normalization', () => {
  it('stays 100% backward-compatible with legacy .doc.json properties (no type field)', () => {
    const legacyJson = JSON.stringify({
      format: 'sedge-richtext',
      schemaVersion: 1,
      title: 'Legacy',
      updatedAt: '2026-12-27T00:00:00.000Z',
      properties: [
        { key: '作者', value: '张三' },
        { key: '版本', value: '222' },
      ],
      doc: {
        type: 'doc',
        content: [{ type: 'paragraph', content: [{ type: 'text', text: 'Hi' }] }],
      },
    });

    const parsed = parseAndMigrateRichDocument(legacyJson, 'Legacy');
    expect(parsed.status).toBe('ready');
    expect(parsed.payload.properties).toEqual([
      { key: '作者', type: 'text', value: '张三' },
      { key: '版本', type: 'text', value: '222' },
    ]);
  });

  it('round-trips all 6 property types through serializeRichDocument and parseAndMigrateRichDocument', () => {
    const props: RichDocumentProperty[] = [
      { key: '文本属性', type: 'text', value: 'Hello' },
      { key: '标签列表', type: 'list', value: ['属性', '重要'] },
      { key: '数字属性', type: 'number', value: 222.5 },
      { key: '已完成', type: 'checkbox', value: true },
      { key: '截止日期', type: 'date', value: '2026-12-31' },
      { key: '会议时间', type: 'datetime', value: '2026-12-31T18:30' },
    ];

    const json = serializeRichDocument(
      { type: 'doc', content: [{ type: 'paragraph', content: [{ type: 'text', text: 'Body' }] }] },
      { title: 'Typed Props', properties: props }
    );

    const parsed = parseAndMigrateRichDocument(json, 'Typed Props');
    expect(parsed.status).toBe('ready');
    expect(parsed.payload.properties).toEqual(props);
  });

  it('converts smoothly between text, list, number, checkbox, date, and datetime', () => {
    const fromText = convertDocumentPropertyType({ key: 'tags', type: 'text', value: 'a, b，c' }, 'list');
    expect(fromText).toEqual({ key: 'tags', type: 'list', value: ['a', 'b', 'c'] });

    const backToText = convertDocumentPropertyType(fromText, 'text');
    expect(backToText).toEqual({ key: 'tags', type: 'text', value: 'a, b, c' });

    const toNum = convertDocumentPropertyType({ key: 'count', type: 'text', value: '42' }, 'number');
    expect(toNum).toEqual({ key: 'count', type: 'number', value: 42 });

    const badNum = convertDocumentPropertyType({ key: 'count', type: 'text', value: 'abc' }, 'number');
    expect(badNum).toEqual({ key: 'count', type: 'number', value: '' });

    const toBool = convertDocumentPropertyType({ key: 'done', type: 'text', value: 'true' }, 'checkbox');
    expect(toBool).toEqual({ key: 'done', type: 'checkbox', value: true });

    const dateToDatetime = convertDocumentPropertyType(
      { key: 'due', type: 'date', value: '2026-12-27' },
      'datetime'
    );
    expect(dateToDatetime).toEqual({ key: 'due', type: 'datetime', value: '2026-12-27T00:00' });

    const datetimeToDate = convertDocumentPropertyType(
      { key: 'due', type: 'datetime', value: '2026-12-27T18:30' },
      'date'
    );
    expect(datetimeToDate).toEqual({ key: 'due', type: 'date', value: '2026-12-27' });
  });

  it('ignores malformed property entries safely', () => {
    expect(normalizeDocumentProperty(null)).toBeNull();
    expect(normalizeDocumentProperty({ value: 'no-key' })).toBeNull();
  });
});
