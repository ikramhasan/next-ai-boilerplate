import { describe, expect, it } from "vitest";
import { type ChartConfig, chartStyleCss } from "@/components/ui/chart";

describe("chart style", () => {
  it("writes each series color as a custom property, per theme", () => {
    const css = chartStyleCss("chart-r1", {
      input: { label: "Input", color: "var(--chart-1)" },
      cost: {
        label: "Cost",
        theme: { light: "#0a0b0c", dark: "oklch(0.7 0.1 250 / 80%)" },
      },
      mixed: {
        color: "color-mix(in oklch, var(--chart-2) 40%, transparent)",
      },
    });
    expect(css).toContain("[data-chart=chart-r1] {");
    expect(css).toContain(".dark [data-chart=chart-r1] {");
    expect(css).toContain("--color-input: var(--chart-1);");
    expect(css).toContain("--color-cost: #0a0b0c;");
    expect(css).toContain("--color-cost: oklch(0.7 0.1 250 / 80%);");
    expect(css).toContain(
      "--color-mixed: color-mix(in oklch, var(--chart-2) 40%, transparent);",
    );
  });

  it("drops keys, colors and ids that could break out of the style", () => {
    const hostile: ChartConfig = {
      "a;}</style><script>alert(1)</script>": { color: "red" },
      "b{": { color: "red" },
      escape: { color: "red;} body { display: none" },
      element: { color: "red</style><img src=x onerror=alert(1)>" },
      fetch: { color: "url(//evil.example/x)" },
      nested: { color: "var(--x, url(//evil.example/x))" },
      quoted: { color: 'var(--x, "a")' },
      slash: { color: "red\\;" },
      kept: { color: "blue" },
    };
    const css = chartStyleCss("chart-x", hostile) ?? "";
    expect(css).toContain("--color-kept: blue;");
    expect(css.match(/--color-/g)).toHaveLength(2);
    for (const fragment of [
      "</style",
      "script",
      "url(",
      "display",
      '"',
      "\\",
    ]) {
      expect(css).not.toContain(fragment);
    }
    expect(
      chartStyleCss("x] { } body { color: red } [a", {
        kept: { color: "blue" },
      }),
    ).toBeNull();
    expect(chartStyleCss("chart-y", { bad: { color: "red;" } })).not.toContain(
      "--color-bad",
    );
  });
});
