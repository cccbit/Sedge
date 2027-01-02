import React, { useEffect, useRef, useState } from 'react';
import { useTranslation } from '@sedge/i18n';
import { Node, mergeAttributes } from '@tiptap/core';
import {
  NodeViewWrapper,
  ReactNodeViewRenderer,
  type NodeViewProps,
} from '@tiptap/react';
import {
  AlignCenter,
  AlignLeft,
  AlignRight,
  AppWindow,
  Check,
  Copy,
  CreditCard,
  Crop,
  Download,
  Eye,
  FileArchive,
  FileAudio,
  FileSpreadsheet,
  FileText,
  FileVideo,
  Captions,
  Paperclip,
  RotateCcw,
  Trash2,
  X,
} from 'lucide-react';
import { extractAssetSubPathFromRef, getRevealInFileManagerLabel } from '@sedge/core';
import {
  AttachmentFullscreenModal,
  ImageAttachmentPreview,
  PdfAttachmentPreview,
  TextAttachmentPreview,
} from '@sedge/editor-shared';
/* ============================================================================
   4. SedgeImageNode 图片/附件块（仅存相对路径，绝不写 Base64；支持非破坏性就地裁剪）
   ============================================================================ */
export interface ImageCropRect {
  /** 相对原图自然宽高的归一化坐标（0..1） */
  x: number;
  y: number;
  w: number;
  h: number;
}

export interface SedgeImageNodeOptions {
  resolveAssetUrl?: (assetSubPath: string) => Promise<string | null>;
}

const FULL_CROP: ImageCropRect = { x: 0, y: 0, w: 1, h: 1 };
const MIN_CROP_SIZE = 0.06;

function clamp01(v: number, min = 0, max = 1): number {
  return Math.min(max, Math.max(min, v));
}

function normalizeCropRect(raw: unknown): ImageCropRect | null {
  if (!raw || typeof raw !== 'object') return null;
  const r = raw as Partial<ImageCropRect>;
  if (
    typeof r.x !== 'number' ||
    typeof r.y !== 'number' ||
    typeof r.w !== 'number' ||
    typeof r.h !== 'number' ||
    !Number.isFinite(r.x) ||
    !Number.isFinite(r.y) ||
    !Number.isFinite(r.w) ||
    !Number.isFinite(r.h)
  ) {
    return null;
  }
  const x = clamp01(r.x, 0, 1 - MIN_CROP_SIZE);
  const y = clamp01(r.y, 0, 1 - MIN_CROP_SIZE);
  const w = clamp01(r.w, MIN_CROP_SIZE, 1 - x);
  const h = clamp01(r.h, MIN_CROP_SIZE, 1 - y);
  return { x, y, w, h };
}

function isFullCrop(c: ImageCropRect | null): boolean {
  if (!c) return true;
  return c.x <= 0.002 && c.y <= 0.002 && c.w >= 0.998 && c.h >= 0.998;
}

function fitCropToRatio(
  natW: number,
  natH: number,
  targetRatio: number,
): ImageCropRect {
  const imgRatio = natW / Math.max(1, natH);
  let w = 1;
  let h = 1;
  if (targetRatio > imgRatio) {
    w = 1;
    h = imgRatio / targetRatio;
  } else {
    h = 1;
    w = targetRatio / imgRatio;
  }
  return { x: (1 - w) / 2, y: (1 - h) / 2, w, h };
}

type CropDragMode = 'move' | 'n' | 's' | 'e' | 'w' | 'nw' | 'ne' | 'sw' | 'se';

/**
 * 通用媒体描述就地编辑组件（图片 / 视频 / 附件复用）
 * 显式声明 caretColor、select-text 与指针事件隔离，彻底防止 ProseMirror 抢焦点或隐藏光标。
 */
function MediaCaptionField({
  caption,
  editing,
  draft,
  placeholder,
  align = 'center',
  editable,
  inputRef,
  onDraftChange,
  onStartEdit,
  onCommit,
  onCancel,
}: {
  caption: string;
  editing: boolean;
  draft: string;
  placeholder: string;
  align?: 'left' | 'center';
  editable: boolean;
  inputRef: React.RefObject<HTMLInputElement | null>;
  onDraftChange: (next: string) => void;
  onStartEdit: () => void;
  onCommit: () => void;
  onCancel: () => void;
}) {
  const { t } = useTranslation('document');
  if (editing && editable) {
    return (
      <input
        ref={inputRef}
        type="text"
        autoFocus
        value={draft}
        placeholder={placeholder}
        style={{ caretColor: 'var(--fg-primary)' }}
        onChange={(e) => onDraftChange(e.target.value)}
        onPointerDown={(e) => e.stopPropagation()}
        onMouseDown={(e) => e.stopPropagation()}
        onClick={(e) => e.stopPropagation()}
        onBlur={onCommit}
        onKeyDown={(e) => {
          e.stopPropagation();
          if (e.key === 'Enter' && !e.nativeEvent.isComposing) {
            e.preventDefault();
            onCommit();
          } else if (e.key === 'Escape') {
            e.preventDefault();
            onCancel();
          }
        }}
        className={`mt-1.5 w-full select-text rounded-md border border-[var(--border-default)] bg-[var(--bg-surface)] px-2.5 py-1 text-[12.5px] leading-relaxed text-[var(--fg-primary)] placeholder:text-[var(--fg-muted)]/70 selection:bg-blue-500/30 selection:text-[var(--fg-primary)] outline-none focus:border-[var(--accent)] ${
          align === 'left' ? 'text-left' : 'text-center'
        }`}
      />
    );
  }
  if (!caption.trim()) return null;
  return (
    <figcaption
      onPointerDown={(e) => e.stopPropagation()}
      onMouseDown={(e) => e.stopPropagation()}
      onClick={(e) => {
        if (!editable) return;
        const sel = window.getSelection();
        if (sel && sel.toString().length > 0) return;
        e.stopPropagation();
        onStartEdit();
      }}
      title={editable ? t('media.clickToEditCaption') : undefined}
      className={`mt-1.5 w-full select-text break-words text-[12.5px] leading-relaxed text-[var(--fg-muted)] selection:bg-blue-500/25 selection:text-[var(--fg-primary)] ${
        align === 'left' ? 'text-left px-1' : 'text-center'
      } ${editable ? 'cursor-text hover:text-[var(--fg-secondary)]' : ''}`}
    >
      {caption}
    </figcaption>
  );
}

function SedgeImageNodeView({
  node,
  updateAttributes,
  editor,
  extension,
  selected,
  deleteNode,
  getPos,
}: NodeViewProps) {
  const { t } = useTranslation('document');
  const assetPath = String(node.attrs.assetPath ?? '');
  const caption = String(node.attrs.caption ?? '');
  const widthPercent = Number(node.attrs.widthPercent ?? 100);
  const align = (node.attrs.align as 'left' | 'center' | 'right') || 'center';
  const savedCrop = normalizeCropRect(node.attrs.crop);
  const hasCrop = !isFullCrop(savedCrop);
  const [resolvedSrc, setResolvedSrc] = useState<string | null>(null);
  const [loadFailed, setLoadFailed] = useState(false);
  const [retryTick, setRetryTick] = useState(0);
  const [naturalSize, setNaturalSize] = useState<{ w: number; h: number } | null>(null);
  const [draggingWidth, setDraggingWidth] = useState<number | null>(null);
  const [active, setActive] = useState(false);
  const [editingCaption, setEditingCaption] = useState(false);
  const [captionDraft, setCaptionDraft] = useState(caption);
  const [cropping, setCropping] = useState(false);
  const [cropDraft, setCropDraft] = useState<ImageCropRect>(savedCrop ?? FULL_CROP);
  const [cropAspect, setCropAspect] = useState<'free' | '1:1' | '4:3' | '16:9'>('free');
  const [cropDragging, setCropDragging] = useState(false);
  const [fullscreenOpen, setFullscreenOpen] = useState(false);
  const [inViewport, setInViewport] = useState(() => typeof IntersectionObserver === 'undefined');
  const figureRef = React.useRef<HTMLDivElement | null>(null);
  const imgBoxRef = React.useRef<HTMLDivElement | null>(null);
  const captionInputRef = React.useRef<HTMLInputElement | null>(null);
  const imgPointerDownRef = React.useRef<{ x: number; y: number; wasSelected: boolean } | null>(null);

  useEffect(() => {
    if (inViewport) return;
    const el = figureRef.current;
    if (!el || typeof IntersectionObserver === 'undefined') {
      setInViewport(true);
      return;
    }
    const observer = new IntersectionObserver(
      (entries) => {
        if (entries[0]?.isIntersecting) {
          setInViewport(true);
          observer.disconnect();
        }
      },
      { rootMargin: '400px 0px' }
    );
    observer.observe(el);
    return () => observer.disconnect();
  }, [inViewport]);

  useEffect(() => {
    setNaturalSize(null);
  }, [resolvedSrc]);

  useEffect(() => {
    if (!editingCaption) {
      setCaptionDraft(caption);
    }
  }, [caption, editingCaption]);

  const enterCropMode = () => {
    if (!editor.isEditable || !resolvedSrc) return;
    setActive(true);
    setEditingCaption(false);
    setCropAspect('free');
    setCropDraft(savedCrop ?? FULL_CROP);
    setCropping(true);
  };

  const applyCrop = () => {
    const next = isFullCrop(cropDraft) ? null : {
      x: Math.round(cropDraft.x * 10000) / 10000,
      y: Math.round(cropDraft.y * 10000) / 10000,
      w: Math.round(cropDraft.w * 10000) / 10000,
      h: Math.round(cropDraft.h * 10000) / 10000,
    };
    updateAttributes({ crop: next });
    setCropping(false);
  };

  const cancelCrop = () => {
    setCropDraft(savedCrop ?? FULL_CROP);
    setCropping(false);
  };

  const applyCropRef = useRef(applyCrop);
  applyCropRef.current = applyCrop;
  const cancelCropRef = useRef(cancelCrop);
  cancelCropRef.current = cancelCrop;

  useEffect(() => {
    if (!cropping) return;
    const onKeyDown = (e: KeyboardEvent) => {
      if (e.key === 'Escape') {
        e.preventDefault();
        e.stopPropagation();
        cancelCropRef.current();
      } else if (e.key === 'Enter' && !e.isComposing) {
        e.preventDefault();
        e.stopPropagation();
        applyCropRef.current();
      }
    };
    window.addEventListener('keydown', onKeyDown, true);
    return () => window.removeEventListener('keydown', onKeyDown, true);
  }, [cropping]);

  const openCaptionEditor = () => {
    if (!editor.isEditable) return;
    setActive(true);
    setCaptionDraft(caption);
    setEditingCaption(true);
    window.requestAnimationFrame(() => {
      captionInputRef.current?.focus();
      captionInputRef.current?.select();
    });
  };

  const commitCaption = () => {
    const trimmed = captionDraft.trim();
    setEditingCaption(false);
    if (trimmed !== caption) {
      updateAttributes({ caption: trimmed });
    }
  };

  const resolver = (extension.options as SedgeImageNodeOptions).resolveAssetUrl;

  useEffect(() => {
    let cancelled = false;
    setLoadFailed(false);
    if (!assetPath) {
      setResolvedSrc(null);
      return;
    }
    if (!inViewport) return;
    if (/^https?:\/\//i.test(assetPath)) {
      setResolvedSrc(assetPath);
      return;
    }
    const subPath = extractAssetSubPathFromRef(assetPath);
    if (!subPath || !resolver) {
      setLoadFailed(true);
      return;
    }
    void resolver(subPath)
      .then((url) => {
        if (!cancelled) {
          if (url) setResolvedSrc(url);
          else setLoadFailed(true);
        }
      })
      .catch(() => {
        if (!cancelled) setLoadFailed(true);
      });
    return () => {
      cancelled = true;
    };
  }, [assetPath, resolver, retryTick, inViewport]);

  const selectThisNode = () => {
    setActive(true);
    if (typeof getPos === 'function') {
      const pos = getPos();
      if (typeof pos === 'number') {
        const sel = editor.state.selection as { from: number; to: number; node?: unknown };
        const alreadySelected = Boolean(sel.node && sel.from === pos);
        if (!alreadySelected) {
          editor.commands.setNodeSelection(pos);
        }
      }
    }
  };

  useEffect(() => {
    if (!active && !cropping) return;
    const onDocDown = (e: MouseEvent) => {
      if (figureRef.current && !figureRef.current.contains(e.target as globalThis.Node)) {
        setActive(false);
        if (cropping) setCropping(false);
      }
    };
    document.addEventListener('mousedown', onDocDown, true);
    return () => document.removeEventListener('mousedown', onDocDown, true);
  }, [active, cropping]);

  useEffect(() => {
    if (!active) return;
    const onSelectionUpdate = () => {
      if (editingCaption || cropping) return;
      const pos = typeof getPos === 'function' ? getPos() : null;
      const sel = editor.state.selection as { from: number; to: number; node?: unknown };
      const isThisNodeSelected = typeof pos === 'number' && Boolean(sel.node && sel.from === pos);
      if (!isThisNodeSelected) {
        setActive(false);
      }
    };
    editor.on('selectionUpdate', onSelectionUpdate);
    return () => {
      editor.off('selectionUpdate', onSelectionUpdate);
    };
  }, [editor, active, getPos, editingCaption, cropping]);

  const startCropDrag = (mode: CropDragMode, e: React.PointerEvent) => {
    const box = imgBoxRef.current;
    if (!box) return;
    e.preventDefault();
    e.stopPropagation();

    const bounds = box.getBoundingClientRect();
    if (bounds.width <= 0 || bounds.height <= 0) return;

    const startX = e.clientX;
    const startY = e.clientY;
    const initial = { ...cropDraft };
    const targetRatio =
      cropAspect === '1:1'
        ? 1
        : cropAspect === '4:3'
        ? 4 / 3
        : cropAspect === '16:9'
        ? 16 / 9
        : null;
    const imgRatio = naturalSize
      ? naturalSize.w / Math.max(1, naturalSize.h)
      : bounds.width / Math.max(1, bounds.height);
    const normRatio = targetRatio ? targetRatio / imgRatio : null;

    setCropDragging(true);

    const onMove = (moveEvent: PointerEvent) => {
      const dx = (moveEvent.clientX - startX) / bounds.width;
      const dy = (moveEvent.clientY - startY) / bounds.height;

      if (mode === 'move') {
        setCropDraft({
          x: clamp01(initial.x + dx, 0, 1 - initial.w),
          y: clamp01(initial.y + dy, 0, 1 - initial.h),
          w: initial.w,
          h: initial.h,
        });
        return;
      }

      let left = initial.x;
      let top = initial.y;
      let right = initial.x + initial.w;
      let bottom = initial.y + initial.h;

      if (mode.includes('w')) left = clamp01(initial.x + dx, 0, right - MIN_CROP_SIZE);
      if (mode.includes('e')) right = clamp01(initial.x + initial.w + dx, left + MIN_CROP_SIZE, 1);
      if (mode.includes('n')) top = clamp01(initial.y + dy, 0, bottom - MIN_CROP_SIZE);
      if (mode.includes('s')) bottom = clamp01(initial.y + initial.h + dy, top + MIN_CROP_SIZE, 1);

      if (normRatio !== null) {
        if (mode.length === 2) {
          let w = right - left;
          let h = w / normRatio;
          if (mode.includes('n')) {
            if (h > bottom) {
              h = bottom;
              w = h * normRatio;
            }
            top = bottom - h;
          } else {
            if (h > 1 - top) {
              h = 1 - top;
              w = h * normRatio;
            }
            bottom = top + h;
          }
          if (mode.includes('w')) left = right - w;
          else right = left + w;
        } else if (mode === 'w' || mode === 'e') {
          let w = right - left;
          let h = w / normRatio;
          const cy = (top + bottom) / 2;
          const maxH = Math.min(1, 2 * Math.min(cy, 1 - cy));
          if (h > Math.max(MIN_CROP_SIZE, maxH)) {
            h = Math.max(MIN_CROP_SIZE, maxH);
            w = h * normRatio;
          }
          top = clamp01(cy - h / 2, 0, 1 - h);
          bottom = top + h;
          if (mode === 'w') left = right - w;
          else right = left + w;
        } else {
          let h = bottom - top;
          let w = h * normRatio;
          const cx = (left + right) / 2;
          const maxW = Math.min(1, 2 * Math.min(cx, 1 - cx));
          if (w > Math.max(MIN_CROP_SIZE, maxW)) {
            w = Math.max(MIN_CROP_SIZE, maxW);
            h = w / normRatio;
          }
          left = clamp01(cx - w / 2, 0, 1 - w);
          right = left + w;
          if (mode === 'n') top = bottom - h;
          else bottom = top + h;
        }
      }

      setCropDraft({
        x: clamp01(left, 0, 1 - MIN_CROP_SIZE),
        y: clamp01(top, 0, 1 - MIN_CROP_SIZE),
        w: clamp01(right - left, MIN_CROP_SIZE, 1),
        h: clamp01(bottom - top, MIN_CROP_SIZE, 1),
      });
    };

    const onUp = () => {
      window.removeEventListener('pointermove', onMove);
      window.removeEventListener('pointerup', onUp);
      setCropDragging(false);
    };

    window.addEventListener('pointermove', onMove);
    window.addEventListener('pointerup', onUp);
  };

  const selectCropAspect = (aspect: 'free' | '1:1' | '4:3' | '16:9') => {
    setCropAspect(aspect);
    if (aspect === 'free') return;
    const ratio = aspect === '1:1' ? 1 : aspect === '4:3' ? 4 / 3 : 16 / 9;
    const natW = naturalSize?.w ?? imgBoxRef.current?.clientWidth ?? 1;
    const natH = naturalSize?.h ?? imgBoxRef.current?.clientHeight ?? 1;
    setCropDraft(fitCropToRatio(natW, natH, ratio));
  };

  const startCornerResize = (corner: 'nw' | 'ne' | 'sw' | 'se', e: React.MouseEvent) => {
    if (!editor.isEditable) return;
    e.preventDefault();
    e.stopPropagation();
    setActive(true);

    const containerEl = figureRef.current?.parentElement;
    const containerWidth = containerEl?.getBoundingClientRect().width || 680;
    const startX = e.clientX;
    const startPct = widthPercent;
    const isLeft = corner === 'nw' || corner === 'sw';
    const multiplier = align === 'center' ? 2 : 1;
    let latestPct = startPct;

    const onMouseMove = (moveEvent: MouseEvent) => {
      const deltaX = moveEvent.clientX - startX;
      const signedDelta = isLeft ? -deltaX : deltaX;
      const deltaPct = ((signedDelta * multiplier) / containerWidth) * 100;
      latestPct = Math.round(Math.min(100, Math.max(15, startPct + deltaPct)));
      setDraggingWidth(latestPct);
    };

    const onMouseUp = () => {
      window.removeEventListener('mousemove', onMouseMove);
      window.removeEventListener('mouseup', onMouseUp);
      setDraggingWidth(null);
      if (latestPct !== startPct) {
        updateAttributes({ widthPercent: latestPct });
      }
    };

    window.addEventListener('mousemove', onMouseMove);
    window.addEventListener('mouseup', onMouseUp);
  };

  const displayWidth = draggingWidth ?? widthPercent;
  const isSelected = selected || active || draggingWidth !== null;
  const alignClass = align === 'left' ? 'mr-auto' : align === 'right' ? 'ml-auto' : 'mx-auto';
  const presets = [25, 50, 75, 100] as const;

  return (
    <NodeViewWrapper
      className="sedge-rt-image-figure my-3"
      data-block-id={node.attrs.blockId ?? undefined}
      contentEditable={false}
    >
      <div
        ref={figureRef}
        onClick={selectThisNode}
        onContextMenu={() => {
          selectThisNode();
        }}
        className={`group relative flex flex-col ${alignClass}`}
        style={{ width: `${displayWidth}%` }}
      >
        {/* 顶部悬浮快捷调节工具条（裁剪模式下无缝切换为就地裁剪控制条） */}
        {editor.isEditable && resolvedSrc && !cropping && (
          <div
            data-no-block-drag="true"
            data-drag-ghost-omit="true"
            onMouseDown={(e) => e.stopPropagation()}
            className={`absolute bottom-full z-40 pb-2.5 transition-opacity ${align === 'left' ? 'left-0' : align === 'right' ? 'right-0' : 'left-1/2 -translate-x-1/2'} ${
              isSelected ? 'opacity-100 pointer-events-auto' : 'opacity-0 pointer-events-none group-hover:opacity-100 group-hover:pointer-events-auto'
            }`}
          >
            <div className="flex items-center gap-1 whitespace-nowrap rounded-xl border border-[var(--border-default)] bg-[var(--bg-elevated)] px-2 py-1.5 text-[12.5px] text-[var(--fg-primary)] shadow-[var(--shadow-lg)]">
            <button
              type="button"
              title={t('media.alignLeft')}
              onClick={() => updateAttributes({ align: 'left' })}
              className={`flex h-8 w-8 items-center justify-center rounded-lg transition-colors cursor-pointer ${
                align === 'left' ? 'bg-[var(--bg-hover)] text-[var(--fg-primary)]' : 'text-[var(--fg-secondary)] hover:bg-[var(--bg-hover)]'
              }`}
            >
              <AlignLeft className="h-[18px] w-[18px]" />
            </button>
            <button
              type="button"
              title={t('media.alignCenter')}
              onClick={() => updateAttributes({ align: 'center' })}
              className={`flex h-8 w-8 items-center justify-center rounded-lg transition-colors cursor-pointer ${
                align === 'center' ? 'bg-[var(--bg-hover)] text-[var(--fg-primary)]' : 'text-[var(--fg-secondary)] hover:bg-[var(--bg-hover)]'
              }`}
            >
              <AlignCenter className="h-[18px] w-[18px]" />
            </button>
            <button
              type="button"
              title={t('media.alignRight')}
              onClick={() => updateAttributes({ align: 'right' })}
              className={`flex h-8 w-8 items-center justify-center rounded-lg transition-colors cursor-pointer ${
                align === 'right' ? 'bg-[var(--bg-hover)] text-[var(--fg-primary)]' : 'text-[var(--fg-secondary)] hover:bg-[var(--bg-hover)]'
              }`}
            >
              <AlignRight className="h-[18px] w-[18px]" />
            </button>

            <span className="mx-1 h-5 w-px bg-[var(--border-subtle)]" />

            {presets.map((pct) => (
              <button
                key={pct}
                type="button"
                onClick={() => updateAttributes({ widthPercent: pct })}
                className={`h-8 rounded-lg px-2 text-[12.5px] font-medium transition-colors cursor-pointer ${
                  widthPercent === pct
                    ? 'bg-[var(--bg-hover)] text-[var(--fg-primary)] font-semibold'
                    : 'text-[var(--fg-secondary)] hover:bg-[var(--bg-hover)]'
                }`}
              >
                {pct}%
              </button>
            ))}

            <span className="mx-1 h-5 w-px bg-[var(--border-subtle)]" />

            <button
              type="button"
              title={caption.trim() ? t('media.editCaption') : t('media.addCaption')}
              onClick={() => {
                if (editingCaption && !captionDraft.trim() && !caption.trim()) {
                  setEditingCaption(false);
                  return;
                }
                openCaptionEditor();
              }}
              className={`flex h-8 w-8 items-center justify-center rounded-lg transition-colors cursor-pointer ${
                editingCaption || caption.trim()
                  ? 'bg-[var(--bg-hover)] text-[var(--fg-primary)]'
                  : 'text-[var(--fg-secondary)] hover:bg-[var(--bg-hover)]'
              }`}
            >
              <Captions className="h-[18px] w-[18px]" />
            </button>
            <button
              type="button"
              title={hasCrop ? t('media.adjustCrop') : t('media.cropImage')}
              onClick={enterCropMode}
              className={`flex h-8 w-8 items-center justify-center rounded-lg transition-colors cursor-pointer ${
                hasCrop
                  ? 'bg-[var(--accent-soft)] text-[var(--accent)]'
                  : 'text-[var(--fg-secondary)] hover:bg-[var(--bg-hover)] hover:text-[var(--fg-primary)]'
              }`}
            >
              <Crop className="h-[18px] w-[18px]" />
            </button>
            <button
              type="button"
              title={t('media.copyImagePath')}
              onClick={() => {
                void navigator.clipboard?.writeText(assetPath);
              }}
              className="flex h-8 w-8 items-center justify-center rounded-lg text-[var(--fg-secondary)] transition-colors hover:bg-[var(--bg-hover)] cursor-pointer"
            >
              <Copy className="h-[18px] w-[18px]" />
            </button>
            <button
              type="button"
              title={t('media.deleteImage')}
              onClick={() => deleteNode()}
              className="flex h-8 w-8 items-center justify-center rounded-lg text-[var(--fg-secondary)] transition-colors hover:bg-red-500/10 hover:text-red-500 cursor-pointer"
            >
              <Trash2 className="h-[18px] w-[18px]" />
            </button>
            </div>
          </div>
        )}

        {/* 就地裁剪控制条 */}
        {editor.isEditable && resolvedSrc && cropping && (
          <div
            data-no-block-drag="true"
            data-drag-ghost-omit="true"
            onMouseDown={(e) => e.stopPropagation()}
            className={`absolute bottom-full z-40 pb-2.5 ${align === 'left' ? 'left-0' : align === 'right' ? 'right-0' : 'left-1/2 -translate-x-1/2'}`}
          >
            <div className="flex items-center gap-1 whitespace-nowrap rounded-xl border border-[var(--border-default)] bg-[var(--bg-elevated)] px-2 py-1.5 text-[12.5px] text-[var(--fg-primary)] shadow-[var(--shadow-lg)]">
            {(['free', '1:1', '4:3', '16:9'] as const).map((ratioKey) => (
              <button
                key={ratioKey}
                type="button"
                onClick={() => selectCropAspect(ratioKey)}
                className={`h-8 rounded-lg px-2.5 text-[12.5px] font-medium transition-colors cursor-pointer ${
                  cropAspect === ratioKey
                    ? 'bg-[var(--bg-active)] text-[var(--fg-primary)] font-semibold'
                    : 'text-[var(--fg-secondary)] hover:bg-[var(--bg-hover)]'
                }`}
              >
                {ratioKey === 'free' ? t('media.cropFree') : ratioKey}
              </button>
            ))}

            <span className="mx-1 h-5 w-px bg-[var(--border-subtle)]" />

            <button
              type="button"
              title={t('media.restoreFullImage')}
              onClick={() => {
                setCropAspect('free');
                setCropDraft(FULL_CROP);
              }}
              className="flex h-8 items-center gap-1.5 rounded-lg px-2.5 text-[12.5px] text-[var(--fg-secondary)] transition-colors hover:bg-[var(--bg-hover)] hover:text-[var(--fg-primary)] cursor-pointer"
            >
              <RotateCcw className="h-3.5 w-3.5" />
              <span>{t('common.restore')}</span>
            </button>
            <button
              type="button"
              title={t('media.cancelCrop')}
              onClick={cancelCrop}
              className="flex h-8 items-center gap-1.5 rounded-lg px-2.5 text-[12.5px] text-[var(--fg-secondary)] transition-colors hover:bg-[var(--bg-hover)] hover:text-[var(--fg-primary)] cursor-pointer"
            >
              <X className="h-3.5 w-3.5" />
              <span>{t('common.cancel')}</span>
            </button>
            <button
              type="button"
              title={t('media.applyCrop')}
              onClick={applyCrop}
              className="flex h-8 items-center gap-1.5 rounded-lg bg-[var(--accent)] px-3 text-[12.5px] font-medium text-[var(--accent-fg)] transition-colors hover:bg-[var(--accent-hover)] cursor-pointer"
            >
              <Check className="h-3.5 w-3.5" />
              <span>{t('common.done')}</span>
            </button>
            </div>
          </div>
        )}

        <div
          ref={imgBoxRef}
          data-no-block-drag={cropping ? 'true' : undefined}
          onPointerDown={(e) => {
            if (e.button !== 0 || cropping) return;
            imgPointerDownRef.current = {
              x: e.clientX,
              y: e.clientY,
              wasSelected: isSelected,
            };
          }}
          onClick={(e) => {
            if (cropping || !resolvedSrc) return;
            const down = imgPointerDownRef.current;
            imgPointerDownRef.current = null;
            const moved = down ? Math.hypot(e.clientX - down.x, e.clientY - down.y) > 5 : false;
            if (moved) return;
            if (!editor.isEditable || down?.wasSelected) {
              e.stopPropagation();
              setFullscreenOpen(true);
            }
          }}
          className={`relative w-full overflow-hidden transition-shadow ${
            !cropping && resolvedSrc
              ? isSelected || !editor.isEditable
                ? 'cursor-zoom-in'
                : 'cursor-grab active:cursor-grabbing'
              : ''
          } ${
            cropping
              ? 'ring-1 ring-[var(--border-default)]'
              : isSelected
              ? 'ring-[1.5px] ring-[#2563eb]'
              : 'group-hover:ring-1 group-hover:ring-[#2563eb]/60'
          }`}
          style={
            !cropping && hasCrop && savedCrop && naturalSize
              ? {
                  aspectRatio: `${(naturalSize.w * savedCrop.w) / Math.max(1, naturalSize.h * savedCrop.h)}`,
                }
              : undefined
          }
        >
          {resolvedSrc ? (
            <img
              src={resolvedSrc}
              alt={caption || ''}
              loading="lazy"
              decoding="async"
              draggable={false}
              onLoad={(e) => {
                const el = e.currentTarget;
                if (el.naturalWidth > 0 && el.naturalHeight > 0) {
                  setNaturalSize({ w: el.naturalWidth, h: el.naturalHeight });
                }
              }}
              onError={() => {
                setResolvedSrc(null);
                setLoadFailed(true);
              }}
              className="block select-none"
              style={
                !cropping && hasCrop && savedCrop
                  ? {
                      width: `${(1 / savedCrop.w) * 100}%`,
                      maxWidth: 'none',
                      transform: `translate(${-(savedCrop.x * 100)}%, ${-(savedCrop.y * 100)}%)`,
                    }
                  : {
                      width: '100%',
                      objectFit: 'contain',
                    }
              }
            />
          ) : (
            <div className="flex w-full flex-col items-center justify-center gap-2 rounded-lg border border-dashed border-[var(--border-default)] bg-[var(--bg-muted)]/40 px-4 py-7 text-xs text-[var(--fg-muted)]">
              <span>{loadFailed ? t('media.imageLoadFailed') : t('media.loadingLocalAsset')}</span>
              {loadFailed && assetPath && (
                <span className="max-w-full truncate font-mono text-[11px] opacity-75">
                  {assetPath}
                </span>
              )}
              {loadFailed && (
                <div className="mt-1 flex items-center gap-2">
                  <button
                    type="button"
                    onClick={(e) => {
                      e.stopPropagation();
                      setLoadFailed(false);
                      setRetryTick((t) => t + 1);
                    }}
                    className="rounded-md border border-[var(--border-default)] bg-[var(--bg-surface)] px-2.5 py-1 text-[11px] text-[var(--fg-primary)] hover:bg-[var(--bg-hover)] cursor-pointer"
                  >
                    {t('common.retry')}
                  </button>
                  {editor.isEditable && (
                    <button
                      type="button"
                      onClick={(e) => {
                        e.stopPropagation();
                        deleteNode();
                      }}
                      className="rounded-md border border-[var(--danger)]/30 bg-[var(--danger-soft)] px-2.5 py-1 text-[11px] text-[var(--danger)] hover:opacity-90 cursor-pointer"
                    >
                      {t('media.deleteImage')}
                    </button>
                  )}
                </div>
              )}
            </div>
          )}

          {/* 就地非破坏性裁剪浮层 */}
          {cropping && resolvedSrc && (
            <>
              <div
                className="pointer-events-none absolute inset-x-0 top-0 bg-black/50"
                style={{ height: `${cropDraft.y * 100}%` }}
              />
              <div
                className="pointer-events-none absolute inset-x-0 bottom-0 bg-black/50"
                style={{ height: `${(1 - cropDraft.y - cropDraft.h) * 100}%` }}
              />
              <div
                className="pointer-events-none absolute left-0 bg-black/50"
                style={{
                  top: `${cropDraft.y * 100}%`,
                  height: `${cropDraft.h * 100}%`,
                  width: `${cropDraft.x * 100}%`,
                }}
              />
              <div
                className="pointer-events-none absolute right-0 bg-black/50"
                style={{
                  top: `${cropDraft.y * 100}%`,
                  height: `${cropDraft.h * 100}%`,
                  width: `${(1 - cropDraft.x - cropDraft.w) * 100}%`,
                }}
              />

              <div
                onPointerDown={(e) => startCropDrag('move', e)}
                style={{
                  left: `${cropDraft.x * 100}%`,
                  top: `${cropDraft.y * 100}%`,
                  width: `${cropDraft.w * 100}%`,
                  height: `${cropDraft.h * 100}%`,
                }}
                className="absolute z-20 cursor-move border-[1.5px] border-white shadow-[0_0_0_1px_rgba(0,0,0,0.3)]"
              >
                {/* 三分法辅助线 */}
                <div
                  className={`pointer-events-none absolute inset-0 transition-opacity ${
                    cropDragging ? 'opacity-80' : 'opacity-40'
                  }`}
                >
                  <div className="absolute inset-y-0 left-1/3 w-px bg-white/75" />
                  <div className="absolute inset-y-0 left-2/3 w-px bg-white/75" />
                  <div className="absolute inset-x-0 top-1/3 h-px bg-white/75" />
                  <div className="absolute inset-x-0 top-2/3 h-px bg-white/75" />
                </div>

                {/* 四角 L 型手柄 */}
                <div
                  onPointerDown={(e) => startCropDrag('nw', e)}
                  className="absolute -left-[2px] -top-[2px] h-3.5 w-3.5 cursor-nwse-resize border-l-[3px] border-t-[3px] border-white drop-shadow"
                />
                <div
                  onPointerDown={(e) => startCropDrag('ne', e)}
                  className="absolute -right-[2px] -top-[2px] h-3.5 w-3.5 cursor-nesw-resize border-r-[3px] border-t-[3px] border-white drop-shadow"
                />
                <div
                  onPointerDown={(e) => startCropDrag('sw', e)}
                  className="absolute -bottom-[2px] -left-[2px] h-3.5 w-3.5 cursor-nesw-resize border-b-[3px] border-l-[3px] border-white drop-shadow"
                />
                <div
                  onPointerDown={(e) => startCropDrag('se', e)}
                  className="absolute -bottom-[2px] -right-[2px] h-3.5 w-3.5 cursor-nwse-resize border-b-[3px] border-r-[3px] border-white drop-shadow"
                />

                {/* 四边胶囊手柄 */}
                <div
                  onPointerDown={(e) => startCropDrag('n', e)}
                  className="absolute -top-1 left-1/2 h-1.5 w-6 -translate-x-1/2 cursor-ns-resize rounded-full bg-white shadow"
                />
                <div
                  onPointerDown={(e) => startCropDrag('s', e)}
                  className="absolute -bottom-1 left-1/2 h-1.5 w-6 -translate-x-1/2 cursor-ns-resize rounded-full bg-white shadow"
                />
                <div
                  onPointerDown={(e) => startCropDrag('w', e)}
                  className="absolute -left-1 top-1/2 h-6 w-1.5 -translate-y-1/2 cursor-ew-resize rounded-full bg-white shadow"
                />
                <div
                  onPointerDown={(e) => startCropDrag('e', e)}
                  className="absolute -right-1 top-1/2 h-6 w-1.5 -translate-y-1/2 cursor-ew-resize rounded-full bg-white shadow"
                />
              </div>
            </>
          )}

          {/* 四个角拖拽缩放控制柄（非裁剪模式） */}
          {editor.isEditable && resolvedSrc && !cropping && (
            <>
              <div
                data-no-block-drag="true"
                data-drag-ghost-omit="true"
                onMouseDown={(e) => startCornerResize('nw', e)}
                title={t('media.dragResizeNW')}
                className={`absolute -left-1.5 -top-1.5 z-10 h-3 w-3 rounded-full border-[1.5px] border-[#2563eb] bg-white shadow-sm transition-opacity cursor-nwse-resize ${
                  isSelected ? 'opacity-100' : 'opacity-0 group-hover:opacity-100'
                }`}
              />
              <div
                data-no-block-drag="true"
                data-drag-ghost-omit="true"
                onMouseDown={(e) => startCornerResize('ne', e)}
                title={t('media.dragResizeNE')}
                className={`absolute -right-1.5 -top-1.5 z-10 h-3 w-3 rounded-full border-[1.5px] border-[#2563eb] bg-white shadow-sm transition-opacity cursor-nesw-resize ${
                  isSelected ? 'opacity-100' : 'opacity-0 group-hover:opacity-100'
                }`}
              />
              <div
                data-no-block-drag="true"
                data-drag-ghost-omit="true"
                onMouseDown={(e) => startCornerResize('sw', e)}
                title={t('media.dragResizeSW')}
                className={`absolute -bottom-1.5 -left-1.5 z-10 h-3 w-3 rounded-full border-[1.5px] border-[#2563eb] bg-white shadow-sm transition-opacity cursor-nesw-resize ${
                  isSelected ? 'opacity-100' : 'opacity-0 group-hover:opacity-100'
                }`}
              />
              <div
                data-no-block-drag="true"
                data-drag-ghost-omit="true"
                onMouseDown={(e) => startCornerResize('se', e)}
                title={t('media.dragResizeSE')}
                className={`absolute -bottom-1.5 -right-1.5 z-10 h-3 w-3 rounded-full border-[1.5px] border-[#2563eb] bg-white shadow-sm transition-opacity cursor-nwse-resize ${
                  isSelected ? 'opacity-100' : 'opacity-0 group-hover:opacity-100'
                }`}
              />
            </>
          )}

          {/* 拖拽时实时显示缩放比例 */}
          {draggingWidth !== null && (
            <div className="pointer-events-none absolute right-2 top-2 rounded-md bg-black/70 px-2 py-0.5 text-[11px] font-medium text-white">
              {draggingWidth}%
            </div>
          )}
        </div>

        {/* 图片文字描述：点击顶部“增加描述”按钮或已有描述后可就地编辑 */}
        <MediaCaptionField
          caption={caption}
          editing={editingCaption}
          draft={captionDraft}
          placeholder={t('media.captionPlaceholder')}
          editable={editor.isEditable}
          inputRef={captionInputRef}
          onDraftChange={setCaptionDraft}
          onStartEdit={openCaptionEditor}
          onCommit={commitCaption}
          onCancel={() => {
            setCaptionDraft(caption);
            setEditingCaption(false);
          }}
        />
      </div>

      {resolvedSrc && (
        <AttachmentFullscreenModal
          open={fullscreenOpen}
          kind="image"
          srcUrl={resolvedSrc}
          fileName={caption.trim() || assetPath.split('/').pop() || t('media.imagePreview')}
          icon={<ImageFileBadgeIcon className="h-4 w-3.5 shrink-0" />}
          onDownload={() => {
            const a = document.createElement('a');
            a.href = resolvedSrc;
            a.download = assetPath.split('/').pop() || 'image.png';
            a.click();
          }}
          onClose={() => setFullscreenOpen(false)}
        />
      )}
    </NodeViewWrapper>
  );
}

export const SedgeImageNode = Node.create<SedgeImageNodeOptions>({
  name: 'sedgeImage',
  group: 'block',
  atom: true,

  addOptions() {
    return {
      resolveAssetUrl: undefined,
    };
  },

  addAttributes() {
    return {
      assetPath: {
        default: '',
        parseHTML: (el) => el.getAttribute('data-asset-path') || el.getAttribute('assetPath') || el.getAttribute('assetpath') || '',
      },
      caption: {
        default: '',
        parseHTML: (el) => el.getAttribute('data-caption') || el.getAttribute('caption') || '',
      },
      widthPercent: {
        default: 100,
        parseHTML: (el) => {
          const raw = el.getAttribute('data-width-percent') || el.getAttribute('widthPercent') || el.getAttribute('widthpercent');
          const n = raw ? Number(raw) : 100;
          return Number.isFinite(n) && n >= 10 && n <= 100 ? n : 100;
        },
      },
      align: {
        default: 'center',
        parseHTML: (el) => el.getAttribute('data-align') || el.getAttribute('align') || 'center',
      },
      crop: { default: null },
    };
  },

  parseHTML() {
    return [{ tag: 'figure[data-sedge-image]' }];
  },

  renderHTML({ HTMLAttributes }) {
    return ['figure', mergeAttributes(HTMLAttributes, { 'data-sedge-image': '' })];
  },

  addNodeView() {
    return ReactNodeViewRenderer(SedgeImageNodeView);
  },
});

/* ============================================================================
   7. SedgeVideoNode 兼容旧版视频块（统一按附件卡片/文字视图处理，不再支持内嵌播放与宽高/对齐调节）
   ============================================================================ */
export interface SedgeVideoNodeOptions {
  resolveAssetUrl?: (assetSubPath: string) => Promise<string | null>;
  checkAssetExists?: (assetSubPath: string) => Promise<boolean>;
  onRevealAsset?: (assetSubPath: string) => void;
  onOpenAsset?: (assetSubPath: string) => void;
  onDeleteAsset?: (assetSubPath: string) => void;
}

function formatBytesLabel(bytes: number): string {
  if (!Number.isFinite(bytes) || bytes <= 0) return '';
  if (bytes < 1024) return `${bytes} B`;
  if (bytes < 1024 * 1024) return `${(bytes / 1024).toFixed(1)} KB`;
  return `${(bytes / (1024 * 1024)).toFixed(1)} MB`;
}

export const SedgeVideoNode = Node.create<SedgeVideoNodeOptions>({
  name: 'sedgeVideo',
  group: 'block',
  atom: true,

  addOptions() {
    return {
      resolveAssetUrl: undefined,
      checkAssetExists: undefined,
      onRevealAsset: undefined,
      onOpenAsset: undefined,
      onDeleteAsset: undefined,
    };
  },

  addAttributes() {
    return {
      assetPath: { default: '' },
      fileName: { default: '' },
      mimeType: { default: '' },
      caption: { default: '' },
      widthPercent: { default: 100 },
      align: { default: 'center' },
      sizeBytes: { default: 0 },
      viewMode: { default: 'card' },
    };
  },

  parseHTML() {
    return [{ tag: 'figure[data-sedge-video]' }];
  },

  renderHTML({ HTMLAttributes }) {
    return ['figure', mergeAttributes(HTMLAttributes, { 'data-sedge-video': '' })];
  },

  addNodeView() {
    return ReactNodeViewRenderer(SedgeFileNodeView);
  },
});

/* ============================================================================
   8. SedgeFileNode 通用附件文件卡片块（仅存相对路径，支持一键下载与类型识别）
   ============================================================================ */
export interface SedgeFileNodeOptions {
  resolveAssetUrl?: (assetSubPath: string) => Promise<string | null>;
  checkAssetExists?: (assetSubPath: string) => Promise<boolean>;
  onRevealAsset?: (assetSubPath: string) => void;
  onOpenAsset?: (assetSubPath: string) => void;
  onDeleteAsset?: (assetSubPath: string) => void;
}

function isVideoAttachment(fileName: string, mimeType: string): boolean {
  if (mimeType.toLowerCase().startsWith('video/')) return true;
  const ext = fileName.split('.').pop()?.toLowerCase() ?? '';
  return ['mp4', 'webm', 'mov', 'mkv', 'm4v', 'ogv', 'avi', 'flv', 'wmv'].includes(ext);
}

function isImageAttachment(fileName: string, mimeType: string): boolean {
  if (mimeType.toLowerCase().startsWith('image/')) return true;
  const ext = fileName.split('.').pop()?.toLowerCase() ?? '';
  return [
    'png',
    'jpg',
    'jpeg',
    'gif',
    'webp',
    'svg',
    'bmp',
    'ico',
    'avif',
    'heic',
    'heif',
    'tif',
    'tiff',
  ].includes(ext);
}

function isPdfAttachment(fileName: string, mimeType: string): boolean {
  if (mimeType.toLowerCase() === 'application/pdf') return true;
  const ext = fileName.split('.').pop()?.toLowerCase() ?? '';
  return ext === 'pdf';
}

function isTextAttachment(fileName: string, mimeType: string): boolean {
  const mime = mimeType.toLowerCase();
  if (
    mime.startsWith('text/') ||
    mime === 'application/json' ||
    mime === 'application/xml' ||
    mime === 'application/yaml' ||
    mime === 'application/x-yaml' ||
    mime === 'application/toml' ||
    mime === 'application/javascript' ||
    mime === 'application/rtf'
  ) {
    return true;
  }
  const ext = fileName.split('.').pop()?.toLowerCase() ?? '';
  return [
    'txt',
    'md',
    'markdown',
    'mdx',
    'json',
    'jsonc',
    'xml',
    'yaml',
    'yml',
    'toml',
    'ini',
    'cfg',
    'conf',
    'env',
    'csv',
    'tsv',
    'log',
    'rtf',
    'sql',
    'sh',
    'bash',
    'zsh',
    'ps1',
    'bat',
    'cmd',
    'js',
    'mjs',
    'cjs',
    'jsx',
    'ts',
    'mts',
    'cts',
    'tsx',
    'css',
    'scss',
    'sass',
    'less',
    'html',
    'htm',
    'py',
    'rs',
    'go',
    'java',
    'kt',
    'c',
    'h',
    'cpp',
    'hpp',
    'cs',
    'rb',
    'php',
    'swift',
    'vue',
    'svelte',
  ].includes(ext);
}

export function TextViewIcon({ className, strokeWidth = 1.85 }: { className?: string; strokeWidth?: number }) {
  return (
    <svg
      viewBox="0 0 24 24"
      fill="none"
      stroke="currentColor"
      strokeWidth={strokeWidth}
      strokeLinecap="round"
      strokeLinejoin="round"
      aria-hidden="true"
      className={className}
    >
      <rect x="3" y="7.5" width="6.5" height="9" rx="1.5" />
      <path d="M12.5 12h8.5" />
    </svg>
  );
}

function PdfFileBadgeIcon({ className }: { className: string }) {
  return (
    <svg viewBox="0 0 36 40" fill="none" aria-hidden="true" className={className}>
      <path
        d="M6 2C3.79086 2 2 3.79086 2 6V34C2 36.2091 3.79086 38 6 38H30C32.2091 38 34 36.2091 34 34V12L24 2H6Z"
        fill="#F14B3E"
      />
      <path d="M24 2V9C24 10.6569 25.3431 12 27 12H34L24 2Z" fill="#D1382C" />
      <path
        d="M17.2 15.2C18.3 15.2 18.6 17.6 17.6 20.6C16.5 23.8 14.3 27.6 12.1 29.8C10.9 31.0 9.6 31.2 9.2 30.3C8.8 29.3 10.2 27.8 13.0 26.5C16.3 25.0 20.8 23.9 24.3 23.9C26.5 23.9 27.8 24.6 27.6 25.7C27.4 26.8 25.6 27.2 23.4 26.3C20.5 25.1 17.6 22.3 16.5 19.3C15.8 17.2 16.1 15.2 17.2 15.2Z"
        stroke="white"
        strokeWidth="2.1"
        strokeLinecap="round"
        strokeLinejoin="round"
      />
    </svg>
  );
}

export function isCodeAttachment(fileName: string, mimeType: string): boolean {
  const ext = fileName.split('.').pop()?.toLowerCase() ?? '';
  if (
    [
      'html',
      'htm',
      'js',
      'jsx',
      'ts',
      'tsx',
      'mjs',
      'cjs',
      'css',
      'scss',
      'sass',
      'less',
      'json',
      'jsonc',
      'xml',
      'yaml',
      'yml',
      'toml',
      'py',
      'rs',
      'go',
      'java',
      'c',
      'h',
      'cpp',
      'hpp',
      'cc',
      'cs',
      'php',
      'rb',
      'swift',
      'kt',
      'dart',
      'sh',
      'bash',
      'zsh',
      'ps1',
      'sql',
      'vue',
      'svelte',
      'graphql',
      'dockerfile',
    ].includes(ext)
  ) {
    return true;
  }
  const lowerMime = mimeType.toLowerCase();
  return (
    lowerMime === 'text/html' ||
    lowerMime === 'text/css' ||
    lowerMime === 'text/javascript' ||
    lowerMime === 'application/javascript' ||
    lowerMime === 'application/json' ||
    lowerMime === 'application/xml' ||
    lowerMime === 'text/x-python'
  );
}

export function CodeFileBadgeIcon({ className }: { className?: string }) {
  return (
    <svg viewBox="0 0 36 40" fill="none" aria-hidden="true" className={className}>
      <path
        d="M6 2C3.79086 2 2 3.79086 2 6V34C2 36.2091 3.79086 38 6 38H30C32.2091 38 34 36.2091 34 34V12L24 2H6Z"
        fill="var(--doc-code-icon, #2962ff)"
      />
      <path
        d="M24 2V9C24 10.6569 25.3431 12 27 12H34L24 2Z"
        fill="var(--doc-code-icon-fold, #1947c2)"
      />
      <path
        d="M13.2 19.2L8.8 23.6L13.2 28"
        stroke="white"
        strokeOpacity="0.96"
        strokeWidth="2.4"
        strokeLinecap="round"
        strokeLinejoin="round"
      />
      <path
        d="M19.5 16.8L16.5 30.4"
        stroke="white"
        strokeOpacity="0.96"
        strokeWidth="2.4"
        strokeLinecap="round"
      />
      <path
        d="M22.8 19.2L27.2 23.6L22.8 28"
        stroke="white"
        strokeOpacity="0.96"
        strokeWidth="2.4"
        strokeLinecap="round"
        strokeLinejoin="round"
      />
    </svg>
  );
}

function ImageFileBadgeIcon({ className }: { className: string }) {
  return (
    <svg viewBox="0 0 36 40" fill="none" aria-hidden="true" className={className}>
      <path
        d="M6 2C3.79086 2 2 3.79086 2 6V34C2 36.2091 3.79086 38 6 38H30C32.2091 38 34 36.2091 34 34V12L24 2H6Z"
        fill="var(--doc-image-icon, #00b8a3)"
      />
      <path
        d="M24 2V9C24 10.6569 25.3431 12 27 12H34L24 2Z"
        fill="var(--doc-image-icon-fold, #66dfd0)"
      />
      <circle cx="23.8" cy="18.2" r="2.8" fill="white" fillOpacity="0.96" />
      <path
        d="M8.1 31.4C7.25 31.4 6.78 30.42 7.3 29.75L13.45 22.0C13.9 21.44 14.75 21.44 15.2 22.0L19.2 27.1L21.35 24.6C21.8 24.08 22.6 24.08 23.05 24.6L27.85 30.15C28.35 30.73 27.94 31.4 27.15 31.4H8.1Z"
        fill="white"
        fillOpacity="0.96"
      />
    </svg>
  );
}

function pickFileIcon(fileName: string, mimeType: string) {
  const ext = fileName.split('.').pop()?.toLowerCase() ?? '';
  if (mimeType.startsWith('video/') || ['mp4', 'webm', 'mov', 'mkv', 'm4v', 'avi'].includes(ext)) {
    return FileVideo;
  }
  if (mimeType.startsWith('audio/') || ['mp3', 'wav', 'ogg', 'm4a', 'flac'].includes(ext)) {
    return FileAudio;
  }
  if (['zip', '7z', 'rar', 'tar', 'gz'].includes(ext)) {
    return FileArchive;
  }
  if (['xls', 'xlsx', 'csv'].includes(ext)) {
    return FileSpreadsheet;
  }
  if (['pdf', 'doc', 'docx', 'txt', 'md', 'ppt', 'pptx'].includes(ext)) {
    return FileText;
  }
  return Paperclip;
}

/**
 * 模块级单例附件存在性批量校验调度器：
 * 避免文档内数十个 SedgeFileNodeView 各自注册 window.focus 导致切窗瞬间触发 IPC 风暴。
 */
const assetVerifySubscribers = new Set<() => void>();
let assetVerifyGlobalBound = false;
let assetVerifyFocusTimer: number | null = null;
let lastAssetVerifyFocusAt = 0;

function runAssetVerifyBatch(): void {
  const callbacks = Array.from(assetVerifySubscribers);
  for (const cb of callbacks) {
    cb();
  }
}

function handleAssetVerifyWindowFocus(): void {
  const now = Date.now();
  if (now - lastAssetVerifyFocusAt < 2500) return;
  lastAssetVerifyFocusAt = now;
  if (assetVerifyFocusTimer !== null) return;
  assetVerifyFocusTimer = window.setTimeout(() => {
    assetVerifyFocusTimer = null;
    runAssetVerifyBatch();
  }, 180);
}

function handleAssetVerifyAssetsChanged(): void {
  if (assetVerifyFocusTimer !== null) {
    window.clearTimeout(assetVerifyFocusTimer);
    assetVerifyFocusTimer = null;
  }
  runAssetVerifyBatch();
}

function subscribeAssetVerify(callback: () => void): () => void {
  assetVerifySubscribers.add(callback);
  if (typeof window !== 'undefined' && !assetVerifyGlobalBound) {
    assetVerifyGlobalBound = true;
    window.addEventListener('sedge:assets-changed', handleAssetVerifyAssetsChanged);
    window.addEventListener('focus', handleAssetVerifyWindowFocus);
  }
  return () => {
    assetVerifySubscribers.delete(callback);
    if (
      typeof window !== 'undefined' &&
      assetVerifyGlobalBound &&
      assetVerifySubscribers.size === 0
    ) {
      assetVerifyGlobalBound = false;
      window.removeEventListener('sedge:assets-changed', handleAssetVerifyAssetsChanged);
      window.removeEventListener('focus', handleAssetVerifyWindowFocus);
      if (assetVerifyFocusTimer !== null) {
        window.clearTimeout(assetVerifyFocusTimer);
        assetVerifyFocusTimer = null;
      }
    }
  };
}

function SedgeFileNodeView({
  node,
  updateAttributes,
  deleteNode,
  extension,
  editor,
  getPos,
  selected,
}: NodeViewProps) {
  const { t } = useTranslation('document');
  const assetPath = String(node.attrs.assetPath ?? '');
  const fileName = String(node.attrs.fileName ?? '') || assetPath.split('/').pop() || t('media.defaultAttachment');
  const sizeBytes = Number(node.attrs.sizeBytes ?? 0);
  const [downloading, setDownloading] = useState(false);
  const [active, setActive] = useState(false);
  const [dragHeight, setDragHeight] = useState<number | null>(null);
  const [resolvedPreviewUrl, setResolvedPreviewUrl] = useState<string | null>(null);
  const [fullscreenOpen, setFullscreenOpen] = useState(false);
  const cardRef = useRef<HTMLDivElement | null>(null);

  const selectThisNode = () => {
    setActive(true);
    if (typeof getPos === 'function') {
      const pos = getPos();
      if (typeof pos === 'number') {
        const sel = editor.state.selection as { from: number; to: number; node?: unknown };
        const alreadySelected = Boolean(sel.node && sel.from === pos);
        if (!alreadySelected) {
          editor.commands.setNodeSelection(pos);
        }
      }
    }
  };

  useEffect(() => {
    if (!active) return;
    const onDocDown = (e: MouseEvent) => {
      if (cardRef.current && !cardRef.current.contains(e.target as globalThis.Node)) {
        setActive(false);
      }
    };
    const onSelectionUpdate = () => {
      const pos = typeof getPos === 'function' ? getPos() : null;
      const sel = editor.state.selection as { from: number; to: number; node?: unknown };
      const isThisNodeSelected = typeof pos === 'number' && Boolean(sel.node && sel.from === pos);
      if (!isThisNodeSelected) {
        setActive(false);
      }
    };
    document.addEventListener('mousedown', onDocDown, true);
    editor.on('selectionUpdate', onSelectionUpdate);
    return () => {
      document.removeEventListener('mousedown', onDocDown, true);
      editor.off('selectionUpdate', onSelectionUpdate);
    };
  }, [active, editor, getPos]);
  const [errorMsg, setErrorMsg] = useState<string | null>(null);
  const [missing, setMissing] = useState(false);
  const options = extension.options as SedgeFileNodeOptions;
  const resolver = options.resolveAssetUrl;
  const checkAssetExists = options.checkAssetExists;
  const onRevealAsset = options.onRevealAsset;
  const onOpenAsset = options.onOpenAsset;
  const isVideo = isVideoAttachment(fileName, String(node.attrs.mimeType ?? ''));
  const isImage = !isVideo && isImageAttachment(fileName, String(node.attrs.mimeType ?? ''));
  const isCode = !isVideo && !isImage && isCodeAttachment(fileName, String(node.attrs.mimeType ?? ''));
  const isPdf = !isVideo && !isImage && isPdfAttachment(fileName, String(node.attrs.mimeType ?? ''));
  const isText = !isVideo && !isImage && !isPdf && isTextAttachment(fileName, String(node.attrs.mimeType ?? ''));
  const canPreview = isPdf || isText || isImage;
  const previewKind: 'pdf' | 'image' | 'text' = isPdf ? 'pdf' : isImage ? 'image' : 'text';
  const viewMode: 'preview' | 'card' | 'text' =
    node.attrs.viewMode === 'preview' && canPreview
      ? 'preview'
      : node.attrs.viewMode === 'text'
        ? 'text'
        : 'card';
  const defaultPreviewHeight = isPdf ? 460 : isImage ? 380 : 340;
  const savedPreviewHeight =
    Number(node.attrs.previewHeight ?? 0) > 0
      ? Number(node.attrs.previewHeight)
      : defaultPreviewHeight;
  const effectivePreviewHeight = Math.max(220, Math.min(840, dragHeight ?? savedPreviewHeight));
  const openWithSystem = isImage || isPdf || isText;

  // 仅在预览视图或全屏查看激活时按需解析资源 URL，卡片/文字视图零开销
  useEffect(() => {
    if ((viewMode !== 'preview' && !fullscreenOpen) || !canPreview || !assetPath) {
      setResolvedPreviewUrl(null);
      return;
    }
    if (
      assetPath.startsWith('http://') ||
      assetPath.startsWith('https://') ||
      assetPath.startsWith('data:') ||
      assetPath.startsWith('blob:')
    ) {
      setResolvedPreviewUrl(assetPath);
      return;
    }
    const sub = extractAssetSubPathFromRef(assetPath);
    if (!sub || !resolver) {
      setResolvedPreviewUrl(null);
      return;
    }
    let cancelled = false;
    void resolver(sub)
      .then((url) => {
        if (!cancelled) setResolvedPreviewUrl(url ?? null);
      })
      .catch(() => {
        if (!cancelled) setResolvedPreviewUrl(null);
      });
    return () => {
      cancelled = true;
    };
  }, [viewMode, fullscreenOpen, canPreview, assetPath, resolver]);

  const handlePreviewResizeMouseDown = (e: React.MouseEvent) => {
    e.preventDefault();
    e.stopPropagation();
    const startY = e.clientY;
    const startH = effectivePreviewHeight;
    let latestH = startH;

    const onMove = (ev: MouseEvent) => {
      latestH = Math.max(220, Math.min(840, Math.round(startH + (ev.clientY - startY))));
      setDragHeight(latestH);
    };
    const onUp = () => {
      window.removeEventListener('mousemove', onMove);
      window.removeEventListener('mouseup', onUp);
      setDragHeight(null);
      if (latestH !== savedPreviewHeight) {
        updateAttributes({ previewHeight: latestH });
      }
    };
    window.addEventListener('mousemove', onMove);
    window.addEventListener('mouseup', onUp);
  };

  useEffect(() => {
    const sub = extractAssetSubPathFromRef(assetPath);
    if (!sub || !checkAssetExists) {
      setMissing(false);
      return;
    }
    let cancelled = false;
    const verify = () => {
      void checkAssetExists(sub)
        .then((exists) => {
          if (!cancelled) {
            setMissing(!exists);
            if (exists) setErrorMsg(null);
          }
        })
        .catch(() => {
          if (!cancelled) setMissing(true);
        });
    };
    verify();
    const unsubscribe = subscribeAssetVerify(verify);
    return () => {
      cancelled = true;
      unsubscribe();
    };
  }, [assetPath, checkAssetExists]);

  const sizeLabel = formatBytesLabel(sizeBytes);
  const isSelected = selected || active;

  const handleDownload = async () => {
    if (downloading) return;
    setErrorMsg(null);
    setDownloading(true);
    try {
      let url: string | null = null;
      const sub = extractAssetSubPathFromRef(assetPath);
      if (sub && resolver) {
        url = await resolver(sub);
      } else if (assetPath.startsWith('http://') || assetPath.startsWith('https://') || assetPath.startsWith('data:')) {
        url = assetPath;
      }
      if (!url) {
        setMissing(true);
        setErrorMsg(t('media.fileNotFound'));
        return;
      }
      setMissing(false);
      const a = document.createElement('a');
      a.href = url;
      a.download = fileName;
      a.click();
    } catch {
      setErrorMsg(t('media.downloadFailed'));
    } finally {
      setDownloading(false);
    }
  };

  const handleReveal = () => {
    const sub = extractAssetSubPathFromRef(assetPath);
    if (sub && onRevealAsset) {
      onRevealAsset(sub);
      return;
    }
    void handleDownload();
  };

  const handlePlay = () => {
    const sub = extractAssetSubPathFromRef(assetPath);
    if (sub && onOpenAsset) {
      onOpenAsset(sub);
      return;
    }
    handleReveal();
  };

  return (
    <NodeViewWrapper
      className="my-2.5"
      data-block-id={node.attrs.blockId ?? undefined}
      contentEditable={false}
    >
      <div
        ref={cardRef}
        onClick={selectThisNode}
        onContextMenu={() => {
          selectThisNode();
        }}
        className={`group relative flex flex-col font-[family-name:var(--font-ui)] ${
          viewMode === 'preview' ? 'w-full' : 'inline-flex w-fit max-w-full'
        }`}
      >
        {/* 顶部悬浮操作工具条（选中或悬停时显示，与图片/视频工具条风格一致） */}
        {editor.isEditable && (
          <div
            data-no-block-drag="true"
            data-drag-ghost-omit="true"
            onMouseDown={(e) => e.stopPropagation()}
            className={`absolute bottom-full z-40 pb-2.5 transition-opacity ${
              viewMode === 'text' ? 'left-0' : 'left-1/2 -translate-x-1/2'
            } ${
              isSelected
                ? 'opacity-100 pointer-events-auto'
                : 'opacity-0 pointer-events-none group-hover:opacity-100 group-hover:pointer-events-auto'
            }`}
          >
            <div className="flex items-center gap-1 whitespace-nowrap rounded-xl border border-[var(--border-default)] bg-[var(--bg-elevated)] px-2 py-1.5 text-[12.5px] text-[var(--fg-primary)] shadow-[var(--shadow-lg)]">
            {canPreview && (
              <button
                type="button"
                title={t('htmlPreview.viewPreview')}
                aria-label={t('htmlPreview.viewPreview')}
                onClick={() => updateAttributes({ viewMode: 'preview' })}
                className={`flex h-8 w-8 items-center justify-center rounded-lg transition-colors cursor-pointer ${
                  viewMode === 'preview'
                    ? 'bg-[var(--bg-hover)] text-[var(--fg-primary)]'
                    : 'text-[var(--sidebar-icon)] hover:bg-[var(--bg-hover)]'
                }`}
              >
                <AppWindow className="h-[18px] w-[18px]" />
              </button>
            )}
            <button
              type="button"
              title={t('htmlPreview.viewCard')}
              aria-label={t('htmlPreview.viewCard')}
              onClick={() => updateAttributes({ viewMode: 'card' })}
              className={`flex h-8 w-8 items-center justify-center rounded-lg transition-colors cursor-pointer ${
                viewMode === 'card'
                  ? 'bg-[var(--bg-hover)] text-[var(--fg-primary)]'
                  : 'text-[var(--sidebar-icon)] hover:bg-[var(--bg-hover)]'
              }`}
            >
              <CreditCard className="h-[18px] w-[18px]" />
            </button>
            <button
              type="button"
              title={t('htmlPreview.viewText')}
              aria-label={t('htmlPreview.viewText')}
              onClick={() => {
                const pos = typeof getPos === 'function' ? getPos() : null;
                if (typeof pos === 'number') {
                  editor
                    .chain()
                    .focus()
                    .insertContentAt(
                      { from: pos, to: pos + node.nodeSize },
                      {
                        type: 'paragraph',
                        content: [
                          {
                            type: 'sedgeFileInline',
                            attrs: {
                              assetPath,
                              fileName,
                              caption: String(node.attrs.caption ?? ''),
                              mimeType: String(node.attrs.mimeType ?? ''),
                              sizeBytes,
                            },
                          },
                        ],
                      }
                    )
                    .run();
                } else {
                  updateAttributes({ viewMode: 'text' });
                }
              }}
              className={`flex h-8 w-8 items-center justify-center rounded-lg transition-colors cursor-pointer ${
                viewMode === 'text'
                  ? 'bg-[var(--bg-hover)] text-[var(--fg-primary)]'
                  : 'text-[var(--sidebar-icon)] hover:bg-[var(--bg-hover)]'
              }`}
            >
              <TextViewIcon className="h-[18px] w-[18px]" strokeWidth={1.85} />
            </button>
            <span className="mx-1 h-5 w-px bg-[var(--border-subtle)]" />
            <button
              type="button"
              title={getRevealInFileManagerLabel()}
              onClick={handleReveal}
              className="flex h-8 w-8 items-center justify-center rounded-lg text-[var(--sidebar-icon)] transition-colors hover:bg-[var(--bg-hover)] cursor-pointer"
            >
              <Eye className="h-[18px] w-[18px]" />
            </button>
            <button
              type="button"
              disabled={downloading}
              title={t('media.downloadAttachment')}
              onClick={() => void handleDownload()}
              className="flex h-8 w-8 items-center justify-center rounded-lg text-[var(--sidebar-icon)] transition-colors hover:bg-[var(--bg-hover)] disabled:opacity-50 cursor-pointer"
            >
              <Download className="h-[18px] w-[18px]" />
            </button>
            <span className="mx-1 h-5 w-px bg-[var(--border-subtle)]" />
            <button
              type="button"
              title={t('media.copyAttachmentPath')}
              onClick={() => void navigator.clipboard?.writeText(assetPath)}
              className="flex h-8 w-8 items-center justify-center rounded-lg text-[var(--sidebar-icon)] transition-colors hover:bg-[var(--bg-hover)] cursor-pointer"
            >
              <Copy className="h-[18px] w-[18px]" />
            </button>
            <button
              type="button"
              title={t('media.deleteAttachment')}
              onClick={() => {
                const sub = extractAssetSubPathFromRef(assetPath);
                deleteNode();
                if (sub) options.onDeleteAsset?.(sub);
              }}
              className="flex h-8 w-8 items-center justify-center rounded-lg text-[var(--sidebar-icon)] transition-colors hover:bg-red-500/10 hover:text-[var(--danger)] cursor-pointer"
            >
              <Trash2 className="h-[18px] w-[18px]" />
            </button>
            </div>
          </div>
        )}

        {viewMode === 'preview' && canPreview ? (
          <div
            className={`w-full overflow-hidden rounded-xl border border-[var(--border-default)] bg-[var(--bg-surface)] transition-shadow ${
              isSelected ? 'ring-[1.5px] ring-[#2563eb]' : ''
            }`}
          >
            {/* 预览卡片头部 */}
            <div className="flex items-center justify-between gap-2 border-b border-[var(--border-subtle)] bg-[var(--bg-elevated)] px-3 py-1.5">
              <div className="flex min-w-0 items-center gap-2">
                {isPdf ? (
                  <PdfFileBadgeIcon className="h-4 w-3.5 shrink-0" />
                ) : isImage ? (
                  <ImageFileBadgeIcon className="h-4 w-3.5 shrink-0" />
                ) : isCode ? (
                  <CodeFileBadgeIcon className="h-4 w-3.5 shrink-0" />
                ) : (
                  <svg
                    viewBox="0 0 36 40"
                    fill="none"
                    aria-hidden="true"
                    className="h-4 w-3.5 shrink-0"
                  >
                    <path
                      d="M6 2C3.79086 2 2 3.79086 2 6V34C2 36.2091 3.79086 38 6 38H30C32.2091 38 34 36.2091 34 34V12L24 2H6Z"
                      fill="#8E96A0"
                    />
                    <path d="M24 2V9C24 10.6569 25.3431 12 27 12H34L24 2Z" fill="#C4CAD1" />
                    <rect x="8" y="18" width="20" height="2.6" rx="1.3" fill="white" fillOpacity="0.92" />
                    <rect x="8" y="23.5" width="20" height="2.6" rx="1.3" fill="white" fillOpacity="0.92" />
                    <rect x="8" y="29" width="13" height="2.6" rx="1.3" fill="white" fillOpacity="0.92" />
                  </svg>
                )}
                <button
                  type="button"
                  title={t('media.clickFullscreen')}
                  onClick={(e) => {
                    e.stopPropagation();
                    setFullscreenOpen(true);
                  }}
                  className="truncate text-left text-[13px] font-medium text-[var(--fg-primary)] transition-colors hover:text-[var(--accent)] hover:underline cursor-pointer"
                >
                  {fileName}
                </button>
                {sizeLabel && (
                  <span className="shrink-0 text-[11px] tabular-nums text-[var(--fg-muted)]">
                    {sizeLabel}
                  </span>
                )}
              </div>
              <button
                type="button"
                title={t('media.fullscreenView')}
                aria-label={t('media.fullscreenView')}
                onClick={(e) => {
                  e.stopPropagation();
                  setFullscreenOpen(true);
                }}
                className="flex h-6 w-6 shrink-0 items-center justify-center rounded-md text-[var(--sidebar-icon)] transition-colors hover:bg-[var(--bg-hover)] hover:text-[var(--fg-primary)] cursor-pointer"
              >
                <Eye className="h-3.5 w-3.5" />
              </button>
            </div>

            {/* 预览主体：PDF / 图片 / 文本 */}
            {isPdf ? (
              <PdfAttachmentPreview
                srcUrl={resolvedPreviewUrl}
                missing={missing}
                height={effectivePreviewHeight}
                onOpenFullscreen={() => setFullscreenOpen(true)}
              />
            ) : isImage ? (
              <ImageAttachmentPreview
                srcUrl={resolvedPreviewUrl}
                fileName={fileName}
                missing={missing}
                height={effectivePreviewHeight}
                onOpenFullscreen={() => setFullscreenOpen(true)}
              />
            ) : (
              <TextAttachmentPreview
                srcUrl={resolvedPreviewUrl}
                fileName={fileName}
                missing={missing}
                height={effectivePreviewHeight}
              />
            )}

            {/* 底部拖拽调高手柄 */}
            {editor.isEditable && (
              <div
                data-no-block-drag="true"
                onMouseDown={handlePreviewResizeMouseDown}
                title={t('media.resizePreviewHeight')}
                className="flex h-2.5 w-full cursor-ns-resize items-center justify-center border-t border-[var(--border-subtle)] bg-[var(--bg-elevated)]/70 transition-colors hover:bg-[var(--bg-hover)]"
              >
                <span className="h-0.5 w-8 rounded-full bg-[var(--border-strong,var(--border-default))]" />
              </div>
            )}
          </div>
        ) : viewMode === 'text' ? (
          <div
            onDoubleClick={(e) => {
              e.stopPropagation();
              if (isVideo || openWithSystem) {
                handlePlay();
              } else {
                handleReveal();
              }
            }}
            className={`inline-flex max-w-full cursor-pointer items-center gap-2 rounded-md px-1.5 py-0.5 transition-colors hover:bg-[var(--bg-hover)] ${
              isSelected ? 'ring-[1.5px] ring-[#2563eb]' : ''
            }`}
            title={`${fileName}${sizeLabel ? ` (${sizeLabel})` : ''} · ${
              isVideo
                ? t('media.doubleClickPlayVideo')
                : openWithSystem
                  ? t('media.doubleClickOpenSystem')
                  : t('media.doubleClickReveal')
            }`}
          >
            {isVideo ? (
              <svg
                viewBox="0 0 36 40"
                fill="none"
                aria-hidden="true"
                className="h-4 w-3.5 shrink-0"
              >
                <path
                  d="M6 2C3.79086 2 2 3.79086 2 6V34C2 36.2091 3.79086 38 6 38H30C32.2091 38 34 36.2091 34 34V12L24 2H6Z"
                  fill="var(--doc-video-icon, #8e51ff)"
                />
                <path d="M24 2V9C24 10.6569 25.3431 12 27 12H34L24 2Z" fill="var(--doc-video-icon-fold, #c19fff)" />
                <path
                  d="M14.2 19.6C14.2 18.77 15.12 18.27 15.82 18.72L23.5 23.62C24.15 24.03 24.15 24.97 23.5 25.38L15.82 30.28C15.12 30.73 14.2 30.23 14.2 29.4V19.6Z"
                  fill="white"
                  fillOpacity="0.96"
                />
              </svg>
            ) : isImage ? (
              <ImageFileBadgeIcon className="h-4 w-3.5 shrink-0" />
            ) : isPdf ? (
              <PdfFileBadgeIcon className="h-4 w-3.5 shrink-0" />
            ) : isCode ? (
              <CodeFileBadgeIcon className="h-4 w-3.5 shrink-0" />
            ) : (
              <svg
                viewBox="0 0 36 40"
                fill="none"
                aria-hidden="true"
                className="h-4 w-3.5 shrink-0"
              >
                <path
                  d="M6 2C3.79086 2 2 3.79086 2 6V34C2 36.2091 3.79086 38 6 38H30C32.2091 38 34 36.2091 34 34V12L24 2H6Z"
                  fill="#8E96A0"
                />
                <path d="M24 2V9C24 10.6569 25.3431 12 27 12H34L24 2Z" fill="#C4CAD1" />
                <rect x="8" y="18" width="20" height="2.6" rx="1.3" fill="white" fillOpacity="0.92" />
                <rect x="8" y="23.5" width="20" height="2.6" rx="1.3" fill="white" fillOpacity="0.92" />
                <rect x="8" y="29" width="13" height="2.6" rx="1.3" fill="white" fillOpacity="0.92" />
              </svg>
            )}
            <span className="truncate text-[14px] font-normal text-[#3b6ff5] hover:underline dark:text-[#60a5fa]">
              {fileName}
            </span>
          </div>
        ) : (
          <div
            className={`flex w-fit min-w-[260px] max-w-[min(420px,100%)] items-center justify-between gap-4 rounded-xl border border-[var(--border-default)] bg-[var(--bg-surface)] px-3.5 py-2.5 transition-all hover:border-[var(--border-strong)] ${
              isSelected ? 'ring-[1.5px] ring-[#2563eb]' : ''
            }`}
          >
            <div className="flex min-w-0 items-center gap-3">
              {isVideo ? (
                /* 简约圆角视频文件图标 */
                <svg
                  viewBox="0 0 36 40"
                  fill="none"
                  aria-hidden="true"
                  className="h-9 w-8 shrink-0"
                >
                  <path
                    d="M6 2C3.79086 2 2 3.79086 2 6V34C2 36.2091 3.79086 38 6 38H30C32.2091 38 34 36.2091 34 34V12L24 2H6Z"
                    fill="var(--doc-video-icon, #8e51ff)"
                  />
                  <path d="M24 2V9C24 10.6569 25.3431 12 27 12H34L24 2Z" fill="var(--doc-video-icon-fold, #c19fff)" />
                  <path
                    d="M14.2 19.6C14.2 18.77 15.12 18.27 15.82 18.72L23.5 23.62C24.15 24.03 24.15 24.97 23.5 25.38L15.82 30.28C15.12 30.73 14.2 30.23 14.2 29.4V19.6Z"
                    fill="white"
                    fillOpacity="0.96"
                  />
                </svg>
              ) : isImage ? (
                <ImageFileBadgeIcon className="h-9 w-8 shrink-0" />
              ) : isPdf ? (
                <PdfFileBadgeIcon className="h-9 w-8 shrink-0" />
              ) : isCode ? (
                <CodeFileBadgeIcon className="h-9 w-8 shrink-0" />
              ) : (
                /* 简约圆角文档图标 */
                <svg
                  viewBox="0 0 36 40"
                  fill="none"
                  aria-hidden="true"
                  className="h-9 w-8 shrink-0"
                >
                  <path
                    d="M6 2C3.79086 2 2 3.79086 2 6V34C2 36.2091 3.79086 38 6 38H30C32.2091 38 34 36.2091 34 34V12L24 2H6Z"
                    fill="#8E96A0"
                  />
                  <path d="M24 2V9C24 10.6569 25.3431 12 27 12H34L24 2Z" fill="#C4CAD1" />
                  <rect x="8" y="18" width="20" height="2.6" rx="1.3" fill="white" fillOpacity="0.92" />
                  <rect x="8" y="23.5" width="20" height="2.6" rx="1.3" fill="white" fillOpacity="0.92" />
                  <rect x="8" y="29" width="13" height="2.6" rx="1.3" fill="white" fillOpacity="0.92" />
                </svg>
              )}
              <div className="min-w-0">
                <div
                  className="truncate text-[13.5px] font-medium leading-snug text-[var(--fg-primary)]"
                  title={fileName}
                >
                  {fileName}
                </div>
                <div className="mt-0.5 flex items-center gap-2 text-[12px] leading-none text-[var(--fg-muted)]">
                  {missing ? (
                    <span className="text-[var(--danger)]">{t('media.fileNotFound')}</span>
                  ) : (
                    <>
                      {sizeLabel && <span>{sizeLabel}</span>}
                      {errorMsg && <span className="text-[var(--danger)]">{errorMsg}</span>}
                    </>
                  )}
                </div>
              </div>
            </div>

            {isVideo ? (
              <button
                type="button"
                title={t('media.playWithSystem')}
                aria-label={t('media.playWithSystem')}
                onClick={(e) => {
                  e.stopPropagation();
                  handlePlay();
                }}
                className="flex h-8 w-8 shrink-0 items-center justify-center rounded-lg text-[var(--sidebar-icon)] transition-colors hover:bg-[var(--bg-hover)] cursor-pointer"
              >
                <svg
                  viewBox="0 0 24 24"
                  fill="none"
                  stroke="currentColor"
                  strokeWidth="1.9"
                  strokeLinecap="round"
                  strokeLinejoin="round"
                  aria-hidden="true"
                  className="h-[18px] w-[18px]"
                >
                  <circle cx="12" cy="12" r="9.25" />
                  <polygon points="10.2 8.2 16 12 10.2 15.8 10.2 8.2" />
                </svg>
              </button>
            ) : (
              <button
                type="button"
                title={
                  canPreview
                    ? t('media.fullscreenView')
                    : openWithSystem
                      ? t('media.openWithSystem')
                      : getRevealInFileManagerLabel()
                }
                aria-label={
                  canPreview
                    ? t('media.fullscreenView')
                    : openWithSystem
                      ? t('media.openWithSystem')
                      : getRevealInFileManagerLabel()
                }
                onClick={(e) => {
                  e.stopPropagation();
                  if (canPreview) {
                    setFullscreenOpen(true);
                  } else if (openWithSystem) {
                    handlePlay();
                  } else {
                    handleReveal();
                  }
                }}
                className="flex h-8 w-8 shrink-0 items-center justify-center rounded-lg text-[var(--sidebar-icon)] transition-colors hover:bg-[var(--bg-hover)] cursor-pointer"
              >
                <Eye className="h-[18px] w-[18px]" />
              </button>
            )}
          </div>
        )}
      </div>

      {canPreview && (
        <AttachmentFullscreenModal
          open={fullscreenOpen}
          kind={previewKind}
          srcUrl={resolvedPreviewUrl}
          fileName={fileName}
          sizeLabel={sizeLabel}
          missing={missing}
          icon={
            isPdf ? (
              <PdfFileBadgeIcon className="h-4 w-3.5 shrink-0" />
            ) : isImage ? (
              <ImageFileBadgeIcon className="h-4 w-3.5 shrink-0" />
            ) : isCode ? (
              <CodeFileBadgeIcon className="h-4 w-3.5 shrink-0" />
            ) : (
              <svg
                viewBox="0 0 36 40"
                fill="none"
                aria-hidden="true"
                className="h-4 w-3.5 shrink-0"
              >
                <path
                  d="M6 2C3.79086 2 2 3.79086 2 6V34C2 36.2091 3.79086 38 6 38H30C32.2091 38 34 36.2091 34 34V12L24 2H6Z"
                  fill="#8E96A0"
                />
                <path d="M24 2V9C24 10.6569 25.3431 12 27 12H34L24 2Z" fill="#C4CAD1" />
                <rect x="8" y="18" width="20" height="2.6" rx="1.3" fill="white" fillOpacity="0.92" />
                <rect x="8" y="23.5" width="20" height="2.6" rx="1.3" fill="white" fillOpacity="0.92" />
                <rect x="8" y="29" width="13" height="2.6" rx="1.3" fill="white" fillOpacity="0.92" />
              </svg>
            )
          }
          onDownload={() => void handleDownload()}
          onClose={() => setFullscreenOpen(false)}
        />
      )}
    </NodeViewWrapper>
  );
}

export const SedgeFileNode = Node.create<SedgeFileNodeOptions>({
  name: 'sedgeFile',
  group: 'block',
  atom: true,

  addOptions() {
    return {
      resolveAssetUrl: undefined,
      checkAssetExists: undefined,
      onRevealAsset: undefined,
      onOpenAsset: undefined,
      onDeleteAsset: undefined,
    };
  },

  addAttributes() {
    return {
      assetPath: { default: '' },
      fileName: { default: '' },
      caption: { default: '' },
      mimeType: { default: '' },
      sizeBytes: { default: 0 },
      viewMode: { default: 'card' },
      previewHeight: { default: 0 },
    };
  },

  parseHTML() {
    return [{ tag: 'div[data-sedge-file]' }];
  },

  renderHTML({ HTMLAttributes }) {
    return ['div', mergeAttributes(HTMLAttributes, { 'data-sedge-file': '' })];
  },

  addNodeView() {
    return ReactNodeViewRenderer(SedgeFileNodeView);
  },
});

function SedgeFileInlineNodeView({
  node,
  deleteNode,
  extension,
  editor,
  getPos,
  selected,
}: NodeViewProps) {
  const { t } = useTranslation('document');
  const assetPath = String(node.attrs.assetPath ?? '');
  const fileName = String(node.attrs.fileName ?? '') || assetPath.split('/').pop() || t('media.defaultAttachment');
  const sizeBytes = Number(node.attrs.sizeBytes ?? 0);
  const options = extension.options as SedgeFileNodeOptions;
  const onRevealAsset = options.onRevealAsset;
  const onOpenAsset = options.onOpenAsset;
  const isVideo = isVideoAttachment(fileName, String(node.attrs.mimeType ?? ''));
  const isImage = !isVideo && isImageAttachment(fileName, String(node.attrs.mimeType ?? ''));
  const isCode = !isVideo && !isImage && isCodeAttachment(fileName, String(node.attrs.mimeType ?? ''));
  const isPdf = !isVideo && !isImage && isPdfAttachment(fileName, String(node.attrs.mimeType ?? ''));
  const isText = !isVideo && !isImage && !isPdf && isTextAttachment(fileName, String(node.attrs.mimeType ?? ''));
  const canPreview = isPdf || isText || isImage;
  const openWithSystem = isImage || isPdf || isText;
  const sizeLabel = formatBytesLabel(sizeBytes);

  const [hovered, setHovered] = useState(false);
  const hideTimerRef = useRef<number | null>(null);

  const clearHideTimer = () => {
    if (hideTimerRef.current !== null) {
      window.clearTimeout(hideTimerRef.current);
      hideTimerRef.current = null;
    }
  };

  const handleMouseEnter = () => {
    clearHideTimer();
    setHovered(true);
  };

  const handleMouseLeave = () => {
    clearHideTimer();
    hideTimerRef.current = window.setTimeout(() => {
      setHovered(false);
    }, 180);
  };

  useEffect(() => {
    return () => {
      clearHideTimer();
    };
  }, []);

  const showToolbar = Boolean(selected) || hovered;

  const handleReveal = () => {
    if (!assetPath) return;
    if (onRevealAsset) onRevealAsset(assetPath);
  };

  const handleOpen = () => {
    if (!assetPath) return;
    if (onOpenAsset) onOpenAsset(assetPath);
    else if (onRevealAsset) onRevealAsset(assetPath);
  };

  const switchToBlock = (targetViewMode: 'card' | 'preview') => {
    const pos = typeof getPos === 'function' ? getPos() : null;
    if (typeof pos !== 'number') return;
    editor
      .chain()
      .focus()
      .insertContentAt(
        { from: pos, to: pos + node.nodeSize },
        {
          type: 'sedgeFile',
          attrs: {
            assetPath,
            fileName,
            caption: String(node.attrs.caption ?? ''),
            mimeType: String(node.attrs.mimeType ?? ''),
            sizeBytes,
            viewMode: targetViewMode,
          },
        }
      )
      .run();
  };

  const selectThisNode = () => {
    if (typeof getPos === 'function') {
      const pos = getPos();
      if (typeof pos === 'number') {
        const sel = editor.state.selection as { from: number; to: number; node?: unknown };
        const alreadySelected = Boolean(sel.node && sel.from === pos);
        if (!alreadySelected) {
          editor.commands.setNodeSelection(pos);
        }
      }
    }
  };

  return (
    <NodeViewWrapper
      as="span"
      onMouseEnter={handleMouseEnter}
      onMouseLeave={handleMouseLeave}
      onContextMenu={() => {
        selectThisNode();
      }}
      className="relative inline-flex items-baseline align-baseline"
    >
      <button
        type="button"
        contentEditable={false}
        onClick={(e) => {
          e.preventDefault();
          selectThisNode();
        }}
        onDoubleClick={(e) => {
          e.preventDefault();
          e.stopPropagation();
          if (isVideo || openWithSystem) handleOpen();
          else handleReveal();
        }}
        title={`${fileName}${sizeLabel ? ` (${sizeLabel})` : ''} · ${
          isVideo
            ? t('media.doubleClickPlayVideo')
            : openWithSystem
              ? t('media.doubleClickOpenSystem')
              : t('media.doubleClickReveal')
        }`}
        className={`inline-flex max-w-full cursor-pointer items-center gap-2 rounded-md px-1.5 py-0.5 align-middle font-normal text-[var(--doc-accent,var(--accent))] transition-colors hover:bg-[var(--bg-hover)] hover:underline ${
          selected ? 'ring-[1.5px] ring-[#2563eb]' : ''
        }`}
        style={{
          fontFamily: 'var(--doc-font-body, var(--font-ui))',
          fontSize: 'var(--doc-font-size, 15px)',
          lineHeight: 'inherit',
        }}
      >
        {isVideo ? (
          <svg
            viewBox="0 0 36 40"
            fill="none"
            aria-hidden="true"
            className="h-4 w-3.5 shrink-0"
          >
            <path
              d="M6 2C3.79086 2 2 3.79086 2 6V34C2 36.2091 3.79086 38 6 38H30C32.2091 38 34 36.2091 34 34V12L24 2H6Z"
              fill="var(--doc-video-icon, #8e51ff)"
            />
            <path d="M24 2V9C24 10.6569 25.3431 12 27 12H34L24 2Z" fill="var(--doc-video-icon-fold, #c19fff)" />
            <path
              d="M14.2 19.6C14.2 18.77 15.12 18.27 15.82 18.72L23.5 23.62C24.15 24.03 24.15 24.97 23.5 25.38L15.82 30.28C15.12 30.73 14.2 30.23 14.2 29.4V19.6Z"
              fill="white"
              fillOpacity="0.96"
            />
          </svg>
        ) : isImage ? (
          <ImageFileBadgeIcon className="h-4 w-3.5 shrink-0" />
        ) : isPdf ? (
          <PdfFileBadgeIcon className="h-4 w-3.5 shrink-0" />
        ) : isCode ? (
          <CodeFileBadgeIcon className="h-4 w-3.5 shrink-0" />
        ) : (
          <svg
            viewBox="0 0 36 40"
            fill="none"
            aria-hidden="true"
            className="h-4 w-3.5 shrink-0"
          >
            <path
              d="M6 2C3.79086 2 2 3.79086 2 6V34C2 36.2091 3.79086 38 6 38H30C32.2091 38 34 36.2091 34 34V12L24 2H6Z"
              fill="#8E96A0"
            />
            <path d="M24 2V9C24 10.6569 25.3431 12 27 12H34L24 2Z" fill="#C4CAD1" />
            <rect x="8" y="18" width="20" height="2.6" rx="1.3" fill="white" fillOpacity="0.92" />
            <rect x="8" y="23.5" width="20" height="2.6" rx="1.3" fill="white" fillOpacity="0.92" />
            <rect x="8" y="29" width="13" height="2.6" rx="1.3" fill="white" fillOpacity="0.92" />
          </svg>
        )}
        <span className="truncate">{fileName}</span>
      </button>

      {editor.isEditable && (
        <span
          contentEditable={false}
          data-drag-ghost-omit="true"
          onMouseEnter={handleMouseEnter}
          onMouseLeave={handleMouseLeave}
          className={`absolute bottom-full left-0 z-40 pb-1.5 transition-opacity ${
            showToolbar
              ? 'opacity-100 pointer-events-auto'
              : 'pointer-events-none opacity-0 focus-within:pointer-events-auto focus-within:opacity-100'
          }`}
        >
          <span className="flex items-center gap-1 whitespace-nowrap rounded-xl border border-[var(--border-default)] bg-[var(--bg-elevated)] p-1.5 font-[family-name:var(--font-ui)] text-[var(--fg-primary)] shadow-[var(--shadow-lg)]">
            {canPreview && (
              <button
                type="button"
                title={t('htmlPreview.viewPreview')}
                aria-label={t('htmlPreview.viewPreview')}
                onClick={(e) => {
                  e.preventDefault();
                  e.stopPropagation();
                  switchToBlock('preview');
                }}
                className="flex h-8 w-8 shrink-0 cursor-pointer items-center justify-center rounded-lg text-[var(--sidebar-icon)] transition-colors hover:bg-[var(--bg-hover)] hover:text-[var(--fg-primary)]"
              >
                <AppWindow className="h-[18px] w-[18px]" />
              </button>
            )}
            <button
              type="button"
              title={t('htmlPreview.viewCard')}
              aria-label={t('htmlPreview.viewCard')}
              onClick={(e) => {
                e.preventDefault();
                e.stopPropagation();
                switchToBlock('card');
              }}
              className="flex h-8 w-8 shrink-0 cursor-pointer items-center justify-center rounded-lg text-[var(--sidebar-icon)] transition-colors hover:bg-[var(--bg-hover)] hover:text-[var(--fg-primary)]"
            >
              <CreditCard className="h-[18px] w-[18px]" />
            </button>
            <button
              type="button"
              title={t('htmlPreview.viewText')}
              aria-label={t('htmlPreview.viewText')}
              aria-pressed="true"
              onClick={(e) => {
                e.preventDefault();
                e.stopPropagation();
              }}
              className="flex h-8 w-8 shrink-0 cursor-pointer items-center justify-center rounded-lg bg-[var(--bg-hover)] text-[var(--fg-primary)] transition-colors"
            >
              <TextViewIcon className="h-[18px] w-[18px]" strokeWidth={1.85} />
            </button>
            <span className="mx-1 h-5 w-px shrink-0 bg-[var(--border-subtle)]" />
            <button
              type="button"
              title={getRevealInFileManagerLabel()}
              aria-label={getRevealInFileManagerLabel()}
              onClick={(e) => {
                e.preventDefault();
                e.stopPropagation();
                handleReveal();
              }}
              className="flex h-8 w-8 shrink-0 cursor-pointer items-center justify-center rounded-lg text-[var(--sidebar-icon)] transition-colors hover:bg-[var(--bg-hover)] hover:text-[var(--fg-primary)]"
            >
              <Eye className="h-[18px] w-[18px]" />
            </button>
            <button
              type="button"
              title={t('media.deleteAttachment')}
              aria-label={t('media.deleteAttachment')}
              onClick={(e) => {
                e.preventDefault();
                e.stopPropagation();
                const sub = extractAssetSubPathFromRef(assetPath);
                deleteNode();
                if (sub) options.onDeleteAsset?.(sub);
              }}
              className="flex h-8 w-8 shrink-0 cursor-pointer items-center justify-center rounded-lg text-[var(--sidebar-icon)] transition-colors hover:bg-red-500/10 hover:text-[var(--danger)]"
            >
              <Trash2 className="h-[18px] w-[18px]" />
            </button>
          </span>
        </span>
      )}
    </NodeViewWrapper>
  );
}

/** 行内文件文本引用节点（支持前后直接输入文字，可切回卡片视图） */
export const SedgeFileInlineNode = Node.create<SedgeFileNodeOptions>({
  name: 'sedgeFileInline',
  group: 'inline',
  inline: true,
  atom: true,

  addOptions() {
    return {
      resolveAssetUrl: undefined,
      onRevealAsset: undefined,
      onOpenAsset: undefined,
    };
  },

  addAttributes() {
    return {
      assetPath: { default: '' },
      fileName: { default: '' },
      caption: { default: '' },
      mimeType: { default: '' },
      sizeBytes: { default: 0 },
    };
  },

  parseHTML() {
    return [{ tag: 'span[data-sedge-file-inline]' }];
  },

  renderHTML({ HTMLAttributes }) {
    return ['span', mergeAttributes(HTMLAttributes, { 'data-sedge-file-inline': '' })];
  },

  addNodeView() {
    return ReactNodeViewRenderer(SedgeFileInlineNodeView);
  },
});
