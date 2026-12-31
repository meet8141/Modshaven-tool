'use client';

import {
  ArrowDown,
  ArrowLeft,
  ArrowUp,
  Check,
  ExternalLink,
  Image as ImageIcon,
  Plus,
  Save,
  Trash2,
} from 'lucide-react';
import Link from 'next/link';
import { useRouter } from 'next/navigation';
import { use, useCallback, useEffect, useMemo, useState } from 'react';
import type { DbModRecord } from '@/lib/db/mods';
import type { ModFieldOptions } from '@/lib/db/options';
import { formatDate } from '@/lib/format';
import { DEFAULT_MOD_CATEGORIES } from '@/lib/mods/types';

interface DbModDetailResponse {
  mod: DbModRecord;
  options: ModFieldOptions;
}

const CUSTOM_OPTION_VALUE = '__custom__';

function slugifyName(value: string): string {
  return value
    .toLowerCase()
    .trim()
    .replace(/[^a-z0-9]+/g, '-')
    .replace(/^-+|-+$/g, '');
}

function mergeOptions(dbOptions: string[], initialValue: string): string[] {
  const seen = new Map<string, string>();
  for (const item of dbOptions) {
    const trimmed = item.trim();
    if (trimmed && !seen.has(trimmed.toLowerCase())) {
      seen.set(trimmed.toLowerCase(), trimmed);
    }
  }
  const initTrimmed = initialValue.trim();
  if (initTrimmed && !seen.has(initTrimmed.toLowerCase())) {
    seen.set(initTrimmed.toLowerCase(), initTrimmed);
  }
  return Array.from(seen.values());
}

export function DbModEditor({ params }: { params: Promise<{ id: string }> }) {
  const { id } = use(params);
  const router = useRouter();

  const [mod, setMod] = useState<DbModRecord | null>(null);
  const [options, setOptions] = useState<ModFieldOptions>({
    categories: [],
    brands: [],
  });
  const [loading, setLoading] = useState(true);
  const [loadError, setLoadError] = useState<string | null>(null);

  // Editable fields
  const [name, setName] = useState('');
  const [slug, setSlug] = useState('');
  const [author, setAuthor] = useState('');
  const [game, setGame] = useState('BeamNG.drive');
  const [modType, setModType] = useState('car');
  const [modTypeCustomMode, setModTypeCustomMode] = useState(false);
  const [brand, setBrand] = useState('Other');
  const [brandCustomMode, setBrandCustomMode] = useState(false);
  const [downloadsSize, setDownloadsSize] = useState('');
  const [downloads, setDownloads] = useState('0');
  const [description, setDescription] = useState('');
  const [tagsInput, setTagsInput] = useState('');
  const [modImage, setModImage] = useState('');
  const [images, setImages] = useState<string[]>([]);
  const [newImageUrl, setNewImageUrl] = useState('');
  const [downloadLink, setDownloadLink] = useState('');
  const [virustotalLink, setVirustotalLink] = useState('');
  const [adLink, setAdLink] = useState('');
  const [featured, setFeatured] = useState(false);
  const [adsMode, setAdsMode] = useState('1');

  // Save & delete state
  const [saving, setSaving] = useState(false);
  const [saveError, setSaveError] = useState<string | null>(null);
  const [saveSuccess, setSaveSuccess] = useState<string | null>(null);
  const [copiedField, setCopiedField] = useState<'download' | 'vt' | null>(null);
  const [deleteOpen, setDeleteOpen] = useState(false);
  const [deleting, setDeleting] = useState(false);
  const [deleteError, setDeleteError] = useState<string | null>(null);
  const [failedImages, setFailedImages] = useState<Set<string>>(() => new Set());

  const hydrateFromRecord = useCallback(
    (record: DbModRecord, fieldOptions: ModFieldOptions) => {
      setMod(record);
      setOptions(fieldOptions);
      setName(record.name);
      setSlug(record.slug);
      setAuthor(record.author);
      setGame(record.game || 'BeamNG.drive');
      setModType(record.mod_type || 'car');
      setModTypeCustomMode(false);
      setBrand(record.brand || 'Other');
      setBrandCustomMode(false);
      setDownloadsSize(record.downloads_size);
      setDownloads(String(record.downloads));
      setDescription(record.description);
      setTagsInput(record.tags.join(', '));
      setModImage(record.mod_image);
      setImages(record.images);
      setNewImageUrl('');
      setDownloadLink(record.download_link);
      setVirustotalLink(record.Virustotal_link);
      setAdLink(record.AD_link);
      setFeatured(record.featured);
      setAdsMode(String(record.ads_mode));
    },
    []
  );

  useEffect(() => {
    let active = true;
    fetch(`/api/db/mods/${encodeURIComponent(id)}`, { cache: 'no-store' })
      .then(async (response) => {
        const payload = (await response.json()) as
          | DbModDetailResponse
          | { error?: string };
        if (!response.ok) {
          throw new Error(
            'error' in payload && typeof payload.error === 'string'
              ? payload.error
              : `Request failed with status ${response.status}`
          );
        }
        return payload as DbModDetailResponse;
      })
      .then((payload) => {
        if (!active) return;
        hydrateFromRecord(payload.mod, payload.options);
        setLoadError(null);
      })
      .catch((err) => {
        if (!active) return;
        setLoadError(err instanceof Error ? err.message : 'Unable to load DB mod.');
      })
      .finally(() => {
        if (!active) return;
        setLoading(false);
      });

    return () => {
      active = false;
    };
  }, [id, hydrateFromRecord]);

  const categoryOptions = useMemo(
    () => mergeOptions([...DEFAULT_MOD_CATEGORIES, ...options.categories], modType),
    [options.categories, modType]
  );

  const brandOptions = useMemo(
    () => mergeOptions(options.brands, brand),
    [options.brands, brand]
  );

  const parsedTags = useMemo(
    () =>
      Array.from(
        new Set(
          tagsInput
            .split(',')
            .map((t) => t.trim())
            .filter(Boolean)
        )
      ),
    [tagsInput]
  );

  const isDirty = useMemo(() => {
    if (!mod) return false;
    return (
      name.trim() !== mod.name ||
      slug.trim() !== mod.slug ||
      author.trim() !== mod.author ||
      game.trim() !== mod.game ||
      modType.trim() !== mod.mod_type ||
      brand.trim() !== mod.brand ||
      downloadsSize.trim() !== mod.downloads_size ||
      Number(downloads || 0) !== mod.downloads ||
      description.trim() !== mod.description ||
      JSON.stringify(parsedTags) !== JSON.stringify(mod.tags) ||
      modImage.trim() !== mod.mod_image ||
      JSON.stringify(images.map((u) => u.trim()).filter(Boolean)) !==
        JSON.stringify(mod.images) ||
      downloadLink.trim() !== mod.download_link ||
      virustotalLink.trim() !== mod.Virustotal_link ||
      adLink.trim() !== mod.AD_link ||
      featured !== mod.featured ||
      Number(adsMode || 1) !== mod.ads_mode
    );
  }, [
    mod,
    name,
    slug,
    author,
    game,
    modType,
    brand,
    downloadsSize,
    downloads,
    description,
    parsedTags,
    modImage,
    images,
    downloadLink,
    virustotalLink,
    adLink,
    featured,
    adsMode,
  ]);

  useEffect(() => {
    if (!deleteOpen) return;
    function onKeyDown(event: KeyboardEvent) {
      if (event.key === 'Escape' && !deleting) {
        setDeleteOpen(false);
        setDeleteError(null);
      }
    }
    window.addEventListener('keydown', onKeyDown);
    return () => window.removeEventListener('keydown', onKeyDown);
  }, [deleteOpen, deleting]);

  useEffect(() => {
    if (!isDirty) return;
    function onBeforeUnload(event: BeforeUnloadEvent) {
      event.preventDefault();
      event.returnValue = '';
    }
    window.addEventListener('beforeunload', onBeforeUnload);
    return () => window.removeEventListener('beforeunload', onBeforeUnload);
  }, [isDirty]);

  function handleImageError(url: string) {
    setFailedImages((prev) => {
      if (prev.has(url)) return prev;
      const next = new Set(prev);
      next.add(url);
      return next;
    });
  }

  function validateClientFields(): string | null {
    const trimmedName = name.trim();
    if (trimmedName.length < 2) return 'Mod name must be at least 2 characters long.';
    if (trimmedName.length > 160) return 'Mod name cannot exceed 160 characters.';
    const trimmedSlug = slug.trim();
    if (!trimmedSlug || !/^[a-z0-9]+(?:-[a-z0-9]+)*$/i.test(trimmedSlug)) {
      return 'Slug may only contain letters, numbers, and hyphens.';
    }
    if (!author.trim()) return 'Author is required.';
    if (!modType.trim()) return 'Mod type / category is required.';
    if (!description.trim()) return 'Description is required.';
    const trimmedDownload = downloadLink.trim();
    try {
      const parsed = new URL(trimmedDownload);
      if (parsed.protocol !== 'http:' && parsed.protocol !== 'https:') {
        return 'Download link must be a valid HTTP or HTTPS URL.';
      }
    } catch {
      return 'Download link must be a valid HTTP or HTTPS URL.';
    }
    return null;
  }

  function handleAddGalleryImage() {
    const trimmed = newImageUrl.trim();
    if (!trimmed) return;
    setImages((prev) => [...prev, trimmed]);
    setNewImageUrl('');
  }

  function handleMoveGalleryImage(index: number, direction: -1 | 1) {
    const target = index + direction;
    if (target < 0 || target >= images.length) return;
    setImages((prev) => {
      const next = [...prev];
      const [item] = next.splice(index, 1);
      next.splice(target, 0, item);
      return next;
    });
  }

  function handleRemoveGalleryImage(index: number) {
    setImages((prev) => prev.filter((_, idx) => idx !== index));
  }

  async function handleSave() {
    if (!mod) return;
    const clientError = validateClientFields();
    if (clientError) {
      setSaveError(clientError);
      setSaveSuccess(null);
      return;
    }
    setSaving(true);
    setSaveError(null);
    setSaveSuccess(null);

    try {
      const response = await fetch(`/api/db/mods/${encodeURIComponent(mod.id)}`, {
        method: 'PATCH',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          name,
          slug,
          author,
          game,
          mod_type: modType,
          brand,
          downloads_size: downloadsSize,
          downloads: Number(downloads || 0),
          description,
          tags: parsedTags,
          mod_image: modImage,
          images: images.map((item) => item.trim()).filter(Boolean),
          download_link: downloadLink,
          Virustotal_link: virustotalLink,
          AD_link: adLink,
          featured,
          ads_mode: Number(adsMode || 1),
        }),
      });

      const payload = (await response.json()) as {
        mod?: DbModRecord;
        error?: string;
      };

      if (!response.ok || !payload.mod) {
        throw new Error(payload.error || `Save failed (${response.status})`);
      }

      hydrateFromRecord(payload.mod, options);
      setSaveSuccess('Saved changes to MongoDB.');
    } catch (err) {
      setSaveError(err instanceof Error ? err.message : 'Failed to save DB mod.');
    } finally {
      setSaving(false);
    }
  }

  async function handleConfirmDelete() {
    if (!mod) return;
    setDeleting(true);
    setDeleteError(null);

    try {
      const response = await fetch(`/api/db/mods/${encodeURIComponent(mod.id)}`, {
        method: 'DELETE',
      });
      const payload = (await response.json().catch(() => ({}))) as { error?: string };
      if (!response.ok) {
        throw new Error(payload.error || `Delete failed (${response.status})`);
      }
      router.push('/db');
      router.refresh();
    } catch (err) {
      setDeleteError(err instanceof Error ? err.message : 'Failed to delete mod.');
      setDeleting(false);
    }
  }

  async function handleCopyValue(value: string, field: 'download' | 'vt') {
    if (!value) return;
    try {
      await navigator.clipboard.writeText(value);
      setCopiedField(field);
      window.setTimeout(() => {
        setCopiedField((prev) => (prev === field ? null : prev));
      }, 1500);
    } catch {
      // Clipboard unavailable
    }
  }

  return (
    <div className="bg-[var(--md-sys-color-background)] text-[var(--md-sys-color-on-background)]">
      <div className="mx-auto flex w-full max-w-6xl flex-col gap-6 px-6 py-8">
        {/* Top bar */}
        <header className="flex flex-wrap items-center justify-between gap-3 border-b border-[var(--md-sys-color-outline-variant)] pb-5">
          <div className="flex min-w-0 items-center gap-3">
            <Link
              href="/db"
              className="inline-flex h-9 items-center gap-1.5 rounded-full px-3 text-sm text-[var(--md-sys-color-on-surface-variant)] transition-colors hover:bg-white/[0.08] hover:text-[var(--md-sys-color-on-surface)]"
            >
              <ArrowLeft className="h-4 w-4" />
              <span>DB Mods</span>
            </Link>
            {mod && (
              <>
                <span className="text-[var(--md-sys-color-outline)]">/</span>
                <span className="truncate text-sm font-medium text-[var(--md-sys-color-on-surface)]">
                  {mod.name}
                </span>
                <code className="hidden rounded-full bg-[var(--md-sys-color-surface-container-highest)] px-2.5 py-0.5 font-mono text-[11px] text-[var(--md-sys-color-on-surface-variant)] sm:inline">
                  {mod.id}
                </code>
              </>
            )}
          </div>

          {mod && (
            <div className="flex flex-wrap items-center gap-2">
              {mod.slug && (
                <a
                  href={`https://www.modshaven.com/mods/${encodeURIComponent(mod.slug)}`}
                  target="_blank"
                  rel="noreferrer"
                  className="inline-flex h-9 items-center gap-1.5 rounded-full border border-[var(--md-sys-color-outline-variant)] bg-[var(--md-sys-color-surface-container)] px-4 font-mono text-xs text-[var(--md-sys-color-on-surface-variant)] transition-colors hover:bg-[var(--md-sys-color-surface-container-high)] hover:text-[var(--md-sys-color-on-surface)]"
                >
                  <span>View on Site</span>
                  <ExternalLink className="h-3 w-3" />
                </a>
              )}
              <button
                type="button"
                onClick={() => {
                  setDeleteError(null);
                  setDeleteOpen(true);
                }}
                className="inline-flex h-9 items-center gap-1.5 rounded-full bg-[var(--md-sys-color-error-container)]/70 px-4 font-mono text-xs font-medium text-[var(--md-sys-color-on-error-container)] transition-all hover:bg-[var(--md-sys-color-error-container)]"
              >
                <Trash2 className="h-3.5 w-3.5" />
                <span>Delete from DB</span>
              </button>
              <button
                type="button"
                onClick={() => void handleSave()}
                disabled={saving || !isDirty}
                className="inline-flex h-9 items-center gap-1.5 rounded-full bg-[var(--md-sys-color-primary)] px-5 text-xs font-medium text-[var(--md-sys-color-on-primary)] transition-all hover:brightness-105 disabled:cursor-not-allowed disabled:opacity-40"
              >
                <Save className="h-3.5 w-3.5" />
                <span>{saving ? 'Saving…' : 'Save Changes'}</span>
              </button>
            </div>
          )}
        </header>

        {saveError && (
          <div
            role="alert"
            className="rounded-2xl border border-[var(--md-sys-color-error)]/40 bg-[var(--md-sys-color-error-container)]/40 px-4 py-3 font-mono text-xs text-[var(--md-sys-color-on-error-container)]"
          >
            {saveError}
          </div>
        )}

        {saveSuccess && (
          <div
            role="status"
            aria-live="polite"
            className="flex items-center gap-2 rounded-2xl border border-[var(--md-sys-color-success)]/40 bg-[var(--md-sys-color-success-container)]/40 px-4 py-3 font-mono text-xs text-[var(--md-sys-color-on-success-container)]"
          >
            <Check className="h-4 w-4 shrink-0" />
            <span>{saveSuccess}</span>
          </div>
        )}

        {loading ? (
          <div className="grid grid-cols-1 gap-6 lg:grid-cols-2">
            <div className="h-96 animate-pulse rounded-3xl border border-[var(--md-sys-color-outline-variant)]/60 bg-[var(--md-sys-color-surface-container)]" />
            <div className="h-96 animate-pulse rounded-3xl border border-[var(--md-sys-color-outline-variant)]/60 bg-[var(--md-sys-color-surface-container)]" />
          </div>
        ) : loadError ? (
          <div className="rounded-2xl border border-[var(--md-sys-color-error)]/40 bg-[var(--md-sys-color-error-container)]/40 p-5 text-sm text-[var(--md-sys-color-on-error-container)]">
            <p className="font-medium">Unable to load DB mod</p>
            <p className="mt-1 font-mono text-xs opacity-90">{loadError}</p>
          </div>
        ) : mod ? (
          <div className="grid grid-cols-1 items-start gap-6 lg:grid-cols-[1fr_1.15fr]">
            {/* Left column: Images & Links */}
            <div className="flex flex-col gap-6">
              {/* Primary Image */}
              <section className="rounded-3xl border border-[var(--md-sys-color-outline-variant)]/70 bg-[var(--md-sys-color-surface-container)] p-6">
                <h2 className="text-base font-medium text-[var(--md-sys-color-on-surface)]">
                  Primary Image
                </h2>
                <p className="mt-0.5 text-xs text-[var(--md-sys-color-on-surface-variant)]">
                  Main cover image URL stored in <code className="font-mono">mod_image</code>.
                </p>

                <div className="mt-4 overflow-hidden rounded-2xl border border-[var(--md-sys-color-outline-variant)]/70 bg-[var(--md-sys-color-surface-container-lowest)]">
                  <div className="relative aspect-video w-full bg-black">
                    {modImage.trim() && !failedImages.has(modImage.trim()) ? (
                      // eslint-disable-next-line @next/next/no-img-element
                      <img
                        src={modImage.trim()}
                        alt={name || 'Primary mod image'}
                        onError={() => handleImageError(modImage.trim())}
                        className="h-full w-full object-cover"
                      />
                    ) : (
                      <div className="flex h-full w-full flex-col items-center justify-center gap-1.5 text-[var(--md-sys-color-outline)]">
                        <ImageIcon className="h-6 w-6" />
                        <span className="font-mono text-xs">
                          {modImage.trim() ? 'Image unavailable' : 'No primary image URL'}
                        </span>
                      </div>
                    )}
                  </div>
                  <div className="border-t border-[var(--md-sys-color-outline-variant)]/60 p-3">
                    <input
                      type="url"
                      value={modImage}
                      onChange={(event) => setModImage(event.target.value)}
                      placeholder="https://image.modshaven.com/mods/..."
                      className="h-10 w-full rounded-xl border border-[var(--md-sys-color-outline-variant)] bg-[var(--md-sys-color-surface-container-low)] px-3.5 font-mono text-xs text-[var(--md-sys-color-on-surface)] placeholder:text-[var(--md-sys-color-outline)] focus:border-[var(--md-sys-color-primary)] focus:outline-none"
                    />
                  </div>
                </div>
              </section>

              {/* Gallery Images */}
              <section className="rounded-3xl border border-[var(--md-sys-color-outline-variant)]/70 bg-[var(--md-sys-color-surface-container)] p-6">
                <div className="flex items-center justify-between gap-2">
                  <div>
                    <h2 className="text-base font-medium text-[var(--md-sys-color-on-surface)]">
                      Gallery Images ({images.length})
                    </h2>
                    <p className="mt-0.5 text-xs text-[var(--md-sys-color-on-surface-variant)]">
                      Image URLs stored in <code className="font-mono">images</code>.
                    </p>
                  </div>
                </div>

                <div className="mt-4 flex gap-2">
                  <input
                    type="url"
                    value={newImageUrl}
                    onChange={(event) => setNewImageUrl(event.target.value)}
                    onKeyDown={(event) => {
                      if (event.key === 'Enter') {
                        event.preventDefault();
                        handleAddGalleryImage();
                      }
                    }}
                    placeholder="Add image URL (https://...)"
                    className="h-10 flex-1 rounded-xl border border-[var(--md-sys-color-outline-variant)] bg-[var(--md-sys-color-surface-container-lowest)] px-3.5 font-mono text-xs text-[var(--md-sys-color-on-surface)] placeholder:text-[var(--md-sys-color-outline)] focus:border-[var(--md-sys-color-primary)] focus:outline-none"
                  />
                  <button
                    type="button"
                    onClick={handleAddGalleryImage}
                    className="inline-flex h-10 items-center gap-1.5 rounded-full bg-[var(--md-sys-color-secondary-container)] px-4 text-xs font-medium text-[var(--md-sys-color-on-secondary-container)] transition-all hover:brightness-110"
                  >
                    <Plus className="h-3.5 w-3.5" />
                    <span>Add</span>
                  </button>
                </div>

                {images.length === 0 ? (
                  <p className="mt-4 rounded-2xl border border-dashed border-[var(--md-sys-color-outline-variant)] py-6 text-center font-mono text-xs text-[var(--md-sys-color-on-surface-variant)]">
                    No gallery images
                  </p>
                ) : (
                  <ul className="mt-4 space-y-2.5">
                    {images.map((url, idx) => (
                      <li
                        key={`${idx}-${url}`}
                        className="flex items-center gap-3 rounded-2xl border border-[var(--md-sys-color-outline-variant)]/60 bg-[var(--md-sys-color-surface-container-low)] p-2.5"
                      >
                        <div className="h-12 w-20 shrink-0 overflow-hidden rounded-xl border border-[var(--md-sys-color-outline-variant)]/50 bg-[var(--md-sys-color-surface-container-lowest)]">
                          {url.trim() && !failedImages.has(url.trim()) ? (
                            // eslint-disable-next-line @next/next/no-img-element
                            <img
                              src={url.trim()}
                              alt={`Gallery ${idx + 1}`}
                              onError={() => handleImageError(url.trim())}
                              className="h-full w-full object-cover"
                            />
                          ) : (
                            <div className="flex h-full w-full items-center justify-center text-[var(--md-sys-color-outline)]">
                              <ImageIcon className="h-4 w-4" />
                            </div>
                          )}
                        </div>

                        <input
                          type="url"
                          value={url}
                          onChange={(event) => {
                            const val = event.target.value;
                            setImages((prev) =>
                              prev.map((item, i) => (i === idx ? val : item))
                            );
                          }}
                          className="h-9 min-w-0 flex-1 rounded-xl border border-[var(--md-sys-color-outline-variant)] bg-[var(--md-sys-color-surface-container-lowest)] px-3 font-mono text-[11px] text-[var(--md-sys-color-on-surface)] focus:border-[var(--md-sys-color-primary)] focus:outline-none"
                        />

                        <div className="flex shrink-0 items-center gap-1">
                          <button
                            type="button"
                            onClick={() => setModImage(url)}
                            title="Set as Primary Image"
                            className="h-8 rounded-full border border-[var(--md-sys-color-outline-variant)] px-2.5 font-mono text-[10px] text-[var(--md-sys-color-on-surface-variant)] transition-colors hover:bg-white/[0.08] hover:text-[var(--md-sys-color-on-surface)]"
                          >
                            Primary
                          </button>
                          <button
                            type="button"
                            onClick={() => handleMoveGalleryImage(idx, -1)}
                            disabled={idx === 0}
                            title="Move up"
                            className="flex h-8 w-8 items-center justify-center rounded-full border border-[var(--md-sys-color-outline-variant)] text-[var(--md-sys-color-on-surface-variant)] hover:bg-white/[0.08] disabled:opacity-30"
                          >
                            <ArrowUp className="h-3 w-3" />
                          </button>
                          <button
                            type="button"
                            onClick={() => handleMoveGalleryImage(idx, 1)}
                            disabled={idx === images.length - 1}
                            title="Move down"
                            className="flex h-8 w-8 items-center justify-center rounded-full border border-[var(--md-sys-color-outline-variant)] text-[var(--md-sys-color-on-surface-variant)] hover:bg-white/[0.08] disabled:opacity-30"
                          >
                            <ArrowDown className="h-3 w-3" />
                          </button>
                          <button
                            type="button"
                            onClick={() => handleRemoveGalleryImage(idx)}
                            title="Remove image"
                            className="flex h-8 w-8 items-center justify-center rounded-full bg-[var(--md-sys-color-error-container)]/60 text-[var(--md-sys-color-on-error-container)] hover:bg-[var(--md-sys-color-error-container)]"
                          >
                            <Trash2 className="h-3 w-3" />
                          </button>
                        </div>
                      </li>
                    ))}
                  </ul>
                )}
              </section>

              {/* Links & Flags */}
              <section className="rounded-3xl border border-[var(--md-sys-color-outline-variant)]/70 bg-[var(--md-sys-color-surface-container)] p-6">
                <h2 className="text-base font-medium text-[var(--md-sys-color-on-surface)]">
                  Links & Flags
                </h2>

                <div className="mt-4 flex flex-col gap-4">
                  <div className="flex flex-col gap-1.5">
                    <label
                      htmlFor="db-download-link"
                      className="text-xs font-medium text-[var(--md-sys-color-on-surface-variant)]"
                    >
                      Download Link
                    </label>
                    <div className="flex gap-2">
                      <input
                        id="db-download-link"
                        type="url"
                        value={downloadLink}
                        onChange={(event) => setDownloadLink(event.target.value)}
                        className="h-10 flex-1 rounded-xl border border-[var(--md-sys-color-outline-variant)] bg-[var(--md-sys-color-surface-container-lowest)] px-3.5 font-mono text-xs text-[var(--md-sys-color-on-surface)] focus:border-[var(--md-sys-color-primary)] focus:outline-none"
                      />
                      <button
                        type="button"
                        onClick={() => void handleCopyValue(downloadLink, 'download')}
                        disabled={!downloadLink}
                        className="h-10 rounded-full border border-[var(--md-sys-color-outline-variant)] bg-[var(--md-sys-color-surface-container-low)] px-4 font-mono text-xs text-[var(--md-sys-color-on-surface-variant)] hover:bg-[var(--md-sys-color-surface-container-high)] hover:text-[var(--md-sys-color-on-surface)] disabled:opacity-40"
                      >
                        {copiedField === 'download' ? 'Copied' : 'Copy'}
                      </button>
                    </div>
                  </div>

                  <div className="flex flex-col gap-1.5">
                    <label
                      htmlFor="db-vt-link"
                      className="text-xs font-medium text-[var(--md-sys-color-on-surface-variant)]"
                    >
                      VirusTotal Link
                    </label>
                    <div className="flex gap-2">
                      <input
                        id="db-vt-link"
                        type="url"
                        value={virustotalLink}
                        onChange={(event) => setVirustotalLink(event.target.value)}
                        className="h-10 flex-1 rounded-xl border border-[var(--md-sys-color-outline-variant)] bg-[var(--md-sys-color-surface-container-lowest)] px-3.5 font-mono text-xs text-[var(--md-sys-color-on-surface)] focus:border-[var(--md-sys-color-primary)] focus:outline-none"
                      />
                      <button
                        type="button"
                        onClick={() => void handleCopyValue(virustotalLink, 'vt')}
                        disabled={!virustotalLink}
                        className="h-10 rounded-full border border-[var(--md-sys-color-outline-variant)] bg-[var(--md-sys-color-surface-container-low)] px-4 font-mono text-xs text-[var(--md-sys-color-on-surface-variant)] hover:bg-[var(--md-sys-color-surface-container-high)] hover:text-[var(--md-sys-color-on-surface)] disabled:opacity-40"
                      >
                        {copiedField === 'vt' ? 'Copied' : 'Copy'}
                      </button>
                    </div>
                  </div>

                  <label className="flex flex-col gap-1.5">
                    <span className="text-xs font-medium text-[var(--md-sys-color-on-surface-variant)]">
                      AD Link
                    </span>
                    <input
                      type="url"
                      value={adLink}
                      onChange={(event) => setAdLink(event.target.value)}
                      className="h-10 rounded-xl border border-[var(--md-sys-color-outline-variant)] bg-[var(--md-sys-color-surface-container-lowest)] px-3.5 font-mono text-xs text-[var(--md-sys-color-on-surface)] focus:border-[var(--md-sys-color-primary)] focus:outline-none"
                    />
                  </label>

                  <div className="grid grid-cols-1 gap-4 sm:grid-cols-2">
                    <label className="flex cursor-pointer items-center justify-between rounded-xl border border-[var(--md-sys-color-outline-variant)] bg-[var(--md-sys-color-surface-container-lowest)] px-3.5 py-2.5">
                      <span className="text-xs font-medium text-[var(--md-sys-color-on-surface)]">
                        Featured
                      </span>
                      <input
                        type="checkbox"
                        checked={featured}
                        onChange={(event) => setFeatured(event.target.checked)}
                        className="h-4 w-4 rounded border-[var(--md-sys-color-outline)] bg-transparent accent-[var(--md-sys-color-primary)]"
                      />
                    </label>

                    <label className="flex flex-col gap-1.5">
                      <span className="text-xs font-medium text-[var(--md-sys-color-on-surface-variant)]">
                        Ads Mode
                      </span>
                      <input
                        type="number"
                        min={0}
                        value={adsMode}
                        onChange={(event) => setAdsMode(event.target.value)}
                        className="h-10 rounded-xl border border-[var(--md-sys-color-outline-variant)] bg-[var(--md-sys-color-surface-container-lowest)] px-3.5 font-mono text-xs text-[var(--md-sys-color-on-surface)] focus:border-[var(--md-sys-color-primary)] focus:outline-none"
                      />
                    </label>
                  </div>

                  <div className="flex flex-wrap gap-x-4 gap-y-1 border-t border-[var(--md-sys-color-outline-variant)]/50 pt-3 font-mono text-[11px] text-[var(--md-sys-color-outline)]">
                    {mod.date_added && <span>Added: {formatDate(mod.date_added)}</span>}
                    {mod.updatedAt && <span>Updated: {formatDate(mod.updatedAt)}</span>}
                  </div>
                </div>
              </section>
            </div>

            {/* Right column: Core Metadata */}
            <div className="flex flex-col gap-6">
              <section className="rounded-3xl border border-[var(--md-sys-color-outline-variant)]/70 bg-[var(--md-sys-color-surface-container)] p-6">
                <h2 className="text-base font-medium text-[var(--md-sys-color-on-surface)]">
                  Mod Metadata
                </h2>
                <div className="mt-4 grid grid-cols-1 gap-4 sm:grid-cols-2">
                  <label className="flex flex-col gap-1.5 sm:col-span-2">
                    <span className="text-xs font-medium text-[var(--md-sys-color-on-surface-variant)]">
                      Name
                    </span>
                    <input
                      type="text"
                      value={name}
                      onChange={(event) => setName(event.target.value)}
                      className="h-10 rounded-xl border border-[var(--md-sys-color-outline-variant)] bg-[var(--md-sys-color-surface-container-lowest)] px-3.5 text-sm text-[var(--md-sys-color-on-surface)] focus:border-[var(--md-sys-color-primary)] focus:outline-none"
                    />
                  </label>

                  <div className="flex flex-col gap-1.5 sm:col-span-2">
                    <div className="flex items-center justify-between">
                      <label
                        htmlFor="db-slug"
                        className="text-xs font-medium text-[var(--md-sys-color-on-surface-variant)]"
                      >
                        Slug
                      </label>
                      <button
                        type="button"
                        onClick={() => setSlug(slugifyName(name))}
                        className="font-mono text-[11px] text-[var(--md-sys-color-primary)] hover:underline"
                      >
                        Generate from name
                      </button>
                    </div>
                    <input
                      id="db-slug"
                      type="text"
                      value={slug}
                      onChange={(event) => setSlug(event.target.value)}
                      className="h-10 rounded-xl border border-[var(--md-sys-color-outline-variant)] bg-[var(--md-sys-color-surface-container-lowest)] px-3.5 font-mono text-xs text-[var(--md-sys-color-on-surface)] focus:border-[var(--md-sys-color-primary)] focus:outline-none"
                    />
                  </div>

                  <label className="flex flex-col gap-1.5">
                    <span className="text-xs font-medium text-[var(--md-sys-color-on-surface-variant)]">
                      Author
                    </span>
                    <input
                      type="text"
                      value={author}
                      onChange={(event) => setAuthor(event.target.value)}
                      className="h-10 rounded-xl border border-[var(--md-sys-color-outline-variant)] bg-[var(--md-sys-color-surface-container-lowest)] px-3.5 text-sm text-[var(--md-sys-color-on-surface)] focus:border-[var(--md-sys-color-primary)] focus:outline-none"
                    />
                  </label>

                  <label className="flex flex-col gap-1.5">
                    <span className="text-xs font-medium text-[var(--md-sys-color-on-surface-variant)]">
                      Game
                    </span>
                    <select
                      value={game}
                      onChange={(event) => setGame(event.target.value)}
                      className="h-10 rounded-xl border border-[var(--md-sys-color-outline-variant)] bg-[var(--md-sys-color-surface-container-lowest)] px-3.5 text-sm text-[var(--md-sys-color-on-surface)] focus:border-[var(--md-sys-color-primary)] focus:outline-none"
                    >
                      <option value="BeamNG.drive">BeamNG.drive</option>
                      <option value="Assetto Corsa">Assetto Corsa</option>
                      {game &&
                        game !== 'BeamNG.drive' &&
                        game !== 'Assetto Corsa' && (
                          <option value={game}>{game}</option>
                        )}
                    </select>
                  </label>

                  <div className="flex flex-col gap-1.5">
                    <span className="text-xs font-medium text-[var(--md-sys-color-on-surface-variant)]">
                      Mod Type / Category
                    </span>
                    {modTypeCustomMode ? (
                      <div className="flex gap-2">
                        <input
                          type="text"
                          value={modType}
                          onChange={(event) => setModType(event.target.value)}
                          placeholder="Custom type"
                          className="h-10 flex-1 rounded-xl border border-[var(--md-sys-color-outline-variant)] bg-[var(--md-sys-color-surface-container-lowest)] px-3.5 text-sm text-[var(--md-sys-color-on-surface)] focus:border-[var(--md-sys-color-primary)] focus:outline-none"
                        />
                        <button
                          type="button"
                          onClick={() => setModTypeCustomMode(false)}
                          className="h-10 rounded-full border border-[var(--md-sys-color-outline-variant)] bg-[var(--md-sys-color-surface-container-low)] px-3.5 text-xs text-[var(--md-sys-color-on-surface)] hover:bg-[var(--md-sys-color-surface-container-high)]"
                        >
                          List
                        </button>
                      </div>
                    ) : (
                      <select
                        value={modType}
                        onChange={(event) => {
                          const val = event.target.value;
                          if (val === CUSTOM_OPTION_VALUE) {
                            setModType('');
                            setModTypeCustomMode(true);
                          } else {
                            setModType(val);
                          }
                        }}
                        className="h-10 rounded-xl border border-[var(--md-sys-color-outline-variant)] bg-[var(--md-sys-color-surface-container-lowest)] px-3.5 text-sm text-[var(--md-sys-color-on-surface)] focus:border-[var(--md-sys-color-primary)] focus:outline-none"
                      >
                        {categoryOptions.map((opt) => (
                          <option key={opt} value={opt}>
                            {opt}
                          </option>
                        ))}
                        <option value={CUSTOM_OPTION_VALUE}>+ Custom type…</option>
                      </select>
                    )}
                  </div>

                  <div className="flex flex-col gap-1.5">
                    <span className="text-xs font-medium text-[var(--md-sys-color-on-surface-variant)]">
                      Brand
                    </span>
                    {brandCustomMode ? (
                      <div className="flex gap-2">
                        <input
                          type="text"
                          value={brand}
                          onChange={(event) => setBrand(event.target.value)}
                          placeholder="Custom brand"
                          className="h-10 flex-1 rounded-xl border border-[var(--md-sys-color-outline-variant)] bg-[var(--md-sys-color-surface-container-lowest)] px-3.5 text-sm text-[var(--md-sys-color-on-surface)] focus:border-[var(--md-sys-color-primary)] focus:outline-none"
                        />
                        <button
                          type="button"
                          onClick={() => setBrandCustomMode(false)}
                          className="h-10 rounded-full border border-[var(--md-sys-color-outline-variant)] bg-[var(--md-sys-color-surface-container-low)] px-3.5 text-xs text-[var(--md-sys-color-on-surface)] hover:bg-[var(--md-sys-color-surface-container-high)]"
                        >
                          List
                        </button>
                      </div>
                    ) : (
                      <select
                        value={brand}
                        onChange={(event) => {
                          const val = event.target.value;
                          if (val === CUSTOM_OPTION_VALUE) {
                            setBrand('');
                            setBrandCustomMode(true);
                          } else {
                            setBrand(val);
                          }
                        }}
                        className="h-10 rounded-xl border border-[var(--md-sys-color-outline-variant)] bg-[var(--md-sys-color-surface-container-lowest)] px-3.5 text-sm text-[var(--md-sys-color-on-surface)] focus:border-[var(--md-sys-color-primary)] focus:outline-none"
                      >
                        {brandOptions.map((opt) => (
                          <option key={opt} value={opt}>
                            {opt}
                          </option>
                        ))}
                        <option value={CUSTOM_OPTION_VALUE}>+ Custom brand…</option>
                      </select>
                    )}
                  </div>

                  <label className="flex flex-col gap-1.5">
                    <span className="text-xs font-medium text-[var(--md-sys-color-on-surface-variant)]">
                      Download Size
                    </span>
                    <input
                      type="text"
                      value={downloadsSize}
                      onChange={(event) => setDownloadsSize(event.target.value)}
                      placeholder="e.g. 178 MB"
                      className="h-10 rounded-xl border border-[var(--md-sys-color-outline-variant)] bg-[var(--md-sys-color-surface-container-lowest)] px-3.5 text-sm text-[var(--md-sys-color-on-surface)] focus:border-[var(--md-sys-color-primary)] focus:outline-none"
                    />
                  </label>

                  <label className="flex flex-col gap-1.5">
                    <span className="text-xs font-medium text-[var(--md-sys-color-on-surface-variant)]">
                      Downloads
                    </span>
                    <input
                      type="number"
                      min={0}
                      value={downloads}
                      onChange={(event) => setDownloads(event.target.value)}
                      className="h-10 rounded-xl border border-[var(--md-sys-color-outline-variant)] bg-[var(--md-sys-color-surface-container-lowest)] px-3.5 font-mono text-xs text-[var(--md-sys-color-on-surface)] focus:border-[var(--md-sys-color-primary)] focus:outline-none"
                    />
                  </label>

                  <div className="flex flex-col gap-1.5 sm:col-span-2">
                    <label
                      htmlFor="db-tags"
                      className="text-xs font-medium text-[var(--md-sys-color-on-surface-variant)]"
                    >
                      Tags (comma-separated)
                    </label>
                    <input
                      id="db-tags"
                      type="text"
                      value={tagsInput}
                      onChange={(event) => setTagsInput(event.target.value)}
                      placeholder="beamng, drift, pbr"
                      className="h-10 rounded-xl border border-[var(--md-sys-color-outline-variant)] bg-[var(--md-sys-color-surface-container-lowest)] px-3.5 font-mono text-xs text-[var(--md-sys-color-on-surface)] focus:border-[var(--md-sys-color-primary)] focus:outline-none"
                    />
                    {parsedTags.length > 0 && (
                      <div className="mt-1 flex flex-wrap gap-1.5">
                        {parsedTags.map((tag) => (
                          <span
                            key={tag}
                            className="rounded-full bg-[var(--md-sys-color-secondary-container)] px-2.5 py-0.5 font-mono text-[10px] font-medium text-[var(--md-sys-color-on-secondary-container)]"
                          >
                            {tag}
                          </span>
                        ))}
                      </div>
                    )}
                  </div>

                  <label className="flex flex-col gap-1.5 sm:col-span-2">
                    <span className="text-xs font-medium text-[var(--md-sys-color-on-surface-variant)]">
                      Description
                    </span>
                    <textarea
                      rows={7}
                      value={description}
                      onChange={(event) => setDescription(event.target.value)}
                      className="rounded-2xl border border-[var(--md-sys-color-outline-variant)] bg-[var(--md-sys-color-surface-container-lowest)] p-3.5 text-sm leading-relaxed text-[var(--md-sys-color-on-surface)] focus:border-[var(--md-sys-color-primary)] focus:outline-none"
                    />
                  </label>
                </div>

                <div className="mt-5 flex flex-wrap items-center justify-between gap-3 border-t border-[var(--md-sys-color-outline-variant)]/50 pt-4">
                  <span className="font-mono text-xs text-[var(--md-sys-color-on-surface-variant)]">
                    {isDirty ? 'Unsaved changes' : 'All changes saved'}
                  </span>
                  <button
                    type="button"
                    onClick={() => void handleSave()}
                    disabled={saving || !isDirty}
                    className="inline-flex h-10 items-center gap-2 rounded-full bg-[var(--md-sys-color-primary)] px-6 text-xs font-medium text-[var(--md-sys-color-on-primary)] transition-all hover:brightness-105 disabled:cursor-not-allowed disabled:opacity-40"
                  >
                    <Save className="h-3.5 w-3.5" />
                    <span>{saving ? 'Saving…' : 'Save Changes'}</span>
                  </button>
                </div>
              </section>
            </div>
          </div>
        ) : null}
      </div>

      {/* Confirm DB Delete Modal */}
      {deleteOpen && mod && (
        <div
          role="dialog"
          aria-modal="true"
          aria-label="Confirm MongoDB mod deletion"
          onClick={() => {
            if (!deleting) {
              setDeleteOpen(false);
              setDeleteError(null);
            }
          }}
          className="fixed inset-0 z-50 flex items-center justify-center bg-black/70 p-4 backdrop-blur-sm"
        >
          <div
            onClick={(event) => event.stopPropagation()}
            className="w-full max-w-md rounded-[28px] border border-[var(--md-sys-color-outline-variant)] bg-[var(--md-sys-color-surface-container-high)] p-6 shadow-2xl"
          >
            <h2 className="text-lg font-medium text-[var(--md-sys-color-on-surface)]">
              Delete mod from MongoDB?
            </h2>
            <p className="mt-2 text-sm leading-relaxed text-[var(--md-sys-color-on-surface-variant)]">
              This permanently removes{' '}
              <code className="font-mono text-[var(--md-sys-color-on-surface)]">{mod.name}</code> (
              <code className="font-mono text-[var(--md-sys-color-on-surface)]">/{mod.slug}</code>) from the
              MongoDB <code className="font-mono text-[var(--md-sys-color-on-surface)]">mods</code> collection.
            </p>

            {deleteError && (
              <p className="mt-3 font-mono text-xs text-[var(--md-sys-color-error)]">{deleteError}</p>
            )}

            <div className="mt-6 flex items-center justify-end gap-2">
              <button
                type="button"
                disabled={deleting}
                onClick={() => {
                  setDeleteOpen(false);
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
                {deleting ? 'Deleting…' : 'Delete from DB'}
              </button>
            </div>
          </div>
        </div>
      )}
    </div>
  );
}
