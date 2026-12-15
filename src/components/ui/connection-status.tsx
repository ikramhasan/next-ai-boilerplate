"use client";

import { cn } from "cn";
import {
  CircleCheckIcon,
  CloudOffIcon,
  InboxIcon,
  RefreshCwIcon,
} from "lucide-react";
import { useTranslations } from "next-intl";
import {
  type ComponentProps,
  type ReactNode,
  useEffect,
  useEffectEvent,
  useState,
} from "react";
import { Spinner } from "@/components/ui/spinner";

// Connection status: a small pill that floats above the composer while the
// live stream is interrupted. It is absolutely positioned (bottom of the
// pill 8px above the top of its positioned parent, centered), so it never
// moves the composer or the message list when it comes or goes. Put it inside
// the composer's `relative` wrapper.
//
// A 32px `overlay` pill with the overlay shadow, 12px medium text and a 14px
// status icon: a spinner while reconnecting ("Reconnecting · attempt 3"), a
// warning cloud when offline, a success check when the stream resumed (gone
// after 2.5s), and an inbox when the reply finished while you were away.
// It enters with opacity, a 4px rise and 0.96 scale over 200ms
// (ease-out-quint) and leaves faster (150ms), both CSS transitions, so a
// status that flaps mid-animation retargets instead of restarting. Reduced
// motion keeps only the fade. The positioner is a permanent `status` live
// region, so every change is announced politely.
//
//   <div className="relative">
//     <ConnectionStatus status="reconnecting" attempt={2} />
//     <PromptInput … />
//   </div>

type ConnectionState =
  | "connected"
  | "reconnecting"
  | "offline"
  | "resumed"
  | "completed-away";

type VisibleState = Exclude<ConnectionState, "connected">;

const icons: Record<VisibleState, ReactNode> = {
  reconnecting: <Spinner color="current" className="size-3.5" />,
  offline: <CloudOffIcon />,
  resumed: <CircleCheckIcon />,
  "completed-away": <InboxIcon />,
};

function DefaultLabel({
  status,
  attempt,
}: {
  status: VisibleState;
  attempt: number | undefined;
}) {
  const t = useTranslations("ui.connectionStatus");
  switch (status) {
    case "reconnecting":
      return attempt && attempt > 1
        ? t.rich("reconnectingAttempt", {
            attempt,
            separator: (chunks) => <span aria-hidden="true">{chunks}</span>,
            sr: (chunks) => <span className="sr-only">{chunks}</span>,
            number: (chunks) => <span className="tabular-nums">{chunks}</span>,
          })
        : t("reconnecting");
    case "offline":
      return t("offline");
    case "resumed":
      return t("resumed");
    case "completed-away":
      return t("completedAway");
  }
}

const EXIT_MS = 150;

function ConnectionStatus({
  status,
  attempt,
  label,
  dismissAfter,
  onDismiss,
  className,
  children,
  ...props
}: Omit<ComponentProps<"div">, "children"> & {
  /** `connected` hides the pill. */
  status: ConnectionState;
  /** Reconnect attempt, shown from the second one. */
  attempt?: number;
  /** Replaces the default text. */
  label?: ReactNode;
  /**
   * Milliseconds before the pill hides itself. Defaults to 2500 for
   * `resumed` and never for the others. `null` never hides.
   */
  dismissAfter?: number | null;
  /** Called when the pill hides itself. */
  onDismiss?: () => void;
  /** An action inside the pill, such as a ConnectionStatusAction. */
  children?: ReactNode;
}) {
  const visible = status !== "connected";
  const delay =
    dismissAfter === undefined
      ? status === "resumed"
        ? 2500
        : null
      : dismissAfter;

  // Auto-dismiss is per status: a new status shows again.
  const [dismissed, setDismissed] = useState<ConnectionState | null>(null);
  const [prevStatus, setPrevStatus] = useState(status);
  if (status !== prevStatus) {
    setPrevStatus(status);
    setDismissed(null);
  }
  const open = visible && dismissed !== status;

  // The last visible status stays rendered while the pill fades out.
  const [shown, setShown] = useState<VisibleState | null>(
    visible ? status : null,
  );
  if (open && shown !== status) setShown(status as VisibleState);

  const dismiss = useEffectEvent(() => {
    setDismissed(status);
    onDismiss?.();
  });

  useEffect(() => {
    if (!open || delay === null || !Number.isFinite(delay)) return;
    const timer = setTimeout(dismiss, delay);
    return () => clearTimeout(timer);
  }, [open, delay]);

  useEffect(() => {
    if (open || shown === null) return;
    const timer = setTimeout(() => setShown(null), EXIT_MS);
    return () => clearTimeout(timer);
  }, [open, shown]);

  return (
    <div
      role="status"
      data-slot="connection-status"
      className={cn(
        "pointer-events-none absolute inset-x-0 bottom-full z-10 mb-2 flex justify-center px-2",
        className,
      )}
      {...props}
    >
      {shown ? (
        <div
          data-slot="connection-status-pill"
          data-status={shown}
          data-open={open || undefined}
          className={cn(
            "flex h-8 max-w-full min-w-0 items-center gap-2 rounded-full bg-overlay ps-3 pe-3 text-xs font-medium text-overlay-foreground shadow-overlay has-data-[slot=connection-status-action]:pe-1",
            "translate-y-1 scale-96 opacity-0 [transition:opacity_150ms_var(--ease-out-quint),translate_150ms_var(--ease-out-quint),scale_150ms_var(--ease-out-quint)] data-open:pointer-events-auto data-open:translate-y-0 data-open:scale-100 data-open:opacity-100 data-open:duration-200 data-open:starting:translate-y-1 data-open:starting:scale-96 data-open:starting:opacity-0 motion-reduce:translate-y-0! motion-reduce:scale-100!",
          )}
        >
          <span
            aria-hidden="true"
            data-slot="connection-status-icon"
            className="flex size-3.5 shrink-0 items-center justify-center text-muted-foreground [&>svg]:size-3.5 in-data-[status=completed-away]:text-primary in-data-[status=offline]:text-warning in-data-[status=resumed]:text-success"
          >
            {icons[shown]}
          </span>
          <span
            key={shown}
            data-slot="connection-status-label"
            className="min-w-0 truncate transition-opacity duration-150 ease-out-quint starting:opacity-0 motion-reduce:transition-none"
          >
            {label ?? <DefaultLabel status={shown} attempt={attempt} />}
          </span>
          {children}
        </div>
      ) : null}
    </div>
  );
}

// A compact pill button ("Retry now", "Show"), 24px tall with a 32px hit area.
function ConnectionStatusAction({
  className,
  type = "button",
  children,
  ...props
}: ComponentProps<"button">) {
  return (
    <button
      type={type}
      data-slot="connection-status-action"
      className={cn(
        "relative inline-flex h-6 shrink-0 cursor-pointer items-center gap-1 rounded-full bg-default px-2.5 text-xs font-medium text-default-foreground no-highlight outline-none [transition:background-color_100ms_var(--ease-out),scale_150ms_var(--ease-out)] after:absolute after:-inset-1 hover:bg-default-hover focus-visible:focus-ring active:scale-[0.97] motion-reduce:transition-none [&>svg]:size-3",
        className,
      )}
      {...props}
    >
      {children ?? (
        <>
          <RefreshCwIcon aria-hidden="true" />
          Retry now
        </>
      )}
    </button>
  );
}

export { type ConnectionState, ConnectionStatus, ConnectionStatusAction };
