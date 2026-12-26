import { readFileSync } from "node:fs";
import { describe, expect, it, vi } from "vitest";
import { buildXlsx, buildZip } from "@/lib/attachments/test-zip";
import { readZipDirectory } from "@/lib/attachments/zip";

vi.mock("server-only", () => ({}));

const {
  formatDateSerial,
  formatNumber,
  isDateFormatCode,
  readSpreadsheet,
  SpreadsheetError,
} = await import("@/lib/attachments/spreadsheet");

type Limits = Parameters<typeof readSpreadsheet>[2];

async function read(workbook: Uint8Array, limits?: Limits) {
  return readSpreadsheet(workbook, readZipDirectory(workbook), limits);
}

async function readText(workbook: Uint8Array, limits?: Limits) {
  return (await read(workbook, limits)).text;
}

async function failure(workbook: Uint8Array, limits?: Limits) {
  try {
    await read(workbook, limits);
  } catch (error) {
    if (error instanceof SpreadsheetError) {
      return error.reason;
    }
    throw error;
  }
  return "read";
}

const cell = (ref: string, inner: string, attributes = "") =>
  `<c r="${ref}"${attributes}>${inner}</c>`;
const v = (value: string) => `<v>${value}</v>`;
const row = (index: number, ...cells: string[]) =>
  `<row r="${index}">${cells.join("")}</row>`;

describe("readSpreadsheet", () => {
  it("reads the sample workbook", async () => {
    const workbook = new Uint8Array(
      readFileSync("test-fixtures/attachments/sales.xlsx"),
    );
    expect(await read(workbook)).toEqual({
      text: [
        "Excel workbook with 1 sheet.",
        "",
        'Sheet 1 of 1: "data" (cells A1:D4)',
        "Region,Q1,Q2,Date",
        "EMEA,120,141,2026-01-31",
        "APAC,80,97,2026-02-28",
        '"Line',
        'break, comma",1.5,261,2026-03-31',
        "",
      ].join("\n"),
      truncated: false,
    });
  });

  it("writes every kind of value", async () => {
    const workbook = buildXlsx({
      sharedStrings: ["Name", 'He said "hi", twice', "Tab_x0009_bed"],
      sheets: [
        {
          name: "Values",
          dimension: "A1:F2",
          rows:
            row(
              1,
              cell("A1", v("0"), ' t="s"'),
              cell("B1", v("1"), ' t="s"'),
              cell("C1", v("2"), ' t="s"'),
            ) +
            row(
              2,
              cell("A2", v("1"), ' t="b"'),
              cell("B2", v("0"), ' t="b"'),
              cell("C2", v("#DIV/0!"), ' t="e"'),
              cell("D2", v("0.1000000000000000055511151231257827")),
              cell("E2", v("123456789012345678")),
              cell("F2", "<is><t>inline</t></is>", ' t="inlineStr"'),
            ),
        },
      ],
    });
    expect(await readText(workbook)).toBe(
      [
        "Excel workbook with 1 sheet.",
        "",
        'Sheet 1 of 1: "Values" (cells A1:F2)',
        'Name,"He said ""hi"", twice",Tab\tbed',
        "TRUE,FALSE,#DIV/0!,0.1,123456789012346000,inline",
        "",
      ].join("\n"),
    );
  });

  it("joins rich text runs and leaves out phonetic guides", async () => {
    const workbook = buildXlsx({
      sheets: [
        {
          name: "S",
          rows: row(
            1,
            cell(
              "A1",
              "<is><r><t>Bold</t></r><r><t> and plain</t></r><rPh><t>ignored</t></rPh></is>",
              ' t="inlineStr"',
            ),
          ),
        },
      ],
    });
    expect(await readText(workbook)).toContain("\nBold and plain\n");
  });

  it("gives formulas their cached value, or the formula without one", async () => {
    const workbook = buildXlsx({
      sheets: [
        {
          name: "F",
          rows: row(
            1,
            cell("A1", v("2")),
            cell("B1", `<f>A1*2</f>${v("4")}`),
            cell("C1", "<f>SUM(A1:B1)</f>"),
            cell("D1", `<f>"x"&amp;A1</f>${v("x2")}`, ' t="str"'),
          ),
        },
      ],
    });
    expect(await readText(workbook)).toContain("\n2,4,=SUM(A1:B1),x2\n");
  });

  it("writes dates in ISO, honouring styles and the 1904 system", async () => {
    const rows = row(
      1,
      cell("A1", v("46053"), ' s="1"'),
      cell("B1", v("46053.6041666667"), ' s="2"'),
      cell("C1", v("0.5"), ' s="3"'),
      cell("D1", v("46053"), ' s="4"'),
      cell("E1", v("1.5"), ' s="5"'),
      cell("F1", v("46053")),
      cell("G1", v("2026-01-31T00:00:00Z"), ' t="d"'),
    );
    const styles = {
      numFmts: { 164: "dd/mm/yyyy", 165: "[h]:mm", 166: '"Week "0' },
      // Style 0 General, 1 custom date, 2 built-in date-time, 3 built-in
      // time, 4 a number format with quoted text, 5 a duration.
      cellXfs: [0, 164, 22, 21, 166, 165],
    };
    const text = await readText(
      buildXlsx({ ...styles, sheets: [{ name: "D", rows }] }),
    );
    expect(text).toContain(
      "\n2026-01-31,2026-01-31 14:30:00,12:00:00,46053,1.5,46053,2026-01-31\n",
    );
    const text1904 = await readText(
      buildXlsx({ ...styles, date1904: true, sheets: [{ name: "D", rows }] }),
    );
    expect(text1904).toContain("\n2030-02-01,2030-02-01 14:30:00,12:00:00,");
  });

  it("places sparse cells by reference and collapses long empty runs", async () => {
    const workbook = buildXlsx({
      sheets: [
        {
          name: "Sparse",
          dimension: "A2:E5000",
          rows:
            row(2, cell("C2", v("1")), cell("E2", v("2"))) +
            // Formatted but empty: counts as empty.
            row(3, '<c r="A3" s="0"/>') +
            row(4, cell("A4", v("3"))) +
            row(5000, cell("B5000", v("4"))),
        },
      ],
    });
    expect(await readText(workbook)).toBe(
      [
        "Excel workbook with 1 sheet.",
        "",
        'Sheet 1 of 1: "Sparse" (cells A2:E5000)',
        "",
        ",,1,,2",
        "",
        "3",
        "[4995 empty rows: 5 to 4999]",
        ",4",
        "",
      ].join("\n"),
    );
  });

  it("reads several sheets in workbook order and marks hidden ones", async () => {
    const workbook = buildXlsx({
      sheets: [
        { name: "First", rows: row(1, cell("A1", v("1"))) },
        { name: "Secret", state: "hidden", rows: row(1, cell("A1", v("2"))) },
        { name: "Empty", rows: "" },
      ],
      extra: [
        { name: "xl/charts/chart1.xml", data: "<c/>" },
        { name: "xl/charts/chart2.xml", data: "<c/>" },
        { name: "xl/media/image1.png", data: "png" },
      ],
    });
    expect(await readText(workbook)).toBe(
      [
        "Excel workbook with 3 sheets. Not included: 2 charts and 1 image.",
        "",
        'Sheet 1 of 3: "First"',
        "1",
        "",
        'Sheet 2 of 3: "Secret" (hidden)',
        "2",
        "",
        'Sheet 3 of 3: "Empty"',
        "(no data)",
        "",
      ].join("\n"),
    );
  });

  it("stops at the output cap and says where", async () => {
    const rows = Array.from({ length: 500 }, (_, index) =>
      row(index + 1, cell(`A${index + 1}`, v(String(1000 + index)))),
    ).join("");
    const workbook = buildXlsx({
      sheets: [
        { name: "Big", dimension: "A1:A500", rows },
        { name: "Later", rows: row(1, cell("A1", v("1"))) },
      ],
    });
    const { text, truncated } = await read(workbook, { maxBytes: 1024 });
    expect(truncated).toBe(true);
    expect(Buffer.byteLength(text)).toBeLessThanOrEqual(1024);
    const lines = text.trimEnd().split("\n");
    const shown = lines.slice(3, -1);
    expect(shown).toEqual(
      Array.from({ length: shown.length }, (_, index) => String(1000 + index)),
    );
    expect(lines.at(-1)).toBe(
      `[Cut: the text reached its size limit. It stopped at sheet "Big", row ${shown.length + 1} of 500: that row and every row after it, and the 1 sheet after this one, are not shown.]`,
    );
  });

  it("ends the text where a cell needs a string beyond the shared-strings cap", async () => {
    const workbook = buildXlsx({
      sharedStrings: ["a", "b", "c", "d"],
      sheets: [
        {
          name: "S",
          rows:
            row(1, cell("A1", v("0"), ' t="s"'), cell("B1", v("1"), ' t="s"')) +
            row(2, cell("A2", v("3"), ' t="s"')),
        },
      ],
    });
    const { text, truncated } = await read(workbook, { maxSharedStrings: 2 });
    expect(truncated).toBe(true);
    expect(text).toContain("\na,b\n");
    expect(text).toContain(
      '[Cut: the workbook holds more distinct texts than can be read. It stopped at sheet "S", row 2:',
    );
    const byChars = await read(workbook, { maxSharedStringChars: 1 });
    expect(byChars.truncated).toBe(true);
  });

  it("does not collect a cell or a shared string made of endless runs", async () => {
    // 200 runs of 1,000 characters: one cell of 200,000.
    const runs = `<r><t>${"x".repeat(1000)}</t></r>`.repeat(200);
    const inline = buildXlsx({
      sheets: [
        {
          name: "S",
          rows:
            row(1, cell("A1", v("first"), ' t="str"')) +
            row(2, cell("A2", `<is>${runs}</is>`, ' t="inlineStr"')) +
            row(3, cell("A3", v("never"), ' t="str"')),
        },
      ],
    });
    const cut = await read(inline, { maxBytes: 20_000 });
    expect(cut.truncated).toBe(true);
    expect(cut.text).toContain("\nfirst\n");
    expect(cut.text).toContain('It stopped at sheet "S", row 2');
    expect(cut.text).not.toContain("never");
    expect(cut.text.length).toBeLessThan(20_000);
    // With room for it, the same cell is read whole.
    const whole = await read(inline);
    expect(whole.truncated).toBe(false);
    expect(whole.text).toContain("x".repeat(200_000));

    const shared = buildZip([
      { name: "[Content_Types].xml", data: "<x/>" },
      {
        name: "xl/workbook.xml",
        data: '<workbook xmlns:r="r"><sheets><sheet name="S" sheetId="1" r:id="rId1"/></sheets></workbook>',
      },
      {
        name: "xl/_rels/workbook.xml.rels",
        data: '<Relationships><Relationship Id="rId1" Type="t/worksheet" Target="worksheets/sheet1.xml"/></Relationships>',
      },
      {
        name: "xl/sharedStrings.xml",
        data: `<sst><si><t>kept</t></si><si>${runs}</si></sst>`,
      },
      {
        name: "xl/worksheets/sheet1.xml",
        data: `<worksheet><sheetData>${row(1, cell("A1", v("0"), ' t="s"'))}${row(2, cell("A2", v("1"), ' t="s"'))}</sheetData></worksheet>`,
      },
    ]);
    const capped = await read(shared, { maxSharedStringChars: 5000 });
    expect(capped.truncated).toBe(true);
    expect(capped.text).toContain("\nkept\n");
    expect(capped.text).toContain(
      'more distinct texts than can be read. It stopped at sheet "S", row 2',
    );
  });

  it("refuses a malformed workbook as invalid", async () => {
    const broken = buildXlsx({
      sheets: [{ name: "S", rows: '<row r="1"><c r="A1"><v>1</c></row>' }],
    });
    expect(await failure(broken)).toBe("invalid");
    const noWorkbook = buildZip([
      { name: "[Content_Types].xml", data: "<x/>" },
      { name: "xl/workbook.xml", data: "<workbook><sheets>" },
    ]);
    expect(await failure(noWorkbook)).toBe("invalid");
    const badRef = buildXlsx({
      sheets: [{ name: "S", rows: row(1, cell("ZZZZ1", v("1"))) }],
    });
    expect(await failure(badRef)).toBe("invalid");
    const entity = buildXlsx({
      sheets: [{ name: "S", rows: row(1, cell("A1", v("&undefined;"))) }],
    });
    expect(await failure(entity)).toBe("invalid");
  });

  it("refuses an entry that inflates to more than it declared", async () => {
    const workbook = Buffer.from(
      buildXlsx({ sheets: [{ name: "S", rows: row(1, cell("A1", v("1"))) }] }),
    );
    const name = Buffer.from("xl/worksheets/sheet1.xml");
    // The central directory entry of the sheet: shrink its declared size.
    const at = workbook.lastIndexOf(name) - 46;
    workbook.writeUInt32LE(10, at + 24);
    expect(await failure(new Uint8Array(workbook))).toBe("invalid");
  });

  it("gives up past the deadline", async () => {
    const rows = Array.from({ length: 20_000 }, (_, index) =>
      row(index + 1, cell(`A${index + 1}`, v("1"))),
    ).join("");
    const workbook = buildXlsx({ sheets: [{ name: "S", rows }] });
    expect(await failure(workbook, { timeoutMs: -1 })).toBe("timeout");
  });

  it("is deterministic", async () => {
    const workbook = new Uint8Array(
      readFileSync("test-fixtures/attachments/sales.xlsx"),
    );
    expect(await readText(workbook)).toBe(await readText(workbook));
  });
});

describe("hostile XML", () => {
  it("refuses a sheet of nothing but opening tags", async () => {
    const workbook = buildXlsx({
      sheets: [{ name: "a", rows: "<a>".repeat(100_000) }],
    });
    await expect(read(workbook)).rejects.toMatchObject({ reason: "invalid" });
  });
});

describe("cell formatting", () => {
  it.each([
    ["yyyy-mm-dd", true],
    ["dd/mm/yyyy hh:mm", true],
    ["h:mm AM/PM", true],
    ["[$-409]mmmm d, yyyy;@", true],
    ["General", false],
    ["0.00", false],
    ['#,##0 "days"', false],
    ["0.00E+00", false],
    ["[Red]0.00", false],
    ["[h]:mm:ss", false],
    ["\\d0", false],
  ])("isDateFormatCode(%j) is %s", (code, expected) => {
    expect(isDateFormatCode(code)).toBe(expected);
  });

  it("judges a format of unclosed brackets at once", () => {
    const started = performance.now();
    expect(isDateFormatCode("[".repeat(500_000))).toBe(false);
    expect(performance.now() - started).toBeLessThan(2000);
  });

  it.each([
    [1, false, "1900-01-01"],
    [59, false, "1900-02-28"],
    [61, false, "1900-03-01"],
    [46053, false, "2026-01-31"],
    [46053.75, false, "2026-01-31 18:00:00"],
    [0.25, false, "06:00:00"],
    [0, true, "00:00:00"],
    [1, true, "1904-01-02"],
    [-1, false, null],
    [3_000_000, false, null],
  ])("formatDateSerial(%d, 1904: %s) is %j", (serial, date1904, expected) => {
    expect(formatDateSerial(serial, date1904)).toBe(expected);
  });

  it.each([
    ["42", "42"],
    ["-0.5", "-0.5"],
    ["0.30000000000000004", "0.3"],
    ["1E+21", "1e+21"],
    ["not a number", "not a number"],
  ])("formatNumber(%j) is %j", (raw, expected) => {
    expect(formatNumber(raw)).toBe(expected);
  });
});
