import { ArrowLeftIcon, ArrowRightIcon } from "lucide-react";
import { type MouseEvent, type ReactNode, useState } from "react";
import type { StoryFile } from "@/components/storyboard/types";
import {
  Pagination,
  PaginationContent,
  PaginationEllipsis,
  PaginationItem,
  PaginationLink,
  PaginationNext,
  PaginationPrevious,
  PaginationSummary,
} from "@/components/ui/pagination";

type Page = number | "ellipsis-start" | "ellipsis-end";

function pageNumbers(page: number, total: number): Page[] {
  if (total <= 7) {
    return Array.from({ length: total }, (_, i) => i + 1);
  }
  const pages: Page[] = [1];
  if (page > 3) {
    pages.push("ellipsis-start");
  }
  for (let i = Math.max(2, page - 1); i <= Math.min(total - 1, page + 1); i++) {
    pages.push(i);
  }
  if (page < total - 2) {
    pages.push("ellipsis-end");
  }
  pages.push(total);
  return pages;
}

// `href="#"` links that change local state instead of navigating.
function go(action: () => void) {
  return (event: MouseEvent) => {
    event.preventDefault();
    action();
  };
}

function PaginationDemo({
  size,
  total = 3,
  disabled = false,
  summary,
  prevLabel,
  nextLabel,
  className,
}: {
  size?: "sm" | "md" | "lg";
  total?: number;
  disabled?: boolean;
  summary?: (page: number) => string;
  prevLabel?: ReactNode;
  nextLabel?: ReactNode;
  className?: string;
}) {
  const [page, setPage] = useState(1);
  const pages = pageNumbers(page, total);
  const prevDisabled = disabled || page === 1;
  const nextDisabled = disabled || page === total;
  return (
    <Pagination size={size} className={className}>
      {summary ? <PaginationSummary>{summary(page)}</PaginationSummary> : null}
      <PaginationContent>
        <PaginationItem>
          <PaginationPrevious
            href="#"
            aria-disabled={prevDisabled || undefined}
            tabIndex={prevDisabled ? -1 : undefined}
            onClick={go(() => setPage((p) => p - 1))}
          >
            {prevLabel}
          </PaginationPrevious>
        </PaginationItem>
        {pages.map((p) =>
          typeof p === "number" ? (
            <PaginationItem key={p}>
              <PaginationLink
                href="#"
                isActive={p === page}
                onClick={go(() => setPage(p))}
              >
                {p}
              </PaginationLink>
            </PaginationItem>
          ) : (
            <PaginationItem key={p}>
              <PaginationEllipsis />
            </PaginationItem>
          ),
        )}
        <PaginationItem>
          <PaginationNext
            href="#"
            aria-disabled={nextDisabled || undefined}
            tabIndex={nextDisabled ? -1 : undefined}
            onClick={go(() => setPage((p) => p + 1))}
          >
            {nextLabel}
          </PaginationNext>
        </PaginationItem>
      </PaginationContent>
    </Pagination>
  );
}

function SimplePrevNext() {
  const [page, setPage] = useState(1);
  const total = 10;
  const start = (page - 1) * 5 + 1;
  const end = Math.min(page * 5, 50);
  return (
    <Pagination>
      <PaginationSummary>
        {start} to {end} of 50 invoices
      </PaginationSummary>
      <PaginationContent>
        <PaginationItem>
          <PaginationPrevious
            href="#"
            text="Prev"
            aria-disabled={page === 1 || undefined}
            tabIndex={page === 1 ? -1 : undefined}
            onClick={go(() => setPage((p) => p - 1))}
          />
        </PaginationItem>
        <PaginationItem>
          <PaginationNext
            href="#"
            aria-disabled={page === total || undefined}
            tabIndex={page === total ? -1 : undefined}
            onClick={go(() => setPage((p) => p + 1))}
          />
        </PaginationItem>
      </PaginationContent>
    </Pagination>
  );
}

const results = (page: number) =>
  `Showing ${(page - 1) * 10 + 1}-${Math.min(page * 10, 120)} of 120 results`;

export const stories: StoryFile = {
  description: "Navigate between pages of content.",
  layout: "padded",
  stories: [
    {
      name: "Basic",
      render: () => <PaginationDemo />,
    },
    {
      name: "Sizes",
      render: () => (
        <div className="mx-auto flex w-fit flex-col gap-6">
          {(["sm", "md", "lg"] as const).map((size) => (
            <div key={size} className="flex flex-col gap-2">
              <span className="text-xs font-medium text-muted-foreground capitalize">
                {size}
              </span>
              <PaginationDemo size={size} />
            </div>
          ))}
        </div>
      ),
    },
    {
      name: "Disabled",
      render: () => <PaginationDemo disabled />,
    },
    {
      name: "Simple previous next",
      render: SimplePrevNext,
    },
    {
      name: "Controlled",
      render: () => <PaginationDemo total={12} summary={results} />,
    },
    {
      name: "With ellipsis",
      render: () => <PaginationDemo total={12} />,
    },
    {
      name: "With summary",
      render: () => <PaginationDemo total={12} summary={results} />,
    },
    {
      name: "Custom icons",
      render: () => (
        <PaginationDemo
          prevLabel={
            <>
              <ArrowLeftIcon className="size-4" />
              <span>Back</span>
            </>
          }
          nextLabel={
            <>
              <span>Forward</span>
              <ArrowRightIcon className="size-4" />
            </>
          }
        />
      ),
    },
  ],
};
