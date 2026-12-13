import { cva, type VariantProps } from "class-variance-authority";
import { cn } from "cn";

// HeroUI kbd: a 24px neutral key in muted text. Put modifier glyphs in an
// `<abbr title="Command">⌘</abbr>` for screen readers; it renders without the
// dotted underline.
const kbdVariants = cva(
  "pointer-events-none inline-flex h-6 w-fit items-center justify-center gap-0.5 rounded-lg px-2 text-center font-sans text-sm font-medium whitespace-nowrap text-muted-foreground [word-spacing:-0.25rem] select-none [&_abbr]:no-underline [&_svg:not([class*='size-'])]:size-3.5",
  {
    variants: {
      variant: {
        default: "bg-default",
        light: "bg-transparent",
      },
    },
    defaultVariants: {
      variant: "default",
    },
  },
);

function Kbd({
  className,
  variant = "default",
  ...props
}: React.ComponentProps<"kbd"> & VariantProps<typeof kbdVariants>) {
  return (
    <kbd
      data-slot="kbd"
      data-variant={variant}
      className={cn(kbdVariants({ variant }), className)}
      {...props}
    />
  );
}

function KbdGroup({ className, ...props }: React.ComponentProps<"div">) {
  return (
    <kbd
      data-slot="kbd-group"
      className={cn("inline-flex items-center gap-1", className)}
      {...props}
    />
  );
}

export { Kbd, KbdGroup };
