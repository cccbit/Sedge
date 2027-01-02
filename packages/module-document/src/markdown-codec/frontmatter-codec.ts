import {
  Document,
  Scalar,
  YAMLSeq,
  isMap,
  isScalar,
  isSeq,
  parseDocument,
} from 'yaml';
import { t } from '@sedge/i18n';
import {
  normalizeDocumentProperty,
  type DocumentPropertyType,
  type RichDocumentProperty,
} from '../schema';

export interface ExtractedFrontmatterSection {
  readonly hasBom: boolean;
  readonly lineEnding: '\n' | '\r\n';
  readonly hasFrontmatter: boolean;
  /** 不含首尾 --- 分隔线的纯 YAML 正文（统一为 \n） */
  readonly yamlBody: string;
  /** 原文中完整的 --- ... --- 片段（统一为 \n） */
  readonly rawBlock: string;
  /** 去除顶部 Front Matter 及紧随分隔空行后的正文（统一为 \n） */
  readonly bodyWithoutFrontmatter: string;
  /** 原文 Front Matter 与正文之间的精确分隔空白 */
  readonly separatorAfter: string;
}

/** Markdown Front Matter 中用于持久保存文档图标的系统元数据键（在普通属性面板中隐藏） */
export const FRONTMATTER_ICON_KEY = 'icon';

export interface ParsedFrontmatterResult {
  readonly icon?: string;
  readonly properties: RichDocumentProperty[];
  /** 面板暂不支持可视化编辑的复杂嵌套 YAML 字段名列表 */
  readonly advancedKeys: string[];
  readonly error?: string;
}

const FRONTMATTER_HEAD_SCAN_LIMIT = 32 * 1024;
const FRONTMATTER_MATCH_RE = /^---[ \t]*\r?\n([\s\S]*?)\r?\n---[ \t]*(?:\r?\n|$)/;
const FRONTMATTER_EMPTY_RE = /^---[ \t]*\r?\n---[ \t]*(?:\r?\n|$)/;

/**
 * 从 Markdown 文本顶部提取标准 YAML Front Matter 片段，完整记录 BOM 与换行符风格。
 * 优化：无 `---` 前缀时 O(1) 快速短路；有 Front Matter 时仅截取头部（前 32KB）做匹配与换行规范化，避免整篇大正文复制。
 */
export function extractFrontmatterSection(markdown: string): ExtractedFrontmatterSection {
  const hasBom = markdown.startsWith('\uFEFF');
  const withoutBom = hasBom ? markdown.slice(1) : markdown;
  const hasCrlf = withoutBom.includes('\r\n');
  const lineEnding: '\n' | '\r\n' = hasCrlf ? '\r\n' : '\n';

  if (!withoutBom.startsWith('---')) {
    return {
      hasBom,
      lineEnding,
      hasFrontmatter: false,
      yamlBody: '',
      rawBlock: '',
      bodyWithoutFrontmatter: hasCrlf ? withoutBom.replace(/\r\n/g, '\n') : withoutBom,
      separatorAfter: '',
    };
  }

  const headSlice =
    withoutBom.length > FRONTMATTER_HEAD_SCAN_LIMIT
      ? withoutBom.slice(0, FRONTMATTER_HEAD_SCAN_LIMIT)
      : withoutBom;

  const match = FRONTMATTER_MATCH_RE.exec(headSlice);
  if (!match) {
    // 兼容空 Front Matter（---\n---）
    const emptyMatch = FRONTMATTER_EMPTY_RE.exec(headSlice);
    if (!emptyMatch) {
      return {
        hasBom,
        lineEnding,
        hasFrontmatter: false,
        yamlBody: '',
        rawBlock: '',
        bodyWithoutFrontmatter: hasCrlf ? withoutBom.replace(/\r\n/g, '\n') : withoutBom,
        separatorAfter: '',
      };
    }
    const fullEmpty = emptyMatch[0];
    const rawBlock = fullEmpty.replace(/\r\n/g, '\n').replace(/\n$/, '');
    let pos = fullEmpty.length;
    let extraNewlines = 0;
    while (pos < withoutBom.length) {
      if (withoutBom.charCodeAt(pos) === 13 && withoutBom.charCodeAt(pos + 1) === 10) {
        extraNewlines += 1;
        pos += 2;
      } else if (withoutBom.charCodeAt(pos) === 10) {
        extraNewlines += 1;
        pos += 1;
      } else {
        break;
      }
    }
    const bodyRaw = withoutBom.slice(pos);
    return {
      hasBom,
      lineEnding,
      hasFrontmatter: true,
      yamlBody: '',
      rawBlock,
      bodyWithoutFrontmatter: hasCrlf ? bodyRaw.replace(/\r\n/g, '\n') : bodyRaw,
      separatorAfter: `\n${'\n'.repeat(extraNewlines)}`,
    };
  }

  const fullMatched = match[0];
  const rawYaml = match[1] ?? '';
  const yamlBody = hasCrlf ? rawYaml.replace(/\r\n/g, '\n') : rawYaml;
  const rawBlock = (hasCrlf ? fullMatched.replace(/\r\n/g, '\n') : fullMatched).replace(/\n$/, '');
  const endedWithNewline = fullMatched.endsWith('\n');

  let pos = fullMatched.length;
  let extraNewlines = 0;
  while (pos < withoutBom.length) {
    if (withoutBom.charCodeAt(pos) === 13 && withoutBom.charCodeAt(pos + 1) === 10) {
      extraNewlines += 1;
      pos += 2;
    } else if (withoutBom.charCodeAt(pos) === 10) {
      extraNewlines += 1;
      pos += 1;
    } else {
      break;
    }
  }
  const bodyRaw = withoutBom.slice(pos);

  return {
    hasBom,
    lineEnding,
    hasFrontmatter: true,
    yamlBody,
    rawBlock,
    bodyWithoutFrontmatter: hasCrlf ? bodyRaw.replace(/\r\n/g, '\n') : bodyRaw,
    separatorAfter: endedWithNewline ? `\n${'\n'.repeat(extraNewlines)}` : '',
  };
}

/**
 * 解析 YAML 文本为统一多类型属性数组；复杂嵌套字段记入 advancedKeys 原样保留。
 */
export function parseFrontmatterYaml(yamlBody: string): ParsedFrontmatterResult {
  if (!yamlBody.trim()) {
    return { properties: [], advancedKeys: [] };
  }

  const doc = parseDocument(yamlBody);
  if (doc.errors.length > 0) {
    return {
      properties: [],
      advancedKeys: [],
      error: doc.errors[0]!.message,
    };
  }

  const root = doc.contents;
  if (!root) {
    return { properties: [], advancedKeys: [] };
  }
  if (!isMap(root)) {
    return {
      properties: [],
      advancedKeys: [],
      error: t('document:frontmatter.topLevelMustBeMap'),
    };
  }

  let icon: string | undefined;
  const properties: RichDocumentProperty[] = [];
  const advancedKeys: string[] = [];

  for (const pair of root.items) {
    const keyStr = isScalar(pair.key) ? String(pair.key.value ?? '') : '';
    if (!keyStr) continue;
    const valNode = pair.value;

    if (keyStr === FRONTMATTER_ICON_KEY && isScalar(valNode)) {
      const rawIcon = String(valNode.value ?? '').trim();
      if (rawIcon) {
        icon = rawIcon;
      }
      continue;
    }

    if (isSeq(valNode)) {
      const allScalar = valNode.items.every((item) => isScalar(item));
      if (!allScalar) {
        advancedKeys.push(keyStr);
        continue;
      }
      const listValues = valNode.items
        .map((item) => (isScalar(item) ? String(item.value ?? '').trim() : ''))
        .filter((s) => s.length > 0);
      properties.push({ key: keyStr, type: 'list', value: listValues });
      continue;
    }

    if (isMap(valNode)) {
      advancedKeys.push(keyStr);
      continue;
    }

    if (isScalar(valNode)) {
      const rawVal = valNode.value;
      const isQuoted =
        valNode.type === Scalar.QUOTE_DOUBLE || valNode.type === Scalar.QUOTE_SINGLE;

      if (typeof rawVal === 'boolean') {
        properties.push({ key: keyStr, type: 'checkbox', value: rawVal });
      } else if (typeof rawVal === 'number' && Number.isFinite(rawVal)) {
        properties.push({ key: keyStr, type: 'number', value: rawVal });
      } else if (rawVal instanceof Date && !Number.isNaN(rawVal.getTime())) {
        const iso = rawVal.toISOString();
        properties.push({ key: keyStr, type: 'datetime', value: iso.slice(0, 16) });
      } else if (rawVal === null || rawVal === undefined) {
        properties.push({ key: keyStr, type: 'text', value: '' });
      } else {
        const str = String(rawVal);
        if (isQuoted) {
          // 显式带引号的值（例如 "2"、"222"）保持文本类型，不擅自推断为数字
          properties.push({ key: keyStr, type: 'text', value: str });
        } else if (/^\d{4}-\d{2}-\d{2}$/.test(str.trim())) {
          properties.push({ key: keyStr, type: 'date', value: str.trim() });
        } else if (/^\d{4}-\d{2}-\d{2}[T ]\d{2}:\d{2}(?::\d{2})?$/.test(str.trim())) {
          properties.push({
            key: keyStr,
            type: 'datetime',
            value: str.trim().replace(' ', 'T').slice(0, 16),
          });
        } else {
          properties.push({ key: keyStr, type: 'text', value: str });
        }
      }
      continue;
    }

    advancedKeys.push(keyStr);
  }

  return { ...(icon ? { icon } : {}), properties, advancedKeys };
}

function shouldQuoteTextScalar(text: string): boolean {
  const trimmed = text.trim();
  if (!trimmed) return true;
  if (/^(?:true|false|null|~|yes|no|on|off)$/i.test(trimmed)) return true;
  if (/^[+-]?(?:\d+\.?\d*|\.\d+)$/.test(trimmed)) return true;
  if (/^\d{4}-\d{2}-\d{2}(?:[T ]\d{2}:\d{2}(?::\d{2})?)?$/.test(trimmed)) return true;
  return false;
}

function buildYamlNodeForProperty(prop: RichDocumentProperty): Scalar | YAMLSeq {
  const normalized = normalizeDocumentProperty(prop) ?? { key: prop.key, type: 'text', value: '' };
  const propType: DocumentPropertyType = normalized.type ?? 'text';

  switch (propType) {
    case 'list': {
      const seq = new YAMLSeq();
      const items = Array.isArray(normalized.value) ? normalized.value : [];
      for (const item of items) {
        const scalar = new Scalar(String(item));
        if (shouldQuoteTextScalar(String(item))) {
          scalar.type = Scalar.QUOTE_DOUBLE;
        }
        seq.add(scalar);
      }
      return seq;
    }
    case 'checkbox':
      return new Scalar(Boolean(normalized.value));
    case 'number': {
      if (typeof normalized.value === 'number' && Number.isFinite(normalized.value)) {
        return new Scalar(normalized.value);
      }
      const s = String(normalized.value ?? '').trim();
      const num = Number(s);
      if (s && Number.isFinite(num)) {
        return new Scalar(num);
      }
      const emptyScalar = new Scalar('');
      emptyScalar.type = Scalar.QUOTE_DOUBLE;
      return emptyScalar;
    }
    case 'date':
    case 'datetime':
      return new Scalar(String(normalized.value ?? ''));
    case 'text':
    default: {
      const text = String(normalized.value ?? '');
      const scalar = new Scalar(text);
      if (shouldQuoteTextScalar(text)) {
        scalar.type = Scalar.QUOTE_DOUBLE;
      }
      return scalar;
    }
  }
}

function restoreLineEndingAndBom(
  text: string,
  lineEnding: '\n' | '\r\n',
  hasBom: boolean
): string {
  let out = lineEnding === '\r\n' ? text.replace(/\r?\n/g, '\r\n') : text;
  if (hasBom) {
    out = `\uFEFF${out}`;
  }
  return out;
}

/**
 * 将属性数组序列化为标准 YAML Front Matter 文本（含首尾 --- 分隔线）。
 */
export function serializePropertiesToYamlBlock(
  properties: readonly RichDocumentProperty[]
): string {
  const valid = properties.filter((p) => p.key.trim().length > 0);
  if (valid.length === 0) return '';
  const doc = new Document({});
  for (const prop of valid) {
    doc.set(prop.key.trim(), buildYamlNodeForProperty(prop));
  }
  const yamlText = doc.toString({ lineWidth: 0 }).trimEnd();
  return `---\n${yamlText}\n---`;
}

/**
 * 局部无损更新 Markdown 顶部的 YAML Front Matter：
 * - 原有注释、字段顺序及复杂嵌套 YAML 字段（advancedKeys）完整保留；
 * - 当所有属性清空且无嵌套字段时自动移除 --- ... --- 头块；
 * - 原样恢复 BOM、\r\n 换行符及正文内容。
 */
export function applyPropertiesToMarkdownFrontmatter(
  markdown: string,
  nextProperties: readonly RichDocumentProperty[]
): string {
  const extracted = extractFrontmatterSection(markdown);
  const parsedExisting = extracted.hasFrontmatter
    ? parseFrontmatterYaml(extracted.yamlBody)
    : { properties: [], advancedKeys: [] };
  const advancedSet = new Set(parsedExisting.advancedKeys);

  let yamlDoc: Document;
  if (extracted.hasFrontmatter && extracted.yamlBody.trim() && !parsedExisting.error) {
    yamlDoc = parseDocument(extracted.yamlBody);
    if (!isMap(yamlDoc.contents)) {
      yamlDoc = new Document({});
    }
  } else {
    yamlDoc = new Document({});
  }

  const nextValidProps = nextProperties.filter((p) => p.key.trim().length > 0);
  const nextKeySet = new Set(nextValidProps.map((p) => p.key.trim()));

  // 删除已从可视化面板中移除的普通属性（不动 icon 系统元数据与 advancedKeys 嵌套字段）
  if (isMap(yamlDoc.contents)) {
    const keysToDelete: string[] = [];
    for (const pair of yamlDoc.contents.items) {
      const keyStr = isScalar(pair.key) ? String(pair.key.value ?? '') : '';
      if (
        keyStr &&
        keyStr !== FRONTMATTER_ICON_KEY &&
        !advancedSet.has(keyStr) &&
        !nextKeySet.has(keyStr)
      ) {
        keysToDelete.push(keyStr);
      }
    }
    for (const key of keysToDelete) {
      yamlDoc.delete(key);
    }
  }

  // 更新或新增可视化属性
  for (const prop of nextValidProps) {
    const key = prop.key.trim();
    yamlDoc.set(key, buildYamlNodeForProperty(prop));
  }

  const hasRemainingKeys = isMap(yamlDoc.contents) && yamlDoc.contents.items.length > 0;
  if (!hasRemainingKeys) {
    return restoreLineEndingAndBom(
      extracted.bodyWithoutFrontmatter,
      extracted.lineEnding,
      extracted.hasBom
    );
  }

  const nextYamlBody = yamlDoc.toString({ lineWidth: 0 }).trimEnd();
  const nextBlock = `---\n${nextYamlBody}\n---`;
  const sep = extracted.bodyWithoutFrontmatter
    ? extracted.separatorAfter || '\n'
    : '';
  const combined = `${nextBlock}${sep}${extracted.bodyWithoutFrontmatter}`;
  return restoreLineEndingAndBom(combined, extracted.lineEnding, extracted.hasBom);
}

/**
 * 局部无损更新 Markdown 顶部 YAML Front Matter 中的 `icon` 字段：
 * - 完整保留原有属性、注释、字段顺序、复杂嵌套字段、BOM 与换行符；
 * - 传入空字符串时删除 `icon`，若删除后 Front Matter 已无任何键则移除整块 `--- ... ---`。
 */
export function applyIconToMarkdownFrontmatter(markdown: string, nextIcon: string): string {
  const extracted = extractFrontmatterSection(markdown);
  const trimmedIcon = nextIcon.trim();
  const parsedExisting = extracted.hasFrontmatter
    ? parseFrontmatterYaml(extracted.yamlBody)
    : { properties: [], advancedKeys: [] };

  let yamlDoc: Document;
  if (extracted.hasFrontmatter && extracted.yamlBody.trim() && !parsedExisting.error) {
    yamlDoc = parseDocument(extracted.yamlBody);
    if (!isMap(yamlDoc.contents)) {
      yamlDoc = new Document({});
    }
  } else {
    yamlDoc = new Document({});
  }

  if (trimmedIcon) {
    const scalar = new Scalar(trimmedIcon);
    if (shouldQuoteTextScalar(trimmedIcon)) {
      scalar.type = Scalar.QUOTE_DOUBLE;
    }
    yamlDoc.set(FRONTMATTER_ICON_KEY, scalar);
  } else {
    yamlDoc.delete(FRONTMATTER_ICON_KEY);
  }

  const hasRemainingKeys = isMap(yamlDoc.contents) && yamlDoc.contents.items.length > 0;
  if (!hasRemainingKeys) {
    return restoreLineEndingAndBom(
      extracted.bodyWithoutFrontmatter,
      extracted.lineEnding,
      extracted.hasBom
    );
  }

  const nextYamlBody = yamlDoc.toString({ lineWidth: 0 }).trimEnd();
  const nextBlock = `---\n${nextYamlBody}\n---`;
  const sep = extracted.bodyWithoutFrontmatter ? extracted.separatorAfter || '\n' : '';
  const combined = `${nextBlock}${sep}${extracted.bodyWithoutFrontmatter}`;
  return restoreLineEndingAndBom(combined, extracted.lineEnding, extracted.hasBom);
}

/**
 * 应用用户在「源码」视图中编辑的原始 YAML 文本（不含首尾 ---）。
 * 若 YAML 语法非法或顶层非键值对映射，返回 error 不破坏原文。
 */
export function applyRawYamlToMarkdownFrontmatter(
  markdown: string,
  nextYamlBody: string
): { readonly markdown?: string; readonly error?: string } {
  const extracted = extractFrontmatterSection(markdown);
  const trimmed = nextYamlBody.replace(/\r\n/g, '\n').trim();

  if (!trimmed) {
    return {
      markdown: restoreLineEndingAndBom(
        extracted.bodyWithoutFrontmatter,
        extracted.lineEnding,
        extracted.hasBom
      ),
    };
  }

  const parsed = parseFrontmatterYaml(trimmed);
  if (parsed.error) {
    return { error: parsed.error };
  }

  const nextBlock = `---\n${trimmed}\n---`;
  const sep = extracted.bodyWithoutFrontmatter
    ? extracted.separatorAfter || '\n'
    : '';
  const combined = `${nextBlock}${sep}${extracted.bodyWithoutFrontmatter}`;
  return {
    markdown: restoreLineEndingAndBom(combined, extracted.lineEnding, extracted.hasBom),
  };
}
