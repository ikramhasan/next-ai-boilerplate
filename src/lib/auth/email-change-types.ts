/*
 * What the email-change actions answer (`email-change-actions.ts`).
 * Client-safe: types only.
 */

/** Which code the user is asked for, and where it went. */
export type EmailChangeStep = {
  stage: "current" | "new";
  sentTo: string;
};

export type EmailChangeProgress =
  /** A code was sent: ask for it. */
  | { kind: "code"; step: EmailChangeStep }
  /** The address changed. */
  | { kind: "done"; email: string }
  /** The request ended (expired, out of tries): start over, saying why. */
  | { kind: "restart"; error: string };
