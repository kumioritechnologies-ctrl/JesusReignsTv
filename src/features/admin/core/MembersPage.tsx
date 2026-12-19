import { useState } from 'react';
import { AdminPageHeader, DataTable, Toolbar, type Column } from '@/components/admin/AdminKit';
import { Badge, Button, ConfirmDialog, Dialog, ErrorState, FormMessage, Seo, Skeleton, TextField, useToast } from '@/components/ui';
import { downloadCsv, toCsv } from '@/lib/csv';
import { formatDate } from '@/lib/utils';
import { Detail, ExportButton, FilterSelect, ListFooter, SearchBox, todayStamp, useListParams } from './components';
import { adminErrorMessage, fullName } from './lib';
import { fetchMembersForExport, useDeleteMember, useMember, useMembers, type MemberFilter, type MemberListRow, type ProfileRow } from './queries';

const FILTERS = ['all', 'deletion'] as const;

export default function MembersPage() {
  const list = useListParams<MemberFilter>(FILTERS, 'all');
  const selected = list.params.get('member');
  const members = useMembers(list.page, list.filter, list.q);
  const toast = useToast();

  const columns: Column<MemberListRow>[] = [
    {
      header: 'Member',
      cell: (m) => (
        <button
          type="button"
          onClick={() => list.setParam('member', m.id)}
          className="text-left font-semibold underline-offset-2 hover:underline focus-visible:underline"
        >
          {fullName(m) || <span className="text-mist-600">No name given</span>}
          <span className="block font-normal text-mist-600">{m.email}</span>
        </button>
      ),
    },
    { header: 'Country', cell: (m) => m.country || '—', hideOnMobile: true },
    { header: 'Joined', cell: (m) => formatDate(m.created_at, { day: 'numeric', month: 'short', year: 'numeric' }), hideOnMobile: true },
    {
      header: 'Status',
      cell: (m) => (m.deletion_requested_at ? <Badge tone="danger">Deletion requested</Badge> : <Badge>Active</Badge>),
    },
  ];

  return (
    <>
      <Seo title="Members" noindex />
      <AdminPageHeader
        title="Members"
        description="Everyone with a free account. Open a member to see their details, preferences and any request to delete their account."
        actions={
          <ExportButton
            onExport={async () => {
              try {
                const rows = await fetchMembersForExport(list.filter, list.q);
                downloadCsv(`members-${todayStamp()}`, toCsv(rows, MEMBER_CSV));
                toast.success(`Exported ${rows.length.toLocaleString('en-GB')} members.`);
              } catch (err) {
                toast.error(adminErrorMessage(err, 'The export did not complete. Please try again.'));
              }
            }}
            label="Export CSV"
          />
        }
      />

      <Toolbar>
        <SearchBox label="Search members" placeholder="Name or email" value={list.q} onChange={list.setQ} />
        <FilterSelect
          label="Show"
          value={list.filter}
          onChange={list.setFilter}
          options={[
            { value: 'all', label: 'All members' },
            { value: 'deletion', label: 'Deletion requested' },
          ]}
        />
      </Toolbar>

      <DataTable
        caption="Members"
        columns={columns}
        rows={members.data?.rows}
        rowKey={(m) => m.id}
        loading={members.isLoading}
        error={members.error}
        onRetry={() => void members.refetch()}
        empty={
          list.q || list.filter !== 'all'
            ? { title: 'No members match', body: 'Try a different name or email, or show all members.' }
            : { title: 'No members yet', body: 'People who create a free account on the website will be listed here.' }
        }
      />
      <ListFooter page={list.page} total={members.data?.total ?? 0} onPageChange={list.setPage} fetching={members.isFetching && !members.isLoading} />

      <MemberDialog id={selected} onClose={() => list.setParam('member', null)} />
    </>
  );
}

const yes = (v: boolean) => (v ? 'Yes' : 'No');

/** Only fields members staff may see; never roles or payment data. */
const MEMBER_CSV: { header: string; value: (p: ProfileRow) => string | null }[] = [
  { header: 'First name', value: (p) => p.first_name },
  { header: 'Last name', value: (p) => p.last_name },
  { header: 'Email', value: (p) => p.email },
  { header: 'Country', value: (p) => p.country },
  { header: 'Phone', value: (p) => p.phone },
  { header: 'Ministry updates', value: (p) => yes(p.pref_ministry_updates) },
  { header: 'Event updates', value: (p) => yes(p.pref_event_updates) },
  { header: 'Partner updates', value: (p) => yes(p.pref_partner_updates) },
  { header: 'Privacy consent', value: (p) => p.privacy_consent_at },
  { header: 'Privacy policy version', value: (p) => p.privacy_policy_version },
  { header: 'Joined', value: (p) => p.created_at },
  { header: 'Deletion requested', value: (p) => p.deletion_requested_at },
];

function MemberDialog({ id, onClose }: { id: string | null; onClose: () => void }) {
  const q = useMember(id);
  const profile = q.data?.profile;
  const [confirming, setConfirming] = useState(false);

  return (
    <Dialog open={!!id} onClose={onClose} title={profile ? fullName(profile) || profile.email || 'Member' : 'Member'} size="lg">
      {q.isLoading ? (
        <div className="space-y-3">
          <Skeleton className="h-5 w-2/3" />
          <Skeleton className="h-5 w-1/2" />
          <Skeleton className="h-5 w-3/4" />
        </div>
      ) : q.error ? (
        <ErrorState title="This member did not load" onRetry={() => void q.refetch()} />
      ) : !profile ? (
        <p className="text-sm text-mist-600">This member could not be found. Their account may have been deleted.</p>
      ) : (
        <div className="space-y-8">
          <section aria-labelledby="m-profile">
            <h3 id="m-profile" className="text-lg">
              Profile
            </h3>
            <dl className="mt-3 grid gap-4 sm:grid-cols-2">
              <Detail label="Email">{profile.email}</Detail>
              <Detail label="Phone">{profile.phone}</Detail>
              <Detail label="Country">{profile.country}</Detail>
              <Detail label="Joined">{formatDate(profile.created_at)}</Detail>
              <Detail label="Privacy consent">
                {profile.privacy_consent_at
                  ? `${formatDate(profile.privacy_consent_at)}${profile.privacy_policy_version ? ` (policy ${profile.privacy_policy_version})` : ''}`
                  : 'Not recorded'}
              </Detail>
              <Detail label="Newsletter">
                {q.data?.newsletter
                  ? q.data.newsletter.status === 'subscribed'
                    ? `Subscribed since ${formatDate(q.data.newsletter.created_at)}`
                    : q.data.newsletter.status === 'pending'
                      ? 'Signed up, email address not confirmed yet'
                      : `Unsubscribed ${formatDate(q.data.newsletter.unsubscribed_at)}`
                  : 'Not subscribed'}
              </Detail>
            </dl>
          </section>

          <section aria-labelledby="m-prefs">
            <h3 id="m-prefs" className="text-lg">
              Communication preferences
            </h3>
            <p className="mt-1 text-xs text-mist-600">Members change these themselves. Essential account emails are always sent.</p>
            <ul className="mt-3 space-y-1.5 text-sm">
              <PrefRow label="Ministry updates" on={profile.pref_ministry_updates} />
              <PrefRow label="Event updates" on={profile.pref_event_updates} />
              <PrefRow label="Partner updates" on={profile.pref_partner_updates} />
            </ul>
          </section>

          <section aria-labelledby="m-deletion" className="rounded-control border border-ink/10 bg-ivory p-4">
            <h3 id="m-deletion" className="text-lg">
              Account deletion
            </h3>
            {profile.deletion_requested_at ? (
              <>
                <p className="mt-1 text-sm">
                  Requested on <strong>{formatDate(profile.deletion_requested_at)}</strong>.
                </p>
                {profile.deletion_reason && (
                  <blockquote className="mt-2 border-l-2 border-ink/20 pl-3 text-sm text-mist-600">{profile.deletion_reason}</blockquote>
                )}
                <p className="mt-3 text-sm text-mist-600">
                  Deleting removes their sign-in, profile, preferences and saved videos. Giving records, event registrations, prayer requests and
                  testimonies are kept without the link to their account. A newsletter subscription is separate: remove it under Newsletter
                  subscribers if they asked for that too.
                </p>
                <div className="mt-4">
                  <Button variant="danger" onClick={() => setConfirming(true)}>
                    Delete this account
                  </Button>
                </div>
              </>
            ) : (
              <p className="mt-1 text-sm text-mist-600">
                This member has not asked for their account to be deleted. Members make this request themselves in their account settings.
              </p>
            )}
          </section>

          {profile.deletion_requested_at && (
            <DeleteConfirm
              open={confirming}
              profile={profile}
              onClose={() => setConfirming(false)}
              onDeleted={() => {
                setConfirming(false);
                onClose();
              }}
            />
          )}
        </div>
      )}
    </Dialog>
  );
}

function PrefRow({ label, on }: { label: string; on: boolean }) {
  return (
    <li className="flex items-center justify-between gap-4 border-b border-ink/5 pb-1.5">
      <span>{label}</span>
      {on ? <Badge tone="success">Opted in</Badge> : <Badge>Opted out</Badge>}
    </li>
  );
}

function DeleteConfirm({ open, profile, onClose, onDeleted }: { open: boolean; profile: ProfileRow; onClose: () => void; onDeleted: () => void }) {
  const del = useDeleteMember();
  const toast = useToast();
  const [typed, setTyped] = useState('');
  const [error, setError] = useState<string | null>(null);
  const matches = typed.trim().toLowerCase() === (profile.email ?? '').toLowerCase() && typed.trim() !== '';

  return (
    <ConfirmDialog
      open={open}
      title="Delete this account permanently?"
      confirmLabel="Delete account"
      cancelLabel="Keep the account"
      destructive
      loading={del.isPending}
      onClose={() => {
        setTyped('');
        setError(null);
        onClose();
      }}
      onConfirm={async () => {
        setError(null);
        if (!matches) {
          setError('Type the member’s email address exactly to confirm.');
          return;
        }
        try {
          await del.mutateAsync({ userId: profile.id, confirmEmail: typed.trim() });
          toast.success('The account was deleted.');
          setTyped('');
          onDeleted();
        } catch (err) {
          setError(adminErrorMessage(err, 'The account was not deleted. Please try again.'));
        }
      }}
    >
      <p>This cannot be undone. The member will no longer be able to sign in.</p>
      <div className="mt-4 text-ink">
        <TextField
          label={`Type ${profile.email ?? 'their email'} to confirm`}
          value={typed}
          onChange={(e) => {
            setTyped(e.target.value);
            setError(null);
          }}
          autoComplete="off"
          spellCheck={false}
        />
      </div>
      <div aria-live="polite" className="mt-3">
        {error && <FormMessage tone="error">{error}</FormMessage>}
      </div>
    </ConfirmDialog>
  );
}
