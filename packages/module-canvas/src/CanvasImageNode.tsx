import React, { useEffect, useState } from 'react';
import {
  Group,
  Image as KonvaImage,
  Rect,
  Text as KonvaText,
} from 'react-konva';
import { extractAssetSubPathFromRef } from '@sedge/core';
import type { CanvasElement } from './types';
function useCanvasAssetImage(
  assetPath: string,
  resolveAssetUrl?: (assetSubPath: string) => Promise<string | null>
): HTMLImageElement | null {
  const [image, setImage] = useState<HTMLImageElement | null>(null);

  useEffect(() => {
    let active = true;
    const subPath = extractAssetSubPathFromRef(assetPath);
    if (!subPath || !resolveAssetUrl) {
      setImage(null);
      return;
    }
    void resolveAssetUrl(subPath).then((url) => {
      if (!active || !url) return;
      const img = new window.Image();
      img.crossOrigin = 'anonymous';
      img.onload = () => {
        if (active) setImage(img);
      };
      img.src = url;
    });
    return () => {
      active = false;
    };
  }, [assetPath, resolveAssetUrl]);

  return image;
}

interface CanvasImageNodeProps {
  element: Extract<CanvasElement, { type: 'image' }>;
  resolveAssetUrl?: (assetSubPath: string) => Promise<string | null>;
  isDark: boolean;
}

export const CanvasImageNode: React.FC<CanvasImageNodeProps> = React.memo(
  ({ element, resolveAssetUrl, isDark }) => {
    const img = useCanvasAssetImage(element.assetPath, resolveAssetUrl);
    if (img) {
      return (
        <KonvaImage
          image={img}
          width={element.width}
          height={element.height}
          cornerRadius={8}
        />
      );
    }
    return (
      <Group>
        <Rect
          width={element.width}
          height={element.height}
          fill={isDark ? '#1E293B' : '#F1F5F9'}
          stroke={isDark ? '#334155' : '#CBD5E1'}
          strokeWidth={1.5}
          cornerRadius={8}
          dash={[6, 4]}
        />
        <KonvaText
          text={element.fileName ? `图片：${element.fileName}` : '正在加载附件图片…'}
          width={element.width}
          height={element.height}
          align="center"
          verticalAlign="middle"
          fontSize={12}
          fill={isDark ? '#94A3B8' : '#64748B'}
        />
      </Group>
    );
  }
);
CanvasImageNode.displayName = 'CanvasImageNode';
