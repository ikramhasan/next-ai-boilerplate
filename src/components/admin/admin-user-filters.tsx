"use client";

import { cn } from "cn";
import { ListFilterIcon, SearchIcon, XIcon } from "lucide-react";
import { cloneElement, useEffect, useId, useRef, useState } from "react";
import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import {
  InputGroup,
  InputGroupAddon,
  InputGroupButton,
  InputGroupInput,
} from "@/components/ui/input-group";
import {
  Sheet,
  SheetBody,
  SheetContent,
  SheetDescription,
  SheetFooter,
  SheetHeader,
  SheetTitle,
} from "@/components/ui/sheet";
import { Spinner } from "@/components/ui/spinner";
import { Switch } from "@/components/ui/switch";
import { ToggleGroup, ToggleGroupItem } from "@/components/ui/toggle-group";
import { formatCount } from "@/components/usage/usage-format";
import { useIsMobile } from "@/hooks/use-mobile";
import type { AdminUserFilters, SpendPeriod } from "@/lib/admin/filters";
import { formatCost } from "@/lib/ai/pricing/format";
import { formatDayParam } from "./admin-format";

/*
 * The users list's filters: a debounced search, the spend period, and a
 * sheet with everything else (status, role, two-step, joined and active
 * ranges, spend bounds, custom cap). Every change applies at once (the
 * list behind the sheet updates); active filters show as removable chips
 * with "Clear all". Controlled: `onChange` gets the next filters with the
 * page reset to 1.
 */

type Change = (next: AdminUserFilters, options?: { replace?: boolean }) => void;

export const SPEND_PERIOD_LABELS: Record<SpendPeriod, string> = {
  today: "Today",
  "7d": "7 days",
  "30d": "30 days",
  all: "All time",
};

const SHORT_PERIOD_LABELS: Record<SpendPeriod, string> = {
  today: "Today",
  "7d": "7d",
  "30d": "30d",
  all: "All",
};

const SEARCH_DEBOUNCE_MS = 300;

function reset(filters: AdminUserFilters): AdminUserFilters {
  return { ...filters, page: 1 };
}

/** Filters (not search, period, sort or paging) currently narrowing the list. */
export function activeFilterCount(filters: AdminUserFilters): number {
  return [
    filters.status,
    filters.role,
    filters.twoFactor,
    filters.joinedFrom ?? filters.joinedTo,
    filters.activeFrom ?? filters.activeTo,
    filters.neverActive,
    filters.spendMin ?? filters.spendMax,
    filters.customLimit,
  ].filter((value) => value !== undefined).length;
}

/** The filters with nothing narrowing the list (sort and size kept). */
export function clearedFilters(filters: AdminUserFilters): AdminUserFilters {
  return {
    period: filters.period,
    sort: filters.sort,
    dir: filters.dir,
    page: 1,
    pageSize: filters.pageSize,
  };
}

export function AdminUserSearch({
  filters,
  onChange,
  className,
}: {
  filters: AdminUserFilters;
  onChange: Change;
  className?: string;
}) {
  const [value, setValue] = useState(filters.q ?? "");
  // Back/forward or a cleared chip changes the URL's search: follow it.
  const [shown, setShown] = useState(filters.q);
  if (shown !== filters.q) {
    setShown(filters.q);
    setValue(filters.q ?? "");
  }
  const latest = useRef({ filters, onChange });
  useEffect(() => {
    latest.current = { filters, onChange };
  });
  useEffect(() => {
    const next = value.trim() === "" ? undefined : value.trim();
    if (next === latest.current.filters.q) {
      return;
    }
    const timer = setTimeout(() => {
      const current = latest.current;
      current.onChange(reset({ ...current.filters, q: next }), {
        replace: current.filters.q !== undefined && next !== undefined,
      });
    }, SEARCH_DEBOUNCE_MS);
    return () => clearTimeout(timer);
  }, [value]);
  return (
    <InputGroup className={cn("w-full sm:w-72", className)}>
      <InputGroupAddon>
        <SearchIcon aria-hidden />
      </InputGroupAddon>
      <InputGroupInput
        type="search"
        inputMode="search"
        enterKeyHint="search"
        aria-label="Search by name or email"
        placeholder="Search name or email"
        autoComplete="off"
        spellCheck={false}
        maxLength={200}
        value={value}
        onChange={(event) => setValue(event.target.value)}
        onKeyDown={(event) => {
          if (event.key === "Escape" && value !== "") {
            event.preventDefault();
            setValue("");
          }
        }}
        className="[&::-webkit-search-cancel-button]:hidden"
      />
      {value ? (
        <InputGroupAddon align="inline-end">
          <InputGroupButton
            size="icon-xs"
            aria-label="Clear search"
            onClick={() => setValue("")}
          >
            <XIcon />
          </InputGroupButton>
        </InputGroupAddon>
      ) : null}
    </InputGroup>
  );
}

export function AdminPeriodToggle({
  filters,
  onChange,
}: {
  filters: AdminUserFilters;
  onChange: Change;
}) {
  return (
    <ToggleGroup
      aria-label="Usage period"
      size="sm"
      value={[filters.period]}
      onValueChange={(values: unknown[]) => {
        const next = (Object.keys(SPEND_PERIOD_LABELS) as SpendPeriod[]).find(
          (period) => values.includes(period),
        );
        if (next && next !== filters.period) {
          onChange(reset({ ...filters, period: next }));
        }
      }}
      className="rounded-3xl bg-default"
    >
      {(Object.keys(SPEND_PERIOD_LABELS) as SpendPeriod[]).map((period) => (
        <ToggleGroupItem
          key={period}
          value={period}
          aria-label={SPEND_PERIOD_LABELS[period]}
          className="px-2.5 sm:px-3"
        >
          <span className="sm:hidden">{SHORT_PERIOD_LABELS[period]}</span>
          <span className="max-sm:hidden">{SPEND_PERIOD_LABELS[period]}</span>
        </ToggleGroupItem>
      ))}
    </ToggleGroup>
  );
}

function usd(nano: number): string {
  return formatCost(nano).replace(/\.00$/, "");
}

function range(
  from: string | undefined,
  to: string | undefined,
): string | null {
  if (from && to) {
    return from === to
      ? `on ${formatDayParam(from)}`
      : `${formatDayParam(from)} – ${formatDayParam(to)}`;
  }
  if (from) {
    return `since ${formatDayParam(from)}`;
  }
  if (to) {
    return `until ${formatDayParam(to)}`;
  }
  return null;
}

interface Chip {
  key: string;
  label: string;
  clear: (filters: AdminUserFilters) => AdminUserFilters;
}

function spendLabel(min: number | undefined, max: number | undefined) {
  if (min !== undefined && max !== undefined) {
    return `${usd(min)}–${usd(max)}`;
  }
  return min !== undefined ? `≥ ${usd(min)}` : `≤ ${usd(max ?? 0)}`;
}

const STATUS_LABELS = {
  active: "Active",
  banned: "Banned",
  unverified: "Unverified",
} as const;

/** One builder per filter: its chip, or null when the filter is off. */
const CHIPS: ((filters: AdminUserFilters) => Chip | null)[] = [
  (f) =>
    f.q
      ? { key: "q", label: `“${f.q}”`, clear: (n) => ({ ...n, q: undefined }) }
      : null,
  (f) =>
    f.status
      ? {
          key: "status",
          label: STATUS_LABELS[f.status],
          clear: (n) => ({ ...n, status: undefined }),
        }
      : null,
  (f) =>
    f.role
      ? {
          key: "role",
          label: f.role === "admin" ? "Admins" : "Not admins",
          clear: (n) => ({ ...n, role: undefined }),
        }
      : null,
  (f) =>
    f.twoFactor
      ? {
          key: "twoFactor",
          label: `Two-step ${f.twoFactor}`,
          clear: (n) => ({ ...n, twoFactor: undefined }),
        }
      : null,
  (f) => {
    const joined = range(f.joinedFrom, f.joinedTo);
    return joined
      ? {
          key: "joined",
          label: `Joined ${joined}`,
          clear: (n) => ({ ...n, joinedFrom: undefined, joinedTo: undefined }),
        }
      : null;
  },
  (f) => {
    const active = range(f.activeFrom, f.activeTo);
    return active
      ? {
          key: "active",
          label: `Last active ${active}`,
          clear: (n) => ({ ...n, activeFrom: undefined, activeTo: undefined }),
        }
      : null;
  },
  (f) =>
    f.neverActive
      ? {
          key: "neverActive",
          label: "Never active",
          clear: (n) => ({ ...n, neverActive: undefined }),
        }
      : null,
  (f) =>
    f.spendMin !== undefined || f.spendMax !== undefined
      ? {
          key: "spend",
          label: `Spend ${spendLabel(f.spendMin, f.spendMax)}, ${SPEND_PERIOD_LABELS[f.period].toLowerCase()}`,
          clear: (n) => ({ ...n, spendMin: undefined, spendMax: undefined }),
        }
      : null,
  (f) =>
    f.customLimit
      ? {
          key: "customLimit",
          label: "Custom cap",
          clear: (n) => ({ ...n, customLimit: undefined }),
        }
      : null,
];

function filterChips(filters: AdminUserFilters): Chip[] {
  return CHIPS.map((build) => build(filters)).filter(
    (chip): chip is Chip => chip !== null,
  );
}

export function AdminUserFilterChips({
  filters,
  onChange,
}: {
  filters: AdminUserFilters;
  onChange: Change;
}) {
  const chips = filterChips(filters);
  if (chips.length === 0) {
    return null;
  }
  return (
    <ul
      aria-label="Active filters"
      className="flex flex-wrap items-center gap-1.5"
    >
      {chips.map((chip) => (
        <li key={chip.key}>
          <Badge
            variant="secondary"
            size="lg"
            className="h-8 max-w-[min(20rem,80vw)] gap-1 py-0 pe-1 font-normal"
          >
            <span className="truncate" title={chip.label}>
              {chip.label}
            </span>
            <button
              type="button"
              aria-label={`Remove filter: ${chip.label}`}
              onClick={() => onChange(reset(chip.clear(filters)))}
              className="relative flex size-6 shrink-0 items-center justify-center rounded-full text-muted-foreground outline-none transition-colors duration-150 after:absolute after:-inset-1.5 hover:bg-default-hover hover:text-foreground focus-visible:focus-ring"
            >
              <XIcon aria-hidden className="size-3.5" />
            </button>
          </Badge>
        </li>
      ))}
      {chips.length > 1 ? (
        <li>
          <Button
            variant="ghost"
            size="sm"
            onClick={() => onChange(clearedFilters(filters))}
            className="text-muted-foreground"
          >
            Clear all
          </Button>
        </li>
      ) : null}
    </ul>
  );
}

function Segmented<T extends string>({
  label,
  value,
  options,
  onValue,
}: {
  label: string;
  value: T | undefined;
  options: { value: T | "any"; label: string }[];
  onValue: (value: T | undefined) => void;
}) {
  const id = useId();
  return (
    <div className="flex flex-col gap-2">
      <span id={id} className="font-medium text-sm">
        {label}
      </span>
      <ToggleGroup
        aria-labelledby={id}
        size="sm"
        value={[value ?? "any"]}
        onValueChange={(values: unknown[]) => {
          const next = options.find((option) => values.includes(option.value));
          if (next) {
            onValue(next.value === "any" ? undefined : (next.value as T));
          }
        }}
        className="w-full rounded-3xl bg-default *:flex-1"
      >
        {options.map((option) => (
          <ToggleGroupItem
            key={option.value}
            value={option.value}
            className="px-2"
          >
            {option.label}
          </ToggleGroupItem>
        ))}
      </ToggleGroup>
    </div>
  );
}

function DayRange({
  label,
  from,
  to,
  onRange,
  disabled,
}: {
  label: string;
  from: string | undefined;
  to: string | undefined;
  onRange: (from: string | undefined, to: string | undefined) => void;
  disabled?: boolean;
}) {
  const id = useId();
  const day = (value: string) =>
    /^\d{4}-\d{2}-\d{2}$/.test(value) ? value : undefined;
  return (
    <fieldset className="flex flex-col gap-2" disabled={disabled}>
      <legend className="mb-2 font-medium text-sm">{label}</legend>
      <div className="grid grid-cols-2 gap-2">
        <label htmlFor={`${id}-from`} className="flex flex-col gap-1">
          <span className="text-muted-foreground text-xs">From</span>
          <Input
            id={`${id}-from`}
            type="date"
            value={from ?? ""}
            max={to}
            onChange={(event) => onRange(day(event.target.value), to)}
            className="h-9 tabular-nums"
          />
        </label>
        <label htmlFor={`${id}-to`} className="flex flex-col gap-1">
          <span className="text-muted-foreground text-xs">To</span>
          <Input
            id={`${id}-to`}
            type="date"
            value={to ?? ""}
            min={from}
            onChange={(event) => onRange(from, day(event.target.value))}
            className="h-9 tabular-nums"
          />
        </label>
      </div>
    </fieldset>
  );
}

const USD_PATTERN = /^\d{1,6}(\.\d{1,9})?$/;

function toNano(value: string): number | undefined | null {
  const trimmed = value.trim().replace(/^\$/, "");
  if (trimmed === "") {
    return undefined;
  }
  if (!USD_PATTERN.test(trimmed)) {
    return null;
  }
  const [whole = "0", fraction = ""] = trimmed.split(".");
  return Number(whole) * 1e9 + Number(fraction.padEnd(9, "0"));
}

function fromNano(nano: number | undefined): string {
  if (nano === undefined) {
    return "";
  }
  const whole = Math.floor(nano / 1e9);
  const fraction = String(nano % 1e9)
    .padStart(9, "0")
    .replace(/0+$/, "");
  return fraction ? `${whole}.${fraction}` : String(whole);
}

function MoneyInput({
  label,
  value,
  onValue,
}: {
  label: string;
  value: number | undefined;
  onValue: (value: number | undefined) => void;
}) {
  const id = useId();
  const [text, setText] = useState(fromNano(value));
  const [shown, setShown] = useState(value);
  if (shown !== value) {
    setShown(value);
    setText(fromNano(value));
  }
  const parsed = toNano(text);
  const commit = () => {
    if (parsed !== null && parsed !== value) {
      onValue(parsed);
    }
  };
  return (
    <label htmlFor={id} className="flex flex-col gap-1">
      <span className="text-muted-foreground text-xs">{label}</span>
      <InputGroup aria-invalid={parsed === null || undefined}>
        <InputGroupAddon>$</InputGroupAddon>
        <InputGroupInput
          id={id}
          inputMode="decimal"
          placeholder="0"
          value={text}
          aria-invalid={parsed === null || undefined}
          onChange={(event) => setText(event.target.value)}
          onBlur={commit}
          onKeyDown={(event) => {
            if (event.key === "Enter") {
              event.preventDefault();
              commit();
            }
          }}
          className="tabular-nums"
        />
      </InputGroup>
    </label>
  );
}

/** A switch with its label and hint (`aria-labelledby`, not a `<label>`). */
function SwitchRow({
  label,
  description,
  children,
}: {
  label: string;
  description: string;
  children: React.ReactElement<{
    "aria-labelledby"?: string;
    "aria-describedby"?: string;
  }>;
}) {
  const id = useId();
  return (
    <div className="flex items-center justify-between gap-3 text-sm">
      <span className="flex flex-col">
        <span id={`${id}-label`}>{label}</span>
        <span id={`${id}-hint`} className="text-muted-foreground text-xs">
          {description}
        </span>
      </span>
      {cloneElement(children, {
        "aria-labelledby": `${id}-label`,
        "aria-describedby": `${id}-hint`,
      })}
    </div>
  );
}

export function AdminUserFilterSheet({
  filters,
  onChange,
  total,
  pending,
}: {
  filters: AdminUserFilters;
  onChange: Change;
  total: number;
  pending: boolean;
}) {
  const [open, setOpen] = useState(false);
  const isMobile = useIsMobile();
  const count = activeFilterCount(filters);
  const set = (patch: Partial<AdminUserFilters>) =>
    onChange(reset({ ...filters, ...patch }));
  const periodLabel = SPEND_PERIOD_LABELS[filters.period].toLowerCase();
  return (
    <>
      <Button
        variant="tertiary"
        onClick={() => setOpen(true)}
        aria-haspopup="dialog"
        className="tabular-nums"
      >
        <ListFilterIcon aria-hidden />
        Filters
        {count > 0 ? (
          <span className="flex h-5 min-w-5 items-center justify-center rounded-full bg-primary px-1 text-primary-foreground text-xs">
            {count}
            <span className="sr-only"> active</span>
          </span>
        ) : null}
      </Button>
      <Sheet open={open} onOpenChange={setOpen}>
        <SheetContent
          side={isMobile ? "bottom" : "right"}
          className="gap-0 p-0 data-[side=right]:sm:[--sheet-width:26rem]"
        >
          <SheetHeader className="px-6 pt-6 pb-4">
            <SheetTitle>Filter users</SheetTitle>
            <SheetDescription>Changes apply as you make them.</SheetDescription>
          </SheetHeader>
          <SheetBody className="flex flex-col gap-6 px-6 pb-6 text-foreground">
            <Segmented
              label="Status"
              value={filters.status}
              options={[
                { value: "any", label: "Any" },
                { value: "active", label: "Active" },
                { value: "banned", label: "Banned" },
                { value: "unverified", label: "Unverified" },
              ]}
              onValue={(status) => set({ status })}
            />
            <Segmented
              label="Role"
              value={filters.role}
              options={[
                { value: "any", label: "Any" },
                { value: "admin", label: "Admin" },
                { value: "user", label: "User" },
              ]}
              onValue={(role) => set({ role })}
            />
            <Segmented
              label="Two-step verification"
              value={filters.twoFactor}
              options={[
                { value: "any", label: "Any" },
                { value: "on", label: "On" },
                { value: "off", label: "Off" },
              ]}
              onValue={(twoFactor) => set({ twoFactor })}
            />
            <DayRange
              label="Joined (UTC days)"
              from={filters.joinedFrom}
              to={filters.joinedTo}
              onRange={(joinedFrom, joinedTo) => set({ joinedFrom, joinedTo })}
            />
            <div className="flex flex-col gap-3">
              <DayRange
                label="Last active (UTC days)"
                from={filters.activeFrom}
                to={filters.activeTo}
                disabled={filters.neverActive}
                onRange={(activeFrom, activeTo) =>
                  set({ activeFrom, activeTo, neverActive: undefined })
                }
              />
              <SwitchRow
                label="Never active"
                description="Signed up but never started a chat turn"
              >
                <Switch
                  checked={filters.neverActive === true}
                  onCheckedChange={(checked) =>
                    set({
                      neverActive: checked ? true : undefined,
                      activeFrom: undefined,
                      activeTo: undefined,
                    })
                  }
                />
              </SwitchRow>
            </div>
            <fieldset className="flex flex-col gap-2">
              <legend className="mb-2 font-medium text-sm">
                Spend, {periodLabel}
              </legend>
              <div className="grid grid-cols-2 gap-2">
                <MoneyInput
                  label="At least"
                  value={filters.spendMin}
                  onValue={(spendMin) => set({ spendMin })}
                />
                <MoneyInput
                  label="At most"
                  value={filters.spendMax}
                  onValue={(spendMax) => set({ spendMax })}
                />
              </div>
              <p className="text-muted-foreground text-xs">
                Over the period picked above the table.
              </p>
            </fieldset>
            <SwitchRow
              label="Has a custom daily cap"
              description="An admin set their own spend limit"
            >
              <Switch
                checked={filters.customLimit === true}
                onCheckedChange={(checked) =>
                  set({ customLimit: checked ? true : undefined })
                }
              />
            </SwitchRow>
          </SheetBody>
          <SheetFooter className="flex-row items-center justify-between gap-3 border-separator border-t px-6 py-4 pb-[max(1rem,env(safe-area-inset-bottom))]">
            <span
              className="flex items-center gap-2 text-muted-foreground text-sm tabular-nums"
              aria-live="polite"
            >
              {pending ? <Spinner size="sm" /> : null}
              {formatCount(total)} {total === 1 ? "user" : "users"}
            </span>
            <span className="flex gap-2">
              <Button
                variant="ghost"
                disabled={count === 0}
                onClick={() =>
                  onChange({ ...clearedFilters(filters), q: filters.q })
                }
              >
                Reset
              </Button>
              <Button onClick={() => setOpen(false)}>Done</Button>
            </span>
          </SheetFooter>
        </SheetContent>
      </Sheet>
    </>
  );
}
