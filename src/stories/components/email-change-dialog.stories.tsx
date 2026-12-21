import { useTranslations } from "next-intl";
import { useState } from "react";
import {
  EmailChangeDialog,
  type EmailChangeHandlers,
} from "@/components/settings/email-change-dialog";
import type { StoryFile } from "@/components/storyboard/types";
import { Button } from "@/components/ui/button";
import { toast } from "@/components/ui/toast";
import { later, worstCase } from "@/stories/pages/auth-story-helpers";

/**
 * A scripted server: any code but 000000 is right, 111111 says the request
 * expired. The new address is whatever was typed.
 */
function scripted(
  current: string,
  onChanged: (email: string) => void,
  options: { wrongPassword?: boolean } = {},
): EmailChangeHandlers {
  let target = "";
  let stage: "current" | "new" = "current";
  return {
    onStart: ({ newEmail, password }) => {
      if (options.wrongPassword && password !== "correct horse") {
        return later({ ok: false, error: "That password is not correct." });
      }
      target = newEmail;
      stage = "current";
      return later({
        ok: true,
        data: { kind: "code", step: { stage, sentTo: current } },
      });
    },
    onVerify: (code) => {
      if (code === "000000") {
        return later({ ok: false, error: "That code isn't right." });
      }
      if (code === "111111") {
        return later({
          ok: true,
          data: {
            kind: "restart",
            error: "This request expired. Start again.",
          },
        });
      }
      if (stage === "current") {
        stage = "new";
        return later({
          ok: true,
          data: { kind: "code", step: { stage, sentTo: target } },
        });
      }
      return later({ ok: true, data: { kind: "done", email: target } });
    },
    onResend: () =>
      later({
        ok: true,
        data: {
          kind: "code",
          step: { stage, sentTo: stage === "current" ? current : target },
        },
      }),
    onCancel: () => undefined,
    onChanged,
  };
}

function Demo({
  email = "ada@example.com",
  hasPassword = true,
  twoFactorEnabled = false,
  wrongPassword = false,
}: {
  email?: string;
  hasPassword?: boolean;
  twoFactorEnabled?: boolean;
  wrongPassword?: boolean;
}) {
  const t = useTranslations("settings.profile");
  const [address, setAddress] = useState(email);
  const [open, setOpen] = useState(false);
  const [handlers] = useState(() =>
    scripted(
      email,
      (next) => {
        setAddress(next);
        toast.add({ title: next, type: "success" });
      },
      { wrongPassword },
    ),
  );
  return (
    <div className="flex max-w-md flex-col gap-3">
      <p className="break-all text-muted-foreground text-sm">{address}</p>
      <Button
        variant="secondary"
        className="self-start"
        onClick={() => setOpen(true)}
      >
        {t("changeEmail")}
      </Button>
      <EmailChangeDialog
        open={open}
        onOpenChange={setOpen}
        email={address}
        hasPassword={hasPassword}
        twoFactorEnabled={twoFactorEnabled}
        handlers={handlers}
      />
    </div>
  );
}

export const stories: StoryFile = {
  description:
    "Changing the account's email: the new address with the password (and the authenticator code when two-factor is on), then a code from the current address, then one from the new address. Any code works except 000000 (wrong) and 111111 (the request expired: back to the start).",
  stories: [
    { name: "Password", render: () => <Demo /> },
    {
      name: "Two-factor on",
      render: () => <Demo twoFactorEnabled />,
    },
    {
      name: "No password",
      description:
        "An account that signs in with Google or a passkey only: no password field (the server asks for a sign-in in the last 10 minutes instead).",
      render: () => <Demo hasPassword={false} />,
    },
    {
      name: "Wrong password",
      description: "Any password but “correct horse” is refused.",
      render: () => <Demo wrongPassword />,
    },
    {
      name: "Worst case",
      description: "A very long current address, two-factor on.",
      render: () => <Demo email={worstCase.email} twoFactorEnabled />,
    },
  ],
};
