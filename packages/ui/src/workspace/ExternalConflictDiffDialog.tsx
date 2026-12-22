import React, { useMemo, useState } from 'react';
import { AlertTriangle, Check, CopyPlus, RotateCcw } from 'lucide-react';
import { computeLineDiff } from '@sedge/core';
import { Button } from '../primitives/Button';
import { Dialog, DialogContent } from '../primitives/Overlay';

export interface ExternalConflictDiffDialogProps {
  readonly open: boolean;
  readonly relativePath: string;
  readonly localContent: string;
  readonly externalContent: string;
  readonly onOpenChange: (open: boolean) => void;
  readonly onAdoptExternal: () => void;
  readonly onSaveLocalAsCopy: () => void;
  readonly onKeepLocal: () => void;
}

interface TipTapLikeNode {
  type?: string;
  text?: string;
  attrs?: Record<string, unknown>;
  content?: TipTapLikeNode[];
}

function collectInlineText(node?: TipTapLikeNode): string {
  if (!node) return '';
  if (typeof node.text === 'string') return node.text;
  if (!Array.isArray(node.content)) return '';
  return node.content.map(collectInlineText).join('');
}

function extractTipTapBlocks(nodes: TipTapLikeNode[] | undefined, lines: string[], indent = ''): void {
  if (!Array.isArray(nodes)) return;
  for (const node of nodes) {
    switch (node.type) {
      case 'heading': {
        const level = Math.min(6, Math.max(1, Number(node.attrs?.level ?? 1)));
        lines.push(`${indent}${'#'.repeat(level)} ${collectInlineText(node)}`);
        break;
      }
      case 'paragraph': {
        const text = collectInlineText(node);
        if (text.trim()) lines.push(`${indent}${text}`);
        break;
      }
      case 'blockquote':
        extractTipTapBlocks(node.content, lines, `${indent}> `);
        break;
      case 'bulletList':
        for (const item of node.content ?? []) {
          extractTipTapBlocks(item.content, lines, `${indent}• `);
        }
        break;
      case 'orderedList':
        (node.content ?? []).forEach((item, idx) => {
          extractTipTapBlocks(item.content, lines, `${indent}${idx + 1}. `);
        });
        break;
      case 'taskList':
        for (const item of node.content ?? []) {
          const checked = Boolean(item.attrs?.checked);
          extractTipTapBlocks(item.content, lines, `${indent}${checked ? '☑ ' : '☐ '}`);
        }
        break;
      case 'codeBlock':
        lines.push(`${indent}[代码块${node.attrs?.language ? `: ${String(node.attrs.language)}` : ''}]`);
        lines.push(`${indent}${collectInlineText(node)}`);
        break;
      case 'mathBlock':
        lines.push(`${indent}[公式] ${String(node.attrs?.latex ?? '').trim()}`);
        break;
      case 'sedgeImage':
        lines.push(`${indent}[图片] ${String(node.attrs?.caption ?? node.attrs?.alt ?? '').trim()}`);
        break;
      case 'horizontalRule':
        lines.push(`${indent}───`);
        break;
      default:
        if (Array.isArray(node.content)) {
          extractTipTapBlocks(node.content, lines, indent);
        } else {
          const t = collectInlineText(node);
          if (t.trim()) lines.push(`${indent}${t}`);
        }
    }
  }
}

function formatReadableContent(raw: string, relativePath: string): { text: string; isStructured: boolean } {
  const lower = relativePath.toLowerCase();
  if (lower.endsWith('.doc.json')) {
    try {
      const parsed = JSON.parse(raw) as { title?: string; doc?: TipTapLikeNode };
      const lines: string[] = [];
      if (parsed.title) lines.push(`标题：${parsed.title}`);
      extractTipTapBlocks(parsed.doc?.content, lines);
      return { text: lines.join('\n'), isStructured: true };
    } catch {
      return { text: raw, isStructured: false };
    }
  }
  if (lower.endsWith('.mindmap.json')) {
    try {
      const parsed = JSON.parse(raw) as {
        title?: string;
        rootId?: string;
        nodes?: Record<string, { text?: string; note?: string; childrenIds?: string[] }>;
      };
      const lines: string[] = [];
      if (parsed.title) lines.push(`标题：${parsed.title}`);
      const walk = (id: string, depth: number) => {
        const n = parsed.nodes?.[id];
        if (!n) return;
        lines.push(`${'  '.repeat(depth)}• ${n.text ?? ''}${n.note ? `（${n.note}）` : ''}`);
        for (const cid of n.childrenIds ?? []) walk(cid, depth + 1);
      };
      if (parsed.rootId) walk(parsed.rootId, 0);
      return { text: lines.join('\n'), isStructured: true };
    } catch {
      return { text: raw, isStructured: false };
    }
  }
  if (lower.endsWith('.json')) {
    try {
      return { text: JSON.stringify(JSON.parse(raw), null, 2), isStructured: false };
    } catch {
      return { text: raw, isStructured: false };
    }
  }
  return { text: raw, isStructured: false };
}

function normalizeJsonPretty(raw: string): string {
  try {
    return JSON.stringify(JSON.parse(raw), null, 2);
  } catch {
    return raw;
  }
}

export function ExternalConflictDiffDialog({
  open,
  relativePath,
  localContent,
  externalContent,
  onOpenChange,
  onAdoptExternal,
  onSaveLocalAsCopy,
  onKeepLocal,
}: ExternalConflictDiffDialogProps) {
  const isJsonDoc = /\.(doc|mindmap|canvas)\.json$/i.test(relativePath);
  const [viewMode, setViewMode] = useState<'readable' | 'source'>('readable');

  const displayPath = relativePath.replace(/\.(doc\.json|canvas\.json|mindmap\.json|table|md)$/i, '');

  const diffData = useMemo(() => {
    if (!open) return { lines: [], isReadableStructured: false };
    if (viewMode === 'readable' && isJsonDoc) {
      const localReadable = formatReadableContent(localContent, relativePath);
      const extReadable = formatReadableContent(externalContent, relativePath);
      return {
        lines: computeLineDiff(localReadable.text, extReadable.text),
        isReadableStructured: localReadable.isStructured || extReadable.isStructured,
      };
    }
    const left = isJsonDoc ? normalizeJsonPretty(localContent) : localContent;
    const right = isJsonDoc ? normalizeJsonPretty(externalContent) : externalContent;
    return {
      lines: computeLineDiff(left, right),
      isReadableStructured: false,
    };
  }, [open, viewMode, isJsonDoc, localContent, externalContent, relativePath]);

  const diffLines = diffData.lines;

  const stats = useMemo(() => {
    let added = 0;
    let removed = 0;
    for (const d of diffLines) {
      if (d.type === 'added') added += 1;
      if (d.type === 'removed') removed += 1;
    }
    return { added, removed };
  }, [diffLines]);

  const hasVisibleChanges = stats.added > 0 || stats.removed > 0;

  return (
    <Dialog open={open} onOpenChange={onOpenChange}>
      <DialogContent
        title="检测到外部修改"
        description={`「${displayPath}」已被外部程序修改，同时你还有未保存的本地内容。请选择处理方式，不会静默覆盖任何一方。`}
        className="max-w-3xl"
      >
        <div className="space-y-3">
          <div className="flex flex-wrap items-center justify-between gap-2 rounded-lg border border-amber-500/30 bg-amber-500/10 px-3 py-2 text-xs">
            <div className="flex flex-wrap items-center gap-2 text-[var(--fg-primary)]">
              <AlertTriangle className="h-4 w-4 shrink-0 text-[var(--warning)]" />
              <span>
                <span className="font-medium text-[var(--danger)]">红色 = 当前编辑</span>
                <span className="mx-1.5 text-[var(--fg-muted)]">·</span>
                <span className="font-medium text-[var(--success)]">绿色 = 外部最新</span>
              </span>
            </div>
            <div className="flex items-center gap-2">
              <span className="text-[11px] text-[var(--fg-muted)]">
                +{stats.added} / -{stats.removed} 处
              </span>
              {isJsonDoc && (
                <div className="inline-flex rounded-md border border-[var(--border-default)] bg-[var(--bg-surface)] p-0.5 text-[11px]">
                  <button
                    type="button"
                    onClick={() => setViewMode('readable')}
                    className={`rounded px-2 py-0.5 transition-colors cursor-pointer ${
                      viewMode === 'readable'
                        ? 'bg-[var(--bg-active)] font-medium text-[var(--fg-primary)]'
                        : 'text-[var(--fg-muted)] hover:text-[var(--fg-primary)]'
                    }`}
                  >
                    正文对比
                  </button>
                  <button
                    type="button"
                    onClick={() => setViewMode('source')}
                    className={`rounded px-2 py-0.5 transition-colors cursor-pointer ${
                      viewMode === 'source'
                        ? 'bg-[var(--bg-active)] font-medium text-[var(--fg-primary)]'
                        : 'text-[var(--fg-muted)] hover:text-[var(--fg-primary)]'
                    }`}
                  >
                    原始源码
                  </button>
                </div>
              )}
            </div>
          </div>

          <div
            className={`sedge-scroll max-h-[380px] overflow-auto rounded-lg border border-[var(--border-subtle)] bg-[var(--bg-app)] leading-relaxed ${
              viewMode === 'readable' && diffData.isReadableStructured
                ? 'py-1.5 text-[13px]'
                : 'py-1 font-[var(--font-mono)] text-[12px]'
            }`}
          >
            {!hasVisibleChanges ? (
              <div className="px-4 py-10 text-center text-xs text-[var(--fg-muted)]">
                {viewMode === 'readable' && isJsonDoc
                  ? '正文内容完全一致，仅排版格式或内部属性存在细微差异。可切换到「原始源码」查看详情。'
                  : '两份文件内容一致。'}
              </div>
            ) : (
              diffLines.map((item, idx) => (
                <div
                  key={idx}
                  className={`flex px-3 py-1 whitespace-pre-wrap break-words ${
                    item.type === 'added'
                      ? 'bg-emerald-500/14 text-[var(--fg-primary)]'
                      : item.type === 'removed'
                        ? 'bg-rose-500/14 text-[var(--fg-primary)]'
                        : 'text-[var(--fg-secondary)]'
                  }`}
                >
                  {viewMode === 'source' && (
                    <>
                      <span className="w-8 shrink-0 select-none pr-2 text-right opacity-45">
                        {item.leftLineNo ?? ''}
                      </span>
                      <span className="w-8 shrink-0 select-none pr-2 text-right opacity-45">
                        {item.rightLineNo ?? ''}
                      </span>
                    </>
                  )}
                  <span
                    className={`w-4 shrink-0 select-none font-semibold ${
                      item.type === 'added'
                        ? 'text-[var(--success)]'
                        : item.type === 'removed'
                          ? 'text-[var(--danger)]'
                          : 'opacity-0'
                    }`}
                  >
                    {item.type === 'added' ? '+' : item.type === 'removed' ? '-' : ' '}
                  </span>
                  <span className="min-w-0 flex-1">{item.text || ' '}</span>
                </div>
              ))
            )}
          </div>

          <div className="flex flex-wrap items-center justify-end gap-2 pt-1">
            <Button variant="secondary" size="sm" onClick={onKeepLocal}>
              <Check className="h-3.5 w-3.5" />
              保留当前编辑
            </Button>
            <Button variant="secondary" size="sm" onClick={onAdoptExternal}>
              <RotateCcw className="h-3.5 w-3.5" />
              采纳外部版本
            </Button>
            <Button variant="primary" size="sm" onClick={onSaveLocalAsCopy}>
              <CopyPlus className="h-3.5 w-3.5" />
              另存当前修改为副本
            </Button>
          </div>
        </div>
      </DialogContent>
    </Dialog>
  );
}
