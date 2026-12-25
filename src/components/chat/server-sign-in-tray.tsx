"use client";

import { CheckIcon, ServerIcon, XIcon } from "lucide-react";
import { useTranslations } from "next-intl";
import { Button, buttonVariants } from "@/components/ui/button";
import { Link } from "@/i18n/navigation";
import type { ChatUIMessage } from "@/lib/ai/chat/types";
import {
  type CallServerToolOutput,
  SERVER_CALL_TOOLS,
} from "@/lib/ai/tools/schemas";
import type { McpServerSummary } from "@/lib/mcp/types";
import type { ToolPartData } from "./tool-part";
import { TrayHeader, TrayMark } from "./tray-parts";

/*
 * A server the latest answer could not use because the user has to sign in
 * there: the way to it, and "Continue" once they have.
 */

const CALLS: ReadonlySet<string> = new Set(
  SERVER_CALL_TOOLS.map((name) => `tool-${name}`),
);

/** Servers whose last call in the answer wanted a sign-in. */
export function serversToSignIn(message: ChatUIMessage | undefined): string[] {
  const last = new Map<string, boolean>();
  for (const part of message?.parts ?? []) {
    if (!CALLS.has(part.type)) {
      continue;
    }
    const { state, input, output } = part as unknown as ToolPartData;
    const server = (input as { server?: unknown } | undefined)?.server;
    if (state === "output-available" && typeof server === "string") {
      last.set(
        server,
        (output as CallServerToolOutput | undefined)?.outcome ===
          "needs-sign-in",
      );
    }
  }
  return [...last].flatMap(([server, wanted]) => (wanted ? [server] : []));
}

export function ServerSignInTray({
  server,
  onContinue,
  onDismiss,
}: {
  server: McpServerSummary;
  onContinue: (text: string) => void;
  onDismiss: () => void;
}) {
  const t = useTranslations("chat.servers");
  const tActions = useTranslations("common.actions");
  const ready = server.status === "ready";
  return (
    <section data-slot="server-sign-in" className="flex min-w-0 flex-col">
      <TrayHeader
        mark={
          <TrayMark
            className={ready ? "text-success-soft-foreground" : undefined}
          >
            {ready ? <CheckIcon /> : <ServerIcon />}
          </TrayMark>
        }
        title={
          ready
            ? t("signedIn", { server: server.name })
            : t("signInTo", { server: server.name })
        }
        actions={
          <>
            {ready ? (
              <Button
                size="sm"
                onClick={() =>
                  onContinue(t("continueMessage", { server: server.name }))
                }
              >
                {tActions("continue")}
              </Button>
            ) : (
              <Link
                href={`/connections/servers/${server.id}`}
                target="_blank"
                className={buttonVariants({ size: "sm" })}
              >
                {t("signIn")}
              </Link>
            )}
            <Button
              size="icon-sm"
              variant="ghost"
              aria-label={t("dismiss")}
              className="text-muted-foreground"
              onClick={onDismiss}
            >
              <XIcon aria-hidden />
            </Button>
          </>
        }
      />
    </section>
  );
}
