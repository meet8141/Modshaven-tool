'use client';

import Link from 'next/link';
import { useCallback, useEffect, useMemo, useState } from 'react';
import { formatBytes, formatDate } from '@/lib/format';
import type { MissingModItem, ModsComparisonResult } from '@/lib/mods/compare';

export function ModsDashboard() {
  const [data, setData] = useState<ModsComparisonResult | null>(null);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState<string | null>(null);
  const [query, setQuery] = useState('');
  const [copiedId, setCopiedId] = useState<string | null>(null);

  const fetchMods = useCallback(async (): Promise<ModsComparisonResult> => {
    const response = await fetch('/api/mods', { cache: 'no-store' });
    const payload = (await response.json()) as ModsComparisonResult | { error?: string };
    if (!response.ok) {
      const message =
        'error' in payload && typeof payload.error === 'string'
          ? payload.error
          : `Request failed with status ${response.status}`;
      throw new Error(message);
    }
    return payload as ModsComparisonResult;
  }, []);

  const handleRescan = useCallback(async () => {
    setLoading(true);
    setError(null);
    try {
      const result = await fetchMods();
      setData(result);
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Unable to scan mods.');
    } finally {
      setLoading(false);
    }
  }, [fetchMods]);

  useEffect(() => {
    let active = true;
    fetchMods()
      .then((result) => {
        if (!active) return;
        setData(result);
        setError(null);
      })
      .catch((err) => {
        if (!active) return;
        setError(err instanceof Error ? err.message : 'Unable to scan mods.');
      })
      .finally(() => {
        if (!active) return;
        setLoading(false);
      });
    return () => {
      active = false;
    };
  }, [fetchMods]);

  const filteredMods = useMemo<MissingModItem[]>(() => {
    if (!data) return [];
    const term = query.trim().toLowerCase();
    if (!term) return data.missingMods;
    return data.missingMods.filter((mod) => {
      return (
        mod.fileName.toLowerCase().includes(term) ||
        mod.info.title.toLowerCase().includes(term) ||
        (mod.info.author?.toLowerCase().includes(term) ?? false) ||
        mod.expectedDownloadLink.toLowerCase().includes(term)
      );
    });
  }, [data, query]);

  async function handleCopy(mod: MissingModItem) {
    try {
      await navigator.clipboard.writeText(mod.expectedDownloadLink);
      setCopiedId(mod.id);
      window.setTimeout(() => {
        setCopiedId((prev) => (prev === mod.id ? null : prev));
      }, 1600);
    } catch {
      // Clipboard may be unavailable in non-secure contexts
    }
  }

  return (
    <div className="min-h-screen bg-black text-zinc-100">
      <div className="mx-auto flex w-full max-w-5xl flex-col gap-6 px-6 py-10">
        {/* Header */}
        <header className="flex flex-col gap-4 border-b border-white/[0.1] pb-6 sm:flex-row sm:items-center sm:justify-between">
          <div className="flex flex-col gap-1">
            <div className="flex items-center gap-2.5">
              <span className="inline-block h-2 w-2 rounded-full bg-white" />
              <h1 className="text-xl font-semibold tracking-tight text-white">
                Mods Haven
              </h1>
              <span className="rounded-full border border-white/[0.12] bg-zinc-900 px-2 py-0.5 font-mono text-[11px] text-zinc-400">
                Missing in DB
              </span>
            </div>
            <p className="text-sm text-zinc-400">
              Scans <code className="font-mono text-xs text-zinc-300">MODS_DIR</code> and
              shows local <code className="font-mono text-xs text-zinc-300">.zip</code> mods
              not matched in MongoDB.
            </p>
          </div>

          <button
            type="button"
            onClick={() => void handleRescan()}
            disabled={loading}
            className="inline-flex h-9 items-center justify-center gap-2 rounded-md bg-white px-4 text-sm font-medium text-black transition-colors hover:bg-zinc-200 disabled:cursor-not-allowed disabled:opacity-60"
          >
            {loading ? 'Scanning…' : 'Rescan'}
          </button>
        </header>

        {/* Stats strip */}
        <section className="grid grid-cols-1 gap-3 sm:grid-cols-3">
          <div className="rounded-lg border border-white/[0.1] bg-[#0a0a0a] p-4">
            <p className="text-xs font-medium text-zinc-500">Not in DB</p>
            <p className="mt-1 font-mono text-2xl font-semibold text-white">
              {data ? data.missingCount : '—'}
            </p>
          </div>
          <div className="rounded-lg border border-white/[0.1] bg-[#0a0a0a] p-4">
            <p className="text-xs font-medium text-zinc-500">Matched in DB</p>
            <p className="mt-1 font-mono text-2xl font-semibold text-zinc-300">
              {data ? data.matchedCount : '—'}
            </p>
          </div>
          <div className="rounded-lg border border-white/[0.1] bg-[#0a0a0a] p-4">
            <p className="text-xs font-medium text-zinc-500">Local .zip Files</p>
            <p className="mt-1 font-mono text-2xl font-semibold text-zinc-300">
              {data ? data.totalLocalZips : '—'}
            </p>
          </div>
        </section>

        {/* Environment info + search */}
        <section className="flex flex-col gap-3 sm:flex-row sm:items-center sm:justify-between">
          <div className="flex min-w-0 flex-col gap-0.5 text-xs text-zinc-500">
            <div className="flex items-center gap-2 truncate">
              <span className="shrink-0 text-zinc-600">MODS_DIR</span>
              <code className="truncate font-mono text-zinc-300">
                {data?.modsDir ?? 'Loading…'}
              </code>
            </div>
            {data && (
              <div className="flex items-center gap-3 text-zinc-500">
                <span>
                  DB:{' '}
                  <code className="font-mono text-zinc-400">
                    {data.databaseName ?? 'default'}
                  </code>
                </span>
                <span>•</span>
                <span>{data.totalInDatabase} links indexed</span>
              </div>
            )}
          </div>

          <input
            type="search"
            value={query}
            onChange={(event) => setQuery(event.target.value)}
            placeholder="Filter missing mods…"
            aria-label="Filter missing mods"
            className="h-9 w-full rounded-md border border-white/[0.12] bg-[#0a0a0a] px-3 text-sm text-zinc-100 placeholder:text-zinc-500 focus:border-white/40 focus:outline-none sm:w-64"
          />
        </section>

        {/* Error state */}
        {error && (
          <div className="rounded-lg border border-red-500/30 bg-red-950/20 p-4 text-sm text-red-300">
            <p className="font-medium text-red-200">Scan failed</p>
            <p className="mt-1 font-mono text-xs text-red-300/90">{error}</p>
          </div>
        )}

        {/* Missing folder notice */}
        {!loading && !error && data && !data.modsDirExists && (
          <div className="rounded-lg border border-amber-500/30 bg-amber-950/20 p-4 text-sm text-amber-200">
            Configured <code className="font-mono">MODS_DIR</code> does not exist:{' '}
            <code className="font-mono">{data.modsDir}</code>
          </div>
        )}

        {/* Results */}
        <section className="overflow-hidden rounded-lg border border-white/[0.1] bg-[#0a0a0a]">
          {loading && !data ? (
            <div className="divide-y divide-white/[0.08]">
              {Array.from({ length: 4 }).map((_, index) => (
                <div key={index} className="flex items-center justify-between px-4 py-4">
                  <div className="flex flex-col gap-2">
                    <div className="h-4 w-56 animate-pulse rounded bg-zinc-800" />
                    <div className="h-3 w-80 animate-pulse rounded bg-zinc-900" />
                  </div>
                  <div className="h-5 w-20 animate-pulse rounded bg-zinc-800" />
                </div>
              ))}
            </div>
          ) : !data || !data.modsDirExists ? (
            <div className="px-6 py-12 text-center text-sm text-zinc-500">
              No mods to display.
            </div>
          ) : filteredMods.length === 0 ? (
            <div className="px-6 py-12 text-center">
              <p className="text-sm font-medium text-zinc-200">
                {data.missingCount === 0
                  ? 'All local .zip mods are already in MongoDB'
                  : 'No missing mods match your filter'}
              </p>
              <p className="mt-1 text-xs text-zinc-500">
                {data.missingCount === 0
                  ? `${data.matchedCount} of ${data.totalLocalZips} local archives matched.`
                  : 'Try clearing the search query.'}
              </p>
            </div>
          ) : (
            <ul className="divide-y divide-white/[0.08]">
              {filteredMods.map((mod) => (
                <li
                  key={mod.id}
                  className="flex flex-col gap-3 px-4 py-3.5 transition-colors hover:bg-white/[0.03] sm:flex-row sm:items-center sm:justify-between"
                >
                  <div className="min-w-0 flex-1">
                    <Link
                      href={`/mods/${mod.id}`}
                      className="group block focus:outline-none"
                    >
                      <div className="flex flex-wrap items-center gap-2">
                        <span className="truncate font-mono text-sm font-medium text-white group-hover:underline">
                          {mod.fileName}
                        </span>
                        <span className="rounded border border-white/[0.1] bg-zinc-900 px-1.5 py-0.5 font-mono text-[10px] uppercase tracking-wider text-zinc-400">
                          {mod.info.category}
                        </span>
                        {mod.info.version && (
                          <span className="font-mono text-xs text-zinc-500">
                            v{mod.info.version}
                          </span>
                        )}
                      </div>

                      <div className="mt-1 flex flex-wrap items-center gap-x-3 gap-y-1 text-xs text-zinc-400">
                        {mod.info.title && (
                          <span className="truncate text-zinc-300">{mod.info.title}</span>
                        )}
                        {mod.info.author && (
                          <span className="text-zinc-500">by {mod.info.author}</span>
                        )}
                      </div>
                    </Link>

                    <div className="mt-1.5 flex items-center gap-2">
                      <code className="truncate font-mono text-[11px] text-zinc-500">
                        {mod.expectedDownloadLink}
                      </code>
                      <button
                        type="button"
                        onClick={() => void handleCopy(mod)}
                        className="shrink-0 rounded border border-white/[0.1] px-1.5 py-0.5 font-mono text-[10px] text-zinc-400 transition-colors hover:border-white/30 hover:text-white"
                      >
                        {copiedId === mod.id ? 'Copied' : 'Copy'}
                      </button>
                    </div>
                  </div>

                  <div className="flex shrink-0 items-center gap-4 text-xs text-zinc-400 sm:flex-col sm:items-end sm:gap-1.5">
                    <div className="flex items-center gap-2">
                      <span className="inline-flex items-center gap-1.5 rounded-full border border-amber-500/30 bg-amber-500/10 px-2.5 py-0.5 font-mono text-[11px] text-amber-300">
                        Not in DB
                      </span>
                      <Link
                        href={`/mods/${mod.id}`}
                        className="rounded border border-white/[0.12] px-2 py-0.5 font-mono text-[11px] text-zinc-300 transition-colors hover:border-white/30 hover:text-white"
                      >
                        Details →
                      </Link>
                    </div>
                    <span className="font-mono text-[11px] text-zinc-500">
                      {formatBytes(mod.sizeBytes)} • {formatDate(mod.modifiedAt)}
                    </span>
                  </div>
                </li>
              ))}
            </ul>
          )}
        </section>
      </div>
    </div>
  );
}

