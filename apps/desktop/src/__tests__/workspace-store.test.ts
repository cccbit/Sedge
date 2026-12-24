import { beforeEach, describe, expect, it, vi } from 'vitest';
import type {
  IndexStatus,
  PlatformAdapter,
  WorkspaceConfig,
  WorkspaceNode,
} from '@sedge/shared-types';

const mockFiles = new Map<string, string>();
let mockTree: WorkspaceNode[] = [];
let mockWriteImpl: (
  rootPath: string,
  relativePath: string,
  content: string,
  expectedHash?: string
) => Promise<{ updatedAtMs: number; contentHash?: string }>;

const writeCalls: Array<{
  relativePath: string;
  content: string;
  expectedHash?: string;
}> = [];

const mockIndexStatus: IndexStatus = {
  indexedDocumentCount: 2,
  lastIndexedAtMs: 0,
  isRebuilding: false,
  tokenizerName: 'mock',
};

const mockConfig: WorkspaceConfig = {
  schemaVersion: 1,
  workspaceId: 'ws-test',
  name: '测试空间',
  defaultDocumentThemeId: 'modern-clean',
  preferredLinkFormat: 'wikilink',
  pinnedPaths: [],
  expandedFolders: [],
  updatedAt: '2026-01-01T00:00:00.000Z',
};

const mockAdapter = {
  openOrInitWorkspace: vi.fn(async (rootPath: string) => ({
    rootPath,
    notesDir: `${rootPath}/notes`,
    assetsDir: `${rootPath}/.assets`,
    config: mockConfig,
  })),
  listWorkspaceTree: vi.fn(async () => mockTree),
  readDocumentMetadataStore: vi.fn(async () => ({ schemaVersion: 1, entries: {} })),
  listCustomDocumentThemes: vi.fn(async () => []),
  syncWorkspaceIndex: vi.fn(async () => mockIndexStatus),
  getIndexStatus: vi.fn(async () => mockIndexStatus),
  listTrash: vi.fn(async () => []),
  listAssets: vi.fn(async () => []),
  getBacklinks: vi.fn(async () => []),
  subscribeExternalChanges: vi.fn(async () => () => undefined),
  readDocumentText: vi.fn(async (_rootPath: string, relativePath: string) => {
    const content = mockFiles.get(relativePath);
    if (content === undefined) throw new Error(`missing: ${relativePath}`);
    return content;
  }),
  writeDocumentText: vi.fn(
    async (
      rootPath: string,
      relativePath: string,
      content: string,
      expectedHash?: string
    ) => {
      writeCalls.push({ relativePath, content, expectedHash });
      return mockWriteImpl(rootPath, relativePath, content, expectedHash);
    }
  ),
} as unknown as PlatformAdapter;

vi.mock('../platform', () => ({
  getPlatformAdapter: () => mockAdapter,
}));

vi.mock('sonner', () => ({
  toast: {
    success: vi.fn(),
    error: vi.fn(),
    warning: vi.fn(),
  },
}));

async function sha256Hex(text: string): Promise<string> {
  const encoded = new TextEncoder().encode(text);
  const digest = await globalThis.crypto.subtle.digest('SHA-256', encoded);
  return Array.from(new Uint8Array(digest))
    .map((b) => b.toString(16).padStart(2, '0'))
    .join('');
}

function createMemoryStorage(): Storage {
  const store = new Map<string, string>();
  return {
    get length() {
      return store.size;
    },
    clear() {
      store.clear();
    },
    getItem(key: string) {
      return store.has(key) ? store.get(key)! : null;
    },
    key(index: number) {
      return Array.from(store.keys())[index] ?? null;
    },
    removeItem(key: string) {
      store.delete(key);
    },
    setItem(key: string, value: string) {
      store.set(key, String(value));
    },
  };
}

describe('workspace-store core flows', () => {
  beforeEach(async () => {
    vi.clearAllMocks();
    writeCalls.length = 0;
    mockFiles.clear();
    mockFiles.set('a.md', '# A\n\ninitial');
    mockFiles.set('b.md', '# B\n\nsecond');
    mockTree = [
      {
        relativePath: 'a.md',
        name: 'a',
        fileName: 'a.md',
        nodeType: 'document',
        contentKind: 'markdown',
        sizeBytes: 12,
        createdAtMs: 1000,
        updatedAtMs: 1000,
      },
      {
        relativePath: 'b.md',
        name: 'b',
        fileName: 'b.md',
        nodeType: 'document',
        contentKind: 'markdown',
        sizeBytes: 11,
        createdAtMs: 2000,
        updatedAtMs: 2000,
      },
    ];
    mockWriteImpl = async (_root, rel, content) => {
      mockFiles.set(rel, content);
      return {
        updatedAtMs: Date.now(),
        contentHash: await sha256Hex(content),
      };
    };

    const storage = createMemoryStorage();
    vi.stubGlobal('window', {
      localStorage: storage,
      matchMedia: undefined,
      dispatchEvent: vi.fn(),
      addEventListener: vi.fn(),
      removeEventListener: vi.fn(),
    });
    vi.stubGlobal('localStorage', storage);

    const { useWorkspaceStore } = await import('../store/workspace-store');
    useWorkspaceStore.setState({
      rootPath: '/vault',
      tabs: [],
      activeTabPath: null,
      splitTabPath: null,
      documentContents: {},
      externalModifiedPaths: {},
      externalDiskSnapshots: {},
      lastSaveError: null,
      savingState: 'idle',
    });
  });

  it('passes expectedHash on save and updates baseline hash from response', async () => {
    const { useWorkspaceStore } = await import('../store/workspace-store');
    const initialHash = await sha256Hex('# A\n\ninitial');

    await useWorkspaceStore.getState().openDocument('a.md');
    useWorkspaceStore.getState().updateDocumentDraft('a.md', '# A\n\nupdated');
    const ok1 = await useWorkspaceStore.getState().saveDocumentNow('a.md');

    expect(ok1).toBe(true);
    expect(writeCalls[0]?.expectedHash).toBe(initialHash);
    expect(useWorkspaceStore.getState().tabs[0]?.isDirty).toBe(false);

    const updatedHash = await sha256Hex('# A\n\nupdated');
    useWorkspaceStore.getState().updateDocumentDraft('a.md', '# A\n\nupdated-2');
    const ok2 = await useWorkspaceStore.getState().saveDocumentNow('a.md');

    expect(ok2).toBe(true);
    expect(writeCalls[1]?.expectedHash).toBe(updatedHash);
  });

  it('surfaces conflict snapshot and preserves local draft on CONFLICT error', async () => {
    const { useWorkspaceStore } = await import('../store/workspace-store');
    await useWorkspaceStore.getState().openDocument('a.md');
    useWorkspaceStore.getState().updateDocumentDraft('a.md', '# A\n\nlocal draft');

    mockFiles.set('a.md', '# A\n\nexternal change');
    mockWriteImpl = async () => {
      throw new Error('CONFLICT: 文件已在外部被修改');
    };

    const ok = await useWorkspaceStore.getState().saveDocumentNow('a.md');

    expect(ok).toBe(false);
    const state = useWorkspaceStore.getState();
    expect(state.tabs.find((t) => t.relativePath === 'a.md')?.isDirty).toBe(true);
    expect(state.documentContents['a.md']).toBe('# A\n\nlocal draft');
    expect(state.externalModifiedPaths['a.md']).toBe(true);
    expect(state.externalDiskSnapshots['a.md']).toBe('# A\n\nexternal change');
  });

  it('clears stale baseline hash after dismissExternalNotice so manual overwrite succeeds', async () => {
    const { useWorkspaceStore } = await import('../store/workspace-store');
    await useWorkspaceStore.getState().openDocument('a.md');
    useWorkspaceStore.getState().updateDocumentDraft('a.md', '# A\n\nkeep local');
    useWorkspaceStore.getState().dismissExternalNotice('a.md');

    const ok = await useWorkspaceStore.getState().saveDocumentNow('a.md');
    expect(ok).toBe(true);
    expect(writeCalls[0]?.expectedHash).toBeUndefined();
    expect(mockFiles.get('a.md')).toBe('# A\n\nkeep local');
  });

  it('keeps dirty tab and draft intact when closeTab save fails', async () => {
    const { useWorkspaceStore } = await import('../store/workspace-store');
    await useWorkspaceStore.getState().openDocument('a.md');
    useWorkspaceStore.getState().updateDocumentDraft('a.md', '# A\n\nunsaved');

    mockWriteImpl = async () => {
      throw new Error('disk full');
    };

    useWorkspaceStore.getState().closeTab('a.md');
    await new Promise((r) => setTimeout(r, 20));

    const state = useWorkspaceStore.getState();
    expect(state.tabs.some((t) => t.relativePath === 'a.md')).toBe(true);
    expect(state.documentContents['a.md']).toBe('# A\n\nunsaved');
    expect(state.lastSaveError?.path).toBe('a.md');
  });

  it('restores persisted tabs, pin state, and split pane while filtering missing files', async () => {
    localStorage.setItem(
      'sedge_workspace_session_v1:/vault',
      JSON.stringify({
        tabs: [
          { relativePath: 'a.md', isPinned: true },
          { relativePath: 'deleted.md' },
          { relativePath: 'b.md' },
        ],
        activeTabPath: 'a.md',
        splitTabPath: 'b.md',
      })
    );

    const { useWorkspaceStore } = await import('../store/workspace-store');
    await useWorkspaceStore.getState().openWorkspace('/vault');

    const state = useWorkspaceStore.getState();
    expect(state.tabs.map((t) => t.relativePath)).toEqual(['a.md', 'b.md']);
    expect(state.tabs.find((t) => t.relativePath === 'a.md')?.isPinned).toBe(true);
    expect(state.activeTabPath).toBe('a.md');
    expect(state.splitTabPath).toBe('b.md');
  });

  it('supports VS Code style preview tabs: single slot replacement, promote on double-click/edit/drag, and direct fixed open', async () => {
    const { useWorkspaceStore } = await import('../store/workspace-store');
    await useWorkspaceStore.getState().openWorkspace('/vault');
    useWorkspaceStore.setState({ tabs: [], activeTabPath: null });

    // 1. 单击在预览标签中打开
    await useWorkspaceStore.getState().openDocument('a.md', { preview: true });
    expect(useWorkspaceStore.getState().tabs).toHaveLength(1);
    expect(useWorkspaceStore.getState().tabs[0]).toMatchObject({
      relativePath: 'a.md',
      isPreview: true,
    });

    // 2. 再次单击另一篇笔记：原位替换预览标签（全局最多 1 个预览标签）
    await useWorkspaceStore.getState().openDocument('b.md', { preview: true });
    expect(useWorkspaceStore.getState().tabs).toHaveLength(1);
    expect(useWorkspaceStore.getState().tabs[0]).toMatchObject({
      relativePath: 'b.md',
      isPreview: true,
    });

    // 3. 目标已在标签中：双击/非预览打开时直接切换并固定
    await useWorkspaceStore.getState().openDocument('b.md', { preview: false });
    expect(useWorkspaceStore.getState().tabs).toHaveLength(1);
    expect(useWorkspaceStore.getState().tabs[0]?.isPreview).toBe(false);

    // 4. 再单击 a.md 打开新预览标签，编辑正文后自动转为固定标签
    await useWorkspaceStore.getState().openDocument('a.md', { preview: true });
    expect(useWorkspaceStore.getState().tabs.map((t) => [t.relativePath, Boolean(t.isPreview)])).toEqual([
      ['b.md', false],
      ['a.md', true],
    ]);
    useWorkspaceStore.getState().updateDocumentDraft('a.md', '# A\n\nedited');
    expect(useWorkspaceStore.getState().tabs.find((t) => t.relativePath === 'a.md')?.isPreview).toBe(false);

    // 5. 拖动标签排序同时转固定
    useWorkspaceStore.setState((s) => ({
      tabs: s.tabs.map((t) => (t.relativePath === 'a.md' ? { ...t, isPreview: true } : t)),
    }));
    useWorkspaceStore.getState().reorderTabs('a.md', 'b.md');
    expect(useWorkspaceStore.getState().tabs.map((t) => t.relativePath)).toEqual(['a.md', 'b.md']);
    expect(useWorkspaceStore.getState().tabs[0]?.isPreview).toBe(false);
  });

  it('opens folders in the tab bar with shared preview-tab replacement and promotion', async () => {
    const { useWorkspaceStore, toFolderTabPath } = await import('../store/workspace-store');
    await useWorkspaceStore.getState().openWorkspace('/vault');
    useWorkspaceStore.setState({ tabs: [], activeTabPath: null });

    // 单击文档打开预览标签，再单击文件夹：原位替换预览标签为文件夹标签
    await useWorkspaceStore.getState().openDocument('a.md', { preview: true });
    useWorkspaceStore.getState().openFolder('notes', { preview: true });
    expect(useWorkspaceStore.getState().tabs).toHaveLength(1);
    expect(useWorkspaceStore.getState().tabs[0]).toMatchObject({
      relativePath: toFolderTabPath('notes'),
      title: 'notes',
      isFolder: true,
      isPreview: true,
    });
    expect(useWorkspaceStore.getState().activeTabPath).toBe(toFolderTabPath('notes'));

    // 双击/非预览打开同一文件夹：原位转为固定标签
    useWorkspaceStore.getState().openFolder('notes', { preview: false });
    expect(useWorkspaceStore.getState().tabs[0]?.isPreview).toBe(false);

    // 再打开文档预览标签，与固定文件夹标签共存
    await useWorkspaceStore.getState().openDocument('b.md', { preview: true });
    expect(useWorkspaceStore.getState().tabs.map((t) => [t.relativePath, Boolean(t.isFolder), Boolean(t.isPreview)])).toEqual([
      [toFolderTabPath('notes'), true, false],
      ['b.md', false, true],
    ]);

    // 关闭文件夹标签页
    useWorkspaceStore.getState().closeTab(toFolderTabPath('notes'));
    expect(useWorkspaceStore.getState().tabs.map((t) => t.relativePath)).toEqual(['b.md']);
  });
});
