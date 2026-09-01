import type { ReactNode } from 'react';

export function Panel({
  children,
  className = '',
}: Readonly<{ children: ReactNode; className?: string }>) {
  return <div className={`glass-panel rounded-2xl ${className}`}>{children}</div>;
}

export function SectionLabel({ children }: Readonly<{ children: ReactNode }>) {
  return <p className="soft-label text-xs uppercase tracking-[0.18em]">{children}</p>;
}

type BadgeTone = 'blue' | 'violet' | 'green' | 'amber' | 'red' | 'slate';

const BADGE_TONES: Record<BadgeTone, string> = {
  blue: 'bg-blue-500/15 text-blue-200 ring-1 ring-blue-500/30',
  violet: 'bg-violet-500/15 text-violet-200 ring-1 ring-violet-500/30',
  green: 'bg-emerald-500/15 text-emerald-200 ring-1 ring-emerald-500/30',
  amber: 'bg-amber-500/15 text-amber-200 ring-1 ring-amber-500/30',
  red: 'bg-red-500/15 text-red-200 ring-1 ring-red-500/30',
  slate: 'bg-white/5 text-slate-300 ring-1 ring-white/10',
};

export function Badge({
  children,
  tone = 'slate',
  className = '',
}: Readonly<{ children: ReactNode; tone?: BadgeTone; className?: string }>) {
  return (
    <span
      className={`inline-flex items-center gap-1.5 rounded-full px-2.5 py-1 text-xs font-medium ${BADGE_TONES[tone]} ${className}`}
    >
      {children}
    </span>
  );
}

export function EmptyState({
  icon,
  title,
  description,
}: Readonly<{ icon: ReactNode; title: string; description?: string }>) {
  return (
    <div className="flex h-full flex-col items-center justify-center gap-3 py-16 text-center text-slate-500">
      <div className="flex h-14 w-14 items-center justify-center rounded-2xl bg-white/5 text-slate-500 ring-1 ring-white/10">
        {icon}
      </div>
      <p className="text-sm font-medium text-slate-300">{title}</p>
      {description && <p className="max-w-sm text-xs text-slate-500">{description}</p>}
    </div>
  );
}

export function Skeleton({ className = '' }: Readonly<{ className?: string }>) {
  return <div className={`animate-pulse rounded-lg bg-white/5 ${className}`} />;
}
