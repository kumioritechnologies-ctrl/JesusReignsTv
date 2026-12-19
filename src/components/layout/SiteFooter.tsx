import { Link } from 'react-router-dom';
import { useContent } from '@/lib/content';
import { Container } from '@/components/ui/Layout';
import { Logo } from './Logo';
import { FOOTER_NAV, LEGAL_NAV } from './nav';

const SOCIAL_LABELS = { youtube: 'YouTube', facebook: 'Facebook', instagram: 'Instagram', tiktok: 'TikTok', x: 'X' } as const;

export function SiteFooter() {
  const social = useContent('site.social');
  const contact = useContent('site.contact');
  const socialLinks = (Object.keys(SOCIAL_LABELS) as (keyof typeof SOCIAL_LABELS)[]).filter((k) => social[k]);

  return (
    <footer className="surface-dark border-t border-ivory/10">
      <Container className="grid gap-12 py-16 md:grid-cols-[1.4fr_1fr_1fr]">
        <div>
          <Logo />
          <p className="mt-5 max-w-sm text-sm leading-6 text-mist-400">
            Proclaiming Jesus Christ. Advancing the Kingdom. Reaching the world.
          </p>
          {(contact.email || contact.phone) && (
            <p className="mt-5 text-sm leading-7 text-mist-400">
              {contact.email && <a className="flex min-h-11 w-fit items-center hover:text-ivory" href={`mailto:${contact.email}`}>{contact.email}</a>}
              {contact.phone && <a className="flex min-h-11 w-fit items-center hover:text-ivory" href={`tel:${contact.phone.replace(/\s/g, '')}`}>{contact.phone}</a>}
            </p>
          )}
        </div>

        <nav aria-label="Footer">
          <h2 className="font-sans text-sm font-semibold tracking-normal text-ivory">Explore</h2>
          <ul className="mt-2 text-sm">
            {FOOTER_NAV.map((item) => (
              <li key={item.to}>
                <Link to={item.to} className="inline-flex min-h-11 items-center text-mist-400 hover:text-ivory">{item.label}</Link>
              </li>
            ))}
          </ul>
        </nav>

        <div>
          <h2 className="font-sans text-sm font-semibold tracking-normal text-ivory">Follow the ministry</h2>
          {socialLinks.length > 0 ? (
            <ul className="mt-2 text-sm">
              {socialLinks.map((k) => (
                <li key={k}>
                  <a href={social[k]} target="_blank" rel="noopener noreferrer" className="inline-flex min-h-11 items-center text-mist-400 hover:text-ivory">
                    {SOCIAL_LABELS[k]}
                  </a>
                </li>
              ))}
            </ul>
          ) : (
            <p className="mt-4 text-sm text-mist-400">Social media links will appear here once the ministry adds them.</p>
          )}
        </div>
      </Container>

      <Container className="flex flex-col gap-4 border-t border-ivory/10 py-6 text-xs text-mist-400 md:flex-row md:items-center md:justify-between">
        <p>© {new Date().getFullYear()} Jesus Reigns TV. All rights reserved.</p>
        <ul className="flex flex-wrap gap-x-6">
          {LEGAL_NAV.map((item) => (
            <li key={item.to}>
              <Link to={item.to} className="inline-flex min-h-11 items-center hover:text-ivory">{item.label}</Link>
            </li>
          ))}
        </ul>
      </Container>
    </footer>
  );
}
