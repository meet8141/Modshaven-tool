import { open, type FileHandle } from 'node:fs/promises';
import { inflateRaw } from 'node:zlib';
import { promisify } from 'node:util';

const inflateRawAsync = promisify(inflateRaw);

const EOCD_SIGNATURE = 0x06054b50;
const ZIP64_EOCD_LOCATOR_SIGNATURE = 0x07064b50;
const ZIP64_EOCD_SIGNATURE = 0x06064b50;
const CENTRAL_FILE_HEADER_SIGNATURE = 0x02014b50;
const LOCAL_FILE_HEADER_SIGNATURE = 0x04034b50;

const EOCD_MIN_SIZE = 22;
const MAX_EOCD_COMMENT = 65535;
const DEFAULT_MAX_ENTRY_BYTES = 8 * 1024 * 1024; // 8 MiB safety cap for metadata/previews

export interface ZipEntry {
  fileName: string;
  compressionMethod: number;
  compressedSize: number;
  uncompressedSize: number;
  localHeaderOffset: number;
  isDirectory: boolean;
}

export interface ZipArchive {
  entries: ZipEntry[];
  readEntry: (entry: ZipEntry) => Promise<Buffer>;
}

interface CentralDirectoryLocation {
  offset: number;
  size: number;
  entryCount: number;
}

function findEocdOffset(tailBuffer: Buffer): number {
  const minOffset = 0;
  const maxOffset = tailBuffer.length - EOCD_MIN_SIZE;
  for (let i = maxOffset; i >= minOffset; i -= 1) {
    if (tailBuffer.readUInt32LE(i) === EOCD_SIGNATURE) {
      const commentLen = tailBuffer.readUInt16LE(i + 20);
      if (i + EOCD_MIN_SIZE + commentLen === tailBuffer.length) {
        return i;
      }
    }
  }
  return -1;
}

function parseZip64ExtraField(
  extra: Buffer,
  needsUncompressed: boolean,
  needsCompressed: boolean,
  needsOffset: boolean
): { uncompressedSize?: number; compressedSize?: number; localHeaderOffset?: number } {
  let cursor = 0;
  while (cursor + 4 <= extra.length) {
    const headerId = extra.readUInt16LE(cursor);
    const dataSize = extra.readUInt16LE(cursor + 2);
    const dataStart = cursor + 4;
    const dataEnd = dataStart + dataSize;
    if (dataEnd > extra.length) break;

    if (headerId === 0x0001) {
      let fieldPos = dataStart;
      const result: {
        uncompressedSize?: number;
        compressedSize?: number;
        localHeaderOffset?: number;
      } = {};
      if (needsUncompressed && fieldPos + 8 <= dataEnd) {
        result.uncompressedSize = Number(extra.readBigUInt64LE(fieldPos));
        fieldPos += 8;
      }
      if (needsCompressed && fieldPos + 8 <= dataEnd) {
        result.compressedSize = Number(extra.readBigUInt64LE(fieldPos));
        fieldPos += 8;
      }
      if (needsOffset && fieldPos + 8 <= dataEnd) {
        result.localHeaderOffset = Number(extra.readBigUInt64LE(fieldPos));
      }
      return result;
    }

    cursor = dataEnd;
  }
  return {};
}

async function resolveCentralDirectoryLocation(
  handle: FileHandle,
  fileSize: number
): Promise<CentralDirectoryLocation> {
  if (fileSize < EOCD_MIN_SIZE) {
    throw new Error('Archive is smaller than minimum ZIP header size');
  }

  const tailLen = Math.min(fileSize, EOCD_MIN_SIZE + MAX_EOCD_COMMENT);
  const tailStart = fileSize - tailLen;
  const tailBuf = Buffer.allocUnsafe(tailLen);
  await handle.read(tailBuf, 0, tailLen, tailStart);

  const eocdRelOffset = findEocdOffset(tailBuf);
  if (eocdRelOffset < 0) {
    throw new Error('End of Central Directory record not found (not a valid ZIP archive)');
  }

  let entryCount = tailBuf.readUInt16LE(eocdRelOffset + 10);
  let cdSize = tailBuf.readUInt32LE(eocdRelOffset + 12);
  let cdOffset = tailBuf.readUInt32LE(eocdRelOffset + 16);

  const needsZip64 =
    entryCount === 0xffff || cdSize === 0xffffffff || cdOffset === 0xffffffff;

  if (needsZip64) {
    const locatorRelOffset = eocdRelOffset - 20;
    if (
      locatorRelOffset >= 0 &&
      tailBuf.readUInt32LE(locatorRelOffset) === ZIP64_EOCD_LOCATOR_SIGNATURE
    ) {
      const zip64EocdOffset = Number(tailBuf.readBigUInt64LE(locatorRelOffset + 8));
      const zip64Buf = Buffer.allocUnsafe(56);
      const { bytesRead } = await handle.read(zip64Buf, 0, 56, zip64EocdOffset);
      if (bytesRead === 56 && zip64Buf.readUInt32LE(0) === ZIP64_EOCD_SIGNATURE) {
        const z64Entries = Number(zip64Buf.readBigUInt64LE(32));
        const z64Size = Number(zip64Buf.readBigUInt64LE(40));
        const z64Offset = Number(zip64Buf.readBigUInt64LE(48));
        if (entryCount === 0xffff) entryCount = z64Entries;
        if (cdSize === 0xffffffff) cdSize = z64Size;
        if (cdOffset === 0xffffffff) cdOffset = z64Offset;
      }
    }
  }

  if (cdOffset + cdSize > fileSize) {
    throw new Error('ZIP Central Directory extends past end of file');
  }

  return { offset: cdOffset, size: cdSize, entryCount };
}

/**
 * Reads only the ZIP Central Directory from a mod archive without loading the archive body.
 */
export async function listZipEntries(filePath: string): Promise<ZipEntry[]> {
  const handle = await open(filePath, 'r');
  try {
    const stat = await handle.stat();
    const { offset, size } = await resolveCentralDirectoryLocation(handle, stat.size);
    if (size === 0) return [];

    const cdBuf = Buffer.allocUnsafe(size);
    let totalRead = 0;
    while (totalRead < size) {
      const { bytesRead } = await handle.read(
        cdBuf,
        totalRead,
        size - totalRead,
        offset + totalRead
      );
      if (bytesRead === 0) break;
      totalRead += bytesRead;
    }

    const entries: ZipEntry[] = [];
    let cursor = 0;

    while (cursor + 46 <= totalRead) {
      const sig = cdBuf.readUInt32LE(cursor);
      if (sig !== CENTRAL_FILE_HEADER_SIGNATURE) {
        throw new Error(`Unexpected Central Directory header signature at offset ${cursor}`);
      }

      const flags = cdBuf.readUInt16LE(cursor + 8);
      const compressionMethod = cdBuf.readUInt16LE(cursor + 10);
      let compressedSize = cdBuf.readUInt32LE(cursor + 20);
      let uncompressedSize = cdBuf.readUInt32LE(cursor + 24);
      const fileNameLen = cdBuf.readUInt16LE(cursor + 28);
      const extraLen = cdBuf.readUInt16LE(cursor + 30);
      const commentLen = cdBuf.readUInt16LE(cursor + 32);
      let localHeaderOffset = cdBuf.readUInt32LE(cursor + 42);

      const headerEnd = cursor + 46 + fileNameLen + extraLen + commentLen;
      if (headerEnd > totalRead) break;

      const nameStart = cursor + 46;
      const encoding = (flags & 0x0800) !== 0 ? 'utf8' : 'latin1';
      const fileName = cdBuf
        .subarray(nameStart, nameStart + fileNameLen)
        .toString(encoding)
        .replace(/\\/g, '/');

      if (
        compressedSize === 0xffffffff ||
        uncompressedSize === 0xffffffff ||
        localHeaderOffset === 0xffffffff
      ) {
        const extraStart = nameStart + fileNameLen;
        const extraBuf = cdBuf.subarray(extraStart, extraStart + extraLen);
        const z64 = parseZip64ExtraField(
          extraBuf,
          uncompressedSize === 0xffffffff,
          compressedSize === 0xffffffff,
          localHeaderOffset === 0xffffffff
        );
        if (z64.uncompressedSize !== undefined) uncompressedSize = z64.uncompressedSize;
        if (z64.compressedSize !== undefined) compressedSize = z64.compressedSize;
        if (z64.localHeaderOffset !== undefined) localHeaderOffset = z64.localHeaderOffset;
      }

      entries.push({
        fileName,
        compressionMethod,
        compressedSize,
        uncompressedSize,
        localHeaderOffset,
        isDirectory: fileName.endsWith('/'),
      });

      cursor = headerEnd;
    }

    return entries;
  } finally {
    await handle.close();
  }
}

/**
 * Extracts and decompresses a single ZIP entry directly via its local header offset.
 */
export async function readZipEntryBuffer(
  filePath: string,
  entry: ZipEntry,
  maxBytes: number = DEFAULT_MAX_ENTRY_BYTES
): Promise<Buffer> {
  if (entry.isDirectory) {
    return Buffer.alloc(0);
  }
  if (entry.uncompressedSize > maxBytes || entry.compressedSize > maxBytes) {
    throw new Error(
      `Entry "${entry.fileName}" (${entry.uncompressedSize} bytes) exceeds limit of ${maxBytes} bytes`
    );
  }

  const handle = await open(filePath, 'r');
  try {
    const localHeader = Buffer.allocUnsafe(30);
    const { bytesRead } = await handle.read(localHeader, 0, 30, entry.localHeaderOffset);
    if (bytesRead < 30 || localHeader.readUInt32LE(0) !== LOCAL_FILE_HEADER_SIGNATURE) {
      throw new Error(`Invalid local file header for "${entry.fileName}"`);
    }

    const fileNameLen = localHeader.readUInt16LE(26);
    const extraLen = localHeader.readUInt16LE(28);
    const dataOffset = entry.localHeaderOffset + 30 + fileNameLen + extraLen;

    const compressedBuf = Buffer.allocUnsafe(entry.compressedSize);
    let totalRead = 0;
    while (totalRead < entry.compressedSize) {
      const chunk = await handle.read(
        compressedBuf,
        totalRead,
        entry.compressedSize - totalRead,
        dataOffset + totalRead
      );
      if (chunk.bytesRead === 0) break;
      totalRead += chunk.bytesRead;
    }

    if (totalRead !== entry.compressedSize) {
      throw new Error(`Truncated data for ZIP entry "${entry.fileName}"`);
    }

    if (entry.compressionMethod === 0) {
      return compressedBuf;
    }
    if (entry.compressionMethod === 8) {
      return await inflateRawAsync(compressedBuf);
    }

    throw new Error(
      `Unsupported ZIP compression method ${entry.compressionMethod} for "${entry.fileName}"`
    );
  } finally {
    await handle.close();
  }
}
