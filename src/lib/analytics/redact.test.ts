import { DrizzleQueryError } from "drizzle-orm";
import { describe, expect, it } from "vitest";
import {
  describeLogArg,
  isUnnamed,
  redactException,
  redactText,
  WITHHOLD,
  withoutKeys,
} from "./redact";

const SECRET = "my divorce lawyer said";

describe("redactText", () => {
  it("cuts a database error's parameters, which can be a message", () => {
    const error = new DrizzleQueryError(
      'insert into "message" ("parts") values ($1)',
      [SECRET],
      new Error("duplicate key"),
    );
    expect(error.message).toContain(SECRET);
    const text = redactText(error.message);
    expect(text).toContain("insert into");
    expect(text).not.toContain(SECRET);
  });

  it("cuts what a parse error quotes", () => {
    let message = "";
    try {
      JSON.parse(`${SECRET} "and more" of it`);
    } catch (error) {
      message = (error as Error).message;
    }
    expect(message).toContain("my");
    expect(redactText(message)).not.toMatch(/divorce|more/);
  });

  it("cuts the value Postgres quotes, and keeps names", () => {
    expect(
      redactText('invalid input syntax for type uuid: "divorce"'),
    ).not.toContain("divorce");
    expect(redactText(`value "${SECRET}" is out of range`)).not.toContain(
      SECRET,
    );
    expect(redactText('syntax error in tsquery: "zebra"')).not.toContain(
      "zebra",
    );
    expect(redactText("Unknown word 'zebra' found")).not.toContain("zebra");
    const read = "Cannot read properties of undefined (reading 'foo')";
    expect(redactText(read)).toBe(read);
    const named = 'relation "message" has no column "parts"';
    expect(redactText(named)).toBe(named);
  });

  it("removes addresses, keys, link tokens and URL passwords", () => {
    const text = redactText(
      "mail to ada@example.com failed: Bearer abc.def key sk-ant-REDACTED at postgres://app:hunter2@db/app and /reset?token=t0k3n&x=1",
    );
    expect(text).not.toMatch(/ada@|abc\.def|abcdef|hunter2|t0k3n/);
    expect(text).toContain("x=1");
  });

  it("knows keys by their shape, and leaves ordinary words", () => {
    // Joined here, so that no scanner takes the file for a leak.
    const body = "a1B2c3D4e5F6g7H8i9J0";
    for (const key of [
      `ghp_${body}`,
      `github_pat_${body}`,
      `glpat-${body}`,
      `hf_${body}`,
      `xoxb-${body}`,
      `AKIA${"A1B2C3D4E5F6G7H8"}`,
      `AIza${body}`,
      `rk_live_${body}`,
      `eyJ${body}.eyJ${body}.${body}`,
      `-----BEGIN RSA PRIVATE KEY-----\n${body}\n${body}\n-----END RSA PRIVATE KEY-----`,
      `-----BEGIN PRIVATE KEY-----\n${body}`,
      `authorization: bearer ${body}`,
      `/x?access_token=${body}`,
      `/x?X-Amz-Signature=${body}`,
      `DB_PASSWORD=${body}`,
      `{"apiKey": "${body}"}`,
      `password: ${body}`,
    ]) {
      expect(withoutKeys(`before ${key} after`), key).not.toContain(body);
    }
    for (const text of [
      "the bearer of good news",
      "Forgot your password? Reset it.",
      "a token is a word piece; max tokens: 100000",
      "/chat?page=2&sort=name",
    ]) {
      expect(withoutKeys(text)).toBe(text);
    }
  });

  it("keeps an address's site only", () => {
    const text = redactText(
      "redirected to https://site.test/sorry?domain=cited.example&api_key=1 by https://a:b@db.test/x",
    );
    expect(text).toBe("redirected to https://site.test/… by https://db.test/…");
  });

  it("is not fooled by quotes inside quotes", () => {
    for (const input of ['["my lawyer",said]', "{'my': \"lawyer\"}"]) {
      let message = "";
      try {
        JSON.parse(input);
      } catch (error) {
        message = (error as Error).message;
      }
      expect(message).not.toBe("");
      expect(redactText(message)).not.toMatch(/lawyer|said/);
    }
    expect(redactText("no such file \u201cmy lawyer\u201d")).not.toMatch(
      /lawyer/,
    );
    expect(redactText('cut off "my lawy')).not.toContain("lawy");
  });

  it("takes no time over a huge text", () => {
    const started = performance.now();
    for (const piece of ["\n", " ", "a", '"', "a@", "https://"]) {
      redactText(piece.repeat(200_000));
    }
    expect(performance.now() - started).toBeLessThan(500);
  });

  it("bounds its length", () => {
    expect(redactText("a".repeat(5000)).length).toBeLessThan(600);
  });
});

describe("describeLogArg", () => {
  it("never shows an object's fields", () => {
    expect(describeLogArg({ text: SECRET })).toBe("[object]");
    expect(describeLogArg([SECRET])).toBe("[object]");
    expect(describeLogArg(12)).toBe("12");
    expect(describeLogArg(null)).toBe("null");
    expect(describeLogArg(new TypeError("no"))).toBe("TypeError: no");
  });
});

describe("isUnnamed", () => {
  it("knows a library's error that calls itself Error, causes included", () => {
    class BadRequest extends Error {}
    expect(isUnnamed(new BadRequest(SECRET))).toBe(true);
    expect(isUnnamed(new Error("x", { cause: new BadRequest("y") }))).toBe(
      true,
    );
    expect(isUnnamed(new Error("x", { cause: new TypeError("y") }))).toBe(
      false,
    );
    expect(describeLogArg(new BadRequest(SECRET))).not.toContain("divorce");
  });
});

describe("redactException", () => {
  it("withholds what caused an error it withholds", () => {
    const out = redactException({
      $exception_list: [
        { type: "ConnectionsUpstreamError", value: "x" },
        { type: "Error", value: SECRET },
      ],
    });
    expect(JSON.stringify(out)).not.toContain("divorce");
    const flagged = redactException({
      [WITHHOLD]: true,
      $exception_list: [{ type: "Error", value: SECRET }],
    });
    expect(JSON.stringify(flagged)).not.toMatch(/divorce|withhold_/);
  });

  it("withholds the message of any class that may quote its input", () => {
    for (const type of ["ConnectionsUpstreamError", "APIError", "ZodError"]) {
      const out = redactException({
        $exception_list: [
          { type: "Error", value: "it failed" },
          { type, value: `Invalid recipient for message ${SECRET}` },
        ],
      });
      expect(JSON.stringify(out), type).not.toContain("divorce");
      expect(JSON.stringify(out)).toContain("it failed");
    }
  });

  it("keeps our scripts' addresses and drops a page's", () => {
    const script = "https://app.test/_next/static/chunks/0a1b2c3d4e5f6.js";
    const out = redactException({
      $exception_list: [
        {
          type: "Error",
          value: "x",
          stacktrace: {
            frames: [
              { filename: `${script}?dpl=1`, lineno: 3 },
              { filename: "https://app.test/reset-password?token=s3cret" },
            ],
          },
        },
      ],
    });
    expect(JSON.stringify(out)).toContain(`"${script}"`);
    expect(JSON.stringify(out)).toContain('"lineno":3');
    expect(JSON.stringify(out)).not.toContain("s3cret");
  });

  it("cleans every error in the chain and drops the copies", () => {
    const out = redactException({
      $exception_message: SECRET,
      $exception_values: [SECRET],
      $exception_list: [
        { type: "Error", value: `Failed query: x\nparams: ${SECRET}` },
        { type: "Error", value: "to ada@example.com" },
      ],
      area: "chat",
    });
    expect(JSON.stringify(out)).not.toMatch(/divorce|ada@/);
    expect(out.area).toBe("chat");
    expect(out.$exception_list).toHaveLength(2);
  });
});
