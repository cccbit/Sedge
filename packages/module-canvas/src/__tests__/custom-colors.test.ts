import { describe, expect, it } from 'vitest';
import {
  MAX_CANVAS_CUSTOM_COLORS,
  addCanvasCustomColor,
  applyAlphaToCanvasColor,
  formatCanvasColor,
  hsvToRgb,
  normalizeCustomHexColor,
  parseCanvasColor,
  removeCanvasCustomColor,
  rgbToHsv,
} from '../editor-utils';

describe('custom colors helpers', () => {
  it('normalizes 3-digit and 6-digit hex strings with or without #', () => {
    expect(normalizeCustomHexColor('#4c82db')).toBe('#4C82DB');
    expect(normalizeCustomHexColor('4c82db')).toBe('#4C82DB');
    expect(normalizeCustomHexColor('#f0a')).toBe('#FF00AA');
    expect(normalizeCustomHexColor(' 0f8 ')).toBe('#00FF88');
    expect(normalizeCustomHexColor('')).toBeNull();
    expect(normalizeCustomHexColor('#12345')).toBeNull();
    expect(normalizeCustomHexColor('#GGGGGG')).toBeNull();
  });

  it('adds custom colors with deduplication and respects max limit', () => {
    let list: string[] = [];
    list = addCanvasCustomColor(list, '#4c82db');
    list = addCanvasCustomColor(list, '#ffaa66');
    list = addCanvasCustomColor(list, '4C82DB');
    expect(list).toEqual(['#FFAA66', '#4C82DB']);

    for (let i = 0; i < MAX_CANVAS_CUSTOM_COLORS + 5; i++) {
      const hex = `#${i.toString(16).padStart(6, '0')}`;
      list = addCanvasCustomColor(list, hex);
    }
    expect(list.length).toBe(MAX_CANVAS_CUSTOM_COLORS);
  });

  it('removes custom color case-insensitively without affecting others', () => {
    const list = ['#4C82DB', '#FFAA66', '#7AD8C5'];
    expect(removeCanvasCustomColor(list, '#ffaa66')).toEqual(['#4C82DB', '#7AD8C5']);
    expect(removeCanvasCustomColor(list, '#000000')).toEqual(list);
  });

  it('parses and formats hex/rgba colors and applies alpha', () => {
    expect(parseCanvasColor('#4C82DB')).toEqual({ r: 76, g: 130, b: 219, a: 1 });
    expect(parseCanvasColor('rgba(76, 130, 219, 0.5)')).toEqual({
      r: 76,
      g: 130,
      b: 219,
      a: 0.5,
    });
    expect(parseCanvasColor('transparent')).toBeNull();
    expect(formatCanvasColor(76, 130, 219, 1)).toBe('#4C82DB');
    expect(formatCanvasColor(76, 130, 219, 0.45)).toBe('rgba(76, 130, 219, 0.45)');
    expect(applyAlphaToCanvasColor('#4C82DB', 0.6)).toBe('rgba(76, 130, 219, 0.6)');
    expect(applyAlphaToCanvasColor('rgba(76, 130, 219, 0.6)', 1)).toBe('#4C82DB');
    expect(applyAlphaToCanvasColor('transparent', 0.5)).toBe('transparent');
  });

  it('converts between RGB and HSV accurately', () => {
    const hsv = rgbToHsv(76, 130, 219);
    const back = hsvToRgb(hsv.h, hsv.s, hsv.v);
    expect(Math.abs(back.r - 76)).toBeLessThanOrEqual(1);
    expect(Math.abs(back.g - 130)).toBeLessThanOrEqual(1);
    expect(Math.abs(back.b - 219)).toBeLessThanOrEqual(1);
  });
});
