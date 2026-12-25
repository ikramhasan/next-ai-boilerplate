import "server-only";
import { createHash } from "node:crypto";
import { siteConfig } from "@/config/site";
import { siteUrl } from "./urls";

/*
 * What agents can use here, in the formats they look for under
 * `/.well-known/`. It lists only what exists: the public pages as Markdown,
 * and search over them. The app has no public API, so none is claimed; add
 * an entry when there is one.
 */

const SKILL_NAME = "read-site";
const SKILL_DESCRIPTION = `Find and read what ${siteConfig.name} publishes: what it does, its blog, its privacy policy and its terms. Use when a question is about ${siteConfig.name}.`;
const SKILL_PATH = `/.well-known/agent-skills/${SKILL_NAME}/SKILL.md`;
const OPENAPI_PATH = "/.well-known/openapi.json";

export function siteSkill(): string {
  return `---
name: ${SKILL_NAME}
description: ${SKILL_DESCRIPTION}
---

# Read ${siteConfig.name}'s site

1. Search: \`GET ${siteUrl("/.well-known/search")}?q={query}\` (keywords, URL-encoded). It answers with up to five pages as Markdown, each with an excerpt and the address of its full text.
2. Read a page: every public page has a Markdown copy at its address plus \`.md\` (the home page is ${siteUrl("/index.md")}). Sending \`Accept: text/markdown\` to the page itself works too.
3. See everything: ${siteUrl("/llms.txt")} lists the pages; ${siteUrl("/llms-full.txt")} is all of them in one file.

When you quote a page, link to its address without \`.md\`.

Using the app needs an account, and a person has to create it: ${siteUrl("/sign-up")}. There is no API or agent sign-up.
`;
}

export function skillsIndex(): unknown {
  return {
    $schema: "https://schemas.agentskills.io/discovery/0.2.0/schema.json",
    skills: [
      {
        name: SKILL_NAME,
        type: "skill-md",
        description: SKILL_DESCRIPTION,
        url: SKILL_PATH,
        digest: `sha256:${createHash("sha256").update(siteSkill()).digest("hex")}`,
      },
    ],
  };
}

/** RFC 9727. */
export function apiCatalog(): unknown {
  return {
    linkset: [
      {
        anchor: siteUrl("/.well-known/search"),
        "service-desc": [
          { href: siteUrl(OPENAPI_PATH), type: "application/json" },
        ],
        "service-doc": [{ href: siteUrl("/llms.txt"), type: "text/plain" }],
        status: [{ href: siteUrl("/api/health"), type: "application/json" }],
      },
    ],
  };
}

export function openApi(): unknown {
  const markdown = (description: string) => ({
    description,
    content: { "text/markdown": { schema: { type: "string" } } },
  });
  return {
    openapi: "3.1.0",
    info: {
      title: `${siteConfig.name} site content`,
      version: "1.0.0",
      description: "Search and read the public pages. No key needed.",
    },
    servers: [{ url: new URL(siteUrl()).origin }],
    paths: {
      "/.well-known/search": {
        get: {
          operationId: "searchSite",
          summary: "Search the public pages",
          parameters: [
            {
              name: "q",
              in: "query",
              required: true,
              description: "Keywords or a question",
              schema: { type: "string", maxLength: 200 },
            },
          ],
          responses: {
            200: markdown("Up to five matching pages, best first"),
            400: markdown("The query is missing"),
          },
        },
      },
      "/sitemap.md": {
        get: {
          operationId: "listPages",
          summary: "List every public page",
          responses: { 200: markdown("Links to each page's Markdown") },
        },
      },
    },
  };
}

/** Agentic Resource Discovery (agenticresourcediscovery.org). */
export function aiCatalog(): unknown {
  const host = new URL(siteUrl()).hostname;
  return {
    specVersion: "0.9",
    host: { displayName: siteConfig.name, identifier: host },
    entries: [
      {
        identifier: `urn:air:${host}:${SKILL_NAME}:skill`,
        displayName: SKILL_NAME,
        type: "application/agent-skills+md",
        url: siteUrl(SKILL_PATH),
        description: SKILL_DESCRIPTION,
        representativeQueries: [
          `what does ${siteConfig.name} do`,
          `how does ${siteConfig.name} handle my data`,
        ],
      },
    ],
  };
}
