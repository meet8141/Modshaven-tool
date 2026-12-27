export type SiteGame = 'BeamNG.drive' | 'Assetto Corsa';

export type SitePublishStage =
  | 'authenticating'
  | 'uploading_images'
  | 'publishing'
  | 'complete';

export interface SiteImageInput {
  fileName: string;
  contentType: string;
  buffer: Buffer;
}

export interface SiteModPayloadInput {
  name: string;
  author: string;
  game: string;
  downloadSize: string;
  brand: string;
  modType: string;
  description: string;
  downloadLink: string;
  virustotalLink?: string;
  downloadsCount?: number;
  mainImage: SiteImageInput | null;
  secondaryImages: SiteImageInput[];
}

export interface SitePublishResult {
  success: true;
  slug: string | null;
  modUrl: string | null;
  message: string;
}

export interface SiteConfig {
  authUrl: string;
  uploadUrl: string;
  origin: string;
  loginApiUrl: string;
  presignImageApiUrl: string;
  createModApiUrl: string;
  username: string;
  password: string;
}

export const SITE_AD_LINK = 'https://uplcm.com/4/9283523';
export const MAX_SITE_IMAGE_BYTES = 10 * 1024 * 1024; // 10 MiB

const DEFAULT_AUTH_URL = 'https://www.modshaven.com/user/login';
const DEFAULT_UPLOAD_URL = 'https://www.modshaven.com/mods/AddMod';

function normalizeHttpUrl(raw: string | undefined, fallback: string): string {
  const trimmed = raw?.trim();
  if (!trimmed) return fallback;
  const parsed = new URL(trimmed);
  if (parsed.protocol !== 'http:' && parsed.protocol !== 'https:') {
    throw new Error(`Invalid site URL protocol for "${trimmed}".`);
  }
  return parsed.toString();
}

export function getSiteConfig(
  env: Record<string, string | undefined> = process.env
): SiteConfig {
  const authUrl = normalizeHttpUrl(env.auth, DEFAULT_AUTH_URL);
  const uploadUrl = normalizeHttpUrl(env.upload, DEFAULT_UPLOAD_URL);
  const authOrigin = new URL(authUrl).origin;
  const uploadOrigin = new URL(uploadUrl).origin;
  const username = env.SITE_USERNAME?.trim() ?? '';
  const password = env.SITE_PASSWORD?.trim() ?? '';

  return {
    authUrl,
    uploadUrl,
    origin: uploadOrigin,
    loginApiUrl: `${authOrigin}/api/auth/login`,
    presignImageApiUrl: `${uploadOrigin}/api/upload/image/presign`,
    createModApiUrl: `${uploadOrigin}/api/mods`,
    username,
    password,
  };
}

export function getSitePublishConfigStatus(
  env: Record<string, string | undefined> = process.env
): { configured: boolean; uploadUrl: string } {
  try {
    const config = getSiteConfig(env);
    return {
      configured: Boolean(config.username && config.password),
      uploadUrl: config.uploadUrl,
    };
  } catch {
    return {
      configured: false,
      uploadUrl: DEFAULT_UPLOAD_URL,
    };
  }
}

export function formatSiteDownloadSize(bytes: number): string {
  if (!Number.isFinite(bytes) || bytes <= 0) return '';
  if (bytes < 1024) return `${bytes} B`;
  if (bytes < 1048576) return `${(bytes / 1024).toFixed(1)} KB`;
  if (bytes < 1073741824) return `${(bytes / 1048576).toFixed(1)} MB`;
  return `${(bytes / 1073741824).toFixed(2)} GB`;
}

export function extractCookieHeader(headers: Headers): string {
  const withGetSetCookie = headers as Headers & { getSetCookie?: () => string[] };
  const rawSetCookies =
    typeof withGetSetCookie.getSetCookie === 'function'
      ? withGetSetCookie.getSetCookie()
      : [];

  const cookies: string[] = [];
  for (const item of rawSetCookies) {
    const pair = item.split(';')[0]?.trim();
    if (pair && pair.includes('=')) {
      cookies.push(pair);
    }
  }

  if (cookies.length === 0) {
    const fallback = headers.get('set-cookie');
    if (fallback) {
      for (const segment of fallback.split(/,(?=[^;,\s]+=)/)) {
        const pair = segment.split(';')[0]?.trim();
        if (pair && pair.includes('=')) {
          cookies.push(pair);
        }
      }
    }
  }

  return cookies.join('; ');
}

function assertValidHttpUrl(value: string, label: string): string {
  const trimmed = value.trim();
  let parsed: URL;
  try {
    parsed = new URL(trimmed);
  } catch {
    throw new Error(`${label} must be a valid HTTP or HTTPS URL.`);
  }
  if (parsed.protocol !== 'http:' && parsed.protocol !== 'https:') {
    throw new Error(`${label} must be a valid HTTP or HTTPS URL.`);
  }
  return trimmed;
}

export function validateSiteModPayload(input: SiteModPayloadInput): {
  name: string;
  author: string;
  game: SiteGame;
  downloadSize: string;
  brand: string;
  modType: string;
  description: string;
  downloadLink: string;
  virustotalLink: string | null;
  downloadsCount: number;
  mainImage: SiteImageInput;
  secondaryImages: SiteImageInput[];
} {
  const name = input.name.trim();
  if (name.length < 3) {
    throw new Error('Mod name must be at least 3 characters long.');
  }
  if (name.length > 120) {
    throw new Error('Mod name cannot exceed 120 characters.');
  }

  const author = input.author.trim();
  if (!author) {
    throw new Error('Author name is required.');
  }
  if (author.length > 80) {
    throw new Error('Author name cannot exceed 80 characters.');
  }

  const game = input.game.trim();
  if (game !== 'BeamNG.drive' && game !== 'Assetto Corsa') {
    throw new Error('Game must be BeamNG.drive or Assetto Corsa.');
  }

  const downloadSize = input.downloadSize.trim();
  if (!downloadSize) {
    throw new Error('Download size is required (e.g. 260 MB).');
  }

  const rawBrand = input.brand.trim();
  if (!rawBrand) {
    throw new Error('Brand is required.');
  }
  const brand = rawBrand.toLowerCase() === 'all brands' ? 'Other' : rawBrand;

  const modType = input.modType.trim();
  if (!modType) {
    throw new Error('Category / Mod Type is required.');
  }

  const description = input.description.trim();
  if (description.length < 20) {
    throw new Error('Description must be at least 20 characters long.');
  }

  if (!input.mainImage || input.mainImage.buffer.byteLength === 0) {
    throw new Error('Primary mod image is required.');
  }
  if (input.mainImage.buffer.byteLength > MAX_SITE_IMAGE_BYTES) {
    throw new Error('Primary image exceeds the 10 MB size limit.');
  }

  for (const img of input.secondaryImages) {
    if (img.buffer.byteLength > MAX_SITE_IMAGE_BYTES) {
      throw new Error(`Secondary image "${img.fileName}" exceeds the 10 MB size limit.`);
    }
  }

  const rawDownloadLink = input.downloadLink.trim();
  if (!rawDownloadLink) {
    throw new Error('Download link is required. Upload the mod to R2 or enter a URL.');
  }
  const downloadLink = assertValidHttpUrl(rawDownloadLink, 'Download link');

  const rawVtLink = input.virustotalLink?.trim() ?? '';
  const virustotalLink = rawVtLink
    ? assertValidHttpUrl(rawVtLink, 'VirusTotal link')
    : null;

  const downloadsCount =
    typeof input.downloadsCount === 'number' &&
    Number.isFinite(input.downloadsCount) &&
    input.downloadsCount >= 0
      ? Math.floor(input.downloadsCount)
      : 0;

  return {
    name,
    author,
    game,
    downloadSize,
    brand,
    modType,
    description,
    downloadLink,
    virustotalLink,
    downloadsCount,
    mainImage: input.mainImage,
    secondaryImages: input.secondaryImages,
  };
}

async function parseErrorMessage(response: Response, fallback: string): Promise<string> {
  try {
    const text = await response.text();
    if (!text) return `${fallback} (${response.status})`;
    const parsed = JSON.parse(text) as { error?: unknown; message?: unknown };
    if (typeof parsed.error === 'string' && parsed.error.trim()) {
      return parsed.error.trim();
    }
    if (typeof parsed.message === 'string' && parsed.message.trim()) {
      return parsed.message.trim();
    }
    return `${fallback} (${response.status})`;
  } catch {
    return `${fallback} (${response.status})`;
  }
}

export async function loginToModshavenSite(options: {
  config: SiteConfig;
  fetchFn?: typeof fetch;
  abortSignal?: AbortSignal;
}): Promise<string> {
  const { config, abortSignal } = options;
  const fetchFn = options.fetchFn ?? fetch;

  if (!config.username || !config.password) {
    throw new Error(
      'Site credentials are missing. Add SITE_USERNAME and SITE_PASSWORD to .env.'
    );
  }

  const response = await fetchFn(config.loginApiUrl, {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify({
      fullName: config.username,
      password: config.password,
    }),
    signal: abortSignal,
  });

  if (!response.ok) {
    throw new Error(await parseErrorMessage(response, 'Site login failed'));
  }

  const cookieHeader = extractCookieHeader(response.headers);
  if (!cookieHeader) {
    throw new Error('Site login succeeded but no session cookie was returned.');
  }

  return cookieHeader;
}

type UploadedImageTarget =
  | { kind: 'url'; url: string }
  | { kind: 'file'; image: SiteImageInput };

async function uploadImageToSite(options: {
  config: SiteConfig;
  cookieHeader: string;
  image: SiteImageInput;
  fetchFn: typeof fetch;
  abortSignal?: AbortSignal;
}): Promise<UploadedImageTarget> {
  const { config, cookieHeader, image, fetchFn, abortSignal } = options;

  try {
    const presignRes = await fetchFn(config.presignImageApiUrl, {
      method: 'POST',
      headers: {
        'Content-Type': 'application/json',
        Cookie: cookieHeader,
      },
      body: JSON.stringify({
        fileName: image.fileName,
        contentType: image.contentType || 'application/octet-stream',
        fileSize: image.buffer.byteLength,
        folder: 'mods',
      }),
      signal: abortSignal,
    });

    if (!presignRes.ok) {
      return { kind: 'file', image };
    }

    const presignData = (await presignRes.json()) as {
      uploadUrl?: string;
      publicUrl?: string;
    };

    if (!presignData.uploadUrl || !presignData.publicUrl) {
      return { kind: 'file', image };
    }

    const putRes = await fetchFn(presignData.uploadUrl, {
      method: 'PUT',
      headers: {
        'Content-Type': image.contentType || 'application/octet-stream',
      },
      body: new Uint8Array(image.buffer),
      signal: abortSignal,
    });

    if (!putRes.ok) {
      return { kind: 'file', image };
    }

    return { kind: 'url', url: presignData.publicUrl };
  } catch (err) {
    if (abortSignal?.aborted || (err instanceof Error && err.name === 'AbortError')) {
      throw err;
    }
    return { kind: 'file', image };
  }
}

export async function publishModToModshavenSite(options: {
  payload: SiteModPayloadInput;
  config?: SiteConfig;
  fetchFn?: typeof fetch;
  abortSignal?: AbortSignal;
  onProgress?: (event: {
    stage: SitePublishStage;
    progress: number;
    detail?: string;
  }) => void;
}): Promise<SitePublishResult> {
  const config = options.config ?? getSiteConfig();
  const fetchFn = options.fetchFn ?? fetch;
  const validated = validateSiteModPayload(options.payload);

  if (options.abortSignal?.aborted) {
    throw new Error('Upload cancelled.');
  }

  options.onProgress?.({
    stage: 'authenticating',
    progress: 10,
    detail: 'Signing in to modshaven.com…',
  });

  const cookieHeader = await loginToModshavenSite({
    config,
    fetchFn,
    abortSignal: options.abortSignal,
  });

  const totalImages = 1 + validated.secondaryImages.length;
  let uploadedCount = 0;

  const emitImageProgress = (label: string) => {
    const progress = 20 + Math.round((uploadedCount / totalImages) * 55);
    options.onProgress?.({
      stage: 'uploading_images',
      progress,
      detail: `Uploading image ${Math.min(uploadedCount + 1, totalImages)} of ${totalImages} (${label})…`,
    });
  };

  emitImageProgress(validated.mainImage.fileName);
  const mainTarget = await uploadImageToSite({
    config,
    cookieHeader,
    image: validated.mainImage,
    fetchFn,
    abortSignal: options.abortSignal,
  });
  uploadedCount += 1;

  const secondaryTargets: UploadedImageTarget[] = [];
  for (const img of validated.secondaryImages) {
    emitImageProgress(img.fileName);
    const target = await uploadImageToSite({
      config,
      cookieHeader,
      image: img,
      fetchFn,
      abortSignal: options.abortSignal,
    });
    secondaryTargets.push(target);
    uploadedCount += 1;
  }

  options.onProgress?.({
    stage: 'publishing',
    progress: 85,
    detail: 'Creating mod listing on modshaven.com…',
  });

  const formData = new FormData();
  formData.set('name', validated.name);
  formData.set('author', validated.author);
  formData.set('game', validated.game);
  formData.set('Downloads', String(validated.downloadsCount));
  formData.set('Download_size', validated.downloadSize);
  formData.set('brand', validated.brand);
  formData.set('mod_type', validated.modType);
  formData.set('description', validated.description);
  formData.set('Download_link', validated.downloadLink);
  if (validated.virustotalLink) {
    formData.set('Virustotal_link', validated.virustotalLink);
  }
  formData.set('AD_link', SITE_AD_LINK);

  if (mainTarget.kind === 'url') {
    formData.set('mod_image_url', mainTarget.url);
  } else {
    const blob = new Blob([new Uint8Array(mainTarget.image.buffer)], {
      type: mainTarget.image.contentType || 'application/octet-stream',
    });
    formData.set('mod_image', blob, mainTarget.image.fileName);
  }

  for (const target of secondaryTargets) {
    if (target.kind === 'url') {
      formData.append('images_urls[]', target.url);
    } else {
      const blob = new Blob([new Uint8Array(target.image.buffer)], {
        type: target.image.contentType || 'application/octet-stream',
      });
      formData.append('images', blob, target.image.fileName);
    }
  }

  const createRes = await fetchFn(config.createModApiUrl, {
    method: 'POST',
    headers: {
      Cookie: cookieHeader,
    },
    body: formData,
    redirect: 'manual',
    signal: options.abortSignal,
  });

  if (createRes.status >= 300 && createRes.status < 400) {
    const location = createRes.headers.get('location') ?? '';
    throw new Error(
      location.includes('login')
        ? 'Site rejected session cookie (redirected to login). Check SITE_USERNAME / SITE_PASSWORD and account role.'
        : `Unexpected redirect (${createRes.status}) from site API.`
    );
  }

  if (!createRes.ok) {
    throw new Error(await parseErrorMessage(createRes, 'Failed to create mod on site'));
  }

  const created = (await createRes.json().catch(() => ({}))) as {
    slug?: unknown;
    message?: unknown;
  };

  const slug =
    typeof created.slug === 'string' && created.slug.trim() ? created.slug.trim() : null;
  const modUrl = slug ? `${config.origin}/mods/${encodeURIComponent(slug)}` : null;

  options.onProgress?.({
    stage: 'complete',
    progress: 100,
    detail: 'Mod published to modshaven.com!',
  });

  return {
    success: true,
    slug,
    modUrl,
    message:
      typeof created.message === 'string' && created.message.trim()
        ? created.message.trim()
        : 'Mod created successfully.',
  };
}

