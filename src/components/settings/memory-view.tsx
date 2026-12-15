"use client";

import { ArrowUpIcon } from "lucide-react";
import { useTranslations } from "next-intl";
import { useId, useState } from "react";
import { SettingsSection } from "@/components/settings/settings-section";
import {
  AlertDialog,
  AlertDialogBody,
  AlertDialogCancel,
  AlertDialogContent,
  AlertDialogFooter,
  AlertDialogHeader,
  AlertDialogTitle,
} from "@/components/ui/alert-dialog";
import { Button } from "@/components/ui/button";
import {
  InputGroup,
  InputGroupAddon,
  InputGroupButton,
  InputGroupInput,
} from "@/components/ui/input-group";
import { Switch } from "@/components/ui/switch";
import { toast } from "@/components/ui/toast";
import { normalizeMemoryContent } from "@/lib/memory/limits";
import {
  MEMORY_ALMOST_FULL,
  memoryDraftProblem,
  memoryFill,
  memoryFullReason,
  memoryUsageOf,
} from "@/lib/memory/usage";
import {
  DraftNotes,
  MemoryEntryRow,
  type MemoryViewEntry,
  useDraftProblemText,
} from "./memory-entry-row";

/*
 * Settings → Memory: one card. The switch in its header, a field to add an
 * entry, the entries newest first (edit in place, delete with Undo), and
 * "Delete all" behind a confirmation. Every change shows at once and goes
 * to the server through the handlers (server actions on the page, fakes in
 * stories); a failure puts it back. A draft is checked here with the
 * store's own limits (`usage.ts`), and again by the store.
 *
 * The entries are the user's own words or the assistant's, shown as
 * written: never translated, only ever rendered as text.
 */

export type { MemoryViewEntry } from "./memory-entry-row";

/** A handler's outcome; `error` is already in the viewer's language. */
export type MemoryResult = { ok: true } | { ok: false; error: string };

type AddResult = { ok: true; ref: string } | { ok: false; error: string };

export interface MemoryViewProps {
  enabled: boolean;
  /** In snapshot order (oldest first); shown newest first. */
  entries: MemoryViewEntry[];
  onSetEnabled: (enabled: boolean) => Promise<MemoryResult>;
  /** `ref`: the entry's ref (an existing one when it was saved already). */
  onAdd: (content: string) => Promise<AddResult>;
  onEdit: (ref: string, content: string) => Promise<MemoryResult>;
  onDelete: (ref: string) => Promise<MemoryResult>;
  onDeleteAll: () => Promise<MemoryResult>;
}

/** A handler that threw (offline, a crashed action) as a failed result. */
async function settled<Result>(
  work: () => Promise<Result>,
  generic: string,
): Promise<Result | { ok: false; error: string }> {
  try {
    return await work();
  } catch {
    return { ok: false, error: generic };
  }
}

function failed(error: string) {
  toast.add({ title: error, type: "error" });
}

export function MemoryView(props: MemoryViewProps) {
  const t = useTranslations("settings.memory");
  const tList = useTranslations("shell.listActions");
  const generic = useTranslations("errors")("generic");

  // What the page shows: the server's entries with this page's changes
  // applied at once. New entries from the server replace them.
  const [entries, setEntries] = useState(props.entries);
  const [fromServer, setFromServer] = useState(props.entries);
  if (props.entries !== fromServer) {
    setFromServer(props.entries);
    setEntries(props.entries);
  }
  const [enabled, setEnabled] = useState<boolean | null>(null);
  const on = enabled ?? props.enabled;

  const usage = memoryUsageOf(entries);
  const fill = memoryFill(usage);
  const full = memoryFullReason(usage) !== null;

  async function changeEnabled(next: boolean) {
    setEnabled(next);
    const result = await settled(() => props.onSetEnabled(next), generic);
    if (!result.ok) {
      setEnabled(!next);
      failed(result.error);
    }
  }

  function insert(ref: string, content: string) {
    setEntries((current) =>
      current.some((entry) => entry.ref === ref)
        ? current
        : [...current, { ref, content: normalizeMemoryContent(content) }],
    );
  }

  async function add(content: string): Promise<MemoryResult> {
    const result = await settled(() => props.onAdd(content), generic);
    if (result.ok) {
      insert(result.ref, content);
      return { ok: true };
    }
    return result;
  }

  async function edit(ref: string, content: string): Promise<MemoryResult> {
    const result = await settled(() => props.onEdit(ref, content), generic);
    if (result.ok) {
      setEntries((current) =>
        current.map((entry) =>
          entry.ref === ref
            ? { ref, content: normalizeMemoryContent(content) }
            : entry,
        ),
      );
    }
    return result;
  }

  async function remove(entry: MemoryViewEntry) {
    const before = entries;
    setEntries((current) => current.filter((item) => item.ref !== entry.ref));
    const result = await settled(() => props.onDelete(entry.ref), generic);
    if (!result.ok) {
      setEntries(before);
      failed(result.error);
      return;
    }
    toast.add({
      title: t("deleted"),
      actionProps: {
        children: tList("undo"),
        onClick: () => {
          void add(entry.content).then((undone) => {
            if (!undone.ok) {
              failed(undone.error);
            }
          });
        },
      },
    });
  }

  async function removeAll() {
    const before = entries;
    setEntries([]);
    const result = await settled(() => props.onDeleteAll(), generic);
    if (!result.ok) {
      setEntries(before);
      failed(result.error);
    }
  }

  const newestFirst = entries.toReversed();
  let notice: string | null = null;
  if (full) {
    notice = t("full");
  } else if (fill >= MEMORY_ALMOST_FULL) {
    notice = t("almostFull");
  }

  return (
    <SettingsSection
      id="memory"
      title={t("title")}
      action={
        <Switch
          checked={on}
          aria-labelledby="memory-title"
          onCheckedChange={(next) => void changeEnabled(next)}
        />
      }
    >
      <AddField
        disabled={full}
        onAdd={add}
        problemOf={(draft) => memoryDraftProblem(draft, usage)}
      />
      {notice ? (
        <p
          data-slot="memory-notice"
          className="text-pretty px-3 text-muted-foreground text-sm"
        >
          {notice}
        </p>
      ) : null}
      {entries.length === 0 ? (
        <p className="px-3 py-1 text-muted-foreground text-sm">{t("empty")}</p>
      ) : (
        <ul aria-label={t("title")} className="flex flex-col gap-0.5">
          {newestFirst.map((entry) => (
            <MemoryEntryRow
              key={entry.ref}
              entry={entry}
              usage={usage}
              onEdit={edit}
              onDelete={() => void remove(entry)}
            />
          ))}
        </ul>
      )}
      {entries.length > 0 ? <DeleteAll onConfirm={removeAll} /> : null}
    </SettingsSection>
  );
}

function AddField({
  disabled,
  onAdd,
  problemOf,
}: {
  disabled: boolean;
  onAdd: (content: string) => Promise<MemoryResult>;
  problemOf: (draft: string) => ReturnType<typeof memoryDraftProblem>;
}) {
  const t = useTranslations("settings.memory");
  const problemText = useDraftProblemText();
  const id = useId();
  const [draft, setDraft] = useState("");
  const [error, setError] = useState<string | null>(null);
  const [pending, setPending] = useState(false);

  async function submit() {
    if (pending) {
      return;
    }
    const problem = problemOf(draft);
    if (problem === "empty") {
      return;
    }
    if (problem) {
      setError(problemText(problem));
      return;
    }
    setPending(true);
    const result = await onAdd(draft);
    setPending(false);
    if (result.ok) {
      setDraft("");
      setError(null);
    } else {
      setError(result.error);
    }
  }

  const hasText = draft.trim() !== "";
  return (
    <form
      noValidate
      className="flex flex-col gap-1.5"
      onSubmit={(event) => {
        event.preventDefault();
        void submit();
      }}
    >
      <InputGroup>
        <InputGroupInput
          id={id}
          value={draft}
          disabled={disabled}
          aria-label={t("addPlaceholder")}
          placeholder={t("addPlaceholder")}
          aria-invalid={error ? true : undefined}
          aria-describedby={`${id}-notes`}
          autoComplete="off"
          enterKeyHint="done"
          onChange={(event) => {
            setDraft(event.target.value);
            setError(null);
          }}
        />
        {hasText && !disabled ? (
          <InputGroupAddon align="inline-end">
            <InputGroupButton
              type="submit"
              size="icon-xs"
              variant="default"
              disabled={pending}
              aria-label={t("add")}
              className="rounded-full"
            >
              <ArrowUpIcon aria-hidden />
            </InputGroupButton>
          </InputGroupAddon>
        ) : null}
      </InputGroup>
      <DraftNotes id={`${id}-notes`} draft={draft} error={error} />
    </form>
  );
}

function DeleteAll({ onConfirm }: { onConfirm: () => Promise<void> }) {
  const t = useTranslations("settings.memory");
  const tc = useTranslations("common.actions");
  const [open, setOpen] = useState(false);
  return (
    <div className="-mb-1 flex justify-end">
      <Button
        variant="ghost"
        size="sm"
        className="text-muted-foreground hover:text-foreground"
        onClick={() => setOpen(true)}
      >
        {t("deleteAll")}
      </Button>
      <AlertDialog open={open} onOpenChange={setOpen}>
        <AlertDialogContent className="sm:max-w-100">
          <AlertDialogHeader>
            <AlertDialogTitle>{t("deleteAllTitle")}</AlertDialogTitle>
          </AlertDialogHeader>
          <AlertDialogBody>
            <p className="text-pretty">{t("deleteAllBody")}</p>
          </AlertDialogBody>
          <AlertDialogFooter>
            <AlertDialogCancel>{tc("cancel")}</AlertDialogCancel>
            <AlertDialogCancel
              variant="destructive"
              onClick={() => void onConfirm()}
            >
              {t("deleteAll")}
            </AlertDialogCancel>
          </AlertDialogFooter>
        </AlertDialogContent>
      </AlertDialog>
    </div>
  );
}
