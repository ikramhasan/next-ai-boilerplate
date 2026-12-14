"use client";

import { useRouter } from "next/navigation";
import { useState } from "react";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import {
  banUser,
  revokeUserSessions,
  setChatEnabled,
  setSignupsEnabled,
  setUserSpendCap,
  unbanUser,
} from "@/lib/admin/actions";
import type { ActionResult } from "@/lib/auth/action";
import { confirmPassword } from "@/lib/auth/actions";

/*
 * PLACEHOLDER controls for the admin actions, enough to drive them in a
 * browser and in e2e tests. Shows the sudo flow the real UI needs: an
 * action answering `code: "reauthenticate"` asks for the password
 * (`confirmPassword`), then runs again.
 */

type Run = () => Promise<ActionResult<unknown>>;

function useAdminAction() {
  const router = useRouter();
  const [status, setStatus] = useState<string>("");
  const [pending, setPending] = useState<Run | null>(null);
  const [password, setPassword] = useState("");

  async function run(action: Run) {
    setStatus("Working…");
    const result = await action();
    if (result.ok) {
      setStatus("Done.");
      setPending(null);
      router.refresh();
      return;
    }
    if (result.code === "reauthenticate") {
      setPending(() => action);
    }
    setStatus(result.error);
  }

  async function confirm() {
    const confirmed = await confirmPassword({ password });
    setPassword("");
    if (!confirmed.ok) {
      setStatus(confirmed.error);
      return;
    }
    if (pending) {
      await run(pending);
    }
  }

  const prompt = pending ? (
    <form
      className="flex gap-2"
      onSubmit={(event) => {
        event.preventDefault();
        confirm().catch(() => setStatus("Something went wrong."));
      }}
    >
      <Input
        type="password"
        aria-label="Your password"
        value={password}
        onChange={(event) => setPassword(event.target.value)}
        autoComplete="current-password"
      />
      <Button type="submit">Confirm password</Button>
    </form>
  ) : null;

  return {
    run: (action: Run) => {
      run(action).catch(() => setStatus("Something went wrong."));
    },
    status,
    prompt,
  };
}

export function AdminUserActions({
  userId,
  banned,
  customCapNanoUsd,
}: {
  userId: string;
  banned: boolean;
  customCapNanoUsd: number | null;
}) {
  const { run, status, prompt } = useAdminAction();
  const [reason, setReason] = useState("");
  const [cap, setCap] = useState(
    customCapNanoUsd === null ? "" : String(customCapNanoUsd / 1e9),
  );
  return (
    <section className="flex max-w-xl flex-col gap-3" aria-label="Actions">
      {banned ? (
        <Button
          variant="outline"
          onClick={() => run(() => unbanUser({ userId }))}
        >
          Unban
        </Button>
      ) : (
        <div className="flex gap-2">
          <Input
            aria-label="Ban reason"
            placeholder="Reason (admins only)"
            value={reason}
            onChange={(event) => setReason(event.target.value)}
          />
          <Button
            variant="destructive"
            onClick={() => run(() => banUser({ userId, reason }))}
          >
            Ban
          </Button>
        </div>
      )}
      <Button
        variant="outline"
        onClick={() => run(() => revokeUserSessions({ userId }))}
      >
        Sign out everywhere
      </Button>
      <div className="flex gap-2">
        <Input
          aria-label="Daily spend cap (USD)"
          placeholder="Default"
          inputMode="decimal"
          value={cap}
          onChange={(event) => setCap(event.target.value)}
        />
        <Button
          variant="outline"
          onClick={() =>
            run(() =>
              setUserSpendCap({
                userId,
                capUsd: cap.trim() === "" ? null : Number(cap),
              }),
            )
          }
        >
          Save cap
        </Button>
      </div>
      {prompt}
      <p role="status" className="text-sm">
        {status}
      </p>
    </section>
  );
}

export function AdminSettingsActions({
  signupsEnabled,
  chatEnabled,
}: {
  signupsEnabled: boolean;
  chatEnabled: boolean;
}) {
  const { run, status, prompt } = useAdminAction();
  return (
    <section className="flex max-w-xl flex-col gap-3" aria-label="Switches">
      <Button
        variant="outline"
        onClick={() =>
          run(() => setSignupsEnabled({ enabled: !signupsEnabled }))
        }
      >
        {signupsEnabled ? "Close sign-ups" : "Open sign-ups"}
      </Button>
      <Button
        variant="outline"
        onClick={() => run(() => setChatEnabled({ enabled: !chatEnabled }))}
      >
        {chatEnabled ? "Pause chat" : "Resume chat"}
      </Button>
      {prompt}
      <p role="status" className="text-sm">
        {status}
      </p>
    </section>
  );
}
