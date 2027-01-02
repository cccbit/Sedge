import React, { useEffect, useRef, useState } from 'react';
import { Handle, Position, type Node, type NodeProps } from '@xyflow/react';
import { Check, ExternalLink, Link2, Plus } from 'lucide-react';
import { useTranslation } from '@sedge/i18n';
import type { LayoutedMindmapNode } from '../layout';
import type { MindmapLayoutType } from '../types';
import { MindmapMarkerIcon } from './MindmapMarkerIcon';

export interface MindmapNodeCallbacks {
  onStartEdit: (id: string) => void;
  onStartEditNote: (id: string) => void;
  onCommitNote: (id: string, note: string | undefined, refocusCanvas?: boolean) => void;
  onToggleCollapse: (id: string) => void;
  onQuickAddChild: (id: string) => void;
  onToggleTask: (id: string) => void;
  onOpenDocLink?: (targetPath: string) => void;
  onOpenContextMenu: (id: string, clientX: number, clientY: number) => void;
}

export interface CustomNodeData extends Record<string, unknown> {
  layoutNode: LayoutedMindmapNode;
  isRoot: boolean;
  isSelected: boolean;
  isMultiSelected: boolean;
  isEditing: boolean;
  isEditingNote: boolean;
  /** 正在编辑时的实时草稿文本（用于透明占位，驱动节点卡片随打字实时伸缩） */
  editingDraft?: string;
  isSearchMatch: boolean;
  isCurrentSearchMatch: boolean;
  isRelationSource: boolean;
  isRelationMode: boolean;
  isDropTarget: boolean;
  dropZone?: 'before' | 'child' | 'after';
  hiddenCount: number;
  taskProgress?: { done: number; total: number };
  rootBg: string;
  rootFg: string;
  rootBorder?: string;
  presetNodeBg?: string;
  presetNodeFg?: string;
  presetNodeBorder?: string;
  fillPrimaryBranch?: boolean;
  isDark: boolean;
  layoutMode: MindmapLayoutType;
  readOnly: boolean;
  callbacksRef: React.RefObject<MindmapNodeCallbacks>;
}

function areMindmapNodePropsEqual(
  prev: NodeProps<Node<CustomNodeData>>,
  next: NodeProps<Node<CustomNodeData>>
): boolean {
  if (prev.data === next.data) return true;
  const a = prev.data;
  const b = next.data;
  return (
    a.layoutNode.node === b.layoutNode.node &&
    a.layoutNode.branchColor === b.layoutNode.branchColor &&
    a.layoutNode.depth === b.layoutNode.depth &&
    a.layoutNode.side === b.layoutNode.side &&
    a.isRoot === b.isRoot &&
    a.isSelected === b.isSelected &&
    a.isMultiSelected === b.isMultiSelected &&
    a.isEditing === b.isEditing &&
    a.isEditingNote === b.isEditingNote &&
    a.editingDraft === b.editingDraft &&
    a.isSearchMatch === b.isSearchMatch &&
    a.isCurrentSearchMatch === b.isCurrentSearchMatch &&
    a.isRelationSource === b.isRelationSource &&
    a.isRelationMode === b.isRelationMode &&
    a.isDropTarget === b.isDropTarget &&
    a.dropZone === b.dropZone &&
    a.hiddenCount === b.hiddenCount &&
    a.taskProgress?.done === b.taskProgress?.done &&
    a.taskProgress?.total === b.taskProgress?.total &&
    a.rootBg === b.rootBg &&
    a.rootFg === b.rootFg &&
    a.rootBorder === b.rootBorder &&
    a.presetNodeBg === b.presetNodeBg &&
    a.presetNodeFg === b.presetNodeFg &&
    a.presetNodeBorder === b.presetNodeBorder &&
    a.fillPrimaryBranch === b.fillPrimaryBranch &&
    a.isDark === b.isDark &&
    a.layoutMode === b.layoutMode &&
    a.readOnly === b.readOnly &&
    a.callbacksRef === b.callbacksRef
  );
}

export const MindmapNodeCard: React.FC<NodeProps<Node<CustomNodeData>>> = React.memo(({ data }) => {
  const { t } = useTranslation('mindmap');
  const {
    layoutNode,
    isRoot,
    isSelected,
    isMultiSelected,
    isEditing,
    isEditingNote,
    editingDraft,
    isSearchMatch,
    isCurrentSearchMatch,
    isRelationSource,
    isRelationMode,
    isDropTarget,
    dropZone,
    hiddenCount,
    taskProgress,
    rootBg,
    rootFg,
    rootBorder,
    presetNodeBg,
    presetNodeFg,
    presetNodeBorder,
    fillPrimaryBranch,
    isDark,
    layoutMode,
    readOnly,
    callbacksRef,
  } = data;

  const { node, branchColor, depth, side } = layoutNode;

  const [noteDraft, setNoteDraft] = useState(node.note ?? '');
  const noteInputRef = useRef<HTMLTextAreaElement | null>(null);
  const noteCommittedRef = useRef(false);

  useEffect(() => {
    if (!isEditingNote) return;
    noteCommittedRef.current = false;
    const initial = node.note ?? '';
    setNoteDraft(initial);
    requestAnimationFrame(() => {
      const el = noteInputRef.current;
      if (!el) return;
      el.focus({ preventScroll: true });
      el.setSelectionRange(initial.length, initial.length);
    });
  }, [isEditingNote, node.id, node.note]);

  const finishNoteEdit = (val: string, refocusCanvas: boolean) => {
    if (noteCommittedRef.current) return;
    noteCommittedRef.current = true;
    const next = val.trim() ? val : undefined;
    callbacksRef.current.onCommitNote(node.id, next, refocusCanvas);
  };

  const targetPos =
    layoutMode === 'org-down'
      ? Position.Top
      : layoutMode === 'tree-right'
        ? Position.Left
        : side === 'left'
          ? Position.Right
          : Position.Left;
  const sourcePos =
    layoutMode === 'org-down' || layoutMode === 'tree-right'
      ? Position.Bottom
      : side === 'left'
        ? Position.Left
        : Position.Right;

  const customStyle = node.style;
  const hasExplicitBox = Boolean(
    customStyle?.fillColor || customStyle?.borderColor || customStyle?.shape
  );
  const isPlainTextNode = !isRoot && depth >= 2 && !hasExplicitBox;
  const shape = customStyle?.shape ?? 'rounded';
  const isUnderline = !isRoot && !isPlainTextNode && shape === 'underline';

  const shapeRadiusClass =
    shape === 'pill'
      ? 'rounded-full'
      : shape === 'rectangle'
        ? 'rounded-none'
        : shape === 'underline'
          ? 'rounded-t-md rounded-b-none'
          : 'rounded-md';

  const isSolidPrimary = !isRoot && depth === 1 && Boolean(fillPrimaryBranch) && !isUnderline;

  const isLightHex = (hex: string): boolean => {
    const clean = hex.trim();
    if (!/^#[0-9a-fA-F]{6}$/.test(clean)) return false;
    const r = parseInt(clean.slice(1, 3), 16);
    const g = parseInt(clean.slice(3, 5), 16);
    const b = parseInt(clean.slice(5, 7), 16);
    return 0.299 * r + 0.587 * g + 0.114 * b > 186;
  };

  const defaultBg = isRoot
    ? rootBg
    : isUnderline || isPlainTextNode
      ? 'transparent'
      : isSolidPrimary
        ? branchColor
        : presetNodeBg
          ? presetNodeBg
          : isDark
            ? '#1E293B'
            : '#FFFFFF';

  const resolvedBg = customStyle?.fillColor ?? defaultBg;
  const textHighlightColor = customStyle?.highlightColor;
  const useLightTextOnSolid = isRoot
    ? !isLightHex(resolvedBg)
    : isSolidPrimary && !customStyle?.fillColor && !isLightHex(branchColor);
  const resolvedFg =
    customStyle?.textColor ??
    (isRoot
      ? rootFg
      : isSolidPrimary && !customStyle?.fillColor
        ? isLightHex(branchColor)
          ? '#0F172A'
          : '#FFFFFF'
        : presetNodeFg ?? (isDark ? '#F1F5F9' : '#0F172A'));
  const resolvedBorder = isDropTarget
    ? '#10B981'
    : isRelationSource
      ? '#F59E0B'
      : isCurrentSearchMatch
        ? '#F59E0B'
        : isSelected || isMultiSelected
          ? '#2563EB'
          : isPlainTextNode
            ? 'transparent'
            : customStyle?.borderColor ??
              (isRoot ? (rootBorder ?? rootBg) : (presetNodeBorder ?? branchColor));

  const fontSize = customStyle?.fontSize ?? (isRoot ? 15 : depth === 1 ? 13.5 : 13);
  const isBold = customStyle?.bold ?? false;
  const isItalic = customStyle?.italic ?? false;
  const isUnderlineText = customStyle?.underline ?? false;
  const isStrike = customStyle?.strikethrough ?? Boolean(node.task?.checked);

  const hasMeta = Boolean(
    node.docLink || node.externalUrl || (node.tags && node.tags.length > 0)
  );

  const renderTaskProgressPie = (done: number, total: number) => {
    const ratio = total > 0 ? Math.max(0, Math.min(1, done / total)) : 0;
    const pct = Math.round(ratio * 100);
    const size = isRoot ? 18 : 16;
    const strokeColor = isRoot ? '#FFFFFF' : ratio >= 1 ? '#10B981' : branchColor;
    const cx = 10;
    const cy = 10;
    const r = 6.2;

    let piePath = '';
    if (ratio > 0 && ratio < 1) {
      const angle = ratio * Math.PI * 2 - Math.PI / 2;
      const x = cx + r * Math.cos(angle);
      const y = cy + r * Math.sin(angle);
      const largeArc = ratio > 0.5 ? 1 : 0;
      piePath = `M ${cx} ${cy} L ${cx} ${cy - r} A ${r} ${r} 0 ${largeArc} 1 ${x.toFixed(2)} ${y.toFixed(2)} Z`;
    }

    return (
      <span
        title={t('node.taskProgress', { done, total, pct })}
        className="inline-flex shrink-0 items-center justify-center"
      >
        <svg width={size} height={size} viewBox="0 0 20 20" fill="none">
          <circle
            cx={cx}
            cy={cy}
            r={8.2}
            stroke={strokeColor}
            strokeWidth="1.75"
            fill={ratio >= 1 ? strokeColor : 'none'}
          />
          {ratio > 0 && ratio < 1 && <path d={piePath} fill={strokeColor} />}
          {ratio >= 1 && (
            <path
              d="M6.5 10.2L8.9 12.6L13.8 7.5"
              stroke={isRoot ? rootBg : '#FFFFFF'}
              strokeWidth="2"
              strokeLinecap="round"
              strokeLinejoin="round"
            />
          )}
        </svg>
      </span>
    );
  };

  const isOrgDown = layoutMode === 'org-down';

  return (
    <div
      role="treeitem"
      aria-selected={isSelected || isMultiSelected}
      aria-expanded={node.childrenIds.length > 0 ? !node.collapsed : undefined}
      aria-label={node.text || t('defaults.emptyNode')}
      onDoubleClick={(e) => {
        e.stopPropagation();
        callbacksRef.current.onStartEdit(node.id);
      }}
      onContextMenu={(e) => {
        e.preventDefault();
        e.stopPropagation();
        callbacksRef.current.onOpenContextMenu(node.id, e.clientX, e.clientY);
      }}
      style={{
        maxWidth: '320px',
        backgroundColor: resolvedBg,
        color: resolvedFg,
        borderColor: resolvedBorder,
        fontSize: `${fontSize}px`,
        ...(isUnderline
          ? {
              borderTopWidth: 0,
              borderLeftWidth: 0,
              borderRightWidth: 0,
              borderBottomWidth: isSelected ? 2.5 : 2,
            }
          : {}),
      }}
      className={`group relative ${shapeRadiusClass} ${
        isUnderline
          ? 'border-b-2 px-2 py-1'
          : isPlainTextNode
            ? `border px-2 py-1 ${
                isDark ? 'hover:bg-white/[0.06]' : 'hover:bg-slate-900/[0.04]'
              }`
            : isRoot
              ? 'border px-5 py-2.5'
              : 'border px-3.5 py-2'
      } shadow-none transition-[box-shadow,transform,background-color] select-none ${
        isSelected ? 'ring-2 ring-blue-500/45' : ''
      } ${
        isMultiSelected && !isSelected ? 'ring-2 ring-blue-400/50' : ''
      } ${isSearchMatch && !isCurrentSearchMatch ? 'ring-2 ring-amber-400/60' : ''} ${
        isCurrentSearchMatch ? 'ring-2 ring-amber-500 shadow-[0_0_0_3px_rgba(245,158,11,0.28)]' : ''
      } ${isRelationSource ? 'ring-2 ring-amber-500' : ''} ${
        isRelationMode && !isRelationSource ? 'hover:ring-2 hover:ring-amber-400 cursor-crosshair' : ''
      } ${isDropTarget && dropZone === 'child' ? 'ring-2 ring-emerald-500 scale-[1.03]' : ''}`}
    >
      {/* 拖拽排序指示线：横向布局显示上下线，组织图显示左右线 */}
      {isDropTarget && dropZone === 'before' && !isOrgDown && (
        <div className="pointer-events-none absolute -top-2 left-1 right-1 h-0.5 rounded-full bg-blue-500 shadow-[0_0_6px_rgba(59,130,246,0.85)]" />
      )}
      {isDropTarget && dropZone === 'after' && !isOrgDown && (
        <div className="pointer-events-none absolute -bottom-2 left-1 right-1 h-0.5 rounded-full bg-blue-500 shadow-[0_0_6px_rgba(59,130,246,0.85)]" />
      )}
      {isDropTarget && dropZone === 'before' && isOrgDown && (
        <div className="pointer-events-none absolute -left-2 top-1 bottom-1 w-0.5 rounded-full bg-blue-500 shadow-[0_0_6px_rgba(59,130,246,0.85)]" />
      )}
      {isDropTarget && dropZone === 'after' && isOrgDown && (
        <div className="pointer-events-none absolute -right-2 top-1 bottom-1 w-0.5 rounded-full bg-blue-500 shadow-[0_0_6px_rgba(59,130,246,0.85)]" />
      )}

      <Handle type="target" position={targetPos} className="!opacity-0 !w-1 !h-1 !pointer-events-none" />
      {layoutMode === 'balanced' && isRoot ? (
        <>
          <Handle id="right" type="source" position={Position.Right} className="!opacity-0 !w-1 !h-1 !pointer-events-none" />
          <Handle id="left" type="source" position={Position.Left} className="!opacity-0 !w-1 !h-1 !pointer-events-none" />
        </>
      ) : (
        <Handle
          type="source"
          position={sourcePos}
          style={
            layoutMode === 'tree-right'
              ? { left: 18, transform: 'translateX(-50%)' }
              : undefined
          }
          className="!opacity-0 !w-1 !h-1 !pointer-events-none"
        />
      )}

      {/* 连接线专用顶部连接点，使起终点对称自然起弧 */}
      <Handle id="rel-top" type="source" position={Position.Top} className="!opacity-0 !w-1 !h-1 !pointer-events-none" />
      <Handle id="rel-top-target" type="target" position={Position.Top} className="!opacity-0 !w-1 !h-1 !pointer-events-none" />
      <Handle id="rel-bottom" type="target" position={Position.Bottom} className="!opacity-0 !w-1 !h-1 !pointer-events-none" />

      {/* 节点主内容行：自适应宽度 + 对称内边距 + 内部统一左对齐（单行天然居中，带描述/多行自然左对齐） */}
      <div className="flex items-center justify-start gap-1.5">
        {taskProgress && taskProgress.total > 0 ? (
          renderTaskProgressPie(taskProgress.done, taskProgress.total)
        ) : (
          node.task && (
            <button
              type="button"
              disabled={readOnly}
              onClick={(e) => {
                e.stopPropagation();
                callbacksRef.current.onToggleTask(node.id);
              }}
              title={node.task.checked ? t('node.markIncomplete') : t('node.markComplete')}
              className={`flex h-4 w-4 shrink-0 items-center justify-center rounded border transition-colors cursor-pointer ${
                node.task.checked
                  ? 'border-emerald-500 bg-emerald-500 text-white'
                  : isRoot
                    ? 'border-white/70 bg-white/15'
                    : 'border-[var(--border-strong)] bg-transparent hover:border-[var(--accent)]'
              }`}
            >
              {node.task.checked && <Check className="h-3 w-3 stroke-[2.5]" />}
            </button>
          )
        )}

        {node.markers && node.markers.length > 0 && (
          <div className="flex shrink-0 items-center gap-1">
            {node.markers.map((mid) => (
              <MindmapMarkerIcon key={mid} id={mid} size={isRoot ? 18 : 16} />
            ))}
          </div>
        )}

        <div className="min-w-0 text-left" data-node-text-box={node.id}>
          {isEditing ? (
            <div
              aria-hidden="true"
              className={`invisible whitespace-pre-wrap break-words leading-snug ${
                isBold ? 'font-semibold' : 'font-normal'
              } ${isItalic ? 'italic' : ''}`}
            >
              {editingDraft ? `${editingDraft}\u200b` : t('node.inputPlaceholder')}
            </div>
          ) : (
            <div
              className={`whitespace-pre-wrap break-words leading-snug ${
                isBold ? 'font-semibold' : 'font-normal'
              } ${isItalic ? 'italic' : ''} ${isUnderlineText ? 'underline' : ''} ${
                isStrike ? 'line-through opacity-70' : ''
              }`}
            >
              {!node.text ? (
                <span
                  className={`font-normal ${
                    useLightTextOnSolid ? 'text-white/65' : 'text-[var(--fg-muted)]/60'
                  }`}
                >
                  {t('node.inputPlaceholder')}
                </span>
              ) : textHighlightColor ? (
                <span
                  style={{
                    backgroundColor: textHighlightColor,
                    color: customStyle?.textColor ?? '#0F172A',
                  }}
                  className="rounded px-1 py-0.5 [box-decoration-break:clone]"
                >
                  {node.text}
                </span>
              ) : (
                node.text
              )}
            </div>
          )}
        </div>
      </div>

      {/* 节点描述文字（左侧分支色竖线 + 无边框内联编辑或展示） */}
      {(isEditingNote || Boolean(node.note)) && (
        <div
          onDoubleClick={(e) => {
            if (readOnly || isEditingNote) return;
            e.stopPropagation();
            callbacksRef.current.onStartEditNote(node.id);
          }}
          className="mt-1.5 flex items-stretch gap-2 text-[11.5px] leading-snug"
          style={{
            color: isRoot ? 'rgba(255, 255, 255, 0.82)' : isDark ? '#94A3B8' : '#64748B',
          }}
        >
          <span
            aria-hidden="true"
            style={{
              backgroundColor: isRoot ? 'rgba(255, 255, 255, 0.6)' : branchColor,
            }}
            className="my-0.5 w-0.5 shrink-0 rounded-full opacity-75"
          />
          {isEditingNote ? (
            <div
              className="nodrag nopan relative grid min-w-[96px] flex-1"
              onMouseDown={(e) => e.stopPropagation()}
              onPointerDown={(e) => e.stopPropagation()}
              onClick={(e) => e.stopPropagation()}
              onDoubleClick={(e) => e.stopPropagation()}
            >
              <div
                aria-hidden="true"
                className="invisible col-start-1 row-start-1 whitespace-pre-wrap break-words"
              >
                {noteDraft ? `${noteDraft}\u200b` : t('node.notePlaceholder')}
              </div>
              <textarea
                ref={noteInputRef}
                value={noteDraft}
                placeholder={t('node.notePlaceholder')}
                rows={1}
                onChange={(e) => setNoteDraft(e.target.value)}
                onKeyDown={(e) => {
                  e.stopPropagation();
                  if (e.nativeEvent.isComposing || e.keyCode === 229) return;
                  if (e.key === 'Enter' && e.shiftKey && !e.metaKey && !e.ctrlKey && !e.altKey) {
                    e.preventDefault();
                    finishNoteEdit(e.currentTarget.value, false);
                    requestAnimationFrame(() => {
                      callbacksRef.current.onStartEdit(node.id);
                    });
                  } else if (e.key === 'Enter' && !e.shiftKey) {
                    e.preventDefault();
                    finishNoteEdit(e.currentTarget.value, true);
                  } else if (e.key === 'Escape') {
                    e.preventDefault();
                    finishNoteEdit(e.currentTarget.value, true);
                  }
                }}
                onBlur={(e) => finishNoteEdit(e.currentTarget.value, false)}
                className={`selectable-text col-start-1 row-start-1 h-full w-full resize-none overflow-hidden border-0 bg-transparent p-0 text-[11.5px] leading-snug outline-none ${
                  isRoot
                    ? 'text-white/90 placeholder:text-white/50'
                    : 'text-slate-600 placeholder:text-slate-400 dark:text-slate-300 dark:placeholder:text-slate-500'
                }`}
              />
            </div>
          ) : (
            <div className="min-w-0 flex-1 whitespace-pre-wrap break-words">{node.note}</div>
          )}
        </div>
      )}

      {/* 底部元信息行：标签、文档链接、外链 */}
      {hasMeta && !isEditing && (
        <div className="mt-1.5 flex flex-wrap items-center gap-1 text-[11px]">
          {node.tags?.map((tag) => (
            <span
              key={tag}
              className={`inline-flex items-center rounded-full px-1.5 py-0.5 text-[10px] font-medium ${
                isRoot
                  ? 'bg-white/20 text-white'
                  : 'bg-indigo-500/12 text-indigo-600 dark:bg-indigo-400/20 dark:text-indigo-300'
              }`}
            >
              #{tag}
            </span>
          ))}
          {node.docLink && (
            <button
              type="button"
              onClick={(e) => {
                e.stopPropagation();
                callbacksRef.current.onOpenDocLink?.(node.docLink!);
              }}
              title={t('node.openDocLink', { path: node.docLink })}
              className={`inline-flex items-center gap-0.5 rounded px-1.5 py-0.5 whitespace-nowrap hover:underline ${
                isRoot
                  ? 'bg-white/20 text-white'
                  : 'bg-blue-500/15 text-blue-600 dark:text-blue-300'
              }`}
            >
              <Link2 className="h-2.5 w-2.5 shrink-0" />
              {t('node.docLinkBadge')}
            </button>
          )}
          {node.externalUrl && (
            <a
              href={node.externalUrl}
              target="_blank"
              rel="noopener noreferrer"
              onClick={(e) => e.stopPropagation()}
              title={t('node.openExternalUrl', { url: node.externalUrl })}
              className={`inline-flex items-center gap-0.5 rounded px-1.5 py-0.5 whitespace-nowrap hover:underline ${
                isRoot
                  ? 'bg-white/20 text-white'
                  : 'bg-emerald-500/15 text-emerald-700 dark:text-emerald-300'
              }`}
            >
              <ExternalLink className="h-2.5 w-2.5 shrink-0" />
              {t('node.externalUrlBadge')}
            </a>
          )}
        </div>
      )}

      {/* 分支折叠/展开徽标 */}
      {node.childrenIds.length > 0 && (() => {
        const isDarkHex = (hex: string): boolean => {
          const clean = hex.trim();
          if (!/^#[0-9a-fA-F]{6}$/.test(clean)) return false;
          const r = parseInt(clean.slice(1, 3), 16);
          const g = parseInt(clean.slice(3, 5), 16);
          const b = parseInt(clean.slice(5, 7), 16);
          return 0.299 * r + 0.587 * g + 0.114 * b < 78;
        };
        const rawTone = isRoot
          ? isLightHex(rootBg)
            ? rootBorder && !isLightHex(rootBorder)
              ? rootBorder
              : '#475569'
            : rootBg
          : branchColor;
        const collapseTone = isDark
          ? isDarkHex(rawTone)
            ? '#CBD5E1'
            : rawTone
          : isLightHex(rawTone)
            ? '#475569'
            : rawTone;

        return (
          <button
            type="button"
            onClick={(e) => {
              e.stopPropagation();
              callbacksRef.current.onToggleCollapse(node.id);
            }}
            title={node.collapsed ? t('node.expandBranch') : t('node.collapseBranch')}
            style={
              node.collapsed
                ? {
                    backgroundColor: collapseTone,
                    borderColor: collapseTone,
                    color: isLightHex(collapseTone) ? '#0F172A' : '#FFFFFF',
                  }
                : {
                    borderColor: collapseTone,
                    color: collapseTone,
                  }
            }
            className={`nodrag absolute z-10 flex items-center justify-center rounded-full border-[1.5px] font-semibold leading-none transition-all hover:scale-115 cursor-pointer before:content-[''] before:absolute before:-inset-2 ${
              node.collapsed
                ? 'h-[15px] min-w-[15px] px-1 text-[9.5px] opacity-100'
                : `h-[12px] w-[12px] ${
                    isDark ? 'bg-slate-900' : 'bg-white'
                  } opacity-0 group-hover:opacity-100`
            } ${
              isOrgDown
                ? '-bottom-[16px] left-1/2 -translate-x-1/2'
                : side === 'left'
                  ? '-left-[16px] top-1/2 -translate-y-1/2'
                  : '-right-[16px] top-1/2 -translate-y-1/2'
            }`}
          >
            {node.collapsed ? hiddenCount : null}
          </button>
        );
      })()}

      {/* 悬停快速添加子节点（+）按钮 */}
      {!readOnly && !node.collapsed && !isEditing && (
        <button
          type="button"
          onClick={(e) => {
            e.stopPropagation();
            callbacksRef.current.onQuickAddChild(node.id);
          }}
          title={t('node.addChild')}
          className={`nodrag absolute z-10 flex h-[18px] w-[18px] items-center justify-center rounded-full opacity-0 transition-all hover:scale-110 group-hover:opacity-100 cursor-pointer before:content-[''] before:absolute before:-inset-2 ${
            isDark
              ? 'border border-white/80 bg-white text-slate-900'
              : 'bg-[var(--accent)] text-[var(--accent-fg)]'
          } ${
            isSelected ? 'opacity-95' : ''
          } ${
            isOrgDown
              ? node.childrenIds.length > 0
                ? '-bottom-[38px] left-1/2 -translate-x-1/2'
                : '-bottom-[22px] left-1/2 -translate-x-1/2'
              : side === 'left'
                ? node.childrenIds.length > 0
                  ? '-left-[38px] top-1/2 -translate-y-1/2'
                  : '-left-[22px] top-1/2 -translate-y-1/2'
                : node.childrenIds.length > 0
                  ? '-right-[38px] top-1/2 -translate-y-1/2'
                  : '-right-[22px] top-1/2 -translate-y-1/2'
          }`}
        >
          <Plus className="h-3 w-3 stroke-[2.5]" />
        </button>
      )}
    </div>
  );
}, areMindmapNodePropsEqual);
MindmapNodeCard.displayName = 'MindmapNodeCard';
