import type { Metadata, Viewport } from "next";
import { Geist, Geist_Mono, Noto_Sans_Bengali } from "next/font/google";
import { notFound } from "next/navigation";
import { locale as localeParam } from "next/root-params";
import { NextIntlClientProvider } from "next-intl";
import { getTranslations } from "next-intl/server";
import { Suspense } from "react";
import { Analytics } from "@/components/analytics/analytics";
import { Providers } from "@/components/providers";
import { ThemeScript } from "@/components/theme-script";
import { siteConfig } from "@/config/site";
import { env } from "@/env";
import { isLocale, LOCALES } from "@/i18n/config";
import { clientMessages } from "@/i18n/messages";
import { analyticsConfig } from "@/lib/analytics/config";
import "../globals.css";

const geistSans = Geist({
  variable: "--font-geist-sans",
  subsets: ["latin"],
});

const geistMono = Geist_Mono({
  variable: "--font-geist-mono",
  subsets: ["latin"],
});

// Geist has no Bengali letters: the browser takes them from this font, one
// glyph at a time, and only downloads it when a page has some.
const notoBengali = Noto_Sans_Bengali({
  variable: "--font-bengali",
  subsets: ["bengali"],
  preload: false,
});

/** One static shell per language: the locale is known at build time. */
export function generateStaticParams() {
  return LOCALES.map((locale) => ({ locale }));
}

export async function generateMetadata(): Promise<Metadata> {
  const t = await getTranslations("metadata");
  return {
    metadataBase: new URL(env.NEXT_PUBLIC_APP_URL),
    title: {
      default: siteConfig.name,
      template: `%s · ${siteConfig.name}`,
    },
    description: t("description"),
    // The app is not for search engines; the public site is
    // (`app/(marketing)/`), and the pages where one signs in or up.
    robots: { index: false },
  };
}

export const viewport: Viewport = {
  // Content under the notch is padded with safe-area insets; the on-screen
  // keyboard shrinks the layout so the composer stays above it.
  viewportFit: "cover",
  interactiveWidget: "resizes-content",
  themeColor: [
    { media: "(prefers-color-scheme: light)", color: "#f5f5f5" },
    { media: "(prefers-color-scheme: dark)", color: "#060607" },
  ],
};

export default async function RootLayout({
  children,
}: LayoutProps<"/[locale]">) {
  const locale = await localeParam();
  // Only the proxy's rewrites reach a valid locale; anything else is a URL
  // that bypassed it (`/api/unknown`).
  if (!isLocale(locale)) {
    notFound();
  }
  const analytics = analyticsConfig();
  return (
    // The theme script changes `class`/`style` on <html> before hydration.
    <html
      lang={locale}
      className={`${geistSans.variable} ${geistMono.variable} ${notoBengali.variable} h-full antialiased`}
      suppressHydrationWarning
    >
      <head>
        <ThemeScript />
      </head>
      <body className="flex min-h-full flex-col">
        <NextIntlClientProvider
          locale={locale}
          messages={clientMessages(locale)}
          timeZone="UTC"
        >
          <Providers>{children}</Providers>
          {analytics ? (
            <Suspense fallback={null}>
              <Analytics config={analytics} />
            </Suspense>
          ) : null}
        </NextIntlClientProvider>
      </body>
    </html>
  );
}
