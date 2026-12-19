import { forwardRef, type AnchorHTMLAttributes, type ButtonHTMLAttributes, type ReactNode } from 'react';
import { Link, type LinkProps } from 'react-router-dom';
import { cn } from '@/lib/utils';
import { Spinner } from './Spinner';

type Variant = 'primary' | 'gold' | 'outline' | 'ghost' | 'danger';
type Size = 'sm' | 'md' | 'lg';

const base =
  'inline-flex items-center justify-center gap-2 rounded-control font-sans font-semibold transition-colors duration-150 ' +
  'disabled:cursor-not-allowed disabled:opacity-55 aria-disabled:pointer-events-none aria-disabled:opacity-55 select-none whitespace-nowrap';

const variants: Record<Variant, string> = {
  // Use on light surfaces.
  primary: 'bg-ink text-ivory hover:bg-ink-800 active:bg-ink-950',
  // The one accent action per view. Reads on dark and light surfaces.
  gold: 'bg-gold text-ink hover:bg-gold-300 active:bg-gold',
  // Takes the surrounding text colour, so it works on both surfaces.
  outline: 'border border-current/40 bg-transparent hover:bg-current/[0.08] [border-color:color-mix(in_srgb,currentColor_40%,transparent)]',
  ghost: 'bg-transparent hover:bg-ink/[0.06] [.surface-dark_&]:hover:bg-ivory/10',
  danger: 'bg-danger text-white hover:bg-[#8c2a23]',
};

const sizes: Record<Size, string> = {
  sm: 'min-h-9 px-3.5 text-sm',
  md: 'min-h-11 px-5 text-sm', // 44px: comfortable touch target
  lg: 'min-h-[3.25rem] px-7 text-base',
};

export function buttonClasses(variant: Variant = 'primary', size: Size = 'md', className?: string) {
  return cn(base, variants[variant], sizes[size], className);
}

interface CommonProps {
  variant?: Variant;
  size?: Size;
  children: ReactNode;
}

export interface ButtonProps extends CommonProps, Omit<ButtonHTMLAttributes<HTMLButtonElement>, 'children'> {
  /** Shows a spinner, disables the button and announces the busy state. */
  loading?: boolean;
}

export const Button = forwardRef<HTMLButtonElement, ButtonProps>(function Button(
  { variant, size, loading, disabled, className, children, type = 'button', ...rest },
  ref,
) {
  return (
    <button
      ref={ref}
      type={type}
      disabled={disabled || loading}
      aria-busy={loading || undefined}
      className={buttonClasses(variant, size, className)}
      {...rest}
    >
      {loading && <Spinner className="h-4 w-4" />}
      {children}
    </button>
  );
});

/** Internal navigation styled as a button. */
export function ButtonLink({ variant, size, className, children, ...rest }: CommonProps & LinkProps) {
  return (
    <Link className={buttonClasses(variant, size, className)} {...rest}>
      {children}
    </Link>
  );
}

/** External link styled as a button. Opens safely in a new tab when `external`. */
export function ButtonAnchor({
  variant,
  size,
  className,
  children,
  external,
  ...rest
}: CommonProps & AnchorHTMLAttributes<HTMLAnchorElement> & { external?: boolean }) {
  return (
    <a
      className={buttonClasses(variant, size, className)}
      {...(external ? { target: '_blank', rel: 'noopener noreferrer' } : {})}
      {...rest}
    >
      {children}
    </a>
  );
}
