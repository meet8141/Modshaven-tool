'use client';

import { AnimatePresence } from 'framer-motion';
import {
  CheckCircle2,
  ExternalLink,
  Globe,
  Shield,
  ShieldCheck,
  Sparkles,
  Trash2,
  UploadCloud,
} from 'lucide-react';
import Image from 'next/image';
import Link from 'next/link';
import { useRouter } from 'next/navigation';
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
import { UploadProgressCard } from '@/components/ui/progress-card';
import { formatBytes, formatDate } from '@/lib/format';
import { DEFAULT_MOD_CATEGORIES } from '@/lib/mods/types';
import type {
  SiteGame,
  SitePublishResult,
  SitePublishStage,
} from '@/lib/publish/site';
import type { VirusTotalScanResult, VirusTotalStage } from '@/lib/virustotal';

interface ModImageItem {
  id: string;
  src: string;
  label: string;
  source: 'zip' | 'local';
  zipEntryPath?: string;
  file?: File;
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

  const trailing = buffer.trim();
  if (trailing) {
    onEvent(JSON.parse(trailing) as T);
  }
}

export function ModDetailView({ params }: { params: Promise<{ id: string }> }) {
  const { id } = use(params);
  const router = useRouter();

  const [detail, setDetail] = useState<ModDetailResponse | null>(null);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState<string | null>(null);
  const [deleteOpen, setDeleteOpen] = useState(false);
  const [deleting, setDeleting] = useState(false);
  const [deleteError, setDeleteError] = useState<string | null>(null);

  // Editable form state (empty if info is absent)
  const [allImages, setAllImages] = useState<ModImageItem[]>([]);
  const [mainImageId, setMainImageId] = useState<string | null>(null);
  const [secondaryImageIds, setSecondaryImageIds] = useState<string[]>([]);
  const [imageModalOpen, setImageModalOpen] = useState(false);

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
  const [secondaryDropActive, setSecondaryDropActive] = useState(false);
  const [modalDropActive, setModalDropActive] = useState(false);
  const [dragOverImageId, setDragOverImageId] = useState<string | null>(null);

  // Direct R2 & VirusTotal states
  const [r2Uploaded, setR2Uploaded] = useState(false);
  const [r2Uploading, setR2Uploading] = useState(false);
  const [r2Progress, setR2Progress] = useState(0);
  const [r2UploadStatus, setR2UploadStatus] = useState<
    'uploading' | 'complete' | 'error' | null
  >(null);
  const [r2Error, setR2Error] = useState<string | null>(null);
  const [vtScanning, setVtScanning] = useState(false);
  const [vtProgress, setVtProgress] = useState(0);
  const [vtScanStatus, setVtScanStatus] = useState<
    'uploading' | 'complete' | 'error' | null
  >(null);
  const [vtStage, setVtStage] = useState<VirusTotalStage | null>(null);
  const [vtResult, setVtResult] = useState<VirusTotalScanResult | null>(null);
  const [vtError, setVtError] = useState<string | null>(null);
  const [selectedGeminiModel, setSelectedGeminiModel] = useState('');
  const [aiGenerating, setAiGenerating] = useState(false);
  const [aiError, setAiError] = useState<string | null>(null);
  const [aiUsedModel, setAiUsedModel] = useState<string | null>(null);
  const [copiedField, setCopiedField] = useState<'download' | 'vt' | null>(null);

  // Site publish states
  const [game, setGame] = useState<SiteGame>('BeamNG.drive');
  const [sitePublishing, setSitePublishing] = useState(false);
  const [siteProgress, setSiteProgress] = useState(0);
  const [sitePublishStatus, setSitePublishStatus] = useState<
    'uploading' | 'complete' | 'error' | null
  >(null);
  const [siteStage, setSiteStage] = useState<SitePublishStage | null>(null);
  const [siteStageDetail, setSiteStageDetail] = useState<string | null>(null);
  const [siteResult, setSiteResult] = useState<SitePublishResult | null>(null);
  const [siteError, setSiteError] = useState<string | null>(null);

  const fileInputRef = useRef<HTMLInputElement | null>(null);
  const objectUrlsRef = useRef<string[]>([]);
  const r2AbortRef = useRef<AbortController | null>(null);
  const vtAbortRef = useRef<AbortController | null>(null);
  const siteAbortRef = useRef<AbortController | null>(null);

  useEffect(() => {
    const urls = objectUrlsRef.current;
    return () => {
      r2AbortRef.current?.abort();
      vtAbortRef.current?.abort();
      siteAbortRef.current?.abort();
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
      zipEntryPath: entryPath,
    }));
    setAllImages(zipImages);
    setMainImageId(null);
    setSecondaryImageIds([]);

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
    setVtProgress(0);
    setVtScanStatus(null);
    setVtStage(null);
    setR2Error(null);
    setR2Progress(0);
    setR2UploadStatus(null);
    setVtError(null);
    setSelectedGeminiModel(payload.gemini?.models?.[0] ?? '');
    setAiError(null);
    setAiUsedModel(null);
    setGame('BeamNG.drive');
    setSitePublishing(false);
    setSiteProgress(0);
    setSitePublishStatus(null);
    setSiteStage(null);
    setSiteStageDetail(null);
    setSiteResult(null);
    setSiteError(null);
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

  useEffect(() => {
    if (!imageModalOpen) return;
    function onKeyDown(event: KeyboardEvent) {
      if (event.key === 'Escape') {
        setImageModalOpen(false);
      }
    }
    window.addEventListener('keydown', onKeyDown);
    return () => window.removeEventListener('keydown', onKeyDown);
  }, [imageModalOpen]);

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

  const hasUnsavedWork = useMemo(() => {
    if (!detail || siteResult) return false;
    return (
      Boolean(mainImageId) ||
      secondaryImageIds.length > 0 ||
      name !== (detail.info.extractedTitle ?? '') ||
      author !== (detail.info.author ?? '') ||
      description !== (detail.info.description ?? '')
    );
  }, [
    detail,
    siteResult,
    mainImageId,
    secondaryImageIds.length,
    name,
    author,
    description,
  ]);

  useEffect(() => {
    if (!hasUnsavedWork) return;
    function onBeforeUnload(event: BeforeUnloadEvent) {
      event.preventDefault();
      event.returnValue = '';
    }
    window.addEventListener('beforeunload', onBeforeUnload);
    return () => window.removeEventListener('beforeunload', onBeforeUnload);
  }, [hasUnsavedWork]);

  const categoryOptions = useMemo(
    () =>
      mergeOptions(
        [...DEFAULT_MOD_CATEGORIES, ...(detail?.fieldOptions.categories ?? [])],
        category
      ),
    [detail, category]
  );

  const brandOptions = useMemo(
    () => mergeOptions(detail?.fieldOptions.brands ?? [], brand),
    [detail, brand]
  );

  const mainImage = useMemo(
    () => allImages.find((img) => img.id === mainImageId) ?? null,
    [allImages, mainImageId]
  );

  const secondaryImages = useMemo(
    () =>
      secondaryImageIds
        .map((sid) => allImages.find((img) => img.id === sid))
        .filter((item): item is ModImageItem => Boolean(item)),
    [allImages, secondaryImageIds]
  );

  const readinessChecks = useMemo(() => {
    const trimmedName = name.trim();
    const trimmedAuthor = author.trim();
    const trimmedCategory = category.trim();
    const trimmedBrand = brand.trim();
    const trimmedDescription = description.trim();
    const trimmedDownload = downloadLink.trim();
    let hasValidDownloadUrl = false;
    if (trimmedDownload) {
      try {
        const parsed = new URL(trimmedDownload);
        hasValidDownloadUrl =
          parsed.protocol === 'http:' || parsed.protocol === 'https:';
      } catch {
        hasValidDownloadUrl = false;
      }
    }

    return [
      { label: 'Main image', ready: Boolean(mainImage) },
      {
        label: 'Name (3+ chars)',
        ready: trimmedName.length >= 3 && trimmedName.length <= 120,
      },
      {
        label: 'Author',
        ready: trimmedAuthor.length > 0 && trimmedAuthor.length <= 80,
      },
      { label: 'Category', ready: trimmedCategory.length > 0 },
      { label: 'Brand', ready: trimmedBrand.length > 0 },
      {
        label: 'Description (20+ chars)',
        ready: trimmedDescription.length >= 20,
      },
      { label: 'Download link (R2)', ready: hasValidDownloadUrl },
    ];
  }, [mainImage, name, author, category, brand, description, downloadLink]);

  const allPublishRequirementsMet = readinessChecks.every((item) => item.ready);
  const missingPublishLabels = readinessChecks
    .filter((item) => !item.ready)
    .map((item) => item.label);

  const addLocalFiles = useCallback(
    (fileList: FileList | null, target: 'main' | 'secondary' | 'modal') => {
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
          file,
        };
      });

      setAllImages((prev) => [...prev, ...newItems]);

      if (target === 'main') {
        const [first, ...rest] = newItems;
        const previousMain = mainImageId;
        setMainImageId(first.id);
        setSecondaryImageIds((prev) => {
          const next = previousMain ? [previousMain, ...prev] : [...prev];
          return [...next, ...rest.map((item) => item.id)];
        });
      } else if (target === 'secondary') {
        setSecondaryImageIds((prev) => [...prev, ...newItems.map((item) => item.id)]);
      } else {
        setImageModalOpen(true);
      }
    },
    [mainImageId]
  );

  const selectAsMain = useCallback(
    (imageId: string) => {
      if (mainImageId === imageId) return;
      const prevMain = mainImageId;
      const wasInSecondary = secondaryImageIds.includes(imageId);

      setMainImageId(imageId);
      setSecondaryImageIds((prev) => {
        const withoutTarget = prev.filter((idItem) => idItem !== imageId);
        if (wasInSecondary && prevMain) {
          return [prevMain, ...withoutTarget];
        }
        return withoutTarget;
      });
    },
    [mainImageId, secondaryImageIds]
  );

  const toggleSecondary = useCallback(
    (imageId: string) => {
      if (mainImageId === imageId) {
        setMainImageId(null);
      }
      setSecondaryImageIds((prev) =>
        prev.includes(imageId)
          ? prev.filter((idItem) => idItem !== imageId)
          : [...prev, imageId]
      );
    },
    [mainImageId]
  );

  const removeFromSecondary = useCallback((imageId: string) => {
    setSecondaryImageIds((prev) => prev.filter((idItem) => idItem !== imageId));
  }, []);

  const deleteCustomImage = useCallback((imageId: string) => {
    setAllImages((prev) => prev.filter((item) => item.id !== imageId));
    setMainImageId((prev) => (prev === imageId ? null : prev));
    setSecondaryImageIds((prev) => prev.filter((idItem) => idItem !== imageId));
  }, []);

  const reorderSecondaryImages = useCallback((sourceId: string, targetId: string) => {
    if (sourceId === targetId) return;
    setSecondaryImageIds((prev) => {
      const fromIndex = prev.indexOf(sourceId);
      const toIndex = prev.indexOf(targetId);
      if (fromIndex < 0 || toIndex < 0) return prev;
      const next = [...prev];
      const [moved] = next.splice(fromIndex, 1);
      next.splice(toIndex, 0, moved);
      return next;
    });
  }, []);

  function handleMainDrop(event: DragEvent<HTMLDivElement>) {
    event.preventDefault();
    setMainDropActive(false);

    if (event.dataTransfer.files && event.dataTransfer.files.length > 0) {
      addLocalFiles(event.dataTransfer.files, 'main');
      return;
    }

    const droppedId = draggedImageId || event.dataTransfer.getData('text/plain');
    if (droppedId) {
      selectAsMain(droppedId);
    }
    setDraggedImageId(null);
  }

  function handleSecondaryDrop(event: DragEvent<HTMLDivElement>) {
    event.preventDefault();
    setSecondaryDropActive(false);
    setDragOverImageId(null);

    if (event.dataTransfer.files && event.dataTransfer.files.length > 0) {
      addLocalFiles(event.dataTransfer.files, 'secondary');
      return;
    }

    const droppedId = draggedImageId || event.dataTransfer.getData('text/plain');
    if (droppedId) {
      if (droppedId === mainImageId) {
        setMainImageId(secondaryImageIds[0] ?? null);
        setSecondaryImageIds((prev) => {
          const rest = prev.slice(1);
          return rest.includes(droppedId) ? rest : [...rest, droppedId];
        });
      } else if (!secondaryImageIds.includes(droppedId)) {
        setSecondaryImageIds((prev) => [...prev, droppedId]);
      }
    }
    setDraggedImageId(null);
  }

  function handleSecondaryCardDrop(event: DragEvent<HTMLDivElement>, targetId: string) {
    event.preventDefault();
    event.stopPropagation();
    setDragOverImageId(null);

    if (event.dataTransfer.files && event.dataTransfer.files.length > 0) {
      addLocalFiles(event.dataTransfer.files, 'secondary');
      return;
    }

    const sourceId = draggedImageId || event.dataTransfer.getData('text/plain');
    if (sourceId) {
      if (sourceId === mainImageId) {
        selectAsMain(targetId);
      } else {
        reorderSecondaryImages(sourceId, targetId);
      }
    }
    setDraggedImageId(null);
  }

  async function handleUploadToR2() {
    if (!detail) return;
    r2AbortRef.current?.abort();
    const controller = new AbortController();
    r2AbortRef.current = controller;

    setR2Uploading(true);
    setR2Error(null);
    setR2Progress(0);
    setR2UploadStatus('uploading');

    try {
      const response = await fetch(
        `/api/mods/${encodeURIComponent(detail.id)}/r2?stream=1`,
        {
          method: 'POST',
          signal: controller.signal,
        }
      );

      if (!response.ok) {
        const payload = (await response.json().catch(() => ({}))) as {
          error?: string;
        };
        throw new Error(payload.error || `R2 upload failed (${response.status})`);
      }

      let completedUrl: string | null = null;

      await readNdjsonStream<
        | { type: 'progress'; loaded: number; total: number; progress: number }
        | { type: 'complete'; publicUrl: string }
        | { type: 'error'; error: string }
      >(response, (event) => {
        if (event.type === 'progress') {
          setR2Progress(event.progress);
        } else if (event.type === 'complete') {
          completedUrl = event.publicUrl;
          setR2Progress(100);
          setR2UploadStatus('complete');
          setDownloadLink(event.publicUrl);
          setR2Uploaded(true);
        } else if (event.type === 'error') {
          throw new Error(event.error);
        }
      });

      if (!completedUrl && !controller.signal.aborted) {
        throw new Error('R2 upload did not complete.');
      }
    } catch (err) {
      if (controller.signal.aborted || (err instanceof Error && err.name === 'AbortError')) {
        setR2UploadStatus(null);
        setR2Progress(0);
        return;
      }
      setR2UploadStatus('error');
      setR2Error(err instanceof Error ? err.message : 'Failed to upload to R2.');
    } finally {
      if (r2AbortRef.current === controller) {
        r2AbortRef.current = null;
      }
      setR2Uploading(false);
    }
  }

  function handleCancelR2Upload() {
    r2AbortRef.current?.abort();
    setR2Uploading(false);
    setR2UploadStatus(null);
    setR2Progress(0);
  }

  async function handleScanVirusTotal() {
    if (!detail) return;
    vtAbortRef.current?.abort();
    const controller = new AbortController();
    vtAbortRef.current = controller;

    setVtScanning(true);
    setVtError(null);
    setVtResult(null);
    setVtProgress(0);
    setVtStage('hashing');
    setVtScanStatus('uploading');

    try {
      const response = await fetch(
        `/api/mods/${encodeURIComponent(detail.id)}/virustotal?stream=1`,
        {
          method: 'POST',
          signal: controller.signal,
        }
      );

      if (!response.ok) {
        const payload = (await response.json().catch(() => ({}))) as {
          error?: string;
        };
        throw new Error(payload.error || `VirusTotal scan failed (${response.status})`);
      }

      let completed = false;

      await readNdjsonStream<
        | { type: 'progress'; stage: VirusTotalStage; progress: number }
        | ({ type: 'complete' } & VirusTotalScanResult)
        | { type: 'error'; error: string }
      >(response, (event) => {
        if (event.type === 'progress') {
          setVtStage(event.stage);
          setVtProgress(event.progress);
        } else if (event.type === 'complete') {
          completed = true;
          setVtStage('complete');
          setVtProgress(100);
          setVtScanStatus('complete');
          setVirustotalLink(event.link);
          setVtResult(event);
        } else if (event.type === 'error') {
          throw new Error(event.error);
        }
      });

      if (!completed && !controller.signal.aborted) {
        throw new Error('VirusTotal scan did not complete.');
      }
    } catch (err) {
      if (controller.signal.aborted || (err instanceof Error && err.name === 'AbortError')) {
        setVtScanStatus(null);
        setVtStage(null);
        setVtProgress(0);
        return;
      }
      setVtScanStatus('error');
      setVtError(
        err instanceof Error ? err.message : 'Failed to scan mod on VirusTotal.'
      );
    } finally {
      if (vtAbortRef.current === controller) {
        vtAbortRef.current = null;
      }
      setVtScanning(false);
    }
  }

  function handleCancelVtScan() {
    vtAbortRef.current?.abort();
    setVtScanning(false);
    setVtScanStatus(null);
    setVtStage(null);
    setVtProgress(0);
  }

  async function handleGenerateDescription() {
    if (!detail) return;
    setAiGenerating(true);
    setAiError(null);
    setAiUsedModel(null);

    try {
      const response = await fetch(
        `/api/mods/${encodeURIComponent(detail.id)}/description`,
        {
          method: 'POST',
          headers: { 'Content-Type': 'application/json' },
          body: JSON.stringify({
            name,
            author,
            category,
            brand,
            existingDescription: description,
            model: selectedGeminiModel || undefined,
            previewEntry: mainImage?.zipEntryPath,
          }),
        }
      );

      const payload = (await response.json()) as {
        description?: string;
        model?: string;
        error?: string;
      };

      if (!response.ok || !payload.description) {
        throw new Error(payload.error || `AI generation failed (${response.status})`);
      }

      setDescription(payload.description);
      setAiUsedModel(payload.model ?? selectedGeminiModel ?? null);
    } catch (err) {
      setAiError(
        err instanceof Error ? err.message : 'Failed to generate description with AI.'
      );
    } finally {
      setAiGenerating(false);
    }
  }

  async function handleConfirmDelete() {
    if (!detail) return;
    setDeleting(true);
    setDeleteError(null);
    try {
      const response = await fetch(`/api/mods/${encodeURIComponent(detail.id)}`, {
        method: 'DELETE',
      });
      const payload = (await response.json().catch(() => ({}))) as { error?: string };
      if (!response.ok) {
        throw new Error(payload.error || `Delete failed (${response.status})`);
      }
      router.push('/');
      router.refresh();
    } catch (err) {
      setDeleteError(err instanceof Error ? err.message : 'Failed to delete local file.');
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

  async function handlePublishToSite() {
    if (!detail) return;
    siteAbortRef.current?.abort();
    const controller = new AbortController();
    siteAbortRef.current = controller;

    setSitePublishing(true);
    setSiteError(null);
    setSiteResult(null);
    setSiteProgress(0);
    setSiteStage('authenticating');
    setSiteStageDetail('Preparing mod payload…');
    setSitePublishStatus('uploading');

    try {
      const formData = new FormData();
      formData.set('name', name);
      formData.set('author', author);
      formData.set('game', game);
      formData.set('brand', brand);
      formData.set('modType', category);
      formData.set('description', description);
      formData.set('downloadLink', downloadLink);
      formData.set('virustotalLink', virustotalLink);

      if (mainImage) {
        if (mainImage.source === 'local' && mainImage.file) {
          formData.set('mainImageFile', mainImage.file, mainImage.file.name);
        } else if (mainImage.zipEntryPath) {
          formData.set('mainZipEntry', mainImage.zipEntryPath);
        }
      }

      const secondaryManifest: Array<
        { kind: 'zip'; entryPath: string } | { kind: 'file'; index: number }
      > = [];
      let fileIndex = 0;
      for (const img of secondaryImages) {
        if (img.source === 'local' && img.file) {
          formData.append('secondaryFiles', img.file, img.file.name);
          secondaryManifest.push({ kind: 'file', index: fileIndex });
          fileIndex += 1;
        } else if (img.zipEntryPath) {
          secondaryManifest.push({ kind: 'zip', entryPath: img.zipEntryPath });
        }
      }
      formData.set('secondaryManifest', JSON.stringify(secondaryManifest));

      const response = await fetch(
        `/api/mods/${encodeURIComponent(detail.id)}/publish?stream=1`,
        {
          method: 'POST',
          body: formData,
          signal: controller.signal,
        }
      );

      if (!response.ok) {
        const payload = (await response.json().catch(() => ({}))) as {
          error?: string;
        };
        throw new Error(payload.error || `Site upload failed (${response.status})`);
      }

      let completed = false;

      await readNdjsonStream<
        | { type: 'progress'; stage: SitePublishStage; progress: number; detail?: string }
        | ({ type: 'complete' } & SitePublishResult)
        | { type: 'error'; error: string }
      >(response, (event) => {
        if (event.type === 'progress') {
          setSiteStage(event.stage);
          setSiteProgress(event.progress);
          setSiteStageDetail(event.detail ?? null);
        } else if (event.type === 'complete') {
          completed = true;
          setSiteStage('complete');
          setSiteProgress(100);
          setSitePublishStatus('complete');
          setSiteStageDetail('Mod published to modshaven.com!');
          setSiteResult(event);
          setDetail((prev) => (prev ? { ...prev, inDatabase: true } : prev));
        } else if (event.type === 'error') {
          throw new Error(event.error);
        }
      });

      if (!completed && !controller.signal.aborted) {
        throw new Error('Site upload did not complete.');
      }
    } catch (err) {
      if (controller.signal.aborted || (err instanceof Error && err.name === 'AbortError')) {
        setSitePublishStatus(null);
        setSiteStage(null);
        setSiteStageDetail(null);
        setSiteProgress(0);
        return;
      }
      setSitePublishStatus('error');
      setSiteError(
        err instanceof Error ? err.message : 'Failed to upload mod to site.'
      );
    } finally {
      if (siteAbortRef.current === controller) {
        siteAbortRef.current = null;
      }
      setSitePublishing(false);
    }
  }

  function handleCancelSitePublish() {
    siteAbortRef.current?.abort();
    setSitePublishing(false);
    setSitePublishStatus(null);
    setSiteStage(null);
    setSiteStageDetail(null);
    setSiteProgress(0);
  }

  return (
    <div className="bg-[var(--md-sys-color-background)] text-[var(--md-sys-color-on-background)]">
      <div className="mx-auto flex w-full max-w-6xl flex-col gap-6 px-6 py-8">
        {/* Top bar */}
        <header className="flex flex-wrap items-center justify-between gap-3 border-b border-[var(--md-sys-color-outline-variant)] pb-5">
          <div className="flex min-w-0 items-center gap-3">
            <Link
              href="/"
              className="inline-flex h-9 items-center gap-1.5 rounded-full px-3 text-sm text-[var(--md-sys-color-on-surface-variant)] transition-colors hover:bg-white/[0.08] hover:text-[var(--md-sys-color-on-surface)]"
            >
              <span aria-hidden="true">←</span>
              <span>Local Mods</span>
            </Link>
            {detail && (
              <>
                <span className="text-[var(--md-sys-color-outline)]">/</span>
                <code className="truncate font-mono text-sm font-medium text-[var(--md-sys-color-on-surface)]">
                  {detail.fileName}
                </code>
                <span className="hidden font-mono text-xs text-[var(--md-sys-color-on-surface-variant)] sm:inline">
                  {formatBytes(detail.sizeBytes)} • {formatDate(detail.modifiedAt)}
                </span>
              </>
            )}
          </div>

          {detail && (
            <div className="flex items-center gap-2">
              {r2Uploaded && (
                <span className="rounded-full bg-[var(--md-sys-color-primary-container)] px-3 py-1 font-mono text-[11px] font-medium text-[var(--md-sys-color-on-primary-container)]">
                  In R2
                </span>
              )}
              {detail.inDatabase ? (
                <span className="rounded-full bg-[var(--md-sys-color-success-container)] px-3 py-1 font-mono text-[11px] font-medium text-[var(--md-sys-color-on-success-container)]">
                  In DB
                </span>
              ) : (
                <span className="rounded-full bg-[var(--md-sys-color-warning-container)] px-3 py-1 font-mono text-[11px] font-medium text-[var(--md-sys-color-on-warning-container)]">
                  Not in DB
                </span>
              )}
              <button
                type="button"
                onClick={() => {
                  setDeleteError(null);
                  setDeleteOpen(true);
                }}
                className="inline-flex h-8 items-center gap-1.5 rounded-full bg-[var(--md-sys-color-error-container)]/70 px-3 font-mono text-[11px] font-medium text-[var(--md-sys-color-on-error-container)] transition-all hover:bg-[var(--md-sys-color-error-container)]"
              >
                <Trash2 className="h-3 w-3" />
                <span>Delete Local</span>
              </button>
            </div>
          )}
        </header>

        {loading ? (
          <div className="grid grid-cols-1 gap-6 lg:grid-cols-[3fr_2fr]">
            <div className="h-96 animate-pulse rounded-3xl border border-[var(--md-sys-color-outline-variant)]/60 bg-[var(--md-sys-color-surface-container)]" />
            <div className="h-96 animate-pulse rounded-3xl border border-[var(--md-sys-color-outline-variant)]/60 bg-[var(--md-sys-color-surface-container)]" />
          </div>
        ) : error ? (
          <div className="rounded-2xl border border-[var(--md-sys-color-error)]/40 bg-[var(--md-sys-color-error-container)]/40 p-5 text-sm text-[var(--md-sys-color-on-error-container)]">
            <p className="font-medium">Unable to load mod</p>
            <p className="mt-1 font-mono text-xs opacity-90">{error}</p>
          </div>
        ) : detail ? (
          <div className="grid grid-cols-1 items-start gap-6 lg:grid-cols-[3fr_2fr]">
            {/* Left 60%: Images + Publish to Mods Haven */}
            <div className="flex flex-col gap-6">
              <section className="rounded-3xl border border-[var(--md-sys-color-outline-variant)]/70 bg-[var(--md-sys-color-surface-container)] p-6">
                <div className="flex flex-wrap items-center justify-between gap-3">
                  <div>
                    <div className="flex items-center gap-2">
                      <span className="rounded-full bg-[var(--md-sys-color-primary-container)] px-2.5 py-0.5 font-mono text-[10px] font-medium text-[var(--md-sys-color-on-primary-container)]">
                        Step 1
                      </span>
                      <h2 className="text-base font-medium text-[var(--md-sys-color-on-surface)]">
                        Images <span className="text-[var(--md-sys-color-error)]">*</span>
                      </h2>
                    </div>
                    <p className="mt-1 text-xs text-[var(--md-sys-color-on-surface-variant)]">
                      Drag between Main and Secondary, drop local files, or open Select to
                      choose from all {allImages.length} images.
                    </p>
                  </div>

                  <div className="flex items-center gap-2">
                    <input
                      ref={fileInputRef}
                      type="file"
                      accept="image/png,image/jpeg,image/webp"
                      multiple
                      className="hidden"
                      onChange={(event) => {
                        addLocalFiles(event.target.files, 'modal');
                        event.target.value = '';
                      }}
                    />
                    <button
                      type="button"
                      onClick={() => fileInputRef.current?.click()}
                      className="h-9 rounded-full border border-[var(--md-sys-color-outline-variant)] bg-[var(--md-sys-color-surface-container-low)] px-4 text-xs font-medium text-[var(--md-sys-color-on-surface)] transition-colors hover:bg-[var(--md-sys-color-surface-container-high)]"
                    >
                      + Add Custom Image
                    </button>
                    <button
                      type="button"
                      onClick={() => setImageModalOpen(true)}
                      className="h-9 rounded-full bg-[var(--md-sys-color-primary)] px-4 text-xs font-medium text-[var(--md-sys-color-on-primary)] transition-all hover:brightness-105"
                    >
                      Select Images ({allImages.length})
                    </button>
                  </div>
                </div>

                <div className="mt-4 grid grid-cols-1 gap-4 sm:grid-cols-2">
                  {/* Left Square Panel: Main Image */}
                  <div
                    onDragOver={(event) => {
                      event.preventDefault();
                      setMainDropActive(true);
                    }}
                    onDragLeave={() => setMainDropActive(false)}
                    onDrop={handleMainDrop}
                    className={`flex aspect-square flex-col rounded-2xl border p-3 transition-colors ${mainDropActive
                      ? 'border-[var(--md-sys-color-primary)] bg-[var(--md-sys-color-primary-container)]/20'
                      : 'border-[var(--md-sys-color-outline-variant)]/70 bg-[var(--md-sys-color-surface-container-lowest)]'
                      }`}
                  >
                    <div className="mb-2 flex items-center justify-between">
                      <span className="font-mono text-[11px] uppercase tracking-wider text-[var(--md-sys-color-on-surface-variant)]">
                        Main Image
                      </span>
                      <div className="flex items-center gap-2">
                        {!mainImage && allImages.length > 0 && (
                          <button
                            type="button"
                            onClick={() => selectAsMain(allImages[0].id)}
                            className="font-mono text-[11px] text-[var(--md-sys-color-primary)] hover:underline"
                          >
                            Use 1st image
                          </button>
                        )}
                        {mainImage && (
                          <button
                            type="button"
                            onClick={() => setMainImageId(null)}
                            className="font-mono text-[11px] text-[var(--md-sys-color-on-surface-variant)] transition-colors hover:text-[var(--md-sys-color-error)]"
                          >
                            Clear
                          </button>
                        )}
                      </div>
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
                        className="relative min-h-0 flex-1 cursor-grab overflow-hidden rounded-xl border border-[var(--md-sys-color-outline-variant)]/50 bg-black active:cursor-grabbing"
                      >
                        <Image
                          unoptimized
                          src={mainImage.src}
                          alt={mainImage.label}
                          fill
                          className="object-cover"
                        />
                        <div className="absolute inset-x-0 bottom-0 bg-gradient-to-t from-black/85 to-transparent px-3 py-2">
                          <p className="truncate font-mono text-[11px] text-white">
                            {mainImage.label}
                          </p>
                        </div>
                      </div>
                    ) : (
                      <button
                        type="button"
                        onClick={() => setImageModalOpen(true)}
                        className="flex min-h-0 flex-1 items-center justify-center rounded-xl border border-dashed border-[var(--md-sys-color-outline-variant)] px-4 text-center text-xs text-[var(--md-sys-color-on-surface-variant)] transition-colors hover:border-[var(--md-sys-color-primary)] hover:text-[var(--md-sys-color-on-surface)]"
                      >
                        Drop an image here or click Select Images
                      </button>
                    )}
                  </div>

                  {/* Right Square Panel: Secondary Image(s) */}
                  <div
                    onDragOver={(event) => {
                      event.preventDefault();
                      setSecondaryDropActive(true);
                    }}
                    onDragLeave={() => setSecondaryDropActive(false)}
                    onDrop={handleSecondaryDrop}
                    className={`flex aspect-square flex-col rounded-2xl border p-3 transition-colors ${secondaryDropActive
                      ? 'border-[var(--md-sys-color-primary)] bg-[var(--md-sys-color-primary-container)]/20'
                      : 'border-[var(--md-sys-color-outline-variant)]/70 bg-[var(--md-sys-color-surface-container-lowest)]'
                      }`}
                  >
                    <div className="mb-2 flex items-center justify-between">
                      <span className="font-mono text-[11px] uppercase tracking-wider text-[var(--md-sys-color-on-surface-variant)]">
                        Secondary Image ({secondaryImages.length})
                      </span>
                      {secondaryImages.length > 0 && (
                        <button
                          type="button"
                          onClick={() => setSecondaryImageIds([])}
                          className="font-mono text-[11px] text-[var(--md-sys-color-on-surface-variant)] transition-colors hover:text-[var(--md-sys-color-error)]"
                        >
                          Clear
                        </button>
                      )}
                    </div>

                    {secondaryImages.length === 0 ? (
                      <button
                        type="button"
                        onClick={() => setImageModalOpen(true)}
                        className="flex min-h-0 flex-1 items-center justify-center rounded-xl border border-dashed border-[var(--md-sys-color-outline-variant)] px-4 text-center text-xs text-[var(--md-sys-color-on-surface-variant)] transition-colors hover:border-[var(--md-sys-color-primary)] hover:text-[var(--md-sys-color-on-surface)]"
                      >
                        Drop images here or click Select Images
                      </button>
                    ) : secondaryImages.length === 1 ? (
                      <div
                        draggable
                        onDragStart={(event) => {
                          setDraggedImageId(secondaryImages[0].id);
                          event.dataTransfer.setData('text/plain', secondaryImages[0].id);
                        }}
                        onDragEnd={() => {
                          setDraggedImageId(null);
                          setDragOverImageId(null);
                        }}
                        className="relative min-h-0 flex-1 cursor-grab overflow-hidden rounded-xl border border-[var(--md-sys-color-outline-variant)]/50 bg-black active:cursor-grabbing"
                      >
                        <Image
                          unoptimized
                          src={secondaryImages[0].src}
                          alt={secondaryImages[0].label}
                          fill
                          className="object-cover"
                        />
                        <div className="absolute inset-x-0 bottom-0 flex items-center justify-between gap-2 bg-gradient-to-t from-black/90 via-black/60 to-transparent px-3 py-2">
                          <p className="truncate font-mono text-[11px] text-white">
                            {secondaryImages[0].label}
                          </p>
                          <div className="flex shrink-0 items-center gap-2">
                            <button
                              type="button"
                              onClick={() => selectAsMain(secondaryImages[0].id)}
                              className="rounded-full bg-black/75 px-2.5 py-0.5 font-mono text-[10px] text-white hover:bg-black"
                            >
                              Make Main
                            </button>
                            <button
                              type="button"
                              onClick={() => removeFromSecondary(secondaryImages[0].id)}
                              className="font-mono text-xs text-white/80 hover:text-[var(--md-sys-color-error)]"
                            >
                              ×
                            </button>
                          </div>
                        </div>
                      </div>
                    ) : (
                      <div className="grid min-h-0 flex-1 grid-cols-2 content-start gap-2 overflow-y-auto pr-0.5">
                        {secondaryImages.map((img) => (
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
                            onDrop={(event) => handleSecondaryCardDrop(event, img.id)}
                            onDragEnd={() => {
                              setDraggedImageId(null);
                              setDragOverImageId(null);
                            }}
                            className={`flex cursor-grab flex-col overflow-hidden rounded-xl border bg-[var(--md-sys-color-surface-container)] transition-colors active:cursor-grabbing ${dragOverImageId === img.id
                              ? 'border-[var(--md-sys-color-primary)]'
                              : 'border-[var(--md-sys-color-outline-variant)]/60 hover:border-[var(--md-sys-color-outline)]'
                              }`}
                          >
                            <div className="relative aspect-square w-full">
                              <Image
                                unoptimized
                                src={img.src}
                                alt={img.label}
                                fill
                                className="object-cover"
                              />
                            </div>
                            <div className="flex items-center justify-between gap-1 border-t border-[var(--md-sys-color-outline-variant)]/50 px-2 py-1">
                              <button
                                type="button"
                                onClick={() => selectAsMain(img.id)}
                                className="font-mono text-[10px] text-[var(--md-sys-color-on-surface-variant)] transition-colors hover:text-[var(--md-sys-color-primary)]"
                              >
                                Make Main
                              </button>
                              <button
                                type="button"
                                onClick={() => removeFromSecondary(img.id)}
                                className="font-mono text-[10px] text-[var(--md-sys-color-outline)] transition-colors hover:text-[var(--md-sys-color-error)]"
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

              {/* 6. Publish to Mods Haven */}
              <section className="rounded-3xl border border-[var(--md-sys-color-outline-variant)]/70 bg-[var(--md-sys-color-surface-container)] p-6">
                <div className="flex flex-col gap-4">
                  <div className="flex flex-wrap items-center justify-between gap-2">
                    <div>
                      <div className="flex items-center gap-2">
                        <span className="rounded-full bg-[var(--md-sys-color-primary-container)] px-2.5 py-0.5 font-mono text-[10px] font-medium text-[var(--md-sys-color-on-primary-container)]">
                          Step 4
                        </span>
                        <h2 className="text-base font-medium text-[var(--md-sys-color-on-surface)]">
                          Publish to Mods Haven
                        </h2>
                      </div>
                      <p className="mt-1 text-xs text-[var(--md-sys-color-on-surface-variant)]">
                        Uploads selected images and submits metadata directly to{' '}
                        <code className="font-mono text-[var(--md-sys-color-on-surface)]">modshaven.com</code>.
                      </p>
                    </div>
                    <span
                      className={`rounded-full px-3 py-1 font-mono text-[11px] font-medium ${detail.site.configured
                        ? 'bg-[var(--md-sys-color-success-container)] text-[var(--md-sys-color-on-success-container)]'
                        : 'bg-[var(--md-sys-color-warning-container)] text-[var(--md-sys-color-on-warning-container)]'
                        }`}
                    >
                      {detail.site.configured ? 'Site Auth Ready' : 'Missing Site Auth'}
                    </span>
                  </div>

                  <div className="grid grid-cols-1 gap-3 sm:grid-cols-2">
                    <label className="flex flex-col gap-1.5">
                      <span className="text-xs font-medium text-[var(--md-sys-color-on-surface-variant)]">
                        Game
                      </span>
                      <select
                        value={game}
                        onChange={(event) => setGame(event.target.value as SiteGame)}
                        disabled={sitePublishing}
                        className="h-10 rounded-xl border border-[var(--md-sys-color-outline-variant)] bg-[var(--md-sys-color-surface-container-lowest)] px-3.5 text-sm text-[var(--md-sys-color-on-surface)] focus:border-[var(--md-sys-color-primary)] focus:outline-none disabled:opacity-50"
                      >
                        <option value="BeamNG.drive">BeamNG.drive</option>
                        <option value="Assetto Corsa">Assetto Corsa</option>
                      </select>
                    </label>

                    <div className="flex flex-col justify-end">
                      <button
                        type="button"
                        onClick={() => void handlePublishToSite()}
                        disabled={
                          sitePublishing ||
                          !detail.site.configured ||
                          !allPublishRequirementsMet
                        }
                        className="inline-flex h-10 w-full items-center justify-center gap-2 rounded-full bg-[var(--md-sys-color-primary)] px-5 text-xs font-medium text-[var(--md-sys-color-on-primary)] transition-all hover:brightness-105 disabled:cursor-not-allowed disabled:opacity-40"
                      >
                        <Globe className="h-4 w-4" />
                        <span>
                          {sitePublishing ? 'Uploading to Site…' : 'Upload to Site'}
                        </span>
                      </button>
                    </div>
                  </div>

                  {/* Pre-flight readiness checklist */}
                  <div className="rounded-2xl border border-[var(--md-sys-color-outline-variant)]/60 bg-[var(--md-sys-color-surface-container-low)] p-3.5">
                    <div className="flex flex-wrap items-center justify-between gap-2">
                      <span className="font-mono text-[11px] font-medium text-[var(--md-sys-color-on-surface-variant)]">
                        Publish checklist
                      </span>
                      <span className="font-mono text-[11px] text-[var(--md-sys-color-on-surface-variant)]">
                        {allPublishRequirementsMet
                          ? 'Ready to upload'
                          : `${missingPublishLabels.length} remaining`}
                      </span>
                    </div>
                    <div className="mt-2.5 flex flex-wrap gap-1.5">
                      {readinessChecks.map((item) => (
                        <span
                          key={item.label}
                          className={`inline-flex items-center gap-1 rounded-full px-2.5 py-0.5 font-mono text-[11px] ${item.ready
                              ? 'bg-[var(--md-sys-color-success-container)] text-[var(--md-sys-color-on-success-container)]'
                              : 'bg-[var(--md-sys-color-surface-container-high)] text-[var(--md-sys-color-on-surface-variant)]'
                            }`}
                        >
                          <span aria-hidden="true">{item.ready ? '✓' : '○'}</span>
                          <span>{item.label}</span>
                        </span>
                      ))}
                    </div>
                  </div>

                  {!detail.site.configured && (
                    <p className="font-mono text-xs text-[var(--md-sys-color-warning)]">
                      Add SITE_USERNAME and SITE_PASSWORD to .env to enable site uploads.
                    </p>
                  )}

                  <AnimatePresence>
                    {sitePublishStatus !== null && (
                      <UploadProgressCard
                        key="site-publish-progress"
                        fileName={name.trim() || detail.fileName}
                        fileSize={detail.sizeBytes}
                        progress={siteProgress}
                        status={sitePublishStatus}
                        detailText={
                          sitePublishStatus === 'error'
                            ? 'Site upload failed'
                            : siteStageDetail ??
                            (siteStage === 'authenticating'
                              ? 'Signing in to modshaven.com…'
                              : siteStage === 'uploading_images'
                                ? 'Uploading mod images…'
                                : siteStage === 'publishing'
                                  ? 'Submitting mod listing…'
                                  : 'Mod published to modshaven.com')
                        }
                        statusText={
                          sitePublishStatus === 'error'
                            ? 'Failed'
                            : sitePublishStatus === 'complete'
                              ? 'Published'
                              : `${Math.round(siteProgress)}%`
                        }
                        onCancel={handleCancelSitePublish}
                        className="max-w-none"
                        icon={<Globe className="h-7 w-7 animate-pulse text-[var(--md-sys-color-primary)]" />}
                        completeIcon={
                          <CheckCircle2 className="h-7 w-7 text-[var(--md-sys-color-success)]" />
                        }
                      />
                    )}
                  </AnimatePresence>

                  {siteError && (
                    <p role="alert" className="font-mono text-xs text-[var(--md-sys-color-error)]">
                      {siteError}
                    </p>
                  )}

                  {siteResult && (
                    <div
                      role="status"
                      aria-live="polite"
                      className="flex flex-wrap items-center justify-between gap-2 rounded-2xl border border-[var(--md-sys-color-success)]/40 bg-[var(--md-sys-color-success-container)]/40 px-4 py-3"
                    >
                      <span className="font-mono text-xs text-[var(--md-sys-color-on-success-container)]">
                        {siteResult.message}
                      </span>
                      {siteResult.modUrl && (
                        <a
                          href={siteResult.modUrl}
                          target="_blank"
                          rel="noreferrer"
                          className="inline-flex items-center gap-1.5 rounded-full bg-[var(--md-sys-color-primary)] px-3.5 py-1 font-mono text-xs font-medium text-[var(--md-sys-color-on-primary)] transition-all hover:brightness-105"
                        >
                          <span>View on Site</span>
                          <ExternalLink className="h-3 w-3" />
                        </a>
                      )}
                    </div>
                  )}
                </div>
              </section>
            </div>

            {/* Right 40%: All Other Editable Fields */}
            <div className="flex flex-col gap-6">
              {/* 2, 3, 4: Editable Metadata Fields */}
              <section className="rounded-3xl border border-[var(--md-sys-color-outline-variant)]/70 bg-[var(--md-sys-color-surface-container)] p-6">
                <div className="mb-4 flex flex-wrap items-center justify-between gap-2">
                  <div className="flex items-center gap-2">
                    <span className="rounded-full bg-[var(--md-sys-color-secondary-container)] px-2.5 py-0.5 font-mono text-[10px] font-medium text-[var(--md-sys-color-on-secondary-container)]">
                      Step 2
                    </span>
                    <h2 className="text-base font-medium text-[var(--md-sys-color-on-surface)]">
                      Mod Details
                    </h2>
                  </div>
                  <span className="rounded-full bg-[var(--md-sys-color-surface-container-highest)] px-2.5 py-0.5 font-mono text-[11px] text-[var(--md-sys-color-on-surface-variant)]">
                    Size: {formatBytes(detail.sizeBytes)}
                  </span>
                </div>
                <div className="grid grid-cols-1 gap-4 sm:grid-cols-2">
                  {/* 2. Name */}
                  <label className="flex flex-col gap-1.5">
                    <div className="flex items-center justify-between">
                      <span className="text-xs font-medium text-[var(--md-sys-color-on-surface-variant)]">
                        Name <span className="text-[var(--md-sys-color-error)]">*</span>
                      </span>
                      <span className="font-mono text-[10px] text-[var(--md-sys-color-outline)]">
                        {name.trim().length}/120
                      </span>
                    </div>
                    <input
                      type="text"
                      value={name}
                      onChange={(event) => setName(event.target.value)}
                      placeholder="Mod name (min 3 chars)"
                      className="h-10 rounded-xl border border-[var(--md-sys-color-outline-variant)] bg-[var(--md-sys-color-surface-container-lowest)] px-3.5 text-sm text-[var(--md-sys-color-on-surface)] placeholder:text-[var(--md-sys-color-outline)] focus:border-[var(--md-sys-color-primary)] focus:outline-none"
                    />
                  </label>

                  {/* 2. Author */}
                  <label className="flex flex-col gap-1.5">
                    <span className="text-xs font-medium text-[var(--md-sys-color-on-surface-variant)]">
                      Author <span className="text-[var(--md-sys-color-error)]">*</span>
                    </span>
                    <input
                      type="text"
                      value={author}
                      onChange={(event) => setAuthor(event.target.value)}
                      placeholder="Author name"
                      className="h-10 rounded-xl border border-[var(--md-sys-color-outline-variant)] bg-[var(--md-sys-color-surface-container-lowest)] px-3.5 text-sm text-[var(--md-sys-color-on-surface)] placeholder:text-[var(--md-sys-color-outline)] focus:border-[var(--md-sys-color-primary)] focus:outline-none"
                    />
                  </label>

                  {/* 3. Category Dropdown */}
                  <div className="flex flex-col gap-1.5">
                    <span className="text-xs font-medium text-[var(--md-sys-color-on-surface-variant)]">
                      Category <span className="text-[var(--md-sys-color-error)]">*</span>
                    </span>
                    {categoryCustomMode ? (
                      <div className="flex gap-2">
                        <input
                          type="text"
                          value={category}
                          onChange={(event) => setCategory(event.target.value)}
                          placeholder="Enter custom category"
                          className="h-10 flex-1 rounded-xl border border-[var(--md-sys-color-outline-variant)] bg-[var(--md-sys-color-surface-container-lowest)] px-3.5 text-sm text-[var(--md-sys-color-on-surface)] placeholder:text-[var(--md-sys-color-outline)] focus:border-[var(--md-sys-color-primary)] focus:outline-none"
                        />
                        <button
                          type="button"
                          onClick={() => setCategoryCustomMode(false)}
                          className="h-10 rounded-full border border-[var(--md-sys-color-outline-variant)] bg-[var(--md-sys-color-surface-container-low)] px-3.5 text-xs text-[var(--md-sys-color-on-surface)] hover:bg-[var(--md-sys-color-surface-container-high)]"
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
                        className="h-10 rounded-xl border border-[var(--md-sys-color-outline-variant)] bg-[var(--md-sys-color-surface-container-lowest)] px-3.5 text-sm text-[var(--md-sys-color-on-surface)] focus:border-[var(--md-sys-color-primary)] focus:outline-none"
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
                    <span className="text-xs font-medium text-[var(--md-sys-color-on-surface-variant)]">
                      Brand <span className="text-[var(--md-sys-color-error)]">*</span>
                    </span>
                    {brandCustomMode ? (
                      <div className="flex gap-2">
                        <input
                          type="text"
                          value={brand}
                          onChange={(event) => setBrand(event.target.value)}
                          placeholder="Enter custom brand"
                          className="h-10 flex-1 rounded-xl border border-[var(--md-sys-color-outline-variant)] bg-[var(--md-sys-color-surface-container-lowest)] px-3.5 text-sm text-[var(--md-sys-color-on-surface)] placeholder:text-[var(--md-sys-color-outline)] focus:border-[var(--md-sys-color-primary)] focus:outline-none"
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
                  <div className="flex flex-col gap-1.5 sm:col-span-2">
                    <div className="flex flex-wrap items-center justify-between gap-2">
                      <label
                        htmlFor="mod-description"
                        className="text-xs font-medium text-[var(--md-sys-color-on-surface-variant)]"
                      >
                        Description <span className="text-[var(--md-sys-color-error)]">*</span>{' '}
                        <span
                          className={`ml-1 font-mono text-[10px] ${description.trim().length >= 20
                              ? 'text-[var(--md-sys-color-success)]'
                              : 'text-[var(--md-sys-color-outline)]'
                            }`}
                        >
                          ({description.trim().length}/20 min)
                        </span>
                      </label>
                      <div className="flex flex-wrap items-center gap-2">
                        {detail.gemini.models.length > 1 && (
                          <select
                            aria-label="Gemini model"
                            value={selectedGeminiModel}
                            onChange={(event) => setSelectedGeminiModel(event.target.value)}
                            disabled={aiGenerating}
                            className="h-8 rounded-full border border-[var(--md-sys-color-outline-variant)] bg-[var(--md-sys-color-surface-container-lowest)] px-3 font-mono text-[11px] text-[var(--md-sys-color-on-surface)] focus:border-[var(--md-sys-color-primary)] focus:outline-none disabled:opacity-50"
                          >
                            {detail.gemini.models.map((modelName) => (
                              <option key={modelName} value={modelName}>
                                {modelName}
                              </option>
                            ))}
                          </select>
                        )}
                        <button
                          type="button"
                          onClick={() => void handleGenerateDescription()}
                          disabled={aiGenerating}
                          className="inline-flex h-8 items-center gap-1.5 rounded-full bg-[var(--md-sys-color-tertiary-container)] px-3.5 text-xs font-medium text-[var(--md-sys-color-on-tertiary-container)] transition-all hover:brightness-110 disabled:cursor-not-allowed disabled:opacity-50"
                        >
                          <Sparkles
                            className={`h-3.5 w-3.5 ${aiGenerating ? 'animate-pulse' : ''}`}
                          />
                          <span>{aiGenerating ? 'Generating…' : 'Generate with AI'}</span>
                        </button>
                      </div>
                    </div>
                    <textarea
                      id="mod-description"
                      rows={5}
                      value={description}
                      onChange={(event) => setDescription(event.target.value)}
                      placeholder="Mod description"
                      className="rounded-2xl border border-[var(--md-sys-color-outline-variant)] bg-[var(--md-sys-color-surface-container-lowest)] p-3.5 text-sm leading-relaxed text-[var(--md-sys-color-on-surface)] placeholder:text-[var(--md-sys-color-outline)] focus:border-[var(--md-sys-color-primary)] focus:outline-none"
                    />
                    {aiUsedModel && (
                      <p className="font-mono text-[11px] text-[var(--md-sys-color-success)]">
                        Generated using {aiUsedModel}
                      </p>
                    )}
                    {aiError && (
                      <p className="font-mono text-xs text-[var(--md-sys-color-error)]">{aiError}</p>
                    )}
                  </div>
                </div>
              </section>

              {/* 5. Download Link (R2) & VirusTotal Link */}
              <section className="rounded-3xl border border-[var(--md-sys-color-outline-variant)]/70 bg-[var(--md-sys-color-surface-container)] p-6">
                <div className="mb-4 flex items-center gap-2">
                  <span className="rounded-full bg-[var(--md-sys-color-secondary-container)] px-2.5 py-0.5 font-mono text-[10px] font-medium text-[var(--md-sys-color-on-secondary-container)]">
                    Step 3
                  </span>
                  <h2 className="text-base font-medium text-[var(--md-sys-color-on-surface)]">
                    Archive Upload &amp; Scan
                  </h2>
                </div>
                <div className="flex flex-col gap-5">
                  {/* Download Link */}
                  <div className="flex flex-col gap-1.5">
                    <div className="flex items-center justify-between">
                      <label htmlFor="download-link" className="text-xs font-medium text-[var(--md-sys-color-on-surface-variant)]">
                        Download Link (Cloudflare R2) <span className="text-[var(--md-sys-color-error)]">*</span>
                      </label>
                      {r2Uploaded && (
                        <span className="font-mono text-[11px] text-[var(--md-sys-color-primary)]">
                          Uploaded to R2
                        </span>
                      )}
                    </div>

                    <div className="flex flex-col gap-2">
                      <input
                        id="download-link"
                        type="url"
                        value={downloadLink}
                        onChange={(event) => setDownloadLink(event.target.value)}
                        placeholder="https://download.modshaven.com/..."
                        className="h-10 w-full rounded-xl border border-[var(--md-sys-color-outline-variant)] bg-[var(--md-sys-color-surface-container-lowest)] px-3.5 font-mono text-xs text-[var(--md-sys-color-on-surface)] placeholder:text-[var(--md-sys-color-outline)] focus:border-[var(--md-sys-color-primary)] focus:outline-none"
                      />
                      <div className="flex items-center justify-end gap-2">
                        <button
                          type="button"
                          onClick={() => void handleCopyValue(downloadLink, 'download')}
                          disabled={!downloadLink}
                          className="h-9 rounded-full border border-[var(--md-sys-color-outline-variant)] bg-[var(--md-sys-color-surface-container-low)] px-4 font-mono text-xs text-[var(--md-sys-color-on-surface-variant)] transition-colors hover:bg-[var(--md-sys-color-surface-container-high)] hover:text-[var(--md-sys-color-on-surface)] disabled:cursor-not-allowed disabled:opacity-40"
                        >
                          {copiedField === 'download' ? 'Copied' : 'Copy'}
                        </button>
                        <button
                          type="button"
                          onClick={() => void handleUploadToR2()}
                          disabled={r2Uploading}
                          className="h-9 rounded-full bg-[var(--md-sys-color-secondary-container)] px-5 text-xs font-medium text-[var(--md-sys-color-on-secondary-container)] transition-all hover:brightness-110 disabled:cursor-not-allowed disabled:opacity-50"
                        >
                          {r2Uploading
                            ? 'Uploading…'
                            : r2Uploaded
                              ? 'Re-upload R2'
                              : 'Upload to R2'}
                        </button>
                      </div>
                    </div>
                    <AnimatePresence>
                      {r2UploadStatus !== null && (
                        <UploadProgressCard
                          key="r2-upload-progress"
                          fileName={detail.fileName}
                          fileSize={detail.sizeBytes}
                          progress={r2Progress}
                          status={r2UploadStatus}
                          onCancel={handleCancelR2Upload}
                          className="mt-2 max-w-none"
                          icon={<UploadCloud className="h-7 w-7 animate-pulse text-[var(--md-sys-color-primary)]" />}
                        />
                      )}
                    </AnimatePresence>
                    {r2Error && (
                      <p className="font-mono text-xs text-[var(--md-sys-color-error)]">{r2Error}</p>
                    )}
                  </div>

                  {/* VirusTotal Link */}
                  <div className="flex flex-col gap-1.5">
                    <div className="flex flex-wrap items-center justify-between gap-2">
                      <label htmlFor="vt-link" className="text-xs font-medium text-[var(--md-sys-color-on-surface-variant)]">
                        VirusTotal Link
                      </label>
                      {vtResult && (
                        <span className="font-mono text-[11px] text-[var(--md-sys-color-success)]">
                          {vtResult.status === 'existing' && vtResult.stats
                            ? `Report found: ${vtResult.stats.malicious} malicious / ${vtResult.stats.undetected + vtResult.stats.harmless} clean`
                            : 'Scan queued on VirusTotal'}
                        </span>
                      )}
                    </div>

                    <div className="flex flex-col gap-2">
                      <input
                        id="vt-link"
                        type="url"
                        value={virustotalLink}
                        onChange={(event) => setVirustotalLink(event.target.value)}
                        placeholder="https://www.virustotal.com/gui/file/..."
                        className="h-10 w-full rounded-xl border border-[var(--md-sys-color-outline-variant)] bg-[var(--md-sys-color-surface-container-lowest)] px-3.5 font-mono text-xs text-[var(--md-sys-color-on-surface)] placeholder:text-[var(--md-sys-color-outline)] focus:border-[var(--md-sys-color-primary)] focus:outline-none"
                      />
                      <div className="flex items-center justify-end gap-2">
                        <button
                          type="button"
                          onClick={() => void handleCopyValue(virustotalLink, 'vt')}
                          disabled={!virustotalLink}
                          className="h-9 rounded-full border border-[var(--md-sys-color-outline-variant)] bg-[var(--md-sys-color-surface-container-low)] px-4 font-mono text-xs text-[var(--md-sys-color-on-surface-variant)] transition-colors hover:bg-[var(--md-sys-color-surface-container-high)] hover:text-[var(--md-sys-color-on-surface)] disabled:cursor-not-allowed disabled:opacity-40"
                        >
                          {copiedField === 'vt' ? 'Copied' : 'Copy'}
                        </button>
                        <button
                          type="button"
                          onClick={() => void handleScanVirusTotal()}
                          disabled={vtScanning}
                          className="h-9 rounded-full bg-[var(--md-sys-color-secondary-container)] px-5 text-xs font-medium text-[var(--md-sys-color-on-secondary-container)] transition-all hover:brightness-110 disabled:cursor-not-allowed disabled:opacity-50"
                        >
                          {vtScanning ? 'Scanning…' : 'Scan VirusTotal'}
                        </button>
                      </div>
                    </div>
                    <AnimatePresence>
                      {vtScanStatus !== null && (
                        <UploadProgressCard
                          key="vt-scan-progress"
                          fileName={detail.fileName}
                          fileSize={detail.sizeBytes}
                          progress={vtProgress}
                          status={vtScanStatus}
                          detailText={
                            vtScanStatus === 'error'
                              ? 'VirusTotal scan failed'
                              : vtResult
                                ? vtResult.status === 'existing' && vtResult.stats
                                  ? `${vtResult.stats.malicious} malicious / ${vtResult.stats.undetected + vtResult.stats.harmless} clean`
                                  : 'Scan queued on VirusTotal'
                                : vtStage === 'lookup'
                                  ? 'Checking VirusTotal database…'
                                  : vtStage === 'uploading'
                                    ? 'Uploading archive to VirusTotal…'
                                    : 'Computing SHA-256 hash…'
                          }
                          statusText={
                            vtScanStatus === 'error'
                              ? 'Failed'
                              : vtScanStatus === 'complete'
                                ? vtResult?.status === 'existing'
                                  ? 'Report ready'
                                  : 'Queued'
                                : `${Math.round(vtProgress)}%`
                          }
                          onCancel={handleCancelVtScan}
                          className="mt-2 max-w-none"
                          icon={<Shield className="h-7 w-7 animate-pulse text-[var(--md-sys-color-success)]" />}
                          completeIcon={<ShieldCheck className="h-7 w-7 text-[var(--md-sys-color-success)]" />}
                        />
                      )}
                    </AnimatePresence>
                    {vtError && (
                      <p className="font-mono text-xs text-[var(--md-sys-color-error)]">{vtError}</p>
                    )}
                  </div>
                </div>
              </section>
            </div>
          </div>
        ) : null}
      </div>

      {/* Select Images Modal */}
      {imageModalOpen && (
        <div
          role="dialog"
          aria-modal="true"
          aria-label="Select Mod Images"
          onClick={() => setImageModalOpen(false)}
          className="fixed inset-0 z-50 flex items-center justify-center bg-black/70 p-4 backdrop-blur-sm"
        >
          <div
            onClick={(event) => event.stopPropagation()}
            onDragOver={(event) => {
              event.preventDefault();
              setModalDropActive(true);
            }}
            onDragLeave={() => setModalDropActive(false)}
            onDrop={(event) => {
              event.preventDefault();
              setModalDropActive(false);
              addLocalFiles(event.dataTransfer.files, 'modal');
            }}
            className={`flex max-h-[85vh] w-full max-w-4xl flex-col overflow-hidden rounded-[28px] border bg-[var(--md-sys-color-surface-container-high)] shadow-2xl transition-colors ${modalDropActive ? 'border-[var(--md-sys-color-primary)]' : 'border-[var(--md-sys-color-outline-variant)]'
              }`}
          >
            <div className="flex flex-wrap items-center justify-between gap-3 border-b border-[var(--md-sys-color-outline-variant)]/60 px-6 py-4">
              <div>
                <h3 className="text-base font-medium text-[var(--md-sys-color-on-surface)]">
                  All Images ({allImages.length})
                </h3>
                <p className="mt-0.5 text-xs text-[var(--md-sys-color-on-surface-variant)]">
                  Pick one Main image and any number of Secondary images, or drop custom
                  images here.
                </p>
              </div>

              <div className="flex items-center gap-2">
                <button
                  type="button"
                  onClick={() => fileInputRef.current?.click()}
                  className="h-9 rounded-full border border-[var(--md-sys-color-outline-variant)] bg-[var(--md-sys-color-surface-container)] px-4 text-xs font-medium text-[var(--md-sys-color-on-surface)] transition-colors hover:bg-[var(--md-sys-color-surface-container-highest)]"
                >
                  + Add Custom Image
                </button>
                <button
                  type="button"
                  onClick={() => setImageModalOpen(false)}
                  className="h-9 rounded-full bg-[var(--md-sys-color-primary)] px-5 text-xs font-medium text-[var(--md-sys-color-on-primary)] transition-all hover:brightness-105"
                >
                  Done
                </button>
              </div>
            </div>

            <div className="flex-1 overflow-y-auto p-6">
              {allImages.length === 0 ? (
                <div className="flex flex-col items-center justify-center rounded-2xl border border-dashed border-[var(--md-sys-color-outline-variant)] px-6 py-16 text-center">
                  <p className="text-sm text-[var(--md-sys-color-on-surface)]">No images in this archive yet</p>
                  <p className="mt-1 text-xs text-[var(--md-sys-color-on-surface-variant)]">
                    Drop .png, .jpg, or .webp files here or click + Add Custom Image.
                  </p>
                </div>
              ) : (
                <div className="grid grid-cols-1 gap-4 sm:grid-cols-2 lg:grid-cols-3">
                  {allImages.map((img) => {
                    const isMain = mainImageId === img.id;
                    const secIndex = secondaryImageIds.indexOf(img.id);
                    const isSecondary = secIndex >= 0;

                    return (
                      <div
                        key={img.id}
                        className={`flex flex-col overflow-hidden rounded-2xl border bg-[var(--md-sys-color-surface-container)] transition-colors ${isMain
                          ? 'border-[var(--md-sys-color-primary)]'
                          : isSecondary
                            ? 'border-[var(--md-sys-color-tertiary)]'
                            : 'border-[var(--md-sys-color-outline-variant)]/60'
                          }`}
                      >
                        <div className="relative aspect-square w-full bg-[var(--md-sys-color-surface-container-lowest)]">
                          <Image
                            unoptimized
                            src={img.src}
                            alt={img.label}
                            fill
                            className="object-cover"
                          />
                          <div className="absolute left-2.5 top-2.5 flex items-center gap-1.5">
                            <span className="rounded-full bg-black/75 px-2 py-0.5 font-mono text-[10px] uppercase text-white">
                              {img.source === 'zip' ? 'ZIP' : 'Custom'}
                            </span>
                            {isMain && (
                              <span className="rounded-full bg-[var(--md-sys-color-primary)] px-2 py-0.5 font-mono text-[10px] font-medium text-[var(--md-sys-color-on-primary)]">
                                Main
                              </span>
                            )}
                            {isSecondary && (
                              <span className="rounded-full bg-[var(--md-sys-color-tertiary-container)] px-2 py-0.5 font-mono text-[10px] font-medium text-[var(--md-sys-color-on-tertiary-container)]">
                                Secondary #{secIndex + 1}
                              </span>
                            )}
                          </div>
                          {img.source === 'local' && (
                            <button
                              type="button"
                              onClick={() => deleteCustomImage(img.id)}
                              title="Remove custom image"
                              className="absolute right-2.5 top-2.5 rounded-full bg-black/75 px-2 py-0.5 font-mono text-xs text-white hover:text-[var(--md-sys-color-error)]"
                            >
                              ×
                            </button>
                          )}
                        </div>

                        <div className="flex flex-col gap-2 border-t border-[var(--md-sys-color-outline-variant)]/50 p-3">
                          <p
                            className="truncate font-mono text-[11px] text-[var(--md-sys-color-on-surface-variant)]"
                            title={img.label}
                          >
                            {img.label}
                          </p>
                          <div className="grid grid-cols-2 gap-2">
                            <button
                              type="button"
                              onClick={() => selectAsMain(img.id)}
                              className={`h-8 rounded-full text-xs font-medium transition-all ${isMain
                                ? 'bg-[var(--md-sys-color-primary)] text-[var(--md-sys-color-on-primary)]'
                                : 'border border-[var(--md-sys-color-outline-variant)] bg-[var(--md-sys-color-surface-container-low)] text-[var(--md-sys-color-on-surface-variant)] hover:bg-[var(--md-sys-color-surface-container-highest)] hover:text-[var(--md-sys-color-on-surface)]'
                                }`}
                            >
                              {isMain ? 'Main ✓' : 'Set Main'}
                            </button>
                            <button
                              type="button"
                              onClick={() => toggleSecondary(img.id)}
                              className={`h-8 rounded-full text-xs font-medium transition-all ${isSecondary
                                ? 'bg-[var(--md-sys-color-tertiary-container)] text-[var(--md-sys-color-on-tertiary-container)]'
                                : 'border border-[var(--md-sys-color-outline-variant)] bg-[var(--md-sys-color-surface-container-low)] text-[var(--md-sys-color-on-surface-variant)] hover:bg-[var(--md-sys-color-surface-container-highest)] hover:text-[var(--md-sys-color-on-surface)]'
                                }`}
                            >
                              {isSecondary ? 'Secondary ✓' : 'Secondary'}
                            </button>
                          </div>
                        </div>
                      </div>
                    );
                  })}
                </div>
              )}
            </div>
          </div>
        </div>
      )}

      {/* Confirm Local Delete Modal */}
      {deleteOpen && detail && (
        <div
          role="dialog"
          aria-modal="true"
          aria-label="Confirm local file deletion"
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
              Delete local mod file?
            </h2>
            <p className="mt-2 text-sm leading-relaxed text-[var(--md-sys-color-on-surface-variant)]">
              This permanently removes{' '}
              <code className="font-mono text-[var(--md-sys-color-on-surface)]">{detail.fileName}</code> from{' '}
              <code className="font-mono text-[var(--md-sys-color-on-surface)]">{detail.modsDir}</code>. MongoDB
              records will not be modified.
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
                {deleting ? 'Deleting…' : 'Delete Local File'}
              </button>
            </div>
          </div>
        </div>
      )}
    </div>
  );
}
