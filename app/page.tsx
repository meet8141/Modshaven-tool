import { ArrowRight, Database, FolderArchive, HardDrive } from 'lucide-react';
import Link from 'next/link';

const WORKSPACE_OPTIONS = [
  {
    number: '01',
    title: 'Edit Local Mods & Upload',
    description:
      'Scan local .zip archives, compare against MongoDB, edit metadata & images, generate AI descriptions, upload to R2, scan VirusTotal, and publish to modshaven.com.',
    href: '/local',
    cta: 'Open Local Mods',
    icon: FolderArchive,
    iconBoxClass:
      'bg-[var(--md-sys-color-primary-container)] text-[var(--md-sys-color-on-primary-container)]',
    tags: ['MODS_DIR', 'AI Descriptions', 'VirusTotal', 'Publish to Site'],
  },
  {
    number: '02',
    title: 'Edit MongoDB',
    description:
      'Browse, search, and filter live mod records in MongoDB. Update titles, slugs, descriptions, categories, brands, tags, gallery URLs, and featured flags.',
    href: '/db',
    cta: 'Open MongoDB Editor',
    icon: Database,
    iconBoxClass:
      'bg-[var(--md-sys-color-secondary-container)] text-[var(--md-sys-color-on-secondary-container)]',
    tags: ['MongoDB', 'Metadata', 'Gallery URLs', 'Featured'],
  },
  {
    number: '03',
    title: 'Edit R2',
    description:
      'Browse objects in your Cloudflare R2 bucket, check which files are referenced by MongoDB, upload new archives, rename keys, copy URLs, and delete unused files.',
    href: '/r2',
    cta: 'Open R2 Manager',
    icon: HardDrive,
    iconBoxClass:
      'bg-[var(--md-sys-color-tertiary-container)] text-[var(--md-sys-color-on-tertiary-container)]',
    tags: ['Cloudflare R2', 'Upload', 'Rename', 'Cleanup'],
  },
] as const;

export default function Home() {
  return (
    <div className="bg-[var(--md-sys-color-background)] text-[var(--md-sys-color-on-background)]">
      <div className="mx-auto flex min-h-[calc(100vh-4rem)] w-full max-w-6xl flex-col justify-center gap-8 px-6 py-10">
        <div className="flex flex-col gap-1.5">
          <h1 className="text-2xl font-medium tracking-tight text-[var(--md-sys-color-on-surface)]">
            Workspaces
          </h1>
          <p className="text-sm text-[var(--md-sys-color-on-surface-variant)]">
            Choose a workspace to manage local mod archives, MongoDB records, or
            Cloudflare R2 storage.
          </p>
        </div>

        <main className="grid grid-cols-1 gap-5 md:grid-cols-3">
          {WORKSPACE_OPTIONS.map((option) => {
            const Icon = option.icon;
            return (
              <Link
                key={option.href}
                href={option.href}
                className="group flex flex-col justify-between rounded-[28px] border border-[var(--md-sys-color-outline-variant)]/70 bg-[var(--md-sys-color-surface-container)] p-6 transition-all duration-200 hover:border-[var(--md-sys-color-primary)]/60 hover:bg-[var(--md-sys-color-surface-container-high)]"
              >
                <div>
                  <div className="flex items-center justify-between">
                    <span className="rounded-full bg-[var(--md-sys-color-surface-container-highest)] px-3 py-1 font-mono text-xs font-medium text-[var(--md-sys-color-on-surface-variant)]">
                      {option.number}
                    </span>
                    <div
                      className={`flex h-12 w-12 items-center justify-center rounded-2xl transition-transform duration-200 group-hover:scale-105 ${option.iconBoxClass}`}
                    >
                      <Icon className="h-5 w-5" />
                    </div>
                  </div>

                  <h2 className="mt-6 text-xl font-medium tracking-tight text-[var(--md-sys-color-on-surface)]">
                    {option.title}
                  </h2>
                  <p className="mt-2.5 text-sm leading-relaxed text-[var(--md-sys-color-on-surface-variant)]">
                    {option.description}
                  </p>

                  <div className="mt-5 flex flex-wrap gap-1.5">
                    {option.tags.map((tag) => (
                      <span
                        key={tag}
                        className="rounded-full border border-[var(--md-sys-color-outline-variant)] bg-[var(--md-sys-color-surface-container-low)] px-2.5 py-0.5 font-mono text-[11px] text-[var(--md-sys-color-on-surface-variant)]"
                      >
                        {tag}
                      </span>
                    ))}
                  </div>
                </div>

                <div className="mt-7 flex items-center justify-between border-t border-[var(--md-sys-color-outline-variant)]/60 pt-4 text-sm font-medium text-[var(--md-sys-color-primary)]">
                  <span>{option.cta}</span>
                  <span className="flex h-8 w-8 items-center justify-center rounded-full bg-[var(--md-sys-color-primary-container)] text-[var(--md-sys-color-on-primary-container)] transition-transform duration-200 group-hover:translate-x-1">
                    <ArrowRight className="h-4 w-4" />
                  </span>
                </div>
              </Link>
            );
          })}
        </main>
      </div>
    </div>
  );
}
