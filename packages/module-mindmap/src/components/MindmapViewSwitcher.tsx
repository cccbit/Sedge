import React from 'react';
import { useTranslation } from '@sedge/i18n';

export interface MindmapViewSwitcherProps {
  readonly viewMode: 'map' | 'outline';
  readonly onChange: (mode: 'map' | 'outline') => void;
}

/**
 * 左侧视图切换双按钮胶囊：上方为大纲视图，下方为思维导图视图
 */
export const MindmapViewSwitcher: React.FC<MindmapViewSwitcherProps> = ({
  viewMode,
  onChange,
}) => {
  const { t } = useTranslation('mindmap');
  return (
    <div
      role="tablist"
      aria-label={t('viewSwitcher.ariaLabel')}
      className="pointer-events-auto absolute top-4 left-3 z-20 flex flex-col overflow-hidden rounded-xl border border-[var(--border-default)] bg-[var(--bg-elevated)]/95 shadow-md backdrop-blur-md"
    >
      <button
        type="button"
        role="tab"
        aria-selected={viewMode === 'outline'}
        title={t('viewSwitcher.outline')}
        aria-label={t('viewSwitcher.outline')}
        onClick={() => onChange('outline')}
        className={`flex h-9 w-9 items-center justify-center transition-colors cursor-pointer ${
          viewMode === 'outline'
            ? 'bg-[var(--accent)]/12 text-[var(--accent)]'
            : 'text-[var(--fg-secondary)] hover:bg-[var(--bg-hover)] hover:text-[var(--fg-primary)]'
        }`}
      >
        {/* 大纲列表图标（三行带圆点） */}
        <svg
          width="17"
          height="17"
          viewBox="0 0 20 20"
          fill="none"
          stroke="currentColor"
          strokeWidth="1.75"
          strokeLinecap="round"
        >
          <circle cx="4" cy="5.5" r="1" fill="currentColor" stroke="none" />
          <circle cx="4" cy="10" r="1" fill="currentColor" stroke="none" />
          <circle cx="4" cy="14.5" r="1" fill="currentColor" stroke="none" />
          <line x1="7.5" y1="5.5" x2="16.5" y2="5.5" />
          <line x1="7.5" y1="10" x2="16.5" y2="10" />
          <line x1="7.5" y1="14.5" x2="16.5" y2="14.5" />
        </svg>
      </button>

      <div className="h-px w-full bg-[var(--border-subtle)]" />

      <button
        type="button"
        role="tab"
        aria-selected={viewMode === 'map'}
        title={t('viewSwitcher.mindmap')}
        aria-label={t('viewSwitcher.mindmap')}
        onClick={() => onChange('map')}
        className={`flex h-9 w-9 items-center justify-center transition-colors cursor-pointer ${
          viewMode === 'map'
            ? 'bg-[var(--accent)]/12 text-[var(--accent)]'
            : 'text-[var(--fg-secondary)] hover:bg-[var(--bg-hover)] hover:text-[var(--fg-primary)]'
        }`}
      >
        {/* 导图树分支图标 */}
        <svg
          width="17"
          height="17"
          viewBox="0 0 20 20"
          fill="none"
          stroke="currentColor"
          strokeWidth="1.75"
          strokeLinecap="round"
          strokeLinejoin="round"
        >
          <path d="M3.5 10H8" />
          <path d="M8 10V6.5C8 5.67 8.67 5 9.5 5H16.5" />
          <path d="M8 10H16.5" />
          <path d="M8 10V13.5C8 14.33 8.67 15 9.5 15H16.5" />
        </svg>
      </button>
    </div>
  );
};
