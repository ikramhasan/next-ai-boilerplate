"use client";

import { type ReactNode, useState } from "react";
import { useChatTrayState } from "@/components/chat/chat-tray";
import { Composer } from "@/components/chat/composer";
import { ConnectTray } from "@/components/chat/connect-card";
import type { ConnectRow } from "@/components/chat/connect-card-state";
import type { TypedAnswer } from "@/components/chat/question-part";
import type { ChatUIMessage } from "@/lib/ai/chat/types";
import type { Effort, ModelId } from "@/lib/ai/models";
import type { AskUserOutput, ManagedConnection } from "@/lib/ai/tools/schemas";

/*
 * The composer's tray in stories: the real tray (`useChatTrayState`) over
 * a fixture thread, answered locally. Approving or declining settles the
 * request into its row, sending answers settles the questions, Continue
 * adds the user's message. No server: nothing is sent anywhere.
 */

type Part = ChatUIMessage["parts"][number];

const noop = () => undefined;

function mapParts(
  messages: readonly ChatUIMessage[],
  change: (part: Part) => Part | null,
  status?: "completed",
): ChatUIMessage[] {
  return messages.map((message) => {
    let changed = false;
    const parts = message.parts.map((part) => {
      const next = change(part);
      if (next) {
        changed = true;
        return next;
      }
      return part;
    });
    if (!changed) {
      return message;
    }
    return {
      ...message,
      parts,
      ...(status ? { metadata: { ...message.metadata, status } } : {}),
    } as ChatUIMessage;
  });
}

/** The request settles: approved (now running) or declined. */
function settleApproval(
  messages: readonly ChatUIMessage[],
  approvalId: string,
  approved: boolean,
): ChatUIMessage[] {
  return mapParts(messages, (part) =>
    "approval" in part &&
    part.state === "approval-requested" &&
    part.approval.id === approvalId
      ? ({
          ...part,
          state: approved ? "approval-responded" : "output-denied",
          approval: { id: approvalId, approved },
        } as Part)
      : null,
  );
}

/** The questions settle into their row with the answers. */
function settleAnswers(
  messages: readonly ChatUIMessage[],
  toolCallId: string,
  output: AskUserOutput,
): ChatUIMessage[] {
  return mapParts(
    messages,
    (part) =>
      part.type === "tool-askUser" &&
      part.toolCallId === toolCallId &&
      part.state === "input-available"
        ? ({ ...part, state: "output-available", output } as Part)
        : null,
    "completed",
  );
}

/** A fixture thread with the real tray, answered locally. */
export function useStoryTray(
  initial: readonly ChatUIMessage[],
  { readOnly = false, busy = false }: { readOnly?: boolean; busy?: boolean },
) {
  const [messages, setMessages] = useState<ChatUIMessage[]>([...initial]);
  const [draft, setDraft] = useState("");
  const tray = useChatTrayState({
    chatId: null,
    last: readOnly ? undefined : messages.at(-1),
    busy,
    onApproval: (id, approved) =>
      setMessages((current) => settleApproval(current, id, approved)),
    onAnswer: (toolCallId, output) =>
      setMessages((current) => settleAnswers(current, toolCallId, output)),
    onContinue: () => undefined,
    takeDraft: () => {
      const text = draft.trim();
      setDraft("");
      return text || null;
    },
  });
  return { messages, tray, draft: { value: draft, setValue: setDraft } };
}

/**
 * The real composer with the tray on it. A question that takes a typed
 * answer takes the composer's text (`typed`), as in the chat.
 */
export function StoryComposer({
  tray,
  typed = null,
  draft: shared,
  status = "ready",
}: {
  tray: ReactNode;
  typed?: TypedAnswer | null;
  /** The tray's draft (`useStoryTray`), so its buttons can take the text. */
  draft?: { value: string; setValue: (value: string) => void };
  status?: "ready" | "streaming";
}) {
  const [own, setOwn] = useState("");
  const draft = shared?.value ?? own;
  const setDraft = shared?.setValue ?? setOwn;
  const [selection, setSelection] = useState<{
    model: ModelId;
    effort: Effort;
  }>({ model: "claude-opus-5-6", effort: "medium" });
  return (
    <Composer
      value={draft}
      onValueChange={setDraft}
      onSubmit={() => {
        const text = draft.trim();
        if (typed && text) {
          typed.answer(text);
        }
        setDraft("");
      }}
      tray={tray}
      placeholder={typed?.placeholder}
      onStop={() => undefined}
      status={status}
      attachments={[]}
      onAddFiles={() => undefined}
      onRemoveAttachment={() => undefined}
      onRetryAttachment={() => undefined}
      queue={[]}
      onRemoveQueued={() => undefined}
      onEditQueued={() => undefined}
      model={selection.model}
      effort={selection.effort}
      onModelChange={setSelection}
      connection={{ status: "connected" }}
    />
  );
}

/**
 * The tray once every app asked for is connected: the apps as the model
 * saw them (needing a connection), today's status connected for each.
 */
export function ConnectedTray({
  rows,
  onContinue = noop,
  onDismiss = noop,
}: {
  rows: readonly ConnectRow[];
  onContinue?: (text: string) => void;
  onDismiss?: () => void;
}) {
  const connections: ManagedConnection[] = rows.map((row) => ({
    toolkit: row.slug,
    name: row.name,
    logoUrl: row.logoUrl,
    status: "needs-connection",
  }));
  return (
    <ConnectTray
      connections={connections}
      live={{
        statuses: new Map(rows.map((row) => [row.slug, "connected"])),
        checking: false,
        failed: false,
        refresh: noop,
      }}
      canContinue
      onContinue={onContinue}
      onDismiss={onDismiss}
    />
  );
}
