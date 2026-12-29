import { describe, expect, it } from 'vitest';
import {
  buildFormatPaintPatch,
  extractBoardElementStyle,
  isFormatPaintableElement,
} from '../format-painter';
import type {
  BoardConnectorElement,
  BoardImageElement,
  BoardMermaidElement,
  BoardPathElement,
  BoardSectionElement,
  BoardShapeElement,
  BoardStickyElement,
  BoardTableElement,
  BoardTextElement,
} from '../types';

const baseShape: BoardShapeElement = {
  id: 's1',
  type: 'shape',
  shape: 'rect',
  x: 10,
  y: 20,
  width: 160,
  height: 80,
  zIndex: 1,
  text: '源图形',
  fill: '#EBF3FF',
  stroke: '#4C84FF',
  strokeWidth: 2,
  dash: [6, 4],
  color: '#1F2937',
  fontSize: 16,
  fontWeight: 'bold',
  italic: true,
  underline: true,
  align: 'left',
  backgroundColor: '#FEF3C7',
};

describe('format-painter', () => {
  it('正确识别支持与不支持格式刷的元素类型', () => {
    const img: BoardImageElement = {
      id: 'img1',
      type: 'image',
      x: 0,
      y: 0,
      width: 100,
      height: 100,
      zIndex: 1,
      assetPath: 'assets/a.png',
    };
    expect(isFormatPaintableElement(baseShape)).toBe(true);
    expect(isFormatPaintableElement(img)).toBe(false);
    expect(extractBoardElementStyle(img)).toBeNull();
  });

  it('同类型形状互刷只同步样式，不修改目标几何形状、坐标和文本内容', () => {
    const style = extractBoardElementStyle(baseShape)!;
    const target: BoardShapeElement = {
      id: 's2',
      type: 'shape',
      shape: 'diamond',
      x: 300,
      y: 400,
      width: 120,
      height: 120,
      zIndex: 2,
      text: '目标菱形',
      fill: '#FFFFFF',
      stroke: '#000000',
      strokeWidth: 1,
      color: '#000000',
      fontSize: 14,
    };

    const patch = buildFormatPaintPatch(target, style) as Partial<BoardShapeElement>;
    expect(patch).toMatchObject({
      fill: '#EBF3FF',
      stroke: '#4C84FF',
      strokeWidth: 2,
      dash: [6, 4],
      color: '#1F2937',
      fontSize: 16,
      fontWeight: 'bold',
      italic: true,
      underline: true,
      align: 'left',
      backgroundColor: '#FEF3C7',
    });
    expect(patch).not.toHaveProperty('shape');
    expect(patch).not.toHaveProperty('text');
    expect(patch).not.toHaveProperty('x');
    expect(patch).not.toHaveProperty('width');
  });

  it('实线源刷到虚线目标时，能正确清除虚线恢复为实线', () => {
    const solidShape: BoardShapeElement = { ...baseShape, dash: undefined };
    const style = extractBoardElementStyle(solidShape)!;
    const dashedTarget: BoardShapeElement = { ...baseShape, id: 's3', dash: [8, 4] };

    const patch = buildFormatPaintPatch(dashedTarget, style) as Partial<BoardShapeElement>;
    expect('dash' in patch).toBe(true);
    expect(patch.dash).toBeUndefined();
  });

  it('支持跨类型智能兼容（形状 -> 便签 / 文本 / 分区 / 连线）', () => {
    const style = extractBoardElementStyle(baseShape)!;

    const sticky: BoardStickyElement = {
      id: 'st1',
      type: 'sticky',
      x: 0,
      y: 0,
      width: 180,
      height: 180,
      zIndex: 2,
      text: '便签',
      fill: '#FEF3C7',
      color: '#000000',
      fontSize: 14,
    };
    const stickyPatch = buildFormatPaintPatch(sticky, style) as Partial<BoardStickyElement>;
    expect(stickyPatch.fill).toBe('#EBF3FF');
    expect(stickyPatch.fontSize).toBe(16);
    expect(stickyPatch.fontWeight).toBe('bold');
    expect(stickyPatch).not.toHaveProperty('stroke');

    const textEl: BoardTextElement = {
      id: 't1',
      type: 'text',
      x: 0,
      y: 0,
      width: 120,
      height: 30,
      zIndex: 3,
      text: '文本',
      color: '#111111',
      fontSize: 14,
      fontWeight: 'normal',
      align: 'center',
    };
    const textPatch = buildFormatPaintPatch(textEl, style) as Partial<BoardTextElement>;
    expect(textPatch.color).toBe('#1F2937');
    expect(textPatch.fontSize).toBe(16);
    expect(textPatch.italic).toBe(true);
    expect(textPatch).not.toHaveProperty('fill');

    const section: BoardSectionElement = {
      id: 'sec1',
      type: 'section',
      x: 0,
      y: 0,
      width: 400,
      height: 300,
      zIndex: 0,
      title: '分区',
      fill: '#F8FAFC',
      stroke: '#CBD5E1',
    };
    const sectionPatch = buildFormatPaintPatch(section, style) as Partial<BoardSectionElement>;
    expect(sectionPatch).toEqual({
      fill: '#EBF3FF',
      stroke: '#4C84FF',
      strokeWidth: 2,
      dash: [6, 4],
    });

    const connector: BoardConnectorElement = {
      id: 'c1',
      type: 'connector',
      x: 0,
      y: 0,
      width: 100,
      height: 100,
      zIndex: 4,
      routing: 'straight',
      stroke: '#94A3B8',
      strokeWidth: 1.5,
      startArrow: 'none',
      endArrow: 'arrow',
      startPoint: { x: 0, y: 0 },
      endPoint: { x: 100, y: 100 },
    };
    const connPatch = buildFormatPaintPatch(connector, style) as Partial<BoardConnectorElement>;
    expect(connPatch.stroke).toBe('#4C84FF');
    expect(connPatch.strokeWidth).toBe(2);
    expect(connPatch.dash).toEqual([6, 4]);
    expect(connPatch.labelColor).toBe('#1F2937');
    expect(connPatch.labelFontSize).toBe(16);
    expect(connPatch).not.toHaveProperty('routing');
  });

  it('连线互刷保留端点与绑定关系，仅同步线型、箭头和标签样式', () => {
    const srcConn: BoardConnectorElement = {
      id: 'c1',
      type: 'connector',
      x: 0,
      y: 0,
      width: 100,
      height: 100,
      zIndex: 1,
      routing: 'curve',
      stroke: '#EF4444',
      strokeWidth: 3,
      dash: [4, 4],
      startArrow: 'circle',
      endArrow: 'diamond',
      startPoint: { x: 0, y: 0 },
      endPoint: { x: 100, y: 100 },
      labelColor: '#DC2626',
      labelFontSize: 13,
      labelOrientation: 'aligned',
    };
    const dstConn: BoardConnectorElement = {
      ...srcConn,
      id: 'c2',
      routing: 'orthogonal',
      stroke: '#000',
      strokeWidth: 1,
      dash: undefined,
      startArrow: 'none',
      endArrow: 'arrow',
      startPoint: { x: 50, y: 50 },
      endPoint: { x: 250, y: 250 },
    };
    const patch = buildFormatPaintPatch(dstConn, extractBoardElementStyle(srcConn)!) as Partial<BoardConnectorElement>;
    expect(patch).toMatchObject({
      routing: 'curve',
      stroke: '#EF4444',
      strokeWidth: 3,
      dash: [4, 4],
      startArrow: 'circle',
      endArrow: 'diamond',
      labelOrientation: 'aligned',
      labelColor: '#DC2626',
      labelFontSize: 13,
    });
    expect(patch).not.toHaveProperty('startPoint');
    expect(patch).not.toHaveProperty('endPoint');
  });

  it('自动跳过锁定元素，且不兼容类型返回 null', () => {
    const style = extractBoardElementStyle(baseShape)!;
    const lockedTarget: BoardShapeElement = { ...baseShape, id: 's-locked', locked: true };
    expect(buildFormatPaintPatch(lockedTarget, style)).toBeNull();

    const mermaid: BoardMermaidElement = {
      id: 'm1',
      type: 'mermaid',
      x: 0,
      y: 0,
      width: 200,
      height: 200,
      zIndex: 1,
      code: 'flowchart TD\nA-->B',
      styleMode: 'classic',
    };
    const mermaidStyle = extractBoardElementStyle(mermaid)!;
    expect(buildFormatPaintPatch(baseShape, mermaidStyle)).toBeNull();
    expect(
      buildFormatPaintPatch({ ...mermaid, id: 'm2', styleMode: 'board' }, mermaidStyle)
    ).toEqual({ styleMode: 'classic' });
  });

  it('支持路径和表格样式同步', () => {
    const pathEl: BoardPathElement = {
      id: 'p1',
      type: 'path',
      x: 0,
      y: 0,
      width: 50,
      height: 50,
      zIndex: 1,
      points: [0, 0, 50, 50],
      stroke: '#10B981',
      strokeWidth: 5,
      opacity: 0.5,
      mode: 'highlighter',
    };
    const pathPatch = buildFormatPaintPatch(
      { ...pathEl, id: 'p2', stroke: '#000', strokeWidth: 2, opacity: 1 },
      extractBoardElementStyle(pathEl)!
    );
    expect(pathPatch).toEqual({ stroke: '#10B981', strokeWidth: 5, opacity: 0.5 });

    const tableEl: BoardTableElement = {
      id: 'tb1',
      type: 'table',
      x: 0,
      y: 0,
      width: 200,
      height: 100,
      zIndex: 1,
      colWidths: [100, 100],
      rowHeights: [50, 50],
      cells: [[{ text: 'a' }, { text: 'b' }]],
      borderColor: '#6366F1',
      borderWidth: 2,
      borderDash: [3, 3],
      fill: '#EEF2FF',
      color: '#312E81',
      fontSize: 15,
    };
    const tablePatch = buildFormatPaintPatch(
      { ...tableEl, id: 'tb2', borderColor: '#ccc', borderWidth: 1, fill: '#fff', color: '#000', fontSize: 12 },
      extractBoardElementStyle(tableEl)!
    );
    expect(tablePatch).toEqual({
      borderColor: '#6366F1',
      borderWidth: 2,
      borderDash: [3, 3],
      fill: '#EEF2FF',
      color: '#312E81',
      fontSize: 15,
    });
  });
});
