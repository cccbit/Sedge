import fs from 'node:fs/promises';
import os from 'node:os';
import path from 'node:path';
import { describe, expect, it } from 'vitest';
import { SedgeReadOnlyMcpServer } from '../server';
import { NodeVaultDataSource } from '../vault-source';

describe('Sedge local controlled read-only MCP server', () => {
  it('enforces default-off guard, read-only tools, blocked folder filtering, and audit log persistence', async () => {
    const tmpDir = await fs.mkdtemp(path.join(os.tmpdir(), 'sedge-mcp-test-'));
    try {
      await fs.mkdir(path.join(tmpDir, 'notes', '公开笔记'), { recursive: true });
      await fs.mkdir(path.join(tmpDir, 'notes', '私人日记'), { recursive: true });

      await fs.writeFile(
        path.join(tmpDir, 'notes', '公开笔记', '架构总览.md'),
        '# 架构总览\n\n本地优先知识空间与 MCP 只读接入',
        'utf8'
      );
      await fs.writeFile(
        path.join(tmpDir, 'notes', '私人日记', '秘密.md'),
        '# 秘密\n\n绝对禁止被 AI 或 MCP 读取',
        'utf8'
      );

      const source = new NodeVaultDataSource(tmpDir);

      // 1. 默认关闭状态下应物理拒绝读取与列举
      const disabledServer = new SedgeReadOnlyMcpServer({ source });
      const initRes = await disabledServer.handleRequest({
        jsonrpc: '2.0',
        id: 1,
        method: 'initialize',
      });
      expect(initRes.error).toBeUndefined();

      const deniedList = await disabledServer.handleRequest({
        jsonrpc: '2.0',
        id: 2,
        method: 'tools/call',
        params: { name: 'list_documents', arguments: {} },
      });
      expect(deniedList.error).toBeDefined();
      expect(deniedList.error?.message).toContain('默认关闭');

      // 2. 显式开启只读授权并屏蔽「私人日记」目录
      const server = new SedgeReadOnlyMcpServer({
        source,
        policy: {
          enabled: true,
          accessMode: 'read-only',
          allowExternalCloudTransmission: false,
          deniedPathPrefixes: ['私人日记'],
        },
        onAuditEntries: (entries) => source.appendAuditLog(entries),
      });

      const listRes = await server.handleRequest({
        jsonrpc: '2.0',
        id: 3,
        method: 'tools/call',
        params: { name: 'list_documents', arguments: {} },
      });
      expect(listRes.error).toBeUndefined();
      const listedText = (listRes.result as { content: Array<{ text: string }> }).content[0]!.text;
      expect(listedText).toContain('架构总览.md');
      expect(listedText).not.toContain('秘密.md');

      // 3. 尝试直接读取被屏蔽目录的文档必须被 DataAccessGuard 拒绝
      const blockedRead = await server.handleRequest({
        jsonrpc: '2.0',
        id: 4,
        method: 'tools/call',
        params: {
          name: 'read_document_semantic',
          arguments: { relativePath: '私人日记/秘密.md' },
        },
      });
      expect(blockedRead.error).toBeDefined();

      // 4. 读取已授权文档的语义视图成功，并验证审计日志落盘
      const okRead = await server.handleRequest({
        jsonrpc: '2.0',
        id: 5,
        method: 'tools/call',
        params: {
          name: 'read_document_semantic',
          arguments: { relativePath: '公开笔记/架构总览.md' },
        },
      });
      expect(okRead.error).toBeUndefined();
      const semanticText = (okRead.result as { content: Array<{ text: string }> }).content[0]!.text;
      expect(semanticText).toContain('本地优先知识空间');

      const auditLogPath = path.join(tmpDir, '.sedge', 'config', 'data-access-audit.jsonl');
      const auditRaw = await fs.readFile(auditLogPath, 'utf8');
      expect(auditRaw).toContain('公开笔记/架构总览.md');
    } finally {
      await fs.rm(tmpDir, { recursive: true, force: true });
    }
  });
});
