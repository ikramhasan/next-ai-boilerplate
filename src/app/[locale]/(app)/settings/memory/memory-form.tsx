"use client";

import { useRouter } from "next/navigation";
import {
  MemoryView,
  type MemoryViewProps,
} from "@/components/settings/memory-view";
import {
  addMemoryAction,
  deleteAllMemoriesAction,
  deleteMemoryAction,
  editMemoryAction,
  setMemoryEnabledAction,
} from "@/lib/memory/actions";

type Props = Pick<MemoryViewProps, "enabled" | "entries">;

/** Wires the view to the server actions; each success refreshes the page. */
export function MemoryForm(props: Props) {
  const router = useRouter();
  const settle = <Result extends { ok: boolean }>(result: Result): Result => {
    if (result.ok) {
      router.refresh();
    }
    return result;
  };
  return (
    <MemoryView
      {...props}
      onSetEnabled={async (enabled) =>
        settle(await setMemoryEnabledAction({ enabled }))
      }
      onAdd={async (content) => {
        const result = settle(await addMemoryAction({ content }));
        return result.ok
          ? { ok: true, ref: result.data.id }
          : { ok: false, error: result.error };
      }}
      onEdit={async (ref, content) =>
        settle(await editMemoryAction({ ref, content }))
      }
      onDelete={async (ref) => settle(await deleteMemoryAction({ ref }))}
      onDeleteAll={async () => settle(await deleteAllMemoriesAction({}))}
    />
  );
}
