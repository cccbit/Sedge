import React, { useEffect, useState } from 'react';
import {
  Group,
  Image as KonvaImage,
  Rect,
  Text as KonvaText,
} from 'react-konva';
import { extractAssetSubPathFromRef } from '@sedge/core';
import type { CanvasElement } from './types';
const MAX_IMAGE_CACHE_SIZE = 64;
const loadedImageCache = new Map<string, HTMLImageElement>();

function getCachedAssetImage(key: string): HTMLImageElement | null {
  const hit = loadedImageCache.get(key);
  if (!hit) return null;
  loadedImageCache.delete(key);
  loadedImageCache.set(key, hit);
  return hit;
}

function setCachedAssetImage(key: string, img: HTMLImageElement): void {
  if (loadedImageCache.has(key)) {
    loadedImageCache.delete(key);
  } else if (loadedImageCache.size >= MAX_IMAGE_CACHE_SIZE) {
    const oldest = loadedImageCache.keys().next().value;
    if (oldest !== undefined) loadedImageCache.delete(oldest);
  }
  loadedImageCache.set(key, img);
}

function useCanvasAssetImage(
  assetPath: string,
  resolveAssetUrl?: (assetSubPath: string) => Promise<string | null>
): { image: HTMLImageElement | null; failed: boolean } {
  const subPath = extractAssetSubPathFromRef(assetPath);
  const [image, setImage] = useState<HTMLImageElement | null>(() =>
    subPath ? getCachedAssetImage(subPath) : null
  );
  const [failed, setFailed] = useState(false);

  useEffect(() => {
    let active = true;
    if (!subPath || !resolveAssetUrl) {
      setImage(null);
      setFailed(!subPath);
      return;
    }
    const cached = getCachedAssetImage(subPath);
    if (cached) {
      setImage(cached);
      setFailed(false);
      return;
    }
    setImage(null);
    setFailed(false);
    void resolveAssetUrl(subPath)
      .then((url) => {
        if (!active) return;
        if (!url) {
          setFailed(true);
          return;
        }
        const img = new window.Image();
        img.crossOrigin = 'anonymous';
        img.onload = () => {
          setCachedAssetImage(subPath, img);
          if (active) {
            setImage(img);
            setFailed(false);
          }
        };
        img.onerror = () => {
          if (active) {
            setImage(null);
            setFailed(true);
          }
        };
        img.src = url;
      })
      .catch(() => {
        if (active) {
          setImage(null);
          setFailed(true);
        }
      });
    return () => {
      active = false;
    };
  }, [subPath, resolveAssetUrl]);

  return { image, failed };
}

interface CanvasImageNodeProps {
  element: Extract<CanvasElement, { type: 'image' }>;
  resolveAssetUrl?: (assetSubPath: string) => Promise<string | null>;
  isDark: boolean;
}

export const CanvasImageNode: React.FC<CanvasImageNodeProps> = React.memo(
  ({ element, resolveAssetUrl, isDark }) => {
    const { image: img, failed } = useCanvasAssetImage(element.assetPath, resolveAssetUrl);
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
    const placeholderText = failed
      ? element.fileName
        ? `图片加载失败：${element.fileName}`
        : '图片加载失败'
      : element.fileName
        ? `图片：${element.fileName}`
        : '正在加载附件图片…';
    return (
      <Group>
        <Rect
          width={element.width}
          height={element.height}
          fill={isDark ? '#1E293B' : '#F1F5F9'}
          stroke={failed ? '#EF4444' : isDark ? '#334155' : '#CBD5E1'}
          strokeWidth={1.5}
          cornerRadius={8}
          dash={[6, 4]}
        />
        <KonvaText
          text={placeholderText}
          width={element.width}
          height={element.height}
          align="center"
          verticalAlign="middle"
          fontSize={12}
          fill={failed ? '#EF4444' : isDark ? '#94A3B8' : '#64748B'}
        />
      </Group>
    );
  }
);
CanvasImageNode.displayName = 'CanvasImageNode';
