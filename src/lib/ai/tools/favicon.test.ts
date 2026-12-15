import { afterEach, describe, expect, it, vi } from "vitest";

vi.mock("server-only", () => ({}));
vi.mock("next/cache", () => ({ cacheLife: () => undefined }));

const { loadFavicon } = await import("./favicon");

const PNG = new Uint8Array([0x89, 0x50, 0x4e, 0x47, 1, 2, 3]);

function redirect(location: string) {
  return new Response(null, { status: 301, headers: { location } });
}

function image(
  type = "image/png",
  body: Uint8Array<ArrayBuffer> = PNG,
  status = 200,
) {
  return new Response(body, { status, headers: { "content-type": type } });
}

function stubFetch(...responses: Response[]) {
  const fetchMock = vi.fn();
  for (const response of responses) {
    fetchMock.mockResolvedValueOnce(response);
  }
  vi.stubGlobal("fetch", fetchMock);
  return fetchMock;
}

afterEach(() => {
  vi.unstubAllGlobals();
});

describe("loadFavicon", () => {
  it("follows Google's redirect to gstatic and returns the icon", async () => {
    const fetchMock = stubFetch(
      redirect("https://t3.gstatic.com/faviconV2?url=http://ndtv.com&size=32"),
      image(),
    );
    const favicon = await loadFavicon("ndtv.com");
    expect(favicon?.contentType).toBe("image/png");
    expect(Array.from(favicon?.bytes ?? [])).toEqual(Array.from(PNG));
    const [first, second] = fetchMock.mock.calls;
    expect(String(first?.[0])).toBe(
      "https://www.google.com/s2/favicons?domain=ndtv.com&sz=32",
    );
    expect(first?.[1]).toMatchObject({ redirect: "manual" });
    expect(String(second?.[0])).toContain("https://t3.gstatic.com/");
    expect(second?.[1]).toMatchObject({ redirect: "error" });
  });

  it("refuses a redirect anywhere but gstatic over https", async () => {
    for (const location of [
      "https://evil.example.com/icon.png",
      "http://t3.gstatic.com/faviconV2",
      "https://gstatic.com.evil.example/icon.png",
    ]) {
      stubFetch(redirect(location));
      await expect(loadFavicon("ndtv.com")).rejects.toThrow(/redirected/);
    }
  });

  it("treats Google's 404 globe as no icon", async () => {
    stubFetch(image("image/png", PNG, 404));
    await expect(loadFavicon("example.com")).resolves.toBeNull();
  });

  it("throws on a failing service, so the failure is not cached", async () => {
    stubFetch(new Response("busy", { status: 503 }));
    await expect(loadFavicon("ndtv.com")).rejects.toThrow(/503/);
  });

  it("serves raster images only, and only small ones", async () => {
    stubFetch(image("image/svg+xml", new TextEncoder().encode("<svg/>")));
    await expect(loadFavicon("ndtv.com")).resolves.toBeNull();
    stubFetch(image("text/html", new TextEncoder().encode("<p>")));
    await expect(loadFavicon("ndtv.com")).resolves.toBeNull();
    stubFetch(image("image/png", new Uint8Array(100_001)));
    await expect(loadFavicon("ndtv.com")).resolves.toBeNull();
    stubFetch(image("image/x-icon; charset=binary"));
    await expect(loadFavicon("ndtv.com")).resolves.toMatchObject({
      contentType: "image/x-icon",
    });
  });
});
