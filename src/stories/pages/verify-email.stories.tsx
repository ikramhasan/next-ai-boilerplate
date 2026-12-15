import { VerifyEmailView } from "@/components/auth/verify-email-view";
import type { StoryFile } from "@/components/storyboard/types";

export const stories: StoryFile = {
  description: "Where the confirmation link lands.",
  layout: "fullscreen",
  stories: [
    { name: "Verified", render: () => <VerifyEmailView status="verified" /> },
    { name: "Expired", render: () => <VerifyEmailView status="expired" /> },
    { name: "Invalid", render: () => <VerifyEmailView status="invalid" /> },
    {
      name: "Verified, with a return path",
      render: () => (
        <VerifyEmailView
          status="verified"
          returnPath="/share/0b4f2c4e-1d1a-4c55-9d7b-3a1f8f0e2c11"
        />
      ),
    },
  ],
};
