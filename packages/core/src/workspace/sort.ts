import type {
  ContentKind,
  TreeSortDirection,
  TreeSortMode,
  TreeSortPolicy,
  WorkspaceNode,
  WorkspaceTreeSortConfig,
} from '@sedge/shared-types';
import { getIntlLocale, t } from '@sedge/i18n';

/** 默认排序策略：名称 A → Z 自然排序，文件夹置顶 */
export const DEFAULT_TREE_SORT_POLICY: TreeSortPolicy = {
  mode: 'name',
  direction: 'asc',
  foldersFirst: true,
};

export const DEFAULT_TREE_SORT_CONFIG: WorkspaceTreeSortConfig = {
  defaultPolicy: DEFAULT_TREE_SORT_POLICY,
};

/** 按当前 locale 缓存 Collator 实例：自然数字（第2章 < 第10章）+ 忽略大小写 */
const NATURAL_COLLATOR_CACHE = new Map<string, Intl.Collator>();

function getNaturalCollator(): Intl.Collator {
  const locale = getIntlLocale();
  let collator = NATURAL_COLLATOR_CACHE.get(locale);
  if (!collator) {
    collator = new Intl.Collator(locale, {
      numeric: true,
      sensitivity: 'base',
    });
    NATURAL_COLLATOR_CACHE.set(locale, collator);
  }
  return collator;
}

const CONTENT_KIND_RANK: Record<ContentKind, number> = {
  document: 1,
  markdown: 2,
  database: 3,
  board: 4,
  mindmap: 5,
};

export interface PairedWorkspaceEntry {
  readonly node: WorkspaceNode;
  /** 若该文档存在同名伴生文件夹，记录对应文件夹节点 */
  readonly pairedFolder?: WorkspaceNode;
}

export interface ResolvedFolderSortPolicy {
  readonly policy: TreeSortPolicy;
  readonly isOverridden: boolean;
}

export function compareNamesNatural(a: string, b: string): number {
  const cmp = getNaturalCollator().compare(a, b);
  if (cmp !== 0) return cmp;
  return a.localeCompare(b);
}

export function normalizeTreeSortPolicy(policy?: Partial<TreeSortPolicy> | null): TreeSortPolicy {
  const validModes: TreeSortMode[] = ['manual', 'name', 'updated', 'created', 'kind'];
  const mode: TreeSortMode =
    policy?.mode && validModes.includes(policy.mode) ? policy.mode : 'name';
  const direction: TreeSortDirection = policy?.direction === 'desc' ? 'desc' : 'asc';
  const foldersFirst =
    typeof policy?.foldersFirst === 'boolean' ? policy.foldersFirst : mode !== 'manual';
  return { mode, direction, foldersFirst };
}

const NORMALIZED_SORT_CONFIG_CACHE = new WeakMap<
  WorkspaceTreeSortConfig,
  WorkspaceTreeSortConfig
>();

export function normalizeTreeSortConfig(
  config?: WorkspaceTreeSortConfig | null
): WorkspaceTreeSortConfig {
  if (!config) {
    return { defaultPolicy: { ...DEFAULT_TREE_SORT_POLICY } };
  }
  const cached = NORMALIZED_SORT_CONFIG_CACHE.get(config);
  if (cached) {
    return cached;
  }
  const defaultPolicy = normalizeTreeSortPolicy(config.defaultPolicy);
  const folderOverrides: Record<string, TreeSortPolicy> = {};
  if (config.folderOverrides) {
    for (const [key, val] of Object.entries(config.folderOverrides)) {
      if (!val) continue;
      const cleanKey = key.replace(/^\/+|\/+$/g, '');
      if (cleanKey) {
        folderOverrides[cleanKey] = normalizeTreeSortPolicy(val);
      }
    }
  }
  const manualOrder: Record<string, string[]> = {};
  if (config.manualOrder) {
    for (const [key, list] of Object.entries(config.manualOrder)) {
      if (!Array.isArray(list)) continue;
      const cleanKey = key.replace(/^\/+|\/+$/g, '');
      const deduped = Array.from(new Set(list.filter((item) => typeof item === 'string' && item.length > 0)));
      if (deduped.length > 0) {
        manualOrder[cleanKey] = deduped;
      }
    }
  }
  const result: WorkspaceTreeSortConfig = {
    defaultPolicy,
    ...(Object.keys(folderOverrides).length > 0 ? { folderOverrides } : {}),
    ...(Object.keys(manualOrder).length > 0 ? { manualOrder } : {}),
  };
  NORMALIZED_SORT_CONFIG_CACHE.set(config, result);
  NORMALIZED_SORT_CONFIG_CACHE.set(result, result);
  return result;
}

function resolveFolderSortPolicyFromNormalized(
  normalized: WorkspaceTreeSortConfig,
  cleanFolder: string
): ResolvedFolderSortPolicy {
  if (cleanFolder && normalized.folderOverrides?.[cleanFolder]) {
    return {
      policy: normalized.folderOverrides[cleanFolder]!,
      isOverridden: true,
    };
  }
  return {
    policy: normalized.defaultPolicy,
    isOverridden: false,
  };
}

export function resolveFolderSortPolicy(
  config: WorkspaceTreeSortConfig | undefined | null,
  folderPath: string
): ResolvedFolderSortPolicy {
  const normalized = normalizeTreeSortConfig(config);
  const cleanFolder = folderPath.replace(/^\/+|\/+$/g, '');
  return resolveFolderSortPolicyFromNormalized(normalized, cleanFolder);
}

/**
 * 将同级中「文档 X」与「同名文件夹 X」配对合并：
 * - 纯文件夹保持为文件夹节点
 * - 文档节点若存在同名文件夹，附带 pairedFolder 属性，同名文件夹本身不再单独展示
 */
export function mergePairedDocumentEntries(
  list: readonly WorkspaceNode[]
): PairedWorkspaceEntry[] {
  const folderByName = new Map<string, WorkspaceNode>();
  const docNames = new Set<string>();
  for (const node of list) {
    if (node.nodeType === 'folder') {
      folderByName.set(node.name, node);
    } else {
      docNames.add(node.name);
    }
  }
  const entries: PairedWorkspaceEntry[] = [];
  for (const node of list) {
    if (node.nodeType === 'folder' && docNames.has(node.name)) {
      continue;
    }
    const pairedFolder = node.nodeType === 'document' ? folderByName.get(node.name) : undefined;
    entries.push(pairedFolder ? { node, pairedFolder } : { node });
  }
  return entries;
}

/**
 * 对同一目录下的可见节点（已完成同名母文档配对合并）执行排序。
 * 规则：
 * - 带子文档的母文档归类为文档（不因增删子文档导致位置跳动）
 * - manual 模式：按 manualOrder[folderPath] 自由混排，未记录的新文件按名称自然升序附于末尾
 * - 自动模式：支持 foldersFirst 开关，以及 name/updated/created/kind 正反序
 */
export function sortPairedWorkspaceEntries(
  entries: readonly PairedWorkspaceEntry[],
  folderPath: string,
  config?: WorkspaceTreeSortConfig | null
): PairedWorkspaceEntry[] {
  const normalized = normalizeTreeSortConfig(config);
  const cleanFolder = folderPath.replace(/^\/+|\/+$/g, '');
  const { policy } = resolveFolderSortPolicyFromNormalized(normalized, cleanFolder);
  const copy = [...entries];

  if (policy.mode === 'manual') {
    const orderList = normalized.manualOrder?.[cleanFolder] ?? [];
    const indexMap = new Map<string, number>();
    orderList.forEach((fileName, idx) => indexMap.set(fileName, idx));

    copy.sort((ea, eb) => {
      const a = ea.node;
      const b = eb.node;
      const ia = indexMap.get(a.fileName);
      const ib = indexMap.get(b.fileName);
      if (ia !== undefined && ib !== undefined) {
        return ia - ib;
      }
      if (ia !== undefined) return -1;
      if (ib !== undefined) return 1;
      // 未记录在 manualOrder 中的新文件 / 外部文件兜底按自然名称升序追加在末尾
      return compareNamesNatural(a.name, b.name) || compareNamesNatural(a.fileName, b.fileName);
    });
    return copy;
  }

  const foldersFirst = policy.foldersFirst !== false;
  const dirSign = policy.direction === 'desc' ? -1 : 1;

  copy.sort((ea, eb) => {
    const a = ea.node;
    const b = eb.node;
    if (foldersFirst && a.nodeType !== b.nodeType) {
      return a.nodeType === 'folder' ? -1 : 1;
    }

    let cmp = 0;
    switch (policy.mode) {
      case 'name':
        cmp = compareNamesNatural(a.name, b.name);
        break;
      case 'updated':
        cmp = (a.updatedAtMs ?? 0) - (b.updatedAtMs ?? 0);
        break;
      case 'created':
        cmp = (a.createdAtMs ?? 0) - (b.createdAtMs ?? 0);
        break;
      case 'kind': {
        const rankA = a.nodeType === 'folder' ? 0 : (a.contentKind ? CONTENT_KIND_RANK[a.contentKind] : 99);
        const rankB = b.nodeType === 'folder' ? 0 : (b.contentKind ? CONTENT_KIND_RANK[b.contentKind] : 99);
        cmp = rankA - rankB;
        if (cmp === 0) {
          // 同类型内始终按名称自然升序兜底，不反转同类型内名称顺序
          return compareNamesNatural(a.name, b.name) || compareNamesNatural(a.fileName, b.fileName);
        }
        break;
      }
    }

    if (cmp !== 0) {
      return cmp * dirSign;
    }
    return compareNamesNatural(a.name, b.name) || compareNamesNatural(a.fileName, b.fileName);
  });

  return copy;
}

export function setDefaultTreeSortPolicy(
  config: WorkspaceTreeSortConfig | undefined | null,
  nextPolicy: TreeSortPolicy
): WorkspaceTreeSortConfig {
  const normalized = normalizeTreeSortConfig(config);
  return {
    ...normalized,
    defaultPolicy: normalizeTreeSortPolicy(nextPolicy),
  };
}

export function setFolderTreeSortOverride(
  config: WorkspaceTreeSortConfig | undefined | null,
  folderPath: string,
  nextPolicy: TreeSortPolicy | null
): WorkspaceTreeSortConfig {
  const normalized = normalizeTreeSortConfig(config);
  const cleanFolder = folderPath.replace(/^\/+|\/+$/g, '');
  if (!cleanFolder) {
    return nextPolicy ? setDefaultTreeSortPolicy(normalized, nextPolicy) : normalized;
  }
  const nextOverrides = { ...(normalized.folderOverrides ?? {}) };
  if (nextPolicy === null) {
    delete nextOverrides[cleanFolder];
  } else {
    nextOverrides[cleanFolder] = normalizeTreeSortPolicy(nextPolicy);
  }
  const result: WorkspaceTreeSortConfig = {
    defaultPolicy: normalized.defaultPolicy,
    ...(Object.keys(nextOverrides).length > 0 ? { folderOverrides: nextOverrides } : {}),
    ...(normalized.manualOrder ? { manualOrder: normalized.manualOrder } : {}),
  };
  return result;
}

export interface ReorderSiblingResult {
  readonly nextConfig: WorkspaceTreeSortConfig;
  /** 若原本是自动排序而因拖拽自动切换到了手动排序，返回切换作用域以便展示轻提示 */
  readonly autoSwitchedToManualScope: 'global' | 'folder' | null;
}

/**
 * 同级手动重排：以当前可见节点顺序为基线，将 sourceFileName 移动到 targetFileName 之前或之后。
 * 若该目录当前为自动排序，根目录拖拽自动将全局切换为 manual，子目录拖拽自动为该子目录设置 manual 覆盖。
 */
export function reorderSiblingInSortConfig(
  config: WorkspaceTreeSortConfig | undefined | null,
  folderPath: string,
  currentVisibleFileNames: readonly string[],
  sourceFileName: string,
  targetFileName: string,
  position: 'before' | 'after'
): ReorderSiblingResult {
  const normalized = normalizeTreeSortConfig(config);
  const cleanFolder = folderPath.replace(/^\/+|\/+$/g, '');
  const { policy } = resolveFolderSortPolicy(normalized, cleanFolder);

  // 以当前视觉顺序为基线，去除 source 后插入到 target 对应位置
  const baseOrder = currentVisibleFileNames.filter((name) => name !== sourceFileName);
  const targetIdx = baseOrder.indexOf(targetFileName);
  if (targetIdx === -1) {
    baseOrder.push(sourceFileName);
  } else {
    const insertIdx = position === 'before' ? targetIdx : targetIdx + 1;
    baseOrder.splice(insertIdx, 0, sourceFileName);
  }

  const nextManualOrder: Record<string, string[]> = {
    ...(normalized.manualOrder ?? {}),
    [cleanFolder]: baseOrder,
  };

  let nextDefaultPolicy = normalized.defaultPolicy;
  const nextOverrides = { ...(normalized.folderOverrides ?? {}) };
  let autoSwitchedToManualScope: 'global' | 'folder' | null = null;

  if (policy.mode !== 'manual') {
    const manualPolicy: TreeSortPolicy = {
      mode: 'manual',
      direction: 'asc',
      foldersFirst: false,
    };
    if (!cleanFolder) {
      nextDefaultPolicy = manualPolicy;
      autoSwitchedToManualScope = 'global';
    } else {
      nextOverrides[cleanFolder] = manualPolicy;
      autoSwitchedToManualScope = 'folder';
    }
  }

  return {
    nextConfig: {
      defaultPolicy: nextDefaultPolicy,
      ...(Object.keys(nextOverrides).length > 0 ? { folderOverrides: nextOverrides } : {}),
      manualOrder: nextManualOrder,
    },
    autoSwitchedToManualScope,
  };
}

/**
 * 在指定目录的 manualOrder 末尾追加新条目（仅当该目录已有 manualOrder 或生效策略为 manual 时写入）。
 */
export function appendFileNameToManualOrder(
  config: WorkspaceTreeSortConfig | undefined | null,
  folderPath: string,
  fileName: string,
  currentVisibleFileNames?: readonly string[]
): WorkspaceTreeSortConfig {
  const normalized = normalizeTreeSortConfig(config);
  const cleanFolder = folderPath.replace(/^\/+|\/+$/g, '');
  const { policy } = resolveFolderSortPolicy(normalized, cleanFolder);
  const existing = normalized.manualOrder?.[cleanFolder];

  if (!existing && policy.mode !== 'manual') {
    return normalized;
  }

  const base = existing
    ? existing.filter((name) => name !== fileName)
    : (currentVisibleFileNames ?? []).filter((name) => name !== fileName);
  base.push(fileName);

  return {
    ...normalized,
    manualOrder: {
      ...(normalized.manualOrder ?? {}),
      [cleanFolder]: base,
    },
  };
}

/**
 * 将节点插入到目标目录的 manualOrder 指定位置（跨目录拖拽落到 before/after 指示线时使用）。
 */
export function insertFileNameIntoManualOrder(
  config: WorkspaceTreeSortConfig | undefined | null,
  targetFolderPath: string,
  currentTargetVisibleFileNames: readonly string[],
  fileName: string,
  anchorFileName?: string,
  position: 'before' | 'after' = 'after'
): ReorderSiblingResult {
  const normalized = normalizeTreeSortConfig(config);
  const cleanFolder = targetFolderPath.replace(/^\/+|\/+$/g, '');
  const { policy } = resolveFolderSortPolicy(normalized, cleanFolder);

  // 如果未指定锚点（普通拖入文件夹内部），仅在目标目录为手动排序时追加到末尾，不强行切换自动排序
  if (!anchorFileName) {
    return {
      nextConfig: appendFileNameToManualOrder(
        normalized,
        cleanFolder,
        fileName,
        currentTargetVisibleFileNames
      ),
      autoSwitchedToManualScope: null,
    };
  }

  const baseOrder = currentTargetVisibleFileNames.filter((name) => name !== fileName);
  const anchorIdx = baseOrder.indexOf(anchorFileName);
  if (anchorIdx === -1) {
    baseOrder.push(fileName);
  } else {
    baseOrder.splice(position === 'before' ? anchorIdx : anchorIdx + 1, 0, fileName);
  }

  const nextManualOrder: Record<string, string[]> = {
    ...(normalized.manualOrder ?? {}),
    [cleanFolder]: baseOrder,
  };

  let nextDefaultPolicy = normalized.defaultPolicy;
  const nextOverrides = { ...(normalized.folderOverrides ?? {}) };
  let autoSwitchedToManualScope: 'global' | 'folder' | null = null;

  if (policy.mode !== 'manual') {
    const manualPolicy: TreeSortPolicy = {
      mode: 'manual',
      direction: 'asc',
      foldersFirst: false,
    };
    if (!cleanFolder) {
      nextDefaultPolicy = manualPolicy;
      autoSwitchedToManualScope = 'global';
    } else {
      nextOverrides[cleanFolder] = manualPolicy;
      autoSwitchedToManualScope = 'folder';
    }
  }

  return {
    nextConfig: {
      defaultPolicy: nextDefaultPolicy,
      ...(Object.keys(nextOverrides).length > 0 ? { folderOverrides: nextOverrides } : {}),
      manualOrder: nextManualOrder,
    },
    autoSwitchedToManualScope,
  };
}

function splitParentAndFile(relPath: string): { parent: string; fileName: string } {
  const clean = relPath.replace(/^\/+|\/+$/g, '');
  const idx = clean.lastIndexOf('/');
  if (idx === -1) return { parent: '', fileName: clean };
  return { parent: clean.slice(0, idx), fileName: clean.slice(idx + 1) };
}

function remapFolderKey(key: string, oldPrefix: string, newPrefix: string): string {
  if (!oldPrefix) return key;
  if (key === oldPrefix) return newPrefix;
  if (key.startsWith(`${oldPrefix}/`)) {
    return `${newPrefix}${key.slice(oldPrefix.length)}`;
  }
  return key;
}

/**
 * 节点重命名或移动后，同步迁移 manualOrder 与 folderOverrides。
 * - 同目录重命名：原地替换 fileName，保持手动排序位置不变
 * - 跨目录移动：从旧父目录移除，并在新父目录按需追加/插入
 * - 文件夹（或伴生目录）：同步迁移所有子目录前缀 key
 */
export function migrateSortConfigOnPathChange(
  config: WorkspaceTreeSortConfig | undefined | null,
  oldRelPath: string,
  newRelPath: string,
  options?: {
    readonly isFolder?: boolean;
    readonly oldPairedFolderPath?: string;
    readonly newPairedFolderPath?: string;
  }
): WorkspaceTreeSortConfig {
  const normalized = normalizeTreeSortConfig(config);
  const oldInfo = splitParentAndFile(oldRelPath);
  const newInfo = splitParentAndFile(newRelPath);

  const nextManualOrder: Record<string, string[]> = {};
  const oldPrefix = options?.isFolder
    ? oldRelPath.replace(/^\/+|\/+$/g, '')
    : (options?.oldPairedFolderPath?.replace(/^\/+|\/+$/g, '') ?? '');
  const newPrefix = options?.isFolder
    ? newRelPath.replace(/^\/+|\/+$/g, '')
    : (options?.newPairedFolderPath?.replace(/^\/+|\/+$/g, '') ?? '');

  if (normalized.manualOrder) {
    for (const [rawKey, list] of Object.entries(normalized.manualOrder)) {
      const mappedKey = oldPrefix ? remapFolderKey(rawKey, oldPrefix, newPrefix) : rawKey;
      let nextList = [...list];
      if (rawKey === oldInfo.parent) {
        if (oldInfo.parent === newInfo.parent) {
          // 同目录重命名：原地替换
          nextList = nextList.map((item) => (item === oldInfo.fileName ? newInfo.fileName : item));
        } else {
          // 跨目录移动：从旧父目录移除
          nextList = nextList.filter((item) => item !== oldInfo.fileName);
        }
      }
      if (nextList.length > 0) {
        nextManualOrder[mappedKey] = Array.from(new Set(nextList));
      }
    }
  }

  const nextOverrides: Record<string, TreeSortPolicy> = {};
  if (normalized.folderOverrides) {
    for (const [rawKey, policy] of Object.entries(normalized.folderOverrides)) {
      const mappedKey = oldPrefix ? remapFolderKey(rawKey, oldPrefix, newPrefix) : rawKey;
      if (mappedKey) {
        nextOverrides[mappedKey] = policy;
      }
    }
  }

  let result: WorkspaceTreeSortConfig = {
    defaultPolicy: normalized.defaultPolicy,
    ...(Object.keys(nextOverrides).length > 0 ? { folderOverrides: nextOverrides } : {}),
    ...(Object.keys(nextManualOrder).length > 0 ? { manualOrder: nextManualOrder } : {}),
  };

  // 跨目录移动时，若目标父目录已有 manualOrder 或为 manual 模式，追加到末尾
  if (oldInfo.parent !== newInfo.parent) {
    result = appendFileNameToManualOrder(result, newInfo.parent, newInfo.fileName);
  }

  return result;
}

/**
 * 节点移入回收站或删除时，清理对应的 manualOrder 条目与子树配置。
 */
export function removePathFromSortConfig(
  config: WorkspaceTreeSortConfig | undefined | null,
  relPath: string,
  options?: {
    readonly isFolder?: boolean;
    readonly pairedFolderPath?: string;
  }
): WorkspaceTreeSortConfig {
  const normalized = normalizeTreeSortConfig(config);
  const { parent, fileName } = splitParentAndFile(relPath);
  const removedPrefix = options?.isFolder
    ? relPath.replace(/^\/+|\/+$/g, '')
    : (options?.pairedFolderPath?.replace(/^\/+|\/+$/g, '') ?? '');

  const isUnderRemoved = (key: string) =>
    Boolean(removedPrefix && (key === removedPrefix || key.startsWith(`${removedPrefix}/`)));

  const nextManualOrder: Record<string, string[]> = {};
  if (normalized.manualOrder) {
    for (const [key, list] of Object.entries(normalized.manualOrder)) {
      if (isUnderRemoved(key)) continue;
      const filtered = key === parent ? list.filter((item) => item !== fileName) : [...list];
      if (filtered.length > 0) {
        nextManualOrder[key] = filtered;
      }
    }
  }

  const nextOverrides: Record<string, TreeSortPolicy> = {};
  if (normalized.folderOverrides) {
    for (const [key, policy] of Object.entries(normalized.folderOverrides)) {
      if (isUnderRemoved(key)) continue;
      nextOverrides[key] = policy;
    }
  }

  return {
    defaultPolicy: normalized.defaultPolicy,
    ...(Object.keys(nextOverrides).length > 0 ? { folderOverrides: nextOverrides } : {}),
    ...(Object.keys(nextManualOrder).length > 0 ? { manualOrder: nextManualOrder } : {}),
  };
}

export function formatSortPolicyLabel(policy: TreeSortPolicy): string {
  switch (policy.mode) {
    case 'manual':
      return t('core:sort.label.manual');
    case 'name':
      return policy.direction === 'desc'
        ? t('core:sort.label.nameDesc')
        : t('core:sort.label.nameAsc');
    case 'updated':
      return policy.direction === 'asc'
        ? t('core:sort.label.updatedAsc')
        : t('core:sort.label.updatedDesc');
    case 'created':
      return policy.direction === 'asc'
        ? t('core:sort.label.createdAsc')
        : t('core:sort.label.createdDesc');
    case 'kind':
      return policy.direction === 'desc'
        ? t('core:sort.label.kindDesc')
        : t('core:sort.label.kindAsc');
  }
}

export function formatSortPolicyShortLabel(policy: TreeSortPolicy): string {
  switch (policy.mode) {
    case 'manual':
      return t('core:sort.shortLabel.manual');
    case 'name':
      return policy.direction === 'desc'
        ? t('core:sort.shortLabel.nameDesc')
        : t('core:sort.shortLabel.nameAsc');
    case 'updated':
      return policy.direction === 'asc'
        ? t('core:sort.shortLabel.updatedAsc')
        : t('core:sort.shortLabel.updatedDesc');
    case 'created':
      return policy.direction === 'asc'
        ? t('core:sort.shortLabel.createdAsc')
        : t('core:sort.shortLabel.createdDesc');
    case 'kind':
      return policy.direction === 'desc'
        ? t('core:sort.shortLabel.kindDesc')
        : t('core:sort.shortLabel.kindAsc');
  }
}
