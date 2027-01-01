'use client';

import Link from 'next/link';
import { usePathname } from 'next/navigation';
import type { ReactNode } from 'react';
import { canAccess, cn, ROLE_LABELS } from '@/lib/format';
import { useAuth } from '@/state/auth/useAuth';

const SECTIONS: Array<{ heading: string; items: Array<{ href: string; label: string; area: string }> }> = [
  { heading: 'Overview', items: [{ href: '/admin', label: 'Dashboard', area: 'overview' }] },
  {
    heading: 'Website',
    items: [
      { href: '/admin/content', label: 'Website content', area: 'content' },
      { href: '/admin/media', label: 'Media library', area: 'media' },
      { href: '/admin/events', label: 'Events', area: 'events' },
      { href: '/admin/announcements', label: 'Announcements', area: 'announcements' },
      { href: '/admin/resources', label: 'Member resources', area: 'announcements' },
    ],
  },
  {
    heading: 'People',
    items: [
      { href: '/admin/members', label: 'Members', area: 'members' },
      { href: '/admin/prayer', label: 'Prayer requests', area: 'prayer' },
      { href: '/admin/testimonies', label: 'Testimonies', area: 'testimonies' },
      { href: '/admin/newsletter', label: 'Newsletter', area: 'newsletter' },
      { href: '/admin/updates', label: 'Ministry updates', area: 'newsletter' },
      { href: '/admin/contact', label: 'Contact messages', area: 'contact' },
    ],
  },
  {
    heading: 'Partnership and giving',
    items: [
      { href: '/admin/partners', label: 'Partners / offers', area: 'partnership' },
      { href: '/admin/donations', label: 'Donations', area: 'finance' },
      { href: '/admin/recurring', label: 'Recurring giving', area: 'finance' },
      { href: '/admin/refunds', label: 'Refunds', area: 'finance' },
      { href: '/admin/payment-events', label: 'Payment notifications', area: 'finance' },
      { href: '/admin/giving-settings', label: 'Giving settings', area: 'givingSettings' },
    ],
  },
  { heading: 'Access', items: [{ href: '/admin/roles', label: 'Staff roles', area: 'roles' }] },
];

export function AdminShell({ children }: { children: ReactNode }) {
  const pathname = usePathname();
  const auth = useAuth();

  if (auth.status === 'loading') return <div className="p-8 text-sm text-mist-600">Loading...</div>;
  if (!auth.isAuthenticated) {
    return (
      <div className="mx-auto max-w-md p-8">
        <h1 className="text-2xl font-semibold">Staff sign in required</h1>
        <p className="mt-2 text-sm text-mist-600">Sign in with a staff account to open the administration panel.</p>
        <button type="button" onClick={() => auth.login('/admin')} className="mt-4 min-h-11 rounded-md bg-ink px-4 py-2 text-sm text-ivory">Sign in</button>
      </div>
    );
  }
  if (auth.roles.length === 0) {
    return <div className="mx-auto max-w-md p-8"><h1 className="text-2xl font-semibold">No staff access</h1><p className="mt-2 text-sm text-mist-600">Your account does not have a staff role yet.</p></div>;
  }

  const visibleSections = SECTIONS.map((section) => ({
    ...section,
    items: section.items.filter((item) => canAccess(item.area, auth.roles)),
  })).filter((section) => section.items.length > 0);

  return (
    <div className="mx-auto grid max-w-7xl gap-6 px-4 py-6 md:grid-cols-[240px_1fr]">
      <aside className="rounded-lg border border-mist-200 bg-white p-4">
        <p className="font-display text-lg font-semibold">Admin</p>
        <p className="mt-1 text-xs text-mist-600">{auth.user?.displayName}  -  {auth.roles.map((r) => ROLE_LABELS[r] ?? r).join(', ')}</p>
        <nav aria-label="Admin" className="mt-4 space-y-4 text-sm">
          {visibleSections.map((section) => (
            <div key={section.heading}>
              <p className="text-xs font-semibold uppercase tracking-wide text-mist-500">{section.heading}</p>
              <ul className="mt-1 space-y-1">
                {section.items.map((item) => (
                  <li key={item.href}>
                    <Link
                      href={item.href}
                      className={cn('block rounded px-2 py-1.5 hover:bg-ivory-100', pathname === item.href ? 'bg-ivory-200 font-medium text-ink' : 'text-mist-700')}
                    >
                      {item.label}
                    </Link>
                  </li>
                ))}
              </ul>
            </div>
          ))}
        </nav>
        <div className="mt-6 flex flex-col gap-2 border-t border-mist-200 pt-4 text-sm">
          <Link href="/" className="text-mist-600 hover:text-ink">View website</Link>
          <button type="button" onClick={auth.logout} className="text-left text-mist-600 hover:text-ink">Sign out</button>
        </div>
      </aside>
      <div className="min-w-0">{children}</div>
    </div>
  );
}
