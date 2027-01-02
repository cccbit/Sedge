import type { JSONContent } from '@tiptap/core';

function normalizeForHash(value: unknown, isTopLevelNode = false): unknown {
  if (value === null || value === undefined) return null;
  if (typeof value !== 'object') return value;
  if (Array.isArray(value)) {
    return value.map((item) => normalizeForHash(item, false));
  }
  const obj = value as Record<string, unknown>;
  const keys = Object.keys(obj).sort();
  const out: Record<string, unknown> = {};
  for (const key of keys) {
    // 忽略纯定位用的 blockId，避免拖拽/重建 ID 误触发脏序列化
    if (key === 'blockId') continue;
    const rawVal = obj[key];
    if (rawVal === undefined || rawVal === null) continue;
    if (key === 'attrs' && typeof rawVal === 'object' && !Array.isArray(rawVal)) {
      const normalizedAttrs = normalizeForHash(rawVal, false) as Record<string, unknown>;
      if (Object.keys(normalizedAttrs).length === 0) continue;
      out[key] = normalizedAttrs;
      continue;
    }
    if (key === 'marks' && Array.isArray(rawVal) && rawVal.length === 0) {
      continue;
    }
    if (isTopLevelNode && key === 'content' && Array.isArray(rawVal) && rawVal.length === 0) {
      continue;
    }
    out[key] = normalizeForHash(rawVal, false);
  }
  return out;
}

const blockSemanticHashCache = new WeakMap<object, string>();

/**
 * 计算单个 ProseMirror 块节点的确定性语义指纹（双 32 位 FNV-1a），
 * 忽略 blockId 与空属性差异，仅在语义内容真正变更时变化。
 * 基于对象引用做 WeakMap 缓存，重复计算同一不可变块对象时 O(1) 返回。
 */
export function computeBlockSemanticHash(node: JSONContent): string {
  const cached = blockSemanticHashCache.get(node);
  if (cached !== undefined) {
    return cached;
  }
  const canonical = JSON.stringify(normalizeForHash(node, true));
  let h1 = 0x811c9dc5;
  let h2 = 0x9e3779b9;
  for (let i = 0; i < canonical.length; i += 1) {
    const ch = canonical.charCodeAt(i);
    h1 ^= ch;
    h1 = Math.imul(h1, 0x01000193);
    h2 ^= ch + (i & 0xff);
    h2 = Math.imul(h2, 0x85ebca6b);
  }
  const hash = `${(h1 >>> 0).toString(36)}_${(h2 >>> 0).toString(36)}`;
  blockSemanticHashCache.set(node, hash);
  return hash;
}
