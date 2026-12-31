export type ModProcessingStatus = 'unprocessed' | 'processing' | 'published';

export type ModCategory = 'vehicle' | 'map' | 'script' | 'other';

export const DEFAULT_MOD_CATEGORIES = [
  'car',
  'truck',
  'map',
  'ui',
  'environment',
  'other',
] as const;

export interface ModInfo {
  title: string;
  extractedTitle: string | null;
  author: string | null;
  version: string | null;
  description: string | null;
  category: ModCategory;
  rawCategory: string | null;
  brand: string | null;
  resourceId: string | null;
  infoJsonPath: string | null;
  previewImages: string[];
  rawInfo: Record<string, unknown> | null;
}

export interface ModEntry {
  id: string;
  fileName: string;
  sizeBytes: number;
  modifiedAt: string;
  status: ModProcessingStatus;
  info: ModInfo;
  warnings: string[];
}

export interface ModInfoFile {
  path: string;
  data: Record<string, unknown> | null;
  error: string | null;
}

export interface ModArchiveStats {
  entryCount: number;
  fileCount: number;
  totalUncompressedBytes: number;
}

export interface ModDetail extends ModEntry {
  modsDir: string;
  expectedDownloadLink: string;
  inDatabase: boolean;
  databaseName: string | null;
  infoFiles: ModInfoFile[];
  archiveStats: ModArchiveStats;
}

export interface ScanModsOptions {
  modsDir?: string;
  includeRawInfo?: boolean;
  concurrency?: number;
}

export interface ScanModsResult {
  modsDir: string;
  exists: boolean;
  scannedAt: string;
  total: number;
  mods: ModEntry[];
}
