import assert from 'node:assert/strict';
import test from 'node:test';
import {
  extractCookieHeader,
  formatSiteDownloadSize,
  getSiteConfig,
  getSitePublishConfigStatus,
  MAX_SITE_IMAGE_BYTES,
  publishModToModshavenSite,
  SITE_AD_LINK,
  validateSiteModPayload,
  type SiteModPayloadInput,
} from '../lib/publish/site';

function createValidPayload(
  overrides: Partial<SiteModPayloadInput> = {}
): SiteModPayloadInput {
  return {
    name: 'BMW M3 Touring',
    author: 'ModAuthor',
    game: 'BeamNG.drive',
    downloadSize: '260.5 MB',
    brand: 'BMW',
    modType: 'car',
    description: 'High quality BeamNG.drive vehicle mod with custom JBeam and PBR.',
    downloadLink: 'https://download.modshaven.com/bmw_m3.zip',
    virustotalLink: 'https://www.virustotal.com/gui/file/abc123',
    mainImage: {
      fileName: 'main.png',
      contentType: 'image/png',
      buffer: Buffer.from('main-image-bytes'),
    },
    secondaryImages: [
      {
        fileName: 'gallery-1.jpg',
        contentType: 'image/jpeg',
        buffer: Buffer.from('gallery-image-bytes'),
      },
    ],
    ...overrides,
  };
}

test('getSiteConfig resolves auth, upload, and credentials from env', () => {
  const config = getSiteConfig({
    auth: 'https://www.modshaven.com/user/login',
    upload: 'https://www.modshaven.com/mods/AddMod',
    SITE_USERNAME: 'Admin',
    SITE_PASSWORD: 'secret-password',
  });

  assert.equal(config.loginApiUrl, 'https://www.modshaven.com/api/auth/login');
  assert.equal(
    config.presignImageApiUrl,
    'https://www.modshaven.com/api/upload/image/presign'
  );
  assert.equal(config.createModApiUrl, 'https://www.modshaven.com/api/mods');
  assert.equal(config.username, 'Admin');
  assert.equal(config.password, 'secret-password');

  assert.deepEqual(
    getSitePublishConfigStatus({
      SITE_USERNAME: 'Admin',
      SITE_PASSWORD: 'secret-password',
    }),
    {
      configured: true,
      uploadUrl: 'https://www.modshaven.com/mods/AddMod',
    }
  );
  assert.equal(getSitePublishConfigStatus({}).configured, false);
});

test('formatSiteDownloadSize formats bytes matching AddMod conventions', () => {
  assert.equal(formatSiteDownloadSize(0), '');
  assert.equal(formatSiteDownloadSize(512), '512 B');
  assert.equal(formatSiteDownloadSize(2048), '2.0 KB');
  assert.equal(formatSiteDownloadSize(260 * 1024 * 1024), '260.0 MB');
  assert.equal(formatSiteDownloadSize(2 * 1024 * 1024 * 1024), '2.00 GB');
});

test('extractCookieHeader parses set-cookie headers accurately', () => {
  const headers = new Headers();
  headers.append('set-cookie', 'token=abc123; Path=/; HttpOnly; Secure');
  headers.append('set-cookie', 'theme=dark; Path=/');
  assert.equal(extractCookieHeader(headers), 'token=abc123; theme=dark');
});

test('validateSiteModPayload validates fields and normalizes All Brands', () => {
  const valid = validateSiteModPayload(createValidPayload({ brand: 'All Brands' }));
  assert.equal(valid.brand, 'Other');

  assert.throws(
    () => validateSiteModPayload(createValidPayload({ name: 'ab' })),
    /at least 3 characters/
  );
  assert.throws(
    () => validateSiteModPayload(createValidPayload({ description: 'too short' })),
    /at least 20 characters/
  );
  assert.throws(
    () => validateSiteModPayload(createValidPayload({ mainImage: null })),
    /Primary mod image is required/
  );
  assert.throws(
    () => validateSiteModPayload(createValidPayload({ downloadLink: 'not-a-url' })),
    /Download link must be a valid HTTP or HTTPS URL/
  );
  assert.throws(
    () =>
      validateSiteModPayload(
        createValidPayload({
          mainImage: {
            fileName: 'huge.png',
            contentType: 'image/png',
            buffer: Buffer.alloc(MAX_SITE_IMAGE_BYTES + 1),
          },
        })
      ),
    /10 MB size limit/
  );
});

test('publishModToModshavenSite authenticates, presigns images, and posts FormData', async () => {
  const calls: Array<{ url: string; method: string; headers: Headers; body: unknown }> = [];

  const mockFetch: typeof fetch = async (input, init) => {
    const url = typeof input === 'string' ? input : input.toString();
    const method = init?.method ?? 'GET';
    const headers = new Headers(init?.headers);
    calls.push({ url, method, headers, body: init?.body });

    if (url === 'https://www.modshaven.com/api/auth/login') {
      const resHeaders = new Headers({ 'Content-Type': 'application/json' });
      resHeaders.append('set-cookie', 'token=session-xyz; Path=/; HttpOnly');
      return new Response(JSON.stringify({ success: true }), {
        status: 200,
        headers: resHeaders,
      });
    }

    if (url === 'https://www.modshaven.com/api/upload/image/presign') {
      const parsed = JSON.parse(String(init?.body)) as { fileName: string };
      return new Response(
        JSON.stringify({
          uploadUrl: `https://r2.example.com/upload/${parsed.fileName}`,
          publicUrl: `https://image.modshaven.com/mods/${parsed.fileName}`,
        }),
        { status: 200, headers: { 'Content-Type': 'application/json' } }
      );
    }

    if (url.startsWith('https://r2.example.com/upload/')) {
      return new Response('', { status: 200 });
    }

    if (url === 'https://www.modshaven.com/api/mods') {
      return new Response(JSON.stringify({ slug: 'bmw-m3-touring' }), {
        status: 201,
        headers: { 'Content-Type': 'application/json' },
      });
    }

    throw new Error(`Unexpected fetch URL: ${url}`);
  };

  const config = getSiteConfig({
    auth: 'https://www.modshaven.com/user/login',
    upload: 'https://www.modshaven.com/mods/AddMod',
    SITE_USERNAME: 'Admin',
    SITE_PASSWORD: 'pw',
  });

  const stages: string[] = [];
  const result = await publishModToModshavenSite({
    payload: createValidPayload(),
    config,
    fetchFn: mockFetch,
    onProgress: (evt) => stages.push(evt.stage),
  });

  assert.equal(result.success, true);
  assert.equal(result.slug, 'bmw-m3-touring');
  assert.equal(result.modUrl, 'https://www.modshaven.com/mods/bmw-m3-touring');
  assert.deepEqual(stages, [
    'authenticating',
    'uploading_images',
    'uploading_images',
    'publishing',
    'complete',
  ]);

  const loginCall = calls[0];
  assert.equal(loginCall.url, 'https://www.modshaven.com/api/auth/login');
  assert.deepEqual(JSON.parse(String(loginCall.body)), {
    fullName: 'Admin',
    password: 'pw',
  });

  const createCall = calls[calls.length - 1];
  assert.equal(createCall.url, 'https://www.modshaven.com/api/mods');
  assert.equal(createCall.headers.get('cookie'), 'token=session-xyz');
  assert.ok(createCall.body instanceof FormData);

  const form = createCall.body as FormData;
  assert.equal(form.get('name'), 'BMW M3 Touring');
  assert.equal(form.get('author'), 'ModAuthor');
  assert.equal(form.get('game'), 'BeamNG.drive');
  assert.equal(form.get('Download_size'), '260.5 MB');
  assert.equal(form.get('brand'), 'BMW');
  assert.equal(form.get('mod_type'), 'car');
  assert.equal(form.get('Download_link'), 'https://download.modshaven.com/bmw_m3.zip');
  assert.equal(
    form.get('Virustotal_link'),
    'https://www.virustotal.com/gui/file/abc123'
  );
  assert.equal(form.get('AD_link'), SITE_AD_LINK);
  assert.equal(
    form.get('mod_image_url'),
    'https://image.modshaven.com/mods/main.png'
  );
  assert.deepEqual(form.getAll('images_urls[]'), [
    'https://image.modshaven.com/mods/gallery-1.jpg',
  ]);
});

test('publishModToModshavenSite falls back to FormData files if presign fails', async () => {
  let submittedForm: FormData | null = null;

  const mockFetch: typeof fetch = async (input, init) => {
    const url = typeof input === 'string' ? input : input.toString();

    if (url === 'https://www.modshaven.com/api/auth/login') {
      const resHeaders = new Headers();
      resHeaders.append('set-cookie', 'token=session-fallback');
      return new Response(JSON.stringify({ success: true }), {
        status: 200,
        headers: resHeaders,
      });
    }

    if (url === 'https://www.modshaven.com/api/upload/image/presign') {
      return new Response(JSON.stringify({ error: 'Presign disabled' }), { status: 500 });
    }

    if (url === 'https://www.modshaven.com/api/mods') {
      submittedForm = init?.body as FormData;
      return new Response(JSON.stringify({ slug: 'fallback-mod' }), { status: 200 });
    }

    throw new Error(`Unexpected URL: ${url}`);
  };

  const config = getSiteConfig({
    SITE_USERNAME: 'Admin',
    SITE_PASSWORD: 'pw',
  });

  const result = await publishModToModshavenSite({
    payload: createValidPayload({ virustotalLink: '' }),
    config,
    fetchFn: mockFetch,
  });

  assert.equal(result.slug, 'fallback-mod');
  const form = submittedForm as FormData | null;
  if (!form) {
    assert.fail('Expected FormData to be submitted');
  }
  assert.equal(form.get('mod_image_url'), null);
  assert.ok(form.get('mod_image') instanceof Blob);
  assert.equal(form.getAll('images').length, 1);
  assert.equal(form.get('Virustotal_link'), null);
});
