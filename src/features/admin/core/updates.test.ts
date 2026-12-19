import { describe, expect, it } from 'vitest';
import { audienceSummary, deliverySummary, inProgress, normaliseAudiences, peopleLabel, sendProblem, updateSchema } from './updates';

const valid = { subject: 'A word of thanks', body: 'Thank you for standing with us.', audiences: ['newsletter'] };

describe('updateSchema', () => {
  it('accepts a normal update and trims it', () => {
    const v = updateSchema.parse({ ...valid, subject: '  A word of thanks  ', body: '\nThank you for standing with us.\n' });
    expect(v.subject).toBe('A word of thanks');
    expect(v.body).toBe('Thank you for standing with us.');
  });

  it('keeps markup as plain text rather than rejecting it (it is escaped when the email is built)', () => {
    expect(updateSchema.safeParse({ ...valid, body: '<script>alert(1)</script> and more' }).success).toBe(true);
  });

  it.each([
    ['a short subject', { subject: 'Hi' }],
    ['a long subject', { subject: 'x'.repeat(151) }],
    ['a subject with a line break', { subject: 'Line one\nBcc: someone@example.test' }],
    ['a short message', { body: 'Too short' }],
    ['a very long message', { body: 'x'.repeat(10_001) }],
    ['no audience', { audiences: [] }],
    ['an unknown audience', { audiences: ['everyone'] }],
  ])('rejects %s', (_name, over) => {
    expect(updateSchema.safeParse({ ...valid, ...over }).success).toBe(false);
  });
});

describe('audiences', () => {
  it('orders, de-duplicates and drops unknown values', () => {
    expect(normaliseAudiences(['partners', 'newsletter', 'partners', 'all'])).toEqual(['newsletter', 'partners']);
    expect(normaliseAudiences(null)).toEqual([]);
  });

  it('summarises for the history table', () => {
    expect(audienceSummary(['partners', 'newsletter'])).toBe('Newsletter, Partners');
    expect(audienceSummary([])).toBe('Unknown');
  });
});

describe('peopleLabel', () => {
  it('handles one and many', () => {
    expect(peopleLabel(1)).toBe('1 person');
    expect(peopleLabel(0)).toBe('0 people');
    expect(peopleLabel(1204)).toBe('1,204 people');
  });
});

describe('sendProblem', () => {
  it('recognises the server responses', () => {
    expect(sendProblem({ code: 'P0001', hint: 'recipient_count_changed' })).toBe('count_changed');
    expect(sendProblem({ code: 'P0001', hint: 'no_recipients' })).toBe('no_recipients');
    expect(sendProblem({ code: '42501' })).toBe('not_allowed');
    expect(sendProblem({ code: '22023' })).toBe('invalid');
    expect(sendProblem({ code: 'P0001' })).toBe('other');
    expect(sendProblem(new Error('Failed to fetch'))).toBe('other');
    expect(sendProblem(null)).toBe('other');
  });
});

describe('delivery', () => {
  const none = { waiting: 0, sent: 0, failed: 0, not_sent: 0 };

  it('describes progress', () => {
    expect(deliverySummary('queueing', 1206, 500, { ...none, waiting: 480, sent: 20 })).toBe('706 still to queue, 20 sent, 480 waiting');
    expect(deliverySummary('queued', 6, 6, { ...none, sent: 4, failed: 1, not_sent: 1 })).toBe('4 sent, 1 failed, 1 not sent');
    expect(deliverySummary('queued', 6, 6, undefined)).toBe('Queued');
    expect(deliverySummary('queued', 6, 6, none)).toBe('Queued');
  });

  it('knows when to keep refreshing', () => {
    expect(inProgress('queueing', undefined)).toBe(true);
    expect(inProgress('queued', { ...none, waiting: 2 })).toBe(true);
    expect(inProgress('queued', { ...none, sent: 6 })).toBe(false);
    expect(inProgress('queued', undefined)).toBe(false);
  });
});
