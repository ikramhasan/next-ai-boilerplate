"use client";

import { createContext, use } from "react";

/*
 * Whether this deployment sells plans, for the chat's "out of credits"
 * block (it offers the way out). Its own small context so the message
 * components, which also render a shared chat and an admin's view, do not
 * pull in the app's chat machinery to ask. False unless the app shell
 * provides it (`ChatAppProvider`): nobody is asked to buy anything in
 * someone else's view of a chat.
 */
export const PlansAvailableContext = createContext(false);

export function usePlansAvailable(): boolean {
  return use(PlansAvailableContext);
}
