"use client";

import { cn } from "cn";
import { ChevronLeftIcon, ChevronRightIcon } from "lucide-react";
import { useTranslations } from "next-intl";
import * as React from "react";
import { Button } from "@/components/ui/button";

// HeroUI pagination: ghost pill links (default-hover on hover/press), the
// current page in the tertiary (bg-default) style, and Previous / Next as
// auto-width pills. `size` on <Pagination> picks HeroUI's sm / md / lg scale.

type PaginationSize = "sm" | "md" | "lg";
type ButtonSize = React.ComponentProps<typeof Button>["size"];

const PaginationSizeContext = React.createContext<PaginationSize>("md");

const SIZES = {
  sm: {
    link: "icon-xs",
    nav: "xs",
    linkClass: "text-xs active:scale-[0.98]",
    navClass: "gap-1.5 px-2 text-xs active:scale-[0.98]",
    ellipsis: "size-8 text-xs md:size-7",
    summary: "text-xs",
  },
  md: {
    link: "icon-sm",
    nav: "sm",
    linkClass: "active:scale-[0.97]",
    navClass: "gap-1.5 px-2.5 active:scale-[0.97]",
    ellipsis: "size-9 text-sm md:size-8",
    summary: "text-sm",
  },
  lg: {
    link: "icon",
    nav: "default",
    linkClass: "text-base active:scale-[0.96]",
    navClass: "gap-1.5 px-3 text-base active:scale-[0.96]",
    ellipsis: "size-10 text-base md:size-9",
    summary: "text-base",
  },
} as const satisfies Record<
  PaginationSize,
  {
    link: ButtonSize;
    nav: ButtonSize;
    linkClass: string;
    navClass: string;
    ellipsis: string;
    summary: string;
  }
>;

function Pagination({
  className,
  size = "md",
  ...props
}: React.ComponentProps<"nav"> & { size?: PaginationSize }) {
  const t = useTranslations("ui.pagination");
  return (
    <PaginationSizeContext value={size}>
      <nav
        role="navigation"
        aria-label={t("label")}
        data-slot="pagination"
        data-size={size}
        className={cn(
          "mx-auto flex w-full flex-col items-center justify-center gap-4 sm:flex-row has-data-[slot=pagination-summary]:justify-between",
          className,
        )}
        {...props}
      />
    </PaginationSizeContext>
  );
}

function PaginationSummary({
  className,
  ...props
}: React.ComponentProps<"div">) {
  const size = React.use(PaginationSizeContext);
  return (
    <div
      data-slot="pagination-summary"
      className={cn(
        "flex items-center gap-2 self-start text-muted-foreground sm:self-center",
        SIZES[size].summary,
        className,
      )}
      {...props}
    />
  );
}

function PaginationContent({
  className,
  ...props
}: React.ComponentProps<"ul">) {
  return (
    <ul
      data-slot="pagination-content"
      className={cn(
        "flex items-center gap-1 self-start sm:self-center",
        className,
      )}
      {...props}
    />
  );
}

function PaginationItem({ className, ...props }: React.ComponentProps<"li">) {
  return (
    <li
      data-slot="pagination-item"
      className={cn("inline-flex", className)}
      {...props}
    />
  );
}

type PaginationLinkProps = {
  isActive?: boolean;
} & Pick<React.ComponentProps<typeof Button>, "size"> &
  React.ComponentProps<"a">;

const linkClass =
  "hover:bg-default-hover active:bg-default-hover aria-expanded:bg-default-hover [&_svg:not([data-slot=spinner])]:mx-0";

function PaginationLink({
  className,
  isActive,
  size,
  ...props
}: PaginationLinkProps) {
  const paginationSize = React.use(PaginationSizeContext);
  return (
    <Button
      variant={isActive ? "tertiary" : "ghost"}
      size={size ?? SIZES[paginationSize].link}
      className={cn(
        linkClass,
        size ? undefined : SIZES[paginationSize].linkClass,
        className,
      )}
      nativeButton={false}
      render={
        <a
          aria-current={isActive ? "page" : undefined}
          data-slot="pagination-link"
          data-active={isActive}
          {...props}
        />
      }
    />
  );
}

function PaginationPrevious({
  className,
  text,
  children,
  size,
  ...props
}: React.ComponentProps<typeof PaginationLink> & { text?: string }) {
  const paginationSize = React.use(PaginationSizeContext);
  const t = useTranslations("ui.pagination");
  return (
    <PaginationLink
      // Words of the caller's own name it themselves.
      aria-label={children ? undefined : t("previousPage")}
      size={size ?? SIZES[paginationSize].nav}
      className={cn(
        size ? undefined : SIZES[paginationSize].navClass,
        className,
      )}
      {...props}
    >
      {children ?? (
        <>
          <ChevronLeftIcon
            data-icon="inline-start"
            data-slot="pagination-previous-icon"
            className="size-4 rtl:rotate-180"
          />
          <span>{text ?? t("previous")}</span>
        </>
      )}
    </PaginationLink>
  );
}

function PaginationNext({
  className,
  text,
  children,
  size,
  ...props
}: React.ComponentProps<typeof PaginationLink> & { text?: string }) {
  const paginationSize = React.use(PaginationSizeContext);
  const t = useTranslations("ui.pagination");
  return (
    <PaginationLink
      // Words of the caller's own name it themselves.
      aria-label={children ? undefined : t("nextPage")}
      size={size ?? SIZES[paginationSize].nav}
      className={cn(
        size ? undefined : SIZES[paginationSize].navClass,
        className,
      )}
      {...props}
    >
      {children ?? (
        <>
          <span>{text ?? t("next")}</span>
          <ChevronRightIcon
            data-icon="inline-end"
            data-slot="pagination-next-icon"
            className="size-4 rtl:rotate-180"
          />
        </>
      )}
    </PaginationLink>
  );
}

function PaginationEllipsis({
  className,
  ...props
}: React.ComponentProps<"span">) {
  const size = React.use(PaginationSizeContext);
  const t = useTranslations("ui.pagination");
  return (
    <span
      aria-hidden
      data-slot="pagination-ellipsis"
      className={cn(
        "inline-flex items-center justify-center text-muted-foreground select-none",
        SIZES[size].ellipsis,
        className,
      )}
      {...props}
    >
      …<span className="sr-only">{t("morePages")}</span>
    </span>
  );
}

export {
  Pagination,
  PaginationContent,
  PaginationEllipsis,
  PaginationItem,
  PaginationLink,
  PaginationNext,
  PaginationPrevious,
  PaginationSummary,
};
