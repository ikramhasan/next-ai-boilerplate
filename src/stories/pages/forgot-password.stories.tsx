import { ForgotPasswordView } from "@/components/auth/forgot-password-view";
import { CaptchaPlaceholder } from "@/components/auth/form-parts";
import type { StoryFile } from "@/components/storyboard/types";
import { succeed, worstCase } from "@/stories/pages/auth-story-helpers";

function Default() {
  return (
    <ForgotPasswordView captcha={<CaptchaPlaceholder />} onSubmit={succeed} />
  );
}

function Sent() {
  return (
    <ForgotPasswordView
      captcha={<CaptchaPlaceholder />}
      defaultSentTo={worstCase.email}
      onSubmit={succeed}
    />
  );
}

function ErrorState() {
  return (
    <ForgotPasswordView
      captcha={<CaptchaPlaceholder />}
      defaultError="Too many attempts. Wait a minute and try again."
      onSubmit={succeed}
    />
  );
}

export const stories: StoryFile = {
  description:
    "Request a reset link. The confirmation is the same whether or not the address has an account.",
  layout: "fullscreen",
  stories: [
    { name: "Default", render: Default },
    { name: "Sent", render: Sent },
    { name: "Error", render: ErrorState },
  ],
};
