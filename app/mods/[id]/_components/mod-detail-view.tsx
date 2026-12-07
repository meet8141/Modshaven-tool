'use client';

import Image from 'next/image';
import Link from 'next/link';
import {
  use,
  useCallback,
  useEffect,
  useMemo,
  useRef,
  useState,
  type DragEvent,
} from 'react';
import type { ModDetailResponse } from '@/app/api/mods/[id]/route';
import { formatBytes, formatDate } from '@/lib/format';
import type { VirusTotalScanResult } from '@/lib/virustotal';

interface ModImageItem {
  id: string;
  src: string;
  label: string;
  source: 'zip' | 'local';
}

const CUSTOM_OPTION_VALUE = '__custom__';
const ALLOWED_IMAGE_TYPES = new Set(['image/png', 'image/jpeg', 'image/webp']);

function matchOptionCaseInsensitive(
  candidate: string | null | undefined,
  options: string[]
): string {
  if (!candidate) return '';
  const trimmed = candidate.trim();
  if (!trimmed) return '';
  const exact = options.find((opt) => opt.toLowerCase() === trimmed.toLowerCase());
  return exact ?? trimmed;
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

export function ModDetailView({ params }: { params: Promise<{ id: string }> }) {
  const { id } = use(params);

  const [detail, setDetail] = useState<ModDetailResponse | null>(null);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState<string | null>(null);

  // Editable form state (empty if info is absent)
  const [images, setImages] = useState<ModImageItem[]>([]);
  const [name, setName] = useState('');
  const [author, setAuthor] = useState('');
  const [category, setCategory] = useState('');
  const [categoryCustomMode, setCategoryCustomMode] = useState(false);
  const [brand, setBrand] = useState('');
  const [brandCustomMode, setBrandCustomMode] = useState(false);
  const [description, setDescription] = useState('');
  const [downloadLink, setDownloadLink] = useState('');
  const [virustotalLink, setVirustotalLink] = useState('');

  // Drag-and-drop state
  const [draggedImageId, setDraggedImageId] = useState<string | null>(null);
  const [mainDropActive, setMainDropActive] = useState(false);
  const [galleryDropActive, setGalleryDropActive] = useState(false);
  const [dragOverImageId, setDragOverImageId] = useState<string | null>(null);

  // Direct R2 & VirusTotal states
  const [r2Uploaded, setR2Uploaded] = useState(false);
  const [r2Uploading, setR2Uploading] = useState(false);
  const [r2Error, setR2Error] = useState<string | null>(null);
  const [vtScanning, setVtScanning] = useState(false);
  const [vtResult, setVtResult] = useState<VirusTotalScanResult | null>(null);
  const [vtError, setVtError] = useState<string | null>(null);
  const [copiedField, setCopiedField] = useState<'download' | 'vt' | null>(null);

  const fileInputRef = useRef<HTMLInputElement | null>(null);
  const objectUrlsRef = useRef<string[]>([]);

  useEffect(() => {
    const urls = objectUrlsRef.current;
    return () => {
      for (const url of urls) {
        URL.revokeObjectURL(url);
      }
    };
  }, []);

  const hydrateFromDetail = useCallback((payload: ModDetailResponse) => {
    setDetail(payload);

    const zipImages: ModImageItem[] = payload.info.previewImages.map((entryPath, idx) => ({
      id: `zip-${idx}-${entryPath}`,
      src: `/api/mods/${encodeURIComponent(payload.id)}/preview?entry=${encodeURIComponent(entryPath)}`,
      label: entryPath.split('/').pop() || entryPath,
      source: 'zip',
    }));
    setImages(zipImages);

    setName(payload.info.extractedTitle ?? '');
    setAuthor(payload.info.author ?? '');
    setDescription(payload.info.description ?? '');

    const initialCategory = matchOptionCaseInsensitive(
      payload.info.rawCategory,
      payload.fieldOptions.categories
    );
    setCategory(initialCategory);
    setCategoryCustomMode(false);

    const initialBrand = matchOptionCaseInsensitive(
      payload.info.brand,
      payload.fieldOptions.brands
    );
    setBrand(initialBrand);
    setBrandCustomMode(false);

    if (payload.r2?.exists && payload.r2.publicUrl) {
      setDownloadLink(payload.r2.publicUrl);
      setR2Uploaded(true);
    } else if (payload.inDatabase) {
      setDownloadLink(payload.expectedDownloadLink);
      setR2Uploaded(false);
    } else {
      setDownloadLink('');
      setR2Uploaded(false);
    }

    setVirustotalLink('');
    setVtResult(null);
    setR2Error(null);
    setVtError(null);
  }, []);

  const fetchDetail = useCallback(async (): Promise<ModDetailResponse> => {
    const response = await fetch(`/api/mods/${encodeURIComponent(id)}`, {
      cache: 'no-store',
    });
    const payload = (await response.json()) as ModDetailResponse | { error?: string };
    if (!response.ok) {
      const message =
        'error' in payload && typeof payload.error === 'string'
          ? payload.error
          : `Request failed with status ${response.status}`;
      throw new Error(message);
    }
    return payload as ModDetailResponse;
  }, [id]);

  useEffect(() => {
    let active = true;
    fetchDetail()
      .then((payload) => {
        if (!active) return;
        hydrateFromDetail(payload);
        setError(null);
      })
      .catch((err) => {
        if (!active) return;
        setError(err instanceof Error ? err.message : 'Unable to load mod details.');
      })
      .finally(() => {
        if (!active) return;
        setLoading(false);
      });

    return () => {
      active = false;
    };
  }, [fetchDetail, hydrateFromDetail]);

  const categoryOptions = useMemo(
    () => mergeOptions(detail?.fieldOptions.categories ?? [], category),
    [detail, category]
  );

  const brandOptions = useMemo(
    () => mergeOptions(detail?.fieldOptions.brands ?? [], brand),
    [detail, brand]
  );

  const mainImage = images[0] ?? null;
  const restImages = images.slice(1);

  const addLocalFiles = useCallback((fileList: FileList | null, asMain: boolean) => {
    if (!fileList || fileList.length === 0) return;
    const validFiles = Array.from(fileList).filter(
      (file) =>
        ALLOWED_IMAGE_TYPES.has(file.type) ||
        /\.(png|jpe?g|webp)$/i.test(file.name)
    );
    if (validFiles.length === 0) return;

    const newItems: ModImageItem[] = validFiles.map((file, idx) => {
      const objectUrl = URL.createObjectURL(file);
      objectUrlsRef.current.push(objectUrl);
      return {
        id: `local-${Date.now()}-${idx}-${file.name}`,
        src: objectUrl,
        label: file.name,
        source: 'local',
      };
    });

    setImages((prev) => (asMain ? [...newItems, ...prev] : [...prev, ...newItems]));
  }, []);

  const promoteToMain = useCallback((imageId: string) => {
    setImages((prev) => {
      const targetIdx = prev.findIndex((item) => item.id === imageId);
      if (targetIdx <= 0) return prev;
      const target = prev[targetIdx];
      const remaining = prev.filter((_, idx) => idx !== targetIdx);
      return [target, ...remaining];
    });
  }, []);

  const reorderImages = useCallback((sourceId: string, targetId: string) => {
    if (sourceId === targetId) return;
    setImages((prev) => {
      const fromIndex = prev.findIndex((item) => item.id === sourceId);
      const toIndex = prev.findIndex((item) => item.id === targetId);
      if (fromIndex < 0 || toIndex < 0) return prev;
      const next = [...prev];
      const [moved] = next.splice(fromIndex, 1);
      next.splice(toIndex, 0, moved);
      return next;
    });
  }, []);

  const removeImage = useCallback((imageId: string) => {
    setImages((prev) => prev.filter((item) => item.id !== imageId));
  }, []);

  function handleMainDrop(event: DragEvent<HTMLDivElement>) {
    event.preventDefault();
    setMainDropActive(false);

    if (event.dataTransfer.files && event.dataTransfer.files.length > 0) {
      addLocalFiles(event.dataTransfer.files, true);
      return;
    }

    const droppedId = draggedImageId || event.dataTransfer.getData('text/plain');
    if (droppedId) {
      promoteToMain(droppedId);
    }
    setDraggedImageId(null);
  }

  function handleGalleryDrop(event: DragEvent<HTMLDivElement>) {
    event.preventDefault();
    setGalleryDropActive(false);
    setDragOverImageId(null);

    if (event.dataTransfer.files && event.dataTransfer.files.length > 0) {
      addLocalFiles(event.dataTransfer.files, false);
      return;
    }

    // If main image is dragged onto gallery container, move it after the first gallery item
    const droppedId = draggedImageId || event.dataTransfer.getData('text/plain');
    if (droppedId && images.length > 1 && images[0]?.id === droppedId) {
      reorderImages(droppedId, images[1].id);
    }
    setDraggedImageId(null);
  }

  function handleCardDrop(event: DragEvent<HTMLDivElement>, targetId: string) {
    event.preventDefault();
    event.stopPropagation();
    setDragOverImageId(null);

    if (event.dataTransfer.files && event.dataTransfer.files.length > 0) {
      addLocalFiles(event.dataTransfer.files, false);
      return;
    }

    const sourceId = draggedImageId || event.dataTransfer.getData('text/plain');
    if (sourceId) {
      reorderImages(sourceId, targetId);
    }
    setDraggedImageId(null);
  }

  async function handleUploadToR2() {
    if (!detail) return;
    setR2Uploading(true);
    setR2Error(null);
    try {
      const response = await fetch(`/api/mods/${encodeURIComponent(detail.id)}/r2`, {
        method: 'POST',
      });
      const payload = (await response.json()) as {
        publicUrl?: string;
        error?: string;
      };
      if (!response.ok || !payload.publicUrl) {
        throw new Error(payload.error || `R2 upload failed (${response.status})`);
      }
      setDownloadLink(payload.publicUrl);
      setR2Uploaded(true);
    } catch (err) {
      setR2Error(err instanceof Error ? err.message : 'Failed to upload to R2.');
    } finally {
      setR2Uploading(false);
    }
  }

  async function handleScanVirusTotal() {
    if (!detail) return;
    setVtScanning(true);
    setVtError(null);
    try {
      const response = await fetch(
        `/api/mods/${encodeURIComponent(detail.id)}/virustotal`,
        { method: 'POST' }
      );
      const payload = (await response.json()) as VirusTotalScanResult & {
        error?: string;
      };
      if (!response.ok || !payload.link) {
        throw new Error(payload.error || `VirusTotal scan failed (${response.status})`);
      }
      setVirustotalLink(payload.link);
      setVtResult(payload);
    } catch (err) {
      setVtError(
        err instanceof Error ? err.message : 'Failed to scan mod on VirusTotal.'
      );
    } finally {
      setVtScanning(false);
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
    <div className="min-h-screen bg-black text-zinc-100">
      <div className="mx-auto flex w-full max-w-5xl flex-col gap-6 px-6 py-10">
        {/* Top bar */}
        <header className="flex flex-wrap items-center justify-between gap-3 border-b border-white/[0.1] pb-5">
          <div className="flex items-center gap-3 min-w-0">
            <Link
              href="/"
              className="inline-flex items-center gap-1.5 text-sm text-zinc-400 transition-colors hover:text-white"
            >
              <span aria-hidden="true">←</span>
              <span>Back</span>
            </Link>
            {detail && (
              <>
                <span className="text-zinc-700">/</span>
                <code className="truncate font-mono text-sm text-white">
                  {detail.fileName}
                </code>
                <span className="hidden font-mono text-xs text-zinc-500 sm:inline">
                  {formatBytes(detail.sizeBytes)} • {formatDate(detail.modifiedAt)}
                </span>
              </>
            )}
          </div>

          {detail && (
            <div className="flex items-center gap-2">
              {r2Uploaded && (
                <span className="rounded-full border border-sky-500/30 bg-sky-500/10 px-2.5 py-0.5 font-mono text-[11px] text-sky-300">
                  In R2
                </span>
              )}
              {detail.inDatabase ? (
                <span className="rounded-full border border-emerald-500/30 bg-emerald-500/10 px-2.5 py-0.5 font-mono text-[11px] text-emerald-300">
                  In DB
                </span>
              ) : (
                <span className="rounded-full border border-amber-500/30 bg-amber-500/10 px-2.5 py-0.5 font-mono text-[11px] text-amber-300">
                  Not in DB
                </span>
              )}
            </div>
          )}
        </header>

        {loading ? (
          <div className="flex flex-col gap-4">
            <div className="h-64 animate-pulse rounded-lg border border-white/[0.1] bg-[#0a0a0a]" />
            <div className="h-44 animate-pulse rounded-lg border border-white/[0.1] bg-[#0a0a0a]" />
          </div>
        ) : error ? (
          <div className="rounded-lg border border-red-500/30 bg-red-950/20 p-5 text-sm text-red-300">
            <p className="font-medium text-red-200">Unable to load mod</p>
            <p className="mt-1 font-mono text-xs text-red-300/90">{error}</p>
          </div>
        ) : detail ? (
          <div className="flex flex-col gap-6">
            {/* 1. Images & Drag-and-Drop Picker */}
            <section className="rounded-lg border border-white/[0.1] bg-[#0a0a0a] p-5">
              <div className="flex flex-wrap items-center justify-between gap-3">
                <div>
                  <h2 className="text-sm font-medium text-white">
                    Images ({images.length})
                  </h2>
                  <p className="mt-0.5 text-xs text-zinc-500">
                    Drag any image to the Main Image slot, reorder the gallery, or drop
                    local image files.
                  </p>
                </div>

                <div>
                  <input
                    ref={fileInputRef}
                    type="file"
                    accept="image/png,image/jpeg,image/webp"
                    multiple
                    className="hidden"
                    onChange={(event) => {
                      addLocalFiles(event.target.files, false);
                      event.target.value = '';
                    }}
                  />
                  <button
                    type="button"
                    onClick={() => fileInputRef.current?.click()}
                    className="rounded-md border border-white/[0.14] bg-black px-3 py-1.5 text-xs font-medium text-zinc-200 transition-colors hover:border-white/30 hover:text-white"
                  >
                    + Add Images
                  </button>
                </div>
              </div>

              <div className="mt-4 grid grid-cols-1 gap-4 lg:grid-cols-[320px_1fr]">
                {/* Main Image Slot */}
                <div
                  onDragOver={(event) => {
                    event.preventDefault();
                    setMainDropActive(true);
                  }}
                  onDragLeave={() => setMainDropActive(false)}
                  onDrop={handleMainDrop}
                  className={`flex flex-col rounded-lg border p-3 transition-colors ${
                    mainDropActive
                      ? 'border-white bg-white/[0.04]'
                      : 'border-white/[0.12] bg-black'
                  }`}
                >
                  <div className="mb-2 flex items-center justify-between">
                    <span className="font-mono text-[11px] uppercase tracking-wider text-zinc-400">
                      Main Image
                    </span>
                    {mainImage && (
                      <button
                        type="button"
                        onClick={() => removeImage(mainImage.id)}
                        className="font-mono text-[11px] text-zinc-500 transition-colors hover:text-red-300"
                      >
                        Remove
                      </button>
                    )}
                  </div>

                  {mainImage ? (
                    <div
                      draggable
                      onDragStart={(event) => {
                        setDraggedImageId(mainImage.id);
                        event.dataTransfer.setData('text/plain', mainImage.id);
                      }}
                      onDragEnd={() => {
                        setDraggedImageId(null);
                        setDragOverImageId(null);
                      }}
                      className="group relative aspect-video w-full cursor-grab overflow-hidden rounded-md border border-white/[0.08] bg-zinc-950 active:cursor-grabbing"
                    >
                      <Image
                        unoptimized
                        src={mainImage.src}
                        alt={mainImage.label}
                        fill
                        className="object-cover"
                      />
                      <div className="absolute inset-x-0 bottom-0 bg-gradient-to-t from-black/80 to-transparent px-2.5 py-2">
                        <p className="truncate font-mono text-[11px] text-zinc-200">
                          {mainImage.label}
                        </p>
                      </div>
                    </div>
                  ) : (
                    <div className="flex aspect-video w-full items-center justify-center rounded-md border border-dashed border-white/[0.15] px-4 text-center text-xs text-zinc-500">
                      Drop an image here to set as Main Image
                    </div>
                  )}
                </div>

                {/* Rest of the Images */}
                <div
                  onDragOver={(event) => {
                    event.preventDefault();
                    setGalleryDropActive(true);
                  }}
                  onDragLeave={() => setGalleryDropActive(false)}
                  onDrop={handleGalleryDrop}
                  className={`flex flex-col rounded-lg border p-3 transition-colors ${
                    galleryDropActive
                      ? 'border-white bg-white/[0.04]'
                      : 'border-white/[0.12] bg-black'
                  }`}
                >
                  <div className="mb-2 flex items-center justify-between">
                    <span className="font-mono text-[11px] uppercase tracking-wider text-zinc-400">
                      Rest of the Images ({restImages.length})
                    </span>
                    <span className="font-mono text-[11px] text-zinc-600">
                      Drag to reorder or drop onto Main
                    </span>
                  </div>

                  {restImages.length === 0 ? (
                    <div className="flex min-h-[168px] flex-1 items-center justify-center rounded-md border border-dashed border-white/[0.15] px-4 text-center text-xs text-zinc-500">
                      {images.length === 0
                        ? 'No images found in archive. Drop or click "+ Add Images".'
                        : 'No additional images. Drop more images here if needed.'}
                    </div>
                  ) : (
                    <div className="grid grid-cols-2 gap-3 sm:grid-cols-3">
                      {restImages.map((img) => (
                        <div
                          key={img.id}
                          draggable
                          onDragStart={(event) => {
                            setDraggedImageId(img.id);
                            event.dataTransfer.setData('text/plain', img.id);
                          }}
                          onDragOver={(event) => {
                            event.preventDefault();
                            event.stopPropagation();
                            setDragOverImageId(img.id);
                          }}
                          onDragLeave={() => {
                            setDragOverImageId((prev) => (prev === img.id ? null : prev));
                          }}
                          onDrop={(event) => handleCardDrop(event, img.id)}
                          onDragEnd={() => {
                            setDraggedImageId(null);
                            setDragOverImageId(null);
                          }}
                          className={`group flex cursor-grab flex-col overflow-hidden rounded-md border bg-zinc-950 transition-colors active:cursor-grabbing ${
                            dragOverImageId === img.id
                              ? 'border-white'
                              : 'border-white/[0.1] hover:border-white/25'
                          }`}
                        >
                          <div className="relative aspect-video w-full">
                            <Image
                              unoptimized
                              src={img.src}
                              alt={img.label}
                              fill
                              className="object-cover"
                            />
                          </div>
                          <div className="flex items-center justify-between gap-1 border-t border-white/[0.06] px-2 py-1.5">
                            <button
                              type="button"
                              onClick={() => promoteToMain(img.id)}
                              className="font-mono text-[10px] text-zinc-400 transition-colors hover:text-white"
                            >
                              Make Main
                            </button>
                            <button
                              type="button"
                              onClick={() => removeImage(img.id)}
                              className="font-mono text-[10px] text-zinc-500 transition-colors hover:text-red-300"
                            >
                              ×
                            </button>
                          </div>
                        </div>
                      ))}
                    </div>
                  )}
                </div>
              </div>
            </section>

            {/* 2, 3, 4: Editable Metadata Fields */}
            <section className="rounded-lg border border-white/[0.1] bg-[#0a0a0a] p-5">
              <div className="grid grid-cols-1 gap-4 sm:grid-cols-2">
                {/* 2. Name */}
                <label className="flex flex-col gap-1.5">
                  <span className="text-xs font-medium text-zinc-400">Name</span>
                  <input
                    type="text"
                    value={name}
                    onChange={(event) => setName(event.target.value)}
                    placeholder="Mod name"
                    className="h-9 rounded-md border border-white/[0.12] bg-black px-3 text-sm text-white placeholder:text-zinc-600 focus:border-white/40 focus:outline-none"
                  />
                </label>

                {/* 2. Author */}
                <label className="flex flex-col gap-1.5">
                  <span className="text-xs font-medium text-zinc-400">Author</span>
                  <input
                    type="text"
                    value={author}
                    onChange={(event) => setAuthor(event.target.value)}
                    placeholder="Author name"
                    className="h-9 rounded-md border border-white/[0.12] bg-black px-3 text-sm text-white placeholder:text-zinc-600 focus:border-white/40 focus:outline-none"
                  />
                </label>

                {/* 3. Category Dropdown */}
                <div className="flex flex-col gap-1.5">
                  <span className="text-xs font-medium text-zinc-400">Category</span>
                  {categoryCustomMode ? (
                    <div className="flex gap-2">
                      <input
                        type="text"
                        value={category}
                        onChange={(event) => setCategory(event.target.value)}
                        placeholder="Enter custom category"
                        className="h-9 flex-1 rounded-md border border-white/[0.12] bg-black px-3 text-sm text-white placeholder:text-zinc-600 focus:border-white/40 focus:outline-none"
                      />
                      <button
                        type="button"
                        onClick={() => setCategoryCustomMode(false)}
                        className="h-9 rounded-md border border-white/[0.12] bg-black px-3 text-xs text-zinc-400 hover:text-white"
                      >
                        List
                      </button>
                    </div>
                  ) : (
                    <select
                      value={category}
                      onChange={(event) => {
                        const val = event.target.value;
                        if (val === CUSTOM_OPTION_VALUE) {
                          setCategory('');
                          setCategoryCustomMode(true);
                        } else {
                          setCategory(val);
                        }
                      }}
                      className="h-9 rounded-md border border-white/[0.12] bg-black px-3 text-sm text-white focus:border-white/40 focus:outline-none"
                    >
                      <option value="">Select category…</option>
                      {categoryOptions.map((opt) => (
                        <option key={opt} value={opt}>
                          {opt}
                        </option>
                      ))}
                      <option value={CUSTOM_OPTION_VALUE}>+ Custom category…</option>
                    </select>
                  )}
                </div>

                {/* 3. Brand Dropdown */}
                <div className="flex flex-col gap-1.5">
                  <span className="text-xs font-medium text-zinc-400">Brand</span>
                  {brandCustomMode ? (
                    <div className="flex gap-2">
                      <input
                        type="text"
                        value={brand}
                        onChange={(event) => setBrand(event.target.value)}
                        placeholder="Enter custom brand"
                        className="h-9 flex-1 rounded-md border border-white/[0.12] bg-black px-3 text-sm text-white placeholder:text-zinc-600 focus:border-white/40 focus:outline-none"
                      />
                      <button
                        type="button"
                        onClick={() => setBrandCustomMode(false)}
                        className="h-9 rounded-md border border-white/[0.12] bg-black px-3 text-xs text-zinc-400 hover:text-white"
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
                      className="h-9 rounded-md border border-white/[0.12] bg-black px-3 text-sm text-white focus:border-white/40 focus:outline-none"
                    >
                      <option value="">Select brand…</option>
                      {brandOptions.map((opt) => (
                        <option key={opt} value={opt}>
                          {opt}
                        </option>
                      ))}
                      <option value={CUSTOM_OPTION_VALUE}>+ Custom brand…</option>
                    </select>
                  )}
                </div>

                {/* 4. Description */}
                <label className="flex flex-col gap-1.5 sm:col-span-2">
                  <span className="text-xs font-medium text-zinc-400">Description</span>
                  <textarea
                    rows={4}
                    value={description}
                    onChange={(event) => setDescription(event.target.value)}
                    placeholder="Mod description"
                    className="rounded-md border border-white/[0.12] bg-black p-3 text-sm leading-relaxed text-white placeholder:text-zinc-600 focus:border-white/40 focus:outline-none"
                  />
                </label>
              </div>
            </section>

            {/* 5. Download Link (R2) & VirusTotal Link */}
            <section className="rounded-lg border border-white/[0.1] bg-[#0a0a0a] p-5">
              <div className="flex flex-col gap-5">
                {/* Download Link */}
                <div className="flex flex-col gap-1.5">
                  <div className="flex items-center justify-between">
                    <label htmlFor="download-link" className="text-xs font-medium text-zinc-400">
                      Download Link (Cloudflare R2)
                    </label>
                    {r2Uploaded && (
                      <span className="font-mono text-[11px] text-sky-300">
                        Uploaded to R2
                      </span>
                    )}
                  </div>

                  <div className="flex flex-col gap-2 sm:flex-row">
                    <input
                      id="download-link"
                      type="url"
                      value={downloadLink}
                      onChange={(event) => setDownloadLink(event.target.value)}
                      placeholder="https://download.modshaven.com/..."
                      className="h-9 flex-1 rounded-md border border-white/[0.12] bg-black px-3 font-mono text-xs text-white placeholder:text-zinc-600 focus:border-white/40 focus:outline-none"
                    />
                    <div className="flex items-center gap-2">
                      <button
                        type="button"
                        onClick={() => void handleCopyValue(downloadLink, 'download')}
                        disabled={!downloadLink}
                        className="h-9 rounded-md border border-white/[0.12] bg-black px-3 font-mono text-xs text-zinc-300 transition-colors hover:border-white/30 hover:text-white disabled:cursor-not-allowed disabled:opacity-40"
                      >
                        {copiedField === 'download' ? 'Copied' : 'Copy'}
                      </button>
                      <button
                        type="button"
                        onClick={() => void handleUploadToR2()}
                        disabled={r2Uploading}
                        className="h-9 rounded-md bg-white px-4 text-xs font-medium text-black transition-colors hover:bg-zinc-200 disabled:cursor-not-allowed disabled:opacity-60"
                      >
                        {r2Uploading
                          ? 'Uploading…'
                          : r2Uploaded
                            ? 'Re-upload R2'
                            : 'Upload to R2'}
                      </button>
                    </div>
                  </div>
                  {r2Error && (
                    <p className="font-mono text-xs text-red-300">{r2Error}</p>
                  )}
                </div>

                {/* VirusTotal Link */}
                <div className="flex flex-col gap-1.5">
                  <div className="flex flex-wrap items-center justify-between gap-2">
                    <label htmlFor="vt-link" className="text-xs font-medium text-zinc-400">
                      VirusTotal Link
                    </label>
                    {vtResult && (
                      <span className="font-mono text-[11px] text-emerald-300">
                        {vtResult.status === 'existing' && vtResult.stats
                          ? `Report found: ${vtResult.stats.malicious} malicious / ${vtResult.stats.undetected + vtResult.stats.harmless} clean`
                          : 'Scan queued on VirusTotal'}
                      </span>
                    )}
                  </div>

                  <div className="flex flex-col gap-2 sm:flex-row">
                    <input
                      id="vt-link"
                      type="url"
                      value={virustotalLink}
                      onChange={(event) => setVirustotalLink(event.target.value)}
                      placeholder="https://www.virustotal.com/gui/file/..."
                      className="h-9 flex-1 rounded-md border border-white/[0.12] bg-black px-3 font-mono text-xs text-white placeholder:text-zinc-600 focus:border-white/40 focus:outline-none"
                    />
                    <div className="flex items-center gap-2">
                      <button
                        type="button"
                        onClick={() => void handleCopyValue(virustotalLink, 'vt')}
                        disabled={!virustotalLink}
                        className="h-9 rounded-md border border-white/[0.12] bg-black px-3 font-mono text-xs text-zinc-300 transition-colors hover:border-white/30 hover:text-white disabled:cursor-not-allowed disabled:opacity-40"
                      >
                        {copiedField === 'vt' ? 'Copied' : 'Copy'}
                      </button>
                      <button
                        type="button"
                        onClick={() => void handleScanVirusTotal()}
                        disabled={vtScanning}
                        className="h-9 rounded-md border border-white/[0.2] bg-zinc-900 px-4 text-xs font-medium text-white transition-colors hover:bg-zinc-800 disabled:cursor-not-allowed disabled:opacity-60"
                      >
                        {vtScanning ? 'Scanning…' : 'Scan VirusTotal'}
                      </button>
                    </div>
                  </div>
                  {vtError && (
                    <p className="font-mono text-xs text-red-300">{vtError}</p>
                  )}
                </div>
              </div>
            </section>
          </div>
        ) : null}
      </div>
    </div>
  );
}
