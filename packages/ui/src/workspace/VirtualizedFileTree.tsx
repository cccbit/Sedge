import React, { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import { useVirtualizer } from '@tanstack/react-virtual';
import {
  ArrowUpDown,
  Check,
  CheckSquare,
  ChevronRight,
  Columns2,
  FileCode2,
  FileJson,
  FilePlus,
  FileSpreadsheet,
  FileText,
  FolderInput,
  FolderOpen,
  FolderPlus,
  Import,
  MoreHorizontal,
  Pencil,
  Plus,
  Square,
  Trash2,
  X,
} from 'lucide-react';
import {
  AUTO_UNTITLED_CHANGED_EVENT,
  formatAutoUntitledDisplayName,
  isAutoUntitledPath,
  mergePairedDocumentEntries,
  resolveFolderSortPolicy,
  sortPairedWorkspaceEntries,
} from '@sedge/core';
import { useTranslation } from '@sedge/i18n';
import type {
  ContentKind,
  TreeSortMode,
  TreeSortDirection,
  TreeSortPolicy,
  WorkspaceNode,
  WorkspaceTreeSortConfig,
} from '@sedge/shared-types';
import { cn } from '../primitives/cn';
import {
  DropdownMenu,
  DropdownMenuContent,
  DropdownMenuItem,
  DropdownMenuSeparator,
  DropdownMenuSub,
  DropdownMenuSubContent,
  DropdownMenuSubTrigger,
  DropdownMenuTrigger,
} from '../primitives/Overlay';
import { ContentKindIcon, FolderNodeIcon } from './ContentKindIcon';

interface FlattenedRow {
  readonly node: WorkspaceNode;
  readonly depth: number;
  readonly expanded: boolean;
  /** 从根层级到直接父目录的祖先路径列表（长度等于 depth），用于精准渲染层级引导线 */
  readonly ancestorPaths: readonly string[];
  /** 每个层级（0..depth）是否还有后续兄弟节点，用于精准决定垂直引导线是否向下延伸 */
  readonly ancestorHasNext: readonly boolean[];
  /** 若该文档存在同名子目录，记录配对目录路径，使其同时支持展开子文档与点击打开自身 */
  readonly pairedFolderPath?: string;
  /** 该节点下是否有可见子节点（展开时用于判断是否支持拖入子级首位） */
  readonly hasChildren: boolean;
}

interface PointerDragItem {
  readonly node: WorkspaceNode;
  readonly pairedFolderPath?: string;
}

type ActiveTreeMenuState =
  | {
      readonly kind: 'root-context';
      readonly x: number;
      readonly y: number;
      readonly width: number;
      readonly height: number;
    }
  | {
      readonly kind: 'row-context';
      readonly node: WorkspaceNode;
      readonly pairedFolderPath?: string;
      readonly x: number;
      readonly y: number;
      readonly width: number;
      readonly height: number;
    }
  | {
      readonly kind: 'folder-more';
      readonly node: WorkspaceNode;
      readonly x: number;
      readonly y: number;
      readonly width: number;
      readonly height: number;
    }
  | {
      readonly kind: 'folder-create';
      readonly node: WorkspaceNode;
      readonly x: number;
      readonly y: number;
      readonly width: number;
      readonly height: number;
    }
  | {
      readonly kind: 'icon-picker';
      readonly node: WorkspaceNode;
      readonly x: number;
      readonly y: number;
      readonly width: number;
      readonly height: number;
    };

type DropTargetState =
  | { readonly kind: 'root' }
  | {
      readonly kind: 'inside';
      readonly targetRowPath: string;
      readonly targetFolderPath: string;
      readonly targetName: string;
      readonly isPairedDoc: boolean;
    }
  | {
      readonly kind: 'line';
      readonly targetRowPath: string;
      readonly targetFolderPath: string;
      readonly position: 'before' | 'after';
      readonly depth: number;
      readonly overrideTargetFolderPath?: string;
    };

export type FileTreeSortMode = 'default' | 'name-asc' | 'name-desc' | 'updated-desc' | 'created-desc';

type SortPresetKey =
  | 'manual'
  | 'nameAsc'
  | 'nameDesc'
  | 'updatedDesc'
  | 'updatedAsc'
  | 'createdDesc'
  | 'createdAsc'
  | 'kind';

const FOLDER_SORT_PRESETS: ReadonlyArray<{
  readonly mode: TreeSortMode;
  readonly direction: TreeSortDirection;
  readonly key: SortPresetKey;
}> = [
  { mode: 'manual', direction: 'asc', key: 'manual' },
  { mode: 'name', direction: 'asc', key: 'nameAsc' },
  { mode: 'name', direction: 'desc', key: 'nameDesc' },
  { mode: 'updated', direction: 'desc', key: 'updatedDesc' },
  { mode: 'updated', direction: 'asc', key: 'updatedAsc' },
  { mode: 'created', direction: 'desc', key: 'createdDesc' },
  { mode: 'created', direction: 'asc', key: 'createdAsc' },
  { mode: 'kind', direction: 'asc', key: 'kind' },
];

function getSortPresetKey(policy: TreeSortPolicy): SortPresetKey {
  switch (policy.mode) {
    case 'manual':
      return 'manual';
    case 'name':
      return policy.direction === 'desc' ? 'nameDesc' : 'nameAsc';
    case 'updated':
      return policy.direction === 'asc' ? 'updatedAsc' : 'updatedDesc';
    case 'created':
      return policy.direction === 'asc' ? 'createdAsc' : 'createdDesc';
    case 'kind':
      return 'kind';
    default:
      return 'nameAsc';
  }
}

function getRevealMenuKey(): 'revealInFinder' | 'revealInExplorer' | 'revealInFileManager' {
  if (typeof navigator !== 'undefined') {
    const ua = `${navigator.platform ?? ''} ${navigator.userAgent ?? ''}`.toLowerCase();
    if (ua.includes('mac')) return 'revealInFinder';
    if (ua.includes('win')) return 'revealInExplorer';
  }
  return 'revealInFileManager';
}

export interface VirtualizedFileTreeProps {
  readonly nodes: WorkspaceNode[];
  readonly activePath: string | null;
  readonly expandedFolders: Set<string>;
  readonly documentIcons?: Record<string, string>;
  readonly sortConfig?: WorkspaceTreeSortConfig;
  /** 是否显示 VS Code 风格的层级连接引导线 */
  readonly showIndentGuides?: boolean;
  readonly batchMode?: boolean;
  readonly selectedPaths?: Set<string>;
  readonly onToggleSelectPath?: (relativePath: string) => void;
  readonly onBatchMovePaths?: (paths: string[], targetFolderPath: string) => void;
  readonly onBatchTrashPaths?: (paths: string[]) => void;
  readonly onSelectAllPaths?: () => void;
  readonly onClearSelectedPaths?: () => void;
  readonly onExitBatchMode?: () => void;
  readonly onToggleFolder: (folderPath: string) => void;
  readonly onSelectFolder?: (folderPath: string, options?: { preview?: boolean }) => void;
  readonly onOpenDocument: (node: WorkspaceNode, options?: { preview?: boolean }) => void;
  readonly onOpenSplitDocument: (node: WorkspaceNode) => void;
  readonly onCreateDocument: (parentFolder: string, kind: ContentKind) => void;
  readonly onCreateSubDocument?: (parentDoc: WorkspaceNode, kind: ContentKind) => void;
  readonly onCreateFolder: (parentFolder: string) => void;
  readonly onImportIntoFolder?: (
    parentFolder: string,
    mode: 'markdown' | 'folder' | 'xml' | 'json' | 'csv'
  ) => void;
  readonly onRenameNode: (node: WorkspaceNode, nextDisplayName: string) => void;
  readonly onMoveNode: (sourcePath: string, targetFolderPath: string) => void;
  readonly onReorderNode?: (
    sourcePath: string,
    targetPath: string,
    position: 'before' | 'after',
    overrideTargetFolderPath?: string
  ) => void;
  readonly onChangeFolderSortOverride?: (
    folderPath: string,
    policy: TreeSortPolicy | null
  ) => void;
  readonly onTrashNode: (node: WorkspaceNode) => void;
  readonly onRevealInExplorer?: (relativePath: string) => void;
  readonly onChangeIcon?: (relativePath: string, icon: string) => void;
  /** 外部请求进入内联重命名状态的节点路径（如新建文件夹后直接编辑名称） */
  readonly autoRenamePath?: string | null;
  readonly onAutoRenameHandled?: () => void;
  readonly renderIconPicker?: (opts: {
    selectedIcon: string;
    onSelect: (icon: string) => void;
    onRemove: () => void;
  }) => React.ReactNode;
}

const ALL_KINDS: ContentKind[] = ['document', 'markdown', 'database', 'board', 'mindmap'];
const LONG_PRESS_MS = 180;
const DRAG_MOVE_THRESHOLD_PX = 6;

function getParentFolderPath(relativePath: string): string {
  const idx = relativePath.lastIndexOf('/');
  return idx >= 0 ? relativePath.slice(0, idx) : '';
}

function isValidDropTarget(
  sourcePath: string,
  targetFolderPath: string,
  sourcePairedFolderPath?: string
): boolean {
  if (!sourcePath) return false;
  if (sourcePath === targetFolderPath) return false;
  if (targetFolderPath && targetFolderPath.startsWith(`${sourcePath}/`)) return false;
  if (sourcePairedFolderPath) {
    if (targetFolderPath === sourcePairedFolderPath) return false;
    if (targetFolderPath && targetFolderPath.startsWith(`${sourcePairedFolderPath}/`)) return false;
  }
  if (getParentFolderPath(sourcePath) === targetFolderPath) return false;
  return true;
}

function isDescendantOrSelfFolder(
  sourcePath: string,
  targetFolderPath: string,
  sourcePairedFolderPath?: string
): boolean {
  if (!targetFolderPath) return false;
  if (targetFolderPath === sourcePath || targetFolderPath.startsWith(`${sourcePath}/`)) {
    return true;
  }
  if (
    sourcePairedFolderPath &&
    (targetFolderPath === sourcePairedFolderPath ||
      targetFolderPath.startsWith(`${sourcePairedFolderPath}/`))
  ) {
    return true;
  }
  return false;
}

interface FileTreeRowProps {
  readonly row: FlattenedRow;
  readonly virtualSize: number;
  readonly virtualStart: number;
  readonly rowHeight: number;
  readonly isActive: boolean;
  readonly isFocused: boolean;
  readonly isRenaming: boolean;
  readonly renameDraft: string;
  readonly openMenuKind: ActiveTreeMenuState['kind'] | null;
  readonly isDraggingSelf: boolean;
  readonly isInsideDropTarget: boolean;
  readonly lineDropTarget: Extract<DropTargetState, { kind: 'line' }> | null;
  readonly showIndentGuides: boolean;
  readonly activeGuideScope: string | null;
  readonly hoveredGuideScope: string | null;
  readonly batchMode: boolean;
  readonly isSelected: boolean;
  readonly customIcon: string | undefined;
  readonly hasIconPicker: boolean;
  readonly displayName: string;
  readonly onHoverPath: (relativePath: string) => void;
  readonly onRowPointerDown: (
    e: React.PointerEvent<HTMLDivElement>,
    node: WorkspaceNode,
    pairedFolderPath?: string
  ) => void;
  readonly onRowClick: (e: React.MouseEvent<HTMLDivElement>, node: WorkspaceNode) => void;
  readonly onRowDoubleClick: (node: WorkspaceNode) => void;
  readonly onRowAuxClick: (e: React.MouseEvent<HTMLDivElement>, node: WorkspaceNode) => void;
  readonly onRowContextMenu: (
    e: React.MouseEvent<HTMLDivElement>,
    node: WorkspaceNode,
    pairedFolderPath?: string
  ) => void;
  readonly onToggleExpand: (folderPath: string) => void;
  readonly onOpenIconMenu: (e: React.MouseEvent<HTMLButtonElement>, node: WorkspaceNode) => void;
  readonly onOpenFolderMoreMenu: (
    e: React.MouseEvent<HTMLButtonElement>,
    node: WorkspaceNode
  ) => void;
  readonly onOpenFolderCreateMenu: (
    e: React.MouseEvent<HTMLButtonElement>,
    node: WorkspaceNode
  ) => void;
  readonly onRenameDraftChange: (value: string) => void;
  readonly onCommitRename: (node: WorkspaceNode) => void;
  readonly onCancelRename: () => void;
}

const FileTreeRow = React.memo(function FileTreeRow({
  row,
  virtualSize,
  virtualStart,
  rowHeight,
  isActive,
  isFocused,
  isRenaming,
  renameDraft,
  openMenuKind,
  isDraggingSelf,
  isInsideDropTarget,
  lineDropTarget,
  showIndentGuides,
  activeGuideScope,
  hoveredGuideScope,
  batchMode,
  isSelected,
  customIcon,
  hasIconPicker,
  displayName,
  onHoverPath,
  onRowPointerDown,
  onRowClick,
  onRowDoubleClick,
  onRowAuxClick,
  onRowContextMenu,
  onToggleExpand,
  onOpenIconMenu,
  onOpenFolderMoreMenu,
  onOpenFolderCreateMenu,
  onRenameDraftChange,
  onCommitRename,
  onCancelRename,
}: FileTreeRowProps) {
  const { t } = useTranslation('ui');
  const { node, depth, expanded, ancestorPaths, ancestorHasNext, pairedFolderPath, hasChildren } =
    row;
  const isFolder = node.nodeType === 'folder';
  const hasExpandToggle = isFolder || Boolean(pairedFolderPath);
  const expandTargetPath = isFolder ? node.relativePath : pairedFolderPath;
  const isMenuOpen = openMenuKind !== null;

  return (
    <div
      onMouseEnter={showIndentGuides ? () => onHoverPath(node.relativePath) : undefined}
      style={{
        position: 'absolute',
        top: 0,
        left: 0,
        width: '100%',
        height: `${virtualSize}px`,
        transform: `translateY(${virtualStart}px)`,
      }}
    >
      {showIndentGuides && ancestorPaths.length > 0 && (
        <div aria-hidden="true" className="pointer-events-none absolute inset-0 z-10">
          {ancestorPaths.map((ancestorPath, level) => {
            const isDirectParent = level === depth - 1;
            const continuesBelow = Boolean(ancestorHasNext[level + 1]);
            const isHighlighted =
              ancestorPath === activeGuideScope || ancestorPath === hoveredGuideScope;

            if (!isDirectParent) {
              if (!continuesBelow) return null;
              return (
                <span
                  key={level}
                  style={{
                    left: `${16 + level * 14}px`,
                    top: 0,
                    bottom: 0,
                    backgroundColor: isHighlighted
                      ? 'var(--tree-guide-active-color)'
                      : 'var(--tree-guide-color)',
                  }}
                  className="absolute w-px transition-colors duration-150"
                />
              );
            }

            const midY = Math.round(Math.max(28, virtualSize - 2) / 2);
            const radius = Math.min(7, midY - 2);
            const branchPath = continuesBelow
              ? `M 0.5 0 L 0.5 ${virtualSize}`
              : `M 0.5 0 L 0.5 ${midY - radius} Q 0.5 ${midY} ${0.5 + radius} ${midY} L 7.5 ${midY}`;

            return (
              <svg
                key={level}
                width="8"
                height={virtualSize}
                viewBox={`0 0 8 ${virtualSize}`}
                fill="none"
                style={{ left: `${16 + level * 14}px`, top: 0 }}
                className="absolute"
              >
                <path
                  d={branchPath}
                  stroke={
                    isHighlighted ? 'var(--tree-guide-active-color)' : 'var(--tree-guide-color)'
                  }
                  strokeWidth="1"
                  strokeLinecap="round"
                  className="transition-[stroke] duration-150"
                />
              </svg>
            );
          })}
        </div>
      )}

      <div
        role="treeitem"
        aria-level={depth + 1}
        aria-selected={isActive}
        aria-expanded={hasExpandToggle ? expanded : undefined}
        data-tree-node-path={node.relativePath}
        data-tree-node-type={node.nodeType}
        data-tree-paired-folder={pairedFolderPath ?? ''}
        data-tree-expanded={expanded ? 'true' : 'false'}
        data-tree-has-children={hasChildren ? 'true' : 'false'}
        data-tree-depth={depth}
        data-tree-node-name={displayName}
        onContextMenu={(e) => onRowContextMenu(e, node, pairedFolderPath)}
        onPointerDown={(e) => {
          if (batchMode) return;
          onRowPointerDown(e, node, pairedFolderPath);
        }}
        onMouseDown={(e) => {
          if (e.button === 1) {
            e.preventDefault();
          }
        }}
        onAuxClick={(e) => {
          if (isRenaming || batchMode) return;
          onRowAuxClick(e, node);
        }}
        onClick={(e) => {
          if (isRenaming) return;
          onRowClick(e, node);
        }}
        onDoubleClick={() => {
          if (isRenaming || batchMode) return;
          onRowDoubleClick(node);
        }}
        style={{
          paddingLeft: `${8 + depth * 14}px`,
          height: `${Math.max(28, rowHeight - 2)}px`,
        }}
        className={cn(
          'group relative flex cursor-pointer items-center gap-1.5 rounded-md pr-2 text-sm transition-colors duration-75 select-none',
          batchMode && isSelected
            ? 'bg-[var(--accent-soft)] font-medium text-[var(--fg-primary)]'
            : isActive
              ? 'bg-[var(--bg-active)] font-medium text-[var(--fg-primary)]'
              : 'text-[var(--fg-secondary)] hover:bg-[var(--bg-hover)] hover:text-[var(--fg-primary)]',
          isMenuOpen &&
            (isActive
              ? 'ring-1 ring-inset ring-[var(--border-strong)]'
              : 'bg-[var(--bg-hover)] text-[var(--fg-primary)] ring-1 ring-inset ring-[var(--border-strong)]'),
          isDraggingSelf && 'opacity-45',
          isInsideDropTarget && 'ring-1 ring-[var(--accent)] bg-[var(--accent-soft)]',
          isFocused && 'ring-1 ring-inset ring-[var(--accent)]'
        )}
      >
        {lineDropTarget && (
          <div
            aria-hidden="true"
            style={{
              left: `${10 + lineDropTarget.depth * 14}px`,
              right: '6px',
            }}
            className={cn(
              'pointer-events-none absolute z-30 h-[2px] rounded-full bg-[var(--accent)]',
              lineDropTarget.position === 'before' ? '-top-[1px]' : '-bottom-[1px]'
            )}
          >
            <span className="absolute -left-1 -top-[2px] h-1.5 w-1.5 rounded-full bg-[var(--accent)]" />
          </div>
        )}
        {batchMode && (
          <span
            className={cn(
              'flex h-3.5 w-3.5 shrink-0 items-center justify-center rounded-[4px] border transition-colors',
              isSelected
                ? 'border-[var(--accent)] bg-[var(--accent)] text-[var(--accent-fg)]'
                : 'border-[var(--border-strong)] bg-transparent'
            )}
          >
            {isSelected && <Check className="h-2.5 w-2.5" />}
          </span>
        )}
        {hasExpandToggle && expandTargetPath ? (
          <button
            type="button"
            onPointerDown={(e) => e.stopPropagation()}
            onClick={(e) => {
              e.stopPropagation();
              onToggleExpand(expandTargetPath);
            }}
            title={expanded ? t('fileTree.collapseChildren') : t('fileTree.expandChildren')}
            className="flex h-4 w-4 shrink-0 items-center justify-center rounded text-[var(--sidebar-icon)] hover:bg-[var(--bg-active)] cursor-pointer"
          >
            <ChevronRight
              className={cn(
                'h-3.5 w-3.5 transition-transform duration-150',
                expanded && 'rotate-90'
              )}
            />
          </button>
        ) : (
          <span className="w-4 shrink-0" />
        )}

        {isFolder ? (
          <FolderNodeIcon expanded={expanded} className="text-[var(--sidebar-icon)]" />
        ) : batchMode || !hasIconPicker ? (
          customIcon ? (
            <span className="inline-flex h-4 w-4 shrink-0 items-center justify-center text-[14px] leading-none">
              {customIcon}
            </span>
          ) : node.contentKind ? (
            <ContentKindIcon kind={node.contentKind} className="text-[var(--sidebar-icon)]" />
          ) : null
        ) : (
          <button
            type="button"
            title={t('fileTree.changeIconTooltip')}
            aria-label={t('fileTree.changeIconAriaLabel')}
            onPointerDown={(e) => e.stopPropagation()}
            onClick={(e) => onOpenIconMenu(e, node)}
            className={cn(
              '-mx-0.5 flex h-5 w-5 shrink-0 cursor-pointer items-center justify-center rounded outline-none transition-colors hover:bg-[var(--bg-active)] focus-visible:ring-1 focus-visible:ring-[var(--accent)]',
              openMenuKind === 'icon-picker' && 'bg-[var(--bg-active)]'
            )}
          >
            {customIcon ? (
              <span className="inline-flex h-4 w-4 items-center justify-center text-[14px] leading-none">
                {customIcon}
              </span>
            ) : node.contentKind ? (
              <ContentKindIcon kind={node.contentKind} className="text-[var(--sidebar-icon)]" />
            ) : null}
          </button>
        )}

        {isRenaming ? (
          <input
            ref={(el) => {
              if (el && document.activeElement !== el) {
                requestAnimationFrame(() => {
                  if (document.body.contains(el) && document.activeElement !== el) {
                    el.focus();
                    el.select();
                  }
                });
              }
            }}
            autoFocus
            onFocus={(e) => e.currentTarget.select()}
            value={renameDraft}
            onChange={(e) => onRenameDraftChange(e.target.value)}
            onBlur={() => onCommitRename(node)}
            onKeyDown={(e) => {
              if (e.nativeEvent.isComposing || e.keyCode === 229) return;
              if (e.key === 'Enter') onCommitRename(node);
              if (e.key === 'Escape') onCancelRename();
            }}
            onPointerDown={(e) => e.stopPropagation()}
            onClick={(e) => e.stopPropagation()}
            className="h-6 min-w-0 flex-1 rounded-md border border-[var(--accent)] bg-[var(--bg-surface)] px-1.5 text-sm text-[var(--fg-primary)] outline-none ring-2 ring-[var(--accent)]/20"
          />
        ) : (
          <span title={displayName} className="min-w-0 flex-1 truncate">
            {displayName}
          </span>
        )}

        {!isRenaming && isFolder && (
          <div
            className={cn(
              'shrink-0 items-center gap-0.5',
              openMenuKind === 'folder-more' || openMenuKind === 'folder-create'
                ? 'flex'
                : 'hidden group-hover:flex'
            )}
          >
            <button
              type="button"
              title={t('fileTree.moreActions')}
              aria-label={t('fileTree.folderMoreAriaLabel')}
              onPointerDown={(e) => e.stopPropagation()}
              onClick={(e) => onOpenFolderMoreMenu(e, node)}
              className={cn(
                'flex h-6 w-6 items-center justify-center rounded-md text-[var(--sidebar-icon)] outline-none transition-colors hover:bg-[var(--bg-hover)] active:bg-[var(--bg-active)] focus-visible:ring-1 focus-visible:ring-[var(--accent)] cursor-pointer',
                openMenuKind === 'folder-more' && 'bg-[var(--bg-hover)]'
              )}
            >
              <MoreHorizontal className="h-4 w-4" strokeWidth={1.75} />
            </button>

            <button
              type="button"
              title={t('fileTree.createInFolderTooltip')}
              onPointerDown={(e) => e.stopPropagation()}
              onClick={(e) => onOpenFolderCreateMenu(e, node)}
              className={cn(
                'flex h-6 w-6 items-center justify-center rounded-md text-[var(--sidebar-icon)] outline-none transition-colors hover:bg-[var(--bg-hover)] active:bg-[var(--bg-active)] focus-visible:ring-1 focus-visible:ring-[var(--accent)] cursor-pointer',
                openMenuKind === 'folder-create' && 'bg-[var(--bg-hover)]'
              )}
            >
              <Plus className="h-4 w-4" strokeWidth={1.75} />
            </button>
          </div>
        )}
      </div>
    </div>
  );
});

export function VirtualizedFileTree({
  nodes,
  activePath,
  expandedFolders,
  documentIcons,
  sortConfig,
  showIndentGuides = false,
  batchMode = false,
  selectedPaths,
  onToggleSelectPath,
  onBatchMovePaths,
  onBatchTrashPaths,
  onSelectAllPaths,
  onClearSelectedPaths,
  onExitBatchMode,
  onToggleFolder,
  onSelectFolder,
  onOpenDocument,
  onOpenSplitDocument,
  onCreateDocument,
  onCreateSubDocument,
  onCreateFolder,
  onImportIntoFolder,
  onRenameNode,
  onMoveNode,
  onReorderNode,
  onChangeFolderSortOverride,
  onTrashNode,
  onRevealInExplorer,
  onChangeIcon,
  autoRenamePath = null,
  onAutoRenameHandled,
  renderIconPicker,
}: VirtualizedFileTreeProps) {
  const { t } = useTranslation('ui');
  const scrollRef = useRef<HTMLDivElement | null>(null);
  const pendingRenameRef = useRef<WorkspaceNode | null>(null);
  const suppressNextClickRef = useRef(false);
  const dragPreviewRef = useRef<HTMLDivElement | null>(null);
  const dragPointerPosRef = useRef({ x: 0, y: 0 });
  const [renamingPath, setRenamingPath] = useState<string | null>(null);
  const [renameDraft, setRenameDraft] = useState('');
  const [activeMenu, setActiveMenu] = useState<ActiveTreeMenuState | null>(null);
  const [hoveredPath, setHoveredPath] = useState<string | null>(null);
  const [dropTarget, setDropTarget] = useState<DropTargetState | null>(null);
  const [draggingItem, setDraggingItem] = useState<PointerDragItem | null>(null);

  const effectiveSortConfig = useMemo<WorkspaceTreeSortConfig>(() => {
    if (sortConfig) return sortConfig;
    return {
      defaultPolicy: { mode: 'name', direction: 'asc', foldersFirst: true },
    };
  }, [sortConfig]);

  const applyNodeIcon = useCallback(
    (relativePath: string, nextIcon: string) => {
      const trimmed = nextIcon.trim();
      if (onChangeIcon) {
        onChangeIcon(relativePath, trimmed);
      } else if (typeof window !== 'undefined') {
        window.dispatchEvent(
          new CustomEvent('sedge:doc-icon-changed', {
            detail: { relativePath, icon: trimmed, source: 'sidebar' },
          })
        );
      }
      setActiveMenu(null);
    },
    [onChangeIcon]
  );

  const pressSessionRef = useRef<{
    node: WorkspaceNode;
    pairedFolderPath?: string;
    startX: number;
    startY: number;
    pointerId: number;
    activated: boolean;
    longPressTimer: number | null;
    hoverExpandTimer: number | null;
    hoverExpandPath: string | null;
    currentTarget: DropTargetState | null;
  } | null>(null);

  const callbacksRef = useRef({
    expandedFolders,
    batchMode,
    onToggleFolder,
    onSelectFolder,
    onOpenDocument,
    onToggleSelectPath,
    onMoveNode,
    onReorderNode,
    onRenameNode,
  });
  callbacksRef.current = {
    expandedFolders,
    batchMode,
    onToggleFolder,
    onSelectFolder,
    onOpenDocument,
    onToggleSelectPath,
    onMoveNode,
    onReorderNode,
    onRenameNode,
  };

  const flatRows = useMemo<FlattenedRow[]>(() => {
    const out: FlattenedRow[] = [];
    const walk = (
      list: WorkspaceNode[],
      folderPath: string,
      depth: number,
      ancestorPaths: readonly string[],
      ancestorHasNext: readonly boolean[]
    ) => {
      // 同级内若存在「文档 X」与同名「文件夹 X」，将二者合并渲染为可展开的母文档节点，
      // 既无需移动原文档（零断链风险），又避免目录树出现两个重复同名节点。
      const pairedEntries = mergePairedDocumentEntries(list);
      const sortedEntries = sortPairedWorkspaceEntries(
        pairedEntries,
        folderPath,
        effectiveSortConfig
      );
      sortedEntries.forEach(({ node, pairedFolder }, idx) => {
        const hasNext = idx < sortedEntries.length - 1;
        const nextAncestorHasNext = [...ancestorHasNext, hasNext];
        const expandKey =
          node.nodeType === 'folder' ? node.relativePath : pairedFolder?.relativePath;
        const childrenToWalk =
          node.nodeType === 'folder' ? node.children : pairedFolder?.children;
        const hasChildren = Boolean(childrenToWalk && childrenToWalk.length > 0);
        const isExpanded = Boolean(expandKey && expandedFolders.has(expandKey));
        out.push({
          node,
          depth,
          expanded: isExpanded,
          ancestorPaths,
          ancestorHasNext: nextAncestorHasNext,
          pairedFolderPath: pairedFolder?.relativePath,
          hasChildren,
        });
        if (isExpanded && expandKey && childrenToWalk && childrenToWalk.length > 0) {
          walk(
            childrenToWalk,
            expandKey,
            depth + 1,
            [...ancestorPaths, expandKey],
            nextAncestorHasNext
          );
        }
      });
    };
    walk(nodes, '', 0, [], []);
    return out;
  }, [nodes, expandedFolders, effectiveSortConfig]);

  const rowByPathMap = useMemo(() => {
    const map = new Map<string, { row: FlattenedRow; index: number }>();
    for (let i = 0; i < flatRows.length; i += 1) {
      map.set(flatRows[i]!.node.relativePath, { row: flatRows[i]!, index: i });
    }
    return map;
  }, [flatRows]);

  const resolveGuideScope = useCallback(
    (targetPath: string | null): string | null => {
      if (!showIndentGuides || !targetPath) return null;
      const targetRow = rowByPathMap.get(targetPath)?.row;
      if (!targetRow) return null;
      if (targetRow.expanded) {
        if (targetRow.node.nodeType === 'folder') return targetRow.node.relativePath;
        if (targetRow.pairedFolderPath) return targetRow.pairedFolderPath;
      }
      return targetRow.ancestorPaths.length > 0
        ? (targetRow.ancestorPaths[targetRow.ancestorPaths.length - 1] ?? null)
        : null;
    },
    [showIndentGuides, rowByPathMap]
  );

  const activeGuideScope = useMemo(
    () => resolveGuideScope(activePath),
    [resolveGuideScope, activePath]
  );
  const hoveredGuideScope = useMemo(
    () => resolveGuideScope(hoveredPath),
    [resolveGuideScope, hoveredPath]
  );

  const [rowHeight, setRowHeight] = useState<number>(() => {
    if (typeof window === 'undefined') return 32;
    const raw = parseFloat(
      getComputedStyle(document.documentElement).getPropertyValue('--font-size-ui')
    );
    const base = Number.isFinite(raw) ? raw : 16;
    return Math.max(30, Math.round(base * 2));
  });

  useEffect(() => {
    if (typeof window === 'undefined') return;
    const syncRowHeight = () => {
      const raw = parseFloat(
        getComputedStyle(document.documentElement).getPropertyValue('--font-size-ui')
      );
      const base = Number.isFinite(raw) ? raw : 16;
      setRowHeight(Math.max(30, Math.round(base * 2)));
    };
    const observer = new MutationObserver(syncRowHeight);
    observer.observe(document.documentElement, {
      attributes: true,
      attributeFilter: ['style'],
    });
    return () => observer.disconnect();
  }, []);

  const rowVirtualizer = useVirtualizer({
    count: flatRows.length,
    getScrollElement: () => scrollRef.current,
    estimateSize: () => rowHeight,
    overscan: 12,
  });

  useEffect(() => {
    rowVirtualizer.measure();
  }, [rowHeight, rowVirtualizer]);

  useEffect(() => {
    if (!autoRenamePath) return;
    const found = rowByPathMap.get(autoRenamePath);
    if (!found) return;
    rowVirtualizer.scrollToIndex(found.index, { align: 'auto' });
    setRenamingPath(found.row.node.relativePath);
    setRenameDraft(
      formatAutoUntitledDisplayName(found.row.node.name, found.row.node.relativePath)
    );
    onAutoRenameHandled?.();
  }, [autoRenamePath, rowByPathMap, onAutoRenameHandled, rowVirtualizer]);

  const [, setAutoUntitledTick] = useState(0);
  useEffect(() => {
    const onAutoUntitledChange = () => setAutoUntitledTick((v) => v + 1);
    window.addEventListener(AUTO_UNTITLED_CHANGED_EVENT, onAutoUntitledChange);
    return () => window.removeEventListener(AUTO_UNTITLED_CHANGED_EVENT, onAutoUntitledChange);
  }, []);

  const renameDraftRef = useRef(renameDraft);
  renameDraftRef.current = renameDraft;

  const commitRename = useCallback((node: WorkspaceNode) => {
    const trimmed = renameDraftRef.current.trim();
    setRenamingPath(null);
    if (trimmed && (trimmed !== node.name || isAutoUntitledPath(node.relativePath))) {
      callbacksRef.current.onRenameNode(node, trimmed);
    }
  }, []);

  const cancelRename = useCallback(() => {
    setRenamingPath(null);
  }, []);

  // 长按 / 按住拖动文档与文件夹快速移动（基于 Pointer 事件，完整兼容 Tauri WebView2 与桌面/浏览器）
  useEffect(() => {
    const clearSessionTimers = () => {
      const s = pressSessionRef.current;
      if (!s) return;
      if (s.longPressTimer !== null) {
        window.clearTimeout(s.longPressTimer);
        s.longPressTimer = null;
      }
      if (s.hoverExpandTimer !== null) {
        window.clearTimeout(s.hoverExpandTimer);
        s.hoverExpandTimer = null;
      }
    };

    const resolveDropTargetAtPoint = (
      clientX: number,
      clientY: number,
      sourcePath: string,
      sourcePairedFolderPath?: string
    ): DropTargetState | null => {
      const container = scrollRef.current;
      if (!container) return null;
      const rect = container.getBoundingClientRect();
      if (
        clientX < rect.left ||
        clientX > rect.right ||
        clientY < rect.top ||
        clientY > rect.bottom
      ) {
        return null;
      }

      // 边缘自动滚动
      if (clientY < rect.top + 28) {
        container.scrollTop -= 10;
      } else if (clientY > rect.bottom - 28) {
        container.scrollTop += 10;
      }

      const elements = document.elementsFromPoint(clientX, clientY);
      for (const el of elements) {
        const rowEl = (el as HTMLElement).closest?.('[data-tree-node-path]') as HTMLElement | null;
        if (!rowEl) continue;
        const rowPath = rowEl.dataset.treeNodePath ?? '';
        const rowType = rowEl.dataset.treeNodeType ?? 'document';
        const rowPairedFolder = rowEl.dataset.treePairedFolder ?? '';
        const rowExpanded = rowEl.dataset.treeExpanded === 'true';
        const rowHasChildren = rowEl.dataset.treeHasChildren === 'true';
        const rowDepth = Number.parseInt(rowEl.dataset.treeDepth ?? '0', 10) || 0;
        const rowName = rowEl.dataset.treeNodeName ?? rowPath.split('/').pop() ?? rowPath;
        if (!rowPath) continue;

        // 拖在自身上时取消落点
        if (rowPath === sourcePath) {
          return null;
        }

        const rowRect = rowEl.getBoundingClientRect();
        const ratio =
          rowRect.height > 0
            ? Math.max(0, Math.min(1, (clientY - rowRect.top) / rowRect.height))
            : 0.5;
        const rowParent = getParentFolderPath(rowPath);

        // 决策 2-B：文件夹与已有子文档的母文档支持三区落点（上 25% / 中 50% / 下 25%）；
        // 普通文档仅分上下 50% 排序线（防误触）
        const isContainer = rowType === 'folder' || Boolean(rowPairedFolder);
        const containerFolderPath = rowType === 'folder' ? rowPath : rowPairedFolder;

        if (isContainer) {
          if (ratio < 0.25) {
            if (isDescendantOrSelfFolder(sourcePath, rowParent, sourcePairedFolderPath)) {
              return null;
            }
            return {
              kind: 'line',
              targetRowPath: rowPath,
              targetFolderPath: rowParent,
              position: 'before',
              depth: rowDepth,
            };
          }
          if (ratio > 0.75) {
            if (rowExpanded && rowHasChildren) {
              if (
                isDescendantOrSelfFolder(sourcePath, containerFolderPath, sourcePairedFolderPath)
              ) {
                return null;
              }
              return {
                kind: 'line',
                targetRowPath: rowPath,
                targetFolderPath: containerFolderPath,
                position: 'after',
                depth: rowDepth + 1,
                overrideTargetFolderPath: containerFolderPath,
              };
            }
            if (isDescendantOrSelfFolder(sourcePath, rowParent, sourcePairedFolderPath)) {
              return null;
            }
            return {
              kind: 'line',
              targetRowPath: rowPath,
              targetFolderPath: rowParent,
              position: 'after',
              depth: rowDepth,
            };
          }
          // 中间 50%：移入文件夹或成为母文档子文档
          if (!isValidDropTarget(sourcePath, containerFolderPath, sourcePairedFolderPath)) {
            return null;
          }
          return {
            kind: 'inside',
            targetRowPath: rowPath,
            targetFolderPath: containerFolderPath,
            targetName: rowName,
            isPairedDoc: rowType !== 'folder' && Boolean(rowPairedFolder),
          };
        }

        // 普通文档：上下 50% 排序指示线
        if (isDescendantOrSelfFolder(sourcePath, rowParent, sourcePairedFolderPath)) {
          return null;
        }
        return {
          kind: 'line',
          targetRowPath: rowPath,
          targetFolderPath: rowParent,
          position: ratio < 0.5 ? 'before' : 'after',
          depth: rowDepth,
        };
      }

      if (isValidDropTarget(sourcePath, '', sourcePairedFolderPath)) {
        return { kind: 'root' };
      }
      return null;
    };

    const finishSession = (
      shouldDrop: boolean,
      dropClientX?: number,
      dropClientY?: number
    ) => {
      const s = pressSessionRef.current;
      if (!s) return;
      clearSessionTimers();
      const wasActivated = s.activated;
      const sourcePath = s.node.relativePath;
      const sourcePaired = s.pairedFolderPath;
      const target = s.currentTarget;
      pressSessionRef.current = null;

      if (wasActivated) {
        document.body.style.userSelect = '';
        document.body.style.cursor = '';
        suppressNextClickRef.current = true;
        window.setTimeout(() => {
          suppressNextClickRef.current = false;
        }, 120);
      }

      setDraggingItem(null);
      setDropTarget(null);

      if (!shouldDrop || !wasActivated) return;

      // 当拖拽的是文件且未命中目录树内目标，检查是否释放在白板画布区域内
      if (
        !target &&
        s.node.nodeType !== 'folder' &&
        typeof dropClientX === 'number' &&
        typeof dropClientY === 'number'
      ) {
        const hitEl = document.elementFromPoint(dropClientX, dropClientY);
        if (hitEl?.closest('[data-sedge-board-dropzone="true"]')) {
          window.dispatchEvent(
            new CustomEvent('sedge:board-drop-doc', {
              detail: {
                relativePath: s.node.relativePath,
                title: s.node.name,
                contentKind: s.node.contentKind,
                clientX: dropClientX,
                clientY: dropClientY,
              },
            })
          );
        }
        return;
      }

      if (!target) return;

      if (target.kind === 'root') {
        if (isValidDropTarget(sourcePath, '', sourcePaired)) {
          callbacksRef.current.onMoveNode(sourcePath, '');
        }
      } else if (target.kind === 'inside') {
        if (isValidDropTarget(sourcePath, target.targetFolderPath, sourcePaired)) {
          callbacksRef.current.onMoveNode(sourcePath, target.targetFolderPath);
        }
      } else if (target.kind === 'line') {
        if (callbacksRef.current.onReorderNode) {
          callbacksRef.current.onReorderNode(
            sourcePath,
            target.targetRowPath,
            target.position,
            target.overrideTargetFolderPath
          );
        } else if (isValidDropTarget(sourcePath, target.targetFolderPath, sourcePaired)) {
          callbacksRef.current.onMoveNode(sourcePath, target.targetFolderPath);
        }
      }
    };

    const onPointerMove = (e: PointerEvent) => {
      const s = pressSessionRef.current;
      if (!s) return;

      const dx = e.clientX - s.startX;
      const dy = e.clientY - s.startY;
      const dist = Math.hypot(dx, dy);

      if (!s.activated) {
        if (dist >= DRAG_MOVE_THRESHOLD_PX) {
          if (s.longPressTimer !== null) {
            window.clearTimeout(s.longPressTimer);
            s.longPressTimer = null;
          }
          s.activated = true;
          document.body.style.userSelect = 'none';
          document.body.style.cursor = 'grabbing';
          dragPointerPosRef.current = { x: e.clientX, y: e.clientY };
          setDraggingItem({
            node: s.node,
            pairedFolderPath: s.pairedFolderPath,
          });
        } else {
          return;
        }
      }

      dragPointerPosRef.current = { x: e.clientX, y: e.clientY };
      if (dragPreviewRef.current) {
        dragPreviewRef.current.style.transform = `translate3d(${e.clientX + 14}px, ${e.clientY + 12}px, 0)`;
      }

      const nextTarget = resolveDropTargetAtPoint(
        e.clientX,
        e.clientY,
        s.node.relativePath,
        s.pairedFolderPath
      );
      s.currentTarget = nextTarget;
      setDropTarget((prev) => {
        if (prev === nextTarget) return prev;
        if (!prev || !nextTarget || prev.kind !== nextTarget.kind) return nextTarget;
        if (prev.kind === 'root' && nextTarget.kind === 'root') return prev;
        if (
          prev.kind === 'inside' &&
          nextTarget.kind === 'inside' &&
          prev.targetRowPath === nextTarget.targetRowPath &&
          prev.targetFolderPath === nextTarget.targetFolderPath
        ) {
          return prev;
        }
        if (
          prev.kind === 'line' &&
          nextTarget.kind === 'line' &&
          prev.targetRowPath === nextTarget.targetRowPath &&
          prev.position === nextTarget.position &&
          prev.depth === nextTarget.depth
        ) {
          return prev;
        }
        return nextTarget;
      });

      // 悬停在未展开的文件夹或母文档的中间热区 500ms 自动展开，方便拖入深层目录
      const expandCandidate = nextTarget?.kind === 'inside' ? nextTarget.targetFolderPath : null;
      if (expandCandidate && !callbacksRef.current.expandedFolders.has(expandCandidate)) {
        if (s.hoverExpandPath !== expandCandidate) {
          if (s.hoverExpandTimer !== null) {
            window.clearTimeout(s.hoverExpandTimer);
          }
          s.hoverExpandPath = expandCandidate;
          s.hoverExpandTimer = window.setTimeout(() => {
            callbacksRef.current.onToggleFolder(expandCandidate);
          }, 500);
        }
      } else {
        if (s.hoverExpandTimer !== null) {
          window.clearTimeout(s.hoverExpandTimer);
          s.hoverExpandTimer = null;
        }
        s.hoverExpandPath = null;
      }
    };

    const onPointerUp = (e: PointerEvent) => finishSession(true, e.clientX, e.clientY);
    const onPointerCancel = () => finishSession(false);
    const onKeyDown = (e: KeyboardEvent) => {
      if (e.key === 'Escape' && pressSessionRef.current?.activated) {
        finishSession(false);
      }
    };

    window.addEventListener('pointermove', onPointerMove);
    window.addEventListener('pointerup', onPointerUp);
    window.addEventListener('pointercancel', onPointerCancel);
    window.addEventListener('keydown', onKeyDown);
    return () => {
      clearSessionTimers();
      document.body.style.userSelect = '';
      document.body.style.cursor = '';
      window.removeEventListener('pointermove', onPointerMove);
      window.removeEventListener('pointerup', onPointerUp);
      window.removeEventListener('pointercancel', onPointerCancel);
      window.removeEventListener('keydown', onKeyDown);
    };
  }, []);

  const renamingPathRef = useRef(renamingPath);
  renamingPathRef.current = renamingPath;

  const handleRowPointerDown = useCallback(
    (
      e: React.PointerEvent<HTMLDivElement>,
      node: WorkspaceNode,
      pairedFolderPath?: string
    ) => {
      if (e.button !== 0 || renamingPathRef.current === node.relativePath) return;
      const targetEl = e.target as HTMLElement | null;
      if (targetEl?.closest('button, input, [role="menu"]')) return;

      const startX = e.clientX;
      const startY = e.clientY;
      const timer = window.setTimeout(() => {
        const s = pressSessionRef.current;
        if (!s || s.activated) return;
        s.activated = true;
        s.longPressTimer = null;
        document.body.style.userSelect = 'none';
        document.body.style.cursor = 'grabbing';
        dragPointerPosRef.current = { x: startX, y: startY };
        setDraggingItem({
          node: s.node,
          pairedFolderPath: s.pairedFolderPath,
        });
      }, LONG_PRESS_MS);

      pressSessionRef.current = {
        node,
        pairedFolderPath,
        startX,
        startY,
        pointerId: e.pointerId,
        activated: false,
        longPressTimer: timer,
        hoverExpandTimer: null,
        hoverExpandPath: null,
        currentTarget: null,
      };
    },
    []
  );

  const handleRowClick = useCallback((e: React.MouseEvent<HTMLDivElement>, node: WorkspaceNode) => {
    if (suppressNextClickRef.current) return;
    if (callbacksRef.current.batchMode) {
      callbacksRef.current.onToggleSelectPath?.(node.relativePath);
      return;
    }
    const openAsPinned = e.ctrlKey || e.metaKey;
    if (node.nodeType === 'folder') {
      callbacksRef.current.onSelectFolder?.(node.relativePath, { preview: !openAsPinned });
      if (!openAsPinned) {
        callbacksRef.current.onToggleFolder(node.relativePath);
      }
    } else {
      callbacksRef.current.onOpenDocument(node, { preview: !openAsPinned });
    }
  }, []);

  const handleRowDoubleClick = useCallback((node: WorkspaceNode) => {
    if (node.nodeType === 'folder') {
      callbacksRef.current.onSelectFolder?.(node.relativePath, { preview: false });
    } else {
      callbacksRef.current.onOpenDocument(node, { preview: false });
    }
  }, []);

  const handleRowAuxClick = useCallback(
    (e: React.MouseEvent<HTMLDivElement>, node: WorkspaceNode) => {
      if (e.button !== 1) return;
      e.preventDefault();
      if (node.nodeType === 'folder') {
        callbacksRef.current.onSelectFolder?.(node.relativePath, { preview: false });
      } else {
        callbacksRef.current.onOpenDocument(node, { preview: false });
      }
    },
    []
  );

  const handleRowContextMenu = useCallback(
    (e: React.MouseEvent<HTMLDivElement>, node: WorkspaceNode, pairedFolderPath?: string) => {
      e.preventDefault();
      e.stopPropagation();
      setActiveMenu({
        kind: 'row-context',
        node,
        pairedFolderPath,
        x: e.clientX,
        y: e.clientY,
        width: 1,
        height: 1,
      });
    },
    []
  );

  const handleOpenIconMenu = useCallback(
    (e: React.MouseEvent<HTMLButtonElement>, node: WorkspaceNode) => {
      e.stopPropagation();
      const rect = e.currentTarget.getBoundingClientRect();
      setActiveMenu((prev) =>
        prev?.kind === 'icon-picker' && prev.node.relativePath === node.relativePath
          ? null
          : {
              kind: 'icon-picker',
              node,
              x: rect.left,
              y: rect.bottom,
              width: rect.width,
              height: 1,
            }
      );
    },
    []
  );

  const handleOpenFolderMoreMenu = useCallback(
    (e: React.MouseEvent<HTMLButtonElement>, node: WorkspaceNode) => {
      e.stopPropagation();
      const rect = e.currentTarget.getBoundingClientRect();
      setActiveMenu((prev) =>
        prev?.kind === 'folder-more' && prev.node.relativePath === node.relativePath
          ? null
          : {
              kind: 'folder-more',
              node,
              x: rect.left,
              y: rect.bottom,
              width: rect.width,
              height: 1,
            }
      );
    },
    []
  );

  const handleOpenFolderCreateMenu = useCallback(
    (e: React.MouseEvent<HTMLButtonElement>, node: WorkspaceNode) => {
      e.stopPropagation();
      const rect = e.currentTarget.getBoundingClientRect();
      setActiveMenu((prev) =>
        prev?.kind === 'folder-create' && prev.node.relativePath === node.relativePath
          ? null
          : {
              kind: 'folder-create',
              node,
              x: rect.left,
              y: rect.bottom,
              width: rect.width,
              height: 1,
            }
      );
    },
    []
  );

  const allFolders = useMemo(() => {
    const out: Array<{ path: string; name: string; depth: number }> = [];
    const visit = (list: WorkspaceNode[], depth: number) => {
      for (const n of list) {
        if (n.nodeType === 'folder') {
          out.push({ path: n.relativePath, name: n.name, depth });
          if (n.children?.length) visit(n.children, depth + 1);
        }
      }
    };
    visit(nodes, 0);
    return out;
  }, [nodes]);

  const renderBatchMenuItems = (targetPaths: string[]) => {
    const hasTargets = targetPaths.length > 0;
    const isInvalidFolderTarget = (folderPath: string) =>
      targetPaths.some((p) => folderPath === p || folderPath.startsWith(`${p}/`));
    const validFolders = allFolders.filter((f) => !isInvalidFolderTarget(f.path));

    return (
      <>
        <div className="px-2 py-1 text-[11px] font-medium text-[var(--fg-muted)]">
          {t('fileTree.batch.selectedCount', { count: selectedPaths?.size ?? 0 })}
        </div>
        <DropdownMenuSeparator />
        {onBatchMovePaths && (
          <DropdownMenuSub>
            <DropdownMenuSubTrigger disabled={!hasTargets}>
              <FolderInput className="h-3.5 w-3.5 shrink-0 text-[var(--sidebar-icon)]" />
              <span className="min-w-0 flex-1 truncate">{t('fileTree.batch.moveTo')}</span>
              <ChevronRight className="h-3.5 w-3.5 shrink-0 text-[var(--fg-muted)]" />
            </DropdownMenuSubTrigger>
            <DropdownMenuSubContent className="sedge-scroll max-h-64 overflow-y-auto">
              <DropdownMenuItem onSelect={() => onBatchMovePaths(targetPaths, '')}>
                <FolderNodeIcon expanded={false} className="h-3.5 w-3.5 shrink-0 text-[var(--sidebar-icon)]" />
                <span>{t('fileTree.batch.rootFolder')}</span>
              </DropdownMenuItem>
              {validFolders.length > 0 && <DropdownMenuSeparator />}
              {validFolders.map((folder) => (
                <DropdownMenuItem
                  key={folder.path}
                  onSelect={() => onBatchMovePaths(targetPaths, folder.path)}
                  style={{ paddingLeft: `${8 + folder.depth * 12}px` }}
                >
                  <FolderNodeIcon expanded={false} className="h-3.5 w-3.5 shrink-0 text-[var(--sidebar-icon)]" />
                  <span title={folder.name} className="truncate">
                    {folder.name}
                  </span>
                </DropdownMenuItem>
              ))}
            </DropdownMenuSubContent>
          </DropdownMenuSub>
        )}
        {onBatchTrashPaths && (
          <DropdownMenuItem
            danger
            disabled={!hasTargets}
            onSelect={() => onBatchTrashPaths(targetPaths)}
          >
            <Trash2 className="h-3.5 w-3.5 shrink-0" />
            <span>
              {hasTargets
                ? t('fileTree.batch.deleteWithCount', { count: targetPaths.length })
                : t('fileTree.batch.delete')}
            </span>
          </DropdownMenuItem>
        )}
        <DropdownMenuSeparator />
        {onSelectAllPaths && (
          <DropdownMenuItem onSelect={onSelectAllPaths}>
            <CheckSquare className="h-3.5 w-3.5 shrink-0 text-[var(--sidebar-icon)]" />
            <span>{t('fileTree.batch.selectAll')}</span>
          </DropdownMenuItem>
        )}
        {onClearSelectedPaths && (selectedPaths?.size ?? 0) > 0 && (
          <DropdownMenuItem onSelect={onClearSelectedPaths}>
            <Square className="h-3.5 w-3.5 shrink-0 text-[var(--sidebar-icon)]" />
            <span>{t('fileTree.batch.deselectAll')}</span>
          </DropdownMenuItem>
        )}
        {onExitBatchMode && (
          <>
            <DropdownMenuSeparator />
            <DropdownMenuItem onSelect={onExitBatchMode}>
              <X className="h-3.5 w-3.5 shrink-0 text-[var(--sidebar-icon)]" />
              <span>{t('fileTree.batch.exit')}</span>
            </DropdownMenuItem>
          </>
        )}
      </>
    );
  };

  const dragTargetHint = useMemo(() => {
    if (!draggingItem || !dropTarget) return null;
    if (dropTarget.kind === 'root') return t('fileTree.drag.moveToRoot');
    if (dropTarget.kind === 'inside') {
      return dropTarget.isPairedDoc
        ? t('fileTree.drag.makeSubDoc', { name: dropTarget.targetName })
        : t('fileTree.drag.moveInto', { name: dropTarget.targetName });
    }
    if (dropTarget.kind === 'line') {
      const srcParent = getParentFolderPath(draggingItem.node.relativePath);
      if (srcParent === dropTarget.targetFolderPath) {
        return t('fileTree.drag.reorder');
      }
      if (!dropTarget.targetFolderPath) return t('fileTree.drag.moveToRootAndReorder');
      const folderName =
        dropTarget.targetFolderPath.split('/').pop() ?? dropTarget.targetFolderPath;
      return t('fileTree.drag.moveIntoAndReorder', { name: folderName });
    }
    return null;
  }, [draggingItem, dropTarget, t]);

  const revealLabel = t(`fileTree.menu.${getRevealMenuKey()}`);

  const renderFolderSortSubMenu = (containerFolderPath: string) => {
    if (!onChangeFolderSortOverride) return null;
    const { policy, isOverridden } = resolveFolderSortPolicy(
      effectiveSortConfig,
      containerFolderPath
    );
    const globalPolicy = resolveFolderSortPolicy(effectiveSortConfig, '').policy;
    const currentPolicyLabel = t(`fileTree.sortPresets.${getSortPresetKey(policy)}`);
    const globalPolicyShortLabel = t(`fileTree.sortShort.${getSortPresetKey(globalPolicy)}`);

    return (
      <DropdownMenuSub>
        <DropdownMenuSubTrigger>
          <ArrowUpDown className="h-3.5 w-3.5 shrink-0 text-[var(--sidebar-icon)]" />
          <span className="min-w-0 flex-1 truncate">{t('fileTree.sort.title')}</span>
          {isOverridden && (
            <span
              title={t('fileTree.sort.overriddenTooltip', { label: currentPolicyLabel })}
              className="mr-1 h-1.5 w-1.5 shrink-0 rounded-full bg-[var(--accent)]"
            />
          )}
          <ChevronRight className="h-3.5 w-3.5 shrink-0 text-[var(--fg-muted)]" />
        </DropdownMenuSubTrigger>
        <DropdownMenuSubContent className="min-w-[204px] w-auto">
          <DropdownMenuItem
            onSelect={() => onChangeFolderSortOverride(containerFolderPath, null)}
            className="gap-3"
          >
            <span className="flex shrink-0 items-center gap-2">
              <Check
                className={cn(
                  'h-3.5 w-3.5 shrink-0',
                  !isOverridden ? 'opacity-100 text-[var(--accent)]' : 'opacity-0'
                )}
              />
              <span>{t('fileTree.sort.followGlobal')}</span>
            </span>
            <span className="ml-auto shrink-0 text-[11px] text-[var(--fg-muted)]">
              {globalPolicyShortLabel}
            </span>
          </DropdownMenuItem>
          <DropdownMenuSeparator />
          {FOLDER_SORT_PRESETS.map((preset) => {
            const active =
              isOverridden &&
              policy.mode === preset.mode &&
              (preset.mode === 'manual' || policy.direction === preset.direction);
            return (
              <DropdownMenuItem
                key={`${preset.mode}-${preset.direction}`}
                onSelect={() =>
                  onChangeFolderSortOverride(containerFolderPath, {
                    mode: preset.mode,
                    direction: preset.direction,
                    foldersFirst:
                      preset.mode === 'manual' ? false : (policy.foldersFirst ?? true),
                  })
                }
              >
                <Check
                  className={cn(
                    'h-3.5 w-3.5 shrink-0',
                    active ? 'opacity-100 text-[var(--accent)]' : 'opacity-0'
                  )}
                />
                <span>{t(`fileTree.sortPresets.${preset.key}`)}</span>
              </DropdownMenuItem>
            );
          })}
          {policy.mode !== 'manual' && (
            <>
              <DropdownMenuSeparator />
              <DropdownMenuItem
                onSelect={() =>
                  onChangeFolderSortOverride(containerFolderPath, {
                    ...policy,
                    foldersFirst: !(policy.foldersFirst !== false),
                  })
                }
              >
                <Check
                  className={cn(
                    'h-3.5 w-3.5 shrink-0',
                    policy.foldersFirst !== false
                      ? 'opacity-100 text-[var(--accent)]'
                      : 'opacity-0'
                  )}
                />
                <span>{t('fileTree.sort.foldersFirst')}</span>
              </DropdownMenuItem>
            </>
          )}
        </DropdownMenuSubContent>
      </DropdownMenuSub>
    );
  };

  const [focusedPath, setFocusedPath] = useState<string | null>(null);

  return (
    <>
      <div
        ref={scrollRef}
        role="tree"
        aria-label={t('fileTree.treeAriaLabel')}
        tabIndex={0}
        onContextMenu={(e) => {
          e.preventDefault();
          setActiveMenu({
            kind: 'root-context',
            x: e.clientX,
            y: e.clientY,
            width: 1,
            height: 1,
          });
        }}
        onBlur={(e) => {
          if (!e.currentTarget.contains(e.relatedTarget as Node | null)) {
            setFocusedPath(null);
          }
        }}
        onKeyDown={(e) => {
          if (renamingPath || e.nativeEvent.isComposing || e.keyCode === 229 || flatRows.length === 0)
            return;
          const target = e.target as HTMLElement | null;
          if (target?.tagName === 'INPUT' || target?.tagName === 'TEXTAREA') return;

          const cursorPath = focusedPath ?? activePath ?? null;
          const found = cursorPath ? rowByPathMap.get(cursorPath) : undefined;
          const currentIndex = found ? found.index : -1;
          const currentRow = found?.row;

          if (e.key === 'ArrowDown') {
            e.preventDefault();
            const nextIdx = Math.min(currentIndex + 1, flatRows.length - 1);
            const nextRow = flatRows[nextIdx];
            if (!nextRow) return;
            setFocusedPath(nextRow.node.relativePath);
            rowVirtualizer.scrollToIndex(nextIdx, { align: 'auto' });
          } else if (e.key === 'ArrowUp') {
            e.preventDefault();
            const prevIdx = currentIndex <= 0 ? 0 : currentIndex - 1;
            const prevRow = flatRows[prevIdx];
            if (!prevRow) return;
            setFocusedPath(prevRow.node.relativePath);
            rowVirtualizer.scrollToIndex(prevIdx, { align: 'auto' });
          } else if ((e.key === 'Enter' || e.key === ' ') && currentRow) {
            e.preventDefault();
            if (currentRow.node.nodeType === 'folder') {
              onToggleFolder(currentRow.node.relativePath);
            } else {
              onOpenDocument(currentRow.node, { preview: true });
            }
          } else if (e.key === 'ArrowRight' && currentRow) {
            const targetPath =
              currentRow.node.nodeType === 'folder'
                ? currentRow.node.relativePath
                : currentRow.pairedFolderPath;
            if (targetPath && !currentRow.expanded) {
              e.preventDefault();
              onToggleFolder(targetPath);
            }
          } else if (e.key === 'ArrowLeft' && currentRow) {
            const targetPath =
              currentRow.node.nodeType === 'folder'
                ? currentRow.node.relativePath
                : currentRow.pairedFolderPath;
            if (targetPath && currentRow.expanded) {
              e.preventDefault();
              onToggleFolder(targetPath);
            }
          } else if (e.key === 'F2' && currentRow) {
            e.preventDefault();
            setRenamingPath(currentRow.node.relativePath);
            setRenameDraft(
              formatAutoUntitledDisplayName(currentRow.node.name, currentRow.node.relativePath)
            );
          } else if (e.key === 'Delete' && currentRow) {
            e.preventDefault();
            onTrashNode(currentRow.node);
          }
        }}
        onMouseLeave={() => {
          if (showIndentGuides) setHoveredPath(null);
        }}
        className={cn(
          'sedge-scroll sedge-sidebar-tree-mask flex-1 overflow-y-auto px-2 pt-1.5 pb-20 outline-none',
          dropTarget?.kind === 'root' && 'bg-[var(--accent-soft)]/50'
        )}
      >
        <div
          style={{
            height: `${rowVirtualizer.getTotalSize()}px`,
            width: '100%',
            position: 'relative',
          }}
        >
          {rowVirtualizer.getVirtualItems().map((virtualRow) => {
            const row = flatRows[virtualRow.index]!;
            const relPath = row.node.relativePath;
            const openMenuKind =
              activeMenu && 'node' in activeMenu && activeMenu.node.relativePath === relPath
                ? activeMenu.kind
                : null;
            const isRenaming = renamingPath === relPath;
            const isInsideDropTarget =
              dropTarget?.kind === 'inside' && dropTarget.targetRowPath === relPath;
            const lineDropTarget =
              dropTarget?.kind === 'line' && dropTarget.targetRowPath === relPath
                ? dropTarget
                : null;

            return (
              <FileTreeRow
                key={relPath}
                row={row}
                virtualSize={virtualRow.size}
                virtualStart={virtualRow.start}
                rowHeight={rowHeight}
                isActive={activePath === relPath}
                isFocused={focusedPath === relPath}
                isRenaming={isRenaming}
                renameDraft={isRenaming ? renameDraft : ''}
                openMenuKind={openMenuKind}
                isDraggingSelf={draggingItem?.node.relativePath === relPath}
                isInsideDropTarget={isInsideDropTarget}
                lineDropTarget={lineDropTarget}
                showIndentGuides={showIndentGuides}
                activeGuideScope={activeGuideScope}
                hoveredGuideScope={hoveredGuideScope}
                batchMode={batchMode}
                isSelected={Boolean(batchMode && selectedPaths?.has(relPath))}
                customIcon={documentIcons?.[relPath]}
                hasIconPicker={Boolean(renderIconPicker)}
                displayName={formatAutoUntitledDisplayName(row.node.name, relPath)}
                onHoverPath={setHoveredPath}
                onRowPointerDown={handleRowPointerDown}
                onRowClick={handleRowClick}
                onRowDoubleClick={handleRowDoubleClick}
                onRowAuxClick={handleRowAuxClick}
                onRowContextMenu={handleRowContextMenu}
                onToggleExpand={onToggleFolder}
                onOpenIconMenu={handleOpenIconMenu}
                onOpenFolderMoreMenu={handleOpenFolderMoreMenu}
                onOpenFolderCreateMenu={handleOpenFolderCreateMenu}
                onRenameDraftChange={setRenameDraft}
                onCommitRename={commitRename}
                onCancelRename={cancelRename}
              />
            );
          })}
        </div>

        {/* 长按拖动时的悬浮预览卡片（使用 ref + translate3d 更新位置，零每帧重渲染） */}
        {draggingItem && (
          <div
            ref={dragPreviewRef}
            style={{
              left: 0,
              top: 0,
              transform: `translate3d(${dragPointerPosRef.current.x + 14}px, ${dragPointerPosRef.current.y + 12}px, 0)`,
            }}
            className="pointer-events-none fixed z-50 flex max-w-[240px] items-center gap-1.5 rounded-lg border border-[var(--border-default)] bg-[var(--bg-elevated)] px-2.5 py-1.5 text-xs text-[var(--fg-primary)] shadow-[var(--shadow-xl)] will-change-transform"
          >
            {draggingItem.node.nodeType === 'folder' ? (
              <FolderNodeIcon
                expanded={false}
                className="h-3.5 w-3.5 shrink-0 text-[var(--sidebar-icon)]"
              />
            ) : documentIcons?.[draggingItem.node.relativePath] ? (
              <span className="inline-flex h-3.5 w-3.5 shrink-0 items-center justify-center text-[13px] leading-none">
                {documentIcons[draggingItem.node.relativePath]}
              </span>
            ) : draggingItem.node.contentKind ? (
              <ContentKindIcon
                kind={draggingItem.node.contentKind}
                className="h-3.5 w-3.5 shrink-0 text-[var(--sidebar-icon)]"
              />
            ) : null}
            <span className="truncate font-medium">{draggingItem.node.name}</span>
            {dragTargetHint && (
              <span className="shrink-0 rounded bg-[var(--accent-soft)] px-1.5 py-0.5 text-[10.5px] font-medium text-[var(--accent)]">
                {dragTargetHint}
              </span>
            )}
          </div>
        )}
      </div>

      {/* 顶层共享单例菜单：替代每行挂载 4 个 Radix ContextMenu/DropdownMenu */}
      <DropdownMenu
        open={Boolean(activeMenu)}
        onOpenChange={(open) => {
          if (!open) setActiveMenu(null);
        }}
        modal={false}
      >
        <DropdownMenuTrigger asChild>
          <span
            aria-hidden="true"
            style={{
              position: 'fixed',
              left: activeMenu ? `${activeMenu.x}px` : '-9999px',
              top: activeMenu ? `${activeMenu.y}px` : '-9999px',
              width: activeMenu ? `${activeMenu.width}px` : '1px',
              height: activeMenu ? `${activeMenu.height}px` : '1px',
              pointerEvents: 'none',
            }}
          />
        </DropdownMenuTrigger>
        {activeMenu && (
          <DropdownMenuContent
            align="start"
            sideOffset={activeMenu.kind === 'icon-picker' ? 6 : 2}
            onCloseAutoFocus={(e) => {
              e.preventDefault();
              const target = pendingRenameRef.current;
              if (target) {
                pendingRenameRef.current = null;
                setRenamingPath(target.relativePath);
                setRenameDraft(
                  formatAutoUntitledDisplayName(target.name, target.relativePath)
                );
              }
            }}
            onClick={(e) => e.stopPropagation()}
            onPointerDown={
              activeMenu.kind === 'icon-picker' ? (e) => e.stopPropagation() : undefined
            }
            className={activeMenu.kind === 'icon-picker' ? 'w-auto overflow-hidden p-0' : undefined}
          >
            {activeMenu.kind === 'icon-picker' && renderIconPicker && (
              <>
                {renderIconPicker({
                  selectedIcon: documentIcons?.[activeMenu.node.relativePath] ?? '',
                  onSelect: (emoji) => applyNodeIcon(activeMenu.node.relativePath, emoji),
                  onRemove: () => applyNodeIcon(activeMenu.node.relativePath, ''),
                })}
              </>
            )}

            {activeMenu.kind === 'folder-more' && (
              <>
                <DropdownMenuItem
                  onSelect={() => {
                    pendingRenameRef.current = activeMenu.node;
                  }}
                >
                  <Pencil className="h-4 w-4 shrink-0 text-[var(--sidebar-icon)]" />
                  <span>{t('fileTree.menu.rename')}</span>
                </DropdownMenuItem>
                {renderFolderSortSubMenu(activeMenu.node.relativePath)}
                {onRevealInExplorer && (
                  <DropdownMenuItem
                    onSelect={() => onRevealInExplorer(activeMenu.node.relativePath)}
                  >
                    <FolderOpen className="h-4 w-4 shrink-0 text-[var(--sidebar-icon)]" />
                    <span>{revealLabel}</span>
                  </DropdownMenuItem>
                )}
                <DropdownMenuSeparator />
                <DropdownMenuItem danger onSelect={() => onTrashNode(activeMenu.node)}>
                  <Trash2 className="h-4 w-4 shrink-0" />
                  <span>{t('fileTree.menu.delete')}</span>
                </DropdownMenuItem>
              </>
            )}

            {activeMenu.kind === 'folder-create' && (
              <>
                {ALL_KINDS.map((kind) => (
                  <DropdownMenuItem
                    key={kind}
                    onSelect={() => onCreateDocument(activeMenu.node.relativePath, kind)}
                  >
                    <ContentKindIcon
                      kind={kind}
                      className="h-4 w-4 shrink-0 text-[var(--sidebar-icon)]"
                    />
                    <span>{t(`contentKinds.label.${kind}`)}</span>
                  </DropdownMenuItem>
                ))}
                <DropdownMenuItem onSelect={() => onCreateFolder(activeMenu.node.relativePath)}>
                  <FolderPlus className="h-4 w-4 shrink-0 text-[var(--sidebar-icon)]" />
                  <span>{t('fileTree.menu.folder')}</span>
                </DropdownMenuItem>
                {onImportIntoFolder && (
                  <>
                    <DropdownMenuSeparator />
                    <DropdownMenuSub>
                      <DropdownMenuSubTrigger className="justify-between">
                        <span className="flex min-w-0 items-center gap-2">
                          <Import className="h-4 w-4 shrink-0 text-[var(--sidebar-icon)]" />
                          <span className="truncate">{t('fileTree.menu.import')}</span>
                        </span>
                        <ChevronRight className="h-3.5 w-3.5 shrink-0 text-[var(--fg-muted)]" />
                      </DropdownMenuSubTrigger>
                      <DropdownMenuSubContent>
                        <DropdownMenuItem
                          onSelect={() =>
                            onImportIntoFolder(activeMenu.node.relativePath, 'markdown')
                          }
                        >
                          <FileText className="h-4 w-4 shrink-0 text-[var(--sidebar-icon)]" />
                          <span>{t('fileTree.menu.importMarkdown')}</span>
                        </DropdownMenuItem>
                        <DropdownMenuItem
                          onSelect={() =>
                            onImportIntoFolder(activeMenu.node.relativePath, 'folder')
                          }
                        >
                          <FolderOpen className="h-4 w-4 shrink-0 text-[var(--sidebar-icon)]" />
                          <span>{t('fileTree.menu.importFolder')}</span>
                        </DropdownMenuItem>
                        <DropdownMenuItem
                          onSelect={() => onImportIntoFolder(activeMenu.node.relativePath, 'xml')}
                        >
                          <FileCode2 className="h-4 w-4 shrink-0 text-[var(--sidebar-icon)]" />
                          <span>{t('fileTree.menu.importXml')}</span>
                        </DropdownMenuItem>
                        <DropdownMenuItem
                          onSelect={() => onImportIntoFolder(activeMenu.node.relativePath, 'json')}
                        >
                          <FileJson className="h-4 w-4 shrink-0 text-[var(--sidebar-icon)]" />
                          <span>{t('fileTree.menu.importJson')}</span>
                        </DropdownMenuItem>
                        <DropdownMenuItem
                          onSelect={() => onImportIntoFolder(activeMenu.node.relativePath, 'csv')}
                        >
                          <FileSpreadsheet className="h-4 w-4 shrink-0 text-[var(--sidebar-icon)]" />
                          <span>{t('fileTree.menu.importCsv')}</span>
                        </DropdownMenuItem>
                      </DropdownMenuSubContent>
                    </DropdownMenuSub>
                  </>
                )}
              </>
            )}

            {activeMenu.kind === 'row-context' &&
              (batchMode ? (
                renderBatchMenuItems(
                  selectedPaths?.has(activeMenu.node.relativePath)
                    ? Array.from(selectedPaths)
                    : [activeMenu.node.relativePath]
                )
              ) : (
                <>
                  {activeMenu.node.nodeType !== 'folder' && (
                    <>
                      <DropdownMenuItem onSelect={() => onOpenSplitDocument(activeMenu.node)}>
                        <Columns2 className="h-3.5 w-3.5 shrink-0 text-[var(--sidebar-icon)]" />
                        {t('fileTree.menu.split')}
                      </DropdownMenuItem>
                      {onCreateSubDocument && (
                        <DropdownMenuSub>
                          <DropdownMenuSubTrigger>
                            <FilePlus className="h-3.5 w-3.5 shrink-0 text-[var(--sidebar-icon)]" />
                            <span className="min-w-0 flex-1 truncate">
                              {t('fileTree.menu.newSubDoc')}
                            </span>
                            <ChevronRight className="h-3.5 w-3.5 shrink-0 text-[var(--fg-muted)]" />
                          </DropdownMenuSubTrigger>
                          <DropdownMenuSubContent>
                            {ALL_KINDS.map((kind) => (
                              <DropdownMenuItem
                                key={kind}
                                onSelect={() => onCreateSubDocument(activeMenu.node, kind)}
                              >
                                <ContentKindIcon
                                  kind={kind}
                                  className="h-4 w-4 shrink-0 text-[var(--sidebar-icon)]"
                                />
                                <span>{t(`contentKinds.label.${kind}`)}</span>
                              </DropdownMenuItem>
                            ))}
                          </DropdownMenuSubContent>
                        </DropdownMenuSub>
                      )}
                    </>
                  )}
                  {activeMenu.node.nodeType === 'folder' && (
                    <>
                      {ALL_KINDS.map((kind) => (
                        <DropdownMenuItem
                          key={kind}
                          onSelect={() => onCreateDocument(activeMenu.node.relativePath, kind)}
                        >
                          <ContentKindIcon
                            kind={kind}
                            className="h-4 w-4 shrink-0 text-[var(--sidebar-icon)]"
                          />
                          {t('fileTree.menu.newKind', { kind: t(`contentKinds.short.${kind}`) })}
                        </DropdownMenuItem>
                      ))}
                      <DropdownMenuItem
                        onSelect={() => onCreateFolder(activeMenu.node.relativePath)}
                      >
                        <FolderPlus className="h-4 w-4 shrink-0 text-[var(--sidebar-icon)]" />
                        {t('fileTree.menu.newSubFolder')}
                      </DropdownMenuItem>
                    </>
                  )}
                  {(activeMenu.node.nodeType === 'folder' || activeMenu.pairedFolderPath) &&
                    onChangeFolderSortOverride && (
                      <>
                        <DropdownMenuSeparator />
                        {renderFolderSortSubMenu(
                          activeMenu.node.nodeType === 'folder'
                            ? activeMenu.node.relativePath
                            : activeMenu.pairedFolderPath!
                        )}
                      </>
                    )}
                  <DropdownMenuSeparator />
                  {onRevealInExplorer && (
                    <DropdownMenuItem
                      onSelect={() => onRevealInExplorer(activeMenu.node.relativePath)}
                    >
                      <FolderOpen className="h-3.5 w-3.5 shrink-0 text-[var(--sidebar-icon)]" />
                      {revealLabel}
                    </DropdownMenuItem>
                  )}
                  <DropdownMenuItem
                    onSelect={() => {
                      pendingRenameRef.current = activeMenu.node;
                    }}
                  >
                    <Pencil className="h-3.5 w-3.5 shrink-0 text-[var(--sidebar-icon)]" />
                    {t('fileTree.menu.rename')}
                  </DropdownMenuItem>
                  <DropdownMenuItem danger onSelect={() => onTrashNode(activeMenu.node)}>
                    <Trash2 className="h-3.5 w-3.5 shrink-0" />
                    {t('fileTree.menu.delete')}
                  </DropdownMenuItem>
                </>
              ))}

            {activeMenu.kind === 'root-context' &&
              (batchMode ? (
                renderBatchMenuItems(Array.from(selectedPaths ?? []))
              ) : (
                <>
                  {ALL_KINDS.map((kind) => (
                    <DropdownMenuItem key={kind} onSelect={() => onCreateDocument('', kind)}>
                      <ContentKindIcon
                        kind={kind}
                        className="h-4 w-4 shrink-0 text-[var(--sidebar-icon)]"
                      />
                      {t('fileTree.menu.newKind', { kind: t(`contentKinds.label.${kind}`) })}
                    </DropdownMenuItem>
                  ))}
                  <DropdownMenuSeparator />
                  <DropdownMenuItem onSelect={() => onCreateFolder('')}>
                    <FolderPlus className="h-4 w-4 shrink-0 text-[var(--sidebar-icon)]" />
                    {t('fileTree.menu.newRootFolder')}
                  </DropdownMenuItem>
                  {onRevealInExplorer && (
                    <>
                      <DropdownMenuSeparator />
                      <DropdownMenuItem onSelect={() => onRevealInExplorer('')}>
                        <FolderOpen className="h-3.5 w-3.5 shrink-0 text-[var(--sidebar-icon)]" />
                        {revealLabel}
                      </DropdownMenuItem>
                    </>
                  )}
                </>
              ))}
          </DropdownMenuContent>
        )}
      </DropdownMenu>
    </>
  );
}
