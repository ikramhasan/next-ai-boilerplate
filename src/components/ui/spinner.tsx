import { cva, type VariantProps } from "class-variance-authority";
import { cn } from "cn";
import { useTranslations } from "next-intl";
import { useId } from "react";

// HeroUI spinner: two gradient arcs turning every 0.75s, 24px and primary by
// default. Without a `size` it takes the icon size of the control it sits in
// (24px otherwise), and without a `color` it uses the text color inside a
// button, like HeroUI's `<Spinner color="current" size="sm" />`.
const spinnerVariants = cva(
  "pointer-events-none inline-flex shrink-0 animate-spin-fast motion-reduce:animate-none",
  {
    variants: {
      size: {
        sm: "size-4",
        md: "size-6",
        lg: "size-8",
        xl: "size-10",
      },
      color: {
        current: "text-current",
        accent: "text-primary",
        danger: "text-danger",
        success: "text-success",
        warning: "text-warning",
      },
    },
  },
);

function Spinner({
  className,
  size,
  color,
  ...props
}: Omit<React.ComponentProps<"svg">, "color"> &
  VariantProps<typeof spinnerVariants>) {
  const id = useId();
  const t = useTranslations("ui.spinner");

  return (
    <svg
      data-slot="spinner"
      role="status"
      aria-label={t("loading")}
      viewBox="0 0 24 24"
      width={24}
      height={24}
      className={cn(
        spinnerVariants({ size, color: color ?? "accent" }),
        color === undefined && "in-data-[slot=button]:text-current",
        className,
      )}
      {...props}
    >
      <defs>
        <linearGradient
          id={`${id}-a`}
          x1="50%"
          x2="50%"
          y1="5.271%"
          y2="91.793%"
        >
          <stop offset="0%" stopColor="currentColor" />
          <stop offset="100%" stopColor="currentColor" stopOpacity="0.55" />
        </linearGradient>
        <linearGradient
          id={`${id}-b`}
          x1="50%"
          x2="50%"
          y1="15.24%"
          y2="87.15%"
        >
          <stop offset="0%" stopColor="currentColor" stopOpacity="0" />
          <stop offset="100%" stopColor="currentColor" stopOpacity="0.55" />
        </linearGradient>
      </defs>
      <g fill="none" transform="translate(1.5 1.625)">
        <path
          d="M8.749.021a1.5 1.5 0 0 1 .497 2.958A7.5 7.5 0 0 0 3 10.375a7.5 7.5 0 0 0 7.5 7.5v3c-5.799 0-10.5-4.7-10.5-10.5C0 5.23 3.726.865 8.749.021"
          fill={`url(#${id}-a)`}
        />
        <path
          d="M15.392 2.673a1.5 1.5 0 0 1 2.119-.115A10.48 10.48 0 0 1 21 10.375c0 5.8-4.701 10.5-10.5 10.5v-3a7.5 7.5 0 0 0 5.007-13.084a1.5 1.5 0 0 1-.115-2.118"
          fill={`url(#${id}-b)`}
        />
      </g>
    </svg>
  );
}

export { Spinner };
