import { ShieldAlertIcon, ShieldCheckIcon, TerminalIcon } from "lucide-react";
import type { Route } from "next";
import Link from "next/link";
import { Badge } from "@/components/ui/badge";
import { Kbd } from "@/components/ui/kbd";
import { formatCount } from "@/components/usage/usage-format";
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
import { formatCost } from "@/lib/ai/pricing/format";
import { formatDuration } from "./admin-format";
import { AdminUserIdentity } from "./admin-user-identity";

/*
 * The read-only parts of the admin settings: the limits the chat enforces
 * (constants in `src/lib/ai/limits.ts`, changed with a deploy) and who the
 * admins are (granted only with the CLI).
 */

const LIMITS: { label: string; value: string; detail: string }[] = [
  {
    label: "Daily spend per person",
    value: formatCost(DAILY_SPEND_CAP_NANO_USD),
    detail:
      "Per UTC day. An admin can set a different cap for one person on their page.",
  },
  {
    label: "Daily spend, everyone",
    value: formatCost(GLOBAL_DAILY_SPEND_CAP_NANO_USD),
    detail:
      "The circuit breaker: past it, every new turn is refused until 00:00 UTC.",
  },
  {
    label: "Turns per minute",
    value: `${TURN_RATE_LIMIT.max} per ${TURN_RATE_LIMIT.window} s`,
    detail: "New messages, regenerations and approvals, per person.",
  },
  {
    label: "Answers at once",
    value: formatCount(MAX_CONCURRENT_RUNS_PER_USER),
    detail: "Per person, across all their chats.",
  },
  {
    label: "Steps per answer",
    value: formatCount(MAX_STEPS_PER_RUN),
    detail: "Model calls in one turn, tool loops included.",
  },
  {
    label: "Output per call",
    value: `${formatCount(MAX_OUTPUT_TOKENS)} tokens`,
    detail: "The model's max_tokens.",
  },
  {
    label: "Message size",
    value: `${formatCount(MAX_MESSAGE_CHARS)} characters`,
    detail: `At most ${MAX_MESSAGE_PARTS} parts (text and attachments); request body ${formatCount(MAX_REQUEST_BODY_BYTES / 1024 / 1024)} MB.`,
  },
  {
    label: "Time limits",
    value: formatDuration(RUN_TIMEOUTS.totalMs),
    detail: `Per answer; ${formatDuration(RUN_TIMEOUTS.stepMs)} per model call, ${formatDuration(RUN_TIMEOUTS.firstChunkMs)} to the first token.`,
  },
];

export function AdminLimits() {
  return (
    <div className="flex flex-col gap-2">
      <dl className="grid grid-cols-1 overflow-hidden rounded-3xl bg-surface shadow-surface sm:grid-cols-2">
        {LIMITS.map((limit) => (
          <div
            key={limit.label}
            className="flex flex-col gap-0.5 border-separator border-b p-4 sm:p-5 sm:odd:border-e [&:nth-last-child(-n+2)]:sm:border-b-0 last:border-b-0"
          >
            <dt className="text-muted-foreground text-sm">{limit.label}</dt>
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
        Change them in{" "}
        <code className="rounded-md bg-default px-1 py-0.5 font-mono">
          src/lib/ai/limits.ts
        </code>{" "}
        and deploy. Per-person caps are on each person&rsquo;s page.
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
              href={`/admin/users/${admin.id}` as Route}
              // Account pages are heavy and per request: open on click.
              prefetch={false}
              className="-m-1 min-w-0 flex-1 rounded-lg p-1 outline-none focus-visible:focus-ring"
            >
              <AdminUserIdentity user={admin} />
            </Link>
            <span className="flex shrink-0 flex-wrap items-center justify-end gap-1">
              {admin.id === currentUserId ? (
                <Badge variant="secondary" size="sm">
                  You
                </Badge>
              ) : null}
              {admin.twoFactorEnabled ? (
                <Badge variant="soft" color="success" size="sm">
                  <ShieldCheckIcon aria-hidden />
                  <span className="max-sm:sr-only">Two-step on</span>
                </Badge>
              ) : (
                <Badge
                  variant="soft"
                  color="warning"
                  size="sm"
                  title="No admin power until they turn on two-step verification"
                >
                  <ShieldAlertIcon aria-hidden />
                  <span className="max-sm:sr-only">Needs two-step</span>
                </Badge>
              )}
            </span>
          </li>
        ))}
        {total > ordered.length ? (
          <li>
            <Link
              href={"/admin/users?role=admin" as Route}
              className="flex h-12 items-center justify-center text-muted-foreground text-sm outline-none transition-colors duration-150 hover:bg-default/60 hover:text-foreground focus-visible:focus-ring"
            >
              All {formatCount(total)} admins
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
          Admin access is granted and revoked only on the server, never in this
          app: <Kbd className="font-mono">pnpm admin:grant &lt;email&gt;</Kbd>{" "}
          and <Kbd className="font-mono">pnpm admin:revoke &lt;email&gt;</Kbd>.
          A new admin also needs a verified email and two-step verification.
        </p>
      </div>
    </div>
  );
}
