import type {
  S3SyncConfig,
  SyncManifestV1,
  SyncRemoteConfig,
  WebDavSyncConfig,
} from '@sedge/shared-types';
import { t } from '@sedge/i18n';
import { normalizeRelativePath } from '../workspace/paths';
import { bytesToHex, hmacSha256BytesSync, sha256Hex } from './hash';

const SYNC_TEXT_ENCODER = new TextEncoder();
const DEFAULT_FETCH_TIMEOUT_MS = 30_000;

function fetchWithTimeout(url: string, init: RequestInit): Promise<Response> {
  if (typeof AbortSignal !== 'undefined' && typeof AbortSignal.timeout === 'function' && !init.signal) {
    return fetch(url, { ...init, signal: AbortSignal.timeout(DEFAULT_FETCH_TIMEOUT_MS) });
  }
  return fetch(url, init);
}

function parseValidatedManifest(text: string): SyncManifestV1 {
  const parsed = JSON.parse(text) as Partial<SyncManifestV1>;
  if (!parsed || typeof parsed !== 'object' || typeof parsed.schemaVersion !== 'number') {
    throw new Error(t('core:sync.errors.manifestMissingSchemaVersion'));
  }
  if (parsed.schemaVersion > 1) {
    throw new Error(
      t('core:sync.errors.manifestUnsupportedVersion', { version: parsed.schemaVersion })
    );
  }
  if (!parsed.entries || typeof parsed.entries !== 'object' || Array.isArray(parsed.entries)) {
    throw new Error(t('core:sync.errors.manifestMissingEntries'));
  }
  return parsed as SyncManifestV1;
}

export interface RemoteManifestReadResult {
  readonly manifest: SyncManifestV1 | null;
  readonly etag?: string;
}

export interface SyncRemoteProvider {
  readonly providerName: string;
  testConnection(): Promise<{ ok: boolean; message: string }>;
  getRemoteManifest(): Promise<RemoteManifestReadResult>;
  putRemoteManifest(manifest: SyncManifestV1, expectedEtag?: string): Promise<{ etag?: string }>;
  getFile(relativePath: string): Promise<string | null>;
  putFile(relativePath: string, content: string): Promise<void>;
  deleteFile(relativePath: string): Promise<void>;
}

const REMOTE_MANIFEST_FILE = '.sedge-sync-manifest.json';

function normalizeBaseUrl(url: string): string {
  return url.replace(/\/+$/, '');
}

function encodeRfc3986Segment(seg: string): string {
  return encodeURIComponent(seg).replace(
    /[!'()*]/g,
    (c) => `%${c.charCodeAt(0).toString(16).toUpperCase()}`
  );
}

function encodePathSegments(path: string): string {
  const clean = normalizeRelativePath(path);
  if (!clean) return '';
  return clean
    .split('/')
    .filter(Boolean)
    .map(encodeRfc3986Segment)
    .join('/');
}

/**
 * WebDAV 同步适配层：
 * 不依赖高延迟递归 PROPFIND 遍历整棵目录，而是维护远端状态清单 `.sedge-sync-manifest.json`，
 * 按需 MKCOL 建目录并支持受控并发读写，兼容 NAS / Nextcloud / 坚果云等标准 WebDAV 服务。
 */
export class WebDavSyncProvider implements SyncRemoteProvider {
  readonly providerName = 'webdav';
  private readonly authHeader: string;
  private readonly baseUrl: string;
  private readonly createdDirs = new Set<string>();
  private readonly creatingDirs = new Map<string, Promise<void>>();

  constructor(private readonly config: WebDavSyncConfig) {
    const utf8 = SYNC_TEXT_ENCODER.encode(`${config.username}:${config.password}`);
    let binary = '';
    for (let i = 0; i < utf8.length; i += 1) {
      binary += String.fromCharCode(utf8[i]!);
    }
    this.authHeader = `Basic ${btoa(binary)}`;
    const base = normalizeBaseUrl(config.endpointUrl);
    const sub = config.remoteBasePath ? `/${encodePathSegments(config.remoteBasePath)}` : '';
    this.baseUrl = `${base}${sub}`;
  }

  private fileUrl(relativePath: string): string {
    return `${this.baseUrl}/${encodePathSegments(relativePath)}`;
  }

  private async mkcolOnce(cacheKey: string, url: string, label: string): Promise<void> {
    if (this.createdDirs.has(cacheKey)) return;
    const inflight = this.creatingDirs.get(cacheKey);
    if (inflight) {
      await inflight;
      return;
    }
    const task = (async () => {
      const res = await fetchWithTimeout(url, {
        method: 'MKCOL',
        headers: { Authorization: this.authHeader },
      });
      // 201 Created / 405 Method Not Allowed (已存在) / 301 / 200 均可继续；409 表示父目录缺失不可误缓存
      if (res.ok || res.status === 405 || res.status === 301) {
        this.createdDirs.add(cacheKey);
      } else {
        throw new Error(
          t('core:sync.errors.webdavMkcolFailed', { label, status: res.status })
        );
      }
    })().finally(() => {
      this.creatingDirs.delete(cacheKey);
    });
    this.creatingDirs.set(cacheKey, task);
    await task;
  }

  private async ensureBaseDir(): Promise<void> {
    if (!this.config.remoteBasePath || this.createdDirs.has('__base__')) return;
    const baseEndpoint = normalizeBaseUrl(this.config.endpointUrl);
    const baseParts = normalizeRelativePath(this.config.remoteBasePath).split('/').filter(Boolean);
    let acc = '';
    for (const part of baseParts) {
      acc = acc ? `${acc}/${part}` : part;
      const cacheKey = `__base__/${acc}`;
      await this.mkcolOnce(cacheKey, `${baseEndpoint}/${encodePathSegments(acc)}/`, acc);
    }
    this.createdDirs.add('__base__');
  }

  private async ensureParentDirs(relativePath: string): Promise<void> {
    await this.ensureBaseDir();
    const parts = normalizeRelativePath(relativePath).split('/').filter(Boolean);
    if (parts.length <= 1) return;
    let acc = '';
    for (let i = 0; i < parts.length - 1; i += 1) {
      acc = acc ? `${acc}/${parts[i]}` : parts[i]!;
      await this.mkcolOnce(acc, `${this.baseUrl}/${encodePathSegments(acc)}/`, acc);
    }
  }

  async testConnection(): Promise<{ ok: boolean; message: string }> {
    try {
      const res = await fetchWithTimeout(`${this.baseUrl}/`, {
        method: 'OPTIONS',
        headers: { Authorization: this.authHeader },
      });
      if (res.ok || res.status === 405 || res.status === 207) {
        return { ok: true, message: t('core:sync.messages.webdavConnected', { status: res.status }) };
      }
      return {
        ok: false,
        message: t('core:sync.errors.webdavUnexpectedResponse', {
          status: res.status,
          statusText: res.statusText,
        }),
      };
    } catch (err) {
      return {
        ok: false,
        message: t('core:sync.errors.webdavNetworkError', { error: String(err) }),
      };
    }
  }

  async getRemoteManifest(): Promise<RemoteManifestReadResult> {
    const res = await fetchWithTimeout(this.fileUrl(REMOTE_MANIFEST_FILE), {
      method: 'GET',
      headers: { Authorization: this.authHeader },
    });
    if (res.status === 404) {
      return { manifest: null };
    }
    if (!res.ok) {
      throw new Error(t('core:sync.errors.webdavFetchManifestFailed', { status: res.status }));
    }
    const text = await res.text();
    const etag = res.headers.get('etag') ?? undefined;
    return {
      manifest: parseValidatedManifest(text),
      ...(etag ? { etag } : {}),
    };
  }

  async putRemoteManifest(
    manifest: SyncManifestV1,
    expectedEtag?: string
  ): Promise<{ etag?: string }> {
    await this.ensureBaseDir();
    const headers: Record<string, string> = {
      Authorization: this.authHeader,
      'Content-Type': 'application/json; charset=utf-8',
    };
    if (expectedEtag) {
      headers['If-Match'] = expectedEtag;
    }
    const res = await fetchWithTimeout(this.fileUrl(REMOTE_MANIFEST_FILE), {
      method: 'PUT',
      headers,
      body: JSON.stringify(manifest, null, 2),
    });
    if (!res.ok) {
      throw new Error(t('core:sync.errors.webdavWriteManifestFailed', { status: res.status }));
    }
    const etag = res.headers.get('etag') ?? undefined;
    return etag ? { etag } : {};
  }

  async getFile(relativePath: string): Promise<string | null> {
    const res = await fetchWithTimeout(this.fileUrl(relativePath), {
      method: 'GET',
      headers: { Authorization: this.authHeader },
    });
    if (res.status === 404) return null;
    if (!res.ok) {
      throw new Error(
        t('core:sync.errors.webdavDownloadFailed', { path: relativePath, status: res.status })
      );
    }
    return res.text();
  }

  async putFile(relativePath: string, content: string): Promise<void> {
    await this.ensureParentDirs(relativePath);
    const res = await fetchWithTimeout(this.fileUrl(relativePath), {
      method: 'PUT',
      headers: {
        Authorization: this.authHeader,
        'Content-Type': 'application/octet-stream',
      },
      body: content,
    });
    if (!res.ok) {
      throw new Error(
        t('core:sync.errors.webdavUploadFailed', { path: relativePath, status: res.status })
      );
    }
  }

  async deleteFile(relativePath: string): Promise<void> {
    const res = await fetchWithTimeout(this.fileUrl(relativePath), {
      method: 'DELETE',
      headers: { Authorization: this.authHeader },
    });
    if (!res.ok && res.status !== 404) {
      throw new Error(
        t('core:sync.errors.webdavDeleteFailed', { path: relativePath, status: res.status })
      );
    }
  }
}

/**
 * S3 兼容对象存储同步适配层（AWS Signature V4 纯 TypeScript 实现，零外部重型 SDK）：
 * 兼容 AWS S3、Cloudflare R2、MinIO、阿里云 OSS 等标准对象存储，支持 ETag / If-Match 条件写入。
 */
export class S3CompatibleSyncProvider implements SyncRemoteProvider {
  readonly providerName = 's3';

  constructor(private readonly config: S3SyncConfig) {}

  private buildObjectKey(relativePath: string): string {
    const prefix = (this.config.keyPrefix ?? '').replace(/^\/+|\/+$/g, '');
    const clean = relativePath.replace(/^\/+/, '');
    return prefix ? `${prefix}/${clean}` : clean;
  }

  private async buildSignedRequest(
    method: 'GET' | 'PUT' | 'DELETE' | 'HEAD',
    objectKey: string,
    bodyText = '',
    extraHeaders: Record<string, string> = {}
  ): Promise<{ url: string; headers: Record<string, string> }> {
    const endpoint = new URL(this.config.endpointUrl);
    const encodedKey = encodePathSegments(objectKey);
    const pathStyle = this.config.forcePathStyle !== false;
    const basePathPrefix = endpoint.pathname.replace(/\/+$/, '');

    const host = pathStyle ? endpoint.host : `${this.config.bucket}.${endpoint.host}`;
    const canonicalUri = pathStyle
      ? `${basePathPrefix}/${encodeRfc3986Segment(this.config.bucket)}/${encodedKey}`
      : `${basePathPrefix}/${encodedKey}`;
    const url = `${endpoint.protocol}//${host}${canonicalUri}`;

    const now = new Date();
    const amzDate = now
      .toISOString()
      .replace(/[:-]|\.\d{3}/g, '');
    const dateStamp = amzDate.slice(0, 8);
    const payloadHash = await sha256Hex(bodyText);

    const headersLower: Record<string, string> = {
      host,
      'x-amz-content-sha256': payloadHash,
      'x-amz-date': amzDate,
    };
    for (const [k, v] of Object.entries(extraHeaders)) {
      headersLower[k.toLowerCase()] = v.trim().replace(/\s+/g, ' ');
    }

    const sortedKeys = Object.keys(headersLower).sort();
    const canonicalHeaders = sortedKeys.map((k) => `${k}:${headersLower[k]}\n`).join('');
    const signedHeaders = sortedKeys.join(';');

    const canonicalRequest = [
      method,
      canonicalUri,
      '',
      canonicalHeaders,
      signedHeaders,
      payloadHash,
    ].join('\n');

    const credentialScope = `${dateStamp}/${this.config.region}/s3/aws4_request`;
    const stringToSign = [
      'AWS4-HMAC-SHA256',
      amzDate,
      credentialScope,
      await sha256Hex(canonicalRequest),
    ].join('\n');

    const kDate = hmacSha256BytesSync(
      SYNC_TEXT_ENCODER.encode(`AWS4${this.config.secretAccessKey}`),
      SYNC_TEXT_ENCODER.encode(dateStamp)
    );
    const kRegion = hmacSha256BytesSync(kDate, SYNC_TEXT_ENCODER.encode(this.config.region));
    const kService = hmacSha256BytesSync(kRegion, SYNC_TEXT_ENCODER.encode('s3'));
    const kSigning = hmacSha256BytesSync(kService, SYNC_TEXT_ENCODER.encode('aws4_request'));
    const signature = bytesToHex(
      hmacSha256BytesSync(kSigning, SYNC_TEXT_ENCODER.encode(stringToSign))
    );

    const authorization = `AWS4-HMAC-SHA256 Credential=${this.config.accessKeyId}/${credentialScope}, SignedHeaders=${signedHeaders}, Signature=${signature}`;

    const finalHeaders: Record<string, string> = {
      ...extraHeaders,
      'x-amz-content-sha256': payloadHash,
      'x-amz-date': amzDate,
      Authorization: authorization,
    };

    return { url, headers: finalHeaders };
  }

  async testConnection(): Promise<{ ok: boolean; message: string }> {
    try {
      const req = await this.buildSignedRequest('HEAD', this.buildObjectKey(REMOTE_MANIFEST_FILE));
      const res = await fetchWithTimeout(req.url, { method: 'HEAD', headers: req.headers });
      if (res.ok || res.status === 404) {
        return { ok: true, message: t('core:sync.messages.s3Connected', { status: res.status }) };
      }
      return {
        ok: false,
        message: t('core:sync.errors.s3AuthOrBucketFailed', { status: res.status }),
      };
    } catch (err) {
      return {
        ok: false,
        message: t('core:sync.errors.s3ConnectionError', { error: String(err) }),
      };
    }
  }

  async getRemoteManifest(): Promise<RemoteManifestReadResult> {
    const req = await this.buildSignedRequest('GET', this.buildObjectKey(REMOTE_MANIFEST_FILE));
    const res = await fetchWithTimeout(req.url, { method: 'GET', headers: req.headers });
    if (res.status === 404) return { manifest: null };
    if (!res.ok) {
      throw new Error(t('core:sync.errors.s3FetchManifestFailed', { status: res.status }));
    }
    const text = await res.text();
    const etag = res.headers.get('etag') ?? undefined;
    return {
      manifest: parseValidatedManifest(text),
      ...(etag ? { etag } : {}),
    };
  }

  async putRemoteManifest(
    manifest: SyncManifestV1,
    expectedEtag?: string
  ): Promise<{ etag?: string }> {
    const body = JSON.stringify(manifest, null, 2);
    const extra: Record<string, string> = {
      'Content-Type': 'application/json; charset=utf-8',
    };
    if (expectedEtag) {
      extra['If-Match'] = expectedEtag;
    } else {
      extra['If-None-Match'] = '*';
    }
    const req = await this.buildSignedRequest('PUT', this.buildObjectKey(REMOTE_MANIFEST_FILE), body, extra);
    const res = await fetchWithTimeout(req.url, { method: 'PUT', headers: req.headers, body });
    if (!res.ok) {
      throw new Error(t('core:sync.errors.s3WriteManifestFailed', { status: res.status }));
    }
    const etag = res.headers.get('etag') ?? undefined;
    return etag ? { etag } : {};
  }

  async getFile(relativePath: string): Promise<string | null> {
    const req = await this.buildSignedRequest('GET', this.buildObjectKey(relativePath));
    const res = await fetchWithTimeout(req.url, { method: 'GET', headers: req.headers });
    if (res.status === 404) return null;
    if (!res.ok) {
      throw new Error(
        t('core:sync.errors.s3DownloadFailed', { path: relativePath, status: res.status })
      );
    }
    return res.text();
  }

  async putFile(relativePath: string, content: string): Promise<void> {
    const req = await this.buildSignedRequest('PUT', this.buildObjectKey(relativePath), content, {
      'Content-Type': 'application/octet-stream',
    });
    const res = await fetchWithTimeout(req.url, { method: 'PUT', headers: req.headers, body: content });
    if (!res.ok) {
      throw new Error(
        t('core:sync.errors.s3UploadFailed', { path: relativePath, status: res.status })
      );
    }
  }

  async deleteFile(relativePath: string): Promise<void> {
    const req = await this.buildSignedRequest('DELETE', this.buildObjectKey(relativePath));
    const res = await fetchWithTimeout(req.url, { method: 'DELETE', headers: req.headers });
    if (!res.ok && res.status !== 404) {
      throw new Error(
        t('core:sync.errors.s3DeleteFailed', { path: relativePath, status: res.status })
      );
    }
  }
}

/**
 * 内存模拟远端仓库（用于单元测试与本地多设备离线并发冲突演练）
 */
export class MemorySyncRemoteProvider implements SyncRemoteProvider {
  readonly providerName = 'memory';
  private manifest: SyncManifestV1 | null = null;
  private etagCounter = 0;
  private currentEtag: string | undefined;
  private readonly files = new Map<string, string>();

  async testConnection(): Promise<{ ok: boolean; message: string }> {
    return { ok: true, message: 'Memory remote ready' };
  }

  async getRemoteManifest(): Promise<RemoteManifestReadResult> {
    return {
      manifest: this.manifest ? (JSON.parse(JSON.stringify(this.manifest)) as SyncManifestV1) : null,
      ...(this.currentEtag ? { etag: this.currentEtag } : {}),
    };
  }

  async putRemoteManifest(
    manifest: SyncManifestV1,
    expectedEtag?: string
  ): Promise<{ etag?: string }> {
    if (expectedEtag && this.currentEtag && expectedEtag !== this.currentEtag) {
      throw new Error('HTTP 412 Precondition Failed: ETag mismatch');
    }
    this.manifest = JSON.parse(JSON.stringify(manifest)) as SyncManifestV1;
    this.etagCounter += 1;
    this.currentEtag = `"etag-${this.etagCounter}"`;
    return { etag: this.currentEtag };
  }

  async getFile(relativePath: string): Promise<string | null> {
    return this.files.get(relativePath) ?? null;
  }

  async putFile(relativePath: string, content: string): Promise<void> {
    this.files.set(relativePath, content);
  }

  async deleteFile(relativePath: string): Promise<void> {
    this.files.delete(relativePath);
  }

  snapshotFiles(): Record<string, string> {
    return Object.fromEntries(this.files.entries());
  }
}

export function createSyncRemoteProvider(config: SyncRemoteConfig): SyncRemoteProvider {
  if (config.provider === 'webdav') {
    return new WebDavSyncProvider(config);
  }
  return new S3CompatibleSyncProvider(config);
}
