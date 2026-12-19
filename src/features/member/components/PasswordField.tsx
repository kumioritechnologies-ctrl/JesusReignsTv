import { forwardRef, useId, useState, type InputHTMLAttributes } from 'react';
import { Eye, EyeOff } from 'lucide-react';
import { cn } from '@/lib/utils';
import { passwordStrength } from '../lib/password';

interface Props extends Omit<InputHTMLAttributes<HTMLInputElement>, 'type' | 'className'> {
  label: string;
  error?: string;
  hint?: string;
  /** Show the strength meter and suggestions for `value` (new passwords only). */
  strengthFor?: string;
  /** Words the password should not contain (name, email). */
  strengthContext?: string[];
  className?: string;
}

const control =
  'block min-h-11 w-full rounded-control border border-ink/25 bg-white py-2 pl-3.5 pr-12 text-base text-ink placeholder:text-mist ' +
  'transition-colors hover:border-ink/45 focus:border-ink focus:outline-none focus:ring-2 focus:ring-gold-700 [.surface-dark_&]:focus:ring-gold aria-[invalid=true]:border-danger';

const levelColour = ['bg-danger', 'bg-danger', 'bg-warning', 'bg-success', 'bg-success'];

/** Password input with a show/hide toggle and, for new passwords, strength guidance. */
export const PasswordField = forwardRef<HTMLInputElement, Props>(function PasswordField(
  { label, error, hint, strengthFor, strengthContext, className, id, ...rest },
  ref,
) {
  const auto = useId();
  const fieldId = id ?? auto;
  const hintId = `${fieldId}-hint`;
  const errorId = `${fieldId}-error`;
  const meterId = `${fieldId}-strength`;
  const [visible, setVisible] = useState(false);
  const showMeter = strengthFor !== undefined;
  const strength = showMeter && strengthFor ? passwordStrength(strengthFor, strengthContext) : null;
  const describedBy = [hint ? hintId : null, showMeter ? meterId : null, error ? errorId : null].filter(Boolean).join(' ') || undefined;

  return (
    <div className={cn('flex flex-col gap-1.5 text-ink', className)}>
      <label htmlFor={fieldId} className="text-sm font-semibold">
        {label}
      </label>
      {hint && (
        <p id={hintId} className="text-xs text-mist-600">
          {hint}
        </p>
      )}
      <div className="relative">
        <input
          ref={ref}
          id={fieldId}
          type={visible ? 'text' : 'password'}
          aria-invalid={error ? true : undefined}
          aria-describedby={describedBy}
          autoCapitalize="none"
          autoCorrect="off"
          spellCheck={false}
          className={control}
          {...rest}
        />
        <button
          type="button"
          onClick={() => setVisible((v) => !v)}
          aria-pressed={visible}
          aria-controls={fieldId}
          className="absolute inset-y-0 right-0 flex w-11 items-center justify-center rounded-r-control text-mist-600 hover:text-ink"
        >
          {visible ? <EyeOff className="h-5 w-5" aria-hidden="true" /> : <Eye className="h-5 w-5" aria-hidden="true" />}
          <span className="sr-only">{visible ? 'Hide password' : 'Show password'}</span>
        </button>
      </div>
      {showMeter && (
        <div id={meterId} className="mt-1" aria-live="polite">
          <div className="flex gap-1" aria-hidden="true">
            {[1, 2, 3, 4].map((n) => (
              <span
                key={n}
                className={cn('h-1 flex-1 rounded-full', strength && strength.level >= n ? levelColour[strength.level] : 'bg-ink/10')}
              />
            ))}
          </div>
          {strength ? (
            <div className="mt-1.5 text-xs leading-5 text-mist-600">
              <span className="font-semibold text-ink">Strength: {strength.label}.</span>{' '}
              {error ? null : (strength.suggestions[0] ?? 'Good choice.')}
            </div>
          ) : (
            <p className="mt-1.5 text-xs leading-5 text-mist-600">
              A short phrase of three or four unrelated words is strong and easy to remember.
            </p>
          )}
        </div>
      )}
      {error && (
        <p id={errorId} role="alert" className="text-sm font-medium text-danger">
          {error}
        </p>
      )}
    </div>
  );
});
