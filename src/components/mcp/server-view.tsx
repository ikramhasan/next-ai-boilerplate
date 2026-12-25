"use client";

import {
  LogOutIcon,
  MoreHorizontalIcon,
  PencilIcon,
  RotateCwIcon,
  Trash2Icon,
} from "lucide-react";
import { useTranslations } from "next-intl";
import { useState } from "react";
import { humanizeKey } from "@/components/chat/tool-arguments";
import { ConnectionLogo } from "@/components/connections/connection-logo";
import { SettingsSection } from "@/components/settings/settings-section";
import {
  AlertDialog,
  AlertDialogBody,
  AlertDialogCancel,
  AlertDialogContent,
  AlertDialogFooter,
  AlertDialogHeader,
  AlertDialogTitle,
} from "@/components/ui/alert-dialog";
import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import {
  DropdownMenu,
  DropdownMenuContent,
  DropdownMenuItem,
  DropdownMenuTrigger,
} from "@/components/ui/dropdown-menu";
import { Spinner } from "@/components/ui/spinner";
import { Switch } from "@/components/ui/switch";
import { toast } from "@/components/ui/toast";
import type { McpPrompt, McpServerDetail } from "@/lib/mcp/types";
import { PromptDialog } from "./prompt-dialog";
import { ServerDialog, type ServerDraft } from "./server-fields";

/*
 * One server's page: whether chats use it, what stands in its way, its
 * tools (each may be let run without asking) and its prompts. Everything a
 * server says about itself is shown as plain text. Presentational: the
 * container wires the handlers.
 */

/** Null when it worked, else an error in the viewer's language. */
type Outcome = Promise<string | null>;

export interface ServerViewProps {
  server: McpServerDetail;
  redirectUrl: string;
  /** The user just came back from a sign-in that did not work. */
  signInFailed?: boolean;
  onEnabled: (enabled: boolean) => Outcome;
  onAllow: (
    tool: McpServerDetail["tools"][number],
    allowed: boolean,
  ) => Outcome;
  /** Every tool shown at once. */
  onAllowAll: (allowed: boolean) => Outcome;
  onChange: (draft: ServerDraft) => Outcome;
  onRefresh: () => Outcome;
  onSignIn: () => Outcome;
  onSignOut: () => Outcome;
  onRemove: () => Outcome;
  onUsePrompt: (prompt: string, values: Record<string, string>) => Outcome;
  onSuggest: (
    prompt: string,
    argument: string,
    value: string,
    others: Record<string, string>,
  ) => Promise<string[]>;
}

/** A switch that moves at once and goes back when the server says no. */
function SavedSwitch({
  checked,
  label,
  onSave,
}: {
  checked: boolean;
  label: string;
  onSave: (next: boolean) => Outcome;
}) {
  const [shown, setShown] = useState(checked);
  const [saved, setSaved] = useState(checked);
  if (saved !== checked) {
    setSaved(checked);
    setShown(checked);
  }
  return (
    <Switch
      checked={shown}
      aria-label={label}
      onCheckedChange={(next) => {
        setShown(next);
        onSave(next)
          .then((problem) => {
            if (problem) {
              setShown(!next);
              toast.add({ title: problem, type: "error" });
            }
          })
          .catch(() => setShown(!next));
      }}
    />
  );
}

/** A button that waits for its work and says what went wrong. */
function WorkButton({
  onWork,
  children,
}: {
  onWork: () => Outcome;
  children: React.ReactNode;
}) {
  const [busy, setBusy] = useState(false);
  return (
    <Button
      size="sm"
      aria-disabled={busy || undefined}
      onClick={() => {
        if (busy) {
          return;
        }
        setBusy(true);
        onWork()
          .then((problem) => {
            setBusy(false);
            if (problem) {
              toast.add({ title: problem, type: "error" });
            }
          })
          .catch(() => setBusy(false));
      }}
    >
      {busy ? <Spinner size="sm" /> : null}
      {children}
    </Button>
  );
}

/** What stands between the user and the server, with the way on. */
function Obstacle({
  server,
  signInFailed,
  onSignIn,
  onRefresh,
  onEdit,
}: Pick<ServerViewProps, "server" | "onSignIn" | "onRefresh"> & {
  signInFailed: boolean;
  onEdit: () => void;
}) {
  const t = useTranslations("connections.servers.page");
  const tProblems = useTranslations("connections.servers.problems");
  const tActions = useTranslations("common.actions");
  if (server.status === "ready") {
    return null;
  }
  const signIn = server.status === "needs-sign-in";
  let text = t("needsClient");
  if (signIn) {
    text = signInFailed ? t("signInFailed") : t("needsSignIn");
  } else if (server.status === "failed") {
    text = tProblems(server.problem ?? "unreachable");
  }
  return (
    <div
      role="status"
      data-slot="mcp-obstacle"
      className="flex flex-wrap items-center justify-between gap-3 rounded-3xl bg-surface px-5 py-3.5 shadow-surface"
    >
      <p className="min-w-0 flex-[1_1_12rem] text-sm text-pretty text-foreground">
        {text}
      </p>
      {signIn ? <WorkButton onWork={onSignIn}>{t("signIn")}</WorkButton> : null}
      {server.status === "failed" ? (
        <WorkButton onWork={onRefresh}>{tActions("retry")}</WorkButton>
      ) : null}
      {server.status === "needs-client" ? (
        <Button size="sm" onClick={onEdit}>
          {t("edit")}
        </Button>
      ) : null}
    </div>
  );
}

function ToolRow({
  tool,
  onAllow,
}: {
  tool: McpServerDetail["tools"][number];
  onAllow: ServerViewProps["onAllow"];
}) {
  const t = useTranslations("connections.servers.page");
  const name = tool.title ?? humanizeKey(tool.name);
  return (
    <li
      data-slot="mcp-tool"
      data-tool={tool.name}
      className="flex min-w-0 items-start gap-4 py-3 first:pt-0 last:pb-0"
    >
      <div className="flex min-w-0 flex-1 flex-col gap-0.5">
        <div className="flex min-w-0 items-center gap-2">
          <span className="min-w-0 truncate text-sm font-medium text-foreground">
            {name}
          </span>
          {tool.readOnlyHint ? (
            <Badge variant="secondary" className="shrink-0">
              {t("readOnly")}
            </Badge>
          ) : null}
        </div>
        {tool.description ? (
          <p className="line-clamp-2 text-xs text-pretty [overflow-wrap:anywhere] text-muted-foreground">
            {tool.description}
          </p>
        ) : null}
      </div>
      <SavedSwitch
        checked={tool.allowed}
        label={t("allow", { tool: name })}
        onSave={(allowed) => onAllow(tool, allowed)}
      />
    </li>
  );
}

/** The tools, each with its switch, and one switch for all of them. */
function ToolsSection({
  tools,
  onAllow,
  onAllowAll,
}: Pick<McpServerDetail, "tools"> &
  Pick<ServerViewProps, "onAllow" | "onAllowAll">) {
  const t = useTranslations("connections.servers.page");
  return (
    <SettingsSection
      id="mcp-tools"
      title={t("tools")}
      action={
        tools.length > 0 ? (
          <div className="flex items-center gap-3">
            <span
              aria-hidden
              className="text-xs font-normal text-muted-foreground"
            >
              {t(tools.length > 1 ? "allowAll" : "allowColumn")}
            </span>
            {tools.length > 1 ? (
              <SavedSwitch
                checked={tools.every((tool) => tool.allowed)}
                label={t("allowAll")}
                onSave={onAllowAll}
              />
            ) : null}
          </div>
        ) : null
      }
    >
      {tools.length === 0 ? (
        <p className="text-sm text-muted-foreground">{t("noTools")}</p>
      ) : (
        <ul className="flex flex-col divide-y divide-separator">
          {tools.map((tool) => (
            <ToolRow key={tool.name} tool={tool} onAllow={onAllow} />
          ))}
        </ul>
      )}
    </SettingsSection>
  );
}

function ServerMenu({
  server,
  onEdit,
  onRemove,
  onRefresh,
  onSignOut,
}: Pick<ServerViewProps, "server" | "onRefresh" | "onSignOut"> & {
  onEdit: () => void;
  onRemove: () => void;
}) {
  const t = useTranslations("connections.servers.page");
  const run = (work: () => Outcome) => {
    work()
      .then((problem) => {
        if (problem) {
          toast.add({ title: problem, type: "error" });
        }
      })
      .catch(() => undefined);
  };
  return (
    <DropdownMenu>
      <DropdownMenuTrigger
        render={
          <Button
            variant="ghost"
            size="icon-sm"
            aria-label={t("options", { name: server.name })}
          />
        }
      >
        <MoreHorizontalIcon />
      </DropdownMenuTrigger>
      <DropdownMenuContent align="end">
        <DropdownMenuItem onClick={onEdit}>
          <PencilIcon />
          {t("edit")}
        </DropdownMenuItem>
        <DropdownMenuItem onClick={() => run(onRefresh)}>
          <RotateCwIcon />
          {t("refresh")}
        </DropdownMenuItem>
        {server.signedIn ? (
          <DropdownMenuItem onClick={() => run(onSignOut)}>
            <LogOutIcon />
            {t("signOut")}
          </DropdownMenuItem>
        ) : null}
        <DropdownMenuItem variant="destructive" onClick={onRemove}>
          <Trash2Icon />
          {t("remove")}
        </DropdownMenuItem>
      </DropdownMenuContent>
    </DropdownMenu>
  );
}

function RemoveDialog({
  name,
  open,
  onOpenChange,
  onRemove,
}: {
  name: string;
  open: boolean;
  onOpenChange: (open: boolean) => void;
  onRemove: () => Outcome;
}) {
  const t = useTranslations("connections.servers.page");
  const tActions = useTranslations("common.actions");
  const [busy, setBusy] = useState(false);
  return (
    <AlertDialog open={open} onOpenChange={onOpenChange}>
      <AlertDialogContent className="sm:max-w-100">
        <AlertDialogHeader>
          <AlertDialogTitle className="text-pretty [overflow-wrap:anywhere]">
            {t("removeTitle", { name })}
          </AlertDialogTitle>
        </AlertDialogHeader>
        <AlertDialogBody>
          <p className="text-pretty">{t("removeBody")}</p>
        </AlertDialogBody>
        <AlertDialogFooter>
          <AlertDialogCancel disabled={busy}>
            {tActions("cancel")}
          </AlertDialogCancel>
          <Button
            variant="destructive"
            aria-disabled={busy || undefined}
            onClick={() => {
              if (busy) {
                return;
              }
              setBusy(true);
              onRemove()
                .then((problem) => {
                  setBusy(false);
                  if (problem) {
                    toast.add({ title: problem, type: "error" });
                  }
                })
                .catch(() => setBusy(false));
            }}
          >
            {busy ? <Spinner size="sm" /> : null}
            {t("remove")}
          </Button>
        </AlertDialogFooter>
      </AlertDialogContent>
    </AlertDialog>
  );
}

export function ServerView({
  server,
  redirectUrl,
  signInFailed = false,
  onEnabled,
  onAllow,
  onAllowAll,
  onChange,
  onRefresh,
  onSignIn,
  onSignOut,
  onRemove,
  onUsePrompt,
  onSuggest,
}: ServerViewProps) {
  const t = useTranslations("connections.servers.page");
  const [editing, setEditing] = useState(false);
  const [removing, setRemoving] = useState(false);
  const [prompt, setPrompt] = useState<McpPrompt | null>(null);
  return (
    <div className="flex flex-col gap-5">
      <div className="flex min-w-0 items-center gap-3">
        <ConnectionLogo name={server.name} logoUrl={null} />
        <div className="flex min-w-0 flex-1 flex-col">
          <h1 className="line-clamp-2 text-lg font-semibold tracking-tight [overflow-wrap:anywhere]">
            {server.name}
          </h1>
          <span
            dir="ltr"
            className="truncate text-start text-sm text-muted-foreground"
          >
            {server.host}
          </span>
        </div>
        <SavedSwitch
          checked={server.enabled}
          label={t("enabled", { name: server.name })}
          onSave={onEnabled}
        />
        <ServerMenu
          server={server}
          onEdit={() => setEditing(true)}
          onRemove={() => setRemoving(true)}
          onRefresh={onRefresh}
          onSignOut={onSignOut}
        />
      </div>
      <Obstacle
        server={server}
        signInFailed={signInFailed}
        onSignIn={onSignIn}
        onRefresh={onRefresh}
        onEdit={() => setEditing(true)}
      />
      {server.status === "ready" || server.tools.length > 0 ? (
        <ToolsSection
          tools={server.tools}
          onAllow={onAllow}
          onAllowAll={onAllowAll}
        />
      ) : null}
      {server.prompts.length > 0 ? (
        <SettingsSection id="mcp-prompts" title={t("prompts")}>
          <ul className="flex flex-col divide-y divide-separator">
            {server.prompts.map((entry) => (
              <li
                key={entry.name}
                data-slot="mcp-prompt"
                className="flex min-w-0 items-center gap-4 py-2.5 first:pt-0 last:pb-0"
              >
                <div className="flex min-w-0 flex-1 flex-col gap-0.5">
                  <span className="truncate text-sm font-medium text-foreground">
                    {entry.title ?? humanizeKey(entry.name)}
                  </span>
                  {entry.description ? (
                    <span className="line-clamp-2 text-xs text-pretty [overflow-wrap:anywhere] text-muted-foreground">
                      {entry.description}
                    </span>
                  ) : null}
                </div>
                <Button
                  size="sm"
                  variant="tertiary"
                  aria-label={t("useLabel", {
                    name: entry.title ?? humanizeKey(entry.name),
                  })}
                  onClick={() => setPrompt(entry)}
                >
                  {t("use")}
                </Button>
              </li>
            ))}
          </ul>
        </SettingsSection>
      ) : null}
      <ServerDialog
        open={editing}
        onOpenChange={setEditing}
        server={server}
        redirectUrl={redirectUrl}
        onSubmit={onChange}
      />
      <RemoveDialog
        name={server.name}
        open={removing}
        onOpenChange={setRemoving}
        onRemove={onRemove}
      />
      {prompt ? (
        <PromptDialog
          prompt={prompt}
          onClose={() => setPrompt(null)}
          onUse={(values) => onUsePrompt(prompt.name, values)}
          suggest={
            server.completions
              ? (argument, value, others) =>
                  onSuggest(prompt.name, argument, value, others)
              : null
          }
        />
      ) : null}
    </div>
  );
}
