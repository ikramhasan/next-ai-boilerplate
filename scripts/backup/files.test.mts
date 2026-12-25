import { describe, expect, it } from "vitest";
import { type EarlierList, type FileList, fileListOf } from "./files.mts";

const file = (key: string) => ({ key, size: 1, name: `copy of ${key}` });
const lost = (key: string) => ({ ...file(key), lost: true as const });
const copies = new Set(["a", "b", "c", "y"].map((key) => file(key).name));
const good = (list: FileList): EarlierList => ({ list, verified: true });
const failed = (list: FileList): EarlierList => ({ list, verified: false });
const listOf = (...keys: string[]): FileList => ({
  files: keys.map(file),
  gone: [],
});

async function* newestFirst(...lists: EarlierList[]) {
  yield* lists;
}

async function* unread(): AsyncGenerator<EarlierList> {
  yield await Promise.reject(new Error("read without need"));
}

describe("the list of a backup's files", () => {
  it("is what the bucket has when nothing is missing", async () => {
    const files = [file("a"), file("b")];
    const result = await fileListOf(files, ["a"], copies, unread());
    expect(result).toEqual({ list: listOf("a", "b"), newlyLost: 0 });
  });

  it("keeps the copies of files the bucket lost, whichever list has them", async () => {
    const { list, newlyLost } = await fileListOf(
      [file("a")],
      ["a", "b", "c", "never copied"],
      copies,
      newestFirst(good(listOf("a", "b")), good(listOf("b", "c", "deleted"))),
    );
    expect(list).toEqual({
      files: [file("a"), lost("b"), lost("c")],
      gone: ["never copied"],
    });
    expect(newlyLost).toBe(3);
  });

  it("does not list a copy that is not there any more", async () => {
    const { list } = await fileListOf(
      [],
      ["z"],
      copies,
      newestFirst(good(listOf("z"))),
    );
    expect(list).toEqual({ files: [], gone: ["z"] });
  });

  it("reports a loss once, and keeps the copy for as long as it is lost", async () => {
    const before = good(listOf("a"));
    const first = await fileListOf([], ["a", "x"], copies, newestFirst(before));
    expect(first.newlyLost).toBe(2);
    const second = await fileListOf(
      [],
      ["a", "x"],
      copies,
      newestFirst(good(first.list), before),
    );
    expect(second).toEqual({ list: first.list, newlyLost: 0 });
    const third = await fileListOf(
      [],
      ["a", "x", "y"],
      copies,
      newestFirst(good(second.list), good(listOf("y"))),
    );
    expect(third.newlyLost).toBe(1);
    expect(third.list.files).toEqual([lost("a"), lost("y")]);
  });

  it("finds a copy an earlier backup had given up on", async () => {
    // The key that opens the older list was missing on that day.
    const result = await fileListOf(
      [],
      ["a"],
      copies,
      newestFirst(good({ files: [], gone: ["a"] }), good(listOf("a"))),
    );
    expect(result).toEqual({
      list: { files: [lost("a")], gone: [] },
      newlyLost: 0,
    });
  });

  it("reports it again when the backup that found it failed its test", async () => {
    const before = good(listOf("a"));
    const first = await fileListOf([], ["a"], copies, newestFirst(before));
    const retry = await fileListOf(
      [],
      ["a"],
      copies,
      newestFirst(failed(first.list), before),
    );
    expect(retry).toEqual({ list: first.list, newlyLost: 1 });
  });
});
