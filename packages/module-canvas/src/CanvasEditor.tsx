import React, { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import {
  Arrow,
  Circle,
  Ellipse,
  Group,
  Image as KonvaImage,
  Layer,
  Line,
  Rect,
  Shape as KonvaShape,
  Stage,
  Text as KonvaText,
  Transformer,
} from 'react-konva';
import type Konva from 'konva';
import {
  ArrowUpRight,
  BringToFront,
  Diamond,
  Download,
  FileText,
  Frame,
  Grid3x3,
  Group as GroupIcon,
  Hand,
  Image as ImageIcon,
  Layers,
  Lock,
  Maximize2,
  MousePointer2,
  Redo2,
  SendToBack,
  Square,
  StickyNote,
  Trash2,
  Type,
  Undo2,
  Ungroup,
  ZoomIn,
  ZoomOut,
} from 'lucide-react';
import { computeAssetRelativePath, extractAssetSubPathFromRef } from '@sedge/core';
import { findBoundConnectorIds, resolveConnectorGeometry } from './connector';
import { computeSmartGuides, type AlignmentGuideLine } from './guides';
import { CanvasHistoryStack, buildPatchesFromDiff } from './history';
import {
  SHAPE_PRESETS,
  STICKY_PRESETS,
  createCanvasId,
  createConnectorElement,
  createDocRefElement,
  createImageElement,
  createSectionElement,
  createShapeElement,
  createStickyElement,
  createTextElement,
  findElementsInsideSection,
  getMinZIndex,
  getNextZIndex,
  parseCanvasDocument,
  serializeCanvasDocument,
} from './model';
import { CanvasSpatialIndex } from './spatial-index';
import type {
  CanvasConnectorElement,
  CanvasDocumentV1,
  CanvasElement,
  CanvasGridMode,
  CanvasPoint,
  CanvasSectionElement,
  CanvasShapeElement,
  CanvasStickyElement,
  CanvasTextElement,
  CanvasToolMode,
  ConnectorRouting,
} from './types';

export interface CanvasDocSuggestion {
  readonly relativePath: string;
  readonly title: string;
  readonly contentKind?: string;
}

export interface CanvasEditorProps {
  readonly relativePath: string;
  readonly rawContent: string;
  readonly contentRevision: number;
  readonly colorScheme: 'light' | 'dark';
  readonly linkSuggestions?: readonly CanvasDocSuggestion[];
  readonly onChange: (nextJson: string) => void;
  readonly onOpenLink?: (targetPath: string) => void;
  readonly onUploadAsset?: (file: {
    fileName: string;
    mimeType: string;
    bytesBase64: string;
  }) => Promise<string>;
  readonly resolveAssetUrl?: (assetSubPath: string) => Promise<string | null>;
  readonly onOpenAssetPicker?: (
    onSelect: (assetSubPath: string, fileName: string) => void
  ) => void;
}

interface TextEditOverlayState {
  elementId: string;
  value: string;
  x: number;
  y: number;
  width: number;
  height: number;
  fontSize: number;
  color: string;
  align: 'left' | 'center' | 'right';
}

interface MarqueeBox {
  startX: number;
  startY: number;
  currentX: number;
  currentY: number;
}

interface DraftConnectorState {
  startBinding?: { elementId: string; anchor: 'auto' };
  startPoint: CanvasPoint;
  currentPoint: CanvasPoint;
  hoverTargetId?: string;
}

import { CanvasImageNode } from './CanvasImageNode';

export const CanvasEditor: React.FC<CanvasEditorProps> = ({
  relativePath,
  rawContent,
  contentRevision,
  colorScheme,
  linkSuggestions = [],
  onChange,
  onOpenLink,
  onUploadAsset,
  resolveAssetUrl,
  onOpenAssetPicker,
}) => {
  const isDark = colorScheme === 'dark';
  const containerRef = useRef<HTMLDivElement | null>(null);
  const stageRef = useRef<Konva.Stage | null>(null);
  const clipboardRef = useRef<CanvasElement[]>([]);
  const transformerRef = useRef<Konva.Transformer | null>(null);
  const historyRef = useRef<CanvasHistoryStack>(new CanvasHistoryStack(150));
  const lastEmittedRef = useRef<string>('');
  const lastPathRef = useRef<string>(relativePath);

  const initialParsed = useMemo(() => parseCanvasDocument(rawContent), []);
  const [stageSize, setStageSize] = useState({ width: 960, height: 640 });
  const [doc, setDoc] = useState<CanvasDocumentV1>(() => initialParsed.document);
  const docRef = useRef<CanvasDocumentV1>(doc);
  docRef.current = doc;
  const [readOnlyReason, setReadOnlyReason] = useState<string | undefined>(
    () => initialParsed.readOnlyReason
  );
  const [tool, setTool] = useState<CanvasToolMode>('select');
  const [selectedIds, setSelectedIds] = useState<string[]>([]);
  const [draggingIds, setDraggingIds] = useState<Set<string>>(() => new Set());
  const [guides, setGuides] = useState<AlignmentGuideLine[]>([]);
  const [marquee, setMarquee] = useState<MarqueeBox | null>(null);
  const [draftConnector, setDraftConnector] = useState<DraftConnectorState | null>(null);
  const [textEdit, setTextEdit] = useState<TextEditOverlayState | null>(null);
  const [docRefMenuOpen, setDocRefMenuOpen] = useState(false);
  const [spacePressed, setSpacePressed] = useState(false);
  const [historyTick, setHistoryTick] = useState(0);

  // 拖拽事务快照：pointerdown 记录起点，pointerup 合并单条原子补丁
  const dragSnapshotRef = useRef<{
    elementsBefore: Record<string, CanvasElement>;
    movingIds: string[];
    startPointer?: CanvasPoint;
    initialPositions: Record<string, { x: number; y: number }>;
  } | null>(null);

  const isPanningRef = useRef(false);
  const panLastPosRef = useRef<CanvasPoint | null>(null);

  // 当切换文档或外部强制重载（contentRevision 变化）时重新解析文档并清空独立历史栈
  useEffect(() => {
    const pathChanged = lastPathRef.current !== relativePath;
    lastPathRef.current = relativePath;
    if (!pathChanged && rawContent === lastEmittedRef.current) return;
    const parsed = parseCanvasDocument(rawContent);
    docRef.current = parsed.document;
    setDoc(parsed.document);
    setReadOnlyReason(parsed.readOnlyReason);
    setSelectedIds([]);
    setTextEdit(null);
    historyRef.current.clear();
    setHistoryTick((t) => t + 1);
  }, [relativePath, contentRevision, rawContent]);

  // 监听容器尺寸变化
  useEffect(() => {
    const el = containerRef.current;
    if (!el) return;
    const updateSize = () => {
      const rect = el.getBoundingClientRect();
      if (rect.width > 0 && rect.height > 0) {
        setStageSize({ width: Math.floor(rect.width), height: Math.floor(rect.height) });
      }
    };
    updateSize();
    const ro = new ResizeObserver(updateSize);
    ro.observe(el);
    return () => ro.disconnect();
  }, []);

  // 同步构建 rbush 空间索引；拖拽期间暂停全量重建，避免每帧卡顿（dragEnd 后自动更新）
  const spatialIndexRef = useRef<CanvasSpatialIndex | null>(null);
  const spatialIndex = useMemo(() => {
    if (draggingIds.size > 0 && spatialIndexRef.current) {
      return spatialIndexRef.current;
    }
    const idx = new CanvasSpatialIndex();
    idx.rebuild(doc.elements);
    spatialIndexRef.current = idx;
    return idx;
  }, [doc.elements, draggingIds.size]);

  const emitDocChange = useCallback(
    (nextDoc: CanvasDocumentV1) => {
      const serialized = serializeCanvasDocument(nextDoc);
      lastEmittedRef.current = serialized;
      onChange(serialized);
    },
    [onChange]
  );

  // 打开或加载白板文件时，将文件内保存的 icon 同步至侧边栏与标签页
  useEffect(() => {
    if (!relativePath || typeof window === 'undefined') return;
    window.dispatchEvent(
      new CustomEvent('sedge:doc-icon-changed', {
        detail: { relativePath, icon: doc.icon ?? '', source: 'editor' },
      })
    );
  }, [relativePath, doc.icon]);

  // 监听来自左侧栏的图标修改，实时写入当前打开的 .canvas.json
  useEffect(() => {
    if (typeof window === 'undefined') return;
    const onSidebarIconChanged = (e: Event) => {
      const detail = (
        e as CustomEvent<{ relativePath?: string; icon?: string; source?: string }>
      ).detail;
      if (detail?.source !== 'sidebar') return;
      if (!detail.relativePath || detail.relativePath !== relativePath) return;
      if (readOnlyReason) return;
      const nextIcon = detail.icon?.trim() || undefined;
      const prev = docRef.current;
      if ((prev.icon || undefined) === nextIcon) return;
      const next: CanvasDocumentV1 = { ...prev };
      if (nextIcon) {
        next.icon = nextIcon;
      } else {
        delete next.icon;
      }
      docRef.current = next;
      setDoc(next);
      emitDocChange(next);
    };
    window.addEventListener('sedge:doc-icon-changed', onSidebarIconChanged);
    return () => {
      window.removeEventListener('sedge:doc-icon-changed', onSidebarIconChanged);
    };
  }, [relativePath, readOnlyReason, emitDocChange]);

  const commitElementsChange = useCallback(
    (
      label: string,
      updater: (prev: CanvasDocumentV1) => CanvasDocumentV1,
      touchedIds?: Iterable<string>,
      recordHistory = true
    ) => {
      if (readOnlyReason) return;
      const prev = docRef.current;
      const next = updater(prev);
      if (recordHistory) {
        const ids =
          touchedIds ??
          new Set([...Object.keys(prev.elements), ...Object.keys(next.elements)]);
        const patches = buildPatchesFromDiff(prev.elements, next.elements, ids);
        const groupsChanged = JSON.stringify(prev.groups) !== JSON.stringify(next.groups);
        if (patches.length > 0 || groupsChanged) {
          historyRef.current.push({
            label,
            patches,
            groupsBefore: groupsChanged ? prev.groups : undefined,
            groupsAfter: groupsChanged ? next.groups : undefined,
          });
          setHistoryTick((t) => t + 1);
        }
      }
      docRef.current = next;
      setDoc(next);
      emitDocChange(next);
    },
    [emitDocChange, readOnlyReason]
  );

  const handleUndo = useCallback(() => {
    if (readOnlyReason) return;
    const undone = historyRef.current.undo(docRef.current);
    if (!undone) return;
    docRef.current = undone;
    setDoc(undone);
    emitDocChange(undone);
    setHistoryTick((t) => t + 1);
  }, [emitDocChange, readOnlyReason]);

  const handleRedo = useCallback(() => {
    if (readOnlyReason) return;
    const redone = historyRef.current.redo(docRef.current);
    if (!redone) return;
    docRef.current = redone;
    setDoc(redone);
    emitDocChange(redone);
    setHistoryTick((t) => t + 1);
  }, [emitDocChange, readOnlyReason]);

  const handleDeleteSelected = useCallback(() => {
    if (readOnlyReason || selectedIds.length === 0) return;
    const toDelete = new Set(selectedIds);
    commitElementsChange(
      '删除元素',
      (prev) => {
        const nextElements = { ...prev.elements };
        for (const id of toDelete) {
          delete nextElements[id];
        }
        // 解绑指向已删除元素的连线
        for (const el of Object.values(nextElements)) {
          if (el.type === 'connector') {
            let changed = false;
            const copy = { ...el };
            if (copy.startBinding && toDelete.has(copy.startBinding.elementId)) {
              const geom = resolveConnectorGeometry(el, prev.elements);
              copy.startBinding = undefined;
              copy.startPoint = geom.start;
              changed = true;
            }
            if (copy.endBinding && toDelete.has(copy.endBinding.elementId)) {
              const geom = resolveConnectorGeometry(el, prev.elements);
              copy.endBinding = undefined;
              copy.endPoint = geom.end;
              changed = true;
            }
            if (changed) nextElements[el.id] = copy;
          }
        }
        // 同步清理已删除元素对应的 groups，并在成员数 <= 1 时自动解组
        let nextGroups = prev.groups;
        if (prev.groups) {
          nextGroups = { ...prev.groups };
          for (const [groupId, group] of Object.entries(prev.groups)) {
            const remaining = group.memberIds.filter((id) => !toDelete.has(id) && nextElements[id]);
            if (remaining.length <= 1) {
              delete nextGroups[groupId];
              for (const remId of remaining) {
                const remEl = nextElements[remId];
                if (remEl && remEl.groupId === groupId) {
                  nextElements[remId] = { ...remEl, groupId: undefined };
                }
              }
            } else if (remaining.length !== group.memberIds.length) {
              nextGroups[groupId] = { ...group, memberIds: remaining };
            }
          }
        }
        return { ...prev, elements: nextElements, groups: nextGroups };
      },
      undefined,
      true
    );
    setSelectedIds([]);
  }, [commitElementsChange, readOnlyReason, selectedIds]);

  const duplicateElements = useCallback(
    (source: CanvasElement[]) => {
      if (readOnlyReason || source.length === 0) return;
      const clonable = source.filter((el) => el.type !== 'connector' && !el.locked);
      if (clonable.length === 0) return;
      let newIds: string[] = [];
      commitElementsChange('duplicate', (prev) => {
        let nextZ = getNextZIndex(prev.elements);
        const nextElements: Record<string, CanvasElement> = { ...prev.elements };
        newIds = [];
        for (const el of clonable) {
          const cloned = structuredClone(el);
          const newId = createCanvasId('el');
          cloned.id = newId;
          cloned.x += 24;
          cloned.y += 24;
          cloned.zIndex = nextZ++;
          delete cloned.groupId;
          nextElements[newId] = cloned;
          newIds.push(newId);
        }
        return { ...prev, elements: nextElements };
      });
      if (newIds.length > 0) setSelectedIds(newIds);
    },
    [commitElementsChange, readOnlyReason]
  );

  const handleExportPng = useCallback(() => {
    const stage = stageRef.current;
    if (!stage) return;
    const dataUrl = stage.toDataURL({ pixelRatio: 2 });
    const a = document.createElement('a');
    a.href = dataUrl;
    a.download = `${docRef.current.title || 'canvas'}.png`;
    document.body.appendChild(a);
    a.click();
    document.body.removeChild(a);
  }, []);

  // 键盘快捷键（空格临时平移、Undo/Redo、全选、复制/粘贴/创建副本、方向键微调、Delete、Escape）
  useEffect(() => {
    const onKeyDown = (e: KeyboardEvent) => {
      if (textEdit) return;
      const target = e.target as HTMLElement | null;
      if (
        target &&
        (target.tagName === 'INPUT' ||
          target.tagName === 'TEXTAREA' ||
          target.tagName === 'SELECT' ||
          target.isContentEditable)
      ) {
        return;
      }

      const mod = e.metaKey || e.ctrlKey;
      const key = e.key.toLowerCase();

      if (e.code === 'Space' && !e.repeat) {
        setSpacePressed(true);
      } else if (key === 'v' && !mod && !e.altKey) {
        setTool('select');
      } else if (mod && key === 'z') {
        e.preventDefault();
        if (e.shiftKey) handleRedo();
        else handleUndo();
      } else if (mod && key === 'y') {
        e.preventDefault();
        handleRedo();
      } else if (mod && key === 'a') {
        e.preventDefault();
        const allIds = Object.values(docRef.current.elements)
          .filter((el) => !el.locked)
          .map((el) => el.id);
        setSelectedIds(allIds);
      } else if (mod && key === 'c') {
        if (selectedIds.length > 0) {
          clipboardRef.current = selectedIds
            .map((id) => docRef.current.elements[id])
            .filter((el): el is CanvasElement => Boolean(el && el.type !== 'connector'))
            .map((el) => structuredClone(el));
        }
      } else if (mod && key === 'v') {
        if (clipboardRef.current.length > 0) {
          e.preventDefault();
          duplicateElements(clipboardRef.current);
        }
      } else if (mod && key === 'd') {
        if (selectedIds.length > 0) {
          e.preventDefault();
          const currentSelected = selectedIds
            .map((id) => docRef.current.elements[id])
            .filter((el): el is CanvasElement => Boolean(el));
          duplicateElements(currentSelected);
        }
      } else if (
        (e.key === 'ArrowUp' ||
          e.key === 'ArrowDown' ||
          e.key === 'ArrowLeft' ||
          e.key === 'ArrowRight') &&
        selectedIds.length > 0 &&
        !readOnlyReason
      ) {
        e.preventDefault();
        const step = e.shiftKey ? 10 : 1;
        const dx = e.key === 'ArrowLeft' ? -step : e.key === 'ArrowRight' ? step : 0;
        const dy = e.key === 'ArrowUp' ? -step : e.key === 'ArrowDown' ? step : 0;
        const nextElements: Record<string, CanvasElement> = { ...docRef.current.elements };
        let moved = false;
        for (const id of selectedIds) {
          const el = nextElements[id];
          if (!el || el.locked || el.type === 'connector') continue;
          nextElements[id] = { ...el, x: el.x + dx, y: el.y + dy };
          moved = true;
        }
        if (moved) {
          commitElementsChange('nudge', (prev) => ({
            ...prev,
            elements: nextElements,
          }));
        }
      } else if (e.key === 'Delete' || e.key === 'Backspace') {
        if (selectedIds.length > 0) {
          e.preventDefault();
          handleDeleteSelected();
        }
      } else if (e.key === 'Escape') {
        setTool('select');
        setSelectedIds([]);
        setDraftConnector(null);
      }
    };
    const onKeyUp = (e: KeyboardEvent) => {
      if (e.code === 'Space') setSpacePressed(false);
    };
    const onWindowBlurOrMouseUp = () => {
      setSpacePressed(false);
      isPanningRef.current = false;
      panLastPosRef.current = null;
      setMarquee(null);
    };
    window.addEventListener('keydown', onKeyDown);
    window.addEventListener('keyup', onKeyUp);
    window.addEventListener('blur', onWindowBlurOrMouseUp);
    window.addEventListener('mouseup', onWindowBlurOrMouseUp);
    return () => {
      window.removeEventListener('keydown', onKeyDown);
      window.removeEventListener('keyup', onKeyUp);
      window.removeEventListener('blur', onWindowBlurOrMouseUp);
      window.removeEventListener('mouseup', onWindowBlurOrMouseUp);
    };
  }, [
    commitElementsChange,
    duplicateElements,
    handleDeleteSelected,
    handleRedo,
    handleUndo,
    readOnlyReason,
    selectedIds,
    textEdit,
  ]);

  // 屏幕坐标转世界坐标
  const screenToWorld = useCallback(
    (pt: CanvasPoint): CanvasPoint => ({
      x: (pt.x - doc.viewport.x) / doc.viewport.zoom,
      y: (pt.y - doc.viewport.y) / doc.viewport.zoom,
    }),
    [doc.viewport]
  );

  // 视口裁剪：计算当前屏幕可见的世界区域并查询 rbush
  const visibleElementIds = useMemo(() => {
    const { x, y, zoom } = doc.viewport;
    const minX = -x / zoom;
    const minY = -y / zoom;
    const maxX = (stageSize.width - x) / zoom;
    const maxY = (stageSize.height - y) / zoom;
    const ids = spatialIndex.queryViewport({ minX, minY, maxX, maxY }, 180);
    for (const sid of selectedIds) ids.add(sid);
    for (const did of draggingIds) ids.add(did);
    return ids;
  }, [doc.viewport, spatialIndex, stageSize, selectedIds, draggingIds]);

  // 动静图层分离：当前选中或正在拖拽的元素 + 关联连线放入 InteractionLayer，其余留驻 StaticSceneLayer
  const activeInteractionIds = useMemo(() => {
    const set = new Set<string>(selectedIds);
    for (const id of draggingIds) set.add(id);
    const boundConnIds = findBoundConnectorIds(set, doc.elements);
    for (const cid of boundConnIds) set.add(cid);
    return set;
  }, [selectedIds, draggingIds, doc.elements]);

  const { staticElements, interactionElements } = useMemo(() => {
    const stat: CanvasElement[] = [];
    const inter: CanvasElement[] = [];
    for (const el of Object.values(doc.elements)) {
      if (!visibleElementIds.has(el.id)) continue;
      if (activeInteractionIds.has(el.id)) {
        inter.push(el);
      } else {
        stat.push(el);
      }
    }
    const sortFn = (a: CanvasElement, b: CanvasElement) => {
      // 分区始终位于底层，连线位于上层，同级按 zIndex
      const rank = (el: CanvasElement) => (el.type === 'section' ? 0 : el.type === 'connector' ? 2 : 1);
      const rDiff = rank(a) - rank(b);
      return rDiff !== 0 ? rDiff : a.zIndex - b.zIndex;
    };
    stat.sort(sortFn);
    inter.sort(sortFn);
    return { staticElements: stat, interactionElements: inter };
  }, [doc.elements, visibleElementIds, activeInteractionIds]);

  // 同步 Konva Transformer 绑定节点
  useEffect(() => {
    const tr = transformerRef.current;
    const stage = stageRef.current;
    if (!tr || !stage) return;
    if (readOnlyReason || selectedIds.length === 0) {
      tr.nodes([]);
      tr.getLayer()?.batchDraw();
      return;
    }
    const nodes: Konva.Node[] = [];
    for (const id of selectedIds) {
      const el = doc.elements[id];
      if (!el || el.type === 'connector' || el.locked) continue;
      const node = stage.findOne(`#node-${id}`);
      if (node) nodes.push(node);
    }
    tr.nodes(nodes);
    tr.getLayer()?.batchDraw();
  }, [selectedIds, interactionElements, doc.elements, readOnlyReason]);

  // Ctrl/Cmd+滚轮（含触控板双指捏合）缩放；普通滚轮/双指滑动平移画布
  const handleWheel = (e: Konva.KonvaEventObject<WheelEvent>) => {
    e.evt.preventDefault();
    const stage = stageRef.current;
    if (!stage) return;

    if (e.evt.ctrlKey || e.evt.metaKey) {
      const pointer = stage.getPointerPosition();
      if (!pointer) return;
      const scaleBy = 1.07;
      const oldZoom = doc.viewport.zoom;
      const direction = e.evt.deltaY > 0 ? -1 : 1;
      const nextZoom = Math.min(
        3.5,
        Math.max(0.2, direction > 0 ? oldZoom * scaleBy : oldZoom / scaleBy)
      );
      const mousePointTo = {
        x: (pointer.x - doc.viewport.x) / oldZoom,
        y: (pointer.y - doc.viewport.y) / oldZoom,
      };
      const nextViewport = {
        ...doc.viewport,
        zoom: nextZoom,
        x: pointer.x - mousePointTo.x * nextZoom,
        y: pointer.y - mousePointTo.y * nextZoom,
      };
      setDoc((prev) => ({ ...prev, viewport: nextViewport }));
    } else {
      setDoc((prev) => ({
        ...prev,
        viewport: {
          ...prev.viewport,
          x: prev.viewport.x - e.evt.deltaX,
          y: prev.viewport.y - e.evt.deltaY,
        },
      }));
    }
  };

  const findElementAtPoint = (pt: CanvasPoint): CanvasElement | null => {
    const candidates = Object.values(doc.elements)
      .filter((el) => el.type !== 'connector' && el.type !== 'section' && !el.locked)
      .sort((a, b) => b.zIndex - a.zIndex);
    for (const el of candidates) {
      const rad = -((el.rotation ?? 0) * Math.PI) / 180;
      const cos = Math.cos(rad);
      const sin = Math.sin(rad);
      const dx = pt.x - el.x;
      const dy = pt.y - el.y;
      const lx = dx * cos - dy * sin;
      const ly = dx * sin + dy * cos;

      if (el.type === 'shape' && el.shape === 'ellipse') {
        const rx = el.width / 2;
        const ry = el.height / 2;
        if (rx > 0 && ry > 0) {
          const nx = (lx - rx) / rx;
          const ny = (ly - ry) / ry;
          if (nx * nx + ny * ny <= 1) return el;
        }
        continue;
      }

      if (el.type === 'shape' && el.shape === 'diamond') {
        const rx = el.width / 2;
        const ry = el.height / 2;
        if (rx > 0 && ry > 0) {
          if (Math.abs(lx - rx) / rx + Math.abs(ly - ry) / ry <= 1) return el;
        }
        continue;
      }

      if (lx >= 0 && lx <= el.width && ly >= 0 && ly <= el.height) {
        return el;
      }
    }
    return null;
  };

  const handleStageMouseDown = (e: Konva.KonvaEventObject<MouseEvent>) => {
    const stage = stageRef.current;
    if (!stage) return;
    const pointer = stage.getPointerPosition();
    if (!pointer) return;

    // 空格或中键或抓手工具：进入平滑拖拽视口
    if (spacePressed || tool === 'pan' || e.evt.button === 1) {
      isPanningRef.current = true;
      panLastPosRef.current = pointer;
      return;
    }

    const worldPt = screenToWorld(pointer);
    const clickedEmpty = e.target === stage;

    if (tool === 'connector' && !readOnlyReason) {
      const hit = findElementAtPoint(worldPt);
      setDraftConnector({
        startBinding: hit ? { elementId: hit.id, anchor: 'auto' } : undefined,
        startPoint: worldPt,
        currentPoint: worldPt,
      });
      return;
    }

    if (clickedEmpty && tool !== 'select' && !readOnlyReason) {
      const nextZ = getNextZIndex(doc.elements);
      let created: CanvasElement | null = null;
      if (tool === 'text') created = createTextElement(worldPt.x - 90, worldPt.y - 22, nextZ);
      else if (tool === 'sticky')
        created = createStickyElement(
          worldPt.x - 100,
          worldPt.y - 75,
          nextZ,
          '灵感便签…',
          Object.keys(doc.elements).length
        );
      else if (tool === 'shape-rect')
        created = createShapeElement(worldPt.x - 95, worldPt.y - 38, nextZ, 'rounded-rect', '模块节点');
      else if (tool === 'shape-ellipse')
        created = createShapeElement(worldPt.x - 95, worldPt.y - 38, nextZ, 'ellipse', '状态');
      else if (tool === 'shape-diamond')
        created = createShapeElement(worldPt.x - 80, worldPt.y - 55, nextZ, 'diamond', '判断条件');
      else if (tool === 'section')
        created = createSectionElement(worldPt.x - 220, worldPt.y - 150, getMinZIndex(doc.elements));

      if (created) {
        const elToAdd = created;
        commitElementsChange(
          '新增元素',
          (prev) => ({ ...prev, elements: { ...prev.elements, [elToAdd.id]: elToAdd } }),
          [elToAdd.id]
        );
        setSelectedIds([elToAdd.id]);
        setTool('select');
      }
      return;
    }

    if (clickedEmpty && tool === 'select') {
      setSelectedIds([]);
      setMarquee({
        startX: worldPt.x,
        startY: worldPt.y,
        currentX: worldPt.x,
        currentY: worldPt.y,
      });
    }
  };

  const handleStageMouseMove = (e: Konva.KonvaEventObject<MouseEvent>) => {
    const stage = stageRef.current;
    if (!stage) return;
    const pointer = stage.getPointerPosition();
    if (!pointer) return;

    if (isPanningRef.current && panLastPosRef.current) {
      const dx = pointer.x - panLastPosRef.current.x;
      const dy = pointer.y - panLastPosRef.current.y;
      panLastPosRef.current = pointer;
      setDoc((prev) => ({
        ...prev,
        viewport: { ...prev.viewport, x: prev.viewport.x + dx, y: prev.viewport.y + dy },
      }));
      return;
    }

    const worldPt = screenToWorld(pointer);
    if (draftConnector) {
      let currentPoint = worldPt;
      if (e.evt.shiftKey) {
        const dx = worldPt.x - draftConnector.startPoint.x;
        const dy = worldPt.y - draftConnector.startPoint.y;
        const len = Math.hypot(dx, dy);
        if (len > 0) {
          const snappedAngle = Math.round(Math.atan2(dy, dx) / (Math.PI / 4)) * (Math.PI / 4);
          currentPoint = {
            x: draftConnector.startPoint.x + Math.cos(snappedAngle) * len,
            y: draftConnector.startPoint.y + Math.sin(snappedAngle) * len,
          };
        }
      }
      const hit = findElementAtPoint(currentPoint);
      const hoverTargetId =
        hit && hit.id !== draftConnector.startBinding?.elementId ? hit.id : undefined;
      setDraftConnector((prev) =>
        prev ? { ...prev, currentPoint, hoverTargetId } : null
      );
      return;
    }

    if (marquee) {
      setMarquee((prev) => (prev ? { ...prev, currentX: worldPt.x, currentY: worldPt.y } : null));
    }
  };

  const handleStageMouseUp = () => {
    if (isPanningRef.current) {
      isPanningRef.current = false;
      panLastPosRef.current = null;
      return;
    }

    if (draftConnector && !readOnlyReason) {
      const hitEnd = findElementAtPoint(draftConnector.currentPoint);
      const dist = Math.hypot(
        draftConnector.currentPoint.x - draftConnector.startPoint.x,
        draftConnector.currentPoint.y - draftConnector.startPoint.y
      );
      if (dist > 14 || (hitEnd && hitEnd.id !== draftConnector.startBinding?.elementId)) {
        const newConn = createConnectorElement({
          zIndex: getNextZIndex(doc.elements),
          startPoint: draftConnector.startPoint,
          endPoint: draftConnector.currentPoint,
          startBinding: draftConnector.startBinding,
          endBinding:
            hitEnd && hitEnd.id !== draftConnector.startBinding?.elementId
              ? { elementId: hitEnd.id, anchor: 'auto' }
              : undefined,
        });
        commitElementsChange(
          '新增连线',
          (prev) => ({ ...prev, elements: { ...prev.elements, [newConn.id]: newConn } }),
          [newConn.id]
        );
        setSelectedIds([newConn.id]);
      }
      setDraftConnector(null);
      setTool('select');
      return;
    }

    if (marquee) {
      const minX = Math.min(marquee.startX, marquee.currentX);
      const maxX = Math.max(marquee.startX, marquee.currentX);
      const minY = Math.min(marquee.startY, marquee.currentY);
      const maxY = Math.max(marquee.startY, marquee.currentY);
      if (maxX - minX > 4 || maxY - minY > 4) {
        const hitIds = spatialIndex.queryMarquee({ minX, minY, maxX, maxY });
        setSelectedIds(hitIds);
      }
      setMarquee(null);
    }
  };

  const handleSelectElement = (el: CanvasElement, shiftKey: boolean) => {
    if (tool !== 'select') return;
    // 若元素属于某个 Group，自动选中整组成员
    const groupMembers =
      el.groupId && doc.groups[el.groupId] ? doc.groups[el.groupId]!.memberIds : [el.id];

    if (shiftKey) {
      setSelectedIds((prev) => {
        const set = new Set(prev);
        const allPresent = groupMembers.every((id) => set.has(id));
        if (allPresent) {
          groupMembers.forEach((id) => set.delete(id));
        } else {
          groupMembers.forEach((id) => set.add(id));
        }
        return Array.from(set);
      });
    } else {
      setSelectedIds(groupMembers);
    }
  };

  const handleElementDragStart = (el: CanvasElement) => {
    if (readOnlyReason || el.locked) return;
    const currentDoc = docRef.current;
    const baseSelection = selectedIds.includes(el.id)
      ? [...selectedIds]
      : el.groupId && currentDoc.groups[el.groupId]
        ? [...currentDoc.groups[el.groupId]!.memberIds]
        : [el.id];
    let movingIds = baseSelection;

    // 拖动分区（Section）时，自动携带分区内部包含的全部子元素同步平移
    if (el.type === 'section') {
      const contained = findElementsInsideSection(el, currentDoc.elements);
      movingIds = Array.from(new Set([...movingIds, ...contained]));
    }

    const initialPositions: Record<string, { x: number; y: number }> = {};
    for (const id of movingIds) {
      const item = currentDoc.elements[id];
      if (item) initialPositions[id] = { x: item.x, y: item.y };
    }

    dragSnapshotRef.current = {
      elementsBefore: currentDoc.elements,
      movingIds,
      initialPositions,
    };
    setDraggingIds(new Set(movingIds));
  };

  const handleElementDragMove = (el: CanvasElement, e: Konva.KonvaEventObject<DragEvent>) => {
    const snap = dragSnapshotRef.current;
    if (!snap) return;

    const rawX = e.target.x();
    const rawY = e.target.y();

    const exclude = new Set(snap.movingIds);
    const visibleCandidates = Object.values(doc.elements).filter(
      (c) => visibleElementIds.has(c.id) && !exclude.has(c.id)
    );
    const guideResult = computeSmartGuides(
      { x: rawX, y: rawY, width: el.width, height: el.height },
      exclude,
      visibleCandidates,
      6 / Math.max(doc.viewport.zoom, 0.2)
    );

    e.target.x(guideResult.x);
    e.target.y(guideResult.y);
    setGuides(guideResult.guides);

    const orig = snap.initialPositions[el.id] ?? { x: el.x, y: el.y };
    const dx = guideResult.x - orig.x;
    const dy = guideResult.y - orig.y;

    // 仅更新局部 React 瞬态坐标，不写入历史栈（待 pointerup 合并为单条原子补丁）
    setDoc((prev) => {
      const nextElements = { ...prev.elements };
      for (const mid of snap.movingIds) {
        const cur = nextElements[mid];
        const initPos = snap.initialPositions[mid];
        if (!cur || !initPos) continue;
        nextElements[mid] = {
          ...cur,
          x: initPos.x + dx,
          y: initPos.y + dy,
        };
      }
      return { ...prev, elements: nextElements };
    });
  };

  const handleElementDragEnd = () => {
    const snap = dragSnapshotRef.current;
    setGuides([]);
    setDraggingIds(new Set());
    if (!snap) return;
    dragSnapshotRef.current = null;

    const current = docRef.current;
    const patches = buildPatchesFromDiff(snap.elementsBefore, current.elements, snap.movingIds);
    if (patches.length > 0) {
      historyRef.current.push({ label: '移动元素', patches });
      setHistoryTick((t) => t + 1);
      emitDocChange(current);
    }
  };

  const handleTransformEnd = (el: CanvasElement, e: Konva.KonvaEventObject<Event>) => {
    if (readOnlyReason) return;
    const node = e.target;
    const scaleX = node.scaleX();
    const scaleY = node.scaleY();
    node.scaleX(1);
    node.scaleY(1);

    const nextWidth = Math.max(40, Math.round(el.width * scaleX));
    const nextHeight = Math.max(28, Math.round(el.height * scaleY));
    const nextX = Math.round(node.x());
    const nextY = Math.round(node.y());
    const nextRotation = Math.round(node.rotation());

    commitElementsChange(
      '缩放/旋转元素',
      (prev) => {
        const cur = prev.elements[el.id];
        if (!cur) return prev;
        return {
          ...prev,
          elements: {
            ...prev.elements,
            [el.id]: {
              ...cur,
              x: nextX,
              y: nextY,
              width: nextWidth,
              height: nextHeight,
              rotation: nextRotation,
            },
          },
        };
      },
      [el.id]
    );
  };

  // 双击进入原生 HTML <textarea> 中文 IME 安全编辑态
  const openTextEditor = (el: CanvasElement) => {
    if (readOnlyReason) return;
    if (el.type === 'doc-ref') {
      if (el.targetPath) onOpenLink?.(el.targetPath);
      return;
    }
    if (el.type === 'image') return;

    const { x: vx, y: vy, zoom } = doc.viewport;
    if (el.type === 'connector') {
      const geom = resolveConnectorGeometry(el, doc.elements);
      setTextEdit({
        elementId: el.id,
        value: el.label ?? '',
        x: geom.labelPosition.x * zoom + vx - 70,
        y: geom.labelPosition.y * zoom + vy - 18,
        width: 140,
        height: 36,
        fontSize: 13,
        color: isDark ? '#F8FAFC' : '#0F172A',
        align: 'center',
      });
      return;
    }

    const value = el.type === 'section' ? el.title : el.text;
    const fontSize = el.type === 'section' ? 13 : el.fontSize;
    const color =
      el.type === 'section' ? (isDark ? '#E2E8F0' : '#334155') : el.color;
    const align =
      el.type === 'shape' ? 'center' : el.type === 'text' ? el.align : 'left';

    setTextEdit({
      elementId: el.id,
      value,
      x: el.x * zoom + vx,
      y: el.y * zoom + vy,
      width: Math.max(120, el.width * zoom),
      height: el.type === 'section' ? 32 * zoom : Math.max(40, el.height * zoom),
      fontSize: Math.max(12, fontSize * zoom),
      color,
      align,
    });
  };

  const commitTextEdit = () => {
    if (!textEdit) return;
    const { elementId, value } = textEdit;
    setTextEdit(null);
    commitElementsChange(
      '编辑文本',
      (prev) => {
        const cur = prev.elements[elementId];
        if (!cur) return prev;
        let updated: CanvasElement = cur;
        if (cur.type === 'section') updated = { ...cur, title: value };
        else if (cur.type === 'connector') updated = { ...cur, label: value };
        else if (cur.type === 'text' || cur.type === 'sticky' || cur.type === 'shape') {
          updated = { ...cur, text: value };
        }
        return { ...prev, elements: { ...prev.elements, [elementId]: updated } };
      },
      [elementId]
    );
  };

  // 成组 / 解组
  const handleGroupSelected = () => {
    if (selectedIds.length < 2 || readOnlyReason) return;
    const gid = createCanvasId('grp');
    commitElementsChange('成组', (prev) => {
      const nextElements = { ...prev.elements };
      for (const id of selectedIds) {
        const cur = nextElements[id];
        if (cur) nextElements[id] = { ...cur, groupId: gid };
      }
      return {
        ...prev,
        elements: nextElements,
        groups: { ...prev.groups, [gid]: { id: gid, memberIds: [...selectedIds] } },
      };
    });
  };

  const handleUngroupSelected = () => {
    if (selectedIds.length === 0 || readOnlyReason) return;
    commitElementsChange('解组', (prev) => {
      const nextElements = { ...prev.elements };
      const nextGroups = { ...prev.groups };
      for (const id of selectedIds) {
        const cur = nextElements[id];
        if (cur?.groupId) {
          delete nextGroups[cur.groupId];
          nextElements[id] = { ...cur, groupId: undefined };
        }
      }
      return { ...prev, elements: nextElements, groups: nextGroups };
    });
  };

  const handleReorderZ = (direction: 'front' | 'back') => {
    if (selectedIds.length === 0 || readOnlyReason) return;
    commitElementsChange(direction === 'front' ? '置顶图层' : '置底图层', (prev) => {
      const nextElements = { ...prev.elements };
      let z = direction === 'front' ? getNextZIndex(prev.elements) : getMinZIndex(prev.elements);
      for (const id of selectedIds) {
        const cur = nextElements[id];
        if (!cur) continue;
        nextElements[id] = { ...cur, zIndex: z };
        z += direction === 'front' ? 1 : -1;
      }
      return { ...prev, elements: nextElements };
    });
  };

  // 插入图片（仅存 assets/ 相对路径）
  const handleInsertImage = () => {
    if (readOnlyReason) return;
    const center = screenToWorld({ x: stageSize.width / 2, y: stageSize.height / 2 });
    if (onOpenAssetPicker) {
      onOpenAssetPicker((assetSubPath, fileName) => {
        const relRef = computeAssetRelativePath(relativePath, assetSubPath);
        const imgEl = createImageElement(
          center.x - 140,
          center.y - 95,
          getNextZIndex(doc.elements),
          relRef,
          fileName
        );
        commitElementsChange(
          '插入图片附件',
          (prev) => ({ ...prev, elements: { ...prev.elements, [imgEl.id]: imgEl } }),
          [imgEl.id]
        );
        setSelectedIds([imgEl.id]);
      });
    }
  };

  // 拖入本地图片文件自动落盘至 assets/
  const handleDropFile = async (e: React.DragEvent<HTMLDivElement>) => {
    e.preventDefault();
    if (readOnlyReason || !onUploadAsset) return;
    const files = Array.from(e.dataTransfer.files).filter((f) => f.type.startsWith('image/'));
    if (files.length === 0) return;
    const rect = containerRef.current?.getBoundingClientRect();
    const dropWorld = screenToWorld({
      x: e.clientX - (rect?.left ?? 0),
      y: e.clientY - (rect?.top ?? 0),
    });

    for (let i = 0; i < files.length; i += 1) {
      const file = files[i]!;
      const bytesBase64 = await new Promise<string>((resolve, reject) => {
        const reader = new FileReader();
        reader.onload = () => {
          const result = typeof reader.result === 'string' ? reader.result : '';
          const commaIdx = result.indexOf(',');
          resolve(commaIdx >= 0 ? result.slice(commaIdx + 1) : result);
        };
        reader.onerror = () => reject(reader.error ?? new Error('读取图片失败'));
        reader.readAsDataURL(file);
      });
      const assetSubPath = await onUploadAsset({
        fileName: file.name,
        mimeType: file.type || 'image/png',
        bytesBase64,
      });
      const relRef = computeAssetRelativePath(relativePath, assetSubPath);
      const createdIdHolder: { id: string } = { id: '' };
      commitElementsChange(
        '拖入图片附件',
        (prev) => {
          const imgEl = createImageElement(
            dropWorld.x + i * 24,
            dropWorld.y + i * 24,
            getNextZIndex(prev.elements),
            relRef,
            file.name
          );
          createdIdHolder.id = imgEl.id;
          return { ...prev, elements: { ...prev.elements, [imgEl.id]: imgEl } };
        },
        undefined
      );
      if (createdIdHolder.id) {
        setSelectedIds([createdIdHolder.id]);
      }
    }
  };

  const handleInsertDocRef = (suggestion: CanvasDocSuggestion) => {
    const center = screenToWorld({ x: stageSize.width / 2, y: stageSize.height / 2 });
    const refEl = createDocRefElement(
      center.x - 115,
      center.y - 41,
      getNextZIndex(doc.elements),
      suggestion.relativePath,
      suggestion.title,
      suggestion.contentKind
    );
    commitElementsChange(
      '插入文档引用卡',
      (prev) => ({ ...prev, elements: { ...prev.elements, [refEl.id]: refEl } }),
      [refEl.id]
    );
    setSelectedIds([refEl.id]);
    setDocRefMenuOpen(false);
  };

  const handleFitView = () => {
    const els = Object.values(doc.elements);
    if (els.length === 0) {
      setDoc((prev) => ({ ...prev, viewport: { ...prev.viewport, x: 0, y: 0, zoom: 1 } }));
      return;
    }
    let minX = Infinity;
    let minY = Infinity;
    let maxX = -Infinity;
    let maxY = -Infinity;
    for (const el of els) {
      if (el.type === 'connector') continue;
      minX = Math.min(minX, el.x);
      minY = Math.min(minY, el.y);
      maxX = Math.max(maxX, el.x + el.width);
      maxY = Math.max(maxY, el.y + el.height);
    }
    if (!Number.isFinite(minX)) return;
    const pad = 80;
    const contentW = Math.max(120, maxX - minX + pad * 2);
    const contentH = Math.max(120, maxY - minY + pad * 2);
    const zoom = Math.min(1.2, Math.max(0.25, Math.min(stageSize.width / contentW, stageSize.height / contentH)));
    const x = (stageSize.width - (maxX - minX) * zoom) / 2 - minX * zoom;
    const y = (stageSize.height - (maxY - minY) * zoom) / 2 - minY * zoom;
    setDoc((prev) => ({ ...prev, viewport: { ...prev.viewport, x, y, zoom } }));
  };

  const singleSelected =
    selectedIds.length === 1 ? doc.elements[selectedIds[0]!] ?? null : null;

  const updateSingleSelected = (patch: Partial<CanvasElement>) => {
    if (!singleSelected || readOnlyReason) return;
    commitElementsChange(
      '更新元素属性',
      (prev) => {
        const cur = prev.elements[singleSelected.id];
        if (!cur) return prev;
        return {
          ...prev,
          elements: {
            ...prev.elements,
            [singleSelected.id]: { ...cur, ...patch } as CanvasElement,
          },
        };
      },
      [singleSelected.id]
    );
  };

  // 渲染单个图元
  const renderElementNode = (el: CanvasElement) => {
    const isSelected = selectedIds.includes(el.id);

    if (el.type === 'connector') {
      const geom = resolveConnectorGeometry(el, doc.elements);
      const strokeColor = isSelected ? '#2563EB' : el.stroke;
      return (
        <Group
          key={el.id}
          id={`node-${el.id}`}
          onClick={(e) => {
            e.cancelBubble = true;
            handleSelectElement(el, e.evt.shiftKey);
          }}
          onDblClick={(e) => {
            e.cancelBubble = true;
            openTextEditor(el);
          }}
        >
          {el.endArrow === 'arrow' || el.startArrow === 'arrow' ? (
            <Arrow
              points={geom.points}
              stroke={strokeColor}
              fill={strokeColor}
              strokeWidth={isSelected ? el.strokeWidth + 0.75 : el.strokeWidth}
              tension={geom.tension}
              dash={el.dash}
              pointerLength={9}
              pointerWidth={8}
              pointerAtBeginning={el.startArrow === 'arrow'}
              pointerAtEnding={el.endArrow === 'arrow'}
              hitStrokeWidth={14}
            />
          ) : (
            <Line
              points={geom.points}
              stroke={strokeColor}
              strokeWidth={isSelected ? el.strokeWidth + 0.75 : el.strokeWidth}
              tension={geom.tension}
              dash={el.dash}
              hitStrokeWidth={14}
            />
          )}
          {el.label && (
            <Group x={geom.labelPosition.x - 44} y={geom.labelPosition.y - 12}>
              <Rect
                width={88}
                height={24}
                fill={isDark ? '#0F172A' : '#FFFFFF'}
                stroke={isSelected ? '#2563EB' : isDark ? '#334155' : '#E2E8F0'}
                strokeWidth={1}
                cornerRadius={6}
              />
              <KonvaText
                text={el.label}
                width={88}
                height={24}
                align="center"
                verticalAlign="middle"
                fontSize={11.5}
                fill={isDark ? '#E2E8F0' : '#334155'}
              />
            </Group>
          )}
        </Group>
      );
    }

    const commonGroupProps = {
      id: `node-${el.id}`,
      x: el.x,
      y: el.y,
      rotation: el.rotation ?? 0,
      draggable: !readOnlyReason && !el.locked && tool === 'select' && !spacePressed,
      onClick: (e: Konva.KonvaEventObject<MouseEvent>) => {
        e.cancelBubble = true;
        handleSelectElement(el, e.evt.shiftKey);
      },
      onDblClick: (e: Konva.KonvaEventObject<MouseEvent>) => {
        e.cancelBubble = true;
        openTextEditor(el);
      },
      onDragStart: () => handleElementDragStart(el),
      onDragMove: (e: Konva.KonvaEventObject<DragEvent>) => handleElementDragMove(el, e),
      onDragEnd: handleElementDragEnd,
      onTransformEnd: (e: Konva.KonvaEventObject<Event>) => handleTransformEnd(el, e),
    };

    if (el.type === 'section') {
      return (
        <Group key={el.id} {...commonGroupProps}>
          <Rect
            width={el.width}
            height={el.height}
            fill={isDark ? 'rgba(30, 41, 59, 0.42)' : el.fill}
            stroke={isSelected ? '#2563EB' : isDark ? '#475569' : el.stroke}
            strokeWidth={isSelected ? 2 : 1.25}
            cornerRadius={12}
          />
          <Rect
            x={10}
            y={8}
            width={Math.min(200, el.width - 20)}
            height={24}
            fill={isDark ? '#1E293B' : '#FFFFFF'}
            cornerRadius={6}
          />
          <KonvaText
            x={18}
            y={13}
            text={el.title}
            fontSize={12.5}
            fontStyle="600"
            fill={isDark ? '#E2E8F0' : '#334155'}
          />
        </Group>
      );
    }

    if (el.type === 'sticky') {
      return (
        <Group key={el.id} {...commonGroupProps}>
          <Rect
            width={el.width}
            height={el.height}
            fill={el.fill}
            cornerRadius={10}
            shadowColor="rgba(15, 23, 42, 0.14)"
            shadowBlur={14}
            shadowOffsetY={4}
            stroke={isSelected ? '#2563EB' : 'rgba(0,0,0,0.06)'}
            strokeWidth={isSelected ? 2 : 1}
          />
          <KonvaText
            x={14}
            y={14}
            width={el.width - 28}
            height={el.height - 28}
            text={el.text}
            fontSize={el.fontSize}
            lineHeight={1.45}
            fill={el.color}
          />
        </Group>
      );
    }

    if (el.type === 'text') {
      return (
        <Group key={el.id} {...commonGroupProps}>
          <Rect
            width={el.width}
            height={el.height}
            fill="transparent"
            stroke={isSelected ? '#2563EB' : 'transparent'}
            strokeWidth={1}
            dash={[4, 4]}
            cornerRadius={4}
          />
          <KonvaText
            x={4}
            y={4}
            width={el.width - 8}
            height={el.height - 8}
            text={el.text}
            fontSize={el.fontSize}
            fontStyle={el.fontWeight === 'bold' ? 'bold' : 'normal'}
            fill={isDark && el.color === '#1E293B' ? '#F1F5F9' : el.color}
            align={el.align}
            lineHeight={1.45}
          />
        </Group>
      );
    }

    if (el.type === 'image') {
      return (
        <Group key={el.id} {...commonGroupProps}>
          <CanvasImageNode element={el} resolveAssetUrl={resolveAssetUrl} isDark={isDark} />
          {isSelected && (
            <Rect
              width={el.width}
              height={el.height}
              stroke="#2563EB"
              strokeWidth={2}
              cornerRadius={8}
              listening={false}
            />
          )}
        </Group>
      );
    }

    if (el.type === 'doc-ref') {
      return (
        <Group key={el.id} {...commonGroupProps}>
          <Rect
            width={el.width}
            height={el.height}
            fill={isDark ? '#1E293B' : '#FFFFFF'}
            stroke={isSelected ? '#2563EB' : isDark ? '#334155' : '#E2E8F0'}
            strokeWidth={isSelected ? 2 : 1.25}
            cornerRadius={10}
            shadowColor="rgba(15, 23, 42, 0.08)"
            shadowBlur={10}
            shadowOffsetY={2}
          />
          <Rect x={12} y={12} width={28} height={28} fill="#DBEAFE" cornerRadius={6} />
          <KonvaText x={19} y={18} text="↗" fontSize={14} fill="#2563EB" fontStyle="bold" />
          <KonvaText
            x={48}
            y={14}
            width={el.width - 60}
            text={el.title}
            fontSize={13.5}
            fontStyle="600"
            fill={isDark ? '#F1F5F9' : '#0F172A'}
            ellipsis
            wrap="none"
          />
          <KonvaText
            x={48}
            y={34}
            width={el.width - 60}
            text={el.targetPath}
            fontSize={11}
            fill={isDark ? '#94A3B8' : '#64748B'}
            ellipsis
            wrap="none"
          />
          <KonvaText
            x={14}
            y={el.height - 20}
            text="双击打开关联文档"
            fontSize={10.5}
            fill="#3B82F6"
          />
        </Group>
      );
    }

    // shape
    return (
      <Group key={el.id} {...commonGroupProps}>
        {el.shape === 'ellipse' ? (
          <Ellipse
            x={el.width / 2}
            y={el.height / 2}
            radiusX={el.width / 2}
            radiusY={el.height / 2}
            fill={el.fill}
            stroke={isSelected ? '#2563EB' : el.stroke}
            strokeWidth={isSelected ? 2.2 : el.strokeWidth}
            dash={el.dash}
          />
        ) : el.shape === 'diamond' ? (
          <Line
            closed
            points={[
              el.width / 2,
              0,
              el.width,
              el.height / 2,
              el.width / 2,
              el.height,
              0,
              el.height / 2,
            ]}
            fill={el.fill}
            stroke={isSelected ? '#2563EB' : el.stroke}
            strokeWidth={isSelected ? 2.2 : el.strokeWidth}
            dash={el.dash}
          />
        ) : el.shape === 'parallelogram' ? (
          <Line
            closed
            points={[20, 0, el.width, 0, el.width - 20, el.height, 0, el.height]}
            fill={el.fill}
            stroke={isSelected ? '#2563EB' : el.stroke}
            strokeWidth={isSelected ? 2.2 : el.strokeWidth}
            dash={el.dash}
          />
        ) : (
          <Rect
            width={el.width}
            height={el.height}
            fill={el.fill}
            stroke={isSelected ? '#2563EB' : el.stroke}
            strokeWidth={isSelected ? 2.2 : el.strokeWidth}
            dash={el.dash}
            cornerRadius={el.shape === 'rounded-rect' ? 10 : 2}
            shadowColor="rgba(15, 23, 42, 0.06)"
            shadowBlur={8}
            shadowOffsetY={2}
          />
        )}
        <KonvaText
          x={12}
          y={8}
          width={el.width - 24}
          height={el.height - 16}
          text={el.text}
          fontSize={el.fontSize}
          fill={el.color}
          align="center"
          verticalAlign="middle"
          lineHeight={1.35}
        />
      </Group>
    );
  };

  // 使用 historyTick 触发按钮禁用态同步
  void historyTick;

  return (
    <div
      ref={containerRef}
      onDragOver={(e) => e.preventDefault()}
      onDrop={(e) => void handleDropFile(e)}
      className="relative flex h-full w-full flex-1 overflow-hidden bg-[var(--bg-app)] select-none"
      style={{
        cursor: spacePressed || tool === 'pan' ? 'grab' : tool === 'select' ? 'default' : 'crosshair',
      }}
    >
      {/* 向前兼容只读保护提示条 */}
      {readOnlyReason && (
        <div className="absolute top-3 left-1/2 z-[var(--z-toolbar)] flex -translate-x-1/2 items-center gap-2 rounded-[var(--radius-md)] border border-[var(--warning-border)] bg-[var(--warning-soft)] px-3.5 py-1.5 text-[length:var(--text-xs)] text-[var(--fg-primary)] backdrop-blur-md">
          <Lock className="h-3.5 w-3.5 text-[var(--warning)]" />
          <span>{readOnlyReason}</span>
        </div>
      )}

      {/* 顶部选中对象上下文属性浮条 */}
      {singleSelected && !readOnlyReason && (
        <div className="absolute top-3 left-1/2 z-20 flex -translate-x-1/2 items-center gap-1.5 rounded-xl border border-[var(--border-subtle)] bg-[var(--bg-elevated)]/95 px-2.5 py-1.5 text-xs shadow-lg backdrop-blur-md">
          {singleSelected.type === 'sticky' &&
            STICKY_PRESETS.map((p) => (
              <button
                key={p.fill}
                type="button"
                title={p.name}
                onClick={() => updateSingleSelected({ fill: p.fill, color: p.color })}
                className="h-5 w-5 rounded-full border border-black/15 transition-transform hover:scale-110"
                style={{ backgroundColor: p.fill }}
              />
            ))}
          {singleSelected.type === 'shape' &&
            SHAPE_PRESETS.map((p) => (
              <button
                key={p.fill}
                type="button"
                title={p.name}
                onClick={() => updateSingleSelected({ fill: p.fill, stroke: p.stroke })}
                className="h-5 w-5 rounded-md border transition-transform hover:scale-110"
                style={{ backgroundColor: p.fill, borderColor: p.stroke }}
              />
            ))}
          {singleSelected.type === 'connector' && (
            <div className="flex items-center gap-1">
              {(['orthogonal', 'curve', 'straight'] as ConnectorRouting[]).map((r) => (
                <button
                  key={r}
                  type="button"
                  onClick={() => updateSingleSelected({ routing: r })}
                  className={`rounded px-2 py-0.5 text-[11px] ${
                    (singleSelected as CanvasConnectorElement).routing === r
                      ? 'bg-[var(--accent)] text-[var(--accent-fg)]'
                      : 'hover:bg-[var(--bg-muted)] text-[var(--fg-secondary)]'
                  }`}
                >
                  {r === 'orthogonal' ? '折线' : r === 'curve' ? '曲线' : '直线'}
                </button>
              ))}
            </div>
          )}
          <div className="mx-1 h-4 w-px bg-[var(--border-subtle)]" />
          <button
            type="button"
            onClick={() => handleReorderZ('front')}
            title="置于顶层"
            className="rounded p-1 text-[var(--fg-secondary)] hover:bg-[var(--bg-muted)]"
          >
            <BringToFront className="h-3.5 w-3.5" />
          </button>
          <button
            type="button"
            onClick={() => handleReorderZ('back')}
            title="置于底层"
            className="rounded p-1 text-[var(--fg-secondary)] hover:bg-[var(--bg-muted)]"
          >
            <SendToBack className="h-3.5 w-3.5" />
          </button>
          <button
            type="button"
            onClick={handleDeleteSelected}
            title="删除 (Delete)"
            aria-label="删除"
            className="rounded p-1 text-[var(--danger)] hover:bg-[var(--danger-soft)]"
          >
            <Trash2 className="h-3.5 w-3.5" />
          </button>
        </div>
      )}

      {/* 右上角撤销/重做、成组与导出控件 */}
      <div className="absolute top-3 right-3 z-20 flex items-center gap-1 rounded-xl border border-[var(--border-subtle)] bg-[var(--bg-elevated)]/95 p-1 shadow-sm backdrop-blur-md">
        <button
          type="button"
          disabled={!historyRef.current.canUndo}
          onClick={handleUndo}
          title="撤销 (Ctrl+Z)"
          aria-label="撤销"
          className="rounded-lg p-1.5 text-[var(--fg-secondary)] hover:bg-[var(--bg-muted)] disabled:opacity-35"
        >
          <Undo2 className="h-3.5 w-3.5" />
        </button>
        <button
          type="button"
          disabled={!historyRef.current.canRedo}
          onClick={handleRedo}
          title="重做 (Ctrl+Y)"
          aria-label="重做"
          className="rounded-lg p-1.5 text-[var(--fg-secondary)] hover:bg-[var(--bg-muted)] disabled:opacity-35"
        >
          <Redo2 className="h-3.5 w-3.5" />
        </button>
        <button
          type="button"
          onClick={handleExportPng}
          title="导出 PNG 图片"
          aria-label="导出 PNG 图片"
          className="rounded-lg p-1.5 text-[var(--fg-secondary)] hover:bg-[var(--bg-muted)]"
        >
          <Download className="h-3.5 w-3.5" />
        </button>
        {selectedIds.length >= 2 && (
          <button
            type="button"
            onClick={handleGroupSelected}
            title="成组"
            aria-label="成组"
            className="rounded-lg p-1.5 text-[var(--fg-secondary)] hover:bg-[var(--bg-muted)]"
          >
            <GroupIcon className="h-3.5 w-3.5" />
          </button>
        )}
        {selectedIds.some((id) => Boolean(doc.elements[id]?.groupId)) && (
          <button
            type="button"
            onClick={handleUngroupSelected}
            title="解组"
            aria-label="解组"
            className="rounded-lg p-1.5 text-[var(--fg-secondary)] hover:bg-[var(--bg-muted)]"
          >
            <Ungroup className="h-3.5 w-3.5" />
          </button>
        )}
      </div>

      {/* Konva 三层动静隔离主舞台 */}
      <Stage
        ref={stageRef}
        width={stageSize.width}
        height={stageSize.height}
        onWheel={handleWheel}
        onMouseDown={handleStageMouseDown}
        onMouseMove={handleStageMouseMove}
        onMouseUp={handleStageMouseUp}
      >
        {/* Layer 1: BackgroundLayer — 关闭事件拾取，纯网格/点阵背景 */}
        <Layer listening={false}>
          <KonvaShape
            sceneFunc={(ctx) => {
              const mode = doc.viewport.gridMode;
              if (mode === 'none') return;
              const zoom = doc.viewport.zoom;
              const spacing = 28 * zoom;
              if (spacing < 8) return;
              const offsetX = ((doc.viewport.x % spacing) + spacing) % spacing;
              const offsetY = ((doc.viewport.y % spacing) + spacing) % spacing;
              ctx.fillStyle = isDark ? 'rgba(148, 163, 184, 0.22)' : 'rgba(100, 116, 139, 0.24)';
              ctx.strokeStyle = isDark ? 'rgba(148, 163, 184, 0.08)' : 'rgba(100, 116, 139, 0.09)';
              ctx.lineWidth = 1;

              if (mode === 'dots') {
                const r = Math.max(0.8, Math.min(1.5, zoom));
                for (let x = offsetX; x < stageSize.width; x += spacing) {
                  for (let y = offsetY; y < stageSize.height; y += spacing) {
                    ctx.beginPath();
                    ctx.arc(x, y, r, 0, Math.PI * 2);
                    ctx.fill();
                  }
                }
              } else {
                ctx.beginPath();
                for (let x = offsetX; x < stageSize.width; x += spacing) {
                  ctx.moveTo(x, 0);
                  ctx.lineTo(x, stageSize.height);
                }
                for (let y = offsetY; y < stageSize.height; y += spacing) {
                  ctx.moveTo(0, y);
                  ctx.lineTo(stageSize.width, y);
                }
                ctx.stroke();
              }
            }}
          />
        </Layer>

        {/* Layer 2: StaticSceneLayer — 仅承载视口裁剪后且未处于激活态的静止图元 */}
        <Layer
          x={doc.viewport.x}
          y={doc.viewport.y}
          scaleX={doc.viewport.zoom}
          scaleY={doc.viewport.zoom}
        >
          {staticElements.map((el) => renderElementNode(el))}
        </Layer>

        {/* Layer 3: InteractionLayer — 当前选中/拖拽图元、实时跟随连线、智能对齐线、框选与 Transformer */}
        <Layer
          x={doc.viewport.x}
          y={doc.viewport.y}
          scaleX={doc.viewport.zoom}
          scaleY={doc.viewport.zoom}
        >
          {interactionElements.map((el) => renderElementNode(el))}

          {/* 正在绘制中的临时连线预览及目标元素高亮/4向锚点 */}
          {draftConnector && (() => {
            const targetEl = draftConnector.hoverTargetId
              ? doc.elements[draftConnector.hoverTargetId]
              : undefined;
            const anchorR = 5 / doc.viewport.zoom;
            return (
              <>
                {targetEl && (
                  <Group
                    x={targetEl.x}
                    y={targetEl.y}
                    rotation={targetEl.rotation ?? 0}
                    listening={false}
                  >
                    <Rect
                      x={-3 / doc.viewport.zoom}
                      y={-3 / doc.viewport.zoom}
                      width={targetEl.width + 6 / doc.viewport.zoom}
                      height={targetEl.height + 6 / doc.viewport.zoom}
                      stroke="#2563EB"
                      strokeWidth={2 / doc.viewport.zoom}
                      dash={[4 / doc.viewport.zoom, 3 / doc.viewport.zoom]}
                      cornerRadius={6}
                    />
                    {[
                      { x: targetEl.width / 2, y: 0 },
                      { x: targetEl.width, y: targetEl.height / 2 },
                      { x: targetEl.width / 2, y: targetEl.height },
                      { x: 0, y: targetEl.height / 2 },
                    ].map((pt, i) => (
                      <Circle
                        key={i}
                        x={pt.x}
                        y={pt.y}
                        radius={anchorR}
                        fill="#FFFFFF"
                        stroke="#2563EB"
                        strokeWidth={2 / doc.viewport.zoom}
                      />
                    ))}
                  </Group>
                )}
                <Arrow
                  points={[
                    draftConnector.startPoint.x,
                    draftConnector.startPoint.y,
                    draftConnector.currentPoint.x,
                    draftConnector.currentPoint.y,
                  ]}
                  stroke="#2563EB"
                  fill="#2563EB"
                  strokeWidth={2}
                  dash={[6, 4]}
                  pointerLength={8}
                  pointerWidth={8}
                  listening={false}
                />
              </>
            );
          })()}

          {/* 拖拽对齐辅助线 */}
          {guides.map((g, idx) => (
            <Line
              key={idx}
              points={
                g.orientation === 'vertical'
                  ? [g.position, g.start, g.position, g.end]
                  : [g.start, g.position, g.end, g.position]
              }
              stroke="#EC4899"
              strokeWidth={1 / doc.viewport.zoom}
              dash={[4 / doc.viewport.zoom, 4 / doc.viewport.zoom]}
              listening={false}
            />
          ))}

          {/* 框选矩形 */}
          {marquee && (
            <Rect
              x={Math.min(marquee.startX, marquee.currentX)}
              y={Math.min(marquee.startY, marquee.currentY)}
              width={Math.abs(marquee.currentX - marquee.startX)}
              height={Math.abs(marquee.currentY - marquee.startY)}
              fill="rgba(37, 99, 235, 0.1)"
              stroke="#2563EB"
              strokeWidth={1 / doc.viewport.zoom}
              listening={false}
            />
          )}

          <Transformer
            ref={transformerRef}
            rotateEnabled
            keepRatio={false}
            borderStroke="#2563EB"
            anchorStroke="#2563EB"
            anchorFill="#FFFFFF"
            anchorSize={7}
            anchorCornerRadius={2}
          />
        </Layer>
      </Stage>

      {/* IME 安全中文多行文本编辑覆盖层 */}
      {textEdit && (
        <textarea
          autoFocus
          value={textEdit.value}
          onChange={(e) => setTextEdit((prev) => (prev ? { ...prev, value: e.target.value } : null))}
          onBlur={commitTextEdit}
          onKeyDown={(e) => {
            if (e.key === 'Escape') setTextEdit(null);
            if ((e.metaKey || e.ctrlKey) && e.key === 'Enter') commitTextEdit();
          }}
          style={{
            position: 'absolute',
            left: `${textEdit.x}px`,
            top: `${textEdit.y}px`,
            width: `${textEdit.width}px`,
            height: `${textEdit.height}px`,
            fontSize: `${textEdit.fontSize}px`,
            color: textEdit.color,
            textAlign: textEdit.align,
          }}
          className="selectable-text z-30 resize-none rounded-lg border-2 border-[var(--accent)] bg-[var(--bg-surface)]/95 p-2 leading-snug outline-none shadow-lg"
        />
      )}

      {/* 底部悬浮胶囊工具坞 */}
      {!readOnlyReason && (
        <div className="absolute bottom-4 left-1/2 z-20 flex -translate-x-1/2 items-center gap-1 rounded-2xl border border-[var(--border-subtle)] bg-[var(--bg-elevated)]/95 px-2 py-1.5 shadow-xl backdrop-blur-md">
          {(
            [
              { id: 'select', icon: MousePointer2, label: '选择 (V)' },
              { id: 'pan', icon: Hand, label: '抓手平移 (Space)' },
              { id: 'text', icon: Type, label: '文本框' },
              { id: 'sticky', icon: StickyNote, label: '便签' },
              { id: 'shape-rect', icon: Square, label: '圆角矩形' },
              { id: 'shape-ellipse', icon: Layers, label: '椭圆' },
              { id: 'shape-diamond', icon: Diamond, label: '菱形判断' },
              { id: 'connector', icon: ArrowUpRight, label: '智能连线（拖出并吸附目标）' },
              { id: 'section', icon: Frame, label: '分区容器' },
            ] as const
          ).map((item) => {
            const Icon = item.icon;
            const active = tool === item.id;
            return (
              <button
                key={item.id}
                type="button"
                title={item.label}
                onClick={() => setTool(item.id)}
                className={`flex h-8 w-8 items-center justify-center rounded-xl transition-colors ${
                  active
                    ? 'bg-[var(--accent)] text-[var(--accent-fg)] shadow-sm'
                    : 'text-[var(--fg-secondary)] hover:bg-[var(--bg-muted)]'
                }`}
              >
                <Icon className="h-4 w-4" />
              </button>
            );
          })}
          <div className="mx-1 h-5 w-px bg-[var(--border-subtle)]" />
          <button
            type="button"
            title="插入工作空间图片附件"
            onClick={handleInsertImage}
            className="flex h-8 w-8 items-center justify-center rounded-xl text-[var(--fg-secondary)] hover:bg-[var(--bg-muted)]"
          >
            <ImageIcon className="h-4 w-4" />
          </button>
          <div className="relative">
            <button
              type="button"
              title="插入工作空间文档引用卡"
              onClick={() => setDocRefMenuOpen((v) => !v)}
              className="flex h-8 w-8 items-center justify-center rounded-xl text-[var(--fg-secondary)] hover:bg-[var(--bg-muted)]"
            >
              <FileText className="h-4 w-4" />
            </button>
            {docRefMenuOpen && (
              <div className="sedge-scroll absolute bottom-11 right-0 max-h-60 w-64 overflow-y-auto rounded-xl border border-[var(--border-subtle)] bg-[var(--bg-elevated)] p-1.5 shadow-xl">
                <div className="px-2 py-1 text-[11px] font-medium text-[var(--fg-muted)]">
                  选择要引用到画板的文档
                </div>
                {linkSuggestions.length === 0 ? (
                  <div className="px-2 py-2 text-xs text-[var(--fg-muted)]">暂无可引用文档</div>
                ) : (
                  linkSuggestions.map((s) => (
                    <button
                      key={s.relativePath}
                      type="button"
                      onClick={() => handleInsertDocRef(s)}
                      className="flex w-full flex-col rounded-lg px-2 py-1.5 text-left hover:bg-[var(--bg-muted)]"
                    >
                      <span className="truncate text-xs font-medium text-[var(--fg-primary)]">
                        {s.title}
                      </span>
                      <span className="truncate text-[10.5px] text-[var(--fg-muted)]">
                        {s.relativePath}
                      </span>
                    </button>
                  ))
                )}
              </div>
            )}
          </div>
        </div>
      )}

      {/* 右下角缩放、适应画布与网格切换控件 */}
      <div className="absolute right-3 bottom-4 z-20 flex items-center gap-1 rounded-xl border border-[var(--border-subtle)] bg-[var(--bg-elevated)]/95 px-2 py-1 text-xs text-[var(--fg-secondary)] shadow-sm backdrop-blur-md">
        <button
          type="button"
          title="切换背景网格（点阵/网格/无）"
          onClick={() => {
            if (readOnlyReason) return;
            const order: CanvasGridMode[] = ['dots', 'lines', 'none'];
            const current = docRef.current;
            const next = order[(order.indexOf(current.viewport.gridMode) + 1) % order.length]!;
            const updated: CanvasDocumentV1 = {
              ...current,
              viewport: { ...current.viewport, gridMode: next },
            };
            docRef.current = updated;
            setDoc(updated);
            emitDocChange(updated);
          }}
          className="rounded p-1 hover:bg-[var(--bg-muted)]"
        >
          <Grid3x3 className="h-3.5 w-3.5" />
        </button>
        <button
          type="button"
          title="适应内容"
          onClick={handleFitView}
          className="rounded p-1 hover:bg-[var(--bg-muted)]"
        >
          <Maximize2 className="h-3.5 w-3.5" />
        </button>
        <button
          type="button"
          title="缩小"
          aria-label="缩小"
          onClick={() =>
            setDoc((prev) => ({
              ...prev,
              viewport: { ...prev.viewport, zoom: Math.max(0.2, prev.viewport.zoom / 1.2) },
            }))
          }
          className="rounded p-1 hover:bg-[var(--bg-muted)]"
        >
          <ZoomOut className="h-3.5 w-3.5" />
        </button>
        <span className="w-10 text-center font-mono text-[11px]">
          {Math.round(doc.viewport.zoom * 100)}%
        </span>
        <button
          type="button"
          title="放大"
          aria-label="放大"
          onClick={() =>
            setDoc((prev) => ({
              ...prev,
              viewport: { ...prev.viewport, zoom: Math.min(3.5, prev.viewport.zoom * 1.2) },
            }))
          }
          className="rounded p-1 hover:bg-[var(--bg-muted)]"
        >
          <ZoomIn className="h-3.5 w-3.5" />
        </button>
      </div>
    </div>
  );
};
