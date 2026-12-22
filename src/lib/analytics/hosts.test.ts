import { expect, it } from "vitest";
import { analyticsAppHost, analyticsOrigins } from "./hosts";

it("follows the region of the ingestion host", () => {
  expect(analyticsOrigins("https://eu.i.posthog.com")).toEqual([
    "https://eu.i.posthog.com",
    "https://eu-assets.i.posthog.com",
  ]);
  expect(analyticsAppHost("https://us.i.posthog.com/")).toBe(
    "https://us.posthog.com",
  );
});

it("treats our own proxy as one origin, whose region it cannot know", () => {
  expect(analyticsOrigins("https://t.app.test/x")).toEqual([
    "https://t.app.test",
  ]);
  expect(analyticsAppHost("https://t.app.test")).toBeNull();
});
