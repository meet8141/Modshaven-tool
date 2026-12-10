import assert from 'node:assert/strict';
import { mkdtemp, mkdir, rm, writeFile } from 'node:fs/promises';
import os from 'node:os';
import path from 'node:path';
import test from 'node:test';
import {
  buildDescriptionPrompt,
  generateModDescriptionWithGemini,
  getConfiguredGeminiModels,
  getGeminiApiKeys,
  MASTER_DESCRIPTION_PROMPT,
  resetGeminiRoundRobinCursor,
  sanitizeGeneratedDescription,
  summarizeZipForPrompt,
} from '../lib/gemini';
import {
  buildExpectedDownloadLink,
  compareModsWithDatabase,
  extractFileKeyFromDownloadLink,
  getModDetailById,
} from '../lib/mods/compare';
import {
  buildModId,
  deleteLocalModById,
  deleteLocalModsByIds,
  scanModsDirectory,
} from '../lib/mods/scanner';
import { buildR2PublicUrl } from '../lib/r2';
import { buildVirusTotalGuiUrl } from '../lib/virustotal';

function buildMinimalZip(entries: Array<{ name: string; content: string }>): Buffer {
  const localChunks: Buffer[] = [];
  const centralChunks: Buffer[] = [];
  let offset = 0;

  for (const entry of entries) {
    const nameBuf = Buffer.from(entry.name, 'utf8');
    const dataBuf = Buffer.from(entry.content, 'utf8');

    const localHeader = Buffer.alloc(30);
    localHeader.writeUInt32LE(0x04034b50, 0);
    localHeader.writeUInt16LE(20, 4);
    localHeader.writeUInt16LE(0x0800, 6);
    localHeader.writeUInt16LE(0, 8);
    localHeader.writeUInt32LE(dataBuf.length, 18);
    localHeader.writeUInt32LE(dataBuf.length, 22);
    localHeader.writeUInt16LE(nameBuf.length, 26);

    localChunks.push(localHeader, nameBuf, dataBuf);

    const centralHeader = Buffer.alloc(46);
    centralHeader.writeUInt32LE(0x02014b50, 0);
    centralHeader.writeUInt16LE(20, 4);
    centralHeader.writeUInt16LE(20, 6);
    centralHeader.writeUInt16LE(0x0800, 8);
    centralHeader.writeUInt16LE(0, 10);
    centralHeader.writeUInt32LE(dataBuf.length, 20);
    centralHeader.writeUInt32LE(dataBuf.length, 24);
    centralHeader.writeUInt16LE(nameBuf.length, 28);
    centralHeader.writeUInt32LE(offset, 42);

    centralChunks.push(centralHeader, nameBuf);
    offset += localHeader.length + nameBuf.length + dataBuf.length;
  }

  const centralDir = Buffer.concat(centralChunks);
  const eocd = Buffer.alloc(22);
  eocd.writeUInt32LE(0x06054b50, 0);
  eocd.writeUInt16LE(entries.length, 8);
  eocd.writeUInt16LE(entries.length, 10);
  eocd.writeUInt32LE(centralDir.length, 12);
  eocd.writeUInt32LE(offset, 16);

  return Buffer.concat([...localChunks, centralDir, eocd]);
}

test('extractFileKeyFromDownloadLink parses modshaven download links accurately', () => {
  assert.equal(
    extractFileKeyFromDownloadLink('https://download.modshaven.com/super_car.zip'),
    'super_car.zip'
  );
  assert.equal(
    extractFileKeyFromDownloadLink('  https://download.modshaven.com/My%20Truck.ZIP  '),
    'my truck.zip'
  );
  assert.equal(
    extractFileKeyFromDownloadLink('https://otherdomain.com/super_car.zip'),
    null
  );
  assert.equal(extractFileKeyFromDownloadLink(''), null);
});

test('buildExpectedDownloadLink constructs canonical download URL', () => {
  assert.equal(
    buildExpectedDownloadLink('etk_custom.zip'),
    'https://download.modshaven.com/etk_custom.zip'
  );
});

test('scanModsDirectory scans only .zip files and extracts info.json', async () => {
  const tempDir = await mkdtemp(path.join(os.tmpdir(), 'modshaven-scan-'));
  try {
    const zipBuffer = buildMinimalZip([
      {
        name: 'mod_info/12345/info.json',
        content: JSON.stringify({
          title: 'Gavril Custom',
          author: 'ModderX',
          version: '1.2',
          category: 'vehicle',
        }),
      },
      {
        name: 'vehicles/gavril_custom/main.jbeam',
        content: '{}',
      },
    ]);

    await writeFile(path.join(tempDir, 'gavril_custom.zip'), zipBuffer);
    await writeFile(path.join(tempDir, 'readme.txt'), 'ignore me');
    await writeFile(path.join(tempDir, '.hidden.zip'), zipBuffer);
    await mkdir(path.join(tempDir, 'unpacked_folder'));
    await writeFile(path.join(tempDir, 'unpacked_folder', 'nested.zip'), zipBuffer);

    const scanResult = await scanModsDirectory({ modsDir: tempDir });
    assert.equal(scanResult.exists, true);
    assert.equal(scanResult.total, 1);
    assert.equal(scanResult.mods[0].fileName, 'gavril_custom.zip');
    assert.equal(scanResult.mods[0].info.title, 'Gavril Custom');
    assert.equal(scanResult.mods[0].info.author, 'ModderX');
    assert.equal(scanResult.mods[0].info.category, 'vehicle');
  } finally {
    await rm(tempDir, { recursive: true, force: true });
  }
});

test('compareModsWithDatabase returns only mods missing from MongoDB', async () => {
  const tempDir = await mkdtemp(path.join(os.tmpdir(), 'modshaven-compare-'));
  try {
    const zipA = buildMinimalZip([
      { name: 'info.json', content: JSON.stringify({ title: 'Already Uploaded' }) },
    ]);
    const zipB = buildMinimalZip([
      { name: 'info.json', content: JSON.stringify({ title: 'Needs Upload' }) },
    ]);

    await writeFile(path.join(tempDir, 'already_in_db.zip'), zipA);
    await writeFile(path.join(tempDir, 'missing_mod.zip'), zipB);

    const result = await compareModsWithDatabase({
      modsDir: tempDir,
      fetchDbLinksFn: async () => ({
        databaseName: 'test',
        links: [
          'https://download.modshaven.com/already_in_db.zip',
          'https://download.modshaven.com/unrelated_db_only.zip',
        ],
      }),
    });

    assert.equal(result.totalLocalZips, 2);
    assert.equal(result.matchedCount, 1);
    assert.equal(result.missingCount, 1);
    assert.equal(result.missingMods.length, 1);
    assert.equal(result.missingMods[0].fileName, 'missing_mod.zip');
    assert.equal(result.missingMods[0].inDatabase, false);
    assert.equal(
      result.missingMods[0].expectedDownloadLink,
      'https://download.modshaven.com/missing_mod.zip'
    );
    assert.equal(result.matchedMods.length, 1);
    assert.equal(result.matchedMods[0].fileName, 'already_in_db.zip');
    assert.equal(result.matchedMods[0].inDatabase, true);
  } finally {
    await rm(tempDir, { recursive: true, force: true });
  }
});

test('getModDetailById extracts all info.json files, archive stats, and DB status', async () => {
  const tempDir = await mkdtemp(path.join(os.tmpdir(), 'modshaven-detail-'));
  try {
    const zipBuffer = buildMinimalZip([
      {
        name: 'mod_info/9988/info.json',
        content: JSON.stringify({
          title: 'ETK 800 Coupe',
          author: 'CreatorA',
          version_string: '2.1',
          tag_line: 'Custom coupe body style',
        }),
      },
      {
        name: 'vehicles/etk800_coupe/info.json',
        content: JSON.stringify({
          Name: 'ETK 800 Coupe',
          Brand: 'ETK',
          Country: 'Germany',
          Years: { min: 2016, max: 2022 },
        }),
      },
      {
        name: 'mod_info/9988/preview.png',
        content: 'fakepng',
      },
    ]);

    await writeFile(path.join(tempDir, 'etk800_coupe.zip'), zipBuffer);
    const id = buildModId('etk800_coupe.zip');

    const detail = await getModDetailById(id, {
      modsDir: tempDir,
      fetchDbLinksFn: async () => ({
        databaseName: 'test',
        links: [],
      }),
    });

    assert.ok(detail);
    assert.equal(detail.id, id);
    assert.equal(detail.fileName, 'etk800_coupe.zip');
    assert.equal(detail.inDatabase, false);
    assert.equal(detail.info.title, 'ETK 800 Coupe');
    assert.equal(detail.info.extractedTitle, 'ETK 800 Coupe');
    assert.equal(detail.info.author, 'CreatorA');
    assert.equal(detail.info.version, '2.1');
    assert.deepEqual(detail.info.previewImages, ['mod_info/9988/preview.png']);
    assert.equal(detail.infoFiles.length, 2);
    assert.equal(detail.infoFiles[0].path, 'mod_info/9988/info.json');
    assert.equal(detail.infoFiles[1].path, 'vehicles/etk800_coupe/info.json');
    assert.equal(detail.infoFiles[1].data?.Brand, 'ETK');
    assert.equal(detail.archiveStats.fileCount, 3);
  } finally {
    await rm(tempDir, { recursive: true, force: true });
  }
});

test('getModDetailById leaves extractedTitle/author/brand/description null when missing and collects config images', async () => {
  const tempDir = await mkdtemp(path.join(os.tmpdir(), 'modshaven-empty-fields-'));
  try {
    const zipBuffer = buildMinimalZip([
      {
        name: 'vehicles/custom_car/info.json',
        content: JSON.stringify({
          Brand: 'Gavril',
          Category: 'Cars',
        }),
      },
      {
        name: 'vehicles/custom_car/sport.png',
        content: 'fakepng',
      },
      {
        name: 'vehicles/custom_car/body_d.png',
        content: 'texture',
      },
    ]);

    await writeFile(path.join(tempDir, 'no_title_mod.zip'), zipBuffer);
    const id = buildModId('no_title_mod.zip');

    const detail = await getModDetailById(id, {
      modsDir: tempDir,
      fetchDbLinksFn: async () => ({ databaseName: 'test', links: [] }),
    });

    assert.ok(detail);
    assert.equal(detail.info.extractedTitle, null);
    assert.equal(detail.info.author, null);
    assert.equal(detail.info.description, null);
    assert.equal(detail.info.brand, 'Gavril');
    assert.equal(detail.info.rawCategory, 'Cars');
    assert.deepEqual(detail.info.previewImages, ['vehicles/custom_car/sport.png']);
    assert.equal(
      buildR2PublicUrl('no_title_mod.zip', 'https://download.modshaven.com/'),
      'https://download.modshaven.com/no_title_mod.zip'
    );
    assert.equal(
      buildVirusTotalGuiUrl('abc123'),
      'https://www.virustotal.com/gui/file/abc123'
    );
  } finally {
    await rm(tempDir, { recursive: true, force: true });
  }
});

test('deleteLocalModById deletes only the targeted local .zip file', async () => {
  const tempDir = await mkdtemp(path.join(os.tmpdir(), 'modshaven-delete-'));
  try {
    const zipBuffer = buildMinimalZip([{ name: 'info.json', content: '{}' }]);
    await writeFile(path.join(tempDir, 'keep_me.zip'), zipBuffer);
    await writeFile(path.join(tempDir, 'delete_me.zip'), zipBuffer);

    const targetId = buildModId('delete_me.zip');
    const deleted = await deleteLocalModById(targetId, { modsDir: tempDir });
    assert.ok(deleted);
    assert.equal(deleted.fileName, 'delete_me.zip');

    const after = await scanModsDirectory({ modsDir: tempDir });
    assert.equal(after.total, 1);
    assert.equal(after.mods[0].fileName, 'keep_me.zip');

    const secondAttempt = await deleteLocalModById(targetId, { modsDir: tempDir });
    assert.equal(secondAttempt, null);
  } finally {
    await rm(tempDir, { recursive: true, force: true });
  }
});

test('deleteLocalModsByIds deletes multiple selected .zip files at once', async () => {
  const tempDir = await mkdtemp(path.join(os.tmpdir(), 'modshaven-bulk-delete-'));
  try {
    const zipBuffer = buildMinimalZip([{ name: 'info.json', content: '{}' }]);
    await writeFile(path.join(tempDir, 'a.zip'), zipBuffer);
    await writeFile(path.join(tempDir, 'b.zip'), zipBuffer);
    await writeFile(path.join(tempDir, 'c.zip'), zipBuffer);

    const idA = buildModId('a.zip');
    const idC = buildModId('c.zip');
    const missingId = buildModId('nonexistent.zip');

    const res = await deleteLocalModsByIds([idA, idC, missingId], { modsDir: tempDir });
    assert.equal(res.deleted.length, 2);
    assert.deepEqual(
      res.deleted.map((d) => d.fileName).sort(),
      ['a.zip', 'c.zip']
    );
    assert.deepEqual(res.notFoundIds, [missingId]);

    const after = await scanModsDirectory({ modsDir: tempDir });
    assert.equal(after.total, 1);
    assert.equal(after.mods[0].fileName, 'b.zip');
  } finally {
    await rm(tempDir, { recursive: true, force: true });
  }
});

test('getConfiguredGeminiModels parses comma-separated models from env and summarizes zip', () => {
  const prevModels = process.env.GEMINI_MODELS;
  const prevModel = process.env.GEMINI_MODEL;
  try {
    process.env.GEMINI_MODELS = 'gemini-2.5-flash, models/gemini-2.5-pro, gemini-2.5-flash';
    delete process.env.GEMINI_MODEL;
    assert.deepEqual(getConfiguredGeminiModels(), [
      'gemini-2.5-flash',
      'gemini-2.5-pro',
    ]);

    const summary = summarizeZipForPrompt([
      {
        fileName: 'vehicles/etk800/sport.pc',
        compressionMethod: 0,
        compressedSize: 10,
        uncompressedSize: 10,
        localHeaderOffset: 0,
        isDirectory: false,
      },
      {
        fileName: 'levels/west_coast/info.json',
        compressionMethod: 0,
        compressedSize: 10,
        uncompressedSize: 10,
        localHeaderOffset: 0,
        isDirectory: false,
      },
    ]);
    assert.deepEqual(summary.configs, ['sport']);
    assert.deepEqual(summary.vehicleFolders, ['etk800']);
    assert.deepEqual(summary.levelFolders, ['west_coast']);

    const prompt = buildDescriptionPrompt({
      fileName: 'etk800.zip',
      sizeBytes: 1048576,
      name: 'ETK 800',
      author: 'Modder',
      category: 'Cars',
      brand: 'ETK',
      infoFiles: [],
      zipEntries: [],
    });
    assert.ok(prompt.includes('etk800.zip'));
    assert.ok(prompt.includes('ETK 800'));
    assert.ok(MASTER_DESCRIPTION_PROMPT.includes('EXACTLY 30 words'));
    assert.ok(MASTER_DESCRIPTION_PROMPT.includes('ModsHaven'));
    assert.ok(MASTER_DESCRIPTION_PROMPT.includes('NEVER use "#"'));
    assert.equal(
      sanitizeGeneratedDescription('#Heading **Bold** #BeamNG on ModsHaven'),
      'Heading Bold BeamNG on ModsHaven'
    );
  } finally {
    if (prevModels === undefined) delete process.env.GEMINI_MODELS;
    else process.env.GEMINI_MODELS = prevModels;
    if (prevModel === undefined) delete process.env.GEMINI_MODEL;
    else process.env.GEMINI_MODEL = prevModel;
  }
});

test('generateModDescriptionWithGemini rotates API keys round-robin and fails over on 429', async () => {
  const prevKeys = process.env.GEMINI_API_KEY;
  const prevModels = process.env.GEMINI_MODELS;
  try {
    process.env.GEMINI_API_KEY = 'key-1, key-2, key-3, key-1';
    process.env.GEMINI_MODELS = 'gemini-2.5-flash';
    resetGeminiRoundRobinCursor();

    assert.deepEqual(getGeminiApiKeys(), ['key-1', 'key-2', 'key-3']);

    const usedKeys: string[] = [];
    const mockFetch: typeof fetch = async (_url, init) => {
      const headers = init?.headers as Record<string, string>;
      const key = headers['x-goog-api-key'];
      usedKeys.push(key);

      // Fail first key with 429 on first call so it fails over to key-2
      if (usedKeys.length === 1 && key === 'key-1') {
        return new Response(JSON.stringify({ error: { message: 'rate limited' } }), {
          status: 429,
        });
      }

      return new Response(
        JSON.stringify({
          candidates: [{ content: { parts: [{ text: `Description via ${key}` }] } }],
        }),
        { status: 200 }
      );
    };

    const baseInput = {
      fileName: 'mod.zip',
      sizeBytes: 1024,
      infoFiles: [],
      zipEntries: [],
    };

    const first = await generateModDescriptionWithGemini(baseInput, {
      fetchFn: mockFetch,
    });
    assert.equal(first.description, 'Description via key-2');

    // Second call advances round-robin cursor to index 1 ('key-2'), third to 'key-3'
    const second = await generateModDescriptionWithGemini(baseInput, {
      fetchFn: mockFetch,
    });
    assert.equal(second.description, 'Description via key-2');

    const third = await generateModDescriptionWithGemini(baseInput, {
      fetchFn: mockFetch,
    });
    assert.equal(third.description, 'Description via key-3');

    assert.deepEqual(usedKeys, ['key-1', 'key-2', 'key-2', 'key-3']);
  } finally {
    resetGeminiRoundRobinCursor();
    if (prevKeys === undefined) delete process.env.GEMINI_API_KEY;
    else process.env.GEMINI_API_KEY = prevKeys;
    if (prevModels === undefined) delete process.env.GEMINI_MODELS;
    else process.env.GEMINI_MODELS = prevModels;
  }
});
