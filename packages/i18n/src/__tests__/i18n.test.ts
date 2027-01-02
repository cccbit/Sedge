import { describe, expect, it } from 'vitest';
import {
  formatBackendError,
  formatDate,
  formatNumber,
  getPseudoExpansionFactor,
  getResolvedLocale,
  i18n,
  parseBackendErrorCode,
  setLocalePreference,
  toPseudoText,
} from '../index';

describe('@sedge/i18n', () => {
  it('expands short words by 2.0x~2.5x and long sentences by ~1.5x in pseudo mode', () => {
    const shortText = 'Save';
    const shortPseudo = toPseudoText(shortText);
    expect(shortPseudo.startsWith('[')).toBe(true);
    expect(shortPseudo.endsWith(']')).toBe(true);
    expect(shortPseudo.length / shortText.length).toBeGreaterThanOrEqual(2.0);
    expect(shortPseudo.length / shortText.length).toBeLessThanOrEqual(3.0);

    const mediumWord = 'Appearance';
    const mediumPseudo = toPseudoText(mediumWord);
    expect(mediumPseudo.length / mediumWord.length).toBeGreaterThanOrEqual(2.0);
    expect(mediumPseudo.length / mediumWord.length).toBeLessThanOrEqual(2.6);

    const longSentence =
      'Choose the display language for the interface. Your notes and file paths are never modified.';
    const longPseudo = toPseudoText(longSentence);
    const longRatio = longPseudo.length / longSentence.length;
    expect(longRatio).toBeGreaterThanOrEqual(1.45);
    expect(longRatio).toBeLessThanOrEqual(1.65);

    expect(getPseudoExpansionFactor(4)).toBe(2.5);
    expect(getPseudoExpansionFactor(12)).toBe(2.0);
    expect(getPseudoExpansionFactor(60)).toBe(1.5);
  });

  it('preserves i18next interpolation placeholders in pseudo text', () => {
    const src = 'Language switched to {{language}} ({{count}})';
    const pseudo = toPseudoText(src);
    expect(pseudo).toContain('{{language}}');
    expect(pseudo).toContain('{{count}}');
    expect(pseudo.startsWith('[')).toBe(true);
    expect(pseudo.endsWith(']')).toBe(true);
  });

  it('switches between zh-CN, en-US, and pseudo cleanly', () => {
    setLocalePreference('zh-CN');
    expect(getResolvedLocale()).toBe('zh-CN');
    expect(i18n.t('common:actions.save')).toBe('保存');

    setLocalePreference('en-US');
    expect(getResolvedLocale()).toBe('en-US');
    expect(i18n.t('common:actions.save')).toBe('Save');

    setLocalePreference('pseudo');
    expect(getResolvedLocale()).toBe('pseudo');
    const pseudoSave = i18n.t('common:actions.save');
    expect(pseudoSave.startsWith('[')).toBe(true);
    expect(pseudoSave.endsWith(']')).toBe(true);

    // Interpolation works in pseudo mode
    const pseudoToast = i18n.t('settings:language.changedToast', { language: 'English' });
    expect(pseudoToast).toContain('English');
    expect(pseudoToast).not.toContain('{{language}}');

    // Reset back to zh-CN
    setLocalePreference('zh-CN');
  });

  it('formats dates and numbers safely even in pseudo mode', () => {
    setLocalePreference('pseudo');
    expect(formatNumber(12345)).toBe('12,345');
    expect(formatDate(new Date('2027-01-02T00:00:00Z'), { year: 'numeric' })).toContain('2027');
    setLocalePreference('zh-CN');
  });

  it('parses and localizes structured Rust backend error codes without Chinese substring matching', () => {
    expect(parseBackendErrorCode('[SEDGE_ERR:ASSET_TOO_LARGE]')).toEqual({
      code: 'ASSET_TOO_LARGE',
      detail: '',
    });
    expect(parseBackendErrorCode('Error: [SEDGE_ERR:ASSET_NOT_FOUND] 2027-01/demo.png')).toEqual({
      code: 'ASSET_NOT_FOUND',
      detail: '2027-01/demo.png',
    });

    setLocalePreference('en-US');
    expect(formatBackendError('[SEDGE_ERR:ASSET_TOO_LARGE]')).toContain('200 MB');
    expect(formatBackendError('[SEDGE_ERR:ASSET_NOT_FOUND] 2027-01/demo.png')).toContain(
      '2027-01/demo.png'
    );
    expect(formatBackendError('[SEDGE_ERR:EXPORT_OPEN_NOT_ALLOWED]')).toContain('current export');
    expect(formatBackendError(new Error('EACCES: permission denied'))).toContain('Permission denied');

    setLocalePreference('zh-CN');
    expect(formatBackendError('[SEDGE_ERR:ASSET_TOO_LARGE]')).toContain('200MB');
    expect(formatBackendError('[SEDGE_ERR:INVALID_EXTERNAL_URL]')).toContain('http://');
  });
});
