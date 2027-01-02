export type ContentKind =
  | 'markdown'
  | 'document'
  | 'database'
  | 'board'
  | 'mindmap';

export interface ContentKindMeta {
  readonly kind: ContentKind;
  readonly label: string;
  readonly shortLabel: string;
  readonly extension: string;
  readonly isDirectoryContainer: boolean;
  readonly supportsDocumentTheme: boolean;
  readonly description: string;
}

export const CONTENT_KIND_META: Record<ContentKind, ContentKindMeta> = {
  markdown: {
    kind: 'markdown',
    label: 'Markdown',
    shortLabel: 'Markdown',
    extension: '.md',
    isDirectoryContainer: false,
    supportsDocumentTheme: true,
    description: '标准 CommonMark / GFM 纯文本笔记',
  },
  document: {
    kind: 'document',
    label: '文档',
    shortLabel: '文档',
    extension: '.doc.json',
    isDirectoryContainer: false,
    supportsDocumentTheme: true,
    description: 'Sedge 专属结构化块级排版文档（版本化 JSON）',
  },
  database: {
    kind: 'database',
    label: '数据库',
    shortLabel: '数据库',
    extension: '.table',
    isDirectoryContainer: true,
    supportsDocumentTheme: false,
    description: '支持表格、看板、画册的多视图结构化数据集',
  },
  board: {
    kind: 'board',
    label: '白板',
    shortLabel: '白板',
    extension: '.board.json',
    isDirectoryContainer: false,
    supportsDocumentTheme: false,
    description: '现代化自由办公画布与结构化连线',
  },
  mindmap: {
    kind: 'mindmap',
    label: '思维导图',
    shortLabel: '导图',
    extension: '.mindmap.json',
    isDirectoryContainer: false,
    supportsDocumentTheme: false,
    description: '键盘驱动的树形发散与大纲导图',
  },
};

export type WorkspaceNodeType = 'folder' | 'document';

export interface WorkspaceNode {
  /** 相对于 notes/ 的规范化正斜杠路径，如 "项目/架构思考.md" */
  readonly relativePath: string;
  /** 展示名称（文档不含后缀，文件夹为目录名） */
  readonly name: string;
  /** 磁盘文件名（含后缀） */
  readonly fileName: string;
  readonly nodeType: WorkspaceNodeType;
  readonly contentKind?: ContentKind;
  readonly sizeBytes: number;
  readonly updatedAtMs: number;
  readonly createdAtMs: number;
  readonly children?: WorkspaceNode[];
}

export interface TrashItem {
  readonly trashId: string;
  readonly originalRelativePath: string;
  readonly fileName: string;
  readonly nodeType: WorkspaceNodeType;
  readonly contentKind?: ContentKind;
  readonly icon?: string;
  readonly deletedAtMs: number;
}

export type TreeSortMode = 'manual' | 'name' | 'updated' | 'created' | 'kind';
export type TreeSortDirection = 'asc' | 'desc';

export interface TreeSortPolicy {
  readonly mode: TreeSortMode;
  readonly direction: TreeSortDirection;
  /** 自动排序模式下是否将纯文件夹置顶（带子文档的母文档归类为文档） */
  readonly foldersFirst?: boolean;
}

export interface WorkspaceTreeSortConfig {
  readonly defaultPolicy: TreeSortPolicy;
  /** 单文件夹 / 母文档伴生目录的独立排序覆盖，key 为规范化目录相对路径 */
  readonly folderOverrides?: Record<string, TreeSortPolicy>;
  /** 按父目录分桶的手动排序序列，key 为父目录相对路径（根目录为 ""），值为子项的 fileName 列表 */
  readonly manualOrder?: Record<string, string[]>;
}

export interface WorkspaceConfig {
  readonly schemaVersion: number;
  readonly workspaceId: string;
  readonly name: string;
  readonly defaultDocumentThemeId: string;
  readonly preferredLinkFormat: 'relative-markdown' | 'wikilink';
  readonly pinnedPaths: string[];
  readonly expandedFolders: string[];
  readonly treeSort?: WorkspaceTreeSortConfig;
  readonly updatedAt: string;
}

export interface WorkspaceInfo {
  readonly rootPath: string;
  readonly config: WorkspaceConfig;
  /** 桌面端自定义流式资源协议的确定性工作空间 ID（用于前端零 IPC 拼接资源 URL） */
  readonly vaultProtocolId?: string;
}

export interface DocumentMetadataEntry {
  /** 'inherit' 或未设置表示继承工作空间/全局默认文档主题 */
  readonly documentThemeId?: string | 'inherit';
  readonly icon?: string;
  readonly pinned?: boolean;
  /** 是否锁定页面为只读模式，防止误编辑 */
  readonly locked?: boolean;
  /** 单页覆盖页宽设置（未设置则继承全局默认页宽） */
  readonly pageWidth?: 'standard' | 'wide' | 'full';
  /** 单页覆盖标题样式（未设置则继承全局默认标题样式） */
  readonly titleStyle?: 'standard' | 'small' | 'hidden';
  readonly updatedAt?: string;
}

export interface DocumentMetadataStore {
  readonly schemaVersion: number;
  /** key 为相对于 notes/ 的规范化正斜杠路径 */
  readonly entries: Record<string, DocumentMetadataEntry>;
}
