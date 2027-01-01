'use client';

import { AnimatePresence, motion } from 'framer-motion';
import Image from 'next/image';
import Link from 'next/link';
import {
  useCallback,
  useEffect,
  useMemo,
  useRef,
  useState,
  useSyncExternalStore,
  type MouseEvent,
} from 'react';
import {
  CornerDownRight,
  FolderCog,
  Image as ImageIcon,
  LayoutGrid,
  List,
  Trash2,
} from 'lucide-react';
import {
  AnimatedModal,
  AnimatedPresenceBar,
  M3_EMPHASIZED_EASE,
  M3_PILL_SPRING,
} from '@/components/ui/motion';
import { formatBytes, formatDate } from '@/lib/format';
import type { ComparedModItem, ModsComparisonResult } from '@/lib/mods/compare';
import { ModsDirEditorModal } from './mods-dir-editor-modal';

type DbFilter = 'missing' | 'matched' | 'all';
type ViewMode = 'list' | 'card';
const VIEW_MODE_STORAGE_KEY = 'modshaven-dashboard-view-mode';
const VIEW_MODE_EVENT = 'modshaven:view-mode-change';
const PAGE_SIZE_OPTIONS = [10, 25, 50, 100] as const;

function subscribeViewMode(callback: () => void): () => void {
  if (typeof window === 'undefined') return () => { };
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
    return saved === 'card' ? 'card' : 'list';
  } catch {
    return 'list';
  }
}

function getViewModeServerSnapshot(): ViewMode {
  return 'list';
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

export function ModsDashboard() {
  const [data, setData] = useState<ModsComparisonResult | null>(null);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState<string | null>(null);
  const [query, setQuery] = useState('');
  const [dbFilter, setDbFilter] = useState<DbFilter>('missing');
  const viewMode = useSyncExternalStore(
    subscribeViewMode,
    getViewModeSnapshot,
    getViewModeServerSnapshot
  );
  const [page, setPage] = useState(1);
  const [pageSize, setPageSize] = useState<number>(25);
  const [copiedId, setCopiedId] = useState<string | null>(null);

  // Multi-select & delete state
  const [selectedIds, setSelectedIds] = useState<Set<string>>(() => new Set());
  const [deleteTargets, setDeleteTargets] = useState<ComparedModItem[]>([]);
  const [deleting, setDeleting] = useState(false);
  const [deleteError, setDeleteError] = useState<string | null>(null);
  const [dirEditorOpen, setDirEditorOpen] = useState(false);

  // Hover preview slideshow state (5s per image)
  const [hoveredPreview, setHoveredPreview] = useState<{
    mod: ComparedModItem;
    x: number;
    y: number;
  } | null>(null);
  const [hoverSlideIndex, setHoverSlideIndex] = useState(0);

  const selectAllRef = useRef<HTMLInputElement | null>(null);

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
    setHoveredPreview(null);
    try {
      const result = await fetchMods();
      setData(result);
      setSelectedIds(new Set());
      setPage(1);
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

  useEffect(() => {
    if (deleteTargets.length === 0) return;
    function onKeyDown(event: KeyboardEvent) {
      if (event.key === 'Escape' && !deleting) {
        setDeleteTargets([]);
        setDeleteError(null);
      }
    }
    window.addEventListener('keydown', onKeyDown);
    return () => window.removeEventListener('keydown', onKeyDown);
  }, [deleteTargets.length, deleting]);

  const hoveredModId = hoveredPreview?.mod.id ?? null;
  const hoveredImageCount = hoveredPreview?.mod.info.previewImages.length ?? 0;

  useEffect(() => {
    if (!hoveredModId || hoveredImageCount <= 1) return;
    const timer = window.setInterval(() => {
      setHoverSlideIndex((prev) => (prev + 1) % hoveredImageCount);
    }, 5000);
    return () => window.clearInterval(timer);
  }, [hoveredModId, hoveredImageCount]);

  useEffect(() => {
    if (!hoveredModId) return;
    const clearHover = () => {
      setHoveredPreview(null);
      setHoverSlideIndex(0);
    };
    window.addEventListener('scroll', clearHover, true);
    return () => window.removeEventListener('scroll', clearHover, true);
  }, [hoveredModId]);

  const activeList = useMemo<ComparedModItem[]>(() => {
    if (!data) return [];
    if (dbFilter === 'missing') return data.missingMods;
    if (dbFilter === 'matched') return data.matchedMods;
    return [...data.missingMods, ...data.matchedMods].sort((a, b) => {
      const timeDiff = Date.parse(b.modifiedAt) - Date.parse(a.modifiedAt);
      if (timeDiff !== 0) return timeDiff;
      return a.fileName.localeCompare(b.fileName);
    });
  }, [data, dbFilter]);

  const filteredMods = useMemo<ComparedModItem[]>(() => {
    const term = query.trim().toLowerCase();
    if (!term) return activeList;
    return activeList.filter((mod) => {
      return (
        mod.fileName.toLowerCase().includes(term) ||
        mod.info.title.toLowerCase().includes(term) ||
        (mod.info.author?.toLowerCase().includes(term) ?? false) ||
        mod.expectedDownloadLink.toLowerCase().includes(term)
      );
    });
  }, [activeList, query]);

  const totalPages = Math.max(1, Math.ceil(filteredMods.length / pageSize));
  const safePage = Math.min(page, totalPages);

  const paginatedMods = useMemo<ComparedModItem[]>(() => {
    const start = (safePage - 1) * pageSize;
    return filteredMods.slice(start, start + pageSize);
  }, [filteredMods, safePage, pageSize]);

  const pageRange = useMemo(
    () => buildPageRange(safePage, totalPages),
    [safePage, totalPages]
  );

  const allPageSelected =
    paginatedMods.length > 0 &&
    paginatedMods.every((mod) => selectedIds.has(mod.id));
  const somePageSelected =
    paginatedMods.some((mod) => selectedIds.has(mod.id)) && !allPageSelected;

  useEffect(() => {
    if (selectAllRef.current) {
      selectAllRef.current.indeterminate = somePageSelected;
    }
  }, [somePageSelected]);

  const selectedMods = useMemo(() => {
    if (!data || selectedIds.size === 0) return [];
    const allById = new Map<string, ComparedModItem>();
    for (const m of data.missingMods) allById.set(m.id, m);
    for (const m of data.matchedMods) allById.set(m.id, m);
    const items: ComparedModItem[] = [];
    for (const id of selectedIds) {
      const found = allById.get(id);
      if (found) items.push(found);
    }
    return items;
  }, [data, selectedIds]);

  function handleChangeFilter(nextFilter: DbFilter) {
    setDbFilter(nextFilter);
    setSelectedIds(new Set());
    setPage(1);
    setHoveredPreview(null);
  }

  function handleChangeViewMode(nextMode: ViewMode) {
    setHoveredPreview(null);
    try {
      window.localStorage.setItem(VIEW_MODE_STORAGE_KEY, nextMode);
      window.dispatchEvent(new Event(VIEW_MODE_EVENT));
    } catch {
      // localStorage unavailable
    }
  }

  function handleToggleSelectOne(modId: string) {
    setSelectedIds((prev) => {
      const next = new Set(prev);
      if (next.has(modId)) {
        next.delete(modId);
      } else {
        next.add(modId);
      }
      return next;
    });
  }

  function handleToggleSelectPage() {
    setSelectedIds((prev) => {
      const next = new Set(prev);
      if (allPageSelected) {
        for (const mod of paginatedMods) {
          next.delete(mod.id);
        }
      } else {
        for (const mod of paginatedMods) {
          next.add(mod.id);
        }
      }
      return next;
    });
  }

  function handleSelectAllFiltered() {
    setSelectedIds((prev) => {
      const next = new Set(prev);
      for (const mod of filteredMods) {
        next.add(mod.id);
      }
      return next;
    });
  }

  function handleNameHover(event: MouseEvent<HTMLSpanElement>, mod: ComparedModItem) {
    if (mod.info.previewImages.length === 0) {
      if (hoveredPreview) {
        setHoveredPreview(null);
        setHoverSlideIndex(0);
      }
      return;
    }
    if (hoveredPreview?.mod.id !== mod.id) {
      setHoverSlideIndex(0);
    }
    setHoveredPreview({
      mod,
      x: event.clientX,
      y: event.clientY,
    });
  }

  async function handleCopy(mod: ComparedModItem) {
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

  async function handleConfirmDelete() {
    if (deleteTargets.length === 0) return;
    setDeleting(true);
    setDeleteError(null);

    try {
      const idsToDelete = deleteTargets.map((item) => item.id);
      const response = await fetch('/api/mods', {
        method: 'DELETE',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ ids: idsToDelete }),
      });

      const payload = (await response.json().catch(() => ({}))) as {
        deletedIds?: string[];
        error?: string;
      };

      if (!response.ok) {
        throw new Error(payload.error || `Delete failed (${response.status})`);
      }

      const deletedSet = new Set(payload.deletedIds ?? idsToDelete);
      setData((prev) => {
        if (!prev) return prev;
        const missingMods = prev.missingMods.filter((m) => !deletedSet.has(m.id));
        const matchedMods = prev.matchedMods.filter((m) => !deletedSet.has(m.id));
        return {
          ...prev,
          missingMods,
          matchedMods,
          missingCount: missingMods.length,
          matchedCount: matchedMods.length,
          totalLocalZips: missingMods.length + matchedMods.length,
        };
      });

      setSelectedIds((prev) => {
        const next = new Set(prev);
        for (const id of deletedSet) next.delete(id);
        return next;
      });
      setDeleteTargets([]);
    } catch (err) {
      setDeleteError(err instanceof Error ? err.message : 'Failed to delete local mods.');
    } finally {
      setDeleting(false);
    }
  }

  const filterLabel =
    dbFilter === 'missing' ? 'Not in DB' : dbFilter === 'matched' ? 'In DB' : 'All Local';

  const rangeStart = filteredMods.length === 0 ? 0 : (safePage - 1) * pageSize + 1;
  const rangeEnd = Math.min(safePage * pageSize, filteredMods.length);

  const previewPosition = useMemo(() => {
    if (!hoveredPreview || typeof window === 'undefined') {
      return { left: 24, top: 24 };
    }
    const cardWidth = 272;
    const cardHeight = 196;
    const left = Math.min(
      hoveredPreview.x + 20,
      Math.max(16, window.innerWidth - cardWidth - 16)
    );
    const top = Math.max(
      16,
      Math.min(hoveredPreview.y - cardHeight / 2, window.innerHeight - cardHeight - 16)
    );
    return { left, top };
  }, [hoveredPreview]);

  return (
    <div className="bg-[var(--md-sys-color-background)] text-[var(--md-sys-color-on-background)]">
      <div className="mx-auto flex w-full max-w-6xl flex-col gap-6 px-6 py-8">
        {/* Header */}
        <header className="flex flex-col gap-4 border-b border-[var(--md-sys-color-outline-variant)] pb-5 sm:flex-row sm:items-center sm:justify-between">
          <div className="flex min-w-0 flex-col gap-1.5">
            <div className="flex flex-wrap items-center gap-2.5">
              <h1 className="text-xl font-medium tracking-tight text-[var(--md-sys-color-on-surface)]">
                Local Mods &amp; Upload
              </h1>
              <span className="rounded-full bg-[var(--md-sys-color-secondary-container)] px-2.5 py-0.5 font-mono text-[11px] font-medium text-[var(--md-sys-color-on-secondary-container)]">
                {filterLabel}
              </span>
            </div>
            {data?.modsDir && (
              <button
                type="button"
                onClick={() => setDirEditorOpen(true)}
                title={`Change mods directory (${data.modsDir})`}
                className="group inline-flex max-w-full items-center gap-1.5 self-start rounded-full border border-[var(--md-sys-color-outline-variant)]/70 bg-[var(--md-sys-color-surface-container)] px-2.5 py-1 text-left font-mono text-[11px] text-[var(--md-sys-color-on-surface-variant)] transition-colors hover:border-[var(--md-sys-color-primary)]/60 hover:text-[var(--md-sys-color-on-surface)]"
              >
                <FolderCog className="h-3.5 w-3.5 shrink-0 text-[var(--md-sys-color-primary)]" />
                <span className="max-w-[260px] truncate sm:max-w-md">{data.modsDir}</span>
                <span className="text-[10px] text-[var(--md-sys-color-primary)] opacity-80 group-hover:opacity-100">
                  Change
                </span>
              </button>
            )}
          </div>

          <div className="flex flex-wrap items-center gap-2">
            <button
              type="button"
              onClick={() => setDirEditorOpen(true)}
              className="inline-flex min-h-[44px] sm:min-h-0 sm:h-9 items-center justify-center gap-2 rounded-full border border-[var(--md-sys-color-outline-variant)] bg-[var(--md-sys-color-surface-container)] px-4 text-sm font-medium text-[var(--md-sys-color-on-surface)] transition-all hover:bg-[var(--md-sys-color-surface-container-high)] focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[var(--md-sys-color-primary)]"
            >
              <FolderCog className="h-4 w-4 text-[var(--md-sys-color-primary)]" />
              <span>Mods Folder</span>
            </button>

            <button
              type="button"
              onClick={() => void handleRescan()}
              disabled={loading}
              className="inline-flex min-h-[44px] sm:min-h-0 sm:h-9 items-center justify-center gap-2 rounded-full bg-[var(--md-sys-color-primary)] px-5 text-sm font-medium text-[var(--md-sys-color-on-primary)] transition-all hover:brightness-105 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[var(--md-sys-color-primary)] disabled:cursor-not-allowed disabled:opacity-50"
            >
              {loading ? 'Scanning…' : 'Rescan'}
            </button>
          </div>
        </header>

        {/* Stats strip (also switches view) */}
        <section className="grid grid-cols-1 gap-3 sm:grid-cols-3">
          <button
            type="button"
            onClick={() => handleChangeFilter('missing')}
            className={`rounded-2xl border p-4 text-left transition-all ${dbFilter === 'missing'
              ? 'border-[var(--md-sys-color-primary)]/60 bg-[var(--md-sys-color-primary-container)]/35'
              : 'border-[var(--md-sys-color-outline-variant)]/70 bg-[var(--md-sys-color-surface-container)] hover:bg-[var(--md-sys-color-surface-container-high)]'
              }`}
          >
            <p className="text-xs font-medium text-[var(--md-sys-color-on-surface-variant)]">Not in DB</p>
            <p className="mt-1 font-mono text-2xl font-medium text-[var(--md-sys-color-on-surface)]">
              {data ? data.missingCount : '—'}
            </p>
          </button>
          <button
            type="button"
            onClick={() => handleChangeFilter('matched')}
            className={`rounded-2xl border p-4 text-left transition-all ${dbFilter === 'matched'
              ? 'border-[var(--md-sys-color-primary)]/60 bg-[var(--md-sys-color-primary-container)]/35'
              : 'border-[var(--md-sys-color-outline-variant)]/70 bg-[var(--md-sys-color-surface-container)] hover:bg-[var(--md-sys-color-surface-container-high)]'
              }`}
          >
            <p className="text-xs font-medium text-[var(--md-sys-color-on-surface-variant)]">In DB</p>
            <p className="mt-1 font-mono text-2xl font-medium text-[var(--md-sys-color-success)]">
              {data ? data.matchedCount : '—'}
            </p>
          </button>
          <button
            type="button"
            onClick={() => handleChangeFilter('all')}
            className={`rounded-2xl border p-4 text-left transition-all ${dbFilter === 'all'
              ? 'border-[var(--md-sys-color-primary)]/60 bg-[var(--md-sys-color-primary-container)]/35'
              : 'border-[var(--md-sys-color-outline-variant)]/70 bg-[var(--md-sys-color-surface-container)] hover:bg-[var(--md-sys-color-surface-container-high)]'
              }`}
          >
            <p className="text-xs font-medium text-[var(--md-sys-color-on-surface-variant)]">All Local .zip</p>
            <p className="mt-1 font-mono text-2xl font-medium text-[var(--md-sys-color-on-surface)]">
              {data ? data.totalLocalZips : '—'}
            </p>
          </button>
        </section>

        {/* Environment info + view toggle + search */}
        <section className="flex flex-col gap-3 sm:flex-row sm:items-center sm:justify-between">


          <div className="flex flex-wrap items-center gap-2">
            <div
              role="tablist"
              aria-label="Database status filter"
              className="inline-flex h-10 items-center rounded-full border border-[var(--md-sys-color-outline-variant)] bg-[var(--md-sys-color-surface-container)] p-1"
            >
              {(
                [
                  { id: 'missing', label: 'Not in DB' },
                  { id: 'matched', label: 'In DB' },
                  { id: 'all', label: 'Both' },
                ] as const
              ).map((tab) => {
                const selected = dbFilter === tab.id;
                return (
                  <button
                    key={tab.id}
                    type="button"
                    role="tab"
                    aria-selected={selected}
                    onClick={() => handleChangeFilter(tab.id)}
                    className={`relative rounded-full px-3 py-1 font-mono text-xs transition-colors ${selected
                      ? 'font-medium text-[var(--md-sys-color-on-secondary-container)]'
                      : 'text-[var(--md-sys-color-on-surface-variant)] hover:text-[var(--md-sys-color-on-surface)]'
                      }`}
                  >
                    {selected && (
                      <motion.span
                        layoutId="local-filter-pill"
                        transition={M3_PILL_SPRING}
                        className="absolute inset-0 rounded-full bg-[var(--md-sys-color-secondary-container)]"
                      />
                    )}
                    <span className="relative z-10">{tab.label}</span>
                  </button>
                );
              })}
            </div>

            <div
              role="group"
              aria-label="View mode"
              className="inline-flex h-10 items-center rounded-full border border-[var(--md-sys-color-outline-variant)] bg-[var(--md-sys-color-surface-container)] p-1"
            >
              <button
                type="button"
                aria-pressed={viewMode === 'list'}
                aria-label="List view"
                onClick={() => handleChangeViewMode('list')}
                className={`relative inline-flex items-center gap-1.5 rounded-full px-3 py-1 font-mono text-xs transition-colors ${viewMode === 'list'
                  ? 'font-medium text-[var(--md-sys-color-on-secondary-container)]'
                  : 'text-[var(--md-sys-color-on-surface-variant)] hover:text-[var(--md-sys-color-on-surface)]'
                  }`}
              >
                {viewMode === 'list' && (
                  <motion.span
                    layoutId="local-view-pill"
                    transition={M3_PILL_SPRING}
                    className="absolute inset-0 rounded-full bg-[var(--md-sys-color-secondary-container)]"
                  />
                )}
                <List className="relative z-10 h-3.5 w-3.5" />
              </button>
              <button
                type="button"
                aria-pressed={viewMode === 'card'}
                aria-label="Card view"
                onClick={() => handleChangeViewMode('card')}
                className={`relative inline-flex items-center gap-1.5 rounded-full px-3 py-1 font-mono text-xs transition-colors ${viewMode === 'card'
                  ? 'font-medium text-[var(--md-sys-color-on-secondary-container)]'
                  : 'text-[var(--md-sys-color-on-surface-variant)] hover:text-[var(--md-sys-color-on-surface)]'
                  }`}
              >
                {viewMode === 'card' && (
                  <motion.span
                    layoutId="local-view-pill"
                    transition={M3_PILL_SPRING}
                    className="absolute inset-0 rounded-full bg-[var(--md-sys-color-secondary-container)]"
                  />
                )}
                <LayoutGrid className="relative z-10 h-3.5 w-3.5" />
              </button>
            </div>


          </div>
          <input
            type="search"
            value={query}
            onChange={(event) => {
              setQuery(event.target.value);
              setSelectedIds(new Set());
              setPage(1);
              setHoveredPreview(null);
            }}
            placeholder="Filter mods…"
            aria-label="Filter mods"
            className="h-10 w-full rounded-full border border-[var(--md-sys-color-outline-variant)] bg-[var(--md-sys-color-surface-container)] px-4 text-sm text-[var(--md-sys-color-on-surface)] placeholder:text-[var(--md-sys-color-outline)] focus:border-[var(--md-sys-color-primary)] focus:outline-none sm:w-56"
          />
        </section>

        {/* Error state */}
        {error && (
          <div
            role="alert"
            className="rounded-2xl border border-[var(--md-sys-color-error)]/40 bg-[var(--md-sys-color-error-container)]/40 p-4 text-sm text-[var(--md-sys-color-on-error-container)]"
          >
            <p className="font-medium">Scan failed</p>
            <p className="mt-1 font-mono text-xs opacity-90">{error}</p>
          </div>
        )}

        {/* Missing folder notice */}
        {!loading && !error && data && !data.modsDirExists && (
          <div
            role="alert"
            className="flex flex-col gap-3 rounded-2xl border border-[var(--md-sys-color-warning)]/40 bg-[var(--md-sys-color-warning-container)]/40 p-4 text-sm text-[var(--md-sys-color-on-warning-container)] sm:flex-row sm:items-center sm:justify-between"
          >
            <div>
              <p className="font-medium">Local mods folder not found</p>
              <p className="mt-1 text-xs opacity-90">
                Configured folder does not exist:{' '}
                <code className="font-mono">{data.modsDir}</code>. Choose an existing mods folder or create it now.
              </p>
            </div>
            <button
              type="button"
              onClick={() => setDirEditorOpen(true)}
              className="inline-flex h-9 shrink-0 items-center gap-1.5 self-start rounded-full bg-[var(--md-sys-color-warning)] px-4 text-xs font-medium text-[#281800] transition-all hover:brightness-105 sm:self-center"
            >
              <FolderCog className="h-3.5 w-3.5" />
              <span>Configure Folder</span>
            </button>
          </div>
        )}

        {/* Results */}
        <section className="overflow-hidden rounded-3xl border border-[var(--md-sys-color-outline-variant)]/70 bg-[var(--md-sys-color-surface-container)]">
          {/* Selection toolbar */}
          <AnimatedPresenceBar show={!loading && Boolean(data?.modsDirExists) && filteredMods.length > 0}>
            <div className="flex flex-wrap items-center justify-between gap-3 border-b border-[var(--md-sys-color-outline-variant)]/60 bg-[var(--md-sys-color-surface-container-low)] px-5 py-3">
              <div className="flex items-center gap-3">
                <label className="inline-flex cursor-pointer items-center gap-2 text-xs text-[var(--md-sys-color-on-surface-variant)] select-none">
                  <input
                    ref={selectAllRef}
                    type="checkbox"
                    checked={allPageSelected}
                    onChange={handleToggleSelectPage}
                    className="h-4 w-4 rounded border-[var(--md-sys-color-outline)] bg-transparent accent-[var(--md-sys-color-primary)]"
                  />
                  <span>
                    {selectedIds.size > 0
                      ? `${selectedIds.size} selected`
                      : `Select page (${paginatedMods.length})`}
                  </span>
                </label>

                {selectedIds.size > 0 &&
                  filteredMods.length > paginatedMods.length &&
                  selectedIds.size < filteredMods.length && (
                    <button
                      type="button"
                      onClick={handleSelectAllFiltered}
                      className="font-mono text-[11px] text-[var(--md-sys-color-primary)] underline-offset-2 hover:underline"
                    >
                      Select all {filteredMods.length}
                    </button>
                  )}

                {selectedIds.size > 0 && (
                  <button
                    type="button"
                    onClick={() => setSelectedIds(new Set())}
                    className="font-mono text-[11px] text-[var(--md-sys-color-on-surface-variant)] hover:text-[var(--md-sys-color-on-surface)]"
                  >
                    Clear
                  </button>
                )}
              </div>

              {selectedMods.length > 0 && (
                <button
                  type="button"
                  onClick={() => {
                    setDeleteError(null);
                    setHoveredPreview(null);
                    setDeleteTargets(selectedMods);
                  }}
                  className="inline-flex items-center gap-1.5 rounded-full bg-[var(--md-sys-color-error-container)] px-3.5 py-1.5 font-mono text-xs font-medium text-[var(--md-sys-color-on-error-container)] transition-all hover:brightness-110"
                >
                  <Trash2 className="h-3.5 w-3.5" />
                  <span>Delete Selected ({selectedMods.length})</span>
                </button>
              )}
            </div>
          </AnimatedPresenceBar>

          <AnimatePresence mode="wait" initial={false}>
            {loading && !data ? (
              <motion.div
                key={`loading-${viewMode}`}
                initial={{ opacity: 0 }}
                animate={{ opacity: 1 }}
                exit={{ opacity: 0 }}
                transition={{ duration: 0.16 }}
              >
                {viewMode === 'card' ? (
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
                          <div className="h-3 w-full animate-pulse rounded-full bg-[var(--md-sys-color-surface-container-high)]" />
                        </div>
                      </div>
                    ))}
                  </div>
                ) : (
                  <div className="divide-y divide-[var(--md-sys-color-outline-variant)]/50">
                    {Array.from({ length: 4 }).map((_, index) => (
                      <div key={index} className="flex items-center justify-between px-5 py-4">
                        <div className="flex flex-col gap-2">
                          <div className="h-4 w-56 animate-pulse rounded-full bg-[var(--md-sys-color-surface-container-highest)]" />
                          <div className="h-3 w-80 animate-pulse rounded-full bg-[var(--md-sys-color-surface-container-high)]" />
                        </div>
                        <div className="h-6 w-20 animate-pulse rounded-full bg-[var(--md-sys-color-surface-container-highest)]" />
                      </div>
                    ))}
                  </div>
                )}
              </motion.div>
            ) : !data || !data.modsDirExists ? (
              <motion.div
                key="missing-dir"
                initial={{ opacity: 0 }}
                animate={{ opacity: 1 }}
                exit={{ opacity: 0 }}
                transition={{ duration: 0.18 }}
                className="px-6 py-12 text-center text-sm text-[var(--md-sys-color-on-surface-variant)]"
              >
                No mods to display.
              </motion.div>
            ) : filteredMods.length === 0 ? (
              <motion.div
                key={`empty-${dbFilter}`}
                initial={{ opacity: 0, y: 4 }}
                animate={{ opacity: 1, y: 0 }}
                exit={{ opacity: 0 }}
                transition={{ duration: 0.18, ease: M3_EMPHASIZED_EASE }}
                className="px-6 py-12 text-center"
              >
                <p className="text-sm font-medium text-[var(--md-sys-color-on-surface)]">
                  {activeList.length === 0
                    ? dbFilter === 'missing'
                      ? 'All local .zip mods are already in MongoDB'
                      : dbFilter === 'matched'
                        ? 'No local .zip mods matched in MongoDB'
                        : 'No local .zip mods found in mods folder'
                    : 'No mods match your filter'}
                </p>
                <p className="mt-1 text-xs text-[var(--md-sys-color-on-surface-variant)]">
                  {activeList.length === 0
                    ? `${data.matchedCount} of ${data.totalLocalZips} local archives matched.`
                    : 'Try clearing the search query.'}
                </p>
              </motion.div>
            ) : viewMode === 'card' ? (
              <motion.div
                key={`card-${dbFilter}-${safePage}`}
                initial={{ opacity: 0, y: 6 }}
                animate={{ opacity: 1, y: 0 }}
                exit={{ opacity: 0, y: -4 }}
                transition={{ duration: 0.2, ease: M3_EMPHASIZED_EASE }}
                className="grid grid-cols-1 gap-4 p-4 sm:grid-cols-2 lg:grid-cols-3"
              >
                {paginatedMods.map((mod) => {
                  const isSelected = selectedIds.has(mod.id);
                  const firstPreview = mod.info.previewImages[0];
                  return (
                    <article
                      key={mod.id}
                      className={`group flex flex-col overflow-hidden rounded-2xl border transition-all ${isSelected
                        ? 'border-[var(--md-sys-color-primary)] bg-[var(--md-sys-color-primary-container)]/25'
                        : 'border-[var(--md-sys-color-outline-variant)]/70 bg-[var(--md-sys-color-surface-container-low)] hover:border-[var(--md-sys-color-outline)] hover:bg-[var(--md-sys-color-surface-container-high)]/60'
                        }`}
                    >
                      <div className="relative aspect-video w-full overflow-hidden border-b border-[var(--md-sys-color-outline-variant)]/60 bg-[var(--md-sys-color-surface-container-lowest)]">
                        <Link
                          href={`/mods/${mod.id}`}
                          className="block h-full w-full focus:outline-none"
                        >
                          {firstPreview ? (
                            <Image
                              unoptimized
                              src={`/api/mods/${encodeURIComponent(mod.id)}/preview?entry=${encodeURIComponent(firstPreview)}`}
                              alt={mod.info.title || mod.fileName}
                              fill
                              className="object-cover transition-transform duration-300 group-hover:scale-[1.03]"
                            />
                          ) : (
                            <div className="flex h-full w-full flex-col items-center justify-center gap-1.5 text-[var(--md-sys-color-outline)]">
                              <ImageIcon className="h-6 w-6" />
                              <span className="font-mono text-[11px]">No preview</span>
                            </div>
                          )}
                        </Link>

                        <label className="absolute left-2.5 top-2.5 flex cursor-pointer items-center justify-center rounded-full border border-white/15 bg-black/70 p-1.5 backdrop-blur-md">
                          <input
                            type="checkbox"
                            checked={isSelected}
                            onChange={() => handleToggleSelectOne(mod.id)}
                            aria-label={`Select ${mod.fileName}`}
                            className="h-3.5 w-3.5 cursor-pointer rounded border-white/25 bg-black accent-[var(--md-sys-color-primary)]"
                          />
                        </label>

                        <div className="pointer-events-none absolute right-2.5 top-2.5 flex items-center gap-1.5">
                          {mod.info.previewImages.length > 1 && (
                            <span className="rounded-full bg-black/75 px-2 py-0.5 font-mono text-[12px] text-white backdrop-blur-md">
                              {mod.info.previewImages.length} imgs
                            </span>
                          )}
                          {mod.inDatabase ? (
                            <span className="rounded-full bg-[var(--md-sys-color-success-container)]/95 px-2.5 py-0.5 font-mono text-[12px] font-medium text-[var(--md-sys-color-on-success-container)] backdrop-blur-md">
                              In DB
                            </span>
                          ) : (
                            <span className="rounded-full bg-[var(--md-sys-color-warning-container)]/95 px-2.5 py-0.5 font-mono text-[12px] font-medium text-[var(--md-sys-color-on-warning-container)] backdrop-blur-md">
                              Not in DB
                            </span>
                          )}
                        </div>
                      </div>

                      <div className="flex flex-1 flex-col gap-2.5 p-4">
                        <Link
                          href={`/mods/${mod.id}`}
                          className="group/link block min-w-0 focus:outline-none"
                        >
                          <div className="flex items-start justify-between gap-2">
                            <h3 className="truncate text-[16px] font-medium text-[var(--md-sys-color-on-surface)] group-hover/link:underline">
                              {mod.info.title || mod.fileName}
                            </h3>
                            <span className="shrink-0 rounded-full bg-[var(--md-sys-color-surface-container-highest)] px-2 py-0.5 font-mono text-[10px] uppercase tracking-wider text-[var(--md-sys-color-on-surface-variant)]">
                              {mod.info.category}
                            </span>
                          </div>

                        </Link>



                        <div className="mt-auto flex items-center justify-between gap-2 border-t border-[var(--md-sys-color-outline-variant)]/50 pt-3">

                          <div className="flex shrink-0 items-center gap-1.5">
                            <Link
                              href={`/mods/${mod.id}`}
                              className="inline-flex min-h-[44px] sm:min-h-0 items-center rounded-full bg-[var(--md-sys-color-secondary-container)] px-3.5 py-1.5 font-mono text-[11px] font-medium text-[var(--md-sys-color-on-secondary-container)] transition-all hover:brightness-110 focus-visible:outline-none focus-visible:ring-2 gap-1 focus-visible:ring-[var(--md-sys-color-primary)]"
                            ><CornerDownRight className="h-3.5 w-3.5" />
                              <span>Details</span>
                            </Link>
                            <button
                              type="button"
                              onClick={() => {
                                setDeleteError(null);
                                setHoveredPreview(null);
                                setDeleteTargets([mod]);
                              }}
                              aria-label={`Delete ${mod.fileName} from local folder`}
                              title="Delete from local folder"
                              className="inline-flex min-h-[44px] sm:min-h-0 items-center gap-1 rounded-full bg-[var(--md-sys-color-error-container)]/60 px-3 py-1.5 font-mono text-[11px] text-[var(--md-sys-color-on-error-container)] transition-all hover:bg-[var(--md-sys-color-error-container)] focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[var(--md-sys-color-error)]"
                            >
                              <Trash2 className="h-3.5 w-3.5" />
                              <span>Delete</span>
                            </button>
                          </div>
                        </div>
                      </div>
                    </article>
                  );
                })}
              </motion.div>
            ) : (
              <motion.ul
                key={`list-${dbFilter}-${safePage}`}
                initial={{ opacity: 0, y: 6 }}
                animate={{ opacity: 1, y: 0 }}
                exit={{ opacity: 0, y: -4 }}
                transition={{ duration: 0.2, ease: M3_EMPHASIZED_EASE }}
                className="divide-y divide-[var(--md-sys-color-outline-variant)]/50"
              >
                {paginatedMods.map((mod) => {
                  const isSelected = selectedIds.has(mod.id);
                  return (
                    <li
                      key={mod.id}
                      className={`flex flex-col gap-3 px-5 py-4 transition-colors sm:flex-row sm:items-center sm:justify-between ${isSelected
                        ? 'bg-[var(--md-sys-color-primary-container)]/20'
                        : 'hover:bg-[var(--md-sys-color-surface-container-high)]/60'
                        }`}
                    >
                      <div className="flex min-w-0 flex-1 items-start gap-3">
                        <input
                          type="checkbox"
                          checked={isSelected}
                          onChange={() => handleToggleSelectOne(mod.id)}
                          aria-label={`Select ${mod.fileName}`}
                          className="mt-1 h-4 w-4 shrink-0 cursor-pointer rounded border-[var(--md-sys-color-outline)] bg-transparent accent-[var(--md-sys-color-primary)]"
                        />

                        <Link
                          href={`/mods/${mod.id}`}
                          tabIndex={-1}
                          aria-hidden="true"
                          className="relative hidden h-12 w-20 shrink-0 overflow-hidden rounded-xl border border-[var(--md-sys-color-outline-variant)]/60 bg-[var(--md-sys-color-surface-container-lowest)] sm:block"
                        >
                          {mod.info.previewImages[0] ? (
                            <Image
                              unoptimized
                              src={`/api/mods/${encodeURIComponent(mod.id)}/preview?entry=${encodeURIComponent(mod.info.previewImages[0])}`}
                              alt=""
                              fill
                              className="object-cover"
                            />
                          ) : (
                            <div className="flex h-full w-full items-center justify-center text-[var(--md-sys-color-outline)]">
                              <ImageIcon className="h-4 w-4" />
                            </div>
                          )}
                        </Link>

                        <div className="min-w-0 flex-1">
                          <Link
                            href={`/mods/${mod.id}`}
                            className="group block focus:outline-none"
                          >
                            <div className="flex flex-wrap items-center gap-2">
                              <span
                                onMouseEnter={(event) => handleNameHover(event, mod)}
                                onMouseMove={(event) => handleNameHover(event, mod)}
                                onMouseLeave={() => setHoveredPreview(null)}
                                className="truncate font-mono text-sm font-medium text-[var(--md-sys-color-on-surface)] group-hover:underline"
                              >
                                {mod.fileName}
                              </span>
                              <span className="rounded-full bg-[var(--md-sys-color-surface-container-highest)] px-2 py-0.5 font-mono text-[10px] uppercase tracking-wider text-[var(--md-sys-color-on-surface-variant)]">
                                {mod.info.category}
                              </span>
                              {mod.info.version && (
                                <span className="font-mono text-xs text-[var(--md-sys-color-outline)]">
                                  v{mod.info.version}
                                </span>
                              )}
                            </div>

                            <div className="mt-1 flex flex-wrap items-center gap-x-3 gap-y-1 text-xs text-[var(--md-sys-color-on-surface-variant)]">
                              {mod.info.title && (
                                <span
                                  onMouseEnter={(event) => handleNameHover(event, mod)}
                                  onMouseMove={(event) => handleNameHover(event, mod)}
                                  onMouseLeave={() => setHoveredPreview(null)}
                                  className="truncate text-[var(--md-sys-color-on-surface)]"
                                >
                                  {mod.info.title}
                                </span>
                              )}
                              {mod.info.author && (
                                <span className="text-[var(--md-sys-color-outline)]">
                                  by {mod.info.author}
                                </span>
                              )}
                            </div>
                          </Link>

                          <div className="mt-1.5 flex items-center gap-2">
                            <code className="truncate font-mono text-[11px] text-[var(--md-sys-color-outline)]">
                              {mod.expectedDownloadLink}
                            </code>
                            <button
                              type="button"
                              onClick={() => void handleCopy(mod)}
                              className="shrink-0 rounded-full border border-[var(--md-sys-color-outline-variant)] px-2.5 py-0.5 font-mono text-[10px] text-[var(--md-sys-color-on-surface-variant)] transition-colors hover:bg-white/[0.08] hover:text-[var(--md-sys-color-on-surface)]"
                            >
                              {copiedId === mod.id ? 'Copied' : 'Copy'}
                            </button>
                          </div>
                        </div>
                      </div>

                      <div className="flex shrink-0 items-center gap-4 pl-7 text-xs text-[var(--md-sys-color-on-surface-variant)] sm:flex-col sm:items-end sm:gap-1.5 sm:pl-0">
                        <div className="flex items-center gap-2">
                          {mod.inDatabase ? (
                            <span className="inline-flex items-center gap-1.5 rounded-full bg-[var(--md-sys-color-success-container)] px-2.5 py-0.5 font-mono text-[12px] font-medium text-[var(--md-sys-color-on-success-container)]">
                              In DB
                            </span>
                          ) : (
                            <span className="inline-flex items-center gap-1.5 rounded-full bg-[var(--md-sys-color-warning-container)] px-2.5 py-0.5 font-mono text-[12px] font-medium text-[var(--md-sys-color-on-warning-container)]">
                              Not in DB
                            </span>
                          )}
                          <Link
                            href={`/mods/${mod.id}`}
                            className="rounded-full bg-[var(--md-sys-color-secondary-container)] px-3 py-1 font-mono text-[12px] font-medium text-[var(--md-sys-color-on-secondary-container)] transition-all hover:brightness-110"
                          >
                            Details →
                          </Link>
                          <button
                            type="button"
                            onClick={() => {
                              setDeleteError(null);
                              setHoveredPreview(null);
                              setDeleteTargets([mod]);
                            }}
                            aria-label={`Delete ${mod.fileName} from local folder`}
                            title="Delete from local folder"
                            className="inline-flex items-center gap-1 rounded-full bg-[var(--md-sys-color-error-container)]/60 px-2.5 py-1 font-mono text-[12px] text-[var(--md-sys-color-on-error-container)] transition-all hover:bg-[var(--md-sys-color-error-container)]"
                          >
                            <Trash2 className="h-3 w-3" />
                            <span>Delete</span>
                          </button>
                        </div>
                        <span className="font-mono text-[11px] text-[var(--md-sys-color-outline)]">
                          {formatBytes(mod.sizeBytes)} • {formatDate(mod.modifiedAt)}
                        </span>
                      </div>
                    </li>
                  );
                })}
              </motion.ul>
            )}
          </AnimatePresence>

          {/* Pagination footer */}
          {!loading && data && data.modsDirExists && filteredMods.length > 0 && (
            <div className="flex flex-wrap items-center justify-between gap-3 border-t border-[var(--md-sys-color-outline-variant)]/60 bg-[var(--md-sys-color-surface-container-low)] px-5 py-3 text-xs text-[var(--md-sys-color-on-surface-variant)]">
              <div className="flex items-center gap-3">
                <span className="font-mono text-[11px] text-[var(--md-sys-color-on-surface-variant)]">
                  Showing {rangeStart}–{rangeEnd} of {filteredMods.length}
                </span>
                <label className="inline-flex items-center gap-1.5 text-[11px] text-[var(--md-sys-color-on-surface-variant)]">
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

      {/* Hover Preview Slideshow Card (5s per image) */}
      {hoveredPreview && hoveredPreview.mod.info.previewImages.length > 0 && (() => {
        const images = hoveredPreview.mod.info.previewImages;
        const activeIndex = hoverSlideIndex % images.length;
        const activeEntry = images[activeIndex];

        return (
          <div
            aria-hidden="true"
            style={{ left: previewPosition.left, top: previewPosition.top }}
            className="pointer-events-none fixed z-40 w-[272px] overflow-hidden rounded-2xl border border-[var(--md-sys-color-outline-variant)] bg-[var(--md-sys-color-surface-container-high)] shadow-2xl"
          >
            <div className="relative aspect-video w-full overflow-hidden bg-[var(--md-sys-color-surface-container-lowest)]">
              <AnimatePresence mode="wait">
                <motion.div
                  key={`${hoveredPreview.mod.id}-${activeEntry}`}
                  initial={{ opacity: 0 }}
                  animate={{ opacity: 1 }}
                  exit={{ opacity: 0 }}
                  transition={{ duration: 0.25 }}
                  className="absolute inset-0"
                >
                  <Image
                    unoptimized
                    src={`/api/mods/${encodeURIComponent(hoveredPreview.mod.id)}/preview?entry=${encodeURIComponent(activeEntry)}`}
                    alt={hoveredPreview.mod.fileName}
                    fill
                    className="object-cover"
                  />
                </motion.div>
              </AnimatePresence>

              {images.length > 1 && (
                <>
                  <span className="absolute right-2 top-2 rounded-full bg-black/75 px-2 py-0.5 font-mono text-[10px] text-white">
                    {activeIndex + 1} / {images.length}
                  </span>
                  <motion.div
                    key={`progress-${hoveredPreview.mod.id}-${activeIndex}`}
                    initial={{ scaleX: 0 }}
                    animate={{ scaleX: 1 }}
                    transition={{ duration: 5, ease: 'linear' }}
                    className="absolute inset-x-0 bottom-0 h-0.5 origin-left bg-[var(--md-sys-color-primary)]"
                  />
                </>
              )}
            </div>
            <div className="border-t border-[var(--md-sys-color-outline-variant)]/60 px-3.5 py-2.5">
              <p className="truncate text-xs font-medium text-[var(--md-sys-color-on-surface)]">
                {hoveredPreview.mod.info.title}
              </p>
              <p className="truncate font-mono text-[10px] text-[var(--md-sys-color-on-surface-variant)]">
                {hoveredPreview.mod.fileName}
              </p>
            </div>
          </div>
        );
      })()}

      {/* Mods Directory Config Editor Modal */}
      <ModsDirEditorModal
        open={dirEditorOpen}
        onClose={() => setDirEditorOpen(false)}
        onSaved={() => void handleRescan()}
      />

      {/* Confirm Local Delete Modal (Single or Multi) */}
      <AnimatedModal
        open={deleteTargets.length > 0}
        onClose={() => {
          setDeleteTargets([]);
          setDeleteError(null);
        }}
        disableClose={deleting}
        ariaLabel="Confirm local file deletion"
      >
        <h2 className="text-lg font-medium text-[var(--md-sys-color-on-surface)]">
          {deleteTargets.length === 1
            ? 'Delete local mod file?'
            : `Delete ${deleteTargets.length} local mod files?`}
        </h2>
        <p className="mt-2 text-sm leading-relaxed text-[var(--md-sys-color-on-surface-variant)]">
          {deleteTargets.length === 1 ? (
            <>
              This permanently removes{' '}
              <code className="font-mono text-[var(--md-sys-color-on-surface)]">
                {deleteTargets[0].fileName}
              </code>{' '}
              from <code className="font-mono text-[var(--md-sys-color-on-surface)]">{data?.modsDir}</code>.
              MongoDB records will not be modified.
            </>
          ) : (
            <>
              This permanently removes {deleteTargets.length} `.zip` files from{' '}
              <code className="font-mono text-[var(--md-sys-color-on-surface)]">{data?.modsDir}</code>.
              MongoDB records will not be modified.
            </>
          )}
        </p>

        {deleteTargets.length > 1 && (
          <ul className="mt-3 max-h-36 space-y-1 overflow-y-auto rounded-2xl border border-[var(--md-sys-color-outline-variant)] bg-[var(--md-sys-color-surface-container-lowest)] p-3 font-mono text-[11px] text-[var(--md-sys-color-on-surface)]">
            {deleteTargets.map((item) => (
              <li key={item.id} className="truncate">
                {item.fileName}
              </li>
            ))}
          </ul>
        )}

        {deleteError && (
          <p className="mt-3 font-mono text-xs text-[var(--md-sys-color-error)]">{deleteError}</p>
        )}

        <div className="mt-6 flex items-center justify-end gap-2">
          <button
            type="button"
            disabled={deleting}
            onClick={() => {
              setDeleteTargets([]);
              setDeleteError(null);
            }}
            className="h-9 rounded-full px-4 text-xs font-medium text-[var(--md-sys-color-primary)] transition-colors hover:bg-white/[0.08] disabled:opacity-50"
          >
            Cancel
          </button>
          <button
            type="button"
            disabled={deleting}
            onClick={() => void handleConfirmDelete()}
            className="h-9 rounded-full bg-[var(--md-sys-color-error-container)] px-5 text-xs font-medium text-[var(--md-sys-color-on-error-container)] transition-all hover:brightness-110 disabled:opacity-60"
          >
            {deleting
              ? 'Deleting…'
              : deleteTargets.length === 1
                ? 'Delete Local File'
                : `Delete ${deleteTargets.length} Files`}
          </button>
        </div>
      </AnimatedModal>
    </div>
  );
}
