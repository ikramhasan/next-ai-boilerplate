import { LanguageMenu } from "@/components/language-menu";
import { StoryboardNav } from "@/components/storyboard/storyboard-nav";
import { ThemeToggle } from "@/components/theme-toggle";
import { Link } from "@/i18n/navigation";

export default function StoryboardShellLayout({
  children,
}: LayoutProps<"/[locale]/storyboard">) {
  return (
    <div className="flex min-h-dvh">
      <aside className="sticky top-0 hidden h-dvh w-64 shrink-0 flex-col gap-3 border-separator border-r md:flex">
        <div className="flex h-14 items-center justify-between pr-3 pl-6">
          <Link href="/storyboard" className="font-semibold text-sm">
            Storyboard
          </Link>
          <div className="flex items-center">
            <LanguageMenu />
            <ThemeToggle />
          </div>
        </div>
        <StoryboardNav />
      </aside>
      <div className="flex min-w-0 flex-1 flex-col">
        <div className="flex h-14 items-center justify-between border-separator border-b px-6 md:hidden">
          <Link href="/storyboard" className="font-semibold text-sm">
            Storyboard
          </Link>
          <div className="flex items-center">
            <LanguageMenu />
            <ThemeToggle />
          </div>
        </div>
        <main className="flex flex-1 flex-col">{children}</main>
      </div>
    </div>
  );
}
