import { describe, expect, it } from 'vitest';
import type { JSONContent } from '@tiptap/core';
import { MarkdownDocumentSession } from '../session/MarkdownDocumentSession';

function cloneDoc(doc: JSONContent): JSONContent {
  return JSON.parse(JSON.stringify(doc)) as JSONContent;
}

describe('MarkdownDocumentSession: dual-mode sync & unified Undo/Redo', () => {
  it('preserves untouched markdown verbatim across Preview -> Source -> Preview round-trip', () => {
    const raw = [
      'Setext Heading',
      '==============',
      '',
      '',
      '* _untouched item_',
      '',
      'Editable paragraph.',
      '',
      '~~~ts',
      'const a = 1;',
      '~~~',
      '',
    ].join('\n');

    const session = new MarkdownDocumentSession(raw, { initialMode: 'live' });
    const doc = cloneDoc(session.getDoc());
    // 仅修改第 3 块（index 2: Editable paragraph.）
    doc.content![2]!.content = [{ type: 'text', text: 'Updated in preview.' }];

    const toSource = session.switchMode('source', {
      doc,
      cursorAnchor: { blockIndex: 2, textOffset: 7 },
      scrollRatio: 0.42,
    });

    expect(toSource.markdown).toContain('Setext Heading\n==============');
    expect(toSource.markdown).toContain('* _untouched item_');
    expect(toSource.markdown).toContain('~~~ts\nconst a = 1;\n~~~');
    expect(toSource.markdown).toContain('Updated in preview.');
    expect(toSource.scrollRatio).toBe(0.42);
    expect(toSource.cursorOffset).toBeGreaterThan(0);

    const backToPreview = session.switchMode('live', {
      markdown: toSource.markdown,
      cursorOffset: toSource.cursorOffset,
      scrollRatio: 0.42,
    });

    expect(backToPreview.markdown).toBe(toSource.markdown);
    expect(backToPreview.cursorAnchor.blockIndex).toBe(2);
    expect(backToPreview.scrollRatio).toBe(0.42);
  });

  it('maintains 100% consistent Undo/Redo across alternating Preview and Source edits', () => {
    let clock = 1000;
    const initial = '# Title\n\nStep 0\n';
    const session = new MarkdownDocumentSession(initial, {
      initialMode: 'live',
      coalesceMs: 400,
      now: () => clock,
    });

    // 1. 预览模式编辑 -> Step 1
    clock += 1000;
    const doc1 = cloneDoc(session.getDoc());
    doc1.content![1]!.content = [{ type: 'text', text: 'Step 1 (preview)' }];
    session.commitFromPreview(doc1, { cursorAnchor: { blockIndex: 1, textOffset: 6 } });
    const md1 = session.getMarkdown();
    expect(md1).toBe('# Title\n\nStep 1 (preview)\n');

    // 2. 切到源码模式并编辑 -> Step 2
    clock += 1000;
    session.switchMode('source', { doc: doc1 });
    clock += 1000;
    const md2 = '# Title\n\nStep 2 (source)\n';
    session.commitFromSource(md2, { cursorOffset: md2.indexOf('source'), scrollRatio: 0.3 });
    expect(session.getMarkdown()).toBe(md2);

    // 3. 切回预览模式并编辑 -> Step 3
    clock += 1000;
    const switchedLive = session.switchMode('live', {
      markdown: md2,
      cursorOffset: md2.indexOf('source'),
      scrollRatio: 0.3,
    });
    expect(switchedLive.cursorAnchor.blockIndex).toBe(1);

    clock += 1000;
    const doc3 = cloneDoc(switchedLive.doc);
    doc3.content![1]!.content = [{ type: 'text', text: 'Step 3 (preview again)' }];
    session.commitFromPreview(doc3, {
      cursorAnchor: { blockIndex: 1, textOffset: 10 },
      scrollRatio: 0.5,
    });
    const md3 = session.getMarkdown();
    expect(md3).toBe('# Title\n\nStep 3 (preview again)\n');
    expect(session.canUndo()).toBe(true);
    expect(session.canRedo()).toBe(false);

    // 4. 在预览模式连续 3 次撤销：Step 3 -> Step 2 -> Step 1 -> Step 0
    const u1 = session.undo();
    expect(u1?.entry.markdown).toBe(md2);
    const u2 = session.undo();
    expect(u2?.entry.markdown).toBe(md1);
    const u3 = session.undo();
    expect(u3?.entry.markdown).toBe(initial);
    expect(session.canUndo()).toBe(false);
    expect(session.undo()).toBeNull();

    // 5. 先重做 1 步（到 Step 1），再切到源码模式继续重做（到 Step 2、Step 3）
    const r1 = session.redo();
    expect(r1?.entry.markdown).toBe(md1);

    session.switchMode('source');
    const r2 = session.redo();
    expect(r2?.entry.markdown).toBe(md2);
    const r3 = session.redo();
    expect(r3?.entry.markdown).toBe(md3);
    expect(session.canRedo()).toBe(false);
    expect(session.redo()).toBeNull();
  });

  it('coalesces rapid typing in same mode without overwriting initial baseline, and isolates mode switch checkpoints', () => {
    let clock = 1000;
    const session = new MarkdownDocumentSession('Base\n', {
      initialMode: 'source',
      coalesceMs: 500,
      now: () => clock,
    });

    // 第 1 次输入（不能覆盖 entries[0] 基线）
    clock += 100;
    session.commitFromSource('Base a\n', { cursorOffset: 6 });
    expect(session.getHistoryLength()).toBe(2);

    // 200ms 内连续输入，合并到同一历史步
    clock += 200;
    session.commitFromSource('Base ab\n', { cursorOffset: 7 });
    expect(session.getHistoryLength()).toBe(2);
    expect(session.getMarkdown()).toBe('Base ab\n');

    // 切换模式强制固化检查点，切回后即便在 100ms 内编辑也会开启新历史步
    clock += 100;
    const switched = session.switchMode('live', { markdown: 'Base ab\n', cursorOffset: 7 });
    const nextDoc = cloneDoc(switched.doc);
    nextDoc.content![0]!.content = [{ type: 'text', text: 'Base abc' }];
    clock += 100;
    session.commitFromPreview(nextDoc);
    expect(session.getHistoryLength()).toBe(3);

    expect(session.undo()?.entry.markdown).toBe('Base ab\n');
    expect(session.undo()?.entry.markdown).toBe('Base\n');
  });

  it('prunes redo future when a new edit occurs after Undo', () => {
    let clock = 1000;
    const session = new MarkdownDocumentSession('A\n', {
      initialMode: 'source',
      coalesceMs: 100,
      now: () => clock,
    });

    clock += 500;
    session.commitFromSource('B\n');
    clock += 500;
    session.commitFromSource('C\n');

    expect(session.undo()?.entry.markdown).toBe('B\n');
    expect(session.canRedo()).toBe(true);

    clock += 500;
    session.commitFromSource('D\n');
    expect(session.canRedo()).toBe(false);
    expect(session.undo()?.entry.markdown).toBe('B\n');
    expect(session.redo()?.entry.markdown).toBe('D\n');
  });

  it('resets state and history cleanly on external disk reload', () => {
    let clock = 1000;
    const session = new MarkdownDocumentSession('Old\n', {
      initialMode: 'live',
      now: () => clock,
    });
    clock += 1000;
    session.commitFromSource('Edited\n');
    expect(session.canUndo()).toBe(true);

    const reset = session.resetExternal('# Reloaded from disk\n\nBody\n');
    expect(reset.markdown).toBe('# Reloaded from disk\n\nBody\n');
    expect(session.canUndo()).toBe(false);
    expect(session.canRedo()).toBe(false);
    expect(session.getHistoryLength()).toBe(1);
    expect(session.getDoc().content?.[0]?.type).toBe('heading');
  });
});
