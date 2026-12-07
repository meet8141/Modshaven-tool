import { NextResponse, connection } from 'next/server';
import { findModFileById } from '@/lib/mods/scanner';
import { scanFileOnVirusTotal } from '@/lib/virustotal';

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

    const result = await scanFileOnVirusTotal(match.filePath, match.fileName);
    return NextResponse.json(result, {
      headers: { 'Cache-Control': 'no-store' },
    });
  } catch (error) {
    const message =
      error instanceof Error ? error.message : 'Failed to scan mod on VirusTotal.';
    return NextResponse.json({ error: message }, { status: 500 });
  }
}

