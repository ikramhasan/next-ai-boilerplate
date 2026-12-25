import { describe, expect, it } from "vitest";
import { cleanMessage, databaseName, parseDatabaseUrl } from "./postgres.mts";

const parse = (url: string) => parseDatabaseUrl("X_URL", url);

describe("database URLs", () => {
  it("become the parts every client gets", () => {
    expect(
      parse("postgres://a%40b:p%2Fw@db.example:6432/my%20app?sslmode=require"),
    ).toEqual({
      host: "db.example",
      port: 6432,
      database: "my app",
      user: "a@b",
      password: "p/w",
      sslmode: "require",
    });
    expect(parse("postgresql://u:p@[::1]/d").host).toBe("::1");
  });

  // libpq and pg read these differently: a check on one database could be
  // followed by a restore into another.
  it.each([
    "postgres://u:hunter2@h/d?dbname=live",
    "postgres://u:hunter2@h/d?host=other",
    "postgres://u:hunter2@h/d?hostaddr=10.0.0.1",
    "postgres://u:hunter2@h/d?service=live",
    "postgres://u:hunter2@h/d?options=-crole%3Dx",
    "postgres://u:hunter2@h1,h2/d",
    "postgres://u:hunter2@%2Fvar%2Frun/d",
    "postgres://u:hunter2@h/d?sslmode=prefer",
    "postgres://u:hunter2@h",
    "mysql://u:hunter2@h/d",
    "hunter2",
  ])("refuse %s without repeating the password", (url) => {
    let message = "";
    try {
      parse(url);
    } catch (error) {
      message = String(error);
    }
    expect(message).toContain("X_URL");
    expect(message).not.toContain("hunter2");
  });

  it("are shown without the password", () => {
    expect(databaseName(parse("postgres://u:hunter2@h/d"))).toBe("d on h:5432");
  });
});

describe("messages from Postgres", () => {
  it("keep what went wrong and drop what quotes a row", () => {
    const text = [
      "pg_restore: while PROCESSING TOC:",
      "pg_restore: from TOC entry 1; TABLE DATA message app",
      'pg_restore: error: COPY failed for table "message": ERROR:  invalid input syntax for type json',
      'DETAIL:  Token "my private words" is invalid.',
      "CONTEXT:  JSON data, line 1: my private words",
      "Command was: COPY my private words",
      'pg_restore: error: ERROR:  invalid value "my private words"',
      'CONTEXT:  COPY chat, line 3: "Error: my "private" words"',
      "Error: my private words, on a line of their own",
    ].join("\n");
    const message = cleanMessage(text);
    expect(message).toContain('"message"');
    expect(message).toContain('invalid value "..."');
    expect(message).not.toContain("private");
  });
});
