'use client';

import Link from 'next/link';
import { useEffect, useState, type FormEvent } from 'react';
import { Alert, Badge, Button, Card, EmptyState, ErrorState, Field, Input, LoadingState, PageHeader, Select, Textarea } from '@/components/ui';
import { errorMessage, formatDate, formatMoney, humanize } from '@/lib/format';
import { useHashParam, useSearchParam } from '@/lib/hooks';
import { useAuth } from '@/state/auth/useAuth';
import {
  useCancelGuest, useCancelSubscription, useCheckout, useGivingCategories, useGivingOptions, useGivingProjects,
  useMyGiving, usePaymentStatus, useRequestRefund,
} from '@/state/queries/giving';
import { useSubmitOffer } from '@/state/queries/site';

export function PartnerPage() {
  const categories = useGivingCategories();
  const projects = useGivingProjects();
  const submit = useSubmitOffer();
  const [form, setForm] = useState({ fullName: '', email: '', phone: '', organisation: '', offerType: 'volunteering', message: '', receiveUpdates: true });
  const [done, setDone] = useState(false);
  return (
    <div>
      <section className="grid overflow-hidden border border-ink/10 bg-ink text-ivory lg:grid-cols-[1.1fr_0.9fr]">
        <div className="px-7 py-10 sm:px-10 lg:px-14 lg:py-14">
          <p className="section-label text-gold-400">Partnership</p>
          <h1 className="mt-3 max-w-xl font-display text-5xl font-medium leading-[1.02] text-ivory">Partner with the vision</h1>
          <p className="mt-5 max-w-lg text-base leading-relaxed text-mist-300">
            Giving is always voluntary. You can partner through prayer, practical service, professional skills or a financial gift as the ministry takes the Gospel of Jesus Christ to the nations.
          </p>
          <div className="mt-8 flex flex-wrap gap-3">
            <Link href="/give" className="inline-flex min-h-12 items-center rounded-md bg-gold-500 px-6 text-sm font-semibold text-ink hover:bg-gold-400">Give now</Link>
            <a href="#partner-form" className="inline-flex min-h-12 items-center rounded-md border border-white/25 px-6 text-sm font-semibold text-ivory hover:border-gold-400 hover:text-gold-300">Offer support</a>
          </div>
        </div>
        <div className="border-t border-white/10 bg-ink-800 px-7 py-10 sm:px-10 lg:border-l lg:border-t-0">
          <p className="text-sm font-semibold text-gold-400">Partnership areas</p>
          <ul className="mt-4 space-y-2.5 text-sm text-mist-200">
            {categories.data?.map((c) => (
              <li key={c.id} className="border-b border-white/10 pb-2.5">{c.name}</li>
            ))}
          </ul>
        </div>
      </section>

      {projects.data && projects.data.length > 0 ? (
        <section className="mt-16">
          <div className="mb-6 border-b border-ink/10 pb-4">
            <p className="section-label">Ministry projects</p>
            <h2 className="mt-2 font-display text-4xl font-medium text-ink">Where your partnership goes</h2>
          </div>
          <div className="grid gap-5 md:grid-cols-2">
            {projects.data.map((p) => (
              <Card key={p.id}>
                <p className="font-display text-2xl font-medium text-ink">{p.name}</p>
                {p.summary ? <p className="mt-2 text-sm leading-relaxed text-mist-600">{p.summary}</p> : null}
                {p.goalAmountCents ? <p className="mt-3 text-xs font-semibold text-gold-700">Goal: {formatMoney(p.goalAmountCents, p.currency)}</p> : null}
              </Card>
            ))}
          </div>
        </section>
      ) : null}

      <section id="partner-form" className="mt-16 grid gap-8 border-t border-ink/10 pt-12 lg:grid-cols-[0.8fr_1.2fr]">
        <div>
          <p className="section-label">Practical partnership</p>
          <h2 className="mt-2 font-display text-4xl font-medium text-ink">Offer non-financial support</h2>
          <p className="mt-3 text-sm leading-relaxed text-mist-600">Tell us how you would like to serve. The partnership team will contact you to discuss the next step.</p>
        </div>
        <Card>
          {done ? <Alert tone="success">Thank you. The partnership team will be in touch.</Alert> : (
            <form className="space-y-4" onSubmit={async (e) => { e.preventDefault(); await submit.mutateAsync(form); setDone(true); }}>
              <div className="grid gap-4 sm:grid-cols-2">
                <Field label="Full name"><Input required value={form.fullName} onChange={(e) => setForm({ ...form, fullName: e.target.value })} /></Field>
                <Field label="Email address"><Input type="email" required value={form.email} onChange={(e) => setForm({ ...form, email: e.target.value })} /></Field>
                <Field label="Phone (optional)"><Input value={form.phone} onChange={(e) => setForm({ ...form, phone: e.target.value })} /></Field>
                <Field label="Organisation (optional)"><Input value={form.organisation} onChange={(e) => setForm({ ...form, organisation: e.target.value })} /></Field>
              </div>
              <Field label="Type of support">
                <Select value={form.offerType} onChange={(e) => setForm({ ...form, offerType: e.target.value })}>
                  {['volunteering', 'professional_services', 'equipment', 'sponsorship', 'other'].map((o) => <option key={o} value={o}>{humanize(o)}</option>)}
                </Select>
              </Field>
              <Field label="Message (optional)"><Textarea value={form.message} onChange={(e) => setForm({ ...form, message: e.target.value })} /></Field>
              {submit.isError ? <Alert tone="error">{errorMessage(submit.error)}</Alert> : null}
              <Button type="submit" loading={submit.isPending}>Send offer of support</Button>
            </form>
          )}
        </Card>
      </section>
    </div>
  );
}

export function GivePage() {
  const categories = useGivingCategories();
  const projects = useGivingProjects();
  const options = useGivingOptions();
  const checkout = useCheckout();
  const [error, setError] = useState<string | null>(null);
  const [form, setForm] = useState({
    amount: '250', frequency: 'once', categoryId: '', projectId: '', firstName: '', lastName: '', email: '', phone: '', country: '',
    displayPublicly: false, receiveUpdates: true,
  });

  const selectedCategoryId = form.categoryId || categories.data?.[0]?.id || '';

  useEffect(() => {
    if (!form.categoryId && categories.data?.[0]) setForm((f) => ({ ...f, categoryId: categories.data[0]!.id }));
  }, [categories.data, form.categoryId]);

  const onSubmit = async (event: FormEvent) => {
    event.preventDefault();
    setError(null);
    const cents = Math.round(Number(form.amount) * 100);
    if (!Number.isFinite(cents) || cents < 1000) {
      setError('Enter an amount of at least R10.00.');
      return;
    }
    if (!selectedCategoryId) {
      setError('Choose a partnership category.');
      return;
    }
    try {
      const result = await checkout.mutateAsync({
        amountCents: cents,
        currency: 'ZAR',
        frequency: form.frequency,
        categoryId: selectedCategoryId,
        projectId: form.projectId || null,
        donor: { firstName: form.firstName, lastName: form.lastName, email: form.email, phone: form.phone || null, country: form.country || null },
        displayPublicly: form.displayPublicly,
        receiveUpdates: form.receiveUpdates,
      });
      const browserForm = document.createElement('form');
      browserForm.method = result.redirect.method || 'POST';
      browserForm.action = result.redirect.url;
      for (const [key, value] of Object.entries(result.redirect.fields)) {
        const input = document.createElement('input');
        input.type = 'hidden';
        input.name = key;
        input.value = value;
        browserForm.appendChild(input);
      }
      document.body.appendChild(browserForm);
      browserForm.submit();
    } catch (err) { setError(errorMessage(err)); }
  };

  return (
    <div>
      <PageHeader title="Give" intro="Every gift is voluntary and handled securely through our payment provider." />
      <div className="grid items-start gap-8 lg:grid-cols-[0.82fr_1.18fr]">
        <aside className="bg-ink p-8 text-ivory sm:p-10">
          <p className="section-label text-gold-400">Giving</p>
          <h2 className="mt-3 font-display text-3xl font-medium leading-tight text-ivory">Sow into the work of the Gospel</h2>
          <p className="mt-4 text-sm leading-relaxed text-mist-300">
            Your gift supports the ministry of Jesus Reigns TV — prophetic teaching, broadcasts and outreach to the nations.
          </p>
          <ul className="mt-8 space-y-4 border-t border-white/10 pt-6 text-sm text-mist-200">
            <li>Once-off, monthly or annual gifts</li>
            <li>Secure hosted checkout — no card details on this site</li>
            <li>A receipt is emailed after your gift is confirmed</li>
            <li>Bank transfer details are available on request from the ministry</li>
          </ul>
        </aside>

        <Card>
          <form className="space-y-6" onSubmit={onSubmit}>
            <div>
              <p className="text-sm font-semibold text-ink">Choose an amount</p>
              {options.data?.length ? (
                <div className="mt-3 flex flex-wrap gap-2">
                  {options.data.map((o) => (
                    <button
                      key={o.id}
                      type="button"
                      onClick={() => setForm({ ...form, amount: (o.amountCents / 100).toFixed(2), frequency: o.frequency ?? form.frequency })}
                      className={`min-h-10 rounded-md border px-4 text-sm font-semibold transition-colors ${Math.round(Number(form.amount) * 100) === o.amountCents ? 'border-ink bg-ink text-ivory' : 'border-ink/15 bg-white text-ink hover:border-ink/40'}`}
                    >
                      {o.label}
                    </button>
                  ))}
                </div>
              ) : null}
              <div className="mt-4 grid gap-4 sm:grid-cols-3">
                <Field label="Amount (ZAR)"><Input type="number" min={10} step="0.01" required value={form.amount} onChange={(e) => setForm({ ...form, amount: e.target.value })} /></Field>
                <Field label="Frequency">
                  <Select value={form.frequency} onChange={(e) => setForm({ ...form, frequency: e.target.value })}>
                    <option value="once">Once-off</option><option value="monthly">Monthly</option><option value="annual">Annual</option>
                  </Select>
                </Field>
                <Field label="Partnership category">
                  <Select required value={selectedCategoryId} onChange={(e) => setForm({ ...form, categoryId: e.target.value })}>
                    {categories.data?.map((c) => <option key={c.id} value={c.id}>{c.name}</option>)}
                  </Select>
                </Field>
              </div>
              <div className="mt-4">
                <Field label="Project (optional)">
                  <Select value={form.projectId} onChange={(e) => setForm({ ...form, projectId: e.target.value })}>
                    <option value="">No specific project</option>
                    {projects.data?.map((p) => <option key={p.id} value={p.id}>{p.name}</option>)}
                  </Select>
                </Field>
              </div>
            </div>

            <div className="border-t border-ink/10 pt-6">
              <p className="text-sm font-semibold text-ink">Your details</p>
              <div className="mt-3 grid gap-4 sm:grid-cols-2">
                <Field label="First name"><Input required value={form.firstName} onChange={(e) => setForm({ ...form, firstName: e.target.value })} /></Field>
                <Field label="Last name"><Input required value={form.lastName} onChange={(e) => setForm({ ...form, lastName: e.target.value })} /></Field>
                <Field label="Email address"><Input type="email" required value={form.email} onChange={(e) => setForm({ ...form, email: e.target.value })} /></Field>
                <Field label="Phone (optional)"><Input value={form.phone} onChange={(e) => setForm({ ...form, phone: e.target.value })} /></Field>
                <Field label="Country (optional)" className="sm:col-span-2"><Input value={form.country} onChange={(e) => setForm({ ...form, country: e.target.value })} /></Field>
              </div>
            </div>

            <div className="space-y-2.5 border-t border-ink/10 pt-5 text-sm text-mist-700">
              <label className="flex items-start gap-2.5"><input type="checkbox" className="mt-0.5 h-4 w-4" checked={form.displayPublicly} onChange={(e) => setForm({ ...form, displayPublicly: e.target.checked })} /><span>My name may be shown publicly as a partner</span></label>
              <label className="flex items-start gap-2.5"><input type="checkbox" className="mt-0.5 h-4 w-4" checked={form.receiveUpdates} onChange={(e) => setForm({ ...form, receiveUpdates: e.target.checked })} /><span>Send me partner updates</span></label>
            </div>
            {error ? <Alert tone="error">{error}</Alert> : null}
            <Button type="submit" loading={checkout.isPending} className="w-full sm:w-auto">Continue to secure payment</Button>
          </form>
        </Card>
      </div>
    </div>
  );
}

export function GiveReturnPage() {
  const reference = useSearchParam('ref');
  const status = usePaymentStatus(reference);
  return (
    <div className="mx-auto max-w-xl">
      <PageHeader title="Thank you for giving" intro="We are grateful for your partnership with the ministry." />
      {!reference ? <Alert tone="error">Missing payment reference.</Alert> : status.isLoading ? <LoadingState label="Checking payment status…" /> : status.isError ? <ErrorState error={status.error} onRetry={() => status.refetch()} /> : status.data ? (
        <div className="border border-ink/10 bg-white shadow-card">
          <div className="flex items-center justify-between border-b border-ink/10 px-7 py-5">
            <p className="font-display text-2xl font-medium text-ink">Gift summary</p>
            <Badge tone={status.data.status === 'paid' ? 'success' : status.data.status === 'failed' ? 'danger' : 'neutral'}>{humanize(status.data.status)}</Badge>
          </div>
          <div className="space-y-4 px-7 py-7">
            <div>
              <p className="text-sm text-mist-600">Amount</p>
              <p className="mt-1 font-display text-4xl font-medium text-ink">{formatMoney(status.data.amountCents, status.data.currency)}</p>
              <p className="mt-1 text-sm text-mist-600">{humanize(status.data.frequency)} gift</p>
            </div>
            <dl className="grid gap-2 border-t border-ink/10 pt-4 text-sm">
              <div className="flex justify-between gap-4"><dt className="text-mist-600">Reference</dt><dd className="text-right font-medium text-ink">{reference}</dd></div>
              {status.data.receiptNumber ? <div className="flex justify-between gap-4"><dt className="text-mist-600">Receipt</dt><dd className="text-right font-medium text-ink">{status.data.receiptNumber}</dd></div> : null}
            </dl>
            {status.data.status === 'pending' ? <Alert tone="info">We are waiting for the payment provider to confirm your gift. This page updates automatically.</Alert> : null}
            {status.data.status === 'paid' ? <Alert tone="success">Your gift is confirmed and a receipt has been queued to your email address.</Alert> : null}
          </div>
        </div>
      ) : null}
      <Link href="/member/giving" className="link-underline mt-5 inline-block text-sm font-medium">View my giving</Link>
    </div>
  );
}

export function GiveCancelledPage() {
  const reference = useSearchParam('ref');
  return (
    <div className="mx-auto max-w-lg">
      <PageHeader title="Payment cancelled" />
      <Card>
        <p className="text-sm leading-relaxed text-mist-700">No payment was taken{reference ? ` for reference ${reference}` : ''}. You can return and try again whenever you are ready.</p>
        <Link href="/give" className="link-underline mt-4 inline-block text-sm font-medium">Back to giving</Link>
      </Card>
    </div>
  );
}

export function ManageGiftPage() {
  const token = useHashParam('token');
  const cancel = useCancelGuest();
  const [done, setDone] = useState(false);
  const [error, setError] = useState<string | null>(null);
  return (
    <div className="mx-auto max-w-lg">
      <PageHeader title="Manage your regular gift" intro="Stop future charges for a regular gift made without an account." />
      {!token ? <Alert tone="error">This link is missing its secure token.</Alert> : done ? <Alert tone="success">Your regular gift has been cancelled.</Alert> : (
        <Card>
          <p className="text-sm leading-relaxed text-mist-600">Use the button below to cancel this regular gift. No further charges will be made.</p>
          <Button className="mt-4" loading={cancel.isPending} onClick={async () => { try { setError(null); await cancel.mutateAsync({ token, reason: 'guest_request' }); setDone(true); } catch (err) { setError(errorMessage(err)); } }}>Cancel regular gift</Button>
          {error ? <Alert tone="error">{error}</Alert> : null}
        </Card>
      )}
    </div>
  );
}

export function MyGivingPage() {
  const auth = useAuth();
  const giving = useMyGiving();
  const cancel = useCancelSubscription();
  const refund = useRequestRefund();
  const [refundDonation, setRefundDonation] = useState<string | null>(null);
  const [reason, setReason] = useState('');
  if (!auth.isAuthenticated) return <Card><p>Please sign in to see your giving history.</p><Button className="mt-3" onClick={() => auth.login('/member/giving')}>Sign in</Button></Card>;

  return (
    <div className="space-y-12">
      <PageHeader title="My giving" intro="Your gifts, receipts and regular partnerships." />
      <section>
        <h2 className="mb-4 border-b border-ink/10 pb-3 font-display text-2xl font-medium text-ink">Regular gifts</h2>
        {giving.isLoading ? <LoadingState /> : giving.isError ? <ErrorState error={giving.error} /> : !giving.data?.subscriptions.length ? <EmptyState title="No regular gifts yet">Regular gifts you start will appear here.</EmptyState> : (
          <div className="divide-y divide-ink/10 border-y border-ink/10">
            {giving.data.subscriptions.map((s) => (
              <div key={s.id} className="flex flex-wrap items-center justify-between gap-4 py-5">
                <div>
                  <p className="font-display text-2xl font-medium text-ink">{formatMoney(s.amountCents, s.currency)} <span className="font-sans text-sm font-normal text-mist-600">/ {humanize(s.frequency)}</span></p>
                  <p className="mt-1 text-sm text-mist-600">Next billing: {formatDate(s.nextBillingDate)} · <Badge>{humanize(s.status)}</Badge></p>
                </div>
                {s.status !== 'cancelled' ? <Button variant="outline" loading={cancel.isPending} onClick={async () => { if (window.confirm('Cancel this regular gift?')) await cancel.mutateAsync({ id: s.id, reason: 'member_request' }); }}>Cancel gift</Button> : null}
              </div>
            ))}
          </div>
        )}
      </section>
      <section>
        <h2 className="mb-4 border-b border-ink/10 pb-3 font-display text-2xl font-medium text-ink">Giving history</h2>
        {!giving.data?.donations.length ? <EmptyState title="No gifts yet">Your giving history will appear here.</EmptyState> : (
          <div className="divide-y divide-ink/10 border-y border-ink/10">
            {giving.data.donations.map((d) => (
              <div key={d.id} className="flex flex-wrap items-center justify-between gap-4 py-5">
                <div>
                  <p className="font-medium text-ink">{formatMoney(d.amountCents, d.currency)} · {humanize(d.frequency)} <Badge>{humanize(d.status)}</Badge></p>
                  <p className="mt-1 text-sm text-mist-600">{formatDate(d.createdAt, true)}{d.receiptNumber ? ` · Receipt ${d.receiptNumber}` : ''}</p>
                </div>
                {d.status === 'paid' ? <Button variant="outline" onClick={() => setRefundDonation(d.id)}>Request refund</Button> : null}
              </div>
            ))}
          </div>
        )}
        {refundDonation ? (
          <Card className="mt-6">
            <h3 className="font-display text-xl font-medium text-ink">Request a refund</h3>
            <Field label="Reason" className="mt-3"><Textarea value={reason} onChange={(e) => setReason(e.target.value)} /></Field>
            {refund.isError ? <Alert tone="error">{errorMessage(refund.error)}</Alert> : null}
            <div className="mt-4 flex gap-3"><Button loading={refund.isPending} onClick={async () => { await refund.mutateAsync({ donationId: refundDonation, reason }); setRefundDonation(null); setReason(''); }}>Submit request</Button><Button variant="outline" onClick={() => setRefundDonation(null)}>Cancel</Button></div>
          </Card>
        ) : null}
      </section>
    </div>
  );
}
