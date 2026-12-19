import { useEffect, useState } from 'react';
import { useForm, useWatch } from 'react-hook-form';
import { zodResolver } from '@hookform/resolvers/zod';
import { z } from 'zod';
import { ArrowDown, ArrowUp } from 'lucide-react';
import { Badge, Button, CheckboxField, Dialog, TextAreaField, TextField, useToast } from '@/components/ui';
import { DataTable } from '@/components/admin/AdminKit';
import { slugify } from '@/lib/utils';
import { FormErrorMessage } from '../shared/components';
import { dbErrorMessage } from '../shared/data';
import { isValidSlug, moveItem } from '../shared/logic';
import { freeSlug, useReorderCategories, useSaveCategory, useVideoCategories, type VideoCategory } from './queries';

const schema = z.object({
  name: z.string().trim().min(1, 'Enter a name.').max(100, 'Keep the name under 100 characters.'),
  slug: z
    .string()
    .trim()
    .max(120)
    .refine((v) => v === '' || isValidSlug(v), 'Use lower-case letters, numbers and single hyphens only.'),
  description: z.string().trim().max(2000, 'Keep the description under 2 000 characters.'),
  show_on_home: z.boolean(),
  is_active: z.boolean(),
});
type FormValues = z.infer<typeof schema>;

interface DialogProps {
  open: boolean;
  category: VideoCategory | null;
  nextSortOrder: number;
  onClose: () => void;
}

function CategoryDialog(props: DialogProps) {
  return props.open ? <CategoryForm key={props.category?.id ?? 'new'} {...props} /> : null;
}

function CategoryForm({ open, category, nextSortOrder, onClose }: DialogProps) {
  const toast = useToast();
  const save = useSaveCategory();
  const [formError, setFormError] = useState<string | null>(null);
  const [slugTouched, setSlugTouched] = useState(!!category);
  const form = useForm<FormValues>({
    resolver: zodResolver(schema),
    defaultValues: {
      name: category?.name ?? '',
      slug: category?.slug ?? '',
      description: category?.description ?? '',
      show_on_home: category?.show_on_home ?? false,
      is_active: category?.is_active ?? true,
    },
  });
  const { register, handleSubmit, setValue, setError, formState } = form;
  const name = useWatch({ control: form.control, name: 'name' });

  useEffect(() => {
    if (!slugTouched) setValue('slug', slugify(name ?? ''));
  }, [name, slugTouched, setValue]);

  const onSubmit = handleSubmit(async (v) => {
    setFormError(null);
    try {
      const slug = slugTouched && v.slug ? v.slug : await freeSlug('video_categories', v.slug || slugify(v.name) || 'category', category?.id);
      await save.mutateAsync({
        id: category?.id,
        values: {
          name: v.name,
          slug,
          description: v.description || null,
          show_on_home: v.show_on_home,
          is_active: v.is_active,
          ...(category ? {} : { sort_order: nextSortOrder }),
        },
      });
      toast.success(category ? 'Category updated.' : 'Category added.');
      onClose();
    } catch (err) {
      if ((err as { code?: string }).code === '23505') {
        setError('slug', { message: 'Another category already uses this web address.' });
        return;
      }
      setFormError(dbErrorMessage(err));
    }
  });

  return (
    <Dialog
      open={open}
      onClose={onClose}
      title={category ? `Edit “${category.name}”` : 'Add a category'}
      footer={
        <>
          <Button variant="ghost" onClick={onClose} disabled={save.isPending}>
            Cancel
          </Button>
          <Button type="submit" form="category-form" loading={formState.isSubmitting || save.isPending}>
            {category ? 'Save category' : 'Add category'}
          </Button>
        </>
      }
    >
      <form id="category-form" noValidate onSubmit={onSubmit} className="flex flex-col gap-5">
        <FormErrorMessage message={formError} />
        <TextField label="Name" maxLength={100} error={formState.errors.name?.message} {...register('name')} />
        <TextField
          label="Web address"
          hint="Used in category filter links. Changing it breaks links people have already shared."
          maxLength={120}
          error={formState.errors.slug?.message}
          {...register('slug', { onChange: () => setSlugTouched(true) })}
        />
        <TextAreaField label="Description" optional rows={3} error={formState.errors.description?.message} {...register('description')} />
        <CheckboxField label="Show in the homepage “Watch and grow” strip" {...register('show_on_home')} />
        <CheckboxField label="Visible on the website (untick to hide the category without deleting it)" {...register('is_active')} />
      </form>
    </Dialog>
  );
}

export function CategoriesPanel() {
  const toast = useToast();
  const categories = useVideoCategories();
  const reorder = useReorderCategories();
  const save = useSaveCategory();
  const [editing, setEditing] = useState<VideoCategory | null | 'new'>(null);
  const list = categories.data ?? [];

  async function move(index: number, dir: -1 | 1) {
    try {
      await reorder.mutateAsync(moveItem(list, index, dir));
      toast.success('Order saved.');
    } catch (err) {
      toast.error(dbErrorMessage(err));
    }
  }

  async function toggleActive(c: VideoCategory) {
    try {
      await save.mutateAsync({ id: c.id, values: { name: c.name, slug: c.slug, is_active: !c.is_active } });
      toast.success(c.is_active ? `“${c.name}” is now hidden from the website.` : `“${c.name}” is visible again.`);
    } catch (err) {
      toast.error(dbErrorMessage(err));
    }
  }

  return (
    <section aria-labelledby="categories-heading">
      <div className="mb-4 flex flex-col gap-3 sm:flex-row sm:items-end sm:justify-between">
        <div>
          <h2 id="categories-heading" className="text-2xl">
            Categories
          </h2>
          <p className="mt-1 text-sm text-mist-600">The order here is the order visitors see. Hidden categories keep their videos but disappear from filters.</p>
        </div>
        <Button onClick={() => setEditing('new')}>Add a category</Button>
      </div>
      <DataTable
        caption="Video categories"
        rows={categories.data}
        loading={categories.isLoading}
        error={categories.error}
        onRetry={() => categories.refetch()}
        rowKey={(c) => c.id}
        empty={{ title: 'No categories yet', body: 'Add a category so visitors can browse videos by theme.' }}
        columns={[
          {
            header: 'Order',
            className: 'w-28',
            cell: (c) => {
              const i = list.findIndex((x) => x.id === c.id);
              return (
                <div className="flex gap-1">
                  <Button variant="ghost" size="sm" aria-label={`Move ${c.name} up`} disabled={i === 0 || reorder.isPending} onClick={() => move(i, -1)}>
                    <ArrowUp className="h-4 w-4" aria-hidden="true" />
                  </Button>
                  <Button variant="ghost" size="sm" aria-label={`Move ${c.name} down`} disabled={i === list.length - 1 || reorder.isPending} onClick={() => move(i, 1)}>
                    <ArrowDown className="h-4 w-4" aria-hidden="true" />
                  </Button>
                </div>
              );
            },
          },
          {
            header: 'Name',
            cell: (c) => (
              <div>
                <p className="font-semibold">{c.name}</p>
                <p className="text-xs text-mist-600">/{c.slug}</p>
              </div>
            ),
          },
          {
            header: 'Shown',
            hideOnMobile: true,
            cell: (c) => (
              <div className="flex flex-wrap gap-1.5">
                {c.is_active ? <Badge tone="success">Visible</Badge> : <Badge>Hidden</Badge>}
                {c.show_on_home && <Badge tone="gold">Homepage</Badge>}
              </div>
            ),
          },
          {
            header: 'Actions',
            className: 'text-right',
            cell: (c) => (
              <div className="flex flex-wrap justify-end gap-2">
                <Button variant="outline" size="sm" onClick={() => setEditing(c)} aria-label={`Edit ${c.name}`}>
                  Edit
                </Button>
                <Button variant="ghost" size="sm" onClick={() => toggleActive(c)} disabled={save.isPending} aria-label={`${c.is_active ? 'Hide' : 'Show'} ${c.name}`}>
                  {c.is_active ? 'Hide' : 'Show'}
                </Button>
              </div>
            ),
          },
        ]}
      />
      <CategoryDialog
        open={editing !== null}
        category={editing === 'new' ? null : editing}
        nextSortOrder={(list.at(-1)?.sort_order ?? 0) + 10}
        onClose={() => setEditing(null)}
      />
    </section>
  );
}
