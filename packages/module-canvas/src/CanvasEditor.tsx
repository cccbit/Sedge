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
  CheckSquare,
  ChevronDown,
  Circle as CircleIcon,
  ClipboardPaste,
  Copy,
  Database,
  Diamond,
  Download,
  Eraser,
  FileText,
  Frame,
  Grid3x3,
  Hand,
  Highlighter,
  Image as ImageIcon,
  Lock,
  Map as MapIcon,
  Maximize2,
  MousePointer2,
  Pencil,
  Pill,
  Pin,
  PinOff,
  RectangleHorizontal,
  Redo2,
  Scissors,
  Square,
  StickyNote,
  Triangle,
  Type,
  Undo2,
  ZoomIn,
  ZoomOut,
} from 'lucide-react';
import { computeAssetRelativePath } from '@sedge/core';
import {
  getElementAnchorPoint,
  pickBestAnchorSide,
  resolveConnectorGeometry,
} from './connector';
import { exportCanvasToSvg } from './export';
import { computeSmartGuides, type AlignmentGuideLine } from './guides';
import { CanvasHistoryStack, buildPatchesFromDiff } from './history';
import {
  alignCanvasElements,
  cloneClipboardPayload,
  collectClipboardPayload,
  distributeCanvasElements,
  estimateCanvasLabelWidth,
  type AlignDirection,
  type CanvasClipboardPayload,
  type DistributeAxis,
} from './layout';
import {
  HIGHLIGHTER_COLOR_PRESETS,
  PEN_COLOR_PRESETS,
  PEN_WIDTH_PRESETS,
  SECTION_PRESETS,
  SHAPE_PRESETS,
  STICKY_PRESETS,
  createCanvasId,
  createConnectorElement,
  createDocRefElement,
  createImageElement,
  createPathElement,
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
import {
  eraseStrokeWithCircle,
  normalizeStrokePoints,
  simplifyPolyline,
} from './path';
import { CanvasSpatialIndex, getElementBounds } from './spatial-index';
import { CanvasMinimap } from './CanvasMinimap';
import {
  CanvasContextMenu,
  CanvasSelectionBar,
  type CanvasContextMenuState,
} from './CanvasToolbar';
import type {
  AnchorSide,
  CanvasConnectorElement,
  CanvasDocumentV1,
  CanvasElement,
  CanvasGridMode,
  CanvasPathElement,
  CanvasPoint,
  CanvasShapeVariant,
  CanvasToolMode,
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
  readonly onCreateDocument?: (params: {
    title: string;
    content: string;
  }) => Promise<{ relativePath: string; title: string; contentKind?: string } | null>;
  readonly onSaveExport?: (payload: {
    readonly fileName: string;
    readonly ext: 'svg';
    readonly content: string;
  }) => Promise<void> | void;
  /** 主工具坞停靠位置：bottom（底部横向）或 left（左侧纵向） */
  readonly toolbarPosition?: 'bottom' | 'left';
}

interface TextEditOverlayState {
  elementId: string;
  elementType: 'section' | 'connector' | 'sticky' | 'text' | 'shape';
  value: string;
  initialValue: string;
  x: number;
  y: number;
  /** 连线标签水平中心点（屏幕坐标），用于输入时居中向两侧自适应展开 */
  centerX?: number;
  width: number;
  height: number;
  /** 原始元素高度（屏幕坐标下限），防止内容删减时缩得比原元素更小 */
  minHeight?: number;
  fontSize: number;
  lineHeight: number;
  paddingTop: number;
  paddingRight: number;
  paddingBottom: number;
  paddingLeft: number;
  color: string;
  align: 'left' | 'center' | 'right';
  verticalCenter?: boolean;
  fontWeight?: 'normal' | 'bold' | 500 | 600;
  rotation?: number;
  /** 单行就地编辑态（分区标题 / 连线标签），支持动态宽度与 Enter 确认 */
  singleLine?: boolean;
  /** 进入编辑态时是否自动全选默认占位文字 */
  selectAllOnFocus?: boolean;
  /** 画布缩放倍率 */
  zoom: number;
}

interface TextEditContextMenuState {
  x: number;
  y: number;
  hasSelection: boolean;
}

interface MarqueeBox {
  startX: number;
  startY: number;
  currentX: number;
  currentY: number;
}

interface DraftConnectorState {
  startBinding?: { elementId: string; anchor: AnchorSide };
  startPoint: CanvasPoint;
  currentPoint: CanvasPoint;
  hoverTargetId?: string;
  hoverTargetAnchor?: Exclude<AnchorSide, 'auto'>;
  fromNodeAnchor?: boolean;
}

interface RebindConnectorState {
  connectorId: string;
  end: 'start' | 'end';
  currentPoint: CanvasPoint;
  hoverTargetId?: string;
  hoverTargetAnchor?: Exclude<AnchorSide, 'auto'>;
}

interface DraftCreateState {
  tool: Exclude<CanvasToolMode, 'select' | 'pan' | 'connector'>;
  startX: number;
  startY: number;
  currentX: number;
  currentY: number;
}

interface DraftStrokeState {
  mode: 'pen' | 'highlighter';
  points: CanvasPoint[];
  stroke: string;
  strokeWidth: number;
  opacity: number;
}

interface QuickConnectMenuState {
  startBinding: { elementId: string; anchor: AnchorSide };
  startPoint: CanvasPoint;
  worldPoint: CanvasPoint;
  screenX: number;
  screenY: number;
}

const DEFAULT_PLACEHOLDER_TEXTS = new Set([
  '',
  '双击编辑文本',
  '灵感便签…',
  '模块节点',
  '状态',
  '判断条件',
  '开始 / 结束',
  '数据库',
  '汇聚',
  '输入 / 输出',
  '节点',
]);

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
  onCreateDocument,
  onSaveExport,
  toolbarPosition = 'bottom',
}) => {
  const isDark = colorScheme === 'dark';
  const selectionColor = useMemo(() => {
    if (typeof window === 'undefined' || typeof document === 'undefined') return '#2563EB';
    const val = getComputedStyle(document.documentElement)
      .getPropertyValue('--selection-accent')
      .trim();
    return val || '#2563EB';
  }, [colorScheme]);
  const containerRef = useRef<HTMLDivElement | null>(null);
  const stageRef = useRef<Konva.Stage | null>(null);
  const clipboardRef = useRef<CanvasClipboardPayload>({ nodes: [], connectors: [] });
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
  const [toolLocked, setToolLocked] = useState(false);
  const [selectedIds, setSelectedIds] = useState<string[]>([]);
  const [hoveredElementId, setHoveredElementId] = useState<string | null>(null);
  const [draggingIds, setDraggingIds] = useState<Set<string>>(() => new Set());
  const [guides, setGuides] = useState<AlignmentGuideLine[]>([]);
  const [marquee, setMarquee] = useState<MarqueeBox | null>(null);
  const [draftConnector, setDraftConnector] = useState<DraftConnectorState | null>(null);
  const [rebindConnector, setRebindConnector] = useState<RebindConnectorState | null>(null);
  const [draftCreate, setDraftCreate] = useState<DraftCreateState | null>(null);
  const [draftStroke, setDraftStroke] = useState<DraftStrokeState | null>(null);
  const [penColor, setPenColor] = useState<string>(PEN_COLOR_PRESETS[0]!.stroke);
  const [highlighterColor, setHighlighterColor] = useState<string>(HIGHLIGHTER_COLOR_PRESETS[0]!.stroke);
  const [penWidth, setPenWidth] = useState<number>(3);
  const [eraserCursor, setEraserCursor] = useState<CanvasPoint | null>(null);
  const [activeShapeVariant, setActiveShapeVariant] = useState<CanvasShapeVariant>('rounded-rect');
  const [shapeMenuOpen, setShapeMenuOpen] = useState(false);
  const [brushMenuOpen, setBrushMenuOpen] = useState(false);
  const [quickConnectMenu, setQuickConnectMenu] = useState<QuickConnectMenuState | null>(null);
  const [minimapOpen, setMinimapOpen] = useState(false);
  const [exportMenuOpen, setExportMenuOpen] = useState(false);
  const [zoomMenuOpen, setZoomMenuOpen] = useState(false);
  const [textEdit, setTextEdit] = useState<TextEditOverlayState | null>(null);
  const [textContextMenu, setTextContextMenu] = useState<TextEditContextMenuState | null>(null);
  const [contextMenu, setContextMenu] = useState<CanvasContextMenuState | null>(null);
  const [docRefMenuOpen, setDocRefMenuOpen] = useState(false);
  const [spacePressed, setSpacePressed] = useState(false);
  const [shiftPressed, setShiftPressed] = useState(false);
  const [historyTick, setHistoryTick] = useState(0);
  const openTextEditorRef = useRef<((el: CanvasElement, initialChar?: string) => void) | null>(null);
  const textEditInputRef = useRef<HTMLInputElement | HTMLTextAreaElement | null>(null);

  // 拖拽事务快照：pointerdown 记录起点，pointerup 合并单条原子补丁
  const dragSnapshotRef = useRef<{
    elementsBefore: Record<string, CanvasElement>;
    movingIds: string[];
    startPointer?: CanvasPoint;
    initialPositions: Record<string, { x: number; y: number }>;
  } | null>(null);

  // 橡皮擦单次按压事务快照：松手时合并为单条原子 Undo 记录
  const eraserSnapshotRef = useRef<{
    elementsBefore: Record<string, CanvasElement>;
    touchedIds: Set<string>;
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
    setTextContextMenu(null);
    setContextMenu(null);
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

  // 监听来自左侧栏的图标修改，实时写入当前打开的 .board.json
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

  // 监听左侧工作空间文件树拖拽释放到当前画板：在落点插入文档引用卡
  useEffect(() => {
    if (typeof window === 'undefined') return;
    const onCanvasDropDoc = (e: Event) => {
      if (readOnlyReason) return;
      const detail = (
        e as CustomEvent<{
          relativePath?: string;
          title?: string;
          contentKind?: string;
          clientX?: number;
          clientY?: number;
        }>
      ).detail;
      if (!detail?.relativePath || typeof detail.clientX !== 'number' || typeof detail.clientY !== 'number') {
        return;
      }
      const container = containerRef.current;
      if (!container) return;
      const rect = container.getBoundingClientRect();
      if (
        detail.clientX < rect.left ||
        detail.clientX > rect.right ||
        detail.clientY < rect.top ||
        detail.clientY > rect.bottom
      ) {
        return;
      }
      const { x: vx, y: vy, zoom } = docRef.current.viewport;
      const worldX = (detail.clientX - rect.left - vx) / zoom;
      const worldY = (detail.clientY - rect.top - vy) / zoom;
      const refEl = createDocRefElement(
        Math.round(worldX - 130),
        Math.round(worldY - 46),
        getNextZIndex(docRef.current.elements),
        detail.relativePath,
        detail.title || detail.relativePath,
        detail.contentKind
      );
      commitElementsChange(
        '拖入文档引用卡',
        (prev) => ({ ...prev, elements: { ...prev.elements, [refEl.id]: refEl } }),
        [refEl.id]
      );
      setSelectedIds([refEl.id]);
    };
    window.addEventListener('sedge:canvas-drop-doc', onCanvasDropDoc);
    return () => {
      window.removeEventListener('sedge:canvas-drop-doc', onCanvasDropDoc);
    };
  }, [commitElementsChange, readOnlyReason]);

  const handleUndo = useCallback(() => {
    if (readOnlyReason) return;
    const undone = historyRef.current.undo(docRef.current);
    if (!undone) return;
    docRef.current = undone;
    setDoc(undone);
    setSelectedIds((prev) => prev.filter((id) => Boolean(undone.elements[id])));
    emitDocChange(undone);
    setHistoryTick((t) => t + 1);
  }, [emitDocChange, readOnlyReason]);

  const handleRedo = useCallback(() => {
    if (readOnlyReason) return;
    const redone = historyRef.current.redo(docRef.current);
    if (!redone) return;
    docRef.current = redone;
    setDoc(redone);
    setSelectedIds((prev) => prev.filter((id) => Boolean(redone.elements[id])));
    emitDocChange(redone);
    setHistoryTick((t) => t + 1);
  }, [emitDocChange, readOnlyReason]);

  const handleDeleteSelected = useCallback(() => {
    if (readOnlyReason || selectedIds.length === 0) return;
    const toDelete = new Set(
      selectedIds.filter((id) => {
        const el = docRef.current.elements[id];
        return Boolean(el && !el.locked);
      })
    );
    if (toDelete.size === 0) return;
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
    setSelectedIds((prev) => prev.filter((id) => !toDelete.has(id)));
  }, [commitElementsChange, readOnlyReason, selectedIds]);

  const pasteClipboardPayload = useCallback(
    (payload: CanvasClipboardPayload) => {
      if (readOnlyReason) return;
      if (payload.nodes.length === 0 && payload.connectors.length === 0) return;
      let newIds: string[] = [];
      commitElementsChange('复制/粘贴元素', (prev) => {
        const result = cloneClipboardPayload(
          payload,
          getNextZIndex(prev.elements),
          createCanvasId,
          24
        );
        if (result.elements.length === 0) return prev;
        const nextElements: Record<string, CanvasElement> = { ...prev.elements };
        for (const el of result.elements) {
          nextElements[el.id] = el;
        }
        newIds = result.newIds;
        return { ...prev, elements: nextElements };
      });
      if (newIds.length > 0) setSelectedIds(newIds);
    },
    [commitElementsChange, readOnlyReason]
  );

  const uploadAndInsertImages = useCallback(
    async (files: File[], worldAnchor: CanvasPoint) => {
      if (readOnlyReason || !onUploadAsset || files.length === 0) return;
      const createdIds: string[] = [];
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
        const fileName = file.name || `pasted-image-${Date.now()}.png`;
        const assetSubPath = await onUploadAsset({
          fileName,
          mimeType: file.type || 'image/png',
          bytesBase64,
        });
        const relRef = computeAssetRelativePath(relativePath, assetSubPath);
        const createdIdHolder: { id: string } = { id: '' };
        commitElementsChange(
          '插入图片附件',
          (prev) => {
            const imgEl = createImageElement(
              worldAnchor.x + i * 24,
              worldAnchor.y + i * 24,
              getNextZIndex(prev.elements),
              relRef,
              fileName
            );
            createdIdHolder.id = imgEl.id;
            return { ...prev, elements: { ...prev.elements, [imgEl.id]: imgEl } };
          },
          undefined
        );
        if (createdIdHolder.id) createdIds.push(createdIdHolder.id);
      }
      if (createdIds.length > 0) setSelectedIds(createdIds);
    },
    [commitElementsChange, onUploadAsset, readOnlyReason, relativePath]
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
    setExportMenuOpen(false);
  }, []);

  const handleExportSelectionPng = useCallback(() => {
    const stage = stageRef.current;
    if (!stage || selectedIds.length === 0) return;
    const currentDoc = docRef.current;
    let minX = Infinity;
    let minY = Infinity;
    let maxX = -Infinity;
    let maxY = -Infinity;
    for (const id of selectedIds) {
      const el = currentDoc.elements[id];
      if (!el) continue;
      const b = getElementBounds(el, currentDoc.elements);
      minX = Math.min(minX, b.minX);
      minY = Math.min(minY, b.minY);
      maxX = Math.max(maxX, b.maxX);
      maxY = Math.max(maxY, b.maxY);
    }
    if (!Number.isFinite(minX)) return;
    const pad = 16;
    const { x: vx, y: vy, zoom } = currentDoc.viewport;
    const sx = Math.max(0, Math.floor((minX - pad) * zoom + vx));
    const sy = Math.max(0, Math.floor((minY - pad) * zoom + vy));
    const ex = Math.min(stageSize.width, Math.ceil((maxX + pad) * zoom + vx));
    const ey = Math.min(stageSize.height, Math.ceil((maxY + pad) * zoom + vy));
    const width = Math.max(16, ex - sx);
    const height = Math.max(16, ey - sy);
    const dataUrl = stage.toDataURL({ x: sx, y: sy, width, height, pixelRatio: 2 });
    const a = document.createElement('a');
    a.href = dataUrl;
    a.download = `${currentDoc.title || 'canvas'}-selection.png`;
    document.body.appendChild(a);
    a.click();
    document.body.removeChild(a);
    setExportMenuOpen(false);
  }, [selectedIds, stageSize.height, stageSize.width]);

  const handleExportSvg = useCallback(() => {
    const currentDoc = docRef.current;
    const svg = exportCanvasToSvg(
      currentDoc,
      selectedIds.length > 0 ? selectedIds : undefined,
      isDark
    );
    const fileName = `${currentDoc.title || 'canvas'}.svg`;
    if (onSaveExport) {
      void onSaveExport({ fileName, ext: 'svg', content: svg });
      setExportMenuOpen(false);
      return;
    }
    const blob = new Blob([svg], { type: 'image/svg+xml;charset=utf-8' });
    const url = URL.createObjectURL(blob);
    const a = document.createElement('a');
    a.href = url;
    a.download = fileName;
    document.body.appendChild(a);
    a.click();
    document.body.removeChild(a);
    URL.revokeObjectURL(url);
    setExportMenuOpen(false);
  }, [isDark, onSaveExport, selectedIds]);

  const applyEraseAtPoint = useCallback((worldPt: CanvasPoint) => {
    const snap = eraserSnapshotRef.current;
    if (!snap || readOnlyReason) return;
    const radius = 14 / Math.max(0.4, docRef.current.viewport.zoom);
    const currentElements = docRef.current.elements;
    let mutated = false;
    const nextElements: Record<string, CanvasElement> = { ...currentElements };

    for (const el of Object.values(currentElements)) {
      if (el.type !== 'path' || el.locked) continue;
      const res = eraseStrokeWithCircle(el, worldPt.x, worldPt.y, radius, createCanvasId);
      if (!res.changed) continue;
      mutated = true;
      snap.touchedIds.add(el.id);
      delete nextElements[el.id];
      for (const piece of res.replacements) {
        nextElements[piece.id] = piece;
        snap.touchedIds.add(piece.id);
      }
    }

    if (mutated) {
      const nextDoc: CanvasDocumentV1 = { ...docRef.current, elements: nextElements };
      docRef.current = nextDoc;
      setDoc(nextDoc);
    }
  }, [readOnlyReason]);

  const flushEraserTransaction = useCallback(() => {
    const snap = eraserSnapshotRef.current;
    if (!snap) return;
    eraserSnapshotRef.current = null;
    if (snap.touchedIds.size === 0) return;
    const current = docRef.current;
    const patches = buildPatchesFromDiff(snap.elementsBefore, current.elements, snap.touchedIds);
    if (patches.length > 0) {
      historyRef.current.push({ label: '局部擦除', patches });
      setHistoryTick((t) => t + 1);
      setSelectedIds((prev) => prev.filter((id) => Boolean(current.elements[id])));
      emitDocChange(current);
    }
  }, [emitDocChange]);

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

      if (e.key === 'Shift') {
        setShiftPressed(true);
      }

      // 单选可编辑元素时：Enter / F2 进入编辑，或直接敲字符即刻打字（对标飞书画板）
      if (!readOnlyReason && selectedIds.length === 1 && !mod && !e.altKey) {
        const singleEl = docRef.current.elements[selectedIds[0]!];
        if (singleEl && !singleEl.locked) {
          if (e.key === 'Enter' || e.key === 'F2') {
            if (singleEl.type !== 'image' && singleEl.type !== 'path') {
              e.preventDefault();
              openTextEditorRef.current?.(singleEl);
              return;
            }
          } else if (
            (singleEl.type === 'sticky' || singleEl.type === 'text' || singleEl.type === 'shape') &&
            e.key !== ' ' &&
            (e.key.length === 1 || e.key === 'Process')
          ) {
            if (e.key.length === 1) {
              e.preventDefault();
              openTextEditorRef.current?.(singleEl, e.key);
            } else {
              openTextEditorRef.current?.(singleEl);
            }
            return;
          }
        }
      }

      if (e.code === 'Space' && !e.repeat) {
        setSpacePressed(true);
      } else if (!mod && !e.altKey && key === 'v') {
        setTool('select');
      } else if (!mod && !e.altKey && key === 'h') {
        setTool('pan');
      } else if (!mod && !e.altKey && !readOnlyReason && key === 't') {
        setTool('text');
      } else if (!mod && !e.altKey && !readOnlyReason && key === 's') {
        setTool('sticky');
      } else if (!mod && !e.altKey && !readOnlyReason && key === 'r') {
        setActiveShapeVariant('rounded-rect');
        setTool('shape-rect');
      } else if (!mod && !e.altKey && !readOnlyReason && key === 'o') {
        setActiveShapeVariant('ellipse');
        setTool('shape-ellipse');
      } else if (!mod && !e.altKey && !readOnlyReason && key === 'd') {
        setActiveShapeVariant('diamond');
        setTool('shape-diamond');
      } else if (!mod && !e.altKey && !readOnlyReason && key === 'l') {
        setTool('connector');
      } else if (!mod && !e.altKey && !readOnlyReason && key === 'f') {
        setTool('section');
      } else if (!mod && !e.altKey && !readOnlyReason && key === 'p') {
        setTool('pen');
      } else if (!mod && !e.altKey && !readOnlyReason && key === 'm') {
        setTool('highlighter');
      } else if (!mod && !e.altKey && !readOnlyReason && key === 'e') {
        setTool('eraser');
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
          clipboardRef.current = collectClipboardPayload(selectedIds, docRef.current.elements);
        }
      } else if (mod && key === 'v') {
        if (
          clipboardRef.current.nodes.length > 0 ||
          clipboardRef.current.connectors.length > 0
        ) {
          e.preventDefault();
          pasteClipboardPayload(clipboardRef.current);
        }
      } else if (mod && key === 'd') {
        if (selectedIds.length > 0) {
          e.preventDefault();
          const payload = collectClipboardPayload(selectedIds, docRef.current.elements);
          pasteClipboardPayload(payload);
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
        setToolLocked(false);
        setSelectedIds([]);
        setDraftConnector(null);
        setRebindConnector(null);
        setDraftCreate(null);
        setDraftStroke(null);
        setEraserCursor(null);
        setContextMenu(null);
        setDocRefMenuOpen(false);
        setExportMenuOpen(false);
        setZoomMenuOpen(false);
        setShapeMenuOpen(false);
        setBrushMenuOpen(false);
        setQuickConnectMenu(null);
      }
    };
    const onPaste = (e: ClipboardEvent) => {
      if (textEdit || readOnlyReason || !onUploadAsset) return;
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
      const items = Array.from(e.clipboardData?.items ?? []);
      const imageFiles = items
        .filter((item) => item.type.startsWith('image/'))
        .map((item) => item.getAsFile())
        .filter((f): f is File => Boolean(f));
      if (imageFiles.length === 0) return;
      e.preventDefault();
      const vp = docRef.current.viewport;
      const centerWorld = {
        x: (stageSize.width / 2 - vp.x) / vp.zoom - 140,
        y: (stageSize.height / 2 - vp.y) / vp.zoom - 95,
      };
      void uploadAndInsertImages(imageFiles, centerWorld);
    };
    const onKeyUp = (e: KeyboardEvent) => {
      if (e.code === 'Space') setSpacePressed(false);
      if (e.key === 'Shift') setShiftPressed(false);
    };
    const onWindowBlurOrMouseUp = () => {
      setSpacePressed(false);
      setShiftPressed(false);
      isPanningRef.current = false;
      panLastPosRef.current = null;
      setMarquee(null);
      setDraftCreate(null);
      setDraftStroke(null);
      setEraserCursor(null);
      setRebindConnector(null);
      flushEraserTransaction();
    };
    window.addEventListener('keydown', onKeyDown);
    window.addEventListener('keyup', onKeyUp);
    window.addEventListener('paste', onPaste);
    window.addEventListener('blur', onWindowBlurOrMouseUp);
    window.addEventListener('mouseup', onWindowBlurOrMouseUp);
    return () => {
      window.removeEventListener('keydown', onKeyDown);
      window.removeEventListener('keyup', onKeyUp);
      window.removeEventListener('paste', onPaste);
      window.removeEventListener('blur', onWindowBlurOrMouseUp);
      window.removeEventListener('mouseup', onWindowBlurOrMouseUp);
    };
  }, [
    commitElementsChange,
    flushEraserTransaction,
    handleDeleteSelected,
    handleRedo,
    handleUndo,
    onUploadAsset,
    pasteClipboardPayload,
    readOnlyReason,
    selectedIds,
    stageSize.height,
    stageSize.width,
    textEdit,
    uploadAndInsertImages,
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

  // 统一承载视口裁剪后的可见图元，避免选中/拖拽时跨 Layer 卸载重挂导致 Konva 拖拽中断
  const visibleElements = useMemo(() => {
    const list: CanvasElement[] = [];
    for (const el of Object.values(doc.elements)) {
      if (visibleElementIds.has(el.id)) list.push(el);
    }
    list.sort((a, b) => {
      // 分区始终位于底层，连线位于上层，同级按 zIndex
      const rank = (el: CanvasElement) => (el.type === 'section' ? 0 : el.type === 'connector' ? 2 : 1);
      const rDiff = rank(a) - rank(b);
      return rDiff !== 0 ? rDiff : a.zIndex - b.zIndex;
    });
    return list;
  }, [doc.elements, visibleElementIds]);

  // 仅当选中集合、锁定状态或节点显隐变化时重绑 Transformer（拖拽帧中绝不重复 tr.nodes）
  const selectedTransformKey = useMemo(
    () =>
      selectedIds
        .map((id) => {
          const el = doc.elements[id];
          if (!el || el.type === 'connector' || el.locked || !visibleElementIds.has(id)) return '';
          return `${id}:${el.width}x${el.height}:${el.rotation ?? 0}`;
        })
        .filter(Boolean)
        .join('|'),
    [selectedIds, doc.elements, visibleElementIds]
  );

  // 同步 Konva Transformer 绑定节点
  useEffect(() => {
    if (draggingIds.size > 0) return;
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
      const el = docRef.current.elements[id];
      if (!el || el.type === 'connector' || el.locked) continue;
      const node = stage.findOne(`#node-${id}`);
      if (node) nodes.push(node);
    }
    tr.nodes(nodes);
    tr.getLayer()?.batchDraw();
  }, [selectedIds, selectedTransformKey, readOnlyReason, draggingIds.size]);

  // Ctrl/Cmd+滚轮（含触控板双指捏合）缩放；普通滚轮/双指滑动平移画布
  const handleWheel = (e: Konva.KonvaEventObject<WheelEvent>) => {
    e.evt.preventDefault();
    if (textEdit) {
      commitTextEdit();
    }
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
    setContextMenu(null);
    setTextContextMenu(null);
    setDocRefMenuOpen(false);
    setExportMenuOpen(false);
    setZoomMenuOpen(false);
    setShapeMenuOpen(false);
    setBrushMenuOpen(false);
    setQuickConnectMenu(null);
    if (e.evt.button === 2) return;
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

    if ((tool === 'pen' || tool === 'highlighter') && !readOnlyReason) {
      const isHi = tool === 'highlighter';
      setDraftStroke({
        mode: tool,
        points: [worldPt],
        stroke: isHi
          ? highlighterColor
          : isDark && penColor === '#1E293B'
            ? '#F1F5F9'
            : penColor,
        strokeWidth: isHi ? Math.max(14, penWidth * 4) : penWidth,
        opacity: isHi ? 0.4 : 1,
      });
      return;
    }

    if (tool === 'eraser' && !readOnlyReason) {
      eraserSnapshotRef.current = {
        elementsBefore: docRef.current.elements,
        touchedIds: new Set(),
      };
      setEraserCursor(worldPt);
      applyEraseAtPoint(worldPt);
      return;
    }

    if (tool === 'connector' && !readOnlyReason) {
      const hit = findElementAtPoint(worldPt);
      const startAnchor = hit ? pickBestAnchorSide(hit, worldPt) : undefined;
      setDraftConnector({
        startBinding: hit ? { elementId: hit.id, anchor: startAnchor ?? 'auto' } : undefined,
        startPoint: hit && startAnchor ? getElementAnchorPoint(hit, startAnchor) : worldPt,
        currentPoint: worldPt,
      });
      return;
    }

    if (
      clickedEmpty &&
      tool !== 'select' &&
      tool !== 'connector' &&
      tool !== 'pen' &&
      tool !== 'highlighter' &&
      tool !== 'eraser' &&
      !readOnlyReason
    ) {
      setDraftCreate({
        tool,
        startX: worldPt.x,
        startY: worldPt.y,
        currentX: worldPt.x,
        currentY: worldPt.y,
      });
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
    if (draftStroke) {
      setDraftStroke((prev) => {
        if (!prev) return null;
        const last = prev.points[prev.points.length - 1];
        if (last && Math.hypot(worldPt.x - last.x, worldPt.y - last.y) < 2 / Math.max(0.4, doc.viewport.zoom)) {
          return prev;
        }
        return { ...prev, points: [...prev.points, worldPt] };
      });
      return;
    }

    if (tool === 'eraser' && !readOnlyReason) {
      setEraserCursor(worldPt);
      if (eraserSnapshotRef.current) {
        applyEraseAtPoint(worldPt);
      }
      return;
    }

    if (rebindConnector) {
      const connEl = doc.elements[rebindConnector.connectorId];
      const otherBoundId =
        connEl?.type === 'connector'
          ? rebindConnector.end === 'start'
            ? connEl.endBinding?.elementId
            : connEl.startBinding?.elementId
          : undefined;
      const hit = findElementAtPoint(worldPt);
      const validHit = hit && hit.id !== otherBoundId ? hit : null;
      const hoverTargetAnchor = validHit ? pickBestAnchorSide(validHit, worldPt) : undefined;
      const snappedPt =
        validHit && hoverTargetAnchor
          ? getElementAnchorPoint(validHit, hoverTargetAnchor)
          : worldPt;
      setRebindConnector((prev) =>
        prev
          ? {
              ...prev,
              currentPoint: snappedPt,
              hoverTargetId: validHit?.id,
              hoverTargetAnchor,
            }
          : null
      );
      return;
    }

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
      const validHit = hit && hit.id !== draftConnector.startBinding?.elementId ? hit : null;
      const hoverTargetAnchor = validHit ? pickBestAnchorSide(validHit, currentPoint) : undefined;
      const snappedEnd =
        validHit && hoverTargetAnchor
          ? getElementAnchorPoint(validHit, hoverTargetAnchor)
          : currentPoint;
      setDraftConnector((prev) =>
        prev
          ? {
              ...prev,
              currentPoint: snappedEnd,
              hoverTargetId: validHit?.id,
              hoverTargetAnchor,
            }
          : null
      );
      return;
    }

    if (draftCreate) {
      let cx = worldPt.x;
      let cy = worldPt.y;
      if (e.evt.shiftKey) {
        const dx = cx - draftCreate.startX;
        const dy = cy - draftCreate.startY;
        const side = Math.max(Math.abs(dx), Math.abs(dy));
        cx = draftCreate.startX + Math.sign(dx || 1) * side;
        cy = draftCreate.startY + Math.sign(dy || 1) * side;
      }
      setDraftCreate((prev) => (prev ? { ...prev, currentX: cx, currentY: cy } : null));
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

    if (draftStroke && !readOnlyReason) {
      const stroke = draftStroke;
      setDraftStroke(null);
      const pts = stroke.points.length === 1
        ? [stroke.points[0]!, { x: stroke.points[0]!.x + 1, y: stroke.points[0]!.y + 1 }]
        : simplifyPolyline(stroke.points, 1.4 / Math.max(0.5, doc.viewport.zoom));
      const norm = normalizeStrokePoints(pts, Math.max(4, Math.ceil(stroke.strokeWidth / 2)));
      if (norm) {
        const pathEl = createPathElement({
          x: norm.x,
          y: norm.y,
          width: norm.width,
          height: norm.height,
          points: norm.points,
          zIndex: getNextZIndex(docRef.current.elements),
          mode: stroke.mode,
          stroke: stroke.stroke,
          strokeWidth: stroke.strokeWidth,
          opacity: stroke.opacity,
        });
        commitElementsChange(
          stroke.mode === 'highlighter' ? '荧光笔标注' : '自由绘制',
          (prev) => ({ ...prev, elements: { ...prev.elements, [pathEl.id]: pathEl } }),
          [pathEl.id]
        );
      }
      return;
    }

    if (eraserSnapshotRef.current) {
      flushEraserTransaction();
      return;
    }

    if (rebindConnector && !readOnlyReason) {
      const { connectorId, end, currentPoint, hoverTargetId, hoverTargetAnchor } = rebindConnector;
      setRebindConnector(null);
      commitElementsChange(
        '调整连线端点',
        (prev) => {
          const cur = prev.elements[connectorId];
          if (!cur || cur.type !== 'connector' || cur.locked) return prev;
          const nextConn: CanvasConnectorElement = { ...cur };
          if (end === 'start') {
            nextConn.startPoint = currentPoint;
            nextConn.startBinding = hoverTargetId
              ? { elementId: hoverTargetId, anchor: hoverTargetAnchor ?? 'auto' }
              : undefined;
          } else {
            nextConn.endPoint = currentPoint;
            nextConn.endBinding = hoverTargetId
              ? { elementId: hoverTargetId, anchor: hoverTargetAnchor ?? 'auto' }
              : undefined;
          }
          return { ...prev, elements: { ...prev.elements, [connectorId]: nextConn } };
        },
        [connectorId]
      );
      return;
    }

    if (draftConnector && !readOnlyReason) {
      const hitEnd = draftConnector.hoverTargetId
        ? doc.elements[draftConnector.hoverTargetId]
        : findElementAtPoint(draftConnector.currentPoint);
      const dist = Math.hypot(
        draftConnector.currentPoint.x - draftConnector.startPoint.x,
        draftConnector.currentPoint.y - draftConnector.startPoint.y
      );
      const wasFromNodeAnchor = Boolean(draftConnector.fromNodeAnchor);
      const hasValidTarget = Boolean(hitEnd && hitEnd.id !== draftConnector.startBinding?.elementId);

      if (wasFromNodeAnchor && draftConnector.startBinding && !hasValidTarget) {
        const binding = draftConnector.startBinding;
        const startPt = draftConnector.startPoint;
        const endPt = draftConnector.currentPoint;
        setDraftConnector(null);
        if (dist <= 14) {
          // 单击节点 4 向锚点：沿该方向自动生成同类型相邻节点并建立连线
          spawnConnectedNode(binding.elementId, binding.anchor, 'same');
        } else {
          // 从锚点拖至空白处释放：弹出“连接到新节点”快捷面板
          const { x: vx, y: vy, zoom } = docRef.current.viewport;
          setQuickConnectMenu({
            startBinding: binding,
            startPoint: startPt,
            worldPoint: endPt,
            screenX: endPt.x * zoom + vx,
            screenY: endPt.y * zoom + vy,
          });
        }
        return;
      }

      if (dist > 14 || hasValidTarget) {
        const newConn = createConnectorElement({
          zIndex: getNextZIndex(doc.elements),
          startPoint: draftConnector.startPoint,
          endPoint: draftConnector.currentPoint,
          startBinding: draftConnector.startBinding,
          endBinding:
            hasValidTarget && hitEnd
              ? { elementId: hitEnd.id, anchor: draftConnector.hoverTargetAnchor ?? 'auto' }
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
      if (!toolLocked && !wasFromNodeAnchor) {
        setTool('select');
      }
      return;
    }

    if (draftCreate && !readOnlyReason) {
      const minX = Math.min(draftCreate.startX, draftCreate.currentX);
      const minY = Math.min(draftCreate.startY, draftCreate.currentY);
      const dragW = Math.abs(draftCreate.currentX - draftCreate.startX);
      const dragH = Math.abs(draftCreate.currentY - draftCreate.startY);
      const isDragSized = dragW >= 24 && dragH >= 24;
      const nextZ = getNextZIndex(doc.elements);
      let created: CanvasElement | null = null;
      const cx = draftCreate.startX;
      const cy = draftCreate.startY;

      const defaultLabelForShape = (variant: CanvasShapeVariant): string => {
        switch (variant) {
          case 'ellipse':
            return '状态';
          case 'diamond':
            return '判断条件';
          case 'pill':
            return '开始 / 结束';
          case 'cylinder':
            return '数据库';
          case 'triangle':
            return '汇聚';
          case 'parallelogram':
            return '输入 / 输出';
          default:
            return '模块节点';
        }
      };

      if (draftCreate.tool === 'text') {
        created = createTextElement(isDragSized ? minX : cx - 90, isDragSized ? minY : cy - 22, nextZ);
        if (isDragSized) created = { ...created, width: Math.round(dragW), height: Math.round(Math.max(36, dragH)) };
      } else if (draftCreate.tool === 'sticky') {
        created = createStickyElement(
          isDragSized ? minX : cx - 100,
          isDragSized ? minY : cy - 75,
          nextZ,
          '灵感便签…',
          Object.keys(doc.elements).length
        );
        if (isDragSized) created = { ...created, width: Math.round(Math.max(120, dragW)), height: Math.round(Math.max(90, dragH)) };
      } else if (draftCreate.tool === 'shape-rect') {
        const variant = activeShapeVariant;
        created = createShapeElement(
          isDragSized ? minX : cx - 90,
          isDragSized ? minY : cy - 42,
          nextZ,
          variant,
          defaultLabelForShape(variant)
        );
        if (isDragSized) created = { ...created, width: Math.round(Math.max(60, dragW)), height: Math.round(Math.max(40, dragH)) };
      } else if (draftCreate.tool === 'shape-ellipse') {
        created = createShapeElement(isDragSized ? minX : cx - 95, isDragSized ? minY : cy - 38, nextZ, 'ellipse', '状态');
        if (isDragSized) created = { ...created, width: Math.round(Math.max(60, dragW)), height: Math.round(Math.max(40, dragH)) };
      } else if (draftCreate.tool === 'shape-diamond') {
        created = createShapeElement(isDragSized ? minX : cx - 80, isDragSized ? minY : cy - 55, nextZ, 'diamond', '判断条件');
        if (isDragSized) created = { ...created, width: Math.round(Math.max(70, dragW)), height: Math.round(Math.max(50, dragH)) };
      } else if (draftCreate.tool === 'section') {
        created = createSectionElement(isDragSized ? minX : cx - 220, isDragSized ? minY : cy - 150, getMinZIndex(doc.elements));
        if (isDragSized) created = { ...created, width: Math.round(Math.max(180, dragW)), height: Math.round(Math.max(120, dragH)) };
      }

      setDraftCreate(null);
      if (created) {
        const elToAdd = created;
        commitElementsChange(
          '新增元素',
          (prev) => ({ ...prev, elements: { ...prev.elements, [elToAdd.id]: elToAdd } }),
          [elToAdd.id]
        );
        setSelectedIds([elToAdd.id]);
        if (!toolLocked) {
          setTool('select');
          if (elToAdd.type === 'text' || elToAdd.type === 'sticky' || elToAdd.type === 'shape') {
            openTextEditor(elToAdd);
          }
        }
      }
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
    if (!selectedIds.includes(el.id)) {
      setSelectedIds(baseSelection);
    }
    const container = stageRef.current?.container();
    if (container) container.style.cursor = 'grabbing';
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
    const container = stageRef.current?.container();
    if (container) container.style.cursor = tool === 'select' ? 'move' : '';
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
        if (cur.type === 'path') {
          const sx = cur.width > 0 ? nextWidth / cur.width : scaleX;
          const sy = cur.height > 0 ? nextHeight / cur.height : scaleY;
          const scaledPoints = cur.points.map((v, idx) =>
            Math.round(v * (idx % 2 === 0 ? sx : sy) * 10) / 10
          );
          const nextPath: CanvasPathElement = {
            ...cur,
            x: nextX,
            y: nextY,
            width: nextWidth,
            height: nextHeight,
            rotation: nextRotation,
            points: scaledPoints,
          };
          return {
            ...prev,
            elements: { ...prev.elements, [el.id]: nextPath },
          };
        }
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

  // 估算便签 / 文本框多行折行后的世界坐标高度（编辑态实时撑高与提交态保持完全一致）
  const estimateMultilineWorldHeight = (
    value: string,
    worldWidth: number,
    fontSize: number,
    elementType: 'sticky' | 'text'
  ): number => {
    const padX = elementType === 'sticky' ? 28 : 8;
    const padY = elementType === 'sticky' ? 28 : 10;
    const innerW = Math.max(40, worldWidth - padX);
    const lineHeightPx = (fontSize || 14) * 1.48;
    let visualLines = 0;
    for (const rawLine of value.split('\n')) {
      let linePx = 0;
      for (const ch of rawLine) {
        linePx += ch.charCodeAt(0) > 255 ? fontSize : fontSize * 0.56;
      }
      visualLines += Math.max(1, Math.ceil(linePx / innerW));
    }
    return Math.ceil(visualLines * lineHeightPx + padY);
  };

  // 双击 / Enter / 直接输入进入透明无缝就地编辑态（中文 IME 安全，视觉直接贴合元素本身）
  const openTextEditor = (el: CanvasElement, initialChar?: string) => {
    if (readOnlyReason) return;
    if (el.type === 'doc-ref') {
      if (!initialChar && el.targetPath) onOpenLink?.(el.targetPath);
      return;
    }
    if (el.type === 'image' || el.type === 'path') return;

    setTextContextMenu(null);
    setContextMenu(null);
    const { x: vx, y: vy, zoom } = docRef.current.viewport;
    if (el.type === 'connector') {
      const geom = resolveConnectorGeometry(el, docRef.current.elements);
      const baseLabel = el.label ?? '';
      const value = initialChar ? `${baseLabel}${initialChar}` : baseLabel;
      const labelW = Math.max(64, estimateCanvasLabelWidth(value || '标签', 11.5) + 16);
      const centerX = geom.labelPosition.x * zoom + vx;
      const screenW = labelW * zoom;
      setTextEdit({
        elementId: el.id,
        elementType: 'connector',
        value,
        initialValue: baseLabel,
        x: centerX - screenW / 2,
        centerX,
        y: (geom.labelPosition.y - 12) * zoom + vy,
        width: screenW,
        height: 24 * zoom,
        fontSize: 11.5 * zoom,
        lineHeight: 1.2,
        paddingTop: 0,
        paddingRight: 8 * zoom,
        paddingBottom: 0,
        paddingLeft: 8 * zoom,
        color: isDark ? '#E2E8F0' : '#334155',
        align: 'center',
        singleLine: true,
        selectAllOnFocus: initialChar === undefined && baseLabel.length > 0,
        zoom,
      });
      return;
    }

    if (el.type === 'section') {
      const rawTitle = el.title || '分区';
      const value =
        initialChar !== undefined
          ? DEFAULT_PLACEHOLDER_TEXTS.has(rawTitle.trim()) || rawTitle.trim() === '新分区' || rawTitle.trim() === '分区'
            ? initialChar
            : `${rawTitle}${initialChar}`
          : rawTitle;
      const labelWidthWorld = Math.max(54, estimateCanvasLabelWidth(value || '分区', 13) + 14);
      setTextEdit({
        elementId: el.id,
        elementType: 'section',
        value,
        initialValue: el.title,
        x: el.x * zoom + vx,
        y: (el.y - 36) * zoom + vy,
        width: labelWidthWorld * zoom,
        height: 28 * zoom,
        fontSize: 13 * zoom,
        lineHeight: 1.2,
        paddingTop: 0,
        paddingRight: 10 * zoom,
        paddingBottom: 0,
        paddingLeft: 10 * zoom,
        color: isDark ? '#E2E8F0' : '#475569',
        align: 'left',
        fontWeight: 500,
        rotation: el.rotation ?? 0,
        singleLine: true,
        selectAllOnFocus: initialChar === undefined,
        zoom,
      });
      return;
    }

    const rawValue = el.text;
    const isPlaceholder = DEFAULT_PLACEHOLDER_TEXTS.has(rawValue.trim());
    const value =
      initialChar !== undefined
        ? isPlaceholder
          ? initialChar
          : `${rawValue}${initialChar}`
        : rawValue;
    const fontSize = el.fontSize;
    const color =
      el.type === 'text' && isDark && el.color === '#1E293B'
        ? '#F1F5F9'
        : el.color;
    const align =
      el.type === 'shape' ? 'center' : el.type === 'text' ? el.align : 'left';
    const rawWeight = el.type === 'text' ? el.fontWeight : 'normal';
    const fontWeight: TextEditOverlayState['fontWeight'] =
      rawWeight === 'medium' ? 500 : rawWeight === 'semibold' ? 600 : rawWeight;

    if (el.type === 'shape') {
      const padTopWorld =
        el.shape === 'cylinder'
          ? Math.min(24, el.height * 0.24)
          : el.shape === 'triangle'
            ? el.height * 0.3
            : 8;
      const innerHWorld =
        el.shape === 'cylinder'
          ? Math.max(20, el.height - Math.min(32, el.height * 0.34))
          : el.shape === 'triangle'
            ? Math.max(20, el.height * 0.62)
            : Math.max(20, el.height - 16);
      const padBottomWorld = Math.max(0, el.height - padTopWorld - innerHWorld);
      setTextEdit({
        elementId: el.id,
        elementType: 'shape',
        value,
        initialValue: rawValue,
        x: el.x * zoom + vx,
        y: el.y * zoom + vy,
        width: el.width * zoom,
        height: el.height * zoom,
        fontSize: fontSize * zoom,
        lineHeight: 1.35,
        paddingTop: padTopWorld * zoom,
        paddingRight: 12 * zoom,
        paddingBottom: padBottomWorld * zoom,
        paddingLeft: 12 * zoom,
        color,
        align,
        verticalCenter: true,
        fontWeight,
        rotation: el.rotation ?? 0,
        selectAllOnFocus: initialChar === undefined && isPlaceholder,
        zoom,
      });
      return;
    }

    const padWorld = el.type === 'sticky' ? 14 : 4;
    const screenH = el.height * zoom;
    setTextEdit({
      elementId: el.id,
      elementType: el.type,
      value,
      initialValue: rawValue,
      x: el.x * zoom + vx,
      y: el.y * zoom + vy,
      width: el.width * zoom,
      height: screenH,
      minHeight: screenH,
      fontSize: fontSize * zoom,
      lineHeight: 1.45,
      paddingTop: padWorld * zoom,
      paddingRight: padWorld * zoom,
      paddingBottom: padWorld * zoom,
      paddingLeft: padWorld * zoom,
      color,
      align,
      fontWeight,
      rotation: el.rotation ?? 0,
      selectAllOnFocus: initialChar === undefined && isPlaceholder,
      zoom,
    });
  };
  openTextEditorRef.current = openTextEditor;

  // 飞书画板式：从锚点单击或拖到空白处快速生成相连节点
  const spawnConnectedNode = (
    sourceId: string,
    side: AnchorSide,
    kind: 'same' | 'rounded-rect' | 'ellipse' | 'diamond' | 'sticky' | 'text' | 'free-line',
    targetWorldPoint?: CanvasPoint
  ) => {
    if (readOnlyReason) return;
    const currentDoc = docRef.current;
    const sourceEl = currentDoc.elements[sourceId];
    if (!sourceEl) return;
    const resolvedSide: Exclude<AnchorSide, 'auto'> = side === 'auto' ? 'right' : side;
    const oppositeMap: Record<Exclude<AnchorSide, 'auto'>, Exclude<AnchorSide, 'auto'>> = {
      top: 'bottom',
      right: 'left',
      bottom: 'top',
      left: 'right',
    };
    const startPt = getElementAnchorPoint(sourceEl, resolvedSide);

    if (kind === 'free-line' && targetWorldPoint) {
      const newConn = createConnectorElement({
        zIndex: getNextZIndex(currentDoc.elements),
        startPoint: startPt,
        endPoint: targetWorldPoint,
        startBinding: { elementId: sourceId, anchor: resolvedSide },
      });
      commitElementsChange(
        '新增连线',
        (prev) => ({ ...prev, elements: { ...prev.elements, [newConn.id]: newConn } }),
        [newConn.id]
      );
      setSelectedIds([newConn.id]);
      return;
    }

    const nextZ = getNextZIndex(currentDoc.elements);
    let newNode: CanvasElement;
    if (kind === 'sticky' || (kind === 'same' && sourceEl.type === 'sticky')) {
      newNode = createStickyElement(
        0,
        0,
        nextZ,
        '灵感便签…',
        Object.keys(currentDoc.elements).length
      );
      if (sourceEl.type === 'sticky') {
        newNode = { ...newNode, width: sourceEl.width, height: sourceEl.height, fill: sourceEl.fill };
      }
    } else if (kind === 'text' || (kind === 'same' && sourceEl.type === 'text')) {
      newNode = createTextElement(0, 0, nextZ, '双击编辑文本');
    } else if (kind === 'ellipse') {
      newNode = createShapeElement(0, 0, nextZ, 'ellipse', '状态');
    } else if (kind === 'diamond') {
      newNode = createShapeElement(0, 0, nextZ, 'diamond', '判断条件');
    } else if (kind === 'same' && sourceEl.type === 'shape') {
      newNode = createShapeElement(0, 0, nextZ, sourceEl.shape, '模块节点');
      newNode = {
        ...newNode,
        width: sourceEl.width,
        height: sourceEl.height,
        fill: sourceEl.fill,
        stroke: sourceEl.stroke,
        color: sourceEl.color,
      };
    } else {
      newNode = createShapeElement(0, 0, nextZ, 'rounded-rect', '模块节点');
    }

    const gap = 96;
    let nx = sourceEl.x;
    let ny = sourceEl.y;
    if (targetWorldPoint) {
      if (resolvedSide === 'right') {
        nx = targetWorldPoint.x;
        ny = targetWorldPoint.y - newNode.height / 2;
      } else if (resolvedSide === 'left') {
        nx = targetWorldPoint.x - newNode.width;
        ny = targetWorldPoint.y - newNode.height / 2;
      } else if (resolvedSide === 'bottom') {
        nx = targetWorldPoint.x - newNode.width / 2;
        ny = targetWorldPoint.y;
      } else {
        nx = targetWorldPoint.x - newNode.width / 2;
        ny = targetWorldPoint.y - newNode.height;
      }
    } else {
      if (resolvedSide === 'right') {
        nx = sourceEl.x + sourceEl.width + gap;
        ny = sourceEl.y + (sourceEl.height - newNode.height) / 2;
      } else if (resolvedSide === 'left') {
        nx = sourceEl.x - gap - newNode.width;
        ny = sourceEl.y + (sourceEl.height - newNode.height) / 2;
      } else if (resolvedSide === 'bottom') {
        nx = sourceEl.x + (sourceEl.width - newNode.width) / 2;
        ny = sourceEl.y + sourceEl.height + gap;
      } else {
        nx = sourceEl.x + (sourceEl.width - newNode.width) / 2;
        ny = sourceEl.y - gap - newNode.height;
      }
    }

    newNode = { ...newNode, x: Math.round(nx), y: Math.round(ny) };
    const targetAnchor = oppositeMap[resolvedSide];
    const endPt = getElementAnchorPoint(newNode, targetAnchor);
    const newConn = createConnectorElement({
      zIndex: nextZ + 1,
      startPoint: startPt,
      endPoint: endPt,
      startBinding: { elementId: sourceId, anchor: resolvedSide },
      endBinding: { elementId: newNode.id, anchor: targetAnchor },
    });

    commitElementsChange(
      '快速创建关联节点',
      (prev) => ({
        ...prev,
        elements: {
          ...prev.elements,
          [newNode.id]: newNode,
          [newConn.id]: newConn,
        },
      }),
      [newNode.id, newConn.id]
    );
    setSelectedIds([newNode.id]);
    openTextEditor(newNode);
  };

  const commitTextEdit = () => {
    if (!textEdit) return;
    const { elementId, value, initialValue } = textEdit;
    setTextEdit(null);
    setTextContextMenu(null);
    if (value === initialValue) return;
    commitElementsChange(
      '编辑文本',
      (prev) => {
        const cur = prev.elements[elementId];
        if (!cur) return prev;
        let updated: CanvasElement = cur;
        if (cur.type === 'section') {
          updated = { ...cur, title: value };
        } else if (cur.type === 'connector') {
          updated = { ...cur, label: value };
        } else if (cur.type === 'shape') {
          updated = { ...cur, text: value };
        } else if (cur.type === 'text' || cur.type === 'sticky') {
          const neededHeight = estimateMultilineWorldHeight(
            value,
            cur.width,
            cur.fontSize || 14,
            cur.type
          );
          updated = {
            ...cur,
            text: value,
            height: Math.max(cur.height, neededHeight),
          };
        }
        return { ...prev, elements: { ...prev.elements, [elementId]: updated } };
      },
      [elementId]
    );
  };

  const updateTextEditValue = (nextVal: string) => {
    setTextEdit((prev) => {
      if (!prev) return null;
      if (prev.elementType === 'section') {
        const nextW = Math.max(54, estimateCanvasLabelWidth(nextVal || '分区', 13) + 14) * prev.zoom;
        return { ...prev, value: nextVal, width: nextW };
      }
      if (prev.elementType === 'connector') {
        const nextW = Math.max(64, estimateCanvasLabelWidth(nextVal || '标签', 11.5) + 16) * prev.zoom;
        const centerX = prev.centerX ?? prev.x + prev.width / 2;
        return { ...prev, value: nextVal, width: nextW, x: centerX - nextW / 2 };
      }
      if (prev.elementType === 'sticky' || prev.elementType === 'text') {
        const curEl = docRef.current.elements[prev.elementId];
        if (curEl && (curEl.type === 'sticky' || curEl.type === 'text')) {
          const neededWorldH = estimateMultilineWorldHeight(
            nextVal,
            curEl.width,
            curEl.fontSize || 14,
            curEl.type
          );
          const nextH = Math.max(prev.minHeight ?? curEl.height * prev.zoom, neededWorldH * prev.zoom);
          return { ...prev, value: nextVal, height: nextH };
        }
      }
      return { ...prev, value: nextVal };
    });
  };

  const handleTextEditContextMenu = (
    e: React.MouseEvent<HTMLInputElement | HTMLTextAreaElement>
  ) => {
    e.preventDefault();
    e.stopPropagation();
    const rect = containerRef.current?.getBoundingClientRect();
    if (!rect) return;
    const inputEl = e.currentTarget;
    const hasSelection = (inputEl.selectionEnd ?? 0) > (inputEl.selectionStart ?? 0);
    setTextContextMenu({
      x: e.clientX - rect.left,
      y: e.clientY - rect.top,
      hasSelection,
    });
  };

  const handleTextEditClipboardAction = async (
    action: 'cut' | 'copy' | 'paste' | 'selectAll'
  ) => {
    const inputEl = textEditInputRef.current;
    setTextContextMenu(null);
    if (!inputEl || !textEdit) return;
    inputEl.focus();
    const start = inputEl.selectionStart ?? 0;
    const end = inputEl.selectionEnd ?? 0;

    if (action === 'selectAll') {
      inputEl.select();
      return;
    }
    if (action === 'copy' || action === 'cut') {
      if (end <= start) return;
      const selectedText = inputEl.value.slice(start, end);
      try {
        await navigator.clipboard.writeText(selectedText);
      } catch {
        // 剪贴板权限受限时静默降级
      }
      if (action === 'cut') {
        const nextVal = inputEl.value.slice(0, start) + inputEl.value.slice(end);
        updateTextEditValue(nextVal);
        requestAnimationFrame(() => {
          textEditInputRef.current?.setSelectionRange(start, start);
        });
      }
      return;
    }
    if (action === 'paste') {
      try {
        const clipText = await navigator.clipboard.readText();
        if (!clipText) return;
        const normalized = textEdit.singleLine ? clipText.replace(/[\r\n]+/g, ' ') : clipText;
        const nextVal = inputEl.value.slice(0, start) + normalized + inputEl.value.slice(end);
        const caretPos = start + normalized.length;
        updateTextEditValue(nextVal);
        requestAnimationFrame(() => {
          textEditInputRef.current?.setSelectionRange(caretPos, caretPos);
        });
      } catch {
        // 剪贴板读取受限时静默忽略
      }
    }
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

  const handleReorderZ = (direction: 'front' | 'back' | 'forward' | 'backward') => {
    if (selectedIds.length === 0 || readOnlyReason) return;
    const labelMap = {
      front: '置顶图层',
      back: '置底图层',
      forward: '上移一层',
      backward: '下移一层',
    } as const;
    commitElementsChange(labelMap[direction], (prev) => {
      const nextElements = { ...prev.elements };
      if (direction === 'front' || direction === 'back') {
        let z = direction === 'front' ? getNextZIndex(prev.elements) : getMinZIndex(prev.elements);
        for (const id of selectedIds) {
          const cur = nextElements[id];
          if (!cur || cur.locked) continue;
          nextElements[id] = { ...cur, zIndex: z };
          z += direction === 'front' ? 1 : -1;
        }
        return { ...prev, elements: nextElements };
      }

      const selectedSet = new Set(selectedIds.filter((id) => !prev.elements[id]?.locked));
      if (selectedSet.size === 0) return prev;
      const sorted = Object.values(prev.elements).sort((a, b) => a.zIndex - b.zIndex);
      if (direction === 'forward') {
        for (let i = sorted.length - 2; i >= 0; i -= 1) {
          if (selectedSet.has(sorted[i]!.id) && !selectedSet.has(sorted[i + 1]!.id)) {
            const tmp = sorted[i]!;
            sorted[i] = sorted[i + 1]!;
            sorted[i + 1] = tmp;
          }
        }
      } else {
        for (let i = 1; i < sorted.length; i += 1) {
          if (selectedSet.has(sorted[i]!.id) && !selectedSet.has(sorted[i - 1]!.id)) {
            const tmp = sorted[i]!;
            sorted[i] = sorted[i - 1]!;
            sorted[i - 1] = tmp;
          }
        }
      }
      sorted.forEach((el, idx) => {
        const targetZ = idx + 1;
        if (el.zIndex !== targetZ) {
          nextElements[el.id] = { ...el, zIndex: targetZ };
        }
      });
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

  // 拖入工作空间文档卡片或本地图片文件
  const handleDropFile = async (e: React.DragEvent<HTMLDivElement>) => {
    e.preventDefault();
    if (readOnlyReason) return;
    const rect = containerRef.current?.getBoundingClientRect();
    const dropWorld = screenToWorld({
      x: e.clientX - (rect?.left ?? 0),
      y: e.clientY - (rect?.top ?? 0),
    });

    const docPayloadRaw = e.dataTransfer.getData('application/x-sedge-doc');
    if (docPayloadRaw) {
      try {
        const parsed = JSON.parse(docPayloadRaw) as {
          relativePath?: string;
          title?: string;
          contentKind?: string;
          summary?: string;
        };
        if (parsed.relativePath && parsed.title) {
          const refEl = createDocRefElement(
            dropWorld.x - 115,
            dropWorld.y - 41,
            getNextZIndex(docRef.current.elements),
            parsed.relativePath,
            parsed.title,
            parsed.contentKind
          );
          if (parsed.summary) {
            refEl.summary = parsed.summary;
            refEl.height = 104;
          }
          commitElementsChange(
            '拖入文档引用卡',
            (prev) => ({ ...prev, elements: { ...prev.elements, [refEl.id]: refEl } }),
            [refEl.id]
          );
          setSelectedIds([refEl.id]);
          return;
        }
      } catch {
        // ignore malformed drag payload
      }
    }

    if (!onUploadAsset) return;
    const files = Array.from(e.dataTransfer.files).filter((f) => f.type.startsWith('image/'));
    if (files.length === 0) return;
    await uploadAndInsertImages(files, dropWorld);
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

  const handleFitSelection = () => {
    if (selectedIds.length === 0) return;
    let minX = Infinity;
    let minY = Infinity;
    let maxX = -Infinity;
    let maxY = -Infinity;
    for (const id of selectedIds) {
      const el = doc.elements[id];
      if (!el) continue;
      const b = getElementBounds(el, doc.elements);
      minX = Math.min(minX, b.minX);
      minY = Math.min(minY, b.minY);
      maxX = Math.max(maxX, b.maxX);
      maxY = Math.max(maxY, b.maxY);
    }
    if (!Number.isFinite(minX)) return;
    const pad = 80;
    const contentW = Math.max(120, maxX - minX + pad * 2);
    const contentH = Math.max(120, maxY - minY + pad * 2);
    const zoom = Math.min(1.5, Math.max(0.25, Math.min(stageSize.width / contentW, stageSize.height / contentH)));
    const x = (stageSize.width - (maxX - minX) * zoom) / 2 - minX * zoom;
    const y = (stageSize.height - (maxY - minY) * zoom) / 2 - minY * zoom;
    setDoc((prev) => ({ ...prev, viewport: { ...prev.viewport, x, y, zoom } }));
    setZoomMenuOpen(false);
  };

  const handleConvertSelectedToDoc = async () => {
    if (!onCreateDocument || readOnlyReason || selectedIds.length !== 1) return;
    const target = docRef.current.elements[selectedIds[0]!];
    if (!target || (target.type !== 'sticky' && target.type !== 'text')) return;
    const rawText = target.text.trim();
    const lines = rawText.split(/\r?\n/).map((l) => l.trim()).filter(Boolean);
    const title = (lines[0] || '新建笔记').slice(0, 48);
    const created = await onCreateDocument({ title, content: rawText });
    if (!created) return;
    const refEl = createDocRefElement(
      target.x,
      target.y,
      target.zIndex,
      created.relativePath,
      created.title,
      created.contentKind
    );
    const summaryText = lines.slice(1).join(' ').slice(0, 80) || rawText.slice(0, 80);
    if (summaryText) {
      refEl.summary = summaryText;
      refEl.height = 104;
    }
    commitElementsChange(
      '转为关联文档',
      (prev) => {
        const nextElements = { ...prev.elements };
        delete nextElements[target.id];
        nextElements[refEl.id] = refEl;
        return { ...prev, elements: nextElements };
      },
      [target.id, refEl.id]
    );
    setSelectedIds([refEl.id]);
  };

  const selectedElements = useMemo(
    () =>
      selectedIds
        .map((id) => doc.elements[id])
        .filter((el): el is CanvasElement => Boolean(el)),
    [doc.elements, selectedIds]
  );

  const selectedHasImage = useMemo(
    () => selectedElements.some((el) => el.type === 'image'),
    [selectedElements]
  );

  const allSelectedLocked =
    selectedElements.length > 0 && selectedElements.every((el) => Boolean(el.locked));

  const hasSelectedGroup = selectedElements.some((el) => Boolean(el.groupId));

  const handleUpdateSelectedElements = (patch: Partial<CanvasElement>) => {
    if (selectedIds.length === 0 || readOnlyReason) return;
    commitElementsChange(
      '更新元素属性',
      (prev) => {
        const nextElements = { ...prev.elements };
        let changed = false;
        for (const id of selectedIds) {
          const cur = nextElements[id];
          if (!cur || cur.locked) continue;
          nextElements[id] = { ...cur, ...patch } as CanvasElement;
          changed = true;
        }
        return changed ? { ...prev, elements: nextElements } : prev;
      },
      selectedIds
    );
  };

  const handleToggleLock = () => {
    if (selectedIds.length === 0 || readOnlyReason) return;
    const nextLocked = !allSelectedLocked;
    commitElementsChange(
      nextLocked ? '锁定元素' : '解锁元素',
      (prev) => {
        const nextElements = { ...prev.elements };
        for (const id of selectedIds) {
          const cur = nextElements[id];
          if (!cur) continue;
          nextElements[id] = { ...cur, locked: nextLocked };
        }
        return { ...prev, elements: nextElements };
      },
      selectedIds
    );
  };

  const handleAlignSelected = (direction: AlignDirection) => {
    if (selectedIds.length < 2 || readOnlyReason) return;
    commitElementsChange(
      '对齐元素',
      (prev) => ({
        ...prev,
        elements: alignCanvasElements(prev.elements, selectedIds, direction),
      }),
      selectedIds
    );
  };

  const handleDistributeSelected = (axis: DistributeAxis) => {
    if (selectedIds.length < 3 || readOnlyReason) return;
    commitElementsChange(
      '等距分布',
      (prev) => ({
        ...prev,
        elements: distributeCanvasElements(prev.elements, selectedIds, axis),
      }),
      selectedIds
    );
  };

  const handleCopySelected = () => {
    if (selectedIds.length === 0) return;
    clipboardRef.current = collectClipboardPayload(selectedIds, docRef.current.elements);
  };

  const handlePasteClipboard = () => {
    if (
      clipboardRef.current.nodes.length > 0 ||
      clipboardRef.current.connectors.length > 0
    ) {
      pasteClipboardPayload(clipboardRef.current);
    }
  };

  const handleDuplicateSelected = () => {
    if (selectedIds.length > 0) {
      const payload = collectClipboardPayload(selectedIds, docRef.current.elements);
      pasteClipboardPayload(payload);
    }
  };

  const handleSelectAll = () => {
    const allIds = Object.values(docRef.current.elements)
      .filter((el) => !el.locked)
      .map((el) => el.id);
    setSelectedIds(allIds);
  };

  const handleCycleGrid = () => {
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
  };

  // 渲染单个图元
  const openElementContextMenu = (el: CanvasElement, e: Konva.KonvaEventObject<PointerEvent>) => {
    e.evt.preventDefault();
    e.cancelBubble = true;
    if (readOnlyReason) return;
    if (!selectedIds.includes(el.id)) {
      handleSelectElement(el, false);
    }
    const rect = containerRef.current?.getBoundingClientRect();
    if (!rect) return;
    setContextMenu({
      x: e.evt.clientX - rect.left,
      y: e.evt.clientY - rect.top,
      hasSelection: true,
    });
  };

  const renderElementNode = (el: CanvasElement) => {
    const isSelected = selectedIds.includes(el.id);

    if (el.type === 'connector') {
      let effectiveConnector = el;
      if (rebindConnector && rebindConnector.connectorId === el.id) {
        effectiveConnector =
          rebindConnector.end === 'start'
            ? {
                ...el,
                startPoint: rebindConnector.currentPoint,
                startBinding: rebindConnector.hoverTargetId
                  ? {
                      elementId: rebindConnector.hoverTargetId,
                      anchor: rebindConnector.hoverTargetAnchor ?? 'auto',
                    }
                  : undefined,
              }
            : {
                ...el,
                endPoint: rebindConnector.currentPoint,
                endBinding: rebindConnector.hoverTargetId
                  ? {
                      elementId: rebindConnector.hoverTargetId,
                      anchor: rebindConnector.hoverTargetAnchor ?? 'auto',
                    }
                  : undefined,
              };
      }
      const geom = resolveConnectorGeometry(effectiveConnector, doc.elements);
      const strokeColor = isSelected ? selectionColor : el.stroke;
      const isEditingConnector = textEdit?.elementId === el.id;
      const activeConnectorLabel = isEditingConnector ? textEdit.value : (el.label ?? '');
      const labelW =
        isEditingConnector || el.label
          ? Math.max(
              isEditingConnector ? 64 : 0,
              estimateCanvasLabelWidth(activeConnectorLabel || '标签', 11.5) +
                (isEditingConnector ? 16 : 0)
            )
          : 0;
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
          onContextMenu={(e) => openElementContextMenu(el, e)}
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
          {(el.label || isEditingConnector) && (
            <Group x={geom.labelPosition.x - labelW / 2} y={geom.labelPosition.y - 12}>
              <Rect
                width={labelW}
                height={24}
                fill={isDark ? '#0F172A' : '#FFFFFF'}
                stroke={isSelected || isEditingConnector ? selectionColor : isDark ? '#334155' : '#E2E8F0'}
                strokeWidth={isEditingConnector ? 1.5 : 1}
                cornerRadius={6}
              />
              {!isEditingConnector && el.label && (
                <KonvaText
                  text={el.label}
                  width={labelW}
                  height={24}
                  align="center"
                  verticalAlign="middle"
                  fontSize={11.5}
                  fill={isDark ? '#E2E8F0' : '#334155'}
                />
              )}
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
      onMouseEnter: (e: Konva.KonvaEventObject<MouseEvent>) => {
        if (!readOnlyReason && !el.locked && tool === 'select' && !spacePressed) {
          if (el.type !== 'section' && el.type !== 'path') {
            setHoveredElementId(el.id);
          }
          const container = e.target.getStage()?.container();
          if (container && draggingIds.size === 0) {
            container.style.cursor = 'move';
          }
        }
      },
      onMouseLeave: (e: Konva.KonvaEventObject<MouseEvent>) => {
        setHoveredElementId((prev) => (prev === el.id ? null : prev));
        const container = e.target.getStage()?.container();
        if (container && draggingIds.size === 0) {
          container.style.cursor = '';
        }
      },
      onClick: (e: Konva.KonvaEventObject<MouseEvent>) => {
        e.cancelBubble = true;
        handleSelectElement(el, e.evt.shiftKey);
      },
      onDblClick: (e: Konva.KonvaEventObject<MouseEvent>) => {
        e.cancelBubble = true;
        openTextEditor(el);
      },
      onContextMenu: (e: Konva.KonvaEventObject<PointerEvent>) => openElementContextMenu(el, e),
      onDragStart: () => handleElementDragStart(el),
      onDragMove: (e: Konva.KonvaEventObject<DragEvent>) => handleElementDragMove(el, e),
      onDragEnd: handleElementDragEnd,
      onTransformEnd: (e: Konva.KonvaEventObject<Event>) => handleTransformEnd(el, e),
    };

    if (el.type === 'section') {
      const isEditingTitle = textEdit?.elementId === el.id;
      const labelText = isEditingTitle ? textEdit.value : (el.title || '分区');
      const labelW = Math.max(54, estimateCanvasLabelWidth(labelText || '分区', 13) + 14);
      return (
        <React.Fragment key={el.id}>
          {/* 分区主体容器：Transformer 紧贴此主体框，不包含上方外部标题胶囊 */}
          <Group {...commonGroupProps}>
            <Rect
              width={el.width}
              height={el.height}
              fill={isDark ? 'rgba(30, 41, 59, 0.42)' : el.fill}
              stroke={isSelected ? selectionColor : isDark ? '#475569' : el.stroke}
              strokeWidth={isSelected ? 2 : 1.25}
              cornerRadius={10}
            />
          </Group>
          {/* 分区上方外部独立标题胶囊（编辑时保留原位胶囊，仅隐藏文字由透明输入层无缝接管） */}
          <Group
            x={el.x}
            y={el.y - 36}
            rotation={el.rotation ?? 0}
            onMouseEnter={(e) => {
              if (!readOnlyReason && !el.locked && tool === 'select' && !spacePressed) {
                const container = e.target.getStage()?.container();
                if (container && draggingIds.size === 0) {
                  container.style.cursor = 'pointer';
                }
              }
            }}
            onMouseLeave={(e) => {
              const container = e.target.getStage()?.container();
              if (container && draggingIds.size === 0) {
                container.style.cursor = '';
              }
            }}
            onClick={(e) => {
              e.cancelBubble = true;
              handleSelectElement(el, e.evt.shiftKey);
            }}
            onDblClick={(e) => {
              e.cancelBubble = true;
              openTextEditor(el);
            }}
            onContextMenu={(e) => openElementContextMenu(el, e)}
          >
            <Rect
              width={labelW}
              height={28}
              fill={isDark ? '#1E293B' : '#F3F4F6'}
              stroke={isSelected || isEditingTitle ? selectionColor : isDark ? '#475569' : '#CBD5E1'}
              strokeWidth={isSelected || isEditingTitle ? 1.5 : 1}
              cornerRadius={6}
            />
            {!isEditingTitle && (
              <KonvaText
                x={10}
                y={0}
                width={labelW - 20}
                height={28}
                text={labelText}
                fontSize={13}
                fontStyle="500"
                fill={isDark ? '#E2E8F0' : '#475569'}
                verticalAlign="middle"
              />
            )}
          </Group>
        </React.Fragment>
      );
    }

    if (el.type === 'sticky') {
      const isEditingSticky = textEdit?.elementId === el.id;
      const displayHeight = isEditingSticky
        ? Math.max(el.height, textEdit.height / textEdit.zoom)
        : el.height;
      return (
        <Group key={el.id} {...commonGroupProps}>
          <Rect
            width={el.width}
            height={displayHeight}
            fill={el.fill}
            cornerRadius={10}
            shadowColor="rgba(15, 23, 42, 0.14)"
            shadowBlur={14}
            shadowOffsetY={4}
            stroke={isSelected || isEditingSticky ? selectionColor : 'rgba(0,0,0,0.06)'}
            strokeWidth={isSelected || isEditingSticky ? 2 : 1}
          />
          {!isEditingSticky && (
            <KonvaText
              x={14}
              y={14}
              width={el.width - 28}
              height={displayHeight - 28}
              text={el.text}
              fontSize={el.fontSize}
              lineHeight={1.45}
              fill={el.color}
            />
          )}
        </Group>
      );
    }

    if (el.type === 'text') {
      const isEditingText = textEdit?.elementId === el.id;
      const displayHeight = isEditingText
        ? Math.max(el.height, textEdit.height / textEdit.zoom)
        : el.height;
      return (
        <Group key={el.id} {...commonGroupProps}>
          <Rect
            width={el.width}
            height={displayHeight}
            fill="transparent"
            stroke={isSelected || isEditingText ? selectionColor : 'transparent'}
            strokeWidth={1}
            dash={[4, 4]}
            cornerRadius={4}
          />
          {!isEditingText && (
            <KonvaText
              x={4}
              y={4}
              width={el.width - 8}
              height={displayHeight - 8}
              text={el.text}
              fontSize={el.fontSize}
              fontStyle={el.fontWeight === 'bold' ? 'bold' : 'normal'}
              fill={isDark && el.color === '#1E293B' ? '#F1F5F9' : el.color}
              align={el.align}
              lineHeight={1.45}
            />
          )}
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
              stroke={selectionColor}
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
            stroke={isSelected ? selectionColor : isDark ? '#334155' : '#E2E8F0'}
            strokeWidth={isSelected ? 2 : 1.25}
            cornerRadius={10}
            shadowColor="rgba(15, 23, 42, 0.08)"
            shadowBlur={10}
            shadowOffsetY={2}
          />
          <Rect x={12} y={12} width={28} height={28} fill="#DBEAFE" cornerRadius={6} />
          <KonvaText x={19} y={18} text="↗" fontSize={14} fill={selectionColor} fontStyle="bold" />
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
          {el.summary && (
            <KonvaText
              x={14}
              y={52}
              width={el.width - 28}
              height={Math.max(16, el.height - 76)}
              text={el.summary}
              fontSize={11}
              lineHeight={1.35}
              fill={isDark ? '#CBD5E1' : '#475569'}
              ellipsis
            />
          )}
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

    if (el.type === 'path') {
      return (
        <Group key={el.id} {...commonGroupProps}>
          <Line
            points={el.points}
            stroke={el.stroke}
            strokeWidth={el.strokeWidth}
            opacity={el.opacity}
            tension={0.4}
            lineCap="round"
            lineJoin="round"
            hitStrokeWidth={Math.max(14, el.strokeWidth + 10)}
          />
          {isSelected && (
            <Rect
              width={el.width}
              height={el.height}
              fill="rgba(0, 0, 0, 0)"
              stroke={selectionColor}
              strokeWidth={1 / doc.viewport.zoom}
              dash={[4 / doc.viewport.zoom, 3 / doc.viewport.zoom]}
            />
          )}
        </Group>
      );
    }

    // shape
    const isEditingShape = textEdit?.elementId === el.id;
    const shapeStroke = isSelected || isEditingShape ? selectionColor : el.stroke;
    const shapeStrokeWidth = isSelected || isEditingShape ? 2.2 : el.strokeWidth;
    return (
      <Group key={el.id} {...commonGroupProps}>
        {renderShapeGeometry({
          shape: el.shape,
          width: el.width,
          height: el.height,
          fill: el.fill,
          stroke: shapeStroke,
          strokeWidth: shapeStrokeWidth,
          dash: el.dash,
        })}
        {!isEditingShape && (
          <KonvaText
            x={12}
            y={el.shape === 'cylinder' ? Math.min(24, el.height * 0.24) : el.shape === 'triangle' ? el.height * 0.3 : 8}
            width={el.width - 24}
            height={
              el.shape === 'cylinder'
                ? Math.max(20, el.height - Math.min(32, el.height * 0.34))
                : el.shape === 'triangle'
                  ? Math.max(20, el.height * 0.62)
                  : el.height - 16
            }
            text={el.text}
            fontSize={el.fontSize}
            fill={el.color}
            align="center"
            verticalAlign="middle"
            lineHeight={1.35}
          />
        )}
      </Group>
    );
  };

  // 共享图形几何渲染：正式图元与拉框实时预览完全复用，保证所见即所得
  function renderShapeGeometry(params: {
    shape: CanvasShapeVariant;
    width: number;
    height: number;
    fill: string;
    stroke: string;
    strokeWidth: number;
    dash?: number[];
  }) {
    const { shape, width, height, fill, stroke, strokeWidth, dash } = params;
    if (shape === 'ellipse') {
      return (
        <Ellipse
          x={width / 2}
          y={height / 2}
          radiusX={Math.max(1, width / 2)}
          radiusY={Math.max(1, height / 2)}
          fill={fill}
          stroke={stroke}
          strokeWidth={strokeWidth}
          dash={dash}
        />
      );
    }
    if (shape === 'diamond') {
      return (
        <Line
          closed
          points={[width / 2, 0, width, height / 2, width / 2, height, 0, height / 2]}
          fill={fill}
          stroke={stroke}
          strokeWidth={strokeWidth}
          dash={dash}
        />
      );
    }
    if (shape === 'parallelogram') {
      const skew = Math.min(20, width * 0.25);
      return (
        <Line
          closed
          points={[skew, 0, width, 0, width - skew, height, 0, height]}
          fill={fill}
          stroke={stroke}
          strokeWidth={strokeWidth}
          dash={dash}
        />
      );
    }
    if (shape === 'triangle') {
      return (
        <Line
          closed
          points={[width / 2, 0, width, height, 0, height]}
          fill={fill}
          stroke={stroke}
          strokeWidth={strokeWidth}
          dash={dash}
        />
      );
    }
    if (shape === 'cylinder') {
      return (
        <KonvaShape
          width={width}
          height={height}
          fill={fill}
          stroke={stroke}
          strokeWidth={strokeWidth}
          dash={dash}
          sceneFunc={(ctx, konvaShape) => {
            const w = Math.max(4, width);
            const h = Math.max(8, height);
            const ry = Math.max(2, Math.min(14, h * 0.16));
            ctx.beginPath();
            ctx.ellipse(w / 2, ry, w / 2, ry, 0, Math.PI, 0, false);
            ctx.lineTo(w, h - ry);
            ctx.ellipse(w / 2, h - ry, w / 2, ry, 0, 0, Math.PI, false);
            ctx.closePath();
            ctx.fillStrokeShape(konvaShape);
            ctx.beginPath();
            ctx.ellipse(w / 2, ry, w / 2, ry, 0, 0, Math.PI * 2);
            ctx.strokeShape(konvaShape);
          }}
        />
      );
    }
    return (
      <Rect
        width={width}
        height={height}
        fill={fill}
        stroke={stroke}
        strokeWidth={strokeWidth}
        dash={dash}
        cornerRadius={
          shape === 'pill' ? Math.min(width, height) / 2 : shape === 'rounded-rect' ? 10 : 2
        }
        shadowColor="rgba(15, 23, 42, 0.06)"
        shadowBlur={8}
        shadowOffsetY={2}
      />
    );
  }

  // 使用 historyTick 触发按钮禁用态同步
  void historyTick;

  return (
    <div
      ref={containerRef}
      data-sedge-canvas-dropzone="true"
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

      {/* 顶部选中对象上下文属性浮条（单选属性 + 多选对齐/分布） */}
      {!readOnlyReason && selectedElements.length > 0 && (
        <CanvasSelectionBar
          selectedElements={selectedElements}
          onUpdateElements={handleUpdateSelectedElements}
          onAlign={handleAlignSelected}
          onDistribute={handleDistributeSelected}
          onReorderZ={handleReorderZ}
          onToggleLock={handleToggleLock}
          onDuplicate={handleDuplicateSelected}
          onGroup={handleGroupSelected}
          onUngroup={handleUngroupSelected}
          onDelete={handleDeleteSelected}
          onConvertToDoc={onCreateDocument ? () => void handleConvertSelectedToDoc() : undefined}
        />
      )}

      {/* 右上角撤销/重做与导出菜单 */}
      <div className="absolute top-3 right-3 z-20 flex items-center gap-0.5 rounded-xl border border-[var(--border-default)] bg-[var(--bg-elevated)] p-1 font-[family-name:var(--font-ui)] shadow-[var(--shadow-lg)]">
        <button
          type="button"
          disabled={!historyRef.current.canUndo}
          onClick={handleUndo}
          title="撤销 (Ctrl+Z)"
          aria-label="撤销"
          className="flex h-7 w-7 items-center justify-center rounded-lg text-[var(--fg-secondary)] transition-colors hover:bg-[var(--bg-hover)] hover:text-[var(--fg-primary)] disabled:opacity-35 cursor-pointer"
        >
          <Undo2 className="h-4 w-4" />
        </button>
        <button
          type="button"
          disabled={!historyRef.current.canRedo}
          onClick={handleRedo}
          title="重做 (Ctrl+Y)"
          aria-label="重做"
          className="flex h-7 w-7 items-center justify-center rounded-lg text-[var(--fg-secondary)] transition-colors hover:bg-[var(--bg-hover)] hover:text-[var(--fg-primary)] disabled:opacity-35 cursor-pointer"
        >
          <Redo2 className="h-4 w-4" />
        </button>
        <div className="mx-0.5 h-4 w-px bg-[var(--border-subtle)]" />
        <div className="relative">
          <button
            type="button"
            onClick={() => setExportMenuOpen((v) => !v)}
            title="导出画板 (PNG / SVG)"
            aria-label="导出画板"
            className={`flex h-7 w-7 items-center justify-center rounded-lg transition-colors cursor-pointer ${
              exportMenuOpen
                ? 'bg-[var(--accent-soft)] text-[var(--accent)]'
                : 'text-[var(--fg-secondary)] hover:bg-[var(--bg-hover)] hover:text-[var(--fg-primary)]'
            }`}
          >
            <Download className="h-4 w-4" />
          </button>
          {exportMenuOpen && (
            <div
              onMouseDown={(e) => e.stopPropagation()}
              className="absolute top-9 right-0 z-30 w-48 rounded-xl border border-[var(--border-default)] bg-[var(--bg-elevated)] p-1.5 font-[family-name:var(--font-ui)] text-[length:var(--text-sm)] text-[var(--fg-primary)] shadow-[var(--shadow-lg)]"
            >
              <button
                type="button"
                onClick={handleExportPng}
                className="flex w-full items-center rounded-md px-2.5 py-1.5 text-left text-[var(--fg-primary)] transition-colors hover:bg-[var(--bg-hover)] cursor-pointer"
              >
                导出当前视图 (PNG)
              </button>
              <button
                type="button"
                disabled={selectedIds.length === 0}
                onClick={handleExportSelectionPng}
                className="flex w-full items-center rounded-md px-2.5 py-1.5 text-left text-[var(--fg-primary)] transition-colors hover:bg-[var(--bg-hover)] disabled:opacity-40 cursor-pointer"
              >
                导出选中区域 (PNG)
              </button>
              <button
                type="button"
                onClick={handleExportSvg}
                className="flex w-full items-center rounded-md px-2.5 py-1.5 text-left text-[var(--fg-primary)] transition-colors hover:bg-[var(--bg-hover)] cursor-pointer"
              >
                导出矢量图 (SVG)
              </button>
            </div>
          )}
        </div>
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
        onContextMenu={(e) => {
          e.evt.preventDefault();
          if (readOnlyReason) return;
          const rect = containerRef.current?.getBoundingClientRect();
          if (!rect) return;
          if (e.target === stageRef.current) {
            setSelectedIds([]);
            setContextMenu({
              x: e.evt.clientX - rect.left,
              y: e.evt.clientY - rect.top,
              hasSelection: false,
            });
          }
        }}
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

        {/* Layer 2: SceneLayer — 统一承载视口裁剪后的全部图元，保证拖拽与选中过程中 Konva 节点稳定不卸载 */}
        <Layer
          x={doc.viewport.x}
          y={doc.viewport.y}
          scaleX={doc.viewport.zoom}
          scaleY={doc.viewport.zoom}
        >
          {visibleElements.map((el) => renderElementNode(el))}
        </Layer>

        {/* Layer 3: InteractionLayer — 锚点手柄、实时绘制预览、智能对齐线、框选与 Transformer */}
        <Layer
          x={doc.viewport.x}
          y={doc.viewport.y}
          scaleX={doc.viewport.zoom}
          scaleY={doc.viewport.zoom}
        >

          {/* 节点悬停/单选 4 向锚点直拖连线手柄 */}
          {!readOnlyReason &&
            tool === 'select' &&
            draggingIds.size === 0 &&
            !marquee &&
            !draftConnector &&
            !rebindConnector &&
            !draftCreate &&
            (() => {
              const candidateId =
                hoveredElementId ??
                (selectedElements.length === 1 ? selectedElements[0]!.id : null);
              if (!candidateId) return null;
              const host = doc.elements[candidateId];
              if (
                !host ||
                host.locked ||
                host.type === 'connector' ||
                host.type === 'section' ||
                host.type === 'path'
              ) {
                return null;
              }
              const offset = 14 / doc.viewport.zoom;
              const r = 5.5 / doc.viewport.zoom;
              const sides: ReadonlyArray<{ side: Exclude<AnchorSide, 'auto'>; x: number; y: number }> = [
                { side: 'top', x: host.width / 2, y: -offset },
                { side: 'right', x: host.width + offset, y: host.height / 2 },
                { side: 'bottom', x: host.width / 2, y: host.height + offset },
                { side: 'left', x: -offset, y: host.height / 2 },
              ];
              return (
                <Group x={host.x} y={host.y} rotation={host.rotation ?? 0}>
                  {sides.map((s) => (
                    <Circle
                      key={s.side}
                      x={s.x}
                      y={s.y}
                      radius={r}
                      fill="#FFFFFF"
                      stroke={selectionColor}
                      strokeWidth={1.75 / doc.viewport.zoom}
                      hitStrokeWidth={12 / doc.viewport.zoom}
                      onMouseEnter={(e) => {
                        setHoveredElementId(host.id);
                        const container = e.target.getStage()?.container();
                        if (container) container.style.cursor = 'crosshair';
                      }}
                      onMouseLeave={(e) => {
                        const container = e.target.getStage()?.container();
                        if (container) container.style.cursor = '';
                      }}
                      onMouseDown={(e) => {
                        e.cancelBubble = true;
                        const startPt = getElementAnchorPoint(host, s.side);
                        setDraftConnector({
                          startBinding: { elementId: host.id, anchor: s.side },
                          startPoint: startPt,
                          currentPoint: startPt,
                          fromNodeAnchor: true,
                        });
                      }}
                    />
                  ))}
                </Group>
              );
            })()}

          {/* 单选连线的起止端点重绑手柄 */}
          {!readOnlyReason &&
            tool === 'select' &&
            selectedElements.length === 1 &&
            selectedElements[0]?.type === 'connector' &&
            !selectedElements[0].locked &&
            (() => {
              const conn = selectedElements[0] as CanvasConnectorElement;
              const effectiveConn: CanvasConnectorElement =
                rebindConnector && rebindConnector.connectorId === conn.id
                  ? rebindConnector.end === 'start'
                    ? {
                        ...conn,
                        startPoint: rebindConnector.currentPoint,
                        startBinding: rebindConnector.hoverTargetId
                          ? {
                              elementId: rebindConnector.hoverTargetId,
                              anchor: rebindConnector.hoverTargetAnchor ?? 'auto',
                            }
                          : undefined,
                      }
                    : {
                        ...conn,
                        endPoint: rebindConnector.currentPoint,
                        endBinding: rebindConnector.hoverTargetId
                          ? {
                              elementId: rebindConnector.hoverTargetId,
                              anchor: rebindConnector.hoverTargetAnchor ?? 'auto',
                            }
                          : undefined,
                      }
                  : conn;
              const geom = resolveConnectorGeometry(effectiveConn, doc.elements);
              const handleR = 6 / doc.viewport.zoom;
              return (
                <>
                  {(['start', 'end'] as const).map((end) => {
                    const pt = end === 'start' ? geom.start : geom.end;
                    return (
                      <Circle
                        key={end}
                        x={pt.x}
                        y={pt.y}
                        radius={handleR}
                        fill="#FFFFFF"
                        stroke={selectionColor}
                        strokeWidth={2 / doc.viewport.zoom}
                        hitStrokeWidth={12 / doc.viewport.zoom}
                        onMouseEnter={(e) => {
                          const container = e.target.getStage()?.container();
                          if (container) container.style.cursor = 'grab';
                        }}
                        onMouseLeave={(e) => {
                          const container = e.target.getStage()?.container();
                          if (container) container.style.cursor = '';
                        }}
                        onMouseDown={(e) => {
                          e.cancelBubble = true;
                          setRebindConnector({
                            connectorId: conn.id,
                            end,
                            currentPoint: pt,
                          });
                        }}
                      />
                    );
                  })}
                </>
              );
            })()}

          {/* 连线绘制或端点重绑时的目标元素高亮与 4 向吸附锚点 */}
          {(draftConnector || rebindConnector) && (() => {
            const targetId = draftConnector?.hoverTargetId ?? rebindConnector?.hoverTargetId;
            const activeAnchor =
              draftConnector?.hoverTargetAnchor ?? rebindConnector?.hoverTargetAnchor;
            const targetEl = targetId ? doc.elements[targetId] : undefined;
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
                      stroke={selectionColor}
                      strokeWidth={2 / doc.viewport.zoom}
                      dash={[4 / doc.viewport.zoom, 3 / doc.viewport.zoom]}
                      cornerRadius={6}
                    />
                    {([
                      { side: 'top', x: targetEl.width / 2, y: 0 },
                      { side: 'right', x: targetEl.width, y: targetEl.height / 2 },
                      { side: 'bottom', x: targetEl.width / 2, y: targetEl.height },
                      { side: 'left', x: 0, y: targetEl.height / 2 },
                    ] as const).map((pt) => (
                      <Circle
                        key={pt.side}
                        x={pt.x}
                        y={pt.y}
                        radius={activeAnchor === pt.side ? anchorR * 1.35 : anchorR}
                        fill={activeAnchor === pt.side ? selectionColor : '#FFFFFF'}
                        stroke={selectionColor}
                        strokeWidth={2 / doc.viewport.zoom}
                      />
                    ))}
                  </Group>
                )}
                {draftConnector && (
                  <Arrow
                    points={[
                      draftConnector.startPoint.x,
                      draftConnector.startPoint.y,
                      draftConnector.currentPoint.x,
                      draftConnector.currentPoint.y,
                    ]}
                    stroke={selectionColor}
                    fill={selectionColor}
                    strokeWidth={2}
                    dash={[6, 4]}
                    pointerLength={8}
                    pointerWidth={8}
                    listening={false}
                  />
                )}
              </>
            );
          })()}

          {/* 拖拽拉框创建：WYSIWYG 实时实体预览 + 实时尺寸角标 */}
          {draftCreate && (() => {
            const w = Math.abs(draftCreate.currentX - draftCreate.startX);
            const h = Math.abs(draftCreate.currentY - draftCreate.startY);
            if (w < 6 && h < 6) return null;
            const x = Math.min(draftCreate.startX, draftCreate.currentX);
            const y = Math.min(draftCreate.startY, draftCreate.currentY);
            const pw = Math.max(4, w);
            const ph = Math.max(4, h);
            const zoom = Math.max(0.2, doc.viewport.zoom);
            const invZoom = 1 / zoom;
            const sizeText = `${Math.round(w)} × ${Math.round(h)}`;
            const badgeW = Math.max(66, sizeText.length * 7 + 14);
            const stickyPreset =
              STICKY_PRESETS[Object.keys(doc.elements).length % STICKY_PRESETS.length]!;
            const shapePreset = SHAPE_PRESETS[0]!;
            const sectionPreset = SECTION_PRESETS[0]!;
            const previewVariant: CanvasShapeVariant =
              draftCreate.tool === 'shape-ellipse'
                ? 'ellipse'
                : draftCreate.tool === 'shape-diamond'
                  ? 'diamond'
                  : activeShapeVariant;

            return (
              <Group x={x} y={y} listening={false}>
                <Group opacity={0.9}>
                  {draftCreate.tool === 'sticky' ? (
                    <Rect
                      width={pw}
                      height={ph}
                      fill={stickyPreset.fill}
                      cornerRadius={10}
                      shadowColor="rgba(15, 23, 42, 0.14)"
                      shadowBlur={14}
                      shadowOffsetY={4}
                      stroke={selectionColor}
                      strokeWidth={1.5 * invZoom}
                    />
                  ) : draftCreate.tool === 'section' ? (
                    <>
                      <Group x={0} y={-36}>
                        <Rect
                          width={64}
                          height={28}
                          fill={isDark ? '#1E293B' : '#F3F4F6'}
                          stroke={selectionColor}
                          strokeWidth={1.25 * invZoom}
                          cornerRadius={6}
                        />
                        <KonvaText
                          x={10}
                          y={0}
                          width={44}
                          height={28}
                          text="新分区"
                          fontSize={13}
                          fontStyle="500"
                          fill={isDark ? '#E2E8F0' : '#475569'}
                          verticalAlign="middle"
                        />
                      </Group>
                      <Rect
                        width={pw}
                        height={ph}
                        fill={isDark ? 'rgba(30, 41, 59, 0.42)' : sectionPreset.fill}
                        stroke={selectionColor}
                        strokeWidth={1.5 * invZoom}
                        cornerRadius={10}
                      />
                    </>
                  ) : draftCreate.tool === 'text' ? (
                    <>
                      <Rect
                        width={pw}
                        height={ph}
                        fill={isDark ? 'rgba(15, 23, 42, 0.28)' : 'rgba(255, 255, 255, 0.55)'}
                        stroke={selectionColor}
                        strokeWidth={1.25 * invZoom}
                        dash={[4 * invZoom, 3 * invZoom]}
                        cornerRadius={4}
                      />
                      {pw >= 44 && ph >= 22 && (
                        <KonvaText
                          x={6}
                          y={6}
                          width={Math.max(10, pw - 12)}
                          height={Math.max(12, ph - 12)}
                          text="输入文本…"
                          fontSize={15}
                          fill={isDark ? 'rgba(241, 245, 249, 0.45)' : 'rgba(30, 41, 59, 0.4)'}
                          lineHeight={1.45}
                        />
                      )}
                    </>
                  ) : (
                    renderShapeGeometry({
                      shape: previewVariant,
                      width: pw,
                      height: ph,
                      fill: shapePreset.fill,
                      stroke: selectionColor,
                      strokeWidth: 1.8,
                    })
                  )}
                </Group>
                {/* 右下角实时宽高尺寸角标 */}
                <Group x={pw + 6 * invZoom} y={ph + 6 * invZoom} scaleX={invZoom} scaleY={invZoom}>
                  <Rect
                    width={badgeW}
                    height={20}
                    fill={isDark ? 'rgba(15, 23, 42, 0.92)' : 'rgba(15, 23, 42, 0.85)'}
                    cornerRadius={5}
                  />
                  <KonvaText
                    width={badgeW}
                    height={20}
                    text={sizeText}
                    fontSize={11}
                    fontFamily="ui-monospace, SFMono-Regular, Menlo, monospace"
                    fill="#F8FAFC"
                    align="center"
                    verticalAlign="middle"
                  />
                </Group>
              </Group>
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
              fill="rgba(37, 99, 235, 0.08)"
              stroke={selectionColor}
              strokeWidth={1 / doc.viewport.zoom}
              listening={false}
            />
          )}

          {/* 自由画笔 / 荧光笔实时绘制预览 */}
          {draftStroke && draftStroke.points.length >= 2 && (
            <Line
              points={draftStroke.points.flatMap((p) => [p.x, p.y])}
              stroke={draftStroke.stroke}
              strokeWidth={draftStroke.strokeWidth}
              opacity={draftStroke.opacity}
              tension={0.4}
              lineCap="round"
              lineJoin="round"
              listening={false}
            />
          )}

          {/* 局部橡皮擦圆环指示器 */}
          {tool === 'eraser' && eraserCursor && (
            <Circle
              x={eraserCursor.x}
              y={eraserCursor.y}
              radius={14 / Math.max(0.4, doc.viewport.zoom)}
              stroke={selectionColor}
              strokeWidth={1.5 / doc.viewport.zoom}
              fill="rgba(239, 68, 68, 0.1)"
              listening={false}
            />
          )}

          <Transformer
            ref={transformerRef}
            rotateEnabled
            keepRatio={selectedHasImage || shiftPressed}
            borderStroke={selectionColor}
            anchorStroke={selectionColor}
            anchorFill="#FFFFFF"
            anchorSize={7}
            anchorCornerRadius={2}
          />
        </Layer>
      </Stage>

      {/* 飞书同款无缝就地文本编辑层：完全透明、无边框阴影，直接贴合底层元素与胶囊原位编辑 */}
      {textEdit && (textEdit.singleLine ? (
        <input
          ref={(node) => {
            textEditInputRef.current = node;
          }}
          type="text"
          autoFocus
          value={textEdit.value}
          onMouseDown={() => setTextContextMenu(null)}
          onContextMenu={handleTextEditContextMenu}
          onFocus={(e) => {
            if (textEdit.selectAllOnFocus) {
              e.currentTarget.select();
            } else {
              const len = e.currentTarget.value.length;
              e.currentTarget.setSelectionRange(len, len);
            }
          }}
          onChange={(e) => updateTextEditValue(e.target.value)}
          onBlur={commitTextEdit}
          onKeyDown={(e) => {
            setTextContextMenu(null);
            if (e.key === 'Escape' && !e.nativeEvent.isComposing) {
              setTextEdit(null);
              setTextContextMenu(null);
            }
            if (e.key === 'Enter' && !e.nativeEvent.isComposing) {
              e.preventDefault();
              commitTextEdit();
            }
          }}
          style={{
            position: 'absolute',
            left: `${textEdit.x}px`,
            top: `${textEdit.y}px`,
            width: `${textEdit.width}px`,
            height: `${textEdit.height}px`,
            padding: `${textEdit.paddingTop}px ${textEdit.paddingRight}px ${textEdit.paddingBottom}px ${textEdit.paddingLeft}px`,
            fontSize: `${textEdit.fontSize}px`,
            lineHeight: `${textEdit.height}px`,
            fontWeight: textEdit.fontWeight ?? 500,
            fontFamily: 'var(--font-ui)',
            color: textEdit.color,
            textAlign: textEdit.align,
            backgroundColor: 'transparent',
            transform: textEdit.rotation ? `rotate(${textEdit.rotation}deg)` : undefined,
            transformOrigin: '0 0',
          }}
          className="selectable-text z-30 border-0 outline-none shadow-none"
        />
      ) : textEdit.verticalCenter ? (
        <div
          onMouseDown={(e) => {
            setTextContextMenu(null);
            if (e.target === e.currentTarget) {
              e.preventDefault();
              textEditInputRef.current?.focus();
            }
          }}
          style={{
            position: 'absolute',
            left: `${textEdit.x}px`,
            top: `${textEdit.y}px`,
            width: `${textEdit.width}px`,
            height: `${textEdit.height}px`,
            padding: `${textEdit.paddingTop}px ${textEdit.paddingRight}px ${textEdit.paddingBottom}px ${textEdit.paddingLeft}px`,
            transform: textEdit.rotation ? `rotate(${textEdit.rotation}deg)` : undefined,
            transformOrigin: '0 0',
          }}
          className="z-30 flex items-center justify-center overflow-hidden"
        >
          <textarea
            ref={(node) => {
              textEditInputRef.current = node;
              if (node) {
                node.style.height = 'auto';
                node.style.height = `${node.scrollHeight}px`;
              }
            }}
            autoFocus
            rows={1}
            value={textEdit.value}
            onMouseDown={() => setTextContextMenu(null)}
            onContextMenu={handleTextEditContextMenu}
            onFocus={(e) => {
              if (textEdit.selectAllOnFocus) {
                e.currentTarget.select();
              } else {
                const len = e.currentTarget.value.length;
                e.currentTarget.setSelectionRange(len, len);
              }
            }}
            onChange={(e) => {
              updateTextEditValue(e.target.value);
              e.currentTarget.style.height = 'auto';
              e.currentTarget.style.height = `${e.currentTarget.scrollHeight}px`;
            }}
            onBlur={commitTextEdit}
            onKeyDown={(e) => {
              setTextContextMenu(null);
              if (e.key === 'Escape' && !e.nativeEvent.isComposing) {
                setTextEdit(null);
                setTextContextMenu(null);
              }
              if ((e.metaKey || e.ctrlKey) && e.key === 'Enter') commitTextEdit();
            }}
            style={{
              width: '100%',
              maxHeight: '100%',
              fontSize: `${textEdit.fontSize}px`,
              lineHeight: textEdit.lineHeight,
              fontWeight: textEdit.fontWeight ?? 'normal',
              fontFamily: 'var(--font-ui)',
              color: textEdit.color,
              textAlign: textEdit.align,
              backgroundColor: 'transparent',
            }}
            className="selectable-text resize-none overflow-hidden border-0 p-0 outline-none shadow-none"
          />
        </div>
      ) : (
        <textarea
          ref={(node) => {
            textEditInputRef.current = node;
          }}
          autoFocus
          value={textEdit.value}
          onMouseDown={() => setTextContextMenu(null)}
          onContextMenu={handleTextEditContextMenu}
          onFocus={(e) => {
            if (textEdit.selectAllOnFocus) {
              e.currentTarget.select();
            } else {
              const len = e.currentTarget.value.length;
              e.currentTarget.setSelectionRange(len, len);
            }
          }}
          onChange={(e) => updateTextEditValue(e.target.value)}
          onBlur={commitTextEdit}
          onKeyDown={(e) => {
            setTextContextMenu(null);
            if (e.key === 'Escape' && !e.nativeEvent.isComposing) {
              setTextEdit(null);
              setTextContextMenu(null);
            }
            if ((e.metaKey || e.ctrlKey) && e.key === 'Enter') commitTextEdit();
          }}
          style={{
            position: 'absolute',
            left: `${textEdit.x}px`,
            top: `${textEdit.y}px`,
            width: `${textEdit.width}px`,
            height: `${textEdit.height}px`,
            padding: `${textEdit.paddingTop}px ${textEdit.paddingRight}px ${textEdit.paddingBottom}px ${textEdit.paddingLeft}px`,
            fontSize: `${textEdit.fontSize}px`,
            lineHeight: textEdit.lineHeight,
            fontWeight: textEdit.fontWeight ?? 'normal',
            fontFamily: 'var(--font-ui)',
            color: textEdit.color,
            textAlign: textEdit.align,
            backgroundColor: 'transparent',
            transform: textEdit.rotation ? `rotate(${textEdit.rotation}deg)` : undefined,
            transformOrigin: '0 0',
          }}
          className="selectable-text z-30 resize-none overflow-hidden border-0 outline-none shadow-none"
        />
      ))}

      {/* 文本就地编辑右键菜单（替代系统右键面板，与 Sedge 菜单规范统一） */}
      {textEdit && textContextMenu && (() => {
        const menuW = 168;
        const menuH = 152;
        const left = Math.max(8, Math.min(stageSize.width - menuW - 8, textContextMenu.x));
        const top = Math.max(8, Math.min(stageSize.height - menuH - 8, textContextMenu.y));
        return (
          <div
            onMouseDown={(e) => {
              e.preventDefault();
              e.stopPropagation();
            }}
            onContextMenu={(e) => e.preventDefault()}
            style={{ left: `${left}px`, top: `${top}px`, width: `${menuW}px` }}
            className="absolute z-40 rounded-xl border border-[var(--border-default)] bg-[var(--bg-elevated)] p-1.5 font-[family-name:var(--font-ui)] text-[length:var(--text-sm)] text-[var(--fg-primary)] shadow-[var(--shadow-lg)]"
          >
            <button
              type="button"
              disabled={!textContextMenu.hasSelection}
              onMouseDown={(e) => e.preventDefault()}
              onClick={() => void handleTextEditClipboardAction('cut')}
              className="flex w-full items-center justify-between rounded-md px-2.5 py-1.5 text-left transition-colors hover:bg-[var(--bg-hover)] disabled:opacity-40 cursor-pointer"
            >
              <span className="flex items-center gap-2">
                <Scissors className="h-4 w-4 shrink-0 text-[var(--sidebar-icon)]" />
                <span>剪切</span>
              </span>
              <span className="font-mono text-[length:var(--text-2xs)] text-[var(--fg-muted)]">Ctrl+X</span>
            </button>
            <button
              type="button"
              disabled={!textContextMenu.hasSelection}
              onMouseDown={(e) => e.preventDefault()}
              onClick={() => void handleTextEditClipboardAction('copy')}
              className="flex w-full items-center justify-between rounded-md px-2.5 py-1.5 text-left transition-colors hover:bg-[var(--bg-hover)] disabled:opacity-40 cursor-pointer"
            >
              <span className="flex items-center gap-2">
                <Copy className="h-4 w-4 shrink-0 text-[var(--sidebar-icon)]" />
                <span>复制</span>
              </span>
              <span className="font-mono text-[length:var(--text-2xs)] text-[var(--fg-muted)]">Ctrl+C</span>
            </button>
            <button
              type="button"
              onMouseDown={(e) => e.preventDefault()}
              onClick={() => void handleTextEditClipboardAction('paste')}
              className="flex w-full items-center justify-between rounded-md px-2.5 py-1.5 text-left transition-colors hover:bg-[var(--bg-hover)] cursor-pointer"
            >
              <span className="flex items-center gap-2">
                <ClipboardPaste className="h-4 w-4 shrink-0 text-[var(--sidebar-icon)]" />
                <span>粘贴</span>
              </span>
              <span className="font-mono text-[length:var(--text-2xs)] text-[var(--fg-muted)]">Ctrl+V</span>
            </button>
            <div className="my-1 h-px bg-[var(--border-subtle)]" />
            <button
              type="button"
              onMouseDown={(e) => e.preventDefault()}
              onClick={() => void handleTextEditClipboardAction('selectAll')}
              className="flex w-full items-center justify-between rounded-md px-2.5 py-1.5 text-left transition-colors hover:bg-[var(--bg-hover)] cursor-pointer"
            >
              <span className="flex items-center gap-2">
                <CheckSquare className="h-4 w-4 shrink-0 text-[var(--sidebar-icon)]" />
                <span>全选</span>
              </span>
              <span className="font-mono text-[length:var(--text-2xs)] text-[var(--fg-muted)]">Ctrl+A</span>
            </button>
          </div>
        );
      })()}

      {/* 右键上下文菜单 */}
      {!readOnlyReason && (
        <CanvasContextMenu
          menu={contextMenu}
          containerWidth={stageSize.width}
          containerHeight={stageSize.height}
          selectedCount={selectedElements.length}
          allLocked={allSelectedLocked}
          hasGroup={hasSelectedGroup}
          canPaste={clipboardRef.current.nodes.length > 0 || clipboardRef.current.connectors.length > 0}
          onClose={() => setContextMenu(null)}
          onCopy={handleCopySelected}
          onPaste={handlePasteClipboard}
          onDuplicate={handleDuplicateSelected}
          onSelectAll={handleSelectAll}
          onReorderZ={handleReorderZ}
          onGroup={handleGroupSelected}
          onUngroup={handleUngroupSelected}
          onToggleLock={handleToggleLock}
          onDelete={handleDeleteSelected}
          onFitView={handleFitView}
          onCycleGrid={handleCycleGrid}
        />
      )}

      {/* 画笔 / 荧光笔快捷调色与线宽浮条 */}
      {!readOnlyReason && (tool === 'pen' || tool === 'highlighter') && (
        <div
          onMouseDown={(e) => e.stopPropagation()}
          className={`absolute left-1/2 z-20 flex -translate-x-1/2 items-center gap-1.5 rounded-xl border border-[var(--border-default)] bg-[var(--bg-elevated)] px-2.5 py-1.5 font-[family-name:var(--font-ui)] shadow-[var(--shadow-lg)] ${
            toolbarPosition === 'left' ? 'bottom-4' : 'bottom-16'
          }`}
        >
          {(tool === 'highlighter' ? HIGHLIGHTER_COLOR_PRESETS : PEN_COLOR_PRESETS).map((preset) => {
            const currentColor = tool === 'highlighter' ? highlighterColor : penColor;
            const active = currentColor === preset.stroke;
            return (
              <button
                key={preset.stroke}
                type="button"
                title={preset.name}
                onClick={() =>
                  tool === 'highlighter'
                    ? setHighlighterColor(preset.stroke)
                    : setPenColor(preset.stroke)
                }
                className={`h-4 w-4 rounded-full border transition-transform cursor-pointer ${
                  active
                    ? 'scale-115 border-[var(--accent)] ring-2 ring-[var(--accent)]/30'
                    : 'border-[var(--border-strong)] hover:scale-105'
                }`}
                style={{ backgroundColor: preset.stroke }}
              />
            );
          })}
          <div className="mx-1 h-4 w-px bg-[var(--border-subtle)]" />
          {PEN_WIDTH_PRESETS.map((w) => (
            <button
              key={w}
              type="button"
              title={`线宽 ${w}px`}
              onClick={() => setPenWidth(w)}
              className={`flex h-7 w-7 items-center justify-center rounded-lg transition-colors cursor-pointer ${
                penWidth === w
                  ? 'bg-[var(--accent-soft)] text-[var(--accent)]'
                  : 'text-[var(--fg-secondary)] hover:bg-[var(--bg-hover)] hover:text-[var(--fg-primary)]'
              }`}
            >
              <span
                className="rounded-full bg-current"
                style={{ width: `${Math.min(14, w + 3)}px`, height: `${Math.min(14, w + 3)}px` }}
              />
            </button>
          ))}
        </div>
      )}

      {/* 锚点拖至空白处释放时的“连接到新节点”快捷浮层 */}
      {!readOnlyReason && quickConnectMenu && (() => {
        const menuW = 204;
        const menuH = 248;
        const left = Math.max(12, Math.min(stageSize.width - menuW - 12, quickConnectMenu.screenX + 8));
        const top = Math.max(12, Math.min(stageSize.height - menuH - 12, quickConnectMenu.screenY - 24));
        const pick = (
          kind: 'rounded-rect' | 'ellipse' | 'diamond' | 'sticky' | 'text' | 'free-line'
        ) => {
          const m = quickConnectMenu;
          setQuickConnectMenu(null);
          spawnConnectedNode(m.startBinding.elementId, m.startBinding.anchor, kind, m.worldPoint);
        };
        return (
          <div
            onMouseDown={(e) => e.stopPropagation()}
            style={{ left: `${left}px`, top: `${top}px`, width: `${menuW}px` }}
            className="absolute z-30 rounded-xl border border-[var(--border-default)] bg-[var(--bg-elevated)] p-1.5 font-[family-name:var(--font-ui)] text-[length:var(--text-sm)] text-[var(--fg-primary)] shadow-[var(--shadow-lg)]"
          >
            <div className="px-2.5 py-1 text-[length:var(--text-xs)] font-medium text-[var(--fg-muted)]">
              连接到新节点
            </div>
            {([
              { id: 'rounded-rect', label: '圆角矩形', icon: Square },
              { id: 'ellipse', label: '椭圆状态', icon: CircleIcon },
              { id: 'diamond', label: '菱形判断', icon: Diamond },
              { id: 'sticky', label: '灵感便签', icon: StickyNote },
              { id: 'text', label: '文本框', icon: Type },
              { id: 'free-line', label: '仅保留连线', icon: ArrowUpRight },
            ] as const).map((item) => {
              const Icon = item.icon;
              return (
                <button
                  key={item.id}
                  type="button"
                  onClick={() => pick(item.id)}
                  className="flex w-full items-center gap-2 rounded-md px-2.5 py-1.5 text-left text-[var(--fg-primary)] transition-colors hover:bg-[var(--bg-hover)] cursor-pointer"
                >
                  <Icon className="h-4 w-4 shrink-0 text-[var(--sidebar-icon)]" />
                  <span>{item.label}</span>
                </button>
              );
            })}
          </div>
        );
      })()}

      {/* 主悬浮工具坞（支持底部横向 / 左侧纵向，对标飞书画板交互） */}
      {!readOnlyReason && (() => {
        const isLeftDock = toolbarPosition === 'left';
        const isShapeTool =
          tool === 'shape-rect' || tool === 'shape-ellipse' || tool === 'shape-diamond';
        const isBrushTool = tool === 'pen' || tool === 'highlighter' || tool === 'eraser';
        const shapeIconMap: Record<CanvasShapeVariant, typeof Square> = {
          'rounded-rect': Square,
          rect: RectangleHorizontal,
          ellipse: CircleIcon,
          diamond: Diamond,
          parallelogram: Square,
          triangle: Triangle,
          pill: Pill,
          cylinder: Database,
        };
        const ActiveShapeIcon = shapeIconMap[activeShapeVariant] ?? Square;
        const ActiveBrushIcon =
          tool === 'highlighter' ? Highlighter : tool === 'eraser' ? Eraser : Pencil;
        const shapeOptions: readonly {
          variant: CanvasShapeVariant;
          label: string;
          shortcut?: string;
          icon: typeof Square;
        }[] = [
          { variant: 'rounded-rect', label: '圆角矩形', shortcut: 'R', icon: Square },
          { variant: 'rect', label: '直角矩形', icon: RectangleHorizontal },
          { variant: 'ellipse', label: '椭圆 / 状态', shortcut: 'O', icon: CircleIcon },
          { variant: 'diamond', label: '菱形判断', shortcut: 'D', icon: Diamond },
          { variant: 'pill', label: '胶囊起止', icon: Pill },
          { variant: 'parallelogram', label: '输入 / 输出', icon: Square },
          { variant: 'triangle', label: '三角形', icon: Triangle },
          { variant: 'cylinder', label: '数据库', icon: Database },
        ];
        const dividerClass = isLeftDock
          ? 'my-0.5 h-px w-5 bg-[var(--border-subtle)]'
          : 'mx-0.5 h-5 w-px bg-[var(--border-subtle)]';
        return (
          <div
            onMouseDown={(e) => e.stopPropagation()}
            className={`absolute z-20 flex items-center gap-1 rounded-xl border border-[var(--border-default)] bg-[var(--bg-elevated)] font-[family-name:var(--font-ui)] shadow-[var(--shadow-lg)] ${
              isLeftDock
                ? 'left-3 top-1/2 -translate-y-1/2 flex-col px-1.5 py-2'
                : 'bottom-4 left-1/2 -translate-x-1/2 flex-row px-2 py-1.5'
            }`}
          >
            {/* 导航组：选择 / 抓手 */}
            {([
              { id: 'select', icon: MousePointer2, label: '选择 (V)' },
              { id: 'pan', icon: Hand, label: '抓手平移 (H / Space)' },
            ] as const).map((item) => {
              const Icon = item.icon;
              const active = tool === item.id;
              return (
                <button
                  key={item.id}
                  type="button"
                  title={item.label}
                  onClick={() => {
                    setTool(item.id);
                    setShapeMenuOpen(false);
                    setBrushMenuOpen(false);
                  }}
                  className={`flex h-8 w-8 items-center justify-center rounded-lg transition-colors cursor-pointer ${
                    active
                      ? 'bg-[var(--accent-soft)] text-[var(--accent)]'
                      : 'text-[var(--fg-secondary)] hover:bg-[var(--bg-hover)] hover:text-[var(--fg-primary)]'
                  }`}
                >
                  <Icon className="h-4 w-4" />
                </button>
              );
            })}

            <div className={dividerClass} />

            {/* 核心构建组：图形二级面板 + 便签 / 文本 / 连线 / 分区 */}
            <div className="relative">
              <button
                type="button"
                title="图形库（支持 8 种流程图形状，R/O/D）"
                onClick={() => {
                  if (!isShapeTool) {
                    setTool('shape-rect');
                    setShapeMenuOpen(true);
                  } else {
                    setShapeMenuOpen((v) => !v);
                  }
                  setBrushMenuOpen(false);
                  setDocRefMenuOpen(false);
                }}
                className={`relative flex h-8 items-center justify-center rounded-lg transition-colors cursor-pointer ${
                  isLeftDock ? 'w-8' : 'gap-0.5 px-1.5'
                } ${
                  isShapeTool
                    ? 'bg-[var(--accent-soft)] text-[var(--accent)]'
                    : 'text-[var(--fg-secondary)] hover:bg-[var(--bg-hover)] hover:text-[var(--fg-primary)]'
                }`}
              >
                <ActiveShapeIcon className="h-4 w-4" />
                {isLeftDock ? (
                  <span className="pointer-events-none absolute right-1 bottom-1 h-1 w-1 rounded-full bg-current opacity-60" />
                ) : (
                  <ChevronDown className="h-3 w-3 opacity-70" />
                )}
              </button>
              {shapeMenuOpen && (
                <div
                  className={`absolute z-30 rounded-xl border border-[var(--border-default)] bg-[var(--bg-elevated)] p-1.5 font-[family-name:var(--font-ui)] text-[length:var(--text-sm)] text-[var(--fg-primary)] shadow-[var(--shadow-lg)] ${
                    isLeftDock
                      ? 'left-full top-0 ml-2.5 grid w-44 grid-cols-4 gap-1'
                      : 'bottom-11 left-1/2 grid w-64 -translate-x-1/2 grid-cols-2 gap-1'
                  }`}
                >
                  {shapeOptions.map((opt) => {
                    const Icon = opt.icon;
                    const active = isShapeTool && activeShapeVariant === opt.variant;
                    return isLeftDock ? (
                      <button
                        key={opt.variant}
                        type="button"
                        title={opt.shortcut ? `${opt.label} (${opt.shortcut})` : opt.label}
                        onClick={() => {
                          setActiveShapeVariant(opt.variant);
                          setTool('shape-rect');
                          setShapeMenuOpen(false);
                        }}
                        className={`flex h-9 w-9 items-center justify-center rounded-lg transition-colors cursor-pointer ${
                          active
                            ? 'bg-[var(--accent-soft)] text-[var(--accent)]'
                            : 'text-[var(--fg-primary)] hover:bg-[var(--bg-hover)]'
                        }`}
                      >
                        <Icon className="h-4 w-4" />
                      </button>
                    ) : (
                      <button
                        key={opt.variant}
                        type="button"
                        onClick={() => {
                          setActiveShapeVariant(opt.variant);
                          setTool('shape-rect');
                          setShapeMenuOpen(false);
                        }}
                        className={`flex items-center justify-between rounded-md px-2.5 py-1.5 text-left text-[length:var(--text-sm)] transition-colors cursor-pointer ${
                          active
                            ? 'bg-[var(--accent-soft)] text-[var(--accent)] font-medium'
                            : 'text-[var(--fg-primary)] hover:bg-[var(--bg-hover)]'
                        }`}
                      >
                        <span className="flex items-center gap-2 truncate">
                          <Icon
                            className={`h-4 w-4 shrink-0 ${
                              active ? 'text-[var(--accent)]' : 'text-[var(--sidebar-icon)]'
                            }`}
                          />
                          <span className="truncate">{opt.label}</span>
                        </span>
                        {opt.shortcut && (
                          <span className="ml-1.5 font-mono text-[length:var(--text-2xs)] text-[var(--fg-muted)]">
                            {opt.shortcut}
                          </span>
                        )}
                      </button>
                    );
                  })}
                </div>
              )}
            </div>

            {([
              { id: 'text', icon: Type, label: '文本框 (T)' },
              { id: 'sticky', icon: StickyNote, label: '便签 (S)' },
              { id: 'connector', icon: ArrowUpRight, label: '智能连线 (L)' },
              { id: 'section', icon: Frame, label: '分区容器 (F)' },
            ] as const).map((item) => {
              const Icon = item.icon;
              const active = tool === item.id;
              return (
                <button
                  key={item.id}
                  type="button"
                  title={item.label}
                  onClick={() => {
                    setTool(item.id);
                    setShapeMenuOpen(false);
                    setBrushMenuOpen(false);
                  }}
                  className={`flex h-8 w-8 items-center justify-center rounded-lg transition-colors cursor-pointer ${
                    active
                      ? 'bg-[var(--accent-soft)] text-[var(--accent)]'
                      : 'text-[var(--fg-secondary)] hover:bg-[var(--bg-hover)] hover:text-[var(--fg-primary)]'
                  }`}
                >
                  <Icon className="h-4 w-4" />
                </button>
              );
            })}

            <div className={dividerClass} />

            {/* 自由绘制组：画笔 / 荧光笔 / 橡皮擦二级面板 + 连续绘制锁定 */}
            <div className="relative">
              <button
                type="button"
                title="自由绘制工具（画笔 P / 荧光笔 M / 橡皮擦 E）"
                onClick={() => {
                  if (!isBrushTool) {
                    setTool('pen');
                    setBrushMenuOpen(true);
                  } else {
                    setBrushMenuOpen((v) => !v);
                  }
                  setShapeMenuOpen(false);
                  setDocRefMenuOpen(false);
                }}
                className={`relative flex h-8 items-center justify-center rounded-lg transition-colors cursor-pointer ${
                  isLeftDock ? 'w-8' : 'gap-0.5 px-1.5'
                } ${
                  isBrushTool
                    ? 'bg-[var(--accent-soft)] text-[var(--accent)]'
                    : 'text-[var(--fg-secondary)] hover:bg-[var(--bg-hover)] hover:text-[var(--fg-primary)]'
                }`}
              >
                <ActiveBrushIcon className="h-4 w-4" />
                {isLeftDock ? (
                  <span className="pointer-events-none absolute right-1 bottom-1 h-1 w-1 rounded-full bg-current opacity-60" />
                ) : (
                  <ChevronDown className="h-3 w-3 opacity-70" />
                )}
              </button>
              {brushMenuOpen && (
                <div
                  className={`absolute z-30 flex w-44 flex-col gap-0.5 rounded-xl border border-[var(--border-default)] bg-[var(--bg-elevated)] p-1.5 font-[family-name:var(--font-ui)] text-[length:var(--text-sm)] text-[var(--fg-primary)] shadow-[var(--shadow-lg)] ${
                    isLeftDock
                      ? 'left-full top-0 ml-2.5'
                      : 'bottom-11 left-1/2 -translate-x-1/2'
                  }`}
                >
                  {([
                    { id: 'pen', label: '自由画笔', shortcut: 'P', icon: Pencil },
                    { id: 'highlighter', label: '荧光笔', shortcut: 'M', icon: Highlighter },
                    { id: 'eraser', label: '局部橡皮擦', shortcut: 'E', icon: Eraser },
                  ] as const).map((b) => {
                    const Icon = b.icon;
                    const active = tool === b.id;
                    return (
                      <button
                        key={b.id}
                        type="button"
                        onClick={() => {
                          setTool(b.id);
                          setBrushMenuOpen(false);
                        }}
                        className={`flex items-center justify-between rounded-md px-2.5 py-1.5 text-left text-[length:var(--text-sm)] transition-colors cursor-pointer ${
                          active
                            ? 'bg-[var(--accent-soft)] text-[var(--accent)] font-medium'
                            : 'text-[var(--fg-primary)] hover:bg-[var(--bg-hover)]'
                        }`}
                      >
                        <span className="flex items-center gap-2">
                          <Icon
                            className={`h-4 w-4 shrink-0 ${
                              active ? 'text-[var(--accent)]' : 'text-[var(--sidebar-icon)]'
                            }`}
                          />
                          <span>{b.label}</span>
                        </span>
                        <span className="font-mono text-[length:var(--text-2xs)] text-[var(--fg-muted)]">
                          {b.shortcut}
                        </span>
                      </button>
                    );
                  })}
                </div>
              )}
            </div>

            <button
              type="button"
              title={toolLocked ? '已锁定工具（连续绘制中，点击解除）' : '锁定当前工具以连续绘制'}
              onClick={() => setToolLocked((v) => !v)}
              className={`flex h-8 w-8 items-center justify-center rounded-lg transition-colors cursor-pointer ${
                toolLocked
                  ? 'bg-[var(--accent-soft)] text-[var(--accent)]'
                  : 'text-[var(--fg-secondary)] hover:bg-[var(--bg-hover)] hover:text-[var(--fg-primary)]'
              }`}
            >
              {toolLocked ? <Pin className="h-4 w-4" /> : <PinOff className="h-4 w-4" />}
            </button>

            <div className={dividerClass} />

            {/* 媒体与文档引用组 */}
            <button
              type="button"
              title="插入工作空间图片附件"
              onClick={handleInsertImage}
              className="flex h-8 w-8 items-center justify-center rounded-lg text-[var(--fg-secondary)] transition-colors hover:bg-[var(--bg-hover)] hover:text-[var(--fg-primary)] cursor-pointer"
            >
              <ImageIcon className="h-4 w-4" />
            </button>
            <div className="relative">
              <button
                type="button"
                title="插入工作空间文档引用卡"
                onClick={() => {
                  setDocRefMenuOpen((v) => !v);
                  setShapeMenuOpen(false);
                  setBrushMenuOpen(false);
                }}
                className={`flex h-8 w-8 items-center justify-center rounded-lg transition-colors cursor-pointer ${
                  docRefMenuOpen
                    ? 'bg-[var(--accent-soft)] text-[var(--accent)]'
                    : 'text-[var(--fg-secondary)] hover:bg-[var(--bg-hover)] hover:text-[var(--fg-primary)]'
                }`}
              >
                <FileText className="h-4 w-4" />
              </button>
              {docRefMenuOpen && (
                <div
                  className={`sedge-scroll absolute z-30 max-h-60 w-64 overflow-y-auto rounded-xl border border-[var(--border-default)] bg-[var(--bg-elevated)] p-1.5 font-[family-name:var(--font-ui)] shadow-[var(--shadow-lg)] ${
                    isLeftDock ? 'left-full bottom-0 ml-2.5' : 'bottom-11 right-0'
                  }`}
                >
                  <div className="px-2.5 py-1 text-[length:var(--text-xs)] font-medium text-[var(--fg-muted)]">
                    选择要引用到画板的文档
                  </div>
                  {linkSuggestions.length === 0 ? (
                    <div className="px-2.5 py-2 text-[length:var(--text-sm)] text-[var(--fg-muted)]">
                      暂无可引用文档
                    </div>
                  ) : (
                    linkSuggestions.map((s) => (
                      <button
                        key={s.relativePath}
                        type="button"
                        onClick={() => handleInsertDocRef(s)}
                        className="flex w-full flex-col rounded-md px-2.5 py-1.5 text-left transition-colors hover:bg-[var(--bg-hover)] cursor-pointer"
                      >
                        <span className="truncate text-[length:var(--text-sm)] font-medium text-[var(--fg-primary)]">
                          {s.title}
                        </span>
                        <span className="truncate text-[length:var(--text-2xs)] text-[var(--fg-muted)]">
                          {s.relativePath}
                        </span>
                      </button>
                    ))
                  )}
                </div>
              )}
            </div>
          </div>
        );
      })()}

      {/* 可折叠画布小地图 */}
      {minimapOpen && (
        <CanvasMinimap
          elements={doc.elements}
          viewport={doc.viewport}
          stageWidth={stageSize.width}
          stageHeight={stageSize.height}
          isDark={isDark}
          onPanTo={(nextX, nextY) =>
            setDoc((prev) => ({
              ...prev,
              viewport: { ...prev.viewport, x: nextX, y: nextY },
            }))
          }
        />
      )}

      {/* 右下角缩放、小地图、适应画布与网格切换控件 */}
      <div className="absolute right-3 bottom-4 z-20 flex items-center gap-0.5 rounded-xl border border-[var(--border-default)] bg-[var(--bg-elevated)] p-1 font-[family-name:var(--font-ui)] text-[var(--fg-secondary)] shadow-[var(--shadow-lg)]">
        <button
          type="button"
          title={minimapOpen ? '收起小地图' : '展开小地图'}
          onClick={() => setMinimapOpen((v) => !v)}
          className={`flex h-7 w-7 items-center justify-center rounded-lg transition-colors cursor-pointer ${
            minimapOpen
              ? 'bg-[var(--accent-soft)] text-[var(--accent)]'
              : 'hover:bg-[var(--bg-hover)] hover:text-[var(--fg-primary)]'
          }`}
        >
          <MapIcon className="h-4 w-4" />
        </button>
        <button
          type="button"
          title="切换背景网格（点阵/网格/无）"
          onClick={handleCycleGrid}
          className="flex h-7 w-7 items-center justify-center rounded-lg transition-colors hover:bg-[var(--bg-hover)] hover:text-[var(--fg-primary)] cursor-pointer"
        >
          <Grid3x3 className="h-4 w-4" />
        </button>
        <button
          type="button"
          title="适应内容"
          onClick={handleFitView}
          className="flex h-7 w-7 items-center justify-center rounded-lg transition-colors hover:bg-[var(--bg-hover)] hover:text-[var(--fg-primary)] cursor-pointer"
        >
          <Maximize2 className="h-4 w-4" />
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
          className="flex h-7 w-7 items-center justify-center rounded-lg transition-colors hover:bg-[var(--bg-hover)] hover:text-[var(--fg-primary)] cursor-pointer"
        >
          <ZoomOut className="h-4 w-4" />
        </button>
        <div className="relative">
          <button
            type="button"
            title="缩放比例菜单"
            onClick={() => setZoomMenuOpen((v) => !v)}
            className={`flex h-7 min-w-11 items-center justify-center rounded-lg px-1.5 text-center font-mono text-[length:var(--text-xs)] transition-colors cursor-pointer ${
              zoomMenuOpen
                ? 'bg-[var(--accent-soft)] text-[var(--accent)]'
                : 'text-[var(--fg-primary)] hover:bg-[var(--bg-hover)]'
            }`}
          >
            {Math.round(doc.viewport.zoom * 100)}%
          </button>
          {zoomMenuOpen && (
            <div
              onMouseDown={(e) => e.stopPropagation()}
              className="absolute right-0 bottom-9 z-30 w-40 rounded-xl border border-[var(--border-default)] bg-[var(--bg-elevated)] p-1.5 font-[family-name:var(--font-ui)] text-[length:var(--text-sm)] text-[var(--fg-primary)] shadow-[var(--shadow-lg)]"
            >
              {[0.25, 0.5, 1, 1.5, 2].map((z) => {
                const active = Math.abs(doc.viewport.zoom - z) < 0.02;
                return (
                  <button
                    key={z}
                    type="button"
                    onClick={() => {
                      setDoc((prev) => ({
                        ...prev,
                        viewport: { ...prev.viewport, zoom: z },
                      }));
                      setZoomMenuOpen(false);
                    }}
                    className={`flex w-full items-center justify-between rounded-md px-2.5 py-1.5 text-left transition-colors cursor-pointer ${
                      active
                        ? 'bg-[var(--accent-soft)] text-[var(--accent)] font-medium'
                        : 'text-[var(--fg-primary)] hover:bg-[var(--bg-hover)]'
                    }`}
                  >
                    <span>{Math.round(z * 100)}%</span>
                    {active && <span className="text-[length:var(--text-2xs)]">●</span>}
                  </button>
                );
              })}
              <div className="my-1 h-px bg-[var(--border-subtle)]" />
              <button
                type="button"
                onClick={() => {
                  handleFitView();
                  setZoomMenuOpen(false);
                }}
                className="flex w-full items-center rounded-md px-2.5 py-1.5 text-left text-[var(--fg-primary)] transition-colors hover:bg-[var(--bg-hover)] cursor-pointer"
              >
                适应全部内容
              </button>
              <button
                type="button"
                disabled={selectedIds.length === 0}
                onClick={handleFitSelection}
                className="flex w-full items-center rounded-md px-2.5 py-1.5 text-left text-[var(--fg-primary)] transition-colors hover:bg-[var(--bg-hover)] disabled:opacity-40 cursor-pointer"
              >
                适应选中区域
              </button>
            </div>
          )}
        </div>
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
          className="flex h-7 w-7 items-center justify-center rounded-lg transition-colors hover:bg-[var(--bg-hover)] hover:text-[var(--fg-primary)] cursor-pointer"
        >
          <ZoomIn className="h-4 w-4" />
        </button>
      </div>
    </div>
  );
};
