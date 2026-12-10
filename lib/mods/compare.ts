import { stat } from 'node:fs/promises';
import { connectToDatabase } from '../db/mongodb';
import { ModModel } from '../db/models/mod';
import { findModFileById, inspectModArchiveFull, scanModsDirectory } from './scanner';
import type { ModDetail, ModEntry, ScanModsOptions, ScanModsResult } from './types';

export const DOWNLOAD_BASE_URL = 'https://download.modshaven.com';
const EXPECTED_HOST = 'download.modshaven.com';

export interface ComparedModItem extends ModEntry {
  expectedDownloadLink: string;
  inDatabase: boolean;
}

export type MissingModItem = ComparedModItem;

export interface ModsComparisonResult {
  modsDir: string;
  modsDirExists: boolean;
  scannedAt: string;
  databaseName: string | null;
  totalLocalZips: number;
  totalInDatabase: number;
  matchedCount: number;
  missingCount: number;
  missingMods: ComparedModItem[];
  matchedMods: ComparedModItem[];
}

export interface CompareModsOptions extends ScanModsOptions {
  scanFn?: (options?: ScanModsOptions) => Promise<ScanModsResult>;
  fetchDbLinksFn?: () => Promise<{ databaseName: string | null; links: string[] }>;
}

/**
 * Builds the canonical Mods Haven download URL for a local .zip mod file.
 */
export function buildExpectedDownloadLink(fileName: string): string {
  return `${DOWNLOAD_BASE_URL}/${fileName}`;
}

/**
 * Extracts a normalized lowercase archive filename from a Mods Haven download_link URL.
 */
export function extractFileKeyFromDownloadLink(rawLink: string): string | null {
  const trimmed = rawLink.trim();
  if (!trimmed) return null;

  try {
    const parsed = new URL(trimmed);
    if (parsed.hostname.toLowerCase() !== EXPECTED_HOST) {
      return null;
    }
    let decodedPath = parsed.pathname;
    try {
      decodedPath = decodeURIComponent(parsed.pathname);
    } catch {
      // Keep raw pathname when percent-encoding is malformed
    }
    const cleanPath = decodedPath.replace(/^\/+/, '').trim().toLowerCase();
    return cleanPath.length > 0 ? cleanPath : null;
  } catch {
    const match = trimmed.match(/^https?:\/\/download\.modshaven\.com\/([^?#]+)/i);
    if (!match?.[1]) return null;
    return match[1].trim().toLowerCase() || null;
  }
}

async function fetchDatabaseDownloadLinks(): Promise<{
  databaseName: string | null;
  links: string[];
}> {
  const conn = await connectToDatabase();
  const docs = await ModModel.find(
    { download_link: { $type: 'string', $ne: '' } },
    { download_link: 1, _id: 0 }
  ).lean();

  const links: string[] = [];
  for (const doc of docs) {
    if (typeof doc.download_link === 'string' && doc.download_link.trim()) {
      links.push(doc.download_link);
    }
  }

  return {
    databaseName: conn.connection.name || null,
    links,
  };
}

/**
 * Scans MODS_DIR for .zip archives, compares against MongoDB mods.download_link,
 * and returns only the local .zip mods that are not present in the database.
 */
export async function compareModsWithDatabase(
  options: CompareModsOptions = {}
): Promise<ModsComparisonResult> {
  const scanFn = options.scanFn ?? scanModsDirectory;
  const fetchDbLinksFn = options.fetchDbLinksFn ?? fetchDatabaseDownloadLinks;

  const [scanResult, dbResult] = await Promise.all([
    scanFn(options),
    fetchDbLinksFn(),
  ]);

  const dbKeySet = new Set<string>();
  for (const link of dbResult.links) {
    const key = extractFileKeyFromDownloadLink(link);
    if (key) {
      dbKeySet.add(key);
    }
  }

  const missingMods: ComparedModItem[] = [];
  const matchedMods: ComparedModItem[] = [];

  for (const mod of scanResult.mods) {
    const localKey = mod.fileName.trim().toLowerCase();
    const inDatabase = dbKeySet.has(localKey);
    const item: ComparedModItem = {
      ...mod,
      expectedDownloadLink: buildExpectedDownloadLink(mod.fileName),
      inDatabase,
    };

    if (inDatabase) {
      matchedMods.push(item);
    } else {
      missingMods.push(item);
    }
  }

  return {
    modsDir: scanResult.modsDir,
    modsDirExists: scanResult.exists,
    scannedAt: scanResult.scannedAt,
    databaseName: dbResult.databaseName,
    totalLocalZips: scanResult.total,
    totalInDatabase: dbKeySet.size,
    matchedCount: matchedMods.length,
    missingCount: missingMods.length,
    missingMods,
    matchedMods,
  };
}

/**
 * Loads full archive details (all info.json files, stats, previews) and DB status for a single mod.
 */
export async function getModDetailById(
  id: string,
  options: CompareModsOptions = {}
): Promise<ModDetail | null> {
  const match = await findModFileById(id, options);
  if (!match) return null;

  const fetchDbLinksFn = options.fetchDbLinksFn ?? fetchDatabaseDownloadLinks;

  const [fileStat, inspected, dbResult] = await Promise.all([
    stat(/*turbopackIgnore: true*/ match.filePath),
    inspectModArchiveFull(match.filePath, match.fileName),
    fetchDbLinksFn(),
  ]);

  const dbKeySet = new Set<string>();
  for (const link of dbResult.links) {
    const key = extractFileKeyFromDownloadLink(link);
    if (key) {
      dbKeySet.add(key);
    }
  }

  const localKey = match.fileName.trim().toLowerCase();

  return {
    id,
    modsDir: match.modsDir,
    fileName: match.fileName,
    sizeBytes: fileStat.size,
    modifiedAt: fileStat.mtime.toISOString(),
    status: 'unprocessed',
    info: inspected.info,
    warnings: inspected.warnings,
    expectedDownloadLink: buildExpectedDownloadLink(match.fileName),
    inDatabase: dbKeySet.has(localKey),
    databaseName: dbResult.databaseName,
    infoFiles: inspected.infoFiles,
    archiveStats: inspected.archiveStats,
  };
}
