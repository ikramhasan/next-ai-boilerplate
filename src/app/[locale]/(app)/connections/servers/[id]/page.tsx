import { ChevronLeftIcon } from "lucide-react";
import type { Metadata } from "next";
import { notFound } from "next/navigation";
import { getTranslations } from "next-intl/server";
import { Suspense } from "react";
import { AppHeader } from "@/components/app-shell/app-header";
import { ServerViewContainer } from "@/components/mcp/server-view-container";
import { Skeleton } from "@/components/ui/skeleton";
import { Link } from "@/i18n/navigation";
import { requireUser } from "@/lib/auth/session";
import { mcpCallbackUrl, mcpServersEnabled } from "@/lib/mcp/config";
import { isUuid } from "@/lib/mcp/requests";
import { serverDetail } from "@/lib/mcp/store";

export async function generateMetadata(): Promise<Metadata> {
  const t = await getTranslations("metadata");
  return { title: t("server") };
}

/** One of the user's own MCP servers. Per request, behind <Suspense>. */
export default async function ServerPage(
  props: PageProps<"/[locale]/connections/servers/[id]">,
) {
  const t = await getTranslations("connections.servers.page");
  return (
    <div className="flex min-h-dvh flex-col">
      <AppHeader title={t("back")} />
      <div className="mx-auto flex w-full max-w-2xl flex-1 flex-col gap-4 px-4 pt-4 pb-[max(3rem,env(safe-area-inset-bottom))] sm:px-6 sm:pt-8">
        <Link
          href="/connections"
          className="-ms-1 flex w-fit items-center gap-1 rounded-md pe-1 text-sm text-muted-foreground outline-none transition-colors duration-150 hover:text-foreground focus-visible:focus-ring"
        >
          <ChevronLeftIcon aria-hidden className="size-4 rtl:-scale-x-100" />
          {t("back")}
        </Link>
        <Suspense fallback={<ServerSkeleton />}>
          <Server {...props} />
        </Suspense>
      </div>
    </div>
  );
}

function ServerSkeleton() {
  return (
    <div aria-hidden className="flex flex-col gap-5">
      <div className="flex items-center gap-3">
        <Skeleton className="size-12 rounded-xl" />
        <div className="flex flex-1 flex-col gap-2">
          <Skeleton className="h-5 w-32" />
          <Skeleton className="h-3.5 w-44" />
        </div>
      </div>
      <Skeleton className="h-64 w-full rounded-3xl" />
    </div>
  );
}

async function Server({
  params,
  searchParams,
}: PageProps<"/[locale]/connections/servers/[id]">) {
  const { id } = await params;
  const { signin } = await searchParams;
  const user = await requireUser(
    isUuid(id) ? `/connections/servers/${id}` : "/connections",
  );
  const server =
    mcpServersEnabled() && isUuid(id) ? await serverDetail(user.id, id) : null;
  if (!server) {
    notFound();
  }
  return (
    <ServerViewContainer
      server={server}
      redirectUrl={mcpCallbackUrl()}
      signedIn={signin === "done" || signin === "failed" ? signin : null}
    />
  );
}
