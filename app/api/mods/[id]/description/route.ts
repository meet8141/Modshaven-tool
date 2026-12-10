import { stat } from 'node:fs/promises';
import { NextResponse, connection, type NextRequest } from 'next/server';
import {
  generateModDescriptionWithGemini,
  getImageMimeType,
  isEligiblePreviewBufferSize,
} from '@/lib/gemini';
import { findModFileById, inspectModArchiveFull } from '@/lib/mods/scanner';
import { listZipEntries, readZipEntryBuffer } from '@/lib/mods/zip';

function normalizeZipPath(rawPath: string): string {
  return rawPath.replaceAll('\\', '/').replace(/^\.\//, '').replace(/^\/+/, '');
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

  let body: {
    name?: string;
    author?: string;
    category?: string;
    brand?: string;
    existingDescription?: string;
    model?: string;
    previewEntry?: string;
  } = {};

  try {
    body = (await request.json()) as typeof body;
  } catch {
    // Allow empty JSON body
  }

  try {
    const match = await findModFileById(id.toLowerCase());
    if (!match) {
      return NextResponse.json({ error: 'Mod archive not found.' }, { status: 404 });
    }

    const [fileStat, zipEntries, inspected] = await Promise.all([
      stat(/*turbopackIgnore: true*/ match.filePath),
      listZipEntries(match.filePath),
      inspectModArchiveFull(match.filePath, match.fileName),
    ]);

    let previewImage: { mimeType: string; base64Data: string } | null = null;
    const candidatePath =
      (typeof body.previewEntry === 'string' && body.previewEntry.trim()) ||
      inspected.info.previewImages[0] ||
      null;

    if (candidatePath) {
      const normalizedCandidate = normalizeZipPath(candidatePath);
      const mimeType = getImageMimeType(normalizedCandidate);
      const zipEntry = mimeType
        ? zipEntries.find(
            (entry) =>
              !entry.isDirectory &&
              normalizeZipPath(entry.fileName) === normalizedCandidate
          )
        : undefined;

      if (
        mimeType &&
        zipEntry &&
        isEligiblePreviewBufferSize(zipEntry.uncompressedSize)
      ) {
        try {
          const buffer = await readZipEntryBuffer(match.filePath, zipEntry);
          if (isEligiblePreviewBufferSize(buffer.length)) {
            previewImage = {
              mimeType,
              base64Data: buffer.toString('base64'),
            };
          }
        } catch {
          // Proceed with text metadata if preview image fails to read
        }
      }
    }

    const generated = await generateModDescriptionWithGemini({
      fileName: match.fileName,
      sizeBytes: fileStat.size,
      name: body.name,
      author: body.author,
      category: body.category,
      brand: body.brand,
      existingDescription: body.existingDescription,
      infoFiles: inspected.infoFiles,
      zipEntries,
      previewImage,
      model: body.model,
    });

    return NextResponse.json(generated, {
      headers: { 'Cache-Control': 'no-store' },
    });
  } catch (error) {
    const message =
      error instanceof Error ? error.message : 'Failed to generate AI description.';
    return NextResponse.json({ error: message }, { status: 500 });
  }
}

