import { ReferralView } from "@/components/auth/referral-view";
import type { StoryFile } from "@/components/storyboard/types";

const CREDITS = 500_000_000;

export const stories: StoryFile = {
  description:
    "An invite link opened (`/i/<code>`): who sent it, what it is worth, and one button.",
  layout: "fullscreen",
  stories: [
    {
      name: "Default",
      render: () => <ReferralView name="Sara" creditMicros={CREDITS} />,
    },
    {
      name: "Signed in",
      render: () => (
        <ReferralView name="Sara" creditMicros={CREDITS} signedIn />
      ),
    },
    {
      name: "Name that cannot be shown",
      render: () => <ReferralView name="" creditMicros={CREDITS} />,
    },
    {
      name: "Worst case",
      render: () => (
        <ReferralView
          name="Wolfeschlegelsteinhausenberger"
          creditMicros={CREDITS * 200}
        />
      ),
    },
  ],
};
