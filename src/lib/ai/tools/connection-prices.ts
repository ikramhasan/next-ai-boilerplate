import type { ToolkitAuthKind } from "@/lib/connections/types";
import type { ToolOperation } from "./tool-prices";

/*
 * Which price in `TOOL_PRICES` a call of a connected app's action has
 * (Composio's "managed app rates", https://composio.dev/pricing/platform).
 * Keys are Composio's toolkit slugs. An app moves between lists when
 * Composio's page says so.
 */

const PREMIUM = new Set([
  "blackbaud",
  "gong",
  "googleads",
  "googlephotos",
  "linkedin",
  "moneybird",
  "quickbooks",
  "reddit",
  "salesforce",
  "youtube",
  "zoho_books",
  "zoho_inventory",
  "zoho_invoice",
]);

const POPULAR = new Set([
  "confluence",
  "discordbot",
  "gmail",
  "googlecalendar",
  "googledrive",
  "googlesheets",
  "googlesuper",
  "hubspot",
  "jira",
  "microsoft_teams",
  "slack",
  "stack_exchange",
  "tiktok_ads",
  "trello",
]);

/**
 * The price of one call of an app's action. `authKind` is the catalogue's,
 * null for an app it does not list: priced like a managed one.
 */
export function appCallOperation(
  toolkit: string,
  authKind: ToolkitAuthKind | null,
): ToolOperation {
  const slug = toolkit.toLowerCase();
  // Google Maps costs from $0.01 whoever's key it runs on.
  if (slug === "google_maps") {
    return "composio.app-premium";
  }
  if (authKind === "credentials" || authKind === "none") {
    return "composio.app-own-key";
  }
  if (PREMIUM.has(slug)) {
    return "composio.app-premium";
  }
  return POPULAR.has(slug) ? "composio.app-popular" : "composio.app";
}
