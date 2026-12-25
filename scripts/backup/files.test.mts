import { describe, expect, it } from "vitest";
import { type FileList, fileListOf } from "./files.mts";

const file = (key: string) => ({ key, size: 1, name: `copy of ${key}` });
const listOf = (...keys: string[]): FileList => ({
  files: keys.map(file),
  gone: [],
});

async function* newestFirst(...lists: FileList[]) {
  yield* lists;
}

async function* unread(): AsyncGenerator<FileList> {
  yield await Promise.reject(new Error("read without need"));
}

describe("the list of a backup's files", () => {
  it("is what the bucket has when nothing is missing", async () => {
    const result = await fileListOf([file("a"), file("b")], ["a"], unread());
    expect(result).toEqual({ list: listOf("a", "b"), newlyLost: 0 });
  });

  it("keeps the copies of files the bucket lost, whichever list has them", async () => {
    const { list, newlyLost } = await fileListOf(
      [file("a")],
      ["a", "b", "c", "never copied"],
      newestFirst(listOf("a", "b"), listOf("b", "c", "deleted")),
    );
    expect(list).toEqual({
      files: [
        file("a"),
        { ...file("b"), lost: true },
        { ...file("c"), lost: true },
      ],
      gone: ["never copied"],
    });
    expect(newlyLost).toBe(3);
  });

  it("reports a loss once, and keeps the copy for as long as it is lost", async () => {
    const first = await fileListOf([], ["a", "x"], newestFirst(listOf("a")));
    expect(first.newlyLost).toBe(2);
    const second = await fileListOf(
      [],
      ["a", "x"],
      newestFirst(first.list, listOf("a")),
    );
    expect(second).toEqual({ list: first.list, newlyLost: 0 });
    // Another one goes missing.
    const third = await fileListOf(
      [],
      ["a", "x", "y"],
      newestFirst(second.list),
    );
    expect(third.newlyLost).toBe(1);
  });
});
