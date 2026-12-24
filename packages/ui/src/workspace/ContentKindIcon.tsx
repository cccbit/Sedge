import React from 'react';
import {
  FileText,
  Folder,
  FolderOpen,
} from 'lucide-react';
import type { ContentKind } from '@sedge/shared-types';
import { cn } from '../primitives/cn';

const KIND_COLOR_CLASS: Record<ContentKind, string> = {
  markdown: 'text-[var(--kind-markdown)]',
  document: 'text-[var(--kind-document)]',
  database: 'text-[var(--kind-database)]',
  canvas: 'text-[var(--kind-canvas)]',
  mindmap: 'text-[var(--kind-mindmap)]',
};

function MarkdownIcon({ className }: { className?: string }) {
  return (
    <svg
      viewBox="0 0 24 24"
      fill="none"
      stroke="currentColor"
      strokeWidth={1.75}
      strokeLinecap="round"
      strokeLinejoin="round"
      aria-hidden="true"
      className={className}
    >
      {/* 与 Lucide FileText 完全一致的文档外框与右上折角 */}
      <path d="M15 2H6a2 2 0 0 0-2 2v16a2 2 0 0 0 2 2h12a2 2 0 0 0 2-2V7Z" />
      <path d="M14 2v4a2 2 0 0 0 2 2h4" />
      {/* 内部 MD 字母 */}
      <path d="M7.25 17.5V12L9.4 15L11.55 12V17.5" strokeWidth={1.5} />
      <path
        d="M13.45 12H14.65C15.95 12 16.75 13.05 16.75 14.75C16.75 16.45 15.95 17.5 14.65 17.5H13.45V12Z"
        strokeWidth={1.5}
      />
    </svg>
  );
}

function DatabaseIcon({ className }: { className?: string }) {
  return (
    <svg
      viewBox="0 0 24 24"
      fill="none"
      stroke="currentColor"
      strokeWidth={1.75}
      strokeLinecap="round"
      strokeLinejoin="round"
      aria-hidden="true"
      className={className}
    >
      {/* 外框尺寸与文档图标（Lucide FileText）保持一致：x=4..20, y=2..22 */}
      <rect x="4" y="2" width="16" height="20" rx="2" />
      {/* 内部网格：顶部合并表头行，第 2、3 行分为左窄右宽两列 */}
      <line x1="9.5" y1="8" x2="9.5" y2="22" />
      <line x1="4" y1="8" x2="20" y2="8" />
      <line x1="4" y1="15" x2="20" y2="15" />
    </svg>
  );
}

function CanvasIcon({ className }: { className?: string }) {
  return (
    <svg
      viewBox="0 0 24 24"
      fill="none"
      stroke="currentColor"
      strokeWidth={1.75}
      strokeLinecap="round"
      strokeLinejoin="round"
      aria-hidden="true"
      className={className}
    >
      {/* 基于方案 A 圆角竖框 x=4..20, y=2..22，右下与左下开口留给画笔与笔迹 */}
      <path d="M4 15.2V4a2 2 0 0 1 2-2h12a2 2 0 0 1 2 2v4.6" />
      {/* 左下波浪笔迹 */}
      <path d="M5.4 19.6c1.4-2.2 2.9-2.2 3.7-.3.7 1.7 2 1.7 3-.1" strokeWidth={1.65} />
      {/* 右下斜向圆润画笔 */}
      <path
        d="M20.2 12.6 15.2 17.6 12.8 18.1 13.3 15.7 18.3 10.7a1.34 1.34 0 0 1 1.9 1.9Z"
        fill="currentColor"
        stroke="none"
      />
    </svg>
  );
}

function MindmapIcon({ className }: { className?: string }) {
  return (
    <svg
      viewBox="0 0 24 24"
      fill="none"
      stroke="currentColor"
      strokeWidth={1.75}
      strokeLinecap="round"
      strokeLinejoin="round"
      aria-hidden="true"
      className={className}
    >
      {/* 方案 A：与数据库一致的圆角竖框 x=4..20, y=2..22 */}
      <rect x="4" y="2" width="16" height="20" rx="2" />
      {/* 内部：左短柄 → 上下弧形分支 + 中间独立横线 */}
      <path d="M7.2 12H8.8" strokeWidth={1.65} />
      <path d="M8.8 12C9.6 9.3 10.7 8.2 12.2 8.2H16.6" strokeWidth={1.65} />
      <path d="M8.8 12C9.6 14.7 10.7 15.8 12.2 15.8H16.6" strokeWidth={1.65} />
      <path d="M12.2 12H16.6" strokeWidth={1.65} />
    </svg>
  );
}

export function ContentKindIcon({
  kind,
  className,
}: {
  kind: ContentKind;
  className?: string;
}) {
  const cls = cn('h-4 w-4 shrink-0', KIND_COLOR_CLASS[kind], className);
  switch (kind) {
    case 'markdown':
      return <MarkdownIcon className={cls} />;
    case 'document':
      return <FileText className={cls} strokeWidth={1.75} />;
    case 'database':
      return <DatabaseIcon className={cls} />;
    case 'canvas':
      return <CanvasIcon className={cls} />;
    case 'mindmap':
      return <MindmapIcon className={cls} />;
  }
}

export function FolderNodeIcon({
  expanded,
  className,
}: {
  expanded: boolean;
  className?: string;
}) {
  const Icon = expanded ? FolderOpen : Folder;
  return (
    <Icon
      className={cn('h-4 w-4 shrink-0 text-[var(--fg-muted)]', className)}
      strokeWidth={1.75}
    />
  );
}
