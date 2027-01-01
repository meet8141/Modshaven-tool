'use client';

import { AnimatePresence, motion } from 'framer-motion';
import {
  ArrowDownToLine,
  FolderArchive,
  Menu,
  PanelLeftClose,
  PanelLeftOpen,
  X,
} from 'lucide-react';
import Image from 'next/image';
import Link from 'next/link';
import { usePathname } from 'next/navigation';
import {
  Suspense,
  useCallback,
  useEffect,
  useRef,
  useState,
  useSyncExternalStore,
} from 'react';
import { M3_EMPHASIZED_EASE, M3_PILL_SPRING } from '@/components/ui/motion';
import type { AppUpdateStatus } from '@/lib/system/update';
import { AppUpdateModal } from './app-update-modal';

const SIDEBAR_HIDDEN_STORAGE_KEY = 'modshaven-sidebar-hidden';
const SIDEBAR_HIDDEN_EVENT = 'modshaven:sidebar-hidden-change';

function subscribeSidebarHidden(callback: () => void): () => void {
  if (typeof window === 'undefined') return () => {};
  const onStorage = (event: StorageEvent) => {
    if (event.key === null || event.key === SIDEBAR_HIDDEN_STORAGE_KEY) {
      callback();
    }
  };
  window.addEventListener('storage', onStorage);
  window.addEventListener(SIDEBAR_HIDDEN_EVENT, callback);
  return () => {
    window.removeEventListener('storage', onStorage);
    window.removeEventListener(SIDEBAR_HIDDEN_EVENT, callback);
  };
}

function getSidebarHiddenSnapshot(): boolean {
  try {
    return window.localStorage.getItem(SIDEBAR_HIDDEN_STORAGE_KEY) === 'true';
  } catch {
    return false;
  }
}

function getSidebarHiddenServerSnapshot(): boolean {
  return false;
}

function setSidebarHiddenPreference(hidden: boolean): void {
  try {
    window.localStorage.setItem(SIDEBAR_HIDDEN_STORAGE_KEY, hidden ? 'true' : 'false');
  } catch {
    // Ignore storage quota / private mode failures
  }
  window.dispatchEvent(new Event(SIDEBAR_HIDDEN_EVENT));
}

type NavItem = {
  href: string;
  label: string;
  iconSrc?: string;
  unoptimized?: boolean;
  isActive: (pathname: string) => boolean;
};

const NAV_ITEMS: readonly NavItem[] = [
  {
    href: '/',
    label: 'Local Mods',
    isActive: (pathname: string) =>
      pathname === '/' || pathname === '/local' || pathname.startsWith('/mods/'),
  },
  {
    href: '/db',
    label: 'MongoDB',
    iconSrc: '/mongo.png',
    isActive: (pathname: string) =>
      pathname === '/db' || pathname.startsWith('/db/'),
  },
  {
    href: '/r2',
    label: 'R2 Storage',
    iconSrc: '/Cloudflare.svg',
    unoptimized: true,
    isActive: (pathname: string) => pathname === '/r2',
  },
];

function BrandLogo() {
  return (
    <>
      <Image
        src="/logo_1.ico"
        alt=""
        width={20}
        height={20}
        unoptimized
        className="h-5 w-5 shrink-0 object-contain"
      />
      <span className="text-base font-medium tracking-tight text-[var(--md-sys-color-on-surface)]">
        Mods Haven
      </span>
    </>
  );
}

function SidebarNavList({
  pathname,
  pillLayoutId,
  onNavigate,
}: {
  pathname: string | null;
  pillLayoutId?: string;
  onNavigate?: () => void;
}) {
  return (
    <nav aria-label="Workspace navigation" className="flex flex-col gap-1.5 px-3 py-4">
      <p className="px-3 pb-1 font-mono text-[10px] font-medium uppercase tracking-wider text-[var(--md-sys-color-outline)]">
        Workspaces
      </p>
      {NAV_ITEMS.map((item) => {
        const active = pathname ? item.isActive(pathname) : false;
        return (
          <Link
            key={item.href}
            href={item.href}
            onClick={onNavigate}
            aria-current={active ? 'page' : undefined}
            className={`group relative flex min-h-[48px] items-center gap-3 rounded-full px-4 py-2.5 transition-colors focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[var(--md-sys-color-primary)] ${active
              ? 'text-[var(--md-sys-color-on-secondary-container)]'
              : 'text-[var(--md-sys-color-on-surface-variant)] hover:bg-white/[0.06] hover:text-[var(--md-sys-color-on-surface)]'
              }`}
          >
            {active && (
              pillLayoutId ? (
                <motion.span
                  layoutId={pillLayoutId}
                  transition={M3_PILL_SPRING}
                  className="absolute inset-0 rounded-full bg-[var(--md-sys-color-secondary-container)]"
                />
              ) : (
                <span className="absolute inset-0 rounded-full bg-[var(--md-sys-color-secondary-container)]" />
              )
            )}
            <span className="relative z-10 flex h-5 w-5 shrink-0 items-center justify-center">
              {item.iconSrc ? (
                <Image
                  src={item.iconSrc}
                  alt=""
                  width={20}
                  height={20}
                  unoptimized={item.unoptimized}
                  className="h-5 w-5 object-contain"
                />
              ) : (
                <FolderArchive className="h-4 w-4" />
              )}
            </span>
            <p className="relative z-10 min-w-0 flex-1 truncate text-sm font-medium leading-tight">
              {item.label}
            </p>
          </Link>
        );
      })}
    </nav>
  );
}

function ActiveSidebarShell() {
  const pathname = usePathname();
  const [mobileOpen, setMobileOpen] = useState(false);
  const [updateStatus, setUpdateStatus] = useState<AppUpdateStatus | null>(null);
  const [updateModalOpen, setUpdateModalOpen] = useState(false);
  const lastCheckTimeRef = useRef<number>(0);

  const sidebarHidden = useSyncExternalStore(
    subscribeSidebarHidden,
    getSidebarHiddenSnapshot,
    getSidebarHiddenServerSnapshot
  );

  const refreshUpdateStatus = useCallback(async () => {
    try {
      const response = await fetch('/api/system/update', { cache: 'no-store' });
      if (!response.ok) return;
      const payload = (await response.json()) as AppUpdateStatus;
      setUpdateStatus(payload);
      lastCheckTimeRef.current = Date.now();
    } catch {
      // Ignore silent background update check errors
    }
  }, []);

  useEffect(() => {
    void Promise.resolve().then(() => refreshUpdateStatus());

    function onFocus() {
      if (Date.now() - lastCheckTimeRef.current > 5 * 60 * 1000) {
        void refreshUpdateStatus();
      }
    }
    window.addEventListener('focus', onFocus);
    return () => window.removeEventListener('focus', onFocus);
  }, [refreshUpdateStatus]);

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

  useEffect(() => {
    function onToggleShortcut(event: KeyboardEvent) {
      if ((event.metaKey || event.ctrlKey) && event.key.toLowerCase() === 'b') {
        const target = event.target as HTMLElement | null;
        if (
          target &&
          (target.tagName === 'INPUT' ||
            target.tagName === 'TEXTAREA' ||
            target.tagName === 'SELECT' ||
            target.isContentEditable)
        ) {
          return;
        }
        event.preventDefault();
        setSidebarHiddenPreference(!getSidebarHiddenSnapshot());
      }
    }
    window.addEventListener('keydown', onToggleShortcut);
    return () => window.removeEventListener('keydown', onToggleShortcut);
  }, []);

  return (
    <>
      {/* Mobile top bar */}
      <header className="sticky top-0 z-40 flex h-14 items-center justify-between border-b border-[var(--md-sys-color-outline-variant)]/70 bg-[var(--md-sys-color-surface-container-low)]/95 px-4 backdrop-blur-md md:hidden">
        <Link
          href="/"
          className="flex items-center gap-2.5 rounded-full py-1 pr-2 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[var(--md-sys-color-primary)]"
        >
          <BrandLogo />
        </Link>

        <div className="flex items-center gap-2">
          {updateStatus?.updateAvailable && (
            <button
              type="button"
              onClick={() => setUpdateModalOpen(true)}
              className="inline-flex h-9 items-center gap-1.5 rounded-full bg-[var(--md-sys-color-primary-container)] px-3 text-xs font-medium text-[var(--md-sys-color-on-primary-container)] transition-all hover:brightness-110"
            >
              <ArrowDownToLine className="h-3.5 w-3.5" />
              <span>Update ({updateStatus.behindCount})</span>
            </button>
          )}

          <button
            type="button"
            onClick={() => setMobileOpen(true)}
            aria-label="Open navigation menu"
            aria-expanded={mobileOpen}
            className="inline-flex min-h-[44px] min-w-[44px] items-center justify-center rounded-full text-[var(--md-sys-color-on-surface)] transition-colors hover:bg-white/[0.08] focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[var(--md-sys-color-primary)]"
          >
            <Menu className="h-5 w-5" />
          </button>
        </div>
      </header>

      {/* Desktop persistent Material 3 Navigation Drawer or collapsed Show button */}
      <AnimatePresence initial={false}>
        {sidebarHidden ? (
          <motion.button
            key="sidebar-show-fab"
            type="button"
            data-sidebar-hidden="true"
            initial={{ opacity: 0, scale: 0.85 }}
            animate={{ opacity: 1, scale: 1 }}
            exit={{ opacity: 0, scale: 0.85 }}
            transition={{ duration: 0.2, ease: M3_EMPHASIZED_EASE }}
            onClick={() => setSidebarHiddenPreference(false)}
            aria-label="Show sidebar"
            title="Show sidebar (Ctrl+B)"
            className="hidden md:fixed md:left-4 md:top-4 md:z-40 md:inline-flex h-11 w-11 items-center justify-center rounded-full border border-[var(--md-sys-color-outline-variant)] bg-[var(--md-sys-color-surface-container-high)]/95 text-[var(--md-sys-color-on-surface)] shadow-md backdrop-blur-md transition-colors hover:bg-[var(--md-sys-color-secondary-container)] hover:text-[var(--md-sys-color-on-secondary-container)] focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[var(--md-sys-color-primary)]"
          >
            <PanelLeftOpen className="h-5 w-5" />
          </motion.button>
        ) : (
          <motion.aside
            key="sidebar-drawer"
            initial={{ width: 0, opacity: 0 }}
            animate={{ width: 256, opacity: 1 }}
            exit={{ width: 0, opacity: 0 }}
            transition={{ duration: 0.24, ease: M3_EMPHASIZED_EASE }}
            className="hidden overflow-hidden md:sticky md:top-0 md:flex md:h-screen md:shrink-0 md:flex-col md:border-r md:border-[var(--md-sys-color-outline-variant)]/70 md:bg-[var(--md-sys-color-surface-container-low)]"
          >
            <div className="flex h-full w-64 min-w-64 flex-col">
              <div className="flex h-16 items-center justify-between border-b border-[var(--md-sys-color-outline-variant)]/50 pl-5 pr-2.5">
                <Link
                  href="/"
                  className="flex items-center gap-2.5 rounded-full py-1 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[var(--md-sys-color-primary)]"
                >
                  <BrandLogo />
                </Link>
                <button
                  type="button"
                  onClick={() => setSidebarHiddenPreference(true)}
                  aria-label="Hide sidebar"
                  title="Hide sidebar (Ctrl+B)"
                  className="inline-flex h-11 w-11 items-center justify-center rounded-full text-[var(--md-sys-color-on-surface-variant)] transition-colors hover:bg-white/[0.08] hover:text-[var(--md-sys-color-on-surface)] focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[var(--md-sys-color-primary)]"
                >
                  <PanelLeftClose className="h-4 w-4" />
                </button>
              </div>

              <div className="flex-1 overflow-y-auto">
                <SidebarNavList
                  pathname={pathname}
                  pillLayoutId="sidebar-active-pill-desktop"
                />
              </div>

              <AnimatePresence>
                {updateStatus?.updateAvailable && (
                  <motion.div
                    initial={{ opacity: 0, y: 8 }}
                    animate={{ opacity: 1, y: 0 }}
                    exit={{ opacity: 0, y: 8 }}
                    transition={{ duration: 0.2, ease: M3_EMPHASIZED_EASE }}
                    className="px-3 pb-3"
                  >
                    <button
                      type="button"
                      onClick={() => setUpdateModalOpen(true)}
                      className="flex w-full items-center gap-3 rounded-2xl border border-[var(--md-sys-color-primary)]/40 bg-[var(--md-sys-color-primary-container)]/70 px-3.5 py-3 text-left text-[var(--md-sys-color-on-primary-container)] transition-all hover:bg-[var(--md-sys-color-primary-container)] focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[var(--md-sys-color-primary)]"
                    >
                      <span className="flex h-8 w-8 shrink-0 items-center justify-center rounded-full bg-[var(--md-sys-color-primary)] text-[var(--md-sys-color-on-primary)]">
                        <ArrowDownToLine className="h-4 w-4" />
                      </span>
                      <div className="min-w-0 flex-1">
                        <p className="text-xs font-medium leading-tight">
                          Update Available
                        </p>
                        <p className="mt-0.5 truncate font-mono text-[10px] opacity-85">
                          {updateStatus.behindCount} new{' '}
                          {updateStatus.behindCount === 1 ? 'commit' : 'commits'} on{' '}
                          {updateStatus.targetBranch}
                        </p>
                      </div>
                    </button>
                  </motion.div>
                )}
              </AnimatePresence>

              <div className="flex items-center justify-between border-t border-[var(--md-sys-color-outline-variant)]/50 px-5 py-3.5">
                <p className="font-mono text-[11px] text-[var(--md-sys-color-outline)]">
                  BeamNG &amp; Assetto Corsa
                </p>
                <span className="rounded-full bg-[var(--md-sys-color-surface-container-highest)] px-2 py-0.5 font-mono text-[10px] text-[var(--md-sys-color-on-surface-variant)]">
                  Admin
                </span>
              </div>
            </div>
          </motion.aside>
        )}
      </AnimatePresence>

      {/* Mobile slide-over drawer */}
      <AnimatePresence>
        {mobileOpen && (
          <motion.div
            role="dialog"
            aria-modal="true"
            aria-label="Navigation menu"
            initial={{ opacity: 0 }}
            animate={{ opacity: 1 }}
            exit={{ opacity: 0 }}
            transition={{ duration: 0.2, ease: 'easeOut' }}
            onClick={() => setMobileOpen(false)}
            className="fixed inset-0 z-50 flex bg-black/65 backdrop-blur-sm md:hidden"
          >
            <motion.aside
              initial={{ x: '-100%' }}
              animate={{ x: 0 }}
              exit={{ x: '-100%' }}
              transition={{ duration: 0.24, ease: M3_EMPHASIZED_EASE }}
              onClick={(event) => event.stopPropagation()}
              className="flex h-full w-72 flex-col rounded-r-[28px] border-r border-[var(--md-sys-color-outline-variant)] bg-[var(--md-sys-color-surface-container-low)] shadow-2xl"
            >
              <div className="flex h-16 items-center justify-between border-b border-[var(--md-sys-color-outline-variant)]/50 px-5">
                <div className="flex items-center gap-2.5">
                  <BrandLogo />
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
                  pillLayoutId="sidebar-active-pill-mobile"
                  onNavigate={() => setMobileOpen(false)}
                />
              </div>

              {updateStatus?.updateAvailable && (
                <div className="border-t border-[var(--md-sys-color-outline-variant)]/50 p-3">
                  <button
                    type="button"
                    onClick={() => {
                      setMobileOpen(false);
                      setUpdateModalOpen(true);
                    }}
                    className="flex w-full items-center gap-3 rounded-2xl border border-[var(--md-sys-color-primary)]/40 bg-[var(--md-sys-color-primary-container)]/70 px-3.5 py-3 text-left text-[var(--md-sys-color-on-primary-container)] transition-all hover:bg-[var(--md-sys-color-primary-container)]"
                  >
                    <span className="flex h-8 w-8 shrink-0 items-center justify-center rounded-full bg-[var(--md-sys-color-primary)] text-[var(--md-sys-color-on-primary)]">
                      <ArrowDownToLine className="h-4 w-4" />
                    </span>
                    <div className="min-w-0 flex-1">
                      <p className="text-xs font-medium leading-tight">Update Available</p>
                      <p className="mt-0.5 truncate font-mono text-[10px] opacity-85">
                        {updateStatus.behindCount} new{' '}
                        {updateStatus.behindCount === 1 ? 'commit' : 'commits'}
                      </p>
                    </div>
                  </button>
                </div>
              )}
            </motion.aside>
          </motion.div>
        )}
      </AnimatePresence>

      {/* Floating Update pill when desktop sidebar is hidden */}
      <AnimatePresence>
        {sidebarHidden && updateStatus?.updateAvailable && (
          <motion.button
            type="button"
            initial={{ opacity: 0, y: 12, scale: 0.94 }}
            animate={{ opacity: 1, y: 0, scale: 1 }}
            exit={{ opacity: 0, y: 12, scale: 0.94 }}
            transition={{ duration: 0.22, ease: M3_EMPHASIZED_EASE }}
            onClick={() => setUpdateModalOpen(true)}
            className="hidden md:fixed md:bottom-5 md:right-5 md:z-40 md:inline-flex items-center gap-2 rounded-full border border-[var(--md-sys-color-primary)]/50 bg-[var(--md-sys-color-primary-container)] px-4 py-2.5 text-xs font-medium text-[var(--md-sys-color-on-primary-container)] shadow-lg backdrop-blur-md transition-all hover:brightness-110 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[var(--md-sys-color-primary)]"
          >
            <ArrowDownToLine className="h-4 w-4" />
            <span>Update ({updateStatus.behindCount})</span>
          </motion.button>
        )}
      </AnimatePresence>

      <AppUpdateModal
        open={updateModalOpen}
        onClose={() => setUpdateModalOpen(false)}
        status={updateStatus}
        onUpdated={refreshUpdateStatus}
        onRefreshStatus={refreshUpdateStatus}
      />
    </>
  );
}

function SidebarFallback() {
  return (
    <aside className="hidden md:flex md:w-64 md:shrink-0 md:flex-col md:border-r md:border-[var(--md-sys-color-outline-variant)]/70 md:bg-[var(--md-sys-color-surface-container-low)]">
      <div className="flex h-16 items-center gap-2.5 border-b border-[var(--md-sys-color-outline-variant)]/50 px-5">
        <BrandLogo />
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

