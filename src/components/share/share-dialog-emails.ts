import { regexes } from "zod/v4/core";
import { normalizeShareEmail } from "@/lib/sharing/emails";

/*
 * The share dialog's address field, as pure functions: what the owner typed
 * or pasted becomes chips, each checked the way the server's action checks
 * it (`z.email()`, at most 254 characters), de-duplicated case-insensitively.
 * Invalid addresses stay as marked chips (never silently dropped); an
 * address that already has access is simply not added again.
 */

export type EmailChipStatus = "valid" | "invalid";

export interface EmailChip {
  /** Normalised (`normalizeShareEmail`); the key of the chip. */
  email: string;
  status: EmailChipStatus;
}

const MAX_EMAIL_LENGTH = 254;

/** Separators between addresses: commas, semicolons, whitespace. */
const SEPARATOR = /[\s,;]+/;

export function isValidShareEmail(email: string): boolean {
  return email.length <= MAX_EMAIL_LENGTH && regexes.email.test(email);
}

/**
 * The addresses in a typed or pasted text, in order. Mail clients copy
 * addresses as `Ada Lovelace <ada@example.com>`: the part in angle brackets
 * is the address, the name around it is dropped.
 */
export function splitEmails(text: string): string[] {
  const found: string[] = [];
  // A quoted display name may hold commas ("Turing, Alan" <alan@…>).
  const unquoted = text.replace(/"[^"]*"(?=\s*<)/g, " ");
  for (const segment of unquoted.split(/[,;\n]+/)) {
    const bracketed = [...segment.matchAll(/<([^<>]*)>/g)];
    if (bracketed.length > 0) {
      for (const match of bracketed) {
        found.push(match[1] ?? "");
      }
      continue;
    }
    found.push(...segment.split(SEPARATOR));
  }
  return found
    .map((part) => part.trim().replace(/^mailto:/i, ""))
    .filter((part) => part.length > 0);
}

/**
 * The chips after adding `text`: new addresses appended in order, each
 * once; an address already among the chips, or one that already has access
 * (`invited`), is not added.
 */
export function addEmailChips(
  chips: readonly EmailChip[],
  text: string,
  invited: ReadonlySet<string>,
): EmailChip[] {
  const next = [...chips];
  const seen = new Set(chips.map((chip) => chip.email));
  for (const raw of splitEmails(text)) {
    const email = normalizeShareEmail(raw);
    if (seen.has(email) || invited.has(email)) {
      continue;
    }
    seen.add(email);
    next.push({
      email,
      status: isValidShareEmail(email) ? "valid" : "invalid",
    });
  }
  return next;
}

/**
 * While typing: everything before the last separator becomes chips, the
 * rest stays in the field (`ada@exa` of `bob@example.com, ada@exa`).
 */
export function commitTyped(text: string): { done: string; rest: string } {
  const match = /[\s,;]+(?=[^\s,;]*$)/.exec(text);
  if (!match) {
    return { done: "", rest: text };
  }
  return {
    done: text.slice(0, match.index),
    rest: text.slice(match.index + match[0].length),
  };
}

/** The addresses a submission sends: the valid chips. */
export function sendableEmails(chips: readonly EmailChip[]): string[] {
  return chips
    .filter((chip) => chip.status === "valid")
    .map((chip) => chip.email);
}

/**
 * Why the chips cannot be sent, as a key of `sharing.invite.checks` and its
 * arguments: the component puts it into words.
 */
export type InviteMessage =
  | { key: "invalid"; values: { count: number } }
  | { key: "perRequest" | "maxRecipients"; values: { max: number } };

export type InviteCheck =
  | { ok: true; emails: string[] }
  /** `error: null`: nothing to send, and nothing to say about it. */
  | { ok: false; error: InviteMessage | null };

/**
 * Whether the chips can be sent, checked before asking the server: no
 * invalid address, at least one, at most `perRequest` of them, and no more
 * than `maxRecipients` people on the share in all.
 */
export function checkInvite(
  chips: readonly EmailChip[],
  recipients: number,
  limits: { perRequest: number; maxRecipients: number },
): InviteCheck {
  const invalid = chips.filter((chip) => chip.status === "invalid").length;
  if (invalid > 0) {
    return { ok: false, error: { key: "invalid", values: { count: invalid } } };
  }
  const emails = sendableEmails(chips);
  if (emails.length === 0) {
    return { ok: false, error: null };
  }
  if (emails.length > limits.perRequest) {
    return {
      ok: false,
      error: { key: "perRequest", values: { max: limits.perRequest } },
    };
  }
  if (recipients + emails.length > limits.maxRecipients) {
    return {
      ok: false,
      error: { key: "maxRecipients", values: { max: limits.maxRecipients } },
    };
  }
  return { ok: true, emails };
}
