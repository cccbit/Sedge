import React, { useEffect, useRef } from 'react';
import { formatAutoUntitledDisplayName } from '@sedge/core';
import type { ContentKind, WorkspaceNode } from '@sedge/shared-types';

type SharedObserverEntry = {
  observer: IntersectionObserver;
  callbacks: Map<Element, (isIntersecting: boolean) => void>;
};

const DOCUMENT_OBSERVER_KEY = {};
const sharedObserverPool = new WeakMap<object, SharedObserverEntry>();

function observeWithSharedIntersectionObserver(
  root: Element | null,
  target: Element,
  callback: (isIntersecting: boolean) => void
): () => void {
  const key: object = root ?? DOCUMENT_OBSERVER_KEY;
  let entry = sharedObserverPool.get(key);
  if (!entry) {
    const callbacks = new Map<Element, (isIntersecting: boolean) => void>();
    const observer = new IntersectionObserver(
      (entries) => {
        for (const item of entries) {
          const cb = callbacks.get(item.target);
          if (cb) cb(item.isIntersecting);
        }
      },
      {
        root,
        rootMargin: '160px 0px',
        threshold: 0.01,
      }
    );
    entry = { observer, callbacks };
    sharedObserverPool.set(key, entry);
  }
  entry.callbacks.set(target, callback);
  entry.observer.observe(target);
  return () => {
    const current = sharedObserverPool.get(key);
    if (!current) return;
    current.observer.unobserve(target);
    current.callbacks.delete(target);
    if (current.callbacks.size === 0) {
      current.observer.disconnect();
      sharedObserverPool.delete(key);
    }
  };
}

export interface SubfolderGlassCardProps {
  readonly folder: WorkspaceNode;
  readonly displayName: string;
  readonly itemCount: number;
  readonly previewDocs: readonly WorkspaceNode[];
  readonly docPreviews: ReadonlyArray<unknown>;
  readonly isDark: boolean;
  readonly shouldRenderPreviews: boolean;
  readonly onVisibilityChange?: (folderPath: string, visible: boolean) => void;
  readonly scrollRootRef?: React.RefObject<HTMLDivElement | null>;
  readonly renderNodeIcon: (node: WorkspaceNode, sizeClass?: string) => React.ReactNode;
  readonly renderPreviewBody: (preview: unknown) => React.ReactNode;
  readonly onSelect: (folderPath: string) => void;
}

/**
 * 从子文件夹直属文档中挑选最多 3 篇用于预览：
 * 1. 仅读取直属文档（不递归深层子目录）
 * 2. 优先覆盖不同 contentKind，不足 3 篇时再按原序补齐
 */
export function pickSubfolderPreviewDocs(
  folder: WorkspaceNode,
  limit = 3
): WorkspaceNode[] {
  const directDocs = (folder.children ?? []).filter((child) => child.nodeType !== 'folder');
  if (directDocs.length <= limit) return directDocs;

  const picked: WorkspaceNode[] = [];
  const pickedPaths = new Set<string>();
  const seenKinds = new Set<ContentKind | 'unknown'>();

  for (const doc of directDocs) {
    const kindKey: ContentKind | 'unknown' = doc.contentKind ?? 'unknown';
    if (!seenKinds.has(kindKey)) {
      seenKinds.add(kindKey);
      picked.push(doc);
      pickedPaths.add(doc.relativePath);
      if (picked.length >= limit) return picked;
    }
  }

  for (const doc of directDocs) {
    if (pickedPaths.has(doc.relativePath)) continue;
    picked.push(doc);
    if (picked.length >= limit) break;
  }

  return picked;
}

// 经典左高右低 S 形文件夹前盖轮廓（填充裁剪用，贴满 240x124 边界）
const FRONT_POCKET_PATH =
  'M 0 18 ' +
  'Q 0 0 18 0 ' +
  'L 80 0 ' +
  'C 98 0 108 19 128 19 ' +
  'L 222 19 ' +
  'Q 240 19 240 37 ' +
  'L 240 106 ' +
  'Q 240 124 222 124 ' +
  'L 18 124 ' +
  'Q 0 124 0 106 Z';

// 四边统一内缩 0.75 单位的描边路径，确保左右/底边 1px 描边不被 SVG 视口裁掉一半
const FRONT_POCKET_STROKE_PATH =
  'M 0.75 18 ' +
  'Q 0.75 0.75 18 0.75 ' +
  'L 80 0.75 ' +
  'C 98 0.75 108 19.5 128 19.5 ' +
  'L 222 19.5 ' +
  'Q 239.25 19.5 239.25 37 ' +
  'L 239.25 106 ' +
  'Q 239.25 123.25 222 123.25 ' +
  'L 18 123.25 ' +
  'Q 0.75 123.25 0.75 106 Z';

// 使用 data-URI SVG 作为 CSS mask-image，避免 Chromium/WebView2 中 clip-path + backdrop-filter 的矩形边缘残影
const FRONT_POCKET_MASK_URL = `url("data:image/svg+xml,${encodeURIComponent(
  `<svg xmlns='http://www.w3.org/2000/svg' viewBox='0 0 240 124' preserveAspectRatio='none'><path d='${FRONT_POCKET_PATH}' fill='black'/></svg>`
)}")`;

function getMiniCardPositionClass(index: number, total: number): string {
  if (total === 1) {
    return (
      'left-1/2 -translate-x-1/2 w-[68%] z-20 ' +
      'translate-y-[6px] -rotate-[1.2deg] ' +
      'group-hover:-translate-y-[12px] group-hover:rotate-0'
    );
  }
  if (total === 2) {
    if (index === 0) {
      return (
        'left-[7%] w-[60%] z-20 ' +
        'translate-y-[8px] -rotate-[4.5deg] ' +
        'group-hover:-translate-x-[8px] group-hover:-translate-y-[10px] group-hover:-rotate-[8.5deg]'
      );
    }
    return (
      'right-[7%] w-[60%] z-10 ' +
      'translate-y-[12px] rotate-[4deg] ' +
      'group-hover:translate-x-[8px] group-hover:-translate-y-[8px] group-hover:rotate-[8deg]'
    );
  }
  // total === 3
  if (index === 0) {
    return (
      'left-[4%] w-[54%] z-10 ' +
      'translate-y-[12px] -rotate-[6deg] ' +
      'group-hover:-translate-x-[10px] group-hover:-translate-y-[6px] group-hover:-rotate-[10deg]'
    );
  }
  if (index === 1) {
    return (
      'left-1/2 -translate-x-1/2 w-[60%] z-20 ' +
      'translate-y-[4px] -rotate-[0.8deg] ' +
      'group-hover:-translate-y-[15px] group-hover:rotate-0'
    );
  }
  return (
    'right-[4%] w-[54%] z-10 ' +
    'translate-y-[12px] rotate-[5.5deg] ' +
    'group-hover:translate-x-[10px] group-hover:-translate-y-[6px] group-hover:rotate-[10deg]'
  );
}

export const SubfolderGlassCard = React.memo(
  function SubfolderGlassCard({
    folder,
    displayName,
    itemCount,
    previewDocs,
    docPreviews,
    isDark,
    shouldRenderPreviews,
    onVisibilityChange,
    scrollRootRef,
    renderNodeIcon,
    renderPreviewBody,
    onSelect,
  }: SubfolderGlassCardProps) {
    const cardRef = useRef<HTMLButtonElement | null>(null);

    useEffect(() => {
      const el = cardRef.current;
      if (!el || !onVisibilityChange) return;
      if (typeof IntersectionObserver === 'undefined') {
        onVisibilityChange(folder.relativePath, true);
        return;
      }
      const rootEl = scrollRootRef?.current ?? null;
      const unobserve = observeWithSharedIntersectionObserver(rootEl, el, (isIntersecting) => {
        onVisibilityChange(folder.relativePath, isIntersecting);
      });
      return () => {
        unobserve();
        onVisibilityChange(folder.relativePath, false);
      };
    }, [folder.relativePath, onVisibilityChange, scrollRootRef]);

    // 严格贴合 Sedge 浅色（#f5f5f7 / #eceef1 / #ffffff）与深色（#181a1f / #20232a / #22262f）中性灰阶
    const backplateStyle: React.CSSProperties = isDark
      ? {
          background: 'linear-gradient(180deg, #252932 0%, #1c1f26 100%)',
          border: '1px solid rgba(255, 255, 255, 0.08)',
          boxShadow: '0 6px 18px rgba(0, 0, 0, 0.34)',
        }
      : {
          background: 'linear-gradient(180deg, #f3f4f6 0%, #e9ebef 100%)',
          border: '1px solid rgba(15, 23, 42, 0.075)',
          boxShadow: '0 3px 10px rgba(15, 23, 42, 0.05)',
        };

    // 纯半透明渐变填充（不使用 backdrop-filter，避免 3D rotateX 翻转时合成层丢失背景采样导致底部色差跳变）
    const frontGlassStyle: React.CSSProperties = isDark
      ? {
          maskImage: FRONT_POCKET_MASK_URL,
          WebkitMaskImage: FRONT_POCKET_MASK_URL,
          maskSize: '100% 100%',
          WebkitMaskSize: '100% 100%',
          maskRepeat: 'no-repeat',
          WebkitMaskRepeat: 'no-repeat',
          background:
            'linear-gradient(168deg, rgba(44, 48, 58, 0.86) 0%, rgba(33, 36, 44, 0.94) 55%, rgba(27, 30, 36, 0.98) 100%)',
        }
      : {
          maskImage: FRONT_POCKET_MASK_URL,
          WebkitMaskImage: FRONT_POCKET_MASK_URL,
          maskSize: '100% 100%',
          WebkitMaskSize: '100% 100%',
          maskRepeat: 'no-repeat',
          WebkitMaskRepeat: 'no-repeat',
          background:
            'linear-gradient(168deg, rgba(255, 255, 255, 0.88) 0%, rgba(248, 249, 251, 0.95) 55%, rgba(243, 244, 246, 0.99) 100%)',
        };

    return (
      <button
        ref={cardRef}
        type="button"
        title={displayName}
        onClick={() => onSelect(folder.relativePath)}
        style={{ perspective: '900px' }}
        className="group relative aspect-[4/3] w-full text-left outline-none focus-visible:ring-2 focus-visible:ring-[var(--accent)] focus-visible:ring-offset-2 focus-visible:ring-offset-[var(--bg-surface)] rounded-[18px] cursor-pointer select-none"
      >
        {/* 第 1 层：文件夹背板（底部与两侧微缩 1px，避免圆角下方露边或重色叠加） */}
        <div
          aria-hidden="true"
          style={backplateStyle}
          className="absolute inset-x-[1px] top-0 bottom-[1px] rounded-[18px] transition-shadow duration-[360ms] ease-[cubic-bezier(0.22,1,0.36,1)] group-hover:shadow-md"
        />

        {/* 第 2 层：夹在背板与前盖之间的直属文档迷你预览卡（空文件夹不放占位白纸，保持真实空态） */}
        {previewDocs.length > 0 && (
          <div
            aria-hidden="true"
            className="pointer-events-none absolute inset-x-0 top-0 bottom-[10%] z-10 overflow-visible"
          >
            {previewDocs.map((doc, idx) => {
              const docTitle = formatAutoUntitledDisplayName(doc.name, doc.relativePath);
              const preview = docPreviews[idx];
              return (
                <div
                  key={doc.relativePath}
                  className={`absolute top-[5%] h-[82%] overflow-hidden rounded-[11px] border px-3 pt-2.5 pb-2 transition-transform duration-[360ms] ease-[cubic-bezier(0.22,1,0.36,1)] ${
                    isDark
                      ? 'border-white/10 bg-[#262a33] shadow-[0_4px_12px_rgba(0,0,0,0.35)]'
                      : 'border-[var(--border-default)] bg-[var(--bg-elevated)] shadow-[0_3px_10px_rgba(15,23,42,0.07)]'
                  } ${getMiniCardPositionClass(idx, previewDocs.length)}`}
                >
                  <div className="truncate text-[11.5px] font-semibold leading-tight text-[var(--fg-primary)]">
                    {docTitle}
                  </div>
                  <div className="mt-1.5 overflow-hidden text-[9.5px] leading-[1.4] opacity-85 [&_p]:!text-[9.5px] [&_p]:!leading-[1.45] [&_*]:!text-[9px]">
                    {shouldRenderPreviews ? (
                      renderPreviewBody(preview)
                    ) : (
                      <div className="space-y-1.5 pt-0.5">
                        <div
                          className={`h-1.5 w-4/5 rounded-full ${
                            isDark ? 'bg-white/10' : 'bg-black/8'
                          }`}
                        />
                        <div
                          className={`h-1.5 w-3/5 rounded-full ${
                            isDark ? 'bg-white/8' : 'bg-black/6'
                          }`}
                        />
                      </div>
                    )}
                  </div>
                </div>
              );
            })}
          </div>
        )}

        {/* 第 3 层：半透明毛玻璃异形前盖（纯图形层做 3D 翻转，不包含文字，避免透视光栅化导致文字发虚） */}
        <div
          aria-hidden="true"
          className="pointer-events-none absolute inset-x-0 bottom-0 z-30 h-[56%] origin-bottom transition-transform duration-[360ms] ease-[cubic-bezier(0.22,1,0.36,1)] [transform:rotateX(0deg)] group-hover:[transform:rotateX(-16deg)]"
        >
          <div style={frontGlassStyle} className="absolute inset-0" />

          {/* 锐利轮廓描边（四边统一内缩，保证上下左右线条粗细完全一致） */}
          <svg
            viewBox="0 0 240 124"
            preserveAspectRatio="none"
            className="pointer-events-none absolute inset-0 h-full w-full overflow-visible"
          >
            <path
              d={FRONT_POCKET_STROKE_PATH}
              fill="none"
              stroke={isDark ? 'rgba(255, 255, 255, 0.13)' : 'rgba(15, 23, 42, 0.10)'}
              strokeWidth="1"
              vectorEffect="non-scaling-stroke"
            />
          </svg>
        </div>

        {/* 第 4 层：独立 2D 文字层（仅做轻量 2D 下移跟随前盖微动，保持原生像素级锐利） */}
        <div className="pointer-events-none absolute inset-x-0 bottom-0 z-40 flex h-[56%] flex-col justify-end px-4 pb-3 pt-4 transition-transform duration-[360ms] ease-[cubic-bezier(0.22,1,0.36,1)] group-hover:translate-y-[3px]">
          <div>
            <span
              className={`inline-flex items-center rounded-full px-2 py-0.5 text-[11px] font-medium tabular-nums leading-none ${
                isDark
                  ? 'border border-white/10 bg-[#2a2e38]/90 text-[var(--fg-secondary)]'
                  : 'border border-[var(--border-subtle)] bg-[var(--bg-elevated)] text-[var(--fg-secondary)] shadow-[0_1px_2px_rgba(15,23,42,0.04)]'
              }`}
            >
              {itemCount}
            </span>
          </div>
          <h3 className="mt-1.5 truncate text-[14px] font-semibold tracking-tight text-[var(--fg-primary)]">
            {displayName}
          </h3>
        </div>
      </button>
    );
  },
  (prev, next) => {
    if (
      prev.folder.relativePath !== next.folder.relativePath ||
      prev.displayName !== next.displayName ||
      prev.itemCount !== next.itemCount ||
      prev.isDark !== next.isDark ||
      prev.shouldRenderPreviews !== next.shouldRenderPreviews ||
      prev.previewDocs !== next.previewDocs ||
      prev.renderNodeIcon !== next.renderNodeIcon ||
      prev.renderPreviewBody !== next.renderPreviewBody ||
      prev.onSelect !== next.onSelect ||
      prev.onVisibilityChange !== next.onVisibilityChange ||
      prev.docPreviews.length !== next.docPreviews.length
    ) {
      return false;
    }
    for (let i = 0; i < prev.docPreviews.length; i += 1) {
      if (prev.docPreviews[i] !== next.docPreviews[i]) return false;
    }
    return true;
  }
);
