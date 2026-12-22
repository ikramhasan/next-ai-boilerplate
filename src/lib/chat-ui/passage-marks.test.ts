import { describe, expect, it } from "vitest";
import { anchorBox } from "./passage-marks";

const VIEW = { top: 100, bottom: 500, left: 0, right: 800 };
const line = (top: number, left = 50, right = 700) => ({
  top,
  bottom: top + 20,
  left,
  right,
});

describe("anchorBox", () => {
  it("is all of a passage in view", () => {
    expect(anchorBox([line(200, 300), line(220, 50, 400)], VIEW)).toEqual({
      top: 200,
      bottom: 240,
      left: 50,
      right: 700,
    });
  });

  it("is the part in view of a passage that runs past it", () => {
    expect(anchorBox([line(40), line(90), line(110)], VIEW)).toMatchObject({
      top: 100,
      bottom: 130,
    });
    expect(anchorBox([line(400), line(490), line(600)], VIEW)).toMatchObject({
      top: 400,
      bottom: 500,
    });
  });

  it("is the nearest edge for a passage out of view or not mounted", () => {
    expect(anchorBox([line(20)], VIEW)).toMatchObject({
      top: 100,
      bottom: 100,
    });
    expect(anchorBox([line(700)], VIEW)).toMatchObject({
      top: 500,
      bottom: 500,
    });
    expect(anchorBox([], VIEW)).toMatchObject({ top: 500, bottom: 500 });
  });
});
