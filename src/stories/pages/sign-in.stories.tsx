import { CaptchaPlaceholder } from "@/components/auth/form-parts";
import { SignInView } from "@/components/auth/sign-in-view";
import type { StoryFile } from "@/components/storyboard/types";
import {
  fail,
  hang,
  succeed,
  worstCase,
} from "@/stories/pages/auth-story-helpers";

function Default() {
  return (
    <SignInView
      lastMethod={null}
      captcha={<CaptchaPlaceholder />}
      onPasswordSignIn={fail("That email and password do not match.")}
      onPasskeySignIn={succeed}
    />
  );
}

function LastUsedPasskey() {
  return (
    <SignInView
      lastMethod="passkey"
      captcha={<CaptchaPlaceholder />}
      onPasswordSignIn={succeed}
      onPasskeySignIn={hang}
    />
  );
}

function WithGoogle() {
  return (
    <SignInView
      lastMethod="google"
      googleEnabled
      captcha={<CaptchaPlaceholder />}
      onPasswordSignIn={succeed}
      onPasskeySignIn={succeed}
      onGoogleSignIn={hang}
    />
  );
}

function ErrorState() {
  return (
    <SignInView
      lastMethod="email"
      captcha={<CaptchaPlaceholder />}
      defaultEmail="ada@example.com"
      defaultError="Too many attempts. Wait a minute and try again."
      onPasswordSignIn={succeed}
      onPasskeySignIn={succeed}
    />
  );
}

function Suspended() {
  return (
    <SignInView
      lastMethod="email"
      captcha={<CaptchaPlaceholder />}
      defaultEmail={worstCase.email}
      defaultError="This account is suspended. Contact support if you think this is a mistake."
      defaultErrorField="account"
      onPasswordSignIn={fail(
        "This account is suspended. Contact support if you think this is a mistake.",
      )}
      onPasskeySignIn={succeed}
    />
  );
}

function AfterReset() {
  return (
    <SignInView
      lastMethod="email"
      captcha={<CaptchaPlaceholder />}
      notice="Your password was reset. Sign in with the new one."
      defaultEmail={worstCase.email}
      onPasswordSignIn={hang}
      onPasskeySignIn={succeed}
    />
  );
}

function SharedChat() {
  return (
    <SignInView
      lastMethod={null}
      captcha={<CaptchaPlaceholder />}
      notice="Sign in to view the chat that was shared with you. No account yet? Create one with the email address the invitation was sent to."
      signUpHref="/sign-up?next=%2Fshare%2F0b4f2c4e-1d1a-4c55-9d7b-3a1f8f0e2c11"
      onPasswordSignIn={hang}
      onPasskeySignIn={succeed}
    />
  );
}

export const stories: StoryFile = {
  description:
    "Sign in with a passkey (with autofill), or email and password behind a Turnstile check. Shows the last method used on this device.",
  layout: "fullscreen",
  stories: [
    { name: "Default", render: Default },
    { name: "Last used passkey", render: LastUsedPasskey },
    { name: "With Google", render: WithGoogle },
    { name: "Error", render: ErrorState },
    { name: "Suspended account", render: Suspended },
    { name: "After reset, long email", render: AfterReset },
    { name: "From a shared chat link", render: SharedChat },
  ],
};
