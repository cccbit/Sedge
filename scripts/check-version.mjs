import { readFileSync } from 'node:fs';
import { resolve } from 'node:path';

const root = process.cwd();

function readJsonVersion(relPath) {
  const full = resolve(root, relPath);
  const data = JSON.parse(readFileSync(full, 'utf8'));
  return { file: relPath, version: String(data.version ?? '').trim() };
}

function readCargoVersion(relPath) {
  const full = resolve(root, relPath);
  const raw = readFileSync(full, 'utf8');
  const match = /^version\s*=\s*"([^"]+)"/m.exec(raw);
  return { file: relPath, version: match ? match[1].trim() : '' };
}

const entries = [
  readJsonVersion('package.json'),
  readJsonVersion('apps/desktop/package.json'),
  readJsonVersion('apps/desktop/src-tauri/tauri.conf.json'),
  readCargoVersion('apps/desktop/src-tauri/Cargo.toml'),
];

const expected = entries[0]?.version;
let failed = false;

if (!expected) {
  console.error('ERROR: 根目录 package.json 缺少 version 字段');
  process.exit(1);
}

for (const entry of entries) {
  if (entry.version !== expected) {
    console.error(`ERROR: 版本号不一致 — ${entry.file} (${entry.version}) != package.json (${expected})`);
    failed = true;
  }
}

const tagArgIdx = process.argv.indexOf('--tag');
if (tagArgIdx >= 0 && process.argv[tagArgIdx + 1]) {
  const normalizedTag = process.argv[tagArgIdx + 1].trim().replace(/^v/, '');
  if (normalizedTag !== expected) {
    console.error(`ERROR: Git tag (${normalizedTag}) 与项目版本号 (${expected}) 不一致`);
    failed = true;
  }
}

if (failed) {
  process.exit(1);
}

console.log(`OK: 全部 ${entries.length} 处版本号一致 (${expected})`);
