import { useState } from 'react';
import { useForm } from 'react-hook-form';
import { zodResolver } from '@hookform/resolvers/zod';
import { DataTable, type Column } from '@/components/admin/AdminKit';
import { Badge, Button, ConfirmDialog, FormMessage, SelectField, TextField, useToast } from '@/components/ui';
import { ROLE_LABELS, type AppRole } from '@/lib/auth';
import { formatDate } from '@/lib/utils';
import { adminErrorMessage } from './lib';
import {
  INVITATION_VALID_DAYS,
  invitationState,
  inviteSchema,
  NO_ROLE,
  toInviteRequest,
  useInviteStaff,
  useStaffInvitations,
  type InviteOutput,
  type InviteRequest,
  type InviteValues,
  type StaffInvitation,
} from './invitations';
import { ROLE_CAPABILITIES, ROLE_ORDER } from './roleCapabilities';

const roleLabel = (role: AppRole | null) => (role ? ROLE_LABELS[role] : 'No staff role');

/**
 * Invite a person who has no account yet. They receive an email, open the link and choose their own
 * password. The edge function checks that the caller is a super administrator; this form is only the way in.
 */
export function InviteStaffForm() {
  const invite = useInviteStaff();
  const toast = useToast();
  const [confirm, setConfirm] = useState<InviteRequest | null>(null);
  const [formError, setFormError] = useState<string | null>(null);
  const [sentTo, setSentTo] = useState<string | null>(null);
  const form = useForm<InviteValues, unknown, InviteOutput>({
    resolver: zodResolver(inviteSchema),
    defaultValues: { email: '', first_name: '', last_name: '', role: NO_ROLE },
  });
  const { errors } = form.formState;

  const onSubmit = form.handleSubmit((values) => {
    setFormError(null);
    setSentTo(null);
    setConfirm(toInviteRequest(values));
  });

  const send = async () => {
    if (!confirm) return;
    try {
      const result = await invite.mutateAsync(confirm);
      const message = result.resent ? `A new invitation was sent to ${result.email}.` : `Invitation sent to ${result.email}.`;
      toast.success(message);
      setSentTo(result.email);
      form.reset({ email: '', first_name: '', last_name: '', role: form.getValues('role') });
    } catch (err) {
      setFormError(adminErrorMessage(err, 'The invitation was not sent. Please try again.'));
    } finally {
      setConfirm(null);
    }
  };

  return (
    <section aria-labelledby="invite-heading" className="rounded-control border border-ink/10 bg-white p-5 sm:p-6">
      <h2 id="invite-heading" className="text-2xl">
        Invite someone by email
      </h2>
      <p className="mt-2 max-w-prose text-sm text-mist-600">
        For a person who does not have an account yet. They get an email with a link, and choose their own password when they open it.
        If you pick a role, they have that access as soon as they accept, provided they accept within {INVITATION_VALID_DAYS} days.
      </p>
      <form onSubmit={onSubmit} noValidate className="mt-5 space-y-4">
        <TextField label="Email address" type="email" autoComplete="off" error={errors.email?.message} {...form.register('email')} />
        <div className="grid gap-4 sm:grid-cols-2">
          <TextField label="First name (optional)" autoComplete="off" error={errors.first_name?.message} {...form.register('first_name')} />
          <TextField label="Last name (optional)" autoComplete="off" error={errors.last_name?.message} {...form.register('last_name')} />
        </div>
        <div className="flex flex-col gap-4 sm:flex-row sm:items-end">
          <SelectField label="Role to grant" error={errors.role?.message} className="sm:w-72" {...form.register('role')}>
            <option value={NO_ROLE}>No staff role (member only)</option>
            {ROLE_ORDER.map((r) => (
              <option key={r} value={r}>
                {ROLE_LABELS[r]}
              </option>
            ))}
          </SelectField>
          <Button type="submit" loading={invite.isPending}>
            Review invitation
          </Button>
        </div>
      </form>
      <div aria-live="polite" className="mt-3">
        {formError && <FormMessage tone="error">{formError}</FormMessage>}
        {!formError && sentTo && (
          <FormMessage tone="success">
            Invitation sent to {sentTo}. Ask them to check their inbox, and their spam folder, for an email from Jesus Reigns TV.
          </FormMessage>
        )}
      </div>

      <ConfirmDialog
        open={!!confirm}
        title="Send this invitation?"
        confirmLabel="Send invitation"
        cancelLabel="Cancel"
        destructive={confirm?.role === 'super_admin'}
        loading={invite.isPending}
        onClose={() => setConfirm(null)}
        onConfirm={send}
      >
        {confirm && (
          <>
            <strong className="break-all text-ink">{confirm.email}</strong> will be emailed a link to create their account.{' '}
            {confirm.role ? (
              <>
                Once they accept, as <strong className="text-ink">{ROLE_LABELS[confirm.role]}</strong> they will be able to:{' '}
                {ROLE_CAPABILITIES[confirm.role].can.join('; ').toLowerCase()}.
              </>
            ) : (
              <>They will be an ordinary member with no access to this panel. You can grant a role later.</>
            )}
            <span className="mt-2 block">Check the address carefully: whoever controls that mailbox gets this access.</span>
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

/** Invitations sent so far, newest first, with a way to send a pending one again. */
export function StaffInvitationsList() {
  const invitations = useStaffInvitations();
  const invite = useInviteStaff();
  const toast = useToast();
  const [resending, setResending] = useState<string | null>(null);

  const resend = async (i: StaffInvitation) => {
    setResending(i.id);
    try {
      // The role is not sent again: the first invitation already granted it, and a super administrator may have removed it since.
      await invite.mutateAsync({ email: i.email, role: null });
      toast.success(`A new invitation was sent to ${i.email}.`);
    } catch (err) {
      toast.error(adminErrorMessage(err, 'The invitation was not sent. Please try again.'));
    } finally {
      setResending(null);
    }
  };

  const status = (i: StaffInvitation) => {
    const state = invitationState(i);
    if (state === 'accepted') return <Badge tone="success">Accepted {formatDate(i.accepted_at)}</Badge>;
    if (state === 'account_removed') return <Badge>Account removed</Badge>;
    if (state === 'lapsed') return <Badge tone="danger">Lapsed: send again to renew</Badge>;
    return <Badge tone="warning">Waiting for them to accept</Badge>;
  };

  const action = (i: StaffInvitation) =>
    ['pending', 'lapsed'].includes(invitationState(i)) ? (
      <Button size="sm" variant="outline" loading={resending === i.id} disabled={invite.isPending} onClick={() => void resend(i)}>
        Send again<span className="sr-only"> to {i.email}</span>
      </Button>
    ) : null;

  const columns: Column<StaffInvitation>[] = [
    {
      header: 'Invited',
      className: 'md:w-[40%]',
      cell: (i) => (
        <div className="min-w-0">
          <p className="font-semibold [overflow-wrap:anywhere]">{i.email}</p>
          <p className="text-mist-600">
            {roleLabel(i.role)} · sent {formatDate(i.last_sent_at)}
            {i.send_count > 1 ? ` (${i.send_count} times)` : ''}
          </p>
          <div className="mt-2.5 flex flex-wrap items-center gap-3 md:hidden">
            {status(i)}
            {action(i)}
          </div>
        </div>
      ),
    },
    { header: 'Status', hideOnMobile: true, cell: status },
    { header: 'Action', hideOnMobile: true, cell: action },
  ];

  return (
    <section aria-labelledby="invitations-heading">
      <h2 id="invitations-heading" className="mb-4 text-2xl">
        Invitations
      </h2>
      <DataTable
        caption="Invitations sent to new staff"
        columns={columns}
        rows={invitations.data}
        rowKey={(i) => i.id}
        loading={invitations.isLoading}
        error={invitations.error}
        onRetry={() => void invitations.refetch()}
        empty={{ title: 'No invitations yet', body: 'People you invite by email appear here until they accept.' }}
      />
      <p className="mt-3 text-xs text-mist-600">
        An invitation link works once and for a limited time. If it has expired, send it again. A role given with an invitation
        lapses if the person has not accepted within {INVITATION_VALID_DAYS} days of the last time it was sent; sending it again
        renews it. To take back access you granted with an invitation, remove the role under Current staff.
      </p>
    </section>
  );
}
