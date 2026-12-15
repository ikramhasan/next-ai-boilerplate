import { cn } from "cn";
import {
  BanIcon,
  GaugeIcon,
  MailWarningIcon,
  ShieldCheckIcon,
  ShieldIcon,
} from "lucide-react";
import { useTranslations } from "next-intl";
import type { ReactNode } from "react";
import { Avatar, AvatarFallback, AvatarImage } from "@/components/ui/avatar";
import { Badge } from "@/components/ui/badge";
import { initialsOf } from "./admin-format";

/*
 * How an account is drawn everywhere in the admin area: avatar (initials
 * when there is no picture or it fails), name and email, and its status as
 * small badges. Long names wrap to two lines at most, emails break
 * anywhere (they have no spaces), avatars never squish.
 */

export interface AdminIdentity {
  name: string;
  email: string;
  image: string | null;
}

export function AdminUserAvatar({
  user,
  size = "sm",
  className,
}: {
  user: AdminIdentity;
  size?: "sm" | "default" | "lg";
  className?: string;
}) {
  return (
    <Avatar size={size} className={cn("shrink-0", className)}>
      {user.image ? <AvatarImage src={user.image} alt="" /> : null}
      <AvatarFallback>{initialsOf(user.name, user.email)}</AvatarFallback>
    </Avatar>
  );
}

/** Avatar, name and email in one row (the users table's first column). */
export function AdminUserIdentity({
  user,
  className,
  nameClassName,
}: {
  user: AdminIdentity;
  className?: string;
  nameClassName?: string;
}) {
  const t = useTranslations("admin.identity");
  return (
    <span className={cn("flex min-w-0 items-center gap-3", className)}>
      <AdminUserAvatar user={user} />
      <span className="flex min-w-0 flex-col leading-tight">
        <span
          className={cn(
            "line-clamp-2 font-medium text-foreground text-sm [overflow-wrap:anywhere]",
            nameClassName,
          )}
        >
          {user.name.trim() || t("unnamed")}
        </span>
        <span
          className="truncate text-muted-foreground text-xs"
          title={user.email}
        >
          {user.email}
        </span>
      </span>
    </span>
  );
}

export interface AdminStatusFlags {
  admin: boolean;
  banned: boolean;
  emailVerified: boolean;
  twoFactorEnabled: boolean;
  customCap?: boolean;
}

/**
 * The account's state as badges, most important first: banned, admin,
 * unverified, then (when `detailed`) two-step and a custom cap. An
 * ordinary verified account shows a quiet "Active".
 */
export function AdminUserBadges({
  flags,
  detailed = false,
  className,
}: {
  flags: AdminStatusFlags;
  detailed?: boolean;
  className?: string;
}) {
  const t = useTranslations("admin.identity.badges");
  const badges: ReactNode[] = [];
  if (flags.banned) {
    badges.push(
      <Badge key="banned" variant="soft" color="danger" size="sm">
        <BanIcon aria-hidden />
        {t("banned")}
      </Badge>,
    );
  }
  if (flags.admin) {
    badges.push(
      <Badge key="admin" variant="soft" color="accent" size="sm">
        <ShieldIcon aria-hidden />
        {t("admin")}
      </Badge>,
    );
  }
  if (!flags.emailVerified) {
    badges.push(
      <Badge key="unverified" variant="soft" color="warning" size="sm">
        <MailWarningIcon aria-hidden />
        {t("unverified")}
      </Badge>,
    );
  }
  if (detailed && flags.twoFactorEnabled) {
    badges.push(
      <Badge key="2fa" variant="soft" color="success" size="sm">
        <ShieldCheckIcon aria-hidden />
        {t("twoFactorOn")}
      </Badge>,
    );
  }
  if (detailed && flags.customCap) {
    badges.push(
      <Badge key="cap" variant="secondary" size="sm">
        <GaugeIcon aria-hidden />
        {t("customCap")}
      </Badge>,
    );
  }
  if (badges.length === 0) {
    badges.push(
      <Badge key="active" variant="soft" color="success" size="sm">
        {t("active")}
      </Badge>,
    );
  }
  return (
    <span className={cn("flex flex-wrap items-center gap-1", className)}>
      {badges}
    </span>
  );
}
