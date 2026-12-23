import type { ChatUIMessage } from "@/lib/ai/chat/types";

/*
 * What the client needs of a stored chat to show it and follow its run:
 * the selected branch, the active run, and the sibling versions of replies.
 * Built on the server from `loadChat` (the chat page and the chat route);
 * client-safe.
 */

export interface BranchInfo {
  index: number;
  count: number;
  siblingIds: string[];
}

export interface ChatSnapshot {
  messages: ChatUIMessage[];
  activeRunId: string | null;
  branches: Record<string, BranchInfo>;
  title: string | null;
}

/** Where a chat was branched off (`src/lib/ai/chat/branch-chat.ts`). */
export interface BranchedFrom {
  chatId: string;
  /** The answer it was branched off at, in that chat. */
  messageId: string;
  /** That chat's title when this was read; the replica knows the latest. */
  title: string | null;
}

export function branchesOf(
  messages: readonly {
    message: { id: string };
    siblingIds: string[];
    siblingIndex: number;
    siblingCount: number;
  }[],
): Record<string, BranchInfo> {
  const branches: Record<string, BranchInfo> = {};
  for (const entry of messages) {
    if (entry.siblingCount > 1) {
      branches[entry.message.id] = {
        index: entry.siblingIndex,
        count: entry.siblingCount,
        siblingIds: entry.siblingIds,
      };
    }
  }
  return branches;
}
