import React, { useState } from 'react';
import {
  CustomColorSection,
  addCustomColor,
  loadCustomColors,
  parseCssColor,
  removeCustomColor,
  rgbToHex,
  saveCustomColors,
} from '@sedge/ui';

export const DOC_TEXT_CUSTOM_COLORS_STORAGE_KEY = 'sedge:doc:text-custom-colors:v1';
export const DOC_BG_CUSTOM_COLORS_STORAGE_KEY = 'sedge:doc:bg-custom-colors:v1';
export const MAX_DOC_CUSTOM_COLORS = 14;

export function loadDocTextCustomColors(): string[] {
  return loadCustomColors(DOC_TEXT_CUSTOM_COLORS_STORAGE_KEY, {
    maxCount: MAX_DOC_CUSTOM_COLORS,
  });
}

export function saveDocTextCustomColors(colors: readonly string[]): void {
  saveCustomColors(DOC_TEXT_CUSTOM_COLORS_STORAGE_KEY, colors);
}

export function loadDocBgCustomColors(): string[] {
  return loadCustomColors(DOC_BG_CUSTOM_COLORS_STORAGE_KEY, {
    maxCount: MAX_DOC_CUSTOM_COLORS,
  });
}

export function saveDocBgCustomColors(colors: readonly string[]): void {
  saveCustomColors(DOC_BG_CUSTOM_COLORS_STORAGE_KEY, colors);
}

export const TEXT_COLORS = [
  { label: '默认', value: '' },
  { label: '灰', value: '#8f959e' },
  { label: '红', value: '#d83931' },
  { label: '橙', value: '#de7802' },
  { label: '黄', value: '#dc9b04' },
  { label: '绿', value: '#2ea121' },
  { label: '蓝', value: '#245bdb' },
  { label: '紫', value: '#6425d0' },
];

export const BG_COLOR_ROWS: Array<Array<{ label: string; value: string }>> = [
  [
    { label: '无背景', value: '' },
    { label: '浅灰', value: '#f2f3f5' },
    { label: '浅粉', value: '#fbbfbc' },
    { label: '浅橙', value: '#fed4a4' },
    { label: '浅黄', value: '#fff67a' },
    { label: '浅绿', value: '#b7edb1' },
    { label: '浅蓝', value: '#bacefd' },
    { label: '浅紫', value: '#cdb2fa' },
  ],
  [
    { label: '中灰', value: '#dee0e3' },
    { label: '深灰', value: '#bbbfc4' },
    { label: '红', value: '#f76964' },
    { label: '橙', value: '#ffa53d' },
    { label: '黄', value: '#ffe928' },
    { label: '绿', value: '#62d256' },
    { label: '蓝', value: '#4e83fd' },
    { label: '紫', value: '#935af6' },
  ],
];

export interface ColorPickOptions {
  readonly closeMenu?: boolean;
}

export interface TextColorPickerPanelProps {
  readonly activeTextColor: string;
  readonly activeBgColor: string;
  readonly onPickTextColor: (value: string, options?: ColorPickOptions) => void;
  readonly onPickBgColor: (value: string, options?: ColorPickOptions) => void;
  readonly onReset: () => void;
  readonly onCustomPickerOpenChange?: (open: boolean) => void;
}

function normalizeComparableHex(color: string): string {
  const trimmed = color.trim();
  if (!trimmed) return '';
  const parsed = parseCssColor(trimmed);
  if (!parsed) return trimmed.toLowerCase();
  return rgbToHex(parsed.r, parsed.g, parsed.b).toLowerCase();
}

/** 飞书风格字体颜色 + 背景颜色选择面板（含白板同款自定义颜色与不透明度） */
export function TextColorPickerPanel({
  activeTextColor,
  activeBgColor,
  onPickTextColor,
  onPickBgColor,
  onReset,
  onCustomPickerOpenChange,
}: TextColorPickerPanelProps) {
  const normText = normalizeComparableHex(activeTextColor);
  const normBg = normalizeComparableHex(activeBgColor);

  const [textCustomColors, setTextCustomColors] = useState<string[]>(() =>
    loadDocTextCustomColors()
  );
  const [bgCustomColors, setBgCustomColors] = useState<string[]>(() =>
    loadDocBgCustomColors()
  );
  const [openCustomPicker, setOpenCustomPicker] = useState<'text' | 'bg' | null>(null);

  const updateOpenCustomPicker = (next: 'text' | 'bg' | null) => {
    setOpenCustomPicker(next);
    onCustomPickerOpenChange?.(next !== null);
  };

  const handleCommitTextCustomColor = (hex: string) => {
    setTextCustomColors((prev) => {
      const next = addCustomColor(prev, hex, MAX_DOC_CUSTOM_COLORS);
      saveDocTextCustomColors(next);
      return next;
    });
  };

  const handleDeleteTextCustomColor = (hex: string) => {
    setTextCustomColors((prev) => {
      const next = removeCustomColor(prev, hex);
      saveDocTextCustomColors(next);
      return next;
    });
  };

  const handleCommitBgCustomColor = (hex: string) => {
    setBgCustomColors((prev) => {
      const next = addCustomColor(prev, hex, MAX_DOC_CUSTOM_COLORS);
      saveDocBgCustomColors(next);
      return next;
    });
  };

  const handleDeleteBgCustomColor = (hex: string) => {
    setBgCustomColors((prev) => {
      const next = removeCustomColor(prev, hex);
      saveDocBgCustomColors(next);
      return next;
    });
  };

  return (
    <div
      data-color-picker-panel="true"
      onMouseDown={(e) => {
        e.stopPropagation();
        if (!(e.target instanceof HTMLInputElement)) {
          e.preventDefault();
        }
      }}
      onClick={(e) => e.stopPropagation()}
      className="w-[268px] rounded-xl border border-[var(--border-default)] bg-[var(--bg-elevated)] p-3 font-[family-name:var(--font-ui)] text-[var(--fg-primary)] shadow-[var(--shadow-xl)]"
    >
      <div className="mb-2 text-[12px] font-medium text-[var(--fg-secondary)]">字体颜色</div>
      <div className="grid grid-cols-8 gap-1.5">
        {TEXT_COLORS.map((c) => {
          const isActive = normText === c.value.toLowerCase();
          return (
            <button
              key={c.label}
              type="button"
              title={`字体颜色：${c.label}`}
              onClick={() => onPickTextColor(c.value, { closeMenu: true })}
              className={`flex h-7 w-7 items-center justify-center rounded-md border bg-[var(--bg-surface)] text-[14px] font-medium transition-colors cursor-pointer ${
                isActive
                  ? 'border-[var(--accent)] ring-1 ring-[var(--accent)]/40'
                  : 'border-[var(--border-default)] hover:border-[var(--border-strong)] hover:bg-[var(--bg-hover)]'
              }`}
              style={{ color: c.value || 'var(--fg-primary)' }}
            >
              A
            </button>
          );
        })}
      </div>

      <CustomColorSection
        title="自定义字体颜色"
        customColors={textCustomColors}
        activeColor={activeTextColor}
        columns={8}
        swatchSize="lg"
        swatchShape="rounded"
        swatchVariant="text"
        showOpacity={false}
        showTopDivider={false}
        openUpward={false}
        isPickerOpen={openCustomPicker === 'text'}
        onPickerOpenChange={(open) => updateOpenCustomPicker(open ? 'text' : openCustomPicker === 'text' ? null : openCustomPicker)}
        onApplyColor={(color, closeMenu) => onPickTextColor(color, { closeMenu })}
        onCommitCustomColor={handleCommitTextCustomColor}
        onDeleteColor={handleDeleteTextCustomColor}
      />

      <div className="mb-2 mt-3 border-t border-[var(--border-subtle)] pt-2.5 text-[12px] font-medium text-[var(--fg-secondary)]">
        背景颜色
      </div>
      <div className="space-y-1.5">
        {BG_COLOR_ROWS.map((row, rowIdx) => (
          <div key={rowIdx} className="grid grid-cols-8 gap-1.5">
            {row.map((c) => {
              const isActive = normBg === c.value.toLowerCase();
              const isNone = !c.value;
              return (
                <button
                  key={c.label}
                  type="button"
                  title={`背景颜色：${c.label}`}
                  onClick={() => onPickBgColor(c.value, { closeMenu: true })}
                  className={`relative flex h-7 w-7 items-center justify-center rounded-md border transition-transform cursor-pointer hover:scale-[1.04] ${
                    isActive
                      ? 'border-[var(--accent)] ring-1 ring-[var(--accent)]/40'
                      : isNone
                      ? 'border-[var(--border-default)] bg-[var(--bg-surface)] hover:border-[var(--border-strong)]'
                      : 'border-transparent hover:border-[var(--border-strong)]'
                  }`}
                  style={isNone ? undefined : { backgroundColor: c.value }}
                >
                  {isNone && (
                    <svg viewBox="0 0 20 20" className="h-4 w-4 text-[var(--fg-muted)]" aria-hidden="true">
                      <line x1="3" y1="17" x2="17" y2="3" stroke="currentColor" strokeWidth="1.5" strokeLinecap="round" />
                    </svg>
                  )}
                </button>
              );
            })}
          </div>
        ))}
      </div>

      <CustomColorSection
        title="自定义背景颜色"
        customColors={bgCustomColors}
        activeColor={activeBgColor}
        columns={8}
        swatchSize="lg"
        swatchShape="rounded"
        swatchVariant="fill"
        showOpacity={false}
        showTopDivider={false}
        openUpward={true}
        isPickerOpen={openCustomPicker === 'bg'}
        onPickerOpenChange={(open) => updateOpenCustomPicker(open ? 'bg' : openCustomPicker === 'bg' ? null : openCustomPicker)}
        onApplyColor={(color, closeMenu) => onPickBgColor(color, { closeMenu })}
        onCommitCustomColor={handleCommitBgCustomColor}
        onDeleteColor={handleDeleteBgCustomColor}
      />

      <button
        type="button"
        onClick={() => {
          updateOpenCustomPicker(null);
          onReset();
        }}
        className="mt-3 flex h-8 w-full items-center justify-center rounded-lg border border-[var(--border-default)] bg-[var(--bg-surface)] text-[12.5px] font-medium text-[var(--fg-primary)] transition-colors hover:bg-[var(--bg-hover)] cursor-pointer"
      >
        恢复默认
      </button>
    </div>
  );
}

export const DOC_COVER_PRESETS: Array<{ label: string; value: string }> = [
  { label: '雾蓝晨光', value: 'linear-gradient(135deg, #dce8ff 0%, #eef2ff 50%, #f5f3ff 100%)' },
  { label: '暖杏云霞', value: 'linear-gradient(135deg, #fde6d2 0%, #fce7f3 52%, #f5f3ff 100%)' },
  { label: '青岚薄雾', value: 'linear-gradient(135deg, #d1fae5 0%, #e0f2fe 55%, #eef2ff 100%)' },
  { label: '深海静谧', value: 'linear-gradient(135deg, #1e3a5f 0%, #2b4c7e 50%, #3b66f5 100%)' },
  { label: '暮色石墨', value: 'linear-gradient(135deg, #1f242d 0%, #313846 55%, #475569 100%)' },
  { label: '琥珀晚照', value: 'linear-gradient(135deg, #f59e0b 0%, #f97316 55%, #fb7185 100%)' },
  { label: '素纸暖灰', value: '#ecebe6' },
  { label: '云母冷灰', value: '#e8ecf2' },
];
