"use client";

import { createContext, use } from "react";
import type { CreditOffer } from "@/lib/credits/plan";

/*
 * The way out this user is offered when their credits run out, for the
 * chat's "out of credits" block: plans for someone on the Free plan, a
 * credit pack for a paying subscriber, nothing where nothing is sold. Its
 * own small context so the message components, which also render a
 * shared chat and an admin's view, do not pull in the app's chat
 * machinery to ask. Null unless the app shell provides it
 * (`ChatAppProvider`): nobody is asked to buy anything in someone else's
 * view of a chat.
 */
export const CreditOfferContext = createContext<CreditOffer>(null);

export function useCreditOffer(): CreditOffer {
  return use(CreditOfferContext);
}
