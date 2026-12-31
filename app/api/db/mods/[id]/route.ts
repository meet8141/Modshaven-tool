import mongoose from 'mongoose';
import { NextResponse, connection, type NextRequest } from 'next/server';
import { deleteDbModById, getDbModById, updateDbModById } from '@/lib/db/mods';
import { getModFieldOptions, type ModFieldOptions } from '@/lib/db/options';
import { DEFAULT_MOD_CATEGORIES } from '@/lib/mods/types';

export async function GET(
  _request: Request,
  context: { params: Promise<{ id: string }> }
) {
  await connection();

  const { id } = await context.params;
  if (!mongoose.Types.ObjectId.isValid(id)) {
    return NextResponse.json({ error: 'Invalid MongoDB mod ID.' }, { status: 400 });
  }

  try {
    const [mod, options] = await Promise.all([
      getDbModById(id),
      getModFieldOptions().catch((): ModFieldOptions => ({
        categories: [...DEFAULT_MOD_CATEGORIES],
        brands: [],
      })),
    ]);

    if (!mod) {
      return NextResponse.json({ error: 'Mod not found in MongoDB.' }, { status: 404 });
    }

    return NextResponse.json(
      { mod, options },
      { headers: { 'Cache-Control': 'no-store' } }
    );
  } catch (error) {
    const message =
      error instanceof Error ? error.message : 'Failed to fetch mod from MongoDB.';
    return NextResponse.json({ error: message }, { status: 500 });
  }
}

export async function PATCH(
  request: NextRequest,
  context: { params: Promise<{ id: string }> }
) {
  await connection();

  const { id } = await context.params;
  if (!mongoose.Types.ObjectId.isValid(id)) {
    return NextResponse.json({ error: 'Invalid MongoDB mod ID.' }, { status: 400 });
  }

  let body: unknown;
  try {
    body = await request.json();
  } catch {
    return NextResponse.json({ error: 'Invalid JSON request body.' }, { status: 400 });
  }

  try {
    const updated = await updateDbModById(id, body);
    if (!updated) {
      return NextResponse.json({ error: 'Mod not found in MongoDB.' }, { status: 404 });
    }

    return NextResponse.json(
      { mod: updated },
      { headers: { 'Cache-Control': 'no-store' } }
    );
  } catch (error) {
    const message =
      error instanceof Error ? error.message : 'Failed to update mod in MongoDB.';
    const status =
      message.includes('required') ||
      message.includes('must be') ||
      message.includes('cannot exceed') ||
      message.includes('Invalid') ||
      message.includes('already used') ||
      message.includes('may only contain')
        ? 400
        : 500;
    return NextResponse.json({ error: message }, { status });
  }
}

export async function DELETE(
  _request: Request,
  context: { params: Promise<{ id: string }> }
) {
  await connection();

  const { id } = await context.params;
  if (!mongoose.Types.ObjectId.isValid(id)) {
    return NextResponse.json({ error: 'Invalid MongoDB mod ID.' }, { status: 400 });
  }

  try {
    const deleted = await deleteDbModById(id);
    if (!deleted) {
      return NextResponse.json({ error: 'Mod not found in MongoDB.' }, { status: 404 });
    }

    return NextResponse.json(
      { deleted: true, id },
      { headers: { 'Cache-Control': 'no-store' } }
    );
  } catch (error) {
    const message =
      error instanceof Error ? error.message : 'Failed to delete mod from MongoDB.';
    return NextResponse.json({ error: message }, { status: 500 });
  }
}

