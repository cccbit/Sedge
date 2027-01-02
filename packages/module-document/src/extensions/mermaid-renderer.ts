import DOMPurify from 'dompurify';

const DEFAULT_UI_FONT =
  '"PingFang SC", "Microsoft YaHei", "Segoe UI", system-ui, -apple-system, sans-serif';

const MAX_CACHE_SIZE = 48;

const svgCache = new Map<string, string>();
const inflightMap = new Map<string, Promise<string>>();

/** 串行队列，避免多块并发调用 mermaid.initialize() 导致全局主题串色 */
let serialQueue: Promise<unknown> = Promise.resolve();
let renderSeq = 1;

const HORIZONTAL_FLOW_RE = /^(\s*(?:flowchart|graph)\s+)(LR|RL)\b/im;
const HORIZONTAL_DIR_RE = /^(\s*direction\s+)(LR|RL)\b/gim;

/** 检测源码中是否声明了横向布局（LR / RL） */
export function hasHorizontalMermaidDirection(code: string): boolean {
  HORIZONTAL_DIR_RE.lastIndex = 0;
  return HORIZONTAL_FLOW_RE.test(code) || HORIZONTAL_DIR_RE.test(code);
}

/**
 * 仅在渲染阶段将横向布局（LR/RL）适配为纵向（TD/TB），
 * 避免在窄列文档中被拉得很长；不修改用户原始代码。
 */
function adaptMermaidDirectionForDocument(code: string, adaptVertical: boolean): string {
  if (!adaptVertical) return code;
  let next = code.replace(HORIZONTAL_FLOW_RE, '$1TD');
  next = next.replace(HORIZONTAL_DIR_RE, '$1TB');
  return next;
}

let cachedUiFontFamily: string | null = null;
let uiFontListenerBound = false;
let lastMermaidInitKey: string | null = null;

function resolveUiFontFamily(): string {
  if (typeof window === 'undefined' || typeof document === 'undefined') {
    return DEFAULT_UI_FONT;
  }
  if (!uiFontListenerBound) {
    uiFontListenerBound = true;
    const invalidate = () => {
      cachedUiFontFamily = null;
    };
    window.addEventListener('sedge:doc-appearance-changed', invalidate);
    window.addEventListener('storage', invalidate);
  }
  if (cachedUiFontFamily !== null) {
    return cachedUiFontFamily;
  }
  const computed = getComputedStyle(document.documentElement)
    .getPropertyValue('--font-ui')
    .trim();
  cachedUiFontFamily = computed || DEFAULT_UI_FONT;
  return cachedUiFontFamily;
}

function getCacheKey(
  code: string,
  isDark: boolean,
  adaptVertical: boolean,
  fontFamily: string
): string {
  return `${isDark ? '1' : '0'}|${adaptVertical ? 'v' : 'o'}|${fontFamily}|${code}`;
}

function readCache(key: string): string | null {
  const hit = svgCache.get(key);
  if (hit === undefined) return null;
  svgCache.delete(key);
  svgCache.set(key, hit);
  return hit;
}

function writeCache(key: string, svg: string): void {
  if (svgCache.has(key)) {
    svgCache.delete(key);
  } else if (svgCache.size >= MAX_CACHE_SIZE) {
    const oldestKey = svgCache.keys().next().value;
    if (oldestKey !== undefined) {
      svgCache.delete(oldestKey);
    }
  }
  svgCache.set(key, svg);
}

export function getCachedDocumentMermaidSvg(
  code: string,
  isDark: boolean,
  adaptVertical = true
): string | null {
  const trimmed = code.trim();
  if (!trimmed) return null;
  return readCache(getCacheKey(trimmed, isDark, adaptVertical, resolveUiFontFamily()));
}

function sanitizeMermaidSvg(rawSvg: string): string {
  return DOMPurify.sanitize(rawSvg, {
    USE_PROFILES: { svg: true, svgFilters: true },
    ADD_TAGS: ['style'],
    ADD_ATTR: ['dominant-baseline', 'text-anchor', 'marker-end', 'marker-start'],
  });
}

async function renderInternal(
  trimmedCode: string,
  isDark: boolean,
  adaptVertical: boolean,
  fontFamily: string
): Promise<string> {
  const mermaidMod = await import('mermaid');
  const mermaid = mermaidMod.default;

  const initKey = `${isDark ? '1' : '0'}|${fontFamily}`;
  if (lastMermaidInitKey !== initKey) {
    const config = {
      startOnLoad: false,
      securityLevel: 'strict' as const,
      suppressErrorRendering: true,
      theme: isDark ? 'dark' : 'default',
      fontFamily,
      htmlLabels: false,
      flowchart: {
        htmlLabels: false,
        useMaxWidth: true,
        curve: 'basis',
        padding: 12,
        nodeSpacing: 28,
        rankSpacing: 36,
      },
      sequence: {
        useMaxWidth: true,
        actorFontFamily: fontFamily,
        noteFontFamily: fontFamily,
        messageFontFamily: fontFamily,
      },
      gantt: {
        useMaxWidth: true,
      },
      themeVariables: {
        fontFamily,
        fontSize: '13.5px',
        background: 'transparent',
      },
    };
    mermaid.initialize(config as Parameters<typeof mermaid.initialize>[0]);
    lastMermaidInitKey = initKey;
  }

  const effectiveCode = adaptMermaidDirectionForDocument(trimmedCode, adaptVertical);
  const uniqueId = `sedge-doc-mmd-${renderSeq++}`;
  let tempContainer: HTMLDivElement | null = null;
  if (typeof document !== 'undefined') {
    tempContainer = document.createElement('div');
    tempContainer.style.position = 'fixed';
    tempContainer.style.left = '-99999px';
    tempContainer.style.top = '-99999px';
    tempContainer.style.visibility = 'hidden';
    tempContainer.style.pointerEvents = 'none';
    document.body.appendChild(tempContainer);
  }

  try {
    const rendered = await mermaid.render(uniqueId, effectiveCode, tempContainer ?? undefined);
    return sanitizeMermaidSvg(rendered.svg);
  } finally {
    if (tempContainer && tempContainer.parentNode) {
      tempContainer.parentNode.removeChild(tempContainer);
    }
    if (typeof document !== 'undefined') {
      const leftover = document.getElementById(`d${uniqueId}`);
      if (leftover && leftover.parentNode) {
        leftover.parentNode.removeChild(leftover);
      }
    }
  }
}

/** 渲染并缓存文档内 Mermaid 代码块 SVG（串行队列隔离明暗主题，按内容 LRU 缓存） */
export function renderDocumentMermaidSvg(
  code: string,
  isDark: boolean,
  adaptVertical = true
): Promise<string> {
  const trimmed = code.trim();
  if (!trimmed) {
    return Promise.resolve('');
  }
  const fontFamily = resolveUiFontFamily();
  const key = getCacheKey(trimmed, isDark, adaptVertical, fontFamily);

  const cached = readCache(key);
  if (cached !== null) {
    return Promise.resolve(cached);
  }

  const inflight = inflightMap.get(key);
  if (inflight) {
    return inflight;
  }

  const task = new Promise<string>((resolve, reject) => {
    serialQueue = serialQueue
      .catch(() => undefined)
      .then(async () => {
        try {
          const svg = await renderInternal(trimmed, isDark, adaptVertical, fontFamily);
          writeCache(key, svg);
          resolve(svg);
        } catch (err) {
          reject(err);
        }
      });
  }).finally(() => {
    inflightMap.delete(key);
  });

  inflightMap.set(key, task);
  return task;
}
