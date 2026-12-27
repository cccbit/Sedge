import { describe, expect, it } from 'vitest';
import type { JSONContent } from '@tiptap/core';
import {
  computeBlockSemanticHash,
  detectRichDocToMarkdownLoss,
  mapBlockAnchorToMarkdownOffset,
  mapMarkdownOffsetToBlockAnchor,
  parseMarkdownToUnifiedDoc,
  serializeBlockToMarkdown,
  serializeUnifiedDocLossless,
  sniffMarkdownStyle,
} from '../markdown-codec';
import type { RichDocumentPayloadV1 } from '../schema';

function cloneDoc<T>(obj: T): T {
  return JSON.parse(JSON.stringify(obj)) as T;
}

describe('markdown-codec: style sniffing & semantic hash', () => {
  it('sniffs CRLF, BOM, trailing newline, list/emphasis/fence/hr conventions', () => {
    const raw =
      '\uFEFFTitle\r\n===\r\n\r\n* _item 1_\r\n* __item 2__\r\n\r\n~~~\r\ncode\r\n~~~\r\n\r\n***\r\n';
    const profile = sniffMarkdownStyle(raw);
    expect(profile.hasBom).toBe(true);
    expect(profile.lineEnding).toBe('\r\n');
    expect(profile.trailingNewline).toBe(true);
    expect(profile.bulletMarker).toBe('*');
    expect(profile.emphasisMarker).toBe('_');
    expect(profile.strongMarker).toBe('__');
    expect(profile.fenceChar).toBe('~');
    expect(profile.hrMarker).toBe('***');
  });

  it('computes identical semanticHash regardless of blockId differences', () => {
    const a: JSONContent = {
      type: 'paragraph',
      attrs: { blockId: 'blk_1' },
      content: [{ type: 'text', text: 'Hello' }],
    };
    const b: JSONContent = {
      type: 'paragraph',
      attrs: { blockId: 'blk_999' },
      content: [{ type: 'text', text: 'Hello' }],
    };
    expect(computeBlockSemanticHash(a)).toBe(computeBlockSemanticHash(b));
  });

  it('produces different semanticHash when content or marks change', () => {
    const a: JSONContent = {
      type: 'paragraph',
      content: [{ type: 'text', text: 'Hello' }],
    };
    const b: JSONContent = {
      type: 'paragraph',
      content: [{ type: 'text', text: 'Hello', marks: [{ type: 'bold' }] }],
    };
    expect(computeBlockSemanticHash(a)).not.toBe(computeBlockSemanticHash(b));
  });
});

describe('markdown-codec: L0 pristine fast-path (zero rewrite)', () => {
  it('returns verbatim markdown for untouched doc with Setext heading, * list, ~~~ fence, extra blank lines', () => {
    const raw = [
      'Setext Title',
      '============',
      '',
      '',
      '* _italic_ and __bold__',
      '* second item',
      '',
      '~~~ts',
      'const x = 1;',
      '~~~',
      '',
      '|  A  |   B   |',
      '| --- | :---: |',
      '|  1  |   2   |',
      '',
    ].join('\n');

    const { doc, snapshot } = parseMarkdownToUnifiedDoc(raw);
    const res = serializeUnifiedDocLossless(doc, snapshot);
    expect(res.usedFastPath).toBe(true);
    expect(res.dirtyBlockCount).toBe(0);
    expect(res.readbackOk).toBe(true);
    expect(res.markdown).toBe(raw);
  });

  it('preserves UTF-8 BOM and CRLF line endings verbatim', () => {
    const raw = '\uFEFF# Heading\r\n\r\nParagraph line.\r\n';
    const { doc, snapshot } = parseMarkdownToUnifiedDoc(raw);
    const res = serializeUnifiedDocLossless(doc, snapshot);
    expect(res.usedFastPath).toBe(true);
    expect(res.markdown).toBe(raw);
  });

  it('preserves absence of trailing newline', () => {
    const raw = '# Title\n\nNo trailing newline';
    const { doc, snapshot } = parseMarkdownToUnifiedDoc(raw);
    const res = serializeUnifiedDocLossless(doc, snapshot);
    expect(res.usedFastPath).toBe(true);
    expect(res.markdown).toBe(raw);
  });

  it('handles empty and whitespace-only markdown safely', () => {
    const empty = parseMarkdownToUnifiedDoc('');
    expect(serializeUnifiedDocLossless(empty.doc, empty.snapshot).markdown).toBe('');

    const ws = parseMarkdownToUnifiedDoc('\n  \n');
    expect(serializeUnifiedDocLossless(ws.doc, ws.snapshot).markdown).toBe('\n  \n');
  });
});

describe('markdown-codec: L1 partial lossless serialization', () => {
  it('rewrites only the edited block and keeps untouched blocks + original blank lines verbatim', () => {
    const raw = [
      'Setext Heading',
      '==============',
      '',
      '',
      'Original paragraph.',
      '',
      '* _untouched list item_',
      '',
      '~~~js',
      'console.log(1);',
      '~~~',
      '',
    ].join('\n');

    const { doc, snapshot } = parseMarkdownToUnifiedDoc(raw);
    const edited = cloneDoc(doc);
    edited.content![1]!.content = [{ type: 'text', text: 'Modified paragraph.' }];

    const res = serializeUnifiedDocLossless(edited, snapshot);
    expect(res.usedFastPath).toBe(false);
    expect(res.dirtyBlockCount).toBe(1);
    expect(res.readbackOk).toBe(true);
    expect(res.markdown).toContain('Setext Heading\n==============');
    expect(res.markdown).toContain('Modified paragraph.');
    expect(res.markdown).toContain('* _untouched list item_');
    expect(res.markdown).toContain('~~~js\nconsole.log(1);\n~~~');
    // Blocks 2 and 3 remain originally adjacent, so their gap is preserved
    expect(res.markdown).toContain('* _untouched list item_\n\n~~~js');
  });

  it('restores BOM and CRLF even after editing a block', () => {
    const raw = '\uFEFF# Title\r\n\r\nOld text\r\n';
    const { doc, snapshot } = parseMarkdownToUnifiedDoc(raw);
    const edited = cloneDoc(doc);
    edited.content![1]!.content = [{ type: 'text', text: 'New text' }];

    const res = serializeUnifiedDocLossless(edited, snapshot);
    expect(res.markdown.startsWith('\uFEFF')).toBe(true);
    expect(res.markdown).toBe('\uFEFF# Title\r\n\r\nNew text\r\n');
  });

  it('applies sniffed bullet/emphasis/fence style to newly added blocks', () => {
    const raw = '* _existing_\n\n~~~\ncode\n~~~\n';
    const { doc, snapshot } = parseMarkdownToUnifiedDoc(raw);
    const edited = cloneDoc(doc);
    edited.content!.push({
      type: 'bulletList',
      content: [
        {
          type: 'listItem',
          content: [
            {
              type: 'paragraph',
              content: [{ type: 'text', text: 'added', marks: [{ type: 'italic' }] }],
            },
          ],
        },
      ],
    });
    edited.content!.push({
      type: 'codeBlock',
      attrs: { language: 'py' },
      content: [{ type: 'text', text: 'print(1)' }],
    });

    const res = serializeUnifiedDocLossless(edited, snapshot);
    expect(res.dirtyBlockCount).toBe(2);
    expect(res.markdown).toContain('* _added_');
    expect(res.markdown).toContain('~~~py\nprint(1)\n~~~');
  });
});

describe('markdown-codec: duplicate blocks, move, split, merge, and Undo fallback', () => {
  it('handles duplicate identical blocks when editing the second occurrence', () => {
    const raw = 'Same _text_\n\nSame _text_\n';
    const { doc, snapshot } = parseMarkdownToUnifiedDoc(raw);
    const edited = cloneDoc(doc);
    edited.content![1]!.content = [{ type: 'text', text: 'Changed second' }];

    const res = serializeUnifiedDocLossless(edited, snapshot);
    expect(res.dirtyBlockCount).toBe(1);
    expect(res.markdown).toBe('Same _text_\n\nChanged second\n');
  });

  it('handles duplicate identical blocks when deleting the first occurrence', () => {
    const raw = 'Same _text_\n\nMiddle\n\nSame _text_\n';
    const { doc, snapshot } = parseMarkdownToUnifiedDoc(raw);
    const edited = cloneDoc(doc);
    edited.content!.splice(0, 1);

    const res = serializeUnifiedDocLossless(edited, snapshot);
    expect(res.dirtyBlockCount).toBe(0);
    expect(res.markdown).toBe('Middle\n\nSame _text_\n');
  });

  it('preserves raw slices and normalizes non-adjacent gaps when moving a block', () => {
    const raw = 'First _a_\n\n\nSecond _b_\n\nThird _c_\n';
    const { doc, snapshot } = parseMarkdownToUnifiedDoc(raw);
    const edited = cloneDoc(doc);
    // Swap block 0 and block 2
    const [first] = edited.content!.splice(0, 1);
    edited.content!.push(first!);

    const res = serializeUnifiedDocLossless(edited, snapshot);
    expect(res.dirtyBlockCount).toBe(0);
    // Second and Third are still originally adjacent (\n\n), Third -> First is non-adjacent (\n\n)
    expect(res.markdown).toBe('Second _b_\n\nThird _c_\n\nFirst _a_\n');
  });

  it('handles splitting a paragraph into two while keeping surrounding blocks lossless', () => {
    const raw = 'Title\n=====\n\nAlpha Beta\n\n* _keep me_\n';
    const { doc, snapshot } = parseMarkdownToUnifiedDoc(raw);
    const edited = cloneDoc(doc);
    edited.content!.splice(
      1,
      1,
      { type: 'paragraph', attrs: { blockId: 'split_1' }, content: [{ type: 'text', text: 'Alpha' }] },
      { type: 'paragraph', attrs: { blockId: 'split_2' }, content: [{ type: 'text', text: 'Beta' }] }
    );

    const res = serializeUnifiedDocLossless(edited, snapshot);
    expect(res.dirtyBlockCount).toBe(2);
    expect(res.markdown).toBe('Title\n=====\n\nAlpha\n\nBeta\n\n* _keep me_\n');
  });

  it('handles merging two paragraphs into one while keeping surrounding blocks lossless', () => {
    const raw = 'Title\n=====\n\nAlpha\n\nBeta\n\n* _keep me_\n';
    const { doc, snapshot } = parseMarkdownToUnifiedDoc(raw);
    const edited = cloneDoc(doc);
    edited.content!.splice(1, 2, {
      type: 'paragraph',
      attrs: { blockId: 'merged_1' },
      content: [{ type: 'text', text: 'Alpha Beta' }],
    });

    const res = serializeUnifiedDocLossless(edited, snapshot);
    expect(res.dirtyBlockCount).toBe(1);
    expect(res.markdown).toBe('Title\n=====\n\nAlpha Beta\n\n* _keep me_\n');
  });

  it('falls back to (nodeType + semanticHash) when blockId changes after Undo/recreation', () => {
    const raw = 'Setext\n------\n\n* _preserved item_\n\nTail\n';
    const { doc, snapshot } = parseMarkdownToUnifiedDoc(raw);
    const edited = cloneDoc(doc);
    // Simulate ProseMirror Undo assigning new blockIds to untouched blocks, plus editing Tail
    edited.content![0]!.attrs = { ...edited.content![0]!.attrs, blockId: 'new_id_0' };
    edited.content![1]!.attrs = { ...edited.content![1]!.attrs, blockId: 'new_id_1' };
    edited.content![2]!.content = [{ type: 'text', text: 'Tail updated' }];

    const res = serializeUnifiedDocLossless(edited, snapshot);
    expect(res.dirtyBlockCount).toBe(1);
    expect(res.markdown).toBe('Setext\n------\n\n* _preserved item_\n\nTail updated\n');
  });
});

describe('markdown-codec: special syntax passthrough & safety', () => {
  it('preserves YAML Front Matter as frontmatterBlock', () => {
    const raw = '---\ntitle: Sedge\ntags: [a, b]\n---\n\n# Body\n';
    const { doc, snapshot } = parseMarkdownToUnifiedDoc(raw);
    expect(doc.content![0]!.type).toBe('frontmatterBlock');
    expect(serializeUnifiedDocLossless(doc, snapshot).markdown).toBe(raw);
  });

  it('preserves reference-style links and definitions losslessly', () => {
    const raw = 'See [Sedge][ref-1] and [Collapsed][].\n\n[ref-1]: https://example.com\n[Collapsed]: https://example.org\n';
    const { doc, snapshot } = parseMarkdownToUnifiedDoc(raw);
    expect(doc.content![1]!.type).toBe('rawMarkdownBlock');
    expect(serializeUnifiedDocLossless(doc, snapshot).markdown).toBe(raw);
  });

  it('preserves GFM footnotes and footnote definitions losslessly', () => {
    const raw = 'Text with footnote[^1].\n\n[^1]: Footnote explanation.\n';
    const { doc, snapshot } = parseMarkdownToUnifiedDoc(raw);
    const res = serializeUnifiedDocLossless(doc, snapshot);
    expect(res.markdown).toBe(raw);
  });

  it('preserves HTML comments and unknown HTML blocks as rawMarkdownBlock', () => {
    const raw = '<!-- hidden comment -->\n\n<div class="box"><span>raw</span></div>\n\nNormal para.\n';
    const { doc, snapshot } = parseMarkdownToUnifiedDoc(raw);
    expect(doc.content![0]!.type).toBe('rawMarkdownBlock');
    expect(doc.content![1]!.type).toBe('rawMarkdownBlock');
    expect(serializeUnifiedDocLossless(doc, snapshot).markdown).toBe(raw);
  });

  it('preserves inline HTML and inline badges via rawMarkdownInline without inventing sedgeInlineImage', () => {
    const raw = 'Press <kbd>Ctrl</kbd> + ![badge](https://img.shields.io/badge/a-b-green) now.\n';
    const { doc, snapshot } = parseMarkdownToUnifiedDoc(raw);
    const para = doc.content![0]!;
    expect(para.type).toBe('paragraph');
    const types = (para.content ?? []).map((n) => n.type);
    expect(types).toContain('rawMarkdownInline');
    expect(types).not.toContain('sedgeInlineImage');
    expect(serializeUnifiedDocLossless(doc, snapshot).markdown).toBe(raw);
  });

  it('parses standalone image paragraph into SedgeImageNode (reusing rich-doc image node)', () => {
    const raw = '![diagram](./assets/pic.png)\n';
    const { doc, snapshot } = parseMarkdownToUnifiedDoc(raw);
    expect(doc.content![0]!.type).toBe('sedgeImage');
    expect(doc.content![0]!.attrs?.assetPath).toBe('./assets/pic.png');
    expect(serializeUnifiedDocLossless(doc, snapshot).markdown).toBe(raw);
  });
});

describe('markdown-codec: math split & Sedge extensions', () => {
  it('separates inline math (mathBlock) from block math (displayMathBlock)', () => {
    const raw = 'Inline $a^2 + b^2 = c^2$ formula.\n\n$$\n\\int_0^1 x^2 dx = \\frac{1}{3}\n$$\n';
    const { doc, snapshot } = parseMarkdownToUnifiedDoc(raw);
    expect(doc.content![0]!.type).toBe('paragraph');
    expect(doc.content![0]!.content?.some((n) => n.type === 'mathBlock')).toBe(true);
    expect(doc.content![1]!.type).toBe('displayMathBlock');
    expect(serializeUnifiedDocLossless(doc, snapshot).markdown).toBe(raw);
  });

  it('round-trips dirty inline and block math nodes cleanly', () => {
    const inlinePara: JSONContent = {
      type: 'paragraph',
      content: [
        { type: 'text', text: 'Value ' },
        { type: 'mathBlock', attrs: { latex: 'x+1' } },
      ],
    };
    const displayMath: JSONContent = {
      type: 'displayMathBlock',
      attrs: { latex: 'E = mc^2' },
    };
    expect(serializeBlockToMarkdown(inlinePara)).toBe('Value $x+1$');
    expect(serializeBlockToMarkdown(displayMath)).toBe('$$\nE = mc^2\n$$');
  });

  it('parses and serializes Callout, WikiLink, Details, Video, and Aligned paragraph', () => {
    const raw = [
      '> [!TIP]',
      '> Use [[docs/guide|Guide]] here.',
      '',
      '<details>',
      '<summary>More</summary>',
      '',
      'Hidden body',
      '',
      '</details>',
      '',
      '<video src="./demo.mp4" title="Demo" controls></video>',
      '',
      '<p align="center">Centered text</p>',
      '',
    ].join('\n');

    const { doc, snapshot } = parseMarkdownToUnifiedDoc(raw);
    expect(doc.content![0]!.type).toBe('callout');
    expect(doc.content![1]!.type).toBe('detailsBlock');
    expect(doc.content![2]!.type).toBe('sedgeVideo');
    expect(doc.content![3]!.type).toBe('paragraph');
    expect(doc.content![3]!.attrs?.textAlign).toBe('center');
    expect(serializeUnifiedDocLossless(doc, snapshot).markdown).toBe(raw);
  });

  it('serializes code block with backtick fence expansion when code contains triple backticks', () => {
    const node: JSONContent = {
      type: 'codeBlock',
      attrs: { language: 'md' },
      content: [{ type: 'text', text: '```js\n1\n```' }],
    };
    expect(serializeBlockToMarkdown(node)).toBe('````md\n```js\n1\n```\n````');
  });
});

describe('markdown-codec: L3 read-back safety escaping', () => {
  it('escapes accidental block-level prefixes in dirty paragraphs so read-back stays a paragraph', () => {
    const doc: JSONContent = {
      type: 'doc',
      content: [
        { type: 'paragraph', content: [{ type: 'text', text: '# Not a heading' }] },
        { type: 'paragraph', content: [{ type: 'text', text: '- Not a list item' }] },
        { type: 'paragraph', content: [{ type: 'text', text: '> Not a quote' }] },
        { type: 'paragraph', content: [{ type: 'text', text: '1. Not an ordered list' }] },
      ],
    };

    const res = serializeUnifiedDocLossless(doc, null);
    expect(res.readbackOk).toBe(true);
    const reparsed = parseMarkdownToUnifiedDoc(res.markdown);
    expect(reparsed.doc.content?.every((b) => b.type === 'paragraph')).toBe(true);
  });
});

describe('markdown-codec: cursor offset <-> block anchor mapping', () => {
  const sample = '# Heading One\n\nSecond **bold** paragraph.\n\n- List item\n';

  it('maps heading offset to block 0 and strips heading marker from visible textOffset', () => {
    const offset = sample.indexOf('One');
    const anchor = mapMarkdownOffsetToBlockAnchor(sample, offset);
    expect(anchor).toEqual({ blockIndex: 0, textOffset: 'Heading '.length });
    const roundtrip = mapBlockAnchorToMarkdownOffset(sample, anchor);
    expect(roundtrip).toBe(offset);
  });

  it('maps bold paragraph offset to block 1 and strips ** delimiters', () => {
    const offset = sample.indexOf('bold') + 2; // "bo|ld"
    const anchor = mapMarkdownOffsetToBlockAnchor(sample, offset);
    expect(anchor.blockIndex).toBe(1);
    expect(anchor.textOffset).toBe('Second bo'.length);
    const roundtrip = mapBlockAnchorToMarkdownOffset(sample, anchor);
    expect(Math.abs(roundtrip - offset)).toBeLessThanOrEqual(2);
  });

  it('maps list item offset to block 2 and clamps out-of-range offsets safely', () => {
    const offset = sample.indexOf('item');
    const anchor = mapMarkdownOffsetToBlockAnchor(sample, offset);
    expect(anchor.blockIndex).toBe(2);
    expect(mapMarkdownOffsetToBlockAnchor(sample, -10)).toEqual({ blockIndex: 0, textOffset: 0 });
    expect(mapMarkdownOffsetToBlockAnchor(sample, 99999).blockIndex).toBe(2);
    expect(mapBlockAnchorToMarkdownOffset('', { blockIndex: 0, textOffset: 5 })).toBe(0);
  });
});

describe('markdown-codec: detectRichDocToMarkdownLoss', () => {
  it('returns empty array for Markdown-compatible rich document (no confirmation dialog needed)', () => {
    const payload: RichDocumentPayloadV1 = {
      format: 'sedge-richtext',
      schemaVersion: 1,
      title: 'Plain Doc',
      updatedAt: '2026-12-27T00:00:00.000Z',
      doc: {
        type: 'doc',
        content: [
          {
            type: 'heading',
            attrs: { level: 1, blockId: 'b1' },
            content: [{ type: 'text', text: 'Title' }],
          },
          {
            type: 'paragraph',
            attrs: { blockId: 'b2' },
            content: [
              { type: 'text', text: 'Normal ' },
              { type: 'text', text: 'bold', marks: [{ type: 'bold' }] },
              { type: 'mathBlock', attrs: { latex: 'x^2' } },
            ],
          },
          {
            type: 'displayMathBlock',
            attrs: { blockId: 'b3', latex: 'y=mx+b' },
          },
        ],
      },
    };
    expect(detectRichDocToMarkdownLoss(payload)).toEqual([]);
  });

  it('detects unsupported rich-doc metadata, marks, blocks, and merged/colored table cells', () => {
    const payload: RichDocumentPayloadV1 = {
      format: 'sedge-richtext',
      schemaVersion: 1,
      title: 'Rich Doc',
      icon: '🚀',
      cover: './cover.png',
      updatedAt: '2026-12-27T00:00:00.000Z',
      properties: [{ key: 'status', value: 'draft' }],
      doc: {
        type: 'doc',
        content: [
          {
            type: 'paragraph',
            content: [
              {
                type: 'text',
                text: 'Styled',
                marks: [
                  { type: 'textStyle', attrs: { color: '#ff0000' } },
                  { type: 'highlight', attrs: { color: '#ffff00' } },
                  { type: 'underline' },
                ],
              },
              { type: 'dateReminder', attrs: { date: '2026-12-31' } },
              { type: 'mention', attrs: { id: 'u1', label: 'Alice' } },
            ],
          },
          { type: 'columns', content: [] },
          { type: 'actionButton', attrs: { label: 'Click' } },
          {
            type: 'table',
            content: [
              {
                type: 'tableRow',
                content: [
                  {
                    type: 'tableCell',
                    attrs: { colspan: 2, backgroundColor: '#eee' },
                    content: [{ type: 'paragraph', content: [{ type: 'text', text: 'A' }] }],
                  },
                ],
              },
            ],
          },
        ],
      },
    };

    const lost = detectRichDocToMarkdownLoss(payload);
    expect(lost).toEqual(
      expect.arrayContaining([
        '页面图标',
        '页面封面',
        '文字颜色',
        '文字背景色',
        '下划线',
        '日期提醒',
        '提及',
        '多栏布局',
        '按钮',
        '合并单元格',
        '单元格背景',
      ])
    );
    expect(lost).not.toContain('文档属性');
  });
});
