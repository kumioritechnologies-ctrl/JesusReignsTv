// Sample payloads for every template, shaped exactly like the database triggers
// (docs/SCHEMA.md §8) and the payment functions (docs/PAYMENTS.md §7) enqueue them.
// Used by the unit tests and by the preview renderer (render_previews.ts).

export interface Sample {
  templateKey: string;
  recipientEmail: string;
  recipientName: string | null;
  payload: Record<string, unknown>;
}

export const SITE_URL = 'https://jesusreigns.example';

export const SAMPLES: Sample[] = [
  {
    templateKey: 'member_welcome',
    recipientEmail: 'thandi@example.test',
    recipientName: 'Thandi Nkosi',
    payload: { first_name: 'Thandi' },
  },
  {
    templateKey: 'account_deletion_requested',
    recipientEmail: 'thandi@example.test',
    recipientName: 'Thandi',
    payload: { requested_at: '2026-12-18T09:30:00+00:00' },
  },
  {
    templateKey: 'prayer_request_received',
    recipientEmail: 'sipho@example.test',
    recipientName: 'Sipho',
    payload: { prayer_request_id: '0b6c2b1e-6a43-4c55-9d1a-3f1a2b3c4d5e', category: 'healing', follow_up_permitted: true },
  },
  {
    templateKey: 'testimony_received',
    recipientEmail: 'grace@example.test',
    recipientName: 'Grace Mokoena',
    payload: { testimony_id: '1c7d3c2f-7b54-4d66-8e2b-4a2b3c4d5e6f', title: 'Restored after a long season', consent_to_publish: true },
  },
  {
    templateKey: 'newsletter_welcome',
    recipientEmail: 'reader@example.test',
    recipientName: null,
    payload: { unsubscribe_token: '2d8e4d3a-8c65-4e77-9f3c-5b3c4d5e6f70' },
  },
  {
    templateKey: 'event_registration_confirmation',
    recipientEmail: 'lindiwe@example.test',
    recipientName: 'Lindiwe Dube',
    payload: {
      registration_id: '3e9f5e4b-9d76-4f88-8a4d-6c4d5e6f7081',
      registration_status: 'registered',
      attendees_count: 2,
      event_id: '4fa06f5c-ae87-4a99-9b5e-7d5e6f708192',
      event_title: '[Placeholder] Evening of worship and prayer',
      event_slug: 'evening-of-worship',
      starts_at: '2027-01-23T16:00:00+00:00',
      ends_at: '2027-01-23T19:00:00+00:00',
      timezone: 'Africa/Johannesburg',
      is_online: false,
      venue_name: '[Placeholder] Venue name',
      address: '[Placeholder] 1 Example Street',
      city: 'Johannesburg',
      country: 'South Africa',
      contact_email: 'events@example.test',
      contact_phone: '+27 11 000 0000',
    },
  },
  {
    templateKey: 'donation_receipt',
    recipientEmail: 'thandi@example.test',
    recipientName: 'Thandi Nkosi',
    payload: {
      donation_id: '5ab17a6d-bf98-4baa-8c6f-8e6f708192a3',
      receipt_number: 'JRTV-2026-000012',
      amount_cents: 25000,
      currency: 'ZAR',
      frequency: 'once',
      category_name: 'Media & Broadcast Partner',
      project_name: null,
      paid_at: '2026-12-18T10:15:00+00:00',
      provider: 'payfast',
      donor_name: 'Thandi Nkosi',
      is_recurring_charge: false,
      manage_url: `${SITE_URL}/member/giving`,
    },
  },
  {
    templateKey: 'partnership_confirmation',
    recipientEmail: 'thandi@example.test',
    recipientName: 'Thandi Nkosi',
    payload: {
      subscription_id: '6bc28b7e-c0a9-4cbb-9d70-9f708192a3b4',
      amount_cents: 50000,
      currency: 'ZAR',
      frequency: 'monthly',
      category_name: 'Prayer Partner',
      project_name: null,
      started_at: '2026-12-18T10:15:00+00:00',
      next_billing_date: '2027-01-18',
      donor_name: 'Thandi Nkosi',
      manage_url: `${SITE_URL}/member/giving`,
    },
  },
  {
    templateKey: 'recurring_payment_failed',
    recipientEmail: 'thandi@example.test',
    recipientName: 'Thandi Nkosi',
    payload: {
      subscription_id: '6bc28b7e-c0a9-4cbb-9d70-9f708192a3b4',
      donation_id: '7cd39c8f-d1ba-4dcc-8e81-a08192a3b4c5',
      amount_cents: 50000,
      currency: 'ZAR',
      frequency: 'monthly',
      category_name: 'Prayer Partner',
      failure_count: 1,
      donor_name: 'Thandi Nkosi',
      give_url: `${SITE_URL}/give`,
      manage_url: `${SITE_URL}/member/giving`,
    },
  },
  {
    templateKey: 'subscription_cancelled',
    recipientEmail: 'thandi@example.test',
    recipientName: 'Thandi Nkosi',
    payload: {
      subscription_id: '6bc28b7e-c0a9-4cbb-9d70-9f708192a3b4',
      amount_cents: 50000,
      currency: 'ZAR',
      frequency: 'monthly',
      category_name: 'Prayer Partner',
      cancelled_at: '2026-12-18T11:00:00+00:00',
      cancelled_by: 'member',
      donor_name: 'Thandi Nkosi',
    },
  },
  {
    templateKey: 'refund_processed',
    recipientEmail: 'thandi@example.test',
    recipientName: 'Thandi Nkosi',
    payload: {
      donation_id: '5ab17a6d-bf98-4baa-8c6f-8e6f708192a3',
      receipt_number: 'JRTV-2026-000012',
      refund_amount_cents: 10000,
      refunded_amount_cents: 10000,
      amount_cents: 25000,
      currency: 'ZAR',
      fully_refunded: false,
      donor_name: 'Thandi Nkosi',
    },
  },
];
