"use client";

import { createContext, type ReactNode, use, useEffect, useState } from "react";
import { Skeleton } from "@/components/ui/skeleton";
import { readMemoryAction } from "@/lib/memory/actions";
import { useToolWords } from "./tool-presentation";

/*
 * What a `deleteMemory` approval would forget, in the entry's own words.
 * The model's input names the entry by id only, and the text is looked up
 * on the server for the signed-in user (`readMemoryAction`): never taken
 * from the model, which a page it read could have told to word it
 * misleadingly. Only the request card (the chat's owner, the request still
 * waiting) asks; an answered request says what was forgotten from the
 * tool's output, and someone else's chat never looks anything up.
 */

/** The entry's text, or null when the user has no entry with this ref. */
type LookupMemory = (ref: string) => Promise<string | null>;

async function lookupOnServer(ref: string): Promise<string | null> {
  const result = await readMemoryAction({ ref });
  if (result.ok) {
    return result.data.content;
  }
  if (result.status === 404) {
    return null;
  }
  throw new Error(result.error);
}

const MemoryLookupContext = createContext<LookupMemory>(lookupOnServer);

/** Replaces the server lookup (stories). */
export function MemoryLookupProvider({
  lookup,
  children,
}: {
  lookup: LookupMemory;
  children: ReactNode;
}) {
  return <MemoryLookupContext value={lookup}>{children}</MemoryLookupContext>;
}

type Found =
  | { ref: string; state: "found"; content: string }
  | { ref: string; state: "gone" | "failed" };

export function MemoryEntryPreview({ entryRef }: { entryRef: string }) {
  const lookup = use(MemoryLookupContext);
  const [found, setFound] = useState<Found | null>(null);

  useEffect(() => {
    let live = true;
    lookup(entryRef).then(
      (content) => {
        if (live) {
          setFound(
            content === null
              ? { ref: entryRef, state: "gone" }
              : { ref: entryRef, state: "found", content },
          );
        }
      },
      () => {
        if (live) {
          setFound({ ref: entryRef, state: "failed" });
        }
      },
    );
    return () => {
      live = false;
    };
  }, [entryRef, lookup]);

  const current = found?.ref === entryRef ? found : null;
  // A failed lookup shows nothing: the title still says what approving
  // does, and the answer card shows the entry once it ran.
  if (current?.state === "failed") {
    return null;
  }
  return (
    <div
      data-slot="memory-entry-preview"
      data-state={current?.state ?? "loading"}
      aria-live="polite"
      aria-busy={current === null || undefined}
      className="mx-2 mt-1 flex min-h-11 flex-col justify-center rounded-2xl bg-surface-secondary px-3 py-2.5 text-sm"
    >
      <PreviewText found={current} />
    </div>
  );
}

function PreviewText({ found }: { found: Found | null }) {
  const { t } = useToolWords();
  if (found === null) {
    return <Skeleton className="h-4 w-2/3 rounded-md" />;
  }
  return found.state === "found" ? (
    <span className="font-medium text-pretty [overflow-wrap:anywhere]">
      {found.content}
    </span>
  ) : (
    <span className="text-muted-foreground">{t("memoryGone")}</span>
  );
}
