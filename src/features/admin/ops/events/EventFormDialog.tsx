import { useEffect, useMemo, useState } from 'react';
import { useForm, useWatch } from 'react-hook-form';
import { zodResolver } from '@hookform/resolvers/zod';
import { z } from 'zod';
import { Button, CheckboxField, Dialog, FormMessage, SelectField, TextAreaField, TextField, useToast } from '@/components/ui';
import { Constants } from '@/integrations/supabase/types';
import { formatDate, slugify } from '@/lib/utils';
import { dbErrorMessage, freeSlugIn } from '../shared/data';
import { ImageField, PanelHeading, FormErrorMessage } from '../shared/components';
import { humanize, isValidSlug, isValidTimeZone, utcToZoned, zonedToUtcIso } from '../shared/logic';
import { useSaveEvent, type EventInsert, type EventRow, type EventStatus, type EventType } from './queries';

export const DEFAULT_TIMEZONE = 'Africa/Johannesburg';

const httpsOrEmpty = z
  .string()
  .trim()
  .max(2048)
  .refine((v) => v === '' || /^https:\/\/\S+$/i.test(v), 'Enter a full address starting with https://.');

const schema = z
  .object({
    title: z.string().trim().min(1, 'Enter a title.').max(200, 'Keep the title under 200 characters.'),
    slug: z
      .string()
      .trim()
      .max(120)
      .refine((v) => v === '' || isValidSlug(v), 'Use lower-case letters, numbers and single hyphens only.'),
    event_type: z.enum(Constants.public.Enums.event_type),
    status: z.enum(Constants.public.Enums.event_status),
    start_date: z.string().regex(/^\d{4}-\d{2}-\d{2}$/, 'Choose the date.'),
    start_time: z.string().regex(/^\d{2}:\d{2}$/, 'Choose the start time.'),
    end_date: z.string(),
    end_time: z.string(),
    timezone: z.string().refine(isValidTimeZone, 'Choose a time zone from the list.'),
    is_online: z.boolean(),
    online_url: httpsOrEmpty,
    venue_name: z.string().trim().max(200, 'Keep the venue name under 200 characters.'),
    address: z.string().trim().max(500, 'Keep the address under 500 characters.'),
    city: z.string().trim().max(100),
    country: z.string().trim().max(100),
    summary: z.string().trim().max(500, 'Keep the short description under 500 characters.'),
    description: z.string().trim().max(20000, 'The description is too long.'),
    poster_url: httpsOrEmpty,
    registration_url: httpsOrEmpty,
    registration_enabled: z.boolean(),
    capacity: z.string().trim().refine((v) => v === '' || (/^\d+$/.test(v) && Number(v) > 0 && Number(v) <= 1_000_000), 'Enter a whole number above 0, or leave empty for no limit.'),
    contact_name: z.string().trim().max(150),
    contact_email: z.string().trim().max(320).refine((v) => v === '' || z.email().safeParse(v).success, 'Enter a valid email address.'),
    contact_phone: z
      .string()
      .trim()
      .refine((v) => v === '' || /^\+?[0-9][0-9 ().-]{4,30}$/.test(v), 'Enter a phone number with digits, spaces or + ( ) - only.'),
    is_featured: z.boolean(),
  })
  .superRefine((v, ctx) => {
    if (v.end_time && !/^\d{2}:\d{2}$/.test(v.end_time)) ctx.addIssue({ code: 'custom', path: ['end_time'], message: 'Choose a valid end time.' });
    if (v.end_date && !v.end_time) ctx.addIssue({ code: 'custom', path: ['end_time'], message: 'Add the end time, or clear the end date.' });
    const start = zonedToUtcIso(v.start_date, v.start_time, v.timezone);
    if (!start) ctx.addIssue({ code: 'custom', path: ['start_date'], message: 'This date does not exist. Check the day and month.' });
    if (v.end_time && start) {
      const end = zonedToUtcIso(v.end_date || v.start_date, v.end_time, v.timezone);
      if (!end) ctx.addIssue({ code: 'custom', path: ['end_date'], message: 'This end date does not exist.' });
      else if (end < start) ctx.addIssue({ code: 'custom', path: ['end_time'], message: 'The event must end after it starts. For an event that runs past midnight, set the end date.' });
    }
    if (v.is_online && !v.online_url && !v.registration_url) {
      ctx.addIssue({ code: 'custom', path: ['online_url'], message: 'Add the link where people can join online.' });
    }
    if (!v.is_online && !v.venue_name && !v.address && !v.city) {
      ctx.addIssue({ code: 'custom', path: ['venue_name'], message: 'Add where the event takes place (venue, address or city), or mark it as online.' });
    }
    if (v.status !== 'draft' && v.status !== 'cancelled' && !v.description && !v.summary) {
      ctx.addIssue({ code: 'custom', path: ['summary'], message: 'Add a short description before publishing.' });
    }
  });

export type EventFormValues = z.infer<typeof schema>;

function defaults(e: Partial<EventRow> | null): EventFormValues {
  const tz = e?.timezone && isValidTimeZone(e.timezone) ? e.timezone : DEFAULT_TIMEZONE;
  const start = e?.starts_at ? utcToZoned(e.starts_at, tz) : { date: '', time: '' };
  const end = e?.ends_at ? utcToZoned(e.ends_at, tz) : { date: '', time: '' };
  return {
    title: e?.title ?? '',
    slug: e?.slug ?? '',
    event_type: e?.event_type ?? 'service',
    status: e?.status ?? 'draft',
    start_date: start.date,
    start_time: start.time,
    end_date: end.date && end.date !== start.date ? end.date : '',
    end_time: end.time,
    timezone: tz,
    is_online: e?.is_online ?? false,
    online_url: e?.online_url ?? '',
    venue_name: e?.venue_name ?? '',
    address: e?.address ?? '',
    city: e?.city ?? '',
    country: e?.country ?? '',
    summary: e?.summary ?? '',
    description: e?.description ?? '',
    poster_url: e?.poster_url ?? '',
    registration_url: e?.registration_url ?? '',
    registration_enabled: e?.registration_enabled ?? false,
    capacity: e?.capacity ? String(e.capacity) : '',
    contact_name: e?.contact_name ?? '',
    contact_email: e?.contact_email ?? '',
    contact_phone: e?.contact_phone ?? '',
    is_featured: e?.is_featured ?? false,
  };
}

function timeZoneOptions(current: string) {
  let zones: string[];
  try {
    zones = Intl.supportedValuesOf('timeZone');
  } catch {
    zones = [];
  }
  const common = [DEFAULT_TIMEZONE, 'UTC', 'Europe/London', 'America/New_York', 'Africa/Lagos', 'Africa/Nairobi', 'Australia/Sydney'];
  return Array.from(new Set([current, ...common, ...zones])).filter(isValidTimeZone);
}

interface Props {
  open: boolean;
  /** Existing event to edit, or a template (from Duplicate) without an id, or null for a blank form. */
  event: (Partial<EventRow> & { id?: string }) | null;
  onClose: () => void;
  onSaved?: (event: EventRow) => void;
}

export function EventFormDialog(props: Props) {
  return props.open ? <EventForm key={props.event?.id ?? props.event?.title ?? 'new'} {...props} /> : null;
}

function EventForm({ open, event, onClose, onSaved }: Props) {
  const toast = useToast();
  const save = useSaveEvent();
  const editing = !!event?.id;
  const [formError, setFormError] = useState<string | null>(null);
  const [slugTouched, setSlugTouched] = useState(editing);
  const form = useForm<EventFormValues>({ resolver: zodResolver(schema), defaultValues: defaults(event) });
  const { register, handleSubmit, setValue, setError, formState } = form;
  const { errors } = formState;
  const [title, isOnline, registrationEnabled, posterUrl, tz, startDate, startTime, slugValue] = useWatch({
    control: form.control,
    name: ['title', 'is_online', 'registration_enabled', 'poster_url', 'timezone', 'start_date', 'start_time', 'slug'],
  });
  const zones = useMemo(() => timeZoneOptions(event?.timezone ?? DEFAULT_TIMEZONE), [event?.timezone]);

  useEffect(() => {
    if (!slugTouched) setValue('slug', slugify(title ?? ''));
  }, [title, slugTouched, setValue]);

  const startIso = startDate && startTime ? zonedToUtcIso(startDate, startTime, tz) : null;
  const localZone = Intl.DateTimeFormat().resolvedOptions().timeZone;

  const onSubmit = handleSubmit(async (v) => {
    setFormError(null);
    try {
      const starts_at = zonedToUtcIso(v.start_date, v.start_time, v.timezone)!;
      const ends_at = v.end_time ? zonedToUtcIso(v.end_date || v.start_date, v.end_time, v.timezone) : null;
      const slug = slugTouched && v.slug ? v.slug : await freeSlugIn('events', v.slug || slugify(v.title) || 'event', event?.id);
      const values: EventInsert = {
        title: v.title,
        slug,
        event_type: v.event_type as EventType,
        status: v.status as EventStatus,
        starts_at,
        ends_at,
        timezone: v.timezone,
        is_online: v.is_online,
        online_url: v.online_url || null,
        venue_name: v.venue_name || null,
        address: v.address || null,
        city: v.city || null,
        country: v.country || null,
        summary: v.summary || null,
        description: v.description || null,
        poster_url: v.poster_url || null,
        registration_url: v.registration_url || null,
        registration_enabled: v.registration_enabled,
        capacity: v.capacity ? Number(v.capacity) : null,
        contact_name: v.contact_name || null,
        contact_email: v.contact_email || null,
        contact_phone: v.contact_phone || null,
        is_featured: v.is_featured,
        // Saving real details over a seeded placeholder makes it a real event.
        ...(event?.is_placeholder && !v.title.startsWith('[Placeholder]') ? { is_placeholder: false } : {}),
      };
      const saved = await save.mutateAsync({ id: event?.id, values });
      toast.success(editing ? 'Event updated.' : v.status === 'draft' ? 'Event saved as a draft.' : 'Event created and visible on the website.');
      onSaved?.(saved);
      onClose();
    } catch (err) {
      if ((err as { code?: string }).code === '23505') {
        setSlugTouched(true);
        setError('slug', { message: 'Another event already uses this web address. Change it slightly.' });
        return;
      }
      setFormError(dbErrorMessage(err));
    }
  });

  const busy = formState.isSubmitting || save.isPending;

  return (
    <Dialog
      open={open}
      onClose={busy ? () => undefined : onClose}
      title={editing ? 'Edit event' : event ? 'Duplicate event' : 'Create an event'}
      size="lg"
      footer={
        <>
          <Button variant="ghost" onClick={onClose} disabled={busy}>
            Cancel
          </Button>
          <Button type="submit" form="event-form" loading={busy}>
            {editing ? 'Save changes' : 'Create event'}
          </Button>
        </>
      }
    >
      <form id="event-form" noValidate onSubmit={onSubmit} className="flex flex-col gap-5">
        <FormErrorMessage message={formError} />
        {event && !editing && <FormMessage tone="info">This is a copy. Check the date and details, then create it. It starts as a draft.</FormMessage>}
        {event?.is_placeholder && <FormMessage tone="info">This is a placeholder event. Replace the [Placeholder] text with confirmed details.</FormMessage>}
        {editing && (event?.status === 'published' || event?.status === 'postponed') && (
          <FormMessage tone="info">
            People who registered are emailed automatically when you save a change to the date, time or venue, or when the event is postponed or
            cancelled. Other edits do not send an email.
          </FormMessage>
        )}

        <TextField label="Title" maxLength={200} error={errors.title?.message} {...register('title')} />
        <TextField
          label="Web address"
          hint={<>/events/<strong>{slugValue || 'your-title'}</strong> — filled in from the title.</>}
          maxLength={120}
          error={errors.slug?.message}
          {...register('slug', { onChange: () => setSlugTouched(true) })}
        />
        <div className="grid gap-5 sm:grid-cols-2">
          <SelectField label="Type of event" error={errors.event_type?.message} {...register('event_type')}>
            {Constants.public.Enums.event_type.map((t) => (
              <option key={t} value={t}>
                {humanize(t)}
              </option>
            ))}
          </SelectField>
          <SelectField
            label="Status"
            hint="Everything except Draft is shown on the website; Postponed and Cancelled show a notice."
            error={errors.status?.message}
            {...register('status')}
          >
            {Constants.public.Enums.event_status.map((s) => (
              <option key={s} value={s}>
                {humanize(s)}
              </option>
            ))}
          </SelectField>
        </div>

        <PanelHeading>Date and time</PanelHeading>
        <SelectField label="Time zone" hint="Times below are in this zone. Visitors see them converted where helpful." error={errors.timezone?.message} {...register('timezone')}>
          {zones.map((z) => (
            <option key={z} value={z}>
              {z.replace(/_/g, ' ')}
            </option>
          ))}
        </SelectField>
        <div className="grid gap-5 sm:grid-cols-2">
          <TextField label="Date" type="date" error={errors.start_date?.message} {...register('start_date')} />
          <TextField label="Start time" type="time" error={errors.start_time?.message} {...register('start_time')} />
          <TextField label="End time" optional type="time" error={errors.end_time?.message} {...register('end_time')} />
          <TextField label="End date" optional hint="Only if the event ends on a later day." type="date" error={errors.end_date?.message} {...register('end_date')} />
        </div>
        {startIso && tz !== localZone && (
          <p className="text-xs text-mist-600" aria-live="polite">
            Starts {formatDate(startIso, { weekday: 'short', day: 'numeric', month: 'short', hour: '2-digit', minute: '2-digit' })} in your time zone ({localZone.replace(/_/g, ' ')}).
          </p>
        )}

        <PanelHeading>Location</PanelHeading>
        <CheckboxField label="This is an online event" {...register('is_online')} />
        {isOnline && <TextField label="Online link" hint="Where people join, for example a YouTube live or Zoom link." type="url" placeholder="https://" error={errors.online_url?.message} {...register('online_url')} />}
        <div className="grid gap-5 sm:grid-cols-2">
          <TextField label="Venue" optional={isOnline} maxLength={200} error={errors.venue_name?.message} {...register('venue_name')} />
          <TextField label="Street address" optional maxLength={500} error={errors.address?.message} {...register('address')} />
          <TextField label="City" optional maxLength={100} {...register('city')} />
          <TextField label="Country" optional maxLength={100} {...register('country')} />
        </div>

        <PanelHeading>Description</PanelHeading>
        <TextAreaField label="Short description" hint="Shown on event cards. One or two sentences." rows={2} maxLength={500} error={errors.summary?.message} {...register('summary')} />
        <TextAreaField label="Full description" optional rows={6} error={errors.description?.message} {...register('description')} />

        <PanelHeading>Poster</PanelHeading>
        <ImageField
          label="Poster image"
          hint="Optional. A portrait (4:5) image works best."
          folder="event-posters"
          previewRatio="poster"
          value={posterUrl}
          error={errors.poster_url?.message}
          onChange={(url) => setValue('poster_url', url, { shouldValidate: true, shouldDirty: true })}
          disabled={busy}
        />

        <PanelHeading>Registration</PanelHeading>
        <TextField
          label="Registration link"
          optional
          hint="If people register on another site (for example a ticketing page)."
          type="url"
          placeholder="https://"
          error={errors.registration_url?.message}
          {...register('registration_url')}
        />
        <CheckboxField label="Take registrations on this website" {...register('registration_enabled')} />
        {registrationEnabled && (
          <TextField
            label="Capacity"
            optional
            hint="Total attendees. When full, new registrations join a waiting list. Leave empty for no limit."
            inputMode="numeric"
            error={errors.capacity?.message}
            {...register('capacity')}
          />
        )}

        <PanelHeading>Contact</PanelHeading>
        <div className="grid gap-5 sm:grid-cols-2">
          <TextField label="Contact name" optional maxLength={150} {...register('contact_name')} />
          <TextField label="Contact email" optional type="email" error={errors.contact_email?.message} {...register('contact_email')} />
          <TextField label="Contact phone" optional type="tel" error={errors.contact_phone?.message} {...register('contact_phone')} />
        </div>
        <CheckboxField label="Feature this event on the homepage" {...register('is_featured')} />
      </form>
    </Dialog>
  );
}
