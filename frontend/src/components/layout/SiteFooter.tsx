'use client';

import Link from 'next/link';
import { useSiteContentMap } from '@/state/queries/site';

function text(value: unknown, key: string): string {
  if (!value || typeof value !== 'object') return '';
  const field = (value as Record<string, unknown>)[key];
  return typeof field === 'string' ? field : '';
}

export function SiteFooter() {
  const content = useSiteContentMap();
  const map = content.data ?? {};
  const contact = map['site.contact'];
  const social = map['site.social'];
  const email = text(contact, 'email');
  const phone = text(contact, 'phone');
  const hours = text(contact, 'office_hours');
  const youtube = text(social, 'youtube');
  const facebook = text(social, 'facebook');

  return (
    <footer className="mt-20 border-t border-white/10 bg-ink text-mist-300">
      <div className="page-shell grid gap-10 py-14 md:grid-cols-[1.4fr_1fr_1fr]">
        <div>
          <p className="font-display text-2xl font-medium text-ivory">Jesus Reigns TV</p>
          <p className="mt-3 max-w-sm text-sm leading-relaxed text-mist-400">
            Prophetic teaching, ministry broadcasts and community with Yamkela Joseph — taking the Gospel of Jesus Christ to the nations.
          </p>
          <div className="mt-5 flex flex-wrap gap-4 text-sm">
            {youtube ? <a href={youtube} target="_blank" rel="noreferrer" className="text-gold-400 hover:text-gold-300">YouTube</a> : null}
            {facebook ? <a href={facebook} target="_blank" rel="noreferrer" className="text-gold-400 hover:text-gold-300">Facebook</a> : null}
          </div>
        </div>
        <div>
          <p className="text-sm font-semibold text-ivory">Explore</p>
          <nav aria-label="Footer" className="mt-4 flex flex-col gap-2.5 text-sm">
            <Link href="/about" className="hover:text-ivory">About the ministry</Link>
            <Link href="/founder" className="hover:text-ivory">Founder</Link>
            <Link href="/watch" className="hover:text-ivory">Watch messages</Link>
            <Link href="/events" className="hover:text-ivory">Events</Link>
            <Link href="/prayer" className="hover:text-ivory">Prayer</Link>
            <Link href="/testimonies" className="hover:text-ivory">Testimonies</Link>
            <Link href="/give" className="hover:text-ivory">Give</Link>
          </nav>
        </div>
        <div>
          <p className="text-sm font-semibold text-ivory">Connect</p>
          <div className="mt-4 space-y-2.5 text-sm">
            {email ? <a href={`mailto:${email}`} className="block break-words hover:text-ivory">{email}</a> : null}
            {phone ? <p>{phone}</p> : null}
            {hours ? <p className="text-mist-400">{hours}</p> : null}
            <Link href="/contact" className="inline-block text-gold-400 hover:text-gold-300">Send an enquiry</Link>
          </div>
          <nav className="mt-5 flex flex-wrap gap-4 text-xs text-mist-400">
            <Link href="/privacy">Privacy</Link>
            <Link href="/terms">Terms</Link>
            <Link href="/donation-policy">Donation policy</Link>
          </nav>
        </div>
      </div>
      <div className="border-t border-white/10 py-5">
        <div className="page-shell flex flex-wrap items-center justify-between gap-2 text-xs text-mist-500">
          <p>© {new Date().getFullYear()} Jesus Reigns TV. All rights reserved.</p>
          <p>Ministry website, community and giving.</p>
        </div>
      </div>
    </footer>
  );
}
