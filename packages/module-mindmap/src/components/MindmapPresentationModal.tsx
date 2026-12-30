import React, { useEffect, useMemo, useState } from 'react';
import {
  Check,
  ChevronLeft,
  ChevronRight,
  List,
  Sparkles,
  StickyNote,
  X,
} from 'lucide-react';
import { getMindmapColorPreset } from '../model';
import type { MindmapDocumentV1, MindmapNode } from '../types';
import { MindmapMarkerIcon } from './MindmapMarkerIcon';

export interface PresentationSlide {
  readonly nodeId: string;
  readonly isCover: boolean;
  readonly breadcrumb: readonly string[];
  readonly accentColor: string;
}

/**
 * 将思维导图拆解为演示幻灯片序列：
 * - 第 1 页为根节点封面与总览
 * - 随后按深度优先为每个一级分支及拥有子节点的深层主题生成独立演示页
 */
export function buildPresentationSlides(doc: MindmapDocumentV1): PresentationSlide[] {
  const root = doc.nodes[doc.rootId];
  if (!root) return [];
  const preset = getMindmapColorPreset(doc.colorPresetId);
  const slides: PresentationSlide[] = [
    {
      nodeId: doc.rootId,
      isCover: true,
      breadcrumb: [],
      accentColor: preset.rootBg,
    },
  ];

  const visited = new Set<string>([doc.rootId]);

  const walk = (nodeId: string, depth: number, path: string[], color: string) => {
    if (visited.has(nodeId)) return;
    const node = doc.nodes[nodeId];
    if (!node) return;
    visited.add(nodeId);

    const resolvedColor = node.branchColor || color;
    // 一级分支必定成页；更深层仅当有子节点或有较长备注时独立成页
    if (depth === 1 || node.childrenIds.length > 0 || (node.note && node.note.trim().length > 0)) {
      slides.push({
        nodeId,
        isCover: false,
        breadcrumb: path,
        accentColor: resolvedColor,
      });
    }

    const nextPath = [...path, node.text];
    for (const cid of node.childrenIds) {
      walk(cid, depth + 1, nextPath, resolvedColor);
    }
  };

  root.childrenIds.forEach((cid, idx) => {
    const color = doc.nodes[cid]?.branchColor || preset.branches[idx % preset.branches.length]!;
    walk(cid, 1, [root.text], color);
  });

  return slides;
}

export interface MindmapPresentationModalProps {
  readonly open: boolean;
  readonly doc: MindmapDocumentV1;
  readonly isDark: boolean;
  readonly onClose: () => void;
}

export const MindmapPresentationModal: React.FC<MindmapPresentationModalProps> = ({
  open,
  doc,
  isDark,
  onClose,
}) => {
  const slides = useMemo(() => buildPresentationSlides(doc), [doc]);
  const [index, setIndex] = useState(0);
  const [stepMode, setStepMode] = useState(false);
  const [revealedCount, setRevealedCount] = useState(0);
  const [showToc, setShowToc] = useState(false);

  const safeIdx = Math.min(index, Math.max(0, slides.length - 1));
  const currentSlide = slides[safeIdx];
  const currentNode: MindmapNode | undefined = currentSlide
    ? doc.nodes[currentSlide.nodeId]
    : undefined;
  const children = useMemo(
    () =>
      (currentNode?.childrenIds ?? [])
        .map((cid) => doc.nodes[cid])
        .filter((n): n is MindmapNode => Boolean(n)),
    [currentNode, doc.nodes]
  );

  useEffect(() => {
    if (open) {
      setIndex(0);
      setRevealedCount(0);
    }
  }, [open]);

  useEffect(() => {
    setRevealedCount(stepMode ? 1 : children.length);
  }, [safeIdx, stepMode, children.length]);

  useEffect(() => {
    if (!open) return;
    const onKey = (e: KeyboardEvent) => {
      if (e.key === 'Escape') {
        e.preventDefault();
        onClose();
      } else if (e.key === 'ArrowRight' || e.key === ' ' || e.key === 'Enter') {
        e.preventDefault();
        if (stepMode && revealedCount < children.length) {
          setRevealedCount((c) => c + 1);
        } else if (safeIdx < slides.length - 1) {
          setIndex(safeIdx + 1);
        }
      } else if (e.key === 'ArrowLeft') {
        e.preventDefault();
        if (safeIdx > 0) setIndex(safeIdx - 1);
      } else if (e.key === 'Home') {
        e.preventDefault();
        setIndex(0);
      } else if (e.key === 'End') {
        e.preventDefault();
        setIndex(Math.max(0, slides.length - 1));
      }
    };
    window.addEventListener('keydown', onKey);
    return () => window.removeEventListener('keydown', onKey);
  }, [open, onClose, safeIdx, slides.length, stepMode, revealedCount, children.length]);

  if (!open || !currentSlide || !currentNode) return null;

  const progressPct = slides.length > 1 ? ((safeIdx + 1) / slides.length) * 100 : 100;
  const visibleChildren = stepMode ? children.slice(0, revealedCount) : children;

  return (
    <div
      role="dialog"
      aria-modal="true"
      aria-label="思维导图演示模式"
      className={`fixed inset-0 z-50 flex flex-col overflow-hidden ${
        isDark ? 'bg-slate-950 text-slate-100' : 'bg-slate-50 text-slate-900'
      }`}
    >
      {/* 顶部控制栏 */}
      <div className="flex h-14 shrink-0 items-center justify-between px-6">
        <div className="flex items-center gap-2 text-xs text-[var(--fg-muted)]">
          {currentSlide.breadcrumb.length > 0 ? (
            currentSlide.breadcrumb.map((seg, i) => (
              <React.Fragment key={`${seg}-${i}`}>
                {i > 0 && <span className="opacity-40">/</span>}
                <span className="max-w-[180px] truncate">{seg}</span>
              </React.Fragment>
            ))
          ) : (
            <span className="font-medium">演示放映</span>
          )}
        </div>

        <div className="flex items-center gap-2">
          <button
            type="button"
            onClick={() => setStepMode((v) => !v)}
            className={`inline-flex items-center gap-1.5 rounded-full px-3 py-1.5 text-xs font-medium transition-colors ${
              stepMode
                ? 'bg-[var(--accent)] text-[var(--accent-fg)]'
                : isDark
                  ? 'bg-slate-800 text-slate-300 hover:bg-slate-700'
                  : 'bg-white text-slate-600 shadow-xs hover:bg-slate-100'
            }`}
          >
            <Sparkles className="h-3.5 w-3.5" />
            {stepMode ? '逐步展开：开' : '逐步展开：关'}
          </button>

          <button
            type="button"
            onClick={() => setShowToc((v) => !v)}
            className={`inline-flex items-center gap-1.5 rounded-full px-3 py-1.5 text-xs font-medium ${
              isDark
                ? 'bg-slate-800 text-slate-300 hover:bg-slate-700'
                : 'bg-white text-slate-600 shadow-xs hover:bg-slate-100'
            }`}
          >
            <List className="h-3.5 w-3.5" />
            目录
          </button>

          <button
            type="button"
            onClick={onClose}
            title="退出演示 (Esc)"
            className={`rounded-full p-2 ${
              isDark ? 'bg-slate-800 text-slate-300 hover:bg-slate-700' : 'bg-white text-slate-600 shadow-xs hover:bg-slate-100'
            }`}
          >
            <X className="h-4 w-4" />
          </button>
        </div>
      </div>

      {/* 主舞台内容 */}
      <div className="relative flex flex-1 items-center justify-center overflow-y-auto px-10 py-6">
        <div className="w-full max-w-5xl">
          {currentSlide.isCover ? (
            <div className="flex flex-col items-center text-center">
              <div
                style={{ backgroundColor: currentSlide.accentColor }}
                className="mb-6 h-1.5 w-20 rounded-full"
              />
              <h1 className="max-w-3xl text-4xl font-bold tracking-tight sm:text-5xl">
                {currentNode.text}
              </h1>
              {currentNode.note && (
                <p className="mt-5 max-w-2xl whitespace-pre-wrap text-base text-[var(--fg-secondary)]">
                  {currentNode.note}
                </p>
              )}
              {visibleChildren.length > 0 && (
                <div className="mt-10 flex flex-wrap justify-center gap-3">
                  {visibleChildren.map((child, idx) => (
                    <div
                      key={child.id}
                      className={`rounded-2xl border px-5 py-3 text-sm font-medium shadow-sm ${
                        isDark
                          ? 'border-slate-800 bg-slate-900/90 text-slate-200'
                          : 'border-slate-200 bg-white text-slate-800'
                      }`}
                    >
                      <span className="mr-2 opacity-50">{idx + 1}.</span>
                      {child.text}
                    </div>
                  ))}
                </div>
              )}
            </div>
          ) : (
            <div className="space-y-8">
              <div>
                <div className="flex items-center gap-3">
                  <span
                    style={{ backgroundColor: currentSlide.accentColor }}
                    className="h-8 w-1.5 rounded-full"
                  />
                  <h2 className="text-3xl font-bold tracking-tight sm:text-4xl">
                    {currentNode.text}
                  </h2>
                </div>
                {currentNode.tags && currentNode.tags.length > 0 && (
                  <div className="mt-3 ml-4 flex flex-wrap gap-1.5">
                    {currentNode.tags.map((t) => (
                      <span
                        key={t}
                        className="rounded-full bg-indigo-500/15 px-2.5 py-0.5 text-xs font-medium text-indigo-500 dark:text-indigo-300"
                      >
                        #{t}
                      </span>
                    ))}
                  </div>
                )}
                {currentNode.note && (
                  <div
                    className={`mt-4 ml-4 flex items-start gap-2 rounded-xl border p-4 text-sm ${
                      isDark
                        ? 'border-slate-800 bg-slate-900/80 text-slate-300'
                        : 'border-slate-200 bg-white text-slate-600'
                    }`}
                  >
                    <StickyNote className="mt-0.5 h-4 w-4 shrink-0 opacity-60" />
                    <div className="whitespace-pre-wrap leading-relaxed">{currentNode.note}</div>
                  </div>
                )}
              </div>

              {visibleChildren.length > 0 && (
                <div className="grid grid-cols-1 gap-4 sm:grid-cols-2 lg:grid-cols-3">
                  {visibleChildren.map((child) => {
                    const grandChildren = child.childrenIds
                      .map((gid) => doc.nodes[gid])
                      .filter((n): n is MindmapNode => Boolean(n));
                    return (
                      <div
                        key={child.id}
                        style={{ borderTopColor: currentSlide.accentColor }}
                        className={`rounded-2xl border border-t-4 p-5 shadow-sm transition-all ${
                          isDark
                            ? 'border-slate-800 bg-slate-900/90'
                            : 'border-slate-200 bg-white'
                        }`}
                      >
                        <div className="flex items-start gap-2">
                          {child.task && (
                            <span
                              className={`mt-0.5 flex h-4.5 w-4.5 shrink-0 items-center justify-center rounded border ${
                                child.task.checked
                                  ? 'border-emerald-500 bg-emerald-500 text-white'
                                  : 'border-slate-400'
                              }`}
                            >
                              {child.task.checked && <Check className="h-3 w-3 stroke-[2.5]" />}
                            </span>
                          )}
                          {child.markers?.map((mid) => (
                            <MindmapMarkerIcon
                              key={mid}
                              id={mid}
                              size={18}
                              className="mt-0.5 shrink-0"
                            />
                          ))}
                          <div className="text-base font-semibold leading-snug">{child.text}</div>
                        </div>

                        {child.note && (
                          <p className="mt-2 line-clamp-3 text-xs text-[var(--fg-muted)]">
                            {child.note}
                          </p>
                        )}

                        {grandChildren.length > 0 && (
                          <ul className="mt-3 space-y-1.5 border-t border-[var(--border-subtle)]/60 pt-3 text-xs text-[var(--fg-secondary)]">
                            {grandChildren.slice(0, 5).map((gc) => (
                              <li key={gc.id} className="flex items-center gap-1.5">
                                <span
                                  style={{ backgroundColor: currentSlide.accentColor }}
                                  className="h-1.5 w-1.5 shrink-0 rounded-full opacity-75"
                                />
                                <span className="truncate">{gc.text}</span>
                              </li>
                            ))}
                            {grandChildren.length > 5 && (
                              <li className="text-[11px] text-[var(--fg-muted)]">
                                … 还有 {grandChildren.length - 5} 项
                              </li>
                            )}
                          </ul>
                        )}
                      </div>
                    );
                  })}
                </div>
              )}
            </div>
          )}
        </div>

        {/* 右侧目录抽屉 */}
        {showToc && (
          <div
            className={`sedge-scroll absolute top-4 right-6 bottom-4 w-64 overflow-y-auto rounded-2xl border p-3 shadow-2xl ${
              isDark ? 'border-slate-800 bg-slate-900' : 'border-slate-200 bg-white'
            }`}
          >
            <div className="mb-2 px-2 text-xs font-semibold text-[var(--fg-muted)]">
              演示目录（共 {slides.length} 页）
            </div>
            <div className="space-y-1">
              {slides.map((s, idx) => {
                const n = doc.nodes[s.nodeId];
                return (
                  <button
                    key={s.nodeId}
                    type="button"
                    onClick={() => {
                      setIndex(idx);
                      setShowToc(false);
                    }}
                    className={`flex w-full items-center gap-2 rounded-lg px-2.5 py-1.5 text-left text-xs ${
                      idx === safeIdx
                        ? 'bg-[var(--accent)]/15 font-semibold text-[var(--accent)]'
                        : 'hover:bg-[var(--bg-muted)]'
                    }`}
                  >
                    <span className="w-5 shrink-0 text-[10px] opacity-55 tabular-nums">
                      {idx + 1}.
                    </span>
                    <span className="truncate">{n?.text || '未命名'}</span>
                  </button>
                );
              })}
            </div>
          </div>
        )}
      </div>

      {/* 底部进度条与翻页按钮 */}
      <div className="shrink-0 px-6 pb-5">
        <div className="mb-3 h-1 w-full overflow-hidden rounded-full bg-[var(--border-subtle)]">
          <div
            style={{
              width: `${progressPct}%`,
              backgroundColor: currentSlide.accentColor,
            }}
            className="h-full rounded-full transition-all duration-300"
          />
        </div>
        <div className="flex items-center justify-between text-xs text-[var(--fg-muted)]">
          <span>← / → 或 Space 翻页 · Esc 退出演示</span>
          <div className="flex items-center gap-2">
            <button
              type="button"
              disabled={safeIdx === 0}
              onClick={() => setIndex(Math.max(0, safeIdx - 1))}
              className="rounded-lg border border-[var(--border-subtle)] p-1.5 hover:bg-[var(--bg-muted)] disabled:opacity-35"
            >
              <ChevronLeft className="h-4 w-4" />
            </button>
            <span className="min-w-14 text-center font-medium tabular-nums">
              {safeIdx + 1} / {slides.length}
            </span>
            <button
              type="button"
              disabled={safeIdx >= slides.length - 1 && (!stepMode || revealedCount >= children.length)}
              onClick={() => {
                if (stepMode && revealedCount < children.length) {
                  setRevealedCount((c) => c + 1);
                } else if (safeIdx < slides.length - 1) {
                  setIndex(safeIdx + 1);
                }
              }}
              className="rounded-lg border border-[var(--border-subtle)] p-1.5 hover:bg-[var(--bg-muted)] disabled:opacity-35"
            >
              <ChevronRight className="h-4 w-4" />
            </button>
          </div>
        </div>
      </div>
    </div>
  );
};
