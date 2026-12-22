import { expect, it } from "vitest";
import { firstNameOf, maskEmail } from "./names";

it("shows a first name only, and not a whole advert", () => {
  expect(firstNameOf("  Sara Khan ")).toBe("Sara");
  expect(firstNameOf(`${"x".repeat(80)} y`)).toHaveLength(30);
});

it.each([
  "https://evil.example/login",
  "evil.example",
  "www.evil.com",
  "me@evil.com",
  "Call-+1-800-555-0100",
])("does not name anyone %s", (name) => {
  expect(firstNameOf(`${name} is my name`)).toBe("");
});

it("keeps initials and names in any script", () => {
  expect(firstNameOf("J. R. Tolkien")).toBe("J.");
  expect(firstNameOf("সারা খান")).toBe("সারা");
});

it("hides all but the first letter of an address", () => {
  expect(maskEmail("sara.khan@gmail.com")).toBe("s•••@gmail.com");
  expect(maskEmail("s@x.co")).toBe("s•••@x.co");
});
