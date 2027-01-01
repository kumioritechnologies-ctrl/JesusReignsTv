'use client';

import Link from 'next/link';
import { usePathname } from 'next/navigation';
import { useState } from 'react';
import { Menu, X } from 'lucide-react';
import { useAuth } from '@/state/auth/useAuth';

const NAV = [
  { href: '/watch', label: 'Watch' },
  { href: '/events', label: 'Events' },
  { href: '/prayer', label: 'Prayer' },
  { href: '/testimonies', label: 'Testimonies' },
  { href: '/partner', label: 'Partner' },
  { href: '/give', label: 'Give' },
] as const;

export function SiteHeader() {
  const pathname = usePathname();
  const auth = useAuth();
  const [open, setOpen] = useState(false);
  if (pathname.startsWith('/admin')) return null;
  const isStaff = auth.roles.length > 0;

  const linkClass = (href: string) =>
    `transition-colors ${pathname === href || pathname.startsWith(`${href}/`) ? 'text-ivory' : 'text-mist-300 hover:text-ivory'}`;

  return (
    <header className="sticky top-0 z-40 border-b border-white/10 bg-ink/95 text-ivory backdrop-blur">
      <div className="page-shell flex min-h-[4.5rem] items-center justify-between gap-4">
        <Link href="/" className="flex items-center gap-3" onClick={() => setOpen(false)}>
          <span aria-hidden className="flex h-8 w-8 items-center justify-center border border-gold-500/70 bg-ink-800">
            <span className="block h-3.5 w-[2px] bg-gold-500" />
            <span className="-ml-[1px] mt-[-6px] block h-[9px] w-[7px] border-t-2 border-gold-500" />
          </span>
          <span className="leading-none">
            <span className="block font-display text-[22px] font-medium tracking-[-0.02em] text-ivory">Jesus Reigns TV</span>
            <span className="mt-1 block text-[11px] font-medium text-gold-400">Prophetic teaching, ministry and community</span>
          </span>
        </Link>

        <nav aria-label="Main" className="hidden items-center gap-6 text-sm lg:flex">
          {NAV.map((item) => (
            <Link key={item.href} href={item.href} className={linkClass(item.href)}>{item.label}</Link>
          ))}
          {isStaff ? <Link href="/admin" className="text-gold-400 hover:text-gold-300">Admin</Link> : null}
          {auth.isAuthenticated ? (
            <div className="ml-1 flex items-center gap-4 border-l border-white/15 pl-5">
              <Link href="/member" className="text-mist-200 hover:text-ivory">My account</Link>
              <button type="button" onClick={auth.logout} className="text-mist-300 hover:text-ivory">Sign out</button>
            </div>
          ) : (
            <div className="ml-1 flex items-center gap-3 border-l border-white/15 pl-5">
              <Link href="/login" className="text-mist-200 hover:text-ivory">Sign in</Link>
              <Link href="/join" className="inline-flex min-h-10 items-center rounded-md bg-gold-500 px-4 text-sm font-semibold text-ink transition-colors hover:bg-gold-400">Join the ministry</Link>
            </div>
          )}
        </nav>

        <button
          type="button"
          className="inline-flex min-h-11 min-w-11 items-center justify-center rounded-md border border-white/15 text-ivory lg:hidden"
          aria-label={open ? 'Close menu' : 'Open menu'}
          aria-expanded={open}
          onClick={() => setOpen((v) => !v)}
        >
          {open ? <X size={20} /> : <Menu size={20} />}
        </button>
      </div>

      {open ? (
        <div className="border-t border-white/10 bg-ink px-5 pb-6 pt-3 lg:hidden">
          <nav aria-label="Mobile" className="flex flex-col text-base">
            {NAV.map((item) => (
              <Link key={item.href} href={item.href} onClick={() => setOpen(false)} className="border-b border-white/10 py-3 text-mist-200">{item.label}</Link>
            ))}
            {isStaff ? <Link href="/admin" onClick={() => setOpen(false)} className="border-b border-white/10 py-3 text-gold-400">Admin</Link> : null}
            {auth.isAuthenticated ? (
              <>
                <Link href="/member" onClick={() => setOpen(false)} className="border-b border-white/10 py-3 text-mist-200">My account</Link>
                <button type="button" onClick={auth.logout} className="py-3 text-left text-mist-200">Sign out</button>
              </>
            ) : (
              <div className="mt-4 flex gap-3">
                <Link href="/login" onClick={() => setOpen(false)} className="inline-flex min-h-11 flex-1 items-center justify-center rounded-md border border-white/20 text-ivory">Sign in</Link>
                <Link href="/join" onClick={() => setOpen(false)} className="inline-flex min-h-11 flex-1 items-center justify-center rounded-md bg-gold-500 font-semibold text-ink">Join</Link>
              </div>
            )}
          </nav>
        </div>
      ) : null}
    </header>
  );
}
