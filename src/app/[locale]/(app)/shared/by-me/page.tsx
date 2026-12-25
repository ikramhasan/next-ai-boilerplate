import { Suspense } from "react";
import { SharedByMeContainer } from "@/components/share/shared-by-me";
import { SharedListSkeleton } from "@/components/share/shared-list";
import { readAppSettings } from "@/lib/admin/enforcement";
import { requireUser } from "@/lib/auth/session";
import { SHARED_BY_ME_STEP } from "@/lib/sharing/limits";
import { listSharedByMe } from "@/lib/sharing/owner";

/**
 * "Shared by me": every chat the user shared, public or with invited people
 * (`listSharedByMe`). `?show=` is how many are listed ("Show more").
 */
export default function SharedByMePage(
  props: PageProps<"/[locale]/shared/by-me">,
) {
  return (
    <Suspense fallback={<SharedListSkeleton />}>
      <List {...props} />
    </Suspense>
  );
}

/** A whole number of steps; anything else is the first one. */
function shownCount(value: string | string[] | undefined): number {
  const wanted = Number(value);
  return Number.isSafeInteger(wanted) && wanted > SHARED_BY_ME_STEP
    ? Math.min(wanted, SHARED_BY_ME_STEP * 100)
    : SHARED_BY_ME_STEP;
}

async function List({ searchParams }: PageProps<"/[locale]/shared/by-me">) {
  const user = await requireUser("/shared/by-me");
  const shown = shownCount((await searchParams).show);
  const [{ items, more }, settings] = await Promise.all([
    listSharedByMe(user.id, shown),
    readAppSettings(),
  ]);
  return (
    <SharedByMeContainer
      items={items}
      publicLinks={settings.publicLinksEnabled}
      moreHref={
        more ? `/shared/by-me?show=${shown + SHARED_BY_ME_STEP}` : undefined
      }
    />
  );
}
