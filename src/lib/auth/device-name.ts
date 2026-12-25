/*
 * What to call a device, from its user agent, without a parsing library.
 * Pure and client-safe. Only names from these lists ever come out: a user
 * agent is whatever the client says, and these names go into emails.
 */

export type DeviceName = {
  /** A product name, never translated. Null when none matches. */
  browser: string | null;
  os: string | null;
};

// Order matters: nearly every browser also claims to be Chrome or Safari.
const BROWSERS: [RegExp, string][] = [
  [/Edg(?:A|iOS)?\//, "Edge"],
  [/OPR\/|OPT\//, "Opera"],
  [/SamsungBrowser\//, "Samsung Internet"],
  [/Firefox\/|FxiOS\//, "Firefox"],
  [/Chrome\/|CriOS\//, "Chrome"],
  [/Safari\//, "Safari"],
];

const SYSTEMS: [RegExp, string][] = [
  [/iPhone|iPod/, "iPhone"],
  [/iPad/, "iPad"],
  [/Android/, "Android"],
  [/Mac OS X/, "macOS"],
  [/Windows/, "Windows"],
  [/CrOS/, "ChromeOS"],
  [/Linux/, "Linux"],
];

const HANDHELD = new Set(["iPhone", "iPad", "Android"]);

function match(list: [RegExp, string][], userAgent: string): string | null {
  return list.find(([pattern]) => pattern.test(userAgent))?.[1] ?? null;
}

export function deviceOf(userAgent: string | null | undefined): DeviceName {
  const agent = userAgent ?? "";
  return { browser: match(BROWSERS, agent), os: match(SYSTEMS, agent) };
}

export function isHandheld({ os }: DeviceName): boolean {
  return os !== null && HANDHELD.has(os);
}

/** The `settings.sessions` translator, a component's or an email's. */
type DeviceTranslator = {
  (key: "unknownDevice" | "browser"): string;
  (key: "browserOn", values: { browser: string; os: string }): string;
};

/** "Chrome on Windows", in the reader's language. */
export function deviceLabel(
  { browser, os }: DeviceName,
  t: DeviceTranslator,
): string {
  if (os) {
    return t("browserOn", { browser: browser ?? t("browser"), os });
  }
  return browser ?? t("unknownDevice");
}
