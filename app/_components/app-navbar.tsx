'use client';

import { Database, FolderArchive, HardDrive, Home } from 'lucide-react';
import Link from 'next/link';
import { usePathname } from 'next/navigation';
import { Suspense } from 'react';

const NAV_ITEMS = [
  {
    href: '/',
    label: 'Home',
    icon: Home,
    isActive: (pathname: string) => pathname === '/',
  },
  {
    href: '/local',
    label: 'Local Mods',
    icon: FolderArchive,
    isActive: (pathname: string) =>
      pathname === '/local' || pathname.startsWith('/mods/'),
  },
  {
    href: '/db',
    label: 'MongoDB',
    icon: Database,
    isActive: (pathname: string) =>
      pathname === '/db' || pathname.startsWith('/db/'),
  },
  {
    href: '/r2',
    label: 'R2',
    icon: HardDrive,
    isActive: (pathname: string) => pathname === '/r2',
  },
] as const;

function NavLinks({ pathname }: { pathname: string | null }) {
  return (
    <nav aria-label="Primary navigation" className="flex items-center gap-1.5 overflow-x-auto">
      {NAV_ITEMS.map((item) => {
        const Icon = item.icon;
        const active = pathname ? item.isActive(pathname) : false;
        return (
          <Link
            key={item.href}
            href={item.href}
            aria-current={active ? 'page' : undefined}
            className={`inline-flex h-9 shrink-0 items-center gap-2 rounded-full px-3.5 text-xs font-medium transition-all ${
              active
                ? 'bg-[var(--md-sys-color-secondary-container)] text-[var(--md-sys-color-on-secondary-container)]'
                : 'text-[var(--md-sys-color-on-surface-variant)] hover:bg-white/[0.06] hover:text-[var(--md-sys-color-on-surface)]'
            }`}
          >
            <Icon className="h-4 w-4" />
            <span>{item.label}</span>
          </Link>
        );
      })}
    </nav>
  );
}

function ActiveNavLinks() {
  const pathname = usePathname();
  return <NavLinks pathname={pathname} />;
}

export function AppNavbar() {
  return (
    <header className="sticky top-0 z-40 border-b border-[var(--md-sys-color-outline-variant)]/70 bg-[var(--md-sys-color-surface-container-low)]/90 backdrop-blur-md">
      <div className="mx-auto flex h-16 w-full max-w-6xl items-center justify-between gap-4 px-6">
        <Link
          href="/"
          className="flex shrink-0 items-center gap-2.5 rounded-full py-1 pr-2 transition-opacity hover:opacity-85"
        >
          <span className="inline-block h-2.5 w-2.5 rounded-full bg-[var(--md-sys-color-primary)]" />
          <span className="text-base font-medium tracking-tight text-[var(--md-sys-color-on-surface)]">
            Mods Haven
          </span>
        </Link>

        <Suspense fallback={<NavLinks pathname={null} />}>
          <ActiveNavLinks />
        </Suspense>
      </div>
    </header>
  );
}

