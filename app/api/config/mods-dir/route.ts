import { mkdir } from 'node:fs/promises';
import os from 'node:os';
import { NextResponse, connection, type NextRequest } from 'next/server';
import {
  browseModsDirectory,
  clearStoredModsDirConfig,
  expandUserPath,
  getModsDirConfigSnapshot,
  inspectModsDirectoryCandidate,
  writeStoredModsDirConfig,
} from '@/lib/mods/config';

export async function GET(request: NextRequest) {
  await connection();

  try {
    const config = getModsDirConfigSnapshot();
    const browseParam = request.nextUrl.searchParams.get('browse');
    const candidateParam = request.nextUrl.searchParams.get('candidate');

    const [inspection, browse] = await Promise.all([
      inspectModsDirectoryCandidate(candidateParam?.trim() || config.modsDir),
      browseParam !== null
        ? browseModsDirectory(browseParam)
        : browseModsDirectory(config.modsDir),
    ]);

    return NextResponse.json(
      {
        config,
        homeDir: os.homedir(),
        inspection,
        browse,
      },
      { headers: { 'Cache-Control': 'no-store' } }
    );
  } catch (error) {
    const message =
      error instanceof Error ? error.message : 'Failed to read mods directory config.';
    return NextResponse.json({ error: message }, { status: 500 });
  }
}

export async function PUT(request: NextRequest) {
  await connection();

  let body: { modsDir?: unknown; createIfMissing?: unknown };
  try {
    body = (await request.json()) as { modsDir?: unknown; createIfMissing?: unknown };
  } catch {
    return NextResponse.json({ error: 'Invalid JSON request body.' }, { status: 400 });
  }

  if (typeof body.modsDir !== 'string' || !body.modsDir.trim()) {
    return NextResponse.json(
      { error: 'Please provide a valid folder path.' },
      { status: 400 }
    );
  }

  const createIfMissing = body.createIfMissing === true;
  const resolvedPath = expandUserPath(body.modsDir);

  try {
    let inspection = await inspectModsDirectoryCandidate(resolvedPath);

    if (!inspection.exists && createIfMissing) {
      await mkdir(/*turbopackIgnore: true*/ resolvedPath, { recursive: true });
      inspection = await inspectModsDirectoryCandidate(resolvedPath);
    }

    if (!inspection.exists || !inspection.isDirectory) {
      return NextResponse.json(
        {
          error: inspection.error || 'Selected path is not an accessible directory.',
          inspection,
        },
        { status: 400 }
      );
    }

    writeStoredModsDirConfig(inspection.path);
    const config = getModsDirConfigSnapshot();
    const browse = await browseModsDirectory(config.modsDir);

    return NextResponse.json(
      {
        config,
        homeDir: os.homedir(),
        inspection,
        browse,
      },
      { headers: { 'Cache-Control': 'no-store' } }
    );
  } catch (error) {
    const message =
      error instanceof Error ? error.message : 'Failed to update mods directory.';
    return NextResponse.json({ error: message }, { status: 500 });
  }
}

export async function DELETE() {
  await connection();

  try {
    clearStoredModsDirConfig();
    const config = getModsDirConfigSnapshot();
    const [inspection, browse] = await Promise.all([
      inspectModsDirectoryCandidate(config.modsDir),
      browseModsDirectory(config.modsDir),
    ]);

    return NextResponse.json(
      {
        config,
        homeDir: os.homedir(),
        inspection,
        browse,
      },
      { headers: { 'Cache-Control': 'no-store' } }
    );
  } catch (error) {
    const message =
      error instanceof Error ? error.message : 'Failed to reset mods directory config.';
    return NextResponse.json({ error: message }, { status: 500 });
  }
}

