import type { ConnectionCardItem } from "@/components/connections/connection-card";

/*
 * Catalogue rows for the connections stories: real-looking apps, the
 * library's worst cases (the longest name and description the provider
 * has, non-Latin text, emoji, no logo, a logo that fails to load) and
 * every status.
 */

/*
 * Logos are drawn here as data-URI SVGs (the storyboard's CSP allows
 * `data:`): stories never reach the network, so `e2e/storyboard.spec.ts`
 * does not depend on the provider's logo host being up.
 */
const LOGO_COLORS: Record<string, string> = {
  gmail: "#EA4335",
  googledocs: "#4285F4",
  googlecalendar: "#1A73E8",
  github: "#181717",
  slack: "#4A154B",
  notion: "#000000",
  hackernews: "#FF6600",
  linear: "#5E6AD2",
  figma: "#F24E1E",
  chatwork: "#E50012",
  unbreakable: "#0F766E",
  openweathermap: "#EB6E4B",
};

/** A local stand-in logo: the app's first letter on its colour. */
export function fixtureLogo(slug: string): string {
  const color = LOGO_COLORS[slug] ?? "#64748B";
  const letter = (slug[0] ?? "?").toUpperCase();
  const svg = `<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 48 48"><rect width="48" height="48" rx="12" fill="${color}"/><text x="24" y="32" font-family="system-ui,sans-serif" font-size="24" font-weight="700" fill="#fff" text-anchor="middle">${letter}</text></svg>`;
  return `data:image/svg+xml,${encodeURIComponent(svg)}`;
}

const logo = fixtureLogo;

/**
 * A logo URL that always fails, to show the initials fallback. A broken
 * `data:` image logs nothing to the console in Chromium (a failed network
 * request would).
 */
export const BROKEN_LOGO = "data:image/png;base64,broken";

export const LONGEST_NAME =
  "Northwind Distributed Manufacturing Resource Planning Suite";

const LONGEST_DESCRIPTION =
  "Enterprise resource planning for distributed manufacturing teams: purchase orders, bills of materials, multi-warehouse inventory with lot and serial tracking, quality inspections, supplier scorecards, demand forecasting, production scheduling across plants and shifts, landed-cost calculation, intercompany transfers, consolidated financial reporting in several currencies, and an audit trail for every document. Integrates with shipping carriers, e-commerce storefronts, payroll providers and tax engines; exposes webhooks for every state change and a reporting API for business intelligence tools. Role-based access control, single sign-on and per-site data residency are included on every plan, and sandboxes can be cloned from production for testing.";

function app(
  slug: string,
  name: string,
  description: string,
  status: ConnectionCardItem["status"] = "not-connected",
  logoUrl: string | null = logo(slug),
): ConnectionCardItem {
  return { slug, name, description, logoUrl, status };
}

export const CONNECTION_ITEMS: ConnectionCardItem[] = [
  app(
    "gmail",
    "Gmail",
    "Gmail is Google’s email service, featuring spam protection, search functions, and seamless integration with other G Suite apps for productivity",
    "connected",
  ),
  app(
    "googledocs",
    "Google Docs",
    "Google Docs is a cloud-based word processor with real-time collaboration, version history, and integration with other Google Workspace apps",
  ),
  app(
    "googlecalendar",
    "Google Calendar",
    "Google Calendar is a time management tool providing scheduling features, event reminders, and integration with email and other apps for streamlined organization",
    "connected",
  ),
  app(
    "github",
    "GitHub",
    "GitHub is a code hosting platform for version control and collaboration, offering Git-based repository management, issue tracking, and continuous integration features",
  ),
  app(
    "slack",
    "Slack",
    "Slack is a channel-based messaging platform. With Slack, people can work together more effectively, connect all their software tools and services, and find the information they need to do their best work",
  ),
  app(
    "notion",
    "Notion",
    "Notion centralizes notes, docs, wikis, and tasks in a unified workspace, letting teams build custom workflows for collaboration and knowledge management",
  ),
  app(
    "hackernews",
    "Hacker News",
    "Hacker News is a social news website focusing on computer science and entrepreneurship",
    "ready",
  ),
  app(
    "linear",
    "Linear",
    "Linear is a streamlined issue tracking and project planning tool for modern teams, featuring fast workflows, keyboard shortcuts, and GitHub integrations",
  ),
  app(
    "figma",
    "Figma",
    "Figma is a collaborative interface design tool for teams",
  ),
];

export const WORST_CASE_ITEMS: ConnectionCardItem[] = [
  app("northwind", LONGEST_NAME, LONGEST_DESCRIPTION, "connected", null),
  app(
    "chatwork",
    "チャットワーク",
    "ビジネスチャットツール。タスク管理、ファイル共有、ビデオ通話をひとつに。",
  ),
  app(
    "balancos",
    "Balanços.AI MCP 📊🚀",
    "Análise de balanços e demonstrações financeiras de empresas brasileiras 🇧🇷",
    "not-connected",
    BROKEN_LOGO,
  ),
  app("x", "X", "", "ready", null),
  app(
    "unbreakable",
    "Supercalifragilisticexpialidocious_Integration_Connector_v2",
    "https://example.com/an/extremely/long/unbreakable/url/that/should/wrap/anywhere/instead/of/overflowing/the/card/abcdefghijklmnopqrstuvwxyz0123456789",
  ),
  app(
    "openweathermap",
    "OpenWeatherMap",
    "Current weather, forecasts and historical weather data for any location",
    "ready",
  ),
];
