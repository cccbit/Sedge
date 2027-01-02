import React, { useEffect, useMemo, useRef, useState } from 'react';
import {
  Calendar,
  Check,
  ChevronLeft,
  ChevronRight,
  Copy,
  Kanban,
  LayoutGrid,
  List,
  Plus,
  Search,
  Table2,
  Trash2,
  X,
} from 'lucide-react';
import { t as translate, useTranslation } from '@sedge/i18n';
import { AnchoredPopover } from './DatabasePopover';
import type { DatabaseView, DatabaseViewType } from './types';

export const VIEW_TYPE_OPTIONS: ReadonlyArray<{
  readonly id: DatabaseViewType;
  readonly label: string;
  readonly Icon: React.ComponentType<{ className?: string }>;
}> = [
  { id: 'table', label: '表格', Icon: Table2 },
  { id: 'kanban', label: '看板', Icon: Kanban },
  { id: 'gallery', label: '画册', Icon: LayoutGrid },
  { id: 'calendar', label: '日历', Icon: Calendar },
  { id: 'list', label: '清单', Icon: List },
];

export function getViewTypeIcon(
  type: DatabaseViewType
): React.ComponentType<{ className?: string }> {
  switch (type) {
    case 'kanban':
      return Kanban;
    case 'gallery':
      return LayoutGrid;
    case 'calendar':
      return Calendar;
    case 'list':
      return List;
    default:
      return Table2;
  }
}

export function getViewTypeLabel(type: DatabaseViewType): string {
  switch (type) {
    case 'kanban':
      return translate('database:viewTypes.kanban');
    case 'gallery':
      return translate('database:viewTypes.gallery');
    case 'calendar':
      return translate('database:viewTypes.calendar');
    case 'list':
      return translate('database:viewTypes.list');
    default:
      return translate('database:viewTypes.table');
  }
}

export interface DatabaseViewPanelProps {
  readonly open: boolean;
  readonly anchorEl: HTMLElement | null;
  readonly views: readonly DatabaseView[];
  readonly activeViewId: string;
  readonly readOnly?: boolean;
  readonly onClose: () => void;
  readonly onSelectView: (viewId: string) => void;
  readonly onAddView: (name: string, type: DatabaseViewType) => void;
  readonly onRenameView: (viewId: string, nextName: string) => void;
  readonly onDuplicateView: (viewId: string) => void;
  readonly onDeleteView: (viewId: string) => void;
}

type PanelStep = 'list' | 'actions' | 'add';

export const DatabaseViewPanel: React.FC<DatabaseViewPanelProps> = ({
  open,
  anchorEl,
  views,
  activeViewId,
  readOnly = false,
  onClose,
  onSelectView,
  onAddView,
  onRenameView,
  onDuplicateView,
  onDeleteView,
}) => {
  const { t } = useTranslation('database');
  const [step, setStep] = useState<PanelStep>('list');
  const [searchQuery, setSearchQuery] = useState('');
  const [highlightedIdx, setHighlightedIdx] = useState(0);
  const [actionViewId, setActionViewId] = useState<string | null>(null);
  const [renameDraft, setRenameDraft] = useState('');
  const [newViewName, setNewViewName] = useState('');
  const [newViewType, setNewViewType] = useState<DatabaseViewType>('table');

  const searchInputRef = useRef<HTMLInputElement | null>(null);
  const renameInputRef = useRef<HTMLInputElement | null>(null);
  const addInputRef = useRef<HTMLInputElement | null>(null);

  const actionView = useMemo(
    () => (actionViewId ? views.find((v) => v.id === actionViewId) ?? null : null),
    [actionViewId, views]
  );

  const filteredViews = useMemo(() => {
    const q = searchQuery.trim().toLowerCase();
    if (!q) return views;
    return views.filter((v) => {
      const nameMatch = v.name.toLowerCase().includes(q);
      const typeMatch = getViewTypeLabel(v.type).toLowerCase().includes(q);
      return nameMatch || typeMatch;
    });
  }, [views, searchQuery]);

  // 面板打开或关闭时重置内部状态
  useEffect(() => {
    if (!open) {
      setStep('list');
      setSearchQuery('');
      setHighlightedIdx(0);
      setActionViewId(null);
      setRenameDraft('');
      setNewViewName('');
      setNewViewType('table');
      return;
    }
    const activeIdx = views.findIndex((v) => v.id === activeViewId);
    setHighlightedIdx(activeIdx >= 0 ? activeIdx : 0);
    requestAnimationFrame(() => searchInputRef.current?.focus());
  }, [open]);

  // 如果二级菜单目标视图被外部移除，回退到列表
  useEffect(() => {
    if (step === 'actions' && !actionView) {
      setStep('list');
    }
  }, [step, actionView]);

  // 搜索变化时修正高亮索引
  useEffect(() => {
    setHighlightedIdx((prev) => {
      if (filteredViews.length === 0) return 0;
      return Math.min(prev, filteredViews.length - 1);
    });
  }, [filteredViews.length]);

  // 切换子步骤时自动聚焦对应输入框
  useEffect(() => {
    if (!open) return;
    if (step === 'list') {
      requestAnimationFrame(() => searchInputRef.current?.focus());
    } else if (step === 'actions') {
      requestAnimationFrame(() => renameInputRef.current?.focus());
    } else if (step === 'add') {
      requestAnimationFrame(() => addInputRef.current?.focus());
    }
  }, [open, step]);

  const commitRename = () => {
    if (!actionView) return;
    const trimmed = renameDraft.trim();
    if (!trimmed) {
      setRenameDraft(actionView.name);
      return;
    }
    if (trimmed !== actionView.name) {
      onRenameView(actionView.id, trimmed);
    }
  };

  // 逐级 Escape 返回（二级菜单/添加视图 -> 返回列表 -> 清空搜索 -> 关闭面板）
  useEffect(() => {
    if (!open) return;
    const onKeyDown = (e: KeyboardEvent) => {
      if (e.key !== 'Escape') return;
      if (step === 'actions') {
        e.preventDefault();
        e.stopImmediatePropagation();
        commitRename();
        setStep('list');
        setActionViewId(null);
        return;
      }
      if (step === 'add') {
        e.preventDefault();
        e.stopImmediatePropagation();
        setStep('list');
        setNewViewName('');
        return;
      }
      if (searchQuery.trim() !== '') {
        e.preventDefault();
        e.stopImmediatePropagation();
        setSearchQuery('');
      }
    };
    window.addEventListener('keydown', onKeyDown, true);
    return () => window.removeEventListener('keydown', onKeyDown, true);
  }, [open, step, actionView, renameDraft, searchQuery]);

  const openActionsFor = (view: DatabaseView) => {
    if (readOnly) return;
    setActionViewId(view.id);
    setRenameDraft(view.name);
    setStep('actions');
  };

  const handleClose = () => {
    if (step === 'actions') {
      commitRename();
    }
    onClose();
  };

  const commitAddView = () => {
    onAddView(newViewName, newViewType);
    onClose();
  };

  return (
    <AnchoredPopover
      open={open}
      anchorEl={anchorEl}
      onClose={handleClose}
      align="start"
      minWidth={step === 'add' ? 300 : 256}
      className={step === 'add' ? 'w-[312px] p-3 text-sm' : 'w-[264px] p-2 text-sm'}
    >
      {step === 'list' && (
        <div className="flex flex-col">
          {/* 搜索框 */}
          <div className="mb-1.5 flex h-8 items-center gap-1.5 rounded-lg border border-[var(--border-subtle)] bg-[var(--bg-surface)] px-2.5 transition-colors focus-within:border-[var(--accent)]">
            <Search className="h-3.5 w-3.5 shrink-0 text-[var(--fg-muted)]" />
            <input
              ref={searchInputRef}
              type="text"
              value={searchQuery}
              onChange={(e) => {
                setSearchQuery(e.target.value);
                setHighlightedIdx(0);
              }}
              onKeyDown={(e) => {
                if (e.nativeEvent.isComposing || e.keyCode === 229) return;
                if (e.key === 'ArrowDown') {
                  e.preventDefault();
                  if (filteredViews.length > 0) {
                    setHighlightedIdx((i) => (i + 1) % filteredViews.length);
                  }
                } else if (e.key === 'ArrowUp') {
                  e.preventDefault();
                  if (filteredViews.length > 0) {
                    setHighlightedIdx((i) => (i - 1 + filteredViews.length) % filteredViews.length);
                  }
                } else if (e.key === 'Enter') {
                  const target = filteredViews[highlightedIdx];
                  if (target) {
                    e.preventDefault();
                    onSelectView(target.id);
                    onClose();
                  }
                }
              }}
              placeholder={t('viewPanel.searchPlaceholder')}
              aria-label={t('viewPanel.searchAria')}
              className="selectable-text min-w-0 flex-1 bg-transparent text-sm text-[var(--fg-primary)] outline-none placeholder:text-[var(--fg-muted)]"
            />
            {searchQuery && (
              <button
                type="button"
                aria-label={t('viewPanel.clearSearchAria')}
                onClick={() => {
                  setSearchQuery('');
                  searchInputRef.current?.focus();
                }}
                className="inline-flex h-4 w-4 shrink-0 items-center justify-center rounded text-[var(--fg-muted)] transition-colors hover:bg-[var(--bg-hover)] hover:text-[var(--fg-primary)] cursor-pointer"
              >
                <X className="h-3 w-3" />
              </button>
            )}
          </div>

          {/* 视图列表 */}
          <div className="sedge-scroll max-h-60 space-y-0.5 overflow-y-auto py-0.5">
            {filteredViews.length === 0 ? (
              <div className="px-2.5 py-5 text-center text-xs text-[var(--fg-muted)]">
                {t('viewPanel.noMatchingViews')}
              </div>
            ) : (
              filteredViews.map((v, idx) => {
                const Icon = getViewTypeIcon(v.type);
                const isActive = v.id === activeViewId;
                const isHighlighted = idx === highlightedIdx;
                return (
                  <div
                    key={v.id}
                    onMouseEnter={() => setHighlightedIdx(idx)}
                    onContextMenu={(e) => {
                      if (readOnly) return;
                      e.preventDefault();
                      openActionsFor(v);
                    }}
                    className={`group flex items-center gap-1 rounded-lg px-1 py-0.5 transition-colors ${
                      isActive
                        ? 'bg-[var(--accent-soft)] text-[var(--accent)]'
                        : isHighlighted
                          ? 'bg-[var(--bg-hover)] text-[var(--fg-primary)]'
                          : 'text-[var(--fg-primary)] hover:bg-[var(--bg-hover)]'
                    }`}
                  >
                    <button
                      type="button"
                      onClick={() => {
                        onSelectView(v.id);
                        onClose();
                      }}
                      className="flex min-w-0 flex-1 items-center gap-2 rounded-md px-1.5 py-1.5 text-left text-sm cursor-pointer"
                    >
                      <Icon
                        className={`h-3.5 w-3.5 shrink-0 ${
                          isActive ? 'text-[var(--accent)]' : 'text-[var(--sidebar-icon)]'
                        }`}
                      />
                      <span
                        title={v.name}
                        className={`min-w-0 flex-1 truncate ${isActive ? 'font-medium' : ''}`}
                      >
                        {v.name}
                      </span>
                      {isActive && (
                        <Check className="h-3.5 w-3.5 shrink-0 text-[var(--accent)]" />
                      )}
                    </button>
                    {!readOnly && (
                      <button
                        type="button"
                        title={t('viewPanel.viewActions')}
                        aria-label={t('viewPanel.manageViewAria', { name: v.name })}
                        onClick={(e) => {
                          e.stopPropagation();
                          openActionsFor(v);
                        }}
                        className={`inline-flex h-6 w-6 shrink-0 items-center justify-center rounded-md transition-colors cursor-pointer ${
                          isActive
                            ? 'text-[var(--accent)]/75 hover:bg-[var(--accent)]/15 hover:text-[var(--accent)]'
                            : 'text-[var(--fg-muted)] opacity-60 group-hover:opacity-100 hover:bg-[var(--bg-active)] hover:text-[var(--fg-primary)]'
                        }`}
                      >
                        <ChevronRight className="h-3.5 w-3.5" />
                      </button>
                    )}
                  </div>
                );
              })
            )}
          </div>

          {/* 添加视图 */}
          {!readOnly && (
            <div className="mt-1.5 border-t border-[var(--border-subtle)] pt-1.5">
              <button
                type="button"
                onClick={() => {
                  setNewViewName('');
                  setNewViewType('table');
                  setStep('add');
                }}
                className="flex w-full items-center gap-2 rounded-lg px-2.5 py-1.5 text-left text-sm text-[var(--fg-secondary)] transition-colors hover:bg-[var(--bg-hover)] hover:text-[var(--fg-primary)] cursor-pointer"
              >
                <Plus className="h-3.5 w-3.5 shrink-0 text-[var(--sidebar-icon)]" />
                <span className="truncate">{t('viewPanel.addView')}</span>
              </button>
            </div>
          )}
        </div>
      )}

      {step === 'actions' && actionView && (() => {
        const ActionIcon = getViewTypeIcon(actionView.type);
        const canDelete = views.length > 1;
        return (
          <div className="flex flex-col">
            {/* 二级菜单头部 */}
            <div className="mb-2 flex items-center gap-1.5 border-b border-[var(--border-subtle)] pb-2">
              <button
                type="button"
                title={t('viewPanel.backToList')}
                aria-label={t('viewPanel.backToList')}
                onClick={() => {
                  commitRename();
                  setActionViewId(null);
                  setStep('list');
                }}
                className="inline-flex h-6 w-6 shrink-0 items-center justify-center rounded-md text-[var(--fg-secondary)] transition-colors hover:bg-[var(--bg-hover)] hover:text-[var(--fg-primary)] cursor-pointer"
              >
                <ChevronLeft className="h-4 w-4" />
              </button>
              <ActionIcon className="h-3.5 w-3.5 shrink-0 text-[var(--sidebar-icon)]" />
              <span className="min-w-0 flex-1 truncate text-sm font-medium text-[var(--fg-primary)]">
                {renameDraft.trim() || actionView.name}
              </span>
            </div>

            {/* 名称输入框：直接编辑，失焦/回车/关闭自动保存 */}
            <div className="mb-1.5">
              <input
                ref={renameInputRef}
                type="text"
                value={renameDraft}
                onChange={(e) => setRenameDraft(e.target.value)}
                onBlur={commitRename}
                onKeyDown={(e) => {
                  if (e.nativeEvent.isComposing || e.keyCode === 229) return;
                  if (e.key === 'Enter') {
                    e.preventDefault();
                    commitRename();
                    e.currentTarget.blur();
                  }
                }}
                placeholder={t('viewPanel.renamePlaceholder')}
                aria-label={t('viewPanel.viewNameAria')}
                className="selectable-text h-8 w-full rounded-lg border border-[var(--border-default)] bg-[var(--bg-surface)] px-2.5 text-sm text-[var(--fg-primary)] outline-none transition-colors placeholder:text-[var(--fg-muted)] focus:border-[var(--accent)]"
              />
            </div>

            <div className="space-y-0.5">
              {/* 复制视图 */}
              <button
                type="button"
                onClick={() => {
                  commitRename();
                  onDuplicateView(actionView.id);
                  onClose();
                }}
                className="flex w-full items-center gap-2 rounded-lg px-2.5 py-1.5 text-left text-sm text-[var(--fg-primary)] transition-colors hover:bg-[var(--bg-hover)] cursor-pointer"
              >
                <Copy className="h-3.5 w-3.5 shrink-0 text-[var(--sidebar-icon)]" />
                <span className="truncate">{t('viewPanel.duplicateView')}</span>
              </button>

              <hr aria-hidden="true" className="my-1 border-[var(--border-subtle)]" />

              {/* 删除视图 */}
              <button
                type="button"
                disabled={!canDelete}
                title={canDelete ? undefined : t('viewPanel.keepAtLeastOne')}
                onClick={() => {
                  if (!canDelete) return;
                  onDeleteView(actionView.id);
                  setActionViewId(null);
                  setStep('list');
                }}
                className="flex w-full items-center gap-2 rounded-lg px-2.5 py-1.5 text-left text-sm text-red-500 transition-colors hover:bg-red-500/10 disabled:cursor-not-allowed disabled:opacity-40 disabled:hover:bg-transparent cursor-pointer"
              >
                <Trash2 className="h-3.5 w-3.5 shrink-0" />
                <span className="truncate">{t('viewPanel.deleteView')}</span>
              </button>
            </div>
          </div>
        );
      })()}

      {step === 'add' && (
        <div className="flex flex-col">
          {/* 添加视图头部 */}
          <div className="mb-3 flex items-center gap-1.5 border-b border-[var(--border-subtle)] pb-2">
            <button
              type="button"
              title={t('viewPanel.backToList')}
              aria-label={t('viewPanel.backToList')}
              onClick={() => {
                setNewViewName('');
                setStep('list');
              }}
              className="inline-flex h-6 w-6 shrink-0 items-center justify-center rounded-md text-[var(--fg-secondary)] transition-colors hover:bg-[var(--bg-hover)] hover:text-[var(--fg-primary)] cursor-pointer"
            >
              <ChevronLeft className="h-4 w-4" />
            </button>
            <span className="truncate text-sm font-medium text-[var(--fg-primary)]">
              {t('viewPanel.addView')}
            </span>
          </div>

          <div className="space-y-3">
            <input
              ref={addInputRef}
              type="text"
              value={newViewName}
              onChange={(e) => setNewViewName(e.target.value)}
              onKeyDown={(e) => {
                if (e.nativeEvent.isComposing || e.keyCode === 229) return;
                if (e.key === 'Enter') {
                  e.preventDefault();
                  commitAddView();
                }
              }}
              placeholder={t('viewPanel.newViewPlaceholder')}
              className="selectable-text h-9 w-full rounded-xl border border-[var(--border-default)] bg-[var(--bg-surface)] px-3 text-sm text-[var(--fg-primary)] outline-none transition-colors placeholder:text-[var(--fg-muted)] focus:border-[var(--accent)]"
            />
            <div className="grid grid-cols-5 gap-1.5">
              {VIEW_TYPE_OPTIONS.map(({ id, Icon }) => {
                const label = t(`viewTypes.${id}`);
                return (
                  <button
                    key={id}
                    type="button"
                    title={label}
                    onClick={() => setNewViewType(id)}
                    className={`flex min-w-0 flex-col items-center gap-1 rounded-xl border px-1 py-2 text-xs transition-colors cursor-pointer ${
                      newViewType === id
                        ? 'border-[var(--accent)]/40 bg-[var(--accent-soft)] font-medium text-[var(--accent)]'
                        : 'border-[var(--border-default)] bg-[var(--bg-surface)] text-[var(--fg-secondary)] hover:bg-[var(--bg-hover)] hover:text-[var(--fg-primary)]'
                    }`}
                  >
                    <Icon className="h-4 w-4 shrink-0" />
                    <span className="w-full truncate text-center">{label}</span>
                  </button>
                );
              })}
            </div>
            <div className="flex items-center justify-end gap-2 pt-1">
              <button
                type="button"
                onClick={() => {
                  setNewViewName('');
                  setStep('list');
                }}
                className="h-8 rounded-lg px-3 text-sm text-[var(--fg-secondary)] transition-colors hover:bg-[var(--bg-hover)] hover:text-[var(--fg-primary)] cursor-pointer"
              >
                {t('actions.cancel')}
              </button>
              <button
                type="button"
                onClick={commitAddView}
                className="h-8 rounded-lg bg-[var(--accent)] px-3.5 text-sm font-medium text-[var(--accent-fg)] transition-opacity hover:opacity-90 cursor-pointer"
              >
                {t('actions.create')}
              </button>
            </div>
          </div>
        </div>
      )}
    </AnchoredPopover>
  );
};
