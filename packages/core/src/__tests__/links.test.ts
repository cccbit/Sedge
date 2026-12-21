import { describe, expect, it } from 'vitest';
import {
  computeLineDiff,
  computeRelativeDocLink,
  extractAssetSubPathFromRef,
  extractSemanticDocumentView,
  formatMarkdownDocLink,
  resolveRelativeDocLink,
  rewriteIncomingMarkdownLinks,
  rewriteIncomingRichDocLinks,
  rewriteMovedMarkdownSelfLinks,
} from '../index';

describe('Sedge 第二阶段核心链接与差异算法', () => {
  it('应准确计算并解析跨层级标准相对文档链接', () => {
    const rel = computeRelativeDocLink('2026/架构/设计.md', '2026/方案/细节.md');
    expect(rel).toBe('../方案/细节.md');
    expect(resolveRelativeDocLink('2026/架构/设计.md', rel)).toBe('2026/方案/细节.md');
    expect(resolveRelativeDocLink('2026/架构/设计.md', '../../../.assets/2026-12/pic.png')).toBeNull();
    expect(extractAssetSubPathFromRef('../../../.assets/2026-12/ast_123_demo.png')).toBe(
      '2026-12/ast_123_demo.png'
    );
  });

  it('文档跨多层目录移动时自动重写自身附件与标准相对链接', () => {
    const original = [
      '# 测试笔记',
      '![架构图](../.assets/2026-12/arch.png)',
      '参考：[详细规范](./参考/规范.md#sec1)',
    ].join('\n');

    const rewritten = rewriteMovedMarkdownSelfLinks(
      original,
      '测试笔记.md',
      '归档/2026/测试笔记.md'
    );
    expect(rewritten).toContain('![架构图](../../../.assets/2026-12/arch.png)');
    expect(rewritten).toContain('../../%E5%8F%82%E8%80%83/%E8%A7%84%E8%8C%83.md#sec1');
  });

  it('目标文档重命名或移动时，自动重写其他 Markdown 与富文本中的引用', () => {
    const md = '查看 [[原方案]]、[[原方案|核心文档]] 以及 [规范](./原方案.md)。';
    const nextMd = rewriteIncomingMarkdownLinks(md, '首页.md', '原方案.md', '归档/新方案.md');
    expect(nextMd).toContain('[[归档/新方案]]');
    expect(nextMd).toContain('[[归档/新方案|核心文档]]');
    expect(nextMd).toContain('./%E5%BD%92%E6%A1%A3/%E6%96%B0%E6%96%B9%E6%A1%88.md');

    const richJson = JSON.stringify({
      format: 'sedge-richtext',
      schemaVersion: 1,
      doc: {
        type: 'doc',
        content: [
          {
            type: 'paragraph',
            content: [
              { type: 'docRef', attrs: { targetPath: '原方案.md', label: '原方案' } },
            ],
          },
        ],
      },
    });
    const nextRich = rewriteIncomingRichDocLinks(richJson, '原方案.md', '归档/新方案.md');
    expect(nextRich).toContain('"targetPath": "归档/新方案.md"');
  });

  it('按工作空间偏好格式化双链与提取 Frontmatter 语义', () => {
    expect(
      formatMarkdownDocLink({
        sourceDocPath: 'a/doc.md',
        targetDocPath: 'b/target.md',
        targetTitle: '目标文档',
        preferredFormat: 'wikilink',
      })
    ).toBe('[[b/target]]');

    expect(
      formatMarkdownDocLink({
        sourceDocPath: 'a/doc.md',
        targetDocPath: 'b/target.md',
        targetTitle: '目标文档',
        preferredFormat: 'relative-markdown',
      })
    ).toBe('[目标文档](../b/target.md)');

    const md = `---\ntags: [架构, 本地优先]\ncreated: 2026-12-20\n---\n# 标题\n\n参考 [规范](./spec.md) 与 [[导图]]\n`;
    const view = extractSemanticDocumentView('a/doc.md', 'markdown', md);
    expect(view.tags).toContain('架构');
    expect(view.tags).toContain('本地优先');
    expect(view.links).toContain('a/spec.md');
    expect(view.links).toContain('导图');
    expect(view.outline[0]?.anchorId).toBe('line-5');
  });

  it('LCS 行级差异算法能准确标记新增与删除行', () => {
    const diff = computeLineDiff('第一行\n旧第二行\n第三行', '第一行\n新第二行\n追加行\n第三行');
    expect(diff.some((d) => d.type === 'removed' && d.text === '旧第二行')).toBe(true);
    expect(diff.some((d) => d.type === 'added' && d.text === '新第二行')).toBe(true);
    expect(diff.some((d) => d.type === 'added' && d.text === '追加行')).toBe(true);
  });
});
