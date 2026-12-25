import React, { useEffect, useMemo, useRef, useState } from 'react';
import { useVirtualizer } from '@tanstack/react-virtual';
import {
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
} from '@sedge/core';
import {
  CONTENT_KIND_META,
  type ContentKind,
  type WorkspaceNode,
} from '@sedge/shared-types';
import { cn } from '../primitives/cn';
import {
  ContextMenu,
  ContextMenuContent,
  ContextMenuItem,
  ContextMenuSeparator,
  ContextMenuSub,
  ContextMenuSubContent,
  ContextMenuSubTrigger,
  ContextMenuTrigger,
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
  /** 若该文档存在同名子目录，记录配对目录路径，使其同时支持展开子文档与点击打开自身 */
  readonly pairedFolderPath?: string;
}

interface PointerDragState {
  readonly node: WorkspaceNode;
  readonly x: number;
  readonly y: number;
}

export type FileTreeSortMode = 'default' | 'name-asc' | 'name-desc' | 'updated-desc' | 'created-desc';

export interface VirtualizedFileTreeProps {
  readonly nodes: WorkspaceNode[];
  readonly activePath: string | null;
  readonly expandedFolders: Set<string>;
  readonly documentIcons?: Record<string, string>;
  readonly sortMode?: FileTreeSortMode;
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
  readonly onTrashNode: (node: WorkspaceNode) => void;
  readonly onRevealInExplorer?: (relativePath: string) => void;
  readonly onChangeIcon?: (relativePath: string, icon: string) => void;
  readonly renderIconPicker?: (opts: {
    selectedIcon: string;
    onSelect: (icon: string) => void;
    onRemove: () => void;
  }) => React.ReactNode;
}

const ALL_KINDS: ContentKind[] = ['document', 'markdown', 'database', 'canvas', 'mindmap'];
const LONG_PRESS_MS = 180;
const DRAG_MOVE_THRESHOLD_PX = 6;

function getParentFolderPath(relativePath: string): string {
  const idx = relativePath.lastIndexOf('/');
  return idx >= 0 ? relativePath.slice(0, idx) : '';
}

function isValidDropTarget(sourcePath: string, targetFolderPath: string): boolean {
  if (!sourcePath) return false;
  if (sourcePath === targetFolderPath) return false;
  if (targetFolderPath && targetFolderPath.startsWith(`${sourcePath}/`)) return false;
  if (getParentFolderPath(sourcePath) === targetFolderPath) return false;
  return true;
}

export function VirtualizedFileTree({
  nodes,
  activePath,
  expandedFolders,
  documentIcons,
  sortMode = 'default',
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
  onTrashNode,
  onRevealInExplorer,
  onChangeIcon,
  renderIconPicker,
}: VirtualizedFileTreeProps) {
  const scrollRef = useRef<HTMLDivElement | null>(null);
  const pendingRenameRef = useRef<WorkspaceNode | null>(null);
  const suppressNextClickRef = useRef(false);
  const [renamingPath, setRenamingPath] = useState<string | null>(null);
  const [renameDraft, setRenameDraft] = useState('');
  const [iconMenuPath, setIconMenuPath] = useState<string | null>(null);
  const [dragOverPath, setDragOverPath] = useState<string | null>(null);
  const [draggingState, setDraggingState] = useState<PointerDragState | null>(null);

  const applyNodeIcon = (relativePath: string, nextIcon: string) => {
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
    setIconMenuPath(null);
  };

  const pressSessionRef = useRef<{
    node: WorkspaceNode;
    startX: number;
    startY: number;
    pointerId: number;
    activated: boolean;
    longPressTimer: number | null;
    hoverExpandTimer: number | null;
    hoverExpandPath: string | null;
    currentTarget: string | null;
  } | null>(null);

  const callbacksRef = useRef({
    expandedFolders,
    onToggleFolder,
    onMoveNode,
  });
  callbacksRef.current = {
    expandedFolders,
    onToggleFolder,
    onMoveNode,
  };

  const flatRows = useMemo<FlattenedRow[]>(() => {
    const out: FlattenedRow[] = [];
    const sortList = (list: WorkspaceNode[]): WorkspaceNode[] => {
      if (sortMode === 'default') return list;
      const copy = [...list];
      copy.sort((a, b) => {
        // 文件夹始终排在文档前面
        if (a.nodeType !== b.nodeType) {
          return a.nodeType === 'folder' ? -1 : 1;
        }
        switch (sortMode) {
          case 'name-asc':
            return a.name.localeCompare(b.name, 'zh-CN');
          case 'name-desc':
            return b.name.localeCompare(a.name, 'zh-CN');
          case 'updated-desc':
            return (b.updatedAtMs ?? 0) - (a.updatedAtMs ?? 0);
          case 'created-desc':
            return (b.createdAtMs ?? 0) - (a.createdAtMs ?? 0);
          default:
            return 0;
        }
      });
      return copy;
    };
    const walk = (list: WorkspaceNode[], depth: number, ancestorPaths: readonly string[]) => {
      // 同级内若存在「文档 X」与同名「文件夹 X」，将二者合并渲染为可展开的文档节点，
      // 既无需移动原文档（零断链风险），又避免目录树出现两个重复同名节点。
      const folderByName = new Map<string, WorkspaceNode>();
      const docNames = new Set<string>();
      for (const n of list) {
        if (n.nodeType === 'folder') folderByName.set(n.name, n);
        else docNames.add(n.name);
      }
      for (const node of sortList(list)) {
        if (node.nodeType === 'folder' && docNames.has(node.name)) {
          continue;
        }
        const pairedFolder =
          node.nodeType === 'document' ? folderByName.get(node.name) : undefined;
        const expandKey =
          node.nodeType === 'folder' ? node.relativePath : pairedFolder?.relativePath;
        const isExpanded = Boolean(expandKey && expandedFolders.has(expandKey));
        out.push({
          node,
          depth,
          expanded: isExpanded,
          ancestorPaths,
          pairedFolderPath: pairedFolder?.relativePath,
        });
        const childrenToWalk =
          node.nodeType === 'folder' ? node.children : pairedFolder?.children;
        if (isExpanded && expandKey && childrenToWalk && childrenToWalk.length > 0) {
          walk(childrenToWalk, depth + 1, [...ancestorPaths, expandKey]);
        }
      }
    };
    walk(nodes, 0, []);
    return out;
  }, [nodes, expandedFolders, sortMode]);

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

  const [, setAutoUntitledTick] = useState(0);
  useEffect(() => {
    const onAutoUntitledChange = () => setAutoUntitledTick((v) => v + 1);
    window.addEventListener(AUTO_UNTITLED_CHANGED_EVENT, onAutoUntitledChange);
    return () => window.removeEventListener(AUTO_UNTITLED_CHANGED_EVENT, onAutoUntitledChange);
  }, []);

  const commitRename = (node: WorkspaceNode) => {
    const trimmed = renameDraft.trim();
    setRenamingPath(null);
    if (trimmed && (trimmed !== node.name || isAutoUntitledPath(node.relativePath))) {
      onRenameNode(node, trimmed);
    }
  };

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

    const resolveDropTargetAtPoint = (clientX: number, clientY: number, sourcePath: string): string | null => {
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
        const rowType = rowEl.dataset.treeNodeType ?? 'file';
        if (!rowPath) continue;
        if (rowType === 'folder') {
          if (rowPath === sourcePath || rowPath.startsWith(`${sourcePath}/`)) {
            return null;
          }
          return rowPath;
        }
        // 拖到某个文档上时，默认落入该文档所在的目录（顶层文档则为根目录）
        const parent = getParentFolderPath(rowPath);
        return parent || '__root__';
      }

      return '__root__';
    };

    const finishSession = (shouldDrop: boolean) => {
      const s = pressSessionRef.current;
      if (!s) return;
      clearSessionTimers();
      const wasActivated = s.activated;
      const sourcePath = s.node.relativePath;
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

      setDraggingState(null);
      setDragOverPath(null);

      if (shouldDrop && wasActivated && target !== null) {
        const targetFolder = target === '__root__' ? '' : target;
        if (isValidDropTarget(sourcePath, targetFolder)) {
          callbacksRef.current.onMoveNode(sourcePath, targetFolder);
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
        } else {
          return;
        }
      }

      const nextTarget = resolveDropTargetAtPoint(e.clientX, e.clientY, s.node.relativePath);
      s.currentTarget = nextTarget;
      setDraggingState({ node: s.node, x: e.clientX, y: e.clientY });
      setDragOverPath(nextTarget);

      // 悬停在未展开文件夹上 500ms 自动展开，方便拖入深层目录
      if (
        nextTarget &&
        nextTarget !== '__root__' &&
        !callbacksRef.current.expandedFolders.has(nextTarget)
      ) {
        if (s.hoverExpandPath !== nextTarget) {
          if (s.hoverExpandTimer !== null) {
            window.clearTimeout(s.hoverExpandTimer);
          }
          s.hoverExpandPath = nextTarget;
          s.hoverExpandTimer = window.setTimeout(() => {
            callbacksRef.current.onToggleFolder(nextTarget);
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

    const onPointerUp = () => finishSession(true);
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

  const handleRowPointerDown = (e: React.PointerEvent<HTMLDivElement>, node: WorkspaceNode) => {
    if (e.button !== 0 || renamingPath === node.relativePath) return;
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
      setDraggingState({ node: s.node, x: startX, y: startY });
    }, LONG_PRESS_MS);

    pressSessionRef.current = {
      node,
      startX,
      startY,
      pointerId: e.pointerId,
      activated: false,
      longPressTimer: timer,
      hoverExpandTimer: null,
      hoverExpandPath: null,
      currentTarget: null,
    };
  };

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

  const renderBatchContextMenu = (targetPaths: string[]) => {
    const hasTargets = targetPaths.length > 0;
    const isInvalidFolderTarget = (folderPath: string) =>
      targetPaths.some(
        (p) => folderPath === p || folderPath.startsWith(`${p}/`)
      );
    const validFolders = allFolders.filter((f) => !isInvalidFolderTarget(f.path));

    return (
      <>
        <div className="px-2 py-1 text-[11px] font-medium text-[var(--fg-muted)]">
          已选 {selectedPaths?.size ?? 0} 项
        </div>
        <ContextMenuSeparator />
        {onBatchMovePaths && (
          <ContextMenuSub>
            <ContextMenuSubTrigger disabled={!hasTargets}>
              <FolderInput className="h-3.5 w-3.5 text-[var(--sidebar-icon)]" />
              <span className="flex-1">移动到</span>
              <ChevronRight className="h-3.5 w-3.5 text-[var(--fg-muted)]" />
            </ContextMenuSubTrigger>
            <ContextMenuSubContent className="sedge-scroll max-h-64 overflow-y-auto">
              <ContextMenuItem
                onSelect={() => onBatchMovePaths(targetPaths, '')}
              >
                <FolderNodeIcon expanded={false} className="h-3.5 w-3.5 text-[var(--sidebar-icon)]" />
                <span>根目录</span>
              </ContextMenuItem>
              {validFolders.length > 0 && <ContextMenuSeparator />}
              {validFolders.map((folder) => (
                <ContextMenuItem
                  key={folder.path}
                  onSelect={() => onBatchMovePaths(targetPaths, folder.path)}
                  style={{ paddingLeft: `${8 + folder.depth * 12}px` }}
                >
                  <FolderNodeIcon expanded={false} className="h-3.5 w-3.5 text-[var(--sidebar-icon)]" />
                  <span className="truncate">{folder.name}</span>
                </ContextMenuItem>
              ))}
            </ContextMenuSubContent>
          </ContextMenuSub>
        )}
        {onBatchTrashPaths && (
          <ContextMenuItem
            danger
            disabled={!hasTargets}
            onSelect={() => onBatchTrashPaths(targetPaths)}
          >
            <Trash2 className="h-3.5 w-3.5" />
            <span>移入回收站{hasTargets ? `（${targetPaths.length}）` : ''}</span>
          </ContextMenuItem>
        )}
        <ContextMenuSeparator />
        {onSelectAllPaths && (
          <ContextMenuItem onSelect={onSelectAllPaths}>
            <CheckSquare className="h-3.5 w-3.5 text-[var(--sidebar-icon)]" />
            <span>全选</span>
          </ContextMenuItem>
        )}
        {onClearSelectedPaths && (selectedPaths?.size ?? 0) > 0 && (
          <ContextMenuItem onSelect={onClearSelectedPaths}>
            <Square className="h-3.5 w-3.5 text-[var(--sidebar-icon)]" />
            <span>取消全选</span>
          </ContextMenuItem>
        )}
        {onExitBatchMode && (
          <>
            <ContextMenuSeparator />
            <ContextMenuItem onSelect={onExitBatchMode}>
              <X className="h-3.5 w-3.5 text-[var(--sidebar-icon)]" />
              <span>退出批量管理</span>
            </ContextMenuItem>
          </>
        )}
      </>
    );
  };

  const dragTargetHint = useMemo(() => {
    if (!draggingState || !dragOverPath) return null;
    const targetFolder = dragOverPath === '__root__' ? '' : dragOverPath;
    if (!isValidDropTarget(draggingState.node.relativePath, targetFolder)) return null;
    if (!targetFolder) return '移至根目录';
    const folderName = targetFolder.split('/').pop() ?? targetFolder;
    return `移至「${folderName}」`;
  }, [draggingState, dragOverPath]);

  return (
    <ContextMenu>
      <ContextMenuTrigger asChild>
        <div
          ref={scrollRef}
          role="tree"
          aria-label="工作空间文档树"
          tabIndex={0}
          onKeyDown={(e) => {
            if (renamingPath || e.nativeEvent.isComposing || flatRows.length === 0) return;
            const target = e.target as HTMLElement | null;
            if (target?.tagName === 'INPUT' || target?.tagName === 'TEXTAREA') return;

            const currentIndex = activePath
              ? flatRows.findIndex((r) => r.node.relativePath === activePath)
              : -1;
            const currentRow = currentIndex >= 0 ? flatRows[currentIndex] : undefined;

            if (e.key === 'ArrowDown') {
              e.preventDefault();
              const nextIdx = Math.min(currentIndex + 1, flatRows.length - 1);
              const nextRow = flatRows[nextIdx];
              if (!nextRow) return;
              rowVirtualizer.scrollToIndex(nextIdx, { align: 'auto' });
              if (nextRow.node.nodeType !== 'folder') {
                onOpenDocument(nextRow.node);
              }
            } else if (e.key === 'ArrowUp') {
              e.preventDefault();
              const prevIdx = currentIndex <= 0 ? 0 : currentIndex - 1;
              const prevRow = flatRows[prevIdx];
              if (!prevRow) return;
              rowVirtualizer.scrollToIndex(prevIdx, { align: 'auto' });
              if (prevRow.node.nodeType !== 'folder') {
                onOpenDocument(prevRow.node);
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
          className={cn(
            'sedge-scroll sedge-sidebar-tree-mask flex-1 overflow-y-auto px-2 pt-1.5 pb-20 outline-none',
            dragOverPath === '__root__' && 'bg-[var(--accent-soft)]/50'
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
              const { node, depth, expanded, ancestorPaths, pairedFolderPath } = row;
              const nextRow = flatRows[virtualRow.index + 1];
              const isActive = activePath === node.relativePath;
              const isRenaming = renamingPath === node.relativePath;
              const isFolder = node.nodeType === 'folder';
              const hasExpandToggle = isFolder || Boolean(pairedFolderPath);
              const expandTargetPath = isFolder ? node.relativePath : pairedFolderPath;
              const isDraggingSelf = draggingState?.node.relativePath === node.relativePath;
              const targetFolderForNew = isFolder
                ? node.relativePath
                : node.relativePath.includes('/')
                  ? node.relativePath.slice(0, node.relativePath.lastIndexOf('/'))
                  : '';

              return (
                <div
                  key={node.relativePath}
                  style={{
                    position: 'absolute',
                    top: 0,
                    left: 0,
                    width: '100%',
                    height: `${virtualRow.size}px`,
                    transform: `translateY(${virtualRow.start}px)`,
                  }}
                >
                  {showIndentGuides && ancestorPaths.length > 0 && (
                    <div
                      aria-hidden="true"
                      className="pointer-events-none absolute inset-0 z-10"
                    >
                      {ancestorPaths.map((_, level) => {
                        const continuesBelow = Boolean(nextRow && nextRow.depth > level);
                        return (
                          <span
                            key={level}
                            style={{
                              left: `${16 + level * 14}px`,
                              top: 0,
                              bottom: continuesBelow ? 0 : 4,
                            }}
                            className="absolute w-px bg-[var(--tree-guide-color)]"
                          />
                        );
                      })}
                    </div>
                  )}
                  <ContextMenu>
                    <ContextMenuTrigger asChild>
                      <div
                        role="treeitem"
                        aria-level={depth + 1}
                        aria-selected={isActive}
                        aria-expanded={hasExpandToggle ? expanded : undefined}
                        data-tree-node-path={node.relativePath}
                        data-tree-node-type={node.nodeType}
                        onPointerDown={(e) => {
                          if (batchMode) return;
                          handleRowPointerDown(e, node);
                        }}
                        onMouseDown={(e) => {
                          if (e.button === 1) {
                            e.preventDefault();
                          }
                        }}
                        onAuxClick={(e) => {
                          if (isRenaming || batchMode) return;
                          if (e.button === 1) {
                            e.preventDefault();
                            if (isFolder) {
                              onSelectFolder?.(node.relativePath, { preview: false });
                            } else {
                              onOpenDocument(node, { preview: false });
                            }
                          }
                        }}
                        onClick={(e) => {
                          if (isRenaming || suppressNextClickRef.current) return;
                          if (batchMode) {
                            onToggleSelectPath?.(node.relativePath);
                            return;
                          }
                          if (isFolder) {
                            const openAsPinned = e.ctrlKey || e.metaKey;
                            onSelectFolder?.(node.relativePath, { preview: !openAsPinned });
                            if (!openAsPinned) {
                              onToggleFolder(node.relativePath);
                            }
                          } else {
                            // Ctrl/Cmd+单击直接打开为固定标签，普通单击在预览标签中打开
                            const openAsPinned = e.ctrlKey || e.metaKey;
                            onOpenDocument(node, { preview: !openAsPinned });
                          }
                        }}
                        onDoubleClick={() => {
                          if (isRenaming || batchMode) return;
                          if (isFolder) {
                            onSelectFolder?.(node.relativePath, { preview: false });
                          } else {
                            onOpenDocument(node, { preview: false });
                          }
                        }}
                        style={{ paddingLeft: `${8 + depth * 14}px`, height: `${Math.max(28, rowHeight - 2)}px` }}
                        className={cn(
                          'group flex cursor-pointer items-center gap-1.5 rounded-md pr-2 text-sm transition-colors duration-75 select-none',
                          batchMode && selectedPaths?.has(node.relativePath)
                            ? 'bg-[var(--accent-soft)] font-medium text-[var(--fg-primary)]'
                            : isActive
                              ? 'bg-[var(--bg-active)] font-medium text-[var(--fg-primary)]'
                              : 'text-[var(--fg-secondary)] hover:bg-[var(--bg-hover)] hover:text-[var(--fg-primary)] has-[[data-state=open]]:bg-[var(--bg-hover)] has-[[data-state=open]]:text-[var(--fg-primary)]',
                          isDraggingSelf && 'opacity-45',
                          dragOverPath === node.relativePath &&
                            isFolder &&
                            'ring-1 ring-[var(--accent)] bg-[var(--accent-soft)]'
                        )}
                      >
                        {batchMode && (
                          <span
                            className={cn(
                              'flex h-3.5 w-3.5 shrink-0 items-center justify-center rounded-[4px] border transition-colors',
                              selectedPaths?.has(node.relativePath)
                                ? 'border-[var(--accent)] bg-[var(--accent)] text-[var(--accent-fg)]'
                                : 'border-[var(--border-strong)] bg-transparent'
                            )}
                          >
                            {selectedPaths?.has(node.relativePath) && <Check className="h-2.5 w-2.5" />}
                          </span>
                        )}
                        {hasExpandToggle && expandTargetPath ? (
                          <button
                            type="button"
                            onPointerDown={(e) => e.stopPropagation()}
                            onClick={(e) => {
                              e.stopPropagation();
                              onToggleFolder(expandTargetPath);
                            }}
                            title={expanded ? '收起子文档' : '展开子文档'}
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
                          <FolderNodeIcon
                            expanded={expanded}
                            className="text-[var(--sidebar-icon)]"
                          />
                        ) : batchMode ? (
                          documentIcons?.[node.relativePath] ? (
                            <span className="inline-flex h-4 w-4 shrink-0 items-center justify-center text-[14px] leading-none">
                              {documentIcons[node.relativePath]}
                            </span>
                          ) : node.contentKind ? (
                            <ContentKindIcon
                              kind={node.contentKind}
                              className="text-[var(--sidebar-icon)]"
                            />
                          ) : null
                        ) : renderIconPicker ? (
                          <DropdownMenu
                            open={iconMenuPath === node.relativePath}
                            onOpenChange={(nextOpen) => {
                              setIconMenuPath(nextOpen ? node.relativePath : null);
                            }}
                          >
                            <DropdownMenuTrigger asChild>
                              <button
                                type="button"
                                title="点击修改图标"
                                aria-label="修改文件图标"
                                onPointerDown={(e) => e.stopPropagation()}
                                onClick={(e) => e.stopPropagation()}
                                className="-mx-0.5 flex h-5 w-5 shrink-0 cursor-pointer items-center justify-center rounded outline-none transition-colors hover:bg-[var(--bg-active)] focus-visible:ring-1 focus-visible:ring-[var(--accent)]"
                              >
                                {documentIcons?.[node.relativePath] ? (
                                  <span className="inline-flex h-4 w-4 items-center justify-center text-[14px] leading-none">
                                    {documentIcons[node.relativePath]}
                                  </span>
                                ) : node.contentKind ? (
                                  <ContentKindIcon
                                    kind={node.contentKind}
                                    className="text-[var(--sidebar-icon)]"
                                  />
                                ) : null}
                              </button>
                            </DropdownMenuTrigger>
                            <DropdownMenuContent
                              align="start"
                              sideOffset={6}
                              onCloseAutoFocus={(e) => e.preventDefault()}
                              onClick={(e) => e.stopPropagation()}
                              onPointerDown={(e) => e.stopPropagation()}
                              className="w-auto overflow-hidden p-0"
                            >
                              {renderIconPicker({
                                selectedIcon: documentIcons?.[node.relativePath] ?? '',
                                onSelect: (emoji) => applyNodeIcon(node.relativePath, emoji),
                                onRemove: () => applyNodeIcon(node.relativePath, ''),
                              })}
                            </DropdownMenuContent>
                          </DropdownMenu>
                        ) : documentIcons?.[node.relativePath] ? (
                          <span className="inline-flex h-4 w-4 shrink-0 items-center justify-center text-[14px] leading-none">
                            {documentIcons[node.relativePath]}
                          </span>
                        ) : node.contentKind ? (
                          <ContentKindIcon
                            kind={node.contentKind}
                            className="text-[var(--sidebar-icon)]"
                          />
                        ) : null}

                        {isRenaming ? (
                          <input
                            autoFocus
                            onFocus={(e) => e.currentTarget.select()}
                            value={renameDraft}
                            onChange={(e) => setRenameDraft(e.target.value)}
                            onBlur={() => commitRename(node)}
                            onKeyDown={(e) => {
                              if (e.key === 'Enter') commitRename(node);
                              if (e.key === 'Escape') setRenamingPath(null);
                            }}
                            onClick={(e) => e.stopPropagation()}
                            className="h-6 min-w-0 flex-1 rounded border border-[var(--accent)] bg-[var(--bg-surface)] px-1.5 text-sm text-[var(--fg-primary)] outline-none"
                          />
                        ) : (
                          <span className="min-w-0 flex-1 truncate">
                            {formatAutoUntitledDisplayName(node.name, node.relativePath)}
                          </span>
                        )}

                        {!isRenaming && isFolder && (
                          <div className="hidden shrink-0 items-center gap-0.5 group-hover:flex has-[[data-state=open]]:flex">
                            <DropdownMenu>
                              <DropdownMenuTrigger asChild>
                                <button
                                  type="button"
                                  title="更多操作"
                                  aria-label="文件夹更多操作"
                                  onPointerDown={(e) => e.stopPropagation()}
                                  onClick={(e) => e.stopPropagation()}
                                  className="pointer-events-none flex h-6 w-6 items-center justify-center rounded-md text-[var(--sidebar-icon)] opacity-0 outline-none transition-colors hover:bg-[var(--bg-elevated)] active:bg-[var(--bg-elevated)] focus-visible:ring-1 focus-visible:ring-[var(--accent)] group-hover:pointer-events-auto group-hover:opacity-100 data-[state=open]:pointer-events-auto data-[state=open]:bg-[var(--bg-elevated)] data-[state=open]:opacity-100 cursor-pointer"
                                >
                                  <MoreHorizontal className="h-4 w-4" strokeWidth={1.75} />
                                </button>
                              </DropdownMenuTrigger>
                              <DropdownMenuContent
                                align="start"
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
                              >
                                <DropdownMenuItem
                                  onSelect={() => {
                                    pendingRenameRef.current = node;
                                  }}
                                >
                                  <Pencil className="h-4 w-4 shrink-0 text-[var(--sidebar-icon)]" />
                                  <span>重命名</span>
                                </DropdownMenuItem>
                                {onRevealInExplorer && (
                                  <DropdownMenuItem
                                    onSelect={() => onRevealInExplorer(node.relativePath)}
                                  >
                                    <FolderOpen className="h-4 w-4 shrink-0 text-[var(--sidebar-icon)]" />
                                    <span>在资源管理器中显示</span>
                                  </DropdownMenuItem>
                                )}
                                <DropdownMenuSeparator />
                                <DropdownMenuItem
                                  danger
                                  onSelect={() => onTrashNode(node)}
                                >
                                  <Trash2 className="h-4 w-4 shrink-0" />
                                  <span>移入回收站</span>
                                </DropdownMenuItem>
                              </DropdownMenuContent>
                            </DropdownMenu>

                            <DropdownMenu>
                              <DropdownMenuTrigger asChild>
                                <button
                                  type="button"
                                  title="在此目录新建内容"
                                  onPointerDown={(e) => e.stopPropagation()}
                                  onClick={(e) => e.stopPropagation()}
                                  className="pointer-events-none flex h-6 w-6 items-center justify-center rounded-md text-[var(--sidebar-icon)] opacity-0 outline-none transition-colors hover:bg-[var(--bg-elevated)] active:bg-[var(--bg-elevated)] focus-visible:ring-1 focus-visible:ring-[var(--accent)] group-hover:pointer-events-auto group-hover:opacity-100 data-[state=open]:pointer-events-auto data-[state=open]:bg-[var(--bg-elevated)] data-[state=open]:opacity-100 cursor-pointer"
                                >
                                  <Plus className="h-4 w-4" strokeWidth={1.75} />
                                </button>
                              </DropdownMenuTrigger>
                              <DropdownMenuContent
                                align="start"
                                onCloseAutoFocus={(e) => e.preventDefault()}
                                onClick={(e) => e.stopPropagation()}
                              >
                                {ALL_KINDS.map((kind) => (
                                  <DropdownMenuItem
                                    key={kind}
                                    onSelect={() => onCreateDocument(node.relativePath, kind)}
                                  >
                                    <ContentKindIcon kind={kind} className="h-4 w-4 shrink-0 text-[var(--sidebar-icon)]" />
                                    <span>{CONTENT_KIND_META[kind].label}</span>
                                  </DropdownMenuItem>
                                ))}
                                <DropdownMenuItem
                                  onSelect={() => onCreateFolder(node.relativePath)}
                                >
                                  <FolderPlus className="h-4 w-4 shrink-0 text-[var(--sidebar-icon)]" />
                                  <span>文件夹</span>
                                </DropdownMenuItem>
                                {onImportIntoFolder && (
                                  <>
                                    <DropdownMenuSeparator />
                                    <DropdownMenuSub>
                                      <DropdownMenuSubTrigger className="justify-between">
                                        <span className="flex items-center gap-2">
                                          <Import className="h-4 w-4 shrink-0 text-[var(--sidebar-icon)]" />
                                          <span>导入</span>
                                        </span>
                                        <ChevronRight className="h-3.5 w-3.5 shrink-0 text-[var(--fg-muted)]" />
                                      </DropdownMenuSubTrigger>
                                      <DropdownMenuSubContent>
                                        <DropdownMenuItem
                                          onSelect={() => onImportIntoFolder(node.relativePath, 'markdown')}
                                        >
                                          <FileText className="h-4 w-4 shrink-0 text-[var(--sidebar-icon)]" />
                                          <span>导入 Markdown 文件</span>
                                        </DropdownMenuItem>
                                        <DropdownMenuItem
                                          onSelect={() => onImportIntoFolder(node.relativePath, 'folder')}
                                        >
                                          <FolderOpen className="h-4 w-4 shrink-0 text-[var(--sidebar-icon)]" />
                                          <span>导入文件夹</span>
                                        </DropdownMenuItem>
                                        <DropdownMenuItem
                                          onSelect={() => onImportIntoFolder(node.relativePath, 'xml')}
                                        >
                                          <FileCode2 className="h-4 w-4 shrink-0 text-[var(--sidebar-icon)]" />
                                          <span>导入 XML</span>
                                        </DropdownMenuItem>
                                        <DropdownMenuItem
                                          onSelect={() => onImportIntoFolder(node.relativePath, 'json')}
                                        >
                                          <FileJson className="h-4 w-4 shrink-0 text-[var(--sidebar-icon)]" />
                                          <span>导入 JSON</span>
                                        </DropdownMenuItem>
                                        <DropdownMenuItem
                                          onSelect={() => onImportIntoFolder(node.relativePath, 'csv')}
                                        >
                                          <FileSpreadsheet className="h-4 w-4 shrink-0 text-[var(--sidebar-icon)]" />
                                          <span>导入 CSV 新建数据库</span>
                                        </DropdownMenuItem>
                                      </DropdownMenuSubContent>
                                    </DropdownMenuSub>
                                  </>
                                )}
                              </DropdownMenuContent>
                            </DropdownMenu>
                          </div>
                        )}
                      </div>
                    </ContextMenuTrigger>

                    <ContextMenuContent
                      onCloseAutoFocus={(e) => {
                        const target = pendingRenameRef.current;
                        if (target) {
                          e.preventDefault();
                          pendingRenameRef.current = null;
                          setRenamingPath(target.relativePath);
                          setRenameDraft(
                            formatAutoUntitledDisplayName(target.name, target.relativePath)
                          );
                        }
                      }}
                    >
                      {batchMode ? (
                        renderBatchContextMenu(
                          selectedPaths?.has(node.relativePath)
                            ? Array.from(selectedPaths)
                            : [node.relativePath]
                        )
                      ) : (
                        <>
                      {!isFolder && (
                        <>
                          <ContextMenuItem onSelect={() => onOpenSplitDocument(node)}>
                            <Columns2 className="h-3.5 w-3.5 text-[var(--sidebar-icon)]" />
                            向右分屏打开
                          </ContextMenuItem>
                          {onCreateSubDocument && (
                            <ContextMenuSub>
                              <ContextMenuSubTrigger>
                                <FilePlus className="h-3.5 w-3.5 text-[var(--sidebar-icon)]" />
                                <span className="flex-1">新建子文档</span>
                                <ChevronRight className="h-3.5 w-3.5 text-[var(--fg-muted)]" />
                              </ContextMenuSubTrigger>
                              <ContextMenuSubContent>
                                {ALL_KINDS.map((kind) => (
                                  <ContextMenuItem
                                    key={kind}
                                    onSelect={() => onCreateSubDocument(node, kind)}
                                  >
                                    <ContentKindIcon kind={kind} className="h-4 w-4 text-[var(--sidebar-icon)]" />
                                    <span>{CONTENT_KIND_META[kind].label}</span>
                                  </ContextMenuItem>
                                ))}
                              </ContextMenuSubContent>
                            </ContextMenuSub>
                          )}
                          <ContextMenuSeparator />
                        </>
                      )}
                      {ALL_KINDS.map((kind) => (
                        <ContextMenuItem
                          key={kind}
                          onSelect={() => onCreateDocument(targetFolderForNew, kind)}
                        >
                          <ContentKindIcon kind={kind} className="h-4 w-4 text-[var(--sidebar-icon)]" />
                          新建{CONTENT_KIND_META[kind].shortLabel}
                        </ContextMenuItem>
                      ))}
                      <ContextMenuItem onSelect={() => onCreateFolder(targetFolderForNew)}>
                        <FolderPlus className="h-4 w-4 text-[var(--sidebar-icon)]" />
                        新建子文件夹
                      </ContextMenuItem>
                      <ContextMenuSeparator />
                      {onRevealInExplorer && (
                        <ContextMenuItem onSelect={() => onRevealInExplorer(node.relativePath)}>
                          <FolderOpen className="h-3.5 w-3.5 text-[var(--sidebar-icon)]" />
                          在资源管理器中显示
                        </ContextMenuItem>
                      )}
                      <ContextMenuItem
                        onSelect={() => {
                          pendingRenameRef.current = node;
                        }}
                      >
                        <Pencil className="h-3.5 w-3.5 text-[var(--sidebar-icon)]" />
                        重命名
                      </ContextMenuItem>
                      <ContextMenuItem danger onSelect={() => onTrashNode(node)}>
                        <Trash2 className="h-3.5 w-3.5" />
                        移入回收站
                      </ContextMenuItem>
                        </>
                      )}
                    </ContextMenuContent>
                  </ContextMenu>
                </div>
              );
            })}
          </div>

          {/* 长按拖动时的悬浮预览卡片 */}
          {draggingState && (
            <div
              style={{
                left: `${draggingState.x + 14}px`,
                top: `${draggingState.y + 12}px`,
              }}
              className="pointer-events-none fixed z-50 flex max-w-[240px] items-center gap-1.5 rounded-lg border border-[var(--border-default)] bg-[var(--bg-elevated)]/95 px-2.5 py-1.5 text-xs text-[var(--fg-primary)] shadow-[var(--shadow-xl)] backdrop-blur-md"
            >
              {draggingState.node.nodeType === 'folder' ? (
                <FolderNodeIcon expanded={false} className="h-3.5 w-3.5 shrink-0 text-[var(--sidebar-icon)]" />
              ) : documentIcons?.[draggingState.node.relativePath] ? (
                <span className="inline-flex h-3.5 w-3.5 shrink-0 items-center justify-center text-[13px] leading-none">
                  {documentIcons[draggingState.node.relativePath]}
                </span>
              ) : draggingState.node.contentKind ? (
                <ContentKindIcon
                  kind={draggingState.node.contentKind}
                  className="h-3.5 w-3.5 shrink-0 text-[var(--sidebar-icon)]"
                />
              ) : null}
              <span className="truncate font-medium">{draggingState.node.name}</span>
              {dragTargetHint && (
                <span className="shrink-0 rounded bg-[var(--accent-soft)] px-1.5 py-0.5 text-[10.5px] font-medium text-[var(--accent)]">
                  {dragTargetHint}
                </span>
              )}
            </div>
          )}
        </div>
      </ContextMenuTrigger>

      <ContextMenuContent>
        {batchMode ? (
          renderBatchContextMenu(Array.from(selectedPaths ?? []))
        ) : (
          <>
        {ALL_KINDS.map((kind) => (
          <ContextMenuItem key={kind} onSelect={() => onCreateDocument('', kind)}>
            <ContentKindIcon kind={kind} className="h-4 w-4 text-[var(--sidebar-icon)]" />
            新建{CONTENT_KIND_META[kind].label}
          </ContextMenuItem>
        ))}
        <ContextMenuSeparator />
        <ContextMenuItem onSelect={() => onCreateFolder('')}>
          <FolderPlus className="h-4 w-4 text-[var(--sidebar-icon)]" />
          新建根文件夹
        </ContextMenuItem>
        {onRevealInExplorer && (
          <>
            <ContextMenuSeparator />
            <ContextMenuItem onSelect={() => onRevealInExplorer('')}>
              <FolderOpen className="h-3.5 w-3.5 text-[var(--sidebar-icon)]" />
              在资源管理器中显示
            </ContextMenuItem>
          </>
        )}
          </>
        )}
      </ContextMenuContent>
    </ContextMenu>
  );
}
