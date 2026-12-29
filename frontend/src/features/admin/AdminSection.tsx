'use client';

import { useEffect, useState } from 'react';
import { Alert, Badge, Button, Card, DataTable, EmptyState, ErrorState, Field, Input, LoadingState, PageHeader, Select, Textarea } from '@/components/ui';
import { canAccess, errorMessage, formatDate, formatMoney, humanize, EVENT_TYPES, EVENT_STATUSES } from '@/lib/format';
import { useAuth } from '@/state/auth/useAuth';
import { useAdminFinance, useFinanceSummary, useProcessRefund, useRecordDonation, useReviewRefund, useMarkEventHandled, useGivingCategories, useGivingProjects, useGivingOptions, useSaveGivingCategory, useSaveProject, useSaveGivingOption } from '@/state/queries/giving';
import {
  useAdminTestimonies, useAdminPrayer, useDeleteEvent, useEvents, useModerateTestimony, useDeleteTestimony,
  useSaveEvent, useUpdatePrayer, useEventRegistrations, useCancelRegistration,
} from '@/state/queries/community';
import { useCategories, useDeleteCategory, useDeleteVideo, useSaveCategory, useSaveVideo, useVideos } from '@/state/queries/media';
import {
  useAdminOffers, useContacts, useDeleteAnnouncement, useDeleteResource, useDeleteSubscriber, useSaveAnnouncement, useSaveResource,
  useSendUpdate, useSiteContent, useSubscribers, useUpdateContact, useUpdateOffer, useUpdates, useSaveContent, useAnnouncements, useResources,
} from '@/state/queries/site';
import {
  useAdminOverview, useDeleteMember, useInvitations, useInviteStaff, useMembers, useRevokeRole, useRolesForUser, useUpdateMember, useGrantRole,
} from '@/state/queries/people';

function SectionMessage({ error, success }: { error?: unknown; success?: string | null }) {
  if (!error && !success) return null;
  return <div className="mb-3">{error ? <Alert tone="error">{errorMessage(error)}</Alert> : <Alert tone="success">{success}</Alert>}</div>;
}

const SECTION_AREAS: Record<string, string> = {
  content: 'content', media: 'media', events: 'events', announcements: 'announcements', resources: 'announcements',
  members: 'members', roles: 'roles', newsletter: 'newsletter', updates: 'newsletter', contact: 'contact',
  prayer: 'prayer', testimonies: 'testimonies', partners: 'partnership', donations: 'finance', recurring: 'finance',
  refunds: 'finance', 'payment-events': 'finance', 'giving-settings': 'givingSettings',
};

export function AdminSection({ section }: { section: string }) {
  const auth = useAuth();
  const area = SECTION_AREAS[section];
  if (section !== '' && area && auth.status === 'authenticated' && !canAccess(area, auth.roles)) {
    return <EmptyState title="You do not have access to this section">Your staff role does not cover this area.</EmptyState>;
  }
  switch (section) {
    case '': return <AdminDashboard />;
    case 'content': return <AdminContent />;
    case 'media': return <AdminMedia />;
    case 'events': return <AdminEvents />;
    case 'announcements': return <AdminAnnouncements />;
    case 'resources': return <AdminResources />;
    case 'members': return <AdminMembers />;
    case 'roles': return <AdminRoles />;
    case 'newsletter': return <AdminNewsletter />;
    case 'updates': return <AdminUpdates />;
    case 'contact': return <AdminContact />;
    case 'prayer': return <AdminPrayer />;
    case 'testimonies': return <AdminTestimonies />;
    case 'partners': return <AdminPartners />;
    case 'donations': return <AdminDonations />;
    case 'recurring': return <AdminRecurring />;
    case 'refunds': return <AdminRefunds />;
    case 'payment-events': return <AdminPaymentEvents />;
    case 'giving-settings': return <AdminGivingSettings />;
    default: return <EmptyState title="Section not found">Choose a section from the menu.</EmptyState>;
  }
}

function AdminDashboard() {
  const overview = useAdminOverview();
  const summary = useFinanceSummary();
  const auth = useAuth();
  const canFinance = auth.roles.includes('finance_manager') || auth.roles.includes('super_admin');
  return (
    <div>
      <PageHeader title="Dashboard" intro="Figures for the areas your role covers." />
      {overview.isLoading ? <LoadingState /> : overview.isError ? <ErrorState error={overview.error} /> : overview.data ? (
        <div className="grid gap-3 sm:grid-cols-2 lg:grid-cols-3">
          {Object.entries(overview.data).filter(([, v]) => v !== null && v !== undefined).map(([key, value]) => (
            <Card key={key}><p className="text-xs text-mist-600">{humanize(key)}</p><p className="mt-1 font-display text-3xl font-semibold">{String(value)}</p></Card>
          ))}
        </div>
      ) : null}
      {canFinance && summary.data ? (
        <Card className="mt-6">
          <h2 className="font-display text-xl font-semibold">Finance summary</h2>
          <p className="mt-2 text-sm text-mist-700">Total received: {formatMoney(summary.data.totalReceivedCents, summary.data.currency)}  -  Active subscriptions: {summary.data.activeSubscriptions}  -  Refunded: {formatMoney(summary.data.refundedCents, summary.data.currency)}</p>
        </Card>
      ) : null}
    </div>
  );
}

function AdminContent() {
  const content = useSiteContent();
  const save = useSaveContent();
  const [key, setKey] = useState('home.hero');
  const [json, setJson] = useState('');
  const [success, setSuccess] = useState<string | null>(null);
  const selected = content.data?.find((c) => c.key === key);

  useEffect(() => {
    if (!content.data?.length || json.trim()) return;
    const initial = content.data.find((c) => c.key === key) ?? content.data[0];
    if (initial) setJson(JSON.stringify(initial.value, null, 2));
  }, [content.data, key, json]);
  return (
    <div>
      <PageHeader title="Website content" intro="Edit the site content keys as JSON. URLs must use https://." />
      <SectionMessage error={save.error} success={success} />
      <div className="grid gap-4 lg:grid-cols-[280px_1fr]">
        <Card>
          <p className="mb-2 text-sm font-medium">Content keys</p>
          <div className="space-y-1">{content.data?.map((c) => (
            <button key={c.key} type="button" onClick={() => { setKey(c.key); setJson(JSON.stringify(c.value, null, 2)); setSuccess(null); }} className="block w-full rounded px-2 py-1 text-left text-sm hover:bg-ivory-100">{c.key}</button>
          ))}</div>
        </Card>
        <Card>
          <h2 className="font-medium">{key}</h2>
          {selected?.isPlaceholder ? <Badge tone="warning">Placeholder</Badge> : null}
          <Textarea className="mt-3 min-h-64 font-mono" value={json} onChange={(e) => setJson(e.target.value)} />
          <Button className="mt-3" loading={save.isPending} onClick={async () => {
            try {
              const parsed = JSON.parse(json) as unknown;
              await save.mutateAsync({ key, value: parsed, description: selected?.description ?? null, isPlaceholder: selected?.isPlaceholder ?? false });
              setSuccess('Saved.');
              await content.refetch();
            } catch (err) { setSuccess(null); window.alert(err instanceof Error ? err.message : 'Invalid JSON'); }
          }}>Save content</Button>
        </Card>
      </div>
    </div>
  );
}

function AdminMedia() {
  const videos = useVideos({ includeUnpublished: true, resultLimit: 100 });
  const categories = useCategories(true);
  const saveVideo = useSaveVideo();
  const deleteVideo = useDeleteVideo();
  const saveCategory = useSaveCategory();
  const deleteCategory = useDeleteCategory();
  const [video, setVideo] = useState({ slug: '', title: '', youtubeUrl: '', summary: '', categoryId: '', isPublished: false, isFeatured: false });
  const [cat, setCat] = useState({ slug: '', name: '', sortOrder: 0, showOnHome: false, isActive: true });
  return (
    <div className="space-y-8">
      <div>
        <PageHeader title="Media library" intro="Videos and categories." />
        <SectionMessage error={saveVideo.error ?? deleteVideo.error} />
        <div className="grid gap-4 lg:grid-cols-2">
          <Card>
            <h2 className="font-medium">Add a video</h2>
            <div className="mt-3 space-y-2">
              <Field label="Slug"><Input value={video.slug} onChange={(e) => setVideo({ ...video, slug: e.target.value })} placeholder="my-message" /></Field>
              <Field label="Title"><Input value={video.title} onChange={(e) => setVideo({ ...video, title: e.target.value })} /></Field>
              <Field label="YouTube URL"><Input value={video.youtubeUrl} onChange={(e) => setVideo({ ...video, youtubeUrl: e.target.value })} /></Field>
              <Field label="Summary"><Input value={video.summary} onChange={(e) => setVideo({ ...video, summary: e.target.value })} /></Field>
              <Field label="Category"><Select value={video.categoryId} onChange={(e) => setVideo({ ...video, categoryId: e.target.value })}><option value="">None</option>{categories.data?.map((c) => <option key={c.id} value={c.id}>{c.name}</option>)}</Select></Field>
              <label className="flex items-center gap-2 text-sm"><input type="checkbox" checked={video.isPublished} onChange={(e) => setVideo({ ...video, isPublished: e.target.checked })} /> Published</label>
              <label className="flex items-center gap-2 text-sm"><input type="checkbox" checked={video.isFeatured} onChange={(e) => setVideo({ ...video, isFeatured: e.target.checked })} /> Featured</label>
              <Button loading={saveVideo.isPending} onClick={async () => { await saveVideo.mutateAsync({ ...video, youtubeVideoId: null, thumbnailUrl: null, categoryId: video.categoryId || null, description: null, speaker: null, durationSeconds: null, recordedOn: null, publishedAt: null, isPlaceholder: false }); setVideo({ ...video, slug: '', title: '', youtubeUrl: '', summary: '' }); await videos.refetch(); }}>Create video</Button>
            </div>
          </Card>
          <Card>
            <h2 className="font-medium">Add a category</h2>
            <div className="mt-3 space-y-2">
              <Field label="Slug"><Input value={cat.slug} onChange={(e) => setCat({ ...cat, slug: e.target.value })} /></Field>
              <Field label="Name"><Input value={cat.name} onChange={(e) => setCat({ ...cat, name: e.target.value })} /></Field>
              <label className="flex items-center gap-2 text-sm"><input type="checkbox" checked={cat.isActive} onChange={(e) => setCat({ ...cat, isActive: e.target.checked })} /> Active</label>
              <label className="flex items-center gap-2 text-sm"><input type="checkbox" checked={cat.showOnHome} onChange={(e) => setCat({ ...cat, showOnHome: e.target.checked })} /> Show on home</label>
              <Button loading={saveCategory.isPending} onClick={async () => { await saveCategory.mutateAsync({ ...cat, description: null }); setCat({ ...cat, slug: '', name: '' }); await categories.refetch(); }}>Create category</Button>
            </div>
          </Card>
        </div>
      </div>
      <div>
        <h2 className="mb-3 font-display text-2xl font-semibold">Videos</h2>
        {videos.isLoading ? <LoadingState /> : !videos.data?.items.length ? <EmptyState title="No videos" /> : (
          <DataTable headers={['Title', 'Slug', 'Status', 'Created', '']}>
            {videos.data.items.map((v) => (
              <tr key={v.id}><td className="px-3 py-2">{v.title}</td><td className="px-3 py-2 text-mist-600">{v.slug}</td><td className="px-3 py-2"><Badge>{v.isPublished ? 'Published' : 'Draft'}</Badge></td><td className="px-3 py-2">{formatDate(v.createdAt)}</td><td className="px-3 py-2"><Button variant="outline" className="min-h-8 px-2 py-1 text-xs" onClick={async () => { if (window.confirm('Delete this video?')) { await deleteVideo.mutateAsync(v.id); await videos.refetch(); } }}>Delete</Button></td></tr>
            ))}
          </DataTable>
        )}
        <h2 className="mb-3 mt-6 font-display text-2xl font-semibold">Categories</h2>
        <DataTable headers={['Name', 'Slug', 'Active', '']}>
          {categories.data?.map((c) => <tr key={c.id}><td className="px-3 py-2">{c.name}</td><td className="px-3 py-2">{c.slug}</td><td className="px-3 py-2">{c.isActive ? 'Yes' : 'No'}</td><td className="px-3 py-2"><Button variant="outline" className="min-h-8 px-2 py-1 text-xs" onClick={async () => { if (window.confirm('Delete category?')) await deleteCategory.mutateAsync(c.id); }}>Delete</Button></td></tr>)}
        </DataTable>
      </div>
    </div>
  );
}

function AdminEvents() {
  const events = useEvents(true);
  const save = useSaveEvent();
  const remove = useDeleteEvent();
  const [selectedEventId, setSelectedEventId] = useState<string | null>(null);
  const registrations = useEventRegistrations(selectedEventId);
  const cancelRegistration = useCancelRegistration();
  const [form, setForm] = useState({ slug: '', title: '', eventType: 'service', status: 'draft', startsAt: '', venueName: '', city: '', registrationEnabled: false, capacity: '' });
  return (
    <div className="space-y-6">
      <PageHeader title="Events" intro="Create and manage events and registrations." />
      <SectionMessage error={save.error ?? remove.error} />
      <Card>
        <h2 className="font-medium">Create event</h2>
        <div className="mt-3 grid gap-3 sm:grid-cols-2">
          <Field label="Slug"><Input value={form.slug} onChange={(e) => setForm({ ...form, slug: e.target.value })} /></Field>
          <Field label="Title"><Input value={form.title} onChange={(e) => setForm({ ...form, title: e.target.value })} /></Field>
          <Field label="Type"><Select value={form.eventType} onChange={(e) => setForm({ ...form, eventType: e.target.value })}>{EVENT_TYPES.map((t) => <option key={t} value={t}>{humanize(t)}</option>)}</Select></Field>
          <Field label="Status"><Select value={form.status} onChange={(e) => setForm({ ...form, status: e.target.value })}>{EVENT_STATUSES.map((t) => <option key={t} value={t}>{humanize(t)}</option>)}</Select></Field>
          <Field label="Starts at"><Input type="datetime-local" value={form.startsAt} onChange={(e) => setForm({ ...form, startsAt: e.target.value })} /></Field>
          <Field label="Venue"><Input value={form.venueName} onChange={(e) => setForm({ ...form, venueName: e.target.value })} /></Field>
          <Field label="City"><Input value={form.city} onChange={(e) => setForm({ ...form, city: e.target.value })} /></Field>
          <Field label="Capacity (optional)"><Input type="number" value={form.capacity} onChange={(e) => setForm({ ...form, capacity: e.target.value })} /></Field>
        </div>
        <label className="mt-3 flex items-center gap-2 text-sm"><input type="checkbox" checked={form.registrationEnabled} onChange={(e) => setForm({ ...form, registrationEnabled: e.target.checked })} /> Registration enabled</label>
        <Button className="mt-3" loading={save.isPending} onClick={async () => {
          await save.mutateAsync({ ...form, startsAt: new Date(form.startsAt).toISOString(), endsAt: null, timezone: 'Africa/Johannesburg', capacity: form.capacity ? Number(form.capacity) : null, isOnline: false, onlineUrl: null, address: null, country: null, posterUrl: null, registrationUrl: null, contactName: null, contactEmail: null, contactPhone: null, isFeatured: false, isPlaceholder: false, summary: null, description: null });
          await events.refetch();
        }}>Create event</Button>
      </Card>
        {events.isLoading ? <LoadingState /> : (
          <DataTable headers={['Title', 'Status', 'Starts', '']}>
            {events.data?.map((e) => (
              <tr key={e.id}>
                <td className="px-3 py-2">{e.title}</td>
                <td className="px-3 py-2"><Badge>{humanize(e.status)}</Badge></td>
                <td className="px-3 py-2">{formatDate(e.startsAt, true)}</td>
                <td className="space-x-2 px-3 py-2">
                  <Button variant="outline" className="min-h-8 px-2 py-1 text-xs" onClick={() => setSelectedEventId(e.id)}>Registrations</Button>
                  <Button variant="outline" className="min-h-8 px-2 py-1 text-xs" onClick={async () => { if (window.confirm('Delete event?')) { await remove.mutateAsync(e.id); await events.refetch(); } }}>Delete</Button>
                </td>
              </tr>
            ))}
          </DataTable>
        )}
        {selectedEventId ? (
          <div>
            <div className="mb-3 flex items-center justify-between">
              <h2 className="font-display text-2xl font-semibold">Registrations</h2>
              <Button variant="outline" className="min-h-8 px-2 py-1 text-xs" onClick={() => setSelectedEventId(null)}>Close</Button>
            </div>
            {registrations.isLoading ? <LoadingState /> : registrations.isError ? <ErrorState error={registrations.error} /> : !registrations.data?.length ? <EmptyState title="No registrations yet" /> : (
              <DataTable headers={['Name', 'Email', 'Attendees', 'Status', 'Registered', '']}>
                {registrations.data.map((r) => (
                  <tr key={r.id}>
                    <td className="px-3 py-2">{r.fullName}</td>
                    <td className="px-3 py-2">{r.email}</td>
                    <td className="px-3 py-2">{r.attendeesCount}</td>
                    <td className="px-3 py-2"><Badge>{humanize(r.status)}</Badge></td>
                    <td className="px-3 py-2">{formatDate(r.createdAt)}</td>
                    <td className="px-3 py-2">{r.status !== 'cancelled' ? <Button variant="outline" className="min-h-8 px-2 py-1 text-xs" onClick={async () => { await cancelRegistration.mutateAsync(r.id); await registrations.refetch(); }}>Cancel</Button> : null}</td>
                  </tr>
                ))}
              </DataTable>
            )}
          </div>
        ) : null}
      </div>
    );
  }

function AdminAnnouncements() {
  const list = useAnnouncements();
  const save = useSaveAnnouncement();
  const remove = useDeleteAnnouncement();
  const [form, setForm] = useState({ title: '', body: '', audience: 'public', isPublished: true, isPinned: false });
  return (
    <div>
      <PageHeader title="Announcements" />
      <Card className="mb-4">
        <div className="space-y-2">
          <Field label="Title"><Input value={form.title} onChange={(e) => setForm({ ...form, title: e.target.value })} /></Field>
          <Field label="Body"><Textarea value={form.body} onChange={(e) => setForm({ ...form, body: e.target.value })} /></Field>
          <Field label="Audience"><Select value={form.audience} onChange={(e) => setForm({ ...form, audience: e.target.value })}><option value="public">Public</option><option value="members">Members</option><option value="partners">Partners</option></Select></Field>
          <label className="flex items-center gap-2 text-sm"><input type="checkbox" checked={form.isPublished} onChange={(e) => setForm({ ...form, isPublished: e.target.checked })} /> Published</label>
          <Button loading={save.isPending} onClick={async () => { await save.mutateAsync({ ...form, id: null, publishedAt: null, expiresAt: null }); setForm({ ...form, title: '', body: '' }); }}>Create announcement</Button>
        </div>
      </Card>
      {!list.data?.length ? <EmptyState title="No announcements" /> : (
        <DataTable headers={['Title', 'Audience', 'Published', '']}>
          {list.data.map((a) => <tr key={a.id}><td className="px-3 py-2">{a.title}</td><td className="px-3 py-2">{a.audience}</td><td className="px-3 py-2">{a.isPublished ? 'Yes' : 'No'}</td><td className="px-3 py-2"><Button variant="outline" className="min-h-8 px-2 py-1 text-xs" onClick={async () => { if (window.confirm('Delete?')) await remove.mutateAsync(a.id); }}>Delete</Button></td></tr>)}
        </DataTable>
      )}
    </div>
  );
}

function AdminResources() {
  const list = useResources();
  const save = useSaveResource();
  const remove = useDeleteResource();
  const [form, setForm] = useState({ title: '', description: '', resourceType: 'link', url: '', audience: 'members', isPublished: true });
  return (
    <div>
      <PageHeader title="Member resources" />
      <Card className="mb-4">
        <div className="grid gap-2 sm:grid-cols-2">
          <Field label="Title"><Input value={form.title} onChange={(e) => setForm({ ...form, title: e.target.value })} /></Field>
          <Field label="URL"><Input value={form.url} onChange={(e) => setForm({ ...form, url: e.target.value })} /></Field>
          <Field label="Type"><Select value={form.resourceType} onChange={(e) => setForm({ ...form, resourceType: e.target.value })}><option value="link">Link</option><option value="document">Document</option><option value="video">Video</option><option value="audio">Audio</option></Select></Field>
          <Field label="Audience"><Select value={form.audience} onChange={(e) => setForm({ ...form, audience: e.target.value })}><option value="public">Public</option><option value="members">Members</option><option value="partners">Partners</option></Select></Field>
        </div>
        <Field label="Description"><Textarea value={form.description} onChange={(e) => setForm({ ...form, description: e.target.value })} /></Field>
        <Button className="mt-2" loading={save.isPending} onClick={async () => { await save.mutateAsync({ ...form, id: null, url: form.url || null, storagePath: null, sortOrder: 0 }); setForm({ ...form, title: '', url: '', description: '' }); }}>Create resource</Button>
      </Card>
      {!list.data?.length ? <EmptyState title="No resources" /> : (
        <DataTable headers={['Title', 'Audience', 'Published', '']}>
          {list.data.map((r) => <tr key={r.id}><td className="px-3 py-2">{r.title}</td><td className="px-3 py-2">{r.audience}</td><td className="px-3 py-2">{r.isPublished ? 'Yes' : 'No'}</td><td className="px-3 py-2"><Button variant="outline" className="min-h-8 px-2 py-1 text-xs" onClick={async () => { if (window.confirm('Delete?')) await remove.mutateAsync(r.id); }}>Delete</Button></td></tr>)}
        </DataTable>
      )}
    </div>
  );
}

function AdminMembers() {
  const members = useMembers();
  const update = useUpdateMember();
  const remove = useDeleteMember();
  return (
    <div>
      <PageHeader title="Members" />
      <SectionMessage error={update.error ?? remove.error} />
      {members.isLoading ? <LoadingState /> : members.isError ? <ErrorState error={members.error} /> : (
        <DataTable headers={['Email', 'Name', 'Country', 'Joined', '']}>
          {members.data?.map((m) => (
            <tr key={m.id}>
              <td className="px-3 py-2">{m.email}</td>
              <td className="px-3 py-2">{[m.firstName, m.lastName].filter(Boolean).join(' ')}</td>
              <td className="px-3 py-2">{m.country}</td>
              <td className="px-3 py-2">{formatDate(m.createdAt)}</td>
              <td className="px-3 py-2 space-x-2">
                <Button variant="outline" className="min-h-8 px-2 py-1 text-xs" onClick={async () => { await update.mutateAsync({ id: m.id, body: { firstName: m.firstName, lastName: m.lastName, country: m.country, phone: m.phone } }); }}>Save</Button>
                <Button variant="danger" className="min-h-8 px-2 py-1 text-xs" onClick={async () => { if (window.confirm('Delete this member account?')) await remove.mutateAsync(m.id); }}>Delete</Button>
              </td>
            </tr>
          ))}
        </DataTable>
      )}
    </div>
  );
}

function AdminRoles() {
  const invites = useInvitations();
  const invite = useInviteStaff();
  const members = useMembers();
  const [email, setEmail] = useState('');
  const [role, setRole] = useState('media_manager');
  const [userId, setUserId] = useState('');
  const assignments = useRolesForUser(userId || null);
  const grant = useGrantRole();
  const revoke = useRevokeRole();
  return (
    <div className="space-y-6">
      <PageHeader title="Staff roles" intro="Only a super administrator can invite staff or change roles." />
      <SectionMessage error={invite.error ?? grant.error ?? revoke.error} />
      <Card>
        <h2 className="font-medium">Invite a staff member</h2>
        <div className="mt-3 flex flex-wrap items-end gap-2">
          <Field label="Email" className="min-w-[220px] flex-1"><Input value={email} onChange={(e) => setEmail(e.target.value)} /></Field>
          <Field label="Role"><Select value={role} onChange={(e) => setRole(e.target.value)}>{['super_admin', 'ministry_admin', 'media_manager', 'events_manager', 'prayer_team', 'finance_manager'].map((r) => <option key={r} value={r}>{humanize(r)}</option>)}</Select></Field>
          <Button loading={invite.isPending} onClick={async () => { await invite.mutateAsync({ email, role: ['media_manager', 'events_manager', 'prayer_team', 'finance_manager'].includes(role) ? role.replace(/(^|_)(\w)/g, (_m, _p, c: string) => c.toUpperCase()) : role === 'super_admin' ? 'SuperAdmin' : 'MinistryAdmin' }); setEmail(''); }}>Send invitation</Button>
        </div>
      </Card>
      <Card>
        <h2 className="font-medium">Assignments by member</h2>
        <div className="mt-3 flex flex-wrap items-end gap-2">
          <Field label="Member" className="min-w-[260px] flex-1"><Select value={userId} onChange={(e) => setUserId(e.target.value)}><option value="">Select a member...</option>{members.data?.map((m) => <option key={m.id} value={m.id}>{m.email}</option>)}</Select></Field>
          <Button loading={grant.isPending} onClick={async () => { if (!userId) return; await grant.mutateAsync({ userId, role }); }}>Grant role</Button>
        </div>
        {assignments.data && assignments.data.length > 0 ? <div className="mt-3 space-y-2">{assignments.data.map((a) => <div key={a.id} className="flex items-center justify-between rounded border border-mist-200 px-3 py-2 text-sm"><span>{a.role}</span><Button variant="outline" className="min-h-8 px-2 py-1 text-xs" onClick={() => revoke.mutateAsync(a.id)}>Revoke</Button></div>)}</div> : null}
      </Card>
      <div>
        <h2 className="mb-3 font-display text-2xl font-semibold">Invitations</h2>
        <DataTable headers={['Email', 'Role', 'Sent', 'Accepted']}>
          {invites.data?.map((i) => <tr key={i.id}><td className="px-3 py-2">{i.email}</td><td className="px-3 py-2">{i.role ?? ' - '}</td><td className="px-3 py-2">{formatDate(i.lastSentAt)}</td><td className="px-3 py-2">{formatDate(i.acceptedAt)}</td></tr>)}
        </DataTable>
      </div>
    </div>
  );
}

function AdminNewsletter() {
  const subscribers = useSubscribers();
  const remove = useDeleteSubscriber();
  return (
    <div>
      <PageHeader title="Newsletter subscribers" />
      {subscribers.isLoading ? <LoadingState /> : subscribers.isError ? <ErrorState error={subscribers.error} /> : (
        <DataTable headers={['Email', 'Name', 'Status', 'Created', '']}>
          {subscribers.data?.map((s) => {
            const row = s as Record<string, unknown>;
            const id = String(row.id ?? '');
            return <tr key={id}><td className="px-3 py-2">{String(row.email ?? '')}</td><td className="px-3 py-2">{String(row.fullName ?? '')}</td><td className="px-3 py-2"><Badge>{String(row.status ?? '')}</Badge></td><td className="px-3 py-2">{formatDate(String(row.createdAt ?? ''))}</td><td className="px-3 py-2"><Button variant="outline" className="min-h-8 px-2 py-1 text-xs" onClick={async () => { if (window.confirm('Delete subscriber?')) await remove.mutateAsync(id); }}>Delete</Button></td></tr>;
          })}
        </DataTable>
      )}
    </div>
  );
}

function AdminUpdates() {
  const updates = useUpdates();
  const send = useSendUpdate();
  const [form, setForm] = useState({ subject: '', body: '', audiences: ['newsletter'] as string[] });
  const toggle = (a: string) => setForm({ ...form, audiences: form.audiences.includes(a) ? form.audiences.filter((x) => x !== a) : [...form.audiences, a] });
  return (
    <div>
      <PageHeader title="Ministry updates" />
      <Card className="mb-4">
        <Field label="Subject"><Input value={form.subject} onChange={(e) => setForm({ ...form, subject: e.target.value })} /></Field>
        <Field label="Body" className="mt-2"><Textarea className="min-h-40" value={form.body} onChange={(e) => setForm({ ...form, body: e.target.value })} /></Field>
        <div className="mt-2 flex flex-wrap gap-3 text-sm">{['newsletter', 'ministry', 'events', 'partners'].map((a) => <label key={a} className="flex items-center gap-1"><input type="checkbox" checked={form.audiences.includes(a)} onChange={() => toggle(a)} /> {humanize(a)}</label>)}</div>
        {send.isError ? <Alert tone="error">{errorMessage(send.error)}</Alert> : null}
        <Button className="mt-3" loading={send.isPending} onClick={async () => { await send.mutateAsync(form); setForm({ ...form, subject: '', body: '' }); }}>Queue update</Button>
      </Card>
      <DataTable headers={['Subject', 'Audiences', 'Recipients', 'Queued', 'Created']}>
        {updates.data?.map((u) => <tr key={u.id}><td className="px-3 py-2">{u.subject}</td><td className="px-3 py-2">{u.audiences.join(', ')}</td><td className="px-3 py-2">{u.recipientCount}</td><td className="px-3 py-2">{u.queuedCount}</td><td className="px-3 py-2">{formatDate(u.createdAt)}</td></tr>)}
      </DataTable>
    </div>
  );
}

function AdminContact() {
  const contacts = useContacts();
  const update = useUpdateContact();
  return (
    <div>
      <PageHeader title="Contact messages" />
      {contacts.isLoading ? <LoadingState /> : contacts.isError ? <ErrorState error={contacts.error} /> : (
        <DataTable headers={['From', 'Subject', 'Message', 'Status', 'Received', '']}>
          {contacts.data?.map((c) => (
            <tr key={c.id}>
              <td className="px-3 py-2">{c.fullName}<br /><span className="text-xs text-mist-600">{c.email}</span></td>
              <td className="px-3 py-2">{c.subject}</td>
              <td className="max-w-xs px-3 py-2 text-xs">{c.message}</td>
              <td className="px-3 py-2"><Badge>{humanize(c.status)}</Badge></td>
              <td className="px-3 py-2">{formatDate(c.createdAt)}</td>
              <td className="px-3 py-2"><Button variant="outline" className="min-h-8 px-2 py-1 text-xs" onClick={() => update.mutateAsync({ id: c.id, body: { status: c.status === 'new' ? 'in_progress' : 'resolved', staffNotes: c.staffNotes ?? '' } })}>Mark handled</Button></td>
            </tr>
          ))}
        </DataTable>
      )}
    </div>
  );
}

function AdminPrayer() {
  const list = useAdminPrayer();
  const update = useUpdatePrayer();
  return (
    <div>
      <PageHeader title="Prayer requests" intro="Confidential requests are only visible with the confidential permission." />
      {list.isLoading ? <LoadingState /> : list.isError ? <ErrorState error={list.error} /> : !list.data?.length ? <EmptyState title="No prayer requests" /> : (
        <div className="space-y-3">{list.data.map((p) => (
          <Card key={p.id}>
            <div className="flex flex-wrap items-start justify-between gap-3">
              <div>
                <p className="font-medium">{humanize(p.category)} {p.isConfidential ? <Badge tone="danger">Confidential</Badge> : null} <Badge>{humanize(p.status)}</Badge></p>
                <p className="mt-1 text-xs text-mist-600">{p.name || 'Anonymous'}  -  {p.email || 'no email'}  -  {formatDate(p.createdAt)}</p>
                <p className="mt-2 whitespace-pre-line text-sm text-mist-700">{p.request}</p>
              </div>
              <Select className="max-w-[180px]" value={p.status} onChange={async (e) => { await update.mutateAsync({ id: p.id, body: { status: e.target.value, assignedTo: p.assignedTo ?? null, isConfidential: null } }); await list.refetch(); }}>
                {['pending', 'praying', 'followed_up', 'closed'].map((s) => <option key={s} value={s}>{humanize(s)}</option>)}
              </Select>
            </div>
          </Card>
        ))}</div>
      )}
    </div>
  );
}

function AdminTestimonies() {
  const list = useAdminTestimonies();
  const moderate = useModerateTestimony();
  const remove = useDeleteTestimony();
  return (
    <div>
      <PageHeader title="Testimonies" intro="Review and moderate submitted testimonies." />
      {list.isLoading ? <LoadingState /> : list.isError ? <ErrorState error={list.error} /> : !list.data?.length ? <EmptyState title="No testimonies" /> : (
        <div className="space-y-3">{list.data.map((t) => (
          <Card key={t.id}>
            <div className="flex flex-wrap items-start justify-between gap-3">
              <div className="max-w-2xl">
                <p className="font-medium">{t.title || 'Testimony'}  -  <Badge>{humanize(t.status)}</Badge>{t.isFeatured ? <Badge tone="gold">Featured</Badge> : null}</p>
                <p className="mt-1 text-xs text-mist-600">{t.submitterName}  -  {t.email || 'no email'}  -  {formatDate(t.createdAt)}</p>
                <p className="mt-2 whitespace-pre-line text-sm text-mist-700">{t.body}</p>
              </div>
              <div className="flex flex-col gap-2">
                <Button className="min-h-9 px-3 py-1 text-xs" onClick={async () => { await moderate.mutateAsync({ id: t.id, body: { status: 'approved', reviewNote: t.reviewNote ?? null, isFeatured: t.isFeatured, title: t.title ?? null, clearImage: false, clearVideo: false } }); await list.refetch(); }}>Approve</Button>
                <Button variant="outline" className="min-h-9 px-3 py-1 text-xs" onClick={async () => { await moderate.mutateAsync({ id: t.id, body: { status: 'rejected', reviewNote: t.reviewNote ?? null, isFeatured: false, title: t.title ?? null, clearImage: false, clearVideo: false } }); await list.refetch(); }}>Reject</Button>
                <Button variant="danger" className="min-h-9 px-3 py-1 text-xs" onClick={async () => { if (window.confirm('Delete testimony?')) await remove.mutateAsync(t.id); }}>Delete</Button>
              </div>
            </div>
          </Card>
        ))}</div>
      )}
    </div>
  );
}

function AdminPartners() {
  const offers = useAdminOffers();
  const update = useUpdateOffer();
  return (
    <div>
      <PageHeader title="Partners  -  offers of support" />
      {offers.isLoading ? <LoadingState /> : !offers.data?.length ? <EmptyState title="No offers yet" /> : (
        <DataTable headers={['Name', 'Type', 'Contact', 'Message', 'Status', '']}>
          {offers.data.map((o) => (
            <tr key={o.id}><td className="px-3 py-2">{o.fullName}<br /><span className="text-xs text-mist-600">{o.organisation}</span></td><td className="px-3 py-2">{humanize(o.offerType)}</td><td className="px-3 py-2 text-xs">{o.email}<br />{o.phone}</td><td className="max-w-xs px-3 py-2 text-xs">{o.message}</td><td className="px-3 py-2"><Badge>{humanize(o.status)}</Badge></td><td className="px-3 py-2"><Select className="min-h-8 py-1 text-xs" value={o.status} onChange={async (e) => { await update.mutateAsync({ id: o.id, body: { status: e.target.value } }); await offers.refetch(); }}>{['new', 'contacted', 'accepted', 'declined', 'closed'].map((s) => <option key={s} value={s}>{humanize(s)}</option>)}</Select></td></tr>
          ))}
        </DataTable>
      )}
    </div>
  );
}

function AdminDonations() {
  const finance = useAdminFinance();
  const record = useRecordDonation();
  const [form, setForm] = useState({ donorName: '', donorEmail: '', amount: '100', reference: '', receiveUpdates: false });
  return (
    <div className="space-y-6">
      <PageHeader title="Donations" intro="Payment records are read-only; record bank transfers here." />
      <Card>
        <h2 className="font-medium">Record an EFT / bank transfer</h2>
        <div className="mt-3 grid gap-3 sm:grid-cols-2">
          <Field label="Donor name"><Input value={form.donorName} onChange={(e) => setForm({ ...form, donorName: e.target.value })} /></Field>
          <Field label="Donor email"><Input value={form.donorEmail} onChange={(e) => setForm({ ...form, donorEmail: e.target.value })} /></Field>
          <Field label="Amount (ZAR)"><Input type="number" value={form.amount} onChange={(e) => setForm({ ...form, amount: e.target.value })} /></Field>
          <Field label="Reference"><Input value={form.reference} onChange={(e) => setForm({ ...form, reference: e.target.value })} /></Field>
        </div>
        {record.isError ? <Alert tone="error">{errorMessage(record.error)}</Alert> : null}
        <Button className="mt-3" loading={record.isPending} onClick={async () => { await record.mutateAsync({ donorName: form.donorName, donorEmail: form.donorEmail || null, amountCents: Math.round(Number(form.amount) * 100), currency: 'ZAR', reference: form.reference || null, receiveUpdates: form.receiveUpdates, userId: null, donorPhone: null, donorCountry: null, partnershipCategoryId: null, projectId: null }); setForm({ ...form, donorName: '', donorEmail: '', reference: '' }); await finance.refetch(); }}>Record donation</Button>
      </Card>
      {finance.isLoading ? <LoadingState /> : finance.isError ? <ErrorState error={finance.error} /> : (
        <DataTable headers={['Receipt', 'Donor', 'Amount', 'Frequency', 'Status', 'Provider', 'Created']}>
          {finance.data?.donations.map((d) => <tr key={d.id}><td className="px-3 py-2">{d.receiptNumber ?? ' - '}</td><td className="px-3 py-2">{d.donorName}<br /><span className="text-xs text-mist-600">{d.donorEmail}</span></td><td className="px-3 py-2">{formatMoney(d.amountCents, d.currency)}</td><td className="px-3 py-2">{humanize(d.frequency)}</td><td className="px-3 py-2"><Badge>{humanize(d.status)}</Badge></td><td className="px-3 py-2">{humanize(d.provider)}</td><td className="px-3 py-2">{formatDate(d.createdAt)}</td></tr>)}
        </DataTable>
      )}
    </div>
  );
}

function AdminRecurring() {
  const finance = useAdminFinance();
  return (
    <div>
      <PageHeader title="Recurring giving" />
      {finance.isLoading ? <LoadingState /> : finance.isError ? <ErrorState error={finance.error} /> : (
        <DataTable headers={['Donor', 'Amount', 'Frequency', 'Status', 'Next billing', 'Failures']}>
          {finance.data?.subscriptions.map((s) => <tr key={s.id}><td className="px-3 py-2">{s.donorName}<br /><span className="text-xs text-mist-600">{s.donorEmail}</span></td><td className="px-3 py-2">{formatMoney(s.amountCents, s.currency)}</td><td className="px-3 py-2">{humanize(s.frequency)}</td><td className="px-3 py-2"><Badge>{humanize(s.status)}</Badge></td><td className="px-3 py-2">{formatDate(s.nextBillingDate)}</td><td className="px-3 py-2">{s.failureCount}</td></tr>)}
        </DataTable>
      )}
    </div>
  );
}

function AdminRefunds() {
  const finance = useAdminFinance();
  const review = useReviewRefund();
  const process = useProcessRefund();
  return (
    <div>
      <PageHeader title="Refund requests" />
      {finance.isLoading ? <LoadingState /> : !finance.data?.refundRequests.length ? <EmptyState title="No refund requests" /> : (
        <DataTable headers={['Donation', 'Reason', 'Amount', 'Status', 'Requested', '']}>
          {finance.data.refundRequests.map((r) => (
            <tr key={r.id}><td className="px-3 py-2 text-xs">{r.donationId}</td><td className="max-w-xs px-3 py-2 text-xs">{r.reason}</td><td className="px-3 py-2">{r.amountCents ? formatMoney(r.amountCents) : 'Full'}</td><td className="px-3 py-2"><Badge>{humanize(r.status)}</Badge></td><td className="px-3 py-2">{formatDate(r.createdAt)}</td><td className="px-3 py-2 space-x-1">{r.status === 'requested' ? <><Button className="min-h-8 px-2 py-1 text-xs" onClick={async () => { await review.mutateAsync({ id: r.id, body: { status: 'approved', reviewNote: null } }); await finance.refetch(); }}>Approve</Button><Button variant="outline" className="min-h-8 px-2 py-1 text-xs" onClick={async () => { await review.mutateAsync({ id: r.id, body: { status: 'rejected', reviewNote: null } }); await finance.refetch(); }}>Reject</Button></> : null}{r.status === 'approved' ? <Button className="min-h-8 px-2 py-1 text-xs" onClick={async () => { await process.mutateAsync(r.id); await finance.refetch(); }}>Process</Button> : null}</td></tr>
          ))}
        </DataTable>
      )}
    </div>
  );
}

function AdminPaymentEvents() {
  const finance = useAdminFinance();
  const mark = useMarkEventHandled();
  return (
    <div>
      <PageHeader title="Payment notifications" intro="Raw gateway notifications with secrets redacted." />
      {finance.isLoading ? <LoadingState /> : !finance.data?.paymentEvents.length ? <EmptyState title="No notifications" /> : (
        <DataTable headers={['Event', 'Status', 'Received', 'Handled', '']}>
          {finance.data.paymentEvents.map((e) => (
            <tr key={e.id}><td className="px-3 py-2 text-xs">{e.eventId}<br /><span className="text-mist-600">{humanize(e.eventType)}</span></td><td className="px-3 py-2">{e.processedAt ? <Badge tone="success">Processed</Badge> : e.processingError ? <Badge tone="danger">{e.processingError}</Badge> : <Badge>Pending</Badge>}</td><td className="px-3 py-2">{formatDate(e.receivedAt)}</td><td className="px-3 py-2">{formatDate(e.handledAt)}</td><td className="px-3 py-2">{!e.processedAt && !e.handledAt ? <Button variant="outline" className="min-h-8 px-2 py-1 text-xs" onClick={async () => { await mark.mutateAsync({ id: e.id, note: 'Handled by finance' }); await finance.refetch(); }}>Mark handled</Button> : null}</td></tr>
          ))}
        </DataTable>
      )}
    </div>
  );
}

function AdminGivingSettings() {
  const categories = useGivingCategories(true);
  const projects = useGivingProjects(true);
  const options = useGivingOptions(true);
  const saveCategory = useSaveGivingCategory();
  const saveProject = useSaveProject();
  void saveProject;
  const saveOption = useSaveGivingOption();
  const [cat, setCat] = useState({ slug: '', name: '' });
  const [opt, setOpt] = useState({ label: '', amount: '250', frequency: '' });
  return (
    <div className="space-y-6">
      <PageHeader title="Giving settings" intro="Partnership categories, projects and suggested amounts." />
      <Card>
        <h2 className="font-medium">Add partnership category</h2>
        <div className="mt-2 flex flex-wrap gap-2">
          <Input placeholder="slug" value={cat.slug} onChange={(e) => setCat({ ...cat, slug: e.target.value })} />
          <Input placeholder="Name" value={cat.name} onChange={(e) => setCat({ ...cat, name: e.target.value })} />
          <Button loading={saveCategory.isPending} onClick={async () => { await saveCategory.mutateAsync({ slug: cat.slug, name: cat.name, description: null, sortOrder: 0, isActive: true, id: null }); setCat({ slug: '', name: '' }); }}>Add</Button>
        </div>
      </Card>
      <DataTable headers={['Category', 'Slug', 'Active']}>{categories.data?.map((c) => <tr key={c.id}><td className="px-3 py-2">{c.name}</td><td className="px-3 py-2">{c.slug}</td><td className="px-3 py-2">{c.isActive ? 'Yes' : 'No'}</td></tr>)}</DataTable>
      <Card>
        <h2 className="font-medium">Add suggested amount</h2>
        <div className="mt-2 flex flex-wrap gap-2">
          <Input placeholder="Label" value={opt.label} onChange={(e) => setOpt({ ...opt, label: e.target.value })} />
          <Input placeholder="Amount (ZAR)" value={opt.amount} onChange={(e) => setOpt({ ...opt, amount: e.target.value })} />
          <Select value={opt.frequency} onChange={(e) => setOpt({ ...opt, frequency: e.target.value })}><option value="">All</option><option value="once">Once</option><option value="monthly">Monthly</option><option value="annual">Annual</option></Select>
          <Button loading={saveOption.isPending} onClick={async () => { await saveOption.mutateAsync({ label: opt.label, amountCents: Math.round(Number(opt.amount) * 100), currency: 'ZAR', frequency: opt.frequency || null, sortOrder: 0, isDefault: false, isActive: true, id: null }); setOpt({ ...opt, label: '' }); }}>Add</Button>
        </div>
      </Card>
      <DataTable headers={['Option', 'Amount', 'Frequency', 'Active']}>{options.data?.map((o) => <tr key={o.id}><td className="px-3 py-2">{o.label}</td><td className="px-3 py-2">{formatMoney(o.amountCents, o.currency)}</td><td className="px-3 py-2">{o.frequency ? humanize(o.frequency) : 'Any'}</td><td className="px-3 py-2">{o.isActive ? 'Yes' : 'No'}</td></tr>)}</DataTable>
      <p className="text-xs text-mist-600">Projects: {projects.data?.length ?? 0} configured. Use the API to create projects with goals and images.</p>
    </div>
  );
}




