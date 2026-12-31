import { NextResponse, connection } from 'next/server';
import { getModFieldOptions, type ModFieldOptions } from '@/lib/db/options';
import { getGeminiConfigStatus } from '@/lib/gemini';
import { getModDetailById } from '@/lib/mods/compare';
import { deleteLocalModById } from '@/lib/mods/scanner';
import { DEFAULT_MOD_CATEGORIES, type ModDetail } from '@/lib/mods/types';
import { checkR2ObjectExists } from '@/lib/r2';
import { getSitePublishConfigStatus } from '@/lib/publish/site';

export interface ModDetailResponse extends ModDetail {
  fieldOptions: ModFieldOptions;
  r2: {
    exists: boolean;
    publicUrl: string | null;
    sizeBytes: number | null;
  } | null;
  gemini: {
    configured: boolean;
    models: string[];
  };
  site: {
    configured: boolean;
    uploadUrl: string;
  };
}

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
    const detail = await getModDetailById(id.toLowerCase());
    if (!detail) {
      return NextResponse.json({ error: 'Mod archive not found.' }, { status: 404 });
    }

    const [fieldOptions, r2Status] = await Promise.all([
      getModFieldOptions().catch((): ModFieldOptions => ({
        categories: [...DEFAULT_MOD_CATEGORIES],
        brands: [],
      })),
      checkR2ObjectExists(detail.fileName).catch(() => null),
    ]);

    const payload: ModDetailResponse = {
      ...detail,
      fieldOptions,
      r2: r2Status,
      gemini: getGeminiConfigStatus(),
      site: getSitePublishConfigStatus(),
    };

    return NextResponse.json(payload, {
      headers: {
        'Cache-Control': 'no-store',
      },
    });
  } catch (error) {
    const message =
      error instanceof Error ? error.message : 'Failed to load mod details.';
    return NextResponse.json({ error: message }, { status: 500 });
  }
}

export async function DELETE(
  _request: Request,
  context: { params: Promise<{ id: string }> }
) {
  await connection();

  const { id } = await context.params;
  if (!id || !/^[a-f0-9]{16}$/i.test(id)) {
    return NextResponse.json({ error: 'Invalid mod ID.' }, { status: 400 });
  }

  try {
    const deleted = await deleteLocalModById(id.toLowerCase());
    if (!deleted) {
      return NextResponse.json({ error: 'Mod archive not found.' }, { status: 404 });
    }

    return NextResponse.json(
      { deleted: true, id: deleted.id, fileName: deleted.fileName },
      { headers: { 'Cache-Control': 'no-store' } }
    );
  } catch (error) {
    const message =
      error instanceof Error ? error.message : 'Failed to delete local mod file.';
    return NextResponse.json({ error: message }, { status: 500 });
  }
}
