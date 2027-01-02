import React, { useEffect, useLayoutEffect, useRef, useState } from 'react';
import { useTranslation } from '@sedge/i18n';
import {
  AlignCenter,
  AlignCenterHorizontal,
  AlignCenterVertical,
  AlignEndHorizontal,
  AlignEndVertical,
  AlignHorizontalDistributeCenter,
  AlignLeft,
  AlignRight,
  AlignStartHorizontal,
  AlignStartVertical,
  AlignVerticalDistributeCenter,
  ArrowDown,
  ArrowLeftRight,
  ArrowRight,
  ArrowUp,
  Bold,
  BringToFront,
  Check,
  ChevronDown,
  ChevronUp,
  Circle,
  Clipboard,
  Code2,
  Copy,
  CopyPlus,
  CornerDownRight,
  Database,
  Diamond,
  ExternalLink,
  FilePlus2,
  GitBranch,
  Grid3x3,
  Group as GroupIcon,
  Italic,
  Link2,
  List,
  ListOrdered,
  Lock,
  Maximize2,
  Minus,
  MoreHorizontal,
  Paintbrush,
  Pencil,
  Pill,
  Plus,
  Quote,
  RectangleHorizontal,
  RotateCw,
  SendToBack,
  Square,
  Strikethrough,
  TableCellsMerge,
  TableCellsSplit,
  Trash2,
  Triangle,
  Type,
  Underline,
  Ungroup,
  Unlink,
  Unlock,
  X,
} from 'lucide-react';
import { CONNECTOR_ARROW_HEAD_OPTIONS } from './connector';
import type { AlignDirection, DistributeAxis } from './layout';
import {
  isInlineStyleActiveInRange,
  remapInlineStylesByLines,
  stripInlineStyleAttr,
  type InlineStyleAttr,
} from './rich-text';
import {
  addBoardCustomColor,
  loadBoardCustomColors,
  openBoardLinkUrl,
  removeBoardCustomColor,
  saveBoardCustomColors,
  validateBoardLinkUrl,
} from './editor-utils';
import { CustomColorSection } from './CustomColorSection';
import {
  FONT_SIZE_PRESETS,
  HIGHLIGHTER_COLOR_PRESETS,
  PEN_COLOR_PRESETS,
  PEN_WIDTH_PRESETS,
  SECTION_PRESETS,
  SHAPE_PRESETS,
  STICKY_PRESETS,
  TEXT_BG_DARK_PRESETS,
  TEXT_BG_LIGHT_PRESETS,
  TEXT_COLOR_PRESETS,
  isAdaptiveDefaultColor,
  resolveAdaptiveBoardColor,
} from './model';
import {
  findMindmapNode,
  getMindmapLayoutLabel,
  type MindmapNodeStylePatch,
} from './mindmap';
import { MindmapLayoutPicker } from './MindmapLayoutPicker';
import { ShapeGlyph, ShapeGridPicker } from './ShapeGridPicker';
import { getShapeDefinition } from './shapes';
import {
  canMergeTableRange,
  canSplitTableRange,
  type TableCellRange,
} from './table';
import type {
  BoardConnectorElement,
  BoardElement,
  BoardPathElement,
  BoardRichTextProps,
  BoardShapeElement,
  BoardShapeVariant,
  BoardStickyElement,
  BoardTableCell,
  BoardTableElement,
  BoardTextElement,
  BoardTextStyleRun,
  ConnectorArrowHead,
  ConnectorRouting,
  MindmapLayoutType,
} from './types';

export interface SelectionAnchorRect {
  readonly left: number;
  readonly top: number;
  readonly right: number;
  readonly bottom: number;
}

export interface BoardSelectionBarProps {
  readonly selectedElements: BoardElement[];
  readonly anchorRect: SelectionAnchorRect | null;
  readonly containerWidth: number;
  readonly containerHeight: number;
  readonly isDark: boolean;
  readonly onUpdateElements: (patch: Partial<BoardElement>) => void;
  readonly openLinkToken?: number;
  /** 文本编辑态下当前光标/选区覆盖的行范围（0-indexed，闭区间）；非编辑态为 null 表示整块操作 */
  readonly activeTextLineRange?: { readonly startLine: number; readonly endLine: number } | null;
  /** 文本编辑态下当前选区的字符区间（基于 el.text 索引） */
  readonly activeTextSelection?: { readonly start: number; readonly end: number } | null;
  /** 仅对当前选中的局部文字切换行内样式 */
  readonly onToggleInlineTextStyle?: (attr: InlineStyleAttr) => void;
  /** 当前是否处于白板文字就地编辑态 */
  readonly isEditingText?: boolean;
  readonly onAlign: (dir: AlignDirection) => void;
  readonly onDistribute: (axis: DistributeAxis) => void;
  readonly onReorderZ: (dir: 'front' | 'back' | 'forward' | 'backward') => void;
  readonly onToggleLock: () => void;
  readonly onDuplicate: () => void;
  readonly onGroup: () => void;
  readonly onUngroup: () => void;
  readonly onDelete: () => void;
  readonly onRotate90?: () => void;
  readonly onEditMermaid?: () => void;
  readonly onConvertToDoc?: () => void;
  readonly selectedMindmapNodeId?: string | null;
  readonly onUpdateMindmapNode?: (patch: MindmapNodeStylePatch) => void;
  readonly onChangeMindmapLayout?: (layout: MindmapLayoutType) => void;
  readonly onAddMindmapChild?: () => void;
  readonly onAddMindmapSibling?: () => void;
  readonly onDeleteMindmapNode?: () => void;
  readonly selectedTableCell?: { readonly row: number; readonly col: number } | null;
  readonly selectedTableRange?: TableCellRange | null;
  readonly onUpdateTableCell?: (patch: Partial<BoardTableCell>) => void;
  readonly onInsertTableRow?: (position: 'above' | 'below') => void;
  readonly onDeleteTableRow?: () => void;
  readonly onInsertTableCol?: (position: 'left' | 'right') => void;
  readonly onDeleteTableCol?: () => void;
  readonly onMergeTableCells?: () => void;
  readonly onSplitTableCells?: () => void;
  readonly onToggleTableTitle?: () => void;
  readonly onEditConnectorLabel?: () => void;
  readonly canFormatPaint?: boolean;
  readonly formatPainterMode?: 'off' | 'once' | 'continuous';
  readonly onStartFormatPainter?: (continuous: boolean) => void;
  readonly onStopFormatPainter?: () => void;
}

type SelectionBarMenuId =
  | 'shape'
  | 'fill'
  | 'stroke'
  | 'strokeWidth'
  | 'textColor'
  | 'fontSize'
  | 'textAlign'
  | 'textFormat'
  | 'routing'
  | 'arrow'
  | 'startArrow'
  | 'endArrow'
  | 'mindmapLayout'
  | 'tableStructure'
  | 'tableMerge'
  | 'multiAlign'
  | 'more';

const iconBtnCls =
  'flex h-8 w-8 items-center justify-center rounded-lg text-[var(--fg-secondary)] transition-colors hover:bg-[var(--bg-hover)] hover:text-[var(--fg-primary)] cursor-pointer';
const activeIconBtnCls =
  'flex h-8 w-8 items-center justify-center rounded-lg bg-[var(--accent-soft)] text-[var(--accent)] transition-colors cursor-pointer';
const dividerCls = 'mx-0.5 h-4 w-px shrink-0 bg-[var(--border-subtle)]';
const selectionMenuItemCls =
  'flex w-full items-center gap-2 rounded-lg px-2.5 py-1.5 text-left text-[length:var(--text-sm)] text-[var(--fg-primary)] transition-colors hover:bg-[var(--bg-hover)] cursor-pointer whitespace-nowrap';

function getTriggerBtnCls(isOpen: boolean): string {
  return `flex h-8 items-center gap-1 rounded-lg border px-1.5 transition-colors cursor-pointer ${
    isOpen
      ? 'border-[var(--border-strong)] bg-[var(--bg-hover)] text-[var(--fg-primary)]'
      : 'border-transparent text-[var(--fg-secondary)] hover:bg-[var(--bg-hover)] hover:text-[var(--fg-primary)]'
  }`;
}

export const BoardSelectionBar: React.FC<BoardSelectionBarProps> = React.memo(({
  selectedElements,
  anchorRect,
  containerWidth,
  containerHeight,
  isDark,
  onUpdateElements,
  openLinkToken,
  activeTextLineRange,
  activeTextSelection,
  onToggleInlineTextStyle,
  isEditingText,
  onAlign,
  onDistribute,
  onReorderZ,
  onToggleLock,
  onDuplicate,
  onGroup,
  onUngroup,
  onDelete,
  onRotate90,
  onEditMermaid,
  onConvertToDoc,
  selectedMindmapNodeId,
  onUpdateMindmapNode,
  onChangeMindmapLayout,
  onAddMindmapChild,
  onAddMindmapSibling,
  onDeleteMindmapNode,
  selectedTableCell,
  selectedTableRange,
  onUpdateTableCell,
  onInsertTableRow,
  onDeleteTableRow,
  onInsertTableCol,
  onDeleteTableCol,
  onMergeTableCells,
  onSplitTableCells,
  onToggleTableTitle,
  onEditConnectorLabel,
  canFormatPaint = false,
  formatPainterMode = 'off',
  onStartFormatPainter,
  onStopFormatPainter,
}) => {
  const { t } = useTranslation('board');
  const barRef = useRef<HTMLDivElement | null>(null);
  const closeTimerRef = useRef<number | null>(null);
  const isDraggingSliderRef = useRef(false);
  const isCustomColorPickerOpenRef = useRef(false);
  const [openMenu, setOpenMenu] = useState<SelectionBarMenuId | null>(null);
  const [customColors, setCustomColors] = useState<string[]>(() => loadBoardCustomColors());
  const [customColorPickerOpen, setCustomColorPickerOpen] = useState(false);

  const handleCustomColorPickerOpenChange = (open: boolean) => {
    isCustomColorPickerOpenRef.current = open;
    setCustomColorPickerOpen(open);
    if (open) {
      cancelCloseMenu();
    }
  };

  const handleCustomColorDraggingChange = (dragging: boolean) => {
    isDraggingSliderRef.current = dragging;
    if (dragging) {
      cancelCloseMenu();
    }
  };

  const handleCommitCustomColor = (hex: string) => {
    setCustomColors((prev) => {
      const next = addBoardCustomColor(prev, hex);
      saveBoardCustomColors(next);
      return next;
    });
  };

  const handleDeleteCustomColor = (hex: string) => {
    setCustomColors((prev) => {
      const next = removeBoardCustomColor(prev, hex);
      saveBoardCustomColors(next);
      return next;
    });
  };
  const [fontSizeDraft, setFontSizeDraft] = useState<string>('');
  const [fontSizeEditing, setFontSizeEditing] = useState(false);
  const [linkDraftOpen, setLinkDraftOpen] = useState(false);
  const [linkDraftUrl, setLinkDraftUrl] = useState('');
  const [linkCopied, setLinkCopied] = useState(false);
  const linkCopiedTimerRef = useRef<number | null>(null);
  const lastLinkTokenRef = useRef<number>(openLinkToken ?? 0);
  const [barSize, setBarSize] = useState<{ width: number; height: number }>({
    width: 240,
    height: 44,
  });

  const selectionKey = selectedElements.map((el) => el.id).join(',');

  const cancelCloseMenu = () => {
    if (closeTimerRef.current !== null) {
      window.clearTimeout(closeTimerRef.current);
      closeTimerRef.current = null;
    }
  };

  const hasFocusedPopoverInput = () => {
    const active = document.activeElement;
    return Boolean(
      active &&
        barRef.current &&
        barRef.current.contains(active) &&
        (active.tagName === 'INPUT' || active.tagName === 'TEXTAREA')
    );
  };

  const openMenuByHover = (id: SelectionBarMenuId) => {
    if (isDraggingSliderRef.current || isCustomColorPickerOpenRef.current) return;
    cancelCloseMenu();
    setOpenMenu(id);
  };

  const scheduleCloseMenu = () => {
    if (
      isDraggingSliderRef.current ||
      isCustomColorPickerOpenRef.current ||
      hasFocusedPopoverInput()
    ) {
      return;
    }
    cancelCloseMenu();
    closeTimerRef.current = window.setTimeout(() => {
      if (
        isDraggingSliderRef.current ||
        isCustomColorPickerOpenRef.current ||
        hasFocusedPopoverInput()
      ) {
        return;
      }
      setOpenMenu(null);
      closeTimerRef.current = null;
    }, 150);
  };

  useEffect(() => () => cancelCloseMenu(), []);

  // 切换选中对象时自动收起二级菜单与超链接输入框
  useEffect(() => {
    cancelCloseMenu();
    isCustomColorPickerOpenRef.current = false;
    setCustomColorPickerOpen(false);
    setOpenMenu(null);
    setLinkDraftOpen(false);
    setLinkCopied(false);
  }, [selectionKey]);

  // 菜单关闭或切换时重置自定义颜色面板展开状态，打开颜色菜单时同步最新自定义色板
  useEffect(() => {
    if (openMenu !== 'fill' && openMenu !== 'textColor' && openMenu !== 'stroke') {
      isCustomColorPickerOpenRef.current = false;
      setCustomColorPickerOpen(false);
    } else {
      setCustomColors(loadBoardCustomColors());
    }
  }, [openMenu]);

  useEffect(() => {
    return () => {
      if (linkCopiedTimerRef.current !== null) {
        window.clearTimeout(linkCopiedTimerRef.current);
      }
    };
  }, []);

  const single = selectedElements.length === 1 ? selectedElements[0] : null;
  const isMulti = selectedElements.length > 1;
  const allLocked =
    selectedElements.length > 0 && selectedElements.every((el) => Boolean(el.locked));

  // 统一提取当前单选富文本目标（支持 文本 / 便签 / 形状 / 思维导图选中节点）
  interface RichTextTarget {
    text: string;
    fontSize: number;
    color: string;
    backgroundColor?: string;
    fontWeight?: 'normal' | 'medium' | 'semibold' | 'bold';
    italic?: boolean;
    underline?: boolean;
    strikethrough?: boolean;
    inlineStyles?: BoardTextStyleRun[];
    blockType?: 'plain' | 'quote';
    linkUrl?: string;
    align: 'left' | 'center' | 'right';
    onPatch: (
      patch: Partial<BoardRichTextProps & { text: string; color?: string; fontSize?: number }>
    ) => void;
  }

  const richTextTarget: RichTextTarget | null = (() => {
    if (!single) return null;
    if (single.type === 'text') {
      const el = single as BoardTextElement;
      return {
        text: el.text,
        fontSize: el.fontSize,
        color: el.color,
        backgroundColor: el.backgroundColor,
        fontWeight: el.fontWeight,
        italic: el.italic,
        underline: el.underline,
        strikethrough: el.strikethrough,
        inlineStyles: el.inlineStyles,
        blockType: el.blockType,
        linkUrl: el.linkUrl,
        align: el.align,
        onPatch: (patch) => onUpdateElements(patch as Partial<BoardElement>),
      };
    }
    if (single.type === 'sticky') {
      const el = single as BoardStickyElement;
      return {
        text: el.text,
        fontSize: el.fontSize,
        color: el.color,
        backgroundColor: el.backgroundColor,
        fontWeight: el.fontWeight,
        italic: el.italic,
        underline: el.underline,
        strikethrough: el.strikethrough,
        inlineStyles: el.inlineStyles,
        blockType: el.blockType,
        linkUrl: el.linkUrl,
        align: el.align ?? 'left',
        onPatch: (patch) => onUpdateElements(patch as Partial<BoardElement>),
      };
    }
    if (single.type === 'shape') {
      const el = single as BoardShapeElement;
      return {
        text: el.text,
        fontSize: el.fontSize,
        color: el.color,
        backgroundColor: el.backgroundColor,
        fontWeight: el.fontWeight,
        italic: el.italic,
        underline: el.underline,
        strikethrough: el.strikethrough,
        inlineStyles: el.inlineStyles,
        blockType: el.blockType,
        linkUrl: el.linkUrl,
        align: el.align ?? 'center',
        onPatch: (patch) => onUpdateElements(patch as Partial<BoardElement>),
      };
    }
    if (single.type === 'mindmap') {
      const activeNodeId = selectedMindmapNodeId ?? single.root.id;
      const node = findMindmapNode(single.root, activeNodeId) ?? single.root;
      const isRoot = node.id === single.root.id;
      const isLevel1 = !isRoot && single.root.children.some((c) => c.id === node.id);
      const defaultFontSize = isRoot ? 15 : isLevel1 ? 14 : 13;
      const defaultWeight = isRoot ? 'semibold' : isLevel1 ? 'medium' : 'normal';
      const defaultColor = isRoot ? (isDark ? '#0F172A' : '#FFFFFF') : '#1E293B';
      return {
        text: node.text,
        fontSize: node.fontSize ?? defaultFontSize,
        color: node.color ?? defaultColor,
        backgroundColor: node.backgroundColor,
        fontWeight: node.fontWeight ?? defaultWeight,
        italic: node.italic,
        underline: node.underline,
        strikethrough: node.strikethrough,
        inlineStyles: node.inlineStyles,
        blockType: node.blockType,
        linkUrl: node.linkUrl,
        align: node.align ?? 'center',
        onPatch: (patch) => onUpdateMindmapNode?.(patch),
      };
    }
    if (single.type === 'connector') {
      const el = single as BoardConnectorElement;
      return {
        text: el.label ?? '',
        fontSize: el.labelFontSize ?? 12,
        color: el.labelColor ?? '#1E293B',
        backgroundColor: el.labelBackgroundColor,
        fontWeight: el.labelFontWeight ?? 'normal',
        italic: el.labelItalic,
        underline: el.labelUnderline,
        strikethrough: el.labelStrikethrough,
        inlineStyles: el.labelInlineStyles,
        blockType: el.labelBlockType,
        linkUrl: el.labelLinkUrl,
        align: el.labelAlign ?? 'center',
        onPatch: (patch) => {
          const next: Partial<BoardConnectorElement> = {};
          if ('text' in patch) next.label = patch.text;
          if ('fontSize' in patch) next.labelFontSize = patch.fontSize;
          if ('color' in patch) next.labelColor = patch.color;
          if ('backgroundColor' in patch) next.labelBackgroundColor = patch.backgroundColor;
          if ('fontWeight' in patch) next.labelFontWeight = patch.fontWeight;
          if ('italic' in patch) next.labelItalic = patch.italic;
          if ('underline' in patch) next.labelUnderline = patch.underline;
          if ('strikethrough' in patch) next.labelStrikethrough = patch.strikethrough;
          if ('inlineStyles' in patch) next.labelInlineStyles = patch.inlineStyles;
          if ('blockType' in patch) next.labelBlockType = patch.blockType;
          if ('linkUrl' in patch) next.labelLinkUrl = patch.linkUrl;
          if ('align' in patch) next.labelAlign = patch.align;
          onUpdateElements(next);
        },
      };
    }
    if (single.type === 'table') {
      const el = single as BoardTableElement;
      const row = Math.max(0, Math.min(el.cells.length - 1, selectedTableCell?.row ?? 0));
      const col = Math.max(0, Math.min(el.colWidths.length - 1, selectedTableCell?.col ?? 0));
      const cell = el.cells[row]?.[col] ?? { text: '' };
      return {
        text: cell.text,
        fontSize: cell.fontSize ?? el.fontSize,
        color: cell.color ?? el.color,
        backgroundColor: cell.backgroundColor,
        fontWeight: cell.fontWeight ?? 'normal',
        italic: cell.italic,
        underline: cell.underline,
        strikethrough: cell.strikethrough,
        inlineStyles: cell.inlineStyles,
        blockType: cell.blockType,
        linkUrl: cell.linkUrl,
        align: cell.align ?? 'center',
        onPatch: (patch) => onUpdateTableCell?.(patch),
      };
    }
    return null;
  })();

  // 响应 Ctrl+K 快捷键打开单选富文本元素的超链接输入框
  useEffect(() => {
    if (!openLinkToken || openLinkToken === lastLinkTokenRef.current) return;
    lastLinkTokenRef.current = openLinkToken;
    if (richTextTarget && !allLocked) {
      setLinkDraftUrl(richTextTarget.linkUrl ?? '');
      setLinkDraftOpen(true);
      setOpenMenu(null);
    }
  }, [openLinkToken, richTextTarget, allLocked]);

  // 点击工具条外部或按 Escape 时收起二级菜单
  useEffect(() => {
    if (!openMenu) return;
    const handlePointerDown = (e: MouseEvent) => {
      if (barRef.current && !barRef.current.contains(e.target as Node)) {
        setOpenMenu(null);
      }
    };
    const handleKeyDown = (e: KeyboardEvent) => {
      if (e.key === 'Escape') {
        setOpenMenu(null);
      }
    };
    window.addEventListener('mousedown', handlePointerDown);
    window.addEventListener('keydown', handleKeyDown);
    return () => {
      window.removeEventListener('mousedown', handlePointerDown);
      window.removeEventListener('keydown', handleKeyDown);
    };
  }, [openMenu]);

  // 测量浮条实际尺寸以便精准居中与边界防溢出
  useLayoutEffect(() => {
    const node = barRef.current;
    if (!node) return;
    const updateSize = () => {
      const rect = node.getBoundingClientRect();
      if (rect.width > 0 && rect.height > 0) {
        setBarSize((prev) =>
          Math.abs(prev.width - rect.width) > 1 || Math.abs(prev.height - rect.height) > 1
            ? { width: rect.width, height: rect.height }
            : prev
        );
      }
    };
    updateSize();
    if (typeof ResizeObserver === 'undefined') return;
    const ro = new ResizeObserver(updateSize);
    ro.observe(node);
    return () => ro.disconnect();
  }, [selectionKey, selectedElements.length]);

  if (selectedElements.length === 0 || !anchorRect) return null;

  // 若选中区域完全滚出可视区，隐藏浮条避免悬空
  if (
    containerWidth > 0 &&
    containerHeight > 0 &&
    (anchorRect.right < -40 ||
      anchorRect.left > containerWidth + 40 ||
      anchorRect.bottom < -40 ||
      anchorRect.top > containerHeight + 40)
  ) {
    return null;
  }

  const hasGroup = selectedElements.some((el) => Boolean(el.groupId));
  const movableCount = selectedElements.filter(
    (el) => !el.locked && el.type !== 'connector'
  ).length;

  // 计算浮条相对画布容器的定位：默认居中于元素正上方，预留锚点间距；顶部空间不足时自动翻转至元素下方
  const GAP = 22;
  const EDGE_MARGIN = 12;
  const centerX = (anchorRect.left + anchorRect.right) / 2;
  const rawLeft = centerX - barSize.width / 2;
  const maxLeft = Math.max(EDGE_MARGIN, containerWidth - barSize.width - EDGE_MARGIN);
  const posLeft = Math.round(Math.max(EDGE_MARGIN, Math.min(rawLeft, maxLeft)));

  const aboveTop = anchorRect.top - barSize.height - GAP;
  const belowTop = anchorRect.bottom + GAP;
  let rawTop = aboveTop;
  if (aboveTop < EDGE_MARGIN) {
    rawTop =
      belowTop + barSize.height <= containerHeight - EDGE_MARGIN
        ? belowTop
        : Math.max(EDGE_MARGIN, Math.min(aboveTop, containerHeight - barSize.height - EDGE_MARGIN));
  }
  const posTop = Math.round(
    Math.max(EDGE_MARGIN, Math.min(rawTop, Math.max(EDGE_MARGIN, containerHeight - barSize.height - EDGE_MARGIN)))
  );

  // 按当前打开的二级菜单实际高度动态判断是否向上展开：
  // 优先朝上展开（避免遮挡浮条下方的元素），仅顶部空间确实放不下该菜单时才向下翻转
  const upwardThresholdByMenu: Record<SelectionBarMenuId, number> = {
    strokeWidth: 156,
    tableMerge: 96,
    routing: 116,
    arrow: 116,
    startArrow: 164,
    endArrow: 164,
    textAlign: 116,
    tableStructure: 152,
    more: 168,
    multiAlign: 168,
    fontSize: 176,
    fill: 184,
    stroke: 184,
    textColor: 204,
    textFormat: 204,
    shape: 220,
    mindmapLayout: 220,
  };
  const requiredUpwardSpace = openMenu ? upwardThresholdByMenu[openMenu] : 168;
  const openUpward = containerHeight === 0 || posTop >= requiredUpwardSpace;
  const popoverPositionCls = openUpward
    ? "bottom-full mb-2 before:content-[''] before:absolute before:inset-x-0 before:-bottom-2.5 before:h-2.5"
    : "top-full mt-2 before:content-[''] before:absolute before:inset-x-0 before:-top-2.5 before:h-2.5";
  const popoverBaseCls = `absolute ${popoverPositionCls} z-50 rounded-xl border border-[var(--border-default)] bg-[var(--bg-elevated)] p-1.5 font-[family-name:var(--font-ui)] text-[length:var(--text-sm)] text-[var(--fg-primary)] shadow-[var(--shadow-lg)]`;

  const toggleMenu = (id: SelectionBarMenuId) => {
    cancelCloseMenu();
    setOpenMenu((prev) => (prev === id ? null : id));
  };

  const renderChevron = (isOpen: boolean) =>
    isOpen ? (
      <ChevronUp className="h-3.5 w-3.5 shrink-0 text-[var(--fg-muted)]" />
    ) : (
      <ChevronDown className="h-3.5 w-3.5 shrink-0 text-[var(--fg-muted)]" />
    );

  // 通用字号可输入下拉触发器与菜单（参考图3）
  const renderFontSizeDropdown = (
    fontSize: number,
    onPatch: (patch: { fontSize: number }) => void = (p) =>
      onUpdateElements(p as Partial<BoardElement>)
  ) => {
    const isOpen = openMenu === 'fontSize';
    const commitFontSize = (raw: string) => {
      const parsed = Number.parseInt(raw.trim(), 10);
      if (Number.isFinite(parsed)) {
        const clamped = Math.max(8, Math.min(200, parsed));
        if (clamped !== fontSize) {
          onPatch({ fontSize: clamped });
        }
      }
      setFontSizeEditing(false);
    };
    return (
      <div
        className="relative"
        onMouseEnter={() => openMenuByHover('fontSize')}
        onMouseLeave={scheduleCloseMenu}
      >
        <div
          className={`flex h-8 w-[64px] items-center justify-between rounded-lg border px-1.5 transition-colors ${
            isOpen || fontSizeEditing
              ? 'border-[var(--accent)] bg-[var(--bg-surface)]'
              : 'border-[var(--border-subtle)] bg-[var(--bg-surface)] hover:border-[var(--border-strong)]'
          }`}
        >
          <input
            type="text"
            inputMode="numeric"
            aria-label={t('toolbar.fontSize')}
            title={t('toolbar.fontSizeTitle')}
            value={fontSizeEditing ? fontSizeDraft : String(fontSize)}
            onFocus={(e) => {
              setFontSizeEditing(true);
              setFontSizeDraft(String(fontSize));
              e.currentTarget.select();
            }}
            onChange={(e) => {
              const cleaned = e.target.value.replace(/[^\d]/g, '').slice(0, 3);
              setFontSizeDraft(cleaned);
            }}
            onBlur={() => commitFontSize(fontSizeDraft)}
            onKeyDown={(e) => {
              e.stopPropagation();
              if (e.key === 'Enter') {
                commitFontSize(fontSizeDraft);
                e.currentTarget.blur();
              } else if (e.key === 'Escape') {
                setFontSizeEditing(false);
                e.currentTarget.blur();
              }
            }}
            className="w-[34px] bg-transparent text-left text-[length:var(--text-sm)] font-medium tabular-nums text-[var(--fg-primary)] outline-none"
          />
          <button
            type="button"
            title={t('toolbar.selectPresetFontSize')}
            onClick={() => toggleMenu('fontSize')}
            className="flex h-6 w-4 items-center justify-center rounded text-[var(--fg-muted)] hover:text-[var(--fg-primary)] cursor-pointer"
          >
            {renderChevron(isOpen)}
          </button>
        </div>
        {isOpen && (
          <div className={`${popoverBaseCls} left-0 w-[88px] py-1`}>
            {FONT_SIZE_PRESETS.map((sz) => {
              const active = fontSize === sz;
              return (
                <button
                  key={sz}
                  type="button"
                  onClick={() => {
                    onPatch({ fontSize: sz });
                    setFontSizeEditing(false);
                    setOpenMenu(null);
                  }}
                  className={`${selectionMenuItemCls} justify-between px-2.5 py-1.5 tabular-nums ${
                    active ? 'text-[var(--accent)] font-medium' : ''
                  }`}
                >
                  <span>{sz}</span>
                  {active && <Check className="h-3.5 w-3.5 text-[var(--accent)]" />}
                </button>
              );
            })}
          </div>
        )}
      </div>
    );
  };

  // 通用边框/线条颜色下拉菜单（复刻填充色面板：预设色 + 自定义颜色 + 不透明度，选色不关闭）
  const renderBorderColorDropdown = (opts: {
    title: string;
    currentColor: string;
    isNoBorder: boolean;
    allowNone?: boolean;
    onSelectColor: (color: string) => void;
    onSelectNone?: () => void;
  }) => {
    const allowNone = opts.allowNone ?? true;
    const isOpen = openMenu === 'stroke';
    const presetRows = allowNone
      ? [TEXT_BG_LIGHT_PRESETS, TEXT_BG_DARK_PRESETS]
      : [
          TEXT_BG_LIGHT_PRESETS.filter((p) => p.color !== 'transparent'),
          TEXT_BG_DARK_PRESETS,
        ];

    return (
      <div
        className="relative"
        onMouseEnter={() => openMenuByHover('stroke')}
        onMouseLeave={scheduleCloseMenu}
      >
        <button
          type="button"
          title={opts.title}
          onClick={() => toggleMenu('stroke')}
          className={getTriggerBtnCls(isOpen)}
        >
          {opts.isNoBorder ? (
            <svg
              width="16"
              height="16"
              viewBox="0 0 18 18"
              fill="none"
              className="text-[var(--fg-secondary)]"
              aria-hidden="true"
            >
              <circle cx="9" cy="9" r="6.5" stroke="currentColor" strokeWidth="1.6" />
              <line x1="4.4" y1="4.4" x2="13.6" y2="13.6" stroke="currentColor" strokeWidth="1.6" />
            </svg>
          ) : (
            <span
              className="h-4 w-4 rounded-full border-[3px] bg-transparent"
              style={{ borderColor: opts.currentColor }}
            />
          )}
          {renderChevron(isOpen)}
        </button>
        {isOpen && (
          <div className={`${popoverBaseCls} left-0 w-[236px] p-2.5`}>
            <div className="mb-1.5 px-0.5 text-[11px] font-medium text-[var(--fg-secondary)]">
              {opts.title}
            </div>
            <div className="space-y-1.5">
              {presetRows.map((presetRow, rIdx) => (
                <div key={rIdx} className="grid grid-cols-9 gap-1.5">
                  {presetRow.map((p) => {
                    const isNone = p.color === 'transparent';
                    const isActive = isNone
                      ? opts.isNoBorder
                      : !opts.isNoBorder &&
                        opts.currentColor.toUpperCase() === p.color.toUpperCase();
                    return (
                      <button
                        key={`${rIdx}-${p.color}`}
                        type="button"
                        title={isNone ? t('toolbar.noBorder') : p.name}
                        onClick={() => {
                          if (isNone) {
                            opts.onSelectNone?.();
                          } else {
                            opts.onSelectColor(p.color);
                          }
                        }}
                        className={`relative h-5 w-5 overflow-hidden rounded-full border transition-transform hover:scale-110 cursor-pointer ${
                          isActive
                            ? 'border-[var(--accent)] ring-2 ring-[var(--accent)]/45'
                            : 'border-black/15'
                        }`}
                        style={{
                          backgroundColor: isNone ? 'var(--bg-surface)' : p.color,
                        }}
                      >
                        {isNone && (
                          <span
                            aria-hidden="true"
                            className="absolute inset-0 bg-[linear-gradient(to_bottom_right,transparent_calc(50%-0.75px),rgba(148,163,184,0.8)_50%,transparent_calc(50%+0.75px))]"
                          />
                        )}
                      </button>
                    );
                  })}
                </div>
              ))}
            </div>
              <CustomColorSection
                customColors={customColors}
                activeColor={opts.isNoBorder ? undefined : opts.currentColor}
                columns={9}
                openUpward={openUpward}
                isPickerOpen={customColorPickerOpen}
              onPickerOpenChange={handleCustomColorPickerOpenChange}
              onDraggingChange={handleCustomColorDraggingChange}
              onApplyColor={(color) => opts.onSelectColor(color)}
              onCommitCustomColor={handleCommitCustomColor}
              onDeleteColor={handleDeleteCustomColor}
            />
          </div>
        )}
      </div>
    );
  };

  // 通用线条样式（可选路由类型 + 线型 + 粗细）下拉菜单（三条递增粗细横线图标）
  const renderStrokeStyleDropdown = (opts: {
    title: string;
    currentWidth: number;
    currentDash?: number[];
    allowNone?: boolean;
    routing?: ConnectorRouting;
    onSetRouting?: (routing: ConnectorRouting) => void;
    widths: ReadonlyArray<{ width: number; dotPx: number; label: string }>;
    onSetNone?: () => void;
    onSetDash: (dash: number[] | undefined) => void;
    onSetWidth: (width: number) => void;
  }) => {
    const allowNone = opts.allowNone ?? true;
    const isOpen = openMenu === 'strokeWidth';
    const isNoBorder = allowNone && opts.currentWidth <= 0;
    const currentDashKey: 'none' | 'solid' | 'dashed' | 'dotted' = isNoBorder
      ? 'none'
      : !opts.currentDash || opts.currentDash.length === 0
        ? 'solid'
        : (opts.currentDash[0] ?? 0) <= 3
          ? 'dotted'
          : 'dashed';

    return (
      <div
        className="relative"
        onMouseEnter={() => openMenuByHover('strokeWidth')}
        onMouseLeave={scheduleCloseMenu}
      >
        <button
          type="button"
          title={opts.title}
          onClick={() => toggleMenu('strokeWidth')}
          className={getTriggerBtnCls(isOpen)}
        >
          <svg
            width="16"
            height="16"
            viewBox="0 0 18 18"
            fill="none"
            className="text-[var(--fg-primary)]"
            aria-hidden="true"
          >
            <line x1="2.5" y1="4" x2="15.5" y2="4" stroke="currentColor" strokeWidth="1.25" strokeLinecap="round" />
            <line x1="2.5" y1="8.75" x2="15.5" y2="8.75" stroke="currentColor" strokeWidth="2.1" strokeLinecap="round" />
            <line x1="2.5" y1="14" x2="15.5" y2="14" stroke="currentColor" strokeWidth="3.2" strokeLinecap="round" />
          </svg>
          {renderChevron(isOpen)}
        </button>
        {isOpen && (
          <div className={`${popoverBaseCls} left-0 w-[196px] p-2.5`}>
            <div className="mb-2 px-0.5 text-[11px] font-medium text-[var(--fg-secondary)]">
              {opts.title}
            </div>
            {/* 可选首行：连线类型（直线 / 直角折线 / 圆角折线 / 曲线） */}
            {opts.routing && opts.onSetRouting && (
              <div className="mb-2 grid grid-cols-4 gap-1 rounded-lg bg-[var(--bg-subtle)] p-1">
                {(
                  [
                    { id: 'straight', label: t('toolbar.routingStraight') },
                    { id: 'orthogonal-sharp', label: t('toolbar.routingOrthogonalSharp') },
                    { id: 'orthogonal', label: t('toolbar.routingOrthogonal') },
                    { id: 'curve', label: t('toolbar.routingCurve') },
                  ] as const
                ).map((item) => {
                  const active = opts.routing === item.id;
                  return (
                    <button
                      key={item.id}
                      type="button"
                      title={item.label}
                      onClick={() => opts.onSetRouting?.(item.id)}
                      className={`flex h-8 items-center justify-center rounded-md transition-colors cursor-pointer ${
                        active
                          ? 'bg-[var(--accent-soft)] text-[var(--accent)]'
                          : 'text-[var(--fg-primary)] hover:bg-[var(--bg-hover)]'
                      }`}
                    >
                      {item.id === 'straight' && (
                        <svg width="20" height="18" viewBox="0 0 20 18" fill="none" aria-hidden="true">
                          <line x1="3.5" y1="14.5" x2="16.5" y2="3.5" stroke="currentColor" strokeWidth="1.8" strokeLinecap="round" />
                        </svg>
                      )}
                      {item.id === 'orthogonal-sharp' && (
                        <svg width="20" height="18" viewBox="0 0 20 18" fill="none" aria-hidden="true">
                          <path d="M 3.5 14 H 10 V 4 H 16.5" stroke="currentColor" strokeWidth="1.8" strokeLinecap="round" strokeLinejoin="miter" />
                        </svg>
                      )}
                      {item.id === 'orthogonal' && (
                        <svg width="20" height="18" viewBox="0 0 20 18" fill="none" aria-hidden="true">
                          <path d="M 3.5 14 H 7.5 Q 10 14 10 11.5 V 6.5 Q 10 4 12.5 4 H 16.5" stroke="currentColor" strokeWidth="1.8" strokeLinecap="round" strokeLinejoin="round" />
                        </svg>
                      )}
                      {item.id === 'curve' && (
                        <svg width="20" height="18" viewBox="0 0 20 18" fill="none" aria-hidden="true">
                          <path d="M 3.5 14 C 10 14, 10 4, 16.5 4" stroke="currentColor" strokeWidth="1.8" strokeLinecap="round" />
                        </svg>
                      )}
                    </button>
                  );
                })}
              </div>
            )}
            {/* 线型 */}
            <div
              className={`grid gap-1 rounded-lg bg-[var(--bg-subtle)] p-1 ${
                allowNone ? 'grid-cols-4' : 'grid-cols-3'
              }`}
            >
              {allowNone && (
                <button
                  type="button"
                  title={t('toolbar.noBorder')}
                  onClick={() => opts.onSetNone?.()}
                  className={`flex h-8 items-center justify-center rounded-md transition-colors cursor-pointer ${
                    currentDashKey === 'none'
                      ? 'bg-[var(--accent-soft)] text-[var(--accent)]'
                      : 'text-[var(--fg-primary)] hover:bg-[var(--bg-hover)]'
                  }`}
                >
                  <svg width="18" height="18" viewBox="0 0 18 18" fill="none" aria-hidden="true">
                    <circle cx="9" cy="9" r="6.25" stroke="currentColor" strokeWidth="1.6" />
                    <line x1="4.6" y1="4.6" x2="13.4" y2="13.4" stroke="currentColor" strokeWidth="1.6" />
                  </svg>
                </button>
              )}
              <button
                type="button"
                title={t('toolbar.solidLine')}
                onClick={() => opts.onSetDash(undefined)}
                className={`flex h-8 items-center justify-center rounded-md transition-colors cursor-pointer ${
                  currentDashKey === 'solid'
                    ? 'bg-[var(--accent-soft)] text-[var(--accent)]'
                    : 'text-[var(--fg-primary)] hover:bg-[var(--bg-hover)]'
                }`}
              >
                <svg width="20" height="18" viewBox="0 0 20 18" fill="none" aria-hidden="true">
                  <line x1="2" y1="9" x2="18" y2="9" stroke="currentColor" strokeWidth="2" strokeLinecap="round" />
                </svg>
              </button>
              <button
                type="button"
                title={t('toolbar.dashedLine')}
                onClick={() => opts.onSetDash([6, 4])}
                className={`flex h-8 items-center justify-center rounded-md transition-colors cursor-pointer ${
                  currentDashKey === 'dashed'
                    ? 'bg-[var(--accent-soft)] text-[var(--accent)]'
                    : 'text-[var(--fg-primary)] hover:bg-[var(--bg-hover)]'
                }`}
              >
                <svg width="20" height="18" viewBox="0 0 20 18" fill="none" aria-hidden="true">
                  <line x1="2" y1="9" x2="18" y2="9" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeDasharray="3.2 3.4" />
                </svg>
              </button>
              <button
                type="button"
                title={t('toolbar.dottedLine')}
                onClick={() => opts.onSetDash([2, 3])}
                className={`flex h-8 items-center justify-center rounded-md transition-colors cursor-pointer ${
                  currentDashKey === 'dotted'
                    ? 'bg-[var(--accent-soft)] text-[var(--accent)]'
                    : 'text-[var(--fg-primary)] hover:bg-[var(--bg-hover)]'
                }`}
              >
                <svg width="20" height="18" viewBox="0 0 20 18" fill="none" aria-hidden="true">
                  <line x1="2.5" y1="9" x2="18.5" y2="9" stroke="currentColor" strokeWidth="2.2" strokeLinecap="round" strokeDasharray="0.2 3.8" />
                </svg>
              </button>
            </div>
            {/* 第二行：4 档粗细圆点 */}
            <div className="mt-2 grid grid-cols-4 gap-1 rounded-lg bg-[var(--bg-subtle)] p-1">
              {opts.widths.map((item) => {
                const isActive =
                  !isNoBorder && Math.abs(opts.currentWidth - item.width) < 0.25;
                return (
                  <button
                    key={item.label}
                    type="button"
                    title={`${item.label} (${item.width}px)`}
                    onClick={() => opts.onSetWidth(item.width)}
                    className={`flex h-8 items-center justify-center rounded-md transition-colors cursor-pointer ${
                      isActive
                        ? 'bg-[var(--accent-soft)] text-[var(--accent)]'
                        : 'text-[var(--fg-primary)] hover:bg-[var(--bg-hover)]'
                    }`}
                  >
                    <span
                      className="rounded-full bg-current"
                      style={{ width: item.dotPx, height: item.dotPx }}
                    />
                  </button>
                );
              })}
            </div>
          </div>
        )}
      </div>
    );
  };

  // 连线端点箭头 SVG 缩略图标（side='start' 箭头朝左，side='end' 箭头朝右）
  const renderArrowHeadGlyph = (kind: ConnectorArrowHead, side: 'start' | 'end') => {
    const transform = side === 'start' ? 'translate(22 0) scale(-1 1)' : undefined;
    return (
      <svg width="20" height="14" viewBox="0 0 22 14" fill="none" className="shrink-0" aria-hidden="true">
        <g transform={transform}>
          <line
            x1="2"
            y1="7"
            x2={kind === 'none' ? '20' : kind === 'bar' ? '18' : '15'}
            y2="7"
            stroke="currentColor"
            strokeWidth="1.6"
            strokeLinecap="round"
          />
          {kind === 'arrow' && (
            <path d="M 13.5 3 L 20.5 7 L 13.5 11 Z" fill="currentColor" />
          )}
          {kind === 'open' && (
            <path
              d="M 14 3.2 L 19.5 7 L 14 10.8"
              stroke="currentColor"
              strokeWidth="1.6"
              strokeLinecap="round"
              strokeLinejoin="round"
            />
          )}
          {kind === 'triangle-open' && (
            <path
              d="M 13.5 3.2 L 19.8 7 L 13.5 10.8 Z"
              fill="var(--bg-elevated)"
              stroke="currentColor"
              strokeWidth="1.5"
              strokeLinejoin="round"
            />
          )}
          {kind === 'diamond' && (
            <path d="M 11.5 7 L 16 3.5 L 20.5 7 L 16 10.5 Z" fill="currentColor" />
          )}
          {kind === 'diamond-open' && (
            <path
              d="M 11.5 7 L 16 3.5 L 20.5 7 L 16 10.5 Z"
              fill="var(--bg-elevated)"
              stroke="currentColor"
              strokeWidth="1.5"
              strokeLinejoin="round"
            />
          )}
          {kind === 'circle' && <circle cx="17" cy="7" r="3.2" fill="currentColor" />}
          {kind === 'circle-open' && (
            <circle
              cx="17"
              cy="7"
              r="3"
              fill="var(--bg-elevated)"
              stroke="currentColor"
              strokeWidth="1.5"
            />
          )}
          {kind === 'bar' && (
            <line
              x1="18.5"
              y1="2.5"
              x2="18.5"
              y2="11.5"
              stroke="currentColor"
              strokeWidth="1.7"
              strokeLinecap="round"
            />
          )}
        </g>
      </svg>
    );
  };

  // 通用文字颜色（及文本背景色）下拉触发器与菜单（参考图2）
  const renderTextColorDropdown = (
    currentColor: string,
    currentBgColor?: string,
    showBackgroundSection = false,
    onPatch: (patch: { color?: string; backgroundColor?: string }) => void = (p) =>
      onUpdateElements(p as Partial<BoardElement>)
  ) => {
    const isOpen = openMenu === 'textColor';
    const hasBg = Boolean(currentBgColor && currentBgColor !== 'transparent');
    const resolvedTextColor = resolveAdaptiveBoardColor(currentColor, isDark);
    return (
      <div
        className="relative"
        onMouseEnter={() => openMenuByHover('textColor')}
        onMouseLeave={scheduleCloseMenu}
      >
        <button
          type="button"
          title={showBackgroundSection ? t('toolbar.textAndBgColor') : t('toolbar.textColor')}
          onClick={() => toggleMenu('textColor')}
          className={getTriggerBtnCls(isOpen)}
        >
          <span
            className="flex h-5 w-5 items-center justify-center rounded-[5px] border text-[13px] font-semibold leading-none"
            style={{
              color: resolvedTextColor,
              backgroundColor: hasBg ? currentBgColor : 'var(--bg-surface)',
              borderColor: hasBg ? 'rgba(0,0,0,0.08)' : 'var(--border-subtle)',
              textShadow:
                currentColor.toUpperCase() === '#FFFFFF' && !hasBg
                  ? '0 0 1px rgba(15,23,42,0.55)'
                  : undefined,
            }}
          >
            A
          </span>
          {renderChevron(isOpen)}
        </button>
        {isOpen && (
          <div className={`${popoverBaseCls} left-0 w-[286px] p-2.5`}>
            <div className="mb-1.5 px-0.5 text-[11px] font-medium text-[var(--fg-secondary)]">
              {t('toolbar.textColor')}
            </div>
            <div className="grid grid-cols-9 gap-1.5">
              {TEXT_COLOR_PRESETS.map((p) => {
                const isDefaultPreset = p.color === '#1E293B';
                const isWhitePreset = p.color === '#FFFFFF';
                const displayColor = resolveAdaptiveBoardColor(p.color, isDark);
                const isActive =
                  currentColor.toUpperCase() === p.color.toUpperCase() ||
                  (isDefaultPreset && isAdaptiveDefaultColor(currentColor));
                return (
                  <button
                    key={p.color}
                    type="button"
                    title={isDefaultPreset ? (isDark ? t('toolbar.brightWhite') : t('toolbar.black')) : p.name}
                    onClick={() => {
                      onPatch({ color: p.color });
                    }}
                    className={`flex h-6 w-6 items-center justify-center rounded-[5px] border text-[13px] font-semibold leading-none transition-transform hover:scale-105 cursor-pointer ${
                      isActive
                        ? 'border-[var(--accent)] ring-1 ring-[var(--accent)]/40 bg-[var(--bg-surface)]'
                        : 'border-[var(--border-subtle)] bg-[var(--bg-surface)] hover:border-[var(--border-strong)]'
                    }`}
                    style={{
                      color: displayColor,
                      WebkitTextStroke:
                        isWhitePreset && !isDark ? '0.6px rgba(100,116,139,0.65)' : undefined,
                    }}
                  >
                    A
                  </button>
                );
              })}
            </div>

            {showBackgroundSection ? (
              <>
                <div className="mt-3 mb-1.5 px-0.5 text-[11px] font-medium text-[var(--fg-secondary)]">
                  {t('toolbar.bgColor')}
                </div>
                <div className="space-y-1.5">
                  {[TEXT_BG_LIGHT_PRESETS, TEXT_BG_DARK_PRESETS].map((row, rowIdx) => (
                    <div key={rowIdx} className="grid grid-cols-9 gap-1.5">
                      {row.map((p) => {
                        const isNone = p.color === 'transparent';
                        const isActive = isNone
                          ? !hasBg
                          : currentBgColor?.toUpperCase() === p.color.toUpperCase();
                        return (
                          <button
                            key={`${rowIdx}-${p.color}`}
                            type="button"
                            title={p.name}
                            onClick={() => {
                              onPatch({
                                backgroundColor: isNone ? undefined : p.color,
                              });
                            }}
                            className={`relative h-6 w-6 overflow-hidden rounded-[5px] border transition-transform hover:scale-105 cursor-pointer ${
                              isActive
                                ? 'border-[var(--accent)] ring-2 ring-[var(--accent)]/45'
                                : 'border-black/10 dark:border-white/15'
                            }`}
                            style={{
                              backgroundColor: isNone ? 'var(--bg-surface)' : p.color,
                            }}
                          >
                            {isNone && (
                              <span
                                aria-hidden="true"
                                className="absolute inset-0 bg-[linear-gradient(to_bottom_right,transparent_calc(50%-0.75px),rgba(148,163,184,0.8)_50%,transparent_calc(50%+0.75px))]"
                              />
                            )}
                          </button>
                        );
                      })}
                    </div>
                  ))}
                </div>
                <CustomColorSection
                  customColors={customColors}
                  activeColor={currentBgColor}
                  columns={9}
                  swatchSize="md"
                  swatchShape="rounded"
                  openUpward={openUpward}
                  isPickerOpen={customColorPickerOpen}
                  onPickerOpenChange={handleCustomColorPickerOpenChange}
                  onDraggingChange={handleCustomColorDraggingChange}
                  onApplyColor={(color) => onPatch({ backgroundColor: color })}
                  onCommitCustomColor={handleCommitCustomColor}
                  onDeleteColor={handleDeleteCustomColor}
                />
              </>
            ) : (
              <CustomColorSection
                customColors={customColors}
                activeColor={currentColor}
                columns={9}
                swatchSize="md"
                swatchShape="rounded"
                showOpacity={false}
                openUpward={openUpward}
                isPickerOpen={customColorPickerOpen}
                onPickerOpenChange={handleCustomColorPickerOpenChange}
                onDraggingChange={handleCustomColorDraggingChange}
                onApplyColor={(color) => onPatch({ color })}
                onCommitCustomColor={handleCommitCustomColor}
                onDeleteColor={handleDeleteCustomColor}
              />
            )}
          </div>
        )}
      </div>
    );
  };

  // 通用文本格式下拉面板（普通/有序/无序/引用 + 局部加粗/删除线/下划线/斜体/链接 + 对齐）
  const renderTextFormatDropdown = (target: RichTextTarget) => {
    const formatOpen = openMenu === 'textFormat';
    const baseStyle = {
      bold: target.fontWeight === 'bold',
      italic: Boolean(target.italic),
      underline: Boolean(target.underline),
      strikethrough: Boolean(target.strikethrough),
    };
    const hasPartialSelection = Boolean(
      activeTextSelection && activeTextSelection.end > activeTextSelection.start
    );
    const isBold = hasPartialSelection
      ? isInlineStyleActiveInRange(
          target.text.length,
          baseStyle,
          target.inlineStyles,
          activeTextSelection!.start,
          activeTextSelection!.end,
          'bold'
        )
      : baseStyle.bold;
    const isItalic = hasPartialSelection
      ? isInlineStyleActiveInRange(
          target.text.length,
          baseStyle,
          target.inlineStyles,
          activeTextSelection!.start,
          activeTextSelection!.end,
          'italic'
        )
      : baseStyle.italic;
    const isUnderline = hasPartialSelection
      ? isInlineStyleActiveInRange(
          target.text.length,
          baseStyle,
          target.inlineStyles,
          activeTextSelection!.start,
          activeTextSelection!.end,
          'underline'
        )
      : baseStyle.underline;
    const isStrike = hasPartialSelection
      ? isInlineStyleActiveInRange(
          target.text.length,
          baseStyle,
          target.inlineStyles,
          activeTextSelection!.start,
          activeTextSelection!.end,
          'strikethrough'
        )
      : baseStyle.strikethrough;
    const hasLink = Boolean(target.linkUrl);

    const lines = target.text.split('\n');
    const rangeStart = activeTextLineRange
      ? Math.max(0, Math.min(lines.length - 1, activeTextLineRange.startLine))
      : 0;
    const rangeEnd = activeTextLineRange
      ? Math.max(rangeStart, Math.min(lines.length - 1, activeTextLineRange.endLine))
      : lines.length - 1;
    const targetSlice = lines.slice(rangeStart, rangeEnd + 1);
    const nonEmpty = targetSlice.filter((l) => l.trim().length > 0);
    const isOrdered = nonEmpty.length > 0 && nonEmpty.every((l) => /^\s*\d+\.\s/.test(l));
    const isUnordered = nonEmpty.length > 0 && nonEmpty.every((l) => /^\s*[•\-*]\s/.test(l));
    const isQuote = target.blockType === 'quote';
    const isPlain = !isOrdered && !isUnordered && !isQuote;

    const stripPrefixes = (line: string) =>
      line
        .replace(/^\s*\d+\.\s+/, '')
        .replace(/^\s*[•\-*]\s+/, '')
        .replace(/^\s*>\s+/, '');

    const applyBlockMode = (mode: 'plain' | 'ordered' | 'unordered' | 'quote') => {
      if (mode === 'quote') {
        target.onPatch({
          blockType: isQuote ? 'plain' : 'quote',
        });
        return;
      }
      const allLines = target.text.split('\n');
      const sIdx = activeTextLineRange
        ? Math.max(0, Math.min(allLines.length - 1, activeTextLineRange.startLine))
        : 0;
      const eIdx = activeTextLineRange
        ? Math.max(sIdx, Math.min(allLines.length - 1, activeTextLineRange.endLine))
        : allLines.length - 1;

      let nextOrdNum = 1;
      if (mode === 'ordered' && sIdx > 0) {
        const prevMatch = allLines[sIdx - 1]!.match(/^\s*(\d+)\.\s/);
        if (prevMatch) nextOrdNum = Number(prevMatch[1]) + 1;
      }

      for (let i = sIdx; i <= eIdx; i += 1) {
        const clean = stripPrefixes(allLines[i]!);
        if (mode === 'plain') {
          allLines[i] = clean;
        } else if (mode === 'ordered') {
          if (isOrdered) {
            allLines[i] = clean;
          } else if (clean.trim() || sIdx === eIdx) {
            allLines[i] = `${nextOrdNum++}. ${clean}`;
          } else {
            allLines[i] = clean;
          }
        } else {
          if (isUnordered) {
            allLines[i] = clean;
          } else if (clean.trim() || sIdx === eIdx) {
            allLines[i] = `• ${clean}`;
          } else {
            allLines[i] = clean;
          }
        }
      }

      if (mode === 'ordered') {
        let renum = isOrdered ? 1 : nextOrdNum;
        for (let i = eIdx + 1; i < allLines.length; i += 1) {
          const m = allLines[i]!.match(/^(\s*)(\d+)(\.\s.*)$/);
          if (!m) break;
          allLines[i] = `${m[1]}${renum}${m[3]}`;
          renum += 1;
        }
      }

      const nextText = allLines.join('\n');
      const remappedRuns = target.inlineStyles
        ? remapInlineStylesByLines(target.text, nextText, target.inlineStyles)
        : undefined;
      target.onPatch(
        mode === 'plain'
          ? { text: nextText, blockType: 'plain', inlineStyles: remappedRuns }
          : { text: nextText, inlineStyles: remappedRuns }
      );
    };

    return (
      <div
        className="relative"
        onMouseEnter={() => openMenuByHover('textFormat')}
        onMouseLeave={scheduleCloseMenu}
      >
        <button
          type="button"
          title={t('toolbar.textFormat')}
          onClick={() => toggleMenu('textFormat')}
          className={getTriggerBtnCls(formatOpen)}
        >
          <svg
            viewBox="0 0 20 16"
            className="h-4 w-5 text-[var(--fg-primary)]"
            fill="none"
            stroke="currentColor"
            strokeWidth="1.6"
            strokeLinecap="round"
            strokeLinejoin="round"
            aria-hidden="true"
          >
            <path d="M2 13 L5.5 3 L9 13" />
            <path d="M3.2 9.8 L7.8 9.8" />
            <path d="M12 4 H18" />
            <path d="M12 8 H16.5" />
            <path d="M12 12 H18" />
          </svg>
          {renderChevron(formatOpen)}
        </button>
        {formatOpen && (
          <div className={`${popoverBaseCls} left-0 w-[212px] p-2`}>
            {/* 第一排：普通文本 / 有序列表 / 无序列表 / 引用 */}
            <div className="mb-1.5 grid grid-cols-4 gap-1 rounded-lg bg-[var(--bg-muted)]/70 p-1">
              <button
                type="button"
                title={t('toolbar.normalText')}
                onClick={() => applyBlockMode('plain')}
                className={`flex h-8 items-center justify-center rounded-md transition-colors cursor-pointer ${
                  isPlain
                    ? 'bg-[var(--accent-soft)] text-[var(--accent)]'
                    : 'text-[var(--fg-primary)] hover:bg-[var(--bg-hover)]'
                }`}
              >
                <Type className="h-4 w-4" />
              </button>
              <button
                type="button"
                title={t('toolbar.orderedList')}
                onClick={() => applyBlockMode('ordered')}
                className={`flex h-8 items-center justify-center rounded-md transition-colors cursor-pointer ${
                  isOrdered
                    ? 'bg-[var(--accent-soft)] text-[var(--accent)]'
                    : 'text-[var(--fg-primary)] hover:bg-[var(--bg-hover)]'
                }`}
              >
                <ListOrdered className="h-4 w-4" />
              </button>
              <button
                type="button"
                title={t('toolbar.unorderedList')}
                onClick={() => applyBlockMode('unordered')}
                className={`flex h-8 items-center justify-center rounded-md transition-colors cursor-pointer ${
                  isUnordered
                    ? 'bg-[var(--accent-soft)] text-[var(--accent)]'
                    : 'text-[var(--fg-primary)] hover:bg-[var(--bg-hover)]'
                }`}
              >
                <List className="h-4 w-4" />
              </button>
              <button
                type="button"
                title={t('toolbar.quote')}
                onClick={() => applyBlockMode('quote')}
                className={`flex h-8 items-center justify-center rounded-md transition-colors cursor-pointer ${
                  isQuote
                    ? 'bg-[var(--accent-soft)] text-[var(--accent)]'
                    : 'text-[var(--fg-primary)] hover:bg-[var(--bg-hover)]'
                }`}
              >
                <Quote className="h-4 w-4" />
              </button>
            </div>

            {/* 第二排：加粗 / 删除线 / 下划线 / 斜体 / 超链接 */}
            <div className="grid grid-cols-5 gap-1 rounded-lg bg-[var(--bg-muted)]/70 p-1">
              <button
                type="button"
                title={t('toolbar.bold')}
                onClick={() => {
                  if (hasPartialSelection && onToggleInlineTextStyle) {
                    onToggleInlineTextStyle('bold');
                  } else {
                    target.onPatch({
                      fontWeight: isBold ? 'normal' : 'bold',
                      inlineStyles: stripInlineStyleAttr(target.inlineStyles, 'bold'),
                    });
                  }
                }}
                className={`flex h-8 items-center justify-center rounded-md transition-colors cursor-pointer ${
                  isBold
                    ? 'bg-[var(--accent-soft)] text-[var(--accent)]'
                    : 'text-[var(--fg-primary)] hover:bg-[var(--bg-hover)]'
                }`}
              >
                <Bold className="h-4 w-4" />
              </button>
              <button
                type="button"
                title={t('toolbar.strikethrough')}
                onClick={() => {
                  if (hasPartialSelection && onToggleInlineTextStyle) {
                    onToggleInlineTextStyle('strikethrough');
                  } else {
                    target.onPatch({
                      strikethrough: !isStrike,
                      inlineStyles: stripInlineStyleAttr(target.inlineStyles, 'strikethrough'),
                    });
                  }
                }}
                className={`flex h-8 items-center justify-center rounded-md transition-colors cursor-pointer ${
                  isStrike
                    ? 'bg-[var(--accent-soft)] text-[var(--accent)]'
                    : 'text-[var(--fg-primary)] hover:bg-[var(--bg-hover)]'
                }`}
              >
                <Strikethrough className="h-4 w-4" />
              </button>
              <button
                type="button"
                title={t('toolbar.underline')}
                onClick={() => {
                  if (hasPartialSelection && onToggleInlineTextStyle) {
                    onToggleInlineTextStyle('underline');
                  } else {
                    target.onPatch({
                      underline: !isUnderline,
                      inlineStyles: stripInlineStyleAttr(target.inlineStyles, 'underline'),
                    });
                  }
                }}
                className={`flex h-8 items-center justify-center rounded-md transition-colors cursor-pointer ${
                  isUnderline
                    ? 'bg-[var(--accent-soft)] text-[var(--accent)]'
                    : 'text-[var(--fg-primary)] hover:bg-[var(--bg-hover)]'
                }`}
              >
                <Underline className="h-4 w-4" />
              </button>
              <button
                type="button"
                title={t('toolbar.italic')}
                onClick={() => {
                  if (hasPartialSelection && onToggleInlineTextStyle) {
                    onToggleInlineTextStyle('italic');
                  } else {
                    target.onPatch({
                      italic: !isItalic,
                      inlineStyles: stripInlineStyleAttr(target.inlineStyles, 'italic'),
                    });
                  }
                }}
                className={`flex h-8 items-center justify-center rounded-md transition-colors cursor-pointer ${
                  isItalic
                    ? 'bg-[var(--accent-soft)] text-[var(--accent)]'
                    : 'text-[var(--fg-primary)] hover:bg-[var(--bg-hover)]'
                }`}
              >
                <Italic className="h-4 w-4" />
              </button>
              <div className="group/linkbtn relative">
                <button
                  type="button"
                  aria-label={t('toolbar.linkShortcut')}
                  onClick={() => {
                    setLinkDraftUrl(target.linkUrl ?? '');
                    setLinkDraftOpen(true);
                    setOpenMenu(null);
                  }}
                  className={`flex h-8 w-full items-center justify-center rounded-md transition-colors cursor-pointer ${
                    hasLink || linkDraftOpen
                      ? 'bg-[var(--accent-soft)] text-[var(--accent)]'
                      : 'text-[var(--fg-primary)] hover:bg-[var(--bg-hover)]'
                  }`}
                >
                  <Link2 className="h-4 w-4" />
                </button>
                <div className="pointer-events-none invisible absolute bottom-full left-1/2 z-50 mb-2 -translate-x-1/2 whitespace-nowrap rounded-lg bg-[#1E2430] px-2.5 py-1.5 text-[11px] font-medium text-white opacity-0 shadow-lg transition-opacity duration-150 group-hover/linkbtn:visible group-hover/linkbtn:opacity-100">
                  <span>{t('common.link')}</span>
                  <span className="ml-1.5 rounded bg-white/15 px-1.5 py-0.5 text-[10px] text-white/90">
                    Ctrl + K
                  </span>
                </div>
              </div>
            </div>

            <div className="my-2 h-px bg-[var(--border-subtle)]" />

            {/* 第三排：左对齐 / 居中对齐 / 右对齐 */}
            <div className="grid grid-cols-3 gap-1 rounded-lg bg-[var(--bg-muted)]/70 p-1">
              {(
                [
                  { id: 'left', icon: AlignLeft, label: t('toolbar.alignLeft') },
                  { id: 'center', icon: AlignCenter, label: t('toolbar.alignCenter') },
                  { id: 'right', icon: AlignRight, label: t('toolbar.alignRight') },
                ] as const
              ).map((item) => {
                const Icon = item.icon;
                const active = target.align === item.id;
                return (
                  <button
                    key={item.id}
                    type="button"
                    title={item.label}
                    onClick={() => target.onPatch({ align: item.id })}
                    className={`flex h-8 items-center justify-center rounded-md transition-colors cursor-pointer ${
                      active
                        ? 'bg-[var(--accent-soft)] text-[var(--accent)]'
                        : 'text-[var(--fg-primary)] hover:bg-[var(--bg-hover)]'
                    }`}
                  >
                    <Icon className="h-4 w-4" />
                  </button>
                );
              })}
            </div>
          </div>
        )}
      </div>
    );
  };

  // 通用“更多操作”二级菜单（层级、成组/解组、转文档、复制、锁定、删除）
  const renderMoreMenu = () => {
    const isOpen = openMenu === 'more';
    const canConvertToDoc =
      Boolean(onConvertToDoc) &&
      Boolean(single) &&
      (single?.type === 'sticky' || single?.type === 'text');
    const canRotate =
      Boolean(onRotate90) &&
      selectedElements.some(
        (el) =>
          !el.locked &&
          el.type !== 'connector' &&
          el.type !== 'section' &&
          el.type !== 'mindmap'
      );
    const rotateHintSideCls = posLeft < 240 ? 'left-full ml-2' : 'right-full mr-2';

    return (
      <div
        className="relative"
        onMouseEnter={() => openMenuByHover('more')}
        onMouseLeave={scheduleCloseMenu}
      >
        <button
          type="button"
          title={t('common.moreActions')}
          aria-label={t('common.moreActions')}
          onClick={() => toggleMenu('more')}
          className={getTriggerBtnCls(isOpen)}
        >
          <MoreHorizontal className="h-4 w-4" />
        </button>
        {isOpen && (
          <div className={`${popoverBaseCls} right-0 min-w-[184px]`}>
            {canConvertToDoc && (
              <>
                <button
                  type="button"
                  onClick={() => {
                    setOpenMenu(null);
                    onConvertToDoc?.();
                  }}
                  className={selectionMenuItemCls}
                >
                  <FilePlus2 className="h-4 w-4 shrink-0 text-[var(--fg-muted)]" />
                  <span className="truncate">{t('toolbar.convertToLinkedDoc')}</span>
                </button>
                <div className="my-1 h-px bg-[var(--border-subtle)]" />
              </>
            )}

            {canRotate && (
              <>
                <div className="group/rotate relative">
                  <button
                    type="button"
                    onClick={() => {
                      onRotate90?.();
                      setOpenMenu(null);
                    }}
                    className={selectionMenuItemCls}
                  >
                    <RotateCw className="h-4 w-4 shrink-0 text-[var(--fg-muted)]" />
                    <span className="truncate">{t('toolbar.rotate')}</span>
                    <span className="ml-auto shrink-0 text-[11px] text-[var(--fg-muted)]">90°</span>
                  </button>
                  <div
                    className={`pointer-events-none invisible absolute ${rotateHintSideCls} top-1/2 z-50 w-[216px] -translate-y-1/2 rounded-lg border border-[var(--border-default)] bg-[var(--bg-elevated)] px-2.5 py-2 text-[11px] leading-[1.45] text-[var(--fg-secondary)] opacity-0 shadow-[var(--shadow-lg)] transition-opacity duration-150 group-hover/rotate:visible group-hover/rotate:opacity-100`}
                  >
                    {t('toolbar.rotateHint')}
                  </div>
                </div>
                <div className="my-1 h-px bg-[var(--border-subtle)]" />
              </>
            )}

            <button
              type="button"
              onClick={() => {
                onReorderZ('front');
                setOpenMenu(null);
              }}
              className={selectionMenuItemCls}
            >
              <BringToFront className="h-4 w-4 shrink-0 text-[var(--fg-muted)]" />
              <span className="truncate">{t('toolbar.bringToFront')}</span>
            </button>
            <button
              type="button"
              onClick={() => {
                onReorderZ('forward');
                setOpenMenu(null);
              }}
              className={selectionMenuItemCls}
            >
              <ArrowUp className="h-4 w-4 shrink-0 text-[var(--fg-muted)]" />
              <span className="truncate">{t('toolbar.bringForward')}</span>
            </button>
            <button
              type="button"
              onClick={() => {
                onReorderZ('backward');
                setOpenMenu(null);
              }}
              className={selectionMenuItemCls}
            >
              <ArrowDown className="h-4 w-4 shrink-0 text-[var(--fg-muted)]" />
              <span className="truncate">{t('toolbar.sendBackward')}</span>
            </button>
            <button
              type="button"
              onClick={() => {
                onReorderZ('back');
                setOpenMenu(null);
              }}
              className={selectionMenuItemCls}
            >
              <SendToBack className="h-4 w-4 shrink-0 text-[var(--fg-muted)]" />
              <span className="truncate">{t('toolbar.sendToBack')}</span>
            </button>

            <div className="my-1 h-px bg-[var(--border-subtle)]" />

            {isMulti && (
              <button
                type="button"
                onClick={() => {
                  onGroup();
                  setOpenMenu(null);
                }}
                className={selectionMenuItemCls}
              >
                <GroupIcon className="h-4 w-4 shrink-0 text-[var(--fg-muted)]" />
                <span className="truncate">{t('common.group')}</span>
              </button>
            )}
            {hasGroup && (
              <button
                type="button"
                onClick={() => {
                  onUngroup();
                  setOpenMenu(null);
                }}
                className={selectionMenuItemCls}
              >
                <Ungroup className="h-4 w-4 shrink-0 text-[var(--fg-muted)]" />
                <span className="truncate">{t('common.ungroup')}</span>
              </button>
            )}
            <button
              type="button"
              onClick={() => {
                onDuplicate();
                setOpenMenu(null);
              }}
              className={selectionMenuItemCls}
            >
              <CopyPlus className="h-4 w-4 shrink-0 text-[var(--fg-muted)]" />
              <span className="min-w-0 flex-1 truncate">{t('common.duplicate')}</span>
              <span className="shrink-0 whitespace-nowrap text-[11px] text-[var(--fg-muted)]">Ctrl+D</span>
            </button>
            <button
              type="button"
              onClick={() => {
                onToggleLock();
                setOpenMenu(null);
              }}
              className={selectionMenuItemCls}
            >
              <Lock className="h-4 w-4 shrink-0 text-[var(--fg-muted)]" />
              <span className="truncate">{t('common.lock')}</span>
            </button>

            <div className="my-1 h-px bg-[var(--border-subtle)]" />

            <button
              type="button"
              onClick={() => {
                setOpenMenu(null);
                onDelete();
              }}
              className="flex w-full items-center gap-2 rounded-lg px-2.5 py-1.5 text-left text-[length:var(--text-sm)] text-[var(--danger)] transition-colors hover:bg-[var(--danger-soft)] cursor-pointer whitespace-nowrap"
            >
              <Trash2 className="h-4 w-4 shrink-0" />
              <span className="min-w-0 flex-1 truncate">{t('common.delete')}</span>
              <span className="shrink-0 whitespace-nowrap text-[11px] opacity-75">Del</span>
            </button>
          </div>
        )}
      </div>
    );
  };

  return (
    <>
    <div
      ref={barRef}
      onMouseDown={(e) => {
        if (!(e.target instanceof HTMLInputElement)) {
          e.preventDefault();
        }
        e.stopPropagation();
      }}
      onContextMenu={(e) => e.stopPropagation()}
      style={{ left: posLeft, top: posTop }}
      className="absolute z-40 flex max-w-[calc(100%-16px)] flex-wrap items-center gap-1 rounded-xl border border-[var(--border-default)] bg-[var(--bg-elevated)] p-1.5 font-[family-name:var(--font-ui)] text-[var(--fg-primary)] shadow-[var(--shadow-lg)]"
    >
      {/* 锁定态只显示解锁按钮，防止误编辑 */}
      {allLocked ? (
        <button
          type="button"
          onClick={onToggleLock}
          title={t('toolbar.unlockElement')}
          className="flex h-8 items-center gap-1.5 rounded-lg px-2.5 text-[length:var(--text-sm)] font-medium text-[var(--fg-primary)] transition-colors hover:bg-[var(--bg-hover)] cursor-pointer whitespace-nowrap"
        >
          <Unlock className="h-4 w-4 shrink-0 text-[var(--fg-secondary)]" />
          <span>{t('toolbar.lockedClickToUnlock')}</span>
        </button>
      ) : (
        <>
          {/* 文本元素：文字与背景颜色 / 可输入字号 / 文本格式（块类型 + 行内样式与链接 + 对齐） */}
          {single?.type === 'text' && richTextTarget && (
            <>
              {renderTextColorDropdown(richTextTarget.color, richTextTarget.backgroundColor, true)}
              {renderFontSizeDropdown(richTextTarget.fontSize)}
              <div className={dividerCls} />
              {renderTextFormatDropdown(richTextTarget)}
              <div className={dividerCls} />
            </>
          )}

          {/* 便签元素：背景色 / 文字颜色 / 字号 */}
          {single?.type === 'sticky' && (() => {
            const el = single as BoardStickyElement;
            const fillOpen = openMenu === 'fill';
            return (
              <>
                <div
                  className="relative"
                  onMouseEnter={() => openMenuByHover('fill')}
                  onMouseLeave={scheduleCloseMenu}
                >
                  <button
                    type="button"
                    title={t('toolbar.stickyBgColor')}
                    onClick={() => toggleMenu('fill')}
                    className={getTriggerBtnCls(fillOpen)}
                  >
                    <span
                      className="h-4 w-4 rounded-full border border-black/15"
                      style={{ backgroundColor: el.fill }}
                    />
                    {renderChevron(fillOpen)}
                  </button>
                  {fillOpen && (
                    <div className={`${popoverBaseCls} left-0 w-[184px] p-2.5`}>
                      <div className="mb-1.5 px-0.5 text-[11px] font-medium text-[var(--fg-secondary)]">
                        {t('toolbar.stickyColor')}
                      </div>
                      <div className="grid grid-cols-6 gap-1.5">
                        {STICKY_PRESETS.map((p) => (
                          <button
                            key={p.fill}
                            type="button"
                            title={p.name}
                            onClick={() => {
                              onUpdateElements({ fill: p.fill, color: p.color });
                            }}
                            className={`h-5 w-5 rounded-full border transition-transform hover:scale-110 cursor-pointer ${
                              el.fill === p.fill
                                ? 'ring-2 ring-[var(--selection-accent)] ring-offset-1 ring-offset-[var(--bg-elevated)] border-transparent'
                                : 'border-black/15'
                            }`}
                            style={{ backgroundColor: p.fill }}
                          />
                        ))}
                      </div>
                      <CustomColorSection
                        customColors={customColors}
                        activeColor={el.fill}
                        columns={6}
                        openUpward={openUpward}
                        isPickerOpen={customColorPickerOpen}
                        onPickerOpenChange={handleCustomColorPickerOpenChange}
                        onDraggingChange={handleCustomColorDraggingChange}
                        onApplyColor={(color) => {
                          onUpdateElements({ fill: color });
                        }}
                        onCommitCustomColor={handleCommitCustomColor}
                        onDeleteColor={handleDeleteCustomColor}
                      />
                    </div>
                  )}
                </div>
                <div className={dividerCls} />
                {renderTextColorDropdown(el.color, el.backgroundColor, true)}
                {renderFontSizeDropdown(el.fontSize)}
                <div className={dividerCls} />
                {richTextTarget && renderTextFormatDropdown(richTextTarget)}
                <div className={dividerCls} />
              </>
            );
          })()}

          {/* 形状元素：形状切换 | 填充色 边框样式 | 文字颜色 字号 */}
          {single?.type === 'shape' && (() => {
            const el = single as BoardShapeElement;
            const isDashed = Array.isArray(el.dash) && el.dash.length > 0;
            const shapeOpen = openMenu === 'shape';
            const fillOpen = openMenu === 'fill';
            const strokeOpen = openMenu === 'stroke';
            const activeShapeItem = getShapeDefinition(el.shape);

            return (
              <>
                {/* 形状切换二级菜单 */}
                <div
                  className="relative"
                  onMouseEnter={() => openMenuByHover('shape')}
                  onMouseLeave={scheduleCloseMenu}
                >
                  <button
                    type="button"
                    title={t('toolbar.shapeLabel', { label: activeShapeItem.label })}
                    onClick={() => toggleMenu('shape')}
                    className={getTriggerBtnCls(shapeOpen)}
                  >
                    <ShapeGlyph
                      variant={activeShapeItem.id}
                      className="h-4 w-4 text-[var(--fg-primary)]"
                    />
                    {renderChevron(shapeOpen)}
                  </button>
                  {shapeOpen && (
                    <div className={`${popoverBaseCls} left-0 overflow-hidden p-0`}>
                      <div className="border-b border-[var(--border-subtle)] px-3 py-2 text-[11px] font-medium text-[var(--fg-muted)]">
                        {t('toolbar.switchShape')}
                      </div>
                      <ShapeGridPicker
                        activeVariant={el.shape}
                        onSelect={(variant) => {
                          onUpdateElements({ shape: variant });
                          setOpenMenu(null);
                        }}
                      />
                    </div>
                  )}
                </div>

                <div className={dividerCls} />

                {/* 填充色二级菜单 */}
                <div
                  className="relative"
                  onMouseEnter={() => openMenuByHover('fill')}
                  onMouseLeave={scheduleCloseMenu}
                >
                  <button
                    type="button"
                    title={t('toolbar.fillColor')}
                    onClick={() => toggleMenu('fill')}
                    className={getTriggerBtnCls(fillOpen)}
                  >
                    <span
                      className="h-4 w-4 rounded-full border border-black/15"
                      style={{
                        backgroundColor: el.fill === 'transparent' ? 'transparent' : el.fill,
                        backgroundImage:
                          el.fill === 'transparent'
                            ? 'linear-gradient(135deg, transparent 43%, #ef4444 43%, #ef4444 57%, transparent 57%)'
                            : undefined,
                      }}
                    />
                    {renderChevron(fillOpen)}
                  </button>
                  {fillOpen && (
                    <div className={`${popoverBaseCls} left-0 w-[196px] p-2.5`}>
                      <div className="mb-1.5 px-0.5 text-[11px] font-medium text-[var(--fg-secondary)]">
                        {t('toolbar.fillColor')}
                      </div>
                      <div className="grid grid-cols-7 gap-1.5">
                        {SHAPE_PRESETS.map((p) => (
                          <button
                            key={`${p.fill}-${p.stroke}`}
                            type="button"
                            title={p.name}
                            onClick={() => {
                              onUpdateElements({ fill: p.fill, stroke: p.stroke });
                            }}
                            className={`h-5 w-5 rounded-full border transition-transform hover:scale-110 cursor-pointer ${
                              el.fill === p.fill
                                ? 'ring-2 ring-[var(--selection-accent)] ring-offset-1 ring-offset-[var(--bg-elevated)]'
                                : ''
                            }`}
                            style={{
                              backgroundColor: p.fill === 'transparent' ? 'transparent' : p.fill,
                              borderColor: p.stroke,
                              backgroundImage:
                                p.fill === 'transparent'
                                  ? 'linear-gradient(135deg, transparent 43%, #ef4444 43%, #ef4444 57%, transparent 57%)'
                                  : undefined,
                            }}
                          />
                        ))}
                      </div>
                      <CustomColorSection
                        customColors={customColors}
                        activeColor={el.fill === 'transparent' ? undefined : el.fill}
                        columns={7}
                        openUpward={openUpward}
                        isPickerOpen={customColorPickerOpen}
                        onPickerOpenChange={handleCustomColorPickerOpenChange}
                        onDraggingChange={handleCustomColorDraggingChange}
                        onApplyColor={(color) => {
                          onUpdateElements({ fill: color });
                        }}
                        onCommitCustomColor={handleCommitCustomColor}
                        onDeleteColor={handleDeleteCustomColor}
                      />
                    </div>
                  )}
                </div>

                {/* 边框颜色 + 线条样式（拆分为两个独立菜单） */}
                {renderBorderColorDropdown({
                  title: t('toolbar.borderColor'),
                  currentColor: el.stroke,
                  isNoBorder: el.strokeWidth <= 0,
                  onSelectColor: (color) =>
                    onUpdateElements({
                      stroke: color,
                      strokeWidth: el.strokeWidth > 0 ? el.strokeWidth : 1.5,
                    }),
                  onSelectNone: () => onUpdateElements({ strokeWidth: 0, dash: undefined }),
                })}
                {renderStrokeStyleDropdown({
                  title: t('toolbar.lineStyle'),
                  currentWidth: el.strokeWidth,
                  currentDash: el.dash,
                  widths: [
                    { width: 1, dotPx: 6, label: t('toolbar.strokeThin') },
                    { width: 1.5, dotPx: 8, label: t('toolbar.strokeRegular') },
                    { width: 2.5, dotPx: 10, label: t('toolbar.strokeThick') },
                    { width: 4, dotPx: 12, label: t('toolbar.strokeExtraThick') },
                  ],
                  onSetNone: () => onUpdateElements({ strokeWidth: 0, dash: undefined }),
                  onSetDash: (dash) =>
                    onUpdateElements({
                      dash,
                      strokeWidth: el.strokeWidth > 0 ? el.strokeWidth : 1.5,
                    }),
                  onSetWidth: (width) => onUpdateElements({ strokeWidth: width }),
                })}

                <div className={dividerCls} />

                {/* 文字颜色、字号与文本格式 */}
                {renderTextColorDropdown(el.color, el.backgroundColor, true)}
                {renderFontSizeDropdown(el.fontSize)}
                <div className={dividerCls} />
                {richTextTarget && renderTextFormatDropdown(richTextTarget)}
                <div className={dividerCls} />
              </>
            );
          })()}

          {/* 连线元素：起点箭头 / 交换方向 / 终点箭头 | 线条颜色 / 线条样式 / 路由 | +T（有文字后切换为文字编辑菜单） */}
          {single?.type === 'connector' && (() => {
            const el = single as BoardConnectorElement;
            const routingOpen = openMenu === 'routing';
            const startArrowOpen = openMenu === 'startArrow';
            const endArrowOpen = openMenu === 'endArrow';
            const routingLabel =
              el.routing === 'orthogonal'
                ? t('toolbar.routingOrthogonalShort')
                : el.routing === 'curve'
                  ? t('toolbar.routingCurve')
                  : t('toolbar.routingStraight');
            const hasConnectorLabel = Boolean(el.label?.trim()) || isEditingText;
            const labelColor = el.labelColor ?? '#1E293B';
            const labelFontSize = el.labelFontSize ?? 12;

            return (
              <>
                {/* 起点箭头样式 */}
                <div
                  className="relative"
                  onMouseEnter={() => openMenuByHover('startArrow')}
                  onMouseLeave={scheduleCloseMenu}
                >
                  <button
                    type="button"
                    title={t('toolbar.startHeadStyle')}
                    onClick={() => toggleMenu('startArrow')}
                    className={getTriggerBtnCls(startArrowOpen)}
                  >
                    {renderArrowHeadGlyph(el.startArrow, 'start')}
                    {renderChevron(startArrowOpen)}
                  </button>
                  {startArrowOpen && (
                    <div className={`${popoverBaseCls} left-0 w-[184px] p-2`}>
                      <div className="mb-1.5 px-0.5 text-[11px] font-medium text-[var(--fg-secondary)]">
                        {t('toolbar.startHeadStyle')}
                      </div>
                      <div className="grid grid-cols-3 gap-1">
                        {CONNECTOR_ARROW_HEAD_OPTIONS.map((opt) => {
                          const active = el.startArrow === opt.id;
                          return (
                            <button
                              key={opt.id}
                              type="button"
                              title={opt.label}
                              onClick={() => onUpdateElements({ startArrow: opt.id })}
                              className={`flex h-8 items-center justify-center rounded-md transition-colors cursor-pointer ${
                                active
                                  ? 'bg-[var(--accent-soft)] text-[var(--accent)]'
                                  : 'text-[var(--fg-primary)] hover:bg-[var(--bg-hover)]'
                              }`}
                            >
                              {renderArrowHeadGlyph(opt.id, 'start')}
                            </button>
                          );
                        })}
                      </div>
                    </div>
                  )}
                </div>

                {/* 交换起点与终点样式 */}
                <button
                  type="button"
                  title={t('toolbar.swapEndpoints')}
                  onClick={() =>
                    onUpdateElements({
                      startArrow: el.endArrow,
                      endArrow: el.startArrow,
                    })
                  }
                  className={iconBtnCls}
                >
                  <svg width="16" height="16" viewBox="0 0 18 18" fill="none" aria-hidden="true">
                    <path
                      d="M4.5 7.5A4.8 4.8 0 0 1 13 5.2M13 5.2V2.8M13 5.2H10.6"
                      stroke="currentColor"
                      strokeWidth="1.5"
                      strokeLinecap="round"
                      strokeLinejoin="round"
                    />
                    <path
                      d="M13.5 10.5A4.8 4.8 0 0 1 5 12.8M5 12.8V15.2M5 12.8H7.4"
                      stroke="currentColor"
                      strokeWidth="1.5"
                      strokeLinecap="round"
                      strokeLinejoin="round"
                    />
                  </svg>
                </button>

                {/* 终点箭头样式 */}
                <div
                  className="relative"
                  onMouseEnter={() => openMenuByHover('endArrow')}
                  onMouseLeave={scheduleCloseMenu}
                >
                  <button
                    type="button"
                    title={t('toolbar.endHeadStyle')}
                    onClick={() => toggleMenu('endArrow')}
                    className={getTriggerBtnCls(endArrowOpen)}
                  >
                    {renderArrowHeadGlyph(el.endArrow, 'end')}
                    {renderChevron(endArrowOpen)}
                  </button>
                  {endArrowOpen && (
                    <div className={`${popoverBaseCls} left-0 w-[184px] p-2`}>
                      <div className="mb-1.5 px-0.5 text-[11px] font-medium text-[var(--fg-secondary)]">
                        {t('toolbar.endHeadStyle')}
                      </div>
                      <div className="grid grid-cols-3 gap-1">
                        {CONNECTOR_ARROW_HEAD_OPTIONS.map((opt) => {
                          const active = el.endArrow === opt.id;
                          return (
                            <button
                              key={opt.id}
                              type="button"
                              title={opt.label}
                              onClick={() => onUpdateElements({ endArrow: opt.id })}
                              className={`flex h-8 items-center justify-center rounded-md transition-colors cursor-pointer ${
                                active
                                  ? 'bg-[var(--accent-soft)] text-[var(--accent)]'
                                  : 'text-[var(--fg-primary)] hover:bg-[var(--bg-hover)]'
                              }`}
                            >
                              {renderArrowHeadGlyph(opt.id, 'end')}
                            </button>
                          );
                        })}
                      </div>
                    </div>
                  )}
                </div>

                <div className={dividerCls} />

                {/* 线条颜色 + 线条样式（内含直线/折线/曲线类型、实线/虚线/点线、粗细） */}
                {renderBorderColorDropdown({
                  title: t('toolbar.lineColor'),
                  currentColor: el.stroke,
                  isNoBorder: false,
                  allowNone: false,
                  onSelectColor: (color) => onUpdateElements({ stroke: color }),
                })}
                {renderStrokeStyleDropdown({
                  title: t('toolbar.lineStyle'),
                  currentWidth: el.strokeWidth,
                  currentDash: el.dash,
                  allowNone: false,
                  routing: el.routing,
                  onSetRouting: (routing) => onUpdateElements({ routing }),
                  widths: [
                    { width: 1.5, dotPx: 6, label: t('toolbar.strokeThin') },
                    { width: 2, dotPx: 8, label: t('toolbar.strokeRegular') },
                    { width: 3, dotPx: 10, label: t('toolbar.strokeThick') },
                    { width: 4, dotPx: 12, label: t('toolbar.strokeExtraThick') },
                  ],
                  onSetDash: (dash) => onUpdateElements({ dash }),
                  onSetWidth: (width) => onUpdateElements({ strokeWidth: width }),
                })}

                <div className={dividerCls} />

                {/* 未添加连线说明时显示 +T 按钮；已有文字后自动切换为统一的文本样式菜单 */}
                {!hasConnectorLabel ? (
                  <button
                    type="button"
                    title={t('toolbar.addConnectorLabel')}
                    onClick={() => onEditConnectorLabel?.()}
                    className={iconBtnCls}
                  >
                    <svg width="17" height="17" viewBox="0 0 18 18" fill="none" aria-hidden="true">
                      <path
                        d="M3.5 11.5H7.5M5.5 9.5V13.5"
                        stroke="currentColor"
                        strokeWidth="1.6"
                        strokeLinecap="round"
                      />
                      <path
                        d="M8 5H15.5M11.75 5V14"
                        stroke="currentColor"
                        strokeWidth="1.6"
                        strokeLinecap="round"
                      />
                    </svg>
                  </button>
                ) : (
                  <>
                    {/* 文本方向切换：水平 / 跟随线条方向 */}
                    <button
                      type="button"
                      title={
                        el.labelOrientation === 'aligned'
                          ? t('toolbar.labelFollowLine')
                          : t('toolbar.labelHorizontal')
                      }
                      onClick={() =>
                        onUpdateElements({
                          labelOrientation:
                            el.labelOrientation === 'aligned' ? 'horizontal' : 'aligned',
                        })
                      }
                      className={el.labelOrientation === 'aligned' ? activeIconBtnCls : iconBtnCls}
                    >
                      {el.labelOrientation === 'aligned' ? (
                        <svg width="18" height="18" viewBox="0 0 20 20" fill="none" aria-hidden="true">
                          <path
                            d="M4.5 16.5 C 8 15, 9.5 12, 11 9.5 C 12.5 7, 14 5.5, 16.5 5"
                            stroke="currentColor"
                            strokeWidth="1.7"
                            strokeLinecap="round"
                            strokeDasharray="1.8 2.6"
                          />
                          <text
                            x="7.6"
                            y="9.2"
                            textAnchor="middle"
                            fill="currentColor"
                            fontSize="5.8"
                            fontWeight="700"
                            fontFamily="system-ui, -apple-system, sans-serif"
                            transform="rotate(-48 7.6 9.2)"
                          >
                            ABC
                          </text>
                        </svg>
                      ) : (
                        <svg width="18" height="18" viewBox="0 0 20 20" fill="none" aria-hidden="true">
                          <path
                            d="M4.5 15.5 L 7 14 M 13 6 L 15.5 4.5"
                            stroke="currentColor"
                            strokeWidth="1.7"
                            strokeLinecap="round"
                            strokeDasharray="1.6 2.4"
                          />
                          <text
                            x="10"
                            y="12"
                            textAnchor="middle"
                            fill="currentColor"
                            fontSize="6"
                            fontWeight="700"
                            fontFamily="system-ui, -apple-system, sans-serif"
                          >
                            ABC
                          </text>
                        </svg>
                      )}
                    </button>
                    {renderTextColorDropdown(
                      labelColor,
                      el.labelBackgroundColor,
                      true,
                      (p) =>
                        onUpdateElements({
                          ...(p.color !== undefined ? { labelColor: p.color } : {}),
                          ...('backgroundColor' in p
                            ? { labelBackgroundColor: p.backgroundColor }
                            : {}),
                        })
                    )}
                    {renderFontSizeDropdown(labelFontSize, (p) =>
                      onUpdateElements({ labelFontSize: p.fontSize })
                    )}
                    <div className={dividerCls} />
                    {richTextTarget && renderTextFormatDropdown(richTextTarget)}
                  </>
                )}

                <div className={dividerCls} />
              </>
            );
          })()}

          {/* 分区元素：背景色 + 边框样式二级菜单 */}
          {single?.type === 'section' && (() => {
            const fillOpen = openMenu === 'fill';
            const strokeOpen = openMenu === 'stroke';
            const currentStrokeWidth = single.strokeWidth ?? 1.25;
            const isNoBorder = currentStrokeWidth <= 0;
            const currentDashKey: 'none' | 'solid' | 'dashed' | 'dotted' = isNoBorder
              ? 'none'
              : !single.dash || single.dash.length === 0
                ? 'solid'
                : (single.dash[0] ?? 0) <= 3
                  ? 'dotted'
                  : 'dashed';
            const SECTION_STROKE_WIDTHS = [
              { width: 1.25, dotPx: 6, label: t('toolbar.strokeThin') },
              { width: 2, dotPx: 8, label: t('toolbar.strokeRegular') },
              { width: 3, dotPx: 10, label: t('toolbar.strokeThick') },
              { width: 4, dotPx: 12, label: t('toolbar.strokeExtraThick') },
            ] as const;

            return (
              <>
                {/* 分区背景色 */}
                <div
                  className="relative"
                  onMouseEnter={() => openMenuByHover('fill')}
                  onMouseLeave={scheduleCloseMenu}
                >
                  <button
                    type="button"
                    title={t('toolbar.sectionBgColor')}
                    onClick={() => toggleMenu('fill')}
                    className={getTriggerBtnCls(fillOpen)}
                  >
                    <span
                      className="h-4 w-4 rounded-full border"
                      style={{ backgroundColor: single.fill, borderColor: single.stroke }}
                    />
                    {renderChevron(fillOpen)}
                  </button>
                  {fillOpen && (
                    <div className={`${popoverBaseCls} left-0 w-[184px] p-2.5`}>
                      <div className="mb-1.5 px-0.5 text-[11px] font-medium text-[var(--fg-secondary)]">
                        {t('toolbar.sectionPalette')}
                      </div>
                      <div className="grid grid-cols-6 gap-1.5">
                        {SECTION_PRESETS.map((p) => (
                          <button
                            key={`${p.fill}-${p.stroke}`}
                            type="button"
                            title={p.name}
                            onClick={() => {
                              onUpdateElements({ fill: p.fill, stroke: p.stroke });
                            }}
                            className={`h-5 w-5 rounded-full border transition-transform hover:scale-110 cursor-pointer ${
                              single.fill === p.fill
                                ? 'ring-2 ring-[var(--selection-accent)] ring-offset-1 ring-offset-[var(--bg-elevated)]'
                                : ''
                            }`}
                            style={{ backgroundColor: p.fill, borderColor: p.stroke }}
                          />
                        ))}
                      </div>
                      <CustomColorSection
                        customColors={customColors}
                        activeColor={single.fill}
                        columns={6}
                        openUpward={openUpward}
                        isPickerOpen={customColorPickerOpen}
                        onPickerOpenChange={handleCustomColorPickerOpenChange}
                        onDraggingChange={handleCustomColorDraggingChange}
                        onApplyColor={(color) => {
                          onUpdateElements({ fill: color });
                        }}
                        onCommitCustomColor={handleCommitCustomColor}
                        onDeleteColor={handleDeleteCustomColor}
                      />
                    </div>
                  )}
                </div>

                {/* 分区边框颜色 + 线条样式（拆分为两个独立菜单） */}
                {renderBorderColorDropdown({
                  title: t('toolbar.borderColor'),
                  currentColor: single.stroke,
                  isNoBorder,
                  onSelectColor: (color) =>
                    onUpdateElements({
                      stroke: color,
                      strokeWidth: currentStrokeWidth > 0 ? currentStrokeWidth : 1.25,
                    }),
                  onSelectNone: () => onUpdateElements({ strokeWidth: 0, dash: undefined }),
                })}
                {renderStrokeStyleDropdown({
                  title: t('toolbar.lineStyle'),
                  currentWidth: currentStrokeWidth,
                  currentDash: single.dash,
                  widths: SECTION_STROKE_WIDTHS,
                  onSetNone: () => onUpdateElements({ strokeWidth: 0, dash: undefined }),
                  onSetDash: (dash) =>
                    onUpdateElements({
                      dash,
                      strokeWidth: currentStrokeWidth > 0 ? currentStrokeWidth : 1.25,
                    }),
                  onSetWidth: (width) => onUpdateElements({ strokeWidth: width }),
                })}

                <div className={dividerCls} />
              </>
            );
          })()}

          {/* 手绘路径元素：与底部画笔坞一致（笔触粗细滑块 + 笔触颜色圆点） */}
          {single?.type === 'path' && (() => {
            const el = single as BoardPathElement;
            const palette = el.mode === 'highlighter' ? HIGHLIGHTER_COLOR_PRESETS : PEN_COLOR_PRESETS;
            const widthOpen = openMenu === 'strokeWidth';
            const colorOpen = openMenu === 'stroke';
            const displayCurrentColor =
              el.mode === 'pen' ? resolveAdaptiveBoardColor(el.stroke, isDark) : el.stroke;
            const MIN_WIDTH = 1;
            const MAX_WIDTH = 24;
            const clampedWidth = Math.max(MIN_WIDTH, Math.min(MAX_WIDTH, Math.round(el.strokeWidth)));
            const ratio = (clampedWidth - MIN_WIDTH) / (MAX_WIDTH - MIN_WIDTH);
            const percent = `${(ratio * 100).toFixed(2)}%`;
            return (
              <>
                {/* 笔触粗细（堆叠横线图标 + 连续滑块） */}
                <div
                  className="relative"
                  onMouseEnter={() => openMenuByHover('strokeWidth')}
                  onMouseLeave={scheduleCloseMenu}
                >
                  <button
                    type="button"
                    title={t('toolbar.strokeWidthTitle', { width: clampedWidth })}
                    onClick={() => toggleMenu('strokeWidth')}
                    className={getTriggerBtnCls(widthOpen)}
                  >
                    <svg width="18" height="18" viewBox="0 0 18 18" fill="none" className="text-[var(--fg-primary)]">
                      <rect x="2" y="3" width="14" height="1.6" rx="0.8" fill="currentColor" />
                      <rect x="2" y="7.2" width="14" height="2.8" rx="1.2" fill="currentColor" />
                      <rect x="2" y="12" width="14" height="4" rx="1.4" fill="currentColor" />
                    </svg>
                    {renderChevron(widthOpen)}
                  </button>
                  {widthOpen && (
                    <div className={`${popoverBaseCls} left-1/2 w-[216px] -translate-x-1/2 px-4 py-3.5`}>
                      <div className="mb-3 flex items-center justify-between text-[length:var(--text-sm)]">
                        <span className="text-[var(--fg-secondary)]">{t('toolbar.strokeWidth')}</span>
                        <span className="font-medium tabular-nums text-[var(--fg-primary)]">
                          {clampedWidth}px
                        </span>
                      </div>
                      <div className="relative flex h-5 items-center">
                        <div className="h-1 w-full overflow-hidden rounded-full bg-[var(--border-subtle)]">
                          <div
                            className="h-full rounded-full bg-[var(--accent)]"
                            style={{ width: percent }}
                          />
                        </div>
                        <span
                          className="pointer-events-none absolute top-1/2 h-4 w-4 -translate-x-1/2 -translate-y-1/2 rounded-full border border-[var(--border-default)] bg-white shadow-sm"
                          style={{ left: percent }}
                        />
                        <input
                          type="range"
                          aria-label={t('toolbar.strokeWidthAria')}
                          min={MIN_WIDTH}
                          max={MAX_WIDTH}
                          step={1}
                          value={clampedWidth}
                          onPointerDown={() => {
                            isDraggingSliderRef.current = true;
                            cancelCloseMenu();
                          }}
                          onPointerUp={() => {
                            isDraggingSliderRef.current = false;
                          }}
                          onPointerCancel={() => {
                            isDraggingSliderRef.current = false;
                          }}
                          onChange={(e) => onUpdateElements({ strokeWidth: Number(e.target.value) })}
                          className="absolute inset-0 h-full w-full cursor-pointer opacity-0"
                        />
                      </div>
                    </div>
                  )}
                </div>

                {/* 笔触颜色（实心圆点 + 横排色板） */}
                <div
                  className="relative"
                  onMouseEnter={() => openMenuByHover('stroke')}
                  onMouseLeave={scheduleCloseMenu}
                >
                  <button
                    type="button"
                    title={t('toolbar.strokeColor')}
                    onClick={() => toggleMenu('stroke')}
                    className={getTriggerBtnCls(colorOpen)}
                  >
                    <span
                      className={`h-5 w-5 rounded-full border ${
                        isDark && displayCurrentColor === '#F1F5F9'
                          ? 'border-white/30'
                          : 'border-black/15'
                      }`}
                      style={{
                        backgroundColor: displayCurrentColor,
                        opacity: el.mode === 'highlighter' ? 0.75 : 1,
                      }}
                    />
                    {renderChevron(colorOpen)}
                  </button>
                  {colorOpen && (
                    <div className={`${popoverBaseCls} left-1/2 w-[236px] -translate-x-1/2 p-2.5`}>
                      <div className="mb-1.5 px-0.5 text-[11px] font-medium text-[var(--fg-secondary)]">
                        {t('toolbar.strokeColor')}
                      </div>
                      <div className="grid grid-cols-7 gap-1.5">
                        {palette.map((p) => {
                          const isDefaultPreset = el.mode === 'pen' && p.stroke === '#1E293B';
                          const displayStroke =
                            el.mode === 'pen'
                              ? resolveAdaptiveBoardColor(p.stroke, isDark)
                              : p.stroke;
                          const isActive =
                            el.stroke === p.stroke ||
                            (isDefaultPreset && isAdaptiveDefaultColor(el.stroke));
                          return (
                            <button
                              key={p.stroke}
                              type="button"
                              title={isDefaultPreset ? (isDark ? t('toolbar.brightWhite') : t('toolbar.inkBlack')) : p.name}
                              onClick={() => {
                                onUpdateElements({ stroke: p.stroke });
                              }}
                              className={`h-5 w-5 rounded-full border transition-transform hover:scale-110 cursor-pointer ${
                                isActive
                                  ? 'ring-2 ring-[var(--selection-accent)] ring-offset-1 ring-offset-[var(--bg-elevated)] border-transparent'
                                  : isDark && displayStroke === '#F1F5F9'
                                    ? 'border-white/30'
                                    : 'border-black/15'
                              }`}
                              style={{
                                backgroundColor: displayStroke,
                                opacity: el.mode === 'highlighter' ? 0.75 : 1,
                              }}
                            />
                          );
                        })}
                      </div>
                      <CustomColorSection
                        customColors={customColors}
                        activeColor={el.stroke}
                        columns={7}
                        openUpward={openUpward}
                        isPickerOpen={customColorPickerOpen}
                        onPickerOpenChange={handleCustomColorPickerOpenChange}
                        onDraggingChange={handleCustomColorDraggingChange}
                        onApplyColor={(color) => onUpdateElements({ stroke: color })}
                        onCommitCustomColor={handleCommitCustomColor}
                        onDeleteColor={handleDeleteCustomColor}
                      />
                    </div>
                  )}
                </div>
                <div className={dividerCls} />
              </>
            );
          })()}

          {/* Mermaid 图表块：编辑代码 + 画板样式/经典样式快捷切换 */}
          {single?.type === 'mermaid' && (
            <>
              <button
                type="button"
                onClick={() => onEditMermaid?.()}
                title={t('toolbar.editMermaidTitle')}
                className="flex h-8 items-center gap-1.5 whitespace-nowrap rounded-lg px-2.5 text-[length:var(--text-xs)] font-medium text-[var(--fg-primary)] transition-colors hover:bg-[var(--bg-hover)] cursor-pointer"
              >
                <Code2 className="h-3.5 w-3.5 shrink-0 text-[var(--accent)]" />
                <span>{t('toolbar.editCode')}</span>
              </button>
              <div className={dividerCls} />
              <div className="flex items-center rounded-lg bg-[var(--bg-subtle)] p-0.5 text-[11px]">
                <button
                  type="button"
                  onClick={() => onUpdateElements({ styleMode: 'board' })}
                  className={`whitespace-nowrap rounded-md px-2 py-1 font-medium transition-colors cursor-pointer ${
                    single.styleMode === 'board'
                      ? 'bg-[var(--accent-soft)] text-[var(--accent)]'
                      : 'text-[var(--fg-secondary)] hover:text-[var(--fg-primary)]'
                  }`}
                >
                  {t('toolbar.boardStyle')}
                </button>
                <button
                  type="button"
                  onClick={() => onUpdateElements({ styleMode: 'classic' })}
                  className={`whitespace-nowrap rounded-md px-2 py-1 font-medium transition-colors cursor-pointer ${
                    single.styleMode === 'classic'
                      ? 'bg-[var(--accent-soft)] text-[var(--accent)]'
                      : 'text-[var(--fg-secondary)] hover:text-[var(--fg-primary)]'
                  }`}
                >
                  {t('toolbar.classicStyle')}
                </button>
              </div>
              <div className={dividerCls} />
            </>
          )}

          {/* 思维导图：布局结构切换 + 子节点/同级节点快捷操作 */}
          {single?.type === 'mindmap' && (() => {
            const layoutOpen = openMenu === 'mindmapLayout';
            const activeNodeId = selectedMindmapNodeId ?? single.root.id;
            const isRootNode = activeNodeId === single.root.id;
            return (
              <>
                <div
                  className="relative"
                  onMouseEnter={() => openMenuByHover('mindmapLayout')}
                  onMouseLeave={scheduleCloseMenu}
                >
                  <button
                    type="button"
                    title={t('toolbar.switchMindmapLayout')}
                    onClick={() => toggleMenu('mindmapLayout')}
                    className={`${getTriggerBtnCls(layoutOpen)} max-w-[160px] px-2 text-[length:var(--text-xs)] font-medium text-[var(--fg-primary)]`}
                  >
                    <GitBranch className="h-3.5 w-3.5 shrink-0 text-[var(--accent)]" />
                    <span className="truncate">{getMindmapLayoutLabel(single.layout)}</span>
                    {renderChevron(layoutOpen)}
                  </button>
                  {layoutOpen && (
                    <div className={`absolute ${popoverPositionCls} left-0 z-40`}>
                      <MindmapLayoutPicker
                        value={single.layout}
                        onSelect={(nextLayout) => {
                          onChangeMindmapLayout?.(nextLayout);
                          setOpenMenu(null);
                        }}
                      />
                    </div>
                  )}
                </div>
                <div className={dividerCls} />
                <button
                  type="button"
                  onClick={() => onAddMindmapChild?.()}
                  title={t('toolbar.addChildNode')}
                  className="flex h-8 items-center gap-1 rounded-lg px-2 text-[length:var(--text-xs)] font-medium text-[var(--fg-primary)] transition-colors hover:bg-[var(--bg-hover)] cursor-pointer whitespace-nowrap"
                >
                  <Plus className="h-3.5 w-3.5 shrink-0 text-[var(--fg-secondary)]" />
                  <span>{t('toolbar.childNode')}</span>
                </button>
                {!isRootNode && (
                  <>
                    <button
                      type="button"
                      onClick={() => onAddMindmapSibling?.()}
                      title={t('toolbar.addSiblingNode')}
                      className="flex h-8 items-center gap-1 rounded-lg px-2 text-[length:var(--text-xs)] font-medium text-[var(--fg-primary)] transition-colors hover:bg-[var(--bg-hover)] cursor-pointer whitespace-nowrap"
                    >
                      <CornerDownRight className="h-3.5 w-3.5 shrink-0 text-[var(--fg-secondary)]" />
                      <span>{t('toolbar.siblingNode')}</span>
                    </button>
                    <button
                      type="button"
                      onClick={() => onDeleteMindmapNode?.()}
                      title={t('toolbar.deleteSelectedNode')}
                      className="flex h-8 w-8 items-center justify-center rounded-lg text-[var(--fg-secondary)] transition-colors hover:bg-[var(--danger-soft)] hover:text-[var(--danger)] cursor-pointer"
                    >
                      <Trash2 className="h-4 w-4" />
                    </button>
                  </>
                )}
                {richTextTarget && (
                  <>
                    <div className={dividerCls} />
                    {renderTextColorDropdown(
                      richTextTarget.color,
                      richTextTarget.backgroundColor,
                      true,
                      (p) => richTextTarget.onPatch(p)
                    )}
                    {renderFontSizeDropdown(richTextTarget.fontSize, (p) =>
                      richTextTarget.onPatch(p)
                    )}
                    <div className={dividerCls} />
                    {renderTextFormatDropdown(richTextTarget)}
                  </>
                )}
                <div className={dividerCls} />
              </>
            );
          })()}

          {/* 表格元素：表格对象态（标题 / 边框样式 / 填充色）| 单元格态（填充色 / 合并拆分）| 编辑态（完整富文本） */}
          {single?.type === 'table' && richTextTarget && (() => {
            const el = single as BoardTableElement;
            const row = Math.max(0, Math.min(el.cells.length - 1, selectedTableCell?.row ?? 0));
            const col = Math.max(0, Math.min(el.colWidths.length - 1, selectedTableCell?.col ?? 0));
            const cell = el.cells[row]?.[col] ?? { text: '' };
            const isTableObjectMode = !selectedTableRange && !isEditingText;
            const fillOpen = openMenu === 'fill';
            const strokeOpen = openMenu === 'stroke';
            const mergeOpen = openMenu === 'tableMerge';
            const structOpen = openMenu === 'tableStructure';
            const cellFill = cell.fill ?? 'transparent';

            const currentBorderW = el.borderWidth ?? 1;
            const isNoBorder = currentBorderW === 0;
            const currentBorderColor = el.borderColor ?? (isDark ? '#334155' : '#E2E8F0');
            const currentDashKey: 'none' | 'solid' | 'dashed' | 'dotted' = isNoBorder
              ? 'none'
              : !el.borderDash || el.borderDash.length === 0
                ? 'solid'
                : (el.borderDash[0] ?? 0) <= 3
                  ? 'dotted'
                  : 'dashed';
            const TABLE_STROKE_WIDTHS = [
              { width: 1, dotPx: 6, label: t('toolbar.strokeThin') },
              { width: 1.5, dotPx: 8, label: t('toolbar.strokeRegular') },
              { width: 2.5, dotPx: 10, label: t('toolbar.strokeThick') },
              { width: 3.5, dotPx: 12, label: t('toolbar.strokeExtraThick') },
            ] as const;

            const canMerge = selectedTableRange ? canMergeTableRange(el, selectedTableRange) : false;
            const canSplit = selectedTableRange ? canSplitTableRange(el, selectedTableRange) : false;
            const showMergeMenu = Boolean(selectedTableRange && !isEditingText && (canMerge || canSplit));

            return (
              <>
                {/* 表格对象态专属：标题开关 + 边框样式（复刻分区/形状样式） */}
                {isTableObjectMode && (
                  <>
                    <button
                      type="button"
                      title={el.showTitle ? t('toolbar.hideTableTitle') : t('toolbar.showTableTitle')}
                      onClick={() => onToggleTableTitle?.()}
                      className={`flex h-8 items-center gap-1 rounded-lg px-2 text-[length:var(--text-xs)] font-medium transition-colors cursor-pointer whitespace-nowrap ${
                        el.showTitle
                          ? 'bg-[var(--accent-soft)] text-[var(--accent)]'
                          : 'text-[var(--fg-primary)] hover:bg-[var(--bg-hover)]'
                      }`}
                    >
                      <Type className="h-3.5 w-3.5 shrink-0" />
                      <span>{t('common.title')}</span>
                    </button>

                    {/* 表格边框颜色 + 线条样式（拆分为两个独立菜单） */}
                    {renderBorderColorDropdown({
                      title: t('toolbar.borderColor'),
                      currentColor: currentBorderColor,
                      isNoBorder,
                      onSelectColor: (color) =>
                        onUpdateElements({
                          borderColor: color,
                          borderWidth: currentBorderW > 0 ? currentBorderW : 1,
                        }),
                      onSelectNone: () =>
                        onUpdateElements({ borderWidth: 0, borderDash: undefined }),
                    })}
                    {renderStrokeStyleDropdown({
                      title: t('toolbar.lineStyle'),
                      currentWidth: currentBorderW,
                      currentDash: el.borderDash,
                      widths: TABLE_STROKE_WIDTHS,
                      onSetNone: () =>
                        onUpdateElements({ borderWidth: 0, borderDash: undefined }),
                      onSetDash: (borderDash) =>
                        onUpdateElements({
                          borderDash,
                          borderWidth: currentBorderW > 0 ? currentBorderW : 1,
                        }),
                      onSetWidth: (borderWidth) => onUpdateElements({ borderWidth }),
                    })}
                    <div className={dividerCls} />
                  </>
                )}

                {/* 单元格填充色 */}
                <div
                  className="relative"
                  onMouseEnter={() => openMenuByHover('fill')}
                  onMouseLeave={scheduleCloseMenu}
                >
                  <button
                    type="button"
                    title={t('toolbar.cellFillColor')}
                    onClick={() => toggleMenu('fill')}
                    className={getTriggerBtnCls(fillOpen)}
                  >
                    <span
                      className="relative h-4 w-4 overflow-hidden rounded-full border border-black/15"
                      style={{
                        backgroundColor:
                          cellFill === 'transparent' ? 'var(--bg-surface)' : cellFill,
                      }}
                    >
                      {cellFill === 'transparent' && (
                        <span
                          aria-hidden="true"
                          className="absolute inset-0 bg-[linear-gradient(to_bottom_right,transparent_calc(50%-0.75px),rgba(148,163,184,0.8)_50%,transparent_calc(50%+0.75px))]"
                        />
                      )}
                    </span>
                    {renderChevron(fillOpen)}
                  </button>
                  {fillOpen && (
                    <div className={`${popoverBaseCls} left-0 w-[236px] p-2.5`}>
                      <div className="mb-1.5 px-0.5 text-[11px] font-medium text-[var(--fg-secondary)]">
                        {t('toolbar.cellFillColor')}
                      </div>
                      <div className="space-y-1.5">
                        {[TEXT_BG_LIGHT_PRESETS, TEXT_BG_DARK_PRESETS].map((presetRow, rIdx) => (
                          <div key={rIdx} className="grid grid-cols-9 gap-1.5">
                            {presetRow.map((p) => {
                              const isNone = p.color === 'transparent';
                              const isActive = isNone
                                ? cellFill === 'transparent'
                                : cellFill.toUpperCase() === p.color.toUpperCase();
                              return (
                                <button
                                  key={`${rIdx}-${p.color}`}
                                  type="button"
                                  title={p.name}
                                  onClick={() => {
                                    onUpdateTableCell?.({
                                      fill: isNone ? undefined : p.color,
                                    });
                                  }}
                                  className={`relative h-5 w-5 overflow-hidden rounded-full border transition-transform hover:scale-110 cursor-pointer ${
                                    isActive
                                      ? 'border-[var(--accent)] ring-2 ring-[var(--accent)]/45'
                                      : 'border-black/15'
                                  }`}
                                  style={{
                                    backgroundColor: isNone ? 'var(--bg-surface)' : p.color,
                                  }}
                                >
                                  {isNone && (
                                    <span
                                      aria-hidden="true"
                                      className="absolute inset-0 bg-[linear-gradient(to_bottom_right,transparent_calc(50%-0.75px),rgba(148,163,184,0.8)_50%,transparent_calc(50%+0.75px))]"
                                    />
                                  )}
                                </button>
                              );
                            })}
                          </div>
                        ))}
                      </div>
                      <CustomColorSection
                        customColors={customColors}
                        activeColor={cellFill === 'transparent' ? undefined : cellFill}
                        columns={9}
                        openUpward={openUpward}
                        isPickerOpen={customColorPickerOpen}
                        onPickerOpenChange={handleCustomColorPickerOpenChange}
                        onDraggingChange={handleCustomColorDraggingChange}
                        onApplyColor={(color) => {
                          onUpdateTableCell?.({ fill: color });
                        }}
                        onCommitCustomColor={handleCommitCustomColor}
                        onDeleteColor={handleDeleteCustomColor}
                      />
                    </div>
                  )}
                </div>

                {/* 多选单元格 / 选中合并单元格时：合并 / 拆分单元格二合一图标菜单 */}
                {showMergeMenu && (
                  <div
                    className="relative"
                    onMouseEnter={() => openMenuByHover('tableMerge')}
                    onMouseLeave={scheduleCloseMenu}
                  >
                    <button
                      type="button"
                      title={t('toolbar.mergeSplitCells')}
                      onClick={() => toggleMenu('tableMerge')}
                      className={getTriggerBtnCls(mergeOpen)}
                    >
                      {canMerge ? (
                        <TableCellsMerge className="h-4 w-4 text-[var(--fg-primary)]" />
                      ) : (
                        <TableCellsSplit className="h-4 w-4 text-[var(--fg-primary)]" />
                      )}
                      {renderChevron(mergeOpen)}
                    </button>
                    {mergeOpen && (
                      <div className={`${popoverBaseCls} left-0 min-w-[168px] p-1.5`}>
                        <button
                          type="button"
                          disabled={!canMerge}
                          onClick={() => {
                            onMergeTableCells?.();
                            setOpenMenu(null);
                          }}
                          className={`${selectionMenuItemCls} disabled:cursor-not-allowed disabled:opacity-40`}
                        >
                          <TableCellsMerge className="h-4 w-4 shrink-0 text-[var(--fg-secondary)]" />
                          <span className="truncate">{t('toolbar.mergeCells')}</span>
                        </button>
                        <button
                          type="button"
                          disabled={!canSplit}
                          onClick={() => {
                            onSplitTableCells?.();
                            setOpenMenu(null);
                          }}
                          className={`${selectionMenuItemCls} disabled:cursor-not-allowed disabled:opacity-40`}
                        >
                          <TableCellsSplit className="h-4 w-4 shrink-0 text-[var(--fg-secondary)]" />
                          <span className="truncate">{t('toolbar.splitCells')}</span>
                        </button>
                      </div>
                    )}
                  </div>
                )}

                {isEditingText && (
                  <>
                    {/* 行列增删操作下拉 */}
                    <div
                      className="relative"
                      onMouseEnter={() => openMenuByHover('tableStructure')}
                      onMouseLeave={scheduleCloseMenu}
                    >
                  <button
                    type="button"
                    title={t('toolbar.rowColActions')}
                    onClick={() => toggleMenu('tableStructure')}
                    className={`${getTriggerBtnCls(structOpen)} px-2 text-[length:var(--text-xs)] font-medium text-[var(--fg-primary)]`}
                  >
                    <Grid3x3 className="h-3.5 w-3.5 text-[var(--fg-secondary)]" />
                    <span>
                      {el.rowHeights.length}×{el.colWidths.length}
                    </span>
                    {renderChevron(structOpen)}
                  </button>
                  {structOpen && (
                    <div className={`${popoverBaseCls} left-0 min-w-[184px] p-1.5`}>
                      <button
                        type="button"
                        onClick={() => {
                          onInsertTableRow?.('above');
                          setOpenMenu(null);
                        }}
                        className={selectionMenuItemCls}
                      >
                        <Plus className="h-3.5 w-3.5 shrink-0 text-[var(--fg-secondary)]" />
                        <span className="truncate">{t('toolbar.insertRowAbove')}</span>
                      </button>
                      <button
                        type="button"
                        onClick={() => {
                          onInsertTableRow?.('below');
                          setOpenMenu(null);
                        }}
                        className={selectionMenuItemCls}
                      >
                        <Plus className="h-3.5 w-3.5 shrink-0 text-[var(--fg-secondary)]" />
                        <span className="truncate">{t('toolbar.insertRowBelow')}</span>
                      </button>
                      <button
                        type="button"
                        disabled={el.rowHeights.length <= 1}
                        onClick={() => {
                          onDeleteTableRow?.();
                          setOpenMenu(null);
                        }}
                        className={`${selectionMenuItemCls} text-[var(--danger)] disabled:opacity-40`}
                      >
                        <Trash2 className="h-3.5 w-3.5 shrink-0" />
                        <span className="truncate">{t('toolbar.deleteCurrentRow')}</span>
                      </button>
                      <div className="my-1 h-px bg-[var(--border-subtle)]" />
                      <button
                        type="button"
                        onClick={() => {
                          onInsertTableCol?.('left');
                          setOpenMenu(null);
                        }}
                        className={selectionMenuItemCls}
                      >
                        <Plus className="h-3.5 w-3.5 shrink-0 text-[var(--fg-secondary)]" />
                        <span className="truncate">{t('toolbar.insertColLeft')}</span>
                      </button>
                      <button
                        type="button"
                        onClick={() => {
                          onInsertTableCol?.('right');
                          setOpenMenu(null);
                        }}
                        className={selectionMenuItemCls}
                      >
                        <Plus className="h-3.5 w-3.5 shrink-0 text-[var(--fg-secondary)]" />
                        <span className="truncate">{t('toolbar.insertColRight')}</span>
                      </button>
                      <button
                        type="button"
                        disabled={el.colWidths.length <= 1}
                        onClick={() => {
                          onDeleteTableCol?.();
                          setOpenMenu(null);
                        }}
                        className={`${selectionMenuItemCls} text-[var(--danger)] disabled:opacity-40`}
                      >
                        <Trash2 className="h-3.5 w-3.5 shrink-0" />
                        <span className="truncate">{t('toolbar.deleteCurrentCol')}</span>
                      </button>
                    </div>
                  )}
                </div>

                    <div className={dividerCls} />
                    {renderTextColorDropdown(
                      richTextTarget.color,
                      richTextTarget.backgroundColor,
                      true,
                      (p) => richTextTarget.onPatch(p)
                    )}
                    {renderFontSizeDropdown(richTextTarget.fontSize, (p) =>
                      richTextTarget.onPatch(p)
                    )}
                    <div className={dividerCls} />
                    {renderTextFormatDropdown(richTextTarget)}
                  </>
                )}
                <div className={dividerCls} />
              </>
            );
          })()}

          {/* 图片 / 关联文档卡片：快捷复制与锁定 */}
          {single && (single.type === 'image' || single.type === 'doc-ref') && (
            <>
              <button
                type="button"
                onClick={onDuplicate}
                title={t('toolbar.duplicateShortcut')}
                className={iconBtnCls}
              >
                <CopyPlus className="h-4 w-4" />
              </button>
              <button type="button" onClick={onToggleLock} title={t('common.lock')} className={iconBtnCls}>
                <Lock className="h-4 w-4" />
              </button>
              <div className={dividerCls} />
            </>
          )}

          {/* 多选态：已选计数 + 对齐与分布二级菜单 + 成组/解组 */}
          {isMulti && (
            <>
              <span className="px-2 text-[length:var(--text-xs)] font-medium text-[var(--fg-muted)] whitespace-nowrap">
                {t('toolbar.selectedCount', { count: selectedElements.length })}
              </span>
              {movableCount >= 2 && (() => {
                const multiAlignOpen = openMenu === 'multiAlign';
                return (
                  <>
                    <div className={dividerCls} />
                    <div
                      className="relative"
                      onMouseEnter={() => openMenuByHover('multiAlign')}
                      onMouseLeave={scheduleCloseMenu}
                    >
                      <button
                        type="button"
                        title={t('toolbar.alignAndDistribute')}
                        onClick={() => toggleMenu('multiAlign')}
                        className={getTriggerBtnCls(multiAlignOpen)}
                      >
                        <AlignStartVertical className="h-4 w-4" />
                        {renderChevron(multiAlignOpen)}
                      </button>
                      {multiAlignOpen && (
                        <div className={`${popoverBaseCls} left-0 w-[204px] p-2`}>
                          <div className="mb-1.5 px-1 text-[11px] font-medium text-[var(--fg-muted)]">
                            {t('toolbar.alignment')}
                          </div>
                          <div className="grid grid-cols-3 gap-1">
                            <button
                              type="button"
                              title={t('toolbar.alignLeft')}
                              onClick={() => {
                                onAlign('left');
                                setOpenMenu(null);
                              }}
                              className={iconBtnCls}
                            >
                              <AlignStartVertical className="h-4 w-4" />
                            </button>
                            <button
                              type="button"
                              title={t('toolbar.alignCenterH')}
                              onClick={() => {
                                onAlign('center-x');
                                setOpenMenu(null);
                              }}
                              className={iconBtnCls}
                            >
                              <AlignCenterVertical className="h-4 w-4" />
                            </button>
                            <button
                              type="button"
                              title={t('toolbar.alignRight')}
                              onClick={() => {
                                onAlign('right');
                                setOpenMenu(null);
                              }}
                              className={iconBtnCls}
                            >
                              <AlignEndVertical className="h-4 w-4" />
                            </button>
                            <button
                              type="button"
                              title={t('toolbar.alignTop')}
                              onClick={() => {
                                onAlign('top');
                                setOpenMenu(null);
                              }}
                              className={iconBtnCls}
                            >
                              <AlignStartHorizontal className="h-4 w-4" />
                            </button>
                            <button
                              type="button"
                              title={t('toolbar.alignCenterV')}
                              onClick={() => {
                                onAlign('center-y');
                                setOpenMenu(null);
                              }}
                              className={iconBtnCls}
                            >
                              <AlignCenterHorizontal className="h-4 w-4" />
                            </button>
                            <button
                              type="button"
                              title={t('toolbar.alignBottom')}
                              onClick={() => {
                                onAlign('bottom');
                                setOpenMenu(null);
                              }}
                              className={iconBtnCls}
                            >
                              <AlignEndHorizontal className="h-4 w-4" />
                            </button>
                          </div>
                          {movableCount >= 3 && (
                            <>
                              <div className="my-2 h-px bg-[var(--border-subtle)]" />
                              <div className="mb-1.5 px-1 text-[11px] font-medium text-[var(--fg-muted)]">
                                {t('toolbar.distribute')}
                              </div>
                              <div className="grid grid-cols-2 gap-1">
                                <button
                                  type="button"
                                  title={t('toolbar.distributeH')}
                                  onClick={() => {
                                    onDistribute('horizontal');
                                    setOpenMenu(null);
                                  }}
                                  className="flex h-8 min-w-0 items-center justify-center gap-1 rounded-lg px-1.5 text-[length:var(--text-xs)] text-[var(--fg-secondary)] transition-colors hover:bg-[var(--bg-hover)] hover:text-[var(--fg-primary)] cursor-pointer"
                                >
                                  <AlignHorizontalDistributeCenter className="h-4 w-4 shrink-0" />
                                  <span className="truncate">{t('toolbar.horizontal')}</span>
                                </button>
                                <button
                                  type="button"
                                  title={t('toolbar.distributeV')}
                                  onClick={() => {
                                    onDistribute('vertical');
                                    setOpenMenu(null);
                                  }}
                                  className="flex h-8 min-w-0 items-center justify-center gap-1 rounded-lg px-1.5 text-[length:var(--text-xs)] text-[var(--fg-secondary)] transition-colors hover:bg-[var(--bg-hover)] hover:text-[var(--fg-primary)] cursor-pointer"
                                >
                                  <AlignVerticalDistributeCenter className="h-4 w-4 shrink-0" />
                                  <span className="truncate">{t('toolbar.vertical')}</span>
                                </button>
                              </div>
                            </>
                          )}
                        </div>
                      )}
                    </div>
                  </>
                );
              })()}
              <div className={dividerCls} />
              <button type="button" onClick={onGroup} title={t('common.group')} className={iconBtnCls}>
                <GroupIcon className="h-4 w-4" />
              </button>
              {hasGroup && (
                <button type="button" onClick={onUngroup} title={t('common.ungroup')} className={iconBtnCls}>
                  <Ungroup className="h-4 w-4" />
                </button>
              )}
              <div className={dividerCls} />
            </>
          )}

          {/* 格式刷入口（单选支持样式的元素且未锁定时显示；单击单次、双击连续） */}
          {canFormatPaint && !allLocked && onStartFormatPainter && (
            <>
              <button
                type="button"
                aria-label={t('toolbar.formatPainter')}
                title={
                  formatPainterMode === 'continuous'
                    ? t('toolbar.formatPainterContinuousActive')
                    : formatPainterMode === 'once'
                      ? t('toolbar.formatPainterActive')
                      : t('toolbar.formatPainterHint')
                }
                onClick={(e) => {
                  if (e.detail >= 2) return;
                  setOpenMenu(null);
                  if (formatPainterMode !== 'off') {
                    onStopFormatPainter?.();
                  } else {
                    onStartFormatPainter(false);
                  }
                }}
                onDoubleClick={() => {
                  setOpenMenu(null);
                  onStartFormatPainter(true);
                }}
                className={formatPainterMode !== 'off' ? activeIconBtnCls : iconBtnCls}
              >
                <Paintbrush className="h-4 w-4" />
              </button>
              <div className={dividerCls} />
            </>
          )}

          {/* 末尾统一更多操作菜单（···） */}
          {renderMoreMenu()}
        </>
      )}
    </div>

    {/* 选中带超链接富文本元素时的快捷预览条（支持文本 / 便签 / 形状 / 思维导图节点） */}
    {!linkDraftOpen && !isEditingText && richTextTarget?.linkUrl && (() => {
      const url = richTextTarget.linkUrl;
      const panelW = allLocked ? 276 : 336;
      const rawL = anchorRect.left;
      const clampedL = Math.round(
        Math.max(12, Math.min(rawL, Math.max(12, containerWidth - panelW - 12)))
      );
      const belowY = anchorRect.bottom + 10;
      const aboveY = Math.max(12, anchorRect.top - 52);
      const panelTop = Math.round(
        belowY + 46 <= containerHeight - 12 ? belowY : aboveY
      );
      const handleCopyLink = async () => {
        try {
          await navigator.clipboard.writeText(url);
          setLinkCopied(true);
          if (linkCopiedTimerRef.current !== null) {
            window.clearTimeout(linkCopiedTimerRef.current);
          }
          linkCopiedTimerRef.current = window.setTimeout(() => {
            setLinkCopied(false);
            linkCopiedTimerRef.current = null;
          }, 1500);
        } catch {
          // 剪贴板权限受限时静默降级
        }
      };
      return (
        <div
          onMouseDown={(e) => e.stopPropagation()}
          onContextMenu={(e) => e.stopPropagation()}
          style={{ left: clampedL, top: panelTop, maxWidth: panelW }}
          className="absolute z-50 flex items-center gap-1 rounded-xl border border-[var(--border-default)] bg-[var(--bg-elevated)] px-2 py-1.5 font-[family-name:var(--font-ui)] shadow-[var(--shadow-lg)]"
        >
          <button
            type="button"
            title={t('toolbar.openLink', { url })}
            onClick={() => openBoardLinkUrl(url)}
            className="flex min-w-0 max-w-[200px] items-center gap-1.5 rounded-lg px-2 py-1 text-[12px] text-[var(--accent)] transition-colors hover:bg-[var(--bg-hover)] cursor-pointer"
          >
            <ExternalLink className="h-3.5 w-3.5 shrink-0" />
            <span className="truncate hover:underline">{url}</span>
          </button>
          <div className="mx-0.5 h-4 w-px shrink-0 bg-[var(--border-subtle)]" />
          <button
            type="button"
            title={linkCopied ? t('common.copied') : t('toolbar.copyLink')}
            aria-label={t('toolbar.copyLink')}
            onClick={() => void handleCopyLink()}
            className="flex h-7 w-7 shrink-0 items-center justify-center rounded-lg text-[var(--fg-secondary)] transition-colors hover:bg-[var(--bg-hover)] hover:text-[var(--fg-primary)] cursor-pointer"
          >
            {linkCopied ? (
              <Check className="h-3.5 w-3.5 text-emerald-500" />
            ) : (
              <Copy className="h-3.5 w-3.5" />
            )}
          </button>
          {!allLocked && (
            <>
              <button
                type="button"
                title={t('toolbar.editLink')}
                aria-label={t('toolbar.editLink')}
                onClick={() => {
                  setLinkDraftUrl(url);
                  setLinkDraftOpen(true);
                  setOpenMenu(null);
                }}
                className="flex h-7 w-7 shrink-0 items-center justify-center rounded-lg text-[var(--fg-secondary)] transition-colors hover:bg-[var(--bg-hover)] hover:text-[var(--fg-primary)] cursor-pointer"
              >
                <Pencil className="h-3.5 w-3.5" />
              </button>
              <button
                type="button"
                title={t('toolbar.unlink')}
                aria-label={t('toolbar.unlink')}
                onClick={() => {
                  richTextTarget.onPatch({ linkUrl: undefined });
                  setLinkDraftUrl('');
                }}
                className="flex h-7 w-7 shrink-0 items-center justify-center rounded-lg text-[var(--fg-secondary)] transition-colors hover:bg-[var(--bg-hover)] hover:text-[var(--fg-primary)] cursor-pointer"
              >
                <Unlink className="h-3.5 w-3.5" />
              </button>
            </>
          )}
        </div>
      );
    })()}

    {/* 独立超链接悬浮条：精确定位在选中元素正下方（支持文本 / 便签 / 形状 / 思维导图节点） */}
    {linkDraftOpen && richTextTarget && !allLocked && (() => {
      const hasExistingLink = Boolean(richTextTarget.linkUrl);
      const panelW = hasExistingLink ? 396 : 356;
      const rawL = anchorRect.left;
      const clampedL = Math.round(
        Math.max(12, Math.min(rawL, Math.max(12, containerWidth - panelW - 12)))
      );
      const belowY = anchorRect.bottom + 12;
      const aboveY = Math.max(12, anchorRect.top - 64);
      const panelTop = Math.round(
        belowY + 60 <= containerHeight - 12 ? belowY : aboveY
      );
      const linkValidation = validateBoardLinkUrl(linkDraftUrl);
      const showLinkError = linkDraftUrl.trim().length > 0 && !linkValidation.valid;
      const submitLink = () => {
        if (!linkValidation.valid || !linkValidation.normalizedUrl) return;
        richTextTarget.onPatch({ linkUrl: linkValidation.normalizedUrl });
        setLinkDraftOpen(false);
      };
      return (
        <div
          onMouseDown={(e) => e.stopPropagation()}
          onContextMenu={(e) => e.stopPropagation()}
          style={{ left: clampedL, top: panelTop, width: panelW }}
          className="absolute z-50 flex flex-col gap-1.5 rounded-xl border border-[var(--border-default)] bg-[var(--bg-elevated)] px-3.5 py-2.5 font-[family-name:var(--font-ui)] shadow-[var(--shadow-lg)]"
        >
          <div className="flex items-center gap-2.5">
            <span className="shrink-0 whitespace-nowrap text-[13px] text-[var(--fg-primary)]">
              {t('common.link')}
            </span>
            <input
              type="url"
              placeholder={t('toolbar.linkPlaceholder')}
              value={linkDraftUrl}
              onChange={(e) => setLinkDraftUrl(e.target.value)}
              onKeyDown={(e) => {
                e.stopPropagation();
                if (e.key === 'Enter') {
                  if (linkValidation.valid) {
                    submitLink();
                  }
                } else if (e.key === 'Escape') {
                  setLinkDraftOpen(false);
                }
              }}
              autoFocus
              aria-invalid={showLinkError}
              className={`h-9 min-w-0 flex-1 rounded-lg border bg-[var(--bg-surface)] px-2.5 text-[13px] text-[var(--fg-primary)] placeholder:text-[var(--fg-muted)] outline-none ring-2 ${
                showLinkError
                  ? 'border-red-500 ring-red-500/15'
                  : 'border-[var(--accent)] ring-[var(--accent)]/15'
              }`}
            />
            {hasExistingLink && (
              <button
                type="button"
                title={t('toolbar.unlink')}
                aria-label={t('toolbar.unlink')}
                onClick={() => {
                  richTextTarget.onPatch({ linkUrl: undefined });
                  setLinkDraftUrl('');
                  setLinkDraftOpen(false);
                }}
                className="flex h-8 w-8 shrink-0 items-center justify-center rounded-lg text-[var(--fg-primary)] transition-colors hover:bg-[var(--bg-hover)] cursor-pointer"
              >
                <Unlink className="h-4 w-4" />
              </button>
            )}
            <button
              type="button"
              disabled={!linkValidation.valid}
              onClick={submitLink}
              className="flex h-9 shrink-0 whitespace-nowrap items-center justify-center rounded-lg bg-[var(--accent)] px-4 text-[13px] font-medium text-white transition-opacity hover:opacity-90 disabled:cursor-not-allowed disabled:opacity-40 cursor-pointer"
            >
              {t('common.confirm')}
            </button>
          </div>
          {showLinkError && linkValidation.error && (
            <div className="pl-9 text-[11px] text-red-500">{linkValidation.error}</div>
          )}
        </div>
      );
    })()}
    </>
  );
});
BoardSelectionBar.displayName = 'BoardSelectionBar';


export interface BoardContextMenuState {
  readonly x: number;
  readonly y: number;
  readonly hasSelection: boolean;
}

export interface BoardContextMenuProps {
  readonly menu: BoardContextMenuState | null;
  readonly containerWidth: number;
  readonly containerHeight: number;
  readonly selectedCount: number;
  readonly allLocked: boolean;
  readonly hasGroup: boolean;
  readonly canPaste: boolean;
  readonly onClose: () => void;
  readonly onCopy: () => void;
  readonly onPaste: () => void;
  readonly onDuplicate: () => void;
  readonly canFormatPaint?: boolean;
  readonly canPasteStyle?: boolean;
  readonly onFormatPaint?: () => void;
  readonly onCopyStyle?: () => void;
  readonly onPasteStyle?: () => void;
  readonly onSelectAll: () => void;
  readonly onReorderZ: (dir: 'front' | 'back' | 'forward' | 'backward') => void;
  readonly onGroup: () => void;
  readonly onUngroup: () => void;
  readonly onToggleLock: () => void;
  readonly onDelete: () => void;
  readonly onFitView: () => void;
  readonly onCycleGrid: () => void;
  readonly canResetImageRatio?: boolean;
  readonly onResetImageRatio?: () => void;
}

const menuItemCls =
  'flex w-full min-w-0 items-center justify-between gap-3 rounded-md px-2.5 py-1.5 text-left text-[length:var(--text-sm)] text-[var(--fg-primary)] transition-colors hover:bg-[var(--bg-hover)] cursor-pointer disabled:opacity-40 disabled:pointer-events-none';

export const BoardContextMenu: React.FC<BoardContextMenuProps> = React.memo(({
  menu,
  containerWidth,
  containerHeight,
  selectedCount,
  allLocked,
  hasGroup,
  canPaste,
  onClose,
  onCopy,
  onPaste,
  onDuplicate,
  canFormatPaint = false,
  canPasteStyle = false,
  onFormatPaint,
  onCopyStyle,
  onPasteStyle,
  onSelectAll,
  onReorderZ,
  onGroup,
  onUngroup,
  onToggleLock,
  onDelete,
  onFitView,
  onCycleGrid,
  canResetImageRatio = false,
  onResetImageRatio,
}) => {
  const { t } = useTranslation('board');
  const ref = useRef<HTMLDivElement | null>(null);

  useEffect(() => {
    if (!menu) return;
    const onPointerDown = (e: MouseEvent) => {
      if (ref.current && !ref.current.contains(e.target as Node)) {
        onClose();
      }
    };
    const onKeyDown = (e: KeyboardEvent) => {
      if (e.key === 'Escape') onClose();
    };
    window.addEventListener('mousedown', onPointerDown);
    window.addEventListener('keydown', onKeyDown);
    return () => {
      window.removeEventListener('mousedown', onPointerDown);
      window.removeEventListener('keydown', onKeyDown);
    };
  }, [menu, onClose]);

  if (!menu) return null;

  const menuW = 240;
  const menuH = menu.hasSelection ? 452 : 180;
  const left = Math.max(8, Math.min(menu.x, containerWidth - menuW - 8));
  const top = Math.max(8, Math.min(menu.y, containerHeight - menuH - 8));

  const run = (fn: () => void) => {
    fn();
    onClose();
  };

  return (
    <div
      ref={ref}
      onContextMenu={(e) => e.preventDefault()}
      style={{ left: `${left}px`, top: `${top}px`, width: `${menuW}px` }}
      className="absolute z-40 rounded-xl border border-[var(--border-default)] bg-[var(--bg-elevated)] p-1.5 font-[family-name:var(--font-ui)] text-[length:var(--text-sm)] leading-normal text-[var(--fg-primary)] shadow-[var(--shadow-lg)] select-none"
    >
      {menu.hasSelection ? (
        <>
          <button type="button" onClick={() => run(onCopy)} className={menuItemCls}>
            <span className="flex min-w-0 items-center gap-2">
              <Copy className="h-4 w-4 shrink-0 text-[var(--sidebar-icon)]" />
              <span className="truncate">{t('common.copy')}</span>
            </span>
            <span className="shrink-0 whitespace-nowrap text-[length:var(--text-2xs)] text-[var(--fg-muted)]">Ctrl+C</span>
          </button>
          <button type="button" disabled={!canPaste} onClick={() => run(onPaste)} className={menuItemCls}>
            <span className="flex min-w-0 items-center gap-2">
              <Clipboard className="h-4 w-4 shrink-0 text-[var(--sidebar-icon)]" />
              <span className="truncate">{t('common.paste')}</span>
            </span>
            <span className="shrink-0 whitespace-nowrap text-[length:var(--text-2xs)] text-[var(--fg-muted)]">Ctrl+V</span>
          </button>
          <button type="button" disabled={allLocked} onClick={() => run(onDuplicate)} className={menuItemCls}>
            <span className="flex min-w-0 items-center gap-2">
              <CopyPlus className="h-4 w-4 shrink-0 text-[var(--sidebar-icon)]" />
              <span className="truncate">{t('common.duplicate')}</span>
            </span>
            <span className="shrink-0 whitespace-nowrap text-[length:var(--text-2xs)] text-[var(--fg-muted)]">Ctrl+D</span>
          </button>
          {(canFormatPaint || canPasteStyle) && (
            <>
              <div className="my-1 h-px bg-[var(--border-subtle)]" />
              {canFormatPaint && onFormatPaint && (
                <button type="button" disabled={allLocked} onClick={() => run(onFormatPaint)} className={menuItemCls}>
                  <span className="flex min-w-0 items-center gap-2">
                    <Paintbrush className="h-4 w-4 shrink-0 text-[var(--sidebar-icon)]" />
                    <span className="truncate">{t('toolbar.formatPainter')}</span>
                  </span>
                </button>
              )}
              {canFormatPaint && onCopyStyle && (
                <button type="button" onClick={() => run(onCopyStyle)} className={menuItemCls}>
                  <span className="flex min-w-0 items-center gap-2">
                    <Copy className="h-4 w-4 shrink-0 text-[var(--sidebar-icon)]" />
                    <span className="truncate">{t('toolbar.copyStyle')}</span>
                  </span>
                  <span className="shrink-0 whitespace-nowrap text-[length:var(--text-2xs)] text-[var(--fg-muted)]">Ctrl+Alt+C</span>
                </button>
              )}
              {onPasteStyle && (
                <button
                  type="button"
                  disabled={allLocked || !canPasteStyle}
                  onClick={() => run(onPasteStyle)}
                  className={menuItemCls}
                >
                  <span className="flex min-w-0 items-center gap-2">
                    <Clipboard className="h-4 w-4 shrink-0 text-[var(--sidebar-icon)]" />
                    <span className="truncate">{t('toolbar.pasteStyle')}</span>
                  </span>
                  <span className="shrink-0 whitespace-nowrap text-[length:var(--text-2xs)] text-[var(--fg-muted)]">Ctrl+Alt+V</span>
                </button>
              )}
            </>
          )}
          <div className="my-1 h-px bg-[var(--border-subtle)]" />
          <button type="button" disabled={allLocked} onClick={() => run(() => onReorderZ('forward'))} className={menuItemCls}>
            <span className="flex min-w-0 items-center gap-2">
              <ArrowUp className="h-4 w-4 shrink-0 text-[var(--sidebar-icon)]" />
              <span className="truncate">{t('toolbar.bringForward')}</span>
            </span>
          </button>
          <button type="button" disabled={allLocked} onClick={() => run(() => onReorderZ('backward'))} className={menuItemCls}>
            <span className="flex min-w-0 items-center gap-2">
              <ArrowDown className="h-4 w-4 shrink-0 text-[var(--sidebar-icon)]" />
              <span className="truncate">{t('toolbar.sendBackward')}</span>
            </span>
          </button>
          <button type="button" disabled={allLocked} onClick={() => run(() => onReorderZ('front'))} className={menuItemCls}>
            <span className="flex min-w-0 items-center gap-2">
              <BringToFront className="h-4 w-4 shrink-0 text-[var(--sidebar-icon)]" />
              <span className="truncate">{t('toolbar.bringToFront')}</span>
            </span>
          </button>
          <button type="button" disabled={allLocked} onClick={() => run(() => onReorderZ('back'))} className={menuItemCls}>
            <span className="flex min-w-0 items-center gap-2">
              <SendToBack className="h-4 w-4 shrink-0 text-[var(--sidebar-icon)]" />
              <span className="truncate">{t('toolbar.sendToBack')}</span>
            </span>
          </button>
          {(selectedCount >= 2 || hasGroup) && (
            <>
              <div className="my-1 h-px bg-[var(--border-subtle)]" />
              {selectedCount >= 2 && (
                <button type="button" onClick={() => run(onGroup)} className={menuItemCls}>
                  <span className="flex min-w-0 items-center gap-2">
                    <GroupIcon className="h-4 w-4 shrink-0 text-[var(--sidebar-icon)]" />
                    <span className="truncate">{t('common.group')}</span>
                  </span>
                </button>
              )}
              {hasGroup && (
                <button type="button" onClick={() => run(onUngroup)} className={menuItemCls}>
                  <span className="flex min-w-0 items-center gap-2">
                    <Ungroup className="h-4 w-4 shrink-0 text-[var(--sidebar-icon)]" />
                    <span className="truncate">{t('common.ungroup')}</span>
                  </span>
                </button>
              )}
            </>
          )}
          {canResetImageRatio && onResetImageRatio && (
            <>
              <div className="my-1 h-px bg-[var(--border-subtle)]" />
              <button
                type="button"
                disabled={allLocked}
                onClick={() => run(onResetImageRatio)}
                className={menuItemCls}
              >
                <span className="flex min-w-0 items-center gap-2">
                  <Maximize2 className="h-4 w-4 shrink-0 text-[var(--sidebar-icon)]" />
                  <span className="truncate">{t('toolbar.restoreAspectRatio')}</span>
                </span>
              </button>
            </>
          )}
          <div className="my-1 h-px bg-[var(--border-subtle)]" />
          <button type="button" onClick={() => run(onToggleLock)} className={menuItemCls}>
            <span className="flex min-w-0 items-center gap-2">
              {allLocked ? (
                <Unlock className="h-4 w-4 shrink-0 text-[var(--sidebar-icon)]" />
              ) : (
                <Lock className="h-4 w-4 shrink-0 text-[var(--sidebar-icon)]" />
              )}
              <span className="truncate">{allLocked ? t('common.unlock') : t('common.lock')}</span>
            </span>
          </button>
          <button
            type="button"
            disabled={allLocked}
            onClick={() => run(onDelete)}
            className="flex w-full min-w-0 items-center justify-between gap-3 rounded-md px-2.5 py-1.5 text-left text-[length:var(--text-sm)] text-[var(--danger)] transition-colors hover:bg-[var(--danger-soft)] cursor-pointer disabled:opacity-40 disabled:pointer-events-none"
          >
            <span className="flex min-w-0 items-center gap-2">
              <Trash2 className="h-4 w-4 shrink-0" />
              <span className="truncate">{t('common.delete')}</span>
            </span>
            <span className="shrink-0 whitespace-nowrap text-[length:var(--text-2xs)] opacity-75">Del</span>
          </button>
        </>
      ) : (
        <>
          <button type="button" disabled={!canPaste} onClick={() => run(onPaste)} className={menuItemCls}>
            <span className="flex min-w-0 items-center gap-2">
              <Clipboard className="h-4 w-4 shrink-0 text-[var(--sidebar-icon)]" />
              <span className="truncate">{t('common.paste')}</span>
            </span>
            <span className="shrink-0 whitespace-nowrap text-[length:var(--text-2xs)] text-[var(--fg-muted)]">Ctrl+V</span>
          </button>
          <button type="button" onClick={() => run(onSelectAll)} className={menuItemCls}>
            <span className="flex min-w-0 items-center gap-2">
              <Square className="h-4 w-4 shrink-0 text-[var(--sidebar-icon)]" />
              <span className="truncate">{t('common.selectAll')}</span>
            </span>
            <span className="shrink-0 whitespace-nowrap text-[length:var(--text-2xs)] text-[var(--fg-muted)]">Ctrl+A</span>
          </button>
          <div className="my-1 h-px bg-[var(--border-subtle)]" />
          <button type="button" onClick={() => run(onFitView)} className={menuItemCls}>
            <span className="flex min-w-0 items-center gap-2">
              <Maximize2 className="h-4 w-4 shrink-0 text-[var(--sidebar-icon)]" />
              <span className="truncate">{t('zoom.fitContent')}</span>
            </span>
          </button>
          <button type="button" onClick={() => run(onCycleGrid)} className={menuItemCls}>
            <span className="flex min-w-0 items-center gap-2">
              <Grid3x3 className="h-4 w-4 shrink-0 text-[var(--sidebar-icon)]" />
              <span className="truncate">{t('zoom.toggleGrid')}</span>
            </span>
          </button>
        </>
      )}
    </div>
  );
});
BoardContextMenu.displayName = 'BoardContextMenu';

export interface BoardBrushDockProps {
  readonly activeTool: 'pen' | 'highlighter' | 'eraser';
  readonly penColor: string;
  readonly highlighterColor: string;
  readonly penWidth: number;
  readonly toolbarPosition: 'bottom' | 'left';
  readonly isDark: boolean;
  readonly onSelectTool: (tool: 'pen' | 'highlighter' | 'eraser') => void;
  readonly onChangeColor: (color: string) => void;
  readonly onChangeWidth: (width: number) => void;
  readonly onClose: () => void;
}

type BrushDockMenuId = 'width' | 'color';

export const BoardBrushDock: React.FC<BoardBrushDockProps> = React.memo(({
  activeTool,
  penColor,
  highlighterColor,
  penWidth,
  toolbarPosition,
  isDark,
  onSelectTool,
  onChangeColor,
  onChangeWidth,
  onClose,
}) => {
  const { t } = useTranslation('board');
  const dockRef = useRef<HTMLDivElement | null>(null);
  const closeTimerRef = useRef<number | null>(null);
  const isDraggingSliderRef = useRef(false);
  const isCustomColorPickerOpenRef = useRef(false);
  const [openMenu, setOpenMenu] = useState<BrushDockMenuId | null>(null);
  const [customColors, setCustomColors] = useState<string[]>(() => loadBoardCustomColors());
  const [customColorPickerOpen, setCustomColorPickerOpen] = useState(false);

  const handleBrushCustomColorPickerOpenChange = (open: boolean) => {
    isCustomColorPickerOpenRef.current = open;
    setCustomColorPickerOpen(open);
    if (open) cancelClose();
  };

  const hasFocusedDockInput = () => {
    const active = document.activeElement;
    return Boolean(
      active &&
        dockRef.current &&
        dockRef.current.contains(active) &&
        (active.tagName === 'INPUT' || active.tagName === 'TEXTAREA')
    );
  };

  const cancelClose = () => {
    if (closeTimerRef.current !== null) {
      window.clearTimeout(closeTimerRef.current);
      closeTimerRef.current = null;
    }
  };

  const openMenuByHover = (id: BrushDockMenuId) => {
    if (isDraggingSliderRef.current || isCustomColorPickerOpenRef.current) return;
    cancelClose();
    setOpenMenu(id);
  };

  const scheduleClose = () => {
    if (
      isDraggingSliderRef.current ||
      isCustomColorPickerOpenRef.current ||
      hasFocusedDockInput()
    ) {
      return;
    }
    cancelClose();
    closeTimerRef.current = window.setTimeout(() => {
      if (
        isDraggingSliderRef.current ||
        isCustomColorPickerOpenRef.current ||
        hasFocusedDockInput()
      ) {
        return;
      }
      setOpenMenu(null);
      closeTimerRef.current = null;
    }, 150);
  };

  useEffect(() => {
    if (openMenu !== 'color') {
      isCustomColorPickerOpenRef.current = false;
      setCustomColorPickerOpen(false);
    } else {
      setCustomColors(loadBoardCustomColors());
    }
  }, [openMenu]);

  useEffect(() => {
    const handlePointerUp = () => {
      isDraggingSliderRef.current = false;
    };
    window.addEventListener('pointerup', handlePointerUp);
    window.addEventListener('pointercancel', handlePointerUp);
    return () => {
      cancelClose();
      window.removeEventListener('pointerup', handlePointerUp);
      window.removeEventListener('pointercancel', handlePointerUp);
    };
  }, []);

  useEffect(() => {
    if (!openMenu) return;
    const onDown = (e: MouseEvent) => {
      if (dockRef.current && !dockRef.current.contains(e.target as Node)) {
        setOpenMenu(null);
      }
    };
    const onKey = (e: KeyboardEvent) => {
      if (e.key === 'Escape') setOpenMenu(null);
    };
    window.addEventListener('mousedown', onDown);
    window.addEventListener('keydown', onKey);
    return () => {
      window.removeEventListener('mousedown', onDown);
      window.removeEventListener('keydown', onKey);
    };
  }, [openMenu]);

  // 切换到橡皮擦时收起颜色/粗细浮层
  useEffect(() => {
    if (activeTool === 'eraser') {
      setOpenMenu(null);
    }
  }, [activeTool]);

  const isEraser = activeTool === 'eraser';
  const displayPenColor = resolveAdaptiveBoardColor(penColor, isDark);
  const currentColor = activeTool === 'highlighter' ? highlighterColor : penColor;
  const displayCurrentColor =
    activeTool === 'highlighter' ? highlighterColor : displayPenColor;
  const colorPresets = activeTool === 'highlighter' ? HIGHLIGHTER_COLOR_PRESETS : PEN_COLOR_PRESETS;

  const renderChevron = (isOpen: boolean) =>
    isOpen ? (
      <ChevronUp className="h-3.5 w-3.5 shrink-0 text-[var(--fg-muted)]" />
    ) : (
      <ChevronDown className="h-3.5 w-3.5 shrink-0 text-[var(--fg-muted)]" />
    );

  return (
    <div
      ref={dockRef}
      onMouseDown={(e) => e.stopPropagation()}
      className={`absolute left-1/2 z-20 flex h-[54px] -translate-x-1/2 items-center gap-2 rounded-full border border-[var(--border-default)] bg-[var(--bg-elevated)] pl-6 pr-4 font-[family-name:var(--font-ui)] text-[var(--fg-primary)] shadow-[var(--shadow-lg)] ${
        toolbarPosition === 'left' ? 'bottom-5' : 'bottom-16'
      }`}
    >
      {/* 左侧三支实体感画笔槽位：顶部可弹出胶囊外，底部齐平胶囊内底边 */}
      <div className="flex h-full items-end gap-2.5">
        {/* 自由画笔 */}
        <button
          type="button"
          title={t('tools.penShortcut')}
          aria-label={t('tools.pen')}
          onClick={() => onSelectTool('pen')}
          style={{ clipPath: 'inset(-32px 0px 0px 0px)' }}
          className="group relative flex h-[52px] w-9 cursor-pointer items-end justify-center focus:outline-none"
        >
          <svg
            width="26"
            height="72"
            viewBox="0 0 26 72"
            fill="none"
            className={`transition-transform duration-200 ease-out ${
              activeTool === 'pen'
                ? 'translate-y-[2px]'
                : 'translate-y-[20px] group-hover:translate-y-[14px]'
            }`}
          >
            <defs>
              <linearGradient id="sedge-pen-body" x1="0" y1="0" x2="26" y2="0" gradientUnits="userSpaceOnUse">
                <stop offset="0%" stopColor="#E2E8F0" />
                <stop offset="30%" stopColor="#FFFFFF" />
                <stop offset="68%" stopColor="#F8FAFC" />
                <stop offset="100%" stopColor="#CBD5E1" />
              </linearGradient>
            </defs>
            {/* 笔身与笔锥 */}
            <path
              d="M13 2.5C13.6 2.5 14.1 2.9 14.3 3.5L22.2 29C22.4 29.8 22.5 30.6 22.5 31.4V72H3.5V31.4C3.5 30.6 3.6 29.8 3.8 29L11.7 3.5C11.9 2.9 12.4 2.5 13 2.5Z"
              fill="url(#sedge-pen-body)"
              stroke="#CBD5E1"
              strokeWidth="0.8"
            />
            {/* 笔尖着色 */}
            <path
              d="M13 2.5C13.6 2.5 14.1 2.9 14.3 3.5L16.8 11.8H9.2L11.7 3.5C11.9 2.9 12.4 2.5 13 2.5Z"
              fill={displayPenColor}
              stroke={displayPenColor === '#F1F5F9' ? '#94A3B8' : undefined}
              strokeWidth={displayPenColor === '#F1F5F9' ? 0.6 : undefined}
            />
            {/* 笔身色环 */}
            <rect
              x="3.5"
              y="42"
              width="19"
              height="3.5"
              fill={displayPenColor}
              stroke={displayPenColor === '#F1F5F9' ? '#94A3B8' : undefined}
              strokeWidth={displayPenColor === '#F1F5F9' ? 0.5 : undefined}
            />
          </svg>
        </button>

        {/* 荧光笔 */}
        <button
          type="button"
          title={t('tools.highlighterShortcut')}
          aria-label={t('tools.highlighter')}
          onClick={() => onSelectTool('highlighter')}
          style={{ clipPath: 'inset(-32px 0px 0px 0px)' }}
          className="group relative flex h-[52px] w-9 cursor-pointer items-end justify-center focus:outline-none"
        >
          <svg
            width="28"
            height="72"
            viewBox="0 0 28 72"
            fill="none"
            className={`transition-transform duration-200 ease-out ${
              activeTool === 'highlighter'
                ? 'translate-y-[2px]'
                : 'translate-y-[20px] group-hover:translate-y-[14px]'
            }`}
          >
            <defs>
              <linearGradient id="sedge-hl-body" x1="0" y1="0" x2="28" y2="0" gradientUnits="userSpaceOnUse">
                <stop offset="0%" stopColor="#E2E8F0" />
                <stop offset="32%" stopColor="#FFFFFF" />
                <stop offset="70%" stopColor="#F8FAFC" />
                <stop offset="100%" stopColor="#CBD5E1" />
              </linearGradient>
            </defs>
            {/* 斜切荧光笔头 */}
            <path
              d="M10 13.5L18.5 7.5C19.1 7.1 19.8 7.5 19.8 8.2V19H9.2V14.8C9.2 14.3 9.5 13.8 10 13.5Z"
              fill={highlighterColor}
            />
            {/* 笔颈与笔身 */}
            <path
              d="M8.5 19H19.5V27.5C19.5 29.5 23.5 32.5 23.5 36.5V72H4.5V36.5C4.5 32.5 8.5 29.5 8.5 27.5V19Z"
              fill="url(#sedge-hl-body)"
              stroke="#CBD5E1"
              strokeWidth="0.8"
            />
            {/* 荧光色带 */}
            <rect x="4.5" y="42" width="19" height="10" fill={highlighterColor} />
          </svg>
        </button>

        {/* 橡皮擦 */}
        <button
          type="button"
          title={t('tools.eraserShortcut')}
          aria-label={t('tools.eraser')}
          onClick={() => onSelectTool('eraser')}
          style={{ clipPath: 'inset(-32px 0px 0px 0px)' }}
          className="group relative flex h-[52px] w-9 cursor-pointer items-end justify-center focus:outline-none"
        >
          <svg
            width="26"
            height="72"
            viewBox="0 0 26 72"
            fill="none"
            className={`transition-transform duration-200 ease-out ${
              activeTool === 'eraser'
                ? 'translate-y-[2px]'
                : 'translate-y-[20px] group-hover:translate-y-[14px]'
            }`}
          >
            <defs>
              <linearGradient id="sedge-eraser-top" x1="3" y1="0" x2="23" y2="0" gradientUnits="userSpaceOnUse">
                <stop offset="0%" stopColor="#D98982" />
                <stop offset="32%" stopColor="#F2B5AF" />
                <stop offset="68%" stopColor="#E8A19B" />
                <stop offset="100%" stopColor="#CF7E77" />
              </linearGradient>
              <linearGradient id="sedge-eraser-sleeve" x1="3" y1="0" x2="23" y2="0" gradientUnits="userSpaceOnUse">
                <stop offset="0%" stopColor="#E2E8F0" />
                <stop offset="30%" stopColor="#FFFFFF" />
                <stop offset="70%" stopColor="#F1F5F9" />
                <stop offset="100%" stopColor="#CBD5E1" />
              </linearGradient>
            </defs>
            {/* 粉色橡皮头 */}
            <path
              d="M4 17C4 14.2 6.2 12 9 12H17C19.8 12 22 14.2 22 17V32H4V17Z"
              fill="url(#sedge-eraser-top)"
            />
            {/* 白色套筒 */}
            <rect
              x="4"
              y="32"
              width="18"
              height="40"
              fill="url(#sedge-eraser-sleeve)"
              stroke="#CBD5E1"
              strokeWidth="0.8"
            />
            {/* 套筒压线 */}
            <line x1="4" y1="48" x2="22" y2="48" stroke="#CBD5E1" strokeWidth="0.9" />
          </svg>
        </button>
      </div>

      {/* 竖向分割线 */}
      <div className="mx-1 h-6 w-px shrink-0 bg-[var(--border-subtle)]" />

      {/* 笔触粗细二级菜单（悬浮或点击向上展开） */}
      <div
        className={`relative ${isEraser ? 'pointer-events-none opacity-40' : ''}`}
        onMouseEnter={() => !isEraser && openMenuByHover('width')}
        onMouseLeave={scheduleClose}
      >
        <button
          type="button"
          title={t('toolbar.strokeWidthTitle', { width: penWidth })}
          disabled={isEraser}
          onClick={() => {
            cancelClose();
            setOpenMenu((prev) => (prev === 'width' ? null : 'width'));
          }}
          className={getTriggerBtnCls(openMenu === 'width')}
        >
          <svg width="18" height="18" viewBox="0 0 18 18" fill="none" className="text-[var(--fg-primary)]">
            <rect x="2" y="3" width="14" height="1.6" rx="0.8" fill="currentColor" />
            <rect x="2" y="7.2" width="14" height="2.8" rx="1.2" fill="currentColor" />
            <rect x="2" y="12" width="14" height="4" rx="1.4" fill="currentColor" />
          </svg>
          {renderChevron(openMenu === 'width')}
        </button>
        {openMenu === 'width' && (() => {
          const MIN_WIDTH = 1;
          const MAX_WIDTH = 24;
          const clampedWidth = Math.max(MIN_WIDTH, Math.min(MAX_WIDTH, Math.round(penWidth)));
          const ratio = (clampedWidth - MIN_WIDTH) / (MAX_WIDTH - MIN_WIDTH);
          const percent = `${(ratio * 100).toFixed(2)}%`;
          return (
            <div className="absolute bottom-full left-1/2 z-40 mb-3 w-[216px] -translate-x-1/2 rounded-xl border border-[var(--border-default)] bg-[var(--bg-elevated)] px-4 py-3.5 shadow-[var(--shadow-lg)] before:content-[''] before:absolute before:inset-x-0 before:-bottom-3 before:h-3">
              <div className="mb-3 flex items-center justify-between text-[length:var(--text-sm)]">
                <span className="text-[var(--fg-secondary)]">{t('toolbar.strokeWidth')}</span>
                <span className="font-medium tabular-nums text-[var(--fg-primary)]">
                  {clampedWidth}px
                </span>
              </div>
              <div className="relative flex h-5 items-center">
                {/* 轨道底条 */}
                <div className="h-1 w-full overflow-hidden rounded-full bg-[var(--border-subtle)]">
                  <div
                    className="h-full rounded-full bg-[var(--accent)]"
                    style={{ width: percent }}
                  />
                </div>
                {/* 白色圆形滑块手柄 */}
                <span
                  className="pointer-events-none absolute top-1/2 h-4 w-4 -translate-x-1/2 -translate-y-1/2 rounded-full border border-[var(--border-default)] bg-white shadow-sm"
                  style={{ left: percent }}
                />
                {/* 透明原生范围输入，支持平滑拖拽与键盘微调 */}
                <input
                  type="range"
                  aria-label={t('toolbar.strokeWidthAria')}
                  min={MIN_WIDTH}
                  max={MAX_WIDTH}
                  step={1}
                  value={clampedWidth}
                  onPointerDown={() => {
                    isDraggingSliderRef.current = true;
                    cancelClose();
                  }}
                  onChange={(e) => onChangeWidth(Number(e.target.value))}
                  className="absolute inset-0 h-full w-full cursor-pointer opacity-0"
                />
              </div>
            </div>
          );
        })()}
      </div>

      {/* 笔触颜色二级菜单（悬浮或点击向上展开） */}
      <div
        className={`relative ${isEraser ? 'pointer-events-none opacity-40' : ''}`}
        onMouseEnter={() => !isEraser && openMenuByHover('color')}
        onMouseLeave={scheduleClose}
      >
        <button
          type="button"
          title={t('toolbar.strokeColor')}
          disabled={isEraser}
          onClick={() => {
            cancelClose();
            setOpenMenu((prev) => (prev === 'color' ? null : 'color'));
          }}
          className={getTriggerBtnCls(openMenu === 'color')}
        >
          <span
            className={`h-5 w-5 rounded-full border ${
              isDark && displayCurrentColor === '#F1F5F9' ? 'border-white/30' : 'border-black/15'
            }`}
            style={{ backgroundColor: displayCurrentColor }}
          />
          {renderChevron(openMenu === 'color')}
        </button>
        {openMenu === 'color' && (
          <div className="absolute bottom-full left-1/2 z-40 mb-3 w-[236px] -translate-x-1/2 rounded-xl border border-[var(--border-default)] bg-[var(--bg-elevated)] p-2.5 shadow-[var(--shadow-lg)] before:content-[''] before:absolute before:inset-x-0 before:-bottom-3 before:h-3">
            <div className="mb-1.5 px-0.5 text-[11px] font-medium text-[var(--fg-secondary)]">
              {t('toolbar.strokeColor')}
            </div>
            <div className="grid grid-cols-7 gap-1.5">
              {colorPresets.map((preset) => {
                const isDefaultPreset =
                  activeTool !== 'highlighter' && preset.stroke === '#1E293B';
                const swatchColor =
                  activeTool === 'highlighter'
                    ? preset.stroke
                    : resolveAdaptiveBoardColor(preset.stroke, isDark);
                const isActive =
                  currentColor === preset.stroke ||
                  (isDefaultPreset && isAdaptiveDefaultColor(currentColor));
                return (
                  <button
                    key={preset.stroke}
                    type="button"
                    title={
                      isDefaultPreset
                        ? isDark
                          ? t('toolbar.brightWhite')
                          : t('toolbar.inkBlack')
                        : preset.name
                    }
                    onClick={() => {
                      onChangeColor(preset.stroke);
                    }}
                    className={`h-5 w-5 rounded-full border transition-transform hover:scale-110 cursor-pointer ${
                      isActive
                        ? 'ring-2 ring-[var(--selection-accent)] ring-offset-1 ring-offset-[var(--bg-elevated)] border-transparent'
                        : isDark && swatchColor === '#F1F5F9'
                          ? 'border-white/30'
                          : 'border-black/15'
                    }`}
                    style={{ backgroundColor: swatchColor }}
                  />
                );
              })}
            </div>
            <CustomColorSection
              customColors={customColors}
              activeColor={currentColor}
              columns={7}
              openUpward
              isPickerOpen={customColorPickerOpen}
              onPickerOpenChange={handleBrushCustomColorPickerOpenChange}
              onDraggingChange={(dragging) => {
                isDraggingSliderRef.current = dragging;
                if (dragging) cancelClose();
              }}
              onApplyColor={(color) => onChangeColor(color)}
              onCommitCustomColor={(hex) => {
                setCustomColors((prev) => {
                  const next = addBoardCustomColor(prev, hex);
                  saveBoardCustomColors(next);
                  return next;
                });
              }}
              onDeleteColor={(hex) => {
                setCustomColors((prev) => {
                  const next = removeBoardCustomColor(prev, hex);
                  saveBoardCustomColors(next);
                  return next;
                });
              }}
            />
          </div>
        )}
      </div>

      {/* 关闭退出画笔模式 */}
      <button
        type="button"
        title={t('toolbar.exitPenMode')}
        aria-label={t('toolbar.exitPenModeAria')}
        onClick={onClose}
        className="ml-0.5 flex h-8 w-8 items-center justify-center rounded-full text-[var(--fg-secondary)] transition-colors hover:bg-[var(--bg-hover)] hover:text-[var(--fg-primary)] cursor-pointer"
      >
        <X className="h-4 w-4" />
      </button>
    </div>
  );
});
BoardBrushDock.displayName = 'BoardBrushDock';
