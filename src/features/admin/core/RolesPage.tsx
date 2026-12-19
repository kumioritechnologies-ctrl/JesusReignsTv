import { useState } from 'react';
import { useForm } from 'react-hook-form';
import { zodResolver } from '@hookform/resolvers/zod';
import { z } from 'zod';
import { X } from 'lucide-react';
import { AdminPageHeader, DataTable, type Column } from '@/components/admin/AdminKit';
import { Badge, Button, ConfirmDialog, FormMessage, SelectField, Seo, TextField, useToast } from '@/components/ui';
import { ROLE_LABELS, useAuth, type AppRole } from '@/lib/auth';
import { formatDate } from '@/lib/utils';
import { adminErrorMessage, fullName } from './lib';
import { findMemberByEmail, useGrantRole, useRevokeRole, useStaff, type StaffMember } from './queries';
import { ROLE_CAPABILITIES, ROLE_ORDER } from './roleCapabilities';
import { InviteStaffForm, StaffInvitationsList } from './StaffInvitations';

interface PendingRevoke {
  rowId: string;
  role: AppRole;
  person: StaffMember;
}

export default function RolesPage() {
  const staff = useStaff();
  const { user } = useAuth();
  const revoke = useRevokeRole();
  const toast = useToast();
  const [pending, setPending] = useState<PendingRevoke | null>(null);

  const superAdmins = (staff.data ?? []).filter((s) => s.roles.some((r) => r.role === 'super_admin')).length;

  const roleChips = (s: StaffMember) => (
    <ul className="flex flex-wrap gap-2" aria-label={`Roles held by ${s.name || s.email || 'this person'}`}>
      {[...s.roles]
        .sort((a, b) => ROLE_ORDER.indexOf(a.role) - ROLE_ORDER.indexOf(b.role))
        .map((r) => {
          const lastSuper = r.role === 'super_admin' && superAdmins <= 1;
          return (
            <li key={r.id} className="inline-flex items-center gap-1 rounded-full border border-ink/15 bg-ivory py-0.5 pl-3 pr-1 text-xs font-semibold">
              <span title={`Since ${formatDate(r.created_at)}`}>{ROLE_LABELS[r.role]}</span>
              {lastSuper ? (
                <span className="px-1.5 font-normal text-mist-600">(last one)</span>
              ) : (
                <button
                  type="button"
                  onClick={() => setPending({ rowId: r.id, role: r.role, person: s })}
                  aria-label={`Remove ${ROLE_LABELS[r.role]} from ${s.name || s.email || 'this person'}`}
                  className="flex h-7 w-7 items-center justify-center rounded-full text-mist-600 hover:bg-danger-soft hover:text-danger"
                >
                  <X className="h-3.5 w-3.5" aria-hidden="true" />
                </button>
              )}
            </li>
          );
        })}
    </ul>
  );

  // On a phone the table is one column: the person, with their roles underneath.
  // Long sign-in emails wrap anywhere so they never push the roles off-screen.
  const columns: Column<StaffMember>[] = [
    {
      header: 'Staff member',
      className: 'md:w-[45%]',
      cell: (s) => (
        <div className="min-w-0">
          <p className="font-semibold [overflow-wrap:anywhere]">
            {s.name || s.email || 'Unknown account'}
            {s.userId === user?.id && <span className="ml-2 font-normal text-mist-600">(you)</span>}
          </p>
          {s.name && s.email && <p className="text-mist-600 [overflow-wrap:anywhere]">{s.email}</p>}
          <div className="mt-2.5 md:hidden">{roleChips(s)}</div>
        </div>
      ),
    },
    { header: 'Roles', hideOnMobile: true, cell: roleChips },
  ];

  return (
    <>
      <Seo title="Staff roles" noindex />
      <AdminPageHeader
        title="Staff roles"
        description="Give members of the ministry team access to the parts of this panel they look after. Grant a role to someone who already has an account, or invite a new person by email."
      />

      <div className="grid gap-10 xl:grid-cols-[minmax(0,1fr)_22rem]">
        <div className="min-w-0 space-y-10">
          <GrantRoleForm />
          <InviteStaffForm />
          <section aria-labelledby="staff-heading">
            <h2 id="staff-heading" className="mb-4 text-2xl">
              Current staff
            </h2>
            <DataTable
              caption="Staff members and their roles"
              columns={columns}
              rows={staff.data}
              rowKey={(s) => s.userId}
              loading={staff.isLoading}
              error={staff.error}
              onRetry={() => void staff.refetch()}
              empty={{ title: 'No staff yet', body: 'Grant a role above to give someone access to this panel.' }}
            />
            {superAdmins === 1 && (
              <p className="mt-3 text-xs text-mist-600">
                There is one super administrator. That role cannot be removed until another person also holds it, so nobody is locked out.
              </p>
            )}
          </section>
          <StaffInvitationsList />
        </div>

        <aside aria-labelledby="caps-heading">
          <h2 id="caps-heading" className="mb-4 text-2xl">
            What each role can do
          </h2>
          <dl className="space-y-5 rounded-control border border-ink/10 bg-white p-5">
            {ROLE_ORDER.map((r) => (
              <div key={r}>
                <dt className="font-semibold">{ROLE_LABELS[r]}</dt>
                <dd className="mt-1 text-sm text-mist-600">
                  {ROLE_CAPABILITIES[r].summary}
                  <ul className="mt-1.5 list-disc space-y-0.5 pl-5">
                    {ROLE_CAPABILITIES[r].can.map((c) => (
                      <li key={c}>{c}</li>
                    ))}
                  </ul>
                </dd>
              </div>
            ))}
          </dl>
        </aside>
      </div>

      <ConfirmDialog
        open={!!pending}
        title={pending ? `Remove ${ROLE_LABELS[pending.role]}?` : 'Remove role?'}
        confirmLabel="Remove role"
        cancelLabel="Keep the role"
        destructive
        loading={revoke.isPending}
        onClose={() => setPending(null)}
        onConfirm={async () => {
          if (!pending) return;
          try {
            await revoke.mutateAsync(pending.rowId);
            toast.success(`${ROLE_LABELS[pending.role]} removed from ${pending.person.name || pending.person.email || 'this person'}.`);
            setPending(null);
          } catch (err) {
            toast.error(adminErrorMessage(err, 'The role was not removed. Please try again.'));
          }
        }}
      >
        {pending && (
          <>
            <strong className="text-ink">{pending.person.name || pending.person.email}</strong> will lose access to:{' '}
            {ROLE_CAPABILITIES[pending.role].can.join('; ').toLowerCase()}.
            {pending.person.userId === user?.id && (
              <span className="mt-2 block font-semibold text-danger">This is your own role. You will lose this access straight away.</span>
            )}
          </>
        )}
      </ConfirmDialog>
    </>
  );
}

const grantSchema = z.object({
  email: z.string().trim().min(1, 'Enter the email address of their account.').email('Enter a valid email address.'),
  role: z.enum(ROLE_ORDER as [AppRole, ...AppRole[]], { message: 'Choose a role.' }),
});
type GrantValues = z.infer<typeof grantSchema>;

function GrantRoleForm() {
  const grant = useGrantRole();
  const toast = useToast();
  const [confirm, setConfirm] = useState<{ userId: string; label: string; role: AppRole } | null>(null);
  const [formError, setFormError] = useState<string | null>(null);
  const form = useForm<GrantValues>({ resolver: zodResolver(grantSchema), defaultValues: { email: '', role: 'ministry_admin' } });
  const { errors, isSubmitting } = form.formState;

  const onSubmit = form.handleSubmit(async ({ email, role }) => {
    setFormError(null);
    try {
      const member = await findMemberByEmail(email);
      if (!member) {
        form.setError('email', { message: 'No account uses this email address. Invite them by email below, or ask them to create a free account on the website first.' });
        return;
      }
      setConfirm({ userId: member.id, label: fullName(member) ? `${fullName(member)} (${member.email})` : (member.email ?? email), role });
    } catch (err) {
      setFormError(adminErrorMessage(err, 'We could not look up that account. Please try again.'));
    }
  });

  return (
    <section aria-labelledby="grant-heading" className="rounded-control border border-ink/10 bg-white p-5 sm:p-6">
      <h2 id="grant-heading" className="text-2xl">
        Grant a role
      </h2>
      <form onSubmit={onSubmit} noValidate className="mt-4 space-y-4">
        <TextField label="Their account email" type="email" autoComplete="off" error={errors.email?.message} {...form.register('email')} />
        <div className="flex flex-col gap-4 sm:flex-row sm:items-end">
          <SelectField label="Role" error={errors.role?.message} className="sm:w-72" {...form.register('role')}>
            {ROLE_ORDER.map((r) => (
              <option key={r} value={r}>
                {ROLE_LABELS[r]}
              </option>
            ))}
          </SelectField>
          <Button type="submit" loading={isSubmitting}>
            Find account
          </Button>
        </div>
      </form>
      <div aria-live="polite" className="mt-3">
        {formError && <FormMessage tone="error">{formError}</FormMessage>}
      </div>

      <ConfirmDialog
        open={!!confirm}
        title={confirm ? `Make them ${ROLE_LABELS[confirm.role]}?` : 'Grant role?'}
        confirmLabel="Grant role"
        cancelLabel="Cancel"
        destructive={confirm?.role === 'super_admin'}
        loading={grant.isPending}
        onClose={() => setConfirm(null)}
        onConfirm={async () => {
          if (!confirm) return;
          try {
            await grant.mutateAsync({ userId: confirm.userId, role: confirm.role });
            toast.success(`${ROLE_LABELS[confirm.role]} granted to ${confirm.label}.`);
            setConfirm(null);
            form.reset({ email: '', role: form.getValues('role') });
          } catch (err) {
            const code = (err as { code?: string }).code;
            toast.error(code === '23505' ? 'They already hold this role.' : adminErrorMessage(err, 'The role was not granted. Please try again.'));
            setConfirm(null);
          }
        }}
      >
        {confirm && (
          <>
            <strong className="text-ink">{confirm.label}</strong> will be able to: {ROLE_CAPABILITIES[confirm.role].can.join('; ').toLowerCase()}.
            {confirm.role === 'super_admin' && (
              <span className="mt-2 block">
                <Badge tone="danger">Full access</Badge> A super administrator can also grant and remove every role, including yours.
              </span>
            )}
          </>
        )}
      </ConfirmDialog>
    </section>
  );
}
