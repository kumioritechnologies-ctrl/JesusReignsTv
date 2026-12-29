'use client';

import Link from 'next/link';
import { useRouter } from 'next/navigation';
import { useState, type FormEvent } from 'react';
import { Alert, Badge, Button, Card, EmptyState, ErrorState, Field, Input, LoadingState, PageHeader } from '@/components/ui';
import { errorMessage, formatDate, youtubeThumbnail } from '@/lib/format';
import { useSearchParam } from '@/lib/hooks';
import { useAnnouncements, useNewsletterConfirm, useSiteContentMap, useUnsubscribeNewsletter } from '@/state/queries/site';
import { useEvents } from '@/state/queries/community';
import { useVideos } from '@/state/queries/media';
import { ContactForm, NewsletterForm, PlaceholderNotice, SiteContentBlock } from './components';
import { AnimatedHeroVisual } from './components/AnimatedHeroVisual';
import { Reveal } from './components/Reveal';
import { useAuth } from '@/state/auth/useAuth';

function asText(value: unknown, key: string, fallback: string): string {
  if (!value || typeof value !== 'object') return fallback;
  const field = (value as Record<string, unknown>)[key];
  return typeof field === 'string' && field.trim() ? field : fallback;
}

export function HomePage() {
  const content = useSiteContentMap();
  const announcements = useAnnouncements();
  const videos = useVideos({ resultLimit: 9 });
  const events = useEvents();
  const map = content.data ?? {};
  const hero = map['home.hero'];
  const vision = map['home.vision'];
  const visionary = map['home.visionary'];
  const membership = map['home.membership'];
  const partnership = map['home.partnership'];
  const headline = asText(hero, 'headline', 'Jesus Christ is King over the world.');
  const items = videos.data?.items ?? [];
  const latest = items[0];
  const remaining = items.slice(1, 9);
  const upcoming = (events.data ?? []).filter((e) => e.status !== 'draft').slice(0, 4);

  return (
    <div className="space-y-20">
      <section className="grid overflow-hidden border border-ink/10 bg-ink text-ivory shadow-lift lg:grid-cols-[1.02fr_0.98fr]">
        <div className="flex flex-col justify-between gap-10 px-7 py-10 sm:px-10 lg:px-14 lg:py-14">
          <div>
            <p className="text-sm font-semibold text-gold-400">Jesus Reigns TV · with Yamkela Joseph</p>
            <h1 className="mt-5 max-w-xl font-display text-5xl font-medium leading-[0.98] tracking-tightest text-ivory sm:text-6xl">
              {headline}
            </h1>
            <p className="mt-6 max-w-lg text-base leading-relaxed text-mist-300">
              {asText(hero, 'supporting', 'Prophetic teaching, ministry broadcasts and a global community of faith.')}
            </p>
            <div className="mt-8 flex flex-wrap gap-3">
              <Link href={latest ? `/watch/${latest.slug}` : '/watch'} className="inline-flex min-h-12 items-center rounded-md bg-gold-500 px-6 text-sm font-semibold text-ink transition-colors hover:bg-gold-400">
                Watch the latest message
              </Link>
              <Link href="/give" className="inline-flex min-h-12 items-center rounded-md border border-white/25 px-6 text-sm font-semibold text-ivory transition-colors hover:border-gold-400 hover:text-gold-300">
                Partner with the vision
              </Link>
            </div>
          </div>
          <div className="border-t border-white/10 pt-5 text-sm text-mist-400">
            <PlaceholderNotice value={hero} />
            <p>
              Also on <a href="https://www.youtube.com/channel/UCNXFDk-tUgFMMkSfLY_bnrw" target="_blank" rel="noreferrer" className="text-gold-400 underline decoration-gold-500/40 underline-offset-4 hover:text-gold-300">YouTube</a>
            </p>
          </div>
        </div>

        <AnimatedHeroVisual video={latest} />
      </section>

      {items.length > 0 ? (
        <div className="marquee -mt-8 border-y border-ink/10 bg-ivory-50 py-3">
          <div className="marquee-track items-center gap-8 pr-8 text-sm text-mist-600">
            {[...items, ...items].map((v, i) => (
              <Link key={`${v.id}-${i}`} href={`/watch/${v.slug}`} className="flex shrink-0 items-center gap-8 whitespace-nowrap hover:text-ink">
                <span>{v.title}</span>
                <span aria-hidden className="text-gold-600">✦</span>
              </Link>
            ))}
          </div>
        </div>
      ) : null}

      {announcements.data && announcements.data.length > 0 ? (
        <section className="border-y border-ink/10 py-6">
          <div className="flex flex-wrap items-start gap-4">
            <p className="mt-0.5 shrink-0 text-sm font-semibold text-gold-700">Announcement</p>
            <div className="min-w-0 flex-1">
              <p className="font-medium text-ink">{announcements.data[0]!.title}</p>
              <p className="mt-1 text-sm leading-relaxed text-mist-600">{announcements.data[0]!.body}</p>
            </div>
          </div>
        </section>
      ) : null}

      <Reveal>
      <section>
        <div className="mb-7 flex flex-wrap items-end justify-between gap-4 border-b border-ink/10 pb-5">
          <div>
            <p className="section-label">Latest messages</p>
            <h2 className="mt-2 font-display text-4xl font-medium text-ink md:text-5xl">Watch and grow</h2>
          </div>
          <Link href="/watch" className="link-underline text-sm font-medium">Explore all messages</Link>
        </div>
        {videos.isLoading ? <LoadingState /> : videos.isError ? <ErrorState error={videos.error} onRetry={() => videos.refetch()} /> : items.length === 0 ? <EmptyState title="No messages published yet">Published videos will appear here.</EmptyState> : (
          <div className="grid gap-x-8 gap-y-10 lg:grid-cols-12">
            <div className="lg:col-span-7">
              <Link href={`/watch/${items[0]!.slug}`} className="group block">
                <div className="thumb">
                  {youtubeThumbnail(items[0]!.youtubeVideoId, items[0]!.thumbnailUrl) ? (
                    <img src={youtubeThumbnail(items[0]!.youtubeVideoId, items[0]!.thumbnailUrl) ?? ''} alt="" />
                  ) : null}
                </div>
                <div className="mt-4 flex items-start justify-between gap-4">
                  <div>
                    <p className="text-xs font-semibold text-gold-700">{items[0]!.categoryName ?? 'Message'}</p>
                    <h3 className="mt-1.5 font-display text-2xl font-medium leading-snug text-ink group-hover:underline md:text-3xl">{items[0]!.title}</h3>
                    <p className="mt-2 text-sm text-mist-600">{items[0]!.speaker ?? 'Yamkela Joseph'} · {formatDate(items[0]!.publishedAt)}</p>
                  </div>
                </div>
              </Link>
            </div>
            <div className="divide-y divide-ink/10 lg:col-span-5">
              {remaining.slice(0, 4).map((v) => (
                <Link key={v.id} href={`/watch/${v.slug}`} className="group flex gap-4 py-4 first:pt-0">
                  <div className="w-36 shrink-0 overflow-hidden bg-ink-800 sm:w-44">
                    {youtubeThumbnail(v.youtubeVideoId, v.thumbnailUrl) ? (
                      <img src={youtubeThumbnail(v.youtubeVideoId, v.thumbnailUrl) ?? ''} alt="" className="aspect-video h-full w-full object-cover transition duration-500 group-hover:scale-105" />
                    ) : <div className="aspect-video" />}
                  </div>
                  <div className="min-w-0">
                    <p className="text-xs font-semibold text-gold-700">{v.categoryName ?? 'Message'}</p>
                    <p className="mt-1 font-medium leading-snug text-ink group-hover:underline">{v.title}</p>
                    <p className="mt-1.5 text-xs text-mist-600">{formatDate(v.publishedAt)}</p>
                  </div>
                </Link>
              ))}
            </div>
          </div>
        )}
      </section>
      </Reveal>

      <Reveal>
      <section className="grid gap-10 border-y border-ink/10 py-14 lg:grid-cols-[1.15fr_0.85fr]">
        <div>
          <p className="section-label">Our vision</p>
          <h2 className="mt-3 max-w-2xl font-display text-4xl font-medium leading-tight text-ink md:text-5xl">
            {asText(vision, 'title', 'A ministry for the nations')}
          </h2>
          <p className="mt-5 max-w-2xl text-base leading-relaxed text-mist-700">
            {asText(vision, 'body', 'Jesus Reigns TV carries prophetic teaching and Gospel messages to the world, calling a generation to know Jesus Christ.')}
          </p>
          <div className="mt-7 flex flex-wrap gap-5 text-sm font-medium">
            <Link href="/about" className="link-underline">About the ministry</Link>
            <Link href="/founder" className="link-underline">Meet the founder</Link>
          </div>
        </div>
        <div className="border-l border-ink/10 pl-0 lg:pl-10">
          <p className="section-label">{asText(visionary, 'title', 'Founder & visionary')}</p>
          <p className="mt-3 font-display text-3xl font-medium text-ink">{asText(visionary, 'name', 'Yamkela Joseph')}</p>
          <p className="mt-2 text-sm text-mist-600">Father · Husband · Visionary Pioneer · Apostle · Prophet</p>
          <p className="mt-4 text-sm leading-relaxed text-mist-700">
            {asText(visionary, 'short_bio', 'Yamkela Joseph leads Jesus Reigns TV with a mandate to take the Gospel of Jesus Christ to the nations through media and ministry.')}
          </p>
          <Link href="/founder" className="link-underline mt-5 inline-block text-sm font-medium">Read the founder's story</Link>
        </div>
      </section>
      </Reveal>

      <Reveal>
      <section>
        <div className="mb-6 flex flex-wrap items-end justify-between gap-4">
          <div>
            <p className="section-label">Gather with us</p>
            <h2 className="mt-2 font-display text-4xl font-medium text-ink">Upcoming events</h2>
          </div>
          <Link href="/events" className="link-underline text-sm font-medium">All events</Link>
        </div>
        {events.isLoading ? <LoadingState /> : events.isError ? <ErrorState error={events.error} /> : upcoming.length === 0 ? <EmptyState title="No events scheduled yet">Event details will be posted here by the ministry.</EmptyState> : (
          <div className="divide-y divide-ink/10 border-y border-ink/10">
            {upcoming.map((e) => {
              const date = new Date(e.startsAt);
              return (
                <Link key={e.id} href={`/events/${e.slug}`} className="group grid grid-cols-[64px_1fr_auto] items-center gap-4 py-5 sm:grid-cols-[84px_1fr_auto]">
                  <div className="border-r border-ink/10 pr-4">
                    <p className="font-display text-3xl font-medium leading-none text-ink">{date.getDate()}</p>
                    <p className="mt-1 text-xs font-semibold text-gold-700">{date.toLocaleString('en-ZA', { month: 'short' })}</p>
                  </div>
                  <div className="min-w-0">
                    <p className="font-medium text-ink group-hover:underline">{e.title}</p>
                    <p className="mt-1 text-sm text-mist-600">{formatDate(e.startsAt, true)} · {e.isOnline ? 'Online' : e.city ?? e.venueName ?? 'Venue to follow'}</p>
                  </div>
                  <div className="flex items-center gap-2">
                    {e.status !== 'published' ? <Badge tone="warning">{e.status}</Badge> : null}
                    <span className="hidden text-sm font-medium text-mist-600 group-hover:text-ink sm:inline">Details</span>
                  </div>
                </Link>
              );
            })}
          </div>
        )}
      </section>
      </Reveal>

      <Reveal>
      <section className="bg-ink px-7 py-12 text-ivory sm:px-10">
        <div className="grid gap-8 md:grid-cols-3">
          <div>
            <p className="section-label text-gold-400">Membership</p>
            <h2 className="mt-2 font-display text-2xl font-medium text-ivory">{asText(membership, 'title', 'Grow with the ministry')}</h2>
            <p className="mt-2 text-sm leading-relaxed text-mist-300">{asText(membership, 'body', 'Join the free membership to save messages, register for events and access member resources.')}</p>
            <Link href="/membership" className="mt-4 inline-block text-sm font-semibold text-gold-400 hover:text-gold-300">Explore membership</Link>
          </div>
          <div className="border-white/10 md:border-l md:pl-8">
            <p className="section-label text-gold-400">Prayer</p>
            <h2 className="mt-2 font-display text-2xl font-medium text-ivory">We would be honoured to pray with you</h2>
            <p className="mt-2 text-sm leading-relaxed text-mist-300">Share a prayer request privately with the ministry prayer team.</p>
            <Link href="/prayer" className="mt-4 inline-block text-sm font-semibold text-gold-400 hover:text-gold-300">Send a prayer request</Link>
          </div>
          <div className="border-white/10 md:border-l md:pl-8">
            <p className="section-label text-gold-400">Partnership</p>
            <h2 className="mt-2 font-display text-2xl font-medium text-ivory">{asText(partnership, 'title', 'Partner with the vision')}</h2>
            <p className="mt-2 text-sm leading-relaxed text-mist-300">{asText(partnership, 'body', 'Giving is always voluntary. Partner through prayer, service or a financial gift.')}</p>
            <Link href="/partner" className="mt-4 inline-block text-sm font-semibold text-gold-400 hover:text-gold-300">Ways to partner</Link>
          </div>
        </div>
      </section>
      </Reveal>

      <Reveal>
      <section className="grid gap-8 rounded-lg border border-ink/10 bg-white p-8 shadow-card md:grid-cols-[0.9fr_1.1fr] md:p-10">
        <div>
          <p className="section-label">Stay close</p>
          <h2 className="mt-2 font-display text-3xl font-medium text-ink">Ministry updates, straight to your inbox</h2>
          <p className="mt-3 text-sm leading-relaxed text-mist-600">Receive new messages, events and ministry news. You can unsubscribe at any time.</p>
        </div>
        <div className="self-center"><NewsletterForm /></div>
      </section>
      </Reveal>
    </div>
  );
}

export function AboutPage() {
  const content = useSiteContentMap();
  const value = content.data?.['about.ministry'];
  return (
    <div>
      <PageHeader title="About the ministry" intro="Who we are and why we exist." />
      {content.isLoading ? <LoadingState /> : <><PlaceholderNotice value={value} /><SiteContentBlock value={value} fallback={asText(value, 'body', 'Jesus Reigns TV is a ministry committed to proclaiming Jesus Christ through media, prayer, community and partnership.')} /></>}
    </div>
  );
}

export function FounderPage() {
  const content = useSiteContentMap();
  const value = content.data?.['founder.biography'];
  const name = asText(value, 'name', 'Yamkela Joseph');
  return (
    <div>
      <PageHeader title="Founder and visionary" intro={name} />
      {content.isLoading ? <LoadingState /> : (
        <div className="space-y-4">
          <PlaceholderNotice value={value} />
          <Card>
            <h2 className="font-display text-2xl font-semibold">{name}</h2>
            <p className="mt-1 text-sm text-mist-600">Father, husband, visionary pioneer, apostle and prophet.</p>
            <p className="mt-4 whitespace-pre-line text-mist-700">{asText(value, 'story', asText(value, 'short_bio', '[Placeholder] The founder\'s biography is being prepared and can be edited in the admin panel.'))}</p>
          </Card>
          <Card><h3 className="font-medium">Calling</h3><p className="mt-2 whitespace-pre-line text-mist-700">{asText(value, 'calling', '[Placeholder] Calling details to be added by the ministry.')}</p></Card>
          <Card><h3 className="font-medium">Vision and mandate</h3><p className="mt-2 whitespace-pre-line text-mist-700">{asText(value, 'vision', '[Placeholder] Vision details to be added by the ministry.')}</p></Card>
        </div>
      )}
    </div>
  );
}

export function ContactPage() {
  return (
    <div className="space-y-6">
      <PageHeader title="Contact us" intro="Send a message and the ministry team will respond." />
      <Card><ContactForm /></Card>
      <Card><h2 className="font-display text-xl font-semibold">Newsletter</h2><div className="mt-3"><NewsletterForm /></div></Card>
    </div>
  );
}

export function LegalPage({ kind }: { kind: 'privacy' | 'terms' | 'donation' }) {
  const content = useSiteContentMap();
  const key = kind === 'privacy' ? 'policies.privacy' : kind === 'terms' ? 'policies.terms' : 'policies.donation';
  const titles = { privacy: 'Privacy policy', terms: 'Terms of use', donation: 'Donation policy' };
  const value = content.data?.[key];
  const title = asText(value, 'title', titles[kind]);
  return (
    <div>
      <PageHeader title={title} />
      {content.isLoading ? <LoadingState /> : (
        <div className="space-y-3">
          <PlaceholderNotice value={value} />
          <p className="text-sm text-mist-600">Version {asText(value, 'version', '1.0')}  -  adopted {asText(value, 'adopted_on', 'to be confirmed')}</p>
          <Card><p className="whitespace-pre-line text-sm leading-relaxed text-mist-700">{asText(value, 'text', '[Placeholder] This policy is being prepared by the ministry.')}</p></Card>
        </div>
      )}
    </div>
  );
}

export function NewsletterConfirmPage() {
  const token = useSearchParam('token');
  const confirm = useNewsletterConfirm(token);
  return (
    <div className="mx-auto max-w-lg">
      <PageHeader title="Confirm your subscription" />
      {!token ? <Alert tone="error">This link is missing its token.</Alert> : confirm.isLoading ? <LoadingState /> : confirm.isError ? <Alert tone="error">{errorMessage(confirm.error)}</Alert> : confirm.data === 'confirmed' ? <Alert tone="success">Your subscription is confirmed. Welcome!</Alert> : <Alert tone="warning">This confirmation link is {confirm.data}. Please request a new one from the website.</Alert>}
      <Link href="/" className="mt-4 inline-block text-sm underline">Back home</Link>
    </div>
  );
}

export function NewsletterUnsubscribePage() {
  const token = useSearchParam('token');
  const unsubscribe = useUnsubscribeNewsletter();
  const [done, setDone] = useState(false);
  return (
    <div className="mx-auto max-w-lg">
      <PageHeader title="Unsubscribe" />
      {!token ? <Alert tone="error">This link is missing its token.</Alert> : (
        <>
          {done ? <Alert tone="success">You have been unsubscribed.</Alert> : <Button onClick={async () => { await unsubscribe.mutateAsync(token); setDone(true); }} loading={unsubscribe.isPending}>Unsubscribe from updates</Button>}
          {unsubscribe.isError ? <Alert tone="error">{errorMessage(unsubscribe.error)}</Alert> : null}
        </>
      )}
    </div>
  );
}

export function MembershipPage() {
  const auth = useAuth();
  return (
    <div>
      <PageHeader title="Membership" intro="Free membership gives you access to your dashboard, saved videos, member resources and events." />
      <div className="grid gap-4 md:grid-cols-3">
        <Card><h3 className="font-medium">Saved videos</h3><p className="mt-2 text-sm text-mist-600">Keep the messages you want to revisit.</p></Card>
        <Card><h3 className="font-medium">Member resources</h3><p className="mt-2 text-sm text-mist-600">Announcements and resources for members.</p></Card>
        <Card><h3 className="font-medium">Events and giving</h3><p className="mt-2 text-sm text-mist-600">Register for events and manage your giving history.</p></Card>
      </div>
      <div className="mt-6 flex gap-3">
        {auth.isAuthenticated ? <Link href="/member" className="underline">Open your dashboard</Link> : <><Link href="/join" className="underline">Join the ministry</Link><Link href="/login" className="underline">Sign in</Link></>}
      </div>
    </div>
  );
}

export function JoinPage() {
  const auth = useAuth();
  const [form, setForm] = useState({ firstName: '', lastName: '', email: '', password: '', phone: '', country: '', privacyConsent: false, prefMinistryUpdates: true });
  const [error, setError] = useState<string | null>(null);
  const [done, setDone] = useState(false);
  return (
    <div className="mx-auto max-w-xl">
      <PageHeader title="Join the ministry" intro="Create your free member account." />
      {done ? <Alert tone="success">Your account has been created. You can now sign in. <button type="button" className="underline" onClick={() => auth.login('/member')}>Sign in</button></Alert> : (
        <Card>
          <form className="space-y-3" onSubmit={async (e) => {
            e.preventDefault();
            setError(null);
            try {
              const { authApi } = await import('@/state/api/endpoints');
              await authApi.register(form);
              setDone(true);
            } catch (err) { setError(errorMessage(err)); }
          }}>
            <div className="grid gap-3 sm:grid-cols-2">
              <Field label="First name"><Input required value={form.firstName} onChange={(e) => setForm({ ...form, firstName: e.target.value })} /></Field>
              <Field label="Last name"><Input required value={form.lastName} onChange={(e) => setForm({ ...form, lastName: e.target.value })} /></Field>
            </div>
            <Field label="Email address"><Input type="email" required value={form.email} onChange={(e) => setForm({ ...form, email: e.target.value })} /></Field>
            <Field label="Password" hint="At least 8 characters"><Input type="password" required minLength={8} value={form.password} onChange={(e) => setForm({ ...form, password: e.target.value })} /></Field>
            <div className="grid gap-3 sm:grid-cols-2">
              <Field label="Phone (optional)"><Input value={form.phone} onChange={(e) => setForm({ ...form, phone: e.target.value })} /></Field>
              <Field label="Country (optional)"><Input value={form.country} onChange={(e) => setForm({ ...form, country: e.target.value })} /></Field>
            </div>
            <label className="flex items-start gap-2 text-sm"><input type="checkbox" required checked={form.privacyConsent} onChange={(e) => setForm({ ...form, privacyConsent: e.target.checked })} /><span>I consent to the privacy policy.</span></label>
            <label className="flex items-start gap-2 text-sm"><input type="checkbox" checked={form.prefMinistryUpdates} onChange={(e) => setForm({ ...form, prefMinistryUpdates: e.target.checked })} /><span>Send me ministry updates.</span></label>
            {error ? <Alert tone="error">{error}</Alert> : null}
            <Button type="submit">Create account</Button>
          </form>
        </Card>
      )}
    </div>
  );
}

export function LoginPage() {
  const auth = useAuth();
  const router = useRouter();
  const [email, setEmail] = useState('');
  const [password, setPassword] = useState('');
  const [error, setError] = useState<string | null>(null);
  const [loading, setLoading] = useState(false);

  const onSubmit = async (event: FormEvent) => {
    event.preventDefault();
    setError(null);
    setLoading(true);
    try {
      const user = await auth.passwordLogin(email, password);
      const returnTo = new URLSearchParams(window.location.search).get('returnTo');
      const target = user.roles.length > 0 ? '/admin' : '/member';
      router.replace(returnTo && returnTo.startsWith('/') ? returnTo : target);
    } catch (err) {
      setError(errorMessage(err));
    } finally {
      setLoading(false);
    }
  };

  if (auth.isAuthenticated) {
    return (
      <div className="mx-auto max-w-md">
        <PageHeader title="Sign in" />
        <Card>
          <p className="text-sm">You are signed in as {auth.user?.email}.</p>
          <div className="mt-3 flex gap-4 text-sm font-medium">
            <Link href={auth.roles.length ? '/admin' : '/member'} className="link-underline">{auth.roles.length ? 'Open admin' : 'Open dashboard'}</Link>
            <button type="button" className="link-underline" onClick={auth.logout}>Sign out</button>
          </div>
        </Card>
      </div>
    );
  }

  return (
    <div className="mx-auto grid max-w-5xl overflow-hidden border border-ink/10 bg-white shadow-lift md:grid-cols-[0.95fr_1.05fr]">
      <div className="hidden flex-col justify-between bg-ink p-10 text-ivory md:flex lg:p-14">
        <div>
          <p className="font-display text-2xl font-medium text-ivory">Jesus Reigns TV</p>
          <p className="mt-1 text-xs font-medium text-gold-400">Prophetic teaching, ministry and community</p>
        </div>
        <div>
          <p className="font-display text-4xl font-medium leading-[1.08] text-ivory">
            One sign-in for the whole ministry.
          </p>
          <p className="mt-5 max-w-sm text-sm leading-relaxed text-mist-300">
            Members open their dashboard, saved messages and giving. Staff open the administration panel their role covers.
          </p>
        </div>
        <p className="text-xs text-mist-500">Secure sessions powered by OpenIddict.</p>
      </div>
      <div className="p-8 sm:p-10 lg:p-14">
        <p className="section-label">Welcome back</p>
        <h1 className="mt-2 font-display text-4xl font-medium text-ink">Sign in</h1>
        <p className="mt-2 text-sm leading-relaxed text-mist-600">Your role decides where you land after signing in.</p>
        <form className="mt-8 space-y-4" onSubmit={onSubmit}>
          <Field label="Email address"><Input type="email" required autoComplete="username" value={email} onChange={(e) => setEmail(e.target.value)} /></Field>
          <Field label="Password"><Input type="password" required autoComplete="current-password" value={password} onChange={(e) => setPassword(e.target.value)} /></Field>
          {error ? <Alert tone="error">{error}</Alert> : null}
          <Button type="submit" loading={loading} className="w-full">Sign in</Button>
        </form>
        <div className="mt-6 flex flex-wrap justify-between gap-2 text-sm text-mist-600">
          <span>No account yet? <Link href="/join" className="link-underline font-medium text-ink">Join the ministry</Link></span>
          <Link href="/forgot-password" className="link-underline">Forgot password?</Link>
        </div>
      </div>
    </div>
  );
}

export function ForgotPasswordPage() {
  const [email, setEmail] = useState('');
  const [done, setDone] = useState(false);
  const [error, setError] = useState<string | null>(null);
  return (
    <div className="mx-auto max-w-md">
      <PageHeader title="Forgot your password?" intro="Enter your email and we will send you a reset link." />
      <Card>
        {done ? <Alert tone="success">If that email has an account, a reset link has been queued and will arrive shortly.</Alert> : (
          <form className="space-y-3" onSubmit={async (e) => {
            e.preventDefault();
            setError(null);
            try {
              const { authApi } = await import('@/state/api/endpoints');
              await authApi.forgotPassword(email);
              setDone(true);
            } catch (err) { setError(errorMessage(err)); }
          }}>
            <Field label="Email address"><Input type="email" required value={email} onChange={(e) => setEmail(e.target.value)} /></Field>
            {error ? <Alert tone="error">{error}</Alert> : null}
            <Button type="submit">Send reset link</Button>
          </form>
        )}
      </Card>
    </div>
  );
}

export function ResetPasswordPage() {
  const emailParam = useSearchParam('email') ?? '';
  const tokenParam = useSearchParam('token') ?? '';
  const [password, setPassword] = useState('');
  const [done, setDone] = useState(false);
  const [error, setError] = useState<string | null>(null);
  return (
    <div className="mx-auto max-w-md">
      <PageHeader title="Choose a new password" />
      <Card>
        {done ? <Alert tone="success">Your password has been changed. <Link href="/login" className="underline">Sign in</Link></Alert> : (
          <form className="space-y-3" onSubmit={async (e) => {
            e.preventDefault();
            setError(null);
            try {
              const { authApi } = await import('@/state/api/endpoints');
              await authApi.resetPassword({ email: emailParam, token: tokenParam, newPassword: password });
              setDone(true);
            } catch (err) { setError(errorMessage(err)); }
          }}>
            <Field label="Email address"><Input type="email" required value={emailParam} readOnly /></Field>
            <Field label="New password" hint="At least 8 characters"><Input type="password" required minLength={8} value={password} onChange={(e) => setPassword(e.target.value)} /></Field>
            {error ? <Alert tone="error">{error}</Alert> : null}
            <Button type="submit">Reset password</Button>
          </form>
        )}
      </Card>
    </div>
  );
}



