import { describe, expect, it } from "vitest";
import { placesFor } from "./queue-places.mts";

const GB = 1024 ** 3;

describe("placesFor", () => {
  it.each([
    [2, 4, 1],
    [6, 15.5, 1],
    [8, 16, 2],
    [16, 16, 2],
    [12, 64, 3],
    [128, 512, 8],
  ])("%i cores and %d GB run %i at once", (cores, memory, places) => {
    expect(placesFor(cores, memory * GB)).toBe(places);
  });
});
