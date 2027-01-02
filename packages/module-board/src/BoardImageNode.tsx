import React, { useEffect, useState } from 'react';
import {
  Group,
  Image as KonvaImage,
  Rect,
  Text as KonvaText,
} from 'react-konva';
import { extractAssetSubPathFromRef } from '@sedge/core';
import { useTranslation } from '@sedge/i18n';
import type { BoardElement } from './types';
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

function useBoardAssetImage(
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

interface BoardImageNodeProps {
  element: Extract<BoardElement, { type: 'image' }>;
  resolveAssetUrl?: (assetSubPath: string) => Promise<string | null>;
  isDark: boolean;
  onNaturalSizeLoaded?: (elementId: string, naturalWidth: number, naturalHeight: number) => void;
}

export const BoardImageNode: React.FC<BoardImageNodeProps> = React.memo(
  ({ element, resolveAssetUrl, isDark, onNaturalSizeLoaded }) => {
    const { t } = useTranslation('board');
    const { image: img, failed } = useBoardAssetImage(element.assetPath, resolveAssetUrl);

    useEffect(() => {
      if (!img || !onNaturalSizeLoaded) return;
      const nw = img.naturalWidth || img.width;
      const nh = img.naturalHeight || img.height;
      if (nw > 0 && nh > 0 && (element.naturalWidth !== nw || element.naturalHeight !== nh)) {
        onNaturalSizeLoaded(element.id, nw, nh);
      }
    }, [img, element.id, element.naturalWidth, element.naturalHeight, onNaturalSizeLoaded]);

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
        ? t('notices.imageLoadFailedWithName', { name: element.fileName })
        : t('notices.imageLoadFailed')
      : element.fileName
        ? t('notices.imageLabel', { name: element.fileName })
        : t('notices.loadingAttachmentImage');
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
BoardImageNode.displayName = 'BoardImageNode';
