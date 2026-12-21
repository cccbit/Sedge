import { describe, expect, it } from 'vitest';
import {
  JsonlDatabaseRepository,
  createEmptyDatabaseBundle,
  createUlid,
  extractDatabaseSemanticView,
  importCsvIntoDatabase,
  inferColumnsFromCsv,
  parseCsv,
  parseDatabaseBundle,
  serializeCsv,
  serializeDatabaseBundle,
} from '../index';

describe('module-database domain engine', () => {
  it('generates monotonic unique ULIDs', () => {
    const a = createUlid('rec');
    const b = createUlid('rec');
    expect(a).not.toBe(b);
    expect(a.startsWith('rec_')).toBe(true);
    expect(a < b).toBe(true);
  });

  it('preserves option references when renaming select option labels and supports filters/sorts/aggregations', () => {
    const bundle = createEmptyDatabaseBundle('研发任务追踪');
    const scoreColId = createUlid('col');
    bundle.schema.columns.push({
      id: scoreColId,
      name: '工时',
      type: 'number',
      aggregation: 'sum',
    });
    const titleColId = bundle.schema.columns[0]!.id;
    const statusColId = bundle.schema.columns[1]!.id;

    const repo = new JsonlDatabaseRepository(bundle);
    repo.mutateCell(bundle.records[0]!.id, scoreColId, 8);
    const { record: r2 } = repo.insertRecord({
      [titleColId]: '实现画板引擎',
      [statusColId]: 'st_doing',
      [scoreColId]: 16,
    });
    repo.insertRecord({
      [titleColId]: '实现思维导图',
      [statusColId]: 'st_done',
      [scoreColId]: 12,
    });

    // 重命名状态选项名称（st_doing: 进行中 -> 开发中），不破坏已有记录的 optionId 引用
    const updated = repo.renameSelectOption(statusColId, 'st_doing', '开发中');
    expect(updated.records.find((r) => r.id === r2.id)?.values[statusColId]).toBe('st_doing');

    // 多条件过滤与排序
    const filtered = repo.queryRecords({
      filters: [{ id: 'f1', columnId: scoreColId, operator: 'gt', value: '10' }],
      sorts: [{ columnId: scoreColId, direction: 'desc' }],
    });
    expect(filtered.totalCount).toBe(2);
    expect(filtered.records[0]?.values[scoreColId]).toBe(16);

    // 列底聚合
    expect(repo.computeColumnAggregation(scoreColId, repo.getBundle().records, 'sum')).toBe(
      '求和 36'
    );
    expect(repo.computeColumnAggregation(scoreColId, repo.getBundle().records, 'avg')).toBe(
      '均值 12'
    );
  });

  it('handles RFC 4180 CSV round-trip with quotes, commas, newlines, and automatic type inference', () => {
    const csvInput =
      '任务名,工时,是否完成,截止日期,状态\r\n' +
      '"重构,核心引擎",12,true,2026-12-25,进行中\r\n' +
      '"多行\n描述任务",8.5,false,2026-12-28,已完成\r\n' +
      '清理孤立附件,3,true,2026-12-30,进行中\r\n';

    const rows = parseCsv(csvInput);
    expect(rows).toHaveLength(4);
    expect(rows[1]?.[0]).toBe('重构,核心引擎');
    expect(rows[2]?.[0]).toBe('多行\n描述任务');

    const inferred = inferColumnsFromCsv(rows);
    expect(inferred[1]?.inferredType).toBe('number');
    expect(inferred[2]?.inferredType).toBe('checkbox');
    expect(inferred[3]?.inferredType).toBe('date');
    expect(inferred[4]?.inferredType).toBe('select');

    const base = createEmptyDatabaseBundle('CSV测试');
    const { bundle: imported, importedCount } = importCsvIntoDatabase(base, csvInput);
    expect(importedCount).toBe(3);

    const exported = serializeCsv(imported.schema.columns, imported.records);
    expect(exported).toContain('"重构,核心引擎"');
  });

  it('extracts semantic records with pagination and relation links, and enforces forward-compat read-only', () => {
    const bundle = createEmptyDatabaseBundle('知识库索引表');
    const relColId = createUlid('col');
    bundle.schema.columns.push({ id: relColId, name: '关联笔记', type: 'relation' });
    bundle.records[0]!.values[relColId] = ['架构/总体设计.md'];

    const semantic = extractDatabaseSemanticView(
      '数据/知识库索引表.table',
      serializeDatabaseBundle(bundle),
      '知识库索引表',
      { offset: 0, limit: 10 }
    );
    expect(semantic.links).toContain('架构/总体设计.md');
    expect(semantic.metadata.totalRecords).toBe(1);

    const future = parseDatabaseBundle(
      JSON.stringify({ schema: { schemaVersion: 7, title: 'v7表', columns: [], views: [] }, records: [] })
    );
    expect(future.readOnly).toBe(true);
  });

  it('neutralizes CSV formula injection while preserving numeric values and ignores empty cells in numeric aggregations', () => {
    const bundle = createEmptyDatabaseBundle('安全与聚合测试');
    const numColId = createUlid('col');
    bundle.schema.columns.push({ id: numColId, name: '金额', type: 'number', aggregation: 'avg' });
    const titleColId = bundle.schema.columns[0]!.id;

    const repo = new JsonlDatabaseRepository(bundle);
    repo.mutateCell(bundle.records[0]!.id, titleColId, '=HYPERLINK("http://evil","click")');
    repo.mutateCell(bundle.records[0]!.id, numColId, null);
    repo.insertRecord({ [titleColId]: '+cmd|\' /C calc\'!A0', [numColId]: -10 });
    repo.insertRecord({ [titleColId]: '正常条目', [numColId]: 30 });

    const csv = serializeCsv(repo.getBundle().schema.columns, repo.getBundle().records);
    expect(csv).toContain("'=HYPERLINK");
    expect(csv).toContain("'+cmd");
    expect(csv).toContain(',-10');

    // 空单元格不应被当作 0 拉低均值或成为最小值
    expect(repo.computeColumnAggregation(numColId, repo.getBundle().records, 'avg')).toBe('均值 10');
    expect(repo.computeColumnAggregation(numColId, repo.getBundle().records, 'min')).toBe('最小 -10');

    // 损坏 JSON 应进入只读保护模式
    const corrupted = parseDatabaseBundle('{invalid-json');
    expect(corrupted.readOnly).toBe(true);
  });
});
