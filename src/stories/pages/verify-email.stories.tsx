import { VerifyEmailView } from "@/components/auth/verify-email-view";
import type { StoryFile } from "@/components/storyboard/types";

export const stories: StoryFile = {
  description: "Where the confirmation link lands.",
  layout: "fullscreen",
  stories: [
    { name: "Verified", render: () => <VerifyEmailView status="verified" /> },
    { name: "Expired", render: () => <VerifyEmailView status="expired" /> },
    { name: "Invalid", render: () => <VerifyEmailView status="invalid" /> },
  ],
};
