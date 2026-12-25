import { GiftView } from "@/components/gifts/gift-view";
import { RedeemCode } from "@/components/gifts/redeem-code";
import type { StoryFile } from "@/components/storyboard/types";
import type { ActionResult } from "@/lib/auth/action";
import type { GiftPreview } from "@/lib/gifts/store";

const CREDITS = 500_000_000;

type Redeemed = ActionResult<{ creditMicros: number }>;

function Gift({
  gift = { ok: true, creditMicros: CREDITS },
  signedIn = false,
  outcome = { ok: true, data: { creditMicros: CREDITS } },
}: {
  gift?: GiftPreview;
  signedIn?: boolean;
  outcome?: Redeemed;
}) {
  return (
    <GiftView
      gift={gift}
      signedIn={signedIn}
      signUpHref="/sign-up"
      signInHref="/sign-in"
      onRedeem={async () => outcome}
    />
  );
}

export const stories: StoryFile = {
  description:
    "A gift link opened (`/redeem/<code>`): what it is worth and one button, or why it gives nothing. And the field for a typed code, under Settings → Usage.",
  layout: "fullscreen",
  stories: [
    { name: "Signed out", render: () => <Gift /> },
    { name: "Signed in", render: () => <Gift signedIn /> },
    {
      name: "Refused on redeeming",
      render: () => (
        <Gift
          signedIn
          outcome={{
            ok: false,
            status: 400,
            error:
              "This code can’t be used. It may be mistyped, expired or used up.",
          }}
        />
      ),
    },
    {
      name: "Unusable code",
      render: () => <Gift gift={{ ok: false, reason: "unusable" }} />,
    },
    {
      name: "Too many opened",
      render: () => <Gift gift={{ ok: false, reason: "busy" }} />,
    },
    {
      name: "Already used",
      render: () => <Gift signedIn gift={{ ok: false, reason: "already" }} />,
    },
    {
      name: "Field",
      layout: "padded",
      render: () => (
        <RedeemCode
          defaultOpen
          onRedeem={async () => ({
            ok: false,
            status: 400,
            error:
              "This code can’t be used. It may be mistyped, expired or used up.",
          })}
        />
      ),
    },
  ],
};
