/** Static, non-secret app metadata. Change these when starting a new project. */
export const siteConfig = {
  name: "Next AI Boilerplate",
  description: "A production-ready foundation for AI SaaS products.",
  /**
   * Who runs the site: named in the privacy policy, the terms, and the
   * structured data search engines read. Placeholders: replace them before
   * going live (docs/deployment.md, "Go-live checklist").
   */
  company: {
    name: "Next AI Boilerplate",
    email: "hello@example.com",
    /** Whose law governs the terms: "the State of Delaware, USA". */
    jurisdiction: "the country where the company is established",
    /** Profiles elsewhere (GitHub, X, LinkedIn), as full URLs. */
    profiles: [] as string[],
  },
} as const;
