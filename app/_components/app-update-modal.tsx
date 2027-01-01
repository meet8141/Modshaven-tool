'use client';

import {
  AlertTriangle,
  ArrowDownToLine,
  CheckCircle2,
  Loader2,
  RefreshCw,
} from 'lucide-react';
import { useState } from 'react';
import { AnimatedModal, AnimatedPresenceBar } from '@/components/ui/motion';
import { Progress } from '@/components/ui/progress';
import type {
  AppUpdateStatus,
  UpdateStreamEvent,
  UpdateStreamStage,
} from '@/lib/system/update';

async function readNdjsonStream<T>(
  response: Response,
  onEvent: (event: T) => void
): Promise<void> {
  if (!response.body) {
    throw new Error('Streaming response body unavailable.');
  }

  const reader = response.body.getReader();
  const decoder = new TextDecoder();
  let buffer = '';

  while (true) {
    const { value, done } = await reader.read();
    if (done) break;
    buffer += decoder.decode(value, { stream: true });

    const lines = buffer.split('\n');
    buffer = lines.pop() ?? '';

    for (const line of lines) {
      const trimmed = line.trim();
      if (!trimmed) continue;
      onEvent(JSON.parse(trimmed) as T);
    }
  }

  const remainder = buffer.trim();
  if (remainder) {
    onEvent(JSON.parse(remainder) as T);
  }
}

const STAGE_STEPS: Array<{ id: UpdateStreamStage; label: string }> = [
  { id: 'pull', label: 'Download latest version' },
  { id: 'install', label: 'Sync updated packages' },
  { id: 'build', label: 'Rebuild application' },
];

const STAGE_ORDER: Record<UpdateStreamStage, number> = {
  preflight: 0,
  pull: 1,
  install: 2,
  build: 3,
  complete: 4,
  error: -1,
};

export function AppUpdateModal({
  open,
  onClose,
  status,
  onUpdated,
  onRefreshStatus,
}: {
  open: boolean;
  onClose: () => void;
  status: AppUpdateStatus | null;
  onUpdated: () => Promise<void> | void;
  onRefreshStatus: () => Promise<void> | void;
}) {
  const [updating, setUpdating] = useState(false);
  const [progress, setProgress] = useState(0);
  const [stage, setStage] = useState<UpdateStreamStage>('preflight');
  const [statusMessage, setStatusMessage] = useState('');
  const [logs, setLogs] = useState<string[]>([]);
  const [errorMessage, setErrorMessage] = useState<string | null>(null);
  const [result, setResult] = useState<{
    previousHash?: string;
    newHash?: string;
    restartRecommended?: boolean;
  } | null>(null);

  async function handleStartUpdate() {
    setUpdating(true);
    setProgress(5);
    setStage('preflight');
    setStatusMessage('Preparing update…');
    setLogs([]);
    setErrorMessage(null);
    setResult(null);

    try {
      const response = await fetch('/api/system/update?stream=1', {
        method: 'POST',
      });

      if (!response.ok) {
        const errPayload = (await response.json().catch(() => null)) as
          | { error?: string }
          | null;
        throw new Error(
          errPayload?.error || `Update failed with status ${response.status}`
        );
      }

      let finalComplete: UpdateStreamEvent | null = null;
      let streamError: string | null = null;

      await readNdjsonStream<UpdateStreamEvent>(response, (event) => {
        setStage(event.stage);
        if (event.progress > 0) {
          setProgress(event.progress);
        }
        if (event.message) {
          setStatusMessage(event.message);
        }
        if (event.logLine) {
          setLogs((prev) => [...prev.slice(-80), event.logLine!]);
        }
        if (event.stage === 'complete') {
          finalComplete = event;
        }
        if (event.stage === 'error') {
          streamError = event.message || 'App update failed.';
        }
      });

      if (streamError) {
        throw new Error(streamError);
      }

      const completed = finalComplete as UpdateStreamEvent | null;
      setResult({
        previousHash: completed?.previousHash,
        newHash: completed?.newHash,
        restartRecommended: completed?.restartRecommended,
      });
      await onUpdated();
    } catch (error) {
      setStage('error');
      setErrorMessage(
        error instanceof Error ? error.message : 'Unable to update application.'
      );
    } finally {
      setUpdating(false);
    }
  }

  function handleClose() {
    if (updating) return;
    setErrorMessage(null);
    onClose();
  }

  const currentStageIndex = STAGE_ORDER[stage] ?? 0;
  const isComplete = stage === 'complete' && result !== null;
  const count = status?.behindCount ?? 0;

  return (
    <AnimatedModal
      open={open}
      onClose={handleClose}
      disableClose={updating}
      ariaLabel="Application update"
      maxWidthClass="max-w-lg"
    >
      <div className="flex flex-col gap-5">
        {/* Header */}
        <div className="flex items-start justify-between gap-3">
          <div className="flex items-center gap-3">
            <div
              className={`flex h-11 w-11 shrink-0 items-center justify-center rounded-2xl ${isComplete
                ? 'bg-[var(--md-sys-color-success-container)] text-[var(--md-sys-color-on-success-container)]'
                : 'bg-[var(--md-sys-color-primary-container)] text-[var(--md-sys-color-on-primary-container)]'
                }`}
            >
              {isComplete ? (
                <CheckCircle2 className="h-5 w-5" />
              ) : updating ? (
                <Loader2 className="h-5 w-5 animate-spin" />
              ) : (
                <ArrowDownToLine className="h-5 w-5" />
              )}
            </div>
            <div>
              <h2 className="text-lg font-medium text-[var(--md-sys-color-on-surface)]">
                {isComplete
                  ? 'Mods Haven Updated'
                  : updating
                    ? 'Updating Mods Haven…'
                    : 'Update Available'}
              </h2>
              <p className="text-xs text-[var(--md-sys-color-on-surface-variant)]">
                {isComplete
                  ? 'New updates were downloaded and rebuilt.'
                  : updating
                    ? 'Please keep this tab open until the rebuild finishes.'
                    : count > 0
                      ? `${count} new ${count === 1 ? 'update' : 'updates'} ready to install.`
                      : 'Check and install the latest version automatically.'}
              </p>
            </div>
          </div>

          {status?.currentHash && status?.latestHash && !isComplete && (
            <span className="shrink-0 rounded-full bg-[var(--md-sys-color-surface-container-highest)] px-2.5 py-1 font-mono text-[10px] text-[var(--md-sys-color-on-surface-variant)]">
              {status.currentHash} → {status.latestHash}
            </span>
          )}
        </div>

        {/* Pending commits summary (before starting) */}
        {!updating && !isComplete && status && status.pendingCommits.length > 0 && (
          <div className="rounded-2xl border border-[var(--md-sys-color-outline-variant)] bg-[var(--md-sys-color-surface-container-lowest)] p-3.5">
            <p className="font-mono text-[10px] font-medium uppercase tracking-wider text-[var(--md-sys-color-outline)]">
              What&apos;s New
            </p>
            <ul className="mt-2 max-h-40 space-y-1.5 overflow-y-auto pr-1 text-xs">
              {status.pendingCommits.map((commit) => (
                <li
                  key={commit.hash}
                  className="flex items-start justify-between gap-2 text-[var(--md-sys-color-on-surface)]"
                >
                  <span className="min-w-0 flex-1 leading-snug">• {commit.subject}</span>
                  {commit.relativeDate && (
                    <span className="shrink-0 font-mono text-[10px] text-[var(--md-sys-color-outline)]">
                      {commit.relativeDate}
                    </span>
                  )}
                </li>
              ))}
            </ul>
          </div>
        )}

        {/* Blocked warning if local changes or wrong branch */}
        {!updating && !isComplete && status?.updateAvailable && !status.canAutoUpdate && (
          <div
            role="alert"
            className="flex items-start gap-2.5 rounded-2xl border border-[var(--md-sys-color-warning)]/40 bg-[var(--md-sys-color-warning-container)]/40 p-3.5 text-xs text-[var(--md-sys-color-on-warning-container)]"
          >
            <AlertTriangle className="mt-0.5 h-4 w-4 shrink-0" />
            <div>
              <p className="font-medium">Automatic update paused</p>
              <p className="mt-0.5 opacity-90">{status.blockedReason}</p>
            </div>
          </div>
        )}

        {/* Active Progress UI */}
        <AnimatedPresenceBar show={updating || isComplete}>
          <div className="space-y-3 rounded-2xl border border-[var(--md-sys-color-outline-variant)] bg-[var(--md-sys-color-surface-container-lowest)] p-4">
            <div className="flex items-center justify-between gap-2 text-xs">
              <span className="font-medium text-[var(--md-sys-color-on-surface)]">
                {statusMessage || 'Working…'}
              </span>
              <span className="font-mono text-[11px] text-[var(--md-sys-color-primary)]">
                {Math.round(progress)}%
              </span>
            </div>

            <Progress value={progress} className="h-2" />

            <div className="space-y-1.5 pt-1">
              {STAGE_STEPS.map((step, index) => {
                const stepNum = index + 1;
                const done = currentStageIndex > stepNum;
                const active = currentStageIndex === stepNum && updating;
                return (
                  <div
                    key={step.id}
                    className={`flex items-center gap-2 text-xs ${done
                      ? 'text-[var(--md-sys-color-success)]'
                      : active
                        ? 'font-medium text-[var(--md-sys-color-on-surface)]'
                        : 'text-[var(--md-sys-color-outline)]'
                      }`}
                  >
                    {done ? (
                      <CheckCircle2 className="h-3.5 w-3.5 shrink-0" />
                    ) : active ? (
                      <Loader2 className="h-3.5 w-3.5 shrink-0 animate-spin text-[var(--md-sys-color-primary)]" />
                    ) : (
                      <span className="inline-block h-3.5 w-3.5 shrink-0 rounded-full border border-current/40" />
                    )}
                    <span>{step.label}</span>
                  </div>
                );
              })}
            </div>

            {logs.length > 0 && (
              <details className="pt-1">
                <summary className="cursor-pointer font-mono text-[11px] text-[var(--md-sys-color-on-surface-variant)] hover:text-[var(--md-sys-color-on-surface)]">
                  View build details ({logs.length} lines)
                </summary>
                <pre className="mt-2 max-h-36 overflow-y-auto rounded-xl bg-black/40 p-2.5 font-mono text-[10px] leading-relaxed text-[var(--md-sys-color-on-surface-variant)] whitespace-pre-wrap">
                  {logs.join('\n')}
                </pre>
              </details>
            )}
          </div>
        </AnimatedPresenceBar>

        {/* Completion note for production server */}
        {isComplete && result?.restartRecommended && (
          <p className="rounded-2xl border border-[var(--md-sys-color-outline-variant)] bg-[var(--md-sys-color-surface-container)] px-3.5 py-2.5 text-xs text-[var(--md-sys-color-on-surface-variant)]">
            Production build finished. Click <strong>Reload App</strong> below — if any page still shows the older version, restart the server once to load the new build.
          </p>
        )}

        {errorMessage && (
          <p role="alert" className="font-mono text-xs text-[var(--md-sys-color-error)]">
            {errorMessage}
          </p>
        )}

        {/* Footer Actions */}
        <div className="flex flex-wrap items-center justify-between gap-2 pt-1">
          <div>
            {!updating && !isComplete && (
              <button
                type="button"
                onClick={() => void onRefreshStatus()}
                className="inline-flex h-9 items-center gap-1.5 rounded-full px-3 text-xs font-medium text-[var(--md-sys-color-on-surface-variant)] transition-colors hover:bg-white/[0.08] hover:text-[var(--md-sys-color-on-surface)]"
              >
                <RefreshCw className="h-3.5 w-3.5" />
                <span>Re-check</span>
              </button>
            )}
          </div>

          <div className="flex items-center gap-2">
            {isComplete ? (
              <>
                <button
                  type="button"
                  onClick={handleClose}
                  className="h-9 rounded-full px-4 text-xs font-medium text-[var(--md-sys-color-on-surface-variant)] hover:bg-white/[0.08]"
                >
                  Later
                </button>
                <button
                  type="button"
                  onClick={() => window.location.reload()}
                  className="inline-flex h-9 items-center gap-2 rounded-full bg-[var(--md-sys-color-primary)] px-5 text-xs font-medium text-[var(--md-sys-color-on-primary)] transition-all hover:brightness-105"
                >
                  <RefreshCw className="h-3.5 w-3.5" />
                  <span>Reload App</span>
                </button>
              </>
            ) : (
              <>
                <button
                  type="button"
                  disabled={updating}
                  onClick={handleClose}
                  className="h-9 rounded-full px-4 text-xs font-medium text-[var(--md-sys-color-primary)] hover:bg-white/[0.08] disabled:opacity-45"
                >
                  Cancel
                </button>
                <button
                  type="button"
                  disabled={updating || !status?.canAutoUpdate}
                  onClick={() => void handleStartUpdate()}
                  className="inline-flex h-9 items-center gap-2 rounded-full bg-[var(--md-sys-color-primary)] px-5 text-xs font-medium text-[var(--md-sys-color-on-primary)] transition-all hover:brightness-105 disabled:cursor-not-allowed disabled:opacity-45"
                >
                  {updating ? (
                    <>
                      <Loader2 className="h-3.5 w-3.5 animate-spin" />
                      <span>Updating…</span>
                    </>
                  ) : (
                    <>
                      <ArrowDownToLine className="h-3.5 w-3.5" />
                      <span>Update &amp; Rebuild</span>
                    </>
                  )}
                </button>
              </>
            )}
          </div>
        </div>
      </div>
    </AnimatedModal>
  );
}

