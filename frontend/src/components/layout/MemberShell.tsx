'use client';

import Link from 'next/link';
import { usePathname } from 'next/navigation';
import type { ReactNode } from 'react';
import { Button, Card, LoadingState } from '@/components/ui';
import { cn } from '@/lib/format';
import { useAuth } from '@/state/auth/useAuth';

const LINKS = [
  ['/member', 'Dashboard'], ['/member/profile', 'Profile'], ['/member/settings', 'Settings'],
  ['/member/announcements', 'Announcements'], ['/member/resources', 'Resources'], ['/member/saved', 'Saved videos'],
  ['/member/prayer', 'Prayer'], ['/member/testimonies', 'Testimonies'], ['/member/events', 'Events'], ['/member/giving', 'Giving'],
] as const;

export function MemberShell({ children }: { children: ReactNode }) {
  const auth = useAuth();
  const pathname = usePathname();
  if (auth.status === 'loading') return <LoadingState />;
  if (!auth.isAuthenticated) {
    return (
      <Card className="mx-auto max-w-md">
        <h1 className="font-display text-2xl font-semibold">Sign in to your account</h1>
        <p className="mt-1 text-sm text-mist-600">Your member dashboard and saved items are waiting.</p>
        <Button className="mt-4" onClick={() => auth.login(pathname)}>Sign in</Button>
      </Card>
    );
  }
  return (
    <div className="grid gap-6 md:grid-cols-[220px_1fr]">
      <aside>
        <nav aria-label="Member area" className="flex flex-wrap gap-1 rounded-lg border border-mist-200 bg-white p-3 text-sm md:flex-col">
          {LINKS.map(([href, label]) => (
            <Link key={href} href={href} className={cn('block rounded px-2 py-1.5', pathname === href ? 'bg-ivory-200 font-medium text-ink' : 'text-mist-700 hover:bg-ivory-100')}>{label}</Link>
          ))}
        </nav>
      </aside>
      <div className="min-w-0">{children}</div>
    </div>
  );
}
