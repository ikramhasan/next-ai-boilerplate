"use client";

import { PlusIcon } from "lucide-react";
import { useTranslations } from "next-intl";
import { useEffect, useState } from "react";
import { Button } from "@/components/ui/button";
import { Spinner } from "@/components/ui/spinner";

/*
 * Connect an app in this tab. The form POSTs to `/api/connections/link`:
 *
 * - With JavaScript (everyone, nearly): the same POST asks for JSON and
 *   the page goes to the returned sign-in URL with `location.assign`. A
 *   script navigation is not a form submission, so the CSP's `form-action`
 *   never sees the provider's own redirects (its hosted page hops to
 *   another host); any failure falls back to the plain submission below.
 * - Without: the browser submits the form and follows the 303 (the CSP's
 *   `form-action` lists the provider's sign-in hosts for this).
 *
 * Once submitted the button shows a spinner until the browser leaves;
 * coming back with Back (the page restored from the back/forward cache)
 * resets it.
 */
export function ConnectButton({
  toolkit,
  name,
  returnTo,
  action = "connect",
  variant = "tertiary",
  className,
}: {
  toolkit: string;
  /** The app's name, for the button's accessible label. */
  name: string;
  /** Where to continue after connecting (a same-origin path). */
  returnTo?: string;
  /** "Connect", or "Try again" after a sign-in that did not finish. */
  action?: "connect" | "retry";
  variant?: "default" | "tertiary";
  className?: string;
}) {
  const t = useTranslations("connections.card");
  const [submitted, setSubmitted] = useState(false);
  useEffect(() => {
    const reset = (event: PageTransitionEvent) => {
      if (event.persisted) {
        setSubmitted(false);
      }
    };
    window.addEventListener("pageshow", reset);
    return () => window.removeEventListener("pageshow", reset);
  }, []);
  return (
    <form
      method="post"
      action="/api/connections/link"
      onSubmit={(event) => {
        event.preventDefault();
        if (submitted) {
          return;
        }
        setSubmitted(true);
        const form = event.currentTarget;
        openSignIn(form).catch(() => {
          // The server answers this one with a 303: to the sign-in page,
          // or back to the catalogue with a notice.
          HTMLFormElement.prototype.submit.call(form);
        });
      }}
      className="contents"
    >
      <input type="hidden" name="toolkit" value={toolkit} />
      {returnTo ? <input type="hidden" name="return" value={returnTo} /> : null}
      <Button
        type="submit"
        size="sm"
        variant={variant}
        aria-label={
          action === "retry"
            ? t("retryLabel", { name })
            : t("connectLabel", { name })
        }
        aria-disabled={submitted || undefined}
        data-pending={submitted || undefined}
        className={className}
      >
        {submitted ? <Spinner size="sm" /> : <PlusIcon aria-hidden />}
        {action === "retry" ? t("retry") : t("connect")}
      </Button>
    </form>
  );
}

/** Mint the link as JSON and go there; throws for anything but a URL. */
async function openSignIn(form: HTMLFormElement): Promise<void> {
  const response = await fetch(form.action, {
    method: "POST",
    headers: { accept: "application/json" },
    body: new URLSearchParams(
      [...new FormData(form)].filter(
        (entry): entry is [string, string] => typeof entry[1] === "string",
      ),
    ),
  });
  if (response.status === 401) {
    // Signed out meanwhile: a reload goes through sign-in and back here.
    window.location.reload();
    return;
  }
  const body = (await response.json()) as { url?: unknown };
  if (!response.ok || typeof body.url !== "string") {
    throw new Error("No connect link.");
  }
  window.location.assign(body.url);
}
