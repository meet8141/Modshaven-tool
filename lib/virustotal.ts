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
  filePath: string
): Promise<{ sha256: string; sizeBytes: number }> {
  const fileStat = await stat(/*turbopackIgnore: true*/ filePath);

  const sha256 = await new Promise<string>((resolve, reject) => {
    const hash = createHash('sha256');
    const stream = createReadStream(/*turbopackIgnore: true*/ filePath);
    stream.on('data', (chunk) => hash.update(chunk));
    stream.on('error', reject);
    stream.on('end', () => resolve(hash.digest('hex')));
  });

  return { sha256, sizeBytes: fileStat.size };
}

export async function lookupVirusTotalByHash(sha256: string): Promise<{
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
  fileName: string
): Promise<VirusTotalScanResult> {
  const apiKey = getVirusTotalApiKey();
  const { sha256, sizeBytes } = await computeFileSha256(filePath);

  const existing = await lookupVirusTotalByHash(sha256);
  if (existing.found && existing.link) {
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

  let uploadUrl = `${VT_BASE_URL}/files`;
  if (sizeBytes > VT_DIRECT_UPLOAD_LIMIT) {
    const urlResponse = await fetch(`${VT_BASE_URL}/files/upload_url`, {
      headers: {
        'x-apikey': apiKey,
      },
      cache: 'no-store',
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
  });

  if (!uploadResponse.ok) {
    const text = await uploadResponse.text();
    throw new Error(`VirusTotal upload failed (${uploadResponse.status}): ${text}`);
  }

  const uploadPayload = (await uploadResponse.json()) as {
    data?: { id?: string };
  };

  return {
    status: 'queued',
    sha256,
    link: buildVirusTotalGuiUrl(sha256),
    analysisId: uploadPayload.data?.id,
  };
}

