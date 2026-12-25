"use client";

import { useEffect } from "react";
import { addToDraft } from "@/components/chat/use-draft";
import { useAppRouter } from "@/i18n/use-app-router";
import {
  announceConnectionChange,
  listenForConnectionChanges,
} from "@/lib/connections/broadcast";
import {
  allowAllToolsAction,
  allowToolAction,
  changeServerAction,
  completeArgumentAction,
  enableServerAction,
  getPromptAction,
  refreshServerAction,
  removeServerAction,
  signInToServerAction,
  signOutOfServerAction,
} from "@/lib/mcp/actions";
import type { McpServerDetail } from "@/lib/mcp/types";
import { ServerView } from "./server-view";

type Result<T> = { ok: true; data: T } | { ok: false; error: string };

/** The server's page wired to its actions. */
export function ServerViewContainer({
  server,
  redirectUrl,
  signedIn,
}: {
  server: McpServerDetail;
  redirectUrl: string;
  /** The user just came back from the server's sign-in. */
  signedIn: "done" | "failed" | null;
}) {
  const router = useAppRouter();
  const { id } = server;

  useEffect(() => {
    if (signedIn) {
      // A chat in another tab may wait for this.
      announceConnectionChange({
        toolkit: `mcp:${id}`,
        status: signedIn === "done" ? "connected" : "failed",
      });
    }
    return listenForConnectionChanges(({ toolkit }) => {
      if (toolkit === `mcp:${id}`) {
        router.refresh();
      }
    });
  }, [id, signedIn, router]);

  async function then<T>(
    work: Promise<Result<T>>,
    next: (data: T) => void = () => router.refresh(),
  ): Promise<string | null> {
    const result = await work;
    if (!result.ok) {
      return result.error;
    }
    next(result.data);
    return null;
  }

  return (
    <ServerView
      server={server}
      redirectUrl={redirectUrl}
      signInFailed={signedIn === "failed"}
      onEnabled={(enabled) => then(enableServerAction({ id, enabled }))}
      onAllow={({ name, fingerprint }, allowed) =>
        then(allowToolAction({ id, tool: name, allowed, fingerprint }))
      }
      onAllowAll={async (allowed) => {
        const problem = await then(
          allowAllToolsAction({
            id,
            allowed,
            tools: server.tools.map(({ name, fingerprint }) => ({
              name,
              fingerprint,
            })),
          }),
        );
        if (problem) {
          // The tools may have changed: show them as they are now.
          router.refresh();
        }
        return problem;
      }}
      onChange={(draft) => then(changeServerAction({ id, ...draft }))}
      onRefresh={() => then(refreshServerAction({ id }))}
      onSignIn={() =>
        // By script: the page is on whatever host the server named, and the
        // CSP's `form-action` stays closed.
        then(signInToServerAction({ id }), ({ url }) =>
          window.location.assign(url),
        )
      }
      onSignOut={() => then(signOutOfServerAction({ id }))}
      onRemove={() =>
        then(removeServerAction({ id }), () => router.push("/connections"))
      }
      onUsePrompt={(prompt, values) =>
        then(getPromptAction({ id, prompt, arguments: values }), ({ text }) => {
          addToDraft("new", text);
          router.push("/");
        })
      }
      onSuggest={async (prompt, argument, value, others) => {
        const result = await completeArgumentAction({
          id,
          prompt,
          argument,
          value,
          arguments: others,
        });
        return result.ok ? result.data.values : [];
      }}
    />
  );
}
