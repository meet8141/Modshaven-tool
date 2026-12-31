import { NextResponse, connection, type NextRequest } from 'next/server';
import { connectToDatabase } from '@/lib/db/mongodb';
import { ModModel } from '@/lib/db/models/mod';
import { extractFileKeyFromDownloadLink } from '@/lib/mods/compare';
import {
  deleteR2Objects,
  getR2Config,
  listR2Objects,
  renameR2Object,
  uploadBufferToR2,
} from '@/lib/r2';

function extractR2KeyFromLink(rawLink: string, publicBaseUrl: string): string | null {
  const fromCanonical = extractFileKeyFromDownloadLink(rawLink);
  if (fromCanonical) return fromCanonical;

  const trimmed = rawLink.trim();
  if (!trimmed || !publicBaseUrl) return null;

  try {
    const base = new URL(publicBaseUrl);
    const parsed = new URL(trimmed);
    if (parsed.origin.toLowerCase() !== base.origin.toLowerCase()) {
      return null;
    }
    const basePath = base.pathname.replace(/\/+$/, '');
    let relPath = parsed.pathname;
    if (basePath && relPath.toLowerCase().startsWith(basePath.toLowerCase())) {
      relPath = relPath.slice(basePath.length);
    }
    try {
      relPath = decodeURIComponent(relPath);
    } catch {
      // Keep raw path when percent-encoding is malformed
    }
    const clean = relPath.replace(/^\/+/, '').trim().toLowerCase();
    return clean.length > 0 ? clean : null;
  } catch {
    return null;
  }
}

async function getIndexedDbKeys(publicBaseUrl: string): Promise<{
  dbConnected: boolean;
  dbError: string | null;
  keys: Set<string>;
}> {
  try {
    await connectToDatabase();
    const docs = await ModModel.find(
      { download_link: { $type: 'string', $ne: '' } },
      { download_link: 1, _id: 0 }
    ).lean();

    const keys = new Set<string>();
    for (const doc of docs) {
      if (typeof doc.download_link === 'string') {
        const key = extractR2KeyFromLink(doc.download_link, publicBaseUrl);
        if (key) keys.add(key);
      }
    }
    return { dbConnected: true, dbError: null, keys };
  } catch (error) {
    return {
      dbConnected: false,
      dbError:
        error instanceof Error ? error.message : 'Unable to query MongoDB download links.',
      keys: new Set<string>(),
    };
  }
}

export async function GET(request: NextRequest) {
  await connection();

  try {
    const prefix = request.nextUrl.searchParams.get('prefix') ?? undefined;
    const config = getR2Config();
    const [r2Result, dbResult] = await Promise.all([
      listR2Objects(prefix),
      getIndexedDbKeys(config.publicUrl),
    ]);

    const objects = r2Result.objects.map((item) => ({
      ...item,
      inDatabase: dbResult.keys.has(item.key.trim().toLowerCase()),
    }));

    return NextResponse.json(
      {
        ...r2Result,
        dbConnected: dbResult.dbConnected,
        dbError: dbResult.dbError,
        objects,
      },
      { headers: { 'Cache-Control': 'no-store' } }
    );
  } catch (error) {
    const message =
      error instanceof Error ? error.message : 'Failed to list objects in R2.';
    return NextResponse.json({ error: message }, { status: 500 });
  }
}

export async function POST(request: NextRequest) {
  await connection();

  try {
    const formData = await request.formData();
    const file = formData.get('file');
    if (!(file instanceof File) || file.size === 0) {
      return NextResponse.json(
        { error: 'Please select a non-empty file to upload.' },
        { status: 400 }
      );
    }

    const rawKey = String(formData.get('key') ?? '').trim();
    const key = rawKey || file.name;
    if (!key) {
      return NextResponse.json({ error: 'Object key is required.' }, { status: 400 });
    }

    const buffer = Buffer.from(await file.arrayBuffer());
    const uploaded = await uploadBufferToR2({
      key,
      body: buffer,
      contentType: file.type || 'application/octet-stream',
    });

    return NextResponse.json(uploaded, {
      headers: { 'Cache-Control': 'no-store' },
    });
  } catch (error) {
    const message =
      error instanceof Error ? error.message : 'Failed to upload file to R2.';
    return NextResponse.json({ error: message }, { status: 500 });
  }
}

export async function PATCH(request: NextRequest) {
  await connection();

  let body: { oldKey?: unknown; newKey?: unknown };
  try {
    body = (await request.json()) as { oldKey?: unknown; newKey?: unknown };
  } catch {
    return NextResponse.json({ error: 'Invalid JSON request body.' }, { status: 400 });
  }

  const oldKey = typeof body.oldKey === 'string' ? body.oldKey.trim() : '';
  const newKey = typeof body.newKey === 'string' ? body.newKey.trim() : '';

  if (!oldKey || !newKey) {
    return NextResponse.json(
      { error: 'Both oldKey and newKey are required.' },
      { status: 400 }
    );
  }

  try {
    const renamed = await renameR2Object({ oldKey, newKey });
    return NextResponse.json(renamed, {
      headers: { 'Cache-Control': 'no-store' },
    });
  } catch (error) {
    const message =
      error instanceof Error ? error.message : 'Failed to rename object in R2.';
    const status = message.includes('already exists') || message.includes('different') ? 400 : 500;
    return NextResponse.json({ error: message }, { status });
  }
}

export async function DELETE(request: NextRequest) {
  await connection();

  let body: { keys?: unknown };
  try {
    body = (await request.json()) as { keys?: unknown };
  } catch {
    return NextResponse.json({ error: 'Invalid JSON request body.' }, { status: 400 });
  }

  if (!Array.isArray(body.keys) || body.keys.length === 0) {
    return NextResponse.json(
      { error: 'Provide a non-empty array of R2 object keys.' },
      { status: 400 }
    );
  }

  const keys = body.keys.filter(
    (item): item is string => typeof item === 'string' && item.trim().length > 0
  );

  if (keys.length === 0) {
    return NextResponse.json(
      { error: 'Provide valid R2 object keys.' },
      { status: 400 }
    );
  }

  try {
    const result = await deleteR2Objects(keys);
    return NextResponse.json(result, {
      headers: { 'Cache-Control': 'no-store' },
    });
  } catch (error) {
    const message =
      error instanceof Error ? error.message : 'Failed to delete objects from R2.';
    return NextResponse.json({ error: message }, { status: 500 });
  }
}

