import { createReadStream } from 'node:fs';
import { stat } from 'node:fs/promises';
import { HeadObjectCommand, S3Client } from '@aws-sdk/client-s3';
import { Upload } from '@aws-sdk/lib-storage';

export interface R2Config {
  endpoint: string;
  accessKeyId: string;
  secretAccessKey: string;
  bucketName: string;
  publicUrl: string;
}

export function getR2Config(): R2Config {
  const endpoint = process.env.UPLOAD_R2_ENDPOINT?.trim();
  const accessKeyId = process.env.UPLOAD_R2_ACCESS_KEY_ID?.trim();
  const secretAccessKey = process.env.UPLOAD_R2_SECRET_ACCESS_KEY?.trim();
  const bucketName = process.env.UPLOAD_R2_BUCKET_NAME?.trim();
  const publicUrl = process.env.UPLOAD_R2_PUBLIC_URL?.trim();

  if (!endpoint || !accessKeyId || !secretAccessKey || !bucketName || !publicUrl) {
    throw new Error(
      'R2 configuration is incomplete. Check UPLOAD_R2_* variables in .env.'
    );
  }

  return {
    endpoint,
    accessKeyId,
    secretAccessKey,
    bucketName,
    publicUrl: publicUrl.replace(/\/+$/, ''),
  };
}

let cachedClient: S3Client | null = null;
let cachedEndpoint: string | null = null;

function getR2Client(config: R2Config): S3Client {
  if (cachedClient && cachedEndpoint === config.endpoint) {
    return cachedClient;
  }

  cachedClient = new S3Client({
    region: 'auto',
    endpoint: config.endpoint,
    credentials: {
      accessKeyId: config.accessKeyId,
      secretAccessKey: config.secretAccessKey,
    },
  });
  cachedEndpoint = config.endpoint;
  return cachedClient;
}

export function buildR2PublicUrl(key: string, baseUrl?: string): string {
  const resolvedBase = (
    baseUrl ??
    process.env.UPLOAD_R2_PUBLIC_URL?.trim() ??
    'https://download.modshaven.com'
  ).replace(/\/+$/, '');
  const cleanKey = key.replace(/^\/+/, '');
  return `${resolvedBase}/${cleanKey}`;
}

export async function checkR2ObjectExists(key: string): Promise<{
  exists: boolean;
  publicUrl: string | null;
  sizeBytes: number | null;
}> {
  const config = getR2Config();
  const client = getR2Client(config);
  const cleanKey = key.replace(/^\/+/, '');

  try {
    const head = await client.send(
      new HeadObjectCommand({
        Bucket: config.bucketName,
        Key: cleanKey,
      })
    );

    return {
      exists: true,
      publicUrl: buildR2PublicUrl(cleanKey, config.publicUrl),
      sizeBytes: typeof head.ContentLength === 'number' ? head.ContentLength : null,
    };
  } catch (error) {
    const status = (error as { $metadata?: { httpStatusCode?: number } })?.$metadata
      ?.httpStatusCode;
    const name = (error as { name?: string })?.name;
    if (status === 404 || name === 'NotFound' || name === 'NoSuchKey') {
      return {
        exists: false,
        publicUrl: null,
        sizeBytes: null,
      };
    }
    throw error;
  }
}

export async function uploadFileToR2(options: {
  key: string;
  filePath: string;
  contentType?: string;
  abortSignal?: AbortSignal;
  onProgress?: (info: { loaded: number; total: number; progress: number }) => void;
}): Promise<{ key: string; publicUrl: string; sizeBytes: number }> {
  const config = getR2Config();
  const client = getR2Client(config);
  const cleanKey = options.key.replace(/^\/+/, '');

  const fileStat = await stat(/*turbopackIgnore: true*/ options.filePath);
  const total = fileStat.size;
  const stream = createReadStream(/*turbopackIgnore: true*/ options.filePath);

  if (options.abortSignal?.aborted) {
    stream.destroy();
    throw new Error('Upload cancelled.');
  }

  const upload = new Upload({
    client,
    params: {
      Bucket: config.bucketName,
      Key: cleanKey,
      Body: stream,
      ContentType: options.contentType ?? 'application/zip',
    },
    queueSize: 3,
    partSize: 5 * 1024 * 1024,
    leavePartsOnError: false,
  });

  const onAbort = () => {
    void upload.abort().catch(() => {});
    stream.destroy();
  };

  if (options.abortSignal) {
    options.abortSignal.addEventListener('abort', onAbort, { once: true });
  }

  if (options.onProgress) {
    options.onProgress({ loaded: 0, total, progress: 0 });
    let lastPercent = -1;

    upload.on('httpUploadProgress', (evt) => {
      const loaded = evt.loaded ?? 0;
      const effectiveTotal = evt.total ?? total;
      const percent =
        effectiveTotal > 0
          ? Math.min(99, Math.floor((loaded / effectiveTotal) * 100))
          : 0;

      if (percent > lastPercent || loaded === effectiveTotal) {
        lastPercent = percent;
        options.onProgress?.({
          loaded,
          total: effectiveTotal,
          progress: percent,
        });
      }
    });
  }

  try {
    await upload.done();
  } finally {
    if (options.abortSignal) {
      options.abortSignal.removeEventListener('abort', onAbort);
    }
  }

  options.onProgress?.({ loaded: total, total, progress: 100 });

  return {
    key: cleanKey,
    publicUrl: buildR2PublicUrl(cleanKey, config.publicUrl),
    sizeBytes: total,
  };
}

