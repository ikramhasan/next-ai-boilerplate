"use client";

import { cva, type VariantProps } from "class-variance-authority";
import { cn } from "cn";
import { useTranslations } from "next-intl";
import { type CSSProperties, createContext, use } from "react";

// HeroUI Pro Loader: animated indicators for general loading and AI work.
// - Root: an inline row (8px gap, `role="status"`) with the indicator and an
//   optional 14px `muted` label. Without a label it reads a hidden "Loading"
//   (or its `aria-label`).
// - `size`: sm 16px, md 20px (default), lg 24px (`--loader-size`); `infinity`
//   is 1.5 times as wide. `color` is the Spinner's: accent (default), current,
//   success, warning, danger. A text color utility on the root wins.
// - Each variant is HeroUI's drawing and keyframes (`loader-*` utilities in
//   globals.css): a short cycle repeated over a long duration, with the parts
//   staggered through `--_index`. Tracks sit at 20% opacity. `--loader-radius`
//   (1px) rounds scan, grid, and shuffle. Under reduced motion the indicator
//   stops on the still frame held by the SVG attributes.

type LoaderVariant =
  | "ring"
  | "classic"
  | "dots"
  | "pulse"
  | "scan"
  | "grid"
  | "shuffle"
  | "wave"
  | "sparkle"
  | "atom"
  | "morph"
  | "helix"
  | "twist"
  | "infinity";

const LoaderContext = createContext<LoaderVariant>("ring");

const loaderVariants = cva(
  "inline-flex items-center gap-2 align-middle [--loader-radius:calc(var(--radius)/8)] has-data-[slot=loader-label]:*:data-[slot=loader-fallback]:hidden",
  {
    variants: {
      size: {
        sm: "[--loader-size:1rem]",
        md: "[--loader-size:1.25rem]",
        lg: "[--loader-size:1.5rem]",
      },
      color: {
        accent: "text-primary",
        current: "text-current",
        success: "text-success",
        warning: "text-warning",
        danger: "text-danger",
      },
    },
    defaultVariants: {
      size: "md",
      color: "accent",
    },
  },
);

function indexStyle(index: number, style?: CSSProperties) {
  return { "--_index": index, ...style } as CSSProperties;
}

function Loader({
  variant = "ring",
  size = "md",
  color = "accent",
  label,
  className,
  children,
  "aria-label": ariaLabel,
  ...props
}: Omit<React.ComponentProps<"span">, "color"> &
  VariantProps<typeof loaderVariants> & {
    /** Indicator style. */
    variant?: LoaderVariant;
    /** Visible text in a LoaderLabel. Ignored when `children` is set. */
    label?: string;
  }) {
  const t = useTranslations("ui.loader");
  const composed = children !== undefined && children !== null;
  return (
    <LoaderContext value={variant}>
      <span
        data-slot="loader"
        data-variant={variant}
        data-size={size}
        role="status"
        aria-label={composed || label ? ariaLabel : undefined}
        className={cn(loaderVariants({ size, color }), className)}
        {...props}
      >
        {composed ? (
          children
        ) : (
          <>
            <LoaderIndicator />
            {label ? <LoaderLabel>{label}</LoaderLabel> : null}
          </>
        )}
        <span data-slot="loader-fallback" className="sr-only">
          {ariaLabel ?? t("loading")}
        </span>
      </span>
    </LoaderContext>
  );
}

// Visible status text. It replaces the hidden "Loading" text anywhere inside
// the root.
function LoaderLabel({ className, ...props }: React.ComponentProps<"span">) {
  return (
    <span
      data-slot="loader-label"
      className={cn("text-sm text-muted-foreground wrap-anywhere", className)}
      {...props}
    />
  );
}

// The animated drawing for the root's `variant`, hidden from screen readers.
// Pass SVG children (with a matching `viewBox`) to replace the drawing.
function LoaderIndicator({
  className,
  children,
  viewBox,
  ...props
}: React.ComponentProps<"svg">) {
  const variant = use(LoaderContext);
  const drawing = children ?? DRAWINGS[variant];
  return (
    <svg
      data-slot="loader-indicator"
      data-variant={variant}
      aria-hidden="true"
      focusable="false"
      viewBox={viewBox ?? (children ? undefined : VIEW_BOXES[variant])}
      className={cn(
        "size-(--loader-size) shrink-0 overflow-visible loader-indicator",
        variant === "ring" && !children && "loader-ring",
        variant === "infinity" &&
          !children &&
          "w-[calc(var(--loader-size)*1.5)]",
        className,
      )}
      {...props}
    >
      {drawing}
    </svg>
  );
}

const VIEW_BOXES: Record<LoaderVariant, string> = {
  ring: "0 0 24 24",
  classic: "-12 -12 24 24",
  dots: "0 0 24 24",
  pulse: "0 0 24 24",
  scan: "0 0 24 24",
  grid: "0 0 16 16",
  shuffle: "0 0 24 24",
  wave: "0 0 24 24",
  sparkle: "0 0 21 21",
  atom: "0 0 16 16",
  morph: "0 0 16 16",
  helix: "0 0 20 20",
  twist: "0 0 20 20",
  infinity: "7 0 42 28",
};

// Grid: cells fade in a diagonal wave from the top-left corner.
const GRID_CELLS = [
  [0, 0, 0, 1],
  [6, 0, 1, 0.85],
  [12, 0, 2, 0.55],
  [0, 6, 1, 0.85],
  [6, 6, 2, 0.55],
  [12, 6, 3, 0.3],
  [0, 12, 2, 0.55],
  [6, 12, 3, 0.3],
  [12, 12, 4, 0.15],
] as const;

const SHUFFLE_TILES = [
  ["0px, 0px", 0.4],
  ["11px, 0px", 0.4],
  ["11px, 11px", 1],
] as const;

const SPARKLE_STARS = [
  "M10.5 2.66C11.08 6.74 13.42 9.08 17.5 9.66C13.42 10.24 11.08 12.58 10.5 16.66C9.92 12.58 7.58 10.24 3.5 9.66C7.58 9.08 9.92 6.74 10.5 2.66Z",
  "M3.78 0.77C4.1 3.02 5.38 4.3 7.63 4.62C5.38 4.94 4.1 6.22 3.78 8.47C3.46 6.22 2.18 4.94 -0.07 4.62C2.18 4.3 3.46 3.02 3.78 0.77Z",
  "M17.22 2.31C17.48 4.15 18.53 5.2 20.37 5.46C18.53 5.72 17.48 6.77 17.22 8.61C16.96 6.77 15.91 5.72 14.07 5.46C15.91 5.2 16.96 4.15 17.22 2.31Z",
  "M16.38 12.11C16.7 14.36 17.98 15.64 20.23 15.96C17.98 16.28 16.7 17.56 16.38 19.81C16.06 17.56 14.78 16.28 12.53 15.96C14.78 15.64 16.06 14.36 16.38 12.11Z",
  "M4.62 13.58C4.85 15.21 5.79 16.15 7.42 16.38C5.79 16.61 4.85 17.55 4.62 19.18C4.39 17.55 3.45 16.61 1.82 16.38C3.45 16.15 4.39 15.21 4.62 13.58Z",
] as const;

// Morph: 18 dots that move between a circle, a triangle, and a square.
// [cx, cy, square x, square y, triangle x, triangle y]
const MORPH_DOTS = [
  [8, 2.33, 0.0, 0.95, 0.0, 0.45],
  [9.939, 2.672, 0.16, 0.61, -1.0, 1.75],
  [11.645, 3.657, 0.54, -0.38, -1.76, 2.42],
  [12.91, 5.165, -0.19, -0.3, -2.09, 2.56],
  [13.584, 7.015, -0.86, -0.06, -1.82, 2.35],
  [13.584, 8.985, -0.86, 0.07, -0.88, 2.03],
  [12.91, 10.835, -0.19, 0.3, 0.74, 1.82],
  [11.645, 12.343, 0.54, 0.38, 0.12, 0.32],
  [9.939, 13.328, 0.16, -0.61, -0.06, -0.67],
  [8, 13.67, 0.0, -0.95, 0.0, -1.01],
  [6.061, 13.328, -0.16, -0.61, 0.06, -0.67],
  [4.355, 12.343, -0.55, 0.38, -0.12, 0.32],
  [3.09, 10.835, 0.19, 0.3, -0.74, 1.82],
  [2.416, 8.985, 0.86, 0.07, 0.88, 2.03],
  [2.416, 7.015, 0.86, -0.06, 1.82, 2.35],
  [3.09, 5.165, 0.19, -0.3, 2.09, 2.55],
  [4.355, 3.657, -0.55, -0.38, 1.76, 2.42],
  [6.061, 2.672, -0.16, 0.61, 1.0, 1.75],
] as const;

// Infinity: six comet segments that trail each other along the track.
// [x, y, angle]
const INFINITY_COMETS = [
  [28.51, 13.22, -56.83],
  [29.63, 11.75, -48.57],
  [30.95, 10.45, -40.41],
  [32.44, 9.36, -32.42],
  [34.07, 8.47, -24.55],
  [35.8, 7.82, -16.67],
] as const;

// Helix: 35 dots on two strands; 18 of them also breathe (`weave`).
// [weave [delay ms, scale] | null, row y, row scale, orbit delay ms, orbit x,
//  opacity, r, far opacity, far scale, mid opacity, near opacity, near scale,
//  still y, still scale]
type HelixDot = readonly [
  readonly [number, number] | null,
  number,
  number,
  number,
  number,
  number,
  number,
  number,
  number,
  number,
  number,
  number,
  number,
  number,
];
// biome-ignore format: one dot per row keeps the drawing data scannable
const HELIX_DOTS: readonly HelixDot[] = [
  [null, 3.167, 2.568, -3074, 0.9713, 0.0511, 0.11682, 0.045, 1, 0.053, 0.061, 1, -0.0702, 1],
  [null, 4.021, 4.311, -892, -0.5557, 0.0628, 0.06959, 0.039, 1, 0.052, 0.065, 1, 0.2457, 1],
  [null, 4.875, 5.383, -4423, -0.1519, 0.0352, 0.05573, 0.035, 1, 0.0515, 0.068, 1, -0.2921, 1],
  [null, 5.729, 6.146, -2241, 0.7796, 0.0621, 0.04881, 0.032, 1, 0.0505, 0.069, 1, 0.1851, 1],
  [null, 6.583, 6.706, -59, -0.9979, 0.0508, 0.04474, 0.029, 1, 0.0495, 0.07, 1, 0.0192, 1],
  [null, 7.437, 7.111, -3589, 0.692, 0.033, 0.04219, 0.027, 1, 0.0485, 0.07, 1, -0.2133, 1],
  [null, 8.292, 7.387, -1407, -0.0226, 0.07, 0.04061, 0.025, 1, 0.0475, 0.07, 1, 0.2954, 1],
  [null, 9.146, 7.547, -4938, -0.6586, 0.0297, 0.03975, 0.024, 1, 0.047, 0.07, 1, -0.2224, 1],
  [null, 10, 7.6, -2756, 0.9939, 0.0485, 0.03947, 0.023, 1, 0.046, 0.069, 1, 0.0325, 1],
  [null, 10.854, 7.547, -574, -0.8072, 0.0586, 0.03975, 0.022, 1, 0.045, 0.068, 1, 0.1744, 1],
  [null, 11.708, 7.387, -4104, 0.1964, 0.0224, 0.04061, 0.022, 1, 0.0445, 0.067, 1, -0.2897, 1],
  [null, 12.563, 7.111, -1922, 0.5175, 0.0619, 0.04219, 0.022, 1, 0.0435, 0.065, 1, 0.2529, 1],
  [null, 13.417, 6.706, -5453, -0.9596, 0.0367, 0.04474, 0.022, 1, 0.0425, 0.063, 1, -0.0831, 1],
  [null, 14.271, 6.146, -3271, 0.8976, 0.0336, 0.04881, 0.023, 1, 0.042, 0.061, 1, -0.1302, 1],
  [null, 15.125, 5.383, -1089, -0.3642, 0.0569, 0.05573, 0.025, 1, 0.0415, 0.058, 1, 0.2752, 1],
  [null, 15.979, 4.311, -4619, -0.3606, 0.0279, 0.06959, 0.027, 1, 0.04, 0.053, 1, -0.2756, 1],
  [null, 16.833, 2.568, -2438, 0.8959, 0.0428, 0.11682, 0.032, 1, 0.0395, 0.047, 1, 0.1313, 1],
  [[-1719, 1.0601], 16.594, 3.182, -5143, -0.8106, 0.3091, 0.15651, 0.261, 0.806, 0.377, 0.493, 1.194, -0.173, 0.8864],
  [[-1605, 1.0694], 14.27, 6.146, -2402, 0.8776, 0.5885, 0.08477, 0.215, 0.642, 0.4675, 0.72, 1.358, 0.1416, 1.1716],
  [[-1491, 1.0743], 11.947, 7.322, -5372, -0.9308, 0.4006, 0.07416, 0.203, 0.592, 0.5145, 0.826, 1.408, -0.108, 0.8508],
  [[-1376, 1.0745], 9.624, 7.59, -2630, 0.9693, 0.6338, 0.07457, 0.217, 0.594, 0.5515, 0.886, 1.406, 0.0727, 1.0999],
  [[-1262, 1.0701], 7.3, 7.055, -5600, -0.9925, 0.5376, 0.08349, 0.256, 0.637, 0.577, 0.898, 1.363, -0.0362, 0.9555],
  [[-1148, 1.0612], 4.977, 5.488, -2858, 1, 0.5923, 0.11152, 0.335, 0.728, 0.593, 0.851, 1.272, -0.0008, 0.9993],
  [[-767, 1.0087], 16.594, 3.182, -3239, 0.9124, 0.3295, 0.15651, 0.261, 0.806, 0.377, 0.493, 1.194, -0.1209, 0.9206],
  [[-653, 0.9899], 14.27, 6.146, -498, -0.8539, 0.5989, 0.08477, 0.215, 0.642, 0.4675, 0.72, 1.358, 0.1538, 1.1863],
  [[-539, 0.9718], 11.947, 7.322, -3468, 0.782, 0.3203, 0.07416, 0.203, 0.592, 0.5145, 0.826, 1.408, -0.1842, 0.7457],
  [[-424, 0.9554], 9.624, 7.59, -726, -0.6977, 0.7911, 0.07457, 0.217, 0.594, 0.5515, 0.886, 1.406, 0.2117, 1.2909],
  [[-310, 0.9418], 7.3, 7.055, -3696, 0.6024, 0.3208, 0.08349, 0.256, 0.637, 0.577, 0.898, 1.363, -0.2359, 0.7103],
  [[-196, 0.9319], 4.977, 5.488, -954, -0.4976, 0.8168, 0.11152, 0.335, 0.728, 0.593, 0.851, 1.272, 0.2563, 1.2359],
  [[-2671, 0.9311], 16.594, 3.182, -1335, -0.1018, 0.4924, 0.15651, 0.261, 0.806, 0.377, 0.493, 1.194, 0.294, 1.193],
  [[-2557, 0.9407], 14.27, 6.146, -4306, -0.0237, 0.2151, 0.08477, 0.215, 0.642, 0.4675, 0.72, 1.358, -0.2954, 0.6421],
  [[-2443, 0.9539], 11.947, 7.322, -1564, 0.1488, 0.8225, 0.07416, 0.203, 0.592, 0.5145, 0.826, 1.408, 0.2922, 1.4035],
  [[-2328, 0.9701], 9.624, 7.59, -4534, -0.2716, 0.2296, 0.07457, 0.217, 0.594, 0.5515, 0.886, 1.406, -0.2844, 0.6093],
  [[-2214, 0.9882], 7.3, 7.055, -1792, 0.39, 0.8726, 0.08349, 0.256, 0.637, 0.577, 0.898, 1.363, 0.2721, 1.3342],
  [[-2100, 1.0069], 4.977, 5.488, -4762, -0.5024, 0.3699, 0.11152, 0.335, 0.728, 0.593, 0.851, 1.272, -0.2555, 0.7648],
];

// Twist: five squashed rings of dots that turn a quarter in sequence.
// [ring y, [x, y, r, opacity, rest, settle, turned, turned rest,
//  turned settle, turned scale]]
type TwistDot = readonly [
  number,
  number,
  number,
  number,
  number,
  number,
  number,
  number,
  number,
  number,
];
type TwistLayer = readonly [number, readonly TwistDot[]];
// biome-ignore format: one dot per row keeps the drawing data scannable
const TWIST_LAYERS: readonly TwistLayer[] = [
  [17.703, [
    [0, 0, 0.434, 0.557, 0.479, 0.482, 0.557, 0.479, 0.482, 1],
  ]],
  [15.447, [
    [1.879, 5.485, 0.665, 0.754, 0.649, 0.652, 0.643, 0.553, 0.555, 0.802],
    [5.207, 2.55, 0.558, 0.663, 0.571, 0.573, 0.746, 0.641, 0.644, 1.173],
    [5.485, -1.879, 0.397, 0.526, 0.453, 0.455, 0.754, 0.649, 0.652, 1.676],
    [2.55, -5.207, 0.276, 0.423, 0.364, 0.366, 0.663, 0.571, 0.573, 2.025],
    [-1.879, -5.485, 0.266, 0.415, 0.357, 0.358, 0.526, 0.453, 0.455, 1.495],
    [-5.207, -2.55, 0.373, 0.506, 0.435, 0.437, 0.423, 0.364, 0.366, 0.74],
    [-5.485, 1.879, 0.534, 0.643, 0.553, 0.555, 0.415, 0.357, 0.358, 0.497],
    [-2.55, 5.207, 0.655, 0.746, 0.641, 0.644, 0.506, 0.435, 0.437, 0.569],
  ]],
  [10, [
    [2.657, 7.758, 0.825, 0.89, 0.765, 0.769, 0.732, 0.63, 0.633, 0.775],
    [6.18, 5.39, 0.739, 0.817, 0.702, 0.706, 0.841, 0.723, 0.727, 1.039],
    [8.047, 1.578, 0.6, 0.699, 0.601, 0.604, 0.899, 0.773, 0.777, 1.393],
    [7.758, -2.657, 0.446, 0.568, 0.488, 0.491, 0.89, 0.765, 0.769, 1.851],
    [5.39, -6.18, 0.317, 0.459, 0.395, 0.396, 0.817, 0.702, 0.706, 2.328],
    [1.578, -8.047, 0.249, 0.401, 0.345, 0.347, 0.699, 0.601, 0.604, 2.406],
    [-2.657, -7.758, 0.26, 0.41, 0.353, 0.354, 0.568, 0.488, 0.491, 1.715],
    [-6.18, -5.39, 0.346, 0.483, 0.416, 0.418, 0.459, 0.395, 0.396, 0.917],
    [-8.047, -1.578, 0.485, 0.601, 0.517, 0.519, 0.401, 0.345, 0.347, 0.514],
    [-7.758, 2.657, 0.639, 0.732, 0.63, 0.633, 0.41, 0.353, 0.354, 0.407],
    [-5.39, 6.18, 0.768, 0.841, 0.723, 0.727, 0.483, 0.416, 0.418, 0.451],
    [-1.578, 8.047, 0.836, 0.899, 0.773, 0.777, 0.601, 0.517, 0.519, 0.58],
  ]],
  [4.553, [
    [1.879, 5.485, 0.82, 0.885, 0.761, 0.765, 0.774, 0.665, 0.668, 0.84],
    [5.207, 2.55, 0.713, 0.794, 0.683, 0.686, 0.877, 0.754, 0.757, 1.136],
    [5.485, -1.879, 0.551, 0.657, 0.565, 0.568, 0.885, 0.761, 0.765, 1.487],
    [2.55, -5.207, 0.43, 0.554, 0.477, 0.479, 0.794, 0.683, 0.686, 1.657],
    [-1.879, -5.485, 0.42, 0.546, 0.469, 0.472, 0.657, 0.565, 0.568, 1.313],
    [-5.207, -2.55, 0.527, 0.637, 0.547, 0.55, 0.554, 0.477, 0.479, 0.816],
    [-5.485, 1.879, 0.688, 0.774, 0.665, 0.668, 0.546, 0.469, 0.472, 0.61],
    [-2.55, 5.207, 0.809, 0.877, 0.754, 0.757, 0.637, 0.547, 0.55, 0.651],
  ]],
  [2.297, [
    [0, 0, 0.652, 0.743, 0.639, 0.642, 0.743, 0.639, 0.642, 1],
  ]],
];

function vars(values: Record<string, string | number>) {
  return values as CSSProperties;
}

const DRAWINGS: Record<LoaderVariant, React.ReactNode> = {
  ring: (
    <g fill="none" stroke="currentColor" strokeWidth={2.5}>
      <circle className="opacity-20" cx={12} cy={12} r={10} />
      <path d="M22 12A10 10 0 0 1 11.71 22" strokeLinecap="round" />
    </g>
  ),
  classic: (
    <g fill="currentColor">
      {Array.from({ length: 12 }, (_, index) => index * 30).map((angle) => (
        <rect
          key={angle}
          className="loader-classic-bar"
          x={6.02}
          y={-0.96}
          width={5.76}
          height={1.92}
          rx={0.96}
          transform={`rotate(${angle})`}
          style={indexStyle(angle / 30)}
        />
      ))}
    </g>
  ),
  dots: (
    <g fill="currentColor">
      {[0, 1, 2].map((index) => (
        <circle
          key={index}
          className="loader-dots-dot"
          cy={12}
          opacity={0.7}
          style={indexStyle(index)}
        />
      ))}
    </g>
  ),
  pulse: (
    <circle
      className="loader-pulse-dot"
      cx={12}
      cy={12}
      r={4.8}
      fill="currentColor"
      opacity={0.7}
    />
  ),
  scan: (
    <g fill="none" stroke="currentColor">
      <rect
        className="opacity-20 loader-scan-track"
        x={3}
        y={3}
        width={18}
        height={18}
        strokeWidth={2}
      />
      <path
        className="loader-scan-line"
        d="M7.5 12L16.5 12"
        strokeLinecap="round"
        strokeWidth={2.5}
      />
    </g>
  ),
  grid: (
    <g fill="currentColor">
      {GRID_CELLS.map(([x, y, index, opacity]) => (
        <rect
          key={`${x}-${y}`}
          className="loader-grid-cell"
          x={x}
          y={y}
          width={4}
          height={4}
          opacity={opacity}
          style={indexStyle(index)}
        />
      ))}
    </g>
  ),
  shuffle: (
    <g fill="currentColor">
      {SHUFFLE_TILES.map(([rest, opacity], index) => (
        <rect
          key={rest}
          className="loader-shuffle-tile"
          x={2}
          y={2}
          width={9}
          height={9}
          opacity={opacity}
          style={indexStyle(index, vars({ "--_rest": rest }))}
        />
      ))}
    </g>
  ),
  wave: (
    <g fill="currentColor">
      {[0, 1, 2, 3, 4].map((index) => (
        <rect
          key={index}
          className="loader-wave-bar"
          x={index * 5.4}
          y={0}
          width={2.4}
          height={24}
          rx={1.2}
          style={indexStyle(index)}
        />
      ))}
    </g>
  ),
  sparkle: (
    <g fill="currentColor">
      {SPARKLE_STARS.map((d, index) => (
        <path
          key={d}
          className="loader-sparkle-star"
          d={d}
          opacity={0.525}
          style={indexStyle(index)}
        />
      ))}
    </g>
  ),
  atom: (
    <g fill="none" stroke="currentColor" strokeWidth={0.8}>
      <circle cx={8} cy={8} r={7.6} />
      {[90, -30, 30].map((angle, index) => (
        <g key={angle} transform={`rotate(${angle} 8 8)`}>
          <circle
            className="loader-atom-ring"
            cx={8}
            cy={8}
            r={7.6}
            style={indexStyle(index)}
          />
        </g>
      ))}
    </g>
  ),
  morph: (
    <g className="loader-morph-dots" fill="currentColor">
      {MORPH_DOTS.map(([cx, cy, sx, sy, tx, ty]) => (
        <circle
          key={`${cx}-${cy}`}
          className="loader-morph-dot"
          cx={cx}
          cy={cy}
          r={0.68}
          style={vars({
            "--_square": `${sx}px, ${sy}px`,
            "--_triangle": `${tx}px, ${ty}px`,
          })}
        />
      ))}
    </g>
  ),
  helix: (
    <g fill="currentColor" style={vars({ "--_lift": "0.2955px" })}>
      {HELIX_DOTS.map(
        ([
          weave,
          rowY,
          rowScale,
          delay,
          orbitX,
          opacity,
          r,
          farOpacity,
          farScale,
          midOpacity,
          nearOpacity,
          nearScale,
          stillY,
          stillScale,
        ]) => {
          const dot = (
            <g transform={`translate(10 ${rowY}) scale(${rowScale})`}>
              <g
                className="loader-helix-orbit"
                transform={`translate(${orbitX} 0)`}
                style={{ animationDelay: `${delay}ms` }}
              >
                <circle
                  className="loader-helix-dot"
                  r={r}
                  opacity={opacity}
                  transform={`translate(0 ${stillY}) scale(${stillScale})`}
                  style={vars({
                    "--_far-opacity": farOpacity,
                    "--_far-scale": farScale,
                    "--_mid-opacity": midOpacity,
                    "--_mid-scale": 1,
                    "--_near-opacity": nearOpacity,
                    "--_near-scale": nearScale,
                    animationDelay: `${delay}ms`,
                  })}
                />
              </g>
            </g>
          );
          return weave ? (
            <g
              key={`${rowY}-${delay}`}
              className="loader-helix-weave"
              transform={`scale(${weave[1]})`}
              style={{ animationDelay: `${weave[0]}ms` }}
            >
              {dot}
            </g>
          ) : (
            <g key={`${rowY}-${delay}`}>{dot}</g>
          );
        },
      )}
    </g>
  ),
  twist: (
    <g fill="currentColor" style={vars({ "--_unsquash": 2.916 })}>
      {TWIST_LAYERS.map(([y, dots], index) => (
        <g
          key={y}
          transform={`translate(10 ${y}) scale(1 0.343)`}
          style={indexStyle(index)}
        >
          <g className="loader-twist-slab">
            {dots.map(
              ([
                x,
                dy,
                r,
                opacity,
                rest,
                settle,
                turned,
                turnedRest,
                turnedSettle,
                turnedScale,
              ]) => (
                <g key={`${x}-${dy}`} transform={`translate(${x} ${dy})`}>
                  <circle
                    className="loader-twist-dot"
                    r={r}
                    style={vars({
                      "--_opacity": opacity,
                      "--_rest-opacity": rest,
                      "--_settle-opacity": settle,
                      "--_turned-opacity": turned,
                      "--_turned-rest-opacity": turnedRest,
                      "--_turned-settle-opacity": turnedSettle,
                      "--_turned-scale": turnedScale,
                    })}
                  />
                </g>
              ),
            )}
          </g>
        </g>
      ))}
    </g>
  ),
  infinity: (
    <g fill="none" stroke="currentColor" strokeWidth={2.75}>
      <path
        className="opacity-20"
        d="M28 14C33 5 47 5 47 14C47 23 33 23 28 14C23 5 9 5 9 14C9 23 23 23 28 14Z"
      />
      {INFINITY_COMETS.map(([x, y, angle], index) => (
        <g key={angle} className="loader-infinity-x" style={indexStyle(index)}>
          <g className="loader-infinity-y">
            <line
              className="loader-infinity-comet"
              x1={-0.93}
              x2={0.93}
              strokeLinecap="round"
              transform={`translate(${x} ${y}) rotate(${angle})`}
            />
          </g>
        </g>
      ))}
    </g>
  ),
};

export type { LoaderVariant };
export { Loader, LoaderIndicator, LoaderLabel };
