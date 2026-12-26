import "server-only";
import { setImmediate as nextTurn } from "node:timers/promises";
import { SaxesParser, type SaxesTagPlain } from "saxes";
import {
  MAX_SHARED_STRING_CHARS,
  MAX_SHARED_STRINGS,
  MAX_SPREADSHEET_PART_BYTES,
  MAX_TEXT_BYTES,
  SPREADSHEET_READ_TIMEOUT_MS,
} from "@/lib/attachments/limits";
import type { ZipDirectory, ZipEntry } from "@/lib/attachments/zip";
import { inflateEntry } from "@/lib/attachments/zip-inflate";

/*
 * Reads an Excel workbook (.xlsx) into plain text for the model: one CSV
 * block per sheet, under a line that names the workbook's shape.
 *
 * Our own reader rather than a library, because it must be bounded by
 * construction: a 20 MB upload can unpack to gigabytes of XML. Entries are
 * inflated as a stream straight from the offsets the ZIP reader found and
 * parsed with a streaming SAX parser; nothing holds a whole sheet. Reading
 * stops as soon as the text reaches its cap, the shared-strings table is
 * capped (bytes and count), the reader yields to the event loop between
 * chunks, and a wall-clock deadline ends it. Anything malformed is a
 * `SpreadsheetError`, never an unhandled throw.
 *
 * Output is deterministic (the stored text is what the model reads on every
 * turn): no dates of reading, no locale, no randomness.
 */

export class SpreadsheetError extends Error {
  readonly reason: "invalid" | "timeout";
  constructor(reason: "invalid" | "timeout") {
    super(`Spreadsheet not read: ${reason}`);
    this.name = "SpreadsheetError";
    this.reason = reason;
  }
}

type ReaderLimits = {
  maxBytes: number;
  timeoutMs: number;
  maxSharedStrings: number;
  maxSharedStringChars: number;
};

const DEFAULT_LIMITS: ReaderLimits = {
  maxBytes: MAX_TEXT_BYTES,
  timeoutMs: SPREADSHEET_READ_TIMEOUT_MS,
  maxSharedStrings: MAX_SHARED_STRINGS,
  maxSharedStringChars: MAX_SHARED_STRING_CHARS,
};

// Characters of XML the parser may take in without reaching a tag. Text and
// attributes are buffered until their tag ends, so this bounds that buffer.
const MAX_XML_RUN = 8 * 1024 * 1024;
// Elements open at once. The parser keeps an object per open tag, so a file
// of nothing but opening tags would fill the heap; real parts nest about ten.
const MAX_XML_DEPTH = 64;
// Empty rows shown as blank lines; a longer run becomes one marker line.
const MAX_BLANK_ROWS = 2;
// Excel's grid.
const MAX_COLUMNS = 16_384;
const MAX_ROWS = 1_048_576;

// --- Inflating and parsing ----------------------------------------------------

type Clock = { deadline: number };

function checkClock(clock: Clock) {
  if (Date.now() > clock.deadline) {
    throw new SpreadsheetError("timeout");
  }
}

/**
 * The entry's content as UTF-8 text, chunk by chunk (`inflateEntry`: never
 * more than the directory declared, or than `limit`). Between chunks it
 * yields to the event loop and checks the deadline.
 */
async function* entryText(
  archive: Uint8Array,
  entry: ZipEntry,
  limit: number,
  clock: Clock,
): AsyncGenerator<string> {
  const decoder = new TextDecoder();
  for await (const chunk of inflateEntry(archive, entry, limit)) {
    yield decoder.decode(chunk, { stream: true });
    await nextTurn();
    checkClock(clock);
  }
  yield decoder.decode();
}

type Handlers = {
  open(name: string, attributes: Record<string, string>): void;
  close?(name: string): void;
  text?(text: string): void;
};

/** Local name of a possibly prefixed XML name (`x:row` → `row`). */
const local = (name: string) => name.slice(name.indexOf(":") + 1);

/**
 * Stream one entry through the SAX parser. `done()` lets the handlers stop
 * the read early (the rest of the entry is never inflated).
 */
async function parseEntry(
  archive: Uint8Array,
  entry: ZipEntry,
  handlers: Handlers,
  { limit, clock, done }: { limit: number; clock: Clock; done: () => boolean },
): Promise<void> {
  const parser = new SaxesParser({ xmlns: false, position: false });
  let run = 0;
  let depth = 0;
  parser.on("opentag", (tag: SaxesTagPlain) => {
    run = 0;
    depth++;
    if (depth > MAX_XML_DEPTH) {
      throw new SpreadsheetError("invalid");
    }
    if (!done()) {
      handlers.open(local(tag.name), tag.attributes as Record<string, string>);
    }
  });
  parser.on("closetag", (tag: SaxesTagPlain) => {
    run = 0;
    depth--;
    if (!done()) {
      handlers.close?.(local(tag.name));
    }
  });
  const onText = (text: string) => {
    if (!done()) {
      handlers.text?.(text);
    }
  };
  parser.on("text", onText);
  parser.on("cdata", onText);
  for await (const text of entryText(archive, entry, limit, clock)) {
    run += text.length;
    if (run > MAX_XML_RUN) {
      throw new SpreadsheetError("invalid");
    }
    parser.write(text);
    if (done()) {
      return;
    }
  }
  parser.close();
}

/** The value of an attribute, ignoring its namespace prefix. */
function attribute(
  attributes: Record<string, string>,
  name: string,
): string | undefined {
  if (name in attributes) {
    return attributes[name];
  }
  const suffix = `:${name}`;
  for (const [key, value] of Object.entries(attributes)) {
    if (key.endsWith(suffix)) {
      return value;
    }
  }
  return undefined;
}

// OOXML escapes characters XML cannot carry as `_xHHHH_`.
const decodeEscapes = (text: string) =>
  text.replace(/_x([0-9A-Fa-f]{4})_/g, (_match, hex: string) =>
    String.fromCharCode(Number.parseInt(hex, 16)),
  );

// --- Workbook structure -------------------------------------------------------

type SheetInfo = {
  name: string;
  hidden: boolean;
  /** Zip entry name of the worksheet, or null for a chart sheet. */
  path: string | null;
};

type Workbook = { sheets: SheetInfo[]; date1904: boolean };

/** Resolve a relationship target against the `xl/` folder. */
function resolveTarget(target: string): string {
  const parts = target.startsWith("/")
    ? target.slice(1).split("/")
    : ["xl", ...target.split("/")];
  const resolved: string[] = [];
  for (const part of parts) {
    if (part === "..") {
      resolved.pop();
    } else if (part !== "." && part !== "") {
      resolved.push(part);
    }
  }
  return resolved.join("/");
}

async function readWorkbook(
  archive: Uint8Array,
  zip: ZipDirectory,
  clock: Clock,
): Promise<Workbook> {
  const workbookEntry = zip.find("xl/workbook.xml");
  const relsEntry = zip.find("xl/_rels/workbook.xml.rels");
  if (!(workbookEntry && relsEntry)) {
    throw new SpreadsheetError("invalid");
  }
  const options = {
    limit: MAX_SPREADSHEET_PART_BYTES,
    clock,
    done: () => false,
  };

  const declared: { name: string; hidden: boolean; relId: string }[] = [];
  let date1904 = false;
  await parseEntry(
    archive,
    workbookEntry,
    {
      open(name, attributes) {
        if (name === "workbookPr") {
          const flag = attribute(attributes, "date1904");
          date1904 = flag === "1" || flag === "true";
        } else if (name === "sheet") {
          declared.push({
            name: attribute(attributes, "name") ?? "",
            hidden: (attribute(attributes, "state") ?? "visible") !== "visible",
            relId: attribute(attributes, "id") ?? "",
          });
        }
      },
    },
    options,
  );

  const targets = new Map<string, { path: string; chart: boolean }>();
  await parseEntry(
    archive,
    relsEntry,
    {
      open(name, attributes) {
        const id = attributes.Id;
        const target = attributes.Target;
        if (
          name !== "Relationship" ||
          !id ||
          !target ||
          attributes.TargetMode === "External"
        ) {
          return;
        }
        targets.set(id, {
          path: resolveTarget(target),
          chart: (attributes.Type ?? "").endsWith("/chartsheet"),
        });
      },
    },
    options,
  );

  const sheets = declared.map((sheet): SheetInfo => {
    const target = targets.get(sheet.relId);
    if (!target) {
      throw new SpreadsheetError("invalid");
    }
    return {
      name: sheet.name,
      hidden: sheet.hidden,
      path: target.chart ? null : target.path,
    };
  });
  return { sheets, date1904 };
}

// Built-in number formats that show a date or a time of day. 46 (`[h]:mm:ss`)
// is a duration and stays a number.
const BUILT_IN_DATE_FORMATS = new Set([
  14, 15, 16, 17, 18, 19, 20, 21, 22, 27, 28, 29, 30, 31, 32, 33, 34, 35, 36,
  45, 47, 50, 51, 52, 53, 54, 55, 56, 57, 58,
]);

/**
 * Whether a custom number format shows a date or time: a d, m, y, h or s
 * outside quoted text, escapes, brackets (colours, conditions, locales) and
 * padding, in its first section. Elapsed-time formats (`[h]:mm`) are
 * durations, not dates. An unclosed bracket takes the rest of the code: the
 * file is a stranger's, and looking for the end from every `[` again would
 * take the square of its length.
 */
export function isDateFormatCode(code: string): boolean {
  if (/\[(h+|m+|s+)\]/i.test(code)) {
    return false;
  }
  const visible = code.replace(/"[^"]*"|\\.|\[[^\]]*(?:\]|$)|[_*]./g, "");
  return /[dmyhs]/i.test(visible.split(";")[0] ?? "");
}

/** For each cell style index: does it show a date? */
async function readDateStyles(
  archive: Uint8Array,
  zip: ZipDirectory,
  clock: Clock,
): Promise<boolean[]> {
  const entry = zip.find("xl/styles.xml");
  if (!entry) {
    return [];
  }
  // Each code is judged once, however many styles name it.
  const custom = new Map<number, boolean>();
  const styleFormats: number[] = [];
  let inCellXfs = false;
  await parseEntry(
    archive,
    entry,
    {
      open(name, attributes) {
        if (name === "numFmt") {
          custom.set(
            Number(attributes.numFmtId),
            isDateFormatCode(attributes.formatCode ?? ""),
          );
        } else if (name === "cellXfs") {
          inCellXfs = true;
        } else if (name === "xf" && inCellXfs) {
          styleFormats.push(Number(attributes.numFmtId ?? 0));
        }
      },
      close(name) {
        if (name === "cellXfs") {
          inCellXfs = false;
        }
      },
    },
    { limit: MAX_SPREADSHEET_PART_BYTES, clock, done: () => false },
  );
  return styleFormats.map(
    (id) => custom.get(id) ?? BUILT_IN_DATE_FORMATS.has(id),
  );
}

type SharedStrings = { strings: string[]; capped: boolean };

async function readSharedStrings(
  archive: Uint8Array,
  zip: ZipDirectory,
  clock: Clock,
  limits: ReaderLimits,
): Promise<SharedStrings> {
  const entry = zip.find("xl/sharedStrings.xml");
  const strings: string[] = [];
  if (!entry) {
    return { strings, capped: false };
  }
  let capped = false;
  let chars = 0;
  let current: string[] | null = null;
  let inText = false;
  let phonetic = 0;
  await parseEntry(
    archive,
    entry,
    {
      open(name) {
        if (name === "si") {
          current = [];
        } else if (name === "rPh") {
          phonetic++;
        } else if (name === "t") {
          inText = phonetic === 0;
        }
      },
      text(text) {
        if (!(inText && current)) {
          return;
        }
        // Counted as it arrives: one item made of endless runs must not be
        // collected whole before the cap is looked at.
        chars += text.length;
        if (chars > limits.maxSharedStringChars) {
          capped = true;
          current = null;
          return;
        }
        current.push(text);
      },
      close(name) {
        if (name === "t") {
          inText = false;
        } else if (name === "rPh") {
          phonetic--;
        } else if (name === "si" && current) {
          const value = decodeEscapes(current.join(""));
          current = null;
          if (strings.length >= limits.maxSharedStrings) {
            capped = true;
            return;
          }
          strings.push(value);
        }
      },
    },
    // The text of the table is bounded by the caps; its XML is bounded by
    // the archive's declared size and the deadline.
    { limit: Number.POSITIVE_INFINITY, clock, done: () => capped },
  );
  return { strings, capped };
}

// --- Cell values --------------------------------------------------------------

const pad = (value: number, length = 2) => String(value).padStart(length, "0");

const DAY_SECONDS = 86_400;
// The last day Excel can show (9999-12-31).
const MAX_SERIAL = 2_958_465;

/** Day 0 of a date serial, in milliseconds since 1970. */
function epochOf(days: number, date1904: boolean): number {
  if (date1904) {
    return Date.UTC(1904, 0, 1);
  }
  // The 1900 system counts a 29 February 1900 that never was (a Lotus 1-2-3
  // bug Excel kept), so serials from 61 on are one day ahead of the calendar.
  return days < 60 ? Date.UTC(1899, 11, 31) : Date.UTC(1899, 11, 30);
}

/**
 * An Excel date serial as ISO text: `2026-01-31`, `2026-01-31 14:30:00`, or
 * `14:30:00` for a time of day (a serial below 1). Null when out of range.
 */
export function formatDateSerial(
  serial: number,
  date1904: boolean,
): string | null {
  if (!Number.isFinite(serial) || serial < 0 || serial > MAX_SERIAL) {
    return null;
  }
  const totalSeconds = Math.round(serial * DAY_SECONDS);
  const days = Math.floor(totalSeconds / DAY_SECONDS);
  const seconds = totalSeconds - days * DAY_SECONDS;
  const time = `${pad(Math.floor(seconds / 3600))}:${pad(Math.floor(seconds / 60) % 60)}:${pad(seconds % 60)}`;
  if (serial < 1) {
    return time;
  }
  const date = new Date(epochOf(days, date1904) + days * DAY_SECONDS * 1000);
  const day = `${pad(date.getUTCFullYear(), 4)}-${pad(date.getUTCMonth() + 1)}-${pad(date.getUTCDate())}`;
  return seconds === 0 ? day : `${day} ${time}`;
}

/** A number with at most 15 significant digits (what Excel shows). */
export function formatNumber(raw: string): string {
  const value = Number(raw);
  if (raw.trim() === "" || !Number.isFinite(value)) {
    return raw;
  }
  return String(Number(value.toPrecision(15)));
}

/** An ISO date cell (`t="d"`) without a needless midnight or zone. */
function formatIsoDate(raw: string): string {
  const match =
    /^(\d{4}-\d{2}-\d{2})(?:T(\d{2}:\d{2}:\d{2})(?:\.\d+)?Z?)?$/.exec(raw);
  if (!match) {
    return raw;
  }
  const [, day, time] = match;
  return time && time !== "00:00:00" ? `${day} ${time}` : (day ?? raw);
}

const csvField = (value: string) =>
  /[",\r\n]/.test(value) ? `"${value.replaceAll('"', '""')}"` : value;

/** `C5` → column 3, row 5; null when malformed or off the grid. */
function parseCellRef(ref: string): { column: number; row: number } | null {
  const match = /^([A-Za-z]{1,3})(\d{1,7})$/.exec(ref);
  if (!(match?.[1] && match[2])) {
    return null;
  }
  let column = 0;
  for (const char of match[1].toUpperCase()) {
    column = column * 26 + (char.charCodeAt(0) - 64);
  }
  const row = Number(match[2]);
  return column <= MAX_COLUMNS && row >= 1 && row <= MAX_ROWS
    ? { column, row }
    : null;
}

/** The last row of a `<dimension ref="A1:D100">`, if it has one. */
function lastRowOf(dimension: string | null): number | null {
  const end = dimension?.split(":").at(-1);
  return end ? (parseCellRef(end)?.row ?? null) : null;
}

// --- Output -------------------------------------------------------------------

// Bytes kept free for the closing marker line.
const MARKER_ROOM = 512;
const encoder = new TextEncoder();

class Output {
  private readonly lines: string[] = [];
  private bytes = 0;
  constructor(private readonly maxBytes: number) {}

  /** Add a line if it fits (leaving room for a marker); false if not. */
  add(line: string): boolean {
    const size = encoder.encode(line).byteLength + 1;
    if (this.bytes + size > this.maxBytes - MARKER_ROOM) {
      return false;
    }
    this.lines.push(line);
    this.bytes += size;
    return true;
  }

  /** The closing marker, which always fits. */
  end(marker: string) {
    this.lines.push(marker);
  }

  get remaining() {
    return this.maxBytes - MARKER_ROOM - this.bytes;
  }

  toString() {
    return `${this.lines.join("\n")}\n`;
  }
}

const quoted = (name: string) => JSON.stringify(name);

const plural = (count: number, one: string, many: string) =>
  `${count} ${count === 1 ? one : many}`;

type Stop = {
  reason: "size" | "strings";
  sheet: string;
  row: number;
  of: number | null;
};

type SheetContext = {
  name: string;
  heading: string;
  output: Output;
  shared: SharedStrings;
  dateStyles: boolean[];
  date1904: boolean;
};

/** A cell's value as written, from its type, style and collected text. */
function cellValue(
  cell: {
    type: string;
    style: number;
    value: string | null;
    formula: string;
    inline: string | null;
  },
  context: SheetContext,
): string | null {
  if (cell.inline !== null) {
    return decodeEscapes(cell.inline);
  }
  const raw = cell.value;
  if (raw === null) {
    return cell.formula ? `=${cell.formula}` : "";
  }
  switch (cell.type) {
    case "s":
      return sharedString(raw, context.shared);
    case "b":
      return raw === "1" || raw === "true" ? "TRUE" : "FALSE";
    case "e":
    case "str":
      return decodeEscapes(raw);
    case "d":
      return formatIsoDate(raw);
    default: {
      const date = context.dateStyles[cell.style]
        ? formatDateSerial(Number(raw), context.date1904)
        : null;
      return date ?? formatNumber(raw);
    }
  }
}

/**
 * A shared string by its index; null when it lies beyond the strings that
 * were kept (the text ends there). A reference past the end of a complete
 * table is a broken file and shows nothing.
 */
function sharedString(raw: string, shared: SharedStrings): string | null {
  const index = Number(raw);
  if (!Number.isInteger(index) || index < 0) {
    return "";
  }
  if (index >= shared.strings.length) {
    return shared.capped ? null : "";
  }
  return shared.strings[index] ?? "";
}

/**
 * Writes one sheet's rows as CSV while the parser walks its XML. Cells are
 * placed by their reference, so sparse rows keep their columns; trailing
 * empty cells are dropped and long runs of empty rows collapse into one
 * marker line.
 */
class SheetWriter {
  /** Where the sheet stopped early; null while it goes on. */
  stop: Stop | null = null;
  private dimension: string | null = null;
  private headed = false;
  private anyRow = false;
  private lastShown = 0;
  private rowNumber = 0;
  private cells: string[] = [];
  private rowChars = 0;
  private rowTooLong = false;
  private cellChars = 0;
  // The cell being read.
  private column = 0;
  private type = "n";
  private style = 0;
  private value: string[] | null = null;
  private formula: string[] | null = null;
  private inline: string[] | null = null;
  private collecting: string[] | null = null;
  private phonetic = 0;

  constructor(private readonly context: SheetContext) {}

  open(name: string, attributes: Record<string, string>) {
    switch (name) {
      case "dimension":
        this.dimension = attributes.ref ?? null;
        break;
      case "sheetData":
        this.heading();
        break;
      case "row":
        this.openRow(attributes.r);
        break;
      case "c":
        this.openCell(attributes);
        break;
      case "v":
        this.value = [];
        this.collecting = this.value;
        break;
      case "f":
        this.formula = [];
        this.collecting = this.formula;
        break;
      case "is":
        this.inline = [];
        break;
      case "rPh":
        this.phonetic++;
        break;
      case "t":
        // Phonetic guides (`rPh`) are not part of the cell's text.
        if (this.inline && this.phonetic === 0) {
          this.collecting = this.inline;
        }
        break;
    }
  }

  text(text: string) {
    if (!this.collecting || this.rowTooLong) {
      return;
    }
    // A cell made of endless runs must not be collected whole before its
    // size is looked at: past what is left of the text, the row cannot fit.
    this.cellChars += text.length;
    if (this.cellChars > this.context.output.remaining) {
      this.rowTooLong = true;
      this.collecting = null;
      return;
    }
    this.collecting.push(text);
  }

  close(name: string) {
    switch (name) {
      case "v":
      case "f":
      case "t":
        this.collecting = null;
        break;
      case "rPh":
        this.phonetic--;
        break;
      case "c":
        this.closeCell();
        break;
      case "row":
        this.closeRow();
        break;
    }
  }

  /** After the last tag: the heading and a note for a sheet with no rows. */
  finish() {
    if (this.stop) {
      return;
    }
    this.heading();
    if (!(this.stop || this.anyRow || this.context.output.add("(no data)"))) {
      this.halt("size");
    }
  }

  private halt(reason: Stop["reason"]) {
    this.stop = {
      reason,
      sheet: this.context.name,
      row: this.rowNumber,
      of: lastRowOf(this.dimension),
    };
  }

  private heading() {
    if (this.headed) {
      return;
    }
    this.headed = true;
    const extent = this.dimension ? ` (cells ${this.dimension})` : "";
    if (!this.context.output.add(`${this.context.heading}${extent}`)) {
      this.halt("size");
    }
  }

  private openRow(ref: string | undefined) {
    const declared = Number(ref);
    this.rowNumber = Number.isInteger(declared) ? declared : this.rowNumber + 1;
    if (this.rowNumber <= this.lastShown || this.rowNumber > MAX_ROWS) {
      throw new SpreadsheetError("invalid");
    }
    this.cells = [];
    this.rowChars = 0;
    this.rowTooLong = false;
    this.column = 0;
  }

  private openCell(attributes: Record<string, string>) {
    const ref = attributes.r ? parseCellRef(attributes.r) : null;
    if (attributes.r && !ref) {
      throw new SpreadsheetError("invalid");
    }
    this.column = ref ? ref.column : this.column + 1;
    if (this.column > MAX_COLUMNS) {
      throw new SpreadsheetError("invalid");
    }
    this.type = attributes.t ?? "n";
    this.style = Number(attributes.s ?? 0);
    this.cellChars = 0;
    this.value = null;
    this.formula = null;
    this.inline = null;
  }

  private closeCell() {
    if (this.rowTooLong) {
      return;
    }
    const cell = cellValue(
      {
        type: this.type,
        style: this.style,
        value: this.value?.join("") ?? null,
        formula: this.formula?.join("") ?? "",
        inline:
          this.type === "inlineStr" ? (this.inline?.join("") ?? "") : null,
      },
      this.context,
    );
    if (cell === null) {
      this.halt("strings");
      return;
    }
    if (cell === "") {
      return;
    }
    this.rowChars += cell.length;
    if (this.rowChars > this.context.output.remaining) {
      // Longer than everything left: no need to build it.
      this.rowTooLong = true;
      return;
    }
    this.cells[this.column - 1] = cell;
  }

  private closeRow() {
    if (this.rowTooLong) {
      this.halt("size");
      return;
    }
    let last = this.cells.length - 1;
    while (last >= 0 && !this.cells[last]) {
      last--;
    }
    if (last < 0) {
      // An empty row: it only counts towards the gap before the next one.
      return;
    }
    const lines = this.gapLines();
    lines.push(
      Array.from({ length: last + 1 }, (_, index) =>
        csvField(this.cells[index] ?? ""),
      ).join(","),
    );
    for (const line of lines) {
      if (!this.context.output.add(line)) {
        this.halt("size");
        return;
      }
    }
    this.anyRow = true;
    this.lastShown = this.rowNumber;
  }

  /** Blank lines for a short run of empty rows, one marker for a long one. */
  private gapLines(): string[] {
    const gap = this.rowNumber - this.lastShown - 1;
    if (gap > MAX_BLANK_ROWS) {
      return [
        `[${gap} empty rows: ${this.lastShown + 1} to ${this.rowNumber - 1}]`,
      ];
    }
    return Array.from({ length: gap }, () => "");
  }
}

function stopMarker(stop: Stop, laterSheets: number): string {
  const of = stop.of && stop.of >= stop.row ? ` of ${stop.of}` : "";
  const later =
    laterSheets > 0
      ? `, and the ${plural(laterSheets, "sheet", "sheets")} after this one,`
      : "";
  const why =
    stop.reason === "size"
      ? "the text reached its size limit"
      : "the workbook holds more distinct texts than can be read";
  return `[Cut: ${why}. It stopped at sheet ${quoted(stop.sheet)}, row ${stop.row}${of}: that row and every row after it${later} are not shown.]`;
}

// --- Entry point --------------------------------------------------------------

/** The first line: how many sheets, and what the text leaves out. */
function summaryLine(zip: ZipDirectory, sheets: number): string {
  const count = (pattern: RegExp) =>
    zip.entries.filter((entry) => pattern.test(entry.name)).length;
  const charts = count(/^xl\/charts\/chart[^/]*\.xml$/i);
  const images = count(/^xl\/media\/[^/]+$/i);
  const missing = [
    charts > 0 ? plural(charts, "chart", "charts") : null,
    images > 0 ? plural(images, "image", "images") : null,
  ].filter((part) => part !== null);
  const note =
    missing.length > 0 ? ` Not included: ${missing.join(" and ")}.` : "";
  return `Excel workbook with ${plural(sheets, "sheet", "sheets")}.${note}`;
}

type ReadContext = {
  archive: Uint8Array;
  zip: ZipDirectory;
  clock: Clock;
  output: Output;
  shared: SharedStrings;
  dateStyles: boolean[];
  date1904: boolean;
};

/** Write one sheet with its heading; where it stopped, or null. */
async function writeSheet(
  read: ReadContext,
  sheet: SheetInfo,
  heading: string,
): Promise<Stop | null> {
  const atStart: Stop = { reason: "size", sheet: sheet.name, row: 1, of: null };
  if (!read.output.add("")) {
    return atStart;
  }
  if (sheet.path === null) {
    return read.output.add(`${heading}: a chart sheet, not included.`)
      ? null
      : atStart;
  }
  const entry = read.zip.find(sheet.path);
  if (!entry) {
    throw new SpreadsheetError("invalid");
  }
  const writer = new SheetWriter({
    name: sheet.name,
    heading,
    output: read.output,
    shared: read.shared,
    dateStyles: read.dateStyles,
    date1904: read.date1904,
  });
  await parseEntry(read.archive, entry, writer, {
    limit: Number.POSITIVE_INFINITY,
    clock: read.clock,
    done: () => writer.stop !== null,
  });
  writer.finish();
  return writer.stop;
}

async function readAll(
  archive: Uint8Array,
  zip: ZipDirectory,
  limits: ReaderLimits,
): Promise<{ text: string; truncated: boolean }> {
  const clock = { deadline: Date.now() + limits.timeoutMs };
  const workbook = await readWorkbook(archive, zip, clock);
  const read: ReadContext = {
    archive,
    zip,
    clock,
    output: new Output(limits.maxBytes),
    shared: await readSharedStrings(archive, zip, clock, limits),
    dateStyles: await readDateStyles(archive, zip, clock),
    date1904: workbook.date1904,
  };
  const count = workbook.sheets.length;
  read.output.add(summaryLine(zip, count));
  for (const [index, sheet] of workbook.sheets.entries()) {
    const heading = `Sheet ${index + 1} of ${count}: ${quoted(sheet.name)}${
      sheet.hidden ? " (hidden)" : ""
    }`;
    const stop = await writeSheet(read, sheet, heading);
    if (stop) {
      read.output.end(stopMarker(stop, count - index - 1));
      return { text: read.output.toString(), truncated: true };
    }
  }
  return { text: read.output.toString(), truncated: false };
}

/**
 * The workbook as text for the model. Throws `SpreadsheetError`: `invalid`
 * for a file the reader cannot read, `timeout` past the deadline.
 */
export async function readSpreadsheet(
  archive: Uint8Array,
  zip: ZipDirectory,
  overrides: Partial<ReaderLimits> = {},
): Promise<{ text: string; truncated: boolean }> {
  try {
    return await readAll(archive, zip, { ...DEFAULT_LIMITS, ...overrides });
  } catch (error) {
    if (error instanceof SpreadsheetError) {
      throw error;
    }
    throw new SpreadsheetError("invalid");
  }
}
