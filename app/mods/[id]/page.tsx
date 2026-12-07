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
        <div className="min-h-screen bg-black px-6 py-10 text-zinc-400">
          <div className="mx-auto max-w-5xl font-mono text-xs">Loading mod details…</div>
        </div>
      }
    >
      <ModDetailView params={params} />
    </Suspense>
  );
}

