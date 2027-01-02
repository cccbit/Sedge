import React, { useEffect, useMemo, useRef, useState } from 'react';
import {
  Bold,
  Check,
  CheckSquare,
  ClipboardPaste,
  Copy,
  ExternalLink,
  Italic,
  Link2,
  LogIn,
  Plus,
  StickyNote,
  Strikethrough,
  Trash2,
  Underline,
} from 'lucide-react';
import { useTranslation } from '@sedge/i18n';
import { isDescendantOf } from '../model';
import type { MindmapDocumentV1, MindmapNode, MindmapNodeStyle } from '../types';
import { MindmapMarkerIcon } from './MindmapMarkerIcon';

export interface MindmapOutlineViewProps {
  readonly doc: MindmapDocumentV1;
  readonly focusRootId?: string;
  readonly selectedId: string;
  readonly multiSelectedIds: ReadonlySet<string>;
  readonly isDark: boolean;
  readonly readOnly: boolean;
  readonly onSelect: (nodeId: string, extendMulti?: boolean) => void;
  readonly onSelectMultiple: (ids: readonly string[], focusId: string) => void;
  readonly onStyleShortcut: (
    e: React.KeyboardEvent<HTMLElement>,
    targetIds: readonly string[]
  ) => boolean;
  readonly onUndo: () => void;
  readonly onRedo: () => void;
  readonly onReorderSibling: (nodeId: string, direction: 'up' | 'down') => void;
  readonly onToggleAllCollapse: () => void;
  readonly onUpdateText: (nodeId: string, text: string) => void;
  readonly onUpdateNode: (
    nodeId: string,
    patch: Partial<Omit<MindmapNode, 'id' | 'childrenIds'>>
  ) => void;
  readonly onBatchUpdateStyle: (patch: Partial<MindmapNodeStyle>) => void;
  readonly onBatchToggleTask: (nodeIds: readonly string[]) => void;
  readonly onCopy: (nodeId: string) => void;
  readonly onPaste: (nodeId: string) => void;
  readonly hasClipboard: boolean;
  readonly onMoveNode: (
    draggedId: string,
    targetId: string,
    zone: 'before' | 'child' | 'after'
  ) => void;
  readonly onAddChild: (parentId: string) => void;
  readonly onAddSibling: (nodeId: string) => void;
  readonly onIndent: (nodeId: string) => void;
  readonly onOutdent: (nodeId: string) => void;
  readonly onFocusBranch: (nodeId: string) => void;
  readonly onDuplicate: (nodeId: string) => void;
  readonly onDeleteSingle: (nodeId: string) => void;
  readonly onDeleteSubtree: (nodeId: string) => void;
  readonly onToggleCollapse: (nodeId: string) => void;
  readonly onToggleTask: (nodeId: string) => void;
  readonly onOpenDocLink?: (targetPath: string) => void;
}

interface OutlineRow {
  id: string;
  depth: number;
  /** 从第 1 层到 depth-1 层的祖先节点 ID，用于绘制精准对齐的连续层级引导线并支持点击折叠 */
  ancestorIds: readonly string[];
}

const OUTLINE_COLOR_SWATCHES: readonly {
  id: 'red' | 'amber' | 'pink' | 'blue' | 'teal' | 'lime' | 'default';
  bg: string;
}[] = [
  { id: 'red', bg: '#FECACA' },
  { id: 'amber', bg: '#FDE68A' },
  { id: 'pink', bg: '#FBCFE8' },
  { id: 'blue', bg: '#BFDBFE' },
  { id: 'teal', bg: '#99F6E4' },
  { id: 'lime', bg: '#D9F99D' },
  { id: 'default', bg: '#E2E8F0' },
];

const HEADING_PRESETS: readonly { label: string; size: number }[] = [
  { label: 'H1', size: 20 },
  { label: 'H2', size: 17 },
  { label: 'H3', size: 15 },
];

function flattenOutline(doc: MindmapDocumentV1, rootId: string): OutlineRow[] {
  const rows: OutlineRow[] = [];
  const visited = new Set<string>();
  const walk = (id: string, depth: number, ancestors: readonly string[]) => {
    if (visited.has(id)) return;
    const node = doc.nodes[id];
    if (!node) return;
    visited.add(id);
    rows.push({ id, depth, ancestorIds: ancestors });
    if (!node.collapsed) {
      const nextAncestors = depth >= 1 ? [...ancestors, id] : ancestors;
      for (const cid of node.childrenIds) {
        walk(cid, depth + 1, nextAncestors);
      }
    }
  };
  walk(rootId, 0, []);
  return rows;
}

export const MindmapOutlineView: React.FC<MindmapOutlineViewProps> = ({
  doc,
  focusRootId,
  selectedId,
  multiSelectedIds,
  isDark,
  readOnly,
  onSelect,
  onSelectMultiple,
  onStyleShortcut,
  onUndo,
  onRedo,
  onReorderSibling,
  onToggleAllCollapse,
  onUpdateText,
  onUpdateNode,
  onBatchUpdateStyle,
  onBatchToggleTask,
  onCopy,
  onPaste,
  hasClipboard,
  onMoveNode,
  onAddChild,
  onAddSibling,
  onIndent,
  onOutdent,
  onFocusBranch,
  onDuplicate,
  onDeleteSingle,
  onDeleteSubtree,
  onToggleCollapse,
  onToggleTask,
  onOpenDocLink,
}) => {
  const { t } = useTranslation('mindmap');
  const effectiveRootId = focusRootId && doc.nodes[focusRootId] ? focusRootId : doc.rootId;
  const rows = useMemo(
    () => flattenOutline(doc, effectiveRootId),
    [doc, effectiveRootId]
  );
  const containerRef = useRef<HTMLDivElement | null>(null);
  const rowRefs = useRef<Map<string, HTMLDivElement>>(new Map());
  const inputRefs = useRef<Map<string, HTMLInputElement>>(new Map());
  const noteInputRefs = useRef<Map<string, HTMLTextAreaElement>>(new Map());

  const [marquee, setMarquee] = useState<{
    startX: number;
    startY: number;
    curX: number;
    curY: number;
    active: boolean;
    /** 若从某行 input 内部按下，记录该行上下边界：行内拖动保留文字选择，一旦跨行立即切换为节点框选 */
    inputRowTop?: number;
    inputRowBottom?: number;
  } | null>(null);
  const marqueeRef = useRef(marquee);
  marqueeRef.current = marquee;

  const [draggingId, setDraggingId] = useState<string | null>(null);
  const [dragGhostPos, setDragGhostPos] = useState<{ x: number; y: number } | null>(null);
  const dragPointerRef = useRef<{
    nodeId: string;
    anchorEl: HTMLElement;
    startX: number;
    startY: number;
    isDragging: boolean;
  } | null>(null);
  const [dropState, setDropState] = useState<{
    targetId: string;
    zone: 'before' | 'child' | 'after';
  } | null>(null);
  const dropStateRef = useRef(dropState);
  dropStateRef.current = dropState;
  const [menuState, setMenuState] = useState<{
    nodeId: string;
    x: number;
    y: number;
    isMulti?: boolean;
  } | null>(null);
  const lastMarqueeHitsRef = useRef<string[]>([]);
  const [editingNoteId, setEditingNoteId] = useState<string | null>(null);
  const [hoveredGuideAncestorId, setHoveredGuideAncestorId] = useState<string | null>(null);

  // 大纲文本与备注本地缓冲草稿：避免每敲一字直接触发全量历史入栈与全量 JSON.stringify
  const [textDraft, setTextDraft] = useState<{ id: string; value: string } | null>(null);
  const textDraftRef = useRef<{ id: string; value: string } | null>(null);
  const textCommitTimerRef = useRef<number | null>(null);
  const [noteDraft, setNoteDraft] = useState<{ id: string; value: string } | null>(null);
  const noteDraftRef = useRef<{ id: string; value: string } | null>(null);
  const noteCommitTimerRef = useRef<number | null>(null);
  const onUpdateTextRef = useRef(onUpdateText);
  onUpdateTextRef.current = onUpdateText;
  const onUpdateNodeRef = useRef(onUpdateNode);
  onUpdateNodeRef.current = onUpdateNode;

  const flushTextDraft = () => {
    if (textCommitTimerRef.current !== null) {
      window.clearTimeout(textCommitTimerRef.current);
      textCommitTimerRef.current = null;
    }
    const cur = textDraftRef.current;
    if (!cur) return;
    textDraftRef.current = null;
    setTextDraft(null);
    onUpdateTextRef.current(cur.id, cur.value);
  };

  const flushNoteDraft = () => {
    if (noteCommitTimerRef.current !== null) {
      window.clearTimeout(noteCommitTimerRef.current);
      noteCommitTimerRef.current = null;
    }
    const cur = noteDraftRef.current;
    if (!cur) return;
    noteDraftRef.current = null;
    setNoteDraft(null);
    onUpdateNodeRef.current(cur.id, { note: cur.value || undefined });
  };

  useEffect(() => {
    return () => {
      flushTextDraft();
      flushNoteDraft();
    };
  }, []);

  useEffect(() => {
    if (editingNoteId) {
      const noteEl = noteInputRefs.current.get(editingNoteId);
      if (noteEl && document.activeElement !== noteEl) {
        noteEl.focus();
      }
      return;
    }
    // 拖拽框选多选期间不强制把焦点拉回单个输入框，避免打断框选
    if (marquee?.active || multiSelectedIds.size > 1) return;
    const el = inputRefs.current.get(selectedId);
    if (el && document.activeElement !== el && !menuState) {
      el.focus();
    }
  }, [selectedId, editingNoteId, menuState, marquee?.active, multiSelectedIds.size]);

  // 鼠标拖拽框选多选（在空白处或非输入控件区域按住左键拖动即可框选多个大纲节点）
  const isMarqueeOpen = marquee !== null;
  useEffect(() => {
    if (!isMarqueeOpen) return;
    // 在框选启动时一次性快照所有行几何坐标，mousemove 中用 rAF 合批查表，零循环 getBoundingClientRect()
    let rowSnapshots: Array<{ id: string; left: number; right: number; top: number; bottom: number }> | null =
      null;
    let snapshotScrollTop = containerRef.current?.scrollTop ?? 0;
    const captureSnapshots = () => {
      snapshotScrollTop = containerRef.current?.scrollTop ?? 0;
      const snaps: Array<{ id: string; left: number; right: number; top: number; bottom: number }> =
        [];
      for (const row of rows) {
        const el = rowRefs.current.get(row.id);
        if (!el) continue;
        const r = el.getBoundingClientRect();
        snaps.push({
          id: row.id,
          left: r.left,
          right: r.right,
          top: r.top,
          bottom: r.bottom,
        });
      }
      rowSnapshots = snaps;
    };

    let rafId: number | null = null;
    let latestEvent: { clientX: number; clientY: number } | null = null;

    const processMove = () => {
      rafId = null;
      const ev = latestEvent;
      const cur = marqueeRef.current;
      if (!ev || !cur) return;
      const dx = ev.clientX - cur.startX;
      const dy = ev.clientY - cur.startY;
      let isNowActive = cur.active;
      if (!isNowActive) {
        if (cur.inputRowTop !== undefined && cur.inputRowBottom !== undefined) {
          // 从输入框内按下：只有拖出当前行上下边界（跨行）时才切换为节点框选，行内拖动保留原生文字选中
          if (ev.clientY < cur.inputRowTop || ev.clientY > cur.inputRowBottom) {
            isNowActive = true;
            if (document.activeElement instanceof HTMLInputElement) {
              document.activeElement.blur();
            }
            window.getSelection()?.removeAllRanges();
          }
        } else if (Math.hypot(dx, dy) >= 5) {
          isNowActive = true;
        }
      }
      const next = {
        ...cur,
        curX: ev.clientX,
        curY: ev.clientY,
        active: isNowActive,
      };
      marqueeRef.current = next;
      setMarquee(next);

      if (!isNowActive) return;

      if (!rowSnapshots) {
        captureSnapshots();
      }
      const scrollDeltaY = (containerRef.current?.scrollTop ?? 0) - snapshotScrollTop;

      const left = Math.min(next.startX, next.curX);
      const right = Math.max(next.startX, next.curX);
      const top = Math.min(next.startY, next.curY);
      const bottom = Math.max(next.startY, next.curY);

      const hitIds: string[] = [];
      for (const snap of rowSnapshots!) {
        const adjTop = snap.top - scrollDeltaY;
        const adjBottom = snap.bottom - scrollDeltaY;
        const intersects = !(
          snap.right < left ||
          snap.left > right ||
          adjBottom < top ||
          adjTop > bottom
        );
        if (intersects) hitIds.push(snap.id);
      }

      lastMarqueeHitsRef.current = hitIds;
      if (hitIds.length > 0) {
        onSelectMultiple(hitIds, hitIds[hitIds.length - 1]!);
      }
    };

    const onMouseMove = (e: MouseEvent) => {
      latestEvent = { clientX: e.clientX, clientY: e.clientY };
      if (rafId === null) {
        rafId = window.requestAnimationFrame(processMove);
      }
    };

    const onMouseUp = (e: MouseEvent) => {
      if (rafId !== null) {
        window.cancelAnimationFrame(rafId);
        rafId = null;
      }
      const wasActive = Boolean(marqueeRef.current?.active);
      const hits = lastMarqueeHitsRef.current;
      lastMarqueeHitsRef.current = [];
      setMarquee(null);

      // 框选出多个节点松手后，自动弹出多选共性样式与操作面板（与点击圆点同款面板）
      if (wasActive && hits.length > 1) {
        const lastId = hits[hits.length - 1]!;
        const menuWidth = 256;
        const menuHeight = 320;
        const safeX =
          typeof window !== 'undefined'
            ? Math.max(8, Math.min(e.clientX, window.innerWidth - menuWidth - 12))
            : e.clientX;
        const safeY =
          typeof window !== 'undefined' && e.clientY + menuHeight > window.innerHeight
            ? Math.max(8, e.clientY - menuHeight - 8)
            : e.clientY + 8;
        setMenuState({ nodeId: lastId, x: safeX, y: safeY, isMulti: true });
      }
    };

    window.addEventListener('mousemove', onMouseMove);
    window.addEventListener('mouseup', onMouseUp);
    return () => {
      if (rafId !== null) {
        window.cancelAnimationFrame(rafId);
      }
      window.removeEventListener('mousemove', onMouseMove);
      window.removeEventListener('mouseup', onMouseUp);
    };
  }, [isMarqueeOpen, rows, onSelectMultiple]);

  useEffect(() => {
    if (!menuState) return;
    const onKey = (e: KeyboardEvent) => {
      if (e.key === 'Escape') setMenuState(null);
    };
    window.addEventListener('keydown', onKey);
    return () => window.removeEventListener('keydown', onKey);
  }, [menuState]);

  const menuNode = menuState ? doc.nodes[menuState.nodeId] : undefined;
  const menuNodeStyle = menuNode?.style ?? {};

  const isMultiMenu = Boolean(menuState?.isMulti || multiSelectedIds.size > 1);
  const menuTargetIds = isMultiMenu
    ? Array.from(multiSelectedIds)
    : menuNode
      ? [menuNode.id]
      : [];

  const patchMenuNodeStyle = (patch: Partial<MindmapNodeStyle>) => {
    if (!menuNode) return;
    if (isMultiMenu && multiSelectedIds.size > 1) {
      onBatchUpdateStyle(patch);
    } else {
      onUpdateNode(menuNode.id, { style: { ...menuNodeStyle, ...patch } });
    }
  };

  const openBulletMenuAtPoint = (nodeId: string, clientX: number, clientY: number) => {
    const keepMulti = multiSelectedIds.size > 1 && multiSelectedIds.has(nodeId);
    const menuWidth = 256;
    const menuHeight = 360;
    const safeX =
      typeof window !== 'undefined'
        ? Math.max(8, Math.min(clientX, window.innerWidth - menuWidth - 12))
        : clientX;
    const safeY =
      typeof window !== 'undefined' && clientY + menuHeight > window.innerHeight
        ? Math.max(8, clientY - menuHeight - 6)
        : clientY + 6;
    if (!keepMulti) {
      onSelect(nodeId);
    }
    setMenuState({ nodeId, x: safeX, y: safeY, isMulti: keepMulti });
  };

  const openBulletMenu = (nodeId: string, anchorEl: HTMLElement) => {
    const rect = anchorEl.getBoundingClientRect();
    openBulletMenuAtPoint(nodeId, rect.left, rect.bottom);
  };

  // 纯指针事件驱动圆点拖拽移动节点（绕开 Tauri/WebView2 原生 HTML5 DnD 限制，短按仍打开更多操作菜单）
  const startBulletPointerDrag = (
    e: React.MouseEvent<HTMLButtonElement>,
    nodeId: string
  ) => {
    if (e.button !== 0) return;
    e.stopPropagation();
    const anchorEl = e.currentTarget;
    const startX = e.clientX;
    const startY = e.clientY;
    dragPointerRef.current = {
      nodeId,
      anchorEl,
      startX,
      startY,
      isDragging: false,
    };

    // 进入拖拽时一次性缓存后代集合与候选行坐标快照，mousemove 用 rAF 合批查表
    let descendantSet: Set<string> | null = null;
    let candidateSnapshots: Array<{ id: string; top: number; bottom: number; height: number }> | null =
      null;
    let snapshotScrollTop = containerRef.current?.scrollTop ?? 0;
    let rafId: number | null = null;
    let latestPos: { x: number; y: number } | null = null;

    const collectDescendants = (root: string): Set<string> => {
      const set = new Set<string>();
      const stack = [root];
      while (stack.length > 0) {
        const cur = stack.pop()!;
        const n = doc.nodes[cur];
        if (!n) continue;
        for (const cid of n.childrenIds) {
          if (!set.has(cid)) {
            set.add(cid);
            stack.push(cid);
          }
        }
      }
      return set;
    };

    const processDragMove = () => {
      rafId = null;
      const state = dragPointerRef.current;
      const pos = latestPos;
      if (!state || !pos) return;
      if (!state.isDragging) {
        if (readOnly) return;
        if (Math.hypot(pos.x - state.startX, pos.y - state.startY) < 5) return;
        state.isDragging = true;
        setMenuState(null);
        setDraggingId(state.nodeId);

        descendantSet = collectDescendants(state.nodeId);
        snapshotScrollTop = containerRef.current?.scrollTop ?? 0;
        const snaps: Array<{ id: string; top: number; bottom: number; height: number }> = [];
        for (const r of rows) {
          if (r.id === state.nodeId || descendantSet.has(r.id)) continue;
          const el = rowRefs.current.get(r.id);
          if (!el) continue;
          const rect = el.getBoundingClientRect();
          snaps.push({
            id: r.id,
            top: rect.top,
            bottom: rect.bottom,
            height: Math.max(1, rect.height),
          });
        }
        candidateSnapshots = snaps;
      }

      setDragGhostPos({ x: pos.x, y: pos.y });
      const scrollDeltaY = (containerRef.current?.scrollTop ?? 0) - snapshotScrollTop;

      let bestTarget: { targetId: string; zone: 'before' | 'child' | 'after' } | null = null;
      for (const snap of candidateSnapshots ?? []) {
        const top = snap.top - scrollDeltaY;
        const bottom = snap.bottom - scrollDeltaY;
        if (pos.y >= top - 4 && pos.y <= bottom + 4) {
          const isRowRoot = snap.id === effectiveRootId;
          const relY = (pos.y - top) / snap.height;
          const zone: 'before' | 'child' | 'after' = isRowRoot
            ? 'child'
            : relY < 0.28
              ? 'before'
              : relY > 0.72
                ? 'after'
                : 'child';
          bestTarget = { targetId: snap.id, zone };
          break;
        }
      }
      dropStateRef.current = bestTarget;
      setDropState((prev) =>
        prev?.targetId === bestTarget?.targetId && prev?.zone === bestTarget?.zone
          ? prev
          : bestTarget
      );
    };

    const onMove = (ev: MouseEvent) => {
      latestPos = { x: ev.clientX, y: ev.clientY };
      if (rafId === null) {
        rafId = window.requestAnimationFrame(processDragMove);
      }
    };

    const onUp = () => {
      if (rafId !== null) {
        window.cancelAnimationFrame(rafId);
        rafId = null;
      }
      window.removeEventListener('mousemove', onMove);
      window.removeEventListener('mouseup', onUp);
      const state = dragPointerRef.current;
      const finalDrop = dropStateRef.current;
      dragPointerRef.current = null;
      setDraggingId(null);
      setDragGhostPos(null);
      setDropState(null);
      dropStateRef.current = null;

      if (!state) return;
      if (state.isDragging) {
        if (
          finalDrop &&
          finalDrop.targetId !== state.nodeId &&
          !(descendantSet ? descendantSet.has(finalDrop.targetId) : isDescendantOf(doc, finalDrop.targetId, state.nodeId))
        ) {
          onMoveNode(state.nodeId, finalDrop.targetId, finalDrop.zone);
        }
      } else {
        openBulletMenu(state.nodeId, state.anchorEl);
      }
    };

    window.addEventListener('mousemove', onMove);
    window.addEventListener('mouseup', onUp);
  };

  return (
    <div
      ref={containerRef}
      role="tree"
      tabIndex={0}
      aria-label={t('outline.ariaLabel')}
      onContextMenu={(e) => e.preventDefault()}
      onMouseDown={(e) => {
        if (e.button !== 0) return;
        const target = e.target as HTMLElement | null;
        if (target && (target.tagName === 'TEXTAREA' || target.closest('button, a'))) {
          return;
        }
        setMenuState(null);
        if (target?.tagName === 'INPUT') {
          const rowEl = target.closest<HTMLElement>('[role="treeitem"]');
          const rect = rowEl?.getBoundingClientRect();
          setMarquee({
            startX: e.clientX,
            startY: e.clientY,
            curX: e.clientX,
            curY: e.clientY,
            active: false,
            inputRowTop: rect?.top,
            inputRowBottom: rect?.bottom,
          });
          return;
        }
        setEditingNoteId(null);
        setMarquee({
          startX: e.clientX,
          startY: e.clientY,
          curX: e.clientX,
          curY: e.clientY,
          active: false,
        });
      }}
      onKeyDown={(e) => {
        if (e.nativeEvent.isComposing || e.keyCode === 229) return;
        const target = e.target as HTMLElement | null;
        if (target && (target.tagName === 'INPUT' || target.tagName === 'TEXTAREA')) return;
        const activeTargets =
          multiSelectedIds.size > 1 ? Array.from(multiSelectedIds) : [selectedId];
        if (onStyleShortcut(e, activeTargets)) return;
        const mod = e.metaKey || e.ctrlKey;
        if (!readOnly && (e.key === 'Delete' || (mod && e.shiftKey && e.key === 'Backspace'))) {
          e.preventDefault();
          onDeleteSubtree(selectedId);
        } else if (!readOnly && mod && e.key === 'Enter') {
          e.preventDefault();
          for (const id of activeTargets) onToggleTask(id);
        }
      }}
      className={`sedge-scroll relative flex-1 overflow-y-auto px-6 py-8 pb-24 outline-none ${
        marquee?.active || draggingId ? 'select-none' : ''
      } ${isDark ? 'bg-[#0F172A]' : 'bg-white'}`}
    >
      <div className="mx-auto max-w-3xl">
        {rows.map((row, idx) => {
          const node = doc.nodes[row.id];
          if (!node) return null;
          const isRoot = row.id === effectiveRootId;
          const isSelected = row.id === selectedId;
          const isMultiHit = multiSelectedIds.size > 1 && multiSelectedIds.has(row.id);
          const isMenuOpen = menuState?.nodeId === row.id;
          const hasChildren = node.childrenIds.length > 0;
          const isDraggingThis = draggingId === row.id;
          const isDropBefore = dropState?.targetId === row.id && dropState.zone === 'before';
          const isDropAfter = dropState?.targetId === row.id && dropState.zone === 'after';
          const isDropChild = dropState?.targetId === row.id && dropState.zone === 'child';

          const style = node.style;
          const customBg = style?.highlightColor;
          const customFontSize = style?.fontSize;
          const isBold = style?.bold ?? false;
          const isItalic = style?.italic ?? false;
          const isUnderline = style?.underline ?? false;
          const isStrike = style?.strikethrough ?? Boolean(node.task?.checked);

          return (
            <div
              key={row.id}
              ref={(el) => {
                if (el) rowRefs.current.set(row.id, el);
                else rowRefs.current.delete(row.id);
              }}
              role="treeitem"
              aria-selected={isSelected}
              aria-expanded={hasChildren ? !node.collapsed : undefined}
              style={{ paddingLeft: `${isRoot ? 0 : (row.depth - 1) * 24}px` }}
              className={`group relative transition-opacity ${isDraggingThis ? 'opacity-40' : ''}`}
            >
              {/* 层级垂直引导线：精准对齐每一级祖先圆点正下方，悬停整条高亮，点击可快速折叠对应分支 */}
              {!isRoot &&
                row.ancestorIds.map((ancestorId, levelIdx) => {
                  const isGuideHovered = hoveredGuideAncestorId === ancestorId;
                  return (
                    <button
                      key={`${row.id}-guide-${ancestorId}`}
                      type="button"
                      tabIndex={-1}
                      aria-label={t('outline.collapseLevelBranch')}
                      title={t('outline.collapseBranch')}
                      onMouseEnter={() => setHoveredGuideAncestorId(ancestorId)}
                      onMouseLeave={() =>
                        setHoveredGuideAncestorId((cur) => (cur === ancestorId ? null : cur))
                      }
                      onMouseDown={(e) => e.stopPropagation()}
                      onClick={(e) => {
                        e.stopPropagation();
                        onToggleCollapse(ancestorId);
                      }}
                      style={{ left: `${levelIdx * 24 + 7}px` }}
                      className="absolute top-0 bottom-0 z-10 flex w-2.5 justify-center cursor-pointer"
                    >
                      <span
                        className={`h-full w-px transition-colors ${
                          isGuideHovered
                            ? 'bg-blue-500'
                            : isDark
                              ? 'bg-slate-700/80'
                              : 'bg-slate-200'
                        }`}
                      />
                    </button>
                  );
                })}
              {/* 拖拽插入指示线 */}
              {isDropBefore && (
                <div className="pointer-events-none absolute -top-0.5 right-2 left-6 z-20 h-0.5 rounded-full bg-blue-500 shadow-[0_0_4px_rgba(59,130,246,0.8)]" />
              )}
              {isDropAfter && (
                <div className="pointer-events-none absolute -bottom-0.5 right-2 left-6 z-20 h-0.5 rounded-full bg-blue-500 shadow-[0_0_4px_rgba(59,130,246,0.8)]" />
              )}

              <div
                onClick={(e) => onSelect(row.id, e.shiftKey || e.ctrlKey || e.metaKey)}
                onContextMenu={(e) => {
                  e.preventDefault();
                  e.stopPropagation();
                  if (!isRoot) {
                    openBulletMenuAtPoint(row.id, e.clientX, e.clientY);
                  }
                }}
                className={`relative flex items-center gap-1 rounded-lg px-2 transition-colors ${
                  isRoot ? 'py-1.5 mb-2' : 'py-0.5'
                } ${
                  isDropChild
                    ? 'bg-blue-500/12 ring-1 ring-blue-500/50'
                    : isMultiHit
                      ? 'bg-blue-500/12 ring-1 ring-blue-400/40'
                      : isMenuOpen
                        ? 'bg-blue-500/10'
                        : ''
                }`}
              >
                {/* 左侧实心折叠/展开小三角：中心与上一级引导线同轴，显示时以同色背景在引导线上腾出干净空隙 */}
                {!isRoot && hasChildren && (
                  <button
                    type="button"
                    onMouseDown={(e) => e.stopPropagation()}
                    onClick={(e) => {
                      e.stopPropagation();
                      onToggleCollapse(row.id);
                    }}
                    aria-label={node.collapsed ? t('outline.expand') : t('outline.collapse')}
                    style={{ left: '-22px' }}
                    className={`absolute top-1/2 z-20 flex h-5 w-5 -translate-y-1/2 items-center justify-center rounded-sm transition-opacity cursor-pointer ${
                      isDark
                        ? 'bg-[#0F172A] text-slate-300 hover:text-white'
                        : 'bg-white text-slate-600 hover:text-slate-900'
                    } ${node.collapsed ? 'opacity-100' : 'opacity-0 group-hover:opacity-100'}`}
                  >
                    <svg
                      width="12"
                      height="12"
                      viewBox="0 0 12 12"
                      fill="currentColor"
                      className={`transition-transform duration-150 ${
                        node.collapsed ? '-rotate-90' : 'rotate-0'
                      }`}
                    >
                      <path d="M2 3.5L6 8.5L10 3.5H2Z" />
                    </svg>
                  </button>
                )}

                {/* 前置圆点 · ：与顶部标题左对齐，按住拖拽移动节点 / 短按点击更多操作 */}
                {!isRoot && (
                  <div className="group/bullet relative -ml-1.5 flex shrink-0 items-center justify-center">
                    <button
                      type="button"
                      onMouseDown={(e) => startBulletPointerDrag(e, row.id)}
                      onClick={(e) => e.stopPropagation()}
                      aria-label={t('outline.bulletAriaLabel')}
                      className={`flex h-5 w-5 items-center justify-center rounded-full transition-colors cursor-grab active:cursor-grabbing ${
                        isMenuOpen
                          ? 'bg-blue-500/15'
                          : 'hover:bg-slate-400/25'
                      }`}
                    >
                      <span
                        className={`h-1.5 w-1.5 rounded-full transition-colors ${
                          isMenuOpen
                            ? 'bg-blue-600'
                            : node.collapsed
                              ? 'ring-2 ring-slate-400/50 bg-[var(--fg-primary)]'
                              : 'bg-[var(--fg-primary)]/75 group-hover/bullet:bg-[var(--fg-primary)]'
                        }`}
                      />
                    </button>

                    {/* 悬停双行深色提示气泡（未展开菜单且未拖拽时显示） */}
                    {!isMenuOpen && !draggingId && (
                      <div className="pointer-events-none invisible absolute bottom-full left-1/2 z-30 mb-1.5 -translate-x-1/2 whitespace-nowrap rounded-lg bg-[#1F2329] px-2.5 py-1.5 text-center text-[11px] leading-[1.45] text-white opacity-0 shadow-lg transition-opacity duration-150 group-hover/bullet:visible group-hover/bullet:opacity-100">
                        <div>{t('outline.dragToMove')}</div>
                        <div>{t('outline.clickForMore')}</div>
                        <div className="absolute top-full left-1/2 -translate-x-1/2 border-4 border-transparent border-t-[#1F2329]" />
                      </div>
                    )}
                  </div>
                )}

                {/* 待办勾选 */}
                {node.task && (
                  <button
                    type="button"
                    disabled={readOnly}
                    onClick={(e) => {
                      e.stopPropagation();
                      onToggleTask(row.id);
                    }}
                    className={`ml-0.5 flex h-4 w-4 shrink-0 items-center justify-center rounded border cursor-pointer ${
                      node.task.checked
                        ? 'border-emerald-500 bg-emerald-500 text-white'
                        : 'border-[var(--border-strong)]'
                    }`}
                  >
                    {node.task.checked && <Check className="h-3 w-3 stroke-[2.5]" />}
                  </button>
                )}

                {/* 图标标记 */}
                {node.markers && node.markers.length > 0 && (
                  <div className="ml-0.5 flex shrink-0 items-center gap-1">
                    {node.markers.map((mid) => (
                      <MindmapMarkerIcon key={mid} id={mid} size={16} />
                    ))}
                  </div>
                )}

                {/* 文本输入框（有高亮色时仅贴合文字本身，不拉通整行） */}
                <div className="relative min-w-0 flex-1">
                  {customBg && node.text && (
                    <span
                      aria-hidden="true"
                      style={{
                        backgroundColor: customBg,
                        ...(customFontSize ? { fontSize: `${customFontSize}px` } : {}),
                      }}
                      className={`pointer-events-none absolute top-1/2 left-0 max-w-full -translate-y-1/2 overflow-hidden rounded leading-6 text-transparent whitespace-pre select-none ${
                        isRoot
                          ? 'px-1 text-2xl font-bold'
                          : !customFontSize
                            ? row.depth === 1
                              ? 'px-1.5 text-[15px]'
                              : 'px-1.5 text-[14px]'
                            : 'px-1.5'
                      } ${isBold ? 'font-semibold' : 'font-normal'} ${isItalic ? 'italic' : ''}`}
                    >
                      {node.text}
                    </span>
                  )}
                  <input
                    ref={(el) => {
                      if (el) inputRefs.current.set(row.id, el);
                      else inputRefs.current.delete(row.id);
                    }}
                    readOnly={readOnly}
                    value={textDraft && textDraft.id === row.id ? textDraft.value : node.text}
                    placeholder={isRoot ? t('defaults.centralTopic') : undefined}
                    onFocus={() => {
                      if (textDraftRef.current && textDraftRef.current.id !== row.id) {
                        flushTextDraft();
                      }
                      onSelect(row.id);
                    }}
                    onChange={(e) => {
                      const val = e.target.value;
                      const next = { id: row.id, value: val };
                      textDraftRef.current = next;
                      setTextDraft(next);
                      if (textCommitTimerRef.current !== null) {
                        window.clearTimeout(textCommitTimerRef.current);
                      }
                      textCommitTimerRef.current = window.setTimeout(() => {
                        flushTextDraft();
                      }, 280);
                    }}
                    onBlur={() => {
                      if (textDraftRef.current?.id === row.id) {
                        flushTextDraft();
                      }
                    }}
                    onKeyDown={(e) => {
                      e.stopPropagation();
                      if (e.nativeEvent.isComposing || e.keyCode === 229) return;
                      if (e.key === 'Enter' || e.key === 'Tab') {
                        if (textDraftRef.current?.id === row.id) {
                          flushTextDraft();
                        }
                      }
                      const mod = e.metaKey || e.ctrlKey;
                      const key = e.key.toLowerCase();
                      const activeTargets =
                        multiSelectedIds.size > 1 ? Array.from(multiSelectedIds) : [row.id];

                      // 展开/折叠：Alt + . ；全部展开/折叠：Alt + Shift + .
                      if (e.altKey && !mod && (e.key === '.' || e.key === '>' || e.code === 'Period')) {
                        e.preventDefault();
                        if (e.shiftKey) onToggleAllCollapse();
                        else onToggleCollapse(row.id);
                        return;
                      }
                      // 进入当前节点：Ctrl + ]
                      if (mod && !e.altKey && e.key === ']' && !isRoot) {
                        e.preventDefault();
                        onFocusBranch(row.id);
                        return;
                      }
                      // 向上/向下多选：Shift + ↑ / ↓
                      if (e.shiftKey && !mod && !e.altKey && (e.key === 'ArrowUp' || e.key === 'ArrowDown')) {
                        const targetIdx = e.key === 'ArrowUp' ? idx - 1 : idx + 1;
                        if (targetIdx >= 0 && targetIdx < rows.length) {
                          e.preventDefault();
                          const nextId = rows[targetIdx]!.id;
                          const nextSet = new Set(multiSelectedIds);
                          nextSet.add(row.id);
                          nextSet.add(nextId);
                          onSelectMultiple(Array.from(nextSet), nextId);
                        }
                        return;
                      }
                      // 全选节点：Ctrl + A（输入为空或已全选当前行文字时扩展到全选所有节点）
                      if (mod && !e.altKey && !e.shiftKey && key === 'a') {
                        const el = e.currentTarget;
                        const allTextSelected =
                          el.value.length === 0 ||
                          (el.selectionStart === 0 && el.selectionEnd === el.value.length);
                        if (allTextSelected) {
                          e.preventDefault();
                          onSelectMultiple(
                            rows.map((r) => r.id),
                            row.id
                          );
                          return;
                        }
                      }

                      if (readOnly) return;

                      // 撤销 / 重做
                      if (mod && !e.altKey && key === 'z') {
                        e.preventDefault();
                        if (e.shiftKey) onRedo();
                        else onUndo();
                        return;
                      }
                      if (mod && !e.altKey && key === 'y') {
                        e.preventDefault();
                        onRedo();
                        return;
                      }
                      // 节点样式快捷键（高亮、加粗/斜体/下划线、H1-H3/正文）
                      if (onStyleShortcut(e, activeTargets)) {
                        return;
                      }
                      // 删除节点：Ctrl + Shift + Backspace / Delete
                      if (mod && e.shiftKey && (e.key === 'Backspace' || e.key === 'Delete')) {
                        e.preventDefault();
                        if (!isRoot || multiSelectedIds.size > 1) {
                          onDeleteSubtree(row.id);
                        }
                        return;
                      }
                      // 创建副本：Ctrl + D
                      if (mod && !e.altKey && !e.shiftKey && key === 'd' && !isRoot) {
                        e.preventDefault();
                        onDuplicate(row.id);
                        return;
                      }
                      // 向上/向下移动节点：Ctrl + Shift + ↑ / ↓ 或 Alt + ↑ / ↓
                      if (
                        ((mod && e.shiftKey && !e.altKey) || (e.altKey && !mod && !e.shiftKey)) &&
                        (e.key === 'ArrowUp' || e.key === 'ArrowDown') &&
                        !isRoot
                      ) {
                        e.preventDefault();
                        onReorderSibling(row.id, e.key === 'ArrowUp' ? 'up' : 'down');
                        return;
                      }
                      if (e.key === 'Enter' && e.shiftKey) {
                        e.preventDefault();
                        setEditingNoteId(row.id);
                      } else if (e.key === 'Enter' && mod) {
                        e.preventDefault();
                        onToggleTask(row.id);
                      } else if (e.key === 'Enter') {
                        e.preventDefault();
                        if (isRoot) onAddChild(row.id);
                        else onAddSibling(row.id);
                      } else if (e.key === 'Tab') {
                        e.preventDefault();
                        if (e.shiftKey) onOutdent(row.id);
                        else onIndent(row.id);
                      } else if (e.key === 'Backspace' && !node.text && !isRoot) {
                        e.preventDefault();
                        onDeleteSingle(row.id);
                      } else if (e.key === 'ArrowUp' && idx > 0) {
                        e.preventDefault();
                        onSelect(rows[idx - 1]!.id);
                      } else if (e.key === 'ArrowDown' && idx < rows.length - 1) {
                        e.preventDefault();
                        onSelect(rows[idx + 1]!.id);
                      }
                    }}
                    style={{
                      ...(style?.textColor ? { color: style.textColor } : {}),
                      ...(customFontSize ? { fontSize: `${customFontSize}px` } : {}),
                    }}
                    className={`selectable-text relative w-full rounded bg-transparent leading-6 outline-none ${
                      isRoot
                        ? 'px-0 text-2xl font-bold text-[var(--fg-primary)] py-1'
                        : !customFontSize
                          ? row.depth === 1
                            ? 'px-1.5 text-[15px] text-[var(--fg-primary)]'
                            : 'px-1.5 text-[14px] text-[var(--fg-primary)]'
                          : 'px-1.5 text-[var(--fg-primary)]'
                    } ${isBold ? 'font-semibold' : 'font-normal'} ${isItalic ? 'italic' : ''} ${
                      isUnderline ? 'underline' : ''
                    } ${isStrike ? 'line-through opacity-60' : ''}`}
                  />
                </div>

                {/* 标签与链接 */}
                <div className="flex shrink-0 items-center gap-1">
                  {node.tags?.map((tag) => (
                    <span
                      key={tag}
                      className="rounded-full bg-indigo-500/12 px-1.5 py-0.5 text-[10px] font-medium text-indigo-600 dark:text-indigo-300"
                    >
                      #{tag}
                    </span>
                  ))}
                  {node.docLink && (
                    <button
                      type="button"
                      onClick={(e) => {
                        e.stopPropagation();
                        onOpenDocLink?.(node.docLink!);
                      }}
                      title={node.docLink}
                      className="rounded p-1 text-blue-500 hover:bg-blue-500/10 cursor-pointer"
                    >
                      <Link2 className="h-3 w-3" />
                    </button>
                  )}
                  {node.externalUrl && (
                    <a
                      href={node.externalUrl}
                      target="_blank"
                      rel="noopener noreferrer"
                      onClick={(e) => e.stopPropagation()}
                      title={node.externalUrl}
                      className="rounded p-1 text-emerald-600 hover:bg-emerald-500/10"
                    >
                      <ExternalLink className="h-3 w-3" />
                    </a>
                  )}
                  {!readOnly && (
                    <button
                      type="button"
                      onClick={(e) => {
                        e.stopPropagation();
                        onAddChild(row.id);
                      }}
                      title={t('outline.addChild')}
                      className="rounded p-1 text-[var(--fg-muted)] opacity-0 hover:bg-[var(--bg-hover)] hover:text-[var(--fg-primary)] group-hover:opacity-100 cursor-pointer"
                    >
                      <Plus className="h-3.5 w-3.5" />
                    </button>
                  )}
                </div>
              </div>

              {/* 备注/描述副行：圆点正下方垂直引导线 + 无边框直接输入（参考幕布/飞书风格） */}
              {(node.note || editingNoteId === row.id) && (
                <div
                  className={`relative mt-0 mb-1 pr-4 ${isRoot ? 'pl-2' : 'pl-8'}`}
                >
                  {!isRoot && (
                    <div
                      aria-hidden="true"
                      className="pointer-events-none absolute top-1 bottom-1 left-[11.5px] w-px bg-[var(--border-strong)]/65"
                    />
                  )}
                  <textarea
                    ref={(el) => {
                      if (el) {
                        noteInputRefs.current.set(row.id, el);
                        el.style.height = 'auto';
                        el.style.height = `${el.scrollHeight}px`;
                      } else {
                        noteInputRefs.current.delete(row.id);
                      }
                    }}
                    rows={1}
                    readOnly={readOnly}
                    value={noteDraft && noteDraft.id === row.id ? noteDraft.value : (node.note ?? '')}
                    placeholder={t('node.notePlaceholder')}
                    onFocus={() => {
                      if (noteDraftRef.current && noteDraftRef.current.id !== row.id) {
                        flushNoteDraft();
                      }
                      onSelect(row.id);
                      if (!readOnly) setEditingNoteId(row.id);
                    }}
                    onChange={(e) => {
                      e.currentTarget.style.height = 'auto';
                      e.currentTarget.style.height = `${e.currentTarget.scrollHeight}px`;
                      const val = e.target.value;
                      const next = { id: row.id, value: val };
                      noteDraftRef.current = next;
                      setNoteDraft(next);
                      if (noteCommitTimerRef.current !== null) {
                        window.clearTimeout(noteCommitTimerRef.current);
                      }
                      noteCommitTimerRef.current = window.setTimeout(() => {
                        flushNoteDraft();
                      }, 280);
                    }}
                    onBlur={() => {
                      if (noteDraftRef.current?.id === row.id) {
                        flushNoteDraft();
                      }
                      if (editingNoteId === row.id) setEditingNoteId(null);
                    }}
                    onKeyDown={(e) => {
                      e.stopPropagation();
                      if (e.nativeEvent.isComposing || e.keyCode === 229) return;
                      if (e.key === 'Escape') {
                        e.preventDefault();
                        setEditingNoteId(null);
                        inputRefs.current.get(row.id)?.focus();
                      } else if (e.key === 'Backspace' && !node.note) {
                        e.preventDefault();
                        setEditingNoteId(null);
                        inputRefs.current.get(row.id)?.focus();
                      } else if (e.key === 'Enter' && (e.shiftKey || !e.ctrlKey)) {
                        e.preventDefault();
                        setEditingNoteId(null);
                        inputRefs.current.get(row.id)?.focus();
                      }
                    }}
                    className="selectable-text block w-full resize-none overflow-hidden border-0 bg-transparent p-0 text-[13px] leading-relaxed text-[var(--fg-muted)] placeholder:text-[var(--fg-muted)]/55 outline-none"
                  />
                </div>
              )}
            </div>
          );
        })}
      </div>

      {/* 拖拽移动节点时的跟随幽灵胶囊 */}
      {draggingId && dragGhostPos && doc.nodes[draggingId] && (
        <div
          aria-hidden="true"
          style={{
            left: `${dragGhostPos.x + 12}px`,
            top: `${dragGhostPos.y - 14}px`,
          }}
          className="pointer-events-none fixed z-50 max-w-[220px] truncate rounded-lg border border-blue-500/40 bg-[var(--bg-elevated)]/95 px-2.5 py-1 text-xs font-medium text-[var(--fg-primary)] shadow-lg backdrop-blur-sm"
        >
          {doc.nodes[draggingId]!.text || t('defaults.untitledNode')}
        </div>
      )}

      {/* 鼠标拖拽框选多选矩形 */}
      {marquee?.active && (
        <div
          aria-hidden="true"
          style={{
            left: `${Math.min(marquee.startX, marquee.curX)}px`,
            top: `${Math.min(marquee.startY, marquee.curY)}px`,
            width: `${Math.abs(marquee.curX - marquee.startX)}px`,
            height: `${Math.abs(marquee.curY - marquee.startY)}px`,
          }}
          className="pointer-events-none fixed z-40 rounded border border-blue-500/60 bg-blue-500/12"
        />
      )}

      {/* 点击圆点弹出的「更多操作」面板（样式 + 常用） */}
      {menuState && menuNode && (
        <>
          <div
            className="fixed inset-0 z-40"
            onClick={() => setMenuState(null)}
            onContextMenu={(e) => {
              e.preventDefault();
              setMenuState(null);
            }}
          />
          <div
            style={{ left: `${menuState.x}px`, top: `${menuState.y}px` }}
            onKeyDown={(e) => e.stopPropagation()}
            className="fixed z-50 min-w-64 max-w-[300px] rounded-2xl border border-[var(--border-default)] bg-[var(--bg-elevated)] p-3 text-xs shadow-[var(--shadow-lg)]"
          >
            {!readOnly && (
              <>
                <div className="mb-2 flex items-center justify-between gap-2 text-[11px] font-medium text-[var(--fg-muted)]">
                  <span className="truncate">{t('outline.styleSection')}</span>
                  {isMultiMenu && (
                    <span className="shrink-0 whitespace-nowrap rounded-full bg-[var(--accent)]/12 px-2 py-0.5 text-[10px] text-[var(--accent)] tabular-nums">
                      {t('outline.selectedCount', { count: menuTargetIds.length })}
                    </span>
                  )}
                </div>

                {/* 7 色高亮 A 按钮 */}
                <div className="mb-2.5 flex items-center justify-between gap-1">
                  {OUTLINE_COLOR_SWATCHES.map((sw) => {
                    const isDefault = sw.id === 'default';
                    const active = isDefault
                      ? !menuNodeStyle.highlightColor
                      : menuNodeStyle.highlightColor === sw.bg;
                    return (
                      <button
                        key={sw.id}
                        type="button"
                        title={t(`outline.swatches.${sw.id}`)}
                        onClick={() =>
                          patchMenuNodeStyle({ highlightColor: isDefault ? undefined : sw.bg })
                        }
                        style={{ backgroundColor: sw.bg }}
                        className={`flex h-7 w-7 items-center justify-center rounded-md text-xs font-semibold text-slate-800 transition-transform hover:scale-105 cursor-pointer ${
                          active ? 'ring-2 ring-[var(--accent)] ring-offset-1' : ''
                        }`}
                      >
                        A
                      </button>
                    );
                  })}
                </div>

                {/* H1 H2 H3 B I U S */}
                <div className="mb-3 flex items-center justify-between gap-0.5">
                  {HEADING_PRESETS.map((h) => {
                    const active = menuNodeStyle.fontSize === h.size;
                    return (
                      <button
                        key={h.label}
                        type="button"
                        title={t('outline.headingTitle', { label: h.label })}
                        onClick={() =>
                          patchMenuNodeStyle({ fontSize: active ? undefined : h.size })
                        }
                        className={`flex h-7 w-7 items-center justify-center rounded-lg text-xs font-semibold transition-colors cursor-pointer ${
                          active
                            ? 'bg-[var(--accent)]/15 text-[var(--accent)]'
                            : 'text-[var(--fg-primary)] hover:bg-[var(--bg-hover)]'
                        }`}
                      >
                        {h.label}
                      </button>
                    );
                  })}
                  <button
                    type="button"
                    title={t('textStyle.bold')}
                    onClick={() => patchMenuNodeStyle({ bold: !menuNodeStyle.bold })}
                    className={`flex h-7 w-7 items-center justify-center rounded-lg transition-colors cursor-pointer ${
                      menuNodeStyle.bold
                        ? 'bg-[var(--accent)]/15 text-[var(--accent)]'
                        : 'text-[var(--fg-primary)] hover:bg-[var(--bg-hover)]'
                    }`}
                  >
                    <Bold className="h-3.5 w-3.5" />
                  </button>
                  <button
                    type="button"
                    title={t('textStyle.italic')}
                    onClick={() => patchMenuNodeStyle({ italic: !menuNodeStyle.italic })}
                    className={`flex h-7 w-7 items-center justify-center rounded-lg transition-colors cursor-pointer ${
                      menuNodeStyle.italic
                        ? 'bg-[var(--accent)]/15 text-[var(--accent)]'
                        : 'text-[var(--fg-primary)] hover:bg-[var(--bg-hover)]'
                    }`}
                  >
                    <Italic className="h-3.5 w-3.5" />
                  </button>
                  <button
                    type="button"
                    title={t('textStyle.underline')}
                    onClick={() => patchMenuNodeStyle({ underline: !menuNodeStyle.underline })}
                    className={`flex h-7 w-7 items-center justify-center rounded-lg transition-colors cursor-pointer ${
                      menuNodeStyle.underline
                        ? 'bg-[var(--accent)]/15 text-[var(--accent)]'
                        : 'text-[var(--fg-primary)] hover:bg-[var(--bg-hover)]'
                    }`}
                  >
                    <Underline className="h-3.5 w-3.5" />
                  </button>
                  <button
                    type="button"
                    title={t('textStyle.strikethrough')}
                    onClick={() =>
                      patchMenuNodeStyle({ strikethrough: !menuNodeStyle.strikethrough })
                    }
                    className={`flex h-7 w-7 items-center justify-center rounded-lg transition-colors cursor-pointer ${
                      menuNodeStyle.strikethrough
                        ? 'bg-[var(--accent)]/15 text-[var(--accent)]'
                        : 'text-[var(--fg-primary)] hover:bg-[var(--bg-hover)]'
                    }`}
                  >
                    <Strikethrough className="h-3.5 w-3.5" />
                  </button>
                </div>

                <div className="mb-1.5 text-[11px] font-medium text-[var(--fg-muted)]">
                  {t('outline.commonSection')}
                </div>
              </>
            )}

            <div className="space-y-0.5">
              {isMultiMenu ? (
                <>
                  {!readOnly && (
                    <button
                      type="button"
                      onClick={() => {
                        onBatchToggleTask(menuTargetIds);
                        setMenuState(null);
                      }}
                      className="flex w-full items-center justify-between gap-2 rounded-lg px-2 py-1.5 text-left text-[var(--fg-primary)] hover:bg-[var(--bg-hover)] cursor-pointer"
                    >
                      <span className="inline-flex min-w-0 items-center gap-2">
                        <CheckSquare className="h-3.5 w-3.5 shrink-0 text-indigo-500" />
                        <span className="truncate">{t('outline.toggleComplete')}</span>
                      </span>
                      <span className="shrink-0 whitespace-nowrap text-[11px] text-[var(--fg-muted)]">Ctrl+Enter</span>
                    </button>
                  )}

                  <button
                    type="button"
                    onClick={() => {
                      onCopy(menuNode.id);
                      setMenuState(null);
                    }}
                    className="flex w-full items-center justify-between gap-2 rounded-lg px-2 py-1.5 text-left text-[var(--fg-primary)] hover:bg-[var(--bg-hover)] cursor-pointer"
                  >
                    <span className="inline-flex min-w-0 items-center gap-2">
                      <Copy className="h-3.5 w-3.5 shrink-0 text-sky-500" />
                      <span className="truncate">{t('outline.copySelected')}</span>
                    </span>
                    <span className="shrink-0 whitespace-nowrap text-[11px] text-[var(--fg-muted)]">Ctrl+C</span>
                  </button>

                  {!readOnly && (
                    <>
                      <button
                        type="button"
                        disabled={!hasClipboard}
                        onClick={() => {
                          onPaste(menuNode.id);
                          setMenuState(null);
                        }}
                        className="flex w-full items-center justify-between gap-2 rounded-lg px-2 py-1.5 text-left text-[var(--fg-primary)] hover:bg-[var(--bg-hover)] disabled:opacity-40 cursor-pointer"
                      >
                        <span className="inline-flex min-w-0 items-center gap-2">
                          <ClipboardPaste className="h-3.5 w-3.5 shrink-0 text-emerald-500" />
                          <span className="truncate">{t('outline.pasteAsChild')}</span>
                        </span>
                        <span className="shrink-0 whitespace-nowrap text-[11px] text-[var(--fg-muted)]">Ctrl+V</span>
                      </button>

                      <button
                        type="button"
                        onClick={() => {
                          onDeleteSubtree(menuNode.id);
                          setMenuState(null);
                        }}
                        className="flex w-full items-center justify-between gap-2 rounded-lg px-2 py-1.5 text-left text-[var(--fg-primary)] hover:bg-[var(--danger-soft)] hover:text-[var(--danger)] cursor-pointer"
                      >
                        <span className="inline-flex min-w-0 items-center gap-2">
                          <Trash2 className="h-3.5 w-3.5 shrink-0 text-orange-500" />
                          <span className="truncate">{t('outline.batchDelete')}</span>
                        </span>
                        <span className="shrink-0 whitespace-nowrap text-[11px] text-[var(--fg-muted)]">Delete</span>
                      </button>
                    </>
                  )}
                </>
              ) : (
                <>
                  {!readOnly && (
                    <>
                      <button
                        type="button"
                        onClick={() => {
                          const targetId = menuNode.id;
                          setMenuState(null);
                          setEditingNoteId(targetId);
                        }}
                        className="flex w-full items-center justify-between gap-2 rounded-lg px-2 py-1.5 text-left text-[var(--fg-primary)] hover:bg-[var(--bg-hover)] cursor-pointer"
                      >
                        <span className="inline-flex min-w-0 items-center gap-2">
                          <StickyNote className="h-3.5 w-3.5 shrink-0 text-orange-500" />
                          <span className="truncate">{t('outline.editDescription')}</span>
                        </span>
                        <span className="shrink-0 whitespace-nowrap text-[11px] text-[var(--fg-muted)]">Shift+Enter</span>
                      </button>

                      <button
                        type="button"
                        onClick={() => {
                          onToggleTask(menuNode.id);
                          setMenuState(null);
                        }}
                        className="flex w-full items-center justify-between gap-2 rounded-lg px-2 py-1.5 text-left text-[var(--fg-primary)] hover:bg-[var(--bg-hover)] cursor-pointer"
                      >
                        <span className="inline-flex min-w-0 items-center gap-2">
                          <CheckSquare className="h-3.5 w-3.5 shrink-0 text-indigo-500" />
                          <span className="truncate">
                            {menuNode.task?.checked
                              ? t('outline.markIncomplete')
                              : t('outline.markComplete')}
                          </span>
                        </span>
                        <span className="shrink-0 whitespace-nowrap text-[11px] text-[var(--fg-muted)]">Ctrl+Enter</span>
                      </button>

                      <button
                        type="button"
                        onClick={() => {
                          onAddChild(menuNode.id);
                          setMenuState(null);
                        }}
                        className="flex w-full items-center justify-between gap-2 rounded-lg px-2 py-1.5 text-left text-[var(--fg-primary)] hover:bg-[var(--bg-hover)] cursor-pointer"
                      >
                        <span className="inline-flex min-w-0 items-center gap-2">
                          <Plus className="h-3.5 w-3.5 shrink-0 text-emerald-500" />
                          <span className="truncate">{t('outline.addChild')}</span>
                        </span>
                        <span className="shrink-0 whitespace-nowrap text-[11px] text-[var(--fg-muted)]">Tab</span>
                      </button>
                    </>
                  )}

                  <button
                    type="button"
                    onClick={() => {
                      onFocusBranch(menuNode.id);
                      setMenuState(null);
                    }}
                    className="flex w-full items-center justify-between gap-2 rounded-lg px-2 py-1.5 text-left text-[var(--fg-primary)] hover:bg-[var(--bg-hover)] cursor-pointer"
                  >
                    <span className="inline-flex min-w-0 items-center gap-2">
                      <LogIn className="h-3.5 w-3.5 shrink-0 text-blue-500" />
                      <span className="truncate">{t('outline.focusNode')}</span>
                    </span>
                    <span className="shrink-0 whitespace-nowrap text-[11px] text-[var(--fg-muted)]">Ctrl+]</span>
                  </button>

                  <button
                    type="button"
                    onClick={() => {
                      onCopy(menuNode.id);
                      setMenuState(null);
                    }}
                    className="flex w-full items-center justify-between gap-2 rounded-lg px-2 py-1.5 text-left text-[var(--fg-primary)] hover:bg-[var(--bg-hover)] cursor-pointer"
                  >
                    <span className="inline-flex min-w-0 items-center gap-2">
                      <Copy className="h-3.5 w-3.5 shrink-0 text-sky-500" />
                      <span className="truncate">{t('outline.copy')}</span>
                    </span>
                    <span className="shrink-0 whitespace-nowrap text-[11px] text-[var(--fg-muted)]">Ctrl+C</span>
                  </button>

                  {!readOnly && (
                    <>
                      {hasClipboard && (
                        <button
                          type="button"
                          onClick={() => {
                            onPaste(menuNode.id);
                            setMenuState(null);
                          }}
                          className="flex w-full items-center justify-between gap-2 rounded-lg px-2 py-1.5 text-left text-[var(--fg-primary)] hover:bg-[var(--bg-hover)] cursor-pointer"
                        >
                          <span className="inline-flex min-w-0 items-center gap-2">
                            <ClipboardPaste className="h-3.5 w-3.5 shrink-0 text-emerald-500" />
                            <span className="truncate">{t('outline.pasteAsChild')}</span>
                          </span>
                          <span className="shrink-0 whitespace-nowrap text-[11px] text-[var(--fg-muted)]">Ctrl+V</span>
                        </button>
                      )}

                      <button
                        type="button"
                        onClick={() => {
                          onDuplicate(menuNode.id);
                          setMenuState(null);
                        }}
                        className="flex w-full items-center justify-between gap-2 rounded-lg px-2 py-1.5 text-left text-[var(--fg-primary)] hover:bg-[var(--bg-hover)] cursor-pointer"
                      >
                        <span className="inline-flex min-w-0 items-center gap-2">
                          <Copy className="h-3.5 w-3.5 shrink-0 text-sky-500" />
                          <span className="truncate">{t('outline.duplicate')}</span>
                        </span>
                        <span className="shrink-0 whitespace-nowrap text-[11px] text-[var(--fg-muted)]">Ctrl+D</span>
                      </button>

                      <button
                        type="button"
                        onClick={() => {
                          onDeleteSubtree(menuNode.id);
                          setMenuState(null);
                        }}
                        className="flex w-full items-center justify-between gap-2 rounded-lg px-2 py-1.5 text-left text-[var(--fg-primary)] hover:bg-[var(--danger-soft)] hover:text-[var(--danger)] cursor-pointer"
                      >
                        <span className="inline-flex min-w-0 items-center gap-2">
                          <Trash2 className="h-3.5 w-3.5 shrink-0 text-orange-500" />
                          <span className="truncate">{t('outline.delete')}</span>
                        </span>
                        <span className="shrink-0 whitespace-nowrap text-[11px] text-[var(--fg-muted)]">Delete</span>
                      </button>
                    </>
                  )}
                </>
              )}
            </div>
          </div>
        </>
      )}
    </div>
  );
};
