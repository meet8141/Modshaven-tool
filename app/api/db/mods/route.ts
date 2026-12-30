import { NextResponse, connection } from 'next/server';
import { listDbMods } from '@/lib/db/mods';
import { getModFieldOptions, type ModFieldOptions } from '@/lib/db/options';

export async function GET() {
  await connection();

  try {
    const [result, options] = await Promise.all([
      listDbMods(),
      getModFieldOptions().catch((): ModFieldOptions => ({ categories: [], brands: [] })),
    ]);

    return NextResponse.json(
      {
        ...result,
        options,
      },
      {
        headers: { 'Cache-Control': 'no-store' },
      }
    );
  } catch (error) {
    const message =
      error instanceof Error ? error.message : 'Failed to load mods from MongoDB.';
    return NextResponse.json({ error: message }, { status: 500 });
  }
}

