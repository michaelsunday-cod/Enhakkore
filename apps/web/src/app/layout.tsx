import type { Metadata, Viewport } from 'next';
import { preload } from 'react-dom';
import { DEFAULT_THEME } from '@enhakkore/shared';
import { colourBootScript } from '@enhakkore/design-tokens/web-theme';
import { getSite } from '@/lib/site';
import { NiaHost } from '@/components/nia/NiaHost';
import { ThemeSync } from '@/components/site/ThemeSync';
import { SessionProvider } from '@/lib/session';
import { EmailConfirmSheetHost } from '@/components/auth/EmailConfirmSheet';
import { ReauthSheetHost } from '@/components/auth/ReauthSheet';
import { OnboardingGate } from '@/components/auth/OnboardingGate';
import { MessageBuzz } from '@/components/layout/MessageBuzz';
import { NearbyAgent } from '@/components/nearby/NearbyAgent';
import { NativeAgent } from '@/components/native/NativeAgent';
import { PushSync } from '@/components/site/PushSync';
import { ApiWarmup } from '@/components/site/ApiWarmup';
import { PageTransition } from '@/components/site/PageTransition';
import { BrandIntro } from '@/components/site/BrandIntro';
import { KeyboardSafe } from '@/components/site/KeyboardSafe';
import { NavTrail } from '@/components/site/NavTrail';
import { Suspense } from 'react';
import { API_URL } from '@/lib/api';
import { AskSheetHost } from '@/components/ui/AskSheet';
import { HeldPostSheetHost } from '@/components/moderation/HeldPostSheet';
import './fonts.css';
import './globals.css';
import './themes.css';

/** The site's typeface, Latin letters, asked for with the page itself so text appears in it at once (see fonts.css). */
const PRELOADED_FONTS = ['/fonts/schibsted-grotesk/schibsted-grotesk-latin.woff2'];

/** Only an icon the owner has set shows on browser tabs: the default setting still names the retired E mark, and no favicon stands in for it (owner's instruction). */
const ownTabIcon = (saved: string) => (saved && !/\/favicon-32\.png$/.test(saved) ? [{ url: saved }] : undefined);

/** Title, description and icon come from the control centre (Settings → Brand and SEO). */
export async function generateMetadata(): Promise<Metadata> {
  const { settings } = await getSite();
  return {
    metadataBase: new URL(process.env.SITE_URL ?? 'https://enhakkore-one.vercel.app'),
    title: { default: settings.seo.title, template: `%s · ${settings.brand.shortName}` },
    description: settings.seo.description,
    keywords: settings.seo.keywords,
    openGraph: {
      title: settings.seo.title,
      description: settings.seo.description,
      type: 'website',
      siteName: settings.brand.name,
      images: [{ url: settings.homepage.hero.imageUrl }],
    },
    icons: { icon: ownTabIcon(settings.brand.faviconUrl), apple: '/brand/refined/enhakkore-icon-180.png' },
  };
}

export const viewport: Viewport = {
  // The default theme's pages. ThemeSync changes it with the person's theme.
  themeColor: [
    { media: '(prefers-color-scheme: light)', color: '#f6f6f6' },
    { media: '(prefers-color-scheme: dark)', color: '#1B1C1E' },
  ],
  width: 'device-width',
  initialScale: 1,
  viewportFit: 'cover',
  // Android: the page shrinks to the space above the keyboard instead of being covered by it.
  interactiveWidget: 'resizes-content',
};

export default async function RootLayout({ children }: { children: React.ReactNode }) {
  for (const href of PRELOADED_FONTS) preload(href, { as: 'font', type: 'font/woff2', crossOrigin: '' });
  const { themes, nia } = await getSite();
  return (
    // data-scroll-behavior: the page scrolls smoothly (globals.css), and this tells Next.js to switch
    // that off while it moves between pages, as Next.js 15 did on its own.
    <html lang="en" data-palette={DEFAULT_THEME} data-scroll-behavior="smooth" suppressHydrationWarning>
      <head>
        {/* The person's own theme, before anything is painted. */}
        <script dangerouslySetInnerHTML={{ __html: colourBootScript(themes) }} />
      </head>
      <body>
        {/* First, so it covers the page from the very first paint. */}
        <BrandIntro />
        {/* Keyboard users reach the content without walking the whole nav. */}
        <a
          href="#main"
          className="sr-only focus:not-sr-only focus:fixed focus:left-4 focus:top-4 focus:z-[100] focus:rounded-[var(--radius-field)] focus:bg-ink focus:px-5 focus:py-3 focus:text-sm focus:font-semibold focus:text-white"
        >
          Skip to content
        </a>
        {/* Open the connection to the API early: most pages talk to it straight away. */}
        <link rel="preconnect" href={new URL(API_URL).origin} crossOrigin="anonymous" />
        <link rel="dns-prefetch" href={new URL(API_URL).origin} />
        <ApiWarmup />
        <KeyboardSafe />
        <Suspense fallback={null}><NavTrail /></Suspense>
        <Suspense fallback={null}><PageTransition /></Suspense>
        <SessionProvider>
          <ThemeSync />
          <OnboardingGate />
          <MessageBuzz />
          <NearbyAgent />
          <NativeAgent />
          <PushSync />
          <NiaHost enabled={nia?.enabled !== false}>{children}</NiaHost>
          <ReauthSheetHost />
          <EmailConfirmSheetHost />
        </SessionProvider>
        <AskSheetHost />
        <HeldPostSheetHost />
      </body>
    </html>
  );
}
