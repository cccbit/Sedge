import React from 'react';
import { useTranslation } from '@sedge/i18n';
import type { MindmapLayoutType } from './types';
import { MINDMAP_LAYOUT_GROUPS } from './mindmap';

export interface MindmapLayoutPickerProps {
  readonly value?: MindmapLayoutType;
  readonly onSelect: (layout: MindmapLayoutType) => void;
  readonly onItemPointerDown?: (
    layout: MindmapLayoutType,
    e: React.PointerEvent<HTMLButtonElement>
  ) => void;
  readonly className?: string;
}

/** 飞书画板风格的 9 种思维导图布局缩略示意图 */
const LayoutThumbnail: React.FC<{ layout: MindmapLayoutType }> = ({ layout }) => {
  const stroke = 'currentColor';
  const rootFill = 'var(--bg-hover)';
  const pillFill = 'var(--border-subtle)';

  switch (layout) {
    case 'right':
      return (
        <svg viewBox="0 0 88 52" className="h-11 w-[74px] text-[var(--fg-primary)]">
          <path d="M 28 26 H 50 M 50 26 V 12 Q 50 9 53 9 H 63 M 50 26 H 63 M 50 26 V 40 Q 50 43 53 43 H 63" fill="none" stroke={stroke} strokeWidth="1.8" strokeLinecap="round" opacity="0.72" />
          <rect x="8" y="20" width="20" height="12" rx="6" fill={rootFill} stroke={stroke} strokeWidth="1.8" opacity="0.9" />
          <rect x="64" y="6.5" width="16" height="5" rx="2.5" fill={pillFill} />
          <rect x="64" y="23.5" width="16" height="5" rx="2.5" fill={pillFill} />
          <rect x="64" y="40.5" width="16" height="5" rx="2.5" fill={pillFill} />
        </svg>
      );
    case 'left':
      return (
        <svg viewBox="0 0 88 52" className="h-11 w-[74px] text-[var(--fg-primary)]">
          <path d="M 60 26 H 38 M 38 26 V 12 Q 38 9 35 9 H 25 M 38 26 H 25 M 38 26 V 40 Q 38 43 35 43 H 25" fill="none" stroke={stroke} strokeWidth="1.8" strokeLinecap="round" opacity="0.72" />
          <rect x="60" y="20" width="20" height="12" rx="6" fill={rootFill} stroke={stroke} strokeWidth="1.8" opacity="0.9" />
          <rect x="8" y="6.5" width="16" height="5" rx="2.5" fill={pillFill} />
          <rect x="8" y="23.5" width="16" height="5" rx="2.5" fill={pillFill} />
          <rect x="8" y="40.5" width="16" height="5" rx="2.5" fill={pillFill} />
        </svg>
      );
    case 'down':
      return (
        <svg viewBox="0 0 88 52" className="h-11 w-[74px] text-[var(--fg-primary)]">
          <path d="M 44 19 V 38 M 44 27 H 20 Q 17 27 17 30 V 38 M 44 27 H 68 Q 71 27 71 30 V 38" fill="none" stroke={stroke} strokeWidth="1.8" strokeLinecap="round" opacity="0.72" />
          <rect x="34" y="7" width="20" height="12" rx="6" fill={rootFill} stroke={stroke} strokeWidth="1.8" opacity="0.9" />
          <rect x="9" y="38.5" width="16" height="5" rx="2.5" fill={pillFill} />
          <rect x="36" y="38.5" width="16" height="5" rx="2.5" fill={pillFill} />
          <rect x="63" y="38.5" width="16" height="5" rx="2.5" fill={pillFill} />
        </svg>
      );
    case 'both':
      return (
        <svg viewBox="0 0 88 52" className="h-11 w-[74px] text-[var(--fg-primary)]">
          <path d="M 52 26 H 61 M 61 26 V 13 Q 61 10 64 10 H 71 M 61 26 H 71 M 61 26 V 39 Q 61 42 64 42 H 71" fill="none" stroke={stroke} strokeWidth="1.6" strokeLinecap="round" opacity="0.72" />
          <path d="M 36 26 H 27 M 27 26 V 13 Q 27 10 24 10 H 17 M 27 26 H 17 M 27 26 V 39 Q 27 42 24 42 H 17" fill="none" stroke={stroke} strokeWidth="1.6" strokeLinecap="round" opacity="0.72" />
          <rect x="36" y="20.5" width="16" height="11" rx="5.5" fill={rootFill} stroke={stroke} strokeWidth="1.7" opacity="0.9" />
          <rect x="7" y="7.5" width="10" height="4.5" rx="2.2" fill={pillFill} />
          <rect x="7" y="23.8" width="10" height="4.5" rx="2.2" fill={pillFill} />
          <rect x="7" y="39.8" width="10" height="4.5" rx="2.2" fill={pillFill} />
          <rect x="71" y="7.5" width="10" height="4.5" rx="2.2" fill={pillFill} />
          <rect x="71" y="23.8" width="10" height="4.5" rx="2.2" fill={pillFill} />
          <rect x="71" y="39.8" width="10" height="4.5" rx="2.2" fill={pillFill} />
        </svg>
      );
    case 'tree-right':
      return (
        <svg viewBox="0 0 88 52" className="h-11 w-[74px] text-[var(--fg-primary)]">
          <path d="M 30 18 V 41 Q 30 44 33 44 H 48 M 30 22 Q 30 25 33 25 H 48 M 30 31.5 Q 30 34.5 33 34.5 H 48" fill="none" stroke={stroke} strokeWidth="1.7" strokeLinecap="round" opacity="0.72" />
          <rect x="19" y="6" width="22" height="12" rx="6" fill={rootFill} stroke={stroke} strokeWidth="1.8" opacity="0.9" />
          <rect x="49" y="22.5" width="18" height="5" rx="2.5" fill={pillFill} />
          <rect x="49" y="32" width="18" height="5" rx="2.5" fill={pillFill} />
          <rect x="49" y="41.5" width="18" height="5" rx="2.5" fill={pillFill} />
        </svg>
      );
    case 'tree-left':
      return (
        <svg viewBox="0 0 88 52" className="h-11 w-[74px] text-[var(--fg-primary)]">
          <path d="M 58 18 V 41 Q 58 44 55 44 H 40 M 58 22 Q 58 25 55 25 H 40 M 58 31.5 Q 58 34.5 55 34.5 H 40" fill="none" stroke={stroke} strokeWidth="1.7" strokeLinecap="round" opacity="0.72" />
          <rect x="47" y="6" width="22" height="12" rx="6" fill={rootFill} stroke={stroke} strokeWidth="1.8" opacity="0.9" />
          <rect x="21" y="22.5" width="18" height="5" rx="2.5" fill={pillFill} />
          <rect x="21" y="32" width="18" height="5" rx="2.5" fill={pillFill} />
          <rect x="21" y="41.5" width="18" height="5" rx="2.5" fill={pillFill} />
        </svg>
      );
    case 'tree-both':
      return (
        <svg viewBox="0 0 88 52" className="h-11 w-[74px] text-[var(--fg-primary)]">
          <path d="M 44 18 V 40 Q 44 43 41 43 H 26 M 44 22 Q 44 25 41 25 H 26 M 44 30 Q 44 33 47 33 H 62" fill="none" stroke={stroke} strokeWidth="1.7" strokeLinecap="round" opacity="0.72" />
          <rect x="33" y="6" width="22" height="12" rx="6" fill={rootFill} stroke={stroke} strokeWidth="1.8" opacity="0.9" />
          <rect x="10" y="22.5" width="16" height="5" rx="2.5" fill={pillFill} />
          <rect x="62" y="30.5" width="16" height="5" rx="2.5" fill={pillFill} />
          <rect x="10" y="40.5" width="16" height="5" rx="2.5" fill={pillFill} />
        </svg>
      );
    case 'timeline-h':
      return (
        <svg viewBox="0 0 88 52" className="h-11 w-[74px] text-[var(--fg-primary)]">
          <path d="M 28 26 H 76 M 38 26 V 16 Q 38 13 41 13 H 50 M 54 26 V 36 Q 54 39 57 39 H 64" fill="none" stroke={stroke} strokeWidth="1.7" strokeLinecap="round" opacity="0.72" />
          <rect x="8" y="20" width="20" height="12" rx="6" fill={rootFill} stroke={stroke} strokeWidth="1.8" opacity="0.9" />
          <rect x="51" y="10.5" width="16" height="5" rx="2.5" fill={pillFill} />
          <rect x="65" y="36.5" width="16" height="5" rx="2.5" fill={pillFill} />
        </svg>
      );
    case 'timeline-v':
    default:
      return (
        <svg viewBox="0 0 88 52" className="h-11 w-[74px] text-[var(--fg-primary)]">
          <path d="M 44 18 V 46 M 44 26 H 55 Q 58 26 58 29 V 33 M 44 33 H 33 Q 30 33 30 36 V 40" fill="none" stroke={stroke} strokeWidth="1.7" strokeLinecap="round" opacity="0.72" />
          <rect x="33" y="6" width="22" height="12" rx="6" fill={rootFill} stroke={stroke} strokeWidth="1.8" opacity="0.9" />
          <rect x="51" y="33.5" width="15" height="5" rx="2.5" fill={pillFill} />
          <rect x="22" y="40.5" width="15" height="5" rx="2.5" fill={pillFill} />
        </svg>
      );
  }
};

export const MindmapLayoutPicker: React.FC<MindmapLayoutPickerProps> = ({
  value,
  onSelect,
  onItemPointerDown,
  className = '',
}) => {
  useTranslation('board');
  return (
    <div
      className={`overflow-hidden rounded-xl border border-[var(--border-default)] bg-[var(--bg-elevated)] shadow-[var(--shadow-lg)] ${className}`}
      onMouseDown={(e) => e.stopPropagation()}
    >
      <div className="sedge-scroll max-h-[380px] w-[244px] overflow-y-auto overscroll-contain py-2.5 pl-3 pr-2 [&::-webkit-scrollbar]:w-[5px] [&::-webkit-scrollbar-button]:hidden [&::-webkit-scrollbar-track]:my-2 [&::-webkit-scrollbar-track]:bg-transparent [&::-webkit-scrollbar-thumb]:rounded-full [&::-webkit-scrollbar-thumb]:bg-transparent hover:[&::-webkit-scrollbar-thumb]:bg-[color-mix(in_srgb,var(--scrollbar-thumb)_60%,transparent)] [&::-webkit-scrollbar-thumb:hover]:bg-[var(--scrollbar-thumb)]">
        <div className="flex flex-col gap-3">
          {MINDMAP_LAYOUT_GROUPS.map((group) => (
            <div key={group.id}>
              <div className="mb-1.5 px-0.5 text-[12.5px] font-medium text-[var(--fg-secondary)]">
                {group.title}
              </div>
              <div className="grid grid-cols-2 gap-2">
                {group.items.map((item) => {
                  const active = value === item.id;
                  return (
                    <button
                      key={item.id}
                      type="button"
                      title={item.label}
                      onPointerDown={(e) => onItemPointerDown?.(item.id, e)}
                      onClick={() => onSelect(item.id)}
                      className={`flex h-[68px] items-center justify-center rounded-xl border transition-colors cursor-pointer ${
                        active
                          ? 'border-[var(--accent)] bg-[var(--accent-soft)]'
                          : 'border-[var(--border-subtle)] bg-[var(--bg-surface)] hover:border-[var(--border-strong)] hover:bg-[var(--bg-hover)]'
                      }`}
                    >
                      <LayoutThumbnail layout={item.id} />
                    </button>
                  );
                })}
              </div>
            </div>
          ))}
        </div>
      </div>
    </div>
  );
};
