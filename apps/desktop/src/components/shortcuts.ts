export type ShortcutActionId =
  | 'search'
  | 'newNote'
  | 'save'
  | 'closeTab'
  | 'toggleSidebar'
  | 'openSettings'
  | 'nextTab'
  | 'prevTab';

export interface ShortcutDefinition {
  readonly id: ShortcutActionId;
  readonly group: string;
  readonly label: string;
  readonly desc: string;
  readonly defaultCombo: string;
}

export const SHORTCUT_DEFINITIONS: readonly ShortcutDefinition[] = [
  {
    id: 'search',
    group: '通用与导航',
    label: '全局搜索 / 命令面板',
    desc: '快速检索标题、全文与跳转文档',
    defaultCombo: 'mod+k',
  },
  {
    id: 'newNote',
    group: '通用与导航',
    label: '新建笔记',
    desc: '在根目录快速创建一篇 Markdown',
    defaultCombo: 'mod+n',
  },
  {
    id: 'save',
    group: '通用与导航',
    label: '立即保存',
    desc: '手动将当前文档写入本地磁盘',
    defaultCombo: 'mod+s',
  },
  {
    id: 'closeTab',
    group: '通用与导航',
    label: '关闭当前标签页',
    desc: '保存并关闭当前激活的标签页',
    defaultCombo: 'mod+w',
  },
  {
    id: 'toggleSidebar',
    group: '通用与导航',
    label: '展开 / 收起侧边栏',
    desc: '切换左侧导航栏显示状态',
    defaultCombo: 'mod+\\',
  },
  {
    id: 'openSettings',
    group: '通用与导航',
    label: '打开 / 关闭设置',
    desc: '快速进入或退出应用设置页',
    defaultCombo: 'mod+,',
  },
  {
    id: 'nextTab',
    group: '标签页切换',
    label: '下一个标签页',
    desc: '按顺序切换到右侧标签页',
    defaultCombo: 'mod+tab',
  },
  {
    id: 'prevTab',
    group: '标签页切换',
    label: '上一个标签页',
    desc: '按顺序切换到左侧标签页',
    defaultCombo: 'mod+shift+tab',
  },
];

export const BUILTIN_SHORTCUT_ITEMS: Array<{
  label: string;
  desc: string;
  keys: string[];
}> = [
  { label: '关闭弹窗 / 退出设置', desc: '返回工作空间编辑视图', keys: ['Esc'] },
  { label: '加粗文本', desc: '切换选中文字加粗样式', keys: ['Ctrl', 'B'] },
  { label: '斜体文本', desc: '切换选中文字斜体样式', keys: ['Ctrl', 'I'] },
  { label: '行内代码', desc: '将选中文本转为等宽代码片段', keys: ['Ctrl', 'E'] },
  { label: '撤销 / 重做', desc: '按操作步骤回退或重做编辑内容', keys: ['Ctrl', 'Z'] },
  { label: '斜杠快捷插入', desc: '在文档中插入标题、列表、表格等块', keys: ['/'] },
  { label: '插入双向链接', desc: '联想并关联工作空间内的任意文档', keys: ['[['] },
];

const SHORTCUTS_STORAGE_KEY = 'sedge_shortcuts_v1';
export const SHORTCUTS_CHANGED_EVENT = 'sedge:shortcuts-changed';

export type ShortcutOverrides = Partial<Record<ShortcutActionId, string>>;

function isMacPlatform(): boolean {
  return typeof navigator !== 'undefined' && /mac/i.test(navigator.platform || navigator.userAgent);
}

export function loadShortcutOverrides(): ShortcutOverrides {
  try {
    const raw = window.localStorage.getItem(SHORTCUTS_STORAGE_KEY);
    if (!raw) return {};
    const parsed = JSON.parse(raw) as Record<string, unknown>;
    const validIds = new Set<string>(SHORTCUT_DEFINITIONS.map((d) => d.id));
    const result: ShortcutOverrides = {};
    for (const [key, value] of Object.entries(parsed)) {
      if (validIds.has(key) && typeof value === 'string') {
        result[key as ShortcutActionId] = value.trim().toLowerCase();
      }
    }
    return result;
  } catch {
    return {};
  }
}

export function saveShortcutOverrides(overrides: ShortcutOverrides): void {
  try {
    window.localStorage.setItem(SHORTCUTS_STORAGE_KEY, JSON.stringify(overrides));
  } catch {
    // ignore storage errors
  }
  window.dispatchEvent(new CustomEvent(SHORTCUTS_CHANGED_EVENT, { detail: overrides }));
}

export function getEffectiveShortcuts(
  overrides: ShortcutOverrides = loadShortcutOverrides(),
): Record<ShortcutActionId, string> {
  const map = {} as Record<ShortcutActionId, string>;
  for (const def of SHORTCUT_DEFINITIONS) {
    map[def.id] = overrides[def.id] ?? def.defaultCombo;
  }
  return map;
}

export function isModifierOnlyKey(key: string): boolean {
  const lower = key.toLowerCase();
  return (
    lower === 'control' ||
    lower === 'meta' ||
    lower === 'alt' ||
    lower === 'shift' ||
    lower === 'os'
  );
}

/**
 * 提取当前按住的修饰键显示标签，供快捷键录制态实时回显（如 ["Ctrl", "Shift"]）。
 */
export function eventToModifierParts(e: KeyboardEvent): string[] {
  const isMac = isMacPlatform();
  const parts: string[] = [];
  if (e.ctrlKey || e.metaKey) parts.push(isMac ? '⌘' : 'Ctrl');
  if (e.altKey) parts.push(isMac ? '⌥' : 'Alt');
  if (e.shiftKey) parts.push(isMac ? '⇧' : 'Shift');
  return parts;
}

function normalizeKeyName(key: string, code?: string): string | null {
  if (!key) return null;
  if (isModifierOnlyKey(key)) return null;
  // 处理 Shift+数字/字母 或 Mac Option 组合下 e.key 变为符号/特殊字符的问题
  if (code) {
    if (/^Digit[0-9]$/.test(code)) return code.slice(5);
    if (/^Key[A-Z]$/.test(code)) return code.slice(3).toLowerCase();
  }
  const lower = key.toLowerCase();
  if (lower === ' ') return 'space';
  if (lower === 'arrowup') return 'up';
  if (lower === 'arrowdown') return 'down';
  if (lower === 'arrowleft') return 'left';
  if (lower === 'arrowright') return 'right';
  return lower;
}

/**
 * 将按键事件录制为规范化快捷键字符串（如 "mod+shift+k" / "f2"）。
 * 返回 null 表示仅为修饰键或不符合安全规范（避免把普通字母键绑定导致无法打字）。
 */
export function eventToShortcutCombo(e: KeyboardEvent): string | null {
  const key = normalizeKeyName(e.key, e.code);
  if (!key) return null;

  const hasMod = e.ctrlKey || e.metaKey;
  const hasAlt = e.altKey;
  const isFnKey = /^f([1-9]|1[0-2])$/.test(key);

  // 普通键必须搭配 Ctrl/Cmd 或 Alt，避免劫持正文输入
  if (!hasMod && !hasAlt && !isFnKey) {
    return null;
  }

  const parts: string[] = [];
  if (hasMod) parts.push('mod');
  if (hasAlt) parts.push('alt');
  if (e.shiftKey) parts.push('shift');
  parts.push(key);
  return parts.join('+');
}

export function matchesShortcut(e: KeyboardEvent, combo: string): boolean {
  if (!combo) return false;
  const parts = combo.toLowerCase().split('+');
  const expectMod = parts.includes('mod');
  const expectAlt = parts.includes('alt');
  const expectShift = parts.includes('shift');
  const keyToken = parts[parts.length - 1];
  const actualKey = normalizeKeyName(e.key, e.code);

  if (!keyToken || actualKey !== keyToken) return false;
  const actualMod = e.ctrlKey || e.metaKey;
  return actualMod === expectMod && e.altKey === expectAlt && e.shiftKey === expectShift;
}

export function formatShortcutParts(combo: string): string[] {
  const isMac = isMacPlatform();
  return combo
    .toLowerCase()
    .split('+')
    .filter(Boolean)
    .map((part) => {
      if (part === 'mod') return isMac ? '⌘' : 'Ctrl';
      if (part === 'alt') return isMac ? '⌥' : 'Alt';
      if (part === 'shift') return isMac ? '⇧' : 'Shift';
      if (part === 'tab') return 'Tab';
      if (part === 'space') return 'Space';
      if (part === 'enter') return 'Enter';
      if (part === 'backspace') return 'Backspace';
      if (part === 'delete') return 'Delete';
      if (part === 'up') return '↑';
      if (part === 'down') return '↓';
      if (part === 'left') return '←';
      if (part === 'right') return '→';
      if (part.length === 1) return part.toUpperCase();
      if (/^f\d+$/.test(part)) return part.toUpperCase();
      return part;
    });
}
