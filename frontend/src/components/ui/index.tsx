'use client';

import type { ButtonHTMLAttributes, InputHTMLAttributes, ReactNode, SelectHTMLAttributes, TextareaHTMLAttributes } from 'react';
import { cn, errorMessage as toMessage } from '@/lib/format';
import { useAppDispatch, useAppSelector } from '@/state/hooks';
import { toastDismissed } from '@/state/slices/uiSlice';

type Variant = 'primary' | 'secondary' | 'outline' | 'danger' | 'ghost';

const variants: Record<Variant, string> = {
  primary: 'bg-ink text-ivory hover:bg-ink-700 active:bg-ink-800 disabled:opacity-50',
  secondary: 'bg-gold-500 text-ink hover:bg-gold-400 active:bg-gold-600 disabled:opacity-50',
  outline: 'border border-ink/20 bg-transparent text-ink hover:border-ink hover:bg-ivory-200 disabled:opacity-50',
  danger: 'bg-danger text-white hover:bg-[#8a1f18] disabled:opacity-50',
  ghost: 'text-ink hover:bg-ivory-200 disabled:opacity-50',
};

export function Button({ children, className, variant = 'primary', loading, type = 'button', ...props }: ButtonHTMLAttributes<HTMLButtonElement> & { variant?: Variant; loading?: boolean }) {
  return (
    <button
      type={type}
      className={cn(
        'inline-flex min-h-11 items-center justify-center gap-2 rounded-md px-5 py-2.5 text-sm font-semibold tracking-[-0.01em] transition-colors duration-150 disabled:cursor-not-allowed',
        variants[variant],
        className,
      )}
      disabled={props.disabled || loading}
      {...props}
    >
      {loading ? <Spinner className="h-4 w-4" /> : null}
      {children}
    </button>
  );
}

export function Input({ className, ...props }: InputHTMLAttributes<HTMLInputElement>) {
  return <input className={cn('field-input', className)} {...props} />;
}

export function Textarea({ className, ...props }: TextareaHTMLAttributes<HTMLTextAreaElement>) {
  return <textarea className={cn('field-input min-h-28 resize-y', className)} {...props} />;
}

export function Select({ className, children, ...props }: SelectHTMLAttributes<HTMLSelectElement>) {
  return (
    <select className={cn('field-input appearance-none bg-[length:14px] pr-9', className)} {...props}>
      {children}
    </select>
  );
}

export function Field({ label, hint, error, children, className }: { label: string; hint?: string; error?: string; children: ReactNode; className?: string }) {
  return (
    <div className={cn('space-y-1.5', className)}>
      <label className="block space-y-1.5">
        <span className="block text-[13px] font-semibold text-ink">{label}</span>
        {children}
      </label>
      {hint ? <span className="block text-xs text-mist-500">{hint}</span> : null}
      {error ? <span className="block text-xs text-danger" role="alert">{error}</span> : null}
    </div>
  );
}

export function Card({ children, className }: { children: ReactNode; className?: string }) {
  return <div className={cn('rounded-lg border border-ink/10 bg-white p-6 shadow-card', className)}>{children}</div>;
}

export function Badge({ children, tone = 'neutral' }: { children: ReactNode; tone?: 'neutral' | 'gold' | 'success' | 'danger' | 'warning' }) {
  const tones = {
    neutral: 'border-ink/10 bg-ivory-100 text-mist-700',
    gold: 'border-gold-500/40 bg-gold-100 text-gold-700',
    success: 'border-success/20 bg-[#eef6f1] text-success',
    danger: 'border-danger/20 bg-[#faeeed] text-danger',
    warning: 'border-warning/20 bg-[#fbf3e8] text-warning',
  };
  return <span className={cn('inline-flex items-center rounded-full border px-2.5 py-0.5 text-[11px] font-semibold tracking-wide', tones[tone])}>{children}</span>;
}

export function PageHeader({ title, intro, actions }: { title: string; intro?: string; actions?: ReactNode }) {
  return (
    <header className="mb-8 flex flex-wrap items-end justify-between gap-5 border-b border-ink/10 pb-6">
      <div className="max-w-3xl">
        <h1 className="font-display text-4xl font-medium leading-[1.05] text-ink md:text-5xl">{title}</h1>
        {intro ? <p className="mt-3 max-w-2xl text-[15px] leading-relaxed text-mist-600">{intro}</p> : null}
      </div>
      {actions ? <div className="flex flex-wrap gap-2">{actions}</div> : null}
    </header>
  );
}

export function SectionHeading({ title, intro, action }: { title: string; intro?: string; action?: ReactNode }) {
  return (
    <div className="mb-6 flex flex-wrap items-end justify-between gap-4">
      <div>
        <h2 className="font-display text-3xl font-medium leading-tight text-ink md:text-4xl">{title}</h2>
        {intro ? <p className="mt-2 max-w-2xl text-sm leading-relaxed text-mist-600">{intro}</p> : null}
      </div>
      {action ? <div className="text-sm">{action}</div> : null}
    </div>
  );
}

export function Spinner({ className }: { className?: string }) {
  return <span className={cn('inline-block h-5 w-5 animate-spin rounded-full border-2 border-current border-t-transparent', className)} aria-hidden />;
}

export function LoadingState({ label = 'Loading…' }: { label?: string }) {
  return (
    <div className="flex items-center gap-3 py-10 text-sm text-mist-600">
      <Spinner /> {label}
    </div>
  );
}

export function ErrorState({ error, onRetry }: { error: unknown; onRetry?: () => void }) {
  return (
    <div className="rounded-md border border-danger/20 bg-[#faeeed] p-5 text-sm text-danger" role="alert">
      <p>{toMessage(error)}</p>
      {onRetry ? <button type="button" onClick={onRetry} className="mt-2 font-semibold underline underline-offset-4">Try again</button> : null}
    </div>
  );
}

export function EmptyState({ title, children }: { title: string; children?: ReactNode }) {
  return (
    <div className="rounded-lg border border-dashed border-ink/15 bg-white/50 px-6 py-12 text-center">
      <p className="font-display text-xl font-medium text-ink">{title}</p>
      {children ? <div className="mt-2 text-sm text-mist-600">{children}</div> : null}
    </div>
  );
}

export function Alert({ tone = 'info', children }: { tone?: 'info' | 'success' | 'error' | 'warning'; children: ReactNode }) {
  const tones = {
    info: 'border-ink/15 bg-ivory-100 text-ink',
    success: 'border-success/20 bg-[#eef6f1] text-success',
    error: 'border-danger/20 bg-[#faeeed] text-danger',
    warning: 'border-warning/20 bg-[#fbf3e8] text-warning',
  };
  return <div className={cn('rounded-md border px-4 py-3 text-sm leading-relaxed', tones[tone])} role={tone === 'error' ? 'alert' : 'status'}>{children}</div>;
}

export function ToastHost() {
  const dispatch = useAppDispatch();
  const toasts = useAppSelector((state) => state.ui.toasts);
  if (toasts.length === 0) return null;
  return (
    <div className="fixed bottom-5 right-5 z-50 flex w-80 flex-col gap-2" aria-live="polite">
      {toasts.map((toast) => (
        <button
          key={toast.id}
          type="button"
          onClick={() => dispatch(toastDismissed(toast.id))}
          className={cn(
            'rounded-md border p-3 text-left text-sm shadow-lift',
            toast.tone === 'success' && 'border-success/20 bg-[#eef6f1] text-success',
            toast.tone === 'error' && 'border-danger/20 bg-[#faeeed] text-danger',
            toast.tone === 'info' && 'border-ink/15 bg-white text-ink',
          )}
        >
          {toast.message}
        </button>
      ))}
    </div>
  );
}

export function DataTable({ headers, children }: { headers: string[]; children: ReactNode }) {
  return (
    <div className="overflow-x-auto rounded-lg border border-ink/10 bg-white shadow-card">
      <table className="w-full min-w-[680px] text-left text-sm">
        <thead className="border-b border-ink/10 bg-ivory-100 text-xs font-semibold text-mist-600">
          <tr>
            {headers.map((header) => (
              <th key={header} className="px-4 py-3 font-semibold">{header}</th>
            ))}
          </tr>
        </thead>
        <tbody className="divide-y divide-ink/5">{children}</tbody>
      </table>
    </div>
  );
}
