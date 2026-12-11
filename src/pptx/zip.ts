/**
 * Minimal, dependency-free ZIP reader for PPTX (OPC) packages.
 *
 * Only what a .pptx needs: the central directory index and per-entry `stored`
 * (method 0) or `deflate` (method 8) payloads. Decompression uses the browser's
 * `DecompressionStream('deflate-raw')`, available in every Chromium build the
 * Desktop client ships.
 */

const END_OF_CENTRAL_DIRECTORY = 0x06054b50;
const CENTRAL_DIRECTORY_HEADER = 0x02014b50;
const LOCAL_FILE_HEADER = 0x04034b50;

export interface ZipIndexEntry {
  readonly path: string;
  readonly method: number;
  readonly compressedSize: number;
  readonly size: number;
  readonly offset: number;
}

async function drain(stream: ReadableStream<Uint8Array>): Promise<Uint8Array> {
  const reader = stream.getReader();
  const chunks: Uint8Array[] = [];
  let total = 0;
  for (;;) {
    const { done, value } = await reader.read();
    if (done) break;
    if (value !== undefined) {
      chunks.push(value);
      total += value.byteLength;
    }
  }
  const out = new Uint8Array(total);
  let at = 0;
  for (const chunk of chunks) {
    out.set(chunk, at);
    at += chunk.byteLength;
  }
  return out;
}

export class ZipArchive {
  private readonly bytes: Uint8Array;
  private readonly entries = new Map<string, ZipIndexEntry>();
  private readonly decoded = new Map<string, Promise<Uint8Array>>();

  private constructor(bytes: Uint8Array) {
    this.bytes = bytes;
  }

  /** Index a ZIP container; throws when `buffer` is not a readable ZIP. */
  static open(buffer: ArrayBuffer): ZipArchive {
    const archive = new ZipArchive(new Uint8Array(buffer));
    archive.readCentralDirectory();
    return archive;
  }

  get paths(): string[] {
    return [...this.entries.keys()];
  }

  has(path: string): boolean {
    return this.entries.has(path);
  }

  async read(path: string): Promise<Uint8Array> {
    const cached = this.decoded.get(path);
    if (cached !== undefined) return cached;
    const pending = this.extract(path);
    this.decoded.set(path, pending);
    try {
      return await pending;
    } catch (error) {
      this.decoded.delete(path);
      throw error;
    }
  }

  async text(path: string): Promise<string> {
    return new TextDecoder('utf-8').decode(await this.read(path));
  }

  private readCentralDirectory(): void {
    const view = new DataView(this.bytes.buffer, this.bytes.byteOffset, this.bytes.byteLength);
    const length = this.bytes.byteLength;
    const lowest = Math.max(0, length - 65557);
    let eocd = -1;
    for (let at = length - 22; at >= lowest; at -= 1) {
      if (view.getUint32(at, true) === END_OF_CENTRAL_DIRECTORY) {
        eocd = at;
        break;
      }
    }
    if (eocd < 0) throw new Error('这不是有效的 PPTX 文件（缺少 ZIP 目录）');

    const count = view.getUint16(eocd + 10, true);
    let at = view.getUint32(eocd + 16, true);
    const decoder = new TextDecoder('utf-8');

    for (let index = 0; index < count; index += 1) {
      if (at + 46 > length || view.getUint32(at, true) !== CENTRAL_DIRECTORY_HEADER) break;
      const method = view.getUint16(at + 10, true);
      const compressedSize = view.getUint32(at + 20, true);
      const size = view.getUint32(at + 24, true);
      const nameLength = view.getUint16(at + 28, true);
      const extraLength = view.getUint16(at + 30, true);
      const commentLength = view.getUint16(at + 32, true);
      const offset = view.getUint32(at + 42, true);
      const name = decoder.decode(this.bytes.subarray(at + 46, at + 46 + nameLength));
      const zip64 = compressedSize === 0xffffffff || size === 0xffffffff || offset === 0xffffffff;
      if (!zip64 && name.length > 0) {
        this.entries.set(name, { path: name, method, compressedSize, size, offset });
      }
      at += 46 + nameLength + extraLength + commentLength;
    }

    if (this.entries.size === 0) throw new Error('这不是有效的 PPTX 文件（ZIP 目录为空）');
  }

  private async extract(path: string): Promise<Uint8Array> {
    const entry = this.entries.get(path);
    if (entry === undefined) throw new Error(`PPTX 中缺少部件：${path}`);

    const view = new DataView(this.bytes.buffer, this.bytes.byteOffset, this.bytes.byteLength);
    if (view.getUint32(entry.offset, true) !== LOCAL_FILE_HEADER) {
      throw new Error(`PPTX 部件已损坏：${path}`);
    }
    const nameLength = view.getUint16(entry.offset + 26, true);
    const extraLength = view.getUint16(entry.offset + 28, true);
    const start = entry.offset + 30 + nameLength + extraLength;
    const raw = this.bytes.subarray(start, start + entry.compressedSize);

    if (entry.method === 0) return raw.slice();
    if (entry.method !== 8) throw new Error(`PPTX 使用了不支持的压缩方式 ${entry.method}：${path}`);
    if (typeof DecompressionStream === 'undefined') {
      throw new Error('当前运行环境缺少 DecompressionStream，无法解压 PPTX');
    }
    const stream = new Blob([raw as unknown as BlobPart])
      .stream()
      .pipeThrough(new DecompressionStream('deflate-raw'));
    return drain(stream);
  }
}
