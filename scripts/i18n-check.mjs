#!/usr/bin/env node
/**
 * Sedge 国际化校验与待翻译词条盘点脚本
 *
 * 用法：
 *   node scripts/i18n-check.mjs              # 校验 zh-CN / en-US 词条对齐与插值一致性，并汇总待翻译数量
 *   node scripts/i18n-check.mjs --inventory  # 输出按包与文件分组的待翻译词条详细清单
 *   node scripts/i18n-check.mjs --strict     # 若源码中仍有未抽离的中文 UI 字面量则以非零退出码失败
 *   node scripts/i18n-check.mjs --out <path> # 将完整待翻译词条清单写入指定 Markdown 文件
 */
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import ts from 'typescript';

const __dirname = path.dirname(fileURLToPath(import.meta.url));
const rootDir = path.resolve(__dirname, '..');

const CJK_RE = /[\u4e00-\u9fff]/;
const PLACEHOLDER_RE = /\{\{\s*([a-zA-Z0-9_]+)\s*\}\}/g;

// 桌面端及其依赖的公共包（不含 apps/web、apps/mobile）
const DESKTOP_SCOPES = [
  { name: 'apps/desktop', dir: 'apps/desktop/src', kind: 'ts' },
  { name: 'packages/ui', dir: 'packages/ui/src', kind: 'ts' },
  { name: 'packages/editor-shared', dir: 'packages/editor-shared/src', kind: 'ts' },
  { name: 'packages/core', dir: 'packages/core/src', kind: 'ts' },
  { name: 'packages/shared-types', dir: 'packages/shared-types/src', kind: 'ts' },
  { name: 'packages/module-document', dir: 'packages/module-document/src', kind: 'ts' },
  { name: 'packages/module-markdown', dir: 'packages/module-markdown/src', kind: 'ts' },
  { name: 'packages/module-database', dir: 'packages/module-database/src', kind: 'ts' },
  { name: 'packages/module-board', dir: 'packages/module-board/src', kind: 'ts' },
  { name: 'packages/module-mindmap', dir: 'packages/module-mindmap/src', kind: 'ts' },
  { name: 'apps/desktop/src-tauri', dir: 'apps/desktop/src-tauri/src', kind: 'rust' },
];

const LOCALE_DIR = path.join(rootDir, 'packages/i18n/src/locales');

function walkFiles(dir, exts) {
  const results = [];
  if (!fs.existsSync(dir)) return results;
  for (const entry of fs.readdirSync(dir, { withFileTypes: true })) {
    const full = path.join(dir, entry.name);
    if (entry.isDirectory()) {
      if (entry.name === '__tests__' || entry.name === 'node_modules' || entry.name === 'dist') {
        continue;
      }
      results.push(...walkFiles(full, exts));
    } else if (entry.isFile()) {
      if (/\.test\.(ts|tsx)$/.test(entry.name) || /\.spec\.(ts|tsx)$/.test(entry.name)) {
        continue;
      }
      if (exts.some((ext) => entry.name.endsWith(ext))) {
        results.push(full);
      }
    }
  }
  return results;
}

/**
 * 解析 locale .ts 文件中的导出对象字面量，提取扁平 key -> value 映射
 */
function parseLocaleObjectFile(filePath) {
  const content = fs.readFileSync(filePath, 'utf8');
  const sf = ts.createSourceFile(filePath, content, ts.ScriptTarget.Latest, true, ts.ScriptKind.TS);
  const flat = new Map();

  function extractObject(objNode, prefix) {
    for (const prop of objNode.properties) {
      if (!ts.isPropertyAssignment(prop)) continue;
      let keyName = '';
      if (ts.isIdentifier(prop.name) || ts.isStringLiteral(prop.name)) {
        keyName = prop.name.text;
      } else {
        continue;
      }
      const nextKey = prefix ? `${prefix}.${keyName}` : keyName;
      let init = prop.initializer;
      while (ts.isAsExpression(init) || ts.isSatisfiesExpression(init) || ts.isParenthesizedExpression(init)) {
        init = init.expression;
      }
      if (ts.isStringLiteral(init) || ts.isNoSubstitutionTemplateLiteral(init)) {
        flat.set(nextKey, init.text);
      } else if (ts.isObjectLiteralExpression(init)) {
        extractObject(init, nextKey);
      }
    }
  }

  for (const stmt of sf.statements) {
    if (ts.isVariableStatement(stmt)) {
      for (const decl of stmt.declarationList.declarations) {
        if (!decl.initializer) continue;
        let init = decl.initializer;
        while (ts.isAsExpression(init) || ts.isSatisfiesExpression(init) || ts.isParenthesizedExpression(init)) {
          init = init.expression;
        }
        if (ts.isObjectLiteralExpression(init)) {
          extractObject(init, '');
        }
      }
    }
  }
  return flat;
}

function getPlaceholders(text) {
  const set = new Set();
  for (const match of text.matchAll(PLACEHOLDER_RE)) {
    if (match[1]) set.add(match[1]);
  }
  return [...set].sort();
}

function validateLocales() {
  const zhDir = path.join(LOCALE_DIR, 'zh-CN');
  const enDir = path.join(LOCALE_DIR, 'en-US');
  const zhFiles = fs
    .readdirSync(zhDir)
    .filter((f) => f.endsWith('.ts') && f !== 'index.ts')
    .sort();
  const enFiles = fs
    .readdirSync(enDir)
    .filter((f) => f.endsWith('.ts') && f !== 'index.ts')
    .sort();

  const errors = [];
  let totalKeys = 0;

  for (const file of zhFiles) {
    if (!enFiles.includes(file)) {
      errors.push(`缺失英文命名空间文件: en-US/${file}`);
      continue;
    }
    const ns = file.replace(/\.ts$/, '');
    const zhMap = parseLocaleObjectFile(path.join(zhDir, file));
    const enMap = parseLocaleObjectFile(path.join(enDir, file));
    totalKeys += zhMap.size;

    for (const [k, zhVal] of zhMap.entries()) {
      if (!enMap.has(k)) {
        errors.push(`[${ns}] en-US 缺少词条: ${k}`);
        continue;
      }
      const enVal = enMap.get(k);
      if (!zhVal.trim()) errors.push(`[${ns}] zh-CN 词条为空: ${k}`);
      if (!enVal.trim()) errors.push(`[${ns}] en-US 词条为空: ${k}`);

      const zhVars = getPlaceholders(zhVal);
      const enVars = getPlaceholders(enVal);
      if (zhVars.join(',') !== enVars.join(',')) {
        errors.push(
          `[${ns}] 插值变量不一致 (${k}): zh-CN=[${zhVars.join(', ')}] vs en-US=[${enVars.join(', ')}]`
        );
      }
    }

    for (const k of enMap.keys()) {
      if (!zhMap.has(k)) {
        errors.push(`[${ns}] en-US 存在多余词条（zh-CN 无定义）: ${k}`);
      }
    }
  }

  for (const file of enFiles) {
    if (!zhFiles.includes(file)) {
      errors.push(`存在多余英文命名空间文件: en-US/${file}`);
    }
  }

  return { errors, totalKeys, namespaces: zhFiles.length };
}

/**
 * 使用 TypeScript AST 提取源码中的中文 UI 字面量（自动忽略注释、import、console、正则等）
 */
function extractTsChineseLiterals(filePath) {
  const content = fs.readFileSync(filePath, 'utf8');
  const scriptKind = filePath.endsWith('.tsx') ? ts.ScriptKind.TSX : ts.ScriptKind.TS;
  const sf = ts.createSourceFile(filePath, content, ts.ScriptTarget.Latest, true, scriptKind);
  const items = [];

  function isIgnoredCall(node) {
    let cur = node.parent;
    while (cur) {
      if (ts.isCallExpression(cur)) {
        const exprText = cur.expression.getText(sf);
        if (/^console\.(log|warn|error|info|debug)$/.test(exprText)) {
          return true;
        }
      }
      if (ts.isImportDeclaration(cur) || ts.isExportDeclaration(cur)) {
        return true;
      }
      cur = cur.parent;
    }
    return false;
  }

  function record(node, rawText) {
    const text = rawText.replace(/\s+/g, ' ').trim();
    if (!text || !CJK_RE.test(text)) return;
    if (isIgnoredCall(node)) return;
    const { line } = sf.getLineAndCharacterOfPosition(node.getStart(sf));
    items.push({ line: line + 1, text });
  }

  function visit(node) {
    if (ts.isJsxText(node)) {
      record(node, node.getText(sf));
    } else if (ts.isStringLiteral(node) || ts.isNoSubstitutionTemplateLiteral(node)) {
      record(node, node.text);
    } else if (ts.isTemplateHead(node) || ts.isTemplateMiddle(node) || ts.isTemplateTail(node)) {
      record(node, node.text);
    }
    ts.forEachChild(node, visit);
  }

  visit(sf);
  return items;
}

/**
 * 提取 Rust 源码字符串字面量中的中文（跳过 // 注释与 #[cfg(test)] 之后）
 */
function extractRustChineseLiterals(filePath) {
  const content = fs.readFileSync(filePath, 'utf8');
  const lines = content.split(/\r?\n/);
  const items = [];
  const strRe = /"((?:\\.|[^"\\])*)"/g;

  for (let i = 0; i < lines.length; i += 1) {
    const rawLine = lines[i];
    if (/^\s*#\[cfg\(test\)\]/.test(rawLine)) break;
    // 粗略剥离行尾单行注释（保留字符串内的 //）
    const trimmed = rawLine.trim();
    if (trimmed.startsWith('//')) continue;
    for (const m of rawLine.matchAll(strRe)) {
      const text = (m[1] ?? '').trim();
      if (text && CJK_RE.test(text)) {
        items.push({ line: i + 1, text });
      }
    }
  }
  return items;
}

function scanPendingStrings() {
  const scopeReports = [];
  let totalOccurrences = 0;
  const globalUnique = new Set();

  for (const scope of DESKTOP_SCOPES) {
    const absDir = path.join(rootDir, scope.dir);
    const files = walkFiles(absDir, scope.kind === 'rust' ? ['.rs'] : ['.ts', '.tsx']);
    const fileReports = [];
    let scopeOccurrences = 0;
    const scopeUnique = new Set();

    for (const f of files) {
      const rel = path.relative(rootDir, f).replace(/\\/g, '/');
      const items =
        scope.kind === 'rust' ? extractRustChineseLiterals(f) : extractTsChineseLiterals(f);
      if (items.length > 0) {
        fileReports.push({ file: rel, count: items.length, items });
        scopeOccurrences += items.length;
        totalOccurrences += items.length;
        for (const it of items) {
          scopeUnique.add(it.text);
          globalUnique.add(it.text);
        }
      }
    }

    fileReports.sort((a, b) => b.count - a.count);
    scopeReports.push({
      name: scope.name,
      fileCount: fileReports.length,
      occurrences: scopeOccurrences,
      uniqueCount: scopeUnique.size,
      files: fileReports,
    });
  }

  return {
    scopeReports,
    totalOccurrences,
    totalUnique: globalUnique.size,
  };
}

function buildMarkdownInventory(scan) {
  const lines = [];
  lines.push('# Sedge 桌面端待翻译词条盘点清单');
  lines.push('');
  lines.push(
    `- **统计范围**：桌面端（\`apps/desktop\` + \`src-tauri\`）及依赖公共包（不含 \`apps/web\`、\`apps/mobile\`、测试与注释）`
  );
  lines.push(`- **待翻译字面量总出现次数**：**${scan.totalOccurrences}** 处`);
  lines.push(`- **去重后唯一中文词条数**：**${scan.totalUnique}** 条`);
  lines.push('');
  lines.push('## 按模块汇总');
  lines.push('');
  lines.push('| 模块 | 含中文文件数 | 出现次数 | 去重词条数 |');
  lines.push('| --- | ---: | ---: | ---: |');
  for (const s of scan.scopeReports) {
    lines.push(`| \`${s.name}\` | ${s.fileCount} | ${s.occurrences} | ${s.uniqueCount} |`);
  }
  lines.push('');
  lines.push('## 按文件明细与词条清单');
  lines.push('');

  for (const s of scan.scopeReports) {
    if (s.occurrences === 0) continue;
    lines.push(`### ${s.name}（${s.fileCount} 文件 / ${s.occurrences} 处 / ${s.uniqueCount} 条去重）`);
    lines.push('');
    for (const f of s.files) {
      lines.push(`<details>`);
      lines.push(`<summary><code>${f.file}</code>（${f.count} 处）</summary>`);
      lines.push('');
      const seenInFile = new Set();
      for (const it of f.items) {
        const key = `${it.line}:${it.text}`;
        if (seenInFile.has(key)) continue;
        seenInFile.add(key);
        const safeText = it.text.replace(/`/g, '\\`');
        lines.push(`- L${it.line}: \`${safeText}\``);
      }
      lines.push('');
      lines.push(`</details>`);
      lines.push('');
    }
  }
  return lines.join('\n');
}

const args = process.argv.slice(2);
const showInventory = args.includes('--inventory');
const strictMode = args.includes('--strict');
const outIdx = args.indexOf('--out');
const outPath = outIdx >= 0 ? args[outIdx + 1] : null;

const localeCheck = validateLocales();
console.log(
  `[i18n:check] 已注册命名空间: ${localeCheck.namespaces} 个，已对齐基准词条: ${localeCheck.totalKeys} 条`
);
if (localeCheck.errors.length > 0) {
  console.error(`[i18n:check] 发现 ${localeCheck.errors.length} 个词条校验错误:`);
  for (const err of localeCheck.errors) {
    console.error(`  - ${err}`);
  }
  process.exit(1);
}

const scan = scanPendingStrings();
console.log(
  `[i18n:inventory] 桌面端及依赖包待翻译中文词条：共 ${scan.totalOccurrences} 处（去重后 ${scan.totalUnique} 条）`
);
for (const s of scan.scopeReports) {
  console.log(
    `  - ${s.name.padEnd(26)} ${String(s.fileCount).padStart(3)} files | ${String(s.occurrences).padStart(4)} occurrences | ${String(s.uniqueCount).padStart(4)} unique`
  );
}

if (outPath) {
  const md = buildMarkdownInventory(scan);
  fs.mkdirSync(path.dirname(path.resolve(outPath)), { recursive: true });
  fs.writeFileSync(path.resolve(outPath), md, 'utf8');
  console.log(`[i18n:inventory] 完整待翻译词条清单已写入: ${path.resolve(outPath)}`);
} else if (showInventory) {
  console.log('\n' + buildMarkdownInventory(scan));
}

if (strictMode && scan.totalOccurrences > 0) {
  console.error(
    `[i18n:check] --strict 模式下仍有 ${scan.totalOccurrences} 处未国际化中文词条，校验未通过。`
  );
  process.exit(1);
}
