import { cn } from "cn";
import type { ReactNode } from "react";
import {
  Card,
  CardAction,
  CardContent,
  CardDescription,
  CardHeader,
  CardTitle,
} from "@/components/ui/card";

/** One titled card on a settings page. */
export function SettingsSection({
  id,
  title,
  description,
  action,
  children,
  tone = "default",
}: {
  id?: string;
  title: ReactNode;
  description?: ReactNode;
  action?: ReactNode;
  children?: ReactNode;
  tone?: "default" | "danger";
}) {
  const headingId = id ? `${id}-title` : undefined;
  return (
    <section id={id} aria-labelledby={headingId} className="scroll-mt-20">
      <Card className="gap-4 p-5 sm:p-6">
        <CardHeader className="gap-1">
          <CardTitle
            id={headingId}
            className={cn(
              "font-semibold text-base",
              tone === "danger" && "text-danger",
            )}
          >
            {title}
          </CardTitle>
          {description ? (
            <CardDescription className="text-pretty">
              {description}
            </CardDescription>
          ) : null}
          {action ? <CardAction>{action}</CardAction> : null}
        </CardHeader>
        {children ? (
          <CardContent className="gap-4">{children}</CardContent>
        ) : null}
      </Card>
    </section>
  );
}
