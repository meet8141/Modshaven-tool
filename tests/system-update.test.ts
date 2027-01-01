import assert from 'node:assert/strict';
import { execFile } from 'node:child_process';
import { mkdtemp, rm, writeFile } from 'node:fs/promises';
import os from 'node:os';
import path from 'node:path';
import test from 'node:test';
import { promisify } from 'node:util';
import {
  checkForAppUpdates,
  parseBehindAheadOutput,
  parseCommitLogOutput,
  performAppUpdate,
  type UpdateStreamEvent,
} from '../lib/system/update';

const execFileAsync = promisify(execFile);

async function git(cwd: string, args: string[]): Promise<string> {
  const { stdout } = await execFileAsync('git', args, { cwd });
  return stdout.trim();
}

async function setupBareAndLocalRepos(): Promise<{
  rootDir: string;
  remoteDir: string;
  authorDir: string;
  appDir: string;
}> {
  const rootDir = await mkdtemp(path.join(os.tmpdir(), 'modshaven-update-test-'));
  const remoteDir = path.join(rootDir, 'remote.git');
  const authorDir = path.join(rootDir, 'author');
  const appDir = path.join(rootDir, 'app');

  await execFileAsync('git', ['init', '--bare', '--initial-branch=main', remoteDir]);
  await execFileAsync('git', ['clone', remoteDir, authorDir]);
  await git(authorDir, ['config', 'user.email', 'test@modshaven.local']);
  await git(authorDir, ['config', 'user.name', 'Mods Haven Test']);
  await git(authorDir, ['checkout', '-B', 'main']);

  await writeFile(path.join(authorDir, 'package.json'), '{"name":"test-app","version":"1.0.0"}\n');
  await writeFile(path.join(authorDir, 'README.md'), '# Initial\n');
  await git(authorDir, ['add', '.']);
  await git(authorDir, ['commit', '-m', 'Initial commit']);
  await git(authorDir, ['push', '-u', 'origin', 'main']);

  await execFileAsync('git', ['clone', '-b', 'main', remoteDir, appDir]);
  await git(appDir, ['config', 'user.email', 'test@modshaven.local']);
  await git(appDir, ['config', 'user.name', 'Mods Haven User']);

  return { rootDir, remoteDir, authorDir, appDir };
}

test('parseBehindAheadOutput and parseCommitLogOutput parse git output cleanly', () => {
  assert.deepEqual(parseBehindAheadOutput('0\t3\n'), {
    aheadCount: 0,
    behindCount: 3,
  });
  assert.deepEqual(parseBehindAheadOutput('2 5'), {
    aheadCount: 2,
    behindCount: 5,
  });

  const commits = parseCommitLogOutput(
    'abc1234\tAdd self-update modal\t5 minutes ago\ndef5678\tFix sidebar badge\t2 hours ago\n'
  );
  assert.equal(commits.length, 2);
  assert.deepEqual(commits[0], {
    hash: 'abc1234',
    subject: 'Add self-update modal',
    relativeDate: '5 minutes ago',
  });
});

test('checkForAppUpdates reports non-git folders safely', async () => {
  const tempDir = await mkdtemp(path.join(os.tmpdir(), 'modshaven-nongit-'));
  try {
    const status = await checkForAppUpdates({ cwd: tempDir });
    assert.equal(status.supported, false);
    assert.equal(status.updateAvailable, false);
    assert.equal(status.canAutoUpdate, false);
  } finally {
    await rm(tempDir, { recursive: true, force: true });
  }
});

test('checkForAppUpdates detects commits behind main and blocks dirty working trees', async () => {
  const { rootDir, authorDir, appDir } = await setupBareAndLocalRepos();

  try {
    const cleanInitial = await checkForAppUpdates({ cwd: appDir });
    assert.equal(cleanInitial.supported, true);
    assert.equal(cleanInitial.behindCount, 0);
    assert.equal(cleanInitial.updateAvailable, false);
    assert.equal(cleanInitial.canAutoUpdate, false);

    // Push two new commits to the bare remote
    await writeFile(path.join(authorDir, 'feature-a.txt'), 'hello\n');
    await git(authorDir, ['add', 'feature-a.txt']);
    await git(authorDir, ['commit', '-m', 'Add feature A']);

    await writeFile(path.join(authorDir, 'feature-b.txt'), 'world\n');
    await git(authorDir, ['add', 'feature-b.txt']);
    await git(authorDir, ['commit', '-m', 'Add feature B']);
    await git(authorDir, ['push', 'origin', 'main']);

    const behindStatus = await checkForAppUpdates({ cwd: appDir });
    assert.equal(behindStatus.supported, true);
    assert.equal(behindStatus.behindCount, 2);
    assert.equal(behindStatus.aheadCount, 0);
    assert.equal(behindStatus.updateAvailable, true);
    assert.equal(behindStatus.canAutoUpdate, true);
    assert.equal(behindStatus.blockedReason, null);
    assert.deepEqual(
      behindStatus.pendingCommits.map((c) => c.subject),
      ['Add feature B', 'Add feature A']
    );

    // Dirty a tracked file locally -> should block auto-update clearly
    await writeFile(path.join(appDir, 'README.md'), '# Edited locally\n');
    const dirtyStatus = await checkForAppUpdates({ cwd: appDir });
    assert.equal(dirtyStatus.updateAvailable, true);
    assert.equal(dirtyStatus.hasLocalChanges, true);
    assert.equal(dirtyStatus.canAutoUpdate, false);
    assert.match(dirtyStatus.blockedReason ?? '', /uncommitted/i);
  } finally {
    await rm(rootDir, { recursive: true, force: true });
  }
});

test('performAppUpdate fast-forwards commits, runs npm install only when package files change, and builds', async () => {
  const { rootDir, authorDir, appDir } = await setupBareAndLocalRepos();

  try {
    // 1. Update without dependency changes
    await writeFile(path.join(authorDir, 'README.md'), '# Updated\n');
    await git(authorDir, ['add', 'README.md']);
    await git(authorDir, ['commit', '-m', 'Update README']);
    await git(authorDir, ['push', 'origin', 'main']);

    const invokedCommands: Array<{ cmd: string; args: string[] }> = [];
    const eventsNoDeps: UpdateStreamEvent[] = [];

    await performAppUpdate((ev) => eventsNoDeps.push(ev), {
      cwd: appDir,
      streamCommand: async (cmd, args, opts) => {
        invokedCommands.push({ cmd, args });
        opts.onLine?.(`ran ${cmd} ${args.join(' ')}`);
      },
    });

    assert.equal(
      invokedCommands.some((c) => c.cmd === 'npm' && c.args[0] === 'install'),
      false
    );
    assert.equal(
      invokedCommands.some((c) => c.cmd === 'npm' && c.args[1] === 'build'),
      true
    );
    const doneNoDeps = eventsNoDeps[eventsNoDeps.length - 1];
    assert.equal(doneNoDeps.stage, 'complete');
    assert.equal(doneNoDeps.progress, 100);
    assert.equal(doneNoDeps.installedDependencies, false);
    assert.notEqual(doneNoDeps.previousHash, doneNoDeps.newHash);

    // 2. Update with package.json changed -> should invoke `npm install` + `npm run build`
    await writeFile(
      path.join(authorDir, 'package.json'),
      '{"name":"test-app","version":"1.1.0"}\n'
    );
    await git(authorDir, ['add', 'package.json']);
    await git(authorDir, ['commit', '-m', 'Bump version']);
    await git(authorDir, ['push', 'origin', 'main']);

    const invokedWithDeps: Array<{ cmd: string; args: string[] }> = [];
    const eventsWithDeps: UpdateStreamEvent[] = [];

    await performAppUpdate((ev) => eventsWithDeps.push(ev), {
      cwd: appDir,
      streamCommand: async (cmd, args) => {
        invokedWithDeps.push({ cmd, args });
      },
    });

    assert.equal(
      invokedWithDeps.some((c) => c.cmd === 'npm' && c.args[0] === 'install'),
      true
    );
    assert.equal(
      invokedWithDeps.some((c) => c.cmd === 'npm' && c.args[1] === 'build'),
      true
    );
    const doneWithDeps = eventsWithDeps[eventsWithDeps.length - 1];
    assert.equal(doneWithDeps.stage, 'complete');
    assert.equal(doneWithDeps.installedDependencies, true);

    const postStatus = await checkForAppUpdates({ cwd: appDir });
    assert.equal(postStatus.behindCount, 0);
    assert.equal(postStatus.updateAvailable, false);
  } finally {
    await rm(rootDir, { recursive: true, force: true });
  }
});

