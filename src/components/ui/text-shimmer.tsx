import { cn } from "cn";

// HeroUI Pro TextShimmer: a short label for streaming, thinking, or loading.
// The text renders at 45% of its color and a full-strength highlight with a
// 4ch falloff on each side sweeps across it every 2.5s (`ease`), from start to
// end. The color is `currentColor`, so text color utilities (such as
// `text-muted-foreground`) keep the sweep visible. Under reduced motion the
// text is solid. The sweep is the shared `heroui-shimmer` utility in
// globals.css; set `--shimmer-spread` to change the falloff (HeroUI's
// `--spread`).
function TextShimmer({ className, ...props }: React.ComponentProps<"span">) {
  return (
    <span
      data-slot="text-shimmer"
      className={cn("relative inline-block w-fit heroui-shimmer", className)}
      {...props}
    />
  );
}

export { TextShimmer };
