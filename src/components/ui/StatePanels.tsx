import type { ReactNode } from 'react';
import { cn } from '@/lib/utils';
import { Button, ButtonLink } from './Button';
import { Seo } from './Seo';

interface PanelProps {
  title: string;
  children?: ReactNode;
  action?: ReactNode;
  className?: string;
}

function Panel({
  title,
  children,
  action,
  className,
  role,
  headingLevel = 2,
}: PanelProps & { role?: 'alert' | 'status'; headingLevel?: 1 | 2 }) {
  const Heading = headingLevel === 1 ? 'h1' : 'h2';
  return (
    <div role={role} className={cn('mx-auto flex max-w-lg flex-col items-start gap-3 py-12', className)}>
      <Heading className="text-2xl">{title}</Heading>
      {children && <div className="text-mist-600 [.surface-dark_&]:text-mist-400">{children}</div>}
      {action && <div className="mt-2">{action}</div>}
    </div>
  );
}

/** Nothing here yet. Say what will appear and give the next step. */
export function EmptyState(props: PanelProps) {
  return <Panel {...props} />;
}

/** A request failed. Say what failed and offer the retry. */
export function ErrorState({ title = 'This did not load', children, onRetry, className }: Partial<PanelProps> & { onRetry?: () => void }) {
  return (
    <Panel
      role="alert"
      title={title}
      className={className}
      action={onRetry ? <Button variant="outline" onClick={onRetry}>Try again</Button> : undefined}
    >
      {children ?? 'Check your connection and try again.'}
    </Panel>
  );
}

export function NotAllowed() {
  return (
    <div className="container">
      <Seo title="No access" noindex />
      <Panel headingLevel={1} title="You do not have access to this page" action={<ButtonLink to="/" variant="outline">Go to the homepage</ButtonLink>}>
        Your account is signed in but is not set up for this area. If you need access, ask a ministry administrator.
      </Panel>
    </div>
  );
}

export function NotFound() {
  return (
    <div className="container">
      <Seo title="Page not found" noindex />
      <Panel headingLevel={1} title="Page not found" action={<ButtonLink to="/">Go to the homepage</ButtonLink>}>
        The address may be mistyped, or the page may have moved.
      </Panel>
    </div>
  );
}
