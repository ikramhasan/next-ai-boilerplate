import { ArrowUpRightIcon } from "lucide-react";
import { Link } from "@/i18n/navigation";
import type { ToolLink } from "./tool-presentation";

/*
 * A tool row's way to the page where the user manages what the call did
 * (`ToolPresentation.link`): a quiet link at the end of what it opens to. Never
 * rendered in someone else's chat (`readOnly`).
 */
export function ToolLinkRow({ link }: { link: ToolLink }) {
  return (
    <Link
      href={link.href}
      data-slot="tool-link"
      className="inline-flex w-fit items-center gap-1 rounded-md text-muted-foreground text-xs underline decoration-separator-tertiary underline-offset-4 outline-none transition-colors duration-150 hover:text-foreground hover:decoration-muted-foreground focus-visible:focus-ring"
    >
      {link.label}
      <ArrowUpRightIcon aria-hidden className="size-3.5" />
    </Link>
  );
}
