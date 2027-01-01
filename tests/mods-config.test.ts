import assert from 'node:assert/strict';
import { mkdir, mkdtemp, rm, writeFile } from 'node:fs/promises';
import os from 'node:os';
import path from 'node:path';
import test from 'node:test';
import {
  browseModsDirectory,
  clearStoredModsDirConfig,
  expandUserPath,
  getModsDirConfigSnapshot,
  inspectModsDirectoryCandidate,
  readStoredModsDirConfig,
  writeStoredModsDirConfig,
} from '../lib/mods/config';
import { resolveModsDir } from '../lib/mods/scanner';

test('expandUserPath expands ~ and ~/ subpaths against home directory', () => {
  const home = os.homedir();
  assert.equal(expandUserPath('~'), path.resolve(home));
  assert.equal(expandUserPath('~/BeamNG/mods'), path.resolve(home, 'BeamNG/mods'));
  assert.equal(expandUserPath(''), '');
});

test('writeStoredModsDirConfig, getModsDirConfigSnapshot, and clearStoredModsDirConfig round-trip cleanly', async () => {
  const tempRoot = await mkdtemp(path.join(os.tmpdir(), 'modshaven-config-test-'));
  const configPath = path.join(tempRoot, 'custom-config.json');
  const customModsDir = path.join(tempRoot, 'my-mods');
  const previousEnv = process.env.MODS_DIR;

  try {
    process.env.MODS_DIR = path.join(tempRoot, 'env-mods');

    const initial = getModsDirConfigSnapshot({ configPath });
    assert.equal(initial.source, 'env');
    assert.equal(initial.modsDir, path.resolve(process.env.MODS_DIR));

    writeStoredModsDirConfig(customModsDir, { configPath });
    const afterSave = getModsDirConfigSnapshot({ configPath });
    assert.equal(afterSave.source, 'custom');
    assert.equal(afterSave.modsDir, path.resolve(customModsDir));
    assert.equal(afterSave.customModsDir, path.resolve(customModsDir));

    clearStoredModsDirConfig({ configPath });
    const afterClear = getModsDirConfigSnapshot({ configPath });
    assert.equal(afterClear.source, 'env');
    assert.equal(afterClear.customModsDir, null);
  } finally {
    if (previousEnv === undefined) {
      delete process.env.MODS_DIR;
    } else {
      process.env.MODS_DIR = previousEnv;
    }
    await rm(tempRoot, { recursive: true, force: true });
  }
});

test('readStoredModsDirConfig handles malformed JSON gracefully', async () => {
  const tempRoot = await mkdtemp(path.join(os.tmpdir(), 'modshaven-bad-config-'));
  const configPath = path.join(tempRoot, 'broken.json');

  try {
    await writeFile(configPath, '{ not valid json', 'utf8');
    assert.equal(readStoredModsDirConfig({ configPath }), null);
  } finally {
    await rm(tempRoot, { recursive: true, force: true });
  }
});

test('inspectModsDirectoryCandidate validates directories, files, and zip counts', async () => {
  const tempRoot = await mkdtemp(path.join(os.tmpdir(), 'modshaven-inspect-'));
  const validDir = path.join(tempRoot, 'mods');
  const filePath = path.join(tempRoot, 'not-a-dir.txt');
  const missingDir = path.join(tempRoot, 'does-not-exist');

  try {
    await mkdir(validDir);
    await writeFile(path.join(validDir, 'car_one.zip'), 'zip-a');
    await writeFile(path.join(validDir, 'car_two.zip'), 'zip-b');
    await writeFile(path.join(validDir, '.hidden.zip'), 'ignore');
    await writeFile(path.join(validDir, 'readme.txt'), 'text');
    await writeFile(filePath, 'hello');

    const validResult = await inspectModsDirectoryCandidate(validDir);
    assert.equal(validResult.exists, true);
    assert.equal(validResult.isDirectory, true);
    assert.equal(validResult.zipCount, 2);
    assert.equal(validResult.error, null);

    const fileResult = await inspectModsDirectoryCandidate(filePath);
    assert.equal(fileResult.exists, true);
    assert.equal(fileResult.isDirectory, false);
    assert.match(fileResult.error ?? '', /not a directory/i);

    const missingResult = await inspectModsDirectoryCandidate(missingDir);
    assert.equal(missingResult.exists, false);
    assert.equal(missingResult.isDirectory, false);
    assert.match(missingResult.error ?? '', /does not exist/i);
  } finally {
    await rm(tempRoot, { recursive: true, force: true });
  }
});

test('browseModsDirectory lists sorted visible folders and skips dotfiles', async () => {
  const tempRoot = await mkdtemp(path.join(os.tmpdir(), 'modshaven-browse-'));

  try {
    await mkdir(path.join(tempRoot, 'zeta'));
    await mkdir(path.join(tempRoot, 'alpha'));
    await mkdir(path.join(tempRoot, '.git'));
    await writeFile(path.join(tempRoot, 'sample.zip'), 'zip');

    const result = await browseModsDirectory(tempRoot);
    assert.equal(result.exists, true);
    assert.equal(result.isDirectory, true);
    assert.equal(result.zipCount, 1);
    assert.equal(result.parentPath, path.dirname(path.resolve(tempRoot)));
    assert.deepEqual(
      result.subdirectories.map((entry) => entry.name),
      ['alpha', 'zeta']
    );
  } finally {
    await rm(tempRoot, { recursive: true, force: true });
  }
});

test('resolveModsDir preserves explicit override precedence', () => {
  const resolved = resolveModsDir('/tmp/explicit-mods-override');
  assert.equal(resolved, path.resolve('/tmp/explicit-mods-override'));
});

