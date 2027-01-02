import { getIntlLocale, t } from '@sedge/i18n';
import {
  buildFileNameForKind,
  createInitialContentForKind,
  extractSemanticDocumentView,
  inferContentKindFromPath,
  joinRelativePath,
  normalizeRelativePath,
  rewriteAssetLinksForMovedDocument,
  rewriteIncomingMarkdownLinks,
  rewriteIncomingRichDocLinks,
  rewriteMovedMarkdownSelfLinks,
  stripContentExtension,
} from '@sedge/core';
import type {
  AssetEntry,
  BacklinkItem,
  ContentKind,
  DocumentMetadataStore,
  DocumentThemeDefinition,
  IndexStatus,
  PickedLocalAsset,
  PlatformAdapter,
  SaveAssetRequest,
  SaveAssetResult,
  SearchResultItem,
  TrashItem,
  WorkspaceConfig,
  WorkspaceNode,
} from '@sedge/shared-types';

const STORAGE_KEY = 'sedge_web_preview_vault_v1';

interface StoredFile {
  content: string;
  updatedAtMs: number;
  createdAtMs: number;
}

interface StoredAsset {
  fileName: string;
  mimeType: string;
  dataUrl: string;
  sizeBytes: number;
  updatedAtMs: number;
}

interface StoredVault {
  config: WorkspaceConfig;
  folders: string[];
  files: Record<string, StoredFile>;
  assets?: Record<string, StoredAsset>;
  docMeta: DocumentMetadataStore;
  customThemes: DocumentThemeDefinition[];
  trash: Array<
    TrashItem & {
      payload?: StoredFile;
      folderFiles?: Record<string, StoredFile>;
      subFolders?: string[];
    }
  >;
}

function buildSeedVault(): StoredVault {
  const now = Date.now();
  return {
    config: {
      schemaVersion: 1,
      workspaceId: 'web-preview-vault',
      name: t('shell:webPreview.vaultName'),
      defaultDocumentThemeId: 'modern-clean',
      preferredLinkFormat: 'relative-markdown',
      pinnedPaths: [],
      expandedFolders: ['Sedge 指南'],
      updatedAt: new Date().toISOString(),
    },
    folders: ['Sedge 指南'],
    files: {
      'Sedge 指南/欢迎使用 Sedge.doc.json': {
        createdAtMs: now,
        updatedAtMs: now,
        content: JSON.stringify(
          {
            format: 'sedge-richtext',
            schemaVersion: 1,
            title: '欢迎使用 Sedge',
            updatedAt: new Date(now).toISOString(),
            doc: {
              type: 'doc',
              content: [
                {
                  type: 'heading',
                  attrs: { level: 1 },
                  content: [{ type: 'text', text: '欢迎使用 Sedge 个人知识工作空间' }],
                },
                {
                  type: 'blockquote',
                  content: [
                    {
                      type: 'paragraph',
                      content: [
                        { type: 'text', text: 'Sedge 是一款' },
                        { type: 'text', marks: [{ type: 'bold' }], text: '本地优先、数据开放、简洁克制' },
                        { type: 'text', text: '的个人知识工作空间。所有文档、画板、导图与数据库都以清晰开放的文件真实保存在本地 ' },
                        { type: 'text', marks: [{ type: 'code' }], text: 'notes/' },
                        { type: 'text', text: ' 目录中。' },
                      ],
                    },
                  ],
                },
                {
                  type: 'heading',
                  attrs: { level: 2 },
                  content: [{ type: 'text', text: '五种内容形态' }],
                },
                {
                  type: 'table',
                  content: [
                    {
                      type: 'tableRow',
                      content: [
                        { type: 'tableHeader', content: [{ type: 'paragraph', content: [{ type: 'text', text: '内容类型' }] }] },
                        { type: 'tableHeader', content: [{ type: 'paragraph', content: [{ type: 'text', text: '适用场景' }] }] },
                        { type: 'tableHeader', content: [{ type: 'paragraph', content: [{ type: 'text', text: '使用提示' }] }] },
                      ],
                    },
                    {
                      type: 'tableRow',
                      content: [
                        { type: 'tableCell', content: [{ type: 'paragraph', content: [{ type: 'text', marks: [{ type: 'bold' }], text: 'Markdown' }] }] },
                        { type: 'tableCell', content: [{ type: 'paragraph', content: [{ type: 'text', text: '极速写作、技术沉淀、代码笔记' }] }] },
                        { type: 'tableCell', content: [{ type: 'paragraph', content: [{ type: 'text', text: '标准 .md 原文件，支持双链' }] }] },
                      ],
                    },
                    {
                      type: 'tableRow',
                      content: [
                        { type: 'tableCell', content: [{ type: 'paragraph', content: [{ type: 'text', marks: [{ type: 'bold' }], text: 'Sedge文档' }] }] },
                        { type: 'tableCell', content: [{ type: 'paragraph', content: [{ type: 'text', text: '图文混排、方案撰写、会议纪要' }] }] },
                        { type: 'tableCell', content: [{ type: 'paragraph', content: [{ type: 'text', text: '输入 / 插入任意内容块' }] }] },
                      ],
                    },
                    {
                      type: 'tableRow',
                      content: [
                        { type: 'tableCell', content: [{ type: 'paragraph', content: [{ type: 'text', marks: [{ type: 'bold' }], text: '白板' }] }] },
                        { type: 'tableCell', content: [{ type: 'paragraph', content: [{ type: 'text', text: '流程图、架构草图、白板发散' }] }] },
                        { type: 'tableCell', content: [{ type: 'paragraph', content: [{ type: 'text', text: '支持平移缩放与自动连线' }] }] },
                      ],
                    },
                    {
                      type: 'tableRow',
                      content: [
                        { type: 'tableCell', content: [{ type: 'paragraph', content: [{ type: 'text', marks: [{ type: 'bold' }], text: '思维导图' }] }] },
                        { type: 'tableCell', content: [{ type: 'paragraph', content: [{ type: 'text', text: '知识拆解、读书笔记、大纲规划' }] }] },
                        { type: 'tableCell', content: [{ type: 'paragraph', content: [{ type: 'text', text: 'Tab 子节点 / Enter 同级' }] }] },
                      ],
                    },
                    {
                      type: 'tableRow',
                      content: [
                        { type: 'tableCell', content: [{ type: 'paragraph', content: [{ type: 'text', marks: [{ type: 'bold' }], text: '多维数据库' }] }] },
                        { type: 'tableCell', content: [{ type: 'paragraph', content: [{ type: 'text', text: '任务追踪、资料归档、台账管理' }] }] },
                        { type: 'tableCell', content: [{ type: 'paragraph', content: [{ type: 'text', text: '表格 / 看板 / 画册多视图' }] }] },
                      ],
                    },
                  ],
                },
                {
                  type: 'heading',
                  attrs: { level: 2 },
                  content: [{ type: 'text', text: '快速上手清单' }],
                },
                {
                  type: 'taskList',
                  content: [
                    {
                      type: 'taskItem',
                      attrs: { checked: false },
                      content: [{ type: 'paragraph', content: [{ type: 'text', text: '在空白行输入 ' }, { type: 'text', marks: [{ type: 'code' }], text: '/' }, { type: 'text', text: ' 呼出快捷菜单，试试插入表格、折叠列表、公式或按钮' }] }],
                    },
                    {
                      type: 'taskItem',
                      attrs: { checked: false },
                      content: [{ type: 'paragraph', content: [{ type: 'text', text: '按下 ' }, { type: 'text', marks: [{ type: 'code' }], text: 'Ctrl / Cmd + K' }, { type: 'text', text: ' 体验全局搜索与快速跳转' }] }],
                    },
                    {
                      type: 'taskItem',
                      attrs: { checked: false },
                      content: [{ type: 'paragraph', content: [{ type: 'text', text: '点击左侧栏右上角 ' }, { type: 'text', marks: [{ type: 'code' }], text: '+' }, { type: 'text', text: ' 按钮新建画板、思维导图或数据库' }] }],
                    },
                    {
                      type: 'taskItem',
                      attrs: { checked: false },
                      content: [{ type: 'paragraph', content: [{ type: 'text', text: '右键任意标签页选择「分屏」，对照阅读两篇文档' }] }],
                    },
                  ],
                },
                {
                  type: 'detailsBlock',
                  attrs: { summary: '常用快捷键与小技巧', open: true },
                  content: [
                    {
                      type: 'bulletList',
                      content: [
                        { type: 'listItem', content: [{ type: 'paragraph', content: [{ type: 'text', marks: [{ type: 'bold' }], text: '应用与文档外观分离' }, { type: 'text', text: '：深色外壳下也可为单篇文档切换暖白纸张等排版主题，不修改原文内容。' }] }] },
                        { type: 'listItem', content: [{ type: 'paragraph', content: [{ type: 'text', marks: [{ type: 'bold' }], text: '收起/展开侧边栏' }, { type: 'text', text: '：按下 ' }, { type: 'text', marks: [{ type: 'code' }], text: 'Ctrl / Cmd + \\' }, { type: 'text', text: ' 获得专注写作空间。' }] }] },
                        { type: 'listItem', content: [{ type: 'paragraph', content: [{ type: 'text', marks: [{ type: 'bold' }], text: '双链格式' }, { type: 'text', text: '：点击左上角空间名称，可切换相对链接或 WikiLink 格式。' }] }] },
                      ],
                    },
                  ],
                },
                {
                  type: 'heading',
                  attrs: { level: 3 },
                  content: [{ type: 'text', text: '代码块与公式' }],
                },
                {
                  type: 'codeBlock',
                  attrs: { language: 'typescript' },
                  content: [
                    {
                      type: 'text',
                      text: "interface SedgeNote {\n  title: string;\n  kind: 'markdown' | 'document' | 'board' | 'mindmap' | 'database';\n  tags: string[];\n}",
                    },
                  ],
                },
                {
                  type: 'paragraph',
                  content: [
                    { type: 'text', text: '支持行内与独立 LaTeX 公式渲染，例如质能方程：' },
                    { type: 'mathBlock', attrs: { latex: 'E = mc^2' } },
                    { type: 'text', text: '，点击公式即可实时编辑。' },
                  ],
                },
                {
                  type: 'heading',
                  attrs: { level: 3 },
                  content: [{ type: 'text', text: '交互按钮' }],
                },
                {
                  type: 'paragraph',
                  content: [
                    { type: 'text', text: '你可以插入自定义操作按钮（悬停按钮可编辑文字、颜色与动作），点击下方按钮体验一键复制当前文档：' },
                  ],
                },
                {
                  type: 'actionButton',
                  attrs: {
                    buttonType: 'duplicate',
                    label: '创建本文档副本',
                    color: 'blue-soft',
                    url: '',
                  },
                },
              ],
            },
          },
          null,
          2
        ),
      },
    },
    docMeta: { schemaVersion: 1, entries: {} },
    customThemes: [],
    trash: [],
  };
}

function loadVault(): StoredVault {
  try {
    const raw = localStorage.getItem(STORAGE_KEY);
    if (raw) return JSON.parse(raw) as StoredVault;
  } catch {
    // ignore
  }
  const seed = buildSeedVault();
  saveVault(seed);
  return seed;
}

function saveVault(vault: StoredVault): void {
  try {
    localStorage.setItem(STORAGE_KEY, JSON.stringify(vault));
  } catch {
    // ignore quota errors
  }
}

function buildTree(vault: StoredVault): WorkspaceNode[] {
  const folderMap = new Map<string, WorkspaceNode>();
  const roots: WorkspaceNode[] = [];

  const ensureFolder = (folderPath: string): WorkspaceNode => {
    const existing = folderMap.get(folderPath);
    if (existing) return existing;
    const parts = folderPath.split('/');
    const name = parts[parts.length - 1]!;
    const node: WorkspaceNode = {
      relativePath: folderPath,
      name,
      fileName: name,
      nodeType: 'folder',
      sizeBytes: 0,
      updatedAtMs: Date.now(),
      createdAtMs: Date.now(),
      children: [],
    };
    folderMap.set(folderPath, node);
    if (parts.length === 1) {
      roots.push(node);
    } else {
      const parent = ensureFolder(parts.slice(0, -1).join('/'));
      parent.children!.push(node);
    }
    return node;
  };

  for (const f of vault.folders) {
    if (f) ensureFolder(normalizeRelativePath(f));
  }

  for (const [relPath, file] of Object.entries(vault.files)) {
    const parts = relPath.split('/');
    const fileName = parts[parts.length - 1]!;
    const kind = inferContentKindFromPath(relPath) ?? 'markdown';
    const docNode: WorkspaceNode = {
      relativePath: relPath,
      name: stripContentExtension(fileName),
      fileName,
      nodeType: 'document',
      contentKind: kind,
      sizeBytes: file.content.length,
      updatedAtMs: file.updatedAtMs,
      createdAtMs: file.createdAtMs,
    };
    if (parts.length === 1) {
      roots.push(docNode);
    } else {
      const parent = ensureFolder(parts.slice(0, -1).join('/'));
      parent.children!.push(docNode);
    }
  }

  const sortNodes = (arr: WorkspaceNode[]) => {
    arr.sort((a, b) => {
      const aDir = a.nodeType === 'folder' ? 0 : 1;
      const bDir = b.nodeType === 'folder' ? 0 : 1;
      if (aDir !== bDir) return aDir - bDir;
      return a.name.localeCompare(b.name, getIntlLocale());
    });
    for (const item of arr) {
      if (item.children) sortNodes(item.children);
    }
  };
  sortNodes(roots);
  return roots;
}

export function createWebPreviewPlatformAdapter(): PlatformAdapter {
  return {
    platformName: 'web-preview',

    getDefaultWorkspacePath: async () => 'SedgeBrowserPreviewVault',

    openOrInitWorkspace: async (rootPath) => {
      const vault = loadVault();
      return { rootPath, config: vault.config };
    },

    pickDirectoryDialog: async () => null,

    saveWorkspaceConfig: async (_root, config) => {
      const vault = loadVault();
      vault.config = config;
      saveVault(vault);
    },

    listWorkspaceTree: async () => buildTree(loadVault()),

    readDocumentText: async (_root, relativePath) => {
      const vault = loadVault();
      const file = vault.files[relativePath];
      if (!file) throw new Error(t('shell:webPreview.docNotFound', { path: relativePath }));
      return file.content;
    },

    writeDocumentText: async (_root, relativePath, content) => {
      const vault = loadVault();
      const now = Date.now();
      const prev = vault.files[relativePath];
      vault.files[relativePath] = {
        content,
        createdAtMs: prev?.createdAtMs ?? now,
        updatedAtMs: now,
      };
      saveVault(vault);
      return { updatedAtMs: now };
    },

    createFolder: async (_root, parentFolderPath, folderName) => {
      const vault = loadVault();
      const cleanName = folderName.trim() || t('common:untitled.folder');
      const rel = joinRelativePath(parentFolderPath, cleanName);
      if (!vault.folders.includes(rel)) {
        vault.folders.push(rel);
        saveVault(vault);
      }
      const now = Date.now();
      return {
        relativePath: rel,
        name: cleanName,
        fileName: cleanName,
        nodeType: 'folder',
        sizeBytes: 0,
        updatedAtMs: now,
        createdAtMs: now,
        children: [],
      };
    },

    createDocument: async (_root, req) => {
      const vault = loadVault();
      const fileName = buildFileNameForKind(req.name, req.contentKind);
      const rel = joinRelativePath(req.parentFolderPath, fileName);
      const title = stripContentExtension(fileName);
      const content =
        req.initialContent ?? createInitialContentForKind(req.contentKind, title);
      const now = Date.now();
      vault.files[rel] = { content, createdAtMs: now, updatedAtMs: now };
      saveVault(vault);
      return {
        relativePath: rel,
        name: title,
        fileName,
        nodeType: 'document',
        contentKind: req.contentKind,
        sizeBytes: content.length,
        updatedAtMs: now,
        createdAtMs: now,
      };
    },

    renameOrMoveNode: async (_root, oldPath, newPath) => {
      const vault = loadVault();
      const cleanOld = normalizeRelativePath(oldPath);
      const cleanNew = normalizeRelativePath(newPath);
      let updatedRefCount = 0;
      const movedPairs: Array<[string, string]> = [];

      if (vault.files[cleanOld]) {
        const entry = vault.files[cleanOld]!;
        delete vault.files[cleanOld];
        const rewritten = cleanNew.toLowerCase().endsWith('.md')
          ? rewriteMovedMarkdownSelfLinks(entry.content, cleanOld, cleanNew)
          : rewriteAssetLinksForMovedDocument(entry.content, cleanOld, cleanNew);
        if (rewritten !== entry.content) updatedRefCount += 1;
        vault.files[cleanNew] = { ...entry, content: rewritten, updatedAtMs: Date.now() };
        movedPairs.push([cleanOld, cleanNew]);
        if (vault.docMeta.entries[cleanOld]) {
          vault.docMeta.entries[cleanNew] = vault.docMeta.entries[cleanOld]!;
          delete vault.docMeta.entries[cleanOld];
        }
      } else {
        // Folder move/rename
        vault.folders = vault.folders.map((f) =>
          f === cleanOld
            ? cleanNew
            : f.startsWith(`${cleanOld}/`)
              ? `${cleanNew}${f.slice(cleanOld.length)}`
              : f
        );
        const oldPrefix = `${cleanOld}/`;
        for (const key of Object.keys(vault.files)) {
          if (key.startsWith(oldPrefix)) {
            const nextKey = `${cleanNew}/${key.slice(oldPrefix.length)}`;
            const entry = vault.files[key]!;
            const rewritten = nextKey.toLowerCase().endsWith('.md')
              ? rewriteMovedMarkdownSelfLinks(entry.content, key, nextKey)
              : rewriteAssetLinksForMovedDocument(entry.content, key, nextKey);
            if (rewritten !== entry.content) updatedRefCount += 1;
            vault.files[nextKey] = { ...entry, content: rewritten, updatedAtMs: Date.now() };
            delete vault.files[key];
            movedPairs.push([key, nextKey]);
            if (vault.docMeta.entries[key]) {
              vault.docMeta.entries[nextKey] = vault.docMeta.entries[key]!;
              delete vault.docMeta.entries[key];
            }
          }
        }
      }

      // 重写全库其他文档中指向被移动/重命名文档的引用
      for (const [docPath, file] of Object.entries(vault.files)) {
        let next = file.content;
        for (const [mOld, mNew] of movedPairs) {
          if (docPath.toLowerCase().endsWith('.md')) {
            next = rewriteIncomingMarkdownLinks(next, docPath, mOld, mNew);
          } else if (docPath.toLowerCase().endsWith('.doc.json')) {
            next = rewriteIncomingRichDocLinks(next, mOld, mNew);
          }
        }
        if (next !== file.content) {
          vault.files[docPath] = { ...file, content: next, updatedAtMs: Date.now() };
          updatedRefCount += 1;
        }
      }

      saveVault(vault);
      return {
        oldRelativePath: cleanOld,
        newRelativePath: cleanNew,
        updatedReferenceCount: updatedRefCount,
      };
    },

    moveToTrash: async (_root, relativePath) => {
      const vault = loadVault();
      const cleanPath = normalizeRelativePath(relativePath);
      const file = vault.files[cleanPath];
      const fileName = cleanPath.split('/').pop() ?? cleanPath;
      const trashId = `tr_${Date.now().toString(36)}_${Math.random().toString(36).slice(2, 6)}`;
      const item: TrashItem & {
        payload?: StoredFile;
        folderFiles?: Record<string, StoredFile>;
        subFolders?: string[];
      } = {
        trashId,
        originalRelativePath: cleanPath,
        fileName,
        nodeType: file ? 'document' : 'folder',
        contentKind: file ? inferContentKindFromPath(cleanPath) ?? undefined : undefined,
        deletedAtMs: Date.now(),
        payload: file,
      };
      if (file) {
        delete vault.files[cleanPath];
      } else {
        const prefix = `${cleanPath}/`;
        const subFolders = vault.folders.filter((f) => f === cleanPath || f.startsWith(prefix));
        const folderFiles: Record<string, StoredFile> = {};
        for (const key of Object.keys(vault.files)) {
          if (key.startsWith(prefix)) {
            folderFiles[key] = vault.files[key]!;
            delete vault.files[key];
          }
        }
        vault.folders = vault.folders.filter((f) => f !== cleanPath && !f.startsWith(prefix));
        item.folderFiles = folderFiles;
        item.subFolders = subFolders;
      }
      vault.trash.unshift(item);
      saveVault(vault);
      return item;
    },

    listTrash: async () => loadVault().trash,

    restoreFromTrash: async (_root, trashId) => {
      const vault = loadVault();
      const idx = vault.trash.findIndex((t) => t.trashId === trashId);
      if (idx === -1) throw new Error(t('shell:webPreview.trashItemNotFound'));
      const [item] = vault.trash.splice(idx, 1);
      if (item!.payload) {
        vault.files[item!.originalRelativePath] = item!.payload;
      } else if (item!.nodeType === 'folder') {
        const foldersToRestore = item!.subFolders?.length
          ? item!.subFolders
          : [item!.originalRelativePath];
        for (const f of foldersToRestore) {
          if (!vault.folders.includes(f)) vault.folders.push(f);
        }
        if (item!.folderFiles) {
          for (const [k, v] of Object.entries(item!.folderFiles)) {
            vault.files[k] = v;
          }
        }
      }
      saveVault(vault);
      return item!.originalRelativePath;
    },

    permanentlyDeleteTrashItem: async (_root, trashId) => {
      const vault = loadVault();
      vault.trash = vault.trash.filter((t) => t.trashId !== trashId);
      saveVault(vault);
    },

    readDocumentMetadataStore: async () => loadVault().docMeta,

    saveDocumentMetadataStore: async (_root, store) => {
      const vault = loadVault();
      vault.docMeta = store;
      saveVault(vault);
    },

    listCustomDocumentThemes: async () => loadVault().customThemes,

    saveCustomDocumentTheme: async (_root, theme) => {
      const vault = loadVault();
      vault.customThemes = [
        ...vault.customThemes.filter((t) => t.id !== theme.id),
        theme,
      ];
      saveVault(vault);
    },

    deleteCustomDocumentTheme: async (_root, themeId) => {
      const vault = loadVault();
      vault.customThemes = vault.customThemes.filter((t) => t.id !== themeId);
      saveVault(vault);
    },

    searchWorkspace: async (_root, query) => {
      const vault = loadVault();
      const kw = query.keyword.trim().toLowerCase();
      const results: SearchResultItem[] = [];

      for (const [relPath, file] of Object.entries(vault.files)) {
        const kind: ContentKind = inferContentKindFromPath(relPath) ?? 'markdown';
        if (query.contentKinds?.length && !query.contentKinds.includes(kind)) continue;
        const semantic = extractSemanticDocumentView(relPath, kind, file.content);
        const kindLabels: Record<ContentKind, string> = {
          markdown: 'markdown 笔记',
          document: 'sedge文档 富文本 文档',
          board: '无限画板 画板 白板',
          mindmap: '思维导图 导图',
          database: '数据库 表格',
        };
        const haystack = `${semantic.title}\n${semantic.plainText}\n${semantic.tags.join(' ')}\n${kindLabels[kind]}`.toLowerCase();
        if (kw && !haystack.includes(kw)) continue;
        const idx = kw ? semantic.plainText.toLowerCase().indexOf(kw) : -1;
        const snippet =
          idx >= 0
            ? semantic.plainText.slice(Math.max(0, idx - 24), idx + 84).replace(/\s+/g, ' ')
            : semantic.plainText.slice(0, 100).replace(/\s+/g, ' ');
        results.push({
          relativePath: relPath,
          title: semantic.title,
          contentKind: kind,
          snippet,
          tags: semantic.tags,
          updatedAtMs: file.updatedAtMs,
          score: semantic.title.toLowerCase().includes(kw) ? 10 : 1,
        });
      }
      return results.sort((a, b) => b.score - a.score || b.updatedAtMs - a.updatedAtMs);
    },

    getBacklinks: async (_root, targetRelativePath) => {
      const vault = loadVault();
      const stem = stripContentExtension(targetRelativePath);
      const name = stem.split('/').pop() ?? stem;
      const out: BacklinkItem[] = [];
      for (const [relPath, file] of Object.entries(vault.files)) {
        if (relPath === targetRelativePath) continue;
        const kind = inferContentKindFromPath(relPath) ?? 'markdown';
        const semantic = extractSemanticDocumentView(relPath, kind, file.content);
        if (semantic.links.some((l) => l === stem || l === name || l === targetRelativePath)) {
          out.push({
            sourceRelativePath: relPath,
            sourceTitle: semantic.title,
            sourceContentKind: kind,
            excerpt: t('shell:webPreview.backlinkExcerpt', { target: stem }),
          });
        }
      }
      return out;
    },

    getIndexStatus: async (): Promise<IndexStatus> => ({
      indexedDocumentCount: Object.keys(loadVault().files).length,
      lastIndexedAtMs: Date.now(),
      isRebuilding: false,
      tokenizerName: t('shell:webPreview.tokenizerName'),
    }),

    rebuildSearchIndex: async () => ({
      indexedDocumentCount: Object.keys(loadVault().files).length,
      lastIndexedAtMs: Date.now(),
      isRebuilding: false,
      tokenizerName: t('shell:webPreview.tokenizerName'),
    }),

    listDocumentIcons: async () => {
      const vault = loadVault();
      const out: Record<string, string> = {};
      for (const [relPath, file] of Object.entries(vault.files)) {
        const lower = relPath.toLowerCase();
        if (
          lower.endsWith('.doc.json') ||
          lower.endsWith('.board.json') ||
          lower.endsWith('.mindmap.json') ||
          lower.endsWith('.table')
        ) {
          try {
            const parsed = JSON.parse(file.content) as {
              icon?: unknown;
              schema?: { icon?: unknown };
            };
            const ic =
              typeof parsed.icon === 'string'
                ? parsed.icon
                : typeof parsed.schema?.icon === 'string'
                ? parsed.schema.icon
                : '';
            if (ic.trim()) {
              out[relPath] = ic.trim();
            }
          } catch {
            // ignore
          }
        } else if (lower.endsWith('.md')) {
          const m = /^(?:\uFEFF)?---[ \t]*\r?\n([\s\S]*?)\r?\n---/.exec(file.content);
          if (m?.[1]) {
            for (const line of m[1].split(/\r?\n/)) {
              if (/^[ \t]/.test(line)) continue;
              const im = /^icon:[ \t]*(.+)$/.exec(line);
              if (im?.[1]) {
                const rawVal = im[1].trim().replace(/^(['"])(.*)\1$/, '$2').trim();
                if (rawVal && rawVal !== 'null' && rawVal !== '~') {
                  out[relPath] = rawVal;
                }
                break;
              }
            }
          }
        }
      }
      return out;
    },

    saveAsset: async (_root, req: SaveAssetRequest): Promise<SaveAssetResult> => {
      const vault = loadVault();
      vault.assets ??= {};
      const now = new Date();
      const ym = `${now.getFullYear()}-${String(now.getMonth() + 1).padStart(2, '0')}`;
      const shortId = Math.random().toString(36).slice(2, 10);
      const cleanName = (req.fileName || 'asset.png').replace(/[\s<>:"/\\|?*]+/g, '_');
      const storedName = `ast_${shortId}_${cleanName}`;
      const assetPath = `${ym}/${storedName}`;
      const mimeType = req.mimeType || 'image/png';
      const dataUrl = `data:${mimeType};base64,${req.bytesBase64}`;
      const sizeBytes = Math.floor((req.bytesBase64.length * 3) / 4);
      vault.assets[assetPath] = {
        fileName: storedName,
        mimeType,
        dataUrl,
        sizeBytes,
        updatedAtMs: Date.now(),
      };
      saveVault(vault);
      return { assetPath, fileName: storedName, mimeType, sizeBytes };
    },

    readAssetDataUrl: async (_root, assetPath: string): Promise<string> => {
      const vault = loadVault();
      const clean = normalizeRelativePath(assetPath.replace(/^assets\//, ''));
      const found = vault.assets?.[clean];
      if (!found) throw new Error(t('shell:webPreview.assetNotFound', { path: clean }));
      return found.dataUrl;
    },

    listAssets: async (): Promise<AssetEntry[]> => {
      const vault = loadVault();
      const assets = vault.assets ?? {};
      const entries: AssetEntry[] = [];
      for (const [assetPath, item] of Object.entries(assets)) {
        const needle = `assets/${assetPath}`;
        const referencedBy = Object.entries(vault.files)
          .filter(([, file]) => file.content.includes(needle))
          .map(([docPath]) => docPath)
          .sort();
        entries.push({
          assetPath,
          fileName: item.fileName,
          mimeType: item.mimeType,
          sizeBytes: item.sizeBytes,
          updatedAtMs: item.updatedAtMs,
          referencedBy,
          isOrphan: referencedBy.length === 0,
        });
      }
      return entries.sort((a, b) => b.updatedAtMs - a.updatedAtMs);
    },

    deleteAssets: async (_root, assetPaths: string[]) => {
      const vault = loadVault();
      vault.assets ??= {};
      let deletedCount = 0;
      for (const p of assetPaths) {
        const clean = normalizeRelativePath(p.replace(/^assets\//, ''));
        if (vault.assets[clean]) {
          delete vault.assets[clean];
          deletedCount += 1;
        }
      }
      saveVault(vault);
      return { deletedCount };
    },

    pickAssetFilesDialog: async (): Promise<PickedLocalAsset[]> => {
      return new Promise((resolve) => {
        const input = document.createElement('input');
        input.type = 'file';
        input.multiple = true;
        input.accept = 'image/*,.pdf';
        input.onchange = async () => {
          const files = Array.from(input.files ?? []);
          const picked: PickedLocalAsset[] = [];
          for (const file of files) {
            const bytesBase64 = await new Promise<string>((res, rej) => {
              const reader = new FileReader();
              reader.onload = () => {
                const raw = String(reader.result ?? '');
                const idx = raw.indexOf(',');
                res(idx >= 0 ? raw.slice(idx + 1) : raw);
              };
              reader.onerror = () => rej(reader.error);
              reader.readAsDataURL(file);
            });
            picked.push({
              fileName: file.name,
              mimeType: file.type || 'application/octet-stream',
              bytesBase64,
            });
          }
          resolve(picked);
        };
        input.oncancel = () => resolve([]);
        input.click();
      });
    },

    subscribeExternalChanges: async () => () => {},

    windowControls: {
      minimize: async () => {},
      toggleMaximize: async () => {},
      close: async () => {},
      isMaximized: async () => false,
    },
  };
}
