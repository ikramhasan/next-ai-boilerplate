import { existsSync, readFileSync } from "node:fs";
import { dirname, join } from "node:path";

/*
 * A small source map reader (VLQ mappings, plain and sectioned index
 * maps), enough to map a minified chunk's position back to its module
 * and to attribute a chunk's bytes to the packages in it. Maps exist only
 * in a build made with `productionBrowserSourceMaps` (perf/README.md,
 * "Profiling build").
 */

const BASE64 =
  "ABCDEFGHIJKLMNOPQRSTUVWXYZabcdefghijklmnopqrstuvwxyz0123456789+/";
const DIGIT = new Map([...BASE64].map((char, index) => [char, index]));

/** [generatedColumn, sourceIndex, originalLine, originalColumn, nameIndex] */
type Segment = [number, number, number, number, number];

interface Section {
  line: number;
  column: number;
  sources: string[];
  names: string[];
  lines: Segment[][];
}

interface RawMap {
  sections?: { offset: { line: number; column: number }; map: RawMap }[];
  sources?: string[];
  names?: string[];
  mappings?: string;
}

/** The numbers of one VLQ segment. */
function decodeVlq(text: string): number[] {
  const values: number[] = [];
  let value = 0;
  let shift = 0;
  for (const char of text) {
    const digit = DIGIT.get(char) ?? 0;
    value += (digit & 31) << shift;
    if (digit & 32) {
      shift += 5;
    } else {
      values.push(value & 1 ? -(value >>> 1) : value >>> 1);
      value = 0;
      shift = 0;
    }
  }
  return values;
}

function decodeMappings(mappings: string): Segment[][] {
  // Every field but the column carries over from line to line.
  const state = { source: 0, line: 0, column: 0, name: 0 };
  return mappings.split(";").map((line) => {
    const segments: Segment[] = [];
    let column = 0;
    for (const text of line.split(",")) {
      const values = decodeVlq(text);
      column += values[0] ?? 0;
      if (values.length < 4) {
        continue;
      }
      state.source += values[1] ?? 0;
      state.line += values[2] ?? 0;
      state.column += values[3] ?? 0;
      state.name += values[4] ?? 0;
      segments.push([
        column,
        state.source,
        state.line,
        state.column,
        values.length >= 5 ? state.name : -1,
      ]);
    }
    return segments;
  });
}

/** The last segment at or before `column` (segments are sorted). */
function segmentAt(segments: Segment[], column: number): Segment | undefined {
  let low = 0;
  let high = segments.length - 1;
  let found: Segment | undefined;
  while (low <= high) {
    const middle = (low + high) >> 1;
    const segment = segments[middle] as Segment;
    if (segment[0] <= column) {
      found = segment;
      low = middle + 1;
    } else {
      high = middle - 1;
    }
  }
  return found;
}

/**
 * The chunk's map: named by its `sourceMappingURL` comment (Turbopack's
 * maps do not share the chunk's name), else `<chunk>.map`.
 */
function mapPathOf(chunkPath: string): string | null {
  if (!existsSync(chunkPath)) {
    return null;
  }
  const code = readFileSync(chunkPath, "utf8");
  const named = /\/\/# sourceMappingURL=(\S+)\s*$/.exec(code.slice(-500))?.[1];
  const candidates = [
    named && !named.startsWith("data:")
      ? join(dirname(chunkPath), named)
      : null,
    `${chunkPath}.map`,
  ];
  return candidates.find((path) => path && existsSync(path)) ?? null;
}

export class SourceMap {
  private readonly sections: Section[];

  private constructor(sections: Section[]) {
    this.sections = sections;
  }

  static load(chunkPath: string): SourceMap | null {
    const path = mapPathOf(chunkPath);
    if (!path) {
      return null;
    }
    const raw = JSON.parse(readFileSync(path, "utf8")) as RawMap;
    const sections: Section[] = [];
    const add = (map: RawMap, line: number, column: number) => {
      if (map.sections) {
        for (const section of map.sections) {
          add(
            section.map,
            line + section.offset.line,
            section.offset.line === 0
              ? column + section.offset.column
              : section.offset.column,
          );
        }
        return;
      }
      sections.push({
        line,
        column,
        sources: map.sources ?? [],
        names: map.names ?? [],
        lines: decodeMappings(map.mappings ?? ""),
      });
    };
    add(raw, 0, 0);
    sections.sort((a, b) => a.line - b.line || a.column - b.column);
    return new SourceMap(sections);
  }

  /** The original position of a 0-based generated line and column. */
  lookup(
    line: number,
    column: number,
  ): {
    source: string;
    line: number;
    column: number;
    name: string | null;
  } | null {
    const section = this.sections.findLast(
      (candidate) =>
        candidate.line < line ||
        (candidate.line === line && candidate.column <= column),
    );
    if (!section) {
      return null;
    }
    const relativeLine = line - section.line;
    const found = segmentAt(
      section.lines[relativeLine] ?? [],
      relativeLine === 0 ? column - section.column : column,
    );
    if (!found) {
      return null;
    }
    return {
      source: section.sources[found[1]] ?? "?",
      line: found[2] + 1,
      column: found[3],
      name: found[4] >= 0 ? (section.names[found[4]] ?? null) : null,
    };
  }

  /** Generated bytes per original source (each segment up to the next). */
  bytesBySource(code: string): Map<string, number> {
    const result = new Map<string, number>();
    const lineLengths = code.split("\n").map((line) => line.length);
    for (const section of this.sections) {
      for (const [index, segments] of section.lines.entries()) {
        countLine(result, section, segments, {
          offset: index === 0 ? section.column : 0,
          length: lineLengths[section.line + index] ?? 0,
        });
      }
    }
    return result;
  }
}

/** Each segment's bytes run to the next segment, or the end of the line. */
function countLine(
  result: Map<string, number>,
  section: Section,
  segments: Segment[],
  { offset, length }: { offset: number; length: number },
) {
  for (const [at, segment] of segments.entries()) {
    const next = segments[at + 1];
    const end = next ? next[0] + offset : length;
    const bytes = Math.max(0, end - (segment[0] + offset));
    const source = section.sources[segment[1]] ?? "?";
    result.set(source, (result.get(source) ?? 0) + bytes);
  }
}

/** A package (or our own folder) from a source path in a map. */
export function packageOf(source: string): string {
  const modules = source.lastIndexOf("node_modules/");
  if (modules >= 0) {
    const rest = source.slice(modules + "node_modules/".length);
    const parts = rest.split("/");
    return parts[0]?.startsWith("@")
      ? `${parts[0]}/${parts[1] ?? ""}`
      : (parts[0] ?? rest);
  }
  const src = source.indexOf("src/");
  if (src >= 0) {
    const parts = source.slice(src).split("/");
    return parts.slice(0, 3).join("/");
  }
  return source
    .replace(/^.*\]\//, "")
    .split("/")
    .slice(0, 2)
    .join("/");
}
