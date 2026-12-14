import type { ReactNode } from "react";

/** The usage page's title block; static, so it prerenders with the shell. */
export function UsagePageHeader() {
  return (
    <header className="flex flex-col gap-1">
      <h1 className="font-semibold text-2xl tracking-tight">Usage</h1>
      <p className="text-pretty text-muted-foreground text-sm">
        What you have spent on Claude, on which models, and how close you are to
        today&rsquo;s limit.
      </p>
    </header>
  );
}

/** Width and padding of the page, inside the app shell or on its own. */
export function UsagePageFrame({ children }: { children: ReactNode }) {
  return (
    <div className="mx-auto flex w-full max-w-6xl flex-col gap-6 px-4 pt-6 pb-[max(3rem,env(safe-area-inset-bottom))] sm:px-6 sm:pt-10">
      {children}
    </div>
  );
}
