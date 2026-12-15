"use client";

import { cn } from "cn";
import { CheckIcon, XIcon } from "lucide-react";
import { useTranslations } from "next-intl";
import { useEffect, useEffectEvent } from "react";
import { AppHeader } from "@/components/app-shell/app-header";
import { buttonVariants } from "@/components/ui/button";
import { Skeleton } from "@/components/ui/skeleton";
import { toast } from "@/components/ui/toast";
import { type AppHref, Link } from "@/i18n/navigation";
import { useAppRouter } from "@/i18n/use-app-router";
import { announceConnectionChange } from "@/lib/connections/broadcast";
import { ConnectButton } from "./connect-button";
import { ConnectionLogo } from "./connection-logo";

/*
 * Where the browser lands after the provider's sign-in page. The server
 * decides the outcome (`success` only when the account id in the URL is
 * the user's own, active account for that app); this only shows it.
 *
 * Either way the other tabs hear about it (the catalogue, the chat's
 * Connect card). After a success with a way back (`returnTo`, the
 * catalogue) it continues there with a toast; without one (the flow was
 * opened in a new tab from a chat) it says the tab can be closed.
 */

export type ConnectionCallbackResult = "success" | "failed" | "unverified";

export interface ConnectionCallbackToolkit {
  slug: string;
  name: string;
  logoUrl: string | null;
}

type Translate = ReturnType<typeof useTranslations<"connections.callback">>;

function copyFor(
  t: Translate,
  result: ConnectionCallbackResult,
  name: string | null,
  continuing: boolean,
): { title: string; body: string } {
  if (result === "success") {
    return {
      title: name ? t("connected", { name }) : t("connectedUnnamed"),
      body: continuing ? t("returning") : t("connectedNewTab"),
    };
  }
  if (result === "unverified") {
    return {
      title: name ? t("unverified", { name }) : t("unverifiedUnnamed"),
      body: t("unverifiedBody"),
    };
  }
  return {
    title: name ? t("failed", { name }) : t("failedUnnamed"),
    body: t("failedBody"),
  };
}

export function ConnectionCallbackView({
  result,
  toolkit,
  returnTo,
  announce = true,
}: {
  result: ConnectionCallbackResult;
  toolkit: ConnectionCallbackToolkit | null;
  returnTo: AppHref | null;
  /** Off in stories: no messages to other tabs, no redirect. */
  announce?: boolean;
}) {
  const router = useAppRouter();
  const t = useTranslations("connections.callback");
  const tPage = useTranslations("connections.page");
  const copy = copyFor(t, result, toolkit?.name ?? null, returnTo !== null);

  const onLoad = useEffectEvent(() => {
    if (!(announce && toolkit)) {
      return;
    }
    announceConnectionChange({
      toolkit: toolkit.slug,
      status: result === "success" ? "connected" : "failed",
    });
    if (result === "success" && returnTo) {
      toast.add({
        title: t("connected", { name: toolkit.name }),
        type: "success",
      });
      router.replace(returnTo);
    }
  });
  useEffect(() => onLoad(), []);

  return (
    <div className="flex min-h-dvh flex-col">
      <AppHeader title={tPage("title")} />
      <main className="flex flex-1 items-center justify-center px-4 pt-6 pb-[max(4rem,env(safe-area-inset-bottom))]">
        <div className="flex w-full max-w-sm flex-col items-center gap-5 text-center">
          <div className="relative">
            {toolkit ? (
              <ConnectionLogo
                name={toolkit.name}
                logoUrl={toolkit.logoUrl}
                size="lg"
              />
            ) : (
              <span className="flex size-16 items-center justify-center rounded-2xl bg-default" />
            )}
            <span
              aria-hidden
              className={cn(
                "absolute -end-1.5 -bottom-1.5 flex size-6 items-center justify-center rounded-full ring-2 ring-background",
                result === "success"
                  ? "bg-success text-success-foreground"
                  : "bg-danger text-danger-foreground",
              )}
            >
              {result === "success" ? (
                <CheckIcon className="size-3.5" strokeWidth={3} />
              ) : (
                <XIcon className="size-3.5" strokeWidth={3} />
              )}
            </span>
          </div>
          <div className="flex flex-col gap-2">
            <h1
              className="text-balance font-semibold text-xl tracking-tight [overflow-wrap:anywhere]"
              data-testid="connection-callback-title"
            >
              {copy.title}
            </h1>
            <p className="text-pretty text-muted-foreground text-sm">
              {copy.body}
            </p>
          </div>
          <CallbackActions
            result={result}
            toolkit={toolkit}
            returnTo={returnTo}
          />
        </div>
      </main>
    </div>
  );
}

function CallbackActions({
  result,
  toolkit,
  returnTo,
}: {
  result: ConnectionCallbackResult;
  toolkit: ConnectionCallbackToolkit | null;
  returnTo: AppHref | null;
}) {
  const t = useTranslations("connections.callback");
  if (result === "success" && !returnTo) {
    return (
      <Link href="/" className={buttonVariants({ size: "sm" })}>
        {t("goToApp")}
      </Link>
    );
  }
  const continueTo: AppHref = returnTo ?? "/connections";
  if (result === "success") {
    return (
      <Link href={continueTo} className={buttonVariants({ size: "sm" })}>
        {t("continue")}
      </Link>
    );
  }
  return (
    <div className="flex flex-wrap items-center justify-center gap-2">
      {result === "failed" && toolkit ? (
        <ConnectButton
          toolkit={toolkit.slug}
          name={toolkit.name}
          action="retry"
          variant="default"
          {...(returnTo ? { returnTo } : {})}
        />
      ) : null}
      <Link
        href={continueTo}
        className={buttonVariants({ size: "sm", variant: "tertiary" })}
      >
        {t("back")}
      </Link>
    </div>
  );
}

export function ConnectionCallbackSkeleton() {
  const t = useTranslations("connections.page");
  return (
    <div className="flex min-h-dvh flex-col" aria-busy="true">
      <AppHeader title={t("title")} />
      <div className="flex flex-1 items-center justify-center px-4 pt-6 pb-[max(4rem,env(safe-area-inset-bottom))]">
        <div className="flex w-full max-w-sm flex-col items-center gap-5">
          <Skeleton className="size-16 rounded-2xl" />
          <div className="flex w-full flex-col items-center gap-2">
            <Skeleton className="h-6 w-56" />
            <Skeleton className="h-4 w-72 max-w-full" />
            <Skeleton className="h-4 w-48" />
          </div>
          <Skeleton className="h-9 w-32 rounded-3xl md:h-8" />
        </div>
      </div>
    </div>
  );
}
