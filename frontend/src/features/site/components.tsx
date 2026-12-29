'use client';

import { useState, type FormEvent } from 'react';
import { Alert, Button, Field, Input, Textarea } from '@/components/ui';
import { errorMessage, formatDate } from '@/lib/format';
import { useSubmitContact, useSubscribeNewsletter } from '@/state/queries/site';

export function NewsletterForm() {
  const subscribe = useSubscribeNewsletter();
  const [email, setEmail] = useState('');
  const [fullName, setFullName] = useState('');
  const [done, setDone] = useState(false);

  const onSubmit = async (event: FormEvent) => {
    event.preventDefault();
    setDone(false);
    await subscribe.mutateAsync({ email, fullName, source: 'website' });
    setDone(true);
    setEmail('');
    setFullName('');
  };

  return (
    <form onSubmit={onSubmit} className="space-y-3">
      <div className="grid gap-3 sm:grid-cols-2">
        <Field label="Name (optional)"><Input value={fullName} onChange={(e) => setFullName(e.target.value)} autoComplete="name" /></Field>
        <Field label="Email address"><Input type="email" required value={email} onChange={(e) => setEmail(e.target.value)} autoComplete="email" /></Field>
      </div>
      {subscribe.isError ? <Alert tone="error">{errorMessage(subscribe.error)}</Alert> : null}
      {done ? <Alert tone="success">Thank you. Please check your inbox to confirm your subscription.</Alert> : null}
      <Button type="submit" loading={subscribe.isPending}>Subscribe to updates</Button>
    </form>
  );
}

export function ContactForm() {
  const submit = useSubmitContact();
  const [form, setForm] = useState({ fullName: '', email: '', phone: '', subject: '', message: '' });
  const [done, setDone] = useState(false);

  const onSubmit = async (event: FormEvent) => {
    event.preventDefault();
    setDone(false);
    await submit.mutateAsync(form);
    setDone(true);
    setForm({ fullName: '', email: '', phone: '', subject: '', message: '' });
  };

  return (
    <form onSubmit={onSubmit} className="space-y-3">
      <div className="grid gap-3 sm:grid-cols-2">
        <Field label="Full name"><Input required value={form.fullName} onChange={(e) => setForm({ ...form, fullName: e.target.value })} /></Field>
        <Field label="Email address"><Input type="email" required value={form.email} onChange={(e) => setForm({ ...form, email: e.target.value })} /></Field>
        <Field label="Phone (optional)"><Input value={form.phone} onChange={(e) => setForm({ ...form, phone: e.target.value })} /></Field>
        <Field label="Subject (optional)"><Input value={form.subject} onChange={(e) => setForm({ ...form, subject: e.target.value })} /></Field>
      </div>
      <Field label="Message"><Textarea required minLength={5} value={form.message} onChange={(e) => setForm({ ...form, message: e.target.value })} /></Field>
      {submit.isError ? <Alert tone="error">{errorMessage(submit.error)}</Alert> : null}
      {done ? <Alert tone="success">Your message has been sent. We will be in touch.</Alert> : null}
      <Button type="submit" loading={submit.isPending}>Send message</Button>
    </form>
  );
}

export function SiteContentBlock({ value, fallback }: { value: unknown; fallback: string }) {
  const data = (value && typeof value === 'object' ? value : {}) as Record<string, unknown>;
  const title = typeof data.title === 'string' && data.title ? data.title : undefined;
  const body = typeof data.body === 'string' && data.body ? data.body : typeof data.story === 'string' && data.story ? data.story : fallback;
  return (
    <div className="space-y-4">
      {title ? <h2 className="font-display text-2xl font-semibold">{title}</h2> : null}
      <p className="max-w-3xl whitespace-pre-line text-mist-700">{body}</p>
    </div>
  );
}

export function PlaceholderNotice({ value }: { value: unknown }) {
  if (!value || typeof value !== 'object') return null;
  const text = JSON.stringify(value);
  if (!text.includes('[Placeholder]')) return null;
  return <Alert tone="warning">Some of this content is still placeholder copy that ministry staff can replace in the admin panel.</Alert>;
}

export function AnnouncementList({ items }: { items: Array<{ id: string; title: string; body: string; isPinned: boolean; publishedAt?: string }> }) {
  if (items.length === 0) return null;
  return (
    <ul className="space-y-3">
      {items.map((a) => (
        <li key={a.id} className="rounded-lg border border-mist-200 bg-white p-4">
          <div className="flex flex-wrap items-baseline justify-between gap-2">
            <h3 className="font-medium">{a.title}</h3>
            <span className="text-xs text-mist-500">{formatDate(a.publishedAt)}</span>
          </div>
          <p className="mt-2 whitespace-pre-line text-sm text-mist-700">{a.body}</p>
        </li>
      ))}
    </ul>
  );
}
