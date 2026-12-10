import { NextResponse, connection, type NextRequest } from 'next/server';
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
  request: NextRequest,
  context: { params: Promise<{ id: string }> }
) {
  await connection();

  const { id } = await context.params;
  if (!id || !/^[a-f0-9]{16}$/i.test(id)) {
    return NextResponse.json({ error: 'Invalid mod ID.' }, { status: 400 });
  }

  const wantsStream = request.nextUrl.searchParams.get('stream') === '1';

  try {
    const match = await findModFileById(id.toLowerCase());
    if (!match) {
      return NextResponse.json({ error: 'Mod archive not found.' }, { status: 404 });
    }

    if (!wantsStream) {
      const uploaded = await uploadFileToR2({
        key: match.fileName,
        filePath: match.filePath,
        contentType: 'application/zip',
        abortSignal: request.signal,
      });

      return NextResponse.json(uploaded, {
        headers: { 'Cache-Control': 'no-store' },
      });
    }

    const encoder = new TextEncoder();
    const stream = new ReadableStream<Uint8Array>({
      async start(controller) {
        const send = (payload: Record<string, unknown>) => {
          controller.enqueue(encoder.encode(`${JSON.stringify(payload)}\n`));
        };

        try {
          const uploaded = await uploadFileToR2({
            key: match.fileName,
            filePath: match.filePath,
            contentType: 'application/zip',
            abortSignal: request.signal,
            onProgress: ({ loaded, total, progress }) => {
              send({ type: 'progress', loaded, total, progress });
            },
          });

          send({ type: 'complete', ...uploaded });
          controller.close();
        } catch (err) {
          if (!request.signal.aborted) {
            const message = err instanceof Error ? err.message : 'Failed to upload to R2.';
            send({ type: 'error', error: message });
          }
          controller.close();
        }
      },
    });

    return new NextResponse(stream, {
      headers: {
        'Content-Type': 'application/x-ndjson; charset=utf-8',
        'Cache-Control': 'no-store',
      },
    });
  } catch (error) {
    const message = error instanceof Error ? error.message : 'Failed to upload to R2.';
    return NextResponse.json({ error: message }, { status: 500 });
  }
}
