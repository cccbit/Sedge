import fs from 'node:fs/promises';
import path from 'node:path';
import {
  inferContentKindFromPath,
  normalizeRelativePath,
  stripContentExtension,
  type WorkspaceDataSource,
} from '@sedge/core';
import type { ContentKind, DataAccessAuditEntry, WorkspaceNode } from '@sedge/shared-types';

/**
 * Node 本地 Vault 只读数据源适配器（专供本地 MCP Server 使用，严禁写操作）：
 * 仅从 `<vaultRoot>/notes/` 读取开放数据真值，并将访问审计追加写入
 * `.sedge/config/data-access-audit.jsonl`。
 */
export class NodeVaultDataSource implements WorkspaceDataSource {
  constructor(private readonly vaultRoot: string) {}

  private notesDir(): string {
    return this.vaultRoot;
  }

  async listTree(): Promise<WorkspaceNode[]> {
    const walk = async (dir: string, relPrefix: string): Promise<WorkspaceNode[]> => {
      let entries;
      try {
        entries = await fs.readdir(dir, { withFileTypes: true });
      } catch {
        return [];
      }

      const nodes: WorkspaceNode[] = [];
      for (const entry of entries) {
        if (entry.isSymbolicLink() || entry.name.startsWith('.')) continue;
        const full = path.join(dir, entry.name);
        const rel = relPrefix ? `${relPrefix}/${entry.name}` : entry.name;
        let stat;
        try {
          stat = await fs.lstat(full);
        } catch {
          continue;
        }
        if (stat.isSymbolicLink()) continue;

        if (entry.isDirectory()) {
          if (entry.name.toLowerCase().endsWith('.table')) {
            nodes.push({
              relativePath: rel,
              name: stripContentExtension(entry.name),
              fileName: entry.name,
              nodeType: 'document',
              contentKind: 'database',
              sizeBytes: stat.size,
              updatedAtMs: Math.round(stat.mtimeMs),
              createdAtMs: Math.round(stat.birthtimeMs),
            });
          } else {
            nodes.push({
              relativePath: rel,
              name: entry.name,
              fileName: entry.name,
              nodeType: 'folder',
              sizeBytes: 0,
              updatedAtMs: Math.round(stat.mtimeMs),
              createdAtMs: Math.round(stat.birthtimeMs),
              children: await walk(full, rel),
            });
          }
        } else if (entry.isFile()) {
          const kind = inferContentKindFromPath(rel);
          if (kind) {
            nodes.push({
              relativePath: rel,
              name: stripContentExtension(entry.name),
              fileName: entry.name,
              nodeType: 'document',
              contentKind: kind,
              sizeBytes: stat.size,
              updatedAtMs: Math.round(stat.mtimeMs),
              createdAtMs: Math.round(stat.birthtimeMs),
            });
          }
        }
      }
      return nodes;
    };

    return walk(this.notesDir(), '');
  }

  async readRawDocument(relativePath: string): Promise<string> {
    const clean = normalizeRelativePath(relativePath);
    if (!clean || clean.split('/').some((seg) => seg.startsWith('.'))) {
      throw new Error(`非法或受保护隐藏路径访问被拒绝: ${relativePath}`);
    }
    const notesRootReal = await fs.realpath(this.notesDir());
    const candidate = path.resolve(notesRootReal, clean);
    const realTarget = await fs.realpath(candidate);
    const isWin = process.platform === 'win32';
    const rootCmp = isWin ? notesRootReal.toLowerCase() : notesRootReal;
    const targetCmp = isWin ? realTarget.toLowerCase() : realTarget;
    if (targetCmp !== rootCmp && !targetCmp.startsWith(`${rootCmp}${path.sep}`)) {
      throw new Error(`越界或符号链接逃逸路径被拒绝: ${relativePath}`);
    }

    const stat = await fs.stat(realTarget);
    if (stat.isDirectory() && clean.toLowerCase().endsWith('.table')) {
      const schemaRaw = await fs.readFile(path.join(realTarget, 'schema.json'), 'utf8');
      const recordsRaw = await fs
        .readFile(path.join(realTarget, 'records.jsonl'), 'utf8')
        .catch(() => '');
      const records: unknown[] = [];
      for (const line of recordsRaw.split(/\r?\n/)) {
        const trimmed = line.trim();
        if (!trimmed) continue;
        try {
          records.push(JSON.parse(trimmed) as unknown);
        } catch {
          // 跳过单行损坏记录以保证其余数据可读
        }
      }
      return JSON.stringify({ schema: JSON.parse(schemaRaw) as unknown, records });
    }
    return fs.readFile(realTarget, 'utf8');
  }

  async searchRaw(
    keyword: string,
    options?: { contentKinds?: ContentKind[]; limit?: number }
  ): Promise<
    Array<{
      relativePath: string;
      title: string;
      contentKind: ContentKind;
      snippet: string;
    }>
  > {
    const tree = await this.listTree();
    const flat: WorkspaceNode[] = [];
    const flatten = (list: readonly WorkspaceNode[]) => {
      for (const n of list) {
        if (n.nodeType === 'document') flat.push(n);
        if (n.children?.length) flatten(n.children);
      }
    };
    flatten(tree);

    const q = keyword.trim().toLowerCase();
    const limit = options?.limit ?? 20;
    if (limit <= 0) return [];
    const hits: Array<{
      relativePath: string;
      title: string;
      contentKind: ContentKind;
      snippet: string;
    }> = [];

    for (const doc of flat) {
      const kind = doc.contentKind ?? inferContentKindFromPath(doc.relativePath);
      if (!kind) continue;
      if (options?.contentKinds?.length && !options.contentKinds.includes(kind)) continue;
      const raw = await this.readRawDocument(doc.relativePath).catch(() => '');
      const idx = q ? raw.toLowerCase().indexOf(q) : 0;
      const titleMatch = q ? doc.name.toLowerCase().includes(q) : true;
      if (titleMatch || idx >= 0) {
        const start = Math.max(0, idx - 24);
        hits.push({
          relativePath: doc.relativePath,
          title: doc.name,
          contentKind: kind,
          snippet: raw.slice(start, start + 140).replace(/\s+/g, ' '),
        });
      }
      if (hits.length >= limit) break;
    }

    return hits;
  }

  async appendAuditLog(entries: readonly DataAccessAuditEntry[]): Promise<void> {
    if (entries.length === 0) return;
    const auditFile = path.join(this.vaultRoot, '.sedge', 'config', 'data-access-audit.jsonl');
    await fs.mkdir(path.dirname(auditFile), { recursive: true });
    const lines = `${entries.map((e) => JSON.stringify(e)).join('\n')}\n`;
    await fs.appendFile(auditFile, lines, 'utf8');
  }
}
