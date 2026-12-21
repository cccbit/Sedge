import { useEffect, useRef, useState } from 'react';

export interface MobileViewportMetrics {
  readonly viewportHeight: number;
  readonly offsetTop: number;
  readonly keyboardHeight: number;
  readonly keyboardOpen: boolean;
}

/**
 * 监听移动端 visualViewport / window.resize 变化，实时计算虚拟软键盘高度，
 * 兼容 iOS Safari（offsetTop 偏移）与 Android Chrome（window.innerHeight 同步收缩）。
 */
export function useVisualViewportKeyboard(): MobileViewportMetrics {
  const [metrics, setMetrics] = useState<MobileViewportMetrics>(() => ({
    viewportHeight: typeof window !== 'undefined' ? window.innerHeight : 800,
    offsetTop: 0,
    keyboardHeight: 0,
    keyboardOpen: false,
  }));
  const baselineHeightRef = useRef(typeof window !== 'undefined' ? window.innerHeight : 800);
  const lastWidthRef = useRef(typeof window !== 'undefined' ? window.innerWidth : 390);

  useEffect(() => {
    if (typeof window === 'undefined') return;
    const vv = window.visualViewport;

    const update = () => {
      const currentWidth = vv ? Math.round(vv.width) : window.innerWidth;
      const currentHeight = vv ? Math.round(vv.height) : window.innerHeight;
      const currentOffsetTop = vv ? Math.round(vv.offsetTop) : 0;

      // 横竖屏切换时重置基线高度
      if (Math.abs(currentWidth - lastWidthRef.current) > 40) {
        lastWidthRef.current = currentWidth;
        baselineHeightRef.current = Math.max(window.innerHeight, currentHeight);
      } else if (currentHeight > baselineHeightRef.current) {
        baselineHeightRef.current = currentHeight;
      }

      const layoutBaseline = Math.max(window.innerHeight, baselineHeightRef.current);
      const kbHeight = Math.max(0, Math.round(layoutBaseline - currentHeight - currentOffsetTop));
      setMetrics({
        viewportHeight: currentHeight,
        offsetTop: currentOffsetTop,
        keyboardHeight: kbHeight,
        keyboardOpen: kbHeight > 100,
      });
    };

    update();
    vv?.addEventListener('resize', update);
    vv?.addEventListener('scroll', update);
    window.addEventListener('resize', update);
    return () => {
      vv?.removeEventListener('resize', update);
      vv?.removeEventListener('scroll', update);
      window.removeEventListener('resize', update);
    };
  }, []);

  return metrics;
}

/**
 * 在不破坏光标选区的前提下向文本区插入 Markdown 触控格式片段
 */
export function applyMobileFormatAction(
  text: string,
  selectionStart: number,
  selectionEnd: number,
  action: 'h1' | 'h2' | 'bold' | 'bullet' | 'checkbox' | 'code'
): { nextText: string; nextCursor: number } {
  const before = text.slice(0, selectionStart);
  const selected = text.slice(selectionStart, selectionEnd);
  const after = text.slice(selectionEnd);

  if (action === 'bold') {
    const wrapped = `**${selected || '粗体'}**`;
    return {
      nextText: `${before}${wrapped}${after}`,
      nextCursor: selectionStart + wrapped.length,
    };
  }
  if (action === 'code') {
    const wrapped = `\`${selected || 'code'}\``;
    return {
      nextText: `${before}${wrapped}${after}`,
      nextCursor: selectionStart + wrapped.length,
    };
  }

  const prefixMap = {
    h1: '# ',
    h2: '## ',
    bullet: '- ',
    checkbox: '- [ ] ',
  } as const;

  const prefix = prefixMap[action];
  const needsNewline = before.length > 0 && !before.endsWith('\n');
  const insert = `${needsNewline ? '\n' : ''}${prefix}${selected}`;
  return {
    nextText: `${before}${insert}${after}`,
    nextCursor: selectionStart + insert.length,
  };
}
