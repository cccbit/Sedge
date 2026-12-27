import { describe, expect, it } from 'vitest';
import {
  mapBlockAnchorToMarkdownOffset,
  mapMarkdownOffsetToBlockAnchor,
  parseMarkdownToUnifiedDoc,
  serializeUnifiedDocLossless,
} from '@sedge/module-document';

describe('unified markdown-codec integration in @sedge/module-markdown', () => {
  it('round-trips frontmatter, headings, lists, math, and raw HTML losslessly', () => {
    const raw = [
      '---',
      'title: Integration',
      '---',
      '',
      '# Title',
      '',
      '* _item one_',
      '* __item two__',
      '',
      'Inline $E=mc^2$ math.',
      '',
      '$$',
      'a^2 + b^2 = c^2',
      '$$',
      '',
      '<!-- raw comment -->',
      '',
    ].join('\n');

    const { doc, snapshot } = parseMarkdownToUnifiedDoc(raw);
    const result = serializeUnifiedDocLossless(doc, snapshot);
    expect(result.usedFastPath).toBe(true);
    expect(result.markdown).toBe(raw);
  });

  it('maps cursor offset <-> block anchor consistently', () => {
    const raw = '# Heading\n\nSecond paragraph\n';
    const offset = raw.indexOf('paragraph');
    const anchor = mapMarkdownOffsetToBlockAnchor(raw, offset);
    expect(anchor.blockIndex).toBe(1);
    expect(mapBlockAnchorToMarkdownOffset(raw, anchor)).toBe(offset);
  });
});
