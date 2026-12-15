import { createTranslator } from "next-intl";
import { describe, expect, it } from "vitest";
import { LOCALES } from "./config";
import { GLOBAL_ERROR_MESSAGES } from "./global-error-messages";
import { MESSAGES } from "./messages";

/*
 * Every language has every message, with the same arguments and rich-text
 * tags as English, and every message parses and formats.
 */

type Tree = { [key: string]: string | Tree };

function flatten(tree: Tree, prefix = ""): Map<string, string> {
  const out = new Map<string, string>();
  for (const [key, value] of Object.entries(tree)) {
    const path = prefix ? `${prefix}.${key}` : key;
    if (typeof value === "string") {
      out.set(path, value);
    } else {
      for (const [inner, text] of flatten(value, path)) {
        out.set(inner, text);
      }
    }
  }
  return out;
}

/**
 * The arguments (`{name}`, `{count, plural, …}`) and tags (`<link>`) of an
 * ICU message, sorted. A small parser: argument names are only read where
 * an argument can start, so plural branches (`one {# credit}`) are read as
 * text, not as arguments.
 */
function signature(message: string): string[] {
  const found = new Set<string>();
  let index = 0;

  function text(): void {
    while (index < message.length && message[index] !== "}") {
      step(message[index]);
    }
  }

  function step(char: string | undefined): void {
    if (char === "'") {
      quote();
      return;
    }
    if (char === "{") {
      index++;
      argument();
      return;
    }
    const tag =
      char === "<" ? /^<\/?([A-Za-z][\w-]*)>/.exec(message.slice(index)) : null;
    if (tag?.[1]) {
      found.add(`<${tag[1]}>`);
      index += tag[0].length;
      return;
    }
    index++;
  }

  // ICU quoting: '' is an apostrophe and '{…}' is literal text; an
  // apostrophe before anything else ("What's") is just an apostrophe.
  function quote(): void {
    const next = message[index + 1] ?? "";
    if (next === "" || !"{}#|'".includes(next)) {
      index++;
      return;
    }
    if (next === "'") {
      index += 2;
      return;
    }
    const end = message.indexOf("'", index + 1);
    index = end === -1 ? message.length : end + 1;
  }

  function argument(): void {
    const match = /^\s*([^\s,{}]+)\s*(?:,\s*(\w+)\s*)?/.exec(
      message.slice(index),
    );
    if (!match?.[1]) {
      throw new Error(`bad argument at ${index} in "${message}"`);
    }
    const [whole, name, type] = match;
    index += whole.length;
    found.add(type ? `${name}:${type}` : name);
    if (message[index] === ",") {
      index++;
      branches(type ?? "");
    }
    // The closing brace of the argument.
    index++;
  }

  function branches(type: string): void {
    if (!["plural", "select", "selectordinal"].includes(type)) {
      // A style (`{n, number, percent}`): skip to the closing brace.
      while (index < message.length && message[index] !== "}") {
        index++;
      }
      return;
    }
    while (index < message.length && message[index] !== "}") {
      if (message[index] === "{") {
        index++;
        text();
        index++;
      } else {
        index++;
      }
    }
  }

  text();
  return [...found].sort();
}

/** A value for every argument and tag, so formatting needs nothing else. */
function sampleValues(parts: string[]): Record<string, unknown> {
  const values: Record<string, unknown> = {};
  for (const part of parts) {
    if (part.startsWith("<")) {
      values[part.slice(1, -1)] = (chunks: string) => chunks;
      continue;
    }
    const [name = "", type] = part.split(":");
    if (type === "plural" || type === "selectordinal" || type === "number") {
      values[name] = 2;
    } else if (type === "date" || type === "time") {
      values[name] = new Date(0);
    } else {
      values[name] = "x";
    }
  }
  return values;
}

const english = flatten(MESSAGES.en as unknown as Tree);

describe("signature", () => {
  it("reads arguments and tags, not plural branches", () => {
    expect(
      signature(
        "{count, plural, one {# credit} other {# credits for {name}}} <b>{when, date, short}</b> '{literal}' What's {who}'s",
      ),
    ).toEqual(["<b>", "count:plural", "name", "when:date", "who"]);
  });
});

describe("messages", () => {
  for (const locale of LOCALES) {
    const messages = flatten(MESSAGES[locale] as unknown as Tree);

    it(`${locale} has exactly the English keys`, () => {
      expect([...messages.keys()].sort()).toEqual([...english.keys()].sort());
    });

    it(`${locale} uses the same arguments and tags as English`, () => {
      const mismatches: string[] = [];
      for (const [key, source] of english) {
        const translated = messages.get(key);
        if (translated === undefined) {
          continue;
        }
        const expected = signature(source).join(" ");
        const actual = signature(translated).join(" ");
        if (expected !== actual) {
          mismatches.push(`${key}: "${actual}" ≠ English "${expected}"`);
        }
      }
      expect(mismatches).toEqual([]);
    });

    it(`${locale} messages all format`, () => {
      const errors: string[] = [];
      const t = createTranslator({
        locale,
        messages: MESSAGES[locale],
        onError: (error) => errors.push(error.message),
      });
      const markup = t.markup as (
        key: string,
        values: Record<string, unknown>,
      ) => string;
      for (const [key, message] of messages) {
        const formatted = markup(key, sampleValues(signature(message)));
        expect(formatted, key).not.toBe("");
      }
      expect(errors).toEqual([]);
    });

    it(`${locale} has no empty or untrimmed messages`, () => {
      const bad = [...messages].filter(
        ([, value]) => value.length === 0 || value !== value.trim(),
      );
      expect(bad).toEqual([]);
    });

    it(`${locale} root error page matches common.error`, () => {
      expect(GLOBAL_ERROR_MESSAGES[locale]).toEqual({
        title: MESSAGES[locale].common.error.title,
        retry: MESSAGES[locale].common.error.retry,
      });
    });
  }
});
