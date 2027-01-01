import { execFile, spawn } from 'node:child_process';
import { promisify } from 'node:util';

const execFileAsync = promisify(execFile);

export const DEFAULT_UPDATE_REMOTE = 'origin';
export const DEFAULT_UPDATE_BRANCH = 'main';

export interface UpdateCommitInfo {
  hash: string;
  subject: string;
  relativeDate: string;
}

export interface AppUpdateStatus {
  supported: boolean;
  reason?: string;
  branch: string | null;
  targetRemote: string;
  targetBranch: string;
  currentHash: string | null;
  latestHash: string | null;
  behindCount: number;
  aheadCount: number;
  updateAvailable: boolean;
  canAutoUpdate: boolean;
  blockedReason: string | null;
  hasLocalChanges: boolean;
  pendingCommits: UpdateCommitInfo[];
  checkedAt: string;
  checkError: string | null;
  updating: boolean;
}

export type UpdateStreamStage =
  | 'preflight'
  | 'pull'
  | 'install'
  | 'build'
  | 'complete'
  | 'error';

export interface UpdateStreamEvent {
  stage: UpdateStreamStage;
  progress: number;
  message: string;
  logLine?: string;
  previousHash?: string;
  newHash?: string;
  installedDependencies?: boolean;
  restartRecommended?: boolean;
}

export interface CommandResult {
  stdout: string;
  stderr: string;
}

export type ExecCommandFn = (
  command: string,
  args: string[],
  options: { cwd: string; timeoutMs?: number }
) => Promise<CommandResult>;

export type StreamCommandFn = (
  command: string,
  args: string[],
  options: { cwd: string; onLine?: (line: string) => void }
) => Promise<void>;

let activeUpdatePromise: Promise<void> | null = null;

export function isAppUpdateInProgress(): boolean {
  return activeUpdatePromise !== null;
}

async function defaultExecCommand(
  command: string,
  args: string[],
  options: { cwd: string; timeoutMs?: number }
): Promise<CommandResult> {
  const { stdout, stderr } = await execFileAsync(command, args, {
    cwd: options.cwd,
    timeout: options.timeoutMs ?? 20_000,
    maxBuffer: 4 * 1024 * 1024,
    env: {
      ...process.env,
      GIT_TERMINAL_PROMPT: '0',
    },
  });
  return {
    stdout: String(stdout ?? ''),
    stderr: String(stderr ?? ''),
  };
}

function getNpmExecutable(): string {
  return process.platform === 'win32' ? 'npm.cmd' : 'npm';
}

async function defaultStreamCommand(
  command: string,
  args: string[],
  options: { cwd: string; onLine?: (line: string) => void }
): Promise<void> {
  const resolvedCommand = command === 'npm' ? getNpmExecutable() : command;
  await new Promise<void>((resolve, reject) => {
    const child = spawn(resolvedCommand, args, {
      cwd: options.cwd,
      shell: false,
      env: {
        ...process.env,
        GIT_TERMINAL_PROMPT: '0',
      },
    });

    let tailBuffer = '';
    const recentLines: string[] = [];

    const handleChunk = (chunk: Buffer) => {
      const text = chunk.toString('utf8');
      tailBuffer += text;
      const lines = tailBuffer.split(/\r?\n/);
      tailBuffer = lines.pop() ?? '';
      for (const rawLine of lines) {
        const line = rawLine.trim();
        if (!line) continue;
        recentLines.push(line);
        if (recentLines.length > 30) {
          recentLines.shift();
        }
        options.onLine?.(line);
      }
    };

    child.stdout?.on('data', handleChunk);
    child.stderr?.on('data', handleChunk);

    child.on('error', (error) => {
      reject(error);
    });

    child.on('close', (code) => {
      const leftover = tailBuffer.trim();
      if (leftover) {
        recentLines.push(leftover);
        options.onLine?.(leftover);
      }
      if (code === 0) {
        resolve();
        return;
      }
      const tailSummary = recentLines.slice(-6).join(' | ');
      reject(
        new Error(
          tailSummary
            ? `${resolvedCommand} ${args.join(' ')} exited with code ${code}: ${tailSummary}`
            : `${resolvedCommand} ${args.join(' ')} exited with code ${code}`
        )
      );
    });
  });
}

/**
 * Parses `git rev-list --left-right --count HEAD...origin/main` output.
 */
export function parseBehindAheadOutput(raw: string): {
  aheadCount: number;
  behindCount: number;
} {
  const parts = raw.trim().split(/\s+/);
  const aheadCount = Number.parseInt(parts[0] ?? '0', 10);
  const behindCount = Number.parseInt(parts[1] ?? '0', 10);
  return {
    aheadCount: Number.isFinite(aheadCount) && aheadCount > 0 ? aheadCount : 0,
    behindCount: Number.isFinite(behindCount) && behindCount > 0 ? behindCount : 0,
  };
}

/**
 * Parses tab-delimited `git log --format=%h%x09%s%x09%cr` output into commit objects.
 */
export function parseCommitLogOutput(raw: string): UpdateCommitInfo[] {
  const commits: UpdateCommitInfo[] = [];
  for (const line of raw.split(/\r?\n/)) {
    if (!line.trim()) continue;
    const [hash = '', subject = '', relativeDate = ''] = line.split('\t');
    if (!hash.trim() && !subject.trim()) continue;
    commits.push({
      hash: hash.trim(),
      subject: subject.trim() || '(no commit message)',
      relativeDate: relativeDate.trim(),
    });
  }
  return commits;
}

export interface CheckUpdateOptions {
  cwd?: string;
  remote?: string;
  branch?: string;
  skipFetch?: boolean;
  execCommand?: ExecCommandFn;
}

/**
 * Checks whether the current checkout is behind origin/main and whether a safe fast-forward update can run.
 */
export async function checkForAppUpdates(
  options: CheckUpdateOptions = {}
): Promise<AppUpdateStatus> {
  const cwd = options.cwd ?? process.cwd();
  const targetRemote = options.remote ?? DEFAULT_UPDATE_REMOTE;
  const targetBranch = options.branch ?? DEFAULT_UPDATE_BRANCH;
  const run = options.execCommand ?? defaultExecCommand;
  const checkedAt = new Date().toISOString();

  try {
    const inside = await run('git', ['rev-parse', '--is-inside-work-tree'], { cwd });
    if (inside.stdout.trim() !== 'true') {
      return {
        supported: false,
        reason: 'App directory is not a Git repository.',
        branch: null,
        targetRemote,
        targetBranch,
        currentHash: null,
        latestHash: null,
        behindCount: 0,
        aheadCount: 0,
        updateAvailable: false,
        canAutoUpdate: false,
        blockedReason: null,
        hasLocalChanges: false,
        pendingCommits: [],
        checkedAt,
        checkError: null,
        updating: isAppUpdateInProgress(),
      };
    }
  } catch {
    return {
      supported: false,
      reason: 'Git is unavailable or this folder is not a Git repository.',
      branch: null,
      targetRemote,
      targetBranch,
      currentHash: null,
      latestHash: null,
      behindCount: 0,
      aheadCount: 0,
      updateAvailable: false,
      canAutoUpdate: false,
      blockedReason: null,
      hasLocalChanges: false,
      pendingCommits: [],
      checkedAt,
      checkError: null,
      updating: isAppUpdateInProgress(),
    };
  }

  let branch: string | null = null;
  let currentHash: string | null = null;
  let hasLocalChanges = false;
  let checkError: string | null = null;

  try {
    const [branchRes, headRes, dirtyRes] = await Promise.all([
      run('git', ['rev-parse', '--abbrev-ref', 'HEAD'], { cwd }),
      run('git', ['rev-parse', '--short', 'HEAD'], { cwd }),
      run('git', ['status', '--porcelain', '--untracked-files=no'], { cwd }),
    ]);
    branch = branchRes.stdout.trim() || null;
    currentHash = headRes.stdout.trim() || null;
    hasLocalChanges = dirtyRes.stdout.trim().length > 0;
  } catch (error) {
    return {
      supported: true,
      branch,
      targetRemote,
      targetBranch,
      currentHash,
      latestHash: null,
      behindCount: 0,
      aheadCount: 0,
      updateAvailable: false,
      canAutoUpdate: false,
      blockedReason: null,
      hasLocalChanges: false,
      pendingCommits: [],
      checkedAt,
      checkError:
        error instanceof Error ? error.message : 'Unable to inspect local Git state.',
      updating: isAppUpdateInProgress(),
    };
  }

  if (!options.skipFetch) {
    try {
      await run('git', ['fetch', '--quiet', targetRemote, targetBranch], {
        cwd,
        timeoutMs: 15_000,
      });
    } catch (error) {
      checkError =
        error instanceof Error
          ? error.message
          : `Could not reach ${targetRemote}/${targetBranch}.`;
    }
  }

  const remoteRef = `${targetRemote}/${targetBranch}`;
  let latestHash: string | null = null;
  let aheadCount = 0;
  let behindCount = 0;
  let pendingCommits: UpdateCommitInfo[] = [];

  try {
    const remoteHashRes = await run('git', ['rev-parse', '--short', remoteRef], {
      cwd,
    });
    latestHash = remoteHashRes.stdout.trim() || null;

    const countsRes = await run(
      'git',
      ['rev-list', '--left-right', '--count', `HEAD...${remoteRef}`],
      { cwd }
    );
    const counts = parseBehindAheadOutput(countsRes.stdout);
    aheadCount = counts.aheadCount;
    behindCount = counts.behindCount;

    if (behindCount > 0) {
      const logRes = await run(
        'git',
        [
          'log',
          '-n',
          '10',
          '--format=%h%x09%s%x09%cr',
          `HEAD..${remoteRef}`,
        ],
        { cwd }
      );
      pendingCommits = parseCommitLogOutput(logRes.stdout);
    }
  } catch (error) {
    if (!checkError) {
      checkError =
        error instanceof Error
          ? error.message
          : `Unable to compare against ${remoteRef}.`;
    }
  }

  const updateAvailable = behindCount > 0;
  let blockedReason: string | null = null;

  if (updateAvailable) {
    if (hasLocalChanges) {
      blockedReason =
        'Tracked files have uncommitted local edits. Save or discard them before updating.';
    } else if (branch !== targetBranch) {
      blockedReason = `Currently on branch "${branch ?? 'detached'}". Switch to "${targetBranch}" to auto-update.`;
    } else if (aheadCount > 0) {
      blockedReason = `Local branch is ahead of ${remoteRef} by ${aheadCount} commit(s) and cannot fast-forward.`;
    }
  }

  return {
    supported: true,
    branch,
    targetRemote,
    targetBranch,
    currentHash,
    latestHash,
    behindCount,
    aheadCount,
    updateAvailable,
    canAutoUpdate: updateAvailable && blockedReason === null,
    blockedReason,
    hasLocalChanges,
    pendingCommits,
    checkedAt,
    checkError,
    updating: isAppUpdateInProgress(),
  };
}

export interface PerformUpdateOptions {
  cwd?: string;
  remote?: string;
  branch?: string;
  skipBuild?: boolean;
  skipInstall?: boolean;
  execCommand?: ExecCommandFn;
  streamCommand?: StreamCommandFn;
}

/**
 * Pulls fast-forward commits from origin/main, installs changed dependencies if needed,
 * and runs `npm run build`, streaming progress events for the UI.
 */
export async function performAppUpdate(
  onEvent: (event: UpdateStreamEvent) => void,
  options: PerformUpdateOptions = {}
): Promise<void> {
  if (activeUpdatePromise) {
    throw new Error('An update is already in progress.');
  }

  const cwd = options.cwd ?? process.cwd();
  const targetRemote = options.remote ?? DEFAULT_UPDATE_REMOTE;
  const targetBranch = options.branch ?? DEFAULT_UPDATE_BRANCH;
  const execCmd = options.execCommand ?? defaultExecCommand;
  const streamCmd = options.streamCommand ?? defaultStreamCommand;
  const remoteRef = `${targetRemote}/${targetBranch}`;

  const task = (async () => {
    try {
      onEvent({
        stage: 'preflight',
        progress: 10,
        message: 'Checking repository status and fetching latest commits…',
      });

      const status = await checkForAppUpdates({
        cwd,
        remote: targetRemote,
        branch: targetBranch,
        execCommand: execCmd,
      });

      if (!status.supported) {
        throw new Error(status.reason || 'Self-update is not supported in this folder.');
      }

      if (status.checkError && status.behindCount === 0) {
        throw new Error(status.checkError);
      }

      if (!status.updateAvailable) {
        onEvent({
          stage: 'complete',
          progress: 100,
          message: 'App is already on the latest version.',
          previousHash: status.currentHash ?? undefined,
          newHash: status.currentHash ?? undefined,
          installedDependencies: false,
          restartRecommended: false,
        });
        return;
      }

      if (!status.canAutoUpdate) {
        throw new Error(status.blockedReason || 'Repository cannot be fast-forwarded cleanly.');
      }

      const previousHash = status.currentHash ?? undefined;

      onEvent({
        stage: 'pull',
        progress: 30,
        message: `Downloading ${status.behindCount} new ${status.behindCount === 1 ? 'commit' : 'commits'} from ${remoteRef}…`,
        previousHash,
      });

      await execCmd('git', ['merge', '--ff-only', remoteRef], {
        cwd,
        timeoutMs: 30_000,
      });

      const newHashRes = await execCmd('git', ['rev-parse', '--short', 'HEAD'], { cwd });
      const newHash = newHashRes.stdout.trim() || undefined;

      let depsChanged = false;
      if (previousHash && newHash && previousHash !== newHash) {
        try {
          const diffRes = await execCmd(
            'git',
            ['diff', '--name-only', previousHash, newHash, '--', 'package.json', 'package-lock.json'],
            { cwd }
          );
          depsChanged = diffRes.stdout.trim().length > 0;
        } catch {
          depsChanged = true;
        }
      }

      let installedDependencies = false;
      if (!options.skipInstall && depsChanged) {
        onEvent({
          stage: 'install',
          progress: 50,
          message: 'Dependencies changed — installing packages…',
          previousHash,
          newHash,
        });

        await streamCmd('npm', ['install', '--no-audit', '--no-fund'], {
          cwd,
          onLine: (line) => {
            onEvent({
              stage: 'install',
              progress: 55,
              message: 'Installing updated packages…',
              logLine: line,
              previousHash,
              newHash,
            });
          },
        });
        installedDependencies = true;
      } else {
        onEvent({
          stage: 'install',
          progress: 60,
          message: 'No package changes — skipping dependency install.',
          previousHash,
          newHash,
        });
      }

      if (!options.skipBuild) {
        onEvent({
          stage: 'build',
          progress: 72,
          message: 'Rebuilding Mods Haven app…',
          previousHash,
          newHash,
          installedDependencies,
        });

        let stepProgress = 74;
        await streamCmd('npm', ['run', 'build'], {
          cwd,
          onLine: (line) => {
            if (stepProgress < 94) {
              stepProgress += 1;
            }
            onEvent({
              stage: 'build',
              progress: stepProgress,
              message: 'Rebuilding Mods Haven app…',
              logLine: line,
              previousHash,
              newHash,
              installedDependencies,
            });
          },
        });
      }

      onEvent({
        stage: 'complete',
        progress: 100,
        message: 'Update complete! Ready to reload.',
        previousHash,
        newHash,
        installedDependencies,
        restartRecommended: process.env.NODE_ENV === 'production',
      });
    } catch (error) {
      const message =
        error instanceof Error ? error.message : 'App update failed unexpectedly.';
      onEvent({
        stage: 'error',
        progress: 0,
        message,
      });
      throw error;
    }
  })();

  activeUpdatePromise = task;
  try {
    await task;
  } finally {
    activeUpdatePromise = null;
  }
}

