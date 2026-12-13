import { Card } from "@/components/ui/card";
import { Skeleton } from "@/components/ui/skeleton";

const SECTION_KEYS = ["first", "second", "third", "fourth", "fifth"];

/** Loading state for a settings page: cards the size of the real ones. */
export function SettingsPageSkeleton({ sections = 2 }: { sections?: number }) {
  return (
    <div className="flex flex-col gap-6" aria-busy="true">
      {SECTION_KEYS.slice(0, sections).map((key) => (
        <Card key={key} className="gap-4 p-5 sm:p-6">
          <div className="flex flex-col gap-2">
            <Skeleton className="h-5 w-32" />
            <Skeleton className="h-4 w-64 max-w-full" />
          </div>
          <Skeleton className="h-10 w-full rounded-xl md:h-9" />
          <Skeleton className="h-10 w-full rounded-xl md:h-9" />
        </Card>
      ))}
    </div>
  );
}
