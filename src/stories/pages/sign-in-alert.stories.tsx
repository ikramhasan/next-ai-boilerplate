import { SignInAlertView } from "@/components/auth/sign-in-alert-view";
import type { StoryFile } from "@/components/storyboard/types";

const at = new Date(Date.UTC(2026, 11, 24, 21, 5));
const done = async () => ({ ok: true }) as const;
const fail = async () =>
  ({ ok: false, error: "That didn’t work. Try again." }) as const;

const laptop = { id: "1", browser: "Chrome", os: "Windows", at };

export const stories: StoryFile = {
  description: "Where the link in a new sign-in email lands.",
  layout: "fullscreen",
  stories: [
    {
      name: "One device",
      render: () => (
        <SignInAlertView
          alert={{ status: "open", devices: [{ ...laptop, current: false }] }}
          onSignOut={fail}
        />
      ),
    },
    {
      name: "Several devices",
      render: () => (
        <SignInAlertView
          alert={{
            status: "open",
            devices: [
              { ...laptop, current: true },
              {
                id: "2",
                browser: "Samsung Internet",
                os: "Android",
                at,
                current: false,
              },
              { id: "3", browser: null, os: null, at, current: false },
            ],
          }}
          onSignOut={done}
        />
      ),
    },
    {
      name: "Signed out",
      render: () => (
        <SignInAlertView
          alert={{ status: "ended", hasPassword: true, passkeyAdded: false }}
          onSignOut={done}
        />
      ),
    },
    {
      name: "Signed out, a passkey was added",
      render: () => (
        <SignInAlertView
          alert={{ status: "ended", hasPassword: true, passkeyAdded: true }}
          onSignOut={done}
        />
      ),
    },
    {
      name: "Signed out, no password",
      render: () => (
        <SignInAlertView
          alert={{ status: "ended", hasPassword: false, passkeyAdded: false }}
          onSignOut={done}
        />
      ),
    },
    {
      name: "Invalid",
      render: () => (
        <SignInAlertView alert={{ status: "invalid" }} onSignOut={done} />
      ),
    },
  ],
};
