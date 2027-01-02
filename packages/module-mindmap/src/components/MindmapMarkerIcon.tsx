import React, { useMemo, useState } from 'react';
import { useTranslation } from '@sedge/i18n';
import {
  MARKER_GROUP_LABELS,
  MINDMAP_MARKERS,
  MINDMAP_MARKER_GROUPS,
  MINDMAP_MARKER_MAP,
  type MindmapMarkerDef,
  type MindmapMarkerGroup,
} from '../markers';

export interface MindmapMarkerIconProps {
  readonly id: string;
  readonly size?: number;
  readonly className?: string;
}

/**
 * XMind 风格高清矢量图标标记渲染器（24×24 统一圆形徽章坐标系）
 */
export const MindmapMarkerIcon: React.FC<MindmapMarkerIconProps> = React.memo(
  ({ id, size = 18, className }) => {
    const { t } = useTranslation('mindmap');
    const def = MINDMAP_MARKER_MAP.get(id);
    if (!def) return null;
    const markerLabel = t(`markers.items.${def.id}`, { defaultValue: def.label });

    // 1. 标签：实心圆点带深色微描边
    if (def.group === 'tag') {
      return (
        <svg
          width={size}
          height={size}
          viewBox="0 0 24 24"
          className={className}
          aria-label={markerLabel}
        >
          <circle
            cx="12"
            cy="12"
            r="9.5"
            fill={def.bg}
            stroke={def.ring ?? def.bg}
            strokeWidth="1.6"
          />
        </svg>
      );
    }

    // 2. 优先级：彩色实心圆 + 白色加粗数字
    if (def.group === 'priority') {
      return (
        <svg
          width={size}
          height={size}
          viewBox="0 0 24 24"
          className={className}
          aria-label={markerLabel}
        >
          <circle cx="12" cy="12" r="10.2" fill={def.bg} />
          <text
            x="12"
            y="16.4"
            textAnchor="middle"
            fill="#FFFFFF"
            fontSize="13.5"
            fontWeight="800"
            fontFamily="system-ui, -apple-system, sans-serif"
          >
            {def.short}
          </text>
        </svg>
      );
    }

    // 3. 任务进度：绿色圆环 + 播放三角 / 扇形进度 / 完成对勾
    if (def.group === 'progress') {
      const ratio = def.progressRatio ?? 0;
      const cx = 12;
      const cy = 12;
      const r = 9.2;

      if (ratio < 0) {
        return (
          <svg
            width={size}
            height={size}
            viewBox="0 0 24 24"
            className={className}
            aria-label={markerLabel}
          >
            <circle cx={cx} cy={cy} r={r} fill="none" stroke={def.bg} strokeWidth="2" />
            <path d="M10 8.2L16.2 12L10 15.8Z" fill={def.bg} />
          </svg>
        );
      }

      if (ratio >= 1) {
        return (
          <svg
            width={size}
            height={size}
            viewBox="0 0 24 24"
            className={className}
            aria-label={markerLabel}
          >
            <circle cx={cx} cy={cy} r="10.2" fill={def.bg} />
            <path
              d="M7.5 12.2L10.6 15.3L16.8 8.8"
              fill="none"
              stroke="#FFFFFF"
              strokeWidth="2.4"
              strokeLinecap="round"
              strokeLinejoin="round"
            />
          </svg>
        );
      }

      const innerR = 8.4;
      const angle = ratio * Math.PI * 2 - Math.PI / 2;
      const x = cx + innerR * Math.cos(angle);
      const y = cy + innerR * Math.sin(angle);
      const largeArc = ratio > 0.5 ? 1 : 0;
      const pieD = `M ${cx} ${cy} L ${cx} ${cy - innerR} A ${innerR} ${innerR} 0 ${largeArc} 1 ${x.toFixed(2)} ${y.toFixed(2)} Z`;

      return (
        <svg
          width={size}
          height={size}
          viewBox="0 0 24 24"
          className={className}
          aria-label={markerLabel}
        >
          <circle cx={cx} cy={cy} r={r} fill="none" stroke={def.bg} strokeWidth="1.9" />
          <path d={pieD} fill={def.bg} />
        </svg>
      );
    }

    // 4. 旗帜
    if (def.group === 'flag') {
      return (
        <svg
          width={size}
          height={size}
          viewBox="0 0 24 24"
          className={className}
          aria-label={markerLabel}
        >
          <circle cx="12" cy="12" r="10.2" fill={def.bg} />
          <path
            d="M8.5 6.8V17.6M8.5 7.5H15.8C16.2 7.5 16.5 7.8 16.5 8.2V12.8C16.5 13.2 16.2 13.5 15.8 13.5H12.2L11.4 12.6H8.5Z"
            fill="#FFFFFF"
            stroke="#FFFFFF"
            strokeWidth="1.6"
            strokeLinecap="round"
            strokeLinejoin="round"
          />
        </svg>
      );
    }

    // 5. 星星
    if (def.group === 'star') {
      return (
        <svg
          width={size}
          height={size}
          viewBox="0 0 24 24"
          className={className}
          aria-label={markerLabel}
        >
          <circle cx="12" cy="12" r="10.2" fill={def.bg} />
          <path
            d="M12 6.2L13.75 9.8L17.7 10.35L14.85 13.1L15.55 17L12 15.1L8.45 17L9.15 13.1L6.3 10.35L10.25 9.8Z"
            fill="#FFFFFF"
          />
        </svg>
      );
    }

    // 6. 人像
    if (def.group === 'people') {
      return (
        <svg
          width={size}
          height={size}
          viewBox="0 0 24 24"
          className={className}
          aria-label={markerLabel}
        >
          <circle cx="12" cy="12" r="10.2" fill={def.bg} />
          <circle cx="12" cy="9.2" r="3" fill="#FFFFFF" />
          <path d="M6.8 17.5C7.4 14.7 9.4 13.4 12 13.4C14.6 13.4 16.6 14.7 17.2 17.5Z" fill="#FFFFFF" />
        </svg>
      );
    }

    // 7. 符号（16 种矢量路径）
    const renderSymbolGlyph = () => {
      switch (def.id) {
        case 'sym-heart':
          return (
            <path
              d="M12 17.2L11.1 16.4C7.9 13.5 6 11.8 6 9.6C6 7.8 7.4 6.5 9.2 6.5C10.3 6.5 11.3 7 12 7.8C12.7 7 13.7 6.5 14.8 6.5C16.6 6.5 18 7.8 18 9.6C18 11.8 16.1 13.5 12.9 16.4Z"
              fill="#FFFFFF"
            />
          );
        case 'sym-like':
          return (
            <path
              d="M7 11.5H9.2V16.8H7V11.5ZM10.4 11.2L12.6 6.8C13.2 6.8 13.8 7.3 13.8 8V10.4H16.6C17.3 10.4 17.8 11 17.7 11.7L17 15.7C16.9 16.3 16.4 16.8 15.7 16.8H10.4V11.2Z"
              fill="#FFFFFF"
            />
          );
        case 'sym-dislike':
          return (
            <path
              d="M17 12.5H14.8V7.2H17V12.5ZM13.6 12.8L11.4 17.2C10.8 17.2 10.2 16.7 10.2 16V13.6H7.4C6.7 13.6 6.2 13 6.3 12.3L7 8.3C7.1 7.7 7.6 7.2 8.3 7.2H13.6V12.8Z"
              fill="#FFFFFF"
            />
          );
        case 'sym-pin':
          return (
            <path
              d="M14.8 6.8L17.2 9.2L15.8 10.6L14.8 10.2L12.6 12.4L13.5 14.5L12.4 15.6L10.3 13.5L7.4 16.8L6.8 16.2L10.1 13.3L8 11.2L9.1 10.1L11.2 11L13.4 8.8L13 7.8Z"
              fill="#FFFFFF"
            />
          );
        case 'sym-idea':
          return (
            <>
              <path
                d="M12 6.2C9.5 6.2 7.8 8 7.8 10.2C7.8 11.7 8.6 12.8 9.6 13.6C9.9 13.9 10.1 14.3 10.1 14.8H13.9C13.9 14.3 14.1 13.9 14.4 13.6C15.4 12.8 16.2 11.7 16.2 10.2C16.2 8 14.5 6.2 12 6.2Z"
                fill="#FFFFFF"
              />
              <rect x="10.2" y="15.8" width="3.6" height="1.4" rx="0.7" fill="#FFFFFF" />
              <rect x="10.9" y="17.8" width="2.2" height="1.1" rx="0.55" fill="#FFFFFF" />
            </>
          );
        case 'sym-bolt':
          return <path d="M13.2 5.8L7.6 13H11.6L10.6 18.2L16.4 11H12.4Z" fill="#FFFFFF" />;
        case 'sym-hourglass':
          return (
            <path
              d="M8.2 6.6H15.8V8.1L13.2 11.6L15.8 15.1V17.4H8.2V15.1L10.8 11.6L8.2 8.1V6.6Z"
              fill="#FFFFFF"
            />
          );
        case 'sym-phone':
          return (
            <path
              d="M9.1 7.2C8.6 7.2 7.5 7.9 7.5 9.2C7.5 12.5 11.5 16.5 14.8 16.5C16.1 16.5 16.8 15.4 16.8 14.9L14.7 13.3L13.6 14.2C12.3 13.6 10.4 11.7 9.8 10.4L10.7 9.3L9.1 7.2Z"
              fill="#FFFFFF"
            />
          );
        case 'sym-edit':
          return (
            <path
              d="M7.4 16.6L8.1 13.5L14.1 7.5C14.5 7.1 15.2 7.1 15.6 7.5L16.5 8.4C16.9 8.8 16.9 9.5 16.5 9.9L10.5 15.9L7.4 16.6Z"
              fill="#FFFFFF"
            />
          );
        case 'sym-music':
          return (
            <path
              d="M11.6 14.3V7.5L16.4 6.5V13.2C16.4 14.3 15.5 15.1 14.3 15.1C13.2 15.1 12.4 14.4 12.4 13.5C12.4 12.6 13.2 12 14.3 12C14.6 12 14.9 12.1 15.1 12.2V8.8L12.8 9.3V15.3C12.8 16.4 11.9 17.2 10.7 17.2C9.6 17.2 8.8 16.5 8.8 15.6C8.8 14.7 9.6 14.1 10.7 14.1C11 14.1 11.3 14.2 11.6 14.3Z"
              fill="#FFFFFF"
            />
          );
        case 'sym-game':
          return (
            <path
              d="M8.5 9.2H15.5C17 9.2 18.2 10.6 18 12.3L17.6 15.1C17.4 16.1 16.3 16.5 15.6 15.8L14.1 14.3H9.9L8.4 15.8C7.7 16.5 6.6 16.1 6.4 15.1L6 12.3C5.8 10.6 7 9.2 8.5 9.2ZM9.4 10.8V12.8M8.4 11.8H10.4"
              fill="#FFFFFF"
              stroke={def.bg}
              strokeWidth="0.6"
            />
          );
        case 'sym-100':
          return (
            <>
              <text
                x="12"
                y="13.8"
                textAnchor="middle"
                fill="#FFFFFF"
                fontSize="7.4"
                fontWeight="800"
                letterSpacing="-0.5"
                fontFamily="system-ui, sans-serif"
              >
                100
              </text>
              <line x1="7.5" y1="15.8" x2="16.5" y2="15.8" stroke="#FFFFFF" strokeWidth="1.2" strokeLinecap="round" />
              <line x1="8.5" y1="17.6" x2="15.5" y2="17.6" stroke="#FFFFFF" strokeWidth="1.1" strokeLinecap="round" />
            </>
          );
        case 'sym-plane':
          return (
            <path
              d="M12 6.2L13.3 10.2L17.4 12.4V13.8L13.3 12.7V15.6L14.8 16.8V17.8L12 17L9.2 17.8V16.8L10.7 15.6V12.7L6.6 13.8V12.4L10.7 10.2Z"
              fill="#FFFFFF"
            />
          );
        case 'sym-run':
          return (
            <>
              <circle cx="13.4" cy="7.5" r="1.5" fill="#FFFFFF" />
              <path
                d="M10.4 10.2L12.6 9.5L14.8 11.2L16.4 10.6M12.2 10.8L11.2 13.6L14.2 15L14.8 17.6M11.2 13.6L8.4 15.4"
                fill="none"
                stroke="#FFFFFF"
                strokeWidth="1.8"
                strokeLinecap="round"
                strokeLinejoin="round"
              />
            </>
          );
        case 'sym-warn':
          return (
            <>
              <rect x="10.9" y="6.6" width="2.2" height="7" rx="1.1" fill="#FFFFFF" />
              <circle cx="12" cy="16.2" r="1.3" fill="#FFFFFF" />
            </>
          );
        case 'sym-question':
          return (
            <text
              x="12"
              y="16.5"
              textAnchor="middle"
              fill="#FFFFFF"
              fontSize="14"
              fontWeight="800"
              fontFamily="system-ui, sans-serif"
            >
              ?
            </text>
          );
        default:
          return (
            <text x="12" y="16" textAnchor="middle" fill="#FFFFFF" fontSize="12" fontWeight="700">
              {def.short}
            </text>
          );
      }
    };

    return (
      <svg
        width={size}
        height={size}
        viewBox="0 0 24 24"
        className={className}
        aria-label={markerLabel}
      >
        <circle cx="12" cy="12" r="10.2" fill={def.bg} />
        {renderSymbolGlyph()}
      </svg>
    );
  }
);
MindmapMarkerIcon.displayName = 'MindmapMarkerIcon';

export interface MindmapMarkerPickerProps {
  readonly activeMarkers?: readonly string[];
  readonly onSelectMarker: (markerId: string) => void;
  readonly maxHeightClass?: string;
  /** 是否自身作为贴边滚动容器（浮层弹窗为 true，嵌入已滚动抽屉时设为 false 避免嵌套滚动条） */
  readonly scrollable?: boolean;
  readonly className?: string;
}

/**
 * XMind 风格可折叠分组图标标记选择器（7 列网格）
 */
export const MindmapMarkerPicker: React.FC<MindmapMarkerPickerProps> = ({
  activeMarkers = [],
  onSelectMarker,
  maxHeightClass = 'max-h-[380px]',
  scrollable = true,
  className = '',
}) => {
  const { t } = useTranslation('mindmap');
  const [collapsedGroups, setCollapsedGroups] = useState<Set<MindmapMarkerGroup>>(() => new Set());

  const grouped = useMemo(() => {
    const map = new Map<MindmapMarkerGroup, MindmapMarkerDef[]>();
    for (const g of MINDMAP_MARKER_GROUPS) map.set(g, []);
    for (const m of MINDMAP_MARKERS) map.get(m.group)?.push(m);
    return map;
  }, []);

  const toggleGroup = (g: MindmapMarkerGroup) => {
    setCollapsedGroups((prev) => {
      const next = new Set(prev);
      if (next.has(g)) next.delete(g);
      else next.add(g);
      return next;
    });
  };

  return (
    <div
      className={`${
        scrollable ? `sedge-scroll overflow-y-auto ${maxHeightClass}` : ''
      } space-y-3 ${className}`}
    >
      {MINDMAP_MARKER_GROUPS.map((g) => {
        const items = grouped.get(g) ?? [];
        const isCollapsed = collapsedGroups.has(g);
        return (
          <div key={g}>
            <button
              type="button"
              onClick={() => toggleGroup(g)}
              className="mb-1.5 flex w-full items-center gap-1.5 text-left text-[12px] font-medium text-[var(--fg-primary)] hover:opacity-80 cursor-pointer"
            >
              <svg
                width="9"
                height="9"
                viewBox="0 0 10 10"
                fill="currentColor"
                className={`text-[var(--fg-muted)] transition-transform duration-150 ${
                  isCollapsed ? '-rotate-90' : 'rotate-0'
                }`}
              >
                <path d="M1.8 3.2L5 7.4L8.2 3.2H1.8Z" />
              </svg>
              <span className="min-w-0 truncate">
                {t(`markers.groups.${g}`, { defaultValue: MARKER_GROUP_LABELS[g] })}
              </span>
            </button>
            {!isCollapsed && (
              <div className="grid grid-cols-7 gap-1.5 px-0.5">
                {items.map((m) => {
                  const active = activeMarkers.includes(m.id);
                  const itemLabel = t(`markers.items.${m.id}`, { defaultValue: m.label });
                  return (
                    <button
                      key={m.id}
                      type="button"
                      title={itemLabel}
                      onClick={() => onSelectMarker(m.id)}
                      className={`flex h-7 w-7 items-center justify-center rounded-full transition-transform hover:scale-110 cursor-pointer ${
                        active ? 'ring-2 ring-[var(--accent)] ring-offset-1' : ''
                      }`}
                    >
                      <MindmapMarkerIcon id={m.id} size={22} />
                    </button>
                  );
                })}
              </div>
            )}
          </div>
        );
      })}
    </div>
  );
};
