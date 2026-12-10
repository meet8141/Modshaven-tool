import { NextResponse, connection, type NextRequest } from 'next/server';
import { compareModsWithDatabase } from '@/lib/mods/compare';
import { deleteLocalModsByIds } from '@/lib/mods/scanner';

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
      { error: 'Provide a non-empty array of mod IDs.' },
      { status: 400 }
    );
  }

  const validIds = body.ids.filter(
    (item): item is string =>
      typeof item === 'string' && /^[a-f0-9]{16}$/i.test(item)
  );
  if (validIds.length !== body.ids.length) {
    return NextResponse.json(
      { error: 'One or more mod IDs are invalid.' },
      { status: 400 }
    );
  }

  try {
    const result = await deleteLocalModsByIds(validIds);
    return NextResponse.json(
      {
        deletedIds: result.deleted.map((d) => d.id),
        deletedFiles: result.deleted,
        notFoundIds: result.notFoundIds,
      },
      { headers: { 'Cache-Control': 'no-store' } }
    );
  } catch (error) {
    const message =
      error instanceof Error ? error.message : 'Failed to delete selected local mods.';
    return NextResponse.json({ error: message }, { status: 500 });
  }
}
