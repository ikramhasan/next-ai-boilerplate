/*
 * The share dialog's lists of addresses, as messages of `sharing.outcomes`.
 */

/**
 * A list of addresses as a key of `sharing.outcomes` and its arguments:
 * "a@x.com", "a@x.com and b@y.com", "a@x.com, b@y.com and 2 others".
 */
export type EmailListMessage =
  | { key: "emailListOne"; values: { first: string } }
  | { key: "emailListTwo"; values: { first: string; second: string } }
  | {
      key: "emailListMore";
      values: { first: string; second: string; rest: number };
    };

export function emailListMessage(emails: readonly string[]): EmailListMessage {
  const [first = "", second] = emails;
  if (second === undefined) {
    return { key: "emailListOne", values: { first } };
  }
  if (emails.length === 2) {
    return { key: "emailListTwo", values: { first, second } };
  }
  return {
    key: "emailListMore",
    values: { first, second, rest: emails.length - 2 },
  };
}
