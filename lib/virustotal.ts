import { createHash } from 'node:crypto';
import { createReadStream, openAsBlob } from 'node:fs';
import { stat } from 'node:fs/promises';

const VT_BASE_URL = 'https://www.virustotal.com/api/v3';
const VT_DIRECT_UPLOAD_LIMIT = 32 * 1024 * 1024; // 32 MiB
const VT_MAX_FILE_LIMIT = 650 * 1024 * 1024; // 650 MiB

export interface VirusTotalStats {
  malicious: number;
  suspicious: number;
  undetected: number;
  harmless: number;
}

export interface VirusTotalScanResult {
  status: 'existing' | 'queued';
  sha256: string;
  link: string;
  analysisId?: string;
  stats?: VirusTotalStats;
}

export type VirusTotalStage = 'hashing' | 'lookup' | 'uploading' | 'complete';

export interface VirusTotalProgressEvent {
  stage: VirusTotalStage;
  progress: number;
  loaded: number;
  total: number;
}

function getVirusTotalApiKey(): string {
  const key = process.env.VIRUSTOTAL_API_KEY?.trim();
  if (!key) {
    throw new Error('VIRUSTOTAL_API_KEY environment variable is not set.');
  }
  return key;
}

export function buildVirusTotalGuiUrl(sha256: string): string {
  return `https://www.virustotal.com/gui/file/${sha256}`;
}

export async function computeFileSha256(
  filePath: string,
  options: {
    abortSignal?: AbortSignal;
    onProgress?: (loaded: number, total: number) => void;
  } = {}
): Promise<{ sha256: string; sizeBytes: number }> {
  const fileStat = await stat(/*turbopackIgnore: true*/ filePath);
  const total = fileStat.size;

  if (options.abortSignal?.aborted) {
    throw new Error('Scan cancelled.');
  }

  const sha256 = await new Promise<string>((resolve, reject) => {
    const hash = createHash('sha256');
    const stream = createReadStream(/*turbopackIgnore: true*/ filePath);
    let loaded = 0;
    let lastEmitTime = 0;

    const onAbort = () => {
      stream.destroy();
      reject(new Error('Scan cancelled.'));
    };

    if (options.abortSignal) {
      options.abortSignal.addEventListener('abort', onAbort, { once: true });
    }

    stream.on('data', (chunk: Buffer | string) => {
      hash.update(chunk);
      if (options.onProgress) {
        loaded += typeof chunk === 'string' ? Buffer.byteLength(chunk) : chunk.length;
        const now = Date.now();
        if (now - lastEmitTime >= 120 || loaded >= total) {
          lastEmitTime = now;
          options.onProgress(loaded, total);
        }
      }
    });
    stream.on('error', (err) => {
      if (options.abortSignal) {
        options.abortSignal.removeEventListener('abort', onAbort);
      }
      reject(err);
    });
    stream.on('end', () => {
      if (options.abortSignal) {
        options.abortSignal.removeEventListener('abort', onAbort);
      }
      resolve(hash.digest('hex'));
    });
  });

  return { sha256, sizeBytes: total };
}

export async function lookupVirusTotalByHash(
  sha256: string,
  abortSignal?: AbortSignal
): Promise<{
  found: boolean;
  sha256: string;
  link: string | null;
  stats?: VirusTotalStats;
}> {
  const apiKey = getVirusTotalApiKey();
  const response = await fetch(`${VT_BASE_URL}/files/${encodeURIComponent(sha256)}`, {
    headers: {
      'x-apikey': apiKey,
    },
    cache: 'no-store',
    signal: abortSignal,
  });

  if (response.status === 404) {
    return { found: false, sha256, link: null };
  }

  if (!response.ok) {
    const text = await response.text();
    throw new Error(`VirusTotal lookup failed (${response.status}): ${text}`);
  }

  const payload = (await response.json()) as {
    data?: {
      attributes?: {
        last_analysis_stats?: Partial<VirusTotalStats>;
      };
    };
  };

  const rawStats = payload.data?.attributes?.last_analysis_stats;
  const stats: VirusTotalStats | undefined = rawStats
    ? {
        malicious: rawStats.malicious ?? 0,
        suspicious: rawStats.suspicious ?? 0,
        undetected: rawStats.undetected ?? 0,
        harmless: rawStats.harmless ?? 0,
      }
    : undefined;

  return {
    found: true,
    sha256,
    link: buildVirusTotalGuiUrl(sha256),
    stats,
  };
}

export async function scanFileOnVirusTotal(
  filePath: string,
  fileName: string,
  options: {
    abortSignal?: AbortSignal;
    onProgress?: (event: VirusTotalProgressEvent) => void;
  } = {}
): Promise<VirusTotalScanResult> {
  const apiKey = getVirusTotalApiKey();

  const fileStat = await stat(/*turbopackIgnore: true*/ filePath);
  const totalBytes = fileStat.size;
  options.onProgress?.({
    stage: 'hashing',
    progress: 2,
    loaded: 0,
    total: totalBytes,
  });

  const { sha256, sizeBytes } = await computeFileSha256(filePath, {
    abortSignal: options.abortSignal,
    onProgress: (loaded, total) => {
      const hashPercent = total > 0 ? Math.round((loaded / total) * 40) : 40;
      options.onProgress?.({
        stage: 'hashing',
        progress: Math.max(2, Math.min(40, hashPercent)),
        loaded,
        total,
      });
    },
  });

  options.onProgress?.({
    stage: 'lookup',
    progress: 50,
    loaded: sizeBytes,
    total: sizeBytes,
  });

  const existing = await lookupVirusTotalByHash(sha256, options.abortSignal);
  if (existing.found && existing.link) {
    options.onProgress?.({
      stage: 'complete',
      progress: 100,
      loaded: sizeBytes,
      total: sizeBytes,
    });
    return {
      status: 'existing',
      sha256,
      link: existing.link,
      stats: existing.stats,
    };
  }

  if (sizeBytes > VT_MAX_FILE_LIMIT) {
    throw new Error(
      `Archive is too large for VirusTotal upload (${Math.round(sizeBytes / 1024 / 1024)} MB > 650 MB limit).`
    );
  }

  options.onProgress?.({
    stage: 'uploading',
    progress: 65,
    loaded: sizeBytes,
    total: sizeBytes,
  });

  let uploadUrl = `${VT_BASE_URL}/files`;
  if (sizeBytes > VT_DIRECT_UPLOAD_LIMIT) {
    const urlResponse = await fetch(`${VT_BASE_URL}/files/upload_url`, {
      headers: {
        'x-apikey': apiKey,
      },
      cache: 'no-store',
      signal: options.abortSignal,
    });
    if (!urlResponse.ok) {
      const text = await urlResponse.text();
      throw new Error(`Failed to obtain VirusTotal upload URL (${urlResponse.status}): ${text}`);
    }
    const urlPayload = (await urlResponse.json()) as { data?: string };
    if (!urlPayload.data) {
      throw new Error('VirusTotal did not return a large-file upload URL.');
    }
    uploadUrl = urlPayload.data;
  }

  options.onProgress?.({
    stage: 'uploading',
    progress: 80,
    loaded: sizeBytes,
    total: sizeBytes,
  });

  const blob = await openAsBlob(/*turbopackIgnore: true*/ filePath, {
    type: 'application/zip',
  });
  const formData = new FormData();
  formData.append('file', blob, fileName);

  const uploadResponse = await fetch(uploadUrl, {
    method: 'POST',
    headers: {
      'x-apikey': apiKey,
    },
    body: formData,
    signal: options.abortSignal,
  });

  if (!uploadResponse.ok) {
    const text = await uploadResponse.text();
    throw new Error(`VirusTotal upload failed (${uploadResponse.status}): ${text}`);
  }

  const uploadPayload = (await uploadResponse.json()) as {
    data?: { id?: string };
  };

  options.onProgress?.({
    stage: 'complete',
    progress: 100,
    loaded: sizeBytes,
    total: sizeBytes,
  });

  return {
    status: 'queued',
    sha256,
    link: buildVirusTotalGuiUrl(sha256),
    analysisId: uploadPayload.data?.id,
  };
}
