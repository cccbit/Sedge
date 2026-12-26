import React, { useCallback, useEffect, useRef, useState } from 'react';
import {
  ArrowLeft,
  Bold,
  CheckSquare,
  Code,
  FileText,
  Heading1,
  Heading2,
  List,
  Menu,
  Plus,
  Search,
  Settings,
  X,
} from 'lucide-react';
import { inferContentKindFromPath } from '@sedge/core';
import type { SearchResultItem, WorkspaceNode } from '@sedge/shared-types';
import { ContentKindIcon } from '@sedge/ui';
import {
  applyMobileFormatAction,
  useVisualViewportKeyboard,
} from './hooks/useVisualViewportKeyboard';
import { MobileSandboxAdapter } from './platform/mobile-adapter';

type MobileTab = 'notes' | 'search' | 'settings';

export function App() {
  const adapterRef = useRef<MobileSandboxAdapter | null>(null);
  if (!adapterRef.current) {
    adapterRef.current = new MobileSandboxAdapter();
  }
  const adapter = adapterRef.current;

  const { viewportHeight, offsetTop, keyboardHeight, keyboardOpen } = useVisualViewportKeyboard();

  const [rootPath, setRootPath] = useState('');
  const [nodes, setNodes] = useState<WorkspaceNode[]>([]);
  const [activeTab, setActiveTab] = useState<MobileTab>('notes');
  const [drawerOpen, setDrawerOpen] = useState(false);

  // 单页栈路由：选中文档时进入全屏触控阅读/编辑页
  const [editingPath, setEditingPath] = useState<string | null>(null);
  const [editingText, setEditingText] = useState('');
  const [statusError, setStatusError] = useState<string | null>(null);
  const textareaRef = useRef<HTMLTextAreaElement | null>(null);
  const saveTimerRef = useRef<ReturnType<typeof setTimeout> | null>(null);
  const pendingSaveRef = useRef<{ rootPath: string; path: string; content: string } | null>(null);

  const [searchQuery, setSearchQuery] = useState('');
  const [searchResults, setSearchResults] = useState<SearchResultItem[]>([]);

  const flushPendingSave = useCallback(async () => {
    if (saveTimerRef.current) {
      clearTimeout(saveTimerRef.current);
      saveTimerRef.current = null;
    }
    const pending = pendingSaveRef.current;
    if (!pending) return;
    pendingSaveRef.current = null;
    try {
      await adapter.writeDocumentText(pending.rootPath, pending.path, pending.content);
      setStatusError(null);
    } catch (err) {
      setStatusError(err instanceof Error ? err.message : String(err));
    }
  }, [adapter]);

  useEffect(() => {
    return () => {
      if (saveTimerRef.current) {
        clearTimeout(saveTimerRef.current);
        saveTimerRef.current = null;
      }
      const pending = pendingSaveRef.current;
      if (pending) {
        pendingSaveRef.current = null;
        void adapter.writeDocumentText(pending.rootPath, pending.path, pending.content);
      }
    };
  }, [adapter]);

  const reload = useCallback(async () => {
    try {
      const rp = await adapter.getDefaultWorkspacePath();
      await adapter.openOrInitWorkspace(rp);
      const list = await adapter.listWorkspaceTree(rp);
      setRootPath(rp);
      setNodes(list);
      setStatusError(null);
    } catch (err) {
      setStatusError(err instanceof Error ? err.message : String(err));
    }
  }, [adapter]);

  useEffect(() => {
    void reload();
  }, [reload]);

  useEffect(() => {
    if (!rootPath || activeTab !== 'search') return;
    let cancelled = false;
    void adapter
      .searchWorkspace(rootPath, { keyword: searchQuery })
      .then((res) => {
        if (!cancelled) setSearchResults(res);
      })
      .catch((err) => {
        if (!cancelled) setStatusError(err instanceof Error ? err.message : String(err));
      });
    return () => {
      cancelled = true;
    };
  }, [adapter, rootPath, activeTab, searchQuery]);

  const openNote = async (relPath: string) => {
    if (!rootPath) return;
    try {
      await flushPendingSave();
      const text = await adapter.readDocumentText(rootPath, relPath);
      setEditingPath(relPath);
      setEditingText(text);
      setDrawerOpen(false);
      setStatusError(null);
    } catch (err) {
      setStatusError(err instanceof Error ? err.message : String(err));
    }
  };

  const closeNote = async () => {
    await flushPendingSave();
    setEditingPath(null);
    void reload();
  };

  const createQuickNote = async () => {
    if (!rootPath) return;
    try {
      await flushPendingSave();
      const stamp = new Date().toTimeString().slice(0, 8).replace(/:/g, '');
      const created = await adapter.createDocument(rootPath, {
        parentFolderPath: '',
        name: `速记_${stamp}`,
        contentKind: 'markdown',
      });
      await reload();
      await openNote(created.relativePath);
    } catch (err) {
      setStatusError(err instanceof Error ? err.message : String(err));
    }
  };

  const isMarkdownEditing = editingPath
    ? (inferContentKindFromPath(editingPath) ?? 'markdown') === 'markdown'
    : true;

  const handleTextChange = (next: string) => {
    if (!isMarkdownEditing) return;
    setEditingText(next);
    if (rootPath && editingPath) {
      pendingSaveRef.current = { rootPath, path: editingPath, content: next };
      if (saveTimerRef.current) clearTimeout(saveTimerRef.current);
      saveTimerRef.current = setTimeout(() => {
        void flushPendingSave();
      }, 300);
    }
  };

  const handleTouchFormat = (action: 'h1' | 'h2' | 'bold' | 'bullet' | 'checkbox' | 'code') => {
    const el = textareaRef.current;
    const start = el?.selectionStart ?? editingText.length;
    const end = el?.selectionEnd ?? editingText.length;
    const { nextText, nextCursor } = applyMobileFormatAction(editingText, start, end, action);
    handleTextChange(nextText);
    requestAnimationFrame(() => {
      if (textareaRef.current) {
        textareaRef.current.focus();
        textareaRef.current.setSelectionRange(nextCursor, nextCursor);
      }
    });
  };

  return (
    <div
      style={{
        height: `${viewportHeight}px`,
        transform: offsetTop > 0 ? `translateY(${offsetTop}px)` : undefined,
      }}
      className="relative flex w-full flex-col overflow-hidden bg-[var(--bg-app)] text-[var(--fg-primary)]"
    >
      {statusError && (
        <div
          role="alert"
          style={{ paddingTop: 'env(safe-area-inset-top, 0px)' }}
          className="flex shrink-0 items-center justify-between gap-2 border-b border-[var(--border-default)] bg-[var(--bg-elevated)] px-3 py-2 text-xs text-[var(--fg-primary)] shadow-[var(--shadow-xs)]"
        >
          <span className="flex min-w-0 items-center gap-2">
            <span className="h-2 w-2 shrink-0 rounded-full bg-[var(--danger)]" aria-hidden="true" />
            <span className="truncate">{statusError}</span>
          </span>
          <button
            type="button"
            onClick={() => setStatusError(null)}
            className="shrink-0 rounded-md px-2 py-0.5 text-[11px] font-medium text-[var(--fg-secondary)] hover:bg-[var(--bg-hover)] hover:text-[var(--fg-primary)]"
          >
            关闭
          </button>
        </div>
      )}

      {/* 移动端单页栈：文档阅读与编辑视图 */}
      {editingPath ? (
        <div className="flex min-h-0 flex-1 flex-col bg-[var(--bg-surface)]">
          <header
            style={{ paddingTop: statusError ? '0px' : 'env(safe-area-inset-top, 0px)' }}
            className="flex min-h-[52px] shrink-0 items-center justify-between border-b border-[var(--border-subtle)] px-2"
          >
            <button
              type="button"
              onClick={() => void closeNote()}
              aria-label="返回列表"
              className="flex h-11 w-11 items-center justify-center rounded-lg active:bg-[var(--bg-muted)]"
            >
              <ArrowLeft className="h-5 w-5" />
            </button>
            <div className="truncate px-2 text-sm font-medium">{editingPath}</div>
            <button
              type="button"
              onClick={() => {
                textareaRef.current?.blur();
                void flushPendingSave();
              }}
              className="flex h-11 min-w-[44px] items-center justify-center rounded-lg px-2 text-xs font-medium text-[var(--accent)]"
            >
              完成
            </button>
          </header>

          {!isMarkdownEditing && (
            <div className="shrink-0 border-b border-[var(--border-subtle)] bg-amber-500/10 px-4 py-2 text-xs text-amber-700 dark:text-amber-300">
              当前为结构化文档（仅桌面端/Web端支持可视化编辑），移动端已启用只读保护以防止数据损坏。
            </div>
          )}

          <textarea
            ref={textareaRef}
            value={editingText}
            readOnly={!isMarkdownEditing}
            onChange={(e) => handleTextChange(e.target.value)}
            placeholder="开始记录…"
            className="min-h-0 flex-1 resize-none bg-transparent p-4 text-[15px] leading-relaxed outline-none"
          />

          {/* 软键盘顶部动态吸附触控格式化栏（所有按钮 >= 44x44px） */}
          {isMarkdownEditing && (
            <div
              style={{ paddingBottom: keyboardOpen ? '4px' : 'max(4px, env(safe-area-inset-bottom, 0px))' }}
              className="flex shrink-0 items-center gap-1 overflow-x-auto border-t border-[var(--border-subtle)] bg-[var(--bg-elevated)] px-2 pt-1"
            >
              {(
                [
                  ['h1', Heading1, '一级标题'],
                  ['h2', Heading2, '二级标题'],
                  ['bold', Bold, '粗体'],
                  ['bullet', List, '无序列表'],
                  ['checkbox', CheckSquare, '待办'],
                  ['code', Code, '行内代码'],
                ] as const
              ).map(([action, Icon, label]) => (
                <button
                  key={action}
                  type="button"
                  aria-label={label}
                  onMouseDown={(e) => e.preventDefault()}
                  onClick={() => handleTouchFormat(action)}
                  className="flex h-11 min-w-[44px] shrink-0 items-center justify-center rounded-lg active:bg-[var(--bg-muted)]"
                >
                  <Icon className="h-5 w-5 text-[var(--fg-secondary)]" />
                </button>
              ))}
              {keyboardHeight > 0 && (
                <span className="ml-auto shrink-0 pr-2 text-[11px] text-[var(--fg-muted)]">
                  软键盘 {keyboardHeight}px
                </span>
              )}
            </div>
          )}
        </div>
      ) : (
        <>
          {/* 顶部导航栏 */}
          <header
            style={{ paddingTop: statusError ? '0px' : 'env(safe-area-inset-top, 0px)' }}
            className="flex min-h-[52px] shrink-0 items-center justify-between border-b border-[var(--border-subtle)] bg-[var(--bg-surface)] px-2"
          >
            <button
              type="button"
              onClick={() => setDrawerOpen(true)}
              aria-label="打开目录抽屉"
              className="flex h-11 w-11 items-center justify-center rounded-lg active:bg-[var(--bg-muted)]"
            >
              <Menu className="h-5 w-5" />
            </button>
            <div className="text-sm font-semibold">
              {activeTab === 'notes' ? 'Sedge 笔记' : activeTab === 'search' ? '搜索' : '同步与设置'}
            </div>
            <button
              type="button"
              onClick={() => void createQuickNote()}
              aria-label="新建速记"
              className="flex h-11 w-11 items-center justify-center rounded-lg text-[var(--accent)] active:bg-[var(--bg-muted)]"
            >
              <Plus className="h-5 w-5" />
            </button>
          </header>

          {/* 主内容区域 */}
          <main className="min-h-0 flex-1 overflow-y-auto p-3">
            {activeTab === 'notes' && (
              <div className="space-y-2">
                {nodes.map((n) => (
                  <button
                    key={n.relativePath}
                    type="button"
                    onClick={() => void openNote(n.relativePath)}
                    className="flex min-h-[56px] w-full items-center gap-3 rounded-xl border border-[var(--border-subtle)] bg-[var(--bg-surface)] px-3.5 py-2.5 text-left active:scale-[0.99]"
                  >
                    <ContentKindIcon kind={n.contentKind ?? 'markdown'} className="h-5 w-5 shrink-0" />
                    <div className="min-w-0 flex-1">
                      <div className="truncate text-sm font-medium">{n.name}</div>
                      <div className="text-[11px] text-[var(--fg-muted)]">
                        {new Date(n.updatedAtMs).toLocaleString()}
                      </div>
                    </div>
                  </button>
                ))}
              </div>
            )}

            {activeTab === 'search' && (
              <div className="space-y-3">
                <input
                  value={searchQuery}
                  onChange={(e) => setSearchQuery(e.target.value)}
                  placeholder="搜索笔记标题与正文…"
                  className="h-11 w-full rounded-xl border border-[var(--border-subtle)] bg-[var(--bg-surface)] px-3.5 text-sm outline-none"
                />
                <div className="space-y-2">
                  {searchResults.map((hit) => (
                    <button
                      key={hit.relativePath}
                      type="button"
                      onClick={() => void openNote(hit.relativePath)}
                      className="block w-full rounded-xl border border-[var(--border-subtle)] bg-[var(--bg-surface)] p-3 text-left"
                    >
                      <div className="text-sm font-medium">{hit.title}</div>
                      <div className="mt-1 line-clamp-2 text-xs text-[var(--fg-muted)]">
                        {hit.snippet}
                      </div>
                    </button>
                  ))}
                </div>
              </div>
            )}

            {activeTab === 'settings' && (
              <div className="space-y-3 rounded-xl border border-[var(--border-subtle)] bg-[var(--bg-surface)] p-4 text-xs">
                <div className="text-sm font-semibold">移动端沙盒与多端同步</div>
                <div className="text-[var(--fg-muted)]">当前沙盒路径：{rootPath}</div>
                <div className="text-[var(--fg-muted)]">文档总数：{nodes.length}</div>
                <p className="leading-relaxed text-[var(--fg-muted)]">
                  移动端遵循平台应用沙盒规范，所有触控控件热区均不小于 44×44px，并支持通过三路增量同步（WebDAV / S3）与桌面端 Vault 保持数据一致。
                </p>
              </div>
            )}
          </main>

          {/* 底部主导航栏（每项热区 >= 44x44px） */}
          <nav
            style={{ paddingBottom: 'max(6px, env(safe-area-inset-bottom, 0px))' }}
            className="flex min-h-[56px] shrink-0 items-center justify-around border-t border-[var(--border-subtle)] bg-[var(--bg-surface)] pt-1.5"
          >
            {(
              [
                ['notes', FileText, '笔记'],
                ['search', Search, '搜索'],
                ['settings', Settings, '设置'],
              ] as const
            ).map(([tab, Icon, label]) => (
              <button
                key={tab}
                type="button"
                onClick={() => setActiveTab(tab)}
                className={`flex h-11 min-w-[64px] flex-col items-center justify-center gap-0.5 text-[11px] ${
                  activeTab === tab ? 'font-medium text-[var(--accent)]' : 'text-[var(--fg-muted)]'
                }`}
              >
                <Icon className="h-5 w-5" />
                {label}
              </button>
            ))}
          </nav>

          {/* 左侧抽屉目录 */}
          {drawerOpen && (
            <div className="fixed inset-0 z-50 flex bg-black/40" onClick={() => setDrawerOpen(false)}>
              <div
                style={{
                  paddingTop: 'max(16px, env(safe-area-inset-top, 0px))',
                  paddingBottom: 'max(16px, env(safe-area-inset-bottom, 0px))',
                }}
                className="flex h-full w-72 flex-col bg-[var(--bg-surface)] px-4 shadow-xl"
                onClick={(e) => e.stopPropagation()}
              >
                <div className="mb-3 flex items-center justify-between">
                  <span className="text-sm font-semibold">工作空间目录</span>
                  <button
                    type="button"
                    onClick={() => setDrawerOpen(false)}
                    className="flex h-11 w-11 items-center justify-center rounded-lg"
                  >
                    <X className="h-5 w-5" />
                  </button>
                </div>
                <div className="flex-1 space-y-1 overflow-y-auto">
                  {nodes.map((n) => (
                    <button
                      key={n.relativePath}
                      type="button"
                      onClick={() => void openNote(n.relativePath)}
                      className="flex min-h-[44px] w-full items-center gap-2.5 rounded-lg px-2.5 text-left text-sm active:bg-[var(--bg-muted)]"
                    >
                      <ContentKindIcon kind={n.contentKind ?? 'markdown'} className="h-4 w-4 shrink-0" />
                      <span className="truncate">{n.name}</span>
                    </button>
                  ))}
                </div>
              </div>
            </div>
          )}
        </>
      )}
    </div>
  );
}
