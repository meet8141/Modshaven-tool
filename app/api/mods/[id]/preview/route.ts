import path from 'node:path';
import { NextResponse, connection, type NextRequest } from 'next/server';
import { findModFileById } from '@/lib/mods/scanner';
import { listZipEntries, readZipEntryBuffer } from '@/lib/mods/zip';

const MIME_TYPES: Record<string, string> = {
  '.png': 'image/png',
  '.jpg': 'image/jpeg',
  '.jpeg': 'image/jpeg',
  '.webp': 'image/webp',
};

function normalizeZipPath(rawPath: string): string {
  return rawPath.replaceAll('\\', '/').replace(/^\.\//, '').replace(/^\/+/, '');
}

export async function GET(
  request: NextRequest,
  context: { params: Promise<{ id: string }> }
) {
  await connection();

  const { id } = await context.params;
  if (!id || !/^[a-f0-9]{16}$/i.test(id)) {
    return NextResponse.json({ error: 'Invalid mod ID.' }, { status: 400 });
  }

  const entryQuery = request.nextUrl.searchParams.get('entry');
  if (!entryQuery) {
    return NextResponse.json({ error: 'Missing entry query parameter.' }, { status: 400 });
  }

  const requestedPath = normalizeZipPath(entryQuery);
  const ext = path.posix.extname(requestedPath).toLowerCase();
  const contentType = MIME_TYPES[ext];
  if (!contentType) {
    return NextResponse.json({ error: 'Unsupported preview image type.' }, { status: 400 });
  }

  try {
    const match = await findModFileById(id.toLowerCase());
    if (!match) {
      return NextResponse.json({ error: 'Mod archive not found.' }, { status: 404 });
    }

    const entries = await listZipEntries(match.filePath);
    const target = entries.find(
      (item) => !item.isDirectory && normalizeZipPath(item.fileName) === requestedPath
    );
    if (!target) {
      return NextResponse.json({ error: 'Preview image not found in archive.' }, { status: 404 });
    }

    const buffer = await readZipEntryBuffer(match.filePath, target);
    return new NextResponse(new Uint8Array(buffer), {
      headers: {
        'Content-Type': contentType,
        'Cache-Control': 'no-store',
      },
    });
  } catch (error) {
    const message =
      error instanceof Error ? error.message : 'Failed to extract preview image.';
    return NextResponse.json({ error: message }, { status: 500 });
  }
}

