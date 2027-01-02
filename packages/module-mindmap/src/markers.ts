import { t } from '@sedge/i18n';

export type MindmapMarkerGroup =
  | 'tag'
  | 'priority'
  | 'progress'
  | 'flag'
  | 'star'
  | 'people'
  | 'symbol';

export interface MindmapMarkerDef {
  readonly id: string;
  readonly group: MindmapMarkerGroup;
  readonly label: string;
  readonly short: string;
  readonly bg: string;
  readonly fg: string;
  /** 可选描边色（用于标签圆点与任务圆环） */
  readonly ring?: string;
  /** 任务进度比例（仅 progress 组使用，-1 表示开始三角） */
  readonly progressRatio?: number;
}

// 与白板预制标准色板保持一致（红、橙、黄、绿、蓝、紫、灰）
const XMIND_COLORS = [
  { key: 'red', name: '红', bg: '#DC2626', ring: '#B91C1C' },
  { key: 'orange', name: '橙', bg: '#EA580C', ring: '#C2410C' },
  { key: 'yellow', name: '黄', bg: '#EAB308', ring: '#CA8A04' },
  { key: 'green', name: '绿', bg: '#16A34A', ring: '#15803D' },
  { key: 'blue', name: '蓝', bg: '#2563EB', ring: '#1D4ED8' },
  { key: 'purple', name: '紫', bg: '#9333EA', ring: '#7E22CE' },
  { key: 'gray', name: '灰', bg: '#64748B', ring: '#475569' },
] as const;

export const MINDMAP_MARKER_GROUPS: readonly MindmapMarkerGroup[] = [
  'tag',
  'priority',
  'progress',
  'flag',
  'star',
  'people',
  'symbol',
];

export const MARKER_GROUP_LABELS: Record<MindmapMarkerGroup, string> = {
  tag: '标签',
  priority: '优先级',
  progress: '任务',
  flag: '旗帜',
  star: '星星',
  people: '人像',
  symbol: '符号',
};

export const MINDMAP_MARKERS: readonly MindmapMarkerDef[] = [
  // 1. 标签（7 色圆点）
  ...XMIND_COLORS.map((c) => ({
    id: `tag-${c.key}`,
    group: 'tag' as const,
    label: `${c.name}色标签`,
    short: '●',
    bg: c.bg,
    fg: '#FFFFFF',
    ring: c.ring,
  })),

  // 2. 优先级（1 ~ 7）
  ...XMIND_COLORS.map((c, idx) => ({
    id: `priority-${idx + 1}`,
    group: 'priority' as const,
    label: `优先级 ${idx + 1}`,
    short: String(idx + 1),
    bg: c.bg,
    fg: '#FFFFFF',
  })),

  // 3. 任务进度（开始 + 5 档扇形 + 完成）
  { id: 'progress-0', group: 'progress', label: '开始任务', short: '▶', bg: '#16A34A', fg: '#FFFFFF', progressRatio: -1 },
  { id: 'progress-12', group: 'progress', label: '进度 15%', short: '◔', bg: '#16A34A', fg: '#FFFFFF', progressRatio: 0.16 },
  { id: 'progress-25', group: 'progress', label: '进度 35%', short: '◔', bg: '#16A34A', fg: '#FFFFFF', progressRatio: 0.35 },
  { id: 'progress-50', group: 'progress', label: '进度 50%', short: '◑', bg: '#16A34A', fg: '#FFFFFF', progressRatio: 0.5 },
  { id: 'progress-62', group: 'progress', label: '进度 65%', short: '◕', bg: '#16A34A', fg: '#FFFFFF', progressRatio: 0.68 },
  { id: 'progress-75', group: 'progress', label: '进度 85%', short: '◕', bg: '#16A34A', fg: '#FFFFFF', progressRatio: 0.85 },
  { id: 'progress-100', group: 'progress', label: '已完成', short: '✓', bg: '#16A34A', fg: '#FFFFFF', progressRatio: 1 },

  // 4. 旗帜（7 色）
  ...XMIND_COLORS.map((c) => ({
    id: `flag-${c.key === 'orange' ? 'amber' : c.key}`,
    group: 'flag' as const,
    label: `${c.name}旗`,
    short: '⚑',
    bg: c.bg,
    fg: '#FFFFFF',
  })),

  // 5. 星星（7 色）
  ...XMIND_COLORS.map((c) => ({
    id: `star-${c.key}`,
    group: 'star' as const,
    label: `${c.name}星`,
    short: '★',
    bg: c.bg,
    fg: '#FFFFFF',
  })),

  // 6. 人像（7 色）
  ...XMIND_COLORS.map((c) => ({
    id: `people-${c.key}`,
    group: 'people' as const,
    label: `${c.name}色人像`,
    short: '☺',
    bg: c.bg,
    fg: '#FFFFFF',
  })),

  // 7. 符号（16 个经典彩色圆底符号，统一使用白板标准色值）
  { id: 'sym-heart', group: 'symbol', label: '喜欢', short: '♥', bg: '#DC2626', fg: '#FFFFFF' },
  { id: 'sym-like', group: 'symbol', label: '赞同', short: '👍', bg: '#DC2626', fg: '#FFFFFF' },
  { id: 'sym-dislike', group: 'symbol', label: '反对', short: '👎', bg: '#2563EB', fg: '#FFFFFF' },
  { id: 'sym-pin', group: 'symbol', label: '置顶/固定', short: '📌', bg: '#DC2626', fg: '#FFFFFF' },
  { id: 'sym-idea', group: 'symbol', label: '灵感', short: '💡', bg: '#EAB308', fg: '#FFFFFF' },
  { id: 'sym-bolt', group: 'symbol', label: '重要/紧急', short: '⚡', bg: '#2563EB', fg: '#FFFFFF' },
  { id: 'sym-hourglass', group: 'symbol', label: '等待中', short: '⏳', bg: '#EA580C', fg: '#FFFFFF' },
  { id: 'sym-phone', group: 'symbol', label: '电话', short: '📞', bg: '#16A34A', fg: '#FFFFFF' },
  { id: 'sym-edit', group: 'symbol', label: '编辑/记录', short: '✎', bg: '#EA580C', fg: '#FFFFFF' },
  { id: 'sym-music', group: 'symbol', label: '音乐', short: '♪', bg: '#9333EA', fg: '#FFFFFF' },
  { id: 'sym-game', group: 'symbol', label: '娱乐', short: '🎮', bg: '#EAB308', fg: '#FFFFFF' },
  { id: 'sym-100', group: 'symbol', label: '满分', short: '100', bg: '#DC2626', fg: '#FFFFFF' },
  { id: 'sym-plane', group: 'symbol', label: '出行/发布', short: '✈', bg: '#2563EB', fg: '#FFFFFF' },
  { id: 'sym-run', group: 'symbol', label: '执行中', short: '🏃', bg: '#16A34A', fg: '#FFFFFF' },
  { id: 'sym-warn', group: 'symbol', label: '警告/风险', short: '!', bg: '#DC2626', fg: '#FFFFFF' },
  { id: 'sym-question', group: 'symbol', label: '疑问', short: '?', bg: '#2563EB', fg: '#FFFFFF' },
];

// 兼容旧版 sym-star 映射
const LEGACY_MARKER_ALIASES: Readonly<Record<string, MindmapMarkerDef>> = {
  'sym-star': {
    id: 'sym-star',
    group: 'star',
    label: '星标',
    short: '★',
    bg: '#EAB308',
    fg: '#FFFFFF',
  },
};

export const MINDMAP_MARKER_MAP: ReadonlyMap<string, MindmapMarkerDef> = new Map([
  ...MINDMAP_MARKERS.map((m) => [m.id, m] as const),
  ...Object.entries(LEGACY_MARKER_ALIASES),
]);

export function getMarkerGroupLabel(group: MindmapMarkerGroup): string {
  return t(`mindmap:markers.groups.${group}`, { defaultValue: MARKER_GROUP_LABELS[group] });
}

export function getMarkerLabel(markerId: string): string {
  const fallback = MINDMAP_MARKER_MAP.get(markerId)?.label ?? markerId;
  return t(`mindmap:markers.items.${markerId}`, { defaultValue: fallback });
}

/**
 * 切换节点标记：单个节点仅保留 1 个图标标记（点击已选图标取消，点击其他图标直接替换）
 */
export function toggleMarkerInList(
  current: readonly string[] | undefined,
  markerId: string
): string[] {
  if (current?.includes(markerId)) {
    return [];
  }
  return [markerId];
}
