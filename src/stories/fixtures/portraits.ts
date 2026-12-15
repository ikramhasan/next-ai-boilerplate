/*
 * Pictures for stories, inline: stories load nothing from the network, so a
 * missing connection or a slow host never shows up as a console error (the
 * storyboard test fails on any). Head-and-shoulders portraits on a colour,
 * and a logo mark.
 */

const svg = (body: string) =>
  `data:image/svg+xml;utf8,${encodeURIComponent(
    `<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 64 64">${body}</svg>`,
  )}`;

function portraitOf(background: string, skin: string, hair: string) {
  return svg(
    `<rect width="64" height="64" fill="${background}"/>` +
      `<rect x="14" y="44" width="36" height="24" rx="14" fill="${hair}" fill-opacity=".85"/>` +
      `<circle cx="32" cy="27" r="12" fill="${skin}"/>` +
      `<path d="M20 25a12 12 0 0 1 24 0c-4-4-8-5-12-5s-8 1-12 5z" fill="${hair}"/>`,
  );
}

/** One portrait per colour, like a set of profile photos. */
export const PORTRAITS = {
  blue: portraitOf("#3b82f6", "#f5d0b5", "#1e293b"),
  green: portraitOf("#22c55e", "#e8b896", "#3f2a1d"),
  purple: portraitOf("#a855f7", "#f1c7a8", "#111827"),
  orange: portraitOf("#f97316", "#c98b62", "#1f1309"),
  red: portraitOf("#ef4444", "#f6d5bd", "#7c2d12"),
} as const;

const FACES = [
  portraitOf("#64748b", "#f5d0b5", "#334155"),
  portraitOf("#0ea5e9", "#e8b896", "#1f2937"),
  portraitOf("#14b8a6", "#c98b62", "#111827"),
  portraitOf("#eab308", "#f1c7a8", "#78350f"),
  portraitOf("#ec4899", "#f6d5bd", "#3f2a1d"),
  portraitOf("#6366f1", "#e0a37f", "#0f172a"),
];

/** A portrait for a person id: the same id, the same face. */
export function portrait(id: number): string {
  return FACES[Math.abs(id) % FACES.length] ?? FACES[0] ?? PORTRAITS.blue;
}

/** A brand mark (a profile's picture in the hover card story). */
export const LOGO_MARK = svg(
  `<rect width="64" height="64" rx="16" fill="#18181b"/>` +
    `<path d="M22 18h7v11h6V18h7v28h-7V35h-6v11h-7z" fill="#fafafa"/>`,
);
