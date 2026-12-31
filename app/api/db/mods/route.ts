import { NextResponse, connection, type NextRequest } from 'next/server';
import mongoose from 'mongoose';
import { deleteDbModsByIds, listDbMods } from '@/lib/db/mods';
import { getModFieldOptions, type ModFieldOptions } from '@/lib/db/options';
import { DEFAULT_MOD_CATEGORIES } from '@/lib/mods/types';

export async function GET() {
  await connection();

  try {
    const [result, options] = await Promise.all([
      listDbMods(),
      getModFieldOptions().catch((): ModFieldOptions => ({
        categories: [...DEFAULT_MOD_CATEGORIES],
        brands: [],
      })),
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

export async function DELETE(request: NextRequest) {
  await connection();

  let body: { ids?: unknown };
  try {
    body = (await request.json()) as { ids?: unknown };
  } catch {
    return NextResponse.json({ error: 'Invalid JSON request body.' }, { status: 400 });
  }

  if (!Array.isArray(body.ids) || body.ids.length === 0) {
    return NextResponse.json(
      { error: 'Provide a non-empty array of MongoDB mod IDs.' },
      { status: 400 }
    );
  }

  const validIds = body.ids.filter(
    (item): item is string =>
      typeof item === 'string' && mongoose.Types.ObjectId.isValid(item.trim())
  );

  if (validIds.length !== body.ids.length) {
    return NextResponse.json(
      { error: 'One or more MongoDB mod IDs are invalid.' },
      { status: 400 }
    );
  }

  try {
    const result = await deleteDbModsByIds(validIds);
    return NextResponse.json(result, {
      headers: { 'Cache-Control': 'no-store' },
    });
  } catch (error) {
    const message =
      error instanceof Error ? error.message : 'Failed to delete selected DB mods.';
    return NextResponse.json({ error: message }, { status: 500 });
  }
}

