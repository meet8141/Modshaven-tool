import { NextResponse } from 'next/server';
import { connection } from 'next/server';
import { compareModsWithDatabase } from '@/lib/mods/compare';

export async function GET() {
  await connection();

  try {
    const result = await compareModsWithDatabase();
    return NextResponse.json(result, {
      headers: {
        'Cache-Control': 'no-store',
      },
    });
  } catch (error) {
    const message =
      error instanceof Error ? error.message : 'Failed to scan mods or query MongoDB.';
    return NextResponse.json({ error: message }, { status: 500 });
  }
}

