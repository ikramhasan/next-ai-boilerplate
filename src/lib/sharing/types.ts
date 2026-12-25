import type { UIMessage } from "ai";
import type { ChatDataParts, SharedMessageMetadata } from "@/lib/ai/chat/types";
import type {
  AskUserInput,
  AskUserOutput,
  ComposioGetToolSchemasInput,
  ComposioManageConnectionsInput,
  CurrentTimeInput,
  ManagedConnection,
  ReadWebPageInput,
  RequestApprovalInput,
  RequestApprovalOutput,
  SearchWebInput,
  SendNoteInput,
  SendNoteOutput,
} from "@/lib/ai/tools/schemas";

/*
 * Chat sharing's client-safe types: what the share dialog, the shared page
 * and the "shared with me" list receive. No server code; import freely from
 * client components.
 */

/** How the viewer may see a share. */
export type ShareAccess =
  /** The chat's owner. */
  | "owner"
  /** Signed in, email verified, and that address was invited. */
  | "invited"
  /** Anyone with the link (the share is public); maybe signed out. */
  | "public";

/** One invited address, as the owner sees it. No read receipts. */
export interface ShareRecipient {
  /** Trimmed and lower-cased. */
  email: string;
  /** When it was added (ISO). */
  invitedAt: string;
  /** The SMTP server accepted the invitation email. */
  emailed: boolean;
}

/** The owner's view of a chat's share (the share dialog). */
export interface ChatShareState {
  shareId: string;
  /** Absolute link, built from BETTER_AUTH_URL only. */
  url: string;
  /** Anyone with the link may view; else only invited people. */
  isPublic: boolean;
  /** When the snapshot was taken or last updated (ISO). */
  snapshotAt: string;
  /** The chat's selected branch has moved on since the snapshot. */
  outdated: boolean;
  /** Oldest invitation first. */
  recipients: ShareRecipient[];
  /** An admin took the link down: it opens for nobody and stays that way. */
  removed: boolean;
}

/** What the share dialog loads for one chat (`GET /api/chats/<id>/share`). */
export interface ChatShareSettings {
  /** Null: not shared. */
  share: ChatShareState | null;
  /** "Anyone with the link" works in this app right now. */
  publicLinks: boolean;
}

/** One chat the user shared ("Shared by me"). */
export interface SharedByMeItem {
  shareId: string;
  chatId: string;
  /** Null for an untitled chat (show "Untitled chat"). */
  title: string | null;
  url: string;
  isPublic: boolean;
  /** Invited addresses. */
  people: number;
  /** When it was shared (ISO). */
  sharedAt: string;
  removed: boolean;
}

/** One chat someone shared with the viewer ("Shared with me"). */
export interface SharedWithMeItem {
  shareId: string;
  /** Null for an untitled chat (show "Untitled chat"). */
  title: string | null;
  /** The owner's display name. */
  sharedByName: string;
  /** When the viewer's address was invited (ISO). */
  sharedAt: string;
  /** The viewer has not opened it yet. */
  isNew: boolean;
}

/*
 * The messages a viewer receives. Tool parts carry a projection of each
 * tool's input and output (`src/lib/sharing/tool-projection.ts`), not the
 * stored values, so their types differ from `ChatToolSchemas` where a field
 * is about the owner rather than the conversation.
 */

/**
 * `getCurrentTime` for a viewer. The zone, wall-clock time and offset are
 * there only when the model asked for that zone itself; for "the user's own
 * time" they would tell the viewer where the owner is, so only the instant
 * remains. Whether the zone was the owner's (`userTimeZone`) never leaves.
 */
export interface SharedCurrentTimeOutput {
  /** ISO 8601 instant (UTC). */
  iso: string;
  timeZone?: string;
  local?: string;
  utcOffset?: string;
}

/** `sendNoteToSelf` for a viewer: sent and when, never the owner's address. */
export type SharedSendNoteOutput = Omit<SendNoteOutput, "to">;

/**
 * `searchWeb` for a viewer: the query, and each result's title and address
 * (what the answer's sources list shows). No snippets or dates.
 */
export interface SharedSearchWebOutput {
  query: string;
  results: { title: string; url: string }[];
}

/** `readWebPage` for a viewer: the page's address and title, never its text. */
export interface SharedReadWebPageOutput {
  url: string;
  title: string;
}

/*
 * Connections for a viewer: which apps and which actions were involved and
 * whether it worked. Never the arguments, the data an app returned, account
 * or connection ids, session ids, or any link.
 */

/** No input at all: the model's task descriptions may hold personal details. */
export type SharedComposioSearchInput = Record<string, never>;

/** The apps a tool search found (toolkit slugs such as "gmail"). */
export interface SharedComposioSearchOutput {
  toolkits: string[];
}

/** Which actions' instructions were read: their slugs only. */
export type SharedGetToolSchemasInput = Pick<
  ComposioGetToolSchemasInput,
  "tool_slugs"
>;

/** Nothing of the schemas themselves. */
export type SharedEmptyOutput = Record<string, never>;

/** The apps a connection check was about. */
export type SharedManageConnectionsInput = Pick<
  ComposioManageConnectionsInput,
  "toolkits"
>;

/**
 * Each app's name, logo (only from the provider's logo host) and status as
 * the model was told it; no sentence, no link.
 */
export interface SharedManageConnectionsOutput {
  connections: Omit<ManagedConnection, "message">[];
}

/** The actions a batch ran: their slugs, never their arguments. */
export interface SharedMultiExecuteInput {
  tools: { tool_slug: string }[];
}

/** Whether the batch worked: how many actions failed, or not known. */
export type SharedMultiExecuteOutput =
  { outcome: "done"; failed: number } | { outcome: "unknown" };

/** Whether it is known that the code ran; never the code or its output. */
export interface SharedSandboxOutput {
  outcome: "done" | "unknown";
}

/*
 * Memory for a viewer: that something was saved, updated or removed, never
 * what or which entry. A memory is a fact about the owner, not the
 * conversation.
 */

export interface SharedSaveMemoryOutput {
  replaced: boolean;
}

export interface SharedServerOutput {
  worked: boolean;
}

/** Each tool's input and output as a viewer receives them. */
export type SharedToolSchemas = {
  getCurrentTime: { input: CurrentTimeInput; output: SharedCurrentTimeOutput };
  sendNoteToSelf: { input: SendNoteInput; output: SharedSendNoteOutput };
  requestApproval: {
    input: RequestApprovalInput;
    output: RequestApprovalOutput;
  };
  askUser: { input: AskUserInput; output: AskUserOutput };
  searchWeb: { input: SearchWebInput; output: SharedSearchWebOutput };
  readWebPage: { input: ReadWebPageInput; output: SharedReadWebPageOutput };
  COMPOSIO_SEARCH_TOOLS: {
    input: SharedComposioSearchInput;
    output: SharedComposioSearchOutput;
  };
  COMPOSIO_GET_TOOL_SCHEMAS: {
    input: SharedGetToolSchemasInput;
    output: SharedEmptyOutput;
  };
  COMPOSIO_MANAGE_CONNECTIONS: {
    input: SharedManageConnectionsInput;
    output: SharedManageConnectionsOutput;
  };
  COMPOSIO_MULTI_EXECUTE_TOOL: {
    input: SharedMultiExecuteInput;
    output: SharedMultiExecuteOutput;
  };
  // Only that code ran: never the code or what it printed.
  COMPOSIO_REMOTE_WORKBENCH: {
    input: Record<string, never>;
    output: SharedSandboxOutput;
  };
  COMPOSIO_REMOTE_BASH_TOOL: {
    input: Record<string, never>;
    output: SharedSandboxOutput;
  };
  /** The file shows in the text; the call says only that one was saved. */
  saveFile: { input: Record<string, never>; output: SharedEmptyOutput };
  saveMemory: { input: Record<string, never>; output: SharedSaveMemoryOutput };
  deleteMemory: { input: Record<string, never>; output: SharedEmptyOutput };
  // The owner's own servers: that one was used and how it went. Never its
  // name, its tools' names, an argument, a uri or anything it returned.
  findServerTools: { input: Record<string, never>; output: SharedEmptyOutput };
  callServerTool: {
    input: Record<string, never>;
    output: SharedServerOutput;
  };
  readServerResource: {
    input: Record<string, never>;
    output: SharedServerOutput;
  };
};

/**
 * A message of a shared chat. Parts are limited to `text`, `reasoning`,
 * `step-start`, `file` and the app's own tool parts, with no provider
 * metadata. A `file` part's `url` is the share-scoped image URL
 * (`sharedAttachmentUrl`) for an image, and `""` for a document: viewers see
 * a document's name and type but can never download it, so a chip must not
 * link it.
 */
export type SharedChatMessage = UIMessage<
  SharedMessageMetadata,
  ChatDataParts,
  SharedToolSchemas
>;

export type SharedChatMessagePart = SharedChatMessage["parts"][number];

/** A shared chat as its viewer sees it (`/share/<shareId>`). */
export interface SharedChat {
  shareId: string;
  /** Null for an untitled chat. */
  title: string | null;
  /** When the snapshot was taken or last updated (ISO). */
  snapshotAt: string;
  access: ShareAccess;
  /**
   * The chat's id, for the owner only (an "Open chat" link); absent for
   * every other viewer.
   */
  chatId?: string;
  /** The owner's display name; null for a public (not invited, not owner) viewer. */
  sharedByName: string | null;
  /** The viewer may report it (a public link, not their own). */
  reportable: boolean;
  /** The snapshot's branch, root first. */
  messages: SharedChatMessage[];
}
