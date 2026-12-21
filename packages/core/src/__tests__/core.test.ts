import { describe, expect, it } from 'vitest';
import {
  BUILTIN_DOCUMENT_THEMES,
  computeAssetRelativePath,
  createCustomDocumentTheme,
  DataAccessGuard,
  documentThemeToCssVariables,
  extractSemanticDocumentView,
  resolveDocumentTheme,
  rewriteAssetLinksForMovedDocument,
  runSchemaMigration,
} from '../index';

describe('Sedge Core - 双轨文档主题三级继承', () => {
  it('遵循 单篇文档 > 工作空间默认 > 全局默认 继承优先级', () => {
    const customTheme = createCustomDocumentTheme({
      id: 'custom-night-ink',
      name: '静夜墨韵',
      baseTheme: BUILTIN_DOCUMENT_THEMES[0]!,
      colorMode: 'dark',
      layoutPatch: { baseFontSizePx: 17, contentMaxWidthPx: 800 },
    });

    const fromDoc = resolveDocumentTheme({
      documentThemeId: 'custom-night-ink',
      workspaceDefaultThemeId: 'craft-paper',
      globalDefaultThemeId: 'modern-clean',
      customThemes: [customTheme],
      resolvedAppColorScheme: 'light',
    });
    expect(fromDoc.source).toBe('document');
    expect(fromDoc.theme.id).toBe('custom-night-ink');
    expect(fromDoc.effectiveColorScheme).toBe('dark');
    expect(documentThemeToCssVariables(fromDoc)['--doc-font-size']).toBe('17px');

    const inheritedWorkspace = resolveDocumentTheme({
      documentThemeId: 'inherit',
      workspaceDefaultThemeId: 'craft-paper',
      globalDefaultThemeId: 'modern-clean',
      customThemes: [],
      resolvedAppColorScheme: 'light',
    });
    expect(inheritedWorkspace.source).toBe('workspace');
    expect(inheritedWorkspace.theme.id).toBe('craft-paper');
  });

  it('锁定浅色纸张主题在深色应用外壳下仍保持浅色纸张配色', () => {
    const resolved = resolveDocumentTheme({
      documentThemeId: 'editorial-serif',
      customThemes: [],
      resolvedAppColorScheme: 'dark',
    });
    expect(resolved.effectiveColorScheme).toBe('light');
    expect(resolved.activePalette.background).toBe('#f8f5ee');
  });
});

describe('Sedge Core - 相对路径与附件引用重算', () => {
  it('按目录深度准确计算 .assets/ 相对路径并在移动文档时自动重写', () => {
    expect(computeAssetRelativePath('架构思考.md', '2026-12/a.png')).toBe('../.assets/2026-12/a.png');
    expect(computeAssetRelativePath('项目/2026/架构思考.md', '2026-12/a.png')).toBe(
      '../../../.assets/2026-12/a.png'
    );

    const moved = rewriteAssetLinksForMovedDocument(
      '图示：![架构](../.assets/2026-12/a.png)',
      '架构思考.md',
      '项目/2026/架构思考.md'
    );
    expect(moved).toBe('图示：![架构](../../../.assets/2026-12/a.png)');
  });
});

describe('Sedge Core - Schema 版本迁移与向前兼容保护', () => {
  it('遇到未来未知高版本文件时进入只读保护模式', () => {
    const res = runSchemaMigration({ format: 'sedge-canvas', schemaVersion: 3 }, 1, []);
    expect(res.status).toBe('unsupported-future-version');
    expect(res.readOnly).toBe(true);
  });

  it('按迁移链顺序升级低版本数据', () => {
    const res = runSchemaMigration(
      { format: 'sedge-richtext', schemaVersion: 1 },
      2,
      [
        {
          fromVersion: 1,
          toVersion: 2,
          migrate: (p) => ({ ...p, schemaVersion: 2 }),
        },
      ]
    );
    expect(res.status).toBe('migrated');
    expect(res.readOnly).toBe(false);
    if (res.status === 'migrated') {
      expect(res.payload.schemaVersion).toBe(2);
    }
  });
});

describe('Sedge Core - 标准化 AI 访问安全网关与语义提取', () => {
  it('默认关闭且黑名单优先于白名单，同时严格隔离云端外传', () => {
    const guard = new DataAccessGuard();
    expect(guard.canAccessPath('工作/计划.md', 'local').allowed).toBe(false);

    guard.updatePolicy({
      enabled: true,
      accessMode: 'read-only',
      allowedPathPrefixes: ['工作'],
      deniedPathPrefixes: ['工作/私密'],
      allowExternalCloudTransmission: false,
    });

    expect(guard.canAccessPath('工作/计划.md', 'mcp').allowed).toBe(true);
    expect(guard.canAccessPath('工作/私密/薪资.md', 'mcp').allowed).toBe(false);
    expect(guard.canAccessPath('工作/计划.md', 'cloud-ai').allowed).toBe(false);
  });

  it('从画板独立 JSON 提取文本与有向连线关系三元组', () => {
    const canvasJson = JSON.stringify({
      format: 'sedge-canvas',
      schemaVersion: 1,
      title: '订单架构图',
      elements: {
        a: { id: 'a', type: 'shape', text: '提交订单' },
        b: { id: 'b', type: 'shape', text: '触发补货预警' },
        c: {
          id: 'c',
          type: 'connector',
          label: '库存不足',
          startBinding: { elementId: 'a' },
          endBinding: { elementId: 'b' },
        },
      },
    });
    const semantic = extractSemanticDocumentView('架构/订单.canvas.json', 'canvas', canvasJson);
    expect(semantic.relations).toEqual([
      { fromLabel: '提交订单', relationLabel: '库存不足', toLabel: '触发补货预警' },
    ]);
  });
});
