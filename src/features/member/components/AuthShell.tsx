import type { ReactNode } from 'react';
import { Container } from '@/components/ui';

interface Props {
  title: string;
  /** One or two sentences under the title. */
  lede?: ReactNode;
  /** Short reassurance shown beside the form on wide screens and under it on phones. */
  aside?: ReactNode;
  children: ReactNode;
}

/**
 * The frame for sign-in, join and password screens: a quiet ivory page, the heading on the
 * left, the form on a white panel. Clears the fixed 4.5rem header.
 */
export function AuthShell({ title, lede, aside, children }: Props) {
  return (
    <div className="surface-light on-light pb-20 pt-28 md:pb-28 md:pt-36">
      <Container>
        <div className="grid gap-10 lg:grid-cols-[minmax(0,5fr)_minmax(0,6fr)] lg:gap-20">
          <div className="max-w-xl lg:pt-4">
            <h1 className="text-4xl">{title}</h1>
            {lede && <div className="mt-5 text-lg text-mist-600">{lede}</div>}
            {aside && <div className="mt-10 hidden border-t border-ink/10 pt-8 text-sm leading-6 text-mist-600 lg:block">{aside}</div>}
          </div>
          <div className="w-full max-w-xl">
            <div className="rounded-control border border-ink/10 bg-white p-6 sm:p-8">{children}</div>
            {aside && <div className="mt-8 text-sm leading-6 text-mist-600 lg:hidden">{aside}</div>}
          </div>
        </div>
      </Container>
    </div>
  );
}

/** A link styled for use inside forms on light surfaces. */
export const inlineLink = 'font-semibold text-gold-700 underline underline-offset-4 hover:text-ink';
