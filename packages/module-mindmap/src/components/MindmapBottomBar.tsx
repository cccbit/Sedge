import React, { useCallback, useEffect, useLayoutEffect, useRef, useState } from 'react';
import {
  Bold,
  Braces,
  CheckSquare,
  ClipboardPaste,
  Copy,
  CornerDownRight,
  Focus,
  GitPullRequestDraft,
  Highlighter,
  Italic,
  Link2,
  MoreHorizontal,
  Palette,
  Plus,
  RotateCcw,
  Smile,
  SquareDashed,
  Strikethrough,
  Trash2,
  Underline,
} from 'lucide-react';
import { Select } from '@sedge/ui';
import { toggleMarkerInList } from '../markers';
import { validateExternalUrl } from '../model';
import type {
  MindmapNode,
  MindmapNodeShape,
  MindmapNodeStyle,
  MindmapRelation,
  MindmapSummary,
  MindmapSummaryStyle,
} from '../types';
import { MindmapMarkerPicker } from './MindmapMarkerIcon';

export interface MindmapDocSuggestionItem {
  readonly relativePath: string;
  readonly title: string;
}

export interface MindmapBottomBarProps {
  readonly stageWidth?: number;
  readonly reservedRightWidth?: number;
  readonly node?: MindmapNode | null;
  readonly summary?: MindmapSummary | null;
  readonly relation?: MindmapRelation | null;
  readonly isRoot: boolean;
  readonly multiSelectCount: number;
  readonly allMultiSelectedHaveTask?: boolean;
  readonly hasBoundary: boolean;
  readonly isRelationMode: boolean;
  readonly linkSuggestions: readonly MindmapDocSuggestionItem[];
  readonly onUpdateNode: (patch: Partial<Omit<MindmapNode, 'id' | 'childrenIds'>>) => void;
  readonly onBatchUpdateStyle: (patch: Partial<MindmapNodeStyle>, branchColor?: string) => void;
  readonly onBatchToggleMarker?: (markerId: string) => void;
  readonly onUpdateSummaryStyle?: (
    summaryId: string,
    patch: Partial<MindmapSummaryStyle>
  ) => void;
  readonly onResetSummaryStyle?: (summaryId: string) => void;
  readonly onDeleteSummary?: (summaryId: string) => void;
  readonly onUpdateRelation?: (
    relationId: string,
    patch: Partial<Omit<MindmapRelation, 'id' | 'fromNodeId' | 'toNodeId'>>
  ) => void;
  readonly onDeleteRelation?: (relationId: string) => void;
  readonly onCopy?: () => void;
  readonly onPaste?: () => void;
  readonly hasClipboard?: boolean;
  readonly onAddChild: () => void;
  readonly onAddSibling: () => void;
  readonly onInsertParent: () => void;
  readonly onEditDescription: () => void;
  readonly onToggleTask: () => void;
  readonly onStartRelation: () => void;
  readonly onAddSummary: () => void;
  readonly onToggleBoundary: () => void;
  readonly onFocusBranch: () => void;
  readonly onDeleteSingle: () => void;
  readonly onDeleteSubtree: () => void;
}

type PopoverKey =
  | 'text'
  | 'fill'
  | 'color'
  | 'branch'
  | 'markers'
  | 'link'
  | 'more'
  | null;

const SWATCH_COLORS = [
  '#2563EB',
  '#3B82F6',
  '#8B5CF6',
  '#EC4899',
  '#EF4444',
  '#F97316',
  '#F59E0B',
  '#10B981',
  '#06B6D4',
  '#475569',
];

const HIGHLIGHT_SWATCHES = [
  '#FECACA',
  '#FDE68A',
  '#FBCFE8',
  '#BFDBFE',
  '#99F6E4',
  '#D9F99D',
  '#E2E8F0',
];

const SHAPE_OPTIONS: readonly { id: MindmapNodeShape; label: string }[] = [
  { id: 'rounded', label: '圆角' },
  { id: 'pill', label: '胶囊' },
  { id: 'underline', label: '下划线' },
  { id: 'rectangle', label: '直角' },
];

/**
 * 底部居中纯图标样式工具条（选中节点时浮现，点击图标在上方展开二级小浮层）
 */
export const MindmapBottomBar: React.FC<MindmapBottomBarProps> = ({
  stageWidth = 1200,
  reservedRightWidth = 204,
  node = null,
  summary = null,
  relation = null,
  isRoot,
  multiSelectCount,
  allMultiSelectedHaveTask = false,
  hasBoundary,
  isRelationMode,
  linkSuggestions,
  onUpdateNode,
  onBatchUpdateStyle,
  onBatchToggleMarker,
  onUpdateSummaryStyle,
  onResetSummaryStyle,
  onDeleteSummary,
  onUpdateRelation,
  onDeleteRelation,
  onCopy,
  onPaste,
  hasClipboard = false,
  onAddChild,
  onAddSibling,
  onInsertParent,
  onEditDescription,
  onToggleTask,
  onStartRelation,
  onAddSummary,
  onToggleBoundary,
  onFocusBranch,
  onDeleteSingle,
  onDeleteSubtree,
}) => {
  const mode: 'node' | 'summary' | 'relation' = relation
    ? 'relation'
    : summary
      ? 'summary'
      : 'node';
  const [openPopover, setOpenPopover] = useState<PopoverKey>(null);
  const [popoverLeft, setPopoverLeft] = useState<number>(0);
  const [urlDraft, setUrlDraft] = useState(node?.externalUrl ?? '');
  const [urlError, setUrlError] = useState<string | null>(null);
  const barRef = useRef<HTMLDivElement | null>(null);
  const pillRef = useRef<HTMLDivElement | null>(null);
  const popoverRef = useRef<HTMLDivElement | null>(null);
  const anchorBtnRef = useRef<HTMLButtonElement | null>(null);
  const closeTimerRef = useRef<number | null>(null);
  const [pillWidth, setPillWidth] = useState(460);

  useEffect(() => {
    setOpenPopover(null);
  }, [mode, node?.id, summary?.id, relation?.id]);

  useEffect(() => {
    const el = pillRef.current;
    if (!el || typeof ResizeObserver === 'undefined') return;
    const ro = new ResizeObserver((entries) => {
      const w = entries[0]?.contentRect.width;
      if (typeof w === 'number' && w > 0) setPillWidth(Math.ceil(w));
    });
    ro.observe(el);
    setPillWidth(Math.ceil(el.getBoundingClientRect().width) || 460);
    return () => ro.disconnect();
  }, [multiSelectCount, mode]);

  // 套用白板底部 Dock 窄屏避让算法：宽屏居中，窄屏向左避让右下角缩放块，绝不重叠
  const availableW = Math.max(160, stageWidth - 16 - reservedRightWidth - 12 - 16);
  const effectiveDockW = Math.min(pillWidth, availableW);
  const centeredLeft = (stageWidth - effectiveDockW) / 2;
  const maxLeft = stageWidth - 16 - reservedRightWidth - 12 - effectiveDockW;
  const bottomDockLeft = Math.round(Math.max(16, Math.min(centeredLeft, maxLeft)));

  useEffect(() => {
    setUrlDraft(node?.externalUrl ?? '');
    setUrlError(null);
  }, [node?.id, node?.externalUrl]);

  const tryCommitUrl = (raw: string) => {
    if (!node) return;
    const res = validateExternalUrl(raw);
    if (!res.valid) {
      setUrlError(res.error ?? '链接格式不正确');
      return;
    }
    setUrlError(null);
    setUrlDraft(res.normalized ?? '');
    if (res.normalized !== node.externalUrl) {
      onUpdateNode({ externalUrl: res.normalized });
    }
  };

  // 点击工具条外自动收起二级浮层
  useEffect(() => {
    if (!openPopover) return;
    const onPointerDown = (e: MouseEvent) => {
      if (barRef.current && !barRef.current.contains(e.target as Node)) {
        setOpenPopover(null);
      }
    };
    window.addEventListener('mousedown', onPointerDown);
    return () => window.removeEventListener('mousedown', onPointerDown);
  }, [openPopover]);

  const curStyle: Partial<MindmapNodeStyle> =
    mode === 'summary' ? (summary?.style ?? {}) : (node?.style ?? {});
  const patchStyle = (patch: Partial<MindmapNodeStyle>) => {
    if (mode === 'summary' && summary && onUpdateSummaryStyle) {
      onUpdateSummaryStyle(summary.id, patch);
      return;
    }
    if (!node) return;
    if (multiSelectCount > 1) {
      onBatchUpdateStyle(patch);
    } else {
      onUpdateNode({ style: { ...(node.style ?? {}), ...patch } });
    }
  };

  const cancelClosePopover = useCallback(() => {
    if (closeTimerRef.current !== null) {
      window.clearTimeout(closeTimerRef.current);
      closeTimerRef.current = null;
    }
  }, []);

  const scheduleClosePopover = useCallback(() => {
    cancelClosePopover();
    closeTimerRef.current = window.setTimeout(() => {
      closeTimerRef.current = null;
      const activeEl = document.activeElement;
      if (
        popoverRef.current &&
        activeEl &&
        popoverRef.current.contains(activeEl) &&
        (activeEl.tagName === 'INPUT' || activeEl.tagName === 'TEXTAREA')
      ) {
        return;
      }
      setOpenPopover(null);
    }, 160);
  }, [cancelClosePopover]);

  useEffect(() => () => cancelClosePopover(), [cancelClosePopover]);

  const openByHover = (key: PopoverKey, btn?: HTMLButtonElement | null) => {
    cancelClosePopover();
    anchorBtnRef.current = btn ?? null;
    setOpenPopover(key);
  };

  const toggle = (key: PopoverKey, btn?: HTMLButtonElement | null) => {
    cancelClosePopover();
    if (openPopover === key) {
      setOpenPopover(null);
      anchorBtnRef.current = null;
      return;
    }
    anchorBtnRef.current = btn ?? null;
    setOpenPopover(key);
  };

  const updatePopoverPosition = useCallback(() => {
    const barEl = barRef.current;
    const popEl = popoverRef.current;
    const btnEl = anchorBtnRef.current;
    if (!barEl || !popEl || !btnEl) return;
    const barRect = barEl.getBoundingClientRect();
    const btnRect = btnEl.getBoundingClientRect();
    const popRect = popEl.getBoundingClientRect();
    const btnCenterInBar = btnRect.left - barRect.left + btnRect.width / 2;
    const idealLeft = btnCenterInBar - popRect.width / 2;

    let nextLeft: number;
    if (popRect.width <= barRect.width) {
      nextLeft = Math.max(0, Math.min(idealLeft, barRect.width - popRect.width));
    } else {
      const minStageLeft = 12 - barRect.left;
      const maxStageLeft = stageWidth - 12 - barRect.left - popRect.width;
      nextLeft = Math.max(minStageLeft, Math.min(idealLeft, maxStageLeft));
    }
    setPopoverLeft(Math.round(nextLeft));
  }, [stageWidth]);

  useLayoutEffect(() => {
    if (!openPopover) return;
    updatePopoverPosition();
  }, [openPopover, bottomDockLeft, pillWidth, multiSelectCount, updatePopoverPosition]);

  const iconBtnCls = (active = false) =>
    `flex h-8 w-8 items-center justify-center rounded-lg transition-colors cursor-pointer ${
      active
        ? 'bg-[var(--bg-hover)] text-[var(--accent)]'
        : 'text-[var(--fg-secondary)] hover:bg-[var(--bg-hover)] hover:text-[var(--fg-primary)]'
    }`;

  return (
    <div
      ref={barRef}
      onKeyDown={(e) => e.stopPropagation()}
      style={{
        left: `${bottomDockLeft}px`,
        maxWidth: `${availableW}px`,
      }}
      className="pointer-events-auto absolute bottom-4 z-30"
    >
      {/* 上方浮出的二级操作面板：跟随触发按钮锚点对齐，支持悬停展开并自动防溢出 */}
      {openPopover && (
        <div
          ref={popoverRef}
          onMouseEnter={cancelClosePopover}
          onMouseLeave={scheduleClosePopover}
          style={{ left: `${popoverLeft}px` }}
          className="absolute bottom-full pb-2 w-max"
        >
          {openPopover === 'text' && (
            <div className="flex items-center gap-1 rounded-xl border border-[var(--border-default)] bg-[var(--bg-elevated)] px-2 py-1.5 shadow-[var(--shadow-lg)]">
          <button
            type="button"
            title="加粗"
            onClick={() => patchStyle({ bold: !curStyle.bold })}
            className={iconBtnCls(Boolean(curStyle.bold))}
          >
            <Bold className="h-4 w-4" />
          </button>
          <button
            type="button"
            title="斜体"
            onClick={() => patchStyle({ italic: !curStyle.italic })}
            className={iconBtnCls(Boolean(curStyle.italic))}
          >
            <Italic className="h-4 w-4" />
          </button>
          <button
            type="button"
            title="下划线"
            onClick={() => patchStyle({ underline: !curStyle.underline })}
            className={iconBtnCls(Boolean(curStyle.underline))}
          >
            <Underline className="h-4 w-4" />
          </button>
          <button
            type="button"
            title="删除线"
            onClick={() => patchStyle({ strikethrough: !curStyle.strikethrough })}
            className={iconBtnCls(Boolean(curStyle.strikethrough))}
          >
            <Strikethrough className="h-4 w-4" />
          </button>
        </div>
      )}

      {openPopover === 'fill' && (
        <div className="rounded-xl border border-[var(--border-default)] bg-[var(--bg-elevated)] p-2.5 shadow-[var(--shadow-lg)]">
          <div className="mb-1.5 text-[11px] font-medium text-[var(--fg-muted)]">文字高亮</div>
          <div className="flex items-center gap-1.5">
            {HIGHLIGHT_SWATCHES.map((c) => (
              <button
                key={c}
                type="button"
                onClick={() => patchStyle({ highlightColor: c })}
                style={{ backgroundColor: c }}
                className={`h-5 w-5 rounded-md border border-black/15 transition-transform hover:scale-110 cursor-pointer ${
                  curStyle.highlightColor === c ? 'ring-2 ring-[var(--accent)] ring-offset-1' : ''
                }`}
              />
            ))}
            {curStyle.highlightColor && (
              <button
                type="button"
                title="清除文字高亮"
                onClick={() => patchStyle({ highlightColor: undefined })}
                className="ml-1 rounded p-1 text-[var(--fg-muted)] hover:bg-[var(--bg-hover)] cursor-pointer"
              >
                <RotateCcw className="h-3.5 w-3.5" />
              </button>
            )}
          </div>
        </div>
      )}

      {openPopover === 'color' && (
        <div className="rounded-xl border border-[var(--border-default)] bg-[var(--bg-elevated)] p-2.5 shadow-[var(--shadow-lg)]">
          <div className="mb-1.5 text-[11px] font-medium text-[var(--fg-muted)]">文字颜色</div>
          <div className="flex items-center gap-1.5">
            {['#0F172A', '#FFFFFF', ...SWATCH_COLORS].map((c) => (
              <button
                key={c}
                type="button"
                onClick={() => patchStyle({ textColor: c })}
                style={{ backgroundColor: c }}
                className={`h-5 w-5 rounded-full border border-black/15 transition-transform hover:scale-110 cursor-pointer ${
                  curStyle.textColor === c ? 'ring-2 ring-[var(--accent)] ring-offset-1' : ''
                }`}
              />
            ))}
            {curStyle.textColor && (
              <button
                type="button"
                title="恢复默认文字色"
                onClick={() => patchStyle({ textColor: undefined })}
                className="ml-1 rounded p-1 text-[var(--fg-muted)] hover:bg-[var(--bg-hover)] cursor-pointer"
              >
                <RotateCcw className="h-3.5 w-3.5" />
              </button>
            )}
          </div>
        </div>
      )}

      {openPopover === 'branch' && (
        <div className="w-64 space-y-2.5 rounded-xl border border-[var(--border-default)] bg-[var(--bg-elevated)] p-3 shadow-[var(--shadow-lg)]">
          <div>
            <div className="mb-1.5 text-[11px] font-medium text-[var(--fg-muted)]">
              {mode === 'relation'
                ? '线条颜色'
                : mode === 'summary'
                  ? '括号与边框色'
                  : '分支与连线色'}
            </div>
            <div className="flex flex-wrap gap-1.5">
              {SWATCH_COLORS.map((c) => {
                const active =
                  mode === 'relation'
                    ? relation?.color === c
                    : mode === 'summary'
                      ? summary?.style?.bracketColor === c
                      : node?.branchColor === c;
                return (
                  <button
                    key={c}
                    type="button"
                    onClick={() => {
                      if (mode === 'relation' && relation && onUpdateRelation) {
                        onUpdateRelation(relation.id, { color: c });
                      } else if (mode === 'summary' && summary && onUpdateSummaryStyle) {
                        onUpdateSummaryStyle(summary.id, { bracketColor: c, borderColor: c });
                      } else if (multiSelectCount > 1) {
                        onBatchUpdateStyle({}, c);
                      } else {
                        onUpdateNode({ branchColor: c });
                      }
                    }}
                    style={{ backgroundColor: c }}
                    className={`h-5 w-5 rounded-full border border-black/15 transition-transform hover:scale-110 cursor-pointer ${
                      active ? 'ring-2 ring-[var(--accent)] ring-offset-1' : ''
                    }`}
                  />
                );
              })}
            </div>
          </div>
          {mode !== 'relation' && (
            <div>
              <div className="mb-1.5 text-[11px] font-medium text-[var(--fg-muted)]">
                {mode === 'summary' ? '概要形状' : '节点形状'}
              </div>
              <div className={`grid gap-1 ${mode === 'node' && isRoot ? 'grid-cols-3' : 'grid-cols-4'}`}>
                {SHAPE_OPTIONS.filter((opt) => !(mode === 'node' && isRoot) || opt.id !== 'underline').map((opt) => (
                  <button
                    key={opt.id}
                    type="button"
                    onClick={() => patchStyle({ shape: opt.id })}
                    className={`rounded-lg border py-1 text-[11px] cursor-pointer ${
                      (curStyle.shape ?? 'rounded') === opt.id
                        ? 'border-[var(--accent)] bg-[var(--accent)]/12 font-medium text-[var(--accent)]'
                        : 'border-[var(--border-subtle)] text-[var(--fg-secondary)] hover:bg-[var(--bg-hover)]'
                    }`}
                  >
                    {opt.label}
                  </button>
                ))}
              </div>
            </div>
          )}
          {mode === 'node' && node && (node.style || node.branchColor) && (
            <button
              type="button"
              onClick={() => onUpdateNode({ style: undefined, branchColor: undefined })}
              className="flex w-full items-center justify-center gap-1 rounded-lg border border-[var(--border-subtle)] py-1 text-[11px] text-[var(--fg-secondary)] hover:bg-[var(--bg-hover)] cursor-pointer"
            >
              <RotateCcw className="h-3 w-3" />
              恢复主题默认
            </button>
          )}
          {mode === 'summary' && summary?.style && onResetSummaryStyle && (
            <button
              type="button"
              onClick={() => onResetSummaryStyle(summary.id)}
              className="flex w-full items-center justify-center gap-1 rounded-lg border border-[var(--border-subtle)] py-1 text-[11px] text-[var(--fg-secondary)] hover:bg-[var(--bg-hover)] cursor-pointer"
            >
              <RotateCcw className="h-3 w-3" />
              恢复主题默认
            </button>
          )}
        </div>
      )}

      {openPopover === 'markers' && node && (
        <div className="w-72 overflow-hidden rounded-xl border border-[var(--border-default)] bg-[var(--bg-elevated)] text-xs shadow-[var(--shadow-lg)]">
          <MindmapMarkerPicker
            activeMarkers={multiSelectCount > 1 ? [] : node.markers}
            className="p-3"
            onSelectMarker={(markerId) => {
              if (multiSelectCount > 1 && onBatchToggleMarker) {
                onBatchToggleMarker(markerId);
              } else {
                const next = toggleMarkerInList(node.markers, markerId);
                onUpdateNode({ markers: next.length > 0 ? next : undefined });
              }
            }}
          />
        </div>
      )}

      {openPopover === 'link' && node && (
        <div className="w-72 space-y-2.5 rounded-xl border border-[var(--border-default)] bg-[var(--bg-elevated)] p-3 text-xs shadow-[var(--shadow-lg)]">
          <div>
            <div className="mb-1 text-[11px] font-medium text-[var(--fg-muted)]">关联工作空间文档</div>
            <Select
              size="sm"
              className="w-full"
              ariaLabel="关联工作空间文档"
              value={node.docLink ?? ''}
              onChange={(val) => onUpdateNode({ docLink: val || undefined })}
              options={[
                { value: '', label: '无关联文档' },
                ...linkSuggestions.map((s) => ({
                  value: s.relativePath,
                  label: s.title,
                  description: s.relativePath,
                })),
              ]}
            />
          </div>
          <div>
            <div className="mb-1 text-[11px] font-medium text-[var(--fg-muted)]">外部网页链接</div>
            <input
              type="url"
              value={urlDraft}
              placeholder="https://example.com"
              aria-invalid={Boolean(urlError)}
              onChange={(e) => {
                const val = e.target.value;
                setUrlDraft(val);
                if (urlError) {
                  const check = validateExternalUrl(val);
                  if (check.valid) setUrlError(null);
                }
              }}
              onBlur={() => tryCommitUrl(urlDraft)}
              onKeyDown={(e) => {
                if (e.key === 'Enter') {
                  e.preventDefault();
                  tryCommitUrl(urlDraft);
                }
              }}
              className={`selectable-text w-full rounded-lg border bg-[var(--bg-app)] px-2.5 py-1.5 text-xs text-[var(--fg-primary)] outline-none ${
                urlError
                  ? 'border-red-500 focus:border-red-500'
                  : 'border-[var(--border-subtle)] focus:border-[var(--accent)]'
              }`}
            />
            {urlError && (
              <div className="mt-1 text-[11px] text-red-500">{urlError}</div>
            )}
          </div>
        </div>
      )}

      {openPopover === 'more' && node && (
        <div className="w-48 space-y-0.5 rounded-xl border border-[var(--border-default)] bg-[var(--bg-elevated)] p-1.5 text-xs shadow-[var(--shadow-lg)]">
          <button
            type="button"
            onClick={() => {
              onAddChild();
              setOpenPopover(null);
            }}
            className="flex w-full items-center justify-between rounded-lg px-2.5 py-1.5 text-[var(--fg-primary)] hover:bg-[var(--bg-hover)] cursor-pointer"
          >
            <span className="inline-flex items-center gap-2">
              <Plus className="h-3.5 w-3.5" />
              插入子节点
            </span>
            <span className="text-[10px] text-[var(--fg-muted)]">Tab</span>
          </button>
          {!isRoot && (
            <>
              <button
                type="button"
                onClick={() => {
                  onAddSibling();
                  setOpenPopover(null);
                }}
                className="flex w-full items-center justify-between rounded-lg px-2.5 py-1.5 text-[var(--fg-primary)] hover:bg-[var(--bg-hover)] cursor-pointer"
              >
                <span className="inline-flex items-center gap-2">
                  <CornerDownRight className="h-3.5 w-3.5" />
                  插入同级节点
                </span>
                <span className="text-[10px] text-[var(--fg-muted)]">Enter</span>
              </button>
              <button
                type="button"
                onClick={() => {
                  onInsertParent();
                  setOpenPopover(null);
                }}
                className="flex w-full items-center justify-between rounded-lg px-2.5 py-1.5 text-[var(--fg-primary)] hover:bg-[var(--bg-hover)] cursor-pointer"
              >
                <span className="inline-flex items-center gap-2">
                  <GitPullRequestDraft className="h-3.5 w-3.5" />
                  插入父节点
                </span>
                <span className="text-[10px] text-[var(--fg-muted)]">⇧Tab</span>
              </button>
              <button
                type="button"
                onClick={() => {
                  onFocusBranch();
                  setOpenPopover(null);
                }}
                className="flex w-full items-center gap-2 rounded-lg px-2.5 py-1.5 text-[var(--fg-primary)] hover:bg-[var(--bg-hover)] cursor-pointer"
              >
                <Focus className="h-3.5 w-3.5" />
                聚焦此分支
              </button>
            </>
          )}
          {!isRoot && (
            <>
              <div className="my-1 h-px bg-[var(--border-subtle)]" />
              {node.childrenIds.length > 0 && (
                <button
                  type="button"
                  onClick={() => {
                    onDeleteSingle();
                    setOpenPopover(null);
                  }}
                  className="flex w-full items-center justify-between rounded-lg px-2.5 py-1.5 text-[var(--fg-primary)] hover:bg-[var(--bg-hover)] cursor-pointer"
                >
                  <span className="inline-flex items-center gap-2">
                    <Trash2 className="h-3.5 w-3.5" />
                    仅删当前节点
                  </span>
                  <span className="text-[10px] text-[var(--fg-muted)]">⌫</span>
                </button>
              )}
              <button
                type="button"
                onClick={() => {
                  onDeleteSubtree();
                  setOpenPopover(null);
                }}
                className="flex w-full items-center justify-between rounded-lg px-2.5 py-1.5 text-[var(--danger)] hover:bg-[var(--danger-soft)] cursor-pointer"
              >
                <span className="inline-flex items-center gap-2">
                  <Trash2 className="h-3.5 w-3.5" />
                  删除子树
                </span>
                <span className="text-[10px]">Del</span>
              </button>
            </>
          )}
        </div>
      )}
        </div>
      )}

      {/* 底部主胶囊：纯图标样式与结构操作栏 */}
      <div
        ref={pillRef}
        onScroll={updatePopoverPosition}
        className="sedge-scroll flex max-w-full items-center gap-0.5 overflow-x-auto rounded-xl border border-[var(--border-default)] bg-[var(--bg-elevated)]/95 px-2 py-1 shadow-[var(--shadow-md)] backdrop-blur-md"
      >
        {mode === 'node' && multiSelectCount > 1 && (
          <>
            <span className="px-2 text-[11px] font-medium text-[var(--fg-muted)] tabular-nums">
              {multiSelectCount} 项
            </span>
            <div className="mx-0.5 h-4 w-px bg-[var(--border-subtle)]" />
          </>
        )}

        {/* 1. 文字格式 Aa（节点与概要通用） */}
        {mode !== 'relation' && (
          <button
            type="button"
            title="文字样式"
            aria-label="文字样式"
            onMouseEnter={(e) => openByHover('text', e.currentTarget)}
            onMouseLeave={scheduleClosePopover}
            onClick={(e) => toggle('text', e.currentTarget)}
            className={iconBtnCls(openPopover === 'text')}
          >
            <span className="text-[13px] font-semibold tracking-tight">Aa</span>
          </button>
        )}

        {/* 2. 文字高亮（节点与概要通用） */}
        {mode !== 'relation' && (
          <button
            type="button"
            title="文字高亮"
            aria-label="文字高亮"
            onMouseEnter={(e) => openByHover('fill', e.currentTarget)}
            onMouseLeave={scheduleClosePopover}
            onClick={(e) => toggle('fill', e.currentTarget)}
            className={`relative ${iconBtnCls(openPopover === 'fill')}`}
          >
            <Highlighter className="h-4 w-4" />
            <span
              style={{ backgroundColor: curStyle.highlightColor || '#FDE68A' }}
              className="absolute bottom-1 h-0.5 w-4 rounded-full"
            />
          </button>
        )}

        {/* 3. 文字颜色（节点与概要通用） */}
        {mode !== 'relation' && (
          <button
            type="button"
            title="文字颜色"
            aria-label="文字颜色"
            onMouseEnter={(e) => openByHover('color', e.currentTarget)}
            onMouseLeave={scheduleClosePopover}
            onClick={(e) => toggle('color', e.currentTarget)}
            className={`relative ${iconBtnCls(openPopover === 'color')}`}
          >
            <span className="text-[13px] font-semibold leading-none">A</span>
            <span
              style={{ backgroundColor: curStyle.textColor || '#EF4444' }}
              className="absolute bottom-1 h-0.5 w-4 rounded-full"
            />
          </button>
        )}

        {/* 4. 颜色与形状（节点 / 概要 / 连接线通用） */}
        <button
          type="button"
          title={
            mode === 'relation'
              ? '线条颜色'
              : mode === 'summary'
                ? '颜色与形状'
                : '分支颜色与节点形状'
          }
          aria-label="颜色与形状"
          onMouseEnter={(e) => openByHover('branch', e.currentTarget)}
          onMouseLeave={scheduleClosePopover}
          onClick={(e) => toggle('branch', e.currentTarget)}
          className={iconBtnCls(openPopover === 'branch')}
        >
          <Palette className="h-4 w-4" />
        </button>

        <div className="mx-1 h-4 w-px bg-[var(--border-subtle)]" />

        {/* 5. 连接线 / 概要仅保留通用删除，专属属性统一在右侧 Tab 面板编辑 */}
        {mode === 'relation' && relation && onDeleteRelation ? (
          <button
            type="button"
            title="删除连接"
            aria-label="删除连接"
            onClick={() => onDeleteRelation(relation.id)}
            className="flex h-8 w-8 items-center justify-center rounded-lg text-[var(--danger)] transition-colors hover:bg-[var(--danger-soft)] cursor-pointer"
          >
            <Trash2 className="h-4 w-4" />
          </button>
        ) : mode === 'summary' && summary && onDeleteSummary ? (
          <button
            type="button"
            title="删除概要"
            aria-label="删除概要"
            onClick={() => onDeleteSummary(summary.id)}
            className="flex h-8 w-8 items-center justify-center rounded-lg text-[var(--danger)] transition-colors hover:bg-[var(--danger-soft)] cursor-pointer"
          >
            <Trash2 className="h-4 w-4" />
          </button>
        ) : node && multiSelectCount > 1 ? (
          <>
            {/* 批量添加/删除待办 */}
            <button
              type="button"
              title={allMultiSelectedHaveTask ? '删除待办' : '添加待办'}
              aria-label={allMultiSelectedHaveTask ? '删除待办' : '添加待办'}
              onClick={onToggleTask}
              className={iconBtnCls(allMultiSelectedHaveTask)}
            >
              <CheckSquare className="h-4 w-4" />
            </button>

            {/* 批量图标标记 */}
            <button
              type="button"
              title="批量图标标记"
              aria-label="批量图标标记"
              onMouseEnter={(e) => openByHover('markers', e.currentTarget)}
              onMouseLeave={scheduleClosePopover}
              onClick={(e) => toggle('markers', e.currentTarget)}
              className={iconBtnCls(openPopover === 'markers')}
            >
              <Smile className="h-4 w-4" />
            </button>

            <div className="mx-1 h-4 w-px bg-[var(--border-subtle)]" />

            {/* 复制 */}
            {onCopy && (
              <button
                type="button"
                title="复制选中节点"
                aria-label="复制"
                onClick={onCopy}
                className={iconBtnCls(false)}
              >
                <Copy className="h-4 w-4" />
              </button>
            )}

            {/* 粘贴 */}
            {onPaste && (
              <button
                type="button"
                title="粘贴为子节点"
                aria-label="粘贴"
                disabled={!hasClipboard}
                onClick={onPaste}
                className={`${iconBtnCls(false)} disabled:opacity-35 disabled:pointer-events-none`}
              >
                <ClipboardPaste className="h-4 w-4" />
              </button>
            )}

            {/* 批量删除 */}
            <button
              type="button"
              title="删除选中节点"
              aria-label="删除选中节点"
              onClick={onDeleteSubtree}
              className="flex h-8 w-8 items-center justify-center rounded-lg text-[var(--danger)] transition-colors hover:bg-[var(--danger-soft)] cursor-pointer"
            >
              <Trash2 className="h-4 w-4" />
            </button>
          </>
        ) : node ? (
          <>
            <button
              type="button"
              title="编辑描述"
              aria-label="编辑描述"
              onClick={() => {
                setOpenPopover(null);
                onEditDescription();
              }}
              className={iconBtnCls(Boolean(node.note))}
            >
              <svg
                width="16"
                height="16"
                viewBox="0 0 16 16"
                fill="none"
                stroke="currentColor"
                strokeWidth="1.6"
                strokeLinecap="round"
                strokeLinejoin="round"
              >
                <line x1="2.5" y1="4" x2="9.5" y2="4" />
                <line x1="2.5" y1="8" x2="8" y2="8" />
                <line x1="2.5" y1="12" x2="6.5" y2="12" />
                <path d="M12.8 3.2a1.15 1.15 0 0 1 1.6 1.6l-3.7 7.1-2.1.6.5-2.1 3.7-7.2Z" />
              </svg>
            </button>

            {/* 6. 添加/删除待办 */}
            <button
              type="button"
              title={node.task ? '删除待办' : '添加待办'}
              aria-label={node.task ? '删除待办' : '添加待办'}
              onClick={onToggleTask}
              className={iconBtnCls(Boolean(node.task))}
            >
              <CheckSquare className="h-4 w-4" />
            </button>

            {/* 7. 图标标记 */}
            <button
              type="button"
              title="图标标记"
              aria-label="图标标记"
              onMouseEnter={(e) => openByHover('markers', e.currentTarget)}
              onMouseLeave={scheduleClosePopover}
              onClick={(e) => toggle('markers', e.currentTarget)}
              className={iconBtnCls(openPopover === 'markers' || Boolean(node.markers?.length))}
            >
              <Smile className="h-4 w-4" />
            </button>

            {/* 8. 关联文档与外链 */}
            <button
              type="button"
              title="关联文档与网页链接"
              aria-label="关联文档与网页链接"
              onMouseEnter={(e) => openByHover('link', e.currentTarget)}
              onMouseLeave={scheduleClosePopover}
              onClick={(e) => toggle('link', e.currentTarget)}
              className={iconBtnCls(
                openPopover === 'link' || Boolean(node.docLink) || Boolean(node.externalUrl)
              )}
            >
              <Link2 className="h-4 w-4" />
            </button>

            <div className="mx-1 h-4 w-px bg-[var(--border-subtle)]" />

            {/* 10. 连接 */}
            <button
              type="button"
              title={isRelationMode ? '请点击目标节点' : '连接'}
              aria-label="连接"
              onClick={onStartRelation}
              className={iconBtnCls(isRelationMode)}
            >
              <svg
                width="16"
                height="16"
                viewBox="0 0 18 18"
                fill="none"
                stroke="currentColor"
                strokeWidth="1.75"
                strokeLinecap="round"
                strokeLinejoin="round"
              >
                <circle cx="4" cy="13.5" r="2" />
                <path d="M6 13.5H11.2C12.8 13.5 13.8 12.5 13.8 11.2C13.8 9.9 12.8 9 11.2 9H6.8C5.2 9 4.2 8.1 4.2 6.8C4.2 5.5 5.2 4.5 6.8 4.5H14" />
                <path d="M11.8 2.6L14.6 4.5L11.8 6.4" fill="currentColor" stroke="none" />
              </svg>
            </button>

            {/* 11. 概要 */}
            {!isRoot && (
              <button
                type="button"
                title="添加概要括号"
                aria-label="添加概要"
                onClick={onAddSummary}
                className={iconBtnCls(false)}
              >
                <Braces className="h-4 w-4" />
              </button>
            )}

            {/* 12. 外框 */}
            <button
              type="button"
              title="切换子树外框"
              aria-label="切换外框"
              onClick={onToggleBoundary}
              className={iconBtnCls(hasBoundary)}
            >
              <SquareDashed className="h-4 w-4" />
            </button>

            {/* 13. 更多操作 */}
            <button
              type="button"
              title="更多节点操作"
              aria-label="更多节点操作"
              onMouseEnter={(e) => openByHover('more', e.currentTarget)}
              onMouseLeave={scheduleClosePopover}
              onClick={(e) => toggle('more', e.currentTarget)}
              className={iconBtnCls(openPopover === 'more')}
            >
              <MoreHorizontal className="h-4 w-4" />
            </button>
          </>
        ) : null}
      </div>
    </div>
  );
};
