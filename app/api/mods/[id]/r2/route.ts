import { NextResponse, connection } from 'next/server';
import { findModFileById } from '@/lib/mods/scanner';
import { checkR2ObjectExists, uploadFileToR2 } from '@/lib/r2';

export async function GET(
  _request: Request,
  context: { params: Promise<{ id: string }> }
) {
  await connection();

  const { id } = await context.params;
  if (!id || !/^[a-f0-9]{16}$/i.test(id)) {
    return NextResponse.json({ error: 'Invalid mod ID.' }, { status: 400 });
  }

  try {
    const match = await findModFileById(id.toLowerCase());
    if (!match) {
      return NextResponse.json({ error: 'Mod archive not found.' }, { status: 404 });
    }

    const status = await checkR2ObjectExists(match.fileName);
    return NextResponse.json(status, {
      headers: { 'Cache-Control': 'no-store' },
    });
  } catch (error) {
    const message = error instanceof Error ? error.message : 'Failed to check R2 status.';
    return NextResponse.json({ error: message }, { status: 500 });
  }
}

export async function POST(
  _request: Request,
  context: { params: Promise<{ id: string }> }
) {
  await connection();

  const { id } = await context.params;
  if (!id || !/^[a-f0-9]{16}$/i.test(id)) {
    return NextResponse.json({ error: 'Invalid mod ID.' }, { status: 400 });
  }

  try {
    const match = await findModFileById(id.toLowerCase());
    if (!match) {
      return NextResponse.json({ error: 'Mod archive not found.' }, { status: 404 });
    }

    const uploaded = await uploadFileToR2({
      key: match.fileName,
      filePath: match.filePath,
      contentType: 'application/zip',
    });

    return NextResponse.json(uploaded, {
      headers: { 'Cache-Control': 'no-store' },
    });
  } catch (error) {
    const message = error instanceof Error ? error.message : 'Failed to upload to R2.';
    return NextResponse.json({ error: message }, { status: 500 });
  }
}

