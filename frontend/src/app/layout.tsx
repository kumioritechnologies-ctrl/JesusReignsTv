import type { Metadata } from 'next';
import type { ReactNode } from 'react';
import '@fontsource-variable/hanken-grotesk';
import '@fontsource-variable/newsreader';
import { SiteFooter } from '@/components/layout/SiteFooter';
import { SiteHeader } from '@/components/layout/SiteHeader';
import { ToastHost } from '@/components/ui';
import { AppProviders } from '@/state/providers';
import './globals.css';

export const metadata: Metadata = {
  title: {
    default: 'Jesus Reigns TV — Prophetic teaching, ministry and community',
    template: '%s | Jesus Reigns TV',
  },
  description:
    'Jesus Reigns TV — prophetic teaching, ministry broadcasts and community with Yamkela Joseph.',
  icons: { icon: '/favicon.svg' },
};

export default function RootLayout({ children }: { children: ReactNode }) {
  return (
    <html lang="en">
      <body>
        <AppProviders>
          <SiteHeader />
          <main className="page-shell min-h-[70vh] py-8 sm:py-10">{children}</main>
          <SiteFooter />
          <ToastHost />
        </AppProviders>
      </body>
    </html>
  );
}
