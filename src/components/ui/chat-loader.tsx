import { cn } from "cn";
import { Spinner } from "@/components/ui/spinner";

// HeroUI Pro ChatLoader: placeholders while an assistant response loads.
// - Skeleton: a chat-message-shaped row (12px gap): a 32px `default` avatar
//   disc and a column of 12px `default` lines (6px radius, 8px apart) at
//   100%, 85%, and 65% width. It doesn't animate. `size` sm/lg makes the
//   avatar 24/36px and the lines 10/14px tall.
// - Dots, Pulse, Spinner: HeroUI's deprecated loaders, kept for the demo. Use
//   Loader (`dots`, `pulse`, `ring`) instead. Dots are 6px `muted` dots that
//   swell from 0.85 and 35% in turn (1.2s, 120ms apart); Pulse is an 8px
//   `primary` dot breathing from 0.92 and 45% (1.4s). Under reduced motion
//   they hold still at 70%.

type ChatLoaderSize = "sm" | "md" | "lg";

function ChatLoaderSkeleton({
  size = "md",
  label,
  className,
  children,
  ...props
}: React.ComponentProps<"div"> & {
  /** Avatar and line size. */
  size?: ChatLoaderSize;
  /** Status text announced while the skeleton shows. */
  label?: string;
}) {
  return (
    <div
      data-slot="chat-loader-skeleton"
      data-size={size}
      aria-busy="true"
      className={cn(
        "group/chat-loader flex w-full items-start gap-3",
        className,
      )}
      {...props}
    >
      {label ? (
        <span role="status" className="sr-only">
          {label}
        </span>
      ) : null}
      {children ?? (
        <>
          <ChatLoaderSkeletonAvatar />
          <ChatLoaderSkeletonBlock>
            <ChatLoaderSkeletonLine />
            <ChatLoaderSkeletonLine />
            <ChatLoaderSkeletonLine />
          </ChatLoaderSkeletonBlock>
        </>
      )}
    </div>
  );
}

function ChatLoaderSkeletonAvatar({
  className,
  ...props
}: React.ComponentProps<"div">) {
  return (
    <div
      data-slot="chat-loader-skeleton-avatar"
      className={cn(
        "size-8 shrink-0 rounded-full bg-default group-data-[size=lg]/chat-loader:size-9 group-data-[size=sm]/chat-loader:size-6",
        className,
      )}
      {...props}
    />
  );
}

function ChatLoaderSkeletonBlock({
  className,
  ...props
}: React.ComponentProps<"div">) {
  return (
    <div
      data-slot="chat-loader-skeleton-block"
      className={cn("flex min-w-0 flex-1 flex-col gap-2", className)}
      {...props}
    />
  );
}

// The second and third lines of a block are 85% and 65% wide.
function ChatLoaderSkeletonLine({
  className,
  ...props
}: React.ComponentProps<"div">) {
  return (
    <div
      data-slot="chat-loader-skeleton-line"
      className={cn(
        "h-3 w-full rounded-md bg-default nth-2:w-[85%] nth-3:w-[65%] group-data-[size=lg]/chat-loader:h-3.5 group-data-[size=sm]/chat-loader:h-2.5",
        className,
      )}
      {...props}
    />
  );
}

// Status props of the deprecated loaders: a hidden name, or decorative.
function loaderStatus(label: string | undefined) {
  return label
    ? ({ role: "status", "aria-label": label } as const)
    : ({ "aria-hidden": true } as const);
}

/** @deprecated Use `<Loader variant="dots" />`. */
function ChatLoaderDots({
  size = "md",
  label,
  className,
  ...props
}: React.ComponentProps<"span"> & {
  size?: ChatLoaderSize;
  label?: string;
}) {
  return (
    <span
      data-slot="chat-loader-dots"
      data-size={size}
      {...loaderStatus(label)}
      className={cn(
        "group/chat-loader inline-flex items-center gap-1",
        className,
      )}
      {...props}
    >
      {[0, 1, 2].map((index) => (
        <span
          key={index}
          className="size-1.5 animate-chat-loader-bounce rounded-full bg-muted-foreground group-data-[size=lg]/chat-loader:size-2 group-data-[size=sm]/chat-loader:size-1.25 first:[animation-delay:-0.24s] nth-2:[animation-delay:-0.12s] motion-reduce:animate-none motion-reduce:opacity-70"
        />
      ))}
    </span>
  );
}

/** @deprecated Use `<Loader variant="pulse" />`. */
function ChatLoaderPulse({
  size = "md",
  label,
  className,
  ...props
}: React.ComponentProps<"span"> & {
  size?: ChatLoaderSize;
  label?: string;
}) {
  return (
    <span
      data-slot="chat-loader-pulse"
      data-size={size}
      {...loaderStatus(label)}
      className={cn(
        "inline-block size-2 animate-chat-loader-pulse rounded-full bg-primary data-[size=lg]:size-2.5 data-[size=sm]:size-1.5 motion-reduce:animate-none motion-reduce:opacity-70",
        className,
      )}
      {...props}
    />
  );
}

/** @deprecated Use `<Loader variant="ring" />`; `size="md"` (24px) is Loader `size="lg"`. */
function ChatLoaderSpinner({
  size = "md",
  label,
  className,
  ...props
}: React.ComponentProps<"span"> & {
  size?: ChatLoaderSize;
  label?: string;
}) {
  return (
    <span
      data-slot="chat-loader-spinner"
      {...loaderStatus(label)}
      className={cn("inline-flex", className)}
      {...props}
    >
      <Spinner size={size} aria-hidden="true" />
    </span>
  );
}

export {
  ChatLoaderDots,
  ChatLoaderPulse,
  ChatLoaderSkeleton,
  ChatLoaderSkeletonAvatar,
  ChatLoaderSkeletonBlock,
  ChatLoaderSkeletonLine,
  ChatLoaderSpinner,
};
