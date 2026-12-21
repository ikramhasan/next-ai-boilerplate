import type { EmailChangeHandlers } from "@/components/settings/email-change-dialog";
import { ProfileView } from "@/components/settings/profile-view";
import { SettingsShell } from "@/components/settings/settings-shell";
import type { StoryFile } from "@/components/storyboard/types";
import { AppStoryFrame } from "@/stories/fixtures/app-story-frame";
import {
  fail,
  later,
  succeed,
  worstCase,
} from "@/stories/pages/auth-story-helpers";

/** Asks for the code from the current address, then keeps asking. */
const emailChange: EmailChangeHandlers = {
  onStart: () =>
    later({
      ok: true,
      data: {
        kind: "code",
        step: { stage: "current", sentTo: "ada@example.com" },
      },
    }),
  onVerify: () => later({ ok: false, error: "That code isn't right." }),
  onResend: () =>
    later({
      ok: true,
      data: {
        kind: "code",
        step: { stage: "current", sentTo: "ada@example.com" },
      },
    }),
  onCancel: () => undefined,
  onChanged: () => undefined,
};

function Frame({
  user,
  children,
}: {
  user: { name: string; email: string; image: string | null };
  children: React.ReactNode;
}) {
  return (
    <AppStoryFrame user={user}>
      <SettingsShell activeHref="/settings">{children}</SettingsShell>
    </AppStoryFrame>
  );
}

function Default() {
  const user = { name: "Ada Lovelace", email: "ada@example.com", image: null };
  return (
    <Frame user={user}>
      <ProfileView
        user={user}
        security={{ hasPassword: true, twoFactorEnabled: false }}
        emailChange={emailChange}
        onUploadPhoto={fail("Use a JPEG, PNG, WebP, GIF, AVIF or HEIC photo.")}
        onRemovePhoto={succeed}
        onSaveName={succeed}
        onDeleteAccount={fail("That password is not correct.")}
      />
    </Frame>
  );
}

function WorstCase() {
  const user = { ...worstCase, image: null };
  return (
    <Frame user={user}>
      <ProfileView
        user={user}
        security={{ hasPassword: true, twoFactorEnabled: true }}
        emailChange={emailChange}
        onUploadPhoto={succeed}
        onRemovePhoto={succeed}
        onSaveName={fail("Enter a name of up to 100 characters.")}
        onDeleteAccount={succeed}
      />
    </Frame>
  );
}

export const stories: StoryFile = {
  description:
    "Profile settings: photo, name, email (changed in a dialog: see Email Change Dialog), and account deletion behind the password.",
  layout: "fullscreen",
  stories: [
    { name: "Default", render: Default },
    { name: "Worst case", render: WorstCase },
  ],
};
