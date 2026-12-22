import { describe, expect, it } from "vitest";
import { isSandboxFileUrl, sandboxStorageUrl } from "./sandbox-files";

describe("sandbox file links", () => {
  it("takes only the short link, exactly", () => {
    const link = "https://backend.composio.dev/api/v3/sl/_pYKjvUyUt";
    expect(isSandboxFileUrl(link)).toBe(true);
    for (const url of [
      `${link}?x=1`,
      `${link}#x`,
      `${link}/../../tools`,
      link.replace("https", "http"),
      link.replace(".dev", ".dev.evil.test"),
      link.replace("//", "//user@"),
      "https://backend.composio.dev/api/v3/tools",
      "http://169.254.169.254/latest/meta-data",
    ]) {
      expect(isSandboxFileUrl(url), url).toBe(false);
    }
  });

  it("follows a redirect only to the storage host", () => {
    expect(
      sandboxStorageUrl("https://temp.abc.r2.cloudflarestorage.com/f?X-Amz=1")
        ?.hostname,
    ).toBe("temp.abc.r2.cloudflarestorage.com");
    for (const location of [
      null,
      "/relative",
      "http://temp.abc.r2.cloudflarestorage.com/f",
      "https://temp.abc.r2.cloudflarestorage.com:8443/f",
      "https://r2.cloudflarestorage.com.evil.test/f",
      "https://127.0.0.1/f",
    ]) {
      expect(sandboxStorageUrl(location), String(location)).toBeNull();
    }
  });
});
