import { describe, expect, it } from "vitest";
import { differences, type Fingerprint } from "./fingerprint.mts";

const original: Fingerprint = {
  tables: {
    "public.chat": { rows: "3", hash: "99" },
    "public.message": { rows: "20", hash: "-5" },
  },
  sequences: {
    "public.up": { last: "10", called: true, step: "1" },
    "public.down": { last: "-10", called: true, step: "-1" },
  },
  definitions: {
    "trigger public.chat.sync": "CREATE CONSTRAINT TRIGGER ... enabled=O",
    "index public.i":
      "WHERE ((t)::text = ANY ((ARRAY['a'::character varying])::text[]))",
  },
  ledger: { "credits granted": "500", "sum of balances": "120" },
};

const changed = (change: (copy: Fingerprint) => void) => {
  const copy = structuredClone(original);
  change(copy);
  return differences(original, copy);
};

describe("differences", () => {
  it("are none between equal databases", () => {
    expect(changed(() => undefined)).toEqual([]);
  });

  it("name a table that is short, altered, missing or new", () => {
    expect(
      changed(({ tables }) => {
        tables["public.chat"] = { rows: "2", hash: "98" };
        tables["public.message"] = { rows: "20", hash: "6" };
        tables["public.extra"] = { rows: "0", hash: "0" };
      }),
    ).toEqual([
      "table public.chat has 2 rows instead of 3",
      "table public.message has other content",
      "table public.extra was not in the original",
    ]);
    expect(
      changed(({ tables }) => {
        delete tables["public.chat"];
      }),
    ).toEqual(["table public.chat is missing"]);
  });

  it("name a trigger that is missing or switched off", () => {
    expect(
      changed(({ definitions }) => {
        delete definitions["trigger public.chat.sync"];
      }),
    ).toEqual(["trigger public.chat.sync is missing"]);
    expect(
      changed(({ definitions }) => {
        definitions["trigger public.chat.sync"] =
          "CREATE CONSTRAINT TRIGGER ... enabled=D";
      }),
    ).toEqual(["trigger public.chat.sync is defined differently"]);
  });

  it("allow Postgres's other wording of the same varchar list, only that", () => {
    const words = (definition: string) =>
      changed(({ definitions }) => {
        definitions["index public.i"] = definition;
      });
    expect(
      words("WHERE ((t)::text = ANY (ARRAY[('a'::character varying)::text]))"),
    ).toEqual([]);
    expect(
      words("WHERE ((t)::text = ANY (ARRAY[('b'::character varying)::text]))"),
    ).toHaveLength(1);
    expect(
      words("WHERE (t)::text = ANY (ARRAY[('a'::character varying)::text])"),
    ).toHaveLength(1);
  });

  it("allow a sequence to be ahead (it ignores snapshots), never behind", () => {
    const at = (up: string, down: string) =>
      changed(({ sequences }) => {
        sequences["public.up"] = { last: up, called: true, step: "1" };
        sequences["public.down"] = { last: down, called: true, step: "-1" };
      });
    expect(at("12", "-12")).toEqual([]);
    expect(at("9", "-9")).toHaveLength(2);
  });

  it("name what changed in the ledger, and a ledger that is gone", () => {
    expect(
      changed(({ ledger }) => {
        if (ledger) {
          ledger["sum of balances"] = "119";
        }
      }),
    ).toEqual(["credit ledger: sum of balances differs (119 instead of 120)"]);
    expect(
      changed((copy) => {
        copy.ledger = null;
      }),
    ).toHaveLength(2);
  });
});
