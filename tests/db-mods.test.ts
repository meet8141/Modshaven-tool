import assert from 'node:assert/strict';
import test from 'node:test';
import { serializeDbMod, validateDbModUpdateInput } from '../lib/db/mods';

function createValidUpdateBody(overrides: Record<string, unknown> = {}) {
  return {
    name: 'Mercedes-Benz SLK 55 AMG',
    slug: 'mercedes-benz-slk-55-amg',
    description: 'Detailed Mercedes SLK 55 AMG mod for BeamNG.drive.',
    author: 'Kenemation',
    game: 'BeamNG.drive',
    brand: 'Mercedes',
    mod_type: 'car',
    downloads_size: '178 MB',
    downloads: 1558,
    download_link: 'https://download.modshaven.com/slk.zip',
    Virustotal_link: 'https://www.virustotal.com/gui/file/abc123',
    AD_link: 'https://omg10.com/4/9283523',
    mod_image: 'https://image.modshaven.com/mods/slk-cover.webp',
    images: [
      'https://image.modshaven.com/mods/slk-1.webp',
      'https://image.modshaven.com/mods/slk-2.webp',
    ],
    tags: ['mercedes', 'amg', 'mercedes'],
    featured: true,
    ads_mode: 1,
    ...overrides,
  };
}

test('serializeDbMod normalizes MongoDB document fields and dates', () => {
  const serialized = serializeDbMod({
    _id: { toString: () => '693f130b78cd1a8b5a9ae854' },
    name: 'Test Mod',
    slug: 'test-mod',
    description: 'Test description',
    author: 'Tester',
    game: 'BeamNG.drive',
    brand: 'BMW',
    mod_type: 'car',
    downloads_size: '120 MB',
    downloads: 42,
    download_link: 'https://download.modshaven.com/test.zip',
    Virustotal_link: '',
    AD_link: '',
    mod_image: 'https://image.modshaven.com/mods/cover.webp',
    images: ['https://image.modshaven.com/mods/1.webp', '', 123],
    tags: ['drift', 'pbr'],
    featured: true,
    ads_mode: 1,
    date_added: new Date('2026-01-01T00:00:00.000Z'),
    updatedAt: new Date('2026-01-02T00:00:00.000Z'),
  });

  assert.equal(serialized.id, '693f130b78cd1a8b5a9ae854');
  assert.equal(serialized.mod_type, 'car');
  assert.deepEqual(serialized.images, ['https://image.modshaven.com/mods/1.webp']);
  assert.deepEqual(serialized.tags, ['drift', 'pbr']);
  assert.equal(serialized.featured, true);
  assert.equal(serialized.date_added, '2026-01-01T00:00:00.000Z');
  assert.equal(serialized.updatedAt, '2026-01-02T00:00:00.000Z');
});

test('validateDbModUpdateInput validates URLs, slug, and deduplicates tags', () => {
  const valid = validateDbModUpdateInput(createValidUpdateBody());
  assert.deepEqual(valid.tags, ['mercedes', 'amg']);
  assert.equal(valid.featured, true);
  assert.equal(valid.downloads, 1558);

  assert.throws(
    () => validateDbModUpdateInput(createValidUpdateBody({ slug: 'bad slug!' })),
    /letters, numbers, and hyphens/
  );
  assert.throws(
    () =>
      validateDbModUpdateInput(createValidUpdateBody({ download_link: 'ftp://bad' })),
    /Download link must be a valid HTTP or HTTPS URL/
  );
  assert.throws(
    () =>
      validateDbModUpdateInput(
        createValidUpdateBody({ images: ['not-a-valid-url'] })
      ),
    /Invalid gallery image URL/
  );
  assert.throws(
    () => validateDbModUpdateInput(createValidUpdateBody({ downloads: -5 })),
    /non-negative number/
  );
});

