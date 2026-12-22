import "server-only";
import { asc, eq } from "drizzle-orm";
import { db } from "@/db/client";
import { type EmailDomainRuleKind, emailDomainRule } from "@/db/schema/admin";
import { ActionError } from "@/lib/auth/action";
import { type AdminContext, assertAdmin } from "@/lib/auth/session";
import { insertAdminEvent, requestOrigin } from "./audit";

/*
 * The admin's side of who may have an account (AGENTS.md "Who may have an
 * account"): domains allowed or blocked over the bundled disposable list
 * (`src/lib/auth/email-domains.ts` applies them). Each change and its
 * `admin_event` row are one transaction. Input is validated by the action.
 */

export interface EmailDomainRuleRow {
  domain: string;
  rule: EmailDomainRuleKind;
}

export async function listEmailDomainRules(
  admin: AdminContext,
): Promise<EmailDomainRuleRow[]> {
  assertAdmin(admin);
  return db
    .select({ domain: emailDomainRule.domain, rule: emailDomainRule.rule })
    .from(emailDomainRule)
    .orderBy(asc(emailDomainRule.domain));
}

/** Allow or block a domain, replacing its earlier rule. */
export async function setEmailDomainRule(
  admin: AdminContext,
  input: EmailDomainRuleRow,
): Promise<EmailDomainRuleRow> {
  assertAdmin(admin);
  const origin = await requestOrigin();
  return db.transaction(async (tx) => {
    const [previous] = await tx
      .select({ rule: emailDomainRule.rule })
      .from(emailDomainRule)
      .where(eq(emailDomainRule.domain, input.domain))
      .for("update");
    await tx
      .insert(emailDomainRule)
      .values(input)
      .onConflictDoUpdate({
        target: emailDomainRule.domain,
        set: { rule: input.rule },
      });
    await insertAdminEvent(tx, {
      admin,
      origin,
      action: "email_domain.set",
      details: { ...input, previousRule: previous?.rule ?? null },
    });
    return input;
  });
}

/** Leave the domain to the bundled list again. */
export async function removeEmailDomainRule(
  admin: AdminContext,
  input: { domain: string },
): Promise<{ removed: true }> {
  assertAdmin(admin);
  const origin = await requestOrigin();
  return db.transaction(async (tx) => {
    const [row] = await tx
      .delete(emailDomainRule)
      .where(eq(emailDomainRule.domain, input.domain))
      .returning({ rule: emailDomainRule.rule });
    if (!row) {
      throw new ActionError(404, "admin.errors.domainMissing");
    }
    await insertAdminEvent(tx, {
      admin,
      origin,
      action: "email_domain.remove",
      details: { domain: input.domain, rule: row.rule },
    });
    return { removed: true };
  });
}
