import { NextResponse, connection, type NextRequest } from 'next/server';
import {
  checkForAppUpdates,
  isAppUpdateInProgress,
  performAppUpdate,
  type UpdateStreamEvent,
} from '@/lib/system/update';

export async function GET() {
  await connection();

  try {
    const status = await checkForAppUpdates();
    return NextResponse.json(status, {
      headers: {
        'Cache-Control': 'no-store',
      },
    });
  } catch (error) {
    const message =
      error instanceof Error ? error.message : 'Unable to check for updates.';
    return NextResponse.json({ error: message }, { status: 500 });
  }
}

export async function POST(request: NextRequest) {
  await connection();

  if (isAppUpdateInProgress()) {
    return NextResponse.json(
      { error: 'An update is already running.' },
      { status: 409, headers: { 'Cache-Control': 'no-store' } }
    );
  }

  const wantsStream = request.nextUrl.searchParams.get('stream') !== '0';

  if (!wantsStream) {
    try {
      let lastEvent: UpdateStreamEvent | null = null;
      await performAppUpdate((event) => {
        lastEvent = event;
      });
      return NextResponse.json(lastEvent, {
        headers: { 'Cache-Control': 'no-store' },
      });
    } catch (error) {
      const message =
        error instanceof Error ? error.message : 'App update failed.';
      return NextResponse.json({ error: message }, { status: 500 });
    }
  }

  const encoder = new TextEncoder();
  const stream = new ReadableStream<Uint8Array>({
    start(controller) {
      let closed = false;
      const pushEvent = (event: UpdateStreamEvent) => {
        if (closed) return;
        try {
          controller.enqueue(encoder.encode(`${JSON.stringify(event)}\n`));
        } catch {
          closed = true;
        }
      };

      void (async () => {
        try {
          await performAppUpdate((event) => {
            pushEvent(event);
          });
        } catch {
          // `performAppUpdate` emits `{ stage: 'error', ... }` before rejecting.
        } finally {
          if (!closed) {
            closed = true;
            controller.close();
          }
        }
      })();
    },
  });

  return new NextResponse(stream, {
    headers: {
      'Content-Type': 'application/x-ndjson; charset=utf-8',
      'Cache-Control': 'no-store',
    },
  });
}

