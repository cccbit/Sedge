import React from 'react';
import {
  FileText,
  Folder,
  FolderOpen,
  GitFork,
  Shapes,
  Table2,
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
      return <Table2 className={cls} strokeWidth={1.75} />;
    case 'canvas':
      return <Shapes className={cls} strokeWidth={1.75} />;
    case 'mindmap':
      return <GitFork className={cls} strokeWidth={1.75} />;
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
