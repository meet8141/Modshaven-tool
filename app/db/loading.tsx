export default function DbLoading() {
  return (
    <div className="mx-auto flex w-full max-w-6xl flex-col gap-6 px-6 py-8">
      <div className="h-16 animate-pulse rounded-2xl bg-[var(--md-sys-color-surface-container)]" />
      <div className="grid grid-cols-1 gap-4 sm:grid-cols-2 lg:grid-cols-3">
        {Array.from({ length: 6 }).map((_, idx) => (
          <div
            key={idx}
            className="h-64 animate-pulse rounded-2xl bg-[var(--md-sys-color-surface-container)]"
          />
        ))}
      </div>
    </div>
  );
}

