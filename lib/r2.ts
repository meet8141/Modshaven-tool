import { createReadStream } from 'node:fs';
import { stat } from 'node:fs/promises';
import {
  CopyObjectCommand,
  DeleteObjectCommand,
  DeleteObjectsCommand,
  HeadObjectCommand,
  ListObjectsV2Command,
  PutObjectCommand,
  S3Client,
} from '@aws-sdk/client-s3';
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

export interface R2ObjectSummary {
  key: string;
  sizeBytes: number;
  lastModified: string | null;
  etag: string | null;
  publicUrl: string;
}

export interface R2ListResult {
  bucketName: string;
  publicUrl: string;
  totalCount: number;
  totalSizeBytes: number;
  objects: R2ObjectSummary[];
}

/**
 * Lists objects in the configured Cloudflare R2 bucket.
 */
export async function listR2Objects(prefix?: string): Promise<R2ListResult> {
  const config = getR2Config();
  const client = getR2Client(config);
  const objects: R2ObjectSummary[] = [];
  let continuationToken: string | undefined;
  let totalSizeBytes = 0;

  do {
    const response = await client.send(
      new ListObjectsV2Command({
        Bucket: config.bucketName,
        Prefix: prefix?.trim() || undefined,
        ContinuationToken: continuationToken,
        MaxKeys: 1000,
      })
    );

    for (const item of response.Contents ?? []) {
      if (!item.Key) continue;
      const sizeBytes = typeof item.Size === 'number' ? item.Size : 0;
      totalSizeBytes += sizeBytes;
      objects.push({
        key: item.Key,
        sizeBytes,
        lastModified: item.LastModified ? item.LastModified.toISOString() : null,
        etag: item.ETag ? item.ETag.replaceAll('"', '') : null,
        publicUrl: buildR2PublicUrl(item.Key, config.publicUrl),
      });
    }

    continuationToken = response.IsTruncated ? response.NextContinuationToken : undefined;
  } while (continuationToken && objects.length < 5000);

  objects.sort((a, b) => {
    const timeA = a.lastModified ? Date.parse(a.lastModified) : 0;
    const timeB = b.lastModified ? Date.parse(b.lastModified) : 0;
    if (timeB !== timeA) return timeB - timeA;
    return a.key.localeCompare(b.key);
  });

  return {
    bucketName: config.bucketName,
    publicUrl: config.publicUrl,
    totalCount: objects.length,
    totalSizeBytes,
    objects,
  };
}

/**
 * Uploads an in-memory buffer directly to R2 under the given object key.
 */
export async function uploadBufferToR2(options: {
  key: string;
  body: Buffer | Uint8Array;
  contentType?: string;
}): Promise<{ key: string; publicUrl: string; sizeBytes: number }> {
  const config = getR2Config();
  const client = getR2Client(config);
  const cleanKey = options.key.replace(/^\/+/, '').trim();

  if (!cleanKey) {
    throw new Error('Object key cannot be empty.');
  }

  await client.send(
    new PutObjectCommand({
      Bucket: config.bucketName,
      Key: cleanKey,
      Body: options.body,
      ContentType: options.contentType || 'application/octet-stream',
    })
  );

  return {
    key: cleanKey,
    publicUrl: buildR2PublicUrl(cleanKey, config.publicUrl),
    sizeBytes: options.body.byteLength,
  };
}

function encodeCopySource(bucketName: string, key: string): string {
  const encodedKey = key
    .split('/')
    .map((segment) => encodeURIComponent(segment))
    .join('/');
  return `${bucketName}/${encodedKey}`;
}

/**
 * Renames an R2 object by copying it to newKey and deleting oldKey.
 */
export async function renameR2Object(options: {
  oldKey: string;
  newKey: string;
}): Promise<{ oldKey: string; newKey: string; publicUrl: string }> {
  const config = getR2Config();
  const client = getR2Client(config);
  const oldKey = options.oldKey.replace(/^\/+/, '').trim();
  const newKey = options.newKey.replace(/^\/+/, '').trim();

  if (!oldKey || !newKey) {
    throw new Error('Both oldKey and newKey are required.');
  }
  if (oldKey === newKey) {
    throw new Error('New key must be different from the current key.');
  }

  const targetStatus = await checkR2ObjectExists(newKey);
  if (targetStatus.exists) {
    throw new Error(`An object named "${newKey}" already exists in R2.`);
  }

  await client.send(
    new CopyObjectCommand({
      Bucket: config.bucketName,
      CopySource: encodeCopySource(config.bucketName, oldKey),
      Key: newKey,
    })
  );

  await client.send(
    new DeleteObjectCommand({
      Bucket: config.bucketName,
      Key: oldKey,
    })
  );

  return {
    oldKey,
    newKey,
    publicUrl: buildR2PublicUrl(newKey, config.publicUrl),
  };
}

/**
 * Deletes one or more objects from R2.
 */
export async function deleteR2Objects(keys: string[]): Promise<{
  deletedKeys: string[];
}> {
  const config = getR2Config();
  const client = getR2Client(config);
  const cleanKeys = Array.from(
    new Set(keys.map((k) => k.replace(/^\/+/, '').trim()).filter(Boolean))
  );

  if (cleanKeys.length === 0) {
    return { deletedKeys: [] };
  }

  const deletedKeys: string[] = [];
  for (let i = 0; i < cleanKeys.length; i += 1000) {
    const batch = cleanKeys.slice(i, i + 1000);
    await client.send(
      new DeleteObjectsCommand({
        Bucket: config.bucketName,
        Delete: {
          Objects: batch.map((Key) => ({ Key })),
          Quiet: false,
        },
      })
    );
    deletedKeys.push(...batch);
  }

  return { deletedKeys };
}

