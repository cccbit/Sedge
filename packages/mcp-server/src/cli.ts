#!/usr/bin/env node
import readline from 'node:readline';
import { SedgeReadOnlyMcpServer, type JsonRpcRequest } from './server';
import { NodeVaultDataSource } from './vault-source';

function parseArgs(argv: string[]) {
  let vaultPath = '';
  let enabled = false;
  const blockedFolders: string[] = [];

  for (let i = 0; i < argv.length; i += 1) {
    const arg = argv[i];
    if (arg === '--vault' && argv[i + 1]) {
      vaultPath = argv[i + 1]!;
      i += 1;
    } else if (arg === '--enable-readonly-access') {
      enabled = true;
    } else if (arg === '--block-folder' && argv[i + 1]) {
      blockedFolders.push(argv[i + 1]!);
      i += 1;
    }
  }
  return { vaultPath, enabled, blockedFolders };
}

async function main() {
  const { vaultPath, enabled, blockedFolders } = parseArgs(process.argv.slice(2));
  if (!vaultPath) {
    process.stderr.write(
      '用法: sedge-mcp --vault <Vault根目录> [--enable-readonly-access] [--block-folder 私人日记]\n'
    );
    process.exit(1);
  }

  const source = new NodeVaultDataSource(vaultPath);
  const server = new SedgeReadOnlyMcpServer({
    source,
    policy: {
      enabled,
      accessMode: 'read-only',
      allowExternalCloudTransmission: false,
      deniedPathPrefixes: blockedFolders,
    },
    onAuditEntries: (entries) => source.appendAuditLog(entries),
  });

  const rl = readline.createInterface({ input: process.stdin, crlfDelay: Infinity });
  for await (const line of rl) {
    const trimmed = line.trim();
    if (!trimmed) continue;
    try {
      const parsed = JSON.parse(trimmed) as unknown;
      if (!parsed || typeof parsed !== 'object' || Array.isArray(parsed)) {
        process.stdout.write(
          `${JSON.stringify({
            jsonrpc: '2.0',
            id: null,
            error: { code: -32600, message: '无效的 JSON-RPC 请求对象' },
          })}\n`
        );
        continue;
      }
      const res = await server.handleRequest(parsed as JsonRpcRequest);
      if (res !== null) {
        process.stdout.write(`${JSON.stringify(res)}\n`);
      }
    } catch (err) {
      process.stdout.write(
        `${JSON.stringify({
          jsonrpc: '2.0',
          id: null,
          error: { code: -32700, message: `JSON-RPC 解析错误: ${String(err)}` },
        })}\n`
      );
    }
  }
}

void main();
