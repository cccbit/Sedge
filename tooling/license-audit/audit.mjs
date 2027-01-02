#!/usr/bin/env node
/**
 * Sedge 开源许可证合规审计脚本
 * 检查工作区直接与关键生产依赖的许可证，确保仅引入允许商业使用的宽松开源协议。
 */
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

const ALLOWED_LICENSE_TOKENS = new Set([
  'MIT',
  'ISC',
  'Apache-2.0',
  'BSD-2-Clause',
  'BSD-3-Clause',
  '0BSD',
  'WTFPL',
  'Unlicense',
  'CC0-1.0',
  'BlueOak-1.0.0',
  'Python-2.0',
  'Zlib',
]);

const FORBIDDEN_PACKAGES = new Map([
  ['tldraw', '生产环境需要商业授权密钥或强制水印'],
  ['@tldraw/tldraw', '生产环境需要商业授权密钥或强制水印'],
  ['polotno', '商业收费 SDK'],
  ['ag-grid-enterprise', '商业收费表格套件'],
  ['@tiptap-pro/extension-ai', 'Tiptap 商业付费扩展'],
]);

const __dirname = path.dirname(fileURLToPath(import.meta.url));
const rootDir = path.resolve(__dirname, '../..');
const workspaces = [
  'packages/shared-types',
  'packages/i18n',
  'packages/core',
  'packages/ui',
  'packages/module-markdown',
  'packages/module-document',
  'packages/module-canvas',
  'packages/module-mindmap',
  'packages/module-database',
  'packages/mcp-server',
  'apps/desktop',
  'apps/web',
  'apps/mobile',
];

function tokenizeSpdx(expr) {
  const tokens = [];
  const regex = /\(|\)|[^\s()]+/g;
  let match;
  while ((match = regex.exec(expr)) !== null) {
    tokens.push(match[0]);
  }
  return tokens;
}

function isLicenseAllowed(licenseField) {
  if (!licenseField) return false;
  const raw = typeof licenseField === 'string' ? licenseField : licenseField.type;
  if (!raw || typeof raw !== 'string') return false;

  const tokens = tokenizeSpdx(raw.trim());
  if (tokens.length === 0) return false;
  let cursor = 0;

  // 递归下降解析标准 SPDX 表达式：支持括号、OR、AND、WITH
  // 优先级：() > WITH > AND > OR
  function parseOr() {
    let left = parseAnd();
    while (cursor < tokens.length && tokens[cursor].toUpperCase() === 'OR') {
      cursor += 1;
      const right = parseAnd();
      left = left || right;
    }
    return left;
  }

  function parseAnd() {
    let left = parseAtom();
    while (cursor < tokens.length && tokens[cursor].toUpperCase() === 'AND') {
      cursor += 1;
      const right = parseAtom();
      left = left && right;
    }
    return left;
  }

  function parseAtom() {
    if (cursor >= tokens.length) return false;
    const tok = tokens[cursor];
    if (tok === '(') {
      cursor += 1;
      const val = parseOr();
      if (cursor >= tokens.length || tokens[cursor] !== ')') {
        return false;
      }
      cursor += 1;
      return val;
    }
    if (tok === ')' || tok.toUpperCase() === 'AND' || tok.toUpperCase() === 'OR') {
      return false;
    }
    cursor += 1;
    let allowed = ALLOWED_LICENSE_TOKENS.has(tok);
    // 处理 "Apache-2.0 WITH LLVM-exception" 形式，以主许可证为准
    if (cursor < tokens.length && tokens[cursor].toUpperCase() === 'WITH') {
      cursor += 1;
      if (cursor >= tokens.length) return false;
      cursor += 1; // 跳过 exception 标识
    }
    return allowed;
  }

  const result = parseOr();
  return cursor === tokens.length && result;
}

let auditedCount = 0;
const violations = [];
const checked = new Set();

for (const ws of workspaces) {
  const pkgPath = path.join(rootDir, ws, 'package.json');
  if (!fs.existsSync(pkgPath)) continue;
  const pkg = JSON.parse(fs.readFileSync(pkgPath, 'utf8'));
  const deps = { ...(pkg.dependencies ?? {}) };

  for (const depName of Object.keys(deps)) {
    if (depName.startsWith('@sedge/')) continue;
    if (FORBIDDEN_PACKAGES.has(depName)) {
      violations.push(`${ws}: 禁止引入依赖 ${depName} (${FORBIDDEN_PACKAGES.get(depName)})`);
      continue;
    }

    const depPkgPath = path.join(rootDir, ws, 'node_modules', depName, 'package.json');
    const fallbackPath = path.join(rootDir, 'node_modules', depName, 'package.json');
    const resolvedPath = fs.existsSync(depPkgPath) ? depPkgPath : fallbackPath;

    if (!fs.existsSync(resolvedPath)) continue;
    const key = `${depName}@${resolvedPath}`;
    if (checked.has(key)) continue;
    checked.add(key);

    const depPkg = JSON.parse(fs.readFileSync(resolvedPath, 'utf8'));
    auditedCount += 1;
    if (!isLicenseAllowed(depPkg.license)) {
      violations.push(
        `${ws} -> ${depName}@${depPkg.version}: 许可证 "${depPkg.license ?? 'UNKNOWN'}" 不在商业友好白名单内`
      );
    }
  }
}

if (violations.length > 0) {
  console.error('[Sedge License Audit] 检测到不合规依赖:');
  for (const v of violations) console.error(`  - ${v}`);
  process.exit(1);
}

console.log(`[Sedge License Audit] 通过: 已审计 ${auditedCount} 项直接生产依赖，均符合宽松商用开源协议。`);
