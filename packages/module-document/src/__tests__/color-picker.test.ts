import { beforeEach, describe, expect, it } from 'vitest';
import {
  addCustomColor,
  applyAlphaToCssColor,
  formatCssColor,
  normalizeCustomHexColor,
  parseCssColor,
  removeCustomColor,
} from '@sedge/ui';
import {
  DOC_BG_CUSTOM_COLORS_STORAGE_KEY,
  DOC_TEXT_CUSTOM_COLORS_STORAGE_KEY,
  MAX_DOC_CUSTOM_COLORS,
  loadDocBgCustomColors,
  loadDocTextCustomColors,
  saveDocBgCustomColors,
  saveDocTextCustomColors,
} from '../color-picker-panel';

function createMemoryStorage(): Storage {
  const map = new Map<string, string>();
  return {
    get length() {
      return map.size;
    },
    clear() {
      map.clear();
    },
    getItem(key: string) {
      return map.has(key) ? map.get(key)! : null;
    },
    key(index: number) {
      return Array.from(map.keys())[index] ?? null;
    },
    removeItem(key: string) {
      map.delete(key);
    },
    setItem(key: string, value: string) {
      map.set(key, value);
    },
  };
}

describe('document custom color storage and helpers', () => {
  beforeEach(() => {
    const storage = createMemoryStorage();
    Object.defineProperty(globalThis, 'window', {
      value: { localStorage: storage },
      configurable: true,
      writable: true,
    });
  });

  it('persists text and background custom colors independently', () => {
    saveDocTextCustomColors(['#d83931', '#245bdb']);
    saveDocBgCustomColors(['#fff67a', '#bacefd']);

    expect(loadDocTextCustomColors()).toEqual(['#D83931', '#245BDB']);
    expect(loadDocBgCustomColors()).toEqual(['#FFF67A', '#BACEFD']);
    expect(window.localStorage.getItem(DOC_TEXT_CUSTOM_COLORS_STORAGE_KEY)).toBeTruthy();
    expect(window.localStorage.getItem(DOC_BG_CUSTOM_COLORS_STORAGE_KEY)).toBeTruthy();
  });

  it('deduplicates, normalizes, deletes, and caps custom colors', () => {
    let colors: string[] = [];
    colors = addCustomColor(colors, '#4c82db', MAX_DOC_CUSTOM_COLORS);
    colors = addCustomColor(colors, 'f0a', MAX_DOC_CUSTOM_COLORS);
    colors = addCustomColor(colors, '4C82DB', MAX_DOC_CUSTOM_COLORS);
    expect(colors).toEqual(['#FF00AA', '#4C82DB']);

    colors = removeCustomColor(colors, '#ff00aa');
    expect(colors).toEqual(['#4C82DB']);

    for (let i = 0; i < MAX_DOC_CUSTOM_COLORS + 4; i += 1) {
      colors = addCustomColor(
        colors,
        `#${i.toString(16).padStart(6, '0')}`,
        MAX_DOC_CUSTOM_COLORS
      );
    }
    expect(colors.length).toBe(MAX_DOC_CUSTOM_COLORS);
  });

  it('supports hex and rgba alpha formatting for document highlight backgrounds', () => {
    expect(normalizeCustomHexColor('#bacefd')).toBe('#BACEFD');
    expect(parseCssColor('rgba(186, 206, 253, 0.45)')).toEqual({
      r: 186,
      g: 206,
      b: 253,
      a: 0.45,
    });
    expect(applyAlphaToCssColor('#BACEFD', 0.5)).toBe('rgba(186, 206, 253, 0.5)');
    expect(formatCssColor(186, 206, 253, 1)).toBe('#BACEFD');
  });
});
