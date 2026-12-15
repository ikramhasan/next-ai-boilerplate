"use client";

import { cn } from "cn";
import {
  CloudOffIcon,
  PlugIcon,
  RotateCwIcon,
  SearchIcon,
  SearchXIcon,
  XIcon,
} from "lucide-react";
import { useLocale, useTranslations } from "next-intl";
import { useEffect, useRef, useState } from "react";
import { Alert, AlertDescription, AlertTitle } from "@/components/ui/alert";
import { Button, buttonVariants } from "@/components/ui/button";
import {
  Empty,
  EmptyContent,
  EmptyDescription,
  EmptyHeader,
  EmptyMedia,
  EmptyTitle,
} from "@/components/ui/empty";
import {
  InputGroup,
  InputGroupAddon,
  InputGroupButton,
  InputGroupInput,
} from "@/components/ui/input-group";
import { Spinner } from "@/components/ui/spinner";
import { useEarlyInput } from "@/hooks/use-early-input";
import { intlLocale } from "@/i18n/config";
import { type AppHref, Link } from "@/i18n/navigation";
import {
  CONNECTIONS_PAGE_SIZE,
  type ConnectionsListState,
} from "@/lib/connections/filters";
import type { ConnectNotice } from "@/lib/connections/requests";
import { ConnectionCard, type ConnectionCardItem } from "./connection-card";
import { ConnectionsPagination } from "./connections-pagination";

/*
 * The catalogue below the page title: search, the All / Connected switch,
 * the result count, the grid of cards and the pages. Presentational: the
 * list, the URL builder and the actions come in as props (the container
 * wires them to the router and the server; stories to fixtures).
 *
 * While the next list loads (`pending`) the current cards stay, dimmed,
 * so the grid never empties and nothing jumps.
 */

const SEARCH_DEBOUNCE_MS = 300;

export interface ConnectionsList {
  items: ConnectionCardItem[];
  total: number;
  page: number;
  pageCount: number;
}

export interface ConnectionsCatalogueProps {
  state: ConnectionsListState;
  /** Null when the catalogue could not be loaded (`error`). */
  list: ConnectionsList | null;
  pending?: boolean;
  /** A connect form that came back (`?notice=`), with the app's name. */
  notice?: { kind: ConnectNotice; name: string | null } | null;
  hrefFor: (state: ConnectionsListState) => AppHref;
  onNavigate: (
    state: ConnectionsListState,
    options?: { replace?: boolean },
  ) => void;
  onRetry: () => void;
  onDisconnect: (item: ConnectionCardItem) => Promise<boolean>;
}

export function ConnectionsCatalogue({
  state,
  list,
  pending = false,
  notice = null,
  hrefFor,
  onNavigate,
  onRetry,
  onDisconnect,
}: ConnectionsCatalogueProps) {
  const t = useTranslations("connections.catalogue");
  const top = useRef<HTMLDivElement>(null);
  const returnTo = hrefFor(state);

  function goToPage(page: number) {
    onNavigate({ ...state, page });
    // Paging from the foot of the grid starts the next page at its top.
    const element = top.current;
    if (element && element.getBoundingClientRect().top < 0) {
      element.scrollIntoView({ block: "start" });
    }
  }

  return (
    <div ref={top} className="flex scroll-mt-16 flex-col gap-4">
      {notice ? (
        <NoticeBanner
          notice={notice}
          onDismiss={() => onNavigate(state, { replace: true })}
        />
      ) : null}
      <div className="flex flex-col gap-3 sm:flex-row sm:items-center sm:justify-between">
        <CatalogueSearch state={state} onNavigate={onNavigate} />
        <FilterSwitch state={state} hrefFor={hrefFor} onNavigate={onNavigate} />
      </div>
      {list === null ? (
        <CatalogueError onRetry={onRetry} pending={pending} />
      ) : (
        <div
          aria-busy={pending || undefined}
          data-pending={pending || undefined}
          className="flex flex-col gap-4 transition-opacity duration-200 ease-out data-pending:opacity-60 motion-reduce:transition-none"
        >
          <ResultCount state={state} list={list} pending={pending} />
          {list.items.length === 0 ? (
            <CatalogueEmpty
              state={state}
              hrefFor={hrefFor}
              onNavigate={onNavigate}
            />
          ) : (
            <ul
              aria-label={t("listLabel")}
              className="grid grid-cols-1 gap-3 sm:grid-cols-2 lg:grid-cols-3 2xl:grid-cols-4"
            >
              {list.items.map((item) => (
                <ConnectionCard
                  key={item.slug}
                  item={item}
                  returnTo={returnTo}
                  onDisconnect={onDisconnect}
                />
              ))}
            </ul>
          )}
          {list.pageCount > 1 ? (
            <ConnectionsPagination
              page={list.page}
              pageCount={list.pageCount}
              hrefFor={(page) => hrefFor({ ...state, page })}
              onPage={goToPage}
            />
          ) : null}
        </div>
      )}
    </div>
  );
}

function ResultCount({
  state,
  list,
  pending,
}: {
  state: ConnectionsListState;
  list: ConnectionsList;
  pending: boolean;
}) {
  const t = useTranslations("connections.catalogue");
  const numberFormat = new Intl.NumberFormat(intlLocale(useLocale()));
  const first = (list.page - 1) * CONNECTIONS_PAGE_SIZE + 1;
  const last = first + list.items.length - 1;
  const values = {
    count: list.total,
    total: numberFormat.format(list.total),
    first: numberFormat.format(first),
    last: numberFormat.format(last),
  };
  const connected = state.filter === "connected";
  let text = connected ? t("count.connected", values) : t("count.all", values);
  if (list.total > 0 && list.pageCount > 1) {
    text = connected
      ? t("count.connectedRange", values)
      : t("count.allRange", values);
  }
  return (
    <p
      aria-live="polite"
      className="flex h-5 items-center gap-2 text-muted-foreground text-sm tabular-nums"
    >
      <span>{text}</span>
      {pending ? <Spinner size="sm" aria-label={t("loading")} /> : null}
    </p>
  );
}

/** Debounced search; Escape clears; follows the URL on Back/Forward. */
function CatalogueSearch({
  state,
  onNavigate,
}: {
  state: ConnectionsListState;
  onNavigate: ConnectionsCatalogueProps["onNavigate"];
}) {
  const t = useTranslations("connections.catalogue");
  const [value, setValue] = useState(state.q);
  const [shown, setShown] = useState(state.q);
  if (shown !== state.q) {
    setShown(state.q);
    setValue(state.q);
  }
  const input = useRef<HTMLInputElement>(null);
  useEarlyInput(input, value, setValue);
  const latest = useRef({ state, onNavigate });
  useEffect(() => {
    latest.current = { state, onNavigate };
  });
  useEffect(() => {
    const next = value.replace(/\s+/g, " ").trim();
    if (next === latest.current.state.q) {
      return;
    }
    const timer = setTimeout(() => {
      const current = latest.current;
      // One history entry per search, not per keystroke.
      current.onNavigate(
        { ...current.state, q: next, page: 1 },
        { replace: current.state.q !== "" && next !== "" },
      );
    }, SEARCH_DEBOUNCE_MS);
    return () => clearTimeout(timer);
  }, [value]);
  return (
    <InputGroup className="w-full sm:max-w-80">
      <InputGroupAddon>
        <SearchIcon aria-hidden />
      </InputGroupAddon>
      <InputGroupInput
        ref={input}
        type="search"
        inputMode="search"
        enterKeyHint="search"
        aria-label={t("searchLabel")}
        placeholder={t("searchPlaceholder")}
        autoComplete="off"
        spellCheck={false}
        maxLength={100}
        value={value}
        onChange={(event) => setValue(event.target.value)}
        onKeyDown={(event) => {
          if (event.key === "Escape" && value !== "") {
            event.preventDefault();
            setValue("");
          }
        }}
        className="text-base sm:text-sm [&::-webkit-search-cancel-button]:hidden"
      />
      {value ? (
        <InputGroupAddon align="inline-end">
          <InputGroupButton
            size="icon-xs"
            aria-label={t("clearSearch")}
            onClick={() => setValue("")}
          >
            <XIcon />
          </InputGroupButton>
        </InputGroupAddon>
      ) : null}
    </InputGroup>
  );
}

const FILTERS = ["all", "connected"] as const;

/** Real links (they work without JavaScript), navigated in a transition. */
function FilterSwitch({
  state,
  hrefFor,
  onNavigate,
}: {
  state: ConnectionsListState;
  hrefFor: ConnectionsCatalogueProps["hrefFor"];
  onNavigate: ConnectionsCatalogueProps["onNavigate"];
}) {
  const t = useTranslations("connections.catalogue");
  return (
    <nav aria-label={t("filterLabel")}>
      <ul className="flex gap-1 rounded-2xl bg-surface-secondary p-1 sm:w-fit">
        {FILTERS.map((filter) => {
          const active = state.filter === filter;
          const next = { ...state, filter, page: 1 };
          return (
            <li key={filter} className="flex-1 sm:flex-none">
              <Link
                href={hrefFor(next)}
                scroll={false}
                aria-current={active ? "page" : undefined}
                onNavigate={(event) => {
                  event.preventDefault();
                  if (!active) {
                    onNavigate(next);
                  }
                }}
                className={cn(
                  "flex h-9 items-center justify-center whitespace-nowrap rounded-xl px-4 font-medium text-sm outline-none transition-[background-color,color,box-shadow] duration-150 focus-visible:focus-ring md:h-8",
                  active
                    ? "bg-surface text-foreground shadow-surface"
                    : "text-muted-foreground hover:text-foreground",
                )}
              >
                {t(`filters.${filter}`)}
              </Link>
            </li>
          );
        })}
      </ul>
    </nav>
  );
}

function CatalogueEmpty({
  state,
  hrefFor,
  onNavigate,
}: {
  state: ConnectionsListState;
  hrefFor: ConnectionsCatalogueProps["hrefFor"];
  onNavigate: ConnectionsCatalogueProps["onNavigate"];
}) {
  const t = useTranslations("connections.catalogue");
  if (state.q) {
    const cleared = { ...state, q: "", page: 1 };
    return (
      <Empty className="rounded-3xl bg-surface-secondary" size="lg">
        <EmptyHeader>
          <EmptyMedia variant="icon">
            <SearchXIcon />
          </EmptyMedia>
          <EmptyTitle className="max-w-full text-balance [overflow-wrap:anywhere]">
            {state.filter === "connected"
              ? t("noMatch.connected", { query: state.q })
              : t("noMatch.all", { query: state.q })}
          </EmptyTitle>
          <EmptyDescription className="text-pretty">
            {t("noMatch.description")}
          </EmptyDescription>
        </EmptyHeader>
        <EmptyContent>
          <Link
            href={hrefFor(cleared)}
            scroll={false}
            onNavigate={(event) => {
              event.preventDefault();
              onNavigate(cleared);
            }}
            className={buttonVariants({ variant: "tertiary" })}
          >
            {t("clearSearch")}
          </Link>
        </EmptyContent>
      </Empty>
    );
  }
  const all = { ...state, filter: "all" as const, page: 1 };
  return (
    <Empty className="rounded-3xl bg-surface-secondary" size="lg">
      <EmptyHeader>
        <EmptyMedia variant="icon">
          <PlugIcon />
        </EmptyMedia>
        <EmptyTitle>{t("empty.title")}</EmptyTitle>
        <EmptyDescription className="max-w-sm text-pretty">
          {t("empty.description")}
        </EmptyDescription>
      </EmptyHeader>
      <EmptyContent>
        <Link
          href={hrefFor(all)}
          scroll={false}
          onNavigate={(event) => {
            event.preventDefault();
            onNavigate(all);
          }}
          className={buttonVariants({ variant: "tertiary" })}
        >
          {t("empty.browse")}
        </Link>
      </EmptyContent>
    </Empty>
  );
}

function CatalogueError({
  onRetry,
  pending,
}: {
  onRetry: () => void;
  pending: boolean;
}) {
  const t = useTranslations("connections.catalogue.error");
  return (
    <Empty className="rounded-3xl bg-surface-secondary" size="lg">
      <EmptyHeader>
        <EmptyMedia variant="icon">
          <CloudOffIcon />
        </EmptyMedia>
        <EmptyTitle>{t("title")}</EmptyTitle>
        <EmptyDescription className="max-w-sm text-pretty">
          {t("description")}
        </EmptyDescription>
      </EmptyHeader>
      <EmptyContent>
        <Button
          variant="tertiary"
          onClick={onRetry}
          aria-disabled={pending || undefined}
        >
          {pending ? <Spinner size="sm" /> : <RotateCwIcon aria-hidden />}
          {t("retry")}
        </Button>
      </EmptyContent>
    </Empty>
  );
}

function NoticeBanner({
  notice,
  onDismiss,
}: {
  notice: { kind: ConnectNotice; name: string | null };
  onDismiss: () => void;
}) {
  const t = useTranslations("connections.catalogue.notice");
  const { name } = notice;
  const notConnectable = notice.kind === "not-connectable";
  let title: string;
  if (notConnectable) {
    title = name ? t("notConnectable", { name }) : t("notConnectableUnnamed");
  } else {
    title = name ? t("unavailable", { name }) : t("unavailableUnnamed");
  }
  return (
    <Alert variant="warning" role="status" className="pe-12">
      <AlertTitle className="[overflow-wrap:anywhere]">{title}</AlertTitle>
      <AlertDescription className="text-pretty">
        {notConnectable
          ? t("notConnectableDescription")
          : t("unavailableDescription")}
      </AlertDescription>
      <Button
        variant="ghost"
        size="icon-sm"
        aria-label={t("dismiss")}
        onClick={onDismiss}
        className="absolute end-2 top-2"
      >
        <XIcon />
      </Button>
    </Alert>
  );
}
