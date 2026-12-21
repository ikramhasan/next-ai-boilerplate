"use client";

import { createContext, use, useSyncExternalStore } from "react";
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
 *
 * The context holds the store, not the offer: its value never changes, so
 * the offer arriving (the credit meter's server render seeds it as the page
 * hydrates) never reaches a part of the page still streaming in, which
 * React would then render on the client instead of hydrating.
 */
interface CreditOfferSource {
  subscribe(listener: () => void): () => void;
  creditOffer(): CreditOffer;
}

export const CreditOfferContext = createContext<CreditOfferSource | null>(null);

const noSubscribe = () => () => undefined;

export function useCreditOffer(): CreditOffer {
  const source = use(CreditOfferContext);
  return useSyncExternalStore(
    source?.subscribe ?? noSubscribe,
    () => source?.creditOffer() ?? null,
    () => null,
  );
}
