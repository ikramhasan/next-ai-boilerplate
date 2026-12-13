import type { ReactNode } from "react";
import { Toaster } from "@/components/ui/toast";
import { TooltipProvider } from "@/components/ui/tooltip";

/**
 * App-wide client context. Add new providers here (auth, data fetching, …)
 * rather than in the root layout, so the layout stays a pure document shell.
 */
export function Providers({ children }: { children: ReactNode }) {
  return (
    <TooltipProvider>
      <Toaster>{children}</Toaster>
    </TooltipProvider>
  );
}
