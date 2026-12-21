/**
 * 纯 TypeScript 标准 ZIP (Store + IEEE CRC32) 打包与解包器：
 * 零外部依赖，支持 UTF-8 中文路径，用于 Web 端与移动端整库导出与恢复校验。
 */

const CRC32_TABLE = (() => {
  const table = new Uint32Array(256);
  for (let i = 0; i < 256; i += 1) {
    let c = i;
    for (let k = 0; k < 8; k += 1) {
      c = (c & 1) !== 0 ? 0xedb88320 ^ (c >>> 1) : c >>> 1;
    }
    table[i] = c >>> 0;
  }
  return table;
})();

export function crc32(bytes: Uint8Array): number {
  let crc = 0xffffffff;
  for (let i = 0; i < bytes.length; i += 1) {
    crc = CRC32_TABLE[(crc ^ bytes[i]!) & 0xff]! ^ (crc >>> 8);
  }
  return (crc ^ 0xffffffff) >>> 0;
}

export interface ZipArchiveEntry {
  readonly path: string;
  readonly data: Uint8Array;
}

export function encodeZipStore(entries: readonly ZipArchiveEntry[]): Uint8Array {
  const enc = new TextEncoder();
  const localParts: Uint8Array[] = [];
  const centralParts: Uint8Array[] = [];
  let offset = 0;

  for (const entry of entries) {
    const nameBytes = enc.encode(entry.path.replace(/\\/g, '/'));
    const data = entry.data;
    const checksum = crc32(data);
    const size = data.byteLength;

    const localHeader = new Uint8Array(30 + nameBytes.length);
    const lv = new DataView(localHeader.buffer);
    lv.setUint32(0, 0x04034b50, true);
    lv.setUint16(4, 20, true);
    lv.setUint16(6, 0x0800, true); // UTF-8
    lv.setUint16(8, 0, true); // Store
    lv.setUint32(14, checksum, true);
    lv.setUint32(18, size, true);
    lv.setUint32(22, size, true);
    lv.setUint16(26, nameBytes.length, true);
    localHeader.set(nameBytes, 30);

    localParts.push(localHeader, data);

    const cdHeader = new Uint8Array(46 + nameBytes.length);
    const cv = new DataView(cdHeader.buffer);
    cv.setUint32(0, 0x02014b50, true);
    cv.setUint16(4, 20, true);
    cv.setUint16(6, 20, true);
    cv.setUint16(8, 0x0800, true);
    cv.setUint16(10, 0, true);
    cv.setUint32(16, checksum, true);
    cv.setUint32(20, size, true);
    cv.setUint32(24, size, true);
    cv.setUint16(28, nameBytes.length, true);
    cv.setUint32(42, offset, true);
    cdHeader.set(nameBytes, 46);

    centralParts.push(cdHeader);
    offset += localHeader.byteLength + data.byteLength;
  }

  const cdOffset = offset;
  let cdSize = 0;
  for (const part of centralParts) cdSize += part.byteLength;

  const eocd = new Uint8Array(22);
  const ev = new DataView(eocd.buffer);
  ev.setUint32(0, 0x06054b50, true);
  ev.setUint16(8, entries.length, true);
  ev.setUint16(10, entries.length, true);
  ev.setUint32(12, cdSize, true);
  ev.setUint32(16, cdOffset, true);

  const totalSize = cdOffset + cdSize + eocd.byteLength;
  const out = new Uint8Array(totalSize);
  let cursor = 0;
  for (const p of localParts) {
    out.set(p, cursor);
    cursor += p.byteLength;
  }
  for (const p of centralParts) {
    out.set(p, cursor);
    cursor += p.byteLength;
  }
  out.set(eocd, cursor);
  return out;
}

export function decodeZipStore(bytes: Uint8Array): ZipArchiveEntry[] {
  const MAX_ENTRIES = 50_000;
  const dec = new TextDecoder('utf-8');
  const view = new DataView(bytes.buffer, bytes.byteOffset, bytes.byteLength);
  const out: ZipArchiveEntry[] = [];
  let pos = 0;

  while (pos + 4 <= bytes.byteLength) {
    const sig = view.getUint32(pos, true);
    if (sig === 0x02014b50 || sig === 0x06054b50) break;
    if (sig !== 0x04034b50) {
      throw new Error(`ZIP 文件头签名无效 (offset=${pos})`);
    }
    if (out.length >= MAX_ENTRIES) {
      throw new Error(`ZIP 条目数超出上限 (${MAX_ENTRIES})`);
    }
    if (pos + 30 > bytes.byteLength) {
      throw new Error('ZIP 本地文件头截断');
    }
    const method = view.getUint16(pos + 8, true);
    if (method !== 0) {
      throw new Error(`仅支持未压缩(Store)标准 ZIP 归档，检测到方法 ${method}`);
    }
    const expectedCrc = view.getUint32(pos + 14, true);
    const compSize = view.getUint32(pos + 18, true);
    const nameLen = view.getUint16(pos + 26, true);
    const extraLen = view.getUint16(pos + 28, true);

    const nameStart = pos + 30;
    const dataStart = nameStart + nameLen + extraLen;
    const dataEnd = dataStart + compSize;
    if (dataStart < pos + 30 || dataEnd < dataStart || dataEnd > bytes.byteLength) {
      throw new Error('ZIP 条目数据越界');
    }

    const path = dec.decode(bytes.subarray(nameStart, nameStart + nameLen));
    const data = bytes.slice(dataStart, dataEnd);
    if (crc32(data) !== expectedCrc) {
      throw new Error(`ZIP 条目 CRC32 校验失败: ${path}`);
    }
    out.push({ path, data });
    pos = dataEnd;
  }

  return out;
}

export function uint8ArrayToBase64(bytes: Uint8Array): string {
  const CHUNK_SIZE = 0x8000;
  const chunks: string[] = [];
  for (let i = 0; i < bytes.length; i += CHUNK_SIZE) {
    const slice = bytes.subarray(i, Math.min(i + CHUNK_SIZE, bytes.length));
    chunks.push(String.fromCharCode(...slice));
  }
  return btoa(chunks.join(''));
}

export function base64ToUint8Array(base64: string): Uint8Array {
  const binary = atob(base64);
  const bytes = new Uint8Array(binary.length);
  for (let i = 0; i < binary.length; i += 1) {
    bytes[i] = binary.charCodeAt(i);
  }
  return bytes;
}
