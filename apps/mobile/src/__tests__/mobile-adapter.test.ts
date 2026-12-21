import { describe, expect, it } from 'vitest';
import { applyMobileFormatAction } from '../hooks/useVisualViewportKeyboard';
import { MobileSandboxAdapter } from '../platform/mobile-adapter';

describe('Mobile sandbox adapter & touch formatting toolbar', () => {
  it('supports sandbox document CRUD and search without desktop APIs', async () => {
    const adapter = new MobileSandboxAdapter('test-mobile-vault');
    const root = await adapter.getDefaultWorkspacePath();
    await adapter.openOrInitWorkspace(root);

    const created = await adapter.createDocument(root, {
      parentFolderPath: '',
      name: '移动随笔',
      contentKind: 'markdown',
      initialContent: '# 移动随笔\n触控流畅',
    });

    const content = await adapter.readDocumentText(root, created.relativePath);
    expect(content).toContain('触控流畅');

    const hits = await adapter.searchWorkspace(root, { keyword: '触控' });
    expect(hits.some((h) => h.relativePath === created.relativePath)).toBe(true);
  });

  it('inserts formatting syntax while preserving cursor position accurately', () => {
    const res1 = applyMobileFormatAction('Hello world', 6, 11, 'bold');
    expect(res1.nextText).toBe('Hello **world**');
    expect(res1.nextCursor).toBe(15);

    const res2 = applyMobileFormatAction('第一行', 3, 3, 'checkbox');
    expect(res2.nextText).toBe('第一行\n- [ ] ');
    expect(res2.nextCursor).toBe(res2.nextText.length);
  });
});
