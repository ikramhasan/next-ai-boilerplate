"use client";

import { useChatApp } from "@/components/chat/chat-app-provider";
import { RedeemCode } from "@/components/gifts/redeem-code";
import { redeemGiftAction } from "@/lib/gifts/actions";

/** Redeems a code and brings the sidebar's credit meter up to date. */
export function RedeemForm() {
  const { credits } = useChatApp();
  return (
    <RedeemCode
      onRedeem={async (code) => {
        const result = await redeemGiftAction({ code });
        if (result.ok) {
          void credits.refresh();
        }
        return result;
      }}
    />
  );
}
