import { AuthCard } from "@/components/auth/auth-card";
import { Skeleton } from "@/components/ui/skeleton";

const ROW_KEYS = ["first", "second", "third", "fourth"];

/** Loading state for a signed-out page, the same size as the real card. */
export function AuthCardSkeleton({ rows = 2 }: { rows?: number }) {
  return (
    <AuthCard title={<Skeleton className="h-7 w-32" />}>
      <div className="flex flex-col gap-4" aria-busy="true">
        {ROW_KEYS.slice(0, rows).map((key) => (
          <div key={key} className="flex flex-col gap-2">
            <Skeleton className="h-4 w-20" />
            <Skeleton className="h-10 w-full rounded-xl md:h-9" />
          </div>
        ))}
        <Skeleton className="h-10 w-full rounded-3xl md:h-9" />
      </div>
    </AuthCard>
  );
}
