import {
  type ReferralRowView,
  ReferralsView,
  type ReferralsViewProps,
} from "@/components/referrals/referrals-view";
import type { StoryFile } from "@/components/storyboard/types";

const CREDITS = 500_000_000;

function person(
  id: string,
  patch: Partial<ReferralRowView> = {},
): ReferralRowView {
  return {
    id,
    name: null,
    email: null,
    state: "invited",
    creditMicros: CREDITS,
    dueAt: null,
    dueLabel: null,
    at: "2026-12-20T10:00:00.000Z",
    ...patch,
  };
}

const people = [
  person("1", { email: "ada@example.com" }),
  person("2", { name: "Sara", email: "s•••@gmail.com", state: "joined" }),
  person("3", {
    name: "Omar",
    email: "o•••@example.org",
    state: "pending",
    dueLabel: "4 Jan",
  }),
  person("4", { name: "Lin", email: "l•••@example.com", state: "rewarded" }),
  person("5", { name: "Max", email: "m•••@example.com", state: "none" }),
  person("6", { state: "rewarded" }),
];

const base: ReferralsViewProps = {
  invite: {
    url: "https://app.example.com/i/K7M29QXR",
    code: "K7M29QXR",
    referrerRewardMicros: CREDITS,
    inviteeRewardMicros: CREDITS,
  },
  people,
  canClaim: false,
  onInvite: async () => ({ ok: true }),
  onClaim: async () => ({ ok: false, error: "That invite code isn’t valid." }),
};

function Frame(props: Partial<ReferralsViewProps>) {
  return (
    <div className="flex w-full max-w-2xl flex-col gap-6 pt-4">
      <ReferralsView {...base} {...props} />
    </div>
  );
}

export const stories: StoryFile = {
  description:
    "Invite friends (`/referrals`): what an invitation is worth, the link and code, inviting by email, and where everyone invited is.",
  layout: "padded",
  stories: [
    { name: "People", render: () => <Frame /> },
    { name: "New account", render: () => <Frame people={[]} canClaim /> },
    {
      name: "Different amounts, worst case",
      render: () => (
        <Frame
          invite={{
            url: `https://${"long-subdomain.".repeat(5)}example.com/i/K7M29QXR`,
            code: "K7M29QXR",
            referrerRewardMicros: CREDITS * 200,
            inviteeRewardMicros: CREDITS / 5,
          }}
          people={[
            person("1", {
              name: "Wolfeschlegelsteinhausenberger",
              email: `w•••@${"very-long-domain-name-".repeat(4)}.example.com`,
              state: "pending",
              creditMicros: CREDITS * 200,
              dueLabel: "31 Dec",
            }),
            person("2", { email: `${"x".repeat(80)}@example.com` }),
          ]}
          onInvite={async () => ({
            ok: false,
            error: "Enter a valid email address.",
          })}
        />
      ),
    },
    { name: "Switched off", render: () => <Frame invite={null} /> },
  ],
};
