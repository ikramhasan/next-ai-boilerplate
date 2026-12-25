import type { DeviceName } from "@/lib/auth/device-name";

/** What the page behind a new sign-in email's link shows. Client-safe. */
export type SignInAlert =
  | {
      status: "open";
      devices: (DeviceName & { id: string; at: Date; current: boolean })[];
    }
  | {
      /** Signed out through the link. */
      status: "ended";
      hasPassword: boolean;
      /** A passkey was added since: it would let them back in. */
      passkeyAdded: boolean;
    }
  /** Not a link of ours, or one that ran out. */
  | { status: "invalid" };
