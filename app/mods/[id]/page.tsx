import { Suspense } from 'react';
import { ModDetailView } from './_components/mod-detail-view';

export default function ModDetailPage({
  params,
}: {
  params: Promise<{ id: string }>;
}) {
  return (
    <Suspense
      fallback={
        <div className="min-h-screen bg-[var(--md-sys-color-background)] px-6 py-10 text-[var(--md-sys-color-on-surface-variant)]">
          <div className="mx-auto max-w-6xl font-mono text-xs">Loading mod details…</div>
        </div>
      }
    >
      <ModDetailView params={params} />
    </Suspense>
  );
}
