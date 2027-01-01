import { createHash } from 'node:crypto';
import type { Dirent } from 'node:fs';
import { readdir, stat, unlink } from 'node:fs/promises';
import path from 'node:path';
import { getModsDirConfigSnapshot } from './config';
import {
  extractAllInfoJsonFromArchive,
  extractModInfoFromArchive,
  formatTitleFromFileName,
} from './metadata';
import type {
  ModArchiveStats,
  ModEntry,
  ModInfo,
  ModInfoFile,
  ScanModsOptions,
  ScanModsResult,
} from './types';
import { listZipEntries, readZipEntryBuffer, type ZipArchive } from './zip';

const DEFAULT_SCAN_CONCURRENCY = 4;

/**
 * Resolves the configured mods directory from an explicit override, saved dashboard config, MODS_DIR env var, or ./mods.
 */
export function resolveModsDir(overrideDir?: string): string {
  const explicit = overrideDir?.trim();
  if (explicit) {
    return path.resolve(explicit);
  }
  return getModsDirConfigSnapshot().modsDir;
}

/**
 * Generates a deterministic URL-safe ID for a mod archive based on its filename.
 */
export function buildModId(fileName: string): string {
  const normalized = fileName.replace(/\\/g, '/').toLowerCase();
  return createHash('sha256').update(normalized).digest('hex').slice(0, 16);
}

function isModArchiveFile(fileName: string): boolean {
  if (fileName.startsWith('.')) return false;
  return fileName.toLowerCase().endsWith('.zip');
}

async function mapWithConcurrency<T, R>(
  items: T[],
  limit: number,
  mapper: (item: T) => Promise<R>
): Promise<R[]> {
  if (items.length === 0) return [];
  const results: R[] = new Array(items.length);
  let nextIndex = 0;

  async function worker(): Promise<void> {
    while (nextIndex < items.length) {
      const current = nextIndex;
      nextIndex += 1;
      results[current] = await mapper(items[current]);
    }
  }

  const workerCount = Math.max(1, Math.min(limit, items.length));
  await Promise.all(Array.from({ length: workerCount }, () => worker()));
  return results;
}

function buildFallbackInfo(fileName: string): ModInfo {
  return {
    title: formatTitleFromFileName(fileName),
    extractedTitle: null,
    author: null,
    version: null,
    description: null,
    category: 'other',
    rawCategory: null,
    brand: null,
    resourceId: null,
    infoJsonPath: null,
    previewImages: [],
    rawInfo: null,
  };
}

async function readArchiveInfoSafely(
  filePath: string,
  fileName: string,
  includeRawInfo: boolean
): Promise<{ info: ModInfo; warnings: string[] }> {
  try {
    const entries = await listZipEntries(filePath);
    const archive: ZipArchive = {
      entries,
      readEntry: (entry) => readZipEntryBuffer(filePath, entry),
    };
    return await extractModInfoFromArchive(archive, fileName, { includeRawInfo });
  } catch (error) {
    const reason = error instanceof Error ? error.message : 'Unknown ZIP error';
    return {
      info: buildFallbackInfo(fileName),
      warnings: [`Failed to inspect ZIP archive: ${reason}`],
    };
  }
}

export async function inspectModArchiveFull(
  filePath: string,
  fileName: string
): Promise<{
  info: ModInfo;
  warnings: string[];
  infoFiles: ModInfoFile[];
  archiveStats: ModArchiveStats;
}> {
  try {
    const entries = await listZipEntries(filePath);
    const archive: ZipArchive = {
      entries,
      readEntry: (entry) => readZipEntryBuffer(filePath, entry),
    };
    const [extracted, infoFiles] = await Promise.all([
      extractModInfoFromArchive(archive, fileName, { includeRawInfo: true }),
      extractAllInfoJsonFromArchive(archive),
    ]);

    let fileCount = 0;
    let totalUncompressedBytes = 0;
    for (const entry of entries) {
      if (!entry.isDirectory) {
        fileCount += 1;
        totalUncompressedBytes += entry.uncompressedSize;
      }
    }

    return {
      info: extracted.info,
      warnings: extracted.warnings,
      infoFiles,
      archiveStats: {
        entryCount: entries.length,
        fileCount,
        totalUncompressedBytes,
      },
    };
  } catch (error) {
    const reason = error instanceof Error ? error.message : 'Unknown ZIP error';
    return {
      info: buildFallbackInfo(fileName),
      warnings: [`Failed to inspect ZIP archive: ${reason}`],
      infoFiles: [],
      archiveStats: {
        entryCount: 0,
        fileCount: 0,
        totalUncompressedBytes: 0,
      },
    };
  }
}

async function listZipFilesInDir(modsDir: string): Promise<{
  exists: boolean;
  files: Array<{ fileName: string; filePath: string }>;
}> {
  let dirStat;
  try {
    dirStat = await stat(/*turbopackIgnore: true*/ modsDir);
  } catch (error) {
    if ((error as NodeJS.ErrnoException).code === 'ENOENT') {
      return { exists: false, files: [] };
    }
    throw error;
  }

  if (!dirStat.isDirectory()) {
    throw new Error(`Configured MODS_DIR is not a directory: ${modsDir}`);
  }

  const dirEntries: Dirent[] = await readdir(/*turbopackIgnore: true*/ modsDir, {
    withFileTypes: true,
  });

  const files = dirEntries
    .filter((entry) => entry.isFile() && isModArchiveFile(entry.name))
    .map((entry) => ({
      fileName: entry.name,
      filePath: path.join(/*turbopackIgnore: true*/ modsDir, entry.name),
    }));

  return { exists: true, files };
}

/**
 * Scans MODS_DIR (read-only) for .zip mod archives and extracts metadata.
 */
export async function scanModsDirectory(
  options: ScanModsOptions = {}
): Promise<ScanModsResult> {
  const modsDir = resolveModsDir(options.modsDir);
  const concurrency = options.concurrency ?? DEFAULT_SCAN_CONCURRENCY;
  const includeRawInfo = options.includeRawInfo ?? false;
  const scannedAt = new Date().toISOString();

  const listing = await listZipFilesInDir(modsDir);
  if (!listing.exists) {
    return {
      modsDir,
      exists: false,
      scannedAt,
      total: 0,
      mods: [],
    };
  }

  const mods = await mapWithConcurrency(
    listing.files,
    concurrency,
    async (file): Promise<ModEntry> => {
      const [fileStat, extracted] = await Promise.all([
        stat(file.filePath),
        readArchiveInfoSafely(file.filePath, file.fileName, includeRawInfo),
      ]);

      return {
        id: buildModId(file.fileName),
        fileName: file.fileName,
        sizeBytes: fileStat.size,
        modifiedAt: fileStat.mtime.toISOString(),
        status: 'unprocessed',
        info: extracted.info,
        warnings: extracted.warnings,
      };
    }
  );

  mods.sort((a, b) => {
    const timeDiff = Date.parse(b.modifiedAt) - Date.parse(a.modifiedAt);
    if (timeDiff !== 0) return timeDiff;
    return a.fileName.localeCompare(b.fileName);
  });

  return {
    modsDir,
    exists: true,
    scannedAt,
    total: mods.length,
    mods,
  };
}

/**
 * Finds the file path and name for a single mod ID without opening every archive.
 */
export async function findModFileById(
  id: string,
  options: ScanModsOptions = {}
): Promise<{ modsDir: string; fileName: string; filePath: string } | null> {
  const modsDir = resolveModsDir(options.modsDir);
  const listing = await listZipFilesInDir(modsDir);
  if (!listing.exists) return null;

  const match = listing.files.find((file) => buildModId(file.fileName) === id);
  if (!match) return null;

  return { modsDir, ...match };
}

/**
 * Looks up a single mod archive by its deterministic ID.
 */
export async function getModById(
  id: string,
  options: ScanModsOptions = {}
): Promise<ModEntry | null> {
  const match = await findModFileById(id, options);
  if (!match) return null;

  const [fileStat, extracted] = await Promise.all([
    stat(match.filePath),
    readArchiveInfoSafely(match.filePath, match.fileName, options.includeRawInfo ?? false),
  ]);

  return {
    id,
    fileName: match.fileName,
    sizeBytes: fileStat.size,
    modifiedAt: fileStat.mtime.toISOString(),
    status: 'unprocessed',
    info: extracted.info,
    warnings: extracted.warnings,
  };
}

/**
 * Deletes a single local .zip mod archive from MODS_DIR by its deterministic ID.
 */
export async function deleteLocalModById(
  id: string,
  options: ScanModsOptions = {}
): Promise<{ id: string; fileName: string; filePath: string } | null> {
  const match = await findModFileById(id, options);
  if (!match) return null;

  const resolvedDir = path.resolve(match.modsDir);
  const resolvedFile = path.resolve(match.filePath);
  if (
    path.dirname(resolvedFile) !== resolvedDir ||
    !match.fileName.toLowerCase().endsWith('.zip')
  ) {
    throw new Error('Refusing to delete path outside configured MODS_DIR.');
  }

  await unlink(/*turbopackIgnore: true*/ resolvedFile);
  return {
    id,
    fileName: match.fileName,
    filePath: resolvedFile,
  };
}

/**
 * Deletes multiple local .zip mod archives from MODS_DIR by deterministic IDs.
 */
export async function deleteLocalModsByIds(
  ids: string[],
  options: ScanModsOptions = {}
): Promise<{
  deleted: Array<{ id: string; fileName: string }>;
  notFoundIds: string[];
}> {
  const uniqueIds = Array.from(new Set(ids.map((id) => id.toLowerCase())));
  const modsDir = resolveModsDir(options.modsDir);
  const listing = await listZipFilesInDir(modsDir);
  if (!listing.exists) {
    return { deleted: [], notFoundIds: uniqueIds };
  }

  const byId = new Map(
    listing.files.map((file) => [buildModId(file.fileName), file])
  );
  const resolvedDir = path.resolve(/*turbopackIgnore: true*/ modsDir);
  const deleted: Array<{ id: string; fileName: string }> = [];
  const notFoundIds: string[] = [];

  for (const id of uniqueIds) {
    const match = byId.get(id);
    if (!match) {
      notFoundIds.push(id);
      continue;
    }

    const resolvedFile = path.resolve(/*turbopackIgnore: true*/ match.filePath);
    if (
      path.dirname(resolvedFile) !== resolvedDir ||
      !match.fileName.toLowerCase().endsWith('.zip')
    ) {
      throw new Error('Refusing to delete path outside configured MODS_DIR.');
    }

    await unlink(/*turbopackIgnore: true*/ resolvedFile);
    deleted.push({ id, fileName: match.fileName });
  }

  return { deleted, notFoundIds };
}
