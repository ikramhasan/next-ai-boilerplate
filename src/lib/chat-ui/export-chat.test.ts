import { describe, expect, it } from "vitest";
import { attachmentDisposition } from "@/lib/http/content-disposition";
import { filenameFromDisposition } from "./export-chat";

describe("filenameFromDisposition", () => {
  it("reads back what the server writes, non-ASCII included", () => {
    for (const name of ["Plan a trip.md", "বাংলা চ্যাট.md", "it's (1).md"]) {
      expect(filenameFromDisposition(attachmentDisposition(name))).toBe(name);
    }
  });

  it("falls back to the plain name, else null", () => {
    expect(filenameFromDisposition('attachment; filename="a.md"')).toBe("a.md");
    expect(filenameFromDisposition("attachment")).toBeNull();
    expect(filenameFromDisposition(null)).toBeNull();
  });
});
