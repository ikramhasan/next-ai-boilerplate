import { cn } from "cn";
import type { ReactNode } from "react";

/*
 * The pieces of the composer's tray (`chat-tray.tsx`): what waits for the
 * user (an approval, questions, apps to connect) sits on the composer, so
 * the decision is where the user types. A header line (a mark, the
 * question, the actions) over an optional body.
 */

/** The tray's frame around the composer: what waits, then the field. */
export function ComposerTrayFrame({
  tray,
  children,
}: {
  tray: ReactNode;
  children: ReactNode;
}) {
  if (!tray) {
    return children;
  }
  return (
    <div
      data-slot="composer-tray"
      className="flex min-w-0 flex-col gap-1 rounded-[20px] bg-default/55 p-1"
    >
      <div className="min-w-0 transition-[opacity,translate] duration-200 ease-out starting:translate-y-1 starting:opacity-0 motion-reduce:transition-none">
        {tray}
      </div>
      {children}
    </div>
  );
}

/** A small square before the tray's question: an icon or an app's logo. */
export function TrayMark({
  children,
  className,
}: {
  children: ReactNode;
  className?: string;
}) {
  return (
    <span
      aria-hidden="true"
      className={cn(
        "flex size-6 shrink-0 items-center justify-center rounded-lg bg-default text-muted-foreground [&>svg]:size-3.5",
        className,
      )}
    >
      {children}
    </span>
  );
}

/** The tray's first line: the mark, the question and its actions. */
export function TrayHeader({
  mark,
  title,
  actions,
  className,
}: {
  mark?: ReactNode;
  title: ReactNode;
  actions?: ReactNode;
  className?: string;
}) {
  return (
    <div
      className={cn(
        "flex min-h-11 min-w-0 flex-wrap items-center gap-x-2.5 gap-y-1 py-1.5 ps-2.5 pe-1.5",
        className,
      )}
    >
      {mark}
      <h3 className="min-w-0 flex-[1_1_8rem] text-sm font-medium text-pretty wrap-break-word text-foreground">
        {title}
      </h3>
      {actions ? (
        <div className="ms-auto flex shrink-0 items-center gap-1">
          {actions}
        </div>
      ) : null}
    </div>
  );
}
