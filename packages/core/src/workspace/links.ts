import {
  getParentFolder,
  normalizeRelativePath,
  rewriteAssetLinksForMovedDocument,
  stripContentExtension,
} from './paths';

function encodeLinkPathSegment(seg: string): string {
  if (seg === '.' || seg === '..') return seg;
  return encodeURIComponent(seg).replace(/\(/g, '%28').replace(/\)/g, '%29');
}

function encodeRelativeHref(relPath: string): string {
  return relPath.split('/').map(encodeLinkPathSegment).join('/');
}

/**
 * 从文档正文中出现的相对附件路径（如 "../../.assets/2026-12/img.png"，兼容旧版 "assets/"）
 * 提取规范化的 .assets/ 子路径（如 "2026-12/img.png"）。若非 Vault 附件路径返回 null。
 */
export function extractAssetSubPathFromRef(rawRef: string): string | null {
  const cleaned = rawRef.trim().split(/[?#]/)[0]?.replace(/\\/g, '/') ?? '';
  const match = /^(?:\.\.\/)+\.?assets\/(.+)$/.exec(cleaned);
  if (match && match[1]) {
    try {
      const decoded = (() => {
        try {
          return decodeURIComponent(match[1]!);
        } catch {
          return match[1]!;
        }
      })();
      return normalizeRelativePath(decoded) || null;
    } catch {
      return null;
    }
  }
  const directMatch = /^\.?assets\/(.+)$/.exec(cleaned);
  if (directMatch && directMatch[1]) {
    try {
      const decoded = (() => {
        try {
          return decodeURIComponent(directMatch[1]!);
        } catch {
          return directMatch[1]!;
        }
      })();
      return normalizeRelativePath(decoded) || null;
    } catch {
      return null;
    }
  }
  return null;
}

/**
 * 计算从 sourceDocPath 到 targetDocPath 的标准相对路径（均相对于 notes/）
 * 例如：source="a/b/note.md", target="a/c/spec.md" => "../c/spec.md"
 */
export function computeRelativeDocLink(
  sourceDocPath: string,
  targetDocPath: string
): string {
  const srcParts = normalizeRelativePath(sourceDocPath).split('/');
  srcParts.pop(); // 去掉源文件名，仅保留目录段
  const dstParts = normalizeRelativePath(targetDocPath).split('/');

  let common = 0;
  while (
    common < srcParts.length &&
    common < dstParts.length - 1 &&
    srcParts[common] === dstParts[common]
  ) {
    common += 1;
  }

  const upCount = srcParts.length - common;
  const downParts = dstParts.slice(common);
  if (upCount === 0) {
    return `./${downParts.join('/')}`;
  }
  return `${'../'.repeat(upCount)}${downParts.join('/')}`;
}

/**
 * 将相对链接 href（如 "./子文档.md" 或 "../方案/架构.md"）基于 sourceDocPath 解析为相对于 notes/ 的路径。
 * 若 href 是外链（http/https/mailto/#）或指向 notes/ 之外（如 ../assets/），返回 null。
 */
export function resolveRelativeDocLink(
  sourceDocPath: string,
  rawHref: string
): string | null {
  const trimmed = rawHref.trim().split(/[?#]/)[0]?.trim() ?? '';
  if (!trimmed) return null;
  if (trimmed.startsWith('//') || trimmed.startsWith('/')) return null;
  if (/^[a-zA-Z][a-zA-Z0-9+.-]*:/.test(trimmed)) return null;

  let decoded = trimmed;
  try {
    decoded = decodeURIComponent(trimmed);
  } catch {
    // keep raw
  }

  const baseDir = getParentFolder(sourceDocPath);
  const stack = baseDir ? baseDir.split('/') : [];

  for (const seg of decoded.replace(/\\/g, '/').split('/')) {
    if (!seg || seg === '.') continue;
    if (seg === '..') {
      if (stack.length === 0) {
        // 越过 notes/ 根（例如 ../assets/...）
        return null;
      }
      stack.pop();
    } else {
      stack.push(seg);
    }
  }

  return stack.length > 0 ? stack.join('/') : null;
}

/**
 * 根据目标字符串（WikiLink 目标或相对路径）在工作空间已有文档列表中查找匹配路径
 */
export function resolveDocLinkTarget(
  sourceDocPath: string,
  rawTarget: string,
  allDocPaths: readonly string[]
): string | null {
  const trimmed = rawTarget.trim();
  if (!trimmed) return null;

  // 1. 先尝试按相对文档链接解析
  const resolvedRel = resolveRelativeDocLink(sourceDocPath, trimmed);
  if (resolvedRel) {
    const exactRel = allDocPaths.find((p) => p === resolvedRel);
    if (exactRel) return exactRel;
    const withMd = allDocPaths.find((p) => p === `${resolvedRel}.md`);
    if (withMd) return withMd;
  }

  // 2. 精确匹配相对于 notes/ 的完整路径或去后缀路径
  const normalizedRaw = trimmed.replace(/\\/g, '/').replace(/^\.\//, '');
  const byFull = allDocPaths.find(
    (p) => p === normalizedRaw || stripContentExtension(p) === normalizedRaw
  );
  if (byFull) return byFull;

  // 3. 按文件名（不含后缀）匹配
  const byName = allDocPaths.find((p) => {
    const fileName = p.split('/').pop() ?? p;
    return stripContentExtension(fileName) === normalizedRaw || fileName === normalizedRaw;
  });
  return byName ?? null;
}

/**
 * 构造符合工作空间链接偏好设置的 Markdown 链接文本
 */
export function formatMarkdownDocLink(params: {
  sourceDocPath: string;
  targetDocPath: string;
  targetTitle: string;
  preferredFormat: 'relative-markdown' | 'wikilink';
}): string {
  if (params.preferredFormat === 'wikilink') {
    const stem = stripContentExtension(params.targetDocPath);
    return `[[${stem}]]`;
  }
  const rel = computeRelativeDocLink(params.sourceDocPath, params.targetDocPath);
  const encodedHref = encodeRelativeHref(rel);
  return `[${params.targetTitle}](${encodedHref})`;
}

/**
 * 当一篇 Markdown 文档自身从 oldDocPath 移动到 newDocPath 时：
 * 1. 重写其内部所有指向 ../assets/ 的相对路径深度；
 * 2. 重写其内部指向其他笔记的标准相对 Markdown 链接。
 */
export function rewriteMovedMarkdownSelfLinks(
  content: string,
  oldDocPath: string,
  newDocPath: string
): string {
  const oldNorm = normalizeRelativePath(oldDocPath);
  const newNorm = normalizeRelativePath(newDocPath);
  if (oldNorm === newNorm) return content;

  let next = rewriteAssetLinksForMovedDocument(content, oldNorm, newNorm);

  // 重写非图片的相对 Markdown 链接 [text](href)
  next = next.replace(/(?<!!)\[([^\]]*)\]\(([^)\s]+)\)/g, (full, label: string, href: string) => {
    const resolvedTarget = resolveRelativeDocLink(oldNorm, href);
    if (!resolvedTarget) return full;
    const finalTarget = resolvedTarget === oldNorm ? newNorm : resolvedTarget;
    const hashIdx = href.indexOf('#');
    const hashSuffix = hashIdx >= 0 ? href.slice(hashIdx) : '';
    const updatedRel = computeRelativeDocLink(newNorm, finalTarget);
    const encoded = encodeRelativeHref(updatedRel);
    return `[${label}](${encoded}${hashSuffix})`;
  });

  return next;
}

/**
 * 当目标文档从 oldTargetPath 移动/重命名到 newTargetPath 时，
 * 更新其他 Markdown 文档中指向该目标的 WikiLink 与标准相对 Markdown 链接。
 */
export function rewriteIncomingMarkdownLinks(
  content: string,
  sourceDocPath: string,
  oldTargetPath: string,
  newTargetPath: string
): string {
  const oldNorm = normalizeRelativePath(oldTargetPath);
  const newNorm = normalizeRelativePath(newTargetPath);
  const oldStem = stripContentExtension(oldNorm);
  const newStem = stripContentExtension(newNorm);

  let next = content;

  // 1. 更新 WikiLink: [[oldStem]], [[oldStem|alias]], [[oldStem#anchor]]
  if (oldStem !== newStem) {
    next = next
      .split(`[[${oldStem}]]`)
      .join(`[[${newStem}]]`)
      .split(`[[${oldStem}|`)
      .join(`[[${newStem}|`)
      .split(`[[${oldStem}#`)
      .join(`[[${newStem}#`);
  }

  // 2. 更新标准相对 Markdown 链接 [label](href)
  next = next.replace(/(?<!!)\[([^\]]*)\]\(([^)\s]+)\)/g, (full, label: string, href: string) => {
    const resolved = resolveRelativeDocLink(sourceDocPath, href);
    if (resolved !== oldNorm) return full;
    const hashIdx = href.indexOf('#');
    const hashSuffix = hashIdx >= 0 ? href.slice(hashIdx) : '';
    const updatedRel = computeRelativeDocLink(sourceDocPath, newNorm);
    const encoded = encodeRelativeHref(updatedRel);
    return `[${label}](${encoded}${hashSuffix})`;
  });

  return next;
}

/**
 * 重写富文本 .doc.json 中被移动目标的 docRef 引用路径
 */
export function rewriteIncomingRichDocLinks(
  rawJson: string,
  oldTargetPath: string,
  newTargetPath: string
): string {
  const oldNorm = normalizeRelativePath(oldTargetPath);
  const newNorm = normalizeRelativePath(newTargetPath);
  if (oldNorm === newNorm || !rawJson.includes(oldNorm)) return rawJson;

  try {
    const parsed = JSON.parse(rawJson) as Record<string, unknown>;
    let changed = false;
    const visit = (node: unknown) => {
      if (!node || typeof node !== 'object') return;
      if (Array.isArray(node)) {
        for (const item of node) visit(item);
        return;
      }
      const rec = node as Record<string, unknown>;
      if (rec.type === 'docRef' && rec.attrs && typeof rec.attrs === 'object') {
        const attrs = rec.attrs as Record<string, unknown>;
        if (attrs.targetPath === oldNorm) {
          attrs.targetPath = newNorm;
          changed = true;
        }
      }
      for (const val of Object.values(rec)) {
        if (typeof val === 'object' && val !== null) visit(val);
      }
    };
    visit(parsed);
    return changed ? JSON.stringify(parsed, null, 2) : rawJson;
  } catch {
    return rawJson;
  }
}

export interface LineDiffItem {
  readonly type: 'unchanged' | 'added' | 'removed';
  readonly leftLineNo?: number;
  readonly rightLineNo?: number;
  readonly text: string;
}

/**
 * 轻量 LCS 行级文本差异算法（供外部修改并发冲突对比弹窗使用）
 */
export function computeLineDiff(leftText: string, rightText: string): LineDiffItem[] {
  const a = leftText.split(/\r?\n/);
  const b = rightText.split(/\r?\n/);

  // 保护超大文件性能：超过 1200 行时使用前后公共前缀/后缀裁剪
  let start = 0;
  while (start < a.length && start < b.length && a[start] === b[start]) {
    start += 1;
  }
  let endA = a.length - 1;
  let endB = b.length - 1;
  while (endA >= start && endB >= start && a[endA] === b[endB]) {
    endA -= 1;
    endB -= 1;
  }

  const result: LineDiffItem[] = [];
  for (let i = 0; i < start; i += 1) {
    result.push({ type: 'unchanged', leftLineNo: i + 1, rightLineNo: i + 1, text: a[i]! });
  }

  const midA = a.slice(start, endA + 1);
  const midB = b.slice(start, endB + 1);

  if (midA.length * midB.length > 250_000) {
    midA.forEach((line, idx) =>
      result.push({ type: 'removed', leftLineNo: start + idx + 1, text: line })
    );
    midB.forEach((line, idx) =>
      result.push({ type: 'added', rightLineNo: start + idx + 1, text: line })
    );
  } else {
    const m = midA.length;
    const n = midB.length;
    const cols = n + 1;
    const dp = new Int32Array((m + 1) * cols);
    for (let i = m - 1; i >= 0; i -= 1) {
      const rowOffset = i * cols;
      const nextRowOffset = (i + 1) * cols;
      for (let j = n - 1; j >= 0; j -= 1) {
        if (midA[i] === midB[j]) {
          dp[rowOffset + j] = dp[nextRowOffset + j + 1]! + 1;
        } else {
          const down = dp[nextRowOffset + j]!;
          const right = dp[rowOffset + j + 1]!;
          dp[rowOffset + j] = down >= right ? down : right;
        }
      }
    }

    let i = 0;
    let j = 0;
    while (i < m && j < n) {
      if (midA[i] === midB[j]) {
        result.push({
          type: 'unchanged',
          leftLineNo: start + i + 1,
          rightLineNo: start + j + 1,
          text: midA[i]!,
        });
        i += 1;
        j += 1;
      } else if (dp[(i + 1) * cols + j]! >= dp[i * cols + j + 1]!) {
        result.push({ type: 'removed', leftLineNo: start + i + 1, text: midA[i]! });
        i += 1;
      } else {
        result.push({ type: 'added', rightLineNo: start + j + 1, text: midB[j]! });
        j += 1;
      }
    }
    while (i < m) {
      result.push({ type: 'removed', leftLineNo: start + i + 1, text: midA[i]! });
      i += 1;
    }
    while (j < n) {
      result.push({ type: 'added', rightLineNo: start + j + 1, text: midB[j]! });
      j += 1;
    }
  }

  for (let i = endA + 1, j = endB + 1; i < a.length && j < b.length; i += 1, j += 1) {
    result.push({ type: 'unchanged', leftLineNo: i + 1, rightLineNo: j + 1, text: a[i]! });
  }

  return result;
}
