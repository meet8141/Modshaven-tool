'use client';

import { motion } from 'framer-motion';
import {
  AlertCircle,
  ArrowUp,
  CheckCircle2,
  ChevronDown,
  Folder,
  FolderCog,
  FolderOpen,
  FolderPlus,
  Home,
  Loader2,
  RotateCcw,
} from 'lucide-react';
import { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import {
  AnimatedModal,
  AnimatedPresenceBar,
  M3_EMPHASIZED_EASE,
} from '@/components/ui/motion';
import type {
  DirectoryBrowseResult,
  ModsDirConfigSnapshot,
  ModsDirInspection,
} from '@/lib/mods/config';

interface ModsDirApiPayload {
  config: ModsDirConfigSnapshot;
  homeDir: string;
  inspection: ModsDirInspection;
  browse: DirectoryBrowseResult;
  error?: string;
}

const SOURCE_LABELS: Record<ModsDirConfigSnapshot['source'], string> = {
  custom: 'Saved in Dashboard',
  env: 'From .env MODS_DIR',
  default: 'Default ./mods',
};

interface BreadcrumbSegment {
  label: string;
  path: string;
}

function buildBreadcrumbs(dirPath: string): BreadcrumbSegment[] {
  if (!dirPath) return [];
  // Unix absolute path
  if (dirPath.startsWith('/')) {
    const parts = dirPath.split('/').filter(Boolean);
    const crumbs: BreadcrumbSegment[] = [{ label: '/', path: '/' }];
    let acc = '';
    for (const part of parts) {
      acc += `/${part}`;
      crumbs.push({ label: part, path: acc });
    }
    return crumbs;
  }
  // Windows or fallback path
  const parts = dirPath.split(/[\\/]/).filter(Boolean);
  const crumbs: BreadcrumbSegment[] = [];
  let acc = '';
  for (let i = 0; i < parts.length; i += 1) {
    const part = parts[i];
    acc = i === 0 ? `${part}\\` : `${acc}${part}\\`;
    crumbs.push({ label: part, path: acc });
  }
  return crumbs;
}

export function ModsDirEditorModal({
  open,
  onClose,
  onSaved,
}: {
  open: boolean;
  onClose: () => void;
  onSaved: () => void;
}) {
  const [loading, setLoading] = useState(false);
  const [saving, setSaving] = useState(false);
  const [browsing, setBrowsing] = useState(false);
  const [inspecting, setInspecting] = useState(false);
  const [browserOpen, setBrowserOpen] = useState(false);

  const [config, setConfig] = useState<ModsDirConfigSnapshot | null>(null);
  const [homeDir, setHomeDir] = useState<string>('');
  const [pathInput, setPathInput] = useState('');
  const [inspection, setInspection] = useState<ModsDirInspection | null>(null);
  const [browse, setBrowse] = useState<DirectoryBrowseResult | null>(null);
  const [error, setError] = useState<string | null>(null);

  const lastSyncedInputRef = useRef<string>('');

  const fetchConfigState = useCallback(
    async (options?: { browsePath?: string; candidatePath?: string; syncInput?: boolean }) => {
      const params = new URLSearchParams();
      if (options?.browsePath) params.set('browse', options.browsePath);
      if (options?.candidatePath) params.set('candidate', options.candidatePath);
      const queryString = params.toString();
      const response = await fetch(
        `/api/config/mods-dir${queryString ? `?${queryString}` : ''}`,
        { cache: 'no-store' }
      );
      const payload = (await response.json()) as ModsDirApiPayload;
      if (!response.ok) {
        throw new Error(payload.error || `Failed to inspect folder (${response.status})`);
      }

      setConfig(payload.config);
      setHomeDir(payload.homeDir);
      setInspection(payload.inspection);
      setBrowse(payload.browse);
      if (options?.syncInput) {
        lastSyncedInputRef.current = payload.config.modsDir;
        setPathInput(payload.config.modsDir);
      }
      return payload;
    },
    []
  );

  // Load current config & directory listing when modal opens
  useEffect(() => {
    if (!open) return;
    let active = true;
    void Promise.resolve().then(async () => {
      if (!active) return;
      setLoading(true);
      setError(null);
      try {
        const payload = await fetchConfigState({ syncInput: true });
        if (!active) return;
        if (!payload.inspection.exists || !payload.inspection.isDirectory) {
          setBrowserOpen(true);
        }
      } catch (err) {
        if (!active) return;
        setError(err instanceof Error ? err.message : 'Unable to load folder settings.');
      } finally {
        if (active) {
          setLoading(false);
        }
      }
    });
    return () => {
      active = false;
    };
  }, [open, fetchConfigState]);

  // Debounced live validation + background browser sync only when user edits pathInput directly
  useEffect(() => {
    if (!open || loading) return;
    const trimmed = pathInput.trim();
    if (!trimmed || trimmed === lastSyncedInputRef.current) return;

    const timer = window.setTimeout(() => {
      lastSyncedInputRef.current = trimmed;
      setInspecting(true);
      const params = new URLSearchParams({ candidate: trimmed });
      if (browserOpen) {
        params.set('browse', trimmed);
      }
      fetch(`/api/config/mods-dir?${params.toString()}`, { cache: 'no-store' })
        .then((res) => res.json() as Promise<ModsDirApiPayload>)
        .then((payload) => {
          if (payload.inspection) {
            setInspection(payload.inspection);
          }
          if (browserOpen && payload.browse) {
            setBrowse(payload.browse);
          }
        })
        .catch(() => {
          // Ignore transient typing inspection errors
        })
        .finally(() => {
          setInspecting(false);
        });
    }, 260);

    return () => window.clearTimeout(timer);
  }, [open, loading, pathInput, browserOpen]);

  async function handleNavigateFolder(
    targetPath: string,
    options?: { openBrowser?: boolean }
  ) {
    const trimmed = targetPath.trim();
    if (!trimmed) return;

    if (options?.openBrowser) {
      setBrowserOpen(true);
    }

    lastSyncedInputRef.current = trimmed;
    setPathInput(trimmed);
    setError(null);

    // Avoid redundant network round-trip + spinner flicker when already browsing this exact folder
    if (browse?.currentPath === trimmed && inspection?.path === trimmed) {
      return;
    }

    setBrowsing(true);
    try {
      const payload = await fetchConfigState({
        browsePath: trimmed,
        candidatePath: trimmed,
      });
      lastSyncedInputRef.current = payload.inspection.path || trimmed;
      setPathInput(payload.inspection.path || trimmed);
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Unable to open folder.');
    } finally {
      setBrowsing(false);
    }
  }

  async function handleToggleBrowser() {
    if (browserOpen) {
      setBrowserOpen(false);
      return;
    }
    setBrowserOpen(true);
    const target = pathInput.trim() || config?.modsDir || '';
    if (target && browse?.currentPath !== target) {
      setBrowsing(true);
      try {
        await fetchConfigState({ browsePath: target, candidatePath: target });
      } catch (err) {
        setError(err instanceof Error ? err.message : 'Unable to load folders.');
      } finally {
        setBrowsing(false);
      }
    }
  }

  async function handleSave(createIfMissing = false) {
    const trimmed = pathInput.trim();
    if (!trimmed) {
      setError('Enter a folder path first.');
      return;
    }

    setSaving(true);
    setError(null);
    try {
      const response = await fetch('/api/config/mods-dir', {
        method: 'PUT',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ modsDir: trimmed, createIfMissing }),
      });
      const payload = (await response.json()) as ModsDirApiPayload;
      if (!response.ok) {
        if (payload.inspection) {
          setInspection(payload.inspection);
        }
        throw new Error(payload.error || 'Failed to save folder.');
      }

      onClose();
      onSaved();
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Failed to save folder.');
    } finally {
      setSaving(false);
    }
  }

  async function handleResetToDefault() {
    setSaving(true);
    setError(null);
    try {
      const response = await fetch('/api/config/mods-dir', {
        method: 'DELETE',
      });
      const payload = (await response.json()) as ModsDirApiPayload;
      if (!response.ok) {
        throw new Error(payload.error || 'Failed to reset folder setting.');
      }

      onClose();
      onSaved();
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Failed to reset folder setting.');
    } finally {
      setSaving(false);
    }
  }

  const canCreateMissing = Boolean(
    inspection && !inspection.exists && !inspection.isDirectory && pathInput.trim()
  );
  const isValidDir = Boolean(inspection && inspection.exists && inspection.isDirectory);
  const breadcrumbs = useMemo(
    () => buildBreadcrumbs(browse?.currentPath ?? ''),
    [browse?.currentPath]
  );

  return (
    <AnimatedModal
      open={open}
      onClose={onClose}
      disableClose={saving}
      ariaLabel="Configure local mods directory"
      maxWidthClass="max-w-2xl"
    >
      <div className="flex flex-col gap-5">
        {/* Header */}
        <div className="flex flex-wrap items-start justify-between gap-3">
          <div className="flex items-center gap-3">
            <div className="flex h-11 w-11 shrink-0 items-center justify-center rounded-2xl bg-[var(--md-sys-color-primary-container)] text-[var(--md-sys-color-on-primary-container)]">
              <FolderCog className="h-5 w-5" />
            </div>
            <div>
              <h2 className="text-lg font-medium text-[var(--md-sys-color-on-surface)]">
                Mods Directory Settings
              </h2>
              <p className="text-xs text-[var(--md-sys-color-on-surface-variant)]">
                Choose the local folder where your <code className="font-mono">.zip</code> mods are stored.
              </p>
            </div>
          </div>

          {config && (
            <span className="rounded-full bg-[var(--md-sys-color-secondary-container)] px-3 py-1 font-mono text-[11px] font-medium text-[var(--md-sys-color-on-secondary-container)]">
              {SOURCE_LABELS[config.source]}
            </span>
          )}
        </div>

        {loading ? (
          <div className="space-y-3 py-4">
            <div className="h-11 animate-pulse rounded-full bg-[var(--md-sys-color-surface-container)]" />
            <div className="h-12 animate-pulse rounded-2xl bg-[var(--md-sys-color-surface-container)]" />
          </div>
        ) : (
          <>
            {/* Path input + live validation status */}
            <div className="space-y-2.5">
              <label
                htmlFor="mods-dir-input"
                className="block font-mono text-[11px] font-medium uppercase tracking-wider text-[var(--md-sys-color-on-surface-variant)]"
              >
                Mods Folder Path
              </label>
              <div className="flex flex-col gap-2 sm:flex-row">
                <input
                  id="mods-dir-input"
                  type="text"
                  value={pathInput}
                  onChange={(event) => {
                    setPathInput(event.target.value);
                    setError(null);
                  }}
                  onKeyDown={(event) => {
                    if (event.key === 'Enter' && isValidDir && !saving) {
                      event.preventDefault();
                      void handleSave(false);
                    }
                  }}
                  placeholder="/path/to/mods or ~/Downloads/mods"
                  className="h-11 flex-1 rounded-full border border-[var(--md-sys-color-outline-variant)] bg-[var(--md-sys-color-surface-container-lowest)] px-4 font-mono text-xs text-[var(--md-sys-color-on-surface)] placeholder:text-[var(--md-sys-color-outline)] focus:border-[var(--md-sys-color-primary)] focus:outline-none"
                />
                <button
                  type="button"
                  onClick={() => void handleToggleBrowser()}
                  aria-expanded={browserOpen}
                  className={`inline-flex h-11 shrink-0 items-center justify-center gap-2 rounded-full border px-4 text-xs font-medium transition-colors ${browserOpen
                    ? 'border-[var(--md-sys-color-primary)]/60 bg-[var(--md-sys-color-secondary-container)] text-[var(--md-sys-color-on-secondary-container)]'
                    : 'border-[var(--md-sys-color-outline-variant)] bg-[var(--md-sys-color-surface-container)] text-[var(--md-sys-color-on-surface)] hover:bg-[var(--md-sys-color-surface-container-highest)]'
                    }`}
                >
                  <FolderOpen className="h-4 w-4" />
                  <span>{browserOpen ? 'Hide Browser' : 'Browse'}</span>
                  <ChevronDown
                    className={`h-3.5 w-3.5 transition-transform duration-200 ${browserOpen ? 'rotate-180' : ''
                      }`}
                  />
                </button>
              </div>

              {/* Live folder status pill */}
              <div className="flex flex-wrap items-center justify-between gap-2 text-xs">
                <div className="flex items-center gap-2">
                  {inspecting ? (
                    <span className="inline-flex items-center gap-1.5 text-[var(--md-sys-color-on-surface-variant)]">
                      <Loader2 className="h-3.5 w-3.5 animate-spin" />
                      <span>Checking folder…</span>
                    </span>
                  ) : inspection ? (
                    isValidDir ? (
                      <span className="inline-flex items-center gap-1.5 rounded-full bg-[var(--md-sys-color-success-container)]/60 px-2.5 py-1 font-mono text-[11px] text-[var(--md-sys-color-on-success-container)]">
                        <CheckCircle2 className="h-3.5 w-3.5" />
                        <span>
                          Valid folder • {inspection.zipCount}{' '}
                          {inspection.zipCount === 1 ? '.zip mod' : '.zip mods'} found
                        </span>
                      </span>
                    ) : (
                      <span className="inline-flex items-center gap-1.5 rounded-full bg-[var(--md-sys-color-warning-container)]/70 px-2.5 py-1 font-mono text-[11px] text-[var(--md-sys-color-on-warning-container)]">
                        <AlertCircle className="h-3.5 w-3.5" />
                        <span>{inspection.error || 'Folder unavailable'}</span>
                      </span>
                    )
                  ) : null}
                </div>

                {canCreateMissing && (
                  <button
                    type="button"
                    disabled={saving}
                    onClick={() => void handleSave(true)}
                    className="inline-flex items-center gap-1.5 rounded-full border border-[var(--md-sys-color-primary)]/40 bg-[var(--md-sys-color-primary-container)]/40 px-3 py-1 font-mono text-[11px] font-medium text-[var(--md-sys-color-primary)] transition-colors hover:bg-[var(--md-sys-color-primary-container)]/70 disabled:opacity-50"
                  >
                    <FolderPlus className="h-3.5 w-3.5" />
                    <span>Create &amp; Use Folder</span>
                  </button>
                )}
              </div>
            </div>

            {/* Quick shortcuts */}
            <div className="flex flex-wrap items-center gap-2">
              <span className="font-mono text-[10px] uppercase tracking-wider text-[var(--md-sys-color-outline)]">
                Quick jump:
              </span>
              {homeDir && (
                <button
                  type="button"
                  onClick={() => void handleNavigateFolder(homeDir, { openBrowser: true })}
                  className="inline-flex items-center gap-1.5 rounded-full border border-[var(--md-sys-color-outline-variant)] bg-[var(--md-sys-color-surface-container)] px-3 py-1 font-mono text-[11px] text-[var(--md-sys-color-on-surface-variant)] transition-colors hover:border-[var(--md-sys-color-primary)]/50 hover:text-[var(--md-sys-color-on-surface)]"
                >
                  <Home className="h-3 w-3" />
                  <span>Home</span>
                </button>
              )}
              {config?.defaultModsDir && (
                <button
                  type="button"
                  onClick={() =>
                    void handleNavigateFolder(config.defaultModsDir, { openBrowser: true })
                  }
                  className="inline-flex items-center gap-1.5 rounded-full border border-[var(--md-sys-color-outline-variant)] bg-[var(--md-sys-color-surface-container)] px-3 py-1 font-mono text-[11px] text-[var(--md-sys-color-on-surface-variant)] transition-colors hover:border-[var(--md-sys-color-primary)]/50 hover:text-[var(--md-sys-color-on-surface)]"
                >
                  <Folder className="h-3 w-3" />
                  <span>Workspace ./mods</span>
                </button>
              )}
              {config?.envModsDir && (
                <button
                  type="button"
                  onClick={() =>
                    void handleNavigateFolder(config.envModsDir!, { openBrowser: true })
                  }
                  className="inline-flex items-center gap-1.5 rounded-full border border-[var(--md-sys-color-outline-variant)] bg-[var(--md-sys-color-surface-container)] px-3 py-1 font-mono text-[11px] text-[var(--md-sys-color-on-surface-variant)] transition-colors hover:border-[var(--md-sys-color-primary)]/50 hover:text-[var(--md-sys-color-on-surface)]"
                >
                  <Folder className="h-3 w-3" />
                  <span>.env MODS_DIR</span>
                </button>
              )}
            </div>

            {/* Smooth collapsible Built-in Folder Browser */}
            <AnimatedPresenceBar show={browserOpen}>
              <div className="overflow-hidden rounded-2xl border border-[var(--md-sys-color-outline-variant)] bg-[var(--md-sys-color-surface-container-lowest)]">
                <div className="flex items-center justify-between gap-2 border-b border-[var(--md-sys-color-outline-variant)]/60 bg-[var(--md-sys-color-surface-container)] px-3.5 py-2.5">
                  <div className="flex min-w-0 flex-1 items-center gap-2">
                    <button
                      type="button"
                      disabled={browsing || !browse?.parentPath}
                      onClick={() => {
                        if (browse?.parentPath) {
                          void handleNavigateFolder(browse.parentPath);
                        }
                      }}
                      title="Up one folder"
                      className="inline-flex h-8 shrink-0 items-center gap-1 rounded-full border border-[var(--md-sys-color-outline-variant)] bg-[var(--md-sys-color-surface-container-high)] px-2.5 font-mono text-[11px] text-[var(--md-sys-color-on-surface)] transition-colors hover:bg-[var(--md-sys-color-secondary-container)] disabled:cursor-not-allowed disabled:opacity-40"
                    >
                      <ArrowUp className="h-3.5 w-3.5" />
                      <span>Up</span>
                    </button>

                    <div
                      aria-label="Folder breadcrumbs"
                      className="flex min-w-0 flex-1 items-center gap-0.5 overflow-x-auto whitespace-nowrap font-mono text-[11px]"
                    >
                      {breadcrumbs.length === 0 ? (
                        <span className="text-[var(--md-sys-color-on-surface-variant)]">—</span>
                      ) : (
                        breadcrumbs.map((crumb, index) => {
                          const isLast = index === breadcrumbs.length - 1;
                          return (
                            <span key={crumb.path} className="inline-flex items-center">
                              {index > 0 && crumb.label !== '/' && (
                                <span className="mx-0.5 text-[var(--md-sys-color-outline)]">/</span>
                              )}
                              <button
                                type="button"
                                onClick={() => void handleNavigateFolder(crumb.path)}
                                className={`rounded-md px-1.5 py-0.5 transition-colors ${isLast
                                  ? 'font-medium text-[var(--md-sys-color-on-surface)]'
                                  : 'text-[var(--md-sys-color-on-surface-variant)] hover:bg-white/[0.08] hover:text-[var(--md-sys-color-on-surface)]'
                                  }`}
                              >
                                {crumb.label}
                              </button>
                            </span>
                          );
                        })
                      )}
                    </div>
                  </div>

                  <div className="flex shrink-0 items-center gap-2">
                    {browsing && (
                      <Loader2 className="h-3.5 w-3.5 animate-spin text-[var(--md-sys-color-primary)]" />
                    )}
                    {browse && browse.isDirectory && (
                      <span className="font-mono text-[10px] text-[var(--md-sys-color-outline)]">
                        {browse.subdirectories.length} folders
                      </span>
                    )}
                  </div>
                </div>

                <div
                  className={`h-48 overflow-y-auto p-2 transition-opacity duration-150 ${browsing ? 'opacity-60' : 'opacity-100'
                    }`}
                >
                  {!browse || !browse.exists || !browse.isDirectory ? (
                    <div className="flex h-full flex-col items-center justify-center gap-2 px-4 text-center">
                      <p className="text-xs text-[var(--md-sys-color-on-surface-variant)]">
                        {browse?.error || 'Folder is not accessible.'}
                      </p>
                      <div className="flex flex-wrap items-center justify-center gap-2">
                        {browse?.parentPath && (
                          <button
                            type="button"
                            onClick={() => void handleNavigateFolder(browse.parentPath!)}
                            className="rounded-full border border-[var(--md-sys-color-outline-variant)] bg-[var(--md-sys-color-surface-container)] px-3 py-1 font-mono text-[11px] text-[var(--md-sys-color-on-surface)] hover:bg-[var(--md-sys-color-surface-container-high)]"
                          >
                            Open Parent Folder
                          </button>
                        )}
                        {homeDir && (
                          <button
                            type="button"
                            onClick={() => void handleNavigateFolder(homeDir)}
                            className="rounded-full border border-[var(--md-sys-color-outline-variant)] bg-[var(--md-sys-color-surface-container)] px-3 py-1 font-mono text-[11px] text-[var(--md-sys-color-on-surface)] hover:bg-[var(--md-sys-color-surface-container-high)]"
                          >
                            Jump to Home
                          </button>
                        )}
                      </div>
                    </div>
                  ) : browse.subdirectories.length === 0 ? (
                    <div className="flex h-full items-center justify-center px-3 text-center text-xs text-[var(--md-sys-color-outline)]">
                      No subfolders here ({browse.zipCount} .zip{' '}
                      {browse.zipCount === 1 ? 'file' : 'files'} in this folder).
                    </div>
                  ) : (
                    <motion.div
                      key={browse.currentPath}
                      initial={{ opacity: 0, y: 4 }}
                      animate={{ opacity: 1, y: 0 }}
                      transition={{ duration: 0.16, ease: M3_EMPHASIZED_EASE }}
                      className="grid grid-cols-1 gap-1 sm:grid-cols-2"
                    >
                      {browse.subdirectories.map((entry) => (
                        <button
                          key={entry.path}
                          type="button"
                          onClick={() => void handleNavigateFolder(entry.path)}
                          className="flex items-center gap-2 rounded-xl px-3 py-2 text-left text-xs text-[var(--md-sys-color-on-surface)] transition-colors hover:bg-[var(--md-sys-color-surface-container-high)]"
                        >
                          <Folder className="h-4 w-4 shrink-0 text-[var(--md-sys-color-primary)]" />
                          <span className="truncate font-mono text-[11px]">{entry.name}</span>
                        </button>
                      ))}
                    </motion.div>
                  )}
                </div>
              </div>
            </AnimatedPresenceBar>

            {error && (
              <p role="alert" className="font-mono text-xs text-[var(--md-sys-color-error)]">
                {error}
              </p>
            )}

            {/* Footer actions */}
            <div className="flex flex-wrap items-center justify-between gap-2 pt-1">
              <div>
                {config?.source === 'custom' && (
                  <button
                    type="button"
                    disabled={saving}
                    onClick={() => void handleResetToDefault()}
                    className="inline-flex h-9 items-center gap-1.5 rounded-full px-3 text-xs font-medium text-[var(--md-sys-color-on-surface-variant)] transition-colors hover:bg-white/[0.08] hover:text-[var(--md-sys-color-on-surface)] disabled:opacity-50"
                  >
                    <RotateCcw className="h-3.5 w-3.5" />
                    <span>Reset to Default</span>
                  </button>
                )}
              </div>

              <div className="flex items-center gap-2">
                <button
                  type="button"
                  disabled={saving}
                  onClick={onClose}
                  className="h-9 rounded-full px-4 text-xs font-medium text-[var(--md-sys-color-primary)] transition-colors hover:bg-white/[0.08] disabled:opacity-50"
                >
                  Cancel
                </button>
                <button
                  type="button"
                  disabled={saving || !isValidDir}
                  onClick={() => void handleSave(false)}
                  className="inline-flex h-9 items-center gap-2 rounded-full bg-[var(--md-sys-color-primary)] px-5 text-xs font-medium text-[var(--md-sys-color-on-primary)] transition-all hover:brightness-105 disabled:cursor-not-allowed disabled:opacity-45"
                >
                  {saving ? 'Saving…' : 'Save & Rescan'}
                </button>
              </div>
            </div>
          </>
        )}
      </div>
    </AnimatedModal>
  );
}
