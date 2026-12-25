import type { Locale } from "./config";
import bnAdmin from "./messages/bn/admin.json";
import bnAuth from "./messages/bn/auth.json";
import bnChat from "./messages/bn/chat.json";
import bnCommon from "./messages/bn/common.json";
import bnConnections from "./messages/bn/connections.json";
import bnEmail from "./messages/bn/email.json";
import bnErrors from "./messages/bn/errors.json";
import bnGifts from "./messages/bn/gifts.json";
import bnMarketing from "./messages/bn/marketing.json";
import bnMetadata from "./messages/bn/metadata.json";
import bnReferrals from "./messages/bn/referrals.json";
import bnSettings from "./messages/bn/settings.json";
import bnSharing from "./messages/bn/sharing.json";
import bnShell from "./messages/bn/shell.json";
import bnUi from "./messages/bn/ui.json";
import bnUsage from "./messages/bn/usage.json";
import enAdmin from "./messages/en/admin.json";
import enAuth from "./messages/en/auth.json";
import enChat from "./messages/en/chat.json";
import enCommon from "./messages/en/common.json";
import enConnections from "./messages/en/connections.json";
import enEmail from "./messages/en/email.json";
import enErrors from "./messages/en/errors.json";
import enGifts from "./messages/en/gifts.json";
import enMarketing from "./messages/en/marketing.json";
import enMetadata from "./messages/en/metadata.json";
import enReferrals from "./messages/en/referrals.json";
import enSettings from "./messages/en/settings.json";
import enSharing from "./messages/en/sharing.json";
import enShell from "./messages/en/shell.json";
import enUi from "./messages/en/ui.json";
import enUsage from "./messages/en/usage.json";

/*
 * Every string the app shows, per language, in ICU message format
 * (`{count, plural, one {# credit} other {# credits}}`). English is the
 * source: its shape is the type every other language must match
 * (`messages.test.ts` checks the keys and the placeholders both ways).
 *
 * Server-only in full: the browser gets `clientMessages`, which leaves out
 * `admin` and `usage` (admin UI text reaches admins only, through the
 * admin layout: `adminClientMessages`), `email`, and `marketing` (the public
 * site renders on the server alone).
 */

const en = {
  admin: enAdmin,
  auth: enAuth,
  chat: enChat,
  common: enCommon,
  connections: enConnections,
  email: enEmail,
  errors: enErrors,
  marketing: enMarketing,
  metadata: enMetadata,
  gifts: enGifts,
  referrals: enReferrals,
  settings: enSettings,
  sharing: enSharing,
  shell: enShell,
  ui: enUi,
  usage: enUsage,
};

export type Messages = typeof en;

const bn: Messages = {
  admin: bnAdmin,
  auth: bnAuth,
  chat: bnChat,
  common: bnCommon,
  connections: bnConnections,
  email: bnEmail,
  errors: bnErrors,
  marketing: bnMarketing,
  metadata: bnMetadata,
  gifts: bnGifts,
  referrals: bnReferrals,
  settings: bnSettings,
  sharing: bnSharing,
  shell: bnShell,
  ui: bnUi,
  usage: bnUsage,
};

export const MESSAGES: Record<Locale, Messages> = { en, bn };

/** What every page may send to the browser. */
export function clientMessages(locale: Locale) {
  const {
    admin: _admin,
    usage: _usage,
    email: _email,
    marketing: _marketing,
    ...rest
  } = MESSAGES[locale];
  return rest;
}

/**
 * Everything the browser may need in admin UI: for admins only (the admin
 * layout after the gate, an admin's chat pages), and the storyboard.
 */
export function adminClientMessages(locale: Locale) {
  const { email: _email, ...rest } = MESSAGES[locale];
  return rest;
}

declare module "next-intl" {
  interface AppConfig {
    Locale: Locale;
    Messages: Messages;
  }
}
