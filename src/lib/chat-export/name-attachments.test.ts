import { describe, expect, it } from "vitest";
import { nameAttachments } from "./name-attachments";

const URL_ = "/api/attachments/01a273dc-8194-74ba-be96-4a3e7ea62e09";

describe("nameAttachments", () => {
  it("names files and images however they are written", () => {
    for (const [markdown, expected] of [
      [`A:\n\n![Sales](${URL_})\n\nB`, "A:\n\nSales\n\nB"],
      [`![Sales [2024]](${URL_})`, "Sales [2024]"],
      [`[Report.pdf](${URL_} "The report")`, "Report.pdf"],
      [`- **[Report.pdf](${URL_})** is here`, "- **Report.pdf** is here"],
      [`[![Sales](${URL_})](${URL_})`, "Sales"],
      [`[![Sales](${URL_})](https://a.test)`, "[Sales](https://a.test)"],
    ] as const) {
      expect(nameAttachments(markdown)).toBe(expected);
    }
  });

  it("leaves everything else as written", () => {
    const markdown = `# T\n\n[x](https://a.test) and \`[y](${URL_})\`  \n\n| a |\n| - |\n| b |\n`;
    expect(nameAttachments(markdown)).toBe(markdown);
  });
});
