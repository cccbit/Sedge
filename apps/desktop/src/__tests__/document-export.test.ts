import { describe, expect, it } from 'vitest';
import {
  buildExportBodyHtml,
  rewriteMarkdownAssetsForBundle,
  stripMarkdownMediaAndAttachments,
} from '../services/document-export';

describe('document-export Markdown P0 修复验证', () => {
  it('rewriteMarkdownAssetsForBundle 同时收集并重写图片、附件与视频路径', () => {
    const md = [
      '![图注|50%|left](../../.assets/2026-12/a.png)',
      '[📎 需求文档.pdf](../../.assets/2026-12/spec.pdf)',
      '<video src="../../.assets/2026-12/demo.mp4" controls width="100%" title="演示"></video>',
    ].join('\n\n');

    const result = rewriteMarkdownAssetsForBundle(md);
    expect(result.assetSubPaths).toEqual([
      '2026-12/a.png',
      '2026-12/spec.pdf',
      '2026-12/demo.mp4',
    ]);
    expect(result.markdown).toContain('![图注|50%|left](./assets/a.png)');
    expect(result.markdown).toContain('[📎 需求文档.pdf](./assets/spec.pdf)');
    expect(result.markdown).toContain('src="./assets/demo.mp4"');
  });

  it('stripMarkdownMediaAndAttachments 会同时剥离图片、附件与视频标签', () => {
    const md = [
      '# 标题',
      '',
      '![图](.assets/a.png)',
      '',
      '<video src=".assets/demo.mp4" controls width="100%" title="演示"></video>',
      '',
      '正文内容',
    ].join('\n');

    const stripped = stripMarkdownMediaAndAttachments(md);
    expect(stripped).not.toContain('<video');
    expect(stripped).not.toContain('.assets/a.png');
    expect(stripped).toContain('正文内容');
  });

  it('buildExportBodyHtml 导出 Markdown 时保留块级公式、H5/H6、对齐块与视频降级', async () => {
    const md = [
      '##### 五级标题',
      '',
      '<div align="justify">两端对齐</div>',
      '',
      '$$',
      'a^2 + b^2 = c^2',
      '$$',
      '',
      '<video src=".assets/demo.mp4" controls width="100%" title="演示视频"></video>',
    ].join('\n');

    const html = await buildExportBodyHtml({
      contentKind: 'markdown',
      content: md,
      title: '测试',
      targetFormat: 'print',
    });

    expect(html).toContain('<h5>五级标题</h5>');
    expect(html).toContain('text-align:justify');
    expect(html).toContain('katex');
    expect(html).toContain('🎬 演示视频');
  });
});
