import { SignedInHome } from "@/components/auth/signed-in-home";
import type { StoryFile } from "@/components/storyboard/types";
import { Button } from "@/components/ui/button";
import { worstCase } from "@/stories/pages/auth-story-helpers";

const signOut = (
  <Button variant="ghost" size="sm">
    Sign out
  </Button>
);

export const stories: StoryFile = {
  description: "The minimal signed-in home, a placeholder for the app shell.",
  layout: "fullscreen",
  stories: [
    {
      name: "Default",
      render: () => (
        <div className="flex min-h-dvh flex-col">
          <SignedInHome
            user={{
              name: "Ada Lovelace",
              email: "ada@example.com",
              image: null,
            }}
            signOut={signOut}
          />
        </div>
      ),
    },
    {
      name: "Worst case",
      render: () => (
        <div className="flex min-h-dvh flex-col">
          <SignedInHome
            user={{ ...worstCase, image: null }}
            signOut={signOut}
          />
        </div>
      ),
    },
  ],
};
