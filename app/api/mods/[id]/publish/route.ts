import { stat } from 'node:fs/promises';
import path from 'node:path';
import { NextResponse, connection, type NextRequest } from 'next/server';
import { findModFileById } from '@/lib/mods/scanner';
import { listZipEntries, readZipEntryBuffer, type ZipEntry } from '@/lib/mods/zip';
import {
  formatSiteDownloadSize,
  MAX_SITE_IMAGE_BYTES,
  publishModToModshavenSite,
  validateSiteModPayload,
  type SiteImageInput,
} from '@/lib/publish/site';

const MIME_BY_EXT: Record<string, string> = {
  '.png': 'image/png',
  '.jpg': 'image/jpeg',
  '.jpeg': 'image/jpeg',
  '.webp': 'image/webp',
};

type SecondaryDescriptor =
  | { kind: 'zip'; entryPath: string }
  | { kind: 'file'; index: number };

function normalizeZipPath(rawPath: string): string {
  return rawPath.replaceAll('\\', '/').replace(/^\.\//, '').replace(/^\/+/, '');
}

function getMimeFromFileName(fileName: string): string {
  const ext = path.posix.extname(fileName.toLowerCase());
  return MIME_BY_EXT[ext] ?? 'application/octet-stream';
}

async function resolveZipImage(
  zipFilePath: string,
  entries: ZipEntry[],
  rawEntryPath: string
): Promise<SiteImageInput> {
  const normalized = normalizeZipPath(rawEntryPath);
  const entry = entries.find(
    (item) => !item.isDirectory && normalizeZipPath(item.fileName) === normalized
  );
  if (!entry) {
    throw new Error(`Image "${rawEntryPath}" was not found inside the mod archive.`);
  }
  const ext = path.posix.extname(normalized).toLowerCase();
  const contentType = MIME_BY_EXT[ext];
  if (!contentType) {
    throw new Error(`Unsupported archive image type for "${rawEntryPath}".`);
  }
  const buffer = await readZipEntryBuffer(zipFilePath, entry, MAX_SITE_IMAGE_BYTES);
  const fileName = path.posix.basename(normalized) || 'preview.png';
  return { fileName, contentType, buffer };
}

async function resolveUploadedFileImage(file: File): Promise<SiteImageInput> {
  if (file.size > MAX_SITE_IMAGE_BYTES) {
    throw new Error(`Image "${file.name}" exceeds the 10 MB size limit.`);
  }
  const buffer = Buffer.from(await file.arrayBuffer());
  const contentType = file.type || getMimeFromFileName(file.name);
  return {
    fileName: file.name || 'image.png',
    contentType,
    buffer,
  };
}

export async function POST(
  request: NextRequest,
  context: { params: Promise<{ id: string }> }
) {
  await connection();

  const { id } = await context.params;
  if (!id || !/^[a-f0-9]{16}$/i.test(id)) {
    return NextResponse.json({ error: 'Invalid mod ID.' }, { status: 400 });
  }

  const wantsStream = request.nextUrl.searchParams.get('stream') === '1';

  try {
    const match = await findModFileById(id.toLowerCase());
    if (!match) {
      return NextResponse.json({ error: 'Mod archive not found.' }, { status: 404 });
    }

    const formData = await request.formData();

    const name = String(formData.get('name') ?? '');
    const author = String(formData.get('author') ?? '');
    const game = String(formData.get('game') ?? 'BeamNG.drive');
    const brand = String(formData.get('brand') ?? '');
    const modType = String(formData.get('modType') ?? '');
    const description = String(formData.get('description') ?? '');
    const downloadLink = String(formData.get('downloadLink') ?? '');
    const virustotalLink = String(formData.get('virustotalLink') ?? '');
    let downloadSize = String(formData.get('downloadSize') ?? '').trim();

    if (!downloadSize) {
      const fileStat = await stat(/*turbopackIgnore: true*/ match.filePath);
      downloadSize = formatSiteDownloadSize(fileStat.size);
    }

    const mainZipEntry = String(formData.get('mainZipEntry') ?? '').trim();
    const mainImageEntry = formData.get('mainImageFile');
    const mainImageFile =
      mainImageEntry instanceof File && mainImageEntry.size > 0
        ? mainImageEntry
        : null;

    const secondaryManifestRaw = String(formData.get('secondaryManifest') ?? '[]');
    let secondaryManifest: SecondaryDescriptor[] = [];
    try {
      const parsed = JSON.parse(secondaryManifestRaw) as unknown;
      if (Array.isArray(parsed)) {
        secondaryManifest = parsed.filter(
          (item): item is SecondaryDescriptor =>
            Boolean(item) &&
            typeof item === 'object' &&
            ((item as { kind?: unknown }).kind === 'zip' ||
              (item as { kind?: unknown }).kind === 'file')
        );
      }
    } catch {
      return NextResponse.json(
        { error: 'Invalid secondary image manifest.' },
        { status: 400 }
      );
    }

    const secondaryFiles = formData
      .getAll('secondaryFiles')
      .filter((item): item is File => item instanceof File && item.size > 0);

    const needsZip =
      Boolean(mainZipEntry && !mainImageFile) ||
      secondaryManifest.some((item) => item.kind === 'zip');

    const zipEntries = needsZip ? await listZipEntries(match.filePath) : [];

    let mainImage: SiteImageInput | null = null;
    if (mainImageFile) {
      mainImage = await resolveUploadedFileImage(mainImageFile);
    } else if (mainZipEntry) {
      mainImage = await resolveZipImage(match.filePath, zipEntries, mainZipEntry);
    }

    const secondaryImages: SiteImageInput[] = [];
    for (const item of secondaryManifest) {
      if (item.kind === 'zip') {
        secondaryImages.push(
          await resolveZipImage(match.filePath, zipEntries, item.entryPath)
        );
      } else {
        const file = secondaryFiles[item.index];
        if (!file) {
          throw new Error(`Missing uploaded secondary image at index ${item.index}.`);
        }
        secondaryImages.push(await resolveUploadedFileImage(file));
      }
    }

    const payload = {
      name,
      author,
      game,
      downloadSize,
      brand,
      modType,
      description,
      downloadLink,
      virustotalLink,
      mainImage,
      secondaryImages,
    };

    // Validate upfront so invalid form fields return a 400 before starting a stream
    try {
      validateSiteModPayload(payload);
    } catch (validationError) {
      const message =
        validationError instanceof Error
          ? validationError.message
          : 'Invalid mod submission.';
      return NextResponse.json({ error: message }, { status: 400 });
    }

    if (!wantsStream) {
      const result = await publishModToModshavenSite({
        payload,
        abortSignal: request.signal,
      });
      return NextResponse.json(result, {
        headers: { 'Cache-Control': 'no-store' },
      });
    }

    const encoder = new TextEncoder();
    const stream = new ReadableStream<Uint8Array>({
      async start(controller) {
        const send = (event: Record<string, unknown>) => {
          controller.enqueue(encoder.encode(`${JSON.stringify(event)}\n`));
        };

        try {
          const result = await publishModToModshavenSite({
            payload,
            abortSignal: request.signal,
            onProgress: (event) => {
              send({ type: 'progress', ...event });
            },
          });

          send({ type: 'complete', ...result });
          controller.close();
        } catch (err) {
          if (!request.signal.aborted) {
            const message =
              err instanceof Error ? err.message : 'Failed to upload mod to site.';
            send({ type: 'error', error: message });
          }
          controller.close();
        }
      },
    });

    return new NextResponse(stream, {
      headers: {
        'Content-Type': 'application/x-ndjson; charset=utf-8',
        'Cache-Control': 'no-store',
      },
    });
  } catch (error) {
    const message =
      error instanceof Error ? error.message : 'Failed to upload mod to site.';
    return NextResponse.json({ error: message }, { status: 500 });
  }
}

