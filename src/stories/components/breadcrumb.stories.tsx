import { Fragment } from "react";
import type { StoryFile } from "@/components/storyboard/types";
import {
  Breadcrumb,
  BreadcrumbEllipsis,
  BreadcrumbItem,
  BreadcrumbLink,
  BreadcrumbList,
  BreadcrumbPage,
  BreadcrumbSeparator,
} from "@/components/ui/breadcrumb";
import { Link } from "@/i18n/navigation";

function Trail({
  links,
  current,
  disabled,
  separator,
}: {
  links: string[];
  current: string;
  disabled?: boolean;
  separator?: React.ReactNode;
}) {
  return (
    <Breadcrumb>
      <BreadcrumbList>
        {links.map((label) => (
          <Fragment key={label}>
            <BreadcrumbItem>
              <BreadcrumbLink
                href="#"
                aria-disabled={disabled || undefined}
                tabIndex={disabled ? -1 : undefined}
              >
                {label}
              </BreadcrumbLink>
            </BreadcrumbItem>
            <BreadcrumbSeparator>{separator}</BreadcrumbSeparator>
          </Fragment>
        ))}
        <BreadcrumbItem>
          <BreadcrumbPage>{current}</BreadcrumbPage>
        </BreadcrumbItem>
      </BreadcrumbList>
    </Breadcrumb>
  );
}

export const stories: StoryFile = {
  description:
    "Breadcrumbs display a hierarchy of links to the current page or resource.",
  stories: [
    {
      name: "Basic",
      render: () => (
        <Trail links={["Home", "Products", "Electronics"]} current="Laptop" />
      ),
    },
    {
      name: "Navigation levels",
      render: () => (
        <div className="flex flex-col items-center gap-4">
          <Trail links={["Home"]} current="Current Page" />
          <Trail links={["Home", "Category"]} current="Current Page" />
        </div>
      ),
    },
    {
      name: "Disabled state",
      render: () => (
        <Trail
          links={["Home", "Products", "Electronics"]}
          current="Laptop"
          disabled
        />
      ),
    },
    {
      name: "Custom separator",
      render: () => (
        <Trail
          links={["Home", "Products", "Electronics"]}
          current="Laptop"
          separator={
            <svg
              aria-hidden="true"
              className="size-3 text-foreground"
              viewBox="0 0 256 512"
              xmlns="http://www.w3.org/2000/svg"
            >
              <path
                d="M249.3 235.8c10.2 12.6 9.5 31.1-2.2 42.8l-128 128c-9.2 9.2-22.9 11.9-34.9 6.9S64.5 396.9 64.5 384l0-256c0-12.9 7.8-24.6 19.8-29.6s25.7-2.2 34.9 6.9l128 128 2.2 2.4z"
                fill="currentColor"
              />
            </svg>
          }
        />
      ),
    },
    {
      name: "With ellipsis",
      render: () => (
        <Breadcrumb>
          <BreadcrumbList>
            <BreadcrumbItem>
              <BreadcrumbLink href="#">Home</BreadcrumbLink>
            </BreadcrumbItem>
            <BreadcrumbSeparator />
            <BreadcrumbItem>
              <BreadcrumbEllipsis />
            </BreadcrumbItem>
            <BreadcrumbSeparator />
            <BreadcrumbItem>
              <BreadcrumbLink href="#">Electronics</BreadcrumbLink>
            </BreadcrumbItem>
            <BreadcrumbSeparator />
            <BreadcrumbItem>
              <BreadcrumbPage>Laptop</BreadcrumbPage>
            </BreadcrumbItem>
          </BreadcrumbList>
        </Breadcrumb>
      ),
    },
    {
      name: "Render function",
      description: "Render each link as a Next.js `<Link>`.",
      render: () => (
        <Breadcrumb>
          <BreadcrumbList>
            <BreadcrumbItem>
              <BreadcrumbLink render={<Link href="/storyboard" />}>
                Storyboard
              </BreadcrumbLink>
            </BreadcrumbItem>
            <BreadcrumbSeparator />
            <BreadcrumbItem>
              <BreadcrumbLink render={<Link href="/storyboard/breadcrumb" />}>
                Breadcrumb
              </BreadcrumbLink>
            </BreadcrumbItem>
            <BreadcrumbSeparator />
            <BreadcrumbItem>
              <BreadcrumbPage>Render function</BreadcrumbPage>
            </BreadcrumbItem>
          </BreadcrumbList>
        </Breadcrumb>
      ),
    },
  ],
};
