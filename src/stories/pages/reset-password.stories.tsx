import { ResetPasswordView } from "@/components/auth/reset-password-view";
import type { StoryFile } from "@/components/storyboard/types";
import { fail, hang } from "@/stories/pages/auth-story-helpers";

function Default() {
  return (
    <ResetPasswordView
      hasToken
      onSubmit={fail("This link is invalid or has expired. Request a new one.")}
    />
  );
}

function Breached() {
  return (
    <ResetPasswordView
      hasToken
      defaultError={{
        message:
          "This password appears in a known data breach. Choose a different one.",
        field: "password",
      }}
      onSubmit={hang}
    />
  );
}

function InvalidLink() {
  return <ResetPasswordView hasToken={false} onSubmit={hang} />;
}

export const stories: StoryFile = {
  description:
    "Choose a new password from an emailed link. Resetting signs out every device.",
  layout: "fullscreen",
  stories: [
    { name: "Default", render: Default },
    { name: "Breached password", render: Breached },
    { name: "Invalid link", render: InvalidLink },
  ],
};
