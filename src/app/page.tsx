import { ThemeToggle } from "@/components/theme-toggle";
import { Badge } from "@/components/ui/badge";
import { siteConfig } from "@/config/site";

export default function HomePage() {
  return (
    <>
      <header className="flex items-center justify-between border-b px-6 py-3">
        <span className="font-medium text-sm">{siteConfig.name}</span>
        <ThemeToggle />
      </header>
      <main className="flex flex-1 flex-col items-center justify-center gap-4 px-6 text-center">
        <Badge variant="secondary">Ready to build</Badge>
        <h1 className="max-w-xl text-balance font-semibold text-4xl tracking-tight">
          {siteConfig.name}
        </h1>
        <p className="max-w-md text-pretty text-muted-foreground">
          {siteConfig.description} Start by editing{" "}
          <code className="rounded bg-muted px-1.5 py-0.5 font-mono text-sm">
            src/app/page.tsx
          </code>
          .
        </p>
      </main>
    </>
  );
}
