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
      /** Passkeys outlive a password reset: one may not be the owner's. */
      hasPasskeys: boolean;
    }
  /** Not a link of ours, or one that ran out. */
  | { status: "invalid" };
