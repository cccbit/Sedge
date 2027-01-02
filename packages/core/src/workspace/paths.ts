import { CONTENT_KIND_META, type ContentKind } from '@sedge/shared-types';
import { t } from '@sedge/i18n';

const WINDOWS_RESERVED_NAME_RE = /^(?:CON|PRN|AUX|NUL|COM[1-9]|LPT[1-9])$/i;

/** 将路径统一规范为使用正斜杠且无前导/尾随斜杠的相对路径 */
export function normalizeRelativePath(input: string): string {
  if (input.includes('\0')) {
    throw new Error(t('core:paths.errors.nullByte', { input }));
  }
  const trimmed = input.trim();
  if (/^[a-zA-Z]:/.test(trimmed)) {
    throw new Error(t('core:paths.errors.absoluteDrive', { input }));
  }
  const cleaned = trimmed
    .replace(/\\/g, '/')
    .replace(/\/+/g, '/')
    .replace(/^\/+/, '')
    .replace(/\/+$/, '');
  const segments: string[] = [];
  for (const part of cleaned.split('/')) {
    if (!part || part === '.') continue;
    if (part === '..') {
      throw new Error(t('core:paths.errors.parentSegment', { input }));
    }
    segments.push(part);
  }
  return segments.join('/');
}

export function inferContentKindFromPath(relativePath: string): ContentKind | null {
  const lower = relativePath.toLowerCase();
  if (lower.endsWith('.doc.json')) return 'document';
  if (lower.endsWith('.board.json')) return 'board';
  if (lower.endsWith('.mindmap.json')) return 'mindmap';
  if (lower.endsWith('.table')) return 'database';
  if (lower.endsWith('.md')) return 'markdown';
  return null;
}

export function stripContentExtension(fileName: string): string {
  const suffixes = ['.doc.json', '.board.json', '.mindmap.json', '.table', '.md'];
  const lower = fileName.toLowerCase();
  for (const suffix of suffixes) {
    if (lower.endsWith(suffix)) {
      return fileName.slice(0, fileName.length - suffix.length);
    }
  }
  return fileName;
}

export function getParentFolder(relativePath: string): string {
  const normalized = normalizeRelativePath(relativePath);
  const idx = normalized.lastIndexOf('/');
  return idx === -1 ? '' : normalized.slice(0, idx);
}

export function joinRelativePath(parent: string, name: string): string {
  const cleanParent = parent ? normalizeRelativePath(parent) : '';
  const cleanName = normalizeRelativePath(name);
  return cleanParent ? `${cleanParent}/${cleanName}` : cleanName;
}

export function buildFileNameForKind(baseName: string, kind: ContentKind): string {
  const ext = CONTENT_KIND_META[kind].extension;
  let sanitized = baseName
    .trim()
    .replace(/[\x00-\x1f<>:"/\\|?*]/g, '_')
    .replace(/^\.+/, '')
    .replace(/[\s.]+$/, '');
  if (!sanitized || sanitized.toLowerCase() === ext) {
    sanitized = t('core:paths.untitledFallback');
  }
  const stemToCheck = sanitized.toLowerCase().endsWith(ext)
    ? sanitized.slice(0, -ext.length)
    : sanitized;
  if (WINDOWS_RESERVED_NAME_RE.test(stemToCheck)) {
    sanitized = `_${sanitized}`;
  }
  if (sanitized.toLowerCase().endsWith(ext)) {
    return sanitized;
  }
  return `${sanitized}${ext}`;
}

/**
 * 计算文档（位于 <vaultRoot>/<documentRelativePath>）指向 .assets/<assetSubPath> 的相对路径。
 * 例如 架构思考.md -> .assets/2026-12/pic.png
 * 例如 2026/归档/架构思考.md -> ../../.assets/2026-12/pic.png
 */
export function computeAssetRelativePath(
  documentRelativePath: string,
  assetSubPath: string
): string {
  const normalizedDoc = normalizeRelativePath(documentRelativePath);
  const normalizedAsset = normalizeRelativePath(assetSubPath).replace(/^\.?assets\//, '');
  const depth = normalizedDoc.split('/').length - 1;
  const upPrefix = '../'.repeat(depth);
  return `${upPrefix}.assets/${normalizedAsset}`;
}

/**
 * 当文档从 oldDocRelativePath 移动到 newDocRelativePath 时，
 * 自动重写文本中指向 Vault .assets/ 目录的相对路径前缀，保证图片附件零断链。
 */
export function rewriteAssetLinksForMovedDocument(
  content: string,
  oldDocRelativePath: string,
  newDocRelativePath: string
): string {
  const oldDepth = normalizeRelativePath(oldDocRelativePath).split('/').length - 1;
  const newDepth = normalizeRelativePath(newDocRelativePath).split('/').length - 1;
  if (oldDepth === newDepth) return content;

  const newPrefix = `${'../'.repeat(newDepth)}.assets/`;
  if (oldDepth === 0) {
    // 根目录文档可能使用 ".assets/" 或 "./.assets/"，避免误改已含 "../.assets/" 的路径
    return content.replace(/(?<![./\w-])(?:\.\/)?\.assets\//g, newPrefix);
  }
  const oldPrefix = `${'../'.repeat(oldDepth)}.assets/`;
  const escapedOld = oldPrefix.replace(/[.*+?^${}()|[\]\\]/g, '\\$&');
  // 仅替换独立边界起始的精确深度前缀，避免误把更深层 ../../.assets/ 篡改为 ../../../.assets/
  const re = new RegExp(`(?<![./\\w-])${escapedOld}`, 'g');
  return content.replace(re, newPrefix);
}

/**
 * 为五种内容类型生成符合版本化开放规范的初始空白文档内容
 */
export function createInitialContentForKind(kind: ContentKind, title: string): string {
  const now = new Date().toISOString();
  switch (kind) {
    case 'markdown':
      return '';
    case 'document':
      return JSON.stringify(
        {
          format: 'sedge-richtext',
          schemaVersion: 1,
          title,
          updatedAt: now,
          doc: {
            type: 'doc',
            content: [{ type: 'paragraph' }],
          },
        },
        null,
        2
      );
    case 'board':
      return JSON.stringify(
        {
          format: 'sedge-board',
          schemaVersion: 1,
          title,
          updatedAt: now,
          viewport: { x: 0, y: 0, zoom: 1, gridMode: 'dots' },
          elements: {
            el_welcome: {
              id: 'el_welcome',
              type: 'sticky',
              x: 120,
              y: 120,
              width: 240,
              height: 140,
              text: `${title}\n\n${t('core:templates.board.welcomeText')}`,
              fill: '#FEF3C7',
              zIndex: 1,
            },
          },
          groups: {},
        },
        null,
        2
      );
    case 'mindmap': {
      let defaultLayout = 'logic-right';
      let defaultLayoutDensity: string | undefined;
      let defaultColorPresetId = 'minimal-blue-gray';
      let defaultCanvasBg: string | undefined;
      let defaultEdgeStyle = 'step';
      let defaultBranchLineColor: string | undefined;
      let defaultBranchLineStyle: Record<string, unknown> | undefined;
      let defaultRainbowLines: boolean | undefined;
      try {
        const storage = (globalThis as { localStorage?: Storage }).localStorage;
        const raw = storage?.getItem('sedge:mindmap:default-style:v1');
        if (raw) {
          const parsed = JSON.parse(raw) as Record<string, unknown>;
          if (
            parsed.layout === 'logic-right' ||
            parsed.layout === 'logic-left' ||
            parsed.layout === 'balanced' ||
            parsed.layout === 'org-down' ||
            parsed.layout === 'tree-right'
          ) {
            defaultLayout = parsed.layout;
          }
          if (
            parsed.layoutDensity === 'compact' ||
            parsed.layoutDensity === 'default' ||
            parsed.layoutDensity === 'relaxed'
          ) {
            defaultLayoutDensity = parsed.layoutDensity;
          }
          if (typeof parsed.colorPresetId === 'string' && parsed.colorPresetId) {
            defaultColorPresetId = parsed.colorPresetId;
          }
          if (typeof parsed.canvasBg === 'string' && parsed.canvasBg.trim()) {
            defaultCanvasBg = parsed.canvasBg.trim();
          }
          if (
            parsed.edgeStyle === 'bezier' ||
            parsed.edgeStyle === 'step' ||
            parsed.edgeStyle === 'sharp-step' ||
            parsed.edgeStyle === 'bevel-step' ||
            parsed.edgeStyle === 'arc' ||
            parsed.edgeStyle === 'straight'
          ) {
            defaultEdgeStyle = parsed.edgeStyle;
          }
          if (typeof parsed.branchLineColor === 'string' && parsed.branchLineColor.trim()) {
            defaultBranchLineColor = parsed.branchLineColor.trim();
          }
          if (parsed.branchLineStyle && typeof parsed.branchLineStyle === 'object') {
            defaultBranchLineStyle = parsed.branchLineStyle as Record<string, unknown>;
          }
          if (typeof parsed.rainbowLines === 'boolean') {
            defaultRainbowLines = parsed.rainbowLines;
          }
        }
      } catch {
        // 忽略受限存储环境异常
      }
      return JSON.stringify(
        {
          format: 'sedge-mindmap',
          schemaVersion: 1,
          title,
          updatedAt: now,
          layout: defaultLayout,
          ...(defaultLayoutDensity ? { layoutDensity: defaultLayoutDensity } : {}),
          colorPresetId: defaultColorPresetId,
          ...(defaultCanvasBg ? { canvasBg: defaultCanvasBg } : {}),
          edgeStyle: defaultEdgeStyle,
          ...(defaultBranchLineColor ? { branchLineColor: defaultBranchLineColor } : {}),
          ...(defaultBranchLineStyle ? { branchLineStyle: defaultBranchLineStyle } : {}),
          ...(defaultRainbowLines !== undefined ? { rainbowLines: defaultRainbowLines } : {}),
          rootId: 'node_root',
          nodes: {
            node_root: {
              id: 'node_root',
              text: title,
              childrenIds: ['node_branch_1', 'node_branch_2'],
              collapsed: false,
            },
            node_branch_1: {
              id: 'node_branch_1',
              text: t('core:templates.mindmap.branch1'),
              childrenIds: [],
              collapsed: false,
            },
            node_branch_2: {
              id: 'node_branch_2',
              text: t('core:templates.mindmap.branch2'),
              childrenIds: [],
              collapsed: false,
            },
          },
          relations: [],
        },
        null,
        2
      );
    }
    case 'database':
      return JSON.stringify(
        {
          format: 'sedge-database-schema',
          schemaVersion: 1,
          title,
          updatedAt: now,
          columns: [
            { id: 'col_title', name: t('core:templates.database.colTitle'), type: 'title', width: 240 },
            {
              id: 'col_status',
              name: t('core:templates.database.colStatus'),
              type: 'select',
              width: 140,
              options: [
                { id: 'opt_todo', label: t('core:templates.database.optTodo'), color: 'slate' },
                { id: 'opt_doing', label: t('core:templates.database.optDoing'), color: 'blue' },
                { id: 'opt_done', label: t('core:templates.database.optDone'), color: 'green' },
              ],
            },
            { id: 'col_date', name: t('core:templates.database.colDate'), type: 'date', width: 150 },
          ],
          views: [
            { id: 'view_table', name: t('core:templates.database.viewTable'), type: 'table', sorts: [], filters: [] },
            { id: 'view_board', name: t('core:templates.database.viewBoard'), type: 'kanban', groupByColumnId: 'col_status', sorts: [], filters: [] },
          ],
        },
        null,
        2
      );
  }
}

const AUTO_UNTITLED_STORAGE_KEY = 'sedge:auto-untitled-paths';
export const AUTO_UNTITLED_CHANGED_EVENT = 'sedge:auto-untitled-changed';
const AUTO_UNTITLED_SUFFIX_RE =
  /^((?:未命名(?:文档|笔记|数据库|画板|白板|导图)|Untitled(?:\s+(?:Document|Note|Database|Board|Whiteboard|Mindmap|Mind\s*Map))?))\s*\(\d+\)$/;
const AUTO_UNTITLED_DUP_SUFFIX_RE =
  /^((?:未命名(?:文档|笔记|数据库|画板|白板|导图)|Untitled(?:\s+(?:Document|Note|Database|Board|Whiteboard|Mindmap|Mind\s*Map))?)\s*\(\d+\))\s*\(\d+\)$/;

function safeNormalizeRelativePath(input: string): string {
  try {
    return normalizeRelativePath(input);
  } catch {
    return input.trim().replace(/\\/g, '/').replace(/^\/+|\/+$/g, '');
  }
}

interface BrowserStorageGlobal {
  localStorage?: {
    getItem(key: string): string | null;
    setItem(key: string, value: string): void;
  };
  dispatchEvent?: (event: unknown) => boolean;
  CustomEvent?: new (type: string) => unknown;
}

function getBrowserGlobal(): BrowserStorageGlobal | null {
  if (typeof globalThis === 'undefined') return null;
  return globalThis as unknown as BrowserStorageGlobal;
}

function readAutoUntitledSet(): Set<string> {
  const g = getBrowserGlobal();
  if (!g?.localStorage) return new Set();
  try {
    const raw = g.localStorage.getItem(AUTO_UNTITLED_STORAGE_KEY);
    if (!raw) return new Set();
    const parsed = JSON.parse(raw);
    if (!Array.isArray(parsed)) return new Set();
    return new Set(
      parsed
        .filter((v): v is string => typeof v === 'string' && v.length > 0)
        .map((v) => safeNormalizeRelativePath(v))
    );
  } catch {
    return new Set();
  }
}

function writeAutoUntitledSet(set: Set<string>): void {
  const g = getBrowserGlobal();
  if (!g?.localStorage) return;
  try {
    g.localStorage.setItem(AUTO_UNTITLED_STORAGE_KEY, JSON.stringify(Array.from(set)));
    if (typeof g.dispatchEvent === 'function' && typeof g.CustomEvent === 'function') {
      g.dispatchEvent(new g.CustomEvent(AUTO_UNTITLED_CHANGED_EVENT));
    }
  } catch {
    // 忽略本地存储空间不足等异常
  }
}

/** 判断某路径是否为系统自动生成且尚未被用户手动命名的未命名文档 */
export function isAutoUntitledPath(relativePath: string): boolean {
  if (!relativePath) return false;
  return readAutoUntitledSet().has(safeNormalizeRelativePath(relativePath));
}

export function markAutoUntitledPath(relativePath: string): void {
  const normalized = safeNormalizeRelativePath(relativePath);
  if (!normalized) return;
  const set = readAutoUntitledSet();
  if (!set.has(normalized)) {
    set.add(normalized);
    writeAutoUntitledSet(set);
  }
}

export function unmarkAutoUntitledPath(relativePath: string, includeChildren = false): void {
  const normalized = safeNormalizeRelativePath(relativePath);
  if (!normalized) return;
  const set = readAutoUntitledSet();
  let changed = set.delete(normalized);
  if (includeChildren) {
    const prefix = `${normalized}/`;
    for (const p of Array.from(set)) {
      if (p.startsWith(prefix)) {
        set.delete(p);
        changed = true;
      }
    }
  }
  if (changed) {
    writeAutoUntitledSet(set);
  }
}

export function moveAutoUntitledPath(oldPath: string, newPath: string): void {
  const oldNorm = safeNormalizeRelativePath(oldPath);
  const newNorm = safeNormalizeRelativePath(newPath);
  if (!oldNorm || !newNorm || oldNorm === newNorm) return;
  const set = readAutoUntitledSet();
  const prefix = `${oldNorm}/`;
  let changed = false;
  const next = new Set<string>();
  for (const p of set) {
    if (p === oldNorm) {
      next.add(newNorm);
      changed = true;
    } else if (p.startsWith(prefix)) {
      next.add(`${newNorm}${p.slice(oldNorm.length)}`);
      changed = true;
    } else {
      next.add(p);
    }
  }
  if (changed) {
    writeAutoUntitledSet(next);
  }
}

/** 隐藏系统自动生成未命名文档的末尾 (x) 序号，以及手动命名为「未命名X (x)」冲突生成的去重后缀 (y) */
export function formatAutoUntitledDisplayName(name: string, relativePath: string): string {
  if (isAutoUntitledPath(relativePath)) {
    return name.replace(AUTO_UNTITLED_SUFFIX_RE, '$1');
  }
  return name.replace(AUTO_UNTITLED_DUP_SUFFIX_RE, '$1');
}
