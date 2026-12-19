import type { ElementType, HTMLAttributes, ReactNode } from 'react';
import { cn } from '@/lib/utils';

type Surface = 'light' | 'white' | 'dark';

const surfaces: Record<Surface, string> = {
  light: 'surface-light on-light',
  white: 'surface-white on-light',
  dark: 'surface-dark',
};

/** Page-width wrapper. Everything on a page lines up to this. */
export function Container({ className, ...rest }: HTMLAttributes<HTMLDivElement>) {
  return <div className={cn('container max-w-page', className)} {...rest} />;
}

interface SectionProps extends HTMLAttributes<HTMLElement> {
  surface?: Surface;
  tight?: boolean;
  /** Skip the inner Container when the section manages its own width. */
  bleed?: boolean;
  as?: ElementType;
  children: ReactNode;
}

/** A full-width band of a page with the standard vertical rhythm. */
export function Section({ surface = 'light', tight, bleed, as: Tag = 'section', className, children, ...rest }: SectionProps) {
  return (
    <Tag className={cn(surfaces[surface], tight ? 'section-tight' : 'section', className)} {...rest}>
      {bleed ? children : <Container>{children}</Container>}
    </Tag>
  );
}

interface SectionHeadingProps {
  title: string;
  /** One or two sentences that say what this section is for. */
  lede?: ReactNode;
  /** Usually a "see all" link. */
  action?: ReactNode;
  as?: 'h1' | 'h2' | 'h3';
  className?: string;
  id?: string;
}

/** Section title, left-aligned, with an optional lede and trailing action. */
export function SectionHeading({ title, lede, action, as: Tag = 'h2', className, id }: SectionHeadingProps) {
  return (
    <div className={cn('mb-10 flex flex-col gap-5 md:mb-14 md:flex-row md:items-end md:justify-between', className)}>
      <div className="max-w-2xl">
        <Tag id={id} className={Tag === 'h1' ? 'text-4xl' : 'text-3xl'}>
          {title}
        </Tag>
        {lede && <p className="mt-4 text-lg text-mist-600 [.surface-dark_&]:text-mist-400">{lede}</p>}
      </div>
      {action && <div className="shrink-0">{action}</div>}
    </div>
  );
}

/** Dark title band used at the top of inner pages (About, Events, Partner…). */
export function PageHeader({ title, lede, children }: { title: string; lede?: ReactNode; children?: ReactNode }) {
  return (
    <header className="surface-dark pb-14 pt-32 md:pb-20 md:pt-44">
      <Container>
        <h1 className="max-w-4xl text-4xl">{title}</h1>
        {lede && <p className="mt-5 max-w-2xl text-lg text-mist-400">{lede}</p>}
        {children && <div className="mt-8">{children}</div>}
      </Container>
    </header>
  );
}

const badgeTones = {
  neutral: 'bg-ink/[0.07] text-ink [.surface-dark_&]:bg-ivory/15 [.surface-dark_&]:text-ivory',
  gold: 'bg-gold/25 text-gold-700 [.surface-dark_&]:bg-gold/20 [.surface-dark_&]:text-gold-300',
  success: 'bg-success-soft text-success',
  warning: 'bg-warning-soft text-warning',
  danger: 'bg-danger-soft text-danger',
} as const;

export function Badge({ tone = 'neutral', children, className }: { tone?: keyof typeof badgeTones; children: ReactNode; className?: string }) {
  return (
    <span className={cn('inline-flex items-center rounded-full px-2.5 py-0.5 text-xs font-semibold', badgeTones[tone], className)}>
      {children}
    </span>
  );
}
