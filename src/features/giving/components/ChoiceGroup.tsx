import { useId, type ReactNode } from 'react';
import { cn } from '@/lib/utils';

export interface Choice<T extends string> {
  value: T;
  label: ReactNode;
  description?: ReactNode;
}

interface Props<T extends string> {
  legend: string;
  name: string;
  value: T;
  onChange: (value: T) => void;
  choices: Choice<T>[];
  /** "row" for short labels (segmented), "stack" for choices with descriptions. */
  layout?: 'row' | 'stack';
  hint?: ReactNode;
  error?: string;
  className?: string;
}

/** A set of real radio buttons, styled as quiet selectable tiles. Keyboard: arrow keys move between choices. */
export function ChoiceGroup<T extends string>({
  legend,
  name,
  value,
  onChange,
  choices,
  layout = 'row',
  hint,
  error,
  className,
}: Props<T>) {
  const id = useId();
  return (
    <fieldset
      className={cn('min-w-0', className)}
      aria-describedby={[hint ? `${id}-hint` : '', error ? `${id}-err` : ''].join(' ').trim() || undefined}
    >
      <legend className="text-sm font-semibold">{legend}</legend>
      {hint && (
        <p id={`${id}-hint`} className="mt-1 text-xs text-mist-600">
          {hint}
        </p>
      )}
      <div className={cn('mt-2.5 grid gap-2', layout === 'row' ? 'grid-cols-[repeat(auto-fit,minmax(6.5rem,1fr))]' : 'grid-cols-1')}>
        {choices.map((c) => {
          const checked = c.value === value;
          return (
            <label
              key={c.value}
              className={cn(
                'relative flex min-h-11 cursor-pointer flex-col justify-center rounded-control border bg-white px-4 py-2.5 text-sm transition-colors',
                'has-[:focus-visible]:ring-2 has-[:focus-visible]:ring-gold-700 has-[:focus-visible]:ring-offset-2',
                checked ? 'border-ink bg-ink text-ivory' : 'border-ink/20 text-ink hover:border-ink/50',
              )}
            >
              <input type="radio" name={name} value={c.value} checked={checked} onChange={() => onChange(c.value)} className="sr-only" />
              <span className="font-semibold">{c.label}</span>
              {c.description && <span className={cn('mt-0.5 text-xs', checked ? 'text-mist-400' : 'text-mist-600')}>{c.description}</span>}
            </label>
          );
        })}
      </div>
      {error && (
        <p id={`${id}-err`} role="alert" className="mt-1.5 text-sm font-medium text-danger">
          {error}
        </p>
      )}
    </fieldset>
  );
}
