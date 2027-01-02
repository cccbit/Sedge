import React, { useEffect, useState } from 'react';
import { Group, Image as KonvaImage, Rect, Text as KonvaText } from 'react-konva';
import { useTranslation } from '@sedge/i18n';
import type { BoardMermaidElement } from './types';
import {
  getCachedMermaidRender,
  renderMermaidDiagram,
  type MermaidRenderResult,
} from './mermaidRenderer';

export interface BoardMermaidNodeProps {
  readonly element: BoardMermaidElement;
  readonly isDark: boolean;
  readonly fontFamily: string;
}

export const BoardMermaidNode: React.FC<BoardMermaidNodeProps> = React.memo(({
  element,
  isDark,
  fontFamily,
}) => {
  const { t } = useTranslation('board');
  const [rendered, setRendered] = useState<MermaidRenderResult | null>(() =>
    getCachedMermaidRender(element.code, element.styleMode, isDark, fontFamily)
  );
  const [errorMsg, setErrorMsg] = useState<string | null>(null);

  useEffect(() => {
    let cancelled = false;
    const cached = getCachedMermaidRender(element.code, element.styleMode, isDark, fontFamily);
    if (cached) {
      setRendered(cached);
      setErrorMsg(null);
      return;
    }
    setErrorMsg(null);
    void renderMermaidDiagram(element.code, element.styleMode, isDark, fontFamily)
      .then((res) => {
        if (!cancelled) {
          setRendered(res);
          setErrorMsg(null);
        }
      })
      .catch((err) => {
        if (!cancelled) {
          setRendered(null);
          setErrorMsg(err instanceof Error ? err.message : t('mermaid.renderFailed'));
        }
      });
    return () => {
      cancelled = true;
    };
  }, [element.code, element.styleMode, isDark, fontFamily]);

  if (rendered) {
    return (
      <Group>
        {/* 透明命中背景，确保图形内部空白区域也可顺畅点击、选中和拖拽 */}
        <Rect width={element.width} height={element.height} fill="rgba(0,0,0,0.001)" />
        <KonvaImage
          image={rendered.image}
          width={element.width}
          height={element.height}
          listening={false}
        />
      </Group>
    );
  }

  return (
    <Group>
      <Rect
        width={element.width}
        height={element.height}
        fill={isDark ? 'rgba(30, 41, 59, 0.72)' : 'rgba(248, 250, 252, 0.92)'}
        stroke={errorMsg ? '#EF4444' : isDark ? '#475569' : '#CBD5E1'}
        strokeWidth={1.25}
        dash={errorMsg ? undefined : [5, 4]}
        cornerRadius={8}
      />
      <KonvaText
        x={12}
        y={Math.max(12, element.height / 2 - 10)}
        width={Math.max(40, element.width - 24)}
        text={errorMsg ? t('mermaid.syntaxError', { error: errorMsg }) : t('mermaid.rendering')}
        fontSize={12}
        fontFamily={fontFamily}
        fill={errorMsg ? '#EF4444' : isDark ? '#94A3B8' : '#64748B'}
        align="center"
        wrap="word"
      />
    </Group>
  );
});
BoardMermaidNode.displayName = 'BoardMermaidNode';
