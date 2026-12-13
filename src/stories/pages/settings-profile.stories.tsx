import { ProfileView } from "@/components/settings/profile-view";
import { SettingsShell, UserChip } from "@/components/settings/settings-shell";
import type { StoryFile } from "@/components/storyboard/types";
import { Button } from "@/components/ui/button";
import { fail, succeed, worstCase } from "@/stories/pages/auth-story-helpers";

function Frame({
  user,
  children,
}: {
  user: { name: string; email: string; image: string | null };
  children: React.ReactNode;
}) {
  return (
    <SettingsShell
      activeHref="/settings"
      account={
        <div className="flex items-center gap-1">
          <UserChip {...user} />
          <Button variant="ghost" size="sm">
            Sign out
          </Button>
        </div>
      }
    >
      {children}
    </SettingsShell>
  );
}

function Default() {
  const user = { name: "Ada Lovelace", email: "ada@example.com", image: null };
  return (
    <Frame user={user}>
      <ProfileView
        user={user}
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
    "Profile settings: photo, name, read-only email, and account deletion behind the password.",
  layout: "fullscreen",
  stories: [
    { name: "Default", render: Default },
    { name: "Worst case", render: WorstCase },
  ],
};
