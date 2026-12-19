import { useState } from 'react';
import { useForm, useWatch } from 'react-hook-form';
import { zodResolver } from '@hookform/resolvers/zod';
import { z } from 'zod';
import { AdminPageHeader, DataTable } from '@/components/admin/AdminKit';
import { Badge, Button, CheckboxField, Dialog, FormMessage, SelectField, Seo, TextAreaField, TextField, useToast } from '@/components/ui';
import { SafeConfirmDialog } from './shared/SafeConfirmDialog';
import { useAuth } from '@/lib/auth';
import { formatDate, formatMoney, parseAmountToCents, slugify } from '@/lib/utils';
import { dbErrorMessage, freeSlugIn } from './shared/data';
import { DetailList, FilterChips, FormErrorMessage } from './shared/components';
import { canEditEft, givingSettingsSectionsFor, isValidSlug, type GivingSettingsSection } from './shared/logic';
import { frequencyLabel } from './finance/receipt';
import { usePartnershipCategories, useProjects, type PartnershipCategory, type Project } from './finance/queries';
import {
  useDeleteGivingOption,
  useEftDetails,
  useGivingOptions,
  useSaveCategory,
  useSaveEftDetails,
  useSaveGivingOption,
  useSaveProject,
  type EftDetails,
  type GivingOption,
} from './settings/queries';

const sortOrder = z
  .string()
  .trim()
  .refine((v) => /^-?\d{1,6}$/.test(v), 'Enter a whole number (lower numbers show first).');
const currency = z
  .string()
  .trim()
  .toUpperCase()
  .regex(/^[A-Z]{3}$/, 'Use a 3-letter currency code such as ZAR.');

function SectionTitle({ title, body, action }: { title: string; body: string; action?: React.ReactNode }) {
  return (
    <div className="mb-4 flex flex-col gap-3 sm:flex-row sm:items-end sm:justify-between">
      <div>
        <h2 className="text-2xl">{title}</h2>
        <p className="mt-1 max-w-2xl text-sm text-mist-600">{body}</p>
      </div>
      {action}
    </div>
  );
}

// ───────────────────────────────────────────────────────────── categories

const categorySchema = z.object({
  name: z.string().trim().min(1, 'Enter a name.').max(100, 'Keep the name under 100 characters.'),
  description: z.string().trim().max(5000, 'Keep the description under 5 000 characters.'),
  sort_order: sortOrder,
  is_active: z.boolean(),
});
type CategoryValues = z.input<typeof categorySchema>;

function CategoryForm({ category, nextSort, onClose }: { category: PartnershipCategory | null; nextSort: number; onClose: () => void }) {
  const toast = useToast();
  const save = useSaveCategory();
  const [formError, setFormError] = useState<string | null>(null);
  const form = useForm<CategoryValues, unknown, z.output<typeof categorySchema>>({
    resolver: zodResolver(categorySchema),
    defaultValues: {
      name: category?.name ?? '',
      description: category?.description ?? '',
      sort_order: String(category?.sort_order ?? nextSort),
      is_active: category?.is_active ?? true,
    },
  });
  const e = form.formState.errors;
  const onSubmit = form.handleSubmit(async (v) => {
    setFormError(null);
    try {
      const slug = category?.slug ?? (await freeSlugIn('partnership_categories', slugify(v.name) || 'category'));
      await save.mutateAsync({ id: category?.id, values: { name: v.name, slug, description: v.description || null, sort_order: Number(v.sort_order), is_active: v.is_active } });
      toast.success(category ? 'Category saved.' : 'Category added.');
      onClose();
    } catch (err) {
      setFormError(dbErrorMessage(err, { duplicate: 'A category with this name already exists.' }));
    }
  });
  return (
    <Dialog
      open
      onClose={onClose}
      title={category ? `Edit “${category.name}”` : 'Add a partnership category'}
      footer={
        <>
          <Button variant="ghost" onClick={onClose}>
            Cancel
          </Button>
          <Button type="submit" form="pcat-form" loading={save.isPending || form.formState.isSubmitting}>
            Save category
          </Button>
        </>
      }
    >
      <form id="pcat-form" noValidate onSubmit={onSubmit} className="flex flex-col gap-5">
        <FormErrorMessage message={formError} />
        <TextField label="Name" maxLength={100} error={e.name?.message} {...form.register('name')} />
        <TextAreaField label="Description" optional hint="Shown on the Partner page. Describe what this partnership supports; do not include figures the ministry has not confirmed." rows={4} error={e.description?.message} {...form.register('description')} />
        <TextField label="Order" inputMode="numeric" hint="Lower numbers are listed first." error={e.sort_order?.message} {...form.register('sort_order')} className="sm:w-40" />
        <CheckboxField label="Offered on the website (untick to retire it; past gifts keep their category)" {...form.register('is_active')} />
      </form>
    </Dialog>
  );
}

function CategoriesSection() {
  const list = usePartnershipCategories();
  const [editing, setEditing] = useState<PartnershipCategory | null | 'new'>(null);
  const nextSort = (list.data?.at(-1)?.sort_order ?? 0) + 10;
  return (
    <section>
      <SectionTitle title="Partnership categories" body="The ways people can partner, shown on the Partner and Give pages." action={<Button onClick={() => setEditing('new')}>Add a category</Button>} />
      <DataTable
        caption="Partnership categories"
        rows={list.data}
        loading={list.isLoading}
        error={list.error}
        onRetry={() => list.refetch()}
        rowKey={(c) => c.id}
        empty={{ title: 'No categories yet', body: 'Add the partnership categories givers can choose from.' }}
        columns={[
          { header: 'Order', className: 'w-16', cell: (c) => c.sort_order },
          {
            header: 'Category',
            cell: (c) => (
              <div>
                <button type="button" className="text-left font-semibold underline-offset-4 hover:underline" onClick={() => setEditing(c)}>
                  {c.name}
                </button>
                {c.description && <p className="line-clamp-2 text-xs text-mist-600">{c.description}</p>}
              </div>
            ),
          },
          { header: 'Shown', cell: (c) => (c.is_active ? <Badge tone="success">Offered</Badge> : <Badge>Retired</Badge>) },
          {
            header: 'Edit',
            className: 'text-right',
            hideOnMobile: true,
            cell: (c) => (
              <Button size="sm" variant="outline" onClick={() => setEditing(c)} aria-label={`Edit ${c.name}`}>
                Edit
              </Button>
            ),
          },
        ]}
      />
      {editing !== null && <CategoryForm key={editing === 'new' ? 'new' : editing.id} category={editing === 'new' ? null : editing} nextSort={nextSort} onClose={() => setEditing(null)} />}
    </section>
  );
}

// ───────────────────────────────────────────────────────────── projects

const projectSchema = z.object({
  name: z.string().trim().min(1, 'Enter a name.').max(150, 'Keep the name under 150 characters.'),
  slug: z
    .string()
    .trim()
    .max(120)
    .refine((v) => v === '' || isValidSlug(v), 'Use lower-case letters, numbers and single hyphens only.'),
  summary: z.string().trim().max(500, 'Keep the summary under 500 characters.'),
  description: z.string().trim().max(20000),
  image_url: z
    .string()
    .trim()
    .refine((v) => v === '' || /^https:\/\/\S+$/i.test(v), 'Enter a full image address starting with https://.'),
  goal: z
    .string()
    .trim()
    .refine((v) => v === '' || (parseAmountToCents(v) ?? 0) > 0, 'Enter an amount such as 50000, or leave it empty.'),
  currency,
  sort_order: sortOrder,
  is_active: z.boolean(),
});
type ProjectValues = z.input<typeof projectSchema>;

function ProjectForm({ project, nextSort, onClose }: { project: Project | null; nextSort: number; onClose: () => void }) {
  const toast = useToast();
  const save = useSaveProject();
  const [formError, setFormError] = useState<string | null>(null);
  const form = useForm<ProjectValues, unknown, z.output<typeof projectSchema>>({
    resolver: zodResolver(projectSchema),
    defaultValues: {
      name: project?.name ?? '',
      slug: project?.slug ?? '',
      summary: project?.summary ?? '',
      description: project?.description ?? '',
      image_url: project?.image_url ?? '',
      goal: project?.goal_amount_cents ? (project.goal_amount_cents / 100).toFixed(2) : '',
      currency: project?.currency ?? 'ZAR',
      sort_order: String(project?.sort_order ?? nextSort),
      is_active: project?.is_active ?? true,
    },
  });
  const e = form.formState.errors;
  const name = useWatch({ control: form.control, name: 'name' });
  const onSubmit = form.handleSubmit(async (v) => {
    setFormError(null);
    try {
      const slug = v.slug || (await freeSlugIn('projects', slugify(v.name) || 'project', project?.id));
      await save.mutateAsync({
        id: project?.id,
        values: {
          name: v.name,
          slug,
          summary: v.summary || null,
          description: v.description || null,
          image_url: v.image_url || null,
          goal_amount_cents: v.goal ? parseAmountToCents(v.goal) : null,
          currency: v.currency,
          sort_order: Number(v.sort_order),
          is_active: v.is_active,
          is_placeholder: v.name.startsWith('[Placeholder]') || (v.summary ?? '').startsWith('[Placeholder]'),
        },
      });
      toast.success(project ? 'Project saved.' : 'Project added.');
      onClose();
    } catch (err) {
      if ((err as { code?: string }).code === '23505') form.setError('slug', { message: 'Another project already uses this web address.' });
      else setFormError(dbErrorMessage(err));
    }
  });
  return (
    <Dialog
      open
      onClose={onClose}
      title={project ? `Edit “${project.name}”` : 'Add a project'}
      size="lg"
      footer={
        <>
          <Button variant="ghost" onClick={onClose}>
            Cancel
          </Button>
          <Button type="submit" form="project-form" loading={save.isPending || form.formState.isSubmitting}>
            Save project
          </Button>
        </>
      }
    >
      <form id="project-form" noValidate onSubmit={onSubmit} className="flex flex-col gap-5">
        <FormErrorMessage message={formError} />
        {project?.is_placeholder && <FormMessage tone="info">This project still has placeholder text. Replace it with details the ministry has confirmed.</FormMessage>}
        <TextField label="Name" maxLength={150} error={e.name?.message} {...form.register('name')} />
        <TextField
          label="Web address"
          optional
          hint={project ? 'Changing it breaks links people have shared.' : `Leave empty to use “${slugify(name ?? '') || 'the-name'}”.`}
          maxLength={120}
          error={e.slug?.message}
          {...form.register('slug')}
        />
        <TextAreaField label="Summary" optional rows={2} maxLength={500} error={e.summary?.message} {...form.register('summary')} />
        <TextAreaField label="Description" optional rows={5} error={e.description?.message} {...form.register('description')} />
        <TextField
          label="Image address"
          optional
          hint="An https:// link to an image the ministry owns. Ask a content manager to upload one if needed."
          type="url"
          error={e.image_url?.message}
          {...form.register('image_url')}
        />
        <div className="grid gap-5 sm:grid-cols-3">
          <TextField label="Funding goal" optional hint="Only a figure the ministry has confirmed." inputMode="decimal" error={e.goal?.message} {...form.register('goal')} />
          <TextField label="Currency" maxLength={3} error={e.currency?.message} {...form.register('currency')} />
          <TextField label="Order" inputMode="numeric" error={e.sort_order?.message} {...form.register('sort_order')} />
        </div>
        <CheckboxField label="Givers can choose this project" {...form.register('is_active')} />
      </form>
    </Dialog>
  );
}

function ProjectsSection() {
  const list = useProjects();
  const [editing, setEditing] = useState<Project | null | 'new'>(null);
  const nextSort = (list.data?.at(-1)?.sort_order ?? 0) + 10;
  return (
    <section>
      <SectionTitle title="Projects" body="Specific ministry projects a giver can direct a gift to. Enter goals only when the ministry has confirmed them." action={<Button onClick={() => setEditing('new')}>Add a project</Button>} />
      <DataTable
        caption="Projects"
        rows={list.data}
        loading={list.isLoading}
        error={list.error}
        onRetry={() => list.refetch()}
        rowKey={(p) => p.id}
        empty={{ title: 'No projects yet', body: 'Add a project when the ministry wants givers to be able to support it directly.', action: <Button onClick={() => setEditing('new')}>Add a project</Button> }}
        columns={[
          {
            header: 'Project',
            cell: (p) => (
              <div>
                <button type="button" className="text-left font-semibold underline-offset-4 hover:underline" onClick={() => setEditing(p)}>
                  {p.name}
                </button>
                {p.summary && <p className="line-clamp-2 text-xs text-mist-600">{p.summary}</p>}
              </div>
            ),
          },
          { header: 'Goal', hideOnMobile: true, cell: (p) => (p.goal_amount_cents ? formatMoney(p.goal_amount_cents, p.currency) : <span className="text-mist-600">None</span>) },
          {
            header: 'Shown',
            cell: (p) => (
              <div className="flex flex-col items-start gap-1">
                {p.is_active ? <Badge tone="success">Active</Badge> : <Badge>Inactive</Badge>}
                {p.is_placeholder && <Badge tone="warning">Placeholder</Badge>}
              </div>
            ),
          },
          {
            header: 'Edit',
            className: 'text-right',
            hideOnMobile: true,
            cell: (p) => (
              <Button size="sm" variant="outline" onClick={() => setEditing(p)} aria-label={`Edit ${p.name}`}>
                Edit
              </Button>
            ),
          },
        ]}
      />
      {editing !== null && <ProjectForm key={editing === 'new' ? 'new' : editing.id} project={editing === 'new' ? null : editing} nextSort={nextSort} onClose={() => setEditing(null)} />}
    </section>
  );
}

// ───────────────────────────────────────────────────────────── suggested amounts

const optionSchema = z.object({
  amount: z
    .string()
    .trim()
    .refine((v) => (parseAmountToCents(v) ?? 0) > 0, 'Enter an amount such as 250 or 250.50.'),
  currency,
  label: z.string().trim().max(60, 'Keep the label under 60 characters.'),
  frequency: z.enum(['', 'once', 'monthly', 'annual']),
  sort_order: sortOrder,
  is_default: z.boolean(),
  is_active: z.boolean(),
});
type OptionValues = z.input<typeof optionSchema>;

function OptionForm({ option, onClose }: { option: GivingOption | null; onClose: () => void }) {
  const toast = useToast();
  const save = useSaveGivingOption();
  const [formError, setFormError] = useState<string | null>(null);
  const form = useForm<OptionValues, unknown, z.output<typeof optionSchema>>({
    resolver: zodResolver(optionSchema),
    defaultValues: {
      amount: option ? (option.amount_cents / 100).toFixed(2) : '',
      currency: option?.currency ?? 'ZAR',
      label: option?.label ?? '',
      frequency: option?.frequency ?? '',
      sort_order: String(option?.sort_order ?? 0),
      is_default: option?.is_default ?? false,
      is_active: option?.is_active ?? true,
    },
  });
  const e = form.formState.errors;
  const onSubmit = form.handleSubmit(async (v) => {
    setFormError(null);
    try {
      await save.mutateAsync({
        id: option?.id,
        values: {
          amount_cents: parseAmountToCents(v.amount)!,
          currency: v.currency,
          label: v.label || null,
          frequency: v.frequency || null,
          sort_order: Number(v.sort_order),
          is_default: v.is_default,
          is_active: v.is_active,
        },
      });
      toast.success(option ? 'Suggested amount saved.' : 'Suggested amount added.');
      onClose();
    } catch (err) {
      setFormError(dbErrorMessage(err, { duplicate: 'This amount is already suggested for that currency and frequency.' }));
    }
  });
  return (
    <Dialog
      open
      onClose={onClose}
      title={option ? 'Edit suggested amount' : 'Add a suggested amount'}
      footer={
        <>
          <Button variant="ghost" onClick={onClose}>
            Cancel
          </Button>
          <Button type="submit" form="option-form" loading={save.isPending || form.formState.isSubmitting}>
            Save amount
          </Button>
        </>
      }
    >
      <form id="option-form" noValidate onSubmit={onSubmit} className="flex flex-col gap-5">
        <FormErrorMessage message={formError} />
        <div className="grid gap-5 sm:grid-cols-2">
          <TextField label="Amount" inputMode="decimal" placeholder="250" error={e.amount?.message} {...form.register('amount')} />
          <TextField label="Currency" maxLength={3} error={e.currency?.message} {...form.register('currency')} />
          <SelectField label="Offered for" {...form.register('frequency')}>
            <option value="">Every kind of gift</option>
            <option value="once">Once-off gifts</option>
            <option value="monthly">Monthly gifts</option>
            <option value="annual">Annual gifts</option>
          </SelectField>
          <TextField label="Order" inputMode="numeric" error={e.sort_order?.message} {...form.register('sort_order')} />
        </div>
        <TextField label="Label" optional hint="Leave empty to show the amount itself." maxLength={60} error={e.label?.message} {...form.register('label')} />
        <CheckboxField label="Pre-select this amount (one per currency and frequency)" {...form.register('is_default')} />
        <CheckboxField label="Show on the Give page" {...form.register('is_active')} />
      </form>
    </Dialog>
  );
}

function AmountsSection() {
  const toast = useToast();
  const list = useGivingOptions();
  const del = useDeleteGivingOption();
  const [editing, setEditing] = useState<GivingOption | null | 'new'>(null);
  const [deleting, setDeleting] = useState<GivingOption | null>(null);
  return (
    <section>
      <SectionTitle
        title="Suggested amounts"
        body="Amount buttons on the Give page. Givers can always enter their own amount. The seeded amounts are placeholders for finance to confirm."
        action={<Button onClick={() => setEditing('new')}>Add an amount</Button>}
      />
      <DataTable
        caption="Suggested giving amounts"
        rows={list.data}
        loading={list.isLoading}
        error={list.error}
        onRetry={() => list.refetch()}
        rowKey={(o) => o.id}
        empty={{ title: 'No suggested amounts', body: 'Without suggestions the Give page asks for an amount only.', action: <Button onClick={() => setEditing('new')}>Add an amount</Button> }}
        columns={[
          {
            header: 'Amount',
            cell: (o) => (
              <button type="button" className="text-left font-semibold underline-offset-4 hover:underline" onClick={() => setEditing(o)}>
                {formatMoney(o.amount_cents, o.currency)}
                {o.label ? <span className="ml-2 font-normal text-mist-600">“{o.label}”</span> : null}
              </button>
            ),
          },
          { header: 'For', cell: (o) => <span className="text-xs">{o.frequency ? frequencyLabel(o.frequency) : 'All gifts'}</span> },
          {
            header: 'Shown',
            cell: (o) => (
              <div className="flex flex-wrap gap-1">
                {o.is_active ? <Badge tone="success">Shown</Badge> : <Badge>Hidden</Badge>}
                {o.is_default && <Badge tone="gold">Pre-selected</Badge>}
              </div>
            ),
          },
          { header: 'Order', hideOnMobile: true, cell: (o) => o.sort_order },
          {
            header: 'Actions',
            className: 'text-right',
            cell: (o) => (
              <div className="flex justify-end gap-1">
                <Button size="sm" variant="outline" onClick={() => setEditing(o)} aria-label={`Edit ${formatMoney(o.amount_cents, o.currency)}`}>
                  Edit
                </Button>
                <Button size="sm" variant="ghost" className="text-danger" onClick={() => setDeleting(o)} aria-label={`Remove ${formatMoney(o.amount_cents, o.currency)}`}>
                  Remove
                </Button>
              </div>
            ),
          },
        ]}
      />
      {editing !== null && <OptionForm key={editing === 'new' ? 'new' : editing.id} option={editing === 'new' ? null : editing} onClose={() => setEditing(null)} />}
      <SafeConfirmDialog
        open={!!deleting}
        title="Remove this suggested amount?"
        confirmLabel="Remove amount"
        destructive
        loading={del.isPending}
        onClose={() => setDeleting(null)}
        onConfirm={async () => {
          if (!deleting) return;
          try {
            await del.mutateAsync(deleting.id);
            toast.success('Suggested amount removed.');
            setDeleting(null);
          } catch (err) {
            toast.error(dbErrorMessage(err));
          }
        }}
      >
        {deleting && formatMoney(deleting.amount_cents, deleting.currency)} will no longer be offered as a button. Past gifts are not affected. To hide it
        for now, edit it and untick “Show on the Give page”.
      </SafeConfirmDialog>
    </section>
  );
}

// ───────────────────────────────────────────────────────────── bank transfer details

const eftSchema = z
  .object({
    enabled: z.boolean(),
    bank_name: z.string().trim().max(100),
    account_name: z.string().trim().max(150),
    account_number: z
      .string()
      .trim()
      .refine((v) => v === '' || v.startsWith('[Placeholder]') || /^[0-9 -]{4,34}$/.test(v), 'Use digits, spaces and hyphens only.'),
    branch_code: z.string().trim().max(20),
    reference_hint: z.string().trim().max(200),
  })
  .superRefine((v, ctx) => {
    if (!v.enabled) return;
    for (const k of ['bank_name', 'account_name', 'account_number', 'branch_code'] as const) {
      if (!v[k] || v[k].startsWith('[Placeholder]')) ctx.addIssue({ code: 'custom', path: [k], message: 'Enter the confirmed detail before showing bank details to givers.' });
    }
  });

function EftSection() {
  const toast = useToast();
  const { roles } = useAuth();
  const canEdit = canEditEft(roles);
  const q = useEftDetails();
  const save = useSaveEftDetails();
  const [formError, setFormError] = useState<string | null>(null);
  const [confirming, setConfirming] = useState<EftDetails | null>(null);
  const form = useForm<EftDetails>({ resolver: zodResolver(eftSchema), values: q.data?.details });
  const e = form.formState.errors;

  return (
    <section>
      <SectionTitle
        title="Bank transfer (EFT) details"
        body="Shown on the Give page for people who prefer to give by bank transfer, only while switched on. When the money arrives, record it under Donations."
      />
      {q.isLoading ? (
        <p className="text-sm text-mist-600">Loading…</p>
      ) : q.error ? (
        <FormMessage tone="error">The bank details did not load.</FormMessage>
      ) : !canEdit ? (
        <div className="flex flex-col gap-4 rounded-control border border-ink/10 bg-white p-5">
          <FormMessage tone="info">These details are website content, edited by a ministry or super administrator. Ask one of them to change them.</FormMessage>
          <DetailList
            items={[
              { label: 'Shown on the Give page', value: q.data?.details.enabled ? 'Yes' : 'No' },
              { label: 'Bank', value: q.data?.details.bank_name },
              { label: 'Account name', value: q.data?.details.account_name },
              { label: 'Account number', value: q.data?.details.account_number },
              { label: 'Branch code', value: q.data?.details.branch_code },
              { label: 'Reference to use', value: q.data?.details.reference_hint },
              { label: 'Last changed', value: q.data?.updatedAt ? formatDate(q.data.updatedAt) : null },
            ]}
          />
        </div>
      ) : (
        <form
          noValidate
          className="flex max-w-2xl flex-col gap-5 rounded-control border border-ink/10 bg-white p-5"
          onSubmit={form.handleSubmit((v) => {
            setFormError(null);
            setConfirming(v);
          })}
        >
          <FormErrorMessage message={formError} />
          {q.data?.isPlaceholder && <FormMessage tone="info">These are placeholders. Enter the ministry’s confirmed bank details before switching them on.</FormMessage>}
          <div className="grid gap-5 sm:grid-cols-2">
            <TextField label="Bank" error={e.bank_name?.message} {...form.register('bank_name')} />
            <TextField label="Account name" error={e.account_name?.message} {...form.register('account_name')} />
            <TextField label="Account number" error={e.account_number?.message} {...form.register('account_number')} />
            <TextField label="Branch code" error={e.branch_code?.message} {...form.register('branch_code')} />
          </div>
          <TextField label="Reference to use" optional hint="What givers should put as the payment reference." error={e.reference_hint?.message} {...form.register('reference_hint')} />
          <CheckboxField label="Show these bank details on the Give page" {...form.register('enabled')} />
          <div>
            <Button type="submit" loading={save.isPending}>
              Save bank details
            </Button>
          </div>
        </form>
      )}
      <SafeConfirmDialog
        open={!!confirming}
        title="Save the bank details?"
        confirmLabel="Save bank details"
        loading={save.isPending}
        onClose={() => setConfirming(null)}
        onConfirm={async () => {
          if (!confirming) return;
          try {
            await save.mutateAsync(confirming);
            toast.success(confirming.enabled ? 'Bank details saved and shown on the Give page.' : 'Bank details saved. They are not shown to givers.');
            setConfirming(null);
          } catch (err) {
            setConfirming(null);
            setFormError(dbErrorMessage(err));
          }
        }}
      >
        Givers will send money to these details{confirming?.enabled ? ' straight away' : ' once they are switched on'}. Check every digit against the
        ministry’s bank confirmation letter.
      </SafeConfirmDialog>
    </section>
  );
}

const SECTION_LABELS: Record<GivingSettingsSection, string> = {
  categories: 'Categories',
  projects: 'Projects',
  amounts: 'Suggested amounts',
  eft: 'Bank details',
};

export default function GivingSettingsPage() {
  const { roles } = useAuth();
  const sections = givingSettingsSectionsFor(roles);
  const [chosen, setTab] = useState<GivingSettingsSection>('categories');
  const tab = sections.includes(chosen) ? chosen : (sections[0] ?? 'categories');
  return (
    <>
      <Seo title="Giving settings" noindex />
      <AdminPageHeader title="Giving settings" description="What givers can choose on the Partner and Give pages." />
      {sections.length > 1 && (
        <div className="mb-8">
          <FilterChips label="Giving settings section" value={tab} options={sections.map((value) => ({ value, label: SECTION_LABELS[value] }))} onChange={setTab} />
        </div>
      )}
      {tab === 'categories' && <CategoriesSection />}
      {tab === 'projects' && <ProjectsSection />}
      {tab === 'amounts' && <AmountsSection />}
      {tab === 'eft' && <EftSection />}
    </>
  );
}
