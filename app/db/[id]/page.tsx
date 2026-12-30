import { Suspense } from 'react';
import { DbModEditor } from './_components/db-mod-editor';

export default function DbModEditPage({
  params,
}: {
  params: Promise<{ id: string }>;
}) {
  return (
    <Suspense
      fallback={
        <div className="min-h-screen bg-[var(--md-sys-color-background)] px-6 py-10 text-[var(--md-sys-color-on-surface-variant)]">
          <div className="mx-auto max-w-6xl font-mono text-xs">
            Loading MongoDB mod editor…
          </div>
        </div>
      }
    >
      <DbModEditor params={params} />
    </Suspense>
  );
}
