import { useState } from 'react';
import { useForm } from 'react-hook-form';
import { zodResolver } from '@hookform/resolvers/zod';
import { z } from 'zod';
import { Button, CheckboxField, Dialog, FormMessage, SelectField, TextAreaField, TextField, useToast } from '@/components/ui';
import { SafeConfirmDialog } from '../shared/SafeConfirmDialog';
import { formatDate, formatMoney, parseAmountToCents } from '@/lib/utils';
import { NestedDialog, PanelHeading, FormErrorMessage } from '../shared/components';
import { utcToZoned } from '../shared/logic';
import { useFinanceAction, type ManualDonationInput } from './api';
import { FINANCE_TZ, usePartnershipCategories, useProjects } from './queries';

const PHONE = /^\+?[0-9][0-9 ().-]{4,30}$/;

function todayInFinanceZone() {
  return utcToZoned(new Date().toISOString(), FINANCE_TZ).date;
}

const schema = z
  .object({
    provider: z.enum(['eft', 'manual']),
    amount: z.string().trim().refine((v) => (parseAmountToCents(v) ?? 0) > 0, 'Enter the amount received, for example 500 or 500.50.'),
    currency: z.string().trim().toUpperCase().regex(/^[A-Z]{3}$/, 'Use a 3-letter currency code such as ZAR.'),
    category_id: z.string().min(1, 'Choose the partnership category.'),
    project_id: z.string(),
    first_name: z.string().trim().min(1, 'Enter the first name.').max(75),
    last_name: z.string().trim().min(1, 'Enter the last name.').max(75),
    email: z.string().trim().max(254).refine((v) => v === '' || z.email().safeParse(v).success, 'Enter a valid email address.'),
    phone: z.string().trim().refine((v) => v === '' || PHONE.test(v), 'Enter a valid phone number, for example +27 82 123 4567.'),
    country: z.string().trim().max(100),
    received_on: z.string().regex(/^\d{4}-\d{2}-\d{2}$/, 'Enter the date the money arrived.'),
    bank_reference: z.string().trim().max(100, 'Keep the reference under 100 characters.'),
    note: z.string().trim().max(1000, 'Keep the note under 1 000 characters.'),
    display_publicly: z.boolean(),
    receive_updates: z.boolean(),
    send_receipt: z.boolean(),
  })
  .superRefine((v, ctx) => {
    if (v.received_on > todayInFinanceZone()) ctx.addIssue({ code: 'custom', path: ['received_on'], message: 'The date cannot be in the future.' });
    if (v.send_receipt && !v.email) ctx.addIssue({ code: 'custom', path: ['email'], message: 'Add an email address to send a receipt, or untick “Email a receipt”.' });
  });

type FormValues = z.input<typeof schema>;
type Parsed = z.output<typeof schema>;

export function RecordDonationDialog({ open, onClose }: { open: boolean; onClose: () => void }) {
  return open ? <RecordForm onClose={onClose} /> : null;
}

function RecordForm({ onClose }: { onClose: () => void }) {
  const toast = useToast();
  const categories = usePartnershipCategories();
  const projects = useProjects();
  const action = useFinanceAction();
  const [pending, setPending] = useState<ManualDonationInput | null>(null);
  const [formError, setFormError] = useState<string | null>(null);
  const form = useForm<FormValues, unknown, Parsed>({
    resolver: zodResolver(schema),
    defaultValues: {
      provider: 'eft',
      amount: '',
      currency: 'ZAR',
      category_id: '',
      project_id: '',
      first_name: '',
      last_name: '',
      email: '',
      phone: '',
      country: '',
      received_on: todayInFinanceZone(),
      bank_reference: '',
      note: '',
      display_publicly: false,
      receive_updates: false,
      send_receipt: true,
    },
  });
  const { register, handleSubmit, formState } = form;
  const e = formState.errors;

  const onSubmit = handleSubmit((v) => {
    setFormError(null);
    setPending({
      action: 'record_manual_donation',
      provider: v.provider,
      amount_cents: parseAmountToCents(v.amount)!,
      currency: v.currency,
      category_id: v.category_id,
      project_id: v.project_id || undefined,
      donor: { first_name: v.first_name, last_name: v.last_name, email: v.email || undefined, phone: v.phone || undefined, country: v.country || undefined },
      display_publicly: v.display_publicly,
      receive_updates: v.receive_updates,
      received_on: v.received_on,
      bank_reference: v.bank_reference || undefined,
      note: v.note || undefined,
      send_receipt: v.send_receipt,
    });
  });

  return (
    <Dialog
      open
      onClose={action.isPending ? () => undefined : onClose}
      title="Record a bank transfer or other gift"
      size="lg"
      footer={
        <>
          <Button variant="ghost" onClick={onClose} disabled={action.isPending}>
            Cancel
          </Button>
          <Button type="submit" form="manual-donation-form" loading={action.isPending}>
            Review and record
          </Button>
        </>
      }
    >
      <form id="manual-donation-form" noValidate onSubmit={onSubmit} className="flex flex-col gap-5">
        <FormMessage tone="info">
          Use this only for money that has <strong>already arrived</strong> in the ministry’s account (EFT, bank deposit or cash). Card gifts are recorded
          automatically by the payment gateway.
        </FormMessage>
        <FormErrorMessage message={formError} />
        <div className="grid gap-5 sm:grid-cols-2">
          <SelectField label="How it was given" {...register('provider')}>
            <option value="eft">EFT / bank transfer</option>
            <option value="manual">Other (cash, cheque…)</option>
          </SelectField>
          <TextField label="Date received" type="date" max={todayInFinanceZone()} error={e.received_on?.message} {...register('received_on')} />
          <TextField label="Amount" inputMode="decimal" placeholder="500.00" error={e.amount?.message} {...register('amount')} />
          <TextField label="Currency" maxLength={3} error={e.currency?.message} {...register('currency')} />
          <SelectField label="Partnership category" error={e.category_id?.message} {...register('category_id')}>
            <option value="">Choose a category</option>
            {categories.data?.map((c) => (
              <option key={c.id} value={c.id}>
                {c.name}
                {c.is_active ? '' : ' (inactive)'}
              </option>
            ))}
          </SelectField>
          <SelectField label="Project" optional {...register('project_id')}>
            <option value="">No specific project</option>
            {projects.data?.map((p) => (
              <option key={p.id} value={p.id}>
                {p.name}
                {p.is_active ? '' : ' (inactive)'}
              </option>
            ))}
          </SelectField>
          <TextField label="Bank reference" optional hint="As it appears on the bank statement. Prevents recording the same transfer twice." maxLength={100} error={e.bank_reference?.message} {...register('bank_reference')} />
        </div>

        <PanelHeading>Giver</PanelHeading>
        <div className="grid gap-5 sm:grid-cols-2">
          <TextField label="First name" maxLength={75} error={e.first_name?.message} {...register('first_name')} />
          <TextField label="Last name" maxLength={75} error={e.last_name?.message} {...register('last_name')} />
          <TextField label="Email" optional type="email" error={e.email?.message} {...register('email')} />
          <TextField label="Phone" optional type="tel" error={e.phone?.message} {...register('phone')} />
          <TextField label="Country" optional maxLength={100} {...register('country')} />
        </div>
        <CheckboxField label="Email a receipt to the giver" {...register('send_receipt')} />
        <CheckboxField label="The giver agreed to receive partner updates" {...register('receive_updates')} />
        <CheckboxField label="The giver is happy for their name to be shown publicly (otherwise anonymous)" {...register('display_publicly')} />
        <TextAreaField label="Internal note" optional rows={2} maxLength={1000} error={e.note?.message} {...register('note')} />
      </form>

      <NestedDialog>
        <SafeConfirmDialog
          open={!!pending}
          title="Record this gift?"
          confirmLabel={pending ? `Record ${formatMoney(pending.amount_cents, pending.currency)}` : 'Record gift'}
          cancelLabel="Go back"
          loading={action.isPending}
          onClose={() => setPending(null)}
          onConfirm={async () => {
            if (!pending) return;
            try {
              const res = (await action.mutateAsync(pending)) as { receipt_number: string };
              toast.success(`Gift recorded. Receipt ${res.receipt_number} issued${pending.send_receipt ? ' and emailed' : ''}.`);
              setPending(null);
              onClose();
            } catch (err) {
              setPending(null);
              setFormError((err as Error).message);
            }
          }}
        >
          {pending && (
            <>
              <strong>
                {formatMoney(pending.amount_cents, pending.currency)} from {pending.donor.first_name} {pending.donor.last_name}
              </strong>
              , received {formatDate(pending.received_on)}. It will be recorded as paid and a receipt number issued. Paid gifts cannot be deleted; a mistake
              must be corrected with a refund record.
            </>
          )}
        </SafeConfirmDialog>
      </NestedDialog>
    </Dialog>
  );
}
