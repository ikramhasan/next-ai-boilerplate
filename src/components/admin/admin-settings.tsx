import { ShieldAlertIcon, ShieldCheckIcon, TerminalIcon } from "lucide-react";
import { useTranslations } from "next-intl";
import { Badge } from "@/components/ui/badge";
import { Kbd } from "@/components/ui/kbd";
import { Link } from "@/i18n/navigation";
import type { AdminUserRow } from "@/lib/admin/users";
import {
  DAILY_SPEND_CAP_NANO_USD,
  GLOBAL_DAILY_SPEND_CAP_NANO_USD,
  MAX_CONCURRENT_RUNS_PER_USER,
  MAX_MESSAGE_CHARS,
  MAX_MESSAGE_PARTS,
  MAX_OUTPUT_TOKENS,
  MAX_REQUEST_BODY_BYTES,
  MAX_STEPS_PER_RUN,
  RUN_TIMEOUTS,
  TURN_RATE_LIMIT,
} from "@/lib/ai/limits";
import { AdminUserIdentity } from "./admin-user-identity";
import { useAdminFormat } from "./use-admin-format";

/*
 * The read-only parts of the admin settings: the limits the chat enforces
 * (constants in `src/lib/ai/limits.ts`, changed with a deploy) and who the
 * admins are (granted only with the CLI).
 */

export function AdminLimits() {
  const t = useTranslations("admin.limits");
  const format = useAdminFormat();
  const limits = [
    {
      key: "dailyPerPerson",
      value: format.cost(DAILY_SPEND_CAP_NANO_USD),
      detail: t("dailyPerPerson.detail"),
    },
    {
      key: "dailyEveryone",
      value: format.cost(GLOBAL_DAILY_SPEND_CAP_NANO_USD),
      detail: t("dailyEveryone.detail"),
    },
    {
      key: "turnsPerMinute",
      value: t("turnsPerMinute.value", {
        max: TURN_RATE_LIMIT.max,
        window: TURN_RATE_LIMIT.window,
      }),
      detail: t("turnsPerMinute.detail"),
    },
    {
      key: "answersAtOnce",
      value: format.count(MAX_CONCURRENT_RUNS_PER_USER),
      detail: t("answersAtOnce.detail"),
    },
    {
      key: "stepsPerAnswer",
      value: format.count(MAX_STEPS_PER_RUN),
      detail: t("stepsPerAnswer.detail"),
    },
    {
      key: "outputPerCall",
      value: t("outputPerCall.value", { tokens: MAX_OUTPUT_TOKENS }),
      detail: t("outputPerCall.detail"),
    },
    {
      key: "messageSize",
      value: t("messageSize.value", { chars: MAX_MESSAGE_CHARS }),
      detail: t("messageSize.detail", {
        parts: MAX_MESSAGE_PARTS,
        mb: MAX_REQUEST_BODY_BYTES / 1024 / 1024,
      }),
    },
    {
      key: "timeLimits",
      value: format.duration(RUN_TIMEOUTS.totalMs),
      detail: t("timeLimits.detail", {
        step: format.duration(RUN_TIMEOUTS.stepMs),
        firstChunk: format.duration(RUN_TIMEOUTS.firstChunkMs),
      }),
    },
  ] as const;
  return (
    <div className="flex flex-col gap-2">
      <dl className="grid grid-cols-1 overflow-hidden rounded-3xl bg-surface shadow-surface sm:grid-cols-2">
        {limits.map((limit) => (
          <div
            key={limit.key}
            className="flex flex-col gap-0.5 border-separator border-b p-4 sm:p-5 sm:odd:border-e [&:nth-last-child(-n+2)]:sm:border-b-0 last:border-b-0"
          >
            <dt className="text-muted-foreground text-sm">
              {t(`${limit.key}.label`)}
            </dt>
            <dd className="font-semibold text-foreground text-lg tabular-nums">
              {limit.value}
            </dd>
            <dd className="text-pretty text-muted-foreground text-xs">
              {limit.detail}
            </dd>
          </div>
        ))}
      </dl>
      <p className="text-pretty text-muted-foreground text-xs">
        {t.rich("changeThem", {
          file: "src/lib/ai/limits.ts",
          code: (chunks) => (
            <code className="rounded-md bg-default px-1 py-0.5 font-mono">
              {chunks}
            </code>
          ),
        })}
      </p>
    </div>
  );
}

/** How many admins the settings page lists before "see all". */
const SHOWN_ADMINS = 8;

export function AdminList({
  admins,
  total,
  currentUserId,
}: {
  admins: readonly AdminUserRow[];
  total: number;
  currentUserId: string;
}) {
  const t = useTranslations("admin.adminList");
  const format = useAdminFormat();
  // You first, then the others in name order.
  const ordered = [
    ...admins.filter((admin) => admin.id === currentUserId),
    ...admins.filter((admin) => admin.id !== currentUserId),
  ].slice(0, SHOWN_ADMINS);
  return (
    <div className="flex flex-col gap-2">
      <ul className="flex flex-col overflow-hidden rounded-3xl bg-surface shadow-surface">
        {ordered.map((admin) => (
          <li
            key={admin.id}
            className="flex items-center gap-3 border-separator border-b px-4 py-3 last:border-b-0 sm:px-5"
          >
            <Link
              href={`/admin/users/${admin.id}`}
              // Account pages are heavy and per request: open on click.
              prefetch={false}
              className="-m-1 min-w-0 flex-1 rounded-lg p-1 outline-none focus-visible:focus-ring"
            >
              <AdminUserIdentity user={admin} />
            </Link>
            <span className="flex shrink-0 flex-wrap items-center justify-end gap-1">
              {admin.id === currentUserId ? (
                <Badge variant="secondary" size="sm">
                  {t("you")}
                </Badge>
              ) : null}
              {admin.twoFactorEnabled ? (
                <Badge variant="soft" color="success" size="sm">
                  <ShieldCheckIcon aria-hidden />
                  <span className="max-sm:sr-only">{t("twoFactorOn")}</span>
                </Badge>
              ) : (
                <Badge
                  variant="soft"
                  color="warning"
                  size="sm"
                  title={t("needsTwoFactorHint")}
                >
                  <ShieldAlertIcon aria-hidden />
                  <span className="max-sm:sr-only">{t("needsTwoFactor")}</span>
                </Badge>
              )}
            </span>
          </li>
        ))}
        {total > ordered.length ? (
          <li>
            <Link
              href={"/admin/users?role=admin"}
              className="flex h-12 items-center justify-center text-muted-foreground text-sm outline-none transition-colors duration-150 hover:bg-default/60 hover:text-foreground focus-visible:focus-ring"
            >
              {t("all", { count: format.count(total) })}
            </Link>
          </li>
        ) : null}
      </ul>
      <div className="flex gap-3 rounded-2xl bg-surface-secondary p-4 text-sm">
        <TerminalIcon
          aria-hidden
          className="mt-0.5 size-4 shrink-0 text-muted-foreground"
        />
        <p className="text-pretty text-muted-foreground">
          {t.rich("cli", {
            grant: "pnpm admin:grant <email>",
            revoke: "pnpm admin:revoke <email>",
            kbd: (chunks) => <Kbd className="font-mono">{chunks}</Kbd>,
          })}
        </p>
      </div>
    </div>
  );
}
