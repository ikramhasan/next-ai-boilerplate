import "server-only";
import { isDisposableEmailDomain } from "disposable-email-domains-js";
import { inArray } from "drizzle-orm";
import { db } from "@/db/client";
import { emailDomainRule } from "@/db/schema/admin";
import { domainAndParents } from "./email-domain-name";

/*
 * Which email domains may be used for an account (AGENTS.md "Who may have
 * an account"): not the throwaway-inbox services on the community list
 * bundled with the app (updated with the dependency; no address leaves the
 * server), unless an admin decided otherwise for the domain
 * (`email_domain_rule`, Admin → Settings). A rule covers subdomains, and
 * the most specific one wins. Read per call; no cache.
 */
export async function isEmailDomainRefused(email: string): Promise<boolean> {
  const domain = email.slice(email.lastIndexOf("@") + 1);
  const names = domainAndParents(domain);
  if (names.length === 0) {
    return false;
  }
  const rules = await db
    .select({ domain: emailDomainRule.domain, rule: emailDomainRule.rule })
    .from(emailDomainRule)
    .where(inArray(emailDomainRule.domain, names));
  // `names` runs from the most to the least specific.
  for (const name of names) {
    const rule = rules.find((row) => row.domain === name)?.rule;
    if (rule) {
      return rule === "block";
    }
  }
  return isDisposableEmailDomain(names[0] ?? "");
}
