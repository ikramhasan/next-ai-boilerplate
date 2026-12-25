import type { IsoDate } from "../blog/posts";

/** The legal pages: `src/content/legal/<slug>.mdx`, served at `/<slug>`. */
export interface LegalDocument {
  slug: "privacy" | "terms";
  title: string;
  description: string;
  updatedAt: IsoDate;
}

export const LEGAL_DOCUMENTS: Record<LegalDocument["slug"], LegalDocument> = {
  privacy: {
    slug: "privacy",
    title: "Privacy policy",
    description:
      "What we collect, why, who processes it for us, how long we keep it, and how to have it deleted.",
    updatedAt: "2026-12-25",
  },
  terms: {
    slug: "terms",
    title: "Terms of service",
    description:
      "The agreement between you and us: accounts, acceptable use, credits and plans, and what each side is responsible for.",
    updatedAt: "2026-12-24",
  },
};
