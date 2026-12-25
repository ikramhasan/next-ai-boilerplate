import type { Metadata, Viewport } from "next";
import { Geist, Noto_Sans_Bengali } from "next/font/google";
import { notFound } from "next/navigation";
import { locale as localeParam } from "next/root-params";
import { getTranslations } from "next-intl/server";
import { Suspense } from "react";
import { Analytics } from "@/components/analytics/analytics";
import { MarketingShell } from "@/components/marketing/marketing-shell";
import { ThemeScript } from "@/components/theme-script";
import { siteConfig } from "@/config/site";
import { isLocale, LOCALES } from "@/i18n/config";
import { analyticsConfig } from "@/lib/analytics/config";
import { siteUrl } from "@/lib/site/urls";
import "../../marketing.css";

/*
 * The public site's own document, beside the app's (`app/[locale]/`): its
 * own small stylesheet, no client providers and no messages in the browser.
 * Text is rendered on the server; a client component here gets its words as
 * props. Pages are fully static: nothing may read the request.
 */

/*
 * Not the app layout's variable names: with equal options both would share
 * one font stylesheet, and every public page would preload the app's
 * monospace font too. Code here is in the system's.
 */
const siteSans = Geist({ variable: "--font-site-sans", subsets: ["latin"] });

const siteBengali = Noto_Sans_Bengali({
  variable: "--font-site-bengali",
  subsets: ["bengali"],
  preload: false,
});

export function generateStaticParams() {
  return LOCALES.map((locale) => ({ locale }));
}

export async function generateMetadata(): Promise<Metadata> {
  const t = await getTranslations("marketing");
  return {
    metadataBase: new URL(siteUrl()),
    title: {
      default: siteConfig.name,
      template: `%s · ${siteConfig.name}`,
    },
    description: t("home.description"),
    applicationName: siteConfig.name,
  };
}

export const viewport: Viewport = {
  viewportFit: "cover",
  themeColor: [
    { media: "(prefers-color-scheme: light)", color: "#f5f5f5" },
    { media: "(prefers-color-scheme: dark)", color: "#060607" },
  ],
};

export default async function MarketingLayout({
  children,
}: LayoutProps<"/[locale]">) {
  const locale = await localeParam();
  if (!isLocale(locale)) {
    notFound();
  }
  const analytics = analyticsConfig();
  return (
    // The theme script changes `class`/`style` on <html> before hydration.
    <html
      lang={locale}
      className={`${siteSans.variable} ${siteBengali.variable} antialiased`}
      suppressHydrationWarning
    >
      <head>
        <ThemeScript />
      </head>
      <body className="flex min-h-dvh flex-col">
        <MarketingShell>{children}</MarketingShell>
        {analytics ? (
          <Suspense fallback={null}>
            <Analytics config={analytics} />
          </Suspense>
        ) : null}
      </body>
    </html>
  );
}
