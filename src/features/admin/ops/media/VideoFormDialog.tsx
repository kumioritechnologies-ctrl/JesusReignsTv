import { useEffect, useMemo, useState } from 'react';
import { useForm, useWatch } from 'react-hook-form';
import { zodResolver } from '@hookform/resolvers/zod';
import { z } from 'zod';
import { Button, CheckboxField, Dialog, FormMessage, SelectField, TextAreaField, TextField, useToast } from '@/components/ui';
import { parseYouTubeId, youTubeThumbnail, youTubeWatchUrl } from '@/lib/youtube';
import { slugify } from '@/lib/utils';
import { dbErrorMessage } from '../shared/data';
import { ImageField, PanelHeading, FormErrorMessage } from '../shared/components';
import { isValidSlug } from '../shared/logic';
import { findVideoByYouTubeId, freeSlug, useSaveVideo, type VideoCategory, type VideoInsert, type VideoListRow } from './queries';

const httpsOrEmpty = (msg: string) => z.string().trim().max(2048).refine((v) => v === '' || /^https:\/\/\S+$/i.test(v), msg);

const schema = z
  .object({
    youtube_url: z
      .string()
      .trim()
      .max(2048)
      .refine((v) => v === '' || parseYouTubeId(v) !== null, 'This is not a YouTube link. Paste the address of a YouTube video, for example https://www.youtube.com/watch?v=… or https://youtu.be/…'),
    title: z.string().trim().min(1, 'Enter a title.').max(200, 'Keep the title under 200 characters.'),
    slug: z
      .string()
      .trim()
      .max(120, 'Keep the web address under 120 characters.')
      .refine((v) => v === '' || isValidSlug(v), 'Use lower-case letters, numbers and single hyphens only.'),
    summary: z.string().trim().max(500, 'Keep the short description under 500 characters.'),
    description: z.string().trim().max(20000, 'The description is too long (20 000 characters at most).'),
    category_id: z.string(),
    speaker: z.string().trim().max(150, 'Keep the speaker name under 150 characters.'),
    recorded_on: z.string().refine((v) => v === '' || /^\d{4}-\d{2}-\d{2}$/.test(v), 'Enter a valid date.'),
    is_published: z.boolean(),
    schedule: z.boolean(),
    published_at_local: z.string(),
    is_featured: z.boolean(),
    thumbnail_url: httpsOrEmpty('The image address must start with https://.'),
  })
  .superRefine((v, ctx) => {
    if (v.is_published && v.youtube_url === '') {
      ctx.addIssue({ code: 'custom', path: ['youtube_url'], message: 'Add the YouTube link before publishing. You can save a draft without one.' });
    }
    if (v.is_published && v.schedule) {
      const t = new Date(v.published_at_local).getTime();
      if (!v.published_at_local || Number.isNaN(t)) ctx.addIssue({ code: 'custom', path: ['published_at_local'], message: 'Choose when the video should go live.' });
    }
  });

type FormValues = z.infer<typeof schema>;

function toLocalInput(iso: string | null) {
  if (!iso) return '';
  const d = new Date(iso);
  const pad = (n: number) => String(n).padStart(2, '0');
  return `${d.getFullYear()}-${pad(d.getMonth() + 1)}-${pad(d.getDate())}T${pad(d.getHours())}:${pad(d.getMinutes())}`;
}

function defaults(video: VideoListRow | null): FormValues {
  const scheduled = isFuture(video?.published_at ?? null);
  return {
    youtube_url: video?.youtube_url ?? (video?.youtube_video_id ? youTubeWatchUrl(video.youtube_video_id) : ''),
    title: video?.title ?? '',
    slug: video?.slug ?? '',
    summary: video?.summary ?? '',
    description: video?.description ?? '',
    category_id: video?.category_id ?? '',
    speaker: video?.speaker ?? '',
    recorded_on: video?.recorded_on ?? '',
    is_published: video?.is_published ?? false,
    schedule: scheduled,
    published_at_local: scheduled ? toLocalInput(video!.published_at) : '',
    is_featured: video?.is_featured ?? false,
    thumbnail_url: video?.thumbnail_url ?? '',
  };
}

function isFuture(iso: string | null) {
  return !!iso && new Date(iso).getTime() > Date.now();
}

interface Props {
  open: boolean;
  /** null = add a new video. */
  video: VideoListRow | null;
  categories: VideoCategory[];
  onClose: () => void;
  onDelete?: (video: VideoListRow) => void;
}

/** Mounted fresh each time it opens, so the form always starts from the chosen video. */
export function VideoFormDialog(props: Props) {
  return props.open ? <VideoForm key={props.video?.id ?? 'new'} {...props} /> : null;
}

function VideoForm({ open, video, categories, onClose, onDelete }: Props) {
  const toast = useToast();
  const save = useSaveVideo();
  const [formError, setFormError] = useState<string | null>(null);
  // The address follows the title until someone edits it by hand (or the video already has one).
  const [slugTouched, setSlugTouched] = useState(!!video);

  const form = useForm<FormValues>({ resolver: zodResolver(schema), defaultValues: defaults(video) });
  const { register, handleSubmit, setValue, setError, formState } = form;
  const { errors, isSubmitting } = formState;

  const [youtubeUrl, title, isPublished, schedule, thumbnailUrl, slugValue] = useWatch({
    control: form.control,
    name: ['youtube_url', 'title', 'is_published', 'schedule', 'thumbnail_url', 'slug'],
  });
  const youtubeId = useMemo(() => parseYouTubeId(youtubeUrl), [youtubeUrl]);

  useEffect(() => {
    if (!slugTouched) setValue('slug', slugify(title ?? ''), { shouldValidate: false });
  }, [title, slugTouched, setValue]);

  const onSubmit = handleSubmit(async (v) => {
    setFormError(null);
    try {
      const id = parseYouTubeId(v.youtube_url);
      if (id) {
        const other = await findVideoByYouTubeId(id, video?.id);
        if (other) {
          setError('youtube_url', { message: `This YouTube video is already in the library as “${other.title}”. Edit that entry instead.` });
          return;
        }
      }
      const base = v.slug || slugify(v.title) || 'video';
      // A hand-typed address is kept exactly (a clash is reported); an automatic one gets a free suffix.
      const slug = slugTouched && v.slug ? v.slug : await freeSlug('videos', base, video?.id);

      let publishedAt: string | null = video?.published_at ?? null;
      if (v.is_published) {
        if (v.schedule) publishedAt = new Date(v.published_at_local).toISOString();
        else if (!publishedAt || isFuture(publishedAt)) publishedAt = null; // database stamps now()
      }

      const values: VideoInsert = {
        title: v.title,
        slug,
        youtube_url: id ? youTubeWatchUrl(id) : null,
        youtube_video_id: id,
        summary: v.summary || null,
        description: v.description || null,
        category_id: v.category_id || null,
        speaker: v.speaker || null,
        recorded_on: v.recorded_on || null,
        is_published: v.is_published,
        published_at: publishedAt,
        is_featured: v.is_featured,
        thumbnail_url: v.thumbnail_url || null,
        // A real link replaces seeded placeholder content.
        ...(id && video?.is_placeholder ? { is_placeholder: false } : {}),
      };
      await save.mutateAsync({ id: video?.id, values });
      toast.success(video ? 'Video updated.' : v.is_published ? 'Video added and published.' : 'Video saved as a draft.');
      onClose();
    } catch (err) {
      const code = (err as { code?: string }).code;
      if (code === '23505') {
        setError('slug', { message: 'Another video already uses this web address. Change it slightly.' });
        setSlugTouched(true);
        return;
      }
      setFormError(dbErrorMessage(err));
    }
  });

  const busy = isSubmitting || save.isPending;

  return (
    <Dialog
      open={open}
      onClose={busy ? () => undefined : onClose}
      title={video ? 'Edit video' : 'Add a video'}
      size="lg"
      footer={
        <>
          {video && onDelete && (
            <Button variant="ghost" className="mr-auto text-danger" onClick={() => onDelete(video)} disabled={busy}>
              Delete video
            </Button>
          )}
          <Button variant="ghost" onClick={onClose} disabled={busy}>
            Cancel
          </Button>
          <Button type="submit" form="video-form" loading={busy}>
            {video ? 'Save changes' : isPublished ? 'Add and publish' : 'Save draft'}
          </Button>
        </>
      }
    >
      <form id="video-form" noValidate onSubmit={onSubmit} className="flex flex-col gap-5">
        <FormErrorMessage message={formError} />
        {video?.is_placeholder && (
          <FormMessage tone="info">This is a placeholder entry. Add the real YouTube link and title to replace it.</FormMessage>
        )}

        <TextField
          label="YouTube link"
          hint="Paste the address from YouTube’s Share button. Only YouTube videos can be added."
          type="url"
          inputMode="url"
          placeholder="https://www.youtube.com/watch?v=…"
          error={errors.youtube_url?.message}
          {...register('youtube_url')}
        />
        {youtubeId && <p className="-mt-3 text-xs text-mist-600">Video found: {youtubeId}</p>}

        <TextField label="Title" error={errors.title?.message} maxLength={200} {...register('title')} />
        <TextField
          label="Web address"
          hint={<>The end of the video’s page address: /watch/<strong>{slugValue || 'your-title'}</strong>. Filled in from the title.</>}
          error={errors.slug?.message}
          maxLength={120}
          {...register('slug', { onChange: () => setSlugTouched(true) })}
        />
        <TextAreaField label="Short description" optional hint="One or two sentences for video cards." rows={2} maxLength={500} error={errors.summary?.message} {...register('summary')} />
        <TextAreaField label="Description" optional rows={5} error={errors.description?.message} {...register('description')} />

        <div className="grid gap-5 sm:grid-cols-2">
          <SelectField label="Category" optional error={errors.category_id?.message} {...register('category_id')}>
            <option value="">No category</option>
            {categories.map((c) => (
              <option key={c.id} value={c.id}>
                {c.name}
                {c.is_active ? '' : ' (hidden)'}
              </option>
            ))}
          </SelectField>
          <TextField label="Speaker" optional maxLength={150} error={errors.speaker?.message} {...register('speaker')} />
          <TextField label="Message date" optional hint="When the message was preached or recorded." type="date" error={errors.recorded_on?.message} {...register('recorded_on')} />
        </div>

        <PanelHeading>Thumbnail</PanelHeading>
        <ImageField
          label="Custom thumbnail"
          hint="Optional. Without one, the thumbnail from YouTube is used (shown here)."
          folder="video-thumbnails"
          value={thumbnailUrl}
          fallbackPreview={youtubeId ? youTubeThumbnail(youtubeId) : null}
          error={errors.thumbnail_url?.message}
          onChange={(url) => setValue('thumbnail_url', url, { shouldValidate: true, shouldDirty: true })}
          disabled={busy}
        />

        <PanelHeading>Visibility</PanelHeading>
        <CheckboxField label="Published — visible on the website" {...register('is_published')} />
        {isPublished && (
          <div className="flex flex-col gap-3 pl-8">
            <CheckboxField label="Schedule for later instead of publishing now" {...register('schedule')} />
            {schedule && (
              <TextField label="Go live at" hint="Your local time." type="datetime-local" error={errors.published_at_local?.message} {...register('published_at_local')} />
            )}
          </div>
        )}
        <CheckboxField
          label={
            <>
              Featured — show this video in the homepage and Watch page feature spots
              <span className="block text-xs text-mist-600">Featured videos appear only while they are published.</span>
            </>
          }
          {...register('is_featured')}
        />
      </form>
    </Dialog>
  );
}
