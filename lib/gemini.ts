import path from 'node:path';
import type { ModInfoFile } from './mods/types';
import type { ZipEntry } from './mods/zip';

const GEMINI_API_BASE = 'https://generativelanguage.googleapis.com/v1beta/models';
const MAX_INLINE_IMAGE_BYTES = 4 * 1024 * 1024; // 4 MiB

export interface GenerateModDescriptionInput {
  fileName: string;
  sizeBytes: number;
  name?: string;
  author?: string;
  category?: string;
  brand?: string;
  existingDescription?: string;
  infoFiles: ModInfoFile[];
  zipEntries: ZipEntry[];
  previewImage?: {
    mimeType: string;
    base64Data: string;
  } | null;
  model?: string;
}

declare global {
  var __geminiKeyCursor: number | undefined;
}

const RETRYABLE_KEY_STATUSES = new Set([401, 403, 429, 500, 502, 503, 504]);

export function getGeminiApiKeys(): string[] {
  const raw =
    process.env.GEMINI_API_KEY?.trim() ||
    process.env.GEMINI_API_KEYS?.trim() ||
    process.env.GOOGLE_GEMINI_API_KEY?.trim() ||
    '';

  if (!raw) return [];

  const keys = raw
    .split(',')
    .map((item) => item.trim())
    .filter(Boolean);

  return Array.from(new Set(keys));
}

export function getGeminiApiKey(): string | null {
  const keys = getGeminiApiKeys();
  return keys[0] ?? null;
}

export function resetGeminiRoundRobinCursor(): void {
  globalThis.__geminiKeyCursor = 0;
}

function takeRoundRobinOrderedKeys(keys: string[]): string[] {
  if (keys.length <= 1) return keys;
  const cursor = globalThis.__geminiKeyCursor ?? 0;
  const startIndex = cursor % keys.length;
  globalThis.__geminiKeyCursor = (startIndex + 1) % keys.length;

  const ordered: string[] = [];
  for (let i = 0; i < keys.length; i += 1) {
    ordered.push(keys[(startIndex + i) % keys.length]);
  }
  return ordered;
}

/**
 * Parses GEMINI_MODELS (comma-separated) or GEMINI_MODEL from env.
 */
export function getConfiguredGeminiModels(): string[] {
  const raw =
    process.env.GEMINI_MODELS?.trim() ||
    process.env.GEMINI_MODEL?.trim() ||
    '';

  if (!raw) {
    return [];
  }

  const parsed = raw
    .split(',')
    .map((item) => item.trim().replace(/^models\//i, ''))
    .filter(Boolean);

  const unique = Array.from(new Set(parsed));
  return unique.length > 0 ? unique : [];
}

export function getGeminiConfigStatus(): {
  configured: boolean;
  keyCount: number;
  models: string[];
} {
  const keys = getGeminiApiKeys();
  return {
    configured: keys.length > 0,
    keyCount: keys.length,
    models: getConfiguredGeminiModels(),
  };
}

export function summarizeZipForPrompt(entries: ZipEntry[]): {
  configs: string[];
  topFolders: string[];
  vehicleFolders: string[];
  levelFolders: string[];
} {
  const configs = new Set<string>();
  const topFolders = new Set<string>();
  const vehicleFolders = new Set<string>();
  const levelFolders = new Set<string>();

  for (const entry of entries) {
    if (entry.isDirectory) continue;
    const norm = entry.fileName.replaceAll('\\', '/').replace(/^\.\//, '');
    const parts = norm.split('/');
    if (parts.length > 1 && parts[0]) {
      topFolders.add(parts[0]);
    }
    if (parts[0]?.toLowerCase() === 'vehicles' && parts[1]) {
      vehicleFolders.add(parts[1]);
      if (path.posix.extname(norm).toLowerCase() === '.pc') {
        configs.add(path.posix.basename(norm, '.pc'));
      }
    }
    if (parts[0]?.toLowerCase() === 'levels' && parts[1]) {
      levelFolders.add(parts[1]);
    }
  }

  return {
    configs: Array.from(configs).sort().slice(0, 30),
    topFolders: Array.from(topFolders).sort().slice(0, 15),
    vehicleFolders: Array.from(vehicleFolders).sort().slice(0, 10),
    levelFolders: Array.from(levelFolders).sort().slice(0, 10),
  };
}

export const MASTER_DESCRIPTION_PROMPT = [
  'You are an SEO copywriter for ModsHaven, a BeamNG.drive mods platform.',
  'Write an SEO-friendly BeamNG.drive mod description based strictly on the provided mod metadata, archive structure, and preview image (if attached).',
  'Strict Rules:',
  '- Must be EXACTLY 30 words long (count carefully before answering).',
  '- Naturally include the word "ModsHaven" in the text.',
  '- Optimize for search engines using relevant terms from the mod name, brand, category, and BeamNG.drive.',
  '- NEVER use "#" anywhere (no markdown headings, no hashtags).',
  '- Write as a single clean plain-text paragraph without bullet points, markdown formatting, or quotes.',
  '- Do NOT invent horsepower, top speeds, years, or features that are not in the provided context or image.',
  '- Output ONLY the 30-word description.',
].join('\n');

export function sanitizeGeneratedDescription(rawText: string): string {
  return rawText
    .replace(/#/g, '')
    .replace(/[*_`]+/g, '')
    .replace(/\s+/g, ' ')
    .trim();
}

export function buildDescriptionPrompt(input: GenerateModDescriptionInput): string {
  const summary = summarizeZipForPrompt(input.zipEntries);
  const infoDump = input.infoFiles
    .filter((file) => file.data)
    .slice(0, 4)
    .map((file) => ({
      path: file.path,
      data: file.data,
    }));

  const context = {
    archiveFileName: input.fileName,
    archiveSizeMB: Number((input.sizeBytes / (1024 * 1024)).toFixed(2)),
    selectedFields: {
      name: input.name?.trim() || null,
      author: input.author?.trim() || null,
      category: input.category?.trim() || null,
      brand: input.brand?.trim() || null,
      existingDescription: input.existingDescription?.trim() || null,
    },
    archiveStructure: summary,
    infoJsonFiles: infoDump,
  };

  return [
    MASTER_DESCRIPTION_PROMPT,
    '',
    'Mod Context (JSON):',
    JSON.stringify(context, null, 2),
  ].join('\n');
}

export function getImageMimeType(entryPath: string): string | null {
  const ext = path.posix.extname(entryPath).toLowerCase();
  if (ext === '.png') return 'image/png';
  if (ext === '.jpg' || ext === '.jpeg') return 'image/jpeg';
  if (ext === '.webp') return 'image/webp';
  return null;
}

export function isEligiblePreviewBufferSize(byteLength: number): boolean {
  return byteLength > 0 && byteLength <= MAX_INLINE_IMAGE_BYTES;
}

export async function generateModDescriptionWithGemini(
  input: GenerateModDescriptionInput,
  options: { fetchFn?: typeof fetch } = {}
): Promise<{ description: string; model: string }> {
  const keys = getGeminiApiKeys();
  if (keys.length === 0) {
    throw new Error(
      'GEMINI_API_KEY environment variable is not set. Add GEMINI_API_KEY and GEMINI_MODELS (or GEMINI_MODEL) in .env.'
    );
  }

  const configuredModels = getConfiguredGeminiModels();
  if (configuredModels.length === 0) {
    throw new Error(
      'GEMINI_MODELS environment variable is not set. Add GEMINI_MODELS (or GEMINI_MODEL) in .env.'
    );
  }
  const requestedModel = input.model?.trim().replace(/^models\//i, '');
  const selectedModel =
    requestedModel && configuredModels.includes(requestedModel)
      ? requestedModel
      : configuredModels[0];

  const parts: Array<
    | { text: string }
    | { inlineData: { mimeType: string; data: string } }
  > = [{ text: buildDescriptionPrompt(input) }];

  if (input.previewImage) {
    parts.push({
      inlineData: {
        mimeType: input.previewImage.mimeType,
        data: input.previewImage.base64Data,
      },
    });
  }

  const fetchImpl = options.fetchFn ?? fetch;
  const orderedKeys = takeRoundRobinOrderedKeys(keys);
  const endpoint = `${GEMINI_API_BASE}/${encodeURIComponent(selectedModel)}:generateContent`;
  const requestBody = JSON.stringify({
    contents: [{ role: 'user', parts }],
    generationConfig: {
      temperature: 0.4,
      maxOutputTokens: 600,
    },
  });

  let lastError: Error | null = null;

  for (let i = 0; i < orderedKeys.length; i += 1) {
    const apiKey = orderedKeys[i];
    const response = await fetchImpl(endpoint, {
      method: 'POST',
      headers: {
        'Content-Type': 'application/json',
        'x-goog-api-key': apiKey,
      },
      body: requestBody,
      cache: 'no-store',
    });

    if (!response.ok) {
      const errorText = await response.text();
      let detail = errorText;
      try {
        const parsed = JSON.parse(errorText) as { error?: { message?: string } };
        if (parsed.error?.message) detail = parsed.error.message;
      } catch {
        // Keep raw errorText
      }
      lastError = new Error(
        `Gemini (${selectedModel}) failed (${response.status}): ${detail}`
      );
      if (RETRYABLE_KEY_STATUSES.has(response.status) && i < orderedKeys.length - 1) {
        continue;
      }
      throw lastError;
    }

    const payload = (await response.json()) as {
      candidates?: Array<{
        content?: {
          parts?: Array<{ text?: string }>;
        };
      }>;
    };

    const text = sanitizeGeneratedDescription(
      payload.candidates?.[0]?.content?.parts
        ?.map((part) => part.text ?? '')
        .join('') ?? ''
    );

    if (!text) {
      throw new Error(`Gemini (${selectedModel}) returned an empty description.`);
    }

    return { description: text, model: selectedModel };
  }

  throw lastError ?? new Error(`Gemini (${selectedModel}) failed for all configured API keys.`);
}

