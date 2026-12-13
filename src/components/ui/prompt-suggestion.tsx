"use client";

import { Button as ButtonPrimitive } from "@base-ui/react/button";
import { cva } from "class-variance-authority";
import { cn } from "cn";
import { ChevronRightIcon } from "lucide-react";
import { createContext, type ReactNode, use, useId } from "react";

// HeroUI Pro Prompt Suggestion: starter prompts for an empty chat.
// - Root: a 32px-gap column. Header title 24px semibold tight, description
//   14px muted (max 640px). Groups: 18px semibold label, 14px muted text,
//   12px above their items.
// - Pill items: a 1-column grid (2 from 640px), 8px gap. Each is a 16px-radius
//   1px-bordered button, 16px × 12px padding, 14px snug text, transparent;
//   hover fills `default` at 40% and fades in a 16px muted chevron.
// - Card items: a 1/2/3-column grid (640px / 1024px), 12px gap. Each is a
//   16px-radius surface card (16px padding, 12px gap, surface shadow) with a
//   14px medium title and 14px muted description; hover turns it
//   `surface-secondary`.
// - Press scales both to 0.97 (250ms smooth); fills change in 100ms.
// HeroUI shows no entrance animation, so neither do we.

type PromptSuggestionVariant = "pill" | "card";

const PromptSuggestionContext = createContext<{
  variant: PromptSuggestionVariant;
}>({ variant: "pill" });

// Ids that name a card item after its title and describe it by its description.
const PromptSuggestionItemContext = createContext<{
  titleId?: string;
  descriptionId?: string;
}>({});

function PromptSuggestion({
  variant = "pill",
  className,
  ...props
}: React.ComponentProps<"div"> & {
  /** Pill buttons or cards. */
  variant?: PromptSuggestionVariant;
}) {
  return (
    <PromptSuggestionContext value={{ variant }}>
      <div
        data-slot="prompt-suggestion"
        data-variant={variant}
        className={cn("flex w-full flex-col gap-8", className)}
        {...props}
      />
    </PromptSuggestionContext>
  );
}

function PromptSuggestionHeader({
  className,
  ...props
}: React.ComponentProps<"div">) {
  return (
    <div
      data-slot="prompt-suggestion-header"
      className={cn("flex flex-col gap-2", className)}
      {...props}
    />
  );
}

function PromptSuggestionTitle({
  className,
  ...props
}: React.ComponentProps<"h2">) {
  return (
    <h2
      data-slot="prompt-suggestion-title"
      className={cn(
        "text-2xl font-semibold tracking-tight text-foreground",
        className,
      )}
      {...props}
    />
  );
}

function PromptSuggestionDescription({
  className,
  ...props
}: React.ComponentProps<"p">) {
  return (
    <p
      data-slot="prompt-suggestion-description"
      className={cn("max-w-160 text-sm text-muted-foreground", className)}
      {...props}
    />
  );
}

// A labeled set of items: the label renders as an h3.
function PromptSuggestionGroup({
  label,
  description,
  className,
  children,
  ...props
}: React.ComponentProps<"section"> & {
  /** Group heading. */
  label?: ReactNode;
  /** Text under the heading. */
  description?: ReactNode;
}) {
  return (
    <section
      data-slot="prompt-suggestion-group"
      className={cn("flex flex-col gap-3", className)}
      {...props}
    >
      {(label || description) && (
        <div
          data-slot="prompt-suggestion-group-header"
          className="flex flex-col gap-1"
        >
          {label && (
            <h3 className="text-lg font-semibold text-foreground">{label}</h3>
          )}
          {description && (
            <p className="text-sm text-muted-foreground">{description}</p>
          )}
        </div>
      )}
      {children}
    </section>
  );
}

const itemsVariants = cva("grid w-full auto-rows-auto grid-cols-1", {
  variants: {
    variant: {
      pill: "gap-2 sm:grid-cols-2",
      card: "gap-3 sm:grid-cols-2 lg:grid-cols-3 *:h-full",
    },
  },
});

function PromptSuggestionItems({
  className,
  ...props
}: React.ComponentProps<"div">) {
  const { variant } = use(PromptSuggestionContext);
  return (
    <div
      data-slot="prompt-suggestion-items"
      className={cn(itemsVariants({ variant }), className)}
      {...props}
    />
  );
}

const itemVariants = cva(
  "group/prompt-suggestion-item w-full transform-gpu cursor-(--cursor-interactive) text-start no-highlight outline-none [transition:transform_250ms_var(--ease-smooth),scale_250ms_var(--ease-smooth),background-color_100ms_var(--ease-out),box-shadow_100ms_var(--ease-out)] focus-visible:focus-ring active:scale-[0.97] active:will-change-transform disabled:status-disabled aria-disabled:status-disabled motion-reduce:transition-none",
  {
    variants: {
      variant: {
        pill: "flex min-h-0 items-start justify-between gap-3 rounded-2xl border border-border bg-transparent px-4 py-3 text-sm leading-snug whitespace-normal text-foreground hover:bg-default/40",
        card: "flex h-full flex-col gap-3 rounded-2xl bg-surface p-4 text-surface-foreground shadow-surface hover:bg-surface-secondary",
      },
    },
  },
);

// A suggestion. Renders a button, or a link when `href` is set. Pill items
// wrap their children in a label and add the hover chevron; card items take
// the `PromptSuggestionItem*` parts. Items are buttons or links themselves, so
// don't nest interactive elements inside them.
function PromptSuggestionItem({
  href,
  showEndIcon = true,
  className,
  children,
  render,
  ...props
}: ButtonPrimitive.Props & {
  /** Renders the item as a link to this URL. */
  href?: string;
  /** Shows the hover arrow on pill items. */
  showEndIcon?: boolean;
}) {
  const { variant } = use(PromptSuggestionContext);
  const titleId = useId();
  const descriptionId = useId();
  const isCard = variant === "card";
  return (
    <PromptSuggestionItemContext
      value={isCard ? { titleId, descriptionId } : {}}
    >
      <ButtonPrimitive
        data-slot="prompt-suggestion-item"
        data-variant={variant}
        render={render ?? (href ? <a href={href} /> : undefined)}
        nativeButton={!(render || href)}
        aria-labelledby={isCard ? titleId : undefined}
        aria-describedby={isCard ? descriptionId : undefined}
        className={cn(itemVariants({ variant }), className)}
        {...props}
      >
        {isCard ? (
          children
        ) : (
          <>
            <span
              data-slot="prompt-suggestion-item-label"
              className="flex min-w-0 items-center gap-2 text-pretty [&>svg]:size-4 [&>svg]:shrink-0 [&>svg]:text-muted-foreground"
            >
              {children}
            </span>
            {showEndIcon && (
              <ChevronRightIcon
                data-slot="prompt-suggestion-item-end-icon"
                aria-hidden="true"
                className="mt-0.5 size-4 shrink-0 text-muted-foreground opacity-0 transition-opacity group-hover/prompt-suggestion-item:opacity-100 motion-reduce:transition-none rtl:-scale-x-100"
              />
            )}
          </>
        )}
      </ButtonPrimitive>
    </PromptSuggestionItemContext>
  );
}

// A 16px muted icon. In a pill, put it before the text; in a card, above the
// header.
function PromptSuggestionItemIcon({
  className,
  ...props
}: React.ComponentProps<"span">) {
  return (
    <span
      data-slot="prompt-suggestion-item-icon"
      aria-hidden="true"
      className={cn(
        "inline-flex size-4 shrink-0 items-center justify-center text-muted-foreground [&>svg]:size-4",
        className,
      )}
      {...props}
    />
  );
}

function PromptSuggestionItemHeader({
  className,
  ...props
}: React.ComponentProps<"span">) {
  return (
    <span
      data-slot="prompt-suggestion-item-header"
      className={cn("flex flex-col", className)}
      {...props}
    />
  );
}

function PromptSuggestionItemTitle({
  className,
  ...props
}: React.ComponentProps<"span">) {
  const { titleId } = use(PromptSuggestionItemContext);
  return (
    <span
      data-slot="prompt-suggestion-item-title"
      id={titleId}
      className={cn(
        "block text-sm leading-6 font-medium text-foreground",
        className,
      )}
      {...props}
    />
  );
}

function PromptSuggestionItemDescription({
  className,
  ...props
}: React.ComponentProps<"span">) {
  const { descriptionId } = use(PromptSuggestionItemContext);
  return (
    <span
      data-slot="prompt-suggestion-item-description"
      id={descriptionId}
      className={cn("block text-sm leading-5 text-muted-foreground", className)}
      {...props}
    />
  );
}

function PromptSuggestionItemTags({
  className,
  ...props
}: React.ComponentProps<"span">) {
  return (
    <span
      data-slot="prompt-suggestion-item-tags"
      className={cn("flex flex-wrap gap-1.5", className)}
      {...props}
    />
  );
}

function PromptSuggestionItemMeta({
  className,
  ...props
}: React.ComponentProps<"span">) {
  return (
    <span
      data-slot="prompt-suggestion-item-meta"
      className={cn("text-xs text-muted-foreground", className)}
      {...props}
    />
  );
}

function PromptSuggestionItemFooter({
  className,
  ...props
}: React.ComponentProps<"span">) {
  return (
    <span
      data-slot="prompt-suggestion-item-footer"
      className={cn("mt-auto flex items-center justify-between", className)}
      {...props}
    />
  );
}

export {
  PromptSuggestion,
  PromptSuggestionDescription,
  PromptSuggestionGroup,
  PromptSuggestionHeader,
  PromptSuggestionItem,
  PromptSuggestionItemDescription,
  PromptSuggestionItemFooter,
  PromptSuggestionItemHeader,
  PromptSuggestionItemIcon,
  PromptSuggestionItemMeta,
  PromptSuggestionItems,
  PromptSuggestionItemTags,
  PromptSuggestionItemTitle,
  PromptSuggestionTitle,
};
