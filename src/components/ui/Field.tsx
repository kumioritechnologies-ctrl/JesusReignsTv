import { forwardRef, useId, type InputHTMLAttributes, type ReactNode, type SelectHTMLAttributes, type TextareaHTMLAttributes } from 'react';
import { cn } from '@/lib/utils';

const control =
  'block w-full rounded-control border border-ink/25 bg-white px-3.5 text-base text-ink placeholder:text-mist ' +
  'transition-colors hover:border-ink/45 focus:border-ink focus:outline-none focus:ring-2 focus:ring-gold-700 [.surface-dark_&]:focus:ring-gold ' +
  'disabled:cursor-not-allowed disabled:bg-ivory-200 aria-[invalid=true]:border-danger';

interface FieldShellProps {
  label: string;
  /** Shown under the label. Use for format help, not for repeating the label. */
  hint?: ReactNode;
  error?: string;
  optional?: boolean;
  className?: string;
}

function useFieldIds(id?: string) {
  const auto = useId();
  const fieldId = id ?? auto;
  return { fieldId, hintId: `${fieldId}-hint`, errorId: `${fieldId}-error` };
}

function Shell({
  fieldId,
  hintId,
  errorId,
  label,
  hint,
  error,
  optional,
  className,
  children,
}: FieldShellProps & { fieldId: string; hintId: string; errorId: string; children: ReactNode }) {
  return (
    <div className={cn('flex flex-col gap-1.5 text-ink', className)}>
      <label htmlFor={fieldId} className="text-sm font-semibold [.surface-dark_&]:text-ivory">
        {label}
        {optional && <span className="ml-1.5 font-normal text-mist-600 [.surface-dark_&]:text-mist-400">(optional)</span>}
      </label>
      {hint && (
        <p id={hintId} className="text-xs text-mist-600 [.surface-dark_&]:text-mist-400">
          {hint}
        </p>
      )}
      {children}
      {error && (
        <p id={errorId} role="alert" className="text-sm font-medium text-danger [.surface-dark_&]:text-[#F0A39C]">
          {error}
        </p>
      )}
    </div>
  );
}

function describedBy(hint: ReactNode, error: string | undefined, hintId: string, errorId: string) {
  return [hint ? hintId : null, error ? errorId : null].filter(Boolean).join(' ') || undefined;
}

export type TextFieldProps = FieldShellProps & Omit<InputHTMLAttributes<HTMLInputElement>, 'className'>;

export const TextField = forwardRef<HTMLInputElement, TextFieldProps>(function TextField(
  { label, hint, error, optional, className, id, ...rest },
  ref,
) {
  const ids = useFieldIds(id);
  return (
    <Shell {...ids} label={label} hint={hint} error={error} optional={optional} className={className}>
      <input
        ref={ref}
        id={ids.fieldId}
        aria-invalid={error ? true : undefined}
        aria-describedby={describedBy(hint, error, ids.hintId, ids.errorId)}
        className={cn(control, 'min-h-11')}
        {...rest}
      />
    </Shell>
  );
});

export type TextAreaFieldProps = FieldShellProps & Omit<TextareaHTMLAttributes<HTMLTextAreaElement>, 'className'>;

export const TextAreaField = forwardRef<HTMLTextAreaElement, TextAreaFieldProps>(function TextAreaField(
  { label, hint, error, optional, className, id, rows = 5, ...rest },
  ref,
) {
  const ids = useFieldIds(id);
  return (
    <Shell {...ids} label={label} hint={hint} error={error} optional={optional} className={className}>
      <textarea
        ref={ref}
        id={ids.fieldId}
        rows={rows}
        aria-invalid={error ? true : undefined}
        aria-describedby={describedBy(hint, error, ids.hintId, ids.errorId)}
        className={cn(control, 'py-2.5 leading-relaxed')}
        {...rest}
      />
    </Shell>
  );
});

export type SelectFieldProps = FieldShellProps &
  Omit<SelectHTMLAttributes<HTMLSelectElement>, 'className'> & { children: ReactNode };

export const SelectField = forwardRef<HTMLSelectElement, SelectFieldProps>(function SelectField(
  { label, hint, error, optional, className, id, children, ...rest },
  ref,
) {
  const ids = useFieldIds(id);
  return (
    <Shell {...ids} label={label} hint={hint} error={error} optional={optional} className={className}>
      <select
        ref={ref}
        id={ids.fieldId}
        aria-invalid={error ? true : undefined}
        aria-describedby={describedBy(hint, error, ids.hintId, ids.errorId)}
        className={cn(control, 'min-h-11 pr-9')}
        {...rest}
      >
        {children}
      </select>
    </Shell>
  );
});

export interface CheckboxFieldProps extends Omit<InputHTMLAttributes<HTMLInputElement>, 'type' | 'className'> {
  label: ReactNode;
  error?: string;
  className?: string;
}

/** A single consent or preference checkbox with its label as the hit area. */
export const CheckboxField = forwardRef<HTMLInputElement, CheckboxFieldProps>(function CheckboxField(
  { label, error, className, id, ...rest },
  ref,
) {
  const ids = useFieldIds(id);
  return (
    <div className={cn('flex flex-col gap-1', className)}>
      <label htmlFor={ids.fieldId} className="flex cursor-pointer items-start gap-3 text-sm leading-6">
        <input
          ref={ref}
          id={ids.fieldId}
          type="checkbox"
          aria-invalid={error ? true : undefined}
          aria-describedby={error ? ids.errorId : undefined}
          className="mt-0.5 h-5 w-5 shrink-0 rounded-[3px] border-ink/40 accent-ink [.surface-dark_&]:accent-gold"
          {...rest}
        />
        <span>{label}</span>
      </label>
      {error && (
        <p id={ids.errorId} role="alert" className="pl-8 text-sm font-medium text-danger [.surface-dark_&]:text-[#F0A39C]">
          {error}
        </p>
      )}
    </div>
  );
});

/**
 * Spam trap for public forms: real people never see or fill this field, bots do.
 * Register it as `website` and silently drop the submission when it has a value.
 */
export const Honeypot = forwardRef<HTMLInputElement, InputHTMLAttributes<HTMLInputElement>>(function Honeypot(props, ref) {
  return (
    <div aria-hidden="true" className="absolute -left-[9999px] h-0 w-0 overflow-hidden">
      <label>
        Leave this field empty
        <input ref={ref} type="text" tabIndex={-1} autoComplete="off" {...props} />
      </label>
    </div>
  );
});

/** Form-level message: `error` for a failed submit, `success` for confirmation. */
export function FormMessage({ tone, children }: { tone: 'error' | 'success' | 'info'; children: ReactNode }) {
  const tones = {
    error: 'border-danger bg-danger-soft text-[#6E1F19]',
    success: 'border-success bg-success-soft text-[#1E4630]',
    info: 'border-ink/30 bg-ivory-200 text-ink',
  };
  return (
    <div role={tone === 'error' ? 'alert' : 'status'} className={cn('rounded-control border-l-4 px-4 py-3 text-sm leading-6', tones[tone])}>
      {children}
    </div>
  );
}
