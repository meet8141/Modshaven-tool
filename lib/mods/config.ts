import { existsSync, mkdirSync, readFileSync, unlinkSync, writeFileSync } from 'node:fs';
import { readdir, stat } from 'node:fs/promises';
import os from 'node:os';
import path from 'node:path';

export const MODS_CONFIG_FILE_NAME = '.modshaven-config.json';

export type ModsDirSource = 'custom' | 'env' | 'default';

export interface StoredModsConfig {
  modsDir?: string;
  updatedAt?: string;
}

export interface ModsDirConfigSnapshot {
  modsDir: string;
  source: ModsDirSource;
  customModsDir: string | null;
  envModsDir: string | null;
  defaultModsDir: string;
}

export interface ModsDirInspection {
  path: string;
  exists: boolean;
  isDirectory: boolean;
  zipCount: number;
  error: string | null;
}

export interface DirectoryBrowseEntry {
  name: string;
  path: string;
}

export interface DirectoryBrowseResult {
  currentPath: string;
  parentPath: string | null;
  exists: boolean;
  isDirectory: boolean;
  zipCount: number;
  subdirectories: DirectoryBrowseEntry[];
  error: string | null;
}

export interface ConfigFileOptions {
  configPath?: string;
}

/**
 * Resolves the config file path used to persist dashboard settings on disk.
 */
export function resolveModsConfigFilePath(configPath?: string): string {
  if (configPath?.trim()) {
    return path.resolve(configPath.trim());
  }
  return path.resolve(process.cwd(), MODS_CONFIG_FILE_NAME);
}

/**
 * Expands a leading `~` segment to the current user's home directory and normalizes the path.
 */
export function expandUserPath(rawPath: string): string {
  const trimmed = rawPath.trim();
  if (!trimmed) {
    return '';
  }
  if (trimmed === '~') {
    return path.resolve(os.homedir());
  }
  if (trimmed.startsWith('~/') || trimmed.startsWith('~\\')) {
    return path.resolve(os.homedir(), trimmed.slice(2));
  }
  return path.resolve(trimmed);
}

/**
 * Synchronously reads the persisted custom mods directory config if present and valid.
 */
export function readStoredModsDirConfig(
  options: ConfigFileOptions = {}
): StoredModsConfig | null {
  const targetPath = resolveModsConfigFilePath(options.configPath);
  if (!existsSync(/*turbopackIgnore: true*/ targetPath)) {
    return null;
  }

  try {
    const raw = readFileSync(/*turbopackIgnore: true*/ targetPath, 'utf8');
    const parsed = JSON.parse(raw) as unknown;
    if (!parsed || typeof parsed !== 'object') {
      return null;
    }
    const candidate = parsed as Record<string, unknown>;
    const modsDir =
      typeof candidate.modsDir === 'string' && candidate.modsDir.trim()
        ? expandUserPath(candidate.modsDir)
        : undefined;
    const updatedAt =
      typeof candidate.updatedAt === 'string' ? candidate.updatedAt : undefined;
    return { modsDir, updatedAt };
  } catch {
    return null;
  }
}

/**
 * Returns the active mods directory and where it was resolved from (custom config, .env, or ./mods).
 */
export function getModsDirConfigSnapshot(
  options: ConfigFileOptions = {}
): ModsDirConfigSnapshot {
  const defaultModsDir = path.resolve(process.cwd(), 'mods');
  const rawEnvDir = process.env.MODS_DIR?.trim();
  const envModsDir = rawEnvDir ? expandUserPath(rawEnvDir) : null;
  const stored = readStoredModsDirConfig(options);
  const customModsDir = stored?.modsDir ?? null;

  if (customModsDir) {
    return {
      modsDir: customModsDir,
      source: 'custom',
      customModsDir,
      envModsDir,
      defaultModsDir,
    };
  }

  if (envModsDir) {
    return {
      modsDir: envModsDir,
      source: 'env',
      customModsDir: null,
      envModsDir,
      defaultModsDir,
    };
  }

  return {
    modsDir: defaultModsDir,
    source: 'default',
    customModsDir: null,
    envModsDir: null,
    defaultModsDir,
  };
}

/**
 * Persists a custom mods directory path to `.modshaven-config.json`.
 */
export function writeStoredModsDirConfig(
  modsDir: string,
  options: ConfigFileOptions = {}
): StoredModsConfig {
  const expanded = expandUserPath(modsDir);
  if (!expanded) {
    throw new Error('Mods directory path cannot be empty.');
  }

  const targetPath = resolveModsConfigFilePath(options.configPath);
  const parentDir = path.dirname(targetPath);
  if (!existsSync(/*turbopackIgnore: true*/ parentDir)) {
    mkdirSync(/*turbopackIgnore: true*/ parentDir, { recursive: true });
  }

  const payload: StoredModsConfig = {
    modsDir: expanded,
    updatedAt: new Date().toISOString(),
  };
  writeFileSync(
    /*turbopackIgnore: true*/ targetPath,
    `${JSON.stringify(payload, null, 2)}\n`,
    'utf8'
  );
  return payload;
}

/**
 * Removes the saved custom mods directory override so MODS_DIR/.env or ./mods takes effect again.
 */
export function clearStoredModsDirConfig(options: ConfigFileOptions = {}): void {
  const targetPath = resolveModsConfigFilePath(options.configPath);
  if (existsSync(/*turbopackIgnore: true*/ targetPath)) {
    unlinkSync(/*turbopackIgnore: true*/ targetPath);
  }
}

/**
 * Inspects a directory path without scanning archive contents, returning existence and .zip count.
 */
export async function inspectModsDirectoryCandidate(
  rawPath: string
): Promise<ModsDirInspection> {
  const resolved = expandUserPath(rawPath);
  if (!resolved) {
    return {
      path: '',
      exists: false,
      isDirectory: false,
      zipCount: 0,
      error: 'Enter a folder path.',
    };
  }

  try {
    const info = await stat(/*turbopackIgnore: true*/ resolved);
    if (!info.isDirectory()) {
      return {
        path: resolved,
        exists: true,
        isDirectory: false,
        zipCount: 0,
        error: 'Path points to a file, not a directory.',
      };
    }

    const entries = await readdir(/*turbopackIgnore: true*/ resolved, {
      withFileTypes: true,
    });
    const zipCount = entries.filter(
      (entry) =>
        entry.isFile() &&
        !entry.name.startsWith('.') &&
        entry.name.toLowerCase().endsWith('.zip')
    ).length;

    return {
      path: resolved,
      exists: true,
      isDirectory: true,
      zipCount,
      error: null,
    };
  } catch (error) {
    const err = error as NodeJS.ErrnoException;
    if (err.code === 'ENOENT') {
      return {
        path: resolved,
        exists: false,
        isDirectory: false,
        zipCount: 0,
        error: 'Directory does not exist.',
      };
    }
    return {
      path: resolved,
      exists: false,
      isDirectory: false,
      zipCount: 0,
      error: err.message || 'Unable to inspect directory.',
    };
  }
}

/**
 * Lists visible immediate subdirectories of a target directory for the dashboard folder picker.
 */
export async function browseModsDirectory(
  rawPath?: string
): Promise<DirectoryBrowseResult> {
  const target = rawPath?.trim()
    ? expandUserPath(rawPath)
    : getModsDirConfigSnapshot().modsDir;

  const parsed = path.parse(target);
  const parentPath = target !== parsed.root ? path.dirname(target) : null;

  try {
    const info = await stat(/*turbopackIgnore: true*/ target);
    if (!info.isDirectory()) {
      return {
        currentPath: target,
        parentPath,
        exists: true,
        isDirectory: false,
        zipCount: 0,
        subdirectories: [],
        error: 'Selected path is not a directory.',
      };
    }

    const entries = await readdir(/*turbopackIgnore: true*/ target, {
      withFileTypes: true,
    });

    const subdirectories: DirectoryBrowseEntry[] = [];
    let zipCount = 0;

    for (const entry of entries) {
      if (entry.name.startsWith('.')) continue;
      if (entry.isDirectory()) {
        subdirectories.push({
          name: entry.name,
          path: path.join(target, entry.name),
        });
      } else if (entry.isFile() && entry.name.toLowerCase().endsWith('.zip')) {
        zipCount += 1;
      }
    }

    subdirectories.sort((a, b) =>
      a.name.localeCompare(b.name, undefined, { sensitivity: 'base' })
    );

    return {
      currentPath: target,
      parentPath,
      exists: true,
      isDirectory: true,
      zipCount,
      subdirectories: subdirectories.slice(0, 120),
      error: null,
    };
  } catch (error) {
    const err = error as NodeJS.ErrnoException;
    return {
      currentPath: target,
      parentPath,
      exists: false,
      isDirectory: false,
      zipCount: 0,
      subdirectories: [],
      error:
        err.code === 'ENOENT'
          ? 'Folder does not exist yet.'
          : err.message || 'Unable to open folder.',
    };
  }
}

