import { describe, expect, it } from 'vitest';
import { clampSplitRatio, computeFitPreviewZoom } from '../MermaidEditorModal';

describe('computeFitPreviewZoom', () => {
  it('内容小于可用窗口时保持 100%', () => {
    expect(computeFitPreviewZoom(500, 560, 300, 260)).toBe(1);
  });

  it('纵向流程图超出窗口高度时按高度自动缩小并向下取整防止裁切', () => {
    // availW = 500 - 48 = 452, availH = 560 - 96 = 464
    // 464 / 660 = 0.7030... -> 0.7
    expect(computeFitPreviewZoom(500, 560, 330, 660)).toBe(0.7);
  });

  it('横向宽图超出窗口宽度时按宽度自动缩小', () => {
    // availW = 500 - 48 = 452, availH = 560 - 96 = 464
    // 452 / 900 = 0.5022... -> 0.5
    expect(computeFitPreviewZoom(500, 560, 900, 300)).toBe(0.5);
  });

  it('超大图表最低限制为 10%，且窗口变小时比例随之缩小', () => {
    const largerWindow = computeFitPreviewZoom(600, 600, 1200, 1200);
    const smallerWindow = computeFitPreviewZoom(400, 400, 1200, 1200);
    expect(smallerWindow).toBeLessThan(largerWindow);
    expect(computeFitPreviewZoom(400, 400, 10000, 10000)).toBe(0.1);
  });

  it('无效尺寸时兜底返回 1', () => {
    expect(computeFitPreviewZoom(0, 500, 300, 300)).toBe(1);
    expect(computeFitPreviewZoom(500, 500, 0, 300)).toBe(1);
  });
});

describe('clampSplitRatio', () => {
  it('正常范围内保留比例并限制在 25%~75% 之间', () => {
    expect(clampSplitRatio(0.5)).toBe(0.5);
    expect(clampSplitRatio(0.1)).toBe(0.25);
    expect(clampSplitRatio(0.9)).toBe(0.75);
  });

  it('非法数值时回退默认比例', () => {
    expect(clampSplitRatio(Number.NaN)).toBe(0.535);
    expect(clampSplitRatio(Number.POSITIVE_INFINITY)).toBe(0.535);
  });
});
