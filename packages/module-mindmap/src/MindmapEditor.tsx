import React, { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import {
  Background,
  BackgroundVariant,
  Controls,
  Handle,
  MiniMap,
  Position,
  ReactFlow,
  ReactFlowProvider,
  useReactFlow,
  type Edge,
  type Node,
  type NodeProps,
} from '@xyflow/react';
import '@xyflow/react/dist/style.css';
import {
  Download,
  FileText,
  GitBranch,
  Keyboard,
  Link2,
  Lock,
  Network,
  Palette,
  Plus,
  Redo2,
  StickyNote,
  Trash2,
  Undo2,
  Upload,
  Workflow,
  X,
} from 'lucide-react';
import { MindmapHistoryStack } from './history';
import {
  markdownOutlineToMindmap,
  mindmapToMarkdownOutline,
  mindmapToOpml,
  opmlToMindmap,
} from './io';
import { computeMindmapLayout, findDirectionalNeighbor, type LayoutedMindmapNode } from './layout';
import {
  MINDMAP_COLOR_PRESETS,
  addChildNode,
  addSiblingNode,
  countHiddenDescendants,
  deleteSubtree,
  findParentId,
  getMindmapColorPreset,
  isDescendantOf,
  parseMindmapDocument,
  reparentNode,
  serializeMindmapDocument,
  toggleCollapse,
  updateNode,
} from './model';
import type { MindmapDocumentV1, MindmapLayoutType } from './types';

export interface MindmapDocSuggestion {
  readonly relativePath: string;
  readonly title: string;
}

export interface MindmapEditorProps {
  readonly relativePath: string;
  readonly rawContent: string;
  readonly contentRevision: number;
  readonly colorScheme: 'light' | 'dark';
  readonly linkSuggestions?: readonly MindmapDocSuggestion[];
  readonly onChange: (nextJson: string) => void;
  readonly onOpenLink?: (targetPath: string) => void;
  /** 宿主提供自定义导出保存（如桌面端走原生保存对话框）；未提供时回退为浏览器下载 */
  readonly onSaveExport?: (payload: {
    readonly fileName: string;
    readonly ext: 'opml' | 'md';
    readonly content: string;
  }) => Promise<void> | void;
}

interface CustomNodeData extends Record<string, unknown> {
  layoutNode: LayoutedMindmapNode;
  isRoot: boolean;
  isSelected: boolean;
  isEditing: boolean;
  isDropTarget: boolean;
  dropZone?: 'before' | 'child' | 'after';
  hiddenCount: number;
  rootBg: string;
  rootFg: string;
  isDark: boolean;
  layoutMode: MindmapLayoutType;
  onStartEdit: (id: string) => void;
  onCommitEdit: (id: string, text: string) => void;
  onCancelEdit: () => void;
  onToggleCollapse: (id: string) => void;
  onOpenDocLink?: (targetPath: string) => void;
}

const MindmapNodeCard: React.FC<NodeProps<Node<CustomNodeData>>> = React.memo(({ data }) => {
  const {
    layoutNode,
    isRoot,
    isSelected,
    isEditing,
    isDropTarget,
    dropZone,
    hiddenCount,
    rootBg,
    rootFg,
    isDark,
    layoutMode,
    onStartEdit,
    onCommitEdit,
    onCancelEdit,
    onToggleCollapse,
    onOpenDocLink,
  } = data;

  const { node, branchColor, depth, side } = layoutNode;
  const [draft, setDraft] = useState(node.text);
  const inputRef = useRef<HTMLTextAreaElement | null>(null);

  useEffect(() => {
    if (isEditing) {
      setDraft(node.text);
      requestAnimationFrame(() => {
        inputRef.current?.focus();
        inputRef.current?.select();
      });
    }
  }, [isEditing, node.text]);

  const targetPos =
    layoutMode === 'org-down'
      ? Position.Top
      : side === 'left'
        ? Position.Right
        : Position.Left;
  const sourcePos =
    layoutMode === 'org-down'
      ? Position.Bottom
      : side === 'left'
        ? Position.Left
        : Position.Right;

  return (
    <div
      onDoubleClick={(e) => {
        e.stopPropagation();
        onStartEdit(node.id);
      }}
      style={{
        minWidth: `${layoutNode.width}px`,
        maxWidth: '280px',
        backgroundColor: isRoot
          ? rootBg
          : isDark
            ? '#1E293B'
            : depth === 1
              ? '#FFFFFF'
              : '#F8FAFC',
        color: isRoot ? rootFg : isDark ? '#F1F5F9' : '#0F172A',
        borderColor: isDropTarget
          ? '#10B981'
          : isSelected
            ? '#2563EB'
            : isRoot
              ? rootBg
              : branchColor,
      }}
      className={`group relative rounded-xl border px-3.5 py-2 transition-shadow ${
        isRoot
          ? 'font-semibold shadow-md text-[15px]'
          : depth === 1
            ? 'font-medium shadow-sm text-[13.5px]'
            : 'text-[13px]'
      } ${isSelected ? 'ring-2 ring-blue-500/40' : ''} ${
        isDropTarget && dropZone === 'child' ? 'ring-2 ring-emerald-500 scale-[1.03]' : ''
      }`}
    >
      {isDropTarget && dropZone === 'before' && (
        <div className="pointer-events-none absolute -top-1.5 left-1 right-1 h-0.5 rounded-full bg-blue-500 shadow-[0_0_4px_rgba(59,130,246,0.7)]" />
      )}
      {isDropTarget && dropZone === 'after' && (
        <div className="pointer-events-none absolute -bottom-1.5 left-1 right-1 h-0.5 rounded-full bg-blue-500 shadow-[0_0_4px_rgba(59,130,246,0.7)]" />
      )}
      <Handle type="target" position={targetPos} className="!opacity-0 !w-1 !h-1" />
      {layoutMode === 'balanced' && isRoot ? (
        <>
          <Handle id="right" type="source" position={Position.Right} className="!opacity-0 !w-1 !h-1" />
          <Handle id="left" type="source" position={Position.Left} className="!opacity-0 !w-1 !h-1" />
        </>
      ) : (
        <Handle type="source" position={sourcePos} className="!opacity-0 !w-1 !h-1" />
      )}

      {isEditing ? (
        <textarea
          ref={inputRef}
          value={draft}
          rows={Math.max(1, draft.split('\n').length)}
          onChange={(e) => setDraft(e.target.value)}
          onBlur={() => onCommitEdit(node.id, draft)}
          onKeyDown={(e) => {
            e.stopPropagation();
            if (e.nativeEvent.isComposing || e.keyCode === 229) return;
            if (e.key === 'Enter' && !e.shiftKey) {
              e.preventDefault();
              onCommitEdit(node.id, draft);
            } else if (e.key === 'Escape') {
              e.preventDefault();
              onCancelEdit();
            }
          }}
          className="selectable-text w-full resize-none bg-transparent text-inherit outline-none leading-snug"
        />
      ) : (
        <div className="whitespace-pre-wrap break-words leading-snug">{node.text || '空节点'}</div>
      )}

      {/* 备注与关联文档徽标 */}
      {(node.note || node.docLink) && !isEditing && (
        <div className="mt-1.5 flex flex-wrap items-center gap-1.5 text-[11px] opacity-80">
          {node.note && (
            <span
              title={node.note}
              className="inline-flex items-center gap-0.5 rounded bg-black/10 px-1.5 py-0.5"
            >
              <StickyNote className="h-2.5 w-2.5" />
              备注
            </span>
          )}
          {node.docLink && (
            <button
              type="button"
              onClick={(e) => {
                e.stopPropagation();
                onOpenDocLink?.(node.docLink!);
              }}
              title={`打开关联文档：${node.docLink}`}
              className="inline-flex items-center gap-0.5 rounded bg-blue-500/15 px-1.5 py-0.5 text-blue-600 dark:text-blue-300 hover:underline"
            >
              <Link2 className="h-2.5 w-2.5" />
              文档
            </button>
          )}
        </div>
      )}

      {/* 分支折叠/展开徽标 */}
      {node.childrenIds.length > 0 && (
        <button
          type="button"
          onClick={(e) => {
            e.stopPropagation();
            onToggleCollapse(node.id);
          }}
          title={node.collapsed ? '展开分支 (Ctrl+/)' : '折叠分支 (Ctrl+/)'}
          style={{
            borderColor: branchColor,
          }}
          className={`absolute flex h-5 min-w-5 items-center justify-center rounded-full border bg-[var(--bg-surface)] px-1 text-[10px] font-semibold text-[var(--fg-secondary)] shadow-sm transition-opacity ${
            node.collapsed ? 'opacity-100' : 'opacity-0 group-hover:opacity-100'
          } ${
            layoutMode === 'org-down'
              ? '-bottom-3 left-1/2 -translate-x-1/2'
              : side === 'left'
                ? '-left-3 top-1/2 -translate-y-1/2'
                : '-right-3 top-1/2 -translate-y-1/2'
          }`}
        >
          {node.collapsed ? `+${hiddenCount}` : '−'}
        </button>
      )}
    </div>
  );
});
MindmapNodeCard.displayName = 'MindmapNodeCard';

const NODE_TYPES = {
  mindmapNode: MindmapNodeCard,
};

const MindmapInner: React.FC<MindmapEditorProps> = ({
  relativePath,
  rawContent,
  contentRevision,
  colorScheme,
  linkSuggestions = [],
  onChange,
  onOpenLink,
  onSaveExport,
}) => {
  const isDark = colorScheme === 'dark';
  const { fitView } = useReactFlow();
  const historyRef = useRef<MindmapHistoryStack>(new MindmapHistoryStack(100));
  const lastEmittedRef = useRef<string>('');
  const lastPathRef = useRef<string>(relativePath);
  const containerRef = useRef<HTMLDivElement | null>(null);

  const initialParsed = useMemo(() => parseMindmapDocument(rawContent), []);
  const [doc, setDoc] = useState<MindmapDocumentV1>(() => initialParsed.document);
  const docRef = useRef<MindmapDocumentV1>(doc);
  docRef.current = doc;
  const [readOnlyReason, setReadOnlyReason] = useState<string | undefined>(
    () => initialParsed.readOnlyReason
  );
  const [selectedId, setSelectedId] = useState<string>(() => initialParsed.document.rootId);
  const [editingId, setEditingId] = useState<string | null>(null);
  const [dropIntent, setDropIntent] = useState<{
    targetId: string;
    zone: 'before' | 'child' | 'after';
  } | null>(null);
  const [showNotePanel, setShowNotePanel] = useState(false);
  const [noteDraft, setNoteDraft] = useState('');
  const noteTimerRef = useRef<number | null>(null);
  const notePendingRef = useRef<{ nodeId: string; note: string } | null>(null);
  const [ioModal, setIoModal] = useState<{
    open: boolean;
    mode: 'export-md' | 'export-opml' | 'import';
    text: string;
  }>({ open: false, mode: 'export-opml', text: '' });
  const [confirmOverwrite, setConfirmOverwrite] = useState(false);
  const [copiedIo, setCopiedIo] = useState(false);
  const ioFileInputRef = useRef<HTMLInputElement | null>(null);
  const [historyTick, setHistoryTick] = useState(0);

  useEffect(() => {
    const pathChanged = lastPathRef.current !== relativePath;
    lastPathRef.current = relativePath;
    if (!pathChanged && rawContent === lastEmittedRef.current) return;
    const parsed = parseMindmapDocument(rawContent);
    docRef.current = parsed.document;
    setDoc(parsed.document);
    setReadOnlyReason(parsed.readOnlyReason);
    setSelectedId(parsed.document.rootId);
    setEditingId(null);
    historyRef.current.clear();
    setHistoryTick((t) => t + 1);
  }, [relativePath, contentRevision, rawContent]);

  const emitChange = useCallback(
    (nextDoc: MindmapDocumentV1) => {
      const serialized = serializeMindmapDocument(nextDoc);
      lastEmittedRef.current = serialized;
      onChange(serialized);
    },
    [onChange]
  );

  const applyMutation = useCallback(
    (mutator: (prev: MindmapDocumentV1) => MindmapDocumentV1) => {
      if (readOnlyReason) return;
      const prev = docRef.current;
      historyRef.current.recordBeforeChange(prev);
      const next = mutator(prev);
      docRef.current = next;
      setDoc(next);
      emitChange(next);
      setHistoryTick((t) => t + 1);
    },
    [emitChange, readOnlyReason]
  );

  const handleUndo = useCallback(() => {
    if (readOnlyReason) return;
    const prev = docRef.current;
    const undone = historyRef.current.undo(prev);
    if (!undone) return;
    docRef.current = undone;
    setDoc(undone);
    emitChange(undone);
    setHistoryTick((t) => t + 1);
  }, [emitChange, readOnlyReason]);

  const handleRedo = useCallback(() => {
    if (readOnlyReason) return;
    const prev = docRef.current;
    const redone = historyRef.current.redo(prev);
    if (!redone) return;
    docRef.current = redone;
    setDoc(redone);
    emitChange(redone);
    setHistoryTick((t) => t + 1);
  }, [emitChange, readOnlyReason]);

  const layoutResult = useMemo(() => computeMindmapLayout(doc), [doc]);
  const preset = useMemo(() => getMindmapColorPreset(doc.colorPresetId), [doc.colorPresetId]);

  const handleCommitEdit = useCallback(
    (id: string, text: string) => {
      setEditingId(null);
      if (docRef.current.nodes[id]?.text === text) return;
      applyMutation((prev) => updateNode(prev, id, { text }));
    },
    [applyMutation]
  );

  const handleToggleCollapse = useCallback(
    (id: string) => {
      applyMutation((prev) => toggleCollapse(prev, id));
    },
    [applyMutation]
  );

  const handleAddChild = useCallback(
    (parentId: string) => {
      if (readOnlyReason) return;
      const prev = docRef.current;
      historyRef.current.recordBeforeChange(prev);
      const res = addChildNode(prev, parentId, '新分支');
      docRef.current = res.doc;
      setDoc(res.doc);
      emitChange(res.doc);
      setHistoryTick((t) => t + 1);
      setSelectedId(res.newNodeId);
      setEditingId(res.newNodeId);
    },
    [emitChange, readOnlyReason]
  );

  const handleAddSibling = useCallback(
    (nodeId: string) => {
      if (readOnlyReason) return;
      const prev = docRef.current;
      historyRef.current.recordBeforeChange(prev);
      const res = addSiblingNode(prev, nodeId, '同级主题');
      docRef.current = res.doc;
      setDoc(res.doc);
      emitChange(res.doc);
      setHistoryTick((t) => t + 1);
      setSelectedId(res.newNodeId);
      setEditingId(res.newNodeId);
    },
    [emitChange, readOnlyReason]
  );

  const handleDeleteNode = useCallback(
    (nodeId: string) => {
      const prev = docRef.current;
      if (readOnlyReason || nodeId === prev.rootId) return;
      historyRef.current.recordBeforeChange(prev);
      const res = deleteSubtree(prev, nodeId);
      docRef.current = res.doc;
      setDoc(res.doc);
      emitChange(res.doc);
      setHistoryTick((t) => t + 1);
      setSelectedId(res.nextFocusId);
    },
    [emitChange, readOnlyReason]
  );

  // 键盘驱动核心交互流（Tab 子节点 / Enter 同级 / Space|F2 编辑 / Delete 删除 / Ctrl+/ 折叠 / 方向键漫游）
  const handleKeyDown = (e: React.KeyboardEvent<HTMLDivElement>) => {
    if (e.nativeEvent.isComposing || e.keyCode === 229) return;
    if (editingId || ioModal.open) return;
    const target = e.target as HTMLElement | null;
    if (target && (target.tagName === 'INPUT' || target.tagName === 'TEXTAREA')) return;

    if ((e.metaKey || e.ctrlKey) && e.key.toLowerCase() === 'z') {
      e.preventDefault();
      if (e.shiftKey) handleRedo();
      else handleUndo();
      return;
    }
    if ((e.metaKey || e.ctrlKey) && e.key.toLowerCase() === 'y') {
      e.preventDefault();
      handleRedo();
      return;
    }
    if ((e.metaKey || e.ctrlKey) && e.key === '/') {
      e.preventDefault();
      handleToggleCollapse(selectedId);
      return;
    }
    if (e.key === 'Tab') {
      e.preventDefault();
      handleAddChild(selectedId);
      return;
    }
    if (e.key === 'Enter') {
      e.preventDefault();
      handleAddSibling(selectedId);
      return;
    }
    if (e.key === ' ' || e.key === 'F2') {
      e.preventDefault();
      if (!readOnlyReason) setEditingId(selectedId);
      return;
    }
    if (e.key === 'Delete' || e.key === 'Backspace') {
      e.preventDefault();
      handleDeleteNode(selectedId);
      return;
    }
    if (
      e.key === 'ArrowUp' ||
      e.key === 'ArrowDown' ||
      e.key === 'ArrowLeft' ||
      e.key === 'ArrowRight'
    ) {
      e.preventDefault();
      const neighbor = findDirectionalNeighbor(layoutResult, selectedId, e.key);
      if (neighbor) setSelectedId(neighbor);
    }
  };

  // 将布局结果映射为 ReactFlow Nodes 与 Edges
  const rfNodes = useMemo<Node<CustomNodeData>[]>(() => {
    return layoutResult.nodes.map((ln) => ({
      id: ln.id,
      type: 'mindmapNode',
      position: { x: ln.x, y: ln.y },
      draggable: !readOnlyReason && ln.id !== doc.rootId,
      data: {
        layoutNode: ln,
        isRoot: ln.id === doc.rootId,
        isSelected: ln.id === selectedId,
        isEditing: ln.id === editingId,
        isDropTarget: ln.id === dropIntent?.targetId,
        dropZone: ln.id === dropIntent?.targetId ? dropIntent.zone : undefined,
        hiddenCount: ln.node.collapsed ? countHiddenDescendants(doc, ln.id) : 0,
        rootBg: preset.rootBg,
        rootFg: preset.rootFg,
        isDark,
        layoutMode: doc.layout,
        onStartEdit: (id) => {
          if (!readOnlyReason) {
            setSelectedId(id);
            setEditingId(id);
          }
        },
        onCommitEdit: handleCommitEdit,
        onCancelEdit: () => setEditingId(null),
        onToggleCollapse: handleToggleCollapse,
        onOpenDocLink: onOpenLink,
      },
    }));
  }, [
    layoutResult.nodes,
    doc,
    selectedId,
    editingId,
    dropIntent,
    preset,
    isDark,
    readOnlyReason,
    handleCommitEdit,
    handleToggleCollapse,
    onOpenLink,
  ]);

  const rfEdges = useMemo<Edge[]>(() => {
    const treeEdges: Edge[] = layoutResult.edges.map((e) => ({
      id: e.id,
      source: e.source,
      target: e.target,
      sourceHandle: doc.layout === 'balanced' && e.source === doc.rootId ? e.side : undefined,
      type: 'default',
      style: { stroke: e.branchColor, strokeWidth: 2 },
    }));

    const crossEdges: Edge[] = doc.relations.map((r) => ({
      id: `rel-${r.id}`,
      source: r.fromNodeId,
      target: r.toNodeId,
      label: r.label,
      type: 'default',
      animated: false,
      style: { stroke: '#94A3B8', strokeWidth: 1.5, strokeDasharray: '5 4' },
    }));

    return [...treeEdges, ...crossEdges];
  }, [layoutResult.edges, doc.layout, doc.rootId, doc.relations]);

  // 拖拽节点接近其他节点时使用真实节点尺寸计算投放目标与意图（同级前/后排序 或 子节点重挂载）
  const findDropIntent = useCallback(
    (draggedNode: Node): { targetId: string; zone: 'before' | 'child' | 'after' } | null => {
      const draggedLayout = layoutResult.nodes.find((ln) => ln.id === draggedNode.id);
      const dw = draggedLayout?.width ?? draggedNode.width ?? 120;
      const dh = draggedLayout?.height ?? draggedNode.height ?? 40;
      const cx = draggedNode.position.x + dw / 2;
      const cy = draggedNode.position.y + dh / 2;
      let best: { ln: LayoutedMindmapNode; dist: number } | null = null;

      for (const ln of layoutResult.nodes) {
        if (ln.id === draggedNode.id) continue;
        if (isDescendantOf(doc, ln.id, draggedNode.id)) continue;
        const tx = ln.x + ln.width / 2;
        const ty = ln.y + ln.height / 2;
        if (Math.abs(cx - tx) > ln.width / 2 + 90 || Math.abs(cy - ty) > ln.height / 2 + 52) {
          continue;
        }
        const dist = Math.hypot(cx - tx, cy - ty);
        if (!best || dist < best.dist) {
          best = { ln, dist };
        }
      }
      if (!best) return null;
      const { ln } = best;
      if (ln.id === doc.rootId) {
        return { targetId: ln.id, zone: 'child' };
      }
      const relY = (cy - ln.y) / Math.max(1, ln.height);
      const zone: 'before' | 'child' | 'after' =
        relY < 0.25 ? 'before' : relY > 0.75 ? 'after' : 'child';
      return { targetId: ln.id, zone };
    },
    [doc, layoutResult.nodes]
  );

  const flushPendingNote = useCallback(() => {
    if (noteTimerRef.current !== null) {
      window.clearTimeout(noteTimerRef.current);
      noteTimerRef.current = null;
    }
    const pending = notePendingRef.current;
    if (!pending) return;
    notePendingRef.current = null;
    if (docRef.current.nodes[pending.nodeId]?.note === pending.note) return;
    applyMutation((prev) => updateNode(prev, pending.nodeId, { note: pending.note }));
  }, [applyMutation]);

  useEffect(() => {
    flushPendingNote();
    setNoteDraft(docRef.current.nodes[selectedId]?.note ?? '');
    return () => {
      flushPendingNote();
    };
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [selectedId]);

  const selectedNode = doc.nodes[selectedId];

  const handleImportSubmit = (strategy: 'replace' | 'append') => {
    const raw = ioModal.text.trim();
    if (!raw) return;
    const imported = raw.includes('<opml')
      ? opmlToMindmap(raw, doc.title)
      : markdownOutlineToMindmap(raw, doc.title);

    if (strategy === 'replace') {
      applyMutation(() => imported);
      setSelectedId(imported.rootId);
      setConfirmOverwrite(false);
      setIoModal((s) => ({ ...s, open: false }));
      setTimeout(() => void fitView({ padding: 0.25 }), 60);
      return;
    }

    // 作为新分支追加到当前选中节点（或根节点）下，避免覆盖已有导图
    const targetParentId = doc.nodes[selectedId] ? selectedId : doc.rootId;
    const idMap = new Map<string, string>();
    for (const oldId of Object.keys(imported.nodes)) {
      idMap.set(oldId, `node_${Date.now().toString(36)}_${Math.random().toString(36).slice(2, 7)}`);
    }
    const newRootId = idMap.get(imported.rootId)!;
    applyMutation((prev) => {
      const parent = prev.nodes[targetParentId] ?? prev.nodes[prev.rootId]!;
      const nextNodes = { ...prev.nodes };
      for (const [oldId, n] of Object.entries(imported.nodes)) {
        const mappedId = idMap.get(oldId)!;
        nextNodes[mappedId] = {
          ...n,
          id: mappedId,
          childrenIds: n.childrenIds.map((cid) => idMap.get(cid)!).filter(Boolean),
        };
      }
      nextNodes[parent.id] = {
        ...parent,
        childrenIds: [...parent.childrenIds, newRootId],
      };
      return { ...prev, nodes: nextNodes };
    });
    setSelectedId(newRootId);
    setConfirmOverwrite(false);
    setIoModal((s) => ({ ...s, open: false }));
    setTimeout(() => void fitView({ padding: 0.25 }), 60);
  };

  const handleDownloadIoExport = () => {
    const ext = ioModal.mode === 'export-opml' ? 'opml' : 'md';
    const safeTitle = (doc.title || 'mindmap').replace(/[\\/:*?"<>|]/g, '_');
    const fileName = `${safeTitle}.${ext}`;

    if (onSaveExport) {
      void onSaveExport({ fileName, ext, content: ioModal.text });
      return;
    }

    const mime =
      ioModal.mode === 'export-opml' ? 'text/xml;charset=utf-8' : 'text/markdown;charset=utf-8';
    const blob = new Blob([ioModal.text], { type: mime });
    const url = URL.createObjectURL(blob);
    const a = document.createElement('a');
    a.href = url;
    a.download = fileName;
    a.click();
    URL.revokeObjectURL(url);
  };

  void historyTick;

  return (
    <div
      ref={containerRef}
      tabIndex={0}
      onKeyDown={handleKeyDown}
      className="relative flex h-full w-full flex-1 flex-col overflow-hidden bg-[var(--bg-app)] outline-none"
    >
      {/* 顶部轻量布局、配色与导入导出控制条 */}
      <div className="sedge-scroll z-20 flex h-10 shrink-0 items-center justify-between gap-2 overflow-x-auto border-b border-[var(--border-subtle)] bg-[var(--bg-surface)]/95 px-3 text-xs whitespace-nowrap backdrop-blur-sm">
        <div className="flex shrink-0 items-center gap-1">
          {(
            [
              { id: 'logic-right', label: '向右逻辑图', icon: GitBranch },
              { id: 'balanced', label: '左右平衡图', icon: Network },
              { id: 'org-down', label: '组织架构图', icon: Workflow },
            ] as const
          ).map((item) => {
            const Icon = item.icon;
            return (
              <button
                key={item.id}
                type="button"
                disabled={Boolean(readOnlyReason)}
                onClick={() => {
                  applyMutation((prev) => ({ ...prev, layout: item.id }));
                  setTimeout(() => void fitView({ padding: 0.25 }), 50);
                }}
                className={`inline-flex shrink-0 items-center gap-1 rounded-lg px-2 py-1 whitespace-nowrap transition-colors ${
                  doc.layout === item.id
                    ? 'bg-[var(--accent)] text-[var(--accent-fg)]'
                    : 'text-[var(--fg-secondary)] hover:bg-[var(--bg-muted)]'
                }`}
              >
                <Icon className="h-3.5 w-3.5" />
                {item.label}
              </button>
            );
          })}

          <div className="mx-1.5 h-4 w-px bg-[var(--border-subtle)]" />

          <div className="flex items-center gap-1" title="切换分支配色方案">
            <Palette className="h-3.5 w-3.5 text-[var(--fg-muted)]" />
            {MINDMAP_COLOR_PRESETS.map((p) => (
              <button
                key={p.id}
                type="button"
                title={p.name}
                disabled={Boolean(readOnlyReason)}
                onClick={() => applyMutation((prev) => ({ ...prev, colorPresetId: p.id }))}
                className={`h-4 w-4 rounded-full border transition-transform hover:scale-110 ${
                  doc.colorPresetId === p.id ? 'ring-2 ring-[var(--accent)] ring-offset-1' : 'border-black/20'
                }`}
                style={{ backgroundColor: p.rootBg }}
              />
            ))}
          </div>
        </div>

        <div className="flex shrink-0 items-center gap-1">
          <button
            type="button"
            disabled={!historyRef.current.canUndo}
            onClick={handleUndo}
            title="撤销 (Ctrl+Z)"
            aria-label="撤销"
            className="shrink-0 rounded-lg p-1.5 text-[var(--fg-secondary)] hover:bg-[var(--bg-muted)] disabled:opacity-35"
          >
            <Undo2 className="h-3.5 w-3.5" />
          </button>
          <button
            type="button"
            disabled={!historyRef.current.canRedo}
            onClick={handleRedo}
            title="重做 (Ctrl+Y)"
            aria-label="重做"
            className="shrink-0 rounded-lg p-1.5 text-[var(--fg-secondary)] hover:bg-[var(--bg-muted)] disabled:opacity-35"
          >
            <Redo2 className="h-3.5 w-3.5" />
          </button>
          <div className="mx-1 h-4 w-px shrink-0 bg-[var(--border-subtle)]" />
          <button
            type="button"
            disabled={Boolean(readOnlyReason)}
            onClick={() => handleAddChild(selectedId)}
            className="inline-flex shrink-0 items-center gap-1 rounded-lg px-2 py-1 whitespace-nowrap text-[var(--fg-secondary)] hover:bg-[var(--bg-muted)]"
          >
            <Plus className="h-3.5 w-3.5" />
            子节点
          </button>
          <button
            type="button"
            disabled={Boolean(readOnlyReason) || !selectedNode}
            onClick={() => setShowNotePanel((v) => !v)}
            className={`inline-flex shrink-0 items-center gap-1 rounded-lg px-2 py-1 whitespace-nowrap ${
              showNotePanel
                ? 'bg-[var(--bg-muted)] text-[var(--fg-primary)]'
                : 'text-[var(--fg-secondary)] hover:bg-[var(--bg-muted)]'
            }`}
          >
            <StickyNote className="h-3.5 w-3.5" />
            备注/关联
          </button>
          {selectedId !== doc.rootId && !readOnlyReason && (
            <button
              type="button"
              onClick={() => handleDeleteNode(selectedId)}
              title="删除选中分支 (Delete)"
              aria-label="删除选中分支"
              className="shrink-0 rounded-lg p-1.5 text-red-500 hover:bg-red-500/10"
            >
              <Trash2 className="h-3.5 w-3.5" />
            </button>
          )}
          <div className="mx-1 h-4 w-px shrink-0 bg-[var(--border-subtle)]" />
          <button
            type="button"
            onClick={() =>
              setIoModal({ open: true, mode: 'export-opml', text: mindmapToOpml(doc) })
            }
            className="inline-flex shrink-0 items-center gap-1 rounded-lg px-2 py-1 whitespace-nowrap text-[var(--fg-secondary)] hover:bg-[var(--bg-muted)]"
          >
            <Download className="h-3.5 w-3.5" />
            导出
          </button>
          {!readOnlyReason && (
            <button
              type="button"
              onClick={() => setIoModal({ open: true, mode: 'import', text: '' })}
              className="inline-flex shrink-0 items-center gap-1 rounded-lg px-2 py-1 whitespace-nowrap text-[var(--fg-secondary)] hover:bg-[var(--bg-muted)]"
            >
              <Upload className="h-3.5 w-3.5" />
              导入
            </button>
          )}
        </div>
      </div>

      {readOnlyReason && (
        <div className="flex items-center justify-center gap-2 border-b border-amber-500/30 bg-amber-500/10 px-4 py-1.5 text-xs text-[var(--fg-primary)]">
          <Lock className="h-3.5 w-3.5 text-amber-500" />
          <span>{readOnlyReason}</span>
        </div>
      )}

      {/* ReactFlow 导图主视口（启用 onlyRenderVisibleElements 优化大规模导图渲染） */}
      <div className="relative flex-1">
        <ReactFlow
          nodes={rfNodes}
          edges={rfEdges}
          nodeTypes={NODE_TYPES}
          fitView
          fitViewOptions={{ padding: 0.28 }}
          onlyRenderVisibleElements
          minZoom={0.2}
          maxZoom={2.5}
          nodesConnectable={false}
          onNodeClick={(_, node) => {
            setSelectedId(node.id);
            containerRef.current?.focus();
          }}
          onNodeDrag={(_, node) => {
            setDropIntent(findDropIntent(node));
          }}
          onNodeDragStop={(_, node) => {
            const intent = findDropIntent(node);
            setDropIntent(null);
            if (!intent || intent.targetId === node.id) return;
            applyMutation((prev) => {
              if (intent.zone === 'child') {
                return reparentNode(prev, node.id, intent.targetId);
              }
              const targetParentId = findParentId(prev, intent.targetId);
              if (!targetParentId) return prev;
              const parent = prev.nodes[targetParentId];
              if (!parent) return prev;
              const targetIdx = parent.childrenIds.indexOf(intent.targetId);
              if (targetIdx === -1) return prev;
              let insertIndex = intent.zone === 'before' ? targetIdx : targetIdx + 1;
              const oldParentId = findParentId(prev, node.id);
              if (oldParentId === targetParentId) {
                const oldIdx = parent.childrenIds.indexOf(node.id);
                if (oldIdx !== -1 && oldIdx < insertIndex) {
                  insertIndex -= 1;
                }
              }
              return reparentNode(prev, node.id, targetParentId, insertIndex);
            });
          }}
          proOptions={{ hideAttribution: true }}
        >
          <Background
            variant={BackgroundVariant.Dots}
            gap={22}
            size={1}
            color={isDark ? '#334155' : '#CBD5E1'}
          />
          <Controls
            showInteractive={false}
            className="!overflow-hidden !rounded-xl !border !border-[var(--border-subtle)] !bg-[var(--bg-elevated)] !shadow-md [&>button]:!border-[var(--border-subtle)] [&>button]:!bg-[var(--bg-elevated)] [&>button]:!text-[var(--fg-primary)] [&>button:hover]:!bg-[var(--bg-muted)] [&>button>svg]:!fill-current"
          />
          <MiniMap
            pannable
            zoomable
            className="!bottom-11 !right-3 !overflow-hidden !rounded-xl !border !border-[var(--border-subtle)] !bg-[var(--bg-elevated)]/90 !shadow-md"
            maskColor={isDark ? 'rgba(15, 23, 42, 0.55)' : 'rgba(241, 245, 249, 0.55)'}
            nodeColor={isDark ? '#475569' : '#94A3B8'}
          />
        </ReactFlow>

        {/* 选中节点备注与文档关联浮窗 */}
        {showNotePanel && selectedNode && !readOnlyReason && (
          <div className="absolute top-3 right-3 z-20 w-72 rounded-xl border border-[var(--border-subtle)] bg-[var(--bg-elevated)] p-3.5 shadow-xl">
            <div className="mb-2 flex items-center justify-between">
              <span className="text-xs font-semibold text-[var(--fg-primary)]">
                节点属性：{selectedNode.text.slice(0, 16)}
              </span>
              <button
                type="button"
                onClick={() => setShowNotePanel(false)}
                className="rounded p-0.5 text-[var(--fg-muted)] hover:bg-[var(--bg-muted)]"
              >
                <X className="h-3.5 w-3.5" />
              </button>
            </div>
            <label className="block text-[11px] font-medium text-[var(--fg-muted)]">节点备注</label>
            <textarea
              rows={3}
              value={noteDraft}
              placeholder="补充详细说明（导出 OPML 时保留为 _note）"
              onChange={(e) => {
                const nextNote = e.target.value;
                setNoteDraft(nextNote);
                notePendingRef.current = { nodeId: selectedNode.id, note: nextNote };
                if (noteTimerRef.current !== null) {
                  window.clearTimeout(noteTimerRef.current);
                }
                noteTimerRef.current = window.setTimeout(() => {
                  flushPendingNote();
                }, 400);
              }}
              onBlur={flushPendingNote}
              className="selectable-text mt-1 w-full rounded-lg border border-[var(--border-subtle)] bg-[var(--bg-app)] p-2 text-xs text-[var(--fg-primary)] outline-none focus:border-[var(--accent)]"
            />
            <label className="mt-2.5 block text-[11px] font-medium text-[var(--fg-muted)]">
              关联工作空间文档
            </label>
            <select
              value={selectedNode.docLink ?? ''}
              onChange={(e) =>
                applyMutation((prev) =>
                  updateNode(prev, selectedNode.id, { docLink: e.target.value || undefined })
                )
              }
              className="mt-1 w-full rounded-lg border border-[var(--border-subtle)] bg-[var(--bg-app)] px-2 py-1.5 text-xs text-[var(--fg-primary)] outline-none focus:border-[var(--accent)]"
            >
              <option value="">无关联文档</option>
              {linkSuggestions.map((s) => (
                <option key={s.relativePath} value={s.relativePath}>
                  {s.title} ({s.relativePath})
                </option>
              ))}
            </select>
          </div>
        )}

        {/* 右下角键盘流操作提示角标 */}
        <div className="pointer-events-none absolute right-3 bottom-3 z-10 flex items-center gap-2 rounded-lg border border-[var(--border-subtle)] bg-[var(--bg-elevated)]/90 px-2.5 py-1 text-[11px] text-[var(--fg-muted)] backdrop-blur-sm">
          <Keyboard className="h-3 w-3" />
          <span>Tab 子节点</span>
          <span>·</span>
          <span>Enter 同级</span>
          <span>·</span>
          <span>Space 编辑</span>
          <span>·</span>
          <span>Ctrl+/ 折叠</span>
          <span>·</span>
          <span>拖拽重挂载</span>
        </div>
      </div>

      {/* OPML 2.0 / Markdown 大纲导入导出弹窗 */}
      {ioModal.open && (
        <div
          tabIndex={-1}
          onKeyDown={(e) => {
            if (e.key === 'Escape') {
              e.stopPropagation();
              setIoModal((s) => ({ ...s, open: false }));
            }
          }}
          className="fixed inset-0 z-50 flex items-center justify-center bg-black/40 p-4"
        >
          <div className="flex w-full max-w-2xl flex-col rounded-2xl border border-[var(--border-subtle)] bg-[var(--bg-elevated)] p-5 shadow-2xl">
            <div className="mb-3 flex items-center justify-between">
              <div className="flex items-center gap-2">
                <FileText className="h-4 w-4 text-[var(--accent)]" />
                <h3 className="text-sm font-semibold text-[var(--fg-primary)]">
                  {ioModal.mode === 'import'
                    ? '导入 Markdown 大纲或 OPML 2.0'
                    : '导出思维导图（OPML 2.0 / Markdown 大纲）'}
                </h3>
              </div>
              <button
                type="button"
                onClick={() => setIoModal((s) => ({ ...s, open: false }))}
                className="rounded-lg p-1 text-[var(--fg-muted)] hover:bg-[var(--bg-muted)]"
              >
                <X className="h-4 w-4" />
              </button>
            </div>

            {ioModal.mode !== 'import' && (
              <div className="mb-2 flex items-center gap-2">
                <button
                  type="button"
                  onClick={() =>
                    setIoModal({ open: true, mode: 'export-opml', text: mindmapToOpml(doc) })
                  }
                  className={`rounded-lg px-2.5 py-1 text-xs ${
                    ioModal.mode === 'export-opml'
                      ? 'bg-[var(--accent)] text-[var(--accent-fg)]'
                      : 'bg-[var(--bg-muted)] text-[var(--fg-secondary)]'
                  }`}
                >
                  OPML 2.0 (.opml)
                </button>
                <button
                  type="button"
                  onClick={() =>
                    setIoModal({
                      open: true,
                      mode: 'export-md',
                      text: mindmapToMarkdownOutline(doc),
                    })
                  }
                  className={`rounded-lg px-2.5 py-1 text-xs ${
                    ioModal.mode === 'export-md'
                      ? 'bg-[var(--accent)] text-[var(--accent-fg)]'
                      : 'bg-[var(--bg-muted)] text-[var(--fg-secondary)]'
                  }`}
                >
                  Markdown 大纲 (.md)
                </button>
              </div>
            )}

            <input
              ref={ioFileInputRef}
              type="file"
              accept=".opml,.xml,.md,.markdown,.txt"
              className="hidden"
              onChange={(e) => {
                const file = e.target.files?.[0];
                e.target.value = '';
                if (!file) return;
                void file.text().then((text) => {
                  setConfirmOverwrite(false);
                  setIoModal((s) => ({ ...s, text }));
                });
              }}
            />

            {ioModal.mode === 'import' && (
              <div className="mb-2 flex items-center justify-between gap-2">
                <span className="text-xs text-[var(--fg-muted)]">
                  可粘贴大纲文本，或选择本地 .opml / .md 文件导入
                </span>
                <button
                  type="button"
                  onClick={() => ioFileInputRef.current?.click()}
                  className="rounded-lg border border-[var(--border-subtle)] bg-[var(--bg-app)] px-2.5 py-1 text-xs text-[var(--fg-secondary)] hover:bg-[var(--bg-muted)]"
                >
                  选择本地文件…
                </button>
              </div>
            )}

            <textarea
              rows={12}
              value={ioModal.text}
              readOnly={ioModal.mode !== 'import'}
              placeholder="粘贴 OPML 2.0 XML 内容或 Markdown 标题/缩进列表大纲…"
              onChange={(e) => {
                setConfirmOverwrite(false);
                setIoModal((s) => ({ ...s, text: e.target.value }));
              }}
              className="sedge-scroll selectable-text w-full rounded-xl border border-[var(--border-subtle)] bg-[var(--bg-app)] p-3 font-[var(--font-mono)] text-xs text-[var(--fg-primary)] outline-none focus:border-[var(--accent)]"
            />

            <div className="mt-3 flex flex-wrap items-center justify-between gap-2 text-xs text-[var(--fg-muted)]">
              <span>提示：OPML 与 Markdown 大纲保留层级文本与备注，跨分支关联虚线与局部配色将被忽略。</span>
              <div className="flex items-center gap-2">
                {ioModal.mode === 'import' ? (
                  confirmOverwrite ? (
                    <>
                      <span className="text-[var(--danger)]">将覆盖当前整张导图？</span>
                      <button
                        type="button"
                        onClick={() => handleImportSubmit('replace')}
                        className="rounded-lg bg-[var(--danger)] px-3 py-1.5 font-medium text-white hover:opacity-90"
                      >
                        确认覆盖
                      </button>
                      <button
                        type="button"
                        onClick={() => setConfirmOverwrite(false)}
                        className="rounded-lg border border-[var(--border-subtle)] px-2.5 py-1.5 text-[var(--fg-secondary)] hover:bg-[var(--bg-muted)]"
                      >
                        取消
                      </button>
                    </>
                  ) : (
                    <>
                      <button
                        type="button"
                        disabled={!ioModal.text.trim()}
                        onClick={() => handleImportSubmit('append')}
                        className="rounded-lg border border-[var(--border-subtle)] bg-[var(--bg-app)] px-3 py-1.5 font-medium text-[var(--fg-primary)] hover:bg-[var(--bg-muted)] disabled:opacity-40"
                      >
                        作为新分支追加
                      </button>
                      <button
                        type="button"
                        disabled={!ioModal.text.trim()}
                        onClick={() => setConfirmOverwrite(true)}
                        className="rounded-lg bg-[var(--accent)] px-3.5 py-1.5 font-medium text-[var(--accent-fg)] hover:opacity-90 disabled:opacity-40"
                      >
                        导入覆盖…
                      </button>
                    </>
                  )
                ) : (
                  <>
                    <button
                      type="button"
                      onClick={handleDownloadIoExport}
                      className="rounded-lg border border-[var(--border-subtle)] bg-[var(--bg-app)] px-3 py-1.5 font-medium text-[var(--fg-primary)] hover:bg-[var(--bg-muted)]"
                    >
                      下载文件
                    </button>
                    <button
                      type="button"
                      onClick={() => {
                        void navigator.clipboard?.writeText(ioModal.text).then(() => {
                          setCopiedIo(true);
                          window.setTimeout(() => setCopiedIo(false), 2000);
                        });
                      }}
                      className="rounded-lg bg-[var(--accent)] px-3.5 py-1.5 font-medium text-[var(--accent-fg)] hover:opacity-90"
                    >
                      {copiedIo ? '已复制' : '复制全部内容'}
                    </button>
                  </>
                )}
              </div>
            </div>
          </div>
        </div>
      )}
    </div>
  );
};

export const MindmapEditor: React.FC<MindmapEditorProps> = (props) => (
  <ReactFlowProvider>
    <MindmapInner {...props} />
  </ReactFlowProvider>
);
