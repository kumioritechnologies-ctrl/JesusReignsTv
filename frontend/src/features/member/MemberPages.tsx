'use client';

import Link from 'next/link';
import { useRouter } from 'next/navigation';
import { useEffect, useRef, useState } from 'react';
import { Alert, Badge, Button, Card, EmptyState, ErrorState, Field, Input, LoadingState, PageHeader } from '@/components/ui';
import { errorMessage, formatDate } from '@/lib/format';
import { useSearchParam } from '@/lib/hooks';
import { authApi, peopleApi } from '@/state/api/endpoints';
import { completeLogin } from '@/state/auth/oidc';
import { useAuth } from '@/state/auth/useAuth';
import { useAppDispatch } from '@/state/hooks';
import { authResolved } from '@/state/slices/authSlice';
import { useAnnouncements, useResources } from '@/state/queries/site';

export function AuthCallbackPage() {
  const code = useSearchParam('code');
  const state = useSearchParam('state');
  const errorParam = useSearchParam('error');
  const router = useRouter();
  const dispatch = useAppDispatch();
  const [error, setError] = useState<string | null>(null);
  const ran = useRef(false);

  useEffect(() => {
    if (ran.current || !code || !state) return;
    ran.current = true;
    void (async () => {
      try {
        const result = await completeLogin(code, state);
        dispatch(authResolved(result.user));
        router.replace(result.returnTo || '/member');
      } catch (err) {
        setError(errorMessage(err));
      }
    })();
  }, [code, state, dispatch, router]);

  if (errorParam) return <Alert tone="error">Sign in was cancelled: {errorParam}</Alert>;
  if (error) return <Alert tone="error">{error}</Alert>;
  return <LoadingState label="Completing sign in..." />;
}

export function InvitationPage() {
  const emailParam = useSearchParam('email');
  const [form, setForm] = useState({ email: '', password: '', displayName: '' });
  const [done, setDone] = useState(false);
  const [error, setError] = useState<string | null>(null);
  useEffect(() => {
    if (emailParam) setForm((f) => ({ ...f, email: emailParam }));
  }, [emailParam]);
  const auth = useAuth();
  return (
    <div className="mx-auto max-w-md">
      <PageHeader title="Accept your staff invitation" />
      {done ? <Alert tone="success">Your staff account is ready. <button type="button" className="underline" onClick={() => auth.login('/admin')}>Sign in</button></Alert> : (
        <Card>
          <form className="space-y-3" onSubmit={async (e) => {
            e.preventDefault();
            setError(null);
            try { await peopleApi.acceptInvitation(form); setDone(true); } catch (err) { setError(errorMessage(err)); }
          }}>
            <Field label="Email address"><Input type="email" required value={form.email} onChange={(e) => setForm({ ...form, email: e.target.value })} /></Field>
            <Field label="Choose a password" hint="At least 8 characters"><Input type="password" required minLength={8} value={form.password} onChange={(e) => setForm({ ...form, password: e.target.value })} /></Field>
            <Field label="Display name (optional)"><Input value={form.displayName} onChange={(e) => setForm({ ...form, displayName: e.target.value })} /></Field>
            {error ? <Alert tone="error">{error}</Alert> : null}
            <Button type="submit">Accept invitation</Button>
          </form>
        </Card>
      )}
    </div>
  );
}

export function MemberDashboardPage() {
  const auth = useAuth();
  if (auth.status === 'loading') return <LoadingState />;
  if (!auth.isAuthenticated) return <Card><p>Please sign in to open your dashboard.</p><Button className="mt-3" onClick={() => auth.login('/member')}>Sign in</Button></Card>;
  const links = [
    ['/member/profile', 'Profile'], ['/member/settings', 'Settings'], ['/member/announcements', 'Announcements'],
    ['/member/resources', 'Member resources'], ['/member/saved', 'Saved videos'], ['/member/prayer', 'My prayer requests'],
    ['/member/testimonies', 'My testimonies'], ['/member/events', 'My events'], ['/member/giving', 'My giving'],
  ];
  return (
    <div>
      <PageHeader title={`Welcome, ${auth.user?.displayName || 'friend'}`} intro={auth.user?.email} />
      <div className="grid gap-3 sm:grid-cols-2 lg:grid-cols-3">
        {links.map(([href, label]) => <Link key={href} href={href!} className="rounded-lg border border-mist-200 bg-white p-4 font-medium hover:border-mist-400">{label}</Link>)}
      </div>
    </div>
  );
}

export function ProfilePage() {
  const auth = useAuth();
  const [profile, setProfile] = useState<Record<string, unknown> | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [done, setDone] = useState(false);
  useEffect(() => {
    if (auth.isAuthenticated) void authApi.profile().then((p) => setProfile(p)).catch((e) => setError(errorMessage(e)));
  }, [auth.isAuthenticated]);
  if (!auth.isAuthenticated) return <Card><p>Please sign in.</p><Button className="mt-3" onClick={() => auth.login('/member/profile')}>Sign in</Button></Card>;
  if (error) return <ErrorState error={error} />;
  if (!profile) return <LoadingState />;
  const str = (key: string) => (typeof profile[key] === 'string' ? (profile[key] as string) : '');
  return (
    <div>
      <PageHeader title="Profile" />
      {done ? <Alert tone="success">Your profile has been saved.</Alert> : null}
      <Card>
        <form className="space-y-3" onSubmit={async (e) => {
          e.preventDefault();
          const data = new FormData(e.currentTarget);
          const updated = await authApi.updateProfile({
            firstName: data.get('firstName'), lastName: data.get('lastName'), country: data.get('country'), phone: data.get('phone'),
            prefMinistryUpdates: data.get('prefMinistryUpdates') === 'on', prefEventUpdates: data.get('prefEventUpdates') === 'on', prefPartnerUpdates: data.get('prefPartnerUpdates') === 'on',
          });
          setProfile(updated); setDone(true);
        }}>
          <div className="grid gap-3 sm:grid-cols-2">
            <Field label="First name"><Input name="firstName" defaultValue={str('firstName')} /></Field>
            <Field label="Last name"><Input name="lastName" defaultValue={str('lastName')} /></Field>
            <Field label="Country"><Input name="country" defaultValue={str('country')} /></Field>
            <Field label="Phone"><Input name="phone" defaultValue={str('phone')} /></Field>
          </div>
          <label className="flex items-center gap-2 text-sm"><input type="checkbox" name="prefMinistryUpdates" defaultChecked={Boolean(profile.prefMinistryUpdates)} /> Ministry updates</label>
          <label className="flex items-center gap-2 text-sm"><input type="checkbox" name="prefEventUpdates" defaultChecked={Boolean(profile.prefEventUpdates)} /> Event updates</label>
          <label className="flex items-center gap-2 text-sm"><input type="checkbox" name="prefPartnerUpdates" defaultChecked={Boolean(profile.prefPartnerUpdates)} /> Partner updates</label>
          <Button type="submit">Save profile</Button>
        </form>
      </Card>
    </div>
  );
}

export function SettingsPage() {
  const auth = useAuth();
  const [error, setError] = useState<string | null>(null);
  const [message, setMessage] = useState<string | null>(null);
  if (!auth.isAuthenticated) return <Card><p>Please sign in.</p><Button className="mt-3" onClick={() => auth.login('/member/settings')}>Sign in</Button></Card>;
  return (
    <div>
      <PageHeader title="Settings" />
      <Card>
        <h2 className="font-display text-xl font-semibold">Account</h2>
        <p className="mt-1 text-sm text-mist-600">Signed in as {auth.user?.email}. Roles: {auth.roles.length ? auth.roles.join(', ') : 'member'}.</p>
        <div className="mt-4 flex flex-wrap gap-2">
          <Button variant="outline" onClick={() => auth.logout()}>Sign out</Button>
          <Button variant="danger" onClick={async () => { try { setError(null); await authApi.requestDeletion('Requested from account settings'); setMessage('Your deletion request has been recorded.'); } catch (err) { setError(errorMessage(err)); } }}>Request account deletion</Button>
          <Button variant="outline" onClick={async () => { try { await authApi.cancelDeletion(); setMessage('Your deletion request has been cancelled.'); } catch (err) { setError(errorMessage(err)); } }}>Cancel deletion request</Button>
        </div>
        {error ? <Alert tone="error">{error}</Alert> : null}
        {message ? <Alert tone="success">{message}</Alert> : null}
      </Card>
    </div>
  );
}

export function MemberAnnouncementsPage() {
  const list = useAnnouncements();
  return (
    <div>
      <PageHeader title="Announcements" />
      {list.isLoading ? <LoadingState /> : list.isError ? <ErrorState error={list.error} /> : !list.data?.length ? <EmptyState title="No announcements" /> : (
        <div className="space-y-3">{list.data.map((a) => (
          <Card key={a.id}><div className="flex items-start justify-between gap-2"><h2 className="font-medium">{a.title}</h2>{a.isPinned ? <Badge tone="gold">Pinned</Badge> : null}</div><p className="mt-2 whitespace-pre-line text-sm text-mist-700">{a.body}</p><p className="mt-2 text-xs text-mist-500">{formatDate(a.publishedAt)}</p></Card>
        ))}</div>
      )}
    </div>
  );
}

export function MemberResourcesPage() {
  const list = useResources();
  return (
    <div>
      <PageHeader title="Member resources" />
      {list.isLoading ? <LoadingState /> : list.isError ? <ErrorState error={list.error} /> : !list.data?.length ? <EmptyState title="No resources available" /> : (
        <div className="grid gap-4 md:grid-cols-2">{list.data.map((r) => (
          <Card key={r.id}><p className="font-medium">{r.title}</p><Badge>{r.resourceType}</Badge>{r.description ? <p className="mt-2 text-sm text-mist-600">{r.description}</p> : null}{r.url ? <a href={r.url} className="mt-3 inline-block text-sm underline" target="_blank" rel="noreferrer">Open resource</a> : null}</Card>
        ))}</div>
      )}
    </div>
  );
}

