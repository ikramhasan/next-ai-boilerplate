import type { Metadata } from "next";
import { notFound } from "next/navigation";
import { getTranslations } from "next-intl/server";
import { Suspense } from "react";
import { ConnectionCallbackSkeleton } from "@/components/connections/connection-callback-view";
import { requireUser } from "@/lib/auth/session";
import { getToolkit } from "@/lib/connections/catalogue";
import { connectionsMocked } from "@/lib/connections/config";
import { mockLinkToolkit } from "@/lib/connections/mock-backend";
import { MockAuthorizeView } from "./mock-authorize-view";

export async function generateMetadata(): Promise<Metadata> {
  const t = await getTranslations("metadata");
  return { title: t("connectMock") };
}

/**
 * Test scaffolding: the mock backend's stand-in for the provider's hosted
 * sign-in page. A 404 unless COMPOSIO_MOCK=true, so it does not exist in
 * a real deployment.
 */
export default function MockAuthorizePage(
  props: PageProps<"/[locale]/connections/mock-authorize">,
) {
  return (
    <Suspense fallback={<ConnectionCallbackSkeleton />}>
      <MockAuthorize {...props} />
    </Suspense>
  );
}

async function MockAuthorize({
  searchParams,
}: PageProps<"/[locale]/connections/mock-authorize">) {
  const params = await searchParams;
  const token = typeof params.token === "string" ? params.token : "";
  const user = await requireUser(
    `/connections/mock-authorize?${new URLSearchParams({ token }).toString()}`,
  );
  if (!connectionsMocked()) {
    notFound();
  }
  const slug = token ? mockLinkToolkit(token, user.id) : null;
  if (!slug) {
    return <MockAuthorizeView token={token} toolkit={null} />;
  }
  const toolkit = await getToolkit(slug);
  return (
    <MockAuthorizeView
      token={token}
      toolkit={{
        name: toolkit?.name ?? slug,
        logoUrl: toolkit?.logoUrl ?? null,
      }}
    />
  );
}
