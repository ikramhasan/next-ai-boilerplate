"use client";

import { useTranslations } from "next-intl";
import { useEffect, useId, useRef, useState } from "react";

function copyShortcut(): string {
  return /Mac|iPhone|iPad/.test(navigator.userAgent) ? "⌘C" : "Ctrl+C";
}

/** Only when the clipboard refused: the link, selected, to copy by hand. */
export function CopyLinkFallback({ url }: { url: string }) {
  const t = useTranslations("sharing.link");
  const id = useId();
  const inputRef = useRef<HTMLInputElement>(null);
  const [shortcut, setShortcut] = useState("Ctrl+C");
  useEffect(() => {
    setShortcut(copyShortcut());
    inputRef.current?.focus();
    inputRef.current?.select();
  }, []);
  return (
    <div className="flex flex-col gap-2">
      <input
        ref={inputRef}
        readOnly
        value={url}
        aria-label={t("label")}
        aria-describedby={id}
        onFocus={(event) => event.currentTarget.select()}
        className="h-9 w-full min-w-0 truncate rounded-(--field-radius) bg-field px-3 text-base text-field-foreground shadow-field outline-none focus-visible:focus-field-ring sm:text-sm"
      />
      <p id={id} role="alert" className="text-sm text-danger-soft-foreground">
        {t("copyFailed", { key: shortcut })}
      </p>
    </div>
  );
}
