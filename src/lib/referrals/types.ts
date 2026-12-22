/** One person on an inviter's page (`listReferrals`). */
export interface ReferralListItem {
  id: string;
  /** First name; null before they join, and once their account is gone. */
  name: string | null;
  /** Masked once they joined; as typed while only invited. */
  email: string | null;
  /** `none`: they subscribed, but the payment was returned. */
  state: "invited" | "joined" | "pending" | "rewarded" | "none";
  /** What the inviter gets, or got, for them. */
  creditMicros: number;
  /** ISO time the credits arrive, while they wait for the hold. */
  dueAt: string | null;
  at: string;
}
