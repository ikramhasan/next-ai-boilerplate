"use client";

import type { ComponentProps } from "react";
import { GiftView } from "@/components/gifts/gift-view";
import { redeemGiftAction } from "@/lib/gifts/actions";

/** Wires the gift page's button to the server action. */
export function GiftForm({
  code,
  ...props
}: Omit<ComponentProps<typeof GiftView>, "onRedeem"> & { code: string }) {
  return <GiftView {...props} onRedeem={() => redeemGiftAction({ code })} />;
}
