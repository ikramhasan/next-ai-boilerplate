import { describe, expect, it } from "vitest";
import { acceptedContent, readElicitation, wrongFields } from "./elicitation";

const form = (properties: object, required: string[] = []) =>
  readElicitation("k", {
    message: "Please",
    requestedSchema: { type: "object", properties, required },
  });

const fieldsOf = (request: ReturnType<typeof form>) => {
  if (request?.kind !== "form") {
    throw new Error("not a form");
  }
  return request.fields;
};

describe("reading a server's question", () => {
  it("knows every type of field the protocol has", () => {
    const fields = fieldsOf(
      form(
        {
          name: { type: "string", title: "Name", minLength: 2, default: "Al" },
          mail: { type: "string", format: "email" },
          age: { type: "integer", minimum: 18 },
          ok: { type: "boolean", default: true },
          plain: { type: "string", enum: ["a", "b"], enumNames: ["A", "B"] },
          titled: {
            type: "string",
            oneOf: [{ const: "x", title: "Ex" }],
            default: "x",
          },
          many: {
            type: "array",
            minItems: 1,
            maxItems: 2,
            items: {
              anyOf: [
                { const: "1", title: "One" },
                { const: "2", title: "Two" },
              ],
            },
          },
        },
        ["name"],
      ),
    );
    expect(fields.map((field) => [field.name, field.type])).toEqual([
      ["name", "text"],
      ["mail", "text"],
      ["age", "integer"],
      ["ok", "boolean"],
      ["plain", "single"],
      ["titled", "single"],
      ["many", "multi"],
    ]);
    expect(fields[0]).toMatchObject({ required: true, initial: "Al", min: 2 });
    expect(fields[4]?.options).toEqual([
      { value: "a", label: "A" },
      { value: "b", label: "B" },
    ]);
    expect(fields[5]?.initial).toBe("x");
  });

  it("refuses a form it cannot show", () => {
    expect(form({ a: { type: "object", properties: {} } })).toBeNull();
    expect(form({ a: { type: "string", enum: [1, 2] } })).toBeNull();
    expect(
      form({ a: { type: "array", items: { type: "string" } } }),
    ).toBeNull();
    expect(readElicitation("k", { mode: "voice", message: "x" })).toBeNull();
    expect(readElicitation("k", null)).toBeNull();
  });

  it("opens only https pages without a password in them", () => {
    const page = (url: unknown) =>
      readElicitation("k", { mode: "url", message: "Go", url });
    expect(page("https://example.com/a?b=1")).toMatchObject({
      kind: "url",
      url: "https://example.com/a?b=1",
    });
    for (const url of [
      "http://example.com",
      "javascript:alert(1)",
      "data:text/html,x",
      "https://bank.example@evil.example",
      "",
      7,
    ]) {
      expect(page(url), String(url)).toBeNull();
    }
  });
});

describe("checking the user's answer", () => {
  const fields = fieldsOf(
    form(
      {
        guests: { type: "integer", minimum: 1, maximum: 12 },
        mail: { type: "string", format: "email" },
        day: { type: "string", enum: ["fri", "sat"] },
        extras: {
          type: "array",
          items: { type: "string", enum: ["a", "b"] },
          maxItems: 1,
        },
      },
      ["guests"],
    ),
  );

  it("takes what fits and leaves out blanks and strangers", () => {
    expect(
      acceptedContent(fields, {
        guests: 2,
        mail: "",
        day: "fri",
        stranger: "x",
      }),
    ).toEqual({ guests: 2, day: "fri" });
  });

  it("names what does not fit", () => {
    expect(wrongFields(fields, {})).toEqual(["guests"]);
    expect(
      wrongFields(fields, {
        guests: 2.5,
        mail: "no",
        day: "mon",
        extras: ["a", "b"],
      }),
    ).toEqual(["guests", "mail", "day", "extras"]);
    expect(acceptedContent(fields, { guests: 13 })).toBeNull();
  });
});
