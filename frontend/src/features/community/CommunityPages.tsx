'use client';

import Link from 'next/link';
import { useState, type FormEvent } from 'react';
import { Alert, Badge, Button, Card, EmptyState, ErrorState, Field, Input, LoadingState, PageHeader, Select, Textarea } from '@/components/ui';
import { errorMessage, formatDate, humanize, PRAYER_CATEGORIES } from '@/lib/format';
import { useAuth } from '@/state/auth/useAuth';
import {
  useEvent, useEventCounts, useEvents, useMyPrayer, useMyRegistrations, useMyTestimonies, usePublicTestimonies,
  useRegisterForEvent, useSubmitPrayer, useSubmitTestimony, useWithdrawPrayer, useWithdrawTestimony, useCancelMyRegistration,
} from '@/state/queries/community';

export function EventsPage() {
  const events = useEvents();
  return (
    <div>
      <PageHeader title="Events" intro="Conferences, services, outreach and prayer meetings with Jesus Reigns TV." />
      {events.isLoading ? <LoadingState /> : events.isError ? <ErrorState error={events.error} onRetry={() => events.refetch()} /> : !events.data?.length ? <EmptyState title="No events scheduled yet">Event details will be posted here by the ministry.</EmptyState> : (
        <div className="divide-y divide-ink/10 border-y border-ink/10">
          {events.data.map((e) => {
            const date = new Date(e.startsAt);
            return (
              <Link key={e.id} href={`/events/${e.slug}`} className="group grid gap-4 py-7 sm:grid-cols-[92px_1fr_auto] sm:items-start">
                <div className="border-ink/10 sm:border-r sm:pr-5">
                  <p className="font-display text-4xl font-medium leading-none text-ink">{date.getDate()}</p>
                  <p className="mt-1 text-xs font-semibold text-gold-700">{date.toLocaleString('en-ZA', { month: 'long' })} {date.getFullYear()}</p>
                </div>
                <div className="min-w-0">
                  <div className="flex flex-wrap items-center gap-2">
                    <h2 className="font-display text-2xl font-medium text-ink group-hover:underline">{e.title}</h2>
                    {e.status !== 'published' ? <Badge tone="warning">{humanize(e.status)}</Badge> : null}
                  </div>
                  <p className="mt-1.5 text-sm text-mist-600">{formatDate(e.startsAt, true)} · {e.isOnline ? 'Online' : [e.venueName, e.city].filter(Boolean).join(', ') || 'Venue to follow'}</p>
                  {e.summary ? <p className="mt-2 max-w-2xl text-sm leading-relaxed text-mist-700">{e.summary}</p> : null}
                </div>
                <span className="self-center text-sm font-semibold text-ink sm:self-start sm:pt-1">View details</span>
              </Link>
            );
          })}
        </div>
      )}
    </div>
  );
}

export function EventPage({ slug }: { slug: string }) {
  const event = useEvent(slug);
  const counts = useEventCounts(event.data?.id);
  const register = useRegisterForEvent();
  const [form, setForm] = useState({ fullName: '', email: '', phone: '', attendeesCount: 1, notes: '' });
  const [message, setMessage] = useState<string | null>(null);
  const [error, setError] = useState<string | null>(null);

  if (event.isLoading) return <LoadingState />;
  if (event.isError) return <ErrorState error={event.error} onRetry={() => event.refetch()} />;
  if (!event.data) return <EmptyState title="Event not found" />;
  const e = event.data;
  const date = new Date(e.startsAt);

  const onSubmit = async (ev: FormEvent) => {
    ev.preventDefault();
    setError(null);
    setMessage(null);
    try {
      const result = await register.mutateAsync({ eventId: e.id, ...form });
      if (!result) setMessage('Thanks. If this address was already registered, no new registration was stored.');
      else setMessage(result.status === 'waitlisted' ? 'You are on the waitlist.' : 'You are registered. A confirmation email has been queued.');
    } catch (err) { setError(errorMessage(err)); }
  };

  return (
    <div>
      <div className="mb-8 border-b border-ink/10 pb-7">
        <div className="flex flex-wrap items-center gap-2 text-xs font-semibold text-gold-700">
          <Link href="/events" className="hover:underline">Events</Link>
          <span aria-hidden>/</span>
          <span>{humanize(e.eventType)}</span>
        </div>
        <div className="mt-3 flex flex-wrap items-start justify-between gap-4">
          <h1 className="max-w-3xl font-display text-4xl font-medium leading-[1.05] text-ink md:text-5xl">{e.title}</h1>
          {e.status !== 'published' ? <Badge tone="warning">{humanize(e.status)}</Badge> : null}
        </div>
        <p className="mt-4 text-sm text-mist-600">{date.toLocaleDateString('en-ZA', { weekday: 'long', day: 'numeric', month: 'long', year: 'numeric' })} at {date.toLocaleTimeString('en-ZA', { hour: '2-digit', minute: '2-digit' })} ({e.timezone})</p>
      </div>

      <div className="grid items-start gap-8 lg:grid-cols-[1.1fr_0.9fr]">
        <div className="space-y-6">
          <div className="border border-ink/10 bg-white p-7 shadow-card">
            <p className="section-label">Location</p>
            <p className="mt-2 font-display text-2xl font-medium text-ink">{e.isOnline ? 'Online event' : e.venueName || 'Venue to follow'}</p>
            <p className="mt-1 text-sm leading-relaxed text-mist-600">{[e.address, e.city, e.country].filter(Boolean).join(', ') || (e.isOnline ? 'Join details will be shared by the ministry.' : '')}</p>
            {counts.data ? <p className="mt-4 border-t border-ink/10 pt-4 text-sm text-mist-600">{counts.data.registeredAttendees} registered{counts.data.capacity ? ` of ${counts.data.capacity}` : ''}{counts.data.waitlistedAttendees ? ` · ${counts.data.waitlistedAttendees} waitlisted` : ''}</p> : null}
          </div>
          {e.summary || e.description ? (
            <div className="max-w-2xl">
              {e.summary ? <p className="font-display text-2xl font-medium leading-snug text-ink">{e.summary}</p> : null}
              {e.description ? <p className="mt-4 whitespace-pre-line text-[15px] leading-relaxed text-mist-700">{e.description}</p> : null}
            </div>
          ) : null}
          {e.contactEmail || e.contactPhone ? <p className="text-sm text-mist-600">Contact: {e.contactEmail} {e.contactPhone}</p> : null}
        </div>

        <div>
          {e.registrationEnabled ? (
            <Card>
              <p className="section-label">Reserve your place</p>
              <h2 className="mt-2 font-display text-3xl font-medium text-ink">Register</h2>
              <form className="mt-5 space-y-4" onSubmit={onSubmit}>
                <div className="grid gap-4 sm:grid-cols-2">
                  <Field label="Full name"><Input required value={form.fullName} onChange={(x) => setForm({ ...form, fullName: x.target.value })} /></Field>
                  <Field label="Email address"><Input type="email" required value={form.email} onChange={(x) => setForm({ ...form, email: x.target.value })} /></Field>
                  <Field label="Phone (optional)"><Input value={form.phone} onChange={(x) => setForm({ ...form, phone: x.target.value })} /></Field>
                  <Field label="Number attending"><Input type="number" min={1} max={20} required value={form.attendeesCount} onChange={(x) => setForm({ ...form, attendeesCount: Number(x.target.value) })} /></Field>
                </div>
                <Field label="Notes (optional)"><Textarea value={form.notes} onChange={(x) => setForm({ ...form, notes: x.target.value })} /></Field>
                {error ? <Alert tone="error">{error}</Alert> : null}
                {message ? <Alert tone="success">{message}</Alert> : null}
                <Button type="submit" loading={register.isPending} className="w-full">Register</Button>
              </form>
            </Card>
          ) : e.registrationUrl ? <a href={e.registrationUrl} className="link-underline" target="_blank" rel="noreferrer">Register externally</a> : <Alert tone="info">Registration details will be shared by the ministry.</Alert>}
        </div>
      </div>
    </div>
  );
}

export function PrayerPage() {
  const submit = useSubmitPrayer();
  const [form, setForm] = useState({ name: '', email: '', category: 'healing', request: '', followUpPermitted: true, isConfidential: false, privacyConsent: false });
  const [done, setDone] = useState(false);
  return (
    <div className="mx-auto max-w-2xl">
      <PageHeader title="Prayer requests" intro="Share a prayer request. No prayer request is ever shown publicly." />
      {done ? <Alert tone="success">Thank you. Your prayer request has been received.</Alert> : null}
      <Card>
        <form className="space-y-3" onSubmit={async (e) => {
          e.preventDefault();
          await submit.mutateAsync(form);
          setDone(true);
          setForm({ ...form, request: '' });
        }}>
          <div className="grid gap-3 sm:grid-cols-2">
            <Field label="Name (optional)"><Input value={form.name} onChange={(e) => setForm({ ...form, name: e.target.value })} /></Field>
            <Field label="Email (optional, for follow-up)"><Input type="email" value={form.email} onChange={(e) => setForm({ ...form, email: e.target.value })} /></Field>
          </div>
          <Field label="Category">
            <Select value={form.category} onChange={(e) => setForm({ ...form, category: e.target.value })}>
              {PRAYER_CATEGORIES.map((c) => <option key={c} value={c}>{humanize(c)}</option>)}
            </Select>
          </Field>
          <Field label="Your prayer request"><Textarea required minLength={3} maxLength={5000} value={form.request} onChange={(e) => setForm({ ...form, request: e.target.value })} /></Field>
          <label className="flex items-center gap-2 text-sm"><input type="checkbox" checked={form.followUpPermitted} onChange={(e) => setForm({ ...form, followUpPermitted: e.target.checked })} /> I am happy to be contacted for follow-up</label>
          <label className="flex items-center gap-2 text-sm"><input type="checkbox" checked={form.isConfidential} onChange={(e) => setForm({ ...form, isConfidential: e.target.checked })} /> Submit privately (ministry leadership only)</label>
          <label className="flex items-start gap-2 text-sm"><input type="checkbox" required checked={form.privacyConsent} onChange={(e) => setForm({ ...form, privacyConsent: e.target.checked })} /> <span>I consent to my request being handled according to the privacy policy.</span></label>
          {submit.isError ? <Alert tone="error">{errorMessage(submit.error)}</Alert> : null}
          <Button type="submit" loading={submit.isPending}>Send prayer request</Button>
        </form>
      </Card>
    </div>
  );
}

export function TestimoniesPage() {
  const list = usePublicTestimonies();
  return (
    <div>
      <PageHeader title="Testimonies" intro="Stories of God's grace from the Jesus Reigns TV community." actions={<Link href="/testimonies/share" className="text-sm underline">Share your testimony</Link>} />
      {list.isLoading ? <LoadingState /> : list.isError ? <ErrorState error={list.error} onRetry={() => list.refetch()} /> : !list.data?.length ? <EmptyState title="No testimonies published yet">Approved testimonies will appear here.</EmptyState> : (
        <div className="space-y-4">
          {list.data.map((t) => (
            <Card key={t.id}>
              <div className="flex items-start justify-between gap-2"><h2 className="font-display text-xl font-semibold">{t.title || 'A testimony of grace'}</h2>{t.isFeatured ? <Badge tone="gold">Featured</Badge> : null}</div>
              <p className="mt-2 whitespace-pre-line text-mist-700">{t.body}</p>
              <p className="mt-3 text-sm text-mist-600"> -  {t.displayName}  -  {formatDate(t.publishedAt)}</p>
            </Card>
          ))}
        </div>
      )}
    </div>
  );
}

export function ShareTestimonyPage() {
  const submit = useSubmitTestimony();
  const [form, setForm] = useState({ submitterName: '', email: '', title: '', body: '', consentToPublish: false, nameDisplay: 'first_name_only', videoUrl: '' });
  const [done, setDone] = useState(false);
  return (
    <div className="mx-auto max-w-2xl">
      <PageHeader title="Share your testimony" intro="Testimonies are reviewed before being published." />
      {done ? <Alert tone="success">Thank you. Your testimony has been submitted for review.</Alert> : null}
      <Card>
        <form className="space-y-3" onSubmit={async (e) => {
          e.preventDefault();
          await submit.mutateAsync({ ...form, videoUrl: form.videoUrl || null });
          setDone(true);
        }}>
          <div className="grid gap-3 sm:grid-cols-2">
            <Field label="Your name"><Input required value={form.submitterName} onChange={(e) => setForm({ ...form, submitterName: e.target.value })} /></Field>
            <Field label="Email (optional)"><Input type="email" value={form.email} onChange={(e) => setForm({ ...form, email: e.target.value })} /></Field>
          </div>
          <Field label="Title (optional)"><Input value={form.title} onChange={(e) => setForm({ ...form, title: e.target.value })} /></Field>
          <Field label="Testimony" hint="At least 20 characters"><Textarea required minLength={20} maxLength={10000} value={form.body} onChange={(e) => setForm({ ...form, body: e.target.value })} /></Field>
          <Field label="Video link (optional, https)"><Input value={form.videoUrl} onChange={(e) => setForm({ ...form, videoUrl: e.target.value })} /></Field>
          <Field label="How should your name appear?">
            <Select value={form.nameDisplay} onChange={(e) => setForm({ ...form, nameDisplay: e.target.value })}>
              <option value="full_name">Full name</option>
              <option value="first_name_only">First name only</option>
              <option value="anonymous">Anonymous</option>
            </Select>
          </Field>
          <label className="flex items-start gap-2 text-sm"><input type="checkbox" required checked={form.consentToPublish} onChange={(e) => setForm({ ...form, consentToPublish: e.target.checked })} /> <span>I consent to my testimony being published on the website.</span></label>
          {submit.isError ? <Alert tone="error">{errorMessage(submit.error)}</Alert> : null}
          <Button type="submit" loading={submit.isPending}>Share testimony</Button>
        </form>
      </Card>
    </div>
  );
}

export function MyPrayerPage() {
  const auth = useAuth();
  const list = useMyPrayer();
  const withdraw = useWithdrawPrayer();
  if (!auth.isAuthenticated) return <p>Please sign in.</p>;
  return (
    <div>
      <PageHeader title="My prayer requests" />
      {list.isLoading ? <LoadingState /> : !list.data?.length ? <EmptyState title="No prayer requests yet" /> : (
        <div className="space-y-3">{list.data.map((p) => (
          <Card key={p.id}>
            <div className="flex justify-between gap-3"><div><p className="font-medium">{humanize(p.category)}  -  {humanize(p.status)}</p><p className="mt-1 whitespace-pre-line text-sm text-mist-700">{p.request}</p><p className="mt-1 text-xs text-mist-500">{formatDate(p.createdAt)}</p></div><Button variant="outline" onClick={async () => { if (window.confirm('Withdraw this request?')) await withdraw.mutateAsync(p.id); }}>Withdraw</Button></div>
          </Card>
        ))}</div>
      )}
    </div>
  );
}

export function MyTestimoniesPage() {
  const auth = useAuth();
  const list = useMyTestimonies();
  const withdraw = useWithdrawTestimony();
  if (!auth.isAuthenticated) return <p>Please sign in.</p>;
  return (
    <div>
      <PageHeader title="My testimonies" actions={<Link href="/testimonies/share" className="text-sm underline">Share another</Link>} />
      {list.isLoading ? <LoadingState /> : !list.data?.length ? <EmptyState title="No testimonies yet" /> : (
        <div className="space-y-3">{list.data.map((t) => (
          <Card key={t.id}>
            <div className="flex justify-between gap-3"><div><p className="font-medium">{t.title || 'Testimony'}  -  <Badge>{humanize(t.status)}</Badge></p><p className="mt-1 whitespace-pre-line text-sm text-mist-700">{t.body}</p>{t.reviewNote ? <p className="mt-2 text-xs text-mist-600">Review note: {t.reviewNote}</p> : null}</div><Button variant="outline" onClick={async () => { if (window.confirm('Delete this testimony?')) await withdraw.mutateAsync(t.id); }}>Delete</Button></div>
          </Card>
        ))}</div>
      )}
    </div>
  );
}

export function MyEventsPage() {
  const auth = useAuth();
  const list = useMyRegistrations();
  const cancel = useCancelMyRegistration();
  if (!auth.isAuthenticated) return <p>Please sign in.</p>;
  return (
    <div>
      <PageHeader title="My events" actions={<Link href="/events" className="text-sm underline">Browse events</Link>} />
      {list.isLoading ? <LoadingState /> : !list.data?.length ? <EmptyState title="No event registrations yet" /> : (
        <div className="space-y-3">{list.data.map((r) => (
          <Card key={r.id}>
            <div className="flex justify-between gap-3"><div><p className="font-medium">{r.eventTitle ?? 'Event'}</p><p className="text-sm text-mist-600">{formatDate(r.eventStartsAt, true)}  -  {r.attendeesCount} attending  -  <Badge>{humanize(r.status)}</Badge></p></div>{r.status !== 'cancelled' ? <Button variant="outline" onClick={async () => { if (window.confirm('Cancel this registration?')) await cancel.mutateAsync(r.id); }}>Cancel</Button> : null}</div>
          </Card>
        ))}</div>
      )}
    </div>
  );
}
