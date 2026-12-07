import { NextResponse, connection } from 'next/server';
import { getModFieldOptions } from '@/lib/db/options';

export async function GET() {
  await connection();

  try {
    const options = await getModFieldOptions();
    return NextResponse.json(options, {
      headers: { 'Cache-Control': 'no-store' },
    });
  } catch (error) {
    const message =
      error instanceof Error ? error.message : 'Failed to load category and brand options.';
    return NextResponse.json({ error: message }, { status: 500 });
  }
}

