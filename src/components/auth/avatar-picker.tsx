"use client";

import { cn } from "cn";
import { ImagePlusIcon, UserIcon } from "lucide-react";
import { useTranslations } from "next-intl";
import { useEffect, useEffectEvent, useId, useRef } from "react";
import { Button } from "@/components/ui/button";
import { Spinner } from "@/components/ui/spinner";

/** Matches the server's limit; the server re-checks everything. */
const PHOTO_MAX_BYTES = 5 * 1024 * 1024;
const PHOTO_ACCEPT =
  "image/jpeg,image/png,image/webp,image/gif,image/avif,image/heic,image/heif";

/** A translator for `auth.photo.errors`. */
export type PhotoErrorTranslator = ReturnType<
  typeof useTranslations<"auth.photo.errors">
>;

/**
 * A quick client-side check for instant feedback; not a security control.
 * The problem in `t`'s language, or null. In a component,
 * `usePrecheckPhoto()` supplies the translator.
 */
function precheckPhoto(file: File, t: PhotoErrorTranslator): string | null {
  if (file.size > PHOTO_MAX_BYTES) {
    return t("tooLarge");
  }
  if (file.type && !file.type.startsWith("image/")) {
    return t("notImage");
  }
  if (file.type === "image/svg+xml") {
    return t("unsupported");
  }
  return null;
}

/** `precheckPhoto` in the page's language. */
export function usePrecheckPhoto() {
  const t = useTranslations("auth.photo.errors");
  return (file: File) => precheckPhoto(file, t);
}

function initials(name: string): string {
  const parts = name.trim().split(/\s+/).filter(Boolean);
  const letters =
    (parts[0]?.[0] ?? "") + (parts.length > 1 ? (parts.at(-1)?.[0] ?? "") : "");
  return letters.toUpperCase();
}

function AvatarFace({
  imageUrl,
  letters,
}: {
  imageUrl: string | null;
  letters: string;
}) {
  if (imageUrl) {
    return (
      // biome-ignore lint/performance/noImgElement: a blob preview or our own authenticated route; next/image cannot optimize either.
      <img
        src={imageUrl}
        alt=""
        className="size-full object-cover outline outline-1 outline-black/10 -outline-offset-1 dark:outline-white/10"
      />
    );
  }
  if (letters) {
    return <span className="font-medium text-lg">{letters}</span>;
  }
  return <UserIcon aria-hidden className="size-6" />;
}

export function AvatarPicker({
  imageUrl,
  name,
  onSelect,
  onRemove,
  pending = false,
  optional = false,
  invalid = false,
  describedBy,
}: {
  imageUrl: string | null;
  name: string;
  onSelect: (file: File) => void;
  onRemove?: () => void;
  pending?: boolean;
  /** Shows "(optional)" next to the label. */
  optional?: boolean;
  invalid?: boolean;
  describedBy?: string;
}) {
  const t = useTranslations("auth.photo");
  const inputId = useId();
  const input = useRef<HTMLInputElement>(null);
  const letters = initials(name);

  // A photo chosen before the page hydrated sits in the input with no
  // change handler to see it: take it over once, on mount.
  const adoptEarlyFile = useEffectEvent((element: HTMLInputElement) => {
    const file = element.files?.[0];
    element.value = "";
    if (file) {
      onSelect(file);
    }
  });
  useEffect(() => {
    if (input.current?.files?.length) {
      adoptEarlyFile(input.current);
    }
  }, []);

  return (
    <div className="flex items-center gap-4">
      <div
        className={cn(
          "relative flex size-16 shrink-0 items-center justify-center overflow-hidden rounded-full bg-default text-muted-foreground",
          invalid && "ring-2 ring-danger",
        )}
      >
        <AvatarFace imageUrl={imageUrl} letters={letters} />
        {pending ? (
          <span className="absolute inset-0 flex items-center justify-center bg-background/60">
            <Spinner size="sm" />
          </span>
        ) : null}
      </div>
      <div className="flex min-w-0 flex-col gap-1">
        <label htmlFor={inputId} className="font-medium text-sm">
          {t("label")}
          {optional ? (
            <span className="font-normal text-muted-foreground">
              {" "}
              {t("optional")}
            </span>
          ) : null}
        </label>
        <div className="flex flex-wrap gap-2">
          <Button
            type="button"
            size="sm"
            variant="secondary"
            disabled={pending}
            onClick={() => input.current?.click()}
            aria-describedby={describedBy}
          >
            <ImagePlusIcon />
            {imageUrl ? t("change") : t("upload")}
          </Button>
          {imageUrl && onRemove ? (
            <Button
              type="button"
              size="sm"
              variant="ghost"
              disabled={pending}
              onClick={onRemove}
            >
              {t("remove")}
            </Button>
          ) : null}
        </div>
        <input
          ref={input}
          id={inputId}
          type="file"
          accept={PHOTO_ACCEPT}
          className="sr-only"
          tabIndex={-1}
          onChange={(event) => {
            const file = event.target.files?.[0];
            event.target.value = "";
            if (file) {
              onSelect(file);
            }
          }}
        />
      </div>
    </div>
  );
}
