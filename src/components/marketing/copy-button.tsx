"use client";

import { CheckIcon, CopyIcon } from "lucide-react";
import { useEffect, useState } from "react";

/** Copies the code block it sits in (`.code`), read from the page. */
export function CopyButton({ copy, copied }: { copy: string; copied: string }) {
  const [done, setDone] = useState(false);
  useEffect(() => {
    if (!done) {
      return;
    }
    const timer = setTimeout(() => setDone(false), 2000);
    return () => clearTimeout(timer);
  }, [done]);
  const Icon = done ? CheckIcon : CopyIcon;
  return (
    <button
      type="button"
      className="copy"
      aria-label={done ? copied : copy}
      onClick={(event) => {
        const code = event.currentTarget.parentElement?.querySelector("code");
        navigator.clipboard.writeText(code?.textContent ?? "").then(
          () => setDone(true),
          // Refused by the browser: the text is still there to select.
          () => undefined,
        );
      }}
    >
      <Icon className="size-4" aria-hidden="true" />
    </button>
  );
}
