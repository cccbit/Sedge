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
      name: 'Sedge 演示知识库',
      defaultDocumentThemeId: 'modern-clean',
      preferredLinkFormat: 'relative-markdown',
      pinnedPaths: [],
      expandedFolders: ['开始使用'],
      updatedAt: new Date().toISOString(),
    },
    folders: ['开始使用'],
    files: {
      '欢迎使用 Sedge.md': {
        createdAtMs: now,
        updatedAtMs: now,
        content: `# 欢迎使用 Sedge 个人知识工作空间

Sedge 是一款**本地优先、数据开放、简洁克制**的现代个人知识工作空间。

> 你当前看到的每一篇笔记、画板、思维导图与数据库，都以清晰开放的格式保存在工作空间目录中。切换右侧「文档外观」主题时，原文件内容一字节都不会被修改。

## 核心设计原则

- **双层本地优先架构**：开放文件是唯一数据真值，本地 SQLite + 中文混合分词索引可随时删除重建。
- **应用主题与文档主题分离**：外壳浅/深色与正文排版主题完全解耦，支持在深色应用外壳下保留「人文书卷」暖白纸张阅读体验。
- **五种内容独立演进**：Markdown、富文本文档、Konva 现代办公画板、思维导图与多视图数据库表格。

## 代码与表格排版预览

\`\`\`typescript
export interface WorkspaceConfig {
  schemaVersion: number;
  defaultDocumentThemeId: string;
}
\`\`\`

| 模块类型 | 开放存储格式 | 所属演进阶段 |
| :--- | :--- | :--- |
| Markdown 笔记 | 标准 \`.md\` | 第二阶段接入 CodeMirror 6 |
| 富文本文档 | 版本化 \`.doc.json\` | 第二阶段接入 Tiptap |
| 无限画板 | 独立模型 \`.canvas.json\` | 第三阶段接入 Konva.js |
| 思维导图 | 树形结构 \`.mindmap.json\` | 第三阶段接入布局与交互引擎 |
| 数据库表格 | 容器 \`.table/\` | 第三阶段接入 TanStack 多视图 |

试试按 \`Ctrl / Cmd + K\` 搜索中文双字词如 **画板**、**导图** 或 **主题**，也可关联查看 [[开始使用/产品研发规划]]。

#入门指南 #本地优先 #架构设计`,
      },
      '开始使用/产品研发规划.doc.json': {
        createdAtMs: now - 3000,
        updatedAtMs: now - 3000,
        content: JSON.stringify(
          {
            format: 'sedge-richtext',
            schemaVersion: 1,
            title: '产品研发规划',
            updatedAt: new Date(now - 3000).toISOString(),
            doc: {
              type: 'doc',
              content: [
                {
                  type: 'heading',
                  attrs: { level: 1 },
                  content: [{ type: 'text', text: 'Sedge 阶段研发规划' }],
                },
                {
                  type: 'paragraph',
                  content: [
                    {
                      type: 'text',
                      text: '本文档采用独立版本化 JSON 格式 (.doc.json) 存储，包含 schemaVersion 字段与向前兼容只读保护机制。',
                    },
                  ],
                },
                {
                  type: 'heading',
                  attrs: { level: 2 },
                  content: [{ type: 'text', text: '第一阶段底座已就绪' }],
                },
                {
                  type: 'paragraph',
                  content: [
                    {
                      type: 'text',
                      text: '已完成桌面端外壳、设计系统、Vault 五区目录、原子落盘、中文混合分词 FTS5 索引与应用/文档双轨主题体系。',
                    },
                  ],
                },
              ],
            },
          },
          null,
          2
        ),
      },
      '开始使用/系统模块拓扑图.canvas.json': {
        createdAtMs: now - 6000,
        updatedAtMs: now - 6000,
        content: JSON.stringify(
          {
            format: 'sedge-canvas',
            schemaVersion: 1,
            title: '系统模块拓扑图',
            updatedAt: new Date(now - 6000).toISOString(),
            viewport: { x: 0, y: 0, zoom: 1, gridMode: 'dots' },
            elements: {
              el_1: {
                id: 'el_1',
                type: 'shape',
                shape: 'rounded-rect',
                x: 80,
                y: 100,
                width: 210,
                height: 76,
                text: 'Vault 开放文件仓',
                fill: '#EFF6FF',
              },
              el_2: {
                id: 'el_2',
                type: 'shape',
                shape: 'rounded-rect',
                x: 380,
                y: 100,
                width: 220,
                height: 76,
                text: 'SQLite 中文混合索引',
                fill: '#F0FDF4',
              },
              el_3: {
                id: 'el_3',
                type: 'connector',
                label: '增量解析同步',
                startBinding: { elementId: 'el_1', anchor: 'right' },
                endBinding: { elementId: 'el_2', anchor: 'left' },
              },
            },
            groups: {},
          },
          null,
          2
        ),
      },
      '开始使用/个人知识体系导图.mindmap.json': {
        createdAtMs: now - 9000,
        updatedAtMs: now - 9000,
        content: JSON.stringify(
          {
            format: 'sedge-mindmap',
            schemaVersion: 1,
            title: '个人知识体系导图',
            updatedAt: new Date(now - 9000).toISOString(),
            layout: 'logic-right',
            rootId: 'root',
            nodes: {
              root: {
                id: 'root',
                text: 'Sedge 知识空间',
                childrenIds: ['n1', 'n2', 'n3'],
                collapsed: false,
              },
              n1: { id: 'n1', text: '文字创作（Markdown / 富文本）', childrenIds: [], collapsed: false },
              n2: { id: 'n2', text: '空间可视化（Konva 画板 / 思维导图）', childrenIds: [], collapsed: false },
              n3: { id: 'n3', text: '结构化数据（多视图数据库）', childrenIds: [], collapsed: false },
            },
            relations: [],
          },
          null,
          2
        ),
      },
      '开始使用/研发任务追踪.table': {
        createdAtMs: now - 12000,
        updatedAtMs: now - 12000,
        content: JSON.stringify(
          {
            schema: {
              format: 'sedge-database-schema',
              schemaVersion: 1,
              title: '研发任务追踪',
              columns: [
                { id: 'col_title', name: '任务名称', type: 'title', width: 260 },
                { id: 'col_phase', name: '所属阶段', type: 'select', width: 120 },
                { id: 'col_status', name: '状态', type: 'status', width: 110 },
              ],
            },
            records: [
              { id: 'rec_01', values: { col_title: '搭建 Tauri v2 桌面底座与中文 FTS5 索引', col_phase: '第一阶段', col_status: '已完成' } },
              { id: 'rec_02', values: { col_title: '接入 CodeMirror 6 与 Tiptap 双文字引擎', col_phase: '第二阶段', col_status: '待开始' } },
              { id: 'rec_03', values: { col_title: '实现 Konva 现代办公画板与自动跟随连线', col_phase: '第三阶段', col_status: '待开始' } },
            ],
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
      return a.name.localeCompare(b.name, 'zh-CN');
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
      if (!file) throw new Error(`文档不存在: ${relativePath}`);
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
      const rel = joinRelativePath(parentFolderPath, folderName.trim() || '新建文件夹');
      if (!vault.folders.includes(rel)) {
        vault.folders.push(rel);
        saveVault(vault);
      }
      const now = Date.now();
      return {
        relativePath: rel,
        name: folderName.trim() || '新建文件夹',
        fileName: folderName.trim() || '新建文件夹',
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
      if (idx === -1) throw new Error('回收站条目不存在');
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
          document: '富文本 文档',
          canvas: '无限画板 画板 白板',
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
            excerpt: `引用了 [[${stem}]]`,
          });
        }
      }
      return out;
    },

    getIndexStatus: async (): Promise<IndexStatus> => ({
      indexedDocumentCount: Object.keys(loadVault().files).length,
      lastIndexedAtMs: Date.now(),
      isRebuilding: false,
      tokenizerName: 'web-preview-memory-index',
    }),

    rebuildSearchIndex: async () => ({
      indexedDocumentCount: Object.keys(loadVault().files).length,
      lastIndexedAtMs: Date.now(),
      isRebuilding: false,
      tokenizerName: 'web-preview-memory-index',
    }),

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
      if (!found) throw new Error(`附件不存在: ${clean}`);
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
