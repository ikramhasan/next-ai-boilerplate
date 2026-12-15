"use client";

import { useTranslations } from "next-intl";
import { useState, useTransition } from "react";
import { AppHeader } from "@/components/app-shell/app-header";
import { ConnectionLogo } from "@/components/connections/connection-logo";
import { Button, buttonVariants } from "@/components/ui/button";
import { Spinner } from "@/components/ui/spinner";
import { Link } from "@/i18n/navigation";
import { completeMockAuthorizeAction } from "./actions";

/** The mock provider's consent screen: plain, for tests and development. */
export function MockAuthorizeView({
  token,
  toolkit,
}: {
  token: string;
  toolkit: { name: string; logoUrl: string | null } | null;
}) {
  const t = useTranslations("connections.mockAuthorize");
  const [pending, start] = useTransition();
  const [choice, setChoice] = useState<"allow" | "deny" | null>(null);
  const [error, setError] = useState<string | null>(null);

  function decide(decision: "allow" | "deny") {
    setChoice(decision);
    setError(null);
    start(async () => {
      const result = await completeMockAuthorizeAction({ token, decision });
      if (!result.ok) {
        setError(result.error);
      }
    });
  }

  return (
    <div className="flex min-h-dvh flex-col">
      <AppHeader title={t("title")} />
      <main className="flex flex-1 items-center justify-center px-4 pt-6 pb-16">
        <div className="flex w-full max-w-sm flex-col items-center gap-5 rounded-3xl bg-surface p-6 text-center shadow-surface">
          <p className="rounded-full bg-warning-soft px-2.5 py-0.5 font-medium text-warning-soft-foreground text-xs">
            {t("badge")}
          </p>
          {toolkit ? (
            <>
              <ConnectionLogo
                name={toolkit.name}
                logoUrl={toolkit.logoUrl}
                size="lg"
              />
              <div className="flex flex-col gap-2">
                <h1 className="text-balance font-semibold text-xl tracking-tight [overflow-wrap:anywhere]">
                  {t("heading", { name: toolkit.name })}
                </h1>
                <p className="text-pretty text-muted-foreground text-sm">
                  {t("body")}
                </p>
              </div>
              {error ? (
                <p role="alert" className="text-danger text-sm">
                  {error}
                </p>
              ) : null}
              <div className="flex w-full gap-2">
                <Button
                  variant="tertiary"
                  className="flex-1"
                  aria-disabled={pending || undefined}
                  onClick={() => !pending && decide("deny")}
                >
                  {pending && choice === "deny" ? <Spinner size="sm" /> : null}
                  {t("deny")}
                </Button>
                <Button
                  className="flex-1"
                  aria-disabled={pending || undefined}
                  onClick={() => !pending && decide("allow")}
                >
                  {pending && choice === "allow" ? <Spinner size="sm" /> : null}
                  {t("allow")}
                </Button>
              </div>
            </>
          ) : (
            <>
              <h1 className="font-semibold text-xl tracking-tight">
                {t("expiredTitle")}
              </h1>
              <p className="text-pretty text-muted-foreground text-sm">
                {t("expiredBody")}
              </p>
              <Link
                href="/connections"
                className={buttonVariants({ variant: "tertiary" })}
              >
                {t("back")}
              </Link>
            </>
          )}
        </div>
      </main>
    </div>
  );
}
