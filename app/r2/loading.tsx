export default function R2Loading() {
  return (
    <div className="mx-auto flex w-full max-w-6xl flex-col gap-6 px-6 py-8">
      <div className="h-16 animate-pulse rounded-2xl bg-[var(--md-sys-color-surface-container)]" />
      <div className="grid grid-cols-2 gap-3 sm:grid-cols-4">
        <div className="h-20 animate-pulse rounded-2xl bg-[var(--md-sys-color-surface-container)]" />
        <div className="h-20 animate-pulse rounded-2xl bg-[var(--md-sys-color-surface-container)]" />
        <div className="h-20 animate-pulse rounded-2xl bg-[var(--md-sys-color-surface-container)]" />
        <div className="h-20 animate-pulse rounded-2xl bg-[var(--md-sys-color-surface-container)]" />
      </div>
      <div className="h-96 animate-pulse rounded-3xl bg-[var(--md-sys-color-surface-container)]" />
    </div>
  );
}

