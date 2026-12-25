"use client";

import { ChevronRightIcon, PlusIcon, XIcon } from "lucide-react";
import { useTranslations } from "next-intl";
import { useId, useState } from "react";
import { flushSync } from "react-dom";
import { Button } from "@/components/ui/button";
import { Checkbox } from "@/components/ui/checkbox";
import {
  Collapsible,
  CollapsibleContent,
  CollapsibleTrigger,
} from "@/components/ui/collapsible";
import {
  Dialog,
  DialogBody,
  DialogContent,
  DialogFooter,
  DialogHeader,
  DialogTitle,
} from "@/components/ui/dialog";
import {
  Field,
  FieldError,
  FieldGroup,
  FieldLabel,
} from "@/components/ui/field";
import { Input } from "@/components/ui/input";
import { Spinner } from "@/components/ui/spinner";
import {
  MAX_MCP_CLIENT_FIELD_CHARS,
  MAX_MCP_HEADER_NAME_CHARS,
  MAX_MCP_HEADER_VALUE_CHARS,
  MAX_MCP_HEADERS,
  MAX_MCP_NAME_CHARS,
  MAX_MCP_URL_CHARS,
} from "@/lib/mcp/limits";
import type { McpAuthMode } from "@/lib/mcp/types";

/*
 * Adding a server, or changing one: its address, and behind "Advanced" its
 * name, headers and OAuth client. Most servers need only the address. A
 * saved value (a header's, the client secret) is never here: its field says
 * "Saved", and is kept unless something is typed.
 */

interface HeaderDraft {
  key: number;
  name: string;
  value: string;
  saved: boolean;
}

export interface ServerDraft {
  name: string;
  url: string;
  headers: { name: string; value: string | null }[];
  authMode: McpAuthMode;
  clientId: string;
  clientSecret: string;
}

export interface ServerDialogProps {
  open: boolean;
  onOpenChange: (open: boolean) => void;
  /** The server to change; without it a new one is added. */
  server?: {
    name: string;
    headerNames: readonly string[];
    authMode: McpAuthMode;
    clientId: string | null;
    hasClientSecret: boolean;
  };
  /** The address a client registered by hand must send people back to. */
  redirectUrl: string;
  /** Resolves to an error in the viewer's language, or null when done. */
  onSubmit: (draft: ServerDraft) => Promise<string | null>;
}

function HeaderRow({
  header,
  onChange,
  onRemove,
}: {
  header: HeaderDraft;
  onChange: (header: HeaderDraft) => void;
  onRemove: () => void;
}) {
  const t = useTranslations("connections.servers.form");
  return (
    <li className="flex items-center gap-2">
      <Input
        aria-label={t("headerName")}
        placeholder="X-API-Key"
        value={header.name}
        readOnly={header.saved}
        maxLength={MAX_MCP_HEADER_NAME_CHARS}
        autoComplete="off"
        autoCapitalize="none"
        spellCheck={false}
        dir="ltr"
        className="min-w-0 flex-1"
        onChange={(event) => onChange({ ...header, name: event.target.value })}
      />
      <Input
        type="password"
        aria-label={t("headerValue")}
        placeholder={header.saved ? t("saved") : undefined}
        value={header.value}
        maxLength={MAX_MCP_HEADER_VALUE_CHARS}
        autoComplete="new-password"
        data-replay="hide"
        dir="ltr"
        className="min-w-0 flex-1"
        onChange={(event) => onChange({ ...header, value: event.target.value })}
      />
      <Button
        type="button"
        variant="ghost"
        size="icon-sm"
        aria-label={t("removeHeader")}
        className="text-muted-foreground"
        onClick={onRemove}
      >
        <XIcon aria-hidden />
      </Button>
    </li>
  );
}

function ServerForm({
  server,
  redirectUrl,
  onSubmit,
  onDone,
}: Pick<ServerDialogProps, "server" | "redirectUrl" | "onSubmit"> & {
  onDone: () => void;
}) {
  const t = useTranslations("connections.servers.form");
  const tActions = useTranslations("common.actions");
  const ids = useId();
  const [url, setUrl] = useState("");
  const [name, setName] = useState(server?.name ?? "");
  const [headers, setHeaders] = useState<HeaderDraft[]>(() =>
    (server?.headerNames ?? []).map((header, key) => ({
      key,
      name: header,
      value: "",
      saved: true,
    })),
  );
  const [nextKey, setNextKey] = useState(headers.length);
  const [clientId, setClientId] = useState(server?.clientId ?? "");
  const [clientSecret, setClientSecret] = useState("");
  const [authMode, setAuthMode] = useState<McpAuthMode>(
    server?.authMode ?? "user",
  );
  const [error, setError] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);

  async function submit() {
    if (busy) {
      return;
    }
    setBusy(true);
    setError(null);
    const problem = await onSubmit({
      name,
      url,
      headers: headers
        .filter((header) => header.name.trim() || header.value)
        .map((header) => ({
          name: header.name.trim(),
          value: header.saved && header.value === "" ? null : header.value,
        })),
      authMode: clientId.trim() ? authMode : "user",
      clientId,
      clientSecret,
    });
    setBusy(false);
    if (problem) {
      setError(problem);
    } else {
      // Saved: out of the page at once. It may be hidden, dialog and all,
      // before the dialog has closed.
      flushSync(() => {
        setHeaders([]);
        setClientSecret("");
        setUrl("");
      });
      onDone();
    }
  }

  const advanced = (
    <FieldGroup>
      <Field>
        <FieldLabel htmlFor={`${ids}-name`}>{t("name")}</FieldLabel>
        <Input
          id={`${ids}-name`}
          value={name}
          maxLength={MAX_MCP_NAME_CHARS}
          autoComplete="off"
          onChange={(event) => setName(event.target.value)}
        />
      </Field>
      <div className="flex flex-col gap-2">
        <span className="text-sm font-medium text-foreground">
          {t("headers")}
        </span>
        {headers.length > 0 ? (
          <ul className="flex flex-col gap-2">
            {headers.map((header) => (
              <HeaderRow
                key={header.key}
                header={header}
                onChange={(next) =>
                  setHeaders((all) =>
                    all.map((entry) => (entry.key === next.key ? next : entry)),
                  )
                }
                onRemove={() =>
                  setHeaders((all) =>
                    all.filter((entry) => entry.key !== header.key),
                  )
                }
              />
            ))}
          </ul>
        ) : null}
        {headers.length < MAX_MCP_HEADERS ? (
          <Button
            type="button"
            variant="ghost"
            size="sm"
            className="-ms-3 self-start text-muted-foreground"
            onClick={() => {
              setHeaders((all) => [
                ...all,
                { key: nextKey, name: "", value: "", saved: false },
              ]);
              setNextKey(nextKey + 1);
            }}
          >
            <PlusIcon aria-hidden />
            {t("addHeader")}
          </Button>
        ) : null}
      </div>
      <Field>
        <FieldLabel htmlFor={`${ids}-client`}>{t("clientId")}</FieldLabel>
        <Input
          id={`${ids}-client`}
          value={clientId}
          maxLength={MAX_MCP_CLIENT_FIELD_CHARS}
          autoComplete="off"
          autoCapitalize="none"
          spellCheck={false}
          dir="ltr"
          onChange={(event) => setClientId(event.target.value)}
        />
      </Field>
      {clientId.trim() ? (
        <>
          <Field>
            <FieldLabel htmlFor={`${ids}-secret`}>
              {t("clientSecret")}
            </FieldLabel>
            <Input
              id={`${ids}-secret`}
              type="password"
              value={clientSecret}
              placeholder={
                server?.hasClientSecret && clientId === server.clientId
                  ? t("saved")
                  : undefined
              }
              maxLength={MAX_MCP_CLIENT_FIELD_CHARS}
              autoComplete="new-password"
              data-replay="hide"
              dir="ltr"
              onChange={(event) => setClientSecret(event.target.value)}
            />
          </Field>
          <Field orientation="horizontal">
            <Checkbox
              id={`${ids}-mode`}
              checked={authMode === "client"}
              onCheckedChange={(checked) =>
                setAuthMode(checked ? "client" : "user")
              }
            />
            <FieldLabel htmlFor={`${ids}-mode`} className="font-normal">
              {t("clientOnly")}
            </FieldLabel>
          </Field>
          {authMode === "user" ? (
            <Field>
              <FieldLabel htmlFor={`${ids}-redirect`}>
                {t("redirect")}
              </FieldLabel>
              <Input
                id={`${ids}-redirect`}
                readOnly
                value={redirectUrl}
                dir="ltr"
                onFocus={(event) => event.target.select()}
              />
            </Field>
          ) : null}
        </>
      ) : null}
    </FieldGroup>
  );

  return (
    <form
      className="flex min-h-0 flex-col gap-5"
      noValidate
      onSubmit={(event) => {
        event.preventDefault();
        submit().catch(() => setBusy(false));
      }}
    >
      <DialogBody>
        <FieldGroup>
          {server ? (
            advanced
          ) : (
            <>
              <Field>
                <FieldLabel htmlFor={`${ids}-url`}>{t("address")}</FieldLabel>
                <Input
                  id={`${ids}-url`}
                  type="url"
                  // It may hold a key.
                  data-replay="hide"
                  inputMode="url"
                  autoFocus
                  value={url}
                  placeholder="https://mcp.example.com/mcp"
                  maxLength={MAX_MCP_URL_CHARS}
                  autoComplete="off"
                  autoCapitalize="none"
                  spellCheck={false}
                  dir="ltr"
                  onChange={(event) => setUrl(event.target.value)}
                />
              </Field>
              <Collapsible>
                <CollapsibleTrigger className="group/advanced -ms-1 flex w-fit cursor-pointer items-center gap-1 rounded-md px-1 text-sm font-medium text-muted-foreground outline-none hover:text-foreground focus-visible:focus-ring">
                  {t("advanced")}
                  <ChevronRightIcon
                    aria-hidden
                    className="size-4 transition-[rotate] duration-200 group-aria-expanded/advanced:rotate-90 motion-reduce:transition-none rtl:-scale-x-100"
                  />
                </CollapsibleTrigger>
                {/* Room for the fields' edges and focus rings, which it clips. */}
                <CollapsibleContent className="-mx-1">
                  <div className="px-1 pt-4 pb-1">{advanced}</div>
                </CollapsibleContent>
              </Collapsible>
            </>
          )}
          <FieldError>{error}</FieldError>
        </FieldGroup>
      </DialogBody>
      <DialogFooter>
        <Button type="button" variant="tertiary" onClick={onDone}>
          {tActions("cancel")}
        </Button>
        <Button type="submit" aria-disabled={busy || undefined}>
          {busy ? <Spinner size="sm" /> : null}
          {server ? t("save") : t("submit")}
        </Button>
      </DialogFooter>
    </form>
  );
}

export function ServerDialog({
  open,
  onOpenChange,
  server,
  redirectUrl,
  onSubmit,
}: ServerDialogProps) {
  const t = useTranslations("connections.servers.form");
  return (
    <Dialog open={open} onOpenChange={onOpenChange}>
      <DialogContent>
        <DialogHeader>
          <DialogTitle className="pe-8 [overflow-wrap:anywhere]">
            {server ? t("editTitle", { name: server.name }) : t("addTitle")}
          </DialogTitle>
        </DialogHeader>
        {/* Mounted while open: every opening starts from what is saved. */}
        <ServerForm
          server={server}
          redirectUrl={redirectUrl}
          onSubmit={onSubmit}
          onDone={() => onOpenChange(false)}
        />
      </DialogContent>
    </Dialog>
  );
}
