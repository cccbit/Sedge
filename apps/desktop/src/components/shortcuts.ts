export type ShortcutActionId =
  | 'search'
  | 'newNote'
  | 'save'
  | 'closeTab'
  | 'toggleSidebar'
  | 'openSettings'
  | 'nextTab'
  | 'prevTab';

export type ShortcutGroupId = 'general' | 'tabs';

export interface ShortcutDefinition {
  readonly id: ShortcutActionId;
  readonly groupId: ShortcutGroupId;
  readonly groupKey: string;
  readonly labelKey: string;
  readonly descKey: string;
  readonly defaultCombo: string;
}

export const SHORTCUT_DEFINITIONS: readonly ShortcutDefinition[] = [
  {
    id: 'search',
    groupId: 'general',
    groupKey: 'settings:shortcuts.groups.general',
    labelKey: 'settings:shortcuts.actions.search.label',
    descKey: 'settings:shortcuts.actions.search.desc',
    defaultCombo: 'mod+k',
  },
  {
    id: 'newNote',
    groupId: 'general',
    groupKey: 'settings:shortcuts.groups.general',
    labelKey: 'settings:shortcuts.actions.newNote.label',
    descKey: 'settings:shortcuts.actions.newNote.desc',
    defaultCombo: 'mod+n',
  },
  {
    id: 'save',
    groupId: 'general',
    groupKey: 'settings:shortcuts.groups.general',
    labelKey: 'settings:shortcuts.actions.save.label',
    descKey: 'settings:shortcuts.actions.save.desc',
    defaultCombo: 'mod+s',
  },
  {
    id: 'closeTab',
    groupId: 'general',
    groupKey: 'settings:shortcuts.groups.general',
    labelKey: 'settings:shortcuts.actions.closeTab.label',
    descKey: 'settings:shortcuts.actions.closeTab.desc',
    defaultCombo: 'mod+w',
  },
  {
    id: 'toggleSidebar',
    groupId: 'general',
    groupKey: 'settings:shortcuts.groups.general',
    labelKey: 'settings:shortcuts.actions.toggleSidebar.label',
    descKey: 'settings:shortcuts.actions.toggleSidebar.desc',
    defaultCombo: 'mod+\\',
  },
  {
    id: 'openSettings',
    groupId: 'general',
    groupKey: 'settings:shortcuts.groups.general',
    labelKey: 'settings:shortcuts.actions.openSettings.label',
    descKey: 'settings:shortcuts.actions.openSettings.desc',
    defaultCombo: 'mod+,',
  },
  {
    id: 'nextTab',
    groupId: 'tabs',
    groupKey: 'settings:shortcuts.groups.tabs',
    labelKey: 'settings:shortcuts.actions.nextTab.label',
    descKey: 'settings:shortcuts.actions.nextTab.desc',
    defaultCombo: 'mod+tab',
  },
  {
    id: 'prevTab',
    groupId: 'tabs',
    groupKey: 'settings:shortcuts.groups.tabs',
    labelKey: 'settings:shortcuts.actions.prevTab.label',
    descKey: 'settings:shortcuts.actions.prevTab.desc',
    defaultCombo: 'mod+shift+tab',
  },
];

export type BuiltinShortcutId =
  | 'closeModal'
  | 'bold'
  | 'italic'
  | 'inlineCode'
  | 'undoRedo'
  | 'slashMenu'
  | 'wikilink';

export interface BuiltinShortcutItem {
  readonly id: BuiltinShortcutId;
  readonly labelKey: string;
  readonly descKey: string;
  readonly keys: string[];
}

export const BUILTIN_SHORTCUT_ITEMS: readonly BuiltinShortcutItem[] = [
  {
    id: 'closeModal',
    labelKey: 'settings:shortcuts.builtin.closeModal.label',
    descKey: 'settings:shortcuts.builtin.closeModal.desc',
    keys: ['Esc'],
  },
  {
    id: 'bold',
    labelKey: 'settings:shortcuts.builtin.bold.label',
    descKey: 'settings:shortcuts.builtin.bold.desc',
    keys: ['Ctrl', 'B'],
  },
  {
    id: 'italic',
    labelKey: 'settings:shortcuts.builtin.italic.label',
    descKey: 'settings:shortcuts.builtin.italic.desc',
    keys: ['Ctrl', 'I'],
  },
  {
    id: 'inlineCode',
    labelKey: 'settings:shortcuts.builtin.inlineCode.label',
    descKey: 'settings:shortcuts.builtin.inlineCode.desc',
    keys: ['Ctrl', 'E'],
  },
  {
    id: 'undoRedo',
    labelKey: 'settings:shortcuts.builtin.undoRedo.label',
    descKey: 'settings:shortcuts.builtin.undoRedo.desc',
    keys: ['Ctrl', 'Z'],
  },
  {
    id: 'slashMenu',
    labelKey: 'settings:shortcuts.builtin.slashMenu.label',
    descKey: 'settings:shortcuts.builtin.slashMenu.desc',
    keys: ['/'],
  },
  {
    id: 'wikilink',
    labelKey: 'settings:shortcuts.builtin.wikilink.label',
    descKey: 'settings:shortcuts.builtin.wikilink.desc',
    keys: ['[['],
  },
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
  if (!combo || e.isComposing || e.keyCode === 229) return false;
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
