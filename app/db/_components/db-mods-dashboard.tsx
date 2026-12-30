'use client';

import {
  Database,
  ExternalLink,
  Image as ImageIcon,
  LayoutGrid,
  List,
  Pencil,
  Star,
} from 'lucide-react';
import Link from 'next/link';
import {
  useCallback,
  useEffect,
  useMemo,
  useState,
  useSyncExternalStore,
} from 'react';
import type { DbModRecord } from '@/lib/db/mods';
import type { ModFieldOptions } from '@/lib/db/options';
import { formatDate } from '@/lib/format';

interface DbModsResponse {
  databaseName: string | null;
  total: number;
  mods: DbModRecord[];
  options: ModFieldOptions;
}

type ViewMode = 'list' | 'card';
const VIEW_MODE_STORAGE_KEY = 'modshaven-db-view-mode';
const VIEW_MODE_EVENT = 'modshaven:db-view-mode-change';
const PAGE_SIZE_OPTIONS = [12, 24, 48, 96] as const;

function subscribeViewMode(callback: () => void): () => void {
  if (typeof window === 'undefined') return () => {};
  const onStorage = (event: StorageEvent) => {
    if (event.key === null || event.key === VIEW_MODE_STORAGE_KEY) {
      callback();
    }
  };
  window.addEventListener('storage', onStorage);
  window.addEventListener(VIEW_MODE_EVENT, callback);
  return () => {
    window.removeEventListener('storage', onStorage);
    window.removeEventListener(VIEW_MODE_EVENT, callback);
  };
}

function getViewModeSnapshot(): ViewMode {
  try {
    const saved = window.localStorage.getItem(VIEW_MODE_STORAGE_KEY);
    return saved === 'list' ? 'list' : 'card';
  } catch {
    return 'card';
  }
}

function getViewModeServerSnapshot(): ViewMode {
  return 'card';
}

function buildPageRange(current: number, total: number): Array<number | 'ellipsis'> {
  if (total <= 7) {
    return Array.from({ length: total }, (_, idx) => idx + 1);
  }
  const pages: Array<number | 'ellipsis'> = [1];
  const left = Math.max(2, current - 1);
  const right = Math.min(total - 1, current + 1);

  if (left > 2) pages.push('ellipsis');
  for (let p = left; p <= right; p += 1) pages.push(p);
  if (right < total - 1) pages.push('ellipsis');
  pages.push(total);
  return pages;
}

export function DbModsDashboard() {
  const [data, setData] = useState<DbModsResponse | null>(null);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState<string | null>(null);
  const [query, setQuery] = useState('');
  const [gameFilter, setGameFilter] = useState('all');
  const [typeFilter, setTypeFilter] = useState('all');
  const [featuredOnly, setFeaturedOnly] = useState(false);
  const [page, setPage] = useState(1);
  const [pageSize, setPageSize] = useState<number>(24);

  const viewMode = useSyncExternalStore(
    subscribeViewMode,
    getViewModeSnapshot,
    getViewModeServerSnapshot
  );

  const fetchDbMods = useCallback(async (): Promise<DbModsResponse> => {
    const response = await fetch('/api/db/mods', { cache: 'no-store' });
    const payload = (await response.json()) as DbModsResponse | { error?: string };
    if (!response.ok) {
      const message =
        'error' in payload && typeof payload.error === 'string'
          ? payload.error
          : `Request failed with status ${response.status}`;
      throw new Error(message);
    }
    return payload as DbModsResponse;
  }, []);

  const handleRefresh = useCallback(async () => {
    setLoading(true);
    setError(null);
    try {
      const result = await fetchDbMods();
      setData(result);
      setPage(1);
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Unable to load DB mods.');
    } finally {
      setLoading(false);
    }
  }, [fetchDbMods]);

  useEffect(() => {
    let active = true;
    fetchDbMods()
      .then((result) => {
        if (!active) return;
        setData(result);
        setError(null);
      })
      .catch((err) => {
        if (!active) return;
        setError(err instanceof Error ? err.message : 'Unable to load DB mods.');
      })
      .finally(() => {
        if (!active) return;
        setLoading(false);
      });
    return () => {
      active = false;
    };
  }, [fetchDbMods]);

  function handleChangeViewMode(nextMode: ViewMode) {
    try {
      window.localStorage.setItem(VIEW_MODE_STORAGE_KEY, nextMode);
      window.dispatchEvent(new Event(VIEW_MODE_EVENT));
    } catch {
      // localStorage unavailable
    }
  }

  const gameOptions = useMemo(() => {
    if (!data) return [];
    return Array.from(
      new Set(data.mods.map((mod) => mod.game.trim()).filter(Boolean))
    ).sort((a, b) => a.localeCompare(b));
  }, [data]);

  const typeOptions = useMemo(() => {
    if (!data) return [];
    return Array.from(
      new Set(data.mods.map((mod) => mod.mod_type.trim()).filter(Boolean))
    ).sort((a, b) => a.localeCompare(b));
  }, [data]);

  const filteredMods = useMemo(() => {
    if (!data) return [];
    const term = query.trim().toLowerCase();
    return data.mods.filter((mod) => {
      if (gameFilter !== 'all' && mod.game !== gameFilter) return false;
      if (typeFilter !== 'all' && mod.mod_type !== typeFilter) return false;
      if (featuredOnly && !mod.featured) return false;
      if (!term) return true;
      return (
        mod.name.toLowerCase().includes(term) ||
        mod.slug.toLowerCase().includes(term) ||
        mod.author.toLowerCase().includes(term) ||
        mod.brand.toLowerCase().includes(term) ||
        mod.mod_type.toLowerCase().includes(term) ||
        mod.download_link.toLowerCase().includes(term)
      );
    });
  }, [data, query, gameFilter, typeFilter, featuredOnly]);

  const totalPages = Math.max(1, Math.ceil(filteredMods.length / pageSize));
  const safePage = Math.min(page, totalPages);

  const paginatedMods = useMemo(() => {
    const start = (safePage - 1) * pageSize;
    return filteredMods.slice(start, start + pageSize);
  }, [filteredMods, safePage, pageSize]);

  const pageRange = useMemo(
    () => buildPageRange(safePage, totalPages),
    [safePage, totalPages]
  );

  const rangeStart = filteredMods.length === 0 ? 0 : (safePage - 1) * pageSize + 1;
  const rangeEnd = Math.min(safePage * pageSize, filteredMods.length);

  return (
    <div className="bg-[var(--md-sys-color-background)] text-[var(--md-sys-color-on-background)]">
      <div className="mx-auto flex w-full max-w-6xl flex-col gap-6 px-6 py-8">
        {/* Header */}
        <header className="flex flex-col gap-4 border-b border-[var(--md-sys-color-outline-variant)] pb-5 sm:flex-row sm:items-center sm:justify-between">
          <div className="flex flex-col gap-1">
            <div className="flex flex-wrap items-center gap-2.5">
              <Database className="h-4 w-4 text-[var(--md-sys-color-primary)]" />
              <h1 className="text-xl font-medium tracking-tight text-[var(--md-sys-color-on-surface)]">
                Edit DB Mods
              </h1>
              {data && (
                <span className="rounded-full bg-[var(--md-sys-color-secondary-container)] px-3 py-0.5 font-mono text-[11px] font-medium text-[var(--md-sys-color-on-secondary-container)]">
                  {data.total} in {data.databaseName ?? 'MongoDB'}
                </span>
              )}
            </div>
            <p className="text-sm text-[var(--md-sys-color-on-surface-variant)]">
              Browse and edit mod records stored directly in MongoDB.
            </p>
          </div>

          <button
            type="button"
            onClick={() => void handleRefresh()}
            disabled={loading}
            className="inline-flex h-9 items-center justify-center gap-2 rounded-full bg-[var(--md-sys-color-primary)] px-5 text-sm font-medium text-[var(--md-sys-color-on-primary)] transition-all hover:brightness-105 disabled:cursor-not-allowed disabled:opacity-50"
          >
            {loading ? 'Loading…' : 'Refresh'}
          </button>
        </header>

        {/* Filters & View Toggle */}
        <section className="flex flex-wrap items-center justify-between gap-3">
          <div className="flex flex-wrap items-center gap-2">
            <select
              aria-label="Filter by game"
              value={gameFilter}
              onChange={(event) => {
                setGameFilter(event.target.value);
                setPage(1);
              }}
              className="h-10 rounded-full border border-[var(--md-sys-color-outline-variant)] bg-[var(--md-sys-color-surface-container)] px-4 text-xs text-[var(--md-sys-color-on-surface)] focus:border-[var(--md-sys-color-primary)] focus:outline-none"
            >
              <option value="all">All Games</option>
              {gameOptions.map((g) => (
                <option key={g} value={g}>
                  {g}
                </option>
              ))}
            </select>

            <select
              aria-label="Filter by mod type"
              value={typeFilter}
              onChange={(event) => {
                setTypeFilter(event.target.value);
                setPage(1);
              }}
              className="h-10 rounded-full border border-[var(--md-sys-color-outline-variant)] bg-[var(--md-sys-color-surface-container)] px-4 text-xs text-[var(--md-sys-color-on-surface)] focus:border-[var(--md-sys-color-primary)] focus:outline-none"
            >
              <option value="all">All Types</option>
              {typeOptions.map((t) => (
                <option key={t} value={t}>
                  {t}
                </option>
              ))}
            </select>

            <button
              type="button"
              aria-pressed={featuredOnly}
              onClick={() => {
                setFeaturedOnly((prev) => !prev);
                setPage(1);
              }}
              className={`inline-flex h-10 items-center gap-1.5 rounded-full border px-4 font-mono text-xs transition-all ${featuredOnly
                ? 'border-[var(--md-sys-color-warning)]/60 bg-[var(--md-sys-color-warning-container)] text-[var(--md-sys-color-on-warning-container)]'
                : 'border-[var(--md-sys-color-outline-variant)] bg-[var(--md-sys-color-surface-container)] text-[var(--md-sys-color-on-surface-variant)] hover:bg-[var(--md-sys-color-surface-container-high)]'
                }`}
            >
              <Star className="h-3.5 w-3.5" />
              <span>Featured</span>
            </button>
          </div>

          <div className="flex flex-wrap items-center gap-2">
            <div
              role="group"
              aria-label="View mode"
              className="inline-flex h-10 items-center rounded-full border border-[var(--md-sys-color-outline-variant)] bg-[var(--md-sys-color-surface-container)] p-1"
            >
              <button
                type="button"
                aria-pressed={viewMode === 'list'}
                onClick={() => handleChangeViewMode('list')}
                className={`inline-flex items-center gap-1.5 rounded-full px-3 py-1 font-mono text-xs transition-colors ${viewMode === 'list'
                  ? 'bg-[var(--md-sys-color-secondary-container)] text-[var(--md-sys-color-on-secondary-container)] font-medium'
                  : 'text-[var(--md-sys-color-on-surface-variant)] hover:text-[var(--md-sys-color-on-surface)]'
                  }`}
              >
                <List className="h-3.5 w-3.5" />
                <span>List</span>
              </button>
              <button
                type="button"
                aria-pressed={viewMode === 'card'}
                onClick={() => handleChangeViewMode('card')}
                className={`inline-flex items-center gap-1.5 rounded-full px-3 py-1 font-mono text-xs transition-colors ${viewMode === 'card'
                  ? 'bg-[var(--md-sys-color-secondary-container)] text-[var(--md-sys-color-on-secondary-container)] font-medium'
                  : 'text-[var(--md-sys-color-on-surface-variant)] hover:text-[var(--md-sys-color-on-surface)]'
                  }`}
              >
                <LayoutGrid className="h-3.5 w-3.5" />
                <span>Card</span>
              </button>
            </div>

            <input
              type="search"
              value={query}
              onChange={(event) => {
                setQuery(event.target.value);
                setPage(1);
              }}
              placeholder="Search name, slug, author, brand…"
              aria-label="Search DB mods"
              className="h-10 w-full rounded-full border border-[var(--md-sys-color-outline-variant)] bg-[var(--md-sys-color-surface-container)] px-4 text-sm text-[var(--md-sys-color-on-surface)] placeholder:text-[var(--md-sys-color-outline)] focus:border-[var(--md-sys-color-primary)] focus:outline-none sm:w-64"
            />
          </div>
        </section>

        {/* Error state */}
        {error && (
          <div className="rounded-2xl border border-[var(--md-sys-color-error)]/40 bg-[var(--md-sys-color-error-container)]/40 p-4 text-sm text-[var(--md-sys-color-on-error-container)]">
            <p className="font-medium">Failed to load DB mods</p>
            <p className="mt-1 font-mono text-xs opacity-90">{error}</p>
          </div>
        )}

        {/* Results */}
        <section className="overflow-hidden rounded-3xl border border-[var(--md-sys-color-outline-variant)]/70 bg-[var(--md-sys-color-surface-container)]">
          {loading && !data ? (
            viewMode === 'card' ? (
              <div className="grid grid-cols-1 gap-4 p-4 sm:grid-cols-2 lg:grid-cols-3">
                {Array.from({ length: 6 }).map((_, index) => (
                  <div
                    key={index}
                    className="overflow-hidden rounded-2xl border border-[var(--md-sys-color-outline-variant)]/60 bg-[var(--md-sys-color-surface-container-low)]"
                  >
                    <div className="aspect-video w-full animate-pulse bg-[var(--md-sys-color-surface-container-high)]" />
                    <div className="space-y-2.5 p-4">
                      <div className="h-4 w-3/4 animate-pulse rounded-full bg-[var(--md-sys-color-surface-container-highest)]" />
                      <div className="h-3 w-1/2 animate-pulse rounded-full bg-[var(--md-sys-color-surface-container-high)]" />
                    </div>
                  </div>
                ))}
              </div>
            ) : (
              <div className="divide-y divide-[var(--md-sys-color-outline-variant)]/50">
                {Array.from({ length: 6 }).map((_, index) => (
                  <div key={index} className="flex items-center justify-between px-5 py-4">
                    <div className="flex flex-col gap-2">
                      <div className="h-4 w-64 animate-pulse rounded-full bg-[var(--md-sys-color-surface-container-highest)]" />
                      <div className="h-3 w-48 animate-pulse rounded-full bg-[var(--md-sys-color-surface-container-high)]" />
                    </div>
                    <div className="h-7 w-16 animate-pulse rounded-full bg-[var(--md-sys-color-surface-container-highest)]" />
                  </div>
                ))}
              </div>
            )
          ) : filteredMods.length === 0 ? (
            <div className="px-6 py-12 text-center">
              <p className="text-sm font-medium text-[var(--md-sys-color-on-surface)]">
                No mods match your filters
              </p>
              <p className="mt-1 text-xs text-[var(--md-sys-color-on-surface-variant)]">
                Try clearing the search query or filters.
              </p>
            </div>
          ) : viewMode === 'card' ? (
            <div className="grid grid-cols-1 gap-4 p-4 sm:grid-cols-2 lg:grid-cols-3">
              {paginatedMods.map((mod) => (
                <article
                  key={mod.id}
                  className="group flex flex-col overflow-hidden rounded-2xl border border-[var(--md-sys-color-outline-variant)]/70 bg-[var(--md-sys-color-surface-container-low)] transition-all hover:border-[var(--md-sys-color-outline)] hover:bg-[var(--md-sys-color-surface-container-high)]/60"
                >
                  <Link
                    href={`/db/${mod.id}`}
                    className="relative aspect-video w-full overflow-hidden border-b border-[var(--md-sys-color-outline-variant)]/60 bg-[var(--md-sys-color-surface-container-lowest)] focus:outline-none"
                  >
                    {mod.mod_image ? (
                      // eslint-disable-next-line @next/next/no-img-element
                      <img
                        src={mod.mod_image}
                        alt={mod.name}
                        loading="lazy"
                        className="h-full w-full object-cover transition-transform duration-300 group-hover:scale-[1.03]"
                      />
                    ) : (
                      <div className="flex h-full w-full flex-col items-center justify-center gap-1.5 text-[var(--md-sys-color-outline)]">
                        <ImageIcon className="h-6 w-6" />
                        <span className="font-mono text-[11px]">No image</span>
                      </div>
                    )}

                    <div className="pointer-events-none absolute right-2.5 top-2.5 flex items-center gap-1.5">
                      {mod.featured && (
                        <span className="rounded-full bg-[var(--md-sys-color-warning-container)]/95 px-2.5 py-0.5 font-mono text-[10px] font-medium text-[var(--md-sys-color-on-warning-container)] backdrop-blur-md">
                          Featured
                        </span>
                      )}
                      <span className="rounded-full bg-black/75 px-2.5 py-0.5 font-mono text-[10px] text-white backdrop-blur-md">
                        {mod.mod_type}
                      </span>
                    </div>
                  </Link>

                  <div className="flex flex-1 flex-col gap-2 p-4">
                    <Link
                      href={`/db/${mod.id}`}
                      className="group/title block min-w-0 focus:outline-none"
                    >
                      <h3 className="truncate text-sm font-medium text-[var(--md-sys-color-on-surface)] group-hover/title:underline">
                        {mod.name}
                      </h3>
                      <p className="mt-0.5 truncate font-mono text-[11px] text-[var(--md-sys-color-on-surface-variant)]">
                        {mod.brand} • {mod.game} • by {mod.author}
                      </p>
                    </Link>

                    <div className="mt-auto flex items-center justify-between gap-2 border-t border-[var(--md-sys-color-outline-variant)]/50 pt-3">
                      <span className="truncate font-mono text-[11px] text-[var(--md-sys-color-outline)]">
                        {mod.downloads.toLocaleString()} dl
                        {mod.downloads_size ? ` • ${mod.downloads_size}` : ''}
                      </span>

                      <div className="flex shrink-0 items-center gap-1.5">
                        {mod.slug && (
                          <a
                            href={`https://www.modshaven.com/mods/${encodeURIComponent(mod.slug)}`}
                            target="_blank"
                            rel="noreferrer"
                            title="View on modshaven.com"
                            className="inline-flex items-center gap-1 rounded-full border border-[var(--md-sys-color-outline-variant)] px-2.5 py-1 font-mono text-[11px] text-[var(--md-sys-color-on-surface-variant)] transition-colors hover:bg-white/[0.08] hover:text-[var(--md-sys-color-on-surface)]"
                          >
                            <ExternalLink className="h-3 w-3" />
                          </a>
                        )}
                        <Link
                          href={`/db/${mod.id}`}
                          className="inline-flex items-center gap-1 rounded-full bg-[var(--md-sys-color-primary)] px-3 py-1 font-mono text-[11px] font-medium text-[var(--md-sys-color-on-primary)] transition-all hover:brightness-105"
                        >
                          <Pencil className="h-3 w-3" />
                          <span>Edit</span>
                        </Link>
                      </div>
                    </div>
                  </div>
                </article>
              ))}
            </div>
          ) : (
            <ul className="divide-y divide-[var(--md-sys-color-outline-variant)]/50">
              {paginatedMods.map((mod) => (
                <li
                  key={mod.id}
                  className="flex flex-col gap-3 px-5 py-4 transition-colors hover:bg-[var(--md-sys-color-surface-container-high)]/60 sm:flex-row sm:items-center sm:justify-between"
                >
                  <div className="flex min-w-0 flex-1 items-center gap-3.5">
                    <Link
                      href={`/db/${mod.id}`}
                      className="relative h-14 w-24 shrink-0 overflow-hidden rounded-xl border border-[var(--md-sys-color-outline-variant)] bg-[var(--md-sys-color-surface-container-lowest)]"
                    >
                      {mod.mod_image ? (
                        // eslint-disable-next-line @next/next/no-img-element
                        <img
                          src={mod.mod_image}
                          alt={mod.name}
                          loading="lazy"
                          className="h-full w-full object-cover"
                        />
                      ) : (
                        <div className="flex h-full w-full items-center justify-center text-[var(--md-sys-color-outline)]">
                          <ImageIcon className="h-4 w-4" />
                        </div>
                      )}
                    </Link>

                    <div className="min-w-0 flex-1">
                      <Link
                        href={`/db/${mod.id}`}
                        className="group block focus:outline-none"
                      >
                        <div className="flex flex-wrap items-center gap-2">
                          <span className="truncate text-sm font-medium text-[var(--md-sys-color-on-surface)] group-hover:underline">
                            {mod.name}
                          </span>
                          <span className="rounded-full bg-[var(--md-sys-color-surface-container-highest)] px-2 py-0.5 font-mono text-[10px] uppercase tracking-wider text-[var(--md-sys-color-on-surface-variant)]">
                            {mod.mod_type}
                          </span>
                          {mod.featured && (
                            <span className="rounded-full bg-[var(--md-sys-color-warning-container)] px-2 py-0.5 font-mono text-[10px] font-medium text-[var(--md-sys-color-on-warning-container)]">
                              Featured
                            </span>
                          )}
                        </div>
                        <p className="mt-1 truncate font-mono text-xs text-[var(--md-sys-color-on-surface-variant)]">
                          {mod.brand} • {mod.game} • by {mod.author}
                        </p>
                      </Link>
                      <p className="mt-1 truncate font-mono text-[11px] text-[var(--md-sys-color-outline)]">
                        /{mod.slug}
                      </p>
                    </div>
                  </div>

                  <div className="flex shrink-0 items-center justify-between gap-3 sm:flex-col sm:items-end sm:gap-1.5">
                    <div className="flex items-center gap-2">
                      {mod.slug && (
                        <a
                          href={`https://www.modshaven.com/mods/${encodeURIComponent(mod.slug)}`}
                          target="_blank"
                          rel="noreferrer"
                          className="inline-flex items-center gap-1 rounded-full border border-[var(--md-sys-color-outline-variant)] px-3 py-1 font-mono text-[11px] text-[var(--md-sys-color-on-surface-variant)] transition-colors hover:bg-white/[0.08] hover:text-[var(--md-sys-color-on-surface)]"
                        >
                          <span>Site</span>
                          <ExternalLink className="h-3 w-3" />
                        </a>
                      )}
                      <Link
                        href={`/db/${mod.id}`}
                        className="inline-flex items-center gap-1 rounded-full bg-[var(--md-sys-color-primary)] px-3.5 py-1 font-mono text-[11px] font-medium text-[var(--md-sys-color-on-primary)] transition-all hover:brightness-105"
                      >
                        <Pencil className="h-3 w-3" />
                        <span>Edit</span>
                      </Link>
                    </div>
                    <span className="font-mono text-[11px] text-[var(--md-sys-color-outline)]">
                      {mod.downloads.toLocaleString()} dl
                      {mod.downloads_size ? ` • ${mod.downloads_size}` : ''}
                      {mod.updatedAt ? ` • ${formatDate(mod.updatedAt)}` : ''}
                    </span>
                  </div>
                </li>
              ))}
            </ul>
          )}

          {/* Pagination */}
          {!loading && filteredMods.length > 0 && (
            <div className="flex flex-wrap items-center justify-between gap-3 border-t border-[var(--md-sys-color-outline-variant)]/60 bg-[var(--md-sys-color-surface-container-low)] px-5 py-3 text-xs text-[var(--md-sys-color-on-surface-variant)]">
              <div className="flex items-center gap-3">
                <span className="font-mono text-[11px]">
                  Showing {rangeStart}–{rangeEnd} of {filteredMods.length}
                </span>
                <label className="inline-flex items-center gap-1.5 text-[11px]">
                  <span>Per page</span>
                  <select
                    value={pageSize}
                    onChange={(event) => {
                      setPageSize(Number(event.target.value));
                      setPage(1);
                    }}
                    className="h-8 rounded-full border border-[var(--md-sys-color-outline-variant)] bg-[var(--md-sys-color-surface-container-lowest)] px-2.5 font-mono text-xs text-[var(--md-sys-color-on-surface)] focus:border-[var(--md-sys-color-primary)] focus:outline-none"
                  >
                    {PAGE_SIZE_OPTIONS.map((size) => (
                      <option key={size} value={size}>
                        {size}
                      </option>
                    ))}
                  </select>
                </label>
              </div>

              <nav aria-label="Pagination" className="flex items-center gap-1">
                <button
                  type="button"
                  disabled={safePage <= 1}
                  onClick={() => setPage(Math.max(1, safePage - 1))}
                  className="h-8 rounded-full border border-[var(--md-sys-color-outline-variant)] bg-[var(--md-sys-color-surface-container-lowest)] px-3 font-mono text-[11px] text-[var(--md-sys-color-on-surface)] transition-colors hover:bg-[var(--md-sys-color-surface-container-high)] disabled:cursor-not-allowed disabled:opacity-40"
                >
                  Prev
                </button>
                {pageRange.map((entry, idx) =>
                  entry === 'ellipsis' ? (
                    <span
                      key={`ellipsis-${idx}`}
                      className="px-1.5 font-mono text-[11px] text-[var(--md-sys-color-outline)]"
                    >
                      …
                    </span>
                  ) : (
                    <button
                      key={entry}
                      type="button"
                      onClick={() => setPage(entry)}
                      aria-current={entry === safePage ? 'page' : undefined}
                      className={`h-8 min-w-8 rounded-full px-2.5 font-mono text-[11px] font-medium transition-colors ${entry === safePage
                        ? 'bg-[var(--md-sys-color-primary)] text-[var(--md-sys-color-on-primary)]'
                        : 'border border-[var(--md-sys-color-outline-variant)] bg-[var(--md-sys-color-surface-container-lowest)] text-[var(--md-sys-color-on-surface-variant)] hover:bg-[var(--md-sys-color-surface-container-high)]'
                        }`}
                    >
                      {entry}
                    </button>
                  )
                )}
                <button
                  type="button"
                  disabled={safePage >= totalPages}
                  onClick={() => setPage(Math.min(totalPages, safePage + 1))}
                  className="h-8 rounded-full border border-[var(--md-sys-color-outline-variant)] bg-[var(--md-sys-color-surface-container-lowest)] px-3 font-mono text-[11px] text-[var(--md-sys-color-on-surface)] transition-colors hover:bg-[var(--md-sys-color-surface-container-high)] disabled:cursor-not-allowed disabled:opacity-40"
                >
                  Next
                </button>
              </nav>
            </div>
          )}
        </section>
      </div>
    </div>
  );
}
