import { NextResponse, connection, type NextRequest } from 'next/server';
import { findModFileById } from '@/lib/mods/scanner';
import { scanFileOnVirusTotal } from '@/lib/virustotal';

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
      const result = await scanFileOnVirusTotal(match.filePath, match.fileName, {
        abortSignal: request.signal,
      });
      return NextResponse.json(result, {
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
          const result = await scanFileOnVirusTotal(match.filePath, match.fileName, {
            abortSignal: request.signal,
            onProgress: (event) => {
              send({ type: 'progress', ...event });
            },
          });

          send({ type: 'complete', ...result });
          controller.close();
        } catch (err) {
          if (!request.signal.aborted) {
            const message =
              err instanceof Error ? err.message : 'Failed to scan mod on VirusTotal.';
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
    const message =
      error instanceof Error ? error.message : 'Failed to scan mod on VirusTotal.';
    return NextResponse.json({ error: message }, { status: 500 });
  }
}
