import type { ToolkitAuthKind } from "@/lib/connections/types";
import type {
  ManageConnectionsOutput,
  ManagedConnection,
  MultiExecuteUnknownOutcome,
} from "./schemas";

/*
 * Pure builders of the connection tools' own outputs. Client-safe.
 */

/** What `COMPOSIO_MANAGE_CONNECTIONS` tells the model, every time. */
export const MANAGE_CONNECTIONS_INSTRUCTIONS =
  "Each app marked needs-connection now shows the user a Connect card in this chat, so do not write any link: tell the user in one sentence to connect it with the card and to tell you when they are done, wait for their reply, and call COMPOSIO_MANAGE_CONNECTIONS again to check it is connected before running any of its tools.";

/** What the catalogue knows about a toolkit (`getToolkit`). */
export interface ToolkitFacts {
  name: string;
  logoUrl: string | null;
  authKind: ToolkitAuthKind;
}

/** One toolkit's entry of Composio's answer (`manageConnectionsDataSchema`). */
export interface ComposioConnectionResult {
  status: string;
}

const UNAVAILABLE = "This app can't be connected here.";
const FAILED = "Couldn't check this app's connection. Try again later.";

/**
 * Our output from Composio's answer: one entry per requested toolkit, in
 * order. Takes only Composio's status: never its link, link token or
 * instruction text (they expire, and the instruction tells the model to
 * print the link). `results` null: Composio's answer could not be read.
 * Toolkits the catalogue marks `unavailable` were not sent to Composio and
 * are reported so.
 */
export function buildManageConnectionsOutput(
  toolkits: readonly string[],
  results: Readonly<Record<string, ComposioConnectionResult>> | null,
  facts: ReadonlyMap<string, ToolkitFacts>,
): ManageConnectionsOutput {
  const connections = toolkits.map((slug): ManagedConnection => {
    const known = facts.get(slug);
    const base = {
      toolkit: slug,
      name: known?.name || slug,
      logoUrl: known?.logoUrl ?? null,
    };
    if (known?.authKind === "unavailable") {
      return { ...base, status: "unavailable", message: UNAVAILABLE };
    }
    const status = results?.[slug]?.status.toLowerCase();
    switch (status) {
      case "active":
        return { ...base, status: "connected" };
      case "initiated":
        return { ...base, status: "needs-connection" };
      // Composio refused it: no auth config, an unknown toolkit.
      case "failed":
        return { ...base, status: "unavailable", message: UNAVAILABLE };
      default:
        return { ...base, status: "failed", message: FAILED };
    }
  });
  return { connections, instructions: MANAGE_CONNECTIONS_INSTRUCTIONS };
}

/** The toolkits as Composio expects them: lowercase slugs, once each. */
export function normalizeToolkits(toolkits: readonly string[]): string[] {
  return [
    ...new Set(
      toolkits.map((slug) => slug.trim().toLowerCase()).filter(Boolean),
    ),
  ];
}

/**
 * What a re-run of a multi-execute batch with a write returns when the
 * first run's process died during the call.
 */
export const UNKNOWN_OUTCOME_OUTPUT: MultiExecuteUnknownOutcome = {
  outcome: "unknown",
  message:
    "This call was interrupted while the app was running it, so it is not known whether any of its actions happened. It was not run again. Check the app's current state (with a read-only tool) before trying any action again, and tell the user if you cannot.",
};

/** The message of a multi-execute that timed out or lost its connection. */
export function unknownOutcomeMessage(containsWrite: boolean): string {
  return containsWrite
    ? "The request to the app timed out or lost its connection, so it is not known whether any of its actions happened. Check the app's current state (with a read-only tool) before trying any action again."
    : "The request to the app timed out or lost its connection. Nothing was changed; you may try again.";
}
