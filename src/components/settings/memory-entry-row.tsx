"use client";

import { cn } from "cn";
import { PencilIcon, Trash2Icon } from "lucide-react";
import { useTranslations } from "next-intl";
import { useRef, useState } from "react";
import { Button } from "@/components/ui/button";
import {
  estimateMemoryTokens,
  MAX_MEMORY_ENTRY_CHARS,
  normalizeMemoryContent,
} from "@/lib/memory/limits";
import {
  type MemoryDraftProblem,
  type MemoryUsageCounts,
  memoryDraftLength,
  memoryDraftProblem,
} from "@/lib/memory/usage";

/*
 * One saved memory: its text, and on hover or focus (always, muted, on
 * touch screens) Edit and Delete. Edit turns the text into a field in
 * place, like renaming a chat: Enter or leaving the field saves, Escape
 * cancels. The field has the text's exact box, so nothing moves.
 */

export interface MemoryViewEntry {
  ref: string;
  content: string;
}

type Result = { ok: true } | { ok: false; error: string };

/** The text and its edit field share one box: same padding, size, wrap. */
const TEXT_BOX =
  "block w-full min-h-9 px-3 py-1.5 text-base leading-6 sm:text-sm sm:leading-6 text-pretty [overflow-wrap:anywhere]";

/** Characters left from which the count shows. */
const COUNT_WITHIN = 50;

/** The words for a draft's problem (`memoryDraftProblem`). */
export function useDraftProblemText() {
  const t = useTranslations("settings.memory.errors");
  return (problem: Exclude<MemoryDraftProblem, "empty">) =>
    problem === "too-long"
      ? t("tooLong", { max: MAX_MEMORY_ENTRY_CHARS })
      : t("full");
}

/**
 * Under a draft: its error, and its length once it nears the limit (for an
 * edit, once it changed: opening a long entry moves nothing). Nothing at
 * all otherwise.
 */
export function DraftNotes({
  id,
  draft,
  error,
  counting = true,
}: {
  id: string;
  draft: string;
  error: string | null;
  counting?: boolean;
}) {
  const t = useTranslations("settings.memory");
  const length = memoryDraftLength(draft);
  const counted = counting && length >= MAX_MEMORY_ENTRY_CHARS - COUNT_WITHIN;
  if (!(error || counted)) {
    return <span id={id} hidden />;
  }
  return (
    <div
      id={id}
      className="flex items-start justify-between gap-3 px-3 text-xs"
    >
      <span role="alert" className="min-w-0 text-pretty text-danger">
        {error}
      </span>
      {counted ? (
        <span
          className={cn(
            "shrink-0 tabular-nums",
            length > MAX_MEMORY_ENTRY_CHARS
              ? "text-danger"
              : "text-muted-foreground",
          )}
        >
          {t("count", { count: length, max: MAX_MEMORY_ENTRY_CHARS })}
        </span>
      ) : null}
    </div>
  );
}

/** An edit the user opened: focus its field, the caret after the text. */
function focusAtEnd(node: HTMLTextAreaElement | null) {
  if (node) {
    node.focus();
    node.setSelectionRange(node.value.length, node.value.length);
  }
}

export function MemoryEntryRow({
  entry,
  usage,
  onEdit,
  onDelete,
}: {
  entry: MemoryViewEntry;
  usage: MemoryUsageCounts;
  onEdit: (ref: string, content: string) => Promise<Result>;
  onDelete: () => void;
}) {
  const t = useTranslations("settings.memory");
  const problemText = useDraftProblemText();
  const editButton = useRef<HTMLButtonElement>(null);
  const [editing, setEditing] = useState(false);
  const [draft, setDraft] = useState(entry.content);
  const [error, setError] = useState<string | null>(null);
  const pending = useRef(false);
  const closed = useRef(false);
  const notesId = `memory-${entry.ref}-notes`;

  function startEdit() {
    setDraft(entry.content);
    setError(null);
    closed.current = false;
    setEditing(true);
  }

  function stopEdit(refocus: boolean) {
    closed.current = true;
    setEditing(false);
    setError(null);
    if (refocus) {
      // After the field is gone, back to where the edit started.
      requestAnimationFrame(() => editButton.current?.focus());
    }
  }

  async function save(refocus: boolean) {
    if (pending.current) {
      return;
    }
    const content = normalizeMemoryContent(draft);
    // Unchanged, or emptied: nothing to save.
    if (content === entry.content || content === "") {
      stopEdit(refocus);
      return;
    }
    const problem = memoryDraftProblem(draft, usage, {
      tokens: estimateMemoryTokens(entry.content),
    });
    if (problem && problem !== "empty") {
      setError(problemText(problem));
      return;
    }
    pending.current = true;
    const result = await onEdit(entry.ref, draft);
    pending.current = false;
    if (result.ok) {
      stopEdit(refocus);
    } else {
      setError(result.error);
    }
  }

  return (
    <li
      data-slot="memory-entry"
      data-ref={entry.ref}
      data-editing={editing || undefined}
      className="group/memory flex min-w-0 items-start gap-1"
    >
      <div className="flex min-w-0 flex-1 flex-col gap-1">
        {editing ? (
          <>
            <textarea
              ref={focusAtEnd}
              aria-label={t("edit")}
              aria-invalid={error ? true : undefined}
              aria-describedby={notesId}
              value={draft}
              rows={1}
              className={cn(
                TEXT_BOX,
                "field-sizing-content resize-none rounded-xl bg-field text-field-foreground outline-none focus-visible:focus-field-ring aria-invalid:invalid-field-ring",
              )}
              onChange={(event) => {
                setDraft(event.target.value);
                setError(null);
              }}
              onKeyDown={(event) => {
                if (event.nativeEvent.isComposing) {
                  return;
                }
                if (event.key === "Enter" && !event.shiftKey) {
                  event.preventDefault();
                  void save(true);
                } else if (event.key === "Escape") {
                  event.preventDefault();
                  stopEdit(true);
                }
              }}
              onBlur={() => {
                // Leaving the field saves, like a chat's title; an error
                // keeps it open. (Escape has already closed it.)
                if (!(error || closed.current)) {
                  void save(false);
                }
              }}
            />
            <DraftNotes
              id={notesId}
              draft={draft}
              error={error}
              counting={draft !== entry.content}
            />
          </>
        ) : (
          <p className={cn(TEXT_BOX, "text-foreground")}>{entry.content}</p>
        )}
      </div>
      <div
        className={cn(
          "flex shrink-0 items-center gap-0.5 pt-0.5 text-muted-foreground transition-opacity duration-150 motion-reduce:transition-none",
          "pointer-fine:opacity-0 pointer-fine:group-focus-within/memory:opacity-100 pointer-fine:group-hover/memory:opacity-100",
          editing && "invisible",
        )}
      >
        <Button
          ref={editButton}
          variant="ghost"
          size="icon-xs"
          className="text-muted-foreground hover:text-foreground"
          aria-label={t("edit")}
          onClick={startEdit}
        >
          <PencilIcon aria-hidden />
        </Button>
        <Button
          variant="ghost"
          size="icon-xs"
          className="text-muted-foreground hover:text-danger"
          aria-label={t("delete")}
          onClick={onDelete}
        >
          <Trash2Icon aria-hidden />
        </Button>
      </div>
    </li>
  );
}
