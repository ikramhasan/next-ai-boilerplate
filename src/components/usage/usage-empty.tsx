import { ChartColumnIcon } from "lucide-react";
import Link from "next/link";
import { buttonVariants } from "@/components/ui/button";
import {
  Empty,
  EmptyContent,
  EmptyDescription,
  EmptyHeader,
  EmptyMedia,
  EmptyTitle,
} from "@/components/ui/empty";
import { formatCost } from "@/lib/ai/pricing/format";

/** No model calls in the range (or ever). */
export function UsageEmpty({
  rangeLabel,
  capNanoUsd,
}: {
  /** e.g. "the last 30 days". */
  rangeLabel: string;
  capNanoUsd: number;
}) {
  return (
    <Empty className="rounded-2xl bg-surface-secondary" size="lg">
      <EmptyHeader>
        <EmptyMedia variant="icon">
          <ChartColumnIcon />
        </EmptyMedia>
        <EmptyTitle>No usage in {rangeLabel}</EmptyTitle>
        <EmptyDescription className="max-w-sm text-pretty">
          Every message you send is counted here: tokens by type, cost and the
          model that answered. Your daily limit is {formatCost(capNanoUsd)},
          reset at 00:00 UTC.
        </EmptyDescription>
      </EmptyHeader>
      <EmptyContent>
        <Link href="/" className={buttonVariants({ size: "sm" })}>
          Start a chat
        </Link>
      </EmptyContent>
    </Empty>
  );
}
