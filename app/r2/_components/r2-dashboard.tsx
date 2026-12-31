'use client';

import { AnimatePresence } from 'framer-motion';
import {
  ExternalLink,
  HardDrive,
  Pencil,
  Trash2,
  UploadCloud,
} from 'lucide-react';
import {
  useCallback,
  useEffect,
  useMemo,
  useRef,
  useState,
  type DragEvent,
} from 'react';
import { UploadProgressCard } from '@/components/ui/progress-card';
import { formatBytes, formatDate } from '@/lib/format';
import type { R2ObjectSummary } from '@/lib/r2';

interface R2ObjectWithDb extends R2ObjectSummary {
  inDatabase: boolean;
}

interface R2ListApiResponse {
  bucketName: string;
  publicUrl: string;
  totalCount: number;
  totalSizeBytes: number;
  dbConnected?: boolean;
  dbError?: string | null;
  objects: R2ObjectWithDb[];
}

type R2DbFilter = 'all' | 'in_db' | 'orphan';
const PAGE_SIZE_OPTIONS = [25, 50, 100] as const;

export function R2Dashboard() {
  const [data, setData] = useState<R2ListApiResponse | null>(null);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState<string | null>(null);
  const [query, setQuery] = useState('');
  const [dbFilter, setDbFilter] = useState<R2DbFilter>('all');
  const [page, setPage] = useState(1);
  const [pageSize, setPageSize] = useState<number>(25);
  const [copiedKey, setCopiedKey] = useState<string | null>(null);

  // Multi-select & delete
  const [selectedKeys, setSelectedKeys] = useState<Set<string>>(() => new Set());
  const [deleteTargets, setDeleteTargets] = useState<string[]>([]);
  const [deleting, setDeleting] = useState(false);
  const [deleteError, setDeleteError] = useState<string | null>(null);

  // Rename modal
  const [renameTarget, setRenameTarget] = useState<string | null>(null);
  const [renameValue, setRenameValue] = useState('');
  const [renaming, setRenaming] = useState(false);
  const [renameError, setRenameError] = useState<string | null>(null);

  // Upload modal
  const [uploadOpen, setUploadOpen] = useState(false);
  const [uploadFile, setUploadFile] = useState<File | null>(null);
  const [uploadKey, setUploadKey] = useState('');
  const [uploading, setUploading] = useState(false);
  const [uploadProgress, setUploadProgress] = useState(0);
  const [uploadStatus, setUploadStatus] = useState<
    'uploading' | 'complete' | 'error' | null
  >(null);
  const [uploadError, setUploadError] = useState<string | null>(null);
  const [dropActive, setDropActive] = useState(false);

  const selectAllRef = useRef<HTMLInputElement | null>(null);
  const fileInputRef = useRef<HTMLInputElement | null>(null);
  const lastClickedKeyRef = useRef<string | null>(null);
  const shiftKeyRef = useRef(false);
  const uploadXhrRef = useRef<XMLHttpRequest | null>(null);

  const fetchObjects = useCallback(async (): Promise<R2ListApiResponse> => {
    const response = await fetch('/api/r2', { cache: 'no-store' });
    const payload = (await response.json()) as R2ListApiResponse | { error?: string };
    if (!response.ok) {
      const message =
        'error' in payload && typeof payload.error === 'string'
          ? payload.error
          : `Request failed with status ${response.status}`;
      throw new Error(message);
    }
    return payload as R2ListApiResponse;
  }, []);

  const handleRefresh = useCallback(async () => {
    setLoading(true);
    setError(null);
    try {
      const result = await fetchObjects();
      setData(result);
      setSelectedKeys(new Set());
      setPage(1);
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Unable to list R2 bucket.');
    } finally {
      setLoading(false);
    }
  }, [fetchObjects]);

  useEffect(() => {
    let active = true;
    fetchObjects()
      .then((result) => {
        if (!active) return;
        setData(result);
        setError(null);
      })
      .catch((err) => {
        if (!active) return;
        setError(err instanceof Error ? err.message : 'Unable to list R2 bucket.');
      })
      .finally(() => {
        if (!active) return;
        setLoading(false);
      });
    return () => {
      active = false;
    };
  }, [fetchObjects]);

  const inDbCount = useMemo(
    () => data?.objects.filter((obj) => obj.inDatabase).length ?? 0,
    [data]
  );
  const orphanCount = useMemo(
    () => data?.objects.filter((obj) => !obj.inDatabase).length ?? 0,
    [data]
  );

  const filteredObjects = useMemo(() => {
    if (!data) return [];
    const term = query.trim().toLowerCase();
    return data.objects.filter((obj) => {
      if (dbFilter === 'in_db' && !obj.inDatabase) return false;
      if (dbFilter === 'orphan' && obj.inDatabase) return false;
      if (!term) return true;
      return (
        obj.key.toLowerCase().includes(term) ||
        obj.publicUrl.toLowerCase().includes(term)
      );
    });
  }, [data, query, dbFilter]);

  const totalPages = Math.max(1, Math.ceil(filteredObjects.length / pageSize));
  const safePage = Math.min(page, totalPages);

  const paginatedObjects = useMemo(() => {
    const start = (safePage - 1) * pageSize;
    return filteredObjects.slice(start, start + pageSize);
  }, [filteredObjects, safePage, pageSize]);

  const allPageSelected =
    paginatedObjects.length > 0 &&
    paginatedObjects.every((obj) => selectedKeys.has(obj.key));
  const somePageSelected =
    paginatedObjects.some((obj) => selectedKeys.has(obj.key)) && !allPageSelected;

  useEffect(() => {
    if (selectAllRef.current) {
      selectAllRef.current.indeterminate = somePageSelected;
    }
  }, [somePageSelected]);

  function toggleOne(key: string) {
    const shiftKey = shiftKeyRef.current;
    shiftKeyRef.current = false;

    if (shiftKey && lastClickedKeyRef.current) {
      const anchorIdx = paginatedObjects.findIndex(
        (obj) => obj.key === lastClickedKeyRef.current
      );
      const targetIdx = paginatedObjects.findIndex((obj) => obj.key === key);
      if (anchorIdx >= 0 && targetIdx >= 0) {
        const start = Math.min(anchorIdx, targetIdx);
        const end = Math.max(anchorIdx, targetIdx);
        const shouldSelect = !selectedKeys.has(key);
        setSelectedKeys((prev) => {
          const next = new Set(prev);
          for (let i = start; i <= end; i += 1) {
            const k = paginatedObjects[i].key;
            if (shouldSelect) next.add(k);
            else next.delete(k);
          }
          return next;
        });
        lastClickedKeyRef.current = key;
        return;
      }
    }

    lastClickedKeyRef.current = key;
    setSelectedKeys((prev) => {
      const next = new Set(prev);
      if (next.has(key)) next.delete(key);
      else next.add(key);
      return next;
    });
  }

  function handleChangeDbFilter(nextFilter: R2DbFilter) {
    setDbFilter(nextFilter);
    setSelectedKeys(new Set());
    lastClickedKeyRef.current = null;
    setPage(1);
  }

  function selectAllFiltered() {
    setSelectedKeys((prev) => {
      const next = new Set(prev);
      for (const obj of filteredObjects) next.add(obj.key);
      return next;
    });
  }

  const selectedSizeBytes = useMemo(() => {
    if (!data || selectedKeys.size === 0) return 0;
    let total = 0;
    for (const obj of data.objects) {
      if (selectedKeys.has(obj.key)) total += obj.sizeBytes;
    }
    return total;
  }, [data, selectedKeys]);

  function togglePage() {
    setSelectedKeys((prev) => {
      const next = new Set(prev);
      if (allPageSelected) {
        for (const obj of paginatedObjects) next.delete(obj.key);
      } else {
        for (const obj of paginatedObjects) next.add(obj.key);
      }
      return next;
    });
  }

  async function handleCopyUrl(obj: R2ObjectWithDb) {
    try {
      await navigator.clipboard.writeText(obj.publicUrl);
      setCopiedKey(obj.key);
      window.setTimeout(() => {
        setCopiedKey((prev) => (prev === obj.key ? null : prev));
      }, 1500);
    } catch {
      // Clipboard unavailable
    }
  }

  async function handleConfirmDelete() {
    if (deleteTargets.length === 0) return;
    setDeleting(true);
    setDeleteError(null);

    try {
      const response = await fetch('/api/r2', {
        method: 'DELETE',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ keys: deleteTargets }),
      });
      const payload = (await response.json().catch(() => ({}))) as {
        deletedKeys?: string[];
        error?: string;
      };

      if (!response.ok) {
        throw new Error(payload.error || `Delete failed (${response.status})`);
      }

      const deletedSet = new Set(payload.deletedKeys ?? deleteTargets);
      setData((prev) => {
        if (!prev) return prev;
        const objects = prev.objects.filter((obj) => !deletedSet.has(obj.key));
        return {
          ...prev,
          objects,
          totalCount: objects.length,
          totalSizeBytes: objects.reduce((acc, item) => acc + item.sizeBytes, 0),
        };
      });
      setSelectedKeys((prev) => {
        const next = new Set(prev);
        for (const k of deletedSet) next.delete(k);
        return next;
      });
      setDeleteTargets([]);
    } catch (err) {
      setDeleteError(err instanceof Error ? err.message : 'Failed to delete from R2.');
    } finally {
      setDeleting(false);
    }
  }

  async function handleConfirmRename() {
    if (!renameTarget) return;
    const trimmed = renameValue.trim();
    if (!trimmed) {
      setRenameError('Enter a new key name.');
      return;
    }

    setRenaming(true);
    setRenameError(null);

    try {
      const response = await fetch('/api/r2', {
        method: 'PATCH',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ oldKey: renameTarget, newKey: trimmed }),
      });
      const payload = (await response.json().catch(() => ({}))) as {
        oldKey?: string;
        newKey?: string;
        publicUrl?: string;
        error?: string;
      };

      if (!response.ok || !payload.newKey || !payload.publicUrl) {
        throw new Error(payload.error || `Rename failed (${response.status})`);
      }

      const newKey = payload.newKey;
      const newPublicUrl = payload.publicUrl;
      setData((prev) => {
        if (!prev) return prev;
        return {
          ...prev,
          objects: prev.objects.map((obj) =>
            obj.key === renameTarget
              ? { ...obj, key: newKey, publicUrl: newPublicUrl }
              : obj
          ),
        };
      });
      setRenameTarget(null);
      setRenameValue('');
    } catch (err) {
      setRenameError(err instanceof Error ? err.message : 'Failed to rename R2 object.');
    } finally {
      setRenaming(false);
    }
  }

  useEffect(() => {
    function onKeyDown(event: KeyboardEvent) {
      if (event.key !== 'Escape') return;
      if (deleteTargets.length > 0 && !deleting) {
        setDeleteTargets([]);
        setDeleteError(null);
      } else if (renameTarget && !renaming) {
        setRenameTarget(null);
        setRenameError(null);
      } else if (uploadOpen && !uploading) {
        setUploadOpen(false);
        setUploadError(null);
      }
    }
    if (deleteTargets.length > 0 || renameTarget || uploadOpen) {
      window.addEventListener('keydown', onKeyDown);
      return () => window.removeEventListener('keydown', onKeyDown);
    }
  }, [deleteTargets.length, deleting, renameTarget, renaming, uploadOpen, uploading]);

  function handleSelectUploadFile(file: File | null) {
    if (!file) return;
    setUploadFile(file);
    setUploadKey(file.name);
    setUploadError(null);
    setUploadProgress(0);
    setUploadStatus(null);
  }

  function handleUploadDrop(event: DragEvent<HTMLDivElement>) {
    event.preventDefault();
    setDropActive(false);
    const file = event.dataTransfer.files?.[0];
    if (file) handleSelectUploadFile(file);
  }

  function handleCancelUpload() {
    uploadXhrRef.current?.abort();
    uploadXhrRef.current = null;
    setUploading(false);
    setUploadStatus(null);
    setUploadProgress(0);
  }

  async function handleConfirmUpload() {
    if (!uploadFile) {
      setUploadError('Choose a file to upload.');
      return;
    }

    setUploading(true);
    setUploadError(null);
    setUploadProgress(0);
    setUploadStatus('uploading');

    try {
      const formData = new FormData();
      formData.set('file', uploadFile);
      formData.set('key', uploadKey.trim() || uploadFile.name);

      await new Promise<void>((resolve, reject) => {
        const xhr = new XMLHttpRequest();
        uploadXhrRef.current = xhr;
        xhr.open('POST', '/api/r2');

        xhr.upload.onprogress = (evt) => {
          if (!evt.lengthComputable || evt.total <= 0) return;
          const pct = Math.min(95, Math.round((evt.loaded / evt.total) * 95));
          setUploadProgress(pct);
        };

        xhr.onload = () => {
          if (xhr.status >= 200 && xhr.status < 300) {
            setUploadProgress(100);
            setUploadStatus('complete');
            resolve();
            return;
          }
          try {
            const payload = JSON.parse(xhr.responseText || '{}') as { error?: string };
            reject(new Error(payload.error || `Upload failed (${xhr.status})`));
          } catch {
            reject(new Error(`Upload failed (${xhr.status})`));
          }
        };

        xhr.onerror = () => reject(new Error('Network error while uploading to R2.'));
        xhr.onabort = () => reject(new Error('Upload cancelled.'));
        xhr.send(formData);
      });

      setUploadOpen(false);
      setUploadFile(null);
      setUploadKey('');
      setUploadStatus(null);
      setUploadProgress(0);
      await handleRefresh();
    } catch (err) {
      if (err instanceof Error && err.message === 'Upload cancelled.') {
        setUploadStatus(null);
        setUploadProgress(0);
      } else {
        setUploadStatus('error');
        setUploadError(err instanceof Error ? err.message : 'Failed to upload to R2.');
      }
    } finally {
      uploadXhrRef.current = null;
      setUploading(false);
    }
  }

  const rangeStart = filteredObjects.length === 0 ? 0 : (safePage - 1) * pageSize + 1;
  const rangeEnd = Math.min(safePage * pageSize, filteredObjects.length);

  return (
    <div className="bg-[var(--md-sys-color-background)] text-[var(--md-sys-color-on-background)]">
      <div className="mx-auto flex w-full max-w-6xl flex-col gap-6 px-6 py-8">
        {/* Header */}
        <header className="flex flex-col gap-4 border-b border-[var(--md-sys-color-outline-variant)] pb-5 sm:flex-row sm:items-center sm:justify-between">
          <div className="flex flex-col gap-1">
            <div className="flex flex-wrap items-center gap-2.5">
              <HardDrive className="h-4 w-4 text-[var(--md-sys-color-tertiary)]" />
              <h1 className="text-xl font-medium tracking-tight text-[var(--md-sys-color-on-surface)]">
                Edit R2
              </h1>
              {data && (
                <span className="rounded-full bg-[var(--md-sys-color-tertiary-container)] px-3 py-0.5 font-mono text-[11px] font-medium text-[var(--md-sys-color-on-tertiary-container)]">
                  {data.bucketName}
                </span>
              )}
            </div>
            <p className="text-sm text-[var(--md-sys-color-on-surface-variant)]">
              Manage files in Cloudflare R2 and compare keys against MongoDB download links.
            </p>
          </div>

          <div className="flex flex-wrap items-center gap-2">
            <button
              type="button"
              onClick={() => {
                setUploadError(null);
                setUploadFile(null);
                setUploadKey('');
                setUploadProgress(0);
                setUploadStatus(null);
                setUploadOpen(true);
              }}
              className="inline-flex min-h-[44px] sm:min-h-0 sm:h-9 items-center gap-1.5 rounded-full bg-[var(--md-sys-color-secondary-container)] px-4 text-xs font-medium text-[var(--md-sys-color-on-secondary-container)] transition-all hover:brightness-110"
            >
              <UploadCloud className="h-3.5 w-3.5" />
              <span>Upload File</span>
            </button>
            <button
              type="button"
              onClick={() => void handleRefresh()}
              disabled={loading}
              className="inline-flex h-9 items-center rounded-full bg-[var(--md-sys-color-primary)] px-5 text-xs font-medium text-[var(--md-sys-color-on-primary)] transition-all hover:brightness-105 disabled:opacity-50"
            >
              {loading ? 'Loading…' : 'Refresh'}
            </button>
          </div>
        </header>

        {/* Stats */}
        <section className="grid grid-cols-2 gap-3 sm:grid-cols-4">
          <button
            type="button"
            onClick={() => handleChangeDbFilter('all')}
            className={`rounded-2xl border p-4 text-left transition-all ${dbFilter === 'all'
              ? 'border-[var(--md-sys-color-primary)]/60 bg-[var(--md-sys-color-primary-container)]/35'
              : 'border-[var(--md-sys-color-outline-variant)]/70 bg-[var(--md-sys-color-surface-container)] hover:bg-[var(--md-sys-color-surface-container-high)]'
              }`}
          >
            <p className="text-xs font-medium text-[var(--md-sys-color-on-surface-variant)]">Total Objects</p>
            <p className="mt-1 font-mono text-2xl font-medium text-[var(--md-sys-color-on-surface)]">
              {data ? data.totalCount : '—'}
            </p>
          </button>
          <button
            type="button"
            onClick={() => handleChangeDbFilter('in_db')}
            className={`rounded-2xl border p-4 text-left transition-all ${dbFilter === 'in_db'
              ? 'border-[var(--md-sys-color-primary)]/60 bg-[var(--md-sys-color-primary-container)]/35'
              : 'border-[var(--md-sys-color-outline-variant)]/70 bg-[var(--md-sys-color-surface-container)] hover:bg-[var(--md-sys-color-surface-container-high)]'
              }`}
          >
            <p className="text-xs font-medium text-[var(--md-sys-color-on-surface-variant)]">Referenced in DB</p>
            <p className="mt-1 font-mono text-2xl font-medium text-[var(--md-sys-color-success)]">
              {data ? inDbCount : '—'}
            </p>
          </button>
          <button
            type="button"
            onClick={() => handleChangeDbFilter('orphan')}
            className={`rounded-2xl border p-4 text-left transition-all ${dbFilter === 'orphan'
              ? 'border-[var(--md-sys-color-primary)]/60 bg-[var(--md-sys-color-primary-container)]/35'
              : 'border-[var(--md-sys-color-outline-variant)]/70 bg-[var(--md-sys-color-surface-container)] hover:bg-[var(--md-sys-color-surface-container-high)]'
              }`}
          >
            <p className="text-xs font-medium text-[var(--md-sys-color-on-surface-variant)]">Not in DB</p>
            <p className="mt-1 font-mono text-2xl font-medium text-[var(--md-sys-color-warning)]">
              {data ? orphanCount : '—'}
            </p>
          </button>
          <div className="rounded-2xl border border-[var(--md-sys-color-outline-variant)]/70 bg-[var(--md-sys-color-surface-container)] p-4">
            <p className="text-xs font-medium text-[var(--md-sys-color-on-surface-variant)]">Total Size</p>
            <p className="mt-1 font-mono text-2xl font-medium text-[var(--md-sys-color-on-surface)]">
              {data ? formatBytes(data.totalSizeBytes) : '—'}
            </p>
          </div>
        </section>

        {/* Search & filter bar */}
        <section className="flex flex-col gap-3 sm:flex-row sm:items-center sm:justify-between">
          <div className="text-xs text-[var(--md-sys-color-on-surface-variant)]">
            Public Base URL:{' '}
            <code className="font-mono text-[var(--md-sys-color-on-surface)]">
              {data?.publicUrl ?? 'Loading…'}
            </code>
          </div>

          <div className="flex flex-wrap items-center gap-2">
            <div
              role="tablist"
              aria-label="R2 database filter"
              className="inline-flex h-10 items-center rounded-full border border-[var(--md-sys-color-outline-variant)] bg-[var(--md-sys-color-surface-container)] p-1"
            >
              {(
                [
                  { id: 'all', label: 'All' },
                  { id: 'in_db', label: 'In DB' },
                  { id: 'orphan', label: 'Not in DB (in R2)' },
                ] as const
              ).map((tab) => (
                <button
                  key={tab.id}
                  type="button"
                  role="tab"
                  aria-selected={dbFilter === tab.id}
                  onClick={() => handleChangeDbFilter(tab.id)}
                  className={`rounded-full px-3 py-1 font-mono text-xs transition-colors ${dbFilter === tab.id
                    ? 'bg-[var(--md-sys-color-secondary-container)] text-[var(--md-sys-color-on-secondary-container)] font-medium'
                    : 'text-[var(--md-sys-color-on-surface-variant)] hover:text-[var(--md-sys-color-on-surface)]'
                    }`}
                >
                  {tab.label}
                </button>
              ))}
            </div>

            <input
              type="search"
              value={query}
              onChange={(event) => {
                setQuery(event.target.value);
                setSelectedKeys(new Set());
                lastClickedKeyRef.current = null;
                setPage(1);
              }}
              placeholder="Filter R2 keys…"
              aria-label="Filter R2 keys"
              className="h-10 w-full rounded-full border border-[var(--md-sys-color-outline-variant)] bg-[var(--md-sys-color-surface-container)] px-4 text-sm text-[var(--md-sys-color-on-surface)] placeholder:text-[var(--md-sys-color-outline)] focus:border-[var(--md-sys-color-primary)] focus:outline-none sm:w-64"
            />
          </div>
        </section>

        {data && data.dbConnected === false && (
          <div className="rounded-2xl border border-[var(--md-sys-color-warning)]/40 bg-[var(--md-sys-color-warning-container)]/40 p-4 text-sm text-[var(--md-sys-color-on-warning-container)]">
            <p className="font-medium">MongoDB comparison unavailable</p>
            <p className="mt-1 font-mono text-xs opacity-90">
              {data.dbError || 'Could not query MongoDB download links.'} All R2 objects are
              currently marked as Not in DB — verify MongoDB connection before bulk deleting.
            </p>
          </div>
        )}

        {error && (
          <div
            role="alert"
            className="rounded-2xl border border-[var(--md-sys-color-error)]/40 bg-[var(--md-sys-color-error-container)]/40 p-4 text-sm text-[var(--md-sys-color-on-error-container)]"
          >
            <p className="font-medium">R2 error</p>
            <p className="mt-1 font-mono text-xs opacity-90">{error}</p>
          </div>
        )}

        {/* Objects list */}
        <section className="overflow-hidden rounded-3xl border border-[var(--md-sys-color-outline-variant)]/70 bg-[var(--md-sys-color-surface-container)]">
          {!loading && filteredObjects.length > 0 && (
            <div className="flex flex-wrap items-center justify-between gap-3 border-b border-[var(--md-sys-color-outline-variant)]/60 bg-[var(--md-sys-color-surface-container-low)] px-5 py-3">
              <div className="flex items-center gap-3">
                <label className="inline-flex cursor-pointer items-center gap-2 text-xs text-[var(--md-sys-color-on-surface-variant)] select-none">
                  <input
                    ref={selectAllRef}
                    type="checkbox"
                    checked={allPageSelected}
                    onChange={togglePage}
                    className="h-4 w-4 rounded border-[var(--md-sys-color-outline)] bg-transparent accent-[var(--md-sys-color-primary)]"
                  />
                  <span>
                    {selectedKeys.size > 0
                      ? `${selectedKeys.size} selected (${formatBytes(selectedSizeBytes)})`
                      : `Select page (${paginatedObjects.length})`}
                  </span>
                </label>

                {filteredObjects.length > 0 &&
                  selectedKeys.size < filteredObjects.length && (
                    <button
                      type="button"
                      onClick={selectAllFiltered}
                      className="font-mono text-[11px] text-[var(--md-sys-color-primary)] underline-offset-2 hover:underline"
                    >
                      Select all {filteredObjects.length}
                    </button>
                  )}

                {selectedKeys.size > 0 && (
                  <button
                    type="button"
                    onClick={() => setSelectedKeys(new Set())}
                    className="font-mono text-[11px] text-[var(--md-sys-color-on-surface-variant)] hover:text-[var(--md-sys-color-on-surface)]"
                  >
                    Clear
                  </button>
                )}
              </div>

              {selectedKeys.size > 0 && (
                <button
                  type="button"
                  onClick={() => {
                    setDeleteError(null);
                    setDeleteTargets(Array.from(selectedKeys));
                  }}
                  className="inline-flex items-center gap-1.5 rounded-full bg-[var(--md-sys-color-error-container)] px-3.5 py-1.5 font-mono text-xs font-medium text-[var(--md-sys-color-on-error-container)] transition-all hover:brightness-110"
                >
                  <Trash2 className="h-3.5 w-3.5" />
                  <span>Delete Selected ({selectedKeys.size})</span>
                </button>
              )}
            </div>
          )}

          {loading && !data ? (
            <div className="divide-y divide-[var(--md-sys-color-outline-variant)]/50">
              {Array.from({ length: 5 }).map((_, index) => (
                <div key={index} className="flex items-center justify-between px-5 py-4">
                  <div className="h-4 w-64 animate-pulse rounded-full bg-[var(--md-sys-color-surface-container-highest)]" />
                  <div className="h-4 w-24 animate-pulse rounded-full bg-[var(--md-sys-color-surface-container-high)]" />
                </div>
              ))}
            </div>
          ) : filteredObjects.length === 0 ? (
            <div className="px-6 py-12 text-center text-sm text-[var(--md-sys-color-on-surface-variant)]">
              No R2 objects found.
            </div>
          ) : (
            <ul className="divide-y divide-[var(--md-sys-color-outline-variant)]/50">
              {paginatedObjects.map((obj) => {
                const isSelected = selectedKeys.has(obj.key);
                return (
                  <li
                    key={obj.key}
                    className={`flex flex-col gap-3 px-5 py-4 transition-colors sm:flex-row sm:items-center sm:justify-between ${isSelected
                      ? 'bg-[var(--md-sys-color-primary-container)]/20'
                      : 'hover:bg-[var(--md-sys-color-surface-container-high)]/60'
                      }`}
                  >
                    <div className="flex min-w-0 flex-1 items-start gap-3">
                      <input
                        type="checkbox"
                        checked={isSelected}
                        onMouseDown={(event) => {
                          shiftKeyRef.current = event.shiftKey;
                        }}
                        onChange={() => toggleOne(obj.key)}
                        aria-label={`Select ${obj.key}`}
                        className="mt-1 h-4 w-4 shrink-0 cursor-pointer rounded border-[var(--md-sys-color-outline)] bg-transparent accent-[var(--md-sys-color-primary)]"
                      />

                      <div className="min-w-0 flex-1">
                        <div className="flex flex-wrap items-center gap-2">
                          <span className="truncate font-mono text-sm font-medium text-[var(--md-sys-color-on-surface)]">
                            {obj.key}
                          </span>
                          {obj.inDatabase ? (
                            <span className="rounded-full bg-[var(--md-sys-color-success-container)] px-2.5 py-0.5 font-mono text-[10px] font-medium text-[var(--md-sys-color-on-success-container)]">
                              In DB
                            </span>
                          ) : (
                            <span className="rounded-full bg-[var(--md-sys-color-warning-container)] px-2.5 py-0.5 font-mono text-[10px] font-medium text-[var(--md-sys-color-on-warning-container)]">
                              Not in DB
                            </span>
                          )}
                        </div>
                        <div className="mt-1 flex items-center gap-2">
                          <code className="truncate font-mono text-[11px] text-[var(--md-sys-color-outline)]">
                            {obj.publicUrl}
                          </code>
                          <button
                            type="button"
                            onClick={() => void handleCopyUrl(obj)}
                            className="shrink-0 rounded-full border border-[var(--md-sys-color-outline-variant)] px-2.5 py-0.5 font-mono text-[10px] text-[var(--md-sys-color-on-surface-variant)] transition-colors hover:bg-white/[0.08] hover:text-[var(--md-sys-color-on-surface)]"
                          >
                            {copiedKey === obj.key ? 'Copied' : 'Copy'}
                          </button>
                        </div>
                      </div>
                    </div>

                    <div className="flex shrink-0 items-center justify-between gap-3 pl-7 sm:flex-col sm:items-end sm:gap-1.5 sm:pl-0">
                      <div className="flex items-center gap-1.5">
                        <a
                          href={obj.publicUrl}
                          target="_blank"
                          rel="noreferrer"
                          className="inline-flex min-h-[44px] sm:min-h-0 items-center gap-1 rounded-full border border-[var(--md-sys-color-outline-variant)] px-3 py-1 font-mono text-[11px] text-[var(--md-sys-color-on-surface-variant)] transition-colors hover:bg-white/[0.08] hover:text-[var(--md-sys-color-on-surface)]"
                        >
                          <ExternalLink className="h-3 w-3" />
                          <span>Open</span>
                        </a>
                        <button
                          type="button"
                          onClick={() => {
                            setRenameTarget(obj.key);
                            setRenameValue(obj.key);
                            setRenameError(null);
                          }}
                          className="inline-flex min-h-[44px] sm:min-h-0 items-center gap-1 rounded-full bg-[var(--md-sys-color-secondary-container)] px-3 py-1 font-mono text-[11px] font-medium text-[var(--md-sys-color-on-secondary-container)] transition-all hover:brightness-110"
                        >
                          <Pencil className="h-3 w-3" />
                          <span>Rename</span>
                        </button>
                        <button
                          type="button"
                          onClick={() => {
                            setDeleteError(null);
                            setDeleteTargets([obj.key]);
                          }}
                          className="inline-flex min-h-[44px] sm:min-h-0 items-center gap-1 rounded-full bg-[var(--md-sys-color-error-container)]/60 px-3 py-1 font-mono text-[11px] text-[var(--md-sys-color-on-error-container)] transition-all hover:bg-[var(--md-sys-color-error-container)]"
                        >
                          <Trash2 className="h-3 w-3" />
                          <span>Delete</span>
                        </button>
                      </div>
                      <span className="font-mono text-[11px] text-[var(--md-sys-color-outline)]">
                        {formatBytes(obj.sizeBytes)}
                        {obj.lastModified ? ` • ${formatDate(obj.lastModified)}` : ''}
                      </span>
                    </div>
                  </li>
                );
              })}
            </ul>
          )}

          {/* Pagination */}
          {!loading && filteredObjects.length > 0 && (
            <div className="flex flex-wrap items-center justify-between gap-3 border-t border-[var(--md-sys-color-outline-variant)]/60 bg-[var(--md-sys-color-surface-container-low)] px-5 py-3 text-xs text-[var(--md-sys-color-on-surface-variant)]">
              <div className="flex items-center gap-3">
                <span className="font-mono text-[11px]">
                  Showing {rangeStart}–{rangeEnd} of {filteredObjects.length}
                </span>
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
              </div>

              <div className="flex items-center gap-1.5">
                <button
                  type="button"
                  disabled={safePage <= 1}
                  onClick={() => setPage(Math.max(1, safePage - 1))}
                  className="h-8 rounded-full border border-[var(--md-sys-color-outline-variant)] bg-[var(--md-sys-color-surface-container-lowest)] px-3 font-mono text-[11px] text-[var(--md-sys-color-on-surface)] disabled:opacity-40"
                >
                  Prev
                </button>
                <span className="px-2 font-mono text-[11px] text-[var(--md-sys-color-on-surface-variant)]">
                  {safePage} / {totalPages}
                </span>
                <button
                  type="button"
                  disabled={safePage >= totalPages}
                  onClick={() => setPage(Math.min(totalPages, safePage + 1))}
                  className="h-8 rounded-full border border-[var(--md-sys-color-outline-variant)] bg-[var(--md-sys-color-surface-container-lowest)] px-3 font-mono text-[11px] text-[var(--md-sys-color-on-surface)] disabled:opacity-40"
                >
                  Next
                </button>
              </div>
            </div>
          )}
        </section>
      </div>

      {/* Upload Modal */}
      {uploadOpen && (
        <div
          role="dialog"
          aria-modal="true"
          aria-label="Upload file to R2"
          onClick={() => !uploading && setUploadOpen(false)}
          className="fixed inset-0 z-50 flex items-center justify-center bg-black/70 p-4 backdrop-blur-sm"
        >
          <div
            onClick={(event) => event.stopPropagation()}
            className="w-full max-w-md rounded-[28px] border border-[var(--md-sys-color-outline-variant)] bg-[var(--md-sys-color-surface-container-high)] p-6 shadow-2xl"
          >
            <h2 className="text-lg font-medium text-[var(--md-sys-color-on-surface)]">
              Upload file to R2
            </h2>
            <p className="mt-1 text-xs text-[var(--md-sys-color-on-surface-variant)]">
              Upload any archive or asset directly to{' '}
              <code className="font-mono text-[var(--md-sys-color-on-surface)]">{data?.bucketName}</code>.
            </p>

            <input
              ref={fileInputRef}
              type="file"
              className="hidden"
              onChange={(event) =>
                handleSelectUploadFile(event.target.files?.[0] ?? null)
              }
            />

            <div
              onDragOver={(event) => {
                event.preventDefault();
                setDropActive(true);
              }}
              onDragLeave={() => setDropActive(false)}
              onDrop={handleUploadDrop}
              onClick={() => fileInputRef.current?.click()}
              className={`mt-4 flex cursor-pointer flex-col items-center justify-center rounded-2xl border border-dashed px-4 py-8 text-center transition-colors ${dropActive
                ? 'border-[var(--md-sys-color-primary)] bg-[var(--md-sys-color-primary-container)]/25'
                : 'border-[var(--md-sys-color-outline-variant)] bg-[var(--md-sys-color-surface-container-lowest)] hover:border-[var(--md-sys-color-outline)]'
                }`}
            >
              <UploadCloud className="h-6 w-6 text-[var(--md-sys-color-primary)]" />
              <p className="mt-2 text-xs text-[var(--md-sys-color-on-surface)]">
                {uploadFile
                  ? `${uploadFile.name} (${formatBytes(uploadFile.size)})`
                  : 'Drop a file here or click to browse'}
              </p>
            </div>

            <label className="mt-4 flex flex-col gap-1.5">
              <span className="text-xs font-medium text-[var(--md-sys-color-on-surface-variant)]">
                Object Key
              </span>
              <input
                type="text"
                value={uploadKey}
                onChange={(event) => setUploadKey(event.target.value)}
                placeholder="example_mod.zip"
                className="h-10 rounded-xl border border-[var(--md-sys-color-outline-variant)] bg-[var(--md-sys-color-surface-container-lowest)] px-3.5 font-mono text-xs text-[var(--md-sys-color-on-surface)] focus:border-[var(--md-sys-color-primary)] focus:outline-none"
              />
            </label>

            <AnimatePresence>
              {uploadStatus !== null && uploadFile && (
                <UploadProgressCard
                  key="r2-modal-upload-progress"
                  fileName={uploadKey.trim() || uploadFile.name}
                  fileSize={uploadFile.size}
                  progress={uploadProgress}
                  status={uploadStatus}
                  onCancel={handleCancelUpload}
                  className="mt-4 max-w-none"
                />
              )}
            </AnimatePresence>

            {uploadError && (
              <p role="alert" className="mt-3 font-mono text-xs text-[var(--md-sys-color-error)]">
                {uploadError}
              </p>
            )}

            <div className="mt-6 flex items-center justify-end gap-2">
              <button
                type="button"
                disabled={uploading}
                onClick={() => setUploadOpen(false)}
                className="h-9 rounded-full px-4 text-xs font-medium text-[var(--md-sys-color-primary)] hover:bg-white/[0.08]"
              >
                Cancel
              </button>
              <button
                type="button"
                disabled={uploading || !uploadFile}
                onClick={() => void handleConfirmUpload()}
                className="h-9 rounded-full bg-[var(--md-sys-color-primary)] px-5 text-xs font-medium text-[var(--md-sys-color-on-primary)] disabled:opacity-40"
              >
                {uploading ? 'Uploading…' : 'Upload'}
              </button>
            </div>
          </div>
        </div>
      )}

      {/* Rename Modal */}
      {renameTarget && (
        <div
          role="dialog"
          aria-modal="true"
          aria-label="Rename R2 object"
          onClick={() => !renaming && setRenameTarget(null)}
          className="fixed inset-0 z-50 flex items-center justify-center bg-black/70 p-4 backdrop-blur-sm"
        >
          <div
            onClick={(event) => event.stopPropagation()}
            className="w-full max-w-md rounded-[28px] border border-[var(--md-sys-color-outline-variant)] bg-[var(--md-sys-color-surface-container-high)] p-6 shadow-2xl"
          >
            <h2 className="text-lg font-medium text-[var(--md-sys-color-on-surface)]">
              Rename R2 object
            </h2>
            <p className="mt-1 truncate font-mono text-xs text-[var(--md-sys-color-on-surface-variant)]">
              From: {renameTarget}
            </p>

            <input
              type="text"
              value={renameValue}
              onChange={(event) => setRenameValue(event.target.value)}
              className="mt-4 h-10 w-full rounded-xl border border-[var(--md-sys-color-outline-variant)] bg-[var(--md-sys-color-surface-container-lowest)] px-3.5 font-mono text-xs text-[var(--md-sys-color-on-surface)] focus:border-[var(--md-sys-color-primary)] focus:outline-none"
            />

            {renameError && (
              <p className="mt-3 font-mono text-xs text-[var(--md-sys-color-error)]">{renameError}</p>
            )}

            <div className="mt-6 flex items-center justify-end gap-2">
              <button
                type="button"
                disabled={renaming}
                onClick={() => setRenameTarget(null)}
                className="h-9 rounded-full px-4 text-xs font-medium text-[var(--md-sys-color-primary)] hover:bg-white/[0.08]"
              >
                Cancel
              </button>
              <button
                type="button"
                disabled={renaming}
                onClick={() => void handleConfirmRename()}
                className="h-9 rounded-full bg-[var(--md-sys-color-primary)] px-5 text-xs font-medium text-[var(--md-sys-color-on-primary)] disabled:opacity-40"
              >
                {renaming ? 'Renaming…' : 'Rename'}
              </button>
            </div>
          </div>
        </div>
      )}

      {/* Delete Modal */}
      {deleteTargets.length > 0 && (
        <div
          role="dialog"
          aria-modal="true"
          aria-label="Delete R2 objects"
          onClick={() => !deleting && setDeleteTargets([])}
          className="fixed inset-0 z-50 flex items-center justify-center bg-black/70 p-4 backdrop-blur-sm"
        >
          <div
            onClick={(event) => event.stopPropagation()}
            className="w-full max-w-md rounded-[28px] border border-[var(--md-sys-color-outline-variant)] bg-[var(--md-sys-color-surface-container-high)] p-6 shadow-2xl"
          >
            <h2 className="text-lg font-medium text-[var(--md-sys-color-on-surface)]">
              {deleteTargets.length === 1
                ? 'Delete object from R2?'
                : `Delete ${deleteTargets.length} objects from R2?`}
            </h2>
            <p className="mt-2 text-sm text-[var(--md-sys-color-on-surface-variant)]">
              {deleteTargets.length === 1 ? (
                <>
                  This permanently removes{' '}
                  <code className="font-mono text-[var(--md-sys-color-on-surface)]">
                    {deleteTargets[0]}
                  </code>{' '}
                  from Cloudflare R2.
                </>
              ) : (
                <>
                  This permanently removes {deleteTargets.length} selected files from
                  Cloudflare R2.
                </>
              )}
            </p>
            {deleteTargets.length > 1 && (
              <ul className="mt-3 max-h-40 space-y-1 overflow-y-auto rounded-2xl border border-[var(--md-sys-color-outline-variant)] bg-[var(--md-sys-color-surface-container-lowest)] p-3 font-mono text-[11px] text-[var(--md-sys-color-on-surface)]">
                {deleteTargets.map((key) => (
                  <li key={key} className="truncate">
                    {key}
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
                onClick={() => setDeleteTargets([])}
                className="h-9 rounded-full px-4 text-xs font-medium text-[var(--md-sys-color-primary)] hover:bg-white/[0.08]"
              >
                Cancel
              </button>
              <button
                type="button"
                disabled={deleting}
                onClick={() => void handleConfirmDelete()}
                className="h-9 rounded-full bg-[var(--md-sys-color-error-container)] px-5 text-xs font-medium text-[var(--md-sys-color-on-error-container)] hover:brightness-110 disabled:opacity-60"
              >
                {deleting ? 'Deleting…' : 'Delete from R2'}
              </button>
            </div>
          </div>
        </div>
      )}
    </div>
  );
}
