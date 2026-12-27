import { describe, expect, it } from 'vitest';
import {
  classifyMarkdownLink,
  formatAlignBlock,
  navigateSlashMenuIndex,
  normalizeLinkHref,
  parseAlignBlock,
  parseImageMeta,
  validateUploadFiles,
} from '../index';

describe('@sedge/editor-shared 共享核心逻辑', () => {
  it('navigateSlashMenuIndex 支持 6 列网格与列表无缝二维导航', () => {
    expect(navigateSlashMenuIndex(0, 'ArrowRight', 11, 5, 6)).toBe(1);
    expect(navigateSlashMenuIndex(5, 'ArrowRight', 11, 5, 6)).toBe(0);
    expect(navigateSlashMenuIndex(0, 'ArrowDown', 11, 5, 6)).toBe(6);
    expect(navigateSlashMenuIndex(6, 'ArrowDown', 11, 5, 6)).toBe(11);
    expect(navigateSlashMenuIndex(11, 'ArrowUp', 11, 5, 6)).toBe(6);
  });

  it('normalizeLinkHref 与 classifyMarkdownLink 安全校验链接协议', () => {
    expect(normalizeLinkHref('https://sedge.dev')).toBe('https://sedge.dev');
    expect(normalizeLinkHref('javascript:alert(1)')).toBeNull();
    expect(classifyMarkdownLink('.assets/2026-12/a.pdf')?.kind).toBe('asset');
    expect(classifyMarkdownLink('./note.md')?.kind).toBe('doc');
  });

  it('syntax-spec 共享解析图片元数据与对齐块', () => {
    expect(parseImageMeta('架构图|75%|right')).toEqual({
      cleanAlt: '架构图',
      widthPercent: 75,
      align: 'right',
    });
    const html = formatAlignBlock('居中文本', 'center');
    expect(parseAlignBlock(html)?.align).toBe('center');
  });

  it('validateUploadFiles 过滤空文件与超限文件', () => {
    const emptyFile = { name: 'empty.txt', size: 0 } as File;
    const validFile = { name: 'ok.png', size: 1024 } as File;
    const hugeFile = { name: 'huge.mp4', size: 300 * 1024 * 1024 } as File;
    const res = validateUploadFiles([emptyFile, validFile, hugeFile]);
    expect(res.validFiles).toHaveLength(1);
    expect(res.validFiles[0]?.name).toBe('ok.png');
    expect(res.errorMessage).toContain('empty.txt');
    expect(res.errorMessage).toContain('huge.mp4');
  });
});
