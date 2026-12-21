import React, { useState } from 'react';
import { Check, Palette, Plus, Trash2 } from 'lucide-react';
import type {
  DocumentThemeColorMode,
  DocumentThemeDefinition,
  ResolvedDocumentTheme,
} from '@sedge/shared-types';
import { createCustomDocumentTheme } from '@sedge/core';
import { cn } from '../primitives/cn';
import { Button } from '../primitives/Button';
import { Badge, Input } from '../primitives/Input';

export interface DocumentThemePanelProps {
  readonly allThemes: DocumentThemeDefinition[];
  readonly resolved: ResolvedDocumentTheme;
  readonly documentThemeOverrideId: string | 'inherit';
  readonly workspaceDefaultThemeId: string;
  readonly supportsDocumentTheme: boolean;
  readonly onSetDocumentTheme: (themeId: string | 'inherit') => void;
  readonly onSetWorkspaceDefaultTheme: (themeId: string) => void;
  readonly onSaveCustomTheme: (theme: DocumentThemeDefinition) => void;
  readonly onDeleteCustomTheme: (themeId: string) => void;
}

export function DocumentThemePanel({
  allThemes,
  resolved,
  documentThemeOverrideId,
  workspaceDefaultThemeId,
  supportsDocumentTheme,
  onSetDocumentTheme,
  onSetWorkspaceDefaultTheme,
  onSaveCustomTheme,
  onDeleteCustomTheme,
}: DocumentThemePanelProps) {
  const [creating, setCreating] = useState(false);
  const [customName, setCustomName] = useState('我的阅读主题');
  const [fontSize, setFontSize] = useState(resolved.theme.layout.baseFontSizePx);
  const [lineHeight, setLineHeight] = useState(resolved.theme.layout.lineHeight);
  const [maxWidth, setMaxWidth] = useState(resolved.theme.layout.contentMaxWidthPx);
  const [colorMode, setColorMode] = useState<DocumentThemeColorMode>(resolved.theme.colorMode);
  const [quoteStyle, setQuoteStyle] = useState<'bar' | 'card' | 'minimal'>(
    resolved.theme.layout.quoteStyle
  );
  const [paperBg, setPaperBg] = useState(resolved.theme.light.background);
  const [paperText, setPaperText] = useState(resolved.theme.light.textPrimary);

  if (!supportsDocumentTheme) {
    return (
      <div className="rounded-lg border border-[var(--border-subtle)] bg-[var(--bg-app)] p-3 text-xs leading-relaxed text-[var(--fg-secondary)]">
        <div className="mb-1 font-medium text-[var(--fg-primary)]">独立模块视觉配置</div>
        画板、思维导图与数据库表格保留各自专属的画布与视图视觉配置，不强制套用文档排版主题。
      </div>
    );
  }

  const sourceLabel =
    resolved.source === 'document'
      ? '单篇文档独立主题'
      : resolved.source === 'workspace'
        ? '继承自工作空间默认'
        : '继承自全局默认';

  const handleSaveCustom = () => {
    const id = `custom-${Date.now().toString(36)}`;
    const next = createCustomDocumentTheme({
      id,
      name: customName,
      baseTheme: resolved.theme,
      colorMode,
      layoutPatch: {
        baseFontSizePx: fontSize,
        lineHeight,
        contentMaxWidthPx: maxWidth,
        quoteStyle,
      },
      lightPatch: {
        background: paperBg,
        textPrimary: paperText,
      },
    });
    onSaveCustomTheme(next);
    onSetDocumentTheme(next.id);
    setCreating(false);
  };

  return (
    <div className="space-y-4 text-xs">
      {/* 继承状态说明 */}
      <div className="rounded-lg border border-[var(--border-subtle)] bg-[var(--bg-app)] p-2.5">
        <div className="flex items-center justify-between gap-2">
          <span className="font-medium text-[var(--fg-primary)]">当前生效排版</span>
          <Badge tone="accent">{sourceLabel}</Badge>
        </div>
        <p className="mt-1.5 text-[11px] leading-relaxed text-[var(--fg-muted)]">
          文档主题仅控制正文内容区域，不影响软件外壳；配置保存在{' '}
          <code className="rounded bg-[var(--bg-muted)] px-1">.sedge/config/doc-meta.json</code>
          ，切换主题绝不修改你的原始文件。
        </p>
      </div>

      {/* 继承选项 */}
      <div className="flex items-center justify-between">
        <span className="font-medium text-[var(--fg-secondary)]">单篇文档主题覆盖</span>
        {documentThemeOverrideId !== 'inherit' && (
          <button
            type="button"
            onClick={() => onSetDocumentTheme('inherit')}
            className="text-[11px] text-[var(--accent)] hover:underline cursor-pointer"
          >
            恢复继承默认
          </button>
        )}
      </div>

      {/* 主题卡片列表 */}
      <div className="space-y-1.5">
        {allThemes.map((theme) => {
          const isCurrent = resolved.theme.id === theme.id;
          const isWorkspaceDefault = workspaceDefaultThemeId === theme.id;
          return (
            <div
              key={theme.id}
              onClick={() => onSetDocumentTheme(theme.id)}
              className={cn(
                'group cursor-pointer rounded-lg border p-2.5 transition-all',
                isCurrent
                  ? 'border-[var(--accent)] bg-[var(--accent-soft)]/45'
                  : 'border-[var(--border-subtle)] bg-[var(--bg-surface)] hover:border-[var(--border-default)]'
              )}
            >
              <div className="flex items-center justify-between gap-2">
                <div className="flex items-center gap-2">
                  {/* 纸张微缩色块预览 */}
                  <span
                    className="flex h-5 w-5 items-center justify-center rounded border border-black/10 text-[10px] font-bold shadow-xs"
                    style={{
                      backgroundColor: theme.light.background,
                      color: theme.light.textPrimary,
                      fontFamily: theme.layout.fontHeading,
                    }}
                  >
                    文
                  </span>
                  <span className="font-medium text-[var(--fg-primary)]">{theme.name}</span>
                  {isWorkspaceDefault && <Badge>空间默认</Badge>}
                </div>

                <div className="flex items-center gap-1">
                  {!theme.isBuiltin && (
                    <button
                      type="button"
                      title="删除自定义主题"
                      onClick={(e) => {
                        e.stopPropagation();
                        onDeleteCustomTheme(theme.id);
                      }}
                      className="rounded p-1 text-[var(--fg-muted)] hover:bg-[var(--danger-soft)] hover:text-[var(--danger)] cursor-pointer"
                    >
                      <Trash2 className="h-3 w-3" />
                    </button>
                  )}
                  {isCurrent && <Check className="h-3.5 w-3.5 text-[var(--accent)]" />}
                </div>
              </div>

              <p className="mt-1 line-clamp-2 text-[11px] leading-relaxed text-[var(--fg-muted)]">
                {theme.description}
              </p>

              <div className="mt-2 flex items-center justify-between text-[10.5px] text-[var(--fg-muted)]">
                <span>
                  {theme.layout.baseFontSizePx}px · 行高 {theme.layout.lineHeight} · 版心{' '}
                  {theme.layout.contentMaxWidthPx}px
                </span>
                {!isWorkspaceDefault && (
                  <button
                    type="button"
                    onClick={(e) => {
                      e.stopPropagation();
                      onSetWorkspaceDefaultTheme(theme.id);
                    }}
                    className="opacity-0 text-[var(--accent)] hover:underline group-hover:opacity-100 cursor-pointer"
                  >
                    设为空间默认
                  </button>
                )}
              </div>
            </div>
          );
        })}
      </div>

      {/* 自定义文档主题创建器 */}
      {!creating ? (
        <Button
          variant="secondary"
          size="sm"
          className="w-full"
          onClick={() => {
            setFontSize(resolved.theme.layout.baseFontSizePx);
            setLineHeight(resolved.theme.layout.lineHeight);
            setMaxWidth(resolved.theme.layout.contentMaxWidthPx);
            setColorMode(resolved.theme.colorMode);
            setQuoteStyle(resolved.theme.layout.quoteStyle);
            setPaperBg(resolved.theme.light.background);
            setPaperText(resolved.theme.light.textPrimary);
            setCreating(true);
          }}
        >
          <Plus className="h-3.5 w-3.5" />
          基于当前配置创建自定义主题
        </Button>
      ) : (
        <div className="space-y-3 rounded-lg border border-[var(--border-default)] bg-[var(--bg-surface)] p-3">
          <div className="flex items-center gap-1.5 font-medium text-[var(--fg-primary)]">
            <Palette className="h-3.5 w-3.5 text-[var(--accent)]" />
            自定义文档主题（存至 .sedge/config/themes/）
          </div>

          <div className="space-y-1">
            <label className="text-[11px] text-[var(--fg-secondary)]">主题名称</label>
            <Input
              value={customName}
              onChange={(e) => setCustomName(e.target.value)}
              placeholder="输入自定义主题名称"
            />
          </div>

          <div className="grid grid-cols-2 gap-2">
            <div className="space-y-1">
              <label className="text-[11px] text-[var(--fg-secondary)]">
                基准字号 ({fontSize}px)
              </label>
              <input
                type="range"
                min={13}
                max={20}
                step={0.5}
                value={fontSize}
                onChange={(e) => setFontSize(Number(e.target.value))}
                className="w-full"
              />
            </div>
            <div className="space-y-1">
              <label className="text-[11px] text-[var(--fg-secondary)]">
                行高 ({lineHeight})
              </label>
              <input
                type="range"
                min={1.4}
                max={2.1}
                step={0.05}
                value={lineHeight}
                onChange={(e) => setLineHeight(Number(e.target.value))}
                className="w-full"
              />
            </div>
          </div>

          <div className="space-y-1">
            <label className="text-[11px] text-[var(--fg-secondary)]">
              版心宽度 ({maxWidth}px)
            </label>
            <input
              type="range"
              min={600}
              max={1080}
              step={20}
              value={maxWidth}
              onChange={(e) => setMaxWidth(Number(e.target.value))}
              className="w-full"
            />
          </div>

          <div className="space-y-1">
            <label className="text-[11px] text-[var(--fg-secondary)]">明暗色彩策略</label>
            <div className="grid grid-cols-3 gap-1">
              {(
                [
                  ['follow-app', '跟随外壳'],
                  ['light', '锁定浅色纸'],
                  ['dark', '锁定深色'],
                ] as const
              ).map(([mode, label]) => (
                <button
                  key={mode}
                  type="button"
                  onClick={() => setColorMode(mode)}
                  className={cn(
                    'rounded-md border px-1.5 py-1 text-[11px] cursor-pointer',
                    colorMode === mode
                      ? 'border-[var(--accent)] bg-[var(--accent-soft)] text-[var(--accent)] font-medium'
                      : 'border-[var(--border-subtle)] text-[var(--fg-secondary)]'
                  )}
                >
                  {label}
                </button>
              ))}
            </div>
          </div>

          <div className="space-y-1">
            <label className="text-[11px] text-[var(--fg-secondary)]">引用块样式</label>
            <div className="grid grid-cols-3 gap-1">
              {(
                [
                  ['bar', '经典竖线'],
                  ['card', '卡片框'],
                  ['minimal', '极简斜体'],
                ] as const
              ).map(([style, label]) => (
                <button
                  key={style}
                  type="button"
                  onClick={() => setQuoteStyle(style)}
                  className={cn(
                    'rounded-md border px-1.5 py-1 text-[11px] cursor-pointer',
                    quoteStyle === style
                      ? 'border-[var(--accent)] bg-[var(--accent-soft)] text-[var(--accent)] font-medium'
                      : 'border-[var(--border-subtle)] text-[var(--fg-secondary)]'
                  )}
                >
                  {label}
                </button>
              ))}
            </div>
          </div>

          <div className="grid grid-cols-2 gap-2">
            <label className="flex items-center justify-between rounded border border-[var(--border-subtle)] px-2 py-1">
              <span className="text-[11px] text-[var(--fg-secondary)]">浅色纸底</span>
              <input
                type="color"
                value={paperBg}
                onChange={(e) => setPaperBg(e.target.value)}
                className="h-5 w-6 cursor-pointer border-0 bg-transparent"
              />
            </label>
            <label className="flex items-center justify-between rounded border border-[var(--border-subtle)] px-2 py-1">
              <span className="text-[11px] text-[var(--fg-secondary)]">正文文字</span>
              <input
                type="color"
                value={paperText}
                onChange={(e) => setPaperText(e.target.value)}
                className="h-5 w-6 cursor-pointer border-0 bg-transparent"
              />
            </label>
          </div>

          <div className="flex justify-end gap-1.5 pt-1">
            <Button variant="ghost" size="xs" onClick={() => setCreating(false)}>
              取消
            </Button>
            <Button variant="primary" size="xs" onClick={handleSaveCustom}>
              保存并应用
            </Button>
          </div>
        </div>
      )}
    </div>
  );
}
