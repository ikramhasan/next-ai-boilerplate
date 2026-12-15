import type { Metadata } from "next";
import { Link } from "@/i18n/navigation";
import { storyManifest } from "@/stories/manifest";

export const metadata: Metadata = { title: "Storyboard" };

export default function StoryboardIndexPage() {
  const groups = [...new Set(storyManifest.map((entry) => entry.group))];

  return (
    <div className="mx-auto flex w-full max-w-5xl flex-col gap-10 px-6 py-10">
      <header className="flex flex-col gap-2">
        <h1 className="font-semibold text-3xl tracking-tight">Storyboard</h1>
        <p className="text-muted-foreground">
          Every component and page, rendered in isolation. Stories live in{" "}
          <code className="font-mono text-sm">src/stories/</code>.
        </p>
      </header>
      {groups.map((group) => (
        <section key={group} className="flex flex-col gap-3">
          <h2 className="font-semibold text-lg">{group}</h2>
          <ul className="grid grid-cols-2 gap-3 sm:grid-cols-3 lg:grid-cols-4">
            {storyManifest
              .filter((entry) => entry.group === group)
              .map((entry) => (
                <li key={entry.slug}>
                  <Link
                    href={`/storyboard/${entry.slug}`}
                    className="flex h-full rounded-2xl bg-surface p-4 shadow-surface transition-colors duration-150 hover:bg-surface-hover focus-visible:focus-ring"
                  >
                    <span className="font-medium text-sm">{entry.title}</span>
                  </Link>
                </li>
              ))}
          </ul>
        </section>
      ))}
    </div>
  );
}
