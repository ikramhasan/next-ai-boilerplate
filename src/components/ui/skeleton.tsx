import { cva, type VariantProps } from "class-variance-authority";
import { cn } from "cn";

// HeroUI skeleton. `shimmer` (default) sweeps a highlight across the block
// every 2s. A shimmering skeleton that contains other skeletons drops their
// sweeps and passes one synchronized highlight over all of them; give it
// `bg-transparent` and the children `animation="none"`.
const skeletonVariants = cva(
  "pointer-events-none relative overflow-hidden rounded-sm bg-surface-tertiary/70",
  {
    variants: {
      animation: {
        shimmer: [
          "after:absolute after:inset-0 after:-translate-x-full after:animate-skeleton after:bg-linear-to-r after:from-transparent after:via-surface-tertiary after:to-transparent after:content-[''] motion-reduce:after:animate-none",
          "has-data-[slot=skeleton]:after:content-none [&_[data-slot=skeleton]]:after:content-none",
          "has-data-[slot=skeleton]:before:pointer-events-none has-data-[slot=skeleton]:before:absolute has-data-[slot=skeleton]:before:inset-0 has-data-[slot=skeleton]:before:z-10 has-data-[slot=skeleton]:before:-translate-x-full has-data-[slot=skeleton]:before:animate-skeleton has-data-[slot=skeleton]:before:bg-[linear-gradient(90deg,transparent_0%,rgba(255,255,255,0.5)_50%,transparent_100%)] has-data-[slot=skeleton]:before:mix-blend-overlay has-data-[slot=skeleton]:before:content-[''] motion-reduce:has-data-[slot=skeleton]:before:animate-none",
        ],
        pulse: "animate-pulse motion-reduce:animate-none",
        none: "",
      },
    },
    defaultVariants: {
      animation: "shimmer",
    },
  },
);

function Skeleton({
  className,
  animation = "shimmer",
  ...props
}: React.ComponentProps<"div"> & VariantProps<typeof skeletonVariants>) {
  return (
    <div
      data-slot="skeleton"
      data-animation={animation}
      className={cn(skeletonVariants({ animation }), className)}
      {...props}
    />
  );
}

export { Skeleton };
