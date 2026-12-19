import { useEffect, useRef, type ReactNode } from 'react';
import { cn } from '@/lib/utils';

/** Heading block for pages inside the member area. */
export function MemberHeading({ title, lede, action }: { title: string; lede?: ReactNode; action?: ReactNode }) {
  return (
    <div className="mb-10 flex flex-col gap-5 border-b hairline pb-8 md:flex-row md:items-end md:justify-between">
      <div className="max-w-2xl">
        <h1 className="text-3xl">{title}</h1>
        {lede && <p className="mt-3 text-base text-mist-600">{lede}</p>}
      </div>
      {action && <div className="shrink-0">{action}</div>}
    </div>
  );
}

/** A group of related controls with a visible legend. */
export function FieldGroup({ legend, hint, children, className }: { legend: string; hint?: ReactNode; children: ReactNode; className?: string }) {
  return (
    <fieldset className={cn('flex flex-col gap-5', className)}>
      <legend className="mb-1 font-display text-xl">{legend}</legend>
      {hint && <p className="-mt-3 text-sm text-mist-600">{hint}</p>}
      {children}
    </fieldset>
  );
}

/**
 * The "it worked" panel that replaces a form after a successful submit. Focus moves
 * to its heading so screen-reader and keyboard users land on the result.
 */
export function SuccessPanel({ title, children, actions }: { title: string; children: ReactNode; actions?: ReactNode }) {
  const ref = useRef<HTMLHeadingElement>(null);
  useEffect(() => {
    ref.current?.focus();
  }, []);
  return (
    <div role="status" aria-live="polite" className="rounded-control border-l-4 border-success bg-success-soft px-6 py-7 text-ink">
      <h2 ref={ref} tabIndex={-1} className="text-2xl focus:outline-none">
        {title}
      </h2>
      <div className="mt-3 flex max-w-prose flex-col gap-3 text-base leading-7">{children}</div>
      {actions && <div className="mt-6 flex flex-wrap gap-3">{actions}</div>}
    </div>
  );
}

/** Long user-written text, rendered as plain text with its line breaks kept. Never HTML. */
export function PlainText({ text, className }: { text: string; className?: string }) {
  return <p className={cn('whitespace-pre-line break-words', className)}>{text}</p>;
}
