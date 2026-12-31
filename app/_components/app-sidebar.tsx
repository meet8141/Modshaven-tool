'use client';

import { Database, FolderArchive, HardDrive, Menu, X } from 'lucide-react';
import Link from 'next/link';
import { usePathname } from 'next/navigation';
import { Suspense, useEffect, useState } from 'react';

const NAV_ITEMS = [
  {
    href: '/',
    label: 'Local Mods',
    hint: 'Scan, prepare & publish',
    icon: FolderArchive,
    isActive: (pathname: string) =>
      pathname === '/' || pathname === '/local' || pathname.startsWith('/mods/'),
  },
  {
    href: '/db',
    label: 'MongoDB',
    hint: 'Edit live records',
    icon: Database,
    isActive: (pathname: string) =>
      pathname === '/db' || pathname.startsWith('/db/'),
  },
  {
    href: '/r2',
    label: 'R2 Storage',
    hint: 'Manage bucket files',
    icon: HardDrive,
    isActive: (pathname: string) => pathname === '/r2',
  },
] as const;

function SidebarNavList({
  pathname,
  onNavigate,
}: {
  pathname: string | null;
  onNavigate?: () => void;
}) {
  return (
    <nav aria-label="Workspace navigation" className="flex flex-col gap-1.5 px-3 py-4">
      <p className="px-3 pb-1 font-mono text-[10px] font-medium uppercase tracking-wider text-[var(--md-sys-color-outline)]">
        Workspaces
      </p>
      {NAV_ITEMS.map((item) => {
        const Icon = item.icon;
        const active = pathname ? item.isActive(pathname) : false;
        return (
          <Link
            key={item.href}
            href={item.href}
            onClick={onNavigate}
            aria-current={active ? 'page' : undefined}
            className={`group flex min-h-[48px] items-center gap-3 rounded-full px-4 py-2.5 transition-all focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[var(--md-sys-color-primary)] ${
              active
                ? 'bg-[var(--md-sys-color-secondary-container)] text-[var(--md-sys-color-on-secondary-container)]'
                : 'text-[var(--md-sys-color-on-surface-variant)] hover:bg-white/[0.06] hover:text-[var(--md-sys-color-on-surface)]'
            }`}
          >
            <Icon className="h-4 w-4 shrink-0" />
            <div className="min-w-0 flex-1">
              <p className="truncate text-sm font-medium leading-tight">
                {item.label}
              </p>
              <p
                className={`truncate text-[11px] leading-tight ${
                  active
                    ? 'text-[var(--md-sys-color-on-secondary-container)]/80'
                    : 'text-[var(--md-sys-color-outline)]'
                }`}
              >
                {item.hint}
              </p>
            </div>
          </Link>
        );
      })}
    </nav>
  );
}

function ActiveSidebarShell() {
  const pathname = usePathname();
  const [mobileOpen, setMobileOpen] = useState(false);

  useEffect(() => {
    if (!mobileOpen) return;
    function onKeyDown(event: KeyboardEvent) {
      if (event.key === 'Escape') {
        setMobileOpen(false);
      }
    }
    window.addEventListener('keydown', onKeyDown);
    return () => window.removeEventListener('keydown', onKeyDown);
  }, [mobileOpen]);

  return (
    <>
      {/* Mobile top bar */}
      <header className="sticky top-0 z-40 flex h-14 items-center justify-between border-b border-[var(--md-sys-color-outline-variant)]/70 bg-[var(--md-sys-color-surface-container-low)]/95 px-4 backdrop-blur-md md:hidden">
        <Link
          href="/"
          className="flex items-center gap-2.5 rounded-full py-1 pr-2 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[var(--md-sys-color-primary)]"
        >
          <span className="inline-block h-2.5 w-2.5 rounded-full bg-[var(--md-sys-color-primary)]" />
          <span className="text-base font-medium tracking-tight text-[var(--md-sys-color-on-surface)]">
            Mods Haven
          </span>
        </Link>

        <button
          type="button"
          onClick={() => setMobileOpen(true)}
          aria-label="Open navigation menu"
          aria-expanded={mobileOpen}
          className="inline-flex min-h-[44px] min-w-[44px] items-center justify-center rounded-full text-[var(--md-sys-color-on-surface)] transition-colors hover:bg-white/[0.08] focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[var(--md-sys-color-primary)]"
        >
          <Menu className="h-5 w-5" />
        </button>
      </header>

      {/* Desktop persistent Material 3 Navigation Drawer */}
      <aside className="hidden md:sticky md:top-0 md:flex md:h-screen md:w-64 md:shrink-0 md:flex-col md:border-r md:border-[var(--md-sys-color-outline-variant)]/70 md:bg-[var(--md-sys-color-surface-container-low)]">
        <div className="flex h-16 items-center justify-between border-b border-[var(--md-sys-color-outline-variant)]/50 px-5">
          <Link
            href="/"
            className="flex items-center gap-2.5 rounded-full py-1 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[var(--md-sys-color-primary)]"
          >
            <span className="inline-block h-2.5 w-2.5 rounded-full bg-[var(--md-sys-color-primary)]" />
            <span className="text-base font-medium tracking-tight text-[var(--md-sys-color-on-surface)]">
              Mods Haven
            </span>
          </Link>
          <span className="rounded-full bg-[var(--md-sys-color-surface-container-highest)] px-2 py-0.5 font-mono text-[10px] text-[var(--md-sys-color-on-surface-variant)]">
            Admin
          </span>
        </div>

        <div className="flex-1 overflow-y-auto">
          <SidebarNavList pathname={pathname} />
        </div>

        <div className="border-t border-[var(--md-sys-color-outline-variant)]/50 px-5 py-3.5">
          <p className="font-mono text-[11px] text-[var(--md-sys-color-outline)]">
            BeamNG &amp; Assetto Corsa
          </p>
        </div>
      </aside>

      {/* Mobile slide-over drawer */}
      {mobileOpen && (
        <div
          role="dialog"
          aria-modal="true"
          aria-label="Navigation menu"
          onClick={() => setMobileOpen(false)}
          className="fixed inset-0 z-50 flex bg-black/65 backdrop-blur-sm md:hidden"
        >
          <aside
            onClick={(event) => event.stopPropagation()}
            className="flex h-full w-72 flex-col rounded-r-[28px] border-r border-[var(--md-sys-color-outline-variant)] bg-[var(--md-sys-color-surface-container-low)] shadow-2xl"
          >
            <div className="flex h-16 items-center justify-between border-b border-[var(--md-sys-color-outline-variant)]/50 px-5">
              <div className="flex items-center gap-2.5">
                <span className="inline-block h-2.5 w-2.5 rounded-full bg-[var(--md-sys-color-primary)]" />
                <span className="text-base font-medium tracking-tight text-[var(--md-sys-color-on-surface)]">
                  Mods Haven
                </span>
              </div>
              <button
                type="button"
                onClick={() => setMobileOpen(false)}
                aria-label="Close navigation menu"
                className="inline-flex min-h-[44px] min-w-[44px] items-center justify-center rounded-full text-[var(--md-sys-color-on-surface-variant)] hover:bg-white/[0.08]"
              >
                <X className="h-5 w-5" />
              </button>
            </div>

            <div className="flex-1 overflow-y-auto">
              <SidebarNavList
                pathname={pathname}
                onNavigate={() => setMobileOpen(false)}
              />
            </div>
          </aside>
        </div>
      )}
    </>
  );
}

function SidebarFallback() {
  return (
    <aside className="hidden md:flex md:w-64 md:shrink-0 md:flex-col md:border-r md:border-[var(--md-sys-color-outline-variant)]/70 md:bg-[var(--md-sys-color-surface-container-low)]">
      <div className="flex h-16 items-center border-b border-[var(--md-sys-color-outline-variant)]/50 px-5">
        <span className="text-base font-medium text-[var(--md-sys-color-on-surface)]">
          Mods Haven
        </span>
      </div>
      <SidebarNavList pathname={null} />
    </aside>
  );
}

export function AppSidebar() {
  return (
    <Suspense fallback={<SidebarFallback />}>
      <ActiveSidebarShell />
    </Suspense>
  );
}

