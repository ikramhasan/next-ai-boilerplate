"use client";

import { cn } from "cn";
import { ListFilterIcon, SearchIcon, XIcon } from "lucide-react";
import { useTranslations } from "next-intl";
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
import { useEarlyInput } from "@/hooks/use-early-input";
import { useIsMobile } from "@/hooks/use-mobile";
import { intlLocale } from "@/i18n/config";
import type { AdminUserFilters, SpendPeriod } from "@/lib/admin/filters";
import { NANO_USD_PER_USD } from "@/lib/ai/pricing/format";
import { toAsciiDigits } from "./admin-format";
import { type AdminFormat, useAdminFormat } from "./use-admin-format";

/*
 * The users list's filters: a debounced search, the spend period, and a
 * sheet with everything else (status, role, two-step, joined and active
 * ranges, spend bounds, custom cap). Every change applies at once (the
 * list behind the sheet updates); active filters show as removable chips
 * with "Clear all". Controlled: `onChange` gets the next filters with the
 * page reset to 1.
 */

type Change = (next: AdminUserFilters, options?: { replace?: boolean }) => void;

/**
 * Each spend period's key in `admin.filters.periods` (long label),
 * `periodsShort` (the toggle on phones) and `periodsLower` (mid-sentence).
 */
export const SPEND_PERIOD_KEYS = {
  today: "today",
  "7d": "week",
  "30d": "month",
  all: "all",
} as const satisfies Record<SpendPeriod, string>;

const SPEND_PERIODS = Object.keys(SPEND_PERIOD_KEYS) as SpendPeriod[];

type FiltersT = ReturnType<typeof useTranslations<"admin.filters">>;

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

/** A list's filters with a name-or-email search (users, feedback). */
interface Searchable {
  q?: string;
  page: number;
}

export function AdminUserSearch<F extends Searchable>({
  filters,
  onChange,
  className,
  label,
  placeholder,
}: {
  filters: F;
  onChange: (next: F, options?: { replace?: boolean }) => void;
  className?: string;
  /** Other wording, for a list that is not of people (default: name or email). */
  label?: string;
  placeholder?: string;
}) {
  const t = useTranslations("admin.filters.search");
  const [value, setValue] = useState(filters.q ?? "");
  // Back/forward or a cleared chip changes the URL's search: follow it.
  const [shown, setShown] = useState(filters.q);
  if (shown !== filters.q) {
    setShown(filters.q);
    setValue(filters.q ?? "");
  }
  const input = useRef<HTMLInputElement>(null);
  useEarlyInput(input, value, setValue);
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
      current.onChange(
        { ...current.filters, q: next, page: 1 },
        {
          replace: current.filters.q !== undefined && next !== undefined,
        },
      );
    }, SEARCH_DEBOUNCE_MS);
    return () => clearTimeout(timer);
  }, [value]);
  return (
    <InputGroup className={cn("w-full sm:w-72", className)}>
      <InputGroupAddon>
        <SearchIcon aria-hidden />
      </InputGroupAddon>
      <InputGroupInput
        ref={input}
        type="search"
        inputMode="search"
        enterKeyHint="search"
        aria-label={label ?? t("label")}
        placeholder={placeholder ?? t("placeholder")}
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
            aria-label={t("clear")}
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
  const t = useTranslations("admin.filters");
  return (
    <ToggleGroup
      aria-label={t("periodToggle")}
      size="sm"
      value={[filters.period]}
      onValueChange={(values: unknown[]) => {
        const next = SPEND_PERIODS.find((period) => values.includes(period));
        if (next && next !== filters.period) {
          onChange(reset({ ...filters, period: next }));
        }
      }}
      className="rounded-3xl bg-default"
    >
      {SPEND_PERIODS.map((period) => (
        <ToggleGroupItem
          key={period}
          value={period}
          aria-label={t(`periods.${SPEND_PERIOD_KEYS[period]}`)}
          className="px-2.5 sm:px-3"
        >
          <span className="sm:hidden">
            {t(`periodsShort.${SPEND_PERIOD_KEYS[period]}`)}
          </span>
          <span className="max-sm:hidden">
            {t(`periods.${SPEND_PERIOD_KEYS[period]}`)}
          </span>
        </ToggleGroupItem>
      ))}
    </ToggleGroup>
  );
}

/** Dollars without cents when there are none: `$5`, `$2.50`. */
function usd(format: AdminFormat, nano: number): string {
  if (nano % NANO_USD_PER_USD === 0) {
    return new Intl.NumberFormat(intlLocale(format.locale), {
      style: "currency",
      currency: "USD",
      maximumFractionDigits: 0,
    }).format(nano / NANO_USD_PER_USD);
  }
  return format.cost(nano);
}

function range(
  t: FiltersT,
  format: AdminFormat,
  from: string | undefined,
  to: string | undefined,
): string | null {
  if (from && to) {
    return from === to
      ? t("range.on", { date: format.dayParam(from) })
      : t("range.between", {
          from: format.dayParam(from),
          to: format.dayParam(to),
        });
  }
  if (from) {
    return t("range.since", { date: format.dayParam(from) });
  }
  if (to) {
    return t("range.until", { date: format.dayParam(to) });
  }
  return null;
}

interface Chip {
  key: string;
  label: string;
  clear: (filters: AdminUserFilters) => AdminUserFilters;
}

function spendLabel(
  t: FiltersT,
  format: AdminFormat,
  min: number | undefined,
  max: number | undefined,
) {
  if (min !== undefined && max !== undefined) {
    return t("spend.between", {
      min: usd(format, min),
      max: usd(format, max),
    });
  }
  return min !== undefined
    ? t("spend.atLeast", { min: usd(format, min) })
    : t("spend.atMost", { max: usd(format, max ?? 0) });
}

/** One builder per filter: its chip, or null when the filter is off. */
const CHIPS: ((
  filters: AdminUserFilters,
  t: FiltersT,
  format: AdminFormat,
) => Chip | null)[] = [
  (f, t) =>
    f.q
      ? {
          key: "q",
          label: t("chips.query", { q: f.q }),
          clear: (n) => ({ ...n, q: undefined }),
        }
      : null,
  (f, t) =>
    f.status
      ? {
          key: "status",
          label: t(`status.${f.status}`),
          clear: (n) => ({ ...n, status: undefined }),
        }
      : null,
  (f, t) =>
    f.role
      ? {
          key: "role",
          label: f.role === "admin" ? t("chips.admins") : t("chips.notAdmins"),
          clear: (n) => ({ ...n, role: undefined }),
        }
      : null,
  (f, t) =>
    f.twoFactor
      ? {
          key: "twoFactor",
          label: t("chips.twoFactor", { state: f.twoFactor }),
          clear: (n) => ({ ...n, twoFactor: undefined }),
        }
      : null,
  (f, t, format) => {
    const joined = range(t, format, f.joinedFrom, f.joinedTo);
    return joined
      ? {
          key: "joined",
          label: t("chips.joined", { range: joined }),
          clear: (n) => ({ ...n, joinedFrom: undefined, joinedTo: undefined }),
        }
      : null;
  },
  (f, t, format) => {
    const active = range(t, format, f.activeFrom, f.activeTo);
    return active
      ? {
          key: "active",
          label: t("chips.lastActive", { range: active }),
          clear: (n) => ({ ...n, activeFrom: undefined, activeTo: undefined }),
        }
      : null;
  },
  (f, t) =>
    f.neverActive
      ? {
          key: "neverActive",
          label: t("chips.neverActive"),
          clear: (n) => ({ ...n, neverActive: undefined }),
        }
      : null,
  (f, t, format) =>
    f.spendMin !== undefined || f.spendMax !== undefined
      ? {
          key: "spend",
          label: t("chips.spend", {
            amount: spendLabel(t, format, f.spendMin, f.spendMax),
            period: t(`periodsLower.${SPEND_PERIOD_KEYS[f.period]}`),
          }),
          clear: (n) => ({ ...n, spendMin: undefined, spendMax: undefined }),
        }
      : null,
  (f, t) =>
    f.customLimit
      ? {
          key: "customLimit",
          label: t("chips.customCap"),
          clear: (n) => ({ ...n, customLimit: undefined }),
        }
      : null,
];

function filterChips(
  filters: AdminUserFilters,
  t: FiltersT,
  format: AdminFormat,
): Chip[] {
  return CHIPS.map((build) => build(filters, t, format)).filter(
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
  const t = useTranslations("admin.filters");
  const format = useAdminFormat();
  const chips = filterChips(filters, t, format);
  if (chips.length === 0) {
    return null;
  }
  return (
    <ul
      aria-label={t("chips.label")}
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
              aria-label={t("chips.remove", { label: chip.label })}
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
            {t("chips.clearAll")}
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
  const t = useTranslations("admin.filters.sheet");
  const id = useId();
  const day = (value: string) =>
    /^\d{4}-\d{2}-\d{2}$/.test(value) ? value : undefined;
  return (
    <fieldset className="flex flex-col gap-2" disabled={disabled}>
      <legend className="mb-2 font-medium text-sm">{label}</legend>
      <div className="grid grid-cols-2 gap-2">
        <label htmlFor={`${id}-from`} className="flex flex-col gap-1">
          <span className="text-muted-foreground text-xs">{t("from")}</span>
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
          <span className="text-muted-foreground text-xs">{t("to")}</span>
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
  const trimmed = toAsciiDigits(value).trim().replace(/^\$/, "");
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
  const t = useTranslations("admin.filters");
  const tCommon = useTranslations("common");
  const format = useAdminFormat();
  const [open, setOpen] = useState(false);
  const isMobile = useIsMobile();
  const count = activeFilterCount(filters);
  const set = (patch: Partial<AdminUserFilters>) =>
    onChange(reset({ ...filters, ...patch }));
  const periodLabel = t(`periodsLower.${SPEND_PERIOD_KEYS[filters.period]}`);
  return (
    <>
      <Button
        variant="tertiary"
        onClick={() => setOpen(true)}
        aria-haspopup="dialog"
        className="tabular-nums"
      >
        <ListFilterIcon aria-hidden />
        {t("sheet.button")}
        {count > 0 ? (
          <span className="flex h-5 min-w-5 items-center justify-center rounded-full bg-primary px-1 text-primary-foreground text-xs">
            {format.count(count)}
            <span className="sr-only"> {t("sheet.active")}</span>
          </span>
        ) : null}
      </Button>
      <Sheet open={open} onOpenChange={setOpen}>
        <SheetContent
          side={isMobile ? "bottom" : "right"}
          className="gap-0 p-0 data-[side=right]:sm:[--sheet-width:26rem]"
        >
          <SheetHeader className="px-6 pt-6 pb-4">
            <SheetTitle>{t("sheet.title")}</SheetTitle>
            <SheetDescription>{t("sheet.description")}</SheetDescription>
          </SheetHeader>
          <SheetBody className="flex flex-col gap-6 px-6 pb-6 text-foreground">
            <Segmented
              label={t("sheet.status")}
              value={filters.status}
              options={[
                { value: "any", label: t("sheet.any") },
                { value: "active", label: t("status.active") },
                { value: "banned", label: t("status.banned") },
                { value: "unverified", label: t("status.unverified") },
              ]}
              onValue={(status) => set({ status })}
            />
            <Segmented
              label={t("sheet.role")}
              value={filters.role}
              options={[
                { value: "any", label: t("sheet.any") },
                { value: "admin", label: t("sheet.admin") },
                { value: "user", label: t("sheet.user") },
              ]}
              onValue={(role) => set({ role })}
            />
            <Segmented
              label={t("sheet.twoFactor")}
              value={filters.twoFactor}
              options={[
                { value: "any", label: t("sheet.any") },
                { value: "on", label: t("sheet.on") },
                { value: "off", label: t("sheet.off") },
              ]}
              onValue={(twoFactor) => set({ twoFactor })}
            />
            <DayRange
              label={t("sheet.joined")}
              from={filters.joinedFrom}
              to={filters.joinedTo}
              onRange={(joinedFrom, joinedTo) => set({ joinedFrom, joinedTo })}
            />
            <div className="flex flex-col gap-3">
              <DayRange
                label={t("sheet.lastActive")}
                from={filters.activeFrom}
                to={filters.activeTo}
                disabled={filters.neverActive}
                onRange={(activeFrom, activeTo) =>
                  set({ activeFrom, activeTo, neverActive: undefined })
                }
              />
              <SwitchRow
                label={t("sheet.neverActive")}
                description={t("sheet.neverActiveHint")}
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
                {t("sheet.spend", { period: periodLabel })}
              </legend>
              <div className="grid grid-cols-2 gap-2">
                <MoneyInput
                  label={t("sheet.atLeast")}
                  value={filters.spendMin}
                  onValue={(spendMin) => set({ spendMin })}
                />
                <MoneyInput
                  label={t("sheet.atMost")}
                  value={filters.spendMax}
                  onValue={(spendMax) => set({ spendMax })}
                />
              </div>
              <p className="text-muted-foreground text-xs">
                {t("sheet.spendHint")}
              </p>
            </fieldset>
            <SwitchRow
              label={t("sheet.customCap")}
              description={t("sheet.customCapHint")}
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
              {t("sheet.total", { count: total })}
            </span>
            <span className="flex gap-2">
              <Button
                variant="ghost"
                disabled={count === 0}
                onClick={() =>
                  onChange({ ...clearedFilters(filters), q: filters.q })
                }
              >
                {t("sheet.reset")}
              </Button>
              <Button onClick={() => setOpen(false)}>
                {tCommon("actions.done")}
              </Button>
            </span>
          </SheetFooter>
        </SheetContent>
      </Sheet>
    </>
  );
}
