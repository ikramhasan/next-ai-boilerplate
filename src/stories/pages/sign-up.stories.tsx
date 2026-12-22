import { CaptchaPlaceholder } from "@/components/auth/form-parts";
import { SignUpView } from "@/components/auth/sign-up-view";
import { WaitlistView } from "@/components/auth/waitlist-view";
import type { StoryFile } from "@/components/storyboard/types";
import {
  fail,
  hang,
  succeed,
  worstCase,
} from "@/stories/pages/auth-story-helpers";

// An inline SVG stands in for a chosen photo (stories have no network).
const SAMPLE_PHOTO =
  "data:image/svg+xml;utf8,<svg xmlns='http://www.w3.org/2000/svg' viewBox='0 0 64 64'><defs><linearGradient id='g' x1='0' y1='0' x2='1' y2='1'><stop offset='0' stop-color='%2393c5fd'/><stop offset='1' stop-color='%23a78bfa'/></linearGradient></defs><rect width='64' height='64' fill='url(%23g)'/><circle cx='32' cy='26' r='11' fill='%23fff' fill-opacity='.85'/><rect x='14' y='42' width='36' height='22' rx='11' fill='%23fff' fill-opacity='.85'/></svg>";

function Default() {
  return (
    <SignUpView
      captcha={<CaptchaPlaceholder />}
      onSubmit={fail(
        "This password appears in a known data breach. Choose a different one.",
        "password",
      )}
    />
  );
}

function WithPhoto() {
  return (
    <SignUpView
      captcha={<CaptchaPlaceholder />}
      defaultPhotoUrl={SAMPLE_PHOTO}
      defaultValues={{ name: "Ada Lovelace", email: "ada@example.com" }}
      onSubmit={hang}
    />
  );
}

function PhotoError() {
  return (
    <SignUpView
      captcha={<CaptchaPlaceholder />}
      defaultValues={{ name: "Ada Lovelace", email: "ada@example.com" }}
      defaultError={{
        message: "Use a JPEG, PNG, WebP, GIF, AVIF or HEIC photo.",
        field: "photo",
      }}
      onSubmit={hang}
    />
  );
}

function WorstCase() {
  return (
    <SignUpView
      captcha={<CaptchaPlaceholder />}
      defaultValues={worstCase}
      defaultError={{ message: "Too many attempts. Try again later." }}
      onSubmit={hang}
    />
  );
}

function SharedChat() {
  return (
    <SignUpView
      captcha={<CaptchaPlaceholder />}
      notice="Use the email address the invitation was sent to."
      signInHref="/sign-in?next=%2Fshare%2F0b4f2c4e-1d1a-4c55-9d7b-3a1f8f0e2c11"
      onSubmit={hang}
    />
  );
}

function Invited() {
  return (
    <SignUpView
      captcha={<CaptchaPlaceholder />}
      defaultValues={{ email: "ada@example.com" }}
      emailLocked
      onSubmit={hang}
    />
  );
}

function FromInviteLink() {
  return (
    <SignUpView
      captcha={<CaptchaPlaceholder />}
      referrerName="Sara"
      onSubmit={hang}
    />
  );
}

function InviteCode() {
  return (
    <SignUpView
      captcha={<CaptchaPlaceholder />}
      askForCode
      onSubmit={fail("That invite code isn’t valid.", "code")}
    />
  );
}

function Waitlist() {
  return <WaitlistView captcha={<CaptchaPlaceholder />} onSubmit={succeed} />;
}

function WaitlistJoined() {
  return (
    <WaitlistView
      captcha={<CaptchaPlaceholder />}
      defaultJoined="ada@example.com"
      onSubmit={hang}
    />
  );
}

function WaitlistError() {
  return (
    <WaitlistView
      captcha={<CaptchaPlaceholder />}
      defaultError={{ message: "Enter a valid email address.", field: "email" }}
      onSubmit={hang}
    />
  );
}

function WaitlistWorstCase() {
  return (
    <WaitlistView
      captcha={<CaptchaPlaceholder />}
      defaultJoined={worstCase.email}
      onSubmit={hang}
    />
  );
}

export const stories: StoryFile = {
  description:
    "Name, optional photo, email and password, sent as one captcha-gated request. The photo is checked and re-encoded on the server.",
  layout: "fullscreen",
  stories: [
    { name: "Default", render: Default },
    { name: "With photo", render: WithPhoto },
    { name: "Photo error", render: PhotoError },
    { name: "Worst case", render: WorstCase },
    { name: "From a shared chat link", render: SharedChat },
    { name: "From an invitation", render: Invited },
    { name: "From an invite link", render: FromInviteLink },
    { name: "Invite code", render: InviteCode },
    { name: "Waitlist (sign-ups closed)", render: Waitlist },
    { name: "Waitlist: joined", render: WaitlistJoined },
    { name: "Waitlist: invalid email", render: WaitlistError },
    { name: "Waitlist: worst case", render: WaitlistWorstCase },
  ],
};
