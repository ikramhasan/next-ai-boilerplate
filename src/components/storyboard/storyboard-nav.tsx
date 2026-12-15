"use client";

import { cn } from "cn";
import { SearchIcon } from "lucide-react";
import { usePathname } from "next/navigation";
import { useState } from "react";
import { Link } from "@/i18n/navigation";
import { storyManifest } from "@/stories/manifest";
import { storyFiles } from "@/stories/registry";

interface NavGroup {
  name: string;
  items: { slug: string; title: string; count: number }[];
}

function navGroups() {
  const groups: NavGroup[] = [];
  for (const entry of storyManifest) {
    let group = groups.find((g) => g.name === entry.group);
    if (!group) {
      group = { name: entry.group, items: [] };
      groups.push(group);
    }
    group.items.push({
      slug: entry.slug,
      title: entry.title,
      count: storyFiles[entry.slug].stories.length,
    });
  }
  return groups;
}

export function StoryboardNav() {
  const groups = navGroups();
  const pathname = usePathname();
  const [query, setQuery] = useState("");
  const needle = query.trim().toLowerCase();
  const visible = groups
    .map((group) => ({
      ...group,
      items: group.items.filter((item) =>
        item.title.toLowerCase().includes(needle),
      ),
    }))
    .filter((group) => group.items.length > 0);

  return (
    <nav aria-label="Stories" className="flex min-h-0 flex-1 flex-col gap-3">
      <label className="relative mx-3 flex items-center">
        <span className="sr-only">Filter stories</span>
        <SearchIcon className="pointer-events-none absolute left-3 size-4 text-muted-foreground" />
        <input
          type="search"
          value={query}
          onChange={(event) => setQuery(event.target.value)}
          placeholder="Filter"
          className="h-9 w-full rounded-field bg-field pr-3 pl-9 text-field-foreground text-sm shadow-field outline-none placeholder:text-field-placeholder focus-visible:focus-field-ring"
        />
      </label>
      <div className="flex min-h-0 flex-1 scrollbar-thin flex-col gap-5 overflow-y-auto px-3 pb-6">
        {visible.map((group) => (
          <div key={group.name} className="flex flex-col gap-0.5">
            <p className="px-3 pb-1 font-medium text-muted-foreground text-xs">
              {group.name}
            </p>
            {group.items.map((item) => {
              const href = `/storyboard/${item.slug}` as const;
              const active = pathname === href;
              return (
                <Link
                  key={item.slug}
                  href={href}
                  aria-current={active ? "page" : undefined}
                  className={cn(
                    "flex h-8 items-center justify-between rounded-xl px-3 text-sm transition-colors duration-150 hover:bg-default focus-visible:focus-ring",
                    active ? "bg-default font-medium" : "text-foreground/80",
                    item.count === 0 && !active && "text-muted-foreground",
                  )}
                >
                  {item.title}
                  {item.count > 0 ? (
                    <span className="text-muted-foreground text-xs tabular-nums">
                      {item.count}
                    </span>
                  ) : null}
                </Link>
              );
            })}
          </div>
        ))}
        {visible.length === 0 ? (
          <p className="px-3 text-muted-foreground text-sm">No matches.</p>
        ) : null}
      </div>
    </nav>
  );
}
