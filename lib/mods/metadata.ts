import path from 'node:path';
import type { ModCategory, ModInfo, ModInfoFile } from './types';
import type { ZipArchive, ZipEntry } from './zip';

const IMAGE_EXTENSIONS = new Set(['.png', '.jpg', '.jpeg', '.webp']);

function normalizeEntryPath(fileName: string): string {
  return fileName.replaceAll('\\', '/').replace(/^\.\//, '').replace(/^\/+/, '');
}

export function formatTitleFromFileName(fileName: string): string {
  const base = path.basename(fileName, path.extname(fileName));
  const cleaned = base.replace(/[_-]+/g, ' ').replace(/\s+/g, ' ').trim();
  return cleaned || fileName;
}

/**
 * Strips UTF-8 BOM, JSON-style comments, and trailing commas while preserving string literals.
 */
function sanitizeRelaxedJson(rawText: string): string {
  const text = rawText.replace(/^\uFEFF/, '');
  let result = '';
  let inString = false;
  let escaped = false;

  for (let i = 0; i < text.length; i++) {
    const ch = text[i];
    const next = text[i + 1];

    if (inString) {
      result += ch;
      if (escaped) {
        escaped = false;
      } else if (ch === '\\') {
        escaped = true;
      } else if (ch === '"') {
        inString = false;
      }
      continue;
    }

    if (ch === '"') {
      inString = true;
      result += ch;
      continue;
    }

    if (ch === '/' && next === '/') {
      while (i < text.length && text[i] !== '\n') i++;
      result += '\n';
      continue;
    }

    if (ch === '/' && next === '*') {
      i += 2;
      while (i < text.length && !(text[i] === '*' && text[i + 1] === '/')) i++;
      i++;
      continue;
    }

    result += ch;
  }

  // Strip trailing commas outside strings: rebuild without commas directly preceding } or ]
  let noTrailing = '';
  inString = false;
  escaped = false;
  for (let i = 0; i < result.length; i++) {
    const ch = result[i];
    if (inString) {
      noTrailing += ch;
      if (escaped) {
        escaped = false;
      } else if (ch === '\\') {
        escaped = true;
      } else if (ch === '"') {
        inString = false;
      }
      continue;
    }

    if (ch === '"') {
      inString = true;
      noTrailing += ch;
      continue;
    }

    if (ch === ',') {
      let j = i + 1;
      while (j < result.length && /\s/.test(result[j])) j++;
      if (result[j] === '}' || result[j] === ']') {
        continue;
      }
    }

    noTrailing += ch;
  }

  return noTrailing;
}

function parseJsonObject(buffer: Buffer): Record<string, unknown> {
  const text = buffer.toString('utf8').replace(/^\uFEFF/, '').trim();
  let parsed: unknown;
  try {
    parsed = JSON.parse(text);
  } catch {
    parsed = JSON.parse(sanitizeRelaxedJson(text));
  }

  if (!parsed || typeof parsed !== 'object' || Array.isArray(parsed)) {
    throw new Error('info.json root must be a JSON object');
  }
  return parsed as Record<string, unknown>;
}

function pickString(record: Record<string, unknown>, keys: string[]): string | null {
  for (const key of keys) {
    const value = record[key];
    if (typeof value === 'string') {
      const trimmed = value.trim();
      if (trimmed.length > 0) return trimmed;
    } else if (typeof value === 'number' && Number.isFinite(value)) {
      return String(value);
    }
  }
  return null;
}

function pickAuthor(record: Record<string, unknown>): string | null {
  const direct = pickString(record, ['author', 'Author', 'creator', 'Creator', 'username']);
  if (direct) return direct;

  const authorsValue = record.authors ?? record.Authors;
  if (typeof authorsValue === 'string') {
    const trimmed = authorsValue.trim();
    return trimmed.length > 0 ? trimmed : null;
  }
  if (Array.isArray(authorsValue)) {
    const names = authorsValue
      .map((item) => {
        if (typeof item === 'string') return item.trim();
        if (item && typeof item === 'object' && 'name' in item) {
          const name = (item as { name?: unknown }).name;
          return typeof name === 'string' ? name.trim() : '';
        }
        return '';
      })
      .filter(Boolean);
    return names.length > 0 ? names.join(', ') : null;
  }

  return null;
}

function mapCategoryString(value: string | null): ModCategory | null {
  if (!value) return null;
  const normalized = value.trim().toLowerCase();
  if (!normalized) return null;

  if (
    ['vehicle', 'vehicles', 'car', 'cars', 'truck', 'trucks', 'automation', 'land', 'air', 'boat', 'trailer', 'configs'].some(
      (token) => normalized.includes(token)
    )
  ) {
    return 'vehicle';
  }
  if (['map', 'maps', 'level', 'levels', 'terrain', 'scenarios'].some((token) => normalized.includes(token))) {
    return 'map';
  }
  if (['script', 'scripts', 'lua', 'ui', 'app', 'apps', 'sound'].some((token) => normalized.includes(token))) {
    return 'script';
  }
  return null;
}

function inferCategoryFromEntries(entries: ZipEntry[]): ModCategory {
  let hasVehicles = false;
  let hasLevels = false;
  let hasScripts = false;

  for (const entry of entries) {
    if (entry.isDirectory) continue;
    const p = normalizeEntryPath(entry.fileName).toLowerCase();
    if (p.startsWith('vehicles/')) hasVehicles = true;
    else if (p.startsWith('levels/')) hasLevels = true;
    else if (p.startsWith('lua/') || p.startsWith('scripts/') || p.startsWith('ui/modules/apps/')) {
      hasScripts = true;
    }
  }

  if (hasVehicles) return 'vehicle';
  if (hasLevels) return 'map';
  if (hasScripts) return 'script';
  return 'other';
}

function scoreInfoJsonPath(normalizedPath: string): number {
  const lower = normalizedPath.toLowerCase();
  if (/^mod_info\/[^/]+\/info\.json$/.test(lower)) return 1;
  if (lower === 'info.json') return 2;
  if (/^vehicles\/[^/]+\/info\.json$/.test(lower)) return 3;
  if (/^levels\/[^/]+\/info\.json$/.test(lower)) return 4;
  return 10 + normalizedPath.split('/').length;
}

function findInfoJsonEntries(entries: ZipEntry[]): ZipEntry[] {
  return entries
    .filter((entry) => {
      if (entry.isDirectory) return false;
      const p = normalizeEntryPath(entry.fileName);
      return path.posix.basename(p).toLowerCase() === 'info.json';
    })
    .sort((a, b) => {
      const normA = normalizeEntryPath(a.fileName);
      const normB = normalizeEntryPath(b.fileName);
      const scoreDiff = scoreInfoJsonPath(normA) - scoreInfoJsonPath(normB);
      return scoreDiff !== 0 ? scoreDiff : normA.localeCompare(normB);
    });
}

function extractResourceIdFromPath(infoPath: string | null): string | null {
  if (!infoPath) return null;
  const match = normalizeEntryPath(infoPath).match(/^mod_info\/([^/]+)\/info\.json$/i);
  return match ? match[1] : null;
}

const TEXTURE_SUFFIX_RE = /(_d|_n|_s|_c|_r|_ao|_b|_m|_nm|_opacity)$/i;

function collectPreviewImages(entries: ZipEntry[]): string[] {
  const candidates: Array<{ path: string; priority: number }> = [];

  for (const entry of entries) {
    if (entry.isDirectory) continue;
    const norm = normalizeEntryPath(entry.fileName);
    const ext = path.posix.extname(norm).toLowerCase();
    if (!IMAGE_EXTENSIONS.has(ext)) continue;

    const lower = norm.toLowerCase();
    const base = path.posix.basename(lower, ext);

    if (/^mod_info\/[^/]+\//.test(lower)) {
      const isHero = /(preview|thumb|cover|hero|default|icon)/.test(base);
      candidates.push({ path: norm, priority: isHero ? 1 : 2 });
      continue;
    }

    if (/^vehicles\/[^/]+\/[^/]+$/.test(lower)) {
      if (base === 'default') {
        candidates.push({ path: norm, priority: 3 });
      } else if (/(preview|thumb|cover|hero)/.test(base)) {
        candidates.push({ path: norm, priority: 4 });
      } else if (!TEXTURE_SUFFIX_RE.test(base)) {
        // BeamNG config preview images live directly under vehicles/<vehicle>/<config>.png
        candidates.push({ path: norm, priority: 5 });
      }
      continue;
    }

    if (/^levels\/[^/]+\//.test(lower)) {
      if (/(preview|thumb|cover|hero|loading|minimap)/.test(base)) {
        candidates.push({ path: norm, priority: 6 });
      } else if (/^levels\/[^/]+\/[^/]+$/.test(lower) && !TEXTURE_SUFFIX_RE.test(base)) {
        candidates.push({ path: norm, priority: 7 });
      }
      continue;
    }

    if (!lower.includes('/') && !TEXTURE_SUFFIX_RE.test(base)) {
      candidates.push({ path: norm, priority: 8 });
    }
  }

  candidates.sort((a, b) =>
    a.priority !== b.priority ? a.priority - b.priority : a.path.localeCompare(b.path)
  );

  return Array.from(new Set(candidates.map((c) => c.path)));
}

export async function extractModInfoFromArchive(
  archive: ZipArchive,
  fileName: string,
  options: { includeRawInfo?: boolean } = {}
): Promise<{ info: ModInfo; warnings: string[] }> {
  const warnings: string[] = [];
  const infoCandidates = findInfoJsonEntries(archive.entries);
  const previewImages = collectPreviewImages(archive.entries);

  let parsedInfo: Record<string, unknown> | null = null;
  let selectedInfoPath: string | null = null;

  for (const candidate of infoCandidates) {
    const normalizedPath = normalizeEntryPath(candidate.fileName);
    try {
      const buffer = await archive.readEntry(candidate);
      parsedInfo = parseJsonObject(buffer);
      selectedInfoPath = normalizedPath;
      break;
    } catch (error) {
      const reason = error instanceof Error ? error.message : 'Unknown error';
      warnings.push(`Failed to read ${normalizedPath}: ${reason}`);
    }
  }

  if (infoCandidates.length === 0) {
    warnings.push('No info.json found inside mod archive');
  }

  const fallbackTitle = formatTitleFromFileName(fileName);
  const extractedTitle = parsedInfo
    ? pickString(parsedInfo, ['title', 'Title', 'name', 'Name', 'mod_name', 'modName'])
    : null;
  const title = extractedTitle || fallbackTitle;

  const author = parsedInfo ? pickAuthor(parsedInfo) : null;
  const version = parsedInfo
    ? pickString(parsedInfo, ['version', 'Version', 'version_string', 'versionString'])
    : null;
  const description = parsedInfo
    ? pickString(parsedInfo, ['description', 'Description', 'tag_line', 'summary', 'Summary'])
    : null;

  const rawCategory = parsedInfo
    ? pickString(parsedInfo, [
        'mod-type',
        'category',
        'Category',
        'type',
        'Type',
        'resource_type_id',
        'prefix_title',
      ])
    : null;
  const explicitCategory = mapCategoryString(rawCategory);

  const brand = parsedInfo
    ? pickString(parsedInfo, ['brand', 'Brand', 'make', 'Make', 'manufacturer', 'Manufacturer'])
    : null;

  const category = explicitCategory ?? inferCategoryFromEntries(archive.entries);
  const resourceId =
    (parsedInfo && pickString(parsedInfo, ['resource_id', 'resourceId', 'tagid', 'tagId', 'id'])) ??
    extractResourceIdFromPath(selectedInfoPath);

  const info: ModInfo = {
    title,
    extractedTitle,
    author,
    version,
    description,
    category,
    rawCategory,
    brand,
    resourceId,
    infoJsonPath: selectedInfoPath,
    previewImages,
    rawInfo: options.includeRawInfo ? parsedInfo : null,
  };

  return { info, warnings };
}

/**
 * Reads and parses every info.json file inside a mod archive in priority order.
 */
export async function extractAllInfoJsonFromArchive(
  archive: ZipArchive
): Promise<ModInfoFile[]> {
  const candidates = findInfoJsonEntries(archive.entries);
  const results: ModInfoFile[] = [];

  for (const candidate of candidates) {
    const normalizedPath = normalizeEntryPath(candidate.fileName);
    try {
      const buffer = await archive.readEntry(candidate);
      const data = parseJsonObject(buffer);
      results.push({ path: normalizedPath, data, error: null });
    } catch (error) {
      const reason = error instanceof Error ? error.message : 'Unknown error';
      results.push({ path: normalizedPath, data: null, error: reason });
    }
  }

  return results;
}
