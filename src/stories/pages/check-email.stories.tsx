import { CheckEmailView } from "@/components/auth/check-email-view";
import { CaptchaPlaceholder } from "@/components/auth/form-parts";
import type { StoryFile } from "@/components/storyboard/types";
import { succeed, worstCase } from "@/stories/pages/auth-story-helpers";

function AfterSignUp() {
  return (
    <CheckEmailView
      email="ada@example.com"
      captcha={<CaptchaPlaceholder />}
      signInHref="/sign-in?next=%2Fsettings%2Fsecurity"
      onResend={succeed}
    />
  );
}

function Unverified() {
  return (
    <CheckEmailView
      email={worstCase.email}
      reason="unverified"
      captcha={<CaptchaPlaceholder />}
      defaultCooldown={42}
      onResend={succeed}
    />
  );
}

function UnknownAddress() {
  return (
    <CheckEmailView
      email={null}
      captcha={<CaptchaPlaceholder />}
      onResend={succeed}
    />
  );
}

export const stories: StoryFile = {
  description:
    "After sign-up: where the link went, and a captcha-gated resend with a cooldown. The reply never says whether the address has an account.",
  layout: "fullscreen",
  stories: [
    { name: "After sign-up", render: AfterSignUp },
    { name: "Unverified sign-in, cooldown", render: Unverified },
    { name: "Address unknown", render: UnknownAddress },
  ],
};
