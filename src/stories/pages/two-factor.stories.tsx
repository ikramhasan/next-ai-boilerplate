import { TwoFactorView } from "@/components/auth/two-factor-view";
import type { StoryFile } from "@/components/storyboard/types";
import { fail, hang } from "@/stories/pages/auth-story-helpers";

function Authenticator() {
  return (
    <TwoFactorView
      onVerifyTotp={fail("That code is not correct.")}
      onVerifyBackupCode={hang}
    />
  );
}

function BackupCode() {
  return (
    <TwoFactorView
      defaultMode="backup"
      onVerifyTotp={hang}
      onVerifyBackupCode={fail("That backup code is not correct.")}
    />
  );
}

function Locked() {
  return (
    <TwoFactorView
      defaultError="Too many incorrect codes. Wait a few minutes and try again."
      onVerifyTotp={hang}
      onVerifyBackupCode={hang}
    />
  );
}

export const stories: StoryFile = {
  description:
    "The second sign-in step for accounts with two-factor authentication: an authenticator code, or a one-time backup code.",
  layout: "fullscreen",
  stories: [
    { name: "Authenticator code", render: Authenticator },
    { name: "Backup code", render: BackupCode },
    { name: "Locked", render: Locked },
  ],
};
