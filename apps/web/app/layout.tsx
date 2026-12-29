import type { Metadata, Viewport } from 'next';
import { headers } from 'next/headers';
import { NextIntlClientProvider } from 'next-intl';
import { getLocale } from 'next-intl/server';
import type { ReactNode } from 'react';
import { directionOf } from '@kf/i18n';
import { LIGHT, DARK } from '@kf/tokens';
import './globals.css';

export const metadata: Metadata = {
  title: { default: 'KinderFlow', template: '%s · KinderFlow' },
  robots: { index: false, follow: false },
};

export const viewport: Viewport = {
  viewportFit: 'cover',
  themeColor: [
    { media: '(prefers-color-scheme: light)', color: LIGHT['bg-surface'] },
    { media: '(prefers-color-scheme: dark)', color: DARK['bg-surface'] as string },
  ],
};

/**
 * Sets the theme before first paint: the saved choice, else the system's
 * (Design §2.2). Runs inline because waiting for hydration flashes light; the nonce allows it.
 */
const THEME_SCRIPT = `try{var t=localStorage.getItem('kf-theme');if(t==='dark'||(!t&&matchMedia('(prefers-color-scheme: dark)').matches))document.documentElement.classList.add('dark')}catch(e){}`;

export default async function RootLayout({ children }: { children: ReactNode }) {
  const locale = await getLocale();
  const nonce = (await headers()).get('x-nonce') ?? undefined;
  return (
    <html lang={locale} dir={directionOf(locale)} suppressHydrationWarning>
      <head>
        <script
          nonce={nonce}
          suppressHydrationWarning
          dangerouslySetInnerHTML={{ __html: THEME_SCRIPT }}
        />
      </head>
      <body>
        <NextIntlClientProvider>{children}</NextIntlClientProvider>
      </body>
    </html>
  );
}
