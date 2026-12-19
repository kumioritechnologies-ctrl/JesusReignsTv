import { useEffect, useId, useState, type ChangeEvent } from 'react';
import { useForm, useWatch } from 'react-hook-form';
import { zodResolver } from '@hookform/resolvers/zod';
import { Link } from 'react-router-dom';
import { ImagePlus, X } from 'lucide-react';
import { Button, ButtonLink, CheckboxField, FormMessage, Honeypot, TextAreaField, TextField } from '@/components/ui';
import { useAuth } from '@/lib/auth';
import { useCaptcha } from '@/lib/captcha';
import { errorMessage } from '@/lib/utils';
import { errorCode, submissionErrorMessage } from '../lib/errors';
import { NAME_DISPLAY_LABELS, NAME_DISPLAY_OPTIONS, type NameDisplay } from '../lib/labels';
import { testimonySchema, toTestimonyInsert, validateTestimonyImage, type TestimonyValues } from '../lib/schemas';
import { VIDEO_LINK_HELP } from '../lib/videoLink';
import { useSubmitTestimony } from '../queries';
import { FieldGroup, SuccessPanel } from './bits';

const EMPTY: TestimonyValues = {
  submitter_name: '',
  email: '',
  title: '',
  body: '',
  video_url: '',
  consent_to_publish: false,
  name_display: 'first_name_only',
  website: '',
};

interface Sent {
  consent: boolean;
  nameDisplay: NameDisplay;
  emailed: boolean;
}

/** Shows how the name will appear publicly for each preference. */
function displayPreview(name: string, pref: NameDisplay) {
  const trimmed = name.trim();
  if (pref === 'anonymous') return 'Anonymous';
  if (!trimmed) return pref === 'full_name' ? 'your full name' : 'your first name';
  return pref === 'first_name_only' ? trimmed.split(/\s+/)[0] : trimmed;
}

export function TestimonyForm() {
  const { user, profile } = useAuth();
  const submit = useSubmitTestimony();
  const captcha = useCaptcha({ skip: !!user });
  const [sent, setSent] = useState<Sent | null>(null);
  /** The chosen photo and its local preview URL (an object URL, freed when replaced or on unmount). */
  const [picked, setPicked] = useState<{ file: File; preview: string } | null>(null);
  const [imageError, setImageError] = useState<string | null>(null);
  /** Changing the key remounts the file input, which clears its selection. */
  const [fileInputKey, setFileInputKey] = useState(0);
  const radioName = useId();
  const accountEmail = user?.email ?? null;

  const {
    register,
    handleSubmit,
    reset,
    setValue,
    getValues,
    control,
    formState: { errors, isSubmitting, dirtyFields },
  } = useForm({ resolver: zodResolver(testimonySchema), defaultValues: EMPTY });

  useEffect(() => {
    if (!profile && !accountEmail) return;
    const fullName = [profile?.first_name, profile?.last_name].filter(Boolean).join(' ').trim();
    if (fullName && !dirtyFields.submitter_name && !getValues('submitter_name')) setValue('submitter_name', fullName);
    const email = profile?.email ?? accountEmail;
    if (email && !dirtyFields.email && !getValues('email')) setValue('email', email);
  }, [profile, accountEmail, setValue, getValues, dirtyFields.submitter_name, dirtyFields.email, sent]);

  useEffect(() => {
    if (!picked) return;
    const url = picked.preview;
    return () => URL.revokeObjectURL(url);
  }, [picked]);

  const name = useWatch({ control, name: 'submitter_name' });
  const consent = useWatch({ control, name: 'consent_to_publish' });

  function onPickImage(e: ChangeEvent<HTMLInputElement>) {
    const file = e.target.files?.[0] ?? null;
    if (!file) return;
    const problem = validateTestimonyImage(file);
    if (problem) {
      // The file is rejected, not kept: the testimony can still be sent without a photo.
      setImageError(`That file was not added. ${problem}, or send your testimony without one.`);
      setPicked(null);
      setFileInputKey((k) => k + 1);
      return;
    }
    setImageError(null);
    setPicked({ file, preview: URL.createObjectURL(file) });
  }

  function clearImage() {
    setPicked(null);
    setImageError(null);
    setFileInputKey((k) => k + 1);
  }

  const onSubmit = handleSubmit(async (values) => {
    const result: Sent = { consent: values.consent_to_publish, nameDisplay: values.name_display, emailed: !!(values.email || accountEmail) };
    if (values.website) {
      setSent(result);
      return;
    }
    const check = captcha.take();
    if (!check.ok) return;
    try {
      // Only a photo that passed validation is ever held in `picked`; a rejected file never is.
      const { image_path: _ignored, ...row } = toTestimonyInsert(values, null);
      await submit.mutateAsync({ row, image: user ? (picked?.file ?? null) : null, userId: user?.id ?? null, captchaToken: check.token });
      setSent(result);
      reset(EMPTY);
      clearImage();
    } catch {
      // shown below from submit.error
    } finally {
      captcha.reset();
    }
  });

  if (sent) {
    return (
      <SuccessPanel
        title="Thank you — your testimony has been received"
        actions={
          <>
            {user ? (
              <ButtonLink to="/member/testimonies" variant="primary">
                See my testimonies
              </ButtonLink>
            ) : (
              <ButtonLink to="/testimonies" variant="primary">
                Read other testimonies
              </ButtonLink>
            )}
            <Button
              variant="outline"
              onClick={() => {
                submit.reset();
                setSent(null);
              }}
            >
              Share another testimony
            </Button>
          </>
        }
      >
        <p>Our team will read it and review it before anything is published.</p>
        {sent.consent ? (
          <p>
            If it is approved, it will appear on the testimonies page under the name{' '}
            <strong>{sent.nameDisplay === 'anonymous' ? 'Anonymous' : sent.nameDisplay === 'full_name' ? 'your full name' : 'your first name'}</strong>.
          </p>
        ) : (
          <p>You chose not to have it published, so only the ministry team will read it.</p>
        )}
        {sent.emailed && <p>A confirmation is on its way to your email.</p>}
        {user && <p>You can follow its review status in your account.</p>}
      </SuccessPanel>
    );
  }

  const busy = isSubmitting || submit.isPending;
  const uploadFailed = errorCode(submit.error) === 'upload';

  return (
    <form onSubmit={onSubmit} noValidate className="relative flex flex-col gap-10">
      {!user && (
        <FormMessage tone="info">
          You can share your testimony without an account. To include a photo,{' '}
          <Link to="/login?next=/testimonies/share" className="font-semibold underline underline-offset-4">
            sign in
          </Link>{' '}
          or{' '}
          <Link to="/join" className="font-semibold underline underline-offset-4">
            join for free
          </Link>{' '}
          first — photos need an account so that only you and our team can manage them.
        </FormMessage>
      )}

      <FieldGroup legend="Your testimony">
        <TextField
          label="Title"
          optional
          hint="A few words that sum it up, for example “Healed after surgery”."
          maxLength={200}
          error={errors.title?.message}
          {...register('title')}
        />
        <TextAreaField
          label="Your story"
          hint="Tell us what happened and what God has done. At least 20 characters."
          rows={10}
          maxLength={10000}
          error={errors.body?.message}
          {...register('body')}
        />
      </FieldGroup>

      <FieldGroup legend="Photo and video" hint="Both are optional.">
        {user ? (
          <div className="flex flex-col gap-2">
            <span className="text-sm font-semibold" id={`${radioName}-photo-label`}>
              Photo <span className="font-normal text-mist-600">(optional)</span>
            </span>
            <p className="text-xs text-mist-600" id={`${radioName}-photo-hint`}>
              JPG, PNG or WebP, up to 5 MB. Only add a photo you have the right to share.
            </p>
            {picked ? (
              <div className="flex items-center gap-4 rounded-control border border-ink/15 bg-white p-3">
                <img src={picked.preview} alt="Selected photo preview" className="h-20 w-20 shrink-0 rounded-frame object-cover" />
                <div className="min-w-0 flex-1">
                  <p className="truncate text-sm font-semibold">{picked.file.name}</p>
                  <p className="text-xs text-mist-600">{(picked.file.size / (1024 * 1024)).toFixed(1)} MB</p>
                </div>
                <Button variant="ghost" onClick={clearImage}>
                  <X className="h-4 w-4" aria-hidden="true" />
                  Remove photo
                </Button>
              </div>
            ) : (
              <label className="flex min-h-11 w-fit cursor-pointer items-center gap-2 rounded-control border border-ink/30 bg-white px-4 py-2.5 text-sm font-semibold hover:border-ink/60 focus-within:ring-2 focus-within:ring-gold-700">
                <ImagePlus className="h-4 w-4" aria-hidden="true" />
                Choose a photo
                <input
                  key={fileInputKey}
                  type="file"
                  accept="image/jpeg,image/png,image/webp"
                  className="sr-only"
                  aria-describedby={`${radioName}-photo-hint${imageError ? ` ${radioName}-photo-error` : ''}`}
                  aria-invalid={imageError ? true : undefined}
                  onChange={onPickImage}
                />
              </label>
            )}
            {imageError && (
              <p id={`${radioName}-photo-error`} role="alert" className="text-sm font-medium text-danger">
                {imageError}
              </p>
            )}
          </div>
        ) : (
          <p className="text-sm text-mist-600">
            <span className="font-semibold text-ink">Photo:</span> available when you are signed in (see the note at the top of this form).
          </p>
        )}
        <TextField
          label="Video link"
          optional
          type="url"
          inputMode="url"
          placeholder="https://"
          hint={VIDEO_LINK_HELP}
          error={errors.video_url?.message}
          {...register('video_url')}
        />
      </FieldGroup>

      <FieldGroup legend="About you">
        <div className="grid gap-5 sm:grid-cols-2">
          <TextField label="Your name" autoComplete="name" maxLength={150} error={errors.submitter_name?.message} {...register('submitter_name')} />
          <TextField
            label="Email address"
            optional
            type="email"
            inputMode="email"
            autoComplete="email"
            hint="So we can confirm we received it. Never published."
            error={errors.email?.message}
            {...register('email')}
          />
        </div>
      </FieldGroup>

      <FieldGroup legend="Publishing and privacy">
        <CheckboxField
          label={
            <>
              <span className="font-semibold">You may publish my testimony on this website after review.</span>{' '}
              <span className="text-mist-600">If you leave this unticked, only the ministry team will read it.</span>
            </>
          }
          {...register('consent_to_publish')}
        />
        <fieldset aria-describedby={consent ? undefined : `${radioName}-display-note`}>
          <legend className="text-sm font-semibold">If published, show my name as</legend>
          {!consent && (
            <p id={`${radioName}-display-note`} className="mt-1 text-xs text-mist-600">
              Only used if you allow publishing above.
            </p>
          )}
          <div className="mt-3 flex flex-col gap-2">
            {NAME_DISPLAY_OPTIONS.map((opt) => (
              <label key={opt} className="flex min-h-11 cursor-pointer items-center gap-3 text-sm">
                <input type="radio" value={opt} className="h-5 w-5 shrink-0 accent-ink" {...register('name_display')} />
                <span>
                  {NAME_DISPLAY_LABELS[opt]}{' '}
                  <span className="text-mist-600">— shown as “{displayPreview(name ?? '', opt)}”</span>
                </span>
              </label>
            ))}
          </div>
        </fieldset>
        <p className="text-sm text-mist-600">
          Your email address is never published. Read how we handle your information in our{' '}
          <Link to="/privacy" className="font-semibold text-ink underline underline-offset-4">
            privacy policy
          </Link>
          .
        </p>
      </FieldGroup>

      <Honeypot {...register('website')} />

      {captcha.widget}

      {submit.isError && (
        <FormMessage tone="error">
          {uploadFailed ? errorMessage(submit.error) : submissionErrorMessage(submit.error, 'testimony')}
        </FormMessage>
      )}

      <div className="flex flex-col gap-3">
        <Button type="submit" variant="primary" size="lg" loading={busy} className="w-full sm:w-fit">
          {busy ? 'Sending…' : 'Send my testimony for review'}
        </Button>
        <p className="text-sm text-mist-600">Nothing is published until our team has reviewed it.</p>
      </div>
    </form>
  );
}
