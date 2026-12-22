import { expect, it } from "vitest";
import { firstNameOf, maskEmail } from "./names";

it("shows a first name only, and not a whole advert", () => {
  expect(firstNameOf("  Sara Khan ")).toBe("Sara");
  expect(firstNameOf(`${"x".repeat(80)} y`)).toHaveLength(30);
});

it("hides all but the first letter of an address", () => {
  expect(maskEmail("sara.khan@gmail.com")).toBe("s•••@gmail.com");
  expect(maskEmail("s@x.co")).toBe("s•••@x.co");
});
