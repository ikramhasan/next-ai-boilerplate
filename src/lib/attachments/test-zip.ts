import { crc32, deflateRawSync } from "node:zlib";

/*
 * Test helpers: build small ZIP archives and Office files in memory, so a
 * test shows the exact input it feeds the readers. Not used by the app.
 */

type ZipInput = {
  name: string;
  data: string | Uint8Array;
  /** 8 (deflate, the default) or 0 (stored). */
  method?: 0 | 8;
};

/** A ZIP archive of the given entries, in order. */
export function buildZip(entries: readonly ZipInput[]): Uint8Array {
  const locals: Buffer[] = [];
  const centrals: Buffer[] = [];
  let offset = 0;
  for (const entry of entries) {
    const raw = Buffer.from(
      typeof entry.data === "string" ? Buffer.from(entry.data) : entry.data,
    );
    const method = entry.method ?? 8;
    const packed = method === 8 ? deflateRawSync(raw) : raw;
    const name = Buffer.from(entry.name);
    const crc = crc32(raw);

    const local = Buffer.alloc(30);
    local.writeUInt32LE(0x04034b50, 0);
    local.writeUInt16LE(20, 4);
    local.writeUInt16LE(0x0800, 6); // UTF-8 names
    local.writeUInt16LE(method, 8);
    local.writeUInt32LE(crc, 14);
    local.writeUInt32LE(packed.byteLength, 18);
    local.writeUInt32LE(raw.byteLength, 22);
    local.writeUInt16LE(name.byteLength, 26);
    locals.push(local, name, packed);

    const central = Buffer.alloc(46);
    central.writeUInt32LE(0x02014b50, 0);
    central.writeUInt16LE(20, 4);
    central.writeUInt16LE(20, 6);
    central.writeUInt16LE(0x0800, 8);
    central.writeUInt16LE(method, 10);
    central.writeUInt32LE(crc, 16);
    central.writeUInt32LE(packed.byteLength, 20);
    central.writeUInt32LE(raw.byteLength, 24);
    central.writeUInt16LE(name.byteLength, 28);
    central.writeUInt32LE(offset, 42);
    centrals.push(central, name);

    offset += local.byteLength + name.byteLength + packed.byteLength;
  }
  const directory = Buffer.concat(centrals);
  const end = Buffer.alloc(22);
  end.writeUInt32LE(0x06054b50, 0);
  end.writeUInt16LE(entries.length, 8);
  end.writeUInt16LE(entries.length, 10);
  end.writeUInt32LE(directory.byteLength, 12);
  end.writeUInt32LE(offset, 16);
  return new Uint8Array(Buffer.concat([...locals, directory, end]));
}

const CONTENT_TYPES =
  '<?xml version="1.0" encoding="UTF-8"?><Types xmlns="http://schemas.openxmlformats.org/package/2006/content-types"/>';

/** The smallest package that passes for a Word, PowerPoint or Excel file. */
export function buildOfficeShell(mainPart: string): Uint8Array {
  return buildZip([
    { name: "[Content_Types].xml", data: CONTENT_TYPES },
    { name: mainPart, data: "<x/>" },
  ]);
}

type SheetInput = {
  name: string;
  /** The `<sheetData>` content (rows and cells). */
  rows: string;
  /** `<dimension ref>`, e.g. `A1:C3`. */
  dimension?: string;
  state?: "hidden" | "veryHidden";
};

type WorkbookInput = {
  sheets: readonly SheetInput[];
  sharedStrings?: readonly string[];
  /** Number format codes by id; `cellXfs` lists the ids in style order. */
  numFmts?: Readonly<Record<number, string>>;
  cellXfs?: readonly number[];
  date1904?: boolean;
  /** More entries (charts, media…). */
  extra?: readonly ZipInput[];
};

const MAIN = "http://schemas.openxmlformats.org/spreadsheetml/2006/main";
const RELS =
  "http://schemas.openxmlformats.org/officeDocument/2006/relationships";

const escapeXml = (text: string) =>
  text
    .replaceAll("&", "&amp;")
    .replaceAll("<", "&lt;")
    .replaceAll(">", "&gt;")
    .replaceAll('"', "&quot;");

/** An .xlsx workbook, written the way Excel writes one. */
export function buildXlsx(input: WorkbookInput): Uint8Array {
  const sheets = input.sheets
    .map(
      (sheet, index) =>
        `<sheet name="${escapeXml(sheet.name)}" sheetId="${index + 1}"${
          sheet.state ? ` state="${sheet.state}"` : ""
        } r:id="rId${index + 1}"/>`,
    )
    .join("");
  const workbook = `<?xml version="1.0" encoding="UTF-8"?><workbook xmlns="${MAIN}" xmlns:r="${RELS}"><workbookPr${
    input.date1904 ? ' date1904="1"' : ""
  }/><sheets>${sheets}</sheets></workbook>`;
  const rels = `<?xml version="1.0" encoding="UTF-8"?><Relationships xmlns="http://schemas.openxmlformats.org/package/2006/relationships">${input.sheets
    .map(
      (_sheet, index) =>
        `<Relationship Id="rId${index + 1}" Type="${RELS}/worksheet" Target="worksheets/sheet${index + 1}.xml"/>`,
    )
    .join("")}</Relationships>`;
  const numFmts = Object.entries(input.numFmts ?? {})
    .map(
      ([id, code]) =>
        `<numFmt numFmtId="${id}" formatCode="${escapeXml(code)}"/>`,
    )
    .join("");
  const styles = `<?xml version="1.0" encoding="UTF-8"?><styleSheet xmlns="${MAIN}"><numFmts>${numFmts}</numFmts><cellStyleXfs><xf numFmtId="14"/></cellStyleXfs><cellXfs>${(
    input.cellXfs ?? [0]
  )
    .map((id) => `<xf numFmtId="${id}"/>`)
    .join("")}</cellXfs></styleSheet>`;
  const entries: ZipInput[] = [
    { name: "[Content_Types].xml", data: CONTENT_TYPES },
    { name: "xl/workbook.xml", data: workbook },
    { name: "xl/_rels/workbook.xml.rels", data: rels },
    { name: "xl/styles.xml", data: styles },
    ...input.sheets.map((sheet, index) => ({
      name: `xl/worksheets/sheet${index + 1}.xml`,
      data: `<?xml version="1.0" encoding="UTF-8"?><worksheet xmlns="${MAIN}">${
        sheet.dimension ? `<dimension ref="${sheet.dimension}"/>` : ""
      }<sheetData>${sheet.rows}</sheetData></worksheet>`,
    })),
    ...(input.extra ?? []),
  ];
  if (input.sharedStrings) {
    entries.push({
      name: "xl/sharedStrings.xml",
      data: `<?xml version="1.0" encoding="UTF-8"?><sst xmlns="${MAIN}">${input.sharedStrings
        .map(
          (text) => `<si><t xml:space="preserve">${escapeXml(text)}</t></si>`,
        )
        .join("")}</sst>`,
    });
  }
  return buildZip(entries);
}
